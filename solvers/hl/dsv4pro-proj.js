/* Flux headlamp bench: dsv4pro-proj's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-proj--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// Projector halogen low-beam solver for FMVSS 108 LB2V v6
// Clean: ellipsoidal reflector + glare cap + shield + aspheric lens
RF.Solvers.register({
  id: 'proj-hl-v6',
  name: 'Projector HL v6',
  version: '0.6',
  modes: ['paint', 'stamps'],

  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'd2', label: 'Second focus distance (mm)', type: 'number', min: 30, max: 200, step: 1, default: 70 },
    { key: 'zv', label: 'Reflector vertex behind F1 (mm)', type: 'number', min: 5, max: 60, step: 0.5, default: 22 },
    { key: 'lensF', label: 'Lens focal length (mm)', type: 'number', min: 10, max: 60, step: 0.5, default: 20 },
    { key: 'lensA', label: 'Lens aperture radius (mm)', type: 'number', min: 10, max: 60, step: 0.5, default: 30 },
    { key: 'capDist', label: 'Glare cap distance ahead of F1 (mm)', type: 'number', min: 5, max: 15, step: 0.5, default: 7 },
  ],

  solve(input, s, tools) {
    const { V } = RF;
    const src = input.source;
    const env = input.envelope;
    const housingR = Math.min(env.half[1], env.half[2]);
    const F1 = src.pos.slice();
    const beamAxis = V.norm(src.axis.slice());
    const keepOutR = env.keepOut || 5;

    const d2 = s.d2;
    const zv = -Math.abs(s.zv);
    const fLen = s.lensF;
    const F2 = V.add(F1, V.mul(beamAxis, d2));
    const surfaces = [];

    // ---- Ellipsoidal reflector ----
    const a = d2 / 2 - zv;
    const c = d2 / 2;
    const R = a - (c * c) / a;
    const k = -((c / a) ** 2);
    const bEll = Math.sqrt(a * a - c * c);
    const rIn = keepOutR + 2;
    let rOut = Math.min(housingR - 3, bEll - 2);
    if (rOut <= rIn + 5) rOut = rIn + 10;

    const reflO = V.add(F1, V.mul(beamAxis, zv));
    surfaces.push({
      type: 'rev', id: 'refl', group: 'A',
      O: reflO, W: beamAxis.slice(), ref: [0, 1, 0],
      seg: { kind: 'conic', zv: 0, R, k, r0: rIn, r1: rOut },
      front: -1,
      optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity },
    });

    // ---- Glare cap (absorbs direct forward filament light) ----
    const capR = 4.5; // close to keepOut limit
    const capDist = s.capDist;
    const capP = V.add(F1, V.mul(beamAxis, capDist));
    surfaces.push({
      type: 'plane', id: 'glareCap', group: 'M',
      P: capP, n: beamAxis.slice(),
      clip: { kind: 'disc', r: capR },
      optics: { interaction: 'absorb' },
    });

    // ---- Shield at F2: blocks z < 0, narrower to let edges leak for above-horizon ----
    const shW = 38; // narrower than before (was ~58)
    const shBottom = -38;
    const shieldPts = [
      [-shW, shBottom],
      [shW, shBottom],
      [shW, 0],
      [-shW, 0],
    ];
    const shieldEx = [0, 1, 0], shieldEy = [0, 0, 1];
    const shieldPts3 = shieldPts.map(([y, z]) =>
      V.add(F2, V.add(V.mul(shieldEx, y), V.mul(shieldEy, z)))
    );
    surfaces.push({
      type: 'plane', id: 'shield', group: 'M',
      P: F2.slice(), n: beamAxis.slice(),
      clip: { kind: 'poly', pts3: shieldPts3 },
      optics: { interaction: 'absorb' },
    });

    // ---- Aspheric lens ----
    const nGlass = 1.49;
    const lensDist = fLen;
    const lensVx = V.add(F2, V.mul(beamAxis, lensDist));
    const Rl = (nGlass - 1) * fLen;
    const kl = -(nGlass * nGlass);
    const lensA = Math.min(s.lensA, housingR - 2);

    surfaces.push({
      type: 'rev', id: 'lensFront', group: 'L',
      O: lensVx.slice(), W: beamAxis.slice(), ref: [0, 1, 0],
      seg: { kind: 'conic', zv: 0, R: Rl, k: kl, r0: 0, r1: lensA },
      front: 1,
      optics: { interaction: 'refract', ior: nGlass, fresnelT: 0.96 },
    });

    const edgeThick = 2;
    const sagAtRim = RF.Geo.conicSag(Rl, kl, lensA);
    const lensBackX = V.add(lensVx, V.mul(beamAxis, sagAtRim + edgeThick));

    surfaces.push({
      type: 'rev', id: 'lensBack', group: 'L',
      O: lensBackX.slice(), W: beamAxis.slice(), ref: [0, 1, 0],
      seg: { kind: 'line', z0: 0, r0: 0, z1: 0, r1: lensA },
      front: 1,
      optics: { interaction: 'refract', ior: nGlass, fresnelT: 0.96 },
    });

    const lensEdgeX = V.add(lensVx, V.mul(beamAxis, sagAtRim));
    surfaces.push({
      type: 'rev', id: 'lensEdge', group: 'L',
      O: lensEdgeX.slice(), W: beamAxis.slice(), ref: [0, 1, 0],
      seg: { kind: 'line', z0: 0, r0: lensA, z1: edgeThick, r1: lensA },
      front: 1,
      optics: { interaction: 'absorb' },
    });

    return {
      surfaces,
      needs: { bounces: 4 },
      notes: [
        'd2=' + d2 + ' zv=' + zv + ' f=' + fLen +
        ' a=' + a.toFixed(1) + ' b=' + bEll.toFixed(1) +
        ' R=' + R.toFixed(2) + ' k=' + k.toFixed(3) +
        ' rOut=' + rOut.toFixed(1) + ' lensA=' + lensA.toFixed(1),
      ],
    };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
