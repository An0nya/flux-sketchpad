/* Flux headlamp bench: dsv41f1214-hl-v13's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41f1214-hl-v13--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
(function () {
  'use strict';
  const V = RF.V, Geo = RF.Geo;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  function dirHV(h, v) { return RF.FarField.dirOf(h, v, 'A'); }

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }

  // sample points covering the emitting body (relative to source pos, world offsets)
  function sourceSamples(src) {
    const fr = RF.Source.frame(src), S = src.pos;
    const pts = [];
    const add = (cu, cv, ca) => pts.push([
      S[0] + cu * fr.u[0] + cv * fr.v[0] + ca * fr.a[0],
      S[1] + cu * fr.u[1] + cv * fr.v[1] + ca * fr.a[1],
      S[2] + cu * fr.u[2] + cv * fr.v[2] + ca * fr.a[2],
    ]);
    const kind = src.kind;
    if (kind === 'volume' && src.shape === 'cylinder') {
      const L = src.length || 4, rad = src.radius || 0.7;
      const xs = [-0.5, -0.25, 0, 0.25, 0.5];
      for (const fx of xs) for (let a = 0; a < 8; a++) {
        const th = a / 8 * 2 * Math.PI;
        add(rad * Math.cos(th), rad * Math.sin(th), fx * L);
      }
      add(0, 0, -0.5 * L); add(0, 0, 0); add(0, 0, 0.5 * L);
      return pts;
    }
    if (kind === 'volume' && src.shape === 'sphere') {
      const rad = src.radius || 0.7;
      for (const ax of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) add(rad * ax[0], rad * ax[1], rad * ax[2]);
      return pts;
    }
    if (kind === 'planar') {
      const w = src.w || 1, h = src.h || 1, rad = src.radius || 0.7;
      if (src.shape === 'disc') {
        for (let a = 0; a < 8; a++) { const th = a / 8 * 2 * Math.PI; add(rad * Math.cos(th), rad * Math.sin(th), 0); }
        add(0, 0, 0);
      } else {
        for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) add(u * w, v * h, 0);
      }
      return pts;
    }
    // fallback: small cloud around the source
    const rad = src.radius || 1, L = src.length || 1;
    for (const a of [-0.5, 0, 0.5]) for (let i = 0; i < 4; i++) { const th = i / 4 * 2 * Math.PI; add(rad * Math.cos(th), rad * Math.sin(th), a * L); }
    return pts;
  }

  // Exact support extents (deg) of the image of the source through a paraboloid facet at P aimed along o.
  // Samples rays from source boundary points through directions spanning the cell cone.
  function exactExtents(P, S, o, srcPts, dirList) {
    const Z = V.madd(P, o, 20000);
    const fq = Geo.facetQuadric(P, S, Z, Infinity);
    const A = fq.A, b = fq.b, rP = V.dist(P, S);
    // aperture sample points on the facet surface (inside the cell cone)
    const Xs = [];
    for (const d of dirList) {
      const roots = Geo.quadricRay(A, b, P, S, d);
      if (!roots.length) continue;
      let t = roots[0];
      for (const x of roots) if (x > 1e-6 && Math.abs(x - rP) < Math.abs(t - rP)) t = x;
      if (!(t > 1e-6)) continue;
      Xs.push([S[0] + t * d[0], S[1] + t * d[1], S[2] + t * d[2]]);
    }
    let vmax = -1e9, vmin = 1e9, hmax = -1e9, hmin = 1e9;
    for (const X of Xs) {
      const lx = X[0] - P[0], ly = X[1] - P[1], lz = X[2] - P[2];
      let nx = 2 * (A[0] * lx + A[1] * ly + A[2] * lz) + b[0];
      let ny = 2 * (A[3] * lx + A[4] * ly + A[5] * lz) + b[1];
      let nz = 2 * (A[6] * lx + A[7] * ly + A[8] * lz) + b[2];
      const ln = Math.hypot(nx, ny, nz); if (!(ln > 1e-12)) continue;
      nx /= ln; ny /= ln; nz /= ln;
      // orient normal toward the source point cloud
      if (nx * (S[0] - X[0]) + ny * (S[1] - X[1]) + nz * (S[2] - X[2]) < 0) { nx = -nx; ny = -ny; nz = -nz; }
      for (const Q of srcPts) {
        const ex = X[0] - Q[0], ey = X[1] - Q[1], ez = X[2] - Q[2];
        const el = Math.hypot(ex, ey, ez); if (!(el > 1e-12)) continue;
        const d = [ex / el, ey / el, ez / el];
        const dn = d[0] * nx + d[1] * ny + d[2] * nz;
        const ox = d[0] - 2 * dn * nx, oy = d[1] - 2 * dn * ny, oz = d[2] - 2 * dn * nz;
        const H = Math.atan2(-oy, ox) * R2D;
        const Vv = Math.asin(clamp(oz, -1, 1)) * R2D;
        if (Vv > vmax) vmax = Vv; if (Vv < vmin) vmin = Vv;
        if (H > hmax) hmax = H; if (H < hmin) hmin = H;
      }
    }
    return { vmax, vmin, hmax, hmin };
  }

  function cellDirs(c) {
    const out = [];
    for (let it = 0; it <= 4; it++) for (let ip = 0; ip <= 4; ip++) {
      const ft = it / 4, fp = ip / 4;
      const t = c.ts[0] + ft * (c.ts[1] - c.ts[0]);
      const p = c.ps[0] + fp * (c.ps[1] - c.ps[0]);
      out.push(V.norm([Math.cos(t), Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p)]));
    }
    return out;
  }

  function buildCells(input) {
    const src = input.source, fr = RF.Source.frame(src), S = src.pos.slice();
    const env = input.envelope, keep = env.keepOut || 0;
    const baseAim = dirHV(0, -1.0);
    const ivb = Geo.envInterval(env, S, [-1, 0, 0]);
    let rTrans = Infinity;
    for (const rd of [[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const iv = Geo.envInterval(env, S, rd);
      for (const t of iv) if (t > 0) rTrans = Math.min(rTrans, t);
    }
    if (!isFinite(rTrans)) rTrans = ivb[1] || 45;
    let f = Math.max(keep, Math.min(45, Math.min(ivb[1] * 0.94, 0.31 * rTrans)));
    const basePoint = (d, fv) => {
      const den = 1 - V.dot(d, baseAim);
      if (!(den > 1e-6)) return null;
      const P = V.madd(S, d, 2 * fv / den);
      if (!Geo.envInside(env, P, -1e-4) || V.dist(P, S) < keep * (1 + 1e-5)) return null;
      return P;
    };
    let thMin = 0;
    for (let j = 0; j < 48; j++) {
      const ph = (j + 0.5) / 48 * 2 * Math.PI;
      let th = 180 * D2R;
      while (th > 30 * D2R) {
        const t2 = th - 1 * D2R;
        const d = [Math.cos(t2), Math.sin(t2) * Math.cos(ph), Math.sin(t2) * Math.sin(ph)];
        if (!basePoint(d, f)) break;
        th = t2;
      }
      if (th > thMin) thMin = th;
    }
    thMin = Math.min(150 * D2R, thMin + 0.5 * D2R);
    const NPH = 24, NTH = 4;
    const tmax = 125 * D2R;
    const NF = 500, dens = new Float64Array(NF + 1), cdf = new Float64Array(NF + 1);
    for (let i = 0; i <= NF; i++) {
      const t = thMin + (tmax - thMin) * i / NF;
      let s = 0; const np = 8;
      for (let j = 0; j < np; j++) {
        const p = (j + 0.5) / np * 2 * Math.PI;
        const d = [Math.cos(t), Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p)];
        s += RF.Solver.intensityToward(src, fr, d) * Math.sin(t);
      }
      dens[i] = s / np;
    }
    for (let i = 1; i <= NF; i++) cdf[i] = cdf[i - 1] + 0.5 * (dens[i] + dens[i - 1]) * (tmax - thMin) / NF;
    const ftot = cdf[NF];
    const thAt = (qf) => {
      let lo = 0, hi = NF;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cdf[m] <= qf) lo = m; else hi = m; }
      const q = (qf - cdf[lo]) / Math.max(1e-300, cdf[hi] - cdf[lo]);
      return thMin + (tmax - thMin) * (lo + q) / NF;
    };
    const ts = [];
    for (let i = 0; i <= NTH; i++) ts.push(i === 0 ? thMin : i === NTH ? tmax : thAt(ftot * i / NTH));
    const ps = []; for (let j = 0; j <= NPH; j++) ps.push((j / NPH - 0.5 / NPH) * 2 * Math.PI);
    const cells = [];
    let id = 0;
    for (let i = 0; i < NTH; i++) for (let j = 0; j < NPH; j++) {
      const corners = [[ts[i], ps[j]], [ts[i + 1], ps[j]], [ts[i + 1], ps[j + 1]], [ts[i], ps[j + 1]]];
      const dirs = corners.map(([t, p]) => [Math.cos(t), Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p)]);
      const dc = V.norm(dirs.reduce((a, q) => V.add(a, q), [0, 0, 0]));
      const P = basePoint(dc, f);
      if (!P) continue;
      const flux = RF.Solver.intensityToward(src, fr, dc) * (1 - Math.cos(0.5 * (ts[i + 1] - ts[i]))) * (ps[j + 1] - ps[j]);
      const c = { id: id++, dirs, dc, P, flux, ts: [ts[i], ts[i + 1]], ps: [ps[j], ps[j + 1]] };
      c.dirList = cellDirs(c);
      cells.push(c);
    }
    return { cells, f, thMin, S, fr, basePoint };
  }

  // equal-flux target leaves by recursive splitting
  function targetLeaves(N, weightFn, h0, h1, v0, v1) {
    const dh = 0.4, dv = 0.2;
    const nh = Math.ceil((h1 - h0) / dh), nv = Math.ceil((v1 - v0) / dv);
    const pts = [];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) {
      const h = h0 + (i + 0.5) * dh, v = v0 + (j + 0.5) * dv;
      const w = weightFn(h, v) * Math.cos(v * D2R);
      if (w > 0) pts.push({ h, v, w });
    }
    const leaves = [];
    function rec2(list, n) {
      if (n <= 1 || list.length <= 1) { leaves.push(list); return; }
      let hmin = Infinity, hmax = -Infinity, vmin = Infinity, vmax = -Infinity;
      for (const p of list) { if (p.h < hmin) hmin = p.h; if (p.h > hmax) hmax = p.h; if (p.v < vmin) vmin = p.v; if (p.v > vmax) vmax = p.v; }
      const axis = (hmax - hmin) >= (vmax - vmin) ? 'h' : 'v';
      list.sort((a, b) => axis === 'h' ? a.h - b.h || a.v - b.v : a.v - b.v || a.h - b.h);
      const sum = list.reduce((a, p) => a + p.w, 0);
      let acc = 0, k = 0;
      for (; k < list.length - 1; k++) { acc += list[k].w; if (acc >= sum / 2) break; }
      k = Math.max(1, Math.min(list.length - 1, k + 1));
      const n1 = Math.max(1, Math.min(n - 1, Math.round(n * acc / sum)));
      rec2(list.slice(0, k), n1); rec2(list.slice(k), n - n1);
    }
    rec2(pts, N);
    return leaves.map((list) => {
      let sw = 0, sh = 0, sv = 0;
      for (const p of list) { sw += p.w; sh += p.w * p.h; sv += p.w * p.v; }
      return { h: sh / sw, v: sv / sw, w: sw };
    });
  }

  function makeFacet(P, S, cells, o, refl, id) {
    const Z = V.madd(P, o, 20000);
    const fq = Geo.facetQuadric(P, S, Z, Infinity);
    let rP = V.dist(S, P), ok = true;
    const pts3 = [];
    for (const d of cells.dirs) {
      const roots = Geo.quadricRay(fq.A, fq.b, P, S, d).filter((x) => x > 1e-6);
      if (!roots.length) { ok = false; break; }
      const t = roots.reduce((m, x) => Math.abs(x - rP) < Math.abs(m - rP) ? x : m, roots[0]);
      pts3.push(V.madd(S, d, t));
    }
    if (!ok) return null;
    return {
      type: 'facet', id: 'A' + id, group: 'A', P, S0: S.slice(), Z, flat: false, di: Infinity,
      clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
    };
  }

  // Strict envelope fit: shrink clip polygon toward P if any outline vertex leaves the envelope.
  function fitEnvelope(surfaces, env) {
    for (const s of surfaces) {
      const P = s.P;
      let scaled = 1;
      for (let it = 0; it < 40; it++) {
        const C = Geo.compile([s]);
        const polys = Geo.outline(C, 0);
        let bad = false;
        for (const poly of polys) for (const p of poly) if (!Geo.envInside(env, p, -2e-5)) { bad = true; break; }
        if (!bad) break;
        scaled *= 0.97;
        s.clip.pts3 = s.clip.pts3.map((q) => [P[0] + (q[0] - P[0]) * scaled, P[1] + (q[1] - P[1]) * scaled, P[2] + (q[2] - P[2]) * scaled]);
        if (scaled < 0.4) break;
      }
    }
  }

  RF.Solvers.register({
    id: 'hl-solver', name: 'US low beam solver', version: '0.2', modes: ['paint', 'stamps'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve(input, s, tools) {
      const src = input.source, S = src.pos.slice();
      const refl = input.limits.reflectivity;
      const vCut = -0.12;
      const grid = buildCells(input);
      const cells = grid.cells;
      const maxF = input.limits.maxFacets;
      // Drop one low-value back cell; split two rim cells into a main L-shaped facet plus a tiny
      // precision patch (right-hand 0.5U step and 1.5U fill).  Three more small patches in the unused
      // back azimuth provide faint upper-air glow for the US LB2V upper test points.
      const dropId = 95;
      const patchDefs = [
        { srcId: 0, h: 2.0, v: 0.5, dth: 6.5, dph: 6.5 },
        { srcId: 12, h: 2.0, v: 1.5, dth: 4.2, dph: 4.2 },
        { srcId: 1, h: -4.0, v: 2.0, dth: 4.0, dph: 4.0 },
        { srcId: 23, h: -8.0, v: 4.0, dth: 5.0, dph: 6.0 },
        { srcId: 13, h: 8.0, v: 4.0, dth: 5.0, dph: 6.0 },
      ];
      const mainCells = cells.filter((c) => c.id !== dropId);
      const wt = (h, v) => {
        if (v > vCut || v < -3.95 || Math.abs(h) > 22.5) return 0;
        let w = 0.55;
        w += 0.75 * Math.exp(-(((v - (vCut - 0.55)) / 0.75) ** 2));
        w += 0.35 * Math.exp(-((h / 7) ** 2) - (((v - (vCut - 0.35)) / 0.5) ** 2));
        w *= 1 / (1 + Math.max(0, Math.abs(h) - 10) ** 2 / 60);
        w += 1.05 * Math.exp(-(((h - 2.3) / 2.5) ** 2) - (((v + 1.15) / 0.8) ** 2));
        w *= 1 - 0.42 * Math.exp(-(((h + 4.2) / 2.4) ** 2) - (((v + 0.8) / 1.1) ** 2));
        if (v < -2.2) w *= 0.45 + 0.55 * Math.exp(-(((v + 2.2) / 0.8) ** 2));
        if (w < 0) w = 0;
        return w;
      };
      const leaves = targetLeaves(mainCells.length, wt, -22, 22, -3.95, vCut);
      const srcPts = sourceSamples(src);
      const info = mainCells.map((c) => ({ c }));
      const ext0 = new Map();
      for (const it of info) {
        const P = it.c.P;
        const e = exactExtents(P, S, dirHV(0, -1), srcPts, it.c.dirList);
        ext0.set(it.c.id, e.vmax - (-1));
      }
      info.sort((a, b) => ext0.get(a.c.id) - ext0.get(b.c.id) || a.c.id - b.c.id);
      const ls = leaves.slice().sort((a, b) => b.v - a.v || a.h - b.h);
      const topLimit = (h) => vCut + 0.55 - 0.0 * Math.exp(-(((h + 2.5) / 0.7) ** 2));
      const aims = new Map();
      const n = Math.min(info.length, ls.length);
      for (let k = 0; k < n; k++) {
        const c = info[k].c, leaf = ls[k];
        let h = clamp(leaf.h, -24, 24);
        let v = leaf.v;
        const top = topLimit(h);
        let o = dirHV(h, v);
        let ext = exactExtents(c.P, S, o, srcPts, c.dirList);
        let guard = 0;
        while (ext.vmax > top && guard++ < 40) {
          v -= (ext.vmax - top) * 0.98 + 0.002;
          o = dirHV(h, v);
          ext = exactExtents(c.P, S, o, srcPts, c.dirList);
        }
        aims.set(c.id, { o, h, v, ext });
      }
      for (const c of mainCells) if (!aims.has(c.id)) {
        let v = vCut - 3.0; let o = dirHV(0, v);
        let ext = exactExtents(c.P, S, o, srcPts, c.dirList);
        let guard = 0;
        while (ext.vmax > vCut + 0.25 && guard++ < 40) { v -= (ext.vmax - (vCut + 0.25)) * 0.98 + 0.002; o = dirHV(0, v); ext = exactExtents(c.P, S, o, srcPts, c.dirList); }
        aims.set(c.id, { o, h: 0, v, ext });
      }
      const surfaces = [];
      const dirTP = (t, p) => [Math.cos(t), Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p)];
      const mkPatchDirs = (t0, p0, dthDeg, dphDeg) => {
        const dth = dthDeg * D2R * 0.5, dph = dphDeg * D2R * 0.5;
        return [dirTP(t0 - dth, p0 - dph), dirTP(t0 - dth, p0 + dph), dirTP(t0 + dth, p0 + dph), dirTP(t0 + dth, p0 - dph)];
      };
      const patchByCell = new Map(patchDefs.map((p) => [p.srcId, p]));
      for (const c of mainCells) {
        if (surfaces.length >= maxF) break;
        const a = aims.get(c.id);
        const pd = patchByCell.get(c.id);
        let cc = c;
        if (pd) {
          // carve a small rectangular corner out of the cell; the removed cone becomes the patch
          const t0 = c.ts[0], t1 = c.ts[1], p0 = c.ps[0], p1 = c.ps[1];
          const dt = pd.dth * D2R, dp = pd.dph * D2R;
          const tt = Math.min(t0 + dt, t1 - 0.5 * (t1 - t0)), pp = Math.min(p0 + dp, p1 - 0.5 * (p1 - p0));
          const dirs = [
            dirTP(tt, p0), dirTP(t1, p0), dirTP(t1, p1), dirTP(t0, p1), dirTP(t0, pp), dirTP(tt, pp),
          ];
          cc = { P: c.P, dirs };
        }
        const srf = makeFacet(c.P, S, cc, a.o, refl, c.id);
        if (srf) {
          // trim the right-foreground facets that overfill the 4D 4R max (LB2V c38); their beams
          // are broad (aimed below 3D), so the left cut-off scan and the upper rows are untouched.
          if (a.v < -3.0 && a.h > 2.0 && a.h < 6.5) {
            const P = c.P, f = 0.42;
            srf.clip.pts3 = srf.clip.pts3.map((q) => [P[0] + (q[0] - P[0]) * f, P[1] + (q[1] - P[1]) * f, P[2] + (q[2] - P[2]) * f]);
          }
          surfaces.push(srf);
        }
      }
      // precision patches at the carved corners
      for (const pd of patchDefs) {
        if (surfaces.length >= maxF) break;
        const c = cells.find((x) => x.id === pd.srcId); if (!c) continue;
        const dt = pd.dth * D2R, dp = pd.dph * D2R;
        const tt = Math.min(c.ts[0] + dt, c.ts[1] - 0.5 * (c.ts[1] - c.ts[0]));
        const pp = Math.min(c.ps[0] + dp, c.ps[1] - 0.5 * (c.ps[1] - c.ps[0]));
        const tmid = 0.5 * (c.ts[0] + tt), pmid = 0.5 * (c.ps[0] + pp);
        const dmid = dirTP(tmid, pmid);
        const P = grid.basePoint(dmid, grid.f);
        if (!P) continue;
        const dirs = mkPatchDirs(tmid, pmid, pd.dth, pd.dph);
        const srf = makeFacet(P, S, { P, dirs }, dirHV(pd.h, pd.v), refl, 'G' + pd.srcId);
        if (srf) surfaces.push(srf);
      }
      // Absorbing visor: catches the lamp's direct (un-reflected) rays above ~9 deg forward,
      // which otherwise light the 10U-90U boundary zone; it sits outside all source-to-reflector
      // paths and outside the low-beam cone.
      const vz = S[2] + 3.5, vx0 = S[0] + 9.5, vx1 = S[0] + 26, vy = 12, vyc = S[1];
      surfaces.push({
        type: 'plane', id: 'Svis', group: 'A', P: [0.5 * (vx0 + vx1), vyc, vz], n: [0, 0, 1],
        clip: { kind: 'poly', pts3: [[vx0, vyc - vy, vz], [vx1, vyc - vy, vz], [vx1, vyc + vy, vz], [vx0, vyc + vy, vz]] },
        optics: { interaction: 'absorb', twoSided: true },
      });
      fitEnvelope(surfaces, input.envelope);      return {
        surfaces, intent: [],
        notes: [
          'paraboloid f=' + grid.f.toFixed(2) + ' thMin=' + (grid.thMin * R2D).toFixed(1) + ' cells=' + mainCells.length + ' placed=' + surfaces.length,
          'leaves=' + leaves.length + ' patches=' + surfaces.filter(q=>q.group!=='A').length + ' vCut=' + vCut,
        ],
      };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
