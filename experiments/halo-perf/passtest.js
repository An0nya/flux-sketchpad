// PT: each pass test switch at the benchmark's mountain spot: compiles? picture change vs no switch? real-frame ms (uncapped). node experiments/halo-perf/passtest.js <port>   env CW/CH
const pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright'), port = +(process.argv[2] || 8979), CW = +(process.env.CW || 1600), CH = +(process.env.CH || 900), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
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
      const A = RF.DriveAnim._, V = A.V, d = await (await fetch('samples/bench/mountain.json')).json(); d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE);
      RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v)); await new Promise((r) => setTimeout(r, 2500));
      const grab = () => { A.frame(); const c = V.canvas, o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const g = o.getContext('2d'); g.drawImage(c, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
      const res = [], modes = [['none', null], ['ownShadow skip', { ownShadow: 'skip' }], ['pitch skip', { pitch: 'skip' }], ['depthZ on', { depthZ: 'on' }], ['none again', null]];
      let ref = null;
      for (const [name, pt] of modes) {
        if (pt) globalThis.SL_PASS_TEST = pt; else delete globalThis.SL_PASS_TEST;
        for (let i = 0; i < 4; i++) A.frame(); await new Promise((r) => setTimeout(r, 800));
        const px = grab(); let diff = 0, maxd = 0; if (!ref) ref = px; else for (let i = 0; i < px.length; i += 4) { const e = Math.abs(px[i] - ref[i]) + Math.abs(px[i + 1] - ref[i + 1]) + Math.abs(px[i + 2] - ref[i + 2]); if (e > 6) diff++; if (e > maxd) maxd = e; }
        await A.timeFrame(0, 0, { real: 48, realWarm: 12 }); const T = V.timeRun.real;
        res.push({ name, glFailed: !!V.glFailed, pxChanged: +(diff / (px.length / 4)).toFixed(4), maxd, realMs: +T.ms.toFixed(2), p95: +T.p95.toFixed(2), canvas: [V.canvas.width, V.canvas.height] });
      }
      delete globalThis.SL_PASS_TEST; return res;
    });
    for (const r of out) console.log(JSON.stringify(r)); if (errs.length) console.log('ERRORS', errs.slice(0, 5));
  } finally { await b.close(); }
})();
