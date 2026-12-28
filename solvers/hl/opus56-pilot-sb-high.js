/* Flux headlamp bench: opus56-pilot-sb-high's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-pilot-sb-high--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* sb7-high — 7" sealed-beam HIGH beam: one true paraboloid + one closed fluted cover lens.
 * The lens has a flat front face; its inner face is a grid of cells, each an exact quadric (prism tilt + flute curvature) over a
 * rectangle of the aperture, joined by glass risers. Every cell's four numbers (aim h, v and half-spread sh, sv in degrees) are chosen
 * by a seeded annealer on a filament-image model of the far field; objective: UB2 with margin, then 5 lux reach on 18 roads. */
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const LAMP = { r: 85, f: 25 };                       // the brief: fixed paraboloid
  const rng = (seed) => { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

  // ---------------- far-field grid (model) ----------------
  const ST = 0.25, H0 = -30, NH = 240, V0 = -10, NV = 80;          // bin centres H0 + (i + .5) ST
  const BN = 64, B0 = -8;                                           // one cell's own image, before the lens: +-8 deg

  // image of the filament seen through mirror points (y, z): cd per bin of deviation from +x
  function cellBase(src, cell, T) {
    const f = LAMP.f, E = new Float64Array(BN * BN), Lm = src.power / (Math.PI * 2 * Math.PI * src.radius * (src.length + src.radius));   // lm / (sr mm2)
    const NS = 3, NA = 20, NL = 22, NC = 3, dB = (ST * D2R) ** 2; let m = 0;
    const pts = []; for (let a = 0; a < NS; a++) for (let b = 0; b < NS; b++) { const y = cell.y0 + (a + 0.5) / NS * (cell.y1 - cell.y0), z = cell.z0 + (b + 0.5) / NS * (cell.z1 - cell.z0); if (Math.hypot(y, z) <= LAMP.r) pts.push([y, z]); }
    const dAm = (cell.y1 - cell.y0) * (cell.z1 - cell.z0) / (NS * NS);
    const S = [], fr = RF.Source.frame(src), W3 = (q) => [0, 1, 2].map((k) => q[0] * fr.a[k] + q[1] * fr.u[k] + q[2] * fr.v[k]);   // the filament's own axis (transverse, +y, in this lamp)
    for (let i = 0; i < NA; i++) { const t = (i + 0.5) / NA * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t); for (let j = 0; j < NL; j++) S.push([((j + 0.5) / NL - 0.5) * src.length, src.radius * c, src.radius * s, 0, c, s, 2 * Math.PI * src.radius * src.length / (NA * NL)]); }
    for (const e of [-1, 1]) for (let i = 0; i < 8; i++) for (let j = 0; j < NC; j++) { const r = src.radius * Math.sqrt((j + 0.5) / NC), t = (i + 0.5) / 8 * 2 * Math.PI; S.push([e * src.length / 2, r * Math.cos(t), r * Math.sin(t), e, 0, 0, Math.PI * src.radius ** 2 / (8 * NC)]); }
    for (let i = 0; i < S.length; i++) { const q = S[i], p = W3(q), m3 = W3(q.slice(3, 6)); S[i] = [...p, ...m3, q[6]]; }
    for (const [y, z] of pts) {
      const x = -f + (y * y + z * z) / (4 * f), ng = Math.hypot(2 * f, y, z), n = [2 * f / ng, -y / ng, -z / ng];   // mirror normal, into the lamp
      for (const s of S) {
        const d = [x - s[0], y - s[1], z - s[2]], r = Math.hypot(...d), u = d.map((q) => q / r), cs = u[0] * s[3] + u[1] * s[4] + u[2] * s[5]; if (cs <= 0) continue;
        const cm = -(u[0] * n[0] + u[1] * n[1] + u[2] * n[2]), o = [0, 1, 2].map((k) => u[k] + 2 * cm * n[k]);
        const w = Lm * cs * s[6] * cm * (dAm / n[0]) / (r * r) * T / dB;
        const h = (-Math.asin(o[1]) * R2D - B0) / ST - 0.5, v = (Math.asin(o[2]) * R2D - B0) / ST - 0.5, i = Math.floor(h), j = Math.floor(v), a = h - i, b = v - j;
        if (i < 0 || j < 0 || i >= BN - 1 || j >= BN - 1) continue;
        E[j * BN + i] += w * (1 - a) * (1 - b); E[j * BN + i + 1] += w * a * (1 - b); E[(j + 1) * BN + i] += w * (1 - a) * b; E[(j + 1) * BN + i + 1] += w * a * b; m += w;
      }
    }
    return m > 0 ? E : null;
  }
  // the image after the lens: shifted by (h, v) and smeared over +-sh, +-sv. Returns { i0, i1, j0, j1, E }
  const cum = new Float64Array(BN + 1);
  const cAt = (x) => { if (x <= 0) return 0; if (x >= BN) return cum[BN]; const i = Math.floor(x), a = x - i; return cum[i] * (1 - a) + cum[i + 1] * a; };
  function render(base, p) {
    const sh = Math.max(p.sh, ST / 2) / ST, sv = Math.max(p.sv, ST / 2) / ST, jm = (p.v + B0 - V0) / ST, im = (p.h + B0 - H0) / ST;
    const j0 = Math.max(0, Math.floor(jm - sv)), j1 = Math.min(NV, Math.ceil(jm + BN + sv)), i0 = Math.max(0, Math.floor(im - sh)), i1 = Math.min(NH, Math.ceil(im + BN + sh)), nj = j1 - j0, ni = i1 - i0;
    const T = new Float64Array(nj * BN), E = new Float32Array(nj * ni);
    for (let i = 0; i < BN; i++) { for (let j = 0; j < BN; j++) cum[j + 1] = cum[j] + base[j * BN + i]; if (cum[BN] === 0) continue; for (let j = 0; j < nj; j++) { const x = j0 + j + 0.5 - jm; T[j * BN + i] = (cAt(x + sv) - cAt(x - sv)) / (2 * sv); } }
    for (let j = 0; j < nj; j++) { for (let i = 0; i < BN; i++) cum[i + 1] = cum[i] + T[j * BN + i]; if (cum[BN] === 0) continue; for (let i = 0; i < ni; i++) { const x = i0 + i + 0.5 - im; E[j * ni + i] = (cAt(x + sh) - cAt(x - sh)) / (2 * sh); } }
    return { i0, j0, ni, nj, E };
  }
  function add(G, c, k) { for (let j = 0; j < c.nj; j++) { const o = (c.j0 + j) * NH; for (let i = 0; i < c.ni; i++) { const e = c.E[j * c.ni + i]; if (e !== 0) { const q = c.i0 + i; G[o + q] += k * e; G[o + NH - 1 - q] += k * e; } } } }   // the cell and its mirror twin
  function at(G, h, v) { const x = (h - H0) / ST - 0.5, y = (v - V0) / ST - 0.5, i = Math.floor(x), j = Math.floor(y); if (i < 0 || j < 0 || i >= NH - 1 || j >= NV - 1) return 0; const a = x - i, b = y - j, k = j * NH + i; return (G[k] * (1 - a) + G[k + 1] * a) * (1 - b) + (G[k + NH] * (1 - a) + G[k + NH + 1] * a) * b; }

  // ---------------- the roads: 5 lux, both lane edges, two lamps 0.65 m up, sensor 0.25 m up ----------------
  const ROADS = [['R', 0, 170, 0.18], ['L', 0, 150, 0.12], ['c', 1000, 140, 0.15], ['c', 500, 110, 0.15], ['c', 350, 95, 0.10], ['c', 250, 82, 0.10], ['c', 150, 63, 0.10], ['c', 100, 50, 0.05], ['c', 75, 42, 0.05]];
  function stations() {
    const out = [];
    for (const [k, R, full, w] of ROADS) for (const sd of k === 'c' ? [-1, 1] : [0]) {
      const line = { full, w: k === 'c' ? w : w, k, R, sd, s: [], q: [] };
      for (let s = k === 'L' ? 15 : 10; s < (R ? Math.min(250, R * 1.5) : 250); s *= 1.035) {
        let p, t; if (R) { const a = s / R; t = [Math.cos(a), Math.sin(a)]; p = [R * Math.sin(a) - sd * 1.65 * t[1], R * (1 - Math.cos(a)) + sd * 1.65 * t[0]]; } else { t = [1, 0]; p = [s, k === 'R' ? -1.65 : 4.95]; }
        for (const L of [0.7, -0.7]) { const dy = p[1] - L, dz = -0.4, r = Math.hypot(p[0], dy, dz); line.q.push(-Math.atan2(dy, p[0]) * R2D, Math.asin(dz / r) * R2D, (p[0] * t[0] + dy * t[1]) / r / (r * r)); }
        line.s.push(s);
      }
      out.push(line);
    }
    return out;
  }
  function reachOf(G, l, pitch) {
    let prev = NaN;
    for (let i = 0; i < l.s.length; i++) { const o = 6 * i, q = l.q, E = at(G, q[o], q[o + 1] + pitch) * q[o + 2] + at(G, q[o + 3], q[o + 4] + pitch) * q[o + 5]; if (E < 5) { if (!i) return 5 + E; const a = Math.log(prev / 5) / Math.log(prev / Math.max(E, 0.01)); return l.s[i - 1] + a * (l.s[i] - l.s[i - 1]); } prev = E; }
    return l.s[l.s.length - 1];
  }
  // geometric-mean reach relative to `full`, over car pitches (robust > 0: dips and load)
  function roadScore(G, lines, pitches) {
    let U = 0; for (const [p, wp] of pitches) for (let i = 0; i < lines.length; i++) { let d = reachOf(G, lines[i], p); if (lines[i].k === 'c') { d = Math.min(d, reachOf(G, lines[i + 1], p)); i++; } U += wp * lines[i].w * Math.log(d / lines[i].full); }
    return U;
  }
  function specScore(G, items, s) {
    let pen = 0;
    for (const it of items) {
      if (it.kind !== 'point') continue; const x = Math.max(at(G, it.h, it.v), 1);
      if (it.min) pen += Math.max(0, Math.log(it.min * (1 + s.margin) / x)) * 1.5;
      if (it.max) pen += Math.max(0, Math.log(x / (it.max * (1 - s.maxMargin)))) * 4;
    }
    return pen;
  }
  // light no regulation row asks for: a usable foreground (so 10-30 m stays lit when the car pitches) and the far sides
  // A dense surface, not a few points: with points the annealer lit only the points (4D V 2.1 kcd, 4D 3R 0.1 kcd).
  const FLOOR = []; for (const [v, cd] of [[-2.5, 3500], [-3, 2500], [-3.5, 1800], [-4, 1300], [-5, 700]]) for (let h = 0; h <= 18; h += 1.5) FLOOR.push([h, v, cd * Math.exp(-((h / 14) ** 2))]);
  for (const [v, k] of [[0.5, 0.5], [0, 1], [-1, 1], [-2, 0.6]]) for (let h = 14; h <= 26; h += 1.5) FLOOR.push([h, v, k * 8000 * Math.exp(-(h - 14) / 5)]);
  for (const [v, cd] of [[1.5, 2500], [2, 1200]]) for (let h = 0; h <= 9; h += 1.5) FLOOR.push([h, v, cd * Math.exp(-((h / 8) ** 2))]);
  function floorScore(G, s) { let p = 0; for (const [h, v, cd] of FLOOR) p += Math.max(0, Math.log(cd / Math.max(at(G, h, v), 30))); return s.floorW * p / FLOOR.length; }
  function shape(G, s) {   // peak cap, foreground share, ripple
    let pk = 0, all = 0, fg = 0, up = 0, rip = 0, base = 0;
    for (let j = 0; j < NV; j++) { const v = V0 + (j + 0.5) * ST; for (let i = NH >> 1; i < NH; i++) { const e = G[j * NH + i]; if (e > pk) pk = e; all += e; if (v < -4) fg += e; if (v > 3) up += e; if (v > -4 && v < 2 && i < NH - 30) { rip += Math.abs(G[j * NH + i + 2] + G[j * NH + i - 2] - 2 * e); base += e; } } }
    return 4 * Math.max(0, Math.log(pk / s.peakCap)) + s.fgW * Math.max(0, fg / all - 0.04) + s.fgW * up / all + s.ripW * rip / base;
  }

  // ---------------- lens geometry ----------------
  // surface slopes dx/dy, dx/dz of the inner face that send a +x ray out of the flat front at (h, v)
  function slopes(h, v, n) { const ty = -Math.sin(h * D2R) * Math.cos(v * D2R), tz = Math.sin(v * D2R), k = Math.sqrt(n * n - ty * ty - tz * tz) - 1; return [-ty / k, -tz / k]; }
  function shapeCell(c, p, n) {
    const a = slopes(p.h - p.sh, p.v, n)[0], b = slopes(p.h + p.sh, p.v, n)[0], d = slopes(p.h, p.v - p.sv, n)[1], e = slopes(p.h, p.v + p.sv, n)[1], w = c.y1 - c.y0, t = c.z1 - c.z0;
    return { gy: (a + b) / 2, gz: (d + e) / 2, cy: Math.abs(b - a) / w, cz: Math.abs(e - d) / t, y: (c.y0 + c.y1) / 2, z: (c.z0 + c.z1) / 2 };   // both curvatures > 0: convex flutes
  }
  const sag = (q, y, z) => { const a = y - q.y, b = z - q.z; return q.gy * a + q.gz * b + q.cy * a * a / 2 + q.cz * b * b / 2 + (q.x || 0); };
  function clipCircle(poly, R, N) { for (let k = 0; k < N; k++) { const t = (k + 0.5) / N * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t), d = (p) => R - p[0] * c - p[1] * s, out = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], da = d(a), db = d(b); if (da >= 0) out.push(a); if ((da >= 0) !== (db >= 0)) { const u = da / (da - db); out.push([a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])]); } } poly = out; if (poly.length < 3) return []; } return poly; }

  function buildLens(cells, F, s, env) {
    const n = s.ior, glass = { interaction: 'refract', ior: n, fresnelT: 0.96 }; if (s.fresnel) glass.fresnel = 'exact';
    const black = { interaction: 'absorb', reflectivity: 0, twoSided: true }, f = LAMP.f, a = LAMP.r, xr = a * a / (4 * f) - f, RW = a + 0.5, out = [];
    const map = new Map(); let lo = 0, hi = 0;
    for (const c of cells) for (const m of [1, -1]) {
      const cc = m > 0 ? c : { y0: -c.y1, y1: -c.y0, z0: c.z0, z1: c.z1 }, p = m > 0 ? c.p : Object.assign({}, c.p, { h: -c.p.h }), q = shapeCell(cc, p, n);   // y > 0 is the left half; h > 0 is right
      const cs = [[cc.y0, cc.z0], [cc.y1, cc.z0], [cc.y1, cc.z1], [cc.y0, cc.z1]], poly = clipCircle(cs, RW + 0.4, 72); if (!poly.length) continue;
      const v = cs.map((k) => sag(q, k[0], k[1])).concat(0), a0 = Math.min(...v), a1 = Math.max(...v); q.x = -(a0 + a1) / 2; lo = Math.min(lo, (a0 - a1) / 2); hi = Math.max(hi, (a1 - a0) / 2);
      map.set((m > 0 ? c.i : -1 - c.i) + ',' + c.j, { q, poly, c: cc });
    }
    const x0 = xr + 0.3 - lo, xf = x0 + hi + s.minGlass, W = [1, 0, 0], P = (x, y, z) => [F[0] + x, F[1] + y, F[2] + z];
    for (const o of map.values()) o.q.x += x0;
    for (const [k, { q, poly }] of map) out.push({ type: 'quad', id: 'cell_' + k, P: P(q.x, q.y, q.z), n: [-1, 0, 0], ref: [0, 1, 0], clip: { kind: 'poly', pts3: poly.map((t) => P(q.x, t[0], t[1])) }, quadric: { A: [-q.cy / 2, -q.cz / 2, 0, 0, 0, 0], b: [-q.gy, q.gz, -1] }, optics: glass });
    // risers: glass walls where two neighbours differ in height
    const riser = (id, A, B, pt, t0, t1, nrm, K) => {
      const face = (nm, pts, dir) => out.push({ type: 'plane', id: nm, P: pts[0], n: nrm.map((t) => t * dir), clip: { kind: 'poly', pts3: pts }, optics: glass });
      for (let i = 0; i < K; i++) {
        const u = t0 + (t1 - t0) * i / K, w = t0 + (t1 - t0) * (i + 1) / K, g = (q, t) => { const [y, z] = pt(t); return sag(q, y, z); }, X = (x, t) => { const [y, z] = pt(t); return P(x, y, z); };
        const a0 = g(A, u), a1 = g(A, w), b0 = g(B, u), b1 = g(B, w), d0 = b0 - a0, d1 = b1 - a1, e = 1e-4; if (Math.abs(d0) < e && Math.abs(d1) < e) continue;
        if (d0 * d1 >= 0) face(id + '_' + i, [X(a0, u), X(a1, w), X(b1, w), X(b0, u)].filter((p, k2) => !(k2 === 2 && Math.abs(d1) < e) && !(k2 === 3 && Math.abs(d0) < e)), d0 + d1 > 0 ? 1 : -1);
        else { const m = u + (w - u) * d0 / (d0 - d1), xm = g(A, m); if (Math.abs(d0) > e) face(id + '_' + i + 'a', [X(a0, u), X(xm, m), X(b0, u)], d0 > 0 ? 1 : -1); if (Math.abs(d1) > e) face(id + '_' + i + 'b', [X(xm, m), X(a1, w), X(b1, w)], d1 > 0 ? 1 : -1); }
      }
    };
    const chord = (t) => { const r = RW + 0.4; return Math.abs(t) >= r ? 0 : Math.sqrt(r * r - t * t); };
    for (const [k, A] of map) {   // d > 0: A's glass starts nearer the bulb, so its wall faces B (+y or +z)
      const [i, j] = k.split(',').map(Number), B = map.get((i + 1) + ',' + j), C = map.get(i + ',' + (j + 1));
      if (B) { const y = A.c.y1, m = chord(y), z0 = Math.max(A.c.z0, -m), z1 = Math.min(A.c.z1, m); if (z1 > z0) riser('ry_' + k, A.q, B.q, (t) => [y, t], z0, z1, [0, 1, 0], 2); }
      if (C) { const z = A.c.z1, m = chord(z), y0 = Math.max(A.c.y0, -m), y1 = Math.min(A.c.y1, m); if (y1 > y0) riser('rz_' + k, A.q, C.q, (t) => [t, z], y0, y1, [0, 0, 1], 4); }
    }
    out.push({ type: 'plane', id: 'lens_front', P: P(xf, 0, 0), n: W, clip: { kind: 'disc', r: RW }, optics: glass });
    out.push({ type: 'rev', id: 'lens_edge', O: F.slice(), W, seg: { kind: 'line', z0: xr + 0.2, r0: RW, z1: xf, r1: RW }, optics: black });
    out.push({ type: 'rev', id: 'rim_seal', O: F.slice(), W, seg: { kind: 'line', z0: xr + 0.001, r0: a, z1: xr + 0.2, r1: RW }, optics: black });
    if (env && F[0] + xf > env.center[0] + env.half[0]) throw new Error('lens needs ' + (F[0] + xf).toFixed(1) + ' mm along x, the envelope ends at ' + (env.center[0] + env.half[0]).toFixed(1));
    return { surfaces: out, thick: hi - lo + s.minGlass, relief: hi - lo, xf };
  }

  // ---------------- annealer ----------------
  function design(input, s, tools) {
    const src = input.source, T = input.limits.reflectivity * 0.96 * 0.96, a = LAMP.r, w = s.cellW, t = s.cellH, cells = [], ni = Math.ceil(a / w), nj = Math.ceil(a / t);
    for (let i = 0; i < ni; i++) for (let j = -nj; j < nj; j++) { const c = { i, j, y0: i * w, y1: (i + 1) * w, z0: j * t, z1: (j + 1) * t }; const near = Math.hypot(c.y0, Math.min(Math.abs(c.z0), Math.abs(c.z1))); if (near >= a + 0.9) continue; c.base = cellBase(src, c, T); c.p = Object.assign({ h: 0, v: -0.3, sh: 3, sv: 0.3 }, s.force); cells.push(c); }
    const live = cells.filter((c) => c.base), G = new Float64Array(NH * NV), rand = rng((input.seed || 1) * 7919 + 17), lines = stations();
    const items = (input.spec && input.spec.items) || [], pitches = s.pitch > 0 ? [[0, 0.5], [s.pitch, 0.25], [-s.pitch, 0.25]] : [[0, 1]];
    const U = () => roadScore(G, lines, pitches) - specScore(G, items, s) - shape(G, s) - floorScore(G, s);
    for (const c of live) { c.R = render(c.base, c.p); add(G, c.R, 1); }
    let u = U(), best = u, keep = live.map((c) => Object.assign({}, c.p)); const N = s.iters, gs = () => (rand() + rand() + rand() - 1.5) * 1.4;
    const lim = (p) => { p.sh = Math.max(0.1, Math.min(s.maxH, p.sh)); p.sv = Math.max(0.1, Math.min(2.5, p.sv)); p.h = Math.max(-s.maxH + p.sh, Math.min(s.maxH - p.sh, p.h)); p.v = Math.max(-4, Math.min(3, p.v)); return p; };
    for (let k = 0; k < N; k++) {
      const fr = k / N, temp = s.t0 * Math.pow(s.t1 / s.t0, fr), big = 1 - 0.85 * fr, r = rand(), c = live[Math.floor(rand() * live.length)], swap = r < 0.12 ? live[Math.floor(rand() * live.length)] : null; let P1;
      if (swap && swap !== c) P1 = [[c, Object.assign({}, swap.p)], [swap, Object.assign({}, c.p)]];
      else { const p = Object.assign({}, c.p); if (r < 0.45) p.h += gs() * 5 * big; if (r > 0.3 && r < 0.75) p.sh *= Math.exp(gs() * 0.9 * big); if (r > 0.65) p.v += gs() * 1.2 * big; if (r > 0.92) p.sv *= Math.exp(gs()); P1 = [[c, lim(p)]]; }
      const old = P1.map(([q]) => [q.p, q.R]);
      for (const [q, p] of P1) { add(G, q.R, -1); q.p = p; q.R = render(q.base, p); add(G, q.R, 1); }
      const u1 = U();
      if (u1 >= u || rand() < Math.exp((u1 - u) / temp)) { u = u1; if (u > best) { best = u; keep = live.map((q) => Object.assign({}, q.p)); } }
      else P1.forEach(([q], i) => { add(G, q.R, -1); q.p = old[i][0]; q.R = old[i][1]; add(G, q.R, 1); });
      if (tools.progress && k % 5000 === 0) tools.progress(k / N);
    }
    live.forEach((c, i) => { c.p = keep[i]; });
    G.fill(0); for (const c of live) add(G, render(c.base, c.p), 1);
    return { cells, G, best, lines };
  }

  RF.Solvers.register({
    id: 'sb7-high', name: 'Sealed beam 7" high: annealed fluted lens', version: '0.1', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'cellW', label: 'Cell width (mm)', type: 'number', min: 3, max: 30, step: 0.5, default: 8.6 },
      { key: 'cellH', label: 'Cell height (mm)', type: 'number', min: 3, max: 30, step: 0.5, default: 8.6 },
      { key: 'iters', label: 'Annealing steps', type: 'number', min: 0, max: 2000000, step: 1000, default: 250000 },
      { key: 'pitch', label: 'Car pitch to survive (deg)', type: 'number', min: 0, max: 3, step: 0.1, default: 0.5 },
      { key: 'maxH', label: 'Widest aim (deg)', type: 'number', min: 5, max: 28, step: 1, default: 26 },
      { key: 'margin', label: 'Margin over minimums', type: 'number', min: 0, max: 1, step: 0.05, default: 0.25 },
      { key: 'maxMargin', label: 'Margin under maximums', type: 'number', min: 0, max: 0.5, step: 0.01, default: 0.07 },
      { key: 'peakCap', label: 'Brightest spot (cd)', type: 'number', min: 40000, max: 400000, step: 1000, default: 72000 },
      { key: 'fgW', label: 'Foreground / sky weight', type: 'number', min: 0, max: 10, step: 0.1, default: 1 },
      { key: 'floorW', label: 'Foreground and far-side floor weight', type: 'number', min: 0, max: 5, step: 0.05, default: 1 },
      { key: 'ripW', label: 'Ripple weight', type: 'number', min: 0, max: 10, step: 0.1, default: 0.6 },
      { key: 't0', label: 'Start temperature', type: 'number', min: 0, max: 1, step: 0.001, default: 0.01 },
      { key: 't1', label: 'End temperature', type: 'number', min: 0, max: 1, step: 0.00001, default: 0.00003 },
      { key: 'ior', label: 'Glass index', type: 'number', min: 1.4, max: 1.7, step: 0.01, default: 1.5 },
      { key: 'minGlass', label: 'Thinnest glass (mm)', type: 'number', min: 1, max: 10, step: 0.5, default: 3 },
      { key: 'fresnel', label: 'Exact Fresnel (stray light)', type: 'checkbox', default: false },
    ],
    solve(input, s, tools) {
      const F = input.source.pos.slice(), d = design(input, s, tools), lens = buildLens(d.cells, F, s, input.envelope);
      const mirror = { type: 'rev', id: 'reflector', O: F, W: [1, 0, 0], seg: { kind: 'conic', zv: -LAMP.f, R: 2 * LAMP.f, k: -1, r0: 0, r1: LAMP.r }, front: -1, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity } };
      const reach = d.lines.map((l) => (l.k === 'c' ? l.R + (l.sd < 0 ? 'o' : 'i') : 'straight' + l.k) + ' ' + reachOf(d.G, l, 0).toFixed(0)).join(' ');
      return { surfaces: [mirror].concat(lens.surfaces), needs: { bounces: s.fresnel ? 16 : 8 }, notes: ['model: objective ' + d.best.toFixed(4) + ' | reach ' + reach, 'lens: ' + 2 * d.cells.length + ' cells, thickest glass ' + lens.thick.toFixed(1) + ' mm, relief of the fluted face ' + lens.relief.toFixed(1) + ' mm, front face at x = ' + lens.xf.toFixed(1) + ' mm'], ...(s.debug ? { model: d } : {}) };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
