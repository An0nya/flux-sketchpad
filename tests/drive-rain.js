// Rain (js/drive-rain.js, js/drive-three-rain.js): when it falls, the roof over it, the wipers, the box of drops, the final pass and the weather row.
'use strict';
const path = require('path'), fs = require('fs'), RF = require('./load.js').load(), W = RF.Rain, T = RF.Touge, P = RF.DrivePresets; globalThis.RF = globalThis.RF || RF; let bad = 0; const ok = (n, c, d) => { console.log((c ? '[ok] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!c) bad++; };
const o = { gpuRenderer: true, mountainPass: true, rainFall: 'steady', windscreen: 'wipers' };
(async () => {
  T.usePlan(null); ok('off, on flat scenes and on the CPU renderer there is no rain', !W.state({ ...o, rainFall: 'off' }, 0, 0, 20) && !W.state({ ...o, mountainPass: false }, 0, 0, 20) && !W.state({ ...o, gpuRenderer: false }, 0, 0, 20) && !!W.state(o, 0, 0, 20));
  // tunnels: the roof the rain sees is the tunnel the road has; the glass dries inside it
  let seen = 0, wrong = 0, dried = 0; T.usePlan({ seed: 7, settings: '{"road":"dense-highway","relief":"mountain"}', dist: 0, lane: 3.5 });
  for (let d = 0; d < 60000; d += 7) { T.usePlan({ seed: 7, settings: '{"road":"dense-highway","relief":"mountain"}', dist: d, lane: 3.5 }); const q = T.plan.tile(Math.floor(d / 200)), e = q.event, inside = !!(e && e.type === 'tunnel' && d > q.s0 + e.a && d < q.s0 + e.b), s = W.state(o, d, 0, 25), under = !!(s.roof && s.roof[0] < 0 && s.roof[1] > 0); seen += inside; if (inside !== under) wrong++; if (inside && s.glass < .05) dried++; if (!inside && s.glass !== 1) wrong++; }
  T.usePlan(null); ok('rain stops exactly where the tunnel is, and the glass dries', seen > 20 && !wrong && dried > 0, seen + ' places in tunnels, ' + wrong + ' wrong, ' + dried + ' dry');
  // wipers: right after the blade passes a point its age is 0 and it never exceeds one cycle
  let most = 0, least = 9, neg = 0; for (const r of Object.values(W.RAIN)) for (let a = 0; a <= 1; a += .05) { let lo = 9; for (let c = 0; c < r.wipe; c += .005) { const v = W.sinceWipe(a, c, r.wipe, r.sweep); if (v < 0) neg++; lo = Math.min(lo, v); most = Math.max(most, v / r.wipe); } least = Math.min(least, lo); if (lo > .01) neg++; }
  ok('wipers: every point is wiped each cycle and never waits longer than one', !neg && most <= 1.0001, 'longest wait ' + most.toFixed(2) + ' cycles'); ok('a sweep out and back fits in every cycle', Object.values(W.RAIN).every((r) => 2 * r.sweep < r.wipe));
  // the final pass text
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'drive-anim.js'), 'utf8'), get = (n) => src.match(new RegExp('const ' + n + ' = `([\\s\\S]*?)`;'))[1]; let fine = true; for (const n of ['FS_FINAL', 'FS_FINAL_GM']) { const t = W.withRain(get(n)); fine = fine && t.split('uv = rainLens(uv);').length === 2 && t.includes('gWipe * (') && t.indexOf('rainLens(uv);') < t.indexOf('vec3 dir'); } ok('both final passes take the glass, before the lamps\' glare is placed', fine);
  let threw = false; try { W.withRain('void main() {}'); } catch (e) { threw = true; } ok('and a changed pass is an error, not a dry windscreen', threw);
  // the box of drops: small numbers on a long drive, and the drops stand still over the road as the car moves
  const M = await import('file://' + path.join(__dirname, '..', 'js', 'drive-three-rain.js')); let range = true, still = 0; for (const d of [0, 1e3, 1e6]) for (const t of [0, 5, 1e4]) { range = range && M.shiftOf(d, t).every((v) => v >= 0 && v < 1); const a = M.shiftOf(d, t)[0], b = M.shiftOf(d + 1, t)[0], step = ((a - b) % 1 + 1) % 1; still = Math.max(still, Math.abs(step * M.BOX[0] - 1)); } ok('drops keep their place over the road', range && still < 1e-3, still.toExponential(1) + ' m off');
  // the weather row
  const def = RF.Options.defaults(), row = P.ROWS[0], back = row.steps.map(([id]) => P.stepOf(Object.assign({}, def, P.stepPatch(def, 'weather', id)), 'weather')); ok('each weather step reads back as itself, and the shipped default is clear', back.join() === row.steps.map((s) => s[0]).join() && P.stepOf(def, 'weather') === 'clear', back.join());
  const wet = Object.assign({}, def, P.levelPatch(def, 'full')), kept = P.stepPatch(wet, 'weather', 'rain'); ok('rain leaves a wet road look you chose alone, and gives a bare one streaks', !('wetSheen' in kept) && P.stepPatch(def, 'weather', 'rain').wetSheen === true); ok('whole-look levels do not touch the weather', !['weather', 'wetness', 'rainFall', 'windscreen'].some((k) => k in P.levelPatch(def, 'full')));
  console.log(bad ? bad + ' failed' : 'all drive-rain checks passed'); process.exit(bad ? 1 : 0);
})();
