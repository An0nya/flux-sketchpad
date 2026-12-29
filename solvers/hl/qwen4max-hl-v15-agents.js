/* Flux headlamp bench: qwen4max-hl-v15-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-hl-v15-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// US low beam (FMVSS 108 LB2V) for a single-filament halogen in a real housing.
// Faceted paraboloid reflector (focus = filament) + degree-space low-beam paint via ModeA.plan transport,
// cut-off edge anchoring, dedicated facets for sign points / wide spread, and a short trace-driven refinement.
// Fallback direction-cell plan when ModeA.plan's spoke placement finds no fitting curve (e.g. shallow ellipsoid).
function myPlan(scene) {
  const V = RF.V, D2R = Math.PI / 180, src = scene.source, S = src.pos.slice(), fr = RF.Source.frame(src);
  const info = RF.Solver.paintInfo(scene), T = info.T;
  if (!info.n) return { error: 'nothing painted' };
  const budget = Math.max(1, Math.min(2000, scene.modeA.budget | 0));
  const Zc = RF.Engine.targetUVtoWorld(T, info.cu, info.cv);
  const w0 = V.norm(V.sub(S, Zc)), F = RF.Solver.polarFrame(w0, T);
  const thCap = 175 * D2R;
  const NPH = 720, marg = new Float64Array(NPH), NTH = 180;
  for (let a = 0; a < NPH; a++) { const ph = (a + 0.5) / NPH * 2 * Math.PI; let m = 0; for (let b = 0; b < NTH; b++) { const th = (b + 0.5) / NTH * thCap; m += RF.Solver.intensityToward(src, fr, RF.Solver.dirOf(F, th, ph)) * Math.sin(th); } marg[a] = m; }
  const mmax = Math.max(...marg);
  if (!(mmax > 0)) return { error: 'no flux' };
  let bestGap = 0, gapEnd = -1;
  for (let a = 0; a < NPH; a++) { if (marg[a] > 1e-6 * mmax) continue; let len = 0; while (len < NPH && marg[(a + len) % NPH] <= 1e-6 * mmax) len++; if (len > bestGap) { bestGap = len; gapEnd = (a + len) % NPH; } }
  let ph0, phSpan;
  if (bestGap === 0) { ph0 = 0; phSpan = 2 * Math.PI; } else { ph0 = gapEnd / NPH * 2 * Math.PI; phSpan = (NPH - bestGap) / NPH * 2 * Math.PI; }
  const MAXA = 40 * D2R;
  let nSp = Math.max(1, Math.round(Math.sqrt(budget * phSpan / (2 * Math.PI)) * 1.2));
  nSp = Math.max(nSp, Math.ceil(phSpan / MAXA));
  if (nSp > budget) nSp = budget;
  const spokes = [];
  for (let j = 0; j < nSp; j++) {
    const pa = ph0 + j * phSpan / nSp, pb = ph0 + (j + 1) * phSpan / nSp, pc = 0.5 * (pa + pb);
    const NF = 720, dens = new Float64Array(NF + 1), cdf = new Float64Array(NF + 1), NPS = 8;
    for (let i = 0; i <= NF; i++) { const th = i / NF * thCap; let s = 0; for (let q = 0; q < NPS; q++) s += RF.Solver.intensityToward(src, fr, RF.Solver.dirOf(F, th, pa + (q + 0.5) / NPS * (pb - pa))); dens[i] = s * Math.sin(th) * (pb - pa) / NPS; }
    for (let i = 1; i <= NF; i++) cdf[i] = cdf[i - 1] + 0.5 * (dens[i] + dens[i - 1]) * thCap / NF;
    const ftot = cdf[NF];
    if (!(ftot > 0)) { spokes.push({ flux: 0 }); continue; }
    const thAt = (f) => { let lo = 0, hi = NF; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cdf[m] <= f) lo = m; else hi = m; } const t = (f - cdf[lo]) / Math.max(1e-300, cdf[hi] - cdf[lo]); return (lo + t) / NF * thCap; };
    spokes.push({ pa, pb, pc, ftot, thAt, flux: ftot });
  }
  const Fcap = spokes.reduce((s, sp) => s + sp.flux, 0);
  if (!(Fcap > 0)) return { error: 'no flux in support' };
  const act = spokes.filter(sp => sp.flux > 0);
  const quota = act.map(sp => budget * sp.flux / Fcap);
  const nAlloc = quota.map(q => Math.max(1, Math.floor(q)));
  let left = budget - nAlloc.reduce((a, b) => a + b, 0);
  const rema = quota.map((q, i) => [q - Math.floor(q), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let t = 0; left > 0 && t < rema.length; t++, left--) nAlloc[rema[t][1]]++;
  while (left < 0) { const i = nAlloc.indexOf(Math.max(...nAlloc)); nAlloc[i]--; left++; }
  const items = [];
  act.forEach((sp, ai) => {
    const nf = nAlloc[ai]; if (nf <= 0) return;
    const fE = sp.ftot;
    for (let i = 0; i < nf; i++) {
      const fa = fE * i / nf, fb = fE * (i + 1) / nf;
      const ta = i === 0 ? 0 : sp.thAt(fa), tbb = i === nf - 1 ? thCap : sp.thAt(fb), tc = sp.thAt(0.5 * (fa + fb));
      const dir = RF.Solver.dirOf(F, tc, sp.pc);
      items.push({ ta, tb: tbb, tc, pa: sp.pa, pb: sp.pb, pc: sp.pc, w: fb - fa, dir, pq: RF.Solver.areaMap(F, dir) });
    }
  });
  const zones = RF.Solver.partitionZones(items.map(it => ({ w: it.w, p: it.pq[0], q: it.pq[1] })), info);
  return { items, zones, F, info, T, error: null };
}

RF.Solvers.register({
  id: 'hl-lowbeam', name: 'HL low beam', version: '0.2', modes: ['paint'],
  settings: [
    { key: 'focalScale', label: 'Reflector focal scale', type: 'range', min: 0.2, max: 0.6, step: 0.02, default: 0.35 },
    { key: 'iters', label: 'Refinement passes', type: 'range', min: 0, max: 8, step: 1, default: 5 },
  ],
  solve(input, s, tools) {
    const V = RF.V, src = input.source, S = src.pos.slice();
    const env = input.envelope, refl = input.limits.reflectivity, budget = input.limits.maxFacets;
    const conv = (input.spec && input.spec.conv) || 'A';
    const TD = (input.target && input.target.distance) || 25000;
    const D2R = Math.PI / 180;
    const T = RF.Engine.designFrame(input.target);
    const notes = [];
    const margin = 0.2;
    const envSafe = Object.assign({}, env, { half: env.half.map(h => Math.max(1, h - margin)) });
    const inside = p => RF.Geo.envInside(envSafe, p, 1e-7);
    const keep = Math.max(env.keepOut || 0, 1.5 * RF.Source.boundingRadius(src));
    const f = Math.max(12, Math.min(50, (s.focalScale || 0.35) * Math.min(env.half[1], env.half[2])));

    function build(P) {
      const cutAt = h => h < 0 ? -0.4 : (-0.4 + Math.min(1.0, Math.max(0, (h - 0.5)) * P.kick));
      function beamCd(h, v) {
        const cut = cutAt(h);
        if (v > cut + 0.1) {
          if (h > 0.5 && h < 12 && v < 5) return P.signR;
          if (h < -2 && h > -11 && v > 2.5 && v < 5) return P.signL;
          return 0;
        }
        if (v < -7) return P.base * 0.15;
        const hot = Math.exp(-(((h - P.hch) / P.hsh) ** 2 + ((v - P.hcv) / P.hsig) ** 2));
        const spread = Math.exp(-((h / 14) ** 2)) * Math.exp(-(((v + 1.5) / 3.0) ** 2));
        let val = Math.max(P.base * 0.12, (P.base + P.hot * hot) * spread + P.wide * Math.exp(-((h / 16) ** 2) - (((v + 2) / 2.5) ** 2)));
        if (h < 0 && v > -1.5 && v < cut) val *= P.leftCut;
        return val;
      }
      const res = T.res, cells = new Float64Array(res * res);
      for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
        const [u, v] = RF.Engine.cellCenter(T, i, j);
        const wp = RF.Engine.targetUVtoWorld(T, u, v);
        const d = V.norm(V.sub(wp, S));
        const [h, vv] = RF.FarField.hvOf(d, conv);
        cells[j * res + i] = beamCd(h, vv);
      }
      const scene = { source: src, target: input.target, envelope: env, modeA: { paint: cells, budget: Math.max(8, budget - 8), reflectivity: refl, facetType: 'curved', minDistance: 0 } };
      let plan = RF.ModeA.plan(scene);
      if (plan.error) plan = myPlan(scene);
      if (plan.error) return null;
      function flat3from(Pp, cornerDirs, fq) { const k = V.dot(fq.n, V.sub(Pp, S)); return cornerDirs.map(dd => { const den = V.dot(fq.n, dd); return den < 0 ? V.madd(S, dd, k / den) : Pp; }); }
      const surfaces = [];
      plan.items.forEach((it, idx) => {
        const z = plan.zones[idx]; if (!z || z.empty) return;
        const d = it.dir, dx = d[0];
        if (dx > 0.85) return;
        const r = 2 * f / (1 - dx);
        const Pp = V.madd(S, d, r);
        if (!inside(Pp) || V.dist(Pp, S) < keep) return;
        const cornerDirs = [[it.ta, it.pa], [it.tb, it.pa], [it.tb, it.pb], [it.ta, it.pb]].map(([t, p]) => RF.Solver.dirOf(plan.F, t, p));
        const Z0 = RF.Engine.targetUVtoWorld(T, z.aim[0], z.aim[1]);
        let Z = Z0;
        const aimDeg = RF.FarField.hvOf(V.norm(V.sub(Z0, S)), conv);
        const cut = cutAt(aimDeg[0]);
        if (aimDeg[1] > cut - 2.0 && aimDeg[1] < cut + 1.5) {
          const fq0 = RF.Geo.facetQuadric(Pp, S, Z0, null);
          const { ex, ey } = RF.Solver.facetFrame(fq0, null);
          const apCov0 = RF.Solver.apertureCov({ kind: 'poly', pts3: flat3from(Pp, cornerDirs, fq0) }, Pp, ex, ey);
          const tm = RF.Solver.tileModel(T, src, { P: Pp, S0: S, Z: Z0, flat: true, apCov: apCov0 });
          if (tm.ok) {
            const sigVdeg = Math.sqrt(Math.max(0, tm.covS[2])) / TD * 180 / Math.PI;
            const nd = RF.FarField.dirOf(aimDeg[0], cut - P.anchor * sigVdeg, conv);
            Z = V.add(Pp, V.mul(nd, 1e5));
          }
        }
        let built = null;
        for (let shrink = 1; shrink >= 0.4 && !built; shrink *= 0.93) {
          const Ps = V.madd(S, d, r * shrink);
          const fq = RF.Geo.facetQuadric(Ps, S, Z, null);
          const k = V.dot(fq.n, V.sub(Ps, S));
          const flat3 = cornerDirs.map(dd => { const den = V.dot(fq.n, dd); return den < 0 ? V.madd(S, dd, k / den) : null; });
          if (flat3.some(p => !p)) continue;
          const { ex, ey } = RF.Solver.facetFrame(fq, null);
          const apCov = RF.Solver.apertureCov({ kind: 'poly', pts3: flat3 }, Ps, ex, ey);
          const sv = RF.Solver.solveVergence(T, src, { P: Ps, S0: S, Z, apCov }, z.sigma);
          if (!sv.ok) continue;
          const di = sv.di;
          const cq = RF.Geo.facetQuadric(Ps, S, Z, di);
          const pts3 = cornerDirs.map((dd, ci) => {
            const roots = RF.Geo.quadricRay(cq.A, cq.b, Ps, S, dd).filter(t => t > 0);
            if (!roots.length) return null;
            const want = V.dist(S, flat3[ci]);
            const t = roots.reduce((m, x) => Math.abs(x - want) < Math.abs(m - want) ? x : m, Infinity);
            return V.madd(S, dd, t);
          });
          if (pts3.some(p => !p)) continue;
          if (!pts3.every(p => inside(p) && V.dist(p, S) >= keep * (1 - 1e-7)) || !inside(Ps)) continue;
          built = { P: Ps, pts3, di };
        }
        if (!built) return;
        surfaces.push({ type: 'facet', id: 'A' + idx, P: built.P, S0: S.slice(), Z, flat: false, di: built.di, clip: { kind: 'poly', pts3: built.pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } });
      });
      function addDed(id, h, v, Pdir, rad) {
        if (rad <= 0.5) return;
        const d = V.norm(Pdir), dx = d[0]; if (dx > 0.8) return;
        const r = 2 * f / (1 - dx), Pp = V.madd(S, d, r);
        if (!inside(Pp) || V.dist(Pp, S) < keep) return;
        const nd = RF.FarField.dirOf(h, v, conv), Z = V.add(Pp, V.mul(nd, 1e5));
        const fq = RF.Geo.facetQuadric(Pp, S, Z, null);
        const { ex, ey } = RF.Solver.facetFrame(fq, null);
        const apCov = [rad * rad / 4, 0, rad * rad / 4];
        const sv = RF.Solver.solveVergence(T, src, { P: Pp, S0: S, Z, apCov }, 0.35 * D2R * TD);
        const di = sv.ok ? sv.di : V.dist(Pp, Z);
        const pts3 = []; for (let a = 0; a < 12; a++) { const t = a / 12 * 2 * Math.PI; pts3.push(V.add(Pp, V.add(V.mul(ex, rad * Math.cos(t)), V.mul(ey, rad * Math.sin(t))))); }
        if (!pts3.every(p => inside(p) && V.dist(p, S) >= keep * (1 - 1e-7))) return;
        surfaces.push({ type: 'facet', id, P: Pp, S0: S.slice(), Z, flat: false, di, clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } });
      }
      addDed('D0', -8, 4, [-0.3, -0.5, 0.8], P.d0);
      addDed('D1', -4, 2, [-0.3, -0.6, 0.7], P.d1);
      addDed('D2', 2, 1.5, [-0.2, 0.3, 0.9], P.d2);
      addDed('D3', 15, -2, [-0.3, -0.8, -0.5], P.d3);
      addDed('D4', -15, -2, [-0.3, -0.8, -0.5], P.d4);
      addDed('D5', 12, -2, [-0.3, -0.8, -0.4], P.d5);
      addDed('D6', 1.3, -0.6, [-0.2, -0.9, 0.3], P.d6);
      addDed('D7', 2, -1.5, [-0.2, -0.8, -0.5], P.d7);
      return surfaces;
    }

    const P0 = { hot: 26000, wide: 1500, base: 1000, signR: 500, signL: 130, kick: 0.2, anchor: 2.0, hch: 1.5, hsh: 2.0, hcv: -1.0, hsig: 0.7, d0: 4, d1: 4, d2: 4, d3: 6, d4: 6, d5: 6, d6: 9, d7: 9, leftCut: 1.0 };
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    function rowVal(rows, name) { const r = rows.find(q => q.name === name); return r ? r.value : null; }
    function adjust(P, rows) {
      const Q = Object.assign({}, P);
      const up = (name, bound, key, lo, hi, g) => { const v = rowVal(rows, name); if (v != null && v > 1 && v < bound) Q[key] = clamp(Q[key] * Math.pow(bound / v, g || 0.3), lo, hi); };
      const dn = (name, bound, key, lo, hi, g) => { const v = rowVal(rows, name); if (v != null && v > bound) Q[key] = clamp(Q[key] * Math.pow(bound / v, g || 0.3), lo, hi); };
      up('0.6D 1.3R', 10000, 'hot', 8000, 60000); up('1.5D 2R', 15000, 'hot', 8000, 60000);
      up('0.6D 1.3R', 10000, 'd6', 3, 16); up('1.5D 2R', 15000, 'd7', 3, 16); up('1.3D 3R', 10000, 'd6', 3, 16);
      const hotOK = (rowVal(rows, '1.5D 2R') || 0) >= 15000 && (rowVal(rows, '0.6D 1.3R') || 0) >= 10000;
      if (hotOK) { dn('0.5U 1R\u20133R', 2700, 'hot', 8000, 60000, 0.2); dn('0.5U 1.5L to L', 1000, 'hot', 8000, 60000, 0.2); dn('0.5U 1.5L to L', 1000, 'wide', 300, 6000, 0.25); }
      up('2D 15R', 1000, 'wide', 300, 6000); up('2D 15L', 1000, 'wide', 300, 6000); up('2D 9R', 1250, 'wide', 300, 6000);
      up('2D 15R', 1000, 'd3', 2, 14); up('2D 15L', 1000, 'd4', 2, 14); up('2D 9R', 1250, 'd5', 2, 14);
      up('1.5U 1R\u20133R', 200, 'd2', 2, 14);
      up('4U 8L', 64, 'd0', 2, 12); up('2U 4L', 135, 'd1', 2, 12);
      dn('0.5U 1R\u20133R', 2700, 'signR', 50, 2000); dn('0.5U 1R\u20133R', 2700, 'kick', 0.0, 0.6, 0.5);
      dn('1.5U 1R to R', 1400, 'signR', 50, 2000);
      dn('0.5U 1.5L to L', 1000, 'signL', 20, 600); dn('1U 1.5L to L', 700, 'signL', 20, 600);
      dn('4D 4R', 12500, 'base', 200, 4000);
      return Q;
    }
    function objective(rows) {
      let o = 0;
      for (const r of rows) { if (r.verdict === 'pass') o += 1; else if (r.verdict === 'fail') o -= 2.5; else o -= 0.4; }
      return o;
    }

    let P = Object.assign({}, P0), best = null, bestObj = -1e9, bestP = P;
    const iters = clamp(s.iters == null ? 5 : s.iters, 0, 8);
    for (let it = 0; it <= iters; it++) {
      const surfaces = build(P);
      if (!surfaces || !surfaces.length) { notes.push('build failed at iter ' + it); break; }
      let tr;
      try { tr = tools.trace(surfaces, { rays: 1000000, spec: true, bounces: 3 }); } catch (e) { notes.push('trace err ' + e); break; }
      const rows = tr.spec.rows, obj = objective(rows);
      notes.push('it' + it + ' obj=' + obj.toFixed(1) + ' n=' + JSON.stringify(tr.spec.n) + ' peak=' + Math.round(tr.peakCd));
      if (obj > bestObj) { bestObj = obj; best = surfaces; bestP = P; }
      if (it < iters) P = adjust(P, rows);
    }
    notes.push('f=' + f.toFixed(1) + ' bestObj=' + bestObj.toFixed(1) + ' facets=' + (best ? best.length : 0));
    return { surfaces: best || [], notes };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
