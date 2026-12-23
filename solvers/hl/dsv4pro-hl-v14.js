/* Flux headlamp bench: dsv4pro-hl-v14's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-hl-v14--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
'use strict';
// Halogen low-beam solver v7 — explicit facet->beam map, hotspot-centred drop, sign lamps.
// Equal-flux facet positions from RF.ModeA.plan(); each facet is aimed by an explicit map:
//   h assigned by azimuth rank from a centre-peaked density (side facets land at the centre),
//   drop assigned by |q| rank from a hotspot-peaked density (side facets -> cut-off band).
// Every non-sign facet is edge-anchored so its hard top edge lands on the cut-off line.
(function () {
  const RF = (typeof globalThis !== 'undefined' ? globalThis : this).RF;
  const { V, Geo, Solver, Engine, FarField } = RF;
  const D2R = Math.PI / 180;
  const K = 2.0;
  const Hspan = 25;

  function cutV(h) {
    const hL = -1.0, hR = 1.0, vL = -0.55, vR = 0.25;
    if (h <= hL) return vL;
    if (h >= hR) return vR;
    const t = (h - hL) / (hR - hL);
    return vL + (vR - vL) * (0.5 - 0.5 * Math.cos(Math.PI * t));
  }
  function sample1D(dens, lo, hi, N, st) {
    const pts = [];
    let total = 0;
    for (let x = lo; x <= hi; x += st) { const w = dens(x + st / 2); if (w > 0) { pts.push([x + st / 2, w]); total += w; } }
    const out = [];
    let acc = 0, pi = 0;
    for (let i = 0; i < N; i++) {
      const target = (i + 0.5) / N * total;
      while (pi < pts.length - 1 && acc + pts[pi][1] < target) { acc += pts[pi][1]; pi++; }
      out.push(pts[pi][0]);
    }
    out.sort((a, b) => a - b);
    return out;
  }
  function hDens(h) { return Math.exp(-((h - 1) ** 2) / (2 * 7 * 7)) + 0.4 * Math.exp(-(h * h) / (2 * 30 * 30)); }
  function dDens(d) { return Math.exp(-((d - 1.4) ** 2) / (2 * 1.1 * 1.1)) + 0.25 * Math.exp(-((d - 4.5) ** 2) / (2 * 1.4 * 1.4)); }

  function aimUV(h, v, dist) {
    const d = FarField.dirOf(h, v, 'A');
    return [-dist * d[1] / d[0], dist * d[2] / d[0]];
  }
  function halfV(plan, item, u, w) {
    const { src, S, T, F } = plan;
    const cornerDirs = [[item.ta, item.pa], [item.tb, item.pa], [item.tb, item.pb], [item.ta, item.pb]].map(([t, p]) => Solver.dirOf(F, t, p));
    const P = V.madd(S, item.dir, item.rc);
    const Z = Engine.targetUVtoWorld(T, u, w);
    const fq = Geo.facetQuadric(P, S, Z, null);
    const k = V.dot(fq.n, V.sub(P, S));
    const flat3 = cornerDirs.map((d) => { const den = V.dot(fq.n, d); return den < 0 ? V.madd(S, d, k / den) : null; });
    if (flat3.some((p) => !p)) return NaN;
    const { ex, ey } = Solver.facetFrame(fq, null);
    const apCov = Solver.apertureCov({ kind: 'poly', pts3: flat3 }, P, ex, ey);
    const di = V.dist(P, Z);
    const tile = Solver.tileModel(T, src, { P, S0: S, Z, di, apCov });
    if (!tile || !tile.ok) return NaN;
    return Math.sqrt(Math.max(0, tile.cov[2]));
  }

  function buildSolve(input) {
    const S = input.source.pos.slice();
    const dist = input.target.distance;
    const res = input.target.res;
    const paint = new Array(res * res).fill(1);
    const scene = { source: input.source, target: input.target, envelope: input.envelope,
      modeA: { paint, budget: input.limits.maxFacets, facetType: 'curved', reflectivity: input.limits.reflectivity, minDistance: 0 } };
    const plan = RF.ModeA.plan(scene);
    // fallback: if the real envelope is too shallow for the backward-bowl
    // reflector (e.g. ellipsoid with source near the back), recentre the
    // envelope on the source so the search has room to place a vertex.
    let planUsed = plan;
    if (!planUsed.items || !planUsed.items.length) {
      // The backward-bowl reflector needs room behind the source for its vertex.
      // If the real envelope is too shallow there (e.g. an ovoid with the bulb near
      // the back), plan inside a sub-envelope that is recentred on the source and
      // shrunk so the smallest curve radius fits the available back depth.
      const env = input.envelope;
      const back = Geo.envInterval(env, S, [-1, 0, 0]);
      const backDepth = back ? Math.max(0, back[1]) : 0;
      const h0 = Math.max(8, backDepth * 0.9);
      let h1 = Math.min(env.half[1] * 0.55, 90), h2 = Math.min(env.half[2] * 0.55, 45);
      let rEnv = Math.sqrt(h0 * h0 + h1 * h1 + h2 * h2);
      if (rEnv > 110) { const s = 110 / rEnv; h1 *= s; h2 *= s; }
      const recentre = { shape: env.shape, center: S.slice(), half: [h0, h1, h2], axis: env.axis, keepOut: env.keepOut || 0 };
      const scene2 = { source: input.source, target: input.target, envelope: recentre,
        modeA: { paint, budget: input.limits.maxFacets, facetType: 'curved', reflectivity: input.limits.reflectivity, minDistance: 0 } };
      planUsed = RF.ModeA.plan(scene2);
    }
    if (!planUsed.items || !planUsed.items.length) return { surfaces: [], notes: [planUsed.report && planUsed.report.error || 'no facets'] };
    const N = planUsed.items.length;
    for (const it of planUsed.items) it.rc *= 0.98;

    const items = planUsed.items;
    let qMax = 0;
    for (const it of items) qMax = Math.max(qMax, Math.abs(it.pq[1]));

    // horizontal: assign h by azimuth rank (side facets -> centre)
    const orderH = items.map((it, i) => i).sort((a, b) => Math.atan2(items[a].pq[1], items[a].pq[0]) - Math.atan2(items[b].pq[1], items[b].pq[0]));
    const hVals = sample1D(hDens, -Hspan, Hspan, N, 0.2);
    const hOf = new Array(N);
    for (let r = 0; r < N; r++) hOf[orderH[r]] = hVals[r];

    // vertical: assign drop by |q| rank (side facets -> cut-off band)
    const orderQ = items.map((it, i) => i).sort((a, b) => Math.abs(items[a].pq[1]) - Math.abs(items[b].pq[1]));
    const dVals = sample1D(dDens, 0.4, 5.5, N, 0.1);
    const dOf = new Array(N);
    for (let r = 0; r < N; r++) dOf[orderQ[r]] = dVals[r];

    const zones = new Array(N), intent = new Array(N);
    const sigmaSharp = 0.02 * D2R * dist;
    for (let i = 0; i < N; i++) {
      const it = items[i];
      const h = hOf[i], d0 = dOf[i];
      const v0 = cutV(h) - d0;
      const [u0, w0] = aimUV(h, v0, dist);
      const hv = halfV(planUsed, it, u0, w0);
      const hvDeg = Number.isFinite(hv) ? hv / dist / D2R : 0;
      const v = cutV(h) - Math.max(d0, K * hvDeg);
      zones[i] = { aim: aimUV(h, v, dist), sigma: sigmaSharp, empty: false, cells: [] };
      intent[i] = { facet: null, cells: [] };
    }

    // reserve a few facets as dim upper marker lamps (kept OUT of the anchoring)
    const signs = [[-8, 4], [8, 3], [-4, 2], [2, 1.5], [3, 1.5]];
    const sigmaSign = 2.5 * D2R * dist;
    for (const [sh, sv] of signs) {
      let best = -1, bd = Infinity;
      for (let i = 0; i < N; i++) {
        const d = Math.abs(hOf[i] - sh);
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0) zones[best] = { aim: aimUV(sh, sv, dist), sigma: sigmaSign, empty: false, cells: [] };
    }
    // reserve a few facets for the far horizontal edges (4D 20L/R)
    const edges = [[-20, -4], [20, -4], [-19, -4], [19, -4]];
    const sigmaEdge = 3.0 * D2R * dist;
    for (const [eh, ev] of edges) {
      let best = -1, bd = Infinity;
      for (let i = 0; i < N; i++) {
        const d = Math.abs(hOf[i] - eh);
        if (d < bd && zones[i].sigma === sigmaSharp) { bd = d; best = i; }
      }
      if (best >= 0) zones[best] = { aim: aimUV(eh, ev, dist), sigma: sigmaEdge, empty: false, cells: [] };
    }

    planUsed.zones = zones;
    planUsed.intent = intent;
    const built = RF.ModeA.build(planUsed);

    const env = input.envelope;
    const keep = env.keepOut || 0;
    const marg = -1e-3;
    let G = null;
    try { G = Geo.compile(built.surfaces); } catch (e) { return { surfaces: [], notes: ['compile failed: ' + e.message] }; }
    const ok = [];
    for (let k = 0; k < G.n; k++) {
      let bad = false;
      for (const poly of Geo.outline(G, k)) for (const p of poly) {
        if (!Geo.envInside(env, p, marg)) { bad = true; break; }
        if (V.dist(p, S) < keep * (1 + marg)) { bad = true; break; }
      }
      if (!bad) ok.push(built.surfaces[k]);
    }
    const notes = (built.report.warnings || []).slice();
    if (ok.length < built.surfaces.length) notes.push('dropped ' + (built.surfaces.length - ok.length) + ' facet(s) outside the envelope');
    return { surfaces: ok, intent: built.intent, notes };
  }

  RF.Solvers.register({
    id: 'hl-v7', name: 'Halogen low-beam v7', version: '0.7', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    ],
    solve(input, settings, tools) {
      return buildSolve(input);
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
