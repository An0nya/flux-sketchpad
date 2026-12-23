/* Flux headlamp bench: sonnet56-hl-v13's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-sonnet56-hl-v13--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// solver.js — FMVSS 108 LB2V low beam for an axial-filament halogen: a faceted free-form reflector whose facet aims and
// horizontal spreads are found by a seeded stochastic search on a fast internal model of the bench score.
//
// Pipeline: (1) lay out facets in angular coordinates seen from the filament (azimuth sectors x polar rings), each on its
// own paraboloid as deep as the envelope allows; (2) model each facet's far-field footprint exactly (same quadric the
// app compiles) with fixed low-discrepancy samples; (3) hill-climb aim (h, v) and spread s per facet against a surrogate
// of the score (reach, uniformity, below-4D, peak, efficiency, glare, FMVSS rows, cut-off); (4) check with the judge and
// tighten whatever it disagrees on.
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const V3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    len: (a) => Math.hypot(a[0], a[1], a[2]), norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  };
  const dirOfHV = (h, v) => [Math.cos(v * D2R) * Math.cos(h * D2R), -Math.cos(v * D2R) * Math.sin(h * D2R), Math.sin(v * D2R)];

  // ------------------------------------------------------------------ the far-field grid of the internal model
  const GH0 = -40, GDH = 0.25, NH = 320, GV0 = -15, GDV = 0.1, NV = 280;   // v: -15 .. +13 deg
  const NC = NH * NV;
  const OMEGA = GDH * GDV * D2R * D2R;
  const cellOf = (h, v) => {
    const i = Math.floor((h - GH0) / GDH), j = Math.floor((v - GV0) / GDV);
    return i >= 0 && i < NH && j >= 0 && j < NV ? j * NH + i : -1;
  };
  // the cells of a kernel box around (h, v): +-kh x +-kv degrees
  function boxCells(h, v, kh, kv) {
    let i0 = Math.round((h - kh - GH0) / GDH), i1 = Math.round((h + kh - GH0) / GDH);
    let j0 = Math.round((v - kv - GV0) / GDV), j1 = Math.round((v + kv - GV0) / GDV);
    if (i1 <= i0) i1 = i0 + 1; if (j1 <= j0) j1 = j0 + 1;
    i0 = Math.max(0, i0); i1 = Math.min(NH, i1); j0 = Math.max(0, j0); j1 = Math.min(NV, j1);
    const out = [];
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) out.push(j * NH + i);
    return out;
  }
  function flatBoxes(list) {      // many boxes -> flat typed arrays; value of box b = mean cd over its cells
    const start = new Int32Array(list.length + 1); let n = 0;
    list.forEach((c, b) => { start[b] = n; n += c.length; }); start[list.length] = n;
    const idx = new Int32Array(n); let p = 0; for (const c of list) for (const x of c) idx[p++] = x;
    const inv = new Float64Array(list.length); list.forEach((c, b) => { inv[b] = c.length ? 1 / (c.length * OMEGA) : 0; });
    return { start, idx, inv, n: list.length };
  }
  const boxCd = (B, I, b) => { let s = 0; for (let p = B.start[b], e = B.start[b + 1]; p < e; p++) s += I[B.idx[p]]; return s * B.inv[b]; };

  // fast angle functions for the footprint loop (error under 0.01 deg where the grid is)
  function atanDeg(t) {
    const a = Math.abs(t), z = a > 1 ? 1 / a : a, z2 = z * z;
    let r = z * (0.9998660 + z2 * (-0.3302995 + z2 * (0.1801410 + z2 * (-0.0851330 + z2 * 0.0208351))));
    if (a > 1) r = Math.PI / 2 - r;
    return (t < 0 ? -r : r) * R2D;
  }
  const asinDeg = (z) => atanDeg(z / Math.sqrt(Math.max(1e-12, 1 - z * z)));

  // ------------------------------------------------------------------ deterministic sample sets
  function halton(i, base) { let f = 1, r = 0; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; }

  // filament: points on the skin of an axial cylinder, with outward normals
  function filamentSamples(src, n, offset) {
    const axis = V3.norm(src.axis || [1, 0, 0]), r = src.radius || 0.7, L = src.length || 4.5;
    let e1 = V3.cross([0, 0, 1], axis); if (V3.len(e1) < 1e-6) e1 = V3.cross([0, 1, 0], axis); e1 = V3.norm(e1);
    const e2 = V3.cross(axis, e1), pSide = L / (L + r), out = [];
    for (let k = 0; k < n; k++) {
      const i = k + 1 + offset, u = halton(i, 5), w = halton(i, 7), z = halton(i, 11);
      let p, nr;
      if (z < pSide) {
        const t = w * 2 * Math.PI, nn = V3.add(V3.mul(e1, Math.cos(t)), V3.mul(e2, Math.sin(t)));
        p = V3.add(V3.mul(axis, (u - 0.5) * L), V3.mul(nn, r)); nr = nn;
      } else {
        const end = (z - pSide) / (1 - pSide) < 0.5 ? -1 : 1, t = w * 2 * Math.PI, rr = r * Math.sqrt(u);
        p = V3.add(V3.mul(axis, end * L / 2), V3.add(V3.mul(e1, rr * Math.cos(t)), V3.mul(e2, rr * Math.sin(t))));
        nr = V3.mul(axis, end);
      }
      out.push({ p: V3.add(src.pos, p), n: nr });
    }
    return out;
  }

  // ------------------------------------------------------------------ envelope helpers
  const inside = (RF, env, p, margin) => {
    const half = env.half.map((h) => Math.max(1e-3, h - margin));
    return RF.Geo.envInside({ shape: env.shape, center: env.center, half, axis: env.axis }, p, 0);
  };
  // direction from the filament: alpha = polar angle from the BACKWARD axis (-x), phi = azimuth (0 = left (+y), 90 = up)
  const focusDir = (alpha, phi) => [-Math.cos(alpha), Math.sin(alpha) * Math.cos(phi), Math.sin(alpha) * Math.sin(phi)];
  const paraPoint = (S, f, alpha, phi) => {
    const r = f / (Math.cos(alpha / 2) ** 2);
    return V3.add(S, V3.mul(focusDir(alpha, phi), r));
  };

  // ------------------------------------------------------------------ facet layout
  function layout(RF, input, G) {
    const env = input.envelope, S = input.source.pos, keep = env.keepOut || 0;
    const maxN = input.limits.maxFacets;
    let nS = G.nS, nR = G.nR;
    if (nS * nR > maxN) {
      nR = Math.max(1, Math.min(nR, Math.round(Math.sqrt(maxN / 2.5))));
      nS = Math.max(1, Math.floor(maxN / nR));
    }
    const fMin = keep + 2;
    const facets = [];
    for (let k = 0; k < nS; k++) {
      const p0 = -Math.PI / 2 + 2 * Math.PI * k / nS, p1 = p0 + 2 * Math.PI / nS;
      const phis = [p0, (p0 + p1) / 2, p1];
      const fits = (f, a) => phis.every((p) => {
        const q = paraPoint(S, f, a, p);
        return inside(RF, env, q, G.margin) && V3.len(V3.sub(q, S)) > keep + 1;
      });
      // lateral room of the envelope in this direction (seen across from the bulb)
      let room = Infinity;
      for (const p of phis) {
        const d = [0, Math.cos(p), Math.sin(p)];
        let best = 0;
        for (let x = env.center[0] - env.half[0]; x <= env.center[0] + env.half[0]; x += env.half[0] / 20) {
          const iv = RF.Geo.envInterval(env, [x, S[1], S[2]], d);
          if (iv[1] > iv[0] && iv[1] > best) best = iv[1];
        }
        room = Math.min(room, best);
      }
      const a0 = G.alpha0 * D2R;
      // largest polar angle reachable with focal length f (walking outwards from a0)
      const aMax = (f) => { let a = a0; while (a + D2R <= G.alphaCap * D2R && fits(f, a + D2R)) a += D2R; return a; };
      // inner focal length: as deep as the back of the envelope allows, up to cIn x room
      let fIn = Math.max(fMin, G.cIn * room, G.fFloor);   // small lamps: go as deep as the back allows
      const aSplit = G.alphaSplit * D2R;
      const fitsRange = (f, lo, hi) => { for (let a = lo; a <= hi + 1e-9; a += (hi - lo) / 8) if (!fits(f, a)) return false; return true; };
      while (fIn > fMin && !fitsRange(fIn, a0, aSplit)) fIn *= 0.97;
      let fOut = Math.max(fIn, G.cOut * room, G.fFloor);
      while (fOut > fIn && !(fits(fOut, aSplit) && aMax(fOut) > aSplit + 20 * D2R)) fOut = Math.max(fIn, fOut * 0.97);
      let a1 = Math.max(a0 + 20 * D2R, aMax(fOut));
      // ring edges: equal share of (emission-weighted) solid angle
      const w = (a) => Math.sin(a) * (Math.sin(a) + 0.25 * Math.abs(Math.cos(a)));
      const cum = [0], M = 200;
      for (let i = 0; i < M; i++) cum.push(cum[i] + w(a0 + (a1 - a0) * (i + 0.5) / M));
      const edges = [a0];
      for (let j = 1; j < nR; j++) {
        const t = cum[M] * j / nR; let i = 0; while (cum[i + 1] < t) i++;
        edges.push(a0 + (a1 - a0) * (i + (t - cum[i]) / (cum[i + 1] - cum[i])) / M);
      }
      edges.push(a1);
      let fPrev = 0;
      for (let j = 0; j < nR; j++) {
        const aa = edges[j], ab = edges[j + 1];
        const f = Math.max(fPrev, (aa + ab) / 2 < aSplit ? fIn : fOut); fPrev = f;
        facets.push({ id: 'f' + k + '_' + j, k, j, a0: aa, a1: ab, p0, p1, f });
      }
    }
    return { facets, nS, nR };
  }

  // ------------------------------------------------------------------ one facet as a surface
  function surfaceOf(RF, input, fc, st) {
    const S = input.source.pos;
    const ac = (fc.a0 + fc.a1) / 2, pc = (fc.p0 + fc.p1) / 2;
    const P = paraPoint(S, fc.f, ac, pc);
    const ah = dirOfHV(st.h, st.v);
    const Z = V3.add(P, V3.mul(ah, 1e5));
    const surf = { type: 'facet', id: fc.id, P, S0: S.slice(), Z, flat: false, di: null, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity } };
    if (Math.abs(st.s) > 0.05) {
      // horizontal half-width of the facet as the reflected beam sees it
      let lo = Infinity, hi = -Infinity;
      let side = V3.norm(V3.cross(ah, [0, 0, 1]));
      for (const [a, p] of [[fc.a0, fc.p0], [fc.a0, fc.p1], [fc.a1, fc.p0], [fc.a1, fc.p1], [ac, fc.p0], [ac, fc.p1], [fc.a0, pc], [fc.a1, pc]]) {
        const t = V3.dot(V3.sub(paraPoint(S, fc.f, a, p), P), side);
        lo = Math.min(lo, t); hi = Math.max(hi, t);
      }
      const half = Math.max(1, (hi - lo) / 2);
      surf.vg = [-Math.tan(st.s * D2R) / half, 0];
      surf.ax = side;
    }
    return surf;
  }
  function quadricOf(RF, surf) {
    return surf.vg ? RF.Geo.facetQuadric2(surf.P, surf.S0, surf.Z, surf.vg, surf.ax) : RF.Geo.facetQuadric(surf.P, surf.S0, surf.Z, null);
  }
  // where the ray from the filament centre along d meets the facet's quadric (the root nearest tGuess)
  function hitFocus(q, P, S, d, tGuess) {
    const A = q.A, b = q.b, x0 = S[0] - P[0], x1 = S[1] - P[1], x2 = S[2] - P[2];
    const Ad0 = A[0] * d[0] + A[1] * d[1] + A[2] * d[2], Ad1 = A[3] * d[0] + A[4] * d[1] + A[5] * d[2], Ad2 = A[6] * d[0] + A[7] * d[1] + A[8] * d[2];
    const Ax0 = A[0] * x0 + A[1] * x1 + A[2] * x2, Ax1 = A[3] * x0 + A[4] * x1 + A[5] * x2, Ax2 = A[6] * x0 + A[7] * x1 + A[8] * x2;
    const a = d[0] * Ad0 + d[1] * Ad1 + d[2] * Ad2;
    const bb = 2 * (x0 * Ad0 + x1 * Ad1 + x2 * Ad2) + b[0] * d[0] + b[1] * d[1] + b[2] * d[2];
    const c = x0 * Ax0 + x1 * Ax1 + x2 * Ax2 + b[0] * x0 + b[1] * x1 + b[2] * x2;
    let t;
    if (Math.abs(a) < 1e-14) t = -c / bb;
    else {
      const disc = bb * bb - 4 * a * c; if (disc < 0) return NaN;
      const sq = Math.sqrt(disc), qq = -0.5 * (bb + (bb >= 0 ? sq : -sq));
      const t1 = qq / a, t2 = c / qq;
      t = Math.abs(t1 - tGuess) < Math.abs(t2 - tGuess) ? t1 : t2;
    }
    return t > 0 ? t : NaN;
  }
  function facetCorners(RF, input, fc, surf) {
    const S = input.source.pos, q = quadricOf(RF, surf);
    const at = (a, p) => {
      const d = focusDir(a, p), t = hitFocus(q, surf.P, S, d, fc.f / Math.cos(a / 2) ** 2);
      return V3.add(S, V3.mul(d, Number.isFinite(t) ? t : fc.f / Math.cos(a / 2) ** 2));
    };
    const am = (fc.a0 + fc.a1) / 2, pm = (fc.p0 + fc.p1) / 2;
    return {
      corners: [at(fc.a0, fc.p0), at(fc.a1, fc.p0), at(fc.a1, fc.p1), at(fc.a0, fc.p1)],
      extra: [at(am, fc.p0), at(am, fc.p1), at(fc.a0, pm), at(fc.a1, pm), at(am, pm)],
    };
  }

  // ------------------------------------------------------------------ obstacles (cap disc and our shades)
  function blockers(surfaces) {
    return surfaces.filter((s) => s.type === 'plane' && s.optics && s.optics.interaction === 'absorb' && Math.abs(Math.abs(s.n[0]) - 1) < 1e-9);
  }
  // does the ray o + t d (t in (0, tmax)) hit a shade?  Shades are planes x = const, clip disc (optionally lower half)
  function blocked(B, o, d, tmax) {
    for (const s of B) {
      const t = (s.P[0] - o[0]) / d[0];
      if (!(t > 1e-6 && t < tmax)) continue;
      const y = o[1] + t * d[1] - s.P[1], z = o[2] + t * d[2] - s.P[2];
      if (s.clip.kind === 'disc') { if (y * y + z * z <= s.clip.r * s.clip.r) return true; }
      else if (s.halfR !== undefined) { if (z <= 0 && y * y + z * z <= s.halfR * s.halfR) return true; }
    }
    return false;
  }

  // ------------------------------------------------------------------ footprint of one facet
  function Footprint(n) { return { idx: new Int32Array(n), lm: new Float64Array(n), m: 0, tot: 0, fg: 0, grid: 0, win: 0, vTop: 0, vMid: 0, hMid: 0 }; }
  // A facet's footprint: the reflected direction is computed EXACTLY at 3 x 3 nodes on the facet for five filament points
  // (centre, both ends, two across), then interpolated for thousands of samples (quadratic along the filament, linear across
  // it, bilinear over the facet).  Sample weights do not depend on the aim, so they are computed once.  Dense samples
  // matter: with sparse ones the search learns to hide light in the gaps of the sample set.
  function prepFacet(ctx, fc, fil, nSamp, seedOff) {
    const input = ctx.input, S = input.source.pos;
    const ca = Math.cos(fc.a0), cb = Math.cos(fc.a1), omega = (ca - cb) * (fc.p1 - fc.p0);
    const k0 = ctx.power / Math.PI * omega / nSamp * input.limits.reflectivity;
    const node = new Int32Array(nSamp), bw = new Float64Array(4 * nSamp), fx = new Float64Array(4 * nSamp), lm = new Float64Array(nSamp);
    const { axis, e1, e2 } = ctx.frame;
    for (let k = 0; k < nSamp; k++) {
      const u = halton(k + 1 + seedOff, 2), w = halton(k + 1 + seedOff, 3);
      const iu = u < 0.5 ? 0 : 1, iw = w < 0.5 ? 0 : 1, tu = 2 * u - iu, tw = 2 * w - iw;
      node[k] = 3 * iu + iw;            // first node of the sample's quad: 0, 1, 3 or 4
      bw[4 * k] = (1 - tu) * (1 - tw); bw[4 * k + 1] = (1 - tu) * tw; bw[4 * k + 2] = tu * (1 - tw); bw[4 * k + 3] = tu * tw;
      const f = fil[(k + seedOff) % fil.length], rel = V3.sub(f.p, S);
      const x = V3.dot(rel, axis);
      fx[4 * k] = x; fx[4 * k + 1] = x * x; fx[4 * k + 2] = V3.dot(rel, e1); fx[4 * k + 3] = V3.dot(rel, e2);
      const a = Math.acos(ca - u * (ca - cb)), p = fc.p0 + w * (fc.p1 - fc.p0), d = focusDir(a, p);
      const t = fc.f / Math.cos(a / 2) ** 2, Q = V3.add(S, V3.mul(d, t)), v = V3.sub(Q, f.p), dist = V3.len(v);
      const ce = V3.dot(f.n, v) / dist;
      lm[k] = ce > 0 && !blocked(ctx.B, f.p, V3.mul(v, 1 / dist), dist) ? k0 * ce * (t * t) / (dist * dist) : 0;
    }
    const nodes = [];
    for (const u of [0, 0.5, 1]) for (const w of [0, 0.5, 1]) {
      const a = Math.acos(ca - u * (ca - cb)), p = fc.p0 + w * (fc.p1 - fc.p0);
      nodes.push({ d: focusDir(a, p), t: fc.f / Math.cos(a / 2) ** 2 });
    }
    fc.node = node; fc.bw = bw; fc.fx = fx; fc.lm = lm; fc.nodes = nodes; fc.n = nSamp;
    return fc;
  }
  const hist = new Int32Array(NV + 2);
  const base = Int32Array.from([0, 10, 20, 30, 40]);
  const coef = new Float64Array(90), five = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
  function footprint(RF, ctx, fc, st, out) {
    const { input } = ctx, S = input.source.pos;
    const surf = surfaceOf(RF, input, fc, st), q = quadricOf(RF, surf), P = surf.P, A = q.A, b = q.b;
    const { axis, e1, e2 } = ctx.frame, hl = ctx.halfLen, rr = ctx.radius;
    const pts = [S, V3.add(S, V3.mul(axis, -hl)), V3.add(S, V3.mul(axis, hl)), V3.add(S, V3.mul(e1, rr)), V3.add(S, V3.mul(e2, rr))];
    for (let n = 0; n < 9; n++) {
      const nd = fc.nodes[n], d = nd.d;
      let t = hitFocus(q, P, S, d, nd.t); if (!Number.isFinite(t)) t = nd.t;
      const Qx = S[0] + d[0] * t, Qy = S[1] + d[1] * t, Qz = S[2] + d[2] * t;
      const px = Qx - P[0], py = Qy - P[1], pz = Qz - P[2];
      let nx = 2 * (A[0] * px + A[1] * py + A[2] * pz) + b[0], ny = 2 * (A[3] * px + A[4] * py + A[5] * pz) + b[1], nz = 2 * (A[6] * px + A[7] * py + A[8] * pz) + b[2];
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= nl; ny /= nl; nz /= nl;
      for (let j = 0; j < 5; j++) {
        let ix = Qx - pts[j][0], iy = Qy - pts[j][1], iz = Qz - pts[j][2];
        const l = Math.sqrt(ix * ix + iy * iy + iz * iz); ix /= l; iy /= l; iz /= l;
        const dn = 2 * (ix * nx + iy * ny + iz * nz), rx = ix - dn * nx, ry = iy - dn * ny, rz = iz - dn * nz;
        five[j][0] = atanDeg(-ry / Math.max(0.05, rx)); five[j][1] = asinDeg(rz);
      }
      for (let c = 0; c < 2; c++) {
        const r0 = five[0][c], rm = five[1][c], rp = five[2][c], o = 10 * n + 5 * c;
        coef[o] = r0; coef[o + 1] = (rp - rm) / (2 * hl); coef[o + 2] = (rp + rm - 2 * r0) / (2 * hl * hl);
        coef[o + 3] = (five[3][c] - r0) / rr; coef[o + 4] = (five[4][c] - r0) / rr;
      }
    }
    let m = 0, tot = 0, fg = 0, grid = 0, win = 0, sh = 0, sv = 0;
    const w0 = ctx.win[0], w1 = ctx.win[1], w2 = ctx.win[2], w3 = ctx.win[3];
    hist.fill(0);
    const node = fc.node, bw = fc.bw, fx = fc.fx, L = fc.lm, idx = out.idx, olm = out.lm;
    for (let k = 0; k < fc.n; k++) {
      const lm = L[k]; if (!(lm > 0)) continue;
      const nn = node[k], k4 = 4 * k;
      const o0 = base[nn], o1 = o0 + 10, o2 = o0 + 30, o3 = o0 + 40;
      const g0 = bw[k4], g1 = bw[k4 + 1], g2 = bw[k4 + 2], g3 = bw[k4 + 3], x = fx[k4], xx = fx[k4 + 1], y = fx[k4 + 2], z = fx[k4 + 3];
      const H = g0 * (coef[o0] + x * coef[o0 + 1] + xx * coef[o0 + 2] + y * coef[o0 + 3] + z * coef[o0 + 4])
        + g1 * (coef[o1] + x * coef[o1 + 1] + xx * coef[o1 + 2] + y * coef[o1 + 3] + z * coef[o1 + 4])
        + g2 * (coef[o2] + x * coef[o2 + 1] + xx * coef[o2 + 2] + y * coef[o2 + 3] + z * coef[o2 + 4])
        + g3 * (coef[o3] + x * coef[o3 + 1] + xx * coef[o3 + 2] + y * coef[o3 + 3] + z * coef[o3 + 4]);
      const Vv = g0 * (coef[o0 + 5] + x * coef[o0 + 6] + xx * coef[o0 + 7] + y * coef[o0 + 8] + z * coef[o0 + 9])
        + g1 * (coef[o1 + 5] + x * coef[o1 + 6] + xx * coef[o1 + 7] + y * coef[o1 + 8] + z * coef[o1 + 9])
        + g2 * (coef[o2 + 5] + x * coef[o2 + 6] + xx * coef[o2 + 7] + y * coef[o2 + 8] + z * coef[o2 + 9])
        + g3 * (coef[o3 + 5] + x * coef[o3 + 6] + xx * coef[o3 + 7] + y * coef[o3 + 8] + z * coef[o3 + 9]);
      tot += lm;
      if (H >= -30 && H <= 30 && Vv >= -15 && Vv <= 5) { grid += lm; if (Vv < -4) fg += lm; }
      if (H >= w0 && H <= w1 && Vv >= w2 && Vv <= w3) win += lm;
      const c = cellOf(H, Vv);
      if (c >= 0) { idx[m] = c; olm[m] = lm; m++; hist[(c / NH) | 0]++; sh += H; sv += Vv; }
    }
    out.m = m; out.tot = tot; out.fg = fg; out.grid = grid; out.win = win;
    let acc = 0, top = NV - 1; const cut = 0.03 * m;
    for (let j = NV - 1; j >= 0; j--) { acc += hist[j]; if (acc > cut) { top = j; break; } }
    out.vTop = GV0 + (top + 1) * GDV; out.hMid = m ? sh / m : 0; out.vMid = m ? sv / m : 0;
    return out;
  }

  // ------------------------------------------------------------------ road, glare and spec lookups
  function hvLamp(d) {
    const r = Math.hypot(d[0], d[1], d[2]);
    return [Math.atan2(-d[1], d[0]) * R2D, Math.asin(d[2] / r) * R2D];
  }
  function buildRoad() {
    const lamps = [[0, 0.7, 0.65], [0, -0.7, 0.65]];
    const boxes = [];
    const station = (p, face, up) => {       // two lamps: [box id, coefficient]
      const terms = [];
      for (const L of lamps) {
        const d = [p[0] - L[0], p[1] - L[1], p[2] - L[2]], r2 = V3.dot(d, d), r = Math.sqrt(r2);
        const cos = up ? -d[2] / r : V3.dot(d, face) / r;
        if (!(cos > 0)) continue;
        const hv = hvLamp(d);
        if (hv[0] < GH0 + 0.5 || hv[0] > -GH0 - 0.5 || hv[1] < GV0 + 0.5) continue;
        terms.push(boxes.length, cos / r2);
        boxes.push(boxCells(hv[0], hv[1], 0.2, 0.2));
      }
      return terms;
    };
    const lines = [];
    const straight = (y, near, far) => {
      const st = []; for (let x = near; x <= far; x += 1) st.push([x, station([x, y, 0.25], [1, 0, 0], false)]);
      return st;
    };
    lines.push({ name: 'sR', edges: [straight(-1.65, 10, 160)], spec: [50, 70, 140, 0.2] });
    lines.push({ name: 'sL', edges: [straight(4.95, 15, 90)], spec: [40, 50, 70, 0.2] });
    const curve = (R, sg) => {
      const edge = (side) => {
        const st = [];
        for (let s = 10; s <= (R > 200 ? 74 : 64); s += 1) {
          const a = s / R, c = [R * Math.sin(a), sg * R * (1 - Math.cos(a))], t = [Math.cos(a), sg * Math.sin(a)], nL = [-t[1], t[0]];
          st.push([s, station([c[0] + side * 1.65 * nL[0], c[1] + side * 1.65 * nL[1], 0.25], [t[0], t[1], 0], false)]);
        }
        return st;
      };
      return [edge(-1), edge(1)];
    };
    lines.push({ name: 'c250R', edges: curve(250, -1), spec: [40, 50, 70, 0.15] });
    lines.push({ name: 'c250L', edges: curve(250, 1), spec: [40, 50, 70, 0.15] });
    lines.push({ name: 'c150R', edges: curve(150, -1), spec: [40, 45, 60, 0.15] });
    lines.push({ name: 'c150L', edges: curve(150, 1), spec: [40, 45, 60, 0.15] });
    const uni = [];
    for (let x = 10; x <= 100; x += 5) {
      const row = [];
      for (let i = 0; i < 10; i++) row.push(station([x, -1.8 + 3.6 * (i + 0.5) / 10, 0], null, true));
      uni.push(row);
    }
    return { lines, uni, boxes: flatBoxes(boxes) };
  }
  function buildGlare() {
    const boxes = [], steps = [], dt = 0.1, V = 50 / 3.6;
    for (let t = 0; t <= 500 / (2 * V) + 8; t += dt) {
      const gap = 500 - 2 * V * t, terms = [];
      for (const lb of [-0.62, 0.62]) {
        const dx = -2 - gap, dy = 0.37 - (3.6 + lb), dz = 1.2 - 0.68, fwd = -dx, left = -dy;
        if (!(fwd > 0)) continue;
        const d = [fwd, left, dz], hv = hvLamp(d), rr = V3.len(d), cosT = fwd / rr;
        if (cellOf(hv[0], hv[1]) < 0) continue;
        const th = Math.max(1, Math.acos(Math.max(-1, Math.min(1, cosT))) * R2D);
        terms.push(boxes.length, 10 * cosT / (rr * rr) / (th * th));
        boxes.push(boxCells(hv[0], hv[1], 0.2, 0.2));
      }
      steps.push(terms);
    }
    return { steps, boxes: flatBoxes(boxes), dt };
  }
  function glareDose(Gl, I) {
    const base = 5, dt = Gl.dt, down = 1 - Math.exp(-dt / 0.4), up = 1 - Math.exp(-dt / 3);
    let lk = NaN, dose = 0;
    const cache = Gl.cache || (Gl.cache = new Float64Array(Gl.boxes.n));
    for (let b = 0; b < Gl.boxes.n; b++) cache[b] = boxCd(Gl.boxes, I, b);
    for (const terms of Gl.steps) {
      let veil = 0; for (let q = 0; q < terms.length; q += 2) veil += cache[terms[q]] * terms[q + 1];
      const target = -Math.log2(base + veil);
      lk = Number.isNaN(lk) ? target : lk + (target - lk) * (target < lk ? down : up);
      dose += Math.log2(Math.pow(2, -lk) / base) * dt;
    }
    return dose;
  }

  function buildSpec(spec) {
    const boxes = [], rows = [];
    const k = spec.kernel || 0.229;
    const add = (h, v) => { boxes.push(boxCells(h, v, k, k)); return boxes.length - 1; };
    for (const it of spec.items) {
      const sup = typeof it.id === 'string' && it.id.startsWith('sup-');
      if (it.kind === 'point') rows.push({ sup, name: it.name, min: it.min, max: it.max, pts: [add(it.h, it.v)] });
      else if (it.kind === 'zone') {
        const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]);
        let h0 = Math.min(...hs), h1 = Math.max(...hs); if (it.max !== undefined) { if (h1 >= 19.5 && h1 - h0 > 5) h1 += 2; if (h0 <= -19.5 && h1 - h0 > 5) h0 -= 2; }
        const v0 = Math.min(...vs), v1 = Math.max(...vs);
        const nh = Math.max(1, Math.round((h1 - h0) / 0.4)), nv = Math.max(1, Math.round((v1 - v0) / 0.4)), pts = [];
        for (let i = 0; i <= nh; i++) for (let j = 0; j <= (v1 - v0 < 0.2 ? 0 : nv); j++) {
          const h = h0 + (h1 - h0) * i / nh, v = v1 - v0 < 0.2 ? (v0 + v1) / 2 : v0 + (v1 - v0) * j / nv;
          if (v < GV0 + NV * GDV - 0.3) pts.push(add(h, v));
        }
        if (pts.length) rows.push({ sup, name: it.name, min: it.min, max: it.max, pts });
      }
    }
    const grad = spec.items.find((i) => i.kind === 'gradient'), lin = spec.items.find((i) => i.kind === 'linearity');
    let cut = null;
    if (grad || lin) {
      // The cut-off is built to a template rather than found: all scans get their edge at the SAME height, between a
      // bright reading just below and a dark one just above, with no second edge higher up.  Boxes are wide enough that
      // the model's sampling noise cannot fake an edge (a 0.1 deg column of the model is far too noisy to differentiate).
      const hs = lin ? lin.hs : [grad.h], offs = [-0.14, 0.14, 0.45, 0.75, 1.05];
      const list = [];
      for (const h of hs) for (const o of offs) list.push({ h, o });
      cut = { hs, list, no: offs.length };
    }
    return { rows, boxes: flatBoxes(boxes), cut };
  }
  function setCut(ctx, v) {
    const C = ctx.Sp.cut; if (!C) return;
    ctx.cutBoxes = flatBoxes(C.list.map((e) => boxCells(e.h, v + e.o, 0.375, e.o < 0.2 ? 0.1 : 0.15)));
  }

  // ------------------------------------------------------------------ the surrogate score
  function reachF(d, s) {
    const fl = s[0], base = s[1], ceil = s[2];
    if (!(d > 0)) return 0.6;
    if (d < fl) return 0.6 + 0.15 * d / fl;
    if (d < base) return 0.75 + 0.25 * (d - fl) / (base - fl);
    if (d < ceil) return 1 + 0.5 * (d - base) / (ceil - base);
    return 1.5;
  }
  function reachOf(Rd, I, line) {
    let worst = Infinity, bonus = 0;
    const B = Rd.boxes;
    for (const st of line.edges) {
      let d = 0, prev = 0, prevX = 0;
      for (let i = 0; i < st.length; i++) {
        const x = st[i][0], t = st[i][1];
        let E = 0; for (let q = 0; q < t.length; q += 2) E += boxCd(B, I, t[q]) * t[q + 1];
        E /= x < 30 ? 1.8 : 1.07;                           // margin: stations between samples must hold, near ones by more
        if (E >= 5) { d = x; prev = E; prevX = x; continue; }
        if (i > 0) d = prevX + (x - prevX) * (prev - 5) / Math.max(1e-9, prev - E);
        // a little credit for light just past the first gap, so the search has a slope to climb
        for (let k = i; k < Math.min(st.length, i + 12); k += 3) {
          const tk = st[k][1]; let e = 0; for (let q = 0; q < tk.length; q += 2) e += boxCd(B, I, tk[q]) * tk[q + 1];
          bonus += Math.min(1, e / 5) / 4;
        }
        break;
      }
      worst = Math.min(worst, d);
    }
    return { d: worst, bonus: bonus / line.edges.length };
  }

  function evaluate(ctx, state, I, sums, detail) {
    const { Rd, Gl, Sp } = ctx;
    let reach = 0, bonus = 0; const d = {};
    for (const line of Rd.lines) {
      const r = reachOf(Rd, I, line); d[line.name] = r.d;
      reach += line.spec[3] * reachF(r.d, line.spec); bonus += r.bonus * line.spec[3];
    }
    let mx = 0, mn = Infinity;
    for (const row of Rd.uni) {
      let s = 0;
      for (const t of row) for (let q = 0; q < t.length; q += 2) s += boxCd(Rd.boxes, I, t[q]) * t[q + 1];
      s /= row.length; if (s > mx) mx = s; if (s < mn) mn = s;
    }
    const L = mx < 0.01 ? 5 : Math.log10(mx / Math.max(mn, 0.001));
    const uni = Math.max(-0.1, Math.min(0.25, 0.25 * (2.5 - L) / 2.5));
    const share = sums.grid > 0 ? sums.fg / sums.grid : 1;
    const b4 = share <= 0.05 ? 0.1 : share <= 0.15 ? 0.1 * (0.15 - share) / 0.1 : -0.25 * (share - 0.15) / 0.85;
    let pk = 0;
    for (let b = 0; b < ctx.peakBoxes.n; b++) { const c = boxCd(ctx.peakBoxes, I, b); if (c > pk) pk = c; }
    const pkT = Math.max(0, Math.min(0.05, 0.05 * (pk - 30000) / 30000));
    const otf = 0.7 + (2 / 3) * (sums.win / ctx.power);
    const dose = glareDose(Gl, I);
    const glare = Math.min(1, Math.pow(Math.max(0, (dose - 1) / 31), 1.35));
    // ---- rows
    let pen = 0, fails = 0; const failed = [], vals = [];
    for (let r = 0; r < Sp.rows.length; r++) {
      const row = Sp.rows[r], adj = ctx.adj[r];
      let lo = Infinity, hi = -Infinity;
      for (const b of row.pts) { const c = boxCd(Sp.boxes, I, b); if (c < lo) lo = c; if (c > hi) hi = c; }
      if (detail) vals.push([lo, hi]);
      const w = row.sup ? 0.5 : 1;
      let p = 0;
      if (row.min !== undefined) {
        const tgt = row.min * adj.lo;
        if (lo < tgt) { const def = (tgt - lo) / tgt; p += 0.12 * Math.min(1, def / 0.08) + 0.35 * def; }
        if (lo < row.min) { fails += w; failed.push(row.name + ' ' + Math.round(lo)); }
      }
      if (row.max !== undefined) {
        const tgt = row.max * adj.hi;
        if (hi > tgt) { const ex = (hi - tgt) / tgt; p += 0.12 * Math.min(1, ex / 0.08) + 0.25 * Math.min(4, ex); }
        if (hi > row.max) { fails += w; failed.push(row.name + ' ' + Math.round(hi) + '>'); }
      }
      pen += w * p;
    }
    let cutInfo = null;
    if (Sp.cut) {
      const C = Sp.cut, B = ctx.cutBoxes, no = C.no;
      cutInfo = [];
      for (let i = 0; i < C.hs.length; i++) {
        const below = boxCd(B, I, i * no), above = boxCd(B, I, i * no + 1);
        const step = Math.log10((below + 100) / (above + 100));
        const need = ctx.cutStep;
        if (step < need) pen += 0.22 * Math.min(2, (need - step) / need);
        if (below < ctx.cutLit[i]) pen += 0.15 * (1 - below / ctx.cutLit[i]);
        // nothing higher up that could read as another edge
        const s = ctx.cutLim[i], lim = [0.045 * below * s[0], 0.022 * below * s[1], 0.02 * below * s[2]];   // the judge ignores steps under 2 % of the scan top
        for (let k = 0; k < 3; k++) {
          const c = boxCd(B, I, i * no + 2 + k), m = Math.max(150, lim[k]);
          if (c > m) pen += 0.09 * Math.min(2, (c - m) / m);
        }
        cutInfo.push([+step.toFixed(2), Math.round(below)]);
      }
    }
    const base = (reach + 0.02 * bonus) * (1 + uni + b4 + pkT) * otf * (1 - glare);
    const J = base * Math.exp(-ctx.penW * pen);
    if (!detail) return J;
    return { J, base, pen, fails, failed, vals, d, reach, uni, b4, share, pk, otf, dose, glare, cut: cutInfo };
  }

  // ------------------------------------------------------------------ direct light (what misses the reflector)
  function directLight(ctx, facets, n) {
    const { input, B, power } = ctx, S = input.source.pos;
    const I = new Float64Array(NC); let fg = 0, grid = 0, win = 0;
    const fil = filamentSamples(input.source, 509, 9000);
    const sectors = new Map();
    for (const fc of facets) { let s = sectors.get(fc.k); if (!s) sectors.set(fc.k, (s = { p0: fc.p0, p1: fc.p1, a0: Infinity, a1: -Infinity })); s.a0 = Math.min(s.a0, fc.a0); s.a1 = Math.max(s.a1, fc.a1); }
    const list = [...sectors.values()];
    // only the forward cone that can reach the model grid matters
    const c0 = Math.cos(45 * D2R);
    for (let k = 0; k < n; k++) {
      const u = halton(k + 1, 2), w = halton(k + 1, 3);
      const ct = 1 - u * (1 - c0), st = Math.sqrt(1 - ct * ct), t = 2 * Math.PI * w;
      const d = [ct, st * Math.cos(t), st * Math.sin(t)], f = fil[(k * 13) % fil.length];
      const ce = V3.dot(f.n, d); if (!(ce > 0)) continue;
      const lm = power / Math.PI * ce * (2 * Math.PI * (1 - c0)) / n;
      const alpha = Math.PI - Math.acos(d[0]);
      let phi = Math.atan2(d[2], d[1]); while (phi < -Math.PI / 2) phi += 2 * Math.PI;
      if (list.some((s) => phi >= s.p0 && phi < s.p1 && alpha >= s.a0 && alpha <= s.a1)) continue;
      if (blocked(B, f.p, d, 1e9)) continue;
      const hv = [Math.atan2(-d[1], d[0]) * R2D, Math.asin(d[2]) * R2D];
      if (hv[0] >= -30 && hv[0] <= 30 && hv[1] >= -15 && hv[1] <= 5) { grid += lm; if (hv[1] < -4) fg += lm; }
      if (hv[0] >= ctx.win[0] && hv[0] <= ctx.win[1] && hv[1] >= ctx.win[2] && hv[1] <= ctx.win[3]) win += lm;
      const c = cellOf(hv[0], hv[1]); if (c >= 0) I[c] += lm;
    }
    return { I, fg, grid, win };
  }

  // ------------------------------------------------------------------ the search
  const apply = (I, fp, sign) => { const idx = fp.idx, lm = fp.lm; for (let k = 0; k < fp.m; k++) I[idx[k]] += sign * lm[k]; };
  const addSums = (s, fp, sign) => { s.fg += sign * fp.fg; s.grid += sign * fp.grid; s.win += sign * fp.win; };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  function envOk(RF, ctx, fc, st) {
    const c = facetCorners(RF, ctx.input, fc, surfaceOf(RF, ctx.input, fc, st));
    const env = ctx.input.envelope, S = ctx.input.source.pos, keep = env.keepOut || 0;
    for (const p of c.corners.concat(c.extra)) if (!inside(RF, env, p, 0.15) || V3.len(V3.sub(p, S)) < keep + 0.5) return false;
    return true;
  }

  // the state of facet fc with its footprint's top at elevation vTop
  function topAligned(RF, ctx, fc, h, s, vTop, scratch) {
    let st = { h, v: vTop - 1.5, s };
    for (let it = 0; it < 2; it++) {
      footprint(RF, ctx, fc, st, scratch);
      st = { h: clamp(st.h + (h - scratch.hMid), -35, 35), v: clamp(st.v + (vTop - scratch.vTop), -12, 6), s };
    }
    return st;
  }

  function initial(RF, ctx, facets, rng) {
    const scratch = Footprint(ctx.nSamp);
    const info = facets.map((fc) => { footprint(RF, ctx, fc, { h: 0, v: 0, s: 0 }, scratch); let lo = NV, hi = 0, l = NH, r = 0; for (let k = 0; k < scratch.m; k++) { const j = (scratch.idx[k] / NH) | 0, i = scratch.idx[k] % NH; lo = Math.min(lo, j); hi = Math.max(hi, j); l = Math.min(l, i); r = Math.max(r, i); } return { fc, tall: (hi - lo) * GDV, wide: (r - l) * GDH }; });
    const order = info.map((_, i) => i).sort((a, b) => info[a].tall - info[b].tall || a - b);
    const states = new Array(facets.length);
    order.forEach((i, rank) => {
      const t = rank / facets.length, fc = facets[i];
      let h, s, top;
      if (t < 0.30) { h = 1.6 + (rng.next() - 0.5) * 2; s = rng.next() * 2; top = -0.3; }
      else if (t < 0.55) { h = (rng.next() - 0.5) * 10; s = 3 + rng.next() * 5; top = -0.5; }
      else { h = (rng.next() - 0.5) * 24; s = 7 + rng.next() * 10; top = -0.8 - rng.next(); }
      let st = topAligned(RF, ctx, fc, h, s, top, scratch);
      for (let tries = 0; tries < 6 && !envOk(RF, ctx, fc, st); tries++) st = { h: st.h * 0.6, v: st.v * 0.8, s: st.s * 0.6 };
      states[i] = st;
    });
    return states;
  }

  function search(RF, ctx, facets, states, iters, rng, T0, progress) {
    const n = facets.length;
    let fps = facets.map((fc, i) => footprint(RF, ctx, fc, states[i], Footprint(ctx.nSamp)));
    const I = new Float64Array(NC), sums = { fg: 0, grid: 0, win: 0 };
    const rebuild = () => {
      I.set(ctx.direct.I); sums.fg = ctx.direct.fg; sums.grid = ctx.direct.grid; sums.win = ctx.direct.win;
      for (const fp of fps) { apply(I, fp, 1); addSums(sums, fp, 1); }
    };
    rebuild();
    let spare = Footprint(ctx.nSamp);
    const scratch = Footprint(ctx.nSamp);
    let J = evaluate(ctx, states, I, sums);
    const gauss = () => { let u = 0; while (u <= 1e-12) u = rng.next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng.next()); };
    const penEnd = ctx.penW;
    for (let it = 0; it < iters; it++) {
      const frac = it / iters;
      if (it % 500 === 0) {
        ctx.penW = penEnd * (0.45 + 0.55 * Math.min(1, frac / 0.6));
        if (it % 4000 === 0) rebuild();
        J = evaluate(ctx, states, I, sums);
        if (progress) progress(frac);
      }
      const i = Math.floor(rng.next() * n), fc = facets[i], old = states[i];
      const u = rng.next();
      let st;
      if (u < 0.55) {
        const k = 1 - 0.6 * frac;
        st = { h: old.h, v: old.v, s: old.s };
        const w = rng.next();
        if (w < 0.6 || rng.next() < 0.3) st.v += gauss() * 0.25 * k;
        if (w > 0.4) st.h += gauss() * (0.6 + 0.15 * old.s) * k;
        if (rng.next() < 0.35) st.s = clamp(old.s + gauss() * (0.6 + 0.2 * old.s) * k, 0, 30);
      } else if (u < 0.75) {
        const h = rng.next() < 0.5 ? 1.5 + gauss() * 2.5 : (rng.next() - 0.5) * 36;
        const s = rng.next() < 0.4 ? rng.next() * 3 : rng.next() * rng.next() * 24;
        const w = rng.next();
        const top = w < 0.65 ? -0.15 - 0.5 * rng.next() : w < 0.92 ? -0.6 - 2.5 * rng.next() : 4 * rng.next();
        st = topAligned(RF, ctx, fc, h, s, top, scratch);
      } else if (u < 0.85) {
        const j = Math.floor(rng.next() * n);
        st = topAligned(RF, ctx, fc, states[j].h + gauss() * 1.5, Math.max(0, states[j].s + gauss()), fps[j].vTop + gauss() * 0.1, scratch);
      } else {
        const m = rng.next() < 0.5;
        st = topAligned(RF, ctx, fc, old.h + (m ? gauss() * 1.5 : 0), clamp(old.s * Math.exp(gauss() * 0.5) + (m ? 0 : gauss()), 0, 30), fps[i].vTop + gauss() * 0.12, scratch);
      }
      st.h = clamp(st.h, -35, 35); st.v = clamp(st.v, -12, 6);
      footprint(RF, ctx, fc, st, spare);
      apply(I, fps[i], -1); addSums(sums, fps[i], -1);
      apply(I, spare, 1); addSums(sums, spare, 1);
      const J2 = evaluate(ctx, states, I, sums);
      const T = T0 * Math.pow(1 - frac, 2);
      if ((J2 > J - T * rng.next() * J) && envOk(RF, ctx, fc, st)) {
        states[i] = st; J = J2;
        const tmp = fps[i]; fps[i] = spare; spare = tmp;
      } else {
        apply(I, spare, -1); addSums(sums, spare, -1);
        apply(I, fps[i], 1); addSums(sums, fps[i], 1);
      }
    }
    ctx.penW = penEnd;
    rebuild();
    return { states, I, sums, detail: evaluate(ctx, states, I, sums, true) };
  }

  // ------------------------------------------------------------------ assembling the output
  function assemble(RF, ctx, facets, states) {
    const out = [];
    facets.forEach((fc, i) => {
      const surf = surfaceOf(RF, ctx.input, fc, states[i]);
      surf.clip = { kind: 'poly', pts3: facetCorners(RF, ctx.input, fc, surf).corners };
      out.push(surf);
    });
    return out.concat(ctx.shades.map((s) => { const c = Object.assign({}, s); delete c.halfR; return c; }));
  }
  // a half-disc absorber under the bulb: stops direct filament light going down into the foreground
  function shadeFor(RF, input, G) {
    if (!(G.shadeR > 0)) return [];
    const S = input.source.pos, env = input.envelope;
    for (let scale = 1; scale > 0.3; scale -= 0.1) {
      const r = G.shadeR * scale, x = S[0] + G.shadeX * scale, pts = [];
      for (let i = 0; i <= 8; i++) { const a = Math.PI + Math.PI * i / 8; pts.push([x, S[1] + r * Math.cos(a), S[2] + r * Math.sin(a)]); }
      const P = [x, S[1], S[2] - r * 0.5];
      const keep = env.keepOut || 0;
      if (pts.every((p) => inside(RF, env, p, 0.2)) && pts.every((p) => V3.len(V3.sub(p, S)) > keep + 0.3))
        return [{ type: 'plane', id: 'shade', P, n: [-1, 0, 0], halfR: r, clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'absorb' } }];
    }
    return [];
  }

  // where each cut-off scan's edge sits on the judge's readings, and what to do about a scan that is off
  function repairCut(ctx, probe, ns, notes) {
    const found = [];
    for (let i = 0; i < ns; i++) {
      const I = probe.slice(i * 23, i * 23 + 23).map((p) => p.cd);
      const top = Math.max(...I);
      let best = -1, g = 0, second = 0;
      for (let k = 0; k < 22; k++) {
        const a = I[k], b = I[k + 1];
        if (!(a > 0.02 * top) || !(b > 100)) continue;
        let sup = 0; for (let q = k + 6; q < 23; q++) sup = Math.max(sup, I[q]);
        if (sup > 0.25 * a) continue;
        const x = Math.log10(a / b);
        if (x > g) { second = g; g = x; best = k; } else second = Math.max(second, x);
      }
      const v = best < 0 ? -9 : -1.15 + 0.1 * best;
      found.push(+v.toFixed(2));
      if (v > ctx.cutV + 0.12) {                   // a faint upper step is being read as the edge: darken that band
        const k = v < ctx.cutV + 0.42 ? 0 : v < ctx.cutV + 0.72 ? 1 : 2;
        ctx.cutLim[i][k] *= 0.6; ctx.cutLit[i] *= 1.15;
      } else if (v < ctx.cutV - 0.14 || g < 0.2) { ctx.cutLit[i] *= 1.3; ctx.cutStep *= 1.1; }
    }
    notes.push('cut-off edges read at ' + found.join(' / '));
  }

  // ------------------------------------------------------------------ solve
  const DEF = { nS: 16, nR: 6, alpha0: 35, alphaCap: 140, alphaSplit: 80, cIn: 0.26, cOut: 0.30, fFloor: 19, margin: 2.5, shadeR: 12, shadeX: 12,
    nSamp: 3000, iters: 230000, nFine: 4500, fineIters: 25000, rounds: 5, T0: 0.004, penW: 1.0, cutV: -0.3, mLo: 1.14, mHi: 0.85, salt: 0, checkRays: 1200000 };

  async function solve(input, settings, tools) {
    const RF = globalThis.RF;
    const G = Object.assign({}, DEF);
    for (const k of Object.keys(DEF)) if (settings && settings[k] !== undefined && settings[k] !== null) G[k] = +settings[k];
    const notes = [];
    const rng = new RF.rng.Rng(RF.rng.streamSeed((input.seed | 0) ^ 0x51ab7, 77 + (G.salt | 0)));
    const fixed = input.fixed || [];
    const shades = shadeFor(RF, input, G);
    const B = blockers(fixed).concat(shades);
    const spec = input.spec;
    if (!spec) throw new Error('this solver needs a Spec-mode scene (input.spec)');
    const { facets, nS, nR } = layout(RF, input, G);
    const nSamp = Math.round(G.nSamp);
    const fil = filamentSamples(input.source, 8191, 100);
        const pk = [];
    for (let h = -4; h <= 6; h += 0.4) for (let v = -2.6; v <= 0; v += 0.3) pk.push(boxCells(h, v, 0.25, 0.2));
    const ctx = {
      input, B, shades, power: input.source.power, win: spec.window, nSamp,
      Rd: buildRoad(), Gl: buildGlare(), Sp: buildSpec(spec), peakBoxes: flatBoxes(pk), penW: G.penW,
    };
    // the dim sign-light minimums get a wide margin: they are cheap to over-supply and noisy to hit exactly
    ctx.adj = ctx.Sp.rows.map((r) => ({ lo: r.sup ? G.mLo - 0.04 : r.min !== undefined && r.min <= 200 ? 1.8 : G.mLo, hi: G.mHi }));
    {
      const axis = V3.norm(input.source.axis || [1, 0, 0]);
      let e1 = V3.cross([0, 0, 1], axis); if (V3.len(e1) < 1e-6) e1 = V3.cross([0, 1, 0], axis); e1 = V3.norm(e1);
      ctx.frame = { axis, e1, e2: V3.cross(axis, e1) };
      ctx.halfLen = (input.source.length || 4.5) / 2; ctx.radius = input.source.radius || 0.7;
    }
    facets.forEach((fc, i) => prepFacet(ctx, fc, fil, nSamp, 17 + i * nSamp));
    setCut(ctx, G.cutV);
    const nScan = ctx.Sp.cut ? ctx.Sp.cut.hs.length : 0;
    ctx.cutStep = 1.0; ctx.cutLit = new Array(nScan).fill(6000); ctx.cutLim = Array.from({ length: nScan }, () => [1, 1, 1]); ctx.cutV = G.cutV;
    ctx.direct = directLight(ctx, facets, 60000);
    notes.push(`layout ${nS} sectors x ${nR} rings, f ${Math.min(...facets.map((f) => f.f)).toFixed(0)}-${Math.max(...facets.map((f) => f.f)).toFixed(0)} mm`);

    let states = initial(RF, ctx, facets, rng);
    let res = search(RF, ctx, facets, states, Math.round(G.iters), rng, G.T0, (f) => tools.progress && tools.progress(0.7 * f));
    states = res.states;

    // The search can exploit sampling noise in the model.  Switch to a denser, different sample set and let it repair.
    const useSamples = (n, off) => {
      ctx.nSamp = n;
      facets.forEach((fc, i) => prepFacet(ctx, fc, fil, n, off + i * n));
    };
    useSamples(Math.round(G.nFine), 400009);
    res = search(RF, ctx, facets, states, Math.round(G.fineIters), rng, G.T0 * 0.2, (f) => tools.progress && tools.progress(0.7 + 0.15 * f));
    states = res.states;

    // Check with the judge's own reading; calibrate every row it disputes against the model (and point the cut-off repair
    // at the scan that is off), then search a little more.  Keep the version the judge likes best.
    const cut = ctx.Sp.cut, probe = [];
    if (cut) for (const h of cut.hs) for (let k = 0; k <= 22; k++) probe.push([h, -1.2 + 0.1 * k]);
    const judgeOf = (st) => tools.trace(assemble(RF, ctx, facets, st), { rays: Math.round(G.checkRays), spec: true, bounces: 3, probe });
    const cost = (tr) => {                       // the share of the score the judge's verdicts would take away
      let fails = 0, unsure = 0;
      for (const r of tr.spec.rows) {
        const sup = /bench/.test(r.name), isCut = r.kind === 'gradient' || r.kind === 'linearity';
        if (r.verdict === 'fail') fails += sup ? 0.5 : 1;
        else if (r.verdict === 'unsure') { if (isCut) fails += 0.35; else unsure += 0.02; }
      }
      return Math.max(0, 1 - 0.2 * fails) * (1 - unsure);
    };
    let best = null;
    const rounds = Math.round(G.rounds);
    for (let round = 0; round <= rounds; round++) {
      const tr = judgeOf(states);
      const det = res.detail, bad = tr.spec.rows.filter((r) => r.verdict !== 'pass');
      const value = det.base * cost(tr);
      notes.push(`check ${round}: value ${value.toFixed(3)}; judge non-pass: ${bad.map((r) => r.name + ' ' + (+r.value).toPrecision(3)).join(', ') || 'none'}`);
      if (tools.preview) tools.preview(assemble(RF, ctx, facets, states), { label: 'check ' + round });
      if (!best || value > best.value) best = { value, states: states.map((s) => Object.assign({}, s)), detail: det };
      if (round === rounds || !bad.length) break;
      for (const r of bad) {
        const i = ctx.Sp.rows.findIndex((x) => x.name === r.name);
        if (i < 0 || !(r.value > 0)) continue;
        if (r.isMin) ctx.adj[i].lo = clamp(1.18 * det.vals[i][0] / r.value, ctx.adj[i].lo, 3.5);
        else ctx.adj[i].hi = clamp(0.82 * det.vals[i][1] / r.value, 0.25, ctx.adj[i].hi);
      }
      if (cut && bad.some((r) => /Cut-off/.test(r.name))) repairCut(ctx, tr.spec.probe, cut.hs.length, notes);
      res = search(RF, ctx, facets, states, Math.round(G.fineIters * 0.4), rng, G.T0 * 0.1, (f) => tools.progress && tools.progress(0.85 + 0.04 * (round + f)));
      states = res.states;
    }
    const d = best.detail;
    notes.push(`model: reach ${d.reach.toFixed(3)} uni ${d.uni.toFixed(3)} below4 ${d.b4.toFixed(3)} (share ${(100 * d.share).toFixed(1)}%) peak ${Math.round(d.pk)} otf ${d.otf.toFixed(3)} dose ${d.dose.toFixed(2)}; reach m ${Object.entries(d.d).map(([k, v]) => k + ' ' + Math.round(v)).join(' ')}; cut ${JSON.stringify(d.cut)}`);
    const surfaces = legal(RF, input, assemble(RF, ctx, facets, best.states), notes);
    return { surfaces, needs: { bounces: 3 }, notes };
  }

  // last line of defence: drop any surface the host would call outside the envelope or inside the bulb clearance
  function legal(RF, input, surfaces, notes) {
    const scene = { envelope: input.envelope, modeA: { budget: input.limits.maxFacets }, target: { res: 1 }, source: input.source, emitters: (input.sources || []).slice(1) };
    const facts = RF.Solvers.verify(scene, { surfaces });
    const bad = new Set([].concat(facts.violations.envelope || [], facts.violations.keepOut || []));
    if (bad.size) notes.push('dropped out-of-envelope surfaces: ' + [...bad].join(' '));
    return surfaces.filter((s) => !bad.has(s.id));
  }

  const settingsList = Object.entries(DEF).map(([key, v]) => ({ key, label: key, type: 'number', default: v }));
  RF.Solvers.register({ id: 'faceted-lowbeam', name: 'Faceted low beam (search)', version: '1.0', modes: ['paint'], settings: settingsList, solve });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
