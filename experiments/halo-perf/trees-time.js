// Trees step 3 timer (11-29): object-pass GPU time (timeObjects) per variant, A B A B order, 5 x 16 repeats each. Was: probe (11-29): of the traced object fragments, how many could front-to-back batching skip, and how many are misses
// that only tighter bounds could remove? Forest bench save + PROFILE, headless Metal, shadeOnce on (its pre-pass gives the nearest
// object depth per pixel). Per traced fragment, skip = the object's nearest possible point (centre distance - length(shape.xyz), a
// conservative bound for every kind) is behind the nearest surface there. Additive counts, depth test off, float target:
// R traced, G traced & skippable, B hit (reached lighting), A hit & skippable.  node trees-cull-probe.js <port> <outdir>
const fs = require('fs'), path = require('path'), pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +(process.argv[2] || 8991), OUT = process.argv[3] || '.', CW = +(process.env.CW || 1600), CH = +(process.env.CH || 900);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VARIANTS = process.env.VARIANTS ? JSON.parse(process.env.VARIANTS) : [
  ['classic', {}, null],
  ['full look', { treeStyle: 'natural', undergrowth: true, undergrowthSpread: true }, null],
];
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  const log = fs.createWriteStream(path.join(OUT, 'rows.jsonl'), { flags: 'a' });
  try {
    const page = await (await b.newContext({ viewport: { width: 1900, height: 1100 } })).newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.UI?.loadScene && window.RF?.DriveAnim && window.RF?.DriveBench, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries({ gpuRenderer: true, debugTimings: false, gpuStages: false })) V.setOwn(k, v); });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await page.evaluate(([w, h]) => { const p = RF.DriveAnim._.V.canvas.parentElement; for (const el of [p, p.closest('.canvas-wrap, .dp-stage')].filter(Boolean)) { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.flex = 'none'; } dispatchEvent(new Event('resize')); }, [CW, CH]);
    await sleep(2000);
    const load = await page.evaluate(async () => {
      const r = await fetch('/samples/bench/forest.json', { cache: 'no-cache' }), d = await r.json(), V = RF.DriveAnim._.V;
      d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE);
      return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v));
    });
    console.log('load:', load); await sleep(4000);
    const set = (o) => page.evaluate((o) => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries(o)) V.setOwn(k, v); }, o);
    const ALL = { tightBounds: false, traceBands: 0, treeStyle: 'classic', undergrowth: false, undergrowthSpread: false };
    const ROUNDS = +(process.env.ROUNDS || 2), res = {};
    for (let r = 0; r < ROUNDS; r++) for (const [name, opts] of VARIANTS) {
      await page.evaluate((t) => { globalThis.TB_TEST = t; }, opts.TB_TEST || null); await set({ ...ALL, ...opts }); await sleep(2500);
      const ms = [];
      for (let k = 0; k < 5; k++) { const t = await page.evaluate(async (MASK) => { RF.DriveAnim._.frame(); return MASK === "wall" ? { gpuMs: RF.DriveAnim._.V.three.wallObjects(16).ms } : RF.DriveAnim._.V.three.timeObjects(16, MASK); }, process.env.MASK === "wall" ? "wall" : (+(process.env.MASK || 0) || false)); ms.push(t.gpuMs); }
      const row = { round: r, name, opts, ms, med: ms.slice().sort((a, b) => a - b)[2] }; (res[name] = res[name] || []).push(row.med);
      log.write(JSON.stringify(row) + '\n'); console.log(name.padEnd(16), r, JSON.stringify(ms.map((x) => x == null ? x : +x.toFixed(2))));
    }
    console.log('medians:', JSON.stringify(Object.fromEntries(Object.entries(res).map(([k, v]) => [k, v.map((x) => +x.toFixed(2))]))));
    if (errs.length) console.log('page errors:', errs.slice(0, 5));
  } finally { await b.close(); log.end(); }
})();
