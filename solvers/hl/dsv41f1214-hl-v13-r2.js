/* Flux headlamp bench: dsv41f1214-hl-v13-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41f1214-hl-v13-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Self-contained faceted reflector solver for single-filament R37 low beam (FMVSS 108 LB2V). */
RF.Solvers.register({
  id: 'dev-facet13', name: 'dev facet13', version: '1.0', modes: ['paint'],
  settings: [{ key: 'minDistance', label: 'min dist', type: 'number', min: 0, step: 0.5, default: 0 }],
  solve(input, s, tools) {
    const RF = globalThis.RF, V = RF.V, Geo = RF.Geo, FF = RF.FarField;
    const src = input.source, S = src.pos.slice(), env = input.envelope;
    const refl = input.limits.reflectivity;
    const NMAX = Math.max(1, input.limits.maxFacets | 0);
    const keep = Math.max(env.keepOut || 0, (s && isFinite(+s.minDistance)) ? +s.minDistance : 0, 3.0);
    const DEG = Math.PI / 180, R2D = 180 / Math.PI;
    const Rs = src.radius || (src.w ? src.w / 2 : 0.7);
    const Ls = src.length || 4.5;
    const VCUT = -0.15, VM = -2.05;


    const sTot = RF.Source.totalIntegral(src);
    const NT = 2048, TH0 = 65 * DEG, TH1 = 125 * DEG;
    const thCDF = new Float64Array(NT + 1);
    let acc = 0;
    for (let i = 1; i <= NT; i++) {
      const t0 = TH0 + (TH1 - TH0) * (i - 1) / NT, t1 = TH0 + (TH1 - TH0) * i / NT;
      const f0 = RF.Source.intensity(src, t0) * Math.sin(t0), f1 = RF.Source.intensity(src, t1) * Math.sin(t1);
      acc += 0.5 * (f0 + f1) * (t1 - t0); thCDF[i] = acc;
    }
    const capFlux = input.source.power * (2 * Math.PI * acc) / sTot;
    const thOfP = (p) => {
      const target = Math.max(0, Math.min(1, p)) * acc;
      let lo = 0, hi = NT; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (thCDF[m] <= target) lo = m; else hi = m; }
      const d = thCDF[hi] - thCDF[lo] || 1, t = (target - thCDF[lo]) / d;
      return TH0 + (TH1 - TH0) * (lo + Math.max(0, Math.min(1, t))) / NT;
    };
    const dirTP = (th, ph) => [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];

    function IdesMain(h, v) {
      if (h < -25 || h > 25 || v < VM || v > VCUT) return 0;
      const d = VCUT - v;
      const wide = 2400 * Math.exp(-((Math.max(0, Math.abs(h) - 12) / 9) ** 2));
      const fhotv = Math.exp(-(((d - 1.05) / 0.95) ** 2));
      const hotH = 28000 * Math.exp(-(((h - 1.8) / 1.9) ** 2));
      const fill = 220 * Math.exp(-((v / 5.0) ** 2));
      return wide + hotH * fhotv + fill;
    }

    const NQ = 9, NP = 8, NTOP = 4;
    const NPSI = 360, NAL = 180, ALMAX = 32 * DEG;
    const dpsi = 2 * Math.PI / NPSI, dal = ALMAX / NAL;
    const Wg = new Float64Array(NPSI * NAL), Hg = new Float64Array(NPSI * NAL), Vg = new Float64Array(NPSI * NAL), PsiW = new Float64Array(NPSI);
    let totW = 0;
    for (let ip = 0; ip < NPSI; ip++) {
      const psi = (ip + 0.5) * dpsi;
      if (psi < Math.PI) continue;
      const cp = Math.cos(psi), sp = Math.sin(psi);
      for (let ia = 0; ia < NAL; ia++) {
        const al = (ia + 0.5) * dal, sa = Math.sin(al), ca = Math.cos(al);
        const d = [ca, sa * cp, sa * sp];
        const hv = FF.hvOf(d, 'A');
        const I = IdesMain(hv[0], hv[1]);
        if (!(I > 0)) continue;
        const w = I * sa * dal * dpsi, k = ip * NAL + ia;
        Wg[k] = w; Hg[k] = w * hv[0]; Vg[k] = w * hv[1];
        PsiW[ip] += w; totW += w;
      }
    }
    const psiCum = new Float64Array(NPSI + 1);
    for (let ip = 0; ip < NPSI; ip++) psiCum[ip + 1] = psiCum[ip] + PsiW[ip];
    const psiCuts = [0];
    for (let q = 1; q < NQ; q++) {
      const target = totW * q / NQ;
      let lo = psiCuts[q - 1], hi = NPSI;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (psiCum[m] < target) lo = m; else hi = m; }
      psiCuts.push(Math.min(NPSI, Math.max(psiCuts[q - 1] + 1, hi)));
    }
    psiCuts.push(NPSI);
    const tgtCols = [];
    for (let q = 0; q < NQ; q++) {
      const i0 = psiCuts[q], i1 = psiCuts[q + 1];
      const cw = new Float64Array(NAL), ch = new Float64Array(NAL), cv = new Float64Array(NAL);
      let colW = 0;
      for (let ip = i0; ip < i1; ip++) for (let ia = 0; ia < NAL; ia++) { const k = ip * NAL + ia; cw[ia] += Wg[k]; ch[ia] += Hg[k]; cv[ia] += Vg[k]; colW += Wg[k]; }
      const cuts = [0];
      const cumW = new Float64Array(NAL + 1); for (let ia = 0; ia < NAL; ia++) cumW[ia + 1] = cumW[ia] + cw[ia];
      for (let r = 1; r < NP; r++) {
        const target = colW * r / NP;
        let lo = cuts[r - 1], hi = NAL;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cumW[m] < target) lo = m; else hi = m; }
        cuts.push(Math.min(NAL, Math.max(cuts[r - 1] + 1, hi)));
      }
      cuts.push(NAL);
      const rows = [];
      for (let r = 0; r < NP; r++) {
        const j0 = cuts[r], j1 = cuts[r + 1];
        let Wc = 0, Hc = 0, Vc = 0;
        for (let ia = j0; ia < j1; ia++) { Wc += cw[ia]; Hc += ch[ia]; Vc += cv[ia]; }
        rows.push(Wc > 0 ? { h: Hc / Wc, v: Vc / Wc, w: Wc } : { h: 0, v: -1, w: 0 });
      }
      tgtCols.push(rows);
    }

    const dphi = Math.PI / NQ;
    const topCols = [], botCols = [];
    for (let j = 0; j < NQ; j++) {
      const top = [], bot = [];
      for (let r = 0; r < NTOP; r++) {
        const p0 = r / NTOP, p1 = (r + 1) / NTOP;
        const th0 = thOfP(p0), th1 = thOfP(p1);
        top.push({ th0, th1, ph0: j * dphi, ph1: (j + 1) * dphi });
        bot.push({ th0, th1, ph0: Math.PI + j * dphi, ph1: Math.PI + (j + 1) * dphi });
      }
      topCols.push(top); botCols.push(bot);
    }

    const envT = (u) => { const r = Geo.envInterval(env, S, u); return r[1] > 0 ? r[1] : 0; };
    // choose focal length of the common paraboloid shell so it fits inside the envelope in every direction
    let fMain = Infinity;
    for (let it = 0; it <= 20; it++) for (let ip = 0; ip < 24; ip++) {
      const th = TH0 + (TH1 - TH0) * it / 20, ph = 2 * Math.PI * (ip + 0.5) / 24;
      const te = envT(dirTP(th, ph));
      if (te > 0) fMain = Math.min(fMain, 0.88 * te * (1 - Math.cos(th)) / 2);
    }
    if (!(fMain > keep * 1.15)) fMain = Math.max(keep * 1.2, fMain || 0);
    const inside = (p, f) => Geo.envInside(env, p, f === undefined ? 1e-7 : f);
    function buildFacet(scell, hAim, vAim, id, scaleOverride, useParab) {
      const thC0 = (scell.th0 + scell.th1) / 2;
      const scale = scaleOverride !== undefined ? scaleOverride : 0.90;
      const thm = 0.5 * (scell.th0 + scell.th1), phm = 0.5 * (scell.ph0 + scell.ph1);
      const uc = dirTP(thm, phm);
      const dout = FF.dirOf(hAim, vAim, 'A');
      const udc = V.dot(uc, dout);
      if (1 - udc < 0.06) return null;
      const cornerDirs = [[scell.th0, scell.ph0], [scell.th0, scell.ph1], [scell.th1, scell.ph1], [scell.th1, scell.ph0]].map(([t, p]) => dirTP(t, p));
      const mids = [dirTP(thm, scell.ph0), dirTP(thm, scell.ph1), dirTP(scell.th0, phm), dirTP(scell.th1, phm)];
      let rmax = Infinity, rRatioMin = Infinity;
      for (const u of [uc, ...cornerDirs, ...mids]) {
        const den = 1 - V.dot(u, dout); if (den <= 1e-4) { rmax = 0; break; }
        const ratio = (1 - udc) / den;
        rRatioMin = Math.min(rRatioMin, ratio);
        const te = envT(u); if (!(te > 0)) { rmax = 0; break; }
        rmax = Math.min(rmax, scale * te / ratio);
      }
      if (useParab) rmax = Math.min(rmax, 2 * fMain / (1 - Math.cos(thC0)));
      if (!(rmax > 0)) return null;
      const rmin = (keep * 1.08) / rRatioMin; if (rmax < rmin) return null;
      const rc = rmax, P = V.madd(S, uc, rc);
      if (!inside(P) || V.dist(P, S) < keep * 1.05) return null;
      const Z = V.madd(P, dout, 1e6), cq = Geo.facetQuadric(P, S, Z, Infinity);
      const pts3 = [];
      for (const u of cornerDirs) {
        const roots = Geo.quadricRay(cq.A, cq.b, P, S, u).filter((t) => t > 0); if (!roots.length) return null;
        const te = envT(u), t = roots.reduce((m, x) => (Math.abs(x - te) < Math.abs(m - te) ? x : m), roots[0]);
        const p = V.madd(S, u, t);
        if (!inside(p, 1e-7) || V.dist(p, S) < keep * 1.02) return null;
        pts3.push(p);
      }
      const n = V.norm(V.add(V.mul(uc, -1), dout));
      const Rm = (v) => { const d = V.dot(v, n); return [v[0] - 2 * d * n[0], v[1] - 2 * d * n[1], v[2] - 2 * d * n[2]]; };
      const H = hAim * DEG, Vv = vAim * DEG;
      const ev = [-Math.sin(Vv) * Math.cos(H), Math.sin(Vv) * Math.sin(H), Math.cos(Vv)];
      const c0 = Rm(ev), c = V.sub(c0, V.mul(uc, V.dot(uc, c0)));
      const cx = c[0], cperp = Math.sqrt(Math.max(0, V.dot(c, c) - cx * cx));
      const dv = ((Math.abs(cx) * Ls / 2 + Rs * cperp) / rc) * R2D;
      return { P, Z, cq, pts3, rc, dv, dout, uc };
    }

    const surfaces = [];
    let skipped = 0, minR = 1e9, maxR = 0;
    for (let q = 0; q < NQ; q++) {
      const rows = tgtCols[q];
      // pool 8 source cells for this target column: top col j=8-q and bottom col j=q, 4 theta rows each
      const pool = [];
      for (let r = 0; r < NTOP; r++) {
        pool.push({ cell: topCols[NQ - 1 - q][r], top: true });
        pool.push({ cell: botCols[q][r], top: false });
      }
      // score quality: far + weak curvature + top bonus
      for (const e of pool) {
        const c = e.cell, th = 0.5 * (c.th0 + c.th1), ph = 0.5 * (c.ph0 + c.ph1);
        const u = dirTP(th, ph);
        const r = envT(u);
        e.q = r * (1 - u[0] + 0.15 * u[2]);
      }
      pool.sort((a, b) => b.q - a.q);
      for (let r = 0; r < NP; r++) {
        if (surfaces.length >= NMAX) break;
        const tcell = rows[r];
        if (!tcell || !(tcell.w > 0)) { skipped++; continue; }
        const scell = pool[r].cell;
        const hA = tcell.h;
        let vA = Math.min(tcell.v, VCUT - 0.55);
        let f = buildFacet(scell, hA, vA, 'A' + (q * NP + r), 0.90, true);
        if (!f) { skipped++; continue; }
        const vClamp = Math.min(tcell.v, VCUT - f.dv * 0.95 - 0.03);
        if (vClamp !== vA) { const f2 = buildFacet(scell, hA, vClamp, 'A' + (q * NP + r), 0.90, true); if (f2) f = f2; }
        minR = Math.min(minR, f.rc); maxR = Math.max(maxR, f.rc);
        surfaces.push({ type: 'facet', id: 'A' + (q * NP + r), group: 'A', P: f.P, S0: S.slice(), Z: f.Z, flat: false, di: 1e308,
          clip: { kind: 'poly', pts3: f.pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
          info: { h: hA, v: Math.min(tcell.v, VCUT - f.dv * 0.95 - 0.03), r: f.rc } });
      }
    }

    const COEF = 50;
    const shelfAims = [
      // 1.5U right zone: three overlapping compact patches
      { h: 1.25, v: 1.5, w: 0.12 }, { h: 2.0, v: 1.5, w: 0.20 }, { h: 2.75, v: 1.5, w: 0.12 },
      // near-horizon rows: side-meridian cells so axial filament makes almost no vertical spill
      { h: -4.0, v: 0.0, w: 0.12, side: true, th: 35 * DEG },
      { h: -8.0, v: 0.0, w: 0.10, side: true, th: 108 * DEG },
      // 0.5U right minimum (h 1..3)
      { h: 1.0, v: 0.5, w: 0.48 }, { h: 1.65, v: 0.5, w: 0.38 }, { h: 2.3, v: 0.5, w: 0.32 }, { h: 2.95, v: 0.5, w: 0.28 },
      // upper required points
      { h: 8.0, v: 4.0, w: 0.30 }, { h: -8.0, v: 4.0, w: 0.30 }, { h: -4.0, v: 2.0, w: 0.30 },
      // foreground fill
      { h: -12.0, v: -3.5, w: 0.30 }, { h: -8.0, v: -3.5, w: 0.30 }, { h: -4.0, v: -3.5, w: 0.30 },
      { h: 0.0, v: -3.5, w: 0.30 }, { h: 4.0, v: -3.5, w: 0.30 }, { h: 8.0, v: -3.5, w: 0.30 },
      { h: 12.0, v: -3.5, w: 0.30 },
      { h: -20.0, v: -4.0, w: 0.30 }, { h: 20.0, v: -4.0, w: 0.30 },
      { h: -4.4, v: -0.8, w: 1.5, strip: true, side: true, th: 58 * DEG, phOff: -9 * DEG, dph: 6 * DEG },
      { h: -3.1, v: -0.8, w: 1.5, strip: true, side: true, th: 58 * DEG, phOff: -3 * DEG, dph: 6 * DEG },
      { h: -1.8, v: -0.8, w: 1.5, strip: true, side: true, th: 58 * DEG, phOff: 3 * DEG, dph: 6 * DEG },
      { h: -0.5, v: -0.8, w: 1.5, strip: true, side: true, th: 58 * DEG, phOff: 9 * DEG, dph: 6 * DEG }
    ];
    const M = shelfAims.length;
    let nShelf = 0;
    for (let k = 0; k < M && surfaces.length < NMAX; k++) {
      const ent = shelfAims[k], hA = ent.h, wLm = ent.w; let vA = ent.v;
      let cell;
      const Ival = RF.Source.intensity(src, 45 * DEG);
      if (ent.side) {
        const thc = ent.th, phc = (hA < 0 ? 0 : Math.PI) + (ent.phOff || 0);
        const dOm = wLm * sTot / (Math.max(1e-9, src.power) * Math.max(1e-9, Ival));
        const sinth = Math.max(0.2, Math.sin(thc));
        const dph = ent.dph || 1.2 * DEG;
        const dth = Math.max(dph, dOm / (sinth * dph));
        cell = { th0: thc - dth / 2, th1: thc + dth / 2, ph0: phc - dph / 2, ph1: phc + dph / 2 };
      } else {
        const phc = 2 * Math.PI * (k + 0.3) / 21;
        const thc = (48 + ((k % 3) - 1) * 3) * DEG;
        const dOm = wLm * sTot / (Math.max(1e-9, src.power) * Math.max(1e-9, Ival));
        const sinth = Math.max(0.2, Math.sin(thc));
        const dth = Math.sqrt(dOm / sinth), dph = dOm / (sinth * dth);
        cell = { th0: thc - dth / 2, th1: thc + dth / 2, ph0: phc - dph / 2, ph1: phc + dph / 2 };
      }
      if (ent.strip) {
        const ucs = dirTP(0.5 * (cell.th0 + cell.th1), 0.5 * (cell.ph0 + cell.ph1));
        const rEst = 0.88 * envT(ucs);
        vA += COEF * (1 / 78 - 1 / Math.max(20, rEst));
      }
      const f = buildFacet(cell, hA, vA, 'S' + k, 0.88);
      nShelf++;
      if (!f) { skipped++; continue; }
      surfaces.push({ type: 'facet', id: 'S' + k, group: 'A', P: f.P, S0: S.slice(), Z: f.Z, flat: false, di: 1e308,
        clip: { kind: 'poly', pts3: f.pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
        info: { h: hA, v: vA, r: f.rc, shelf: true, w: wLm } });
    }
    // absorbing annulus around the fixed bulb cap: catches direct forward filament rays that graze past the cap
    const capS = (input.fixed || []).find((z) => z.id === 'Mcap');
    if (capS && capS.clip && capS.clip.kind === 'disc') {
      const refB = V.inPlane([1, 0, 0], [0, 0, 1]);
      const zcap = capS.P[0] - S[0], r0 = capS.clip.r + 0.02;
      let r1 = capS.clip.r * 2.1;
      // shrink the ring until its rim is inside the envelope and clear of the bulb keep-out
      while (r1 > r0 + 0.15) {
        let ok = true;
        for (let ia = 0; ia < 8 && ok; ia++) {
          const a = ia * Math.PI / 4, p = [S[0] + zcap, S[1] + r1 * Math.cos(a), S[2] + r1 * Math.sin(a)];
          if (!Geo.envInside(env, p, 1e-7) || V.dist(p, S) < keep * 1.02) ok = false;
        }
        if (ok) break; r1 *= 0.85;
      }
      if (zcap > 0 && r1 > r0 + 0.1 && V.dist([S[0] + zcap, S[1], S[2]], S) > keep * 1.02) surfaces.push({ type: 'rev', id: 'Baffle', group: 'L', O: S.slice(), W: [1, 0, 0], ref: refB,
        seg: { kind: 'line', z0: zcap, z1: zcap, r0, r1 }, front: 1, optics: { interaction: 'absorb' } });
    }
    return { surfaces, notes: ['r37-lb2v main=' + (NQ * NP) + ' shelf=' + nShelf + ' placed=' + surfaces.length + ' skip=' + skipped + ' capFlux=' + capFlux.toFixed(0) + ' idesLm=' + totW.toFixed(0) + ' f=' + fMain.toFixed(1) + ' r=' + minR.toFixed(0) + '..' + maxR.toFixed(0)] };
  }
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
