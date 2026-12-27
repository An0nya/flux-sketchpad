/* RS: rest when nothing moves (option restWhenStill, 12-27). Parked on the pass with no traffic: about 5 draws a second, and the picture left up is the one a fresh draw gives.
   A changed setting draws at once; driving off, rain and the option off draw every frame; an oncoming car coming nearer ends the rest, one that has passed does not; resting does not disturb the traffic.
   node tests/regress/RS-rest-still.js <port> */
const pw = require(process.env.PLAYWRIGHT || 'playwright'), port = process.argv[2] || 8746;
let bad = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + ' ' + JSON.stringify(d === undefined ? null : d)); if (!c) bad++; };
(async () => {
  const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] }), p = await (await b.newContext({ viewport: { width: 1100, height: 760 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF && RF.UI && RF.UI.store && RF.DriveAnim, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    const s = (ms) => new Promise((q) => setTimeout(q, ms)), u = RF.UI, A = RF.DriveAnim._, V = A.V; for (let i = 0; i < 600 && (RF.SolverHost.loading() || u.solving); i++) await s(100); u.setMode('D'); for (let i = 0; i < 600 && !(u.spec && u.spec.ev && u.spec.full && !u.solving && u.run && u.run.ctx.done); i++) await s(100); u.setDisplay('drive');
    for (let i = 0; i < 300 && !V.three; i++) await s(100);
    RF.DriveAnim.loadState(u, await (await fetch('samples/bench/phone-hills.json')).json(), (q, k, v) => V.setOwn(k, v)); const st = A.S(u), set = (o) => { for (const k in o) V.setOwn(k, o[k]); };
    set({ oncoming: false, preceding: false, people: false, animals: false, speed: 0, simCeiling: 'small', restWhenStill: 'off' }); st.playing = true; u.redrawSpec(); for (let i = 0; i < 200 && !(st.camera && st.camera.v < 0.001); i++) await s(100); await s(1500);   // the car brakes to a stop first
    const count = async (ms) => { const f = V.frames, n = V.rests || 0, t = performance.now(); await s(ms); const q = (performance.now() - t) / 1000; return { draws: +((V.frames - f) / q).toFixed(1), rests: +(((V.rests || 0) - n) / q).toFixed(1) }; };
    const out = { gpu: !!V.three }; out.off = await count(1500);
    set({ restWhenStill: 'on' }); await s(1500); out.still = await count(3000); out.label = V.fpsLab ? V.fpsLab.textContent : '';
    { const a = A.readHdr().slice(), d = st.dist; A.frame(); const c = A.readHdr(); let top = 0, sum = 0; for (let i = 0; i < a.length; i++) if (i % 4 !== 3) { top = Math.max(top, Math.abs(a[i] - c[i])); sum = Math.max(sum, a[i]); } out.same = { rel: top / sum, moved: st.dist - d }; }
    await s(3500); { const f = V.frames; set({ ev: (u.dvOpts.ev || 0) + 1 }); await new Promise((q) => requestAnimationFrame(() => requestAnimationFrame(q))); out.setting = V.frames - f; set({ ev: (u.dvOpts.ev || 0) - 1 }); }
    set({ oncoming: true }); await s(300);
    const cars = () => ((V.src.traffic.state || {}).cars || []).filter((c) => c.kind === 'oncoming');
    const rows = []; for (const [x, n] of [[120, 'coming'], [-40, 'passed']]) { for (let i = 0; i < 20; i++) { const T = V.src.traffic.state; if (T) { T.cars = T.cars.slice(0, 1); if (!T.cars.length) { await s(100); continue; } T.cars[0].x = st.dist + x; T.cars[0].v = n === 'coming' ? 8 : 12; break; } await s(100); } if (n === 'passed') await s(2500); const x0 = cars().map((c) => c.x - st.dist); rows.push([n, await count(1500), x0.map(Math.round), cars().map((c) => Math.round(c.x - st.dist))]); }
    out.cars = rows;
    set({ oncoming: false }); await s(3000); out.again = await count(1200); set({ speed: 40 }); await s(300); out.driving = await count(1500);
    return out; });
  ok('GPU renderer', r.gpu); ok('option off: every frame is drawn', r.off.rests === 0 && r.off.draws > 15, r.off); ok('parked, nothing moving: about 5 draws a second', r.still.rests > 10 && r.still.draws > 2 && r.still.draws < 7, r.still); ok('the fps label says so, when shown', !r.label || /resting/.test(r.label), r.label);
  ok('the picture left up is what a fresh draw gives', r.same.rel < 0.01 && r.same.moved === 0, r.same); ok('a setting changed while resting draws at once', r.setting >= 1, r.setting);
  ok('an oncoming car coming nearer: full speed', r.cars[0][1].rests === 0 && r.cars[0][3][0] < r.cars[0][2][0], r.cars[0]); ok('a passed one: resting, and it still drives on', r.cars[1][1].rests > 5 && (!r.cars[1][3].length || r.cars[1][3][0] < r.cars[1][2][0]), r.cars[1]);
  ok('rests again when the road is empty', r.again.rests > 5, r.again); ok('driving: every frame', r.driving.rests === 0 && r.driving.draws > 15, r.driving); ok('no page errors', !errs.length, errs);
  await b.close(); console.log(bad ? bad + ' failed' : 'RS: all checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('[FAIL] ' + e.message.slice(0, 400)); process.exit(1); });
