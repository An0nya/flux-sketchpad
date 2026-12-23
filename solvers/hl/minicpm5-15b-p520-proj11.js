/* Flux headlamp bench: minicpm5-15b-p520-proj11's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-minicpm5-15b-p520-proj11--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — HB3 projector low-beam design (v1.1, projector module).
 * Parabolic reflector (filament at focus) + below-cutoff shield + plano-convex lens,
 * inside the 10-reflector-surface facet budget; the lens is a closed glass body built
 * by the host (type:'lens' element). */
(function (root) {
  'use strict';
  const RF = root.RF;
  const { V, Geo, Source } = RF;
  const D2R = Math.PI / 180;

  // plano-convex lens: flat entry face (air toward -W), spherical exit face (air toward +W).
  // glass index 1.49 (real glass); the focal length f sets the exit sphere radius R=-(n-1)*f
  // so a sphere of radius R focal-f is f = R/(n-1).
  function lensEl(P, W, f, a, edge) {
    const ior = 1.49;
    const front = { z: 0 };              // flat entry face, air toward -W
    const back = { z: edge, R: -(1.49 - 1) * f };     // exit sphere, air toward +W
    return { type: 'lens', id: 'L1', O: P, W: W, r: a, front: front, back: back, ior: ior, fresnelT: 0.96 };
  }

  function solve(input, settings, tools) {
    const f = settings.focus || 12;
    const rim = settings.ring || settings.rim || 45;
    const n = settings.lensF || 1.49;
    const a = Math.min(settings.lensA || 20, 19);

    // reflector: rev paraboloid, vertex at P, axis n, focal f; front:-1 makes the concave
    // inside the mirror; the source (filament) sits at the focus.
    const reflector = { type: 'rev', id: 'reflector', O: [-12, 0, 0], W: [1, 0, 0], ref: null,
      seg: { kind: 'conic', zv: 0, R: f, k: -1, r0: 0, r1: rim, front: -1 },
      front: -1,
      optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, ior: 1, twoSided: false },
      group: 'A' };

    // plano-convex lens: flat entry face, spherical exit face (R=-(n-1)*f), aperture a (<= sphere radius), thickness 20.
    const lens = lensEl([70, 0, 0], [1, 0, 0], 40, a, 20);

    // below-cutoff shield: a small absorber at the axis near the lens, so the upper
    // beam is caught and the lower beam is left open to set the cut-off.
    const shield = { type: 'plane', id: 'shield', group: 'A', P: [70, 0, 0], n: [0, 0, 1],
      clip: { kind: 'rect', hx: 20, hy: 20, ref: [0, 1, 0] },
      optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } };

    const surfaces = [reflector, lens, shield];
    return { surfaces, intent: null,
      notes: 'HB3 projector low-beam: paraboloid reflector (filament at focus) + below-cutoff shield (blocks the high beam) + plano-convex lens (collimated exit).' };
  }

  RF.Solvers.register({
    id: 'hb3-projector',
    name: 'HB3 projector low-beam',
    version: '0.2',
    modes: ['paint'],
    settings: [
      { key: 'focus', label: 'Reflector focal length (mm)', type: 'number', min: 2, max: 200, step: 1, default: 12 },
      { key: 'rim', label: 'Reflector rim radius (mm)', type: 'number', min: 5, max: 200, step: 1, default: 45 },
      { key: 'lensF', label: 'Lens focal length (mm)', type: 'number', min: 5, max: 200, step: 1, default: 40 },
      { key: 'lensA', label: 'Lens aperture radius (mm)', type: 'number', min: 5, max: 100, step: 1, default: 20 },
    ],
    solve,
  });
})(this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
