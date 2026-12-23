/* Flux headlamp bench: opus56-proj11-high's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-proj11-high--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// proj-mask: a projector low beam for single-filament halogens in a cylindrical housing.
//   10 reflector patches (exact quadrics)  ->  a graded shield (black + filter sheets) on the lens's focal surface  ->  one aspheric lens
// See solvers/NOTES.md for the reasoning and the measured numbers.
(function (root) {
'use strict';
const RF = root.RF, V = RF.V, D2R = Math.PI / 180, R2D = 180 / Math.PI;

// ------------------------------------------------------------------ small tools
function nelderMead(f, x0, st, it) {
  const n = x0.length; let S = [[f(x0), x0]];
  for (let i = 0; i < n; i++) { const x = x0.slice(); x[i] += st[i]; S.push([f(x), x]); }
  for (let q = 0; q < it; q++) {
    S.sort((a, b) => a[0] - b[0]); const c = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += S[i][1][j] / n;
    const w = S[n], P = (a) => c.map((v, j) => v + a * (w[1][j] - v)), r = P(-1), fr = f(r);
    if (fr < S[0][0]) { const e = P(-2), fe = f(e); S[n] = fe < fr ? [fe, e] : [fr, r]; }
    else if (fr < S[n - 1][0]) S[n] = [fr, r];
    else { const k = P(fr < w[0] ? -0.5 : 0.5), fk = f(k); if (fk < Math.min(fr, w[0])) S[n] = [fk, k]; else for (let i = 1; i <= n; i++) { S[i][1] = S[i][1].map((v, j) => S[0][1][j] + 0.5 * (v - S[0][1][j])); S[i][0] = f(S[i][1]); } }
  }
  S.sort((a, b) => a[0] - b[0]); return S[0];
}
const conicSag = (R, k, r) => { const c = 1 / R, q = 1 - (1 + k) * c * c * r * r; return q < 0 ? NaN : c * r * r / (1 + Math.sqrt(q)); };

// ------------------------------------------------------------------ the lens (axis +x; front vertex xf, back vertex xf + t)
// nearest-sheet hit on a conic of revolution; writes the point and unit normal into H
const H = new Float64Array(6);
function hitConic(ox, oy, oz, dx, dy, dz, xv, R, k) {
  const s = ox - xv, k1 = 1 + k, a = dy * dy + dz * dz + k1 * dx * dx, b = oy * dy + oz * dz + k1 * s * dx - R * dx, c = oy * oy + oz * oz + k1 * s * s - 2 * R * s;
  let t;
  if (Math.abs(a) < 1e-14) t = -c / (2 * b);
  else {
    const D = b * b - a * c; if (D < 0) return false; const q = Math.sqrt(D), t1 = (-b - q) / a, t2 = (-b + q) / a, S1 = s + t1 * dx, S2 = s + t2 * dx;
    const o1 = 1 - k1 * S1 / R >= 0, o2 = 1 - k1 * S2 / R >= 0; if (!o1 && !o2) return false;
    t = o1 && (!o2 || Math.abs(S1) < Math.abs(S2)) ? t1 : t2;
  }
  const px = ox + t * dx, py = oy + t * dy, pz = oz + t * dz, nx = k1 * (px - xv) - R, l = 1 / Math.sqrt(nx * nx + py * py + pz * pz);
  H[0] = px; H[1] = py; H[2] = pz; H[3] = nx * l; H[4] = py * l; H[5] = pz * l; return true;
}
const DD = new Float64Array(3);
function refr(dx, dy, dz, nx, ny, nz, eta) {
  let c = dx * nx + dy * ny + dz * nz; if (c > 0) { nx = -nx; ny = -ny; nz = -nz; } else c = -c;
  const k = 1 - eta * eta * (1 - c * c); if (k < 0) return false; const f = eta * c - Math.sqrt(k);
  DD[0] = eta * dx + f * nx; DD[1] = eta * dy + f * ny; DD[2] = eta * dz + f * nz; return true;
}
// forward ray (from the shield side) through the lens: exit direction in DD, or false
function throughLens(L, ox, oy, oz, dx, dy, dz) {
  if (!hitConic(ox, oy, oz, dx, dy, dz, L.xf, L.R1, L.k1) || H[1] * H[1] + H[2] * H[2] > L.r * L.r) return false;
  const px = H[0], py = H[1], pz = H[2]; if (!refr(dx, dy, dz, H[3], H[4], H[5], 1 / L.n)) return false;
  const ex = DD[0], ey = DD[1], ez = DD[2];
  if (!hitConic(px, py, pz, ex, ey, ez, L.xf + L.t, L.R2, L.k2) || H[1] * H[1] + H[2] * H[2] > L.r * L.r) return false;
  return refr(ex, ey, ez, H[3], H[4], H[5], L.n);
}
const APER = []; for (let i = 0; i < 8; i++) for (let j = 0; j < 16; j++) { const r = Math.sqrt((i + 0.5) / 8), a = 2 * Math.PI * (j + 0.5) / 16; APER.push([r * Math.cos(a), r * Math.sin(a)]); }
// a parallel beam from direction (h, v) traced backwards: the lines it makes in the shield space
function backBeam(L, h, v) {
  const d = [-Math.cos(v * D2R) * Math.cos(h * D2R), Math.cos(v * D2R) * Math.sin(h * D2R), -Math.sin(v * D2R)], out = [], xb = L.xf + L.t;
  for (const q of APER) {
    const s = (L.t / 2 + 50) / -d[0], oy = q[0] * L.r - s * d[1], oz = q[1] * L.r - s * d[2];
    if (!hitConic(xb + 50, oy, oz, d[0], d[1], d[2], xb, L.R2, L.k2) || Math.hypot(H[1], H[2]) > L.r * 1.0001) continue;
    const px = H[0], py = H[1], pz = H[2]; if (!refr(d[0], d[1], d[2], H[3], H[4], H[5], 1 / L.n)) continue;
    const ex = DD[0], ey = DD[1], ez = DD[2];
    if (!hitConic(px, py, pz, ex, ey, ez, L.xf, L.R1, L.k1) || Math.hypot(H[1], H[2]) > L.r * 1.0001) continue;
    const gx = H[0], gy = H[1], gz = H[2]; if (!refr(ex, ey, ez, H[3], H[4], H[5], L.n)) continue;
    out.push([gx, gy, gz, DD[1] / DD[0], DD[2] / DD[0]]);
  }
  return out;
}
// where that beam is thinnest vertically: x, mean y and z there, rms spreads
function focusOf(B) {
  const n = B.length; let ma = 0, mb = 0; const q = B.map(([x, y, z, my, mz]) => { const a = z - mz * x; ma += a / n; mb += mz / n; return [a, mz]; });
  let A = 0, C = 0; for (const [a, m] of q) { A += (m - mb) ** 2; C += (m - mb) * (a - ma); } const x = -C / A;
  let sy = 0, sz = 0, yy = 0, zz = 0; for (const b of B) { const y = b[1] + b[3] * (x - b[0]), z = b[2] + b[4] * (x - b[0]); sy += y / n; sz += z / n; yy += y * y / n; zz += z * z / n; }
  return { x, y: sy, z: sz, dy: Math.sqrt(Math.max(0, yy - sy * sy)), dz: Math.sqrt(Math.max(0, zz - sz * sz)) };
}
// a biconic lens of focal length f and radius r: the shape with the least vertical blur of the cut-off line, field by field
const FIELDS = [[0, 2], [2, 2], [4, 1.5], [8, 1], [13, 0.6]];
function designLens(n, f, r, tMax) {
  const mk = (x) => { const t = x[3] * r, p1 = x[0] / f, p2 = (1 / f - p1) / (1 - t / n * p1); return { n, f, r, t, xf: 0, R1: (n - 1) / p1, k1: x[1], R2: -(n - 1) / p2, k2: x[2] }; };
  const merit = (x) => {
    if (x[3] < 0.08 || x[3] * r > tMax || Math.abs(x[0]) < 0.01 || Math.abs(x[1]) > 60) return 1e6;
    const L = mk(x), s1 = conicSag(L.R1, L.k1, r * 1.001), s2 = conicSag(L.R2, L.k2, r * 1.001); if (!isFinite(s1) || !isFinite(s2)) return 1e6;
    const edge = L.t + s2 - s1; let m = edge < 2 ? (2 - edge) * 10 : 0;
    for (const [h, w] of FIELDS) { const B = backBeam(L, h, 0); if (B.length < APER.length / 2) return 1e5; const F = focusOf(B); m += w * ((F.dz / f * R2D) ** 2 + 0.03 * (F.dy / f * R2D) ** 2 + 0.3 * (1 - B.length / APER.length)); }
    return m + 0.02 * x[3];
  };
  let best = [Infinity]; for (const q of [-0.2, 0.2, 0.45]) { let B = [0, [q, q < 0 ? 2 : -1, -0.6, Math.min(0.8, 0.9 * tMax / r)]]; for (let k = 0; k < 3; k++) B = nelderMead(merit, B[1], [0.1, 0.6, 0.3, -0.1], 200); if (B[0] < best[0]) best = B; }
  const L = mk(best[1]); L.merit = best[0]; return L;
}
// place the lens with its last point at xBack, and tabulate the focal surface: shield x(y), and direction -> shield point
function placeLens(L, xBack) {
  const s2 = conicSag(L.R2, L.k2, L.r), top = Math.max(0, s2); L.xf = xBack - top - L.t;
  L.focal = []; for (let h = -30; h <= 30; h += 1) { const B = backBeam(L, h, 0); if (B.length < 24) continue; const F = focusOf(B); L.focal.push({ h, x: F.x, y: F.y, dz: F.dz / L.f * R2D }); }
  L.xm = L.focal.reduce((a, q) => (Math.abs(q.h) < Math.abs(a.h) ? q : a)).x; return L;
}
function interp(T, kx, ky, x) { const inc = T[T.length - 1][kx] > T[0][kx]; let i = 0; while (i < T.length - 2 && (inc ? T[i + 1][kx] < x : T[i + 1][kx] > x)) i++; const a = T[i], b = T[i + 1]; return a[ky] + (x - a[kx]) / (b[kx] - a[kx]) * (b[ky] - a[ky]); }

// ------------------------------------------------------------------ rays from the filament
// low-discrepancy sample of the bulb's own emission (the host's sampler), minus what the fixed black top stops
function bulbRays(input, N) {
  const S = RF.Source.makeSampler(input.source), g = [], o = new Float64Array(3), d = new Float64Array(3), out = [];
  let ph = 1.5; for (let k = 0; k < 40; k++) ph = Math.pow(1 + ph, 1 / 6); for (let j = 1; j <= 5; j++) g.push(Math.pow(1 / ph, j) % 1);
  const fx = (input.fixed || []).length ? RF.Geo.compile(input.fixed) : null, x = [0, 0, 0, 0, 0];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < 5; j++) x[j] = (0.5 + (i + 1) * g[j]) % 1;
    RF.Source.sampleRay(S, x[0], x[1], x[2], x[3], x[4], o, d);
    if (fx) { let b = false; for (let k = 0; k < fx.n && !b; k++) b = RF.Geo.intersect(fx.D, fx.poly, k, o[0], o[1], o[2], d[0], d[1], d[2], 1e-9, Infinity) >= 0; if (b) continue; }
    out.push(o[0], o[1], o[2], d[0], d[1], d[2]);
  }
  return Float64Array.from(out);
}

const api = { nelderMead, conicSag, designLens, placeLens, backBeam, focusOf, interp, bulbRays, throughLens, DD, D2R, R2D };

// ------------------------------------------------------------------ the bowl: reflector patches on (and bent away from) one ellipsoid
// base ellipsoid: foci at the filament (origin of the local frame) and at the shield centre, vertex c0 behind the filament
function baseEllipsoid(xm, c0) { const c = xm / 2, a = c + c0, b2 = a * a - c * c; return { a, c, b2, rho: (cosT) => b2 / (a - c * cosT) }; }
// patches: one or two rings (neck side / rim side) of azimuth sectors; a ring = { cuts: [deg...], half } (0 = left (+y), 90 = up)
function layoutOf(name) {
  const even = (n, off) => Array.from({ length: n }, (_, i) => off + 360 * i / n);
  if (name === 'ten') return [{ cuts: even(10, -18), half: 0 }];
  if (name === 'tenb') return [{ cuts: even(10, 0), half: 0 }];
  if (name === 'sides') return [{ cuts: [-36, -12, 12, 36, 90, 144, 168, 192, 216, 270], half: 0 }];
  if (name === 'sidesc') return [{ cuts: [-25, 0, 25, 60, 120, 155, 180, 205, 240, 300], half: 0 }];
  if (name > 0) return [{ cuts: even(+name, -180 / name), half: 0 }];
  throw new Error('layout ' + name);
}
function bowlFrame(input, L, o) {
  const src = input.source.pos, env = input.envelope, R = Math.min(env.half[1], env.half[2]) - 0.4, xBack = env.center[0] - env.half[0] + 0.5 - src[0], xm = L.xm - src[0];
  const E = baseEllipsoid(xm, o.c0), keep = (env.keepOut || 0) + 0.3;
  // the neck: bulb hole of radius rNeck; the rim: the housing wall
  const at = (T) => { const q = E.rho(Math.cos(T)); return [q * Math.cos(T), q * Math.sin(T)]; };
  let tN = Math.PI - 0.02, tR = 0.3; while (tN > 1 && (at(tN)[1] < o.rNeck || at(tN)[0] < xBack)) tN -= 0.005; while (tR < 2.5 && at(tR)[1] > R - 0.3) tR += 0.005;
  while (tR < 2.5 && at(tR)[0] > o.xRim) tR += 0.005;
  return { src, R, E, tN, tR, xm, keep, at, xBack };
}
// every ray that meets the bowl: [ox oy oz dx dy dz t theta phi] (origin relative to the filament centre)
function bowlRays(F, rays) {
  const n = rays.length / 6, E = F.E, out = [];
  for (let i = 0; i < n; i++) {
    const q = 6 * i, ox = rays[q] - F.src[0], oy = rays[q + 1] - F.src[1], oz = rays[q + 2] - F.src[2], dx = rays[q + 3], dy = rays[q + 4], dz = rays[q + 5];
    const X = ox - E.c, A = dx * dx / (E.a * E.a) + (dy * dy + dz * dz) / E.b2, B = X * dx / (E.a * E.a) + (oy * dy + oz * dz) / E.b2, C = X * X / (E.a * E.a) + (oy * oy + oz * oz) / E.b2 - 1;
    const t = (-B + Math.sqrt(Math.max(0, B * B - A * C))) / A, hx = ox + t * dx, hy = oy + t * dy, hz = oz + t * dz, T = Math.atan2(Math.hypot(hy, hz), hx);
    if (T > F.tN || T < F.tR) continue; out.push(ox, oy, oz, dx, dy, dz, t, T, Math.atan2(hz, hy) * R2D);
  }
  return Float64Array.from(out);
}
const RS = 9;
function sectorRays(F, all, s) {
  const n = all.length / RS, w = s.p1 - s.p0, hf = s.half, tS = F.tS; let k = 0, st = 0; const buf = F.buf || (F.buf = new Float64Array(all.length));
  for (let i = 0, q = 0; i < n; i++, q += RS) { const T = all[q + 7]; if (hf === 1 ? T < tS : hf === 2 ? T >= tS : false) continue; let p = all[q + 8] - s.p0; if (p < 0) p += 360; else if (p >= 360) p -= 360; if (p < 0) p += 360; if (p < w) { for (let j = 0; j < RS; j++) buf[k++] = all[q + j]; st += T; } }
  s.tm = k ? st / (k / RS) : (F.tN + F.tR) / 2; return buf.slice(0, k);
}
// one patch: P on the base at the middle of its sector, aimed at (y, z) on the shield, with vergences (horizontal, vertical)
function patchOf(F, L, s, g) {
  const pm = (s.p0 + s.p1) / 2 * D2R, tm = s.tm, [ax, ar] = F.at(tm), P = [ax, ar * Math.cos(pm), ar * Math.sin(pm)], Z = [F.xm, g[0], g[1]], d2 = Math.hypot(Z[0] - P[0], Z[1] - P[1], Z[2] - P[2]);
  const vg = [g[2] / d2, g[3] / d2], q = RF.Geo.facetQuadric2(P, [0, 0, 0], Z, vg, [0, 1, 0]);
  return { P, Z, vg, A: q.A, b: q.b, n: q.n };
}
const GH = { h0: -25, dh: 0.5, nh: 100, v0: -10, dv: 0.1, nv: 160 };
const binOm = (j) => GH.dh * D2R * (Math.sin((GH.v0 + (j + 1) * GH.dv) * D2R) - Math.sin((GH.v0 + j * GH.dv) * D2R));
// the patch's own far field (energy per bin, in rays) and how much of its light goes through the lens
function tracePatch(F, L, q, rays, out, tap) {
  if (out) out.fill(0); const n = rays.length / RS, A = q.A, b = q.b, P = q.P, R2 = F.R * F.R, sx = F.src[0]; let inn = 0;
  for (let i = 0; i < n; i++) {
    const k = RS * i, dx = rays[k + 3], dy = rays[k + 4], dz = rays[k + 5], x = rays[k] - P[0], y = rays[k + 1] - P[1], z = rays[k + 2] - P[2], t0 = rays[k + 6];
    const Adx = A[0] * dx + A[1] * dy + A[2] * dz, Ady = A[3] * dx + A[4] * dy + A[5] * dz, Adz = A[6] * dx + A[7] * dy + A[8] * dz;
    const Axx = A[0] * x + A[1] * y + A[2] * z, Axy = A[3] * x + A[4] * y + A[5] * z, Axz = A[6] * x + A[7] * y + A[8] * z;
    const a = dx * Adx + dy * Ady + dz * Adz, B = 2 * (x * Adx + y * Ady + z * Adz) + b[0] * dx + b[1] * dy + b[2] * dz, C = x * Axx + y * Axy + z * Axz + b[0] * x + b[1] * y + b[2] * z;
    let t; if (Math.abs(a) < 1e-12) t = -C / B; else { const D = B * B - 4 * a * C; if (D < 0) continue; const w = Math.sqrt(D), t1 = (-B - w) / (2 * a), t2 = (-B + w) / (2 * a); t = Math.abs(t1 - t0) < Math.abs(t2 - t0) ? t1 : t2; }
    if (!(t > 1)) continue;
    const X = x + t * dx, Y = y + t * dy, Z = z + t * dz, wx = X + P[0], wy = Y + P[1], wz = Z + P[2]; if (wy * wy + wz * wz > R2) continue;
    let nx = b[0] + 2 * (A[0] * X + A[1] * Y + A[2] * Z), ny = b[1] + 2 * (A[3] * X + A[4] * Y + A[5] * Z), nz = b[2] + 2 * (A[6] * X + A[7] * Y + A[8] * Z); const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= l; ny *= l; nz *= l;
    const c = 2 * (dx * nx + dy * ny + dz * nz), ex = dx - c * nx, ey = dy - c * ny, ez = dz - c * nz; if (!(ex > 0.1)) continue;
    if (!throughLens(L, wx + sx, wy, wz, ex, ey, ez)) continue; inn++;
    const h = Math.atan2(-DD[1], DD[0]) * R2D, v = Math.asin(DD[2]) * R2D; if (tap) { tap(h, v, wx + sx, wy, wz, ex, ey, ez); continue; } const ih = Math.floor((h - GH.h0) / GH.dh), iv = Math.floor((v - GH.v0) / GH.dv);
    if (ih >= 0 && ih < GH.nh && iv >= 0 && iv < GH.nv) out[iv * GH.nh + ih]++;
  }
  return inn / Math.max(1, n);
}

// ------------------------------------------------------------------ what a beam is worth (the bench's own formula, on a grid)
const REACH = [['R', 50, 70, 140, 0.20], ['L', 40, 50, 70, 0.20], [250, 40, 50, 70, 0.15], [-250, 40, 50, 70, 0.15], [150, 40, 45, 60, 0.15], [-150, 40, 45, 60, 0.15]];
const reachF = (d, fl, ba, ce) => (!(d > 0) ? 0.6 : d < fl ? 0.6 + 0.15 * d / fl : d < ba ? 0.75 + 0.25 * (d - fl) / (ba - fl) : d < ce ? 1 + 0.5 * (d - ba) / (ce - ba) : 1.5);
// road sample lines, precomputed: for each, a list of stations, each [cos/r^2, h, v] x 2 lamps (x sides for curves)
const LINES = (() => {
  const out = []; const lamp = (p, nrm) => [0.7, -0.7].map((y) => { const d = [p[0], p[1] - y, p[2] - 0.65], r = Math.hypot(...d), cos = nrm === 'up' ? -d[2] / r : (d[0] * nrm[0] + d[1] * nrm[1]) / r; return [cos / (r * r), Math.atan2(-d[1], d[0]) * R2D, Math.asin(d[2] / r) * R2D]; });
  for (const q of REACH) {
    const st = [];
    if (q[0] === 'R' || q[0] === 'L') for (let x = q[0] === 'R' ? 10 : 15; x <= 142; x += x < 40 ? 2 : 1) st.push({ s: x, e: [lamp([x, q[0] === 'R' ? -1.65 : 4.95, 0.25], [1, 0])] });
    else { const R = Math.abs(q[0]), sg = q[0] < 0 ? 1 : -1; for (let s = 10; s <= 72; s += s < 40 ? 2 : 1) { const a = s / R, t = [Math.cos(a), sg * Math.sin(a)], c = [R * Math.sin(a), sg * R * (1 - Math.cos(a))]; st.push({ s, e: [-1, 1].map((k) => lamp([c[0] - k * 1.65 * t[1], c[1] + k * 1.65 * t[0], 0.25], t)) }); } }
    out.push(st);
  }
  const uni = []; for (let x = 10; x <= 100; x += 5) { const pts = []; for (let i = 0; i < 9; i++) pts.push(...lamp([x, -1.8 + 3.6 * i / 8, 0], 'up')); uni.push(pts); }
  return { reach: out, uni };
})();
// regulation and supplemental minimums below the cut-off, at the reading position we intend (inside the 1/4 deg re-aim): [h, v, min, weight]
const MINS = [[1.3, -0.6, 10000, 0.2], [0, -0.86, 4500, 0.2], [-3.5, -0.7, 1800, 0.2], [2, -1.27, 15000, 0.2], [-9, -1.8, 1250, 0.2], [9, -1.8, 1250, 0.2], [-15, -1.8, 1000, 0.2], [15, -1.8, 1000, 0.2],
  [-12, -1.8, 3000, 0.1], [12, -1.8, 3000, 0.1], [3, -1.1, 10000, 0.1], [4, -1.1, 8000, 0.1]];
// light the shield must have behind it above the cut-off (it is dimmed to what the sign points need)
// boxes [h, v, cd, half-width h, v] wide enough to hold several of the model's rays (a 1/4 deg box held one, and the search learned to put it there)
const SUPPLY = [[-8.15, 3.95, 260, 0.6, 0.4], [8.15, 3.95, 260, 0.6, 0.4], [-4, 2, 350, 0.9, 0.4], [1.2, 1.6, 700, 0.5, 0.35], [3, 1.6, 700, 0.5, 0.35], [1.2, 0.75, 1800, 0.4, 0.25], [3, 0.75, 1800, 0.4, 0.25], [-20, -3.8, 800, 1, 0.35], [20, -3.8, 800, 1, 0.35]];
const LUX = 5.35;   // the 5 lx of the reach metric, plus a margin for the model's own noise
const SAT = new Float64Array((GH.nh + 1) * (GH.nv + 1));
function buildSat(I, j0, j1) { const W = GH.nh + 1; if (j0 > 0) for (let i = 0; i <= GH.nh; i++) SAT[j0 * W + i] = 0; for (let j = j0 || 0; j < (j1 || GH.nv); j++) { let row = 0; for (let i = 0; i < GH.nh; i++) { row += I[j * GH.nh + i]; SAT[(j + 1) * W + i + 1] = SAT[j * W + i + 1] + row; } } if (j1 && j1 < GH.nv) for (let i = 0; i <= GH.nh; i++) for (let j = j1 + 1; j <= Math.min(GH.nv, j1 + 8); j++) SAT[j * W + i] = SAT[j1 * W + i]; if (j0 > 0) for (let j = Math.max(0, j0 - 6); j < j0; j++) for (let i = 0; i <= GH.nh; i++) SAT[j * W + i] = 0; }
// mean over a box (fractional edges in v, h)
function satAt(x, y) { const W = GH.nh + 1; if (x < 0) x = 0; else if (x > GH.nh) x = GH.nh; if (y < 0) y = 0; else if (y > GH.nv) y = GH.nv; let i = x | 0, j = y | 0; if (i === GH.nh) i--; if (j === GH.nv) j--; const a = x - i, b = y - j, m = j * W + i; return (1 - b) * ((1 - a) * SAT[m] + a * SAT[m + 1]) + b * ((1 - a) * SAT[m + W] + a * SAT[m + W + 1]); }
function boxI(h, v, k, kv) { const x0 = (h - k - GH.h0) / GH.dh, x1 = (h + k - GH.h0) / GH.dh, y0 = (v - (kv || k) - GH.v0) / GH.dv, y1 = (v + (kv || k) - GH.v0) / GH.dv; return (satAt(x1, y1) - satAt(x0, y1) - satAt(x1, y0) + satAt(x0, y0)) / ((x1 - x0) * (y1 - y0)); }
// the cut-off line (deg) by azimuth: low in front of the oncoming driver, a step up on the right, the kerb side higher
function cutAt(h, o) { const c = o.cut; for (let i = c.length - 1; i > 0; i--) if (h >= c[i][0]) return c[i][1]; return c[0][1]; }
const CUT = [[-90, -0.02], [-17, 0], [-4.9, 0], [-1.9, -0.05], [-0.9, -0.16], [0.25, 0.06], [3.5, 0.3], [4.7, 0.9], [14, 0.6], [16.5, 0.2], [19, 0]];
// ... lowered where this lens blurs the edge (rms dz): the 1.5U / 1U / 0.5U maximums sit just above it
function cutFor(L, cut) { return cut.map(([h, v]) => { const dz = Math.max(interp(L.focal, 'h', 'dz', Math.max(-20, h - 1)), interp(L.focal, 'h', 'dz', Math.max(-20, Math.min(20, h + 1.5)))); return [h, h >= 3.5 ? Math.max(-0.25, Math.min(v, 1.2 - 4 * dz)) : h < -4 ? Math.max(-0.25, Math.min(v, 0.4 - 4 * dz)) : v]; }); }
const J1 = new Float64Array(GH.nh * GH.nv);
// my own limit, not the bench's: nothing in the score stops the search from piling 80,000 cd on the verge at 13 R (free lumens), or 37,000 cd above
// the horizon there. Side light is held to SIDE.max cd at 5 deg, tapering to 0.7 x that at 14 deg (setting sideMax), and the raised kerb side to
// 4,000 cd above the horizon.
const SIDE = { max: 40000 };
function sideCap(h, v) { const a = Math.abs(h); return v > 0 && h > 3.5 ? 4000 : a <= 5 ? 1e9 : SIDE.max * (1 - 0.3 * Math.min(1, (a - 5) / 9)); }
// the largest intensity the shield lets through: lane-lux level lam (lx), nothing under 4 D, FMVSS maximums
function capAt(h, v, lam, o) {
  if (v < (Math.abs(h) > 16 ? -4.7 : -4)) return 0;
  const a = Math.abs(v), r = 0.65 / Math.tan(a * D2R), hl = Math.atan(2.5 / r) * R2D; let c = sideCap(h, v);
  if (a > 0.45 && Math.abs(h) < hl + 0.35) c = Math.min(c, lam * r * r / (2 * Math.sin(a * D2R)));
  // minimums win over the lane level
  if (v < -0.95 && v > -1.6) { if (h > 1.4 && h < 2.6) c = Math.max(c, 18500); else if (h >= 2.6 && h < 3.5) c = Math.max(c, v > -1.4 ? 12200 : 0); else if (h >= 3.5 && h < 4.7) c = Math.max(c, v > -1.4 ? 9900 : 0); }
  if (h > -4.1 && h < -2.9 && v < -0.8 && v > -1.42) c = Math.min(c, 10800);   // 0.86D 3.5L max 12,000, read 1/4 deg lower
  return c;
}
// score of the best shield in front of a given supply I0 (cd on the grid); flux = bulb lumens
function worth(I0, flux, o, full) {
  let best = null; const nh = GH.nh, nv = GH.nv; const cutI = o.cutI || (o.cutI = Array.from({ length: nh }, (_, i) => cutAt(GH.h0 + (i + 0.5) * GH.dh, o)));
    // supply above the cut-off
  buildSat(I0); let miss = 0; for (const [h, v, need, a, b] of SUPPLY) { const x = boxI(h, v, a, b) / need; if (x < 1) miss += 0.12 * (1 - x); }
  const jTop = o.jTop || (o.jTop = Math.min(nv, Math.ceil((Math.max(...o.cut.map((c) => c[1])) - GH.v0) / GH.dv) + 6)), jLow = Math.round((-4.7 - GH.v0) / GH.dv);
  const capOf = (lam) => { const C = o.caps || (o.caps = new Map()); let g = C.get(lam); if (!g) { g = new Float64Array(nh * nv); for (let j = 0; j < nv; j++) { const v = GH.v0 + (j + 0.5) * GH.dv; for (let i = 0; i < nh; i++) { const h = GH.h0 + (i + 0.5) * GH.dh, over = (cutI[i] - v) / GH.dv + 0.5; g[j * nh + i] = over > 0 ? (v < -0.45 || Math.abs(h) > 3.5 ? capAt(h, v, lam) : over < 1 ? -over : 1e12) : 0; } } C.set(lam, g); } return g; };
  const levels = full ? [0.21, 0.25, 0.3, 0.36, 0.43, 0.5, 0.6, 0.72, 0.86, 1.05, 1.3] : [0.3, 0.43, 0.6, 0.86, 1.2];
  for (const lam of levels) {
    let lm = 0; const cg = capOf(lam);
    for (let j = jLow; j < jTop; j++) { let row = 0; for (let m = j * nh, e = m + nh; m < e; m++) { const c = cg[m]; let x = I0[m]; if (c < 0) x *= -c; else if (x > c) x = c; J1[m] = x; row += x; } lm += row * binOm(j); }
    buildSat(J1, jLow, jTop); let reach = 0; const ds = [];
    for (let k = 0; k < REACH.length; k++) {
      const st = LINES.reach[k], q = REACH[k]; let d = 0, prev = null;
      for (const s of st) { let e = Infinity; for (const side of s.e) { let t = 0; for (const p of side) t += p[0] * boxI(p[1], p[2], 0.2); if (t < e) e = t; } if (e < LUX) { if (prev) d = prev.s + (s.s - prev.s) * Math.max(0, Math.min(1, (prev.e - LUX) / (prev.e - e))); break; } prev = { s: s.s, e }; d = s.s; }
      ds.push(+d.toFixed(1)); reach += q[4] * reachF(d, q[1], q[2], q[3]);
    }
    let mx = 0, mn = 1e9; for (const u of LINES.uni) { let e = 0; for (const p of u) e += p[0] * boxI(p[1], p[2], 0.2); e /= 9; if (e > mx) mx = e; if (e < mn) mn = e; }
    const Lg = Math.log10(mx / Math.max(1e-4, mn)), uni = Math.max(-0.1, Math.min(0.25, 0.1 * (2.5 - Lg)));
    let pk = 0; for (let h = -2; h <= 4; h += 0.5) for (let v = -1; v <= -0.2; v += 0.1) pk = Math.max(pk, boxI(h, v, 0.229));
    let pen = 0, fails = []; for (const [h, v, mi, w] of MINS) { const x = boxI(h, v, 0.229) / (mi * 1.13); if (x < 1) { pen += w * Math.min(1, 0.4 + 3 * (1 - x)); if (full) fails.push([h, v, Math.round(x * mi * 1.13), mi]); } }
    const otf = 0.7 + 2 / 3 * lm / flux, sc = reach * (1 + uni + 0.1 + Math.max(0, Math.min(0.05, 0.05 * (pk - 3e4) / 3e4))) * otf * Math.max(0, 1 - pen) * (1 - miss);
    if (!best || sc > best.score) best = { score: sc, lam, reach, uni, otf, lm, pk: Math.round(pk), pen, miss, ds, fails, Lg };
  }
  return best;
}
// ------------------------------------------------------------------ bending the patches: a pattern search on `worth`
function lcg(seed) { let s = (seed * 2654435761 + 12345) >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function bowlState(input, L, rays, nRays, o, from) {
  const F = bowlFrame(input, L, o), all = bowlRays(F, rays), T = []; for (let i = 7; i < all.length; i += RS) T.push(all[i]); T.sort((a, b) => a - b); F.tS = T[T.length >> 1]; F.taken = T.length / nRays;
  const S = [], G = [], deg = L.f * D2R;
  layoutOf(o.layout).forEach((r, ri) => r.cuts.forEach((c, i) => { const p1 = i + 1 < r.cuts.length ? r.cuts[i + 1] : r.cuts[0] + 360; S.push({ p0: c, p1, half: r.half, ring: ri, i, n: r.cuts.length }); }));
  if (from) return { fine: true, F, all, S: from.S.map((s) => Object.assign({}, s)), G: from.G.map((g) => g.map((x, i) => (i < 2 ? x * L.f / from.L.f : x))), L, o };
  S.forEach((s, k) => { const pm = (s.p0 + s.p1) / 2 * D2R, sn = Math.abs(Math.sin(pm)); G.push([(k % 2 ? 1 : -1) * 3 * deg * (1 - 0.6 * sn) + deg, (1.2 + 2.5 * sn) * deg, 0.8, 1]); });
  return { F, all, S, G, L, o };
}
function tuneBowl(input, st, nRays, rounds, kick) {
  const { F, all, S, L, o } = st, G = st.G.map((g) => g.slice()), SS = S.map((s) => Object.assign({}, s)), flux = input.source.power, K = input.limits.reflectivity * 0.96 * 0.96, deg = L.f * D2R;
  const n = GH.nh * GH.nv, NS = SS.length, per = SS.map(() => new Float64Array(n)), sum = new Float64Array(n), tA = new Float64Array(n), tB = new Float64Array(n), I = new Float64Array(n), omi = Array.from({ length: GH.nv }, (_, j) => flux * K / nRays / binOm(j));
  const D = [4 * deg, 1.2 * deg, 0.35, 0.3, 6], lim = [[-22 * deg, 22 * deg], [-1 * deg, 9 * deg], [-1.5, 3.5], [-0.5, 3]];
  const moved = new Set(); if (kick) { const rnd = lcg(kick); for (let q = 0; q < 3; q++) { const k = Math.floor(rnd() * NS); moved.add(k); for (let p = 0; p < 4; p++) G[k][p] = Math.max(lim[p][0], Math.min(lim[p][1], G[k][p] + (rnd() * 2 - 1) * 2.2 * D[p])); } }
  const lists = SS.map((s) => sectorRays(F, all, s));
  const score = () => { for (let j = 0; j < GH.nv; j++) { const c = omi[j]; for (let m = j * GH.nh, e = m + GH.nh; m < e; m++) I[m] = sum[m] * c; } return worth(I, flux, o); };
  SS.forEach((s, k) => { tracePatch(F, L, patchOf(F, L, s, G[k]), lists[k], per[k]); for (let m = 0; m < n; m++) sum[m] += per[k][m]; });
  let cur = score(), evals = 0; const steps = SS.map(() => D.map((d) => d * (kick ? 0.5 : st.fine ? 0.25 : 1)));
  for (let it = 0; it < rounds; it++) {
    const s0 = cur.score, only = kick && it < 4;   // after a kick: settle the kicked patches first
    if (only === false && kick && it === 4 && cur.score < o.beat - 0.03) break;   // hopeless: stop here
    for (let k = 0; k < NS; k++) for (let p = 0; p < 5; p++) {
      if (only && !moved.has(k)) continue;
      if (p === 4 && it % 3 !== 1) continue;
      let ok = false;
      for (const sg of [1, -1]) {
        if (p < 4) {
          const g = G[k].slice(); g[p] += sg * steps[k][p]; if (g[p] < lim[p][0] || g[p] > lim[p][1]) continue;
          tracePatch(F, L, patchOf(F, L, SS[k], g), lists[k], tA); evals++;
          for (let m = 0; m < n; m++) sum[m] += tA[m] - per[k][m];
          const s2 = score(); if (s2.score > cur.score + 1e-5) { cur = s2; G[k] = g; per[k].set(tA); ok = true; break; }
          for (let m = 0; m < n; m++) sum[m] += per[k][m] - tA[m];
        } else {   // move the border between this sector and the next one of its ring
          const s = SS[k], k2 = s.i + 1 < s.n ? k + 1 : k + 1 - s.n, a = Object.assign({}, s), b = Object.assign({}, SS[k2]), d = sg * steps[k][4]; a.p1 += d; b.p0 += d; if (a.p1 - a.p0 < 9 || b.p1 - b.p0 < 9 || a.p1 - a.p0 > 100 || b.p1 - b.p0 > 100) continue;
          const la = sectorRays(F, all, a), lb = sectorRays(F, all, b); tracePatch(F, L, patchOf(F, L, a, G[k]), la, tA); tracePatch(F, L, patchOf(F, L, b, G[k2]), lb, tB); evals += 2;
          for (let m = 0; m < n; m++) sum[m] += tA[m] + tB[m] - per[k][m] - per[k2][m];
          const s2 = score(); if (s2.score > cur.score + 1e-5) { cur = s2; SS[k] = a; SS[k2] = b; lists[k] = la; lists[k2] = lb; per[k].set(tA); per[k2].set(tB); ok = true; break; }
          for (let m = 0; m < n; m++) sum[m] += per[k][m] + per[k2][m] - tA[m] - tB[m];
        }
      }
      steps[k][p] *= ok ? 1.3 : 0.6;
    }
    if (cur.score - s0 < 6e-4 && it > 5) break;
  }
  score(); return { F, all, S: SS, G, L, o, best: worth(I, flux, o, true), I: I.slice(), evals };
}
// the whole search. Proportions first (focal length, shield distance, bowl depth: quick descents with few rays), then patch layouts,
// then kicks from the best. Counted in steps, never in seconds, so two runs give the same lamp.
function search(input, n, o, budget, log) {
  const env = input.envelope, sx = input.source.pos[0], R = Math.min(env.half[1], env.half[2]), back = sx - (env.center[0] - env.half[0]), xe = env.center[0] + env.half[0] - 0.2 - sx, all = bulbRays(input, 180000);
  const few = (k) => all.subarray(0, Math.floor(all.length / 6 * k / 3) * 6);
  const share = (k) => 60000 * k, opt = (q, L) => Object.assign({}, o, { cut: cutFor(L, o.cut), c0: q.c0, layout: q.lay, rNeck: Math.min(9, q.c0 * 0.8 + 2), xRim: (L.xm - sx) * 0.7, caps: null, cutI: null });
  const lenses = new Map(), lensAt = (f, xb) => { const key = f.toFixed(3); if (!lenses.has(key)) lenses.set(key, designLens(n, f, Math.min(R - 0.6, f / 1.3), Math.min(80, 0.35 * (xe + back)))); return placeLens(Object.assign({}, lenses.get(key)), xb); };
  const Re = Math.min(R, 0.42 * xe), C1 = [], nf = Math.floor(input.limits.maxFacets), lays = nf >= 10 ? ['sides', 'sidesc', 'ten'] : [Math.max(2, nf)];
  for (const fr of [1.35, 1.6, 1.9]) {
    const f = fr * Re, L0 = lensAt(f, 0); if (L0.merit > 5) continue; const len = -L0.xm; let prev = null;
    for (const xf of [0.5, 0.7, 0.9, 1.1]) { let xm = Math.min(xf * f, xe - len); if (xm < 0.25 * f || xm < 18 || (prev !== null && xm < prev * 1.08)) continue; prev = xm; for (const cc of [0.15, 0.22, 0.3]) C1.push({ f, xb: xm + len + sx, c0: Math.min(back - 0.8, cc * xm + 6), lay: lays[0] }); }
  }
  if (!C1.length) throw new Error('proj-mask: this housing is too short for a lens, a shield and a bowl around this bulb');
  const run = (q, k, rounds, from, kick) => { const L = lensAt(q.f, q.xb), op = opt(q, L), st = from ? (q === from.q ? from : bowlState(input, L, few(k), share(k), op, from)) : bowlState(input, L, few(k), share(k), op); const B = tuneBowl(input, st, share(k), rounds, kick); B.q = q; return B; };
  const byScore = (a, b) => b.best.score - a.best.score;
  let T = C1.map((q) => run(q, 0.3, 7)).sort(byScore); if (log) log.push('1: ' + T.length + ' proportions, best ' + T.slice(0, 3).map((b) => b.best.score.toFixed(3)).join(' '));
  const U = []; for (const b of T.slice(0, budget.geo)) for (const lay of lays) U.push(run(Object.assign({}, b.q, { lay }), 0.6, 10));
  T = U.sort(byScore); if (log) log.push('2: layouts, best ' + T.slice(0, 3).map((b) => b.q.lay + ' ' + b.best.score.toFixed(3)).join(' '));
  T = T.slice(0, 3).map((b) => run(Object.assign({}, b.q), 1, 14, b));
  const rnd = lcg(77); let id = 1;
  const kickOne = (B) => {
    const k = id++; B.o.beat = B.best.score; if (k % 3) return run(B.q, 1, 12, B, k);                                   // move a few patches
    const q = Object.assign({}, B.q); q.c0 = Math.min(back - 0.8, q.c0 * (0.88 + 0.26 * rnd())); q.f *= 0.95 + 0.1 * rnd(); const L0 = lensAt(q.f, 0); if (L0.merit > 5) return B;   // or the proportions
    q.xb = Math.min(xe + sx, B.L.xm * (0.93 + 0.14 * rnd()) - L0.xm); return run(q, 1, 10, B);
  };
  T = T.map((B) => { for (let i = 0; i < budget.first; i++) { const c = kickOne(B); if (c.best.score > B.best.score) B = c; } return B; }).sort(byScore);
  let B = T[0]; for (let i = 0; i < budget.kicks; i++) { const c = kickOne(B); if (c.best.score > B.best.score) B = c; }
  // finalists: the best and the best of the other starts, polished with three times the rays (the quick runs learn their own noise)
  const say = (b) => b.q.lay + ' f ' + b.L.f.toFixed(1) + ' r ' + b.L.r.toFixed(1) + ' shield x ' + b.L.xm.toFixed(1) + ' lens end ' + b.q.xb.toFixed(1) + ' bowl vertex ' + (-b.q.c0).toFixed(1) + ' model ' + b.best.score.toFixed(3) + ' lm ' + b.best.lm.toFixed(0) + ' lam ' + b.best.lam + ' reach ' + b.best.ds.join('/');
  const out = [B, T[1]].filter(Boolean).map((b) => { let P = run(Object.assign({}, b.q), 3, 8, b); if (b === B) for (let i = 0; i < budget.last; i++) { P.o.beat = P.best.score; const c = run(P.q, 3, 9, P, 1000 + i); if (c.best.score > P.best.score) P = c; } if (log) log.push('3: ' + say(b) + ' | polished: ' + say(P).replace(/.*model/, 'model')); return P; });
  return { B: out[0], second: out[1] || null };
}
Object.assign(api, { baseEllipsoid, layoutOf, bowlFrame, patchOf, tracePatch, worth, bowlState, bowlRays, sectorRays, tuneBowl, search, GH, capAt, boxI, buildSat, binOm, CUT, cutAt });

// ------------------------------------------------------------------ parts
const BLACK = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
const filter = (T) => ({ interaction: 'refract', reflectivity: 0, ior: 1, iorFront: 1, fresnelT: T, twoSided: true });
const TMIN = 0.0135;     // below this the tracer's 1 % energy floor eats the ray
// the patches as surfaces: outline = the sector's own edges on the real surface, as seen from the filament
function bowlSurfaces(B, input) {
  const { F, S, G, L } = B, out = [], src = F.src, env = input.envelope;
  // the host measures the drawn outline (clip edges lifted onto the surface): shrink a patch's rim until that is inside
  const excess = (sf) => { const C = RF.Geo.compile([sf]); let x = 0; for (const poly of RF.Geo.outline(C, 0)) for (const p of poly) { x = Math.max(x, RF.Geo.envExcess(env, p)); const d = V.dist(p, src); if (d < F.keep - 0.2) x = Math.max(x, 0.5); } return x; };
  S.forEach((s, k) => { let cut = 0.15, sf; for (let i = 0; i < 25; i++) { sf = onePatch(s, k, cut); const x = excess(sf); if (!(x > 0)) break; cut += x + 0.05; } out.push(sf); });
  return out;
  function onePatch(s, k, slack) {
    const q = patchOf(F, L, s, G[k]), M = 14, pts = [], t0 = s.half === 1 ? F.tS : F.tR, t1 = s.half === 2 ? F.tS : F.tN;
    const at = (T, ph) => { const u = [Math.cos(T), Math.sin(T) * Math.cos(ph), Math.sin(T) * Math.sin(ph)], est = F.E.rho(Math.cos(T)); let best = NaN; for (const t of RF.Geo.quadricRay(q.A, q.b, q.P, [0, 0, 0], u)) if (t > 0 && (!(best > 0) || Math.abs(t - est) < Math.abs(best - est))) best = t; return best > 0 ? V.mul(u, best) : null; };
    const inside = (p) => p && Math.hypot(p[1], p[2]) <= F.R - slack && p[0] >= F.xBack - 0.2 && V.len(p) > F.keep;
    // pull an edge point back toward the patch middle until it is inside the housing
    const edge = (T, ph) => { let a = 0; const pm = (s.p0 + s.p1) / 2 * D2R; for (let i = 0; i < 200; i++) { const p = at(T + (s.tm - T) * a, ph + (pm - ph) * 0 * a); if (inside(p)) return p; a += 0.005; } return null; };
    for (let i = 0; i <= M; i++) pts.push(edge(t0, (s.p0 + (s.p1 - s.p0) * i / M) * D2R));
    for (let i = 1; i < M; i++) pts.push(edge(t0 + (t1 - t0) * i / M, s.p1 * D2R));
    for (let i = M; i >= 0; i--) pts.push(edge(t1, (s.p0 + (s.p1 - s.p0) * i / M) * D2R));
    for (let i = M - 1; i > 0; i--) pts.push(edge(t0 + (t1 - t0) * i / M, s.p0 * D2R));
    const ok = pts.filter(Boolean), P = q.P, n = q.n, ex = V.norm(V.inPlane(n, [0, 1, 0])), ey = V.cross(n, ex);
    let q2 = ok.map((p) => { const d = V.sub(p, P); return [V.dot(d, ex), V.dot(d, ey), p]; });
    q2 = hull(q2);
    return { type: 'facet', id: 'bowl' + k, P: V.add(P, src), S0: src.slice(), Z: V.add(q.Z, src), vg: q.vg, ax: [0, 1, 0], di: 1 / Math.max(1e-6, (q.vg[0] + q.vg[1]) / 2), clip: { kind: 'poly', ref: [0, 1, 0], pts3: q2.map((x) => V.add(x[2], src)) }, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false } };
  }
}
function hull(p) { // convex hull (monotone chain) of [x, y, payload]
  p = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-9) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 1e-9) up.pop(); up.push(q); }
  lo.pop(); up.pop(); return lo.concat(up);
}
function lensPart(L, src) { return { type: 'lens', id: 'lens', O: [L.xf, src[1], src[2]], W: [1, 0, 0], r: L.r, front: { z: 0, R: L.R1, k: L.k1 }, back: { z: L.t, R: L.R2, k: L.k2 }, ior: L.n }; }

// ------------------------------------------------------------------ the shield: vertical strips along the focal surface, each cut into cells
const COLS = [-25, -22, -19, -16.5, -14, -12, -10.5, -9, -7.8, -6.8, -5.8, -4.9, -4.1, -2.9, -1.9, -0.9, 0.25, 1.4, 2.6, 3.5, 4.7, 5.8, 6.8, 7.8, 9, 10.5, 12, 14, 16.5, 19, 22, 25];
const ROWS = [0.45, 0, -0.45, -0.6, -0.75, -0.9, -1.05, -1.2, -1.42, -1.6, -1.8, -2, -2.2, -2.4, -2.6, -2.8, -3, -3.2, -3.4, -3.6, -3.8, -4];
// sign light above the cut-off: [h0, h1, v0, v1 of the window; cd wanted; h0, h1, v0, v1 where it is read]. The 4 U windows are much larger than the
// spot they light: only the lens's rim sees them, and rim rays land up to a degree off
const SIGNS = [[0.25, 3.5, 0.42, 1.12, 1300], [0.25, 3.5, 1.25, 2.0, 450], [-4.9, -2.9, 1.5, 2.5, 280], [-10.5, -6.8, 2.7, 5.3, 170, -9, -7.3, 3.5, 4.4], [6.8, 10.5, 2.7, 5.3, 170, 7.3, 9, 3.5, 4.4]];
function shieldMap(L, src, R) {
  // shield point for a direction on column edge h: the beam (h, v) where it crosses the vertical line's own depth x(h)
  const edge = (h) => { const x = interp(L.focal, 'h', 'x', h), y = interp(L.focal, 'h', 'y', h), T = []; for (const v of [-6, -4, -2, 0, 2, 4, 6]) { const B = backBeam(L, h, v); let z = 0; for (const b of B) z += (b[2] + b[4] * (x - b[0])) / B.length; T.push({ v, z }); } return { h, x, y, z: (v) => interp(T, 'v', 'z', v), zMax: Math.sqrt(Math.max(0, (R - 0.1) ** 2 - y * y)) }; };
  return edge;
}
function buildShield(L, src, R, cells, o) {
  const edge = shieldMap(L, src, R), out = [], E = COLS.map(edge), P = (e, z) => [e.x, e.y + src[1], z + src[2]];
  const quad = (id, a, b, za, zb, op) => {   // za = [z at edge a low/high], zb likewise
    const p = [P(a, za[0]), P(b, zb[0]), P(b, zb[1]), P(a, za[1])], n = V.norm(V.cross(V.sub(P(b, 0), P(a, 0)), [0, 0, 1])), c = V.mul(p.reduce((s, q) => V.add(s, q), [0, 0, 0]), 0.25);
    if (Math.max(za[1] - za[0], zb[1] - zb[0]) < 1e-4) return; out.push({ type: 'plane', id, P: c, n, clip: { kind: 'poly', pts3: p }, optics: op });
  };
  for (let c = 0; c + 1 < E.length; c++) {
    const a = E[c], b = E[c + 1], hm = (a.h + b.h) / 2, zt = Math.min(a.zMax, b.zMax), col = cells.cols[c]; if (!(zt > 1)) continue;
    // z runs opposite to v.  col.rows: [{ v0, v1, T }] from the top of the beam down; everything else black
    const rows = col.rows.slice().sort((p, q) => q.v1 - p.v1); let top = null, k = 0, zl = [-zt, -zt];
    for (const r of rows) {
      if (r.T >= TMIN * 0.999) {
        const z1 = [Math.min(zt, a.z(r.v1)), Math.min(zt, b.z(r.v1))], z0 = [Math.min(zt, a.z(r.v0)), Math.min(zt, b.z(r.v0))];
        if (z1[0] > zl[0] + 1e-4 || z1[1] > zl[1] + 1e-4) quad('sh' + c + 'b' + k, a, b, [zl[0], z1[0]], [zl[1], z1[1]], BLACK);
        if (r.T < 0.995) quad('sh' + c + 'f' + k, a, b, [z1[0], z0[0]], [z1[1], z0[1]], filter(r.T));
        zl = z0; k++;
      }
    }
    quad('sh' + c + 'b' + k, a, b, [zl[0], zt], [zl[1], zt], BLACK);
  }
  // the frame beside the strips, straight out to the housing wall
  for (const [e, sg] of [[E[0], -1], [E[E.length - 1], 1]]) { const y0 = e.y, ys = Math.sign(y0) || sg, yw = R - 0.1; if (Math.abs(y0) >= yw - 0.5) continue; const pts = [[y0, -e.zMax]]; for (let i = 1; i < 10; i++) { const t = -1 + 2 * i / 10, y = Math.abs(y0) + (yw - Math.abs(y0)) * (1 - t * t); pts.push([ys * y, Math.sin(t * Math.PI / 2) * Math.sqrt(Math.max(0, yw * yw - y * y))]); } pts.push([y0, e.zMax]); const h = hull(pts.map((p) => [p[0], p[1]])); out.push({ type: 'plane', id: 'frame' + (sg > 0 ? 'R' : 'L'), P: [e.x, y0 + src[1], src[2]], n: [1, 0, 0], clip: { kind: 'poly', pts3: h.map((p) => [e.x, p[0] + src[1], p[1] + src[2]]) }, optics: BLACK }); }
  return out;
}
function housingParts(L, F, src) {
  const O = src.slice(), W = [1, 0, 0], R = F.R + 0.2, out = [], xs = L.xm - src[0], xl = L.xf - src[0] + Math.max(0, conicSag(L.R1, L.k1, L.r));
  if (R - L.r > 0.05) out.push({ type: 'rev', id: 'holder', O, W, seg: { kind: 'line', z0: xl + 0.5, r0: L.r + 0.01, z1: xl + 0.5, r1: R }, front: 1, optics: BLACK });
  const xr = F.at(F.tR)[0] + 1; if (xs - 1 > xr) out.push({ type: 'rev', id: 'tube', O, W, seg: { kind: 'line', z0: xr, r0: R, z1: xl, r1: R }, front: 1, optics: BLACK });
  return out;
}
// far field of a design, with the tracer itself: the judge's fine grid and the road's wide grid
function farField(input, surfaces, N, plain) {
  const sc = { source: input.source, emitters: [], envelope: input.envelope, target: input.target, sim: { rays: N, res: 10, autoRes: false, bounces: 6, floor: 0.01, seed: input.seed | 0, media: true }  };
  const X = RF.Solvers.expandLenses(surfaces.concat(input.fixed || []), { media: true }), P = RF.Engine.prepare(sc, X.surfaces);
  const fine = { win: input.spec.window || [-25, 25, -10, 15], step: input.spec.step || 0.05, conv: input.spec.conv || 'A', distance: Infinity, centre: input.source.pos.slice() }, wide = Object.assign({}, fine, { win: [-45, 45, -30, 15], step: 0.25 });
  P.ffStreams = [fine, wide]; let c;
  if (plain) c = RF.Engine.runSync(P, N, 0);
  else { P.guideLearn = true; const n0 = Math.min(N, 312500); c = RF.Engine.newCtx(P, n0, 0); RF.Engine.traceRange(c, 0, n0); c.next = n0; c.done = true; while (c.N < N) { const n1 = c.N, g = RF.Engine.buildGuide(c); c = RF.Engine.extend(c, Math.min(N, 2 * n1), g); RF.Engine.traceRange(c, n1, c.N); c.next = c.N; c.done = true; } }
  return { G: RF.FarField.build(c, fine), W: RF.FarField.build(c, wide), E: c.E, errors: X.errors };
}
// mean intensity over a direction rectangle
function rect(G, h0, h1, v0, v1) { return RF.FarField.intensityAt(G, (h0 + h1) / 2, (v0 + v1) / 2, (h1 - h0) / 2, (v1 - v0) / 2).cd; }
// the cells' target intensity and, from a trace with the shield open below the cut-off, their transmission
// where on the shield the light for a direction box really passes (rim rays miss the paraxial spot by up to a degree or two):
// the window, in nominal shield degrees, that holds the middle 80 % of it
function windowFor(input, B, box) {
  const { F, S, G, L } = B, rays = bulbRays(input, 400000), all = bowlRays(F, rays), hs = [], vs = [], fy = L.focal, zs = shieldMap(L, F.src, F.R)(box[0] < 0 ? -8 : 8);
  S.forEach((s, k) => { const s2 = Object.assign({}, s), list = sectorRays(F, all, s2); s2.tm = s.tm; tracePatch(F, L, patchOf(F, L, s2, G[k]), list, null, (h, v, x, y, z, ex, ey, ez) => {
    if (h < box[0] || h > box[1] || v < box[2] || v > box[3]) return; let xs = L.xm, yy = 0; for (let i = 0; i < 4; i++) { yy = y + (xs - x) * ey / ex; xs = interp(fy, 'y', 'x', yy); }
    hs.push(interp(fy, 'y', 'h', yy)); const zz = z + (xs - x) * ez / ex, z4 = zs.z(4); vs.push(4 * zz / z4); }); });
  if (hs.length < 5) return null; hs.sort((a, b) => a - b); vs.sort((a, b) => a - b); const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))], sg = box[0] < 0 ? -1 : 1;
  let h0 = q(hs, 0.1), h1 = q(hs, 0.9), v0 = q(vs, 0.1), v1 = q(vs, 0.9); if (h1 - h0 < 2) { h0 -= 0.8; h1 += 0.8; } if (v1 - v0 < 1.2) { v0 -= 0.5; v1 += 0.5; }
  v0 = Math.max(2.1, v0); v1 = Math.min(6.5, Math.max(v1, v0 + 1)); if (sg > 0) h0 = Math.max(4.8, h0); else h1 = Math.min(-5.8, h1); return { h0, h1, v0, v1, n: hs.length };
}
function planCells(o) {
  const cols = []; for (let c = 0; c + 1 < COLS.length; c++) {
    const h0 = COLS[c], h1 = COLS[c + 1], hm = (h0 + h1) / 2, cut = cutAt(hm, o), rows = []; let v1 = cut;
    for (const v0 of Math.abs(hm) > 16 ? ROWS.concat([-4.7]) : ROWS) { if (v0 >= cut - 0.02) continue; rows.push({ v0, v1, T: 1 }); v1 = v0; }
    for (const s of o.signs || SIGNS) if (hm > s[0] && hm < s[1] && s[2] > cut + 0.05) { const at = s.length > 5 ? s.slice(5) : null, n = at ? Math.max(1, Math.round((s[3] - s[2]) / 0.45)) : 1; for (let i = 0; i < n; i++) rows.push({ v0: s[2] + (s[3] - s[2]) * i / n, v1: s[2] + (s[3] - s[2]) * (i + 1) / n, want: s[4], sign: true, at, T: 1 }); };
    cols.push({ h0, h1, rows });
  }
  return { cols };
}
function assemble(input, B, cells, o) { return bowlSurfaces(B, input).concat(cells ? buildShield(B.L, input.source.pos, B.F.R, cells, o) : [], housingParts(B.L, B.F, input.source.pos), [lensPart(B.L, input.source.pos)]); }
// the model's own figure of merit, from a traced far field (open shield): checks the fast model against the real tracer
function tracedWorth(ff, flux, o) { const I = new Float64Array(GH.nh * GH.nv); for (let j = 0; j < GH.nv; j++) for (let i = 0; i < GH.nh; i++) I[j * GH.nh + i] = rect(ff.G, GH.h0 + i * GH.dh, GH.h0 + (i + 1) * GH.dh, GH.v0 + j * GH.dv, GH.v0 + (j + 1) * GH.dv) || 0; return worth(I, flux, o, true); }
// the bench's score of a traced beam, without the spec rows and the glare term (the cut-off keeps glare near zero by design)
function benchScore(input, ff) {
  const { G, W } = ff, I = RF.Road.beamOf(G, W, [0, 0], 1, 0.2, 0.2, 1), m = RF.Road.model({ road: RF.Road.resolve(null, input.spec.preset), preset: input.spec.preset, conv: G.conv, I }), ii = m.iihs(), cv = m.curves(), d = [ii.right, ii.left, cv[0].d, cv[1].d, cv[2].d, cv[3].d];
  let reach = 0; REACH.forEach((q, k) => { reach += q[4] * reachF(d[k], q[1], q[2], q[3]); });
  const lx = laneLux(ff).map((q) => q.e), Lg = Math.log10(Math.max(...lx) / Math.max(1e-3, Math.min(...lx))), uni = Math.max(-0.1, Math.min(0.25, 0.1 * (2.5 - Lg)));
  const q = RF.BeamQuality.measure(I), sh = q.empty ? 0.15 : q.foreground.lmShare, b4 = sh <= 0.15 ? Math.min(0.1, 0.15 - sh) : -0.25 * (sh - 0.15) / 0.85, M = RF.FarField.map(G, input.spec.kernel || 0.229); let pk = 0; for (const v of M.cd) if (v > pk) pk = v;
  const otf = 0.7 + 2 / 3 * G.lmWindow / input.source.power; return { score: +(reach * (1 + uni + b4 + Math.max(0, Math.min(0.05, 0.05 * (pk - 3e4) / 3e4))) * otf).toFixed(4), reach: +reach.toFixed(3), d, uni: +uni.toFixed(3), b4: +b4.toFixed(3), pk: Math.round(pk), otf: +otf.toFixed(3) };
}
Object.assign(api, { benchScore, tracedWorth, windowFor, calibrate, assemble, planCells, farField, rect, buildShield, bowlSurfaces, housingParts, lensPart, COLS, ROWS, TMIN });

// ------------------------------------------------------------------ the shield's transmissions, measured with the tracer
function laneLux(ff) { const I = RF.Road.beamOf(ff.G, ff.W, [0, 0], 1, 0.2, 0.2, 1); return LINES.uni.map((u, i) => { let e = 0; for (const p of u) e += p[0] * I(p[1], p[2]); return { v: -Math.atan(0.65 / (10 + 5 * i)) * R2D, e: e / 9 }; }); }
function setT(r, T) { r.eff = Math.max(0, Math.min(1, T)); r.v0 = r.W0; r.v1 = r.W1; r.T = r.eff > 0.97 ? 1 : r.eff; if (r.eff < TMIN) { const s = r.eff / TMIN, m = (r.W0 + r.W1) / 2, hh = (r.W1 - r.W0) / 2 * s; if (hh > 0.02) { r.v0 = m - hh; r.v1 = m + hh; r.T = TMIN; } else r.T = 0; } }
function calibrate(input, B, o, lam, rounds, N) {
  o = Object.assign({}, o, { signs: SIGNS.map((s) => { if (s.length < 6) return s; const w = windowFor(input, B, s.slice(5)); return w ? [w.h0, w.h1, w.v0, w.v1].concat(s.slice(4)) : s; }) });
  const cells = planCells(o), each = (f) => cells.cols.forEach((c) => c.rows.forEach((r) => f(c, r)));
  let ff = farField(input, assemble(input, B, cells, o), N, false); const open = ff, log = [];
  each((c, r) => {
    r.W0 = r.v0; r.W1 = r.v1;
    if (r.sign) { const I = r.at ? rect(ff.G, ...r.at) : rect(ff.G, c.h0, c.h1, r.W0, r.W1); r.max = r.at ? Math.min(1, 700 / Math.max(1, rect(ff.G, c.h0, c.h1, r.W0, r.W1))) : 1; setT(r, Math.min(r.max, I > 0 ? r.want / I : 1)); return; }
    let a = 0, b = 0; const n = 5; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const h = c.h0 + (i + 0.5) / n * (c.h1 - c.h0), v = r.W0 + (j + 0.5) / n * (r.W1 - r.W0), I = Math.max(1, RF.FarField.intensityAt(ff.G, h, v, 0.25, 0.1).cd); a += Math.min(I, capAt(h, v, lam)); b += I; }
    setT(r, a / b);
  });
  for (let k = 0; k < rounds; k++) {
    ff = farField(input, assemble(input, B, cells, o), N, false); const lx = laneLux(ff); log.push(lx.map((q) => +q.e.toFixed(3)));
    each((c, r) => {
      if (r.sign) { const q = r.at ? RF.FarField.intensityAt(ff.G, (r.at[0] + r.at[1]) / 2, (r.at[2] + r.at[3]) / 2, (r.at[1] - r.at[0]) / 2, (r.at[3] - r.at[2]) / 2) : RF.FarField.intensityAt(ff.G, (c.h0 + c.h1) / 2, (r.W0 + r.W1) / 2, (c.h1 - c.h0) / 2, (r.W1 - r.W0) / 2); if (q.cd > 0 && q.sd < 0.15 * q.cd) setT(r, Math.min(r.max, r.eff * Math.max(0.5, Math.min(2, r.want / q.cd)))); return; }
      if (r.W1 > -0.55) return; const vm = (r.W0 + r.W1) / 2, hm = (c.h0 + c.h1) / 2, hl = Math.atan(2.5 / (0.65 / Math.tan(-vm * D2R))) * R2D;
      if (Math.abs(hm) > hl + 0.6 || (vm > -1.6 && vm < -0.95 && hm > 1.4 && hm < 4.7)) return;
      const e = interp(lx, 'v', 'e', Math.max(lx[0].v, Math.min(vm, lx[lx.length - 1].v))), q = lam / e; if (r.eff0 === undefined) r.eff0 = r.eff; const max = hm > -4.1 && hm < -2.9 ? r.eff0 : 1.3 * r.eff0; setT(r, Math.min(max, r.eff * Math.pow(q, 1.05)));
    });
  }
  return { cells, ff, open, log, signs: o.signs };
}
RF.Solvers.register({
  id: 'proj-mask', name: 'Projector, graded shield (LB2V)', version: '1.0', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'ior', label: 'Lens index', type: 'number', min: 1.45, max: 2, step: 0.01, default: 1.8 },
    { key: 'sideMax', label: 'Side light limit (cd at 5°)', type: 'number', min: 14000, step: 1000, default: 40000 },
  ],
  solve(input, settings, tools) {
    if (!input.spec) throw new Error('proj-mask needs Spec mode (input.spec)');
    SIDE.max = settings.sideMax > 0 ? settings.sideMax : 40000;
    const D = root.__PROJ_OPT || {}, notes = [], o = { cut: D.cut || CUT };
    const { B, second } = search(input, settings.ior || 1.8, o, Object.assign({ geo: 5, first: 4, kicks: 10, last: 4 }, D.budget), notes);
    const finish = (b) => {
      const C = calibrate(input, b, b.o, b.best.lam, 2, 1000000), surfaces = assemble(input, b, C.cells, b.o), t = tools.trace(surfaces, { rays: 2000000, spec: true, bounces: 6 });
      const sup = (r) => / \(bench\)$/.test(r.name), fails = t.spec.rows.filter((r) => r.verdict === 'fail'), uns = t.spec.rows.filter((r) => r.verdict === 'unsure').length;
      const real = benchScore(input, farField(input, surfaces, 1500000, false)), nb = fails.filter((r) => !sup(r)).length, value = real.score * Math.max(0, 1 - 0.2 * nb) * (1 - 0.1 * (fails.length - nb)) * (1 - 0.02 * uns);
      notes.push('traced: ' + value.toFixed(3) + ' ' + JSON.stringify(real) + ' | surfaces ' + surfaces.length + ' | fails: ' + (fails.map((r) => r.name + ' ' + (+r.value).toFixed(2) + ' vs ' + r.bound).join(', ') || 'none') + ', unsure ' + uns);
      return { surfaces, value };
    };
    let R = finish(B); if (second) { const R2 = finish(second); if (R2.value > R.value) R = R2; }
    return { surfaces: R.surfaces, needs: { bounces: 4 }, notes };
  },
});

if (root.__PROJ_DEV) root.__PROJ_DEV.api = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
