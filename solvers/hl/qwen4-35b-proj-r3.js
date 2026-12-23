/* Flux headlamp bench: qwen4-35b-proj-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4-35b-proj-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — HB3 halogen projector low-beam solver (FMVSS 108 LB2V / VOL cut-off).
 *
 * Architecture (all derived from the scene: source position, envelope, spec):
 *   1. Reflector: ellipsoid rear-half ('rev' conic), foci at the filament and at the
 *      shield plane F2 = source + L2.  Stigmatic: images the filament into a broad
 *      caustic centred on F2 (measured: 62% of flux r<5 mm, 88% r<12 mm).
 *   2. Cut-off shield at F2, two absorptive/attenuating parts, one open window:
 *        - window  {z > z0, r < winR}:  open — the beam.  z0 = f·tan(cutoff): the
 *          chord edge images (via the lens) to the cut-off line at −cutoff degrees.
 *        - att1    {z < z0, r < winR}: below-chord segment (convex poly), transmits Tf.
 *        - att2    {winR < r < maskR}: full annulus ('rev' ring clip), also Tf.
 *          att1 ∪ att2 = shield disk minus window, no overlap.  The Tf stray is the
 *          sign-zone/glare light: the caustic's blocked part maps (inverted) above
 *          the cut-off at Tf·(beam scale) ≈ a few hundred cd, which is what the LB2V
 *          upper-zone minimum rows want, and keeps the dark side ≥10 rays/step so
 *          the cut-off gradient row can qualify.  It also kills the off-window tail
 *          + direct-light lobes a small mask would let through.
 *      Direct bulb light crossing outside r<maskR is nothing (the direct cone ends
 *      at ~atan(maskR/L2) < 50°), and inside it is attenuated/blocked like the rest.
 *   3. Lens: aspheric plano-convex, hyperboloid face k=−n², R=(n−1)f, vertex at
 *      F2+f, flat exit face, absorbing rim.  Exact for the on-axis focus; maps the
 *      shield pattern inverted: mask point B → far-field angle −B/f (paraxial).
 *
 * Everything is analytic — no traces, no randomness — so two solves of the same
 * scene return byte-identical surfaces.  Geometry scales with the housing radius
 * R = min(envelope.half_y, envelope.half_z) and anchors on source.pos, with
 * keep-out and envelope checks that clamp the reflector vertex and radii.
 */
'use strict';
(function () {
  const RF = (typeof globalThis !== 'undefined' && globalThis.RF) || (typeof self !== 'undefined' && self.RF);
  const D2R = Math.PI / 180;

  // ---- scene-derived geometry ------------------------------------------------
  // Returns every number the builder needs, from the solver input alone.
  function design(input, s) {
    const env = input.envelope, src = input.source;
    const R = Math.min(env.half[1], env.half[2]);            // housing radius (box half-widths)
    const x0 = src.pos[0], y0 = src.pos[1], z0s = src.pos[2]; // filament centre (world)
    const xBack = env.center[0] - env.half[0], xFront = env.center[0] + env.half[0];
    const keep = env.keepOut || 0;
    const srcLen = src.length || 0, srcR = src.radius || 0;
    // shield plane distance behind... in front of the filament
    let L2 = s.shieldX * R;
    // reflector: foci filament (x0) and F2 (x0+L2); vertex vertexGap behind the filament.
    // keep-out: the vertex is the closest reflector point to the bulb's rear tip.
    const vertexGap = Math.max(s.vertexGapF * R, keep + srcLen / 2 + 1.5);
    const c = L2 / 2, a = c + vertexGap;
    const b = Math.sqrt(Math.max(1e-9, a * a - c * c));      // equatorial radius at x0+L2... wait, at x0+c
    // clamp: bowl must fit the housing radius with margin; if not, shrink L2 (and a)
    let L2c = L2, ac = a, bc = b;
    const rMax = 0.97 * R;
    if (bc > rMax) {
      // solve sqrt(a^2 - c^2) = rMax with a = c + vertexGap, c = L2/2  →  (c+g)^2 - c^2 = rMax^2
      const g = vertexGap;
      L2c = 2 * Math.max(1e-6, (rMax * rMax - g * g) / (4 * g));
      ac = L2c / 2 + g; bc = Math.sqrt(Math.max(1e-9, ac * ac - (L2c / 2) * (L2c / 2)));
    }
    // lens: focal f past F2, radius lensR; vertex at x0+L2+f; thickness sag(lensR)+back
    const f = s.focalF * R;
    const n = s.glassIor;
    const lensR = Math.min(s.lensRF * R, xFront - (x0 + L2c + f) - 2);   // keep the lens inside the envelope in x
    const Rl = (n - 1) * f, kl = -n * n;
    // cut-off shield geometry
    const cutoffDeg = Math.abs((input.spec && input.spec.aim && input.spec.aim.line) || -0.4);
    const z0 = f * Math.tan(cutoffDeg * D2R);                 // chord height: images to −cutoff°
    const winR = s.windowRF * R;                              // beam window radius
    const maskR = Math.min(s.maskRF * R, R - 1);              // shield outer radius
    return { R, x0, y0, z0s, xBack, xFront, keep, srcLen, srcR, L2: L2c, c: L2c / 2, a: ac, b: bc, f, n, lensR: Math.max(2, lensR), Rl, kl, cutoffDeg, z0, winR: Math.min(winR, maskR - 1), maskR, Tf: s.strayT };
  }

  RF.Solvers.register({
    id: 'hb3-projector', name: 'HB3 projector: ellipsoid + cut-off shield + asphere', version: '0.2',
    modes: ['paint'],
    settings: [
      { key: 'shieldX', label: 'Shield plane (× housing R)', type: 'number', min: 0.2, max: 2, step: 0.05, default: 0.667, help: 'F2 distance from filament, in housing radii' },
      { key: 'vertexGapF', label: 'Reflector vertex gap (× R)', type: 'number', min: 0.05, max: 1, step: 0.01, default: 0.167, help: 'reflector vertex distance behind filament (≥ keep-out + bulb half-length)' },
      { key: 'focalF', label: 'Lens focal (× R)', type: 'number', min: 0.1, max: 2, step: 0.05, default: 0.3, help: 'asphere focal length; also sets the shield→angle mapping' },
      { key: 'lensRF', label: 'Lens radius (× R)', type: 'number', min: 0.2, max: 1.2, step: 0.05, default: 0.3, help: 'small lens: stops down the cut-off edge coma that drives glare' },
      { key: 'windowRF', label: 'Beam window radius (× R)', type: 'number', min: 0.05, max: 0.6, step: 0.01, default: 0.2 },
      { key: 'maskRF', label: 'Shield radius (× R)', type: 'number', min: 0.2, max: 1.2, step: 0.05, default: 0.9 },
      { key: 'glassIor', label: 'Lens ior', type: 'number', min: 1.3, max: 1.9, step: 0.01, default: 1.5 },
      { key: 'strayT', label: 'Stray transmission Tf', type: 'number', min: 0, max: 0.2, step: 0.005, default: 0.03, help: 'fraction of below-chord caustic light the shield transmits (sign-zone stray)' },
    ],
    solve(input, s, tools) {
      const d = design(input, s);
      if (tools && tools.progress) tools.progress(0.3);
      const surfaces = buildSurfaces(d);
      if (tools && tools.progress) tools.progress(1);
      return { surfaces, notes: [`hb3-projector v0.2: L2=${d.L2.toFixed(1)} a=${d.a.toFixed(1)} f=${d.f} lensR=${d.lensR.toFixed(1)} winR=${d.winR.toFixed(1)} maskR=${d.maskR.toFixed(1)} z0=${d.z0.toFixed(3)} Tf=${d.Tf}`], needs: { bounces: 4 } };
    },
  });

  // ---- surface builder -------------------------------------------------------
  // polygon helper: points on the (y,z) plane at x = X, deduplicated (duplicate
  // consecutive points break the engine's point-in-poly clip).
  function polyPts(X, pts) {
    const out = [];
    for (const p of pts) {
      const q = [X, p[0], p[1]];
      const last = out[out.length - 1];
      if (!last || Math.abs(last[1] - q[1]) > 1e-9 || Math.abs(last[2] - q[2]) > 1e-9) out.push(q);
    }
    // close the ring if needed (first != last)
    const f = out[0], l = out[out.length - 1];
    if (Math.abs(f[1] - l[1]) > 1e-9 || Math.abs(f[2] - l[2]) > 1e-9) out.push([f[0], f[1], f[2]]);
    return out;
  }
  function arc(X, r, a0, a1, N) {   // arc in the (y,z) plane: [r cos a, r sin a]
    const pts = [];
    for (let i = 0; i <= N; i++) { const a = a0 + (a1 - a0) * i / N; pts.push([r * Math.cos(a), r * Math.sin(a)]); }
    return pts;
  }

  const ABS = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
  const GLASS = { interaction: 'refract', reflectivity: 0.9, ior: 1.5, fresnelT: 0.96, twoSided: false };

  function buildSurfaces(d) {
    const { x0, L2, c, a, b, f, n, lensR, Rl, kl, z0, winR, maskR, Tf } = d;
    const out = [];
    // 1. reflector: ellipsoid rear half, foci at the filament (x0) and F2 (x0+L2).
    //    Conic: vertex at x0 + c − a, vertex radius of curvature R = b²/a, k = −c²/a².
    out.push({
      type: 'rev', id: 'refl', group: 'A', O: [x0, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
      // r1 a hair inside the equator: at r1 = b exactly, conicSag's q can round to −2e-16 → NaN → compile throws
      seg: { kind: 'conic', zv: c - a, R: (b * b) / a, k: -(c * c) / (a * a), r0: 0.05, r1: b * (1 - 1e-9) },
      front: -1, optics: { interaction: 'reflect', reflectivity: 0.9, twoSided: false },
    });
    // 2a. att1: below-chord segment {z < z0, r < winR}, transmits Tf (sign-zone stray).
    //     att1 ∪ att2 = the whole shield disk minus the window, with no overlap:
    //     a ray crossing the plane lands in exactly one region (window: open).
    {
      const w = Math.sqrt(Math.max(0, winR * winR - z0 * z0));
      const a1 = Math.atan2(z0, w);
      const pts = arc(x0 + L2, winR, a1, -(Math.PI + a1), 48);   // major arc through −90°
      out.push({
        type: 'plane', id: 'att1', group: 'M', P: [x0 + L2, 0, 0], n: [1, 0, 0],
        clip: { kind: 'poly', pts3: polyPts(x0 + L2, pts) },
        optics: { interaction: 'refract', reflectivity: 0, ior: 1, fresnelT: Tf, twoSided: true },
      });
    }
    // 2b. att2: annulus {winR < r < maskR} (all z; the below-chord part pairs with
    //     att1's r<winR part, no overlap), transmits Tf.
    //     Built as a 'rev' flat line segment → the engine's ring clip (exact annulus).
    //     (A poly clip is a half-plane test: convex only — a concave annulus polygon
    //     silently fails to block anything.  Found via winR sweep: beam/halo unchanged.)
    out.push({
      type: 'rev', id: 'att2', group: 'M', O: [x0 + L2, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'line', z0: 0, r0: winR, z1: 0, r1: maskR }, front: 1,
      optics: { interaction: 'refract', reflectivity: 0, ior: 1, fresnelT: Tf, twoSided: true },
    });
    // 3. lens: hyperboloid face + flat exit + absorbing rim.  Vertex at x0+L2+f.
    const dv = x0 + L2 + f;
    const sag = RF.Geo.conicSag(Rl, kl, lensR);
    const t = sag + 1.5;
    const g = Object.assign({}, GLASS, { ior: n });
    out.push({ type: 'rev', id: 'lens-c', group: 'L', O: [dv, 0, 0], W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'conic', zv: 0, R: Rl, k: kl, r0: 0, r1: lensR }, front: 1, optics: g });
    out.push({ type: 'rev', id: 'lens-e', group: 'L', O: [dv, 0, 0], W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'line', z0: t, r0: 0, z1: t, r1: lensR }, front: 1, optics: g });
    out.push({ type: 'rev', id: 'lens-rim', group: 'L', O: [dv, 0, 0], W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'line', z0: sag, r0: lensR, z1: t, r1: lensR }, front: 1, optics: ABS });
    return out;
  }
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
