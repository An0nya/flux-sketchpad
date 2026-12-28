/* EM: the eye dimming meter (option eyeMeter, 12-28). Full with no glare, lower with a car's headlamps in our eyes, agrees with the exposure the picture is drawn with, gone off adapt or switched off; the fps line shows
   our JavaScript time and the picture size, not the air beam table. node tests/regress/EM-eye-meter.js <port> [shot.png] */
const pw = require(process.env.PLAYWRIGHT || 'playwright'), port = process.argv[2] || 8746, shot = process.argv[3];
let bad = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + ' ' + JSON.stringify(d === undefined ? null : d)); if (!c) bad++; };
(async () => {
  const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] }), p = await (await b.newContext({ viewport: { width: 1100, height: 760 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF && RF.UI && RF.UI.store && RF.DriveAnim, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    const s = (ms) => new Promise((q) => setTimeout(q, ms)), u = RF.UI, A = RF.DriveAnim._, V = A.V; for (let i = 0; i < 600 && (RF.SolverHost.loading() || u.solving); i++) await s(100); u.setMode('D'); for (let i = 0; i < 600 && !(u.spec && u.spec.ev && u.spec.full && !u.solving && u.run && u.run.ctx.done); i++) await s(100); u.setDisplay('drive');
    for (let i = 0; i < 300 && !V.three; i++) await s(100);
    RF.DriveAnim.loadState(u, await (await fetch('samples/bench/phone-hills.json')).json(), (q, k, v) => V.setOwn(k, v)); const st = A.S(u), set = (o) => { for (const k in o) V.setOwn(k, o[k]); };
    set({ oncoming: false, preceding: false, speed: 40, simCeiling: 'small', expMode: 'adapt', glare: 'rain', eyeModel: 'off', visibility: null, weather: 'clear', fpsCounter: true, eyeMeter: true }); st.playing = true; u.redrawSpec(); await s(5000);
    const el = V.dimLab, read = () => ({ hidden: el.hidden, h: parseFloat(el.querySelector('i').style.height), text: el.textContent }), out = {}; out.dark = read(); out.fps = V.fpsLab.textContent;
    set({ oncoming: true, trafficDensity: 4 }); let low = null; for (let i = 0; i < 150; i++) { await s(100); const q = read(); if (!low || q.h < low.h) low = Object.assign(q, { want: 100 * Math.max(0, 1 - Math.max(0, Math.log2(Math.pow(2, u.dvOpts.ev) / RF.Drive.L_REF / V.adapt.k)) / 6) }); if (low.h < 55 && i > 20) break; } st.playing = false; out.glare = low;
    return out; });
  if (shot) await p.screenshot({ path: shot });
  const off = await p.evaluate(async () => { const s = (ms) => new Promise((q) => setTimeout(q, ms)), V = RF.DriveAnim._.V, st = RF.DriveAnim._.S(RF.UI); st.playing = true; V.setOwn('eyeMeter', false); await s(800); const a = V.dimLab.hidden; V.setOwn('eyeMeter', true); V.setOwn('expMode', 'fixed'); await s(800); return [a, V.dimLab.hidden, RF.UI.dvOpts.expMode]; });
  ok('no glare: the bar is full', !r.dark.hidden && r.dark.h > 97, r.dark); ok('oncoming headlamps lower it', r.glare.h < 90 && /1\//.test(r.glare.text), r.glare); ok('and by what the exposure really lost', Math.abs(r.glare.h - r.glare.want) < 4, [r.glare.h, r.glare.want]);
  ok('hidden when switched off, and when the exposure does not adapt', off[0] && off[1], off); ok('fps line: JavaScript time and picture size, no air beam table', /JS \d+ ms/.test(r.fps) && /\d+×\d+/.test(r.fps) && !/air beam/.test(r.fps), r.fps); ok('no page errors', !errs.length, errs);
  await b.close(); console.log(bad ? bad + ' failed' : 'EM: all checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('[FAIL] ' + e.message.slice(0, 400)); process.exit(1); });
