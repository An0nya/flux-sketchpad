/* Flux headlamp bench: qwen4max-hl-v14-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-hl-v14-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Low-beam headlamp solver (FMVSS LB2V). Faceted collimating reflector with a custom
 * envelope-aware facet plan, edge anchoring for the cut-off, and dim sign facets.
 * Self-contained: RF.* only. Works for box / cylinder / ellipsoid housings and bulb variants. */
RF.Solvers.register({
  id: 'hl-lowbeam', name: 'HL low beam', version: '0.2', modes: ['paint'],
  settings: [ { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 } ],
  solve(input, s, tools) {
    const V = RF.V, D2R = Math.PI / 180;
    const src = input.source, S = src.pos.slice(), fr = RF.Source.frame(src);
    const T = RF.Solver.paintInfo({ source: src, target: input.target, modeA: { paint: input.paint.cells } }).T;
    const info0 = RF.Solver.paintInfo({ source: src, target: input.target, modeA: { paint: input.paint.cells } });
    const Zc = RF.Engine.targetUVtoWorld(T, info0.cu, info0.cv);
    const w0 = V.norm(V.sub(S, Zc)), F = RF.Solver.polarFrame(w0, T);
    const env = input.envelope, budget = input.limits.maxFacets, refl = input.limits.reflectivity;
    const keep = Math.max(env.keepOut || 0, s.minDistance || 0, 1.5 * RF.Source.boundingRadius(src));
    const Itot = RF.Source.totalIntegral(src), thCap = 175 * D2R;
    const inside = (p) => RF.Geo.envInside(env, p, 1e-9) && V.dist(p, S) >= keep * (1 - 1e-9);

    // ---------- custom envelope-aware facet plan ----------
    const NPH = 360, marg = new Float64Array(NPH), NTH = 90;
    for (let a = 0; a < NPH; a++) { const ph = (a + 0.5) / NPH * 2 * Math.PI; let m = 0; for (let b = 0; b < NTH; b++) { const th = (b + 0.5) / NTH * thCap; m += RF.Solver.intensityToward(src, fr, RF.Solver.dirOf(F, th, ph)) * Math.sin(th); } marg[a] = m; }
    const mmax = Math.max(...marg); let bestGap = 0, gapEnd = -1;
    for (let a = 0; a < NPH; a++) { if (marg[a] > 1e-6 * mmax) continue; let len = 0; while (len < NPH && marg[(a + len) % NPH] <= 1e-6 * mmax) len++; if (len > bestGap) { bestGap = len; gapEnd = (a + len) % NPH; } }
    let ph0, phSpan; if (bestGap === 0) { ph0 = 0; phSpan = 2 * Math.PI; } else { ph0 = gapEnd / NPH * 2 * Math.PI; phSpan = (NPH - bestGap) / NPH * 2 * Math.PI; }
    const MAXA = 40 * D2R; let nSp = Math.max(1, Math.round(Math.sqrt(budget * phSpan / (2 * Math.PI)) * 1.2)); nSp = Math.max(nSp, Math.ceil(phSpan / MAXA)); if (nSp > budget) nSp = budget;
    const spokes = [];
    for (let j = 0; j < nSp; j++) {
      const pa = ph0 + j * phSpan / nSp, pb = ph0 + (j + 1) * phSpan / nSp, pc = 0.5 * (pa + pb);
      const NF = 360, dens = new Float64Array(NF + 1), cdf = new Float64Array(NF + 1), NPS = 6;
      for (let i = 0; i <= NF; i++) { const th = i / NF * thCap; let sm = 0; for (let q = 0; q < NPS; q++) sm += RF.Solver.intensityToward(src, fr, RF.Solver.dirOf(F, th, pa + (q + 0.5) / NPS * (pb - pa))); dens[i] = sm * Math.sin(th) * (pb - pa) / NPS; }
      for (let i = 1; i <= NF; i++) cdf[i] = cdf[i - 1] + 0.5 * (dens[i] + dens[i - 1]) * thCap / NF;
      const ftot = cdf[NF]; if (!(ftot > 0)) { spokes.push({ flux: 0 }); continue; }
      const thAt = (f) => { let lo = 0, hi = NF; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cdf[m] <= f) lo = m; else hi = m; } const t = (f - cdf[lo]) / Math.max(1e-300, cdf[hi] - cdf[lo]); return (lo + t) / NF * thCap; };
      const fluxAt = (th) => { const x = th / thCap * NF, i = Math.min(NF - 1, Math.floor(x)), t = x - i; return cdf[i] + (cdf[i + 1] - cdf[i]) * t; };
      spokes.push({ j, pa, pb, pc, thAt, fluxAt, ftot, flux: ftot });
    }
    const Fcap = spokes.reduce((a, sp) => a + sp.flux, 0);
    if (!(Fcap > 0)) return { surfaces: [], notes: ['no lit support'] };
    const act = spokes.filter(sp => sp.flux > 0);
    const quota = act.map(sp => budget * sp.flux / Fcap), nAlloc = quota.map(q => Math.max(1, Math.floor(q)));
    let left = budget - nAlloc.reduce((a, b) => a + b, 0); const rema = quota.map((q, i) => [q - Math.floor(q), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let k = 0; k < left && k < rema.length; k++) nAlloc[rema[k][1]]++;
    const items = [];
    act.forEach((sp, si) => {
      const n = nAlloc[si];
      const dirC = RF.Solver.dirOf(F, 90 * D2R, sp.pc); const ivC = RF.Geo.envInterval(env, S, dirC);
      const rcBase = Math.min(ivC[1] * 0.85, Math.max(keep * 2, 60));
      const fitsAt = (th) => {
        const dir = RF.Solver.dirOf(F, th, sp.pc); const iv = RF.Geo.envInterval(env, S, dir); if (!(iv[1] > keep)) return false;
        const rc = Math.min(rcBase, iv[1] * 0.85); const P = V.madd(S, dir, rc);
        const fq = RF.Geo.facetQuadric(P, S, Zc, Infinity); const kk = V.dot(fq.n, V.sub(P, S)); const dth = 2 * D2R;
        const corners = [[th - dth, sp.pa], [th + dth, sp.pa], [th + dth, sp.pb], [th - dth, sp.pb]].map(([t, ph]) => { const d = RF.Solver.dirOf(F, t, ph); const den = V.dot(fq.n, d); return den < 0 ? V.madd(S, d, kk / den) : null; });
        return corners.every(q => q && inside(q)) && inside(P);
      };
      let thLo = -1, thHi = -1;
      for (let th = 2 * D2R; th < thCap; th += 2 * D2R) { if (fitsAt(th)) { if (thLo < 0) thLo = th; thHi = th; } }
      if (thLo < 0) return;
      const fLo = sp.fluxAt(thLo), fHi = sp.fluxAt(thHi);
      for (let k = 0; k < n; k++) {
        const ta = sp.thAt(fLo + (fHi - fLo) * k / n), tb = sp.thAt(fLo + (fHi - fLo) * (k + 1) / n), tc = 0.5 * (ta + tb);
        const dir = RF.Solver.dirOf(F, tc, sp.pc); const iv = RF.Geo.envInterval(env, S, dir); const tout = iv[1]; if (!(tout > keep)) continue;
        let rc = Math.min(rcBase, tout * 0.85); let ok = false;
        for (let tries = 0; tries < 12 && !ok; tries++) {
          const P = V.madd(S, dir, rc); const fq = RF.Geo.facetQuadric(P, S, Zc, Infinity); const kk = V.dot(fq.n, V.sub(P, S));
          const corners = [[ta, sp.pa], [tb, sp.pa], [tb, sp.pb], [ta, sp.pb]].map(([t, ph]) => { const d = RF.Solver.dirOf(F, t, ph); const den = V.dot(fq.n, d); return den < 0 ? V.madd(S, d, kk / den) : null; });
          if (corners.every(q => q && inside(q)) && inside(P)) ok = true; else rc *= 0.85;
          if (rc < keep * 1.2) break;
        }
        if (!ok) continue;
        items.push({ dir, rc, ta, tb, pa: sp.pa, pb: sp.pb, tc, pc: sp.pc, w: sp.fluxAt(tb) - sp.fluxAt(ta), pq: [0, 0] });
      }
    });
    if (!items.length) return { surfaces: [], notes: ['no facets fit'] };

    // ---------- desired low-beam paint ----------
    const cutV = -0.4;
    const res = info0.res, cell = info0.cell, half = T.half;
    const paint = new Float64Array(res * res);
    const mm = (deg) => T.C[0] * Math.tan(deg * D2R);
    function put(hdeg, vdeg, w, sH, sV) { const uc = mm(hdeg), vc = mm(vdeg); for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) { const u = -half + (i + 0.5) * cell, v = -half + (j + 0.5) * cell; const dh = (u - uc) / (sH * cell), dv = (v - vc) / (sV * cell); paint[j * res + i] += w * Math.exp(-0.5 * (dh * dh + dv * dv)); } }
    const hsW = env.shape === 'ellipsoid' ? [1.8, 2.2] : [2.6, 3.2];
    put(2.2, -1.3, hsW[0], 2.5, 2.5); put(2.2, -0.8, hsW[1], 1.0, 2); put(2.5, -1.0, 0.9, 3.5, 2.2); put(3, -1.5, 0.5, 3, 2.0);
    put(5, -1.0, 0.7, 4, 1.4); // top row right-biased (left near-cut kept dark for leak cap)
    put(0, -2.3, 0.40, 24, 4.5);
    put(-9, -2.0, 0.55, 11, 4); put(9, -2.0, 0.55, 11, 4); put(-15, -2.2, 0.45, 9, 4); put(15, -2.2, 0.45, 9, 4);
    put(-20, -3.3, 0.30, 6, 3); put(20, -3.3, 0.30, 6, 3); put(0, -3.8, 0.12, 24, 4);
    const ceilMM = T.C[0] * Math.tan((cutV - 0.05) * D2R);
    for (let j = 0; j < res; j++) { const v = -half + (j + 0.5) * cell; if (v > ceilMM) for (let i = 0; i < res; i++) paint[j * res + i] = 0; }
    const cells = []; let sum = 0;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) { const w = paint[j * res + i]; if (w > 1e-4) { const u = -half + (i + 0.5) * cell, v = -half + (j + 0.5) * cell; cells.push({ i, j, u, v, w, idx: j * res + i }); sum += w; } }
    const pinfo = Object.assign({}, info0, { cells, sum, paintAt: (i, j) => paint[j * res + i] });
    const NMAIN = Math.max(40, Math.min(items.length - 8, budget - 16));
    const mainItems = items.slice(0, NMAIN);
    const zones = RF.Solver.partitionZones(mainItems.map(it => ({ w: it.w, p: it.pq[0], q: it.pq[1] })), pinfo);

    // ---------- build collimating facets ----------
    function buildFacet(it, Z) {
      const insideM = (p) => RF.Geo.envInside(env, p, -0.02) && V.dist(p, S) >= keep * (1 + 1e-6);
      const cd = [[it.ta, it.pa], [it.tb, it.pa], [it.tb, it.pb], [it.ta, it.pb]];
      const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const testTP = cd.concat([mid(cd[0], cd[1]), mid(cd[1], cd[2]), mid(cd[2], cd[3]), mid(cd[3], cd[0])]);
      const cornerDirs = cd.map(([t, ph]) => RF.Solver.dirOf(F, t, ph));
      const testDirs = testTP.map(([t, ph]) => RF.Solver.dirOf(F, t, ph));
      for (let shrink = 1; shrink >= 0.4; shrink *= 0.9) {
        const P = V.madd(S, it.dir, it.rc * shrink);
        const fq = RF.Geo.facetQuadric(P, S, Z, Infinity); const k = V.dot(fq.n, V.sub(P, S));
        const flat3 = cornerDirs.map(d => { const den = V.dot(fq.n, d); return den < 0 ? V.madd(S, d, k / den) : null; });
        if (flat3.some(q => !q)) continue;
        const pts3 = cornerDirs.map((d, ci) => { const roots = RF.Geo.quadricRay(fq.A, fq.b, P, S, d).filter(t => t > 0); if (!roots.length) return null; const want = V.dist(S, flat3[ci]); const t = roots.reduce((m, x) => Math.abs(x - want) < Math.abs(m - want) ? x : m, Infinity); return V.madd(S, d, t); });
        if (pts3.some(q => !q)) continue;
        const edgePts = testDirs.slice(4).map(d => { const roots = RF.Geo.quadricRay(fq.A, fq.b, P, S, d).filter(t => t > 0); if (!roots.length) return null; return V.madd(S, d, roots[0]); });
        if (edgePts.some(q => !q)) continue;
        if (!pts3.every(q => insideM(q)) || !edgePts.every(q => insideM(q)) || !insideM(P)) continue;
        return { type: 'facet', P, S0: S.slice(), Z, flat: false, di: 1e308, clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
      }
      return null;
    }
    const degv = (Z, P) => Math.atan2(Z[2] - P[2], Math.hypot(Z[0] - P[0], Z[1] - P[1])) / D2R;
    const degh = (Z, P) => Math.atan2(-(Z[1] - P[1]), Z[0] - P[0]) / D2R;
    const surfaces = [];
    mainItems.forEach((it, idx) => {
      const z = zones[idx]; if (!z || z.empty) return;
      let aimU = z.aim[0], aimV = z.aim[1];
      const P0 = V.madd(S, it.dir, it.rc);
      if (P0[0] > 5) { aimV = Math.min(aimV, T.C[0] * Math.tan(-2.4 * D2R)); } // forward facets: huge blur, keep well below cut-off
      const aimv0 = Math.atan(aimV / T.C[0]) / D2R;
      const aimh0 = Math.atan(aimU / T.C[0]) / D2R;
      let useIt = it;
      const narrow = (aimv0 > -1.6) || (aimh0 < 0 && aimv0 > -2.8); // narrow left/top facets to stop above-cut-off leak
      if (narrow) { const tc = it.tc, pc = it.pc, st = 0.4, sp = 0.6; useIt = { ta: tc - (tc - it.ta) * st, tb: tc + (it.tb - tc) * st, pa: pc - (pc - it.pa) * sp, pb: pc + (it.pb - pc) * sp, dir: it.dir, rc: it.rc }; }
      let Z = RF.Engine.targetUVtoWorld(T, aimU, aimV);
      let f = buildFacet(useIt, Z); if (!f) return;
      // anchor top edges to cutV (rebuild with adjusted aim so envelope stays valid)
      const aimv = degv(f.Z, f.P);
      if (aimv > -1.2) {
        const fq = RF.Geo.facetQuadric(f.P, S, f.Z, Infinity); const { ex, ey } = RF.Solver.facetFrame(fq, null);
        const apCov = RF.Solver.apertureCov(f.clip, f.P, ex, ey);
        const tm = RF.Solver.tileModel(T, src, { P: f.P, S0: S, Z: f.Z, flat: false, di: Infinity, apCov });
        if (tm.ok) {
          const sigV = Math.sqrt(Math.max(0, tm.cov[2])) / T.C[0] / D2R;
          const dv = cutV - (aimv + 1.8 * sigV); const h = degh(f.Z, f.P);
          const nd = RF.FarField.dirOf(h, aimv + dv, 'A');
          const Z2 = [f.P[0] + nd[0] * 1e5, f.P[1] + nd[1] * 1e5, f.P[2] + nd[2] * 1e5];
          const f2 = buildFacet(useIt, Z2); if (f2) f = f2;
        }
      }
      f.id = 'F' + idx; surfaces.push(f);
    });

    // ---------- dedicated hotspot / wide-spread facets (below cut-off, from reserved bands) ----------
    const dhs = env.shape === 'ellipsoid' ? [1.5, 2.0] : [2.0, 2.5];
    const ded = [
      [dhs[0], -1.2, 1.0], [dhs[1], -1.6, 1],
      [-9, -2, 1.0], [9, -2, 1.0], [-15, -2, 0.7], [15, -2, 0.7], [-20, -3.3, 0.6], [20, -3.3, 0.6]
    ];
    const dedItems = items.slice(NMAIN, NMAIN + 8);
    dedItems.forEach((it, k) => {
      const sg = ded[k % ded.length]; const d = RF.FarField.dirOf(sg[0], sg[1], 'A');
      const Z = [S[0] + d[0] * 1e5, S[1] + d[1] * 1e5, S[2] + d[2] * 1e5];
      const sf = sg[2], tc = it.tc, pc = it.pc;
      const cellIt = sf >= 1 ? it : { ta: tc - (tc - it.ta) * sf, tb: tc + (it.tb - tc) * sf, pa: pc - (pc - it.pa) * sf, pb: pc + (it.pb - pc) * sf, dir: it.dir, rc: it.rc };
      const f = buildFacet(cellIt, Z); if (!f) return; f.id = 'D' + k; surfaces.push(f);
    });
    // ---------- sign facets: small collimating cells at backward positions, absolute brightness ----------
    const signs = [[2, 0.5, 3.5], [-4, 2, 3.2], [2, 1.5, 2.2], [-8, 4, 2.5], [8, 4, 2.5], [-4, 0, 2.2], [-8, 0, 1.6], [-3.5, -1.0, 7.0]];
    signs.forEach((sg, k) => {
      const hw = sg[2] * D2R, tc = 75 * D2R, pc = (k === 4 && env.shape !== 'ellipsoid' ? 270 : 40 + k * 47) * D2R;
      const dir = RF.Solver.dirOf(F, tc, pc);
      const rc = Math.min(40, RF.Geo.envInterval(env, S, dir)[1] * 0.8);
      const sit = { ta: tc - hw, tb: tc + hw, pa: pc - hw, pb: pc + hw, dir, rc, tc, pc };
      const d = RF.FarField.dirOf(sg[0], sg[1], 'A');
      const Z = [S[0] + d[0] * 1e5, S[1] + d[1] * 1e5, S[2] + d[2] * 1e5];
      const f = buildFacet(sit, Z); if (!f) return; f.id = 'S' + k; surfaces.push(f);
    });
    return { surfaces, notes: ['faceted collimating low beam', 'facets ' + surfaces.length, 'capture ' + (items.reduce((a, i) => a + i.w, 0) / Itot).toFixed(2)] };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
