/* Flux headlamp bench: particle1-proj12-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-particle1-proj12-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Projector low-beam solver for Flux — halogen single-filament, FMVSS 108 LB2V.
 *
 * A classical projector. One reflecting surface (the facet budget is untouched by everything else) and two
 * glass bodies:
 *
 *   bowl     an ellipsoidal reflector (a zone of a conic of revolution) whose first focus is on the filament
 *            and whose second focus lies on the shield plane, so the filament is imaged there;
 *   shield   a partly transmitting sheet over the half of that image which would leave above the cut-off.
 *            Opaque enough (96 %) to make the cut-off, and the few per cent it passes are the "sign glow"
 *            FMVSS asks for above H (the 0.5U / 1.5U / 2U / 4U minimums), kept under the maxima there;
 *   lens A   a hyperbolic asphere (k = -n^2, R = (n-1)f) that collimates the bundle leaving the second focus.
 *            It images the shield edge to the horizon: that is what makes the cut-off sharp;
 *   lens B   a cylindrical (anamorphic) spreader: position across the beam becomes horizontal angle, so the
 *            beam is fanned wide horizontally while the cut-off stays as sharp as lens A makes it.
 *
 * Stray light: the bulb's own forward light is an uncontrolled 20 % of its output.  A cap on the bulb axis
 * (as real R37 bulbs have) plus an annular stop in the shield plane catch it, so it cannot lift the 10U-90U
 * reading.  A small absorber in front of lens A trims the oncoming side of the fan, which FMVSS wants dimmer
 * (0.86D 3.5L has a maximum while 1.5D 2R has a minimum).
 */
(function () {
  'use strict';
  const RF = (typeof globalThis !== 'undefined' ? globalThis : this).RF;
  const D2R = Math.PI / 180;

  function build(P) {
    const { c, phi, rl, f, n, fc, rs, shift, glowT, reflectivity, trim, trimFrac } = P;
    const a = c / Math.cos(phi * D2R), xv = c - a;
    const b = Math.sqrt(Math.max(1e-9, a * a - c * c));
    const Rv = b * b / a, kv = -((c * c) / (a * a));
    const xF2 = 2 * c, xCol = xF2 + f;
    const S = [];
    // ---- the reflector.  A small tilt about y lifts its image by 2c sin(beta) above the axis, so the hottest
    // part of the image sits under the shield edge instead of right at it (the beam's peak then lands at
    // 1.5D, and the intensity just under the cut-off is lower: FMVSS 0.86D 3.5L has a maximum).
    const beta = (P.tilt || 0) * D2R, cb = Math.cos(beta), sb = Math.sin(beta);
    S.push({
      type: 'rev', id: 'bowl', O: [-(a - c) * cb, 0, -(a - c) * sb], W: [cb, 0, sb],
      seg: { kind: 'conic', zv: 0, R: Rv, k: kv, r0: 0.4, r1: b * (1 - 1e-6) },
      front: -1, optics: { interaction: 'reflect', reflectivity },
    });
    // ---- the glow: translucent sheets over the half of the focal-plane image that would leave above the cut-off.
    // The own-lane side may carry twice as much (FMVSS's maxima there are looser: 0.5U 1R-3R allows 2 700 cd
    // where 1U 1.5L-L allows 700), and the same light also feeds the low outer corners through the direct beam.
    const filt = (id, y0, y1, z0, z1, T) => S.push({ type: 'plane', id, P: [xF2, (y0 + y1) / 2, (z0 + z1) / 2], n: [1, 0, 0], clip: { kind: 'rect', hx: Math.abs(y1 - y0) / 2, hy: Math.abs(z1 - z0) / 2 }, optics: { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: T } });
    const zg = P.glowBand, hy = P.hx;
    filt('glowHiL', 0, hy, -zg, 0, glowT);
    filt('glowHiR', -hy, 0, -zg, 0, glowT * P.glowR);
    filt('glowLoL', 0, hy, -P.hy, -zg, glowT * P.glowLo);
    filt('glowLoR', -hy, 0, -P.hy, -zg, glowT * P.glowLo * P.glowR);
    // ---- stray light: an opaque cap on the bulb axis and an annular stop at the second focus
    S.push({ type: 'plane', id: 'cap', P: [P.capZ, 0, 0], n: [-1, 0, 0], clip: { kind: 'disc', r: P.capR }, optics: { interaction: 'absorb' } });
    if (P.ringR0 > 0) S.push({ type: 'rev', id: 'ringstop', O: [xF2, 0, 0], W: [1, 0, 0], seg: { kind: 'line', r0: P.ringR0, z0: 0, r1: Math.min(P.ringR1, P.R - 1), z1: 0 }, front: 1, optics: { interaction: 'absorb', twoSided: true } });
    // ---- an annular stop behind lens A catches the rays that graze the deep asphere's rim and would escape sideways
    {
      const d = 0.2 * f;
      S.push({ type: 'rev', id: 'escapestop', O: [xF2 + d, 0, 0], W: [1, 0, 0], seg: { kind: 'line', r0: d * Math.tan(P.escA0 * D2R), z0: 0, r1: Math.min(d * Math.tan(P.escA1 * D2R), P.R - 1), z1: 0 }, front: 1, optics: { interaction: 'absorb', twoSided: true } });
    }
    // ---- lens A: the collimating asphere
    const sag = RF.Geo.conicSag((n - 1) * f, -n * n, rl);
    S.push({ type: 'lens', id: 'coll', O: [xCol, 0, 0], W: [1, 0, 0], r: rl, front: { z: 0, R: (n - 1) * f, k: -n * n }, back: { z: sag + 2 }, ior: n });
    // ---- oncoming-side trim: one absorber strip just in front of lens A
    if (trim > 0) {
      const yOf = (H) => -(shift - H) * D2R * fc;
      const y1 = yOf(-1.0), y2 = yOf(-10), ym = (y1 + y2) / 2;
      const hy = trimFrac * Math.sqrt(Math.max(1, rl * rl - ym * ym));
      S.push({ type: 'plane', id: 'trim', P: [xCol - 1.2, ym, 0], n: [1, 0, 0], clip: { kind: 'rect', hx: Math.abs(y2 - y1) / 2, hy }, optics: { interaction: 'absorb' } });
    }
    // ---- lens B: the cylindrical spreader (power split over its two faces)
    const xs = xCol + sag + 2 + (P.gap || 8);
    const cx = 1 / ((n - 1) * fc), cs = 0.5 * cx * rs * rs;
    const yd = -shift * D2R * fc;
    S.push({
      type: 'lens', id: 'spr', O: [xs, yd, 0], W: [1, 0, 0], r: rs, ref: [0, 1, 0],
      front: { z: 0, curv: [P.sprShare * cx, 0, 0] }, back: { z: cs + 2, curv: [(P.sprShare - 1) * cx, 0, 0] }, ior: n,
    });
    return S;
  }

  function params(input, settings) {
    const env = input.envelope, n = 1.49;
    const R0 = Math.min(env.half[1], env.half[2]) - 1.0;          // housing radius
    const xb = env.half[0] - env.center[0];                       // distance from the bulb to the back wall
    const xf = env.center[0] + env.half[0];                       // … and to the front wall
    const shift = settings.shift;
    // The train is ~2.7 apertures long and reaches 0.2 apertures behind the bulb, so the aperture is set
    // by the housing radius AND by how much room there is in front of and behind the bulb.
    const rl = Math.max(6, Math.min(settings.ra * R0, 0.93 * xf / 2.72, 0.95 * (xb - 2) / 0.20));
    const fc = settings.fan;
    const P = {
      n, phi: settings.phi, c: 0.35 * rl, rl, rs: 0, f: 0, fc, shift, R: R0,
      glowT: settings.glow, glowLo: 0.66, glowR: settings.glowR, glowBand: 0.55,
      reflectivity: input.limits.reflectivity,
      capR: settings.capR, capZ: settings.capZ, ringR0: settings.ringR0, ringR1: 45,
      hx: Math.min(42, 0.72 * rl), hy: 12,
      tilt: settings.tilt, escA0: settings.escA0, escA1: 55,
      trim: settings.trim === 'on' ? 1 : 0, trimFrac: settings.trimFrac, gap: 6, sprShare: settings.sprShare,
    };
    P.f = settings.fscale * P.rl / Math.tan(P.phi * D2R);
    P.rs = Math.min(P.R - 0.5, 1.08 * P.rl) - Math.abs(shift * D2R * fc);
    return P;
  }

  RF.Solvers.register({
    id: 'projector-hl', name: 'Projector low beam (halogen)', version: '1.0',
    modes: ['paint'],
    settings: [
      { key: 'phi', label: 'Bowl rim angle (deg)', type: 'range', min: 30, max: 70, step: 1, default: 50 },
      { key: 'fscale', label: 'Collimator focal scale', type: 'range', min: 0.45, max: 1.2, step: 0.05, default: 0.75 },
      { key: 'ra', label: 'Aperture / housing radius', type: 'range', min: 0.6, max: 0.95, step: 0.01, default: 0.93 },
      { key: 'fan', label: 'Spreader focal length (mm)', type: 'number', min: 40, max: 400, step: 5, default: 95 },
      { key: 'shift', label: 'Fan aim to the right (deg)', type: 'number', min: -5, max: 5, step: 0.25, default: 0 },
      { key: 'tilt', label: 'Bowl tilt, lifts the image (deg)', type: 'number', min: -2, max: 3, step: 0.1, default: 1.2 },
      { key: 'glow', label: 'Glow transmission (oncoming side)', type: 'number', min: 0, max: 0.2, step: 0.005, default: 0.045 },
      { key: 'glowR', label: 'Glow, own-lane side (x oncoming)', type: 'number', min: 0, max: 4, step: 0.1, default: 2 },
      { key: 'ringR0', label: 'Stray-light stop inner radius (mm)', type: 'number', min: 0, max: 30, step: 0.5, default: 20 },
      { key: 'escA0', label: 'Escape stop inner angle (deg)', type: 'number', min: 20, max: 60, step: 1, default: 38 },
      { key: 'capR', label: 'Bulb cap radius (mm)', type: 'number', min: 2, max: 6, step: 0.25, default: 4.25 },
      { key: 'capZ', label: 'Bulb cap distance (mm)', type: 'number', min: 3, max: 14, step: 0.25, default: 9.4 },
      { key: 'trim', label: 'Oncoming-side trim', type: 'select', options: [{ value: 'on', label: 'on' }, { value: 'off', label: 'off' }], default: 'off' },
      { key: 'trimFrac', label: 'Trim depth', type: 'number', min: 0, max: 0.6, step: 0.02, default: 0.22 },
      { key: 'sprShare', label: 'Spreader power on the front face', type: 'range', min: 0, max: 1, step: 0.05, default: 0.5 },
    ],
    solve(input, settings) {
      const P = params(input, settings);
      return { surfaces: build(P), needs: { bounces: 6 }, notes: ['projector: c=' + P.c.toFixed(1) + ' phi=' + P.phi + ' f=' + P.f.toFixed(1) + ' rl=' + P.rl.toFixed(1) + ' rs=' + P.rs.toFixed(1)] };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
