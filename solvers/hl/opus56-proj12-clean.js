/* Flux headlamp bench: opus56-proj12-clean's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-proj12-clean--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* proj-fold: a halogen projector low beam for Flux (headlamp projector bench v1.2).
 * Layout: eight ellipsoidal mirror sectors around the bulb -> a curved cut-off plate in the focal surface -> one
 * aspheric (slightly anamorphic) lens. The plate below the edge is a weak filter: it feeds the overhead-sign light.
 * The solver carries its own small quasi-random tracer of exactly this layout (much faster than the general engine),
 * scores a design with the road model, and refines a start design with a seeded CMA-ES. Then the host's tracer checks it. */
(function (root) {
  'use strict';
  const RF = root.RF, V = RF.V, D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const N_GLASS = 1.59, TF = 0.96;
  const NS = 8;

  // ------------------------------------------------------------------ parameters (dimensionless)
  // name, start, step (initial CMA sigma), lo, hi
  const GLOB = [
    ['g', 0.88, 0.06, 0.12, 1.0],        // bowl vertex distance behind the filament / available
    ['xF', 0.52, 0.03, 0.25, 0.75],      // focal plane / front of the housing
    ['rim', 0.50, 0.05, 0.10, 0.92],     // rim of the bowl / focal plane
    ['rl', 0.80, 0.06, 0.40, 1.10],      // lens radius / d (also limited by the housing)
    ['C1', 0.25, 0.10, -0.8, 1.2],       // front face curvature x d
    ['k1', -1.0, 0.4, -20, 3],
    ['k2', -1.2, 0.3, -6, 1],
    ['def', 0.0, 0.006, -0.05, 0.05],    // edge distance error / d
    ['cx', 0.0, 0.08, -1.6, 0.9],        // extra horizontal curvature of the exit face x d (+ = less power)
    ['Rs', 0.8, 0.3, -1.0, 3.0],         // plate curvature x d (+ = the sides bend toward the lens)
    ['zt', 0.072, 0.006, 0.045, 0.16],   // upper stop height / d
    ['wt', 1.0, 0.12, 0.35, 1.7],        // angular width of the top and bottom sectors / 45 deg
    ['ws', 1.0, 0.12, 0.35, 1.7],        // of the side sectors
    ['T1', 0.018, 0.002, 0.0126, 0.05],  // light the plate lets through just below the edge (up to 1.4 deg up in the beam)
    ['T2', 0.018, 0.002, 0.0126, 0.06],  // next band, to 3 deg up
    ['T3', 0.018, 0.002, 0.0126, 0.06],  // the rest
    ['T4', 0.05, 0.03, 0.0126, 0.6],     // light passing above the upper stop (lands more than ~4 deg down)
    ['ze', 0.0, 0.0006, -0.004, 0.004],  // edge height / d
    ['Ls', 0.03, 0.04, 0, 0.5],          // length of the mirrored shelf behind the edge / d (folds light from the upper sectors over the edge)
  ];
  const FAC = [['y', 0.02], ['z', 0.012], ['dx', 0.08], ['s', 0.25]];
  const FLIM = { y: 0.35, z: 0.12, dx: 0.6, s: 6 };
  const NP = GLOB.length + NS * FAC.length;
  function startVec() {
    const u = GLOB.map((g) => g[1]);
    for (let j = 0; j < NS; j++) { const a = j * 45 * D2R; u.push(-0.02, 0.015 + (j % 4 === 2 ? 0.01 : 0), 0, 0); void a; }
    return u;
  }
  const stepVec = () => GLOB.map((g) => g[2]).concat(...Array.from({ length: NS }, () => FAC.map((f) => f[1])));
  function clampVec(u) {
    return u.map((x, i) => { if (i < GLOB.length) return Math.min(GLOB[i][4], Math.max(GLOB[i][3], x)); const k = FLIM[FAC[(i - GLOB.length) % 4][0]]; return Math.min(k, Math.max(-k, x)); });
  }

  // ------------------------------------------------------------------ the housing, relative to the bulb
  function housing(input) {
    const e = input.envelope, p = input.source.pos;
    const R = e.shape === 'box' ? Math.min(e.half[1], e.half[2]) : Math.min(e.half[1], e.half[2]);
    let cap = null;
    for (const s of input.fixed || []) if (s.type === 'plane' && s.clip && s.clip.kind === 'disc' && s.optics && s.optics.interaction === 'absorb') { const n = V.norm(s.n); cap = { n, d: V.dot(n, V.sub(s.P, p)), c: V.sub(s.P, p), r2: s.clip.r * s.clip.r }; }
    return { p, xb: e.center[0] - e.half[0] - p[0], xf: e.center[0] + e.half[0] - p[0], R, keep: e.keepOut || 0, cap, refl: input.limits.reflectivity, budget: input.limits.maxFacets };
  }

  const sag = (c, cz, S) => { const q = 1 - cz * S; return q > 0 ? S / (1 + Math.sqrt(q)) : NaN; };   // S = cx x^2 + cy y^2

  // ------------------------------------------------------------------ parameters -> geometry (bulb at the origin)
  function design(H, u) {
    const P = {}; GLOB.forEach((g, i) => { P[g[0]] = u[i]; });
    const n = N_GLASS, g = Math.max(H.keep + 1.2, (-H.xb - 0.8) * P.g), xF = P.xF * H.xf, Rb = H.R - 0.7;
    // lens: exit vertex against the front of the housing; the exit curvature follows from "the plate edge is in focus"
    let t = 0.3 * (H.xf - xF) * 0.5, xe = H.xf - 0.6, d = 0, c1 = 0, c2y = 0, c2x = 0, rl = 0, cz1 = 0, cz2 = 0;
    for (let it = 0; it < 40; it++) {
      const x1 = xe - t; d = x1 - xF; if (!(d > 5)) return null;
      rl = Math.min(H.R - 0.8, P.rl * d);
      c1 = P.C1 / d; const V1 = -1 / (d * (1 + P.def)) + (n - 1) * c1, V2 = V1 / (1 - (t / n) * V1);
      c2y = V2 / (n - 1); c2x = c2y + P.cx / d;
      const lim = 0.9 / (rl * rl), cm = Math.max(Math.abs(c2y), Math.abs(c2x));
      cz1 = (1 + P.k1) * c1; if (cz1 * c1 > lim) cz1 = lim / c1;
      cz2 = (1 + P.k2) * c2y; if (Math.abs(cz2) * cm > lim) cz2 = Math.sign(cz2) * lim / cm;
      const s1 = sag(c1, cz1, c1 * rl * rl), sa = sag(0, cz2, c2y * rl * rl), sb = sag(0, cz2, c2x * rl * rl);
      const t1 = Math.max(s1 - Math.min(sa, sb), 0) + 1.6, e1 = H.xf - 0.6 - Math.max(0, sa, sb);
      if (!(t1 < 0.8 * (H.xf - xF))) return null;
      if (Math.abs(t1 - t) + Math.abs(e1 - xe) < 1e-9) { t = t1; xe = e1; break; }
      t += 0.6 * (t1 - t); xe += 0.6 * (e1 - xe);
    }
    const x1 = xe - t; d = x1 - xF;
    const lens = { x1, x2: xe, rl, f1: [c1, c1, cz1], f2: [c2x, c2y, cz2] };
    // bowl
    const xr = P.rim * xF, wt = 45 * P.wt, ws = 45 * P.ws, sc = Math.min(1, 170 / (wt + ws)), a = ws * sc / 2, b = 90 - wt * sc / 2;
    const cuts = [-a, a, b, 180 - b, 180 - a, 180 + a, 180 + b, 360 - b].map((x) => x * D2R);   // sector j runs cuts[j] .. cuts[j+1]
    const A2 = (g + g + xF) / 2, C2 = xF / 2, B2 = Math.sqrt(A2 * A2 - C2 * C2);
    const facets = [];
    for (let j = 0; j < NS; j++) {
      const f = u.slice(GLOB.length + 4 * j, GLOB.length + 4 * j + 4), p0 = cuts[j], p1 = j < NS - 1 ? cuts[j + 1] : cuts[0] + 2 * Math.PI, ph = (p0 + p1) / 2;
      const th = 105 * D2R, ct = Math.cos(th), rho = (B2 * B2 / A2) / (1 - (C2 / A2) * ct), rr = rho * Math.sin(th);
      const Pj = [rho * ct, rr * Math.cos(ph), rr * Math.sin(ph)];
      const I = [xF + f[2] * d, f[0] * d, f[1] * d], di = V.dist(I, Pj);
      const q = RF.Geo.facetQuadric2(Pj, [0, 0, 0], I, [1 / di + f[3] / d / 4, 1 / di], [0, 1, 0]);
      facets.push({ j, P: Pj, I, vg: [1 / di + f[3] / d / 4, 1 / di], A: q.A, b: q.b, n: q.n, p0, p1, ph });
    }
    return { H, P, g, xF, d, lens, xr, Rb, rh: Math.min(6, 0.8 * g), facets, T: [P.T1, P.T2, P.T3, P.T4], plate: { c: Math.sign(P.Rs) * Math.min(Math.abs(P.Rs) / d, 0.6 * d / (H.R * H.R)), ze: P.ze * d, z1: 0.024 * d, z2: 0.052 * d, zt: P.zt * d, Rp: H.R - 1.2, Ls: P.Ls < 0.01 || H.budget < NS + 1 ? 0 : P.Ls * d } };
  }

  // ------------------------------------------------------------------ how sharply the lens images the plate edge (no ray noise)
  // from points y along the edge to an even grid over the lens: the mean square height error of the exit rays, deg^2, plus the mean exit H
  const PUP = []; for (let i = -5; i <= 5; i++) for (let j = 0; j <= 5; j++) if (i * i + j * j <= 30.3) PUP.push([i / 5.5, j / 5.5]);
  function edgeBlur(D, y0) {
    const { lens, plate, xF } = D, n = N_GLASS, [c1x, c1y, c1z] = lens.f1, [c2x, c2y, c2z] = lens.f2, x0 = xF + 0.5 * plate.c * y0 * y0, xL = lens.x1 + sag(0, c1z, c1x * lens.rl * lens.rl); let s2 = 0, sh = 0, m = 0;
    for (const [a, b] of PUP) {
      let dx = xL - x0, dy = a * lens.rl - y0, dz = b * lens.rl, L = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz); dx *= L; dy *= L; dz *= L;
      let t = (lens.x1 - x0) / dx, x = 0, y = 0, z = 0; for (let s = 0; s < 6; s++) { y = y0 + t * dy; z = t * dz; const S = c1x * y * y + c1y * z * z; x = lens.x1 + S / (1 + Math.sqrt(Math.max(0, 1 - c1z * S))); t = (x - x0) / dx; }
      let nx = 1 - c1z * (x - lens.x1), ny = -c1x * y, nz = -c1y * z; L = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= L; ny *= L; nz *= L;
      let ci = dx * nx + dy * ny + dz * nz, k = 1 - (1 - ci * ci) / (n * n), q = Math.sqrt(k) - ci / n; dx = dx / n + q * nx; dy = dy / n + q * ny; dz = dz / n + q * nz; const ox = x, oy = y, oz = z;
      t = (lens.x2 - ox) / dx; for (let s = 0; s < 6; s++) { y = oy + t * dy; z = oz + t * dz; const S = c2x * y * y + c2y * z * z; x = lens.x2 + S / (1 + Math.sqrt(Math.max(0, 1 - c2z * S))); t = (x - ox) / dx; }
      if (y * y + z * z > lens.rl * lens.rl) continue;
      nx = 1 - c2z * (x - lens.x2); ny = -c2x * y; nz = -c2y * z; L = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= L; ny *= L; nz *= L;
      ci = dx * nx + dy * ny + dz * nz; k = 1 - n * n * (1 - ci * ci); if (k < 0) continue; q = Math.sqrt(k) - n * ci; dx = n * dx + q * nx; dy = n * dy + q * ny; dz = n * dz + q * nz;
      const w = b ? 2 : 1, v = Math.asin(dz) * R2D; s2 += w * v * v; sh -= w * Math.atan2(dy, dx) * R2D; m += w;
    }
    return m ? [s2 / m, sh / m] : [9, 0];
  }

  const YS = [[0, 3], [0.04, 3], [0.08, 3], [0.14, 2], [0.2, 1], [0.27, 0.5]];
  const blurOf = (D) => YS.reduce((s, [y, w]) => s + w * Math.sqrt(edgeBlur(D, y * D.d)[0]), 0) / 12.5;   // deg
  // the lens shape and plate bend that image the edge best, everything else held
  function polishLens(H, u) {
    const ix = ['C1', 'k1', 'k2', 'def', 'Rs'].map((n) => GLOB.findIndex((g) => g[0] === n)), step = ix.map((i) => GLOB[i][2]), full = (q) => { const x = u.slice(); ix.forEach((i, k) => { x[i] = q[k]; }); return clampVec(x); };
    const f = (q) => { const D = design(H, full(q)); return D ? -blurOf(D) : -9; };
    let best = null; for (const q0 of [ix.map((i) => u[i]), [0.35, -2, -1.27, 0, 1.5], [0.4, -5, -1.35, -0.01, 1.8]]) { const b = cma(f, q0, step, { gens: 130, lambda: 12, seed: 3, sigma: 0.7, free: true }).best; if (!best || b.s > best.s + 1e-6) best = b; }
    return full(best.x);
  }

  // ------------------------------------------------------------------ geometry -> surfaces for the host
  function hull(p) {   // convex hull of [x, y, src]
    p = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = (q) => { const h = []; for (const x of q) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], x) <= 1e-9) h.pop(); h.push(x); } h.pop(); return h; };
    return half(p).concat(half(p.reverse()));
  }
  function surfaces(D) {
    const { H, lens, plate } = D, out = [], at = (x, y, z) => [x + H.p[0], y + H.p[1], z + H.p[2]], mv = (q) => at(q[0], q[1], q[2]), X = [1, 0, 0], Y = [0, 1, 0];
    const absorb = { interaction: 'absorb' }, glass = { interaction: 'refract', reflectivity: 0, ior: N_GLASS, iorFront: 1, fresnelT: TF, twoSided: false };
    for (const f of D.facets) {
      const hit = (th, ph) => { const d = [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)], t = RF.Geo.quadricRay(f.A, f.b, f.P, [0, 0, 0], d).filter((q) => q > 1e-6); return t.length ? V.mul(d, Math.min(...t)) : null; };
      const inside = (q) => q && Math.hypot(q[1], q[2]) <= D.Rb && q[0] <= D.xr, pts = [], ex = V.inPlane(f.n, Y), ey = V.cross(f.n, ex);
      for (let i = 0; i <= 12; i++) {
        const ph = f.p0 + (f.p1 - f.p0) * i / 12; let lo = 105 * D2R, hi = 0.15; for (let k = 0; k < 45; k++) { const m = (lo + hi) / 2; if (inside(hit(m, ph))) lo = m; else hi = m; } const rim = lo;
        lo = 105 * D2R; hi = Math.PI - 1e-6; for (let k = 0; k < 45; k++) { const m = (lo + hi) / 2, q = hit(m, ph); if (q && Math.hypot(q[1], q[2]) >= D.rh) lo = m; else hi = m; } const tip = lo;
        for (let k = 0; k <= 10; k++) { const q = hit(rim + (tip - rim) * k / 10, ph); if (q) { const w = V.sub(q, f.P); pts.push([V.dot(w, ex), V.dot(w, ey), q]); } }
      }
      out.push({ type: 'facet', id: 'mirror' + f.j, P: mv(f.P), S0: mv([0, 0, 0]), Z: mv(f.I), di: 2 / (f.vg[0] + f.vg[1]), vg: f.vg, ax: Y, flat: false, clip: { kind: 'poly', pts3: hull(pts).map((q) => mv(q[2])) }, optics: { interaction: 'reflect', reflectivity: H.refl } });
    }
    const band = (id, za, zb, optics) => {   // the part of the plate between heights za < zb, bounded by the disc Rp
      const p = [], R = plate.Rp, a0 = Math.asin(Math.max(-1, za / R)), a1 = Math.asin(Math.min(1, zb / R)); if (!(a1 > a0)) return;
      for (let i = 0; i <= 16; i++) { const a = a0 + (a1 - a0) * i / 16; p.push([R * Math.cos(a), R * Math.sin(a)]); } for (let i = 16; i >= 0; i--) { const a = a0 + (a1 - a0) * i / 16; p.push([-R * Math.cos(a), R * Math.sin(a)]); }
      const q = p.filter((s, i) => i === 0 || Math.hypot(s[0] - p[i - 1][0], s[1] - p[i - 1][1]) > 1e-6);
      out.push({ type: 'quad', id, P: at(D.xF, 0, Math.max(-R, Math.min(R, (za + zb) / 2))), n: [-1, 0, 0], ref: Y, curv: [-plate.c, 0, 0, 0], clip: { kind: 'poly', pts3: q.map((s) => at(D.xF, s[0], s[1])) }, optics });
    };
    const film = (T) => ({ interaction: 'refract', reflectivity: 0, ior: 1, iorFront: 1, fresnelT: T, twoSided: false }), { ze, z1, z2, zt, Rp } = plate;
    band('plate1', ze - z1, ze, film(D.T[0])); band('plate2', ze - z2, ze - z1, film(D.T[1])); band('plate3', -Rp, ze - z2, film(D.T[2])); band('stop', zt, Rp, film(D.T[3]));
    if (plate.Ls > 0) { const Y0 = Math.sqrt(Rp * Rp - ze * ze) - 0.01, p = [at(D.xF - plate.Ls, -Y0, ze), at(D.xF - plate.Ls, Y0, ze)]; for (let i = 0; i <= 24; i++) { const y = Y0 * (1 - i / 12); p.push(at(D.xF - 0.01 + Math.min(0, 0.5 * plate.c * y * y), y, ze)); } out.push({ type: 'plane', id: 'shelf', P: at(D.xF - plate.Ls / 2, 0, ze), n: [0, 0, 1], clip: { kind: 'poly', pts3: p }, optics: { interaction: 'reflect', reflectivity: H.refl } }); }
    const face = (id, x, c, front) => out.push({ type: 'quad', id, P: at(x, 0, 0), n: X, ref: Y, curv: [c[0], c[1], 0, c[2]], front, clip: { kind: 'disc', r: lens.rl }, optics: Object.assign({}, glass) });
    face('lens-in', lens.x1, lens.f1, -1); face('lens-out', lens.x2, lens.f2, 1);
    const r = lens.rl, s1 = [0, 1].map((k) => lens.x1 + sag(0, lens.f1[2], lens.f1[k] * r * r)), s2 = [0, 1].map((k) => lens.x2 + sag(0, lens.f2[2], lens.f2[k] * r * r)), x0 = Math.min(...s1), x9 = Math.max(...s2), Rs = H.R - 0.3;
    const rev = (id, z0, r0, z1, r1) => out.push({ type: 'rev', id, O: at(0, 0, 0), W: X, ref: Y, seg: { kind: 'line', z0, r0, z1, r1 }, front: 1, optics: Object.assign({ twoSided: true }, absorb) });
    rev('lens-edge', x0, r, x9, r); rev('lens-mount', x0, r + 0.01, x0, Rs); rev('tube', 0, Rs, x0, Rs);
    return out;
  }

  // ------------------------------------------------------------------ quasi-random rays from the filament
  function halton(i, b) { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; }
  // the bulbs a design meets while it is refined: the nominal one, and legal ones a little off (R37 tolerances)
  const BULBS = [null, null, [0, 0, 0.2, 0.12, 1.08], null, [0.13, 0.1, 0, -0.12, 0.93], null, [0, -0.08, -0.2, 0.1, 0.93], null, [-0.13, 0.08, 0.05, -0.12, 1.08], null];   // dy, dz, tilt over the length, dx, lumens
  function bulb(src, k) { const b = BULBS[k % BULBS.length]; if (!b) return src; const a = src.axis, L = src.length, ax = V.norm([a[0], a[1] + (Math.abs(a[1]) < 0.5 ? b[2] / L : 0), a[2] + b[2] / L]); return Object.assign({}, src, { off: [b[3], b[0], b[1]], axis: ax, power: src.power * b[4], radius: src.radius / Math.sqrt(b[4]), length: L / Math.sqrt(b[4]) }); }
  function makeRays(src, N, seed) {
    const B = [2, 3, 5, 7, 11], sh = B.map((_, k) => ((seed + 1) * [0.7548776662, 0.5698402910, 0.3819660113, 0.8191725134, 0.6710436067][k]) % 1);
    const S = RF.Source.makeSampler ? RF.Source.makeSampler(Object.assign({}, src, { pos: [0, 0, 0] })) : null;
    const O = new Float64Array(3 * N), D = new Float64Array(3 * N), o = [0, 0, 0], d = [0, 0, 0];
    for (let i = 0; i < N; i++) {
      const x = B.map((b, k) => Math.min(1 - 1e-12, (halton(i + 1, b) + sh[k]) % 1));
      RF.Source.sampleRay(S, x[0], x[1], x[2], x[3], x[4], o, d);
      const L = Math.hypot(d[0], d[1], d[2]);
      for (let k = 0; k < 3; k++) { O[3 * i + k] = o[k] + (src.off ? src.off[k] : 0); D[3 * i + k] = d[k] / L; }
    }
    return { N, O, D, e: src.power / N };
  }

  // ------------------------------------------------------------------ the tracer
  const HB = { h0: -46, v0: -14, sh: 0.2, sv: 0.05, nh: 460, nv: 520 };     // direction bins, v -14 .. 12
  const CL = 5;                                                            // 0 open, 1..3 plate bands, 4 above the upper stop
  function newHist() { return { E: new Float64Array(HB.nh * HB.nv), lm: new Float64Array(CL), lmAll: 0, lmB4: 0, lmUse: 0, hit: new Float64Array(NS) }; }   // lm: through each plate zone, before its film
  function trace(D, rays, hist) {
    const { H, lens, plate, facets, xr, Rb, rh, xF } = D, cap = H.cap, n = N_GLASS, TWO = 2 * Math.PI;
    const O = rays.O, Q = rays.D, e0 = rays.e * H.refl * TF * TF;
    const capped = (x, y, z, a, b, c) => { const m = cap.n, q = m[0] * a + m[1] * b + m[2] * c; if (q === 0) return false; const t = (cap.d - m[0] * x - m[1] * y - m[2] * z) / q; if (!(t > 1e-6)) return false; const X = x + t * a - cap.c[0], Y = y + t * b - cap.c[1], Z = z + t * c - cap.c[2]; return X * X + Y * Y + Z * Z < cap.r2; };
    const Tz = [1, D.T[0], D.T[1], D.T[2], D.T[3]], F = facets.map((f) => ({ a: f.A, b: f.b, P: f.P, p0: f.p0, p1: f.p1 }));
    const [c1x, c1y, c1z] = lens.f1, [c2x, c2y, c2z] = lens.f2, rl2 = lens.rl * lens.rl, Rb2 = Rb * Rb, rh2 = rh * rh, Rp2 = plate.Rp * plate.Rp;
    for (let i = 0; i < rays.N; i++) {
      const q = 3 * i; let ox = O[q], oy = O[q + 1], oz = O[q + 2], dx = Q[q], dy = Q[q + 1], dz = Q[q + 2], direct = false;
      if (cap && capped(ox, oy, oz, dx, dy, dz)) continue;
      // bowl: the nearest hit that lies in its own sector
      let tb = Infinity, kb = -1;
      const ph0 = Math.atan2(dz, dy);
      for (let k = 0; k < NS; k++) {
        const f = F[k]; let dp = Math.abs(ph0 - (f.p0 + f.p1) / 2) % TWO; if (dp > Math.PI) dp = TWO - dp; if (dp > (f.p1 - f.p0) / 2 + 0.5 && dy * dy + dz * dz > 0.09) continue;
        const X = ox - f.P[0], Y = oy - f.P[1], Z = oz - f.P[2], a = f.a, b = f.b;
        const ax = a[0] * dx + a[1] * dy + a[2] * dz, ay = a[3] * dx + a[4] * dy + a[5] * dz, az = a[6] * dx + a[7] * dy + a[8] * dz;
        const qa = ax * dx + ay * dy + az * dz, qb = 2 * (ax * X + ay * Y + az * Z) + b[0] * dx + b[1] * dy + b[2] * dz;
        const qc = X * (a[0] * X + a[1] * Y + a[2] * Z) + Y * (a[3] * X + a[4] * Y + a[5] * Z) + Z * (a[6] * X + a[7] * Y + a[8] * Z) + b[0] * X + b[1] * Y + b[2] * Z;
        const dd = qb * qb - 4 * qa * qc; if (!(dd >= 0)) continue;
        const w = -0.5 * (qb + (qb >= 0 ? 1 : -1) * Math.sqrt(dd)), r1 = w / qa, r2 = qc / w;
        for (let s = 0; s < 2; s++) {
          const t = s ? r2 : r1; if (!(t > 1e-6 && t < tb)) continue;
          const x = ox + t * dx, y = oy + t * dy, z = oz + t * dz, r = y * y + z * z;
          if (r > Rb2 || r < rh2 || x > xr) continue;
          let p = Math.atan2(z, y); while (p < f.p0) p += TWO; if (p >= f.p1) continue;
          tb = t; kb = k;
        }
      }
      if (kb >= 0) {
        const f = F[kb], a = f.a, b = f.b; ox += tb * dx; oy += tb * dy; oz += tb * dz; hist.hit[kb]++;
        const X = ox - f.P[0], Y = oy - f.P[1], Z = oz - f.P[2];
        let nx = 2 * (a[0] * X + a[1] * Y + a[2] * Z) + b[0], ny = 2 * (a[3] * X + a[4] * Y + a[5] * Z) + b[1], nz = 2 * (a[6] * X + a[7] * Y + a[8] * Z) + b[2];
        const L = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= L; ny *= L; nz *= L; const c = 2 * (dx * nx + dy * ny + dz * nz); dx -= c * nx; dy -= c * ny; dz -= c * nz;
        if (cap && capped(ox, oy, oz, dx, dy, dz)) continue;
      } else direct = true;
      if (!(dx > 0.02)) continue;
      // shelf z = ze, xF - Ls < x < edge: mirrored on top, black underneath
      let w = 1;
      if (plate.Ls > 0 && dz !== 0) { const t = (plate.ze - oz) / dz, x = ox + t * dx, y = oy + t * dy; if (t > 0 && x > xF - plate.Ls && x < xF + Math.min(0, 0.5 * plate.c * y * y) && y * y < Rp2) { if (dz > 0) continue; ox = x; oy = y; oz = plate.ze + 1e-9; dz = -dz; w = H.refl; } }
      // plate x = xF + c y^2 / 2
      let t = (xF - ox) / dx; for (let s = 0; s < 4; s++) { const y = oy + t * dy; t = (xF + 0.5 * plate.c * y * y - ox) / dx; }
      let y = oy + t * dy, z = oz + t * dz; if (!(t > 0) || y * y + z * z > Rp2) continue;
      const cl = z >= plate.ze ? (z <= plate.zt ? 0 : 4) : z > plate.ze - plate.z1 ? 1 : z > plate.ze - plate.z2 ? 2 : 3;
      // lens front
      t = (lens.x1 - ox) / dx; let x = 0;
      for (let s = 0; s < 5; s++) { y = oy + t * dy; z = oz + t * dz; const S = c1x * y * y + c1y * z * z; x = lens.x1 + S / (1 + Math.sqrt(Math.max(0, 1 - c1z * S))); t = (x - ox) / dx; }
      y = oy + t * dy; z = oz + t * dz; if (y * y + z * z > rl2) continue;
      let X = ox + t * dx - lens.x1, nx = 1 - c1z * X, ny = -c1x * y, nz = -c1y * z, L = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= L; ny *= L; nz *= L;
      let ci = dx * nx + dy * ny + dz * nz, eta = 1 / n, k = 1 - eta * eta * (1 - ci * ci), m = Math.sqrt(k) - eta * ci;
      dx = eta * dx + m * nx; dy = eta * dy + m * ny; dz = eta * dz + m * nz; ox = X + lens.x1; oy = y; oz = z;
      t = (lens.x2 - ox) / dx;
      for (let s = 0; s < 6; s++) { y = oy + t * dy; z = oz + t * dz; const S = c2x * y * y + c2y * z * z; x = lens.x2 + S / (1 + Math.sqrt(Math.max(0, 1 - c2z * S))); t = (x - ox) / dx; }
      y = oy + t * dy; z = oz + t * dz; if (y * y + z * z > rl2) continue;
      X = ox + t * dx - lens.x2; nx = 1 - c2z * X; ny = -c2x * y; nz = -c2y * z; L = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= L; ny *= L; nz *= L;
      ci = dx * nx + dy * ny + dz * nz; k = 1 - n * n * (1 - ci * ci); if (k < 0) continue; m = Math.sqrt(k) - n * ci;
      dx = n * dx + m * nx; dy = n * dy + m * ny; dz = n * dz + m * nz;
      const eo = w * (direct ? e0 / H.refl : e0), e = eo * Tz[cl], h = -Math.atan2(dy, dx) * R2D, v = Math.asin(Math.max(-1, Math.min(1, dz))) * R2D;
      hist.lm[cl] += eo; hist.lmAll += e; if (v < -4) hist.lmB4 += e; if (v <= 2 && Math.abs(h) <= 45) hist.lmUse += e;
      const ih = Math.floor((h - HB.h0) / HB.sh), iv = Math.floor((v - HB.v0) / HB.sv); if (ih >= 0 && ih < HB.nh && iv >= 0 && iv < HB.nv) hist.E[iv * HB.nh + ih] += e;
    }
    return hist;
  }

  // ------------------------------------------------------------------ the beam map: I(h, v) as box means, cd
  function beam(hist) {
    const { nh, nv } = HB, w = nh + 1, S = new Float64Array(w * (nv + 1)), E = hist.E;
    for (let j = 0; j < nv; j++) { let row = 0; for (let i = 0; i < nh; i++) { row += E[j * nh + i]; S[(j + 1) * w + i + 1] = S[j * w + i + 1] + row; } }
    const I = (h, v, kh, kv) => {   // mean over (h +- kh) x (v +- kv), fractional bins
      const at = (x, y) => { x = Math.max(0, Math.min(nh, x)); y = Math.max(0, Math.min(nv, y)); const i = Math.min(nh - 1, Math.floor(x)), j = Math.min(nv - 1, Math.floor(y)), fx = x - i, fy = y - j, o = j * w + i; return (S[o] * (1 - fx) + S[o + 1] * fx) * (1 - fy) + (S[o + w] * (1 - fx) + S[o + w + 1] * fx) * fy; };
      const x0 = (h - kh - HB.h0) / HB.sh, x1 = (h + kh - HB.h0) / HB.sh, y0 = (v - kv - HB.v0) / HB.sv, y1 = (v + kv - HB.v0) / HB.sv;
      return (at(x1, y1) - at(x0, y1) - at(x1, y0) + at(x0, y0)) / (4 * kh * kv * D2R * D2R * Math.cos(v * D2R));
    };
    return { I, lmAll: hist.lmAll, lmB4: hist.lmB4, lmUse: hist.lmUse };
  }

  // ------------------------------------------------------------------ the road: 5 lux reach (as tools/road-tests.js), precomputed directions
  const REACH = [['straightR', 100, 0.14], ['straightL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
    ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]];
  const KNOTS = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
  function reachF(d, full, tight) { const x = d / full; if (!(d > 0)) return 0.6; if (x >= 1) return 1.5 + (tight ? 0.30 : 0.15) * Math.log2(x); for (let i = 1; i < KNOTS.length; i++) if (x <= KNOTS[i][0]) { const [a, ya] = KNOTS[i - 1], [b, yb] = KNOTS[i]; return ya + (yb - ya) * (x - a) / (b - a); } return 1.5; }
  const LAMP = [[0, 0.7, 0.65], [0, -0.7, 0.65]];
  function sensor(p, face) { return LAMP.map((L) => { const d = [p[0] - L[0], p[1] - L[1], p[2] - L[2]], r2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], r = Math.sqrt(r2), c = face === 'up' ? -d[2] / r : (d[0] * face[0] + d[1] * face[1]) / r; return [-Math.atan2(d[1], d[0]) * R2D, Math.asin(d[2] / r) * R2D, Math.max(0, c) / r2]; }); }
  const LINES = REACH.map(([k, full, w]) => {
    const st = 1, sides = [];
    if (k[0] === 's') { const y = k === 'straightR' ? -1.65 : 4.95, x0 = k === 'straightR' ? 10 : 15, a = []; for (let x = x0; x <= 200; x += st) a.push([x, sensor([x, y, 0.25], [1, 0])]); sides.push(a); }
    else { const R = parseInt(k, 10), sg = k.slice(-1) === 'L' ? 1 : -1; for (const sd of [-1, 1]) { const a = []; for (let s = 10; s <= 200 && s < R * Math.PI / 2; s += st) { const q = s / R, t = [Math.cos(q), sg * Math.sin(q)]; a.push([s, sensor([R * Math.sin(q) - sd * 1.65 * t[1], sg * R * (1 - Math.cos(q)) + sd * 1.65 * t[0], 0.25], t)]); } sides.push(a); } }
    return { k, full, w, tight: k[0] !== 's' && parseInt(k, 10) <= 150, sides };
  });
  const LANE = Array.from({ length: 19 }, (_, i) => { const x = 10 + 5 * i; return Array.from({ length: 10 }, (_, j) => sensor([x, -1.8 + 3.6 * (j + 0.5) / 10, 0], 'up')); });

  function reachOf(I, kh) {
    const lux = (q) => q[0][2] * I(q[0][0], q[0][1], kh, 0.2) + q[1][2] * I(q[1][0], q[1][1], kh, 0.2), d = {}; let mult = 0;
    for (const L of LINES) {
      let best = Infinity;
      for (const a of L.sides) {
        let pe = lux(a[0][1]), s = 0; if (pe < 5) { s = 10 * Math.max(0, pe / 5) * 0.5; } else { s = a[a.length - 1][0]; for (let i = 1; i < a.length; i++) { const e = lux(a[i][1]); if (e < 5) { s = a[i - 1][0] + Math.log(pe / 5) / Math.log(pe / Math.max(e, 1e-3)); break; } pe = e; } }
        best = Math.min(best, s);
      }
      d[L.k] = best; mult += L.w * reachF(best, L.full, L.tight);
    }
    return { d, mult };
  }

  // ------------------------------------------------------------------ glare: tools/road-tests.js with every direction precomputed
  // (the situations do not depend on the lamp) and a coarser clock (0.12 s instead of 1/60 s; the eye model is an exact exponential)
  const GT = (() => {
    const EYE = [-2, 0.37, 1.2], LANE_W = 3.6, LAMPS = [-0.62, 0.62], LZ = 0.68, RV = 500, DT = 0.12, WB = 2.7, OVER = 0.9, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const REF = { 'crest 1': 18.89, 'crest 2': 12.625, 'speed bump': 5.195, 'wait flat': 3.8, 'wait 2% crown': 14.965 }, CW = { 0: 1, 500: 1, 250: 0.9, 150: 0.75, 50: 0.4 }, DW = { 0: 1, 5: 0.7, 10: 0.4 }, out = [];
    const veil = (cos) => 10 / Math.max(1, Math.acos(Math.max(-1, Math.min(1, cos))) * R2D) ** 2;
    const pack = (steps, dt, tail) => { const n = steps.length, a = new Float64Array(6 * n); steps.forEach((s, i) => s.forEach((q, k) => { a.set(q, 6 * i + 3 * k); })); return { n, a, dt, tail }; };   // per step, per lamp: h, v, veil per cd
    const makeRoad = (R, dip) => { const S = 420, st = 0.5, n = 2 * S / st + 1, P = new Float64Array(n * 3), Hh = new Float64Array(n), g = new Float64Array(n), half = Math.abs(R) * Math.PI / 4, gm = dip * D2R / 2;
      for (let i = 0; i < n; i++) { const u = -S + i * st; Hh[i] = R ? Math.max(-half, Math.min(half, u)) / R : 0; g[i] = Math.max(-gm, Math.min(gm, u / RV)); if (i) { const h = (Hh[i] + Hh[i - 1]) / 2, p = (g[i] + g[i - 1]) / 2; P[3 * i] = P[3 * i - 3] + st * Math.cos(p) * Math.cos(h); P[3 * i + 1] = P[3 * i - 2] + st * Math.cos(p) * Math.sin(h); P[3 * i + 2] = P[3 * i - 1] + st * Math.sin(p); } }
      return (u) => { const f = Math.max(0, Math.min(n - 1.001, (u + S) / st)), i = Math.floor(f), k = f - i, m = (A, w, o) => A[w * i + o] * (1 - k) + A[w * (i + 1) + o] * k, h = m(Hh, 1, 0), p = m(g, 1, 0); return { p: [m(P, 3, 0), m(P, 3, 1), m(P, 3, 2)], T: [Math.cos(p) * Math.cos(h), Math.cos(p) * Math.sin(h), Math.sin(p)], L: [-Math.sin(h), Math.cos(h), 0], U: [-Math.sin(p) * Math.cos(h), -Math.sin(p) * Math.sin(h), Math.cos(p)] }; }; };
    const at = (q, f, l, u) => [0, 1, 2].map((k) => q.p[k] + f * q.T[k] + l * q.L[k] + u * q.U[k]), hv = (f, l, u) => { const r = Math.hypot(f, l, u); return [-Math.atan2(l, f) * R2D, Math.asin(u / r) * R2D]; };
    for (const R of [0, 500, -500, 250, -250, 150, -150, 50, -50]) for (const dip of [0, 5, 10]) {
      const road = makeRoad(R, dip), Vv = Math.min(50 / 3.6, R ? Math.sqrt(0.3 * 9.81 * Math.abs(R)) : Infinity), runs = [];
      for (const meet of [-30, 0, 30]) { const steps = []; for (let t = 0; t <= 500 / (2 * Vv); t += DT) {
        const gap = 500 - 2 * Vv * t, me = road(meet - gap / 2), it = road(meet + gap / 2), eye = at(me, ...EYE), lk = V.sub(at(road(meet - gap / 2 + 40), 0, EYE[1], EYE[2]), eye), gz = V.norm(lk);
        steps.push(LAMPS.map((b) => { const lamp = at(it, 0, LANE_W + b, LZ), v = V.sub(eye, lamp), f = -dot(v, it.T); if (!(f > 0)) return [0, 0, 0]; const q = hv(f, -dot(v, it.L), dot(v, it.U)), r = Math.hypot(...v), dir = v.map((x) => -x / r), c = dot(dir, me.T); if (c <= 0) return [0, 0, 0];
          for (let k = 1; k < 12; k++) { const w = k / 12; if (road(meet - gap / 2 + gap * w).p[2] > eye[2] * (1 - w) + lamp[2] * w) return [0, 0, 0]; } return [q[0], q[1], veil(dot(gz, dir)) * c / (r * r)]; })); }
        runs.push(pack(steps, DT, 8)); }
      out.push({ k: (R ? Math.abs(R) + (R > 0 ? 'L' : 'R') : 'straight') + (dip ? ' dip ' + dip : ''), w: CW[Math.abs(R)] * DW[dip], free: 1, runs });
    }
    const crest = (A) => { const g = A / 2 * D2R, x1 = RV * g; return (x) => { const a = Math.abs(x); return a < x1 ? -a * a / (2 * RV) : -x1 * x1 / (2 * RV) - g * (a - x1); }; }, bump = (x) => (Math.abs(x) < 1.85 ? 0.08 * Math.cos(Math.PI * x / 3.7) ** 2 : 0), crown = (x) => -Math.min(Math.abs(x), 20) * 0.02;
    const car = (z, x, dir) => { const f = x - dir * OVER, r = f - dir * WB, zf = z(f), p = Math.atan2(zf - z(r), WB); return { x, z: zf + OVER * Math.sin(p), p, dir }; };
    const seen = (z, me, it) => { const c = Math.cos(me.p), s = Math.sin(me.p), ex = me.x + me.dir * (EYE[0] * c - EYE[2] * s), ez = me.z + EYE[0] * s + EYE[2] * c;
      return LAMPS.map((b) => { const lx = it.x - it.dir * LZ * Math.sin(it.p), lz = it.z + LZ * Math.cos(it.p), dx = (ex - lx) * it.dir, dz = ez - lz, lat = LANE_W + b - EYE[1], f = dx * Math.cos(it.p) + dz * Math.sin(it.p), up = -dx * Math.sin(it.p) + dz * Math.cos(it.p); if (!(f > 0)) return [0, 0, 0];
        for (let k = 1; k < 40; k++) { const w = k / 40; if (z(lx + (ex - lx) * w) > lz + (ez - lz) * w) return [0, 0, 0]; } const q = hv(f, lat, up), r = Math.hypot(dx, lat, dz), fx = (lx - ex) * me.dir, d0 = (fx * c + (lz - ez) * s) / r; return d0 > 0 ? [q[0], q[1], veil(d0) * d0 / (r * r)] : [0, 0, 0]; }); };
    for (const [k, z] of [['crest 1', crest(1)], ['crest 2', crest(2)], ['speed bump', bump]]) { const runs = [], Vv = 40 / 3.6; for (let m = -30; m <= 30; m += 10) { const steps = []; for (let t = 0; t <= 100 / Vv; t += 0.06) { const g = 100 - Vv * t; steps.push(seen(z, car(z, m - g, 1), car(z, m + g, -1))); } runs.push(pack(steps, 0.06, 8)); } out.push({ k, w: 1, free: REF[k], ref: REF[k], runs }); }
    for (const [k, z] of [['wait flat', () => 0], ['wait 2% crown', crown]]) out.push({ k, w: 1 / 6, free: REF[k], ref: k === 'wait flat' ? 0 : REF[k], runs: [Object.assign(pack([seen(z, car(z, -11, 1), car(z, 11, -1))], 60, 8), { wait: true })] });
    return out;
  })();
  function glareOf(I) {
    const cells = [], raw = {}, base = 5, lb = Math.log2(base); let bonus = 0;
    for (const G of GT) {
      let worst = 0;
      for (const r of G.runs) {
        const a = r.a, white = (i) => { let w = base; for (let k = 6 * i; k < 6 * i + 6; k += 3) if (a[k + 2]) w += a[k + 2] * I(a[k], a[k + 1], 0.2, 0.2); return Math.log2(w); };
        let l = white(0), dose = 0; const ad = 1 - Math.exp(-r.dt / 0.4), au = 1 - Math.exp(-r.dt / 3);
        if (r.wait) dose = (l - lb) * r.dt; else for (let i = 0; i < r.n; i++) { const g = white(i); l += (g - l) * (g > l ? ad : au); dose += (l - lb) * r.dt; }
        dose += (l - lb) * 3 * (1 - Math.exp(-r.tail / 3)); if (dose > worst) worst = dose;
      }
      raw[G.k] = worst; cells.push(G.w * Math.max(0, worst - G.free)); if (G.ref) bonus += 0.05 / 4 * Math.max(0, 1 - worst / G.ref);
    }
    cells.sort((x, y) => y - x); const dose = 1 + (cells[0] + cells[1] + cells[2]) / 3;
    return { dose, pen: Math.min(1, Math.max(0, (dose - 1) / 31) ** 1.35), bonus, raw };
  }

  // ------------------------------------------------------------------ the merit: the bench's own terms, with soft walls that keep a margin
  function rowsOf(input) {   // regulation rows as { type, h/v, min, max }
    const r = []; for (const it of input.spec.items) {
      if (it.kind === 'point') r.push({ n: it.name, sup: /bench/.test(it.name), pts: [[it.h, it.v]], min: it.min || 0, max: it.max || 0 });
      else if (it.kind === 'zone') { const hs = it.poly.map((q) => q[0]), vs = it.poly.map((q) => q[1]), h0 = Math.min(...hs), h1 = Math.max(...hs), v = (Math.min(...vs) + Math.max(...vs)) / 2, k = Math.max(2, Math.round((h1 - h0) / 1)), pts = []; for (let i = 0; i <= k; i++) pts.push([h0 + (h1 - h0) * i / k, v]); r.push({ n: it.name, pts, min: it.min || 0, max: it.max || 0 }); }
    } return r;
  }
  const wide = (h) => Math.abs(h) >= 7 ? 1.1 : 0.5;   // small ray counts read the slow parts of the beam over a wider box
  const SH = [[0, 0], [0, 0.25], [0, -0.25], [0, 0.125], [0, -0.125], [0.25, 0], [-0.25, 0]];
  function rowMargin(I, r, fine) {   // best over the 1/4 deg re-aim: { m: worst log ratio (+ = clear), lo, hi }
    let best = null;
    for (const [dh, dv] of SH) { let lo = Infinity, hi = 0; for (const [h, v] of r.pts) { const c = I(h + dh, v + dv, fine ? 0.229 : wide(h), 0.229); if (c < lo) lo = c; if (c > hi) hi = c; }
      const m = Math.min(r.min ? Math.log(Math.max(lo, 1e-3) / r.min) : 9, r.max ? Math.log(r.max / Math.max(hi, 1e-3)) : 9); if (!best || m > best.m) best = { m, lo, hi }; }
    return best;
  }
  // where the beam falls through a level (cd) at H = h, going up: a steady stand-in for the judge's cut-off finder
  function crossing(I, h, level, kh) {
    let pv = NaN, pl = NaN; for (let v = -0.9; v <= 0.9; v += 0.1) { const l = Math.log(Math.max(1, I(h, v, kh, 0.08)) / level); if (l < 0) return Number.isFinite(pl) ? pv + 0.1 * pl / (pl - l) : -0.9; pv = v; pl = l; } return 0.9;
  }
  function edgeSpread(I, kh) {   // the inclination row: the edge at 1.5 L and 3.5 L against 2.5 L, at three levels of the step
    let w = 0; for (const lv of [900, 1800, 4000]) { const [a, b, c] = [-1.5, -2.5, -3.5].map((h) => crossing(I, h, lv, kh)); w = Math.max(w, Math.abs(a - b), Math.abs(c - b)); } return w;
  }
  function merit(M, ctx, o) {
    o = o || {}; const I = M.I, kh = o.kh || 0.5, R = reachOf(I, kh);
    let mx = 0, mn = Infinity; for (const st of LANE) { let e = 0; for (const q of st) e += q[0][2] * I(q[0][0], q[0][1], kh, 0.2) + q[1][2] * I(q[1][0], q[1][1], kh, 0.2); e /= st.length; mx = Math.max(mx, e); mn = Math.min(mn, e); }
    const Lx = Math.log10(mx / Math.max(mn, 1e-3)), uni = Math.max(-0.10, Math.min(0.25, 0.25 * (2.5 - Lx) / 2.5));
    const s4 = M.lmB4 / Math.max(M.lmAll, 1e-9), b4 = s4 <= 0.05 ? 0.10 : s4 <= 0.15 ? 0.10 * (0.15 - s4) / 0.10 : -0.25 * (s4 - 0.15) / 0.85;
    let pk = 0; for (let h = -8; h <= 8; h += 0.5) for (let v = -2.5; v <= 0; v += 0.25) pk = Math.max(pk, I(h, v, 0.4, 0.229));
    const peak = Math.max(0, Math.min(0.05, 0.05 * (pk - 30000) / 30000)), eff = 0.7 + (2 / 3) * M.lmUse / ctx.lm;
    let wall = 1; const rows = [];
    for (const r of ctx.rows) { const q = rowMargin(I, r, o.fine), need = r.min && r.min <= 500 ? 0.28 : 0.15; rows.push([r.n, q]); if (q.m < need) wall /= 1 + (r.sup ? 1 : 2) * (need - q.m); }
    const inc = edgeSpread(I, o.fine ? 0.25 : 0.45); if (inc > 0.09) wall /= 1 + 5 * (inc - 0.09);
    const blur = o.D ? blurOf(o.D) : 0; wall /= 1 + 0.4 * blur;   // guides the lens shape without ray noise
    const gl = glareOf(I);
    return { s: R.mult * (1 + uni + b4 + peak) * eff * wall * (1 - gl.pen) * (1 + gl.bonus), R, uni, b4, s4, pk, peak, eff, wall, rows, gl, Lx, inc, blur };
  }

  // ------------------------------------------------------------------ seeded CMA-ES (maximises f)
  function rng(seed) { let s = (seed * 2654435761) | 0; const f = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; return () => Math.sqrt(-2 * Math.log(1 - f())) * Math.cos(2 * Math.PI * f()); }
  function eig(Ain, n) {   // Jacobi: symmetric A -> { w, B }
    const A = Ain.map((r) => r.slice()), B = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
    for (let sw = 0; sw < 12; sw++) { let off = 0; for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { const a = A[p][q]; off += a * a; if (Math.abs(a) < 1e-14) continue; const th = (A[q][q] - A[p][p]) / (2 * a), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const x = A[k][p], y = A[k][q]; A[k][p] = c * x - s * y; A[k][q] = s * x + c * y; } for (let k = 0; k < n; k++) { const x = A[p][k], y = A[q][k]; A[p][k] = c * x - s * y; A[q][k] = s * x + c * y; } for (let k = 0; k < n; k++) { const x = B[k][p], y = B[k][q]; B[k][p] = c * x - s * y; B[k][q] = s * x + c * y; } } if (off < 1e-18) break; }
    return { w: A.map((r, i) => Math.max(1e-14, r[i])), B };
  }
  function cma(f, x0, step, o) {
    const n = x0.length, lam = o.lambda || 4 + Math.floor(3 * Math.log(n)), mu = lam >> 1, g = rng(o.seed || 1), wr = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1)), ws = wr.reduce((a, b) => a + b), w = wr.map((x) => x / ws), me = 1 / w.reduce((a, b) => a + b * b, 0);
    const cc = (4 + me / n) / (n + 4 + 2 * me / n), cs = (me + 2) / (n + me + 5), c1 = 2 / ((n + 1.3) ** 2 + me), cm = Math.min(1 - c1, 2 * (me - 2 + 1 / me) / ((n + 2) ** 2 + me)), ds = 1 + 2 * Math.max(0, Math.sqrt((me - 1) / (n + 1)) - 1) + cs, chi = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));
    let m = new Array(n).fill(0), sg = o.sigma || 1, C = m.map((_, i) => m.map((__, j) => (i === j ? 1 : 0))), pc = m.slice(), ps = m.slice(), E = { w: m.map(() => 1), B: C.map((r) => r.slice()) }, best = { s: -Infinity, x: x0.slice() };
    const real = o.free ? (z) => z.map((q, i) => x0[i] + step[i] * q) : (z) => clampVec(z.map((q, i) => x0[i] + step[i] * q));
    for (let gen = 0; gen < o.gens; gen++) {
      const pop = []; for (let k = 0; k < lam; k++) { const z = m.map((_, i) => Math.sqrt(E.w[i]) * g()), y = m.map((_, i) => { let s = 0; for (let j = 0; j < n; j++) s += E.B[i][j] * z[j]; return s; }), q = m.map((a, i) => a + sg * y[i]), x = real(q); let pen = 0; for (let i = 0; i < n; i++) { const dd = x0[i] + step[i] * q[i] - x[i]; pen += (dd / step[i]) ** 2; } const s = f(x) - 0.002 * pen; pop.push({ y, q, x, s }); }
      pop.sort((a, b) => b.s - a.s); if (pop[0].s > best.s) best = { s: pop[0].s, x: pop[0].x };
      const yw = m.map((_, i) => w.reduce((s, a, k) => s + a * pop[k].y[i], 0)); m = m.map((a, i) => a + sg * yw[i]);
      const t = m.map((_, j) => { let s = 0; for (let i = 0; i < n; i++) s += E.B[i][j] * yw[i]; return s / Math.sqrt(E.w[j]); }), ci = m.map((_, i) => { let s = 0; for (let j = 0; j < n; j++) s += E.B[i][j] * t[j]; return s; });
      ps = ps.map((a, i) => (1 - cs) * a + Math.sqrt(cs * (2 - cs) * me) * ci[i]); const pn = Math.hypot(...ps), hs = pn / Math.sqrt(1 - (1 - cs) ** (2 * gen + 2)) / chi < 1.4 + 2 / (n + 1) ? 1 : 0;
      pc = pc.map((a, i) => (1 - cc) * a + hs * Math.sqrt(cc * (2 - cc) * me) * yw[i]);
      for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let r = 0; for (let k = 0; k < mu; k++) r += w[k] * pop[k].y[i] * pop[k].y[j]; C[i][j] = C[j][i] = (1 - c1 - cm) * C[i][j] + c1 * (pc[i] * pc[j] + (1 - hs) * cc * (2 - cc) * C[i][j]) + cm * r; }
      sg *= Math.exp((cs / ds) * (pn / chi - 1)); sg = Math.min(sg, 3); if (gen % 3 === 2) E = eig(C, n);
      if (o.log) o.log(gen, best.s, pop[mu].s, sg);
    }
    return { best, mean: real(m), sigma: sg };
  }

  const core = { NP, NS, GLOB, FAC, startVec, stepVec, clampVec, housing, design, bulb, makeRays, newHist, trace, beam, merit, rowsOf, rowMargin, reachOf, crossing, edgeBlur, blurOf, polishLens, cma, HB, surfaces, glareOf };
  root.PROJFOLD = core;
  // ------------------------------------------------------------------ start designs: [housing radius, depth, filament along x / y / z = 0 / 1 / 2, parameters]
  /*PRESETS*/const PRESETS = [
    [40,160,1,[0.5649,0.3581,0.5215,1.089,0.4764,-14.05,-1.064,-0.00838,-0.649,2.683,0.1025,1.612,1.351,0.03642,0.02089,0.04869,0.139,0.00122,0.0,-0.03717,0.03087,0.00182,-1.647,0.1918,-0.06794,0.3126,-0.254,0.04242,0.01975,-0.01416,-1.715,-0.04039,-0.0493,0.1562,-0.0217,0.09503,-0.0045,0.4213,0.05707,0.2417,-0.00045,0.2923,2.264,0.00035,0.04829,0.193,0.5545,-0.1835,0.05005,0.2459,-3.18]],
    [40,160,0,[0.6054,0.25,0.4787,0.8248,0.3632,-10.86,-1.1,-0.00299,-0.6217,1.629,0.101,1.155,1.116,0.03551,0.03932,0.04489,0.2757,0.00269,0.2045,0.1432,0.00442,0.1014,0.4666,0.1489,0.03192,-0.03178,-0.08544,0.02566,-0.05178,0.01233,-0.7406,-0.1833,-0.04001,0.2791,1.825,-0.09885,-0.00807,0.1636,0.6628,0.00771,0.02356,0.5665,-0.9742,-0.124,0.0935,0.01367,-0.9221,0.121,0.09229,0.5531,-3.721]],
    [40,240,1,[0.3953,0.4607,0.6136,0.7834,0.4184,-11.03,-1.261,-0.01342,-0.7727,1.252,0.08751,1.393,1.147,0.02458,0.02948,0.03132,0.2006,0.00066,0.0,0.0901,0.0104,0.03785,-0.5973,0.1469,-0.08599,0.4658,-0.2328,0.06402,-0.00544,0.1489,0.9219,-0.05136,0.00622,-0.08498,-1.145,0.03808,0.01425,0.2737,-0.1651,-0.0133,0.02004,0.3568,1.807,-0.05882,0.07988,0.3398,-0.1515,-0.2148,0.03432,0.3337,-2.22]],
    [40,240,0,[0.4419,0.3397,0.4516,0.9155,0.5137,-11.33,-1.185,-0.00077,-0.9359,1.536,0.07751,1.156,1.036,0.03288,0.0397,0.04083,0.2895,0.0028,0.1695,0.1305,0.00424,0.1023,0.1896,0.1275,0.00899,0.06744,0.4516,0.01889,-0.04941,0.00474,-1.05,-0.1548,-0.04609,0.4423,1.501,-0.1097,0.00228,0.1102,0.3216,-0.0024,0.0058,0.4103,-0.02857,-0.1258,0.12,-0.2897,-0.8189,0.04413,0.06135,0.6,-3.184]],
    [40,360,1,[0.2884,0.4786,0.8731,0.9928,0.4717,-11.21,-1.84,-0.0195,-1.05,1.996,0.08088,1.7,1.146,0.02003,0.04611,0.0364,0.1936,-0.00024,0.2382,0.1912,0.01711,0.2411,0.4804,0.08583,-0.02281,0.588,-3.177,0.01861,0.00837,-0.00194,-1.277,-0.1582,0.00565,0.1532,-1.935,-0.03386,0.00874,-0.09442,-1.108,-0.0037,-0.01481,0.1469,0.6065,-0.04074,0.02993,0.6,-1.444,-0.2401,0.00342,0.5721,-2.281]],
    [40,360,0,[0.2511,0.4083,0.4025,0.813,0.4567,-10.53,-1.357,-0.00339,-1.181,1.709,0.09359,1.255,1.223,0.03669,0.03364,0.03485,0.1238,0.00211,0.2247,0.09271,0.00455,0.2203,0.3164,0.1537,-0.00292,0.3815,-0.967,0.02137,-0.03369,0.06067,-1.348,-0.1602,-0.00035,0.2975,1.731,-0.06763,-0.00719,0.1177,0.5784,-0.01605,-0.04442,0.4329,-2.096,-0.1036,0.09713,-0.2883,0.3838,-0.01618,0.06484,0.5169,-2.84]],
    [60,240,0,[0.5354,0.2848,0.574,0.8412,0.4563,-9.065,-1.27,-0.00543,-0.8782,3.0,0.0975,0.7589,1.461,0.03208,0.03594,0.04275,0.2808,0.00268,0.319,0.1199,0.00114,0.1169,-0.215,0.1626,0.01733,0.1006,-0.5575,0.02698,-0.04126,0.05625,-0.5415,-0.1632,-0.03318,0.2384,1.561,-0.1013,0.00062,0.04392,-0.5463,-0.03569,0.02562,0.6,-0.09883,-0.1043,0.1143,0.06549,-1.108,0.0389,0.1157,0.4643,-3.455]],
    [60,240,1,[0.5643,0.3731,0.7771,1.019,0.5553,-11.68,-1.157,-0.00857,-0.72,3.0,0.111,1.662,1.348,0.03767,0.02637,0.04341,0.1306,0.00206,0.03973,-0.0341,0.01717,-0.00554,-1.196,0.2977,-0.1003,0.5262,-0.4505,0.05312,0.01484,-0.04205,-1.91,-0.08967,-0.00259,0.02054,0.4652,0.1292,0.03222,0.4074,-0.7099,0.2746,-0.00407,0.1466,0.6214,-0.02847,0.08363,0.5864,1.523,-0.1854,0.09547,0.172,-2.849]],
    [60,360,1,[0.362,0.5208,0.5994,1.061,0.2631,-19.6,-0.9214,-0.00515,-0.3799,1.395,0.09458,1.531,1.318,0.02366,0.02919,0.02388,0.2081,0.00206,0.0,0.2007,0.01705,0.1002,-0.2575,0.1289,-0.12,0.6,-0.8863,0.06801,-0.05203,0.2792,0.3696,-0.1767,0.03307,-0.3122,-0.1714,0.04913,0.008,0.3939,0.5057,0.02839,0.09291,0.2514,-0.1109,-0.196,0.02917,0.1044,0.3179,-0.075,-0.00282,0.4194,-3.425]],
    [90,240,0,[0.5603,0.289,0.8103,0.6502,0.5276,-10.53,-1.243,-0.00569,-0.828,1.522,0.1113,0.9963,1.071,0.02504,0.03359,0.03728,0.3129,0.00347,0.0,0.1648,0.01171,-0.04159,-2.098,0.2401,-0.08707,0.4052,1.222,0.03903,-0.07035,-0.1899,-0.06927,-0.231,0.04548,0.04101,-0.4271,-0.1258,0.00363,-0.0064,0.00681,0.00583,0.02665,0.06463,-2.295,-0.1348,0.05703,0.01455,0.4148,-0.1415,0.0811,0.3384,-2.287]],
    [90,240,1,[0.4298,0.282,0.7443,0.9718,0.5023,-10.16,-1.254,-0.0102,-0.6155,0.5151,0.1083,1.458,0.5969,0.03019,0.03092,0.0331,0.1369,0.00115,0.03039,-0.08268,0.02853,0.06378,-1.127,0.2198,-0.07248,0.6,-0.7035,0.0787,0.04426,-0.09535,-2.025,-0.04062,-0.02846,0.1779,1.264,0.1456,0.01548,0.4818,-0.6685,0.1104,-0.02279,0.2811,1.883,0.06353,0.07698,0.6,1.586,-0.1585,0.08489,0.1676,-2.705]],
    [90,360,0,[0.3289,0.3354,0.7563,0.8642,0.5641,-10.78,-1.251,-0.01124,-0.8885,3.0,0.1317,1.328,1.102,0.02421,0.03338,0.02377,0.07643,0.00227,0.0,0.1394,0.00954,-0.02319,-0.877,0.226,-0.07504,0.4427,-0.1351,0.03031,-0.0526,0.1316,-0.6203,-0.2009,0.03281,0.09598,1.99,0.1249,0.03557,0.2368,-0.3825,-0.05768,-0.00312,0.02627,0.9529,-0.1988,0.1016,0.2442,1.06,-0.1456,0.0716,0.2662,-2.209]],
    [90,360,1,[0.5315,0.3701,0.8058,1.1,0.4567,-13.17,-1.116,-0.00943,-0.6854,3.0,0.1158,1.7,1.129,0.03293,0.01762,0.04056,0.1683,0.00254,0.03406,-0.05559,0.02189,0.04465,-1.596,0.307,-0.1003,0.6,-0.058,0.07388,0.01444,-0.00777,-1.639,-0.08096,0.00942,-0.01091,1.125,0.115,0.03582,0.3989,-0.5751,0.1976,-0.00664,0.1246,1.25,0.01725,0.08183,0.6,2.061,-0.1914,0.08806,0.2077,-2.167]],
    [40,160,1,[0.5916,0.3831,0.695,1.061,0.4481,-12.66,-1.148,-0.01229,-0.6177,2.964,0.09871,1.633,1.261,0.03717,0.02424,0.04813,0.1314,0.00152,0.01941,-0.02148,0.02089,-0.04776,-1.624,0.2165,-0.07381,0.4093,-0.05112,0.04061,0.02854,-0.05784,-1.947,-0.0367,-0.03879,0.205,0.3358,0.06043,0.01197,0.3704,-0.2715,0.2289,0.0028,0.2939,2.294,0.00896,0.08363,0.317,0.8968,-0.2076,0.05616,0.1974,-2.748]],
    [40,160,0,[0.6405,0.2683,0.4003,0.8416,0.3792,-15.46,-1.009,-0.00229,-0.6081,1.676,0.1061,1.095,1.148,0.03914,0.03534,0.04589,0.2263,0.00228,0.1673,0.1443,0.00419,0.06837,-0.3485,0.1544,0.02896,-0.03525,-0.3532,0.02416,-0.07356,0.04189,-0.7043,-0.1811,-0.03939,0.2538,1.718,-0.08663,-0.01208,0.206,0.12,0.02565,-0.01002,0.5738,-1.006,-0.1467,0.08263,0.1162,-0.6624,0.1425,0.1062,0.6,-3.856]],
    [40,240,1,[0.4083,0.447,0.6691,0.6998,0.5197,-13.64,-1.192,-0.01149,-0.882,1.324,0.08677,1.394,1.23,0.02262,0.03115,0.03326,0.2071,0.00015,0.01215,0.1253,0.00892,-0.0266,-0.8462,0.1453,-0.07464,0.4674,0.00472,0.06836,-0.01897,0.1836,0.6581,-0.03912,0.02538,-0.1361,-1.486,-0.00855,0.01052,0.2633,0.04664,0.03515,0.0256,0.4477,2.02,-0.05586,0.09809,0.3906,-0.2308,-0.1794,0.02281,0.243,-2.284]],
    [40,240,0,[0.4319,0.343,0.431,0.827,0.5022,-11.73,-1.146,-0.00077,-0.9069,1.651,0.0847,1.115,1.033,0.0322,0.03803,0.04425,0.2868,0.0027,0.1702,0.1387,0.00514,0.1058,0.3285,0.1259,0.00611,0.1063,0.6661,0.01729,-0.08283,0.1,-0.5455,-0.1576,-0.05615,0.4613,1.333,-0.1063,0.00181,0.101,0.06533,0.01801,0.02241,0.5116,-0.1762,-0.08751,0.1149,-0.219,-0.756,0.01594,0.0638,0.4102,-3.321]],
    [40,360,1,[0.2719,0.4981,0.4358,1.066,0.4596,-10.39,-1.205,-0.00012,-0.9407,1.684,0.07907,1.659,1.011,0.03748,0.04266,0.04594,0.2683,0.00144,0.0,0.06805,0.01352,0.2406,0.5001,0.1987,0.00646,0.3023,-0.7565,0.05064,-0.05392,0.3255,-0.2945,-0.2245,-0.00032,0.2299,1.585,0.01885,0.00653,0.2149,-0.04676,-0.07131,0.04902,0.5225,-1.474,0.00905,0.03771,0.1754,-0.3132,-0.027,0.06286,0.5903,-3.591]],
    [40,360,0,[0.2796,0.3632,0.2843,0.8216,0.6058,-9.349,-1.346,-0.00013,-1.415,1.671,0.07978,1.536,1.381,0.04008,0.04015,0.03814,0.03664,0.00287,0.265,0.1048,0.00067,0.3155,1.4,0.1172,-0.00367,0.4262,-0.8641,0.02183,-0.03917,0.03725,-0.9507,-0.1645,0.00507,0.6,1.129,-0.08321,-0.00629,0.1943,0.3113,-0.02684,-0.03454,0.3327,-2.009,-0.07651,0.1033,-0.2951,0.5164,0.01285,0.06136,0.5786,-3.119]],
    [60,160,0,[0.6802,0.25,0.5669,0.7511,0.4639,-13.44,-1.085,-0.00615,-0.5196,1.173,0.1191,0.6461,1.272,0.03819,0.03967,0.04127,0.2483,0.00315,0.1354,0.1569,0.00811,0.0589,-0.2894,0.1787,0.016,0.02278,0.1827,0.02353,-0.07769,0.05674,-0.9045,-0.195,-0.01706,0.1564,1.372,-0.1079,-0.00301,0.1372,1.166,0.01095,0.03767,0.6,-1.56,-0.1513,0.1028,-0.00988,-0.8893,0.1646,0.104,0.6,-3.531]],
    [60,160,1,[0.1328,0.2556,0.798,0.762,0.4072,-13.33,-1.145,-0.01738,-0.5486,2.672,0.08856,1.7,0.7032,0.02152,0.03146,0.02352,0.2671,0.00023,0.04121,0.1873,0.02566,0.3173,0.5686,0.04355,-0.0991,0.2798,-1.117,0.1084,-0.1072,0.3619,0.4709,-0.1342,0.06244,-0.08429,0.0994,0.019,0.02576,0.3317,1.134,-0.02015,-0.0874,-0.01451,-0.3733,-0.06,0.06902,0.00756,-0.1806,-0.2283,0.04006,0.3227,-3.561]],
    [60,240,0,[0.5209,0.2711,0.6316,0.8952,0.497,-10.97,-1.193,-0.00242,-0.8442,1.576,0.1087,0.5528,1.386,0.02805,0.03651,0.03901,0.3247,0.00293,0.3725,0.1265,0.00394,0.04788,-0.4408,0.1617,0.00938,0.1085,-0.8613,0.02858,-0.06459,0.1163,-0.1925,-0.1585,-0.03108,0.2209,1.275,-0.08369,0.00032,0.05884,-0.376,-0.02017,0.02507,0.5805,-0.955,-0.1121,0.1153,0.1126,-1.469,0.05368,0.1123,0.5061,-3.485]],
    [60,240,1,[0.5779,0.4084,0.7544,0.8295,0.5048,-12.43,-1.129,-0.01025,-0.6349,3.0,0.1146,1.22,1.408,0.03689,0.01347,0.04702,0.1257,0.0034,0.04207,-0.01243,0.02076,-0.1088,-0.8372,0.2673,-0.09557,0.6,-0.3636,0.06837,0.01546,-0.04492,-1.422,-0.08802,0.00691,-0.0079,0.6203,0.06451,-0.00278,0.3997,-0.2203,0.1521,-0.00144,-0.01602,1.393,-0.00656,0.09598,0.6,1.335,-0.2422,0.03694,0.0712,-1.792]],
    [60,360,0,[0.4611,0.4241,0.4352,0.6481,0.5656,-8.36,-1.383,0.00026,-1.077,1.724,0.1004,0.9265,1.195,0.03472,0.03079,0.03581,0.09267,0.00237,0.1653,0.136,0.00652,0.104,0.6941,0.1531,-0.01631,0.2828,-1.134,0.02512,-0.02726,0.02188,-1.38,-0.1636,0.00334,0.1223,1.043,-0.08476,-0.0025,0.1497,0.8642,-0.01031,-0.02729,0.3955,-1.819,-0.123,0.08192,-0.1528,1.312,-0.04803,0.04264,0.5184,-3.148]],
    [60,360,1,[0.3444,0.4966,0.5217,1.054,0.254,-18.0,-0.9269,-0.00527,-0.4214,1.391,0.08213,1.195,1.209,0.01999,0.03152,0.0247,0.2269,0.00186,0.0,0.2073,0.01778,-0.00339,-0.8107,0.1388,-0.09863,0.6,-0.6861,0.07197,-0.0766,0.3596,0.4094,-0.1924,-0.00322,-0.2549,-0.02603,0.05206,0.00839,0.4824,0.5872,0.00578,0.07824,0.1662,-0.05888,-0.1699,0.04671,0.1065,-0.2811,-0.06267,0.00276,0.4437,-3.254]],
    [90,160,0,[0.5819,0.2832,0.6338,0.9126,0.3888,-17.48,-0.9764,-0.00818,-0.3749,3.0,0.1002,1.278,0.5696,0.02066,0.02693,0.02426,0.2987,0.00256,0.03432,0.1724,0.01004,0.09317,0.06912,0.2656,-0.1017,0.3993,-0.3657,0.03452,-0.12,0.08732,0.1496,-0.2082,0.0507,-0.1576,-0.05184,0.08532,0.00341,0.3332,0.1644,0.01931,-0.00388,-0.00103,-0.0073,-0.1999,0.12,0.1413,-1.49,-0.1316,0.00794,0.05015,-3.822]],
    [90,160,1,[0.4374,0.25,0.7399,0.8671,0.5199,-11.84,-1.183,-0.01646,-0.6472,0.2969,0.1133,1.7,0.6022,0.03071,0.03123,0.0404,0.0126,0.00242,0.02672,-0.06524,0.01439,0.1452,-1.044,0.2133,-0.1128,0.594,-0.7615,0.05815,-0.00414,0.01831,-2.433,-0.03798,-0.04464,0.2147,1.078,0.09993,0.02558,0.3525,-1.213,0.1494,-0.01605,0.1028,2.575,0.09457,0.05929,0.4558,2.087,-0.152,0.08827,0.1795,-2.8]],
    [90,240,0,[0.5416,0.269,0.7601,0.6835,0.5313,-10.59,-1.217,-0.0035,-0.7833,1.511,0.1136,0.7406,0.9313,0.02444,0.0323,0.04274,0.3984,0.00326,0.0,0.1608,0.01058,-0.01604,-2.098,0.2564,-0.06433,0.388,1.357,0.0763,-0.08767,-0.1463,0.0523,-0.2189,0.02663,0.08407,-0.4188,-0.131,0.00458,-0.02793,0.1615,-0.01986,0.03286,0.1315,-2.202,-0.125,0.05354,-0.04686,0.5154,-0.1311,0.09406,0.2557,-2.496]],
    [90,240,1,[0.4898,0.25,0.8443,0.8831,0.5562,-11.91,-1.142,-0.0111,-0.6143,1.981,0.09679,1.401,1.021,0.03028,0.02719,0.03336,0.08438,0.00271,0.0237,-0.0892,0.01762,0.1694,-0.6383,0.276,-0.06608,0.4917,0.1802,0.06325,0.01867,-0.02568,-2.308,-0.04439,-0.02272,0.1236,0.6487,0.1358,0.0292,0.2395,-0.8277,0.08183,-0.04676,0.3063,1.878,-0.02337,0.06774,0.5935,1.017,-0.1774,0.1128,0.2771,-2.372]],
    [90,360,0,[0.3652,0.332,0.7892,0.802,0.5945,-10.02,-1.28,-0.00744,-0.9266,2.688,0.1306,1.202,1.087,0.02396,0.03105,0.02448,0.08944,0.0022,0.01335,0.1474,0.00905,0.02474,-0.242,0.1874,-0.07993,0.5459,0.04235,0.02526,-0.08454,0.1649,-0.4649,-0.2042,0.01674,0.1417,2.046,0.1427,0.03832,0.2766,-0.3701,-0.04018,-0.00185,0.02667,0.6391,-0.1886,0.09112,0.2749,1.254,-0.1233,0.07555,0.2434,-2.3]],
    [90,360,1,[0.6244,0.3746,0.8153,1.059,0.489,-13.05,-1.115,-0.00868,-0.6872,2.332,0.1336,1.399,1.191,0.03484,0.02159,0.04107,0.133,0.00274,0.05544,-0.03076,0.02515,-0.0399,-1.503,0.2646,-0.06399,0.6,0.667,0.05984,0.00536,0.01788,-0.8976,-0.07694,0.02661,-0.08905,1.691,0.04578,0.01571,0.27,-0.8272,0.1782,0.04204,0.07617,1.281,0.01041,0.07588,0.5951,2.082,-0.1738,0.09078,0.2285,-1.941]],
    [40,240,2,[0.2828,0.3652,0.9175,1.037,0.6457,-8.483,-1.737,-0.01274,-1.271,1.517,0.07133,1.585,0.8754,0.02115,0.04586,0.0373,0.2357,-7e-05,0.06345,0.1745,0.01019,0.2966,1.274,0.01221,-0.07409,0.2734,-2.644,0.02062,-0.01058,0.0525,-1.867,-0.1338,-0.06399,0.3656,-1.536,0.00168,-0.00369,0.237,-1.448,0.03151,0.00921,0.02961,0.5065,-0.07336,0.03215,0.6,-2.084,-0.2399,-0.00483,0.3099,-2.561]],
    [50,170,0,[0.639,0.25,0.528,0.9175,0.3778,-15.46,-1.023,-0.00708,-0.5623,2.445,0.09695,0.7025,1.19,0.03645,0.03258,0.04669,0.2308,0.00305,0.2709,0.1408,0.00819,0.03589,-0.4108,0.1744,0.01801,0.04818,-0.6221,0.02864,-0.08444,0.121,-0.4641,-0.1681,-0.03186,0.1454,1.251,-0.08104,-0.0087,0.1435,0.1353,0.01476,0.00698,0.5444,-0.4795,-0.1369,0.07591,0.2532,-0.9203,0.124,0.1009,0.5607,-3.385]],
    [50,300,1,[0.345,0.5131,0.5267,0.9721,0.2659,-19.12,-0.9028,-0.00299,-0.3898,1.471,0.07177,1.554,1.177,0.02179,0.02819,0.02412,0.1786,0.00284,0.0,0.2202,0.03347,-0.223,-0.9425,0.1566,-0.1119,0.5292,-0.4221,0.06347,-0.08756,0.4304,1.036,-0.2199,-0.00234,-0.1804,0.5048,0.03145,0.00927,0.392,0.4647,0.00777,0.0654,0.1311,-0.1636,-0.2037,0.06514,0.26,-0.1456,-0.0357,0.03536,0.5698,-3.514]],
    [60,160,2,[0.6094,0.25,0.6213,0.7764,0.3812,-16.61,-1.058,-0.01781,-0.4965,0.7582,0.1163,0.5825,1.433,0.03945,0.03844,0.04135,0.186,0.0028,0.0776,0.1147,0.01253,0.1395,0.114,0.1634,0.03703,-0.03401,0.4048,0.03245,-0.06332,0.1385,-0.5942,-0.1805,-0.01671,0.05211,0.8762,-0.1059,0.00159,0.07837,0.9306,-0.00212,0.04625,0.3934,-0.8982,-0.1389,0.064,-0.2223,-0.3784,0.1644,0.08524,0.6,-3.408]],
    [60,240,2,[0.6901,0.296,0.6801,0.8309,0.4576,-12.17,-1.133,-0.00295,-0.7906,1.507,0.09438,0.6888,1.057,0.04208,0.03692,0.04044,0.3332,0.00194,0.4159,0.1053,-0.00998,0.1681,0.8684,0.1546,-0.00736,0.06248,-0.2501,0.07799,-0.05376,0.2308,0.04668,-0.1435,-0.03431,0.1404,1.562,-0.01335,-0.04006,0.2441,-1.084,-0.03324,0.02248,0.519,-1.289,-0.1261,0.1189,0.2985,-0.507,0.0833,0.1031,0.2686,-2.44]],
    [60,240,0,[0.4519,0.335,0.7959,0.7538,0.5272,-9.624,-1.285,-0.00367,-0.8739,2.887,0.141,1.368,0.9938,0.02711,0.03617,0.02208,0.05014,0.00249,0.0,0.165,0.00832,-0.03033,-1.159,0.1864,-0.07362,0.3217,0.2766,0.02673,-0.08264,0.1359,-0.3744,-0.1716,0.01581,0.113,2.052,0.09391,0.03351,0.313,-0.4494,-0.07802,-0.00601,0.04704,1.494,-0.1826,0.105,0.3442,1.807,-0.1187,0.06062,0.2766,-2.595]],
    [75,200,1,[0.5377,0.3762,0.7952,0.8237,0.4952,-12.93,-1.111,-0.01069,-0.5265,2.988,0.1144,1.232,1.191,0.03282,0.01554,0.04745,0.121,0.0024,0.03189,-0.02876,0.01573,-0.05506,-1.401,0.2691,-0.09402,0.4868,-0.05855,0.04767,0.01985,-0.0541,-1.262,-0.05826,-0.00562,0.1124,0.595,0.03514,0.00101,0.3676,0.03402,0.15,0.00165,0.01932,1.732,-0.00232,0.1184,0.471,1.726,-0.2566,0.06634,0.1811,-1.643]],
    [90,240,2,[0.5385,0.25,0.8213,0.7893,0.4536,-11.11,-1.196,-0.01058,-0.6711,1.3,0.1089,0.6498,0.7733,0.02815,0.03037,0.04591,0.311,0.00377,0.0,0.1514,-0.00267,-0.0369,-1.548,0.2276,-0.07158,0.3387,1.61,0.1583,-0.07654,-0.02598,0.01117,-0.2167,0.01685,0.1034,-0.4443,-0.08555,0.00524,0.05707,0.1863,-0.03932,0.01274,-0.00143,-2.115,-0.09494,0.01758,-0.00333,-0.02392,-0.1888,0.08398,0.3361,-2.24]],
  ];/*END*/

  function verified(tools, input, surf) {
    if (!RF.Solvers.verify || !tools || !tools.scene) return true;
    const sc = Object.assign({}, tools.scene, { modeA: { budget: input.limits.maxFacets } }), r = RF.Solvers.verify(sc, { surfaces: surf }), v = r.violations || {};
    return !r.errors.length && !(v.envelope || []).length && !(v.keepOut || []).length && !v.budget;
  }

  function solve(input, settings, tools) {
    const H = housing(input), src = input.source; H.keep = Math.max(H.keep, (settings && settings.minDistance) || 0); const ctx = { lm: src.power, rows: rowsOf(input) }, notes = [];
    if (root.PROJFOLD_U) return { surfaces: surfaces(design(H, root.PROJFOLD_U)), needs: { bounces: 5 }, notes: ['fixed parameters'] };
    if (H.budget < NS) throw new Error('proj-fold needs a budget of at least ' + NS + ' reflecting surfaces');
    const across = Math.abs(src.axis[0]) > 0.7 ? 0 : Math.abs(src.axis[1]) > 0.7 ? 1 : 2, L = H.xf - H.xb;
    const evalU = (u, rays, o) => { const D = design(H, u); return D ? merit(beam(trace(D, rays, newHist())), ctx, Object.assign({ D }, o)) : { s: -1 }; };
    // the most promising starts, by a quick look in this housing with this bulb
    const quick = [makeRays(src, 60000, 101), makeRays(bulb(src, 2), 60000, 102)], look = (u) => quick.reduce((s, r) => s + evalU(u, r).s, 0) / quick.length;
    const far = (q) => Math.abs(Math.log(q[0] / H.R)) + Math.abs(Math.log(q[1] / L)) + (q[2] === across ? 0 : q[2] && across ? 0.6 : 1);
    const cand = PRESETS.slice().sort((a, b) => far(a) - far(b)).slice(0, 8).map((q) => { const a = clampVec(q[3]), b = polishLens(H, a), sa = look(a), sb = look(b); return { q, u: sb > sa ? b : a, s: Math.max(sa, sb) }; }).sort((a, b) => b.s - a.s);
    const sets = Array.from({ length: 20 }, (_, i) => makeRays(bulb(src, i), settings.rays, i)), step = stepVec();
    const refine = (u, gens, sigma, seed) => { let g = 0; return cma((x) => evalU(x, sets[g % 20]).s, u, step, { gens, lambda: 16, seed, sigma, log: () => g++ }).mean; };
    let pool = cand.slice(0, 2).map((c) => ({ from: c.q, u: c.u }));
    if (settings.effort > 0) {
      const short = Math.round(40 * settings.effort), long = Math.round(110 * settings.effort);
      pool = pool.map((c, i) => ({ from: c.from, u: refine(c.u, short, 0.25, 11 + i), start: c.u })); if (tools && tools.progress) tools.progress(0.4);
      pool.forEach((c) => { c.s = look(c.u); }); pool.sort((a, b) => b.s - a.s);
      const top = refine(pool[0].u, long, 0.15, 21); pool = [{ from: pool[0].from, u: top }, ...pool, { from: pool[0].from, u: pool[0].start }];
    }
    // the judge's view: many rays, exact boxes, the nominal bulb and two off-tolerance ones
    const fine = [0, 0, 2, 4].map((k, i) => makeRays(bulb(src, k), 250000, 201 + i)), o = { kh: 0.2, fine: true };
    pool.forEach((c) => { c.t = fine.reduce((s, r) => s + evalU(c.u, r, o).s, 0) / fine.length; }); pool.sort((a, b) => b.t - a.t);
    // the host's own judge has the last word on the rows (the cut-off finder in particular)
    if (tools && tools.trace) pool.slice(0, 3).forEach((c) => { const r = tools.trace(surfaces(design(H, c.u)), { rays: 1000000, spec: true, bounces: 5 }).spec; c.judge = r ? r.rows.filter((q) => q.verdict !== 'pass').map((q) => q.name + ' ' + q.verdict) : []; c.t *= r ? r.rows.reduce((m, q) => m * (q.verdict === 'fail' ? 0.78 : q.verdict === 'unsure' ? 0.93 : 1), 1) : 1; });
    pool.sort((a, b) => b.t - a.t);
    let out = null; for (const c of pool.concat(cand.map((q) => ({ u: q.u, from: q.q, t: NaN })))) { const D = design(H, c.u); if (!D) continue; const S = surfaces(D); if (!verified(tools, input, S)) { notes.push('a candidate did not fit the housing'); continue; } out = { S, D, c }; break; }
    if (!out) throw new Error('proj-fold: no design fits this housing');
    notes.push(`start ${out.c.from.slice(0, 3).join('/')}, expected score ${(+out.c.t).toFixed(3)}, focal plane x ${out.D.xF.toFixed(1)}, lens r ${out.D.lens.rl.toFixed(1)}${out.c.judge && out.c.judge.length ? ', open rows: ' + out.c.judge.join(', ') : ''}`);
    return { surfaces: out.S, needs: { bounces: 5 }, notes };
  }

  core.PRESETS = PRESETS;
  RF.Solvers.register({
    id: 'proj-fold', name: 'Halogen projector (8-sector bowl)', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'effort', label: 'Refinement effort (0 = nearest stored design)', type: 'range', min: 0, max: 5, step: 0.25, default: 1 },
      { key: 'rays', label: 'Rays per trial', type: 'number', min: 5000, max: 400000, step: 5000, default: 40000 },
    ],
    solve,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
