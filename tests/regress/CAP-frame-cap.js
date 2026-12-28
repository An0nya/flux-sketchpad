/* CAP: the frame cap in the real page (option fpsCap, 12-28). Even frames at the cap, the car still drives at its speed, a heavy picture shrinks to hold the cap and turns sharp reflectors on; off = every refresh.
   node tests/regress/CAP-frame-cap.js <port> */
const pw = require(process.env.PLAYWRIGHT || 'playwright'), port = process.argv[2] || 8746;
let bad = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + ' ' + JSON.stringify(d === undefined ? null : d)); if (!c) bad++; };
(async () => {
  const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] }), p = await (await b.newContext({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 2 })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF && RF.UI && RF.UI.store && RF.DriveAnim, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    const s = (ms) => new Promise((q) => setTimeout(q, ms)), u = RF.UI, A = RF.DriveAnim._, V = A.V; for (let i = 0; i < 600 && (RF.SolverHost.loading() || u.solving); i++) await s(100); u.setMode('D'); for (let i = 0; i < 600 && !(u.spec && u.spec.ev && u.spec.full && !u.solving && u.run && u.run.ctx.done); i++) await s(100); u.setDisplay('drive');
    for (let i = 0; i < 300 && !V.three; i++) await s(100);
    RF.DriveAnim.loadState(u, await (await fetch('samples/bench/phone-hills.json')).json(), (q, k, v) => V.setOwn(k, v)); const st = A.S(u), set = (o) => { for (const k in o) V.setOwn(k, o[k]); };
    set({ oncoming: false, preceding: false, people: false, animals: false, speed: 60, simCeiling: 'low', restWhenStill: 'off', sharpReflectors: 'off', dynamicResolution: false, qualityGovernor: 'off', fpsCap: 'off' }); st.playing = true; u.redrawSpec(); await s(6000);
    const G = V.gl, d = G.draw; let at = [], load = null; G.draw = function (...a) { const z = d.apply(this, a), t = performance.now(); at.push(t); if (load) while (performance.now() - t < load()); return z; };
    const look = async (ms) => { at = []; const x = st.dist, t = performance.now(); await s(ms); const g = at.slice(1).map((v, i) => v - at[i]).sort((m, n) => m - n); return { fps: +(1000 * at.length / (performance.now() - t)).toFixed(1), mid: +g[g.length >> 1].toFixed(1), kmh: +(3600 * (st.dist - x) / (performance.now() - t)).toFixed(1) }; };
    const out = {}; out.free = await look(3000); set({ fpsCap: '30' }); await s(1000); out.c30 = await look(3000); out.skips = V.capSkips; out.refresh = V.cap && [V.cap.gap, V.cap.gaps.slice(-16).map(Math.round).join()];
    set({ dynamicResolution: true }); const px = () => V.p.w * V.p.h, full = px(); load = () => 45 * px() / full; await s(9000); out.dyn = Object.assign(await look(2000), { w: V.p.w, scale: V.renderScale, sharp: !!V.p.canvas }); load = null; set({ dynamicResolution: false }); await s(1500); out.back = { w: V.p.w, sharp: !!V.p.canvas };
    V.noProbe = true; out.bench = await look(1500); V.noProbe = false; out.sel = document.querySelector('[data-anim="fps-cap"]').value; G.draw = d; return out; });
  ok('capped at 30: about 30 frames a second, evenly (every nth refresh: 33 on a 100 Hz screen)', r.c30.fps > 26 && r.c30.fps < 34.5 && Math.abs(r.c30.mid - r.refresh[0]) < 3, [r.c30, r.refresh]); ok('off: faster than that', r.free.fps > 36, r.free); ok('the car drives as fast either way', Math.abs(r.c30.kmh - r.free.kmh) < 0.08 * r.free.kmh, [r.c30.kmh, r.free.kmh]);
  ok('a heavy picture shrinks, not under 340 wide, and holds the cap', r.dyn.scale < 1 && r.dyn.w >= 340 && r.dyn.fps > 25, r.dyn); ok('and far reflectors and lines turn sharp', r.dyn.sharp && !r.back.sharp && r.back.w > r.dyn.w, r.back); ok('a benchmark ignores the cap', r.bench.fps > 36, r.bench); ok('the control shows it', r.sel === '30'); ok('no page errors', !errs.length, errs);
  await b.close(); console.log(bad ? bad + ' failed' : 'CAP: all checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('[FAIL] ' + e.message.slice(0, 400)); process.exit(1); });
