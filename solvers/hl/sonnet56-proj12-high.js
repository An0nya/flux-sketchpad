/* Flux headlamp bench: sonnet56-proj12-high's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-sonnet56-proj12-high--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US (FMVSS 108 LB2V) halogen projector low beam.
 * Layout, along the housing axis: a reflector bowl cut into (up to) 10 sectors, each a slightly stretched ellipsoid with one focus on the
 * filament; a cut-off shield on the lens's focal surface, partly transmitting just below the edge (sign light); absorbing baffles; an
 * aspheric lens.  The shared shape numbers (DEF) were tuned offline against the bench judge; solve() then checks its own lamp with
 * tools.trace and turns a few knobs if a row or the reach says so.  Deterministic: fixed trace count, the scene's seed, no clock. */
(function () {
  'use strict';
  const D2R = Math.PI / 180;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => mul(a, 1 / Math.hypot(a[0], a[1], a[2]));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // ---- lens: flat face toward the source at x = xFlat, conic face outward (vertex at xFlat + t) ----
  const sagOf = (R, k, r) => { const c = 1 / R, q = 1 - (1 + k) * c * c * r * r; return q < 0 ? NaN : c * r * r / (1 + Math.sqrt(q)); };
  function refract(d, n, eta) {   // n against d
    const c = -dot(d, n), q = 1 - eta * eta * (1 - c * c);
    if (q < 0) return null;
    return norm(add(mul(d, eta), mul(n, eta * c - Math.sqrt(q))));
  }
  // a ray from the far side (travelling toward -x) through conic then flat face -> [origin, dir] behind the lens
  function backTrace(L, o, d) {
    const xv = L.t;
    let s = (xv - o[0]) / d[0];
    for (let i = 0; i < 30; i++) {
      const p = add(o, mul(d, s)), r = Math.hypot(p[1], p[2]), sg = sagOf(L.R, L.k, r);
      if (!Number.isFinite(sg)) return null;
      const F = p[0] - xv - sg, c = 1 / L.R, dz = c * r / Math.sqrt(1 - (1 + L.k) * c * c * r * r);
      const dF = d[0] - (r > 1e-9 ? dz * (p[1] * d[1] + p[2] * d[2]) / r : 0);
      s -= F / dF;
      if (Math.abs(F) < 1e-9) break;
    }
    const p = add(o, mul(d, s)), r = Math.hypot(p[1], p[2]);
    if (r > L.r + 1e-6) return null;
    const c = 1 / L.R, dz = c * r / Math.sqrt(1 - (1 + L.k) * c * c * r * r);
    const nrm = norm(r > 1e-9 ? [1, -dz * p[1] / r, -dz * p[2] / r] : [1, 0, 0]);
    const d1 = refract(d, nrm, 1 / L.n);
    if (!d1) return null;
    const p2 = add(p, mul(d1, (0 - p[0]) / d1[0]));
    const d2 = refract(d1, [1, 0, 0], L.n);
    return d2 ? [p2, d2] : null;
  }
  function closest(rays) {   // the point nearest to all lines
    const A = [0, 0, 0, 0, 0, 0, 0, 0, 0], b = [0, 0, 0];
    for (const [o, d] of rays) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const m = (i === j ? 1 : 0) - d[i] * d[j]; A[3 * i + j] += m; b[i] += m * o[j]; }
    const det = (M) => M[0] * (M[4] * M[8] - M[5] * M[7]) - M[1] * (M[3] * M[8] - M[5] * M[6]) + M[2] * (M[3] * M[7] - M[4] * M[6]);
    const D = det(A), x = [0, 1, 2].map((c) => det(A.map((v, k) => (k % 3 === c ? b[(k / 3) | 0] : v))) / D);
    let err = 0;
    for (const [o, d] of rays) { const w = sub(x, o), q = sub(w, mul(d, dot(w, d))); err += dot(q, q); }
    return { x, rms: Math.sqrt(err / rays.length) };
  }
  // focal point (lens coordinates: flat face at x = 0) for the beam direction (h right, v up, degrees)
  function focusFor(L, h, v, ap) {
    const out = [Math.cos(v * D2R) * Math.cos(h * D2R), -Math.cos(v * D2R) * Math.sin(h * D2R), Math.sin(v * D2R)];
    const d = mul(out, -1), rays = [];
    for (const rr of [0.2, 0.4, 0.55, 0.7]) for (let j = 0; j < 12; j++) {
      const a = 2 * Math.PI * (j + 0.5) / 12, q = [L.t * 0.6, rr * ap * Math.cos(a), rr * ap * Math.sin(a)];
      const r = backTrace(L, add(q, mul(d, -200)), d);
      if (r) rays.push(r);
    }
    return rays.length > 8 ? closest(rays) : null;
  }
  function makeLens(r, f, n) {
    const R = -(n - 1) * f;   // outward convex: centre of curvature toward the source
    const build = (k) => { const s = sagOf(R, k, r); return Number.isFinite(s) ? { r, R, k, n, t: -s + 1.0 } : null; };
    const cost = (k) => {
      const L = build(k); if (!L) return 1e9;
      const res = focusFor(L, 0, 0, r * 1.25);
      return res ? res.rms : 1e9;
    };
    let lo = -1.2, hi = Math.min(0, -1 + (Math.abs(R) / r) ** 2 * 0.97);
    const g = 0.618;
    for (let i = 0; i < 24; i++) { const m1 = hi - g * (hi - lo), m2 = lo + g * (hi - lo); if (cost(m1) < cost(m2)) hi = m2; else lo = m1; }
    return build((lo + hi) / 2);
  }

  // ---- the design parameters (dimensionless or degrees); tuned offline against the judge ----
  // Sector pairs 2-4 were widened by 0.012 by hand too: costs a little on the nominal bulb, keeps every row with an off-nominal one.
  // The tuner put the cut-off 0.09 deg higher than this; it was lowered by hand (with the reflector aim) so that two cars waiting at a
  // crossing get about what a good production lamp gives them.  The bench score would prefer it higher (see ROADBLOCKS.md).
  const DEF = {
    depthK: 0.279,  // sizes scale with the design radius min(housing radius, depthK x housing depth)
    rL: 0.705, rLmax: 47.485,   // lens radius / design radius, and its cap (mm)
    fr: 1.867,     // focal length / lens radius (the ellipsoidal front face ends at about 0.66 f)
    v: 0.417,      // reflector vertex distance behind the filament / design radius (never past the back wall)
    L: 1.602,      // filament -> second focus / design radius
    xrim: 1.185,   // bowl rim ahead of the filament / vertex distance
    cutL: 0.341,   // cut-off below the horizon on the left (deg)
    cutR: -0.143,  // ... on the right (negative = above the horizon)
    kink: 1.365,   // the step's width (deg)
    top: 3.592,     // focal window: lowest beam angle it passes (deg down)
    topW: 5.5, topSplit: 11,  // the window at the sides (beyond topSplit deg left / right) opens down to topW
    side: 40.762,   // focal window half width (deg)
    tauL: 0.035, tauR: 0.054,  // transmission of the partly open strip of the shield (sign light), left / right
    tauV: 5.663,   // ... which reaches this far above the horizon (deg)
    // per sector group, from the top (0) round to the bottom (5)
    s: [0.962, 0.976, 1.063, 1.113, 1.067, 1.003],    // horizontal stretch of the ellipsoid (spread)
    av: [-2.654, -1.524, -1.517, -1.31, -0.934, -2.318],   // aim below the horizon (deg)
    ah: [2.256, 1.865, 1.124, 0.214, 0.9, -0.399],   // aim right (deg), mean of the left / right pair
    dh: [1.02, 2.647, 0.878, 0.751, 1.788, -0.129],   // pair split: the sector on the +y side gets ah + dh, its mirror ah - dh
    dx: [0.085, -0.064, 0.004, 0.036, 0.162, 0.003],   // second focus shift along the axis / L
    vk: [0.869, 0.976, 1.02, 0.869, 0.984, 1.026],   // vertex distance of the sector, as a share of v
  };

  function design(input, over) {
    const P = Object.assign({}, DEF, over || {});
    const S = input.source.pos, env = input.envelope;
    const Re = Math.min(env.half[1], env.half[2]), cy = env.center[1], cz = env.center[2];
    const xb = env.center[0] - env.half[0] - S[0], xf = env.center[0] + env.half[0] - S[0];
    const keep = env.keepOut || 5;
    const refl = input.limits.reflectivity, maxF = input.limits.maxFacets;
    const at = (x, y, z) => [S[0] + x, S[1] + y, S[2] + z];

    // --- layout ---
    const Rd = Math.min(Re, P.depthK * (xf - xb));
    const rL = Math.min(P.rL * Rd, P.rLmax, Re - 1.5);
    const f = Math.max(1.6, P.fr) * rL;
    const lens = makeLens(rL, f, 1.49);
    const F0 = focusFor(lens, 0, 0, rL);           // lens coordinates (flat face at x = 0)
    const v = clamp(P.v * Rd, keep + 2, -xb - 0.8);
    let L = P.L * Rd;
    // the lens must end inside the housing
    L = Math.min(L, xf - 1 - lens.t + F0.x[0]);
    const xF = L;                                   // focal point of the lens = second focus
    const xFlat = xF - F0.x[0];

    // --- reflector ---
    const surfaces = [];
    const nRef = Math.min(10, Math.max(1, maxF));
    const span = 360 / nRef;
    for (let i = 0; i < nRef; i++) {
      let phi = i * span; if (phi > 180) phi -= 360;             // 0 = up, + toward +y
      const g = Math.round(Math.abs(phi) / 36), side = Math.sign(Math.abs(phi) > 179 ? 0 : phi);
      const ah = P.ah[g] + side * P.dh[g], av = P.av[g], s = P.s[g];
      const vg = clamp(v * P.vk[g], keep + 1.5, -xb - 0.8), xrim = P.xrim * vg;
      const T = [xF + P.dx[g] * L, f * Math.tan(ah * D2R), -f * Math.tan(av * D2R)];
      const Ld = Math.hypot(...T), W = norm(T);
      const eu = norm(sub([0, 1, 0], mul(W, W[1]))), ew = cross(W, eu);   // eu ~ +y, ew ~ +z
      const a = vg + Ld / 2, R = vg * (vg + Ld) / a;
      const Xr = Math.min(vg + xrim, a);
      const rhoR = Math.sqrt(R * (2 * Xr - Xr * Xr / a));
      const nS = nRef > 1 ? 8 : 32, pts = [];
      const world = (X, u, w) => add(at(0, 0, 0), add(mul(W, X - vg), add(mul(eu, u), mul(ew, w))));
      if (nRef > 1) pts.push(world(0, 0, 0));   // (a single full bowl needs no apex, and no repeated closing point)
      for (let j = 0; j < (nRef > 1 ? nS + 1 : nS); j++) {
        const q = (phi - span / 2 + span * j / nS) * D2R, sn = Math.sin(q), cs = Math.cos(q);
        let rho = rhoR, p;
        for (let it = 0; it < 40; it++) {
          const X = a * (1 - Math.sqrt(Math.max(0, 1 - rho * rho / (R * a))));
          p = world(X, s * rho * sn, rho * cs);
          const rad = Math.hypot(p[1] - cy, p[2] - cz), lim = Re - 0.6;
          if (rad <= lim) break;
          rho *= Math.max(0.9, lim / rad) * 0.999;
        }
        pts.push(p);
      }
      surfaces.push({
        type: 'quad', id: 'bowl' + i, P: world(0, 0, 0), n: W, ref: eu,
        quadric: { A: [1 / (R * s * s), 1 / R, 1 / a, 0, 0, 0], b: [0, 0, -2] },
        clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'reflect', reflectivity: refl },
      });
    }
    // rim extent for the baffles
    let rimX = -v;
    for (const s of surfaces) for (const p of s.clip.pts3) rimX = Math.max(rimX, p[0] - S[0]);

    // --- cut-off shield on the lens's focal surface ---
    const vCut = (h) => {
      const t = clamp(h / P.kink, 0, 1);
      return -(P.cutL + (P.cutR - P.cutL) * t);
    };
    const hs = [-28, -20, -14, -9, -5, -2.5, 0, P.kink / 2, P.kink, 5, 9, 14, 20, 28].filter((h) => Math.abs(h) <= P.side);
    const edge = [];
    for (const h of hs) {
      const r = focusFor(lens, h, vCut(h), rL);
      if (!r) continue;
      const p = [r.x[0] + xFlat, r.x[1], r.x[2]];
      if (Math.hypot(p[1], p[2]) < Re - 2 && p[0] < xFlat - 0.3 && (!edge.length || p[1] > edge[edge.length - 1][1] + 0.05)) edge.push(p);
    }
    const Ra = Re - 0.3;
    const zMin = (y) => -Math.min(rL * 1.1, Math.sqrt(Math.max(1, Ra * Ra - y * y)));
    const absorb = { interaction: 'absorb' };
    const poly = (id, pts, n) => {
      const c = mul(pts.reduce((s, q) => add(s, q), [0, 0, 0]), 1 / pts.length);
      const w = pts.map((q) => at(q[0], q[1], q[2]));
      let nn = n;
      if (!nn) { nn = norm(cross(sub(pts[1], pts[0]), sub(pts[3], pts[0]))); }
      surfaces.push({ type: 'plane', id, P: at(c[0], c[1], c[2]), n: nn, clip: { kind: 'poly', pts3: w }, optics: absorb });
    };
    const zTau = -f * Math.tan(P.tauV * D2R);
    for (let i = 0; i + 1 < edge.length; i++) {
      const p = edge[i], q = edge[i + 1];
      const tau = (p[1] + q[1]) / 2 < f * Math.tan(P.kink / 2 * D2R) ? P.tauL : P.tauR;
      const zp = Math.max(zMin(p[1]), Math.min(zTau, p[2] - 0.5)), zq = Math.max(zMin(q[1]), Math.min(zTau, q[2] - 0.5));
      if (tau > 0.001) {
        poly('filter' + i, [p, q, [q[0], q[1], zq], [p[0], p[1], zp]]);
        surfaces[surfaces.length - 1].optics = { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: tau };
        if (zp > zMin(p[1]) + 0.2) poly('shield' + i, [[p[0], p[1], zp], [q[0], q[1], zq], [q[0], q[1], zMin(q[1])], [p[0], p[1], zMin(p[1])]]);
      } else poly('shield' + i, [p, q, [q[0], q[1], zMin(q[1])], [p[0], p[1], zMin(p[1])]]);
    }
    const first = edge[0] || [xF, -1, 0], last = edge[edge.length - 1] || [xF, 1, 0];
    const yMax = Math.min(f * Math.tan(P.side * D2R), Re * 0.93);
    const sideStrip = (id, p, ySide) => {
      if (Math.abs(ySide) <= Math.abs(p[1]) + 0.3) return;
      const q = [p[0], ySide, p[2]];
      poly(id, [p, q, [q[0], q[1], zMin(q[1])], [p[0], p[1], zMin(p[1])]]);
    };
    const yL = Math.min(yMax, Math.abs(first[1])), yR = Math.min(yMax, Math.abs(last[1]));
    sideStrip('shieldEndL', first, -Math.min(Re * 0.9, yL + 0.25 * Re));
    sideStrip('shieldEndR', last, Math.min(Re * 0.9, yR + 0.25 * Re));
    // top of the focal window (limits the foreground) and its sides
    const zTop = f * Math.tan(P.top * D2R), xW = Math.min(xF, xFlat - 0.6);
    {
      const zH = Math.sqrt(Math.max(1, Ra * Ra - 0.55 * Ra * Ra)), yH = Math.sqrt(Ra * Ra - zH * zH);
      // tight in the middle (little foreground), more open at the sides: the far-out 4 deg-down points must not hang on the mask's edge
      const zz = zH, yy = Math.sqrt(Math.max(1, Ra * Ra - zz * zz)), yM = Math.min(yy - 0.5, f * Math.tan(P.topSplit * D2R));
      const lid = (id, y0, y1, z) => { if (z < zz - 0.5 && y1 > y0 + 0.3) poly(id, [[xW, y0, z], [xW, y1, z], [xW, y1, zz], [xW, y0, zz]], [-1, 0, 0]); };
      lid('top', -yM, yM, zTop);
      lid('topL', -yy, -yM, f * Math.tan(P.topW * D2R));
      lid('topR', yM, yy, f * Math.tan(P.topW * D2R));
      const yS = Math.max(yL, yR, Math.min(yMax, yH));
      const yo = Math.min(Ra - 0.5, yS + 0.3 * Re), zo = Math.sqrt(Math.max(1, Ra * Ra - yo * yo));
      if (yo > yS + 0.5) for (const sg of [-1, 1]) {
        const z1 = Math.min(zo, f * Math.tan(P.topW * D2R));
        poly('cheek' + (sg > 0 ? 'R' : 'L'), [[xW, sg * yS, -z1], [xW, sg * yo, -z1], [xW, sg * yo, z1], [xW, sg * yS, z1]], [-1, 0, 0]);
      }
    }
    // --- baffles: a tube from the rim to the lens and a ring round the lens ---
    const rt = Re - 0.05;
    const rev = (id, seg) => surfaces.push({ type: 'rev', id, O: at(0, cy - S[1], cz - S[2]), W: [1, 0, 0], seg, optics: { interaction: 'absorb', twoSided: true } });
    if (xFlat - rimX > 1) rev('tube', { kind: 'line', z0: rimX, r0: rt, z1: xFlat, r1: rt });
    if (rt > rL + 0.3) rev('ring', { kind: 'line', z0: xFlat, r0: rL + 0.02, z1: xFlat, r1: rt });
    surfaces.push({ type: 'lens', id: 'lens', O: at(xFlat, 0, 0), W: [1, 0, 0], r: rL, front: { z: 0 }, back: { z: lens.t, R: lens.R, k: lens.k }, ior: lens.n });
    return { surfaces, info: { rL, f, v, L, xF, xFlat, lensK: lens.k, lensT: lens.t, focusRms: F0.rms } };
  }

  // ---- in-solve check and repair: the judge's own rows from tools.trace, plus a reach estimate from intensity probes ----
  // The reach sweep follows tools/road-tests.js (IIHS 5 lux distance on the straight and on bends), on flux's road model.
  const REACH = [['straightR', 100, 0.14], ['straightL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
    ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]];
  const KNOTS = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
  function reachF(d, full, tight) {
    const x = d / full; if (!(d > 0)) return 0.6; if (x >= 1) return 1.5 + (tight ? 0.30 : 0.15) * Math.log2(x);
    for (let i = 1; i < KNOTS.length; i++) if (x <= KNOTS[i][0]) { const [a, ya] = KNOTS[i - 1], [b, yb] = KNOTS[i]; return ya + (yb - ya) * (x - a) / (b - a); }
  }
  function curveReach(mdl, R, dir) {
    const sg = dir === 'L' ? 1 : -1, side = (sd) => {
      const ok = (u) => { const a = u / R, t = [Math.cos(a), sg * Math.sin(a)]; return mdl.lux([R * Math.sin(a) - sd * 1.65 * t[1], sg * R * (1 - Math.cos(a)) + sd * 1.65 * t[0], 0.25], [t[0], t[1], 0]) >= 5; };
      if (!ok(10)) return 0; let u = 10; while (u + 0.5 <= 250 && u + 0.5 < R * Math.PI / 2 && ok(u + 0.5)) u += 0.5; return u;
    };
    return Math.min(side(-1), side(1));
  }
  const PH = { a: -34, b: 34, d: 1 }, PV = { a: -4, b: 1, d: 0.25 };
  const probes = () => { const out = []; for (let v = PV.a; v <= PV.b + 1e-9; v += PV.d) for (let h = PH.a; h <= PH.b + 1e-9; h += PH.d) out.push([h, v, 0]); return out; };
  function reachOf(input, probe) {
    const nh = Math.round((PH.b - PH.a) / PH.d) + 1, nv = Math.round((PV.b - PV.a) / PV.d) + 1;
    const cd = (i, j) => { const x = probe[j * nh + i].cd; return x > 0 ? x : 0; };
    const I = (h, v) => {
      const x = (h - PH.a) / PH.d, y = (v - PV.a) / PV.d;
      if (!(x >= 0 && y >= 0 && x <= nh - 1 && y <= nv - 1)) return 0;
      const i = Math.min(nh - 2, x | 0), j = Math.min(nv - 2, y | 0), u = x - i, w = y - j;
      return (cd(i, j) * (1 - u) + cd(i + 1, j) * u) * (1 - w) + (cd(i, j + 1) * (1 - u) + cd(i + 1, j + 1) * u) * w;
    };
    const preset = input.spec.preset, mdl = RF.Road.model({ road: RF.Road.resolve({}, preset), preset, conv: input.spec.conv || 'A', I }), q = mdl.iihs();
    let m = 0;
    for (const [k, full, w] of REACH) { const n = parseInt(k, 10), d = k === 'straightR' ? q.right : k === 'straightL' ? q.left : curveReach(mdl, n, k.slice(-1)); m += w * reachF(d, full, !k.startsWith('straight') && n <= 150); }
    return m;
  }
  // Point rows are not taken from t.spec.rows.  One guided trace of a few hundred thousand rays can be far off on a single point
  // (0.86D 3.5L on one lamp: 10,500 to 16,100 cd over ten seeds at 300 k, about 14,500 true), much more than its own sd says, and a
  // search over many trials on one seed picks the lucky readings.  So: average three probes, and check the winner with more rays.
  // Three probes side by side (the beam is smooth left to right, steep up and down) average down the noise of one reading.
  const pointItems = (input) => input.spec.items.filter((i) => i.kind === 'point');
  const SIDE = [-0.3, 0, 0.3];
  function merit(input, t, nGrid) {
    let pen = 0, fails = 0, unsure = 0;
    const rows = t.spec.rows.filter((r) => r.kind !== 'point');
    pointItems(input).forEach((it, i) => {
      const near = t.spec.probe.slice(nGrid + SIDE.length * i, nGrid + SIDE.length * (i + 1));
      const q = { cd: near.reduce((a, p) => a + p.cd, 0) / near.length, sd: Math.hypot(...near.map((p) => p.sd)) / near.length };
      for (const isMin of [true, false]) {
        const bound = isMin ? it.min : it.max;
        if (bound === undefined || bound === null) continue;
        const over = isMin ? bound - q.cd : q.cd - bound;
        rows.push({ name: it.name, kind: 'point', isMin, bound, value: q.cd, verdict: over > 2 * q.sd ? 'fail' : over > -2 * q.sd ? 'unsure' : 'pass' });
      }
    });
    for (const r of rows) {
      const sup = /\(bench\)/.test(r.name), val = Number.isFinite(r.value) ? r.value : 0;
      let x = 0;
      if (r.kind === 'gradient') x = Math.max(0, (0.19 - val) / 0.1);
      else if (r.kind === 'linearity') x = Math.max(0, (val - 0.12) / 0.12);
      // margins for a bulb that is not the nominal one: dim, far-out minimums move the most, so they ask for more
      else if (r.isMin) x = Math.max(0, Math.log(r.bound * (r.bound < 1000 ? 1.8 : 1.3) / Math.max(val, r.bound * 0.03)));
      else x = Math.max(0, Math.log(Math.max(val, 1) / (r.bound / 1.2)));
      x = Math.min(x, 3.5);
      if (sup) { pen += 0.35 * x; if (r.verdict === 'fail') pen += 0.3; continue; }
      pen += x; if (r.verdict === 'fail') fails++; else if (r.verdict === 'unsure') unsure++;
    }
    const reach = reachOf(input, t.spec.probe);
    const eff = 0.7 + (2 / 3) * Math.min(0.45, t.spec.lmWindow / input.source.power);
    return { value: reach * eff * Math.exp(-0.3 * pen - 0.18 * fails - 0.04 * unsure), reach, fails, unsure, pen };
  }
  // the knobs the repair may turn: each maps (parameters, step) to a changed copy
  const shift = (key, lo, hi) => (P, d) => Object.assign({}, P, { [key]: clamp(P[key] + d, lo, hi) });
  const each = (key, fn) => (P, d) => Object.assign({}, P, { [key]: P[key].map((x, i) => fn(x, i, d)) });
  const KNOBS = [
    ['aim up/down', each('av', (x, i, d) => x + d), 0.35],
    ['spread', each('s', (x, i, d) => (i >= 2 && i <= 4 ? x + d : x)), 0.02],
    ['aim left/right', each('ah', (x, i, d) => x + d), 0.8],
    ['cut left', shift('cutL', DEF.cutL, 0.8), 0.1],       // the merit cannot see glare: the repair may lower the cut-off, never raise it
    ['cut right', shift('cutR', DEF.cutR, 0.4), 0.12],
    ['lens size', shift('rL', 0.5, 0.85), 0.05],
    ['size scale', shift('depthK', 0.2, 0.38), 0.025],
    ['sign light', (P, d) => Object.assign({}, P, { tauL: clamp(P.tauL * (1 + d), 0, 0.15), tauR: clamp(P.tauR * (1 + d), 0, 0.2) }), 0.35],
    ['foreground', shift('top', 3, 12), 1],
  ];
  function repair(input, settings, tools) {
    const grid = probes(), pts = grid.concat(...pointItems(input).map((i) => SIDE.map((d) => [i.h + d, i.v, 0]))), rays = settings.rays;
    let P = Object.assign({}, DEF), best = null, n = 0;
    const judge = (d, N) => merit(input, tools.trace(d.surfaces, { rays: N, seed: input.seed, spec: true, probe: pts, bounces: 8 }), grid.length);
    const tried = (Q) => { const d = design(input, Q); n++; return { d, m: judge(d, rays) }; };
    best = tried(P);
    const start = best, first = best.m;
    const scale = [1, 0.5];
    for (let pass = 0; pass < scale.length && n < settings.traces; pass++) {
      for (const [, turn, step] of KNOBS) {
        if (n >= settings.traces) break;
        for (const d of [step * scale[pass], -step * scale[pass]]) {
          if (n >= settings.traces) break;
          const Q = turn(P, d), r = tried(Q);
          if (r.m.value > best.m.value * 1.006) { best = r; P = Q; if (tools.preview) tools.preview(r.d.surfaces, { label: 'repair ' + n, needs: { bounces: 8 } }); break; }
        }
      }
    }
    const say = (m) => 'reach ' + m.reach.toFixed(2) + ', ' + m.fails + ' fail, ' + m.unsure + ' unsure';
    let note = n + ' traces; start ' + say(first) + ' -> end ' + say(best.m);
    // Picking the best of many noisy trials flatters the winner.  Check it against the start with three times the rays.
    if (best !== start) {
      const N = Math.min(2e6, 4 * rays), a = judge(start.d, N), b = judge(best.d, N);
      note += ' | check at ' + N + ' rays: start ' + say(a) + ', end ' + say(b);
      if (b.value <= a.value) { best = start; note += ' (kept the start)'; }
    }
    return { d: best.d, note };
  }

  RF.Solvers.register({
    id: 'proj-sector', name: 'Projector: sectored ellipsoid bowl', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'traces', label: 'Check-and-repair traces (0 = none)', type: 'number', min: 0, max: 80, step: 1, default: 36 },
      { key: 'rays', label: 'Rays per repair trace', type: 'number', min: 100000, max: 1000000, step: 50000, default: 300000 },
    ],
    design, defaults: DEF,
    solve(input, settings, tools) {
      let d, note = 'no repair';
      if (input.spec && tools.trace && settings.traces > 0) ({ d, note } = repair(input, settings, tools));
      else d = design(input, null);
      return { surfaces: d.surfaces, needs: { bounces: 8 }, notes: [note, JSON.stringify(d.info)] };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
