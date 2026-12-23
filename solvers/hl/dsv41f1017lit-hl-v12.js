/* Flux headlamp bench: dsv41f1017lit-hl-v12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41f1017lit-hl-v12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — low-beam (FMVSS 108 LB2V) designer for single-filament halogen bulbs in real headlamp housings.
 *
 * Approach: a faceted reflector. RF.ModeA.plan() finds, for every azimuthal spoke around the bulb, the tailored
 * profile curve that captures the most flux inside the envelope; it carves that curve into equal-flux direction
 * cells (the facets). We then decide what each facet should light: a target intensity map I*(h, v) in cd, built
 * from input.spec (floors at the minimums, holes at the maximums) and from a low-beam shape (hot spot under the
 * cut-off, wide spread, a dim lobe above the horizon for the sign points). Facets are aimed at the map's zones and
 * given the curvature whose tile matches the zone size.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const V = RF.V;
  const D2R = Math.PI / 180;

  // ---------------------------------------------------------------- the target intensity map
  // h, v in degrees (lamp frame: h > 0 right, v > 0 up). Returns cd for ONE lamp.
  function Istar(h, v, P) {
    // cut-off line: flat on the oncoming (left) side at vc; on the own (right) side it steps up
    const vc = h <= 0 ? P.vc : Math.min(P.vc + P.rise * h, P.vcTop);
    const below = 1 / (1 + Math.exp((v - vc) / P.soft));            // 1 well below the line, 0 well above
    // hot spot under the line, right of centre
    const hot = Math.exp(-(((h - P.hh) / P.hw) ** 2) - (((v - P.hv) / P.hvv) ** 2));
    // wide spread along the beam
    const wide = Math.exp(-((h / P.ww) ** 2) - (((v - P.wv) / P.wvv) ** 2));
    // dim lobe above the horizon (the FMVSS sign points: 4U 8L/R, 2U 4L, 1.5U 1R-3R, 0.5U 1R-3R)
    const lobe = Math.exp(-(((h + P.ah) / P.aw) ** 2) - (((v - P.av) / P.awv) ** 2));
    const lobeR = Math.exp(-(((h - P.ahR) / P.awR) ** 2) - (((v - P.avR) / P.awvR) ** 2));
    let I = (P.hot * hot + P.wide * wide) * below + P.above * lobe + P.aboveR * lobeR;
    // foreground: keep the 2-4D band alive but not hot (below4 term)
    return Math.max(0, I);
  }

  // spec limits at (h, v): the largest min and the smallest max of any item within `rad` degrees
  function limitsAt(items, h, v, rad) {
    let lo = 0, hi = 0;
    for (const it of items) {
      let inside = false, dmin = Infinity;
      if (it.kind === 'point') { const d = Math.hypot(it.h - h, it.v - v); inside = d <= rad; dmin = d; }
      else if (it.kind === 'zone' && it.poly) {
        if (polyIn(it.poly, h, v)) inside = true;
        else { for (const p of it.poly) { const d = Math.hypot(p[0] - h, p[1] - v); if (d < dmin) dmin = d; } inside = dmin <= rad; }
      } else continue;
      if (!inside) continue;
      if (it.min > 0) lo = Math.max(lo, it.min);
      if (it.max > 0) hi = hi > 0 ? Math.min(hi, it.max) : it.max;
    }
    return { lo, hi };
  }
  function polyIn(poly, h, v) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > v) !== (yj > v) && h < (xj - xi) * (v - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }

  const DEFAULTS = {
    vc: -0.45, rise: 0.55, vcTop: 1.1, soft: 0.22,
    hh: 2.0, hw: 4.5, hv: -1.3, hvv: 1.2, hot: 30000,
    ww: 16, wv: -2.0, wvv: 2.6, wide: 2500,
    ah: 5.0, av: 2.4, aw: 6.0, awv: 1.6, above: 260,
    ahR: 2.0, avR: 0.9, awR: 3.0, awvR: 0.9, aboveR: 800,
    minMargin: 1.6, maxMargin: 0.6, floorRatio: 0.0,
  };

  RF.Solvers.register({
    id: 'halogen-lb2v', name: 'Halogen low beam (FMVSS LB2V)', version: '0.1',
    modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve(input, settings, tools) {
      const spec = input.spec, T = RF.Engine.designFrame(input.target), res = input.paint.res, D = T.C[0];
      const P = Object.assign({}, DEFAULTS);
      const items = spec ? spec.items : [];
      const cells = new Array(res * res).fill(0);
      let mx = 0;
      for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
        const [u, v] = RF.Engine.cellCenter(T, i, j);
        const h = Math.atan(u / D) / D2R, vv = Math.atan(v / D) / D2R;
        let I = Istar(h, vv, P);
        if (items.length) {
          const { lo, hi } = limitsAt(items, h, vv, 1.2);
          if (lo > 0) I = Math.max(I, lo * P.minMargin);
          if (hi > 0) I = Math.min(I, hi * P.maxMargin);
        }
        cells[j * res + i] = I; if (I > mx) mx = I;
      }
      if (mx > 0) for (let k = 0; k < cells.length; k++) cells[k] = +(cells[k] / mx).toFixed(5);
      const scene = { source: input.source, target: input.target, envelope: input.envelope,
        modeA: { paint: cells, budget: input.limits.maxFacets, facetType: 'curved', reflectivity: input.limits.reflectivity, minDistance: settings.minDistance } };
      const g = RF.ModeA.generate(scene);
      return { surfaces: g.surfaces, intent: g.intent, notes: ['facets ' + g.surfaces.length + ' ' + JSON.stringify(g.report).slice(0,1500)] };
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
