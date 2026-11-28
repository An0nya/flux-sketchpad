// OVD: ribbon layers per pixel at the benchmark's mountain spot (and a few spots past it). node experiments/halo-perf/overdraw.js <port>
const pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright'), port = +(process.argv[2] || 8979), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.DriveBench && RF.UI?.loadScene, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => RF.DriveAnim._.V.setOwn('gpuRenderer', true));
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    const out = await page.evaluate(async () => {
      const A = RF.DriveAnim._, V = A.V, d = await (await fetch('samples/bench/mountain.json')).json(); d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE);
      const res = [];
      for (const dd of [0, 60, 150, 300, 600]) {
        const s = JSON.parse(JSON.stringify(d)); s.pose.dist += dd; RF.DriveAnim.loadState(V.ui, s, (u, k, v) => V.setOwn(k, v));
        await new Promise((r) => setTimeout(r, 1500)); A.frame(); const o = V.three.passOverdraw(); res.push({ dd, canvas: [V.canvas.width, V.canvas.height], ...o, meanCovered: +o.meanCovered.toFixed(2), covered: +o.covered.toFixed(2) });
      }
      return res;
    });
    for (const r of out) console.log(JSON.stringify(r));
  } finally { await b.close(); }
})();
