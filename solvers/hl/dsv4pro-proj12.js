/* Flux headlamp bench: dsv4pro-proj12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-proj12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — self-contained FMVSS LB2V low-beam projector solver.
 *
 * Architecture (all geometry is deterministic for a given (input, settings, seed)):
 *   - one ellipsoid reflector bowl (conic `rev`), foci at the bulb centre and a point `dFocus` ahead;
 *   - an absorbing cut-off shield at the second focus (a two-piece "staircase": the right half kicks up,
 *     so the US beam has its bright shoulder on the right and a low cut-off on the oncoming/left side);
 *   - an aspheric plano-hyperbolic lens element (stigmatic on axis) with a toric back face that spreads
 *     the beam horizontally; the host builds the closed glass body;
 *   - an absorbing cap disc in front of uncapped bulbs (HB3 has no black-top; H7's fixed Mcap is kept).
 * Only the reflector counts against the facet budget (10).  Needs 3 bounces (reflector + 2 lens faces).
 */
'use strict';
(function () {
  const D2R = Math.PI / 180;

  function conicSag(R, k, r) {
    const c = 1 / R, q = 1 - (1 + k) * c * c * r * r;
    return q < 0 ? NaN : c * r * r / (1 + Math.sqrt(q));
  }

  // the shield is a staircase: left (beam H<0, shield y<0) keeps the low cut-off, right (H>0, y>0) kicks up.
  // The two rectangles stay inside the cylindrical housing (corner radius <= envR).
  function shieldStair(xF2, zL, zR, stepY, envR) {
    const Y = Math.min(40, (envR - 3) / Math.SQRT2);   // y half-extent, so corners fit the housing
    const mk = (id, yLo, yHi, zHi) => {
      const zLo = -Y, zMid = (zLo + zHi) / 2, zHalf = (zHi - zLo) / 2;
      const yMid = (yLo + yHi) / 2, yHalf = (yHi - yLo) / 2;
      return {
        type: 'plane', id, P: [xF2, yMid, zMid], n: [-1, 0, 0],
        clip: { kind: 'rect', hx: zHalf, hy: yHalf, ref: [0, 0, 1] },
        optics: { interaction: 'absorb', reflectivity: 0, twoSided: true },
      };
    };
    return [mk('shield-L', -Y, stepY, zL), mk('shield-R', stepY, Y, zR)];
  }

  function build(input, o) {
    const src = input.source, env = input.envelope;
    const xb = src.pos[0];
    const xBack = env.center[0] - env.half[0];   // rear of the cylindrical housing
    const envR = env.half[1];                    // housing radius (y/z half)
    const keepOut = env.keepOut || 5;
    const f1 = xb - xBack;                       // bulb to reflector vertex
    const dFocus = Math.max(8, f1 * (o.mag - 1));
    const xF2 = xb + dFocus;
    const f2 = xF2 - xBack;
    const out = [];

    // --- reflector bowl: ellipsoid with foci at xb and xF2 ---
    // Rim radius is chosen so the reflected cone from F2 just fills the lens aperture:
    // a larger rim only throws light past the lens (stray / sky glow), not into the beam.
    const n = 1.49;
    const fL = o.fL;
    const xFrontLens = xF2 + fL;
    const rLens = Math.min(envR - 4, o.rLens);
    const Rc = 2 * f1 * f2 / (f1 + f2);
    const kc = -Math.pow((f2 - f1) / (f1 + f2), 2);
    const b = Math.sqrt(f1 * f2);
    // Rim radius: the ellipsoid's equator (its max radius) — the focused cone from F2 fills only
    // ~half the lens, so the bowl is limited by the equator/housing, not by the lens aperture.
    const r1 = Math.min(envR - 3, b - 0.5);
    const r0 = keepOut + 0.5;
    if (r1 > r0) {
      out.push({
        type: 'rev', id: 'bowl', O: [xBack, 0, 0], W: [1, 0, 0],
        seg: { kind: 'conic', zv: 0, R: Rc, k: kc, r0, r1 }, front: -1,
        optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false },
      });
    }

    // --- lens: aspheric (hyperbolic) front, toric back for horizontal spread ---
    const RL = (n - 1) * fL, kL = -n * n;
    const sL = conicSag(RL, kL, rLens);
    const thick = (isFinite(sL) ? sL : 0) + 2;
    const backFace = { z: thick };
    if (o.curvX) backFace.curv = [o.curvX, 0, 0];
    out.push({
      type: 'lens', id: 'lens', O: [xFrontLens, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], r: rLens,
      ior: n, front: { z: 0, R: RL, k: kL }, back: backFace,
    });

    // --- stray-light baffle: absorb the forward cone that misses the bowl and cap ---
    // (an open housing would otherwise let it escape straight up to the 10U-90U sky window).
    const rBaffle = envR - 2;
    if (rBaffle > rLens + 2) {
      const xB0 = xb + keepOut + 1, xB1 = xFrontLens;
      if (xB1 > xB0) out.push({
        type: 'rev', id: 'baffle', O: [xB0, 0, 0], W: [1, 0, 0],
        seg: { kind: 'line', z0: 0, r0: rBaffle, z1: xB1 - xB0, r1: rBaffle }, front: 1,
        optics: { interaction: 'absorb', reflectivity: 0, twoSided: true },
      });
    }

    // --- cut-off shield ---
    const zL = fL * Math.tan(o.aimDeg * D2R);        // left cut-off at aimDeg below horizon
    const zR = -fL * Math.tan(o.riseDeg * D2R);       // right kick-up at riseDeg above horizon
    out.push(...shieldStair(xF2, zL, zR, 0, envR));

    // --- cap for bulbs with no black-top obscuration (HB3) ---
    if (!src.obscuration) {
      const halfL = (src.length || 5) / 2;
      const capD = halfL + 4.25 / Math.tan(45 * D2R);
      out.push({
        type: 'plane', id: 'cap', P: [xb + capD, 0, 0], n: [-1, 0, 0],
        clip: { kind: 'disc', r: 4.25 },
        optics: { interaction: 'absorb', reflectivity: 0, twoSided: true },
      });
    }

    return out;
  }

  RF.Solvers.register({
    id: 'proj-fmvss', name: 'Projector: ellipsoid + shield + aspheric lens', version: '0.1',
    modes: ['spec'],
    settings: [
      { key: 'mag', label: 'Reflector magnification (f2/f1)', type: 'number', min: 1.1, max: 4, step: 0.05, default: 2.75 },
      { key: 'fL', label: 'Lens focal length (mm)', type: 'number', min: 15, max: 80, step: 1, default: 40 },
      { key: 'rLens', label: 'Lens aperture radius (mm)', type: 'number', min: 10, max: 60, step: 1, default: 44 },
      { key: 'curvX', label: 'Back-face horizontal curvature (1/mm)', type: 'number', min: 0, max: 0.04, step: 0.001, default: 0.012 },
      { key: 'aimDeg', label: 'Left cut-off aim (deg D)', type: 'number', min: 0.1, max: 1.5, step: 0.05, default: 0.4 },
      { key: 'riseDeg', label: 'Right kick-up (deg U)', type: 'number', min: 0, max: 3, step: 0.1, default: 0.7 },
    ],
    solve(input, settings, tools) {
      const surfaces = build(input, settings);
      return {
        surfaces,
        needs: { bounces: 3 },
        notes: [
          'ellipsoid reflector: F1 at bulb, F2 at ' + (input.source.pos[0] + Math.max(8, (input.source.pos[0] - (input.envelope.center[0] - input.envelope.half[0])) * (settings.mag - 1))).toFixed(1) + ' mm',
          'staircase shield: left cut-off ' + settings.aimDeg + ' deg D, right kick-up ' + settings.riseDeg + ' deg U',
          'aspheric lens f=' + settings.fL + ' mm, toric back curvX=' + settings.curvX,
        ],
      };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
