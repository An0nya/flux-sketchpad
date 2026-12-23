/* Flux headlamp bench: kimik31pro-hl-h11's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-kimik31pro-hl-h11--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Deterministic, full-wrap free-form reflector for axial R37 halogen low beams. */
(function () {
  'use strict';
  const V = RF.V, Geo = RF.Geo;
  const D2R = Math.PI / 180;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (a) => mul(a, 1 / Math.hypot(...a));

  function makeDesign(input, opts) {
    opts = opts || {}; makeDesign.lastDrops = [];
    const src = input.source, S = src.pos.slice(), env = input.envelope;
    const longBulb = Math.max(0, Math.min(1, ((src.length || 4.5) - 4.5) / 0.6));
    const clearance = Math.max(env.keepOut || 0, opts.minDistance || 0);
    const xmin = env.center[0] - env.half[0], xmax = env.center[0] + env.half[0];
    const back = Math.max(6, S[0] - xmin), front = Math.max(6, xmax - S[0]);
    const f = Math.max(5.2, clearance + 0.2, Math.min(back - 0.35, (Math.sqrt(front * front + Math.min(env.half[1], env.half[2]) ** 2) - front) / 2));
    const big = Math.max(0, Math.min(1, (f - 35) / 8)), small = f < 18;
    const nsp = opts.spokes || 20, nth = opts.rings || 5, budget = Math.min(input.limits.maxFacets, nsp * nth);
    const margin = 0.25;
    const envIn = Object.assign({}, env, { half: env.half.map((x) => Math.max(0.1, x - margin)) });
    const dir = (th, ph) => [-Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
    const rho = (d) => 2 * f / Math.max(1e-6, 1 - d[0]);
    function maxTheta(ph) {
      // Find the last paraboloid point inside the real (round or rectangular) envelope.
      let lo = 0, hi = Math.PI * 0.495;
      for (let k = 0; k < 42; k++) {
        const m = (lo + hi) / 2, d = dir(m, ph), P = add(S, mul(d, rho(d)));
        const q = [P[0], P[1], P[2]];
        if (Geo.envInside(envIn, q, 1e-9)) lo = m; else hi = m;
      }
      return lo;
    }
    const facets = [];
    for (let j = 0; j < nsp; j++) {
      const pa = 2 * Math.PI * j / nsp, pb = 2 * Math.PI * (j + 1) / nsp, pc = (pa + pb) / 2;
      const tmax = Math.min(maxTheta(pa), maxTheta(pc), maxTheta(pb)) - 0.002;
      const c0 = Math.cos(5 * D2R), c1 = Math.cos(tmax);
      for (let i = 0; i < nth; i++) {
        const ca = c0 + (c1 - c0) * i / nth, cb = c0 + (c1 - c0) * (i + 1) / nth;
        const ta = Math.acos(ca), tb = Math.acos(cb), tc = Math.acos((ca + cb) / 2);
        const dc = dir(tc, pc), rc = rho(dc), P = add(S, mul(dc, rc));
        facets.push({ j, i, pa, pb, pc, ta, tb, tc, dc, P, vertical: Math.abs(Math.sin(pc)), flux: (c0 - c1) * (pb - pa) / nth });
      }
    }
    // Targets are ordered from vertically demanding to vertically forgiving.  Facets near the
    // horizontal sides see the axial coil nearly end-on in elevation and get those targets first.
    const targets = [];
    for (const q of [[-4,-0.45],[-6,-0.45],[-8,-0.5],[-5,-0.35]]) targets.push({ h: q[0], v: q[1], kind: 'leftHot' });
    for (let i = 0; i < ((small ? 20 : 16) + (opts.hotExtra || 0)); i++) { const h = 2 + 1.5 * Math.sin(i * 2.399963); targets.push({ h, v: -1.0 + 0.35 * Math.cos(i * 2.399963), kind: 'hot' }); }
    for (let i = 0; i < ((small ? 11 : 15) - (opts.hotExtra || 0)); i++) targets.push({ h: -10 + 20 * (i + 0.5) / ((small ? 11 : 15) - (opts.hotExtra || 0)), v: -0.72, kind: 'shelf' });
    for (const h of [-10,-8,-6,-4,-2]) targets.push({ h, v: -1.85, kind: 'wide', core: true });
    for (const h of [-20,-18,-16,-14,-12,0,2,4,6,8,10,12,14,16,18,20,-1,1,12,20]) targets.push({ h, v: -1.85, kind: 'wide' });
    const ordered = facets.filter((q) => q.vertical < 0.82).sort((a, b) => a.vertical - b.vertical || a.j - b.j || a.i - b.i);
    const surfaces = [];
    for (let k = 0; k < Math.min(ordered.length, 60, budget); k++) {
      let fct = ordered[k]; const t = targets[k];
      if (t.kind === 'leftHot') {
        // Put the oncoming-road facets exactly in the horizontal meridian.  There the
        // axial coil has almost no elevation extent, so road reach does not have to be
        // bought with a broad, glaring vertical image.  Their cells share the φ=π edge.
        const pc = Math.PI, dc = dir(fct.tc, pc);
        fct = Object.assign({}, fct, { pc, dc, P: add(S, mul(dc, rho(dc))) });
      }
      const P = fct.P;
      const baseV = t.v - (opts.down || 0);
      let cv = baseV, d, Z, fq;
      const edgeIters = opts.edge === false ? 0 : 5;
      for (let it = 0; it <= edgeIters; it++) {
        d = RF.FarField.dirOf(t.h, cv, input.spec.conv); Z = add(P, mul(d, 25000));
        fq = Geo.facetQuadric(P, S, Z, 1e308);
        if (it === edgeIters) break;
        const top = t.kind === 'wide' ? -0.45 : (t.h >= 0 ? -0.05 : -0.35);
        const fr = RF.Source.frame(src), pts = [S];
        const L = src.length || Math.max(src.w || 1, src.h || 1), r = src.radius || 0.5 * Math.max(src.w || 1, src.h || 1);
        for (const a of [-0.5, 0, 0.5]) for (let q = 0; q < 8; q++) {
          const ang = q * Math.PI / 4;
          pts.push(add(S, add(mul(fr.a, a * L), add(mul(fr.u, r * Math.cos(ang)), mul(fr.v, r * Math.sin(ang))))));
        }
        let maxV = -Infinity;
        for (const sp of pts) {
          const out = V.reflect(norm(sub(P, sp)), fq.n), hv = RF.FarField.hvOf(out, input.spec.conv);
          if (hv[1] > maxV) maxV = hv[1];
        }
        cv += top - maxV;
      }
      const edgeScale = t.kind === 'wide' ? (opts.wideEdge === undefined ? 0.25 : opts.wideEdge) + (src.power >= 1400 ? 0.05 * longBulb : 0) : t.kind === 'shelf' ? (opts.shelfEdge === undefined ? 0.85 : opts.shelfEdge) + (src.power >= 1400 ? 0.1 * longBulb : 0) : t.kind === 'leftHot' ? 0.6 + (src.power >= 1400 ? 0.35 : 0.2) * longBulb : (opts.edgeScale === undefined ? 0.6 : opts.edgeScale) + (src.power >= 1400 ? 0.15 * longBulb : 0);
      cv = baseV + edgeScale * (cv - baseV);
      if (t.kind === 'wide') cv -= t.h < -1.5 ? (t.core ? (opts.leftCoreDown || 0) + (src.power >= 1400 ? 0.1 * longBulb : 0) : (opts.leftWideDown || 0) + (src.power >= 1400 ? 0.2 * longBulb : 0)) : (t.h > 16 ? (opts.rightOuterDown || 0) : 0);
      cv += (opts.cutCenter === undefined ? 0.18 : opts.cutCenter) * Math.exp(-(((t.h + 2.5) / 0.6) ** 2))
        + (opts.cutSide === undefined ? -0.16 : opts.cutSide) * Math.exp(-(((t.h + 1.5) / 0.6) ** 2))
        + (opts.cutOuter === undefined ? -0.05 : opts.cutOuter) * Math.exp(-(((t.h + 3.5) / 0.6) ** 2));

      d = RF.FarField.dirOf(t.h, cv, input.spec.conv); Z = add(P, mul(d, 25000));
      fq = Geo.facetQuadric(P, S, Z, 1e308);
      let pts = null, curved = true;
      for (let shrink = 1; shrink > 0.019 && !pts; shrink *= 0.90) {
        const corners = [[fct.ta,fct.pa],[fct.tb,fct.pa],[fct.tb,fct.pb],[fct.ta,fct.pb]].map(([th,ph]) => {
          const th2 = fct.tc + (th - fct.tc) * shrink, ph2 = fct.pc + (ph - fct.pc) * shrink;
          return dir(th2, ph2);
        });
        const q = corners.map((dd, ci) => {
          const roots = Geo.quadricRay(fq.A, fq.b, P, S, dd).filter((x) => x > 0);
          if (!roots.length) return null;
          const want = rho(dd);
          const rr = roots.reduce((m, x) => Math.abs(x - want) < Math.abs(m - want) ? x : m, Infinity);
          return add(S, mul(dd, rr));
        });
        if (q.every((p) => p && Geo.envInside(envIn, p, 1e-9) && V.dist(p, S) >= clearance + 0.03)) pts = q;
      }
      if (!pts) {
        // Very oblique, large-deflection cells can outrun their paraboloid.  A flat fallback
        // keeps the direction cell and chief-ray aim; its extra aperture spread is useful at
        // the wide ends of the beam.
        curved = false; fq = Geo.facetQuadric(P, S, Z, null);
        const kc = dot(fq.n, sub(P, S));
        for (let shrink = 1; shrink > 0.019 && !pts; shrink *= 0.90) {
          const corners = [[fct.ta,fct.pa],[fct.tb,fct.pa],[fct.tb,fct.pb],[fct.ta,fct.pb]].map(([th,ph]) => dir(fct.tc + (th - fct.tc) * shrink, fct.pc + (ph - fct.pc) * shrink));
          const q = corners.map((dd) => { const den = dot(fq.n, dd); return den < -1e-9 ? add(S, mul(dd, kc / den)) : null; });
          if (q.every((p) => p && Geo.envInside(envIn, p, 1e-9) && V.dist(p, S) >= clearance + 0.03)) pts = q;
        }
      }
      if (!pts || !Geo.envInside(envIn, P, 1e-9)) { makeDesign.lastDrops.push({ k, kind: t.kind, h: t.h, v: cv, phi: fct.pc, theta: fct.tc, P, hadPts: !!pts }); continue; }
      surfaces.push({ type: 'facet', id: 'R' + k, group: 'A', P, S0: S.slice(), Z,
        flat: !curved, di: curved ? 1e308 : null, clip: { kind: 'poly', pts3: pts },
        optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false },
        info: { kind: t.kind, phi: fct.pc, theta: fct.tc } });
    }
    // Small, otherwise unused top/bottom cells provide the FMVSS upper-band
    // minimums.  Their tiny apertures limit flux instead of asking the bright road beam
    // to spill into the glare zones.  The cells are real reflector facets, clipped small.
    const glowScale = (opts.glow === undefined ? 0.28 : opts.glow) * Math.max(1, Math.sqrt(1350 / Math.max(1, src.power)));
    const aims = [[-8,4.1], [8,4.1], [-4,2.5 + (src.power >= 1400 ? 0.15 * longBulb : 0)], [0.8,1.55], [1.6,1.55], [2.4,1.55], [3.2,1.55]];
    if (big > 0) for (const h of [0.8,1.6,2.4,3.2]) aims.push([h,0.4]);
    if (glowScale > 0 && surfaces.length + aims.length <= input.limits.maxFacets) {
      const unused = facets.filter((q) => q.vertical >= 0.82);
      for (let u = 0; u < aims.length; u++) {
        const fct = unused[(u * 7 + 2) % unused.length], P = fct.P, h = aims[u][0], v = aims[u][1];
        const d = RF.FarField.dirOf(h, v, input.spec.conv), Z = add(P, mul(d, 25000));
        const fq = Geo.facetQuadric(P, S, Z, 1e308);
        const gs = glowScale * (u < 2 && small ? 1.5 : 1) * (u >= 7 ? 1.25 : u === 2 ? 1.8 - (src.power >= 1400 ? 0.3 * longBulb : 0) : 1) * (u >= 3 && u < 7 && src.power >= 1400 ? 1 - 0.2 * longBulb : 1) * (u >= 3 && u < 7 ? 1 - 0.75 * big : 1);
        const corners = [[fct.ta,fct.pa],[fct.tb,fct.pa],[fct.tb,fct.pb],[fct.ta,fct.pb]].map(([th,ph]) => dir(fct.tc + (th - fct.tc) * gs, fct.pc + (ph - fct.pc) * gs));
        const pts = corners.map((dd) => {
          const roots = Geo.quadricRay(fq.A, fq.b, P, S, dd).filter((x) => x > 0);
          if (!roots.length) return null;
          const want = rho(dd), rr = roots.reduce((m, x) => Math.abs(x - want) < Math.abs(m - want) ? x : m, Infinity);
          return add(S, mul(dd, rr));
        });
        if (!pts.every((p) => p && Geo.envInside(envIn, p, 1e-9) && V.dist(p, S) >= clearance + 0.03)) continue;
        surfaces.push({ type: 'facet', id: 'U' + u, group: 'A', P, S0: S.slice(), Z, flat: false, di: 1e308,
          clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false },
          info: { kind: 'upper-glow', phi: fct.pc, theta: fct.tc } });
      }
    }
    return surfaces;
  }

  RF.Solvers.register({
    id: 'h11-low-beam', name: 'Axial halogen low beam', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'down', label: 'Built-in downward aim (deg)', type: 'number', min: -2, max: 4, step: 0.1, default: 0 },
      { key: 'edge', label: 'Anchor source-image top edges', type: 'checkbox', default: true },
      { key: 'edgeScale', label: 'Hot/shelf edge correction', type: 'number', min: 0, max: 1.5, step: 0.05, default: 0.6 },
      { key: 'wideEdge', label: 'Wide edge correction', type: 'number', min: 0, max: 1.5, step: 0.05, default: 0.25 },
      { key: 'shelfEdge', label: 'Shelf edge correction', type: 'number', min: 0, max: 1.5, step: 0.05, default: 0.85 },
      { key: 'leftWideDown', label: 'Extra left wide downward aim', type: 'number', min: 0, max: 2, step: 0.1, default: 0.5 },
      { key: 'leftCoreDown', label: 'Extra left core-wide downward aim', type: 'number', min: 0, max: 2, step: 0.1, default: 0 },
      { key: 'rightOuterDown', label: 'Extra right outer downward aim', type: 'number', min: 0, max: 2, step: 0.1, default: 1.0 },
      { key: 'glow', label: 'Upper minimum facet aperture scale', type: 'number', min: 0, max: 0.6, step: 0.01, default: 0.28 },
      { key: 'cutCenter', label: 'Cut-off centre correction', type: 'number', min: -0.5, max: 0.5, step: 0.02, default: 0.36 },
      { key: 'cutSide', label: 'Cut-off inner-side correction', type: 'number', min: -0.5, max: 0.5, step: 0.02, default: 0.16 },
      { key: 'cutOuter', label: 'Cut-off outer-side correction', type: 'number', min: -0.5, max: 0.5, step: 0.02, default: 0 },
      { key: 'hotExtra', label: 'Facets moved from shelf to hot spot', type: 'number', min: 0, max: 4, step: 1, default: 0 },
    ],
    solve(input, settings, tools) {
      const surfaces = makeDesign(input, settings);
      return { surfaces, notes: ['full-wrap paraboloidal free-form facets: ' + surfaces.length].concat(makeDesign.lastDrops.map((q) => 'drop ' + JSON.stringify(q))) };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
