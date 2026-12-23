/* Flux headlamp bench: opus55-hl-h11's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus55-hl-h11--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — hl-mfr: a multi-facet reflector (MFR) low beam for an axial halogen filament, FMVSS 108 LB2V.
 *
 * Idea (edge anchoring): a faceted paraboloid fills the housing, focus on the filament.  Every facet is an exact
 * collimating paraboloid patch (engine `facet`, di = ∞) with its own aim.  A small deterministic splat model computes
 * each facet's filament image in the far field (Lambertian cylinder skin, black-top shadow, the judge's 18.3 m parallax),
 * and the facet is aimed so that the TOP of its image sits on the cut-off line.  The cut-off then comes from geometry,
 * not from flux balancing.  Horizontal aims are filled greedily against a hot-spot + wide-band target.  A few small
 * extra facets throw the dim light the FMVSS upper rows ask for (4U 8L/8R, 2U 4L, 1.5U and 0.5U 1R–3R).
 * Then a short traced calibration loop (the judge's own verdict) fixes what the model got wrong.
 */
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const nrm = (a) => mul(a, 1 / (len(a) || 1));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dirOf = (h, v) => [Math.cos(v * D2R) * Math.cos(h * D2R), -Math.cos(v * D2R) * Math.sin(h * D2R), Math.sin(v * D2R)];
  const hvOf = (d) => { const L = len(d) || 1; return [Math.atan2(-d[1] / L, d[0] / L) * R2D, Math.asin(Math.max(-1, Math.min(1, d[2] / L))) * R2D]; };

  // ---------------------------------------------------------------- 2D convex polygon helpers (y, z)
  function clipPoly(poly, a, b, c) {           // keep a*y + b*z <= c
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const P = poly[i], Q = poly[(i + 1) % poly.length];
      const fp = a * P[0] + b * P[1] - c, fq = a * Q[0] + b * Q[1] - c;
      if (fp <= 0) out.push(P);
      if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) { const t = fp / (fp - fq); out.push([P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]); }
    }
    return out;
  }
  function polyArea(p) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; } return a / 2; }
  function polyCentroid(p) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length], w = q[0] * r[1] - r[0] * q[1]; a += w; cx += (q[0] + r[0]) * w; cy += (q[1] + r[1]) * w; }
    return Math.abs(a) < 1e-12 ? p[0].slice() : [cx / (3 * a), cy / (3 * a)];
  }
  function inConvex(p, y, z) {
    let s = 0;
    for (let i = 0; i < p.length; i++) {
      const q = p[i], r = p[(i + 1) % p.length], c = (r[0] - q[0]) * (z - q[1]) - (r[1] - q[1]) * (y - q[0]);
      if (c !== 0) { if (s === 0) s = Math.sign(c); else if (Math.sign(c) !== s) return false; }
    }
    return true;
  }

  // ---------------------------------------------------------------- the lamp geometry
  function geometry(input) {
    const src = input.source, env = input.envelope, S = src.pos.slice();
    const c = env.center, h = env.half, shape = env.shape || 'box';
    const ax = shape === 'cylinder' ? (env.axis === undefined ? 2 : env.axis) : 0;
    if (shape === 'cylinder' && ax !== 0) throw new Error('hl-mfr: cylinder envelope must have its axis along x');
    const xb = c[0] - h[0], xf = c[0] + h[0];
    const mB = 0.4 + 0.012 * Math.min(h[1], h[2]);       // back margin (facet tilt makes corners dip behind the base surface)
    const f = S[0] - xb - mB;
    if (!(f > 2)) throw new Error('hl-mfr: no room behind the bulb');
    const mS = 0.6 + 0.01 * Math.min(h[1], h[2]), mF = 0.6;
    // aperture boundary in (y, z) as a convex polygon: envelope cross-section ∩ depth disc
    const ry = h[1] - mS, rz = h[2] - mS, yc = c[1] - S[1], zc = c[2] - S[2];
    const rDepth = Math.sqrt(Math.max(0, 4 * f * (xf - mF - S[0] + f)));
    let poly = [];
    const NB = 96;
    if (shape === 'cylinder' || shape === 'ellipsoid') for (let i = 0; i < NB; i++) { const a = 2 * Math.PI * i / NB; poly.push([yc + ry * Math.cos(a) * Math.cos(Math.PI / NB), zc + rz * Math.sin(a) * Math.cos(Math.PI / NB)]); }
    else poly = [[yc - ry, zc - rz], [yc + ry, zc - rz], [yc + ry, zc + rz], [yc - ry, zc + rz]];
    for (let i = 0; i < NB; i++) { const a = 2 * Math.PI * (i + 0.5) / NB; poly = clipPoly(poly, Math.cos(a), Math.sin(a), rDepth * Math.cos(Math.PI / NB)); }
    return { S, f, xb, xf, poly, rDepth, env, src };
  }
  const baseX = (g, y, z) => g.S[0] + (y * y + z * z) / (4 * g.f) - g.f;     // base paraboloid, focus S, axis +x
  const lift = (g, y, z) => [baseX(g, y, z), g.S[1] + y, g.S[2] + z];

  // ---------------------------------------------------------------- filament samples (Lambertian skin)
  function filament(src) {
    const a = nrm(src.axis || [1, 0, 0]), rf = src.radius || 0.7, Lf = src.length || 4.5, S = src.pos;
    let e1 = cross(a, [0, 0, 1]); if (len(e1) < 1e-6) e1 = cross(a, [0, 1, 0]); e1 = nrm(e1); const e2 = cross(a, e1);
    const skin = 2 * Math.PI * rf * (Lf + rf), Lum = src.power / (Math.PI * skin);
    const pts = [], na = 10, nc = 12, dA = 2 * Math.PI * rf * Lf / (na * nc);
    for (let i = 0; i < na; i++) {
      const s = -Lf / 2 + (i + 0.5) * Lf / na;
      for (let j = 0; j < nc; j++) { const ph = 2 * Math.PI * (j + 0.5) / nc, n = add(mul(e1, Math.cos(ph)), mul(e2, Math.sin(ph))); pts.push({ p: add(add(S, mul(a, s)), mul(n, rf)), n, dA }); }
    }
    for (const sg of [-1, 1]) for (let j = 0; j < 4; j++) {
      const ph = 2 * Math.PI * (j + 0.5) / 4, o = add(mul(e1, 0.5 * rf * Math.cos(ph)), mul(e2, 0.5 * rf * Math.sin(ph)));
      pts.push({ p: add(add(S, mul(a, sg * Lf / 2)), o), n: mul(a, sg), dA: Math.PI * rf * rf / 4 });
    }
    return { pts, Lum, a, Lf, rf };
  }
  // black top / cap: an absorbing disc where the obscuration cone from the filament tip meets a 4.25 mm bulb radius
  function capOf(src) {
    const ob = src.obscuration; if (!ob || !(ob.angle > 0)) return null;
    const a = nrm(src.axis || [1, 0, 0]), rb = 4.25, x = (src.length || 4.5) / 2 + rb / Math.tan(ob.angle * D2R);
    return { P: add(src.pos, mul(a, x)), n: mul(a, -1), r: rb, a };
  }
  function blockedByCap(cap, F, Q) {
    if (!cap) return false;
    const d = sub(Q, F), den = dot(d, cap.a); if (Math.abs(den) < 1e-12) return false;
    const t = dot(sub(cap.P, F), cap.a) / den; if (!(t > 0 && t < 1)) return false;
    const X = add(F, mul(d, t)), r = sub(X, cap.P);
    return dot(r, r) <= cap.r * cap.r;
  }

  // ---------------------------------------------------------------- facet image model
  // facet: base cell polygon (y,z rel. S), centre point P (world), aim direction u.  Samples on the facet: rays from S0
  // through base points, intersected with the facet paraboloid |Q−S0| = (Q−S0)·u + p.
  function facetSamples(g, cell, ns) {
    const p = cell.poly, c = polyCentroid(p), pts = [];
    for (let i = 0; i < p.length; i++) {
      const A = p[i], B = p[(i + 1) % p.length], ta = Math.abs((A[0] - c[0]) * (B[1] - c[1]) - (B[0] - c[0]) * (A[1] - c[1])) / 2;
      if (!(ta > 1e-9)) continue;
      // ns² sub-triangle centroids of the triangle (c, A, B)
      for (let u = 0; u < ns; u++) for (let v = 0; v < ns - u; v++) {
        for (const up of (u + v < ns - 1 ? [0, 1] : [0])) {
          const a1 = up ? (u + 2 / 3) / ns : (u + 1 / 3) / ns, b1 = up ? (v + 2 / 3) / ns : (v + 1 / 3) / ns;
          pts.push([c[0] + a1 * (A[0] - c[0]) + b1 * (B[0] - c[0]), c[1] + a1 * (A[1] - c[1]) + b1 * (B[1] - c[1]), ta / (ns * ns)]);
        }
      }
    }
    return pts.map(([y, z, w]) => {
      const Qb = lift(g, y, z), nb = nrm([-1, y / (2 * g.f), z / (2 * g.f)]);
      return { Qb, dA: w / Math.abs(nb[0]) };
    });
  }
  function imageOf(g, fil, cap, fac, D, R, ns) {
    const S0 = fac.S0, u = fac.u, P = fac.P, pp = len(sub(P, S0)) - dot(sub(P, S0), u);
    const smp = facetSamples(g, fac.cell, ns), out = [];
    let vb = null;   // two-curvature facet (vg, ax): first-order model, the ray at offset d from P tilts by −v·d across the beam
    if (fac.vg) { let b1 = sub(fac.ax, mul(u, dot(fac.ax, u))); b1 = nrm(b1); vb = { b1, b2: cross(u, b1) }; }
    const cx = g.S[0] + D;
    for (const s of smp) {
      const e = nrm(sub(s.Qb, S0)), den = 1 - dot(e, u); if (!(den > 1e-9)) continue;
      const Q = add(S0, mul(e, pp / den)), n = nrm(add(nrm(sub(S0, Q)), u));
      for (const F of fil.pts) {
        const dv = sub(Q, F.p), d2 = dot(dv, dv), dd = Math.sqrt(d2), ui = mul(dv, 1 / dd);
        const cF = dot(F.n, ui); if (!(cF > 0)) continue;
        const cQ = -dot(ui, n); if (!(cQ > 0)) continue;
        if (blockedByCap(cap, F.p, Q)) continue;
        let r = sub(ui, mul(n, 2 * dot(ui, n)));
        if (vb) { const dq = sub(Q, P); r = nrm(sub(r, add(mul(vb.b1, fac.vg[0] * dot(dq, vb.b1)), mul(vb.b2, fac.vg[1] * dot(dq, vb.b2))))); }
        if (!(r[0] > 1e-6)) continue;
        let hv;
        if (isFinite(D)) { const t = (cx - Q[0]) / r[0]; hv = hvOf(sub(add(Q, mul(r, t)), g.S)); } else hv = hvOf(r);
        out.push(hv[0], hv[1], fil.Lum * cF * F.dA * cQ * s.dA / d2 * R);
      }
    }
    return out;            // flat [h, v, lm, h, v, lm, …]
  }
  // flux-weighted quantile of v (q in 0..1) and h range of an image
  function imgStats(img, topq) {
    const n = img.length / 3, idx = []; let W = 0, hs = 0;
    for (let i = 0; i < n; i++) { idx.push(i); W += img[3 * i + 2]; hs += img[3 * i] * img[3 * i + 2]; }
    idx.sort((a, b) => img[3 * a + 1] - img[3 * b + 1]);
    const q = (x) => { let acc = 0; for (const i of idx) { acc += img[3 * i + 2]; if (acc >= x * W) return img[3 * i + 1]; } return n ? img[3 * idx[n - 1] + 1] : 0; };
    return { W, hMean: W > 0 ? hs / W : 0, top: q(topq || 0.997), vMid: q(0.5), bot: q(0.03) };
  }

  // ---------------------------------------------------------------- far-field grid for the model
  function FF() {
    const h0 = -30, v0 = -15, st = 0.2, nh = 301, nv = 151, a = new Float64Array(nh * nv);
    return { h0, v0, st, nh, nv, a };
  }
  function splat(ff, img, dh, dv, scale) {
    const { h0, v0, st, nh, nv, a } = ff;
    for (let i = 0; i < img.length; i += 3) {
      const x = (img[i] + dh - h0) / st, y = (img[i + 1] + dv - v0) / st, ix = Math.floor(x), iy = Math.floor(y);
      if (ix < 0 || iy < 0 || ix >= nh - 1 || iy >= nv - 1) continue;
      const fx = x - ix, fy = y - iy, w = img[i + 2] * scale;
      a[iy * nh + ix] += w * (1 - fx) * (1 - fy); a[iy * nh + ix + 1] += w * fx * (1 - fy);
      a[(iy + 1) * nh + ix] += w * (1 - fx) * fy; a[(iy + 1) * nh + ix + 1] += w * fx * fy;
    }
  }
  // intensity (cd) at (h, v), box kernel ±k
  function cdAt(ff, h, v, k) {
    const { h0, v0, st, nh, nv, a } = ff;
    const i0 = Math.max(0, Math.round((h - k - h0) / st)), i1 = Math.min(nh - 1, Math.round((h + k - h0) / st));
    const j0 = Math.max(0, Math.round((v - k - v0) / st)), j1 = Math.min(nv - 1, Math.round((v + k - v0) / st));
    let s = 0, om = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { s += a[j * nh + i]; om += st * st * D2R * D2R * Math.cos((v0 + j * st) * D2R); }
    return om > 0 ? s / om : 0;
  }

  // model readings of the spec items, each read at the best of 9 offsets (±reaim), as the judge does
  function modelSpec(ff, spec) {
    const k = spec.kernel || 0.229, ra = (spec.aim && spec.aim.itemReaim) || 0, rows = [];
    const offs = []; for (const ox of [0, -1, 1]) for (const oy of [0, -1, 1]) offs.push([ox * ra, oy * ra]);
    for (const it of (spec.items || [])) {
      if (it.kind !== 'point' && it.kind !== 'zone') continue;
      let pts;
      if (it.kind === 'point') pts = [[it.h, it.v]];
      else { pts = []; let h0 = Infinity, h1 = -Infinity, v0 = Infinity, v1 = -Infinity; for (const [h, v] of it.poly) { h0 = Math.min(h0, h); h1 = Math.max(h1, h); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
        for (let h = h0; h <= h1 + 1e-9; h += Math.max(0.25, (h1 - h0) / 40)) for (let v = v0; v <= v1 + 1e-9; v += Math.max(0.05, (v1 - v0) / 4)) pts.push([h, v]); }
      let best = null;
      for (const [ox, oy] of offs) {
        let lo = Infinity, hi = 0; for (const [h, v] of pts) { const c = cdAt(ff, h + ox, v + oy, k); lo = Math.min(lo, c); hi = Math.max(hi, c); }
        const mMin = it.min > 0 ? Math.log(lo / it.min) : Infinity, mMax = it.max > 0 ? Math.log(it.max / Math.max(1e-9, hi)) : Infinity, m = Math.min(mMin, mMax);
        if (!best || m > best.m) best = { m, lo, hi };
      }
      rows.push({ name: it.name, ok: best.m >= 0, m: best.m, value: it.min > 0 && (!(it.max > 0) || Math.log(best.lo / it.min) < Math.log(it.max / best.hi)) ? best.lo : best.hi });
    }
    return rows;
  }

  // model estimate of the judge's cut-off position on a vertical scan at h: profile from the facet images (|Δh| ≤ kh),
  // binned at 0.025°, smoothed, steepest log drop over dv = 0.1° whose bright side is ≥ 2 % of the scan max and with
  // nothing 0.5° above it brighter than 25 % of its bright side (the judge's CUT rules, without the noise guards)
  function edgeAt(imgs, h, v0, v1, kh) {
    const st = 0.025, n = Math.round((v1 - v0) / st) + 1, E = new Float64Array(n);
    for (const img of imgs) for (let i = 0; i < img.length; i += 3) {
      if (Math.abs(img[i] - h) > kh) continue; const j = Math.round((img[i + 1] - v0) / st); if (j >= 0 && j < n) E[j] += img[i + 2];
    }
    const sm = new Float64Array(n), R = 3;   // ±0.075° box ≈ the judge's detector + smoothing
    for (let j = 0; j < n; j++) { let a = 0; for (let k = Math.max(0, j - R); k <= Math.min(n - 1, j + R); k++) a += E[k]; sm[j] = a; }
    let top = 0; for (const x of sm) top = Math.max(top, x);
    const d = 4, gap = Math.round(0.6 / st); let best = null;
    const sup = new Float64Array(n + 1); for (let j = n - 1; j >= 0; j--) sup[j] = Math.max(sup[j + 1], sm[j]);
    for (let j = 0; j + d < n; j++) {
      if (!(sm[j] >= 0.02 * top) || !(sm[j] > 0)) continue;
      const b = Math.max(sm[j + d], 1e-6 * top), gg = Math.log10(sm[j] / b);
      if (sup[Math.min(n, j + gap)] > 0.25 * sm[j]) continue;
      if (!best || gg > best.g) best = { g: gg, v: v0 + (j + d / 2) * st };
    }
    return best;
  }

  // ---------------------------------------------------------------- the solver
  RF.Solvers.register({
    id: 'hl-mfr', name: 'Halogen MFR low beam (edge-anchored facets)', version: '0.1', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'cut', label: 'Cut-off height (deg, design)', type: 'number', min: -1.5, max: 0.5, step: 0.05, default: 0.15 },
      { key: 'calib', label: 'Traced calibration rounds', type: 'range', min: 0, max: 6, step: 1, default: 3 },
      { key: 'calibRays', label: 'Rays per calibration trace', type: 'number', min: 200000, max: 2000000, step: 100000, default: 1000000 },
    ],
    solve(input, settings, tools) {
      const notes = [];
      const g = geometry(input), R = input.limits.reflectivity, budget = input.limits.maxFacets;
      const spec = input.spec || {}, D = spec.measure && isFinite(spec.measure.distance) ? spec.measure.distance : Infinity;
      const fil = filament(input.source), cap = capOf(input.source);
      const cut = settings.cut !== undefined ? +settings.cut : 0.15;
      const TOPQ = settings.topq > 0 ? +settings.topq : 0.995;
      const TG = { hot: 45000, hotH: 1.5, hotW: 2.0, mid: 14000, midW: 7, wide: 3500, flat: 0.7, fall: 1.0, fallWide: 2.5, over: 0.3, capF: 0.8, slackK: 0.25, slack0: 1.0, slackMax: 0.6, slackMin: 0.15, edgeN: 3, bandM: 0.6, bandS: 0.03, shieldF: 1.3 };
      for (const k of Object.keys(TG)) if (settings['tg_' + k] !== undefined) TG[k] = +settings['tg_' + k];

      // ---- cells: a polar grid (nSec sectors × nRing rings, rings of equal flux), trapezoids that tile exactly, clipped to
      //      the aperture.  One azimuth per cell keeps each cell's filament streak from smearing across rotations.
      const nGlow = 5, nMain = Math.max(8, budget - nGlow);
      const Aap = Math.abs(polyArea(g.poly));
      let rOut = 0; for (const q of g.poly) rOut = Math.max(rOut, Math.hypot(q[0], q[1]));
      const rIn = cap ? cap.r + 0.6 : Math.max(1.5, 0.12 * g.f);
      // flux per unit aperture area at radius r (axial Lambertian cylinder seen from the focus of the base paraboloid)
      const wf = (r) => { const x = r * r / (4 * g.f) - g.f, rho = Math.hypot(x, r), n = nrm([-1, r / (2 * g.f), 0]);
        const Ap = 2 * fil.rf * fil.Lf * (r / rho) + Math.PI * fil.rf * fil.rf * Math.abs(x / rho);
        return Ap * Math.abs(n[0] * x / rho + n[1] * r / rho) / (Math.abs(n[0]) * rho * rho); };
      // arc share of the circle of radius r inside the aperture polygon
      const arcIn = (r) => { let k = 0; const M = 180; for (let i = 0; i < M; i++) { const a = 2 * Math.PI * (i + 0.5) / M; if (inConvex(g.poly, r * Math.cos(a), r * Math.sin(a))) k++; } return k / M; };
      const NRS = 400, cum = [0];
      for (let i = 0; i < NRS; i++) { const r = rIn + (i + 0.5) * (rOut - rIn) / NRS; cum.push(cum[i] + wf(r) * 2 * Math.PI * r * arcIn(r) * (rOut - rIn) / NRS); }
      const makeCells = (nRing, nSec) => {
        const rb = [rIn];
        for (let k = 1; k < nRing; k++) { const tgt = cum[NRS] * k / nRing; let i = 0; while (i < NRS && cum[i + 1] < tgt) i++; rb.push(rIn + (i + (tgt - cum[i]) / Math.max(1e-12, cum[i + 1] - cum[i])) * (rOut - rIn) / NRS); }
        rb.push(rOut / Math.cos(Math.PI / nSec) + 1);
        const out = [];
        for (let k = 0; k < nRing; k++) for (let j = 0; j < nSec; j++) {
          const a0 = 2 * Math.PI * (j - 0.5) / nSec, a1 = 2 * Math.PI * (j + 0.5) / nSec, r0 = rb[k], r1 = rb[k + 1];
          let p = [[r0 * Math.cos(a0), r0 * Math.sin(a0)], [r1 * Math.cos(a0), r1 * Math.sin(a0)], [r1 * Math.cos(a1), r1 * Math.sin(a1)], [r0 * Math.cos(a1), r0 * Math.sin(a1)]];
          for (let q = 0; q < g.poly.length && p.length >= 3; q++) {
            const A = g.poly[q], B = g.poly[(q + 1) % g.poly.length], ey = B[0] - A[0], ez = B[1] - A[1];
            p = clipPoly(p, ez, -ey, ez * A[0] - ey * A[1]);
          }
          if (p.length < 3) continue;
          const ar = Math.abs(polyArea(p)), full = 0.5 * (r1 * r1 - r0 * r0) * Math.sin(2 * Math.PI / nSec);
          if (ar < 0.08 * Math.min(full, (r1 - r0) * (r1 - r0) * 4)) continue;
          out.push({ poly: p, area: ar, cen: polyCentroid(p), ring: k, sec: j, phi: 2 * Math.PI * j / nSec });
        }
        return out;
      };
      let nRing = Math.max(2, Math.round(Math.sqrt(nMain / 6))), nSec = Math.floor(nMain / nRing), cells = makeCells(nRing, nSec);
      while (cells.length < nMain - nRing && nSec < 80) { const c2 = makeCells(nRing, nSec + 1); if (c2.length > nMain) break; nSec++; cells = c2; }
      while (cells.length > nMain && nSec > 4) { nSec--; cells = makeCells(nRing, nSec); }
      notes.push(`f ${g.f.toFixed(1)} mm, aperture ${Aap.toFixed(0)} mm², r ${rIn.toFixed(1)}–${rOut.toFixed(1)}, ${nRing} rings × ${nSec} sectors → ${cells.length} cells`);

      // ---- facets at a nominal aim; images; focus at the filament's rear end, centre or front, whichever keeps the image's
      //      light closest to its top (one end as focus lines every streak up at the same start angle)
      const NS = 3;
      const mkFacet = (cell, h, v, id, s0) => {
        const P = lift(g, cell.cen[0], cell.cen[1]);
        return { id, cell, P, S0: add(g.S, mul(fil.a, s0 || 0)), s0: s0 || 0, u: dirOf(h, v), h, v };
      };
      let facs = cells.map((c, i) => {
        let best = null;
        for (const s0 of [-fil.Lf / 2, 0, fil.Lf / 2]) {
          const fa = mkFacet(c, 0, cut, 'm' + i, s0); fa.img = imageOf(g, fil, cap, fa, D, R, NS); fa.st = imgStats(fa.img, TOPQ);
          const sc = fa.st.top - fa.st.vMid;
          if (!best || sc < best.sc - 1e-9) best = { fa, sc };
        }
        return best.fa;
      });

      // ---- main-facet design (re-run by the calibration with a stricter cap / dimmer edge when a max row below the cut fails)
      let Wtot = 0;
      const facs0 = facs;
      const designMain = (PRM) => {
        // ---- 2D greedy placement: each facet's image (top anchored on the cut-off) slides in h; the target has its maximum
        //      right under the cut-off (reach), a wide band to ±20° and a soft foreground.  Compact facets first.
        const scanHs = []; for (const it of (spec.items || [])) { if (it.kind === 'gradient') scanHs.push(it.h); if (it.kind === 'linearity') scanHs.push(...it.hs); }
        const eL = scanHs.length ? Math.min(...scanHs) - TG.bandM : 0, eR = scanHs.length ? Math.max(...scanHs) + TG.bandM : 0;
        const bandShare = (fa) => { if (!scanHs.length || !fa.placed) return 0; let a = 0, W = 0; for (let i = 0; i < fa.img.length; i += 3) { W += fa.img[i + 2]; if (fa.img[i] >= eL - 0.1 && fa.img[i] <= eR + 0.1) a += fa.img[i + 2]; } return W > 0 ? a / W : 0; };
        const dropOf = (fa) => { let d = 0; if (!fa.placed || !PRM.drops.length) return 0; for (const z of PRM.drops) { let a = 0, W = 0; for (let i = 0; i < fa.img.length; i += 3) { W += fa.img[i + 2]; if (fa.img[i] >= z.h0 && fa.img[i] <= z.h1 && fa.img[i + 1] > cut - 0.6) a += fa.img[i + 2]; } if (W > 0 && a / W > 0.02) d = Math.max(d, z.d); } return d; };
      const slack = (fa) => dropOf(fa) + (fa.edge ? 0 : Math.max(bandShare(fa) > TG.bandS ? TG.slackMin : 0, Math.min(TG.slackMax, TG.slackK * Math.max(0, fa.st.top - fa.st.vMid - TG.slack0))));
        const anchor = (fa) => { fa.v += cut - slack(fa) - fa.st.top; fa.u = dirOf(fa.h, fa.v); fa.img = imageOf(g, fil, cap, fa, D, R, NS); fa.st = imgStats(fa.img, TOPQ); };
        const facs = facs0.map((f) => Object.assign({}, f));
        for (const fa of facs) { fa.st = imgStats(fa.img, TOPQ); anchor(fa); anchor(fa); }
        const HB = 0.5, H0 = -26, NHB = 105, VB = 0.25, V0 = -10, NVB = 49;
        Wtot = facs.reduce((a, f) => a + f.st.W, 0);
        const gauss = (x, m, s) => Math.exp(-0.5 * ((x - m) / s) ** 2);
        const T = new Float64Array(NHB * NVB); let Ts = 0;
        for (let j = 0; j < NVB; j++) for (let b = 0; b < NHB; b++) {
          const h = H0 + b * HB, v = V0 + j * VB, dv = cut - v; if (dv < 0) continue;
          const A = TG.hot * gauss(h, TG.hotH, TG.hotW) + TG.mid * gauss(h, 0.5, TG.midW) + (Math.abs(h) <= 22 ? TG.wide : 0);
          const fall = Math.abs(h) > 10 ? TG.fallWide : TG.fall;
          const B = dv <= TG.flat ? 1 : Math.exp(-(dv - TG.flat) / fall);
          const om = HB * VB * D2R * D2R * Math.cos(v * D2R);
          T[j * NHB + b] = A * B * om; Ts += T[j * NHB + b];
        }
        for (let i = 0; i < T.length; i++) T[i] *= Wtot / Ts;
        const hist2 = (img, dh) => { const m = new Map(); for (let i = 0; i < img.length; i += 3) { const b = Math.round((img[i] + dh - H0) / HB), j = Math.round((img[i + 1] - V0) / VB); if (j < 0 || j >= NVB) continue; const key = j * 4096 + (b + 2048); m.set(key, (m.get(key) || 0) + img[i + 2]); } return [...m.entries()].sort((x, y) => x[0] - y[0]); };
        const compact = (fa) => fa.st.W / Math.max(0.3, fa.st.top - fa.st.bot);
        const order = facs.map((f, i) => i).sort((a, b) => compact(facs[b]) - compact(facs[a]) || a - b);
        // max points below the cut-off (FMVSS: 0.86D 3.5L ≤ 12,000, 4D 4R ≤ 12,500) become hard caps in the fill
        const capB = new Float64Array(NHB * NVB).fill(Infinity), acc = new Float64Array(NHB * NVB);
        for (const it of (spec.items || [])) if (it.kind === 'point' && it.max > 0 && it.v < cut - 0.2) {
          for (let j = 0; j < NVB; j++) for (let b = 0; b < NHB; b++) {
            const ra = (spec.aim && spec.aim.itemReaim) || 0, ch = it.h - Math.sign(it.h || 1) * ra, cv = it.v - ra, h = H0 + b * HB, v = V0 + j * VB; if (Math.abs(h - ch) > 0.5 || Math.abs(v - cv) > 0.3) continue;
            capB[j * NHB + b] = Math.min(capB[j * NHB + b], PRM.capF * it.max * HB * VB * D2R * D2R * Math.cos(v * D2R));
          }
        }
        const def = T.slice();
        // ---- the cut-off band: the sharpest long horizontal streaks tile the scan positions of the gradient / linearity
        //      items (FMVSS: 1.5L–3.5L) with their tops exactly on the cut (no slack), so every scan sees the same edge
        const hq = (img, q) => { const a = []; let W = 0; for (let i = 0; i < img.length; i += 3) { a.push([img[i], img[i + 2]]); W += img[i + 2]; } a.sort((x, y) => x[0] - y[0]); let c = 0; for (const [h, w] of a) { c += w; if (c >= q * W) return h; } return a.length ? a[a.length - 1][0] : 0; };
        if (scanHs.length && TG.edgeN > 0) {
          const cand = facs.map((fa, i) => ({ i, sh: fa.st.top - fa.st.vMid, hw: hq(fa.img, 0.95) - hq(fa.img, 0.05) }))
            .filter((c) => c.sh <= 1.1 && c.hw >= 1.2)
            .map((c) => Object.assign(c, { sc: facs[c.i].st.W * Math.min(c.hw, 4) / c.hw / Math.max(0.3, c.sh) }))
            .sort((a, b) => b.sc - a.sc || a.i - b.i).slice(0, TG.edgeN | 0)
            .sort((a, b) => b.hw - a.hw || a.i - b.i);
          cand.forEach((c, n) => {
            const fa = facs[c.i]; fa.edge = true; fa.hT = eL + (n + 0.5) * (eR - eL) / cand.length;
            if (PRM.edgeScale < 0.999) {   // a dimmer edge: shrink the facet about its centroid (calibration, for bright lamps)
              const z = Math.sqrt(PRM.edgeScale), cc = polyCentroid(fa.cell.poly), poly = fa.cell.poly.map((q) => [cc[0] + z * (q[0] - cc[0]), cc[1] + z * (q[1] - cc[1])]);
              fa.cell = Object.assign({}, fa.cell, { poly, area: Math.abs(polyArea(poly)) }); fa.img = imageOf(g, fil, cap, fa, D, R, NS); fa.st = imgStats(fa.img, TOPQ);
            }
            anchor(fa);
            for (const [key, x] of hist2(fa.img, fa.hT - fa.st.hMean)) { const j = Math.floor(key / 4096), bb = (key % 4096) - 2048; if (bb >= 0 && bb < NHB) { def[j * NHB + bb] -= x; acc[j * NHB + bb] += x; } }
          });
        }
        for (const k of order) {
          if (facs[k].edge) continue;
          const fa = facs[k], base = hist2(fa.img, -fa.st.hMean);
          let best = 0, bestG = -Infinity;
          for (let hc = -21; hc <= 21 + 1e-9; hc += 0.5) {
            const sh = Math.round(hc / HB); let gain = 0;
            for (const [key, x] of base) {
              const j = Math.floor(key / 4096), bb = (key % 4096) - 2048 + sh; if (bb < 0 || bb >= NHB) { gain -= x; continue; }
              const q = j * NHB + bb, d = def[q]; gain += d > 0 ? Math.min(x, d) - TG.over * Math.max(0, x - d) : -TG.over * x;
              if (capB[q] < Infinity) gain -= 4 * (Math.max(0, acc[q] + x - capB[q]) - Math.max(0, acc[q] - capB[q]));
            }
            if (gain > bestG + 1e-12) { bestG = gain; best = hc; }
          }
          fa.hT = best; const sh = Math.round(best / HB);
          for (const [key, x] of base) { const j = Math.floor(key / 4096), bb = (key % 4096) - 2048 + sh; if (bb >= 0 && bb < NHB) { def[j * NHB + bb] -= x; acc[j * NHB + bb] += x; } }
        }
        // ---- aim: horizontal so the image's mean lands on hT; vertical so its top lands on the cut-off.  Refinements
        for (const fa of facs) { fa.h = fa.hT; fa.placed = true; }
        for (let pass = 0; pass < 3; pass++) for (const fa of facs) {
          fa.u = dirOf(fa.h, fa.v); fa.img = imageOf(g, fil, cap, fa, D, R, NS); fa.st = imgStats(fa.img, TOPQ);
          fa.h += fa.hT - fa.st.hMean; fa.v += cut - slack(fa) - fa.st.top;
        }
        for (const fa of facs) { fa.u = dirOf(fa.h, fa.v); fa.img = imageOf(g, fil, cap, fa, D, R, NS); fa.st = imgStats(fa.img, TOPQ); }
        // level the cut-off band: move each edge facet so the model's edge positions at the linearity scans agree
        const linHs = []; for (const it of (spec.items || [])) if (it.kind === 'linearity') linHs.push(...it.hs);
        const edgeF = facs.filter((f) => f.edge);
        if (linHs.length > 1 && edgeF.length) {
          const spreadNow = () => { const imgs = facs.map((f) => f.img), ev = linHs.map((h) => { const e = edgeAt(imgs, h, -2.5, 1.5, 0.25); return e ? e.v : NaN; }); return { ev, sp: ev.some((x) => !isFinite(x)) ? Infinity : Math.max(...ev) - Math.min(...ev) }; };
          const save = () => edgeF.map((f) => ({ v: f.v, img: f.img, st: f.st, u: f.u }));
          const v0 = edgeF.map((f) => f.v);
          let cur = spreadNow(), best = { sp: cur.sp, st: save() };
          for (let it = 0; it < 5 && cur.sp >= 0.06 && isFinite(cur.sp); it++) {
            const sorted = cur.ev.slice().sort((a, b) => a - b), tgt = sorted[Math.floor(sorted.length / 2)];
            edgeF.forEach((f, n) => {
              let k = 0; for (let q = 1; q < linHs.length; q++) if (Math.abs(linHs[q] - f.hT) < Math.abs(linHs[k] - f.hT)) k = q;
              const nv = Math.max(v0[n] - 0.25, Math.min(v0[n] + 0.25, f.v + 0.6 * (tgt - cur.ev[k])));
              if (Math.abs(nv - f.v) > 0.01) { f.v = nv; f.u = dirOf(f.h, f.v); f.img = imageOf(g, fil, cap, f, D, R, NS); f.st = imgStats(f.img, TOPQ); }
            });
            cur = spreadNow(); if (cur.sp < best.sp) best = { sp: cur.sp, st: save() };
          }
          edgeF.forEach((f, n) => Object.assign(f, best.st[n]));
        }
        return facs;
      };
      const PRM = { capF: TG.capF, edgeScale: 1, drops: [] };
      facs = designMain(PRM);

      // ---- glow facets (above the cut-off) for the FMVSS upper rows: small patches lying 0.4 mm in front of outer-ring side
      //      cells (short horizontal streaks, ~1.5° tall), each sized by the model to read its target intensity
      const glowAims = [{ h: -8, v: 4.1, cd: 380, phi: 180, w: 3, ht: 2 }, { h: 8, v: 4.1, cd: 380, phi: 0, w: 3, ht: 2 }, { h: -4, v: 2.3, cd: 450, phi: 165, w: 2.5, ht: 1.6 }, { h: 2.0, v: 0.8, cd: 1300, phi: 15, w: 5, ht: 1.0 }, { h: 2.0, v: 1.6, cd: 550, phi: 345, w: 5, ht: 1.0 }];
      const outer = cells.filter((c) => c.ring === nRing - 1);
      const designGlows = (facs) => {
      const ffMain = FF(); for (const fa of facs) splat(ffMain, fa.img, 0, 0, 1);
      const glows = [];
      glowAims.slice(0, nGlow).forEach((ga, j) => {
        const pc = (c) => { let d = Math.abs(((c.phi * R2D - ga.phi) % 360 + 540) % 360 - 180); return d; };
        const host = (outer.length ? outer : cells).slice().sort((a, b) => pc(a) - pc(b) || b.area - a.area)[0];
        const mk = (sz) => {
          // a patch of linear size sz × the host, centred on the host's centroid
          const cc = host.cen, poly = host.poly.map((q) => [cc[0] + sz * (q[0] - cc[0]), cc[1] + sz * (q[1] - cc[1])]);
          const fa = mkFacet({ poly, area: Math.abs(polyArea(poly)), cen: cc, ring: -1 }, ga.h, ga.v, 'g' + j, 0); fa.glow = ga; fa.offset = 0.4;
          return fa;
        };
        let sz = 0.4, fa = mk(sz), vg = null;
        // spread to the target width / height with a diverging two-curvature facet (ax = horizontal across the beam)
        const spreadFor = (f) => {
          f.vg = null; const img = imageOf(g, fil, cap, f, D, R, NS), st = imgStats(img, 0.98);
          let h0 = Infinity, h1 = -Infinity; for (let i = 0; i < img.length; i += 3) { h0 = Math.min(h0, img[i]); h1 = Math.max(h1, img[i]); }
          const u = f.u, ax = [0, 1, 0], b1 = nrm(sub(ax, mul(u, dot(ax, u)))), b2 = cross(u, b1);
          let e1 = 0, e2 = 0; for (const q of f.cell.poly) { const d = sub(lift(g, q[0], q[1]), lift(g, f.cell.cen[0], f.cell.cen[1])); e1 = Math.max(e1, Math.abs(dot(d, b1))); e2 = Math.max(e2, Math.abs(dot(d, b2))); }
          const nw = h1 - h0, nh = st.top - st.bot, xw = Math.max(0, ga.w - nw) * D2R, xh = Math.max(0, ga.ht - nh) * D2R;
          return (xw > 0 || xh > 0) && e1 > 0.1 && e2 > 0.1 ? [-xw / (2 * e1), -xh / (2 * e2)] : null;
        };
        for (let it = 0; it < 4; it++) {
          const h = fa.h, v = fa.v; fa = mk(sz); fa.h = h; fa.v = v; fa.u = dirOf(h, v);
          vg = spreadFor(fa); if (vg) { fa.vg = vg; fa.ax = [0, 1, 0]; }
          fa.img = imageOf(g, fil, cap, fa, D, R, NS); fa.st = imgStats(fa.img, TOPQ);
          fa.h += ga.h - fa.st.hMean; fa.v += ga.v - fa.st.vMid; fa.u = dirOf(fa.h, fa.v);
          fa.img = imageOf(g, fil, cap, fa, D, R, NS); fa.st = imgStats(fa.img, TOPQ);
          const ff = FF(); splat(ff, fa.img, 0, 0, 1);
          const cd = cdAt(ff, ga.h, ga.v, 0.229), need = Math.max(0, ga.cd - cdAt(ffMain, ga.h, ga.v, 0.229));
          sz = Math.max(0.08, Math.min(0.9, sz * Math.sqrt(Math.max(need, 0.25 * ga.cd) / Math.max(1, cd))));
        }
        const h = fa.h, v = fa.v;
        const remake = (z) => { const f2 = mk(z); f2.h = h; f2.v = v; f2.u = dirOf(h, v); const vv = spreadFor(f2); if (vv) { f2.vg = vv; f2.ax = [0, 1, 0]; } f2.img = imageOf(g, fil, cap, f2, D, R, NS); f2.st = imgStats(f2.img, TOPQ); return f2; };
        fa = remake(sz);
        glows.push({ fa, sz, remake });
      });
      return glows;
      };
      let glows = designGlows(facs);

      // ---- build surfaces
      const opt = { interaction: 'reflect', reflectivity: R };
      const build = (fa) => {
        const P = fa.offset ? add(fa.P, mul(nrm(sub(g.S, fa.P)), fa.offset)) : fa.P;
        const sh = fa.offset ? sub(P, fa.P) : [0, 0, 0];
        const pts3 = fa.cell.poly.map((q) => add(lift(g, q[0], q[1]), sh));
        const sf = { type: 'facet', id: fa.id, P, S0: fa.S0, Z: add(P, mul(fa.u, 1e5)), di: 1e308, flat: false, clip: { kind: 'poly', pts3 }, optics: Object.assign({}, opt) };
        if (fa.vg) { sf.vg = fa.vg.slice(); sf.ax = fa.ax.slice(); }
        return sf;
      };
      const vscene = { envelope: input.envelope, source: input.source, emitters: [], modeA: { budget }, target: { res: 10 } };
      const assemble = () => {
        let surfaces = facs.concat(glows.map((gl) => gl.fa)).map(build);
        // envelope / clearance check (the host's own verify): shrink offending facets toward their centre
        for (let it = 0; it < 8; it++) {
          let facts; try { facts = RF.Solvers.verify(vscene, { surfaces }); } catch (e) { notes.push('verify failed: ' + e.message); break; }
          const bad = new Set(facts.violations.envelope.concat(facts.violations.keepOut));
          if (!bad.size) break;
          if (it === 7) { notes.push('dropping still-violating facets: ' + [...bad].join(',')); surfaces = surfaces.filter((x) => !bad.has(x.id)); break; }
          surfaces = surfaces.map((x) => {
            if (!bad.has(x.id)) return x;
            const c = x.clip.pts3.reduce((a, q) => add(a, q), [0, 0, 0]).map((v) => v / x.clip.pts3.length);
            return Object.assign({}, x, { clip: { kind: 'poly', pts3: x.clip.pts3.map((q) => add(c, mul(sub(q, c), 0.9))) } });
          });
        }
        return surfaces;
      };
      // a shield: an absorbing disc just in front of the bulb's black top, a little wider, so the direct light the black top
      // lets past at 20–30° off axis (the 10U–90U glare zone corners) is stopped.  Free (not a reflector); costs the beam
      // only the reflected rays that pass within its radius (the innermost few mm of the reflector).
      const shield = cap && TG.shieldF > 1 ? [{ type: 'plane', id: 'shield', P: add(cap.P, mul(cap.a, 0.05)), n: cap.n, clip: { kind: 'disc', r: cap.r * TG.shieldF }, optics: { interaction: 'absorb' } }] : [];
      const assemble0 = assemble;
      const assembleS = () => assemble0().concat(shield);
      let surfaces = assembleS();

      // ---- traced calibration of the glow facets (the judge's own verdict; the bulb's black top added to every trace)
      const capSurf = cap ? [{ type: 'plane', id: '__blacktop', P: cap.P, n: cap.n, clip: { kind: 'disc', r: cap.r }, optics: { interaction: 'absorb' } }] : [];
      const rounds = settings.calib >= 0 ? settings.calib | 0 : 3;
      if (rounds > 0 && tools && typeof tools.trace === 'function' && input.spec) {
        const rays = settings.calibRays > 0 ? +settings.calibRays : 1e6;
        const rank = (t) => [t.spec.n.fail, t.spec.n.unsure, -t.spec.worst];
        const better = (a, b) => { for (let i = 0; i < 3; i++) { if (a[i] < b[i] - 1e-12) return true; if (a[i] > b[i] + 1e-12) return false; } return false; };
        let best = null;
        for (let r = 0; r <= rounds; r++) {
          let t; try { t = tools.trace(surfaces.concat(capSurf), { rays, spec: true, seed: 7 + r }); } catch (e) { notes.push('trace failed: ' + e.message); break; }
          const rk = rank(t);
          notes.push(`calib ${r}: ${t.spec.n.pass}/${t.spec.n.fail}/${t.spec.n.unsure}` + (t.spec.n.fail + t.spec.n.unsure ? ' ' + t.spec.rows.filter((x) => x.verdict !== 'pass').map((x) => x.name + ' ' + Math.round(x.value)).join(', ') : '') + ' | glow sz ' + glows.map((gl) => gl.sz.toFixed(2)).join(','));
          if (!best || better(rk, best.rk)) best = { rk, surfaces, facs, glows: glows.map((gl) => Object.assign({}, gl)) };
          if (r === rounds) break;
          // adjust: every min / max row above the cut-off that is not a sure pass with margin moves its nearest glow facet
          const fac = glows.map(() => 1), mainAbove = [], req = glows.map(() => ({}));
          for (const row of t.spec.rows) {
            if (row.kind !== 'point' && row.kind !== 'zone') continue;
            if (!row.at || !(row.at[1] > cut + 0.3) || !(row.value >= 0)) continue;
            const want = row.isMin ? 1.8 * row.bound : 0.65 * row.bound;
            if (row.isMin ? row.value >= want : row.value <= want) continue;
            let jb = -1, db = Infinity;
            glows.forEach((gl, j) => { const d = Math.hypot(gl.fa.glow.h - row.at[0], 1.5 * (gl.fa.glow.v - row.at[1])); if (d < db) { db = d; jb = j; } });
            if (jb < 0 || db > 6) continue;
            if (!row.isMin) {   // shrink a glow only if it makes a real part of that reading (else the excess is the main beam's)
              const ffg = FF(); splat(ffg, glows[jb].fa.img, 0, 0, 1);
              if (cdAt(ffg, row.at[0], row.at[1], spec.kernel || 0.229) < 0.3 * row.value) { if (row.verdict !== 'pass') mainAbove.push(row); continue; }
            }
            const q = Math.max(0.4, Math.min(3, want / Math.max(1, row.value)));
            if (!row.isMin && row.verdict !== 'pass' && glows[jb].sz <= 0.07) mainAbove.push(row);
            if (row.isMin) req[jb].min = true; else req[jb].max = true;
            fac[jb] = row.isMin ? Math.max(fac[jb], q) : Math.min(fac[jb], q);
          }
          // a max row BELOW the cut-off (main beam: 0.86D 3.5L, 4D 4R) not passing: redesign the main facets with a stricter
          // cap and a dimmer cut-off band, then fresh glows
          let worstQ = 1;
          for (const row of t.spec.rows) if (row.kind === 'point' && !row.isMin && row.verdict !== 'pass' && row.at && row.at[1] < cut - 0.2) worstQ = Math.max(worstQ, row.value / row.bound);
          if (mainAbove.length && worstQ <= 1) {   // the main beam's own tail breaks a max above the cut: drop the facets lighting that zone
            for (const row of mainAbove) {
              const it = (spec.items || []).find((x) => x.name === row.name && x.poly); let h0 = row.at[0] - 1, h1 = row.at[0] + 1;
              if (it) { h0 = Math.min(...it.poly.map((q) => q[0])); h1 = Math.max(...it.poly.map((q) => q[0])); }
              const z = PRM.drops.find((x) => x.h0 === h0 - 0.5 && x.h1 === h1 + 0.5);
              if (z) z.d = Math.min(0.5, z.d + 0.1); else PRM.drops.push({ h0: h0 - 0.5, h1: h1 + 0.5, d: 0.1 });
            }
            facs = designMain(PRM); glows = designGlows(facs); surfaces = assembleS();
            notes.push(`calib ${r}: main tail above the cut, drop ` + PRM.drops.map((z) => `${z.h0}..${z.h1}:${z.d.toFixed(1)}`).join(' '));
            continue;
          }
          if (worstQ > 1) {
            PRM.capF *= 0.75; PRM.edgeScale = Math.max(0.25, PRM.edgeScale * Math.min(0.9, 0.85 / worstQ));
            facs = designMain(PRM); glows = designGlows(facs); surfaces = assembleS();
            notes.push(`calib ${r}: main redesign, cap ×${PRM.capF.toFixed(2)}, edge area ×${PRM.edgeScale.toFixed(2)}`);
            continue;
          }
          let widened = false;
          glows.forEach((gl, j) => { if (req[j].min && req[j].max) { gl.fa.glow.w *= 1.3; gl.fa.glow.ht *= 1.15; fac[j] = 1.2; widened = true; } });
          if (!widened && fac.every((x) => Math.abs(x - 1) < 0.02)) break;
          glows.forEach((gl, j) => { if (Math.abs(fac[j] - 1) >= 0.02 || (req[j].min && req[j].max)) { gl.sz = Math.max(0.06, Math.min(0.95, gl.sz * Math.sqrt(fac[j]))); gl.fa = gl.remake(gl.sz); } });
          surfaces = assembleS();
        }
        if (best) { surfaces = best.surfaces; facs = best.facs; glows = best.glows; }
      }
      const all = facs.concat(glows.map((gl) => gl.fa));

      // model prediction of the spec rows (box kernel, the judge's ¼° re-aim)
      const ffm = FF(); for (const fa of all) splat(ffm, fa.img, 0, 0, 1);
      const pred = modelSpec(ffm, spec);
      const pfail = pred.filter((r) => !r.ok);
      const scanHs2 = []; for (const it of (spec.items || [])) if (it.kind === 'linearity') scanHs2.push(...it.hs);
      const edges = scanHs2.map((h) => { const e = edgeAt(all.map((fa) => fa.img), h, -2, 1.2, 0.25); return e ? e.v : NaN; });
      notes.push('model edges at ' + scanHs2.join(',') + ': ' + edges.map((v) => v.toFixed(2)).join(', '));
      notes.push(`model: ${Wtot.toFixed(0)} lm on main facets; predicted fails ${pfail.length}${pfail.length ? ': ' + pfail.map((r) => r.name + ' ' + Math.round(r.value)).join(', ') : ''}`);
      const out = { surfaces, notes };
      if (settings.debug) out.debugFacets = all.map((fa) => ({ id: fa.id, ring: fa.cell.ring, s0: fa.s0, y: fa.cell.cen[0], z: fa.cell.cen[1], h: fa.h, v: fa.v, hT: fa.hT, W: fa.st.W, top: fa.st.top, bot: fa.st.bot, mid: fa.st.vMid }));
      if (settings.debug) out.debugModel = (h, v, k) => cdAt(ffm, h, v, k === undefined ? 0.229 : k);
      return out;
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
