/* Flux headlamp bench: dsv41f1214-hl-v14-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41f1214-hl-v14-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — faceted free-form low-beam reflector for single-filament halogen bulbs.
 * Builds a flared bowl of paraboloid facets around the source, partitions the source's side
 * emission band into equal-flux direction cells, and maps each facet's flux onto a target
 * intensity pattern in beam angles (h, v): strong below a cut-off with a hot zone, broad
 * wash, and a controlled upper glow for the FMVSS overhead/roadside points.
 */
(function () {
  'use strict';
  const RF = globalThis.RF;
  const V = RF.V, D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const sgnpow = (x, p) => Math.sign(x) * Math.pow(Math.abs(x), p);

  const cutLine = (h) => -0.10 + 0.22 * smooth((h - 0.4) / 1.8);

  // target intensity shapes in degrees (relative units)
  function mainShape(h, v) {
    const cut = cutLine(h);
    const bel = 1 / (1 + Math.exp(clamp((v - cut) / 0.08, -40, 40)));
    const fall = 1 / (1 + Math.exp(clamp((-v - 1.1) / 0.85, -40, 40)));
    const tap = 1 / (1 + Math.exp(clamp((-v - 2.8) / 0.40, -40, 40)));
    const lk = 1 - (1 - 0.78) * smooth((-h - 0.5) / 1.5);
    const hl = Math.exp(-((Math.abs(h) / 22) ** 3));
    const hotH = Math.exp(-(((h - 2.0) / 5.0) ** 2));
    const hotV = Math.exp(-(((v + 0.95) / 1.15) ** 2));
    const nearCut = 1.0 + 1.10 * Math.exp(-(((v + 0.25) / 0.30) ** 2)) * (1.0 - 0.60 * Math.exp(-(((h + 3.5) / 3.5) ** 2)));
    const notch = 1.0 - 0.55 * Math.exp(-(((h + 3.5) / 2.5) ** 2) - (((v + 0.86) / 0.65) ** 2));
    return bel * tap * lk * hl * fall * nearCut * (1.0 + 0.50 * hotH * hotV) * notch;
  }
  function glowShape(h, v) {
    const cut = cutLine(h);
    const on = 1 / (1 + Math.exp(clamp((cut - v) / 0.03, -40, 40)));
    const gv = (x) => {
      if (x <= 0) return 1.0;
      if (x < 0.5) return 1.0 - 0.20 * smooth(x / 0.5);
      if (x < 1.0) return 0.80 - 0.22 * smooth((x - 0.5) / 0.5);
      if (x < 1.5) return 0.58 - 0.14 * smooth((x - 1.0) / 0.5);
      if (x < 2.0) return 0.44 - 0.23 * smooth((x - 1.5) / 0.5);
      if (x < 4.0) return 0.21 - 0.06 * smooth((x - 2.0) / 2.0);
      if (x < 4.5) return 0.15 - 0.13 * smooth((x - 4.0) / 0.5);
      if (x < 5.0) return 0.02 * (1 - smooth((x - 4.5) / 0.5));
      return 0.0;
    };
    let hgl, sideMult = 1;
    if (h >= 0) {
      hgl = 0.30 + 0.95 * Math.exp(-(((h - 1.8) / 6.0) ** 2)) + 0.40 * Math.exp(-(((h - 8) / 4.0) ** 2));
    } else {
      hgl = 0.34 * (0.40 + 0.60 * Math.exp(-(((h + 2.5) / 6.0) ** 2)));
      sideMult = 1 + 6.0 * Math.exp(-(((v - 2.2) / 0.7) ** 2));
    }
    const far = Math.exp(-((Math.abs(h) / 18) ** 4));
    const vbal = 1.0 + 0.18 * Math.exp(-(((v - 0.5) / 0.45) ** 2)) - 0.25 * Math.exp(-(((v - 2.0) / 0.6) ** 2));
    return on * 0.0735 * hgl * sideMult * far * gv(v) * vbal;
  }
  function targetW(h, v) { return v <= cutLine(h) ? mainShape(h, v) : glowShape(h, v); }

  // source relative intensity at world direction d
  function srcRel(src, d) {
    const a = V.norm(src.axis);
    const c = clamp(d[0] * a[0] + d[1] * a[1] + d[2] * a[2], -1, 1);
    return RF.Source.intensity(src, Math.acos(c));
  }

  function makeTargetGrid(spec) {
    // integrate the main and upper-glow shapes over beam solid angle on a 0.2 deg grid
    const step = 0.2, h0 = -26, h1 = 26, v0 = -8, v1 = 8;
    const nh = Math.round((h1 - h0) / step), nv = Math.round((v1 - v0) / step);
    const main = [], glow = [];
    let sumMain = 0, sumGlow = 0;
    for (let j = 0; j < nv; j++) {
      const v = v0 + (j + 0.5) * step;
      for (let i = 0; i < nh; i++) {
        const h = h0 + (i + 0.5) * step;
        const dO = Math.cos(v * D2R) * step * D2R * step * D2R;
        if (v <= cutLine(h)) {
          const w = mainShape(h, v);
          if (!(w > 1e-7)) continue;
          const fl = w * dO; sumMain += fl; main.push({ h, v, fl, dO });
        } else {
          const w = glowShape(h, v);
          if (!(w > 1e-7)) continue;
          const fl = w * dO; sumGlow += fl; glow.push({ h, v, fl, dO });
        }
      }
    }
    return { main, glow, sumMain, sumGlow, step };
  }
  function partitionBeam(cells, nLeaves) {
    if (!cells.length) return [];
    const total = cells.reduce((s, x) => s + x.fl, 0);
    let groups = [{ cells, flux: total, idx: 0 }], nextIdx = 1;
    while (groups.length < nLeaves) {
      let pick = -1, pf = -1;
      for (let i = 0; i < groups.length; i++) if (groups[i].cells.length > 1 && groups[i].flux > pf) { pf = groups[i].flux; pick = i; }
      if (pick < 0) break;
      const g = groups[pick], cs = g.cells;
      let h0 = Infinity, h1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (const b of cs) { if (b.h < h0) h0 = b.h; if (b.h > h1) h1 = b.h; if (b.v < v0) v0 = b.v; if (b.v > v1) v1 = b.v; }
      const axis = (h1 - h0) >= (v1 - v0) * 0.8 ? 'h' : 'v';
      cs.sort((a, b) => a[axis] - b[axis]);
      let acc = 0, cut = 0;
      for (let i = 0; i < cs.length - 1; i++) { acc += cs[i].fl; if (acc >= g.flux * 0.5) { cut = i + 1; break; } }
      if (!cut) cut = Math.max(1, Math.floor(cs.length / 2));
      const a = cs.slice(0, cut), b = cs.slice(cut);
      if (!a.length || !b.length) break;
      const fa = a.reduce((s, x) => s + x.fl, 0), fb = b.reduce((s, x) => s + x.fl, 0);
      groups.splice(pick, 1, { cells: a, flux: fa, idx: nextIdx++ }, { cells: b, flux: fb, idx: nextIdx++ });
    }
    return groups.map((g) => {
      let fl = 0, dO = 0, sh = 0, sv = 0;
      for (const b of g.cells) { fl += b.fl; dO += b.dO; sh += b.fl * b.h; sv += b.fl * b.v; }
      return { aimH: sh / fl, aimV: sv / fl, fluxRel: fl / total, flux: fl, area: dO,
        den: dO > 0 ? fl / dO : 0, idx: g.idx };
    });
  }

  function partitionGlow(cells, nLeaves) {
    if (!cells.length) return [];
    const total = cells.reduce((s, x) => s + x.fl, 0);
    const nRows = Math.max(1, Math.min(3, Math.floor(nLeaves / 2)));
    // split cells into equal-flux horizontal bands by v
    const byV = cells.slice().sort((a, b) => a.v - b.v || a.h - b.h);
    const rowFlux = total / nRows;
    const rows = Array.from({ length: nRows }, () => ({ cells: [], flux: 0 }));
    let r = 0, acc = 0;
    for (let i = 0; i < byV.length; i++) {
      const c = byV[i];
      rows[r].cells.push(c); rows[r].flux += c.fl; acc += c.fl;
      const leftCells = byV.length - i - 1, leftRows = nRows - r - 1;
      if (r < nRows - 1 && (acc >= rowFlux || leftCells <= leftRows)) { r++; acc = 0; }
    }
    for (let i = rows.length - 1; i >= 0; i--) if (!rows[i].cells.length) { rows.splice(i, 1); }
    // allocate leaf counts proportional to row flux, at least one each
    const counts = rows.map(() => 1);
    let rem = nLeaves - counts.length;
    const order = rows.map((row, i) => ({ i, f: row.flux })).sort((a, b) => b.f - a.f);
    while (rem > 0) { for (const o of order) { if (rem <= 0) break; counts[o.i]++; rem--; } }
    const out = [];
    rows.forEach((row, ri) => {
      const m = counts[ri];
      if (m <= 0) return;
      const cs = row.cells.slice().sort((a, b) => a.h - b.h || a.v - b.v);
      const rt = row.flux;
      let cur = [], cacc = 0, made = 0;
      for (let i = 0; i < cs.length; i++) {
        const c = cs[i]; cur.push(c); cacc += c.fl;
        const leftCells = cs.length - i - 1, leftGroups = m - made - 1;
        if (made < m - 1 && (cacc >= rt / m - 1e-12 || leftCells <= leftGroups)) {
          cacc = 0; made++;
          // finalize
          let fl = 0, dO = 0, sh = 0, sv = 0;
          for (const b of cur) { fl += b.fl; dO += b.dO; sh += b.fl * b.h; sv += b.fl * b.v; }
          out.push({ aimH: sh / fl, aimV: sv / fl, fluxRel: fl / total, flux: fl, area: dO, den: dO > 0 ? fl / dO : 0, idx: ri * 100 + made });
          cur = [];
        }
      }
      if (cur.length) {
        let fl = 0, dO = 0, sh = 0, sv = 0;
        for (const b of cur) { fl += b.fl; dO += b.dO; sh += b.fl * b.h; sv += b.fl * b.v; }
        out.push({ aimH: sh / fl, aimV: sv / fl, fluxRel: fl / total, flux: fl, area: dO, den: dO > 0 ? fl / dO : 0, idx: ri * 100 + made });
      }
    });
    return out;
  }

  function partitionMainGrid(cells, nRows, nCols) {
    if (!cells.length) return { chunks: [], nRows, nCols };
    const total = cells.reduce((s, x) => s + x.fl, 0);
    const byV = cells.slice().sort((a, b) => a.v - b.v || a.h - b.h);
    const rowFlux = total / nRows;
    const rows = Array.from({ length: nRows }, () => ({ cells: [], flux: 0 }));
    let r = 0, acc = 0;
    for (let i = 0; i < byV.length; i++) {
      const c = byV[i]; rows[r].cells.push(c); rows[r].flux += c.fl; acc += c.fl;
      const leftCells = byV.length - i - 1, leftRows = nRows - r - 1;
      if (r < nRows - 1 && (acc >= rowFlux || leftCells <= leftRows)) { r++; acc = 0; }
    }
    const chunks = [];
    let id = 0;
    rows.forEach((row, ri) => {
      if (!row.cells.length) return;
      const cs = row.cells.slice().sort((a, b) => a.h - b.h || a.v - b.v);
      const gFlux = Math.max(1e-12, row.flux / nCols);
      let cur = [], cacc = 0, made = 0;
      const finalize = () => {
        let fl = 0, dO = 0, sh = 0, sv = 0;
        for (const b of cur) { fl += b.fl; dO += b.dO; sh += b.fl * b.h; sv += b.fl * b.v; }
        if (fl > 0) chunks.push({ aimH: sh / fl, aimV: sv / fl, fluxRel: fl / total, flux: fl, area: dO, den: dO > 0 ? fl / dO : 0, idx: id++, row: ri, col: made });
        cur = [];
      };
      for (let i = 0; i < cs.length; i++) {
        const c = cs[i]; cur.push(c); cacc += c.fl;
        const leftCells = cs.length - i - 1, leftGroups = nCols - made - 1;
        if (made < nCols - 1 && (cacc >= gFlux - 1e-12 || leftCells <= leftGroups)) { made++; cacc = 0; finalize(); }
      }
      if (cur.length) finalize();
    });
    return { chunks, nRows, nCols };
  }

  function bowlRadius(d, b, rb) {
    // radial bowl q = A sqrt(x + d0), q = sqrt((y/ay)^2+(z/az)^2); first crossing along ray r*d
    const sr = Math.hypot(d[1] / b.ay, d[2] / b.az);
    if (!(sr > 1e-9)) return rb;
    const G = (r) => r * sr - b.A * Math.sqrt(Math.max(1e-12, r * d[0] + b.d0));
    if (!(G(rb) > 0)) return rb;
    let lo = 0, hi = rb;
    // find first sign change (scan coarse, as G can be non-monotonic near the axis)
    const NS = 48; let prev = G(0), rp = 0;
    for (let i = 1; i <= NS; i++) {
      const r = rb * i / NS, g = G(r);
      if (g >= 0) { lo = rp; hi = r; break; }
      rp = r; prev = g;
    }
    for (let it = 0; it < 40; it++) { const m = 0.5 * (lo + hi); if (G(m) >= 0) hi = m; else lo = m; }
    const rc = 0.5 * (lo + hi);
    const sc = 1.0;
    return Math.min(rb, rc * sc);
  }

  function tileSurf(src, S, env, keep, dIn, dOut, cornersIn, opts) {
    // cornersIn[0..3] are the clip corners; the rest are interior/edge checks
    const envI = RF.Geo.envInterval(env, S, dIn);
    const rb = envI && envI[0] <= envI[1] ? envI[1] : -1;
    if (!(rb > keep + 1e-3)) return null;
    const rBowl = bowlRadius(dIn, opts.bowl, rb);
    let R = Math.min(rBowl, rb - opts.margin);
    if (!(R > keep * 1.05)) return null;
    let built = null;
    for (let shr = 0; shr < 40 && R > keep * 1.02; shr++) {
      const P = V.madd(S, dIn, R);
      if (!RF.Geo.envInside(env, P, 1e-9) || V.dist(P, S) < keep * 1.02) { R *= 0.94; continue; }
      const Z = V.madd(P, dOut, 4000);
      const traceAll = (fq, only4) => {
        const out = [];
        for (let ci = 0; ci < (only4 ? 4 : cornersIn.length); ci++) {
          const cd = cornersIn[ci];
          const roots = RF.Geo.quadricRay(fq.A, fq.b, P, S, cd).filter((t) => t > 1e-6);
          if (!roots.length) return null;
          let t = Infinity;
          for (const x of roots) if (Math.abs(x - R) < Math.abs(t - R)) t = x;
          if (!(t > 0)) return null;
          const p = V.madd(S, cd, t);
          if (!RF.Geo.envInside(env, p, 1e-9) || V.dist(p, S) < keep * 1.02) return null;
          out.push(p);
        }
        return out;
      };
      // first pass with flat-ish curvture to estimate the aperture covariance in the facet frame
      let diVal = Infinity;
      if (opts.wantSigma > 0 && opts.T) {
        const fq0 = RF.Geo.facetQuadric(P, S, Z, Infinity);
        const pts0 = traceAll(fq0, true);
        if (!pts0) { R *= 0.94; continue; }
        const fr = RF.Solver.facetFrame(fq0);
        const apCov = RF.Solver.apertureCov({ kind: 'poly', pts3: pts0 }, P, fr.ex, fr.ey);
        const Zt = V.madd(P, dOut, opts.D / Math.max(0.2, dOut[0]));
        const sv = RF.Solver.solveVergence(opts.T, src, { P, S0: S, Z: Zt, apCov }, opts.wantSigma);
        if (sv.ok && isFinite(sv.di) && sv.di > 0) diVal = sv.di;
      }
      const fq = RF.Geo.facetQuadric(P, S, Z, diVal);
      const allPts = traceAll(fq, false);
      if (allPts && allPts.length >= 4) {
        const pts3 = allPts.slice(0, 4);
        let ok = true;
        try {
          const cand = { type: 'facet', id: 'tmp', P, S0: S, Z, flat: false, di: isFinite(diVal) && diVal < 1e300 ? diVal : 1e308,
            clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect' } };
          const C = RF.Geo.compile([cand]);
          for (const poly of RF.Geo.outline(C, 0)) for (const q of poly) {
            if (!RF.Geo.envInside(env, q, 1e-8) || V.dist(q, S) < keep * 1.01) { ok = false; break; }
          }
        } catch (e) { ok = false; }
        if (ok) { built = { P, Z, pts3, R, fq, di: isFinite(diVal) && diVal < 1e300 ? diVal : 1e308 }; break; }
      }
      R *= 0.95;
    }
    return built;
  }

  function solve(input, settings, tools) {
    const src = input.source, S = src.pos.slice(), env = input.envelope;
    const spec = input.spec || {};
    const conv = spec.conv || 'A';
    const keep = Math.max(env.keepOut || 0, settings.minDistance || 0, 1.05);
    const refl = input.limits && input.limits.reflectivity > 0 ? input.limits.reflectivity : 0.9;
    const budget = Math.max(1, Math.min(400, (input.limits && input.limits.maxFacets) || 100));

    // bowl parameters from the envelope around the source
    const rFwd = Math.max(1, RF.Geo.envInterval(env, S, [1, 0, 0])[1]);
    const rBack = Math.max(1, RF.Geo.envInterval(env, S, [-1, 0, 0])[1]);
    const rYp = Math.max(1, RF.Geo.envInterval(env, S, [0, 1, 0])[1]);
    const rYm = Math.max(1, RF.Geo.envInterval(env, S, [0, -1, 0])[1]);
    const rZp = Math.max(1, RF.Geo.envInterval(env, S, [0, 0, 1])[1]);
    const rZm = Math.max(1, RF.Geo.envInterval(env, S, [0, 0, -1])[1]);
    const ay = Math.max(1, Math.min(rYp, rYm)), az = Math.max(1, Math.min(rZp, rZm));
    const d0 = Math.max(0.2, 1.0 * rBack);
    const xf = Math.max(0.1, 0.72 * rFwd);
    const A = 0.88 / Math.sqrt(xf + d0);
    const ayB = Math.pow(ay, 0.75) * Math.pow(az, 0.25);
    const azB = Math.pow(ay, 0.25) * Math.pow(az, 0.75);
    const opts = { margin: 1.5, bowl: { ay: ayB, az: azB, A, d0 } };
    const Tt = RF.Engine.targetFrame(input.target), Dtar = Math.max(1, Tt.C[0] - S[0]);
    const ANCH = 0.55;
    // emission band in polar angle around +x (source axis is +x for these bulbs)
    const thMin = 55 * D2R, thMax = 120 * D2R;
    // choose grid rows x cols for budget; reserve K small emission cells for the upper glow
    const K = Math.max(1, Math.min(budget - 1, Math.round(budget * 0.10)));
    const nMainBudget = Math.max(1, budget - K);
    const nrow = Math.max(1, Math.round(Math.sqrt(nMainBudget * (thMax - thMin) / Math.PI)));
    const ncol = Math.max(1, Math.floor(nMainBudget / nrow));
    const nMain = nrow * ncol;
    const uHi = Math.cos(thMin), uLo = Math.cos(thMax);
    const duAll = uHi - uLo;
    const gt = makeTargetGrid(spec);
    const fGlowT = gt.sumGlow / Math.max(1e-12, gt.sumMain + gt.sumGlow);
    const rGlow = clamp(fGlowT * nMain / Math.max(1e-9, K * (1 - fGlowT)), 0.03, 1.5);
    const fracGlow = (K * rGlow) / (nMain + K * rGlow);
    const duGlow = duAll * fracGlow;
    const uLoMain = uLo + duGlow;

    // emission cells: main band + a thin back ring split into K small glow cells
    const cells = [];
    const addCell = (ua, ub, pa, pb, pool, row, col) => {
      const tc = Math.acos(0.5 * (ua + ub)), pc = 0.5 * (pa + pb);
      const dIn = [Math.cos(tc), Math.sin(tc) * Math.cos(pc), Math.sin(tc) * Math.sin(pc)];
      let fl = 0;
      const nu = 4, np = 4;
      for (let iu = 0; iu < nu; iu++) {
        const u = ua + (ub - ua) * (iu + 0.5) / nu, t = Math.acos(clamp(u, -1, 1)), st = Math.sin(t);
        for (let ip = 0; ip < np; ip++) {
          const p = pa + (pb - pa) * (ip + 0.5) / np;
          const d = [u, st * Math.cos(p), st * Math.sin(p)];
          fl += srcRel(src, d) * (ub - ua) / nu * (pb - pa) / np;
        }
      }
      cells.push({ pool, row, col, ta: Math.acos(clamp(ua, -1, 1)), tb: Math.acos(clamp(ub, -1, 1)), pa, pb, dIn, fluxRel: fl, omega: Math.abs((ub - ua) * (pb - pa)) });
    };
    for (let r = 0; r < nrow; r++) {
      const ua = uHi + (uLoMain - uHi) * r / nrow, ub = uHi + (uLoMain - uHi) * (r + 1) / nrow;
      for (let c = 0; c < ncol; c++) {
        const pa = -Math.PI + 2 * Math.PI * c / ncol, pb = -Math.PI + 2 * Math.PI * (c + 1) / ncol;
        addCell(ua, ub, pa, pb, 'main', r, c);
      }
    }
    for (let c = 0; c < K; c++) {
      const pa = -Math.PI + 2 * Math.PI * c / K, pb = -Math.PI + 2 * Math.PI * (c + 1) / K;
      addCell(uLo, uLo + duGlow, pa, pb, 'glow', 0, c);
    }
    const totalRel = cells.reduce((s, c) => s + c.fluxRel, 0);
    const mainIdx = cells.map((c, i) => c.pool === 'main' ? i : -1).filter((i) => i >= 0);
    const glowIdx = cells.map((c, i) => c.pool === 'glow' ? i : -1).filter((i) => i >= 0);
    const mainGrid = partitionMainGrid(gt.main, nrow, ncol);
    const chunksMain = mainGrid.chunks;
    const chunksGlow = partitionGlow(gt.glow, glowIdx.length);
    const chunks = new Array(cells.length);
    let dbg = '';
    // assign main rows: highest-density target band -> front (largest-radius) emission row
    const rowDen = Array.from({ length: nrow }, () => ({ sum: 0, n: 0 }));
    for (const ch of chunksMain) if (ch.row >= 0 && ch.row < nrow) { rowDen[ch.row].sum += ch.den; rowDen[ch.row].n++; }
    const targetRows = rowDen.map((x, r) => ({ r, den: x.n ? x.sum / x.n : 0 })).sort((a, b) => b.den - a.den || a.r - b.r);
    // Exact vertical source-fan support (degrees) for a cell surface aimed at (ah, av).
    const supportAt = (P, ah, av) => {
      if (src.shape !== 'cylinder') return 0.5;
      const dOut = RF.FarField.dirOf(ah, av, conv);
      const Z = V.madd(P, dOut, 4000);
      const fq = RF.Geo.facetQuadric(P, S, Z, Infinity);
      const rsr = V.dist(P, S), hh = 1e-4 * Math.max(rsr, 1e-9), aa = V.norm(src.axis);
      const J = [0, 0, 0];
      for (let a = 0; a < 3; a++) {
        const dl = [0, 0, 0]; dl[a] = hh;
        const p1 = RF.Solver.land(Tt, V.add(S, dl), P, fq.n);
        const p2 = RF.Solver.land(Tt, V.sub(S, dl), P, fq.n);
        if (p1 && p2) J[a] = (p1[1] - p2[1]) / (2 * hh);
      }
      const ga = V.dot(J, aa), gg = V.dot(J, J), perp = Math.sqrt(Math.max(0, gg - ga * ga));
      return (src.radius * perp + 0.5 * (src.length || 0) * Math.abs(ga)) * (R2D / Dtar);
    };
    const cellP = (c) => {
      const rb = RF.Geo.envInterval(env, S, c.dIn)[1];
      const r = Math.max(0.1, Math.min(bowlRadius(c.dIn, opts.bowl, rb), rb - opts.margin));
      return V.madd(S, c.dIn, r);
    };
    // Source skin points whose reflected rays bound the real (curved, aberrated) tile.
    const srcPts = [];
    if (src.shape === 'cylinder') {
      const aa = V.norm(src.axis);
      const b1 = V.basis(aa)[0], b2 = V.cross(aa, b1);
      const L = src.length || 0, R = src.radius || 0;
      for (const ax of [-0.5 * L, 0, 0.5 * L]) {
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          srcPts.push(V.add(S, V.add(V.mul(aa, ax), V.add(V.mul(b1, R * Math.cos(a)), V.mul(b2, R * Math.sin(a))))));
        }
      }
      srcPts.push(V.add(S, V.mul(aa, -0.5 * L)), V.add(S, V.mul(aa, 0.5 * L)));
    } else {
      srcPts.push(S.slice());
    }
    const supCache = new Map();
    const supOf = (ci, ch) => {
      const key = ci + ':' + ch.idx;
      if (supCache.has(key)) return supCache.get(key);
      const v = supportAt(cellP(cells[ci]), ch.aimH, ch.aimV);
      supCache.set(key, v);
      return v;
    };
    for (let r = 0; r < nrow; r++) {
      const ecells = mainIdx.filter((i) => cells[i].row === r).sort((a, b) => cells[a].col - cells[b].col);
      const tr = targetRows[r] ? targetRows[r].r : r;
      const tchunks = chunksMain.filter((c2) => c2.row === tr);
      tchunks.forEach((ch, i) => {
        const cl = cutLine(ch.aimH);
        const nearTop = Math.exp(-(((ch.aimV - (cl - 0.5)) / 1.8) ** 2));
        const critH = Math.exp(-(((ch.aimH + 2.5) / 4.5) ** 2));
        const critR = Math.exp(-(((ch.aimH - 2.0) / 5.0) ** 2));
        ch._prio = (0.25 + 2.6 * critH + 0.7 * critR) * (0.35 + nearTop) + 0.001 * (ch.den || 0);
        ch._key = ch.idx;
      });
      tchunks.sort((a, b) => b._prio - a._prio || a._key - b._key);
      const rem = ecells.slice();
      const pairs = [];
      for (const ch of tchunks) {
        if (!rem.length) break;
        let bi = 0, bs = Infinity;
        for (let j = 0; j < rem.length; j++) {
          const sv = supOf(rem[j], ch);
          if (sv < bs - 1e-9) { bs = sv; bi = j; }
        }
        const ci = rem.splice(bi, 1)[0];
        pairs.push([ci, ch]);
      }
      for (const [ci, ch] of pairs) chunks[ci] = ch;
      if (rem.length && tchunks.length) for (const ci of rem) chunks[ci] = tchunks[tchunks.length - 1];
    }
    // glow pool: keep density/capacity matching among the small glow ring cells
    const capOf = (c) => {
      const rb = RF.Geo.envInterval(env, S, c.dIn)[1];
      const r = Math.max(0.1, Math.min(bowlRadius(c.dIn, opts.bowl, rb), rb - opts.margin));
      return r * r * (c.omega || 1e-4);
    };
    const sortedGcells = glowIdx.slice().sort((a, b) => capOf(cells[b]) - capOf(cells[a]) || a - b);
    const sortedGchunks = chunksGlow.slice().sort((a, b) => b.den - a.den || a.idx - b.idx);
    const ng = Math.min(sortedGcells.length, sortedGchunks.length);
    for (let i = 0; i < ng; i++) chunks[sortedGcells[i]] = sortedGchunks[i];
    for (let i = ng; i < sortedGcells.length; i++) chunks[sortedGcells[i]] = sortedGchunks[sortedGchunks.length - 1];
    dbg += ' mainRows ' + targetRows.map((x) => x.r + ':' + x.den.toFixed(2)).join(',');
    // Build surfaces
    const surfaces = [];
    const expandU = 0.002, expandP = 0.002;
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k], ch = chunks[k];
      if (!ch) continue;
      const aimH = clamp(ch.aimH, -40, 40);
      const cl = cutLine(aimH);
      let aimV = clamp(ch.aimV, -12, 10);
      const topish = c.pool === 'glow' || ch.aimV > cl - 1.8;
      const capDeg = c.pool === 'glow' ? 8.0 : (topish ? 8.0 : 4.0);
      const u1 = Math.cos(c.ta), u2 = Math.cos(c.tb), du = u2 - u1;
      const uA = clamp(u1 - du * expandU, -1, 1), uB = clamp(u2 + du * expandU, -1, 1);
      const pA = c.pa - (c.pb - c.pa) * expandP, pB = c.pb + (c.pb - c.pa) * expandP;
      const dirAt = (u, p) => { const t = Math.acos(clamp(u, -1, 1)), st = Math.sin(t); return [u, st * Math.cos(p), st * Math.sin(p)]; };
      const order4 = [dirAt(uA, pA), dirAt(uB, pA), dirAt(uB, pB), dirAt(uA, pB)];
      const extra = [];
      const G = 4;
      for (let iu = 0; iu <= G; iu++) for (let ip = 0; ip <= G; ip++) {
        if ((iu === 0 || iu === G) && (ip === 0 || ip === G)) continue;
        const u = uA + (uB - uA) * iu / G, p = pA + (pB - pA) * ip / G;
        extra.push(dirAt(u, p));
      }
      let b = null;
      for (let pass = 0; pass < 5; pass++) {
        const dOut = RF.FarField.dirOf(aimH, aimV, conv);
        const sigDeg = Math.min(capDeg, Math.sqrt(Math.max(0, ch.area) / (2 * Math.PI)) * R2D);
        let gMul = 1.0;
        if (c.pool === 'glow') gMul = ch.aimV < 0.9 ? 1.50 : (ch.aimV < 2.2 ? 1.45 : 0.85);
        const wantSigma = Dtar * D2R * sigDeg * gMul;
        const fopts = Object.assign({}, opts, { wantSigma, T: Tt, D: Dtar });
        b = tileSurf(src, S, env, keep, c.dIn, dOut, order4.concat(extra), fopts);
        if (!b || c.pool !== 'main') break;
        // Measure the real curved-facet vertical support by sampling source skin points
        // across the aperture (tileModel's linear support misses coma/aberration).
        const fr = RF.Solver.facetFrame(b.fq);
        const loc = b.pts3.map((q) => { const dq = V.sub(q, b.P); return [V.dot(dq, fr.ex), V.dot(dq, fr.ey)]; });
        const apPts = [];
        for (let ia = 0; ia <= 2; ia++) for (let ib = 0; ib <= 2; ib++) {
          const ss = ia / 2, tt = ib / 2, w0 = (1 - ss) * (1 - tt), w1 = ss * (1 - tt), w2 = ss * tt, w3 = (1 - ss) * tt;
          const lx = w0 * loc[0][0] + w1 * loc[1][0] + w2 * loc[2][0] + w3 * loc[3][0];
          const ly = w0 * loc[0][1] + w1 * loc[1][1] + w2 * loc[2][1] + w3 * loc[3][1];
          const sp = RF.Solver.surfPoint(b.fq, b.P, fr.ex, fr.ey, lx, ly);
          if (sp) apPts.push(sp);
        }
        let trueVmax = -1e9;
        for (const ap of apPts) for (const qs of srcPts) {
          const dv = V.sub(ap.X, qs), dl = V.len(dv);
          if (!(dl > 1e-9)) continue;
          const rr = V.reflect(V.mul(dv, 1 / dl), ap.n);
          if (!(rr[0] > 1e-6)) continue;
          const hv = RF.FarField.hvOf(rr, conv);
          if (hv[1] > trueVmax) trueVmax = hv[1];
        }
        if (!(trueVmax > -1e8)) break;
        const need = trueVmax - ANCH - cl;
        if (need > 0.015) { aimV -= need; continue; }
        break;
      }
      if (!b) continue;
      // Trim the collected flux of two over-bright regions by shrinking only the output clip
      // (the quadric and focus chosen by tileSurf stay untouched, so beam shape/curvature is stable):
      //  - the near-right upper-glow cell when it is focused on the target (b.di near Dtar) rather than
      //    strongly defocused, where it otherwise overfills the 1.5U right line and the 2U-10U sky cap;
      //  - the lower-left main cells just below the cut-off that overfill the 0.86D 3.5L maximum.
      let pts3 = b.pts3;
      let shrink = 1.0;
      if (c.pool === 'glow' && ch.aimH > -0.5 && ch.aimH < 7.0 && ch.aimV > 0.75 && ch.aimV < 2.0 && b.di > 0.5 * Dtar) shrink = 0.15;
      if (c.pool === 'main' && ch.aimH > -6.0 && ch.aimH < 0.0 && ch.aimV > -2.6 && ch.aimV < -0.8) shrink = 0.80;
      if (shrink < 1) {
        const cen = [0, 1, 2].map((i) => 0.25 * (pts3[0][i] + pts3[1][i] + pts3[2][i] + pts3[3][i]));
        const ls = Math.sqrt(shrink);
        pts3 = pts3.map((q) => V.add(cen, V.mul(V.sub(q, cen), ls)));
      }
      surfaces.push({
        type: 'facet', id: 'F' + k, group: 'A', P: b.P, S0: S.slice(), Z: b.P.map((x, i) => x + (b.Z[i] - b.P[i])),
        flat: false, di: b.di, clip: { kind: 'poly', pts3 },
        optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
      });
    }
    // Curtain just in front of the source blocks direct forward spill (glare/shield);
    // placed closer than the emission band so it never shadows the bowl and stays clear of the keep-out.
    const xsh = Math.min(0.45 * rFwd, keep * 1.9);
    const rsh = Math.min(0.75 * xsh, 0.7 * ay, 0.7 * az);
    if (xsh > keep * 1.15 && rsh > 0.5) {
      surfaces.push({ type: 'plane', id: 'Svis', P: [S[0] + xsh, S[1], S[2]], n: [-1, 0, 0],
        clip: { kind: 'disc', r: rsh }, optics: { interaction: 'absorb' } });
    }
    tools.progress && tools.progress(1);
    if (tools.preview) tools.preview(surfaces, { label: 'faceted low beam', needs: { bounces: 2 } });
    const nSpec = surfaces.filter((s) => s.optics && s.optics.interaction === 'reflect').length;
    const nAbs = surfaces.length - nSpec;
    return { surfaces, notes: ['reflect facets ' + nSpec + '/' + budget + ' (+' + nAbs + ' absorber) main ' + nMain + ' glow ' + K + dbg] };
  }

  RF.Solvers.register({
    id: 'hl-facet-v1', name: 'Faceted low beam v1', version: '0.2', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    ],
    solve,
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
