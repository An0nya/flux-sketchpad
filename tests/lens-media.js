// Lens elements + medium tracking (projector bench v1.1).  node tests/lens-media.js — exits 1 on failure.
// sim.media: each ray carries the index it is in; a refracting face whose declared sides disagree kills the ray
// (ledger mediumMismatch), a ray that reaches the target or leaves while still in glass is not counted (trappedInGlass),
// overlapping bodies of the same glass are one body (internal faces pass straight through).
// `lens` element: RF.Solvers.expandLenses builds front + back + absorbing edge from two faces.
const RF = require('./load.js').load();
let fails = 0; const ok = (name, cond, detail) => { console.log((cond ? '[PASS] ' : '[FAIL] ') + name + (detail ? '  — ' + detail : '')); if (!cond) fails++; };

const scene = (media) => { const s = RF.State.testScene(); s.source.axis = [1, 0, 0]; s.sim.bounces = 12; s.sim.media = !!media; s.lenses = []; return s; };
const N = 200000;
const run = (surfaces, media) => { const c = RF.Engine.runSync(RF.Engine.prepare(scene(media), surfaces), N); return c; };
const onTarget = (c) => c.E.direct + c.E.reflected;
const pct = (x, c) => (100 * x / c.E.emitted).toFixed(3) + ' %';
const gridDiff = (a, b) => { const ga = RF.Engine.gridTotal(a), gb = RF.Engine.gridTotal(b); let d = 0, s = 0; for (let i = 0; i < ga.length; i++) { d += Math.abs(ga[i] - gb[i]); s += ga[i]; } return d / Math.max(1e-300, s); };
const conserved = (c) => { const E = c.E; return Math.abs(E.direct + E.reflected + E.absorbed + E.backface + E.interfaceLoss + E.escaped + E.targetBack + E.truncated + E.mediumMismatch + E.trappedInGlass - E.emitted) / E.emitted; };
const lens = (id, x0, x1, extra) => Object.assign({ type: 'lens', id, O: [x0, 0, 0], W: [1, 0, 0], r: 15, front: { z: 0 }, back: { z: x1 - x0 }, ior: 1.5 }, extra || {});
const expand = (ss) => { const X = RF.Solvers.expandLenses(ss); if (X.errors.length) throw new Error(X.errors.join('; ')); return X.surfaces; };

// 1. a plano-convex lens element: a closed body, so medium tracking changes nothing (same rays, same ledger)
{
  const L = expand([lens('pc', 20, 26, { back: { z: 6, R: -25 } })]);
  ok('lens element expands to front + back + edge', L.length === 3 && L[0].type === 'quad' && L[1].type === 'quad' && L[2].type === 'rev' && L[2].optics.interaction === 'absorb', L.map((s) => s.id + ':' + s.type).join(', '));
  const a = run(L, false), b = run(L, true);
  ok('closed lens: media on = media off (grid, on target, no mismatch, nothing trapped)', gridDiff(a, b) === 0 && onTarget(a) === onTarget(b) && b.E.mediumMismatch === 0 && b.E.trappedInGlass === 0,
    'grid L1 ' + gridDiff(a, b).toExponential(1) + ', on target ' + pct(onTarget(a), a) + ' vs ' + pct(onTarget(b), b) + ', mismatch ' + b.E.mediumMismatch + ', trapped ' + b.E.trappedInGlass);
  ok('closed lens: energy conserved with the two new buckets', conserved(b) < 1e-9, conserved(b).toExponential(1));
  const c = RF.Engine.runSync(RF.Engine.prepare(scene(false), []), N);
  ok('the lens does something (control: on target with no lens differs)', Math.abs(onTarget(c) - onTarget(a)) > 0.01 * c.E.emitted, pct(onTarget(c), c) + ' bare vs ' + pct(onTarget(a), a) + ' with the lens');
}

// 2. glass tunnel: a lone front face (no back face).  Old tracer: the light lands as if it came out.  Media: trapped.
{
  const L = expand([lens('pc', 20, 26, { back: { z: 6, R: -25 } })]), tunnel = [L[0]];
  const a = run(tunnel, false), b = run(tunnel, true);
  ok('glass tunnel: old tracer counts the light that never left the glass', onTarget(a) > onTarget(b) + 0.05 * a.E.emitted, 'on target ' + pct(onTarget(a), a) + ' (off) vs ' + pct(onTarget(b), b) + ' (media)');
  ok('glass tunnel: media puts it in trappedInGlass', b.E.trappedInGlass > 0.05 * b.E.emitted && Math.abs((onTarget(a) + a.E.escaped) - (onTarget(b) + b.E.escaped + b.E.trappedInGlass)) < 1e-6 * a.E.emitted,
    'trapped ' + pct(b.E.trappedInGlass, b) + '; conserved ' + conserved(b).toExponential(1));
}

// 3. a loose face declared the wrong way round (glass on the source side): the first hit is a mismatch
{
  const L = expand([lens('pc', 20, 26)]), wrong = Object.assign({}, L[0], { front: 1 });
  const b = run([wrong], true);
  ok('loose face with its glass side toward the source: mediumMismatch', b.E.mediumMismatch > 0.05 * b.E.emitted && b.E.trappedInGlass === 0, 'mismatch ' + pct(b.E.mediumMismatch, b));
}

// 4. union: two overlapping bodies of the same glass trace as one body (internal faces pass straight, no loss)
{
  const one = expand([lens('slab', 20, 32)]), two = expand([lens('a', 20, 28), lens('b', 24, 32)]);
  const a = run(one, true), b = run(two, true);
  ok('same-glass overlap = one body (grid and on-target identical up to rounding)', gridDiff(a, b) < 1e-9 && Math.abs(onTarget(a) - onTarget(b)) < 1e-9 * a.E.emitted && b.E.mediumMismatch === 0 && b.E.trappedInGlass === 0,
    'grid L1 ' + gridDiff(a, b).toExponential(1) + ', on target ' + pct(onTarget(a), a) + ' vs ' + pct(onTarget(b), b) + ', interface loss ' + pct(a.E.interfaceLoss, a) + ' vs ' + pct(b.E.interfaceLoss, b));
  const c = run(two, false);
  ok('control: without media the overlap refracts at every face (different answer)', gridDiff(a, c) > 1e-3, 'grid L1 ' + gridDiff(a, c).toExponential(2));
  const diff = expand([lens('a', 20, 28), lens('b', 24, 32, { ior: 1.7 })]), d = run(diff, true);
  ok('different glasses overlapping: mediumMismatch', d.E.mediumMismatch > 0.01 * d.E.emitted, pct(d.E.mediumMismatch, d));
}

// 4b. glass from a loose entry face that runs into a lens body with no exit face of its own: the tracer cannot tell a
//     piece molded onto the lens from an open edge with an air gap, so that light is NOT credited (trappedInGlass).
//     12-17: museember11-proj-max-r2's shield windows leak through their open slab edges toward the lens; physically the
//     shield around the window absorbs that light.  A real molded-on piece = overlapping same-glass lens elements (test 4).
{
  const L = expand([lens('m', 24, 32)]);
  const win = Object.assign({}, L[0], { id: 'winIn', P: [20, 0, 0], lens: undefined });   // loose entry face 4 mm before the lens, same glass
  const b = run([win].concat(L), true), solid = expand([lens('m2', 20, 32)]), a = run(solid, true);
  ok('loose glass running into a lens body without its own exit face: not credited (trapped), never mismatch', b.E.mediumMismatch === 0 && b.E.trappedInGlass > 0.05 * b.E.emitted && onTarget(b) < 0.5 * onTarget(a),
    'on target ' + pct(onTarget(b), b) + ' vs ' + pct(onTarget(a), a) + ' for the solid piece; trapped ' + pct(b.E.trappedInGlass, b));
}

// 5. a cemented doublet (two glasses in contact through one shared face, iorFront set) is consistent
{
  const L1 = expand([lens('c1', 20, 26, { ior: 1.5 })]), L2 = expand([lens('c2', 26, 32, { ior: 1.7 })]);
  const shared = Object.assign({}, L1[1], { id: 'shared', optics: Object.assign({}, L1[1].optics, { ior: 1.5, iorFront: 1.7 }) });
  const dbl = [L1[0], shared, L2[1], L1[2], L2[2]], b = run(dbl, true);
  ok('cemented doublet (iorFront): no mismatch, nothing trapped', b.E.mediumMismatch === 0 && b.E.trappedInGlass === 0 && onTarget(b) > 0, 'on target ' + pct(onTarget(b), b));
}

// 6. verify: crossing faces and a conic that does not reach r are errors that say where; a thin lens is fine
{
  const sc = scene(true);
  const f1 = RF.Solvers.verify(sc, { surfaces: [lens('x', 20, 22, { r: 8, front: { z: 0, R: 10 }, back: { z: 2 } })] });
  ok('crossing faces: a verify error with where and by how much', f1.errors.length === 1 && /cross/.test(f1.errors[0]) && /mm in FRONT/.test(f1.errors[0]), f1.errors[0]);
  const f2 = RF.Solvers.verify(sc, { surfaces: [lens('y', 20, 30, { front: { z: 0, R: 10, k: 0 } })] });
  ok('conic that ends before r: error names the reachable radius', f2.errors.length === 1 && /only defined out to r/.test(f2.errors[0]) && /10\.000 mm/.test(f2.errors[0]), f2.errors[0]);
  const f3 = RF.Solvers.verify(sc, { surfaces: [lens('t', 20, 20, { front: { z: 0, R: 40 }, back: { z: 6, R: -40 } })] });
  ok('a thin biconvex (0.16 mm at the edge) verifies', f3.errors.length === 0 && f3.lenses.length === 1 && f3.needsBounces === sc.sim.bounces + 2, 'min thickness ' + (f3.lenses[0] && f3.lenses[0].minThickness.toFixed(4)) + ' mm, needs ' + f3.needsBounces);
  const tr = RF.Solvers.trace(sc, [lens('pc', 20, 26, { back: { z: 6, R: -25 } })], { rays: 20000 });
  ok('tools.trace builds lens elements too (ledger has the media buckets, no lens errors)', tr.energy.mediumMismatch === 0 && tr.energy.trappedInGlass === 0 && !tr.lensErrors, JSON.stringify({ mm: tr.energy.mediumMismatch, tr: tr.energy.trappedInGlass }));
}

// 7. glass rules (media scenes only): ior 1 surfaces dropped, other indices clamped to [1.30, 2.00], all as warnings
{
  const L = expand([lens('pc', 20, 26, { back: { z: 6, R: -25 } })]);
  const air = Object.assign({}, L[0], { id: 'airsheet', optics: Object.assign({}, L[0].optics, { ior: 1 }) });
  const hi = Object.assign({}, L[1], { id: 'hi', optics: Object.assign({}, L[1].optics, { ior: 2.4 }) });
  const fOn = RF.Solvers.verify(scene(true), { surfaces: [air, hi] }), fOff = RF.Solvers.verify(scene(false), { surfaces: [air, hi] });
  ok('media: an air-air filter sheet (ior 1) is kept untouched, 2.4 clamped to 2.00, as a warning not an error', fOn.errors.length === 0 && fOn.surfaces.length === 2 && fOn.surfaces[0] === air && fOn.surfaces[1].optics.ior === 2 && fOn.warnings.length === 1, fOn.warnings.join(' | '));
  const fl = run([Object.assign({}, air, { optics: Object.assign({}, air.optics, { fresnelT: 0.2 }) })], true);
  ok('media: a filter sheet in air transmits fresnelT and changes no medium (kimik31pro-proj leaky shields)', fl.E.mediumMismatch === 0 && fl.E.trappedInGlass === 0 && fl.E.interfaceLoss > 0, 'loss ' + pct(fl.E.interfaceLoss, fl));
  ok('media off: surfaces untouched, no warnings', fOff.surfaces.length === 2 && fOff.surfaces[1].optics.ior === 2.4 && fOff.warnings.length === 0);
  const lowLens = RF.Solvers.verify(scene(true), { surfaces: [lens('lo', 20, 26, { ior: 1.1 })] });
  ok('media: a lens element of ior 1.1 is clamped to 1.30 on all its faces', lowLens.surfaces.filter((q) => q.optics.interaction === 'refract').every((q) => q.optics.ior === 1.3) && lowLens.warnings.length === 2, lowLens.warnings.join(' | '));
}

// 8. `solid` element: a closed body of revolution from a profile (TIR collimators, domes, light pipes)
{
  const solid = (id, profile, edges, extra) => Object.assign({ type: 'solid', id, O: [0, 0, 0], W: [1, 0, 0], profile, edges, ior: 1.5 }, extra || {});
  // (a) a slab outline with an absorbing side = the lens element slab (same faces, rev discs vs quads)
  const S = expand([solid('sl', [[0, 20], [15, 20], [15, 32], [0, 32]], [null, { optics: { interaction: 'absorb' } }, null, null])]);
  ok('solid slab: 3 faces (the axis edge is skipped)', S.length === 3 && S.every((q) => q.type === 'rev'), S.map((q) => q.id + ':' + q.front).join(', '));
  const a = run(S, true), b = run(expand([lens('slab', 20, 32)]), true);
  ok('solid slab with an absorbing side lands like the lens-element slab', gridDiff(a, b) < 1e-6 && Math.abs(onTarget(a) - onTarget(b)) < 1e-6 * a.E.emitted && a.E.mediumMismatch === 0 && a.E.trappedInGlass === 0,
    'grid L1 ' + gridDiff(a, b).toExponential(1) + ', on target ' + pct(onTarget(a), a) + ' vs ' + pct(onTarget(b), b));
  // (b) every edge kind closes: a dome (line + arc) and a conic-faced plug; media must find nothing trapped or mismatched
  const zc = 224 / 12;
  const dome = solid('dome', [[0, 20], [10, 20], [10, 24], [0, 30]], [null, null, { kind: 'arc' }, null]);
  const R = 20, k = -1.2, zv = 36, sag = (r) => RF.Geo.conicSag(R, k, r);
  const plug = solid('plug', [[0, zv], [12, zv + sag(12)], [12, 48], [0, 48]], [{ kind: 'conic', zv, R, k }, null, null, null], { O: [0, 0, 60] });
  const c = run(expand([dome, plug]), true);
  ok('solid dome (arc) and conic plug: closed (nothing trapped, no mismatch), energy conserved', c.E.trappedInGlass === 0 && c.E.mediumMismatch === 0 && conserved(c) < 1e-9 && onTarget(c) > 0, 'on target ' + pct(onTarget(c), c) + ', R ' + Math.hypot(10, 24 - zc).toFixed(3));
  // (c) a TIR cone with a cavity around the source: light reaches the target through TIR, nothing leaks out of the glass
  const tir = solid('tir', [[0, 4], [3, 4], [3, 1], [6, 1], [20, 22], [0, 22]], [null, null, { optics: { interaction: 'absorb' } }, null, null, null]);
  const T = expand([tir]), d = run(T, true);
  ok('TIR cone: the outer wall reflects by TIR, closed, energy conserved', d.E.tir > 0.05 * d.E.emitted && d.E.trappedInGlass === 0 && d.E.mediumMismatch === 0 && conserved(d) < 1e-9, 'TIR ' + pct(d.E.tir, d) + ', on target ' + pct(onTarget(d), d) + ', faces ' + T.map((q) => q.id.split('/')[1] + (q.front > 0 ? '+' : '-')).join(' '));
  const open = run(T.filter((q) => q.id !== 'tir/e4'), true);
  ok('control: the same cone without its exit face traps the light (so the closure checks above can fail)', open.E.trappedInGlass > 0.2 * open.E.emitted, 'trapped ' + pct(open.E.trappedInGlass, open));
  const sc = scene(true), f = RF.Solvers.verify(sc, { surfaces: [tir] });
  ok('verify: a solid adds 3 to needsBounces and reports its faces', f.errors.length === 0 && f.solids.length === 1 && f.needsBounces === sc.sim.bounces + 3, 'needs ' + f.needsBounces);
  // (d) errors that say where
  const e1 = RF.Solvers.verify(sc, { surfaces: [solid('x', [[0, 0], [10, 10], [10, 0], [0, 10]])] }).errors[0] || '';
  ok('self-crossing profile: error says where', /crosses itself/.test(e1), e1);
  const e2 = RF.Solvers.verify(sc, { surfaces: [solid('y', [[0, 20], [-1, 25], [5, 30]])] }).errors[0] || '';
  ok('r < 0: error names the point', /point 1 has r = -1/.test(e2), e2);
  const e3 = RF.Solvers.verify(sc, { surfaces: [solid('z', [[0, zv], [12, zv + sag(12) + 0.5], [12, 48], [0, 48]], [{ kind: 'conic', zv, R, k }])] }).errors[0] || '';
  ok('conic edge endpoint off the conic: error says by how much', /0\.5000 mm off the conic/.test(e3), e3);
}

console.log(fails ? fails + ' FAILED' : 'all lens / media checks passed');
process.exit(fails ? 1 : 0);
