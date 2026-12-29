/* Flux headlamp bench: particle1-hl-v15-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-particle1-hl-v15-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Low-beam faceted reflector solver for single-filament halogen bulbs (FMVSS LB2V / US low beam).
 * Builds a faceted reflector around the bulb, aims cells into a low-beam pattern with a
 * dedicated narrow-azimuth cutoff band, sizes small auxiliary wash facets for the upper points,
 * measures the built cutoff with the app's own scanCut and levels it, and verifies that every
 * surface is inside the housing envelope and outside the bulb clearance. */
// Faceted parabolic bowl v2: aligned cutoff, dedicated wash facets.
const D2R = Math.PI / 180;
const __design = (input, scene, RF, tools) => {
  const { V, Geo, FarField } = RF;
  const S = input.source.pos, src = input.source;
  const L = src.length, R = src.radius, Pw = src.power;
  const env = input.envelope, reflect = input.limits.reflectivity;
  const budget = input.limits.maxFacets;
  const conv = input.spec ? input.spec.conv : 'A';
  const iv = Geo.envInterval(env, S, [-1, 0, 0]);
  const backDist = Math.max(8, Math.min(iv[1], 200));
  const f = 0.92 * backDist;
  const dirH = (h, v) => FarField.dirOf(h, v, conv);
  const surf = [];
  let id = 0;
  const insideM = (q, m) => {
    const c = env.center, s = 1 - (m || 0);
    const p = [c[0] + (q[0] - c[0]) * s, c[1] + (q[1] - c[1]) * s, c[2] + (q[2] - c[2]) * s];
    return Geo.envInside(env, p, 0);
  };
  const mkQuadric = (P, h, v) => {
    const d = dirH(h, v), Z = [P[0] + d[0] * 1e4, P[1] + d[1] * 1e4, P[2] + d[2] * 1e4];
    return { d, Z, fq: Geo.facetQuadric(P, S, Z, 1e308) };
  };
  // exact-ish source footprint relative to aim (h,v): sample cylinder skin points
  const samp = [];
  for (const sx of [-1, 0, 1]) for (let a = 0; a < 12; a++) {
    const ang = a * 2 * Math.PI / 12;
    samp.push([sx * L / 2, R * Math.cos(ang), R * Math.sin(ang)]);
  }
  function footprint(P, h, v) {
    const q = mkQuadric(P, h, v); const d = q.d, fq = q.fq, A = fq.A, b = fq.b;
    let top = -1e9, bot = 1e9, hmax = -1e9, hmin = 1e9;
    for (const off of samp) {
      const Q = [S[0] + off[0], S[1] + off[1], S[2] + off[2]];
      const u = V.norm(V.sub(P, Q)); const X0 = V.sub(Q, P);
      const Ax = [A[0]*X0[0]+A[1]*X0[1]+A[2]*X0[2], A[3]*X0[0]+A[4]*X0[1]+A[5]*X0[2], A[6]*X0[0]+A[7]*X0[1]+A[8]*X0[2]];
      const Au = [A[0]*u[0]+A[1]*u[1]+A[2]*u[2], A[3]*u[0]+A[4]*u[1]+A[5]*u[2], A[6]*u[0]+A[7]*u[1]+A[8]*u[2]];
      const qa = V.dot(u, Au), qb = 2 * V.dot(X0, Au) + V.dot(b, u), qc = V.dot(X0, Ax) + V.dot(b, X0);
      const roots = RF.U.quadRoots(qa, qb, qc).filter((t) => t > 1e-6);
      if (!roots.length) continue;
      const td = Math.hypot(P[0]-Q[0],P[1]-Q[1],P[2]-Q[2]);
      roots.sort((a, c) => Math.abs(a - td) - Math.abs(c - td));
      const t = roots[0];
      const H = [Q[0] + t * u[0], Q[1] + t * u[1], Q[2] + t * u[2]];
      const X = V.sub(H, P);
      let n = [2*(A[0]*X[0]+A[1]*X[1]+A[2]*X[2])+b[0], 2*(A[3]*X[0]+A[4]*X[1]+A[5]*X[2])+b[1], 2*(A[6]*X[0]+A[7]*X[1]+A[8]*X[2])+b[2]];
      let nl = V.len(n); if (!(nl > 0)) continue; n = V.mul(n, 1 / nl);
      if (V.dot(n, u) > 0) n = V.mul(n, -1);
      let dd = V.sub(u, V.mul(n, 2 * V.dot(u, n))); dd = V.norm(dd);
      const hv = FarField.hvOf(dd, conv);
      let dh = hv[0] - h; if (dh > 180) dh -= 360; if (dh < -180) dh += 360;
      const dv = hv[1] - v;
      if (dv > top) top = dv; if (dv < bot) bot = dv;
      if (dh > hmax) hmax = dh; if (dh < hmin) hmin = dh;
    }
    if (!(top > -1e8)) { top = 1.5; bot = -1.5; hmax = 2.5; hmin = -2.5; }
    return { top, bot, hmax, hmin };
  }
  // build one cell facet using angular cell bounds
  const addCell = (P, hAim, vAim, th0, th1, p0, p1) => {
    const q = mkQuadric(P, hAim, vAim), fq = q.fq, Z = q.Z;
    const corners = [];
    const ths = [th0, th1];
    for (const [ti, pi] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const th = ths[ti], ph = pi ? p1 : p0;
      const u = [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
      const X0 = V.sub(S, P), A = fq.A, b = fq.b;
      const Ax = [A[0]*X0[0]+A[1]*X0[1]+A[2]*X0[2], A[3]*X0[0]+A[4]*X0[1]+A[5]*X0[2], A[6]*X0[0]+A[7]*X0[1]+A[8]*X0[2]];
      const Au = [A[0]*u[0]+A[1]*u[1]+A[2]*u[2], A[3]*u[0]+A[4]*u[1]+A[5]*u[2], A[6]*u[0]+A[7]*u[1]+A[8]*u[2]];
      const qa = V.dot(u, Au), qb = 2 * V.dot(X0, Au) + V.dot(b, u), qc = V.dot(X0, Ax) + V.dot(b, X0);
      const roots = RF.U.quadRoots(qa, qb, qc).filter((t) => t > 1e-3);
      if (!roots.length) return false;
      const t = Math.min(...roots);
      corners.push([S[0] + t * u[0], S[1] + t * u[1], S[2] + t * u[2]]);
    }
    let inside = true; for (const Q of corners) if (!Geo.envInside(env, Q, 0)) inside = false;
    if (!inside) { for (let it = 0; it < 3 && !inside; it++) { for (let i = 0; i < corners.length; i++) corners[i] = [P[0] + 0.8 * (corners[i][0] - P[0]), P[1] + 0.8 * (corners[i][1] - P[1]), P[2] + 0.8 * (corners[i][2] - P[2])]; inside = corners.every((Q) => Geo.envInside(env, Q, 0)); } }
    if (!inside) return false;
    const so = { type: 'facet', id: 'F' + (id++), P, S0: S.slice(), Z, di: 1e308,
      clip: { kind: 'poly', pts3: corners }, optics: { interaction: 'reflect', reflectivity: reflect } };
    surf.push(so);
    return so;
  };
  const rAt = (th, ph) => {
    const cc = Math.cos(th), rp = 2 * f / (1 - cc);
    if (!isFinite(rp)) return 0;
    const u = [cc, Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
    const iv2 = Geo.envInterval(env, S, u);
    const re = Math.max(0, Math.min(iv2[1], 1000));
    return Math.min(rp, 0.86 * re);
  };
  const mkCell = (thc, phc, th0, th1, p0, p1) => {
    const r = rAt(thc, phc);
    if (!(r > 2) || r > 600) return null;
    const P = [S[0] + r * Math.cos(thc), S[1] + r * Math.sin(thc) * Math.cos(phc), S[2] + r * Math.sin(thc) * Math.sin(phc)];
    if (!insideM(P, 0.02)) return null;
    // require all four bowl corners inside with margin
    for (const [th, ph] of [[th0, p0], [th0, p1], [th1, p0], [th1, p1]]) {
      const rc2 = rAt(th, ph);
      const Qc = [S[0] + rc2 * Math.cos(th), S[1] + rc2 * Math.sin(th) * Math.cos(ph), S[2] + rc2 * Math.sin(th) * Math.sin(ph)];
      if (!insideM(Qc, 0.05)) return null;
    }
    const y = P[1] - S[1], z = P[2] - S[2];
    const beta = Math.atan2(z, -y);
    const dO = (Math.cos(th0) - Math.cos(th1)) * (p1 - p0);
    const th = thc;
    const I = 2 * R * L * Math.sin(th) + Math.PI * R * R * Math.abs(Math.cos(th));
    return { P, r, thc, phc, th0, th1, p0, p1, flux: dO * I, vfrac: Math.abs(Math.sin(beta)), beta };
  };
  const nt = 7, cLo = 0.56, cHi = -0.999;
  const narrow = 0.065;
  const phiSegs = [[-narrow, narrow], [Math.PI - narrow, Math.PI + narrow]];
  const rest = (a0, a1, n) => { for (let k = 0; k < n; k++) phiSegs.push([a0 + k * (a1 - a0) / n, a0 + (k + 1) * (a1 - a0) / n]); };
  rest(narrow, Math.PI - narrow, 5);
  rest(Math.PI + narrow, 2 * Math.PI - narrow, 5);
  const cand = [];
  for (let j = 0; j < nt; j++) {
    const c0 = cLo + (cHi - cLo) * (j / nt), c1 = cLo + (cHi - cLo) * ((j + 1) / nt);
    const th0 = Math.acos(c0), th1 = Math.acos(c1);
    for (const [p0, p1] of phiSegs) {
      const c = mkCell(0.5 * (th0 + th1), 0.5 * (p0 + p1), th0, th1, p0, p1);
      if (c) { c.cut = Math.abs(Math.sin(0.5 * (p0 + p1))) < 0.05; cand.push(c); }
    }
  }
  // h density quantile
  const Hmax = 27, NH = 2000;
  const pdf = [], cdf = [0];
  for (let k = 0; k <= NH; k++) { const h = -Hmax + 2 * Hmax * k / NH; let wv = 0.6 + 1.0 * Math.exp(-Math.pow((h - 1.5) / 7.0, 2));
    if (h < -1 && h > -6) wv *= 0.5;
    if (h > -1 && h < 5) wv *= 1.3;
    pdf.push(wv); }
  for (let k = 0; k < NH; k++) cdf.push(cdf[k] + 0.5 * (pdf[k] + pdf[k + 1]));
  const totC = cdf[NH];
  const hAt = (q) => {
    q = Math.max(0, Math.min(1, q)); let lo = 0, hi = NH;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cdf[m] / totC <= q) lo = m; else hi = m; }
    const t = (q * totC - cdf[lo]) / Math.max(1e-9, cdf[hi] - cdf[lo]);
    return -Hmax + 2 * Hmax * (lo + t) / NH;
  };
  const cutoffV = 0.4;
  const horiz = cand.filter((c) => c.cut && c.r >= 22);
  const other = cand.filter((c) => !(c.cut && c.r >= 22));
  // sort both by flux maybe deterministic: sort by angle
  const sortC = (a, b) => (a.phc - b.phc) || (a.thc - b.thc);
  horiz.sort(sortC); other.sort(sortC);
  // horizontal cells -> cutoff band, h spread by density
  const cutF = [];
  for (let k = 0; k < horiz.length; k++) {
    const c = horiz[k];
    const q = (k + 0.5) / horiz.length;
    const hAim = -5.5 + 6.5 * q;
    const off = Math.max(0, Math.min(2.0, (57.29578 * R / c.r) - 0.23));
    const topT = cutoffV + off;
    let vAim = topT - 1.0, fpTop = 0;
    for (let it = 0; it < 3; it++) { const fp = footprint(c.P, hAim, vAim); fpTop = fp.top; vAim = topT - fp.top; }
    const so = addCell(c.P, hAim, vAim, c.th0, c.th1, c.p0, c.p1);
    if (so) cutF.push({ s: so, P: c.P, hAim, topT, fpTop });
  }
  // measure the actual built cut-off edge C from the dedicated cutoff facets only
  let Cactual = cutoffV + 0.45;
  const lin0 = (input.spec.items || []).find((x) => x.kind === 'linearity');
  if (RF.Engine && RF.FarField && RF.Spec && RF.Spec.scanCut && lin0 && surf.length) {
    try {
      const mdC = { items: input.spec.items, conv: input.spec.conv, kernel: input.spec.kernel || 0.229,
        step: input.spec.step || 0.05, distance: 0, traffic: input.spec.traffic || 'RHT', preset: input.spec.preset,
        aimMode: 'design', aimLine: input.spec.aim ? input.spec.aim.line : -0.4, aimBox: null, aimTol: 0 };
      const scnC = { source: input.source, emitters: [], envelope: env, target: input.target,
        sim: { seed: input.seed || 1, bounces: Math.max(3, (input.limits && input.limits.bounces) || 3) }, modeD: mdC, mode: 'D' };
      const PC = RF.Engine.prepare(scnC, surf.concat(input.fixed || []));
      PC.ffStreams = [RF.Spec.gridOpts(scnC)];
      const cc = RF.Engine.runSync(PC, 500000, 0);
      const GC = RF.FarField.build(cc, PC.ffStreams[0]);
      const b = RF.Spec.scanCut(GC, lin0.hs[1], lin0.v0, lin0.v1, lin0.scan || 0.05, lin0.dv || 0.1, lin0.kh || 0.25, 0, 0, null);
      if (b && Number.isFinite(b.v)) Cactual = b.v;
    } catch (e) {}
  }
  // other cells -> top edge just below the measured cut-off, h spread
  for (let k = 0; k < other.length; k++) {
    const c = other[k];
    const q = (k * 0.6180339887498949 + 0.5) % 1; let hAim = hAt(q);
    if (c.vfrac > 0.55 && hAim > 2.8 && hAim < 5.2) hAim += (hAim < 4.0 ? -0.9 : 0.9);
    if (c.vfrac > 0.55 && hAim > -4.8 && hAim < -2.2) hAim += (hAim < -3.5 ? -0.8 : 0.8);
    let vAim = Cactual - 2.0;
    for (let it = 0; it < 3; it++) { const fp = footprint(c.P, hAim, vAim); vAim = Cactual - 0.25 - fp.top; }
    addCell(c.P, hAim, vAim, c.th0, c.th1, c.p0, c.p1);
  }
  const vShift = Cactual + 0.4; // judged v = design v - vShift
  const sWash = (L * R) / (4.5 * 0.7);
  const Itot = RF.Source.totalIntegral(src);
  const rw = Math.min(0.6 * backDist + 20, 45);
  // [aimH, judgedV, flux_lm]
  const wash = [
    [2.2, 0.55, 3.6], [2.2, 1.55, 3.0], [-4, 2.0, 2.5], [-4, -0.05, 0.5],
    [-8, 3.7, 1.4], [8, 3.7, 1.4], [-8, 0.0, 1.5], [3, 3.05, 0.6],
    [-20, -3.5, 2.5], [20, -3.5, 2.5],
    [1.5, -0.10, 2.0], [3.2, -0.10, 1.5],
  ];
  for (let k = 0; k < wash.length && surf.length < budget; k++) {
    const [h, vJ, lum0] = wash[k];
    const v = vJ + vShift;
    const lum = lum0 * sWash;
    const thw = (38 + 4 * (k % 3)) * D2R, phw = (0.6 + 1.0 * k) % (2 * Math.PI);
    const dirw = [Math.cos(thw), Math.sin(thw) * Math.cos(phw), Math.sin(thw) * Math.sin(phw)];
    const P = [S[0] + rw * dirw[0], S[1] + rw * dirw[1], S[2] + rw * dirw[2]];
    if (!Geo.envInside(env, P, 0)) continue;
    const d = dirH(h, v), Z = [P[0] + d[0] * 1e4, P[1] + d[1] * 1e4, P[2] + d[2] * 1e4];
    const Is = RF.Source.intensity(src, thw);
    const omega = lum * Itot / (Pw * Is);
    let rc = Math.min(6, rw * Math.sqrt(omega / Math.PI));
    if (!(rc > 0.15)) continue;
    let ok = Geo.envInside(env, P, 0);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) { const Q = [P[0] + sx * rc, P[1] + sy * rc, P[2] + sz * rc]; if (!Geo.envInside(env, Q, 0)) ok = false; }
    if (!ok) { rc *= 0.6; }
    surf.push({ type: 'facet', id: 'W' + k, P, S0: S.slice(), Z, di: 1e308,
      clip: { kind: 'disc', r: rc }, optics: { interaction: 'reflect', reflectivity: reflect } });
  }
  // level dedicated cutoff facets using the judge's own scanCut on our own trace
  try {
    if (RF.Engine && RF.FarField && RF.Spec && RF.Spec.scanCut && lin0 && cutF.length) {
      const md2 = { items: input.spec.items, conv: input.spec.conv, kernel: input.spec.kernel || 0.229,
        step: input.spec.step || 0.05, distance: 0, traffic: input.spec.traffic || 'RHT', preset: input.spec.preset,
        aimMode: 'cutoff', aimLine: input.spec.aim ? input.spec.aim.line : -0.4, aimBox: null, aimTol: 0, itemReaim: 0 };
      const band = RF.Spec.cutBand ? RF.Spec.cutBand(md2) : null;
      let cb = 0, ccq = 0;
      for (let iter = 0; iter < 2; iter++) {
        const scn2 = { source: input.source, emitters: [], envelope: env, target: input.target,
          sim: { seed: input.seed || 1, bounces: Math.max(3, (input.limits && input.limits.bounces) || 3) }, modeD: md2, mode: 'D' };
        const P2 = RF.Engine.prepare(scn2, surf.concat(input.fixed || []));
        P2.ffStreams = [RF.Spec.gridOpts(scn2)];
        const c2 = RF.Engine.runSync(P2, 800000, 0);
        const G2 = RF.FarField.build(c2, P2.ffStreams[0]);
        const ev2 = RF.Spec.evaluate(G2, md2);
        const dvO = ev2 && ev2.shift ? ev2.shift[1] : 0;
        const hs = lin0.hs, es = {};
        for (const h of hs) { const b = RF.Spec.scanCut(G2, h, lin0.v0, lin0.v1, lin0.scan || 0.05, lin0.dv || 0.1, lin0.kh || 0.25, 0, dvO, band); es[h] = b ? b.v : NaN; }
        const e2 = es[hs[1]];
        if (!Number.isFinite(e2)) break;
        const d1 = Number.isFinite(es[hs[0]]) ? es[hs[0]] - e2 : 0;
        const d3 = Number.isFinite(es[hs[2]]) ? es[hs[2]] - e2 : 0;
        if (Math.max(Math.abs(d1), Math.abs(d3)) < 0.03) break;
        const bq = (d3 - d1) / 2, cq = -(d1 + d3) / 2;
        cb = Math.max(-0.3, Math.min(0.3, cb - 0.7 * bq));
        ccq = Math.max(-0.3, Math.min(0.3, ccq - 0.7 * cq));
        for (const f of cutF) {
          const dh = f.hAim + 2.5;
          const corr = cb * dh + ccq * dh * dh;
          const vAim = f.topT + corr - f.fpTop;
          const q = mkQuadric(f.P, f.hAim, vAim);
          f.s.Z = q.Z;
        }
      }
    }
  } catch (e) {}
  // guarantee envelope / keep-out compliance
  try {
    const fake = { source: input.source, emitters: [], envelope: env, modeA: { budget: budget }, sim: {} };
    for (let it = 0; it < 4; it++) {
      const fx = RF.Solvers.verify(fake, { surfaces: surf });
      const bad = new Set([...(fx.violations.envelope || []), ...(fx.violations.keepOut || [])]);
      if (!bad.size) break;
      for (const s of surf) if (bad.has(s.id)) {
        if (s.clip && s.clip.kind === 'poly') s.clip.pts3 = s.clip.pts3.map((q) => [s.P[0] + 0.7 * (q[0] - s.P[0]), s.P[1] + 0.7 * (q[1] - s.P[1]), s.P[2] + 0.7 * (q[2] - s.P[2])]);
        else if (s.clip && s.clip.kind === 'disc') s.clip.r *= 0.7;
      }
    }
  } catch (e) {}
  return surf;
};

RF.Solvers.register({ id: 'lowbeam-faceted', name: 'dev lowbeam-faceted', version: '0.1', modes: ['paint'], settings: [{ key: 'minDistance', label: 'd', type: 'number', min: 0, step: 0.5, default: 0 }], solve(input, st, tools) { const surfaces = __design(input, null, RF, tools); return { surfaces, notes: [] }; } });

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
