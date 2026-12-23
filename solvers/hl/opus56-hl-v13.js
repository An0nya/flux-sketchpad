/* Flux headlamp bench: opus56-hl-v13's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-hl-v13--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* edge-mosaic: a low-beam reflector for single-filament halogen bulbs, built from up to maxFacets quadric facets.
 *
 * Idea.  The beam is the SUM of the facets' patterns, and a facet's pattern moves rigidly when the facet is re-aimed.
 *   1. BASE: a paraboloid round the filament, as big as the housing allows, cut into tiles.
 *   2. FACET: each tile becomes one quadric fitted (Gauss-Newton on rays) so that the TOP EDGE of its filament image leaves
 *      at one elevation (the cut-off) all over the tile, while the light is spread sideways by a chosen half-angle.
 *   3. PATTERNS: each facet's far-field pattern is computed once per spread (quasi-random filament x facet samples).
 *   4. SEARCH: aim (h, v) and spread of every facet are chosen by coordinate descent on a fast copy of the bench score.
 *   5. CORRECT: the lamp is ray-traced; the difference (real - model) is added to the model and the search continues locally.
 * Deterministic: every random draw comes from input.seed.  Everything is measured relative to source.pos.                  */
(function () {
  'use strict';
  const RF = globalThis.RF, { V, Geo } = RF, D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const dirOf = (h, v) => { const c = Math.cos(v * D2R); return [c * Math.cos(h * D2R), -c * Math.sin(h * D2R), Math.sin(v * D2R)]; };
  function rng(seed) { let s = (seed * 2654435761 + 12345) | 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // ------------------------------------------------------------------ filament (axis +x)
  // points on the two end rims: the image's highest point always comes from one of them
  function rimPoints(src) {
    const out = [], R = src.radius, L = src.length / 2, p = src.pos;
    for (const x of [-L, L]) for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; out.push([p[0] + x, p[1] + R * Math.cos(a), p[2] + R * Math.sin(a)]); }
    return out;
  }

  // ------------------------------------------------------------------ base surface and tiles
  // paraboloid x = r^2/4f - f about the source; R(phi) = the largest radius that stays inside the housing
  const onBase = (S, f, r, p) => [S[0] + r * r / (4 * f) - f, S[1] + r * Math.cos(p), S[2] + r * Math.sin(p)];
  function rimRadius(env, S, f, p, tol) {
    let r = 0, last = 0; const m = tol;
    const ok = (q) => { for (const [a, b, c] of [[m, 0, 0], [-m, 0, 0], [0, m, 0], [0, -m, 0], [0, 0, m], [0, 0, -m]]) if (!Geo.envInside(env, [q[0] + a, q[1] + b, q[2] + c], 0)) return false; return true; };
    for (r = 1; r < 600; r += 0.5) { if (ok(onBase(S, f, r, p))) last = r; else if (r > 12) break; }
    return last;
  }
  function backDepth(env, S) { const t = Geo.envInterval(env, S, [-1, 0, 0]); return t[1]; }

  function makeTiles(input, o) {
    const { source, envelope: env } = input, S = source.pos, f = o.f, nS = o.sectors, nR = o.rings, rIn = o.rIn;
    const tiles = [], q = Math.round(nS / 4);
    // sector borders fall on 0/90/180/270 deg; o.narrow < 1 makes sectors near the horizontal plane thinner
    const phis = []; for (let k = 0; k < 4; k++) for (let i = 0; i < q; i++) { let t = i / q; t = o.warp ? (k % 2 === 0 ? Math.pow(t, 1 + o.warp) : 1 - Math.pow(1 - t, 1 + o.warp)) : t; phis.push((k + t) * Math.PI / 2); }
    phis.push(2 * Math.PI);
    // a box has corners: move the nearest border of each quadrant onto the farthest point of the outline
    if (env.shape === 'box') for (let k = 0; k < 4; k++) {
      let bp = 0, br = -1; for (let a = 3; a <= 87; a++) { const p = (k * 90 + a) * D2R, r = rimRadius(env, S, f, p, o.margin); if (r > br + 0.6) { br = r; bp = p; } }
      let m = -1; for (let i = k * q + 1; i < (k + 1) * q; i++) if (m < 0 || Math.abs(phis[i] - bp) < Math.abs(phis[m] - bp)) m = i; if (m > 0) phis[m] = bp; phis.sort((a, b) => a - b);
    }
    // flux inside a paraboloid ring of a side-emitting filament: ~ integral of sin^2(theta), theta measured from the axis
    const th = (r) => 2 * Math.atan(r / (2 * f)), F = (r) => { const t = th(r); return (t - Math.sin(2 * t) / 2); };
    const inv = (y, hi) => { let a = 0, b = hi; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (F(m) < y) a = m; else b = m; } return (a + b) / 2; };
    for (let i = 0; i < phis.length - 1; i++) {
      const a = phis[i], b = phis[i + 1], R0 = rimRadius(env, S, f, a, o.margin), R1 = rimRadius(env, S, f, b, o.margin);
      if (Math.min(R0, R1) < rIn + 6) continue;
      const edge = (R, k) => { const s = k / nR, y = F(rIn) + (F(R) - F(rIn)) * s; const eq = inv(y, R), lin = rIn + (R - rIn) * s; return o.mix * eq + (1 - o.mix) * lin; };
      for (let k = 0; k < nR; k++) {
        const c = [[edge(R0, k), a], [edge(R0, k + 1), a], [edge(R1, k + 1), b], [edge(R1, k), b]].map(([r, p]) => onBase(S, f, r, p));
        const rm = (edge(R0, k) + edge(R0, k + 1) + edge(R1, k) + edge(R1, k + 1)) / 4;
        tiles.push({ c, P: onBase(S, f, rm * Math.cos((b - a) / 4), (a + b) / 2), phi: (a + b) / 2, r: rm });
      }
    }
    return tiles;
  }

  // ------------------------------------------------------------------ one facet: a quadric fitted to rays
  // local quadric q = [xx, yy, zz, xy, xz, yz, bx, by], F = x.Ax + b.x with bz = -1 (surface z(x, y) through P)
  function sagOf(q, x, y) {
    const a = q[2], b = 2 * (q[4] * x + q[5] * y) - 1, c = q[0] * x * x + q[1] * y * y + 2 * q[3] * x * y + q[6] * x + q[7] * y;
    if (Math.abs(a) < 1e-14) return -c / b;
    const d = b * b - 4 * a * c; if (d < 0) return NaN; const s = -0.5 * (b + (b >= 0 ? Math.sqrt(d) : -Math.sqrt(d))); return c / s;
  }
  function gradOf(q, x, y, z, g) { g[0] = 2 * (q[0] * x + q[3] * y + q[4] * z) + q[6]; g[1] = 2 * (q[3] * x + q[1] * y + q[5] * z) + q[7]; g[2] = 2 * (q[4] * x + q[5] * y + q[2] * z) - 1; }
  function solveN(A, b) {
    const n = b.length; for (let i = 0; i < n; i++) {
      let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k; [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let k = i + 1; k < n; k++) { const m = A[k][i] / A[i][i]; for (let j = i; j < n; j++) A[k][j] -= m * A[i][j]; b[k] -= m * b[i]; }
    }
    for (let i = n - 1; i >= 0; i--) { for (let j = i + 1; j < n; j++) b[i] -= A[i][j] * b[j]; b[i] /= A[i][i]; } return b;
  }
  /* tile, aim (h, vTop: elevation of the image's top edge), spread w (half-angle, deg; sign: + converging, - diverging) */
  function makeFacet(tile, src, rim, h, vTop, w, id, refl) {
    const P = tile.P, aim = dirOf(h, vTop), Z = V.add(P, V.mul(aim, 1e5));
    // the filament point whose reflection leaves highest, for a mirror with normal n at X
    const crit = (X, n) => {
      let best = -9, S = null;
      for (const s of rim) { const dx = X[0] - s[0], dy = X[1] - s[1], dz = X[2] - s[2], k = 2 * (dx * n[0] + dy * n[1] + dz * n[2]), v = (dz - k * n[2]) / Math.hypot(dx, dy, dz); if (v > best) { best = v; S = s; } }
      return S;
    };
    let S0 = src.pos, n = V.norm(V.add(V.norm(V.sub(S0, P)), aim));
    for (let i = 0; i < 3; i++) { S0 = crit(P, n); n = V.norm(V.add(V.norm(V.sub(S0, P)), aim)); }
    const side = [-Math.sin(h * D2R), -Math.cos(h * D2R), 0];                       // beam's horizontal "right"
    let hy = 0; for (const c of tile.c) hy = Math.max(hy, Math.abs(V.dot(V.sub(c, P), side)));
    const fq = Geo.facetQuadric2(P, S0, Z, [w * D2R / hy, 0], side);
    const ex = V.inPlane(n, [0, 0, 1]), ey = V.cross(n, ex), M = RF.M3.congruent(fq.A, ex, ey, n), bz = -V.dot(fq.b, n);
    const q = [M[0] / bz, M[4] / bz, M[8] / bz, M[1] / bz, M[2] / bz, M[5] / bz, V.dot(fq.b, ex) / bz, V.dot(fq.b, ey) / bz];
    const c2 = tile.c.map((c) => { const d = V.sub(c, P); return [V.dot(d, ex), V.dot(d, ey)]; });
    const pts = []; const N = 5;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const s = (i + 0.5) / N, t = (j + 0.5) / N, B = [(1 - s) * (1 - t), s * (1 - t), s * t, (1 - s) * t]; pts.push([0, 1].map((k) => B.reduce((a, b, m) => a + b * c2[m][k], 0))); }
    const g = [0, 0, 0], world = (x, y, z) => [P[0] + ex[0] * x + ey[0] * y + n[0] * z, P[1] + ex[1] * x + ey[1] * y + n[1] * z, P[2] + ex[2] * x + ey[2] * y + n[2] * z];
    const hit = (Q, x, y) => { const z = sagOf(Q, x, y); if (!isFinite(z)) return null; gradOf(Q, x, y, z, g); const l = -1 / Math.hypot(g[0], g[1], g[2]); return { X: world(x, y, z), n: [0, 1, 2].map((k) => l * (g[0] * ex[k] + g[1] * ey[k] + g[2] * n[k])) }; };
    const WH = 0.12;
    const resid = (Q, Ss) => {
      const r = [];
      for (let i = 0; i < pts.length; i++) {
        const H = hit(Q, pts[i][0], pts[i][1]); if (!H) return null;
        const s = Ss[i] || (Ss[i] = crit(H.X, H.n)), d = V.norm(V.sub(H.X, s)), k = 2 * V.dot(d, H.n), o = [d[0] - k * H.n[0], d[1] - k * H.n[1], d[2] - k * H.n[2]];
        const off = (H.X[0] - P[0]) * side[0] + (H.X[1] - P[1]) * side[1];
        r.push(Math.asin(clamp(o[2], -1, 1)) * R2D - vTop, WH * (Math.atan2(-o[1], o[0]) * R2D - h + w * off / hy));
      }
      return r;
    };
    const sc = [1e-4, 1e-4, 1e-4, 1e-4, 1e-4, 1e-4, 1e-3, 1e-3];
    let cost = Infinity, best = q.slice(), cur = q.slice();
    for (let it = 0; it < 7; it++) {
      const Ss = [], r0 = resid(cur, Ss); if (!r0) break; const c0 = r0.reduce((a, x) => a + x * x, 0);
      if (c0 < cost) { cost = c0; best = cur.slice(); } else if (it > 3) break;
      const J = []; let bad = false;
      for (let k = 0; k < 8; k++) { const Q = cur.slice(); Q[k] += sc[k] * 0.1; const r = resid(Q, Ss); if (!r) { bad = true; break; } J.push(r.map((x, i) => (x - r0[i]) / 0.1)); }
      if (bad) break;
      const A = [], b = []; for (let i = 0; i < 8; i++) { A.push(J.map((c) => c.reduce((a, x, m) => a + x * J[i][m], 0))); b.push(-J[i].reduce((a, x, m) => a + x * r0[m], 0)); }
      const tr = A.reduce((a, row, i) => a + row[i], 0); for (let i = 0; i < 8; i++) A[i][i] += 1e-7 * tr + 1e-12;
      const dx = solveN(A, b); if (!dx.every(Number.isFinite)) break;
      cur = cur.map((x, i) => x + dx[i] * sc[i]);
    }
    const Q = best;
    const surf = { type: 'quad', id, P: P.slice(), n, ref: [0, 0, 1], clip: { kind: 'poly', pts3: tile.c.map((c) => c.slice()) }, front: 1, quadric: { A: [Q[0], Q[1], Q[2], Q[3], Q[4], Q[5]], b: [Q[6], Q[7], -1] }, optics: { interaction: 'reflect', reflectivity: refl } };
    return { surf, Q, ex, ey, n, P, c2, rms: Math.sqrt(cost / pts.length), hit };
  }


  // a facet bulges off the base surface: pull its tile toward the bulb until the real patch is inside the housing and clear of it
  function fits(surf, env, S, keep) {
    const G = Geo.compile([surf]); let ok = true;
    for (const poly of Geo.outline(G, 0)) { const c = [0, 0, 0]; for (const p of poly) { for (let k = 0; k < 3; k++) c[k] += p[k] / poly.length; if (!Geo.envInside(env, p, -2e-3)) ok = false; if (V.dist(p, S) < keep + 0.5) ok = false; } if (V.dist(c, S) < keep + 0.5) ok = false; }
    return ok;
  }
  function placeFacet(tile, env, keep, src, rim, h, v, w, id, refl) {
    let F = makeFacet(tile, src, rim, h, v, w, id, refl);
    for (let k = 0; k < 40 && !fits(F.surf, env, src.pos, keep); k++) { const pull = (X) => src.pos.map((s, i) => s + (X[i] - s) * 0.99); tile.c = tile.c.map(pull); tile.P = pull(tile.P); F = makeFacet(tile, src, rim, h, v, w, id, refl); }
    return F;
  }

  // ------------------------------------------------------------------ far-field grid: H -30..30 x 0.125, V -15..15 x 0.05 (deg)
  const H0 = -30, DH = 0.125, NH = 480, V0 = -15, DV = 0.05, NV = 600;
  const hBin = (h) => Math.round((h - H0) / DH), vBin = (v) => Math.round((v - V0) / DV);

  /* one facet's pattern: quasi-random (facet point, filament point) pairs, weighted by the exact flux between them.
   * Returns a cropped summed-area table (lm) with its origin on the global grid. */
  function pattern(F, src, refl, disc, N) {
    const S = src.pos, R = src.radius, L = src.length, skin = 2 * Math.PI * R * (L + R), lum = src.power / (Math.PI * skin), pSide = 0.85;
    const hs = new Float64Array(N), vs = new Float64Array(N), es = new Float64Array(N); let n = 0;
    // the tile as two triangles: a uniform point by area
    const c = F.c2, tri = (a, b, d) => Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1])) / 2, A1 = tri(c[0], c[1], c[2]), A2 = tri(c[0], c[2], c[3]), area = A1 + A2, f1 = A1 / area;
    const g = [0, 0, 0], { P, ex, ey, n: nz, Q } = F, toF = Math.atan2(P[2] - S[2], P[1] - S[1]);
    let a1 = 0.5, a2 = 0.5, a3 = 0.5, a4 = 0.5;
    for (let i = 0; i < N; i++) {
      a1 = (a1 + 0.8566748838545029) % 1; a2 = (a2 + 0.7338918566271260) % 1; a3 = (a3 + 0.6287067210378087) % 1; a4 = (a4 + 0.5385972572236101) % 1;
      let u = a1, T; if (u < f1) { u /= f1; T = [c[0], c[1], c[2]]; } else { u = (u - f1) / (1 - f1); T = [c[0], c[2], c[3]]; }
      const r = Math.sqrt(u), w1 = 1 - r, w2 = r * (1 - a2), w3 = r * a2, x = w1 * T[0][0] + w2 * T[1][0] + w3 * T[2][0], y = w1 * T[0][1] + w2 * T[1][1] + w3 * T[2][1];
      const z = sagOf(Q, x, y); if (!(z === z)) continue; gradOf(Q, x, y, z, g); const gl = Math.hypot(g[0], g[1], g[2]), k0 = -1 / gl;
      const Xx = P[0] + ex[0] * x + ey[0] * y + nz[0] * z, Xy = P[1] + ex[1] * x + ey[1] * y + nz[1] * z, Xz = P[2] + ex[2] * x + ey[2] * y + nz[2] * z;
      const nx = k0 * (g[0] * ex[0] + g[1] * ey[0] + g[2] * nz[0]), ny = k0 * (g[0] * ex[1] + g[1] * ey[1] + g[2] * nz[1]), nn = k0 * (g[0] * ex[2] + g[1] * ey[2] + g[2] * nz[2]);
      // filament point: the half of the side that faces the tile, or the end cap on the tile's side
      let sx, sy, sz, mx, my, mz, wS;
      if (a3 < pSide) { const a = toF + Math.PI * (a3 / pSide - 0.5); mx = 0; my = Math.cos(a); mz = Math.sin(a); sx = S[0] + (a4 - 0.5) * L; sy = S[1] + R * my; sz = S[2] + R * mz; wS = Math.PI * R * L / pSide; }
      else { const sg = Xx > S[0] ? 1 : -1, rr = R * Math.sqrt((a3 - pSide) / (1 - pSide)), a = 2 * Math.PI * a4; mx = sg; my = 0; mz = 0; sx = S[0] + sg * L / 2; sy = S[1] + rr * Math.cos(a); sz = S[2] + rr * Math.sin(a); wS = Math.PI * R * R / (1 - pSide); }
      let dx = Xx - sx, dy = Xy - sy, dz = Xz - sz; const d = Math.hypot(dx, dy, dz); dx /= d; dy /= d; dz /= d;
      const cs = dx * mx + dy * my + dz * mz, cf = -(dx * nx + dy * ny + dz * nn); if (cs <= 0 || cf <= 0) continue;
      const ox = dx + 2 * cf * nx, oy = dy + 2 * cf * ny, oz = dz + 2 * cf * nn; if (ox <= 0) continue;
      if (disc) {                                                  // the bulb's black cap, on the way out and on the way back
        let t = (disc.x - Xx) / ox; if (t > 0 && Math.hypot(Xy + t * oy - disc.y, Xz + t * oz - disc.z) < disc.r) continue;
        if (Xx > disc.x) { t = (disc.x - sx) / dx; if (Math.hypot(sy + t * dy - disc.y, sz + t * dz - disc.z) < disc.r) continue; }
      }
      hs[n] = Math.atan2(-oy, ox) * R2D; vs[n] = Math.asin(oz) * R2D; es[n] = lum * refl * cs * cf / (d * d) * wS * area * gl / Math.abs(g[2]) / N; n++;
    }
    let i0 = NH, i1 = 0, j0 = NV, j1 = 0;
    const I = new Int32Array(n), J = new Int32Array(n);
    for (let k = 0; k < n; k++) { const i = Math.floor((hs[k] - H0) / DH), j = Math.floor((vs[k] - V0) / DV); I[k] = i; J[k] = j; if (i < -60 || i >= NH + 60 || j < -100 || j >= NV + 100) { es[k] = 0; continue; } if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
    const ni = Math.max(1, i1 - i0 + 1), nj = Math.max(1, j1 - j0 + 1), W = ni + 1, sat = new Float32Array(W * (nj + 1)), cell = new Float32Array(ni * nj); let lm = 0;
    for (let k = 0; k < n; k++) if (es[k] > 0) { cell[(J[k] - j0) * ni + I[k] - i0] += es[k]; lm += es[k]; }
    for (let j = 0; j < nj; j++) { let row = 0; for (let i = 0; i < ni; i++) { row += cell[j * ni + i]; sat[(j + 1) * W + i + 1] = sat[j * W + i + 1] + row; } }
    return { i0, j0, ni, nj, sat, lm };
  }

  // ------------------------------------------------------------------ the score as readings of the beam
  /* Every term of the bench score is a function of light in boxes of the far field.  Reading i = a box; it adds weight x lm
   * to slot[i].  The slots (state vector) are linear in the light, so facets add and subtract; the score is computed from them. */
  function makeMeter(input, reShare) {
    const rd = [], items = []; let nSlot = 0;
    const slot = () => nSlot++;
    const omega = (i0, i1, j0, j1) => (i1 - i0) * DH * D2R * (Math.sin((V0 + j1 * DV) * D2R) - Math.sin((V0 + j0 * DV) * D2R));
    const box = (i0, i1, j0, j1, s, w) => rd.push([clamp(i0, 0, NH), clamp(i1, 0, NH), clamp(j0, 0, NV), clamp(j1, 0, NV), s, w]);
    const cd = (h, v, kh, kv, s, w) => {                             // w x intensity (cd) averaged over a box
      const i0 = hBin(h - kh), i1 = Math.max(i0 + 1, hBin(h + kh)), j0 = vBin(v - kv), j1 = Math.max(j0 + 1, vBin(v + kv));
      box(i0, i1, j0, j1, s, (w === undefined ? 1 : w) / omega(i0, i1, j0, j1));
    };
    const spec = input.spec, K = spec.kernel || 0.229, re = ((spec.aim && spec.aim.itemReaim) || 0) * (reShare || 1);   // plan with less than the allowed 1/4 deg: the cut-off is so steep that 0.02 deg decides a row
    const S13 = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, 0.7071], [-0.7071, -0.7071], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].map(([a, b]) => [a * re, b * re]);
    const cuts = [];
    for (const it of spec.items) {
      const sup = /^sup-/.test(it.id || '') || /\(bench\)/.test(it.name || '');
      if (it.kind === 'point' || it.kind === 'zone') {
        let pts = [[it.h, it.v]], sh = S13;
        if (it.kind === 'zone') {
          const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]), h0 = Math.min(...hs), h1 = Math.max(...hs), v0 = Math.min(...vs), v1 = Math.max(...vs), nh = Math.max(2, Math.ceil((h1 - h0) / 0.25) + 1), nv = v1 - v0 < 0.3 ? 1 : Math.ceil((v1 - v0) / 0.5) + 1;
          pts = []; for (let a = 0; a < nv; a++) for (let b = 0; b < nh; b++) pts.push([h0 + (h1 - h0) * b / (nh - 1), nv === 1 ? (v0 + v1) / 2 : v0 + (v1 - v0) * a / (nv - 1)]);
          if (!(it.min > 0)) sh = v0 > 9 ? [[0, 0]] : [[0, 0], [0, re], [0, re / 2]];
        }
        // rows above the cut-off sit next to a very steep edge: they must also hold with the beam 0.05 deg higher or lower
        if (Math.max(it.min || 0, it.max || 0) < 2800 && !(it.v < -0.5)) { const v0 = Math.min(...pts.map((p) => p[1])); if (v0 < 9) pts = pts.flatMap(([h, v]) => [[h, v - 0.05], [h, v + 0.05]]); }
        const at = sh.map(([dh, dv]) => { const s0 = nSlot; for (const [h, v] of pts) cd(h + dh, v + dv, K, K, slot()); return s0; });
        items.push({ name: it.name, sup, min: it.min > 0 ? it.min : 0, max: it.max > 0 ? it.max : 0, at, n: pts.length });
      } else if (it.kind === 'gradient' || it.kind === 'linearity') cuts.push(it);
    }
    // cut-off scans: 1.5, 2.5, 3.5 L (the gradient row reads the middle one)
    const lin = cuts.find((c) => c.kind === 'linearity'), gr = cuts.find((c) => c.kind === 'gradient'), hsC = lin ? lin.hs : gr ? [gr.h] : [];
    const cv0 = (lin || gr || { v0: -1.9 }).v0, cv1 = (lin || gr || { v1: 1.1 }).v1, nC = Math.round((cv1 - cv0) / DV) + 1;
    const scans = hsC.map((h) => { const s0 = nSlot; for (let q = 0; q < nC; q++) cd(h, cv0 + q * DV, 0.25, 0.05, slot()); return s0; });
    const midC = Math.floor(hsC.length / 2);
    // road: 5 lux reach on six roads (IIHS), lamps 0.65 m up, +-0.7 m
    const lampR = [[0, 0.7, 0.65], [0, -0.7, 0.65]];
    const lux = (p, face, s, w) => { for (const l of lampR) { const d = [p[0] - l[0], p[1] - l[1], p[2] - l[2]], r = Math.hypot(d[0], d[1], d[2]), c = face === 'up' ? -d[2] / r : (d[0] * face[0] + d[1] * face[1]) / r; if (c > 0) cd(Math.atan2(-d[1], d[0]) * R2D, Math.asin(d[2] / r) * R2D, 0.2, 0.2, s, (w || 1) * c / (r * r)); } };
    const roads = [];
    const stations = (a, b) => { const o = []; for (let x = a; x < b + 2.5; x += x < 30 ? 2.5 : 1.25) o.push(x); return o; };
    const addRoad = (name, xs, pts, map, w) => roads.push({ name, xs, w, map, edges: pts.map((f) => { const s0 = nSlot; for (const x of xs) { const [p, face] = f(x); lux(p, face, slot()); } return s0; }) });
    addRoad('R', stations(10, 140), [(x) => [[x, -1.65, 0.25], [1, 0]]], [50, 70, 140], 0.2);
    addRoad('L', stations(15, 70), [(x) => [[x, 4.95, 0.25], [1, 0]]], [40, 50, 70], 0.2);
    for (const [R, sg, map] of [[250, -1, [40, 50, 70]], [250, 1, [40, 50, 70]], [150, -1, [40, 45, 60]], [150, 1, [40, 45, 60]]])
      addRoad(R + (sg < 0 ? 'r' : 'l'), stations(10, map[2]), [-1, 1].map((side) => (x) => { const a = x / R, t = [Math.cos(a), sg * Math.sin(a)]; return [[R * Math.sin(a) - side * 1.65 * t[1], sg * R * (1 - Math.cos(a)) + side * 1.65 * t[0], 0.25], t]; }), map, 0.15);
    // uniformity: mean ground lux over a 3.6 m lane at 10..100 m
    const uni0 = nSlot, nU = 19; for (let k = 0; k < nU; k++) { const s = slot(); for (let j = 0; j < 19; j++) lux([10 + 5 * k, -1.8 + 0.2 * j, 0], 'up', s, 1 / 19); }
    // glare: veiling luminance at the oncoming driver's eye, one slot per time step
    const dt = 0.25, Vg = 2 * 50 / 3.6, nG = Math.floor(500 / (Vg * dt)) + 1, gl0 = nSlot;
    for (let k = 0; k < nG; k++) { const s = slot(), gap = 500 - Vg * dt * k; for (const b of [-0.62, 0.62]) { const fx = gap + 2, ly = 3.6 + b - 0.37, up = 0.52, r = Math.hypot(fx, ly, up), th = Math.max(1, Math.acos(fx / r) * R2D); cd(-Math.atan2(ly, fx) * R2D, Math.asin(up / r) * R2D, 0.2, 0.2, s, 10 * fx / r / (r * r) / (th * th)); } }
    // lumens: spec window, the beam-quality grid (+-30 x -15..5) and its part below 4 D
    const win = spec.window, lmW = slot(), lmA = slot(), lmF = slot(), lmU = slot(); box(0, NH, vBin(1), NV, lmU, 1);
    box(hBin(win[0]), hBin(win[1]), vBin(win[2]), vBin(win[3]), lmW, 1); box(0, NH, 0, vBin(5), lmA, 1); box(0, NH, 0, vBin(-4) - 1, lmF, 1);
    const pk0 = nSlot; for (let h = -3; h <= 5; h += 0.5) for (let v = -2; v <= 0; v += 0.25) cd(h, v, K, K, slot()); const nPk = nSlot - pk0;

    const nR = rd.length, I0 = Int32Array.from(rd, (r) => r[0]), I1 = Int32Array.from(rd, (r) => r[1]), J0 = Int32Array.from(rd, (r) => r[2]), J1 = Int32Array.from(rd, (r) => r[3]), SL = Int32Array.from(rd, (r) => r[4]), WT = Float64Array.from(rd, (r) => r[5]);
    // state += sign x (pattern shifted by si, sj bins)
    function add(p, si, sj, out, sign) {
      const { sat, ni, nj } = p, W = ni + 1, oi = p.i0 + si, oj = p.j0 + sj, ie = oi + ni, je = oj + nj;
      for (let k = 0; k < nR; k++) {
        let a = J0[k], b = J1[k]; if (b <= oj || a >= je) continue; let c = I0[k], d = I1[k]; if (d <= oi || c >= ie) continue;
        a = a > oj ? a - oj : 0; b = b < je ? b - oj : nj; c = c > oi ? c - oi : 0; d = d < ie ? d - oi : ni;
        out[SL[k]] += sign * WT[k] * (sat[b * W + d] - sat[a * W + d] - sat[b * W + c] + sat[a * W + c]);
      }
    }
    const lg = Math.log10, ys = new Float64Array(nC), yr = new Float64Array(nC), sup = new Float64Array(nC + 1);
    const gw = [Math.exp(-0.5), 1, Math.exp(-0.5)], gw2 = [Math.exp(-4.5), Math.exp(-2), Math.exp(-0.5), 1, Math.exp(-0.5), Math.exp(-2), Math.exp(-4.5)];
    // the judge's edge finder on one scan: smooth log profile, steepest 0.1 deg step with darkness above it
    function edge(s, s0) {
      let top = 0; for (let q = 0; q < nC; q++) { const x = s[s0 + q]; yr[q] = lg(x > 1 ? x : 1); if (x > top) top = x; }
      for (let q = 0; q < nC; q++) { let a = 0, w = 0; for (let k = -3; k <= 3; k++) { const p = q + k; if (p < 0 || p >= nC) continue; a += gw2[k + 3] * yr[p]; w += gw2[k + 3]; } ys[q] = a / w; }
      sup[nC] = -9; for (let q = nC - 1; q >= 0; q--) sup[q] = Math.max(sup[q + 1], ys[q]);
      const lt = lg(0.02 * top + 1); let b = -1, bg = -9, second = -9;
      for (let q = 0; q + 2 < nC; q++) { if (ys[q] < lt) continue; if (sup[Math.min(nC, q + 12)] > ys[q] - 0.602) continue; const g = ys[q] - ys[q + 2]; if (g > bg) { bg = g; b = q; } }
      if (b < 0) return { v: NaN, g: 0, tie: 1 };
      for (let q = 0; q + 2 < nC; q++) { if (Math.abs(q - b) < 3 || ys[q] < lt || sup[Math.min(nC, q + 12)] > ys[q] - 0.602) continue; const g = ys[q] - ys[q + 2]; if (g > second) second = g; }
      let off = 0; if (b > 0 && b + 3 < nC) { const g0 = ys[b - 1] - ys[b + 1], g2 = ys[b + 1] - ys[b + 3], den = g0 - 2 * bg + g2; if (den < 0) off = clamp(0.5 * (g0 - g2) / den, -0.5, 0.5); }
      return { v: cv0 + (b + off) * DV + 0.05, g: yr[b] - yr[b + 2], tie: Math.max(0, 1 - (bg - second) / 0.04) };
    }
    const reachF = (d, [fl, base, ceil]) => (!(d > 0) ? 0.6 : d < fl ? 0.6 + 0.15 * d / fl : d < base ? 0.75 + 0.25 * (d - fl) / (base - fl) : d < ceil ? 1 + 0.5 * (d - base) / (ceil - base) : 1.5);
    /* o.m = safety margin on every bound, o.shape = weight of the gap-filling hint on the reach lines, o.soft: failed rows
     * cost in proportion to how far off they are (search) instead of a flat 20 % (o.hard: as graded) */
    function score(s, o, info) {
      const m = o.m, lx = 5 * (1 + 0.6 * m); let reach = 0, hint = 0;
      for (const r of roads) {
        let d = Infinity, hs = 0, hn = 0;
        for (const s0 of r.edges) {
          let de = -1; const xs = r.xs, n = xs.length;
          for (let k = 0; k < n; k++) { const L = s[s0 + k]; if (L < lx && de < 0) { if (k === 0) de = 0; else { const a = s[s0 + k - 1]; de = xs[k - 1] + (xs[k] - xs[k - 1]) * (a - lx) / Math.max(1e-9, a - L); } } hs += L < lx ? (L > 0 ? L / lx : 0) : 1; hn++; }
          if (de < 0) de = xs[n - 1]; if (de < d) d = de;
        }
        reach += r.w * reachF(d, r.map); hint += r.w * hs / hn; if (info) info['d' + r.name] = d;
      }
      let mx = 0, mn = Infinity; for (let k = 0; k < nU; k++) { const e = s[uni0 + k]; if (e > mx) mx = e; if (e < mn) mn = e; } if (mn < 0.001) mn = 0.001;
      const L = mx < 0.01 ? 5 : lg(mx / mn), uni = clamp(0.25 * (2.5 - L) / 2.5, -0.1, 0.25);
      const sh = s[lmF] / Math.max(1e-9, s[lmA]), b4 = sh <= 0.05 ? 0.1 : sh <= 0.15 ? 0.1 * (0.15 - sh) / 0.1 : -0.25 * (sh - 0.15) / 0.85;
      let pk = 0; for (let k = 0; k < nPk; k++) if (s[pk0 + k] > pk) pk = s[pk0 + k]; const pkT = clamp(0.05 * (pk - 30000) / 30000, 0, 0.05), otf = 0.7 + 2 / 3 * s[lmW] / input.source.power;
      let F = 0, FS = 0; const bad = [];
      for (const it of items) {
        let best = 9; const lo = it.min * (1 + (it.min < 150 ? 10 : it.min < 2500 ? 4 : 1) * m), hi = it.max * (1 - 5 * m);   // dim rows are the noisy ones: more room
        for (const s0 of it.at) {
          let p = 0, a = Infinity, b = 0; for (let k = 0; k < it.n; k++) { const x = s[s0 + k]; if (x < a) a = x; if (x > b) b = x; }
          if (lo > 0 && a < lo) { const e = 1 - a / lo; p += o.hard ? 1 : 0.3 * Math.min(1, e / 0.05) + 1.2 * e; }
          if (hi > 0 && b > hi) { const e = 1 - hi / b; p += o.hard ? 1 : 0.3 * Math.min(1, e / 0.05) + Math.min(2, Math.log2(b / hi)); }
          if (p < best) { best = p; if (p === 0) break; }
        }
        if (best > 0) { if (it.sup) FS += best; else F += best; if (info) bad.push(it.name + ' ' + best.toFixed(2)); }
      }
      if (scans.length) {
        const e = scans.map((s0) => edge(s, s0)), c = e[midC]; let p = 0;
        if (gr) { const need = gr.min * (o.hard ? 1 : 1.35); if (!(c.g >= need)) p += o.hard ? 1 : 0.3 + 0.7 * clamp((need - c.g) / need, 0, 1); }
        let sp = 0; for (const q of e) { const x = Math.abs(q.v - c.v); if (!(x <= sp)) sp = x === x ? x : 9; }
        const lim = lin ? lin.max * (o.hard ? 1 : 0.6) : 9; if (sp > lim) p += o.hard ? 1 : clamp((sp - lim) / 0.2, 0, 1) * 0.8 + 0.2;
        if (!o.hard) p += 0.25 * Math.max(...e.map((q) => q.tie));          // two near-equal steps read as a coin toss
        F += p; if (info) { info.cut = e.map((q) => q.v.toFixed(2) + '/' + q.g.toFixed(2)).join(' '); if (p) bad.push('cut ' + p.toFixed(2)); }
      }
      let l2 = 0, dose = 0, first = true; const aD = 1 - Math.exp(-dt / 0.4), aU = 1 - Math.exp(-dt / 3);
      for (let k = 0; k < nG; k++) { const v = s[gl0 + k], t = Math.log2(1 + (v > 0 ? v : 0) / 5); if (first) { l2 = t; first = false; } else l2 += (t - l2) * (t > l2 ? aD : aU); dose += l2 * dt; }
      dose += l2 * 3 * (1 - Math.exp(-8 / 3)); const gp = Math.min(1, Math.pow(Math.max(0, dose - 1) / 31, 1.35));
      const comp = o.hard ? Math.max(0, 1 - 0.2 * F) : F < 2.5 ? 1 - 0.2 * F : 0.5 * Math.exp(-(F - 2.5) * 0.4), sup1 = o.hard ? Math.max(0, 1 - 0.1 * FS) : Math.max(0.2, 1 - 0.1 * FS);
      // not scored by the bench: light above 1 U beyond what the sign points need is kept to 2.5 % of the bulb (see ROADBLOCKS.md)
      const sky = o.hard || info ? 1 : 1 - Math.max(0, s[lmU] / input.source.power - 0.025) * 3;
      const total = sky * (reach + o.shape * hint) * (1 + uni + b4 + pkT) * otf * comp * sup1 * (1 - gp);
      if (info) Object.assign(info, { up: s[lmU], free: reach * (1 + uni + b4 + pkT) * otf * (1 - gp), score: total, reach, uni, b4, pk, otf, F, FS, dose, bad });
      return total;
    }
    return { n: () => nSlot, add, score, nR };
  }

  // ------------------------------------------------------------------ ray trace on the same grid (the app's engine, guided)
  function traceState(input, surfaces, meter, rays, seed) {
    const scene = { source: input.source, target: input.target, envelope: input.envelope, sim: { rays, res: 10, autoRes: false, bounces: input.limits.bounces || 3, floor: 0.01, seed } };
    const P = RF.Engine.prepare(scene, surfaces.concat(input.fixed || [])); P.res = 10;
    P.ffStreams = [{ win: [H0, H0 + NH * DH, V0, V0 + NV * DV], step: DV, conv: 'A', distance: Infinity, centre: input.source.pos.slice() }]; P.guideLearn = true;
    const n0 = Math.max(50000, Math.floor(rays / 4)); let c = RF.Engine.newCtx(P, n0, 0); RF.Engine.traceRange(c, 0, n0); c.next = n0; c.done = true;
    while (c.N < rays) { const n1 = c.N, g = RF.Engine.buildGuide(c); c = RF.Engine.extend(c, Math.min(rays, 2 * n1), g); RF.Engine.traceRange(c, n1, c.N); c.next = c.N; c.done = true; }
    const S = c.ff[0], ratio = Math.round(DH / DV * 2) / 2, W = NH + 1, sat = new Float64Array(W * (NV + 1));
    // the engine's grid has square 0.05 deg bins: split them onto the 0.125 deg columns
    for (let j = 0; j < NV; j++) { let row = 0; for (let i = 0; i < NH; i++) { const a = i * ratio, b = a + ratio; let e = 0; for (let k = Math.floor(a); k < b; k++) e += S.E[j * S.nh + k] * (Math.min(b, k + 1) - Math.max(a, k)); row += e; sat[(j + 1) * W + i + 1] = sat[j * W + i + 1] + row; } }
    const st = new Float64Array(meter.n()); meter.add({ i0: 0, j0: 0, ni: NH, nj: NV, sat }, 0, 0, st, 1);
    // the app's own judge on this trace: expected failed rows (regulation, bench) for picking between designs
    let F = 0, FS = 0; const bad = [];
    try {
      const sp = input.spec, md = { items: sp.items, traffic: 'RHT', conv: sp.conv || 'A', kernel: sp.kernel, itemReaim: sp.aim && sp.aim.itemReaim, aimMode: 'design', aimLine: sp.aim && Number.isFinite(sp.aim.line) ? sp.aim.line : -0.4 };
      for (const r of RF.Spec.evaluate(RF.FarField.build(c, P.ffStreams[0]), md).rows) {
        const cut = r.kind === 'gradient' || r.kind === 'linearity', p = r.verdict === 'fail' ? 1 : r.verdict === 'pass' ? 0 : cut ? (Number.isFinite(r.failFrac) ? r.failFrac : 0.5) : clamp(0.5 + (r.isMin ? r.bound - r.value : r.value - r.bound) / (4 * r.sd), 0, 1);
        if (/^sup-/.test(r.id || '')) FS += p; else F += p; if (p > 0.02) bad.push(r.name + ' ' + (+r.value).toFixed(r.bound < 1 ? 2 : 0) + (r.isMin ? '<' : '>') + r.bound + ' p' + p.toFixed(2));
      }
    } catch (e) { F = NaN; }
    return { st, F, FS, bad };
  }

  // ------------------------------------------------------------------ search
  const WS = [0, 1, 2, 3.5, 5, 7, 9.5, 12.5];
  function run(input, o, log) {
    log = log || (() => {}); const T0 = Date.now(), src = input.source, env = input.envelope, keep = env.keepOut || 0, refl = input.limits.reflectivity, rim = rimPoints(src), rand = rng((input.seed | 0) + 77);
    const fx = (input.fixed || []).find((s) => s.clip && s.clip.kind === 'disc'), disc = fx ? { x: fx.P[0], y: fx.P[1], z: fx.P[2], r: fx.clip.r } : null;
    const f = o.f || Math.max(keep + 1.5, Math.min(o.fMax, (backDepth(env, src.pos) - o.margin - 0.3) * o.fk));
    const nMax = Math.min(100, input.limits.maxFacets), rings = nMax >= 80 ? o.rings : nMax >= 40 ? 4 : nMax >= 16 ? 2 : 1, sectors = nMax === 100 ? o.sectors : Math.max(4, 4 * Math.floor(nMax / rings / 4));
    const tiles = makeTiles(input, Object.assign({ f }, o, { rings, sectors })).slice(0, nMax), nT = tiles.length, M = makeMeter(input, o.re), nS = M.n();
    if (!nT) { log('no tile fits this housing at f ' + f.toFixed(1)); return { surfaces: [], score: -1 }; }
    const lib = tiles.map((t, i) => WS.map((w) => pattern(makeFacet(t, src, rim, 0, 0, -w, 'x', refl), src, refl, disc, o.nPat)));
    // a facet's state: aim (h, v), spread index w, and the pattern table it reads (computed at aim hr, vr)
    const cur = tiles.map((t, i) => ({ h: 0, v: -0.1, w: 4 })), ref = tiles.map(() => ({ h: 0, v: 0 }));
    const C = tiles.map(() => new Float64Array(nS)), s = new Float64Array(nS), corr = new Float64Array(nS), base = new Float64Array(nS), tmp = new Float64Array(nS);
    const sh = (x, r) => Math.round((x - r) / DH), sv = (x, r) => Math.round((x - r) / DV);
    const put = (i, q, out) => M.add(lib[i][q.w], sh(q.h, ref[i].h), sv(q.v, ref[i].v), out, 1);
    const resum = () => { s.set(corr); for (let i = 0; i < nT; i++) { C[i].fill(0); put(i, cur[i], C[i]); for (let k = 0; k < nS; k++) s[k] += C[i][k]; } };
    resum(); log('f ' + f.toFixed(1) + ' tiles ' + nT + ' slots ' + nS + ' readings ' + M.nR + ' facet lm ' + lib.reduce((a, l) => a + l[4].lm, 0).toFixed(0) + ' setup ' + (Date.now() - T0) + ' ms');
    let evals = 0;
    const sweep = (so, nRand, amp, local) => {
      let val = M.score(s, so), moved = 0; const ord = tiles.map((_, i) => i); for (let i = nT - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ord[i], ord[j]] = [ord[j], ord[i]]; }
      for (const i of ord) {
        const c = cur[i], cand = [];
        for (let k = 0; k < nRand; k++) { const u = rand(), v = u < 0.72 ? 0.3 - rand() : u < 0.9 ? -0.7 - 2.5 * rand() : u < 0.97 ? 1 + 3.8 * rand() : -4 - 9 * rand(); cand.push({ h: -15 + 30 * rand(), v, w: Math.floor(rand() * WS.length) }); }
        for (const d of [0.125, 0.5, 1.5]) cand.push({ h: c.h + d * amp, v: c.v, w: c.w }, { h: c.h - d * amp, v: c.v, w: c.w });
        for (const d of [0.05, 0.1, 0.3]) cand.push({ h: c.h, v: c.v + d, w: c.w }, { h: c.h, v: c.v - d, w: c.w });
        for (let k = 0; k < 6; k++) cand.push({ h: c.h + (rand() - 0.5) * 4 * amp, v: c.v + (rand() - 0.5) * 0.5, w: c.w });
        for (const d of [-1, 1]) if (WS[c.w + d] !== undefined) cand.push({ h: c.h, v: c.v, w: c.w + d }, { h: c.h + (rand() - 0.5) * 4 * amp, v: c.v + (rand() - 0.5) * 0.2, w: c.w + d });
        for (let k = 0; k < nS; k++) base[k] = s[k] - C[i][k];
        let best = null; for (const q of cand) {
          if (!lib[i][q.w]) continue; q.h = ref[i].h + sh(q.h, ref[i].h) * DH; q.v = ref[i].v + sv(q.v, ref[i].v) * DV; if (local && Math.abs(q.h - ref[i].h) > 3) continue;
          tmp.set(base); put(i, q, tmp); evals++; const x = M.score(tmp, so); if (x > val + 1e-7) { val = x; best = q; }
        }
        if (best) { cur[i] = best; C[i].fill(0); put(i, best, C[i]); for (let k = 0; k < nS; k++) s[k] = base[k] + C[i][k]; moved++; }
      }
      resum(); return moved;
    };
    const show = (t, st, extra) => { const q = {}; M.score(st, { m: 0, shape: 0, hard: true }, q); log(t + ' ' + q.score.toFixed(3) + ' reach ' + q.reach.toFixed(3) + ' [' + ['R', 'L', '250r', '250l', '150r', '150l'].map((k) => q['d' + k].toFixed(0)).join(' ') + '] uni ' + q.uni.toFixed(3) + ' b4 ' + q.b4.toFixed(3) + ' pk ' + q.pk.toFixed(0) + ' otf ' + q.otf.toFixed(3) + ' F ' + q.F.toFixed(2) + ' FS ' + q.FS.toFixed(2) + ' up ' + q.up.toFixed(0) + ' lm dose ' + q.dose.toFixed(2) + ' cut ' + q.cut + ' | ' + q.bad.join(', ') + ' | ' + ((Date.now() - T0) / 1000).toFixed(1) + ' s ' + evals + ' ev' + (extra || '')); };
    // recompute patterns at the present aims (a tilted facet's image also turns a little), for the spreads next to the chosen one
    const rebuild = (near, n) => { for (let i = 0; i < nT; i++) { const c = cur[i]; ref[i] = { h: c.h, v: c.v }; lib[i] = WS.map((w, k) => (Math.abs(k - c.w) <= near ? pattern(makeFacet(tiles[i], src, rim, c.h, c.v, -w, 'x', refl), src, refl, disc, n) : null)); } };
    for (let k = 0; k < o.sweeps; k++) { const t = k / Math.max(1, o.sweeps - 1); sweep({ m: 0.05, shape: 0.6 * (1 - t) + 0.03 }, k < o.sweeps - 3 ? o.nRand : 12, 1, false); }
    show('search', s);
    for (let r = 0; r < o.refits; r++) { rebuild(1, o.nFine); resum(); if (r === 0) show('at true aims', s); for (let k = 0; k < o.local; k++) sweep({ m: 0.05, shape: 0.03 }, 0, 1, true); show('refit ' + r, s); }
    const avg = new Float64Array(nS); let out = null, bestReal = -1; if (!o.rounds) { const q = {}; M.score(s, { m: 0.05, shape: 0 }, q); return { surfaces: [], score: q.free * (1 - 0.03 * Math.min(3, q.F + q.FS)), info: q }; }
    for (let r = 0; r < o.rounds; r++) {
      const surf = cur.map((c, i) => placeFacet(tiles[i], env, keep, src, rim, c.h, c.v, -WS[c.w], 'e' + i, refl).surf).filter((x) => fits(x, env, src.pos, keep));
      const T = traceState(input, surf, M, o.rays, input.seed | 0), q = {}; M.score(T.st, { m: 0, shape: 0, noSpec: true }, q);
      const val = q.free * Math.max(0, 1 - 0.2 * T.F) * Math.max(0, 1 - 0.1 * T.FS); show('real ' + r + ' judged ' + val.toFixed(4), T.st, ' | judge: ' + T.bad.join(', '));
      if (val > bestReal) { bestReal = val; out = surf; }
      if (r === o.rounds - 1) break;
      rebuild(1, o.nFine); corr.fill(0); resum(); const al = Math.max(0.35, 1 / (r + 1)); for (let k = 0; k < nS; k++) { avg[k] += al * (T.st[k] - s[k] - avg[k]); corr[k] = avg[k]; } resum();   // averaged over rounds: the systematic part (shading, light past the edges) stays, the noise shrinks
      for (let k = 0; k < o.local; k++) sweep({ m: 0.04, shape: 0.03 }, 0, r < 2 ? 0.7 : 0.4, true);
      show('refit', s);
    }
    return { surfaces: out, score: bestReal };
  }

  const DEFAULTS = { fMax: 60, fk: 1, margin: 1.2, sectors: 20, rings: 5, rIn: 5, mix: 0.6, warp: 0, nPat: 10000, nFine: 30000, re: 0.7, sweeps: 14, nRand: 40, refits: 2, rounds: 6, local: 5, rays: 2000000 };
  RF.Solvers.register({
    id: 'edge-mosaic', name: 'Edge mosaic (halogen low beam)', version: '1.0', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve(input, settings, tools) {
      const notes = [], log = (m) => notes.push(m), prog = (tools && tools.progress) || (() => {});
      if (!input.spec) throw new Error('edge-mosaic needs Spec mode (input.spec)');
      // how deep a bowl?  Short trial searches in the model at a few focal lengths; a shallow bowl has smaller images, a deep one catches more light
      let best = null; const seen = [];
      const trial = (fk) => { const r = run(input, Object.assign({}, DEFAULTS, { fk, nPat: 5000, nFine: 5000, sweeps: 9, nRand: 30, refits: 1, local: 2, rounds: 0 })); seen.push(fk.toFixed(2) + ' ' + r.score.toFixed(3)); if (!best || r.score > best.score) best = { fk, score: r.score }; };
      [1, 0.87, 0.75, 0.63].forEach((fk, i) => { trial(fk); prog(0.08 * (i + 1)); });
      const c = best.fk; for (const d of [0.06, -0.06]) if (c + d <= 1) trial(c + d);
      log('bowl depth trials (share of the longest focal length that fits, model score): ' + seen.join(' | ')); prog(0.45);
      const r = run(input, Object.assign({}, DEFAULTS, { fk: best.fk }), log); prog(1);
      return { surfaces: r.surfaces, notes };
    },
  });
  RF.HLEdge = { pattern, makeMeter, traceState, run, DEFAULTS, makeTiles, makeFacet, rimPoints, rimRadius, backDepth, sagOf, gradOf, onBase, dirOf, rng, clamp };
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
