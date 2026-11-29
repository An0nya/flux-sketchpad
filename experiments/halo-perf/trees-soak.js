// Trees: soak. Does a long drive slow down? Forest bench save + everything Anya had on (11-29 phone report: 40 fps ~30 s, then 10 fps),
// playing, headless Metal. Every STEP s: frame ms (rAF delta mean), JS heap, three memory (geometries / textures), object counts.
// node trees-soak.js <port> <out.json>   env SECS (180), STEP (5), EXTRA (options JSON merged over the defaults below)
const fs = require('fs'), pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +(process.argv[2] || 8992), OUT = process.argv[3] || 'soak.json', SECS = +(process.env.SECS || 180), STEP = +(process.env.STEP || 5);
const ON = Object.assign({ leafyFoliage: true, detailedModels: true, treeStyle: 'natural', treeWedges: true, treeSeeThrough: true, undergrowth: true, undergrowthSpread: true, groundGrass: true, density: 6, playing: true }, JSON.parse(process.env.EXTRA || '{}'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info'] }), rows = [], errs = [];
  try {
    const page = await (await b.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.UI?.loadScene && window.RF?.DriveAnim && window.RF?.DriveBench, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => RF.DriveAnim._.V.setOwn('gpuRenderer', true)); await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await page.evaluate(async (on) => { const d = await (await fetch('/samples/bench/forest.json')).json(), V = RF.DriveAnim._.V; d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE, on); await RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v)); for (const [k, v] of Object.entries(on)) V.setOwn(k, v); }, ON);
    await page.evaluate(() => { const A = RF.DriveAnim._; A.S(RF.UI).playing = true; A.V.setOwn('playing', true); });   // the option alone doesn't start the drive (11-29: soak-1 sat parked)
    await page.evaluate(() => { window.__ft = []; let last = performance.now(); const tick = (t) => { window.__ft.push(t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    const t0 = Date.now();
    while (Date.now() - t0 < SECS * 1000) {
      await sleep(STEP * 1000);
      const r = await page.evaluate(() => { const A = RF.DriveAnim._, V = A.V, ft = window.__ft.splice(0), m = V.three ? V.three.modelState() : {}, st = A.S(RF.UI);
        ft.sort((a, b) => a - b); const mean = ft.reduce((a, b) => a + b, 0) / Math.max(1, ft.length);
        return { frames: ft.length, ms: +mean.toFixed(2), p95: +(ft[Math.floor(ft.length * .95)] || 0).toFixed(1), heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1e6).toFixed(1) : null,
          geo: m.memory && m.memory.geometries, tex: m.memory && m.memory.textures, under: m.underPieces, natural: m.naturalPieces, near: m.nearTrees, far: m.farTrees, dist: +st.dist.toFixed(0), playing: !!V.ui.dvOpts.playing }; });
      r.t = Math.round((Date.now() - t0) / 1000); rows.push(r); console.log(JSON.stringify(r)); fs.writeFileSync(OUT, JSON.stringify({ on: ON, rows, errs }, null, 1));
    }
  } catch (e) { errs.push('exception: ' + (e.stack || e)); }
  finally { fs.writeFileSync(OUT, JSON.stringify({ on: ON, rows, errs }, null, 1)); if (errs.length) console.log('ERRORS', errs.slice(0, 5)); await b.close(); }
})();
