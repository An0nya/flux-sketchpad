// DRYGRAZE (12-01, option dryStreaks; Anya: dry streaks appear only at glancing angles from more distant sources, on relatively new smooth roads; scale with the road surface,
// nearly invisible on most): node tests/dry-graze.js, exits 1 on any failure.
//  1. off / sheen off / wetness 1 -> no dry lobe; the surface table orders tar-snake > fresh > stock > concrete > old (weight), and the reverse for roughness.
//  2. the law: at the mirror point of a street lamp (8 m up), the dry lobe relative to the wet lobe grows with distance (20 m -> 150 m: x5 or more): grazing light reads smooth.
//  3. CPU frame, dry road (wetness 0): dryStreaks on changes the frame; off = absent (bytes); tar-snake's streak > stock's > old's; the far lamp keeps a larger share of its
//     wet-road streak than the near one.
//  4. the old floor is gone: dryStreaks at wetness 0 is not the 0.25-wet frame.
const RF = require('./load.js').load(), D = RF.Drive;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
// 1
{ const s = (x) => D.dryLobeOf(Object.assign({ dryStreaks: true, wetSheen: true, wetness: 0, roadSurfaces: true, roadSurface: x }, {}));
  ok('off / sheen off / wetness 1 -> null', D.dryLobeOf({ wetSheen: true, wetness: 0 }) === null && D.dryLobeOf({ dryStreaks: true, wetness: 0 }) === null && D.dryLobeOf({ dryStreaks: true, wetSheen: true, wetness: 1 }) === null);
  const order = ['tar-snake', 'fresh', 'stock', 'concrete', 'old'].map(s);
  ok('weight: tar-snake > fresh > stock > concrete > old; roughness the reverse (non-decreasing)', order.every((q, i) => !i || (q.k < order[i - 1].k && q.a >= order[i - 1].a)), order.map((q) => [q.a, q.k]));
  ok('roadSurfaces off = stock', JSON.stringify(D.dryLobeOf({ dryStreaks: true, wetSheen: true, wetness: 0, roadSurface: 'tar-snake' })) === JSON.stringify(s('stock'))); }
// 2
{ const eye = [0, 0, 1.2], rel = (x) => { const L = [x, 0, 8], k = eye[2] / (eye[2] + L[2]), P = [k * x, 0, 0], v = D.dryLobeOf({ dryStreaks: true, wetSheen: true, wetness: 0 });
    const d = [L[0] - P[0], L[1] - P[1], L[2] - P[2]], w = [eye[0] - P[0], eye[1] - P[1], eye[2] - P[2]], wl = Math.hypot(...w);
    return D.dryGGX(...d, w[0] / wl, w[1] / wl, w[2] / wl, v.a, v.s0) / D.wetGGX(...d, w[0] / wl, w[1] / wl, w[2] / wl); };
  const r20 = rel(20), r150 = rel(150);
  ok('dry / wet lobe at the mirror point grows with distance (150 m vs 20 m: x5+)', r150 > 5 * r20, { r20: +r20.toPrecision(3), r150: +r150.toPrecision(3) }); }
// 3, 4
{ const W = 96, H = 72, eye = [0, 0, 1.2];
  const frame = (look, x) => D.render({ w: W, h: H, hfov: 50, lamps: [], lut: D.lutFrom(() => 0), conv: 'A', lane: 3.5, eye, scene: { objects: [], markings: [], verge: ['gravel', 1.5, 'grass'] }, pointLights: [{ x: x || 60, y: 0, z: 8, cd: 900, rgb: [1, 1, 1] }],
    look: Object.assign({ RL: 0.2, ambient: 0.5, wetModel: 'ggx', wetSheen: true, wetness: 0 }, look) }).rgb;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const sum = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.max(0, a[i] - b[i]); return s; };
  const base = frame({}), on = frame({ dryStreaks: true });
  ok('dryStreaks off = absent (bytes)', same(base, frame({ dryStreaks: false })));
  ok('dryStreaks on changes the dry frame', !same(base, on));
  const st = (sf) => sum(frame({ dryStreaks: true, roadSurfaces: true, roadSurface: sf }), base), T = st('tar-snake'), S = sum(on, base), O = st('old');
  ok('streak light: tar-snake > stock > old', T > S && S > O, { tar: T, stock: S, old: O });
  const share = (x) => { const b = frame({}, x); return sum(frame({ dryStreaks: true }, x), b) / (sum(frame({ wetness: 1 }, x), b) || 1); }, n = share(15), f = share(150);
  ok('far lamp keeps a larger share of its wet streak than a near one', f > n, { near15: +n.toPrecision(3), far150: +f.toPrecision(3) });
  ok('the old floor is gone: not the 0.25-wet frame', !same(on, frame({ wetness: 0.25 }))); }
console.log(fails ? fails + ' FAILED' : 'all dry-graze checks passed');
process.exit(fails ? 1 : 0);
