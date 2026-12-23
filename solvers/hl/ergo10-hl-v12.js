/* Flux headlamp bench: ergo10-hl-v12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-ergo10-hl-v12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* US low-beam solver for single-filament halogen lamps.
 *
 * Design: a faceted reflector built on an envelope-conforming shell.  The shell is a paraboloid
 * (focus at the filament) clipped to the housing: each facet centre and its four corners are pushed
 * out to the housing wall along their design ray, so the same code fills a round, a box or an ovoid
 * housing and a bulb that sits off centre.  Facets are exact confocal quadrics (paraboloid at
 * infinity) clipped by convex quads on the shell.
 *
 * Beam: the top ring is the cut-off ring.  Its facets are aimed along the FMVSS LB2V cut-off line
 * (flat on the left, 1 deg/deg step up on the right) and pulled down in proportion to their
 * azimuth so the filament's vertical image stays below the 0.5U/1U max rows.  A local extra pull
 * on the top-ring facets near H = -2.5 deg flattens the cut-off across the three inclination
 * scans.  Lower rings fan the beam down and out for the road points; a few small facets on the
 * front rim fill the upper test points (4U/2U/1.5U) and the wide 2D points.
 *
 * Everything is derived from input.source / input.envelope / input.limits / input.spec; no
 * RF.Lenses, no clock, no randomness, so the same input always gives the same surfaces.
 */
(function () {
  'use strict';
  const RF = globalThis.RF, V = RF.V, Geo = RF.Geo, D2R = Math.PI / 180;

  // ---- tunables (fixed; the solver is deterministic) -------------------------------------------
  const CFG = {
    fScale: 0.95,          // paraboloid focal length as a fraction of the bulb-to-back distance
    thMin: 76, thMax: 176, // polar range of the reflector shell (deg from +x)
    nTh: 5, nPh: 14,       // rings below the cut-off ring, and their azimuth facets
    topDth: 6, topPh: 28, // cut-off ring height and azimuth facets
    hMin: -22.5, hMax: 22.5, // azimuth aim range (deg H)
    cutL: -0.45, cutR: 0.15, stepH: 1.0, // LB2V cut-off line: left flat, step, right 1:1 rise
    dv: 1.15, v0: 0,       // vertical aim step per ring below the cut-off ring
    envFrac: 0.65,         // shell radius as a fraction of the housing (leaves room for curvature)
    topDown: 3.5, topPow: 2, topDown0: -1, // azimuth pull-down of the cut-off ring
    lowDown: 3.5,          // azimuth pull-down of the lower rings (0 = keep them near the horizon)
    tdA: 0.8, tdW: 2.0, tdPow: 2,         // local pull-down near the inclination scans
    upThOff: -20,          // upper-point facets: polar offset from the top ring
    wideScale: 1.0,
    tdC: null,             // null = derive from the housing; the tuner overrides it
    aimDist: 0,            // 0 = aim at infinity; >0 = aim at the spec point at this distance (mm)
    cutDropK: 0,           // extra top-ring pull-down (deg) = cutDropK / rTop(mm)
    allDropK: 0,           // same pull-down applied to every ring
    pullK: 0,              // per-facet pull-down (deg*mm) / facet distance: filament angular radius
    rightPull: 0,          // extra top-ring pull-down on the right (deg), scaled by the cut-line height
    rdA: 1, rdC: 2.0, rdW: 2.0, // local top-ring pull-down near H=rdC (deg), for the right-side max rows
    rTopPull: 0, rTopH0: 1.0, rTopH1: 3.0, // pull only top-ring facets whose aim H is in [rTopH0,rTopH1]
    rTopScale: 1, rTopV: 0, // scale/vertical-offset top-ring facets in that H window
    lTopScale: 1, lTopH0: -4.0, lTopH1: -1.0, lTopV: 0, // top-ring facet scale/offset near the gradient scan
    topV0: 0, lowV0: 0, // vertical offset of the top ring / lower rings only
    leftPull: 0, leftH: -8, // extra top-ring pull-down for h <= leftH (far-left azimuths)
    f0Pull: 0.6, f0H0: -5.0, f0H1: -0.5, // extra top-ring pull-down in an H window (inclination-scan facets)
    leftPull2: 0, leftH0: -4, leftH1: -1, // extra top-ring pull-down in an H window (near-left)
    u2vOff: 0, u5vOff: 0, u6vOff: 0, // vertical offsets of U2/U5/U6 (left upper fill)
    upV: 0, upScale: 1,    // vertical offset and size of the upper-point facets
    u3dth: 14, u3dph: 10, u3v: 1.5, u3h: 2, u3th: 90, u3ph: 125, // U3 (1.5U right fill) shape/aim
    u4dth: 14, u4dph: 10, u4v: 0.5, u4h: 3, u4th: 90, u4ph: 125, // U4 (0.5U right fill) shape/aim
    u7dth: 8, u7dph: 12, u7v: -2, u7h: -12, u7th: 90, u7ph: 35, // U7 (2D 12L fill) shape/aim
    u8dth: 8, u8dph: 12, u8v: -2, u8h: 12, u8th: 90, u8ph: 125, // U8 (2D 12R fill) shape/aim
    u9dth: 8, u9dph: 12, u9v: -2, u9h: -9, u9th: 90, u9ph: 55, // U9 (2D 9L fill) shape/aim
    u10dth: 8, u10dph: 12, u10v: -2, u10h: 9, u10th: 90, u10ph: 125, // U10 (2D 9R fill) shape/aim
  };
  // experiment hook (dev only; the registered solver never sets these)
  if (typeof process !== 'undefined' && process.env && process.env.HL_CFG) {
    try { Object.assign(CFG, JSON.parse(process.env.HL_CFG)); globalThis.__HL = { design, CFG }; } catch (e) {}
  }

  function pdir(th, ph) { const s = Math.sin(th), c = Math.cos(th); return [c, s * Math.cos(ph), s * Math.sin(ph)]; }
  function parabPoint(S, f, d) { const r = 2 * f / Math.max(1e-6, 1 - d[0]); return V.madd(S, d, r); }
  function aimDir(h, v) { return RF.FarField.dirOf(h, v, 'A'); }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }

  // A facet on the shell.  P0 and the clip corners are found by walking out along their design
  // rays to min(paraboloid, envFrac * housing); the clip is shrunk until every corner is legal.
  function makeFacet(S, f, th, ph, dth, dph, aim, refl, id, env, keep, envFrac, aimDist) {
    const d = pdir(th, ph), Pp = parabPoint(S, f, d);
    const iv = Geo.envInterval(env, S, d);
    const tP = Math.min(V.dist(S, Pp), iv[1] * envFrac);
    if (!(tP > keep * 1.05)) return null;
    const P0 = V.madd(S, d, tP);
    let aDir = aim;
    if (aimDist > 0) { const T = V.madd([0, 0, 0], aim, aimDist); aDir = V.norm(V.sub(T, P0)); }
    const Z = V.madd(P0, aDir, 1000);
    const fq = Geo.facetQuadric(P0, S, Z, 1e308);
    let pts3 = [];
    for (let shrink = 1; shrink >= 0.2; shrink -= 0.025) {
      pts3 = [];
      const dirs = [
        pdir(th - dth * shrink / 2, ph - dph * shrink / 2),
        pdir(th + dth * shrink / 2, ph - dph * shrink / 2),
        pdir(th + dth * shrink / 2, ph + dph * shrink / 2),
        pdir(th - dth * shrink / 2, ph + dph * shrink / 2)];
      let ok = true;
      for (const dd of dirs) {
        const roots = Geo.quadricRay(fq.A, fq.b, P0, S, dd).filter((t) => t > 0);
        if (!roots.length) { ok = false; break; }
        const iv2 = Geo.envInterval(env, S, dd);
        const want = Math.min(V.dist(S, parabPoint(S, f, dd)), iv2[1] * envFrac);
        const t = roots.reduce((m, x) => Math.abs(x - want) < Math.abs(m - want) ? x : m, Infinity);
        pts3.push(V.madd(S, dd, t));
      }
      if (ok && pts3.every((p) => Geo.envInside(env, p, 1e-9) && V.dist(p, S) >= keep * (1 - 1e-9))) break;
      pts3 = [];
    }
    if (!pts3.length || !Geo.envInside(env, P0, 1e-9)) return null;
    return {
      type: 'facet', id, group: 'A', P: P0, S0: S.slice(), Z, flat: false, di: 1e308,
      clip: { kind: 'poly', pts3 },
      optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
    };
  }

  function design(input, P) {
    P = P || CFG;
    const src = input.source, S = src.pos, env = input.envelope;
    const refl = input.limits.reflectivity;
    const keep = Math.max(env.keepOut || 0, 1.5 * RF.Source.boundingRadius(src));
    const back = S[0] - (env.center[0] - env.half[0]);
    const f = Math.max(2, back * P.fScale);
    const out = [];
    const thMin = P.thMin * D2R, thMax = P.thMax * D2R, topDth = P.topDth * D2R;
    // the cut-off ring's effective radius sets how far its facets must be pulled down:
    // a small housing images the filament more steeply, so the local correction moves outward
    const thMid = (P.thMin + P.topDth / 2) * D2R, dMid = pdir(thMid, 0);
    const rTop = Geo.envInterval(env, S, dMid)[1];
    const tdC = (P.tdC === null || P.tdC === undefined) ? clamp(-1.0 - 1.25 * (rTop - 88) / 64, -3.0, -0.5) : P.tdC;

    const edges = [thMin, thMin + topDth];
    for (let i = 1; i < P.nTh; i++) edges.push(thMin + topDth + (thMax - thMin - topDth) * i / P.nTh);
    edges.push(thMax);

    for (let i = 0; i < P.nTh; i++) {
      const tha = edges[i], thb = edges[i + 1], th = (tha + thb) / 2;
      const nph = i === 0 ? P.topPh : P.nPh;
      for (let j = 0; j < nph; j++) {
        const pha = 2 * Math.PI * j / nph, phb = 2 * Math.PI * (j + 1) / nph, ph = (pha + phb) / 2;
        const h = P.hMin + (j + 0.5) / nph * (P.hMax - P.hMin);
        const cut = h <= 0 ? P.cutL : Math.min(P.cutR, P.cutL + P.stepH * Math.max(0, h - 1) + P.stepH);
        const az = Math.pow(Math.abs(Math.sin(ph)), P.topPow);
        const rFacet = Math.min(V.dist(S, parabPoint(S, f, pdir(th, ph))), Geo.envInterval(env, S, pdir(th, ph))[1] * P.envFrac);
        let v = cut + P.v0 + (i === 0 ? P.topV0 : P.lowV0) - i * P.dv - P.lowDown * az - P.allDropK / rTop - P.pullK / Math.max(10, rFacet);
        if (i === 0) {
          v = cut + P.v0 + P.topV0 - P.topDown0 * az - P.topDown * az - P.cutDropK / rTop - P.pullK / Math.max(10, rFacet)
            - P.tdA * Math.exp(-Math.pow(Math.abs(h - tdC) / P.tdW, P.tdPow))
            - P.rightPull * Math.max(0, cut - P.cutL)
            - P.rdA * Math.exp(-Math.pow(Math.abs(h - P.rdC) / P.rdW, P.tdPow));
        }
        let ts = (i === 0 && P.rTopScale !== 1 && h >= P.rTopH0 && h <= P.rTopH1) ? P.rTopScale : 1;
        if (i === 0 && P.lTopScale !== 1 && h >= P.lTopH0 && h <= P.lTopH1) ts *= P.lTopScale;
        if (i === 0 && P.lTopV && h >= P.lTopH0 && h <= P.lTopH1) v += P.lTopV;
        if (i === 0 && P.rTopV && h >= P.rTopH0 && h <= P.rTopH1) v += P.rTopV;
        if (i === 0 && P.leftPull && h <= P.leftH) v -= P.leftPull;
        if (i === 0 && P.leftPull2 && h >= P.leftH0 && h <= P.leftH1) v -= P.leftPull2;
        if (i === 0 && P.f0Pull && h >= P.f0H0 && h <= P.f0H1) v -= P.f0Pull;
        const s = makeFacet(S, f, th, ph, (thb - tha) * ts, (phb - pha) * ts, aimDir(h, v), refl, 'F' + i + '_' + j, env, keep, P.envFrac, P.aimDist);
        if (s) out.push(s);
      }
    }
    // Small facets on the front rim fill the upper test points and the wide 2D points.
    const ups = [
      { h: -8, v: 4, dth: 8, dph: 12, th: 100, ph: 55 },
      { h: 8, v: 4, dth: 8, dph: 12, th: 100, ph: 125 },
      { h: -4, v: 2 + P.u2vOff, dth: 8, dph: 12, th: 95, ph: 55 },
      { h: P.u3h, v: P.u3v, dth: P.u3dth, dph: P.u3dph, th: P.u3th, ph: P.u3ph },
      { h: P.u4h, v: P.u4v, dth: P.u4dth, dph: P.u4dph, th: P.u4th, ph: P.u4ph },
      { h: -4, v: 0 + P.u5vOff, dth: 6, dph: 10, th: 100, ph: 55 },
      { h: -8, v: 0 + P.u6vOff, dth: 6, dph: 10, th: 100, ph: 55 },
      { h: P.u7h, v: P.u7v, dth: P.u7dth * P.wideScale, dph: P.u7dph * P.wideScale, th: P.u7th, ph: P.u7ph },
      { h: P.u8h, v: P.u8v, dth: P.u8dth * P.wideScale, dph: P.u8dph * P.wideScale, th: P.u8th, ph: P.u8ph },
      { h: P.u9h, v: P.u9v, dth: P.u9dth * P.wideScale, dph: P.u9dph * P.wideScale, th: P.u9th, ph: P.u9ph },
      { h: P.u10h, v: P.u10v, dth: P.u10dth * P.wideScale, dph: P.u10dph * P.wideScale, th: P.u10th, ph: P.u10ph },
    ];
    let uid = 0;
    for (const u of ups) {
      const isUp = u.v >= 0;
      const vv = isUp ? u.v + P.upV : u.v;
      const sc = isUp ? P.upScale : 1;
      const s = makeFacet(S, f, (u.th + P.upThOff) * D2R, u.ph * D2R, u.dth * D2R * sc, u.dph * D2R * sc,
        aimDir(u.h, vv), refl, 'U' + (uid++), env, keep, P.envFrac, P.aimDist);
      if (s) out.push(s);
    }
    return out;
  }

  // ---- deterministic self-tuning -------------------------------------------------------------
  // Loss aligned with the bench score: a sure fail costs 20% compliance (5 = zero), a cut-off row
  // costs its expected fail share, and point rows cost their noise penalty.  Margins are decades.
  function rowLoss(r) {
    const cut = r.kind === 'gradient' || r.kind === 'linearity';
    if (cut) {
      if (r.verdict === 'fail') return 5;
      if (r.verdict === 'unsure') return 2.0;
      return 0;
    }
    const sup = /^sup-/.test(r.name || '') || /\(bench\)/.test(r.name || '');
    let L = 0;
    if (r.verdict === 'fail') L += sup ? 1.0 : 3.0;
    else if (r.verdict === 'unsure') {
      const w = Math.abs(r.bound) > 0 ? (4 * r.sd / Math.abs(r.bound)) / 0.2 : 1;
      L += (sup ? 0.25 : 0.5) * Math.min(1, Number.isFinite(w) ? w : 1);
    }
    const m = r.margin === undefined || !isFinite(r.margin) ? -1 : r.margin;
    if (m < 0) L += Math.min(2, -m * 4);
    else L += Math.max(0, 0.06 - m) * 0.5;
    return L;
  }
  function lossOf(spec) {
    let L = 0;
    for (const r of spec.rows) L += rowLoss(r);
    return L;
  }
  function tune(input, tools, notes) {
    const seed = input.seed | 0;
    const t0 = Date.now();
    const cache = new Map();
    let evals = 0;
    const KEYS = ['tdC', 'topDown', 'dv', 'v0', 'envFrac', 'upThOff', 'thMin', 'topDth', 'cutL', 'tdA', 'rightPull', 'upV', 'upScale', 'hMin', 'hMax'];
    function evaluate(P, rays) {
      const key = KEYS.map((k) => P[k].toFixed(4)).join('|') + '|' + rays;
      if (cache.has(key)) return cache.get(key);
      const surfaces = design(input, P);
      let spec = null;
      try { const r = tools.trace(surfaces, { rays, seed, spec: true }); spec = r && r.spec; } catch (e) { spec = null; }
      evals++;
      const val = spec ? { loss: lossOf(spec), spec, surfaces } : { loss: 1e6, spec: null, surfaces };
      cache.set(key, val);
      return val;
    }
    const P = Object.assign({}, CFG);
    const thMid0 = (P.thMin + P.topDth / 2) * D2R;
    const rTop0 = Geo.envInterval(input.envelope, input.source.pos, pdir(thMid0, 0))[1];
    P.tdC = clamp(-1.0 - 1.25 * (rTop0 - 88) / 64, -3.0, -0.5);
    const coarse = [
      ['topDown', [-0.75, 0.75]],
      ['dv', [-0.4, 0.4]],
      ['v0', [-0.35, 0.35]],
      ['envFrac', [-0.12, 0.12]],
      ['upThOff', [-10, 10]],
      ['thMin', [-8, 8]],
      ['topDth', [-2, 2]],
      ['cutL', [-0.25, 0.25]],
      ['tdA', [-1.0, 1.0]],
      ['rightPull', [-4, 4]],
      ['upV', [-1.5, 1.5]],
      ['upScale', [-0.4, 0.4]],
      ['hMin', [-5, 5]],
      ['hMax', [-5, 5]],
      ['tdC', [-0.75, 0.75]],
    ];
    const fine = [
      ['topDown', [-0.3, 0.3]],
      ['dv', [-0.2, 0.2]],
      ['v0', [-0.2, 0.2]],
      ['envFrac', [-0.06, 0.06]],
      ['upThOff', [-5, 5]],
      ['cutL', [-0.15, 0.15]],
      ['tdA', [-0.5, 0.5]],
      ['rightPull', [-2, 2]],
      ['upV', [-0.75, 0.75]],
      ['upScale', [-0.2, 0.2]],
      ['tdC', [-0.4, 0.4]],
    ];
    let best = evaluate(P, 100000);
    function descend(steps, rays, budgetMs) {
      for (const [k, deltas] of steps) {
        if (Date.now() - t0 > budgetMs) return;
        let localBest = best, localVal = P[k];
        for (const d of deltas) {
          if (Date.now() - t0 > budgetMs) break;
          const Q = Object.assign({}, P); Q[k] = P[k] + d;
          if (Q.envFrac < 0.4 || Q.envFrac > 0.95) continue;
          if (Q.upScale < 0.4 || Q.upScale > 1.8) continue;
          const r = evaluate(Q, rays);
          if (r.loss < localBest.loss - 1e-9) { localBest = r; localVal = Q[k]; }
        }
        if (localBest.loss < best.loss - 1e-9) { P[k] = localVal; best = localBest; }
      }
    }
    descend(coarse, 100000, 30000);
    descend(fine, 250000, 60000);
    best = evaluate(P, 250000);
    notes.push('tune evals=' + evals + ' loss=' + best.loss.toFixed(2) + ' ' + KEYS.map((k) => k + '=' + P[k].toFixed(2)).join(' '));
    return best.surfaces;
  }

  RF.Solvers.register({
    id: 'hl-lb-v1', name: 'HL low beam v1', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    ],
    solve(input, s, tools) {
      const base = design(input, CFG);
      const notes = ['facets=' + base.length];
      return { surfaces: base, notes };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
