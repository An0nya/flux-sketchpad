/* Flux headlamp bench: museember11-hl-v15-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-museember11-hl-v15-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — faceted free-form reflector for a single-filament halogen bulb (axial filament, +x).
 *
 * Design ideas (see solvers/NOTES.md):
 *  - Facets live on a paraboloid bowl (focus = filament centre) truncated to the envelope; each facet is an
 *    exact paraboloid patch (di = Infinity) collimating the filament centre to its aim direction, clipped by
 *    the source-direction cell it serves (so the bowl covers the bulb's solid angle with no gaps from the centre).
 *  - The filament is 4-5 mm long along x and only ~1.4 mm across: a facet's far-field tile (image of the
 *    filament) is very anisotropic and depends on where the facet sits.  Facets above/below the bulb smear
 *    the filament length into V (useless for a cut-off); facets to the sides smear it into H (harmless for a
 *    horizontal cut-off) and keep V sharp.  So every facet's tile covariance is measured by sampling rays
 *    (skin points x aperture points, exact quadric normals) and facets are ASSIGNED to pattern regions by a
 *    greedy kernel fit: sharp-in-V facets go to the cut-off edge and the hot spot, blurry facets to broad
 *    foreground / glow.  The kernel mean offset per facet (skin-weighting) is corrected in the aim.
 *  - The target pattern is an absolute-cd FMVSS LB2V shape (hot spot under the elbow, wide shoulder just
 *    below the cut-off for bend reach, side lobes, foreground, and a dim glow above the cut-off for the
 *    overhead-sign rows), scaled to the flux the facets actually capture in this envelope.
 *  - A few analytic correction rounds: predict the far field from the placed facets' kernels, compare with
 *    input.spec rows (with robustness margins for bulb tolerance / ray noise), boost/cut the target locally,
 *    re-assign, and re-centre the pattern so the predicted cut-off sits on the aim line (the judge re-aims
 *    by the cut-off, so a soft-edge bias would otherwise shift the whole pattern relative to the rows).
 * Deterministic: fixed grids, fixed sampling, no clock, no randomness.
 */
RF.Solvers.register({
  id: 'filament-reflector', name: 'Filament reflector (FMVSS low beam)', version: '1.0', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
  ],
  solve(input, settings, tools) {
    const V = RF.V, Geo = RF.Geo;
    const D2R = Math.PI / 180, R2D = 180 / Math.PI;
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const src = input.source, S = src.pos.slice();
    const a = V.norm(src.axis && V.len(src.axis) > 0 ? src.axis : [1, 0, 0]);   // filament axis
    const fr = RF.Source.frame(src);
    const conv = (input.spec && input.spec.conv) || 'A';
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const env = input.envelope, keepOut = env.keepOut || 0;
    const budget = Math.max(1, (input.limits && input.limits.maxFacets) || 100);
    const notes = [];

    // ---- shrunk envelope for our own placement checks (verify samples the real surface between corners)
    const minHalf = Math.min(env.half[0], env.half[1], env.half[2]);
    const mEnv = Math.min(0.9, 0.03 * minHalf);
    const envS = { shape: env.shape, center: env.center.slice(), half: env.half.map((h) => Math.max(1, h - mEnv)), axis: env.axis };
    const insideS = (p) => Geo.envInside(envS, p, 0);
    const rEnv = (dir) => { const iv = Geo.envInterval(env, S, dir); return iv && iv[1] > 0 ? iv[1] : 0; };

    // ---- bulb cap / fixed absorbing discs (input.fixed): rays that hit them carry no flux to a facet
    const caps = [];
    for (const f of (input.fixed || [])) {
      if (f && f.clip && f.clip.kind === 'disc' && f.optics && f.optics.interaction === 'absorb' && f.P && f.n)
        caps.push({ P: f.P.slice(), n: V.norm(f.n), r: f.clip.r });
    }
    const blocked = (u) => {
      for (const c of caps) {
        const den = V.dot(u, c.n); if (Math.abs(den) < 1e-9) continue;
        const t = V.dot(V.sub(c.P, S), c.n) / den; if (!(t > 0)) continue;
        if (V.dist(V.madd(S, u, t), c.P) <= c.r) return true;
      }
      return false;
    };

    // ---- frame around the filament axis: psi = 0 at world-up, increasing toward world-left (+y when a = +x)
    let eUp = V.sub([0, 0, 1], V.mul(a, a[2])); if (V.len(eUp) < 1e-6) eUp = V.sub([0, 1, 0], V.mul(a, a[1]));
    eUp = V.norm(eUp);
    const eLeft = V.norm(V.cross(eUp, a));
    // direction from the filament at polar angle alpha from -a, azimuth psi
    const dirAP = (al, ps) => {
      const sa = Math.sin(al);
      return V.add(V.add(V.mul(a, -Math.cos(al)), V.mul(eLeft, sa * Math.sin(ps))), V.mul(eUp, sa * Math.cos(ps)));
    };

    // ---- bowl focal length: vertex a little in front of the back wall
    const dBack = rEnv(V.mul(a, -1)) || minHalf;
    const fb = clamp(1.55 * dBack, 16, 75); // paraboloid parameter; truncated to the envelope everywhere, so facets sit far from the bulb (small tiles) except where the back wall limits
    const rBowl = (al) => 2 * fb / (1 + Math.cos(al));

    // ---- facet cells in source-direction space
    function genCells(dAlDeg, dPsi) {
      const cells = [];
      const aPole = 9 * D2R;
      { // pole disc (directly behind the bulb)
        const u = V.mul(a, -1), re = rEnv(u), r = Math.min(fb, 0.96 * re);
        if (r > keepOut + 1.2) cells.push({ pole: true, aLo: 0, aHi: aPole, pLo: 0, pHi: 2 * Math.PI, u, r, ring: 0, j: 0, npsi: 1, pmid: 0 });
      }
      const aMax = 135 * D2R;
      let ring = 0;
      for (let alo = aPole; alo < aMax - 1e-9; alo += dAlDeg * D2R) {
        ring++;
        const ahi = Math.min(aMax, alo + dAlDeg * D2R), amid = 0.5 * (alo + ahi);
        const npsi = clamp(Math.round(2 * Math.PI * Math.sin(amid) / dPsi), 6, 26);
        for (let j = 0; j < npsi; j++) {
          const plo = j * 2 * Math.PI / npsi, phi = (j + 1) * 2 * Math.PI / npsi, pmid = 0.5 * (plo + phi);
          const u = dirAP(amid, pmid), re = rEnv(u);
          if (!(re > keepOut + 3)) continue;
          const r = Math.min(rBowl(amid), 0.96 * re);
          if (r < keepOut + 1.2) continue;
          cells.push({ pole: false, aLo: alo, aHi: ahi, pLo: plo, pHi: phi, u, r, ring, j, npsi, pmid });
        }
      }
      return cells;
    }
    let dAl = 14, dPsi = 0.48, cells = genCells(dAl, dPsi);
    for (let it = 0; it < 12 && cells.length; it++) {
      if (cells.length > budget) { dPsi *= 1.13; dAl *= 1.05; }
      else if (cells.length < 0.90 * budget) { dPsi *= 0.90; dAl *= 0.97; }
      else break;
      cells = genCells(dAl, dPsi);
    }
    // flux per cell (source intensity integrated over the cell, cap-blocked samples dropped)
    for (const c of cells) {
      const dirs = [];
      if (c.pole) {
        dirs.push(dirAP(0, 0), dirAP(c.aHi * 0.5, 0));
        for (let k = 0; k < 4; k++) dirs.push(dirAP(c.aHi, k * Math.PI / 2));
      } else {
        dirs.push(c.u, dirAP(c.aLo, c.pLo), dirAP(c.aLo, c.pHi), dirAP(c.aHi, c.pLo), dirAP(c.aHi, c.pHi));
      }
      let Isum = 0;
      for (const u of dirs) Isum += blocked(u) ? 0 : RF.Solver.intensityToward(src, fr, u);
      const Om = c.pole ? 2 * Math.PI * (1 - Math.cos(c.aHi)) : (c.pHi - c.pLo) * (Math.cos(c.aLo) - Math.cos(c.aHi));
      c.Om = Om; c.w = Isum / dirs.length * Om * refl * (src.power / RF.Source.totalIntegral(src)); // lumens (intensityToward is in projected-area units)
    }
    cells = cells.filter((c) => c.w > 0.02);
    if (cells.length > budget) { // keep the highest-flux cells (deterministic)
      cells.sort((x, y) => y.w - x.w || x.u[0] - y.u[0] || x.u[1] - y.u[1] || x.u[2] - y.u[2]);
      cells = cells.slice(0, budget);
    }
    cells.forEach((c, i) => { c.idx = i; c.P = V.madd(S, c.u, c.r); });
    // source-space neighbours (for a smooth aim field): previous azimuth in the ring, nearest in the ring outside
    for (const c of cells) {
      c.nbrs = [];
      if (!c.pole) {
        const prev = cells.find((x) => x.ring === c.ring && x.j === (c.j - 1 + c.npsi) % c.npsi);
        if (prev) c.nbrs.push(prev.idx);
        let bo = null, bd = 1e9;
        for (const x of cells) {
          if (x.ring !== c.ring + 1) continue;
          let d = Math.abs(x.pmid - c.pmid); d = Math.min(d, 2 * Math.PI - d);
          if (d < bd) { bd = d; bo = x; }
        }
        if (bo) c.nbrs.push(bo.idx);
      } else {
        const inner = cells.filter((x) => x.ring === 1);
        if (inner.length) c.nbrs.push(inner[0].idx);
      }
    }
    if (!cells.length) return { surfaces: [], notes: ['no facet cell fits the envelope'] };

    // ---- quadric helpers
    const quadNormal = (fq, X, P) => {
      const d = V.sub(X, P), A = fq.A;
      let g = [2 * (A[0] * d[0] + A[1] * d[1] + A[2] * d[2]) + fq.b[0],
               2 * (A[3] * d[0] + A[4] * d[1] + A[5] * d[2]) + fq.b[1],
               2 * (A[6] * d[0] + A[7] * d[1] + A[8] * d[2]) + fq.b[2]];
      g = V.norm(g); if (V.dot(g, fq.n) < 0) g = V.neg(g); return g;
    };
    const quadHit = (fq, P, dir) => {
      const den = V.dot(fq.n, dir); if (den > -0.02) return null;
      const tFlat = V.dot(fq.n, V.sub(P, S)) / den; if (!(tFlat > 0)) return null;
      const roots = Geo.quadricRay(fq.A, fq.b, P, S, dir).filter((t) => t > 0);
      if (!roots.length) return null;
      let t = roots[0]; for (const r of roots) if (Math.abs(r - tFlat) < Math.abs(t - tFlat)) t = r;
      if (t < 0.3 * tFlat || t > 3 * tFlat) return null;
      return V.madd(S, dir, t);
    };

    // ---- source skin samples (for tile measurement)
    const skin = [];
    if (src.kind === 'volume' && src.shape === 'cylinder') {
      const L = src.length || 4, R = src.radius || 0.7;
      for (const hf of [-0.42, -0.21, 0, 0.21, 0.42]) for (let k = 0; k < 12; k++) {
        const th = k * Math.PI / 6, nn = V.add(V.mul(fr.u, Math.cos(th)), V.mul(fr.v, Math.sin(th)));
        skin.push({ q: V.add(V.add(S, V.mul(fr.a, hf * L)), V.mul(nn, R)), n: nn, w: 1 });
      }
      for (const sg of [1, -1]) {
        skin.push({ q: V.add(S, V.mul(fr.a, sg * L / 2)), n: V.mul(fr.a, sg), w: 0.6 });
        for (let k = 0; k < 8; k++) {
          const th = k * Math.PI / 4, nn = V.add(V.mul(fr.u, Math.cos(th) * 0.6), V.mul(fr.v, Math.sin(th) * 0.6));
          skin.push({ q: V.add(V.add(S, V.mul(fr.a, sg * L / 2)), V.mul(nn, R)), n: V.mul(fr.a, sg), w: 0.6 });
        }
      }
    } else { // generic: points through the bounding cylinder, normal toward the point's outside
      const L = src.length || 4, R = src.radius || 1;
      for (const hf of [-0.4, -0.2, 0, 0.2, 0.4]) for (let k = 0; k < 8; k++) {
        const th = k * Math.PI / 4, nn = V.add(V.mul(fr.u, Math.cos(th)), V.mul(fr.v, Math.sin(th)));
        for (const rf of [0.45, 0.9]) {
          const q = V.add(V.add(S, V.mul(fr.a, hf * L)), V.mul(nn, R * rf));
          skin.push({ q, n: V.norm(V.sub(q, S)), w: 1 });
        }
      }
    }

    // ---- per-facet tile measurement: sample rays (skin points x aperture points on the facet quadric
    // for a given design aim direction and image distance), weighted by skin emission cosine.
    // Returns the tile covariance (deg^2 in H,V) and mean offset (actual - design aim).
    function measureTile(c, P, Dd, di) {
      const fq0 = Geo.facetQuadric(P, S, V.madd(P, Dd, 1000), di);
      const adirs = [];
      if (c.pole) {
        adirs.push(dirAP(0, 0));
        for (let k = 0; k < 4; k++) adirs.push(dirAP(c.aHi * 0.55, k * Math.PI / 2));
        for (let k = 0; k < 4; k++) adirs.push(dirAP(c.aHi * 0.92, k * Math.PI / 2 + Math.PI / 4));
      } else {
        for (const fa of [0.18, 0.5, 0.82]) for (const fp of [0.18, 0.5, 0.82])
          adirs.push(dirAP(c.aLo + (c.aHi - c.aLo) * fa, c.pLo + (c.pHi - c.pLo) * fp));
      }
      let W = 0, mh = 0, mv = 0, chh = 0, chv = 0, cvv = 0;
      for (const u of adirs) {
        const X = quadHit(fq0, P, u); if (!X) continue;
        const nX = quadNormal(fq0, X, P);
        for (const sp of skin) {
          const din = V.norm(V.sub(X, sp.q));
          const ce = V.dot(sp.n, din); if (ce <= 0.03) continue;
          const dout = V.reflect(din, nX); if (dout[0] <= 0.15) continue;
          const hv = RF.FarField.hvOf(dout, conv); if (!isFinite(hv[0]) || !isFinite(hv[1])) continue;
          const wt = ce * sp.w;
          W += wt; mh += wt * hv[0]; mv += wt * hv[1]; chh += wt * hv[0] * hv[0]; chv += wt * hv[0] * hv[1]; cvv += wt * hv[1] * hv[1];
        }
      }
      if (!(W > 0)) return null;
      mh /= W; mv /= W;
      const cov = [Math.max(0.0144, chh / W - mh * mh + 0.0144), clamp(chv / W - mh * mv, -9, 9), Math.max(0.0144, cvv / W - mv * mv + 0.0144)];
      const lim = 0.95 * Math.sqrt(cov[0] * cov[2]); cov[1] = clamp(cov[1], -lim, lim);
      const hvD = RF.FarField.hvOf(Dd, conv);
      return { cov, dMean: [clamp(mh - hvD[0], -2.5, 2.5), clamp(mv - hvD[1], -2.5, 2.5)] };
    }
    const D0 = [1, 0, 0];
    for (const c of cells) {
      const m = measureTile(c, c.P, D0, 1e308);
      if (m) { c.cov = m.cov; c.dMean = m.dMean; } else { c.cov = [9, 0, 9]; c.dMean = [0, 0]; }
      c.cov0 = c.cov.slice(); c.predOff = [0, 0];
      const det = Math.max(1e-9, c.cov[0] * c.cov[2] - c.cov[1] * c.cov[1]);
      c.peak = c.w * (180 / Math.PI) ** 2 / (2 * Math.PI * Math.sqrt(det));
    }

    // ---- target pattern grid (degrees) and the designed absolute pattern
    const NH = 137, NV = 73, H0g = -34, V0g = -11, dH = 0.5, dV = 0.25;
    const gH = (i) => H0g + i * dH, gV = (j) => V0g + j * dV;
    const cellOm = []; for (let j = 0; j < NV; j++) cellOm.push(dH * D2R * dV * D2R * Math.cos(gV(j) * D2R));
    const cutoffC = (H) => H <= 0 ? -0.4 : H < 1.2 ? -0.4 + 1.3 * H / 1.2 : 0.9;
    const gA = (x, c, sUp, sDown) => { const s = x > c ? sUp : sDown, t = (x - c) / s; return Math.exp(-t * t); };
    function IdesParts(H, V) { // [fixed (hot+glow, absolute-cd limited), broad (scales with captured flux)]
      const C = cutoffC(H);
      if (V > C) return [750 * Math.exp(-(((V - 2.1) / 2.2) ** 2)) * Math.exp(-((H / 11) ** 2)), 0];
      const main = 6500 * Math.exp(-(((H - 0.5) / 16) ** 2)) * gA(V, -1.7, 1.0, 2.0);
      const side = 3200 * (Math.exp(-(((H - 14) / 9) ** 2)) + Math.exp(-(((H + 14) / 9) ** 2))) * gA(V, -2.0, 1.7, 2.2);
      const fg = 1800 * Math.exp(-((H / 26) ** 2)) * gA(V, -2.8, 2.0, 3.0);
      const hot = 22500 * Math.exp(-(((H - 2.0) / 2.4) ** 2)) * gA(V, -1.4, 1.05, 1.3);
      const sh = 2100 * Math.exp(-(((H + 7) / 14) ** 2)) * gA(V, -0.9, 0.95, 1.6);
      const dump = Math.exp(-((H / 30) ** 2)) * gA(V, -3.4, 2.4, 3.4); // wide/deep sink for excess captured flux (uncapped area)
      return [hot, main + side + fg + sh, dump];
    }
    let Ides0 = new Float64Array(NH * NV);
    {
      const iFixed = new Float64Array(NH * NV), iBroad = new Float64Array(NH * NV), iDump = new Float64Array(NH * NV);
      for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) { const p = IdesParts(gH(i), gV(j)); iFixed[j * NH + i] = p[0]; iBroad[j * NH + i] = p[1]; iDump[j * NH + i] = p[2] || 0; }
      let Ff = 0, Fb = 0, Fd = 0;
      for (let idx = 0; idx < Ides0.length; idx++) { const om = cellOm[(idx / NH) | 0]; Ff += iFixed[idx] * om; Fb += iBroad[idx] * om; Fd += iDump[idx] * om; }
      const Fcap0 = cells.reduce((s, c) => s + c.w, 0);
      const sb = clamp((Fcap0 * 0.99 - Ff) / Math.max(Fb, 1), 0.5, 1.35);
      const dumpAmp = Fd > 0 ? Math.max(0, Fcap0 * 0.99 - Ff - sb * Fb) / Fd : 0;
      for (let idx = 0; idx < Ides0.length; idx++) Ides0[idx] = iFixed[idx] + sb * iBroad[idx] + dumpAmp * iDump[idx];
      notes.push('pattern sb ' + sb.toFixed(2) + ' dumpAmp ' + Math.round(dumpAmp) + ' Ffixed ' + Math.round(Ff) + ' FbroadNom ' + Math.round(Fb) + ' Fcap ' + Math.round(Fcap0));
    }
    // dilated support (candidate aims live a little outside the painted area too)
    const support = new Uint8Array(NH * NV);
    for (let idx = 0; idx < Ides0.length; idx++) if (Ides0[idx] > 50) support[idx] = 1;
    const dil = new Uint8Array(support);
    for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
      if (!support[j * NH + i]) continue;
      for (let dj = -4; dj <= 4; dj++) for (let di = -3; di <= 3; di++) {
        const ii = i + di, jj = j + dj; if (ii >= 0 && ii < NH && jj >= 0 && jj < NV) dil[jj * NH + ii] = 1;
      }
    }

    // kernel offset lists per facet (grid steps, pdf per steradian).  The filament image is flat-topped with
    // finite support (projection of a uniform cylinder), not Gaussian: use exp(-0.5*m2^1.75) super-Gaussian
    // with the same covariance (scale factors for exponent 1.75 in m2: variance match 2.247, integral 0.663).
    function buildOffsets(c) {
      const cov = c.cov, det = Math.max(1e-9, cov[0] * cov[2] - cov[1] * cov[1]);
      const inv = [cov[2] / det, -cov[1] / det, cov[0] / det];
      const bH = clamp(Math.ceil(3.4 * Math.sqrt(cov[0]) / dH), 1, 34), bV = clamp(Math.ceil(3.4 * Math.sqrt(cov[2]) / dV), 1, 44);
      const offs = [];
      for (let dj = -bV; dj <= bV; dj++) for (let di = -bH; di <= bH; di++) {
        const x = di * dH, y = dj * dV;
        const m2 = inv[0] * x * x + 2 * inv[1] * x * y + inv[2] * y * y;
        if (m2 > 12) continue;
        offs.push({ di, dj, k: Math.exp(-0.5 * Math.pow(m2 / 2.247, 1.75)) / (2 * Math.PI * 2.247 * 0.663 * Math.sqrt(det)) * (180 / Math.PI) ** 2 });
      }
      c.offs = offs;
      c.ci = Math.round((c.predOff ? c.predOff[0] : 0) / dH); c.cj = Math.round((c.predOff ? c.predOff[1] : 0) / dV);
    }
    for (const c of cells) buildOffsets(c);

    // candidate aims
    const cand = [];
    for (let i = 0; i < NH; i += 2) for (let j = 0; j < NV; j += 2) {
      const H = gH(i), Vv = gV(j);
      if (Math.abs(H) > 33 || Vv < -10 || Vv > 6.5) continue;
      if (!dil[j * NH + i]) continue;
      cand.push({ ih: i, iv: j, H, V: Vv, D: RF.FarField.dirOf(H, Vv, conv) });
    }
    const fallbackCand = cand.reduce((b, c) => (Math.abs(c.H) + Math.abs(c.V + 1) < Math.abs(b.H) + Math.abs(b.V + 1) ? c : b), cand[0] || { ih: 68, iv: 40, H: 0, V: -1, D: [1, 0, 0] });
    // reserved glow facets: a few blurry mid-ring facets aimed above the cut-off for the overhead-sign rows.
    // (Greedy least-squares will not put a concentrated tile on a 100-cd target; these rows fail otherwise.)
    const glowTargets = [[-8, 4.2], [8, 4.2], [-4, 3.6], [2, 2.0]]; // (-4,3.6) not (-4,2.8): its tail must not lift the H=-3.5 inclination scan edge
    let glowFacets = [];
    {
      // very blurry, low-peak facets: their glow is a smooth low plateau with no edge of its own
      // (a distinct glow blob's top edge can be picked up as "the cut-off" by the judge's aim scan)
      let pool = cells.filter((c) => c.cov[2] > 1.8 && c.w > 5 && c.w < 22 && !c.pole)
        .sort((x, y) => Math.abs(Math.log(x.w / 11)) - Math.abs(Math.log(y.w / 11)) || x.idx - y.idx);
      if (pool.length < 3) pool = cells.filter((c) => c.cov[2] > 1.2 && c.w > 3 && c.w < 30 && !c.pole).sort((x, y) => Math.abs(Math.log(x.w / 11)) - Math.abs(Math.log(y.w / 11)) || x.idx - y.idx);
      const picked = [];
      for (const c of pool) {
        if (picked.length >= glowTargets.length) break;
        if (picked.some((p) => { let d = Math.abs(p.pmid - c.pmid); d = Math.min(d, 2 * Math.PI - d); return d < 0.7; })) continue;
        picked.push(c);
      }
      glowFacets = picked.map((c, i) => ({ idx: c.idx, H: glowTargets[i][0], V: glowTargets[i][1] }));
      if (glowFacets.length) notes.push('glow facets ' + glowFacets.map((g) => g.idx).join(',') + ' peaks ' + picked.map((c) => Math.round(c.peak)).join(','));
    }
    // reserved edge facets: sharp-in-V side facets aimed just below the cut-off at the gradient/inclination
    // scans, so the judge finds one crisp flat edge there (transport alone gives that job to diagonal facets)
    let edgeFacets = [];
    {
      const used = new Set(glowFacets.map((g) => g.idx));
      const pool = cells.filter((c) => !used.has(c.idx) && c.cov[2] < 0.30 && c.r > 38 && c.peak > 3000 && c.peak < 13000 && Math.abs(V.dot(c.u, eLeft)) > 0.55)
        .sort((x, y) => y.peak - x.peak || x.cov[2] - y.cov[2] || x.idx - y.idx);
      const targets = [[-1.5, -0.8], [-2.5, -0.8], [-3.5, -0.8]];
      const picked = [];
      for (const c of pool) {
        if (picked.length >= targets.length) break;
        if (picked.some((p) => { let d = Math.abs(p.pmid - c.pmid); d = Math.min(d, 2 * Math.PI - d); return d < 0.5; })) continue;
        picked.push(c);
      }
      edgeFacets = picked.map((c, i) => ({ idx: c.idx, H: targets[i][0], V: targets[i][1] }));
      if (edgeFacets.length) notes.push('edge facets ' + edgeFacets.map((g) => g.idx).join(',') + ' pk' + picked.map((c) => Math.round(c.peak)).join(',') + ' sV' + picked.map((c) => Math.sqrt(c.cov[2]).toFixed(2)).join(','));
    }
    const reservedFacets = () => glowFacets.concat(edgeFacets);
    const glowIdxSet = new Set(reservedFacets().map((g) => g.idx));

    // ---- transport assignment of facets to pattern cells.
    // Coordinates: facet (py, qz) = (u.eLeft, u.eUp) — the filament-direction components of the facet's
    // source direction.  Columns by qz (facets below the bulb -> left of the pattern, above -> right);
    // within a column, rows by py (right-side facets -> foreground rows, left-side facets -> the cut-off
    // row).  Side facets are the ones whose tile is sharp in V (the filament length smears into H, not V),
    // so the cut-off row lands on sharp tiles and the blurry top/bottom facets land in the broad interior.
    // Sequential equal-flux partition (cf. RF.Solver.partitionZones) keeps the aim field smooth in source
    // space, so neighbouring patches tilt alike and do not steal flux.
    function splitFlux(items, fluxOf, targets) {
      const out = targets.map(() => []);
      let t = 0, acc = 0;
      for (const it of items) {
        let rem = fluxOf(it);
        while (rem > 1e-12) {
          if (t >= targets.length - 1) { out[t].push({ it, f: rem }); rem = 0; break; }
          const room = targets[t] - acc;
          if (rem <= room) { out[t].push({ it, f: rem }); acc += rem; rem = 0; }
          else { if (room > 0) { out[t].push({ it, f: room }); acc += room; rem -= room; } t++; acc = 0; }
        }
      }
      return out;
    }
    function transportAssign(IdesArr, active) {
      let Fdes = 0; for (let idx = 0; idx < IdesArr.length; idx++) Fdes += IdesArr[idx] * cellOm[(idx / NH) | 0];
      let Fcap = 0; for (const c of active) Fcap += c.w;
      const sc = Fdes > 0 ? Fcap / Fdes : 1;
      const Fcell = new Float64Array(NH * NV);
      for (let idx = 0; idx < IdesArr.length; idx++) Fcell[idx] = IdesArr[idx] * sc * cellOm[(idx / NH) | 0];
      for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) if (gV(j) > cutoffC(gH(i)) + 0.05) Fcell[j * NH + i] = 0; // transport facets serve only below the cut-off; reserved facets carry the glow
      const cellByIdx = new Map(cells.map((c) => [c.idx, c]));
      for (const g of reservedFacets()) { // reserved facets already carry their share of the pattern cells
        const c = cellByIdx.get(g.idx); if (!c) continue;
        const ci = Math.round((g.H - H0g) / dH) + c.ci, cj = Math.round((g.V - V0g) / dV) + c.cj;
        for (const o of c.offs) {
          const ii = ci + o.di, jj = cj + o.dj;
          if (ii < 0 || ii >= NH || jj < 0 || jj >= NV) continue;
          const idxx = jj * NH + ii;
          Fcell[idxx] = Math.max(0, Fcell[idxx] - c.w * o.k * cellOm[jj]);
        }
      }
      let Ftot = 0; for (const f of Fcell) Ftot += f;
      if (Ftot > 0) { const rs = Fcap / Ftot; for (let i = 0; i < Fcell.length; i++) Fcell[i] *= rs; }
      const cellsT = [];
      for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) { const f = Fcell[j * NH + i]; if (f > 1e-9) cellsT.push({ H: gH(i), V: gV(j), F: f }); }
      const py = (c) => V.dot(c.u, eLeft), qz = (c) => V.dot(c.u, eUp);
      const ncol = clamp(Math.round(1.3 * Math.sqrt(active.length)), 5, 18);
      const colT = []; for (let k = 0; k < ncol; k++) colT.push(Fcap / ncol);
      const facetCols = splitFlux(active.slice().sort((x, y) => qz(x) - qz(y) || py(x) - py(y) || x.idx - y.idx), (c) => c.w, colT)
        .map((col) => col.map((e) => e.it));
      const targetCols = splitFlux(cellsT.slice().sort((x, y) => x.H - y.H || x.V - y.V), (c) => c.F, colT)
        .map((col) => col.map((e) => ({ H: e.it.H, V: e.it.V, F: e.f })));
      const aims = new Map();
      for (const g of reservedFacets()) aims.set(g.idx, { H: g.H, V: g.V });
      for (let ci2 = 0; ci2 < ncol; ci2++) {
        const facets = facetCols[ci2].slice().sort((x, y) => py(x) - py(y) || qz(x) - qz(y) || x.idx - y.idx);
        if (!facets.length) continue;
        const tcells = targetCols[ci2].slice().sort((x, y) => x.V - y.V || x.H - y.H);
        const zones = splitFlux(tcells, (c) => c.F, facets.map((c) => c.w));
        facets.forEach((c, fi) => {
          const zone = zones[fi];
          let H = 0, Vv = 0, F = 0;
          for (const e of zone) { H += e.it.H * e.f; Vv += e.it.V * e.f; F += e.f; }
          if (F > 0) { H /= F; Vv /= F; } else { H = 0; Vv = -1.5; }
          // blurry-in-V facets must aim well below the cut-off or their tile spills over it
          const C = cutoffC(H), sV = Math.sqrt(c.cov0[2]);
          if (sV > 0.7) Vv = Math.min(Vv, C - Math.max(1.2, 2 * sV));
          aims.set(c.idx, { H, V: Vv });
        });
      }
      return aims;
    }

    // final containment filter: sample the real quadric surface (corners, edge quarters, centre / rim)
    // against the TRUE envelope; drop anything outside (verify scores 0 on any excursion)
    function surfaceOk(surf) {
      const fq = Geo.facetQuadric(surf.P, surf.S0, surf.Z, surf.di);
      const chk = (X) => !!X && Geo.envInside(env, X, -0.002) && V.dist(X, surf.S0) >= keepOut + 0.02;
      if (!chk(surf.P)) return false;
      const cl = surf.clip;
      if (cl.kind === 'poly') {
        const pts = cl.pts3;
        for (let e = 0; e < pts.length; e++) {
          const A = pts[e], B = pts[(e + 1) % pts.length];
          for (const t of [0, 0.25, 0.5, 0.75]) {
            const M = V.add(V.mul(A, 1 - t), V.mul(B, t));
            if (!chk(quadHit(fq, surf.P, V.norm(V.sub(M, surf.S0))))) return false;
          }
        }
        const C = pts.reduce((s, p) => V.add(s, p), [0, 0, 0]);
        if (!chk(quadHit(fq, surf.P, V.norm(V.sub(V.mul(C, 1 / pts.length), surf.S0))))) return false;
      } else if (cl.kind === 'disc') {
        const ex = V.inPlane(fq.n, null), ey = V.cross(fq.n, ex);
        for (let k = 0; k < 16; k++) {
          const th = k * Math.PI / 8;
          const M = V.add(surf.P, V.add(V.mul(ex, Math.cos(th) * cl.r), V.mul(ey, Math.sin(th) * cl.r)));
          if (!chk(quadHit(fq, surf.P, V.norm(V.sub(M, surf.S0))))) return false;
        }
      }
      return true;
    }

    // ---- build facet surfaces for an assignment
    function buildFacets(aims, active) {
      const surfaces = [], placed = [], dropped = [];
      const byIdx = new Map(active.map((c) => [c.idx, c]));
      const todo = [...aims.keys()].sort((a, b) => a - b);
      for (const idx of todo) {
        const c = byIdx.get(idx); if (!c) continue;
        const aim = aims.get(idx);
        const desH = aim.H - c.dMean[0], desV = aim.V - c.dMean[1];
        const D = RF.FarField.dirOf(desH, desV, conv);
        let built = null;
        const cornerScaleList = c.pole ? [1] : [1, 0.7, 0.5];
        outer:
        for (const cs of cornerScaleList) {
          const cdirs = c.pole ? [] : [[c.aLo, c.pLo], [c.aHi, c.pLo], [c.aHi, c.pHi], [c.aLo, c.pHi]].map(([al, ps]) => {
            const u0 = dirAP(al, ps); return V.norm(V.add(V.mul(c.u, 1 - cs), V.mul(u0, cs)));
          });
          for (const shrink of [1, 0.94, 0.88, 0.82, 0.75, 0.68, 0.6, 0.52, 0.45, 0.38, 0.32]) {
            const P = V.madd(S, c.u, c.r * shrink);
            if (V.dist(P, S) < keepOut + 0.35 || !insideS(P)) continue;
            const diC = (c.diDefocus && isFinite(c.diDefocus)) ? c.diDefocus : 1e308;
            const fq = Geo.facetQuadric(P, S, V.madd(P, D, 25000), diC);
            let ok = true, clip = null;
            if (c.pole) {
              const ex = V.inPlane(fq.n, null), ey = V.cross(fq.n, ex);
              let rad = 0; const edgePts = [];
              for (let k = 0; k < 8 && ok; k++) {
                const X = quadHit(fq, P, dirAP(c.aHi * cs, k * Math.PI / 4));
                if (!X || !insideS(X) || V.dist(X, S) < keepOut + 0.35) { ok = false; break; }
                edgePts.push(X);
                const dd = V.sub(X, P); rad = Math.max(rad, Math.hypot(V.dot(dd, ex), V.dot(dd, ey)));
              }
              if (ok) clip = { kind: 'disc', r: rad };
            } else {
              const pts = [];
              for (const u of cdirs) {
                const X = quadHit(fq, P, u);
                if (!X || !insideS(X) || V.dist(X, S) < keepOut + 0.35) { ok = false; break; }
                pts.push(X);
              }
              if (ok) for (let e = 0; e < pts.length && ok; e++) { // quadric bulges past the chord between corners: check edge midpoints too
                const M = V.add(pts[e], pts[(e + 1) % pts.length]); const X = quadHit(fq, P, V.norm(V.sub([M[0] / 2, M[1] / 2, M[2] / 2], S)));
                if (!X || !insideS(X) || V.dist(X, S) < keepOut + 0.35) ok = false;
              }
              if (ok) clip = { kind: 'poly', pts3: pts };
            }
            if (ok) { built = { P, D, clip, di: diC }; break outer; }
          }
        }
        if (!built) { dropped.push(idx); continue; }
        placed.push(idx);
        surfaces.push({
          type: 'facet', id: 'F' + idx, P: built.P, S0: S.slice(), Z: V.madd(built.P, built.D, 25000),
          flat: false, di: built.di, clip: built.clip,
          optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
        });
      }
      return { surfaces, placed, dropped };
    }

    // ---- analytic prediction from placed facets
    function predict(aims, placedSet, active) {
      const pred = new Float64Array(NH * NV);
      const byIdx = new Map(active.map((c) => [c.idx, c]));
      for (const idx of placedSet) {
        const c = byIdx.get(idx), aim = aims.get(idx); if (!c || !aim) continue;
        const ci = Math.round((aim.H - H0g) / dH) + c.ci, cj = Math.round((aim.V - V0g) / dV) + c.cj;
        for (const o of c.offs) {
          const ii = ci + o.di, jj = cj + o.dj;
          if (ii < 0 || ii >= NH || jj < 0 || jj >= NV) continue;
          pred[jj * NH + ii] += c.w * o.k;
        }
      }
      return pred;
    }
    const predAt = (pred, H, Vv) => {
      const fh = clamp((H - H0g) / dH, 0, NH - 1.001), fv = clamp((Vv - V0g) / dV, 0, NV - 1.001);
      const i = Math.floor(fh), j = Math.floor(fv), tx = fh - i, ty = fv - j;
      const a = pred[j * NH + i], b = pred[j * NH + i + 1], c2 = pred[(j + 1) * NH + i], d = pred[(j + 1) * NH + i + 1];
      return a + (b - a) * tx + (c2 - a) * ty + (a - b - c2 + d) * tx * ty;
    };
    const inPoly = (poly, H, Vv) => {
      let inside = false;
      for (let i = 0, jj = poly.length - 1; i < poly.length; jj = i++) {
        const xi = poly[i][0], yi = poly[i][1], xj = poly[jj][0], yj = poly[jj][1];
        if ((yi > Vv) !== (yj > Vv) && H < (xj - xi) * (Vv - yi) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    };
    const marginMin = (m) => m >= 8000 ? 1.55 : m >= 1000 ? 1.7 : m >= 200 ? 2.0 : 2.4;
    const marginMax = (m) => m >= 8000 ? 0.75 : 0.68;
    function scanInfo(pred, H) {
      const col = [];
      for (let j = 0; j < NV; j++) col.push(predAt(pred, H, gV(j)));
      let pb = 0, nb = 0, pa = 0, na = 0;
      for (let j = 0; j < NV; j++) {
        const v = gV(j);
        if (v >= -1.4 && v <= -0.9) { pb += col[j]; nb++; }
        if (v >= 0.2 && v <= 0.7) { pa += col[j]; na++; }
      }
      pb = nb ? pb / nb : 0; pa = na ? pa / na : 0;
      let edge = null, grad = 0;
      if (pb > 10 && pa > 0 && pa < pb) {
        const thr = Math.sqrt(pb * pa);
        for (let j = 0; j < NV - 1; j++) {
          if (gV(j) < -2.2 || gV(j) > 1.2) continue;
          grad = Math.max(grad, Math.log10(Math.max(col[j], 1) / Math.max(col[j + 1], 1)) / (dV / 0.1));
          if (edge === null && col[j] >= thr && col[j + 1] < thr) {
            const t = (Math.log(Math.max(col[j], 1e-9)) - Math.log(thr)) / Math.max(1e-9, Math.log(Math.max(col[j], 1e-9)) - Math.log(Math.max(col[j + 1], 1e-9)));
            edge = gV(j) + t * dV;
          }
        }
      }
      return { edge, grad, pb, pa };
    }
    let lastPenDetail = [];
    function evaluatePred(pred, spec) {
      let pen = 0; lastPenDetail = [];
      const items = (spec && spec.items) || [];
      for (const it of items) {
        if (it.kind === 'point') {
          const pv = predAt(pred, it.h, it.v);
          if (it.min > 0) { const T = it.min * marginMin(it.min); if (pv < T) { const p = ((T - pv) / (T + 50)) ** 2; pen += p; if (p > 0.25) lastPenDetail.push(it.name + ' min pv' + Math.round(pv) + '/' + Math.round(T)); } }
          if (it.max > 0) { const T = it.max * marginMax(it.max); if (pv > T) { const p = ((pv - T) / (T + 50)) ** 2; pen += p; if (p > 0.25) lastPenDetail.push(it.name + ' max pv' + Math.round(pv) + '/' + Math.round(T)); } }
        } else if (it.kind === 'zone' && it.poly) {
          let mn = Infinity, mx = 0, any = false;
          for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
            if (!inPoly(it.poly, gH(i), gV(j))) continue;
            any = true; const pv = pred[j * NH + i]; if (pv < mn) mn = pv; if (pv > mx) mx = pv;
          }
          if (!any) continue;
          if (it.min > 0) { const T = it.min * marginMin(it.min); if (mn < T) { const p = ((T - mn) / (T + 50)) ** 2; pen += p; if (p > 0.25) lastPenDetail.push(it.name + ' znMin pv' + Math.round(mn) + '/' + Math.round(T)); } }
          if (it.max > 0) { const T = it.max * marginMax(it.max); if (mx > T) { const p = ((mx - T) / (T + 50)) ** 2; pen += p; if (p > 0.25) lastPenDetail.push(it.name + ' znMax pv' + Math.round(mx) + '/' + Math.round(T)); } }
        } else if (it.kind === 'gradient') {
          const si = scanInfo(pred, it.h);
          if (si.grad < 0.20) pen += 1.5 * ((0.20 - si.grad) / 0.20) ** 2;
        }
      }
      { const es = [-1.5, -2.5, -3.5].map((h) => scanInfo(pred, h).edge).filter((e) => e !== null && isFinite(e));
        if (es.length === 3) { const sp = Math.max(...es) - Math.min(...es); if (sp > 0.06) { pen += 8 * ((sp - 0.06) / 0.2) ** 2; lastPenDetail.push('incl spread ' + sp.toFixed(2)); } } }
      return pen;
    }
    function blob(arr, H0c, V0c, aH, aV, f) {
      const i0 = Math.max(0, Math.floor((H0c - 2.6 * aH - H0g) / dH)), i1 = Math.min(NH - 1, Math.ceil((H0c + 2.6 * aH - H0g) / dH));
      const j0 = Math.max(0, Math.floor((V0c - 2.6 * aV - V0g) / dV)), j1 = Math.min(NV - 1, Math.ceil((V0c + 2.6 * aV - V0g) / dV));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const wt = Math.exp(-(((gH(i) - H0c) / aH) ** 2) - (((gV(j) - V0c) / aV) ** 2));
        arr[j * NH + i] *= 1 + (f - 1) * wt;
      }
    }
    function applyInclination(out, pred) { // nudge the edge in each scan column toward the centre column's edge
      const sis = [-1.5, -2.5, -3.5].map((h) => ({ h, si: scanInfo(pred, h) }));
      const ce = sis[1].si.edge;
      if (ce !== null && isFinite(ce)) for (const { h, si } of sis) {
        if (si.edge === null || !isFinite(si.edge) || Math.abs(si.edge - ce) <= 0.09) continue;
        const dE = ce - si.edge;
        if (dE > 0) { blob(out, h, si.edge + 0.4, 1.3, 0.55, 1.5); blob(out, h, si.edge - 0.6, 1.3, 0.55, 0.72); }
        else { blob(out, h, si.edge + 0.4, 1.3, 0.55, 0.72); blob(out, h, si.edge - 0.6, 1.3, 0.55, 1.5); }
      }
    }
    function adjustIdes(cur, pred, spec) {
      const out = Float64Array.from(cur);
      const items = (spec && spec.items) || [];
      for (const it of items) {
        if (it.kind === 'point') {
          const pv = predAt(pred, it.h, it.v);
          if (it.min > 0 && it.v <= 1.2) { const T = it.min * marginMin(it.min); if (pv < T) blob(out, it.h, it.v, Math.abs(it.h) > 12 ? 4 : 2.6, it.v > 0 ? 1.6 : 1.3, clamp(Math.pow(T / Math.max(pv, 1), it.min < 300 ? 0.8 : 0.65), 1, it.min < 300 ? 2.1 : 1.55)); }
          if (it.max > 0) { const T = it.max * marginMax(it.max); if (pv > T) blob(out, it.h, it.v, 2.6, 1.3, clamp(Math.pow(T / Math.max(pv, 1), 0.65), 0.55, 1)); }
        } else if (it.kind === 'zone' && it.poly) {
          let mn = Infinity, mx = 0, any = false;
          for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
            if (!inPoly(it.poly, gH(i), gV(j))) continue;
            any = true; const pv = pred[j * NH + i]; if (pv < mn) mn = pv; if (pv > mx) mx = pv;
          }
          if (!any) continue;
          const ch = it.poly.reduce((s, p) => s + p[0], 0) / it.poly.length, cv = it.poly.reduce((s, p) => s + p[1], 0) / it.poly.length;
          const hs = Math.max(...it.poly.map((p) => p[0])) - Math.min(...it.poly.map((p) => p[0])), vs = Math.max(...it.poly.map((p) => p[1])) - Math.min(...it.poly.map((p) => p[1]));
          if (it.min > 0) { const T = it.min * marginMin(it.min); if (mn < T) blob(out, ch, cv, Math.max(2.2, hs * 0.35), Math.max(1.1, vs * 0.7), clamp(Math.pow(T / Math.max(mn, 1), 0.65), 1, 1.55)); }
          if (it.max > 0) { const T = it.max * marginMax(it.max); if (mx > T) blob(out, ch, cv, Math.max(2.2, hs * 0.35), Math.max(1.1, vs * 0.7), clamp(Math.pow(T / Math.max(mx, 1), 0.65), 0.55, 1)); }
        } else if (it.kind === 'gradient') {
          const si = scanInfo(pred, it.h);
          if (si.grad < 0.20) {
            blob(out, it.h, -0.85, 1.9, 0.8, 1.4);
            blob(out, it.h, 0.15, 1.9, 0.8, 0.65);
          }
        }
      }
      applyInclination(out, pred);
      return out;
    }
    function shiftV(arr, dVup) {
      const out = new Float64Array(arr.length);
      for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
        const srcV = gV(j) - dVup;
        const fj = clamp((srcV - V0g) / dV, 0, NV - 1.001), j0 = Math.floor(fj), ty = fj - j0;
        out[j * NH + i] = arr[j0 * NH + i] * (1 - ty) + arr[(j0 + 1) * NH + i] * ty;
      }
      return out;
    }

    // ---- per-facet defocus: widen a facet's tile (finite image distance) to roughly its transport zone
    // size so neighbouring tiles overlap and fill gaps; never near the cut-off or for reserved facets
    function setDefocus(aims, IdesArr) {
      const byI = new Map(cells.map((c) => [c.idx, c]));
      const glowSet = new Set(glowFacets.map((g) => g.idx)), edgeSet = new Set(edgeFacets.map((g) => g.idx));
      for (const [idx, aim] of aims) {
        const c = byI.get(idx); if (!c) continue;
        c.diDefocus = Infinity;
        if (c.pole || edgeSet.has(idx)) continue;
        const sSrc = Math.sqrt((c.cov0[0] + c.cov0[2]) / 2);
        let sDes;
        if (glowSet.has(idx)) sDes = 2.8;                       // glow: widen to a smooth low plateau
        else {
          const C = cutoffC(aim.H), inBand = aim.V > C - 2.0;
          const Ival = Math.max(200, predAt(IdesArr, aim.H, aim.V));
          const sZone = Math.sqrt((c.w / Ival) / Math.PI) / 2 / D2R;
          sDes = clamp(sZone * 1.05, sSrc, inBand ? 0.85 : 3.0);
          sDes = Math.max(sDes, 0.6);               // everywhere: ultra-sharp tiles miss test points when centres shift ~1 deg
        }
        sDes = Math.max(sDes, sSrc);
        const sap2 = sDes * sDes - sSrc * sSrc;
        if (sap2 < 0.0025) continue;
        const D = RF.FarField.dirOf(aim.H, aim.V, conv);
        const n0 = V.norm(V.sub(D, c.u)), graz = clamp(V.dot(n0, V.mul(c.u, -1)), 0.35, 1);
        const amid = 0.5 * (c.aLo + c.aHi);
        const hx = 0.5 * c.r * Math.sqrt((c.aHi - c.aLo) ** 2 + (Math.sin(amid) * (c.pHi - c.pLo)) ** 2) / graz;
        const di = 0.45 * (hx / Math.sqrt(3)) / (Math.sqrt(sap2) * D2R); // empirical: ellipsoid blur is ~half the naive hx/di estimate
        if (di <= 12000) c.diDefocus = clamp(di, 90, 12000);
      }
    }

    // ---- correction rounds
    const spec = input.spec || null;
    let IdesCur = Ides0;
    let active = cells.filter((c) => !glowIdxSet.has(c.idx));
    let best = null, traceOk = false; // trace feedback tried and reverted: it stalls the analytic loop (see ROADBLOCKS)
    const iters = spec ? 4 : 1;
    for (let iter = 0; iter < iters; iter++) {
      const aims = transportAssign(IdesCur, active);
      setDefocus(aims, IdesCur);
      const built = buildFacets(aims, cells);
      { const keepS = [];
        for (const surf of built.surfaces) { if (surfaceOk(surf)) keepS.push(surf); else built.dropped.push(parseInt(surf.id.slice(1))); }
        built.surfaces = keepS; built.placed = keepS.map((s) => parseInt(s.id.slice(1))); }
      { const byI2 = new Map(cells.map((c) => [c.idx, c]));
        for (const surf of built.surfaces) {
          const c = byI2.get(parseInt(surf.id.slice(1))); if (!c) continue;
          const m = measureTile(c, surf.P, V.norm(V.sub(surf.Z, surf.P)), surf.di);
          if (m) { c.cov = m.cov; c.predOff = [m.dMean[0] - c.dMean[0], m.dMean[1] - c.dMean[1]]; c.dMean = m.dMean; buildOffsets(c); }
        } }
      const placedSet = new Set(built.placed);
      const pred = predict(aims, placedSet, cells);
      const pen = spec ? evaluatePred(pred, spec) : 0;
      let placedFlux = 0; for (const c of active) if (placedSet.has(c.idx)) placedFlux += c.w;
      notes.push('round ' + iter + ': placed ' + built.placed.length + '/' + active.length + ' flux ' + Math.round(placedFlux) + ' lm predPen ' + pen.toFixed(3) + ' :: ' + lastPenDetail.slice(0, 8).join(' | '));
      if (!best || pen < best.pen || built.surfaces.length > best.surfaces.length && pen <= best.pen * 1.05) {
        if (!best || pen < best.pen) best = { pen, surfaces: built.surfaces, placed: built.placed.length, iter };
      }
      if (iter === iters - 1) break;
      if (built.dropped.length) active = active.filter((c) => !built.dropped.includes(c.idx));
      glowFacets = glowFacets.filter((g) => placedSet.has(g.idx));
      edgeFacets = edgeFacets.filter((g) => placedSet.has(g.idx));
      if (!active.length) break;
      // nudge reserved glow aims toward failing glow minima / away from failing above-cut-off maxima
      if (spec && glowFacets.length) {
        const nearestGlow = (H, Vv) => glowFacets.reduce((b, g) => (Math.hypot(g.H - H, g.V - Vv) < Math.hypot(b.H - H, b.V - Vv) ? g : b), glowFacets[0]);
        for (const it of spec.items) {
          if (it.kind === 'point' && it.v > 0.9 && it.min > 0) {
            const T = it.min * marginMin(it.min);
            if (predAt(pred, it.h, it.v) < T) { const g = nearestGlow(it.h, it.v); g.H += clamp((it.h - g.H) * 0.6, -2.5, 2.5); g.V += clamp((it.v - g.V) * 0.6, -1.5, 1.5); }
          } else if (it.kind === 'zone' && it.poly) {
            const ch = it.poly.reduce((s, p) => s + p[0], 0) / it.poly.length, cv = it.poly.reduce((s, p) => s + p[1], 0) / it.poly.length;
            let mn = Infinity, mx = 0;
            for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) { if (!inPoly(it.poly, gH(i), gV(j))) continue; const pv = pred[j * NH + i]; if (pv < mn) mn = pv; if (pv > mx) mx = pv; }
            if (it.min > 0 && cv > 0.9 && mn < it.min * marginMin(it.min)) { const g = nearestGlow(ch, cv); g.H += clamp((ch - g.H) * 0.6, -2.5, 2.5); g.V += clamp((cv - g.V) * 0.6, -1.2, 1.2); }
            if (it.max > 0 && cv > 0.4 && mx > it.max * marginMax(it.max)) { const g = nearestGlow(ch, cv); g.V = clamp(g.V + 0.8, -1, 5.5); }
          }
        }
      }
      if (iter >= 1 && spec && tools.trace && traceOk) {
        // trace feedback: measure the real beam (judge's own rows + aim shift) and correct the target
        try {
          const tr = tools.trace(built.surfaces, { rays: 700000, seed: input.seed || 1, spec: true });
          const rows = (tr.spec && tr.spec.rows) || [];
          const dv = tr.spec && tr.spec.shift ? tr.spec.shift[1] : 0;
          notes.push(' trace judge shift ' + dv.toFixed(2)); // edge position handled by the gentle pred bias below (trace shifts fought the glow nudges)
          for (const row of rows) {
            const item = spec.items.find((it) => it.name === row.name && (row.isMin ? it.min === row.bound : it.max === row.bound));
            if (!item) continue;
            if (row.kind === 'gradient') { if (row.value < 0.22) { blob(IdesCur, item.h, -0.85, 1.9, 0.8, 1.35); blob(IdesCur, item.h, 0.15, 1.9, 0.8, 0.7); } continue; }
            if (item.kind === 'point') {
              const T = row.isMin ? row.bound * marginMin(row.bound) : row.bound * marginMax(row.bound);
              const nearEdgePt = Math.abs(item.v) <= 1.2 && item.h >= -6 && item.h <= 0; // don't distort scan columns
              if (row.isMin && row.value < T * 1.12) blob(IdesCur, item.h, item.v, Math.abs(item.h) > 12 ? 4 : 2.6, item.v > 0 ? 1.6 : 1.3, clamp(Math.pow(T / Math.max(row.value, 1), 0.55), 1, nearEdgePt ? 1.3 : 1.55));
              if (!row.isMin && row.value > T * 0.92) blob(IdesCur, item.h, item.v, 2.6, 1.3, clamp(Math.pow(T / Math.max(row.value, 1), 0.55), 0.6, 1));
            } else if (item.kind === 'zone' && item.poly) {
              const ch = item.poly.reduce((s, p) => s + p[0], 0) / item.poly.length, cv = item.poly.reduce((s, p) => s + p[1], 0) / item.poly.length;
              const hs = Math.max(...item.poly.map((p) => p[0])) - Math.min(...item.poly.map((p) => p[0])), vs = Math.max(...item.poly.map((p) => p[1])) - Math.min(...item.poly.map((p) => p[1]));
              const T = row.isMin ? row.bound * marginMin(row.bound) : row.bound * marginMax(row.bound);
              if (row.isMin && row.value < T * 1.15) blob(IdesCur, ch, cv, Math.max(2.2, hs * 0.35), Math.max(1.1, vs * 0.7), clamp(Math.pow(T / Math.max(row.value, 1), 0.55), 1, 1.5));
              if (!row.isMin && row.value > T * 0.88) blob(IdesCur, ch, cv, Math.max(2.2, hs * 0.35), Math.max(1.1, vs * 0.7), clamp(Math.pow(T / Math.max(row.value, 1), 0.55), 0.62, 1));
            }
          }
          applyInclination(IdesCur, pred);
          notes.push(' trace feedback: ' + rows.filter((r) => r.verdict === 'fail').length + ' fail rows at ' + Math.round(tr.peakCd || 0) + ' cd peak');
        } catch (e) { traceOk = false; IdesCur = adjustIdes(IdesCur, pred, spec); }
      } else {
        IdesCur = adjustIdes(IdesCur, pred, spec);
      }
      { const si = scanInfo(pred, -2.5);
        if (si.edge !== null && isFinite(si.edge) && Math.abs(-0.4 - si.edge) > 0.25) {
          const dUp = clamp((-0.4 - si.edge) * 0.6, -0.45, 0.45);
          IdesCur = shiftV(IdesCur, dUp);
          for (const g of reservedFacets()) g.V += dUp;
          notes.push(' edge bias shift ' + dUp.toFixed(2) + ' deg (edge at ' + si.edge.toFixed(2) + ')');
        } }
      if (tools.progress) tools.progress((iter + 1) / iters);
    }
    const surfaces = best ? best.surfaces : [];
    notes.push('cells ' + cells.length + ' budget ' + budget + ' fb ' + fb.toFixed(1) + 'mm captured ~' + Math.round(cells.reduce((s, c) => s + c.w, 0)) + ' lm refl ' + refl);
    return { surfaces, notes };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
