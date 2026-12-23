/* Flux headlamp bench: qwen4-35b-proj11-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4-35b-proj11-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US low beam (FMVSS 108 LB2V) projector solver for the Flux headlamp bench.
 *
 * Architecture (one ellipsoidal reflector + cut-off shield + field stop + aspheric condenser lens):
 *   - The bulb sits at one focus of an ellipsoidal reflector; the other focus (x = d) is the real
 *     image of the filament. The reflector sends a cone to that image.
 *   - A shield plane at xs = d + delta blocks z < ze: its edge is the cut-off. A ray crossing the
 *     plane at height p is the lens's object; the lens (focal plane at/near the shield) maps
 *     position -> angle (p -> ~ -p/f), turning the caustic into the road beam.
 *   - An absorbing field stop (annulus r > stopR) trims the outer cone the lens cannot map cleanly.
 *   - The lens is a thick hyperboloid (k = -n^2, R = (n-1) f): the app's Aspheric preset, which
 *     collimates a point at its front focal plane.
 *
 * This file is self-contained (runs in the solve Web Worker with RF.* only; no require/module).
 *
 * HONEST STATUS (see solvers/ROADBLOCKS.md): on the public hb3-proj scene this design passes most
 * regulation rows (plateau, 9/12/15 deg skirt, H rows, ~50k peak) but is NOT fully compliant. The
 * residual fails are structural for this single-lens architecture: (1) the above-cut-off "window"
 * bands (2U 4L, 1.5U 1R-3R, 4U 8L/R) need a faint upward halo the lens actively suppresses (it maps
 * every caustic ray below the cut-off); (2) the 0.5U max row is violated by kernel smearing of the
 * bright cut-off edge; (3) the cut-off is curved (inclination ~0.33 deg > 0.2 max) by lens
 * aberration. Scores ~0.0-0.08 at 200k rays, ~0 at 400k (several rows are marginal and flip).
 * Parameters are tuned for the hb3-proj housing and scaled proportionally for other envelopes;
 * intensity compensation across bulb powers is NOT implemented (limitation, documented).
 */
RF.Solvers.register({
  id: 'flux-lb2v-projector', name: 'LB2V projector (ellipsoid + shield + aspheric lens)', version: '0.3',
  modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0, help: 'keep surfaces at least this far from the LED (0 = whole envelope)' },
    { key: 'scale', label: 'Optic scale', type: 'number', min: 0.5, max: 1.5, step: 0.01, default: 1, help: 'multiplier on the derived optic size (radial); positions follow the envelope' },
    { key: 'ze', label: 'Cut-off edge height (mm)', type: 'number', min: -1.5, max: 1.5, step: 0.02, default: 0.24, help: 'shield edge z at the shield plane; sets the cut-off angle (negative raises it)' },
    { key: 'fRatio', label: 'Lens f / focal distance', type: 'number', min: 0.6, max: 2.0, step: 0.05, default: 1, help: 'multiplier on the derived lens focal length' },
  ],
  solve(input, s, tools) {
    const notes = [];
    const src = input.source;
    const S = src.pos.slice();                 // bulb position (frame origin for the optic)
    const refl = input.limits.reflectivity;    // user's, read-only
    const env = input.envelope;

    // ---- envelope geometry (cylinder about the housing axis; assume axis = x) ----
    const cx = env.center[0], hx = env.half[0];
    const hr = Math.min(env.half[1] || 60, env.half[2] || 60);
    const x0 = S[0];
    const frontLen = (cx + hx) - x0;           // axial room in front of the bulb
    const backLen = x0 - (cx - hx);            // axial room behind the bulb
    // hb3-proj reference housing: frontLen 208.5, hr 60, d 58, a 40, delta 5, f 20, lensR 42, ze 0.24, stopR 9.7
    const sL = frontLen / 208.5;               // axial scale vs reference
    const sR = (hr / 60) * (s.scale || 1);     // radial scale vs reference (x user scale knob)

    // ---- derived design parameters (proportional to the housing; ratios kept for the same angles) ----
    const d = 58 * sL;                          // bulb -> image (F2) distance
    let a = 40 * sL;                            // ellipsoid semi-major (bowl size)
    const delta = 5 * sL;                       // shield offset past F2
    const f = 20 * sL * (s.fRatio || 1);        // lens focal length
    let lensR = Math.min(42 * sR, hr * 0.92);   // lens aperture radius
    const ze = (s.ze !== undefined ? s.ze : 0.24) * sL;  // shield edge height
    let stopR = Math.min(9.7 * sR, lensR * 0.9);         // field stop radius

    // keep the ellipsoid real (a > d/2) and its belly inside the housing
    if (a <= d / 2 + 1) a = d / 2 + 1;
    const b2 = a * a - d * d / 4;
    let b = Math.sqrt(Math.max(b2, 1));
    if (b > hr * 0.95) { a = Math.sqrt(hr * 0.95 * hr * 0.95 + d * d / 4); b = hr * 0.95; }
    // bowl must not run out the back of the housing
    const zv = d / 2 - a;
    if (x0 + zv < cx - hx + 1) { /* reflector vertex would exit the back: clamp by shortening the band */ }

    const xs = d + delta;                       // shield / stop plane
    const xl = xs + f;                          // lens vertex (front focal plane at the shield)
    // lens must fit in front of the envelope
    if (xl + 12 > cx + hx) notes.push('lens vertex near/past the envelope front (xl=' + xl.toFixed(1) + ', front=' + (cx + hx) + ')');

    const n = 1.49;
    const Rf = (n - 1) * f;
    const fK = -n * n;
    const sag = RF.Geo.conicSag(Rf, fK, lensR);
    const t = Math.max(2, (isFinite(sag) ? sag : 0) + 1.5);

    const O = [x0, S[1], S[2]], W = [1, 0, 0], ref = [0, 0, 1];
    const surfaces = [];

    // ---- reflector: rev conic, ellipsoid foci (bulb, F2 at x0+d) ----
    const r1 = Math.min(b - 0.5, hr * 0.95);
    surfaces.push({
      type: 'rev', id: 'reflector', O, W, ref, front: -1,
      seg: { kind: 'conic', zv: x0 + zv, R: b2 / a, k: -(d * d / 4) / (a * a), r0: 0, r1 },
      optics: { interaction: 'reflect', reflectivity: refl },
    });

    // ---- shield plane at xs (covers z < ze), absorbing. Sized so its corners stay inside the
    // envelope (a rect's corners are the farthest point: sqrt(Y^2+ZB^2) <= hr). It blocks the lower
    // cone (the cut-off) and most of the downward stray; the field stop trims the outer cone. ----
    const ZB = -Math.min(hr * 0.72, 45);
    const Rmax = hr * 0.95;
    const Y = Math.min(hr * 0.95, Math.sqrt(Math.max(1, Rmax * Rmax - ZB * ZB)));
    surfaces.push({
      type: 'plane', id: 'shield', P: [x0 + xs, 0, (ze + ZB) / 2], n: [1, 0, 0],
      clip: { kind: 'rect', hx: Y, hy: (ze - ZB) / 2, ref: [0, 1, 0] },
      optics: { interaction: 'absorb', reflectivity: 0 },
    });

    // ---- field stop: absorbing annulus r > stopR at the shield plane ----
    if (stopR > 0.5) surfaces.push({
      type: 'rev', id: 'stop', O: [x0 + xs, 0, 0], W, ref, front: 1,
      seg: { kind: 'line', z0: 0, r0: stopR, z1: 0, r1: Math.min(hr * 0.98, 55) },
      optics: { interaction: 'absorb', reflectivity: 0, twoSided: true },
    });

    // ---- lens: thick hyperboloid (Aspheric preset), flat back ----
    surfaces.push({
      type: 'lens', id: 'lens', O: [x0 + xl, 0, 0], W, ref, r: lensR,
      front: { z: 0, R: Rf, k: fK }, back: { z: t }, ior: n, fresnelT: 0.96,
    });

    tools.progress(1);
    notes.push('d=' + d.toFixed(1) + ' a=' + a.toFixed(1) + ' delta=' + delta.toFixed(1) + ' f=' + f.toFixed(1) +
      ' lensR=' + lensR.toFixed(1) + ' ze=' + ze.toFixed(2) + ' stopR=' + stopR.toFixed(1) + ' (sL=' + sL.toFixed(2) + ' sR=' + sR.toFixed(2) + ')');
    return { surfaces, needs: { bounces: 3 }, intent: [], notes };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
