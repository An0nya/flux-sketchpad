// Building meshes on the endless road (js/drive-three-buildmesh.js): every design builds, faces outwards, stays near its box and stays light.
'use strict';
const RFx = require('./load.js').load(), W = RFx.RoadWorld, T = RFx.Touge; let bad = 0; const ok = (n, c, d) => { console.log((c ? '[ok] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!c) bad++; };
globalThis.RF = globalThis.RF || RFx;
const lane = 3.5, P = (o) => ({ lane, us: true, touge: true, mountainPass: true, meshRail: true, meshLamps: true, meshSigns: true, src: { tiles: { flags: {}, density: 1.5, lamps: 'sodium' }, traffic: null }, ...o });
const at = (settings, dist, p) => { T.usePlan(null); T.usePlan({ seed: 7, settings, dist, lane }); return W.build(p, T.route(dist, lane), T.ground, dist, 10); };
(async () => {
  const { buildingGeometry } = await import('file://' + require('path').join(__dirname, '..', 'js', 'drive-three-buildmesh.js'));
  const keys = new Set(), recs = []; let pairs = true, front = true;
  for (const s of ['{"settlement":"city"}', '{"settlement":"suburb"}', '{"settlement":"rural"}']) for (let d = 300; d < 40000; d += 290) { const w = at(s, d, P({})), all = w.furn.filter((q) => q.building), b = all.filter((q) => !q.key.startsWith('bld-f')) /* a fuel stop has several boxes to its one mesh */, o = w.K.O.filter((q) => q.cls === 'building'); pairs = pairs && b.length === o.length && o.every((q) => q.meshed);
    for (const q of all) keys.add(q.key);
    b.forEach((q, i) => { recs.push(q); const A = T.route(d, lane), here = Math.abs(A.frame(q.o[0], q.o[1]).off), fwd = Math.abs(A.frame(q.o[0] - 3 * q.y[0], q.o[1] - 3 * q.y[1]).off); if (!(fwd < here)) front = false; }); }
  ok('every building box has a mesh in its place', pairs && recs.length > 500, recs.length + ' buildings, ' + keys.size + ' designs'); ok('its front faces the road', front);
  ok('city, suburb and countryside designs all turn up', keys.has([...keys].find((k) => k.startsWith('bld-f'))) && ['c', 's', 'r'].every((z) => [...keys].filter((k) => k.startsWith('bld-' + z)).length > 15));
  let fin = true, out = 0, most = 0, sum = 0, big = '', flat = 0, side = 0;
  for (const k of keys) { const { geometry: g, triangles } = buildingGeometry(k), p = g.attributes.position.array, n = g.attributes.normal.array, ix = g.index.array, [, , , a, b, c] = k.split('-').map((v) => v / 100); sum += triangles; if (triangles > most) { most = triangles; big = k; }
    for (const name in g.attributes) for (const v of g.attributes[name].array) if (!Number.isFinite(v)) fin = false;
    for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i]) > a + 1.2 || p[i + 1] > b + 1.2 || p[i + 1] < -b - 2.8 || p[i + 2] > c + 3) out++;
    const had = new Set();   // a piece seen from both sides carries its triangles twice, the second time the other way round
    for (let i = 0; i < ix.length; i += 3) { const [A, B, C] = [0, 1, 2].map((q) => ix[i + q] * 3), e = [0, 1, 2].map((q) => p[B + q] - p[A + q]), f = [0, 1, 2].map((q) => p[C + q] - p[A + q]), x = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], L = Math.hypot(...x); if (L < 1e-6) { flat++; continue; } const id = [A, B, C].sort((v, w) => v - w).join(); if (had.has(id)) { if ((x[0] * n[A] + x[1] * n[A + 1] + x[2] * n[A + 2]) / L > -.99) side++; continue; } had.add(id); if ((x[0] * n[A] + x[1] * n[A + 1] + x[2] * n[A + 2]) / L < .99) side++; } }
  ok('all numbers finite', fin); ok('nothing sticks out far past the box the sight tests use', !out, out); ok('no empty triangles, and each wall keeps the direction it was drawn in', !flat && !side, flat + ' / ' + side); ok('light enough', most < 2600, 'most ' + most + ' (' + big + '), average ' + Math.round(sum / keys.size));
  const off = at('{"settlement":"city"}', 600, P({ meshRail: false, meshLamps: false, meshSigns: false })); ok('without mesh furniture the plain boxes are drawn', !off.furn.some((q) => q.building) && off.K.O.some((q) => q.cls === 'building' && !q.meshed));
  console.log(bad ? bad + ' failed' : 'all drive-buildmesh checks passed'); process.exit(bad ? 1 : 0);
})();
