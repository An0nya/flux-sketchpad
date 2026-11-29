// Trees: side-by-side look at treeStyle classic vs natural on the forest bench save (bench PROFILE + leafy + detailed models), headless Metal.
// env KEY + VALS (JSON list) flip another option instead, e.g. KEY=undergrowth VALS='[false,true]'.
// node trees-look.js <port> <outdir> [poses as dist:t,dist:t]   Writes <style>-<pose>.png and look.json (tree counts, page errors).
const fs = require('fs'), path = require('path'), pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +(process.argv[2] || 8992), OUT = process.argv[3] || '.', POSES = (process.argv[4] || '').split(',').filter(Boolean).map((s) => s.split(':').map(Number));
const EXTRA = JSON.parse(process.env.EXTRA || '{}'), KEY = process.env.KEY || 'treeStyle', VALS = JSON.parse(process.env.VALS || '["classic","natural"]');   // KEY/VALS: the option to flip (default tree style)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const errs = [], out = { rows: [] };
  try {
    const page = await (await b.newContext({ viewport: { width: 1900, height: 1100 } })).newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 400)); });
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.UI?.loadScene && window.RF?.DriveAnim && window.RF?.DriveBench, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => { const V = RF.DriveAnim._.V; V.setOwn('gpuRenderer', true); });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await page.evaluate(async (extra) => {
      const r = await fetch('/samples/bench/forest.json', { cache: 'no-cache' }), d = await r.json(), V = RF.DriveAnim._.V;
      d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE, { debugTimings: false, gpuStages: false, leafyFoliage: true, detailedModels: true, playing: false }, extra);
      return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v));
    }, EXTRA);
    await sleep(1500); const SESSION = JSON.parse(process.env.SESSION || '{}'); await page.evaluate((o) => { for (const [k, v] of Object.entries(o)) RF.DriveAnim._.V.setOwn(k, v); }, SESSION);
    await sleep(3000);
    const start = await page.evaluate(() => { const st = RF.DriveAnim._.S(RF.UI); return [st.dist, st.t]; });
    const poses = POSES.length ? POSES : [start];
    for (const pose of poses) for (const style of VALS) {
      const row = await page.evaluate(async ([style, pose, KEY]) => {
        const A = RF.DriveAnim._, V = A.V, st = A.S(RF.UI); V.setOwn(KEY, style); st.dist = pose[0]; st.t = pose[1]; RF.UI.redrawSpec();
        await new Promise((r) => setTimeout(r, 2500)); A.frame(); const m = V.three.modelState(); return { style, pose, near: m.nearTrees, far: m.farTrees, natural: m.naturalPieces, under: m.underPieces };
      }, [style, pose, KEY]);
      const canvas = await page.$('canvas'); const file = path.join(OUT, String(style) + '-' + pose.join('_') + '.png');
      await page.evaluate(() => RF.DriveAnim._.V.canvas.scrollIntoView()); await (await page.evaluateHandle(() => RF.DriveAnim._.V.canvas)).screenshot({ path: file });
      row.file = path.basename(file); out.rows.push(row); console.log(JSON.stringify(row));
    }
  } catch (e) { errs.push('exception: ' + (e.stack || e)); }
  finally { out.errors = errs; fs.writeFileSync(path.join(OUT, 'look.json'), JSON.stringify(out, null, 1)); if (errs.length) console.log('ERRORS', errs.slice(0, 6)); await b.close(); }
})();
