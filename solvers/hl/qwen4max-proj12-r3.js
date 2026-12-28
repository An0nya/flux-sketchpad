/* Flux headlamp bench: qwen4max-proj12-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-proj12-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — faceted ellipsoidal projector low beam (US FMVSS LB2V / UN R112 style).
 *
 * Architecture: a set of ellipsoidal reflector facets behind the filament, each imaging the
 * filament onto a point in a shield plane in front of the bulb. An absorbing shield with a
 * flat cut-off on the left and a raised step on the right clips the beam; a long-focal-length
 * toric lens images the shield plane to infinity, giving a sharp cut-off. A cap blocks direct
 * forward light and a short shroud catches stray rear light. Facet aims are assigned by role
 * (hot zone, right step, left/right foreground, left sign glow) to paint the regulation pattern.
 *
 * Geometry is derived from input.source and input.envelope so it adapts to housing depth/diameter
 * and bulb size. Deterministic: no clock, no randomness beyond the fixed seed passed to trace.
 */
RF.Solvers.register({
  id: 'faceted-projector-lb', name: 'Faceted projector low beam', version: '0.1', modes: ['paint'],
  settings: [
    { key: 'fScale', label: 'Lens focal scale', type: 'range', min: 0.5, max: 1.3, step: 0.05, default: 1.0 },
    { key: 'cutV', label: 'Cut-off height (deg, +up)', type: 'number', min: -2, max: 1, step: 0.1, default: -0.4 },
    { key: 'stepV', label: 'Right step height (deg)', type: 'number', min: 0, max: 3, step: 0.1, default: 1.3 },
  ],
  solve(input, s, tools) {
    const V = RF.V, D2R = Math.PI / 180;
    const src = input.source;
    const S0 = src.pos.slice();
    const env = input.envelope;
    // envelope is a cylinder along x: centre +/- half. Derive available rear/front depth and radius.
    const cx = env.center[0], hx = env.half[0];
    const rad = Math.min(env.half[1], env.half[2]);
    const minX = cx - hx, maxX = cx + hx;
    const rearDepth = Math.max(6, -minX);          // room behind the filament
    const frontDepth = Math.max(20, maxX);         // room in front
    const keepOut = (env.keepOut || 5) + 1;
    const refl = input.limits.reflectivity;
    const maxFacets = input.limits.maxFacets || 10;

    // --- scale the projector to the housing ---
    const bowlR = Math.max(8, Math.min(24, rearDepth - 4));
    const xSh = bowlR + 21;                         // shield plane in front of filament
    const fMax = Math.max(40, frontDepth - 18 - xSh);   // leave room for lens sag + edge
    const f = Math.min(120, fMax) * (s.fScale || 1);
    const fx = f * 1.0;                             // toric horizontal focal (tuned equal to f for HB3)
    const rL = Math.max(12, Math.min(rad - 8, 33));
    const cutV = s.cutV != null ? s.cutV : -0.4;
    const stepV = s.stepV != null ? s.stepV : 1.3;
    const stepH = 1.0, stepEnd = 3.5;
    const xL = xSh + f;
    const zEdge = -f * Math.tan(cutV * D2R);
    const yStep = stepH * fx * D2R, yEnd = stepEnd * fx * D2R;
    const zStep = zEdge - f * Math.tan(stepV * D2R);
    const frScale = bowlR / 24;

    // --- facet layout: [polarDeg, azDeg, aimH, aimV, facetR, vergenceSpread] ---
    // polar measured from the rear (-x) axis; az about the axis. Small polar steers predictably.
    const layout = [
      [18, 0, 1.3, -1.15, 14, 1], [26, 45, 1.8, -1.3, 14, 1], [26, -45, 2.3, -1.45, 14, 1],
      [38, 135, -7.5, -2.2, 12, 0.8], [38, -135, 9, -2.3, 10, 0.85],
      [46, 160, -12, -2.6, 11, 0.7], [46, -160, 12, -2.6, 9, 0.75],
      [30, 180, -5, 2.5, 6, 0.8],
      [34, 20, 2.0, 0.4, 2, 0.6],
      [40, 150, -3.5, -0.9, 10, 0.9],
    ].slice(0, maxFacets);

    const surfaces = [];
    layout.forEach((L, i) => {
      const [pol, azd, h, v, fr, sp] = L;
      const polar = pol * D2R, az = azd * D2R;
      const dir = [-Math.cos(polar), Math.sin(polar) * Math.cos(az), Math.sin(polar) * Math.sin(az)];
      const Pf = V.add(S0, V.mul(dir, bowlR));
      const Q = [xSh, fx * Math.tan(h * D2R), -f * Math.tan(v * D2R)];
      const di = V.len(V.sub(Q, Pf));
      surfaces.push({ type: 'facet', id: 'F' + i, P: Pf, S0, Z: Q, di,
        vg: [sp / di, 1 / di], ax: [0, 1, 0],
        clip: { kind: 'disc', r: fr * frScale },
        optics: { interaction: 'reflect', reflectivity: refl } });
    });

    // --- absorbing shield: flat cut-off left, raised step on the right, sign window on the left ---
    const big = Math.max(20, Math.floor((rad - 2) * 0.707));   // rectangle corners stay inside the cylinder
    const rect = (y0, y1, z0, z1, id) => surfaces.push({ type: 'plane', id, P: [xSh, 0, 0], n: [1, 0, 0],
      clip: { kind: 'poly', pts3: [[xSh, y0, z0], [xSh, y1, z0], [xSh, y1, z1], [xSh, y0, z1]] },
      optics: { interaction: 'absorb' } });
    const signH = -5, signV = 2.5, w = 4 * frScale;
    const yS = fx * Math.tan(signH * D2R), zS = -f * Math.tan(signV * D2R);
    const hy0 = yS - w, hy1 = yS + w, hz0 = zS - w, hz1 = zS + w;
    rect(-big, hy0, -big, zEdge, 'SB1a');
    rect(hy1, yStep, -big, zEdge, 'SB1b');
    rect(hy0, hy1, -big, hz0, 'SB1c');
    rect(hy0, hy1, hz1, zEdge, 'SB1d');
    rect(yStep, yEnd, -big, zStep, 'SB2');
    rect(yEnd, big, -big, zEdge, 'SB3');

    // --- cap: block direct forward light near the axis ---
    const capR = Math.max(3, 5 * frScale), capX = Math.max(keepOut + 2, 9 * frScale);
    surfaces.push({ type: 'plane', id: 'CAP', P: [capX, 0, 0], n: [-1, 0, 0],
      clip: { kind: 'disc', r: capR }, optics: { interaction: 'absorb' } });

    // --- short shroud: catch stray rear light without clipping the focused beam ---
    const shroudR = Math.min(rad - 4, rL + 7), shroudX1 = xSh + 10;
    surfaces.push({ type: 'rev', id: 'SHROUD', O: S0, W: [1, 0, 0], front: 1,
      seg: { kind: 'line', z0: capX + 3, r0: shroudR, z1: shroudX1, r1: shroudR },
      optics: { interaction: 'absorb', twoSided: true } });

    // --- toric lens: images the shield plane to infinity (sharp cut-off) ---
    const ior = 1.49, ccx = 1 / ((ior - 1) * fx), ccy = 1 / ((ior - 1) * f);
    const sag = 0.5 * Math.max(ccx, ccy) * rL * rL;
    surfaces.push({ type: 'lens', id: 'L1', O: [xL, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], r: rL,
      front: { z: 0, curv: [ccx, ccy, 0] }, back: { z: sag + 3 }, ior });

    tools.progress(1);
    return { surfaces, needs: { bounces: 5 },
      notes: ['faceted projector: bowlR ' + bowlR.toFixed(1) + ' xSh ' + xSh.toFixed(1) + ' f ' + f.toFixed(1) + ' fx ' + fx.toFixed(1) + ' rL ' + rL.toFixed(1)] };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
