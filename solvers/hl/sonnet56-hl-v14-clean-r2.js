/* Flux headlamp bench: sonnet56-hl-v14-clean-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-sonnet56-hl-v14-clean-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — faceted US (FMVSS 108 LB2V) low beam for a single axial filament.
 *
 * 1. Lay out facets (input.limits.maxFacets) on a paraboloid about the filament, clamped to the housing.
 * 2. For each facet and each horizontal / vertical spread, compute its far-field image (cd per cell) from samples of
 *    the filament surface, each sample shifted by a bulb tolerance.
 * 3. Set aside a few facets for the sign light above the horizon (and, in some candidates, for the cut-off edge), then
 *    place every other facet's image (aim + spread) by coordinate descent on a target / cap map built from the spec
 *    rows and the road geometry.
 * 4. Drop facets whose light runs into a neighbour and goes up.
 * 5. Do this for several variants, trace each with the judge's own spec evaluation, repair the best ones where the
 *    trace shows a weak row, and keep the one with the best estimated score.
 *
 * Deterministic: fixed candidate list and counts, no clock, no randomness outside the seeded tracer.
 */
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  // ---------------------------------------------------------------- far-field grid
  const H0 = -45, DH = 0.75, NH = 121, V0 = -10, DV = 0.1, NV = 231, NC = NH * NV;
  const hOf = (i) => H0 + i * DH, vOf = (j) => V0 + j * DV;
  const iOf = (h) => Math.round((h - H0) / DH), jOf = (v) => Math.round((v - V0) / DV);

  // ---------------------------------------------------------------- small vector helpers
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const norm = (a) => mul(a, 1 / len(a));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  // ---------------------------------------------------------------- the bulb
  // Surface samples of the filament cylinder, each shifted by one of a small set of bulb tolerances so that the design
  // does not depend on a perfectly placed coil.
  function filamentSamples(src, tol) {
    const r = src.radius, L = src.length, S = src.pos;
    const area = 2 * Math.PI * r * L + 2 * Math.PI * r * r;
    const lum = src.power / (Math.PI * area);   // Lambertian skin
    const offs = [[0, 0, 0], [tol, 0, 0], [-tol, 0, 0], [0, tol, 0], [0, -tol, 0], [0, 0, tol], [0, 0, -tol]];
    const out = [];
    const NA = 12, NX = 5;
    for (let a = 0; a < NA; a++) for (let k = 0; k < NX; k++) {
      const ph = (a + 0.5) / NA * 2 * Math.PI, x = -L / 2 + (k + 0.5) / NX * L, n = [0, Math.cos(ph), Math.sin(ph)];
      const o = offs[(a * 3 + k * 2) % offs.length];
      out.push({ p: [S[0] + x + o[0], S[1] + r * n[1] + o[1], S[2] + r * n[2] + o[2]], n, w: lum * 2 * Math.PI * r * L / (NA * NX) });
    }
    for (const sx of [-1, 1]) for (let a = 0; a < 4; a++) {
      const ph = (a + 0.5) / 4 * 2 * Math.PI, rr = r * 0.7;
      out.push({ p: [S[0] + sx * L / 2, S[1] + rr * Math.cos(ph), S[2] + rr * Math.sin(ph)], n: [sx, 0, 0], w: lum * Math.PI * r * r / 4 });
    }
    return out;
  }

  // ---------------------------------------------------------------- housing and layout
  // direction from the bulb: th = angle from +x (the beam), ph = angle about the axis (0 = up, +90 = left)
  const dirTP = (th, ph) => [Math.cos(th), Math.sin(th) * Math.sin(ph), Math.sin(th) * Math.cos(ph)];

  function makeShape(input, f) {
    const src = input.source, env = input.envelope, S = src.pos, keep = env.keepOut || 0;
    const rEnv = (d) => { const iv = RF.Geo.envInterval(env, S, d); return iv[1] > iv[0] && iv[1] > 0 ? iv[1] : 0; };
    const margin = 1.2;
    const rho = (th, ph) => {
      const d = dirTP(th, ph), par = 2 * f / Math.max(1e-6, 1 - d[0]), e = rEnv(d) - margin;
      return { par, e, r: Math.max(keep + 1.5, input.minDistance || 0, 0) > Math.min(par, e) ? Math.min(e, Math.max(keep + 1.5, input.minDistance || 0)) : Math.min(par, e) };
    };
    const point = (th, ph) => add(S, mul(dirTP(th, ph), rho(th, ph).r));
    // forward-most angle at azimuth ph: where the paraboloid leaves the housing (walking from the back toward the front)
    const back = rEnv([-1, 0, 0]);
    const thMin = (ph) => {
      // start side-on: the back of the paraboloid may be clamped to the rear wall, which is not an exit
      let th = 115 * D2R;
      while (th > 28 * D2R) { const q = rho(th - 0.5 * D2R, ph), rear = -Math.cos(th) * q.e > 0.8 * back; if ((q.par > q.e + 0.5 && !rear) || q.e < keep + 2) break; th -= 0.5 * D2R; }
      return th;
    };
    return { f, rho, point, thMin, S };
  }

  // Facets: azimuth sectors, each cut into bands of equal collected flux.  Flux density of an axial filament ~ sin(th).
  function layout(shape, nFacets) {
    const thBack = 162 * D2R;
    const NP = 72, prof = [];
    let total = 0;
    for (let k = 0; k < NP; k++) {
      const ph = (k + 0.5) / NP * 2 * Math.PI, t0 = shape.thMin(ph);
      // flux ∝ ∫ (sin th + end share) sin th dth
      const cum = [0]; const M = 100;
      for (let m = 0; m < M; m++) { const th = t0 + (thBack - t0) * (m + 0.5) / M; cum.push(cum[m] + Math.sin(th) * Math.sin(th) * (thBack - t0) / M); }
      prof.push({ ph, t0, cum, flux: cum[M] * 2 * Math.PI / NP });
      total += cum[M] * 2 * Math.PI / NP;
    }
    const nSec = Math.max(8, Math.min(18, Math.round(Math.sqrt(nFacets * 2))));
    // sector boundaries: equal flux in azimuth (starting at the top so the layout is left/right symmetric)
    const cumPh = [0];
    for (let k = 0; k < NP; k++) cumPh.push(cumPh[k] + prof[k].flux);
    const phAt = (fl) => { let k = 0; while (k < NP - 1 && cumPh[k + 1] < fl) k++; return (k + (fl - cumPh[k]) / Math.max(1e-12, cumPh[k + 1] - cumPh[k])) / NP * 2 * Math.PI; };
    const profAt = (ph) => prof[((Math.floor(ph / (2 * Math.PI) * NP) % NP) + NP) % NP];
    const facets = [];
    let used = 0;
    for (let s = 0; s < nSec; s++) {
      const pa = phAt(total * s / nSec), pb = phAt(total * (s + 1) / nSec);
      const nb = Math.floor((nFacets - used) / (nSec - s));
      used += nb;
      const pm = (pa + pb) / 2;
      const thFor = (ph, frac) => {
        const pr = profAt(ph), M = pr.cum.length - 1, want = pr.cum[M] * frac;
        let m = 0; while (m < M - 1 && pr.cum[m + 1] < want) m++;
        return pr.t0 + (thBack - pr.t0) * (m + (want - pr.cum[m]) / Math.max(1e-12, pr.cum[m + 1] - pr.cum[m])) / M;
      };
      for (let b = 0; b < nb; b++) {
        const f0 = b / nb, f1 = (b + 1) / nb;
        const thm = thFor(pm, (f0 + f1) / 2);
        const corner = (ph, fr) => shape.point(thFor(ph, fr), ph);
        const pts = [corner(pa + 1e-4, f0), corner(pm, f0), corner(pb - 1e-4, f0), corner(pb - 1e-4, f1), corner(pm, f1), corner(pa + 1e-4, f1)];
        facets.push({ P: shape.point(thm, pm), pts, sec: s, band: b });
      }
    }
    return facets;
  }

  // ---------------------------------------------------------------- one facet's optics
  const SPREADS = [[0, 0], [4, 0], [9, 0], [16, 0], [26, 0], [40, 0], [9, 2.5], [22, 4]];
  const HREF = [-28, -20, -12, -5, 0, 5, 12, 20, 28];
  const VREF = -1.2;
  const nearestRef = (h) => { let b = 0; for (let k = 1; k < HREF.length; k++) if (Math.abs(HREF[k] - h) < Math.abs(HREF[b] - h)) b = k; return b; };

  function prepFacet(F, S) {
    // the patch: centre + corner polygon; sample points as a fan of small triangles
    const P = F.P, pts = F.pts, c = mul(pts.reduce(add, [0, 0, 0]), 1 / pts.length);
    const samples = [], M = 3;
    for (let i = 0; i < pts.length; i++) {
      const a = sub(pts[i], c), b = sub(pts[(i + 1) % pts.length], c);
      const nA = cross(a, b), area = len(nA) / 2 / (M * M);
      for (let u = 0; u < M; u++) for (let v = 0; u + v < M; v++) {
        samples.push({ p: add(c, add(mul(a, (u + 1 / 3) / M), mul(b, (v + 1 / 3) / M))), area });
        if (u + v < M - 1) samples.push({ p: add(c, add(mul(a, (u + 2 / 3) / M), mul(b, (v + 2 / 3) / M))), area });
      }
    }
    F.samples = samples;
    const ys = pts.map((p) => p[1]), zs = pts.map((p) => p[2]);
    F.wy = Math.max(4, Math.max(...ys) - Math.min(...ys));
    F.wz = Math.max(4, Math.max(...zs) - Math.min(...zs));
    F.r = len(sub(P, S));
  }

  const vergOf = (F, sp) => [-sp[0] * D2R / F.wy, -sp[1] * D2R / F.wz];

  // Far-field image of facet F with spread sp aimed at (h, v): sparse list of cell offsets from the aim cell, in cd.
  function kernelOf(F, sp, h, v, ctx) {
    const S = ctx.S, d = RF.FarField.dirOf(h, v, ctx.conv), Z = add(F.P, mul(d, 1e5));
    const q = RF.Geo.facetQuadric2(F.P, S, Z, vergOf(F, sp), [0, 1, 0]);
    const A = q.A, b = q.b, n0 = q.n, P = F.P;
    const Av = (x) => [A[0] * x[0] + A[1] * x[1] + A[2] * x[2], A[3] * x[0] + A[4] * x[1] + A[5] * x[2], A[6] * x[0] + A[7] * x[1] + A[8] * x[2]];
    const ia = iOf(h), ja = jOf(v), ha = hOf(ia), va = vOf(ja);
    const W = 101, HW = 50, H = 261, HH = 130, dense = new Float64Array(W * H);
    const cap = ctx.cap;
    let flux = 0;
    for (const s of F.samples) {
      // project the sample along the facet normal onto the curved surface
      const x0 = sub(s.p, P), Ax = Av(x0), An = Av(n0);
      const qa = dot(n0, An), qb = 2 * dot(x0, An) + dot(b, n0), qc = dot(x0, Ax) + dot(b, x0);
      let t;
      if (Math.abs(qa) < 1e-12) t = -qc / qb;
      else { const disc = qb * qb - 4 * qa * qc; if (disc < 0) continue; const sq = Math.sqrt(disc), t1 = (-qb + sq) / (2 * qa), t2 = (-qb - sq) / (2 * qa); t = Math.abs(t1) < Math.abs(t2) ? t1 : t2; }
      const x = add(x0, mul(n0, t)), p = add(P, x);
      const g = add(mul(Av(x), 2), b);
      let np = norm(g);
      if (dot(np, sub(S, p)) < 0) np = mul(np, -1);
      // flux-per-area element: the sample area lies on the chord plane, close to the surface
      for (const e of ctx.fil) {
        const dx = p[0] - e.p[0], dy = p[1] - e.p[1], dz = p[2] - e.p[2], r2 = dx * dx + dy * dy + dz * dz, r = Math.sqrt(r2);
        const ux = dx / r, uy = dy / r, uz = dz / r;
        const cq = e.n[0] * ux + e.n[1] * uy + e.n[2] * uz; if (cq <= 0) continue;
        const cpS = ux * np[0] + uy * np[1] + uz * np[2], cp = -cpS; if (cp <= 0) continue;
        const rx = ux - 2 * cpS * np[0], ry = uy - 2 * cpS * np[1], rz = uz - 2 * cpS * np[2];
        if (cap && rx > 0) {
          const tc = (cap.x - p[0]) / rx;
          if (tc > 0 && Math.hypot(p[1] + ry * tc - cap.y, p[2] + rz * tc - cap.z) < cap.r) continue;
        }
        const w = e.w * cq * cp * s.area / r2 * ctx.refl;
        const rv = Math.asin(Math.max(-1, Math.min(1, rz))) * R2D, rh = Math.atan2(-ry, rx) * R2D;
        const fi = (rh - ha) / DH + HW, fj = (rv - va) / DV + HH;
        const i = Math.floor(fi), j = Math.floor(fj);
        if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) continue;
        const a = fi - i, c = fj - j;
        dense[j * W + i] += w * (1 - a) * (1 - c); dense[j * W + i + 1] += w * a * (1 - c);
        dense[(j + 1) * W + i] += w * (1 - a) * c; dense[(j + 1) * W + i + 1] += w * a * c;
        flux += w;
      }
    }
    // to candela
    const om = DH * D2R * DV * D2R * Math.cos(va * D2R);
    let mx = 0; for (let k = 0; k < dense.length; k++) if (dense[k] > mx) mx = dense[k];
    const di = [], dj = [], val = [];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const u = dense[j * W + i];
      if (u > mx * 0.012) { di.push(i - HW); dj.push(j - HH); val.push(u / om); }
    }
    const off = new Int32Array(val.length);
    let i0 = 0, i1 = 0, j0 = 0, j1 = 0;
    for (let e = 0; e < val.length; e++) { off[e] = dj[e] * NH + di[e]; i0 = Math.min(i0, di[e]); i1 = Math.max(i1, di[e]); j0 = Math.min(j0, dj[e]); j1 = Math.max(j1, dj[e]); }
    return { di: Int16Array.from(di), dj: Int16Array.from(dj), off, i0, i1, j0, j1, val: Float32Array.from(val), flux, n: val.length };
  }

  // Light straight from the filament that misses the reflector (forward cone), as fixed background.
  function directLight(ctx, shape, src) {
    const I = new Float64Array(NC), r = src.radius, L = src.length;
    const skin = 2 * Math.PI * r * L + 2 * Math.PI * r * r, lum = src.power / (Math.PI * skin);
    const thm = []; for (let k = 0; k < 72; k++) thm.push(shape.thMin((k + 0.5) / 72 * 2 * Math.PI));
    for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
      const d = RF.FarField.dirOf(hOf(i), vOf(j), ctx.conv);
      const th = Math.acos(Math.max(-1, Math.min(1, d[0])));
      let ph = Math.atan2(d[1], d[2]); if (ph < 0) ph += 2 * Math.PI;
      if (th >= thm[Math.floor(ph / (2 * Math.PI) * 72) % 72]) continue;
      const cap = ctx.cap;
      if (cap && d[0] > 0) { const t = (cap.x - ctx.S[0]) / d[0]; if (Math.hypot(ctx.S[1] + d[1] * t - cap.y, ctx.S[2] + d[2] * t - cap.z) < cap.r) continue; }
      I[j * NH + i] = lum * (2 * r * L * Math.sin(th) + Math.PI * r * r * Math.abs(Math.cos(th)));
    }
    return I;
  }

  // ---------------------------------------------------------------- what we want: target and cap maps
  const lerp = (tab, x) => {
    if (x <= tab[0][0]) return tab[0][1];
    for (let k = 1; k < tab.length; k++) if (x <= tab[k][0]) { const [a, ya] = tab[k - 1], [b, yb] = tab[k]; return ya + (yb - ya) * (x - a) / (b - a); }
    return tab[tab.length - 1][1];
  };

  function goals(spec, P) {
    const T = new Float64Array(NC), Wt = new Float64Array(NC), cap = new Float64Array(NC).fill(1e9), capW = new Float64Array(NC);
    const demand = (h, v, req, w) => {
      const i = iOf(h), j = jOf(v);
      if (i < 0 || j < 0 || i >= NH || j >= NV) return;
      const c = j * NH + i;
      T[c] = (T[c] * Wt[c] + req * w) / (Wt[c] + w); Wt[c] += w;
    };
    const limit = (c, m, w) => { if (m < cap[c]) { cap[c] = m; capW[c] = w; } };

    // --- base pattern: how bright we would like the road to be
    const byH = [[-30, 900], [-22, 2000], [-15, 4500], [-10, 7500], [-6, 11000], [-3, 15000], [-1, 22000], [0, 32000], [1.5, 45000], [3, 34000], [5, 19000], [8, 12000], [12, 6500], [16, 4200], [22, 2000], [30, 900]];
    const byV = [[-9, 0.02], [-6, 0.05], [-4, 0.11], [-3, 0.22], [-2, 0.48], [-1.3, 0.8], [-0.9, 1], [0, 1]];
    for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
      const h = hOf(i), v = vOf(j), cutV = h < -0.5 ? -0.5 : h < 1.5 ? -0.5 + (h + 0.5) * 0.14 : -0.22;
      if (v > cutV || v < -9 || Math.abs(h) > 32) continue;
      const wide = Math.abs(h) > 12 ? 0.6 : 1, low = v < -3 ? 0.35 : v < -1.8 ? 0.7 : 1;
      const c = j * NH + i;
      T[c] = lerp(byH, h) * lerp(byV, v); Wt[c] = P.wBase * wide * low;
    }

    // --- road stations: 5 lux at the lane edges (two lamps, 0.65 m high, sensor 0.25 m up)
    const roads = [['sR', 0, 100, 0.14], ['sL', 0, 60, 0.10], [75, -1, 40, 0.05], [75, 1, 40, 0.05], [100, -1, 50, 0.06], [100, 1, 50, 0.06], [150, -1, 60, 0.06], [150, 1, 60, 0.06], [200, -1, 65, 0.05], [200, 1, 65, 0.05],
      [250, -1, 70, 0.05], [250, 1, 70, 0.05], [350, -1, 68, 0.04], [350, 1, 78, 0.04], [500, -1, 65, 0.04], [500, 1, 88, 0.04], [1000, -1, 62, 0.03], [1000, 1, 95, 0.03]];
    // (second field: +1 = bends right, -1 = bends left)
    for (const [R, sg, full, w] of roads) {
      for (const [fr, wf] of [[0.4, 0.6], [0.55, 0.9], [0.72, 1.2], [0.86, 1.2], [1.0, 1.0], [1.12, 0.4]]) {
        const s = full * fr, pts = [];
        if (R === 'sR') pts.push([s, -1.65]);
        else if (R === 'sL') pts.push([s, 4.95]);
        else {
          const a = s / R, t = [Math.cos(a), -sg * Math.sin(a)];
          for (const sd of [-1, 1]) pts.push([R * Math.sin(a) - sd * 1.65 * t[1], -sg * R * (1 - Math.cos(a)) + sd * 1.65 * t[0]]);
        }
        for (const [x, y] of pts) {
          const h = -Math.atan2(y, x) * R2D, dist = Math.hypot(x, y, 0.4), v = -Math.asin(0.4 / dist) * R2D;
          if (Math.abs(h) > 30) continue;
          const req = 5 * dist * dist / 2 * P.roadMargin;
          demand(h, v, req, P.wRoad * w * wf / pts.length);
          demand(h, v - 0.15, req, P.wRoad * w * wf / pts.length * 0.5);
        }
      }
    }

    // --- the measured edge: an equally bright band just under the cut-off and an equally dark one just over it, across
    // the three inclination scans (1.5L, 2.5L, 3.5L), so the judge finds one edge at one height
    if (P.wEdge > 0) for (let h = -4.5; h <= -0.75 + 1e-9; h += DH) {
      demand(h, P.cutL - 0.15, P.edgeCd, P.wEdge);
      demand(h, P.cutL - 0.3, P.edgeCd * 1.15, P.wEdge * 0.5);
      for (const [dv, frac, w] of [[0.15, 0.3, 1], [0.3, 0.17, 1]]) { const i = iOf(h), j = jOf(P.cutL + dv); limit(j * NH + i, P.edgeCd * frac, w * P.wEdgeCap); }
    }

    // a flat floor of dim light over the edge: without it the steepest step the judge finds can be some faint image's edge
    if (P.floorCd > 0) for (let h = -5; h <= -0.75 + 1e-9; h += DH) for (let v = P.cutL + 0.4; v <= 0.8; v += 0.2) demand(h, v, P.floorCd, P.floorW);

    // --- spec rows
    for (const it of spec.items) {
      const sup = /^sup-/.test(it.id);
      if (it.kind === 'point') {
        if (it.min !== undefined) {
          const small = it.min < 1000;
          for (const [dh, dv, k] of [[0, 0, 1], [DH, 0, 0.4], [-DH, 0, 0.4], [0, DV, 0.4], [0, -DV, 0.4]]) demand(it.h + dh, it.v + dv, it.min * (small ? 1.7 : sup ? 1.25 : 1.3), k * (sup ? 2.5 : small ? 4 : 5) * P.wMin);
        }
        if (it.max !== undefined) for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) if (Math.abs(hOf(i) - it.h) <= 0.8 && Math.abs(vOf(j) - it.v) <= 0.3) limit(j * NH + i, it.max * 0.8, 1);
      } else if (it.kind === 'zone') {
        const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]);
        const h0 = Math.min(...hs), h1 = Math.max(...hs), v0 = Math.min(...vs), v1 = Math.max(...vs);
        if (it.min !== undefined) for (let h = h0; h <= h1 + 1e-9; h += 0.75) demand(h, (v0 + v1) / 2, it.min * 1.8, 2.2 * P.wMin);
        if (it.max !== undefined) for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
          const h = hOf(i), v = vOf(j);
          if (h >= h0 - 0.1 && h <= h1 + 0.1 && v >= v0 - 0.2 && v <= v1 + 0.2) limit(j * NH + i, it.max * 0.72, 1);
        }
      }
    }

    // --- the cut-off shape and everything the regulation leaves open
    const cl = P.cutL;   // left-hand cut-off height (deg)
    const left = [[cl - 0.2, 1e9], [cl, 9000], [cl + 0.15, 3000], [cl + 0.35, 1500], [0.2, 800], [1, 550], [2, 450], [9, 420], [10, 90]];
    const right = [[-0.35, 1e9], [-0.15, 22000], [0, 9000], [0.2, 3200], [0.5, 2000], [1, 1300], [2, 900], [3, 600], [9, 450], [10, 90]];
    for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
      const h = hOf(i), v = vOf(j), c = j * NH + i;
      const mix = Math.max(0, Math.min(1, (h + 0.75) / 2));   // 0 = left shape, 1 = right shape
      const lm = v <= cl - 0.2 ? 1e9 : lerp(left, v), rm = v <= -0.35 ? 1e9 : lerp(right, v);
      let m = Math.exp(Math.log(Math.min(lm, 1e6)) * (1 - mix) + Math.log(Math.min(rm, 1e6)) * mix);
      if (m < 9e5) limit(c, m, v >= 9.5 ? 4 : v > -0.2 ? 1 : 0.7);
      // foreground: keep it gentle (uniform road, little light below 4D)
      if (v < -2.3) limit(c, lerp([[-12, 500], [-6, 1200], [-4, 2800], [-3, 6500], [-2.3, 12000]], v), P.wFore);
    }
    for (let c = 0; c < NC; c++) if (Wt[c] > 0 && T[c] > 0.9 * cap[c]) T[c] = 0.9 * cap[c];
    return { T, Wt, cap, capW };
  }

  // ---------------------------------------------------------------- optimisation
  function cellValue(g, c, x) {
    let u = 0;
    const w = g.Wt[c];
    if (w > 0) { const t = x / g.T[c]; u = t < 1 ? w * t * (2 - t) : w * (1 + 0.03 * Math.min(1, t - 1)); }
    const m = g.cap[c];
    if (x > m) { const e = x / m - 1; u -= g.capW[c] * (2.5 * e * e + 0.6 * e); }
    return u;
  }

  function optimise(facets, kern, g, direct, state, sweeps, progress) {
    const I = Float64Array.from(direct), F0 = new Float64Array(NC);
    const Wt = g.Wt, T = g.T, cap = g.cap, capW = g.capW, invT = new Float64Array(NC), invC = new Float64Array(NC);
    for (let c = 0; c < NC; c++) { invT[c] = Wt[c] > 0 ? 1 / T[c] : 0; invC[c] = 1 / cap[c]; F0[c] = cellValue(g, c, I[c]); }
    const apply = (k, ch, sign) => {
      if (!ch) return;
      const K = kern(k, ch.s, ch.hr), ia = ch.i, ja = ch.j;
      for (let e = 0; e < K.n; e++) {
        const i = ia + K.di[e], j = ja + K.dj[e];
        if (i < 0 || j < 0 || i >= NH || j >= NV) continue;
        const c = j * NH + i; I[c] = Math.max(0, I[c] + sign * K.val[e]); F0[c] = cellValue(g, c, I[c]);
      }
    };
    for (let k = 0; k < facets.length; k++) apply(k, state[k], 1);
    const gain = (K, ia, ja, stride) => {
      const di = K.di, dj = K.dj, val = K.val, off = K.off, n = K.n;
      if (n > 1100) stride *= Math.floor(n / 550);
      const inside = ia + K.i0 >= 0 && ia + K.i1 < NH && ja + K.j0 >= 0 && ja + K.j1 < NV, at = ja * NH + ia;
      let d = 0;
      for (let e = 0; e < n; e += stride) {
        let c = at + off[e];
        if (!inside) { const i = ia + di[e], j = ja + dj[e]; if (i < 0 || j < 0 || i >= NH || j >= NV) continue; }
        const x = I[c] + val[e];
        let u = 0;
        const w = Wt[c];
        if (w > 0) { const t = x * invT[c]; u = t < 1 ? w * t * (2 - t) : w * (1 + 0.03 * (t < 2 ? t - 1 : 1)); }
        if (x > cap[c]) { const q = x * invC[c] - 1; u -= capW[c] * (2.5 * q * q + 0.6 * q); }
        d += u - F0[c];
      }
      return d * stride;
    };
    const jLo = jOf(-6), jHi = jOf(4.2), iLo = iOf(-30), iHi = iOf(30);
    for (let sw = 0; sw < sweeps; sw++) {
      for (let kk = 0; kk < facets.length; kk++) {
        const k = (kk * 37) % facets.length;
        if (facets[k].fixed) continue;
        const old = state[k];
        apply(k, old, -1); state[k] = null;
        let best = null, bv = -1e18;
        const full = sw === 0 || (sweeps > 2 && (sw === 1 || (sw + k) % 3 === 0)) || !old;
        if (full) {
          const top = [];
          for (let s = 0; s < SPREADS.length; s++) {
            for (let i = iLo; i <= iHi; i += 3) {
              const hr = nearestRef(hOf(i)), K = kern(k, s, hr);
              for (let j = jLo; j <= jHi; j += (j > jOf(-3) && j < jOf(0.3) ? 3 : 6)) {
                const v = gain(K, i, j, 7);
                if (top.length < 8 || v > top[top.length - 1].v) { top.push({ s, i, j, hr, v }); top.sort((a, b) => b.v - a.v); if (top.length > 8) top.pop(); }
              }
            }
          }
          for (const t of top) {
            for (let di = -1; di <= 1; di++) for (let dj = -3; dj <= 3; dj++) {
              const i = t.i + di, j = t.j + dj, v = gain(kern(k, t.s, t.hr), i, j, 1);
              if (v > bv) { bv = v; best = { s: t.s, i, j, hr: t.hr }; }
            }
          }
        }
        if (old) {
          // local moves around the previous placement, including a change of spread
          for (let s = 0; s < SPREADS.length; s++) for (let di = -2; di <= 2; di++) for (let dj = -4; dj <= 4; dj++) {
            if (s !== old.s && (Math.abs(s - old.s) > 1 || di % 2 || dj % 4)) continue;
            if (s === old.s && dj % 2 && Math.abs(dj) > 1) continue;
            const i = old.i + di, j = old.j + dj; if (j < jLo || j > jHi) continue;
            const hr = nearestRef(hOf(i)), v = gain(kern(k, s, hr), i, j, 1);
            if (v > bv) { bv = v; best = { s, i, j, hr }; }
          }
        }
        state[k] = best; apply(k, best, 1);
      }
      if (progress) progress(sw);
    }
    let U = 0; for (let c = 0; c < NC; c++) U += F0[c];
    return { I, U };
  }

  // ---------------------------------------------------------------- the model judged like the lamp will be
  // mean model intensity over the judge's +-0.229 deg box
  function read(I, h, v) {
    let a = 0;
    for (const dh of [-0.153, 0, 0.153]) for (const dv of [-0.153, 0, 0.153]) {
      const fi = (h + dh - H0) / DH, fj = (v + dv - V0) / DV, i = Math.floor(fi), j = Math.floor(fj);
      if (i < 0 || j < 0 || i >= NH - 1 || j >= NV - 1) continue;
      const p = fi - i, q = fj - j, c = j * NH + i;
      a += I[c] * (1 - p) * (1 - q) + I[c + 1] * p * (1 - q) + I[c + NH] * (1 - p) * q + I[c + NH + 1] * p * q;
    }
    return a / 9;
  }
  // the steepest step of a vertical scan: where the judge will see the cut-off
  function edgeAt(I, h) {
    const col = [];
    for (let k = 0; k <= 22; k++) { const v = -1.5 + 0.1 * k; col.push({ v, cd: (read(I, h - 0.2, v) + read(I, h, v) + read(I, h + 0.2, v)) / 3 }); }
    const top = Math.max(...col.map((x) => x.cd));
    let best = { g: 0, v: -9 };
    for (let k = 0; k + 1 < col.length; k++) {
      if (col[k].cd < 0.06 * top) continue;
      const g = Math.log10((col[k].cd + 30) / (col[k + 1].cd + 30));
      if (g > best.g) best = { g, v: col[k].v + 0.05 };
    }
    return best;
  }
  const boost = (g, h, v, what, amount, k) => {
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const i = iOf(h) + di, j = jOf(v) + dj; if (i < 0 || j < 0 || i >= NH || j >= NV) continue;
      const c = j * NH + i;
      if (what === 'min') { g.T[c] = Math.max(g.T[c], amount); g.Wt[c] = g.Wt[c] * 2 + k; }
      else { g.cap[c] = Math.min(g.cap[c], amount); g.capW[c] = g.capW[c] * 2 + k; }
    }
  };
  // tighten the goals wherever the model says a row would fail or only just pass; returns the number of rows touched
  function tighten(spec, g, I, P) {
    let n = 0;
    const offs = [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]];
    for (const it of spec.items) {
      const sup = /^sup-/.test(it.id);
      let pts = null;
      if (it.kind === 'point') pts = [[it.h, it.v]];
      else if (it.kind === 'zone') {
        const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]), h0 = Math.min(...hs), h1 = Math.max(...hs), v0 = Math.min(...vs), v1 = Math.max(...vs);
        if (v0 > 8) continue;
        pts = []; for (let h = h0; h <= h1 + 1e-9; h += 0.5) pts.push([h, (v0 + v1) / 2]);
      } else continue;
      const mMin = it.min === undefined ? 0 : it.min * (it.min < 1000 ? 1.5 : sup ? 1.15 : 1.22);
      const mMax = it.max === undefined ? 1e12 : it.max * 0.8;
      // the best of the judge's small re-aims
      let best = null;
      for (const [dh, dv] of offs) {
        const vals = pts.map(([h, v]) => read(I, h + dh, v + dv));
        const bad = vals.reduce((a, x) => a + Math.max(0, mMin ? 1 - x / mMin : 0) + Math.max(0, x / mMax - 1), 0);
        if (!best || bad < best.bad) best = { bad, vals, dh, dv };
      }
      if (best.bad <= 0) continue;
      n++;
      pts.forEach(([h, v], k) => {
        const x = best.vals[k];
        if (x < mMin) boost(g, h + best.dh, v + best.dv, 'min', mMin * 1.1, P.wMin);
        if (x > mMax) boost(g, h + best.dh, v + best.dv, 'max', mMax * 0.9, 0.5);
      });
    }
    // cut-off: one sharp edge, at one height on all three scans
    const hs = [-1.5, -2.5, -3.5], es = hs.map((h) => edgeAt(I, h));
    hs.forEach((h, k) => {
      if (es[k].g >= 0.2 && Math.abs(es[k].v - P.cutL) <= 0.11) return;
      n++;
      boost(g, h, P.cutL - 0.2, 'min', P.edgeCd, 0.15);
      boost(g, h, P.cutL + 0.2, 'max', P.edgeCd * 0.25, 0.3);
    });
    return n;
  }

  // ---------------------------------------------------------------- sign light
  // The points above the horizon want a little light that no road facet puts there by itself.  A few facets are set
  // aside for them first: each time, the (facet, spread, aim) that fills most of what is still missing.
  function signFacets(spec, facets, kern, direct, state) {
    const want = [];
    for (const it of spec.items) {
      if (it.min === undefined) continue;
      if (it.kind === 'point' && it.v >= 1) want.push([it.h, it.v, it.min]);
      if (it.kind === 'zone') { const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]), v = (Math.min(...vs) + Math.max(...vs)) / 2; if (v >= 1) for (const h of [Math.min(...hs), (Math.min(...hs) + Math.max(...hs)) / 2, Math.max(...hs)]) want.push([h, v, it.min]); }
    }
    if (!want.length) return 0;
    const I = Float64Array.from(direct);
    // candidates: the facets with the tallest images (above and below the bulb), from the middle of the collection
    const cand = facets.map((F, k) => ({ k, s: Math.abs(F.P[2]) / Math.hypot(F.P[1], F.P[2]) })).filter((c) => c.s > 0.75);
    const pick = cand.filter((c, i) => i % Math.max(1, Math.floor(cand.length / 12)) === 0);
    const need = want.map(([, , m]) => m * 1.8);
    let used = 0;
    while (used < 4) {
      const have = want.map(([h, v]) => read(I, h, v));
      if (have.every((x, n) => x >= need[n])) break;
      let best = null, bv = 0;
      for (const c of pick) {
        if (state[c.k]) continue;
        for (const s of [4, 5, 7]) for (let h = -9; h <= 9; h += 3) for (let v = 1.6; v <= 4.01; v += 0.4) {
          const i = iOf(h), j = jOf(v), hr = nearestRef(h), K = kern(c.k, s, hr);
          const T = stamp(I, K, i, j);
          let val = 0;
          want.forEach(([wh, wv], n) => { val += Math.min(1, read(T, wh, wv) / need[n]) - Math.min(1, have[n] / need[n]); });
          // nothing above the left-hand limits or the right-hand ones
          val -= 3 * Math.max(0, read(T, -3, 1) / 500 - 1) + 3 * Math.max(0, read(T, -3, 0.5) / 700 - 1) + 3 * Math.max(0, read(T, 6, 1.5) / 1000 - 1);
          if (val > bv) { bv = val; best = { k: c.k, s, i, j, hr }; }
        }
      }
      if (!best) break;
      const K = kern(best.k, best.s, best.hr);
      I.set(stamp(I, K, best.i, best.j));
      state[best.k] = { s: best.s, i: best.i, j: best.j, hr: best.hr };
      facets[best.k].fixed = true;
      used++;
    }
    return used;
  }
  // ---------------------------------------------------------------- the cut-off itself
  // Facets beside the bulb throw the filament lying flat: their images have the thinnest, straightest upper edge.  The
  // farthest of them (thinnest images) are laid side by side with that edge on the cut-off line, and then left alone.
  function edgeFacets(P, facets, kern, state) {
    const cand = facets.map((F, k) => ({ k, side: Math.abs(F.P[1]) / Math.hypot(F.P[1], F.P[2]), r: F.r }))
      .filter((c) => c.side > 0.9 && !state[c.k]).sort((a, b) => b.r * b.side - a.r * a.side).slice(0, P.nEdge);
    cand.forEach((c, n) => {
      const h = cand.length > 1 ? -4.2 + 4.2 * n / (cand.length - 1) : -2;
      const s = P.edgeSpread, hr = nearestRef(h), K = kern(c.k, s, hr);
      // where the upper edge of this image falls, relative to its aim: the highest row still at 45 % of the column's peak
      const col = new Map();
      for (let e = 0; e < K.n; e++) if (Math.abs(K.di[e]) <= 1) col.set(K.dj[e], (col.get(K.dj[e]) || 0) + K.val[e]);
      let mx = 0; for (const v of col.values()) if (v > mx) mx = v;
      let top = 0; for (const [dj, v] of col) if (v > 0.45 * mx && dj > top) top = dj;
      const i = iOf(h), j = jOf(P.cutL - 0.05) - top;
      state[c.k] = { s, i, j, hr };
      facets[c.k].fixed = true;
    });
  }
  function stamp(I, K, ia, ja) {
    const T = Float64Array.from(I);
    for (let e = 0; e < K.n; e++) { const i = ia + K.di[e], j = ja + K.dj[e]; if (i >= 0 && j >= 0 && i < NH && j < NV) T[j * NH + i] += K.val[e]; }
    return T;
  }

  // ---------------------------------------------------------------- surfaces
  function surfacesOf(facets, state, ctx, env) {
    const out = [];
    for (let k = 0; k < facets.length; k++) {
      const F = facets[k], ch = state[k];
      if (!ch) continue;
      const d = RF.FarField.dirOf(hOf(ch.i), vOf(ch.j), ctx.conv), n = norm(add(norm(sub(ctx.S, F.P)), d));
      const ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
      const s = {
        type: 'facet', id: 'f' + k, P: F.P.slice(), S0: ctx.S.slice(), Z: add(F.P, mul(d, 1e5)), flat: false, di: null,
        vg: vergOf(F, SPREADS[ch.s]), ax: [0, 1, 0],
        clip: { kind: 'poly', pts3: F.pts.map((p) => p.slice()), ref },
        optics: { interaction: 'reflect', reflectivity: ctx.refl },
      };
      out.push(fit(s, ctx, env));
    }
    return out;
  }

  // Pull a facet toward the bulb until its real outline is inside the housing and outside the bulb clearance.
  function fit(s, ctx, env) {
    const S = ctx.S, keep = env.keepOut || 0;
    for (let it = 0; it < 40; it++) {
      const G = RF.Geo.compile([s]);
      let outE = false, nearK = false;
      for (const poly of RF.Geo.outline(G, 0)) for (const p of poly) {
        if (!RF.Geo.envInside(env, p, -0.002)) outE = true;
        if (len(sub(p, S)) < keep + 0.4) nearK = true;
      }
      if (!outE && !nearK) return s;
      const k = outE ? 0.985 : 1.03, mv = (p) => add(S, mul(sub(p, S), k));
      const off = sub(s.Z, s.P);
      s.P = mv(s.P); s.Z = add(s.P, off); s.clip.pts3 = s.clip.pts3.map(mv);
    }
    return null;
  }

  // A facet whose light runs into a neighbour sends it anywhere, the sky included.  Follow a few rays from every facet
  // through a second reflection, and take out the facets that feed light upward that way.
  function declash(surfaces, facets, ctx, fixed) {
    let list = surfaces;
    const all = () => list.concat(fixed);
    const G = RF.Geo.compile(all()), D = G.D, n = [0, 0, 0];
    const bad = new Set();
    const fil = ctx.fil.filter((e, i) => i % 4 === 0);
    const hit = (o, d, self) => {
      let t = 1e9, k = -1;
      for (let s = 0; s < G.n; s++) { if (s === self) continue; const u = RF.Geo.intersect(D, G.poly, s, o[0], o[1], o[2], d[0], d[1], d[2], 1e-6, t); if (u >= 0 && u < t) { t = u; k = s; } }
      return k < 0 ? null : { k, p: add(o, mul(d, t)) };
    };
    for (let k = 0; k < list.length; k++) {
      const F = facets[+list[k].id.slice(1)];
      let total = 0, up = 0;
      for (let m = 0; m < F.samples.length; m += 3) for (let q = m % fil.length; q < fil.length; q += 3) {
        const o = fil[q].p;
        const a = hit(o, norm(sub(F.samples[m].p, o)), -1);
        if (!a || a.k !== k) continue;
        let d = norm(sub(a.p, o));
        const refl = (h) => {
          const b = h.k * RF.Geo.STRIDE, r = [h.p[0] - D[b], h.p[1] - D[b + 1], h.p[2] - D[b + 2]];
          const loc = [0, 1, 2].map((c) => r[0] * D[b + 3 + 3 * c] + r[1] * D[b + 4 + 3 * c] + r[2] * D[b + 5 + 3 * c]);
          RF.Geo.frontNormal(D, h.k, loc[0], loc[1], loc[2], n);
          const c = dot(d, n);
          return c < 0 ? sub(d, mul(n, 2 * c)) : null;
        };
        total++;
        d = refl(a); if (!d) continue;
        const b = hit(a.p, d, a.k);
        if (!b || b.k >= list.length) continue;
        d = refl(b); if (!d) continue;
        if (d[0] > 0 && d[2] > 0.035 && !hit(b.p, d, b.k)) up++;
      }
      if (total > 0 && up / total > 0.12) bad.add(list[k].id);
    }
    return bad.size ? list.filter((s) => !bad.has(s.id)) : list;
  }

  // ---------------------------------------------------------------- one design
  // geometry + kernels depend only on (f, tol): shared between candidates that differ in weights
  function build(input, P, store) {
    const key = P.f + '/' + P.tol;
    if (store && store[key]) return store[key];
    const src = input.source, conv = (input.spec && input.spec.conv) || 'A';
    const shape = makeShape(input, P.f);
    const facets = layout(shape, input.limits.maxFacets);
    for (const F of facets) prepFacet(F, src.pos);
    let cap = null;
    for (const s of input.fixed || []) if (s.type === 'plane' && s.clip && s.clip.kind === 'disc') cap = { x: s.P[0], y: s.P[1], z: s.P[2], r: s.clip.r };
    const ctx = { S: src.pos, conv, refl: input.limits.reflectivity, fil: filamentSamples(src, P.tol), cap };
    const cache = new Map();
    const kern = (k, s, hr) => {
      const id = k * 1000 + s * 20 + hr;
      let K = cache.get(id);
      if (!K) { K = kernelOf(facets[k], SPREADS[s], HREF[hr], VREF, ctx); cache.set(id, K); }
      return K;
    };
    const direct = directLight(ctx, shape, src);
    const B = { facets, ctx, kern, direct };
    if (store) store[key] = B;
    return B;
  }

  function design(input, P, store) {
    const B = build(input, P, store), spec = input.spec;
    const { facets, ctx, kern, direct } = B;
    for (const F of facets) F.fixed = false;
    const g = goals(spec, P);
    const state = facets.map(() => null);
    if (P.sign) signFacets(spec, facets, kern, direct, state);
    if (P.nEdge > 0) edgeFacets(P, facets, kern, state);
    let res = optimise(facets, kern, g, direct, state, P.sweeps);
    for (let r = 0; r < P.rounds; r++) {
      if (!tighten(spec, g, res.I, P)) break;
      res = optimise(facets, kern, g, direct, state, 2);
    }
    const D = { P, B, g, state, fixed: facets.map((F) => !!F.fixed), I: res.I, U: res.U };
    D.surfaces = declash(surfacesOf(facets, state, ctx, input.envelope).filter(Boolean), facets, ctx, input.fixed || []);
    return D;
  }

  // ---------------------------------------------------------------- reading the traced lamp
  // [road, bend (+1 right, -1 left), distance that earns full marks, weight]
  const ROADS = [['sR', 0, 100, 0.14], ['sL', 0, 60, 0.10], [75, -1, 40, 0.05], [75, 1, 40, 0.05], [100, -1, 50, 0.06], [100, 1, 50, 0.06], [150, -1, 60, 0.06], [150, 1, 60, 0.06], [200, -1, 65, 0.05], [200, 1, 65, 0.05],
    [250, -1, 70, 0.05], [250, 1, 70, 0.05], [350, -1, 68, 0.04], [350, 1, 78, 0.04], [500, -1, 65, 0.04], [500, 1, 88, 0.04], [1000, -1, 62, 0.03], [1000, 1, 95, 0.03]];
  const STATIONS = [0.15, 0.25, 0.35, 0.45, 0.55, 0.63, 0.72, 0.8, 0.86, 0.93, 1.0, 1.08, 1.18, 1.3];
  function roadPoints(R, sg, s) {
    if (R === 'sR') return [[s, -1.65]];
    if (R === 'sL') return [[s, 4.95]];
    const a = s / R, t = [Math.cos(a), -sg * Math.sin(a)];
    return [-1, 1].map((sd) => [R * Math.sin(a) - sd * 1.65 * t[1], -sg * R * (1 - Math.cos(a)) + sd * 1.65 * t[0]]);
  }
  function probeList() {
    const list = [], road = [], sky = [], cut = [];
    const push = (h, v) => list.push([h, v]) - 1;
    for (const [R, sg, full] of ROADS) road.push(STATIONS.map((fr) => roadPoints(R, sg, full * fr).map(([x, y]) =>
      [-0.62, 0.62].map((lamp) => {
        const dy = y - lamp, dist = Math.hypot(x, dy, 0.4);
        return { i: push(-Math.atan2(dy, x) * R2D, -Math.asin(0.4 / dist) * R2D), k: 1 / (dist * dist) };
      }))));
    for (let v = 2.2; v <= 9.5; v += 1.2) for (let h = -30; h <= 30; h += 3) sky.push(push(h, v));
    for (const h of [-1.5, -2.5, -3.5]) { const col = []; for (let k = 0; k <= 20; k++) col.push({ v: -1.4 + 0.1 * k, i: push(h, -1.4 + 0.1 * k) }); cut.push({ h, col }); }
    return { list, road, sky, cut };
  }
  const reachMark = (x) => {
    const K = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
    if (x >= 1) return 1.5 + 0.2 * Math.log2(x);
    for (let i = 1; i < K.length; i++) if (x <= K[i][0]) return K[i - 1][1] + (K[i][1] - K[i - 1][1]) * (x - K[i - 1][0]) / (K[i][0] - K[i - 1][0]);
    return 0.6;
  };
  // chance that a standard normal is above z
  const above = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), q = 0.3989423 * Math.exp(-z * z / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? q : 1 - q; };

  // the score as far as a solver can foresee it: reach x sky x compliance x supplemental.  A row close to its limit counts
  // as partly failed, which also keeps a margin for bulbs that are not quite nominal.
  function appraise(t, probes) {
    const pr = t.spec.probe;
    let reach = 0;
    ROADS.forEach(([, , full, w], r) => {
      let prev = 0, d = null, pl = 0;
      for (let n = 0; n < STATIONS.length && d === null; n++) {
        let lux = 1e9;
        for (const side of probes.road[r][n]) lux = Math.min(lux, side.reduce((a, q) => a + pr[q.i].cd * q.k, 0));
        const s = full * STATIONS[n];
        if (lux < 5) d = n === 0 ? 0 : prev + (s - prev) * Math.max(0, Math.min(1, Math.log(pl / 5) / Math.max(1e-6, Math.log(pl / Math.max(1e-3, lux)))));
        prev = s; pl = lux;
      }
      if (d === null) d = prev;
      reach += w * reachMark(d / full);
    });
    let skyCd = 1; for (const i of probes.sky) if (pr[i].cd > skyCd) skyCd = pr[i].cd;
    const sky = Math.min(0.25, 0.05 * Math.max(0, Math.log2(skyCd / 625)));
    let fails = 0, supp = 0;
    const bad = [];
    for (const row of t.spec.rows) {
      const sup = /\(bench\)/.test(row.name), cut = /^Cut-off/.test(row.name);
      let p;
      if (!Number.isFinite(row.value)) p = 1;
      else {
        const floor = cut ? (/incl/.test(row.name) ? 0.09 : 0.03) : 0.08 * Math.abs(row.bound);
        const sd = Math.max(floor, Number.isFinite(row.sd) ? row.sd : floor);
        p = above((row.isMin ? row.value - row.bound : row.bound - row.value) / sd);
      }
      if (sup) supp += p; else fails += p;
      if (p > 0.1) bad.push({ name: row.name, isMin: row.isMin, bound: row.bound, p });
    }
    const comp = Math.max(0, 1 - 0.2 * fails), suppF = Math.max(0, 1 - 0.1 * supp);
    return { score: reach * (1 - sky) * comp * suppF, reach, sky, fails, supp, bad };
  }

  // push the goals where the trace (not the model) says a row is weak, then place the facets again
  function repair(input, D, t, a, probes) {
    const spec = input.spec, g = D.g;
    for (const b of a.bad) {
      const it = spec.items.find((x) => x.name === b.name);
      if (!it) continue;
      if (it.kind === 'point') boost(g, it.h, it.v, b.isMin ? 'min' : 'max', b.isMin ? it.min * 1.7 : it.max * 0.6, b.isMin && it.min < 1000 ? 4 : 1);
      else if (it.kind === 'zone') {
        const hs = it.poly.map((q) => q[0]), v = it.poly.reduce((x, q) => x + q[1], 0) / it.poly.length;
        for (let h = Math.min(...hs); h <= Math.min(12, Math.max(...hs)) + 1e-9; h += 1) boost(g, h, v, b.isMin ? 'min' : 'max', b.isMin ? it.min * 2.2 : it.max * 0.55, b.isMin ? 2 : 0.5);
      }
    }
    if (a.bad.some((b) => /^Cut-off/.test(b.name))) {
      for (const { h, col } of probes.cut) {
        const cd = col.map((q) => t.spec.probe[q.i].cd), top = Math.max(...cd);
        let best = 0, at = -9;
        for (let k = 0; k + 1 < cd.length; k++) { if (cd[k] < 0.06 * top) continue; const gr = Math.log10((cd[k] + 30) / (cd[k + 1] + 30)); if (gr > best) { best = gr; at = col[k].v + 0.05; } }
        const off = Math.abs(at - D.P.cutL);
        if (best >= 0.18 && off <= 0.1) continue;
        boost(g, h, D.P.cutL - 0.2, 'min', D.P.edgeCd, 0.4);
        boost(g, h, D.P.cutL - 0.4, 'min', D.P.edgeCd, 0.2);
        boost(g, h, D.P.cutL + 0.15, 'max', D.P.edgeCd * 0.25, 0.8);
        // a false edge elsewhere: smooth it away
        if (off > 0.15 && at > D.P.cutL) boost(g, h, at + 0.1, 'max', t.spec.probe[col[Math.max(0, Math.min(col.length - 1, Math.round((at + 1.4) / 0.1)))].i].cd * 0.6, 0.8);
      }
    }
    const { facets, ctx, kern, direct } = D.B;
    facets.forEach((F, k) => { F.fixed = D.fixed[k]; });
    const state = D.state.slice();
    const res = optimise(facets, kern, g, direct, state, 2);
    const N = { P: D.P, B: D.B, g, state, fixed: D.fixed, I: res.I, U: res.U };
    N.surfaces = declash(surfacesOf(facets, state, ctx, input.envelope).filter(Boolean), facets, ctx, input.fixed || []);
    return N;
  }

  const DEFAULTS = { f: 24, sweeps: 5, wBase: 0.02, wRoad: 25, wMin: 1, wFore: 0.5, roadMargin: 1.2, cutL: -0.23, tol: 0.1, wEdge: 0.3, edgeCd: 10000, wEdgeCap: 2.5, rounds: 2, sign: 1, floorCd: 600, floorW: 0.05, nEdge: 0, edgeSpread: 2 };

  // the base focal length that suits the housing: deep wrap needs a short one, a large face takes a longer one
  function focalFor(env, S) {
    const R = Math.sqrt(env.half[1] * env.half[2]);
    const iv = RF.Geo.envInterval(env, S, [-1, 0, 0]);
    return Math.round(Math.max(13, Math.min(26, 0.28 * R, 2 * iv[1])));
  }

  function search(input, settings, tools) {
    const f0 = settings.focal > 0 ? settings.focal : focalFor(input.envelope, input.source.pos);
    const free = !(settings.focal > 0);
    const fLo = free ? Math.max(12, f0 - 2) : f0, fHi = free ? f0 + 3 : f0;
    const variants = [
      {}, { f: fHi }, { f: fLo }, { nEdge: 3, edgeSpread: 3 }, { nEdge: 8, edgeSpread: 4 }, { tol: 0.15 },
      { cutL: -0.3 }, { nEdge: 6, edgeSpread: 3, f: fHi }, { floorW: 0.2 },
    ].slice(0, Math.max(1, settings.candidates | 0));
    const probes = probeList(), store = {}, log = [];
    let best = null;
    const rays = Math.max(200000, settings.rays | 0);
    const judge = (D, label, n = rays) => {
      const t = tools.trace(D.surfaces, { rays: n, spec: true, bounces: 3, probe: probes.list });
      const a = appraise(t, probes);
      log.push(label + ': est ' + a.score.toFixed(3) + ' reach ' + a.reach.toFixed(2) + ' fails ' + a.fails.toFixed(2));
      if (tools.preview) tools.preview(D.surfaces, { label, note: log[log.length - 1] });
      return { D, t, a };
    };
    const all = [];
    const done = [];
    for (let n = 0; n < variants.length; n++) {
      const P = Object.assign({}, DEFAULTS, { f: f0 }, variants[n]);
      const c = judge(design(input, P, store), 'candidate ' + (n + 1));
      done.push(c); all.push(c);
      if (tools.progress) tools.progress((n + 1) / (variants.length + 4));
    }
    done.sort((x, y) => y.a.score - x.a.score);
    best = done[0];
    // repair the two most promising
    let spent = 0;
    for (let n = 0; n < Math.min(3, done.length); n++) {
      let cur = done[n];
      for (let r = 0; r < 3 && cur.a.bad.length && spent < (settings.repairs | 0); r++, spent++) {
        cur = judge(repair(input, cur.D, cur.t, cur.a, probes), 'repair ' + (spent + 1) + ' of candidate rank ' + (n + 1));
        all.push(cur);
        if (cur.a.score > best.a.score) best = cur;
        if (tools.progress) tools.progress((variants.length + spent + 1) / (variants.length + 4));
      }
    }
    // the finalists once more with 2.5 x the rays: the cut-off rows are too noisy to trust a single reading
    const finalists = all.slice().sort((x, y) => y.a.score - x.a.score).slice(0, Math.max(1, settings.finalists | 0));
    if (finalists.length > 1) {
      const again = finalists.map((c, n) => judge(c.D, 'finalist ' + (n + 1), Math.min(2000000, rays * 2.5)));
      best = again.reduce((x, y, n) => (0.65 * y.a.score + 0.35 * finalists[n].a.score > x.s ? { c: y, s: 0.65 * y.a.score + 0.35 * finalists[n].a.score } : x), { c: again[0], s: -1 }).c;
    }
    return { best, log };
  }

  RF.Solvers.register({
    id: 'sonnet-lowbeam', name: 'Faceted low beam (FMVSS LB2V)', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'focal', label: 'Base focal length (mm, 0 = from the housing)', type: 'number', min: 0, step: 1, default: 0 },
      { key: 'candidates', label: 'Designs compared', type: 'range', min: 1, max: 9, step: 1, default: 9 },
      { key: 'finalists', label: 'Finalists re-traced', type: 'range', min: 1, max: 4, step: 1, default: 2 },
      { key: 'repairs', label: 'Traced repair rounds', type: 'range', min: 0, max: 6, step: 1, default: 3 },
      { key: 'rays', label: 'Rays per check trace', type: 'number', min: 200000, step: 100000, default: 800000 },
    ],
    solve(input, settings, tools) {
      if (!input.spec) throw new Error('this solver needs a Spec-mode scene');
      input.minDistance = settings.minDistance || 0;
      const { best, log } = search(input, settings, tools);
      return { surfaces: best.D.surfaces, needs: { bounces: 3 }, notes: ['chosen: f ' + best.D.P.f + ' mm, estimate ' + best.a.score.toFixed(3) + ' (reach ' + best.a.reach.toFixed(2) + ', expected fails ' + best.a.fails.toFixed(2) + ')'].concat(log) };
    },
    _internals: { design, DEFAULTS, search },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
