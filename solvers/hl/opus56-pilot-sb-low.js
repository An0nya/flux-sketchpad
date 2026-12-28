/* Flux headlamp bench: opus56-pilot-sb-low's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-pilot-sb-low--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* sb7-flute-mosaic: a 7" round sealed-beam LOW beam (transverse tungsten filament), FMVSS 108 LB2M, judged as built.
 * One fixed true paraboloid (rim r 85, f 25) + ONE closed glass cover lens: flat front face, back face = a mosaic of
 * prism/flute cells (each an exact quadratic patch), glass risers between cells, blackened edge. No other absorber.
 * The prescription (2 tilts + 3 curvatures per cell) is searched against a fast ray model of this lamp, with an objective
 * that copies the bench's terms (LB2M rows, 5 lux reach, glare dose, uniformity, use of light). Deterministic. */
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  // ------------------------------------------------------------------ the read-out: far-field map + objective
  const H0 = -45, NH = 360, DH = 0.25, V0 = -14, NV = 390, DV = 0.1;          // map bins (deg), conv A
  const h0s = 88, h1s = 272, v0s = 84, v1s = 200;                               // the smoothed part: +-23 deg, -5.6..+6
  const idx = (h, v) => {
    const i = Math.floor((h - H0) / DH), j = Math.floor((v - V0) / DV);
    return Math.max(v0s, Math.min(v1s - 1, j)) * NH + Math.max(h0s, Math.min(h1s - 1, i));
  };
  const hvOf = (d) => { const L = Math.hypot(d[0], d[1], d[2]); return [Math.atan2(-d[1], d[0]) * R2D, Math.asin(d[2] / L) * R2D]; };

  // ---- glare geometry, ported from tools/road-tests.js (coarser time step) ----
  function glareCases() {
    const EYE = [-2, 0.37, 1.2], LANE = 3.6, LAMPS = [-0.62, 0.62], LZ = 0.68, G0 = 500, RV = 500, LOOK = 40, WB = 2.7, OVER = 0.9, dt = 0.3;
    const CW = { 0: 1, 500: 1, 250: 0.9, 150: 0.75, 50: 0.4 }, DW = { 0: 1, 5: 0.7, 10: 0.4 }, cases = [];
    const makeRoad = (R, dip) => {
      const S = 700, st = 0.5, n = 2 * S / st + 1, P = new Float64Array(n * 3), H = new Float64Array(n), g = new Float64Array(n), half = Math.abs(R) * Math.PI / 4, gm = dip * D2R / 2;
      for (let i = 0; i < n; i++) {
        const u = -S + i * st; H[i] = R ? Math.max(-half, Math.min(half, u)) / R : 0; g[i] = Math.max(-gm, Math.min(gm, u / RV));
        if (i) { const h = (H[i] + H[i - 1]) / 2, p = (g[i] + g[i - 1]) / 2; P[3 * i] = P[3 * i - 3] + st * Math.cos(p) * Math.cos(h); P[3 * i + 1] = P[3 * i - 2] + st * Math.cos(p) * Math.sin(h); P[3 * i + 2] = P[3 * i - 1] + st * Math.sin(p); }
      }
      return (u) => {
        const f = Math.max(0, Math.min(n - 1.001, (u + S) / st)), i = Math.floor(f), k = f - i, m = (A, w, o) => A[w * i + o] * (1 - k) + A[w * (i + 1) + o] * k, h = m(H, 1, 0), p = m(g, 1, 0);
        return { p: [m(P, 3, 0), m(P, 3, 1), m(P, 3, 2)], T: [Math.cos(p) * Math.cos(h), Math.cos(p) * Math.sin(h), Math.sin(p)], L: [-Math.sin(h), Math.cos(h), 0], U: [-Math.sin(p) * Math.cos(h), -Math.sin(p) * Math.sin(h), Math.cos(p)] };
      };
    };
    const at = (q, f, l, u) => [0, 1, 2].map((k) => q.p[k] + f * q.T[k] + l * q.L[k] + u * q.U[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const veil = (E, c) => { const th = Math.max(1, Math.acos(Math.max(-1, Math.min(1, c))) * R2D); return 10 * E / (th * th); };
    for (const R of [0, 500, -500, 250, -250, 150, -150, 50, -50]) for (const dip of [0, 5, 10]) for (const meet of [-30, 0, 30]) {
      if (R === 0 && dip === 0 && meet) continue;
      const road = makeRoad(R, dip), V = Math.min(50 / 3.6, R ? Math.sqrt(0.3 * 9.81 * Math.abs(R)) : Infinity), T = G0 / (2 * V), steps = [];
      for (let t = Math.max(0, T - 300 / (2 * V)); t <= T; t += dt) {
        const gap = G0 - 2 * V * t, me = road(meet - gap / 2), it = road(meet + gap / 2), eye = at(me, ...EYE), lk = at(road(meet - gap / 2 + LOOK), 0, EYE[1], EYE[2]).map((x, k) => x - eye[k]), ln = Math.hypot(...lk), gaze = lk.map((x) => x / ln), src = [];
        for (const b of LAMPS) {
          const lamp = at(it, 0, LANE + b, LZ), v = eye.map((x, k) => x - lamp[k]), fwd = -dot(v, it.T); if (!(fwd > 0)) continue;
          const r = Math.hypot(...v), dir = v.map((x) => -x / r), c = dot(dir, me.T); if (c <= 0) continue;
          let hid = false; for (let k = 1; k < 12 && !hid; k++) { const w = k / 12; if (road(meet - gap / 2 + gap * w).p[2] > eye[2] * (1 - w) + lamp[2] * w) hid = true; }
          if (hid) continue; const hv = hvOf([fwd, -dot(v, it.L), dot(v, it.U)]); src.push([idx(hv[0], hv[1]), veil(c / (r * r), dot(gaze, dir))]);
        }
        steps.push(src);
      }
      cases.push({ key: R + '/' + dip, w: CW[Math.abs(R)] * DW[dip], free: 1, dt, steps });
    }
    // crests, speed bump, waiting
    const crest = (A) => { const g = A / 2 * D2R, x1 = RV * g; return (x) => { const a = Math.abs(x); return a < x1 ? -a * a / (2 * RV) : -x1 * x1 / (2 * RV) - g * (a - x1); }; };
    const crown = (x) => -Math.min(Math.abs(x), 20) * 0.02, bump = (x) => (Math.abs(x) < 1.85 ? 0.08 * Math.cos(Math.PI * x / 3.7) ** 2 : 0);
    const car = (z, x, dir) => { const f = x - dir * OVER, r = f - dir * WB, zf = z(f), p = Math.atan2(zf - z(r), WB); return { x, z: zf + OVER * Math.sin(p), p, dir }; };
    const seen = (z, me, it) => {
      const c = Math.cos(me.p), s = Math.sin(me.p), ex = me.x + me.dir * (EYE[0] * c - EYE[2] * s), ez = me.z + EYE[0] * s + EYE[2] * c, src = [];
      for (const b of LAMPS) {
        const lx = it.x - it.dir * LZ * Math.sin(it.p), lz = it.z + LZ * Math.cos(it.p), dx = (ex - lx) * it.dir, dz = ez - lz, lat = LANE + b - EYE[1];
        const fwd = dx * Math.cos(it.p) + dz * Math.sin(it.p), up = -dx * Math.sin(it.p) + dz * Math.cos(it.p); if (!(fwd > 0)) continue;
        let hid = false; for (let k = 1; k < 40 && !hid; k++) { const w = k / 40; if (z(lx + (ex - lx) * w) > lz + (ez - lz) * w) hid = true; } if (hid) continue;
        const hv = hvOf([fwd, -lat, up]), r = Math.hypot(dx, lat, dz), fx = (lx - ex) * me.dir, d0 = (fx * c + (lz - ez) * s) / r; if (d0 > 0) src.push([idx(hv[0], hv[1]), veil(d0 / (r * r), d0)]);
      }
      return src;
    };
    const drive = (key, z, free) => { const V = 40 / 3.6, G = 200; for (let m = -30; m <= 30; m += 10) { const steps = []; for (let t = 0; t <= G / 2 / V; t += dt / 2) { const g = G / 2 - V * t; steps.push(seen(z, car(z, m - g, 1), car(z, m + g, -1))); } cases.push({ key, w: 1, free, dt: dt / 2, steps }); } };
    drive('crest1', crest(1), 18.89); drive('crest2', crest(2), 12.625); drive('bump', bump, 5.195);
    for (const [key, z, free] of [['waitflat', () => 0, 3.8], ['waitcrown', crown, 14.965]]) cases.push({ key, w: 1 / 6, free, wait: 60, steps: [seen(z, car(z, -11, 1), car(z, 11, -1))] });
    // flatten
    const I = [], W = [], S = [0], C = [], keys = []; for (const c of cases) { let k = keys.indexOf(c.key); if (k < 0) k = keys.push(c.key) - 1; const s0 = S.length - 1; for (const st of c.steps) { for (const [i, w] of st) { I.push(i); W.push(w); } S.push(I.length); } C.push({ k, w: c.w, free: c.free, dt: c.dt, wait: c.wait, s0, s1: S.length - 1 }); }
    return { I: Int32Array.from(I), W: Float64Array.from(W), S: Int32Array.from(S), C, keys };
  }
  function glarePenalty(G, M) {
    const best = new Float64Array(G.keys.length);
    for (const c of G.C) {
      let dose = 0;
      if (c.wait) { let v = 0; for (let q = G.S[c.s0]; q < G.S[c.s1]; q++) v += G.W[q] * M[G.I[q]]; const l = Math.log2(1 + v / 5); dose = l * c.wait + l * 2.8; }
      else {
        let l = 0; const ad = 1 - Math.exp(-c.dt / 0.4), au = 1 - Math.exp(-c.dt / 3);
        for (let s = c.s0; s < c.s1; s++) { let v = 0; for (let q = G.S[s]; q < G.S[s + 1]; q++) v += G.W[q] * M[G.I[q]]; const t = Math.log2(1 + v / 5); l += (t - l) * (t > l ? ad : au); dose += l * c.dt; }
        dose += l * 2.8;                                                       // 8 s of recovery at tau 3 s
      }
      const x = c.w * Math.max(0, dose - c.free); if (x > best[c.k]) best[c.k] = x;
    }
    const b = Array.from(best).sort((p, q) => q - p); return 0.04 * (b[0] + b[1] + b[2]) / 3 + 0.0015 * (b[3] + b[4] + b[5] + b[6]);
  }

  // ---- reach + uniformity (tools/road-tests.js, js/road.js) ----
  /* My own limits, not the regulation's: LB2M sets no maximum between 1.5 L and 1 R above 0.5 D, and a search pours light into that hole
   * (28,900 cd at H 0.5R, 8,000 cd at 0.25U V). Oncoming drivers far down a straight road and the mirrors of a car ahead sit there. */
  const OWN = [['own 0.25U 1.5L-1R', -1.5, 1, 0.25, 3500], ['own H 1.5L-1R', -1.5, 1, 0, 14000], ['own 0.5U 1.5L-1R', -1.5, 1, 0.5, 1800]].map(([name, a, b, v, max]) => ({ kind: 'zone', name, max, dv: 0, poly: [[a, v], [b, v]] }));
  const REACH = [['straightR', 100, 0.14], ['straightL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
    ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]];
  const KN = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
  function reachF(d, full, tight) { const x = d / full; if (x >= 1) return 1.5 + (tight ? 0.3 : 0.15) * Math.log2(x); for (let i = 1; i < 4; i++) if (x <= KN[i][0]) { const [a, ya] = KN[i - 1], [b, yb] = KN[i]; return ya + (yb - ya) * (x - a) / (b - a); } }
  function roadPoints(mh, sp) {
    const lampAt = [[0, sp / 2, mh], [0, -sp / 2, mh]], st = 2.5;
    const pt = (p, n) => lampAt.map((L) => { const d = [p[0], p[1] - L[1], p[2] - L[2]], r = Math.hypot(...d), c = n ? (d[0] * n[0] + d[1] * n[1]) / r : -d[2] / r, hv = hvOf(d); return [idx(hv[0], hv[1]), c / (r * r)]; });
    const roads = REACH.map(([k, full, w]) => {
      const lines = [];
      if (k === 'straightR' || k === 'straightL') { const y = k === 'straightR' ? -1.65 : 4.95, a = []; for (let x = k === 'straightR' ? 10 : 15; x <= 140; x += st) a.push(pt([x, y, 0.25], [1, 0])); lines.push(a); }
      else { const R = parseInt(k, 10), sg = k.slice(-1) === 'L' ? 1 : -1; for (const sd of [-1, 1]) { const a = []; for (let s = 10; s <= Math.min(130, R * Math.PI / 2 - st); s += st) { const g = s / R, t = [Math.cos(g), sg * Math.sin(g)]; a.push(pt([R * Math.sin(g) - sd * 1.65 * t[1], sg * R * (1 - Math.cos(g)) + sd * 1.65 * t[0], 0.25], t)); } lines.push(a); } }
      return { k, full, w, s0: k === 'straightL' ? 15 : 10, tight: !k.startsWith('s') && parseInt(k, 10) <= 150, lines };
    });
    const uni = []; for (let x = 10; x <= 100; x += 5) { const a = []; for (let i = 0; i < 5; i++) a.push(...pt([x, -1.6 + 0.8 * i, 0], null).map(([q, w]) => [q, w / 5])); uni.push(a); }
    return { roads, uni, st };
  }
  function reachTerm(P, M, soft, out) {
    let mult = 0;
    for (const r of P.roads) {
      let d = Infinity;
      for (const ln of r.lines) {
        let cum = 1, len = r.s0 - P.st / 2;
        for (const a of ln) { const E = a[0][1] * M[a[0][0]] + a[1][1] * M[a[1][0]], q = 1 / (1 + Math.exp(-Math.log(Math.max(E, 1e-3) / 5.2) / soft)); cum *= q; if (cum < 1e-3) break; len += P.st * cum; }
        if (len < d) d = len;
      }
      mult += r.w * reachF(d, r.full, r.tight); if (out) out[r.k] = +d.toFixed(1);
    }
    return mult;
  }

  // ---- the spec rows as map reads (box +-0.229 deg; the 1/4 deg reading tolerance used only as a fixed 0.15 deg allowance) ----
  function specRows(items) {
    const rows = []; const AL = 0.15;
    for (const it of items) {
      if (it.kind !== 'point' && it.kind !== 'zone') continue;
      let pts; if (it.kind === 'point') pts = [[it.h, it.v]]; else {
        const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]), a = Math.min(...hs), b = Math.max(...hs), c = (Math.min(...vs) + Math.max(...vs)) / 2; pts = [];
        const n = Math.max(2, Math.ceil((b - a) / 0.25)); if (Math.max(...vs) - Math.min(...vs) > 1) continue;     // the 10U zone: only stray light, checked by tracing
        for (let i = 0; i <= n; i++) pts.push([a + (b - a) * i / n, c]);
      }
      const both = it.min > 0 && it.max > 0, v = pts[0][1];
      const dv = it.dv !== undefined ? it.dv : both ? 0 : it.max > 0 ? (v < -2 ? -AL : AL) : -AL;
      rows.push({ name: it.name, min: it.min, max: it.max, w: /bench/.test(it.name) ? 0.5 : 1, at: Int32Array.from(pts.map((p) => idx(p[0], p[1] + dv))) });
    }
    return rows;
  }

  // ------------------------------------------------------------------ the design
  function design(input, S, log) {
    const RF = globalThis.RF, src = input.source, F = [src.pos[0], src.pos[1] - 1.5, src.pos[2] - 2.5];   // the 7" layout: filament 2.5 up, 1.5 left of the focus
    const f = 25, a = 85, vx = F[0] - f, xRim = vx + a * a / (4 * f), n = S.ior, T2 = 0.96 * 0.96, refl = input.limits.reflectivity;
    let seed = (input.seed * 7919 + 12345 + S.seed) >>> 0; const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    // lens outline: a 64-gon around the reflector rim; cells: a brick of cw x ch mm
    const NG = 64, rA = a + 3, rC = rA / Math.cos(Math.PI / NG), gon = Array.from({ length: NG }, (_, i) => { const t = 2 * Math.PI * i / NG; return [rC * Math.cos(t), rC * Math.sin(t)]; });
    const nz = 2 * Math.ceil(rC / S.ch), ny = 2 * Math.ceil(rC / S.cw), cells = [], at = new Map();
    const clip = (poly, ax, sgn, c) => { const o = []; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], dp = sgn * (p[ax] - c), dq = sgn * (q[ax] - c); if (dp <= 0) o.push(p); if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) { const t = dp / (dp - dq); const m = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; m[ax] = c; o.push(m); } } return o; };
    for (let j = 0; j < nz; j++) for (let i = 0; i < ny; i++) {
      const y0 = (i - ny / 2) * S.cw, y1 = y0 + S.cw, z0 = (j - nz / 2) * S.ch, z1 = z0 + S.ch;
      let p = clip(clip(clip(clip(gon, 0, -1, y0), 0, 1, y1), 1, -1, z0), 1, 1, z1); if (p.length < 3) continue;
      let A = 0; for (let k = 0; k < p.length; k++) { const q = p[(k + 1) % p.length]; A += p[k][0] * q[1] - q[0] * p[k][1]; } if (Math.abs(A) / 2 < 0.05) continue;
      at.set(i + ',' + j, cells.length); cells.push({ i, j, y: (y0 + y1) / 2, z: (z0 + z1) / 2, y0, y1, z0, z1, poly: p });
    }
    // rays: filament -> paraboloid (exact) -> the back of the lens; or filament -> lens directly
    const xb = xRim + 6, Sm = RF.Source.makeSampler(src), o = [0, 0, 0], d = [0, 0, 0];
    let tot = 0;
    const drawRays = (nRays) => { const bins = cells.map(() => []), lm = src.power / nRays; tot = 0;
    for (let k = 1; k <= nRays; k++) {
      const u = [rnd(), rnd(), rnd(), rnd(), rnd()];       // plain random: a 5-D lattice (R5) biased single cells by 30 %
      RF.Source.sampleRay(Sm, u[0], u[1], u[2], u[3], u[4], o, d);
      const px = o[0] - vx, py = o[1] - F[1], pz = o[2] - F[2];                 // y^2 + z^2 = 4 f x
      const A = d[1] * d[1] + d[2] * d[2], B = 2 * (py * d[1] + pz * d[2]) - 4 * f * d[0], C = py * py + pz * pz - 4 * f * px, t = (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A);
      let X = [px + t * d[0], py + t * d[1], pz + t * d[2]], w = lm * T2, D = d;
      if (X[0] <= a * a / (4 * f)) { const nx = 2 * f, L = Math.hypot(nx, X[1], X[2]), N = [nx / L, -X[1] / L, -X[2] / L], q = 2 * (d[0] * N[0] + d[1] * N[1] + d[2] * N[2]); D = [d[0] - q * N[0], d[1] - q * N[1], d[2] - q * N[2]]; w *= refl; }
      else X = [px, py, pz];
      if (S.cap > 0) { const q = (src.pos[0] + S.capX - vx - X[0]) / D[0], cy = X[1] + q * D[1] - (src.pos[1] - F[1]), cz = X[2] + q * D[2] - (src.pos[2] - F[2]); if (q > 0 && cy * cy + cz * cz < S.cap * S.cap) continue; }
      if (!(D[0] > 0.05)) continue; const s = (xb - vx - X[0]) / D[0], y = X[1] + s * D[1], z = X[2] + s * D[2];
      const c = at.get(Math.floor(y / S.cw + ny / 2) + ',' + Math.floor(z / S.ch + nz / 2)); if (c === undefined || Math.hypot(y, z) > rA) continue;
      bins[c].push(y, z, D[0], D[1], D[2], w);
    }
    cells.forEach((c, q) => {
      c.lm = 0; c.r = Float64Array.from(bins[q]); c.n = c.r.length / 6; c.hb = new Int32Array(c.n); c.hb2 = new Int32Array(c.n); for (let k = 0; k < c.n; k++) { tot += c.r[6 * k + 5]; c.lm += c.r[6 * k + 5]; }
    }); };
    drawRays(S.rays);
    cells.forEach((c) => {
      // neutral prescription: the linear slope field that sends this cell's mean ray straight ahead everywhere on the cell
      let m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], by = [0, 0, 0], bz = [0, 0, 0];
      for (let k = 0; k < c.n; k++) { if (c.r[6 * k + 2] < 0.9) continue; const e = [1, (c.r[6 * k] - c.y) / S.cw, (c.r[6 * k + 1] - c.z) / S.ch], sy = c.r[6 * k + 3] / (n - 1), sz = c.r[6 * k + 4] / (n - 1); for (let p = 0; p < 3; p++) { by[p] += e[p] * sy; bz[p] += e[p] * sz; for (let s = 0; s < 3; s++) m[p][s] += e[p] * e[s]; } }
      for (let p = 0; p < 3; p++) m[p][p] += 1e-3 * c.n + 1e-6;
      const solve = (b) => { const M = m.map((r, i) => r.concat(b[i])); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (j !== i) { const g = M[j][i] / M[i][i]; for (let k = i; k < 4; k++) M[j][k] -= g * M[i][k]; } return M.map((r, i) => r[3] / r[i]); };
      const Y = solve(by), Z = solve(bz); c.base = [Y[0], Z[0], Y[1] / S.cw, Z[2] / S.ch, (Y[2] / S.ch + Z[1] / S.cw) / 2];
    });
    const omega = new Float64Array(NV); for (let j = 0; j < NV; j++) omega[j] = 1 / (DH * D2R * (Math.sin((V0 + (j + 1) * DV) * D2R) - Math.sin((V0 + j * DV) * D2R)));
    // prescription p = [aim right, aim up, spread H (full, deg), spread V, twist (deg of V across the width)], all relative to the neutral one -> slopes (ty, tz, cy, cz, cyz)
    const K = D2R / (n - 1), toSurf = (c, p) => [c.base[0] + p[0] * K, c.base[1] - p[1] * K, c.base[2] + p[2] * K / S.cw, c.base[3] + p[3] * K / S.ch, c.base[4] + p[4] * K / S.cw];
    const fromSurf = (c, s) => [(s[0] - c.base[0]) / K, -(s[1] - c.base[1]) / K, (s[2] - c.base[2]) * S.cw / K, (s[3] - c.base[3]) * S.ch / K, (s[4] - c.base[4]) * S.cw / K];
    // one cell's rays through slopes s: exact Snell at the back patch, then the flat front. Fills hb with map bins (-1 = off the map)
    function throughCell(c, s, hb) {
      const r = c.r;
      for (let k = 0, q = 0; k < c.n; k++, q += 6) {
        const y = r[q] - c.y, z = r[q + 1] - c.z, gy = s[0] + s[2] * y + s[4] * z, gz = s[1] + s[4] * y + s[3] * z, L = 1 / Math.sqrt(1 + gy * gy + gz * gz);
        const ci = (r[q + 2] - gy * r[q + 3] - gz * r[q + 4]) * L; if (ci <= 0) { hb[k] = -1; continue; }     // unit normal into the glass: (1, -gy, -gz) L
        const g = Math.sqrt(n * n - 1 + ci * ci) - ci, ey = r[q + 3] - g * gy * L, ez = r[q + 4] - g * gz * L, e2 = 1 - ey * ey - ez * ez; if (e2 <= 0) { hb[k] = -1; continue; }
        const i = Math.floor((Math.atan2(-ey, Math.sqrt(e2)) * R2D - H0) / DH), j = Math.floor((Math.asin(ez) * R2D - V0) / DV);
        hb[k] = i < 0 || j < 0 || i >= NH || j >= NV ? -1 : j * NH + i;
      }
    }
    // stray light 10-25 up, +-30: 3 x 3 deg patches (the 10U-90U limit), kept up to date with the map
    const NS = 20 * 5, sky = new Float64Array(NS), skyAt = new Int16Array(NH * NV).fill(-1);
    for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) { const h = H0 + (i + 0.5) * DH, v = V0 + (j + 0.5) * DV; if (v > 10 && v < 25 && Math.abs(h) < 30) skyAt[j * NH + i] = Math.floor((v - 10) / 3) * 20 + Math.floor((h + 30) / 3); }
    const skyOm = Array.from({ length: 5 }, (_, q) => 1 / (3 * D2R * (Math.sin((13 + 3 * q) * D2R) - Math.sin((10 + 3 * q) * D2R))));
    const band = new Float64Array(3), bandOf = (q) => { const v = V0 + (Math.floor(q / NH) + 0.5) * DV; return v < -4 ? 0 : v < 2 ? 1 : 2; }, bandAt = Uint8Array.from({ length: NH * NV }, (_, q) => bandOf(q));
    const lmMap = new Float64Array(NH * NV), M = new Float64Array(NH * NV), tmp = new Float64Array(NH * NV);
    const add = (c, hb, sg) => { for (let k = 0; k < c.n; k++) if (hb[k] >= 0) { const w = sg * c.r[6 * k + 5]; lmMap[hb[k]] += w; band[bandAt[hb[k]]] += w; const q = skyAt[hb[k]]; if (q >= 0) sky[q] += w; } };
    const smooth = () => {                                                    // about the judge's +-0.229 deg box -> cd
      for (let j = v0s - 2; j < v1s + 2; j++) { const q = j * NH, w = omega[j] / 4; for (let i = h0s; i < h1s; i++) tmp[q + i] = (lmMap[q + i - 1] + 2 * lmMap[q + i] + lmMap[q + i + 1]) * w; }
      for (let j = v0s; j < v1s; j++) { const q = j * NH; for (let i = h0s; i < h1s; i++) M[q + i] = (0.8 * (tmp[q + i - 2 * NH] + tmp[q + i + 2 * NH]) + tmp[q + i - NH] + tmp[q + i] + tmp[q + i + NH]) / 4.6; }
    };
    const G = glareCases(), RP = roadPoints(0.65, 1.4), rows = specRows(input.spec.items.map((it) => (S.leftDv !== null && it.max === 3000 ? Object.assign({ dv: S.leftDv }, it) : it)).concat(S.supp));
    function value(out) {
      smooth();
      const lb = band[0], lu = lb + band[1], lt = lu + band[2];
      const share = lb / Math.max(lt, 1e-9), b4 = share <= 0.05 ? 0.1 : share <= 0.15 ? 0.15 - share : -0.25 * (share - 0.15) / 0.85;
      let mx = 0, mn = Infinity; for (const a of RP.uni) { let E = 0; for (const [q, w] of a) E += w * M[q]; if (E > mx) mx = E; if (E < mn) mn = E; }
      const uni = Math.max(-0.1, Math.min(0.25, 0.1 * (2.5 - Math.log10(mx / Math.max(mn, 1e-3)))));
      let pen = 0; const bad = [];
      for (const r of rows) {
        let lo = Infinity, hi = 0; for (const q of r.at) { if (M[q] < lo) lo = M[q]; if (M[q] > hi) hi = M[q]; }
        if (r.min) { const x = 1 + (r.min <= 500 ? S.marginLow : S.margin) - lo / r.min; if (x > 0) { pen += r.w * (S.wRow * x); if (out) bad.push(r.name + ' ' + Math.round(lo) + '<' + r.min); } }
        if (r.max) { const x = hi / r.max - 1 + (r.max <= 3000 ? S.marginLow : S.margin); if (x > 0) { pen += r.w * (S.wRow * Math.min(x, 2 + 0.1 * x)); if (out) bad.push(r.name + ' ' + Math.round(hi) + '>' + r.max); } }
      }
      let up = 0; for (let q = 0; q < NS; q++) { const cd = sky[q] * skyOm[(q / 20) | 0]; if (cd > up) up = cd; } { const x = up / S.upMax - 1; if (x > 0) pen += S.wRow * Math.min(x, 1 + 0.1 * x); }
      let sk = 0; for (let q = 160 * NH; q < v1s * NH; q += NH) for (let i = h0s; i < h1s; i++) if (M[q + i] > sk) sk = M[q + i]; if (sk > 480) pen += 0.1 * Math.log2(sk / 480);     // bright patches 2-6 up
      const dists = out ? {} : null, re = reachTerm(RP, M, S.soft, dists), gl = glarePenalty(G, M), otf = 0.7 + (2 / 3) * lu / src.power;
      if (out) Object.assign(out, { re, uni, b4, share, gl, otf, pen, bad, dists, lu, up, sk });
      return Math.log(re) + Math.log(1 + uni + b4) + Math.log(otf) - S.wGlare * gl - pen;
    }
    // ---- start: where each cell aims, by the size of its filament image (small, flat images = the rim) ----
    for (const c of cells) {
      const rho = Math.hypot(c.y, c.z), t = Math.min(1, rho / a);
      if (S.start) c.s = S.start[c.i + ',' + c.j].slice(); else c.s = toSurf(c, t < 0.45 ? [0, -3, 16, 0, 0] : t < 0.7 ? [0, -2, 12, 0, 0] : (c.i + c.j) % 2 ? [2.5, -1.4, 3, 0, 0] : [0, -1.3, 14, 0, 0]);
      c.p = fromSurf(c, c.s);
    }
    const refill = () => { lmMap.fill(0); sky.fill(0); band.fill(0); for (const c of cells) { throughCell(c, c.s, c.hb); add(c, c.hb, 1); } };
    refill();
    const lim = (p) => { p[0] = Math.max(-16, Math.min(16, p[0])); p[1] = Math.max(-6, Math.min(5, p[1])); p[2] = Math.max(-S.maxSpread, Math.min(S.maxSpread, p[2])); p[3] = Math.max(-4, Math.min(4, p[3])); p[4] = Math.max(-3, Math.min(3, p[4])); return p; };
    let cur = value(), acc = 0; const order = cells.map((_, i) => i).filter((i) => cells[i].n > 40);
    for (let it = 0; it < S.iters; it++) {
      if (it && it % Math.ceil(S.iters / S.phases) === 0) { drawRays(it > S.iters * 0.7 ? S.rays * S.fine : S.rays); refill(); cur = value(); }          // fresh rays, so the search cannot fit one draw's noise
      const u = it / S.iters, sc = S.sc0 * Math.pow(0.12, u), T = S.temp * Math.pow(1 - u, 2), c = cells[order[Math.floor(rnd() * order.length)]], p = c.p.slice(), m = rnd(), g = () => (rnd() + rnd() + rnd() - 1.5) * 1.6 * sc;
      if (m < S.jump * 0.18 * (1 - u)) { const o2 = cells[order[Math.floor(rnd() * order.length)]].p; for (let k = 0; k < 5; k++) p[k] = o2[k]; }       // copy another cell's job
      else if (m < S.jump * (0.3 * (1 - u) + 0.02)) { p[0] = (rnd() - 0.5) * 20; p[1] = -4 * rnd(); p[2] = (rnd() < 0.5 ? -1 : 1) * rnd() * S.maxSpread; if (rnd() < (c.lm < 1 ? 0.6 : 0.05)) p[1] = 5 * rnd(); }
      else { if (rnd() < 0.5) p[0] += 3 * g(); if (rnd() < 0.6) p[1] += 0.8 * g(); if (rnd() < 0.4) p[2] += 6 * g(); if (rnd() < 0.25) p[3] += 1 * g(); if (rnd() < 0.25) p[4] += 1 * g(); }
      lim(p); const s = toSurf(c, p); throughCell(c, s, c.hb2); add(c, c.hb, -1); add(c, c.hb2, 1); const v = value();
      if (v >= cur || rnd() < Math.exp((v - cur) / T)) { cur = v; c.p = p; c.s = s; const h = c.hb; c.hb = c.hb2; c.hb2 = h; acc++; } else { add(c, c.hb2, -1); add(c, c.hb, 1); }
      if (log && (it + 1) % Math.ceil(S.iters / 6) === 0) { const q = {}; value(q); log(it + 1, 'F', cur.toFixed(4), 'acc', acc, JSON.stringify(q)); }
    }
    drawRays(S.rays * S.fine); refill(); const rep = {}; cur = value(rep);

    // ------------------------------------------------------------ geometry: one closed glass body
    const sag = (c, y, z) => { const p = y - c.y, q = z - c.z, s = c.s; return s[0] * p + s[1] * q + 0.5 * (s[2] * p * p + 2 * s[4] * p * q + s[3] * q * q); };
    // pistons: shift the cells along x so neighbours meet with the smallest steps
    const edges = []; for (const c of cells) for (const [di, dj] of [[1, 0], [0, 1]]) { const k = at.get((c.i + di) + ',' + (c.j + dj)); if (k === undefined) continue; const b = cells[k];
      const span = di ? overlap(c, b, 0, c.y1) : overlap(c, b, 1, c.z1); if (!span) continue; edges.push({ a: c, b, ax: di ? 0 : 1, at: di ? c.y1 : c.z1, t0: span[0], t1: span[1] }); }
    function overlap(p, q, ax, v) { const g = (c) => { const t = c.poly.filter((w) => Math.abs(w[ax] - v) < 1e-9).map((w) => w[1 - ax]); return t.length < 2 ? null : [Math.min(...t), Math.max(...t)]; }, A = g(p), B = g(q); if (!A || !B) return null; const lo = Math.max(A[0], B[0]), hi = Math.min(A[1], B[1]); return hi - lo > 1e-6 ? [lo, hi] : null; }
    const onEdge = (e, c, t) => (e.ax === 0 ? sag(c, e.at, t) : sag(c, t, e.at));
    for (const c of cells) { c.x = 0; c.nb = []; } for (const e of edges) { let m = 0; for (let k = 0; k <= 4; k++) { const t = e.t0 + (e.t1 - e.t0) * k / 4; m += (onEdge(e, e.a, t) - onEdge(e, e.b, t)) / 5; } e.a.nb.push([e.b, -m]); e.b.nb.push([e.a, m]); }
    for (let r = 0; r < 60; r++) for (const c of cells) { if (!c.nb.length) continue; let m = 0; for (const [b, g] of c.nb) m += b.x + g; m /= c.nb.length; const lo = [], g0 = c.poly.map((q) => sag(c, q[0], q[1])); lo.push(-S.step - Math.min(...g0), S.step - Math.max(...g0)); c.x = Math.max(Math.min(lo[0], lo[1]), Math.min(Math.max(lo[0], lo[1]), m)); }
    let lo = Infinity, hi = -Infinity; for (const c of cells) for (let p = 0; p <= 6; p++) for (let q = 0; q <= 6; q++) { const x = c.x + sag(c, c.y0 + (c.y1 - c.y0) * p / 6, c.z0 + (c.z1 - c.z0) * q / 6); lo = Math.min(lo, x); hi = Math.max(hi, x); }
    const xOff = xRim + 1 - lo, xFront = hi + xOff + S.minGlass; for (const c of cells) c.x += xOff;
    const glass = { interaction: 'refract', reflectivity: 0.9, ior: n, fresnelT: 0.96, twoSided: false }, black = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
    const wy = (y) => y + F[1], wz = (z) => z + F[2], out = [];
    out.push({ type: 'rev', id: 'reflector', O: [vx, F[1], F[2]], W: [1, 0, 0], seg: { kind: 'conic', zv: 0, R: 2 * f, k: -1, r0: 0, r1: a }, front: -1, optics: { interaction: 'reflect', reflectivity: refl, ior: 1.49, fresnelT: 0.96, twoSided: false } });
    cells.forEach((c, k) => {                                                  // local frame: z = -x (toward the reflector), x = world y, y = n x ref
      out.push({ type: 'quad', id: 'cell_' + c.i + '_' + c.j, P: [c.x, wy(c.y), wz(c.z)], n: [-1, 0, 0], ref: [0, 1, 0],
        // local axes: ex = +y, ey = n x ex = -z. Surface: X = sag -> Z + sag = 0
        quadric: { A: [c.s[2] / 2, c.s[3] / 2, 0, -c.s[4] / 2, 0, 0], b: [c.s[0], -c.s[1], 1] }, clip: { kind: 'poly', pts3: c.poly.map((q) => [c.x + sag(c, q[0], q[1]), wy(q[0]), wz(q[1])]) }, front: 1, optics: glass });
    });
    // risers: the exposed glass walls between neighbours, cut into short strips (each convex), air side outward
    let nr = 0, wall = 0;
    edges.forEach((e, ei) => {
      const D = (t) => e.b.x + onEdge(e, e.b, t) - e.a.x - onEdge(e, e.a, t), ts = [];                       // > 0: b's glass starts further forward, so a's wall faces +axis
      for (let k = 0; k <= S.strips; k++) ts.push(e.t0 + (e.t1 - e.t0) * k / S.strips);
      const d0 = D(e.t0), dm = D((e.t0 + e.t1) / 2), d1 = D(e.t1), A = 2 * (d0 + d1 - 2 * dm), B = d1 - d0 - A;          // the difference is a parabola: add its exact zeros
      const zs = Math.abs(A) < 1e-12 ? [-d0 / B] : B * B - 4 * A * d0 > 0 ? [(-B + Math.sqrt(B * B - 4 * A * d0)) / (2 * A), (-B - Math.sqrt(B * B - 4 * A * d0)) / (2 * A)] : [];
      for (const z of zs) if (z > 1e-6 && z < 1 - 1e-6) ts.push(e.t0 + (e.t1 - e.t0) * z); ts.sort((p, q) => p - q);
      for (let k = 0; k + 1 < ts.length; k++) {
        const t0 = ts[k], t1 = ts[k + 1], dd = D((t0 + t1) / 2); if (t1 - t0 < 1e-6 || Math.abs(dd) < 1e-5) continue;
        const P3 = (c, t) => { const x = c.x + onEdge(e, c, t); return e.ax === 0 ? [x, wy(e.at), wz(t)] : [x, wy(t), wz(e.at)]; };
        let pts = [P3(e.a, t0), P3(e.a, t1), P3(e.b, t1), P3(e.b, t0)]; if (Math.abs(D(t0)) < 1e-7) pts.splice(3, 1); if (Math.abs(D(t1)) < 1e-7) pts.splice(2, 1); if (pts.length < 3) continue;
        const nn = e.ax === 0 ? [0, Math.sign(dd), 0] : [0, 0, Math.sign(dd)], ce = pts.reduce((q, w) => q.map((v, m) => v + w[m] / pts.length), [0, 0, 0]);
        out.push({ type: 'plane', id: 'riser_' + ei + '_' + k, P: ce, n: nn, clip: { kind: 'poly', pts3: pts }, optics: glass }); nr++; wall += Math.abs(dd) * (t1 - t0);
      }
    });
    out.push({ type: 'plane', id: 'lens_front', P: [xFront, F[1], F[2]], n: [1, 0, 0], clip: { kind: 'poly', pts3: gon.map((q) => [xFront, wy(q[0]), wz(q[1])]) }, optics: glass });
    for (let k = 0; k < NG; k++) { const p = gon[k], q = gon[(k + 1) % NG], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], L = Math.hypot(m[0], m[1]);
      out.push({ type: 'plane', id: 'edge_' + k, P: [(xRim + xFront) / 2, wy(m[0]), wz(m[1])], n: [0, m[0] / L, m[1] / L], clip: { kind: 'poly', pts3: [[xRim, wy(p[0]), wz(p[1])], [xFront, wy(p[0]), wz(p[1])], [xFront, wy(q[0]), wz(q[1])], [xRim, wy(q[0]), wz(q[1])]] }, optics: black }); }
    if (S.cap > 0) out.push({ type: 'plane', id: 'cap', P: [src.pos[0] + S.capX, src.pos[1], src.pos[2]], n: [1, 0, 0], clip: { kind: 'disc', r: S.cap }, optics: black });
    return { surfaces: out, rep, F: cur, info: { cells: cells.length, risers: nr, riserArea: Math.round(wall), xBack: [+(lo + xOff).toFixed(2), +(hi + xOff).toFixed(2)], xFront: +xFront.toFixed(2), modelLm: +tot.toFixed(1) }, cells, lmMap, map: { H0, NH, DH, V0, NV, DV, omega } };
  }

  /* The stored prescription: the best of this file's own searches for scenes/sb7-low.json (five chained runs, 2.45 M steps in all; NOTES.md).
   * i,j : slope y, slope z, curvature y, curvature z, twist (1/mm) of each cell of the 15 x 7 mm mosaic. */
  const STORED = { cw: 15, ch: 7, cap: 9, capX: 8, rx: '4,0:0.00510445,-0.085346,0.0187213,-0.000480038,0.000748332;5,0:-0.183441,0.0557162,-0.0107116,0.000539562,-0.000726919;6,0:-0.0720562,0.0347032,-0.0128857,0.00611445,0.00211103;7,0:0.219774,-0.127697,-0.0737267,-0.00509452,0.00242353;3,1:-0.045096,0.0468496,-0.027327,-0.00124182,0.00161082;4,1:0.234609,0.0491581,-0.00042984,6.74569e-05,-6.17086e-05;5,1:-0.262041,0.0781537,-0.019078,-0.00503191,-0.000614296;6,1:0.00884112,0.0398084,0.000642337,-0.000434047,-0.000319754;7,1:-0.341638,0.0394337,0.0735995,0.00339056,-0.00118966;8,1:0.448728,0.187456,-0.00327489,-0.00223814,-0.000797456;2,2:0.556953,0.0341291,0.024874,0.00837274,-0.000162479;3,2:-0.352124,0.144226,-0.00191166,0.0165859,-0.0052548;4,2:-0.0194049,0.0636255,-0.000986774,0.000929471,-0.000773294;5,2:0.0886576,0.0577161,-0.000463615,0.0144121,-0.00292029;6,2:-0.281265,0.0609436,0.05623,0.000666782,-0.000191479;7,2:0.129072,0.025701,0.00345109,-0.000309477,0.00014781;8,2:-0.0122816,0.0249291,7.57709e-05,0.000960511,-0.00096442;9,2:-0.147321,0.0360367,0.0107258,-0.00856469,3.84011e-05;1,3:0,0.0453786,0.0325795,0,0;2,3:0.29395,0.0408553,-0.00215709,0.00529523,0.00196513;3,3:0.568597,0.0638387,-0.00478056,-0.000529335,0.002158;4,3:-0.0353572,0.0672983,0.0549046,-0.000428719,0.000432299;5,3:-0.230061,0.0678828,0.0027982,-0.000866355,-0.00154568;6,3:0.0940995,0.0312262,-0.000493507,3.07724e-06,-0.00100371;7,3:0.131844,0.0262064,-0.000298103,-0.000400652,-0.0020082;8,3:-0.391517,0.0409166,0.0303153,-0.000127769,-0.00184991;9,3:-0.0152947,0.0177725,-8.49889e-05,-0.000812368,-0.000955344;10,3:0.0872665,0.0488692,0.00698132,0,0;1,4:-0.102329,0.0602622,-0.010497,0.0174561,-0.00355703;2,4:0.0856616,0.0521126,0.0106906,-0.000711352,-0.000451232;3,4:0.153757,0.0971387,-0.00437781,0.0175404,-0.00368851;4,4:-0.0438588,0.0651215,-0.00283298,0.00100401,-0.000691347;5,4:0.194928,0.0501308,-0.00238462,-0.000327721,-0.000535448;6,4:-0.613092,0.061382,-0.0303986,-0.0206915,-0.00786325;7,4:0.489492,0.0154378,0.0138661,-0.00192853,-0.000834703;8,4:0.136914,0.00624432,-0.000845827,-0.000692815,-0.00139065;9,4:0.130177,0.0123902,-0.0715969,-0.00111972,0.0012179;10,4:-0.566469,0.00936031,-0.0316881,-0.0232174,-0.00373687;1,5:0.200908,0.0498916,-0.00158959,0.00279931,-0.00307741;2,5:0.0283064,0.0527684,-0.000988306,0.00083721,0.00115666;3,5:-0.00431028,0.0644914,-0.00242892,-0.000722874,0.000413854;4,5:-0.0247959,0.0654972,-0.00219849,-0.00064608,-0.000881453;5,5:-0.0187878,0.0465057,-0.00367352,-0.00139931,0.00060446;6,5:0.105347,0.0253474,-0.000720815,-0.0012452,-0.0010244;7,5:0.135821,0.018281,0.000982236,0.000428797,-0.000682949;8,5:-0.0315741,0.0152544,0.00177903,-0.00213248,-0.000777116;9,5:-0.0177157,0.00706029,8.06067e-05,-0.00159828,-0.000731461;10,5:-0.438647,0.0166545,0.0344968,-0.00288922,0.00130468;0,6:0,0.0453786,0.0325795,0,0;1,6:0.0499225,0.0348368,-0.00143473,-0.00209566,0.000498696;2,6:0.591268,0.0340048,0.0104603,-0.000353315,0.00214516;3,6:0.577687,0.0492944,0.0209829,-0.00171633,-0.000322535;4,6:0.213166,0.0482011,-0.00366758,-0.00149872,-0.00140209;5,6:0.190414,0.0370731,0.00147313,-0.00240344,-0.00114446;6,6:0.356215,0.008116,-0.00150186,0.00277796,-0.000673533;7,6:0.241633,0.00427425,0.000888045,-0.00242098,1.14354e-05;8,6:0.486237,-0.0163954,0.00147625,-0.00417209,-0.00133417;9,6:0.31781,-0.02056,-8.38595e-05,-0.00625066,-0.00153921;10,6:0.522375,-0.0178356,-0.00798547,0.00229366,0.00036314;11,6:0.0872665,0.0488692,0.00698132,0,0;0,7:0.0344561,0.0289244,0.00386745,-0.00167768,-0.00205347;1,7:0.195307,0.0176601,-0.000681975,-0.00158012,0.000922769;2,7:0.588921,0.0353973,0.0265332,-0.00531044,-0.00039764;3,7:0.580362,0.0381683,-0.0247812,-0.00124559,0.000625828;4,7:-0.53969,0.0581528,0.0155108,-0.00212515,-0.00213831;5,7:0.0206312,0.00923078,-0.00211061,-0.00266536,-0.000569623;6,7:0.471256,-0.0164329,-0.017615,-0.00265023,-0.000242269;7,7:0.468478,0.00639887,0.018197,-0.00115508,-0.00451253;8,7:0.436108,0.0552908,0.0081333,0.00164858,0.000921566;9,7:-0.187998,0.00713446,-0.0485529,-0.00166985,-0.0021994;10,7:0.526073,-0.029157,0.0148773,-0.00141012,0.00128187;11,7:-0.0665146,0.00400648,0.0437783,-0.00131425,0.00180908;0,8:0.282763,0.0102311,0.00176324,0.00287515,-0.00172818;1,8:0.399356,0.0188721,-0.0013099,0.0078757,-0.00048848;2,8:0.560695,0.0966706,-0.0210153,-0.000753519,-0.00558598;3,8:0.578851,0.023139,0.0207977,-0.00223392,-0.000435015;4,8:0.538964,0.0154067,-0.0140168,-0.00288314,-0.00218985;5,8:-0.566406,0.00642693,0.0169111,-0.00507446,-0.00374915;6,8:0.458216,-0.0445566,-0.0152875,-0.00503849,0.000155397;7,8:0.243823,-0.0350385,0.000197179,-0.0033146,4.22661e-05;8,8:0.388887,0.0427421,-0.0162604,0.00163885,0.00510231;9,8:-0.260709,0.0102793,0.00868129,0.00903289,-0.000381953;10,8:0.464201,0.0271056,-0.0108287,0.017043,-0.00258862;11,8:-0.0239026,-0.00698833,-0.0017006,-0.00361815,0.00253457;0,9:-0.234902,0.0104409,-0.00139622,-0.00177743,0.000536728;1,9:0.592405,0.0428786,-0.0223843,-0.0143949,-7.39838e-05;2,9:0.391164,-0.00800442,-0.000914944,-0.0034615,-0.000778549;3,9:0.538705,0.0258869,0.022393,0.0007036,-0.00701365;4,9:0.523555,-0.0203967,0.0097865,-0.00665401,-0.00338118;5,9:0.16917,-0.0953197,0.0595406,-0.0100592,1.6421e-05;6,9:-0.640511,-0.0322296,-0.000494517,-0.0120829,-0.00712281;7,9:0.239976,-0.0615416,-0.00082726,-0.00429564,0.000172983;8,9:0.481767,-0.0317177,-0.0219021,0.00974431,0.000505978;9,9:0.21124,-0.0404823,0.00218001,0.00277443,-0.00237468;10,9:0.256973,-0.0593187,0.00094558,-0.00221049,0.000280368;11,9:-0.11992,-0.00730303,0.0193217,-0.000170737,0.00234893;0,10:0.0614252,-0.00897687,0.0209119,-0.0013809,-0.000512018;1,10:-0.431207,-0.00990769,0.0164051,-0.00852277,-0.00345694;2,10:0.0428122,-0.0116174,-0.00355122,-0.0034562,-0.00033557;3,10:0.563063,-0.0329412,0.0225813,-0.00466388,-0.00174159;4,10:0.499918,-0.0052937,0.00808872,0.01323,-0.00526575;5,10:0.456941,-0.114268,-3.88144e-05,-0.00528744,-0.00252635;6,10:0.390611,-0.122172,-0.00205634,-0.00559747,0.00133081;7,10:0.487114,-0.0910132,0.0272248,-0.00364708,-0.00144058;8,10:0.469449,-0.0636428,-0.00490542,-0.00485129,0.00581998;9,10:0.521507,-0.0727327,-0.0268964,-0.00427545,0.00237214;10,10:0.265626,-0.0566841,0.000598671,0.00422952,8.17521e-06;11,10:0.178227,-0.0262989,0.00566501,0.00300251,0.00536277;0,11:-0.466785,-0.0228336,-0.00763554,0.00426248,-0.000862657;1,11:0.188968,-0.0371818,0.000195074,-0.00196952,-0.00179744;2,11:0.573612,-0.0502364,-0.0285047,-0.00652778,8.1466e-05;3,11:-0.228801,-0.0327796,0.000183162,-0.00420721,-0.0017914;4,11:0.065358,-0.288424,-0.0766835,-0.0153258,-0.00246001;5,11:0.410248,-0.146244,-0.0013368,-0.00466631,-0.00181813;6,11:0.454481,-0.151186,0.00925984,-0.00172436,0.000227235;7,11:0.0463725,-0.103798,-0.00295702,-0.00284672,0.00204946;8,11:0.497807,-0.0705257,-0.0178942,-0.000184229,0.00756303;9,11:-0.00149773,-0.0596053,0.00028664,-0.00157446,0.0012148;10,11:0.259034,-0.0649711,0.00240122,0.00119113,0.000472093;11,11:-0.0956928,-0.0131589,0.0149966,-0.00276442,0.00262916;0,12:0.030058,-0.0328423,0.0033123,-0.000470334,-0.000848784;1,12:-0.31879,-0.0311878,0.0122643,-0.00241644,-0.00173787;2,12:0.288192,-0.0696581,-0.00283622,-0.000365866,-0.00205899;3,12:0.375724,-0.106922,0.000852593,-0.00252869,-0.00224548;4,12:0.0929566,-0.115136,0.0108337,-0.000879942,-0.00124145;5,12:-0.237791,-0.115807,0.0771136,0.000166093,0.000998706;6,12:-0.399113,-0.112678,0.0133144,0.00208663,0.000527351;7,12:0.402277,-0.137538,-0.000201608,0.000357222,0.000892825;8,12:-0.353455,-0.0638349,-0.0584925,-0.0011023,0.00591902;9,12:0.276223,-0.0755426,0.00136032,-0.000570495,0.00220411;10,12:0.0152944,-0.0474062,-0.000573712,-0.000445846,0.000916439;11,12:0.0153465,-0.0347025,0.00103217,-0.00036975,0.000958088;0,13:0.024318,-0.0348865,0.00144503,-0.000666105,-0.00125694;1,13:0.0179362,-0.0454992,-0.00371718,-0.000263555,-0.000249025;2,13:0.268481,-0.0805198,0.000169985,0.00168208,-9.10821e-07;3,13:0.363415,-0.110217,0.000993071,0.00291636,-0.00119282;4,13:0.284086,-0.111048,0.0421998,0.00119517,-0.00186592;5,13:-0.56169,-0.164471,0.0539325,0.0216115,-0.000199154;6,13:0.423695,-0.131821,0.0284109,0.00349488,0.000862879;7,13:-0.25744,-0.0812326,-0.00177125,0.00305382,0.00215944;8,13:-0.000505991,-0.075367,0.00860132,0.00289731,0.000799313;9,13:0.0333269,-0.0559297,0.00340326,0.00310414,0.000700236;10,13:0.0430463,-0.0472721,-8.6375e-05,0.00107816,0.000894873;11,13:0.362938,0.00748553,-0.0466728,-0.00188976,-0.00154754;0,14:0.389668,-0.0379745,-0.00632508,0.00051575,-0.00156525;1,14:-0.210019,-0.0321116,-0.00692577,0.000742446,-0.00126445;2,14:-0.0075873,-0.0573127,0.000584595,0.00089673,-0.00101619;3,14:0.49219,-0.0862537,0.0323782,0.00376873,-0.00330645;4,14:-0.578444,-0.080089,0.0223262,0.0044034,-0.00180819;5,14:-0.651465,-0.0542583,0.000326234,-0.000268767,-0.00706822;6,14:-0.0692777,-0.0888347,0.0111293,0.00358001,-8.71556e-05;7,14:0.536092,-0.0708703,-0.0022753,0.00571684,-0.0016201;8,14:0.568716,-0.0683962,0.00517395,0.00460768,0.000912843;9,14:-0.217549,-0.02998,-0.00363551,0.00162711,-0.00134012;10,14:0.0527048,-0.0305683,0.00114306,0.00250507,0.000432182;11,14:0.0523655,-0.0257999,-0.000826702,0.00313808,-0.000248621;0,15:0.251381,-0.0512206,0.000364481,-0.00250212,0.00145232;1,15:0.220493,-0.0427759,-0.000393813,-0.000465796,-0.000368512;2,15:0.326375,-0.0561997,-0.000210525,-0.000528514,-2.85167e-06;3,15:0.481938,-0.0851844,0.0040741,0.00186887,-0.000972349;4,15:0.055956,-0.0697918,0.0108564,0.00351171,-0.00170666;5,15:0.14036,-0.0734723,0.0110346,0.00444504,0.000944965;6,15:0.490203,-0.0729268,0.00667731,0.00531113,0.000877846;7,15:0.545806,-0.0401282,-0.0132703,0.00529956,-0.000668119;8,15:0.577063,0.0115755,0.00459505,-0.00754725,0.00372614;9,15:0.591057,-0.016305,0.0258342,0.00183126,-0.00200028;10,15:0.592297,-8.68481e-05,-0.0291915,0.00756534,0.00502259;11,15:0.195748,-0.0153398,-5.10257e-06,0.00104077,0.001158;0,16:0.363185,-0.0219989,-0.0131551,-0.000477469,0.000808352;1,16:-0.0185557,-0.0295847,-0.000427037,0.00129342,-0.00043694;2,16:-0.593853,-0.0186116,0.0114421,0.00307646,-0.00144295;3,16:0.427399,-0.0157034,0.0149506,0.000599528,0.00412052;4,16:0.44403,-0.0675024,-0.00734752,0.00285165,-0.00019238;5,16:-0.437717,-0.0286959,0.00174768,0.00467805,0.00209514;6,16:0.0650707,-0.0567492,0.0550254,0.00824039,0.00164206;7,16:-0.556032,0.0137524,0.0509624,0.00859456,0.00390704;8,16:0.581395,-0.00101672,-0.0245509,0.00435118,0.00168642;9,16:0.39613,0.00294272,0.00057575,-0.00127316,0.000343401;10,16:-0.394003,0.0104861,0.0159965,0.00116879,-0.00351386;11,16:0.0638376,0.0110699,0.000414967,0.00531913,0.00301991;0,17:-0.48425,0.00220485,0.00940335,-0.00301548,-0.0016916;1,17:0.123064,-0.0319422,-0.000720436,0.00218084,-0.000128274;2,17:-0.53257,-0.0012213,0.0217843,0.00155584,-0.00275425;3,17:0.469809,-0.038006,0.0215815,0.00344834,-0.000212637;4,17:0.42561,0.0206271,-0.0121548,0.00771313,0.000533921;5,17:0.277916,-0.0171947,0.00597456,0.00423659,0.000693312;6,17:-0.451516,0.0250872,0.0104797,0.00197499,0.00129225;7,17:0.550517,0.0188504,-0.0158862,0.00304809,0.000628884;8,17:0.582126,0.0368884,-0.0176473,0.0120795,-0.000937775;9,17:0.59235,0.0243426,-0.0254583,-0.00119052,0.000888579;10,17:0.199105,0.0111586,0.000517743,0.000203308,-0.000820345;11,17:0.472332,0.131414,-0.0163811,0.00833774,-0.00141113;0,18:0.429812,0.00994357,0.0399625,0.000586159,-0.00426138;1,18:0.17932,-0.0161113,-0.0713971,0.000454072,0.00195916;2,18:-0.524844,-0.00158728,0.0347459,0.00930667,0.00141269;3,18:0.43539,-0.0124075,-0.0124348,0.00521677,0.00156287;4,18:-0.592983,0.0343225,0.00218002,-0.00536954,0.00150896;5,18:-0.623671,0.0185301,0.015513,0.00261033,0.00164102;6,18:0.125355,0.0479518,0.0656924,0.00340757,0.00376179;7,18:0.552752,0.0455443,-0.010698,0.00169642,-0.00208966;8,18:0.580977,0.0522711,0.0285628,0.00864142,-0.00518557;9,18:-0.237551,0.058849,-0.0113093,0.00217973,-0.00133575;10,18:0.201613,0.0167536,0.00126084,0.00244585,-0.00165048;11,18:-0.297832,-0.0328728,-0.0679401,-0.00557133,0.000814814;0,19:0.0872665,0.0488692,0.00698132,0,0;1,19:-0.440303,0.00684027,-0.073431,-0.0027611,0.00256203;2,19:0.241075,-0.0300246,-0.000497122,0.00280492,0.000886831;3,19:0.276871,0.000575804,-0.0644013,-0.000517487,0.00234901;4,19:0.0888047,0.0024915,-0.000654539,0.0012483,0.00118537;5,19:0.479625,0.0147284,-0.0240928,-0.000160876,0.0021698;6,19:-0.525138,0.0644182,0.0209836,-0.00172202,0.00113015;7,19:-0.19135,0.075086,0.0199074,0.000716402,0.00154888;8,19:0.579573,0.0883394,0.00286697,0.0173032,-0.000738804;9,19:-0.104855,0.0108114,-0.0672794,0.0034687,0.00324755;10,19:0.0593086,0.039794,-0.000202034,0.000936844,-0.00101938;11,19:0,0.0453786,0.0325795,0,0;1,20:0.312634,-0.0177405,-2.93873e-05,-0.000434418,-0.000447212;2,20:-0.0289834,0.00398454,-0.00143295,3.9436e-05,-0.000324101;3,20:-0.0329022,0.0157411,-0.000160258,0.000497397,0.00094125;4,20:-0.588091,0.0457581,0.00734632,0.0038234,-0.000500472;5,20:-0.33556,0.048749,-0.00626898,0.00100544,0.000510905;6,20:0.023026,0.0388691,0.00517495,0.00127856,-0.000164386;7,20:0.0981013,0.0538012,0.00100406,0.00225807,0.000624406;8,20:0.568667,0.0594741,-0.0268381,0.00165483,-0.00231124;9,20:0.585666,0.0507195,-0.0248944,-0.000943868,-0.00121656;10,20:-0.296284,0.0404591,0.000574802,0.0043085,-0.00458127;1,21:0.401541,0.0536168,-0.000106577,0.00498629,0.00399837;2,21:0.205872,0.00738111,0.00360853,0.0027157,-0.00215756;3,21:-0.0260678,0.0196669,0.00048558,0.00196866,0.00049764;4,21:-0.617317,0.0618149,-0.0188173,-0.0106953,-0.00377405;5,21:0.126055,0.0400865,-0.0199943,0.000487387,0.000378399;6,21:0.485943,0.0456272,0.0347875,0.00133834,-0.00094653;7,21:0.546181,0.133747,0.00130475,0.0154316,-0.00549018;8,21:0.160092,0.0498533,0.00290571,0.00126254,-0.000186785;9,21:-0.386958,0.0748223,0.0445684,0.000354887,-0.000326169;10,21:0.0157271,0.061863,-0.00321044,0.0041235,0.000233039;1,22:0.0872665,0.0488692,0.00698132,0,0;2,22:-0.0240317,0.016729,0.00121294,0.000373598,0.00078165;3,22:-0.0160862,0.0276575,-0.000369489,0.000309053,0.000730645;4,22:-0.0164765,0.0359555,0.000990971,-0.000496973,0.00121969;5,22:0.248654,0.0465902,-0.039959,5.969e-05,-0.000213659;6,22:0.208267,0.0555652,0.0022889,1.20884e-05,0.000346798;7,22:-0.0321569,0.0723671,0.00129442,-0.00152035,-0.000477287;8,22:0.164549,0.0573042,0.00336592,0.00231133,0.00147;9,22:-0.247479,-0.0442145,0.0616296,0.00120326,-0.005002;10,22:0,0.0453786,0.0325795,0,0;2,23:0.113981,0.00407345,0.00804514,-0.00916362,-0.00122301;3,23:0.324696,0.0223559,0.00105326,0.00174534,-0.000642516;4,23:-0.548572,0.0465428,0.0354347,0.00413557,-0.000899632;5,23:0.457701,0.0445103,0.0444227,-0.000702514,-0.000162054;6,23:-0.221357,0.070203,0.0122394,-0.000122136,0.00188342;7,23:-0.324749,0.0893567,0.0307813,0.00296645,2.27156e-05;8,23:-0.000803026,0.0664385,0.00215925,-0.00122349,-0.000246593;9,23:-0.0397572,0.102846,0.0649845,-0.00373523,-0.00684637;3,24:-0.215555,0.00256788,-0.00182625,-0.00978247,0.000399661;4,24:-0.0128192,0.0468663,0.00147399,0.000612339,-0.0018405;5,24:0.0500631,0.0397757,0.000810582,-0.0015267,0.000817095;6,24:0.0178962,0.0483988,-0.00271625,-0.000306838,0.00100626;7,24:-0.0180094,0.0614478,0.00352518,-0.00205946,0.000109139;8,24:-0.440752,0.0469296,-0.00557249,-0.00357897,-0.00157891;4,25:0.35166,0.000403631,-0.0360512,0.00173879,0.000514422;5,25:0.0149247,0.0480392,0.00261263,0.00264423,0.000288694;6,25:-0.0263183,0.0187935,0.0255512,-0.00915414,-0.000904947;7,25:-0.110612,0.0356417,0.0341686,0.00379149,-0.0017295' };
  const storedStart = () => Object.fromEntries(STORED.rx.split(';').map((t) => { const [k, v] = t.split(':'); return [k, v.split(',').map(Number)]; }));
  // the stored lamp only fits the filament it was found for
  const fits = (q) => { const r = q.source; return r.shape === 'cylinder' && Math.abs(r.radius - 0.7) < 1e-6 && Math.abs(r.length - 4.5) < 1e-6 && Math.abs(Math.abs(r.axis[1]) - 1) < 1e-6 && q.spec && /lb2m/.test(q.spec.preset || ''); };

  RF.Solvers.register({
    id: 'sb7-flute-mosaic', name: 'Sealed beam 7" low: flute mosaic', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'mode', label: 'Prescription', type: 'select', options: [{ value: 'stored', label: 'Stored (long search)' }, { value: 'search', label: 'Search from scratch (about 1 min)' }], default: 'stored' },
      { key: 'cw', label: 'Cell width (mm)', type: 'number', min: 5, max: 40, step: 0.5, default: 15 },
      { key: 'ch', label: 'Cell height (mm)', type: 'number', min: 5, max: 40, step: 0.5, default: 7 },
      { key: 'ior', label: 'Glass index', type: 'number', min: 1.4, max: 1.8, step: 0.01, default: 1.5 },
      { key: 'kiters', label: 'Search steps (thousands)', type: 'number', min: 0, max: 1000, step: 1, default: 100 },
      { key: 'krays', label: 'Model rays (thousands)', type: 'number', min: 50, max: 3000, step: 50, default: 500 },
      { key: 'cap', label: 'Direct-light cap radius (mm, 0 = none)', type: 'number', min: 0, max: 15, step: 0.5, default: 9 },
      { key: 'capX', label: 'Cap distance ahead of the filament (mm)', type: 'number', min: 5.1, max: 30, step: 0.1, default: 8 },
    ],
    solve(input, s, tools) {
      const dev = globalThis.SB7_DEV || {};                                      // solvers/dev/ only: overrides and dumps
      // the bench's own extra minimums travel in input.spec already; none are added here
      const S = Object.assign({ cw: s.cw, ch: s.ch, ior: s.ior, iters: Math.round(s.kiters * 1000), rays: Math.round(s.krays * 1000), cap: s.cap, capX: s.capX, supp: OWN, leftDv: null, upMax: 65, seed: 0, margin: 0.1, marginLow: 0.28, wRow: 2.5, wGlare: 1, soft: 0.1, temp: 0.002, sc0: 1, jump: 1, phases: 8, fine: 2, start: null, maxSpread: 32, minGlass: 3, step: 4, strips: 6 }, dev);
      if (s.mode !== 'search' && !dev.iters && fits(input)) Object.assign(S, { cw: STORED.cw, ch: STORED.ch, cap: STORED.cap, capX: STORED.capX, ior: 1.5, iters: 0, start: storedStart() });
      const r = design(input, S, dev.log ? console.log : null);
      if (dev.keep) globalThis.SB7R = r;
      if (dev.dump) dev.dump(JSON.stringify({ cw: S.cw, ch: S.ch, cap: S.cap, capX: S.capX, F: r.F, start: Object.fromEntries(r.cells.map((c) => [c.i + ',' + c.j, c.s])) }));
      return { surfaces: r.surfaces, needs: { bounces: 10 }, notes: [(S.iters ? 'searched' : 'stored prescription') + ', model F ' + r.F.toFixed(4), JSON.stringify(r.info), JSON.stringify(r.rep)] };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
