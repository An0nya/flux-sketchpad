/* Flux headlamp bench: opus56-pilot-vor's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-pilot-vor--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* vor-mosaic: a faceted reflector low beam for FMVSS 108 LB2V with a right-side cut-off (VOR).  It reads everything from input.spec (the side and
 * aim line of the cut-off too), so it also solves VOL scenes.  One file, no dependencies beyond the solver environment (RF.V, RF.Geo, RF.FarField, RF.Source).
 *
 * 1. tiles: a polar grid (sectors x rings, equal flux) on paraboloids about the filament, one focal length per sector, clipped to the envelope.
 * 2. library: every tile is ray-sampled (filament skin -> real facet quadric -> far field) for a set of (H aim, horizontal spread) choices;
 *    each image is hung by its TOP edge at a set of heights near the cut-off line.
 * 3. choice: coordinate ascent over the tiles on a model of the bench score.  Every quantity in that model (lux on 18 roads, lane lux, spec rows, cut-off
 *    profile, veiling light at an oncoming driver) is linear in intensity, so a candidate is one vector and trying it is one add.
 * 4. refine: small continuous moves of aim, height and spread per tile, freshly sampled. */
(function () {
  'use strict';
  const { V } = RF, D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const LANE = 3.6, EYE = [-2, 0.37, 1.2], GZ = 0.68, GL = [-0.62, 0.62];

  // ---------------------------------------------------------------- tiles
  function insideEnv(env, p, m) { const e = Object.assign({}, env, { half: env.half.map((x) => Math.max(1, x - m)) }); return RF.Geo.envInside(e, p, 0); }
  function makeTiles(input, o) {
    const S = input.source.pos, env = input.envelope, src = input.source, NS = o.sectors, NR = o.rings;
    const I = (th) => 2 * src.radius * src.length * Math.sin(th) + Math.PI * src.radius * src.radius * Math.abs(Math.cos(th));
    const pt = (f, rho, ph) => [S[0] + rho * rho / (4 * f) - f, S[1] + rho * Math.cos(ph), S[2] + rho * Math.sin(ph)];
    const rin = Math.max(o.rin, (env.keepOut || 0) + 0.5), dr = 0.5;
    // the lit stretch [r0, r1] of one azimuth: contiguous, inside the envelope, and the flux it catches
    const span = (f, ph) => {
      let r0 = NaN, r1 = NaN, F = 0;
      for (let r = rin; r < 400; r += dr) {
        const p = pt(f, r, ph), ok = insideEnv(env, p, o.margin) && V.dist(p, S) > (env.keepOut || 0) + 1;
        if (ok) { if (isNaN(r0)) r0 = r; r1 = r; const th = 2 * Math.atan(r / (2 * f)), dth = dr / f / (1 + (r / (2 * f)) ** 2); F += I(th) * Math.sin(th) * dth; } else if (!isNaN(r0)) break;
      }
      return { r0, r1, F };
    };
    const tiles = [], dph = 2 * Math.PI / NS;
    for (let s = 0; s < NS; s++) {
      const pc = s * dph, edges = [pc - dph / 2, pc + dph / 2]; let best = null;
      for (let f = 6; f <= 70; f *= 1.04) {
        const q = [edges[0], pc, edges[1]].map((ph) => span(f, ph)); if (q.some((x) => !(x.r1 - x.r0 > 4))) continue;
        const F = (q[0].F + q[1].F + q[2].F) / 3, val = F * Math.pow(f, o.fpow); if (!best || val > best.val) best = { val, f, q, F };
      }
      if (!best) continue;
      const { f, q } = best, th = (r) => 2 * Math.atan(r / (2 * f));
      // ring radii at both edges: equal flux along each edge
      const cut = (e) => { const { r0, r1 } = e, n = 200, c = [0]; for (let i = 0; i < n; i++) { const a = r0 + (r1 - r0) * i / n, b = r0 + (r1 - r0) * (i + 1) / n, t = (th(a) + th(b)) / 2; c.push(c[i] + I(t) * Math.sin(t) * (th(b) - th(a))); }
        const out = [r0]; let i = 0; for (let k = 1; k < NR; k++) { const w = c[n] * k / NR; while (c[i + 1] < w) i++; out.push(r0 + (r1 - r0) * (i + (w - c[i]) / (c[i + 1] - c[i])) / n); } out.push(r1); return out; };
      const A = cut(q[0]), B = cut(q[2]);
      for (let k = 0; k < NR; k++) {
        const pts3 = [pt(f, A[k], edges[0]), pt(f, A[k + 1], edges[0]), pt(f, B[k + 1], edges[1]), pt(f, B[k], edges[1])];
        const y = pts3.reduce((a, p) => a + p[1], 0) / 4 - S[1], z = pts3.reduce((a, p) => a + p[2], 0) / 4 - S[2], rho = Math.hypot(y, z), P = pt(f, rho, Math.atan2(z, y));
        const ys = pts3.map((p) => p[1]), zs = pts3.map((p) => p[2]);
        tiles.push({ id: 's' + s + 'r' + k, P, pts3, f, s, k, wy: Math.max(...ys) - Math.min(...ys), wz: Math.max(...zs) - Math.min(...zs) });
      }
    }
    return tiles;
  }

  // ---------------------------------------------------------------- one facet's real surface and its rays
  const AX = [0, 1, 0];
  function facetOf(tile, S, a, R) {      // a = { h, v, w, u }: aim (deg), horizontal and vertical half spread (deg)
    const d = RF.FarField.dirOf(a.h, a.v, 'A'), Z = V.add(tile.P, V.mul(d, 1e6));
    return { type: 'facet', id: tile.id, P: tile.P, S0: S.slice(), Z, di: 1e6, vg: [2 * a.w * D2R / tile.wy, 2 * (a.u || 0) * D2R / tile.wz], ax: AX, clip: { kind: 'poly', pts3: tile.pts3 }, optics: { interaction: 'reflect', reflectivity: R } };
  }
  function qmc(n, sh) { const a = [1, 2, 3, 4, 5].map((k) => Math.pow(1.1347241384015194, -k)), Q = new Float64Array(5 * n); /* R5 sequence: g^6 = g + 1 */ for (let i = 0; i < n; i++) for (let k = 0; k < 5; k++) Q[5 * i + k] = (0.5 + (sh ? sh[k] : 0) + (i + 1) * a[k]) % 1; return Q; }
  // → { n, h, v, w } far-field rays (deg, lumens)
  function rays(facet, src, Q, n, caps) {
    const q = RF.Geo.facetQuadric2(facet.P, facet.S0, facet.Z, facet.vg, facet.ax), N = q.n, A = q.A, b = q.b, P = facet.P;
    const ex = V.inPlane(N, null), ey = V.cross(N, ex), c = facet.clip.pts3.map((p) => { const d = V.sub(p, P); return [V.dot(d, ex), V.dot(d, ey)]; });
    const L = src.power / (Math.PI * 2 * Math.PI * src.radius * (src.length + src.radius)), rs = src.radius, ls = src.length, side = 2 * Math.PI * rs * ls, area = side * (1 + rs / ls), pS = side / area, C = src.pos, R = facet.optics.reflectivity;
    const oh = new Float64Array(n), ov = new Float64Array(n), ow = new Float64Array(n); let m = 0;
    const Ax = [0, 0, 0], x = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const s = Q[5 * i], t = Q[5 * i + 1];
      const e0 = (1 - s) * (1 - t), e1 = s * (1 - t), e2 = s * t, e3 = (1 - s) * t, X = e0 * c[0][0] + e1 * c[1][0] + e2 * c[2][0] + e3 * c[3][0], Y = e0 * c[0][1] + e1 * c[1][1] + e2 * c[2][1] + e3 * c[3][1];
      const ds = [(1 - t) * (c[1][0] - c[0][0]) + t * (c[2][0] - c[3][0]), (1 - t) * (c[1][1] - c[0][1]) + t * (c[2][1] - c[3][1])], dt = [(1 - s) * (c[3][0] - c[0][0]) + s * (c[2][0] - c[1][0]), (1 - s) * (c[3][1] - c[0][1]) + s * (c[2][1] - c[1][1])];
      const J = Math.abs(ds[0] * dt[1] - ds[1] * dt[0]);
      const u0 = X * ex[0] + Y * ey[0], u1 = X * ex[1] + Y * ey[1], u2 = X * ex[2] + Y * ey[2];
      const An0 = A[0] * N[0] + A[1] * N[1] + A[2] * N[2], An1 = A[3] * N[0] + A[4] * N[1] + A[5] * N[2], An2 = A[6] * N[0] + A[7] * N[1] + A[8] * N[2];
      const Au0 = A[0] * u0 + A[1] * u1 + A[2] * u2, Au1 = A[3] * u0 + A[4] * u1 + A[5] * u2, Au2 = A[6] * u0 + A[7] * u1 + A[8] * u2;
      const qa = N[0] * An0 + N[1] * An1 + N[2] * An2, qb = b[0] * N[0] + b[1] * N[1] + b[2] * N[2] + 2 * (u0 * An0 + u1 * An1 + u2 * An2), qc = b[0] * u0 + b[1] * u1 + b[2] * u2 + u0 * Au0 + u1 * Au1 + u2 * Au2;
      const disc = qb * qb - 4 * qa * qc; if (disc < 0) continue;
      const z = 2 * qc / (-qb - Math.sign(qb) * Math.sqrt(disc));
      x[0] = u0 + z * N[0]; x[1] = u1 + z * N[1]; x[2] = u2 + z * N[2];
      let g0 = b[0] + 2 * (A[0] * x[0] + A[1] * x[1] + A[2] * x[2]), g1 = b[1] + 2 * (A[3] * x[0] + A[4] * x[1] + A[5] * x[2]), g2 = b[2] + 2 * (A[6] * x[0] + A[7] * x[1] + A[8] * x[2]); const gl = Math.hypot(g0, g1, g2); g0 /= gl; g1 /= gl; g2 /= gl;
      const cn = Math.abs(g0 * N[0] + g1 * N[1] + g2 * N[2]), px = P[0] + x[0], py = P[1] + x[1], pz = P[2] + x[2];
      // filament skin point and normal (axis +x)
      const an = 2 * Math.PI * Q[5 * i + 2]; let sx, sy, sz, n0, n1, n2;
      if (Q[5 * i + 4] < pS) { sx = (Q[5 * i + 3] - 0.5) * ls; n0 = 0; n1 = Math.cos(an); n2 = Math.sin(an); sy = rs * n1; sz = rs * n2; } else { const e = Q[5 * i + 4] < pS + (1 - pS) / 2 ? -1 : 1, r = rs * Math.sqrt(Q[5 * i + 3]); sx = e * ls / 2; n0 = e; n1 = n2 = 0; sy = r * Math.cos(an); sz = r * Math.sin(an); }
      let d0 = px - C[0] - sx, d1 = py - C[1] - sy, d2 = pz - C[2] - sz; const r2 = d0 * d0 + d1 * d1 + d2 * d2, r = Math.sqrt(r2); d0 /= r; d1 /= r; d2 /= r;
      const cs = d0 * n0 + d1 * n1 + d2 * n2; if (cs <= 0) continue;
      const cg = d0 * g0 + d1 * g1 + d2 * g2, w = L * cs * Math.abs(cg) / r2 * J / cn * area / n * R; if (!(w > 0)) continue;
      const o0 = d0 - 2 * cg * g0, o1 = d1 - 2 * cg * g1, o2 = d2 - 2 * cg * g2;
      let hid = false; for (const k of caps) { const tt = (k.x - px) / o0; if (tt > 0 && Math.hypot(py + tt * o1 - k.y, pz + tt * o2 - k.z) < k.r) { hid = true; break; } }
      if (hid) continue;
      oh[m] = Math.atan2(-o1, o0) * R2D; ov[m] = Math.asin(o2) * R2D; ow[m] = w; m++;
    }
    return { n: m, h: oh, v: ov, w: ow };
  }
  function topOf(r, q) {        // the height with a share q of the image's light above it
    const NB = 1200, lo = -30, st = 0.05, H = new Float64Array(NB); let tot = 0;
    for (let i = 0; i < r.n; i++) { const j = Math.floor((r.v[i] - lo) / st); if (j >= 0 && j < NB) { H[j] += r.w[i]; tot += r.w[i]; } }
    let a = 0; for (let j = NB - 1; j >= 0; j--) { a += H[j]; if (a >= q * tot) return lo + (j + (a - q * tot) / Math.max(H[j], 1e-30)) * st; } return 0;
  }

  // ---------------------------------------------------------------- the score model: reads (h, v, coefficient, kernel) grouped into functionals
  const REACH = [['straightR', 100, 0.14], ['straightL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
    ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]];
  const KNOTS = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
  function reachF(d, full, tight) { const x = d / full; if (!(d > 0)) return 0.6; if (x >= 1) return 1.5 + (tight ? 0.3 : 0.15) * Math.log2(x); for (let i = 1; i < KNOTS.length; i++) if (x <= KNOTS[i][0]) { const [a, ya] = KNOTS[i - 1], [b, yb] = KNOTS[i]; return ya + (yb - ya) * (x - a) / (b - a); } return 0.6; }
  function makeModel(input, o) {
    const spec = input.spec, hv = (d) => RF.FarField.hvOf(d, spec.conv || 'A'), F = [];          // F[i] = [[h, v, c, kh, kv], ...]
    const add = (reads) => { F.push(reads); return F.length - 1; };
    const lamps = [[0, 0.7, 0.65], [0, -0.7, 0.65]];
    const luxReads = (p, face) => lamps.map((l) => { const d = V.sub(p, l), r2 = V.dot(d, d), r = Math.sqrt(r2), cos = face === 'up' ? -d[2] / r : V.dot(d, face) / r, a = hv(d); return [a[0], a[1], Math.max(0, cos) / r2, 0.2, 0.2]; });
    // reach
    const roads = REACH.map(([k, full, w]) => {
      const st = k.startsWith('straight'), R = parseInt(k, 10), sg = k.endsWith('L') ? 1 : -1, tight = !st && R <= 150, S = [];
      const near = k === 'straightL' ? 15 : 10, top = Math.min(full * (tight ? 1.45 : 1.3), st ? 200 : R * Math.PI / 2 - 1), n = 13;
      for (let j = 0; j < n; j++) {
        const s = near + (top - near) * Math.pow(j / (n - 1), 0.8); let e;
        if (st) e = [add(luxReads([s, k === 'straightR' ? -1.65 : 4.95, 0.25], [1, 0, 0]))];
        else { const a = s / R, t = [Math.cos(a), sg * Math.sin(a), 0]; e = [-1, 1].map((sd) => add(luxReads([R * Math.sin(a) - sd * 1.65 * t[1], sg * R * (1 - Math.cos(a)) + sd * 1.65 * t[0], 0.25], t))); }
        S.push({ s, e, F: reachF(s, full, tight) });
      }
      return { k, w, S, F0: 0.6 };
    });
    // lane lux
    const lane = []; for (let x = 10; x <= 100; x += 7.5) lane.push(add([-1.8, -0.9, 0, 0.9, 1.8].flatMap((y) => luxReads([x, y, 0], 'up').map((r) => { r[2] /= 5; return r; }))));
    // spec rows: read at the nominal place and re-aimed up / down (the 1/4 degree rule)
    const rows = [], kn = spec.kernel || 0.229, ir = spec.aim && spec.aim.itemReaim || 0, shifts = ir ? [[0, 0], [0, ir * 0.9], [0, -ir * 0.9]] : [[0, 0]];
    for (const it of spec.items) {
      if (it.kind !== 'point' && it.kind !== 'zone') continue;
      let pts = [[it.h, it.v]];
      if (it.kind === 'zone') { const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]), h0 = Math.min(...hs), h1 = Math.max(...hs), v0 = Math.min(...vs), v1 = Math.max(...vs), n = Math.max(3, Math.round((h1 - h0) / (it.max && h1 - h0 > 2.5 && v1 - v0 < 0.6 ? 0.45 : h1 - h0 <= 2.5 ? 0.5 : 2)) + 1); pts = []; for (const v of v1 - v0 > 0.6 ? [v0, (v0 + v1) / 2] : [(v0 + v1) / 2]) for (let i = 0; i < n; i++) pts.push([h0 + (h1 - h0) * i / (n - 1), v]); }
      rows.push({ name: it.name, min: it.min || 0, max: it.max || 0, sup: String(it.id || '').startsWith('sup-'), at: shifts.map(([dh, dv]) => pts.map(([h, v]) => add([[h + dh, v + dv, 1, kn, kn]]))) });
    }
    // the cut-off profile at the scan columns
    const g = spec.items.find((i) => i.kind === 'gradient'), lin = spec.items.find((i) => i.kind === 'linearity'), line = spec.aim && Number.isFinite(spec.aim.line) ? spec.aim.line : 0, cols = lin ? lin.hs : g ? [g.h] : [];
    const PV0 = line - 1.1, PN = 42, prof = cols.map((h) => Array.from({ length: PN }, (_, j) => add([[h, PV0 + 0.05 * j, 1, 0.25, 0.035]])));
    // sky: 2-10 U patches
    const sky = []; for (const v of [2.3, 2.9, 3.6, 4.5, 6, 8]) for (let h = -44; h <= 44; h += Math.abs(h) < 24 ? 1.6 : 2.4) sky.push(add([[h, v, 1, Math.abs(h) < 24 ? 0.8 : 1.2, v < 4 ? 0.3 : 0.6]]));
    // glare: veil at the oncoming driver over the approach (road-tests.js geometry, both cars on the same arc), flat bends and a dipping straight
    const glare = []; const kmh = 50;
    const road = (R, dip) => { const half = Math.abs(R) * Math.PI / 4, gm = dip * D2R / 2, st = 0.5, n = 1401, P = [[0, 0, 0]], H = [], G = []; for (let i = 0; i < n; i++) { const u = -350 + i * st; H.push(R ? Math.max(-half, Math.min(half, u)) / R : 0); G.push(Math.max(-gm, Math.min(gm, u / 500))); if (i) { const h = (H[i] + H[i - 1]) / 2, p = (G[i] + G[i - 1]) / 2, q = P[i - 1]; P.push([q[0] + st * Math.cos(p) * Math.cos(h), q[1] + st * Math.cos(p) * Math.sin(h), q[2] + st * Math.sin(p)]); } }
      return (u) => { const f = Math.max(0, Math.min(n - 1.001, (u + 350) / st)), i = Math.floor(f), k = f - i, h = H[i] * (1 - k) + H[i + 1] * k, p = G[i] * (1 - k) + G[i + 1] * k; return { p: [0, 1, 2].map((c) => P[i][c] * (1 - k) + P[i + 1][c] * k), T: [Math.cos(p) * Math.cos(h), Math.cos(p) * Math.sin(h), Math.sin(p)], L: [-Math.sin(h), Math.cos(h), 0], U: [-Math.sin(p) * Math.cos(h), -Math.sin(p) * Math.sin(h), Math.cos(p)] }; }; };
    const at = (q, f, l, u) => [0, 1, 2].map((k) => q.p[k] + f * q.T[k] + l * q.L[k] + u * q.U[k]);
    const CW = { 0: 1, 500: 1, 250: 0.9, 150: 0.75, 50: 0.4 };
    for (const [R, dip, mt] of [[0, 0, 0], [500, 0, 0], [-500, 0, 0], [250, 0, 0], [-250, 0, 0], [150, 0, 0], [-150, 0, 0], [50, 0, 0], [-50, 0, 0], [50, 0, 30], [50, 0, -30], [50, 5, 0]]) {
      const rd = road(R, dip), vel = Math.min(kmh / 3.6, R ? Math.sqrt(0.3 * 9.81 * Math.abs(R)) : Infinity), T = [];
      for (let gap = 400; gap > 7; gap *= 0.875) {
        const me = rd(mt - gap / 2), it = rd(mt + gap / 2), eye = at(me, ...EYE), look = V.sub(at(rd(mt - gap / 2 + 40), 0, EYE[1], EYE[2]), eye), gaze = V.norm(look), reads = [];
        for (const bb of GL) {
          const lamp = at(it, 0, LANE + bb, GZ), v = V.sub(eye, lamp), fwd = -V.dot(v, it.T); if (!(fwd > 0)) continue;
          const a = hv([fwd, -V.dot(v, it.L), V.dot(v, it.U)]), r = V.len(v), dir = V.mul(v, -1 / r), c = V.dot(dir, me.T); if (c <= 0) continue;
          let hid = false; for (let k = 1; k < 12 && !hid; k++) { const w = k / 12; if (rd(mt - gap / 2 + gap * w).p[2] > eye[2] * (1 - w) + lamp[2] * w) hid = true; }
          if (!hid) { const th = Math.max(1, Math.acos(Math.min(1, V.dot(gaze, dir))) * R2D); reads.push([a[0], a[1], 10 * c / (r * r * th * th), 0.2, 0.2]); }
        }
        T.push({ gap, i: add(reads) });
      }
      for (let i = 0; i < T.length; i++) { const hi = i ? (T[i - 1].gap + T[i].gap) / 2 : 500, lo = i + 1 < T.length ? (T[i + 1].gap + T[i].gap) / 2 : 6; T[i].dt = (hi - lo) / (2 * vel); }
      glare.push({ T, w: CW[Math.abs(R)] * (dip === 10 ? 0.4 : dip ? 0.7 : 1), free: 1, n: R + '/' + dip + '/' + mt });
    }
    // crests, the speed bump and two cars waiting at a crossing (road-tests.js car() / seen()): height profiles z(x), pitch from the axles
    { const crest = (A) => { const g = A / 2 * D2R, x1 = 500 * g; return (x) => { const a = Math.abs(x); return a < x1 ? -a * a / 1000 : -x1 * x1 / 1000 - g * (a - x1); }; }, crown = (x) => -Math.min(Math.abs(x), 20) * 0.02, bump = (x) => (Math.abs(x) < 1.85 ? 0.08 * Math.cos(Math.PI * x / 3.7) ** 2 : 0);
      const car = (z, x, dir) => { const f = x - dir * 0.9, r = f - dir * 2.7, zf = z(f), p = Math.atan2(zf - z(r), 2.7); return { x, z: zf + 0.9 * Math.sin(p), p, dir }; };
      const seen = (z, me, it) => { const c = Math.cos(me.p), s = Math.sin(me.p), ex = me.x + me.dir * (EYE[0] * c - EYE[2] * s), ez = me.z + EYE[0] * s + EYE[2] * c, out = [];
        for (const b of GL) { const lx = it.x - it.dir * GZ * Math.sin(it.p), lz = it.z + GZ * Math.cos(it.p), dx = (ex - lx) * it.dir, dz = ez - lz, lat = LANE + b - EYE[1], fwd = dx * Math.cos(it.p) + dz * Math.sin(it.p), up = -dx * Math.sin(it.p) + dz * Math.cos(it.p); if (!(fwd > 0)) continue;
          let hid = false; for (let k = 1; k < 40 && !hid; k++) { const w = k / 40; if (z(lx + (ex - lx) * w) > lz + (ez - lz) * w) hid = true; } if (hid) continue;
          const a = hv([fwd, lat, up]), r = Math.hypot(dx, lat, dz), fx = (lx - ex) * me.dir, d0 = (fx * c + (lz - ez) * s) / r, th = Math.max(1, Math.acos(Math.min(1, d0)) * R2D); if (d0 > 0) out.push([a[0], a[1], 10 * d0 / (r * r * th * th), 0.2, 0.2]); } return out; };
      for (const [z, free, ms] of [[crest(1), 18.89, [-15, 0, 15, 30]], [crest(2), 12.625, [0, 15, 30]], [bump, 5.195, [0, 5, 15]]]) for (const m of ms) { const T = []; for (let g = 98; g > 3; g -= g > 50 ? 5 : 3) T.push({ i: add(seen(z, car(z, m - g, 1), car(z, m + g, -1))), dt: (g > 50 ? 5 : 3) / (40 / 3.6) }); glare.push({ T, w: 1, free, n: 'hill' + free + '/' + m }); }
      for (const [z, free] of [[() => 0, 3.8], [crown, 14.965]]) glare.push({ T: [{ i: add(seen(z, car(z, -11, 1), car(z, 11, -1))), dt: 60 }], w: 1 / 6, free, n: 'wait' + free }); }
    // lumens: [h0, h1, v0, v1]
    const lm = [[-45, 45, -10, 2], [-30, 30, -15, 5], [-30, 30, -15, -4]].map((b) => { F.push({ lm: b }); return F.length - 1; });
    const M = F.length;
    // flatten
    const RH = [], RV = [], RC = [], KH = [], KV = [], start = [0]; const lms = [];
    F.forEach((f, i) => { if (f.lm) lms.push([i, f.lm]); else for (const [h, v, c, kh, kv] of f) { RH.push(h); RV.push(v); RC.push(c); KH.push(kh); KV.push(kv); } start.push(RH.length); });

    // a candidate's vector: rays shifted by dv, read through a local summed-area table
    const HB = 0.1, VB = 0.05;
    let sat = new Float64Array(1);
    function table(r) {
      let h0 = 1e9, h1 = -1e9, v0 = 1e9, v1 = -1e9; for (let i = 0; i < r.n; i++) { if (Math.abs(r.h[i]) > 45 || r.v[i] < -25 || r.v[i] > 25) continue; h0 = Math.min(h0, r.h[i]); h1 = Math.max(h1, r.h[i]); v0 = Math.min(v0, r.v[i]); v1 = Math.max(v1, r.v[i]); }
      if (h1 < h0) return null;
      h0 = Math.floor(h0 / HB) * HB; v0 = Math.floor(v0 / VB) * VB; const nh = Math.ceil((h1 - h0) / HB + 1e-6) + 1, nv = Math.ceil((v1 - v0) / VB + 1e-6) + 1, W = nh + 1, n = W * (nv + 1);
      if (sat.length < n) sat = new Float64Array(n); else sat.fill(0, 0, n);
      for (let i = 0; i < r.n; i++) { if (Math.abs(r.h[i]) > 45 || r.v[i] < -25 || r.v[i] > 25) continue; const a = Math.floor((r.h[i] - h0) / HB), b = Math.floor((r.v[i] - v0) / VB); sat[(b + 1) * W + a + 1] += r.w[i]; }
      for (let j = 1; j <= nv; j++) { let row = 0; for (let i = 1; i <= nh; i++) { row += sat[j * W + i]; sat[j * W + i] = sat[(j - 1) * W + i] + row; } }
      return { h0, v0, nh, nv, W };
    }
    // the integral up to (x, y) in bin units, bilinear
    function cum(T, x, y) { if (x <= 0 || y <= 0) return 0; if (x > T.nh) x = T.nh; if (y > T.nv) y = T.nv; const i = Math.min(T.nh - 1, Math.floor(x)), j = Math.min(T.nv - 1, Math.floor(y)), a = x - i, b = y - j, k = j * T.W + i; return (1 - b) * ((1 - a) * sat[k] + a * sat[k + 1]) + b * ((1 - a) * sat[k + T.W] + a * sat[k + T.W + 1]); }
    // a.w / a.u: the image's own spread sets the least read box (an image spread over 24 deg has no detail at 0.2 deg, only shot noise)
    function vec(T, dv, out, off, a) {
      const bh = 0.3 + 0.08 * a.w, bv = 0.045 + 0.12 * (a.u || 0);
      const v0 = T.v0 + dv, h0 = T.h0, h1 = h0 + T.nh * HB, v1 = v0 + T.nv * VB;
      for (let m = 0; m < M; m++) {
        let t = 0;
        for (let q = start[m]; q < start[m + 1]; q++) {
          const h = RH[q], v = RV[q], kh = Math.max(KH[q], bh), kv = Math.max(KV[q], bv); if (h + kh <= h0 || h - kh >= h1 || v + kv <= v0 || v - kv >= v1) continue;
          const xa = (h - kh - h0) / HB, xb = (h + kh - h0) / HB, ya = (v - kv - v0) / VB, yb = (v + kv - v0) / VB;
          t += RC[q] * (cum(T, xb, yb) - cum(T, xa, yb) - cum(T, xb, ya) + cum(T, xa, ya)) / (4 * kh * kv * D2R * D2R * Math.cos(v * D2R));
        }
        out[off + m] = t;
      }
      for (const [m, b] of lms) { const xa = (b[0] - h0) / HB, xb = (b[1] - h0) / HB, ya = (b[2] - v0) / VB, yb = (b[3] - v0) / VB; out[off + m] = cum(T, xb, yb) - cum(T, xa, yb) - cum(T, xb, ya) + cum(T, xa, ya); }
    }

    // ---- the score of a sum vector
    const P0 = input.source.power, base = 5;
    // the judge's finder in small (js/spec.js humpEdge): log profile smoothed by 0.05 deg, the steepest 0.1 deg step with darkness above it, the middle of its hump
    const ey = new Float64Array(PN), es = new Float64Array(PN), SW = [1, Math.exp(-0.5), Math.exp(-2), Math.exp(-4.5)];
    function edgeOf(s, col) {
      let top = 0; for (let j = 0; j < PN; j++) { const x = s[col[j]]; if (x > top) top = x; ey[j] = Math.log10(Math.max(x, 5)); }
      for (let j = 0; j < PN; j++) { let a = ey[j], w = 1; for (let k = 1; k < 4; k++) { if (j >= k) { a += SW[k] * ey[j - k]; w += SW[k]; } if (j + k < PN) { a += SW[k] * ey[j + k]; w += SW[k]; } } es[j] = a / w; }
      const lt = Math.log10(Math.max(0.02 * top, 1)), la = Math.log10(0.25), G = (j) => (j >= 0 && j + 2 < PN ? es[j] - es[j + 2] : -1); let b = -1, gb = 0, sup = -9; const S2 = new Float64Array(PN + 1).fill(-9); for (let j = PN - 1; j >= 0; j--) S2[j] = sup = Math.max(sup, es[j]);
      for (let j = 0; j + 2 < PN; j++) { const g = G(j); if (g > gb && es[j] >= lt && S2[Math.min(PN, j + 12)] <= la + es[j]) { gb = g; b = j; } }
      if (b < 0) return { v: 0.5, g: 0 };
      const hp = gb / 2, walk = (d) => { let e = b, miss = 0; for (let k = b + d; k >= 0 && k + 2 < PN; k += d) { if (G(k) >= hp) { e = k; miss = 0; } else if (++miss > 2) break; } const g0 = G(e), g1 = G(e + d); return g1 > -1 && g0 > g1 ? e + d * (g0 - hp) / (g0 - g1) : e + d * 0.5; };
      return { v: PV0 + 0.05 * (walk(-1) + walk(1)) / 2 + 0.05 - line, g: ey[b] - ey[b + 2] };
    }
    function score(s, sharp, detail) {
      let reach = 0; const pw = sharp || 2;
      for (const r of roads) { let c = r.F0, prev = r.F0, m = 1; for (const q of r.S) { let e = s[q.e[0]]; if (q.e.length > 1 && s[q.e[1]] < e) e = s[q.e[1]]; e /= 5 * o.reachMargin; if (e < 1) m = Math.min(m, Math.pow(Math.max(e, 0), pw)); c += m * (q.F - prev); prev = q.F; } reach += r.w * c; }
      let mx = 0, mn = 1e9; for (const i of lane) { mx = Math.max(mx, s[i]); mn = Math.min(mn, s[i]); } const uL = mx < 0.01 ? 5 : Math.log10(mx / Math.max(mn, 0.001)), uni = Math.max(-0.1, Math.min(0.25, 0.25 * (2.5 - uL) / 2.5));
      const share = s[lm[2]] / Math.max(1e-9, s[lm[1]]), b4 = share <= 0.05 ? 0.1 : share <= 0.15 ? 0.1 * (0.15 - share) / 0.1 : -0.25 * (share - 0.15) / 0.85, otf = 0.7 + 2 / 3 * s[lm[0]] / P0;
      let pen = 0; const bad = []; const mg = Math.log(o.rowMargin), mx1 = Math.log(o.maxMargin);
      for (const r of rows) { let best = 1e9; for (const A of r.at) { let x = 0, sm = 0; for (const i of A) { const v = Math.max(s[i], 1); let y = 0; if (r.min) y = Math.log(r.min * o.rowMargin / v) / mg; if (r.max) y = Math.max(y, Math.log(v * o.maxMargin / r.max) / mx1); if (y > 0) { sm += y; if (y > x) x = y; } } x += 0.1 * (sm - x); if (x < best) best = x; if (best <= 0) break; } if (best > 0) { pen += (r.sup ? 0.1 : 0.2) * (best < 1 ? best : 1 + 0.6 * (best - 1)); if (detail) bad.push(r.name + ' ' + best.toFixed(2)); } }
      let cutPen = 0; const ed = prof.map((c) => edgeOf(s, c)); if (ed.length) { const mid = ed[(ed.length - 1) / 2]; cutPen += 4 * Math.max(0, Math.abs(mid.v) - 0.015) + 1.5 * Math.max(0, o.gMin - mid.g); for (const e of ed) cutPen += 2 * Math.max(0, Math.abs(e.v - mid.v) - 0.05);
        const jl = Math.round((line - PV0) / 0.05); for (const c of prof) { let a = 0, b = 0; for (let k = -2; k <= 2; k++) { a += s[c[jl - 4 + k]]; b += s[c[jl + 5 + k]]; } cutPen += 0.5 * Math.max(0, o.cMin - Math.log10(Math.max(a, 1) / Math.max(b, 1))); } }
      let sk = 0; for (const i of sky) sk = Math.max(sk, s[i]); const skyP = Math.min(0.25, 0.05 * Math.max(0, Math.log2(Math.max(sk, 1) / 500)));
      const raw = detail ? {} : null, ds = glare.map((q) => { let d = 0, last = 0; for (const t of q.T) { last = Math.log2(1 + s[t.i] / base); d += last * t.dt; } if (raw) raw[q.n] = +(d + 2.5 * last).toFixed(1); return q.w * Math.max(0, d + 2.5 * last - q.free); }).sort((a, b) => b - a), dose = (ds[0] + ds[1] + ds[2]) / 3;
      const J = reach * (1 + uni + b4) * otf * Math.exp(-pen) * Math.exp(-cutPen) * (1 - skyP) * Math.max(0.05, 1 - 0.04 * dose);
      return detail ? { J, reach, uni, b4, otf, pen, bad, cutPen, ed, sk, dose: 1 + dose, raw } : J;
    }
    return { M, vec, table, score };
  }

  // the bulb shade: an absorbing disc just ahead of the bulb's black top, wide enough to hide the bare filament up to o.shade degrees off axis (the direct
  // light adds ~100 cd where the 10U-90U row allows 125).  null if it does not fit.
  function shadeOf(input, o) {
    const S = input.source.pos, src = input.source; if (!(o.shade > 0)) return null;
    const x = Math.max((input.envelope.keepOut || 0) + 1, 6, ...(input.fixed || []).filter((s) => s.type === 'plane').map((s) => s.P[0] - S[0] + 1)), r = src.radius + Math.tan(o.shade * D2R) * (x + src.length / 2);
    const P = [S[0] + x, S[1], S[2]]; for (let a = 0; a < 6.3; a += 0.3) if (!RF.Geo.envInside(input.envelope, [P[0], P[1] + r * Math.cos(a), P[2] + r * Math.sin(a)], -1e-3)) return null;
    return { type: 'plane', id: 'shade', P, n: [-1, 0, 0], clip: { kind: 'disc', r }, optics: { interaction: 'absorb' } };
  }
  // ---------------------------------------------------------------- the search
  function design(input, o) {
    const shade = shadeOf(input, o); if (shade) o = Object.assign({}, o, { rin: Math.max(o.rin, shade.clip.r) });
    const src = input.source, S = src.pos, R = input.limits.reflectivity, tiles = makeTiles(input, o), md = makeModel(input, o), M = md.M;
    const caps = (input.fixed || []).concat(shade ? [shade] : []).filter((s) => s.type === 'plane' && s.clip && s.clip.kind === 'disc' && Math.abs(s.n[0]) > 0.99).map((s) => ({ x: s.P[0], y: s.P[1], z: s.P[2], r: s.clip.r }));
    const n = o.rays, Q = qmc(20000), HS = o.hs, WS = o.ws, VS = o.vs, NC = HS.length * WS.length * VS.length + o.sky.length;
    const lib = tiles.map(() => new Float32Array(NC * M)), arg = tiles.map(() => new Array(NC));
    const image = (t, a, nr, q) => { const f = facetOf(t, S, a, R); return rays(f, src, q || Q, nr, caps); };
    tiles.forEach((t, ti) => {
      let c = 0;
      for (const h of HS) for (const w of WS) { const r = image(t, { h, v: -0.5, w }, n), T = md.table(r), top = topOf(r, o.topShare); for (const v of VS) { const dv = v - top; if (T) md.vec(T, dv, lib[ti], c * M, { w }); arg[ti][c++] = { h, v: -0.5 + dv, w, u: 0 }; } }
      for (const k of o.sky) { const r = image(t, k, n), T = md.table(r); if (T) md.vec(T, 0, lib[ti], c * M, k); arg[ti][c++] = Object.assign({}, k); }
    });
    // coordinate ascent from a plain start
    const sum = new Float64Array(M), tr = new Float64Array(M), N = tiles.length, pick = new Int32Array(N), rng = new RF.rng.Rng((input.seed | 0) * 7919 + 17);
    const put = (ti, c, k) => { const L = lib[ti], b = c * M; for (let m = 0; m < M; m++) sum[m] += k * L[b + m]; };
    tiles.forEach((t, i) => { pick[i] = HS.length * WS.length * VS.length > 40 ? (Math.floor(rng.next() * HS.length) * WS.length + 1) * VS.length + 4 : 0; put(i, pick[i], 1); });
    let cur = md.score(sum, 1); const order = tiles.map((_, i) => i);
    for (let it = 0; it < o.sweeps; it++) {
      const sharp = it < 3 ? 1 : it < 7 ? 2 : 4; cur = md.score(sum, sharp); let ch = 0;
      for (let i = N - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      for (const ti of order) {
        put(ti, pick[ti], -1); let b = -1, bJ = -1; const L = lib[ti];
        for (let c = 0; c < NC; c++) { const k = c * M; for (let m = 0; m < M; m++) tr[m] = sum[m] + L[k + m]; const J = md.score(tr, sharp); if (J > bJ + 1e-12) { bJ = J; b = c; } }
        if (b !== pick[ti]) ch++; pick[ti] = b; put(ti, b, 1); cur = bJ;
      }
      if (!ch && it > 7) break;
    }
    const J1 = cur, A = tiles.map((t, i) => arg[i][pick[i]]);
    // refine: fresh, finer images; moves in h, v, w
    const nf = o.raysFine; let vecs, Qi = Q;
    // every round draws fresh rays: a tuner that keeps one sample set learns that set's noise (the model then promised 1.9 where the trace gave 1.4)
    const resample = (n) => { Qi = qmc(n, [rng.next(), rng.next(), rng.next(), rng.next(), rng.next()]); vecs = tiles.map((t, i) => { const v = new Float32Array(M), T = md.table(image(t, A[i], n, Qi)); if (T) md.vec(T, 0, v, 0, A[i]); return v; }); sum.fill(0); vecs.forEach((v) => { for (let m = 0; m < M; m++) sum[m] += v[m]; }); cur = md.score(sum, 4); };
    const tv = new Float32Array(M); let step = 1;
    const round = (nr, q0) => {
      for (let i = N - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      for (const ti of order) {
        const a = A[ti], old = vecs[ti]; let best = cur, ba = null, bv = null;
        const tries = [[0, 0.08, 0], [0, -0.08, 0], [0, 0.3, 0], [0, -0.3, 0], [0.8, 0, 0], [-0.8, 0, 0], [2.5, 0, 0], [-2.5, 0, 0], [0, 0, 1.25], [0, 0, 0.8]]; let T = md.table(image(tiles[ti], a, nr, q0)), T0 = true;
        for (const [dh, dv, kw] of tries) {
          const q = { h: a.h + dh * step, v: a.v + dv * step, w: kw ? Math.max(0.3, a.w) * Math.pow(kw, step) : a.w, u: a.u }; if (Math.abs(q.h) > 30) continue;
          if (dh || kw || !T0) { T = md.table(image(tiles[ti], q, nr, q0)); T0 = !dh && !kw; } if (!T) continue; md.vec(T, T0 ? dv * step : 0, tv, 0, q); for (let m = 0; m < M; m++) tr[m] = sum[m] - old[m] + tv[m]; const J = md.score(tr, 4); if (J > best * (1 + 1e-6)) { best = J; ba = q; bv = tv.slice(); }
        }
        if (ba) { for (let m = 0; m < M; m++) sum[m] += bv[m] - old[m]; vecs[ti] = bv; A[ti] = ba; cur = best; }
      }
    };
    const hist = [], snaps = []; let bestA = null, bestJ = -1;
    for (let it = 0; it <= o.refine; it++) {
      resample(nf); hist.push(+cur.toFixed(2)); snaps.push(A.map((a) => Object.assign({}, a))); if (it === o.refine) break;
      round(nf, Qi);
      if (it >= 2) step *= 0.85;
    }
    // the finalists on one large common sample
    const QF = qmc(o.raysFinal, [0.31, 0.62, 0.17, 0.83, 0.44]), judge = (B) => { sum.fill(0); vecs = tiles.map((t, i) => { const v = new Float32Array(M), T = md.table(image(t, B[i], o.raysFinal, QF)); if (T) md.vec(T, 0, v, 0, B[i]); for (let m = 0; m < M; m++) sum[m] += v[m]; return v; }); return md.score(sum, 4); };
    hist.push('|'); for (const B of snaps.slice(-o.finalists)) { const J = judge(B); hist.push(+J.toFixed(2)); if (J > bestJ) { bestJ = J; bestA = B; } }
    bestA.forEach((a, i) => { A[i] = a; }); cur = judge(A);
    step = 0.5; for (let k = 0; k < o.polish; k++) { round(o.raysFinal, QF); hist.push('p' + cur.toFixed(2)); step *= 0.7; }
    const modelI = (h, v, kh, kv) => { let e = 0; tiles.forEach((t, i) => { const r = image(t, A[i], 20000); for (let q = 0; q < r.n; q++) if (Math.abs(r.h[q] - h) < kh && Math.abs(r.v[q] - v) < kv) e += r.w[q]; }); return e / (4 * kh * kv * D2R * D2R * Math.cos(v * D2R)); };
    return { hist, modelI, tiles, A, J1, J: cur, info: md.score(sum, 4, true), shade, surfaces: tiles.map((t, i) => facetOf(t, S, A[i], R)) };
  }

  // shrink a facet toward its centre until its real outline is inside the envelope and outside the bulb clearance
  function fit(surfaces, input) {
    const env = input.envelope, S = input.source.pos; let n = 0;
    for (const s of surfaces) for (let k = 0; k < 30; k++) {
      const G = RF.Geo.compile([s]); let ok = true; for (const poly of RF.Geo.outline(G, 0)) for (const p of poly) if (!RF.Geo.envInside(env, p, -1e-4) || V.dist(p, S) < (env.keepOut || 0) + 0.3) ok = false;
      if (ok) break; n++; s.clip.pts3 = s.clip.pts3.map((p) => V.add(s.P, V.mul(V.sub(p, s.P), 0.96)));
    }
    return n;
  }

  const DEF = { sectors: 20, rings: 5, rin: 5, shade: 27, margin: 1.2, fpow: 0.35, rays: 2500, raysFine: 16000, raysFinal: 60000, finalists: 9, polish: 3, topShare: 0.02, sweeps: 14, refine: 12, cMin: 0.8, reachMargin: 1.08, rowMargin: 1.45, maxMargin: 1.6, gMin: 0.35,
    hs: [-18, -12, -8, -5, -2.5, -0.5, 1.5, 3.5, 6, 9, 13, 18], ws: [0.01, 2, 5, 10], vs: [0.05, -0.05, -0.15, -0.3, -0.55, -1, -1.8],
    sky: [{ h: 0, v: 2.2, w: 12, u: 2.5 }, { h: 0, v: 2, w: 9, u: 2 }, { h: 1, v: 1.5, w: 6, u: 1.5 }, { h: 2, v: 1, w: 2, u: 1 }, { h: 0, v: 2.2, w: 16, u: 3 }] };
  const solver = {
    id: 'vor-mosaic', name: 'VOR mosaic (reflector low beam)', version: '1.0', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve(input, settings, tools) {
      if (!input.spec) throw new Error('vor-mosaic needs Spec mode');
      const o = Object.assign({}, DEF, (typeof globalThis !== 'undefined' && globalThis.VOR_OPTS) || {});
      const N = input.limits.maxFacets; if (o.sectors * o.rings > N) { o.rings = Math.max(2, Math.min(5, Math.round(Math.sqrt(N / 4)))); o.sectors = Math.max(4, 2 * Math.floor(N / o.rings / 2)); }
      const d = design(input, o); tools.progress(0.95); const cut = fit(d.surfaces, input);
      const note = 'J ' + d.J1.toFixed(3) + ' -> ' + d.J.toFixed(3) + ' | ' + JSON.stringify(d.info, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)) + ' | f ' + [...new Set(d.tiles.map((t) => t.f.toFixed(1)))].join(',') + ' | shrunk ' + cut + ' | rounds ' + d.hist.join(' ');
      const out = { surfaces: d.surfaces.concat(d.shade ? [d.shade] : []), notes: [note], needs: { bounces: 2 } };
      if (typeof globalThis !== 'undefined' && globalThis.VOR_OPTS) out.debug = d;   // dev probes only: it holds functions, which a worker cannot post
      return out;
    },
  };
  RF.Solvers.register(solver);
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
