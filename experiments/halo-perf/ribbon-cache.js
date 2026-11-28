// RC: ribbonCache at the benchmark's mountain spot. (1) same ribbon? drive ~10 s with the cache on, pause, compare the cached ribbon with a
// fresh build at the same pose (max position / normal / uv error), plus the canary counters. (2) real-frame ms (the car drives), off vs on, alternated.
// node experiments/halo-perf/ribbon-cache.js <port>   env CW/CH. Takes the GPU lock.
const pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright'), port = +(process.argv[2] || 8979), CW = +(process.env.CW || 1600), CH = +(process.env.CH || 900), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await require('../../tools/gpu-lock').acquire('ribbon-cache check');
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  try {
    const page = await (await b.newContext({ viewport: { width: 1900, height: 1200 } })).newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.DriveBench && RF.UI?.loadScene, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries({ gpuRenderer: true, debugTimings: true, gpuStages: true })) V.setOwn(k, v); });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await page.evaluate(([w, h]) => { const p = RF.DriveAnim._.V.canvas.parentElement; for (const el of [p, p.closest('.canvas-wrap, .dp-stage')].filter(Boolean)) { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.flex = 'none'; } dispatchEvent(new Event('resize')); }, [CW, CH]);
    await sleep(2000);
    const out = await page.evaluate(async () => {
      const A = RF.DriveAnim._, V = A.V, S = A.S(V.ui), wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const d = await (await fetch('samples/bench/mountain.json')).json(); d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE);
      RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v)); V.setOwn('speed', 50); await wait(2500);   // the mountain save is parked (speed 0)
      const res = { compile: { ...globalThis.SL_COMPILE, log: undefined } };
      // (1) correctness while driving
      V.setOwn('ribbonCache', true); const d0 = S.dist; S.playing = true; V.setOwn('playing', true); await wait(10000); S.playing = false; V.setOwn('playing', false); await wait(300);
      A.frame(); const on = V.three.passRibbon(); V.setOwn('ribbonCache', false); await wait(200); A.frame(); const off = V.three.passRibbon();
      const err = (a, b) => { let e = 0; for (let i = 0; i < a.length; i++) e = Math.max(e, Math.abs(a[i] - b[i])); return e; };
      const uvS = (a, b) => { let e = 0; for (let i = 0; i < a.length; i += 4) e = Math.max(e, Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1])); return e; };
      res.drove = +(S.dist - d0).toFixed(1); res.ribbon = { ...globalThis.SL_RIBBON }; res.err = { pos: err(on.p, off.p), normal: err(on.n, off.n), uvStationOff: uvS(on.uv, off.uv), uvAll: err(on.uv, off.uv) };
      // (2) real frames, alternated off/on
      res.ms = [];
      for (let k = 0; k < 6; k++) { const c = k % 2 === 1; V.setOwn('ribbonCache', c); await wait(800); await A.timeFrame(0, 0, { real: 48, realWarm: 12 }); const T = V.timeRun.real; res.ms.push({ cache: c, ms: +T.ms.toFixed(2), p95: +T.p95.toFixed(2) }); }
      V.setOwn('ribbonCache', false); res.glFailed = !!V.glFailed; return res;
    });
    console.log(JSON.stringify(out, null, 1)); if (errs.length) console.log('ERRORS', errs.slice(0, 5));
  } finally { await b.close(); }
})();
