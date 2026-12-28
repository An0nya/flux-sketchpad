/* Flux headlamp bench: opus56-pilot-led2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-pilot-led2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js: LED low beams from clear faceted TIR optics (FMVSS LB2V, visual aim).  Built from solvers/dev/*-part.js by solvers/dev/build.js.
 * Shallow housings: one faceted TIR block per LED, straight onto the road.  Deep housing (> 85 mm ahead of the LEDs): the same blocks as
 * collectors that image the LEDs onto a cut-off shutter, and one aspheric lens.  No mirrors: only refraction, TIR and absorbing parts. */
(function () {
  'use strict';
  const RF = globalThis.RF;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const unit = (a) => mul(a, 1 / Math.hypot(a[0], a[1], a[2])), dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // Snell: unit d, unit N against d, from index n1 to n2 -> { d, T } (exact unpolarised Fresnel transmission) or null (TIR)
  function refr(d, N, n1, n2) {
    const c1 = -dot(d, N), m = n1 / n2, k = 1 - m * m * (1 - c1 * c1); if (k <= 0) return null; const c2 = Math.sqrt(k);
    const rs = (n1 * c1 - n2 * c2) / (n1 * c1 + n2 * c2), rp = (n1 * c2 - n2 * c1) / (n1 * c2 + n2 * c1);
    return { d: add(mul(d, m), mul(N, m * c1 - c2)), T: 1 - 0.5 * (rs * rs + rp * rp) };
  }
  function solveN(M, n) {   // Gauss-Jordan with pivoting on an n x (n + 1) array
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; if (!(Math.abs(M[p][i]) > 1e-18)) return null; const t = M[i]; M[i] = M[p]; M[p] = t;
      for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; if (f) for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; }
    }
    return M.map((r, i) => r[n] / r[i]);
  }
  const dirHV = (h, v) => [Math.cos(v * D2R) * Math.cos(h * D2R), -Math.cos(v * D2R) * Math.sin(h * D2R), Math.sin(v * D2R)];
  const hvOf = (d) => [Math.atan2(-d[1], d[0]) * R2D, Math.asin(Math.max(-1, Math.min(1, d[2]))) * R2D];

  // ------------------------------------------------------------------ faceted TIR block
  /* One closed clear body per LED, axis +x through the LED (O):
   *   pocket  : flat disc (r < r0) + sphere centred on the LED (so side light enters undeviated) + absorbing LED-holder cone
   *   wall    : paraboloid, focus at the LED, TIR only
   *   front   : ~80 facets, each its own quadric, fitted so that ONE chosen point of the die (the one that lands highest on the road)
   *             leaves every point of the facet exactly at the facet's cut-off height; the rest of the die image hangs below it.
   *   risers  : clear walls joining neighbouring facets, so the body is closed.                                              */
  function dieOf(src) {
    const r = (src.roll || 0) * D2R, c = Math.cos(r), s = Math.sin(r);        // axis +x: u0 = +y, v0 = +z
    const u = [0, c, s], v = [0, -s, c], hw = src.shape === 'disc' ? src.radius : src.w / 2, hh = src.shape === 'disc' ? src.radius : src.h / 2;
    const at = (a, b) => [0, a * hw * u[1] + b * hh * v[1], a * hw * u[2] + b * hh * v[2]];
    return { at, disc: src.shape === 'disc' };
  }
  function blockGeom(p) {
    const g = Object.assign({ n: 1.49, F: 5, rho: 4, thMax: 80, rin: 12 }, p), Ro = g.Ro;
    g.xw = (r) => r * r / (4 * g.F) - g.F;
    g.xRim = g.xw(Ro);
    const th0 = Math.atan2(Ro * 0.995, g.xw(Ro * 0.995)); g.th0 = th0;
    g.xe = g.rho * Math.cos(th0); g.r0 = g.rho * Math.sin(th0);
    g.rb = 2 * g.F * Math.sin(g.thMax * D2R) / (1 - Math.cos(g.thMax * D2R));   // where the last useful side ray meets the wall
    // reference dome over the centre: collimates the die centre exactly
    const inG = (th) => Math.asin(Math.sin(th) / g.n);
    const tg = inG(th0), L1 = (g.rin - g.r0) / Math.sin(tg);
    const at = (th, L) => { const t = inG(th); return [g.xe * Math.tan(th) + L * Math.sin(t), g.xe + L * Math.cos(t)]; }, path = (th, L) => { const q = at(th, L); return g.xe / Math.cos(th) + g.n * L + (g.focus ? Math.hypot(q[0], g.focus - q[1]) : -q[1]); }, Kf = path(th0, L1);
    const pt = (th) => { let a = 0, b = 6 * g.rin; for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (path(th, m) < Kf) a = m; else b = m; } return at(th, (a + b) / 2); };
    g.dome = (r) => { let a = 0, b = th0 * 1.05; for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (pt(m)[0] < r) a = m; else b = m; } return pt((a + b) / 2)[1]; };
    g.xDomeRim = g.dome(g.rin);
    return g;
  }
  // die point S, unit direction d (air) -> { p, d } inside the glass, on its way to the front; null if lost.  w = transmission of the entry
  function throughBack(g, S, d) {
    if (d[0] <= 1e-6) return null;
    let p, N;
    const t = (g.xe - S[0]) / d[0], y = S[1] + t * d[1], z = S[2] + t * d[2];
    if (y * y + z * z < g.r0 * g.r0) { p = [g.xe, y, z]; N = [-1, 0, 0]; const q = refr(d, N, 1, g.n); return q && { p, d: q.d, w: q.T, wall: false }; }
    const b = dot(S, d), c = dot(S, S) - g.rho * g.rho, tt = -b + Math.sqrt(b * b - c); p = add(S, mul(d, tt));
    if (p[0] < g.rho * Math.cos(g.thMax * D2R)) return null;
    N = mul(p, -1 / g.rho); const q = refr(d, N, 1, g.n); if (!q) return null;
    // paraboloid y2 + z2 = 4F(x + F)
    const e = q.d, A = e[1] * e[1] + e[2] * e[2], B = 2 * (p[1] * e[1] + p[2] * e[2]) - 4 * g.F * e[0], C = p[1] * p[1] + p[2] * p[2] - 4 * g.F * (p[0] + g.F);
    const D = B * B - 4 * A * C; if (D < 0 || A < 1e-12) return null;
    const t2 = (-B + Math.sqrt(D)) / (2 * A), h = add(p, mul(e, t2)); if (h[0] > g.xRim) return null;
    const Nw = unit([2 * g.F, -h[1], -h[2]]), cs = -dot(e, Nw); if (cs <= 0 || Math.sqrt(1 - cs * cs) * g.n < 1) return null;   // TIR or lost
    return { p: h, d: add(e, mul(Nw, 2 * cs)), w: q.T, wall: true };
  }
  // the die point S's ray that passes through the front point Q (centre: direct; annulus: by the wall)
  function rayTo(g, S, Q, wall) {
    const rq = Math.hypot(Q[1], Q[2]) || 1e-9; let u, v;
    if (wall) { const th = 2 * Math.atan2(2 * g.F, rq); u = th; } else { let a = 0, b = g.th0 * 1.1; for (let i = 0; i < 40; i++) { const m = (a + b) / 2, r = g.xe * Math.tan(m) + (Q[0] - g.xe) * Math.tan(Math.asin(Math.sin(m) / g.n)); if (r < rq) a = m; else b = m; } u = (a + b) / 2; }
    const ph = Math.atan2(Q[2], Q[1]); let dy = Math.sin(u) * Math.cos(ph), dz = Math.sin(u) * Math.sin(ph);
    const go = (a, b) => { const s2 = a * a + b * b; if (s2 >= 0.999) return null; const r = throughLoose(g, S, [Math.sqrt(1 - s2), a, b], wall); if (!r) return null; const t = (Q[0] - r.p[0]) / r.d[0]; return { r, y: r.p[1] + t * r.d[1] - Q[1], z: r.p[2] + t * r.d[2] - Q[2] }; };
    let c = go(dy, dz); if (!c) return null;
    for (let i = 0; i < 12 && Math.hypot(c.y, c.z) > 1e-7; i++) {
      const e = 1e-5, a = go(dy + e, dz), b = go(dy, dz + e); if (!a || !b) return null;
      const j11 = (a.y - c.y) / e, j12 = (b.y - c.y) / e, j21 = (a.z - c.z) / e, j22 = (b.z - c.z) / e, D = j11 * j22 - j12 * j21;
      dy -= (j22 * c.y - j12 * c.z) / D; dz -= (j11 * c.z - j21 * c.y) / D; c = go(dy, dz); if (!c) return null;
    }
    return c.r.d;
  }
  // as throughBack, but each branch continued past its rim (for design rays at zone borders)
  function throughLoose(g, S, d, wall) {
    if (!wall) { const t = (g.xe - S[0]) / d[0], q = refr(d, [-1, 0, 0], 1, g.n); return { p: [g.xe, S[1] + t * d[1], S[2] + t * d[2]], d: q.d }; }
    const b = dot(S, d), c = dot(S, S) - g.rho * g.rho, p = add(S, mul(d, -b + Math.sqrt(b * b - c))), q = refr(d, mul(p, -1 / g.rho), 1, g.n), e = q.d;
    const A = e[1] * e[1] + e[2] * e[2], B = 2 * (p[1] * e[1] + p[2] * e[2]) - 4 * g.F * e[0], C = p[1] * p[1] + p[2] * p[2] - 4 * g.F * (p[0] + g.F), D = B * B - 4 * A * C; if (D < 0 || A < 1e-12) return null;
    const h = add(p, mul(e, (-B + Math.sqrt(D)) / (2 * A))), Nw = unit([2 * g.F, -h[1], -h[2]]), cs = -dot(e, Nw); return { p: h, d: add(e, mul(Nw, 2 * cs)) };
  }
  // facet cells: rings of sectors; every cell is convex, the border between two rings is the inner ring's polygon
  function cellsOf(g, rings) {
    const cells = []; let prevM = 0, prevPh = 0;
    const chordR = (r, M, ph0, a) => { const w = 2 * Math.PI / M, k = Math.floor((a - ph0) / w + 1e-9), m = ph0 + (k + 0.5) * w; return r * Math.cos(w / 2) / Math.cos(a - m); };   // polygon with vertices at radius r
    rings.forEach((R, ri) => {
      const M = R.m, w = 2 * Math.PI / M, ph0 = R.ph || 0, last = ri === rings.length - 1;
      for (let k = 0; k < M; k++) {
        const a0 = ph0 + k * w, a1 = a0 + w, poly = [], out = last ? 6 : 1;
        for (let i = 0; i <= out; i++) { const a = a0 + (a1 - a0) * i / out; poly.push([R.r1 * Math.cos(a), R.r1 * Math.sin(a)]); }
        if (ri > 0) for (const a of [a1, a0]) { const r = chordR(R.r0, prevM, prevPh, a); poly.push([r * Math.cos(a), r * Math.sin(a)]); }
        else if (M > 1) poly.push([0, 0]);
        cells.push({ poly, ring: ri, k, wall: !!R.wall, ph: a0 + w / 2 });
      }
      if (M === 1) { const q = cells.pop(); const N = R.sides || 8; q.poly = []; for (let i = 0; i < N; i++) q.poly.push([R.r1 * Math.cos(2 * Math.PI * i / N), R.r1 * Math.sin(2 * Math.PI * i / N)]); cells.push(q); prevM = N; prevPh = 0; } else { prevM = M; prevPh = ph0; }
    });
    for (const c of cells) { let A = 0, cy = 0, cz = 0; const P = c.poly; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], q = a[0] * b[1] - b[0] * a[1]; A += q; cy += (a[0] + b[0]) * q; cz += (a[1] + b[1]) * q; } c.area = A / 2; c.c = [cy / (3 * A), cz / (3 * A)]; c.y0 = Math.min(...P.map((q) => q[0])); c.y1 = Math.max(...P.map((q) => q[0])); c.z0 = Math.min(...P.map((q) => q[1])); c.z1 = Math.max(...P.map((q) => q[1])); }
    return cells;
  }
  const inPoly = (P, y, z, tol) => { for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; if ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (y - a[0]) < -(tol || 0)) return false; } return true; };
  // height of facet q (coefs) above its P at local (Y, Z)
  function facetX(q, Y, Z) {
    const a = q[2], b = 2 * (q[4] * Y + q[5] * Z) - 1, c = q[0] * Y * Y + q[1] * Z * Z + 2 * q[3] * Y * Z + q[6] * Y + q[7] * Z;
    if (Math.abs(a) < 1e-14) return -c / b; const D = b * b - 4 * a * c; if (D < 0) return NaN; const s = -b + Math.sqrt(D); return 2 * c / s;
  }
  // q = [yy, zz, xx, yz, yx, zx, by, bz] in the frame (Y, Z, X along the axis): Ayy Y2 + Azz Z2 + Axx X2 + 2Ayz YZ + 2Ayx YX + 2Azx ZX + by Y + bz Z - X = 0
  function fitFacet(g, cell, S, x0, dirAt) {
    const pts = []; const P = cell.poly, c = cell.c;
    for (const f of [0.35, 0.7, 0.97]) for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; for (const s of [0, 0.5]) pts.push([(a[0] + (b[0] - a[0]) * s - c[0]) * f, (a[1] + (b[1] - a[1]) * s - c[1]) * f]); }
    pts.push([0, 0]);
    let q = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let it = 0; it < 6; it++) {
      const M = Array.from({ length: 8 }, () => new Float64Array(9)), size = Math.sqrt(cell.area);
      const row = (r, y) => { for (let i = 0; i < 8; i++) { for (let j = 0; j < 8; j++) M[i][j] += r[i] * r[j]; M[i][8] += r[i] * y; } };
      let ok = 0;
      for (const [Y, Z] of pts) {
        let X = facetX(q, Y, Z); if (!Number.isFinite(X)) X = 0;
        const d = rayTo(g, S, [x0 + X, c[0] + Y, c[1] + Z], cell.wall); if (!d) continue; ok++;
        const o = dirAt(c[0] + Y, c[1] + Z), Nx = g.n * d[0] - o[0], py = -(g.n * d[1] - o[1]) / Nx, pz = -(g.n * d[2] - o[2]) / Nx;   // surface slopes dX/dY, dX/dZ
        row([2 * Y, 0, 2 * X * py, 2 * Z, 2 * (X + Y * py), 2 * Z * py, 1, 0], py);
        row([0, 2 * Z, 2 * X * pz, 2 * Y, 2 * Y * pz, 2 * (X + Z * pz), 0, 1], pz);
      }
      if (ok < 12) return null;
      for (const i of [2, 4, 5]) M[i][i] += 1e-3 * ok * size * size; for (const i of [0, 1, 3]) M[i][i] += 1e-7 * ok * size * size;
      q = solveN(M, 8); if (!q) return null;
    }
    return { q, x0 };
  }
  // forward: a ray in the glass -> facet -> air direction
  function throughFacet(g, cell, f, r) {
    const c = cell.c, q = f.q; let t = (f.x0 - r.p[0]) / r.d[0], Y, Z, X;
    for (let i = 0; i < 6; i++) { Y = r.p[1] + t * r.d[1] - c[0]; Z = r.p[2] + t * r.d[2] - c[1]; X = facetX(q, Y, Z); if (!Number.isFinite(X)) return null; const e = f.x0 + X - (r.p[0] + t * r.d[0]); t += e / r.d[0] * 0.9; if (Math.abs(e) < 1e-6) break; }
    if (!inPoly(cell.poly, Y + c[0], Z + c[1], 1e-3)) return null;
    const gx = 2 * (q[2] * X + q[4] * Y + q[5] * Z) - 1, gy = 2 * (q[0] * Y + q[3] * Z + q[4] * X) + q[6], gz = 2 * (q[1] * Z + q[3] * Y + q[5] * X) + q[7];
    let N = unit([gx, gy, gz]); if (dot(N, r.d) > 0) N = mul(N, -1); const o = refr(r.d, N, g.n, 1); return o && { p: [f.x0 + X, Y + c[0], Z + c[1]], d: o.d, w: o.T * r.w };
  }
  function facetSurface(id, O, cell, f, optics) {
    const c = cell.c, q = f.q, pts3 = cell.poly.map(([y, z]) => [O[0] + f.x0 + facetX(q, y - c[0], z - c[1]), O[1] + y, O[2] + z]);
    return { type: 'quad', id, P: [O[0] + f.x0, O[1] + c[0], O[2] + c[1]], n: [1, 0, 0], ref: [0, 1, 0], front: 1, clip: { kind: 'poly', pts3 }, quadric: { A: [q[0], q[1], q[2], q[3], q[4], q[5]], b: [q[6], q[7], -1] }, optics };
  }
  function riserQuads(id, O, g, a, b, ha, hb, out, optics, K) {   // wall in the plane through a-b (yz), between heights ha(t) and hb(t); glass on the side of the higher facet
    // a -> b runs counter-clockwise round cell A, so A lies to the left, B to the right
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-6) return;
    const right = [0, (b[1] - a[1]) / L, -(b[0] - a[0]) / L], ts = []; for (let i = 0; i <= K; i++) ts.push(i / K);
    const cut = [ts[0]]; for (let i = 0; i < K; i++) { const d0 = ha(ts[i]) - hb(ts[i]), d1 = ha(ts[i + 1]) - hb(ts[i + 1]); if (d0 * d1 < 0) cut.push(ts[i] + (ts[i + 1] - ts[i]) * d0 / (d0 - d1)); cut.push(ts[i + 1]); }
    for (let i = 0; i + 1 < cut.length; i++) {
      const s = cut[i], e = cut[i + 1], m = (s + e) / 2, dm = ha(m) - hb(m); if (Math.abs(dm) < 1e-5 || e - s < 1e-6) continue;
      const pt = (t, x) => [O[0] + x, O[1] + a[0] + (b[0] - a[0]) * t, O[2] + a[1] + (b[1] - a[1]) * t], hs = [ha(s), hb(s)], he = [ha(e), hb(e)];
      const Q = [pt(s, hs[0]), pt(s, hs[1]), pt(e, he[1]), pt(e, he[0])].filter((p, j, A) => dist(p, A[(j + 1) % A.length]) > 1e-7); if (Q.length < 3) continue;
      const P = mul(Q.reduce((x, y) => add(x, y), [0, 0, 0]), 1 / Q.length);
      out.push({ type: 'plane', id: id + '.' + i, P, n: dm > 0 ? right : mul(right, -1), clip: { kind: 'poly', pts3: Q }, optics });
    }
  }
  function blockSurfaces(id, O, g, cells, facets, optics) {
    const W = [1, 0, 0], abs = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true }, out = [];
    const rev = (nm, seg, front, op) => out.push({ type: 'rev', id: id + '/' + nm, O, W, ref: [0, 1, 0], seg, front, optics: op || optics });
    const zb = g.rho * Math.cos(g.thMax * D2R), rbS = g.rho * Math.sin(g.thMax * D2R), xb = g.xw(g.rb);
    rev('pocket-front', { kind: 'line', r0: 0, z0: g.xe, r1: g.r0, z1: g.xe }, -1);
    rev('pocket-side', { kind: 'arc', zc: 0, R: g.rho, z0: zb, z1: g.xe }, -1);
    rev('holder', { kind: 'line', r0: rbS, z0: zb, r1: g.rb, z1: xb }, 1, abs);
    rev('wall', { kind: 'conic', zv: -g.F, R: 2 * g.F, k: -1, r0: g.rb, r1: g.Ro }, 1);
    cells.forEach((c, i) => out.push(facetSurface(id + '/f' + i, O, c, facets[i], optics)));
    const hAt = (i, y, z) => facets[i].x0 + facetX(facets[i].q, y - cells[i].c[0], z - cells[i].c[1]);
    // edges: match each cell edge with the cells across it
    cells.forEach((A, i) => A.poly.forEach((a, e) => {
      const b = A.poly[(e + 1) % A.poly.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; let found = false;
      cells.forEach((B, j) => { if (j === i) return; B.poly.forEach((p, f) => {
        const q = B.poly[(f + 1) % B.poly.length], off = (w) => (w[0] - a[0]) * u[1] - (w[1] - a[1]) * u[0]; if (Math.abs(off(p)) > 1e-6 || Math.abs(off(q)) > 1e-6) return;
        const tp = (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1], tq = (q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1], lo = Math.max(0, tq), hi = Math.min(L, tp); if (hi - lo < 1e-6) return; found = true;
        if (j < i) return; const s = [a[0] + u[0] * lo, a[1] + u[1] * lo], t = [a[0] + u[0] * hi, a[1] + u[1] * hi];
        const h = (k) => (x) => hAt(k, s[0] + (t[0] - s[0]) * x, s[1] + (t[1] - s[1]) * x);
        riserQuads(id + '/r' + i + '-' + j, O, g, s, t, h(i), h(j), out, optics, Math.max(1, Math.min(4, Math.round((hi - lo) / 1.5))));
      }); });
      if (!found) { const h = (x) => hAt(i, a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x); riserQuads(id + '/rim' + i + '-' + e, O, g, a, b, h, () => g.xRim, out, optics, 1); }
    }));
    return out;
  }

  // ------------------------------------------------------------------ which facet lights what
  const HB = { h0: -50, nh: 100, sh: 1, v0: -12, nv: 90, sv: 0.2 };                  // the planning grid (deg)
  const bin = (h, v) => { const i = Math.floor((h - HB.h0) / HB.sh), j = Math.floor((v - HB.v0) / HB.sv); return i >= 0 && i < HB.nh && j >= 0 && j < HB.nv ? j * HB.nh + i : -1; };
  const interp = (T, x) => { if (x <= T[0][0]) return T[0][1]; for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, ya] = T[i - 1], [b, yb] = T[i]; return ya * Math.pow(yb / ya, (x - a) / (b - a)); } return T[T.length - 1][1]; };
  // wanted intensity (cd) just under the cut-off by h, and its fall-off by degrees below the cut-off
  const WANT_H = [[-45, 60], [-35, 250], [-28, 1200], [-22, 4000], [-16, 8500], [-11, 12500], [-6, 13500], [-3.5, 12000], [-1.5, 17000], [0, 27000], [1.5, 32000], [3, 30000], [5, 25000], [8, 18000], [11, 14000], [15, 10000], [20, 5000], [28, 1300], [35, 280], [45, 60]];
  const WANT_D = [[0, 1], [1.2, 0.95], [1.8, 0.62], [2.6, 0.28], [3.6, 0.09], [5, 0.025], [8, 0.006], [12, 0.002]];
  const WANT_DW = [[0, 1], [1.2, 0.95], [1.8, 0.75], [2.6, 0.45], [3.6, 0.24], [5, 0.08], [8, 0.02], [12, 0.004]];      // out at the sides (15 deg and more) the light may sit lower
  function targetMap(cutAt, k) {
    const T = new Float64Array(HB.nh * HB.nv);
    for (let j = 0; j < HB.nv; j++) for (let i = 0; i < HB.nh; i++) {
      const h = HB.h0 + (i + 0.5) * HB.sh, v = HB.v0 + (j + 0.5) * HB.sv, d = cutAt(h) - v, w = Math.min(1, Math.max(0, (Math.abs(h) - 5) / 10));
      if (d > -0.21 && d <= 0) T[j * HB.nh + i] = 0.06 * k * interp(WANT_H, h);
      if (d > 0) T[j * HB.nh + i] = k * interp(WANT_H, h) * (interp(WANT_D, d) * (1 - w) + interp(WANT_DW, d) * w);
    }
    for (let j = 0; j < HB.nv; j++) for (let i = 0; i < HB.nh; i++) { const h = HB.h0 + (i + 0.5) * HB.sh, v = HB.v0 + (j + 0.5) * HB.sv, m = j * HB.nh + i; if (h > -5.1 && h < -1.9 && v > -1.3 && T[m] > 9000) T[m] = 9000; }   // 0.86D 3.5L max 12,000 cd
    return T;
  }
  const inCap = (m) => { const h = HB.h0 + (m % HB.nh + 0.5) * HB.sh, v = HB.v0 + (Math.floor(m / HB.nh) + 0.5) * HB.sv; return h > -5.1 && h < -1.9 && v > -1.3 && v < 0; };
  const omega = (j) => HB.sh * D2R * (Math.sin((HB.v0 + (j + 1) * HB.sv) * D2R) - Math.sin((HB.v0 + j * HB.sv) * D2R));

  // rays from the die through pocket and wall, sorted by the facet they reach (same for every block of a kind)
  function backRays(g, cells, src, N, x0s) {
    const die = dieOf(src), per = cells.map(() => []), a = [0.8566748838545029, 0.733891856627126, 0.6287067210378087, 0.5385972572236101], lm = src.power / N; let sent = 0;
    for (let i = 0; i < N; i++) {
      let u = (0.5 + (i + 1) * a[0]) % 1, v = (0.5 + (i + 1) * a[1]) % 1; const r2 = (0.5 + (i + 1) * a[2]) % 1, ph = 2 * Math.PI * ((0.5 + (i + 1) * a[3]) % 1);
      let S; if (die.disc) { const rr = Math.sqrt(u), q = 2 * Math.PI * v; S = die.at(rr * Math.cos(q), rr * Math.sin(q)); } else S = die.at(2 * u - 1, 2 * v - 1);
      const s = Math.sqrt(r2), r = throughBack(g, S, [Math.sqrt(1 - r2), s * Math.cos(ph), s * Math.sin(ph)]); if (!r) continue;
      for (let k = 0; k < cells.length; k++) {
        if (cells[k].wall !== r.wall) continue; const t = (x0s[k] - r.p[0]) / r.d[0], y = r.p[1] + t * r.d[1], z = r.p[2] + t * r.d[2], c = cells[k]; if (y < c.y0 || y > c.y1 || z < c.z0 || z > c.z1 || !inPoly(c.poly, y, z, 0)) continue;
        if (t > 0) { per[k].push(Object.assign(r, { lm: r.w * lm })); sent += lm; } break;
      }
    }
    return { per, sent };
  }
  // a facet built for: horizontal centre hc, half spread wh, critical die point S leaving at height v (+ optional vertical half spread wv)
  function design(aim, g, cell, x0, S, hc, wh, v, wv, sgn) {
    const ym = (cell.y0 + cell.y1) / 2, yh = (cell.y1 - cell.y0) / 2, zm = (cell.z0 + cell.z1) / 2, zh = (cell.z1 - cell.z0) / 2;
    return fitFacet(g, cell, S, x0, (y, z) => aim.dir([x0, y, z], hc - (sgn || 1) * wh * (y - ym) / yh, v + (wv || 0) * (z - zm) / zh));
  }
  function footprint(aim, g, cell, f, rays) {
    const H = [], V = [], L = []; for (const r of rays) { const o = throughFacet(g, cell, f, r); if (!o) continue; const q = aim.hv(o.p, o.d); if (!q) continue; H.push(q[0]); V.push(q[1]); L.push(o.w / r.w * r.lm); } return { H, V, L };
  }
  const quant = (A, L, q) => { const id = A.map((_, i) => i).sort((a, b) => A[a] - A[b]), tot = L.reduce((a, b) => a + b, 0); let s = 0; for (const i of id) { s += L[i]; if (s >= q * tot) return A[i]; } return A[id[id.length - 1]]; };
  // the die point whose light lands highest through this facet
  function critical(aim, g, cell, x0, src, base) {
    const die = dieOf(src), cand = []; for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) if (a || b) cand.push(die.at(a, b));
    let best = null; const c = cell.c;
    for (const S of cand) { let v = 0, n = 0; for (const [fy, fz] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) { const y = c[0] + fy * (cell.y1 - cell.y0) / 2, z = c[1] + fz * (cell.z1 - cell.z0) / 2, x = base.x0 + facetX(base.q, y - c[0], z - c[1]), d = rayTo(g, S, [x, y, z], cell.wall); if (!d) continue; const p = [x - d[0], y - d[1], z - d[2]], o = throughFacet(g, cell, base, { p, d, w: 1 }); const hv = o && aim.hv(o.p, o.d); if (hv) { v += hv[1]; n++; } } if (n && (!best || v / n > best.v + 1e-6)) best = { v: v / n, S }; }
    return best ? best.S : [0, 0, 0];
  }

  const FAR = { dir: (P, h, v) => dirHV(h, v), hv: (p, d) => hvOf(d) };      // facets that throw straight onto the road
  const WH = [0, 1.5, 3, 5, 8, 12, 17], DV = [-0.1, 0.05, 0.2, 0.4, 0.7, 1.1, 1.6, 2.4, 3.4];
  const cutLine = (o) => (h) => (h < 0.6 ? o.cutL : h > 1.4 ? o.cutR : o.cutL + (o.cutR - o.cutL) * (h - 0.6) / 0.8);
  function planBlocks(mods, o, log) {
    // mods: [{ O, src }]; blocks of equal LEDs share the geometry and the back rays
    const g = blockGeom({ Ro: o.Ro, F: o.F, rho: o.rho, rin: o.rin, n: o.n, thMax: o.thMax, focus: o.focus }), cells = cellsOf(g, o.rings(g));
    const x0s = cells.map((c) => { const r = Math.hypot(c.c[0], c.c[1]); if (!c.wall) return g.dome(Math.min(g.rin, r)) - (c.ring === 0 && r < 0.1 ? 0.3 : 0); return o.annX(r, g); });
    const kinds = new Map();
    const aimAt = o.aimAt || (() => FAR), okAt = (f, hc, wh) => !o.okAt || o.okAt(mods[f.mi].O, cells[f.k].c, hc, wh);
    const kindOf = (src, O) => { const aim = aimAt(O), key = JSON.stringify([src.shape, src.w, src.h, src.radius, src.roll, o.aimAt ? O : 0]); if (!kinds.has(key)) {
      const br = backRays(g, cells, Object.assign({}, src, { power: 1 }), o.planRays, x0s), base = cells.map((c, k) => {
        if (br.per[k].length < 30) return null; const hb = o.homeH ? o.homeH(O, c.c) : 0, f0 = design(aim, g, c, x0s[k], [0, 0, 0], hb, 0, 0); if (!f0) return null; const S = critical(aim, g, c, x0s[k], src, f0), vars = WH.map((wh) => {
          const f = design(aim, g, c, x0s[k], S, hb, wh, 0, 0, o.sgn(c)); if (!f) return null; const fp = footprint(aim, g, c, f, br.per[k]); if (fp.L.length < 20) return null; fp.H = fp.H.map((h) => h - hb);
          return { wh, fp, top: quant(fp.V, fp.L, o.qTop), h0: quant(fp.H, fp.L, 0.04), h1: quant(fp.H, fp.L, 0.96), lm: fp.L.reduce((a, b) => a + b, 0) }; });
        return vars[0] && { S, vars, hb, blur: quant(vars[0].fp.V, vars[0].fp.L, 0.95) - quant(vars[0].fp.V, vars[0].fp.L, 0.05), lm: vars[0].lm }; });
      kinds.set(key, { base, br }); } return kinds.get(key); };
    const F = []; mods.forEach((m, mi) => { const K = kindOf(m.src, m.O); cells.forEach((c, k) => { if (K.base[k]) F.push({ mi, k, b: K.base[k], pw: m.src.power, lm: K.base[k].lm * m.src.power }); else F.push({ mi, k, b: null, lm: 0 }); }); });
    const live = F.filter((f) => f.b), cut = cutLine(o), lmAll = live.reduce((a, f) => a + f.lm, 0);
    // overhead-sign facets: the blurriest annulus facets, enough of them for o.signLm
    const up = []; { for (const t of o.signH) { const want = t[4]; const c = live.filter((f) => cells[f.k].wall && !f.sign && okAt(f, t[0], t[1])).sort((a, b) => Math.abs(Math.log(a.lm / want)) - Math.abs(Math.log(b.lm / want)) || a.mi - b.mi || a.k - b.k); if (c.length) { c[0].sign = t; up.push(c[0]); } } }
    const rest = live.filter((f) => !f.sign).sort((a, b) => a.b.blur - b.b.blur || a.mi - b.mi || a.k - b.k);
    let T = targetMap(cut, 1), tl = 0; for (let j = 0; j < HB.nv; j++) for (let i = 0; i < HB.nh; i++) tl += T[j * HB.nh + i] * omega(j);
    const kT = Math.min(o.maxGain, lmAll * o.fill / tl); T = T.map((x) => x * kT);
    const CAP = new Uint8Array(T.length); for (let m = 0; m < T.length; m++) CAP[m] = inCap(m) ? 1 : 0;
    const I = new Float64Array(T.length), W = new Float64Array(T.length); for (let j = 0; j < HB.nv; j++) for (let i = 0; i < HB.nh; i++) { const m = j * HB.nh + i; W[m] = omega(j) / Math.pow(T[m] + o.base, o.pow); }
    // candidate placements of one facet as sparse maps, then coordinate descent on the pooled beam
    const HC = []; for (let h = -30; h <= 30; h += 1) HC.push(h);
    const spr = (f, vi, hc, dv, sign, out) => {   // add / remove one placed facet
      const V = f.b.vars[vi], fp = V.fp, lo = hc + V.h0, c = lo > 0.9 ? o.cutR : o.cutL, sh = c - dv - V.top; let n = 0;
      for (let q = 0; q < fp.L.length; q++) { const m = bin(fp.H[q] + hc, fp.V[q] + sh); if (m < 0) continue; const j = Math.floor(m / HB.nh); out(m, sign * fp.L[q] * f.pw / omega(j)); n++; } return n;
    };
    const tmp = new Float64Array(T.length), touched = [];
    const cost = (m, x) => { const e = x - T[m]; return W[m] * (e > 0 ? (CAP[m] ? o.capW : o.over) : 1) * e * e; };
    const tryAt = (f, vi, hc, dv) => { touched.length = 0; let s = 0; spr(f, vi, hc, dv, 1, (m, e) => { if (tmp[m] === 0) touched.push(m); tmp[m] += e; }); let inside = 0; for (const m of touched) { s += cost(m, I[m] + tmp[m]) - cost(m, I[m]); inside += tmp[m] * omega(Math.floor(m / HB.nh)); tmp[m] = 0; } return s + (f.lm - inside) * 0; };
    const place = (f, sign) => spr(f, f.vi, f.hc, f.dv, sign, (m, e) => { I[m] += e; });
    const banned = (f, hc, vi) => f.ban && f.ban.some((b) => Math.abs(b.hc - hc) < 5 && Math.abs(WH[b.vi] - WH[vi]) < 6);
    const sweepOver = (list, sweep) => { for (const f of list) {
      if (f.vi !== undefined) place(f, -1);
      let best = null; const fine = sweep > 0;
      for (let loose = 0; loose < 2 && !best; loose++)
      for (let vi = 0; vi < WH.length; vi++) { if (!f.b.vars[vi]) continue; for (const dv of DV) for (const hc of HC) { if (Math.abs(hc) + WH[vi] > o.maxH) continue; if (!fine && (hc & 1)) continue; if (banned(f, hc, vi) || !(loose || okAt(f, hc, WH[vi]))) continue; if (fine && f.vi !== undefined && Math.abs(hc - f.hc) > 6 && (hc % 3)) continue; const s = tryAt(f, vi, hc, dv); if (!best || s < best.s) best = { s, vi, dv, hc }; } }
      Object.assign(f, { vi: best.vi, dv: best.dv, hc: best.hc }); place(f, 1);
    } };
    for (let sweep = 0; sweep < o.sweeps; sweep++) sweepOver(rest, sweep);
    // build the real facets
    const perMod = mods.map(() => cells.map(() => null));
    const buildAll = () => { for (const f of F) {
      const c = cells[f.k], src = mods[f.mi].src, K = kindOf(src, mods[f.mi].O), aim = aimAt(mods[f.mi].O); let r = null;
      if (f.sign) r = design(aim, g, c, x0s[f.k], [0, 0, 0], ...f.sign.slice(0, 4), o.sgn(c));
      else if (f.b) {
        const V = f.b.vars[f.vi], cv = (f.hc + V.h0 > 0.9 ? o.cutR : o.cutL) - f.dv; let v = cv - V.top;
        let hc = f.hc, wh = V.wh;
        for (let it = 0, tries = 0; it < 3; it++) { const q = design(aim, g, c, x0s[f.k], f.b.S, hc, wh, v, 0, o.sgn(c)); if (!q) { if (r || tries++ > 9) break; hc *= 0.85; wh *= 0.85; it--; if (o.dbg) o.dbg(f, hc); continue; } r = q; const fp = footprint(aim, g, c, r, K.br.per[f.k]); if (fp.L.length < 20) break; const lo = quant(fp.H, fp.L, 0.04), top = quant(fp.V, fp.L, o.qTop), e = (lo > 0.9 ? o.cutR : o.cutL) - f.dv - top; if (Math.abs(e) < 0.01) break; v += e; }
      }
      if (!r) r = { q: [0, 0, 0, 0, 0, 0, 0, 0], x0: x0s[f.k] };
      perMod[f.mi][f.k] = r;
    } };
    const optics = { interaction: 'refract', reflectivity: 0, ior: g.n, iorFront: 1, twoSided: false }; if (o.exact) optics.fresnel = 'exact'; else optics.fresnelT = 0.96;
    let surfaces; const make = () => { buildAll(); surfaces = []; mods.forEach((m, mi) => surfaces.push(...blockSurfaces('B' + mi, m.O, g, cells, perMod[mi], optics))); };
    make();
    // light thrown high by the walls between facets: find which facets do it (a trace), move those facets elsewhere, repeat
    for (let round = 0; round < o.strayRounds && o.stray; round++) {
      const bad = o.stray(surfaces).filter((b) => b.lm > o.strayLm), hit = new Set();
      for (const b of bad) { const m = /^B(\d+)\/(?:f(\d+)|r(\d+)-(\d+))/.exec(b.id); if (!m) continue; for (const k of [m[2], m[3], m[4]]) if (k !== undefined) { const f = F.find((q) => q.mi === +m[1] && q.k === +k); if (f && f.b && !f.sign) hit.add(f); } }
      if (!hit.size) break;
      for (const f of hit) (f.ban = f.ban || []).push({ hc: f.hc, vi: f.vi }); sweepOver([...hit], 1); make();
    }
    if (log) log({ up, g, cells, kT, lmAll, F, I, T, x0s });
    return { surfaces, kT, lmAll, g, nFacets: cells.length };
  }

  const BLOCK = {
    n: 1.49, F: 5, rho: 4, rin: 12, Ro: 24.9, thMax: 80, exact: true, cutL: -0.4, cutR: 0.03, planRays: 120000, qTop: 0.94, fill: 0.85, maxGain: 1.6, over: 0.5, capW: 6, pow: 1.3, sweeps: 3, maxH: 34, base: 1500, strayRounds: 4, strayLm: 0.12, strayRays: 600000, 
    signH: [[-5, 6, 2.3, 1.8, 3], [6, 6, 2.3, 1.8, 3], [2.8, 2.5, 0.7, 0.3, 3]], sgn: (c) => 1,
    rings: (g) => { const a = g.rin, s = (g.Ro - a); return [{ r0: 0, r1: a * 0.33, m: 1, sides: 8 }, { r0: a * 0.33, r1: a * 0.67, m: 8 }, { r0: a * 0.67, r1: a, m: 16 }, { r0: a, r1: a + s * 0.33, m: 16, wall: true }, { r0: a + s * 0.33, r1: a + s * 0.67, m: 16, wall: true }, { r0: a + s * 0.67, r1: g.Ro, m: 32, wall: true }]; },
    annX: (r, g) => g.xDomeRim + 1 + (g.xRim + 2.5 - g.xDomeRim - 1) * Math.min(1, Math.max(0, (r - g.rin) / (g.Ro * 0.9 - g.rin))),
  };

  const SIGN4 = [[-7, 6, 2.5, 1.9, 2.5], [7.5, 6, 2.5, 1.9, 2.5], [0, 6, 2.2, 1.7, 2.5], [2.8, 2.5, 0.7, 0.3, 3]];
  const RINGS5 = (g) => { const a = g.rin, m = a + (g.Ro - a) * 0.5; return [{ r0: 0, r1: a * 0.33, m: 1, sides: 8 }, { r0: a * 0.33, r1: a * 0.67, m: 8 }, { r0: a * 0.67, r1: a, m: 16 }, { r0: a, r1: m, m: 16, wall: true }, { r0: m, r1: g.Ro, m: 16, wall: true }]; };   // fewer, larger facets for lamps with many blocks
  // lumens leaving above 9 deg up, by the surface they leave through: [{ id, lm }], largest first
  function strayFinder(scene, bounces, rays) {
    return (surfaces) => {
      const sc = Object.assign({}, scene, { sim: Object.assign({}, scene.sim, { bounces }) }), P = RF.Engine.prepare(sc, surfaces), G = P.G; P.recordExit = true;
      const c = RF.Engine.newCtx(P, rays, 0); RF.Engine.traceRange(c, 0, rays); const x = c.ex, by = new Map();
      for (let k = 0; k < x.n; k++) {
        const d = [x.d[3 * k], x.d[3 * k + 1], x.d[3 * k + 2]], hv = hvOf(d); if (!(hv[1] > 9 && hv[1] < 27) || Math.abs(hv[0]) > 32) continue;
        const o = [x.o[3 * k] - d[0] * 1e-3, x.o[3 * k + 1] - d[1] * 1e-3, x.o[3 * k + 2] - d[2] * 1e-3]; let id = null, bd = 1e-3;
        for (let i = 0; i < G.n; i++) { const t = RF.Geo.intersect(G.D, G.poly, i, o[0], o[1], o[2], d[0], d[1], d[2], 0, 2e-3); if (t >= 0 && Math.abs(t - 1e-3) < bd) { bd = Math.abs(t - 1e-3); id = G.metas[i].id; } }
        if (id) { id = id.replace(/\.\d+$/, ''); by.set(id, (by.get(id) || 0) + x.e[k]); }
      }
      return [...by].map(([id, lm]) => ({ id, lm })).sort((a, b) => b.lm - a.lm || (a.id < b.id ? -1 : 1));
    };
  }

  // ------------------------------------------------------------------ projector: faceted TIR collectors -> cut-off shutter -> one aspheric lens
  /* The planner works on the road (h, v).  In a projector a point (y, z) of the focal surface goes to h = +57.3 y / f (right = +), v = -57.3 z / f,
   * so "the die point that lands highest on the road" is the one that lands lowest on the shutter edge.                        */
  const LENS50 = { f: 50, n: 1.49, R1: 150, R2: -27.9989, k2: -0.9, t: 20, xf: -38.75, curve: 4 / 256 };       // solved by ray tracing for f = 50 mm; scaled
  function projector(input, o, stray) {
    const env = input.envelope, front = env.center[0] + env.half[0], Rh = Math.min(env.half[1], env.half[2]), k = o.f / 50;
    const L = { r: Rh - 1, R1: LENS50.R1 * k, R2: LENS50.R2 * k, t: LENS50.t * k, x2: front - 1.5 }; L.x1 = L.x2 - L.t; const xF = L.x1 + LENS50.xf * k, cv = LENS50.curve / k, D = R2D / o.f;
    const xs = (y) => xF + cv * Math.min(20, Math.abs(y)) ** 2;
    const lensY = (p, d) => { const t = (L.x1 - p[0]) / d[0]; return [p[1] + t * d[1], p[2] + t * d[2]]; };
    const aimAt = (O) => ({
      dir: (P, h, v) => { const y = h / D, z = -v / D; return unit([xs(y) - O[0] - P[0], y - O[1] - P[1], z - O[2] - P[2]]); },
      hv: (p0, d) => { if (d[0] <= 0.05) return null; const p = add(p0, O); let y = 0, z = 0; for (let i = 0; i < 4; i++) { const t = (xs(y) - p[0]) / d[0]; y = p[1] + t * d[1]; z = p[2] + t * d[2]; } const q = lensY(p, d); if (Math.hypot(q[0], q[1]) > L.r) return null; return [y * D, -z * D]; },
    });
    const okAt = (O, c, hc, wh) => { const y0 = O[1] + c[0], z0 = O[2] + c[1], x0 = O[0] + o.F * 5.3; for (const h of [hc - wh, hc + wh]) { const y = h / D, d = [xs(y) - x0, y - y0, -z0], q = lensY([x0, y0, z0], d); if (Math.hypot(q[0], q[1]) > L.r * 0.93) return false; } return true; };
    const homeH = (O, c) => { const x0 = O[0] + o.F * 5.3, r = (L.x1 - xF) / (xF - x0); return 0.7 * D * (O[1] + c[0]) * r / (1 + r); };      // where this facet's light passes the middle of the lens
    const mods = input.sources.map((s) => ({ O: s.pos, src: s }));
    const absorb = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true }, parts = [];
    // shutter: strips along the focal surface; upper edge = the cut-off, an overhead-sign window below the edge strip, then a solid plate
    const zc = (y) => -cutLine(o)(y * D) / D, ys = [-30, -22, -16, -11, -7, -3.5, 0, 0.6 / D, 1.4 / D, 3.3 / D, 7, 11, 16, 22, 30], strip = (id, y0, y1, a, b) => {
      const q = [[xs(y0), y0, a(y0)], [xs(y1), y1, a(y1)], [xs(y1), y1, b(y1)], [xs(y0), y0, b(y0)]], P = mul(q.reduce(add, [0, 0, 0]), 0.25), e = sub(q[1], q[0]), n = unit([e[1], -e[0], 0]);
      parts.push({ type: 'plane', id, P, n, clip: { kind: 'poly', pts3: q }, optics: absorb }); };
    const lim = (y) => -Math.sqrt(Math.max(0, (Rh - 0.6) ** 2 - y * y));
    for (let i = 0; i + 1 < ys.length; i++) { const y0 = ys[i], y1 = ys[i + 1], up = (d) => (y) => zc(y) - d / D; const slot = y0 * D > 0.5 && y1 * D < 3.4;                     // 0.5U 1R-3R needs 500-2,700 cd: a slot in the edge strip there
      if (slot) { strip('shutter/a' + i, y0, y1, zc, up(o.slot[0])); strip('shutter/s' + i, y0, y1, up(o.slot[1]), up(o.win[0])); } else strip('shutter/a' + i, y0, y1, zc, up(o.win[0]));
      if (Math.max(Math.abs(y0), Math.abs(y1)) * D > o.win[2] + 0.1) strip('shutter/w' + i, y0, y1, up(o.win[0]), up(o.win[1])); strip('shutter/b' + i, y0, y1, up(o.win[1]), lim); }
    const lens = { type: 'lens', id: 'lens', O: [0, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], r: L.r, front: { z: L.x1, R: L.R1 }, back: { z: L.x2, R: L.R2, k: LENS50.k2 }, ior: LENS50.n, fresnel: 'exact' };
    parts.push(lens);
    // lens barrel: the opaque tube every projector has; without it light that misses the lens leaves past its rim
    const tube = (id, z0, r0, z1, r1) => parts.push({ type: 'rev', id, O: [0, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], seg: { kind: 'line', z0, r0, z1, r1 }, front: 1, optics: absorb });
    const xb = env.center[0] - env.half[0] + 0.5, xEdge = L.x2 - 17.5 * k; tube('barrel/tube', xb, Rh - 0.2, xEdge, Rh - 0.2); tube('barrel/ring', xEdge, L.r - 0.02, xEdge, Rh - 0.2);
    const p = planBlocks(mods, Object.assign({}, o, { aimAt, okAt, homeH, focus: xF, stray: stray && ((s) => stray(s.concat(parts))) }), o.log);
    return Object.assign(p, { surfaces: p.surfaces.concat(parts), L, xF });
  }
  const PROJ = Object.assign({}, BLOCK, { f: 55, F: 3, rho: 2.4, rin: 7.2, Ro: 15.4, cutR: 0.14, win: [1.4, 4.8, 13], slot: [0.3, 0.95], signH: [[-5, 5.5, 3, 1.7, 2.2], [5, 5.5, 3, 1.7, 2.2], [2, 3.5, 2.2, 1.1, 1.1]], qTop: 0.9, strayRounds: 0, maxH: 26, fill: 0.7,
    annX: (r, g) => g.xDomeRim + 0.6 + (g.xRim + 1.5 - g.xDomeRim - 0.6) * Math.min(1, Math.max(0, (r - g.rin) / (g.Ro * 0.9 - g.rin))) });

  const scaled = (o, Ro) => { const k = Ro / 24.9; return Object.assign({}, o, { Ro, F: 5 * k, rho: 4 * k, rin: 12 * k }); };
  RF.Solvers.register({
    id: 'led-facet', name: 'LED faceted TIR (block / projector)', version: '1.0', modes: ['spec'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve(input, settings, tools) {
      const env = input.envelope, src = input.sources && input.sources.length ? input.sources : [input.source], c = env.center, h = env.half;
      const bad = src.find((s) => s.kind !== 'planar' || s.axis[0] < 0.999); if (bad) throw new Error('led-facet needs planar LEDs that face forward (+x)');
      const scene = tools.scene || { source: src[0], emitters: src.slice(1).map((s, i) => Object.assign({ id: 'e' + i, enabled: true }, s)), envelope: env, target: input.target, sim: { rays: 500000, res: 100, bounces: 3, floor: 0.01, seed: input.seed } };
      let gap = Infinity; for (let i = 0; i < src.length; i++) for (let j = 0; j < i; j++) gap = Math.min(gap, dist(src[i].pos, src[j].pos));
      const wall = Math.min(...src.map((s) => (env.shape === 'cylinder' ? h[1] - Math.hypot(s.pos[1] - c[1], s.pos[2] - c[2]) : Math.min(h[1] - Math.abs(s.pos[1] - c[1]), h[2] - Math.abs(s.pos[2] - c[2])))));
      const depth = c[0] + h[0] - Math.max(...src.map((s) => s.pos[0]));
      if (depth > 85) {
        const o = scaled(PROJ, Math.min(gap / 2 - 0.6, wall - 0.8)), r = projector(Object.assign({}, input, { sources: src }), o, null);
        return { surfaces: r.surfaces, needs: { bounces: 10 }, notes: ['projector: ' + src.length + ' faceted TIR collector(s), radius ' + o.Ro.toFixed(1) + ' mm, shutter at x = ' + r.xF.toFixed(1) + ' mm, lens f = ' + o.f + ' mm'] };
      }
      const Ro = Math.min(24.9, gap / 2 - 0.2, wall - 0.1, (depth - 1) / 1.37), o = scaled(BLOCK, Ro); if (src.length > 2) { o.rings = RINGS5; o.strayRounds = 5; o.strayLm = 0.06; o.signH = SIGN4; }
      o.stray = strayFinder(scene, 12, o.strayRays * Math.min(2, src.length));
      const r = planBlocks(src.map((s) => ({ O: s.pos, src: s })), o);
      return { surfaces: r.surfaces, needs: { bounces: 12 }, notes: [src.length + ' faceted TIR block(s), radius ' + Ro.toFixed(1) + ' mm, ' + r.nFacets + ' facets each'] };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
