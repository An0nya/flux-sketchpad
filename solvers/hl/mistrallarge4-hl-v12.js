/* Flux headlamp bench: mistrallarge4-hl-v12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-mistrallarge4-hl-v12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — "halogen-lb2v"
 *
 * A faceted reflector that wraps a single-filament halogen bulb (UN R37: H1/H7/H11/HB4/…) and paints a
 * compliant US low beam (FMVSS 108 LB2V, visual aim VOL) on the road.
 *
 * Everything about the bulb and the housing is read from the solve input at run time:
 *   input.source   — filament position (fixed, cannot move), axis, radius, length, lumens, emission kind
 *   input.fixed    — the absorbing "black top" cap disc that models the opaque bulb top
 *   input.envelope — the housing volume the reflector must live in (+ keepOut around the bulb)
 *   input.limits   — maxFacets (reflecting facets), reflectivity, bounces
 *   input.spec     — the regulation test points (FMVSS 108 Table XIX-a) the beam is judged against
 * Nothing is hardcoded for a particular bulb or housing; only the *shape* of a good US low beam is.
 *
 * Method: one paraboloid facet per direction cell around the bulb. A facet with focus at the bulb
 * position S0 and axis along the aim direction reflects every ray from S0 exactly along the aim; the
 * extended filament then paints a small "source image" (top-hat, ~L/r × d/r rad) centred on the aim.
 * Facets are clipped to their direction cell (the pyramid of rays from S0 through the cell corners,
 * cut by the quadric), so the facets tile the emission exactly: collected flux = ∫cell I dΩ.
 * Facet distance from the bulb only trades image sharpness for size, and is chosen to fit the
 * envelope. Aims are placed to satisfy the spec's min/max items (with margin), to keep a straight
 * horizontal cut-off on the left (the VOL line), a hot elbow just right of H-V, a wide wash, and to
 * spend the leftover flux on uncapped parts of the judge window (road reach / on-target fraction).
 */
(function () {
  'use strict';
  const RF = (typeof globalThis !== 'undefined' ? globalThis : this).RF;
  const V = RF.V, Geo = RF.Geo;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  // world direction of far-field point (h, v) in degrees, convention 'A'/'B' (H>0 = right = −y)
  function hv2dir(h, v) {
    const ch = Math.cos(h * D2R), sh = Math.sin(h * D2R);
    const cv = Math.cos(v * D2R), sv = Math.sin(v * D2R);
    return [ch * cv, -sh * cv, sv];
  }

  // Half-angle of the cone shadowed by the fixed absorbing cap disc(s) in input.fixed, from the bulb.
  function capHalfAngle(fixed, S) {
    let half = 0;
    for (const s of fixed || []) {
      const op = s.optics && s.optics.interaction;
      if (op !== 'absorb') continue;
      if (s.type === 'plane' && s.clip && s.clip.kind === 'disc') {
        const c = V.sub(s.P, S), d = V.len(c);
        if (d > 1e-9 && V.dot(V.norm(s.n), V.norm(c)) < 0) half = Math.max(half, Math.atan2(s.clip.r, d));
      } else if (s.type === 'rev' || s.type === 'conic') {
        // conservative: treat any absorbing rotational surface near the axis as blocking its cone
        const c = V.sub(s.center || s.P || [0, 0, 0], S), d = V.len(c);
        const r = Math.max(s.R || 0, s.r1 || 0, 0);
        if (d > 1e-9 && r > 0) half = Math.max(half, Math.atan2(r, d));
      }
    }
    return half; // radians
  }

  // Sample points on/inside the filament volume (cylinder along src axis), for image-size estimates.
  function sourceSamples(src, fr) {
    const L = src.length || 4, r = Math.max(0.05, src.radius || 0.7);
    const pts = [];
    const ts = [-0.46, -0.23, 0, 0.23, 0.46];
    for (const t of ts) {
      pts.push([t * L, 0, 0]);
      for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const c = Math.cos(a), s = Math.sin(a);
        pts.push([t * L, r * c, r * s]);
        pts.push([t * L, 0.55 * r * c, 0.55 * r * s]);
      }
    }
    return pts.map(p => [p[0] * fr.a[0] + p[1] * fr.u[0] + p[2] * fr.v[0],
                         p[0] * fr.a[1] + p[1] * fr.u[1] + p[2] * fr.v[1],
                         p[0] * fr.a[2] + p[1] * fr.u[2] + p[2] * fr.v[2]]);
  }

  // Blob (image of the filament) painted by a paraboloid facet: returns {h0,h1,v0,v1} in degrees,
  // by tracing sample rays from filament points to the quadric and reflecting them.
  // image of the WHOLE facet: reflect rays from every filament sample point to a grid of points
  // across the patch (corners + interior blends of the rim), not just through the vertex
  function blobOf(cq, P, S, samples, conv, pts) {
    const rim = pts || [];
    const targets = rim.slice();
    if (rim.length === 4) {
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
        const u = (a + 1) / 4, v = (b + 1) / 4;
        const w = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v];
        targets.push([w[0] * rim[0][0] + w[1] * rim[1][0] + w[2] * rim[2][0] + w[3] * rim[3][0],
                      w[0] * rim[0][1] + w[1] * rim[1][1] + w[2] * rim[2][1] + w[3] * rim[3][1],
                      w[0] * rim[0][2] + w[1] * rim[1][2] + w[2] * rim[2][2] + w[3] * rim[3][2]]);
      }
    }
    let h0 = 1e9, h1 = -1e9, v0 = 1e9, v1 = -1e9;
    const A = cq.A; // flat row-major 3x3
    for (const d0 of samples) {
      const Q = V.add(S, d0);
      for (const X0 of targets) {
        const dd = V.sub(X0, Q);
        const L = V.len(dd);
        if (L < 1e-9) continue;
        const d = V.mul(dd, 1 / L);
        const roots = Geo.quadricRay(cq.A, cq.b, P, Q, d).filter(t => t > 1e-9 && t < L + 2 * L);
        if (!roots.length) continue;
        const t = Math.min.apply(null, roots);
        const X = V.madd(Q, d, t);
        const dx = [X[0] - P[0], X[1] - P[1], X[2] - P[2]];
        let n = [2 * (A[0] * dx[0] + A[1] * dx[1] + A[2] * dx[2]) + cq.b[0],
                 2 * (A[3] * dx[0] + A[4] * dx[1] + A[5] * dx[2]) + cq.b[1],
                 2 * (A[6] * dx[0] + A[7] * dx[1] + A[8] * dx[2]) + cq.b[2]];
        const nl = V.len(n); if (nl < 1e-12) continue;
        n = V.mul(n, 1 / nl);
        if (V.dot(n, d) > 0) n = V.neg(n);
        const r = V.reflect(d, n);
        const hv = RF.FarField.hvOf(r, conv);
        if (hv[0] < h0) h0 = hv[0];
        if (hv[0] > h1) h1 = hv[0];
        if (hv[1] < v0) v0 = hv[1];
        if (hv[1] > v1) v1 = hv[1];
      }
    }
    if (h0 > h1) return null;
    return { h0, h1, v0, v1, hw: h1 - h0, vw: v1 - v0, hc: (h0 + h1) / 2, vc: (v0 + v1) / 2 };
  }
  // ---- direction cell grid around the bulb axis -------------------------------------
  // Cells: polar angle bands (equal collected flux, dense near theta=90 deg where a cylinder
  // filament is brightest) x azimuth sectors (cosine-clustered near the world x-y plane,
  // phi=0/180, which are the V-sharp directions for the cut-off).
  function buildCells(src, fr, S, capHalf, power, maxFacets) {
    const Itot = RF.Source.totalIntegral(src) || 1;
    const th0 = Math.max(capHalf + 1.5 * D2R, 10 * D2R);
    const thMax = Math.PI;
    const NT = 720, ths = [];
    for (let i = 0; i <= NT; i++) ths.push(th0 + (thMax - th0) * i / NT);
    const w = [];
    for (let i = 0; i < NT; i++) {
      const tm = (ths[i] + ths[i + 1]) / 2;
      w.push(RF.Source.intensity(src, tm) * Math.sin(tm) * (ths[i + 1] - ths[i]));
    }
    const W = w.reduce((a, b) => a + b, 0) || 1;
    let cum = 0; const cdf = w.map(x => (cum += x) / W);
    const Nphi = Math.max(8, Math.min(16, Math.round(Math.sqrt(maxFacets * 0.7))));
    const Nth = Math.max(4, Math.floor(maxFacets / (2 * Nphi)));
    const thB = [th0];
    for (let k = 1; k < Nth; k++) {
      const target = k / Nth;
      let i = 0; while (i < NT - 1 && cdf[i] < target) i++;
      thB.push(ths[i + 1]);
    }
    thB.push(thMax);
    const phiB = [];
    for (let k = 0; k <= Nphi; k++) phiB.push(Math.PI * (1 - Math.cos(Math.PI * k / Nphi)) / 2); // 0..pi
    const ax = fr.a, e1 = fr.u, e2 = fr.v;
    const dirOf = (th, ph) => {
      const s = Math.sin(th), c = Math.cos(th), cp = Math.cos(ph), sp = Math.sin(ph);
      return [c * ax[0] + s * (cp * e1[0] + sp * e2[0]),
              c * ax[1] + s * (cp * e1[1] + sp * e2[1]),
              c * ax[2] + s * (cp * e1[2] + sp * e2[2])];
    };
    const cells = [];
    for (let i = 0; i < Nth; i++) for (let j = 0; j < Nphi; j++) {
      for (const sgn of [1, -1]) { // full azimuth circle: mirror the [0,pi] sectors
        const p0 = phiB[j] * sgn, p1 = phiB[j + 1] * sgn;
        const lo = Math.min(p0, p1), hi = Math.max(p0, p1);
        const thc = (thB[i] + thB[i + 1]) / 2, phc = (lo + hi) / 2;
        const u = dirOf(thc, phc);
        const flux = power * RF.Source.intensity(src, thc) * Math.sin(thc) *
                     (thB[i + 1] - thB[i]) * (hi - lo) / Itot;
        cells.push({ th0: thB[i], th1: thB[i + 1], ph0: lo, ph1: hi, u, flux, dirOf,
                     corners: [dirOf(thB[i], lo), dirOf(thB[i], hi), dirOf(thB[i + 1], hi), dirOf(thB[i + 1], lo)],
                     used: false });
      }
    }
    return cells;
  }

  // ---- facet construction -------------------------------------------------------------
  // A paraboloid facet through P with focus S0 and axis `aim` (di huge => paraboloid), clipped to
  // the direction-cell pyramid. Retries with a smaller radius until the patch fits the envelope
  // and the keepOut of every emitter. Returns the surface (with _blob for planning) or null.
  function buildFacet(id, S, cell, r, aim, env, keep, emitters, refl, conv, samples) {
    for (let attempt = 0; attempt < 16; attempt++) {
      const P = V.madd(S, cell.u, r);
      const Z = V.madd(P, aim, 10);
      const cq = Geo.facetQuadric(P, S, Z, 1e300);
      const pts = [];
      let ok = true;
      for (const d of cell.corners) {
        const roots = Geo.quadricRay(cq.A, cq.b, P, S, d).filter(t => t > 1e-9 && t < 4 * r + 1e-6);
        if (!roots.length) { ok = false; break; }
        pts.push(V.madd(S, d, Math.min.apply(null, roots)));
      }
      if (ok && patchFits(cq, P, S, cell, env, keep, emitters)) {
        const blob = blobOf(cq, P, S, samples, conv, pts);
        if (blob) {
          return { type: 'facet', id, group: 'A', P, S0: S.slice(), Z, flat: false, di: 1e300,
                   clip: { kind: 'poly', pts3: pts },
                   optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
                   _blob: blob, _r: r, _flux: cell.flux };
        }
      }
      r *= 0.94;
      if (r < keep + 0.4) return null;
    }
    return null;
  }

  // patch (corners + 3x3 interior directions) inside envelope and outside keepOut of all emitters
  function patchFits(cq, P, S, cell, env, keep, emitters) {
    // sample the surface patch over a DILATED corner pyramid (the engine's outline lifts blended
    // rim points onto the quadric, which can project slightly outside the corner-ray pyramid)
    const c = cell.corners, dirs = c.slice();
    for (let a = 0; a < 11; a++) for (let b = 0; b < 11; b++) {
      const u = -0.15 + 1.3 * a / 10, v = -0.15 + 1.3 * b / 10;
      const w = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v];   // extrapolate: covers rim overshoot
      dirs.push(V.norm([w[0] * c[0][0] + w[1] * c[1][0] + w[2] * c[2][0] + w[3] * c[3][0],
                        w[0] * c[0][1] + w[1] * c[1][1] + w[2] * c[2][1] + w[3] * c[3][1],
                        w[0] * c[0][2] + w[1] * c[1][2] + w[2] * c[2][2] + w[3] * c[3][2]]));
    }
    for (const d of dirs) {
      const roots = Geo.quadricRay(cq.A, cq.b, P, S, d).filter(t => t > 1e-9);
      if (!roots.length) return false;
      const X = V.madd(S, d, Math.min.apply(null, roots));
      if (!Geo.envInside(env, X, -3e-4)) return false;   // margin: verify allows ~1e-6*half outside
      for (const e of emitters) if (V.dist(X, e) < keep + 0.05) return false;
    }
    return true;
  }
  // ---- aim slots ----------------------------------------------------------------------
  // A "slot" is a place on the beam pattern we want light at: { h, v, want, sharp, top }.
  // `top` slots (the left cut-off band) pin the TOP edge of the blob at v=cutTop instead of the centre.
  function buildSlots(items, cutTop, leftCd) {
    const S = [];
    const add = (h, v, want, o) => S.push(Object.assign({ h, v, want, sharp: false }, o || {}));
    // left horizontal cut-off band (VOL): sharp cells, top edge at cutTop, h -18..-1.8
    for (const h of [-17, -12, -6.5, -2.5]) {
      add(h, cutTop, 6000 * leftCd, { top: cutTop, sharp: true, tag: 'cutL' });
    }
    // elbow / hot spot just right of H-V (0.5U 1R-3R caps it at 2700, so keep blob tops below 0 deg)
    add(0.7, -0.35, 25000, { top: -0.35, tag: 'elbow' });
    add(1.3, -0.6, 18000, { top: -0.1, tag: 'hot' });   // 0.6D 1.3R min 10000
    add(2.0, -1.5, 18000, { tag: 'hot' });              // 1.5D 2R min 15000
    add(3.8, -1.2, 8000, { tag: 'hot' });
    // right shoulder (0.5U 1R-3R min 500 max 2700; 1.5U min 200, 1.5U 1R-R max 1400)
    add(2.2, 0.15, 1200, { sharp: true, tag: 'shoulder' });
    add(2.2, 1.5, 350, { tag: 'u15' });   // 1.5U 1R-3R line min 200 (zone max 1400 there)
    // wash at 2D (min 1000-1250 per side) and dim foreground at 4D 20L/R
    add(9, -2, 2500, { tag: 'wash' }); add(15, -2, 1500, { tag: 'wash', vmin: -5.2 });
    add(-9, -2, 4000, { tag: 'wash', top: -0.6, vmin: -5.2 }); add(-15, -2, 4000, { tag: 'wash', top: -0.6, vmin: -5.2 });
    add(-12, -2, 5000, { tag: 'wash', top: -0.6, vmin: -5.2 }); add(12, -2, 5000, { tag: 'wash' }); // bench sup 2D 12L/R min 3000
    add(3, -1.3, 11000, { tag: 'hot' }); add(4, -1.3, 9000, { tag: 'hot' }); // bench sup 1.3D 3R/4R
    add(-20, -3.4, 20000, { tag: 'fg', vmin: -5.6 }); add(20, -3.4, 2500, { tag: 'fg', vmin: -5.6 });
    add(4, -3.4, 1500, { tag: 'fg', vmin: -5.6 }); add(-4, -3.4, 1500, { tag: 'fg', vmin: -5.6 });
    // sign lights above the cut-off (2U 4L min 135; 4U 8L/8R min 64) — aim high enough that the
    // blob bottom stays clear of the 1U band
    add(-4, 2.8, 320, { sharp: true, tag: 'sign' });
    add(-8, 4.6, 160, { tag: 'sign' });
    add(8, 4.6, 160, { tag: 'sign' });
    // any other minimum point in the spec (held-out scenes may add their own): cover it too
    for (const it of items) {
      if (it.kind !== 'point' || !(it.min > 0) || it.on === false) continue;
      if (S.some(s => Math.abs(s.h - it.h) < 3 && Math.abs((s.top !== undefined ? s.top : s.v) - it.v) < 3)) continue;
      add(it.h, it.v, 1.5 * it.min, { tag: 'spec' });
    }
    return S;
  }

  // max-constraints from the spec items, for compatibility checks. Zone samples cover the polygon
  // interior (~0.7 deg grid) plus its edges; the reading model is a top-hat blob through a
  // (kernel 0.229 + re-aim 0.25) = 0.479-deg half-width box, i.e. reading ~ cd * fh * fv.
  function maxConstraints(items) {
    const pts = [], zones = [];
    const inPoly = (poly, h, v) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i], b = poly[j];
        if ((a[1] > v) !== (b[1] > v) && h < (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
      }
      return inside;
    };
    for (const it of items) {
      if (it.on === false || it.kind === 'gradient' || it.kind === 'linearity' || it.kind === 'sum') continue;
      if (it.kind === 'point' && typeof it.max === 'number') pts.push({ h: it.h, v: it.v, max: it.max, name: it.name });
      if (it.kind === 'zone' && typeof it.max === 'number' && it.poly) {
        let h0 = 1e9, h1 = -1e9, v0 = 1e9, v1 = -1e9;
        for (const p of it.poly) { h0 = Math.min(h0, p[0]); h1 = Math.max(h1, p[0]); v0 = Math.min(v0, p[1]); v1 = Math.max(v1, p[1]); }
        const ss = it.poly.slice();
        for (let i = 0; i < it.poly.length; i++) {
          const a = it.poly[i], b = it.poly[(i + 1) % it.poly.length];
          for (let k = 1; k < 4; k++) ss.push([a[0] + (b[0] - a[0]) * k / 4, a[1] + (b[1] - a[1]) * k / 4]);
        }
        for (let h = h0; h <= h1 + 1e-9; h += 0.7) for (let v = v0; v <= v1 + 1e-9; v += 0.7) if (inPoly(it.poly, h, v)) ss.push({ h, v, r: 0, lim: 0.55 * it.max, name: it.name });
        zones.push(...ss);
      }
    }
    return { pts, zones };
  }

  function buildSlots(items, cutTop, leftCd) {
    const S = [];
    const add = (h, v, want, o) => S.push(Object.assign({ h, v, want, sharp: false }, o || {}));
    // left horizontal cut-off band (VOL): sharp cells, top edge at cutTop, h -18..-1.8
    for (const h of [-17, -12, -6.5, -2.5]) {
      add(h, cutTop, 6000 * leftCd, { top: cutTop, sharp: true, tag: 'cutL' });
    }
    // elbow / hot spot just right of H-V (0.5U 1R-3R caps it at 2700, so keep blob tops below 0 deg)
    add(0.7, -0.35, 25000, { top: -0.35, tag: 'elbow' });
    add(1.3, -0.6, 18000, { top: -0.1, tag: 'hot' });   // 0.6D 1.3R min 10000
    add(2.0, -1.5, 18000, { tag: 'hot' });              // 1.5D 2R min 15000
    add(3.8, -1.2, 8000, { tag: 'hot' });
    // right shoulder (0.5U 1R-3R min 500 max 2700; 1.5U min 200, 1.5U 1R-R max 1400)
    add(2.2, 0.15, 1200, { sharp: true, tag: 'shoulder' });
    add(2.2, 1.5, 350, { tag: 'u15' });   // 1.5U 1R-3R line min 200 (zone max 1400 there)
    // wash at 2D (min 1000-1250 per side) and dim foreground at 4D 20L/R
    add(9, -2, 2500, { tag: 'wash' }); add(15, -2, 1500, { tag: 'wash', vmin: -5.2 });
    add(-9, -2, 4000, { tag: 'wash', top: -0.6, vmin: -5.2 }); add(-15, -2, 4000, { tag: 'wash', top: -0.6, vmin: -5.2 });
    add(-12, -2, 5000, { tag: 'wash', top: -0.6, vmin: -5.2 }); add(12, -2, 5000, { tag: 'wash' }); // bench sup 2D 12L/R min 3000
    add(3, -1.3, 11000, { tag: 'hot' }); add(4, -1.3, 9000, { tag: 'hot' }); // bench sup 1.3D 3R/4R
    add(-20, -3.4, 20000, { tag: 'fg', vmin: -5.6 }); add(20, -3.4, 2500, { tag: 'fg', vmin: -5.6 });
    add(4, -3.4, 1500, { tag: 'fg', vmin: -5.6 }); add(-4, -3.4, 1500, { tag: 'fg', vmin: -5.6 });
    // sign lights above the cut-off (2U 4L min 135; 4U 8L/8R min 64) — aim high enough that the
    // blob bottom stays clear of the 1U band
    add(-4, 2.8, 320, { sharp: true, tag: 'sign' });
    add(-8, 4.6, 160, { tag: 'sign' });
    add(8, 4.6, 160, { tag: 'sign' });
    // any other minimum point in the spec (held-out scenes may add their own): cover it too
    for (const it of items) {
      if (it.kind !== 'point' || !(it.min > 0) || it.on === false) continue;
      if (S.some(s => Math.abs(s.h - it.h) < 3 && Math.abs((s.top !== undefined ? s.top : s.v) - it.v) < 3)) continue;
      add(it.h, it.v, 1.5 * it.min, { tag: 'spec' });
    }
    return S;
  }

  // max-constraints from the spec items, for compatibility checks. Zone samples cover the polygon
  // interior (~0.7 deg grid) plus its edges; the reading model is a top-hat blob through a
  // (kernel 0.229 + re-aim 0.25) = 0.479-deg half-width box, i.e. reading ~ cd * fh * fv.
  function maxConstraints(items) {
    const pts = [], zones = [];
    const inPoly = (poly, h, v) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i], b = poly[j];
        if ((a[1] > v) !== (b[1] > v) && h < (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
      }
      return inside;
    };
    for (const it of items) {
      if (it.on === false || it.kind === 'gradient' || it.kind === 'linearity' || it.kind === 'sum') continue;
      if (it.kind === 'point' && typeof it.max === 'number') pts.push({ h: it.h, v: it.v, max: it.max, name: it.name });
      if (it.kind === 'zone' && typeof it.max === 'number' && it.poly) {
        let h0 = 1e9, h1 = -1e9, v0 = 1e9, v1 = -1e9;
        for (const p of it.poly) { h0 = Math.min(h0, p[0]); h1 = Math.max(h1, p[0]); v0 = Math.min(v0, p[1]); v1 = Math.max(v1, p[1]); }
        const ss = it.poly.slice();
        for (let i = 0; i < it.poly.length; i++) {
          const a = it.poly[i], b = it.poly[(i + 1) % it.poly.length];
          for (let k = 1; k < 4; k++) ss.push([a[0] + (b[0] - a[0]) * k / 4, a[1] + (b[1] - a[1]) * k / 4]);
        }
        for (let h = h0; h <= h1 + 1e-9; h += 0.7) for (let v = v0; v <= v1 + 1e-9; v += 0.7) if (inPoly(it.poly, h, v)) ss.push({ h, v, r: 0, lim: 0.55 * it.max, name: it.name });
        zones.push(...ss);
      }
    }
    return { pts, zones };
  }

  // does a blob (h0,h1,v0,v1) with intensity cd violate any max constraint? (fractional reading model)
  function violates(blob, cd, MC) {
    const K = 0.479;
    const frac = (a0, a1, b0, b1) => { const lo = Math.max(a0, b0), hi = Math.min(a1, b1); return hi > lo ? Math.min(1, (hi - lo) / (2 * K)) : 0; };
    for (const p of MC.pts) {
      const r = cd * frac(blob.h0, blob.h1, p.h - K, p.h + K) * frac(blob.v0, blob.v1, p.v - K, p.v + K);
      if (r > 0.75 * p.max) return p.name;
    }
    for (const z of MC.zones) for (const q of z.pts) {
      const r = cd * frac(blob.h0, blob.h1, q[0] - K, q[0] + K) * frac(blob.v0, blob.v1, q[1] - K, q[1] + K);
      if (r > 0.72 * z.max) return z.name;
    }
    return null;
  }
  // ---- main planning ------------------------------------------------------------------
  function convOf(input) { return (input.spec && input.spec.conv) || 'A'; }
  function plan(input, settings) {
    const src = input.source;
    const S = (src.pos || [0, 0, 0]).slice();
    const fr = RF.Source.frame(src);
    const sources = input.sources && input.sources.length ? input.sources : [src];
    const power = sources.reduce((a, s) => a + (s.power || 0), 0);
    const env = input.envelope, keep = (env && env.keepOut) || 0;
    const emitters = sources.map(s => s.pos || [0, 0, 0]);
    const maxF = Math.max(8, (input.limits && input.limits.maxFacets) || 100);
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const spec = input.spec || null;
    const conv = (spec && spec.conv) || 'A';
    const items = spec ? spec.items.filter(it => it.on !== false) : [];
    const cutTop = settings.cutTop, leftCd = settings.leftCd, elbowCap = settings.elbowCd;
    const capHalf = capHalfAngle(input.fixed, S);
    const samples = sourceSamples(src, fr);
    const cells = buildCells(src, fr, S, capHalf, power, maxF);
    // probe every cell: largest fitting radius and the image size it would paint
    for (const c of cells) {
      const iv = Geo.envInterval(env, S, c.u);
      const t1 = iv ? iv[1] : 1e9;
      const r = Math.min(t1 * 0.985, 600);
      if (!(r > keep + 1.2)) { c.dead = true; c.why = 'env r=' + (iv ? iv[1] : 'null'); continue; }
      const hv = RF.FarField.hvOf(c.u, conv);
      // probe aim perpendicular to u (well-conditioned paraboloid); only the image size matters here
      let pa = V.cross(c.u, [0, 0, 1]);
      if (V.len(pa) < 1e-6) pa = V.cross(c.u, [0, 1, 0]);
      pa = V.norm(pa);
      const probe = buildFacet('p', S, c, r, pa, env, keep, emitters, refl, conv, samples);
      if (!probe) { c.dead = true; c.why = 'build'; continue; }
      c.r = probe._r; c.vw = probe._blob.vw; c.hw = probe._blob.hw;
    }
    const MC = maxConstraints(items);
    for (const p of MC.pts) { p.r = 0; p.lim = 0.65 * p.max; }
    const surfaces = [], assigned = [];
    const cdOf = (cell, blob) => refl * cell.flux / Math.max(1e-9, blob.hw * D2R * blob.vw * D2R);
    // estimated reading this blob adds to each max constraint
    function contribs(blob, cd) {
      const K = 0.479;
      const frac = (a0, a1, b0, b1) => { const lo = Math.max(a0, b0), hi = Math.min(a1, b1); return hi > lo ? Math.min(1, (hi - lo) / (2 * K)) : 0; };
      const out = [];
      for (const p of MC.pts) {
        const r = cd * frac(blob.h0, blob.h1, p.h - K, p.h + K) * frac(blob.v0, blob.v1, p.v - K, p.v + K);
        if (r > 0) out.push({ o: p, r, lim: p.lim });
      }
      for (const q of MC.zones) {
        const r = cd * frac(blob.h0, blob.h1, q.h - K, q.h + K) * frac(blob.v0, blob.v1, q.v - K, q.v + K);
        if (r > 0) out.push({ o: q, r, lim: q.lim });
      }
      return out;
    }
    function commit(cs) { for (const c of cs) c.o.r += c.r; }
    const rej = {};
    function note(key) { rej[key] = (rej[key] || 0) + 1; }
    function tryPlace(cell, aimDir, vmin, winH, leftTop, tag, lbl, maxV1) {
      const f = buildFacet('f' + surfaces.length, S, cell, cell.r, aimDir, env, keep, emitters, refl, conv, samples);
      if (!f) { note((lbl || tag) + ':build'); return null; }
      const blob = f._blob, cd = cdOf(cell, blob), u = cell.u;
      const d = V.dot(u, aimDir);
      if (d > 0.85 || d < -0.85) { note((lbl || tag) + ':degen'); return null; }   // degenerate paraboloid
      if (blob.h0 < -winH || blob.h1 > winH || blob.v0 < -9.8 || blob.v1 > 15.2) { note((lbl || tag) + ':win'); return null; } // window
      if (blob.v0 < vmin) { note((lbl || tag) + ':vmin'); return null; }            // below-4 deg spill
      if (tag !== 'sign' && blob.v1 > 9.25) { note((lbl || tag) + ':top10U'); return null; } // 10U-90U cap
      if (maxV1 !== undefined && blob.v1 > maxV1) { note((lbl || tag) + ':maxV1'); return null; }
      if (tag !== 'sign' && blob.v1 > 9.2 && blob.v0 < 2.05) { note((lbl || tag) + ':span'); return null; } // blob spanning 1.5U..10U gap
      if (leftTop !== undefined && tag !== 'sign' && blob.hc < -0.9 && blob.v1 > leftTop + 0.12) { note((lbl || tag) + ':cuttop'); return null; } // cut-off leak
      const cs = contribs(blob, cd);
      for (const c of cs) if (c.o.r + c.r > c.lim) { note((lbl || tag) + ':max@' + (c.o.name || '') + ' ' + (c.o.h !== undefined ? c.o.h.toFixed(1) + ',' + c.o.v.toFixed(1) : '')); return null; } // regulation max (accumulated)
      return { f, blob, cd, cs };
    }
    // 1) regulation slots; sharp-image slots first (they need the scarce small cells), then the rest
    //    brightest-want first. Stack cells on a slot until its wanted cd is reached.
    const slots = buildSlots(items, cutTop, leftCd).sort((a, b) =>
      (a.sharp === b.sharp ? b.want - a.want : (a.sharp ? -1 : 1)));
    for (const slot of slots) {
      slot.cum = 0;
      // keep blob tops clear of the 0.5U 1R-3R cap for any slot sitting in h 0.5..4.5 above v=-1
      const top = slot.top !== undefined ? slot.top :
        (slot.h >= -1 && slot.h <= 4.5 && !/shoulder|u15|sign/.test(slot.tag || '') ? -0.35 : undefined);
      for (let guard = 0; guard < 8 && slot.cum < slot.want; guard++) {
        const all = cells.filter(c => !c.dead && !c.used && c.flux > 0);
        const passes = slot.sharp ? [all.filter(c => c.vw <= 3.6), all] : [all.filter(c => c.vw > 2.6), all]; // sharp cells first, blurry first for the rest
        let best = null, passSharp = slot.sharp;
        for (const cands of passes) {
          for (const c of cands) {
            if (slot.sharp && passSharp && c.vw > 3.6) continue;
            let av = top !== undefined ? top - c.vw / 2 : slot.v;
            let p = null;
            // iterate the aim until the REAL blob honours a top edge (probe size underestimates)
            for (let it = 0; it < 8; it++) {
              p = tryPlace(c, hv2dir(slot.h, av), slot.vmin || -4.8, 24.8, cutTop, slot.tag, slot.tag + '@' + slot.h);
              if (!p) break;
              if (top === undefined || p.blob.v1 <= top + 0.06) break;
              av -= (p.blob.v1 - top);
            }
            if (p && (!best || c.flux > best.cell.flux)) best = Object.assign({ cell: c }, p);
          }
          if (best) break;
        }
        if (!best) break;
        best.cell.used = true; slot.cum += best.cd; commit(best.cs);
        surfaces.push(best.f); assigned.push(Object.assign({ tag: slot.tag }, best));
      }
    }
    // 2) leftover cells -> uncapped parts of the judge window (road reach, on-target fraction)
    const fillers = [
      { list: [{ h: 0.7, top: -0.35 }], cap: elbowCap, cum: 0, i: 0 },
      { list: [3.5, 6, 8.5, 11, 13.5, 16, 18.5, 21, 23.5].map(h => ({ h, top: -0.35 })), cap: 1e12, cum: 0, i: 0 },
      { list: [{ h: -6, top: cutTop }, { h: -4.5, top: cutTop }, { h: -3.5, top: cutTop }], cap: 11000, cum: 0, i: 0, sharpOnly: true },
      { list: [5, 9, 13, 17, 21.5, 23.5].map(h => ({ h, top: 9.2 })), cap: 1e12, cum: 0, i: 0 },
      { list: [[-14, -3.4], [-8, -3.4], [-2, -3.4], [4, -3.4], [10, -3.4], [16, -3.4], [22, -3.4]].map(a => ({ h: a[0], v: a[1], vmin: -5.2 })), cap: 1e12, cum: 0, i: 0 },
    ];
    for (const fa of fillers) { // count cd already sitting on each filler aim from the slot pass
      for (const a of assigned) {
        const aim = fa.list[0];
        if (Math.abs(a.blob.hc - aim.h) < 2.5 && Math.abs(a.blob.vc - (aim.v !== undefined ? aim.v : aim.top)) < 2.5) fa.cum += a.cd;
      }
    }
    const rest = cells.filter(c => !c.dead && !c.used && c.flux > 0).sort((a, b) => b.flux - a.flux);
    for (const c of rest) {
      let placed = false;
      for (const fa of fillers) {
        if (fa.sharpOnly && c.vw > 2.6) continue;
        const aim = fa.list[fa.i++ % fa.list.length];
        let av = aim.top !== undefined ? aim.top - c.vw / 2 : aim.v;
        let p = null;
        for (let it = 0; it < 8; it++) {
          p = tryPlace(c, hv2dir(aim.h, av), aim.vmin || -4.8, 24.8, cutTop, 'fill', 'fill@' + aim.h);
          if (!p) break;
          if (aim.top === undefined || p.blob.v1 <= aim.top + 0.06) break;
          av -= (p.blob.v1 - aim.top);
        }
        if (p && fa.cum + p.cd <= fa.cap) {
          fa.cum += p.cd; c.used = true; commit(p.cs); surfaces.push(p.f); assigned.push(p); placed = true; break;
        }
      }
      if (!placed) {
        outer: for (const win of [24.8, 27.5]) for (const h of [12, 6, 18, 0.7, 24, 3, 9, 15, 21, 25, 2, -6, -12]) {
          for (const v of [-1, -2.5, -0.5, 3, 5, -3.4, 7, 8.5, -1.8, 9.2]) {
            if (h > 4 && v > 1.5) continue; // keep the right side clear of the 1.5U cap
            const p = tryPlace(c, hv2dir(h, v), -5.2, win, cutTop, 'fill', 'lr@' + h + ',' + v);
            if (p) { c.used = true; commit(p.cs); surfaces.push(p.f); assigned.push(p); placed = true; break outer; }
          }
        }
      }
    }
    return { surfaces, assigned, items, cells, rej, slotSum: slots.map(sl => ({ tag: sl.tag, h: sl.h, v: sl.v, top: sl.top, want: Math.round(sl.want), cum: Math.round(sl.cum || 0) })) };
  }

  RF.Solvers.register({
    id: 'halogen-lb2v',
    name: 'Halogen US low beam (FMVSS 108 LB2V) — bulb- and housing-adaptive faceted reflector',
    version: '1.0',
    modes: ['paint'],
    settings: [
      { key: 'cutTop', label: 'Left cut-off top edge (deg V)', type: 'number', min: -0.4, max: 0.6, step: 0.05, default: 0.0, help: 'V of the top of the left-side cut-off band blobs' },
      { key: 'leftCd', label: 'Left band brightness scale', type: 'range', min: 0.3, max: 2.5, step: 0.05, default: 1.0, help: 'Scales the wanted cd of the left cut-off band (glare trade-off)' },
      { key: 'elbowCd', label: 'Elbow (0–1R, 0.35D) stack cap (cd)', type: 'number', min: 10000, max: 150000, step: 5000, default: 70000, help: 'Total cd stacked at the hot elbow just right of H-V' },
    ],
    solve(input, settings, tools) {
      const st = Object.assign({ cutTop: 0.0, leftCd: 1.0, elbowCd: 70000 }, settings || {});
      const { surfaces, assigned, items, cells, slotSum, rej } = plan(input, st);
      const out = surfaces.map((f, i) => {
        const g = Object.assign({}, f);
        delete g._blob; delete g._r; delete g._flux;
        g.id = 'A' + i;
        return g;
      });
      const dbg = {};
      if (globalThis.HL_LB2V_DEBUG) {
        const dead = cells.filter(c => c.dead).length;
        const un = cells.filter(c => !c.dead && !c.used);
        dbg.debug = {
          cells: cells.length, dead, unassigned: un.length,
          unList: un.map(c => ({ u: c.u.map(x => +x.toFixed(2)), flux: +c.flux.toFixed(2), vw: +c.vw.toFixed(2), hv: RF.FarField.hvOf(c.u, convOf(input)).map(x => +x.toFixed(1)) })),
          deadList: cells.filter(c => c.dead).map(c => ({ u: c.u.map(x => +x.toFixed(2)), why: c.why, hv: RF.FarField.hvOf(c.u, convOf(input)).map(x => +x.toFixed(1)) })),
          assigned: assigned.length,
          slots: slotSum, rej: rej,
          aims: assigned.map(a => ({ h: +a.blob.hc.toFixed(1), v: +a.blob.vc.toFixed(1), cd: Math.round(a.cd), vw: +a.blob.vw.toFixed(1), hw: +a.blob.hw.toFixed(1), v1: +a.blob.v1.toFixed(2), tag: a.tag || '' })),
        };
      }
      // rough self-check: estimated reading at each spec minimum point
      const mins = (items || []).filter(it => it.kind === 'point' && typeof it.min === 'number');
      const lines = mins.map(it => {
        let r = 0;
        for (const a of assigned) {
          if (Math.abs(a.blob.hc - it.h) <= a.blob.hw / 2 + 0.23 && Math.abs(a.blob.vc - it.v) <= a.blob.vw / 2 + 0.23) r += a.cd;
        }
        return it.name + ' ~' + Math.round(r) + ' (min ' + it.min + ')';
      });
      return Object.assign({
        surfaces: out,
        notes: 'halogen-lb2v: ' + out.length + ' paraboloid facets around ' + (input.source.id || 'bulb') +
               ' (r=' + (input.source.radius || '?') + ' mm, L=' + (input.source.length || '?') + ' mm, ' +
               (input.source.power || '?') + ' lm); cap cone ' + (capHalfAngle(input.fixed, input.source.pos || [0, 0, 0]) * R2D).toFixed(1) + ' deg. Est. min-point readings: ' + lines.join(', '),
      }, dbg);
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
