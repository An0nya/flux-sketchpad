/* Flux headlamp bench: opus56-pilot-led's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-pilot-led--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* led-aplanat: an all-solid LED low beam.  One column of closed glass per LED: no mirrors, no shields, no open faces.
 * MAIN column (bright LEDs, mid-height): one or two deep menisci around the die (concentric entry, aplanatic exit: they take the light out to
 * 83 deg and bring sin u down by n each, with no spherical aberration and no coma) + a big collimator (hyperbolic entry, exit a cylinder along the
 * die's upright: spreads sideways, leaves the vertical angle alone).  The die's lower edge sits on the axis, so its image IS the cut-off and
 * everything else lands below it.  A die rolled by a degree gives a cut-off that climbs by a degree toward the left.
 * SMALL column (dim LEDs near the top / bottom edge): one lens of the collimator kind; top = sign light, bottom = foreground fill and the 4 D corners.
 * Deterministic, no tracing: a solve takes milliseconds. */
(function (root) {
  'use strict';
  const RF = root.RF, V = RF.V, D2R = Math.PI / 180;
  /* Roles.  pitch: where the die's edge goes (deg, + = up).  toR / toL: how far right / left of straight ahead the exit sends the two rims (deg);
   * spread = both.  flat: see collimator().  yaw turns a whole column.  Tuned on the pilot's two boxes with solvers/dev/tune.js. */
  const DEF = {
    n1: 1.8, n2: 1.586, nS: 1.586, rho: 3, R1: 5.5, t2: 3.5, m2Margin: 0.1, uMax: 83, smallR: 6, smallF: 8,
    hot: { yaw: 0, pitch: 0.16, toR: 26, toL: 1.8, flat: -0.3, stages: 2 },       // first LED: far right and right-hand bends, cut-off near H
    wide: { yaw: 0, pitch: -0.4, toR: 8, toL: 26, flat: 0.75, stages: 2 },     // the others: left side, holds the 0.4 D cut-off
    single: { yaw: 0, pitch: -0.4, toR: 16, toL: 14, flat: -0.5, stages: 2 },                    // one LED only: a compromise, not tuned
    sign: { yaw: 1.2, pitch: -0.05, spread: 13, flat: 0.7, f: 7.6 }, flood: { yaw: 0, pitch: -1.1, spread: 23, flat: 0.3, f: 7 },
  };
  const sagH = (R, k, r) => r * r / R / (1 + Math.sqrt(1 - (1 + k) * r * r / (R * R)));
  // exit cylinder: slope that turns a ray by S deg (glass n -> air)
  const slopeFor = (S, n) => Math.sin(S * D2R) / (n - Math.cos(S * D2R));
  // the die's height in its own upright frame, and its small tilt about the beam (deg): each column is built square to its die, so a die rolled by
  // a degree gives a cut-off that climbs by a degree toward the left
  const tiltOf = (s) => (s.shape === 'disc' ? 0 : (s.roll || 0) - 90 * Math.round((s.roll || 0) / 90));
  const dieH = (s) => (s.shape === 'disc' ? 2 * s.radius : Math.abs(Math.round((s.roll || 0) / 90)) % 2 ? s.w : s.h);
  const refOf = (s) => [0, Math.cos(tiltOf(s) * D2R), Math.sin(tiltOf(s) * D2R)];
  const edgeOf = (s, sg) => V.add(s.pos, V.mul([0, -Math.sin(tiltOf(s) * D2R), Math.cos(tiltOf(s) * D2R)], sg * dieH(s) / 2));   // middle of the die's lower (-1) / upper (+1) edge
  const dirOf = (h, v, conv) => V.norm(RF.FarField.dirOf(h, v, conv));

  /* a closed collimator: hyperbolic entry (focus f before its vertex), exit = a cylinder along the die's upright, ground rim.  The exit's cross-section
   * is a conic: light leaving at the left rim goes to `toR` deg right of W, at the right rim to `toL` deg left of it, and `flat` bends the
   * distribution between: > 0 (to 0.95) thins the light near W and piles it at the ends, < 0 piles it near W, 0 = parabola (even).
   * Same three faces the host builds for a `lens` element (front disc, back disc, ground rim); built here because a `lens` face can only be a
   * centred parabolic cylinder. */
  function collimator(id, O, W, ref, r, zv, f, n, role, minEdge) {
    const R = (n - 1) * f, k = -n * n, edge = zv + sagH(R, k, r), toR = role.toR !== undefined ? role.toR : role.spread, toL = role.toL !== undefined ? role.toL : role.spread;
    const s1 = slopeFor(toR, n), s2 = -slopeFor(toL, n), K = -(role.flat || 0) / Math.max(s1 * s1, s2 * s2), g = (q) => q / Math.sqrt(1 + K * q * q);
    const c = (g(s1) - g(s2)) / (2 * r), x0 = r - g(s1) / c, F = (x) => c * (x - x0) ** 2 / (1 + Math.sqrt(1 - K * (c * (x - x0)) ** 2));   // drop below the vertex at local x (+ = left)
    const zV = edge + minEdge + Math.max(F(r), F(-r)), zP = zV - F(0), zTop = zV - (Math.abs(x0) < r ? 0 : Math.min(F(r), F(-r)));
    const at = (z) => V.add(O, V.mul(W, z)), glass = { interaction: 'refract', reflectivity: 0, ior: n, iorFront: 1, fresnelT: 0.96, twoSided: false }, disc = { kind: 'disc', r };
    return { zTop, zRim: edge + minEdge, els: [
      { type: 'quad', id: id + '/front', P: at(zv), n: W, ref, clip: disc, front: -1, quadric: { A: [1, 1, 1 + k, 0, 0, 0], b: [0, 0, -2 * R] }, optics: glass, lens: id },
      { type: 'quad', id: id + '/back', P: at(zP), n: W, ref, clip: disc, front: 1, quadric: { A: [1, 0, K, 0, 0, 0], b: [-2 * x0, 0, 2 / c - 2 * K * F(0)] }, optics: glass, lens: id },
      { type: 'rev', id: id + '/edge', O, W, ref, seg: { kind: 'line', z0: edge, r0: r, z1: zTop, r1: r }, front: 1, optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true }, lens: id }] };
  }
  // f of the hyperbola whose rim (radius r) sees the focus at half-angle u: f + sag(r) = r / tan u
  function focalFor(r, u, n) { let a = 0.05 * r, b = r / Math.tan(u); for (let i = 0; i < 80; i++) { const f = (a + b) / 2; if (f + sagH((n - 1) * f, -n * n, r) > r / Math.tan(u)) b = f; else a = f; } return (a + b) / 2; }

  /* One or two aplanatic menisci.  A meniscus takes a point at zs (half-angle u, focus rho behind its entry vertex) and shows it, without spherical
   * aberration or coma, at zs - R (n - 1/n) with sin u' = sin u / n. */
  function meniscus(id, O, W, n, zs, u, rho, R) {
    const zc = zs + R / n, t = (R / n) * Math.cos(u) + Math.sqrt(R * R - (R / n * Math.sin(u)) ** 2);
    return { u: Math.asin(Math.sin(u) / n), zs: zc - n * R, top: zc + R, el: { type: 'solid', id, O, W, ref: [0, 1, 0], ior: n,
      profile: [[0, zs + rho], [rho * Math.sin(u), zs + rho * Math.cos(u)], [t * Math.sin(u), zs + t * Math.cos(u)], [0, zc + R]], edges: [{ kind: 'arc' }, { kind: 'line' }, { kind: 'arc' }, { kind: 'line' }] } };
  }
  function mainColumn(id, s, role, r, P, conv, env, notes) {
    const W = dirOf(role.yaw, role.pitch, conv), E = edgeOf(s, -1), n = P.n1, u0 = P.uMax * D2R, zMax = env.center[0] + env.half[0] - s.pos[0] - 0.4;
    const make = (R1) => {
      const m1 = meniscus(id + '-m1', E, W, n, 0, u0, P.rho, R1), els = [m1.el]; let m = m1;
      if (role.stages === 2) { const rho2 = m1.top - m1.zs + 0.5; m = meniscus(id + '-m2', E, W, n, m1.zs, m1.u + P.m2Margin, rho2, (rho2 + P.t2) / (1 + 1 / n)); els.push(m.el); }
      const f = focalFor(r, m.u, P.n2), col = collimator(id + '-col', E, W, refOf(s), r, m.zs + f, f, P.n2, role, 0.8);
      return { els: [...els, ...col.els], zTop: col.zTop, zRim: col.zRim, gap: m.zs + f - m.top, f, R1 };
    };
    // the smallest inner dome (larger domes shorten the column) that still fits the depth and clears the collimator
    let best = null; for (let R1 = P.R1; R1 <= 14; R1 += 0.25) { const c = make(R1); if (c.zTop <= zMax && c.gap >= 0.3) { best = c; break; } }
    if (!best) { if (role.stages === 2) return mainColumn(id, s, Object.assign({}, role, { stages: 1 }), r, P, conv, env, notes); best = make(P.R1); }
    notes.push(`${id}: r ${r.toFixed(1)} f ${best.f.toFixed(1)} R1 ${best.R1} gap ${best.gap.toFixed(2)} front ${best.zTop.toFixed(1)} mm`);
    return best;
  }
  function smallColumn(id, s, role, r, P, conv, up, notes) {
    const W = dirOf(role.yaw, role.pitch, conv), E = edgeOf(s, up ? 1 : -1);
    const col = collimator(id, E, W, refOf(s), r, role.f || P.smallF, role.f || P.smallF, P.nS, role, 0.6);
    notes.push(`${id}: r ${r.toFixed(1)} f ${role.f || P.smallF} front ${col.zTop.toFixed(1)} mm`);
    return col.els;
  }

  function design(input, over) {
    const P = Object.assign({}, DEF, over || {}), S = (input.sources && input.sources.length ? input.sources : [input.source]), env = input.envelope, conv = (input.spec && input.spec.conv) || 'A', notes = [];
    // main columns = LEDs near mid-height; LEDs well above / below it get a small sign / flood lens
    const high = (s) => Math.abs(s.pos[2] - env.center[2]) > 0.4 * env.half[2]; let mains = S.filter((s) => !high(s)), smalls = S.filter(high);
    if (!mains.length) { mains = S.slice(0, 1); smalls = S.slice(1); }
    const roles = mains.map((s, i) => (mains.length === 1 ? P.single : i === 0 ? P.hot : P.wide)), mid = env.center;
    // where a column's rim is centred: its axis leaves the die edge along W and is tilted / yawed, so the rim sits off the LED's own (y, z)
    const at = (s, W, d, sg) => [s.pos[1] + W[1] * d, s.pos[2] + (sg || -1) * dieH(s) / 2 + W[2] * d];
    const wall = (c) => Math.min(env.half[1] - Math.abs(c[0] - mid[1]), env.half[2] - Math.abs(c[1] - mid[2])), dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const Ws = mains.map((s, i) => dirOf(roles[i].yaw, roles[i].pitch, conv));
    let rMain = mains.map(() => 20), C = [], cols;
    for (let it = 0; it < 8; it++) {   // the rim's place depends on the radius and the radius on the room at the rim's place
      cols = mains.map((s, i) => mainColumn('m' + i, s, roles[i], rMain[i], P, conv, env, []));
      C = mains.map((s, i) => at(s, Ws[i], cols[i].zRim));
      rMain = C.map((c, i) => Math.min(wall(c), ...C.filter((q, j) => j !== i).map((q) => dist(c, q) / 2)) - 0.12 - Math.max(cols[i].zTop - cols[i].zRim, 2) * Math.hypot(Ws[i][1], Ws[i][2]));
    }
    const surfaces = [];
    mains.forEach((s, i) => surfaces.push(...mainColumn('m' + i, s, roles[i], rMain[i], P, conv, env, notes).els));
    smalls.forEach((s, i) => {
      const up = s.pos[2] >= mid[2], role = up ? P.sign : P.flood, W = dirOf(role.yaw, role.pitch, conv), c = at(s, W, 13, up ? 1 : -1);
      const r = Math.min(wall(c), ...C.map((q, j) => dist(c, q) - rMain[j]), P.smallR) - 0.15 - 6 * Math.hypot(W[1], W[2]);
      if (r > 1.5) surfaces.push(...smallColumn('s' + i, s, role, r, P, conv, up, notes));
    });
    return { surfaces, notes, needs: { bounces: 4 } };
  }
  RF.LedAplanat = { design, DEF };
  RF.Solvers.register({ id: 'led-aplanat', name: 'LED aplanat columns', version: '0.1', modes: ['spec'], settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve(input) { return design(input); } });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
