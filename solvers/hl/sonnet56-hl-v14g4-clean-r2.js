/* Flux headlamp bench: sonnet56-hl-v14g4-clean-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-sonnet56-hl-v14g4-clean-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — "filament mosaic": a faceted-reflector US low beam for an axial-filament halogen bulb.
 *
 * Geometry: about 100 facets on a paraboloid that fills the housing, each with its focus at the filament centre.
 * Each facet gets an aim (H, V) and a horizontal fan.  For every candidate the solver computes the facet's own
 * far-field image of the real filament (cap, visor and second hits on the reflector included), then assigns aims and
 * fans by coordinate descent against a target beam built from input.spec.  A few narrow strips supply the sign light
 * above the cut-off, and a flat visor keeps the bulb's direct light out of the sky.  Up to three variants of the
 * design are traced (nominal and two off-centre bulbs) and the best estimated one is returned.  Deterministic.
 * See NOTES.md for measurements and ROADBLOCKS.md for limits.  The beam shape assumes right-hand traffic. */
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  // ---------------------------------------------------------------- far-field working grid
  const H0 = -50, DH = 0.5, NH = 200, V0 = -12, DV = 0.1, NV = 370, NC = NH * NV;
  const hOf = (i) => H0 + (i + 0.5) * DH, vOf = (j) => V0 + (j + 0.5) * DV;
  const OMEGA = new Float64Array(NV);
  for (let j = 0; j < NV; j++) OMEGA[j] = DH * D2R * DV * D2R * Math.cos(vOf(j) * D2R);

  const interp = (tab, x) => {
    if (x <= tab[0][0]) return tab[0][1];
    for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) { const a = tab[i - 1], b = tab[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }
    return tab[tab.length - 1][1];
  };

  // ---------------------------------------------------------------- filament samples (Lambertian skin)
  function filament(src, nAng, nAx) {
    const R = src.radius || 0.7, L = src.length || 4.5, S = src.pos, pts = [];
    const skin = 2 * Math.PI * R * (L + R), lum = src.power / (Math.PI * skin);
    const sideA = 2 * Math.PI * R * L / (nAng * nAx);
    for (let k = 0; k < nAng; k++) for (let m = 0; m < nAx; m++) {
      const al = (k + 0.5 + 0.37 * (m % 2)) / nAng * 2 * Math.PI, t = ((m + 0.5) / nAx - 0.5) * L;
      const c = Math.cos(al), s = Math.sin(al);
      pts.push([S[0] + t, S[1] + R * c, S[2] + R * s, 0, c, s, sideA * lum]);
    }
    for (const sg of [-1, 1]) for (let k = 0; k < 3; k++) {
      const al = k / 3 * 2 * Math.PI + (sg > 0 ? 0.5 : 0), rr = R * 0.66;
      pts.push([S[0] + sg * L / 2, S[1] + rr * Math.cos(al), S[2] + rr * Math.sin(al), sg, 0, 0, Math.PI * R * R / 3 * lum]);
    }
    return pts;
  }

  // ---------------------------------------------------------------- reflector base: paraboloid(s) inside the envelope
  function basePoint(S, f, rho, phi) { return [S[0] + rho * rho / (4 * f) - f, S[1] + rho * Math.cos(phi), S[2] + rho * Math.sin(phi)]; }
  function rhoMax(RF, env, S, f, phi, margin) {
    const inner = { shape: env.shape, axis: env.axis, center: env.center, half: env.half.map((h) => h - margin) };
    let rho = 0.3 * f;
    if (!RF.Geo.envInside(inner, basePoint(S, f, rho, phi))) return 0;
    let step = 2;
    while (step > 0.05) {
      if (rho + step < 2000 && RF.Geo.envInside(inner, basePoint(S, f, rho + step, phi))) rho += step; else step /= 2;
    }
    return rho;
  }
  function backDepth(RF, env, S, margin) {
    const inner = { shape: env.shape, axis: env.axis, center: env.center, half: env.half.map((h) => h - margin) };
    let d = 0;
    for (let step = 4; step > 0.05;) { if (RF.Geo.envInside(inner, [S[0] - d - step, S[1], S[2]])) d += step; else step /= 2; if (d > 1000) break; }
    return d;
  }
  const thetaOf = (f, rho) => 2 * Math.atan2(2 * f, rho);
  // flux of a sin(theta) emitter between theta and pi (normalised to the whole sphere)
  const fluxBehind = (th) => 1 - (th / 2 - Math.sin(2 * th) / 4) / (Math.PI / 2);

  function chooseFocal(RF, env, S, keep, opt, ph0, ph1) {
    const depth = backDepth(RF, env, S, 0.8);
    const fMin = keep + 2, fMax = Math.max(fMin, depth - 0.5);
    let best = null;
    for (let k = 0; k <= 24; k++) {
      const f = fMin + (fMax - fMin) * k / 24;
      let cap = 0, size = 0;
      const NP = ph0 === undefined ? 36 : 5;
      for (let p = 0; p < NP; p++) {
        const phi = ph0 === undefined ? (p + 0.5) / NP * 2 * Math.PI : ph0 + (ph1 - ph0) * p / (NP - 1), rm = rhoMax(RF, env, S, f, phi, 0.8);
        const th = rm > 0 ? thetaOf(f, rm) : Math.PI;
        cap += fluxBehind(th) / NP;
        // image-size merit: flux-weighted inverse distance (bigger reflector => smaller filament images)
        let s = 0;
        for (let q = 0; q < 16; q++) {
          const t = th + (Math.PI - th) * (q + 0.5) / 16, r = 2 * f / (1 - Math.cos(t));
          s += Math.sin(t) ** 2 * (Math.PI - th) / 16 * Math.min(1.4, r / 60);
        }
        size += s / (Math.PI / 2) / NP;
      }
      if (!best || size > best.size) best = { f, size, cap };
    }
    return best;
  }

  // ---------------------------------------------------------------- facet cells
  function makeCells(RF, env, S, fOne, count, opt) {
    const ns = opt.sectors, nr = Math.max(1, Math.floor(count / ns));
    // spare facets go to the sectors beside the bulb, whose filament images lie flat (the useful ones for a cut-off)
    const side = [...Array(ns).keys()].sort((a, b) => Math.abs(Math.cos((b + 0.5) / ns * 2 * Math.PI)) - Math.abs(Math.cos((a + 0.5) / ns * 2 * Math.PI)) || a - b);
    const extra = new Set(side.slice(0, Math.max(0, count - nr * ns)));
    const cells = [];
    for (let p = 0; p < ns; p++) {
      const ph0 = (p / ns) * 2 * Math.PI, ph1 = ((p + 1) / ns) * 2 * Math.PI;
      // each sector may use its own focal length (a wide housing lets the side facets sit farther from the bulb)
      let f = fOne;
      if (opt.perSector > 0) f = fOne + opt.perSector * (chooseFocal(RF, env, S, env.keepOut || 5, opt, ph0, ph1).f - fOne);
      // a paraboloid's points lie at distance f + rho^2 / 4f from its focus, so a minimum distance is a minimum radius
      const rho0 = Math.max(0.35 * f, 5, Math.sqrt(Math.max(0, 4 * f * ((opt.minDistance || 0) - f))));
      const r0 = rhoMax(RF, env, S, f, ph0, 0.9), r1 = rhoMax(RF, env, S, f, ph1, 0.9), rm = (r0 + r1) / 2;
      if (!(rm > rho0 * 1.15)) continue;
      // ring boundaries: equal mix of flux and radius
      const bounds = [];
      const fl = (rho) => fluxBehind(thetaOf(f, rho));
      const flux0 = fl(rho0), flux1 = fl(rm), rings = nr + (extra.has(p) ? 1 : 0);
      const mix = (rho) => opt.ringMix * (fl(rho) - flux0) / (flux1 - flux0) + (1 - opt.ringMix) * (rho - rho0) / (rm - rho0);
      for (let k = 0; k <= rings; k++) {
        let lo = rho0, hi = rm;
        for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (mix(m) < k / rings) lo = m; else hi = m; }
        bounds.push(k === 0 ? 0 : k === rings ? 1 : ((lo + hi) / 2 - rho0) / (rm - rho0));
      }
      for (let k = 0; k < rings; k++) cells.push({ ph0, ph1, r0, r1, rho0, t0: bounds[k], t1: bounds[k + 1], f });
    }
    return cells;
  }
  // (u along phi, w along rho) in [0,1]^2 -> (rho, phi)
  function cellParam(c, u, w) {
    const phi = c.ph0 + (c.ph1 - c.ph0) * u, rim = c.r0 + (c.r1 - c.r0) * u, t = c.t0 + (c.t1 - c.t0) * w;
    return [c.rho0 + (rim - c.rho0) * t, phi, rim - c.rho0];
  }

  function sampleCell(c, S, fil, cap, nu, nw) {
    const Q = [], f = c.f;
    for (let a = 0; a < nu; a++) for (let b = 0; b < nw; b++) {
      const u = (a + 0.5) / nu, w = (b + 0.5 + 0.31 * ((a % 3) - 1)) / nw;
      const [rho, phi, span] = cellParam(c, u, w);
      const q = basePoint(S, f, rho, phi);
      const th = thetaOf(f, rho), dOm = Math.sin(th) * (4 * f / (rho * rho + 4 * f * f)) * (span * (c.t1 - c.t0) / nw) * ((c.ph1 - c.ph0) / nu);
      const sx = S[0] - q[0], sy = S[1] - q[1], sz = S[2] - q[2], r = Math.hypot(sx, sy, sz);
      Q.push({ q, s: [sx / r, sy / r, sz / r], r, dOm });
    }
    const P = basePoint(S, f, ...cellParam(c, 0.5, 0.5).slice(0, 2));
    let half = 0;
    for (const e of Q) half = Math.max(half, Math.abs(e.q[1] - P[1]));
    half *= nu / Math.max(1, nu - 1);
    // precompute rays filament -> surface point: unit direction and flux
    const n = Q.length * fil.length, U = new Float32Array(n * 3), W = new Float32Array(n), qi = new Uint16Array(n);
    let m = 0, total = 0;
    for (let k = 0; k < Q.length; k++) {
      const e = Q[k];
      for (const F of fil) {
        const dx = e.q[0] - F[0], dy = e.q[1] - F[1], dz = e.q[2] - F[2], rr = Math.hypot(dx, dy, dz);
        const ux = dx / rr, uy = dy / rr, uz = dz / rr, cs = ux * F[3] + uy * F[4] + uz * F[5];
        if (cs <= 0) continue;
        if (cap && ux > 0) { const t = (cap.x - F[0]) / dx; if (t > 0 && t < 1) { const py = F[1] + t * dy - cap.y, pz = F[2] + t * dz - cap.z; if (py * py + pz * pz < cap.r * cap.r) continue; } }
        const flux = F[6] * cs * e.dOm * (e.r * e.r) / (rr * rr);
        U[3 * m] = ux; U[3 * m + 1] = uy; U[3 * m + 2] = uz; W[m] = flux; qi[m] = k; m++; total += flux;
      }
    }
    return { P, Q, f, half: Math.max(1, half), U, W, qi, m, total };
  }

  // direction of the filament-centre beam from sample k of a facet aimed at a (unit), with horizontal fan k_h (1/mm)
  function beamDir(a, t, q, P, kh) {
    if (!kh) return a;
    const off = (q[0] - P[0]) * t[0] + (q[1] - P[1]) * t[1] + (q[2] - P[2]) * t[2];
    const x = a[0] + kh * off * t[0], y = a[1] + kh * off * t[1], z = a[2] + kh * off * t[2], L = Math.hypot(x, y, z);
    return [x / L, y / L, z / L];
  }
  const dirOf = (h, v) => [Math.cos(v * D2R) * Math.cos(h * D2R), -Math.cos(v * D2R) * Math.sin(h * D2R), Math.sin(v * D2R)];
  // unit horizontal direction square to the beam
  const sideOf = (a) => { const x = -a[0] * a[1], y = 1 - a[1] * a[1], z = -a[2] * a[1], L = Math.hypot(x, y, z); return [x / L, y / L, z / L]; };

  const scratch = new Float32Array(NC);
  const touched = new Int32Array(NC);
  function kernel(sm, a, kh, refl, cap, hood) {
    const t = sideOf(a), nQ = sm.Q.length, N = new Float64Array(nQ * 3);
    for (let k = 0; k < nQ; k++) {
      const e = sm.Q[k], d = beamDir(a, t, e.q, sm.P, kh);
      const x = e.s[0] + d[0], y = e.s[1] + d[1], z = e.s[2] + d[2], L = Math.hypot(x, y, z);
      N[3 * k] = x / L; N[3 * k + 1] = y / L; N[3 * k + 2] = z / L;
    }
    let nt = 0, lost = 0;
    const U = sm.U, W = sm.W, qi = sm.qi;
    const S = hood.S, fAt = hood.fAt, rim = hood.rim, NR = rim.length, vis = hood.visor;
    for (let m = 0; m < sm.m; m++) {
      const k = qi[m], nx = N[3 * k], ny = N[3 * k + 1], nz = N[3 * k + 2];
      const ux = U[3 * m], uy = U[3 * m + 1], uz = U[3 * m + 2], dn = 2 * (ux * nx + uy * ny + uz * nz);
      const dx = ux - dn * nx, dy = uy - dn * ny, dz = uz - dn * nz;
      if (dx <= 0) { lost += W[m]; continue; }
      const q = sm.Q[k].q, f = sm.f;
      // does the beam run into the reflector again?  (second intersection with the base paraboloid)
      const dr2 = dy * dy + dz * dz;
      if (dr2 > 1e-9) {
        const qy = q[1] - S[1], qz = q[2] - S[2], t2 = (4 * f * dx - 2 * (qy * dy + qz * dz)) / dr2;
        if (t2 > 2) {
          const y2 = qy + t2 * dy, z2 = qz + t2 * dz, rr2 = y2 * y2 + z2 * z2;
          let ip = Math.round(Math.atan2(z2, y2) / (2 * Math.PI) * NR); if (ip < 0) ip += NR;
          const rm = rim[ip % NR];
          if (rr2 < rm * rm * 1.12) { lost += W[m]; continue; }
        }
      }
      if (vis && q[0] < vis.x) { const s = (vis.x - q[0]) / dx, py = q[1] + s * dy - S[1], pz = q[2] + s * dz - S[2]; if (pz > vis.z0 && pz < vis.z1 && Math.abs(py) < vis.hy) continue; }
      if (cap) {
        if (q[0] < cap.x) { const s = (cap.x - q[0]) / dx, py = q[1] + s * dy - cap.y, pz = q[2] + s * dz - cap.z; if (py * py + pz * pz < cap.r * cap.r) continue; }
      }
      const h = Math.atan2(-dy, dx) * R2D, v = Math.asin(dz) * R2D;
      // bilinear splat
      const fi = (h - H0) / DH - 0.5, fj = (v - V0) / DV - 0.5, i = Math.floor(fi), j = Math.floor(fj);
      if (i < 0 || i >= NH - 1 || j < 0 || j >= NV - 1) continue;
      const ai = fi - i, aj = fj - j, w = W[m] * refl, c = j * NH + i;
      const w00 = w * (1 - ai) * (1 - aj), w10 = w * ai * (1 - aj), w01 = w * (1 - ai) * aj, w11 = w * ai * aj;
      if (scratch[c] === 0) touched[nt++] = c; scratch[c] += w00 + 1e-20;
      if (scratch[c + 1] === 0) touched[nt++] = c + 1; scratch[c + 1] += w10 + 1e-20;
      if (scratch[c + NH] === 0) touched[nt++] = c + NH; scratch[c + NH] += w01 + 1e-20;
      if (scratch[c + NH + 1] === 0) touched[nt++] = c + NH + 1; scratch[c + NH + 1] += w11 + 1e-20;
    }
    let peak = 0;
    for (let n = 0; n < nt; n++) { const v = scratch[touched[n]] / OMEGA[(touched[n] / NH) | 0]; if (v > peak) peak = v; }
    // drop the faintest cells
    const cut = Math.max(1, peak * 0.008), jUp = Math.round((5 - V0) / DV);
    let cnt = 0;
    for (let n = 0; n < nt; n++) { const j = (touched[n] / NH) | 0; if (scratch[touched[n]] / OMEGA[j] > (j > jUp ? 0.3 : cut)) cnt++; }
    const I = new Int16Array(cnt), J = new Int16Array(cnt), val = new Float32Array(cnt);
    let c2 = 0, imin = NH, imax = 0, jmin = NV, jmax = 0;
    for (let n = 0; n < nt; n++) {
      const c = touched[n], j = (c / NH) | 0, v = scratch[c] / OMEGA[j];
      scratch[c] = 0;
      if (v > (j > jUp ? 0.3 : cut)) { const i = c - j * NH; I[c2] = i; J[c2] = j; val[c2] = v; c2++; if (i < imin) imin = i; if (i > imax) imax = i; if (j < jmin) jmin = j; if (j > jmax) jmax = j; }
    }
    return { I, J, val, n: cnt, imin, imax, jmin, jmax, lost: lost * refl };
  }

  // ---------------------------------------------------------------- the target beam
  function buildTarget(spec, opt, direct) {
    const T = new Float32Array(NC), Wu = new Float32Array(NC), Ws = new Float32Array(NC), M = new Float32Array(NC).fill(1e9), Wo = new Float32Array(NC), Wg = new Float32Array(NC);
    const vc = (h) => opt.vl + (opt.vr - opt.vl) * Math.max(0, Math.min(1, (h - opt.kink0) / opt.kinkW));
    const P = [[-45, 500], [-35, 1500], [-25, 4200], [-18, 7500], [-12, 11500], [-8, 13500], [-5, opt.pl], [-3, opt.pl * 1.15], [-1, 30000], [0.5, 42000], [2, 42000], [3, 32000], [5, 21000], [8, 15000], [12, 11500], [18, 7500], [25, 4200], [35, 1500], [45, 500]];
    const G = [[0, 0.75], [0.15, 1], [0.6, 1], [1.1, opt.g1], [1.9, opt.g2], [2.9, opt.g3], [4, 0.05], [6, 0.022], [9, 0.008], [12, 0.003]];
    const WH = [[0, 1], [6, 1], [12, 0.8], [20, 0.6], [32, 0.35], [45, 0.1]];
    const WV = [[0, 1], [0.9, 1], [2, 0.55], [3.5, 0.3], [6, 0.12], [10, 0.05]];
    for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
      const c = j * NH + i, h = hOf(i), v = vOf(j), edge = vc(h), d = edge - v;
      if (d > 0.05) {
        T[c] = opt.gain * interp(P, h) * interp(G, d);
        Wu[c] = interp(WH, Math.abs(h)) * interp(WV, d) * (h > -5 && h < -0.5 && d < 0.55 ? opt.wedge : 1);
        Ws[c] = d > 2 ? opt.wfg * Math.min(1, (d - 2) / 1.5) : 0;
      }
      // caps above the cut-off
      const above = v - edge;
      if (above > 0.1) {
        let m;
        if (v > 7.5) m = direct[c] + 12; else if (v > 3.5) m = direct[c] + 60;
        else if (h < -0.5) m = v > 1 ? 320 : v > 0.2 ? 420 : interp([[0.1, opt.medge], [0.35, 900], [0.6, 500]], above);
        else m = v > 1.7 ? 500 : v > 1 ? 900 : interp([[0.1, 9000], [0.35, 2200], [0.7, 1400]], above);
        M[c] = m; Wo[c] = v > 3.5 ? 2 : h < -0.5 ? 1 : 0.6;
        if (v < 4) Wg[c] = (h < 0.5 ? 1 : 0.25) * opt.wglare;
      }
    }
    // a price per lumen dropped more than 4 deg down (the score's below-4D share)
    const Wb = new Float32Array(NC);
    for (let j = 0; j < NV; j++) if (vOf(j) < -4) for (let i = 0; i < NH; i++) Wb[j * NH + i] = opt.wbl * OMEGA[j];
    // regulation points and zones as floors and caps
    const floor = (h0, h1, v0, v1, val, w) => {
      for (let j = Math.max(0, Math.floor((v0 - V0) / DV)); j <= Math.min(NV - 1, Math.floor((v1 - V0) / DV)); j++)
        for (let i = Math.max(0, Math.floor((h0 - H0) / DH)); i <= Math.min(NH - 1, Math.floor((h1 - H0) / DH)); i++) {
          const c = j * NH + i;
          if (T[c] < val) T[c] = val;
          if (Wu[c] < w) Wu[c] = w;
          if (M[c] < val * 1.5) M[c] = val * 1.5;
        }
    };
    const ceil = (h0, h1, v0, v1, val, w) => {
      for (let j = Math.max(0, Math.floor((v0 - V0) / DV)); j <= Math.min(NV - 1, Math.floor((v1 - V0) / DV)); j++)
        for (let i = Math.max(0, Math.floor((h0 - H0) / DH)); i <= Math.min(NH - 1, Math.floor((h1 - H0) / DH)); i++) {
          const c = j * NH + i;
          if (val < M[c]) M[c] = val;
          if (Wo[c] < w) Wo[c] = w;
          if (T[c] > val * 0.85) T[c] = val * 0.85;
        }
    };
    const signs = [], sg = new Uint8Array(NC);
    const sign = (h0, h1, v0, v1, val) => {
      const cellsIn = [];
      for (let j = Math.max(0, Math.round((v0 - V0) / DV - 0.5)); j <= Math.min(NV - 1, Math.round((v1 - V0) / DV - 0.5)); j++)
        for (let i = Math.max(0, Math.round((h0 - H0) / DH - 0.5)); i <= Math.min(NH - 1, Math.round((h1 - H0) / DH - 0.5)); i++) cellsIn.push(j * NH + i);
      signs.push({ n: cellsIn.length, val });
      for (const c of cellsIn) { sg[c] = signs.length; if (M[c] < val * 1.5) M[c] = val * 1.5; }
    };
    for (const it of (spec && spec.items) || []) {
      const sup = /^sup-/.test(it.id || '');
      let box = null;
      if (it.kind === 'point') box = [it.h - 0.3, it.h + 0.3, it.v - 0.2, it.v + 0.2];
      else if (it.kind === 'zone' && it.poly) {
        const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]);
        box = [Math.min(...hs), Math.max(...hs), Math.min(...vs), Math.max(...vs)];
      } else continue;
      if (box[2] > 7.5) continue;                                  // above the grid: handled by the sky caps
      if (it.min !== undefined && box[3] > vc((box[0] + box[1]) / 2) + 0.1) {
        const k = it.min < 100 ? 2.2 : it.min < 150 ? 2.0 : it.min < 300 ? 1.7 : 1.5;
        if (it.kind === 'point') sign(box[0], box[1], box[2], box[3], it.min * k);
        else for (let h = box[0]; h < box[1] - 1e-9; h += 1) sign(h, Math.min(box[1], h + 1), (box[2] + box[3]) / 2 - 0.2, (box[2] + box[3]) / 2 + 0.2, it.min * k);
      } else if (it.min !== undefined) {
        const low = it.v !== undefined && it.v < vc(it.h) - 0.1;
        floor(box[0], box[1], box[2], box[3], it.min * (low ? (sup ? 1.35 : 1.4) : (it.min < 100 ? 2.0 : it.min < 300 ? 1.9 : 1.6)), low ? 2.5 : it.min < 600 ? opt.wsign : 3);
      }
      if (it.max !== undefined) {
        const below = box[3] < vc((box[0] + box[1]) / 2) - 0.1;
        if (below) ceil(box[0], box[1], box[2], box[3], it.max * 0.85, 3);
        else {
          // a zone with a floor and a ceiling just above the edge: stay near their geometric mean, with room for the filament to move
          const both = it.min !== undefined;
          ceil(box[0] - (box[1] - box[0] < 2 ? 0.2 : 0), box[1], box[2] - (both ? opt.zdown : 0.22), box[3] + 0.2, it.max * (both ? opt.zmax : 0.65), box[2] > -0.5 ? 6 : 3);
        }
      }
    }
    // the inclination test reads the edge at 1.5, 2.5 and 3.5 L: ask all three columns for the same step
    const Ed = new Float32Array(NC), Wd = new Float32Array(NC), ve = opt.vl + opt.dve;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
      const h = hOf(i), v = vOf(j);
      if (h < -4.5 || h > -0.75 || v < ve - 0.5 || v > 1.3) continue;
      // below the edge a flat plateau, one clean step, then a faint tail with no second step in it
      Ed[j * NH + i] = interp([[-0.5, 0.9 * opt.e0], [-0.25, opt.e0], [-0.15, 0.85 * opt.e0], [0, 0.4 * opt.e0], [0.15, 0.12 * opt.e0], [0.35, opt.tail], [0.8, 0.55 * opt.tail], [1.5, 0.3 * opt.tail]], v - ve);
      Wd[j * NH + i] = v - ve > 0.25 ? opt.wtail : 1;
    }
    return { T, Wu, Ws, M, Wo, Wg, vc, signs, sg, Ed, Wd, Wb };
  }

  // cost of intensity x in cell c
  function makeCost(tg, wstep) {
    const { T, Wu, Ws, M, Wo, Wg, Ed, Wd, Wb } = tg;
    return (c, x) => {
      let s = 0;
      if (x < 0) x = 0;
      if (Ed[c]) { const l = Math.log((x + 300) / (Ed[c] + 300)); s += wstep * Wd[c] * l * l; }
      const t = T[c];
      if (t > 0) {
        const r = x / t;
        if (r < 1) { const d = 1 - r; s += Wu[c] * d * d; } else s += Ws[c] * (x - t) / 4000 + (x - t) * 2e-8;
      }
      const m = M[c];
      if (x > m) { const d = x / m - 1; s += Wo[c] * 4 * d * (d + 0.3); }
      if (Wg[c]) s += Wg[c] * x * 0.0004;
      if (Wb[c]) s += Wb[c] * x;
      return s;
    };
  }

  // ---------------------------------------------------------------- direct light from the bulb
  function directLight(src, cap, rimTheta, shield) {
    const out = new Float32Array(NC);
    const R = src.radius || 0.7, L = src.length || 4.5, skin = 2 * Math.PI * R * (L + R), lum = src.power / (Math.PI * skin);
    const capTh = cap ? Math.atan2(cap.r, cap.x - src.pos[0]) : 0;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
      const h = hOf(i), v = vOf(j), d = dirOf(h, v), th = Math.acos(d[0]);
      if (th < capTh) continue;
      if (shield && d[0] > 0) { const t = (shield.x - src.pos[0]) / d[0], y = t * d[1], z = t * d[2]; if (z > shield.z0 && z < shield.z1 && Math.abs(y) < shield.hy) continue; }
      const phi = Math.atan2(d[2], d[1]);
      if (th > rimTheta(phi)) continue;
      out[j * NH + i] = lum * (2 * R * L * Math.sin(th) + Math.PI * R * R * Math.abs(Math.cos(th)));
    }
    return out;
  }

  // ---------------------------------------------------------------- assignment
  const ANCH = [-34, -26, -20, -15, -11, -7.5, -5, -3, -1.5, 0, 1, 2, 3.5, 5.5, 8, 11, 15, 20, 26, 34];
  const FANS = [0, 3.5, 8, 14, 22, 32, 45];
  const VREF = -2;

  function optimise(facets, tg, direct, opt, progress) {
    const cost = makeCost(tg, opt.wstep);
    const I = Float32Array.from(direct);
    const signs = tg.signs, sg = tg.sg, NS = signs.length, have = new Float64Array(NS), add = new Float64Array(NS);
    for (let c = 0; c < NC; c++) if (sg[c]) have[sg[c] - 1] += I[c] / signs[sg[c] - 1].n;
    const now = new Float64Array(NC);
    for (let c = 0; c < NC; c++) now[c] = cost(c, I[c]);
    const signCost = (q, x) => { const d = 1 - x / signs[q].val; return d > 0 ? opt.wsign * d * (0.3 + d) : 0; };
    const put = (k, di, dj, sign) => {
      for (let n = 0; n < k.n; n++) {
        const i = k.I[n] + di, j = k.J[n] + dj;
        if (i >= 0 && i < NH && j >= 0 && j < NV) { const c = j * NH + i; I[c] += sign * k.val[n]; now[c] = cost(c, I[c]); if (sg[c]) have[sg[c] - 1] += sign * k.val[n] / signs[sg[c] - 1].n; }
      }
    };
    let stride = 1;
    const delta = (k, di, dj) => {
      let s = 0;
      for (let n = stride > 1 ? (di + dj + 3000) % stride : 0; n < k.n; n += stride) {
        const i = k.I[n] + di, j = k.J[n] + dj;
        if (i < 0 || i >= NH || j < 0 || j >= NV) continue;
        const c = j * NH + i;
        s += cost(c, I[c] + k.val[n]) - now[c];
        if (sg[c]) add[sg[c] - 1] += stride * k.val[n];
      }
      s *= stride;
      for (let q = 0; q < NS; q++) if (add[q]) { s += signCost(q, have[q] + add[q] / signs[q].n) - signCost(q, have[q]); add[q] = 0; }
      return s;
    };
    const order = facets.map((_, i) => i).sort((a, b) => facets[b].sm.total - facets[a].sm.total);
    const DJMIN = -55, DJMAX = 66;
    for (let sweep = 0; sweep < opt.sweeps; sweep++) {
      for (let o = 0; o < order.length; o++) {
        const F = facets[order[o]];
        if (F.pick) put(F.pick.k, F.pick.di, F.pick.dj, -1);
        let best = null;
        const tryC = (ai, fi, di, dj) => {
          const k = F.ker[fi][ai];
          // a kernel is only translated within its own anchor's neighbourhood: farther off its shape is wrong
          const lim = Math.max(2, Math.round((ANCH[Math.min(ai + 1, ANCH.length - 1)] - ANCH[Math.max(ai - 1, 0)]) / 4 / DH));
          if (!k.n || di > lim || di < -lim || dj < DJMIN || dj > DJMAX) return;
          const d = delta(k, di, dj) + k.lost * opt.wlost;
          if (!best || d < best.d) best = { d, ai, fi, di, dj, k };
        };
        stride = opt.stride;
        if (F.pick && sweep >= 2) {
          // local search around the current pick, plus a coarse global look
          const p = F.pick;
          for (let a = Math.max(0, p.ai - 1); a <= Math.min(ANCH.length - 1, p.ai + 1); a++)
            for (let f = Math.max(0, p.fi - 1); f <= Math.min(FANS.length - 1, p.fi + 1); f++)
              for (let dj = p.dj - 4; dj <= p.dj + 4; dj++) tryC(a, f, a === p.ai ? p.di : 0, dj);
          for (const di of [-3, -1, 1, 3]) tryC(p.ai, p.fi, p.di + di, p.dj);
          for (let a = 0; a < ANCH.length; a += 1) for (let f = (a + sweep) % 2; f < FANS.length; f += 2) for (let dj = DJMIN + ((a + f) % 6); dj <= DJMAX; dj += 6) tryC(a, f, 0, dj);
        } else {
          for (let a = 0; a < ANCH.length; a++) for (let f = 0; f < FANS.length; f++) for (let dj = DJMIN + ((a + f + sweep) % 4); dj <= DJMAX; dj += 4) tryC(a, f, 0, dj);
        }
        stride = 1;
        if (!best) { F.pick = null; continue; }      // a patch none of whose beams gets out
        { const q = best; best = null; tryC(q.ai, q.fi, q.di, q.dj); }
        const b = best;
        for (let dj = b.dj - 3; dj <= b.dj + 3; dj++) tryC(b.ai, b.fi, b.di, dj);
        for (const di of [-4, -2, 2, 4]) tryC(best.ai, best.fi, best.di + di, best.dj);
        F.pick = best;
        put(best.k, best.di, best.dj, 1);
      }
      if (progress) progress((sweep + 1) / opt.sweeps);
    }
  }

  // ---------------------------------------------------------------- geometry out
  function surfaceOf(RF, F, S, refl, id) {
    const c = F.cell, sm = F.sm, P = sm.P, p = F.pick;
    const h = p ? ANCH[p.ai] + p.di * DH : F.aim[0], v = p ? VREF + p.dj * DV : F.aim[1], a = dirOf(h, v), t = sideOf(a);
    const fan = p ? FANS[p.fi] : F.fan, kh = p ? (fan ? Math.tan(fan * D2R) / sm.half : 0) : F.kh;
    const Z = [P[0] + a[0] * 1e5, P[1] + a[1] * 1e5, P[2] + a[2] * 1e5];
    const s = { type: 'facet', id, P, S0: S.slice(), Z, flat: false, di: 1e300, optics: { interaction: 'reflect', reflectivity: refl } };
    let q;
    if (kh) { s.vg = [-kh, 0]; s.ax = t; q = RF.Geo.facetQuadric2(P, S, Z, s.vg, s.ax); } else q = RF.Geo.facetQuadric(P, S, Z, 1e300);
    const corner = (u, w) => {
      const [rho, phi] = cellParam(c, u, w), bp = basePoint(S, c.f, rho, phi);
      const d = [bp[0] - S[0], bp[1] - S[1], bp[2] - S[2]], r = Math.hypot(...d), dir = [d[0] / r, d[1] / r, d[2] / r];
      const roots = RF.Geo.quadricRay(q.A, q.b, P, S, dir);
      let best = null;
      for (const x of roots) if (x > 0 && (best === null || Math.abs(x - r) < Math.abs(best - r))) best = x;
      if (best === null || Math.abs(best - r) > 0.35 * r) best = r;
      return [S[0] + dir[0] * best, S[1] + dir[1] * best, S[2] + dir[2] * best];
    };
    s.clip = { kind: 'poly', pts3: [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)] };
    s.info = { aim: [+h.toFixed(2), +v.toFixed(2)], fan };
    return s;
  }

  // every point of the patch (as compiled) inside the envelope and outside the bulb clearance; shrink the patch if not
  function fit(RF, env, S, s) {
    const keep = env.keepOut || 0;
    for (let it = 0; it < 30; it++) {
      const C = RF.Geo.compile([s]);
      let ok = true;
      const pts = [];
      for (const poly of RF.Geo.outline(C, 0)) for (const p of poly) pts.push(p);
      const tol = -0.15 / Math.max(...env.half);
      for (const p of pts) if (!RF.Geo.envInside(env, p, tol) || Math.hypot(p[0] - S[0], p[1] - S[1], p[2] - S[2]) < keep + 0.3) { ok = false; break; }
      if (ok) return s;
      const P = s.P;
      s.clip.pts3 = s.clip.pts3.map((q) => [P[0] + (q[0] - P[0]) * 0.93, P[1] + (q[1] - P[1]) * 0.93, P[2] + (q[2] - P[2]) * 0.93]);
    }
    return null;
  }

  // a flat absorbing visor just above the cap's axis: it stops the bulb's own light from going into the sky
  function makeShield(RF, env, S, cap, keep, opt) {
    const x = cap ? cap.x : S[0] + 9.6;
    const z0 = opt.shieldZ0, inner = { shape: env.shape, axis: env.axis, center: env.center, half: env.half.map((h) => h - 0.5) };
    let k = 1;
    for (; k > 0.3; k -= 0.05) {
      const hy = opt.shieldY * k, z1 = opt.shieldZ1 * k;
      const pts = [[x, S[1] - hy, S[2] + z0], [x, S[1] + hy, S[2] + z0], [x, S[1] + hy, S[2] + z1], [x, S[1] - hy, S[2] + z1]];
      if (!pts.every((p) => RF.Geo.envInside(inner, p))) continue;
      if (Math.hypot(x - S[0], z0) < keep + 0.3) return null;
      return {
        geom: { x, z0, z1, hy },
        surface: { type: 'plane', id: 'visor', P: [x, S[1], S[2] + (z0 + z1) / 2], n: [-1, 0, 0], clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'absorb' } },
      };
    }
    return null;
  }

  // the spec's minimums well above the horizon, merged where one strip can serve both
  function signItems(spec) {
    const out = [];
    for (const it of (spec && spec.items) || []) {
      if (it.min === undefined) continue;
      if (it.kind === 'point' && it.v >= 1) out.push({ h: it.h, v: it.v, min: it.min, fan: 0, half: 0.25 });
      else if (it.kind === 'zone' && it.poly) {
        const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]), h0 = Math.min(...hs), h1 = Math.max(...hs), v = (Math.min(...vs) + Math.max(...vs)) / 2;
        if (v >= 1) out.push({ h: (h0 + h1) / 2, v, min: it.min, fan: (h1 - h0) / 2 + 1, half: (h1 - h0) / 2 });
      }
    }
    return out.slice(0, 6);
  }
  function carveSigns(RF, items, cells, S, fil, cap, hood, refl, opt) {
    const mid = (c) => (c.ph0 + c.ph1) / 2;
    // outer-ring cells nearest the horizontal plane give flat, small images
    const rank = cells.map((c, i) => ({ i, m: Math.abs(Math.cos(mid(c))) + 0.6 * c.t1 })).sort((a, b) => b.m - a.m);
    const out = [], used = new Set();
    for (const it of items) {
      const i0 = Math.round((it.h - it.half - H0) / DH - 0.5), i1 = Math.round((it.h + it.half - H0) / DH - 0.5), j0 = Math.round((it.v - 0.2 - V0) / DV - 0.5), j1 = Math.round((it.v + 0.2 - V0) / DV - 0.5);
      const boxAvg = (k) => {
        let sum = 0;
        for (let q = 0; q < k.n; q++) if (k.I[q] >= i0 && k.I[q] <= i1 && k.J[q] >= j0 && k.J[q] <= j1) sum += k.val[q];
        return sum / ((i1 - i0 + 1) * (j1 - j0 + 1));
      };
      // try the best-placed side facets and keep the one that really delivers (some beams run into the reflector)
      let best = null, tried = 0;
      // a beam that crosses over to the other side leaves the reflector; one aimed outward runs into its own wall
      const crosses = (c) => (it.h < 0 ? Math.cos(mid(c)) < 0 : Math.cos(mid(c)) > 0);
      for (const r of rank.filter((q) => crosses(cells[q.i])).concat(rank.filter((q) => !crosses(cells[q.i])))) {
        if (used.has(r.i)) continue;
        if (++tried > 8) break;
        const full = sampleCell(cells[r.i], S, fil, cap, opt.nu, opt.nw);
        const fan = it.fan, kh = fan ? Math.tan(fan * D2R) / full.half : 0;
        const avg = boxAvg(kernel(full, dirOf(it.h, it.v), kh, refl, cap, hood));
        const rankValue = avg * (1 - 0.04 * tried);
        if (!best || rankValue > best.rankValue) best = { i: r.i, avg, rankValue, kh };
      }
      if (!best) continue;
      used.add(best.i);
      const c = cells[best.i];
      const share = Math.max(opt.smin, Math.min(0.7, best.avg > 1 ? opt.ksign * it.min / best.avg : 0.4));
      const cut = c.ph1 - (c.ph1 - c.ph0) * share, rimCut = c.r1 - (c.r1 - c.r0) * share;
      const strip = Object.assign({}, c, { ph0: cut, r0: rimCut });
      cells[best.i] = Object.assign({}, c, { ph1: cut, r1: rimCut });
      const sm = sampleCell(strip, S, fil, cap, opt.nu, opt.nw);
      out.push({ cell: strip, sm, k: kernel(sm, dirOf(it.h, it.v), best.kh, refl, cap, hood), aim: [it.h, it.v], kh: best.kh, fan: it.fan });
    }
    return out;
  }

  function design(RF, input, opt, progress) {
    const env = input.envelope, src = input.source, S = src.pos.slice(), keep = env.keepOut || 5;
    const refl = input.limits.reflectivity, budget = input.limits.maxFacets;
    let cap = null;
    for (const s of input.fixed || []) if (s.type === 'plane' && s.clip && s.clip.kind === 'disc' && s.P[0] > S[0]) cap = { x: s.P[0], y: s.P[1], z: s.P[2], r: s.clip.r };
    if (!input.fixed && src.obscuration) cap = { x: S[0] + 4.25 / Math.tan((src.obscuration.angle || 30) * D2R) + 2.25, y: S[1], z: S[2], r: 4.25 };

    const fc = chooseFocal(RF, env, S, keep, opt);
    const f = fc.f;
    const count = Math.min(budget, 100);
    const sectors = Math.max(4, Math.min(count, opt.sectors));
    const sgn = signItems(input.spec);
    // a faint even glow just above the left cut-off: without it the steps in the dark tail can outvote the real edge
    if (opt.glow > 0) sgn.push({ h: -2.5, v: opt.glowV, min: opt.glow / opt.ksign, fan: 2, half: 1 });
    const nSign = budget >= 24 ? sgn.length : 0;
    const cells = makeCells(RF, env, S, f, count - nSign, Object.assign({}, opt, { sectors })).slice(0, budget - nSign);
    const fil = filament(src, 10, 5);
    const NP = 72, rimRho = [], fAt = [];
    for (let p = 0; p < NP; p++) {
      const phi = p / NP * 2 * Math.PI;
      let fp = f;
      for (const c of cells) if ((((phi - c.ph0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) < c.ph1 - c.ph0) { fp = c.f; break; }
      fAt.push(fp);
      rimRho.push(rhoMax(RF, env, S, fp, phi, 0.9));
    }
    const shield = opt.shield ? makeShield(RF, env, S, cap, keep, opt) : null;
    const hood = { f, fAt, S, rim: rimRho, visor: shield && shield.geom };
    // sign light (the minimums above the cut-off) needs a few lm, not a facet: cut a narrow strip off a side facet for each
    const slivers = nSign ? carveSigns(RF, sgn, cells, S, fil, cap, hood, refl, opt) : [];
    const facets = [];
    for (const c of cells) {
      const sm = sampleCell(c, S, fil, cap, opt.nu, opt.nw);
      if (!(sm.total > 0.3)) continue;
      const ker = FANS.map((fan) => ANCH.map((h) => kernel(sm, dirOf(h, VREF), fan ? Math.tan(fan * D2R) / sm.half : 0, refl, cap, hood)));
      facets.push({ cell: c, sm, ker });
    }
    if (progress) progress(0.3);
    const rims = rimRho.map((r, p) => thetaOf(fAt[p], r || 1e-3));
    const rimTheta = (phi) => rims[((Math.round(phi / (2 * Math.PI) * NP) % NP) + NP) % NP];
    const direct = directLight(src, cap, rimTheta, shield && shield.geom);
    for (const sl of slivers) for (let n = 0; n < sl.k.n; n++) direct[sl.k.J[n] * NH + sl.k.I[n]] += sl.k.val[n];
    const tg = buildTarget(input.spec, opt, direct);
    optimise(facets, tg, direct, opt, progress ? (x) => progress(0.3 + 0.7 * x) : null);
    const surfaces = [];
    const add = (F, id) => { const s = fit(RF, env, S, surfaceOf(RF, F, S, refl, id)); if (s) surfaces.push(s); };
    facets.forEach((F, i) => { if (F.pick) add(F, 'm' + i); });
    slivers.forEach((F, i) => add(F, 's' + i));
    if (shield) surfaces.push(shield.surface);
    let lm = 0;
    for (const F of facets) lm += F.sm.total * refl;
    return { surfaces, f, cap: fc.cap, lm };
  }

  // ---------------------------------------------------------------- self-check: trace a candidate and estimate its score
  // The reach term, copied from tools/road-tests.js: 5 lx distance on the straight and on bends of 75 to 1000 m.
  const REACH = [['straightR', 100, 0.14], ['straightL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
    ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]];
  function reachTerm(mdl, iihs) {
    const KNOTS = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
    const value = (d, full, tight) => { const x = d / full; if (!(d > 0)) return 0.6; if (x >= 1) return 1.5 + (tight ? 0.30 : 0.15) * Math.log2(x); return interp(KNOTS, x); };
    const curve = (R, dir) => {
      const sg = dir === 'L' ? 1 : -1, side = (sd) => {
        const ok = (d) => { const a = d / R, t = [Math.cos(a), sg * Math.sin(a)]; return mdl.lux([R * Math.sin(a) - sd * 1.65 * t[1], sg * R * (1 - Math.cos(a)) + sd * 1.65 * t[0], 0.25], [t[0], t[1], 0]) >= 5; };
        if (!ok(10)) return 0;
        let d = 10; while (d + 0.5 <= 250 && d + 0.5 < R * Math.PI / 2 && ok(d + 0.5)) d += 0.5;
        return d;
      };
      return Math.min(side(-1), side(1));
    };
    let mult = 0;
    for (const [k, full, w] of REACH) {
      const straight = k.startsWith('straight'), d = k === 'straightR' ? iihs.right : k === 'straightL' ? iihs.left : curve(parseInt(k, 10), k.slice(-1));
      mult += w * value(d, full, !straight && parseInt(k, 10) <= 150);
    }
    return mult;
  }
  function assess(RF, input, scene, surfaces, source, rays) {
    const sc = Object.assign({}, scene, { source, sim: Object.assign({}, scene.sim, { seed: input.seed, bounces: Math.max(3, scene.sim.bounces | 0) }) });
    const P = RF.Engine.prepare(sc, surfaces.concat(input.fixed || []));
    P.ffStreams = [RF.Spec.gridOpts(sc, 0), RF.Spec.wideOpts(sc, 0)];
    const c = RF.Engine.runSync(P, rays, 0);
    const G = RF.FarField.build(c, P.ffStreams[0]), W = RF.FarField.build(c, P.ffStreams[1]), md = sc.modeD;
    const ev = RF.Spec.evaluate(G, md);
    const rd = RF.Road.analyse({ G, W, ev }, md, RF.Road.resolve(md.road, md.preset), { quality: true });
    let fails = 0, supFails = 0, unsure = 0, margin = 0;
    for (const r of ev.rows) {
      const sup = /bench/.test(r.name), cut = r.kind === 'gradient' || r.kind === 'linearity';
      if (r.verdict === 'fail') { if (sup) supFails++; else fails++; }
      else if (cut) { if (r.verdict === 'unsure') fails += Number.isFinite(r.failFrac) ? r.failFrac : 0.5; }
      else if (r.verdict === 'unsure') unsure += (sup ? 0.5 : 1) * 0.05 * Math.min(1, 20 * r.sd / Math.abs(r.bound));
      // room to spare in the inclination row and in the rows a shifted filament breaks first
      if (r.kind === 'linearity') margin += Math.max(0, r.value - 0.12);
    }
    const lane = 3.6, E = [];
    for (let x = 10; x <= 100; x += 5) { let a = 0; for (let i = 0; i < 19; i++) a += rd.mdl.lux([x, -lane / 2 + lane * i / 18, 0], 'up'); E.push(a / 19); }
    const mx = Math.max(...E), mn = Math.max(Math.min(...E), 0.001), L = mx < 0.01 ? 5 : Math.log10(mx / mn), uni = Math.max(-0.10, Math.min(0.25, 0.25 * (2.5 - L) / 2.5));
    const share = rd.quality && !rd.quality.empty ? rd.quality.foreground.lmShare : NaN;
    const b4 = !Number.isFinite(share) ? 0 : share <= 0.05 ? 0.10 : share <= 0.15 ? 0.10 * (0.15 - share) / 0.10 : -0.25 * (share - 0.15) / 0.85;
    let lm = 0;
    for (let j = 0; j < W.nv; j++) { const v = W.v0 + (j + 0.5) * W.step; if (v < G.v0 || v > 2) continue; for (let i = 0; i < W.nh; i++) if (Math.abs(W.h0 + (i + 0.5) * W.step) <= 45) lm += W.E[j * W.nh + i]; }
    const I = rd.mkI(0.2, 0.2, 1);
    let sky = 0; for (let h = -45; h <= 45; h += 0.4) for (let v = 2; v <= 10; v += 0.4) sky = Math.max(sky, I(h, v));
    const skyPen = Math.min(0.25, 0.05 * Math.max(0, Math.log2(Math.max(sky, 1) / 625)));
    // the sky limit again over 10-25 up (brightest 2 x 2 deg patch), as the scorer reads it
    let up = 0;
    for (let v = 10; v + 2 <= Math.min(25, W.v0 + W.nv * W.step) + 1e-6; v += 1) for (let h = -30; h + 2 <= 30; h += 1) {
      let e = 0; const j0 = Math.round((v - W.v0) / W.step), i0 = Math.round((h - W.h0) / W.step), n = Math.round(2 / W.step);
      for (let j = j0; j < j0 + n; j++) for (let i = i0; i < i0 + n; i++) e += W.E[j * W.nh + i];
      up = Math.max(up, e / (2 * D2R * (Math.sin((v + 2) * D2R) - Math.sin(v * D2R))));
    }
    if (up > 125) fails += 1;
    // glare stand-in: light toward an oncoming driver's eyes just above the edge
    let gl = 0; for (const [h, v] of [[-2, 0], [-4, 0], [-7, 0], [-3, 0.6], [-6, 0.6]]) gl += I(h, v) / 5;
    const glare = Math.min(0.2, 0.02 * Math.max(0, gl / 700 - 1));
    const otf = 0.7 + (2 / 3) * (lm / input.source.power);
    const peakCd = Math.max(...[-1, 0, 1, 2, 3].map((h) => Math.max(I(h, -0.6), I(h, -1.2))));
    const pk = Math.max(0, Math.min(0.05, 0.05 * (peakCd - 30000) / 30000));
    const quality = reachTerm(rd.mdl, rd.iihs) * (1 + uni + b4 + pk) * otf * (1 - glare) * (1 - skyPen);
    const comp = Math.max(0, 1 - 0.2 * fails), supp = Math.max(0, 1 - 0.1 * supFails);
    // below zero compliance still has to rank candidates: keep a small slope
    return { value: quality * supp * (comp > 0 ? comp * Math.max(0, 1 - unsure) : 0.05 / (1 + fails)) - 0.1 * margin, fails };
  }
  // the nominal bulb and two legal others: filament ends off their axis by a tenth or two of a millimetre
  function bulbs(source) {
    const shift = (dy, dz, dx) => Object.assign({}, source, { pos: [source.pos[0] + dx, source.pos[1] + dy, source.pos[2] + dz] });
    return [source, shift(0.08, 0.18, 0.1), shift(-0.08, -0.18, -0.1)];
  }

  // the designs tried: the same method aimed a little differently (their differences are mostly decided by what the trace shows)
  const VARIANTS = [
    {},
    { sectors: 24 },
    { vl: -0.28, vr: 0.08, dve: 0.1, gain: 1.2 },
  ];
  // gain: target brightness; vl / vr: cut-off edge left / right (deg); e0, wstep, dve, tail, glow*: shape of the step
  // that the judge's cut-off finder reads; g1..g3: fall-off below the edge; wfg, wbl: cost of foreground light;
  // wlost: cost of light that hits the reflector again; ksign, smin: size of the sign-light strips.
  const DEFAULTS = {
    gain: 1.4, vl: -0.35, vr: 0.05, kink0: -0.5, kinkW: 3, g1: 0.55, g2: 0.25, g3: 0.12, pl: 15000, medge: 1200, wedge: 4,
    e0: 10000, wstep: 1, dve: 0.15, tail: 500, wtail: 0.4, glow: 500, glowV: 0.9, zdown: 0.22, zmax: 0.65,
    wfg: 0.2, wbl: 10, wlost: 40, wglare: 0.02, wsign: 100, ksign: 2.2, smin: 0.04,
    perSector: 0.5, sectors: 20, ringMix: 0.5, shield: 1, shieldZ0: 1.3, shieldZ1: 15, shieldY: 16,
    nu: 8, nw: 6, stride: 3, sweeps: 6, checkRays: 700000, minDistance: 0,
  };

  RF.Solvers.register({
    id: 'filament-mosaic', name: 'Filament mosaic low beam', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'candidates', label: 'Designs tried (1 = fastest)', type: 'number', min: 1, max: 3, step: 1, default: 3 },
    ],
    solve(input, settings, tools) {
      const base = Object.assign({}, DEFAULTS, { minDistance: (settings && settings.minDistance) || 0 });
      const wanted = Math.max(1, Math.min(VARIANTS.length, Math.round((settings && settings.candidates) || VARIANTS.length)));
      // without the host's scene the lamp cannot be traced here: build the first design and return it
      const scene = tools && tools.scene, canCheck = !!(wanted > 1 && scene && scene.modeD && RF.Engine && RF.FarField && RF.Spec && RF.Road);
      const n = canCheck ? wanted : 1;
      const progress = tools && tools.progress;
      let d = null, picked = 0;
      const log = [];
      for (let k = 0; k < n; k++) {
        const c = design(RF, input, Object.assign({}, base, VARIANTS[k]), progress && ((x) => progress((k + 0.85 * x) / n)));
        c.value = 0;
        if (canCheck && c.surfaces.length) {
          // the nominal lamp is the common case (most rays: the cut-off rows are noisy); two shifted bulbs check the margins
          const res = bulbs(scene.source).map((b, q) => assess(RF, input, scene, c.surfaces, b, q ? base.checkRays : 5 * base.checkRays));
          c.value = 0.5 * res[0].value + 0.25 * res[1].value + 0.25 * res[2].value;
          log.push(k + ': ' + c.value.toFixed(3) + ' (expected fails ' + res.map((r) => r.fails.toFixed(1)).join('/') + ')');
          if (tools.preview) tools.preview(c.surfaces, { label: 'candidate ' + (k + 1) + '/' + n, needs: { bounces: 3 } });
        }
        if (!d || c.value > d.value) { d = c; picked = k; }
      }
      return {
        surfaces: d.surfaces, needs: { bounces: 3 },
        notes: ['f=' + d.f.toFixed(1) + ' mm, captured ' + (100 * d.cap).toFixed(0) + '%, facet lm ' + d.lm.toFixed(0) + ', surfaces ' + d.surfaces.length, 'candidate ' + picked + ' of ' + n + (log.length ? ' | ' + log.join(', ') : '')],
      };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
