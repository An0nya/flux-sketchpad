/* Flux headlamp bench: mistral5flash-hl-v14-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-mistral5flash-hl-v14-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Deterministic, tolerance-selected facet reflector for fixed halogen filaments. */
(function (root) {
  'use strict';
  const RF = root.RF, V = RF.V, D2R = Math.PI / 180;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), norm = (a) => V.norm(a), add = (a, b) => V.add(a, b), sub = (a, b) => V.sub(a, b), mul = (a, s) => V.mul(a, s);
  function clean3(p) { const out = []; for (const q of p) if (!out.length || V.dist(q, out[out.length - 1]) > 1e-6) out.push(q); if (out.length > 1 && V.dist(out[0], out[out.length - 1]) < 1e-6) out.pop(); return out; }
  function design(input, opts) {
    opts = opts || {}; const S = input.source.pos.slice(), env = input.envelope, keep = env.keepOut || 0, c = env.center, h = env.half, backX = c[0] - h[0], frontX = c[0] + h[0], depth = frontX - backX, rimX = frontX - Math.max(1.5, depth * 0.025);
    if (!RF.Geo.envInside(env, S, 0)) return { surfaces: [], error: 'source outside' };
    function rMax(f) { const vertex = S[0] - f; if (!RF.Geo.envInside(env, [vertex, S[1], S[2]], 0)) return 0; const rx = rimX > vertex ? Math.sqrt(Math.max(0, 4 * f * (rimX - vertex))) : 0, inside = (r) => { const x = vertex + r * r / (4 * f); return [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([y, z]) => RF.Geo.envInside(env, [x, S[1] + y * r, S[2] + z * r], -1e-8) && Math.hypot(x - S[0], y * r, z * r) >= keep + 0.05); }; let lo = 0, hi = Math.max(0.01, Math.min(rx, Math.max(h[1], h[2]) * 1.5)); if (!inside(hi)) for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (inside(m)) lo = m; else hi = m; } else lo = hi; return lo; }
    let f = keep + 2, rim = -1; const bd = Math.max(keep + 2, S[0] - backX); for (let i = 0; i <= 36; i++) { const ff = Math.max(keep + 1.5, bd * (0.18 + 0.8 * i / 36)); if (ff <= keep) continue; const r = rMax(ff); if (r > rim) { rim = r; f = ff; } }
    rim *= opts.aperture || 0.985; if (!(rim > 2) || !(f > keep)) return { surfaces: [], error: 'no reflector fits' };
    const vertex = S[0] - f, actualRimX = vertex + rim * rim / (4 * f), thetaMin = Math.atan2(rim, Math.max(0.05, actualRimX - S[0]));
    const backing = { type: 'rev', id: 'BlackBack', O: [vertex, S[1], S[2]], W: [1, 0, 0], ref: [0, 1, 0], seg: { kind: 'conic', zv: 0, R: 2 * f, k: -1, r0: 0, r1: rim * 1.001 }, front: -1, optics: { interaction: 'absorb' } }, surfaces = [backing];
    if (opts.cap !== false) { const cd = keep + 0.75, x = S[0] + cd, R = cd * Math.tan(Math.min(84 * D2R, thetaMin + 2 * D2R)), clip = { kind: 'disc', r: R }; surfaces.push({ type: 'plane', id: 'BulbShield', P: [x, S[1], S[2]], n: [-1, 0, 0], clip, optics: { interaction: 'absorb' } }); }
    const budget = Math.max(1, input.limits.maxFacets | 0), nSign = opts.nSign === undefined ? (budget >= 16 ? 12 : 0) : opts.nSign, cellBudget = Math.max(1, budget - (opts.overlayCount || 0)); let nPhi = Math.max(3, opts.nPhi || Math.floor(budget / 6)), nRings = Math.min(6, Math.max(1, budget));
    while (nRings * nPhi > cellBudget && nPhi > 2) nPhi--; while (nRings * nPhi > cellBudget && nRings > 1) nRings--;
    // Equal-flux polar rings for the actual source distribution.
    const NT = 2048, th = new Float64Array(NT + 1), cdf = new Float64Array(NT + 1); for (let i = 0; i <= NT; i++) th[i] = thetaMin + (Math.PI - thetaMin) * i / NT;
    for (let i = 1; i <= NT; i++) { const a = RF.Source.intensity(input.source, th[i - 1]) * Math.sin(th[i - 1]), b = RF.Source.intensity(input.source, th[i]) * Math.sin(th[i]); cdf[i] = cdf[i - 1] + 0.5 * (a + b) * (th[i] - th[i - 1]); }
    const total = cdf[NT], thetaAt = (f) => { const target = f * total; let lo = 0, hi = NT; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cdf[m] < target) lo = m; else hi = m; } return th[lo] + (th[hi] - th[lo]) * (target - cdf[lo]) / Math.max(1e-30, cdf[hi] - cdf[lo]); };
    const tb = [thetaMin]; for (let i = 1; i < nRings; i++) tb.push(thetaAt(i / nRings)); tb.push(Math.PI);
    const dir = (t, p) => [Math.cos(t), Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p)];
    const radius = (t) => 2 * f / Math.max(1e-6, 1 - Math.cos(t));
    function facet(id, ta, tb0, pa, pb, hAim, vAim, sign, bias, tag) {
      const tc = (ta + tb0) / 2, pc = (pa + pb) / 2, dc = dir(tc, pc), aim = RF.FarField.dirOf(hAim, vAim, input.spec && input.spec.conv || 'A');
      for (const shrink0 of [1, 0.985, 0.96, 0.92, 0.85, 0.75]) {
        const shrink = clamp(shrink0 + (bias || 0), 0.5, 1);
        const P = add(S, mul(dc, radius(tc) * shrink)), Z = add(P, mul(aim, Math.max(1000, input.target.distance || 25000))), fq = RF.Geo.facetQuadric(P, S, Z, opts.flat ? null : 1e308);
        const corners = [[ta, pa], [tb0, pa], [tb0, pb], [ta, pb]].map(([t, p]) => { const d = dir(t, p), roots = RF.Geo.quadricRay(fq.A, fq.b, P, S, d).filter((x) => x > 0); if (!roots.length) return null; const want = radius(t) * shrink; return add(S, mul(d, roots.reduce((m, x) => Math.abs(x - want) < Math.abs(m - want) ? x : m, Infinity))); });
        if (corners.some((p) => !p)) continue; const pts3 = clean3(corners); if (pts3.length < 3) continue;
        const surf = { type: 'facet', id, group: 'A', P, S0: S.slice(), Z, flat: !!opts.flat, di: opts.flat ? null : 1e308, clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false }, info: Object.assign({ aim: [hAim, vAim], sign: !!sign }, tag || {}) };
        let ok = RF.Geo.envInside(env, P, -1e-8) && V.dist(P, S) >= keep + 0.03; if (ok) for (const p of pts3) if (!RF.Geo.envInside(env, p, -1e-8) || V.dist(p, S) < keep + 0.03) { ok = false; break; }
        if (ok) { try { const G = RF.Geo.compile([surf]); for (const poly of RF.Geo.outline(G, 0)) for (const p of poly) if (!RF.Geo.envInside(env, p, 1e-7 * Math.max(...h)) || V.dist(p, S) < keep * (1 - 1e-6)) { ok = false; break; } } catch (e) { ok = false; } }
        if (ok) return surf;
      }
      return null;
    }
    const signCells = new Set(opts.signCells || [0, 4, 8, 12]), signs = opts.signs || [[-8, 4], [8, 4], [-4, 2], [4, 2], [1.1, 0.5], [1.8, 0.5], [2.5, 0.5], [2.9, 0.5], [1.1, 1.5], [1.8, 1.5], [2.5, 1.5], [2.9, 1.5]], signFractions = opts.signFractions || [0.18, 0.18, 0.18, 0.18, 0.14, 0.14, 0.14, 0.14, 0.28, 0.28, 0.28, 0.28];
    const cells = [], keyOf = (r, j) => r + ':' + j;
    function mainAim(r, j) {
      const q = 2 * (j + 0.5) / nPhi - 1, sg = Math.sign(q) || 1; let hh, vv;
      if (r === 0) { hh = 2 + 10 * sg * Math.pow(Math.abs(q), 3); vv = -1.45; } else if (r === 1) { hh = 2 + 16 * sg * Math.pow(Math.abs(q), 2); vv = -1.8; } else if (r === 2) { hh = 20 * q; vv = -2.2; } else if (r === 3) { hh = 22 * q; vv = -3.1; } else if (r === 4) { hh = 22 * q; vv = -3.8; } else { hh = 18 * q; vv = -3.0; }
      if (hh < 0) vv -= (opts.leftDrop === undefined ? 0.9 : opts.leftDrop) * Math.min(1, -hh / 2); else if (hh > 0) vv -= (opts.rightDrop === undefined ? 0.6 : opts.rightDrop) * Math.min(1, hh / 2);
      vv += opts.ringDrops && opts.ringDrops[r] || 0; if (opts.aimCorrection) { const hv = opts.aimCorrection(r, j, hh, vv); hh = hv[0]; vv = hv[1]; } return [hh, vv];
    }
    for (let r = 0; r < nRings && cells.length < cellBudget; r++) for (let j = 0; j < nPhi && cells.length < cellBudget; j++) {
      if (opts.disableRings && opts.disableRings.includes(r)) continue;
      if (opts.disableCells && opts.disableCells.includes(r + ':' + j)) continue;
      const ta = tb[r], tb0 = tb[r + 1], pa = 2 * Math.PI * j / nPhi, pb = 2 * Math.PI * (j + 1) / nPhi, hv = mainAim(r, j);
      cells.push({ r, j, ta, tb0, pa, pb, hh: hv[0], vv: hv[1] });
    }
    const signAt = new Map(), ns = Math.min(nSign, signs.length);
    if (opts.matchSigns) {
      const available = cells.filter((c) => c.r <= 2), used = new Set(), order = Array.from({ length: ns }, (_, i) => i).sort((a, b) => (a >= (opts.dedicatedStart === undefined ? 12 : opts.dedicatedStart) ? 1 : 0) - (b >= (opts.dedicatedStart === undefined ? 12 : opts.dedicatedStart) ? 1 : 0) || Math.abs(signs[a][0]) - Math.abs(signs[b][0]) || a - b);
      for (const si of order) {
        let best = null, bestCost = Infinity; const pref = opts.signPreferredRings ? opts.signPreferredRings[si] : (si < 4 ? 0 : si < 8 ? 1 : 0);
        for (const c of available) { const key = keyOf(c.r, c.j); if (used.has(key)) continue; const dh = c.hh - signs[si][0], dv = c.vv - Math.min(0, signs[si][1]), cost = dh * dh + (opts.matchRingWeight === undefined ? 0.35 : opts.matchRingWeight) * (c.r - pref) ** 2 + 0.002 * dv * dv; if (cost < bestCost) { bestCost = cost; best = c; } }
        if (best) { const key = keyOf(best.r, best.j); used.add(key); signAt.set(key, si); }
      }
    } else {
      let si = 0; for (let r = 0; r <= 2 && si < ns; r++) for (let j = 0; j < nPhi && si < ns; j++) if (signCells.has(j % 16)) signAt.set(keyOf(r, j), si++);
    }
    if (opts.split) {
      let overlays = 0; for (const si of signAt.values()) if (si < (opts.overlayCount || 0)) overlays++;
      const splitBudget = Math.max(0, (input.limits.maxFacets | 0) - cells.length - overlays), scanDistance = (h) => Math.min(...[-1.5, -2.5, -3.5].map((x) => Math.abs(h - x))), central = opts.splitCells ? opts.splitCells.map((key) => cells.find((c) => keyOf(c.r, c.j) === key)).filter(Boolean) : cells.filter((c) => c.r <= 2 && c.hh > -6 && c.hh < 2).sort((a, b) => scanDistance(a.hh) - scanDistance(b.hh) || a.r - b.r || a.j - b.j).slice(0, opts.splitCentral || 0), wide = cells.filter((c) => !signAt.has(keyOf(c.r, c.j)) && c.r >= 1 && c.r <= 4 && c.hh < -5).sort((a, b) => Math.abs(a.hh + 10) - Math.abs(b.hh + 10) || a.r - b.r || a.j - b.j), ordered = central.concat(wide), selected = new Set(); let used = 0;
      for (const c of ordered) { const key = keyOf(c.r, c.j); if (selected.has(key)) continue; const parts = opts.splitFactors && opts.splitFactors[key] || 2, cost = (parts - 1) * (1 + (signAt.has(key) && signAt.get(key) < (opts.overlayCount || 0) ? 1 : 0)); if (used + cost > splitBudget) continue; selected.add(key); used += cost; }
      if (selected.size) { const expanded = []; for (const c of cells) { const key = keyOf(c.r, c.j); if (!selected.has(key)) { expanded.push(c); continue; } const parts = opts.splitFactors && opts.splitFactors[key] || 2; for (let k = 0; k < parts; k++) expanded.push(Object.assign({}, c, { pa: c.pa + (c.pb - c.pa) * k / parts, pb: c.pa + (c.pb - c.pa) * (k + 1) / parts, sub: k })); } cells.length = 0; cells.push(...expanded); }
    }
    let placed = 0;
    for (const c of cells) {
      const { r, j, ta, tb0, pa, pb, hh, vv } = c, key = keyOf(r, j), si = signAt.has(key) ? signAt.get(key) : -1;
      if (si >= 0) {
        const overlay = si < (opts.overlayCount || 0);
        if (overlay) { const host = facet('A' + placed++, ta, tb0, pa, pb, hh, vv, false, 0, { ring: r, sector: j, sub: c.sub || 0 }); if (host) surfaces.push(host); }
        let [sh, sv] = signs[si]; if (opts.signAimCorrection) { const hv = opts.signAimCorrection(si, sh, sv); sh = hv[0]; sv = hv[1]; }
        const tc = (ta + tb0) / 2, pc = (pa + pb) / 2, frac = opts.signFractions ? opts.signFractions[si] : (opts.signFraction || signFractions[si]), da = (tb0 - ta) * frac / 2, dp = (pb - pa) * frac / 2;
        const surf = facet('U' + placed++, tc - da, tc + da, pc - dp, pc + dp, sh, sv, true, overlay ? (opts.overlayBias === undefined ? -0.06 : opts.overlayBias) : 0, { ring: r, sector: j, sub: c.sub || 0, signIndex: si, hostAim: [hh, vv] }); if (surf) surfaces.push(surf); continue;
      }
      const surf = facet('A' + placed++, ta, tb0, pa, pb, hh, vv, false, 0, { ring: r, sector: j, sub: c.sub || 0 }); if (surf) surfaces.push(surf);
    }
    return { surfaces, f, rim, thetaMin, placed: placed, backing, tb };
  }
  // ---------- deterministic spec tracing and calibration ----------
  function problemOf(input, tools) {
    const sp = input.spec;
    if (tools && tools.scene) {
      const p = RF.U.deepCopy(tools.scene);
      p.modeD = p.modeD || {}; p.modeD.aimMode = 'design'; p.modeD.aimBox = null; p.modeD.aimTol = 0;
      if (sp && sp.aim) p.modeD.itemReaim = sp.aim.itemReaim === undefined ? 0.25 : sp.aim.itemReaim;
      return p;
    }
    if (!sp) return null;
    const md = { preset: sp.preset, items: RF.U.deepCopy(sp.items || []), conv: sp.conv || 'A', kernel: sp.kernel || 0.229, step: sp.step || 0.05,
      distance: sp.measure && isFinite(sp.measure.distance) ? sp.measure.distance : 0, traffic: sp.traffic || 'RHT', aimMode: 'design', aimLine: sp.aim ? sp.aim.line : -0.4,
      aimScan: sp.aim ? sp.aim.scan : 1.5, aimBox: null, aimTol: 0, itemReaim: sp.aim && sp.aim.itemReaim !== undefined ? sp.aim.itemReaim : 0.25 };
    return { source: input.source, target: input.target, envelope: input.envelope, sim: { seed: input.seed | 0, bounces: Math.max(3, input.limits.bounces || 3), floor: 0.01, res: input.target.res || 100 }, mode: 'D', modeD: md, modeA: { paint: input.paint ? input.paint.cells : [] } };
  }
  function guidedTrace(problem, surfaces, N) {
    const md = RF.U.deepCopy(problem.modeD); md.distance = 0;
    const sc = Object.assign({}, problem, { modeD: md, sim: Object.assign({}, problem.sim, { bounces: Math.max(3, problem.sim.bounces || 0) }) }), win = RF.Spec.windowOf(md), step = md.step || 0.1;
    const fine = Object.assign(RF.Spec.gridOpts(sc, 0), { win, step }), wide = RF.Spec.wideOpts(sc, 0); wide.win = [Math.min(wide.win[0], win[0]), Math.max(wide.win[1], win[1]), Math.min(wide.win[2], win[2]), Math.max(wide.win[3], win[3])];
    const P = RF.Engine.prepare(sc, surfaces); P.ffStreams = [fine, wide]; P.guideLearn = true;
    const n0 = N >= 312500 ? Math.min(N, 312500) : Math.min(N, Math.max(100000, Math.floor(N / 4))); let c = RF.Engine.newCtx(P, n0, 0); RF.Engine.traceRange(c, 0, n0); c.next = n0; c.done = true;
    while (c.N < N) { const n1 = c.N, g = RF.Engine.buildGuide(c); c = RF.Engine.extend(c, Math.min(N, 2 * n1), g); RF.Engine.traceRange(c, n1, c.N); c.next = c.N; c.done = true; }
    const G = RF.FarField.build(c, fine), W = RF.FarField.build(c, wide), ev = RF.Spec.evaluate(G, md); return { G, W, ev, c };
  }
  const SIGN_TARGETS = [[-8, 4], [8, 4], [-4, 2], [4, -1.3], [1.1, 0.5], [1.8, 0.5], [2.5, 0.5], [2.9, 0.5], [1.1, 1.5], [1.8, 1.5], [2.5, 1.5], [2.9, 1.5], [-4, 0], [-8, 0], [-3.5, -1.0]];
  function parametersOf(input, p) {
    const budget = Math.max(1, input.limits.maxFacets | 0); let nSign = p.nSign === undefined ? (budget >= 45 ? 15 : budget >= 36 ? 12 : budget >= 24 ? 8 : budget >= 16 ? 4 : 0) : Math.max(0, Math.min(15, p.nSign | 0));
    const signs = SIGN_TARGETS.slice(0, nSign), base = [0.20, 0.20, p.sign2, 0.30, 0.18 * p.rightScale, 0.18 * p.rightScale, 0.18 * p.rightScale, 0.18 * p.rightScale, p.right15Fraction === undefined ? 0.12 : p.right15Fraction, p.right15Fraction === undefined ? 0.12 : p.right15Fraction, p.right15Fraction === undefined ? 0.12 : p.right15Fraction, p.right15Fraction === undefined ? 0.12 : p.right15Fraction, 0.12, 0.24, 0.12];
    if (p.right3 && nSign === 15) { const f = p.right3Fraction === undefined ? (p.right15Fraction === undefined ? 0.12 : p.right15Fraction) : p.right3Fraction; signs.splice(8, 4, [1.2, 1.5], [2.1, 1.5], [2.9, 1.5]); base.splice(8, 4, f, f, f); nSign--; }
    if (p.removeTargets) for (const key of p.removeTargets) { const [h, v] = key.split(',').map(Number), i = signs.findIndex((s) => s[0] === h && s[1] === v); if (i >= 0) { signs.splice(i, 1); base.splice(i, 1); nSign--; } }
    if (p.signOverrides) for (const [key, hv] of Object.entries(p.signOverrides)) { const [h, v] = key.split(',').map(Number), i = signs.findIndex((s) => s[0] === h && s[1] === v); if (i >= 0) signs[i] = hv.slice(); }
    const nPhi = Math.max(3, Math.floor((budget - nSign) / 6)), fractions = base.slice(0, nSign);
    return { matchSigns: true, overlayCount: nSign, overlayBias: -0.06, nPhi, nSign, signs, signFractions: fractions, leftDrop: p.leftDrop, rightDrop: p.rightDrop, aperture: p.aperture === undefined ? 0.985 : p.aperture, disableRings: p.rear >= 7 ? [4, 5] : p.rear === 6 ? [5] : [], disableCells: p.rear === 4 ? ['5:3', '5:4', '5:5', '5:6'] : p.rear === 2 ? ['5:4', '5:5'] : [],
      split: p.split || 0, splitCentral: p.splitCentral || 0, splitCells: p.splitCells || null, splitFactors: p.splitFactors || null, dedicatedStart: p.dedicatedStart === undefined ? (p.right3 ? 11 : 12) : p.dedicatedStart, aimCorrection: (r, j, h, v) => [h, v + (p.deltas[r + ':' + j] || 0)] };
  }
  function candidateParameters() {
    return [
      { name: 'quad-right3', deltas: { '0:2': -0.75, '1:3': -0.55, '2:5': -0.05, '0:1': -0.05, '3:5': -0.05, '4:5': -0.08 }, rightScale: 1.25, sign2: 0.19, rear: 6, split: 1, splitCentral: 0, splitCells: ['1:3', '2:5'], splitFactors: { '1:3': 4, '2:5': 4 }, right15Fraction: 0.12, right3: true, right3Fraction: 0.12 },
      { name: 'six-way-no-horizon', deltas: { '0:2': -0.75, '1:3': -0.55, '2:5': 0.10, '0:1': -0.20, '3:5': -0.05, '4:5': -0.08 }, rightScale: 1.25, sign2: 0.19, rear: 6, split: 1, splitCentral: 0, splitCells: ['1:3', '2:5', '0:1', '0:2'], splitFactors: { '2:5': 6 }, right15Fraction: 0.12, removeTargets: ['-4,0'] }
    ];
  }
  const BULB_VARIANTS = [
    { name: 'shiftY', base: [0.2, 0], tip: [0.2, 0], along: 0, size: 1, lumens: 1 },
    { name: 'tiltZ', base: [0, -0.2], tip: [0, 0.2], along: 0, size: 1, lumens: 1 },
    { name: 'forwardBright', base: [0.15, -0.15], tip: [-0.15, 0.15], along: 0.2, size: 0.9, lumens: 1.1 },
    { name: 'backDim', base: [-0.15, 0.15], tip: [0.15, -0.15], along: -0.2, size: 1.1, lumens: 0.9 },
    { name: 'shiftZ', base: [0, -0.2], tip: [0, -0.2], along: 0, size: 1, lumens: 1 }
  ];
  function variantProblem(problem, b) {
    const p = RF.U.deepCopy(problem), f = p.source, base = b.base || [0, 0], tip = b.tip || [0, 0]; f.length *= b.size || 1; f.radius *= b.size || 1; f.power *= b.lumens || 1;
    const a = [f.length, tip[0] - base[0], tip[1] - base[1]], L = Math.hypot(...a); f.pos = [f.pos[0] + (b.along || 0), f.pos[1] + (base[0] + tip[0]) / 2, f.pos[2] + (base[1] + tip[1]) / 2]; f.axis = a.map((v) => v / L); return p;
  }
  function fixedOf(input) {
    if (input.fixed) return input.fixed;
    const src = input.source, o = src.obscuration; if (!o || !isFinite(o.angle) || !(o.angle > 0 && o.angle < 90)) return [];
    const axis = norm(src.axis || [1, 0, 0]), distance = (src.length || 0) / 2 + 4.25 / Math.tan(o.angle * D2R);
    return [{ type: 'plane', id: 'Mcap', P: add(src.pos, mul(axis, distance)), n: mul(axis, -1), clip: { kind: 'disc', r: 4.25 }, optics: { interaction: 'absorb' } }];
  }
  function usedLumens(t) {
    const G = t.G, W = t.W; if (!W || !W.E) return G.lmWindow; let lm = 0;
    for (let j = 0; j < W.nv; j++) { const v = W.v0 + (j + 0.5) * W.step; if (v < G.v0 || v > 2) continue; for (let i = 0; i < W.nh; i++) { const h = W.h0 + (i + 0.5) * W.step; if (Math.abs(h) <= 45) lm += W.E[j * W.nh + i]; } }
    return lm;
  }
  function selectionMetrics(t, problem) {
    const reg = t.ev.rows.filter((r) => !String(r.id).startsWith('sup-')), sup = t.ev.rows.filter((r) => String(r.id).startsWith('sup-')), cut = reg.filter((r) => r.kind === 'gradient' || r.kind === 'linearity'), inclination = reg.find((r) => r.kind === 'linearity'), gradientRow = reg.find((r) => r.kind === 'gradient');
    const fails = reg.filter((r) => r.verdict === 'fail').length, supFails = sup.filter((r) => r.verdict === 'fail').length, expCut = cut.filter((r) => r.verdict === 'unsure').reduce((a, r) => a + (Number.isFinite(r.failFrac) ? r.failFrac : 0.5), 0), spread = inclination && Number.isFinite(inclination.value) ? Math.abs(inclination.value) : 2, gradient = gradientRow && Number.isFinite(gradientRow.value) ? gradientRow.value : 0;
    let ptPen = 0, risk = 0;
    for (const r of reg.concat(sup)) {
      const supplemental = String(r.id).startsWith('sup-'); if (r.kind === 'gradient' || r.kind === 'linearity') continue;
      if (r.verdict === 'unsure' && r.bound > 0) { const w = 4 * r.sd / Math.abs(r.bound); ptPen += (supplemental ? 0.5 : 1) * 0.05 * Math.min(1, Number.isFinite(w) ? w / 0.2 : 1); }
      if (!Number.isFinite(r.value) || !(r.bound > 0)) { risk += 2; continue; }
      const ratio = r.isMin ? r.value / r.bound : r.bound / r.value, target = supplemental ? 1.15 : (r.isMin && r.bound <= 500 ? 1.25 : 1.12); if (ratio < target) risk += (target - Math.max(0, ratio)) * (supplemental ? 2 : 1);
    }
    return { fails, supFails, expCut, spread, gradient, ptPen, risk, lm: usedLumens(t) / Math.max(1e-9, problem.source.power) };
  }
  function summarize(rows) {
    return { fails: rows.reduce((a, x) => a + x.m.fails + x.m.supFails, 0), worst: Math.max(...rows.map((x) => x.m.spread)), exp: rows.reduce((a, x) => a + x.m.expCut, 0), pt: rows.reduce((a, x) => a + x.m.ptPen, 0), risk: rows.reduce((a, x) => a + x.m.risk, 0), lm: rows.reduce((a, x) => a + x.m.lm, 0) / rows.length, gradient: Math.min(...rows.map((x) => x.m.gradient)) };
  }
  function preferred(a, b) {
    if (a.high.fails !== b.high.fails) return a.high.fails < b.high.fails;
    const aw = Math.round(a.high.worst / 0.02), bw = Math.round(b.high.worst / 0.02); if (aw !== bw) return aw < bw;
    if (a.low.fails !== b.low.fails) return a.low.fails < b.low.fails;
    const alw = Math.round(a.low.worst / 0.02), blw = Math.round(b.low.worst / 0.02); if (alw !== blw) return alw < blw;
    const ae = a.high.exp + 4 * a.high.pt, be = b.high.exp + 4 * b.high.pt; if (Math.abs(ae - be) > 1e-12) return ae < be;
    const ale = a.low.exp + 4 * a.low.pt, ble = b.low.exp + 4 * b.low.pt; if (Math.abs(ale - ble) > 1e-12) return ale < ble;
    if (Math.abs(a.high.risk - b.high.risk) > 1e-12) return a.high.risk < b.high.risk;
    if (Math.abs(a.high.lm - b.high.lm) > 1e-12) return a.high.lm > b.high.lm;
    return a.c.name < b.c.name;
  }
  function calibratedSolve(input, settings, tools) {
    const candidates = candidateParameters(), problem = problemOf(input, tools), fixed = fixedOf(input);
    function uncalibrated(reason) { const c = candidates[0], d = design(input, parametersOf(input, c)); return { surfaces: d.surfaces || [], needs: { bounces: 3 }, notes: [reason || d.error || 'uncalibrated facet design', 'parameters ' + JSON.stringify(c)] }; }
    if (!problem || !input.spec || settings.calibration === false) return uncalibrated(!problem || !input.spec ? 'input.spec unavailable; returning the first generic topology without tolerance traces' : 'calibration disabled');
    let scale = 1; if (tools && tools.budget) { if (isFinite(tools.budget.rays)) scale = Math.min(scale, tools.budget.rays / 48000000); if (isFinite(tools.budget.ms)) scale = Math.min(scale, tools.budget.ms / 120000); }
    scale = Math.max(0, Math.min(1, scale)); if (scale < 0.05) return uncalibrated('budget below the 2.4 M-ray minimum selector; returning the first generic topology');
    const lowRays = Math.max(100000, Math.floor(2000000 * scale / 100000) * 100000), highRays = Math.max(200000, Math.floor(4000000 * scale / 100000) * 100000), scheduled = 2 * (6 * lowRays + 3 * highRays);
    if (tools && tools.budget && isFinite(tools.budget.rays) && scheduled > tools.budget.rays) return uncalibrated('ray budget cannot fund the deterministic selector');
    const scenarios = [{ name: 'nominal', p: problem }].concat(BULB_VARIANTS.map((b) => ({ name: b.name, p: variantProblem(problem, b) }))), primaryNames = new Set(['nominal', 'forwardBright', 'backDim']), results = []; let raysUsed = 0;
    for (const c of candidates) {
      const d = design(input, parametersOf(input, c)); if (d.error || !d.surfaces.length) continue;
      const placed = d.surfaces.filter((s) => s.optics && s.optics.interaction === 'reflect').length; if (!placed || placed > input.limits.maxFacets) continue;
      const surfaces = d.surfaces.concat(fixed), lowRows = [], highRows = [];
      for (const s of scenarios) { const t = guidedTrace(s.p, surfaces, lowRays); lowRows.push({ name: s.name, m: selectionMetrics(t, s.p) }); raysUsed += lowRays; }
      for (const s of scenarios) if (primaryNames.has(s.name)) { const t = guidedTrace(s.p, surfaces, highRays); highRows.push({ name: s.name, m: selectionMetrics(t, s.p) }); raysUsed += highRays; }
      results.push({ c, d, placed, low: summarize(lowRows), high: summarize(highRows), lowRows, highRows });
      if (tools && tools.progress) tools.progress(results.length / 2, 'tolerance candidate ' + results.length + '/2');
    }
    if (!results.length) return { surfaces: [], needs: { bounces: 3 }, notes: ['neither generic facet topology placed a reflecting surface within the user limits'] };
    let best = results[0]; for (let i = 1; i < results.length; i++) if (preferred(results[i], best)) best = results[i];
    const notes = [`deterministic tolerance selector: ${raysUsed} rays (scheduled cap ${scheduled}); ${lowRays} per all-six scenario and ${highRays} per nominal/forwardBright/backDim scenario`, `selected ${best.c.name}; primary fails ${best.high.fails}, worst inclination ${best.high.worst.toFixed(4)} deg, expected cut ${best.high.exp.toFixed(3)}; secondary fails ${best.low.fails}, worst ${best.low.worst.toFixed(4)} deg`, `parameters ${JSON.stringify(best.c)}`, `f ${best.d.f.toFixed(3)} mm, rim ${best.d.rim.toFixed(3)} mm, reflecting ${best.placed}/${input.limits.maxFacets}; cap ${input.fixed ? 'input.fixed' : 'reconstructed from nominal source obscuration'}`];
    if (tools && tools.progress) tools.progress(1, 'facet tolerance selection complete');
    return { surfaces: best.d.surfaces, needs: { bounces: 3 }, notes };
  }
  RF.Solvers.register({ id: 'halogen-facet-calibrated', name: 'Calibrated halogen facet low beam', version: '2.0', modes: ['paint'], settings: [{ key: 'calibration', label: 'Trace both topologies against legal bulb tolerances', type: 'checkbox', default: true }], solve: calibratedSolve });
  RF.Solvers._facetDesign = design;
  RF.Solvers._facetParameters = parametersOf;
  RF.Solvers._facetCandidates = candidateParameters;
  RF.Solvers._facetInitialParameters = () => candidateParameters()[0];
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
