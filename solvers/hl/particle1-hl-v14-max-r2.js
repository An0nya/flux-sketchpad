/* Flux headlamp bench: particle1-hl-v14-max-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-particle1-hl-v14-max-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — US low beam (FMVSS 108 LB2V) for a single-filament halogen in a real housing.
 *
 * What it builds
 *   A faceted free-form reflector that fills whatever envelope it is given:
 *     • a paraboloid scaffold whose focus sits on the bulb (so every facet's local normal is close to the
 *       bisector of "source -> facet -> forward", which keeps the facets mutually flush and the beam clean),
 *     • cells on that scaffold laid out in equal-solid-angle rings around the bulb axis, clipped to the
 *       envelope (the rim is found per azimuth, so cylinders, boxes and ellipsoids all get used to the edge),
 *     • one conic facet per cell: an exact ellipsoid imaging the filament to a direction (h, v) in degrees,
 *       i.e. each facet is a small "brush" that paints a ~1-2 deg blob of the beam,
 *     • the (h, v) of every brush comes from a flux-quantile map of the beam target: rings are matched to
 *       rows of the target by integrated flux, azimuths to horizontal quantiles inside the row, so the aim
 *       field is smooth (neighbouring facets aim at neighbouring directions -> no facet sticks out),
 *     • the top row's aims are edge-anchored: each brush's measured half-height is placed so its top sits on
 *       vtop, which is what makes the cut-off (gradient and inclination rows) rather than a blurred wash,
 *     • a handful of wide, dim "glow" facets above the horizon for the US sign points (4U 8L/R, 2U 4L,
 *       1.5U 1R-3R, H 4L/8L), each sized so it cannot break the 0.5U/1U maxima,
 *     • one traced calibration round: the 0.86D 3.5L maximum (the row most at risk on a big or bright lamp)
 *       is read back from the engine and the left-hand side of the beam is scaled to keep it in bounds.
 *
 * Everything the solver needs is here; it registers itself with RF.Solvers.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  if (!RF || !RF.Solvers) return;
  const V = RF.V, D2R = Math.PI / 180, R2D = 180 / Math.PI;

  // ---------------------------------------------------------------- beam target
  // vertical profile: intensity (cd, relative) against elevation in degrees
  const VT = [[-24, 30], [-14, 150], [-10, 400], [-7, 800], [-5, 1600], [-4, 2800], [-3, 5000], [-2.2, 9000],
              [-1.6, 14000], [-1.0, 19000], [-0.4, 16000], [0.0, 7000], [0.2, 1500], [0.8, 250], [2, 80]];
  // horizontal profile against signed h (+ = right of the axis).  US low beams are asymmetric: a hot spot
  // just right of centre, and less on the left (0.86D 3.5L carries a maximum of 12,000 cd).
  const HT = [[-52, 0.06], [-30, 0.12], [-20, 0.18], [-12, 0.24], [-8, 0.3], [-6, 0.34], [-4, 0.45], [-2.5, 0.66],
              [-1, 0.95], [0, 1.0], [1.3, 1.1], [2, 1.15], [3, 1.05], [5, 0.9], [8, 0.7], [12, 0.5], [18, 0.32],
              [24, 0.2], [40, 0.1], [52, 0.06]];
  function interp(T, x) {
    if (x <= T[0][0]) return T[0][1];
    if (x >= T[T.length - 1][0]) return T[T.length - 1][1];
    for (let i = 1; i < T.length; i++) if (x <= T[i][0]) {
      const a = T[i - 1], b = T[i];
      return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
    }
  }
  function targetI(h, v, lscale) {
    let hh = interp(HT, h);
    if (h < 0) {                       // the left-hand near zone is what the 0.86D 3.5L maximum limits;
      const w = Math.max(0, Math.min(1, 1 + h / 12));   // the far left (the IIHS left-edge reach) is not
      hh *= 1 - w * (1 - lscale);                       // scaled, or the oncoming-lane reach collapses
    }
    return interp(VT, v) * hh;
  }

  // ---------------------------------------------------------------- quasi-random sequence + inverse CDF
  function halton(i, b) { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; }
  function makeSampler(hs, vs, dens, mask) {
    const nh = hs.length, nv = vs.length, idx = [], cum = []; let acc = 0;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) {
      if (mask && !mask(vs[j], hs[i])) continue;
      const q = dens[j * nh + i]; if (!(q > 0)) continue;
      acc += q; idx.push(j * nh + i); cum.push(acc);
    }
    return { idx, cum, tot: acc, nh, hs, vs };
  }
  function sampleFrom(S, u) {
    const c = S.cum; if (!c.length) return [0, 0];
    let lo = 0, hi = c.length - 1;
    const x = Math.min(0.999999, Math.max(0, u)) * S.tot;
    while (lo < hi) { const m = (lo + hi) >> 1; if (c[m] < x) lo = m + 1; else hi = m; }
    const k = S.idx[lo], i = k % S.nh, j = (k - i) / S.nh;
    return [S.hs[i], S.vs[j]];
  }

  // ---------------------------------------------------------------- reflector scaffold
  // x = xv + (y^2 + z^2) / (4 f) about the bulb axis; returns the near intersection of S + t*u, or null
  function paraHit(u, xv, f) {
    const A = (1 - u[0] * u[0]) / (4 * f), B = -u[0], C = xv;
    const disc = B * B - 4 * A * C;
    if (!(disc >= 0)) return null;
    const sq = Math.sqrt(disc);
    const r1 = (-B - sq) / (2 * A), r2 = (-B + sq) / (2 * A);
    let t = Infinity;
    if (r1 > 1e-6) t = Math.min(t, r1);
    if (r2 > 1e-6) t = Math.min(t, r2);
    return isFinite(t) ? t : null;
  }
  function paraPoint(S, th, ph, xv, f) {
    const u = [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
    const t = paraHit(u, xv, f);
    if (t === null) return null;
    return { P: [S[0] + t * u[0], S[1] + t * u[1], S[2] + t * u[2]], u, t };
  }

  /* Cell layout: nRings equal-solid-angle rings per azimuth between the dish rim and the rear pole.  The rim
     is found per azimuth by bisection on the envelope, so the reflector always uses the whole housing. */
  function layout(input, opts) {
    const S = input.source.pos, env = input.envelope;
    const xv = -0.97 * Math.max(4, RF.Geo.envInterval(env, S, [-1, 0, 0])[1]);
    const f = opts.f || Math.max(8, 0.32 * Math.min(env.half[1], env.half[2]));
    const thCap = 177 * D2R, thMinCap = 42 * D2R;
    const nR = opts.nRings, nPhi = opts.nPhi;
    const ok = (th, ph) => {
      const q = paraPoint(S, th, ph, xv, f);
      return !!q && RF.Geo.envInside(env, q.P, -0.03);
    };
    const cells = [], dph = 2 * Math.PI / nPhi;
    for (let j = 0; j < nPhi; j++) {
      const ph = (j + 0.5) * dph;
      // lowest theta with an inside hit (scan down from the rear pole)
      let thLo = thCap, found = false;
      const step = (thCap - thMinCap) / 200;
      for (let th = thCap; th >= thMinCap; th -= step) {
        if (ok(th, ph)) { thLo = th; found = true; } else if (found) break;
      }
      if (!found) continue;
      thLo = Math.max(thLo, thMinCap);
      const c0 = Math.cos(thLo), c1 = Math.cos(thCap);
      for (let i = 0; i < nR; i++) {
        const cA = c0 + (c1 - c0) * i / nR, cB = c0 + (c1 - c0) * (i + 1) / nR;
        const thA = Math.acos(Math.min(1, cA)), thB = Math.acos(Math.min(1, cB)), thM = (thA + thB) / 2;
        let cth = Math.min((thB - thA) / 2, 25 * D2R), cph = Math.min(dph / 2, 40 * D2R);
        for (let it = 0; it < 10; it++) {
          let allok = true;
          for (let a = -1; a <= 1 && allok; a++) for (let b = -1; b <= 1; b++) {
            if (!a && !b) continue;
            if (!ok(thM + a * cth, ph + b * cph)) { allok = false; break; }
          }
          if (allok) break;
          cth *= 0.8; cph *= 0.8;
        }
        if (cth < 2.5 * D2R || cph < 2.5 * D2R) continue;      // the rim swallowed this one
        cells.push({ th: thM, ph: ph, dth: 2 * cth, dph: 2 * cph, thDeg: thM * R2D, phDeg: ph * R2D });
      }
    }
    return { cells, xv, f, S };
  }

  /* One facet: an exact ellipsoid imaging the source point onto the beam direction (h, v) at 25 m, clipped
     by the cell's angular footprint projected onto the facet's own plane (so the facets tile the scaffold
     without the projection blowing up at oblique incidence). */
  function makeFacet(input, cell, aim, id, scaf, wantFan, margin) {
    const S = input.source.pos;
    let q = paraPoint(S, cell.th, cell.ph, scaf.xv, scaf.f);
    if (!q) return null;
    if (margin && margin !== 1) {           // pull the vertex back toward the bulb: the facet keeps its
      const m = margin;                     // angular footprint (so the tiling and the aim survive) but sits
      q = { P: [S[0] + (q.P[0] - S[0]) * m, S[1] + (q.P[1] - S[1]) * m, S[2] + (q.P[2] - S[2]) * m], u: q.u, t: q.t * m };
    }
    const P = q.P;
    const ad = RF.FarField.dirOf(aim[0], aim[1], 'A');
    const di = 25000;
    const Z = [S[0] + ad[0] * di, S[1] + ad[1] * di, S[2] + ad[2] * di];
    const n = V.norm(V.add(V.norm(V.sub(S, P)), ad));
    const cth = cell.dth / 2, cph = cell.dph / 2;
    const e1 = [-Math.sin(cell.th), Math.cos(cell.th) * Math.cos(cell.ph), Math.cos(cell.th) * Math.sin(cell.ph)];
    const e2 = [0, -Math.sin(cell.ph), Math.cos(cell.ph)];
    const nSeg = cell.dph >= 0.6 ? Math.max(2, Math.round(cell.dph * R2D / 10)) : 1;
    const ring = [];
    for (let k = 0; k <= nSeg; k++) ring.push([-cth, -cph + 2 * cph * k / nSeg]);
    for (let k = nSeg; k >= 0; k--) ring.push([+cth, -cph + 2 * cph * k / nSeg]);
    const PN = V.dot(P, n), PS = V.dot(S, n);
    // build the outline; shrink it if the (tilted) facet would poke out of the housing
    let pts3 = null;
    for (let shrink = 1.0; shrink >= 0.55; shrink -= 0.05) {
      const cand = [];
      let ok = true;
      for (const ab of ring) {
        const a = ab[0] * shrink, b = ab[1] * shrink;
        const d = V.norm([q.u[0] + a * e1[0] + b * e2[0],
                          q.u[1] + a * e1[1] + b * e2[1],
                          q.u[2] + a * e1[2] + b * e2[2]]);
        const den = V.dot(d, n);
        if (!(den < -0.12)) { ok = false; break; }         // grazing: do not fly to infinity
        const t = (PN - PS) / den;
        const pt = [S[0] + t * d[0], S[1] + t * d[1], S[2] + t * d[2]];
        if (!RF.Geo.envInside(input.envelope, pt, -0.018)) { ok = false; break; }   // slack for the facet's sag
        cand.push(pt);
      }
      if (ok && cand.length >= 3) { pts3 = cand; break; }
    }
    if (!pts3) return null;
    const s = { type: 'facet', id: 'F' + id, P, S0: S, Z, di, clip: { kind: 'poly', pts3 },
                optics: { interaction: 'reflect', reflectivity: (input.limits && input.limits.reflectivity) || 0.9 } };
    if (wantFan) {
      // two-curvature facet: flat along the horizontal (the beam fans out over the cell's width) and
      // collimated vertically (so the cut-off stays as sharp as the filament allows)
      const r = V.len(V.sub(P, S));
      let hor = V.cross(ad, [0, 0, 1]);
      if (V.len(hor) < 1e-6) hor = [0, -1, 0];
      s.vg = [-1 / r, 0]; s.ax = V.norm(hor); s.flat = false; s.di = Infinity;
    }
    return s;
  }

  // ---------------------------------------------------------------- the design
  /* glow: [azimuth deg from +y through +z, theta deg, aim h, aim v, azimuth width deg, cell scale] */
  const GLOW = [
    { ph: 90,  th: 66, h:  1.0, v: 3.4, w: 26, s: 0.45 },   // overhead wash: 4U 8L/R, 2U 4L
    { ph: 250, th: 66, h:  3.0, v: 1.05, w: 12, s: 0.90 },  // US right-hand step: 0.5U 1R-3R, 1.5U 1R-3R
    { ph: 280, th: 82, h: -10.0, v: 3.6, w: 22, s: 0.36 },  // left overhead sign (4U 8L), kept out of the cut-off scan
    { ph: 60,  th: 70, h: 10.0, v: 4.2, w: 20, s: 0.32 },   // right overhead sign (4U 8R)
  ];

  function design(input, p) {
    p = p || {};
    const budget = Math.max(8, Math.min(p.budget || 100, input.limits.maxFacets || 100));
    const src = input.source, S = src.pos;
    const nGlow = Math.min(GLOW.length, Math.max(0, Math.floor(budget * 0.12)));
    const nRings = p.nRings || 6;
    const nPhi = Math.max(6, Math.round((budget - nGlow) / nRings));
    const scaf = layout(input, { nRings, nPhi, f: p.f });
    const cellCount = scaf.cells.length;
    const L = src.power / (Math.PI * (2 * Math.PI * src.radius * (src.length + src.radius)));
    const srad = Math.max(0.4, src.radius), slen = Math.max(1.5, src.length);
    const vtop = p.vtop === undefined ? -0.2 : p.vtop;
    const lscale = p.lscale === undefined ? 0.6 : p.lscale;
    const anchor = 0.75;
    // per-cell geometry: distance, half-height of the source image (deg), captured intensity
    const info = scaf.cells.map((c, i) => {
      const q = paraPoint(S, c.th, c.ph, scaf.xv, scaf.f);
      const r = q ? q.t : 30;
      return { c, i, r, hb: (srad + 0.29 * slen * Math.abs(Math.sin(c.ph))) * 85 / r };
    });
    // reserve the glow cells first (nearest azimuth/theta), so the main beam does not share them
    const glowSel = [];
    for (const g of GLOW.slice(0, nGlow)) {
      let best = null, bd = 1e9;
      for (const it of info) {
        if (it.used) continue;
        const dph = Math.abs(((it.c.phDeg - g.ph + 540) % 360) - 180);
        const d = Math.abs(it.c.thDeg - g.th) + dph * 0.9;
        if (d < bd) { bd = d; best = it; }
      }
      if (best) { best.used = true; glowSel.push({ g, cell: best }); }
    }
    const main = info.filter(it => !it.used);
    // ---- aim field: flux-quantile rows
    const hs = [], vs = [];
    const hmax = p.hmax === undefined ? 32 : p.hmax;
    for (let h = -hmax; h <= hmax + 0.01; h += 1) hs.push(+h.toFixed(3));
    for (let v = -24; v <= 8.01; v += 0.25) vs.push(+v.toFixed(3));
    const nh = hs.length, nv = vs.length;
    const dens = new Float64Array(nh * nv);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) dens[j * nh + i] = vs[j] < vtop ? targetI(hs[i], vs[j], lscale) : 0;
    // marginal CDF in v
    const gv = new Float64Array(nv);
    for (let j = 0; j < nv; j++) { let s = 0; for (let i = 0; i < nh; i++) s += dens[j * nh + i] * Math.cos(vs[j] * D2R); gv[j] = s; }
    const cdfV = []; { let acc = 0; const tot = gv.reduce((a, b) => a + b, 0) || 1; for (let j = 0; j < nv; j++) { acc += gv[j]; cdfV.push(acc / tot); } }
    // group cells into rings and order them rim-first
    const byRing = new Map();
    for (const it of main) { const k = it.c.th.toFixed(5); if (!byRing.has(k)) byRing.set(k, []); byRing.get(k).push(it); }
    const rings = [...byRing.values()].map(cs => ({ th: cs[0].c.th, cells: cs.sort((a, b) => a.c.ph - b.c.ph) }));
    rings.sort((a, b) => a.th - b.th);
    const nR = rings.length;
    const rowBounds = [];
    for (let i = 0; i <= nR; i++) {
      const q = 1 - i / Math.max(1, nR);
      let j = 0; while (j < nv - 1 && cdfV[j] < q) j++;
      rowBounds.push(vs[j]);
    }
    const surf = [], meta = [];
    let id = 0;
    rings.forEach((ring, ri) => {
      const vHi = rowBounds[ri], vLo = rowBounds[ri + 1];
      // conditional horizontal distribution inside this row
      const hw = new Float64Array(nh);
      for (let i = 0; i < nh; i++) { let s = 0; for (let j = 0; j < nv; j++) if (vs[j] >= vLo && vs[j] <= vHi) s += dens[j * nh + i]; hw[i] = s; }
      const tot = hw.reduce((a, b) => a + b, 0) || 1;
      const cdfH = []; { let acc = 0; for (let i = 0; i < nh; i++) { acc += hw[i]; cdfH.push(acc / tot); } }
      const nP = ring.cells.length;
      const aims = [];
      for (let j = 0; j < nP; j++) {
        const qh = (j + 0.5) / nP;
        let i = 0; while (i < nh - 1 && cdfH[i] < qh) i++;
        aims.push([hs[i], vLo + (vHi - vLo) * (j % 2 === 0 ? 0.7 : 0.3)]);
      }
      aims.sort((a, b) => a[0] - b[0]);
      ring.cells.forEach((it, j) => {
        const h = aims[j][0], v = aims[j][1];
        const vv = Math.min(v, vtop - it.hb * anchor);         // edge anchoring: the brush top sits on vtop
        let s = null;
        for (const m of [1.0, 0.96, 0.92, 0.88, 0.84]) { s = makeFacet(input, it.c, [h, vv], id, scaf, true, m); if (s) break; }
        id++;
        if (!s) return;
        surf.push(s);
        meta.push({ aim: [h, vv], id: s.id, r: it.r, hb: it.hb });
      });
    });
    // glow facets: wide, blunt, dim
    glowSel.forEach(({ g, cell }, i) => {
      const c = Object.assign({}, cell.c);
      c.dph = g.w * D2R;
      const gs = (p.glowScale === undefined ? 1 : p.glowScale);
      if (g.s !== undefined) c.dth *= g.s * gs;
      if (gs !== 1) c.dph *= Math.min(1.3, Math.max(0.7, gs));
      const s = makeFacet(input, c, [g.h, g.v], 900 + i, scaf, true);
      if (s) { surf.push(s); meta.push({ aim: [g.h, g.v], id: s.id, r: cell.r, hb: cell.hb, glow: true }); }
    });
    return { surfaces: surf, meta, scaf, cells: cellCount };
  }

  // ---------------------------------------------------------------- calibration
  /* One traced round: read the rows the design is most likely to break on a big/bright lamp and scale the
     left-hand side of the beam target (and, if a glow point is short, the glow) to keep them in bounds. */
  function calibrate(input, tools, res, settings) {
    if (!tools || !tools.trace || !res.spec || !res.spec.rows) return null;
    const rowMax = (name) => res.spec.rows.find(r => r.name === name && r.isMin === false);
    const r35 = rowMax('0.86D 3.5L');
    let lscale = settings.lscale, changed = null;
    if (r35 && r35.value > 0) {
      const target = 9000;                                   // 25 % under the 12 000 cd maximum
      if (r35.value > target) {
        const k = Math.max(0.25, Math.min(1.4, target / r35.value));
        lscale = Math.max(0.2, lscale * k);
        changed = { L35: Math.round(r35.value), lscale: +lscale.toFixed(3) };
      }
    }
    return { lscale, changed };
  }

  // ---------------------------------------------------------------- register
  RF.Solvers.register({
    id: 'hl-flux-v1',
    name: 'Low beam: faceted free-form (FMVSS LB2V)',
    version: '1.0',
    modes: ['paint', 'stamps'],
    settings: [
      { key: 'vtop', label: 'Cut-off height (deg, - = down)', type: 'number', min: -1.5, max: 0.3, step: 0.05, default: -0.2 },
      { key: 'calibrate', label: 'Trace-calibrate the 0.86D 3.5L maximum', type: 'checkbox', default: true },
      { key: 'glow', label: 'Sign-point glow (%)', type: 'range', min: 0, max: 150, step: 5, default: 100 },
      { key: 'rings', label: 'Reflector rings', type: 'range', min: 3, max: 10, step: 1, default: 6 },
    ],
    solve(input, settings, tools) {
      const p = { vtop: settings.vtop, lscale: 0.6, nRings: settings.rings | 0,
                  glowScale: Math.max(0.2, Math.min(1.5, (settings.glow === undefined ? 100 : settings.glow) / 100)) };
      let d = design(input, p);
      const notes = ['facets ' + d.surfaces.length + ' of ' + d.cells + ' cells, rings ' + p.nRings];
      // one calibration round (cheap, deterministic: fixed ray count and seed)
      if (settings.calibrate && tools && tools.trace) {
        try {
          const rays = 300000;
          const tr = tools.trace(d.surfaces, { rays: rays, spec: true });
          const cal = calibrate(input, tools, tr, p);
          if (cal && cal.changed) {
            p.lscale = cal.lscale;
            d = design(input, p);
            notes.push('calibrated 0.86D 3.5L from ' + cal.changed.L35 + ' cd, lscale ' + cal.changed.lscale);
          } else if (tr && tr.spec) {
            const r = (tr.spec.rows || []).find(x => x.name === '0.86D 3.5L' && x.isMin === false);
            notes.push('0.86D 3.5L ' + (r ? Math.round(r.value) : '?') + ' cd (no re-scale)');
          }
        } catch (e) { notes.push('calibration skipped: ' + (e && e.message)); }
      }
      return { surfaces: d.surfaces, notes };
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
