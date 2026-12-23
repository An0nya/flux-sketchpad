/* Flux headlamp bench: opus55-hl-v13's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus55-hl-v13--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US low beam (FMVSS 108 LB2V) for an axial single-filament halogen bulb in a given housing.
 *
 * Architecture: a faceted reflector (≤ maxFacets paraboloid segments).  The emission sphere seen from the bulb is cut
 * into cells (rings × azimuth sectors + a rear cap); each cell becomes one facet placed as far out as the housing
 * allows (small filament images = sharp cut-off, high intensity), a paraboloid focused on a point of the filament
 * axis (front end, centre or rear end: picked per facet so its image hangs BELOW its aim point) and aimed at a chosen
 * direction.  Aims come from a greedy fill of a target low-beam pattern using a fast in-solver ray model of each
 * facet's image (sampled from the real source model), with the cut-off line as a hard constraint on image tops.
 * The result is checked with tools.trace (the judge) and the target is re-balanced from the judged rows.
 */
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = (a) => Math.hypot(a[0], a[1], a[2]), norm = (a) => mul(a, 1 / (len(a) || 1));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // ---------------------------------------------------------------- frame and directions
  // beam axis +x, right = −y, up = +z (conv A: d = (cos v cos h, −cos v sin h, sin v))
  const X = [1, 0, 0], RT = [0, -1, 0], UP = [0, 0, 1];
  const uOf = (th, ph) => { const s = Math.sin(th); return [Math.cos(th), -s * Math.cos(ph), s * Math.sin(ph)]; };
  const thphOf = (w) => { const l = len(w); return [Math.acos(clamp(w[0] / l, -1, 1)), Math.atan2(w[2] / l, -w[1] / l)]; };
  const dirHV = (h, v) => { const H = h * D2R, Vr = v * D2R; return [Math.cos(Vr) * Math.cos(H), -Math.cos(Vr) * Math.sin(H), Math.sin(Vr)]; };
  const hvOfDir = (d) => [Math.atan2(-d[1], d[0]) * R2D, Math.asin(clamp(d[2], -1, 1)) * R2D];

  // ---------------------------------------------------------------- paraboloid facet maths
  // paraboloid with focus F, axis a (unit, the reflected beam direction), parameter f2 = 2f: |X−F| − a·(X−F) = f2
  function parabHit(F, a, f2, Q, d) {
    const w0 = Q[0] - F[0], w1 = Q[1] - F[1], w2 = Q[2] - F[2];
    const A = a[0] * d[0] + a[1] * d[1] + a[2] * d[2], B = a[0] * w0 + a[1] * w1 + a[2] * w2, k = f2 + B;
    const qa = 1 - A * A, qb = 2 * (w0 * d[0] + w1 * d[1] + w2 * d[2] - k * A), qc = w0 * w0 + w1 * w1 + w2 * w2 - k * k;
    let t1, t2;
    if (Math.abs(qa) < 1e-12) { if (Math.abs(qb) < 1e-15) return -1; t1 = t2 = -qc / qb; }
    else { const D = qb * qb - 4 * qa * qc; if (D < 0) return -1; const s = Math.sqrt(D); t1 = (-qb - s) / (2 * qa); t2 = (-qb + s) / (2 * qa); if (t1 > t2) { const q = t1; t1 = t2; t2 = q; } }
    if (t1 > 1e-6 && k + t1 * A >= 0) return t1;
    if (t2 > 1e-6 && k + t2 * A >= 0) return t2;
    return -1;
  }

  // ---------------------------------------------------------------- the envelope
  function envR(env, S, u) { const iv = RF.Geo.envInterval(env, S, u); return iv[1] > 0 && iv[1] >= iv[0] ? iv[1] : 0; }

  // ---------------------------------------------------------------- tessellation
  // reflector region per azimuth: θ from the rim (where the housing is widest: the reflector must open forward so no
  // facet sits in front of another's light) to 180° (straight back).
  // reflector region per azimuth: a paraboloid bowl (focus at the bulb, focal length f, opening along +x) so that every
  // facet in front sits further out than the light passing it (no facet blocks another's beam).  The rim is the most
  // forward direction where the bowl is still inside the housing (with a margin), scanning from straight back.
  const rPar = (f, th) => 2 * f / Math.max(1e-9, 1 - Math.cos(th));
  function rimTable(env, S, N, f, m) {
    const tab = [];
    for (let i = 0; i <= N; i++) {
      const ph = -Math.PI + 2 * Math.PI * i / N;
      let thRim = Math.PI;
      for (let td = 179.5; td >= 20; td -= 0.5) { const th = td * D2R; if (rPar(f, th) > envR(env, S, uOf(th, ph)) - m) break; thRim = th; }
      tab.push(thRim);
    }
    return (ph) => { let x = (ph + Math.PI) / (2 * Math.PI) * N; x = ((x % N) + N) % N; const i = Math.floor(x), fr = x - i; return tab[i] * (1 - fr) + tab[Math.min(N, i + 1)] * fr; };
  }
  // focal length: the bowl that catches the most light, weighted toward large radii (small, intense images)
  function chooseF(env, S, m) {
    const back = envR(env, S, [-1, 0, 0]) - m; let best = null;
    for (let f = Math.max(6, back * 0.35); f <= back + 1e-9; f += Math.max(0.5, back / 40)) {
      let sc = 0;
      for (let i = 0; i < 24; i++) {
        const ph = -Math.PI + 2 * Math.PI * (i + 0.5) / 24;
        for (let td = 179; td >= 20; td -= 2) { const th = td * D2R, r = rPar(f, th); if (r > envR(env, S, uOf(th, ph)) - m) break; const s = Math.sin(th); sc += s * s * Math.min(1, Math.sqrt(r / 60)); }
      }
      if (!best || sc > best.sc) best = { sc, f };
    }
    return best.f;
  }

  // cells: nPh azimuth sectors × rings (s from the rim, 0, to the rear cap edge, 1) + nCap rear-cap slices.  o.split
  // lists [ring (−1 = cap), sector, pieces]: those cells are cut into small pieces along the azimuth (free facets).
  function makeCells(o) {
    const { rim, nPh, ringEdges, thCap, nCap, phOff } = o, nR = ringEdges.length - 1, sw = 2 * Math.PI / nPh, cw = 2 * Math.PI / nCap;
    const th = (ph, s) => rim(ph) + s * (thCap - rim(ph));
    const ringCell = (p0, p1, s0, s1, extra) => {
      const pc = (p0 + p1) / 2, sc = (s0 + s1) / 2, corners = [[th(p0, s0), p0], [th(pc, s0), pc], [th(p1, s0), p1], [th(p1, s1), p1], [th(pc, s1), pc], [th(p0, s1), p0]];
      return Object.assign({ kind: 'ring', corners: corners.map(([t, p]) => uOf(t, p)), uc: uOf(th(pc, sc), pc), tc: th(pc, sc), pc, p0, p1, s0, s1 }, extra);
    };
    const capCell = (p0, p1, extra) => {
      const pc = (p0 + p1) / 2, corners = [uOf(Math.PI - 1e-9, pc)], n = Math.max(1, Math.ceil((p1 - p0) / (cw / 3)));
      for (let q = 0; q <= n; q++) { const p = p0 + (p1 - p0) * q / n; corners.push(uOf(thCap, p)); }
      const tcc = 0.25 * thCap + 0.75 * Math.PI;
      return Object.assign({ kind: 'cap', i: -1, corners, uc: uOf(tcc, pc), tc: tcc, pc, p0, p1 }, extra);
    };
    const base = [];
    for (let j = 0; j < nPh; j++) for (let i = 0; i < nR; i++) base.push(ringCell(phOff + (j - 0.5) * sw, phOff + (j + 0.5) * sw, ringEdges[i], ringEdges[i + 1], { j, i }));
    for (let j = 0; j < nCap; j++) base.push(capCell(phOff + (j - 0.5) * cw, phOff + (j + 0.5) * cw, { j }));
    const cells = [], leaf = [];
    const splits = new Map(); for (const [ri, sj, n] of o.split || []) splits.set(ri < 0 ? nPh * nR + ((sj % nCap) + nCap) % nCap : (((sj % nPh) + nPh) % nPh) * nR + ri, n);
    base.forEach((c, bi) => {
      const sp = splits.get(bi), fr = Array.isArray(sp) ? sp : sp > 1 ? new Array(sp).fill(1 / sp) : null;
      if (!fr) { leaf.push(cells.length); cells.push(c); return; }
      const kids = [], cum = [0]; for (const f of fr) cum.push(cum[cum.length - 1] + f); const tot = cum[cum.length - 1];
      for (let q = 0; q < fr.length; q++) {
        const p0 = c.p0 + (c.p1 - c.p0) * cum[q] / tot, p1 = c.p0 + (c.p1 - c.p0) * cum[q + 1] / tot, free = fr[q] / tot < 0.4;
        kids.push(cells.length); cells.push(c.kind === 'cap' ? capCell(p0, p1, { j: c.j, free }) : ringCell(p0, p1, c.s0, c.s1, { j: c.j, i: c.i, free }));
      }
      leaf.push({ kids, cum: cum.map((x) => x / tot), p0: c.p0, p1: c.p1 });
    });
    o.leaf = leaf;
    return cells;
  }
  // cell lookup from a direction (θ, φ): the same rules makeCells used
  function makeLookup(o) {
    const { rim, nPh, ringEdges, thCap, nCap, phOff, leaf } = o, sw = 2 * Math.PI / nPh, cw = 2 * Math.PI / nCap, nR = ringEdges.length - 1;
    const wrap = (x, n) => ((x % n) + n) % n;
    const res = (bi, ph) => {
      const L = leaf[bi]; if (typeof L === 'number') return L;
      let p = ph; while (p < L.p0) p += 2 * Math.PI; while (p >= L.p0 + 2 * Math.PI) p -= 2 * Math.PI;
      const x = (p - L.p0) / (L.p1 - L.p0); let q = 0; while (q < L.kids.length - 1 && x > L.cum[q + 1]) q++; return L.kids[q];
    };
    return (th, ph) => {
      if (th >= thCap) return res(nPh * nR + wrap(Math.round((ph - phOff) / cw), nCap), ph);
      const r0 = rim(ph); if (th < r0) return -1;
      const s = (th - r0) / (thCap - r0); let i = 0; while (i < nR - 1 && s > ringEdges[i + 1]) i++;
      return res(wrap(Math.round((ph - phOff) / sw), nPh) * nR + i, ph);
    };
  }

  // ---------------------------------------------------------------- facets
  // a facet = cell + focus offset along the filament axis (fx, mm) + aim (h, v) + radius scale
  function facetGeom(F, ctx) {
    const S = ctx.S, A = ctx.Aax, F0 = add(S, mul(A, F.fx)), a = dirHV(F.h, F.v);
    const P = add(S, mul(F.cell.uc, F.rc)), w = sub(P, F0), f2 = len(w) - dot(a, w);
    const pts = [];
    for (const u of F.cell.corners) { const t = parabHit(F0, a, f2, S, u); if (!(t > 0)) return null; pts.push(add(S, mul(u, t))); }
    return { F0, a, f2, P, pts };
  }
  function facetFits(g, ctx) {
    // every corner, every edge midpoint and a few interior points on the real surface must be inside the housing (with a
    // margin) and outside the bulb clearance
    const { env, S, keep, margin } = ctx, chk = (X) => { const r = len(sub(X, S)); if (r < keep + 0.3) return false; return RF.Geo.envInside(env, add(S, mul(sub(X, S), (r + margin) / r)), 0); };
    for (const p of g.pts) if (!chk(p)) return false;
    const n = g.pts.length;
    for (let i = 0; i < n; i++) for (const t of [0.25, 0.5, 0.75]) {
      const m = add(mul(g.pts[i], 1 - t), mul(g.pts[(i + 1) % n], t)), u = norm(sub(m, S)), tt = parabHit(g.F0, g.a, g.f2, S, u);
      if (!(tt > 0) || !chk(add(S, mul(u, tt)))) return false;
    }
    const c = mul(g.pts.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / n);
    for (const p of g.pts) for (const t of [0, 0.5]) { const m = add(mul(c, 1 - t), mul(p, t)), u = norm(sub(m, S)), tt = parabHit(g.F0, g.a, g.f2, S, u); if (!(tt > 0) || !chk(add(S, mul(u, tt)))) return false; }
    return true;
  }
  // largest radius (from the bulb, along the cell centre) at which the facet fits
  function fitRadius(F, ctx) {
    let rc = Math.min(rPar(ctx.f, F.cell.tc), envR(ctx.env, ctx.S, F.cell.uc) - ctx.margin);
    for (let it = 0; it < 60; it++) {
      F.rc = rc; const g = facetGeom(F, ctx);
      if (g && facetFits(g, ctx)) return rc;
      rc *= 0.97; if (rc < ctx.keep + 1) break;
    }
    F.rc = 0; return 0;
  }
  function facetSurface(F, ctx, id) {
    const g = facetGeom(F, ctx);
    return { type: 'facet', id, P: g.P, S0: g.F0, Z: add(g.P, mul(g.a, 1e6)), di: 1e308, flat: false, clip: { kind: 'poly', pts3: g.pts }, optics: { interaction: 'reflect', reflectivity: ctx.refl } };
  }

  // ---------------------------------------------------------------- the fast ray model
  function sampleRays(ctx, N, seed) {
    const Smp = RF.Source.makeSampler(ctx.src), rng = new RF.rng.Rng(seed >>> 0 || 1), Q = new Float64Array(3 * N), Dd = new Float64Array(3 * N), o = [0, 0, 0], d = [0, 0, 0];
    for (let i = 0; i < N; i++) {
      RF.Source.sampleRay(Smp, rng.next(), rng.next(), rng.next(), rng.next(), rng.next(), o, d);
      Q[3 * i] = o[0]; Q[3 * i + 1] = o[1]; Q[3 * i + 2] = o[2]; Dd[3 * i] = d[0]; Dd[3 * i + 1] = d[1]; Dd[3 * i + 2] = d[2];
    }
    return { N, Q, D: Dd, eRay: ctx.power / N };
  }
  // occluders (the bulb's black cap): flat discs from input.fixed
  function occluders(fixed) {
    const out = [];
    for (const s of fixed || []) if (s && s.type === 'plane' && s.clip && s.clip.kind === 'disc') out.push({ P: s.P, n: norm(s.n), r: s.clip.r });
    return out;
  }
  function blocked(occ, Xp, d) {
    for (const c of occ) {
      const den = dot(d, c.n); if (Math.abs(den) < 1e-12) continue;
      const t = dot(sub(c.P, Xp), c.n) / den; if (t <= 1e-6) continue;
      const Y = add(Xp, mul(d, t)); if (len(sub(Y, c.P)) < c.r) return true;
    }
    return false;
  }
  // assign every model ray to the facet it lands on (the cell of its hit point, two passes)
  function assignRays(R, facets, ctx, lookup, cellToFacet) {
    const lists = facets.map(() => []), g = facets.map((F) => (F.rc > 0 ? facetGeom(F, ctx) : null)), S = ctx.S;
    const q = [0, 0, 0], d = [0, 0, 0];
    for (let i = 0; i < R.N; i++) {
      q[0] = R.Q[3 * i]; q[1] = R.Q[3 * i + 1]; q[2] = R.Q[3 * i + 2]; d[0] = R.D[3 * i]; d[1] = R.D[3 * i + 1]; d[2] = R.D[3 * i + 2];
      if (ctx.occ.length && blocked(ctx.occ, q, d)) continue;
      let [th, ph] = thphOf(d), c = lookup(th, ph), k = c >= 0 ? cellToFacet[c] : -1;
      for (let pass = 0; pass < 3 && k >= 0; pass++) {
        if (!g[k]) { k = -1; break; }
        const t = parabHit(g[k].F0, g[k].a, g[k].f2, q, d); if (!(t > 0)) { k = -1; break; }
        const Xp = [q[0] + d[0] * t - S[0], q[1] + d[1] * t - S[1], q[2] + d[2] * t - S[2]];
        [th, ph] = thphOf(Xp); const c2 = lookup(th, ph), k2 = c2 >= 0 ? cellToFacet[c2] : -1;
        if (k2 === k) break;
        k = k2;
      }
      if (k >= 0) lists[k].push(i);
    }
    return lists;
  }
  // a facet's image: the model rays it catches, reflected → (h, v) and energy
  function facetImage(F, ctx, R, list) {
    const g = facetGeom(F, ctx), out = { h: new Float32Array(list.length), v: new Float32Array(list.length), n: 0, e: R.eRay * ctx.refl };
    if (!g) return out;
    const q = [0, 0, 0], d = [0, 0, 0];
    for (const i of list) {
      q[0] = R.Q[3 * i]; q[1] = R.Q[3 * i + 1]; q[2] = R.Q[3 * i + 2]; d[0] = R.D[3 * i]; d[1] = R.D[3 * i + 1]; d[2] = R.D[3 * i + 2];
      const t = parabHit(g.F0, g.a, g.f2, q, d); if (!(t > 0)) continue;
      const Xp = [q[0] + d[0] * t, q[1] + d[1] * t, q[2] + d[2] * t];
      const u = norm(sub(g.F0, Xp)), nn = norm(add(g.a, u)), dn = dot(d, nn), r = [d[0] - 2 * dn * nn[0], d[1] - 2 * dn * nn[1], d[2] - 2 * dn * nn[2]];
      if (r[0] <= 0) continue;
      if (ctx.occ.length && blocked(ctx.occ, Xp, r)) continue;
      const hv = hvOfDir(r); out.h[out.n] = hv[0]; out.v[out.n] = hv[1]; out.n++;
    }
    return out;
  }

  // ---------------------------------------------------------------- blocking: which beam directions leave the lamp
  // A ray from a facet point is blocked if, before it leaves the housing or passes the reflector's rim, it reaches the
  // reflector bowl (radius rPar(f, θ) from the bulb, within the reflector's angular region).
  const BM = { h0: -26, h1: 26, v0: -12, v1: 8, st: 1 };
  function rayBlocked(ctx, X0, r) {
    const S = ctx.S, rim = ctx.rim, f = ctx.f, tol = ctx.blockTol;
    let wasIn = false;
    for (let t = 1; t < 400; t += 1) {
      const Y = [X0[0] + r[0] * t, X0[1] + r[1] * t, X0[2] + r[2] * t];
      if (!RF.Geo.envInside(ctx.env, Y, 0)) return false;
      const w = sub(Y, S), [th, ph] = thphOf(w);
      if (th < rim(ph)) continue;                                   // in front of the reflector's rim: open
      const dr = len(w) - rPar(f, th);
      if (dr < -tol) wasIn = true;
      else if (wasIn) return true;                                  // came back to the bowl: a facet in front
      else if (t >= 6 && dr > tol) return true;                     // went straight out through the reflector
    }
    return false;
  }
  function blockMap(F, ctx) {
    const g = facetGeom(F, ctx); if (!g) return null;
    const pts = g.pts.concat([g.P]), nh = Math.round((BM.h1 - BM.h0) / BM.st) + 1, nv = Math.round((BM.v1 - BM.v0) / BM.st) + 1, m = new Uint8Array(nh * nv);
    for (let b = 0; b < nv; b++) for (let a = 0; a < nh; a++) {
      const r = dirHV(BM.h0 + a * BM.st, BM.v0 + b * BM.st); let n = 0;
      for (const p of pts) if (rayBlocked(ctx, add(p, mul(r, 0.3)), r)) n++;
      m[b * nh + a] = n;
    }
    return { m, nh, nv, np: pts.length };
  }
  const blockAt = (M, h, v) => { if (!M) return 0; const a = Math.round((h - BM.h0) / BM.st), b = Math.round((v - BM.v0) / BM.st); if (a < 0 || a >= M.nh || b < 0 || b >= M.nv) return M.np; return M.m[b * M.nh + a]; };

  // ---------------------------------------------------------------- far-field grid (model)
  function makeGrid(h0, h1, v0, v1, dh, dv) {
    const nh = Math.round((h1 - h0) / dh), nv = Math.round((v1 - v0) / dv), om = new Float64Array(nv);
    for (let j = 0; j < nv; j++) om[j] = dh * D2R * (Math.sin((v0 + (j + 1) * dv) * D2R) - Math.sin((v0 + j * dv) * D2R));
    return { h0, h1, v0, v1, dh, dv, nh, nv, om, I: new Float64Array(nh * nv) };
  }
  function splat(G, img, sh, sv, sign) {
    const e = img.e * (sign || 1);
    for (let i = 0; i < img.n; i++) {
      const a = Math.floor((img.h[i] + sh - G.h0) / G.dh), b = Math.floor((img.v[i] + sv - G.v0) / G.dv);
      if (a < 0 || a >= G.nh || b < 0 || b >= G.nv) continue;
      G.I[b * G.nh + a] += e / G.om[b];
    }
  }
  // box mean (± k degrees) at (h, v), as the judge reads a point
  function readBox(G, h, v, kh, kv) {
    const a0 = Math.max(0, Math.floor((h - kh - G.h0) / G.dh + 0.5)), a1 = Math.min(G.nh - 1, Math.floor((h + kh - G.h0) / G.dh - 0.5));
    const b0 = Math.max(0, Math.floor((v - kv - G.v0) / G.dv + 0.5)), b1 = Math.min(G.nv - 1, Math.floor((v + kv - G.v0) / G.dv - 0.5));
    let s = 0, n = 0; for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) { s += G.I[b * G.nh + a]; n++; }
    return n ? s / n : 0;
  }

  // ---------------------------------------------------------------- the target pattern
  // cut-off line: a polyline in (h, v); left of the elbow flat (FMVSS gradient / inclination scans at 1.5–3.5 L), a rise
  // to the right shelf (the US right side carries light up to the horizon and above for the 0.5U / 1.5U rows)
  function cutLine(P) {
    const pts = [[-90, P.cutL], [P.elbowH, P.cutL], [P.elbowH + P.riseW, P.cutR], [90, P.cutR]];
    return (h) => { for (let i = 0; i + 1 < pts.length; i++) if (h <= pts[i + 1][0]) { const [h0, v0] = pts[i], [h1, v1] = pts[i + 1]; return v0 + (v1 - v0) * (h - h0) / (h1 - h0); } return pts[pts.length - 1][1]; };
  }
  // the value pattern below the cut-off, in absolute cd: [main target, surplus target].  The main one is what the road
  // reach and the regulation want (a band hugging the line, hottest just right of centre, a deep zone on the right, a
  // wide spread lower down); the surplus target is a weak, broad sink for light the main one has no room for.
  function valueOf(P) {
    const vc = cutLine(P), sm = (x, a, b) => (x <= a ? 1 : x >= b ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * (x - a) / (b - a)));
    return (h, v) => {
      const d = vc(h) - v, ah = Math.abs(h); if (d < 0) return [0, 0];
      const edge = d < P.edgeD ? 0.5 + 0.5 * d / P.edgeD : 1;
      // band: 0..bandD below the line, full from bandL (left) to bandR (right), tapering out to ±bandOut
      const wl = h < 0 ? (ah < P.bandNear ? P.bandNearK : 1) : 1, wh = sm(h < 0 ? -h : h, h < 0 ? P.bandL : P.bandR, P.bandOut);
      const band = P.band * wl * wh * edge * sm(d, P.bandD, P.bandD + 0.6);
      const hot = P.hot * Math.exp(-Math.pow((h - P.hotH) / P.hotW, 2) - Math.pow((d - P.hotD) / P.hotDV, 2));
      const deep = P.deep * sm(Math.abs(h - P.deepH), P.deepW, P.deepW + 2) * (d > P.bandD ? sm(d, P.deepD, P.deepD + 0.8) : 0);
      const wide = P.wide * sm(ah, P.wideW, P.wideW + 5) * (ah > 4 ? 1 : 0.3) * (d > 0.4 ? sm(d, P.wideD, P.wideD + 1.5) : 0);
      const T = Math.max(band, hot, deep, wide);
      const sur = d < P.surD ? P.sur * sm(ah, 10, 24) : 0;
      return [T, sur];
    };
  }
  // targets (T, floors), ceilings (C) and weights (Wt) on the model grid
  function buildTargets(P, spec, Gg, avail) {
    const vc = cutLine(P), val = valueOf(P), nh = Gg.nh, nv = Gg.nv, N = nh * nv;
    const T = new Float64Array(N), C = new Float64Array(N).fill(Infinity), Wt = new Float64Array(N).fill(1), Hd = new Uint8Array(N), T2 = new Float64Array(N);
    const hc = (a) => Gg.h0 + (a + 0.5) * Gg.dh, vcen = (b) => Gg.v0 + (b + 0.5) * Gg.dv;
    for (let b = 0; b < nv; b++) for (let a = 0; a < nh; a++) {
      const h = hc(a), v = vcen(b), c = b * nh + a, above = v - vc(h);
      const tv = val(h, v); T[c] = tv[0]; T2[c] = tv[1];
      if (above > 0) { const left = h < P.elbowH + P.hardRight; C[c] = left ? (v < 1.5 ? P.ceilL : P.ceilL2) : (v < 2 ? P.ceilR : P.ceilL2); if (left && above > P.hardGap) Hd[c] = 1; else if (left) C[c] = P.ceilEdge; }
      if (v > 7) { C[c] = Math.min(C[c], P.ceilTop); Hd[c] = 1; }
      if (v < -1.4) {                                               // road uniformity: the lane's foreground stays modest
        const x = P.mountH / Math.tan(-v * D2R), lane = Math.atan(P.laneHalf / x) * R2D;
        if (Math.abs(h) < lane) C[c] = Math.min(C[c], P.uniK * x * x * x);
      }
      if (v < -4) C[c] = Math.min(C[c], P.below4C);
    }
    const box = (h0, h1, v0, v1, fn) => {
      const a0 = Math.max(0, Math.floor((h0 - Gg.h0) / Gg.dh)), a1 = Math.min(nh - 1, Math.floor((h1 - Gg.h0) / Gg.dh)), b0 = Math.max(0, Math.floor((v0 - Gg.v0) / Gg.dv)), b1 = Math.min(nv - 1, Math.floor((v1 - Gg.v0) / Gg.dv));
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) fn(b * nh + a);
    };
    const FL = new Float64Array(N);                                 // spec floors (kept apart: they override soft ceilings)
    const vL = vc(-2.5), edgeItem = { kind: 'zone', name: '_edge', poly: [[P.edgeH0, vL - P.edgeDepth], [P.edgeH1, vL - P.edgeDepth], [P.edgeH1, vL - 0.05], [P.edgeH0, vL - 0.05]], min: P.edgeT / P.floorK, boost: P.edgeBoost || 1 };
    for (const it of ((spec && spec.items) || []).concat(P.edgeT > 0 ? [edgeItem] : [])) {
      if (it.kind !== 'point' && it.kind !== 'zone') continue;
      let h0, h1, v0, v1;
      if (it.kind === 'point') { h0 = it.h; h1 = it.h; v0 = it.v; v1 = it.v; }
      else { h0 = Math.min(...it.poly.map((p) => p[0])); h1 = Math.max(...it.poly.map((p) => p[0])); v0 = Math.min(...it.poly.map((p) => p[1])); v1 = Math.max(...it.poly.map((p) => p[1])); }
      const boost = (it.boost || 1);
      // the judge may read every item up to ¼° off and keeps the best reading (one shift for an item with both a min and a
      // max): a ceiling is planned where the reading is easiest to keep low, ¼° AWAY from the cut-off (down for items
      // under the line, up for items over it), and an item with both bounds gets its floor at that same shift
      const hm = (h0 + h1) / 2, vm = (v0 + v1) / 2, sgn = vm < vc(hm) ? -1 : 1, ds = it.max > 0 ? sgn * P.reaim : 0;
      if (it.min > 0) {   // (the edge floor needs sharpness, not level: its boost raises weight only)
        const e = P.floorPad, t = it.min * P.floorK * (it.name === '_edge' ? 1 : boost); let n = 0; box(h0 - e, h1 + e, v0 - e + ds, v1 + e + ds, () => n++);
        // every regulation row about equally important, whatever its cd level and size: weight ∝ 1 / (T^α · cells)
        const w = P.floorW * boost * Math.pow(P.tRef / t, P.alpha) * P.floorCells / Math.max(1, n);
        box(h0 - e, h1 + e, v0 - e + ds, v1 + e + ds, (c) => { FL[c] = Math.max(FL[c], t); Wt[c] = Math.max(Wt[c], w); });
      }
      if (it.max > 0) { const e = P.ceilPad; box(h0 - e, h1 + e, v0 - e + ds, v1 + e + ds, (c) => { C[c] = Math.min(C[c], it.max * P.ceilK / boost); Hd[c] = 2; }); }
    }
    for (let c = 0; c < N; c++) {
      if (T[c] > C[c] / 1.1) T[c] = C[c] / 1.1;                    // the value pattern never asks past a ceiling
      if (T2[c] > C[c] / 1.1) T2[c] = C[c] / 1.1;
      if (FL[c] > T[c]) { T[c] = FL[c]; if (C[c] < FL[c] * 1.1) C[c] = FL[c] * 1.1; }   // a spec floor wins over a soft ceiling
    }
    return { T, C, Wt, Hd, T2, vc };
  }

  // ---------------------------------------------------------------- greedy placement
  function greedy(facs, imgs, ctx, P, Gg, spec) {
    const avail = imgs.reduce((t, im) => t + im.n * im.e, 0), tg = buildTargets(P, spec, Gg, avail), vc = tg.vc, Tc = tg.T, Cc = tg.C, Wt = tg.Wt, Hd = tg.Hd, T2 = tg.T2, nh = Gg.nh, nv = Gg.nv;
    const I = Gg.I; I.fill(0);
    const loss = (x, t, c, w, hd, t2) => { let L = 0; if (t > 0 && x < t) { const q = (t - x) / t; L += w * q * q * Math.pow(t / P.tRef, P.alpha); } if (t2 > 0 && x < t2) { const q = (t2 - x) / t2; L += P.surW * q * q * Math.pow(t2 / P.tRef, P.alpha); } if (x > c) { let q = (x - c) / Math.max(c, 1); q = q < 1 ? q * q : 2 * q - 1; L += hd ? (hd === 2 ? P.specHardW : P.hardW) * q : P.overW * q * Math.pow(Math.max(c, 300) / P.tRef, P.alpha); } return L; };
    // stencils relative to each facet's reference aim
    const st = imgs.map((img, k) => {
      const F = facs[k], m = new Map();
      for (let i = 0; i < img.n; i++) {
        const a = Math.round((img.h[i] - F.h) / Gg.dh), b = Math.round((img.v[i] - F.v) / Gg.dv), key = a * 4096 + b;
        m.set(key, (m.get(key) || 0) + img.e);
      }
      const da = [], db = [], w = [];
      for (const [key, e] of m) { const a = Math.round(key / 4096), b = key - a * 4096; da.push(a); db.push(b); w.push(e); }
      // the cut-off anchor: for each aim h, the highest aim v keeping (1 − P.topQ) of the flux under the line
      // image extent (5 / 95 % in h and v) relative to the aim, for the blocking check
      const hq = Array.from(img.h.subarray(0, img.n)).map((x) => x - F.h).sort((x, y) => x - y), vq = Array.from(img.v.subarray(0, img.n)).map((x) => x - F.v).sort((x, y) => x - y);
      const q = (arr, p) => (arr.length ? arr[Math.floor(p * (arr.length - 1))] : 0), box = [q(hq, 0.05), q(hq, 0.95), q(vq, 0.05), q(vq, 0.95)];
      return { da: Int32Array.from(da), db: Int32Array.from(db), w: Float64Array.from(w), tot: w.reduce((s, x) => s + x, 0), box };
    });
    const vAllow = (s, ha) => {
      // weighted quantile of vc(ha + dh) − dv
      const arr = []; for (let i = 0; i < s.da.length; i++) arr.push([vc(ha + s.da[i] * Gg.dh) - s.db[i] * Gg.dv, s.w[i]]);
      arr.sort((x, y) => x[0] - y[0]); let acc = 0; const lim = P.topQ * s.tot;
      for (const [m, w] of arr) { acc += w; if (acc > lim) return m - Gg.dv * 0.5; }
      return arr.length ? arr[arr.length - 1][0] : 0;
    };
    const gainAt = (s, a0, b0, sign) => {
      let g = 0;
      for (let i = 0; i < s.da.length; i++) {
        const a = a0 + s.da[i], b = b0 + s.db[i]; if (a < 0 || a >= nh || b < 0 || b >= nv) continue;
        const c = b * nh + a, x = I[c], om = Gg.om[b], y = x + sign * s.w[i] / om;
        g += loss(x, Tc[c], Cc[c], Wt[c], Hd[c], T2[c]) - loss(y, Tc[c], Cc[c], Wt[c], Hd[c], T2[c]);
      }
      return g;
    };
    const apply = (s, a0, b0, sign) => { for (let i = 0; i < s.da.length; i++) { const a = a0 + s.da[i], b = b0 + s.db[i]; if (a < 0 || a >= nh || b < 0 || b >= nv) continue; I[b * nh + a] += sign * s.w[i] / Gg.om[b]; } };
    const place = new Array(facs.length).fill(null);
    // order: most compact images (highest peak potential) first
    const order = facs.map((F, k) => k).filter((k) => st[k].tot > 0).sort((x, y) => facs[x].spreadArea - facs[y].spreadArea);
    const hs = []; for (let h = P.aimH0; h <= P.aimH1 + 1e-9; h += P.aimStepH) hs.push(h);
    const choose = (k) => {
      const s = st[k]; let best = null;
      const M = facs[k].bmap, bx = s.box;
      const ok = (ha, va) => { let n = 0; for (const dh of [bx[0], 0, bx[1]]) for (const dv of [bx[2], 0, bx[3]]) n += blockAt(M, ha + dh, va + dv); return n <= P.blockAllow; };
      for (const ha of hs) {
        const vmax = vAllow(s, ha);
        for (let q = 0; q < P.nLevels; q++) {
          const va = vmax - q * P.levelStep, a0 = Math.round((ha - Gg.h0) / Gg.dh), b0 = Math.round((va - Gg.v0) / Gg.dv);
          if (!ok(ha, va)) continue;
          const g = gainAt(s, a0, b0, 1);
          if (!best || g > best.g) best = { g, ha, va, a0, b0, lev: q * P.levelStep };
        }
      }
      if (facs[k].free && P.freeInGreedy) for (let ha = P.freeH0; ha <= P.freeH1 + 1e-9; ha += P.freeStep) for (let va = P.freeV0; va <= P.freeV1 + 1e-9; va += P.freeStep) {
        if (!ok(ha, va)) continue;
        const a0 = Math.round((ha - Gg.h0) / Gg.dh), b0 = Math.round((va - Gg.v0) / Gg.dv), g = gainAt(s, a0, b0, 1);
        if (!best || g > best.g) best = { g, ha, va, a0, b0, lev: null };
      }
      return best || { g: 0, ha: 0, va: vAllow(s, 0) - 1, a0: Math.round((0 - Gg.h0) / Gg.dh), b0: Math.round((vAllow(s, 0) - 1 - Gg.v0) / Gg.dv) };
    };
    for (let pass = 0; pass < P.passes; pass++) {
      for (const k of order) {
        if (place[k]) apply(st[k], place[k].a0, place[k].b0, -1);
        const b = choose(k); place[k] = b; apply(st[k], b.a0, b.b0, 1);
      }
    }
    if (P.debug) P.debug({ st, gainAt, vAllow, place, I, Tc, Cc, Hd, Wt, apply, choose, order, Gg });
    for (const k of order) { const p = place[k]; const F = facs[k]; F.h = p.ha; F.v = p.va; F.lev = p.lev === undefined ? 1 : p.lev; F.placed = true; }
    return { Tc, Cc, I };
  }

  // ---------------------------------------------------------------- a model judge (the judge's reading rules on the model grid)
  // points: box mean ±k at (h, v); zones: the dimmest / brightest of box means at sample points inside the polygon; each item
  // read at 13 positions (nominal, 8 on a ¼° circle, 4 at ⅛°), the best kept, one shift for an item with both bounds.
  const SHIFTS = (() => { const a = [[0, 0]]; for (let i = 0; i < 8; i++) a.push([0.25 * Math.cos(i * Math.PI / 4), 0.25 * Math.sin(i * Math.PI / 4)]); for (let i = 0; i < 4; i++) a.push([0.125 * Math.cos(i * Math.PI / 2), 0.125 * Math.sin(i * Math.PI / 2)]); return a; })();
  function itemPoints(it) {
    if (it.kind === 'point') return [[it.h, it.v]];
    const xs = it.poly.map((p) => p[0]), ys = it.poly.map((p) => p[1]), h0 = Math.min(...xs), h1 = Math.max(...xs), v0 = Math.min(...ys), v1 = Math.max(...ys), out = [];
    const sh = h1 - h0 > 6 ? 0.5 : 0.25, nh = Math.max(1, Math.round((h1 - h0) / sh)), nv = Math.max(1, Math.round((v1 - v0) / 0.5));
    for (let i = 0; i <= nh; i++) for (let j = 0; j <= nv; j++) out.push([h0 + (h1 - h0) * i / nh, v0 + (v1 - v0) * j / nv]);
    return out;
  }
  function judgeItems(items, read, k, mode) {
    return items.map((it) => {
      const pts = it._pts || (it._pts = itemPoints(it));
      let best = null;
      for (const [dh, dv] of SHIFTS) {
        let lo = Infinity, hi = 0;
        for (const [h, v] of pts) { const x = read(h + dh, v + dv, k); if (x < lo) lo = x; if (x > hi) hi = x; }
        const mMin = it.min > 0 && mode !== 'max' ? Math.log((lo + 1) / it.min) : Infinity, mMax = it.max > 0 && mode !== 'min' ? Math.log(it.max / (hi + 1)) : Infinity, m = Math.min(mMin, mMax);
        if (!best || m > best.m) best = { m, lo, hi, dh, dv };
      }
      return { it, m: best.m, lo: best.lo, hi: best.hi };
    });
  }

  // ---------------------------------------------------------------- upper band: small free facets for the rows over the cut-off
  // summed-area table of a grid (fast box means)
  function satOf(I, nh, nv) { const S = new Float64Array((nh + 1) * (nv + 1)), W = nh + 1; for (let b = 0; b < nv; b++) { let row = 0; for (let a = 0; a < nh; a++) { row += I[b * nh + a]; S[(b + 1) * W + a + 1] = S[b * W + a + 1] + row; } } return S; }
  const satSum = (S, W, a0, a1, b0, b1) => S[(b1 + 1) * W + a1 + 1] - S[b0 * W + a1 + 1] - S[(b1 + 1) * W + a0] + S[b0 * W + a0];
  function upperStage(facs, imgs, P, spec, Gm, vc) {
    const items = ((spec && spec.items) || []).filter((it) => (it.kind === 'point' || it.kind === 'zone'));
    const ctr = (it) => (it.kind === 'point' ? [it.h, it.v] : [it.poly.reduce((a, p) => a + p[0], 0) / it.poly.length, it.poly.reduce((a, p) => a + p[1], 0) / it.poly.length]);
    const upper = items.filter((it) => { const [h, v] = ctr(it); return v > vc(h) + 0.05; });
    if (!upper.length) return [];
    const free = facs.map((F, k) => k).filter((k) => facs[k].free && imgs[k].n);
    const nh = Gm.nh, nv = Gm.nv, W = nh + 1, om0 = Gm.dh * Gm.dv * D2R * D2R;
    // each free facet's image as a dense stencil (cd per cell, relative to its aim) and its summed-area table
    const sten = new Map();
    for (const k of free) {
      const im = imgs[k], F = facs[k]; let amin = 1e9, amax = -1e9, bmin = 1e9, bmax = -1e9; const ab = [];
      for (let i = 0; i < im.n; i++) { const a = Math.round((im.h[i] - F.h) / Gm.dh), b = Math.round((im.v[i] - F.v) / Gm.dv); ab.push(a, b); if (a < amin) amin = a; if (a > amax) amax = a; if (b < bmin) bmin = b; if (b > bmax) bmax = b; }
      // blurred (box upBlurH x upBlurV degrees): a few model rays at the image edge must not count as coverage
      const pa = Math.round(P.upBlurH / Gm.dh / 2), pb = Math.round(P.upBlurV / Gm.dv / 2); amin -= pa; amax += pa; bmin -= pb; bmax += pb;
      const sw = amax - amin + 1, sh = bmax - bmin + 1; let D = new Float64Array(sw * sh);
      for (let i = 0; i < im.n; i++) D[(ab[2 * i + 1] - bmin) * sw + ab[2 * i] - amin] += im.e / om0;
      const Draw = D.slice(), T = new Float64Array(sw * sh);
      for (let b = 0; b < sh; b++) for (let a = 0; a < sw; a++) { let t = 0; for (let x = Math.max(0, a - pa); x <= Math.min(sw - 1, a + pa); x++) t += D[b * sw + x]; T[b * sw + a] = t / (2 * pa + 1); }
      D = new Float64Array(sw * sh);
      for (let b = 0; b < sh; b++) for (let a = 0; a < sw; a++) { let t = 0; for (let y = Math.max(0, b - pb); y <= Math.min(sh - 1, b + pb); y++) t += T[y * sw + a]; D[b * sw + a] = t / (2 * pb + 1); }
      // eroded (min filter) for floors, dilated (max filter) for ceilings: edges are where the model is least trustworthy
      const filt = (src, f) => { const o = new Float64Array(sw * sh); for (let b = 0; b < sh; b++) for (let a = 0; a < sw; a++) { let t = src[b * sw + a]; for (let y = Math.max(0, b - pb); y <= Math.min(sh - 1, b + pb); y++) for (let x = Math.max(0, a - pa); x <= Math.min(sw - 1, a + pa); x++) t = f(t, src[y * sw + x]); o[b * sw + a] = t; } return o; };
      const De = filt(D, Math.min), Dd = filt(D, Math.max);
      sten.set(k, { amin, bmin, sw, sh, D: Draw, De, Dd, S: satOf(D, sw, sh), Se: satOf(De, sw, sh), Sd: satOf(Dd, sw, sh) });
    }
    const splatK = (k, ha, va, sg) => { const st = sten.get(k), a0 = Math.round((ha - Gm.h0) / Gm.dh) + st.amin, b0 = Math.round((va - Gm.v0) / Gm.dv) + st.bmin; for (let b = 0; b < st.sh; b++) for (let a = 0; a < st.sw; a++) { const x = st.D[b * st.sw + a]; if (!x) continue; const A = a0 + a, B = b0 + b; if (A < 0 || A >= nh || B < 0 || B >= nv) continue; Gm.I[B * nh + A] += sg * x; } };
    for (const k of free) splatK(k, facs[k].h, facs[k].v, -1);   // a free facet moved up leaves its anchored place
    const kk = 0.229, pen = (rows) => rows.reduce((t, r) => { const m = r.m - P.upMargin; return t + (m < 0 ? m * m : 0); }, 0);
    const cellRange = (h, v) => [Math.max(0, Math.floor((h - kk - Gm.h0) / Gm.dh + 0.5)), Math.min(nh - 1, Math.floor((h + kk - Gm.h0) / Gm.dh - 0.5)), Math.max(0, Math.floor((v - kk - Gm.v0) / Gm.dv + 0.5)), Math.min(nv - 1, Math.floor((v + kk - Gm.v0) / Gm.dv - 0.5))];
    let base = satOf(Gm.I, nh, nv), cand = null;   // cand = { st, oa, ob }: the stencil's grid offset
    // placed free facets live in their own grids (eroded / dilated), the anchored beam in base
    const GE = new Float64Array(nh * nv), GD = new Float64Array(nh * nv); let SE = satOf(GE, nh, nv), SD = SE;
    const mkRead = (G2, key) => (h, v) => {
      const [a0, a1, b0, b1] = cellRange(h, v); if (a1 < a0 || b1 < b0) return 0;
      let sum = satSum(base, W, a0, a1, b0, b1) + satSum(G2(), W, a0, a1, b0, b1);
      if (cand) { const st = cand.st, x0 = Math.max(0, a0 - cand.oa), x1 = Math.min(st.sw - 1, a1 - cand.oa), y0 = Math.max(0, b0 - cand.ob), y1 = Math.min(st.sh - 1, b1 - cand.ob); if (x1 >= x0 && y1 >= y0) sum += satSum(st[key], st.sw + 1, x0, x1, y0, y1); }
      return sum / ((a1 - a0 + 1) * (b1 - b0 + 1));
    };
    const filtE = (st) => st.De, filtD = (st) => st.Dd;
    const readE = mkRead(() => SE, 'Se'), readD = mkRead(() => SD, 'Sd');
    const judgeC = (its) => { const e = judgeItems(its, readE, kk, 'min'), d = judgeItems(its, readD, kk, 'max'); return e.map((x, i) => ({ it: x.it, m: Math.min(x.m, d[i].m) })); };
    const addTo = (G2, k, ha, va, D) => { const st = sten.get(k), a0 = Math.round((ha - Gm.h0) / Gm.dh) + st.amin, b0 = Math.round((va - Gm.v0) / Gm.dv) + st.bmin; for (let b = 0; b < st.sh; b++) for (let a = 0; a < st.sw; a++) { const A = a0 + a, B = b0 + b; if (A >= 0 && A < nh && B >= 0 && B < nv) G2[B * nh + A] += D[b * st.sw + a]; } };
    const used = [], bb = upper.map((it) => { const pts = it._pts || (it._pts = itemPoints(it)); const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return [Math.min(...xs) - 0.6, Math.max(...xs) + 0.6, Math.min(...ys) - 0.6, Math.max(...ys) + 0.6]; });
    const rowPen = (r) => { const m = r.m - P.upMargin - Math.log(r.it.boost || 1); return m < 0 ? m * m : 0; };
    let rowsCur = judgeC(upper).map(rowPen), cur = rowsCur.reduce((a, x) => a + x, 0);
    const cands = []; for (let h = P.upH0; h <= P.upH1 + 1e-9; h += P.upStep) for (let v = P.upV0; v <= P.upV1 + 1e-9; v += P.upStep) cands.push([h, v]);
    for (let round = 0; round < free.length && cur > 1e-6; round++) {
      let best = null;
      for (const k of free) {
        if (used.includes(k)) continue;
        const st = sten.get(k);
        for (const [ha, va] of cands) {
          if (facs[k].bmap && blockAt(facs[k].bmap, ha, va) > 0) continue;
          cand = { st, oa: Math.round((ha - Gm.h0) / Gm.dh) + st.amin, ob: Math.round((va - Gm.v0) / Gm.dv) + st.bmin };
          const ih0 = Gm.h0 + cand.oa * Gm.dh, ih1 = ih0 + st.sw * Gm.dh, iv0 = Gm.v0 + cand.ob * Gm.dv, iv1 = iv0 + st.sh * Gm.dv;
          let q = cur;
          for (let r = 0; r < upper.length; r++) { const x = bb[r]; if (x[1] < ih0 || x[0] > ih1 || x[3] < iv0 || x[2] > iv1) continue; q += rowPen(judgeC([upper[r]])[0]) - rowsCur[r]; }
          cand = null;
          if (q < cur - 1e-4 && (!best || q < best.q)) best = { q, k, ha, va };
        }
      }
      if (P.upDebug) console.log('up', round, best && [best.k, best.ha, best.va, best.q.toFixed(3)], cur.toFixed(3), upper.map((it, r) => it.name + ':' + rowsCur[r].toFixed(2)).filter((x) => !/:0.00$/.test(x)).join(' '));
      if (!best) break;
      const stB = sten.get(best.k); addTo(GE, best.k, best.ha, best.va, filtE(stB)); addTo(GD, best.k, best.ha, best.va, filtD(stB)); SE = satOf(GE, nh, nv); SD = satOf(GD, nh, nv); used.push(best.k); rowsCur = judgeC(upper).map(rowPen); cur = rowsCur.reduce((a, x) => a + x, 0); facs[best.k].h = best.ha; facs[best.k].v = best.va; facs[best.k].lev = null;
    }
    for (const k of free) splatK(k, facs[k].h, facs[k].v, 1);
    return used;
  }

  // ---------------------------------------------------------------- design
  const DEFAULTS = {
    nPh: 16, ringFlux: 5, thCapDeg: 150, nCap: 8, margin: 0.8, rimMargin: 3, modelRays: 400000,
    split: [[-1, 2, [0.5, 0.25, 0.25]], [-1, 6, [0.5, 0.25, 0.25]], [0, 2, [0.92, 0.08]], [0, 6, [0.92, 0.08]], [0, 10, [0.92, 0.08]], [0, 14, [0.92, 0.08]], [1, 0, [0.85, 0.15]], [1, 8, [0.85, 0.15]]],   // [ring (−1 = cap), sector, pieces or fractions]: the small pieces are free to aim above the cut-off
    cutL: -0.2, cutR: 0.0, elbowH: 0.0, riseW: 1.0, ceilL: 200, ceilL2: 350, ceilR: 1300, ceilTop: 60,
    band: 25000, bandD: 0.8, bandL: 12, bandR: 14, bandOut: 20, bandNear: 3, bandNearK: 0.6, edgeD: 0.2, edgeT: 8000, edgeH0: -4.25, edgeH1: -0.75, edgeDepth: 0.35,
    hot: 60000, hotH: 1.0, hotW: 1.5, hotD: 0.35, hotDV: 0.3, deep: 20000, deepH: 2.5, deepW: 3.5, deepD: 1.8,
    wide: 6000, wideW: 16, wideD: 2.5, sur: 40000, surD: 4, surW: 0.05, overW: 4, hardW: 3, specHardW: 10, hardRight: 0.5, hardGap: 0.2, ceilEdge: 2000, alpha: 1, tRef: 10000,
    mountH: 0.65, laneHalf: 2.5, uniK: 1.5, below4C: 1500,
    floorK: 1.5, floorPad: 0.35, floorW: 6, floorCells: 30, ceilK: 0.75, ceilPad: 0.3, reaim: 0.25,
    anchorIters: 2, loopIters: 3, timeBudget: 100, loopRays: 1000000, loopZ: 2.5, loopBoost: 1.6, topQ: 0.015, blockTol: 2, blockAllow: 0, aimH0: -22, aimH1: 22, aimStepH: 0.5, nLevels: 10, levelStep: 0.2, passes: 2,
    freeH0: -12, freeH1: 12, freeV0: -1, freeV1: 6, freeStep: 0.5, freeInGreedy: false,
    upH0: -12, upH1: 12, upV0: -0.5, upV1: 6, upStep: 0.5, upMargin: 0.35, upBlurH: 0.6, upBlurV: 0.5,
  };


  function prepare(input, over) {
    const P = Object.assign({}, DEFAULTS, over || {});
    const src = input.source, S = src.pos.slice(), Aax = norm(src.axis || [1, 0, 0]);
    const ctx = { S, Aax, src, env: input.envelope, keep: (input.envelope.keepOut || 0), margin: P.margin, refl: input.limits.reflectivity || 0.9, power: src.power, occ: occluders(input.fixed) };
    const L = src.shape === 'cylinder' ? src.length || 0 : 0;
    ctx.f = chooseF(ctx.env, S, P.rimMargin); const rim = rimTable(ctx.env, S, 72, ctx.f, P.rimMargin), thCap = P.thCapDeg * D2R;
    // ring edges: equal side-emission flux (∝ ∫ sin²θ dθ) between a typical rim and the rear cap
    const rimMean = (() => { let s = 0; for (let i = 0; i < 36; i++) s += rim(-Math.PI + 2 * Math.PI * i / 36); return s / 36; })();
    const Fint = (t) => t / 2 - Math.sin(2 * t) / 4, nR = P.ringFlux, ringEdges = [0];
    for (let i = 1; i < nR; i++) { const tgt = Fint(rimMean) + (Fint(thCap) - Fint(rimMean)) * i / nR; let lo = rimMean, hi = thCap; for (let it = 0; it < 50; it++) { const m = (lo + hi) / 2; if (Fint(m) < tgt) lo = m; else hi = m; } ringEdges.push((lo - rimMean) / (thCap - rimMean)); }
    ringEdges.push(1);
    const tes = { rim, nPh: P.nPh, ringEdges, thCap, nCap: P.nCap, phOff: 0, split: P.split };
    let cells = makeCells(tes);
    const maxF = input.limits.maxFacets || 100;
    if (cells.length > maxF) cells = cells.slice(0, maxF);   // (budget guard; the defaults use 88)
    const lookup = makeLookup(tes);
    // facets with a provisional aim (straight ahead, slightly down) and focus at the centre
    const facs = cells.map((cell) => ({ cell, fx: 0, h: 0, v: -1, rc: 0, free: !!cell.free }));
    for (const F of facs) fitRadius(F, ctx);
    const R = sampleRays(ctx, P.modelRays, (input.seed | 0) * 7919 + 17);
    let cellToFacet = cells.map((c, i) => i);
    // focus choice: try the filament's front end, centre and rear end; keep the one whose image hangs lowest under its top
    const lists0 = assignRays(R, facs, ctx, lookup, cellToFacet);
    facs.forEach((F, k) => {
      if (!(F.rc > 0)) return;
      let best = null;
      for (const fx of L > 0 ? [-L / 2, 0, L / 2] : [0]) {
        F.fx = fx; fitRadius(F, ctx); const img = facetImage(F, ctx, R, lists0[k]); if (!img.n) continue;
        // compactness under the top: share of flux within 0.6° below the 98th-percentile top, and the image's area
        const vs = Array.from(img.v.subarray(0, img.n)).sort((a, b) => a - b), top = vs[Math.floor(0.985 * (img.n - 1))];
        let nearTop = 0; for (let i = 0; i < img.n; i++) if (img.v[i] > top - 0.6) nearTop++;
        const sc = nearTop / img.n;
        if (!best || sc > best.sc) best = { sc, fx };
      }
      F.fx = best ? best.fx : 0; fitRadius(F, ctx);
    });
    let lists = assignRays(R, facs, ctx, lookup, cellToFacet);
    let imgs = facs.map((F, k) => facetImage(F, ctx, R, lists[k]));
    // image size (for ordering)
    facs.forEach((F, k) => {
      const im = imgs[k]; if (!im.n) { F.spreadArea = 1e9; return; }
      let mh = 0, mv = 0; for (let i = 0; i < im.n; i++) { mh += im.h[i]; mv += im.v[i]; } mh /= im.n; mv /= im.n;
      let sh = 0, sv = 0; for (let i = 0; i < im.n; i++) { sh += (im.h[i] - mh) ** 2; sv += (im.v[i] - mv) ** 2; }
      F.spreadArea = Math.sqrt(sh / im.n) * Math.sqrt(sv / im.n) / Math.max(1e-9, im.n);   // per unit flux: small = intense
    });
    ctx.rim = rim; ctx.blockTol = P.blockTol;
    for (const F of facs) F.bmap = F.rc > 0 ? blockMap(F, ctx) : null;
    const init = facs.map((F) => ({ h: F.h, v: F.v, fx: F.fx, rc: F.rc }));
    return { P, ctx, facs, imgs0: imgs, init, R, lookup, cellToFacet, cells, spec: input.spec };
  }
  // one placement with the given overrides (P2) and row boosts (by item name): greedy fill, exact re-anchoring, upper band
  function place(st, P2, boosts) {
    const P = Object.assign({}, st.P, P2 || {}), { ctx, facs, R, lookup, cellToFacet } = st;
    facs.forEach((F, k) => { Object.assign(F, st.init[k]); F.lev = 1; });
    const spec = st.spec ? Object.assign({}, st.spec, { items: st.spec.items.map((it) => Object.assign({}, it, { boost: (boosts && boosts[it.name]) || 1, _pts: undefined })) }) : st.spec;
    if (boosts && boosts._edge) P.edgeBoost = boosts._edge;
    let imgs = st.imgs0, lists;
    const Gg = makeGrid(-30, 30, -12, 8, 0.25, 0.1);
    greedy(facs, imgs, ctx, P, Gg, spec);
    // exact images at the chosen aims (re-fit radius: the aim changes the paraboloid)
    for (const F of facs) fitRadius(F, ctx);
    lists = assignRays(R, facs, ctx, lookup, cellToFacet);
    imgs = facs.map((F, k) => facetImage(F, ctx, R, lists[k]));
    // re-anchor: with its exact image, put each anchored facet's top back on the cut-off (keeping its chosen depth)
    const vcl = cutLine(P);
    for (let it = 0; it < P.anchorIters; it++) {
      let moved = 0;
      facs.forEach((F, k) => {
        if (!(F.rc > 0) || F.lev === null || !imgs[k].n) return;
        const im = imgs[k], arr = []; for (let i = 0; i < im.n; i++) arr.push(vcl(im.h[i]) - im.v[i]);
        arr.sort((x, y) => x - y); const dmax = arr[Math.floor(P.topQ * (arr.length - 1))], dv = dmax - F.lev;
        if (Math.abs(dv) > 0.01) { F.v += dv; moved++; fitRadius(F, ctx); imgs[k] = facetImage(F, ctx, R, lists[k]); }
      });
      if (!moved) break;
    }
    const Gm = makeGrid(-30, 30, -12, 12, 0.1, 0.05);
    imgs.forEach((im) => splat(Gm, im, 0, 0, 1));
    const up = upperStage(facs, imgs, P, spec, Gm, vcl);
    for (const k of up) { fitRadius(facs[k], ctx); }
    if (up.length) { lists = assignRays(R, facs, ctx, lookup, cellToFacet); imgs = facs.map((F, k) => facetImage(F, ctx, R, lists[k])); Gm.I.fill(0); imgs.forEach((im) => splat(Gm, im, 0, 0, 1)); }
    const surfaces = []; facs.forEach((F, k) => { if (F.rc > 0) surfaces.push(facetSurface(F, ctx, 'f' + k)); });
    return { surfaces, facs, imgs, Gm, P, ctx, up, aims: facs.map((F) => [F.h, F.v]) };
  }
  function design(input, over, boosts) { const st = prepare(input, over); return Object.assign(place(st, {}, boosts), { cells: st.cells, st }); }

  // ---------------------------------------------------------------- judging a trace (the bench's own arithmetic, projected to the grading ray count)
  const isCutRow = (r) => r.kind === 'gradient' || r.kind === 'linearity';
  function rowStatus(r, N, Ngrade) {
    const sd = (r.sd || 0) * Math.sqrt(N / Ngrade), b = Math.abs(r.bound) || 1, v = +r.value, ok = r.isMin ? v >= r.bound : v <= r.bound;
    const z = sd > 0 ? Math.abs(v - r.bound) / sd : Infinity;
    return { ok, z, pen: !ok ? 1 : z < 2 ? Math.min(1, (4 * sd / b) / 0.2) * 0.25 + 0.25 : 0 };
  }
  function proxyScore(rows, N, Ngrade) {
    let fails = 0, unsPen = 0, sup = 0;
    for (const r of rows) {
      const supp = /\(bench\)/.test(r.name), q = rowStatus(r, N, Ngrade);
      if (isCutRow(r)) { if (r.verdict === 'fail') fails++; else if (r.verdict === 'unsure') fails += 0.5; continue; }
      if (!q.ok) { if (supp) sup++; else fails++; } else if (q.z < 2) unsPen += (supp ? 0.5 : 1) * 0.05 * Math.min(1, (4 * (r.sd || 0) * Math.sqrt(N / Ngrade) / (Math.abs(r.bound) || 1)) / 0.2);
    }
    return Math.max(0, 1 - 0.2 * fails) * Math.max(0, 1 - 0.1 * sup) * Math.max(0, 1 - unsPen);
  }

  const def = {
    id: 'hl-facet-lb', name: 'Faceted halogen low beam (FMVSS LB2V)', version: '0.1', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    // never throws: a failure in the loop falls back to one untraced placement, a failure there to no surfaces
    solve(input, settings, tools) {
      try { return def.solveLoop(input, settings, tools); } catch (e) {
        try { const d = design(input, {}); return { surfaces: d.surfaces, notes: ['loop failed (' + (e && e.message) + '), single placement'] }; }
        catch (e2) { return { surfaces: [], notes: ['solver failed: ' + (e2 && e2.message)] }; }
      }
    },
    solveLoop(input, settings, tools) {
      const t0 = Date.now(), st = prepare(input, {}), notes = [];
      const P = st.P, Ntr = P.loopRays, Ngr = 20e6;
      let boosts = {}, best = null;
      for (let it = 0; it <= P.loopIters; it++) {
        const res = place(st, {}, boosts);
        if (!tools || !tools.trace || !input.spec) { best = { res, sc: 0 }; break; }
        const tr = tools.trace(res.surfaces, { rays: Ntr, spec: true });
        const rows = (tr.spec && tr.spec.rows) || [], sc = proxyScore(rows, Ntr, Ngr) * (0.7 + (2 / 3) * (tr.spec.lmWindow || 0) / input.source.power);
        const bad = rows.filter((r) => { const q = rowStatus(r, Ntr, Ngr); return isCutRow(r) ? r.verdict !== 'pass' : !q.ok || q.z < P.loopZ; });
        notes.push('round ' + it + ': ' + rows.filter((r) => r.verdict === 'fail').length + ' fail / ' + rows.filter((r) => r.verdict === 'unsure').length + ' unsure at ' + (Ntr / 1e6) + ' M rays, proxy ' + sc.toFixed(3) + (bad.length ? ' | weak: ' + bad.map((r) => r.name).join(', ') : ''));
        if (!best || sc > best.sc + 1e-9) best = { res, sc, it };
        const el = Date.now() - t0, per = el / (it + 1);
        if (!bad.length || it === P.loopIters || el + per > P.timeBudget * 1000) break;
        boosts = Object.assign({}, boosts);
        for (const r of bad) { if (isCutRow(r)) boosts._edge = (boosts._edge || 1) * P.loopBoost; else boosts[r.name] = (boosts[r.name] || 1) * P.loopBoost; }
      }
      notes.push('kept round ' + best.it + ', ' + best.res.surfaces.length + ' facets, f = ' + st.ctx.f.toFixed(1) + ' mm, ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
      return { surfaces: best.res.surfaces, notes };
    },
  };
  def._dev = { blockMap, prepare, place, proxyScore, facetGeom, parabHit, assignRays, design, readBox, makeGrid, splat, DEFAULTS, cutLine, buildTargets, blockAt, judgeItems };
  RF.Solvers.register(def);
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
