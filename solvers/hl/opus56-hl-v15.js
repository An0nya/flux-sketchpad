/* Flux headlamp bench: opus56-hl-v15's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-hl-v15--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js: low-beam reflector for single-filament halogen bulbs (FMVSS 108 LB2V).
 *
 * A stepped paraboloid of up to maxFacets tiles around the bulb. Every tile is an exact quadric with five free numbers: where it
 * aims (h, v) and how it spreads (a symmetric 2 x 2 vergence matrix W). The far field of all tiles is computed by an analytic,
 * noise-free model of the filament image (a uniform-luminance cylinder seen from each point of the tile), with its exact gradient
 * to all 5 N numbers. A differentiable copy of what a good low beam does (regulation rows with margin, 5 lx reach on 18 roads,
 * oncoming-driver glare on 32 situations, sky, light used, evenness) is then maximised by gradient ascent with restarts of single
 * tiles, over the nominal bulb and bulbs with a displaced filament. Real traces correct the model between rounds.
 * Deterministic: no clock, no Math.random. */
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI, LN10 = Math.LN10;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(a[0], a[1], a[2]), unit = (a) => mul(a, 1 / len(a));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function rngOf(seed) { let s = seed | 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // ------------------------------------------------------------------ 2D convex polygons (y, z)
  function clipHalf(poly, nx, ny, c) {   // keep nx*y + ny*z <= c
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], a = nx * p[0] + ny * p[1] - c, b = nx * q[0] + ny * q[1] - c;
      if (a <= 0) out.push(p);
      if ((a < 0 && b > 0) || (a > 0 && b < 0)) { const t = a / (a - b); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
    }
    return out;
  }
  function areaCen(poly) {
    let A = 0, cx = 0, cy = 0; const o = poly[0];
    for (let i = 1; i + 1 < poly.length; i++) { const p = poly[i], q = poly[i + 1], a = ((p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])) / 2; A += a; cx += a * (o[0] + p[0] + q[0]) / 3; cy += a * (o[1] + p[1] + q[1]) / 3; }
    return A ? [Math.abs(A), cx / A, cy / A] : [0, o[0], o[1]];
  }
  const bbox = (poly) => { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (const p of poly) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); d = Math.max(d, p[1]); } return [a, b, c, d]; };
  function dedupe(poly, eps) { const out = []; for (const p of poly) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > eps) out.push(p); } while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= eps) out.pop(); return out; }

  // ------------------------------------------------------------------ the housing: base paraboloid (focus = filament centre), tiles
  function regionOf(env, c, f, margin) {   // boundary polygon, in (y, z) about the bulb axis, of the paraboloid's part inside the shrunk envelope
    const e = Object.assign({}, env, { half: env.half.map((h) => h - margin) }), N = 72, R = [];
    const ok = (y, z) => RF.Geo.envInside(e, [c[0] + (y * y + z * z) / (4 * f) - f, c[1] + y, c[2] + z], 0);
    for (let i = 0; i < N; i++) {
      const a = 2 * Math.PI * (i + 0.5) / N, cy = Math.cos(a), cz = Math.sin(a); let r = 0;
      if (ok(0, 0)) { let s = 0; const st = 0.5; while (s < 400 && ok((s + st) * cy, (s + st) * cz)) s += st; let lo = s, hi = s + st; for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (ok(m * cy, m * cz)) lo = m; else hi = m; } r = lo; }
      R.push([r * cy, r * cz]);
    }
    if (R.some((p) => Math.hypot(p[0], p[1]) < 6)) return null;
    let P = [[-1e3, -1e3], [1e3, -1e3], [1e3, 1e3], [-1e3, 1e3]];
    for (let i = 0; i < N; i++) { const p = R[i], q = R[(i + 1) % N], nx = q[1] - p[1], ny = -(q[0] - p[0]), L = Math.hypot(nx, ny); if (L < 1e-9) continue; P = clipHalf(P, nx / L, ny / L, (nx * p[0] + ny * p[1]) / L); }
    return dedupe(P, 0.05);
  }
  // share of the bulb's light per (y, z) area at rho from the axis (relative), and the distance to the filament
  function fluxAt(f, rho, S) { const x = rho * rho / (4 * f) - f, r = rho * rho / (4 * f) + f, sn = rho / r, cs = Math.abs(x) / r; return (2 * S.R * S.L * sn + Math.PI * S.R * S.R * cs) / (r * r); }
  function layout(region, f, S, n, hole, pw) {
    const w = (y, z) => { const rho = Math.hypot(y, z); return Math.pow(fluxAt(f, rho, S) * 1e3, pw); };
    const meas = (p) => { const b = bbox(p), K = 6; let m = 0; for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) { let q = clipHalf(p, 1, 0, b[0] + (b[1] - b[0]) * (i + 1) / K); if (q.length < 3) continue; q = clipHalf(q, -1, 0, -(b[0] + (b[1] - b[0]) * i / K)); if (q.length < 3) continue; q = clipHalf(q, 0, 1, b[2] + (b[3] - b[2]) * (j + 1) / K); if (q.length < 3) continue; q = clipHalf(q, 0, -1, -(b[2] + (b[3] - b[2]) * j / K)); if (q.length < 3) continue; const a = areaCen(q); m += a[0] * w(a[1], a[2]); } return m; };
    const pieces = [clipHalf(region, 1, 0, -hole), clipHalf(region, -1, 0, -hole)], mid = clipHalf(clipHalf(region, 1, 0, hole), -1, 0, hole);
    pieces.push(clipHalf(mid, 0, 1, -hole), clipHalf(mid, 0, -1, -hole));
    const P = pieces.filter((p) => p.length > 2 && areaCen(p)[0] > 4).map((p) => ({ p, m: meas(p) })), tot = P.reduce((a, q) => a + q.m, 0);
    let left = n; const cnt = P.map((q) => Math.max(1, Math.floor(n * q.m / tot))); left -= cnt.reduce((a, b) => a + b, 0);
    P.map((q, i) => [n * q.m / tot - cnt[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (left > 0) { cnt[i]++; left--; } });
    const out = [];
    const split = (p, k) => {
      if (k <= 1) { out.push(p); return; }
      const b = bbox(p), k1 = k >> 1, horiz = (b[1] - b[0]) >= 1.0 * (b[3] - b[2]), lo0 = horiz ? b[0] : b[2], hi0 = horiz ? b[1] : b[3], M = meas(p); let lo = lo0, hi = hi0;
      const cut = (c) => (horiz ? clipHalf(p, 1, 0, c) : clipHalf(p, 0, 1, c));
      for (let i = 0; i < 24; i++) { const c = (lo + hi) / 2, q = cut(c); if (q.length > 2 && meas(q) > M * k1 / k) hi = c; else lo = c; }
      const c = (lo + hi) / 2; split(cut(c), k1); split(horiz ? clipHalf(p, -1, 0, -c) : clipHalf(p, 0, -1, -c), k - k1);
    };
    P.forEach((q, i) => split(q.p, cnt[i]));
    return out.map((p) => dedupe(p, 1e-3)).filter((p) => p.length > 2 && areaCen(p)[0] > 1);
  }

  // ------------------------------------------------------------------ the direction grid (degrees, h + right, v + up)
  function makeGrid() {
    const hs = [], vs = [], seg = (o, a, b, st) => { for (let x = a; x < b - 1e-9; x += st) o.push(+x.toFixed(4)); };
    seg(hs, -45, -20, 2.5); seg(hs, -20, -10, 1.25); seg(hs, -10, -5, 1); seg(hs, -5, 6, 0.5); seg(hs, 6, 10, 1); seg(hs, 10, 20, 1.25); seg(hs, 20, 45.1, 2.5);
    seg(vs, -20, -8, 2); seg(vs, -8, -5, 1); seg(vs, -5, -3, 0.5); seg(vs, -3, -1.8, 0.24); seg(vs, -1.8, -1.2, 0.1); seg(vs, -1.2, 0.5, 0.05); seg(vs, 0.5, 0.8, 0.1); seg(vs, 0.8, 2, 0.2); seg(vs, 2, 5, 0.5); seg(vs, 5, 12, 1); seg(vs, 12, 26.1, 2);
    const nh = hs.length, nv = vs.length, r = (a) => Float64Array.from(a);
    const G = { hs: r(hs), vs: r(vs), nh, nv, n: nh * nv, ch: r(hs.map((h) => Math.cos(h * D2R))), sh: r(hs.map((h) => Math.sin(h * D2R))), cv: r(vs.map((v) => Math.cos(v * D2R))), sv: r(vs.map((v) => Math.sin(v * D2R))) };
    // fast index: first node >= x, on a 0.02 deg table
    const tab = (a) => { const lo = -50, st = 0.02, n = 5000, T = new Int16Array(n + 1); let j = 0; for (let i = 0; i <= n; i++) { const x = lo + i * st; while (j < a.length && a[j] < x) j++; T[i] = j; } return (x) => T[clamp(((x + 50) / st) | 0, 0, n)]; };
    G.ih = tab(hs); G.iv = tab(vs);
    // node weights for sums over solid angle (trapezoid cells)
    const cell = (a, i) => ((i + 1 < a.length ? a[i + 1] : a[i]) - (i > 0 ? a[i - 1] : a[i])) / 2;
    G.wh = r(hs.map((_, i) => cell(hs, i))); G.wv = r(vs.map((_, i) => cell(vs, i)));
    G.om = new Float64Array(G.n); for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) G.om[j * nh + i] = G.wh[i] * G.wv[j] * D2R * D2R * G.cv[j];
    return G;
  }
  // a set of readings, each a weighted sum of grid nodes (bilinear; kv: averaged over v +- kv in 3 samples)
  function lookups(G) {
    const idx = [], wt = [], ptr = [0];
    const loc = (a, x) => { let i = 0, j = a.length - 1; if (x <= a[0]) return [0, 0]; if (x >= a[j]) return [j - 1, 1]; while (j - i > 1) { const m = (i + j) >> 1; if (a[m] <= x) i = m; else j = m; } return [i, (x - a[i]) / (a[j] - a[i])]; };
    return {
      add(h, v, w, kv) {
        const [i, a] = loc(G.hs, h), V = kv > 0 ? [[v - 0.8 * kv, 0.3], [v, 0.4], [v + 0.8 * kv, 0.3]] : [[v, 1]];
        for (const [vv, q] of V) { const [j, b] = loc(G.vs, vv), k = j * G.nh + i; for (const [m, z] of [[k, (1 - a) * (1 - b)], [k + 1, a * (1 - b)], [k + G.nh, (1 - a) * b], [k + G.nh + 1, a * b]]) if (z * q > 1e-9) { idx.push(m); wt.push(z * q * w); } }
      },
      end() { ptr.push(idx.length); return ptr.length - 2; },
      done() {
        const I = Int32Array.from(idx), W = Float64Array.from(wt), P = Int32Array.from(ptr), n = P.length - 1;
        return { n, eval(F, out) { for (let k = 0; k < n; k++) { let s = 0; for (let q = P[k]; q < P[k + 1]; q++) s += F[I[q]] * W[q]; out[k] = s; } return out; }, back(g, gF) { for (let k = 0; k < n; k++) { const x = g[k]; if (x) for (let q = P[k]; q < P[k + 1]; q++) gF[I[q]] += x * W[q]; } } };
      },
    };
  }

  // principal vergences of W and their axis (world) in the beam frame e1 (right), e2 (up)
  function principal(a, b, e, e1, e2) {
    const th = 0.5 * Math.atan2(2 * b, a - e), ct = Math.cos(th), st = Math.sin(th);
    return { vg: [a * ct * ct + 2 * b * ct * st + e * st * st, a * st * st - 2 * b * ct * st + e * ct * ct], ax: [e1[0] * ct + e2[0] * st, e1[1] * ct + e2[1] * st, e1[2] * ct + e2[2] * st] };
  }
  // ------------------------------------------------------------------ the optical model
  function makeModel(input, f, polys, region, G) {
    const src = input.source, c = src.pos, S = { R: src.radius, L: src.length }, area = 2 * Math.PI * S.R * (S.L + S.R), lum = src.power / (Math.PI * area) * input.limits.reflectivity;
    const X = (y, z) => (y * y + z * z) / (4 * f) - f, cap = (input.fixed || []).find((s) => s.type === 'plane' && s.clip && s.clip.kind === 'disc');
    const capX = cap ? cap.P[0] - c[0] : 0, capR = cap ? cap.clip.r : 0;
    // a small absorbing half disc just ahead of the cap: stops the bare bulb's light above the horizon that passes beside the cap
    const sh = { x: capR > 0 ? capX + 0.15 : 9.5, z0: 1.4, r: 8.2 };
    const inside = (() => { const E = region.map((p, i) => { const q = region[(i + 1) % region.length], nx = q[1] - p[1], ny = p[0] - q[0], L = Math.hypot(nx, ny); return [nx / L, ny / L, (nx * p[0] + ny * p[1]) / L]; }); return (y, z) => { for (const e of E) if (e[0] * y + e[1] * z > e[2]) return false; return true; }; })();
    const skim = 1.2;   // mm: light that passes this close over the dish on its way out counts as caught by a tile's edge
    const free = (q, d) => {     // does a ray from q (relative to the bulb) along d clear the reflector and the cap?
      const A = d[1] * d[1] + d[2] * d[2], B = 2 * (q[1] * d[1] + q[2] * d[2]) - 4 * f * d[0], C = q[1] * q[1] + q[2] * q[2] - 4 * f * (q[0] + f);
      if (capR > 0 && Math.abs(d[0]) > 1e-9) { const t = (capX - q[0]) / d[0]; if (t > 1e-6 && Math.hypot(q[1] + t * d[1], q[2] + t * d[2]) < capR) return false; }
      { const t = (sh.x - q[0]) / d[0]; if (t > 1e-6) { const y = q[1] + t * d[1], z = q[2] + t * d[2]; if (z > sh.z0 && y * y + z * z < sh.r * sh.r) return false; } }
      if (A < 1e-12) return true; const dq = B * B - 4 * A * (C + skim * Math.sqrt(4 * (q[1] * q[1] + q[2] * q[2]) + 16 * f * f)); if (dq <= 0) return !inside(q[1], q[2]) || dq === 0;
      const t = (-B + Math.sqrt(dq)) / (2 * A); return !(t > 1e-3 && inside(q[1] + t * d[1], q[2] + t * d[2]));
    };
    const tiles = polys.map((poly) => {
      const [, cy, cz] = areaCen(poly), P = [X(cy, cz), cy, cz], b = bbox(poly), ny = clamp(Math.round((b[1] - b[0]) / 5), 2, 5), nz = clamp(Math.round((b[3] - b[2]) / 5), 2, 5), subs = [];
      for (let i = 0; i < ny; i++) for (let j = 0; j < nz; j++) {
        let q = clipHalf(clipHalf(poly, 1, 0, b[0] + (b[1] - b[0]) * (i + 1) / ny), -1, 0, -(b[0] + (b[1] - b[0]) * i / ny)); if (q.length < 3) continue;
        q = clipHalf(clipHalf(q, 0, 1, b[2] + (b[3] - b[2]) * (j + 1) / nz), 0, -1, -(b[2] + (b[3] - b[2]) * j / nz)); if (q.length < 3) continue;
        const [a, y, z] = areaCen(q); if (a < 1e-3) continue; const bb = bbox(q), p = [X(y, z), y, z], r = len(p), u = mul(p, 1 / r), sn = Math.hypot(u[1], u[2]);
        const n0 = unit(sub([1, 0, 0], u)), et = [0, u[2] / sn, -u[1] / sn], ep = cross(u, et);
        subs.push({ p, r, u, sn, cs: Math.abs(u[0]), a: a / n0[0], ap: a / n0[0] * Math.abs(dot(n0, u)), n0, et, ep: ep[0] < 0 ? mul(ep, -1) : ep, hy: (bb[1] - bb[0]) / 2, hz: (bb[3] - bb[2]) / 2 });
      }
      // which directions the rest of the reflector and the cap leave open (per grid node, 0..1)
      const vis = new Float32Array(G.n), pts = subs.length > 9 ? subs.filter((_, k) => k % 2 === 0) : subs;
      for (let j = 0; j < G.nv; j++) for (let i = 0; i < G.nh; i++) { const d = [G.cv[j] * G.ch[i], -G.cv[j] * G.sh[i], G.sv[j]]; let n = 0; for (const s of pts) if (free(s.p, d)) n++; vis[j * G.nh + i] = n / pts.length; }
      const rm = len(P), flux = lum * subs.reduce((t, s) => t + s.a * Math.abs(dot(s.n0, s.u)) * (2 * S.R * S.L * s.sn + Math.PI * S.R * S.R * s.cs) / (s.r * s.r), 0);
      return { poly, P, subs, vis, eff: 0.95, r: rm, flux, sn: Math.hypot(P[1], P[2]) / rm, cs: Math.abs(P[0]) / rm, phi: Math.atan2(P[2], P[1]), hy: (b[1] - b[0]) / 2, hz: (b[3] - b[2]) / 2 };
    });
    // the bulb seen directly
    const I0 = new Float64Array(G.n), K = 5;
    for (let j = 0; j < G.nv; j++) for (let i = 0; i < G.nh; i++) {
      const d = [G.cv[j] * G.ch[i], -G.cv[j] * G.sh[i], G.sv[j]]; let n = 0;
      for (let k = 0; k < K; k++) if (free([((k + 0.5) / K - 0.5) * S.L, 0, 0], d)) n++;
      I0[j * G.nh + i] = n / K * lum / input.limits.reflectivity * (2 * S.R * S.L * Math.hypot(d[1], d[2]) + Math.PI * S.R * S.R * d[0]);
    }
    const KH = 0.2 * D2R, KV = 0.045 * D2R, NP = 5;
    // one pass over tile k adds its intensity to F and, if asked, writes down every (node, d/dt, d/dp) so that backward() is a plain replay.
    // dc = filament offset (mm)
    let rM = new Int32Array(1 << 19), rT = new Float32Array(1 << 19), rP = new Float32Array(1 << 19), rn = 0, sn = 0; const nSub = tiles.reduce((a, t) => a + t.subs.length, 0), sE = new Int32Array(nSub + 1), sK = new Int32Array(nSub), sQ = new Float64Array(nSub * 7);
    let shade = 0;   // light that runs into the dish again (lost, or a stray second bounce): lumens, and its price
    const colT = new Float64Array(G.nh), colP = new Float64Array(G.nh);
    function tilePass(k, x, o, dc, F, rec) {
      const T = tiles[k], h = x[o] * D2R, v = x[o + 1] * D2R, W11 = x[o + 2], W12 = x[o + 3], W22 = x[o + 4], cv = Math.cos(v), sv = Math.sin(v), ch = Math.cos(h), sh = Math.sin(h);
      const A = [cv * ch, -cv * sh, sv], e1 = [-sh, -ch, 0], e2 = [-sv * ch, sv * sh, cv];   // aim, right, up
      // the tile's exact quadric (as the host will compile it): the linear map -W b alone is up to 2 deg off on strongly curved tiles
      const pr = principal(W11, W12, W22, e1, e2), Tp = T.P, Qd = RF.Geo.facetQuadric2(Tp, [0, 0, 0], [Tp[0] + A[0] * 1e7, Tp[1] + A[1] * 1e7, Tp[2] + A[2] * 1e7], pr.vg, pr.ax), QA = Qd.A, qb = Qd.b;
      const AP0 = QA[0] * Tp[0] + QA[1] * Tp[1] + QA[2] * Tp[2], AP1 = QA[3] * Tp[0] + QA[4] * Tp[1] + QA[5] * Tp[2], AP2 = QA[6] * Tp[0] + QA[7] * Tp[1] + QA[8] * Tp[2], q0 = Tp[0] * AP0 + Tp[1] * AP1 + Tp[2] * AP2 - (qb[0] * Tp[0] + qb[1] * Tp[1] + qb[2] * Tp[2]);
      for (const s of T.subs) {
        const qx = s.p[0] - T.P[0], qy = s.p[1] - T.P[1], qz = s.p[2] - T.P[2], b1 = qx * e1[0] + qy * e1[1], b2 = qx * e2[0] + qy * e2[1] + qz * e2[2];
        const u = s.u, a2 = u[0] * (QA[0] * u[0] + QA[1] * u[1] + QA[2] * u[2]) + u[1] * (QA[3] * u[0] + QA[4] * u[1] + QA[5] * u[2]) + u[2] * (QA[6] * u[0] + QA[7] * u[1] + QA[8] * u[2]), a1 = qb[0] * u[0] + qb[1] * u[1] + qb[2] * u[2] - 2 * (u[0] * AP0 + u[1] * AP1 + u[2] * AP2);
        const dq = a1 * a1 - 4 * a2 * q0; if (dq < 0) continue; const sq = Math.sqrt(dq), qq = -0.5 * (a1 + (a1 >= 0 ? sq : -sq)), ra = Math.abs(a2) > 1e-14 ? qq / a2 : Infinity, rb = q0 / qq, tt = Math.abs(ra - s.r) < Math.abs(rb - s.r) ? ra : rb;
        if (!(Math.abs(tt - s.r) < 0.3 * s.r)) continue;
        const x0 = tt * u[0] - Tp[0], x1 = tt * u[1] - Tp[1], x2 = tt * u[2] - Tp[2];
        let nx = qb[0] + 2 * (QA[0] * x0 + QA[1] * x1 + QA[2] * x2), ny = qb[1] + 2 * (QA[3] * x0 + QA[4] * x1 + QA[5] * x2), nz = qb[2] + 2 * (QA[6] * x0 + QA[7] * x1 + QA[8] * x2); const nL = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= nL; ny *= nL; nz *= nL;
        const un = 2 * (u[0] * nx + u[1] * ny + u[2] * nz), Dx = u[0] - un * nx, Dy = u[1] - un * ny, Dz = u[2] - un * nz;
        const nt = 2 * (nx * s.et[0] + ny * s.et[1] + nz * s.et[2]), np = 2 * (nx * s.ep[0] + ny * s.ep[1] + nz * s.ep[2]);
        const tx = s.et[0] - nt * nx, ty = s.et[1] - nt * ny, tz = s.et[2] - nt * nz, px = s.ep[0] - np * nx, py = s.ep[1] - np * ny, pz = s.ep[2] - np * nz;   // image axes in the beam
        // half sizes of the image (rad) and of the blur (judge kernel + this patch's own spread)
        const HT = S.R / tt, HP = (S.L / 2 * s.sn + 0.8 * S.R * s.cs) / tt;
        const t1 = tx * e1[0] + ty * e1[1], t2 = tx * e2[0] + ty * e2[1] + tz * e2[2], p1 = px * e1[0] + py * e1[1], p2 = px * e2[0] + py * e2[1] + pz * e2[2];
        const kt = Math.sqrt((t1 * KH) ** 2 + (t2 * KV) ** 2 + (s.hy * (t1 * W11 + t2 * W12)) ** 2 + (s.hz * (t1 * W12 + t2 * W22)) ** 2) + 1e-5;
        const kp = Math.sqrt((p1 * KH) ** 2 + (p2 * KV) ** 2 + (s.hy * (p1 * W11 + p2 * W12)) ** 2 + (s.hz * (p1 * W12 + p2 * W22)) ** 2) + 1e-5;
        // displaced filament: the image centre moves in the source frame
        const ot = (dc[0] * s.et[0] + dc[1] * s.et[1] + dc[2] * s.et[2]) / s.r, op = (dc[0] * s.ep[0] + dc[1] * s.ep[1] + dc[2] * s.ep[2]) / s.r;
        const T0 = tx * Dx + ty * Dy + tz * Dz - ot, P0 = px * Dx + py * Dy + pz * Dz - op, Rt = HT + kt, Rp = HP + kp, i2t = 1 / (2 * kt), i2p = 1 / (2 * kp), mt = Math.min(1, HT / kt), mp = Math.min(1, HP / kp);
        const amp = lum * T.eff * s.ap * (tt / s.r) * (tt / s.r), cx = Dx - (tx * ot + px * op), cy = Dy - (ty * ot + py * op), cz = Dz - (tz * ot + pz * op);
        const eh = Math.sqrt(1 - Math.min(0.99, Dz * Dz)), H0 = Math.atan2(-cy, cx) * R2D, V0 = Math.asin(clamp(cz, -1, 1)) * R2D;
        const ex = (Math.abs(t1) * Rt + Math.abs(p1) * Rp) / eh * R2D * 1.05 + 0.05, ev = (Math.abs(t2) * Rt + Math.abs(p2) * Rp) * R2D * 1.05 + 0.05;
        const i0 = G.ih(H0 - ex), i1 = G.ih(H0 + ex), j0 = G.iv(V0 - ev), j1 = G.iv(V0 + ev); if (i1 <= i0 || j1 <= j0) continue;
        for (let i = i0; i < i1; i++) { colT[i] = tx * G.ch[i] - ty * G.sh[i]; colP[i] = px * G.ch[i] - py * G.sh[i]; }
        if (rec && rn + (i1 - i0) * (j1 - j0) > rM.length) { const g = (A0, C) => { const B = new C(A0.length * 2); B.set(A0); return B; }; rM = g(rM, Int32Array); rT = g(rT, Float32Array); rP = g(rP, Float32Array); }
        const vis = T.vis, om = G.om;
        for (let j = j0; j < j1; j++) {
          const cvj = G.cv[j], bt = tz * G.sv[j] - T0, bp = pz * G.sv[j] - P0, row = j * G.nh;
          for (let i = i0; i < i1; i++) {
            const t = cvj * colT[i] + bt, at = t < 0 ? -t : t; if (at >= Rt) continue; const p = cvj * colP[i] + bp, ap = p < 0 ? -p : p; if (ap >= Rp) continue;
            let ct = (Rt - at) * i2t, cp = (Rp - ap) * i2p, st = i2t, sp = i2p; if (ct > mt) { ct = mt; st = 0; } if (cp > mp) { cp = mp; sp = 0; }
            const m = row + i, e = amp * ct * cp, vi = vis[m]; F[m] += e * vi; if (vi < 1) shade += e * (1 - vi) * om[m];
            if (rec && (st !== 0 || sp !== 0)) { rM[rn] = m; rT[rn] = t < 0 ? st * cp : -st * cp; rP[rn++] = p < 0 ? sp * ct : -sp * ct; }
          }
        }
        if (rec) { const z = 7 * sn; sQ[z] = amp; sQ[z + 1] = t1; sQ[z + 2] = p1; sQ[z + 3] = t2; sQ[z + 4] = p2; sQ[z + 5] = b1; sQ[z + 6] = b2; sK[sn++] = k; sE[sn] = rn; }
      }
    }
    function backward(x, gI, gp, price) {
      const om = G.om;
      for (let s = 0; s < sn; s++) {
        const k = sK[s], vis = tiles[k].vis, o = k * NP, z = 7 * s; let Gt = 0, Gp = 0;
        for (let q = sE[s]; q < sE[s + 1]; q++) { const m = rM[q], vi = vis[m], g = vi === 1 ? gI[m] : gI[m] * vi - price * (1 - vi) * om[m]; Gt += g * rT[q]; Gp += g * rP[q]; }
        const amp = sQ[z], g1 = -amp * (Gt * sQ[z + 1] + Gp * sQ[z + 2]), g2 = -amp * (Gt * sQ[z + 3] + Gp * sQ[z + 4]), b1 = sQ[z + 5], b2 = sQ[z + 6];   // d/dD0 = -(d/dt * axis_t + d/dp * axis_p)
        gp[o] += g1 * Math.cos(x[o + 1] * D2R) * D2R; gp[o + 1] += g2 * D2R; gp[o + 2] -= g1 * b1; gp[o + 3] -= g1 * b2 + g2 * b1; gp[o + 4] -= g2 * b2;
      }
    }
    return { f, region, sh, tiles, S, lum, I0, X, c, capX, NP,
      // rec: remember this pass for the backward() that follows it
      forward(x, dc, F, rec) { shade = 0; rn = sn = 0; F.set(I0); for (let k = 0; k < tiles.length; k++) tilePass(k, x, k * NP, dc, F, rec); return F; }, shaded: () => shade, backward,
      one(k, x, o, F) { shade = 0; rn = sn = 0; tilePass(k, x, o, [0, 0, 0], F, false); return shade; } };
  }

  // ------------------------------------------------------------------ what a good beam does (differentiable; readings are at v + aim)
  const LANE = 3.3, REACH = [['0R', 100, 0.14], ['0L', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
    ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]], KNOTS = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
  function reachF(d, full, tight) { const x = Math.max(1e-3, d / full), g = tight ? 0.30 : 0.15; if (x >= 1) return [1.5 + g * Math.log2(x), g / (x * Math.LN2) / full]; for (let i = 1; i < 4; i++) if (x <= KNOTS[i][0]) { const [a, ya] = KNOTS[i - 1], [b, yb] = KNOTS[i]; return [ya + (yb - ya) * (x - a) / (b - a), (yb - ya) / (b - a) / full]; } }
  const hvOf = (a, l, u) => { const L = Math.hypot(a, l, u); return [Math.atan2(-l, a) * R2D, Math.asin(u / L) * R2D]; };

  // the oncoming-driver situations of the bench (tools/road-tests.js), reduced to tables: per situation a list of time steps, each a weighted
  // sum of intensities (veil per candela), so that the dose and its gradient follow from the grid alone
  const GL = { G0: 500, V: 50 / 3.6, EV: 1, LREF: 10, REC: 8, EYE: [-2, 0.37, 1.2], LN: 3.6, LAMPS: [-0.62, 0.62], LZ: 0.68, WB: 2.7, OVER: 0.9, LOOK: 40, DT: 0.2 };
  const GREF = { 'crest 1': 18.89, 'crest 2': 12.625, 'speed bump': 5.195, 'wait flat': 3.8, 'wait 2% crown': 14.965 };
  function glareTables(G, aim) {
    const LK = lookups(G), cases = [], at = (q, a, l, u) => [0, 1, 2].map((k) => q.p[k] + a * q.T[k] + l * q.L[k] + u * q.U[k]);
    const put = (gaze, src) => { for (const s of src) { const th = Math.max(1, Math.acos(clamp(dot(gaze, s.d), -1, 1)) * R2D); LK.add(s.hv[0], s.hv[1] + aim, 10 * s.w / (th * th), 0.2); } return LK.end(); };
    function makeRoad(R, dip) {
      const N = 700, st = 1, n = 2 * N / st + 1, P = new Float64Array(n * 3), H = new Float64Array(n), g = new Float64Array(n), half = Math.abs(R) * Math.PI / 4, gm = dip * D2R / 2;
      for (let i = 0; i < n; i++) { const u = -N + i * st; H[i] = R ? clamp(u, -half, half) / R : 0; g[i] = clamp(u / 500, -gm, gm); if (i) { const h = (H[i] + H[i - 1]) / 2, p = (g[i] + g[i - 1]) / 2; P[3 * i] = P[3 * i - 3] + st * Math.cos(p) * Math.cos(h); P[3 * i + 1] = P[3 * i - 2] + st * Math.cos(p) * Math.sin(h); P[3 * i + 2] = P[3 * i - 1] + st * Math.sin(p); } }
      return (u) => { const q = clamp((u + N) / st, 0, n - 1.001), i = Math.floor(q), k = q - i, m = (A, w, o) => A[w * i + o] * (1 - k) + A[w * (i + 1) + o] * k, h = m(H, 1, 0), p = m(g, 1, 0); return { p: [m(P, 3, 0), m(P, 3, 1), m(P, 3, 2)], T: [Math.cos(p) * Math.cos(h), Math.cos(p) * Math.sin(h), Math.sin(p)], L: [-Math.sin(h), Math.cos(h), 0], U: [-Math.sin(p) * Math.cos(h), -Math.sin(p) * Math.sin(h), Math.cos(p)] }; };
    }
    for (const R of [0, 500, -500, 250, -250, 150, -150, 50, -50]) for (const dip of [0, 5, 10]) {
      const road = makeRoad(R, dip), V = Math.min(GL.V, R ? Math.sqrt(0.3 * 9.81 * Math.abs(R)) : Infinity), W = { 0: 1, 500: 1, 250: 0.9, 150: 0.75, 50: 0.4 }[Math.abs(R)] * { 0: 1, 5: 0.7, 10: 0.4 }[dip], runs = [];
      for (const meet of dip ? [-30, 0, 30] : [0]) {
        const steps = [];
        for (let t = 0; t < GL.G0 / (2 * V); t += GL.DT) {
          const gap = GL.G0 - 2 * V * (t + GL.DT / 2), src = []; if (gap <= 0) break; const me = road(meet - gap / 2), it = road(meet + gap / 2), eye = at(me, ...GL.EYE), gaze = unit(sub(at(road(meet - gap / 2 + GL.LOOK), 0, GL.EYE[1], GL.EYE[2]), eye));
          for (const b of GL.LAMPS) {
            const lamp = at(it, 0, GL.LN + b, GL.LZ), v = sub(eye, lamp), fwd = -dot(v, it.T); if (!(fwd > 0)) continue; const r = len(v), dir = mul(v, -1 / r), cc = dot(dir, me.T); if (cc <= 0) continue;
            let hid = false; for (let k = 1; k < 12 && !hid; k++) { const w = k / 12; if (road(meet - gap / 2 + gap * w).p[2] > eye[2] * (1 - w) + lamp[2] * w) hid = true; }
            if (!hid) src.push({ d: dir, hv: hvOf(fwd, -dot(v, it.L), dot(v, it.U)), w: cc / (r * r) });
          }
          steps.push(put(gaze, src));
        }
        runs.push({ steps, dt: GL.DT });
      }
      cases.push({ name: (R ? Math.abs(R) + (R > 0 ? 'L' : 'R') : 'straight') + (dip ? ' dip ' + dip : ''), w: W, free: 1, runs });
    }
    const crest = (A) => { const g = A / 2 * D2R, x1 = 500 * g; return (x) => { const a = Math.abs(x); return a < x1 ? -a * a / 1000 : -x1 * x1 / 1000 - g * (a - x1); }; };
    const car = (z, x, dir) => { const a = x - dir * GL.OVER, r = a - dir * GL.WB, zf = z(a), p = Math.atan2(zf - z(r), GL.WB); return { x, z: zf + GL.OVER * Math.sin(p), p, dir }; };
    function seen(z, me, it) {
      const c = Math.cos(me.p), s = Math.sin(me.p), E = GL.EYE, ex = me.x + me.dir * (E[0] * c - E[2] * s), ez = me.z + E[0] * s + E[2] * c, src = [];
      for (const b of GL.LAMPS) {
        const lx = it.x - it.dir * GL.LZ * Math.sin(it.p), lz = it.z + GL.LZ * Math.cos(it.p), dx = (ex - lx) * it.dir, dz = ez - lz, lat = GL.LN + b - E[1], fwd = dx * Math.cos(it.p) + dz * Math.sin(it.p), up = -dx * Math.sin(it.p) + dz * Math.cos(it.p); if (!(fwd > 0)) continue;
        let hid = false; for (let k = 1; k < 40 && !hid; k++) { const w = k / 40; if (z(lx + (ex - lx) * w) > lz + (ez - lz) * w) hid = true; } if (hid) continue;
        const r = Math.hypot(dx, lat, dz), fx = (lx - ex) * me.dir, d = [(fx * c + (lz - ez) * s) / r, lat / r, (-fx * s + (lz - ez) * c) / r]; if (d[0] > 0) src.push({ d, hv: hvOf(fwd, lat, up), w: d[0] / (r * r) });
      }
      return src;
    }
    const V = 40 / 3.6, dt = 0.1;
    for (const [name, z] of [['crest 1', crest(1)], ['crest 2', crest(2)], ['speed bump', (x) => (Math.abs(x) < 1.85 ? 0.08 * Math.cos(Math.PI * x / 3.7) ** 2 : 0)]]) {
      const runs = []; for (let m = -30; m <= 30; m += name === 'speed bump' ? 5 : 10) { const steps = []; for (let t = dt / 2; t < 100 / V; t += dt) { const g = 100 - V * t; steps.push(put([1, 0, 0], seen(z, car(z, m - g, 1), car(z, m + g, -1)))); } runs.push({ steps, dt }); }
      cases.push({ name, w: 1, free: GREF[name], runs });
    }
    for (const [name, z] of [['wait flat', () => 0], ['wait 2% crown', (x) => -Math.min(Math.abs(x), 20) * 0.02]]) cases.push({ name, w: 1 / 6, free: GREF[name], wait: put([1, 0, 0], seen(z, car(z, -11, 1), car(z, 11, -1))) });
    return { L: LK.done(), cases };
  }
  function glareEval(T, F, gF, scale) {   // -> { pen, bonus, dose }, adds scale * d(log((1 - pen)(1 + bonus))) to gF
    const L = T.L, V = L.eval(F, T.v || (T.v = new Float64Array(L.n))), g = T.g || (T.g = new Float64Array(L.n)), base = GL.LREF / 2 ** GL.EV, back = []; g.fill(0);
    const run = (steps, dt, rec) => {   // y = log2(white / base); eases in 0.4 s up, 3 s down; the tail is closed form
      let y = 0, dose = 0; const n = steps.length, Y = new Float64Array(n), A = new Float64Array(n);
      for (let i = 0; i < n; i++) { const tgt = Math.log2(1 + V[steps[i]] / base), a = i === 0 ? 1 : 1 - Math.exp(-dt / (tgt > y ? 0.4 : 3)); A[i] = a; y += (tgt - y) * a; Y[i] = y; dose += y * dt; }
      return { dose: dose + y * 3 * (1 - Math.exp(-rec / 3)), adj(s) { let l = s * 3 * (1 - Math.exp(-rec / 3)); for (let i = n - 1; i >= 0; i--) { l += s * dt; g[steps[i]] += l * A[i] / (Math.LN2 * (base + V[steps[i]])); l *= 1 - A[i]; } } };
    };
    const rows = T.cases.map((c) => {
      let best = null; if (c.wait !== undefined) { const y = Math.log2(1 + V[c.wait] / base), K = 60 + 3 * (1 - Math.exp(-GL.REC / 3)); best = { dose: y * K, adj(s) { g[c.wait] += s * K / (Math.LN2 * (base + V[c.wait])); } }; }
      else for (const r of c.runs) { const q = run(r.steps, r.dt, GL.REC); if (!best || q.dose > best.dose) best = q; }
      return { c, best, x: c.w * Math.max(0, best.dose - c.free) };
    });
    const top = rows.slice().sort((a, b) => b.x - a.x).slice(0, 3), dose = 1 + (top[0].x + top[1].x + top[2].x) / 3, pen = Math.min(0.95, 0.04 * (dose - 1)), bon = rows.filter((r) => ['crest 1', 'crest 2', 'speed bump', 'wait 2% crown'].includes(r.c.name)), bonus = 0.05 * bon.reduce((a, r) => a + Math.max(0, 1 - r.best.dose / r.c.free), 0) / 4;
    if (gF) { for (const r of top) if (r.x > 0) r.best.adj(-scale * 0.04 / 3 * r.c.w / (1 - pen)); for (const r of bon) if (r.best.dose < r.c.free) r.best.adj(-scale * 0.05 / 4 / r.c.free / (1 + bonus)); L.back(g, gF); }
    return { pen, bonus, dose, worst: top.map((r) => r.c.name + ' ' + r.best.dose.toFixed(1)) };
  }

  function makeObjective(input, G, aim, o) {
    const KR = 0.2, LK = lookups(G), H = 0.65, lampY = [0.7, -0.7];
    const lux = (p, face) => { for (const y of lampY) { const d = [p[0], p[1] - y, p[2] - H], r = len(d), cs = face ? (d[0] * face[0] + d[1] * face[1]) / r : -d[2] / r, hv = hvOf(d[0], d[1], d[2]); if (cs > 0) LK.add(hv[0], hv[1] + aim, cs / (r * r), KR); } return LK.end(); };
    // reach: stations along both lane edges of 18 roads
    const ST = []; for (let s = 10; s < 150; s += s < 60 ? 2 : 3) ST.push(s);
    const roads = REACH.map(([k, full, w]) => {
      const R = parseInt(k, 10), sg = k.endsWith('L') ? 1 : -1, sides = [];
      if (!R) sides.push(ST.filter((s) => k === '0R' || s >= 15).map((s) => [s, lux([s, k === '0R' ? -LANE / 2 : 1.5 * LANE, 0.25], [1, 0])]));
      else for (const sd of [-1, 1]) sides.push(ST.filter((s) => s < R * Math.PI / 2 * 0.98).map((s) => { const a = s / R, t = [Math.cos(a), sg * Math.sin(a)]; return [s, lux([R * Math.sin(a) - sd * LANE / 2 * t[1], sg * R * (1 - Math.cos(a)) + sd * LANE / 2 * t[0], 0.25], t)]; }));
      return { k, full, w, tight: R > 0 && R <= 150, sides };
    });
    // evenness of the lane
    const uni = []; for (let x = 10; x <= 100; x += 5) { for (let i = 0; i < 7; i++) { const y = -1.8 + 3.6 * i / 6; for (const ly of lampY) { const d = [x, y - ly, -H], r = len(d), hv = hvOf(d[0], d[1], d[2]); LK.add(hv[0], hv[1] + aim, H / r / (r * r) / 7, KR); } } uni.push(LK.end()); }
    // regulation rows: { idx, bound, isMin, mg, w }
    const rows = [], KJ = 0.229, spec = input.spec;
    const addRow = (name, h, v, bound, isMin, w, mg) => { LK.add(h, v + aim, 1, KJ); rows.push({ name, i: LK.end(), bound, isMin, w: w || 1, mg: mg || (isMin ? (bound <= 200 ? o.mgDim : o.mgMin) : bound <= 200 ? 1.4 : o.mgMax) }); };
    for (const it of spec.items) {
      const two = it.min !== undefined && it.max !== undefined ? 1.02 : undefined;   // a row with both bounds has slack already: the judge may read it up to 1/4 deg off
      const both = (h, v, w) => { if (it.min !== undefined) addRow(it.name, h, v, it.min, true, w, two); if (it.max !== undefined) addRow(it.name, h, v, it.max, false, w, two); };
      if (it.kind === 'point') both(it.h, it.v, 1);
      else if (it.kind === 'zone') {
        const b = bbox(it.poly), tall = b[3] - b[2] > 0.5; if (tall) { for (let v = b[2]; v <= 25; v += v < 13 ? 1 : 3) for (let h = -30; h <= 30; h += v < 13 ? 1.25 : 5) addRow(it.name, h, v, it.max, false, 0.2); continue; }
        const v = (b[2] + b[3]) / 2, n = Math.max(3, Math.ceil((b[1] - b[0]) / 1) + 1); for (let i = 0; i < n; i++) both(b[0] + (b[1] - b[0]) * i / (n - 1), v, n > 6 ? 0.5 : 1);
      }
    }
    // the cut-off: where the judge scans for the edge
    const cg = spec.items.find((x) => x.kind === 'gradient'), cl = spec.items.find((x) => x.kind === 'linearity'), line = spec.aim.line, hc = cg ? cg.h : -2.5, hcs = cl && cl.hs ? cl.hs : [hc - 1, hc, hc + 1], scans = [];
    for (const h of hcs) { const S = []; for (let k = 0; k <= 56; k++) { const v = line - 1.4 + 0.05 * k; LK.add(h - 0.14, v + aim, 0.5, 0); LK.add(h + 0.14, v + aim, 0.5, 0); S.push([v, LK.end()]); } scans.push(S); }
    // sky 2-10 up, light shares
    for (let h = 21.5; h <= 44; h += 2.5) for (const sg of [-1, 1]) for (const v of [0.8, 1.4]) addRow('wide glare', sg * h, v, v < 1 ? 800 : 500, false, 0.2);   // the table stops at 20 deg; drivers in bends do not
    const sky = []; for (let v = 1.8; v <= 10; v += v < 5 ? 0.4 : 1) for (let h = -44; h <= 44; h += Math.abs(h) < 12 ? 1 : 1.5) { LK.add(h, v + aim, 1, KR); sky.push(LK.end()); }
    const pk = []; for (let v = line - 1.6; v <= line + 0.01; v += 0.2) for (let h = -2; h <= 4; h += 0.5) { LK.add(h, v + aim, 1, KJ); pk.push(LK.end()); }
    // evenness across the beam: no isolated blobs or holes (second difference of log intensity over 2.5 deg steps)
    const even = []; for (const v of [-0.8, -1.5, -2.5, -4]) { const E = []; for (let h = -35; h <= 35; h += 2.5) { LK.add(h, v + aim, 1, KJ); E.push(LK.end()); } even.push(E); }
    const L = LK.done(), T = glareTables(G, aim), wu = new Float64Array(G.n), w4 = new Float64Array(G.n), wa = new Float64Array(G.n);
    for (let j = 0; j < G.nv; j++) for (let i = 0; i < G.nh; i++) {
      const v = G.vs[j] - aim, om = G.wh[i] * G.wv[j] * D2R * D2R * G.cv[j], m = j * G.nh + i;
      wu[m] = om * clamp((2.1 - v) / 0.2, 0, 1); const b = om;   // over the whole +-45 deg, not the scorer's +-30: otherwise the tall images get parked at 30-45 deg, where the scorer does not count them
      wa[m] = v > -15.5 && v < 5.1 ? b : 0; w4[m] = wa[m] * clamp((-4 - v) / 0.5 + 0.5, 0, 1);
    }
    const val = new Float64Array(L.n), gv = new Float64Array(L.n), sig = (x) => 1 / (1 + Math.exp(-x));
    const TT = [[0.1, 0.8], [0.4, 0.2]];
    // F = intensities on the grid -> log-like objective; gF (optional) receives scale * gradient
    function evaluate(F, gF, scale, detail) {
      L.eval(F, val); gv.fill(0); let J = 0, reach = 0; const dd = {}, dR = [];
      for (const r of roads) {
        const S = r.sides.map((side) => {
          let m = Infinity, mi = -1, d = 0; const g = new Map();
          for (let q = 0; q < side.length; q++) { const [s, i] = side[q], y = Math.log(Math.max(1e-3, val[i]) / 5.6), ds = (q + 1 < side.length ? side[q + 1][0] : s + 3) - s; if (y < m) { m = y; mi = i; } if (m < -4) break; for (const [t, w] of TT) { const z = sig(m / t); d += w * ds * z; g.set(mi, (g.get(mi) || 0) + w * ds * z * (1 - z) / t); } }
          return { d: 10 + d, g };
        });
        let d = S[0].d, ws = [1]; if (S.length > 1) { const t = 2, a = Math.exp(-(S[0].d - Math.min(S[0].d, S[1].d)) / t), b = Math.exp(-(S[1].d - Math.min(S[0].d, S[1].d)) / t); ws = [a / (a + b), b / (a + b)]; d = ws[0] * S[0].d + ws[1] * S[1].d; }
        const [y, dy] = reachF(d, r.full, r.tight); reach += r.w * y; dR.push([S, ws, r.w * dy]); if (detail) dd[r.k] = +d.toFixed(0);
      }
      J += Math.log(reach); if (gF) for (const [S, ws, w] of dR) S.forEach((s, k) => { for (const [i, g] of s.g) gv[i] += scale / reach * w * ws[k] * g / Math.max(1e-3, val[i]); });
      // beam quality: 1 + uni + below4 + peak
      let mx = -Infinity, mn = Infinity, ix = 0, im = 0; for (const i of uni) { const e = Math.max(1e-4, val[i]); if (e > mx) { mx = e; ix = i; } if (e < mn) { mn = e; im = i; } }
      const Lu = Math.log10(mx / mn), un = clamp(0.25 * (2.5 - Lu) / 2.5, -0.1, 0.25); let lu = 0, l4 = 0, la = 0; for (let m = 0; m < G.n; m++) { const e = F[m]; lu += e * wu[m]; l4 += e * w4[m]; la += e * wa[m]; }
      const s4 = l4 / la, b4 = s4 <= 0.05 ? 0.1 : s4 <= 0.15 ? 0.1 * (0.15 - s4) / 0.1 : -0.25 * (s4 - 0.15) / 0.85, db4 = s4 <= 0.05 ? 0 : s4 <= 0.15 ? -1 : -0.25 / 0.85;
      let pm = 0, ip = 0; for (const i of pk) if (val[i] > pm) { pm = val[i]; ip = i; } const pt = clamp(0.05 * (pm - 30000) / 30000, 0, 0.05), Q = 1 + un + b4 + pt; J += Math.log(Q);
      const P = input.source.power, otf = 0.7 + 2 / 3 * lu / P; J += Math.log(otf);
      if (gF) { const kq = scale / Q; if (un > -0.1 && un < 0.25) { gv[ix] -= kq * 0.1 / (mx * LN10); gv[im] += kq * 0.1 / (mn * LN10); } if (pt > 0 && pt < 0.05) gv[ip] += kq * 0.05 / 30000; const a = scale / otf * 2 / 3 / P, b = kq * db4 / la; for (let m = 0; m < G.n; m++) gF[m] += a * wu[m] + b * (w4[m] - s4 * wa[m]); }
      // rows: hinge on the margin (log units)
      let pr = 0; const bad = [];
      for (const r of rows) {
        const x = Math.max(1, val[r.i]), mg = r.mg, e = (r.isMin ? Math.log(r.bound * mg / x) : Math.log(x * mg / r.bound)); if (e <= 0) continue;
        const p = o.wRow * r.w * (e + 2 * e * e); pr += p; if (gF) gv[r.i] += (r.isMin ? 1 : -1) * scale * o.wRow * r.w * (1 + 4 * e) / x; if (detail && e > Math.log(mg)) bad.push(r.name + ' ' + Math.round(x) + (r.isMin ? '<' : '>') + r.bound);
      }
      // the edge: steep at the aim line, nothing steeper elsewhere in the scan
      let pc = 0, pe = 0; const edges = [], eg = [];
      // as the judge finds it: the log step over 0.1 deg, smoothed; the steepest one with a bright side; the edge = the centre of its hump above half height
      scans.forEach((S) => {
        const n = S.length - 2, y = S.map(([, i]) => Math.log10(Math.max(1, val[i]))), raw = new Float64Array(n), st = new Float64Array(n); let top = 0; for (const [, i] of S) top = Math.max(top, val[i]);
        for (let k = 0; k < n; k++) raw[k] = y[k] - y[k + 2]; for (let k = 0; k < n; k++) st[k] = 0.25 * raw[Math.max(0, k - 1)] + 0.5 * raw[k] + 0.25 * raw[Math.min(n - 1, k + 1)];
        const lit = (k) => val[S[k][1]] > 0.02 * top; let kb = -1; for (let k = 0; k < n; k++) if (lit(k) && (kb < 0 || st[k] > st[kb])) kb = k;
        const hp = 0.5 * st[kb]; let a = kb, b = kb; while (a > 0 && st[a - 1] >= hp) a--; while (b + 1 < n && st[b + 1] >= hp) b++;
        let sw = 0, sv = 0; for (let k = a; k <= b; k++) { const w = st[k] - hp + 1e-6; sw += w; sv += w * (S[k][0] + 0.05); } const c = sv / sw, gs = new Float64Array(n);   // gs collects d(penalty)/d(st)
        edges.push({ c, st, kb, a, b, sw, gs, S, n, lit }); eg.push(c);
      });
      const pull = (E, dP) => { let t = 0; for (let k = E.a; k <= E.b; k++) { const q = dP * (E.S[k][0] + 0.05 - E.c) / E.sw; E.gs[k] += q; t += q; } E.gs[E.kb] -= 0.5 * t; };   // d(penalty)/d(edge position) -> d/d(step)
      const mid = edges[scans.length >> 1], tgt = line + (o.edgeOff || 0);
      { const e = mid.c - tgt, q = o.wEdge; pc += q * e * e / 0.02; pull(mid, 2 * q * e / 0.02); }
      for (const E of edges) {
        if (E !== mid) { const e = E.c - mid.c, x = Math.abs(e) - 0.04; if (x > 0) { pc += o.wEdge * x * x / 0.02; const d = 2 * o.wEdge * x / 0.02 * Math.sign(e); pull(E, d); pull(mid, -d); } }
        const bs = E.st[E.kb]; if (bs < o.gT) { pc += o.wCut * (o.gT - bs); E.gs[E.kb] -= o.wCut; }
        for (let k = 0; k < E.n; k++) if (Math.abs(E.S[k][0] + 0.05 - tgt) > 0.21 && E.lit(k)) { const e = E.st[k] * o.sole - bs; if (e > 0) { pc += o.wSole * e; E.gs[k] += o.wSole * o.sole; E.gs[E.kb] -= o.wSole; } }   // one step only: no second one the judge could take for the edge
        if (gF) for (let k = 0; k < E.n; k++) { const g = -scale * E.gs[k]; if (!g) continue; for (const [d, w] of [[Math.max(0, k - 1), 0.25], [k, 0.5], [Math.min(E.n - 1, k + 1), 0.25]]) { const i = E.S[d][1], j = E.S[d + 2][1]; if (val[i] > 1) gv[i] += g * w / (LN10 * val[i]); if (val[j] > 1) gv[j] -= g * w / (LN10 * val[j]); } }
      }
      for (const E of even) for (let k = 1; k + 1 < E.length; k++) {
        const a = Math.max(100, val[E[k - 1]]), b = Math.max(100, val[E[k]]), c = Math.max(100, val[E[k + 1]]), d = Math.log(b) - 0.5 * (Math.log(a) + Math.log(c)), e = Math.abs(d) - 0.35; if (e <= 0) continue; pe += o.wEven * e;
        if (gF) { const q = -scale * o.wEven * Math.sign(d); if (val[E[k]] > 100) gv[E[k]] += q / b; if (val[E[k - 1]] > 100) gv[E[k - 1]] -= 0.5 * q / a; if (val[E[k + 1]] > 100) gv[E[k + 1]] -= 0.5 * q / c; }
      }
      // sky
      let sm = 0, is = 0; for (const i of sky) if (val[i] > sm) { sm = val[i]; is = i; } const ps = clamp(0.05 * Math.log2(Math.max(sm, 1) / o.skyCd), 0, 0.25); J += Math.log(1 - ps); if (gF && ps > 0 && ps < 0.25) gv[is] -= scale / (1 - ps) * 0.05 / (Math.LN2 * sm);
      const gl = glareEval(T, F, gF, scale * o.wGlare); J += o.wGlare * Math.log((1 - gl.pen) * (1 + gl.bonus));
      if (gF) L.back(gv, gF);
      const out = { J: J - pr - pc - pe, score: Math.exp(J) };
      if (detail) Object.assign(out, { reach, d: dd, uni: un, Lu, b4, s4, peak: pm, otf, lm: lu, edges: eg.map((q) => +q.toFixed(3)), pr, pc, pe, sky: sm, glare: gl, bad });
      return out;
    }
    return { evaluate, aim };
  }

  // ------------------------------------------------------------------ search
  function initTile(M, T, h, spread, line, drop) {   // a tile aimed at h with its image's upper edge on the cut-off line; spread = extra horizontal width (deg)
    const im = M.S, HT = im.R / T.r, HP = (im.L / 2 * T.sn + 0.8 * im.R * T.cs) / T.r, up = Math.abs(Math.cos(T.phi)) * HT + Math.abs(Math.sin(T.phi)) * HP;
    // a tile on the left (y > 0) that spreads does so by converging (its beam crosses the axis) so the rest of the dish does not block it
    return [h, line - up * R2D * 0.95 - drop, spread * D2R / Math.max(2, 2 * T.hy), 0, 0];
  }
  // a random start: far tiles (small images) near the centre, near tiles (large images) wide, the tall images of the top and bottom tiles widest;
  // four in five send their light across the axis, where the dish does not shade it
  function startTile(M, T, r, wide, line, drop) {
    let h = (r() - 0.5) * 2 * (4 + wide * Math.min(1, Math.pow(28 / T.r, 1.5))) * (0.5 + Math.abs(Math.sin(T.phi))); h = clamp(h, -36, 36); if (r() < 0.8) h = Math.abs(h) * (T.P[1] >= 0 ? 1 : -1); return initTile(M, T, h, r() * 10, line, drop);
  }
  function startOf(M, r, wide, line) { const x = []; for (const T of M.tiles) x.push(...startTile(M, T, r, wide, line, 0)); return x; }
  function scenarios(o) { const t = o.tol; return t > 0 ? [[[0, 0, 0], 0.6, 0], [[t, t, t], 0.1, 1], [[-t, -t, t], 0.1, 2], [[t, -t, -t], 0.1, 2], [[-t, t, -t], 0.1, 1]] : [[[0, 0, 0], 1, 0]]; }

  // Os: the objective, or [the objective, the same read with the aim a little high, and a little low] (used for the displaced bulbs)
  function optimiser(M, G, Os, corr, o) {
    if (!Array.isArray(Os)) Os = [Os, Os, Os]; const O = Os[0];
    const n = M.tiles.length, N = n * M.NP, F = new Float64Array(G.n), gF = new Float64Array(G.n), SC = scenarios(o);
    const scale = new Float64Array(N); M.tiles.forEach((T, k) => { const a = 1 / Math.max(4, T.hy), b = 1 / Math.max(4, T.hz); scale.set([0.5, 0.12, 0.5 * D2R * 1.2 * a, 0.12 * D2R * 1.5 * Math.max(a, b), 0.25 * D2R * b], k * M.NP); });
    const val = (x, detail) => { let J = 0, d0 = null; for (const [dc, w, oi] of SC) { M.forward(x, dc, F); const lost = M.shaded(); if (corr) for (let m = 0; m < G.n; m++) F[m] = Math.max(0, F[m] + corr[m]); const r = Os[oi].evaluate(F, null, 1, detail); r.lost = lost; if (!d0) d0 = r; J += w * (r.J - o.wShade * lost); } return detail ? Object.assign(d0, { Jmean: J }) : J; };
    // a step sees the nominal bulb and, in turn, one of the displaced ones
    const grad = (x, g, t) => { let J = 0; g.fill(0); const sc = SC.length > 1 ? [SC[0], [SC[1 + (t || 0) % (SC.length - 1)][0], 1 - SC[0][1], SC[1 + (t || 0) % (SC.length - 1)][2]]] : SC; for (const [dc, w, oi] of sc) { M.forward(x, dc, F, true); const lost = M.shaded(); if (corr) for (let m = 0; m < G.n; m++) F[m] = Math.max(0, F[m] + corr[m]); gF.fill(0); J += w * (Os[oi].evaluate(F, gF, w).J - o.wShade * lost); M.backward(x, gF, g, w * o.wShade); } return J; };
    // limits: aims within reason, spreads not wilder than ~ +-25 deg across a tile
    const tame = (x) => { for (let k = 0; k < n; k++) { const T = M.tiles[k], q = k * M.NP; x[q] = clamp(x[q], -40, 40); x[q + 1] = clamp(x[q + 1], -9, 6); const m1 = 22 * D2R / T.hy, m2 = 9 * D2R / T.hz; x[q + 2] = clamp(x[q + 2], -m1, m1); x[q + 3] = clamp(x[q + 3], -m2, m2); x[q + 4] = clamp(x[q + 4], -m2, m2); } };
    function adam(x, iters, lr0, lr1) {   // -> best { x, J }
      const m = new Float64Array(N), v = new Float64Array(N), g = new Float64Array(N); let best = null; x = Float64Array.from(x);
      for (let t = 1; t <= iters; t++) {
        const J = grad(x, g, t); if (SC.length === 1 && (!best || J > best.J)) best = { x: x.slice(), J };
        const lr = lr0 * Math.pow(lr1 / lr0, t / iters);
        for (let i = 0; i < N; i++) { const gi = g[i] * scale[i]; m[i] = 0.9 * m[i] + 0.1 * gi; v[i] = 0.99 * v[i] + 0.01 * gi * gi; x[i] += lr * scale[i] * (m[i] / (1 - Math.pow(0.9, t))) / (Math.sqrt(v[i] / (1 - Math.pow(0.99, t))) + 1e-7); }
        tame(x);
      }
      const J = val(x); if (!best || J > best.J) best = { x: x.slice(), J }; return best;
    }
    // Re-seat single tiles: throw away one tile's aim and shape, screen many random ones by the gradient (cheap), try the best few for real.
    // This is what gets the search out of the corners gradient steps cannot leave.  Nominal bulb only.
    function reseat(x, r, line, nTry, nReal) {
      x = Float64Array.from(x); const NP = M.NP, A = new Float64Array(G.n), B = new Float64Array(G.n), H = new Float64Array(G.n), D = [0, 0, 0]; let hits = 0;
      const full = () => { M.forward(x, D, F); const s = M.shaded(); if (corr) for (let m = 0; m < G.n; m++) F[m] = Math.max(0, F[m] + corr[m]); return s; };
      let lost = full(); gF.fill(0); let J = O.evaluate(F, gF, 1).J - o.wShade * lost; const order = Array.from({ length: n }, (_, k) => k); for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
      for (const k of order) {
        const T = M.tiles[k]; A.fill(0); const s0 = M.one(k, x, k * NP, A), cand = [];
        // the gradient where the tile is taken out: what the beam misses without it
        for (let m = 0; m < G.n; m++) H[m] = Math.max(0, F[m] - A[m]); gF.fill(0); O.evaluate(H, gF, 1);
        for (let q = 0; q < nTry; q++) {
          const y = new Float64Array(NP), near = r() < 0.35; if (near) { for (let i = 0; i < NP; i++) y[i] = x[k * NP + i] + (r() - 0.5) * scale[k * NP + i] * 12; } else y.set(startTile(M, T, r, 45, line, r() < 0.5 ? r() * 2 : 0));
          y[0] = clamp(y[0], -40, 40); y[1] = clamp(y[1], -9, 6); B.fill(0); const sh = M.one(k, y, 0, B); let g = -o.wShade * sh; for (let m = 0; m < G.n; m++) if (B[m]) g += gF[m] * B[m]; cand.push([g, y, sh]);
        }
        cand.sort((a, b) => b[0] - a[0]);
        for (const [, y, sh] of cand.slice(0, nReal)) {
          B.fill(0); M.one(k, y, 0, B); for (let m = 0; m < G.n; m++) B[m] = Math.max(0, F[m] - A[m] + B[m]); const J2 = O.evaluate(B, null, 1).J - o.wShade * (lost - s0 + sh);
          if (J2 > J) { J = J2; x.set(y, k * NP); hits++; lost = full(); break; }
        }
      }
      return { x, J, hits };
    }
    return { val, grad, adam, reseat, N };
  }

  let OVERSIZE = 0.3;
  const clipRegion = (p, reg) => { for (let i = 0; i < reg.length && p.length > 2; i++) { const a = reg[i], b = reg[(i + 1) % reg.length], nx = b[1] - a[1], ny = a[0] - b[0], L = Math.hypot(nx, ny); p = clipHalf(p, nx / L, ny / L, (nx * a[0] + ny * a[1]) / L); } return p; };
  function surfacesOf(M, x, input) {
    const c = M.c, L = 1e7, refl = input.limits.reflectivity, env = input.envelope, out = [];
    M.tiles.forEach((T, k) => {
      const q = k * M.NP, P = add(c, T.P), d = RF.FarField.dirOf(x[q], x[q + 1], input.spec.conv), a = x[q + 2], b = x[q + 3], e = x[q + 4];
      const h = x[q] * D2R, v = x[q + 1] * D2R, e1 = [-Math.sin(h), -Math.cos(h), 0], e2 = [-Math.sin(v) * Math.cos(h), Math.sin(v) * Math.sin(h), Math.cos(v)], { vg, ax } = principal(a, b, e, e1, e2);
      let poly = dedupe(clipRegion(T.poly.map(([y, z]) => { const dy = y - T.P[1], dz = z - T.P[2], L = Math.hypot(dy, dz) || 1, g = 1 + OVERSIZE / L; return [T.P[1] + dy * g, T.P[2] + dz * g]; }), M.region), 1e-3);
      for (let tries = 0; tries < 40; tries++) {
        const s = { type: 'facet', id: 'r' + k, P, S0: c.slice(), Z: add(P, mul(d, L)), flat: false, di: L, vg, ax, clip: { kind: 'poly', pts3: poly.map(([y, z]) => [c[0] + M.X(y, z), c[1] + y, c[2] + z]) }, optics: { interaction: 'reflect', reflectivity: refl } };
        const C = RF.Geo.compile([s]); let ok = true;
        for (const ring of RF.Geo.outline(C, 0)) for (const p of ring) if (!RF.Geo.envInside(env, p, -1e-5) || len(sub(p, c)) < (env.keepOut || 0) + 0.2) ok = false;
        if (ok) { out.push(s); break; }
        poly = poly.map(([y, z]) => [T.P[1] + (y - T.P[1]) * 0.96, T.P[2] + (z - T.P[2]) * 0.96]);
      }
    });
    const h = M.sh, pts = []; for (let i = 0; i <= 16; i++) { const a0 = Math.asin(h.z0 / h.r), a = a0 + (Math.PI - 2 * a0) * i / 16; pts.push([c[0] + h.x, c[1] + h.r * Math.cos(a), c[2] + h.r * Math.sin(a)]); }
    if (pts.every((p) => RF.Geo.envInside(env, p, -1e-5) && len(sub(p, c)) > (env.keepOut || 0) + 0.2)) out.push({ type: 'plane', id: 'bulbshield', P: [c[0] + h.x, c[1], c[2] + h.r / 2], n: [-1, 0, 0], clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'absorb', reflectivity: 0 } });
    return out;
  }

  // ------------------------------------------------------------------ real traces correct the model
  /* One real trace of the lamp (the engine itself, so that the beam can be read with a finer kernel than tools.trace offers), judged as the bench
   * judges it. It leaves behind what the model lacks: how much light each tile really delivers (T.eff: steps between tiles shade their neighbours),
   * the remaining difference on the grid (corr), and tiles whose light hits the dish again and strays upwards (closed directions in T.vis). */
  function measure(M, G, x, input, tools, rays) {
    const surf = surfacesOf(M, x, input), all = surf.concat(input.fixed || []), sp = input.spec, sm = (tools.scene && tools.scene.sim) || {};
    const scene = { source: input.source, emitters: [], envelope: input.envelope, target: input.target, sim: Object.assign({ res: 100, autoRes: false, bounces: 3, floor: 0.01, seed: input.seed }, sm), mode: 'D' };
    const md = (tools.scene && tools.scene.modeD) || { preset: sp.preset, items: sp.items.map((i) => Object.assign({ on: true }, i)), traffic: 'RHT', conv: sp.conv, kernel: sp.kernel, step: sp.step, aimMode: sp.aim.mode, aimLine: sp.aim.line, aimScan: sp.aim.scan, aimBox: null, aimTol: 0, itemReaim: sp.aim.itemReaim };
    const g1 = { win: sp.window, step: sp.step, conv: sp.conv, distance: Infinity, centre: input.source.pos.slice() }, g2 = Object.assign({}, g1, { win: [-46, 46, -30, 27], step: 0.25 });
    const P = RF.Engine.prepare(scene, all); P.ffStreams = [g1, g2]; P.guideLearn = true;
    let n0 = Math.round(rays / 8), cx = RF.Engine.newCtx(P, n0, 0); RF.Engine.traceRange(cx, 0, n0); cx.next = n0; cx.done = true;
    while (cx.N < rays) { const n1 = cx.N, gd = RF.Engine.buildGuide(cx); cx = RF.Engine.extend(cx, Math.min(rays, 2 * n1), gd); RF.Engine.traceRange(cx, n1, cx.N); cx.next = cx.N; cx.done = true; }
    const A = RF.FarField.build(cx, g1), W = RF.FarField.build(cx, g2), ev = RF.Spec.evaluate(A, md), shift = ev.shift ? ev.shift[1] : 0;
    surf.forEach((f, i) => { if (f.id[0] !== 'r') return; const T = M.tiles[+f.id.slice(1)], out = cx.occ.out1K[i] - cx.occ.blockedK[i]; T.eff = clamp(out / T.flux, 0.6, 1.1); });
    const F = M.forward(x, [0, 0, 0], new Float64Array(G.n)), corr = new Float64Array(G.n), LK = lookups(G), pts = [];
    for (let j = 0; j < G.nv; j++) for (let i = 0; i < G.nh; i++) { const h = G.hs[i], v = G.vs[j], kv = 0.22; LK.add(h, v, 1, kv); LK.end(); pts.push([h, v, kv]); }
    const L = LK.done(), m = L.eval(F, new Float64Array(L.n)), w = sp.window;
    pts.forEach(([h, v, kv], k) => { const q = h > w[0] + 0.3 && h < w[1] - 0.3 && v > w[2] + 0.3 && v < w[3] - 0.3 ? RF.FarField.intensityAt(A, h, v, 0.22, kv) : RF.FarField.intensityAt(W, h, v, Math.abs(h) > 20 ? 0.75 : 0.4, 0.4), d = q.cd - m[k]; if (Number.isFinite(d)) corr[k] = d * Math.max(0, 1 - (1.5 * q.sd / (Math.abs(d) + 1e-9)) ** 2); if (v > 8 && corr[k] > 40) corr[k] = 40; });
    // the brightest 2 x 2 deg patch 10-25 deg up; if it is lit, find the tiles whose light bounces twice to get there
    let up = 0; for (let v = 11; v <= 24; v++) for (let h = -29; h <= 29; h++) up = Math.max(up, RF.FarField.intensityAt(W, h, v + shift, 1, 1).cd);
    let shut = 0;
    if (up > 85) {
      const Q = RF.Engine.prepare(scene, all); Q.recordExit = true; const N = 600000, c2 = RF.Engine.runSync(Q, N, 0), X = c2.ex;
      for (let k = 0; k < X.n && shut < 4000; k++) {
        if (X.b[k] < 2 || !(X.d[3 * k + 2] > 0.14)) continue; const r = RF.Engine.retrace(Q, X.i[k]), id = Q.G.metas[r.ks[0]].id; if (id[0] !== 'r' || r.length < 9) continue;
        const d = sub([r[6], r[7], r[8]], [r[3], r[4], r[5]]), [h, v] = hvOf(d[0], d[1], d[2]), T = M.tiles[+id.slice(1)]; shut++;
        for (let j = G.iv(v - 1.2); j < G.iv(v + 1.2); j++) for (let i = G.ih(h - 2.6); i < G.ih(h + 2.6); i++) T.vis[j * G.nh + i] = 0;
      }
    }
    return { surf, shift, corr, up, shut, A, md, judged: (e) => RF.Spec.evaluate(A, md, { frozen: { base: [0, e - sp.aim.line], reaim: [0, 0], note: 'model edge', cutV: e } }) };
  }

  const OPT = { mgDim: 1.7, mgMin: 1.15, mgMax: 1.15, wRow: 1.5, gT: 0.32, wCut: 1, wEdge: 1, sole: 2, wSole: 0.5, wEven: 0.004, wShade: 0.002, skyCd: 500, wGlare: 1 };
  RF.Solvers.register({
    id: 'coil-mosaic', name: 'Coil mosaic low beam', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0, help: 'keep the mirror tiles at least this far from the bulb axis' },
      { key: 'effort', label: 'Search effort', type: 'range', min: 0.1, max: 3, step: 0.1, default: 1, help: 'scales the number of search steps' },
      { key: 'tolerance', label: 'Filament tolerance (mm)', type: 'range', min: 0, max: 0.3, step: 0.05, default: 0.15, help: 'design for filaments displaced by about this much, sideways and up / down' },
    ],
    solve(input, s, tools) {
      if (!input.spec || !RF.FarField) throw new Error('coil-mosaic needs Spec mode (a beam specification)');
      const src = input.source, c = src.pos, G = makeGrid(), notes = [], its = (n) => Math.max(20, Math.round(n * s.effort)), S = { R: src.radius, L: src.length }, hole = Math.max(9, s.minDistance || 0), env = input.envelope;
      const O0 = makeObjective(input, G, 0, OPT);
      // focal length: the deepest paraboloid that fits behind the bulb, and a few shorter ones
      let fMax = 0; for (let f = 6; f < 80; f += 0.5) { const r = regionOf(env, c, f, 1); if (r && bbox(r).every((q) => Math.abs(q) > hole + 4)) fMax = f; }
      if (!fMax) throw new Error('no room for a reflector around the bulb');
      const cands = [], ln = input.spec.aim.line;
      // gradient ascent with falling steps, tiles re-seated in between
      const climb = (q, cycles, l0, l1) => { for (let i = 0; i < cycles; i++) { const a = q.opt.reseat(q.x, q.r, ln, 60, 6), b = q.opt.adam(a.x, its(300), l0 + (l1 - l0) * i / Math.max(1, cycles - 1), 0.03); q.x = b.x; q.J = b.J; tools.progress(Math.min(0.7, (prog += 0.7 / 19))); } return q; };
      let prog = 0;
      for (const f of [1, 0.88, 0.76].map((k) => fMax * k)) {
        const reg = regionOf(env, c, f, 1), polys = layout(reg, f, S, input.limits.maxFacets, hole, 0.6), M = makeModel(input, f, polys, reg, G), opt = optimiser(M, G, O0, null, { tol: 0, wShade: OPT.wShade });
        const r = rngOf(input.seed * 1000 + 77), b = opt.adam(Float64Array.from(startOf(M, r, 45, ln)), its(500), 0.4, 0.05), q = { f, M, opt, r, x: b.x, J: b.J }; cands.push(climb(q, 2, 0.4, 0.37));
      }
      cands.sort((a, b) => b.J - a.J); notes.push('focal lengths tried (mm: model score): ' + cands.map((q) => q.f.toFixed(1) + ': ' + q.J.toFixed(3)).join(', '));
      for (const q of cands.slice(0, 2)) climb(q, 6, 0.35, 0.15);
      const best = cands.slice(0, 2).sort((a, b) => b.J - a.J)[0], M = best.M; notes.push('after the long search: ' + cands.slice(0, 2).map((q) => q.f.toFixed(1) + ': ' + q.J.toFixed(3)).join(', '));
      // Now for real bulbs and real aiming: the filament displaced, the judge's edge a little off ours, the trace's own corrections.
      const line = ln, OB = [0, 0.07, -0.07].map((aim) => makeObjective(input, G, aim, Object.assign({}, OPT, { edgeOff: -aim }))), at = (corr) => optimiser(M, G, OB, corr, { tol: s.tolerance, wShade: OPT.wShade });
      let x = at(null).adam(best.x, its(600), 0.15, 0.03).x, done = null; tools.progress(0.78);
      const LR = [0.1, 0.05];
      for (let r = 0; r <= LR.length; r++) {
        const m = measure(M, G, x, input, tools, 3e6), O = at(m.corr), d = O.val(x, true), e = d.edges[d.edges.length >> 1], ev = m.judged(e);
        // the lamp's worth: the model with the trace's corrections (noise-free), less the rows the trace itself finds failing at the model's aim
        const rows = ev.rows.filter((q) => q.kind !== 'gradient' && q.kind !== 'linearity'), nf = rows.filter((q) => q.verdict === 'fail').length + (m.up > 125 ? 1 : 0), nu = rows.filter((q) => q.verdict === 'unsure').length, q = d.Jmean - 0.2 * nf - 0.03 * nu;
        notes.push('round ' + r + ': f ' + best.f.toFixed(1) + ' q ' + q.toFixed(3) + ' score ' + d.score.toFixed(3) + ' reach ' + d.reach.toFixed(3) + ' glare ' + d.glare.pen.toFixed(3) + ' fails ' + nf + ' unsure ' + nu + ' up ' + m.up.toFixed(0) + ' shut ' + m.shut + ' sky ' + d.sky.toFixed(0) + ', edge ' + (m.shift + line).toFixed(3) + ' model ' + d.edges.join('/') + ' ' + d.bad.slice(0, 4).join('; ') + (nf ? ' | ' + rows.filter((q) => q.verdict === 'fail').map((q) => q.name + ' ' + q.value.toFixed(2)).join('; ') : ''));
        if (!done || q > done.q) done = { q, surf: m.surf };
        if (r < LR.length) x = O.adam(x, its(400), LR[r], 0.012).x; tools.progress(0.78 + 0.07 * (r + 1));
      }
      if (globalThis.__SOLVER_DEV__) globalThis.__LAST__ = { f: best.f, x: Array.from(x), hole };
      return { surfaces: done.surf, notes };
    },
  });

  const API = { OPT, startOf, measure, setOversize: (v) => { OVERSIZE = v; }, makeGrid, regionOf, layout, makeModel, makeObjective, optimiser, surfacesOf, initTile, rngOf, bbox, areaCen, glareTables, glareEval };
  if (typeof globalThis !== 'undefined' && globalThis.__SOLVER_DEV__) globalThis.__SOLVER_DEV__(API);
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
