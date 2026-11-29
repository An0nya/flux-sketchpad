// Run the drive Benchmark headless on this Mac (same code and file format as the button) and save the results file.
// python3 tests/serve.py <port>, then: node tools/bench-run.js <port> [out.json]    env: CW/CH canvas css px (default 856x482)
// Real frames are uncapped (--disable-frame-rate-limit), so they measure the GPU, not the 60 Hz headless display.
const fs = require('fs'), pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +(process.argv[2] || 8979), OUT = process.argv[3], CW = +(process.env.CW || 856), CH = +(process.env.CH || 482);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// watchdog (claude 11-28): a hung page once held the GPU lock for 33 min with no output. Past WATCHDOG_MIN (default 12) the process exits,
// which releases the lock (gpu-lock.js releases on exit), printing the last progress line and page console messages it saw.
const WATCHDOG_MIN = +(process.env.WATCHDOG_MIN || 12), seen = [];
const watchdog = () => setTimeout(() => { console.log('bench-run WATCHDOG: no result after ' + WATCHDOG_MIN + ' min; last page messages:\n  ' + seen.slice(-15).join('\n  ')); process.exit(3); }, WATCHDOG_MIN * 60000).unref();   // started once the lock is held: waiting in the queue is not a hang
(async () => {
  await require('./gpu-lock').acquire('bench ' + CW + 'x' + CH); watchdog();   // one GPU job at a time on this Mac (tools/gpu-lock.js)
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  try {
    const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    page.on('console', (m) => { seen.push(new Date().toISOString().slice(11, 19) + ' ' + m.type() + ' ' + m.text().slice(0, 300)); if (seen.length > 200) seen.shift(); });
    const step = (x) => { seen.push(new Date().toISOString().slice(11, 19) + ' bench-run: ' + x); console.log('bench-run: ' + x); };
    await page.goto('http://127.0.0.1:' + port + '/index.html?bench');   // v7: clean startup state (BL)
    step('page loaded');
    await page.waitForFunction(() => window.RF?.UI?.loadScene && window.RF?.DriveAnim && window.RF?.DriveBench, null, { timeout: 60000 });
    // a heartbeat while waiting for the drive view (UX2Page.ready waits for the startup solve, then the lamp trace): what the page is waiting on,
    // or 'page not answering' when its main thread is stuck
    const probe = () => Promise.race([page.evaluate(() => { const u = RF.UI; return JSON.stringify({ solverLoading: RF.SolverHost.loading(), solving: !!u.solving, spec: !!(u.spec && u.spec.full), needCompile: !!u.needCompile, runDone: !!(u.run && u.run.ctx && u.run.ctx.done), display: u.display, renderer: RF.DriveAnim.stats().renderer }); }), sleep(3000).then(() => 'page not answering (3 s)')]).then((x) => step('waiting: ' + x)).catch((e) => step('probe error ' + e.message));
    const hb = setInterval(probe, 15000);
    step('app scripts up'); await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); clearInterval(hb); step('drive view ready'); await sleep(1500);
    await page.evaluate(() => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries({ gpuRenderer: true, debugTimings: true, gpuStages: true })) V.setOwn(k, v); });
    step('drive open, starting the GPU renderer');
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await page.evaluate(([w, h]) => { const p = RF.DriveAnim._.V.canvas.parentElement; for (const el of [p, p.closest('.canvas-wrap, .dp-stage')].filter(Boolean)) { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.flex = 'none'; } dispatchEvent(new Event('resize')); }, [CW, CH]);
    await sleep(2000);
    const size = await page.evaluate(() => [RF.DriveAnim._.V.canvas.width, RF.DriveAnim._.V.canvas.height]);
    if (size[0] < 0.9 * CW) throw Error('canvas is ' + size + ', asked for ' + CW + 'x' + CH);
    const cfg = process.env.QUICK ? { real: 16, realWarm: 4, stages: 8, stageWarm: 2, settleLoad: 1500, settleToggle: 800 } : {};
    const t = setInterval(() => page.evaluate(() => RF.DriveBench.text()).then((x) => console.log(x)).catch(() => {}), 10000);
    step('GPU renderer up, running the bench');
    const out = await page.evaluate((c) => RF.DriveBench.run(c), cfg); clearInterval(t);
    const name = OUT || ('flux-bench-mac-' + out.started.replace(/[:.]/g, '-').slice(0, 19) + '.json');
    fs.writeFileSync(name, JSON.stringify(out, null, 1)); console.log('wrote ' + name + (out.error ? ' · ERROR ' + out.error : '') + (errs.length ? ' · page errors: ' + errs.slice(0, 3).join(' | ') : ''));
  } finally { await b.close(); }
})();
