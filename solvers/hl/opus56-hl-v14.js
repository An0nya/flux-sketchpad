/* Flux headlamp bench: opus56-hl-v14's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-hl-v14--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* edge-mosaic: a segmented low-beam reflector for axial halogen filaments (FMVSS LB2V, Spec mode).
 *
 * 1. Tile the housing's front view with cells on a paraboloid around the bulb.
 * 2. Each cell is one quadric patch.  Its ideal shape turns light from ONE point of the filament's skin (the point whose
 *    image is highest) into a fan that is flat in elevation and spreads in azimuth, so every filament image hangs from
 *    the same horizontal line: the cut-off comes from geometry, not from a shield.
 * 3. A quadrature model predicts each patch's far-field map; coordinate search picks aim, spread and drop per patch on a
 *    copy of what matters: regulation rows (with margin), 5 lux reach on 18 roads, evenness, oncoming glare, lumens.
 * 4. Three short traces find patches that light their neighbours; the model is corrected, those aims pulled in, and the search resumed. */
(function () {
  'use strict';
  const RF = (typeof globalThis !== 'undefined' ? globalThis : this).RF, V = RF.V;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const dot = V.dot, sub = V.sub, norm = V.norm;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // direction of travel at azimuth h (+ = right), elevation v, degrees
  const dirOf = (h, v) => { const a = h * D2R, b = v * D2R; return [Math.cos(b) * Math.cos(a), -Math.cos(b) * Math.sin(a), Math.sin(b)]; };

  // ------------------------------------------------------------------ the bulb
  function bulbOf(src, fixed) {
    const ax = norm(src.axis || [1, 0, 0]), fr = V.basis(ax), r = src.radius, L = src.length;
    const cap = (fixed || []).find((s) => s.type === 'plane' && s.clip && s.clip.kind === 'disc') || null;
    return { pos: src.pos.slice(), ax, e1: fr[0], e2: fr[1], r, L, lum: src.power / (Math.PI * 2 * Math.PI * r * (L + r)), power: src.power, cap: cap ? { P: cap.P, n: norm(cap.n), r: cap.clip.r } : null };
  }
  // a legal bulb that is not the nominal one: base / tip offsets [y, z], shift along the axis, coil size and output factors
  function variantOf(B, b) {
    const base = b.base || [0, 0], tip = b.tip || [0, 0], L = B.L * (b.size || 1), r = B.r * (b.size || 1), a = [L, tip[0] - base[0], tip[1] - base[1]], ax = norm(a), fr = V.basis(ax), p = B.power * (b.lumens || 1);
    return Object.assign({}, B, { pos: [B.pos[0] + (b.along || 0), B.pos[1] + (base[0] + tip[0]) / 2, B.pos[2] + (base[1] + tip[1]) / 2], ax, e1: fr[0], e2: fr[1], r, L, power: p, lum: p / (Math.PI * 2 * Math.PI * r * (L + r)) });
  }
  function rimPoints(B) {
    const out = [];
    for (const s of [-0.5, 0.5]) for (let i = 0; i < 48; i++) { const a = 2 * Math.PI * i / 48; out.push([0, 1, 2].map((k) => B.pos[k] + s * B.L * B.ax[k] + B.r * (Math.cos(a) * B.e1[k] + Math.sin(a) * B.e2[k]))); }
    return out;
  }

  // ------------------------------------------------------------------ one patch
  function solveLin(M, y) {          // Gaussian elimination with partial pivoting (small, symmetric positive)
    const n = y.length, A = M.map((r, i) => r.concat(y[i]));
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      const t = A[c]; A[c] = A[p]; A[p] = t; if (!(Math.abs(A[c][c]) > 1e-30)) return null;
      for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; if (f) for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
    }
    const x = new Array(n); for (let r = n - 1; r >= 0; r--) { let s = A[r][n]; for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]; x[r] = s / A[r][r]; } return x;
  }
  /* cell: { P, poly: [[y, z]...] (convex, front view), hw: half width in y }; aim: hc (deg), w (half fan, deg; sign: + diverging, - crossing), vt (deg).
   * The wanted wavefront leaves the patch at constant elevation vt, fanning about a (tilted-cone) line: phi = s rho cos vt + z sin vt.
   * Mirror: |X - S0| - phi(X) = const.  A general quadric through P is fitted to that surface's normals (linear least squares). */
  function makePatch(B, cell, hc, w, vt, rims, id, refl) {
    const P = cell.P, d0 = dirOf(hc, vt), cv = Math.cos(vt * D2R), sv = Math.sin(vt * D2R), u = [Math.cos(hc * D2R), -Math.sin(hc * D2R)];
    let S0 = B.pos, n0;
    for (let it = 0; it < 3; it++) {                   // the skin point whose image is highest
      n0 = norm(V.add(norm(sub(S0, P)), d0)); let best = -9, q = S0;
      for (const Q of rims) { const i = norm(sub(P, Q)), k = 2 * dot(i, n0), z = i[2] - k * n0[2]; if (z > best + 1e-9) { best = z; q = Q; } }
      if (q === S0) break; S0 = q;
    }
    n0 = norm(V.add(norm(sub(S0, P)), d0));
    const sg = w < 0 ? -1 : 1, aw = Math.abs(w), rho0 = aw > 0.02 ? cell.hw * Math.max(0.3, u[0]) / Math.tan(aw * D2R) : 1e9, r0 = V.dist(P, S0);
    /* the ideal surface where the ray from the filament's centre through the base paraboloid's point above (y, z) meets it: X and its unit
     * normal.  Edges cut along those rays stay shared between neighbours whatever their tilt, so the light finds no gaps between patches. */
    const O = B.pos, surf = (y, z) => {
      const b = [paraX(B, cell.f, y, z) - O[0], y - O[1], z - O[2]], L = V.len(b), g = [b[0] / L, b[1] / L, b[2] / L]; let t = L, N = null, X = null;
      for (let it = 0; it < 14; it++) {
        X = [O[0] + t * g[0], O[1] + t * g[1], O[2] + t * g[2]]; const e = sub(X, S0), re = V.len(e), qx = X[0] - P[0], qy = X[1] - P[1], al = qx * u[0] + qy * u[1], q2 = qx * qx + qy * qy;
        const rx = rho0 * u[0] + sg * qx, ry = rho0 * u[1] + sg * qy, rho = Math.hypot(rx, ry), dr = (sg * q2 + 2 * rho0 * al) / (rho + rho0);   // = sg (rho - rho0)
        N = [cv * rx / rho - e[0] / re, cv * ry / rho - e[1] / re, sv - e[2] / re]; const F = re - r0 - dr * cv - (X[2] - P[2]) * sv, st = F / -(N[0] * g[0] + N[1] * g[1] + N[2] * g[2]); t -= st; if (Math.abs(st) < 1e-10) break;
      }
      return Number.isFinite(t) && t > 0 ? { X, N: norm(N) } : null;
    };
    const ex = V.inPlane(n0, [0, 1, 0]), ey = V.cross(n0, ex), ez = n0;
    let y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [y, z] of cell.poly) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const size = Math.max(y1 - y0, z1 - z0) / 2 || 1, M = Array.from({ length: 8 }, () => new Array(8).fill(0)), Y = new Array(8).fill(0);
    const add = (row, rhs, wt) => { for (let i = 0; i < 8; i++) { const a = row[i] * wt; if (!a) continue; Y[i] += a * rhs; for (let k = 0; k < 8; k++) M[i][k] += a * row[k]; } };
    const din = norm(sub(P, S0)), kn = dot(din, n0), G = 7;
    // how a tilt of the normal along ex / ey moves the reflected ray in elevation and azimuth
    const eff = [ex, ey].map((t) => { const a = dot(din, t), dr = [0, 1, 2].map((k) => -2 * (a * n0[k] + kn * t[k])); return [dr[2], -dr[1] * u[0] - dr[0] * u[1] * -1]; });
    for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
      const s = surf(y0 + (y1 - y0) * (i + 0.5) / G, z0 + (z1 - z0) * (j + 0.5) / G); if (!s) return null;
      const e = sub(s.X, P), a = dot(e, ex) / size, b = dot(e, ey) / size, c = dot(e, ez) / size, Nz = dot(s.N, ez), p = -dot(s.N, ex) / Nz, q = -dot(s.N, ey) / Nz;   // slopes wanted
      // unknowns (scaled): Axx Ayy Azz Axy Axz Ayz bx by, with bz = -1:  F = xAx + b x;  dz/dx = -Fx / Fz
      const ga = [2 * a, 0, 0, 2 * b, 2 * c, 0, 1, 0], gb = [0, 2 * b, 0, 2 * a, 0, 2 * c, 0, 1], gc = [0, 0, 2 * c, 0, 2 * a, 2 * b, 0, 0];   // dF
      const ea = ga.map((g, k) => g + p * gc[k]), eb = gb.map((g, k) => g + q * gc[k]);                              // = p, = q
      for (const [m, wt] of [[0, 25], [1, 1]]) add(ea.map((g, k) => g * eff[0][m] + eb[k] * eff[1][m]), p * eff[0][m] + q * eff[1][m], wt);
      add([a * a, b * b, c * c, 2 * a * b, 2 * a * c, 2 * b * c, a, b], c, 0.05);
    }
    for (let i = 0; i < 8; i++) M[i][i] += i === 2 || i === 4 || i === 5 ? 1e-5 : 1e-10;
    const x = solveLin(M, Y); if (!x) return null;
    const pts3 = []; for (const [y, z] of cell.poly) { const s = surf(y, z); if (!s) return null; pts3.push(s.X); }
    const A = [x[0], x[1], x[2], x[3], x[4], x[5]].map((t) => t / size);
    return { type: 'quad', id, P: P.slice(), n: n0, ref: [0, 1, 0], clip: { kind: 'poly', pts3 }, quadric: { A, b: [x[6], x[7], -1] }, optics: { interaction: 'reflect', reflectivity: refl } };
  }

  // ------------------------------------------------------------------ far-field map of one patch (quadrature, no tracer)
  let HAL = new Float64Array(0);
  function halton(N) {               // Halton points in 5 dimensions (bases 2, 3, 5, 7, 11)
    if (HAL.length >= 5 * N) return HAL; const b = [2, 3, 5, 7, 11]; HAL = new Float64Array(5 * N);
    for (let i = 0; i < N; i++) for (let k = 0; k < 5; k++) { let f = 1, r = 0, n = i + 21; while (n > 0) { f /= b[k]; r += f * (n % b[k]); n = Math.floor(n / b[k]); } HAL[5 * i + k] = r; }
    return HAL;
  }
  // rays: Float32Array [h, v, lm] ...; low-discrepancy points over patch x filament skin
  function patchRays(B, s, N) {
    const n = s.n, ex = V.inPlane(n, s.ref), ey = V.cross(n, ex), P = s.P, q = s.quadric.A, bl = s.quadric.b, R = s.optics.reflectivity;
    const pts = s.clip.pts3.map((p) => { const e = sub(p, P); return [dot(e, ex), dot(e, ey)]; }), tri = [], cum = []; let area = 0;
    for (let i = 1; i + 1 < pts.length; i++) { const a = Math.abs((pts[i][0] - pts[0][0]) * (pts[i + 1][1] - pts[0][1]) - (pts[i + 1][0] - pts[0][0]) * (pts[i][1] - pts[0][1])) / 2; area += a; tri.push([pts[0], pts[i], pts[i + 1]]); cum.push(area); }
    const out = new Float32Array(3 * N), cap = B.cap; let m = 0;
    const q0 = q[0], q1 = q[1], q2 = q[2], q3 = q[3], q4 = q[4], q5 = q[5], b0 = bl[0], b1 = bl[1], b2 = bl[2], X0 = ex[0], X1 = ex[1], X2 = ex[2], Y0 = ey[0], Y1 = ey[1], Y2 = ey[2], N0 = n[0], N1 = n[1], N2 = n[2], P0 = P[0], P1 = P[1], P2 = P[2];
    const o0 = B.pos[0], o1 = B.pos[1], o2 = B.pos[2], A0 = B.ax[0], A1 = B.ax[1], A2 = B.ax[2], u0 = B.e1[0], u1 = B.e1[1], u2 = B.e1[2], w0 = B.e2[0], w1 = B.e2[1], w2 = B.e2[2], br = B.r, bL = B.L, lum = B.lum, cx = cap ? cap.P[0] : 0, cy0 = cap ? cap.P[1] : 0, cz0 = cap ? cap.P[2] : 0, cr2 = cap ? cap.r * cap.r : 0;
    const HT = halton(N);
    for (let i = 0; i < N; i++) {
      let t = HT[5 * i] * area, k = 0; while (k < cum.length - 1 && t > cum[k]) k++;
      const T = tri[k], r1 = Math.sqrt((t - (k ? cum[k - 1] : 0)) / (cum[k] - (k ? cum[k - 1] : 0))), r2 = HT[5 * i + 1];
      const x = T[0][0] * (1 - r1) + r1 * (T[1][0] * (1 - r2) + T[2][0] * r2), y = T[0][1] * (1 - r1) + r1 * (T[1][1] * (1 - r2) + T[2][1] * r2);
      const qa = q2, qb = 2 * (q4 * x + q5 * y) + b2, qc = q0 * x * x + q1 * y * y + 2 * q3 * x * y + b0 * x + b1 * y;
      const disc = qb * qb - 4 * qa * qc; if (disc < 0) continue; const z = -2 * qc / (qb - Math.sqrt(disc));     // the root near 0 (qb < 0)
      let gx = 2 * (q0 * x + q3 * y + q4 * z) + b0, gy = 2 * (q3 * x + q1 * y + q5 * z) + b1, gz = 2 * (q4 * x + q5 * y + q2 * z) + b2; const gl = Math.sqrt(gx * gx + gy * gy + gz * gz), dA = area / N * gl / Math.abs(gz);
      gx /= -gl; gy /= -gl; gz /= -gl;
      const nx = gx * X0 + gy * Y0 + gz * N0, ny = gx * X1 + gy * Y1 + gz * N1, nz = gx * X2 + gy * Y2 + gz * N2;
      const X = P0 + x * X0 + y * Y0 + z * N0, Yy = P1 + x * X1 + y * Y1 + z * N1, Z = P2 + x * X2 + y * Y2 + z * N2;
      // a point on the visible skin: side (cosine-spaced round the axis) or the visible end, by projected area
      const ox = X - o0, oy = Yy - o1, oz = Z - o2, al = ox * A0 + oy * A1 + oz * A2, p1 = ox * u0 + oy * u1 + oz * u2, p2 = ox * w0 + oy * w1 + oz * w2, pr = Math.sqrt(p1 * p1 + p2 * p2), D = Math.sqrt(al * al + pr * pr);
      const aS = 2 * br * bL * pr / D, aE = Math.PI * br * br * Math.abs(al) / D, pS = aS / (aS + aE), t3 = HT[5 * i + 2], t4 = HT[5 * i + 3], t5 = HT[5 * i + 4];
      let c1, c2, ca, m1, m2, ma, pdf;
      if (t3 < pS) { const sp = 2 * t4 - 1, cp = Math.sqrt(1 - sp * sp), k1 = p1 / pr, k2 = p2 / pr; m1 = k1 * cp - k2 * sp; m2 = k2 * cp + k1 * sp; ma = 0; c1 = br * m1; c2 = br * m2; ca = (t5 - 0.5) * bL; pdf = pS * cp / (2 * br * bL); }
      else { const rr = br * Math.sqrt(t4), an = 2 * Math.PI * t5, sgn = al > 0 ? 1 : -1; m1 = 0; m2 = 0; ma = sgn; c1 = rr * Math.cos(an); c2 = rr * Math.sin(an); ca = sgn * bL / 2; pdf = (1 - pS) / (Math.PI * br * br); }
      const l1 = p1 - c1, l2 = p2 - c2, la = al - ca, dd = Math.sqrt(l1 * l1 + l2 * l2 + la * la), cs = (l1 * m1 + l2 * m2 + la * ma) / dd; if (!(cs > 0)) continue;
      const ix = (l1 * u0 + l2 * w0 + la * A0) / dd, iy = (l1 * u1 + l2 * w1 + la * A1) / dd, iz = (l1 * u2 + l2 * w2 + la * A2) / dd;
      const ci = -(ix * nx + iy * ny + iz * nz); if (!(ci > 0)) continue;
      const rx = ix + 2 * ci * nx, ry = iy + 2 * ci * ny, rz = iz + 2 * ci * nz;
      if (cap && rx > 0) { const tc = (cx - X) / rx; if (tc > 0) { const cy = Yy + tc * ry - cy0, cz = Z + tc * rz - cz0; if (cy * cy + cz * cz < cr2) continue; } }
      out[m++] = Math.atan2(-ry, rx) * R2D; out[m++] = Math.asin(rz > 1 ? 1 : rz < -1 ? -1 : rz) * R2D; out[m++] = R * lum * cs / pdf * ci / (dd * dd) * dA;
    }
    return out.subarray(0, m);
  }
  const KB = 0.2;       // half-width of the reading window (deg), as the road model
  function gridOf(rays) {
    let h0 = 90, h1 = -90, v0 = 90, v1 = -90; if (!rays.length) { h0 = v0 = 0; h1 = v1 = 0.1; } const cl = (x, a) => clamp(x, -a, a);
    for (let i = 0; i < rays.length; i += 3) { const h = cl(rays[i], 70), v = cl(rays[i + 1], 40); if (h < h0) h0 = h; if (h > h1) h1 = h; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    let st = 0.1; while ((h1 - h0 + 2) * (v1 - v0 + 2) / (st * st) > 60000 && st < 0.39) st *= 2;
    const nb = Math.max(1, Math.round(KB / st)); h0 = Math.floor(h0 / st) * st - (nb + 1) * st; v0 = Math.floor(v0 / st) * st - (nb + 1) * st;
    const nh = Math.ceil((h1 - h0) / st) + nb + 3, nv = Math.ceil((v1 - v0) / st) + nb + 3, E = new Float64Array((nh + 1) * (nv + 1)), W = nh + 1;
    const Q = { h0: -70, v0: -40, nh: 140, nv: 80, S: new Float64Array(141 * 81) }; let lm = 0;
    for (let i = 0; i < rays.length; i += 3) {
      const e = rays[i + 2], a = Math.floor((rays[i] - h0) / st), b = Math.floor((rays[i + 1] - v0) / st); lm += e;
      if (a >= 0 && a < nh && b >= 0 && b < nv) E[(b + 1) * W + a + 1] += e;
      const c = Math.floor(rays[i] + 70), d = Math.floor(rays[i + 1] + 40); if (c >= 0 && c < 140 && d >= 0 && d < 80) Q.S[(d + 1) * 141 + c + 1] += e;
    }
    const sat = (S, w, h) => { for (let j = 1; j <= h; j++) { let r = 0; for (let i = 1; i <= w; i++) { r += S[j * (w + 1) + i]; S[j * (w + 1) + i] = S[(j - 1) * (w + 1) + i] + r; } } };
    sat(E, nh, nv); sat(Q.S, 140, 80);
    // value at node (i, j) = mean intensity in the window around it
    const I = new Float32Array((nh + 1) * (nv + 1));
    for (let j = 0; j <= nv; j++) { const j0 = Math.max(0, j - nb), j1 = Math.min(nv, j + nb), om = (2 * nb * st * D2R) ** 2 * Math.cos((v0 + j * st) * D2R); for (let i = 0; i <= nh; i++) { const i0 = Math.max(0, i - nb), i1 = Math.min(nh, i + nb); I[j * W + i] = (E[j1 * W + i1] - E[j0 * W + i1] - E[j1 * W + i0] + E[j0 * W + i0]) / om; } }
    return { h0, v0, st, nh, nv, W, I, Q, lm };
  }
  function at(g, h, v) {
    const a = (h - g.h0) / g.st, b = (v - g.v0) / g.st; if (!(a >= 0 && b >= 0 && a < g.nh && b < g.nv)) return 0;
    const i = a | 0, j = b | 0, f = a - i, k = b - j, m = j * g.W + i, I = g.I; return (I[m] * (1 - f) + I[m + 1] * f) * (1 - k) + (I[m + g.W] * (1 - f) + I[m + g.W + 1] * f) * k;
  }

  // the bare filament seen from direction (h, v), past the cap (cd)
  function directCd(B, h, v) {
    const d = dirOf(h, v), al = dot(d, B.ax), p1 = dot(d, B.e1), p2 = dot(d, B.e2), pr = Math.hypot(p1, p2), aS = 2 * B.r * B.L * pr, aE = Math.PI * B.r * B.r * Math.abs(al), HT = halton(256); let lit = 0;
    for (let i = 0; i < 256; i++) {
      let c1, c2, ca; if (HT[5 * i] < aS / (aS + aE)) { const sp = 2 * HT[5 * i + 1] - 1, cp = Math.sqrt(1 - sp * sp), k1 = p1 / (pr || 1), k2 = p2 / (pr || 1); c1 = B.r * (k1 * cp - k2 * sp); c2 = B.r * (k2 * cp + k1 * sp); ca = (HT[5 * i + 2] - 0.5) * B.L; }
      else { const rr = B.r * Math.sqrt(HT[5 * i + 1]), an = 2 * Math.PI * HT[5 * i + 2]; c1 = rr * Math.cos(an); c2 = rr * Math.sin(an); ca = (al > 0 ? 0.5 : -0.5) * B.L; }
      if (B.cap && d[0] > 0) { const X = [0, 1, 2].map((k) => B.pos[k] + ca * B.ax[k] + c1 * B.e1[k] + c2 * B.e2[k]), t = (B.cap.P[0] - X[0]) / d[0]; if (t > 0 && Math.hypot(X[1] + t * d[1] - B.cap.P[1], X[2] + t * d[2] - B.cap.P[2]) < B.cap.r) continue; }
      lit++;
    }
    return B.lum * (aS + aE) * lit / 256;
  }

  // ------------------------------------------------------------------ cells: the housing's front view cut into rows of patches
  function clipHalf(poly, a, b, c) {                   // keep a y + b z <= c
    const out = []; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], dp = a * p[0] + b * p[1] - c, dq = a * q[0] + b * q[1] - c; if (dp <= 0) out.push(p); if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) { const t = dp / (dp - dq); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); } }
    return out;
  }
  const areaOf = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(a) / 2; };
  function tidy(poly) { const out = []; for (const p of poly) if (!out.length || Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 0.05) out.push(p); while (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 0.05) out.pop(); return out; }
  function centroid(p) { let a = 0, x = 0, y = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length], k = p[i][0] * q[1] - q[0] * p[i][1]; a += k; x += (p[i][0] + q[0]) * k; y += (p[i][1] + q[1]) * k; } return [x / (3 * a), y / (3 * a)]; }
  const paraX = (B, f, y, z) => B.pos[0] - f + ((y - B.pos[1]) ** 2 + (z - B.pos[2]) ** 2) / (4 * f);
  function outlineOf(env, B, f, raw) {                      // where the paraboloid of focal length f leaves the housing (front view), as a convex polygon
    const big = Math.max(...env.half) * 2, pts = [];
    for (let i = 0; i < 180; i++) { const a = 2 * Math.PI * i / 180, c = Math.cos(a), s = Math.sin(a), ok = (r) => { const y = B.pos[1] + r * c, z = B.pos[2] + r * s, x = paraX(B, f, y, z); return RF.Geo.envInside(env, [x + 0.8, y, z], -0.004) && RF.Geo.envInside(env, [x - 0.8, y, z], -0.004); };
      let r = 0; while (r < big && ok(r + 0.5)) r += 0.5; pts.push([B.pos[1] + r * c, B.pos[2] + r * s]); }
    if (raw) for (const p of pts) raw.push(p);
    // convex hull (monotone chain)
    const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = (L) => { const h = []; for (const p of L) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
    return half(P).concat(half(P.reverse()));
  }
  function cellsOf(env, B, f, count, aspect) {
    const hull = outlineOf(env, B, f), clipTo = (p) => { for (let i = 0; i < hull.length && p.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length], nx = b[1] - a[1], ny = a[0] - b[0]; p = clipHalf(p, nx, ny, nx * a[0] + ny * a[1]); } return tidy(p); };
    const zs = hull.map((p) => p[1]), z0 = Math.min(...zs), z1 = Math.max(...zs), A = areaOf(hull), h = Math.sqrt(A / count / aspect), nr = Math.max(2, Math.round((z1 - z0) / h)), rows = [];
    for (let r = 0; r < nr; r++) { const a = z0 + (z1 - z0) * r / nr, b = z0 + (z1 - z0) * (r + 1) / nr, band = clipHalf(clipHalf(hull, 0, 1, b), 0, -1, -a), ys = band.map((p) => p[0]); rows.push({ a, b, y0: Math.min(...ys), y1: Math.max(...ys), area: areaOf(band) }); }
    const n = rows.map((r) => Math.max(1, Math.floor(r.area / A * count))); let left = count - n.reduce((a, b) => a + b, 0);
    while (left !== 0) { let k = 0, best = -Infinity; rows.forEach((r, i) => { const q = left > 0 ? r.area / (n[i] + 0.5) : n[i] > 1 ? -r.area / n[i] : -Infinity; if (q > best) { best = q; k = i; } }); n[k] += Math.sign(left); left -= Math.sign(left); }
    const cells = [];
    rows.forEach((r, i) => {
      const band = clipHalf(clipHalf(hull, 0, 1, r.b), 0, -1, -r.a), cut = [r.y0];                             // equal-area columns
      for (let k = 1; k < n[i]; k++) { let lo = cut[k - 1], hi = r.y1; for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (areaOf(clipHalf(band, 1, 0, m)) < r.area * k / n[i]) lo = m; else hi = m; } cut.push(lo); }
      cut.push(r.y1);
      for (let k = 0; k < n[i]; k++) { const p = clipTo([[cut[k], r.a], [cut[k + 1], r.a], [cut[k + 1], r.b], [cut[k], r.b]]); if (p.length > 2 && areaOf(p) > 2) cells.push(cellOf(B, f, p)); }
    });
    return cells;
  }
  function cellOf(B, f, poly) { const c = centroid(poly), ys = poly.map((p) => p[0]); return { P: [paraX(B, f, c[0], c[1]), c[0], c[1]], poly, hw: (Math.max(...ys) - Math.min(...ys)) / 2, area: areaOf(poly), f }; }

  // ------------------------------------------------------------------ what the lamp is asked for: a list of directions and the terms that read them
  const REACH = [['straightR', 100, 0.14], ['straightL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
    ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]], KN = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
  function reachF(d, full, tight) { const x = d / full; if (!(d > 0)) return 0.6; if (x >= 1) return 1.5 + (tight ? 0.3 : 0.15) * Math.log2(x); for (let i = 1; i < 4; i++) if (x <= KN[i][0]) { const a = KN[i - 1], b = KN[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); } return 1.5; }
  const STN = [10, 13, 17, 21, 26, 31, 36, 41, 46, 52, 58, 64, 71, 78, 86, 95, 105, 116, 128, 142, 158, 176, 200, 230, 250];
  const LAMPS = [[0, 0.7, 0.65], [0, -0.7, 0.65]];
  function luxAt(D, p, t) {                            // lux at p (m) on a sensor facing back along t ('up' = the ground), as a combination of two directions
    const out = []; for (const L of LAMPS) { const d = sub(p, L), r2 = dot(d, d), r = Math.sqrt(r2), c = t === 'up' ? -d[2] / r : (d[0] * t[0] + d[1] * t[1]) / r; out.push([D.add(Math.atan2(-d[1], d[0]) * R2D, Math.asin(d[2] / r) * R2D), Math.max(0, c) / r2]); } return out;
  }
  function makeTask(spec, margin) {
    const H = [], Vv = [], D = { H, V: Vv, add: (h, v) => { H.push(h); Vv.push(v); return H.length - 1; } }, roads = [];
    // every row with the judge's own re-aim choices
    const ra = spec.aim && spec.aim.itemReaim ? spec.aim.itemReaim : 0, q7 = 0.7071 * ra, sh = [[0, 0], [ra, 0], [-ra, 0], [0, ra], [0, -ra], [q7, q7], [-q7, q7], [q7, -q7], [-q7, -q7], [0, ra / 2], [0, -ra / 2]], rows = [], memo = new Map();
    const dir = (h, v) => { const k = h.toFixed(3) + ',' + v.toFixed(3); let i = memo.get(k); if (i === undefined) { i = D.add(h, v); memo.set(k, i); } return i; };
    for (const it of spec.items) {
      let S = null, use = sh;
      if (it.kind === 'point') S = [[it.h, it.v]];
      else if (it.kind === 'zone') {
        let a = 99, b = -99, c = 99, d = -99; for (const [h, v] of it.poly) { a = Math.min(a, h); b = Math.max(b, h); c = Math.min(c, v); d = Math.max(d, v); } S = [];
        const long = b - a > 5, nh = Math.max(1, Math.ceil((b - a) / (long ? 1.2 : 0.5))); for (let i = 0; i <= nh; i++) for (const v of long ? [c] : [c, d]) S.push([a + (b - a) * i / nh, v]); if (long) use = [[0, 0], [0, ra]];
      } else continue;
      rows.push({ name: it.name, min: it.min || 0, max: it.max || 0, opt: use.map(([x, y]) => S.map(([h, v]) => dir(h + x, v + y))), mk: it.min > 0 && it.min <= 500 && !it.max ? 1.8 : 1, top: it.max ? use.map(([x, y]) => S.map(([h, v]) => dir(h + x, v + y - (v > 0 ? 0.05 : 0)))) : null });
    }
    // the cut-off scans (the light's upper edge must be level across them)
    const lin = spec.items.find((i) => i.kind === 'linearity'), cut = []; if (lin) for (const h of lin.hs.concat([-6, -10])) { const a = []; for (let i = 0; i <= 38; i++) { const v = 1 - 0.05 * i; a.push([v, D.add(h, v)]); } cut.push(a); }
    const kr = H.length;     // rows and scans come first: these are the directions the off-nominal bulbs are checked on
    for (const [k, full, w] of REACH) {
      const sides = [], R = parseInt(k, 10), sg = k.slice(-1) === 'L' ? 1 : -1;
      if (k[0] === 's') sides.push(STN.filter((s) => k === 'straightR' || s >= 13).map((s) => [s].concat(luxAt(D, [s, k === 'straightR' ? -1.65 : 4.95, 0.25], [1, 0]))));
      else for (const sd of [-1, 1]) sides.push(STN.filter((s) => s < R * Math.PI / 2 - 1).map((s) => { const a = s / R, t = [Math.cos(a), sg * Math.sin(a)]; return [s].concat(luxAt(D, [R * Math.sin(a) - sd * 1.65 * t[1], sg * R * (1 - Math.cos(a)) + sd * 1.65 * t[0], 0.25], t)); }));
      roads.push({ k, full, w, tight: k[0] !== 's' && R <= 150, sides });
    }
    const uni = []; for (let x = 10; x <= 100; x += 7.5) uni.push([-1.8, -0.9, 0, 0.9, 1.8].map((y) => luxAt(D, [x, y, 0], 'up')));
    const sky = []; for (let h = -20; h <= 20; h += 2) for (const v of [2, 3, 4.5, 6, 8]) sky.push(D.add(h, v));
    const hot = []; for (let h = -1; h <= 4; h += 0.5) for (const v of [-0.4, -0.7, -1, -1.4]) hot.push(D.add(h, v));
    const even = [-0.5, -1, -1.5, -2.2, -3].map((v) => { const a = []; for (let h = -18; h <= 18; h += 1.5) a.push(D.add(h, v)); return a; });
    return { D, roads, uni, rows, sky, hot, cut, cutMax: lin ? lin.max : 0.2, even, margin, kr, n: H.length };
  }

  // ------------------------------------------------------------------ oncoming glare (the bench's situations; drive mode's eye model, copied)
  const EYE = [-2, 0.37, 1.2], GBASE = 5;
  const adapt = (x, target, dt) => x + (target - x) * (1 - Math.exp(-dt / (target > x ? 0.4 : 3)));
  function glareSituations() {
    const LZ = 0.68, LL = [-0.62, 0.62], LANE = 3.6, sits = [], hv = (f, l, u) => { const r = Math.hypot(f, l, u); return [Math.atan2(-l, f) * R2D, Math.asin(u / r) * R2D]; };
    const veil = (gz, d, e) => { const th = Math.max(1, Math.acos(clamp(dot(gz, d), -1, 1)) * R2D); return 10 * e / (th * th); };
    const makeRoad = (R, dip) => {
      const S = 700, st = 0.5, n = 2 * S / st + 1, P = new Float64Array(n * 3), Hh = new Float64Array(n), g = new Float64Array(n), half = Math.abs(R) * Math.PI / 4, gm = dip * D2R / 2;
      for (let i = 0; i < n; i++) { const u = -S + i * st; Hh[i] = R ? clamp(u, -half, half) / R : 0; g[i] = clamp(u / 500, -gm, gm); if (i) { const h = (Hh[i] + Hh[i - 1]) / 2, p = (g[i] + g[i - 1]) / 2; P[3 * i] = P[3 * i - 3] + st * Math.cos(p) * Math.cos(h); P[3 * i + 1] = P[3 * i - 2] + st * Math.cos(p) * Math.sin(h); P[3 * i + 2] = P[3 * i - 1] + st * Math.sin(p); } }
      return (u) => { const f = clamp((u + S) / st, 0, n - 1.001), i = Math.floor(f), k = f - i, m = (A, w, o) => A[w * i + o] * (1 - k) + A[w * (i + 1) + o] * k, h = m(Hh, 1, 0), p = m(g, 1, 0);
        return { p: [m(P, 3, 0), m(P, 3, 1), m(P, 3, 2)], T: [Math.cos(p) * Math.cos(h), Math.cos(p) * Math.sin(h), Math.sin(p)], L: [-Math.sin(h), Math.cos(h), 0], U: [-Math.sin(p) * Math.cos(h), -Math.sin(p) * Math.sin(h), Math.cos(p)] }; };
    };
    const pt = (q, f, l, u) => [0, 1, 2].map((k) => q.p[k] + f * q.T[k] + l * q.L[k] + u * q.U[k]), dt = 0.1, CW = { 0: 1, 500: 1, 250: 0.9, 150: 0.75, 50: 0.4 }, DW = { 0: 1, 5: 0.7, 10: 0.4 };
    for (const R of [0, 500, -500, 250, -250, 150, -150, 50, -50]) for (const dip of [0, 5, 10]) {
      const road = makeRoad(R, dip), Vv = Math.min(50 / 3.6, R ? Math.sqrt(0.3 * 9.81 * Math.abs(R)) : Infinity), runs = [];
      for (const meet of [-30, 0, 30]) {
        const T = 500 / (2 * Vv), steps = [];
        for (let t = 0; t <= T; t += dt) {
          const gap = 500 - 2 * Vv * t, me = road(meet - gap / 2), it = road(meet + gap / 2), eye = pt(me, ...EYE), gz = norm(sub(pt(road(meet - gap / 2 + 40), 0, EYE[1], EYE[2]), eye)), src = [];
          if (gap > 0) for (const b of LL) {
            const lamp = pt(it, 0, LANE + b, LZ), v = sub(eye, lamp), fwd = -dot(v, it.T); if (!(fwd > 0)) continue; const r = V.len(v), d = V.mul(v, -1 / r), c = dot(d, me.T); if (c <= 0) continue;
            let hid = false; for (let k = 1; k < 12 && !hid; k++) { const w = k / 12; if (road(meet - gap / 2 + gap * w).p[2] > eye[2] * (1 - w) + lamp[2] * w) hid = true; }
            if (!hid) src.push(hv(fwd, -dot(v, it.L), dot(v, it.U)).concat(veil(gz, d, c / (r * r))));
          }
          steps.push(src);
        }
        runs.push(steps);
      }
      sits.push({ name: R + '/' + dip, runs, dt, w: CW[Math.abs(R)] * DW[dip], free: 1 });
    }
    const crest = (A) => { const g = A / 2 * D2R, x1 = 500 * g; return (x) => { const a = Math.abs(x); return a < x1 ? -a * a / 1000 : -x1 * x1 / 1000 - g * (a - x1); }; };
    const car = (z, x, dir) => { const f = x - dir * 0.9, zf = z(f), p = Math.atan2(zf - z(f - dir * 2.7), 2.7); return { x, z: zf + 0.9 * Math.sin(p), p, dir }; };
    const seen = (z, me, it) => { const c = Math.cos(me.p), s = Math.sin(me.p), ex = me.x + me.dir * (EYE[0] * c - EYE[2] * s), ez = me.z + EYE[0] * s + EYE[2] * c, src = [];
      for (const b of LL) { const lx = it.x - it.dir * LZ * Math.sin(it.p), lz = it.z + LZ * Math.cos(it.p), dx = (ex - lx) * it.dir, dz = ez - lz, lat = LANE + b - EYE[1], fwd = dx * Math.cos(it.p) + dz * Math.sin(it.p), up = -dx * Math.sin(it.p) + dz * Math.cos(it.p); if (!(fwd > 0)) continue;
        let hid = false; for (let k = 1; k < 40 && !hid; k++) { const w = k / 40; if (z(lx + (ex - lx) * w) > lz + (ez - lz) * w) hid = true; } if (hid) continue;
        const r = Math.hypot(dx, lat, dz), fx = (lx - ex) * me.dir, d = [(fx * c + (lz - ez) * s) / r, lat / r, (-fx * s + (lz - ez) * c) / r]; if (d[0] > 0) src.push(hv(fwd, lat, up).concat(veil([1, 0, 0], d, d[0] / (r * r)))); } return src; };
    const sp = 40 / 3.6, drive = (z) => { const runs = []; for (let m = -30; m <= 30; m += 10) { const st = []; for (let t = 0; t <= 100 / sp; t += dt) { const g = 100 - sp * t; st.push(seen(z, car(z, m - g, 1), car(z, m + g, -1))); } runs.push(st); } return runs; };
    const REF = { 'crest 1': 18.89, 'crest 2': 12.625, bump: 5.195, 'wait flat': 3.8, 'wait crown': 14.965 };
    for (const [name, z] of [['crest 1', crest(1)], ['crest 2', crest(2)], ['bump', (x) => (Math.abs(x) < 1.85 ? 0.08 * Math.cos(Math.PI * x / 3.7) ** 2 : 0)]]) sits.push({ name, runs: drive(z), dt, w: 1, free: REF[name], bonus: true });
    for (const [name, z] of [['wait flat', () => 0], ['wait crown', (x) => -Math.min(Math.abs(x), 20) * 0.02]]) sits.push({ name, wait: seen(z, car(z, -11, 1), car(z, 11, -1)), w: 1 / 6, free: REF[name], bonus: name === 'wait crown' });
    return sits;
  }
  // dose of one run: log2 of the adapted white level over its base, integrated (stop-seconds), with the recovery tail in closed form
  function runDose(veils, dt) { let x = Math.log2(1 + veils[0] / GBASE), s = 0; for (let i = 0; i < veils.length; i++) { if (i) x = adapt(x, Math.log2(1 + veils[i] / GBASE), dt); s += x * dt; } return s + x * 3 * (1 - Math.exp(-8 / 3)); }
  const waitDose = (v) => Math.log2(1 + v / GBASE) * (60 + 3 * (1 - Math.exp(-8 / 3)));
  function glareOf(sits, I) {
    const raw = {}, cells = []; let bonus = 0;
    for (const s of sits) { const d = s.wait ? waitDose(s.wait.reduce((a, q) => a + q[2] * I(q[0], q[1]), 0)) : Math.max(...s.runs.map((r) => runDose(r.map((st) => st.reduce((a, q) => a + q[2] * I(q[0], q[1]), 0)), s.dt))); raw[s.name] = d; cells.push({ s, x: s.w * Math.max(0, d - s.free) }); if (s.bonus) bonus += 0.0125 * Math.max(0, 1 - d / s.free); }
    cells.sort((a, b) => b.x - a.x); const dose = 1 + (cells[0].x + cells[1].x + cells[2].x) / 3;
    return { dose, penalty: Math.min(1, Math.pow(Math.max(0, (dose - 1) / 31), 1.35)), bonus, raw, worst: cells.slice(0, 5).map((c) => c.s.name) };
  }

  // ------------------------------------------------------------------ the search
  const WS = [0, 1, 2, 3.5, 5.5, 8, 11, 15, 20], REFS = [-35, -21, -7, 7, 21, 35];
  function satAt(S, x, y) { x = clamp(x, 0, 139.999); y = clamp(y, 0, 79.999); const i = x | 0, j = y | 0, f = x - i, k = y - j, m = j * 141 + i; return (S[m] * (1 - f) + S[m + 1] * f) * (1 - k) + (S[m + 141] * (1 - f) + S[m + 142] * f) * k; }
  const lmIn = (g, dh, dv, h0, h1, v0, v1) => { const S = g.Q.S, a = h0 - dh + 70, b = h1 - dh + 70, c = v0 - dv + 40, d = v1 - dv + 40; return satAt(S, b, d) - satAt(S, a, d) - satAt(S, b, c) + satAt(S, a, c); };
  /* A design = one aim { w, hc, vt } per cell.  model(...) holds the current sum of every patch's light at the task's directions, so a trial move of one
   * patch costs one map lookup per direction and one evaluation of the terms. */
  function makeModel(B, cells, task, sits, opt) {
    const rims = rimPoints(B), K = task.n, H = Float64Array.from(task.D.H), Vv = Float64Array.from(task.D.V), n = cells.length, cache = new Map(), refl = opt.refl, NR = opt.rays || 6000;
    const gridFor = (j, w, ref, rv) => { rv = rv || 0; const key = (fine ? 'f' : '') + j + '|' + w + '|' + ref + '|' + rv; let g = cache.get(key); if (g === undefined) { const s = fitPatch(B, opt.env, cells[j], { w, hc: ref, vt: rv }, opt.sign, rims, 'x', refl * (cells[j].keep || opt.lost)); g = s ? gridOf(patchRays(B, s, Math.round((cells[j].up ? 6 : fine ? opt.fineX : 1) * NR * (0.6 + WS[w] / 10)))) : gridOf(new Float32Array(0)); { g.ref = ref; g.rv = rv; if (vOn) { let vs = null; Object.defineProperty(g, 'vs', { get: () => vs || (vs = vars.map((q) => gridOf(!s ? new Float32Array(0) : patchRays(q.B, s, Math.round((cells[j].up ? 3 : 1) * opt.varRays * (0.6 + WS[w] / 10)))))) }); }; } cache.set(key, g); } return g; };
    let fine = false; const near = (hc) => { if (fine) return clamp(Math.round(hc / 2.5) * 2.5, -42.5, 42.5); let b = REFS[0]; for (const r of REFS) if (Math.abs(r - hc) < Math.abs(b - hc)) b = r; return b; };
    const nearV = (vt) => (Math.abs(vt) > 0.5 ? Math.round(vt / 0.6) * 0.6 : 0), refine = () => { for (let j = 0; j < n; j++) wipe(j); fine = true; vOn = vars.length > 0; cache.clear(); for (let j = 0; j < n; j++) { const a = st.aim[j]; set(j, a.w, a.hc, a.vt); } };
    const wipe = (j) => { const b = st.Bj[j], o = st.agg[j]; for (let k = 0; k < K; k++) st.I[k] -= b[k]; b.fill(0); if (st.Gj[j]) { for (let k = 0; k < st.G.length; k++) st.G[k] -= st.Gj[j][k]; st.Gj[j].fill(0); } st.use -= o[0]; st.all -= o[1]; st.fg -= o[2]; st.agg[j] = [0, 0, 0]; };
    let gH = new Float64Array(0), gV = gH, gC = gH, runs = [];
    const KR = task.kr, vars = (opt.variants || []).map((b) => { const Bv = variantOf(B, b), I = new Float64Array(KR); for (let k = 0; k < KR; k++) I[k] = directCd(Bv, H[k], Vv[k]); return { b, B: Bv, I, Bj: Array.from({ length: n }, () => new Float32Array(KR)), T: new Float32Array(KR) }; }), vI = new Float64Array(KR); let vOn = false, vPen = 0;
    const base = new Float64Array(K); for (let k = 0; k < K; k++) base[k] = directCd(B, H[k], Vv[k]);
    const st = { aim: new Array(n).fill(null), I: Float64Array.from(base), Bj: Array.from({ length: n }, () => new Float32Array(K)), G: new Float64Array(0), Gj: [], use: 0, all: 0, fg: 0, agg: Array.from({ length: n }, () => [0, 0, 0]) };
    const T = new Float32Array(K), tI = new Float64Array(K); let TG = new Float32Array(0), tG = new Float64Array(0);
    const fill = (g, dh, dv, HH, VV, out) => { const h0 = g.h0 + dh, v0 = g.v0 + dv, h1 = h0 + g.nh * g.st, v1 = v0 + g.nv * g.st; for (let k = 0; k < out.length; k++) { const h = HH[k], v = VV[k]; out[k] = h > h0 && h < h1 && v > v0 && v < v1 ? at(g, h - dh, v - dv) : 0; } };
    // ---- the terms
    function reachOf(I, blend) {
      let m = 0; const ds = {};
      for (const r of task.roads) {
        const d2 = r.sides.map((S) => { let pe = 0, ps = 0; for (const q of S) { let E = 0; for (const c of [q[1], q[2]]) E += I[c[0]] * c[1]; if (E < 5) { if (!ps) return 10 * Math.max(0, E) / 5 * 0.5; return ps + (q[0] - ps) * Math.log(pe / 5) / Math.log(pe / Math.max(E, 1e-3)); } pe = E; ps = q[0]; } return ps; });
        const lo = Math.min(...d2), hi = Math.max(...d2), d = lo + blend * (hi - lo); ds[r.k] = d; m += r.w * reachF(d, r.full, r.tight);
      }
      return { m, ds };
    }
    // regulation and supplemental rows, and the level edge: 0 when every row clears its bound by `M` (a natural-log margin)
    function rowPen(I, M, rows) {
      let pen = 0;
      for (const r of task.rows) {
        let best = Infinity, bv = null;
        for (let c = 0; c < r.opt.length; c++) { const o = r.opt[c], t = r.top && r.top[c]; let lo = Infinity, hi = 0; if (r.min) for (let k = 0; k < o.length; k++) { const x = I[o[k]]; if (x < lo) lo = x; } if (t) for (let k = 0; k < t.length; k++) { const x = I[t[k]]; if (x > hi) hi = x; } const x = Math.min(r.min ? Math.log(Math.max(lo, 1) / r.min) : 9, r.max ? Math.log(r.max / Math.max(hi, 1)) : 9); if (-x < best) { best = -x; if (rows) bv = [lo, hi]; } }
        const m = M * r.mk, h = (best + m) / m; if (h > 0) pen += h < 1 ? 0.05 * h * h : 0.05 + 0.1 * (h - 1) + 0.12 * Math.min(1, h - 1);
        if (rows) rows.push({ name: r.name, x: -best, lo: bv[0], hi: bv[1], min: r.min, max: r.max });
      }
      if (task.cut.length) {                            // v where each scan first reaches 900 cd from above
        let e; for (const lv of [500, 900, 2500]) {
          e = task.cut.map((a) => { let p = null; for (const [v, k] of a) { const x = Math.log(Math.max(I[k], 1) / lv); if (x >= 0) return p ? v + 0.05 * x / (x - p) : v; p = x; } return -0.9; });
          for (const i of [0, 2, 3, 4]) { const d = (Math.abs(e[i] - e[1]) - (i > 2 ? 0.15 : 0.05)) / task.cutMax; if (d > 0) pen += i > 2 ? 0.01 * d : 0.05 * d; }
        }
        /* The judge takes each scan's STEEPEST 0.1 deg step as its edge.  Two steps of like size at different heights make it hop between them, so find the
         * height all three scans share, and ask every rival step elsewhere to be clearly weaker (25 %) than the shared one. */
        const G = task.cut.slice(0, 3).map((a) => {
          const n = a.length, y = a.map(([, k]) => Math.log(Math.max(I[k], 1))), z = y.map((_, i) => { let sw = 0, t = 0; for (let q = -2; q <= 2; q++) if (i + q >= 0 && i + q < n) { const w = [1, 0.607, 0.135][Math.abs(q)]; sw += w; t += w * y[i + q]; } return t / sw; }), g = [];
          for (let i = 0; i + 2 < n; i++) g.push(z[i + 2] - z[i]); return g;
        });
        const near = (g, i) => Math.max(g[i], g[i - 1] || 0, g[i + 1] || 0); let at = 0, top = -1;
        for (let i = 0; i < G[0].length; i++) { const x = Math.min(near(G[0], i), near(G[1], i), near(G[2], i)); if (x > top) { top = x; at = i; } }
        let rival = 0; for (const g of G) { let r = 0; for (let i = 0; i < g.length; i++) if (Math.abs(i - at) > 2 && g[i] > r) r = g[i]; const x = Math.log(Math.max(r, 1e-6) / (0.75 * Math.max(near(g, at), 1e-3))); if (x > 0) { pen += 0.4 * Math.min(x, 0.7); rival = Math.max(rival, x); } }
        if (rows) { rows.edge = e; rows.rival = rival; rows.edgeAt = 1 - 0.05 * (at + 1); }
      }
      return pen;
    }
    function terms(I, G, agg, blend, full) {
      const R = reachOf(I, blend); let mx = 0, mn = Infinity;
      for (const s of task.uni) { let e = 0; for (const q of s) for (const c of q) e += I[c[0]] * c[1]; if (e > mx) mx = e; if (e < mn) mn = e; }
      const L = Math.log10(mx / Math.max(mn / 1, 1e-6)), uni = clamp(0.25 * (2.5 - L) / 2.5, -0.1, 0.25), sh = agg[2] / Math.max(1e-6, agg[1]), b4 = sh <= 0.05 ? 0.1 + 0.02 * (0.05 - sh) : sh <= 0.15 ? 0.1 * (0.15 - sh) / 0.1 : -0.25 * (sh - 0.15) / 0.85;
      const rows = full ? [] : null; let pen = rowPen(I, task.margin, rows);
      if (opt.even > 0) { let q = 0, m = 0; for (const a of task.even) for (let k = 1; k + 1 < a.length; k++) { const d = Math.abs(Math.log((I[a[k]] + 300) ** 2 / ((I[a[k - 1]] + 300) * (I[a[k + 1]] + 300)))) - 0.25; m++; if (d > 0) q += d * d; } pen += opt.even * q / m; }
      let sky = 0; for (const k of task.sky) if (I[k] > sky) sky = I[k]; const skyP = clamp(0.05 * Math.log2(Math.max(1, sky) / 520), 0, 0.25);
      let pk = 0; for (const k of task.hot) if (I[k] > pk) pk = I[k]; const peak = clamp(0.05 * (pk - 30000) / 30000, 0, 0.05);
      let x1 = 0, x2 = 0, x3 = 0; for (const q of runs) { let d; if (q.wait) { let e = 0; for (let k = q.a; k < q.b; k++) e += G[k] * gC[k]; d = waitDose(e); } else { let x = 0, s = 0, first = true; for (let k = q.a; k < q.b; k += 2) { const y = Math.log2(1 + (G[k] * gC[k] + G[k + 1] * gC[k + 1]) / GBASE); if (first) { x = y; first = false; } else x += (y - x) * (y > x ? q.ku : q.kd); s += x * q.dt; } d = s + x * 2.7916; }
        const e = q.w * Math.max(0, d - q.free * 0.9); if (e > x1) { x3 = x2; x2 = x1; x1 = e; } else if (e > x2) { x3 = x2; x2 = e; } else if (e > x3) x3 = e; }
      const gl = Math.min(1, Math.pow((x1 + x2 + x3) / 93, 1.35)), eff = 0.7 + 2 / 3 * agg[0] / B.power;
      const S = R.m * (1 + uni + b4 + peak) * eff * (1 - skyP) * (1 - gl) * Math.exp(-pen);
      return full ? { S, reach: R.m, ds: R.ds, uni, b4, sh, peak, pk, eff, sky, gl, pen, rows } : S;
    }
    const setGlare = (I0) => {                          // the worst situations now, one run each, thinned to 0.3 s steps
      const g = glareOf(sits, I0), hs = [], vs = [], cs = []; runs = [];
      for (const nm of new Set(g.worst.concat(['0/0', 'bump', 'wait crown']))) { const s = sits.find((q) => q.name === nm), a = hs.length; if (s.wait) { for (const q of s.wait) { hs.push(q[0]); vs.push(q[1]); cs.push(q[2]); } runs.push({ wait: true, a, b: hs.length, w: s.w, free: s.free }); continue; }
        let br = s.runs[0], bd = -1; for (const r of s.runs) { const d = runDose(r.map((x) => x.reduce((t, q) => t + q[2] * I0(q[0], q[1]), 0)), s.dt); if (d > bd) { bd = d; br = r; } }
        for (let i = 0; i < br.length; i += 3) for (let k = 0; k < 2; k++) { const q = br[i][k] || [0, 60, 0]; hs.push(q[0]); vs.push(q[1]); cs.push(q[2]); }
        runs.push({ a, b: hs.length, w: s.w, free: s.free, dt: 0.3, ku: 1 - Math.exp(-0.3 / 0.4), kd: 1 - Math.exp(-0.1) }); }
      gH = Float64Array.from(hs); gV = Float64Array.from(vs); gC = Float64Array.from(cs); TG = new Float32Array(gH.length); tG = new Float64Array(gH.length); st.Gj = st.aim.map((a) => { const o = new Float32Array(gH.length); if (a) { const g = gridFor(...a.key); if (g) fill(g, a.hc - g.ref, a.vt - g.rv, gH, gV, o); } return o; });
      st.G = new Float64Array(gH.length); for (const o of st.Gj) for (let k = 0; k < o.length; k++) st.G[k] += o[k];
      return g;
    };
    const aggOf = (g, dh, dv) => [lmIn(g, dh, dv, -45, 45, -30, 2), lmIn(g, dh, dv, -30, 30, -15, 5), lmIn(g, dh, dv, -30, 30, -15, -4)];
    const total = () => [st.use, st.all, st.fg];
    function trial(j, w, hc, vt, blend, floor) {
      const ref = near(hc), rv = nearV(vt), g = gridFor(j, w, ref, rv); if (!g) return -1; const dv = vt - rv; fill(g, hc - ref, dv, H, Vv, T); fill(g, hc - ref, dv, gH, gV, TG); const a = aggOf(g, hc - ref, dv), o = st.agg[j], b = st.Bj[j], c = st.Gj[j];
      for (let k = 0; k < K; k++) tI[k] = st.I[k] - b[k] + T[k]; for (let k = 0; k < TG.length; k++) tG[k] = st.G[k] - (c ? c[k] : 0) + TG[k];
      const S = terms(tI, tG, [st.use - o[0] + a[0], st.all - o[1] + a[1], st.fg - o[2] + a[2]], blend, false); if (!vOn || S < floor) return S;
      let p = 0; vars.forEach((q, i) => { const c = q.Bj[j]; fill(g.vs[i], hc - ref, dv, H, Vv, q.T); for (let k = 0; k < KR; k++) vI[k] = q.I[k] - c[k] + q.T[k]; p += rowPen(vI, 0.5 * task.margin, null); }); return S * Math.exp(-opt.varW * p);
    }
    function set(j, w, hc, vt) {
      const ref = near(hc), rv = nearV(vt), dv = vt - rv, g = gridFor(j, w, ref, rv), b = st.Bj[j], o = st.agg[j]; for (let k = 0; k < K; k++) st.I[k] -= b[k]; if (st.Gj[j]) for (let k = 0; k < st.G.length; k++) st.G[k] -= st.Gj[j][k]; st.use -= o[0]; st.all -= o[1]; st.fg -= o[2];
      fill(g, hc - ref, dv, H, Vv, b); if (st.Gj[j]) { fill(g, hc - ref, dv, gH, gV, st.Gj[j]); for (let k = 0; k < st.G.length; k++) st.G[k] += st.Gj[j][k]; } const a = aggOf(g, hc - ref, dv); st.agg[j] = a; for (let k = 0; k < K; k++) st.I[k] += b[k]; st.use += a[0]; st.all += a[1]; st.fg += a[2]; if (vOn) vars.forEach((q, i) => { const c = q.Bj[j]; for (let k = 0; k < KR; k++) q.I[k] -= c[k]; fill(g.vs[i], hc - ref, dv, H, Vv, c); for (let k = 0; k < KR; k++) q.I[k] += c[k]; }); st.aim[j] = { w, hc, vt, key: [j, w, ref, rv] };
    }
    const beam = (h, v) => { let e = directCd(B, h, v); for (const a of st.aim) if (a) { const g = gridFor(...a.key); if (g) e += at(g, h - (a.hc - g.ref), v - a.vt + g.rv); } return e; };
    // the summed beam on a regular grid, for the glare model's many lookups
    const beamGrid = () => { const g = { h0: -40, v0: -8, st: 0.2, nh: 400, nv: 100, W: 401, I: new Float32Array(401 * 101) }, HH = new Float64Array(401 * 101), VV = new Float64Array(401 * 101), t = new Float32Array(401 * 101); for (let j = 0; j <= 100; j++) for (let i = 0; i <= 400; i++) { HH[j * 401 + i] = -40 + i * 0.2; VV[j * 401 + i] = -8 + j * 0.2; } for (const a of st.aim) if (a) { const q = gridFor(...a.key); if (!q) continue; fill(q, a.hc - q.ref, a.vt - q.rv, HH, VV, t); for (let k = 0; k < t.length; k++) g.I[k] += t[k]; } return (h, v) => at(g, h, v); };
    const varPen = () => (vOn ? vars.map((q) => { const rows = []; return { pen: rowPen(q.I, 0.5 * task.margin, rows), rows }; }) : []);
    const eval_ = (blend, full) => { const r = terms(st.I, st.G, total(), blend, full), k = Math.exp(-opt.varW * varPen().reduce((a, q) => a + q.pen, 0)); if (!full) return r * k; r.vars = varPen(); r.robust = r.S * k; return r; };
    return { st, trial, set, refine, gridOf: gridFor, eval: eval_, setGlare, beamGrid, beam, cache };
  }

  function optimise(M, cells, B, o, resume) {
    const n = cells.length; let seed = 12345; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const order = cells.map((c, j) => [j, Math.hypot(c.P[1] - B.pos[1], c.P[2] - B.pos[2])]).sort((a, b) => b[1] - a[1]).map((x) => x[0]), v0 = o.v0;
    // start: a plain wide low beam
    if (!resume) order.forEach((j, i) => { const c = cells[j]; if (c.up === 3) M.set(j, 2, 2, 1.1); else if (c.up) M.set(j, 5, c.up === 1 ? -4 : 5, 4.6); else M.set(j, 4, -14 + 28 * ((i * 0.618034) % 1), v0); });
    const glare = () => M.setGlare(M.beamGrid()); glare(); let cur = M.eval(o.blend, false); const log = [];
    const HC = []; for (let h = -24; h <= 24; h += 2) HC.push(h); if (o.maxH > 32) HC.push(-36, -32, -28, 28, 32, 36);
    for (let sw = 0; sw < o.sweeps; sw++) {
      const wide = !resume && sw < o.wide, blend = !resume && sw < o.sweeps * 0.6 ? o.blend : 0; if (!resume && sw === o.wide) M.refine(); if (sw) { glare(); } cur = M.eval(blend, false); let moved = 0;
      const ord = order.slice(); if (sw) for (let i = n - 1; i > 0; i--) { const k = Math.floor(rnd() * (i + 1)); const t = ord[i]; ord[i] = ord[k]; ord[k] = t; }
      for (const j of ord) {
        const c = cells[j], a = M.st.aim[j]; let best = c.maxH && Math.abs(a.hc) > c.maxH ? -1 : cur + 1e-7, b = null; const tryIt = (w, hc, vt) => { if (w < 0 || w >= WS.length || Math.abs(hc) > (c.maxH || o.maxH)) return; const s = M.trial(j, w, hc, vt, blend, best); if (s > best) { best = s; b = [w, hc, vt]; } };
        if (c.up === 3) { for (let w = 2; w < 5; w++) for (const hc of wide ? [1.5, 2, 2.5] : [a.hc - 0.3, a.hc, a.hc + 0.3]) if (Math.abs(hc - 2) <= WS[w] - 1.7) for (const vt of wide ? [0.7, 0.9, 1.1, 1.3, 1.5, 1.7, 2] : [a.vt - 0.1, a.vt, a.vt + 0.1]) tryIt(w, hc, vt); }
        else if (c.up) { for (let w = 2; w < WS.length; w++) for (const hc of wide ? [-9, -6, -3, 0, 3, 6, 9] : [a.hc - 1, a.hc, a.hc + 1]) for (const vt of wide ? [2, 3, 3.6, 4.2, 4.8, 5.4, 6] : [a.vt - 0.2, a.vt, a.vt + 0.2]) tryIt(w, hc, vt); }
        else if (wide) { for (let w = 0; w < WS.length; w++) for (const hc of HC) tryIt(w, hc, v0 + (sw ? a.vt - v0 : 0)); if (b) { M.set(j, ...b); cur = best; b = null; } const q = M.st.aim[j]; for (const dv of o.drops) tryIt(q.w, q.hc, v0 + dv); }
        else { if (best < 0) for (let h = -c.maxH; h <= c.maxH; h += c.maxH / 5) for (const w of [0, 2, 4, 6]) tryIt(w, h, a.vt); for (const dw of [-1, 0, 1]) for (const dh of [-3, -1, -0.4, 0, 0.4, 1, 3]) tryIt(a.w + dw, a.hc + dh, a.vt); for (const dv of [-0.4, -0.15, -0.06, 0.06, 0.15, 0.4]) if (a.vt + dv <= v0 + o.raise + 1e-9) tryIt(a.w, a.hc, a.vt + dv); for (let k = 0; k < 6; k++) tryIt(Math.floor(rnd() * WS.length), -24 + 48 * rnd(), rnd() < 0.7 ? a.vt : v0 + o.drops[Math.floor(rnd() * o.drops.length)]); }
        if (b) { M.set(j, ...b); cur = best; moved++; }
      }
      log.push(cur.toFixed(3) + '/' + moved);
    }
    glare(); return { log, res: M.eval(0, true), S: M.eval(0, false) };
  }

  // the patch as it will be returned: inside the housing (measured as the host does), shrunk if it is not
  function fitPatch(B, env, cell, aim, sign, rims, id, refl) {
    let c = cell; for (let it = 0; it < 12; it++) {
      const s = makePatch(B, c, aim.hc, WS[aim.w] * sign, aim.vt, rims, id, refl); let ok = !!s;
      if (s) { const G = RF.Geo.compile([s]); for (const poly of RF.Geo.outline(G, 0)) for (const p of poly) if (!RF.Geo.envInside(env, p, -1e-4) || V.dist(p, B.pos) < (env.keepOut || 0) + 0.3) ok = false; }
      if (ok) return s; const P = cell.P, k = 1 - 0.04 * (it + 1); c = Object.assign({}, cell, { poly: cell.poly.map(([y, z]) => [P[1] + (y - P[1]) * k, P[2] + (z - P[2]) * k]) });
    }
    return null;
  }
  // two small patches for the light above the cut-off (sign points): slices of a cell straight above / below the bulb
  function splitUp(B, cells, f, target, stepCd) {
    const out = []; const pick = (sgn) => { let b = null, bd = 1e9; for (const c of cells) if (!c.up) { const y = c.P[1] - B.pos[1], z = c.P[2] - B.pos[2], d = Math.abs(y) + Math.abs(z * sgn - 1.9 * f); if (d < bd) { bd = d; b = c; } } return b; };
    for (const [sgn, k] of [[1, 1], [-1, 2]]) {
      const c = pick(sgn), i = cells.indexOf(c), ys = c.poly.map((p) => p[0]), y0 = Math.min(...ys), y1 = Math.max(...ys), r2 = (c.P[1] - B.pos[1]) ** 2 + (c.P[2] - B.pos[2]) ** 2, x = c.P[0] - B.pos[0], D2 = r2 + x * x, perA = B.lum * (2 * B.r * B.L * Math.sqrt(r2 / D2)) / D2 , frac = clamp(target / (perA * c.area), 0.06, 0.6), ym = y0 + (y1 - y0) * frac;
      const up = Object.assign(cellOf(B, f, tidy(clipHalf(c.poly, 1, 0, ym))), { up: k }), rest = cellOf(B, f, tidy(clipHalf(c.poly, -1, 0, -ym))); cells.splice(i, 1, rest, up);
    }
    /* the step just above the cut-off, right of centre (0.5U and 1.5U, 1R-3R): a slice of a far side patch, whose filament image is a level bar about
     * 3 deg long and 1 deg tall.  Far patches also move least when the bulb is off. */
    let b = null, bs = -1; for (const c of cells) if (!c.up) { const y = Math.abs(c.P[1] - B.pos[1]), z = Math.abs(c.P[2] - B.pos[2]), q = y - 3 * z; if (q > bs || !b) { bs = q; b = c; } }
    const ys = b.poly.map((p) => p[0]), y0 = Math.min(...ys), y1 = Math.max(...ys), frac = clamp(stepCd / (0.86 * B.lum * b.area), 0.08, 0.6), side = b.P[1] > B.pos[1] ? 1 : -1, cutY = side > 0 ? y1 - (y1 - y0) * frac : y0 + (y1 - y0) * frac, i = cells.indexOf(b);
    cells.splice(i, 1, cellOf(B, f, tidy(clipHalf(b.poly, side, 0, side * cutY))), Object.assign(cellOf(B, f, tidy(clipHalf(b.poly, -side, 0, -side * cutY))), { up: 3 }));
    return cells;
  }

  // the longest focal length whose vertex still fits behind the bulb, with room for the patches' own relief
  function maxFocal(B, env) {
    let f = 5; while (f < 80 && RF.Geo.envInside(env, [B.pos[0] - f - 1.8, B.pos[1], B.pos[2]], -0.004)) f += 0.25;
    // a housing that curves in behind the bulb (ellipsoid, bulb off centre) pinches a long bowl part-way out: shorten until its outline is whole
    const pinched = (q) => { const st = [], hull = outlineOf(env, B, q, st); return areaOf(st) < 0.97 * areaOf(hull); }; while (f > 9 && pinched(f)) f -= 0.5; return f;
  }
  function design(input, o) {
    const src = input.source, env = input.envelope, B = bulbOf(src, input.fixed), refl = input.limits.reflectivity, task = makeTask(input.spec, o.margin), sits = o.sits || glareSituations(), f = Math.min(o.f, maxFocal(B, env));
    const cells = splitUp(B, cellsOf(env, B, f, input.limits.maxFacets - 3, o.aspect), f, o.upLm, o.stepCd), M = makeModel(B, cells, task, sits, { refl, lost: o.lost, env, sign: o.sign, rays: o.rays, fineX: o.fineX, even: o.even, variants: o.variants, varW: o.varW, varRays: o.varRays }), r = optimise(M, cells, B, o), rims = rimPoints(B);
    const build = () => cells.map((c, j) => fitPatch(B, env, c, M.st.aim[j], o.sign, rims, 'f' + j, refl)).filter(Boolean);
    return { build, r, M, cells, B, f, get surfaces() { return build(); } };
  }
  const DEF = { f: 26, aspect: 1.6, margin: 0.25, v0: 0, sign: 1, rays: 2500, fineX: 3, even: 0.5, varW: 0.3, varRays: 2500, sweeps: 14, wide: 2, blend: 0.3, drops: [0, -0.3, -0.7, -1.2, -2], raise: 0.3, upLm: 6, stepCd: 1150, lost: 0.95, maxH: 30, rounds: 3, checkRays: 400000,
    // legal bulbs that are not the nominal one (UN R37 sized tolerances), checked on every row during the refinement
    variants: [{ base: [0.15, 0.15], tip: [0.15, 0.15] }, { base: [-0.12, -0.18], tip: [0.12, -0.12] }, { base: [0.12, -0.18], tip: [-0.12, -0.12] }, { base: [0, 0.15], tip: [0, -0.15], along: 0.2 }, { base: [0, -0.15], tip: [0, 0.15], along: -0.2, size: 0.95, lumens: 1.1 }] };
  const QUICK = { sweeps: 3, wide: 2, fineX: 1.5, rays: 1500, variants: [] };

  const api = { bulbOf, variantOf, rimPoints, makePatch, patchRays, gridOf, at, dirOf, directCd, cellsOf, makeTask, glareSituations, glareOf, reachF, design, maxFocal, solveLamp, DEF, QUICK, WS };
  if (typeof globalThis !== 'undefined' && globalThis.HL_DEV) globalThis.HL_DEV.api = api;

  // light leaving each patch, and how much of it meets anything else in the lamp (lm)
  function rehit(input, S, N) {
    const sc = { source: input.source, emitters: [], target: input.target, envelope: input.envelope, modeA: { paint: null }, sim: { rays: N, res: 20, bounces: 1, floor: 0.001, seed: input.seed | 0 } };
    const P = RF.Engine.prepare(sc, S.concat(input.fixed || [])), c = RF.Engine.newCtx(P, N, 0); RF.Engine.traceRange(c, 0, N); return S.map((s, k) => ({ out: c.occ.out1K[k], lost: c.occ.blockedK[k] }));
  }
  /* Which focal length suits this housing: a long one makes small images (sharp, little foreground), a short one catches more light.  A quick search
   * at a few lengths settles it, then one full search. */
  function solveLamp(input, over, tools) {
    const B = bulbOf(input.source, input.fixed), fm = maxFocal(B, input.envelope), sits = glareSituations(), notes = [], o = Object.assign({}, DEF, { sits }, over || {});
    const fs = [...new Set([1, 0.82, 0.67].map((k) => Math.min(34, fm) * k).filter((f) => f > 10 || f === Math.min(34, fm)))]; let best = null;
    if (over && over.f) best = { f: over.f }; else for (const [i, f] of fs.entries()) { const d = design(input, Object.assign({}, o, QUICK, { f })); notes.push('f ' + f.toFixed(1) + ' mm: ' + d.r.S.toFixed(3)); if (!best || d.r.S > best.S) best = { S: d.r.S, f }; if (tools) tools.progress(0.12 * (i + 1)); }
    const d = design(input, Object.assign({}, o, { f: best.f })); if (tools) tools.progress(0.7);
    /* What the model cannot see: light from one patch that runs into another.  Trace the lamp with a single bounce allowed, so every second hit ends the
     * ray and is booked on the patch it came from; tell the model each patch's real share, and pull in the aims that lose too much. */
    for (let k = 0; k < o.rounds; k++) {
      const S = d.build(), hit = rehit(input, S, o.checkRays), last = k === o.rounds - 1; let worst = 0, pulled = 0; const seen = new Map(S.map((q, i) => [+q.id.slice(1), hit[i]]));
      d.cells.forEach((c, j) => { const h = seen.get(j); if (!h || !(h.out > 0.2)) return; const x = h.lost / h.out; worst = Math.max(worst, x * h.out); c.keep = clamp(1 - x, 0.5, 1); if (!last && x > 0.07 && h.lost > 0.6) { const q = Math.abs(d.M.st.aim[j].hc); if (q > 6) { c.maxH = Math.max(5, q * 0.72); pulled++; } } });
      d.M.refine(); d.r = optimise(d.M, d.cells, B, Object.assign({}, o, { sweeps: last ? 3 : 2, raise: o.raise }), true); notes.push('check ' + (k + 1) + ': re-hit ' + hit.reduce((a, h) => a + h.lost, 0).toFixed(0) + ' lm, worst patch ' + worst.toFixed(1) + ' lm, ' + pulled + ' aims pulled in'); if (tools) tools.progress(0.7 + 0.1 * (k + 1));
    }
    notes.push('chosen f ' + best.f.toFixed(1) + ' mm; predicted score ' + d.r.S.toFixed(3) + ', with off-nominal bulbs ' + d.r.res.robust.toFixed(3));
    return Object.assign(d, { notes });
  }
  RF.Solvers.register({ id: 'edge-mosaic', name: 'Edge mosaic (halogen low beam)', version: '1.0', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0, help: 'not used: the housing and the bulb clearance decide' }],
    solve(input, settings, tools) {
      if (!input.spec) throw new Error('edge-mosaic needs Spec mode (input.spec): it designs to a beam regulation, not to a painting');
      const d = solveLamp(input, null, tools), surfaces = d.build(); if (tools) tools.progress(1);
      return { surfaces, needs: { bounces: 3 }, notes: d.notes };
    } });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
