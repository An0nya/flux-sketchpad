// Skinned deer and people (js/drive-three-actormesh.js): the skin follows the posed skeleton, stays finite, stands on the ground and faces outward.
'use strict';
const path = require('path'), RFx = require('./load.js').load(), M = RFx.Drive.Models; globalThis.RF = globalThis.RF || RFx; let bad = 0;
const ok = (n, c, d) => { console.log((c ? '[ok] ' : '[FAIL] ') + n + (d ? '  - ' + d : '')); if (!c) bad++; };
(async () => {
  const A = await import('file://' + path.join(__dirname, '..', 'js', 'drive-three-actormesh.js'));
  const pose = (kind, o) => { const m = M.build(kind, { x: 0, y: 0, ...o }), P = m.pose, g = m.z - P.zc; return { ...P, m, point: (q) => { const w = P.point(q); return [w[0], w[1], w[2] + g]; } }; };
  const box = (B) => { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = 0; i < B.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], B.pos[i]); hi[i % 3] = Math.max(hi[i % 3], B.pos[i]); } return { lo, hi }; };
  const cases = []; for (let d = 0; d < 3; d += .13) cases.push(['person', { id: 'w', motion: M.pedestrian(d).motion }], ['deer', { id: 'd', x: 10, motion: M.locomotion('deer', d, 3.8, d > 0, 'bound') }], ['deer', { id: 'e', x: 10, face: -1, attention: { up: Math.min(1, d / 2), turn: Math.min(1, d / 2), state: 'turning' } }]);
  let finite = true, lowest = 9, deepest = 9, tallP = 0, tallD = 0, tris = 0;
  for (const [k, o] of cases) { const B = A.skin([pose(k, o)]), b = box(B); finite = finite && B.pos.every(Number.isFinite) && B.nor.every(Number.isFinite) && Math.max(...B.idx) < B.mat.length; deepest = Math.min(deepest, b.lo[2]); if (k === 'person') { lowest = Math.min(lowest, b.lo[2]); tallP = Math.max(tallP, b.hi[2]); } else tallD = Math.max(tallD, b.hi[2]); tris = Math.max(tris, B.idx.length / 3); }
  ok('every pose gives finite points, normals and indices', finite, cases.length + ' poses');
  ok('feet on the ground, not under it', lowest > -.02 && lowest < .03 && deepest > -.03, 'lowest point ' + lowest.toFixed(3) + ' m, all ' + deepest.toFixed(3));
  ok('sizes: person under 1.95 m, deer (antlers) under 2.3 m', tallP > 1.6 && tallP < 1.95 && tallD < 2.3, tallP.toFixed(2) + ', ' + tallD.toFixed(2));
  ok('under 5000 triangles each', tris < 5000, String(tris));
  const B = A.skin([pose('person', { id: 'w' }), pose('deer', { id: 'd', x: 10 })]); let agree = 0; const n = B.idx.length / 3, P = (i) => B.pos.slice(3 * i, 3 * i + 3);
  for (let t = 0; t < n; t++) { const [a, b, c] = [0, 1, 2].map((j) => B.idx[3 * t + j]), p = P(a), q = P(b), r = P(c), u = q.map((v, i) => v - p[i]), v = r.map((w, i) => w - p[i]), N = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; if (N[0] * B.nor[3 * a] + N[1] * B.nor[3 * a + 1] + N[2] * B.nor[3 * a + 2] >= -1e-9) agree++; }
  ok('triangles face the way their normals point', agree / n > .97, (100 * agree / n).toFixed(1) + ' %');
  const L = (id) => JSON.stringify(A.skin([pose('deer', { id, x: 10 })]).mat.length); ok('same id, same animal', L('q1') === L('q1'));
  const w = pose('person', { id: 'w', motion: M.pedestrian(.4).motion }); ok('the skeleton is the traced one', w.legs.length === 2 && w.m.feet.every((f, i) => Math.hypot(f.p[0] - w.legs[i].foot[0], f.p[1] - w.legs[i].foot[1]) < 1e-9));
  // detail by size in the picture: far figures lose triangles, not shape
  for (const [k, o] of [cases[3], cases[1], cases[5]]) { const q = pose(k, o), F = A.skin([q]), f = box(F); for (const level of [1, 2]) { const Q = A.skin([{ ...q, level }]), b = box(Q), off = Math.max(...b.lo.map((v, i) => Math.abs(v - f.lo[i])), ...b.hi.map((v, i) => Math.abs(v - f.hi[i]))), part = Q.idx.length / F.idx.length; let good = 0; const n = Q.idx.length / 3, at = (i) => Q.pos.slice(3 * i, 3 * i + 3);
      for (let t = 0; t < n; t++) { const [a, b2, c] = [0, 1, 2].map((j) => Q.idx[3 * t + j]), p = at(a), u = at(b2).map((v, i) => v - p[i]), v = at(c).map((w2, i) => w2 - p[i]); if ((u[1] * v[2] - u[2] * v[1]) * Q.nor[3 * a] + (u[2] * v[0] - u[0] * v[2]) * Q.nor[3 * a + 1] + (u[0] * v[1] - u[1] * v[0]) * Q.nor[3 * a + 2] >= -1e-9) good++; }
      ok(k + ' at detail ' + level + ': same outline within 5 cm, fewer triangles, facing outward', off < .05 && part < (level === 1 ? .62 : .4) && good / n > .95 && Q.nor.every(Number.isFinite), 'off ' + (100 * off).toFixed(1) + ' cm, ' + Math.round(100 * part) + ' % of the triangles, ' + (100 * good / n).toFixed(1) + ' % facing out'); } }
  ok('detail follows the size in the picture', A.levelOf(100) === 0 && A.levelOf(40) === 1 && A.levelOf(10) === 2 && A.levelOf(NaN) === 0);
  console.log(bad ? bad + ' FAILED' : 'all drive-actormesh checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
