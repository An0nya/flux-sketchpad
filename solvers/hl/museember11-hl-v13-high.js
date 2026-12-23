/* Flux headlamp bench: museember11-hl-v13-high's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-museember11-hl-v13-high--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Faceted reflector for FMVSS LB2V, single-filament halogen (see NOTES.md).
   Elliptic-paraboloid bowl chosen by a capture/distance search over the envelope;
   facets are source-direction cells, each aimed at a zone of a designed far-field
   intensity shape I(h,v) and given an anisotropic (vg) tile: horizontal sigma
   floored for smoothness, vertical sigma at the facet's source-image minimum near
   the cut-off. Facet->zone assignment reserves low-vertical-blur facets for the
   cut-off band; three judge-trace calibration rounds then nudge facets near
   failing rows. Deterministic (fixed-seed traces, no clock/random). */
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ss = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

  // ---- designed beam shape (pre-blur, cd at A=22000 scale) ----
  let CUTL = -0.12;
  function cutMain(h) { return h <= 0.5 ? CUTL : Math.min(CUTL + 0.35, CUTL + 0.18 * (h - 0.5)); }
  function cutSlope(h) { return (h > 0.5 && h < 0.5 + 0.35 / 0.18) ? 0.18 : 0; }
  const NTAB = [[0,0.20],[0.15,0.30],[0.4,0.42],[0.8,0.60],[1.3,0.80],[2.0,0.88],[2.8,0.55],[3.8,0.07],[5.0,0.030],[6.5,0.010],[8,0.014],[10,0.005]];
  function lerpTab(tab, x) {
    if (x <= tab[0][0]) return tab[0][1];
    if (x >= tab[tab.length - 1][0]) return tab[tab.length - 1][1];
    for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) { const a = tab[i-1], b = tab[i]; return a[1] + (b[1]-a[1]) * (x-a[0]) / (b[0]-a[0]); }
    return 0;
  }
  function Ides(h, v) {
    const cut = cutMain(h);
    if (v < cut) {
      const d = cut - v, dep = ss((-v - 0.7) / 1.6);
      const wideAmp = (0.22 + 0.10 * ss((2 - h) / 4)) + 0.58 * dep;
      const sigw = Math.min(24, 14 + 2.0 * Math.max(0, -v - 0.5));
      const midAmp = 0.08 + 0.42 * dep;
      const sh = h < 2.2 ? 3.4 : 6.5;
      const hot = 0.95 * Math.exp(-0.5 * ((h - 2.2) / sh) ** 2);
      const wide = wideAmp * Math.exp(-0.5 * (h / sigw) ** 2);
      const mid = midAmp * Math.exp(-0.5 * (h / 7.5) ** 2);
      let I = 22000 * (hot + wide + mid) * lerpTab(NTAB, d);
      if (h < 0.5) I *= (0.32 + 0.68 * ss(d / 2.2));   // left shallow taper: keep plateau just below the cut on the oncoming side low
      return I;
    }
    let I = 170 * Math.exp(-0.5 * ((v - 1.4) / 3.0) ** 2) * Math.exp(-0.5 * (h / 11) ** 2);
    const gate = ss((h + 0.6) / 1.4);
    I += 900 * gate * Math.exp(-0.5 * ((h - 2.2) / 2.4) ** 2) * Math.exp(-0.5 * ((v - 0.55) / 1.0) ** 2);
    return I;
  }

  function solve(input, settings, tools) {
    const V = RF.V, Geo = RF.Geo;
    const src = input.source, S = src.pos.slice();
    const env = input.envelope, refl = input.limits.reflectivity;
    const Nbud = Math.max(1, input.limits.maxFacets | 0);
    const keep = Math.max(env.keepOut || 0, (settings && settings.minDistance) || 0);
    const minDist = keep + 0.8;
    const Dtar = (input.target && input.target.distance) || 25000;
    const Tfar = RF.Engine.designFrame(input.target);
    const srcAxis = V.norm(src.axis || [1, 0, 0]);
    const ItotRel = RF.Source.totalIntegral(src);
    const power = src.power || 1000;
    const Iabs = (u) => {
      const c = clamp(V.dot(u, srcAxis), -1, 1);
      return power * RF.Source.intensity(src, Math.acos(c)) / ItotRel;
    };
    // ---- envelope helpers ----
    const envShrunk = { shape: env.shape, center: env.center.slice(), half: env.half.map(x => x * 0.97), axis: env.axis, keepOut: env.keepOut };
    const envSafe = { shape: env.shape, center: env.center.slice(), half: env.half.map(x => x * 0.998), axis: env.axis, keepOut: env.keepOut };
    const xb = S[0] - (env.center[0] - env.half[0]);
    const xf = (env.center[0] + env.half[0]) - S[0];
    let fPar = clamp(Math.min(xb * 0.78, Math.max(keep + 2.5, xf * 0.45)), keep + 2, Math.max(keep + 2.5, xf * 0.8));
    function halfAt(xrel) {
      const wx = S[0] + xrel;
      if (env.shape === 'ellipsoid') {
        const dd = clamp((wx - env.center[0]) / env.half[0], -0.99, 0.99);
        const fac = Math.sqrt(Math.max(0.02, 1 - dd * dd));
        return [env.half[1] * fac, env.half[2] * fac];
      }
      return [env.half[1], env.half[2]];
    }
    // bowl shape search: capture (directions where the paraboloid fits the envelope)
    // weighted by facet distance (far facets image the filament sharper)
    function bowlParams(fP, xrimRel) {
      const hyz2 = halfAt(xrimRel);
      const Ay2 = Math.max(4, Math.min((env.center[1] + hyz2[0]) - S[1], S[1] - (env.center[1] - hyz2[0])) * 0.98);
      const Az2 = Math.max(4, Math.min((env.center[2] + hyz2[1]) - S[2], S[2] - (env.center[2] - hyz2[1])) * 0.98);
      const srim2 = Math.sqrt(4 * fP * (xrimRel + fP));
      return { sy: clamp(Ay2 / srim2, 0.22, 3.5), sz: clamp(Az2 / srim2, 0.22, 3.5) };
    }
    let fParBest = fPar, syBest = 1, szBest = 1, bestScore = -1;
    for (const fFrac of [0.45, 0.65, 0.85]) {
      const fC = clamp(xb * fFrac, keep + 2, Math.max(keep + 2.5, xf * 0.8));
      for (const xFrac of [0.4, 0.55, 0.7, 0.85, 0.97]) {
        const xr = xf * xFrac;
        const { sy: syC, sz: szC } = bowlParams(fC, xr);
        let score = 0;
        for (let td = 36; td <= 168; td += 4) for (let pd = 0; pd < 360; pd += 15) {
          const th = td * D2R, ph = pd * D2R, s = Math.sin(th);
          const u = [Math.cos(th), s * Math.cos(ph), s * Math.sin(ph)];
          const B = ((u[1] / syC) ** 2 + (u[2] / szC) ** 2) / (4 * fC);
          const tP = B < 1e-14 ? (u[0] > 0 ? 1e12 : fC) : 2 * fC / (Math.sqrt(u[0] * u[0] + 4 * B * fC) - u[0]);
          const tE = Geo.envInterval(envShrunk, S, u)[1];
          if (!(tP > 0) || tP > tE || tP < minDist) continue;
          score += Iabs(u) * s * (4 * D2R) * (15 * D2R) * Math.min(1, tP / 60);
        }
        if (score > bestScore) { bestScore = score; fParBest = fC; syBest = syC; szBest = szC; }
      }
    }
    fPar = fParBest;
    const sy = syBest, sz = szBest;

    function tPar(u) {
      const B = ((u[1] / sy) ** 2 + (u[2] / sz) ** 2) / (4 * fPar);
      if (B < 1e-14) return u[0] > 0 ? 1e12 : fPar;
      return 2 * fPar / (Math.sqrt(u[0] * u[0] + 4 * B * fPar) - u[0]);
    }
    function bowl(u) {
      const tE = Geo.envInterval(envShrunk, S, u)[1];
      if (!(tE > 0)) return null;
      const tP = tPar(u), t = Math.min(tP, tE);
      if (t < minDist) return null;
      const P = [S[0] + u[0] * t, S[1] + u[1] * t, S[2] + u[2] * t];
      if (!Geo.envInside(envSafe, P, 0)) return null;
      return { P, t, capped: tP > tE * 1.0001 };
    }
    const dirTP = (th, ph) => { const s = Math.sin(th); return [Math.cos(th), s * Math.cos(ph), s * Math.sin(ph)]; };
    const thetaRim = new Map();
    function rimTheta(ph) {
      const key = Math.round(ph * 180 / Math.PI * 2) / 2;
      if (thetaRim.has(key)) return thetaRim.get(key);
      let rim = 30;
      for (let td = 88; td >= 26; td -= 1) {
        const u = dirTP(td * D2R, ph), tE = Geo.envInterval(envShrunk, S, u)[1];
        if (tPar(u) > tE) { rim = td + 1; break; }
      }
      thetaRim.set(key, rim);
      return rim;
    }
    // ---- facet cells in source direction space ----
    const facets = [];
    const thLo = 36 * D2R, thHi = 168 * D2R;
    const usableOm = 2 * Math.PI * (Math.cos(52 * D2R) - Math.cos(thHi)) * 1.06;
    const dTh = Math.sqrt(usableOm / Math.max(4, Nbud));
    function cellFlux(thA, thB, phA, phB) {
      let fl = 0; const nt = 3, np = 3;
      for (let i = 0; i < nt; i++) for (let j = 0; j < np; j++) {
        const th = thA + (i + 0.5) / nt * (thB - thA), ph = phA + (j + 0.5) / np * (phB - phA);
        fl += Iabs(dirTP(th, ph)) * Math.sin(th) * ((thB - thA) / nt) * ((phB - phA) / np);
      }
      return fl * refl;
    }
    function makeCell(thA, thB, phA, phB) {
      const thM = 0.5 * (thA + thB), phM = 0.5 * (phA + phB);
      if (thM * R2D < rimTheta(phM) + 0.5) return null;
      let shrink = 1, out = null;
      for (let att = 0; att < 5 && !out; att++) {
        const corners = [[thA, phA], [thA, phB], [thB, phB], [thB, phA]].map(([t, p]) => [thM + (t - thM) * shrink, phM + (p - phM) * shrink]);
        const us = corners.map(([t, p]) => dirTP(t, p));
        const bs = us.map(u => bowl(u));
        if (bs.some(b => !b) || bs.some(b => b.capped)) { shrink *= 0.72; continue; }
        const uc = dirTP(thM, phM), bc = bowl(uc);
        if (!bc || bc.capped) { shrink *= 0.72; continue; }
        out = { P: bc.P, uc, corners: bcost => 0, bowlPts: bs.map(b => b.P), cornerU: us, flux: cellFlux(thA, thB, phA, phB) * (shrink < 1 ? shrink * shrink : 1), thM, phM };
      }
      return out;
    }
    // (placeholder removed below)
    facets.length = 0;
    let band = 0;
    for (let thA = thLo; thA < thHi - 1e-9; thA += dTh, band++) {
      const thB = Math.min(thHi, thA + dTh), thM = 0.5 * (thA + thB);
      const nph = Math.max(3, Math.round(2 * Math.PI * Math.sin(thM) / dTh));
      const dph = 2 * Math.PI / nph, off = (band % 2) * 0.5 * dph;
      const warp = (u) => u - 0.38 * Math.sin(2 * u);
      for (let j = 0; j < nph; j++) {
        const phA = warp(off + j * dph), phB = warp(off + (j + 1) * dph);
        const c = makeCell(thA, thB, phA, phB);
        if (c) facets.push(c);
      }
    }
    // central back facet (cone beyond thHi)
    {
      const ring = [], uRing = [];
      for (let k = 0; k < 12; k++) { const ph = k * Math.PI / 6, u = dirTP(thHi, ph), b = bowl(u); if (!b) { ring.length = 0; break; } ring.push(b.P); uRing.push(u); }
      const bc = bowl([-1, 0, 0]);
      if (ring.length === 12 && bc) {
        let fl = 0; const nt = 4, np = 12;
        for (let i = 0; i < nt; i++) for (let j = 0; j < np; j++) {
          const th = thHi + (i + 0.5) / nt * (Math.PI - thHi), ph = (j + 0.5) / np * 2 * Math.PI;
          fl += Iabs(dirTP(th, ph)) * Math.sin(th) * ((Math.PI - thHi) / nt) * (2 * Math.PI / np);
        }
        facets.push({ P: bc.P, uc: [-1, 0, 0], bowlPts: ring, cornerU: uRing, flux: fl * refl, thM: Math.PI, phM: 0 });
      }
    }
    // if too many cells, drop lowest-flux rim cells deterministically (keep first N by flux rank then restore order)
    if (facets.length > Nbud) {
      const idx = facets.map((f, i) => i).sort((a, b) => facets[b].flux - facets[a].flux || a - b);
      const keepSet = new Set(idx.slice(0, Nbud));
      for (let i = facets.length - 1; i >= 0; i--) if (!keepSet.has(i)) facets.splice(i, 1);
    }
    const PhiAvail = facets.reduce((s, f) => s + f.flux, 0);
    if (!facets.length || !(PhiAvail > 0)) return { surfaces: [], notes: ['no facets fit'] };
    // ---- nominal source-image blur per facet ----
    const Znom = V.add(S, V.mul(RF.FarField.dirOf(0, -1, (input.spec && input.spec.conv) || 'A'), Dtar));
    for (const f of facets) {
      f.sigMinH = 1.0; f.sigMinV = 1.0;
      try {
        const diF = V.dist(f.P, Znom);
        const fq = Geo.facetQuadric(f.P, S, Znom, diF);
        const fr = RF.Solver.facetFrame(fq, null);
        const apCov = RF.Solver.apertureCov({ kind: 'poly', pts3: f.bowlPts }, f.P, fr.ex, fr.ey);
        const tm = RF.Solver.tileModel(Tfar, src, { P: f.P, S0: S, Z: Znom, flat: false, di: diF, apCov });
        if (tm && tm.ok) {
          f.sigMinH = Math.sqrt(Math.max(0, tm.covS[0])) / Dtar * R2D;
          f.sigMinV = Math.sqrt(Math.max(0, tm.covS[2])) / Dtar * R2D;
        }
      } catch (e) { /* keep defaults */ }
    }
    // ---- target zones by recursive flux split of Ides grid ----
    const cells = [];
    {
      const dh = 0.25;
      for (let h = -27; h <= 27; h += dh) for (let v = -9; v <= 8; v += dh) {
        const I = Ides(h, v); if (I < 1.5) continue;
        cells.push({ h, v, om: Math.cos(v * D2R) * dh * D2R * dh * D2R, f: I * Math.cos(v * D2R) * dh * D2R * dh * D2R });
      }
    }
    const totDes = cells.reduce((s, c) => s + c.f, 0);
    const scaleI = PhiAvail / totDes;
    const zoneFluxOf = (z) => z.reduce((s, c) => s + c.f, 0) * scaleI;
    function kdSplit(regionCells, n) {
      let zs = [regionCells];
      while (zs.length < n) {
        let bi = 0, bf = -1;
        zs.forEach((z, i) => { const fl = zoneFluxOf(z); if (fl > bf) { bf = fl; bi = i; } });
        const z = zs.splice(bi, 1)[0];
        if (z.length < 2) { zs.push(z); break; }
        let mh = 0, mv = 0; z.forEach(c => { mh += c.f * c.h; mv += c.f * c.v; });
        const tf = z.reduce((s, c) => s + c.f, 0); mh /= tf; mv /= tf;
        let vh = 0, vv = 0; z.forEach(c => { vh += c.f * (c.h - mh) ** 2; vv += c.f * (c.v - mv) ** 2; });
        const ax = vh >= vv ? 'h' : 'v';
        const sorted = z.slice().sort((a, b) => a[ax] - b[ax] || a.h - b.h || a.v - b.v);
        let acc = 0, cut = sorted.length - 1;
        for (let i = 0; i < sorted.length - 1; i++) { acc += sorted[i].f; if (acc >= tf / 2) { cut = i + 1; break; } }
        zs.push(sorted.slice(0, cut), sorted.slice(cut));
      }
      return zs;
    }
    const Nf = facets.length;
    const nPatch = Nf >= 50 ? 2 : 1, nGlow = Nf >= 60 ? 4 : 2, nMain = Math.max(1, Nf - nPatch - nGlow);
    const mainCells = [], patchCells = [], glowCells = [];
    for (const c of cells) {
      const cut = cutMain(c.h);
      if (c.v < cut) mainCells.push(c);
      else if (c.h >= -1 && c.h <= 6.5 && c.v <= 2.4) patchCells.push(c);
      else if (c.v <= 6) glowCells.push(c);
    }
    let zones = [];
    const zMain = kdSplit(mainCells, nMain);
    const zPatch = patchCells.length ? kdSplit(patchCells, Math.min(nPatch, patchCells.length)) : [];
    const zGlow = glowCells.length ? kdSplit(glowCells, Math.min(nGlow, glowCells.length)) : [];
    zones = zMain.map(z => ({ cells: z, region: 'main' })).concat(zPatch.map(z => ({ cells: z, region: 'patch' })), zGlow.map(z => ({ cells: z, region: 'glow' })));
    while (zones.length > facets.length) zones.pop();
    const zoneStats = zones.map(({ cells: z, region }, zi) => {
      let W = 0, mh = 0, mv = 0, om = 0, edge = 0;
      z.forEach(c => { W += c.f; mh += c.f * c.h; mv += c.f * c.v; om += c.om; if (Math.abs(c.v - cutMain(c.h)) < 0.75) edge += c.f; });
      mh /= W; mv /= W;
      let chh = 0, chv = 0, cvv = 0;
      z.forEach(c => { chh += c.f * (c.h - mh) ** 2; chv += c.f * (c.h - mh) * (c.v - mv) ** 2 * 0 + c.f * (c.h - mh) * (c.v - mv); cvv += c.f * (c.v - mv) ** 2; });
      return { zi, region, flux: W * scaleI, om, hc: mh, vc: mv, sigH: Math.sqrt(chh / W), sigV: Math.sqrt(cvv / W), Iavg: W * scaleI / om, edgeFrac: edge / W };
    });
    const maxIavg = Math.max(...zoneStats.map(z => z.Iavg), 1);
    // ---- greedy assignment: critical zones first ----
    // zone classification + priority groups
    for (const z of zoneStats) {
      const cutZ = cutMain(z.hc);
      z.dCut = cutZ - z.vc;
      z.belowNear = z.vc < cutZ && z.dCut < 2.4;
      z.above = z.vc >= cutZ;
      z.isEdge = z.region === 'main' && z.dCut < 1.0;
      z.tSigH = clamp(1.38 * z.sigH, 1.25, 3.0);
      z.tSigV = clamp(1.38 * z.sigV, 1.25, 3.0);
      if (z.region === 'patch') { z.tSigH = Math.max(z.tSigH, 1.8); z.tSigV = Math.max(z.tSigV, 1.2); }
      if (z.region === 'glow') { z.tSigH = Math.max(z.tSigH, 2.6); z.tSigV = Math.max(z.tSigV, 2.2); }
    }
    const grp = (z) => {
      if (z.region === 'patch' || z.region === 'glow') return 4;
      const d = z.dCut;
      if (z.hc >= -5.5 && z.hc <= 0 && d < 2.6) return 0;
      if (z.hc < 0.5 && d < 1.0) return 1;
      if (z.hc >= 0.5 && d < 2.2) return 2;
      if (z.hc < 0.5 && d < 2.6) return 3;
      if (d < 3.6) return 5;
      return 6;
    };
    const order = zoneStats.slice().sort((a, b) => {
      const ga = grp(a), gb = grp(b);
      if (ga !== gb) return ga - gb;
      if (ga === 0) { const da = Math.abs(a.hc + 2.5), db = Math.abs(b.hc + 2.5); if (Math.abs(da - db) > 1e-9) return da - db; }
      if (ga >= 1 && ga <= 3) { if (Math.abs(a.dCut - b.dCut) > 1e-9) return a.dCut - b.dCut; }
      return (b.Iavg - a.Iavg) || a.zi - b.zi;
    });
    const remaining = new Set(facets.map((_, i) => i));
    const assign = new Map();
    for (const z of order) {
      const g = grp(z);
      let best = -1, bc = Infinity;
      for (const fi of remaining) {
        const f = facets[fi];
        const logF = Math.log(Math.max(1e-9, f.flux) / Math.max(1e-9, z.flux));
        const peakEst = f.flux / (2 * Math.PI * (Math.min(3.2, Math.max(1.55, f.sigMinH)) * D2R) * (f.sigMinV * D2R));
        const peakPen = peakEst > 1.3 * z.Iavg ? 20 * ((peakEst / (1.3 * z.Iavg)) - 1) ** 2 : 0;
        const hPen = f.sigMinH < 1.0 ? 6 * (1.0 - f.sigMinH) ** 2 : 0;
        let cost;
        if (g === 0) cost = 30 * Math.max(0, f.sigMinV - 0.7) ** 2 + 6 * f.sigMinV * f.sigMinV + 2 * logF * logF + peakPen + hPen;
        else if (g === 1) cost = 30 * Math.max(0, f.sigMinV - 0.55) ** 2 + 6 * f.sigMinV * f.sigMinV + 2 * logF * logF + peakPen + hPen;
        else if (g === 2) cost = 20 * Math.max(0, f.sigMinV - 0.7) ** 2 + 5 * f.sigMinV * f.sigMinV + 2 * logF * logF + peakPen + hPen;
        else if (g === 3) cost = 20 * Math.max(0, f.sigMinV - 0.85) ** 2 + 4 * f.sigMinV * f.sigMinV + 3 * logF * logF + peakPen;
        else if (g === 4) cost = 0.5 * logF * logF - 0.4 * f.sigMinH * f.sigMinV;
        else if (g === 5) cost = 6 * Math.max(0, f.sigMinV - 0.95) ** 2 + 2 * f.sigMinV * f.sigMinV + 2 * logF * logF + 0.5 * peakPen;
        else cost = -1.5 * f.sigMinV * f.sigMinV - 0.3 * f.sigMinH * f.sigMinV + 1.5 * logF * logF;
        if (cost < bc - 1e-15) { bc = cost; best = fi; }
      }
      if (best < 0) break;
      remaining.delete(best); assign.set(best, z);
    }
    // ---- build surfaces (buildOne is reused by the trace calibration below) ----
    const surfaces = [], intent = [];
    const conv = (input.spec && input.spec.conv) || 'A';
    function tileCovFq(fq, P, apCov) {
      const fr = RF.Solver.facetFrame(fq, null);
      const rs = V.dist(P, S), h = 1e-4 * rs;
      const c0 = RF.Solver.surfPoint(fq, P, fr.ex, fr.ey, 0, 0);
      if (!c0) return null;
      if (!RF.Solver.land(Tfar, S, c0.X, c0.n)) return null;
      const lx = (x, y) => { const s = RF.Solver.surfPoint(fq, P, fr.ex, fr.ey, x, y); return s && RF.Solver.land(Tfar, S, s.X, s.n); };
      const a1 = lx(h, 0), a2 = lx(-h, 0), b1 = lx(0, h), b2 = lx(0, -h);
      if (!a1 || !a2 || !b1 || !b2) return null;
      const JA = [[(a1[0] - a2[0]) / (2 * h), (b1[0] - b2[0]) / (2 * h)], [(a1[1] - a2[1]) / (2 * h), (b1[1] - b2[1]) / (2 * h)]];
      const JS = [[0, 0, 0], [0, 0, 0]];
      for (let a = 0; a < 3; a++) {
        const d = [0, 0, 0]; d[a] = h;
        const p1 = RF.Solver.land(Tfar, V.add(S, d), c0.X, c0.n), p2 = RF.Solver.land(Tfar, V.sub(S, d), c0.X, c0.n);
        if (!p1 || !p2) return null;
        JS[0][a] = (p1[0] - p2[0]) / (2 * h); JS[1][a] = (p1[1] - p2[1]) / (2 * h);
      }
      const SS = RF.Source.extentCov(src);
      const cong = (J, C2or3, isAp) => {
        const C = isAp ? [[C2or3[0], C2or3[1]], [C2or3[1], C2or3[2]]] : null;
        const out = [0, 0, 0];
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
          let s = 0;
          for (let a = 0; a < J[i].length; a++) for (let b = 0; b < J[j].length; b++) {
            s += J[i][a] * (isAp ? C[a][b] : SS[3 * a + b]) * J[j][b];
          }
          if (i === 0 && j === 0) out[0] = s; else if (i === 0 && j === 1) out[1] = s; else if (i === 1 && j === 1) out[2] = s;
        }
        return out;
      };
      const cA = cong(JA, apCov, true), cS = cong(JS, null, false);
      return [cA[0] + cS[0], cA[1] + cS[1], cA[2] + cS[2]];
    }
    function solveVg(f, Z) {
      const tH = f.tSigH * D2R * Dtar, tV = f.tSigV * D2R * Dtar;
      const sigAt = (v1, v2) => {
        try {
          const fq = Geo.facetQuadric2(f.P, S, Z, [v1, v2], [0, 0, 1]);
          const fr = RF.Solver.facetFrame(fq, null);
          const apCov = RF.Solver.apertureCov({ kind: 'poly', pts3: f.bowlPts }, f.P, fr.ex, fr.ey);
          const cov = tileCovFq(fq, f.P, apCov);
          return cov ? [Math.sqrt(Math.max(0, cov[0])), Math.sqrt(Math.max(0, cov[2]))] : null;
        } catch (e) { return null; }
      };
      let v1 = 0, v2 = 0;
      const bisectAxis = (isV, target) => {
        const cur = isV ? [v1, v2] : [v1, v2];
        const get = (x) => { const s = isV ? sigAt(x, v2) : sigAt(v1, x); return s ? (isV ? s[1] : s[0]) : null; };
        const sLo = get(1 / Dtar);
        if (sLo === null) return null;
        if (sLo >= target) return 1 / Dtar;
        let lo = 1 / Dtar, hi = 0.02;
        const sHi = get(hi);
        if (sHi === null) return null;
        if (sHi < target) return hi;
        for (let it = 0; it < 9; it++) {
          const mid = 0.5 * (lo + hi), sm = get(mid);
          if (sm === null) return null;
          if (sm < target) lo = mid; else hi = mid;
        }
        return 0.5 * (lo + hi);
      };
      for (let round = 0; round < 3; round++) {
        const nv1 = bisectAxis(true, tV); if (nv1 === null) return null; v1 = nv1;
        const nv2 = bisectAxis(false, tH); if (nv2 === null) return null; v2 = nv2;
      }
      return [v1, v2];
    }
    function computeDi(f, Z) {
      const diFocus = V.dist(f.P, Z);
      try {
        const fq0 = Geo.facetQuadric(f.P, S, Z, diFocus);
        const fr0 = RF.Solver.facetFrame(fq0, null);
        const apCov = RF.Solver.apertureCov({ kind: 'poly', pts3: f.bowlPts }, f.P, fr0.ex, fr0.ey);
        const sigDes = clamp(Math.sqrt((f.tSigH || 1.3) * (f.tSigV || 1.3)), 0.3, 5.5);
        const sv = RF.Solver.solveVergence(Tfar, src, { P: f.P, S0: S, Z, apCov }, sigDes * Dtar * D2R);
        if (sv && sv.ok && isFinite(sv.di) && sv.di > 0) return sv.di;
        if (sv && sv.ok && !isFinite(sv.di)) return 1e308;
      } catch (e) { /* keep focus */ }
      return diFocus;
    }
    function buildOne(f) {
      const ha = clamp(f.aimH, -27, 27), va = clamp(f.aimV, -9, 8);
      f.aimH = ha; f.aimV = va;
      const dir = RF.FarField.dirOf(ha, va, conv);
      const Z = V.add(S, V.mul(dir, Dtar));
      const tryBuild = (fq) => {
        const buildPts = (shrinkF) => {
          const pts = [];
          for (const u of f.cornerU) {
            const uu = V.norm(V.add(V.mul(f.uc, 1 - shrinkF), V.mul(u, shrinkF)));
            const roots = Geo.quadricRay(fq.A, fq.b, f.P, S, uu).filter(tt => tt > 0);
            if (!roots.length) return null;
            const want = V.dist(f.P, S);
            const tt = roots.reduce((m, x) => Math.abs(x - want) < Math.abs(m - want) ? x : m, Infinity);
            pts.push(V.madd(S, uu, tt));
          }
          return pts;
        };
        for (let shrinkF = 1; shrinkF >= 0.45; shrinkF *= 0.85) {
          const cand = buildPts(shrinkF); if (!cand) continue;
          if (!cand.every(pt => Geo.envInside(envSafe, pt, 0) && V.dist(pt, S) >= minDist * 0.98)) continue;
          let okMid = true;
          for (let k = 0; k < cand.length; k++) {
            const a = cand[k], b = cand[(k + 1) % cand.length];
            const midDir = V.norm(V.sub(V.mul(V.add(a, b), 0.5), S));
            const roots = Geo.quadricRay(fq.A, fq.b, f.P, S, midDir).filter(tt => tt > 0);
            if (roots.length) {
              const want = V.dist(V.mul(V.add(a, b), 0.5), S);
              const tt = roots.reduce((m, x) => Math.abs(x - want) < Math.abs(m - want) ? x : m, Infinity);
              if (!Geo.envInside(envSafe, V.madd(S, midDir, tt), 0)) { okMid = false; break; }
            }
          }
          if (okMid) return cand;
        }
        return null;
      };
      // anisotropic (vg) tile first; scalar-di fallback
      const vg = solveVg(f, Z);
      if (vg) {
        const fq = Geo.facetQuadric2(f.P, S, Z, vg, [0, 0, 1]);
        const pts3 = tryBuild(fq);
        if (pts3) return { type: 'facet', id: f.id, P: f.P.slice(), S0: S.slice(), Z, flat: false, vg, ax: [0, 0, 1], di: 1e308,
          clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
          info: { zone: f.fi, flux: f.flux, sigMinH: f.sigMinH, sigMinV: f.sigMinV, aimHV: [ha, va] } };
      }
      const di = computeDi(f, Z);
      const fq2 = Geo.facetQuadric(f.P, S, Z, di);
      const pts3 = tryBuild(fq2);
      if (!pts3) return null;
      return { type: 'facet', id: f.id, P: f.P.slice(), S0: S.slice(), Z, flat: false, di,
        clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
        info: { zone: f.fi, flux: f.flux, sigMinH: f.sigMinH, sigMinV: f.sigMinV, aimHV: [ha, va] } };
    }
    let placed = 0;
    const builtFacets = [];
    facets.forEach((f, fi) => {
      const z = assign.get(fi); if (!z) return;
      f.fi = fi; f.zone = z;
      let ha = z.hc, va = z.vc;
      const slope = cutSlope(ha);
      const nUp2 = (() => { const L = Math.hypot(slope, 1); return [-slope / L, 1 / L]; })();
      const cutHere = cutMain(ha);
      const bandAim = z.region === 'main' && z.dCut < 2.6 && (ha < 0.5 || z.dCut < 2.2) && va < cutHere;
      if (bandAim && f.sigMinV <= 0.95) {
        ha = z.hc; va = cutMain(ha) - (0.15 + 1.0 * f.sigMinV);
      } else if (bandAim) {
        const delta = clamp(0.8 * f.sigMinV, 0.08, 0.6);
        ha -= delta * nUp2[0]; va -= delta * nUp2[1];
      } else if (z.region === 'main' && z.belowNear && va < cutHere && (cutHere - va) < 1.4) {
        const delta = clamp(0.5 * f.sigMinV, 0.08, 0.5);
        ha -= delta * nUp2[0]; va -= delta * nUp2[1];
      }
      if (z.region === 'glow') va = Math.min(va, 2.2);
      if (z.region === 'patch') { ha = clamp(z.hc, 0.8, 3.6); va = 0.55; }
      f.aimH = ha; f.aimV = va;
      const dCutF = cutMain(z.hc) - z.vc;
      if (z.region === 'patch' || z.region === 'glow') {
        const sg = Math.sqrt(Math.max(1e-9, f.flux) / (2 * Math.PI * Math.max(1e-9, z.Iavg))) * R2D;
        f.tSigH = f.tSigV = z.region === 'patch' ? clamp(sg, 2.0, 3.0) : clamp(sg, 2.6, 3.6);
      } else if (dCutF < 2.6) {
        f.tSigV = f.sigMinV;
        f.tSigH = clamp(1.38 * z.sigH, 2.2, 3.4);
      } else if (dCutF < 3.6) {
        f.tSigV = Math.min(Math.max(1.38 * z.sigV, f.sigMinV), Math.max(0.95, f.sigMinV));
        f.tSigH = clamp(1.38 * z.sigH, 2.2, 3.4);
      } else {
        f.tSigV = Math.max(1.38 * z.sigV, f.sigMinV);
        f.tSigH = clamp(1.38 * z.sigH, 2.2, 3.4);
      }
      f.aimH0 = f.aimH; f.aimV0 = f.aimV; f.tSigH0 = f.tSigH; f.tSigV0 = f.tSigV; f.boostTot = 1;
      f.id = 'F' + placed;
      const surf = buildOne(f);
      if (!surf) return;
      f.surf = surf;
      surfaces.push(surf);
      intent.push({ facet: surf.id, cells: [] });
      builtFacets.push(f);
      placed++;
    });
    // ---- trace calibration: build -> judge trace -> nudge facets near failing rows -> rebuild ----
    const calibNotes = [];
    const itemByName = {};
    if (input.spec && input.spec.items) for (const it of input.spec.items) itemByName[it.name] = it;
    if (tools.trace && input.spec && surfaces.length) {
      for (let round = 0; round < 3; round++) {
        let tr = null;
        try { tr = tools.trace(surfaces, { rays: 650000, spec: true, seed: input.seed | 0 }); } catch (e) { break; }
        if (!tr || !tr.spec || !tr.spec.rows) break;
        const touched = new Set();
        for (const row of tr.spec.rows) {
          if (!row || !row.at || row.kind === 'gradient' || row.kind === 'linearity') continue;
          const isMin = !!row.isMin;
          let level = 0;
          if (row.verdict === 'fail') level = 2;
          else if (row.verdict === 'unsure' && (isMin ? row.value < row.bound * 1.08 : row.value > row.bound * 0.92)) level = 1;
          if (!level) continue;
          const loc = row.at;
          const radius = isMin ? (level === 2 ? 2.2 : 1.6) : (level === 2 ? 4.0 : 3.0);
          for (const f of builtFacets) {
            const dh = f.aimH - loc[0], dv = f.aimV - loc[1];
            const dist = Math.hypot(dh, dv);
            if (dist >= radius || dist < 1e-6) continue;
            if (isMin) {
              const step = level === 2 ? 0.3 : 0.25;
              f.aimH -= dh / dist * step; f.aimV -= dv / dist * step;
              f.boostTot = 1; f.tSigH0 = f.sigMinH; f.tSigV0 = f.sigMinV; f.tSigH = f.tSigH0; f.tSigV = f.tSigV0;
              touched.add(f);
            } else {
              const push = level === 2 ? 0.5 : 0.35;
              if (dist < 0.08) { f.aimV -= push; }
              else { f.aimH += dh / dist * push; f.aimV += dv / dist * push; }
              if (dist < 0.8) {
                f.boostTot = Math.min(4.0, (f.boostTot || 1) * 1.6);
                f.tSigH = clamp((f.tSigH0 || f.tSigH || 1.3) * f.boostTot, 0.3, 5.5);
                f.tSigV = clamp((f.tSigV0 || f.tSigV || 1.3) * f.boostTot, 0.3, 5.5);
              }
              touched.add(f);
            }
          }
          // zone-max rows: also push facets aimed inside (or just below) the whole zone poly, not only near the brightest sample
          if (!isMin && row.kind === 'zone') {
            const it = itemByName[row.name];
            if (it && it.poly) {
              const hs = it.poly.map(q => q[0]), vs = it.poly.map(q => q[1]);
              const h0 = Math.min(...hs) - 1.5, h1 = Math.max(...hs) + 1.5, v0 = Math.min(...vs), v1 = Math.max(...vs);
              for (const f of builtFacets) {
                if (f.zp) continue;
                if (f.aimH < h0 || f.aimH > h1) continue;
                if (f.aimV >= v0 - 2.5 && f.aimV < v0) { f.aimV -= 0.4; f.zp = true; touched.add(f); }
                else if (f.aimV >= v0 && f.aimV <= v1 + 1.0) {
                  f.zp = true;
                  f.aimV += (f.aimV < 0.5 * (v0 + v1) ? -0.4 : 0.4);
                  if (Math.abs(f.aimV - loc[1]) < 0.45) { f.tSigH = clamp((f.tSigH || 1.3) * 1.5, 0.3, 5.5); f.tSigV = clamp((f.tSigV || 1.3) * 1.5, 0.3, 5.5); }
                  touched.add(f);
                }
              }
            }
          }
        }
        if (!touched.size) break;
        let rebuilt = 0;
        for (const f of touched) {
          const dx0 = f.aimH - f.aimH0, dy0 = f.aimV - f.aimV0, dd0 = Math.hypot(dx0, dy0);
          if (dd0 > 1.4) { f.aimH = f.aimH0 + dx0 / dd0 * 1.4; f.aimV = f.aimV0 + dy0 / dd0 * 1.4; }
          const surf = buildOne(f);
          if (!surf) continue;
          f.surf.Z = surf.Z; f.surf.di = surf.di; f.surf.vg = surf.vg; f.surf.ax = surf.ax; f.surf.clip.pts3 = surf.clip.pts3; f.surf.info.aimHV = surf.info.aimHV;
          rebuilt++;
        }
        calibNotes.push('calib round ' + (round + 1) + ': nudged ' + touched.size + ' facets (' + rebuilt + ' rebuilt)');
        if (!rebuilt) break;
      }
    }
    if (tools.progress) tools.progress(1);
    return { surfaces, intent, notes: ['custom reflector: ' + placed + ' facets, PhiAvail ' + Math.round(PhiAvail) + ' lm, scaleI ' + scaleI.toFixed(2) + ', fPar ' + fPar.toFixed(1) + ' sy ' + sy.toFixed(2) + ' sz ' + sz.toFixed(2)].concat(calibNotes) };
  }

  RF.Solvers.register({
    id: 'hl-custom', name: 'HL faceted reflector (FMVSS LB2V)', version: '1.0', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
