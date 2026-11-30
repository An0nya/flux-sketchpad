// TOWN (option distantLights, 11-30): node tests/town.js — exits 1 on any failure. The GPU side is tests/regress/TOWN-lights.js.
//  1. RF.Touge.absPose (the car's pose in absolute route coordinates) agrees with the route's own frame: a point 50 m ahead in the car's
//     frame, moved into absolute coordinates with absPose(d), is absPose(d + 50), heading included (exact arcs, so to 1 mm).
//  2. the road stays within 2.5 km of the origin over 20 km, so lights 4 km out or more never come near it.
//  3. the light list is deterministic, under TOWN_N_MAX, every light 4-18 km from the origin on the valley floor, intensities 15-400 cd.
const RF = require('./load.js').load(), T = RF.Touge;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!c) fails++; };
(async () => {
  let worst = 0;
  for (const d0 of [0, 230, 500, 1111, 2946.2, 7000, 13454]) {
    const A = T.route(d0, 3.5, false), q = A.at(50, 0), P0 = T.absPose(d0), P1 = T.absPose(d0 + 50), c = Math.cos(P0.a), s = Math.sin(P0.a);
    const ex = P0.x + q.p[0] * c - q.p[1] * s - P1.x, ey = P0.y + q.p[0] * s + q.p[1] * c - P1.y;
    let da = Math.atan2(q.t[1], q.t[0]) + P0.a - P1.a; da = Math.atan2(Math.sin(da), Math.cos(da));
    worst = Math.max(worst, Math.hypot(ex, ey), Math.abs(da) * 1000);
  }
  ok('absPose agrees with the route frame (7 stations, 50 m ahead)', worst < 1e-3, worst.toExponential(2));
  let r = 0; for (let d = 0; d < 20000; d += 25) { const P = T.absPose(d); r = Math.max(r, Math.hypot(P.x, P.y)); }
  ok('the road stays within 2.5 km of the origin over 20 km', r < 2500, r.toFixed(0) + ' m');
  const M = await import('../js/drive-three-town.js'), L = M.townLights(), L2 = M.townLights(), n = L.length / 7;
  ok('light list deterministic', L.length === L2.length && L.every((v, i) => v === L2[i]));
  ok('light count 1..TOWN_N_MAX', n > 0 && n <= M.TOWN_N_MAX, n);
  let dMin = Infinity, dMax = 0, zOk = true, iOk = true;
  for (let i = 0; i < n; i++) { const d = Math.hypot(L[i * 7], L[i * 7 + 1]); dMin = Math.min(dMin, d); dMax = Math.max(dMax, d); if (L[i * 7 + 2] < M.VALLEY_Z - 1 || L[i * 7 + 2] > M.VALLEY_Z + 121) zOk = false; if (!(L[i * 7 + 3] >= 15 && L[i * 7 + 3] <= 400.01)) iOk = false; }
  ok('every light 4-18 km from the origin (the far town Gaussian tail)', dMin > 4000 && dMax < 18000, dMin.toFixed(0) + '..' + dMax.toFixed(0) + ' m');
  ok('every light on the valley floor (VALLEY_Z .. +120 m)', zOk);
  ok('intensities 15-400 cd', iOk);
  console.log(fails ? 'town: ' + fails + ' FAILED' : 'all town checks passed');
  process.exit(fails ? 1 : 0);
})();
