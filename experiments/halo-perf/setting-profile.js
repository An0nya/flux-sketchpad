// What runs inside a setting call? CPU profile (Chrome DevTools protocol) of V.setOwn for the benchmark's slow switches, at the benchmark
// scene with PROFILE. Prints each switch's wall ms and the top functions by self time and by total (inclusive) time.
// node experiments/halo-perf/setting-profile.js <port>   (CPU profile: does not take the GPU lock; the drive still renders a few frames)
const pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright'), port = +(process.argv[2] || 8979), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WET = { wetness: 0.6, wet: true, wetSheen: true, wetModel: 'ggx', wetBounce: true, wetBouncePlane: true };
const CASES = [['city', 'wet road', WET], ['mountain', 'wet road', WET], ['mountain', 'haze off', { visibility: null }], ['mountain', 'scatter beams off', { trafficHalo: 0 }]];
(async () => {
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const ctx = await b.newContext({ viewport: { width: 1400, height: 950 } }), page = await ctx.newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.DriveBench && RF.UI?.loadScene, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries({ gpuRenderer: true, debugTimings: true, gpuStages: true })) V.setOwn(k, v); });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    const cdp = await ctx.newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
    for (const [scene, name, ch] of CASES) {
      await page.evaluate(async (scene) => { const V = RF.DriveAnim._.V, d = await (await fetch('samples/bench/' + scene + '.json')).json(); d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE); RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v)); }, scene);
      await sleep(2500);
      await cdp.send('Profiler.start');
      const ms = await page.evaluate((ch) => { const V = RF.DriveAnim._.V, t0 = performance.now(); for (const [k, v] of Object.entries(ch)) V.setOwn(k, v); return performance.now() - t0; }, ch);
      const { profile } = await cdp.send('Profiler.stop');
      // self time per node, then roll up: self by function, total by function (each function counted once per stack)
      const byId = new Map(profile.nodes.map((n) => [n.id, n])), parent = new Map(); for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
      const self = new Map(); const dts = profile.timeDeltas; for (let i = 0; i < profile.samples.length; i++) self.set(profile.samples[i], (self.get(profile.samples[i]) || 0) + (dts[i + 1] || 0) / 1000);
      const label = (n) => { const f = n.callFrame; return (f.functionName || '(anon)') + ' ' + (f.url || '').split('/').pop() + ':' + (f.lineNumber + 1); };
      const selfF = new Map(), totF = new Map();
      for (const [id, t] of self) { const n = byId.get(id); selfF.set(label(n), (selfF.get(label(n)) || 0) + t); const seen = new Set(); let x = id; while (x !== undefined) { const L = label(byId.get(x)); if (!seen.has(L)) { seen.add(L); totF.set(L, (totF.get(L) || 0) + t); } x = parent.get(x); } }
      const top = (m, k) => [...m].filter(([l]) => !/^\((root|program|idle)\)/.test(l)).sort((a, b) => b[1] - a[1]).slice(0, k).map(([l, t]) => t.toFixed(0).padStart(6) + ' ms  ' + l);
      console.log('\n## ' + scene + ' · ' + name + ' · setting call ' + ms.toFixed(0) + ' ms');
      console.log('-- by total (inclusive)'); for (const l of top(totF, 22)) console.log(l);
      console.log('-- by self'); for (const l of top(selfF, 12)) console.log(l);
    }
    if (errs.length) console.log('ERRORS', errs.slice(0, 5));
  } finally { await b.close(); }
})();
