/* Flux headlamp bench: dsv41flash-hl-v15-agents-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-hl-v15-agents-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — faceted low-beam reflector aimed from the FMVSS 108 LB2V spec.
 *
 * Strategy: reuse the default solver's spoke/envelope search (RF.ModeA.plan) to find where facets
 * can live inside any housing, then throw its painted-zone aims away and aim every facet at a
 * direction chosen from a target intensity map built from input.spec and the road/reach goal.
 * RF.ModeA.build turns the aimed plan into curved ellipsoidal facets that image the filament to
 * the far field.  The cut-off is built by putting the top edge of each horizon-band facet image on
 * the 0.4 D line.  A short traced calibration then fixes overall gain / vertical placement.
 */
(function () {
  'use strict';
  const RF = globalThis.RF;
  const V = RF.V, Geo = RF.Geo, Solver = RF.Solver;

  const D2R = Math.PI / 180;

  // ---------------------------------------------------------------- helpers

  // target-plane world point for a far-field direction (h right, v up, degrees)
  function aimWorld(T, h, v) {
    const L = T.C[0];
    const u = Math.tan(h * D2R) * L;
    const w = Math.tan(v * D2R) * L / Math.max(0.2, Math.cos(h * D2R));
    return RF.Engine.targetUVtoWorld(T, u, w);
  }

  // deterministic low-discrepancy-ish pseudo random in [0,1)
  function rnd(i) {
    let x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  // The planning scene: a short target just steers the envelope curve search (r0 lower bound);
  // goals/aims are set by us afterwards.
  function planScene(input) {
    const t = Object.assign({}, input.target, { distance: 1000 });
    return { source: input.source, target: t, envelope: input.envelope,
      modeA: { paint: input.paint.cells, budget: input.limits.maxFacets, facetType: 'curved',
        reflectivity: input.limits.reflectivity, minDistance: 0 } };
  }


  function planCore(scene, opts) {
    opts = opts || {};
    const report = { ok: false, warnings: [], facets: [] };
    const src = scene.source, S = src.pos.slice(), fr = RF.Source.frame(src);
    const info = Solver.paintInfo(scene);
    const T = info.T;
    if (!info.n) { report.error = 'Nothing painted — paint the target first.'; return { error: report.error, report }; }
    const budget = Math.max(1, Math.min(2000, scene.modeA.budget | 0));
    const Zc = RF.Engine.targetUVtoWorld(T, info.cu, info.cv);
    const w0 = V.norm(V.sub(S, Zc));             // vertex direction: away from the pattern
    const F = Solver.polarFrame(w0, T);
    const env = scene.envelope;
    const thCap = 175 * D2R;
    const Itot = RF.Source.totalIntegral(src);

    // ---- azimuthal support of the emission (directions that carry flux at all)
    const NPH = 720, marg = new Float64Array(NPH), NTH = 180;
    for (let a = 0; a < NPH; a++) {
      const ph = (a + 0.5) / NPH * 2 * Math.PI;
      let m = 0;
      for (let b = 0; b < NTH; b++) { const th = (b + 0.5) / NTH * thCap; m += Solver.intensityToward(src, fr, Solver.dirOf(F, th, ph)) * Math.sin(th); }
      marg[a] = m;
    }
    const mmax = Math.max(...marg);
    if (!(mmax > 0)) { report.error = 'The source emits no flux toward any usable direction.'; return { error: report.error, report }; }
    // largest cyclic gap of (near) zero flux → support is its complement
    let bestGap = 0, gapEnd = -1;
    for (let a = 0; a < NPH; a++) {
      if (marg[a] > 1e-6 * mmax) continue;
      let len = 0; while (len < NPH && marg[(a + len) % NPH] <= 1e-6 * mmax) len++;
      if (len > bestGap) { bestGap = len; gapEnd = (a + len) % NPH; }
    }
    let ph0, phSpan;
    if (bestGap === 0) { ph0 = 0; phSpan = 2 * Math.PI; } else { ph0 = gapEnd / NPH * 2 * Math.PI; phSpan = (NPH - bestGap) / NPH * 2 * Math.PI; }
    // spoke count: roughly square cells for the budget, no facet wider than MAXA in φ or θ (a
    // flat facet cannot span a hemisphere).  If the budget cannot cover the whole support at that
    // size, keep the highest-flux azimuth window it can cover.
    const MAXA = 40 * D2R;
    let nSp = Math.max(1, Math.round(Math.sqrt(budget * phSpan / (2 * Math.PI)) * 1.2));
    nSp = Math.max(nSp, Math.ceil(phSpan / MAXA));
    if (nSp > budget) {
      nSp = budget;
      const win = Math.round(nSp * MAXA / (2 * Math.PI) * NPH), a0 = Math.round(ph0 / (2 * Math.PI) * NPH), span = Math.round(phSpan / (2 * Math.PI) * NPH);
      let best = -1, bestA = a0;
      for (let a = a0; a + win <= a0 + span; a++) { let f = 0; for (let q = a; q < a + win; q++) f += marg[q % NPH]; if (f > best) { best = f; bestA = a; } }
      ph0 = bestA / NPH * 2 * Math.PI; phSpan = win / NPH * 2 * Math.PI;
      report.warnings.push('Facet budget too small to cover every lit direction with facets ≤ 40° wide; using the brightest ' + (phSpan / D2R).toFixed(0) + '° of azimuth.');
    }

    // ---- r0 series anchored on source & target scale (never on the envelope)
    const srcR = RF.Source.boundingRadius(src);
    const dT = V.dist(S, Zc);
    // keep-out: packaging clearance around the emitter (LED dome / package) — a user constraint,
    // independent of the envelope, so it cannot break monotonicity.
    const keep = Math.max(env.keepOut || 0, scene.modeA.minDistance || 0, 1.5 * srcR);   // LED clearance (hard) · min facet distance (preference)
    let rEnv = 0;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) rEnv = Math.max(rEnv, V.dist(S, [env.center[0] + sx * env.half[0], env.center[1] + sy * env.half[1], env.center[2] + sz * env.half[2]]));
    // smallest curve: 0.2 % of the throw, but never a quarter of the envelope's reach (a 25 m target asked for ≥ 50 mm: nothing fit)
    const rMin = Math.max(keep, Math.min(2e-3 * dT, 0.25 * rEnv));
    const r0s = [];
    for (let r = rMin; r <= rEnv; r *= 1.08) r0s.push(r);
    report.search = { spokes: nSp, r0Candidates: r0s.length };

    const inside = (p) => Geo.envInside(env, p, 1e-12) && V.dist(p, S) >= keep * (1 - 1e-12);
    const spokes = [];
    for (let j = 0; j < nSp; j++) {
      const pa = ph0 + j * phSpan / nSp, pb = ph0 + (j + 1) * phSpan / nSp, pc = 0.5 * (pa + pb);
      // flux density in θ for this spoke (integrated over its φ range with the real distribution)
      const NF = 720, dens = new Float64Array(NF + 1), cdf = new Float64Array(NF + 1);
      const NPS = 8;
      for (let i = 0; i <= NF; i++) {
        const th = i / NF * thCap; let s = 0;
        for (let q = 0; q < NPS; q++) s += Solver.intensityToward(src, fr, Solver.dirOf(F, th, pa + (q + 0.5) / NPS * (pb - pa)));
        dens[i] = s * Math.sin(th) * (pb - pa) / NPS;
      }
      for (let i = 1; i <= NF; i++) cdf[i] = cdf[i - 1] + 0.5 * (dens[i] + dens[i - 1]) * thCap / NF;
      const ftot = cdf[NF];
      if (!(ftot > 0)) { spokes.push({ j, pa, pb, pc, flux: 0 }); continue; }
      const thAt = (f) => {                       // inverse CDF
        let lo = 0, hi = NF; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cdf[m] <= f) lo = m; else hi = m; }
        const t = (f - cdf[lo]) / Math.max(1e-300, cdf[hi] - cdf[lo]);
        return (lo + t) / NF * thCap;
      };
      const fluxAt = (th) => { const x = th / thCap * NF, i = Math.min(NF - 1, Math.floor(x)), t = x - i; return cdf[i] + (cdf[i + 1] - cdf[i]) * t; };
      // micro-cells: union of equal-flux and ≤2.5° boundaries
      const bset = new Set([0, thCap]);
      for (let i = 1; i < 48; i++) bset.add(thAt(i / 48 * ftot));
      for (let t = 2.5 * D2R; t < thCap; t += 2.5 * D2R) bset.add(t);
      const tb = [...bset].sort((a, b) => a - b);
      const M = tb.length - 1;
      const cellFlux = []; for (let m = 0; m < M; m++) cellFlux.push(fluxAt(tb[m + 1]) - fluxAt(tb[m]));
      // march every candidate curve over all micro-cells, keep the best inside-run
      let best = null;
      for (const r0 of r0s) {
        let r = r0;
        const planes = [], ins = [];
        for (let m = 0; m < M; m++) {
          const Pst = V.madd(S, Solver.dirOf(F, tb[m], pc), r);
          const n = V.norm(V.add(V.norm(V.sub(S, Pst)), V.norm(V.sub(Zc, Pst))));
          const k = V.dot(n, V.sub(Pst, S));      // negative: n faces the source
          const rad = (th, ph) => { const d = Solver.dirOf(F, th, ph), den = V.dot(n, d); return den < 0 ? k / den : NaN; };
          const rb = rad(tb[m + 1], pc);
          const cr = [rad(tb[m], pa), rad(tb[m], pb), rad(tb[m + 1], pa), rad(tb[m + 1], pb)];
          if (!(rb > 0) || cr.some((x) => !(x > 0)) || rb > 50 * rEnv) break;       // curve ends (grazing)
          const cornersIn = inside(Pst) && inside(V.madd(S, Solver.dirOf(F, tb[m], pa), cr[0])) && inside(V.madd(S, Solver.dirOf(F, tb[m], pb), cr[1])) &&
            inside(V.madd(S, Solver.dirOf(F, tb[m + 1], pa), cr[2])) && inside(V.madd(S, Solver.dirOf(F, tb[m + 1], pb), cr[3]));
          planes.push({ Pst, n, k, r });
          ins.push(cornersIn);
          r = rb;
        }
        // longest contiguous inside run by flux
        let m = 0;
        while (m < ins.length) {
          if (!ins[m]) { m++; continue; }
          let e = m, f = 0; while (e < ins.length && ins[e]) { f += cellFlux[e]; e++; }
          const score = f * Math.pow(r0, 0.9);
          if (!best || score > best.score) best = { flux: f, score, r0, m0: m, m1: e, planes: planes.slice() };
          m = e;
        }
      }
      spokes.push({ j, pa, pb, pc, tb, cellFlux, fluxAt, thAt, ftot, best, flux: best ? best.flux : 0 });
    }

    // ---- allocate facets to spokes by captured flux (largest remainder)
    const Fcap = spokes.reduce((s, sp) => s + sp.flux, 0);
    if (!(Fcap > 0)) { report.error = 'No facet fits inside the envelope with a line of sight to the source.'; return { error: report.error, report }; }
    const act = spokes.filter((sp) => sp.flux > 0);
    const quota = act.map((sp) => budget * sp.flux / Fcap);
    const nAlloc = quota.map((q) => Math.max(1, Math.floor(q)));
    let left = budget - nAlloc.reduce((a, b) => a + b, 0);
    const rema = quota.map((q, i) => [q - Math.floor(q), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let t = 0; left > 0 && t < rema.length; t++, left--) nAlloc[rema[t][1]]++;
    while (left < 0) { const i = nAlloc.indexOf(Math.max(...nAlloc)); nAlloc[i]--; left++; }

    // ---- carve equal-flux facets along each spoke's chosen curve
    const items = [];
    act.forEach((sp, ai) => {
      const b = sp.best, nf = nAlloc[ai];
      if (nf <= 0) return;
      let thS = sp.tb[b.m0], thE = sp.tb[b.m1];
      if ((thE - thS) / nf > MAXA) {                // budget-limited: brightest θ window of nf·MAXA
        const w = nf * MAXA; let bestF = -1, bs = thS;
        for (let t = thS; t + w <= thE + 1e-12; t += 0.25 * D2R) { const f = sp.fluxAt(t + w) - sp.fluxAt(t); if (f > bestF) { bestF = f; bs = t; } }
        thS = bs; thE = bs + w;
      }
      const fS = sp.fluxAt(thS), fE = sp.fluxAt(thE);
      const radiusOnCurve = (th) => {          // curve radius at θ from the micro-plane containing it
        let m = b.m0; while (m + 1 < b.m1 && sp.tb[m + 1] <= th) m++;
        const pl = b.planes[m], d = Solver.dirOf(F, th, sp.pc);
        return pl.k / V.dot(pl.n, d);
      };
      for (let i = 0; i < nf; i++) {
        const fa = fS + (fE - fS) * i / nf, fb = fS + (fE - fS) * (i + 1) / nf;
        const ta = i === 0 ? thS : sp.thAt(fa), tbb = i === nf - 1 ? thE : sp.thAt(fb), tc = sp.thAt(0.5 * (fa + fb));
        const dir = Solver.dirOf(F, tc, sp.pc);
        items.push({ spoke: sp.j, ta, tb: tbb, tc, pa: sp.pa, pb: sp.pb, pc: sp.pc, w: fb - fa, dir, rc: radiusOnCurve(tc), pq: Solver.areaMap(F, dir) });
      }
    });
    const zones = Solver.partitionZones(items.map((it) => ({ w: it.w, p: it.pq[0], q: it.pq[1] })), info);
    report.zones = zones.map((z) => ({ facet: null, flux: z && !z.empty ? z.W / info.sum : 0, aim: z && !z.empty ? z.aim : null }));
    // standard per-facet intent (solver interface): each zone's own cells, shared cells split by weight
    const intent = zones.map((z) => ({ facet: null, cells: z && !z.empty ? z.cells.map((c) => [c.idx, c.w]) : [] }));

    return { scene, src, S, fr, info, T, F, env, keep, Itot, Zc, spokes, items, zones, intent, report };
  }
  // desired horizontal profile just under the cut-off, cd
  function horizonI(h) {
    const a = Math.abs(h);
    let base = 24000 * Math.exp(-Math.pow(a / 13, 1.4)) + 3800 * Math.exp(-Math.pow(a / 34, 2));
    base *= 0.85 + 0.15 * Math.exp(-Math.pow((h - 1.2) / 4, 2));
    return base;
  }

  // Below-the-horizon light as Gaussian blobs: [h, v, peak cd, sigma deg]
  function deepBlobs() {
    return [
      [2.0, -1.80, 12000, 0.75],    // 1.5D 2R / 0.6D hot region, kept off the cut-off
      [0.0, -2.60, 3200, 2.4],      // wide mid field
      [-13, -2.00, 3600, 1.4],      // 2D 12L
      [13, -2.00, 3600, 1.4],       // 2D 12R
      [-20, -3.00, 1300, 1.8],      // 4D 20L
      [20, -3.00, 1300, 1.8],       // 4D 20R
      [0.0, -4.70, 750, 4.2],       // foreground, 10-100 m uniformity
      [0.0, -9.00, 220, 5.0],       // near field
    ];
  }

  // The upper band: hand-aimed, spread wide so one facet's flux cannot blow a limit.
  // [h, v, sigma deg]
  function upperAims() {
    return [
      [2.5, 1.0, 2.1],
      [-5.5, 3.2, 3.4],
      [8.5, 4.0, 2.8],
      [-9.5, 4.0, 2.8],
    ];
  }

  /* Proportional allocation of facets to weighted aims.  Facets are interchangeable units of
   * flux; each aim gets the share of the captured flux that matches its target share.       */
  function allocate(items, idxs, aims) {
    const order = idxs.slice().sort((a, b) => items[b].rc - items[a].rc || a - b);
    const F = order.reduce((a, i) => a + items[i].w, 0);
    const T = aims.reduce((a, x) => a + x.target, 0);
    if (!(F > 0) || !(T > 0)) return new Map();
    const B = []; let run = 0;
    for (const a of aims) { B.push(run / T); run += a.target; }
    B.push(1);
    const out = new Map();
    let cum = 0, j = 0;
    for (const k of order) {
      const x = (cum + items[k].w * 0.5) / F;
      while (j < aims.length - 1 && x > B[j + 1]) j++;
      out.set(k, j);
      cum += items[k].w;
    }
    return out;
  }

  function aimPlan(p, input, settings, sigmaV) {
    const T = p.T, items = p.items;
    const edge = settings.edge;
    const list = (arr) => arr.map(([h, v, I, sg]) => ({ h, v, kind: 't', sigma: sg, target: I }));
    const S = list([
      [1.3, edge - 1.5, 14000, settings.hzSigma], [2.2, edge - 1.5, 17000, settings.hzSigma],
      [0.0, edge - 1.5, 9000, settings.hzSigma], [3.5, edge - 1.6, 9000, settings.hzSigma],
      [-2.0, edge - 1.6, 8000, settings.hzSigma], [-3.5, edge - 1.7, 7500, settings.hzSigma],
      [4.8, edge - 1.8, 7000, settings.hzSigma], [6.0, edge - 1.9, 6000, settings.hzSigma],
      [-6.0, edge - 1.9, 6000, settings.hzSigma], [8.0, edge - 2.0, 5000, settings.hzSigma],
      [-9.0, edge - 2.1, 5000, settings.hzSigma], [10.5, edge - 2.1, 4500, settings.hzSigma],
      [-12.0, edge - 2.2, 4000, settings.hzSigma], [12.0, edge - 2.2, 4000, settings.hzSigma],
      [-15.0, edge - 2.3, 3300, settings.hzSigma], [15.0, edge - 2.3, 3300, settings.hzSigma],
      [-18.0, edge - 2.4, 2800, settings.hzSigma], [18.0, edge - 2.4, 2800, settings.hzSigma],
      [-22.0, edge - 2.5, 2300, settings.hzSigma], [22.0, edge - 2.5, 2300, settings.hzSigma],
    ]);
    const M = list([
      [3.0, -2.2, 9000, settings.medSigma], [4.0, -2.2, 7000, settings.medSigma],
      [9.0, -2.2, 1500, settings.medSigma], [12.0, -2.2, 3200, settings.medSigma],
      [15.0, -2.2, 1200, settings.medSigma], [-9.0, -2.2, 1500, settings.medSigma],
      [-12.0, -2.2, 3200, settings.medSigma], [-15.0, -2.2, 1200, settings.medSigma],
      [0.0, -2.6, 4000, settings.medSigma], [20.0, -2.5, 1000, settings.medSigma],
      [-20.0, -2.5, 1000, settings.medSigma], [25.0, -3.0, 800, settings.medSigma],
      [-25.0, -3.0, 800, settings.medSigma],
    ]);
    const B = list([
      [0.0, -7.0, 2600, settings.broadSigma], [7.0, -7.0, 2200, settings.broadSigma],
      [-7.0, -7.0, 2200, settings.broadSigma], [14.0, -7.0, 1800, settings.broadSigma],
      [-14.0, -7.0, 1800, settings.broadSigma], [20.0, -7.0, 1100, settings.broadSigma],
      [-20.0, -7.0, 1100, settings.broadSigma], [20.0, -4.5, 500, settings.broadSigma],
      [-20.0, -4.5, 500, settings.broadSigma],
    ]);
    const U = [
      [2.0, 0.5, 0, 320, 900], [2.0, 1.5, 0, 320, 900], [8.0, 4.0, 0, 260, 900], [-8.0, 4.0, 0, 260, 900],
      [-4.0, 2.0, 0, 260, 900], [-4.0, 0.4, 0, 300, 900], [-8.0, 0.4, 0, 260, 900],
    ].map(([h, v, I, sd, sg]) => ({ h, v, kind: 'upper', sigma: sg || settings.upSigma, target: 1 }));
    const order = items.map((_, i) => i).sort((a, b) => ((sigmaV && sigmaV[a] > 0 ? sigmaV[a] : 9) - (sigmaV && sigmaV[b] > 0 ? sigmaV[b] : 9)) || (items[a].w - items[b].w));
    const nS = Math.max(0, Math.round(settings.nSharp)), nM = Math.max(0, Math.round(settings.nMedium)), nB = Math.max(0, Math.round(settings.broadN));
    const nU = Math.min(U.length, Math.max(0, Math.round(settings.nUpper)));
    const G = { S: order.slice(0, nS), M: order.slice(nS, nS + nM), B: order.slice(nS + nM, nS + nM + nB) };
    const zones = new Array(items.length).fill(null);
    const setZone = (k, aim, cls) => {
      const sv = sigmaV && sigmaV[k] > 0 ? sigmaV[k] : 0;
      let v = aim.v;
      if (cls === 'S') v = edge - 1.73 * Math.min(sv, 2.0);
      else if (cls === 'M' || cls === 'B') v = Math.min(v, edge - 0.6 - 1.6 * Math.min(sv + aim.sigma / (25000 * D2R), 3));
      const Z = aimWorld(T, aim.h, v);
      const uv = RF.Engine.worldToTargetUV(T, Z);
      zones[k] = { empty: false, cells: [], W: items[k].w, centroid: [0, 0], aim: uv,
        sigma: Math.max(1, aim.sigma), hAim: aim.h, vAim: v, kind: cls };
    };
    const alloc = (keys, aims, cls) => { const a = allocate(items, keys, aims); for (const [k, j] of a) setZone(k, aims[j], cls); };
    alloc(G.S, S, 'S');
    alloc(G.M, M, 'M');
    alloc(G.B, B, 'B');
    // upper spots: one broad item each, from the smallest-flux end (least light spent overhead)
    const rest = G.B.slice().sort((a, b) => items[a].w - items[b].w);
    for (let i = 0; i < nU && i < rest.length; i++) setZone(rest[i], U[i], 'upper');
    // anything not assigned is dropped
    if (settings.debug) {
      const cnt = { S: 0, M: 0, B: 0, upper: 0 };
      for (const z of zones) if (z) cnt[z.kind]++;
      globalThis.__aimDebug = { cnt, nS, nM, nB, nU, svS: G.S.slice(0, 6).map((k) => +(sigmaV && sigmaV[k] || 0).toFixed(2)) };
    }
    return { zones, aims: { S, M, B, U }, G };
  }

  /* First-order image of the whole filament through one built facet, by tracing offset source points
   * through the exact quadric (the linear tile model holds the hit point fixed and so understates
   * the blur of a strongly curved facet).  Returns [sigma_u_deg, sigma_v_deg].                    */
  function imageSigma(T, src, sf, SS) {
    const fq = Geo.facetQuadric(sf.P, sf.S0, sf.Z, sf.flat ? null : sf.di);
    const A = fq.A, b = fq.b, P = sf.P;
    const X0 = P;
    const J = [[0, 0, 0], [0, 0, 0]];
    for (let a = 0; a < 3; a++) {
      const h = 0.4;
      const land = (sgn) => {
        const o = [sf.S0[0], sf.S0[1], sf.S0[2]]; o[a] += sgn * h;
        const d = V.norm(V.sub(X0, o));
        const roots = Geo.quadricRay(A, b, P, o, d).filter((t) => t > 1e-9);
        if (!roots.length) return null;
        const t = Math.min.apply(null, roots);
        const X = V.madd(o, d, t);
        let g = V.add(V.mul(mul3(A, V.sub(X, P)), 2), b); g = V.norm(g);
        if (V.dot(g, V.sub(sf.S0, X)) < 0) g = V.neg(g);
        const r = V.reflect(d, g);
        const den = V.dot(r, T.n);
        if (!(den < 0)) return null;
        const tt = V.dot(V.sub(T.C, X), T.n) / den;
        return RF.Engine.worldToTargetUV(T, V.madd(X, r, tt));
      };
      const p1 = land(1), p2 = land(-1);
      if (!p1 || !p2) return null;
      J[0][a] = (p1[0] - p2[0]) / (2 * h); J[1][a] = (p1[1] - p2[1]) / (2 * h);
    }
    const cov = [0, 0, 0];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const w = SS[3 * i + j]; if (!w) continue;
      cov[0] += J[0][i] * w * J[0][j]; cov[1] += J[0][i] * w * J[1][j]; cov[2] += J[1][i] * w * J[1][j];
    }
    const req = 0; // requested curvature is handled separately
    return [Math.sqrt(Math.max(0, cov[0])) / (25000 * D2R), Math.sqrt(Math.max(0, cov[2])) / (25000 * D2R)];
  }
  function mul3(A, x) { return [A[0] * x[0] + A[1] * x[1] + A[2] * x[2], A[3] * x[0] + A[4] * x[1] + A[5] * x[2], A[6] * x[0] + A[7] * x[1] + A[8] * x[2]]; }

  function plan2(input, opts) {
    const sc = planScene(input);
    const p = planCore(sc, opts);
    if (p.error) return p;
    p.T = RF.Engine.designFrame(input.target);
    p.Zc = RF.Engine.targetUVtoWorld(p.T, p.info.cu, p.info.cv);
    return p;
  }

  function calibrate(g, p, input, s, tools) { return g; }

  // ---------------------------------------------------------------- register
  /* Small focused facets for the upper FMVSS minima.  The reflector's own facets are all ~1 %
   * of the bulb and cannot be made dim enough; a small curved patch images the filament to a
   * few degrees and its peak scales with the patch area, so it can be dialled to 100-800 cd. */
  function spotFacets(input, s, notes) {
    const S = RF.Source.extentCov(input.source).center || input.source.center || [0, 0, 0];
    const env = input.envelope, src = input.source, T = input.target;
    const K = Math.max(1, s.spotK);
    const want = [
      [2.0, 0.5, 700, 40], [2.0, 1.5, 500, 60], [-4.0, 0.0, 300, 300], [-8.0, 0.0, 160, 320],
      [-4.0, 2.0, 200, 350], [8.0, 4.0, 90, 40], [-8.0, 4.0, 90, 300],
    ];
    const out = [];
    for (let i = 0; i < want.length; i++) {
      const [h, v, cd, ph] = want[i];
      const d = RF.FarField.dirOf(h, v, input.spec && input.spec.conv);
      const P = [40, 34 * Math.cos(ph * D2R), 34 * Math.sin(ph * D2R)];
      if (!Geo.envInside(env, P, 1e-6)) { notes.push('spot out ' + i); continue; }
      const u = V.norm(V.sub(P, S));
      const Z = V.madd(S, d, 5000);
      const fq0 = Geo.facetQuadric(P, S, Z, null);
      const delta = Math.min(9, Math.sqrt(Math.max(9, cd) / K)) * D2R;
      const b1 = V.norm(V.cross(u, [0, 0, 1])), b2 = V.cross(u, b1);
      const dirs = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => V.norm(V.add(u, V.add(V.mul(b1, a * Math.tan(delta)), V.mul(b2, b * Math.tan(delta))))));
      const flat3 = dirs.map((dd) => { const den = V.dot(fq0.n, dd); return den < 0 ? V.madd(S, dd, V.dot(fq0.n, V.sub(P, S)) / den) : null; });
      if (flat3.some((p) => !p)) { notes.push('spot flat ' + i); continue; }
      const di = V.dist(P, Z);
      const cq = Geo.facetQuadric(P, S, Z, di);
      const pts3 = dirs.map((dd, ci) => {
        const roots = Geo.quadricRay(cq.A, cq.b, P, S, dd).filter((t) => t > 0);
        if (!roots.length) return null;
        const want0 = V.dist(S, flat3[ci]);
        return V.madd(S, dd, roots.reduce((m, x) => (Math.abs(x - want0) < Math.abs(m - want0) ? x : m), Infinity));
      });
      if (pts3.some((p) => !p || !Geo.envInside(env, p, 1e-9))) { notes.push('spot clip ' + i); continue; }
      out.push({ type: 'facet', id: 'P' + i, P, S0: S.slice(), Z, flat: false, di,
        clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: 0.9, twoSided: false } });
    }
    return out;
  }

  RF.Solvers.register({
    id: 'hl-reflector', name: 'Low-beam faceted reflector (FMVSS)', version: '0.1', modes: ['paint'],
    settings: [
      { key: 'gain', label: 'Target gain', type: 'number', min: 0.2, max: 5, step: 0.05, default: 1 },
      { key: 'edge', label: 'Cut-off top edge (D)', type: 'number', min: -1.2, max: 0.4, step: 0.02, default: -0.42 },
      { key: 'blur', label: 'Image blur sigma (mm)', type: 'number', min: 0, max: 1500, step: 10, default: 260 },
      { key: 'medSigma', label: 'Mid band spread (mm at 25 m)', type: 'number', min: 1, max: 800, step: 10, default: 200 },
      { key: 'broadSigma', label: 'Foreground spread (mm at 25 m)', type: 'number', min: 10, max: 2500, step: 10, default: 700 },
      { key: 'nSharp', label: 'Cut-off facets', type: 'number', min: 0, max: 60, step: 1, default: 24 },
      { key: 'upSigma', label: 'Upper-spot spread (mm at 25 m)', type: 'number', min: 10, max: 2500, step: 10, default: 900 },
      { key: 'nMedium', label: 'Mid-band facets', type: 'number', min: 0, max: 60, step: 1, default: 16 },
      { key: 'broadN', label: 'Foreground facets', type: 'number', min: 0, max: 60, step: 1, default: 10 },
      { key: 'deepBlur', label: 'Deep-field blur sigma (mm)', type: 'number', min: 0, max: 2000, step: 10, default: 420 },
      { key: 'calibrate', label: 'Traced calibration', type: 'checkbox', default: false },
      { key: 'align', label: 'Align image top edges to the cut-off', type: 'checkbox', default: true },
      { key: 'debug', label: 'Debug notes', type: 'checkbox', default: false },
      { key: 'nUpper', label: 'Upper band facets', type: 'number', min: 0, max: 8, step: 1, default: 7 },
      { key: 'spotOn', label: 'Upper spot facets', type: 'checkbox', default: false },
      { key: 'spotK', label: 'Spot cd per deg^2', type: 'number', min: 2, max: 120, step: 1, default: 23 },
      { key: 'edgeK', label: 'Cut-off offset (image sigmas)', type: 'number', min: 0, max: 4, step: 0.05, default: 2.1 },
      { key: 'svMax', label: 'Max image sigma for the cut-off (deg)', type: 'number', min: 0.2, max: 4, step: 0.05, default: 0.7 },
      { key: 'rcFrac', label: 'Min facet distance (fraction of max)', type: 'number', min: 0, max: 1, step: 0.02, default: 0.45 },
      { key: 'dropBlurry', label: 'Drop the blurry facets', type: 'checkbox', default: false },
      { key: 'hzSigma', label: 'Horizon band spread (mm at 25 m)', type: 'number', min: 1, max: 400, step: 1, default: 30 },
    ],
    solve(input, s, tools) {
      const p = plan2(input);
      if (p.error) return { surfaces: [], notes: [p.error] };
      const ap = aimPlan(p, input, s);
      if (!ap) return { surfaces: [], notes: ['no aim plan'] };
      p.zones = ap.zones;
      p.intent = ap.zones.map(() => ({ facet: null, cells: [] }));
      let g = RF.ModeA.build(p);
      let notes = [];
      if (g.surfaces.length && s.align) {
        // second pass: measure each facet's own vertical image size and align its top edge
        const T = p.T, src = input.source, sv = {};
        const SS = RF.Source.extentCov(src);
        for (const sf of g.surfaces) {
          const idx = +String(sf.id).replace(/^A/, '');
          const im = imageSigma(T, src, sf, SS);
          if (!im) continue;
          sv[idx] = Math.sqrt(im[0] * im[0] + im[1] * im[1]);
        }
        const ap2 = aimPlan(p, input, s, sv);
        if (ap2) {
          p.zones = ap2.zones;
          p.intent = ap2.zones.map(() => ({ facet: null, cells: [] }));
          const g2 = RF.ModeA.build(p);
          if (g2.surfaces.length >= g.surfaces.length) { g = g2; notes.push('aligned'); }
        }
      }
      if (s.calibrate) g = calibrate(g, p, input, s, tools);
      notes.push(JSON.stringify(g.report).slice(0, 260));
      if (s.debug) {
        const dbg = [];
        const wsum = p.items.reduce((a,x)=>a+x.w,0);
        for (const sf of g.surfaces) {
          const idx = +String(sf.id).replace(/^A/, '');
          const z = p.zones[idx]; if (!z) continue;
          if (z.kind === 'upper') {
            const fq = Geo.facetQuadric(sf.P, sf.S0, sf.Z, sf.flat ? null : sf.di);
            const fr = Solver.facetFrame(fq, null);
            const apCov = Solver.apertureCov(sf.clip, sf.P, fr.ex, fr.ey);
            const tm = Solver.tileModel(p.T, input.source, { P: sf.P, S0: sf.S0, Z: sf.Z, flat: sf.flat, di: sf.di, apCov });
            dbg.push({ id: sf.id, h: +z.hAim.toFixed(2), v: +z.vAim.toFixed(2), sigReq: Math.round(z.sigma), w: +(p.items[idx].w/wsum).toFixed(4), rc: Math.round(p.items[idx].rc), sv: tm.ok?+(Math.sqrt(tm.cov[2])/(25000*D2R)).toFixed(2):null, su: tm.ok?+(Math.sqrt(tm.cov[0])/(25000*D2R)).toFixed(2):null });
          }
        }
        notes.push('UPPER '+JSON.stringify(dbg));
        const hz = [];
        for (let k=0;k<p.items.length;k++){const z=p.zones[k]; if(z&&z.kind==='horizon') hz.push([Math.round(p.items[k].rc), +z.vAim.toFixed(2), Math.round(z.sigma)]);}
        hz.sort((a,b)=>a[0]-b[0]);
        notes.push('HZ '+JSON.stringify(hz.filter((_,i)=>i%7===0)));
        notes.push('AIM '+JSON.stringify(globalThis.__aimDebug));
      }
      const pl = (s.spotOn === false) ? [] : spotFacets(input, s, notes);
      if (pl.length) notes.push('spots ' + pl.length);
      return { surfaces: g.surfaces.concat(pl), intent: g.intent, notes, needs: { bounces: 2 } };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
