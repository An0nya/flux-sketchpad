/* Flux headlamp bench: intellect4free-proj11-max-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-intellect4free-proj11-max-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* projector-lowbeam solver (pilot) — ellipsoid bowl + cut-off shield + aspheric projector lens.
 * Self-contained; registers with RF.Solvers.register. Deterministic: no clock, no randomness.
 * Geometry is scaled from the public scene (120 mm OD x 240 mm housing) to the actual envelope:
 * radial lengths scale with envelope.half[1] (housing radius), axial lengths with the distance from
 * the bulb to the front wall. The bulb itself is fixed (surfaces only). */
RF.Solvers.register({
  id: 'proj-lowbeam-pilot', name: 'Projector low beam (pilot)', version: '0.1', modes: ['paint'],
  settings: [],
  solve(input, s, tools) {
    const env = input.envelope;
    const bulb = input.source.pos || [0, 0, 0];
    // envelope: cylinder along env.axis (default x). half[1] = radius, half[0] = half depth along axis
    const ax = env.axis === undefined ? 0 : env.axis;
    const R = env.shape === 'box' ? Math.min(env.half[(ax+1)%3], env.half[(ax+2)%3]) : env.half[(ax + 1) % 3];
    const frontX = env.center[ax] + env.half[ax];
    const bulbX = bulb[ax];
    const depth = Math.max(20, frontX - bulbX);           // bulb -> front wall
    const U = R / 60;                                     // radial scale (public housing radius 60 mm)
    const V = depth / 208.5;                              // axial scale (public bulb->front 208.5 mm)
    const keep = env.keepOut || 5;
    const ref = input.limits.reflectivity;

    // ---- bowl: ellipsoid of revolution, foci bulb centre -> second focus on axis at xs ----
    const g = 80 * V, A = 64 * V, r1 = Math.min(45 * U, 0.98 * 55 * U);
    const r0 = Math.max(6 * U, keep * 1.01);
    function ellBowl() {
      const zc = g / 2, B = Math.sqrt(A * A - Math.pow(g / 2, 2));
      const RR = B * B / A, k = -Math.pow(g / 2 / A, 2), zv = zc - A;
      return { type: 'rev', id: 'bowl', O: bulb.slice(), W: [1, 0, 0], ref: [0, 1, 0],
        seg: { kind: 'conic', zv, R: RR, k, r0, r1: Math.min(r1, B * 0.999) }, front: -1,
        optics: { interaction: 'reflect', reflectivity: ref } };
    }
    const surfs = [ellBowl()];
    // shroud disc ahead of the bulb: kills direct forward light (uncapped bulbs)
    surfs.push({ type: 'plane', id: 'shroud', P: [bulb[0] + 25 * V, bulb[1], bulb[2]], n: [1, 0, 0],
      clip: { kind: 'disc', r: Math.max(keep, 10 * U) }, front: 1, optics: { interaction: 'absorb', reflectivity: 0 } });
    // ---- cut-off shield: vertical plane at the lens focal plane, opaque below the edge line ----
    const xs = 80 * V;
    const f = 40 * V, rr = Math.min(50 * U, 0.8 * R);
    const xv = xs + f;
    const he = 1.2 * V;
    {
      const pts = [[xs, -50 * U, -33 * U], [xs, 50 * U, -33 * U], [xs, 50 * U, he], [xs, -50 * U, he]]
        .map((q) => [q[0], bulb[1] + q[1], bulb[2] + q[2]]);
      surfs.push({ type: 'plane', id: 'shield', P: pts[0], n: [1, 0, 0], clip: { kind: 'poly', pts3: pts },
        front: 1, optics: { interaction: 'absorb', reflectivity: 0 } });
    }
    // ---- lens: aspheric plano-convex, hyperbolic face toward the source, flat exit ----
    const n = 1.49;
    const Rf = (n - 1) * f, kk = -n * n;
    const sag = RF.Geo.conicSag(Rf, kk, rr);
    surfs.push({ type: 'lens', id: 'lens', O: [xv, bulb[1], bulb[2]], W: [1, 0, 0], r: rr, ior: n,
      front: { z: 0, R: Rf, k: kk }, back: { z: sag + 3 } });
    return { surfaces: surfs, needs: { bounces: 5 } };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
