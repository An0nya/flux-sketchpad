/* Flux headlamp bench: sonnet56-hl-v15's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-sonnet56-hl-v15--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Segmented-reflector US low beam for a single-filament halogen bulb.  See NOTES.md.
 *
 * 1. layout     up to 100 mirror facets on a bowl around the bulb, each a paraboloid / toric patch as far out as the
 *               housing allows without shading the ones in front.
 * 2. library    for every facet, its far-field patch for a range of aims and spreads (own ray sampling, exact surface).
 * 3. optimiser  coordinate descent over (facet -> patch) against points that say where light must, should and must not
 *               be: regulation rows, the cut-off, glare, what each road needs for 5 lux, foreground.
 * 4. feedback   trace the lamp, see where the judge puts the cut-off and which rows fail, correct, refine.
 * 5. search     several designs, each graded by our own copy of the bench score on a real trace; moves from the best.
 * Deterministic: fixed budgets and seeds, nothing depends on the clock. */
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const DH = 0.25, DV = 0.1;   // kernel cell, degrees

  // ------------------------------------------------------------------ geometry of the bowl
  const dirU = (th, ph) => [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];   // th from +x (forward), ph 0 = +y (left), 90 = up

  function rhoMax(env, S, u) { const r = RF.Geo.envInterval(env, S, u); return r[1] > r[0] && r[1] > 0 ? r[1] : 0; }

  function layout(input, P) {
    const env = input.envelope, S = input.source.pos;
    const thMin = P.thMin * D2R, thMax = P.thMax * D2R;
    const N = Math.min(P.nFacets, input.limits.maxFacets);
    const nr = Math.max(1, Math.min(P.rings, Math.floor(N / 4)));
    const edges = []; for (let j = 0; j <= nr; j++) edges.push(thMin + (thMax - thMin) * j / nr);   // front → back
    const share = []; for (let j = 0; j < nr; j++) { const m = (edges[j] + edges[j + 1]) / 2; share.push(Math.pow(Math.sin(m), P.shareExp)); }
    const tot = share.reduce((a, b) => a + b, 0);
    const count = share.map((s) => Math.max(1, Math.min(N, Math.floor(N * s / tot))));
    for (let j = 0; j < nr; j++) count[j] = Math.max(Math.min(4, Math.floor(N / nr)), count[j]);
    let left = N - count.reduce((a, b) => a + b, 0);
    while (left > 0) { let b = 0; for (let j = 1; j < nr; j++) if (share[j] / count[j] > share[b] / count[b]) b = j; count[b]++; left--; }
    while (left < 0) { let b = -1; for (let j = 0; j < nr; j++) if (count[j] > 1 && (b < 0 || share[j] / count[j] < share[b] / count[b])) b = j; count[b]--; left++; }

    // largest paraboloid focal length that keeps the meridian direction (th, ph) inside the envelope
    const fAt = (th, ph) => rhoMax(env, S, dirU(th, ph)) * (1 - Math.cos(th)) / 2 * P.fill;
    // a bowl must not get wider-focused behind: F(ph, th) = min of fAt over everything in front of th (running min)
    const fRun = (ph, th) => { let m = Infinity; const n = 40; for (let i = 0; i <= n; i++) { const t = thMin + (th - thMin) * i / n; m = Math.min(m, fAt(t, ph)); } return m; };

    const facets = [];
    for (let j = 0; j < nr; j++) {
      const n = count[j], th0 = edges[j], th1 = edges[j + 1];
      for (let k = 0; k < n; k++) {
        const off = -Math.PI / 2;   // a seam at the bottom, so the layout is mirror-symmetric left/right
        const p0 = off + 2 * Math.PI * k / n, p1 = off + 2 * Math.PI * (k + 1) / n;
        let F = Infinity;
        for (let a = 0; a <= 4; a++) F = Math.min(F, fRun(p0 + (p1 - p0) * a / 4, th1));
        const thc = (th0 + th1) / 2, phc = (p0 + p1) / 2;
        if (P.minDistance > 0) F = Math.max(F, P.minDistance * (1 - Math.cos(thc)) / 2);
        if (!(F > 0.5)) continue;   // no room for a mirror this way
        facets.push({ id: 'f' + j + '_' + k, th0, th1, p0, p1, thc, phc, F });
      }
    }
    return facets;
  }

  // the facet's surface for a choice (aim in degrees, horizontal and vertical spread in degrees)
  function surfaceOf(input, fc, aimH, aimV, wH, wV, scale) {
    const S = input.source.pos, F = fc.F * (scale || 1);
    const uc = dirU(fc.thc, fc.phc), rho = 2 * F / (1 - Math.cos(fc.thc));
    const P = RF.V.add(S, RF.V.mul(uc, rho));
    const d = RF.FarField.dirOf(aimH, aimV, input.spec.conv);
    const s = { type: 'facet', id: fc.id, P, S0: S.slice(), Z: RF.V.add(P, RF.V.mul(d, 1e6)), flat: false, di: null,
      vg: [fc.wy > 1e-6 ? -wH * D2R / fc.wy : 0, fc.wz > 1e-6 ? -wV * D2R / fc.wz : 0], ax: [0, 1, 0],
      clip: { kind: 'poly', pts3: [] }, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity } };
    // corners: where the rays from the bulb through the patch corners meet the paraboloid of focal length F about +x
    const corner = (th, ph) => RF.V.add(S, RF.V.mul(dirU(th, ph), 2 * F / (1 - Math.cos(th))));
    const pm = (fc.p0 + fc.p1) / 2;
    s.clip.pts3 = [corner(fc.th1, fc.p0), corner(fc.th0, fc.p0), corner(fc.th0, pm), corner(fc.th0, fc.p1), corner(fc.th1, fc.p1)];
    return s;
  }

  // corners of a compiled surface, on the real (curved) surface, along rays from the bulb
  function localSurface(input, s) {
    const G = RF.Geo.compile([s]), D = G.D, S = input.source.pos;
    const P = [D[0], D[1], D[2]], ex = [D[3], D[4], D[5]], ey = [D[6], D[7], D[8]], ez = [D[9], D[10], D[11]];
    const loc = (v) => [v[0] * ex[0] + v[1] * ex[1] + v[2] * ex[2], v[0] * ey[0] + v[1] * ey[1] + v[2] * ey[2], v[0] * ez[0] + v[1] * ez[1] + v[2] * ez[2]];
    return { D, P, ex, ey, ez, loc, o: loc([S[0] - P[0], S[1] - P[1], S[2] - P[2]]) };
  }
  // distance along unit world direction u (from the bulb) to the facet's quadric, nearest to guess
  function hitT(L, u, guess) {
    const D = L.D, d = L.loc(u), o = L.o;
    const qxx = D[12], qyy = D[13], qzz = D[14], qxy = D[15], qxz = D[16], qyz = D[17], lx = D[18], ly = D[19], lz = D[20], K = D[21];
    const Qd0 = qxx * d[0] + qxy * d[1] + qxz * d[2], Qd1 = qxy * d[0] + qyy * d[1] + qyz * d[2], Qd2 = qxz * d[0] + qyz * d[1] + qzz * d[2];
    const Qo0 = qxx * o[0] + qxy * o[1] + qxz * o[2], Qo1 = qxy * o[0] + qyy * o[1] + qyz * o[2], Qo2 = qxz * o[0] + qyz * o[1] + qzz * o[2];
    const A = d[0] * Qd0 + d[1] * Qd1 + d[2] * Qd2;
    const B = 2 * (d[0] * Qo0 + d[1] * Qo1 + d[2] * Qo2) + lx * d[0] + ly * d[1] + lz * d[2];
    const C = o[0] * Qo0 + o[1] * Qo1 + o[2] * Qo2 + lx * o[0] + ly * o[1] + lz * o[2] + K;
    if (Math.abs(A) < 1e-14) return -C / B;
    const disc = B * B - 4 * A * C; if (disc < 0) return NaN;
    const sq = Math.sqrt(disc), q = -0.5 * (B + (B >= 0 ? sq : -sq));
    const t1 = q / A, t2 = C / q;
    return Math.abs(t1 - guess) < Math.abs(t2 - guess) ? t1 : t2;
  }

  // ------------------------------------------------------------------ ray samples (quasi-random, fixed)
  function halton(i, b) { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; }
  function makeSamples(input, n) {
    const src = input.source, L = src.length, r = src.radius;
    const side = 2 * Math.PI * r * L, cap = Math.PI * r * r, tot = side + 2 * cap;
    const out = new Float64Array(n * 8);   // a, b (patch), filament point (3), filament normal (3)
    for (let i = 0; i < n; i++) {
      const a = halton(i + 1, 2), b = halton(i + 1, 3), c = halton(i + 1, 5), e = halton(i + 1, 7), g = halton(i + 1, 11);
      let p, m;
      const pick = c * tot;
      if (pick < side) { const ph = 2 * Math.PI * e; m = [0, Math.cos(ph), Math.sin(ph)]; p = [(g - 0.5) * L, r * m[1], r * m[2]]; }
      else { const sg = pick < side + cap ? 1 : -1, rr = r * Math.sqrt(g), ph = 2 * Math.PI * e; m = [sg, 0, 0]; p = [sg * L / 2, rr * Math.cos(ph), rr * Math.sin(ph)]; }
      out.set([a, b, p[0], p[1], p[2], m[0], m[1], m[2]], i * 8);
    }
    return out;
  }

  // ------------------------------------------------------------------ the facet's far-field patch
  // rays of one facet choice: returns [h, v, lm] triples (flat array)
  // the patch sample directions of a facet: the same for every aim and spread
  const dirCache = new WeakMap();
  function dirsOf(fc, samples) {
    let by = dirCache.get(fc); if (!by) dirCache.set(fc, (by = new Map()));
    let U = by.get(samples);
    if (!U) {
      const n = samples.length / 8, c0 = Math.cos(fc.th0), c1 = Math.cos(fc.th1);
      U = new Float64Array(n * 3);
      for (let i = 0; i < n; i++) U.set(dirU(Math.acos(c0 + (c1 - c0) * samples[i * 8]), fc.p0 + (fc.p1 - fc.p0) * samples[i * 8 + 1]), i * 3);
      by.set(samples, U);
    }
    return U;
  }

  function facetRays(input, fc, surf, samples, capPlane) {
    const L = localSurface(input, surf), S = input.source.pos, D = L.D;
    const n = samples.length / 8;
    const c0 = Math.cos(fc.th0), c1 = Math.cos(fc.th1), omega = (c0 - c1) * (fc.p1 - fc.p0);
    const k = input.limits.reflectivity * input.source.power / Math.PI * omega / n;
    const rho = 2 * fc.F / (1 - Math.cos(fc.thc));
    const out = new Float64Array(n * 3); let m = 0;
    const dirs = dirsOf(fc, samples), u = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const q = i * 8;
      u[0] = dirs[3 * i]; u[1] = dirs[3 * i + 1]; u[2] = dirs[3 * i + 2];
      const t = hitT(L, u, rho); if (!(t > 0)) continue;
      const px = S[0] + t * u[0], py = S[1] + t * u[1], pz = S[2] + t * u[2];
      let dx = px - (S[0] + samples[q + 2]), dy = py - (S[1] + samples[q + 3]), dz = pz - (S[2] + samples[q + 4]);
      const len = Math.hypot(dx, dy, dz); dx /= len; dy /= len; dz /= len;
      const emit = samples[q + 5] * dx + samples[q + 6] * dy + samples[q + 7] * dz; if (!(emit > 0)) continue;
      const pl = L.loc([px - L.P[0], py - L.P[1], pz - L.P[2]]);
      const gx = 2 * (D[12] * pl[0] + D[15] * pl[1] + D[16] * pl[2]) + D[18];
      const gy = 2 * (D[15] * pl[0] + D[13] * pl[1] + D[17] * pl[2]) + D[19];
      const gz = 2 * (D[16] * pl[0] + D[17] * pl[1] + D[14] * pl[2]) + D[20];
      let nx = gx * L.ex[0] + gy * L.ey[0] + gz * L.ez[0], ny = gx * L.ex[1] + gy * L.ey[1] + gz * L.ez[1], nz = gx * L.ex[2] + gy * L.ey[2] + gz * L.ez[2];
      const gl = Math.hypot(nx, ny, nz); nx /= gl; ny /= gl; nz /= gl;
      const dn = 2 * (dx * nx + dy * ny + dz * nz);
      const rx = dx - dn * nx, ry = dy - dn * ny, rz = dz - dn * nz;
      if (capPlane && rx > 1e-6) {   // the bulb's black top
        const tc = (capPlane.x - px) / rx;
        if (tc > 0) { const yy = py + tc * ry - capPlane.y, zz = pz + tc * rz - capPlane.z; if (yy * yy + zz * zz < capPlane.r * capPlane.r) continue; }
      }
      out[m] = Math.atan2(-ry, rx) * R2D; out[m + 1] = Math.asin(Math.max(-1, Math.min(1, rz))) * R2D; out[m + 2] = k * emit; m += 3;
    }
    return out.subarray(0, m);
  }

  // bin rays to an intensity patch (cd), read through the judge's +-0.229 deg box.  Cell (i, j) is centred on
  // h = (i + ih0) DH + (h0 rounded to a cell), v likewise, so a patch can be moved by whole cells.
  function kernelOf(rays, h0, v0) {
    const oh = Math.round(h0 / DH), ov = Math.round(v0 / DV);
    let hl = Infinity, hh = -Infinity, vl = Infinity, vh = -Infinity, lm = 0, up = 0;
    for (let i = 0; i < rays.length; i += 3) if (rays[i + 1] > 8 && Math.abs(rays[i]) < 45) up += rays[i + 2];
    for (let i = 0; i < rays.length; i += 3) {
      const h = rays[i] / DH - oh, v = rays[i + 1] / DV - ov;
      if (h < -200 || h > 200 || v < -200 || v > 200) continue;
      if (h < hl) hl = h; if (h > hh) hh = h; if (v < vl) vl = v; if (v > vh) vh = v; lm += rays[i + 2];
    }
    if (!(lm > 0)) return null;
    const ih0 = Math.floor(hl) - 2, iv0 = Math.floor(vl) - 3;
    const nh = Math.floor(hh) - ih0 + 4, nv = Math.floor(vh) - iv0 + 5;
    const E = new Float32Array(nh * nv), vhist = new Float64Array(nv);
    for (let i = 0; i < rays.length; i += 3) {
      const h = rays[i] / DH - oh, v = rays[i + 1] / DV - ov;
      if (h < -200 || h > 200 || v < -200 || v > 200) continue;
      const x = h - ih0, y = v - iv0, a = Math.floor(x), b = Math.floor(y), fx = x - a, fy = y - b, e = rays[i + 2];
      E[b * nh + a] += e * (1 - fx) * (1 - fy); E[b * nh + a + 1] += e * fx * (1 - fy);
      E[(b + 1) * nh + a] += e * (1 - fx) * fy; E[(b + 1) * nh + a + 1] += e * fx * fy;
      vhist[b] += e * (1 - fy); vhist[b + 1] += e * fy;
    }
    // box of width 0.458 deg: in h weights .42 1 .42 cells, in v .3 1 1 1 .3
    const T = new Float32Array(nh * nv);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) {
      const c = E[j * nh + i];
      T[j * nh + i] = (c + 0.42 * ((i > 0 ? E[j * nh + i - 1] : 0) + (i < nh - 1 ? E[j * nh + i + 1] : 0))) / 1.84;
    }
    const norm = 1 / (DH * D2R * DV * D2R * 3.6);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) {
      E[j * nh + i] = (T[j * nh + i] + (j > 0 ? T[(j - 1) * nh + i] : 0) + (j < nv - 1 ? T[(j + 1) * nh + i] : 0)
        + 0.3 * ((j > 1 ? T[(j - 2) * nh + i] : 0) + (j < nv - 2 ? T[(j + 2) * nh + i] : 0))) * norm;
    }
    // the level below which 97 % of the light lies
    let acc = 0, top = nv - 1; const want = 0.97 * lm;
    for (let j = 0; j < nv; j++) { acc += vhist[j]; if (acc >= want) { top = j; break; } }
    return { E, nh, nv, ih0: ih0 + oh, iv0: iv0 + ov, h0, v0, lm, up, top: (top + iv0 + ov + 0.5) * DV };
  }

  // ------------------------------------------------------------------ what a good beam looks like, as points
  function buildPoints(input, P) {
    const pts = [];
    const add = (h, v, o) => {
      h = Math.round(h / DH) * DH; v = Math.round(v / DV) * DV;
      pts.push({ h, v, plusDirect: !!o.plusDirect, L: o.L || 0, wL: o.wL || 0, U: o.U || 0, wU: o.wU || 0, tag: o.tag || '' });
    };
    const m = P.margin;
    // --- regulation rows and the supplemental points
    for (const it of input.spec.items) {
      const tag = it.name;
      const boost = (P.boost && P.boost[tag]) || 1;
      if (it.kind === 'point') {
        if (it.min !== undefined) {
          // small sign-light minimums are easy: a bigger margin; big hot-spot ones: the set margin
          const small = it.min < 300;
          if (small) {
            // a sign light must cover its neighbourhood: one lucky ray cluster at the exact point is not a beam
            for (const [dh, dv] of [[0, 0], [-0.6, 0], [0.6, 0], [0, -0.3], [0, 0.3]]) add(it.h + dh, it.v + dv, { L: it.min * P.signMargin * boost, wL: P.w.reg * boost / 2.5, tag });
          } else add(it.h, it.v, { L: it.min * m.min * boost, wL: P.w.reg * boost, tag });
        }
        if (it.max !== undefined) add(it.h, it.v, { U: it.max * m.max / boost, wU: P.w.reg * boost, tag });
      } else if (it.kind === 'zone') {
        const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]);
        const h0 = Math.min(...hs), h1 = Math.max(...hs), v0 = Math.min(...vs), v1 = Math.max(...vs);
        if (v0 >= 9) continue;   // the sky rows are handled with the glare caps below
        const vm = (v0 + v1) / 2, n = Math.max(2, Math.ceil((h1 - h0) / 1.5));
        for (let i = 0; i <= n; i++) {
          const h = h0 + (h1 - h0) * i / n;
          if (it.min !== undefined) add(h, vm, { L: it.min * (it.min < 300 ? P.signMargin : 1.4) * boost, wL: P.w.reg * boost / 2, tag });
          if (it.max !== undefined) add(h, vm, { U: it.max * m.max / boost, wU: P.w.reg * boost / (h1 - h0 > 5 ? 3 : 1), tag });
        }
      }
    }
    // --- the cut-off on the left and centre: bright below, dark above
    for (const h of [-12, -10, -8, -6, -5, -4, -3.5, -3, -2.5, -2, -1.5, -1, -0.5]) {
      const near = h >= -5;
      add(h, -0.7, { L: (near ? P.cutL : P.cutL * 0.8), wL: P.w.cut, tag: 'cutlo' });
      add(h, -0.2, { U: h < -4.5 ? P.leftU : h > -1.2 ? P.centerU : P.cutU, wU: h < -4.5 ? P.w.cutU / 3 : h > -1.2 ? P.w.cutU / 2 : P.w.cutU, tag: 'cuthi' });
    }
    for (const h of [-3.5, -2.5, -1.5]) {
      add(h, -0.55, { L: P.midL * 1.8, wL: P.w.mid, tag: 'cutmid' });
      add(h, -0.4, { L: P.midL, wL: P.w.mid, U: P.midU, wU: P.w.mid, tag: 'cutmid' });
      add(h, -0.3, { U: P.midU * 0.55, wU: P.w.mid, tag: 'cutmid' });
    }
    // --- glare and stray light above the horizon
    const skyH = [-45, -38, -32, -26, -22, -18, -15, -12, -10, -8, -6.5, -5, -4, -3, -2, -1, 0, 0.5, 1, 1.5, 2, 3, 4, 5, 6.5, 8, 10, 12, 15, 18, 22, 26, 32, 38, 45];
    for (const h of skyH) for (const v of [-0.1, 0.3, 0.8, 1.3, 2.2, 3.2, 4.5, 6, 8]) {
      let U;
      if (h <= -0.5) U = v <= 0 ? (h < -4.5 ? P.leftU * 0.6 : h > -1.2 ? P.centerU * 0.4 : 700) : v < 0.5 ? 420 : v < 1.2 ? 450 : 500;
      else if (h < P.elbowH) U = v <= 0 ? 2500 : v < 0.5 ? 1200 : v < 1.2 ? 700 : 600;
      else U = v <= 0 ? P.elbowU : v < 0.5 ? P.elbowU * 0.4 : v < 1.2 ? 1100 : v < 2 ? 850 : 550;
      if (Math.abs(h) > 14 && U > 1000) U = 1000;
      if (v > 4) U = Math.min(U, 450);
      add(h, v, { U, wU: v <= 0 ? P.w.glare / 3 : P.w.glare, tag: 'sky' });
    }
    for (const h of [-30, -20, -10, 0, 10, 20, 30]) for (const v of [11, 16, 22, 26]) add(h, v, { U: 12, wU: P.w.glare / 4, tag: 'up', plusDirect: true });
    // --- reach: what each road needs, along both edges
    const REACH = [['straightR', 100, 0.14], ['straightL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
      ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]];
    const hm = 0.65, hz = 0.25;
    const need = (x, y, tx, ty, w, tag, fr) => {
      // two lamps at y = ±0.7: one point at their mean direction
      const dx = x, dy = y, dz = hz - hm, r = Math.hypot(dx, dy, dz);
      const cos = (dx * tx + dy * ty) / r; if (!(cos > 0.3)) return;
      const I = 5 * r * r / (2 * cos) * P.reachMargin;
      const h = Math.atan2(-dy, dx) * R2D, v = Math.asin(dz / r) * R2D;
      add(h, v, { L: I, wL: w, tag });
    };
    for (const [k, full, w] of REACH) {
      const fr = [0.4, 0.55, 0.72, 0.86, 1.0], fw = P.farW;
      if (k.startsWith('straight')) {
        const y = k === 'straightR' ? -1.65 : 4.95;
        for (const f of fr) need(full * f, y, 1, 0, w * P.w.reach * (f < 0.6 ? 1 : f < 0.9 ? 0.9 : 0.6 * fw) * (P.roadW[k] || 1), k, f);
      } else {
        const R = parseInt(k, 10), sg = k.slice(-1) === 'L' ? 1 : -1;
        for (const f of fr) {
          const s = full * f, a = s / R, t = [Math.cos(a), sg * Math.sin(a)];
          for (const sd of [-1, 1]) need(R * Math.sin(a) - sd * 1.65 * t[1], sg * R * (1 - Math.cos(a)) + sd * 1.65 * t[0], t[0], t[1], w * P.w.reach * (R <= 150 ? 1.25 : 1) * (f < 0.6 ? 0.8 : f < 0.9 ? 0.7 : 0.45 * fw) * (P.roadW[k] || 1), k, f);
        }
      }
    }
    // --- foreground: keep it dim and even
    for (const [v, U] of [[-2.6, P.fg * 3.2], [-3.3, P.fg * 2], [-4.5, P.fg * 1.1], [-6, P.fg * 0.65], [-8, P.fg * 0.45], [-11, P.fg * 0.3]]) {
      for (const h of [-35, -25, -17, -11, -6, -2, 2, 6, 11, 17, 25, 35]) add(h, v, { U: U * (Math.abs(h) > 20 ? 0.7 : 1), wU: P.w.fg, tag: 'fg' });
    }
    // --- the wide carpet and the bright centre: somewhere good for spare light
    for (const h of [-42, -34, -27, -21, -16, -11, -7, -3, 1, 5, 9, 14, 19, 25, 32, 40]) {
      for (const [v, k] of [[-0.9, 1], [-1.5, 0.8], [-2.4, 0.5], [-3.5, 0.25]]) {
        const fall = Math.abs(h) < 6 ? 1 : Math.max(0.12, 1 - (Math.abs(h) - 6) / 36);
        add(h, v, { L: P.carpet * fall * k, wL: P.w.carpet, tag: 'carpet' });
      }
    }
    add(1.5, -0.8, { L: P.hot, wL: P.w.hot, tag: 'hot' }); add(0.5, -0.8, { L: P.hot * 0.8, wL: P.w.hot, tag: 'hot' }); add(2.5, -0.9, { L: P.hot * 0.8, wL: P.w.hot, tag: 'hot' });
    add(1.2, -0.3, { L: P.hot * 0.6, wL: P.w.hot, tag: 'hot' });
    return pts.sort((a, b) => a.h - b.h);
  }

  // direct light from the filament (only where nothing is in the way: forward, outside the cap)
  function directCd(input, h, v, thMin, capPlane) {
    const d = RF.FarField.dirOf(h, v, input.spec.conv), src = input.source;
    const cos = d[0], sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    const th = Math.acos(cos); if (th > thMin || (v > 8 && Math.abs(h) < 32 && v < 27)) return 0;
    if (capPlane) { const x = capPlane.x - src.pos[0]; if (x * sin / Math.max(cos, 1e-6) < capPlane.r) return 0; }
    const L = src.power / (Math.PI * 2 * Math.PI * src.radius * (src.length + src.radius) * 1e-6);
    return L * (2 * src.radius * src.length * sin + Math.PI * src.radius * src.radius * Math.abs(cos)) * 1e-6;
  }

  // aim centres and aim shifts (in cells) tried for a horizontal spread of w degrees
  const centresFor = (w) => w < 2 ? [-18, -12, -8, -5, -2.5, 0, 1.5, 3, 5, 8, 12, 18] : w < 6 ? [-18, -12, -8, -4, 0, 3, 7, 12, 18] : w < 15 ? [-25, -16, -9, -4, 0, 4, 9, 16, 25] : w < 30 ? [-30, -18, -9, 0, 9, 18, 30] : w < 48 ? [-24, -12, 0, 12, 24] : [-12, 0, 12];
  const shiftFor = (w) => w < 2 ? [-4, 0, 4] : w < 6 ? [-6, 0, 6] : w < 15 ? [-8, 0, 8] : w < 30 ? [-12, 0, 12] : w < 48 ? [-20, 0, 20] : [-24, 0, 24];   // cells

  // ------------------------------------------------------------------ the library: each facet's patch for a range of aims and spreads
  function capOf(input) { const c = (input.fixed || []).find((s) => s.type === 'plane' && s.clip && s.clip.kind === 'disc'); return c ? { x: c.P[0], y: c.P[1], z: c.P[2], r: c.clip.r } : null; }
  function library(input, facets, P) {
    const capPlane = capOf(input), samples = makeSamples(input, P.samples);
    const cands = facets.map((fc) => {
      const base = surfaceOf(input, fc, 0, -2, 0, 0);
      const c = base.clip.pts3;
      fc.wy = Math.max(...c.map((p) => p[1])) - Math.min(...c.map((p) => p[1]));
      fc.wz = Math.max(...c.map((p) => p[2])) - Math.min(...c.map((p) => p[2]));
      const list = [];
      for (const wH of P.widths) for (const wV of P.vwidths) {
        if (wV > 0 && (wH === 0 || wH >= 48)) continue;
        for (const h0 of centresFor(wH)) {
          const surf = surfaceOf(input, fc, h0, -2, wH, wV);
          const k = kernelOf(facetRays(input, fc, surf, samples, capPlane), h0, -2);
          if (k) { k.wH = wH; k.wV = wV; list.push(k); }
        }
      }
      return list;
    });

    const ok = cands.map((l) => l.length > 0);
    let cells = 0, n = 0; for (const l of cands) for (const k of l) { cells += k.nh * k.nv; n++; }
    return { cells: cells / Math.max(1, n), facets: facets.filter((f, i) => ok[i]), cands: cands.filter((l, i) => ok[i]), fine: makeSamples(input, P.samples2), capPlane };
  }

  // ------------------------------------------------------------------ optimiser: one point set, one choice per facet
  function optimiser(input, lib, P, seed) {
    const { facets, cands, capPlane } = lib;
    const pts = buildPoints(input, P), M = pts.length;
    const H = new Int32Array(M), V = new Int32Array(M), L = new Float64Array(M), wL = new Float64Array(M), U = new Float64Array(M), wU = new Float64Array(M);
    const I = new Float64Array(M);
    const direct = new Float64Array(M);
    for (let m = 0; m < M; m++) {
      const p = pts[m];
      H[m] = Math.round(p.h / DH); V[m] = Math.round(p.v / DV); L[m] = p.L; wL[m] = p.wL; wU[m] = p.wU;
      const dc = directCd(input, p.h, p.v, P.thMin * D2R, capPlane);
      I[m] = dc; direct[m] = dc; U[m] = p.plusDirect ? p.U + dc : p.U;
    }
    // points are sorted by h: first[h - h0] = first point at or right of cell h
    const hLo = H[0], first = new Int32Array(H[M - 1] - hLo + 2);
    { let m = 0; for (let x = 0; x < first.length; x++) { while (m < M && H[m] < hLo + x) m++; first[x] = m; } }
    const from = (h) => (h <= hLo ? 0 : h - hLo >= first.length ? M : first[h - hLo]);

    const lossAt = (m, x) => {
      let s = 0;
      if (wL[m] > 0 && x < L[m]) { const d = 1 - x / L[m]; s += wL[m] * (d * d + 0.5 * d * d * d * d); }
      if (wU[m] > 0 && x > U[m]) { const d = x / U[m] - 1; s += wU[m] * (d < 1 ? d * d : 2 * d - 1) * 3; }
      return s;
    };
    const val = (k, m, sh, sv) => {
      const i = H[m] - sh - k.ih0, j = V[m] - sv - k.iv0;
      return i >= 0 && j >= 0 && i < k.nh && j < k.nv ? k.E[j * k.nh + i] : 0;
    };
    const F = facets.length, choice = new Array(F).fill(null);
        const contrib = facets.map(() => new Float64Array(M));
    const upOf = new Float64Array(F);
    const curLoss = new Float64Array(M);

    // flat copies of the active points per patch: index of each point inside the patch at zero shift
    const order = facets.map((f, i) => i).sort((a, b) => facets[b].F / (1 - Math.cos(facets[b].thc)) - facets[a].F / (1 - Math.cos(facets[a].thc)));

    function improve(fi, scale) {
      const c = contrib[fi];
      for (let m = 0; m < M; m++) { I[m] -= c[m]; curLoss[m] = lossAt(m, I[m]); }
      let best = null, bestD = Infinity;
      if (choice[fi]) { bestD = P.upW * upOf[fi]; for (let m = 0; m < M; m++) if (c[m] !== 0) bestD += lossAt(m, I[m] + c[m]) - curLoss[m]; }
      const list = cands[fi];
      for (let q = 0; q < list.length; q++) {
        const k = list[q];
        const offH = k.ih0, offV = k.iv0;
        for (const sh of shiftFor(k.wH)) {
          for (let ti = 0; ti < P.tops.length; ti++) {
            const T = P.tops[ti];
            const sv = Math.round((T - k.top) / DV);
            const E = k.E, nh = k.nh, nv = k.nv;
            let d = P.upW * k.up;
            for (let m = from(sh + offH), end = from(sh + offH + nh); m < end; m++) {
              const i = H[m] - sh - offH;
              const j = V[m] - sv - offV; if (j < 0 || j >= nv) continue;
              const e = E[j * nh + i]; if (e === 0) continue;
              d += lossAt(m, I[m] + e) - curLoss[m];
            }
            if (d < bestD) { bestD = d; best = { q, sh, sv }; }
          }
        }
      }
      if (!best) { for (let m = 0; m < M; m++) I[m] += c[m]; return; }
      const k = list[best.q];
      for (let m = 0; m < M; m++) { c[m] = val(k, m, best.sh, best.sv); I[m] += c[m]; }
      upOf[fi] = k.up;
      choice[fi] = { wH: k.wH, wV: k.wV, aimH: k.h0 + best.sh * DH, aimV: k.v0 + best.sv * DV };
    }

    const total = () => { let s = 0; for (let m = 0; m < M; m++) s += lossAt(m, I[m]); return s; };
    const rng = (() => { let a = ((input.seed | 0) * 2654435761 + 12345 + (seed | 0) * 7919) >>> 0; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; })();
    function sweeps(n) {
      for (let s = 0; s < n; s++) {
        const o = order.slice();
        if (s > 0) for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = o[i]; o[i] = o[j]; o[j] = t; }
        for (const fi of o) improve(fi);
      }
    }

    // ---- stage 2: every candidate traced on its real surface (no shifting of patches)
    const fine = lib.fine;
    const exact = (fi, c) => kernelOf(facetRays(input, facets[fi], surfaceOf(input, facets[fi], c.aimH, c.aimV, c.wH, c.wV), fine, capPlane), c.aimH, c.aimV);
    const column = (k, out) => { for (let m = 0; m < M; m++) out[m] = val(k, m, 0, 0); };
    function load() {
      I.fill(0);
      for (let m = 0; m < M; m++) I[m] = direct[m];
      for (let fi = 0; fi < F; fi++) {
        const k = exact(fi, choice[fi]);
        if (k) { column(k, contrib[fi]); upOf[fi] = k.up; } else { contrib[fi].fill(0); upOf[fi] = 0; }
        for (let m = 0; m < M; m++) I[m] += contrib[fi][m];
      }
    }
    function start(init) { for (let i = 0; i < F; i++) choice[i] = Object.assign({}, init[i]); load(); }
    function refine(rounds) {
      load();
      const trial = new Float64Array(M), keepC = new Float64Array(M);
      let step = { aimH: 3, aimV: 0.5, wH: 0.5, wV: 2 };
      for (let r = 0; r < rounds; r++) {
        for (const fi of order) {
          const c = contrib[fi];
          for (let m = 0; m < M; m++) I[m] -= c[m];
          let ch = choice[fi];
          let cur = P.upW * upOf[fi]; for (let m = 0; m < M; m++) cur += lossAt(m, I[m] + c[m]);
          for (const [key, sign] of [['aimV', 1], ['aimV', -1], ['aimH', 1], ['aimH', -1], ['wH', 1], ['wH', -1], ['wV', 1], ['wV', -1]]) {
            for (let rep = 0; rep < 3; rep++) {
              const t = Object.assign({}, ch);
              if (key === 'wH') t.wH = sign > 0 ? (t.wH < 1 ? 3 : t.wH * (1 + step.wH)) : (t.wH < 2 ? 0 : t.wH / (1 + step.wH));
              else if (key === 'wV') t.wV = Math.max(-P.maxWV, Math.min(P.maxWV, t.wV + sign * step.wV));
              else t[key] += sign * step[key];
              if (t.wH === ch.wH && t.wV === ch.wV && t.aimH === ch.aimH && t.aimV === ch.aimV) break;
              if (t.wH > 75) break;
              const k = exact(fi, t); if (!k) break;
              column(k, trial);
              let d = P.upW * k.up; for (let m = 0; m < M; m++) d += lossAt(m, I[m] + trial[m]);
              if (d < cur - 1e-6) { cur = d; ch = t; c.set(trial); upOf[fi] = k.up; } else break;
            }
          }
          choice[fi] = ch;
          for (let m = 0; m < M; m++) I[m] += c[m];
        }
        step = { aimH: step.aimH * 0.7, aimV: Math.max(0.08, step.aimV * 0.7), wH: step.wH * 0.8, wV: Math.max(0.4, step.wV * 0.75) };
      }
    }
    const V0 = V.slice();
    // the judge aims by the cut-off it finds: it reads the built beam at v + dv, so every target moves up by dv
    // tighten the points of a row the real trace failed
    function boost(tag, isMin) {
      for (let m = 0; m < M; m++) if (pts[m].tag === tag) {
        if (isMin && L[m] > 0) { L[m] *= 1.3; wL[m] *= 2; }
        if (!isMin && wU[m] > 0) { U[m] *= 0.8; wU[m] *= 2; }
      }
    }
    // move the cut-off targets of one inclination scan down (or up) by d degrees: d accumulates
    const tilts = new Float64Array(3);
    function tilt(err) {
      for (let q = 0; q < 3; q++) tilts[q] = Math.max(-0.3, Math.min(0.3, tilts[q] - 0.8 * err[q]));
    }
    const scanOf = (p) => (!/^cut/.test(p.tag) || p.h < -4.4 || p.h > -0.9 ? -1 : p.h > -2 ? 0 : p.h > -3 ? 1 : 2);
    function setAimTilt(dv) { for (let m = 0; m < M; m++) { const q = scanOf(pts[m]); V[m] = V0[m] + Math.round((dv + (q >= 0 ? tilts[q] : 0)) / DV); } }
    return { sweeps, refine, start, tilt, tilts, setAim: setAimTilt, boost, choice, total, pts, I, M, L, U, wL, wU, capPlane };
  }

  function buildSurfaces(input, facets, choice) {
    return facets.map((fc, i) => { const c = choice[i]; return surfaceOf(input, fc, c.aimH, c.aimV, c.wH, c.wV); });
  }

  // shrink any facet that sticks out of the envelope or into the bulb clearance
  function fitInside(input, facets, surfaces) {
    const env = input.envelope, S = input.source.pos, keep = env.keepOut || 0;
    const out = [];
    for (let i = 0; i < surfaces.length; i++) {
      let s = surfaces[i], ok = false;
      for (let t = 0; t < 12 && !ok; t++) {
        const G = RF.Geo.compile([s]);
        ok = true;
        for (const poly of RF.Geo.outline(G, 0)) for (const p of poly) {
          if (!RF.Geo.envInside(env, p, -1e-4)) ok = false;
          if (RF.V.dist(p, S) < keep + 0.3) ok = false;
        }
        if (!ok) {
          // scale the facet towards the bulb (a similar paraboloid: same beam, a little bigger image)
          const k = 0.96, sc = (p) => [S[0] + (p[0] - S[0]) * k, S[1] + (p[1] - S[1]) * k, S[2] + (p[2] - S[2]) * k];
          const P = sc(s.P), d = RF.V.sub(s.Z, s.P);
          s = Object.assign({}, s, { P, Z: RF.V.add(P, d), vg: [s.vg[0] / k, s.vg[1] / k], clip: { kind: 'poly', pts3: s.clip.pts3.map(sc) } });
        }
      }
      if (ok) out.push(s);
    }
    return out;
  }

  // ==================== road tests: a copy of the bench's tools/road-tests.js (glare situations and reach), for the solver's own grading
  const RT = (function () {
  const GD = { DEF: { gap: 500, kmh: 50, ev: 1, glare: 'rain', recover: 8, dt: 1 / 30 }, EYE: [-2, 0.37, 1.2], LANE: 3.6, penalty: (x) => Math.min(1, 0.04 * Math.max(0, x - 1)) };
  const { gap: G0, kmh, ev, glare: GLARE, recover, dt } = GD.DEF, EYE = GD.EYE, LANE = GD.LANE, D2R = Math.PI / 180;
  const LAMPS = [-0.62, 0.62], LAMP_Z = 0.68, RV = 500, LOOK = 40, WB = 2.7, OVER = 0.9;
  const CURVES = [0, 500, -500, 250, -250, 150, -150, 50, -50], DIPS = [0, 5, 10], MEET = [-30, 0, 30];
  const CURVE_W = { 0: 1, 500: 1, 250: 0.9, 150: 0.75, 50: 0.4 }, DIP_W = { 0: 1, 5: 0.7, 10: 0.4 }, WAIT_W = 1 / 6, WAIT_S = 60;
  const REF = { 'crest 1': 18.89, 'crest 2': 12.625, 'speed bump': 5.195, 'wait flat': 3.8, 'wait 2% crown': 14.965 };
  const BONUS = { max: 0.05, over: ['crest 1', 'crest 2', 'speed bump', 'wait 2% crown'] };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

  // ---- curved and dipping roads: both cars drive the same road (90 deg turn, straights either side; dips rounded over 500 m) ----
  function makeRoad(R, dip) {
    const S = 700, st = 0.25, n = 2 * S / st + 1, P = new Float64Array(n * 3), H = new Float64Array(n), g = new Float64Array(n), half = Math.abs(R) * Math.PI / 4, gm = dip * D2R / 2;
    for (let i = 0; i < n; i++) {
      const u = -S + i * st; H[i] = R ? Math.max(-half, Math.min(half, u)) / R : 0; g[i] = Math.max(-gm, Math.min(gm, u / RV));
      if (i) { const h = (H[i] + H[i - 1]) / 2, p = (g[i] + g[i - 1]) / 2; P[3 * i] = P[3 * i - 3] + st * Math.cos(p) * Math.cos(h); P[3 * i + 1] = P[3 * i - 2] + st * Math.cos(p) * Math.sin(h); P[3 * i + 2] = P[3 * i - 1] + st * Math.sin(p); }
    }
    return (u) => {
      const f = Math.max(0, Math.min(n - 1.001, (u + S) / st)), i = Math.floor(f), k = f - i, m = (A, w, o) => A[w * i + o] * (1 - k) + A[w * (i + 1) + o] * k, h = m(H, 1, 0), p = m(g, 1, 0);
      return { p: [m(P, 3, 0), m(P, 3, 1), m(P, 3, 2)], T: [Math.cos(p) * Math.cos(h), Math.cos(p) * Math.sin(h), Math.sin(p)], L: [-Math.sin(h), Math.cos(h), 0], U: [-Math.sin(p) * Math.cos(h), -Math.sin(p) * Math.sin(h), Math.cos(p)] };
    };
  }
  const at = (q, f, l, u) => [0, 1, 2].map((k) => q.p[k] + f * q.T[k] + l * q.L[k] + u * q.U[k]);
  function approach(RF, I, conv, road, R, meet) {
    const D = RF.Drive, V = Math.min(kmh / 3.6, R ? Math.sqrt(0.3 * 9.81 * Math.abs(R)) : Infinity), base = D.L_REF / 2 ** ev, vs = D.veilStrength(D.capGlare(GLARE));
    let st = null, dose = 0;
    for (let t = 0; t <= G0 / (2 * V) + recover; t += dt) {
      const gap = G0 - 2 * V * t, me = road(meet - gap / 2), it = road(meet + gap / 2), eye = at(me, ...EYE), src = [];
      const look = sub(at(road(meet - gap / 2 + LOOK), 0, EYE[1], EYE[2]), eye), ln = Math.hypot(...look), gaze = look.map((x) => x / ln);
      if (gap > 0) for (const b of LAMPS) {
        const lamp = at(it, 0, LANE + b, LAMP_Z), v = sub(eye, lamp), fwd = -dot(v, it.T); if (!(fwd > 0)) continue;
        const hv = RF.FarField.hvOf([fwd, -dot(v, it.L), dot(v, it.U)], conv), cd = I(hv[0], hv[1]); if (!(cd > 0)) continue;
        const r = Math.hypot(...v), dir = v.map((x) => -x / r), c = dot(dir, me.T); if (c <= 0) continue;
        let hid = false; for (let k = 1; k < 12 && !hid; k++) { const w = k / 12; if (road(meet - gap / 2 + gap * w).p[2] > eye[2] * (1 - w) + lamp[2] * w) hid = true; }
        if (!hid) src.push([dir[0], dir[1], dir[2], cd * c / (r * r)]);
      }
      st = D.adaptStep(st, 1 / (base + vs * D.veilAt(gaze, src)), st ? dt : NaN); dose += Math.log2(1 / st.k / base) * dt;
    }
    return dose;
  }

  // ---- crests, the speed bump and waiting at a crossing: straight road with height z(x); a car's pitch comes from its two axles ----
  const crest = (A) => { const g = A / 2 * D2R, x1 = RV * g; return (x) => { const a = Math.abs(x); return a < x1 ? -a * a / (2 * RV) : -x1 * x1 / (2 * RV) - g * (a - x1); }; };
  const crown = (half, slope) => (x) => -Math.min(Math.abs(x), half) * slope, bump = (x) => (Math.abs(x) < 1.85 ? 0.08 * Math.cos(Math.PI * x / 3.7) ** 2 : 0);
  function car(z, x, dir) { const f = x - dir * OVER, r = f - dir * WB, zf = z(f), p = Math.atan2(zf - z(r), WB); return { x, z: zf + OVER * Math.sin(p), p, dir }; }
  function seen(RF, I, conv, z, me, it) {
    const c = Math.cos(me.p), s = Math.sin(me.p), ex = me.x + me.dir * (EYE[0] * c - EYE[2] * s), ez = me.z + EYE[0] * s + EYE[2] * c, src = [];
    for (const b of LAMPS) {
      const lx = it.x - it.dir * LAMP_Z * Math.sin(it.p), lz = it.z + LAMP_Z * Math.cos(it.p), dx = (ex - lx) * it.dir, dz = ez - lz, lat = LANE + b - EYE[1];
      const fwd = dx * Math.cos(it.p) + dz * Math.sin(it.p), up = -dx * Math.sin(it.p) + dz * Math.cos(it.p); if (!(fwd > 0)) continue;
      let hid = false; for (let k = 1; k < 40 && !hid; k++) { const w = k / 40; if (z(lx + (ex - lx) * w) > lz + (ez - lz) * w) hid = true; } if (hid) continue;
      const hv = RF.FarField.hvOf([fwd, lat, up], conv), cd = I(hv[0], hv[1]); if (!(cd > 0)) continue;
      const r = Math.hypot(dx, lat, dz), fx = (lx - ex) * me.dir, d = [(fx * c + (lz - ez) * s) / r, lat / r, (-fx * s + (lz - ez) * c) / r]; if (d[0] > 0) src.push([d[0], d[1], d[2], cd * d[0] / (r * r)]);
    }
    return src;
  }
  function sim(RF, I, conv, z, pose, T) {
    const D = RF.Drive, base = D.L_REF / 2 ** ev, vs = D.veilStrength(D.capGlare(GLARE)); let st = null, dose = 0;
    for (let t = 0; t <= T + recover; t += dt) { const q = t <= T ? pose(t) : null; st = D.adaptStep(st, 1 / (base + vs * D.veilAt([1, 0, 0], q ? seen(RF, I, conv, z, q[0], q[1]) : [])), st ? dt : NaN); dose += Math.log2(1 / st.k / base) * dt; }
    return dose;
  }
  function drive(RF, I, conv, z) { const V = 40 / 3.6, G = 200; let b = 0; for (let m = -30; m <= 30; m += 5) b = Math.max(b, sim(RF, I, conv, z, (t) => { const g = G / 2 - V * t; return [car(z, m - g, 1), car(z, m + g, -1)]; }, G / 2 / V)); return b; }

  const nameOf = (R, s) => (R ? Math.abs(R) + (R > 0 ? 'L' : 'R') : 'straight') + (s ? ' dip ' + s : ''); let ROADS = null;
  function doses(RF, I, conv) {
    ROADS = ROADS || CURVES.flatMap((R) => DIPS.map((s) => ({ R, name: nameOf(R, s), road: makeRoad(R, s) })));
    const raw = {}; for (const { R, name, road } of ROADS) raw[name] = Math.max(...MEET.map((m) => approach(RF, I, conv, road, R, m)));
    raw['crest 1'] = drive(RF, I, conv, crest(1)); raw['crest 2'] = drive(RF, I, conv, crest(2)); raw['speed bump'] = drive(RF, I, conv, bump);
    for (const [k, z] of [['wait flat', () => 0], ['wait 2% crown', crown(20, 0.02)]]) raw[k] = sim(RF, I, conv, z, () => [car(z, -11, 1), car(z, 11, -1)], WAIT_S);
    return raw;
  }
  const weightOf = (k) => { if (k.startsWith('wait')) return WAIT_W; if (k in REF) return 1; const m = /^(straight|\d+)[LR]?(?: dip (\d+))?$/.exec(k); return CURVE_W[m[1] === 'straight' ? 0 : m[1]] * DIP_W[m[2] || 0]; };
  function score(raw) {   // raw doses -> the scored numbers
    const cells = Object.keys(raw).map((k) => ({ k, x: weightOf(k) * Math.max(0, raw[k] - Math.max(1, REF[k] || 0)) })).sort((a, b) => b.x - a.x), dose = 1 + (cells[0].x + cells[1].x + cells[2].x) / 3;
    const bonus = BONUS.max * BONUS.over.reduce((a, k) => a + Math.max(0, 1 - raw[k] / REF[k]), 0) / BONUS.over.length;
    return { dose, penalty: GD.penalty(dose), bonus, worst: cells.slice(0, 3).filter((c) => c.x > 0).map((c) => ({ road: c.k, dose: raw[c.k], counted: c.x })), raw };
  }
  const glare = (RF, I, conv) => score(doses(RF, I, conv));

  // ---- reach: the IIHS-style 5 lux distance on the straight and on curves of 75 to 1000 m, left and right ----
  // full: the distance that earns 1.5 (IIHS zero-demerit distance on the straight and at 150 / 250 m; the rest are filled in between). w: weight of each road.
  const REACH = [['straightR', 100, 0.14], ['straightL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
    ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]];
  const TIGHT = 150, GAIN = 0.15, GAIN_TIGHT = 0.30, FAR = 250, STEP = 0.5, LUX = 5, KNOTS = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
  function reachF(d, full, tight) { const x = d / full; if (!(d > 0)) return 0.6; if (x >= 1) return 1.5 + (tight ? GAIN_TIGHT : GAIN) * Math.log2(x); for (let i = 1; i < KNOTS.length; i++) if (x <= KNOTS[i][0]) { const [a, ya] = KNOTS[i - 1], [b, yb] = KNOTS[i]; return ya + (yb - ya) * (x - a) / (b - a); } }
  function curve(mdl, R, dir) {   // both lane edges, the shorter one counts (flux road.js curve(), scanned to 250 m)
    const sg = dir === 'L' ? 1 : -1, side = (sd) => {
      const ok = (s) => { const a = s / R, t = [Math.cos(a), sg * Math.sin(a)]; return mdl.lux([R * Math.sin(a) - sd * 1.65 * t[1], sg * R * (1 - Math.cos(a)) + sd * 1.65 * t[0], 0.25], [t[0], t[1], 0]) >= LUX; };
      if (!ok(10)) return 0; let s = 10; while (s + STEP <= FAR && s + STEP < R * Math.PI / 2 && ok(s + STEP)) s += STEP; return s;
    }; return Math.min(side(-1), side(1));
  }
  function reach(mdl, iihs) {
    const q = iihs || mdl.iihs(), d = {}, parts = {}; let mult = 0;
    for (const [k, full, w] of REACH) { d[k] = k === 'straightR' ? q.right : k === 'straightL' ? q.left : curve(mdl, parseInt(k, 10), k.slice(-1)); parts[k] = reachF(d[k], full, !k.startsWith('straight') && parseInt(k, 10) <= TIGHT); mult += w * parts[k]; }
    return { mult, d, parts };
  }
    return { glare, reach, FULL: REACH };
  })();

  // the eye model of js/drive.js (not part of the solver environment)
  const DRIVE = {
    L_REF: 10, veilStrength: () => 1, capGlare: (v) => v,
    veilAt(dir, src) { let L = 0; for (const q of src) { const th = Math.max(1, Math.acos(Math.max(-1, Math.min(1, dir[0] * q[0] + dir[1] * q[1] + dir[2] * q[2]))) / D2R); L += 10 * q[3] / (th * th); } return L; },
    adaptStep(state, target, dt) {
      if (!state || !(state.k > 0) || !(target > 0) || !(dt >= 0) || dt > 0.5) return { k: target };
      const tau = target < state.k ? 0.4 : 3, a = 1 - Math.exp(-dt / tau), l0 = Math.log2(state.k);
      return { k: Math.pow(2, l0 + (Math.log2(target) - l0) * a) };
    },
  };

  // ==================== the bench score, estimated the way tools/score-hl.js computes it
  function estimate(input, scene, surfaces, rays) {
    const s2 = Object.assign({}, scene, { sim: Object.assign({}, scene.sim, { bounces: Math.max(3, scene.sim.bounces | 0) }) });
    const P = RF.Engine.prepare(s2, surfaces.concat(input.fixed || []));
    const wide = RF.Spec.wideOpts(s2); wide.win = [wide.win[0], wide.win[1], wide.win[2], Math.max(wide.win[3], 27)];
    P.ffStreams = [RF.Spec.gridOpts(s2), wide];
    P.guideLearn = true;
    const n0 = Math.min(rays, 312500);
    let c = RF.Engine.newCtx(P, n0, 0); RF.Engine.traceRange(c, 0, n0); c.next = c.done = n0;
    while (c.N < rays) { const n1 = c.N, g = RF.Engine.buildGuide(c); c = RF.Engine.extend(c, Math.min(rays, 2 * n1), g); RF.Engine.traceRange(c, n1, c.N); c.next = c.N; c.done = true; }
    const G = RF.FarField.build(c, P.ffStreams[0]), W = RF.FarField.build(c, P.ffStreams[1]);
    const md = scene.modeD, ev = RF.Spec.evaluate(G, md), road = RF.Road.resolve(md.road, md.preset), rd = RF.Road.analyse({ G, W, ev }, md, road, { quality: true });
    const shift = ev.shift ? ev.shift[1] : 0;
    // regulation and supplemental rows, their noise scaled to the 20 M rays of grading
    const noise = Math.sqrt(rays / 20e6);
    let incl = 0, fails = 0, supFails = 0, unsPen = 0, close = 0, expCut = 0;
    const rows = [];
    for (const r of ev.rows) {
      const sup = /\(bench\)/.test(r.name);
      if (r.kind === 'gradient' || r.kind === 'linearity') {
        // at the grade's 20 M rays the edge is far steadier than the bootstrap says at our ray counts: go mostly by the value
        const boot = r.verdict === 'pass' ? 0 : Number.isFinite(r.failFrac) ? r.failFrac : 0.5, clamp = (x) => Math.max(0, Math.min(1, x));
        if (r.kind === 'linearity') incl = Math.min(0.6, r.value);
        const f = r.kind === 'linearity' ? Math.max(0.3 * boot, clamp((r.value - 0.14) / 0.08)) : Math.max(0.5 * boot, clamp((0.15 - r.value) / 0.04));
        expCut += f; rows.push({ name: r.name, kind: r.kind, isMin: r.isMin, bad: f > 0.3 }); continue;
      }
      let value = r.value, sd = (r.sd || 0) * noise;
      const m = r.isMin ? value - r.bound : r.bound - value;
      let bad = false;
      if (m < -2 * sd) { if (sup) supFails++; else fails++; bad = true; }
      else if (m < 2 * sd) { unsPen += (sup ? 0.5 : 1) * 0.05 * Math.min(1, 4 * sd / Math.abs(r.bound) / 0.2); bad = true; }
      // closeness to the limit: another bulb or a noisier trace could tip it
      const rel = m / Math.abs(r.bound);
      if (rel < 0.15 && !sup) close += Math.min(1, (0.15 - rel) / 0.15);
      rows.push({ name: r.name, kind: r.kind, isMin: r.isMin, bad, rel });
    }
    // the sky boundary row, brightest 2 x 2 deg patch over 10-25U
    let up = 0;
    { const n = Math.round(2 / W.step);
      for (let v = 10; v + 2 <= 25; v++) for (let h = -30; h + 2 <= 30; h += 1) {
        let e = 0; const i0 = Math.round((h - W.h0) / W.step), j0 = Math.round((v + shift - W.v0) / W.step);
        for (let j = j0; j < j0 + n; j++) for (let i = i0; i < i0 + n; i++) e += W.E[j * W.nh + i] || 0;
        const cd = e / (2 * D2R * (Math.sin((v + 2) * D2R) - Math.sin(v * D2R))); if (cd > up) up = cd;
      } }
    if (up > 125 && !rows.some((r) => /boundary/.test(r.name) && r.bad)) fails++;
    if (up > 110) close += Math.min(1, (up - 110) / 15);
    const reach = RT.reach(rd.mdl, rd.iihs);
    const E = [];
    for (let x = 10; x <= 100; x += 5) { let a = 0; for (let i = 0; i < 19; i++) a += rd.mdl.lux([x, -1.8 + 3.6 * i / 18, 0], 'up'); E.push(a / 19); }
    const mx = Math.max(...E), mn = Math.max(Math.min(...E), 0.001), lr = mx < 0.01 ? 5 : Math.log10(mx / mn), uni = Math.max(-0.10, Math.min(0.25, 0.25 * (2.5 - lr) / 2.5));
    const share = rd.quality && !rd.quality.empty ? rd.quality.foreground.lmShare : NaN;
    const b4 = !Number.isFinite(share) ? 0 : share <= 0.05 ? 0.10 : share <= 0.15 ? 0.10 * (0.15 - share) / 0.10 : -0.25 * (share - 0.15) / 0.85;
    const M = RF.FarField.map(G, md.kernel || 0.15); let peak = 0; for (const v of M.cd) if (v > peak) peak = v;
    const pk = Math.max(0, Math.min(0.05, 0.05 * (peak - 30000) / 30000));
    let lm = 0; for (let j = 0; j < W.nv; j++) { const v = W.v0 + (j + 0.5) * W.step - shift; if (v < G.v0 - shift || v > 2) continue; for (let i = 0; i < W.nh; i++) if (Math.abs(W.h0 + (i + 0.5) * W.step) <= 45) lm += W.E[j * W.nh + i]; }
    const otf = 0.7 + (2 / 3) * (lm / scene.source.power);
    const I = rd.mkI(0.2, 0.2, 1), gl = RT.glare({ Drive: DRIVE, FarField: RF.FarField }, I, G.conv || md.conv || 'A');
    let sky = 0; for (let h = -45; h <= 45; h += 0.4) for (let v = 2; v <= 10; v += 0.4) sky = Math.max(sky, I(h, v));
    const skyPen = Math.min(0.25, 0.05 * Math.max(0, Math.log2(Math.max(sky, 1) / 625)));
    const quality = reach.mult * (1 + uni + b4 + pk) * otf * (1 - gl.penalty) * (1 - skyPen) * (1 + gl.bonus);
    const comp = Math.max(0, 1 - 0.2 * (fails + expCut)), supp = Math.max(0, 1 - 0.1 * supFails), uns = Math.max(0, 1 - unsPen);
    return { score: Math.max(0, quality * comp * supp * uns), quality, incl, comp, close, rows, shift, reach: reach.mult, d: reach.d, up, fails, expCut };
  }

  // a small absorbing tab above the bulb cap: direct filament light toward 10-25 deg up (limit 125 cd) is all the bulb's own
  function shield(input) {
    const cap = (input.fixed || []).find((q) => q.type === 'plane' && q.clip && q.clip.kind === 'disc');
    if (!cap) return null;
    const S = input.source.pos, x = cap.P[0] + 0.15, d = x - S[0], y = d * 0.8, z0 = S[2] + d * 0.25, z1 = S[2] + d * 0.72;
    const pts3 = [[x, S[1] - y, z0], [x, S[1] + y, z0], [x, S[1] + y, z1], [x, S[1] - y, z1]];
    if (!pts3.every((q) => RF.Geo.envInside(input.envelope, q, -1e-4) && RF.V.dist(q, S) > (input.envelope.keepOut || 0) + 0.2)) return null;
    return { type: 'plane', id: 'shield', P: [x, S[1], (z0 + z1) / 2], n: [-1, 0, 0], clip: { kind: 'poly', pts3 }, optics: { interaction: 'absorb' } };
  }
  function lamp(input, facets, choice, P) {
    const out = fitInside(input, facets, buildSurfaces(input, facets, choice));
    const sh = P.shield ? shield(input) : null; if (sh) out.push(sh);
    return out;
  }

  const BASE = {
    nSweeps: 7, rounds: 5, feedback: 2, fbRays: 300000, fbRounds: 2, samples2: 2000, warmSweeps: 1, warmRounds: 3,
    starts: 4, moves: 5, finalists: 2, gradeRays: 1000000, finalRays: 2000000, minDistance: 0, maxWV: 6,
    nFacets: 100, rings: 6, thMin: 55, thMax: 165, fill: 0.93, shareExp: 1.0, samples: 1500,
    widths: [0, 4, 10, 20, 36, 60], vwidths: [0],
    tops: [-4.5, -3, -2, -1.3, -0.85, -0.55, -0.4, -0.3, -0.15, 0.15, 1.9, 4.5],
    margin: { min: 1.3, max: 0.75 },
    reachMargin: 1.1, farW: 1, roadW: {},
    w: { reg: 30, cut: 8, cutU: 14, mid: 6, glare: 10, reach: 600, fg: 2, carpet: 0.6, hot: 2 },
    upW: 10, shield: true, signMargin: 2.5, midL: 4000, midU: 7000, leftU: 8000, centerU: 1800, cutL: 11000, cutU: 1800, elbowU: 25000, elbowH: 0.5, fg: 3500, carpet: 9000, hot: 40000,
  };
  const deep = (o) => JSON.parse(JSON.stringify(o));

  // where the cut-off edge sits on each of the three inclination scans (1.5, 2.5, 3.5 deg left), relative to the middle one
  const SCANS = [-1.5, -2.5, -3.5], NV = 25, V_LO = -1.6, V_STEP = 0.08;
  const EDGE_PROBE = []; for (const h of SCANS) for (let i = 0; i < NV; i++) EDGE_PROBE.push([h, V_LO + i * V_STEP]);
  function edgeErrors(probe) {
    const edge = SCANS.map((h, q) => {
      const y = []; let top = 0;
      for (let i = 0; i < NV; i++) top = Math.max(top, probe[q * NV + i].cd || 0);
      for (let i = 0; i < NV; i++) y.push(Math.log10(Math.max(probe[q * NV + i].cd || 0, 0.02 * top, 1)));
      let best = 0, at = -0.4;
      for (let i = 1; i + 2 < NV; i++) {
        const drop = (y[i - 1] + y[i]) / 2 - (y[i + 1] + y[i + 2]) / 2;
        if (drop > best && probe[q * NV + i - 1].cd > 0.08 * top) { best = drop; at = V_LO + (i + 0.5) * V_STEP; }
      }
      return at;
    });
    return edge.map((e) => Math.max(-0.4, Math.min(0.4, e - edge[1])));
  }

  // one design: (from the library or from a previous design) then fit to the real trace
  function design(input, lib, P, tools, seed, init) {
    const opt = optimiser(input, lib, P, seed);
    if (init) { opt.tilts.set(init.tilts); opt.setAim(init.dv); opt.start(init.choice); opt.sweeps(P.warmSweeps); opt.refine(P.warmRounds); }
    else { opt.sweeps(P.nSweeps); opt.refine(P.rounds); }
    let dv = init ? init.dv : 0;
    for (let it = 0; it < (init ? 1 : P.feedback) && tools && tools.trace; it++) {
      const t = tools.trace(lamp(input, lib.facets, opt.choice, P), { rays: P.fbRays, spec: true, bounces: 3, probe: EDGE_PROBE });
      if (!t.spec) break;
      if (t.spec.probe) opt.tilt(edgeErrors(t.spec.probe));
      dv = t.spec.shift ? t.spec.shift[1] : 0;
      opt.setAim(dv);
      for (const r of t.spec.rows) if (r.verdict === 'fail' && r.kind !== 'gradient' && r.kind !== 'linearity') opt.boost(r.name, r.isMin);
      opt.refine(P.fbRounds);
    }
    return { choice: opt.choice.map((c) => Object.assign({}, c)), tilts: Array.from(opt.tilts), dv };
  }

  // the same lamp with another legal bulb: filament a little off, smaller coil, brighter
  function otherBulb(scene) {
    const s = deep(Object.assign({}, scene, { modeA: undefined }));
    const f = s.source;
    f.pos = [f.pos[0] + 0.15, f.pos[1] + 0.12, f.pos[2] - 0.1]; f.length *= 0.94; f.radius *= 0.94; f.power *= 1.08;
    return s;
  }

  const merge = (a, b) => { const o = deep(a); for (const k of Object.keys(b)) o[k] = k === 'w' ? Object.assign(o.w, b.w) : deep(b[k]); return o; };

  // what a candidate is worth to us: its score, less a little for rows close to their limits and a tilted cut-off
  const worth = (e) => e.score - 0.02 * e.close - 0.4 * Math.max(0, e.incl - 0.1);

  const HEAVY_CELLS = 16000;

  // independent starts (layout knobs thMin / rings get their own library), then moves from the best so far
  const STARTS = [
    { hot: 55000 }, { rings: 5 }, { centerU: 16000 }, { thMin: 64, hot: 55000 },
  ];
  const MOVES = [
    { weak: 2.5 }, { seed: 11, hot: 55000 }, { w: { reach: 900 }, leftU: 6000 }, { centerU: 12000, hot: 50000 },
    { weak: 3, seed: 23 }, { w: { glare: 25 }, leftU: 5000, elbowU: 18000 }, { seed: 37, leftU: 11000 },
  ];

  function search(input, base, tools, log) {
    const libs = new Map();
    const libOf = (P) => {
      const key = P.thMin + '/' + P.rings;
      if (!libs.has(key)) libs.set(key, library(input, layout(input, P), P));
      return libs.get(key);
    };
    const canGrade = !!(tools && tools.scene && tools.scene.modeD && tools.trace);
    const found = [];
    const tryOne = (P, seed, init, name) => {
      const lib = libOf(P);
      if (lib.cells > HEAVY_CELLS) heavy = true;
      const state = design(input, lib, P, tools, seed, init), surfaces = lamp(input, lib.facets, state.choice, P);
      const e = canGrade ? estimate(input, tools.scene, surfaces, P.gradeRays) : null;
      const c = { P, lib, state, surfaces, e, value: e ? worth(e) : 0, name };
      found.push(c);
      if (log) log.push(name + ' ' + (e ? e.score.toFixed(3) : '-') + (P.debug ? ' cells ' + Math.round(lib.cells) : ''));
      if (e && tools.preview) tools.preview(surfaces, { label: name, note: 'estimated score ' + e.score.toFixed(3), needs: { bounces: 3 } });
      return c;
    };
    let best = null, heavy = false;   // very wide patches (a tiny housing) cost much more per try: search less
    const nStarts = canGrade ? Math.min(base.starts, STARTS.length) : 1;
    for (let i = 0; i < nStarts && !(heavy && i >= 2); i++) {
      const c = tryOne(merge(base, STARTS[i]), i, null, 'start ' + i);
      if (!best || c.value > best.value) best = c;
      if (tools.progress) tools.progress(0.6 * (i + 1) / nStarts);
    }
    const nMoves = canGrade ? Math.min(heavy ? 2 : base.moves, MOVES.length) : 0;
    for (let i = 0; i < nMoves; i++) {
      const mv = Object.assign({}, MOVES[i]), seed = mv.seed || 0, weak = mv.weak; delete mv.seed; delete mv.weak;
      const P = merge(best.P, mv);
      if (weak && best.e) {   // lean on the roads that reach the least of their full distance
        const short = RT.FULL.map(([k, full]) => [k, best.e.d[k] / full]).filter((q) => q[1] < 0.92).sort((a, b) => b[1] - a[1]).slice(0, 7);
        for (const [k] of short) P.roadW[k] = (P.roadW[k] || 1) * weak;
      }
      const c = tryOne(P, seed, best.state, 'move ' + i);
      if (c.value > best.value) best = c;
      if (tools.progress) tools.progress(0.6 + 0.35 * (i + 1) / nMoves);
    }
    // the last word goes partly to the other bulb
    if (canGrade && base.finalists > 1) {
      const top = found.slice().sort((a, b) => b.value - a.value).slice(0, base.finalists);
      const other = otherBulb(tools.scene);
      for (const c of top) {
        const a = estimate(input, tools.scene, c.surfaces, base.finalRays), b = estimate(input, other, c.surfaces, base.gradeRays);
        c.e = a; c.robust = 0.65 * worth(a) + 0.35 * worth(b);
        if (log) log.push(c.name + ' final ' + a.score.toFixed(3) + ' other bulb ' + b.score.toFixed(3));
      }
      best = top.sort((a, b) => b.robust - a.robust)[0];
    }
    return best;
  }

  RF.Solvers.register({
    id: 'segmented-lowbeam', name: 'Segmented reflector US low beam', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'effort', label: 'Search effort', type: 'select', options: ['full', 'quick'], default: 'full' },
    ],
    solve(input, settings, tools) {
      if (!input.spec) return { surfaces: [], notes: ['needs Spec mode (input.spec)'] };
      const P = deep(BASE);
      if (settings && settings.effort === 'quick') Object.assign(P, { starts: 1, moves: 0, finalists: 0 });
      P.minDistance = (settings && settings.minDistance) || 0;
      if (settings && settings.tune) Object.assign(P, deep(settings.tune));   // development only (dev/eval.js): not a declared setting
      const log = [];
      const best = search(input, P, tools, log);
      if (P.debug) console.error(log.join(' | '));
      return { surfaces: best.surfaces, needs: { bounces: 3 }, notes: ['chose ' + best.name + (best.e ? ', own estimate ' + best.e.score.toFixed(3) : ''), log.join(' | ')] };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
