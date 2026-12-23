/* Flux headlamp bench: haiku55-proj12-noctx-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-haiku55-proj12-noctx-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — headlamp projector, US low beam (FMVSS 108 LB2V), for a projector housing with one filament bulb.
 *
 * Layout (all free except the reflector facets, which count against the budget):
 *   - one aspheric plano-convex lens (refracting, free): front face a hyperbola of revolution with R = (n−1) f,
 *     k = −n² (collimates a point at distance f in front of it), flat back; focal point F on the lens axis;
 *   - up to 10 reflecting facets on a sphere of radius Rb around the bulb: each facet is an exact ellipsoid with foci
 *     at the bulb and at an image point Z in the focal plane. The lens sends the image point at (y, z) of the focal
 *     plane to the direction (h, v) = (atan(y/f), −atan(z/f)), so each facet's aim (h, v) IS its beam spot;
 *   - an absorbing shield in the focal plane whose top edge is a profile v_edge(h) (degrees, the beam lies below it):
 *     a step at the centre gives the right-hand shelf, the outboard values give the dim upper glow;
 *   - an absorbing cap ahead of the filament when the bulb has none (direct forward light would otherwise escape).
 *
 * The facet aims and the shield profile come from a starting table, tuned by a deterministic coordinate search
 * against the judge's own rows (tools.trace with spec: true). The search has a fixed evaluation budget and no clock,
 * so the same scene always gives the same lamp. Output: surfaces only (the bulb is not moved).
 */
(function () {
  'use strict';
  const RF = globalThis.RF;
  const D2R = Math.PI / 180;
  const MAX_FACETS = 10;
  const NEEDS_BOUNCES = 3;             // facet (1) + lens entry and exit (2): what a beam ray needs (the host adds 2 per lens)
  const TRACE_BOUNCES = 5;             // what the judge traces with: 3 declared + 2 for the lens element (verify, solvers.js)
  // the profile nodes (degrees of h) and the bowl layout (2 polar bands x 5 azimuth sectors = 10 facets)
  const H_NODES = [-60, -20, -10, -4.6, -4.2, -3.6, -1.5, -0.5, 0.5, 1.5, 3, 6, 10, 20, 60];
  const SECT = [[-180, -108], [-108, -36], [-36, 36], [36, 108], [108, 180]];
  const BANDS = [[30, 75], [75, 140]];
  // starting table (tuned offline by solvers/dev/opt2.js on scenes/hb3-proj.json; see NOTES.md)
  const START = [4.5, 3.9, 5.1, 4.5, 4.5, -0.5, -1.7, -0.5, 1.5, 1.5, 1.5, 4.5, 3.9, 4.5, 5.1, -9, -2, 1, -2.7, -0.9, 1, 1.3, -0.6, 1, 1.7, 0.8, 1, 9, -2, 1, -4, 2, 0.85, -14.2, -2, 1, 2, -1.5, 1, 8, 4, 1, 20, -3.2, 1];

  function sagAsph(R, k, r) { return (r * r) / (R * (1 + Math.sqrt(1 - (1 + k) * r * r / (R * R)))); }

  // the lamp for one parameter vector x = [14 profile values, then (h, v, scale) per facet]
  function build(input, x, nFacets) {
    const env = input.envelope, cx = env.center[0], hx = env.half[0], Rm = Math.min(env.half[1], env.half[2]);
    const B = input.source.pos.slice(), xf = cx + hx, refl = input.limits.reflectivity;
    const n = 1.49, rL = 0.67 * Rm, f = 1.5 * rL, R = (n - 1) * f, k = -n * n;
    const sag = sagAsph(R, k, rL), t = sag + 3, Xl = xf - 3 - t, xF = Xl - f;     // lens: back face 3 mm short of the housing front
    const Rb = 0.8 * rL, S = [];
    S.push({ type: 'lens', id: 'lens', O: [Xl, 0, 0], W: [1, 0, 0], r: rL, front: { z: 0, R, k }, back: { z: t }, ior: n });
    const rS = (Rm - 1.5) / Math.SQRT2;          // shield half-width: its corners stay inside the housing circle
    // shield: the profile as a polyline in the focal plane (y = f tan h); the beam is below the edge, so the
    // shield blocks z below −f tan(edge). Each non-vertical segment becomes a convex trapezoid, clipped to |y| ≤ rS.
    const pts = H_NODES.map((h, i) => [f * Math.tan(h * D2R), -f * Math.tan(x[i] * D2R)]);
    let sN = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [y0, z0] = pts[i], [y1, z1] = pts[i + 1];
      if (y1 - y0 < 1e-9 || y1 < -rS || y0 > rS) continue;
      const at = (y) => z0 + (z1 - z0) * (y - y0) / (y1 - y0);
      const ya = Math.max(y0, -rS), yb = Math.min(y1, rS);
      if (yb - ya < 1e-6) continue;
      S.push({ type: 'plane', id: 'shield' + sN++, P: [xF, 0, 0], n: [1, 0, 0],
        clip: { kind: 'poly', pts3: [[xF, ya, -rS], [xF, yb, -rS], [xF, yb, at(yb)], [xF, ya, at(ya)]] }, optics: { interaction: 'absorb' } });
    }
    if (!(input.fixed && input.fixed.length) && Math.abs(input.source.axis[0]) > 0.999)
      S.push({ type: 'plane', id: 'cap', P: [B[0] + 9.4, 0, 0], n: [-1, 0, 0], clip: { kind: 'disc', r: 4.6 }, optics: { interaction: 'absorb' } });
    const pt = (th, ph) => [B[0] + Rb * Math.cos(th * D2R), B[1] + Rb * Math.sin(th * D2R) * Math.cos(ph * D2R), B[2] + Rb * Math.sin(th * D2R) * Math.sin(ph * D2R)];
    // the bowl must stay 1 mm in front of the back wall (a short housing puts the wall close to the bulb)
    const thBack = Math.acos(Math.max(-1, Math.min(1, (cx - hx + 1 - B[0]) / Rb))) / D2R;
    let i = 0, fi = H_NODES.length;
    for (const th of BANDS) for (const ph of SECT) {
      if (i >= nFacets) break;
      const h = x[fi++], v = x[fi++], sc = x[fi++];
      const pc = (ph[0] + ph[1]) / 2, half = (ph[1] - ph[0]) / 2 * sc, p0 = pc - half, p1 = pc + half;
      const t0 = Math.min(th[0], thBack - 1), t1 = Math.min(th[1], thBack);
      const corners = [pt(t0, p0), pt(t1, p0), pt(t1, p1), pt(t0, p1)];
      const c = pt((t0 + t1) / 2, (p0 + p1) / 2);
      const Z = [xF, f * Math.tan(h * D2R), -f * Math.tan(v * D2R)];
      const di = Math.hypot(Z[0] - c[0], Z[1] - c[1], Z[2] - c[2]);
      S.push({ type: 'facet', id: 'F' + i, P: c, S0: B.slice(), Z, flat: false, di, clip: { kind: 'poly', pts3: corners }, optics: { interaction: 'reflect', reflectivity: refl } });
      i++;
    }
    return { surfaces: S, geo: { xF, Xl, t, f, rL, Rb } };
  }

  // the judge's rows as one number to minimise: a hinge on each row's margin (10 % wanted), bench points at half weight
  function penalty(rows) {
    let J = 0;
    for (const r of rows) {
      const b = r.bound, v = r.value, w = String(r.name).endsWith('(bench)') ? 0.5 : 1;
      let pen;
      if (r.kind === 'gradient') pen = Math.max(0, 1.15 * 0.13 - v) / 0.13 * 10;
      else if (r.kind === 'linearity') pen = Math.max(0, v - 0.17) / 0.2 * 10;
      else if (r.isMin) pen = Math.max(0, 1.15 * b - v) / b * 10;
      else pen = Math.max(0, v - 0.85 * b) / b * 10;
      J += w * pen;
    }
    return J;
  }

  RF.Solvers.register({
    id: 'hl-projector-v1',
    name: 'Headlamp projector: faceted bowl, aspheric lens, profiled shield',
    version: '1.0',
    modes: ['paint'],                  // Spec mode solves through the paint path ('spec' counts as 'paint')
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'tuneRays', label: 'Tuning rays per candidate', type: 'number', min: 50000, step: 10000, default: 150000 },
      { key: 'sweeps', label: 'Tuning sweeps', type: 'range', min: 0, max: 3, step: 1, default: 1 },
    ],
    solve(input, settings, tools) {
      const nFacets = Math.min(MAX_FACETS, Math.floor((input.limits && input.limits.maxFacets) || MAX_FACETS));
      const rays = Math.max(50000, +settings.tuneRays || 150000), sweeps = Math.max(0, Math.min(3, Math.round(+settings.sweeps || 0)));
      let evals = 0;
      const judge = (x) => {
        evals++;
        const d = build(input, x, nFacets);
        const r = tools.trace(d.surfaces, { rays, spec: true, bounces: TRACE_BOUNCES });
        return r && r.spec ? penalty(r.spec.rows) - 0.0005 * (r.spec.lmWindow || 0) : Infinity;
      };
      let x = START.slice();
      let cur = judge(x);
      const step = x.map((_, i) => (i < H_NODES.length ? 0.6 : (i - H_NODES.length) % 3 === 2 ? 0.15 : 0.8));
      for (let sw = 0; sw < sweeps; sw++) {
        let improved = false;
        for (let i = 0; i < x.length; i++) for (const s of [1, -1]) {
          const y = x.slice(); y[i] += s * step[i];
          const J = judge(y);
          if (J < cur) { x = y; cur = J; improved = true; break; }
        }
        if (!improved) for (let i = 0; i < step.length; i++) step[i] *= 0.6;
      }
      const d = build(input, x, nFacets);
      return { surfaces: d.surfaces, intent: [], needs: { bounces: NEEDS_BOUNCES },
        notes: 'profile nodes ' + H_NODES.length + ', facets ' + Math.min(nFacets, 10) + ', tuning evals ' + evals + ' at ' + rays + ' rays, penalty ' + (Number.isFinite(cur) ? cur.toFixed(2) : 'n/a') };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
