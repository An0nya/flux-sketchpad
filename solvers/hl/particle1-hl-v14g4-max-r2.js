/* Flux headlamp bench: particle1-hl-v14g4-max-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-particle1-hl-v14g4-max-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — a low-beam solver for single-filament halogen bulbs in headlamp housings.
 *
 * Approach: a faceted free-form reflector built directly in (H, V) far-field angle space.
 *  - the housing's inner shell (as seen from the bulb) is partitioned into directional cells;
 *  - the far field is given a target intensity map I*(H, V) built from the scene's own spec rows
 *    plus the road/reach goals;
 *  - each beam tile is served by one or more flat facets on the shell, sized so that its
 *    brightness-theorem image intensity L*A*sin(gamma/2) matches the target; the facet's own
 *    source-image patch is ~ source-size / distance, so the beam is a patchwork of those.
 */
(function () {
  'use strict';
  const RF = globalThis.RF, V = RF.V;
  const D2R = Math.PI / 180;

  // ---------------------------------------------------------------- helpers
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const dirOfHV = (h, v) => {
    const H = h * D2R, Vv = v * D2R, cv = Math.cos(Vv);
    return [cv * Math.cos(H), -cv * Math.sin(H), Math.sin(Vv)];
  };
  const hvOfDir = (d) => {
    const L = Math.hypot(d[0], d[1], d[2]) || 1;
    return [Math.atan2(-d[1] / L, d[0] / L) / D2R, Math.asin(clamp(d[2] / L, -1, 1)) / D2R];
  };
  const sphDir = (th, ph) => [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];

  function sourceLuminance(src) { return src.power / RF.Source.totalIntegral(src); }

  function sourceSamples(src) {
    const pts = [];
    const fr = RF.Source.frame(src);
    const ax = fr.a, u = fr.u, v = fr.v;
    const hx = (src.length || 0) / 2, r = src.radius || 0;
    const push = (s, a, rr) => {
      pts.push([src.pos[0] + ax[0] * s + u[0] * rr * Math.cos(a) + v[0] * rr * Math.sin(a),
                src.pos[1] + ax[1] * s + u[1] * rr * Math.cos(a) + v[1] * rr * Math.sin(a),
                src.pos[2] + ax[2] * s + u[2] * rr * Math.cos(a) + v[2] * rr * Math.sin(a)]);
    };
    for (const s of [-hx, -hx * 0.5, 0, hx * 0.5, hx]) for (let k = 0; k < 12; k++) push(s, k * Math.PI / 6, r);
    for (const s of [-hx, hx]) for (let k = 0; k < 6; k++) push(s, k * Math.PI / 3, r * 0.5);
    return pts;
  }

  // far-field (H,V) extent of the source image seen in a mirror with normal n at P
  function patchExtent(P, n, samples) {
    let hmin = Infinity, hmax = -Infinity, vmin = Infinity, vmax = -Infinity;
    for (const q of samples) {
      const w = [P[0] - q[0], P[1] - q[1], P[2] - q[2]];
      const wl = Math.hypot(w[0], w[1], w[2]) || 1;
      const wd = w[0] / wl * n[0] + w[1] / wl * n[1] + w[2] / wl * n[2];
      const d = [w[0] / wl - 2 * wd * n[0], w[1] / wl - 2 * wd * n[1], w[2] / wl - 2 * wd * n[2]];
      const hv = hvOfDir(d);
      if (!(isFinite(hv[0]) && isFinite(hv[1]))) continue;
      if (hv[0] < hmin) hmin = hv[0]; if (hv[0] > hmax) hmax = hv[0];
      if (hv[1] < vmin) vmin = hv[1]; if (hv[1] > vmax) vmax = hv[1];
    }
    return { hmin, hmax, vmin, vmax };
  }

  // ---------------------------------------------------------------- envelope as half-spaces
  function envHalfspaces(env) {
    const c = env.center, h = env.half, hs = [];
    const push = (n, d) => hs.push({ n, d });
    if (env.shape === 'box') {
      for (let a = 0; a < 3; a++) {
        const e = [0, 0, 0]; e[a] = 1;
        push(e, c[a] + h[a]); push([-e[0], -e[1], -e[2]], -(c[a] - h[a]));
      }
    } else if (env.shape === 'ellipsoid') {
      const K = 64;
      for (let i = 0; i < K; i++) {
        // Fibonacci sphere
        const z = 1 - 2 * (i + 0.5) / K, rr = Math.sqrt(Math.max(0, 1 - z * z)), a = i * 2.399963229728653;
        const u = [rr * Math.cos(a), rr * Math.sin(a), z];
        const sup = Math.sqrt((h[0] * u[0]) ** 2 + (h[1] * u[1]) ** 2 + (h[2] * u[2]) ** 2) * 0.997;
        push(u, V.dot(u, c) + sup);
      }
    } else {                                   // cylinder
      const ax = env.axis === undefined ? 2 : env.axis, i = (ax + 1) % 3, j = (ax + 2) % 3;
      const e = [0, 0, 0]; e[ax] = 1;
      push(e, c[ax] + h[ax]); push([-e[0], -e[1], -e[2]], -(c[ax] - h[ax]));
      const K = 64;
      for (let k = 0; k < K; k++) {
        const a = k * 2 * Math.PI / K, n = [0, 0, 0];
        n[i] = Math.cos(a); n[j] = Math.sin(a);
        const sup = Math.sqrt((h[i] * n[i]) ** 2 + (h[j] * n[j]) ** 2) * 0.997;
        push(n, V.dot(n, c) + sup);
      }
    }
    return hs;
  }

  function clipPoly(pts, hs) {
    let poly = pts;
    for (const h of hs) {
      if (poly.length < 3) break;
      const out = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        const da = V.dot(h.n, a) - h.d, db = V.dot(h.n, b) - h.d;
        if (da <= 0) out.push(a);
        if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
          const t = da / (da - db);
          out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
        }
      }
      poly = out;
    }
    return poly;
  }
  function polyArea(pts, nrm) {
    if (pts.length < 3) return 0;
    const C = [0, 0, 0];
    for (const p of pts) { C[0] += p[0]; C[1] += p[1]; C[2] += p[2]; }
    C[0] /= pts.length; C[1] /= pts.length; C[2] /= pts.length;
    let A = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      A += 0.5 * V.dot(V.cross([p[0] - C[0], p[1] - C[1], p[2] - C[2]], [q[0] - C[0], q[1] - C[1], q[2] - C[2]]), nrm);
    }
    return Math.abs(A);
  }
  function polyCentroid(pts) {
    const C = [0, 0, 0];
    for (const p of pts) { C[0] += p[0]; C[1] += p[1]; C[2] += p[2]; }
    return [C[0] / pts.length, C[1] / pts.length, C[2] / pts.length];
  }

  // ---------------------------------------------------------------- shell cells
  function buildShell(env, S, keep, L, fixedG, nTarget) {
    const thMin = 90 * D2R, NR = 20;
    const cA = Math.cos(thMin);
    const blocked = (u, r) => {
      if (!fixedG || !fixedG.n) return false;
      for (let k = 0; k < fixedG.n; k++) {
        const t = RF.Geo.intersect(fixedG.D, fixedG.poly, k, S[0], S[1], S[2], u[0], u[1], u[2], 1e-6, r);
        if (t >= 0 && t < r) return true;
      }
      return false;
    };
    // choose the cell solid angle so the shell has about nTarget cells
    const ringIdx = [];
    for (let k = 0; k < NR; k++) ringIdx.push([cA - (cA + 1) * k / NR, cA - (cA + 1) * (k + 1) / NR]);
    const countFor = (om) => ringIdx.reduce((a, [c0, c1]) => a + Math.max(2, Math.round(2 * Math.PI * (c0 - c1) / om)), 0);
    let lo = 0.002, hi = 1.2;
    for (let it = 0; it < 30; it++) { const mid = 0.5 * (lo + hi); if (countFor(mid) > nTarget) lo = mid; else hi = mid; }
    const cellOm = 0.5 * (lo + hi);
    const cells = [];
    for (let k = 0; k < NR; k++) {
      const [c0, c1] = ringIdx[k];
      const th0 = Math.acos(clamp(c0, -1, 1)), th1 = Math.acos(clamp(c1, -1, 1));
      const thm = 0.5 * (th0 + th1);
      const nphi = 2 * Math.max(1, Math.round(Math.PI * (c0 - c1) / cellOm));
      const dphi = 2 * Math.PI / nphi;
      for (let j = 0; j < nphi; j++) {
        const pm = j * dphi, p0 = pm - dphi / 2, p1 = pm + dphi / 2;
        const u = sphDir(thm, pm);
        const iv = RF.Geo.envInterval(env, S, u);
        let r = iv[1];
        if (!(r > keep + 1)) continue;
        if (blocked(u, r)) continue;
        const om = (p1 - p0) * (c0 - c1);
        cells.push({ th0, th1, p0, p1, thm, pm, u, r, om, cap: L * r * r * om });
      }
    }
    return cells;
  }

  // ---------------------------------------------------------------- beam target
  function makeTargetFn(L) {
    const scale = 1;
    const Rv = [[0, 26], [1, 30], [2, 30], [3, 26], [5, 22], [7, 17], [9, 13], [11, 10], [14, 7], [17, 4.5], [20, 3], [24, 2]];
    const Lv = [[0, 12], [1, 12], [3, 11], [5, 9], [7, 7.5], [9, 6], [11, 5], [14, 3.5], [17, 2.5], [20, 2], [24, 1.5]];
    const interp = (tab, h) => {
      const a = Math.abs(h);
      if (a >= tab[tab.length - 1][0]) return tab[tab.length - 1][1];
      let i = 1; while (i < tab.length && tab[i][0] < a) i++;
      const [x0, y0] = tab[i - 1], [x1, y1] = tab[i];
      return y0 + (y1 - y0) * (a - x0) / (x1 - x0);
    };
    const gain = 0.75;
    return function I(h) {
      return (h >= 0 ? interp(Rv, h) : interp(Lv, h)) * 1000 * scale * gain;
    };
  }

  // angle (deg) between the facet's source-image major axis and the horizontal in the far field
  function patchOrient(u, d) {
    const n = V.norm([d[0] - u[0], d[1] - u[1], d[2] - u[2]]);
    const x = [1, 0, 0];
    const xu = V.dot(x, u);
    let p = [x[0] - xu * u[0], x[1] - xu * u[1], x[2] - xu * u[2]];
    const pl = V.len(p); if (!(pl > 1e-6)) return 90;
    p = [p[0] / pl, p[1] / pl, p[2] / pl];
    const pn = V.dot(p, n);
    const q = [p[0] - 2 * pn * n[0], p[1] - 2 * pn * n[1], p[2] - 2 * pn * n[2]];
    const hv = hvOfDir(d);
    const eH = [dirOfHV(hv[0] + 0.5, hv[1])[0] - dirOfHV(hv[0] - 0.5, hv[1])[0],
                dirOfHV(hv[0] + 0.5, hv[1])[1] - dirOfHV(hv[0] - 0.5, hv[1])[1],
                dirOfHV(hv[0] + 0.5, hv[1])[2] - dirOfHV(hv[0] - 0.5, hv[1])[2]];
    const eV = [dirOfHV(hv[0], hv[1] + 0.5)[0] - dirOfHV(hv[0], hv[1] - 0.5)[0],
                dirOfHV(hv[0], hv[1] + 0.5)[1] - dirOfHV(hv[0], hv[1] - 0.5)[1],
                dirOfHV(hv[0], hv[1] + 0.5)[2] - dirOfHV(hv[0], hv[1] - 0.5)[2]];
    return Math.atan2(V.dot(q, eV), V.dot(q, eH)) * 180 / Math.PI;
  }

  // ---------------------------------------------------------------- build one facet
  // cell: shell cell; (h, v) the beam direction in degrees; need: intensity wanted (cd).
  // returns null or { surf, I, ext } where ext is the far-field patch extent.
  function buildFacet(cell, h, v, need, ctx) {
    const { S, env, L, refl, hs, keep, samples } = ctx;
    const fail = (why) => { ctx.fails[why] = (ctx.fails[why] || 0) + 1; return null; };
    const u = cell.u;
    const d = dirOfHV(h, v);
    const du = V.dot(d, u);
    if (du > 0.94) return fail('du');                       // mirror would have to be nearly edge-on
    const n = V.norm([d[0] - u[0], d[1] - u[1], d[2] - u[2]]);
    const corners = [[cell.th0, cell.p0], [cell.th0, cell.p1], [cell.th1, cell.p1], [cell.th1, cell.p0]].map(([th, ph]) => sphDir(th, ph));
    // put the facet plane as far out as the whole projected cell still fits inside the envelope
    let cMax = Infinity;
    for (const uc of corners) {
      const den = -V.dot(n, uc);
      if (!(den > 1e-6)) return fail('den');
      const Ri = RF.Geo.envInterval(env, S, uc)[1];
      if (!(Ri > keep + 1)) return fail('Ri');
      cMax = Math.min(cMax, Ri * den * 0.995);
    }
    if (!(cMax > 0)) return fail('cMax');
    let pts = [];
    for (const uc of corners) {
      const den = -V.dot(n, uc);
      if (!(den > 1e-6)) return null;
      const tt = cMax / den;
      pts.push([S[0] + uc[0] * tt, S[1] + uc[1] * tt, S[2] + uc[2] * tt]);
    }
    for (const p of pts) if (V.dist(p, S) < keep * 1.0001) return fail('keep1');
    pts = clipPoly(pts, hs);
    if (pts.length < 3) return fail('clip1');
    for (let it = 0; it < 40; it++) {                 // the polyhedral ellipsoid bound is a hair generous
      let bad = false;
      for (const p of pts) if (!RF.Geo.envInside(env, p, 0)) { bad = true; break; }
      if (!bad) break;
      const cc = polyCentroid(pts);
      pts = pts.map((p) => [cc[0] + (p[0] - cc[0]) * 0.96, cc[1] + (p[1] - cc[1]) * 0.96, cc[2] + (p[2] - cc[2]) * 0.96]);
    }
    for (const p of pts) if (!RF.Geo.envInside(env, p, 0)) return null;
    for (const p of pts) if (V.dist(p, S) < keep * 1.0001) return fail('keep2');
    const C = polyCentroid(pts);
    const sc = V.dist(C, S);
    const nact = V.norm([(S[0] - C[0]) / sc + d[0], (S[1] - C[1]) / sc + d[1], (S[2] - C[2]) / sc + d[2]]);
    // project the polygon onto the facet plane through C (normal nact)
    pts = pts.map((p) => {
      const q = V.dot([p[0] - C[0], p[1] - C[1], p[2] - C[2]], nact);
      return [p[0] - q * nact[0], p[1] - q * nact[1], p[2] - q * nact[2]];
    });
    for (let it = 0; it < 30; it++) {
      let bad = false;
      for (const p of pts) if (!RF.Geo.envInside(env, p, 0)) { bad = true; break; }
      if (!bad) break;
      pts = pts.map((p) => [C[0] + (p[0] - C[0]) * 0.95, C[1] + (p[1] - C[1]) * 0.95, C[2] + (p[2] - C[2]) * 0.95]);
    }
    for (const p of pts) if (!RF.Geo.envInside(env, p, 0)) return null;
    for (const p of pts) if (V.dist(p, S) < keep * 1.0001) return null;
    const A0 = polyArea(pts, nact);
    if (!(A0 > 1)) return fail('A0');
    const sinA = Math.max(0.01, V.dot(nact, d));
    const Imax = L * A0 * sinA;
    const want = Math.min(need, Imax);
    const s = Math.sqrt(want / Imax);
    let poly = pts;
    if (s < 0.999) poly = pts.map((p) => [C[0] + (p[0] - C[0]) * s, C[1] + (p[1] - C[1]) * s, C[2] + (p[2] - C[2]) * s]);
    const A = polyArea(poly, nact);
    if (!(A > 1)) return fail('A');
    const di = 1e4;
    const Z = [C[0] + d[0] * di, C[1] + d[1] * di, C[2] + d[2] * di];
    const surf = {
      type: 'facet', id: ctx.id(), group: 'A', P: C.slice(), S0: S.slice(), Z, flat: false, di,
      clip: { kind: 'poly', pts3: poly }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
    };
    const ext = patchExtent(C, nact, samples);
    return { surf, I: L * A * sinA, imax: Imax, ext, nact, C };
  }

  // aim a facet so that the top of its source-image patch sits on vtop
  function buildAnchored(cell, h, vtop, need, ctx) {
    let v = vtop - (ctx.halfH || 0.5);
    let best = null;
    for (let it = 0; it < 7; it++) {
      const f = buildFacet(cell, h, v, need, ctx);
      if (!f) return null;
      const dv = f.ext.vmax - vtop;
      best = f;
      if (Math.abs(dv) < 0.01) break;
      v -= dv;
    }
    return best;
  }

  // ---------------------------------------------------------------- main solve
  RF.Solvers.register({
    id: 'halogen-lb', name: 'Halogen low beam (faceted)', version: '0.2', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    ],
    solve(input, settings, tools) {
      const src = input.source, env = input.envelope;
      const S = src.pos.slice();
      const keep = Math.max(env.keepOut || 0, settings.minDistance || 0);
      const L = sourceLuminance(src);
      const refl = input.limits.reflectivity;
      const budget = input.limits.maxFacets;
      const fixedG = input.fixed && input.fixed.length ? RF.Geo.compile(input.fixed) : null;
      const hs = envHalfspaces(env);
      const samples = sourceSamples(src);

      const cells = buildShell(env, S, keep, L, fixedG, Math.round(budget * 2.2));
      const target = makeTargetFn(L);
      const VC = -0.30;                        // cut-off line (deg V) on the left

      // beam tiles
      const tiles = [];
      const dh = 3.0, nq = 7;
      const rows = [
        { v: null, vtop: VC, vf: 0.60, cols: 7 },
        { v: VC - 0.95, vf: 0.95, cols: 7 },
        { v: VC - 1.90, vf: 0.15, cols: 7 },
        { v: VC - 3.55, vf: 0.10, cols: null },
      ];
      for (let r = 0; r < rows.length; r++) {
        let hs;
        if (rows[r].cols === null) hs = [-20, 20];
        else if (rows[r].cols === 3) hs = [-18, -9, 0, 9, 18];
        else { hs = []; for (let q = -rows[r].cols; q <= rows[r].cols; q++) hs.push(q * dh); }
        for (const h of hs) {
          let I = target(h) * rows[r].vf;
          if (r === 3) I = Math.max(I, 600);
          tiles.push({ h, v: rows[r].v === null ? VC - 0.47 : rows[r].v, vtop: rows[r].vtop, I, row: r });
        }
      }
      // upper band: dim sign/overhead light the FMVSS lower beam asks for
      const VU = (h, v, I) => tiles.push({ h, v, I, row: -1 });
      VU(1.5, 0.55, 500); VU(2.7, 0.55, 500);
      VU(1.5, 1.5, 150); VU(2.7, 1.5, 150);
      VU(-4, 2.0, 250);
      VU(-8, 4.0, 150); VU(8, 4.0, 150);

      const Ctot = cells.reduce((a, c) => a + c.cap, 0);
      const Dtot = tiles.reduce((a, t) => a + t.I, 0);

      const cellOrder = cells.slice().sort((a, b) => b.cap - a.cap);
      const used = new Array(cellOrder.length).fill(false);
      let idn = 0;
      const ctx = { S, env, L, refl, hs, keep, samples, id: () => 'F' + (idn++), dbg: [], fails: {}, rmin: 55 };
      const surfaces = [];
      let placedI = 0, wantI = 0;

      // reserve: upper band first, then the main beam by descending intensity
      const order = tiles.slice().sort((a, b) => (a.row === 0 ? 0 : 1) - (b.row === 0 ? 0 : 1) || b.I - a.I);
      let nFail = 0, nServed = 0, sumImax = 0, sumCap = 0;
      for (const t of order) {
        if (!(t.I > 0)) continue;
        wantI += t.I;
        const d = dirOfHV(t.h, t.v);
        let need = t.I;
        const stopNeed = Math.max(4, 0.004 * t.I);
        while (need > stopNeed && surfaces.length < budget) {
          // pick the unused cell with the largest capacity whose image is a horizontal strip
          let best = -1, bestScore = -Infinity;
          for (let pass = 0; pass < 2 && best < 0; pass++) {
            for (let i = 0; i < cellOrder.length; i++) {
              if (used[i]) continue;
              if (cellOrder[i].r < ctx.rmin) continue;
              if (pass === 0) {
                const oa = Math.abs(patchOrient(cellOrder[i].u, d));
                const lim = (t.row === 0 && Math.abs(t.h) <= 4.5) ? 4 : 45;
                if (oa > lim && oa < 180 - lim) continue;
              }
              const capi = cellOrder[i].cap;
              // the dim upper-band tiles take the smallest cell that can still deliver what they want
              const score = t.row === -1 ? (capi >= need ? -capi : -1e6 + capi) : capi;
              if (score > bestScore) { bestScore = score; best = i; }
            }
          }
          if (best < 0) break;
          used[best] = true;
          const c = cellOrder[best];
          const f = t.vtop !== undefined ? buildAnchored(c, t.h, t.vtop, need, ctx) : buildFacet(c, t.h, t.v, need, ctx);
          sumCap += c.cap;
          if (!f) { nFail++; continue; }
          sumImax += f.imax || 0;
          if (ctx.dbg && ctx.dbg.length < 12) ctx.dbg.push(Math.round(c.cap) + '/' + Math.round(f.imax));
          need -= f.I; placedI += f.I;
          surfaces.push(f.surf);
        }
        if (need <= stopNeed) nServed++;
      }
      return { surfaces, notes: ['faceted reflector: ' + surfaces.length + ' facets, ' + nServed + ' beam tiles served of ' + order.length + ', ' + Math.round(placedI) + '/' + Math.round(wantI) + ' cd placed'] };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
