// WETREFL (11-30, Anya: a street lamp whose direct light misses the eye, or that is hidden, still glares off wet pavement): node tests/wet-reflection.js
// exits 1 on any failure. The wet glare (wetVeil) of a street lamp takes the lamp's candela toward its reflection point and tests the reflection's own path
// (lamp -> road point -> eye); wetGlareFlat (the old wet glare) keeps the old rule (no direct glare = no reflection).
//  1. a cut-off LED lamp (class III, dark from 80 deg) 40 m ahead: no direct glare (81.7 deg to the eye); its reflection (78 deg) is there; the old rule drops it.
//  2. the lamp head hidden by an object high on the sight line, the reflection path clear: no direct glare, the reflection is there; the old rule drops it.
//  3. an object blocking both the sight line and the reflection path: no reflection.
//  4. a plain visible lamp (no street direction), nothing in the way: the new rule = the old, bytes.
//  5. the pass wrapper (zero-height route): a hidden lamp still yields its reflection.
const RF = require('./load.js').load(), D = RF.Drive, T = RF.Touge;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
const eye = [-2, 0.37, 1.2], base = { wetVeil: true, wetness: 1, wetSheen: true, wetModel: 'ggx', lampClass: 'III', lampKind: 'led' };
const gs = (L, objs, o) => D.glareSources(objs || [], eye, objs || [], Object.assign({ lights: [L] }, base, o));
const above = (g) => g.filter((r) => r[2] > 0), below = (g) => g.filter((r) => r[2] < 0);
const cut = { x: 38, y: 2, z: 7, cd: 900, rgb: [1, 1, 1], street: [0, -1] };
// 1
{ const dCd = D.lampEyeCd(cut, eye, base), g = gs(cut), o = gs(cut, null, { wetGlareFlat: true });
  ok('cut-off lamp: dark toward the eye, its reflection glares; the old rule drops it', dCd === 0 && !above(g).length && below(g).length === 1 && !o.length, { directCd: dCd, newMirror: below(g).length, old: o.length }); }
// 2 and 3: a vertical cylinder at x = 20 on the line (the direct sight line is ~4.4 m up there, the lamp -> road leg ~3.3 m)
{ const L = { x: 38, y: 0.37, z: 7, cd: 900, rgb: [1, 1, 1] }, high = { k: 'cyl', x: 20, y: 0.37, r: 0.4, z0: 4, z1: 6 }, tall = { k: 'cyl', x: 20, y: 0.37, r: 0.4, z0: 0, z1: 6 };
  const g = gs(L, [high]), o = gs(L, [high], { wetGlareFlat: true }), t = gs(L, [tall]);
  ok('lamp head hidden, reflection path clear: the reflection glares; the old rule drops it', !above(g).length && below(g).length === 1 && !o.length, { newMirror: below(g).length, old: o.length });
  ok('object across both paths: no reflection', !t.length, { n: t.length }); }
// 4
{ const L = { x: 30, y: -3, z: 8, cd: 1000, rgb: [1, 0.8, 0.5] };
  ok('plain visible lamp: new rule = old, bytes', JSON.stringify(gs(L)) === JSON.stringify(gs(L, null, { wetGlareFlat: true }))); }
// 5
{ const A = T.elevate(T.route(500, 3.5, true), 500, 3.5, true, () => 0), q = A.surface(38, 0.37), L = { x: q.p[0], y: q.p[1], z: 7, cd: 900, rgb: [1, 1, 1] };
  const f = A.frame(20, 0.37), c = A.at(f.s, f.off).p, high = { k: 'cyl', x: c[0], y: c[1], r: 0.4, z0: 4, z1: 6 };
  const g = T.glareSources([high], 500, A, Object.assign({ lights: [L] }, base)), o = T.glareSources([high], 500, A, Object.assign({ lights: [L], wetGlareFlat: true }, base));
  ok('pass wrapper: a hidden lamp still yields its reflection (old: nothing)', !above(g).length && below(g).length === 1 && !o.length, { newMirror: below(g).length, old: o.length }); }
console.log(fails ? 'wet-reflection: ' + fails + ' FAILED' : 'all wet-reflection checks passed');
process.exit(fails ? 1 : 0);
