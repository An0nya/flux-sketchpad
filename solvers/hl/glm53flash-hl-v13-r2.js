/* Flux headlamp bench: glm53flash-hl-v13-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm53flash-hl-v13-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — "us-lowbeam" v2: spec-driven, wall-following faceted reflector for single-filament
 * halogen bulbs in real headlamp housings (FMVSS-108-style specs).
 *
 * Why v2: v1 let RF.ModeA carve parabola-section curves per spoke. ModeA's smallest curve is
 * bounded below by ~0.25× the envelope's corner reach (js/modeA.js), which for long housings locks
 * the search away from the back wall and caps geometric capture at ~33% of the bulb (measured, see
 * NOTES.md). v2 partitions the bulb's directions itself:
 *
 *   1. Direction cells: every usable bulb direction (not swallowed by the bulb cap or the keep-out)
 *      gets one cell whose facet sits ON the housing wall — RF.Geo.envInterval gives the exit
 *      distance, so incidence is near-normal everywhere and most of the bulb is intercepted.
 *      Cells are equal-flux: θ-rings by cumulative flux, cell count per ring by the square-cell
 *      rule, φ-slices equal-flux within a ring.
 *   2. Target intensity I_t(h,v) on a fine grid, from the spec items: cut-off edge (flat left
 *      inside the judge's tie band — the inclination row compares the edge position at h = −1.5,
 *      −2.5, −3.5 within ±0.2°; rising on the right for the IIHS reach line, capped so the edge
 *      tiles' blur keeps the 0.5U 1R–3R max legal), plateau with hotspot, dim foreground,
 *      controlled glow. Spec minimums/maximums are max/min-filtered over the judge's re-aim+kernel
 *      disc so the margins survive the ±0.25° per-point re-aim. The glow is designed in absolute
 *      cd (v1 scaled it with the beam and blew through the glow maximums).
 *   3. Assignment: per-facet tile σ is measured with RF.Solver.tileModel (source image + aperture
 *      + off-axis aberrations at focus). The sharpest-V facets are reserved for the cut-off edge
 *      band with top-aligned aims; the rest are matched to the target by a monotone requirement
 *      transport (facets in (p,q) order, target cells in (h,v) order, equal cumulative
 *      requirement); floor stamps no tile covers get a stolen, re-aimed facet.
 *   4. RF.ModeA.build does the quadric/clip/vergence/envelope work from a hand-built plan.
 *   5. A cheap spec trace + up to two repair passes (knob adjustments + re-assignment) close the
 *      loop on the measured rows.
 *
 * Deterministic: no RNG, no clock; every knob is a per-solve local (the scorer checks that a
 * second solve returns identical surfaces).
 */
(function () {
  'use strict';
  const D2R = Math.PI / 180;
  const PLANE_D = 25000;                    // design-frame distance (mm)
  const MM_PER_DEG = PLANE_D * Math.PI / 180;

  // ------------------------------------------------------------------ design parameters (defaults)
  const P = {
    edgeV: -0.30,            // cut-off height on the left (inside the judge's tie band [-0.4, 0])
    rise: [[0.3, -0.30], [1.0, -0.05], [2.0, 0.05], [4.0, 0.38], [8.0, 0.48]],  // right-edge waypoints
    band: { hLo: 0.8, hHi: 3.6, capV: 0.5, capI: 1900, back: 0.05 },  // 0.5U 1R–3R max drives the rise cap
    vertKnee: 0.7, vertTau: 1.4,     // below-edge profile: flat knee, then exp decay
    fgKnee: 2.0, fgTau: 3.2,         // extra foreground damp: exp(-(Δ-fgKnee)²/fgTau²)
    fgFloorV: -6.5,                  // hard cut below this (outside the judged window anyway)
    hotH: 2.3, hotD: 1.6, hotSH: 2.2, hotSD: 0.95, hotA: 0.30,        // hotspot bump (relative)
    glowL: 340, glowR: 900,          // glow just above the edge: left plateau / right band level (cd)
    glowTop: 2.2, glowTau: 1.6, glow10U: 55,
    edgeAimBack: 0.42,               // edge-tile centre sits this ×(tile V full width) below the edge
    edgeSigCap: 0.45,                // max σ_v (deg) for a facet to serve the edge band
    bandLo: 0.55, bandHi: 0.12,      // edge band removed from the transport: [ve−bandLo, ve+bandHi]
    floorM: 1.30, floorMSmall: 1.45, ceilM: 0.78, filterR: 0.55,
    wallMargin: 1.2,                 // facet sits this far inside the envelope wall (mm)
    sigProv: 0.34,                   // provisional edge σ_v (deg) for design pass 1
  };

  // ------------------------------------------------------------------ small helpers
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  function lerpTable(pts, x) {
    if (x <= pts[0][0]) return pts[0][1];
    for (let k = 1; k < pts.length; k++) if (x <= pts[k][0]) {
      const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
    return pts[pts.length - 1][1];
  }
  function polyDist(poly, h, v) {
    let inside = false, best = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > v) !== (yj > v) && h < (xj - xi) * (v - yi) / (yj - yi) + xi) inside = !inside;
      const vx = xj - xi, vy = yj - yi, wx = h - xi, wy = v - yi;
      const t = clamp((wx * vx + wy * vy) / (vx * vx + vy * vy || 1e-12), 0, 1);
      const dx = wx - t * vx, dy = wy - t * vy, d2 = dx * dx + dy * dy;
      if (d2 < best) best = d2;
    }
    return inside ? 0 : Math.sqrt(best);
  }
  // complementary error function (Abramowitz–Stegun 7.1.26, |ε| < 1.5e-7) and its inverse
  function erfc(x) {
    const Z = Math.abs(x), t = 1 / (1 + 0.5 * Z);
    const y = t * Math.exp(-Z * Z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
      t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? y : 2 - y;
  }
  function erfcInv(y) {
    let lo = -6, hi = 6;
    for (let i = 0; i < 80; i++) { const m = 0.5 * (lo + hi); if (erfc(m) > y) lo = m; else hi = m; }
    return 0.5 * (lo + hi);
  }

  // ------------------------------------------------------------------ horizontal profile & glow
  const HOR = [[-25, .12], [-20, .34], [-15, .45], [-12, .55], [-9, .66], [-7, .72], [-5, .70], [-3.5, .50], [-2, .72], [-.5, .90], [1, 1], [3, .95], [5, .82], [7, .68], [9, .58], [12, .47], [15, .40], [18, .35], [20, .33], [25, .28]];
  const pHorOf = (h) => lerpTable(HOR, h);
  function glowOf(K, h, v, ve) {
    const a = v - ve;
    let g0;
    if (h > 0) {
      const inBand = clamp(1 - Math.abs(h - 2) / 1.6, 0, 1);
      g0 = 480 + (K.glowR - 480) * inBand;
      if (h > 3.4) g0 = 480 - 200 * clamp((h - 3.4) / 8, 0, 1);
    } else {
      g0 = K.glowL * (1 - 0.35 * clamp((Math.abs(h) - 9) / 11, 0, 1));
    }
    let I = g0;
    if (a > K.glowTop) I = g0 * Math.exp(-(a - K.glowTop) / K.glowTau);
    if (v >= 9.8) I = Math.min(I, K.glow10U);
    return I;
  }

  // ------------------------------------------------------------------ the edge height with the band cap
  /* ve(h): flat on the left (the inclination row compares the edge position at h = −1.5/−2.5/−3.5
   * within ±0.2°, so no wobble there); rising on the right for the IIHS reach line, but capped so
   * the edge tiles' Gaussian blur keeps the 0.5U 1R–3R band (max 2700) legal: the tile makes a
   * step I(v) ≈ A·½·erfc((v−ve)/(√2σ)), solved for the highest ve with I(0.5) ≤ capI. */
  function makeVeFn(K, sigV, aAt) {
    return (h) => {
      let ve = h <= K.rise[0][0] ? K.edgeV : lerpTable(K.rise, h);
      if (aAt && sigV > 0.05 && h > K.band.hLo - 0.3 && h < K.band.hHi + 0.8) {
        const a = Math.max(aAt(h), 3000);
        const cap = K.band.capV - Math.SQRT2 * sigV * erfcInv(2 * K.band.capI / a) - K.band.back;
        ve = Math.min(ve, cap);
      }
      return clamp(ve, K.edgeV - 0.06, 0.6);
    };
  }

  // ------------------------------------------------------------------ target intensity field
  /* Fine grid over the judged window (+margin). The plateau (below the edge) is relative and gets
   * the global scale s; the glow (above the edge) is designed in absolute cd and is NOT scaled.
   * Floors/ceilings from the spec are applied to the combined field, so the bisection sees them. */
  function buildTarget(spec, phiDel, K, veFn) {
    const win = spec && spec.window ? spec.window : [-25, 25, -10, 15];
    const conv = (spec && spec.conv) || 'A';
    const step = 0.2, h0 = win[0] - 0.5, h1 = win[1] + 0.5, v0 = win[2] - 0.6, v1 = win[3] + 0.6;
    const nh = Math.round((h1 - h0) / step), nv = Math.round((v1 - v0) / step);
    const items = (spec && spec.items) || [];
    const floor = new Float64Array(nh * nv);
    const ceil = new Float64Array(nh * nv).fill(Infinity);
    const stamps = [];                       // floor stamps for the coverage pass
    const FR = K.filterR;
    const stampMax = (h, v, r, val, name) => {
      const i0 = Math.max(0, Math.floor((h - r - h0) / step)), i1 = Math.min(nh - 1, Math.ceil((h + r - h0) / step));
      const j0 = Math.max(0, Math.floor((v - r - v0) / step)), j1 = Math.min(nv - 1, Math.ceil((v + r - v0) / step));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dh = h0 + (i + 0.5) * step - h, dv = v0 + (j + 0.5) * step - v;
        if (dh * dh + dv * dv <= r * r) { const k = j * nh + i; if (val > floor[k]) floor[k] = val; }
      }
      stamps.push({ h, v, r, val, name });
    };
    const stampPoly = (poly, r, val, isCeil) => {
      const hs = poly.map(p => p[0]), vs = poly.map(p => p[1]);
      const hlo = Math.min(...hs) - r - 1, hhi = Math.max(...hs) + r + 1, vlo = Math.min(...vs) - r - 1, vhi = Math.max(...vs) + r + 1;
      const i0 = Math.max(0, Math.floor((hlo - h0) / step)), i1 = Math.min(nh - 1, Math.ceil((hhi - h0) / step));
      const j0 = Math.max(0, Math.floor((vlo - v0) / step)), j1 = Math.min(nv - 1, Math.ceil((vhi - v0) / step));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const h = h0 + (i + 0.5) * step, v = v0 + (j + 0.5) * step;
        if (polyDist(poly, h, v) <= r) { const k = j * nh + i; if (isCeil ? val < ceil[k] : val > floor[k]) { if (isCeil) ceil[k] = val; else floor[k] = val; } }
      }
    };
    for (const it of items) {
      const big = (it.min || 0) >= 5000, m = big ? K.floorM : K.floorMSmall;
      if (it.kind === 'point' && it.min > 0) stampMax(it.h, it.v, FR, it.min * m, it.name);
      if (it.kind === 'point' && it.max > 0) stampPoly([[it.h - 1e-4, it.v - 1e-4], [it.h + 1e-4, it.v - 1e-4], [it.h + 1e-4, it.v + 1e-4], [it.h - 1e-4, it.v + 1e-4]], FR, it.max * K.ceilM, true);
      if (it.kind === 'zone') {
        if (it.min > 0) {
          stampPoly(it.poly, FR, it.min * (it.min >= 5000 ? K.floorM : 1.4), false);
          const ch = it.poly.reduce((a, p) => a + p[0], 0) / it.poly.length, cv = it.poly.reduce((a, p) => a + p[1], 0) / it.poly.length;
          stamps.push({ h: ch, v: cv, r: FR, val: it.min * (it.min >= 5000 ? K.floorM : 1.4), name: it.name });
        }
        if (it.max > 0) stampPoly(it.poly, FR, it.max * K.ceilM, true);
      }
    }
    // shape
    const ve = new Float64Array(nh);
    for (let i = 0; i < nh; i++) ve[i] = veFn(h0 + (i + 0.5) * step);
    const shape = new Float64Array(nh * nv), glowAbs = new Float64Array(nh * nv);
    for (let j = 0; j < nv; j++) {
      const v = v0 + (j + 0.5) * step;
      for (let i = 0; i < nh; i++) {
        const h = h0 + (i + 0.5) * step, k = j * nh + i, vej = ve[i];
        if (v <= vej) {
          if (v < K.fgFloorV) { shape[k] = 0; continue; }
          const d = vej - v;
          const g = d <= K.vertKnee ? 1 : Math.exp(-(d - K.vertKnee) / K.vertTau);
          const fg = d > K.fgKnee ? Math.exp(-((d - K.fgKnee) * (d - K.fgKnee)) / (K.fgTau * K.fgTau)) : 1;
          let I = pHorOf(h) * g * fg;
          const dh = h - K.hotH, dd = d - K.hotD;
          I += K.hotA * Math.exp(-(dh * dh / (2 * K.hotSH * K.hotSH) + dd * dd / (2 * K.hotSD * K.hotSD)));
          shape[k] = I;
        } else glowAbs[k] = glowOf(K, h, v, vej);
      }
    }
    // Ω per bin and the monotone bisection on s
    const Om = new Float64Array(nh * nv);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) Om[j * nh + i] = RF.FarField.binOmega(h0 + i * step, h0 + (i + 1) * step, v0 + j * step, v0 + (j + 1) * step, conv);
    const totalAt = (s) => {
      let t = 0;
      for (let k = 0; k < shape.length; k++) {
        const I = shape[k] > 0 ? clamp(s * shape[k], floor[k], ceil[k]) : clamp(glowAbs[k], floor[k], ceil[k]);
        t += I * Om[k];
      }
      return t;
    };
    let lo = 0, hi = 1;
    while (totalAt(hi) < phiDel && hi < 1e6) hi *= 2;
    for (let it = 0; it < 55; it++) { const mid = 0.5 * (lo + hi); if (totalAt(mid) < phiDel) lo = mid; else hi = mid; }
    const s = 0.5 * (lo + hi);
    const I = new Float64Array(nh * nv);
    const capped = new Uint8Array(nh * nv);
    let flux = 0;
    for (let k = 0; k < shape.length; k++) {
      I[k] = shape[k] > 0 ? clamp(s * shape[k], floor[k], ceil[k]) : clamp(glowAbs[k], floor[k], ceil[k]);
      flux += I[k] * Om[k];
      if (isFinite(ceil[k]) && I[k] >= ceil[k] - 1e-6) capped[k] = 1;   // pinned by a maximum row
    }
    return { h0, v0, step, nh, nv, I, Om, flux, scale: s, conv, items, stamps, ve, veFn, capped };
  }
  // bilinear sample of the design field
  function sampleI(tgt, h, v) {
    const fi = clamp((h - tgt.h0) / tgt.step, 0, tgt.nh - 1.001), fj = clamp((v - tgt.v0) / tgt.step, 0, tgt.nv - 1.001);
    const i0 = Math.floor(fi), j0 = Math.floor(fj), tx = fi - i0, ty = fj - j0;
    const a = tgt.I[j0 * tgt.nh + i0], b = tgt.I[j0 * tgt.nh + i0 + 1], c = tgt.I[(j0 + 1) * tgt.nh + i0], d = tgt.I[(j0 + 1) * tgt.nh + i0 + 1];
    return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
  }
  function hvUV(T, S, conv, h, v) {
    const d = RF.FarField.dirOf(h, v, conv);
    return RF.Engine.worldToTargetUV(T, [S[0] + d[0] * PLANE_D, S[1] + d[1] * PLANE_D, S[2] + d[2] * PLANE_D]);
  }

  // ------------------------------------------------------------------ wall-following direction cells
  /* Equal-flux cells over the directions that actually reach the housing wall. θ-rings by
   * cumulative flux, cell count per ring by the square-cell rule (n ∝ sinθc/Δθ), φ-slices
   * equal-flux within a ring. Directions blocked by the bulb cap (inferred from the source's
   * obscuration cone — the solver input does not include the fixed surfaces) or landing inside
   * the keep-out lose their flux (counted, not papered over). */
  function makeCells(input, budget, K) {
    const src = input.source, S = src.pos, fr = RF.Source.frame(src);
    const env = input.envelope;
    const keep = Math.max(env.keepOut || 0, 1.5 * RF.Source.boundingRadius(src));
    const Itot = RF.Source.totalIntegral(src);
    const T = RF.Engine.designFrame(input.target);
    const F = RF.Solver.polarFrame([-1, 0, 0], T);
    const obs = src.obscuration;
    const blkA = obs && /top|cap/i.test(obs.kind || '') ? (obs.angle || 0) * D2R : 0;
    const ax = fr.a;
    const NTH = 220, NPH = 480;
    const dth = Math.PI / NTH, dph = 2 * Math.PI / NPH;
    const dens = new Float64Array(NTH * NPH), use = new Uint8Array(NTH * NPH);
    const wAcc = new Float64Array(NTH), wCnt = new Float64Array(NTH);
    let phiAll = 0;
    for (let b = 0; b < NTH; b++) {
      const th = (b + 0.5) * dth, sn = Math.sin(th);
      for (let a = 0; a < NPH; a++) {
        const ph = (a + 0.5) * dph, d = RF.Solver.dirOf(F, th, ph), k = b * NPH + a;
        dens[k] = RF.Solver.intensityToward(src, fr, d) * sn;
        phiAll += dens[k] * dth * dph;
        if (blkA > 0 && Math.acos(clamp(d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2], -1, 1)) < blkA) continue;
        const t = RF.Geo.envInterval(env, S, d)[1];
        if (!(t > keep + 1.5)) continue;
        use[k] = 1; wAcc[b] += t; wCnt[b]++;
      }
    }
    // θ marginal over usable directions → equal-flux rings
    const mth = new Float64Array(NTH);
    for (let b = 0; b < NTH; b++) { let m = 0; for (let a = 0; a < NPH; a++) if (use[b * NPH + a]) m += dens[b * NPH + a]; mth[b] = m * dph; }
    let mAll = 0; for (let b = 0; b < NTH; b++) mAll += mth[b];
    if (!(mAll > 0)) return { cells: [], phiTot: 0, phiLost: phiAll, F, keep, Itot };
    const NR = clamp(Math.round(Math.sqrt(budget) * 1.25), 4, 24);
    const cum = new Float64Array(NTH + 1);
    for (let b = 0; b < NTH; b++) cum[b + 1] = cum[b] + mth[b];
    const thAt = (f) => {
      let lo = 0, hi = NTH; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= f) lo = m; else hi = m; }
      const seg = cum[lo + 1] - cum[lo];
      return (lo + (seg > 0 ? (f - cum[lo]) / seg : 0.5)) * dth;
    };
    // mean usable wall distance per θ bin (drives wall-aware ring splits below)
    const wMean = new Float64Array(NTH);
    for (let b = 0; b < NTH; b++) wMean[b] = wCnt[b] ? wAcc[b] / wCnt[b] : 0;
    // ring boundaries: fixed steps (12° up to 48°, 16° above) PLUS wall-aware splits — a ring whose
    // mean wall distance varies >35% straddles two walls (H11: back disc r≈45..89 vs cylinder r≈87..90
    // across θ≈64..96°); a single-rc patch on such a ring cannot hug the wall, gets pulled deep
    // inside (measured r87→r21), then delivers ~8% of its flux while blocking other facets' beams.
    const bset = new Set([0, Math.PI]);
    for (let t = 12 * D2R; t <= 48 * D2R + 1e-9; t += 12 * D2R) bset.add(t);
    for (let t = 64 * D2R; t < Math.PI - 1e-9; t += 16 * D2R) bset.add(t);
    const tb0 = [...bset].sort((a, b) => a - b);
    const tbounds = [];
    for (let i = 0; i + 1 < tb0.length; i++) {
      tbounds.push(tb0[i]);
      const b0 = Math.max(0, Math.floor(tb0[i] / dth)), b1 = Math.min(NTH - 1, Math.ceil(tb0[i + 1] / dth) - 1);
      let rmin = 1e9, rmax = 0;
      for (let b = b0; b <= b1; b++) if (wMean[b] > 0) { rmin = Math.min(rmin, wMean[b]); rmax = Math.max(rmax, wMean[b]); }
      if (rmin > 0 && rmax / rmin > 1.35) {
        let bj = -1, br = 0;
        for (let b = b0 + 1; b <= b1; b++) if (wMean[b - 1] > 0 && wMean[b] > 0) { const rr = wMean[b] > wMean[b - 1] ? wMean[b] / wMean[b - 1] : wMean[b - 1] / wMean[b]; if (rr > br) { br = rr; bj = b; } }
        if (bj > 0 && br > 1.18) tbounds.push(bj * dth);
      }
    }
    if (tbounds[tbounds.length - 1] < Math.PI - 1.5 * D2R) tbounds.push(Math.PI);
    const rings = [];
    for (let r = 0; r + 1 < tbounds.length; r++) {
      const ta = tbounds[r], tb = tbounds[r + 1], tc = 0.5 * (ta + tb);
      const bb0 = Math.max(0, Math.floor(ta / dth)), bb1 = Math.min(NTH - 1, Math.ceil(tb / dth) - 1);
      let fl = 0; for (let b = bb0; b <= bb1; b++) { const th = (b + 0.5) * dth; if (th >= ta && th < tb) fl += mth[b]; }
      rings.push({ ta, tb, tc, w: Math.max(fl, 1e-9) });
    }

    // per-ring cell count: a 55/45 flux/even mix.  Pure flux-grading starves the sharp mid/forward
    // rings (r≈89–105, σ_v≈0.25–0.4°) whose small bright-band cells the edge ladder and the upper
    // stamps need at w≈2–6 lm — with only 8–24 lm cells available every near-edge tile over-
    // delivered 3–40× (measured: A81 99 kcd edge peak, A44 12 kcd at a 1400-cd max row).
    // θ 96–130° rings get the most cells: they sit on the forward-down wall (r≈89–105, sharp σ_v)
    // and feed the near-horizon band + deep field, whose tiles must be 4–8 lm — a 16 lm cell
    // defocused to the band's design level puts a 0.8° iso tile 1.2° under the horizon and its
    // tail reads 3–5 kcd at 0.5U (measured: 14 such zones summed to 29 kcd against a 2700 max).
    // θ 96–130° rings get the most cells: they sit on the forward-down wall (r≈89–105, sharp σ_v)
    // and feed the near-horizon band + deep field, whose tiles must be 4–8 lm — a 16 lm cell
    // defocused to the band's design level puts a 0.8° iso tile 1.2° under the horizon and its
    // tail reads 3–5 kcd at 0.5U (measured: 14 such zones summed to 29 kcd against a 2700 max).
    const bandN = (tc) => (tc < 40 * D2R ? 2 : tc < 64 * D2R ? 5 : tc <= 96 * D2R ? 9 : tc <= 130 * D2R ? 17 : 6);
    const nAct = rings.filter(r => r.w > 1e-8).length;
    let wSumQ = 0; for (const r of rings) if (r.w > 1e-8) wSumQ += r.w;
    const minN = rings.map(r => (r.w > 1e-8 ? bandN(r.tc) : 0));
    const quota = rings.map((r, i) => (r.w > 1e-8 ? Math.max(minN[i], Math.round(budget * (0.5 * r.w / wSumQ + 0.5 / Math.max(1, nAct)))) : 0));
    const nAlloc = quota.map(q => Math.floor(q));
    let over = nAlloc.reduce((a, b) => a + b, 0) - budget;
    while (over > 0) {
      let bi = -1, bv = 0;
      for (let i = 0; i < nAlloc.length; i++) if (nAlloc[i] > minN[i] && nAlloc[i] - minN[i] > bv) { bv = nAlloc[i] - minN[i]; bi = i; }
      if (bi < 0) break;
      const cut = Math.min(over, nAlloc[bi] - minN[bi]);
      nAlloc[bi] -= cut; over -= cut;
    }
    let left = budget - nAlloc.reduce((a, b) => a + b, 0);
    const rema = quota.map((q, i) => [q - Math.floor(q), i]).sort((x, y) => y[0] - x[0] || x[1] - y[1]);
    for (let t = 0; left > 0 && t < rema.length; t++, left--) nAlloc[rema[t][1]]++;
    // carve cells
    const cells = [];
    const ringDbg = [];
    let failT = 0, failIn = 0, failKO = 0, madeRings = 0;
    rings.forEach((r, ri) => {
      const n = nAlloc[ri];
      const mph = new Float64Array(NPH);
      const b0 = Math.max(0, Math.floor(r.ta / dth)), b1 = Math.min(NTH - 1, Math.ceil(r.tb / dth) - 1);
      for (let a = 0; a < NPH; a++) { let m = 0; for (let b = b0; b <= b1; b++) { const th = (b + 0.5) * dth; if (th >= r.ta && th < r.tb && use[b * NPH + a]) m += dens[b * NPH + a] * dth * dph; } mph[a] = m; }
      let mR = 0; for (let a = 0; a < NPH; a++) mR += mph[a];
      if (!(mR > 0)) { ringDbg.push([(r.ta / D2R).toFixed(0), (r.tb / D2R).toFixed(0), nAlloc[ri], 'EMPTY b0 ' + b0 + ' b1 ' + b1]); return; }
      ringDbg.push([(r.ta / D2R).toFixed(0), (r.tb / D2R).toFixed(0), nAlloc[ri], mR.toFixed(3)]);
      madeRings++;
      const cph = new Float64Array(NPH + 1);
      for (let a = 0; a < NPH; a++) cph[a + 1] = cph[a] + mph[a];
      const phAt = (f) => {
        let lo = 0, hi = NPH; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cph[m] <= f) lo = m; else hi = m; }
        const seg = cph[lo + 1] - cph[lo];
        return (lo + (seg > 0 ? (f - cph[lo]) / seg : 0.5)) * dph;
      };
      for (let i = 0; i < n; i++) {
        const nEff = n;
        const pa = i === 0 ? 0 : phAt(mR * i / nEff), pb = i === nEff - 1 ? 2 * Math.PI : phAt(mR * (i + 1) / nEff);
        const pc = 0.5 * (pa + pb);
        const dir = RF.Solver.dirOf(F, r.tc, pc);
        const t = RF.Geo.envInterval(env, S, dir)[1];
        if (!(t > keep + 1.5)) { failT++; continue; }
        const Pw = [S[0] + dir[0] * (t - K.wallMargin), S[1] + dir[1] * (t - K.wallMargin), S[2] + dir[2] * (t - K.wallMargin)];
        if (!RF.Geo.envInside(env, Pw, 1e-9)) { failIn++; continue; }
        const dist = Math.hypot(Pw[0] - S[0], Pw[1] - S[1], Pw[2] - S[2]);
        if (dist < keep + 0.4) { failKO++; continue; }
        cells.push({ ta: r.ta, tb: r.tb, pa, pb, tc: r.tc, pc, dir, rc: dist, P: Pw, w: mR / nEff * (input.source.power / Itot), pq: RF.Solver.areaMap(F, dir) });
      }
    });
    const got = cells.reduce((s2, c) => s2 + c.w, 0);
    const dbg = { rings: rings.length, made: cells.length, failT, failIn, failKO, emptyRings: rings.length - madeRings, ringDbg };
    return { cells, phiTot: got, phiLost: phiAll - got, F, keep, Itot, dbg };
  }

  // ------------------------------------------------------------------ per-facet tile metadata
  /* σ_u/σ_v of each cell's facet at focus (paraboloid, di = ∞) with a provisional aim — measures
   * the real source-image blur including the filament depth, off-axis coma and the aperture. */
  /* Exact replica of the verifier's envelope test for one facet: the clip polygon (the 4 corners
   * projected to the tangent plane) subdivided 4× per edge and lifted onto the sagged quadric.
   * margin: mm of required clearance (negative = allowed to poke out). */
  function patchFits(S, P, Z, cornerDirs, env, margin) {
    const di = RF.V.dist(P, Z);
    const fq = RF.Geo.facetQuadric(P, S, Z, di);
    const frame = RF.Solver.facetFrame(fq, null);
    const ex = frame.ex, ez = fq.n;
    const ey = [ez[1] * ex[2] - ez[2] * ex[1], ez[2] * ex[0] - ez[0] * ex[2], ez[0] * ex[1] - ez[1] * ex[0]];
    const A = fq.A, b = fq.b;
    const mv = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];
    const dot = RF.V.dot;
    const corners = cornerDirs.map((d) => {
      const roots = RF.Geo.quadricRay(A, b, P, S, d).filter((t) => t > 0);
      return roots.length ? RF.V.madd(S, d, Math.min(...roots)) : null;
    });
    if (corners.some(p => !p)) return false;
    const poly = corners.map((p) => { const d = RF.V.sub(p, P); return [dot(d, ex), dot(d, ey)]; });
    const sagPt = (x, y) => {
      const e0 = RF.V.madd(P, ex, x);
      const e = [e0[0] + ey[0] * y, e0[1] + ey[1] * y, e0[2] + ey[2] * y];
      const Ae = mv(A, RF.V.sub(e, P)), Aez = mv(A, ez);
      const a = dot(ez, Aez), b2 = 2 * dot(RF.V.sub(e, P), Aez) + dot(b, ez), c2 = dot(RF.V.sub(e, P), Ae) + dot(b, RF.V.sub(e, P));
      const disc = b2 * b2 - 4 * a * c2;
      let z;
      if (Math.abs(a) < 1e-14) z = Math.abs(b2) > 1e-14 ? -c2 / b2 : 0;
      else { const q = -0.5 * (b2 + (b2 >= 0 ? 1 : -1) * Math.sqrt(Math.max(0, disc))); const r1 = q / a, r2 = Math.abs(q) > 1e-14 ? c2 / q : r1; z = Math.abs(r1) < Math.abs(r2) ? r1 : r2; }
      return [e[0] + ez[0] * z, e[1] + ez[1] * z, e[2] + ez[2] * z];
    };
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
      for (let s = 0; s < 4; s++) {
        const x = p1[0] + (p2[0] - p1[0]) * s / 4, y = p1[1] + (p2[1] - p1[1]) * s / 4;
        if (!RF.Geo.envInside(env, sagPt(x, y), margin)) return false;
      }
    }
    return true;
  }

  function cellMeta(input, tgt, cells, F, env) {
    const src = input.source, S = src.pos, T = RF.Engine.designFrame(input.target);
    const uv0 = hvUV(T, S, tgt.conv, 0, -1.5);
    const Zp = RF.Engine.targetUVtoWorld(T, uv0[0], uv0[1]);
    const safe = 0.5 / Math.max(...env.half);   // corners must sit ≥ 0.5 mm inside the envelope
    return cells.map((c) => {
      // Pull the wall point toward the source until the STIGMATIC patch fits the verifier's own
      // test (chord points lifted onto the sagged quadric).  Each cell is tested against its OWN
      // forward aim — the mildest, representative vergence.  Cells whose forward direction cannot
      // reach the design half-plane (side-wall / near-equator) skip the pull: the own-aim test
      // point at PLANE_D/twN makes the test quadric degenerate for wide cells (no corner roots)
      // and the loop burned all 26 pulls, stranding facets at r≈21 (measured: 8% of their flux
      // delivered, 49% of the build's rays blocked).  Their real fit happens in assign against
      // the actual zone aim.
      const rc0 = c.rc;
      let rc = c.rc, ok = false;
      const cdirs = [[c.ta, c.pa], [c.tb, c.pa], [c.tb, c.pb], [c.ta, c.pb]].map(([t, p]) => RF.Solver.dirOf(F, t, p));
      const fwd = RF.V.dot(c.dir, [-1, 0, 0]);
      const twN = Math.max(0.25, fwd);
      const Zc = RF.V.madd(S, c.dir, PLANE_D / twN);
      if (fwd >= 0.08) {
        for (let tries = 0; tries < 8 && !ok; tries++, rc *= 0.92) {
          const Pw = RF.V.madd(S, c.dir, rc);
          if (RF.V.dist(Pw, S) < Math.max(cc_keep(input) + 0.4, rc0 * 0.62)) break;
          if (patchFits(S, Pw, Zc, cdirs, env, -safe)) { ok = true; break; }
        }
      } else ok = true;
      if (rc !== c.rc) { c.rc = rc; c.P = RF.V.madd(S, c.dir, rc); }
      if (!ok) return { sigU: 9, sigV: 9 };
      const di = RF.V.dist(c.P, Zc);
      const fq = RF.Geo.facetQuadric(c.P, S, Zc, di);
      const { ex, ey } = RF.Solver.facetFrame(fq, null);
      const corners = cdirs.map((d) => {
        const roots = RF.Geo.quadricRay(fq.A, fq.b, c.P, S, d).filter((t) => t > 0);
        return roots.length ? RF.V.madd(S, d, Math.min(...roots)) : c.P;
      });
      const apCov = RF.Solver.apertureCov({ kind: 'poly', pts3: corners }, c.P, ex, ey);
      const tm = RF.Solver.tileModel(T, src, { P: c.P, S0: S, Z: Zp, di: Infinity, apCov });
      if (!tm.ok) return { sigU: 9, sigV: 9 };
      return { sigU: Math.sqrt(tm.cov[0]) / MM_PER_DEG, sigV: Math.sqrt(tm.cov[2]) / MM_PER_DEG };
    });
  }
  function cc_keep(input) {
    const env = input.envelope;
    return Math.max(env.keepOut || 0, 1.5 * RF.Source.boundingRadius(input.source));
  }

  // ------------------------------------------------------------------ assignment
  /* Edge band: the sharpest-V facets, aims spaced along the cut-off (requirement-weighted), tile
   * centres just below the edge so the step lands on ve(h). Transport: the rest matched to the
   * target by cumulative requirement (facets in (p,q) order, target cells in (h,v) order, exact
   * cumulative flux ↔ cumulative requirement). Coverage: every floor stamp must have a facet aimed
   * nearby, else steal the nearest transport facet and re-aim it. */
  function assign(cc, meta, tgt, input, K) {
    const { h0, v0, step, nh, nv, I, Om } = tgt;
    const S = input.source.pos, rho = input.limits.reflectivity, T = RF.Engine.designFrame(input.target);
    const cells = cc.cells, N = cells.length;
    const veAt = tgt.veFn;
    const phiAvg = cc.phiTot / Math.max(1, N);
    // ---- requirement field, band split.  Excluded from the transport: the upper glow (v > ve+0.35,
    // served by dedicated spot tiles), maximum-row neighbourhoods (a facet cannot be dim enough
    // there — its focus tile already peaks at 20–45 kcd — so leave the row to spots/tails), and the
    // spot-coverage discs around every floor stamp.
    const covered = new Uint8Array(nh * nv);
    for (const st of tgt.stamps) {
      const i0 = Math.max(0, Math.floor((st.h - 0.9 - h0) / step)), i1 = Math.min(nh - 1, Math.ceil((st.h + 0.9 - h0) / step));
      const j0 = Math.max(0, Math.floor((st.v - 0.7 - v0) / step)), j1 = Math.min(nv - 1, Math.ceil((st.v + 0.7 - v0) / step));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) covered[j * nh + i] = 1;
    }
    let Rband = 0;
    const bandCols = new Float64Array(nh), colHas = new Uint8Array(nh);
    const T2 = [];
    for (let j = 0; j < nv; j++) {
      const v = v0 + (j + 0.5) * step;
      for (let i = 0; i < nh; i++) {
        const h = h0 + (i + 0.5) * step, k = j * nh + i, r = I[k] * Om[k];
        const vej = tgt.ve[i];
        if (v > vej + 0.35) continue;
        if (tgt.capped && tgt.capped[k]) continue;
        if (covered[k]) continue;
        if (h >= -11.5 && h <= 3.6 && v >= vej - K.bandLo && v <= vej + K.bandHi) {
          Rband += r; bandCols[i] += r; colHas[i] = 1;
        } else T2.push({ h, v, r, om: Om[k], k });
      }
    }
    // ---- edge facets: a ladder along the cut-off (the inclination row compares the edge position
    // at h = −1.5/−2.5/−3.5, so the left tiles need near-equal blur and level aims).  Per position
    // pick the unused sharp-σv cell whose FOCUSED PEAK best matches the design level just below
    // the aim: an oversized edge tile (24.6 lm focused ≈ 99 kcd) pushes 7–8 kcd of Gaussian tail
    // through the 0.5U row 0.9° above (measured A81) — the row max is 2700.
    const leftH = [-1.2, -2.6, -4.0, -5.6, -7.4, -9.4], rightH = [0.8, 1.6, 2.4, 3.2];
    const candE = cells.map((c, i) => i).filter(i => meta[i].sigV <= Math.min(K.edgeSigCap + 0.2, 0.5) && meta[i].sigU < 4)
      .sort((a, b) => meta[a].sigV - meta[b].sigV || meta[a].sigU - meta[b].sigU || a - b);
    const sigProvE = 0.3;
    const peakOf = (i) => cells[i].w * rho / (2 * Math.PI * (Math.max(meta[i].sigU, 0.1) * D2R) * (Math.max(meta[i].sigV, 0.08) * D2R));
    const posList = leftH.concat(rightH).map(h => ({ h, want: 0 })).map(ps => {
      const v0 = veAt(ps.h) - K.edgeAimBack * 3.46 * sigProvE;
      return { h: ps.h, v0, want: Math.max(sampleI(tgt, ps.h, v0 - 0.5), 3000) };
    });
    posList.sort((a, b) => b.want - a.want);
    const usedE = new Uint8Array(N), edge = [];
    let leftSig = 0;
    for (const ps of posList) {
      let bi = -1, bc = 1e9;
      for (const i of candE) {
        if (usedE[i]) continue;
        const m = meta[i];
        const pk = peakOf(i);
        if (pk > 1.6 * ps.want && bc < 1e8) continue;   // hard cap: an oversized edge tile pushes
        // 7–8 kcd of tail through the 0.5U row 0.9° above (measured A81); a slightly dim edge
        // step is recoverable by the transport, a flooded max row is not.
        const cost = Math.abs(Math.log(Math.max(pk, 1) / ps.want)) + 1.5 * Math.max(0, m.sigV - 0.34)
          + (ps.h < 0 && leftSig ? 3 * Math.abs(m.sigV - leftSig) : 0);
        if (cost < bc) { bc = cost; bi = i; }
      }
      if (bi < 0) break;
      usedE[bi] = 1;
      if (ps.h < 0 && !leftSig) leftSig = meta[bi].sigV;
      edge.push({ i: bi, h: ps.h, v: ps.v0, sigT: 25, edge: true });
    }
    // re-derive the aims from the picked cells' actual median σv (the step lands on ve(h))
    const sigSel = edge.map(e => Math.max(meta[e.i].sigV, 0.05)).sort((a, b) => a - b);
    const sigMed = sigSel[Math.floor(sigSel.length / 2)] || K.sigProv;
    for (const e of edge) e.v = veAt(e.h) - K.edgeAimBack * 3.46 * sigMed;
    // ---- transport for the rest (exact cumulative flux ↔ cumulative requirement)
    const isEdge = new Uint8Array(N); for (const e of edge) isEdge[e.i] = 1;
    const zones = new Array(N).fill(null);
    for (const e of edge) zones[e.i] = { aim: [e.h, e.v], sigT: 25, om: 0, w: cells[e.i].w, edge: true, stolen: false };
    // flux-graded pairing: the brightest cells take the largest requirement slices (with focus-only
    // tiles a cell's tile peak is fixed by its flux — a dim cell on a bright slice kills the row,
    // a bright cell on a dim slice over-delivers).  Both sides sorted by mass, paired in order.
    // Cells whose envelope pull-in failed (meta σ 9) are never offered to the build.
    const rest = cells.map((c, i) => i).filter(i => !isEdge[i] && meta[i].sigU < 4).sort((a, b) => cells[b].w - cells[a].w || a - b);
    T2.sort((a, b) => b.r - a.r || a.h - b.h);
    const Rtot = T2.reduce((s2, x) => s2 + x.r, 0);
    const fluxTot = rest.reduce((s2, i) => s2 + cells[i].w, 0) || 1;
    let cursor = 0, cellPtr = 0, cellTaken = 0, cF = 0;
    for (let jj = 0; jj < rest.length; jj++) {
      const i = rest[jj];
      const wantFrom = Rtot * cF / fluxTot;
      cF += cells[i].w;
      const wantTo = Rtot * cF / fluxTot;
      const zs = [];
      let guard = 0;
      while (cursor < wantTo - 1e-12 && cellPtr < T2.length && guard++ < 400000) {
        const cell = T2[cellPtr];
        const avail = cell.r - cellTaken;
        const need = wantTo - Math.max(cursor, wantFrom);
        const take = Math.min(avail, need);
        if (take > 1e-15) {
          const f = take / cell.r;
          zs.push({ cell, frac: f });
          cursor += take; cellTaken += take;
        }
        if (cellTaken >= cell.r - 1e-12) { cellPtr++; cellTaken = 0; }
        if (take >= need - 1e-12) break;
      }
      let su = 0, sv = 0, sr = 0, om = 0;
      for (const z of zs) { su += z.cell.h * z.frac * z.cell.r; sv += z.cell.v * z.frac * z.cell.r; sr += z.frac * z.cell.r; om += z.cell.om * z.frac; }
      const aim = sr > 0 ? [su / sr, sv / sr] : [0, -2];
      // tile size from the design level at the aim (the tile's peak ≈ the design): σ = √(Φ/(2π·I)).
      // Zone-area-based σ made dim glow zones 3–5× too bright and flooded the 0.5U/1U rows.
      const Iaim = Math.max(sampleI(tgt, aim[0], aim[1]), 30);
      const sigRad = Math.sqrt((cells[i].w * rho) / (2 * Math.PI * Iaim));
      // never cross: a crossed tile (di < focus) is a wide astigmatic ring that tileModel's Gaussian
      // moment wildly under-describes (measured: a 500 mm request produced a multi-degree ring that
      // flooded the 0.5–1.5U rows).  Clamp to the cell's focus tile; over-delivery at min-only rows
      // is legal, a ring is not.
      const focusIso = Math.sqrt((meta[i].sigU * meta[i].sigU + meta[i].sigV * meta[i].sigV) / 2) * MM_PER_DEG;
      zones[i] = { aim, sigT: clamp(Math.min(sigRad * PLANE_D, 0.98 * focusIso), 25, 5200), om, w: cells[i].w, edge: false, stolen: false, Iaim };
    }
    // ---- envelope fit + meta refresh: the build aims every facet at its ZONE aim; an off-axis
    // aim can make a patch that pokes out of the housing between its corners.  Re-pull the cell
    // against its actual aim with the verifier's exact test (bounded: a deep-pulled patch floats
    // mid-housing, blocks other facets' beams and delivers a fraction of its flux — measured
    // r87→r21: 2.46 of 31.6 lm).  A pull also grows the tile's σ (the source image magnifies as
    // r shrinks) so the meta is RE-READ at the fitted position — a stale σv 0.4 hid a real 1.3°
    // V-streak and starved the deep-spot predictions (measured 12.2 kcd predicted, 652 delivered).
    const envA = input.envelope, safeA = 0.5 / Math.max(...envA.half);
    const fitZones = () => {
      for (let i = 0; i < N; i++) {
        const z = zones[i];
        if (!z || meta[i].sigU > 4) continue;
        const c = cells[i];
        const aimUV = hvUV(T, S, tgt.conv, z.aim[0], z.aim[1]);
        const Z = RF.Engine.targetUVtoWorld(T, aimUV[0], aimUV[1]);
        const cdirs = [[c.ta, c.pa], [c.tb, c.pa], [c.tb, c.pb], [c.ta, c.pb]].map(([t, p]) => RF.Solver.dirOf(cc.F, t, p));
        const rc0 = c.rc;
        let fitted = false;
        for (let tries = 0; tries < 30 && !fitted; tries++) {
          const Pw = RF.V.madd(S, c.dir, c.rc);
          if (RF.V.dist(Pw, S) < Math.max(cc_keep(input) + 0.4, rc0 * 0.55)) break;
          if (patchFits(S, Pw, Z, cdirs, envA, -safeA * 4)) fitted = true;
          else { c.rc *= 0.92; c.P = RF.V.madd(S, c.dir, c.rc); }
        }
        if (!fitted) { meta[i].sigU = 9; continue; }
        if (Math.abs(c.rc - rc0) > 0.04 * rc0) {
          const diF = RF.V.dist(c.P, Z);
          const fq2 = RF.Geo.facetQuadric(c.P, S, Z, diF);
          const fr2 = RF.Solver.facetFrame(fq2, null);
          const corners2 = cdirs.map((d) => { const roots = RF.Geo.quadricRay(fq2.A, fq2.b, c.P, S, d).filter((t) => t > 0); return roots.length ? RF.V.madd(S, d, Math.min(...roots)) : c.P; });
          const ap2 = RF.Solver.apertureCov({ kind: 'poly', pts3: corners2 }, c.P, fr2.ex, fr2.ey);
          const tm2 = RF.Solver.tileModel(T, input.source, { P: c.P, S0: S, Z, di: diF, apCov: ap2 });
          if (!tm2.ok) { meta[i].sigU = 9; continue; }
          meta[i].sigU = Math.sqrt(tm2.cov[0]) / MM_PER_DEG;
          meta[i].sigV = Math.sqrt(tm2.cov[2]) / MM_PER_DEG;
        }
      }
    };
    fitZones();
    // ---- sharpness swap: the sequential pairing gives bright-plateau slices (which want sub-0.6°
    // tiles) to soft back-wall cells (whose focus tile is 0.9–1.7° — the source image through them
    // is huge).  With focus-only tiles the mismatch is measured as focusIso / wanted σ: swap a
    // much-too-fat cell with a sharper cell whose own slice tolerates its tile.
    const isoMM = (i) => Math.sqrt((meta[i].sigU * meta[i].sigU + meta[i].sigV * meta[i].sigV) / 2) * MM_PER_DEG;
    for (let sweep = 0; sweep < 3; sweep++) {
      let swaps = 0;
      for (let a = 0; a < rest.length; a++) {
        const i = rest[a]; const zi = zones[i]; if (!zi || zi.edge || meta[i].sigU > 4) continue;
        const vi = isoMM(i) / Math.max(60, zi.sigT);        // ≫ 1: cell much fatter than its slice wants
        if (vi <= 1.6) continue;
        let bj = -1, bscore = 0;
        for (let b = 0; b < rest.length; b++) {
          const j = rest[b]; if (j === i) continue;
          const zj = zones[j]; if (!zj || zj.edge) continue;
          if (isoMM(j) > 1.3 * Math.max(60, zi.sigT)) continue;   // j can't serve i's slice sharply
          if (isoMM(i) > 1.3 * Math.max(60, zj.sigT)) continue;   // i would be too fat for j's slice
          const score = vi + isoMM(j) / Math.max(60, zj.sigT);
          if (score > bscore) { bscore = score; bj = j; }
        }
        if (bj < 0) continue;
        const j = bj, zj = zones[j];
        zones[i] = { aim: zj.aim, sigT: clamp(Math.min(Math.sqrt((cells[i].w * rho) / (2 * Math.PI * Math.max(30, zj.Iaim || 1000))) * PLANE_D, 0.98 * isoMM(i)), 25, 5200), om: zj.om, w: cells[i].w, edge: false, stolen: false, Iaim: zj.Iaim };
        zones[j] = { aim: zi.aim, sigT: clamp(Math.min(Math.sqrt((cells[j].w * rho) / (2 * Math.PI * Math.max(30, zi.Iaim || 1000))) * PLANE_D, 0.98 * isoMM(j)), 25, 5200), om: zi.om, w: cells[j].w, edge: false, stolen: false, Iaim: zi.Iaim };
        swaps++;
      }
      if (!swaps) break;
    }
    // V-streak gate: a cell whose focus tile is tall in V (the filament's length image — top/bottom
    // wall cells at φ≈π/2,3π/2 measure σ_v 1.1–1.3°, side-wall cells 0.35–0.5°) floods the upper
    // rows when its zone sits near the horizon: a σ_v 1.3° tile aimed at −0.9 reads 9 kcd at 0.5U
    // (measured A42); even aimed at −2.4 it still reads 1.3 kcd.  Swap such zones (σ_v OR φ
    // criterion) deep — below −2.2 — with a side-wall sharp-V cell serving a deep slice;
    // over-delivery deep is legal, a flood over the max rows is not.
    for (let sweep = 0; sweep < 2; sweep++) {
      let swaps = 0;
      for (let a = 0; a < rest.length; a++) {
        const i = rest[a]; const zi = zones[i]; if (!zi || zi.edge || meta[i].sigU > 4) continue;
        if (!(meta[i].sigV > 0.55 && zi.aim[1] > -1.6)) continue;
        let bj = -1, bscore = 0;
        for (let b = 0; b < rest.length; b++) {
          const j = rest[b]; if (j === i) continue;
          const zj = zones[j]; if (!zj || zj.edge || meta[j].sigU > 4) continue;
          if (!(meta[j].sigV <= 0.45 && zj.aim[1] < -2.4)) continue;
          const score = 2 + (meta[i].sigV - meta[j].sigV) + cells[i].w / Math.max(1, cells[j].w);
          if (score > bscore) { bscore = score; bj = j; }
        }
        if (bj < 0) continue;
        const j = bj, zj = zones[j];
        zones[i] = { aim: zj.aim, sigT: clamp(Math.min(Math.sqrt((cells[i].w * rho) / (2 * Math.PI * Math.max(30, zj.Iaim || 1000))) * PLANE_D, 0.98 * isoMM(i)), 25, 5200), om: zj.om, w: cells[i].w, edge: false, stolen: false, Iaim: zj.Iaim };
        zones[j] = { aim: zi.aim, sigT: clamp(Math.min(Math.sqrt((cells[j].w * rho) / (2 * Math.PI * Math.max(30, zi.Iaim || 1000))) * PLANE_D, 0.98 * isoMM(j)), 25, 5200), om: zi.om, w: cells[j].w, edge: false, stolen: false, Iaim: zi.Iaim };
        swaps++;
      }
      if (!swaps) break;
    }
    for (let i = 0; i < N; i++) if (!isEdge[i] && !zones[i]) zones[i] = { aim: [0, -3], sigT: 1200, om: 0.01, w: cells[i].w, edge: false, stolen: false };
    // ---- floor stamps: EVERY minimum gets a dedicated focused tile, FLUX-MATCHED: the cell is
    // chosen whose focused peak, read at the stamp's row with the Gaussian tail law, fits between
    // the row's min and every nearby maximum row.  A whole-facet tile aimed at a max-adjacent row
    // over-delivers 5–20× (the 0.5U/1U flood); a tile aimed too high can't cover a 0.5U min at all.
    const used = new Uint8Array(N);
    const veOfH = (h) => tgt.ve[clamp(Math.round((h - h0) / step - 0.5), 0, nh - 1)];
    const isUpper = (h, v) => v > veOfH(h) + 0.35;
    const specMax = [];
    for (const it of (input.spec && input.spec.items) || []) {
      if (it.on === false || it.max === undefined || !(it.poly || it.h !== undefined)) continue;
      const poly = it.poly || [[it.h, it.v], [it.h, it.v]];
      const hs = poly.map(p => p[0]), vs = poly.map(p => p[1]);
      specMax.push({ hLo: Math.min(...hs), hHi: Math.max(...hs), v: 0.5 * (Math.min(...vs) + Math.max(...vs)), max: it.max });
    }
    const spots = [];
    for (const st of tgt.stamps) {
      const near = isUpper(st.h, st.v) && st.v <= veOfH(st.h) + 1.0;   // just above the edge: aim high, read the tail
      spots.push({ h: st.h, v: near ? st.v + 0.55 : st.v, rowV: st.v, need: st.val * 1.45 });
    }
    spots.push({ h: -3, v: 2.4 }, { h: 5, v: 2.5 }, { h: 10, v: 2.6 });   // general glow coverage
    // tight-window spots first (scarce small cells must go to the max-adjacent rows, not to the
    // unconstrained far mins), then pick the SMALLEST sufficient cell on cost ties.
    const nMaxNear = (sp) => specMax.reduce((n, mx) => n + (sp.h >= mx.hLo - 1.2 && sp.h <= mx.hHi + 1.2 ? 1 : 0), 0);
    spots.sort((a, b) => nMaxNear(b) - nMaxNear(a) || a.need - b.need);
    const spotPick = (sp) => {
      const cands = [];
      const upperSpot = sp.rowV > veOfH(sp.h) + 0.2;    // max-adjacent: flood-limited region
      const overCap = sp.rowV < -1.2 ? 3 : 2.2;         // over-delivery drives the peak/glare rows
      const Irow = Math.max(sampleI(tgt, sp.h, sp.rowV), 60);
      for (let i = 0; i < N; i++) {
        if (isEdge[i] || used[i]) continue;
        const m = meta[i]; if (!(m.sigV > 0.02) || m.sigU > 4) continue;
        if (upperSpot && m.sigV > 0.5) continue;
        const sv = Math.max(m.sigV, 0.12), su = Math.max(m.sigU, 0.12);
        // upper stamps are served with a design-level-defocused tile: a focused 14 lm cell peaks
        // 12–60 kcd and blows the 0.5U/1U/1.5U max rows 5–40× (measured A44/A50/A81); the wide
        // tile spreads the min-row light instead.  σ below is the candidate's tile σ with that
        // defocus applied.
        const sigW = upperSpot ? Math.min(Math.sqrt(cells[i].w * rho / (2 * Math.PI * Irow)) * PLANE_D / MM_PER_DEG, 1.6) : 0;
        // 1.6° cap: wider defocus tiles flood the 4U/10U–90U rows (measured 398 vs max 125)
        const svT = Math.max(sv, sigW), suT = Math.max(su, sigW);
        const peak = cells[i].w * rho / (2 * Math.PI * (suT * D2R) * (svT * D2R));
        let cost = 0;
        const at = (vRow) => peak * Math.exp(-0.5 * ((sp.v - vRow) / svT) * ((sp.v - vRow) / svT));
        const pred = at(sp.rowV);
        if (pred < sp.need * 1.05) cost += 1 + (sp.need * 1.05 - pred) / sp.need;
        else if (pred > sp.need * overCap) cost += (pred - sp.need * overCap) / sp.need;
        for (const mx of specMax) {
          if (sp.h < mx.hLo - 1.2 || sp.h > mx.hHi + 1.2) continue;
          const pr = at(mx.v), lim = mx.max * 0.78;
          if (pr > lim) cost += 3 + 3 * (pr - lim) / lim;
        }
        cands.push({ i, cost, peak, sigW });
      }
      cands.sort((a, b) => a.cost - b.cost || a.peak - b.peak || a.i - b.i);
      return cands.length ? cands[0].i : -1;
    };
    for (const sp of spots) {
      const i = spotPick(sp);
      if (i < 0) continue;
      used[i] = 1;
      const upper = sp.rowV > veOfH(sp.h) + 0.2;
      const Irow = Math.max(sampleI(tgt, sp.h, sp.rowV), 60);
      const sigT = upper ? clamp(Math.sqrt(cells[i].w * rho / (2 * Math.PI * Irow)) * PLANE_D, 25, 700) : 25;
      zones[i] = { aim: [sp.h, sp.v], sigT, om: 0, w: cells[i].w, edge: false, stolen: true };
    }
    // ---- final fit for the zones assigned/changed after the first pass (the swapped cells and
    // the newly placed stamp tiles); cells already fit re-validate in place
    fitZones();
    // ---- emit items + zones in cell order (cells whose envelope fit failed are dropped)
    const items = [], zOut = [], intent = [];
    for (let i = 0; i < N; i++) {
      if (meta[i].sigU > 4) continue;
      const c = cells[i], z = zones[i];
      const aimUV = hvUV(T, S, tgt.conv, z.aim[0], z.aim[1]);
      items.push({ ta: c.ta, tb: c.tb, pa: c.pa, pb: c.pb, tc: c.tc, dir: c.dir, rc: c.rc, w: c.w, pq: c.pq });
      zOut.push({ aim: aimUV, sigma: z.sigT, empty: false });
      intent.push({ facet: null, cells: [], tag: z.edge ? 'edge' : (z.stolen ? 'stamp' : 'zone'), aimHV: z.aim.map(x => +x.toFixed(2)), sigT: +z.sigT.toFixed(0), w: +c.w.toFixed(2) });
    }
    return { items, zones: zOut, intent, edge, Rband };
  }

  // ------------------------------------------------------------------ build through ModeA
  function buildWith(input, probeScene, cc, asg) {
    const T = RF.Engine.designFrame(input.target);
    const info = { T, res: T.res, cell: 2 * T.half / T.res, cells: [], sum: 1, n: 0, cu: 0, cv: 0, paintAt: () => 0 };
    const p = {
      scene: probeScene, src: input.source, S: input.source.pos.slice(), fr: RF.Source.frame(input.source),
      info, T, F: cc.F, env: input.envelope, keep: cc.keep, Itot: input.source.power, Zc: RF.Engine.targetUVtoWorld(T, 0, -2000),
      spokes: [], items: asg.items, zones: asg.zones, intent: asg.intent,
      report: { ok: false, warnings: [], zones: asg.zones.map(z => ({ facet: null, flux: 0, aim: z.aim })) },
    };
    const g = RF.ModeA.build(p);
    g.report = p.report;
    g.plan = p;
    return g;
  }

  // ------------------------------------------------------------------ registration
  RF.Solvers.register({
    id: 'us-lowbeam',
    name: 'US low beam (spec-driven wall-following reflector)',
    version: '0.2',
    modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'checkTrace', label: 'Calibration trace + repair', type: 'checkbox', default: true },
      { key: 'traceRays', label: 'Calibration trace rays', type: 'number', min: 50000, step: 50000, default: 250000 },
    ],
    solve(input, s, tools) {
      const notes = [];
      const spec = input.spec;
      const rho = input.limits.reflectivity;
      const budget = input.limits.maxFacets;
      const K = Object.assign({}, P);          // per-solve knobs (never mutate module state)
      const probeScene = {
        source: input.source, target: input.target, envelope: input.envelope,
        modeA: { paint: [], budget, facetType: 'curved', reflectivity: rho, minDistance: s.minDistance },
      };

      if (!spec || !spec.items || !spec.items.length) {   // non-spec fallback: ModeA on the working paint
        const probe2 = Object.assign({}, probeScene, { modeA: Object.assign({}, probeScene.modeA, { paint: input.paint && input.paint.cells ? input.paint.cells.slice() : [] }) });
        const g = RF.ModeA.generate(probe2);
        notes.push('no spec: built the working paint with ModeA directly');
        tools.progress(1);
        return { surfaces: g.surfaces, intent: g.intent, notes };
      }
      tools.progress(0.04);

      // ---- 1) direction cells (wall-following)
      const cc = makeCells(input, budget, K);
      const capShare = input.source.power > 0 ? cc.phiTot / input.source.power : 0;
      notes.push(`cells: ${cc.cells.length} wall facets intercept ${(100 * capShare).toFixed(0)}% of the bulb (${cc.phiTot.toFixed(0)} lm), ${(100 * (1 - capShare)).toFixed(0)}% lost (cap cone / keep-out) [dbg rings ${cc.dbg.rings} made ${cc.dbg.made} empty ${cc.dbg.emptyRings} failT ${cc.dbg.failT} failIn ${cc.dbg.failIn} failKO ${cc.dbg.failKO}]`);
      const phiDel = cc.phiTot * rho * 0.97;
      tools.progress(0.16);

      // ---- 2) design pass 1 (provisional edge blur) → per-facet σ → design pass 2 (measured σ)
      let tgt = buildTarget(spec, phiDel, K, makeVeFn(K, K.sigProv, null));
      const meta = cellMeta(input, tgt, cc.cells, cc.F, input.envelope);
      const sigSort = meta.map(m => m.sigV).sort((a, b) => a - b);
      const sigEdge = sigSort[Math.min(3, sigSort.length - 1)] || K.sigProv;
      const ve1 = makeVeFn(K, K.sigProv, null);
      const aAt = (h) => Math.max(sampleI(tgt, h, ve1(h) - 0.55), 4000);
      tgt = buildTarget(spec, phiDel, K, makeVeFn(K, sigEdge, aAt));
      notes.push(`target: ∫I dΩ = ${tgt.flux.toFixed(0)} lm (deliverable ${phiDel.toFixed(0)}), scale ${tgt.scale.toFixed(0)}, edge σ_v ${sigEdge.toFixed(2)}°`);
      tools.progress(0.3);

      // ---- 3) assign + build (+ up to 2 repair passes from a calibration trace)
      let asg = assign(cc, meta, tgt, input, K);
      let built = buildWith(input, probeScene, cc, asg);
      let surfaces = built.surfaces || [];
      const rep = built.report || {};
      notes.push(`build: ${surfaces.length} facets, dropped ${rep.dropped || 0}, pulled ${rep.pulled || 0}, clamped ${rep.clamped || 0}${(rep.warnings || []).length ? ' — ' + rep.warnings[0] : ''}`);
      tools.progress(0.6);

      if (s.checkTrace && tools.trace && surfaces.length) {
        for (let round = 0; round < 2; round++) {
          let tr;
          try { tr = tools.trace(surfaces, { rays: Math.round(s.traceRays), spec: true }); }
          catch (e) { notes.push('check trace failed: ' + String(e && e.message || e).slice(0, 140)); break; }
          const rows = (tr.spec && tr.spec.rows) || [];
          const fails = rows.filter(x => x.verdict === 'fail');
          notes.push(`check ${round + 1}: ${tr.spec ? `${tr.spec.n.pass} pass / ${tr.spec.n.fail} fail / ${tr.spec.n.unsure} unsure` : 'no report'}${fails.length ? ' — ' + fails.map(f => f.name).join(', ') : ''}`);
          if (!fails.length) break;
          // knob adjustments from the fail names (deterministic)
          const hi = (re) => fails.some(f => !f.isMin && re.test(f.name));
          if (hi(/0\.5U 1R/)) { K.band.capI *= 0.55; K.edgeAimBack += 0.12; }
          if (hi(/1U|1\.5U|0\.5U 1\.5L/)) { K.glowL *= 0.6; K.glowR *= 0.6; }
          if (hi(/10U|90U/)) { K.glow10U *= 0.55; K.glowTop *= 0.8; }
          // requirement boost/cut around the failed rows, then redesign + re-assign + rebuild
          const boost = [];
          for (const f of fails) {
            const it = spec.items.find(x => x.name === f.name) || {};
            let hh = it.h, vv = it.v;
            if (it.poly) { hh = it.poly.reduce((a, p) => a + p[0], 0) / it.poly.length; vv = it.poly.reduce((a, p) => a + p[1], 0) / it.poly.length; }
            if (hh === undefined) continue;
            boost.push({ h: hh, v: vv, isMin: !!f.isMin });
          }
          const tgt2 = buildTarget(spec, phiDel, K, makeVeFn(K, sigEdge, (h) => Math.max(sampleI(tgt, h, ve1(h) - 0.55), 4000)));
          for (const b of boost) {
            const i0 = clamp(Math.floor((b.h - 1.6 - tgt2.h0) / tgt2.step), 0, tgt2.nh - 1), i1 = clamp(Math.ceil((b.h + 1.6 - tgt2.h0) / tgt2.step), 0, tgt2.nh - 1);
            const j0 = clamp(Math.floor((b.v - 1.1 - tgt2.v0) / tgt2.step), 0, tgt2.nv - 1), j1 = clamp(Math.ceil((b.v + 1.1 - tgt2.v0) / tgt2.step), 0, tgt2.nv - 1);
            for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
              const k2 = j * tgt2.nh + i;
              tgt2.I[k2] = Math.max(1, tgt2.I[k2] * (b.isMin ? 1.9 : 0.42));
            }
          }
          tgt = tgt2;
          asg = assign(cc, meta, tgt, input, K);
          built = buildWith(input, probeScene, cc, asg);
          surfaces = built.surfaces || [];
          notes.push(`repair ${round + 1}: rebuilt ${surfaces.length} facets (${boost.length} row(s) adjusted, band cap ${(K.band.capI | 0)}, glow ×${(K.glowL / P.glowL).toFixed(2)})`);
          tools.progress(0.6 + 0.2 * (round + 1));
        }
      }
      tools.progress(1);
      return { surfaces, intent: built.intent, notes };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
