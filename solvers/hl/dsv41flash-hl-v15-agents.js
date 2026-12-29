/* Flux headlamp bench: dsv41flash-hl-v15-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-hl-v15-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — a faceted free-form reflector for a single-filament halogen low beam.
 *
 * Every facet is an exact paraboloid patch (image focus at infinity), so it collimates the source
 * point it sees; the filament's own extent sizes its beamlet.  A facet on the equator (left or right
 * of the bulb) images the axial filament as a HORIZONTAL streak; one on the vertical meridian images
 * it as a VERTICAL streak.  The design composes those beamlets:
 *   - a cut-off band of horizontal streaks whose bright top edge sits on the horizon (the judge aims
 *     the VOL cut-off onto 0.4 D, so built on H it lands there),
 *   - fill bands below it, a hot spot near 1.5 D 2 R, wide facets for 2 D and 4 D,
 *   - a few weak upper-band facets for the FMVSS sign minimums.
 * Cells are measured in direction from the bulb, so the bowl is a shrunken copy of the scene's
 * envelope, and the filament's real size is what sets every beamlet.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const { V, Geo } = RF;
  const D2R = Math.PI / 180;

  const DEF = {
    cellDeg: 8.0,
    insetMm: 1.0,
    fillFrac: 0.9,
    edgeV: -0.60,     // built aim height of the cut-off band (its bright top then sits on H)
    vShift: 0.0,    // global vertical trim of the plan (built = nominal + 0.4 + vShift)
    edge: 0.22,
    hot: 0.26,
    mid: 0.12,
    wide: 0.16,
    low: 0.16,
    upper: 0.06,
    hMax: 20,
  };

  function insetEnvelope(env, mm) {
    return Object.assign({}, env, { half: env.half.map((h) => Math.max(1, h - mm)) });
  }

  function solve(input, settings) {
    const P = Object.assign({}, DEF, settings || {});
    const src = input.source, S = src.pos.slice(), fr = RF.Source.frame(src);
    const env0 = input.envelope, conv = input.spec ? input.spec.conv : 'A';
    const env = insetEnvelope(env0, P.insetMm);
    const keep = Math.max(env0.keepOut || 0, 3) * 1.05;
    const budget = Math.max(1, input.limits.maxFacets | 0);
    const dOf = (h, v) => RF.FarField.dirOf(h, v, conv);
    const inside = (p) => Geo.envInside(env, p, 1e-12) && V.dist(p, S) >= keep;
    // nominal v -> built v.  The judge finds the cut-off at vTop and moves it to 0.4 D, so a feature that
    // must read at nominal v has to be built at v + vTop + 0.4.  vTop is the edge band's bright top,
    // empirically edgeV + 0.26.
    const vTop = P.vShift;
    const vB = (v) => v + 0.4 + vTop;

    // ---- candidate cells: polar tiling of directions from the bulb ----
    const cands = [];
    const db = P.cellDeg * D2R;
    for (let bd = P.cellDeg / 2; bd <= 145; bd += P.cellDeg) {
      const b = bd * D2R, sb = Math.sin(b), cb = Math.cos(b);
      const nphi = Math.max(6, Math.round(2 * Math.PI * Math.max(sb, 0.35) / db));
      for (let i = 0; i < nphi; i++) {
        const ph = i / nphi * 2 * Math.PI;
        const u = [-cb, sb * Math.cos(ph), sb * Math.sin(ph)];
        const halfB = db / 2, halfP = Math.PI / nphi;
        const at = (bb, pp) => [-Math.cos(bb), Math.sin(bb) * Math.cos(pp), Math.sin(bb) * Math.sin(pp)];
        const cornerDirs = [at(b - halfB, ph - halfP), at(b - halfB, ph + halfP), at(b + halfB, ph + halfP), at(b + halfB, ph - halfP)];
        let R = Infinity;
        for (const d of [u].concat(cornerDirs)) { const iv = Geo.envInterval(env, S, d); if (!(iv[1] > 0)) { R = -1; break; } R = Math.min(R, iv[1]); }
        if (!(R > 0)) continue;
        R *= P.fillFrac;
        if (R < keep + 2) continue;
        const Pcen = V.add(S, V.mul(u, R));
        if (!inside(Pcen)) continue;
        const om = RF.FarField.binOmega(-P.cellDeg / 2, P.cellDeg / 2, bd - P.cellDeg / 2, bd + P.cellDeg / 2, 'A');
        const flux = RF.Solver.intensityToward(src, fr, u) * Math.abs(om);
        const uperp = Math.hypot(u[1], u[2]);
        let tilt = uperp > 1e-6 ? Math.abs(Math.atan2(u[2], u[1]) * 180 / Math.PI) % 180 : 90;
        if (tilt > 90) tilt = 180 - tilt;                      // 0 = horizontal streak, 90 = vertical
        cands.push({ u, R, cornerDirs, flux, bd, phi: ph * 180 / Math.PI, tilt, reach: uperp });
      }
    }

    // ---- plan: groups of beamlet requests (built v) ----
    // The judged cut-off is the one at 2.5 L, so the LEFT edge is the clean horizon line; FMVSS allows a
    // raised shoulder on the right (0.5U 1R-3R 500..2700, 1.5U 1R-3R 200..1400), built as one narrow
    // VERTICAL streak column at h 1..3 so it cannot spill onto the -2.5 scan.
    const groups = [];
    const G = (name, n, maxTilt, aims, opts) => groups.push(Object.assign({ name, n: Math.max(1, Math.round(n)), maxTilt, aims, shrink: 1 }, opts || {}));
    const vE = () => P.edgeV;
    const edgeL = [], edgeR = [];
    let ei = 0;
    for (let h = -P.hMax - 0.5; h <= 0.6 + 1e-9; h += 3.0, ei++) edgeL.push([h, vE() + [0, 0.15, -0.15][ei % 3]]);
    ei = 0;
    for (let h = 1.2; h <= P.hMax + 1e-9; h += 3.0, ei++) edgeR.push([h, vE() + [0, 0.12, -0.12][ei % 3]]);
    G('edgeL', P.edge * budget * 0.55, 8, edgeL, { comp: true });
    G('edgeR', P.edge * budget * 0.45, 10, edgeR, { comp: true });
    const hotAims = [];
    for (let h = 0; h <= 5.2 + 1e-9; h += 1.3) for (const v of [-1.5, -1.15, -0.8]) hotAims.push([h, vB(v)]);
    G('hot', P.hot * budget, 18, hotAims);
    const midAims = [];
    for (let h = -8; h <= 0.5 + 1e-9; h += 1.6) for (const v of [-1.5, -1.15, -0.8]) midAims.push([h, vB(v)]);
    G('mid', P.mid * budget, 20, midAims);
    const wideAims = [];
    for (const h of [9, 12, 15, 18]) for (const sg of [-1, 1]) for (const v of [-2.2, -1.5]) wideAims.push([sg * h, vB(v)]);
    G('wide', P.wide * budget, 30, wideAims);
    const lowAims = [];
    for (const h of [8, 14, 20]) for (const sg of [-1, 1]) for (const v of [-4.4, -3.2]) lowAims.push([sg * h, vB(v)]);
    G('low', P.low * budget, 90, lowAims);
    // right shoulder: one narrow vertical column at h ~2, shrunk (a few hundred cd)
    G('shoulder', 5, 90, [[1.6, vB(0.4)], [2.1, vB(0.45)], [2.6, vB(0.5)], [1.9, vB(0.4)], [2.4, vB(0.55)], [2.2, vB(0.45)], [1.8, vB(0.35)]], { shrink: 0.45, preferHigh: true });
    // weak upper band (FMVSS sign minimums)
    G('upper', 7, 6, [[-8, vB(4.4)], [8, vB(4.4)], [-4, vB(2.4)], [-8.5, vB(4.2)], [8.5, vB(4.2)], [-7.5, vB(4.6)], [7.5, vB(4.6)]], { shrink: 0.4, preferHigh: false });

    const slots = [];
    for (const g of groups) {
      for (let i = 0; i < g.n; i++) {
        const a = g.aims[i % g.aims.length];
        slots.push({ h: a[0], v: a[1], maxTilt: g.maxTilt, group: g.name, shrink: g.shrink, preferHigh: !!g.preferHigh, comp: !!g.comp });
      }
    }
    while (slots.length < budget) { const a = edgeL[slots.length % edgeL.length]; slots.push({ h: a[0], v: a[1], maxTilt: 10, group: 'edgeL', shrink: 1 }); }
    slots.length = budget;
    slots.sort((a, b) => (a.maxTilt + (a.preferHigh ? 100 : 0)) - (b.maxTilt + (b.preferHigh ? 100 : 0)) || (b.v - a.v));

    const free = cands.slice();
    // the cut-off band must come from cells of (nearly) the same throw: the source image height is
    // r_f / R, so a mix of throws gives a ramp instead of an edge.
    const rMax = cands.reduce((m, c) => Math.max(m, c.R), 0);
    const take = (maxTilt, hAim, preferHigh, aimDir, farOnly) => {
      let best = -1, bestScore = -Infinity;
      const wantSide = hAim === undefined || Math.abs(hAim) < 4 ? 0 : -Math.sign(hAim);   // h>0 = world -y
      for (let i = 0; i < free.length; i++) {
        const c = free[i];
        if (c.tilt > maxTilt) continue;
        // a cell too close to the aim has a degenerate (very short focus) paraboloid: its corners fly off
        if (aimDir && V.dot(c.u, aimDir) > 0.2) continue;
        let sc = c.reach * (1 - c.tilt / 300);
        if (Math.abs(hAim) < 7) sc = -c.tilt * 2 + c.reach * 0.1 + c.R * 0.004;   // flat, far cell for the cut-off
        if (preferHigh) sc = c.tilt * 0.01 + c.reach;
        if (wantSide && Math.sign(c.u[1]) === wantSide) sc += 0.25;
        if (sc > bestScore) { bestScore = sc; best = i; }
      }
      return best < 0 ? null : free.splice(best, 1)[0];
    };
    const buildFacet = (id, q, pick) => {
      // a beamlet's bright top sits r_filament / R above its aim; pull the aim down for short cells so
      // every edge facet's top lands on the same line (a flat cut-off)
      const va = q.comp ? q.v + 80.2 * (1 / 70 - 1 / pick.R) : q.v;
      const d = dOf(q.h, va);
      const Pcen = V.add(S, V.mul(pick.u, pick.R));
      const Z = V.add(Pcen, V.mul(d, 1e6));
      const fq = Geo.facetQuadric(Pcen, S, Z, 1e300);
      const sh = q.shrink === undefined ? 1 : q.shrink;
      const dirs = pick.cornerDirs.map((dd) => V.norm(V.add(pick.u, V.mul(V.sub(dd, pick.u), sh))));
      const pts3 = dirs.map((dd) => {
        const roots = Geo.quadricRay(fq.A, fq.b, Pcen, S, dd).filter((t) => t > 0);
        if (!roots.length) return null;
        const want = V.dist(S, Pcen);
        return V.madd(S, dd, roots.reduce((m, x) => (Math.abs(x - want) < Math.abs(m - want) ? x : m), Infinity));
      });
      if (pts3.some((p) => !p || !inside(p))) return null;
      return { type: 'facet', id, group: 'A', P: Pcen, S0: S.slice(), Z, flat: false, di: 1e300,
        clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false },
        info: { aim: [q.h, va], group: q.group, flux: pick.flux * sh * sh } };
    };

    const surfaces = [];
    let idn = 0;
    for (const q of slots) {
      let sfc = null;
      for (let attempt = 0; attempt < 8 && !sfc; attempt++) {
        const pick = take(q.maxTilt, q.h, q.preferHigh, dOf(q.h, q.v));
        if (!pick) break;
        sfc = buildFacet('F' + (idn++), q, pick);
      }
      if (sfc) surfaces.push(sfc);
    }
    return { surfaces, notes: ['facets ' + surfaces.length + ' of ' + budget + '; candidates ' + cands.length] };
  }

  RF.Solvers.register({
    id: 'hl-solver', name: 'Halogen low beam (faceted)', version: '0.3', modes: ['spec'],
    settings: Object.keys(DEF).map((k) => ({ key: k, label: k, type: 'number', default: DEF[k], step: 0.05 })),
    solve(input, settings) { return solve(input, settings || {}); },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
