// PB: the phone benchmark (js/drive-bench.js phone(), Timings tab). A shortened run through the real function on both bundled spots.
// Checks: every row of a spot drew the same frames (track hash); all numbers are there; heat is measured; a deliberately heavy step is seen; the user's settings and spot come back;
// the old benchmarks sit in a closed fold; and the arithmetic (drift between all-on rows is not blamed on a step).
// Run: python3 tests/serve.py <port>, then node tests/regress/PB-phone-bench.js <port>
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright'), port = +(process.argv[2] || 8807);
let bad = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? ' ' + JSON.stringify(d).slice(0, 500) : '')); if (!c) bad++; };
setTimeout(() => { console.log('[FAIL] watchdog'); process.exit(1); }, 9 * 60 * 1000).unref();
(async () => {
  const b = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] });
  try {
    const p = await (await b.newContext({ viewport: { width: 1200, height: 800 } })).newPage(), errs = []; p.on('pageerror', (e) => errs.push(String(e)));
    await p.addInitScript(() => { localStorage.clear(); localStorage.setItem('flux/photosafeNotice', 'dismissed'); localStorage.setItem('flux/guideSeen', '1'); });
    await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF && RF.UI && RF.UI.store && RF.DriveBench, null, { timeout: 60000 });
    await p.evaluate(async () => { const u = RF.UI, s = (ms) => new Promise((r) => setTimeout(r, ms)); u.setMode('D'); for (let i = 0; i < 600 && !(u.spec && u.spec.ev && u.spec.full && !u.solving); i++) await s(100); u.setDisplay('drive'); await s(1500); document.querySelector('[data-anim="popout"]').click(); RF.SpecUI.setDVMany(u, { gpuRenderer: true, debugTimings: true, gpuStages: true, scene: 'forest', density: 0.5 }); await s(4000); });
    const snap = () => p.evaluate(() => { const st = RF.DriveAnim._.S(RF.UI); return JSON.stringify([Object.entries(RF.UI.dvOpts).sort(), st.dist, st.t]); }), before = await snap();
    const r = await p.evaluate(async () => { const B = RF.DriveBench, pick = (s, names) => ({ ...s, variants: s.variants.filter(([n]) => names.includes(n)) }); const o = await B.phone({ spots: [pick(B.PHONE[0], ['wet road', 'people']), pick(B.PHONE[1], ['all trees'])], real: 20, realWarm: 5, stages: 6, stageWarm: 2 }); return { o, text: document.querySelector('[data-anim="phone-bench-out"]').textContent }; });
    const o = r.o, rows = o.rows; ok('it ran through', !o.error && !o.restoreError && rows.length === 7, { error: o.error, rows: rows.length, seconds: o.seconds });
    for (const s of ['city', 'forest hills']) { const q = rows.filter((x) => x.spot === s); ok(s + ': every row drew the same frames', new Set(q.map((x) => x.track)).size === 1 && !!q[0].track, q.map((x) => x.track)); }
    ok('every row has frame, JS, GPU and heat numbers', rows.every((x) => x.ms > 0 && x.js > 0 && x.gpu > 0 && x.heat.cpu > 0 && x.heat.gpu > 0), rows[0]);
    const wet = o.costs.find((c) => c.variant === 'wet road'); ok('switching the wet road off saves JavaScript time', wet && wet.js > 0.5, wet);
    ok('the result is on the page', /ms saved without/.test(r.text) && /Phone speed/.test(r.text)); { const after = await snap(), x = JSON.parse(before), y = JSON.parse(after), m = new Map(y[0]); ok('settings and spot came back', after === before, { spot: [x.slice(1), y.slice(1)], changed: x[0].filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(m.get(k))).map(([k, v]) => [k, v, m.get(k)]), added: y[0].filter(([k]) => !x[0].some(([q]) => q === k)) }); }
    ok('the old benchmarks are folded away', await p.evaluate(() => { const e = document.querySelector('[data-anim="mesh-ab"]').closest('details'); return !!e && !e.open && !document.querySelector('[data-anim="phone-bench"]').closest('details.dl-grp'); }));
    const m = await p.evaluate(() => { const B = RF.DriveBench, h = (cpu, gpu) => ({ cpu, gpu }), row = (variant, at, ms, heat) => ({ spot: 'x', variant, at, ms, js: ms, gpu: ms, heat }); const R = [row('everything on', 0, 20, h(30, 20)), row('a', 5, 25, h(45, 30)), row('everything on', 10, 30, h(60, 40))]; return { c: B.phoneCosts(R), n: B.phoneNoise(R, 'x', 'ms'), h: B.heatOf(R, { cpu: 30, gpu: 10 }) }; });
    ok('a phone getting slower is not blamed on the step in between', m.c.length === 1 && m.c[0].frame === 0 && m.n === 10, m); ok('heat is measured against the best this device has shown', m.h.cpu === 2 && m.h.gpu === 4 && m.h.startGpu === 2, m.h);
    const z = await p.evaluate(async () => { const B = RF.DriveBench, o = await B.sizes({ real: 20, realWarm: 5, stages: 6, stageWarm: 2 }); return { o, text: document.querySelector('[data-anim="phone-bench-out"]').textContent, rows: o.error ? [] : B.sizeRows(o), n: B.SIZES[0].variants.length }; });
    ok('picture sizes: ran through, a base row after every step, the same frames throughout', !z.o.error && !z.o.restoreError && z.o.rows.length === 2 * z.n + 1 && new Set(z.o.rows.map((x) => x.track)).size === 1, { error: z.o.error, rows: z.o.rows.length, seconds: z.o.seconds });
    { const w = (v) => (z.o.rows.find((x) => x.variant === v) || { sim: [0] }).sim[0]; ok('picture sizes: 360, 480 and 640 really are different sizes', w('360 wide') > 0 && w('360 wide') < w('480 wide') && w('480 wide') < w('everything on'), z.o.rows.map((x) => x.variant + ' ' + x.sim)); }
    ok('picture sizes: whole frames on the page, settings back', /fps  frame/.test(z.text) && z.rows.length === z.n + 1 && z.rows.every((x) => x.ms > 0) && (await snap()) === before, z.rows[0]);
    const q = await p.evaluate(async () => { const B = RF.DriveBench, S0 = B.OBJECTS[0], o = await B.objects({ spots: [{ ...S0, variants: S0.variants.filter(([n]) => /^(trees|car|people|skipping)/.test(n)) }], real: 20, realWarm: 5, stages: 6, stageWarm: 2, alone: 8 }); return { o, text: document.querySelector('[data-anim="phone-bench-out"]').textContent, left: ['SL_NO_CARS', 'SL_NO_BOXES', 'SL_NO_FURN', 'SL_NO_ACTORS', 'SL_RESEND'].filter((k) => globalThis[k]) }; });
    ok('objects: ran through on the same frames, the switches are off again', !q.o.error && !q.o.restoreError && q.o.rows.length === 7 && new Set(q.o.rows.map((x) => x.track)).size === 1 && q.left.length === 0, { error: q.o.error, tracks: q.o.rows.map((x) => x.track), left: q.left });
    { const all = q.o.rows[0], less = (n) => q.o.rows.find((x) => x.variant.startsWith(n)).tris < all.tris; ok('objects: cars and people really leave the picture', less('car') && less('people'), q.o.rows.map((x) => [x.variant, x.tris])); }
    ok('objects: JavaScript is timed with the GPU idle; result on the page, settings back', q.o.rows.every((x) => x.alone > 0) && /JS alone/.test(q.text) && (await snap()) === before, q.o.rows[0].alone);
    ok('no page errors', errs.length === 0, errs);
  } finally { await b.close(); }
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('[FAIL] ' + e.stack); process.exit(1); });
