/* Flux headlamp bench: opus56-hl-v14-clean's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-hl-v14-clean--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* hl-mosaic: a US low beam (FMVSS 108 LB2V) for an axial single-filament halogen bulb in any housing.
 * One stepped reflector of up to 100 two-curvature facets on a paraboloid shell.  Every facet throws an image of the filament; the
 * solver knows that image (a numeric kernel in degrees, computed from the facet's real quadric), so the whole beam is a sum of kernels
 * and can be judged in microseconds: regulation rows, cut-off scans, 5 lx reach on 18 roads, glare tracks, uniformity, lumens.
 * A seeded annealer then moves / reshapes facets against that judge.  See NOTES.md. */
(function () {
  'use strict';
  const RF = (typeof globalThis !== 'undefined' ? globalThis : this).RF, V = RF.V;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const DV0 = 0.025;

  // ------------------------------------------------------------------ small helpers
  function rngOf(seed) { let a = (seed ^ 0x9e3779b9) >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const dirOf = (h, v) => { const H = h * D2R, W = v * D2R, c = Math.cos(W); return [c * Math.cos(H), -c * Math.sin(H), Math.sin(W)]; };

  // ------------------------------------------------------------------ the filament as every facet point sees it
  function sourceOf(src, vr) {
    vr = vr || {};
    const size = vr.size || 1, base = vr.base || [0, 0], tip = vr.tip || [0, 0], L = src.length * size, R = src.radius * size, P = src.power * (vr.lumens || 1);
    let ax = V.norm(src.axis), pos = src.pos.slice();
    if (vr.base || vr.tip || vr.along) { const a = [L, tip[0] - base[0], tip[1] - base[1]]; ax = V.norm(a); pos = [pos[0] + (vr.along || 0), pos[1] + (base[0] + tip[0]) / 2, pos[2] + (base[1] + tip[1]) / 2]; }
    return { pos, ax, L, R, power: P, lum: P / (Math.PI * 2 * Math.PI * R * (L + R)) };       // lum: cd/mm2 (Lambertian skin)
  }

  // ------------------------------------------------------------------ shell and facet cells
  function shrink(env, m) { const e = JSON.parse(JSON.stringify(env)); e.half = e.half.map((h) => Math.max(1, h - m)); return e; }
  function shellPoint(S, f, rho, phi) { return [S[0] + rho * rho / (4 * f) - f, S[1] + rho * Math.cos(phi), S[2] + rho * Math.sin(phi)]; }
  function rimOf(env, S, f, phi, r0) {
    let lo = r0; if (!RF.Geo.envInside(env, shellPoint(S, f, r0, phi))) return 0;
    let hi = r0; while (hi < 2000) { hi += 1; if (!RF.Geo.envInside(env, shellPoint(S, f, hi, phi))) break; lo = hi; }
    for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (RF.Geo.envInside(env, shellPoint(S, f, m, phi))) lo = m; else hi = m; }
    return lo;
  }
  // flux (share of the filament's sin-lobe) between rho 0 and rho on one azimuth, per radian: closed form of int sin^2(theta) dtheta
  function fluxTo(f, rho) { const th = Math.PI - 2 * Math.atan(rho / (2 * f)); const F = (t) => t / 2 - Math.sin(2 * t) / 4; return (F(Math.PI) - F(th)) / (Math.PI * Math.PI); }
  function layout(input, f, o) {
    const S = input.source.pos, env = shrink(input.envelope, o.margin), r0 = o.hole, NS = o.sectors, NR = o.rings;
    const N = 720, cum = new Float64Array(N + 1), rim = new Float64Array(N + 1);
    for (let i = 0; i <= N; i++) rim[i] = rimOf(env, S, f, 2 * Math.PI * i / N, r0);
    for (let i = 0; i < N; i++) cum[i + 1] = cum[i] + Math.max(0, fluxTo(f, Math.max(r0, rim[i])) - fluxTo(f, r0)) + 1e-4;
    const inv = (c) => { let i = 0; const t = ((c % cum[N]) + cum[N]) % cum[N]; while (i < N - 1 && cum[i + 1] < t) i++; return 2 * Math.PI * (i + (t - cum[i]) / (cum[i + 1] - cum[i])) / N + (c < 0 ? -2 * Math.PI : 0); };
    const R = (phi) => { const x = (((phi / (2 * Math.PI)) % 1) + 1) % 1 * N, i = Math.floor(x), k = x - i; return rim[i] * (1 - k) + rim[(i + 1) % N] * k; };
    const cells = [], bnd = []; for (let s = 0; s <= NS; s++) bnd.push(inv((s - 0.5) * cum[N] / NS)); for (let s = 1; s <= NS; s++) while (bnd[s] < bnd[s - 1]) bnd[s] += 2 * Math.PI;
    const tk = (k) => Math.pow(k / NR, o.power), rr = (phi, k) => { const q = R(phi) - 0.02; return r0 + (q - r0) * tk(k); };
    for (let k = 0; k < NR; k++) for (let s = 0; s < NS; s++) {
      const a = bnd[s], b = bnd[s + 1]; if (R(a) < r0 + 2 || R(b) < r0 + 2 || R((a + b) / 2) < r0 + 2) continue;
      const pts = [shellPoint(S, f, rr(a, k), a), shellPoint(S, f, rr(b, k), b)];
      if (k < NR - 1) pts.push(shellPoint(S, f, rr(b, k + 1), b), shellPoint(S, f, rr(a, k + 1), a));
      else { const M = 8; for (let i = M; i >= 0; i--) { const p = a + (b - a) * i / M; pts.push(shellPoint(S, f, rr(p, NR), p)); } }
      const m = (a + b) / 2; cells.push({ ring: k, sector: s, phi: m, P: shellPoint(S, f, (rr(m, k) + rr(m, k + 1)) / 2, m), pts });
    }
    return cells;
  }
  function hull2(p) { const q = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), c = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), h = [];
    for (let pass = 0; pass < 2; pass++) { const st = h.length; for (const x of pass ? q.slice().reverse() : q) { while (h.length >= st + 2 && c(h[h.length - 2], h[h.length - 1], x) <= 1e-9) h.pop(); h.push(x); } h.pop(); } return h; }
  // precompute what never changes: convex outline, quasi-random points on it, its flat area
  function prepCells(cells, S0, nPts) {
    for (const c of cells) {
      const s = V.norm(V.sub(S0, c.P)), n = V.norm(V.add(s, [1, 0, 0])), ex = V.inPlane(n, [0, 1, 0]), ey = V.cross(n, ex);
      const loc = c.pts.map((q) => { const d = V.sub(q, c.P); return [V.dot(d, ex), V.dot(d, ey), V.dot(d, n), q]; }), h = hull2(loc);
      if (!c.done) { c.pts = h.map((q) => q[3]); c.done = true; } c.n0 = n;
      const tri = []; let A = 0; for (let i = 1; i + 1 < h.length; i++) { const a = h[0], b = h[i], d = h[i + 1], ar = Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])) / 2; A += ar; tri.push([a, b, d, A]); }
      c.area = A; c.samp = new Float64Array(3 * nPts);
      for (let i = 0; i < nPts; i++) {
        const t = (i + 0.5) / nPts * A; let k = 0; while (k < tri.length - 1 && tri[k][3] < t) k++;
        let u = (0.5 + i * 0.7548776662466927) % 1, w = (0.5 + i * 0.5698402909980532) % 1; if (u + w > 1) { u = 1 - u; w = 1 - w; }
        const [a, b, d] = tri[k], p = [0, 1].map((m) => a[m] + u * (b[m] - a[m]) + w * (d[m] - a[m]));
        for (let m = 0; m < 3; m++) c.samp[3 * i + m] = p[0] * ex[m] + p[1] * ey[m];
      }
    }
    return cells;
  }

  // ------------------------------------------------------------------ one facet's image: a kernel of intensity around its aim
  const NSIL = 40, SIL = new Float64Array(NSIL); for (let i = 0; i < NSIL; i++) SIL[i] = (0.5 + i * 0.6180339887498949) % 1;
  let BUFH = new Float64Array(65536), BUFV = new Float64Array(65536), BUFW = new Float64Array(65536);
  // arctangent, 1e-5 rad worst (fits |t| <= 1; larger through the reciprocal)
  function atn(t) { if (t > 1) return Math.PI / 2 - atn(1 / t); if (t < -1) return -Math.PI / 2 - atn(1 / t); const q = t * t; return t * (0.99997726 + q * (-0.33262347 + q * (0.19354346 + q * (-0.11643287 + q * (0.05265332 - 0.0117212 * q))))); }
  function vergence(cell, aim, shape) {
    const a = dirOf(aim[0], aim[1]), y = [0, 1, 0], b1 = V.norm(V.sub(y, V.mul(a, V.dot(y, a)))), b2 = V.cross(a, b1), cr = Math.cos(shape[2] * D2R), sr = Math.sin(shape[2] * D2R);
    const u1 = V.add(V.mul(b1, cr), V.mul(b2, sr)), u2 = V.cross(a, u1); let e1 = 0, e2 = 0;
    for (const q of cell.pts) { const d = V.sub(q, cell.P); e1 = Math.max(e1, Math.abs(V.dot(d, u1))); e2 = Math.max(e2, Math.abs(V.dot(d, u2))); }
    return { vg: [Math.tan(shape[0] * D2R) / e1, Math.tan(shape[1] * D2R) / e2], ax: u1, a };
  }
  // absorbers square to the beam: the bulb's cap (disc) and our own hood (rectangle)
  const covers = (c, y, z) => (c.r2 ? (y - c.y) * (y - c.y) + (z - c.z) * (z - c.z) < c.r2 : y > c.y0 && y < c.y1 && z > c.z0 && z < c.z1);
  // the bare filament's own intensity towards (h, v), past the cap and the hood
  function directCd(src, caps, h, v) {
    const d = dirOf(h, v), ct = V.dot(d, src.ax), st = Math.sqrt(Math.max(0, 1 - ct * ct)); let open = 0; const N = 24;
    for (let i = 0; i < N; i++) { const o = V.madd(src.pos, src.ax, src.L * ((i + 0.5) / N - 0.5)); let hid = false; for (const c of caps) { const t = (c.x - o[0]) / d[0]; if (t > 0 && covers(c, o[1] + t * d[1], o[2] + t * d[2])) { hid = true; break; } } if (!hid) open++; }
    return src.lum * (2 * src.R * src.L * st + Math.PI * src.R * src.R * Math.abs(ct)) * open / N;
  }
  // can the cap or the hood come between this cell and the filament, or in the way of its beam?  (most cells: no, and the test is worth skipping)
  function blockable(cell, M) {
    for (const c of M.caps) { const R = c.r2 ? Math.sqrt(c.r2) : Math.hypot(Math.max(Math.abs(c.y0 - M.S0[1]), Math.abs(c.y1 - M.S0[1])), c.z1 - M.S0[2]), xt = M.S0[0] + M.src.L / 2 + 0.3;
      for (const q of cell.pts) { const r = Math.hypot(q[1] - M.S0[1], q[2] - M.S0[2]); if (q[0] < c.x) { if (r - (c.x - q[0]) * 1.3 < R + 1.5) return true; } else if ((r + 0.8) * (c.x - xt) / (q[0] - xt) < R + 1.5) return true; } }
    return false;
  }
  function kernel(cell, aim, shape, M) {
    const { vg, ax, a } = vergence(cell, aim, shape), S0 = M.S0, src = M.src, P = cell.P, reach = blockable(cell, M), Z = V.add(P, V.mul(a, 25000));
    const fq = RF.Geo.facetQuadric2(P, S0, Z, vg, ax), A = fq.A, b = fq.b, n = fq.n, nb = V.dot(n, b), An = [0, 1, 2].map((i) => A[3 * i] * n[0] + A[3 * i + 1] * n[1] + A[3 * i + 2] * n[2]), nAn = V.dot(n, An);
    const N = cell.samp.length / 3, ax0 = src.ax[0], ax1 = src.ax[1], ax2 = src.ax[2], sg = nb > 0 ? 1 : -1, dA = cell.area * Math.abs(V.dot(n, cell.n0)) / N, rho = M.rho, caps = reach ? M.caps : [];
    let cnt = 0, h0 = 1e9, h1 = -1e9, v0 = 1e9, v1 = -1e9, flux = 0;
    if (BUFH.length < N * NSIL) { BUFH = new Float64Array(N * NSIL); BUFV = new Float64Array(N * NSIL); BUFW = new Float64Array(N * NSIL); }
    for (let i = 0; i < N; i++) {
      let tx = cell.samp[3 * i], ty = cell.samp[3 * i + 1], tz = cell.samp[3 * i + 2]; const tn = tx * n[0] + ty * n[1] + tz * n[2]; tx -= tn * n[0]; ty -= tn * n[1]; tz -= tn * n[2];
      const Atx = A[0] * tx + A[1] * ty + A[2] * tz, Aty = A[3] * tx + A[4] * ty + A[5] * tz, Atz = A[6] * tx + A[7] * ty + A[8] * tz;
      const qc = tx * Atx + ty * Aty + tz * Atz + b[0] * tx + b[1] * ty + b[2] * tz, qb = 2 * (tx * An[0] + ty * An[1] + tz * An[2]) + nb, disc = qb * qb - 4 * nAn * qc; if (disc < 0) continue;
      const s = -2 * qc / (qb + (qb > 0 ? 1 : -1) * Math.sqrt(disc)), x = tx + s * n[0], y = ty + s * n[1], z = tz + s * n[2];
      let nx = 2 * (Atx + s * An[0]) + b[0], ny = 2 * (Aty + s * An[1]) + b[1], nz = 2 * (Atz + s * An[2]) + b[2]; const nl = sg / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= nl; ny *= nl; nz *= nl;
      const X = P[0] + x, Y = P[1] + y, W = P[2] + z; let dx = X - src.pos[0], dy = Y - src.pos[1], dz = W - src.pos[2]; const r2 = dx * dx + dy * dy + dz * dz, r = Math.sqrt(r2); dx /= r; dy /= r; dz /= r;
      const ct = dx * ax0 + dy * ax1 + dz * ax2, st = Math.sqrt(Math.max(1e-12, 1 - ct * ct));
      const e2x = (ax0 - ct * dx) / st, e2y = (ax1 - ct * dy) / st, e2z = (ax2 - ct * dz) / st, ux = dy * e2z - dz * e2y, uy = dz * e2x - dx * e2z, uz = dx * e2y - dy * e2x;
      const nn = nx * n[0] + ny * n[1] + nz * n[2], dAt = dA / Math.max(0.2, nn);
      // every facet point gets its own shift of the filament points: shared ones would leave 48 bright specks instead of an image
      const s1 = (0.5 + i * 0.4142135623730951) % 1, s2 = (0.5 + i * 0.7320508075688772) % 1;
      for (let k = 0; k < NSIL; k++) {
        const uu = 2 * ((k + s1) / NSIL) - 1, wf = SIL[k] + s2, hw = src.L / 2 * st + Math.abs(ct) * src.R * Math.sqrt(1 - uu * uu), q = uu * src.R, w = (2 * (wf >= 1 ? wf - 1 : wf) - 1) * hw;
        const ox = src.pos[0] + q * ux + w * e2x, oy = src.pos[1] + q * uy + w * e2y, oz = src.pos[2] + q * uz + w * e2z;
        let ex = X - ox, ey = Y - oy, ez = W - oz; const el = Math.sqrt(ex * ex + ey * ey + ez * ez); ex /= el; ey /= el; ez /= el;
        const dn = ex * nx + ey * ny + ez * nz; if (dn >= 0) continue;
        const rx = ex - 2 * dn * nx, ry = ey - 2 * dn * ny, rz = ez - 2 * dn * nz; if (rx <= 0.3) continue;
        let hid = false; for (const c of caps) { let t = (c.x - X) / rx; if (t > 0 && covers(c, Y + t * ry, W + t * rz)) { hid = true; break; } t = (c.x - ox) / ex; if (t > 0 && t < el && covers(c, oy + t * ey, oz + t * ez)) { hid = true; break; } }
        if (hid) continue;
        const wt = src.lum * rho * (2 * src.R * 2 * hw / NSIL) * dAt * -dn / (el * el), H = atn(-ry / rx) * R2D, U = atn(rz / Math.sqrt(rx * rx + ry * ry)) * R2D;
        BUFH[cnt] = H; BUFV[cnt] = U; BUFW[cnt] = wt; cnt++; flux += wt; if (H < h0) h0 = H; if (H > h1) h1 = H; if (U < v0) v0 = U; if (U > v1) v1 = U;
      }
    }
    if (!cnt) return null;
    const DH = h1 - h0 > 14 ? 0.2 : 0.1, DV = v1 - v0 > 5 ? 0.05 : DV0, i0 = Math.floor((h0 - aim[0]) / DH), j0 = Math.floor((v0 - aim[1]) / DV), nh = Math.floor((h1 - aim[0]) / DH) - i0 + 1, nv = Math.floor((v1 - aim[1]) / DV) - j0 + 1;
    const G = new Float64Array((nh + 1) * (nv + 1)), W1 = nh + 1;
    for (let k = 0; k < cnt; k++) G[(Math.floor((BUFV[k] - aim[1]) / DV) - j0 + 1) * W1 + Math.floor((BUFH[k] - aim[0]) / DH) - i0 + 1] += BUFW[k];
    const row = new Float64Array(nv + 1); for (let j = 1; j <= nv; j++) { let s = 0; for (let i = 1; i <= nh; i++) { s += G[j * W1 + i]; G[j * W1 + i] = s + G[(j - 1) * W1 + i]; } row[j] = row[j - 1] + s; }
    // G is the summed-area table of the image's lumens: any box around any direction costs four reads (splat)
    let top = 0; { let j = nv; while (j > 0 && row[j] > 0.985 * row[nv]) j--; top = (j0 + j) * DV; }
    return { DH, DV, i0, j0, nh, nv, G, row, flux, top, h0: i0 * DH, h1: (i0 + nh) * DH, v0: j0 * DV, v1: (j0 + nv) * DV };
  }

  // ------------------------------------------------------------------ the judge: sample directions and what they mean
  const REACH = [['straightR', 100, 0.14], ['straightL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
    ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]];
  const KN = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
  function reachF(x, tight) { if (x <= 0) return 0.6; if (x >= 1) return 1.5 + (tight ? 0.3 : 0.15) * Math.log2(x); for (let i = 1; i < 4; i++) if (x <= KN[i][0]) return KN[i - 1][1] + (KN[i][1] - KN[i - 1][1]) * (x - KN[i - 1][0]) / (KN[i][0] - KN[i - 1][0]); return 1.5; }
  const hvOf = (d) => { const l = Math.hypot(d[0], d[1], d[2]); return [Math.atan2(-d[1], d[0]) * R2D, Math.asin(d[2] / l) * R2D, l]; };
  function points(input, opt) {
    const ph = [], pv = [], kind = [], add = (h, v, scan) => { ph.push(h); pv.push(v); kind.push(scan ? 1 : 0); return ph.length - 1; };
    const T = { rows: [], scans: [], roads: [], uni: [], glare: [], waits: [], sky: [], hot: [] };
    // regulation rows (nominal positions; the judge's quarter degree of re-aim is left as margin)
    for (const it of input.spec.items) {
      const sup = /^sup-|bench/.test((it.id || '') + it.name);
      if (it.kind === 'point') T.rows.push({ name: it.name, idx: [add(it.h, it.v)], alt: it.v > 1 ? [add(it.h, it.v - 0.12)] : null, min: it.min || 0, max: it.max || 0, sup });
      else if (it.kind === 'zone') {
        const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]), a = Math.min(...hs), b = Math.max(...hs), c = Math.min(...vs), d = Math.max(...vs), idx = [];
        if (c >= 9) { for (let v = c; v <= 24; v += v < 12 ? 1 : 2) for (let h = -30; h <= 30; h += 1.5) idx.push(add(h, v)); }
        else { const st = b - a > 6 ? 0.75 : 0.25; for (let h = a; h <= b + 1e-9; h += st) idx.push(add(h, (c + d) / 2)); }
        T.rows.push({ name: it.name, idx, alt: c < 9 && it.max ? idx.map((i) => add(ph[i], pv[i] + 0.12)) : null, min: it.min || 0, max: it.max || 0, sup });
      } else if (it.kind === 'linearity') for (const h of it.hs) { const idx = []; for (let k = 0; k <= 60; k++) idx.push(add(h, it.v0 + 0.05 * k, true)); T.scans.push({ h, v0: it.v0, idx }); }
    }
    // our own rows, where the regulation is silent (0.5 to 2 U beyond 3 R and beyond 20 L): nobody needs a bright band above the horizon there
    const line = (name, h0, h1, v, max) => { const idx = []; for (let h = h0; h <= h1; h += 0.75) idx.push(add(h, v)); T.rows.push({ name, idx, alt: idx.map((i) => add(ph[i], pv[i] + 0.12)), min: 0, max, sup: false }); };
    line('own 0.5U right', 3.5, 40, 0.5, opt.own * 6500); line('own 1U right', 1, 40, 1, opt.own * 2500); line('own 1.5U right', 20.5, 40, 1.5, opt.own * 1500); line('own 0.5U far left', -40, -20.5, 0.5, opt.own * 1000); line('own 1U far left', -40, -20.5, 1, opt.own * 700);
    // reach: two lamps, 0.65 m up, 1.4 m apart
    const lamps = [0.7, -0.7], stationOf = (p, t) => { const q = []; for (const ly of lamps) { const d = [p[0], p[1] - ly, p[2] - 0.65], hv = hvOf(d), cs = (d[0] * t[0] + d[1] * t[1]) / hv[2]; q.push([add(hv[0], hv[1]), Math.max(0, cs) / (hv[2] * hv[2])]); } return q; };
    for (const [name, full, w] of REACH) {
      const edges = [], tight = parseInt(name, 10) <= 150; let near = name === 'straightL' ? 15 : 10;
      const run = (at) => { const st = []; for (let s = near; s <= full * 1.6; s *= s < 20 ? 1.1 : 1.055) { const q = at(s); if (!q) break; st.push({ s, q }); } edges.push(st); };
      if (name === 'straightR') run((s) => stationOf([s, -1.65, 0.25], [1, 0])); else if (name === 'straightL') run((s) => stationOf([s, 4.95, 0.25], [1, 0]));
      else { const R = parseInt(name, 10), sg = name.endsWith('L') ? 1 : -1; for (const sd of [-1, 1]) run((s) => { const a = s / R; if (a >= Math.PI / 2) return null; const t = [Math.cos(a), sg * Math.sin(a)]; return stationOf([R * Math.sin(a) - sd * 1.65 * t[1], sg * R * (1 - Math.cos(a)) + sd * 1.65 * t[0], 0.25], t); }); }
      T.roads.push({ name, full, w, tight, near, edges });
    }
    for (let x = 10; x <= 100; x += 5) { const q = []; for (const y of [-1.8, -1.4, -1, -0.6, -0.2, 0.2, 0.6, 1, 1.4, 1.8]) for (const ly of lamps) { const d = [x, y - ly, -0.65], hv = hvOf(d); q.push([add(hv[0], hv[1]), 0.65 / hv[2] / (hv[2] * hv[2]) / 10]); } T.uni.push(q); }
    // glare: the oncoming driver's eye through the beam, coarse in time; one lamp stands for the pair
    const EYE = [-2, 0.37, 1.2], LANE = 3.6, LZ = 0.68, RV = 500, WB = 2.7, OVER = 0.9, veil = (cos, r) => { const th = Math.max(1, Math.acos(Math.min(1, cos)) * R2D); return 2 * 10 / (th * th) * cos / (r * r) / 5; };
    const Wc = { 0: 1, 500: 1, 250: 0.9, 150: 0.75, 50: 0.4 }, Wd = { 0: 1, 5: 0.7, 10: 0.4 };
    for (const R of [0, 500, -500, 250, -250, 150, -150, 50, -50]) for (const dip of [0, 5, 10]) {
      const S = 700, st = 0.5, n = 2 * S / st + 1, half = Math.abs(R) * Math.PI / 4, gm = dip * D2R / 2, Q = []; let p = [0, 0, 0], H0 = 0, g0 = 0;
      for (let i = 0; i < n; i++) { const u = -S + i * st, H = R ? clamp(u, -half, half) / R : 0, g = clamp(u / RV, -gm, gm); if (i) { const h = (H + H0) / 2, q = (g + g0) / 2; p = [p[0] + st * Math.cos(q) * Math.cos(h), p[1] + st * Math.cos(q) * Math.sin(h), p[2] + st * Math.sin(q)]; } H0 = H; g0 = g; Q.push({ p, T: [Math.cos(g) * Math.cos(H), Math.cos(g) * Math.sin(H), Math.sin(g)], L: [-Math.sin(H), Math.cos(H), 0], U: [-Math.sin(g) * Math.cos(H), -Math.sin(g) * Math.sin(H), Math.cos(g)] }); }
      const road = (u) => Q[clamp(Math.round((u + S) / st), 0, n - 1)], at = (q, f, l, u) => [0, 1, 2].map((k) => q.p[k] + f * q.T[k] + l * q.L[k] + u * q.U[k]);
      const sp = Math.min(50 / 3.6, R ? Math.sqrt(0.3 * 9.81 * Math.abs(R)) : 1e9), dt = opt.glareDt, tracks = [];
      for (const meet of R || dip ? [-30, 0, 30] : [0]) {
        const tr = []; for (let t = dt / 2; t < 500 / (2 * sp); t += dt) {
          const gap = 500 - 2 * sp * t, me = road(meet - gap / 2), it = road(meet + gap / 2), eye = at(me, ...EYE), look = V.norm(V.sub(at(road(meet - gap / 2 + 40), 0, EYE[1], EYE[2]), eye)), two = gap < opt.pairGap; for (const lb of two ? [-0.62, 0.62] : [0]) { const lamp = at(it, 0, LANE + lb, LZ), v = V.sub(eye, lamp), fwd = -V.dot(v, it.T), r = V.len(v), dir = V.mul(v, -1 / r), c = V.dot(dir, me.T);
          let hid = !(fwd > 0) || c <= 0; for (let k = 1; k < 12 && !hid; k++) { const w = k / 12; if (road(meet - gap / 2 + gap * w).p[2] > eye[2] * (1 - w) + lamp[2] * w) hid = true; }
          if (hid) { tr.push([-1, 0, lb]); continue; } const hv = hvOf([fwd, -V.dot(v, it.L), V.dot(v, it.U)]), th = Math.max(1, Math.acos(clamp(V.dot(look, dir), -1, 1)) * R2D); tr.push([add(hv[0], hv[1]), (two ? 10 : 20) / (th * th) * c / (r * r) / 5, lb]); }
        } tracks.push(tr);
      }
      T.glare.push({ name: (R || 'straight') + ' dip ' + dip, w: Wc[Math.abs(R)] * Wd[dip], free: 1, tracks, dt });
    }
    const crest = (A) => { const g = A / 2 * D2R, x1 = RV * g; return (x) => { const a = Math.abs(x); return a < x1 ? -a * a / (2 * RV) : -x1 * x1 / (2 * RV) - g * (a - x1); }; }, bump = (x) => (Math.abs(x) < 1.85 ? 0.08 * Math.cos(Math.PI * x / 3.7) ** 2 : 0), crown = (x) => -Math.min(Math.abs(x), 20) * 0.02;
    const car = (z, x, dir) => { const f = x - dir * OVER, r = f - dir * WB, zf = z(f), p = Math.atan2(zf - z(r), WB); return { x, z: zf + OVER * Math.sin(p), p, dir }; };
    const seen = (z, me, it, lb) => { const c = Math.cos(me.p), s = Math.sin(me.p), ex = me.x + me.dir * (EYE[0] * c - EYE[2] * s), ez = me.z + EYE[0] * s + EYE[2] * c, lx = it.x - it.dir * LZ * Math.sin(it.p), lz = it.z + LZ * Math.cos(it.p), dx = (ex - lx) * it.dir, dz = ez - lz, lat = LANE + lb - EYE[1], fwd = dx * Math.cos(it.p) + dz * Math.sin(it.p), up = -dx * Math.sin(it.p) + dz * Math.cos(it.p); if (!(fwd > 0)) return [-1, 0];
      for (let k = 1; k < 40; k++) { const w = k / 40; if (z(lx + (ex - lx) * w) > lz + (ez - lz) * w) return [-1, 0]; } const hv = hvOf([fwd, lat, up]), r = Math.hypot(dx, lat, dz), fx = (lx - ex) * me.dir, d0 = (fx * c + (lz - ez) * s) / r; return d0 > 0 ? [add(hv[0], hv[1]), veil(d0, r)] : [-1, 0]; };
    for (const [name, z, ref] of [['crest 1', crest(1), 18.89], ['crest 2', crest(2), 12.625], ['speed bump', bump, 5.195]]) { const tracks = [], dt = opt.glareDt / 2; for (let m = -30; m <= 30; m += 10) { const tr = []; for (let t = dt / 2; t < 9; t += dt) { const g = 100 - 40 / 3.6 * t; tr.push(seen(z, car(z, m - g, 1), car(z, m + g, -1), 0)); } tracks.push(tr); } T.glare.push({ name, w: 1, free: ref, ref, tracks, dt }); }
    for (const [name, z, ref] of [['wait flat', () => 0, 3.8], ['wait crown', crown, 14.965]]) T.waits.push({ name, ref, q: [-0.62, 0.62].map((lb) => { const x = seen(z, car(z, -11, 1), car(z, 11, -1), lb); return [x[0], x[1] / 2]; }) });
    for (let v = 2; v <= 10; v += v < 5 ? 0.5 : 1) for (let h = -44; h <= 44; h += Math.abs(h) < 20 ? 1 : 2) T.sky.push(add(h, v));
    for (let v = -2.4; v <= -0.2; v += 0.2) for (let h = -3; h <= 5; h += 0.4) T.hot.push(add(h, v));
    const n = ph.length, ord = Array.from({ length: n }, (_, i) => i).sort((a, b) => ph[a] - ph[b] || a - b), sh = new Float64Array(n), sv = new Float64Array(n), sk = new Uint8Array(n), si = Int32Array.from(ord); ord.forEach((i, k) => { sh[k] = ph[i]; sv[k] = pv[i]; sk[k] = kind[i]; });
    const cv = sv.map((v) => 1 / Math.cos(v * D2R)), B0 = -60, BN = 241, start = new Int32Array(BN + 1); { let k = 0; for (let b = 0; b <= BN; b++) { while (k < n && sh[k] < B0 + b * 0.5) k++; start[b] = k; } }
    // flatten the tables the annealer reads millions of times
    for (const r of T.roads) r.edges = r.edges.map((st) => ({ n: st.length, s: Float64Array.from(st, (x) => x.s), a: Int32Array.from(st, (x) => x.q[0][0]), b: Int32Array.from(st, (x) => x.q[1][0]), ca: Float64Array.from(st, (x) => x.q[0][1] / 5), cb: Float64Array.from(st, (x) => x.q[1][1] / 5) }));
    for (const g of T.glare) g.tracks = g.tracks.map((t) => { const i = [], c = [], j = [], e = []; for (const x of t) if (x[2] > 0) { j[j.length - 1] = x[0]; e[e.length - 1] = x[1]; } else { i.push(x[0]); c.push(x[1]); j.push(-1); e.push(0); } return { i: Int32Array.from(i), c: Float64Array.from(c), j: Int32Array.from(j), e: Float64Array.from(e) }; });
    T.uni = T.uni.map((q) => ({ i: Int32Array.from(q, (x) => x[0]), c: Float64Array.from(q, (x) => x[1]) }));
    return { n, cv, sh, sv, sk, si, start, B0, BN, T, ph, pv };
  }
  function splat(Q, E, K, aim, sgn) {
    const lo = clamp(Math.floor((aim[0] + K.h0 - 0.3 - Q.B0) * 2), 0, Q.BN), hi = clamp(Math.ceil((aim[0] + K.h1 + 0.3 - Q.B0) * 2) + 1, 0, Q.BN), a = Q.start[lo], b = Q.start[hi], { sh, sv, sk, si, cv } = Q, { nh, nv, G, DH, DV } = K, fine = DV < 0.04, mv0 = fine ? 9 : 4.5, mv1 = fine ? 3 : 1.5, W1 = nh + 1, iH = 1 / DH, iV = 1 / DV;
    const mh0 = DH > 0.15 ? 1 : 2, mh1 = DH > 0.15 ? 1 : 2.5, x0 = 0.5 - aim[0] * iH - K.i0, y0 = 0.5 - aim[1] * iV - K.j0, om0 = sgn / (2 * mh0 * DH * D2R * 0.45 * D2R), om1 = sgn / (2 * mh1 * DH * D2R * 0.15 * D2R);
    const top = nv + 9, right = nh + 3;
    for (let k = a; k < b; k++) {
      const y = sv[k] * iV + y0; if (!(y > -9 && y < top)) continue; const x = sh[k] * iH + x0; if (!(x > -3 && x < right)) continue;
      const sc = sk[k], mh = sc ? mh1 : mh0, mv = sc ? mv1 : mv0; let ia = Math.floor(x - mh), ib = Math.floor(x + mh), ja = Math.floor(fine ? y : y - mv + 0.0) - (fine ? mv : 0), jb = ja + 2 * mv;
      if (ib <= 0 || ia >= nh || jb <= 0 || ja >= nv) continue; if (ia < 0) ia = 0; if (ib > nh) ib = nh; if (ja < 0) ja = 0; if (jb > nv) jb = nv;
      E[si[k]] += (G[jb * W1 + ib] - G[ja * W1 + ib] - G[jb * W1 + ia] + G[ja * W1 + ia]) * (sc ? om1 : om0) * cv[k];
    }
  }
  const fluxBelow = (K, aim, v) => { const j = Math.round((v - aim[1]) / K.DV) - K.j0; return j <= 0 ? 0 : j >= K.nv ? K.row[K.nv] : K.row[j]; };
  const GS = [1, Math.exp(-0.5), Math.exp(-2), Math.exp(-4.5)], GW = GS[0] + 2 * (GS[1] + GS[2] + GS[3]), YY = new Float64Array(61), YS = new Float64Array(61);
  function edgeOf(E, sc) {
    let top = 1; for (let q = 0; q < 61; q++) { const x = E[sc.idx[q]]; if (x > top) top = x; YY[q] = Math.log10(x > 1 ? x : 1); }
    for (let q = 0; q < 61; q++) { let s = 0, w = 0; for (let k = -3; k <= 3; k++) { const j = q + k; if (j < 0 || j > 60) continue; const g = GS[k < 0 ? -k : k]; s += g * YY[j]; w += g; } YS[q] = s / w; }
    let sup = -9, best = -1, g = 0; const lt = Math.log10(0.014 * top);
    for (let q = 58; q >= 0; q--) { if (q + 12 <= 60) sup = Math.max(sup, YS[q + 12]); const d = YS[q] - YS[q + 2]; if (YS[q] >= lt && sup <= YS[q] - 0.602 && d > g) { g = d; best = q; } }
    if (best < 0) return { g: 0, v: 0, second: 0 };
    let second = 0; for (let q = 0; q <= 58; q++) if (Math.abs(q - best) > 3) { const d = YS[q] - YS[q + 2]; if (YS[q] >= lt && d > second) second = d; }
    let off = 0; if (best > 0 && best < 58) { const gm = YS[best - 1] - YS[best + 1], gp = YS[best + 1] - YS[best + 3], den = gm - 2 * g + gp; if (den < 0) off = clamp(0.5 * (gm - gp) / den, -0.5, 0.5); }
    return { g, v: sc.v0 + (best + off) * 0.05 + 0.05, second };
  }
  const VIOL = { p: 0, i: -1, s: 0 };
  const judgePen = (Q, B) => { const out = { why: [], rows: [], reach: {}, glare: {} }; judge(Q, B.E, B.lm, B.C, out); return out.pen; };
  function judge(Q, E, lm, C, out) {
    const T = Q.T; let pen = 0, help = 0;
    let vp = 0.004, vi = -1, vs = 0;                                 // the worst broken sample: the annealer goes after it
    const soft = (h) => 0.4 * h + (h < 0.3 ? h * h * 4 : 0.36 + (h - 0.3) * 0.5);
    for (const r of T.rows) {
      let p = 0, at = -1, sg = 0, lo = 0, hi = 0;
      for (let pass = 0; pass < (C.reaim && r.alt ? 2 : 1); pass++) {
        const idx = pass ? r.alt : r.idx; let q = 0, qi = -1, qs = 0, mn = Infinity, mx = 0, ni = -1, xi = -1;
        for (const i of idx) { const e = E[i]; if (e < mn) { mn = e; ni = i; } if (e > mx) { mx = e; xi = i; } }
        if (r.min) { const h = Math.log(r.min * (1 + (r.min < 1000 ? C.mLo : C.mMin)) / Math.max(mn, r.min * 0.02)); if (h > 0) { q += soft(h); qi = ni; qs = 1; } }
        if (r.max) { const h = Math.log(Math.max(mx, 1) * (1 + C.mMax) / r.max); if (h > 0) { q += soft(h); qi = xi; qs = -1; } }
        if (!pass || q < p) { p = q; at = qi; sg = qs; lo = mn; hi = mx; } if (!p) break;
      }
      if (r.sup) p *= 0.5; pen += p; if (p > vp) { vp = p; vi = at; vs = sg; }
      if (out) { if (p) out.why.push(r.name + ' ' + p.toFixed(3)); if (r.min) out.rows.push([r.name, Math.round(lo), '>', r.min]); if (r.max) out.rows.push([r.name, Math.round(hi), '<', r.max]); }
    }
    VIOL.p = vp; VIOL.i = vi; VIOL.s = vs;
    { const e = T.scans.map((s) => edgeOf(E, s)), mid = e[1]; const p0 = pen; let dv = 0; for (const x of e) dv = Math.max(dv, Math.abs(x.v - mid.v)); for (const x of e) { pen += 1.2 * Math.max(0, C.grad - x.g); pen += 0.6 * Math.max(0, x.second - 0.65 * x.g) + 1.2 * Math.max(0, x.v - 0.12, -0.6 - x.v); }
      for (const q of T.scans) { const c = Math.log10(Math.max(1, E[q.idx[27]]) / Math.max(1, E[q.idx[47]])); if (c < 1) pen += 0.25 * (1 - c); } pen += 1.5 * Math.max(0, dv - C.incl) + (mid.g < 0.13 ? 0.1 : 0); if (out) { out.why.push('cut ' + (pen - p0).toFixed(3)); } if (out) out.cut = e.map((x) => x.v.toFixed(3) + ' g' + x.g.toFixed(3) + ' 2nd ' + x.second.toFixed(3)); }
    let reach = 0; const lim = 1 / C.luxM;
    for (const r of T.roads) {
      let d = 1e9;
      for (const e of r.edges) {
        let s = 0, k = 0, prev = 0, soft = 0; const { a, b, ca, cb } = e; s = 1e9;
        for (; k < e.n; k++) { const x = (E[a[k]] * ca[k] + E[b[k]] * cb[k]) * lim; if (x < 1) { soft += x > 0.05 ? Math.log(x) : -3; if (s === 1e9) s = k ? e.s[k - 1] + (e.s[k] - e.s[k - 1]) * clamp((prev - 1) / Math.max(1e-6, prev - x), 0, 1) : 0; } prev = x; if (e.s[k] > r.full * 1.05 && s < 1e9) break; }
        if (s === 1e9) s = e.s[e.n - 1]; if (s < d) d = s; help += r.w * soft / e.n / r.edges.length;
      }
      reach += r.w * reachF(d / r.full, r.tight); if (out) out.reach[r.name] = +d.toFixed(1);
    }
    let mx = 0, mn = 1e9; for (const u of T.uni) { let x = 0; for (let k = 0; k < u.i.length; k++) x += E[u.i[k]] * u.c[k]; if (x > mx) mx = x; if (x < mn) mn = x; }
    const L = Math.log10(mx / Math.max(mn, 1e-3)), uni = clamp(0.25 * (2.5 - L) / 2.5, -0.1, 0.25), sh = lm.fg / Math.max(1, lm.all), b4 = sh <= 0.05 ? 0.1 : sh <= 0.15 ? 0.1 * (0.15 - sh) / 0.1 : -0.25 * (sh - 0.15) / 0.85;
    let pk = 0; for (const i of T.hot) if (E[i] > pk) pk = E[i]; const pkT = clamp(0.05 * (pk - 30000) / 30000, 0, 0.05);
    let sky = 0; for (const i of T.sky) if (E[i] > sky) sky = E[i]; const skyP = Math.min(0.25, 0.05 * Math.max(0, Math.log2(Math.max(sky, 1) * 1.1 / 625)));
    let t1 = 0, t2 = 0, t3 = 0, bon = 0; const put = (x) => { if (x > t1) { t3 = t2; t2 = t1; t1 = x; } else if (x > t2) { t3 = t2; t2 = x; } else if (x > t3) t3 = x; };
    for (const g of T.glare) {
      let worst = 0; const dt = g.dt, up = 1 - Math.exp(-dt / 0.4), dn = 1 - Math.exp(-dt / 3);
      for (const t of g.tracks) { let l = 0, dose = 0; const { i, c, j, e } = t; for (let k = 0; k < i.length; k++) { const w = (i[k] < 0 ? 0 : E[i[k]] * c[k]) + (j[k] < 0 ? 0 : E[j[k]] * e[k]), tg = w < 0.02 ? w * 1.4427 : Math.log2(1 + w); l += (tg - l) * (tg > l ? up : dn); dose += l * dt; } dose += l * 2.8; if (dose > worst) worst = dose; }
      put(g.w * Math.max(0, worst - g.free)); if (g.ref) bon += Math.max(0, 1 - worst / g.ref) / 4; if (out) out.glare[g.name] = +worst.toFixed(2);
    }
    for (const g of T.waits) { let w = 0; for (const p of g.q) if (p[0] >= 0) w += E[p[0]] * p[1]; const x = Math.log2(1 + w) * 62.8; put(Math.max(0, x - g.ref) / 6); if (g.name !== 'wait flat') bon += Math.max(0, 1 - x / g.ref) / 4; if (out) out.glare[g.name] = +x.toFixed(2); }
    const dose = (t1 + t2 + t3) / 3, gl = Math.min(1, Math.pow(dose / 31, 1.35)), otf = 0.7 + 2 / 3 * (lm.used + C.direct) / C.power;
    const q = reach * (1 + uni + b4 + pkT) * otf * (1 - gl) * (1 - skyP) * (1 + 0.05 * bon);
    if (out) Object.assign(out, { q, reachMult: reach, uni, b4, pk, sky, dose: 1 + dose, gl, otf, share: sh, pen, bon });
    return Math.log(q) - pen + 0.12 * help;
  }

  // ------------------------------------------------------------------ the annealer
  const SH = [0, 0.7, 1.4, 2.2, 3.2, 4.5, 6, 8, 11], SVs = [0, 0.3, 0.6, 1, 1.6, 2.5], ROLL = [0, 0, 0, -12, 12, -25, 25];
  function design(input, o, log) {
    const S0 = input.source.pos, src = sourceOf(input.source);
    const caps = (input.fixed || []).filter((s) => s.type === 'plane' && s.clip && s.clip.kind === 'disc').map((s) => ({ x: s.P[0], y: s.P[1], z: s.P[2], r2: s.clip.r * s.clip.r }));
    const hood = hoodOf(input, caps); if (hood) caps.push(hood);
    const cells = layout(input, o.f, o), Q = points(input, o), n = cells.length, rnd = rngOf(input.seed + o.salt), t0 = log ? Date.now() : 0;
    // a bulb = one filament position: its kernels, its beam (E at every sample direction), its lumens, its score
    const bulb = (vr, w) => {
      const sr = sourceOf(input.source, vr), B = { src: sr, w, M: { S0, src: sr, rho: input.limits.reflectivity * 0.965, caps }, EB: new Float64Array(Q.n), E: null, E0: new Float64Array(Q.n), lm: { all: 0, used: 0, fg: 0 }, lm0: [0, 0, 0] };
      for (let i = 0; i < Q.n; i++) B.EB[i] = directCd(sr, caps, Q.ph[i], Q.pv[i]);
      let d = 0; for (let h = -44; h <= 44; h += 2) for (let v = -9; v <= 1; v += 2) d += directCd(sr, caps, h, v) * 4 * D2R * D2R * Math.cos(v * D2R);
      B.C = Object.assign({}, o.C, vr ? o.CV : {}, { power: sr.power, direct: d }); B.E = B.EB.slice(); return B;
    };
    const addLm = (B, K, aim, s) => { const all = K.row[K.nv], b10 = fluxBelow(K, aim, -10), up2 = fluxBelow(K, aim, 2), b4 = fluxBelow(K, aim, -4), b15 = fluxBelow(K, aim, -15), lm = B.lm; lm.used += s * (up2 - b10); lm.fg += s * (b4 - b15); lm.all += s * (all - b15); };
    const quant = (a) => [Math.round(clamp(a[0], -o.hmax, o.hmax) * 10) / 10, Math.round(clamp(a[1], -9, 6) * 40) / 40];   // light aimed further out would only cross the lamp and hit the far side
    const g1 = () => { let u = rnd(); if (u < 1e-9) u = 1e-9; return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); };
    const wide = () => { const u = rnd(); return u < 0.45 ? 1 + 2.5 * g1() : clamp(9 * g1(), -32, 32); };
    const cutAt = (h) => (h > 0.3 ? 0.1 : -0.15);
    let X = null, made = 0;

    function anneal(ph) {
      const Bs = ph.bulbs; prepCells(cells, S0, ph.nPts);
      let cache = new Map(), oldCache = new Map();
      const many = (c, anc, shape) => { made += Bs.length; return Bs.map((B) => kernel(cells[c], anc, shape, B.M)); };
      // coarse phase: kernels on a grid of anchor aims, shared through a cache; exact phases: each facet's own kernel, remade when it moves away
      const kern = (c, aim, shape, old) => {
        if (ph.exact) { if (old && old.K && old.shape === shape && Math.abs(old.anc[0] - aim[0]) <= ph.win && Math.abs(old.anc[1] - aim[1]) <= ph.win / 2) return old; return { anc: aim, K: many(c, aim, shape) }; }
        const ah = Math.round(aim[0] / 4) * 4, av = clamp(Math.round((aim[1] + 1) / 2) * 2 - 1, -5, 7), key = c + '|' + shape.join() + '|' + ah + '|' + av;
        let K = cache.get(key); if (K === undefined) { K = oldCache.get(key); if (K === undefined) K = { anc: [ah, av], K: many(c, [ah, av], shape) }; if (cache.size > 5000) { oldCache = cache; cache = new Map(); } cache.set(key, K); } return K;
      };
      const put = (x, s) => { for (let b = 0; b < Bs.length; b++) { const K = x.K[b]; if (K) { splat(Q, Bs[b].E, K, x.aim, s); addLm(Bs[b], K, x.aim, s); } } };
      const place = (i, aim, shape, old) => { aim = quant(aim); const k = kern(i, aim, shape, old); X[i] = { aim, shape, anc: k.anc, K: k.K }; put(X[i], 1); };
      const lift = (i) => put(X[i], -1);
      const topOf = (x) => (x.K[0] ? x.K[0].top : 0), topAim = (i, h, shape, cut) => { const K = kern(i, quant([h, -1]), shape).K[0]; return K ? cut - K.top : -1; };
      const bad = { p: 0, i: -1, s: 0 }; let curBad = { p: 0, i: -1, s: 0 };
      const score = () => { let J = 0, lo = 1e9; bad.p = 0; bad.i = -1; for (const B of Bs) { const j = judge(Q, B.E, B.lm, B.C); if (VIOL.i >= 0 && VIOL.p > bad.p) { bad.p = VIOL.p; bad.i = VIOL.i; bad.s = VIOL.s; } J += B.w * j; if (j < lo) lo = j; } return J * (1 - ph.worst) + lo * ph.worst; };
      const reset = () => { for (const B of Bs) { B.E.set(B.EB); B.lm.all = B.lm.used = B.lm.fg = 0; } };
      reset();
      if (!X) { X = []; cells.forEach((c, i) => { const h = wide(), sh = [SH[1 + Math.floor(rnd() * 5)], 0, 0]; place(i, [h, topAim(i, h, sh, cutAt(h))], sh); }); }
      else X.slice().forEach((x, i) => place(i, x.aim, x.shape));
      let cur = score(), best = cur, bestX = X.slice(); const start = cur, stat = [0, 0, 0, 0, 0, 0, 0, 0], [pa, ps, pr] = ph.mix;
      for (let it = 0; it < ph.iters; it++) {
        const fr = it / ph.iters, Temp = ph.T0 * Math.pow(ph.T1 / ph.T0, fr), u = rnd(); let i = Math.floor(rnd() * n), hunt = false;
        if (ph.exact && curBad.i >= 0 && rnd() < 0.3) {   // too bright somewhere: pick a facet that lights the spot; too dark: one whose image is near it
          const h = Q.ph[curBad.i], v = Q.pv[curBad.i]; let top = -1e9; for (let k = 0; k < 10; k++) { const c = Math.floor(rnd() * n), x = X[c], K = x.K[0]; if (!K) continue; const y = h > x.aim[0] + K.h0 - 0.2 && h < x.aim[0] + K.h1 + 0.2 ? x.aim[1] + K.v1 - v : -9; const q = curBad.s < 0 ? (y > -0.2 ? 10 - Math.abs(y) : -20) : -Math.abs(y); if (q > top) { top = q; i = c; } } hunt = true;
        }
        const old = X[i];
        for (const B of Bs) { B.E0.set(B.E); B.lm0[0] = B.lm.all; B.lm0[1] = B.lm.used; B.lm0[2] = B.lm.fg; }
        let j = -1, oldJ = null, mv = 0;
        if (hunt) { const d = Math.abs(g1()) * (rnd() < 0.7 ? 0.08 : 0.4); lift(i); place(i, [old.aim[0] + g1() * (rnd() < 0.6 ? 0.1 : 1.5), old.aim[1] + curBad.s * d], old.shape, old); }
        else if (u < pa) { const s = ph.step * (1 - 0.7 * fr); lift(i); place(i, [old.aim[0] + g1() * (rnd() < 0.5 ? 0.3 : 2) * s, old.aim[1] + g1() * (rnd() < 0.6 ? 0.06 : 0.5) * s], old.shape, old); }
        else if (u < pa + ps) {
          mv = 1; const s = old.shape.slice(), w = rnd();
          if (w < 0.55) { let k = SH.indexOf(Math.abs(s[0])); k = clamp(k + (rnd() < 0.5 ? -1 : 1), 0, SH.length - 1); s[0] = SH[k] * (s[0] < 0 ? -1 : 1); } else if (w < 0.65) s[0] = -s[0]; else if (w < 0.8) s[2] = ROLL[Math.floor(rnd() * 7)]; else s[1] = SVs[Math.floor(rnd() * SVs.length * rnd())] * (rnd() < 0.5 ? -1 : 1);
          lift(i); const top = topOf(old); place(i, old.aim, s); if (rnd() < 0.7) { const x = X[i], dv = top - topOf(x); lift(i); place(i, [x.aim[0], x.aim[1] + dv], s, x); }
        } else if (u < pa + ps + pr) { mv = 2; const h = wide(), s = [SH[Math.floor(rnd() * SH.length)] * (rnd() < 0.5 ? -1 : 1), 0, ROLL[Math.floor(rnd() * 7)]]; lift(i); let v; if (rnd() < 0.16) { s[1] = SVs[2 + Math.floor(rnd() * 4)]; v = 1 + 4 * rnd(); } else v = topAim(i, h, s, cutAt(h) - (rnd() < 0.5 ? 0 : 1.5 * rnd())); place(i, [h, v], s); }
        else { mv = 3; do j = Math.floor(rnd() * n); while (j === i); oldJ = X[j]; lift(i); lift(j); const ti = old.aim[1] + topOf(old), tj = oldJ.aim[1] + topOf(oldJ); place(i, [oldJ.aim[0], topAim(i, oldJ.aim[0], oldJ.shape, tj)], oldJ.shape); place(j, [old.aim[0], topAim(j, old.aim[0], old.shape, ti)], old.shape); }
        stat[mv]++;
        const nw = score();
        if (nw >= cur || rnd() < Math.exp((nw - cur) / Temp)) { cur = nw; curBad = { p: bad.p, i: bad.i, s: bad.s }; stat[4 + mv]++; if (cur > best) { best = cur; bestX = X.slice(); } }
        else { X[i] = old; if (j >= 0) X[j] = oldJ; for (const B of Bs) { const t = B.E; B.E = B.E0; B.E0 = t; B.lm.all = B.lm0[0]; B.lm.used = B.lm0[1]; B.lm.fg = B.lm0[2]; } }
        if (log && (it + 1) % Math.round(ph.iters / 4) === 0) log(ph.name, it + 1, start.toFixed(4), cur.toFixed(4), best.toFixed(4), stat.slice(0, 4).map((x, k) => (stat[4 + k] / x).toFixed(3)).join(' '), 'kernels', made, Date.now() - t0, 'ms');
      }
      o.progress(ph.done); X = bestX; reset(); X.forEach((x) => put(x, 1));
    }
    const nominal = [bulb(null, 1)];
    const low = [bulb({ base: [0, -o.drop], tip: [0, -o.drop] }, 1)];   // aim for a bulb a little low (its beam rides high): the margin the real spread of bulbs needs
    anneal({ name: 'coarse', done: 0.4, bulbs: low, nPts: o.nA, exact: false, iters: o.itA, T0: o.TA0, T1: o.TA1, mix: [0.5, 0.22, 0.12], step: 1, worst: 0 });
    const pair = low.concat(bulb({ base: [0, o.rise], tip: [0, o.rise] }, 1)); for (const B of pair) B.w = 0.5;
    anneal({ name: 'exact', done: 0.65, bulbs: pair, nPts: o.nB, exact: true, win: 0.8, iters: o.itB, T0: o.TB, T1: 0.0001, mix: [0.78, 0.12, 0.06], step: 0.6, worst: 0 });
    const pens = () => some.reduce((t, B) => t + B.w * judgePen(Q, B), 0);
    const some = nominal.concat(o.variants.map((v) => bulb(v, 1))); for (const B of some) B.w = 1 / some.length;
    if (o.itC > 0) anneal({ name: 'bulbs', done: 0.88, bulbs: some, nPts: o.nC, exact: true, win: 0.8, iters: o.itC, T0: o.TC, T1: 0.00005, mix: o.mixC, step: 0.5, worst: o.worst });
    // a design that still breaks something gets another, warmer go
    for (let k = 0; k < o.repairs && o.itC > 0 && pens() > 0.1; k++) anneal({ name: 'repair', done: 0.93, bulbs: some, nPts: o.nC, exact: true, win: 0.8, iters: Math.round(o.itC * 0.5), T0: 0.002, T1: 0.0001, mix: [0.95, 0.03, 0.015], step: 0.8, worst: o.worst });
    if (o.itD > 0) anneal({ name: 'final', done: 1, bulbs: some, nPts: 600, exact: true, win: 0.3, iters: o.itD, T0: 0.0003, T1: 0.00002, mix: [1, 0, 0], step: 0.25, worst: o.worst });
    // the winner, with every kernel at its true aim
    prepCells(cells, S0, 900); const outs = some.map((B) => { B.E.set(B.EB); B.lm.all = B.lm.used = B.lm.fg = 0; X.forEach((x, i) => { const K = kernel(cells[i], x.aim, x.shape, B.M); if (B === some[0]) x.K0 = K; if (K) { splat(Q, B.E, K, x.aim, 1); addLm(B, K, x.aim, 1); } }); const out = { why: [], rows: [], reach: {}, glare: {} }; out.J = judge(Q, B.E, B.lm, B.C, out); out.lm = Object.assign({}, B.lm); out.E = B.E; return out; });
    return { cells, X: X.map((x) => ({ aim: x.aim, shape: x.shape, K: x.K0 })), out: outs[0], outs, Q, hood };
  }
  function toSurfaces(input, cells, X, over) {
    const env = shrink(input.envelope, 0.8), out = []; cells.forEach((c, i) => { const x = X[i], { vg, ax, a } = vergence(c, x.aim, x.shape); out.push({ type: 'facet', id: 'f' + String(i).padStart(3, '0'), P: c.P, S0: input.source.pos.slice(), Z: V.add(c.P, V.mul(a, 25000)), flat: false, di: 1e308, vg, ax, clip: { kind: 'poly', pts3: c.pts.map((q) => { const w = V.add(c.P, V.mul(V.sub(q, c.P), over)); return RF.Geo.envInside(env, w) ? w : q; }) }, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity } }); });
    return out;
  }
  // pull any facet that pokes through the housing or into the bulb clearance back in
  function fit(input, surfaces) {
    const env = input.envelope, keep = env.keepOut || 0, S = input.source.pos, res = [];
    for (const s of surfaces) {
      let ok = false; for (let k = 0; k < 14 && !ok; k++) {
        const G = RF.Geo.compile([s]); ok = true; for (const poly of RF.Geo.outline(G, 0)) for (const p of poly) if (!RF.Geo.envInside(env, p, -1e-5) || V.dist(p, S) < keep * 1.05) ok = false;
        if (!ok) s.clip.pts3 = s.clip.pts3.map((q) => V.add(s.P, V.mul(V.sub(q, s.P), 0.94)));
      } if (ok) res.push(s);
    }
    return res;
  }

  // a small opaque hood above the cap: the bare filament alone reads 110 to 130 cd at 20 to 25 deg up (limit 125), this takes it away
  function hoodOf(input, caps) {
    const S = input.source.pos, x = caps.length ? caps[0].x : S[0] + 9.5, d = x - S[0], half = input.source.length / 2 + 0.2, t = Math.tan(31 * D2R) / Math.cos(31 * D2R);
    return { x, y0: S[1] - 0.6 * (d + half), y1: S[1] + 0.6 * (d + half), z0: S[2] + 0.9 * Math.sqrt(caps.length ? caps[0].r2 : 9) * 0.8, z1: S[2] + t * (d + half) };
  }
  const hoodSurface = (c) => ({ type: 'plane', id: 'hood', P: [c.x, (c.y0 + c.y1) / 2, (c.z0 + c.z1) / 2], n: [-1, 0, 0], clip: { kind: 'poly', pts3: [[c.x, c.y0, c.z0], [c.x, c.y1, c.z0], [c.x, c.y1, c.z1], [c.x, c.y0, c.z1]] }, optics: { interaction: 'absorb' } });

  // focal length: a longer one gives smaller filament images (sharper beam), a shorter one wraps further round the bulb (more light).
  // merit = ln(efficiency term) - 7 / f, the 7 fitted to model-only solves of eight housings (NOTES.md)
  function chooseF(input, o) {
    const S = input.source.pos, env = shrink(input.envelope, o.margin); let back = 0; while (back < 500 && RF.Geo.envInside(env, [S[0] - back - 0.25, S[1], S[2]])) back += 0.25;
    let best = Math.max(6, back * 0.98), bm = -1e9; const N = 48;
    for (let k = 0; k <= 24; k++) { const f = back * (0.98 - 0.02 * k); if (f < 6) break; let c = 0; for (let i = 0; i < N; i++) { const r = rimOf(env, S, f, 2 * Math.PI * i / N, o.hole); if (r > o.hole) c += (fluxTo(f, r) - fluxTo(f, o.hole)) * 2 * Math.PI / N; } const m = Math.log(0.7 + 0.6 * c) - 7 / f; if (m > bm) { bm = m; best = f; } }
    return best;
  }
  RF.Solvers.register({
    id: 'hl-mosaic', name: 'Halogen low beam: facet mosaic', version: '1.0', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'effort', label: 'Search effort', type: 'range', min: 0.02, max: 4, step: 0.01, default: 1 }],
    solve(input, settings, tools) {
      if (!input.spec || !(input.source.length > 0)) throw new Error('hl-mosaic needs Spec mode (FMVSS LB2V) and a cylindrical filament');
      const dev = (typeof globalThis !== 'undefined' && globalThis.HLDEV) || {};
      const e = settings.effort;
      const o = Object.assign({ f: 0, sectors: 20, rings: 5, power: 1, hole: 8, over: 1.04, margin: 1.5, itA: Math.round(220000 * e), itB: Math.round(52000 * e), itC: Math.round(24000 * e), itD: Math.round(8000 * e), salt: 1, drop: 0.17, rise: 0.1, nB: 160, nC: 400, mixC: [0.975, 0.015, 0.006], nA: 36, TA0: 0.006, TA1: 0.0003, TB: 0.004, worst: 0.3, TC: 0.001, hmax: 34, own: 1, repairs: 1, glareDt: 1, pairGap: 90,
        C: { mMin: 0.12, mLo: 0.25, mMax: 0.15, grad: 0.2, incl: 0.08, luxM: 1.06 }, CV: { mMin: 0.05, mLo: 0.12, mMax: 0.08, incl: 0.12, reaim: true },
        variants: [{ base: [0, -0.19], tip: [0, -0.19] }, { base: [0, 0.16], tip: [0, 0.16] }, { base: [0.14, 0.12], tip: [-0.14, -0.14], along: 0.18 }, { base: [-0.14, -0.14], tip: [0.14, 0.1], along: -0.18, lumens: 1.1, size: 0.95 }] }, dev);
      o.progress = tools.progress || (() => {});
      while (o.sectors * o.rings > input.limits.maxFacets) { if (o.rings > 3 && o.sectors < 5 * o.rings) o.rings--; else if (o.sectors > 6) o.sectors--; else if (o.rings > 1) o.rings--; else break; }
      if (!o.f) o.f = chooseF(input, o);
      const d = design(input, o, dev.log); if (dev.done) dev.done(d);
      return { surfaces: fit(input, toSurfaces(input, d.cells, d.X, o.over).concat(hoodSurface(d.hood))), notes: ['f ' + o.f.toFixed(1), 'model J ' + d.out.J.toFixed(3) + ' q ' + d.out.q.toFixed(3)], needs: { bounces: 3 } };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
