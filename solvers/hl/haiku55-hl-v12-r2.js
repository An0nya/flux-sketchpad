/* Flux headlamp bench: haiku55-hl-v12-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-haiku55-hl-v12-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — headlamp low beam (FMVSS 108 LB2V, as the bench judges it) from a faceted paraboloid bowl.
 *
 * Idea (v1, see solvers/NOTES.md):
 *  - The bulb's emission sphere, outside the black-top shadow, is cut into equal-solid-angle cells. Each cell gets one
 *    reflector facet: a paraboloid whose focus is the filament and whose axis is that facet's aim (di = 1e308 = ∞).
 *    A facet collimates the filament into its aim, with a blur set by the filament size (about ±2°).
 *  - The aims are chosen by gradient descent on the judge's rows (points and zones, min and max) evaluated on a model:
 *    lumens × a measured spot table (one table per polar band, since blur depends on distance from the bulb),
 *    corrected at the row samples by the traced far field (space mapping).
 *  - Closed loop: each round traces the design with the host's judge, re-weights rows that fail or are unsure, corrects
 *    the model from the trace, and re-optimises. The best traced round is returned.
 *  - Every facet is checked with the host's own envelope / bulb-clearance test as it is built.
 *  - Deterministic: fixed Halton start, fixed seeds, no clock, no randomness.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const D2R = Math.PI / 180;

  // ---------------------------------------------------------------- small vector helpers
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function basis(a) { const t = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; const u = unit(cross(a, t)); return [u, cross(a, u)]; }

  // ---------------------------------------------------------------- emission cells
  // Equal-area bands in cos(polar angle from the bulb axis) from the black-top shadow edge round to the back; sectors in azimuth.
  function cellsOf(input, nB, nS, capDeg) {
    const a = unit(input.source.axis), [u, w] = basis(a);
    const c0 = Math.cos(capDeg * D2R), span = 1 + c0, out = [];
    const at = (c, p) => { const s = Math.sqrt(Math.max(0, 1 - c * c)); return add(mul(a, c), add(mul(u, s * Math.cos(p)), mul(w, s * Math.sin(p)))); };
    for (let i = 0; i < nB; i++) {
      const cHi = c0 - span * i / nB, cLo = c0 - span * (i + 1) / nB;
      for (let k = 0; k < nS; k++) {
        const p0 = 2 * Math.PI * k / nS, p1 = 2 * Math.PI * (k + 1) / nS, cm = (cHi + cLo) / 2, pm = (p0 + p1) / 2;
        out.push({ i, k, omega: (cHi - cLo) * (p1 - p0), e: at(cm, pm), corners: [at(cHi, p0), at(cHi, p1), at(cLo, p1), at(cLo, p0)] });
      }
    }
    return out;
  }
  const lumensOf = (input, cells) => cells.map((c) => input.source.power * c.omega / (4 * Math.PI) * input.limits.reflectivity);

  // ---------------------------------------------------------------- facets
  // One paraboloid facet per cell, aimed at [h, v] (degrees, the judge's convention). The facet is pulled toward the bulb
  // until the host's own envelope / bulb-clearance test passes for that facet alone; if no position fits it is left out.
  function bowl(input, cells, aims, minDistance, tileScale) {
    const S0 = input.source.pos.slice(), env = input.envelope, keep = env.keepOut || 0, refl = input.limits.reflectivity;
    const minR = Math.max(2 * keep, minDistance || 0), conv = (input.spec && input.spec.conv) || 'A';
    const check = { source: input.source, sources: [input.source], envelope: env, modeA: { budget: 1 }, emitters: [] };
    const surfaces = [], ok = cells.map(() => false);
    cells.forEach((c, j) => {
      const [h, v] = aims[j], d = RF.FarField.dirOf(h, v, conv), RL = 1e5;
      let f = 0.97;
      for (let tries = 0; tries < 60 && !ok[j]; tries++, f *= 0.97) {
        const t = RF.Geo.envInterval(env, S0, c.e);
        if (!(t[1] > 0)) break;
        const R = Math.min(f * t[1], t[1] - 1);
        if (R < minR) break;
        const P = add(S0, mul(c.e, R)), Z = add(P, mul(d, RL));
        const n = unit(add(unit(sub(S0, P)), unit(sub(Z, P))));
        const k = dot(n, sub(P, S0));
        const corners = c.corners.map((dk) => { const den = dot(n, dk); return den < 0 ? add(S0, mul(dk, k / den)) : null; });
        if (corners.some((p) => !p)) continue;
        // tiles overlap slightly (a ray reflects from the nearer surface only), so the seams between neighbours close
        for (const scale of [tileScale || 1, 1]) {
          const pts3 = corners.map((q) => add(P, mul(sub(q, P), scale)));
          const surf = { type: 'facet', id: 'f' + j, group: 'A', P, S0: S0.slice(), Z, flat: false, di: 1e308,
            clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
          const chk = RF.Solvers.verify(check, { surfaces: [surf] });
          if (chk.errors.length || chk.violations.envelope.length || chk.violations.keepOut.length) continue;
          surfaces.push(surf); ok[j] = true;
          break;
        }
      }
    });
    return { surfaces, ok };
  }

  // ---------------------------------------------------------------- spot table (one facet's blur, measured)
  // K[i·nv + j] = cd per lumen at (H0 + i·dH, V0 + j·dV), from a traced design: probe cd ÷ total lumens.
  function makeTable(probeCd, totalLm, g) {
    const nh = g.nh, nv = g.nv, K = new Float64Array(nh * nv);
    for (let i = 0; i < nh * nv; i++) K[i] = probeCd[i] / totalLm;
    const Kh = new Float64Array(nh * nv), Kv = new Float64Array(nh * nv);
    for (let i = 0; i < nh; i++) for (let j = 0; j < nv; j++) {
      const a = Math.max(0, i - 1), b = Math.min(nh - 1, i + 1), c = Math.max(0, j - 1), e = Math.min(nv - 1, j + 1);
      Kh[i * nv + j] = (K[b * nv + j] - K[a * nv + j]) / ((b - a) * g.dH);
      Kv[i * nv + j] = (K[i * nv + e] - K[i * nv + c]) / ((e - c) * g.dV);
    }
    return { K, Kh, Kv, g };
  }
  // bilinear read of a table at (h, v); 0 outside the table
  function readT(g, arr, h, v) {
    const x = (h - g.H0) / g.dH, y = (v - g.V0) / g.dV;
    if (x < 0 || y < 0 || x > g.nh - 1 || y > g.nv - 1) return 0;
    const i = Math.min(g.nh - 2, Math.floor(x)), j = Math.min(g.nv - 2, Math.floor(y)), fx = x - i, fy = y - j, nv = g.nv;
    return (arr[i * nv + j] * (1 - fx) + arr[(i + 1) * nv + j] * fx) * (1 - fy) + (arr[i * nv + j + 1] * (1 - fx) + arr[(i + 1) * nv + j + 1] * fx) * fy;
  }

  const tabOf = (T, j) => T.tabs[T.bandOf[j]];   // the blur table of facet j's polar band

  // ---------------------------------------------------------------- judge rows, as the optimiser sees them
  function inPoly(poly, h, v) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > v) !== (yj > v) && h < (xj - xi) * (v - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  // a row = one bound (min or max) of one item; samples = the points it constrains (a point: one; a zone: a grid inside it)
  function rowsOf(spec) {
    const rows = [];
    for (const it of spec.items) {
      if (it.on === false) continue;
      const sup = typeof it.id === 'string' && it.id.startsWith('sup-');
      const w = (it.w === undefined ? 1 : it.w) * (sup ? 0.5 : 1);
      let samples = null;
      if (it.kind === 'point') samples = [[it.h, it.v]];
      else if (it.kind === 'zone' && it.poly) {
        const xs = it.poly.map((p) => p[0]), ys = it.poly.map((p) => p[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        const nx = Math.min(40, Math.max(2, Math.ceil((x1 - x0) / 0.5) + 1)), ny = Math.min(12, Math.max(2, Math.ceil((y1 - y0) / 0.25) + 1));
        samples = [];
        for (let a = 0; a < nx; a++) for (let b = 0; b < ny; b++) {
          const h = x0 + (x1 - x0) * a / (nx - 1), v = y0 + (y1 - y0) * b / (ny - 1);
          if (inPoly(it.poly, h, v)) samples.push([h, v]);
        }
      }
      // gradient / linearity (cut-off) rows are not modelled in v1
      if (!samples || !samples.length) continue;
      if (it.min !== undefined) rows.push({ name: it.name, w0: w, samples, bound: it.min, isMin: true, sup });
      if (it.max !== undefined) rows.push({ name: it.name, w0: w, samples, bound: it.max, isMin: false, sup });
    }
    // flat list of every sample, each row keeps its indices into it (for the space-mapping correction)
    const flat = [];
    for (const r of rows) r.idx = r.samples.map((p) => flat.push(p) - 1);
    return { rows, flat };
  }

  // ---------------------------------------------------------------- optimiser
  const MU = 0.1, BELOW_LAMBDA = 5e-4;   // margin on each bound; penalty per lumen landing below v = −4°
  // total penalty and its gradient wrt each facet's aim.
  //   lm[j]: lumens of facet j (0 if it is not built); C[p]: space-mapping factor at sample p (traced ÷ modelled, fixed per round)
  function penaltyAndGrad(T, rows, wOf, lm, aims, C) {
    const n = aims.length, gh = new Float64Array(n), gv = new Float64Array(n);
    let pen = 0;
    for (const r of rows) {
      const w = r.w0 * (wOf[r.name] || 1), m = r.bound;
      r.samples.forEach(([h, v], q) => {
        const cp = C[r.idx[q]];
        let I = 0;
        for (let j = 0; j < n; j++) if (lm[j] > 0) { const t = tabOf(T, j); I += lm[j] * readT(t.g, t.K, h - aims[j][0], v - aims[j][1]); }
        I *= cp;
        let dpdI = 0;
        if (r.isMin) { const d = (m * (1 + MU) - I) / m; if (d > 0) { pen += w * d * d; dpdI = -2 * w * d / m; } }
        else { const d = (I - m * (1 - MU)) / m; if (d > 0) { pen += w * d * d; dpdI = 2 * w * d / m; } }
        if (dpdI === 0) return;
        for (let j = 0; j < n; j++) {
          if (!(lm[j] > 0)) continue;
          const dh = h - aims[j][0], dv = v - aims[j][1];
          const t = tabOf(T, j);
          gh[j] -= dpdI * cp * lm[j] * readT(t.g, t.Kh, dh, dv);   // dI/dh_j = −lm·K_h(h − h_j)
          gv[j] -= dpdI * cp * lm[j] * readT(t.g, t.Kv, dh, dv);
        }
      });
    }
    for (let j = 0; j < n; j++) {   // lumens that land below v = −4 (the foreground), soft share
      if (!(lm[j] > 0)) continue;
      const s = 1 / (1 + Math.exp((aims[j][1] + 4) / 0.3));
      pen += BELOW_LAMBDA * lm[j] * s;
      gv[j] += BELOW_LAMBDA * lm[j] * s * (1 - s) * (-1 / 0.3);
    }
    return { pen, gh, gv };
  }
  // Adam on the aims, clamped to the box [h0, h1, v0, v1]; returns the best aims seen (deterministic)
  function optimise(T, rows, wOf, lm, aims0, box, iters, C) {
    const n = aims0.length, aims = aims0.map((a) => a.slice());
    const m1 = new Float64Array(2 * n), m2 = new Float64Array(2 * n);
    let best = { pen: Infinity, aims: aims0.map((a) => a.slice()) };
    for (let t = 1; t <= iters; t++) {
      const { pen, gh, gv } = penaltyAndGrad(T, rows, wOf, lm, aims, C);
      if (pen < best.pen) best = { pen, aims: aims.map((a) => a.slice()) };
      const lr = 0.08 * (1 - 0.9 * t / iters);   // degrees per step, decaying
      for (let j = 0; j < n; j++) {
        const gs = [gh[j], gv[j]];
        for (let q = 0; q < 2; q++) {
          const k = 2 * j + q;
          m1[k] = 0.9 * m1[k] + 0.1 * gs[q];
          m2[k] = 0.999 * m2[k] + 0.001 * gs[q] * gs[q];
          const mh = m1[k] / (1 - Math.pow(0.9, t)), vh = m2[k] / (1 - Math.pow(0.999, t));
          aims[j][q] = Math.min(box[2 * q + 1], Math.max(box[2 * q], aims[j][q] - lr * mh / (Math.sqrt(vh) + 1e-12)));
        }
      }
    }
    const last = penaltyAndGrad(T, rows, wOf, lm, aims, C);
    if (last.pen < best.pen) best = { pen: last.pen, aims: aims.map((a) => a.slice()) };
    return best;
  }
  // the model's value at every flat sample for the given aims (lumens × table), without the space-mapping factor
  function modelAt(T, flat, lm, aims) {
    const out = new Float64Array(flat.length);
    flat.forEach(([h, v], p) => {
      let I = 0;
      for (let j = 0; j < aims.length; j++) if (lm[j] > 0) { const t = tabOf(T, j); I += lm[j] * readT(t.g, t.K, h - aims[j][0], v - aims[j][1]); }
      out[p] = I;
    });
    return out;
  }

  // ---------------------------------------------------------------- deterministic start: Halton points in the window
  function halton(i, base) { let f = 1, r = 0; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; }

  // ---------------------------------------------------------------- the solver
  // what the judge reports, as one number to rank rounds by (lower is better): squared relative violation of each bound,
  // with a fixed charge for a sure fail and for an undecided row
  function tracedPenalty(rs) {
    let p = 0;
    for (const x of rs) {
      const sup = isSupRow(x), w = sup ? 0.5 : 1, b = x.bound, cut = x.kind === 'gradient' || x.kind === 'linearity';
      if (!cut && Number.isFinite(x.value) && Number.isFinite(b) && b !== 0) {
        if (x.isMin) { const d = Math.max(0, (b * (1 + MU) - x.value) / b); p += w * d * d; }
        else { const d = Math.max(0, (x.value - b * (1 - MU)) / b); p += w * d * d; }
      }
      if (x.verdict === 'fail') p += 0.5 * w;
      else if (x.verdict === 'unsure') p += 0.1 * w;
    }
    return p;
  }
  const isSupRow = (x) => (typeof x.id === 'string' && x.id.startsWith('sup-')) || /\(bench\)/.test(x.name || '');
  function solve(input, s, tools) {
    const notes = [];
    const budget = Math.max(1, input.limits.maxFacets | 0);
    const nB = budget >= 64 ? 8 : Math.max(3, Math.floor(budget / 6)), nS = Math.max(2, Math.floor(budget / nB));
    const cells = cellsOf(input, nB, nS, 24), lm0 = lumensOf(input, cells);
    const spec = input.spec || { items: [], window: [-25, 25, -10, 15], conv: 'A' };
    const win = spec.window;                                       // [h0, h1, v0, v1]
    const box = [win[0] - 5, win[1] + 5, win[2] - 5, win[3] + 5];
    const minD = s.minDistance || 0;
    const { rows, flat } = rowsOf(spec), wOf = {};
    rows.forEach((r) => { wOf[r.name] = 1; });
    const probeOf = (pts) => pts.map(([h, v]) => [h, v, 0]);

    // 1. blur tables: one per polar band. The band's facets are aimed together at the origin and probed on a fine grid
    // (one trace per band). Blur depends on how far the facet is from the bulb, so bands differ (≈1.5° to 4.5°).
    const g = { H0: -8, dH: 0.25, nh: 65, V0: -6, dV: 0.25, nv: 49 };
    const gp = []; for (let i = 0; i < g.nh; i++) for (let j = 0; j < g.nv; j++) gp.push([g.H0 + i * g.dH, g.V0 + j * g.dV]);
    const tabs = new Array(nB).fill(null), bandLm = new Array(nB).fill(0);
    for (let band = 0; band < nB; band++) {
      const idx = cells.map((c, j) => j).filter((j) => cells[j].i === band), cc = idx.map((j) => cells[j]);
      const cal = bowl(input, cc, cc.map(() => [0, 0]), minD, s.tileScale);
      const lmB = idx.reduce((a, j, q) => a + (cal.ok[q] ? lm0[j] : 0), 0);
      bandLm[band] = lmB;
      if (!(lmB > 0)) continue;
      const res = tools.trace(cal.surfaces, { rays: s.rays, spec: true, probe: probeOf(gp) });
      tabs[band] = makeTable(res.spec.probe.map((p) => p.cd || 0), lmB, g);
    }
    const fallback = tabs.find((t) => t) || null;
    if (!fallback) throw new Error('no facet could be placed inside the envelope');
    for (let band = 0; band < nB; band++) if (!tabs[band]) tabs[band] = fallback;
    const T = { tabs, bandOf: cells.map((c) => c.i) };
    notes.push('blur tables per band, FWHM-ish peak cd per lm: ' + tabs.map((t, b) => b + ':' + (Math.max(...t.K) * 1).toExponential(2)).join(' ') + '; ' + rows.length + ' rows over ' + flat.length + ' samples');

    // 2. closed loop: trace the current aims, correct the model at the samples, re-optimise the aims
    let aims = cells.map((c, j) => [win[0] + (win[1] - win[0]) * halton(j + 1, 2), win[2] + (win[3] - win[2]) * halton(j + 1, 3)]);
    let C = new Float64Array(flat.length).fill(1);
    let lm = lm0.slice();
    aims = optimise(T, rows, wOf, lm, aims, box, s.iters, C).aims;
    const history = [];
    let best = null;
    for (let round = 0; round < s.rounds; round++) {
      const b = bowl(input, cells, aims, minD, s.tileScale);
      lm = lm0.map((x, j) => (b.ok[j] ? x : 0));
      const r = tools.trace(b.surfaces, { rays: s.rays, spec: true, probe: probeOf(flat) });
      const rs = r.spec.rows;
      const fails = rs.filter((x) => x.verdict === 'fail' && !isSupRow(x)), supFails = rs.filter((x) => x.verdict === 'fail' && isSupRow(x));
      const uns = rs.filter((x) => x.verdict === 'unsure');
      const proxy = Math.max(0, 1 - 0.2 * fails.length) * Math.max(0, 1 - 0.1 * supFails.length) * (1 - 0.05 * Math.min(1, uns.length / 10));
      const tPen = tracedPenalty(rs);
      history.push({ round, fails: fails.length, supFails: supFails.length, unsure: uns.length, lmWindow: r.spec.lmWindow, proxy, tPen, built: b.surfaces.length, failed: fails.map((x) => x.name) });
      if (!best || tPen < best.tPen) best = { proxy, tPen, lm: r.spec.lmWindow, surfaces: b.surfaces, round };
      // space mapping: traced ÷ modelled at each sample, at these aims
      const Mp = modelAt(T, flat, lm, aims);
      C = new Float64Array(flat.length);
      let peakM = 0; for (let q = 0; q < Mp.length; q++) if (Mp[q] > peakM) peakM = Mp[q];
      const eps = 0.02 * peakM;   // regularises the ratio where the model is near zero
      r.spec.probe.forEach((p, q) => { const t = Number.isFinite(p.cd) ? p.cd : 0; C[q] = Math.min(5, Math.max(0.2, (t + eps) / (Mp[q] + eps))); });
      for (const x of rs) {   // re-weight the rows the judge fails or cannot decide
        if (wOf[x.name] === undefined) continue;
        if (x.verdict === 'fail') wOf[x.name] = Math.min(30, wOf[x.name] * 1.6);
        else if (x.verdict === 'unsure') wOf[x.name] = Math.min(30, wOf[x.name] * 1.2);
      }
      if (round < s.rounds - 1) aims = optimise(T, rows, wOf, lm, aims, box, s.iters, C).aims;
    }
    for (const h of history) notes.push(`round ${h.round}: facets ${h.built}, fail ${h.fails}, sup-fail ${h.supFails}, unsure ${h.unsure}, lm in window ${h.lmWindow.toFixed(0)}, proxy ${h.proxy.toFixed(3)}`);
    notes.push('returned round ' + best.round + ' (traced penalty ' + best.tPen.toFixed(3) + ')');
    return { surfaces: best.surfaces, notes };
  }

  RF.Solvers.register({
    id: 'headlamp-bowl-v1', name: 'Headlamp: paraboloid bowl, trace-corrected aims', version: '1.1', modes: ['paint'],
    settings: [
      { key: 'rounds', label: 'Closed-loop rounds (traces)', type: 'range', min: 1, max: 12, step: 1, default: 10, help: 'trace, correct the model, re-weight failing rows, re-optimise' },
      { key: 'tileScale', label: 'Facet tile overlap (×)', type: 'number', min: 1, max: 1.3, step: 0.02, default: 1, help: 'tiles this much larger than their cell, so seams close' },
      { key: 'iters', label: 'Optimiser steps per round', type: 'range', min: 50, max: 2000, step: 50, default: 400 },
      { key: 'rays', label: 'Rays per solver trace', type: 'number', min: 200000, max: 2000000, step: 100000, default: 1000000 },
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    ],
    solve(input, s, tools) { return solve(input, s, tools); },
  });
  if (root.__hl_dev_enable) root.__hl_dev = { cellsOf, bowl, makeTable, readT, rowsOf, optimise, penaltyAndGrad, modelAt, halton, solve, lumensOf };
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
