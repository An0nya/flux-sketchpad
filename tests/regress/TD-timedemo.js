// TD page checks: the timedemo bench mode (RF.DriveBench.run({ timedemo: true }), js/drive-bench.js v11, drive-anim.js fixedStep).
//  1. two timedemo runs of the city save, the second with the CPU throttled 4x (Chrome DevTools Protocol), end on the SAME track hash
//     (end pose + traffic state) and drive the same distance: the frames do not depend on how fast they were drawn.
//  2. the throttled run really was slower (DATA, plus a loose check that it was not faster), so check 1 is not vacuous.
//  3. a plain run (real-time mode) is unchanged: mode 'real-time', rows carry no track; a timedemo file says mode 'timedemo'.
//  4. after a run the fixed step is off again (V.fixedDt 0): normal play is wall-clock.
//  5. no page errors.
// Run: python3 tests/serve.py <port> ; PLAYWRIGHT=... node tests/regress/TD-timedemo.js <port>
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const errors = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (name, cond, detail) => { console.log((cond ? '[PASS] ' : '[FAIL] ') + name + (detail === undefined ? '' : '  - ' + detail)); if (!cond) fails++; };
const port = process.argv[2];
(async () => {
  let browser = null;
  try {
    browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } }), page = await ctx.newPage();
    await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));
    page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('http://127.0.0.1:' + port + '/index.html'); await page.waitForFunction(() => window.RF?.UI?.loadScene, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => { const u = RF.UI; Object.assign(u.dvOpts, { gpuRenderer: true, debugTimings: true, gpuStages: true }); Object.assign(u.dvAnim, { view: 'anim', playing: false }); u.redrawSpec(); });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' || RF.DriveAnim.stats().gpuFailure, null, { timeout: 120000 }).catch(() => {});
    await sleep(2000);
    ok('TD GPU renderer is on', (await page.evaluate(() => RF.DriveAnim.stats().renderer)) === 'three');
    const one = (timedemo) => page.evaluate(async (td) => {
      const sc = RF.DriveBench.SCENES.find((s) => s.name === 'city');
      const o = await RF.DriveBench.run({ timedemo: td, scenes: [{ name: sc.name, file: sc.file, variants: [] }], drift: false, warmup: false, endBaseline: false, real: 30, realWarm: 10, stages: 2, stageWarm: 1 });
      return { error: o.error || null, mode: o.mode, row: o.rows[0], fixed: RF.DriveAnim._.V.fixedDt || 0 };
    }, timedemo);
    const a = await one(true);
    const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const b = await one(true);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    console.log('DATA ' + JSON.stringify({ fast: { real: a.row && a.row.real, track: a.row && a.row.track }, throttled: { real: b.row && b.row.real, track: b.row && b.row.track } }));
    ok('TD both runs finished without error, mode timedemo', !a.error && !b.error && a.mode === 'timedemo' && b.mode === 'timedemo', JSON.stringify([a.error, b.error, a.mode, b.mode]));
    ok('TD same track hash and distance at 1x and 4x CPU throttle (same frames)', !!(a.row.track && b.row.track) && a.row.track.hash === b.row.track.hash && a.row.track.driven === b.row.track.driven && a.row.track.driven > 0, JSON.stringify([a.row.track, b.row.track]));
    ok('TD the throttled run was not faster (the throttle took effect)', a.row.real && b.row.real && b.row.real.ms >= a.row.real.ms * 0.9, (a.row.real && a.row.real.ms) + ' vs ' + (b.row.real && b.row.real.ms));
    ok('TD fixed step off after the run', a.fixed === 0 && b.fixed === 0);
    const c = await one(false);
    ok('TD plain run: mode real-time, no track on the rows', !c.error && c.mode === 'real-time' && c.row && c.row.track === undefined, JSON.stringify([c.error, c.mode, c.row && c.row.track]));
    ok('TD no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) { console.log('[FAIL] TD exception: ' + (e && e.stack || e)); fails++; }
  if (browser) await browser.close().catch(() => {});
  console.log(fails ? 'TD FAILED ' + fails : 'TD all asserted checks passed');
  process.exit(fails ? 1 : 0);
})();
