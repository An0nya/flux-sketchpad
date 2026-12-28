/* Flux headlamp bench: museember11-hl-v14-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-museember11-hl-v14-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
'use strict';
/* hl-reflector v3: faceted reflector for an axial single filament.
 * Facets tile source-direction cells (theta from beam axis, phi azimuth, phi=0 top, sectors centred
 * on axes) on a shell at fraction beta of the envelope ray. Aim mapping (theta,phi)->(H,V):
 *   H = Hc - Rx*warp(sin phi)*sH(theta)   (rim facets near centre, back facets to beam edges)
 *   V = Vc(H) - depth(theta) + cos(phi)*wobble*sH(theta)
 * Each facet is a two-vergence quadric: vergence spreads the centre-source rays across the facet
 * so its tile (source image + spread) covers the aim spacing to neighbouring facets (no dark gaps).
 * Facets that would cross the cutoff are edge-anchored below it by their total tile half-width in V,
 * computed at the facet's final (shrunk) position. Envelope/keep-out checked on quadric samples
 * including facet-frame edge/interior points.
 */
RF.Solvers.register({
  id: 'hl-reflector-v1', name: 'HL reflector v1', version: '0.3', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'cutV', label: 'Cut-off V left (deg)', type: 'number', min: -1, max: 0.5, step: 0.05, default: -0.15 },
    { key: 'stepUp', label: 'Cut-off step up right (deg)', type: 'number', min: 0, max: 2, step: 0.1, default: 0.55 },
    { key: 'beta', label: 'Shell fraction', type: 'number', min: 0.3, max: 0.98, step: 0.01, default: 0.82 },
    { key: 'rx', label: 'Beam half-width Rx (deg)', type: 'number', min: 10, max: 45, step: 1, default: 29 },
    { key: 'hc', label: 'Beam centre H (deg)', type: 'number', min: -3, max: 4, step: 0.1, default: 1.9 },
    { key: 'dmax', label: 'Max depth below cut-off (deg)', type: 'number', min: 2, max: 9, step: 0.1, default: 4.0 },
    { key: 'dpow', label: 'Depth power', type: 'number', min: 0.5, max: 2.5, step: 0.1, default: 1.5 },
    { key: 'hpow', label: 'H radial power', type: 'number', min: 0.5, max: 2.5, step: 0.1, default: 0.9 },
    { key: 's0', label: 'Inner H fraction', type: 'number', min: 0, max: 0.5, step: 0.02, default: 0.15 },
    { key: 'qsin', label: 'sin phi warp', type: 'number', min: 0.7, max: 2.5, step: 0.1, default: 1.3 },
    { key: 'wobble', label: 'V wobble (deg)', type: 'number', min: 0, max: 6, step: 0.1, default: 2.4 },
    { key: 'spreadK', label: 'Spread to spacing factor', type: 'number', min: 0, max: 1.2, step: 0.05, default: 1.0 },
    { key: 'anchorK', label: 'Anchor factor x HWv', type: 'number', min: 0.8, max: 2, step: 0.05, default: 1.02 },
    { key: 'anchorM', label: 'Anchor margin (deg)', type: 'number', min: 0, max: 1, step: 0.05, default: 0.04 },
    { key: 'spCap', label: 'Max spread (deg)', type: 'number', min: 0, max: 5, step: 0.1, default: 3.2 },
    { key: 'comaC', label: 'Coma margin coeff', type: 'number', min: 0, max: 2, step: 0.05, default: 0.18 },
  ],
  solve(input, settings, tools) {
    const D2R = Math.PI / 180, R2D = 180 / Math.PI;
    const V = RF.V, Geo = RF.Geo;
    const src = input.source, S = src.pos.slice();
    const env = input.envelope, keep = Math.max(env.keepOut || 0, settings.minDistance || 0);
    const budget = Math.max(8, (input.limits && input.limits.maxFacets) | 0 || 100);
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const conv = (input.spec && input.spec.conv) || 'A';
    const Lf = src.length || 4.5, rf = src.radius || 0.7;
    const a = V.norm(src.axis && V.len(src.axis) > 0 ? src.axis : [1, 0, 0]);
    let eUp = V.sub([0, 0, 1], V.mul(a, V.dot([0, 0, 1], a)));
    if (V.len(eUp) < 1e-6) eUp = V.sub([0, 1, 0], V.mul(a, V.dot([0, 1, 0], a)));
    eUp = V.norm(eUp);
    const eL = V.norm(V.cross(eUp, a));
    const dirU = (th, ph) => {
      const st = Math.sin(th), c = Math.cos(th), cp = Math.cos(ph), sp = Math.sin(ph);
      return [a[0] * c + st * (cp * eUp[0] + sp * eL[0]), a[1] * c + st * (cp * eUp[1] + sp * eL[1]), a[2] * c + st * (cp * eUp[2] + sp * eL[2])];
    };
    let capAng = 30 * D2R;
    for (const f of input.fixed || []) {
      if (f && f.type === 'plane' && f.clip && f.clip.kind === 'disc' && f.P) {
        const dAx = V.dot(V.sub(f.P, S), a), rDisc = f.clip.r || 4.25;
        if (dAx > 0) capAng = Math.atan2(rDisc, Math.max(1, dAx - Lf / 2));
      }
    }
    if (src.obscuration && src.obscuration.angle) capAng = Math.max(capAng, src.obscuration.angle * D2R);
    let thMin = capAng + 4 * D2R; const thMax = 178 * D2R;
    let nPhi = budget < 72 ? 12 : 16, nTh = Math.max(2, Math.floor(budget / nPhi));
    while (nPhi * nTh > budget && nPhi > 8) nPhi -= 2;
    const extra = budget - nPhi * nTh;
    if (extra >= nPhi) nTh += Math.floor(extra / nPhi);
    const cutV0 = settings.cutV, stepUp = settings.stepUp;
    const smooth01 = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
    const vcLine = (H) => cutV0 + stepUp * (0.67 * smooth01((H - 2.5) / 2.5) + 0.33 * smooth01((H - 5) / 5));
    const Hc = settings.hc, Rx = settings.rx, s0 = settings.s0;
    let red = 0;
    { const rUp = Geo.envInterval(env, S, eUp)[1], rDn = Geo.envInterval(env, S, V.mul(eUp, -1))[1];
      if (Math.min(rUp, rDn) <= 58) red = 0.85; }
    function aimMap(th, ph) {
      const frac = Math.max(0, Math.min(1, (th - thMin) / (thMax - thMin)));
      const sH = s0 + (1 - s0) * Math.pow(frac, settings.hpow);
      const sn = Math.sin(ph), warp = Math.sign(sn) * Math.pow(Math.abs(sn), settings.qsin);
      let H = Hc - Rx * warp * sH;
      const depth = settings.dmax * Math.pow(frac, settings.dpow);
      let Vv = Math.max(vcLine(H) - 6.2, vcLine(H) - depth + Math.cos(ph) * settings.wobble * sH);
      if (red > 0 && Math.sin(ph) < -0.65) { const taper = Math.max(0, 1 - Math.max(0, (frac - 0.18) / 0.38)); const k = red * taper; H += (2.2 - H) * k; Vv += (-1.2 - Vv) * k; }
      return [H, Vv];
    }
    function envMargin(p) {
      const d = [p[0] - env.center[0], p[1] - env.center[1], p[2] - env.center[2]], h = env.half;
      if (env.shape === 'box') return Math.min(h[0] - Math.abs(d[0]), h[1] - Math.abs(d[1]), h[2] - Math.abs(d[2]));
      if (env.shape === 'ellipsoid') { const q = Math.sqrt((d[0] / h[0]) ** 2 + (d[1] / h[1]) ** 2 + (d[2] / h[2]) ** 2); return (1 - q) * Math.min(h[0], h[1], h[2]); }
      const ax = env.axis === undefined ? 0 : env.axis, i = (ax + 1) % 3, j = (ax + 2) % 3;
      const q = Math.sqrt((d[i] / h[i]) ** 2 + (d[j] / h[j]) ** 2);
      return Math.min(h[ax] - Math.abs(d[ax]), (1 - q) * Math.min(h[i], h[j]));
    }
    function tileHW(P, ah) {
      const sh = V.norm(V.sub(S, P)), n = V.norm(V.add(sh, ah));
      const out = (Sp) => { const d = V.norm(V.sub(P, Sp)); return RF.FarField.hvOf(V.reflect(d, n), conv); };
      const h = 0.01, J = [[0, 0, 0], [0, 0, 0]];
      for (let aa = 0; aa < 3; aa++) {
        const s1 = S.slice(), s2 = S.slice(); s1[aa] += h; s2[aa] -= h;
        const p1 = out(s1), p2 = out(s2);
        J[0][aa] = (p1[0] - p2[0]) / (2 * h); J[1][aa] = (p1[1] - p2[1]) / (2 * h);
      }
      const halfAx = (row) => Math.abs(row[0] * a[0] + row[1] * a[1] + row[2] * a[2]) * Lf / 2;
      const perp = (row) => { const c = row[0] * a[0] + row[1] * a[1] + row[2] * a[2]; return rf * Math.hypot(row[0] - c * a[0], row[1] - c * a[1], row[2] - c * a[2]); };
      return { hwH: halfAx(J[0]) + perp(J[0]), hwV: halfAx(J[1]) + perp(J[1]) };
    }
    // build one facet quadric patch for aim hv, vergence vg (null = collimating), at shell distance rP.
    function buildFacet(u, rP, hv, vg, axv, cornerUs, tha, thb, pha, phb) {
      const ah = RF.FarField.dirOf(hv[0], hv[1], conv);
      for (let shrink = 1; shrink >= 0.36; shrink *= 0.92) {
        const P = V.madd(S, u, rP * shrink);
        if (V.dist(P, S) < keep + 0.8) break;
        const Z = V.madd(P, ah, 10000);
        const fq = vg ? Geo.facetQuadric2(P, S, Z, vg, axv) : Geo.facetQuadric(P, S, Z, 1e308);
        const n = fq.n, kpl = V.dot(n, V.sub(P, S));
        const ptOn = (base) => {
          const roots = Geo.quadricRay(fq.A, fq.b, P, base.o, base.d).filter((t) => t > 0);
          if (!roots.length) return null;
          const want = base.want !== undefined ? base.want : roots[0];
          const t = roots.reduce((m, x) => (Math.abs(x - want) < Math.abs(m - want) ? x : m), Infinity);
          return V.madd(base.o, base.d, t);
        };
        const rayPt = (cu) => { const den = V.dot(n, cu); const tf = den < 0 ? kpl / den : undefined; return ptOn({ o: S, d: cu, want: tf }); };
        const pts = []; let ok = true;
        for (const cu of cornerUs) { const q = rayPt(cu); if (!q) { ok = false; break; } pts.push(q); }
        if (!ok) continue;
        const samples = [P, ...pts];
        for (const fr of [0.25, 0.5, 0.75]) for (const fc of [0.25, 0.5, 0.75]) {
          const q = rayPt(dirU(tha + (thb - tha) * fr, pha + (phb - pha) * fc));
          if (!q) { ok = false; break; } samples.push(q);
        }
        if (!ok) continue;
        const ex = V.inPlane(n, axv || null), ey = V.cross(n, ex);
        const cxy = pts.map((q) => { const d = V.sub(q, P); return [V.dot(d, ex), V.dot(d, ey)]; });
        const bil = (fu, fv) => {
          const x1 = cxy[0].map((v, i) => v + (cxy[1][i] - v) * fu), x2 = cxy[3].map((v, i) => v + (cxy[2][i] - v) * fu);
          return [x1[0] + (x2[0] - x1[0]) * fv, x1[1] + (x2[1] - x1[1]) * fv];
        };
        for (const fu of [0, 0.5, 1]) for (const fv of [0, 0.5, 1]) {
          const xy = bil(fu, fv);
          const base = V.add(P, V.add(V.mul(ex, xy[0]), V.mul(ey, xy[1])));
          const q = ptOn({ o: base, d: n, want: 0 });
          if (q) samples.push(q);
        }
        if (samples.some((q) => V.dist(q, S) < keep + 0.5 || envMargin(q) < 0.55)) continue;
        let area = 0; for (let i = 0; i < 4; i++) { const A2 = cxy[i], B2 = cxy[(i + 1) % 4]; area += A2[0] * B2[1] - B2[0] * A2[1]; }
        if (Math.abs(area) < 1e-9) continue;
        let convex = true;
        for (let i = 0; i < 4; i++) {
          const A2 = cxy[i], B2 = cxy[(i + 1) % 4], C2 = cxy[(i + 2) % 4];
          const cr = (B2[0] - A2[0]) * (C2[1] - B2[1]) - (B2[1] - A2[1]) * (C2[0] - B2[0]);
          if (cr * area < -1e-9) { convex = false; break; }
        }
        if (!convex) continue;
        return { P, pts, fq, ah, shrink, ex, ey, cxy };
      }
      return null;
    }
    // adaptive thMin: raise the forward cone cutoff until rim test facets stay >=38mm from the source
    for (const candDeg of [4, 10, 18, 26]) {
      const thCand = capAng + candDeg * D2R;
      thMin = thCand;
      const thC = thCand + 14 * D2R;
      const uT = dirU(thC, Math.PI / 2);
      const reT = Geo.envInterval(env, S, uT)[1];
      if (!(reT > keep + 2)) continue;
      const rPT = Math.max(keep + 1.5, settings.beta * reT);
      const thaT = thCand, thbT = thCand + 28 * D2R, phaT = Math.PI / 2 - 11 * D2R, phbT = Math.PI / 2 + 11 * D2R;
      const cUs = [dirU(thaT, phaT), dirU(thbT, phaT), dirU(thbT, phbT), dirU(thaT, phbT)];
      const bT = buildFacet(uT, rPT, [0, -1], null, null, cUs, thaT, thbT, phaT, phbT);
      if (bT && V.dist(bT.P, S) >= 38) break;
    }
    const wTh = (th) => RF.Source.intensity(src, th) * Math.sin(th);
    const cum = new Float64Array(401); let ctot = 0, prevW = wTh(thMin);
    for (let i = 1; i <= 400; i++) { const th = thMin + (thMax - thMin) * i / 400; const w = wTh(th); ctot += 0.5 * (prevW + w) * (thMax - thMin) / 400; cum[i] = ctot; prevW = w; }
    const thAtFrac = (f) => { let lo = 0, hi = 400; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= f * ctot) lo = m; else hi = m; } const t = cum[hi] > cum[lo] ? (f * ctot - cum[lo]) / (cum[hi] - cum[lo]) : 0; return thMin + (thMax - thMin) * (lo + t) / 400; };
    const thB = []; for (let i = 0; i <= nTh; i++) thB.push(thAtFrac(i / nTh));
    thB[0] = thMin; thB[nTh] = thMax;
    function buildFacets() {
    const aimGrid = [];
    for (let it = 0; it < nTh; it++) { aimGrid.push([]); for (let ip = 0; ip < nPhi; ip++) aimGrid[it].push(aimMap(0.5 * (thB[it] + thB[it + 1]), ip * 2 * Math.PI / nPhi)); }
    const surfaces = [];
    let placed = 0, dropped = 0;
    const beta = settings.beta, dPhi = 2 * Math.PI / nPhi;
    for (let it = 0; it < nTh; it++) for (let ip = 0; ip < nPhi; ip++) {
      const tha = thB[it], thb = thB[it + 1], thc = 0.5 * (tha + thb);
      const phc = ip * dPhi, pha = phc - dPhi / 2, phb = phc + dPhi / 2;
      const u = dirU(thc, phc);
      const rEnv = Geo.envInterval(env, S, u)[1];
      if (!(rEnv > keep + 1)) { dropped++; continue; }
      const rP = Math.max(keep + 1.5, beta * rEnv);
      const cornerUs = [dirU(tha, pha), dirU(thb, pha), dirU(thb, phb), dirU(tha, phb)];
      let hv = aimMap(thc, phc);
      // neighbour spacing in aim space
      const nb = [];
      nb.push(aimGrid[it][(ip + 1) % nPhi], aimGrid[it][(ip - 1 + nPhi) % nPhi]);
      if (it > 0) nb.push(aimGrid[it - 1][ip]);
      if (it < nTh - 1) nb.push(aimGrid[it + 1][ip]);
      let dHmax = 0, dVmax = 0;
      for (const q of nb) { dHmax = Math.max(dHmax, Math.abs(q[0] - hv[0])); dVmax = Math.max(dVmax, Math.abs(q[1] - hv[1])); }
      // glow facets: back-ring facets reassigned to dim above-cutoff targets (signs, shoulder)
      let glow = null;
      if (nPhi >= 12 && nTh >= 2) {
        const GLOW = [[0, 67.5, -6, 3.0, 400], [0, 315, 8, 4.0, 320], [0, 0, 1.5, 0.7, 220], [0, 337.5, 3, 1.3, 280], [1, 67.5, -6, 3.0, 180], [1, 315, 8, 4.0, 150], [1, 0, 1.5, 0.7, 120], [1, 337.5, 3, 1.3, 140]];
        for (const g of GLOW) if (it === nTh - 1 - g[0]) { const ipT = Math.round(g[1] / 360 * nPhi) % nPhi; if (ip === ipT) { glow = [g[2], g[3], g[4]]; break; } }
      }
      if (glow) hv = [glow[0], glow[1]];
      const patchHalf = (b) => {
        const ah = b.ah;
        let bH = V.sub([0, -1, 0], V.mul(ah, V.dot([0, -1, 0], ah)));
        bH = V.len(bH) > 1e-9 ? V.norm(bH) : [0, -1, 0];
        const bV = V.cross(bH, ah);
        let mnH = 1e9, mxH = -1e9, mnV = 1e9, mxV = -1e9;
        for (const q of b.pts) { const o = V.sub(q, b.P); mnH = Math.min(mnH, V.dot(o, bH)); mxH = Math.max(mxH, V.dot(o, bH)); mnV = Math.min(mnV, V.dot(o, bV)); mxV = Math.max(mxV, V.dot(o, bV)); }
        return { bH, bV, halfH: Math.max(2, (mxH - mnH) / 2), halfV: Math.max(2, (mxV - mnV) / 2) };
      };
      let built = null, builtVg = null, builtHv = null, vg = null, axv = null;
      for (let iter = 0; iter < 5; iter++) {
        const b = buildFacet(u, rP, hv, vg, axv, cornerUs, tha, thb, pha, phb);
        if (!b) { if (vg) { vg = [vg[0] * 0.4, vg[1] * 0.4]; continue; } break; }
        built = b; builtVg = vg; builtHv = hv.slice();
        const tw = tileHW(b.P, b.ah);
        const ph = patchHalf(b);
        let spH, spV;
        if (glow) { spH = 0.7; spV = 0.7; }
        else {
          let desH = Math.max(tw.hwH, settings.spreadK * dHmax);
          let desV = Math.max(tw.hwV, settings.spreadK * dVmax);
          if (hv[1] > vcLine(hv[0]) - 2.4) desV = Math.min(desV, tw.hwV * 1.18 + 0.06);
          if (Math.abs(Math.cos(phc)) > 0.85) desH = Math.min(desH, Math.max(tw.hwH, 1.7));
          if (!glow && hv[1] > vcLine(hv[0]) - 2.4 && hv[0] > -0.8) desH = Math.min(desH, Math.max(tw.hwH, hv[0] + 0.8));
          desH = Math.min(desH, tw.hwH + settings.spCap); desV = Math.min(desV, tw.hwV + settings.spCap);
          spH = Math.max(0, desH - tw.hwH); spV = Math.max(0, desV - tw.hwV);
        }
        const vH = spH > 0.02 ? -Math.min(0.012, (spH * D2R) / ph.halfH) : 0;
        const vV = spV > 0.02 ? -Math.min(0.012, (spV * D2R) / ph.halfV) : 0;
        const vgNew = (vH || vV) ? [vH, vV] : null;
        const spVact = vgNew ? Math.abs(vgNew[1]) * ph.halfV * R2D : 0;
        const patchR = Math.max(...b.pts.map((q) => V.dist(q, b.P)));
        const coma = Math.min(1.2, settings.comaC * patchR * (Lf / 2 + rf) / Math.max(25, V.dist(b.P, S) ** 2) * R2D);
        const lim = glow ? Infinity : vcLine(hv[0]) - (tw.hwV + spVact + coma) * settings.anchorK - settings.anchorM;
        const hvNewV = Math.min(hv[1], lim);
        const sameVg = (!vgNew && !vg) || (vgNew && vg && Math.abs(vgNew[0] - vg[0]) < 1e-9 && Math.abs(vgNew[1] - vg[1]) < 1e-9);
        hv = [hv[0], hvNewV];
        if (hvNewV === builtHv[1] && sameVg) break;
        vg = vgNew; axv = ph.bH;
      }
      // final cutoff check at the built facet's actual position/vergence
      if (built && !glow) {
        const tw = tileHW(built.P, built.ah);
        const ph = patchHalf(built);
        const patchR = Math.max(...built.pts.map((q) => V.dist(q, built.P)));
        const coma = Math.min(1.2, settings.comaC * patchR * (Lf / 2 + rf) / Math.max(25, V.dist(built.P, S) ** 2) * R2D);
        const totHwV = tw.hwV + (builtVg ? Math.abs(builtVg[1]) * ph.halfV * R2D : 0) + coma;
        const vc = vcLine(builtHv[0]), top = builtHv[1] + totHwV;
        if (top > vc - 0.02) {
          const hv2 = [builtHv[0], builtHv[1] - (top - (vc - 0.1))];
          const b2 = buildFacet(u, rP, hv2, builtVg, axv, cornerUs, tha, thb, pha, phb);
          if (b2) { built = b2; builtHv = hv2; }
        }
      }
      const vgUse = built ? builtVg : null;
      if (!built) { dropped++; continue; }
      let clipPts = built.pts;
      if (glow) { // shrink clip to a small central patch so the tile peak lands near the target
        let area = 0; const bp = built.pts;
        for (let i = 1; i < bp.length - 1; i++) area += V.len(V.cross(V.sub(bp[i], bp[0]), V.sub(bp[i + 1], bp[0]))) / 2;
        const proj = Math.abs(V.dot(built.fq.n, built.ah));
        let Lum = 0;
        if (src.shape === 'cylinder') Lum = src.power / (Math.PI * 2 * Math.PI * rf * (Lf + rf));
        const twg = tileHW(built.P, built.ah);
        const spreadF = (twg.hwH * twg.hwV) / Math.max(1e-9, (twg.hwH + 0.7) * (twg.hwV + 0.7));
        const peakEst = Lum > 0 ? refl * Lum * area * proj * spreadF : 0;
        let sc = peakEst > 0 ? Math.sqrt(glow[2] / peakEst) : 0.35;
        sc = Math.max(0.12, Math.min(0.7, sc));
        clipPts = bp.map((q) => V.lerp(built.P, q, sc));
      }
      const surf = {
        type: 'facet', id: 'F' + placed, group: 'A', P: built.P, S0: S.slice(), Z: V.madd(built.P, built.ah, 10000),
        flat: false, clip: { kind: 'poly', pts3: clipPts },
        optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
      };
      if (vgUse) { surf.vg = vgUse; surf.ax = axv; } else surf.di = 1e308;
      surfaces.push(surf);
      placed++;
    }
    return { surfaces, placed, dropped };
    }
    let builtAll = buildFacets();
    let surfaces = builtAll.surfaces;
    return { surfaces, notes: ['hl-reflector v3: placed ' + builtAll.placed + ', dropped ' + builtAll.dropped + ', grid ' + nTh + 'x' + nPhi] };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
