/* Flux headlamp bench: kimik31pro-hl-v13-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-kimik31pro-hl-v13-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Deterministic faceted reflector for single-filament halogen low beams.
 * Source-space cells collect the flux; aperture azimuth controls where each cell is used.
 * A small fixed candidate search uses the host's own spec judge, never a scene name. */
(function () {
  'use strict';
  const D2R = Math.PI / 180;

  function design(input, settings, p) {
    const V = RF.V, Geo = RF.Geo, S = input.source.pos.slice(), E = input.envelope;
    const keep = Math.max(E.keepOut || 0, settings.minDistance || 0) + 0.15;
    const back = Math.max(10, S[0] - (E.center[0] - E.half[0]));
    const f = Math.max(10, Math.min(30, p.fRatio * back));
    const dir = (t, a) => [-Math.cos(t), Math.sin(t) * Math.cos(a), Math.sin(t) * Math.sin(a)];
    const base = (t, a) => { const d = dir(t, a), rho = 2 * f / (1 + Math.cos(t)); return V.madd(S, d, rho); };
    const inside = (q) => Geo.envInside(E, q, -0.002) && V.dist(q, S) >= keep;
    let tMax = 145 * D2R;
    const tOk = (t) => { for (let j = 0; j < 48; j++) if (!inside(base(t, 2 * Math.PI * j / 48))) return false; return true; };
    while (tMax > 65 * D2R && !tOk(tMax)) tMax -= D2R;
    const tMin = 20 * D2R, src = input.source, N = 1200, cdf = new Float64Array(N + 1);
    for (let i = 1; i <= N; i++) {
      const ta = tMin + (tMax - tMin) * (i - 1) / N, tb = tMin + (tMax - tMin) * i / N;
      const wa = RF.Source.intensity(src, Math.PI - ta) * Math.sin(ta), wb = RF.Source.intensity(src, Math.PI - tb) * Math.sin(tb);
      cdf[i] = cdf[i - 1] + 0.5 * (wa + wb) * (tb - ta);
    }
    const thetaAt = (q) => {
      const x = q * cdf[N]; let lo = 0, hi = N;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cdf[m] < x) lo = m; else hi = m; }
      const u = (x - cdf[lo]) / Math.max(1e-30, cdf[hi] - cdf[lo]);
      return tMin + (tMax - tMin) * (lo + u) / N;
    };
    const budget = Math.max(1, input.limits.maxFacets | 0), NP = Math.min(16, budget);
    const NT = Math.max(1, Math.min(6, Math.floor(budget / NP))), surfaces = [];
    const vAim = [-0.8, p.topV, p.midV, p.midV - 0.6, p.midV - 1.4, p.midV - 2.7];
    let dropped = 0;
    for (let k = 0; k < NT; k++) {
      const ta0 = thetaAt(k / NT), tb0 = thetaAt((k + 1) / NT), tc = thetaAt((k + 0.5) / NT);
      for (let j = 0; j < NP; j++) {
        const pa0 = 2 * Math.PI * j / NP, pb0 = 2 * Math.PI * (j + 1) / NP, pc = 0.5 * (pa0 + pb0);
        let h = 20 * (p.hScale || 1) * (-1 + 2 * (j + 0.5) / NP) + (p.hOffset || 0);
        let v = vAim[k] - p.drop * Math.sin(pc) ** 2, upper = false;
        if (k === 0 && p.upper) {
          v = -2 - p.drop * Math.sin(pc) ** 2;
          if (j === 4) { v = 4 + p.upperShift; upper = true; }
          else if (j === 6 && p.upperCentral) { v = 2 + p.upperShift + p.leftUpperShift; upper = true; }
          else if (j === 8 && p.upperCentral) { v = 0.5 + p.upperShift; upper = true; }
          else if (j === 9 && p.upperCentral) { v = 1.5 + p.upperShift; upper = true; }
          else if (j === 11) { v = 4 + p.upperShift; upper = true; }
        }
        if (p.hotWide && j === 5) h = -3.75;
        if (p.hotWide && j === 10) h = 3.75;
        const hotJ = p.hotWide ? (j >= 5 && j <= 10) : (j >= 6 && j <= 9);
        if ((k === p.hotK || (p.hotAll && k >= 1)) && hotJ && p.hotV !== null) v = p.hotV - Math.min(p.drop, 1.5) * Math.sin(pc) ** 2;
        if (k === p.hotK2 && hotJ && p.hotV2 !== null) v = p.hotV2 - Math.min(p.drop, 1.5) * Math.sin(pc) ** 2;
        const isHot = hotJ && (((k === p.hotK || (p.hotAll && k >= 1)) && p.hotV !== null) || (k === p.hotK2 && p.hotV2 !== null));
        if (isHot && (j === 6 || j === 7)) v -= p.hotLeftDrop;
        if (isHot && j === 7) v -= p.hot7Drop;
        if (isHot && j === 8) v -= p.hot8Drop;
        if (isHot && j === 6) v += p.hot6Shift;
        if (p.othersV !== null && !upper && !isHot && (k > 0 || p.upper)) v = p.othersV - 0.25 * k - p.drop * Math.sin(pc) ** 2;
        if (p.centralFillV !== null && !upper && !isHot && j >= 5 && j <= 10) v = p.centralFillV - 0.15 * k - p.drop * Math.sin(pc) ** 2;
        if (!upper && !(isHot && j === 6)) v += p.roadVShift;
        if (!upper && h < 0 && !(isHot && j === 6)) v += p.leftRoadVShift;
        if (!upper && !isHot && h < -6) v += p.leftWideVShift;
        if (!upper && !isHot && h < -6) h += p.leftWideHShift;
        if (!upper && !isHot && Math.abs(h) > 6 && p.wideSpread > 0) h *= 1 + p.wideSpread * Math.sin(pc) ** 2;
        if (p.wideMap && !upper && !isHot && Math.abs(h) > 6) h = (j < NP / 2 ? -1 : 1) * (12 + 8 * Math.abs(Math.sin(pc)));
        if (p.lowRescue && !upper && !isHot && v < -4) { h = (h < 0 ? -1 : 1) * 24; v = -3.2; }
        const supp = p.suppFlux > 0 && k === NT - 1 && (j === 0 || j === NP - 1);
        if (supp) { h = j === 0 ? -12 : 12; v = -2; }
        let built = null;
        const fluxShrink = supp ? p.suppFlux : (upper ? ((j === 4 || j === 11) ? p.signFlux : (j === 6 ? p.leftCentralFlux : p.centralFlux)) : (isHot && j === 6 ? p.hot6Flux : (p.wideMap && Math.abs(Math.sin(pc)) > 0.65 ? p.wideFlux : 1)));
        for (let shrink = fluxShrink; shrink >= 0.04 && !built; shrink *= 0.94) {
          const mixT = (t) => tc + (t - tc) * shrink, mixP = (a) => pc + (a - pc) * shrink;
          const ta = mixT(ta0), tb = mixT(tb0), pa = mixP(pa0), pb = mixP(pb0);
          const dc = dir(tc, pc), rho = 2 * f / (1 + Math.cos(tc));
          const P = V.madd(S, dc, rho * (0.9 + 0.1 * shrink));
          const out = RF.FarField.dirOf(h, v, input.spec ? input.spec.conv : 'A'), Z = V.madd(P, out, 1000);
          const fq0 = Geo.facetQuadric(P, S, Z, null), k0 = V.dot(fq0.n, V.sub(P, S));
          const cds = [[ta, pa], [tb, pa], [tb, pb], [ta, pb]].map(([t, a]) => dir(t, a));
          const flat = cds.map((d) => { const den = V.dot(fq0.n, d); return den < 0 ? V.madd(S, d, k0 / den) : null; });
          if (flat.some((q) => !q)) continue;
          const du = upper ? ((j === 6 || j === 8 || j === 9) && p.centralDefocus !== null ? p.centralDefocus : p.upperDefocus) : 0;
          const vg = du > 0 ? [-du, -du] : null;
          const cq = vg ? Geo.facetQuadric2(P, S, Z, vg, [0, -1, 0]) : Geo.facetQuadric(P, S, Z, Infinity);
          const pts = cds.map((d, i) => {
            const roots = Geo.quadricRay(cq.A, cq.b, P, S, d).filter((t) => t > 0);
            if (!roots.length) return null;
            const want = V.dist(S, flat[i]), t = roots.reduce((m, x) => Math.abs(x - want) < Math.abs(m - want) ? x : m, Infinity);
            return V.madd(S, d, t);
          });
          if (pts.some((q) => !q) || !inside(P) || pts.some((q) => !inside(q))) continue;
          const candidate = { type: 'facet', id: 'F' + k + '_' + j, group: 'A', P, S0: S.slice(), Z,
            flat: false, clip: { kind: 'poly', pts3: pts },
            optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false } };
          if (vg) { candidate.vg = vg; candidate.ax = [0, -1, 0]; } else candidate.di = Infinity;
          const CG = Geo.compile([candidate]);
          let envOk = true;
          for (const poly of Geo.outline(CG, 0)) for (const q of poly) if (!Geo.envInside(E, q, -0.001)) envOk = false;
          if (envOk) built = candidate;
        }
        if (!built) dropped++; else surfaces.push(built);
      }
    }
    return { surfaces, dropped, f, tMax };
  }

  function params(o) {
    return Object.assign({ fRatio: 0.5, topV: -1.3, midV: -1.8, drop: 0, upper: false,
      upperShift: 0, upperCentral: true, signFlux: 1, centralFlux: 1, leftCentralFlux: 1, leftUpperShift: 0, hotLeftDrop: 0, hot7Drop: 0, hot8Drop: 0, hot6Shift: 0, hot6Flux: 1, hotAll: false, hotWide: false, roadVShift: 0, leftRoadVShift: 0, leftWideVShift: 0, leftWideHShift: 0, wideSpread: 0, wideMap: false, wideFlux: 1, lowRescue: false, suppFlux: 0, upperDefocus: 0, centralDefocus: null, hotV: null, hotK: 2, hotV2: null, hotK2: null, hScale: 1, hOffset: 0, othersV: null, centralFillV: null }, o || {});
  }

  function metric(tr, input) {
    const rows = tr && tr.spec && tr.spec.rows || [];
    let reg = 0, sup = 0, soft = 0;
    for (const r of rows) {
      const isSup = /bench/i.test(r.name || ''), b = Math.abs(r.bound || 1), x = r.value;
      let hard = false, target = 1;
      if (r.kind === 'gradient') { hard = !(x >= 0.13); target = 0.17; soft += 2 * Math.max(0, (target - x) / 0.13) ** 2; }
      else if (r.kind === 'linearity') { hard = !(x <= 0.2); target = 0.15; }
      else if (r.isMin) {
        hard = !(x >= r.bound); target = r.bound >= 1000 ? 1.12 : 1.2;
        soft += (b < 1000 ? 0.35 : 1) * Math.max(0, target - x / b) ** 2;
      } else {
        hard = !(x <= r.bound); target = 1.0;
        soft += (b < 1000 ? 0.35 : 1) * Math.max(0, x / b - target) ** 2;
      }
      if (!Number.isFinite(x)) hard = true;
      if (hard) { if (isSup) sup++; else reg++; }
    }
    const lm = tr.spec && Number.isFinite(tr.spec.lmWindow) ? tr.spec.lmWindow / input.source.power : 0;
    const reach = tr.road ? 0.5 * (tr.road.right + tr.road.left) : 0;
    return { reg, sup, soft, lm, reach, key: reg * 1e8 + sup * 1e6 + soft * 1000 - Math.min(1, lm) * 10 - Math.min(100, reach) * 0.01 };
  }

  function solve(input, settings, tools) {
    const list = [
      {},
      { drop: 1.5 },
      { upper: true, drop: 1.5 },
      { upper: true, drop: 2, topV: -1.8, hotV: -1 },
      { upper: true, drop: 2, topV: -2.3, hotV: -1 },
      { upper: true, drop: 2, topV: -2.8, hotV: -1 },
      { upper: true, drop: 2, topV: -1.8, hotV: -0.6 },
      { upper: true, drop: 3, topV: -1.8, hotV: -0.6 },
      { upper: true, drop: 2, topV: -1.8, hotV: -0.8, upperDefocus: 0.001 },
      { upper: true, drop: 2, topV: -1.8, hotV: -0.8, upperDefocus: 0.003 },
      { upper: true, drop: 2, topV: -1.8, hotV: -0.8, fRatio: 0.65 },
      { upper: true, drop: 2, topV: -1.8, hotV: -0.8, fRatio: 0.8 },
      { upper: true, drop: 2, topV: -1.8, hotV: -0.8, hotK: 1 },
      { upper: true, drop: 2, topV: -1.8, hotV: -0.8, hotK: 3 },
      { upper: true, drop: 2, topV: -2, hotV: -0.8, upperDefocus: 0.001, upperShift: 0.5 },
      { drop: 2, topV: -2, hotV: -0.8 },
      { upper: true, drop: 2, hotV: -0.8, upperDefocus: 0.001, othersV: -3 },
      { upper: true, drop: 2, hotV: -0.8, upperDefocus: 0.001, othersV: -4 },
      { upper: true, drop: 2, hotV: -0.8, upperDefocus: 0.001, othersV: -5 },
      { upper: true, drop: 2, hotV: -0.8, upperDefocus: 0.001, othersV: -4, hotK: 3 },
      { upper: true, drop: 2, topV: -1.8, hotV: -0.8, upperDefocus: 0.001, centralDefocus: 0.003 },
      { upper: true, drop: 2, topV: -1.8, hotV: -0.8, upperDefocus: 0.001, centralDefocus: 0.006 },
      { upper: true, drop: 2, topV: -1.8, hotV: -0.8, upperDefocus: 0.001, centralDefocus: 0.012 },
      { upper: true, drop: 2, topV: -1.8, hotV: -0.8, upperDefocus: 0, centralDefocus: 0.006 },
      { fRatio: 0.5, upper: true, drop: 2, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.6, centralFlux: 0.55, leftCentralFlux: 0.3 },
      { fRatio: 0.5, upper: true, drop: 2, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.6, centralFlux: 0.55, leftCentralFlux: 0.3, hot6Shift: 0.4, hot6Flux: 0.75 },
      { fRatio: 0.5, upper: true, drop: 2, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.6, centralFlux: 0.55, leftCentralFlux: 0.3, hot6Shift: 0.2, hot6Flux: 0.8 },
      { fRatio: 0.8, upper: true, drop: 2, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.4, centralFlux: 0.55, leftCentralFlux: 0.2, leftRoadVShift: -0.3 },
      { fRatio: 0.8, upper: true, drop: 2, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.4, centralFlux: 0.55, leftCentralFlux: 0.2 },
      { fRatio: 0.8, upper: true, drop: 2, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.4, centralFlux: 0.55, leftCentralFlux: 0.2, leftRoadVShift: -0.3, hot6Shift: 0.2, hot6Flux: 0.8 },
      { fRatio: 0.65, upper: true, drop: 2, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.5, centralFlux: 0.55, leftCentralFlux: 0.25, leftRoadVShift: -0.15 },
      { fRatio: 0.65, upper: true, drop: 2, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.5, centralFlux: 0.65, leftCentralFlux: 0.25, roadVShift: -0.2 },
      { fRatio: 0.8, upper: true, drop: 2.6, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.4, centralFlux: 0.6, leftCentralFlux: 0.2, leftWideVShift: 0.4 },
      { fRatio: 0.8, upper: true, drop: 2.6, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.4, centralFlux: 0.6, leftCentralFlux: 0.2, leftWideVShift: 0.7 },
      { fRatio: 0.8, upper: true, drop: 2.6, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.4, centralFlux: 0.6, leftCentralFlux: 0.2, leftWideHShift: -0.5 },
      { fRatio: 0.5, upper: true, drop: 2, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.6, centralFlux: 0.55, leftCentralFlux: 0.35, upperShift: 0.3 },
      { fRatio: 0.5, upper: true, drop: 2, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.6, centralFlux: 0.55, leftCentralFlux: 0.4, upperShift: 0.3 },
      { fRatio: 0.8, upper: true, drop: 2.6, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.4, centralFlux: 0.55, leftCentralFlux: 0.2 },
      { fRatio: 0.5, upper: true, drop: 2, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.6, centralFlux: 0.55, leftCentralFlux: 0.3, upperShift: 0.3 },
      { fRatio: 0.5, upper: true, drop: 2, hotV: -1.55, hotK: 4, hotV2: -2.0, hotK2: 3, othersV: -3, signFlux: 0.55, centralFlux: 0.55, leftCentralFlux: 0.3, hotWide: true },
      { fRatio: 0.65, upper: true, drop: 2, hotV: -1.55, hotK: 4, hotV2: -2.0, hotK2: 3, othersV: -3, signFlux: 0.5, centralFlux: 0.55, leftCentralFlux: 0.25, hotWide: true },
      { fRatio: 0.8, upper: true, drop: 2.6, hotV: -1.55, hotK: 4, hotV2: -2.0, hotK2: 3, othersV: -3, signFlux: 0.4, centralFlux: 0.55, leftCentralFlux: 0.2, hotWide: true },
      { fRatio: 0.8, upper: true, drop: 2.6, hotV: -1.55, hotK: 4, hotV2: -2.0, hotK2: 3, othersV: -3, signFlux: 0.4, centralFlux: 0.55, leftCentralFlux: 0.2, hotWide: true, leftWideVShift: 0.4 },
      { fRatio: 0.5, upper: true, drop: 1.4, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.6, centralFlux: 0.55, leftCentralFlux: 0.4, upperShift: 0.3 },
      { fRatio: 0.8, upper: true, drop: 2.6, hotV: -1.3, hotK: 4, hotV2: -1.8, hotK2: 3, othersV: -3, signFlux: 0.4, centralFlux: 0.55, leftCentralFlux: 0.2, suppFlux: 0.4 },
    ].map(params);
    const cache = new Map(), results = [];
    const run = (p, rays) => {
      const key = JSON.stringify(p) + '/' + rays;
      if (cache.has(key)) return cache.get(key);
      const d = design(input, settings, p);
      if (!d.surfaces.length) return null;
      const tr = tools.trace(d.surfaces, { rays, seed: input.seed, spec: true, road: true, quality: true });
      const r = { p, d, tr, m: metric(tr, input) }; cache.set(key, r); return r;
    };
    for (const p of list) { const r = run(p, 260000); if (r) results.push(r); }
    results.sort((a, b) => a.m.key - b.m.key);
    const best = results[0];
    if (best) {
      const b = best.p, refinements = [
        { topV: b.topV - 0.35 }, { topV: b.topV + 0.35 },
        { drop: Math.max(0, b.drop - 0.6) }, { drop: b.drop + 0.6 },
        { hotV: (b.hotV === null ? -1 : b.hotV) - 0.25 }, { hotV: (b.hotV === null ? -1 : b.hotV) + 0.25 },
        { upperShift: b.upperShift - 0.3 }, { upperShift: b.upperShift + 0.3 },
        { leftCentralFlux: Math.min(0.6, b.leftCentralFlux + 0.1) },
        { leftCentralFlux: Math.max(0.15, b.leftCentralFlux - 0.05) },
      ];
      for (const q of refinements) { const r = run(params(Object.assign({}, b, q)), 260000); if (r) results.push(r); }
      results.sort((a, b2) => a.m.key - b2.m.key);
      const finalists = [];
      for (const r of results) {
        if (finalists.some((q) => JSON.stringify(q.p) === JSON.stringify(r.p))) continue;
        finalists.push(r); if (finalists.length === 8) break;
      }
      const finals = finalists.map((r) => run(r.p, 2000000)).filter(Boolean);
      for (const r of results) if (r.p.suppFlux > 0 && !finalists.some((q) => JSON.stringify(q.p) === JSON.stringify(r.p))) {
        const q = run(r.p, 2000000); if (q) finals.push(q);
      }
      finals.sort((a, b2) => (a.m.reg - b2.m.reg) || (a.m.supp - b2.m.supp) || ((b2.p.suppFlux > 0) - (a.p.suppFlux > 0)) || (a.m.key - b2.m.key));
      const win = finals[0] || results[0];
      tools.progress(1);
      return { surfaces: win.d.surfaces, notes: [
        'faceted halogen: ' + win.d.surfaces.length + ' facets, f=' + win.d.f.toFixed(2) + ' mm, rim angle=' + (win.d.tMax / D2R).toFixed(0) + ' deg',
        'traced selection: reg violations=' + win.m.reg + ', supplemental=' + win.m.sup + ', soft=' + win.m.soft.toFixed(3),
        'parameters ' + JSON.stringify(win.p),
      ] };
    }
    tools.progress(1);
    return { surfaces: [], notes: ['no reflector cell fits this envelope'] };
  }

  RF.HalogenDebug = { design, params, metric };

  RF.Solvers.register({
    id: 'halogen-lb-v1', name: 'Halogen low beam', version: '1.0', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve,
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
