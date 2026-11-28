// LAZYCPU2: under adapt exposure, is the GPU frame the same with the CPU still skipped as with it forced? Per bench scene (PROFILE, adapt):
// F1, F2 = forced CPU still (F2 is the control: what two identical frames differ by), S = skipped. Also the white level and the CPU still count.
// node experiments/halo-perf/lazycpu-adapt.js <port>   env POP=1: in the expanded (popout) view, the way Anya runs it. Takes the GPU lock.
const pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright'), port = +(process.argv[2] || 8979), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await require('../../tools/gpu-lock').acquire('lazycpu adapt check');
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.DriveBench && RF.UI?.loadScene, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries({ gpuRenderer: true })) V.setOwn(k, v); });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    for (const scene of ['forest', 'city', 'mountain']) {
      const r = await page.evaluate(async ([scene, POP]) => {
        const A = RF.DriveAnim._, V = A.V, wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const d = await (await fetch('samples/bench/' + scene + '.json')).json(); d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE);
        RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v)); await wait(3000);
        if (POP && !V.ui.dvAnim.popout) { document.querySelector('[data-anim="popout"]').click(); await wait(1500); }
        const grab = () => { A.frame(); const c = V.canvas, o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const g = o.getContext('2d'); g.drawImage(c, 0, 0); return { px: g.getImageData(0, 0, c.width, c.height).data, white: V.white, ev: (V.ui.driveBar && V.ui.driveBar.querySelector('[data-dv="ev"]') || {}).textContent }; };
        const mode = async (force) => { RF.SpecUI.forceCpuStill = force; V.setOwn('people', !V.ui.dvOpts.people); await wait(400); V.setOwn('people', !V.ui.dvOpts.people); await wait(1500); for (let i = 0; i < 4; i++) A.frame(); return grab(); };
        const diff = (a, b) => { let n = 0, m = 0; for (let i = 0; i < a.px.length; i += 4) { const e = Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]); if (e) n++; if (e > m) m = e; } return { changedFrac: +(n / (a.px.length / 4)).toFixed(5), maxd: m }; };
        const c0 = RF.SpecUI.cpuStillRenders(), F1 = await mode(true), F2 = await mode(true), c1 = RF.SpecUI.cpuStillRenders(), S = await mode(false), c2 = RF.SpecUI.cpuStillRenders();
        RF.SpecUI.forceCpuStill = false;
        return { scene, expanded: !!V.ui.dvAnim.popout, expMode: V.ui.dvOpts.expMode, control: diff(F1, F2), skipped: diff(F2, S), white: [F1.white, F2.white, S.white], ev: [F2.ev, S.ev], cpuStills: { forced: c1 - c0, skipped: c2 - c1 }, gl: !V.glFailed };
      }, [scene, !!process.env.POP]);
      console.log(JSON.stringify(r));
    }
    if (errs.length) console.log('ERRORS', errs.slice(0, 5));
  } finally { await b.close(); }
})();
