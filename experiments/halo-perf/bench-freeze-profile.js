// Why does the page freeze when the drive opens with the ?bench settings saved (11-29: old phone ~1 min, Mac > 90 s)?
// CPU-profile the first 25 s after opening the drive (UX2Page.ready) and print the hottest functions by self time.
// node experiments/halo-perf/bench-freeze-profile.js <port>   (takes the GPU lock)
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
let lastGL = '', lastLink = '', trail = [];
const port = +(process.argv[2] || 8841), Q = process.env.NOBENCH ? '' : '?bench';
(async () => {
  await require('../../tools/gpu-lock').acquire('freeze profile');
  setTimeout(() => { console.log('watchdog; last GL call entered: ' + lastGL); process.exit(3); }, 120000).unref();
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
    page.on('console', (m) => { const t = m.text(); if (/^LINK/.test(t)) lastLink = t; if (/^(LINK|CALL|GL>)/.test(t)) trail.push(t.slice(0, 260)); if (trail.length > 60) trail.shift(); if (/^GL</.test(t) || /drive-timeline|error/i.test(t)) console.log('console: ' + t.slice(0, 300)); else if (/^GL>/.test(t)) lastGL = t; });
    // which blocking GL call (if any) is open when the page stops answering: log entry and exit of the calls that can wait on the GPU
    await page.addInitScript(() => {
      const P = WebGL2RenderingContext.prototype, t0 = performance.now();
      const L = P.linkProgram; let k = 0;
      P.linkProgram = function (prog) { try { const sh = this.getAttachedShaders(prog) || []; const src = sh.map((x) => this.getShaderSource(x) || ''); const fs0 = 0; const fs = src.find((t) => /gl_FragColor|out highp vec4|pc_fragColor|layout\(location/.test(t) && /void main/.test(t)) || src[1] || ''; window.__lastProg = { k: ++k, len: src.map((t) => t.length), defines: (fs.match(/^#define [A-Z_0-9]+.*$/gm) || []).slice(0, 80), name: (fs.match(/^#define SHADER_NAME .*$/m) || [''])[0], head: fs.replace(/\s+/g, ' ').slice(0, 160) }; console.log('LINK ' + JSON.stringify(window.__lastProg).slice(0, 1500)); } catch (e) { console.log('LINK err ' + e.message); } return L.call(this, prog); };
      let nd = 0; for (const n of ['drawArrays', 'drawElements', 'texImage2D', 'texSubImage2D', 'viewport', 'bindFramebuffer', 'useProgram']) { const f = P[n]; P[n] = function (...a) { if (nd++ < 120) console.log('CALL ' + n + ' ' + JSON.stringify(a.map((x) => typeof x === 'number' ? x : x && x.constructor ? x.constructor.name + (x.length ? '[' + x.length + ']' : x.width ? '(' + x.width + 'x' + x.height + ')' : '') : x)).slice(0, 160)); return f.apply(this, a); }; }
      for (const n of ['linkProgram', 'getProgramParameter', 'getShaderParameter', 'compileShader', 'readPixels', 'finish', 'clientWaitSync', 'getProgramInfoLog']) {
        const f = P[n]; P[n] = function (...a) { const t = performance.now(); console.log('GL> ' + n + ' at ' + Math.round(t - t0)); try { return f.apply(this, a); } finally { const d = performance.now() - t; if (d > 50) console.log('GL< ' + n + ' took ' + Math.round(d) + ' ms'); } };
      }
    });
    await page.goto('http://127.0.0.1:' + port + '/index.html' + Q);
    await page.waitForFunction(() => window.RF && RF.UI && RF.UI.loadScene && RF.DriveBench, null, { timeout: 60000 });
    console.log('clean', await page.evaluate(() => RF.DriveBench.clean()));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 1000 }); await cdp.send('Profiler.start');
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' });
    await page.evaluate(() => { setTimeout(() => UX2Page.ready().then(() => { window.__ready = 'ok'; }, (e) => { window.__ready = 'err ' + e.message; }), 0); });
    for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 5000)); console.log((5 * i + 5) + ' s: last GL call entered: ' + lastGL); if (i === 2) console.log('last 45 GL events before the hang:\n  ' + trail.slice(-45).join('\n  ')); }
    const { profile } = await Promise.race([cdp.send('Profiler.stop'), new Promise((r, j) => setTimeout(() => j(new Error('Profiler.stop did not return: main thread blocked outside JS')), 10000))]);
    const byId = new Map(profile.nodes.map((n) => [n.id, n])), self = new Map(), dt = profile.timeDeltas;
    profile.samples.forEach((id, i) => { const n = byId.get(id), f = n.callFrame, k = (f.functionName || '(anon)') + ' ' + f.url.split('/').pop() + ':' + (f.lineNumber + 1); self.set(k, (self.get(k) || 0) + (dt[i] || 0) / 1000); });
    const tot = [...self.values()].reduce((a, x) => a + x, 0);
    console.log('profiled ' + Math.round(tot) + ' ms; top self time:');
    for (const [k, ms] of [...self.entries()].sort((a, c) => c[1] - a[1]).slice(0, 18)) console.log('  ' + Math.round(ms).toString().padStart(7) + ' ms  ' + k);
    const st = await Promise.race([page.evaluate(() => JSON.stringify({ ready: window.__ready, ff: RF.DriveAnim.firstFrames(), renderer: RF.DriveAnim.stats().renderer })), new Promise((r) => setTimeout(() => r('page not answering'), 3000))]);
    console.log('state: ' + st);
  } finally { await b.close(); }
})();
