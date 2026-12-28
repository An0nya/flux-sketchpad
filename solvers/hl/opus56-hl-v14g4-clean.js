/* Flux headlamp bench: opus56-hl-v14g4-clean's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-hl-v14g4-clean--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* facet-fit: a segmented reflector low beam for axial single-filament bulbs (FMVSS 108 LB2V), reflector facets only.
 *
 * 1. Shell: confocal paraboloid sectors around the bulb (each sector its own focal length, as large as the housing allows), cut into cells.
 * 2. Every cell is one two-curvature facet: collimating in the vertical, a chosen horizontal fan. Its design source point is the filament point whose
 *    image is the TOP of the filament image, so the facet's aim (h, v) says where the upper edge of its light sits.
 * 3. Per facet and fan, the far-field patch is integrated once (filament skin x facet, quasi-random) into a small map; moving the aim shifts the map.
 * 4. The aims and fans of all facets are then searched together (seeded annealing) on a model of what the lamp is for: the regulation rows, 5 lx reach on the
 *    straight and on bends, oncoming glare on flat / dipping / curved / crested roads, evenness, light used; for the nominal bulb and for displaced bulbs.
 * 5. The finished lamp is traced; the difference between trace and model (shadowing, direct light) is added to the model and the search continues briefly.
 * Deterministic: seeded generator, fixed step counts, no clock. */
(function (root) {
  'use strict';
  const RF = root.RF, V = RF.V, D2R = Math.PI / 180, R2D = 180 / Math.PI, LN = Math.log;
  const DEV = root.__HLDEV || {};

  // ------------------------------------------------------------------ small tools
  function rngOf(seed) { let s = (seed | 0) ^ 0x5bd1e995; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const frac = (x) => x - Math.floor(x);
  const dirTP = (th, ph) => [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
  const fluxTo = (th) => th / 2 - Math.sin(2 * th) / 4;                  // integral of sin^2 (a filament's flux by polar angle)
  function thAt(F) { let a = 0, b = Math.PI; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (fluxTo(m) < F) a = m; else b = m; } return (a + b) / 2; }

  // ------------------------------------------------------------------ 1. shell and cells
  function buildCells(input, cfg) {
    const env = input.envelope, S = input.source.pos, N = input.limits.maxFacets, keep = Math.max(env.keepOut || 0, 5);
    const shr = Object.assign({}, env, { half: env.half.map((h) => h - cfg.wall) });
    const reach = (th, ph) => RF.Geo.envInterval(shr, S, dirTP(th, ph))[1];
    const back = Math.max(4, reach(Math.PI, 0) - 0.3);
    const thIn = (f) => { let th = 170 * D2R; while (2 * f / (1 - Math.cos(th)) * Math.sin(th) < cfg.rIn && th > 1.6) th -= 0.5 * D2R; return th; };
    // smallest polar angle (from the beam axis) the paraboloid of focal length f reaches inside the housing, going forward from its back
    function thLim(f, ph) {
      let th = thIn(f); if (2 * f / (1 - Math.cos(th)) > reach(th, ph)) return th;
      while (th > 0.35) { const t2 = th - 0.5 * D2R; if (2 * f / (1 - Math.cos(t2)) > reach(t2, ph)) break; th = t2; }
      return th;
    }
    // sector edges: narrow where the filament image lies flat (sides), wide at the top and bottom
    const nS = Math.max(8, Math.round(cfg.sectors * Math.sqrt(N / 100) / 2) * 2), edges = [];
    { const dens = (p) => 1 + cfg.sideBias * Math.pow(Math.abs(Math.cos(p)), 4), M = 3600; let tot = 0; for (let i = 0; i < M; i++) tot += dens((i + 0.5) / M * 2 * Math.PI);
      let acc = 0, k = 0; const off = cfg.sectorOff; for (let i = 0; i < M && k < nS; i++) { if (acc / tot * nS >= k + off - 1e-9) { edges.push(i / M * 2 * Math.PI); k++; } acc += dens((i + 0.5) / M * 2 * Math.PI); } while (edges.length < nS) edges.push(2 * Math.PI); }
    const sect = [];
    for (let i = 0; i < nS; i++) {
      const a = edges[i], b = i + 1 < nS ? edges[i + 1] : edges[0] + 2 * Math.PI, phs = [0, 0.25, 0.5, 0.75, 1].map((t) => a + (b - a) * t);
      let best = null;
      for (let f = Math.max(keep + 0.5, back * 0.3); f <= back + 1e-9; f += back * 0.02) {
        let F = 0, r = 0, w = 0; for (const p of phs) { const t0 = thLim(f, p), dF = fluxTo(thIn(f)) - fluxTo(t0); F += dF; for (let t = t0; t < 2.2; t += 0.1) { const ww = Math.sin(t) ** 2; r += ww * 2 * f / (1 - Math.cos(t)); w += ww; } }
        const q = F * Math.pow(f, cfg.fPow); if (!best || q > best.q) best = { q, f, F: F / phs.length };
      }
      sect.push({ a, b, f: best.f, F: best.F * (b - a) });
    }
    // inner zone (behind the bulb): fat images, few coarse cells; the rest split into rings by flux
    const cells = [], nIn = Math.max(4, Math.round(cfg.inner * N / 100)), thMid = cfg.thMid * D2R;
    const fIn = Math.min(...sect.map((s) => s.f));
    // a cell between two ring fractions; edges between rings are straight chords (what a convex polygon clip can share), the housing-side edge follows the housing
    const edgeAt = (f, zone, u, ph) => { const lim = Math.max(zone === 'in' ? thMid : 0, thLim(f, ph)), top = zone === 'in' ? thIn(f) : Math.max(thMid, lim), F0 = fluxTo(lim), F1 = fluxTo(top); return thAt(F0 + (F1 - F0) * u); };
    const tabled = (fn, a, b) => { const M = 48, t = Array.from({ length: M + 1 }, (_, i) => fn(a + (b - a) * i / M)); return (ph) => { const x = Math.max(0, Math.min(M - 1e-9, (ph - a) / (b - a) * M)), i = Math.floor(x); return t[i] + (t[i + 1] - t[i]) * (x - i); }; };
    const chord = (f, zone, u, a, b) => { const n = V.cross(dirTP(edgeAt(f, zone, u, a), a), dirTP(edgeAt(f, zone, u, b), b)); return (ph) => { const t = Math.atan2(-n[0], n[1] * Math.cos(ph) + n[2] * Math.sin(ph)); return t < 0 ? t + Math.PI : t; }; };
    const mk = (a, b, f, u0, u1, zone) => { const e1 = chord(f, zone, u1, a, b), e0 = u0 > 0 ? chord(f, zone, u0, a, b) : tabled((ph) => edgeAt(f, zone, 0, ph), a, b); return { a, b, f, zone, u0, u1, bounds: (ph) => { const y = e1(ph); return [Math.min(e0(ph), y), y]; } }; };
    for (let i = 0; i < nIn; i++) { const w = 2 * Math.PI / nIn; cells.push(mk((i + 0.5) * w, (i + 1.5) * w, fIn, 0, 1, 'in')); }
    const left = N - 1 - nIn, wt = sect.map((s) => { const lim = [0.1, 0.5, 0.9].map((t) => thLim(s.f, s.a + (s.b - s.a) * t)); const fl = lim.reduce((q, l) => q + Math.max(0, fluxTo(thMid) - fluxTo(l)), 0) / 3; return fl > 0.02 ? Math.pow(fl * (s.b - s.a), cfg.ringPow) : 0; });
    const n = wt.map((w) => (w > 0 ? 1 : 0)); let used = n.reduce((a, b) => a + b, 0);
    while (used < left) { let k = -1, q = 0; for (let i = 0; i < nS; i++) if (n[i] && wt[i] / (n[i] + 0.0) > q) { q = wt[i] / n[i]; k = i; } if (k < 0) break; n[k]++; used++; }
    sect.forEach((s, i) => { for (let k = 0; k < n[i]; k++) cells.push(mk(s.a, s.b, s.f, k / n[i], (k + 1) / n[i], 'out')); });
    // one small facet for the overhead-sign minimums (4U 8L / 8R, 2U 4L): a narrow upright strip of the cell nearest straight up
    let k = -1, q = 9; cells.forEach((c, i) => { if (c.zone !== 'out') return; const d = Math.abs((c.a + c.b) / 2 - Math.PI / 2) + (c.u1 < 1 ? 1 : 0); if (d < q) { q = d; k = i; } });
    if (k >= 0) {
      const c = cells[k], lmOf = (x) => { let t = 0; for (let i = 0; i < 9; i++) { const g = x.bounds(x.a + (x.b - x.a) * (i + 0.5) / 9); t += fluxTo(g[1]) - fluxTo(g[0]); } return t / 9 * (x.b - x.a) / (Math.PI * Math.PI) * input.source.power * input.limits.reflectivity; };
      const size = input.source.length / c.f, need = cfg.signLm * Math.max(1, Math.min(1.5, size / cfg.signRef)) / lmOf(c), f = need > 1.2 ? 1 : Math.min(0.8, need), cut = c.b - (c.b - c.a) * f;
      if (f === 1) { cells.splice(k, 1); cells.push(c); }      // long filament images (short focal length) spread the light thin: it takes the whole cell
      else { cells[k] = mk(c.a, cut, c.f, c.u0, c.u1, 'out'); cells.push(mk(cut, c.b, c.f, c.u0, c.u1, 'out')); }
      cells[cells.length - 1].sign = true; if (DEV.log) DEV.log('sign size', size.toFixed(3), 'cell lm', lmOf(c).toFixed(1), 'share', f.toFixed(2));
    }
    return { cells: cells.slice(0, N), sect, n };
  }

  // ------------------------------------------------------------------ 2. one facet
  function filamentFrame(src) { const a = V.norm(src.axis), [u, v] = V.basis(a); return { a, u, v, L: src.length, R: src.radius, pos: src.pos }; }
  // geometry of a cell's facet for an aim (h, v = the top edge of its light) and a horizontal fan (half-angle, signed; + converges)
  function makeFacet(cell, F, aim, conv, scale) {
    const S = F.pos, pm = (cell.a + cell.b) / 2, bd = cell.bounds(pm), tm = thAt((fluxTo(bd[0]) + fluxTo(bd[1])) / 2), u = dirTP(tm, pm);
    const rho = 2 * cell.f / (1 - Math.cos(tm)) * scale, P = V.add(S, V.mul(u, rho)), out = RF.FarField.dirOf(aim.h, aim.v, conv);
    // the filament point that lands highest: reflect candidates about the normal for the centre, take the one with the highest exit
    // (found once per cell, for a straight-ahead aim: near the sides both ends of the filament are equally high, and the choice must not flip with the aim)
    if (!cell.top) {
      const n0 = V.norm(V.add(V.mul(u, -1), [1, 0, 0])); let top = -Infinity;
      for (const e of [-0.5, 0.5]) for (let k = 0; k < 24; k++) {
        const a = k * Math.PI / 12, q = V.add(V.mul(F.a, e * F.L), V.add(V.mul(F.u, F.R * Math.cos(a)), V.mul(F.v, F.R * Math.sin(a)))), d = V.norm(V.sub(P, V.add(S, q))), r = V.sub(d, V.mul(n0, 2 * V.dot(d, n0)));
        if (r[2] > top + 1e-9) { top = r[2]; cell.top = q; }
      }
    }
    const S0 = V.add(S, cell.top);
    const Z = V.add(P, V.mul(out, 1e6));
    // corners of the cell; the beam-frame half width sets the fan's vergence
    const nA = 5, dirs = [], o = [], inn = [];
    for (let i = 0; i < nA; i++) { if (cell.u0 > 0 && i > 0 && i < nA - 1) continue; const ph = cell.a + (cell.b - cell.a) * i / (nA - 1), b = cell.bounds(ph); o.push(dirTP(b[0], ph)); if (i === 0 || i === nA - 1) inn.push(dirTP(b[1], ph)); }
    dirs.push(...o, inn[1], inn[0]);
    let y0 = Infinity, y1 = -Infinity; for (const d of dirs) { const c = d[0], r = 2 * cell.f / (1 - c) * scale; const y = d[1] * r; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const vg = [Math.tan(aim.w * D2R) / Math.max(1, (y1 - y0) / 2), 0];
    const Q = RF.Geo.facetQuadric2(P, S0, Z, vg, [0, 1, 0]);
    return { P, S0, Z, vg, Q, dirs, S, u };
  }
  function hitFacet(fc, d) {        // the facet's surface along a direction from the bulb centre -> world point (null: none)
    const n = fc.Q.n, tp = V.dot(V.sub(fc.P, fc.S), n) / V.dot(d, n); if (!(tp > 0)) return null;
    const r = RF.Geo.quadricRay(fc.Q.A, fc.Q.b, fc.P, fc.S, d); let t = NaN; for (const x of r) if (x > 0 && !(Math.abs(x - tp) >= Math.abs(t - tp))) t = x;
    return t > 0 && Math.abs(t - tp) < 0.5 * tp ? V.add(fc.S, V.mul(d, t)) : null;
  }
  function surfaceOf(fc, id, refl) {
    let pts3 = fc.dirs.map((d) => hitFacet(fc, d)); if (pts3.some((p) => !p)) return null;
    // the clip must stay convex seen along the facet normal: drop outline points that would dent it
    const [ex, ey] = V.basis(fc.Q.n), xy = (p) => { const d = V.sub(p, fc.P); return [V.dot(d, ex), V.dot(d, ey)]; };
    const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    for (let go = true; go && pts3.length > 3;) {
      go = false; const q = pts3.map(xy), n = q.length; let A = 0; for (let i = 0; i < n; i++) A += q[i][0] * q[(i + 1) % n][1] - q[(i + 1) % n][0] * q[i][1];
      for (let i = 0; i < n; i++) if (turn(q[(i + n - 1) % n], q[i], q[(i + 1) % n]) * A <= 0) { pts3 = pts3.filter((_, k) => k !== i); go = true; break; }
    }
    return { type: 'facet', id, P: fc.P, S0: fc.S0, Z: fc.Z, flat: false, di: null, vg: fc.vg, ax: [0, 1, 0], clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl } };
  }

  // ------------------------------------------------------------------ 3. its far-field patch (relative to the aim)
  const DH = 0.4, DV = 0.1;
  function patch(cell, F, aim, conv, scale, flux, refl, nF, nS) {
    const fc = makeFacet(cell, F, aim, conv, scale), S = F.pos, A = fc.Q.A, b = fc.Q.b, P = fc.P, sgn = V.dot(b, fc.Q.n) >= 0 ? 1 : -1;
    const Lum = (cell.gain || 1) * flux / (Math.PI * 2 * Math.PI * F.R * (F.L + F.R)), H = [], Vv = [], W = [];
    let h0 = 1e9, h1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (let i = 0; i < nF; i++) {
      const ph = cell.a + (cell.b - cell.a) * frac(0.5 + i * 0.6180339887), bd = cell.bounds2 ? cell.bounds2(ph) : cell.bounds(ph), c0 = Math.cos(bd[0]), c1 = Math.cos(bd[1]), c = c0 + (c1 - c0) * (i + 0.5) / nF;
      const d = dirTP(Math.acos(c), ph), q = hitFacet(fc, d); if (!q) continue;
      const x = [q[0] - P[0], q[1] - P[1], q[2] - P[2]];
      let nx = 2 * (A[0] * x[0] + A[1] * x[1] + A[2] * x[2]) + b[0], ny = 2 * (A[3] * x[0] + A[4] * x[1] + A[5] * x[2]) + b[1], nz = 2 * (A[6] * x[0] + A[7] * x[1] + A[8] * x[2]) + b[2];
      const nl = sgn / Math.hypot(nx, ny, nz); nx *= nl; ny *= nl; nz *= nl;
      const dOm = (c0 - c1) * (cell.b - cell.a) / nF, az = Math.atan2(-(d[0] * F.v[0] + d[1] * F.v[1] + d[2] * F.v[2]), -(d[0] * F.u[0] + d[1] * F.u[1] + d[2] * F.u[2])) + Math.PI, dA = V.dot(d, F.a);
      const side = 2 * F.R * F.L * Math.sqrt(Math.max(0, 1 - dA * dA)), capA = Math.PI * F.R * F.R * Math.abs(dA), nc = Math.max(1, Math.round(nS * capA / (side + capA))), ns = nS - nc;
      const off = frac(i * 0.7548776662), of2 = frac(i * 0.5698402910);
      for (let k = 0; k < nS; k++) {
        let q0, q1, w; const t = frac((k + 0.5) * 0.7548776662 + off), s = frac((k + 0.5) * 0.5698402910 + of2);
        if (k < ns) { const sx = 2 * s - 1, aa = az + Math.asin(sx), ca = F.R * Math.cos(aa), sa = F.R * Math.sin(aa), e = (t - 0.5) * F.L; q0 = [S[0] + ca * F.u[0] + sa * F.v[0] + e * F.a[0], S[1] + ca * F.u[1] + sa * F.v[1] + e * F.a[1], S[2] + ca * F.u[2] + sa * F.v[2] + e * F.a[2]]; w = side / ns; }
        else { const r = F.R * Math.sqrt(t), aa = 2 * Math.PI * s, ca = r * Math.cos(aa), sa = r * Math.sin(aa), e = (dA > 0 ? 0.5 : -0.5) * F.L; q0 = [S[0] + ca * F.u[0] + sa * F.v[0] + e * F.a[0], S[1] + ca * F.u[1] + sa * F.v[1] + e * F.a[1], S[2] + ca * F.u[2] + sa * F.v[2] + e * F.a[2]]; w = capA / nc; }
        let dx = q[0] - q0[0], dy = q[1] - q0[1], dz = q[2] - q0[2]; const l = 1 / Math.hypot(dx, dy, dz); dx *= l; dy *= l; dz *= l;
        const g = 2 * (dx * nx + dy * ny + dz * nz), rx = dx - g * nx, ry = dy - g * ny, rz = dz - g * nz;
        const h = Math.atan2(-ry, rx) * R2D - aim.h, v = Math.asin(rz) * R2D - aim.v; if (!(Math.abs(h) < 60 && Math.abs(v) < 40)) continue;
        H.push(h); Vv.push(v); W.push(Lum * refl * w * dOm); if (h < h0) h0 = h; if (h > h1) h1 = h; if (v < v0) v0 = v; if (v > v1) v1 = v;
      }
    }
    // splat bilinearly (h +-0.4: about the judge's box; R: cut-off scan reading), then average over v +-0.2 (M: point and road reading)
    const nh = Math.ceil((h1 - h0) / DH) + 6, nv = Math.ceil((v1 - v0) / DV) + 8; h0 -= 2.5 * DH; v0 -= 3.5 * DV;
    const R = new Float32Array(nh * nv), M = new Float32Array(nh * nv), k0 = 1 / (DH * DV * D2R * D2R); let lm = 0;
    const cum = new Float64Array(nv + 1), cuh = new Float64Array(nh + 1);
    for (let i = 0; i < W.length; i++) {
      const x = (H[i] - h0) / DH, y = (Vv[i] - v0) / DV, a = Math.floor(x), c = Math.floor(y), fx = x - a, fy = y - c, w = W[i] * k0, m = c * nh + a; lm += W[i]; cum[c + 1] += W[i]; cuh[a + 1] += W[i];
      R[m] += w * (1 - fx) * (1 - fy); R[m + 1] += w * fx * (1 - fy); R[m + nh] += w * (1 - fx) * fy; R[m + nh + 1] += w * fx * fy;
    }
    for (let j = 0; j < nv; j++) cum[j + 1] += cum[j]; for (let j = 0; j < nh; j++) cuh[j + 1] += cuh[j];
    for (let j = 2; j < nv - 2; j++) for (let i = 0; i < nh; i++) { const m = j * nh + i; M[m] = 0.25 * (R[m] + R[m - nh] + R[m + nh]) + 0.125 * (R[m - 2 * nh] + R[m + 2 * nh]); }
    return { h0, v0, nh, nv, M, R, cum, cuh, lm };
  }
  const cumAt = (p, v) => { const y = (v - p.v0) / DV; if (y <= 0) return 0; if (y >= p.nv) return p.lm; const j = Math.floor(y); return p.cum[j] + (p.cum[j + 1] - p.cum[j]) * (y - j); };

  const cuhAt = (p, h) => { const y = (h - p.h0) / DH; if (y <= 0) return 0; if (y >= p.nh) return 1; const j = Math.floor(y); return (p.cuh[j] + (p.cuh[j + 1] - p.cuh[j]) * (y - j)) / p.lm; };

  // ------------------------------------------------------------------ 4. what the lamp is for, as readings of the beam in fixed directions
  function buildFeatures(input, conv) {
    const Hs = [], Vs = [], seenK = new Map(); let raw = false;
    const add = (h, v) => { if (!raw) { h = Math.round(h * 10) / 10; v = Math.abs(v) < 3 ? Math.round(v * 50) / 50 : Math.round(v * 10) / 10; const k = Math.round(h * 10) * 100000 + Math.round(v * 100); if (seenK.has(k)) return seenK.get(k); seenK.set(k, Hs.length); } Hs.push(h); Vs.push(v); return Hs.length - 1; };
    const hv = (f, l, u) => RF.FarField.hvOf([f, l, u], conv);
    const X = {};
    // --- regulation rows and supplemental points: each with the readings the quarter-degree re-aim allows (straight, up, down)
    X.rows = []; X.cut = null; const items = (input.spec && input.spec.items) || [], ir = (input.spec && input.spec.aim && input.spec.aim.itemReaim) || 0;
    for (const it of items) {
      let pts = null;
      if (it.kind === 'point') pts = [[it.h, it.v]];
      else if (it.kind === 'zone') { const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]), a = Math.min(...hs), b = Math.max(...hs), c = Math.min(...vs), d = Math.max(...vs), n = Math.max(5, Math.min(34, Math.round((b - a) / 0.6) + 1)); pts = []; for (const v of d - c > 0.5 ? [c, (c + d) / 2, d] : [(c + d) / 2]) for (let i = 0; i < n; i++) pts.push([a + (b - a) * i / (n - 1), v]); }
      else if (it.kind === 'linearity') { X.cut = X.cut || {}; X.cut.lin = it; continue; } else if (it.kind === 'gradient') { X.cut = X.cut || {}; X.cut.grad = it; continue; }
      if (!pts) continue;
      const opts = (ir > 0 ? [0, ir, -ir] : [0]).map((dv) => pts.map((p) => add(p[0], p[1] + dv)));
      X.rows.push({ name: it.name, min: it.min, max: it.max, opts, w: /bench/.test(it.name || '') ? 0.5 : 1 });
    }
    // --- 5 lx reach
    const lampY = [0.7, -0.7], mh = 0.65; X.reach = [];
    const REACH = [['straightR', 100, 0.14], ['straightL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05], ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]];
    const lux = (p, t) => lampY.map((y) => { const d = [p[0], p[1] - y, p[2] - mh], r = Math.hypot(...d), q = hv(d[0], d[1], d[2]); return [add(q[0], q[1]), (d[0] * t[0] + d[1] * t[1]) / r / (r * r)]; });
    for (const [k, full, w] of REACH) {
      const st = k.startsWith('straight'), R = st ? 0 : parseInt(k, 10), sg = k.endsWith('L') ? 1 : -1, near = k === 'straightL' ? 15 : 10, far = Math.min(1.75 * full, R ? R * 1.5 : 250), xs = []; for (let s = near; s < far; s *= 1.16) xs.push(s); xs.push(far);
      const edges = st ? [sg > 0 ? 4.95 : -1.65] : [-1.65, 1.65];
      X.reach.push({ k, full, w, tight: R > 0 && R <= 150, xs, sides: edges.map((e) => xs.map((s) => { if (st) return lux([s, e, 0.25], [1, 0]); const a = s / R, t = [Math.cos(a), sg * Math.sin(a)]; return lux([R * Math.sin(a) - e * t[1], sg * R * (1 - Math.cos(a)) + e * t[0], 0.25], t); }).map((l) => ({ i: [l[0][0], l[1][0]], c: [l[0][1], l[1][1]] }))) });
    }
    // --- evenness of the lane, 10-100 m, on the ground
    X.uni = [10, 12.5, 15, 20, 25, 30, 37, 45, 55, 70, 85, 100].map((x) => { const i = [], c = []; for (const y of [-1.6, -0.8, 0, 0.8, 1.6]) for (const ly of lampY) { const d = [x, y - ly, -mh], r = Math.hypot(...d), q = hv(...d); i.push(add(q[0], q[1])); c.push(mh / r / (r * r) / 5); } return { i, c }; });
    // --- peak, sky (2-10 up), the 10U-25U patch
    X.peak = []; for (const h of [-1, 0, 1, 2, 3]) for (const v of [-0.3, -0.6, -0.9, -1.2, -1.5]) X.peak.push(add(h, v));
    X.sky = []; for (let h = -32; h <= 32; h += 3) for (const v of [2, 2.6, 3.4, 4.6, 6.5, 9]) X.sky.push(add(h, v));
    X.up = []; for (let h = -28; h <= 28; h += 4) for (const v of [10, 11, 13, 16, 20, 24]) X.up.push(add(h, v));
    X.glare = glareFeatures(add, hv);
    // --- cut-off scans (read with the fine vertical sensor): a separate block at the end
    {   // readings sorted by height, so that a patch touches one contiguous run of them
      const n = Hs.length, ord = Array.from({ length: n }, (_, i) => i).sort((a, b) => Vs[a] - Vs[b] || a - b), inv = new Array(n), H2 = ord.map((i) => Hs[i]), V2 = ord.map((i) => Vs[i]); ord.forEach((o, i) => { inv[o] = i; });
      for (let i = 0; i < n; i++) { Hs[i] = H2[i]; Vs[i] = V2[i]; } const re = (a) => { for (let i = 0; i < a.length; i++) a[i] = inv[a[i]]; };
      for (const r of X.rows) r.opts.forEach(re); for (const r of X.reach) for (const sd of r.sides) for (const q of sd) re(q.i); for (const u of X.uni) re(u.i); re(X.peak); re(X.sky); re(X.up); for (const g of X.glare) for (const r of g.runs) for (const t of r) re(t.i); raw = true;
    }
    X.nBox = Hs.length;
    if (X.cut) { const g = X.cut.grad || X.cut.lin, hs = X.cut.lin ? X.cut.lin.hs : [g.h]; X.cut.v0 = g.v0; X.cut.n = Math.round((g.v1 - g.v0) / DV) + 1; X.cut.hs = hs; X.cut.scan = hs.map((h) => { const r = []; for (let j = 0; j < X.cut.n; j++) r.push(add(h, g.v0 + j * DV)); return r; }); X.cut.gi = X.cut.grad ? Math.max(0, hs.indexOf(X.cut.grad.h)) : 0; X.cut.gmin = X.cut.grad ? X.cut.grad.min : 0.13; X.cut.lmax = X.cut.lin ? X.cut.lin.max : 0.2; }
    X.H = Float64Array.from(Hs); X.V = Float64Array.from(Vs); X.K = Hs.length;
    return X;
  }
  // The oncoming-driver model of tools/road-tests.js, recorded as linear readings: per situation a list of time steps [duration, readings, coefficients]
  function glareFeatures(add, hv) {
    const LAMPS = [-0.62, 0.62], LZ = 0.68, RVv = 500, LOOK = 40, WB = 2.7, OVER = 0.9, EYE = [-2, 0.37, 1.2], LANE = 3.6, BASE = 5;
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const CW = { 0: 1, 500: 1, 250: 0.9, 150: 0.75, 50: 0.4 }, DW = { 0: 1, 5: 0.7, 10: 0.4 };
    const REF = { 'crest 1': 18.89, 'crest 2': 12.625, 'speed bump': 5.195, 'wait flat': 3.8, 'wait 2% crown': 14.965 };
    function makeRoad(R, dip) {
      const S = 700, st = 0.25, n = 2 * S / st + 1, P = new Float64Array(n * 3), H = new Float64Array(n), g = new Float64Array(n), half = Math.abs(R) * Math.PI / 4, gm = dip * D2R / 2;
      for (let i = 0; i < n; i++) { const u = -S + i * st; H[i] = R ? Math.max(-half, Math.min(half, u)) / R : 0; g[i] = Math.max(-gm, Math.min(gm, u / RVv)); if (i) { const h = (H[i] + H[i - 1]) / 2, p = (g[i] + g[i - 1]) / 2; P[3 * i] = P[3 * i - 3] + st * Math.cos(p) * Math.cos(h); P[3 * i + 1] = P[3 * i - 2] + st * Math.cos(p) * Math.sin(h); P[3 * i + 2] = P[3 * i - 1] + st * Math.sin(p); } }
      return (u) => { const f = Math.max(0, Math.min(n - 1.001, (u + S) / st)), i = Math.floor(f), k = f - i, m = (A, w, o) => A[w * i + o] * (1 - k) + A[w * (i + 1) + o] * k, h = m(H, 1, 0), p = m(g, 1, 0); return { p: [m(P, 3, 0), m(P, 3, 1), m(P, 3, 2)], T: [Math.cos(p) * Math.cos(h), Math.cos(p) * Math.sin(h), Math.sin(p)], L: [-Math.sin(h), Math.cos(h), 0], U: [-Math.sin(p) * Math.cos(h), -Math.sin(p) * Math.sin(h), Math.cos(p)] }; };
    }
    const at = (q, f, l, u) => [0, 1, 2].map((k) => q.p[k] + f * q.T[k] + l * q.L[k] + u * q.U[k]), sits = [];
    const veil = (gaze, dir) => { const th = Math.max(1, Math.acos(Math.max(-1, Math.min(1, dot(gaze, dir)))) * R2D); return 10 / (th * th) / BASE; };
    const GAPS = [420, 300, 230, 180, 145, 118, 96, 78, 64, 52, 42, 34, 27, 21, 16, 12, 8];
    for (const R of [0, 500, -500, 250, -250, 150, -150, 50, -50]) for (const dip of [0, 5, 10]) {
      const road = makeRoad(R, dip), Vv = Math.min(50 / 3.6, R ? Math.sqrt(0.3 * 9.81 * Math.abs(R)) : Infinity), runs = [];
      for (const meet of dip ? [-30, 30] : [0]) {
        const steps = [];
        GAPS.forEach((gap, gi) => {
          const hi = gi ? (GAPS[gi - 1] + gap) / 2 : 500, lo = gi + 1 < GAPS.length ? (gap + GAPS[gi + 1]) / 2 : 5, me = road(meet - gap / 2), it = road(meet + gap / 2), eye = at(me, ...EYE), look = sub(at(road(meet - gap / 2 + LOOK), 0, EYE[1], EYE[2]), eye), ln = Math.hypot(...look), gaze = look.map((x) => x / ln), ii = [], cc = [];
          for (const b of LAMPS) {
            const lamp = at(it, 0, LANE + b, LZ), v = sub(eye, lamp), fwd = -dot(v, it.T); if (!(fwd > 0)) continue;
            const q = hv(fwd, -dot(v, it.L), dot(v, it.U)), r = Math.hypot(...v), dir = v.map((x) => -x / r), c = dot(dir, me.T); if (c <= 0) continue;
            let hid = false; for (let k = 1; k < 12 && !hid; k++) { const w = k / 12; if (road(meet - gap / 2 + gap * w).p[2] > eye[2] * (1 - w) + lamp[2] * w) hid = true; }
            if (!hid && Math.abs(q[0]) < 50) { ii.push(add(q[0], q[1])); cc.push(c / (r * r) * veil(gaze, dir)); }
          }
          steps.push({ dt: (hi - lo) / (2 * Vv), i: ii, c: cc });
        });
        runs.push(steps);
      }
      sits.push({ name: (R || 'straight') + ' dip ' + dip, w: CW[Math.abs(R)] * DW[dip], free: 1, runs });
    }
    const crest = (A) => { const g = A / 2 * D2R, x1 = RVv * g; return (x) => { const a = Math.abs(x); return a < x1 ? -a * a / (2 * RVv) : -x1 * x1 / (2 * RVv) - g * (a - x1); }; };
    const crown = (half, slope) => (x) => -Math.min(Math.abs(x), half) * slope, bump = (x) => (Math.abs(x) < 1.85 ? 0.08 * Math.cos(Math.PI * x / 3.7) ** 2 : 0);
    const car = (z, x, dir) => { const f = x - dir * OVER, r = f - dir * WB, zf = z(f), p = Math.atan2(zf - z(r), WB); return { x, z: zf + OVER * Math.sin(p), p, dir }; };
    function seen(z, me, it) {
      const c = Math.cos(me.p), s = Math.sin(me.p), ex = me.x + me.dir * (EYE[0] * c - EYE[2] * s), ez = me.z + EYE[0] * s + EYE[2] * c, ii = [], cc = [];
      for (const b of LAMPS) {
        const lx = it.x - it.dir * LZ * Math.sin(it.p), lz = it.z + LZ * Math.cos(it.p), dx = (ex - lx) * it.dir, dz = ez - lz, lat = LANE + b - EYE[1], fwd = dx * Math.cos(it.p) + dz * Math.sin(it.p), up = -dx * Math.sin(it.p) + dz * Math.cos(it.p); if (!(fwd > 0)) continue;
        let hid = false; for (let k = 1; k < 40 && !hid; k++) { const w = k / 40; if (z(lx + (ex - lx) * w) > lz + (ez - lz) * w) hid = true; } if (hid) continue;
        const q = hv(fwd, lat, up), r = Math.hypot(dx, lat, dz), fx = (lx - ex) * me.dir, d = [(fx * c + (lz - ez) * s) / r, lat / r, (-fx * s + (lz - ez) * c) / r];
        if (d[0] > 0 && Math.abs(q[0]) < 50) { ii.push(add(q[0], q[1])); cc.push(d[0] / (r * r) * veil([1, 0, 0], d)); }
      }
      return { i: ii, c: cc };
    }
    const drive = (z, name, ms, ts) => { const Vv = 40 / 3.6; sits.push({ name, w: 1, free: REF[name], ref: REF[name], runs: ms.map((m) => ts.map((t, k) => { const g = 100 - Vv * t; return Object.assign({ dt: ts[1] - ts[0] }, seen(z, car(z, m - g, 1), car(z, m + g, -1))); })) }); };
    const T1 = Array.from({ length: 15 }, (_, i) => 0.3 + 0.6 * i), T2 = Array.from({ length: 30 }, (_, i) => 0.15 + 0.3 * i);
    drive(crest(1), 'crest 1', [-15, 15], T1); drive(crest(2), 'crest 2', [-15, 15], T1); drive(bump, 'speed bump', [-30, -10, 10, 30], T2);
    for (const [k, z] of [['wait flat', () => 0], ['wait 2% crown', crown(20, 0.02)]]) sits.push({ name: k, w: 1 / 6, free: REF[k], ref: k === 'wait flat' ? 0 : REF[k], runs: [[Object.assign({ dt: 60 }, seen(z, car(z, -11, 1), car(z, 11, -1)))]] });
    for (const q of sits) for (const r of q.runs) for (const t of r) { t.e1 = Math.exp(-t.dt / 0.4); t.e3 = Math.exp(-t.dt / 3); }
    return sits;
  }

  // ------------------------------------------------------------------ the score model: T = beam readings (cd) at the feature directions
  const KN = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
  function reachF(x, tight) { if (x >= 1) return 1.5 + (tight ? 0.3 : 0.15) * Math.log2(x); for (let i = 1; i < 4; i++) if (x <= KN[i][0]) return KN[i - 1][1] + (KN[i][1] - KN[i - 1][1]) * (x - KN[i - 1][0]) / (KN[i][0] - KN[i - 1][0]); return 1.5; }
  const cutQ = new Float64Array(64 * 8);
  function evalBeam(X, T, lm, cfg, det) {      // lm = [used, below 4D, in the quality window], lumens; cfg.lmSource
    // reach
    let reach = 0; const LX = 5 * cfg.luxMargin;
    for (const r of X.reach) {
      let d = Infinity;
      for (const sd of r.sides) {
        let e0 = 0, s0 = 0, dd = r.xs[r.xs.length - 1];
        for (let k = 0; k < sd.length; k++) { const q = sd[k], e = T[q.i[0]] * q.c[0] + T[q.i[1]] * q.c[1]; if (e < LX) { dd = k ? s0 + (r.xs[k] - s0) * LN(e0 / LX) / LN(e0 / Math.max(e, 1e-3)) : 10 * Math.max(0, e / LX); break; } e0 = e; s0 = r.xs[k]; }
        if (dd < d) d = dd;
      }
      const m = reachF(d / r.full, r.tight); reach += r.w * m; if (det) (det.d = det.d || {})[r.k] = +d.toFixed(1);
    }
    // evenness
    let mx = 0, mn = Infinity; for (const u of X.uni) { let e = 0; for (let k = 0; k < u.i.length; k++) e += T[u.i[k]] * u.c[k]; if (e > mx) mx = e; if (e < mn) mn = e; }
    const uni = Math.max(-0.1, Math.min(0.25, 0.1 * (2.5 - Math.log10(mx / Math.max(mn, 1e-3)))));
    let pk = 0; for (const i of X.peak) if (T[i] > pk) pk = T[i]; const peak = Math.max(0, Math.min(0.05, 0.05 * (pk - 30000) / 30000));
    const sh = lm[1] / lm[2], b4 = sh <= 0.05 ? 0.1 + 0.2 * (0.05 - sh) * 0.1 : sh <= 0.15 ? 0.15 - sh : -0.25 * (sh - 0.15) / 0.85, otf = 0.7 + lm[0] / cfg.lmSource * 2 / 3;
    // sky and stray
    let sk = 0; for (const i of X.sky) if (T[i] > sk) sk = T[i]; let sky = 1 - Math.min(0.25, 0.05 * Math.max(0, Math.log2(Math.max(sk, 1) / (625 * 0.85))));
    let F = 0, Fs = 0, wm = Infinity, wn = ''; const soft = (m, tol) => (m >= tol ? 0 : m >= 0 ? (1 - m / tol) ** 2 : 1 + 1.5 * -m);
    let up = 0; for (const i of X.up) if (T[i] > up) up = T[i]; F += soft(LN(125 / Math.max(up, 1)), cfg.tol);
    // rows
    for (const r of X.rows) {
      let bm = -Infinity;
      for (const o of r.opts) { let lo = Infinity, hi = 0; for (let k = 0; k < o.length; k++) { const x = T[o[k]]; if (x < lo) lo = x; if (x > hi) hi = x; } let m = Infinity; if (r.min !== undefined) m = LN(Math.max(lo, 1e-3) / r.min); if (r.max !== undefined) m = Math.min(m, LN(r.max / Math.max(hi, 1e-3))); if (m > bm) bm = m; }
      const s = soft(bm, r.min <= 200 ? (r.min > 150 ? 0.8 : 0.6) : r.min < 1000 || r.max <= 1400 ? cfg.tolLow : cfg.tol); if (r.w === 1) F += s; else Fs += s; if (det) { (det.rows = det.rows || {})[r.name] = +bm.toFixed(3); }
    }
    // the cut-off: its steepest 0.1 deg step at each scan
    if (X.cut) {
      // one clear step, at the same height in every scan: the best step near the reference height against the best one anywhere else
      const c = X.cut, n = c.n, Q = cutQ; let g0 = 0, j0 = 0;
      for (let s = 0; s < c.scan.length; s++) { const a = c.scan[s]; let top = 0; for (const i of a) if (T[i] > top) top = T[i]; for (let j = 0; j + 1 < n; j++) { const x = T[a[j]]; Q[s * 64 + j] = x < 0.05 * top ? 0 : Math.log10((x + 100) / (Math.max(0, T[a[j + 1]]) + 100)); } }
      for (let j = 0; j + 1 < n; j++) { const q = Q[c.gi * 64 + j]; if (q > g0) { g0 = q; j0 = j; } }
      F += 1.2 * soft(g0 / c.gmin - 1, cfg.gradTol); let wr = Infinity, eLo = Infinity, eHi = -Infinity;
      for (let s = 0; s < c.scan.length; s++) { let near = 0, far = 0.01; for (let j = 0; j + 1 < n; j++) { const q = Q[s * 64 + j], d = Math.abs(j - j0); if (d <= 1) { if (q > near) near = q; } else if (d > 1 && q > far) far = q; } const m = LN(Math.max(near, 0.01) / far); if (m < wr) wr = m; F += cfg.stepW * soft(m, cfg.stepTol);
        let w4 = 0, wv = 0; for (let j = Math.max(0, j0 - 2); j <= j0 + 2 && j + 1 < n; j++) { const q = Q[s * 64 + j], w = q * q * q * q; w4 += w; wv += w * j; } const e = w4 > 0 ? wv / w4 : j0; if (e < eLo) eLo = e; if (e > eHi) eHi = e; }
      F += cfg.incW * soft(1 - (eHi - eLo) * DV / 0.2, cfg.incTol);      // the edge must stay level across the scans
      if (det) { det.cutG = g0; det.cutV = c.v0 + (j0 + 0.5) * DV; det.step = wr; }
    }
    // glare
    let b1 = 0, b2 = 0, b3 = 0, bon = 0, n1 = '';
    for (const s of X.glare) {
      let D = 0;
      for (const run of s.runs) {
        let l = -1, dose = 0;
        for (const st of run) { let w = 1; for (let k = 0; k < st.i.length; k++) w += st.c[k] * T[st.i[k]]; const t = w < 1.0003 ? 0 : Math.log2(w); if (l < 0) l = t; const up = t > l, ee = up ? st.e1 : st.e3; dose += t * st.dt + (l - t) * (up ? 0.4 : 3) * (1 - ee); l = t + (l - t) * ee; }
        dose += l * 2.79; if (dose > D) D = dose;
      }
      const x = s.w * Math.max(0, D - s.free); if (x > b1) { b3 = b2; b2 = b1; b1 = x; n1 = s.name; } else if (x > b2) { b3 = b2; b2 = x; } else if (x > b3) b3 = x;
      if (s.ref) bon += Math.max(0, 1 - D / s.ref); if (det) (det.gl = det.gl || {})[s.name] = +D.toFixed(2);
    }
    const dose = (b1 + b2 + b3) / 3, gl = Math.max(0.05, 1 - 0.04 * dose * cfg.glareW), cou = 1 + 0.0125 * bon;
    const comp = Math.exp(-0.223 * F), supp = Math.exp(-0.21 * Fs), q = reach * (1 + uni + b4 + peak) * otf * gl * sky * cou;
    if (det) Object.assign(det, { score: q * comp * supp, reach, uni, b4, sh, peak, pk, otf, gl, dose, worst: n1, sky, sk, up, cou, F, Fs, comp });
    return q * comp * supp;
  }

  // ------------------------------------------------------------------ the solver
  const CFG = { wall: 1.2, rIn: 6, sectors: 22, sideBias: 1.2, sectorOff: 0.5, fPow: 0.5, inner: 12, signLm: 8.5, signRef: 0.22, thMid: 122, ringPow: 1, luxMargin: 1.06, tol: 0.12, tolLow: 0.35, gradTol: 0.7, stepTol: 0.4, stepW: 0.7, incW: 1, incTol: 0.7, glareW: 1.1,
    fans: [0, 1, 2, 3.5, 5.5, 8, 11, 15, -1, -2, -3.5, -5.5, -8, -11, -15], nF: 80, nS: 36, steps: [90000, 35000, 14000, 10000, 8000], t0: 0.002, t1: 0.00005, cool: 0, shadeW: 0.8, neighbours: 12, bulb: 0.17 };

  function solve(input, settings, tools) {
    const cfg = Object.assign({}, CFG, DEV.cfg || {}), src = input.source, conv = (input.spec && input.spec.conv) || 'A', refl = input.limits.reflectivity, F = filamentFrame(src), rnd = rngOf(input.seed || 1);
    cfg.lmSource = src.power; const log = DEV.log || (() => {});
    const { cells, sect, n } = buildCells(input, cfg), N = cells.length, X = buildFeatures(input, conv), K = X.K;
    log('cells', N, 'features', K, 'f', sect.map((s) => s.f.toFixed(1)).join(' '), 'rings', n.join(' '));
    for (const c of cells) c.scale = 1;
    // bulbs the lamp must survive: nominal + four displaced ones (tetrahedral), alternately brighter
    const b = cfg.bulb, y = 0.7 * b, bulbs = [{ d: [0, 0, 0], p: 1, w: 0.4 }, { d: [b, y, b], p: 1.06, w: 0.15 }, { d: [b, -y, -b], p: 1, w: 0.15 }, { d: [-b, y, -b], p: 1.06, w: 0.15 }, { d: [-b, -y, b], p: 1, w: 0.15 }], nB = bulbs.length;
    const fans = cfg.fans, nO = fans.length, HB = [-24, -12, 0, 12, 24], binOf = (h) => Math.max(0, Math.min(4, Math.round(h / 12) + 2)), lib = cells.map(() => new Array(nO * 5).fill(null)), shift = cells.map(() => null);
    const getP = (i, o, h) => { const k = binOf(h) * nO + o; let p = lib[i][k]; if (!p) p = lib[i][k] = patch(cells[i], F, { h: HB[binOf(h)], v: cells[i].sign ? 5 : -0.4, w: fans[o] }, conv, cells[i].scale, src.power, refl, cfg.nF, cfg.nS); return p; };
    function shiftsOf(i, h) {           // how a displaced filament moves this facet's light (deg)
      const c = cells[i], fc = makeFacet(c, F, { h, v: -0.4, w: 0 }, conv, c.scale), nn = fc.Q.n, ref = (q) => { const d = V.norm(V.sub(fc.P, q)), r = V.sub(d, V.mul(nn, 2 * V.dot(d, nn))); return RF.FarField.hvOf(r, conv); }, r0 = ref(F.pos);
      return bulbs.map((bb) => { const r = ref(V.add(F.pos, bb.d)); return [r[0] - r0[0], r[1] - r0[1]]; });
    }
    // state
    const st = cells.map((c, i) => ({ o: 0, h: 0, v: 0 })), C = cells.map(() => bulbs.map(() => new Float32Array(K))), L = cells.map(() => bulbs.map(() => [0, 0, 0]));
    const T = bulbs.map(() => new Float64Array(K)), LT = bulbs.map(() => [0, 0, 0]), bg = bulbs.map(() => new Float64Array(K)), bgL = bulbs.map(() => [0, 0, 0]);
    const tmpC = bulbs.map(() => new Float32Array(K)), tmpL = bulbs.map(() => [0, 0, 0]), tmpT = new Float64Array(K), H = X.H, VV = X.V, nBox = X.nBox;
    function lay(i, s, k, out, lo) {    // facet i's readings with state s under bulb k
      const p = getP(i, s.o, s.h), sh = shift[i][k], h0 = p.h0 + s.h + sh[0], v0 = p.v0 + s.v + sh[1], nh = p.nh, nv = p.nv, pw = bulbs[k].p, M = p.M, R = p.R, hx = h0 + (nh - 1.001) * DH, vx = v0 + (nv - 1.001) * DV;
      out.fill(0); let q0 = 0, q1 = nBox; { let b = nBox; while (q0 < b) { const m = (q0 + b) >> 1; if (VV[m] <= v0) q0 = m + 1; else b = m; } let a = q0; while (a < q1) { const m = (a + q1) >> 1; if (VV[m] < vx) a = m + 1; else q1 = m; } }
      for (let q = q0; q < K; q++) {
        if (q === q1) q = Math.max(q, nBox); if (q >= K) break;
        const h = H[q], v = VV[q]; if (h <= h0 || h >= hx || v <= v0 || v >= vx) continue;
        const x = (h - h0) / DH, y = (v - v0) / DV, a = x | 0, c = y | 0, fx = x - a, fy = y - c, m = c * nh + a, G = q < nBox ? M : R;
        out[q] = pw * ((G[m] * (1 - fx) + G[m + 1] * fx) * (1 - fy) + (G[m + nh] * (1 - fx) + G[m + nh + 1] * fx) * fy);
      }
      const a = cumAt(p, 2 - s.v - sh[1]), b4 = cumAt(p, -4 - s.v - sh[1]); const hh = s.h + sh[0], f45 = cuhAt(p, 45 - hh) - cuhAt(p, -45 - hh), f30 = cuhAt(p, 30 - hh) - cuhAt(p, -30 - hh); lo[0] = pw * a * f45; lo[1] = pw * b4 * f30; lo[2] = pw * cumAt(p, 5 - s.v - sh[1]) * f30;
    }
    const obj = new Array(nB).fill(0), LLn = [0, 0, 0];
    function rebuild() {
      for (let k = 0; k < nB; k++) { T[k].set(bg[k]); for (let q = 0; q < 3; q++) LT[k][q] = bgL[k][q]; for (let i = 0; i < N; i++) { lay(i, st[i], k, C[i][k], L[i][k]); const c = C[i][k], t = T[k]; for (let q = 0; q < K; q++) t[q] += c[q]; for (let q = 0; q < 3; q++) LT[k][q] += L[i][k][q]; } obj[k] = evalBeam(X, T[k], LT[k], cfg); }
      return obj.reduce((a, x, k) => a + bulbs[k].w * x, 0);
    }
    const total = () => obj.reduce((a, x, k) => a + bulbs[k].w * x, 0), gauss = () => Math.sqrt(-2 * LN(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
    for (let i = 0; i < N; i++) shift[i] = shiftsOf(i, 0);
    // start: every facet somewhere along the horizon, medium fan
    for (let i = 0; i < N; i++) { const u = frac((i + 0.5) * 0.6180339887) * 2 - 1; st[i] = { o: 3, h: 14 * u * Math.abs(u) + 0.5, v: -0.4 }; if (cells[i].sign) st[i] = { o: 6, h: 0, v: 5 }; }
    // Steps between tilted neighbours shade each other. Test rays (bulb centre -> facet -> out) against the neighbouring facets; loss = shaded share, in facets.
    const FR = [0.03, 0.15, 0.5, 0.85, 0.97], FW = [0.07, 0.2, 0.46, 0.2, 0.07], nq = 25, RW = []; for (const a of FW) for (const b2 of FW) RW.push(a * b2);
    const mid = cells.map((c) => { const pm = (c.a + c.b) / 2, bd = c.bounds(pm), t = (bd[0] + bd[1]) / 2; return V.mul(dirTP(t, pm), 2 * c.f / (1 - Math.cos(t))); }), nb = cells.map(() => []);
    for (let i = 0; i < N; i++) { const o = mid.map((m, j) => [j, V.dist(m, mid[i])]).filter((x) => x[0] !== i).sort((x, y) => x[1] - y[1]).slice(0, cfg.neighbours); for (const [j] of o) { if (!nb[i].includes(j)) nb[i].push(j); if (!nb[j].includes(i)) nb[j].push(i); } }
    const geoOf = (i, s, sc) => { const fc = makeFacet(cells[i], F, { h: s.h, v: s.v, w: fans[s.o] }, conv, sc), q = surfaceOf(fc, 'f' + i, refl); if (!q || !inside(q, input)) return null; let rad = 0; for (const p of q.clip.pts3) rad = Math.max(rad, V.dist(p, fc.P)); return { fc, G: RF.Geo.compile([q]), c: fc.P, r2: rad * rad * 1.21 }; };
    const raysOf = (i, fc) => { const c = cells[i], out = [], b2 = fc.Q.b, A = fc.Q.A; for (const x of FR) { const ph = c.a + (c.b - c.a) * x, bd = c.bounds(ph); for (const y of FR) { const d = dirTP(bd[0] + (bd[1] - bd[0]) * y, ph), q = hitFacet(fc, d); if (!q) { out.push(null); continue; } const e = V.sub(q, fc.P), g = V.norm([0, 1, 2].map((m) => 2 * (A[3 * m] * e[0] + A[3 * m + 1] * e[1] + A[3 * m + 2] * e[2]) + b2[m])), z = 2 * V.dot(d, g); out.push([q, [d[0] - z * g[0], d[1] - z * g[1], d[2] - z * g[2]], d, V.dist(q, F.pos)]); } } return out; };
    // a ray is lost when a neighbour stands in its way out, or in its way in from either end of the filament (it would be mirrored by the wrong facet)
    const ends = [-0.45, 0.45].map((e) => V.add(F.pos, V.mul(F.a, e * F.L)));
    const nearRay = (m, q, x, y, z, l2) => { const a = m.c[0] - q[0], b2 = m.c[1] - q[1], c2 = m.c[2] - q[2], t = a * x + b2 * y + c2 * z; return a * a + b2 * b2 + c2 * c2 - t * t / l2 < m.r2; };
    const shades = (m, r) => { if (!r) return 0; const q = r[0], e = r[1], G = m.G; if (nearRay(m, q, e[0], e[1], e[2], 1) && RF.Geo.intersect(G.D, G.poly, 0, q[0], q[1], q[2], e[0], e[1], e[2], 1e-6, 1e6) > 0) return 1; for (const o of ends) { const x = q[0] - o[0], y = q[1] - o[1], z = q[2] - o[2]; if (nearRay(m, o, x, y, z, x * x + y * y + z * z) && RF.Geo.intersect(G.D, G.poly, 0, o[0], o[1], o[2], x, y, z, 1e-6, 1 - 1e-6) > 0) return 1; } return 0; };
    const Sh = { comp: [], R: [], hit: [], cnt: [], loss: 0 }, rowOf = (m, R) => { const a = new Uint8Array(nq); for (let q = 0; q < nq; q++) a[q] = shades(m, R[q]); return a; };
    // light aimed far sideways can cross the lamp and be mirrored again by a facet on the other side (stray light near the cut-off): weighs heavily
    const FQ = [0, 4, 7, 10, 12, 14, 17, 20, 24]; function farLoss(i, s, r) { if (Math.abs(s.h) + Math.abs(fans[s.o]) < 12) return 0; let n = 0; for (const q of FQ) { const a = r[q]; if (!a) continue; for (let j = 0; j < N; j++) if (j !== i && !nbSet[i][j]) { const m = Sh.comp[j], G = m.G; if (nearRay(m, a[0], a[1][0], a[1][1], a[1][2], 1) && RF.Geo.intersect(G.D, G.poly, 0, a[0][0], a[0][1], a[0][2], a[1][0], a[1][1], a[1][2], 1e-6, 1e6) > 0) { n++; break; } } } return 20 * n / FQ.length; }
    const nbSet = nb.map((l) => { const a = new Uint8Array(N); for (const j of l) a[j] = 1; return a; });
    function shadeInit() {
      for (let i = 0; i < N; i++) { let g = geoOf(i, st[i], cells[i].scale); for (let t = 0; !g && t < 80; t++) { cells[i].scale *= 0.985; g = geoOf(i, st[i], cells[i].scale); } if (!g) throw new Error('facet ' + i + ' does not fit the housing'); Sh.comp[i] = g; Sh.R[i] = raysOf(i, g.fc); }
      Sh.loss = 0; Sh.far = cells.map((c, i) => farLoss(i, st[i], Sh.R[i])); for (const x of Sh.far) Sh.loss += x; for (let i = 0; i < N; i++) { Sh.cnt[i] = new Int8Array(nq); Sh.hit[i] = nb[i].map((j) => rowOf(Sh.comp[j], Sh.R[i])); for (const h of Sh.hit[i]) for (let q = 0; q < nq; q++) Sh.cnt[i][q] += h[q]; for (let q = 0; q < nq; q++) if (Sh.cnt[i][q]) Sh.loss += RW[q]; }
    }
    function shadeTry(i, s, sc) {        // -> { dl, commit } or null when the facet would leave the housing
      const g = geoOf(i, s, sc); if (!g) return null; const r = raysOf(i, g.fc), own = nb[i].map((j) => rowOf(Sh.comp[j], r)), c = new Int8Array(nq), oth = [], far = farLoss(i, s, r); let dl = far - Sh.far[i];
      for (const h of own) for (let q = 0; q < nq; q++) c[q] += h[q]; for (let q = 0; q < nq; q++) dl += ((c[q] > 0) - (Sh.cnt[i][q] > 0)) * RW[q];
      for (const j of nb[i]) { const a = rowOf(g, Sh.R[j]), h = Sh.hit[j][nb[j].indexOf(i)], n0 = Sh.cnt[j]; oth.push(a); for (let q = 0; q < nq; q++) if (a[q] !== h[q]) dl += ((n0[q] + a[q] - h[q] > 0) - (n0[q] > 0)) * RW[q]; }
      return { dl, commit() { cells[i].scale = sc; Sh.far[i] = far; Sh.comp[i] = g; Sh.R[i] = r; Sh.hit[i] = own; Sh.cnt[i] = c; Sh.loss += dl; nb[i].forEach((j, k) => { const p = nb[j].indexOf(i), h = Sh.hit[j][p]; for (let q = 0; q < nq; q++) Sh.cnt[j][q] += oth[k][q] - h[q]; Sh.hit[j][p] = oth[k]; }); } };
    }
    function relief(passes) {
      const l0 = Sh.loss; for (let p = 0; p < passes; p++) for (let i = 0; i < N; i++) for (const ds of [0.05, 0.02, 0.008, -0.008, -0.02, -0.05]) { const sc = cells[i].scale + ds; if (sc > 1.12 || sc < cfg.minScale) continue; const t = shadeTry(i, st[i], sc); if (t && t.dl - ds * cfg.sizeW < -1e-6) t.commit(); }
      log('relief: shaded', l0.toFixed(2), '->', Sh.loss.toFixed(2), 'facets, scale', Math.min(...cells.map((c) => c.scale)).toFixed(3), Math.max(...cells.map((c) => c.scale)).toFixed(3));
    }
    const nObj = new Array(nB);
    let home = null;
    function search(steps, t0, t1, big0) {
      let cur = rebuild(), acc = 0; const lam = cfg.shadeW / N; const wOf = (k) => bulbs[k].w;
      for (let it = 0; it < steps; it++) {
        const tp = t0 * Math.pow(t1 / t0, it / steps), big = big0 * (1 - cfg.cool * it / steps), i = rnd() < 0.03 ? N - 1 : Math.floor(rnd() * N), s = Object.assign({}, st[i]), r = rnd(), fine = rnd();
        if (r < 0.33) s.h += gauss() * (fine < 0.4 ? 0.3 : fine < 0.8 ? 1.2 : 4 * big + 0.5);
        else if (r < 0.62) s.v += gauss() * (fine < 0.5 ? 0.05 : fine < 0.85 ? 0.2 : 0.8 * big + 0.1);
        else if (r < 0.82) { s.o = fine < 0.5 * big ? Math.floor(rnd() * nO) : s.o === 0 ? (rnd() < 0.5 ? 1 : 8) : s.o === 1 || s.o === 8 ? (rnd() < 0.5 ? 0 : s.o + 1) : s.o === 7 || s.o === 14 ? s.o - 1 : s.o + (rnd() < 0.5 ? 1 : -1); }
        else if (r < 0.92 * big) { const j = Math.floor(rnd() * N); s.h = st[j].h + gauss() * 0.5; s.v = st[j].v + gauss() * 0.1; }
        else { s.h += gauss(); s.v += gauss() * 0.1; }
        s.h = Math.max(-34, Math.min(34, s.h)); s.v = Math.max(-5, Math.min(1.5, s.v));
        if (cells[i].sign) { s.h = Math.max(-3, Math.min(3, s.h)); s.v = Math.max(4.2, Math.min(6.2, s.v + (s.v < 1.6 ? 4 : 0))); if (Math.abs(fans[s.o]) < 7) s.o = st[i].o; }
        if (home) { const o = home[i]; s.o = o.o; s.h = Math.max(o.h - cfg.boxH, Math.min(o.h + cfg.boxH, s.h)); s.v = Math.max(o.v - cfg.boxV, Math.min(o.v + cfg.boxV, s.v)); }
        const need = cur + tp * LN(1 - rnd()) * cur; let val = 0, ok = true;   // Metropolis: accept when value > need
        for (let k = 0; k < nB; k++) {
          lay(i, s, k, tmpC[k], tmpL[k]); const c0 = C[i][k], c1 = tmpC[k], t = T[k]; for (let q = 0; q < K; q++) tmpT[q] = t[q] - c0[q] + c1[q];
          for (let q = 0; q < 3; q++) LLn[q] = LT[k][q] - L[i][k][q] + tmpL[k][q];
          nObj[k] = evalBeam(X, tmpT, LLn, cfg); val += wOf(k) * nObj[k];
          if (k === 0) { let rest = 0; for (let j = 1; j < nB; j++) rest += wOf(j) * obj[j]; if (val + rest * (1 + cfg.lead) < need) { ok = false; break; } }
        }
        if (!ok || !(val > need)) continue;
        const tr = shadeTry(i, s, cells[i].scale); if (!tr || !(val * (1 - lam * tr.dl) > need)) continue; tr.commit();
        if (acc % 2 === 0) { const j = Math.floor(rnd() * N), ds = gauss() * 0.02, sc = cells[j].scale + ds; if (sc > cfg.minScale && sc < 1.12) { const t = shadeTry(j, st[j], sc); if (t && lam * (t.dl - ds * cfg.sizeW) < tp * -LN(1 - rnd())) t.commit(); } }
        for (let k = 0; k < nB; k++) { const c0 = C[i][k], c1 = tmpC[k], t = T[k]; for (let q = 0; q < K; q++) t[q] += c1[q] - c0[q]; C[i][k] = c1; tmpC[k] = c0; for (let q = 0; q < 3; q++) LT[k][q] += tmpL[k][q] - L[i][k][q]; const l = L[i][k]; L[i][k] = tmpL[k]; tmpL[k] = l; obj[k] = nObj[k]; }
        st[i] = s; cur = val; acc++;
        if (acc % 4000 === 0) cur = rebuild();
      }
      cur = rebuild(); if (DEV.log) for (let k = 0; k < nB; k++) { const w = {}; evalBeam(X, T[k], LT[k], cfg, w); log('  after', k, Object.entries(w.rows).filter((e) => e[1] < 0.2).map((e) => e.join(' ')).join(', '), 'cut', w.cutG.toFixed(2), w.cutV.toFixed(2), w.step.toFixed(2), 'F', w.F.toFixed(2)); } log('sign', JSON.stringify(st[N - 1]), 'search', steps, 'acc', acc, 'shaded', Sh.loss.toFixed(2), 'obj', cur.toFixed(4), obj.map((x) => x.toFixed(3)).join(' ')); return cur;
    }
    const surfaces = () => cells.map((c, i) => surfaceOf(Sh.comp[i].fc, 'f' + i, refl)).concat(visor);
    const D = { X, st, cells, T, LT, bg, bgL, evalBeam, cfg, lib, fans, rebuild, patchOf: (i) => getP(i, st[i].o, st[i].h) };
    if (DEV.hook) DEV.hook(D);
    // a small visor over the bulb's cap: takes the bulb's own direct light out of the 10-25 deg up band (125 cd limit)
    const visor = (() => {
      const cap = (input.fixed || []).find((q) => q.type === 'plane' && q.clip && q.clip.kind === 'disc'), x0 = cap ? cap.P[0] - F.pos[0] : F.L / 2 + 7.4, rc = cap ? cap.clip.r : 0; if (rc / x0 > 0.78) return [];
      const x = x0 + 0.05, w = x * 0.6 + 0.2, z0 = x * 0.15, z1 = x * 0.56 + 0.4, at = (y, z) => V.add(F.pos, [x, y, z]);
      const q = { type: 'plane', id: 'visor', P: at(0, (z0 + z1) / 2), n: [-1, 0, 0], clip: { kind: 'poly', pts3: [at(-w, z0), at(w, z0), at(w, z1), at(-w, z1)] }, optics: { interaction: 'absorb' } };
      return x > (input.envelope.keepOut || 0) && q.clip.pts3.every((p) => RF.Geo.envInside(input.envelope, p, -1e-3)) ? [q] : [];
    })();
    shadeInit(); search(cfg.steps[0], cfg.t0, cfg.t1, 1); relief(2);
    let best = null;
    const reset = (i, g) => { lib[i].fill(null); cells[i].gain = g; shift[i] = shiftsOf(i, st[i].h); };
    // trace minus model, smoothed along the cut-off scans (their 0.05 deg readings are mostly ray noise above the edge)
    const residual = (tr, k) => {
      const d = new Float64Array(K), l = [0, 0, 0]; for (let q = 0; q < K; q++) d[q] = tr.T[q] - T[k][q]; for (let q = 0; q < 3; q++) l[q] = tr.lm[q] - LT[k][q];
      if (X.cut) for (const a of X.cut.scan) for (let r = 0; r < cfg.smooth; r++) { const o = a.map((i) => d[i]); for (let j = 1; j + 1 < a.length; j++) d[a[j]] = 0.5 * o[j] + 0.25 * (o[j - 1] + o[j + 1]); }
      return { d, l };
    };
    for (let round = 1; round <= cfg.steps.length; round++) {
      // re-integrate the patches at the present aims and depths, and fold in what the trace sees and the model does not
      for (let i = 0; i < N; i++) reset(i, 1);
      const surf = surfaces(), all = round > 1, trs = bulbs.map((bb, k) => (k === 0 || all ? traceReadings(input, tools, surf, X, conv, bb, k ? cfg.raysB : cfg.rays) : null)), tr = trs[0];
      const gain = cells.map((c, i) => Math.max(0.3, Math.min(1.1, tr.net['f' + i] / getP(i, st[i].o, st[i].h).lm)));
      for (let i = 0; i < N; i++) reset(i, gain[i]);
      for (let k = 0; k < nB; k++) { bg[k].fill(0); bgL[k].fill(0); } rebuild();
      const res = bulbs.map((b, k) => residual(trs[k] || tr, trs[k] ? k : 0));
      const seen = bulbs.map((b, k) => { const t = T[k].slice(); for (let q = 0; q < K; q++) t[q] = Math.max(0, t[q] + res[k].d[q]); return evalBeam(X, t, LT[k].map((x, q) => x + res[k].l[q]), cfg); });
      const v = seen.reduce((t, x, k) => t + x * bulbs[k].w, 0);
      if (DEV.log) { const a = {}; evalBeam(X, tr.T, tr.lm, cfg, a); log('trace', JSON.stringify(a)); for (let k = 0; k < nB; k++) { const w = {}, t = T[k].slice(); for (let q = 0; q < K; q++) t[q] = Math.max(0, t[q] + res[k].d[q]); evalBeam(X, t, LT[k], cfg, w); log('  bulb', k, Object.entries(w.rows).filter((e) => e[1] < 0.2).map((e) => e.join(' ')).join(', '), 'cut', w.cutG.toFixed(2), w.cutV.toFixed(2), w.step.toFixed(2), 'F', w.F.toFixed(2)); } log('round', round, 'traced', v.toFixed(3), 'by bulb', seen.map((x) => x.toFixed(3)).join(' ')); }
      if (all && best && v < best.v) {     // the search went astray: go on from the best lamp traced so far, with both residuals
        for (let i = 0; i < N; i++) { st[i] = Object.assign({}, best.st[i]); cells[i].scale = best.sc[i]; reset(i, best.gain[i]); } shadeInit();
        for (let k = 0; k < nB; k++) { for (let q = 0; q < K; q++) bg[k][q] = 0.5 * (best.res[k].d[q] + res[k].d[q]); for (let q = 0; q < 3; q++) bgL[k][q] = 0.5 * (best.res[k].l[q] + res[k].l[q]); }
      } else {
        const m = all && best ? cfg.mix : 1;
        for (let k = 0; k < nB; k++) { for (let q = 0; q < K; q++) bg[k][q] = m * res[k].d[q] + (m < 1 ? (1 - m) * best.res[k].d[q] : 0); for (let q = 0; q < 3; q++) bgL[k][q] = res[k].l[q]; }
        if (all || cfg.steps.length === 1) best = { v, surf, st: st.map((x) => Object.assign({}, x)), sc: cells.map((c) => c.scale), gain, res };
      }
      if (round === cfg.steps.length) break;
      home = round > 1 ? st.map((x) => Object.assign({}, x)) : null;     // later rounds stay near the lamp just traced, where the residual holds
      search(cfg.steps[round], round === 1 ? 4e-4 : 6e-5, round === 1 ? 3e-5 : 1e-5, round === 1 ? 0.4 : 0.2);
    }
    const surf = best.surf;
    if (DEV.noise) DEV.noise({ X, T, st, cells, bulbs, bg, read: (k, rays) => traceReadings(input, tools, surf, X, conv, bulbs[k], rays) });
    return { surfaces: surf, notes: [N + ' facets, ' + sect.length + ' sectors, focal lengths ' + Math.min(...sect.map((s) => s.f)).toFixed(1) + '-' + Math.max(...sect.map((s) => s.f)).toFixed(1) + ' mm'] };
  }
  function inside(s, input) {
    const env = input.envelope, G = RF.Geo.compile([s]), keep = env.keepOut || 0, S = input.source.pos;
    for (const poly of RF.Geo.outline(G, 0)) for (const p of poly) { if (!RF.Geo.envInside(env, p, -1e-3)) return false; if (V.dist(p, S) < keep + 0.3) return false; }
    return true;
  }
  // the real trace, read at the model's feature directions
  function traceReadings(input, tools, surf, X, conv, bulb, rays) {
    const src = Object.assign({}, tools.scene.source, { pos: V.add(tools.scene.source.pos, bulb.d), power: tools.scene.source.power * bulb.p });
    const scene = Object.assign({}, tools.scene, { source: src, sim: Object.assign({}, tools.scene.sim, { bounces: 3 }) }), P = RF.Engine.prepare(scene, surf.concat(input.fixed || []));
    const o = { win: [-45, 45, -20, 26], step: 0.05, conv, distance: Infinity, centre: input.source.pos.slice() }; P.ffStreams = [o];
    P.guideLearn = true;
    let c = RF.Engine.newCtx(P, 200000, 0); RF.Engine.traceRange(c, 0, 200000); c.next = c.N; c.done = true;
    while (c.N < rays) { const n1 = c.N, g = RF.Engine.buildGuide(c); c = RF.Engine.extend(c, Math.min(rays, 2 * n1), g); RF.Engine.traceRange(c, n1, c.N); c.next = c.N; c.done = true; }
    if (DEV.log) { const e = c.E; DEV.log('energy', JSON.stringify(Object.fromEntries(Object.entries(e).map(([k, v]) => [k, +(v / e.emitted).toFixed(4)])))); if (DEV.trace) DEV.trace(c, P, surf); }
    const G = RF.FarField.build(c, o), T = new Float64Array(X.K), lm = [0, 0, 0];
    for (let q = 0; q < X.K; q++) { const v = X.V[q], r = q < X.nBox ? RF.FarField.intensityAt(G, X.H[q], v, v >= 9.5 ? 1 : v > 1.3 ? 0.8 : v > 0.7 ? 0.5 : 0.2, v >= 9.5 ? 1 : v > 1.3 ? 0.3 : 0.2) : RF.FarField.intensityAt(G, X.H[q], X.V[q], 0.25, 0.035); T[q] = r.cd > 0 ? r.cd : 0; }
    for (let j = 0; j < G.nv; j++) { const v = G.v0 + (j + 0.5) * G.step; if (v > 5) break; for (let i = 0; i < G.nh; i++) { const h = Math.abs(G.h0 + (i + 0.5) * G.step), e = G.E[j * G.nh + i]; if (v < 2) lm[0] += e; if (h < 30 && v > -15) { if (v < -4) lm[1] += e; lm[2] += e; } } }
    const net = {}; surf.forEach((f, i) => { net[f.id] = c.occ.out1K[i] - c.occ.blockedK[i]; });
    return { T, lm, net };
  }
  CFG.minScale = 0.9; CFG.sizeW = 0.3; CFG.lead = 0.004; CFG.rays = 4000000; CFG.raysB = 2000000; CFG.mix = 0.6; CFG.smooth = 3; CFG.boxH = 0.7; CFG.boxV = 0.14;

  RF.Solvers.register({ id: 'facet-fit', name: 'Facet fit (halogen low beam)', version: '1.0', modes: ['paint'], settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }], solve });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
