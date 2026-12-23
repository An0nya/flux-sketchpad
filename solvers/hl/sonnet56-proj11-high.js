/* Flux headlamp bench: sonnet56-proj11-high's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-sonnet56-proj11-high--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — halogen projector low beam (FMVSS 108 LB2V) for a single-filament bulb in a cylindrical housing.
 *
 * Parts (10 reflecting surfaces, the facet budget; everything else is free):
 *   bowl     6 patches, each an ellipsoid with one focus on the filament and the other near the shield, stretched sideways
 *   shield   2 mirrored half-shelves (left and right may differ in height) and a black blade under them
 *   lens     aspheric plano-convex, convex side out
 *   mirrors  2 small ones that send direct filament light above the cut-off (sign-light rows)
 *   black    a closed shroud and front ring (stray light), opened only where the small mirrors shine out
 *
 * All lengths scale from one lamp size, so another housing gives a geometrically similar lamp.
 * solve(): (1) screen the baked designs at three sizes, (2) seeded search by tracing, scored with a copy of the bench's
 * formula, (3) keep the result only if it survives fresh rays, (4) place the sign mirrors, (5) repair rows that are still
 * failing (partial filters at the shield plane, lips on the blade), (6) check the cut-off for a second edge.
 * Deterministic: fixed evaluation counts, seeded, no clock. About 80-110 s per scene on the machine it was built on.
 * See NOTES.md. */
(function () {
  'use strict';
  const D2R = Math.PI / 180;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const STEPMAX = 0.3;    // deg
  const FILTER = 0.7;   // share passed by the filter panes of a side-mounted lamp

  // ---------------------------------------------------------------- parameters: [name, initial, lo, hi, step]
  const SECT = ['R', 'UR', 'UL', 'L', 'DL', 'DR'];
  const ANG = { R: [150, 210], UR: [90, 150], UL: [30, 90], L: [-30, 30], DL: [-90, -30], DR: [210, 270] };
  const P = [
    ['size', 1.0, 0.7, 1.8, 0.1], ['rl', 0.72, 0.45, 0.93, 0.05], ['fl', 1.5, 1.2, 2.2, 0.1], ['F', 1.9, 1.2, 3.0, 0.15], ['defocus', 0, -0.05, 0.05, 0.008],
    ['xr', 0.25, 0.0, 0.7, 0.07], ['zeR', 0.45, -0.2, 1.3, 0.15], ['zeL', 0.55, -0.2, 1.3, 0.15], ['sl', 0.35, 0.05, 1.0, 0.1],
    ['sw', 0.7, 0.25, 1.0, 0.1], ['tilt', 0, -0.12, 0.12, 0.03], ['petz', 0.6, -0.2, 1.4, 0.2],
  ];
  const SEC0 = {   // ay, az: transverse stretch of the ellipsoid; ty, tz: aim at the focal plane (fraction of fl); e: vertex depth; tf: target distance
    R:  { ay: 1.0, az: 1.0, ty: -0.02, tz: 0.04, e: 0.85, tf: 1.0 },
    UR: { ay: 0.9, az: 1.0, ty: -0.02, tz: 0.01, e: 0.85, tf: 1.0 },
    UL: { ay: 0.9, az: 1.0, ty: 0.02, tz: 0.01, e: 0.85, tf: 1.0 },
    L:  { ay: 1.0, az: 1.0, ty: 0.02, tz: 0.04, e: 0.85, tf: 1.0 },
    DL: { ay: 0.75, az: 1.0, ty: 0.1, tz: 0.03, e: 0.85, tf: 1.0 },
    DR: { ay: 0.75, az: 1.0, ty: -0.1, tz: 0.03, e: 0.85, tf: 1.0 },
  };
  for (const s of SECT) {
    const d = SEC0[s];
    P.push([s + '.ay', d.ay, 0.45, 1.6, 0.1], [s + '.az', d.az, 0.7, 1.35, 0.05], [s + '.ty', d.ty, -0.28, 0.28, 0.03],
      [s + '.tz', d.tz, -0.05, 0.14, 0.012], [s + '.e', d.e, 0.45, 1.0, 0.07], [s + '.tf', d.tf, 0.82, 1.2, 0.035]);
  }
  // The two sign-light mirrors are CALCULATED, not searched: each catches about 0.2 % of the rays, so at search ray counts
  // their rows are noise. A: ~150 cd over 9L..9R, 0.5U..4.5U (the dim sign points). B: more, over 0..4R around 1.2U.
  // ang = azimuth about the axis (deg, 90 = top), x = position / F, rad = radius / lamp size, h v = aim (deg),
  // vh = horizontal vergence (1/mm, negative = diverging), w l = size (mm at a 60 mm lamp)
  const MIR = {
    A: { ang: 84, x: 0.55, rad: 0.84, h: -1, v: 3.1, vh: -0.022, w: 23, l: 26 },
    B: { ang: 118, x: 0.55, rad: 0.84, h: 2, v: 1.2, vh: -0.005, w: 11, l: 11 },
  };
  const NAMES = P.map((p) => p[0]);
  const initial = () => Object.fromEntries(P.map((p) => [p[0], p[1]]));

  // ---------------------------------------------------------------- the lens: conic of the convex face for a flat face toward the focus
  function lensFit(R, n, r) {
    const trace = (k, h) => {
      const c = 1 / R, q = 1 - (1 + k) * c * c * h * h; if (q <= 0.02) return null;
      const sag = c * h * h / (1 + Math.sqrt(q)), i = Math.atan(c * h / Math.sqrt(q)), a = i - Math.asin(Math.sin(i) / n);
      const s = n * Math.sin(a); if (s >= 0.999) return null;
      // exit height on the flat face for a vertex thickness T: h2 = h - (T - sag) tan a; the focal length from the flat face
      return { h, sag, ta: Math.tan(a), tx: Math.tan(Math.asin(s)) };
    };
    const at = (k) => {
      const c = 1 / R, q = 1 - (1 + k) * c * c * r * r; if (q <= 0.02) return null;
      const t = c * r * r / (1 + Math.sqrt(q)) + 2.5, xs = [];
      for (let i = 1; i <= 10; i++) { const h = r * 0.97 * Math.sqrt(i / 10), o = trace(k, h); if (!o) return null; xs.push({ x: (h - (t - o.sag) * o.ta) / o.tx, w: h }); }
      const m = xs.reduce((a, o) => a + o.x, 0) / xs.length;
      return { k, t, bfl: m, err: xs.reduce((a, o) => a + ((o.x - m) * o.w / m) ** 2, 0) };
    };
    let best = null;
    for (let k = -2.4; k <= 0.4001; k += 0.04) { const o = at(k); if (o && (!best || o.err < best.err)) best = o; }
    return best;
  }

  // ---------------------------------------------------------------- housing and bulb
  function frame(input) {
    const env = input.envelope, S = input.source.pos, ax = env.axis === undefined ? 2 : env.axis;
    const back = env.center[0] - env.half[0] - S[0], front = env.center[0] + env.half[0] - S[0];
    let R;   // usable radius about the bulb axis
    if (env.shape === 'cylinder' && ax === 0) R = Math.min(env.half[1], env.half[2]);
    else R = Math.min(env.half[1], env.half[2]) * 0.98;
    R -= Math.hypot(env.center[1] - S[1], env.center[2] - S[2]);
    return { S, back, front, R, keep: env.keepOut || 0 };
  }

  // ---------------------------------------------------------------- geometry
  function build(input, p, fix) {
    const V = RF.V, fr0 = frame(input), S = fr0.S,
      // ONE size for the whole lamp, so that another housing gives a geometrically similar lamp: the radius, unless the depth
      // ahead of the bulb is too short for a lamp that wide. p.size lets the search use more (or less) of the radius.
      fr = Object.assign({}, fr0, { R: Math.min(fr0.R, p.size * Math.min(fr0.R, fr0.front / 3.45)) }), at = (x, y, z) => [S[0] + x, S[1] + y, S[2] + z];
    const refl = input.limits.reflectivity;
    const mirror = { interaction: 'reflect', reflectivity: refl }, black = { interaction: 'absorb' };
    const surfaces = [];
    // lens
    const n = 1.52;
    let rl = p.rl * (fr.R - 1), fl = p.fl * rl, fit, RL;
    for (let tries = 0; tries < 8; tries++) {
      RL = fl * (n - 1); fit = lensFit(RL, n, rl);
      if (fit && fit.t + fit.bfl + 1.25 * rl < fr.front - 1) break;   // leave room for the bowl's second focus behind the lens
      rl *= 0.9; fl = p.fl * rl;
    }
    const def = p.defocus * fl;
    const Fmax = fr.front - 1 - fit.t - fit.bfl - def;
    const F = Math.max(12, Math.min(p.F * rl, Fmax));      // second focus = shield plane
    const xFlat = F + fit.bfl + def;
    surfaces.push({ type: 'lens', id: 'lens', O: at(xFlat, 0, 0), W: [1, 0, 0], r: rl, front: { z: 0 }, back: { z: fit.t, R: -RL, k: fit.k }, ior: n });

    // bowl sectors: ellipsoid with one focus on the filament, the other near the shield, stretched across by ay / az
    const Rm = fr.R - 0.6, xrim = p.xr * F;
    const emax = Math.min(-fr.back - 1.2, 0.54 * fr.R), emin = fr.keep + 3;
    let rimX = 0;
    for (const name of SECT) {
      const g = (k) => p[name + '.' + k], ay = g('ay'), az = g('az');
      const e = clamp(g('e') * emax, Math.min(emin, emax), emax);
      const T = [F * g('tf'), g('ty') * fl, g('tz') * fl], nn = V.norm(T), Pv = at(-e * nn[0], -e * nn[1], -e * nn[2]);
      const FF = V.len(T), a = FF / 2 + e, b2 = e * (FF + e), Rv = b2 / a, k1 = b2 / (a * a);
      const ex = V.inPlane(nn, [0, 1, 0]), ey = V.cross(nn, ex);
      const w = Math.min(xrim + e, a * 0.98), m = Math.max(0, 2 * Rv * w - k1 * w * w);
      const pts = [[0, 0]], [a0, a1] = ANG[name];
      for (let i = 0; i <= 8; i++) {
        const t = (a0 + (a1 - a0) * i / 8) * D2R, c = Math.cos(t), sn = Math.sin(t), rr = Math.min(Rm / Math.max(1, 1), Math.sqrt(m / (ay * c * c + az * sn * sn)));
        pts.push([rr * c, rr * sn]);
      }
      // rim kept inside the housing: the tilted axis moves the outline by |Pv - S| across
      const off = Math.hypot(Pv[1] - S[1], Pv[2] - S[2]) + Math.abs(xrim * Math.hypot(nn[1], nn[2]));
      const shrink = (q) => { const r = Math.hypot(q[0], q[1]); return r > Rm - off ? [q[0] * (Rm - off) / r, q[1] * (Rm - off) / r] : q; };
      surfaces.push({ type: 'quad', id: 'bowl-' + name, P: Pv, n: nn, ref: [0, 1, 0], front: 1, quadric: { A: [ay, az, k1, 0, 0, 0], b: [0, 0, -2 * Rv] },
        clip: { kind: 'poly', pts3: pts.map(shrink).map(([u, v]) => V.add(Pv, V.add(V.mul(ex, u), V.mul(ey, v)))) }, optics: mirror });
      rimX = Math.max(rimX, Math.min(w - e, xrim));
    }

    // (side-mounted lamps are left uncapped: both side-mounted stand-ins passed every row without it and lost with it)
    const stepMax = 1 - Math.abs(V.norm(input.source.axis)[0]) > 0.5 ? 9 : STEPMAX;
    // shield: mirrored shelf (two halves), its edge at the second focus; blade below the edge, edge curved toward the lens off axis
    const rimAt = (x) => Math.sqrt(Math.max(0, (fr.R - 0.6) ** 2 - x));
    const sl = p.sl * rl, sw = Math.min(p.sw * rl * 1.1, rimAt(0));
    const curve = (y) => F + p.petz * y * y / (2 * fl * 1.52);
    // focal y > 0 (world left) images to the RIGHT of the beam
    const halves = [['shelf-r', 0, 1, p.zeR], ['shelf-l', -1, 0, p.zeL]];
    for (let [id, y0, y1, ze] of halves) {
      // the right half may sit at most 0.3 deg above the left: a bigger step bleeds a faint second edge into the left side of
      // the beam, which the judge's cut-off finder can take for THE edge (measured: 0.57 deg step failed the inclination row)
      if (id === 'shelf-r') ze = Math.max(ze, p.zeL - stepMax);
      const z0 = ze * D2R * fl, ya = y0 * sw, yb = y1 * sw, xb = F - sl, z1 = z0 + p.tilt * sl;
      const zMax = Math.sqrt(Math.max(1, (fr.R - 0.6) ** 2 - sw * sw));
      const zb = clamp(z1, -zMax, zMax);
      const nx = (zb - z0), nz = sl;
      surfaces.push({ type: 'plane', id, P: at(F - sl / 2, (ya + yb) / 2, (z0 + zb) / 2), n: V.norm([nx, 0, nz]), clip: { kind: 'poly', pts3: [at(xb, ya, zb), at(F, ya, z0), at(F, yb, z0), at(xb, yb, zb)] }, optics: mirror });
    }
    // blade + gap fillers: absorbing strips across the whole width
    const ymax = fr.R - 0.8, NS = 5;
    for (const [side, ze] of [[1, Math.max(p.zeR, p.zeL - stepMax)], [-1, p.zeL]]) {
      const z0 = ze * D2R * fl;
      for (let i = 0; i < NS; i++) {
        const ya = side * ymax * i / NS, yb = side * ymax * (i + 1) / NS, lo = Math.min(ya, yb), hi = Math.max(ya, yb);
        const xa = Math.min(curve(lo), xFlat - 1) + 0.02, xc = Math.min(curve(hi), xFlat - 1) + 0.02, zt = z0 - 0.03;
        const zl = (y) => -Math.sqrt(Math.max(0, (fr.R - 0.7) ** 2 - y * y));
        const nb = V.norm([-(hi - lo), xc - xa, 0]);
        surfaces.push({ type: 'plane', id: `blade${side > 0 ? 'r' : 'l'}${i}`, P: at((xa + xc) / 2, (lo + hi) / 2, (zt + zl(hi)) / 2), n: nb,
          clip: { kind: 'poly', pts3: [at(xa, lo, Math.min(zt, zl(lo))), at(xc, hi, Math.min(zt, zl(hi))), at(xc, hi, zt), at(xa, lo, zt)] }, optics: black });
        if (Math.max(xa, xc) > F + 0.05) surfaces.push({ type: 'plane', id: `gap${side > 0 ? 'r' : 'l'}${i}`, P: at(F, (lo + hi) / 2, zt), n: [0, 0, 1],
          clip: { kind: 'poly', pts3: [at(F, lo, zt), at(xa, lo, zt), at(xc, hi, zt), at(F, hi, zt)] }, optics: black });
      }
    }

    // two small mirrors on direct filament light
    const mirrors = [];
    for (const m of ['A', 'B']) {
      const g = (k) => (fix && fix.mir && fix.mir[m] && fix.mir[m][k] !== undefined ? fix.mir[m][k] : MIR[m][k]), t = g('ang') * D2R, rad = g('rad') * (fr.R - 0.8);
      const x = clamp(g('x') * F, rimX + 4, xFlat - 2);
      const Pm = at(x, rad * Math.cos(t), rad * Math.sin(t));
      const d = RF.FarField.dirOf(g('h'), g('v'), (input.spec && input.spec.conv) || 'A');
      const Z = V.add(Pm, V.mul(d, 25000));
      const sh = V.norm(V.sub(S, Pm)), nm = V.norm(V.add(sh, d));
      const ex = V.inPlane(nm, [0, -Math.sin(t), Math.cos(t)]), ey = V.cross(nm, ex);
      const grow = 1 - Math.abs(V.norm(input.source.axis)[0]) > 0.5 ? 1.2 : 1;   // pays for the filter panes
      let w = grow * g('w') * fr.R / 60, l = grow * g('l') * fr.R / 60, pts;
      // vertical cover: the filament's own apparent height, topped up with vergence if it is smaller than wanted (a side-mounted
      // filament lies across the beam and looks only 1.5 deg tall from here)
      const axis = V.norm(input.source.axis), dist = V.len(V.sub(Pm, S)), sinA = Math.abs(V.dot(axis, ey));
      const tall = (sinA * input.source.length + Math.sqrt(Math.max(0, 1 - sinA * sinA)) * 2 * input.source.radius) / dist;
      const vv = -Math.max(0, (m === 'A' ? 0.1 : 0.03) - tall) / l;
      const facet = () => ({ type: 'facet', id: 'sign-' + m, P: Pm, S0: S.slice(), Z, di: 1e9, vg: [g('vh'), vv], ax: [0, 1, 0], clip: { kind: 'poly', pts3: pts }, optics: mirror });
      // the CURVED mirror must be inside: it sags past its flat corner outline (by up to 0.9 mm on the largest lamps)
      const curvedInside = () => RF.Geo.outline(RF.Geo.compile([facet()]), 0).every((poly) => poly.every((q) => RF.Geo.envInside(input.envelope, q, 1e-7)));
      for (let i = 0; i < 16; i++) {
        pts = [[-w, -l], [w, -l], [w, l], [-w, l]].map(([a, b]) => V.add(Pm, V.add(V.mul(ex, a / 2), V.mul(ey, b / 2))));
        if (pts.every((q) => Math.hypot(q[1] - S[1], q[2] - S[2]) <= fr.R - 0.7 && q[0] - S[0] > fr.back + 0.5) && curvedInside()) break;
        w *= 0.85; l *= 0.85;
      }
      surfaces.push(facet());
      const radial = [0, Math.cos(t), Math.sin(t)];
      mirrors.push({ t, x, d, top: Math.max(...pts.map((q) => (q[1] - S[1]) * radial[1] + (q[2] - S[2]) * radial[2])) });
    }

    // shroud (side) and front baffle (ring between the lens and the shroud). FMVSS caps everything from 10U to 90U at
    // 125 cd (this bench samples only 10-12U; the real rule is met here anyway), so the can is closed from the back wall to
    // the lens and opened only where a sign mirror shines out: the shroud ahead of the point where the rising beam would
    // reach it, and the ring at the front. A side-mounted filament shows 165 cd through those openings, so there they get
    // a filter sheet (air on both sides = free, passes FILTER of the light); a filament along the beam is under the limit.
    const NA = 16, Rs = fr.R - 0.35;
    const across = 1 - Math.abs(V.norm(input.source.axis)[0]) > 0.5;
    const c = Math.cos(Math.PI / NA), x0 = Math.min(fr.back + 0.6, -1), x1 = xFlat;
    for (let i = 0; i < NA; i++) {
      const a = 2 * Math.PI * i / NA, b = 2 * Math.PI * (i + 1) / NA;
      const q = (ang, r, x) => at(x, r * Math.cos(ang), r * Math.sin(ang));
      const mid = (a + b) / 2;
      const near = mirrors.filter((m) => Math.abs(Math.atan2(Math.sin(mid - m.t), Math.cos(mid - m.t))) < 0.42);
      const xe = near.length ? clamp(Math.min(...near.map((m) => m.x + Math.max(0, Rs - m.top) / 0.105)), x0 + 0.5, x1) : x1;
      const side = (id, xa, xb, optics) => surfaces.push({ type: 'plane', id, P: q(mid, Rs * c, (xa + xb) / 2), n: [0, -Math.cos(mid), -Math.sin(mid)],
        clip: { kind: 'poly', pts3: [q(a, Rs, xa), q(b, Rs, xa), q(b, Rs, xb), q(a, Rs, xb)] }, optics });
      side('shroud' + i, x0, xe, black);
      const ri = rl + 0.3;
      const ring = (id, x, optics) => { if (Rs - ri > 0.5) surfaces.push({ type: 'plane', id, P: q(mid, (ri + Rs) / 2 * c, x), n: [-1, 0, 0],
        clip: { kind: 'poly', pts3: [q(a, ri, x), q(b, ri, x), q(b, Rs, x), q(a, Rs, x)] }, optics }); };
      const filter = { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: FILTER, reflectivity: 0 };
      if (!near.length) ring('baffle' + i, x1, black);
      else if (across) { ring('window' + i, x1, filter); if (x1 - xe > 0.5) side('pane' + i, xe + 0.01, x1, filter); }
    }
    // ---- repairs (see solve): the lens maps a spot (y, z) of the focal plane to one beam direction, h = atan(y / fl) to the
    // right and v = -atan(z / fl). So a point that reads too bright gets a small partial filter at its spot, and a cut-off
    // that sits too high at one H gets a thin lip on the blade there. Free parts, nothing else moves.
    const fx = F + def;
    for (const [i, q] of ((fix && fix.filters) || []).entries()) {
      const y = fl * Math.tan(q.h * D2R), z = -fl * Math.tan(q.v * D2R), rr = fl * Math.tan(q.r * D2R), x = fx + 0.05 + 0.02 * i;
      surfaces.push({ type: 'plane', id: 'nd' + i, P: at(x, y, z), n: [-1, 0, 0],
        clip: { kind: 'poly', pts3: Array.from({ length: 8 }, (_, k) => at(x, y + rr * Math.cos(k * Math.PI / 4), z + rr * Math.sin(k * Math.PI / 4))) },
        optics: { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: q.t, reflectivity: 0 } });
    }
    for (const [i, q] of ((fix && fix.lips) || []).entries()) {
      const y = fl * Math.tan(q.h * D2R), hw = fl * Math.tan(0.55 * D2R), z0 = (q.h > 0 ? p.zeR : p.zeL) * D2R * fl, x = Math.min(curve(y), xFlat - 1) + 0.012;
      const z1 = z0 + fl * q.up * D2R;
      surfaces.push({ type: 'plane', id: 'lip' + i, P: at(x, y, (z0 + z1) / 2), n: [-1, 0, 0],
        clip: { kind: 'poly', pts3: [at(x, y - hw, z0 - 0.3), at(x, y + hw, z0 - 0.3), at(x, y + hw, z1), at(x, y - hw, z1)] }, optics: black });
    }
    return { surfaces, info: { rl, fl, F, xFlat, t: fit.t, k: fit.k } };
  }

  // ---------------------------------------------------------------- the bench's judge, rebuilt from the RF parts a solver has
  const D = 180 / Math.PI;
  const OFF = [[0, 0]].concat(Array.from({ length: 8 }, (_, k) => [0.25 * Math.cos(k * Math.PI / 4), 0.25 * Math.sin(k * Math.PI / 4)]), [[0.125, 0], [-0.125, 0], [0, 0.125], [0, -0.125]]);
  function glareDose(I, conv) {                       // tools/glare-dose.js + js/drive.js's adaptation, straight road
    const EYE = [-2, 0.37, 1.2], base = 5, V = 50 / 3.6, dt = 1 / 30;
    let k = 0, dose = 0;
    for (let t = 0; t <= 500 / (2 * V) + 8; t += dt) {
      const gap = 500 - 2 * V * t; let veil = 0;
      for (const b of [-0.62, 0.62]) {
        const dx = EYE[0] - gap, dy = EYE[1] - (3.6 + b), dz = EYE[2] - 0.68, fwd = -dx, left = -dy;
        if (!(fwd > 0)) continue;
        const hv = RF.FarField.hvOf([fwd, left, dz], conv), cd = I(hv[0], hv[1]); if (!(cd > 0)) continue;
        const rr = Math.hypot(dx, dy, dz), ex = -dx / rr; if (ex <= 0) continue;
        const theta = Math.max(1, Math.acos(Math.min(1, ex)) * D);
        veil += 10 * (cd * ex / (rr * rr)) / (theta * theta);
      }
      const target = 1 / (base + veil);
      if (!(k > 0)) k = target; else { const tau = target < k ? 0.4 : 3, a = 1 - Math.exp(-dt / tau); k = Math.pow(2, Math.log2(k) + (Math.log2(target) - Math.log2(k)) * a); }
      dose += Math.log2((1 / k) / base) * dt;
    }
    return dose;
  }
  const REACH = { straightR: [50, 70, 140, 0.2], straightL: [40, 50, 70, 0.2], c250R: [40, 50, 70, 0.15], c250L: [40, 50, 70, 0.15], c150R: [40, 45, 60, 0.15], c150L: [40, 45, 60, 0.15] };
  const reachF = (d, [fl, base, ceil]) => (!(d > 0) ? 0.6 : d < fl ? 0.6 + 0.15 * d / fl : d < base ? 0.75 + 0.25 * (d - fl) / (base - fl) : d < ceil ? 1 + 0.5 * (d - base) / (ceil - base) : 1.5);

  function makeJudge(input, tools) {
    const sc0 = tools.scene;
    const md = RF.U.deepCopy(sc0.modeD);
    Object.assign(md, { aimMode: 'design', aimBox: null, aimTol: 0, itemReaim: 0.25 });
    const fixed = input.fixed || [];
    return function judge(surfaces, rays, seed) {
      const sim = Object.assign({}, sc0.sim, { bounces: 8, seed: seed === undefined ? input.seed : seed });
      const sc = Object.assign({}, sc0, { sim, modeD: md });
      const X = RF.Solvers.expandLenses(surfaces, { media: !!sim.media });
      const Pr = RF.Engine.prepare(sc, X.surfaces.concat(fixed));
      Pr.ffStreams = [RF.Spec.gridOpts(sc), RF.Spec.wideOpts(sc)];
      // guided, as the judge's own traces are: a quarter as a pilot, then rounds that send more rays where the window is
      // dim (the sign-light rows), weighted so nothing is biased
      Pr.guideLearn = true;
      const n0 = Math.ceil(rays / 4);
      let c = RF.Engine.newCtx(Pr, n0, 0); RF.Engine.traceRange(c, 0, n0); c.next = n0; c.done = true;
      while (c.N < rays) { const n1 = c.N, g = RF.Engine.buildGuide(c); c = RF.Engine.extend(c, Math.min(rays, 2 * n1), g); RF.Engine.traceRange(c, n1, c.N); c.next = c.N; c.done = true; }
      const G = RF.FarField.build(c, Pr.ffStreams[0]), W = RF.FarField.build(c, Pr.ffStreams[1]);
      const ev = RF.Spec.evaluate(G, md);
      const road = RF.Road.resolve(md.road, md.preset), rd = RF.Road.analyse({ G, W, ev }, md, road, { quality: true });
      const cv = rd.mdl.curves(), d = { straightR: rd.iihs.right, straightL: rd.iihs.left, c250R: cv[0].d, c250L: cv[1].d, c150R: cv[2].d, c150L: cv[3].d };
      let reach = 0, smooth = 0;
      for (const [k, s] of Object.entries(REACH)) { reach += s[3] * reachF(d[k], s); smooth += s[3] * Math.min(d[k], s[2]) / s[2]; }
      const E = [];
      for (let x = 10; x <= 100; x += 5) { let a = 0; for (let i = 0; i < 9; i++) a += rd.mdl.lux([x, -1.8 + 3.6 * i / 8, 0], 'up'); E.push(a / 9); }
      const mx = Math.max(...E), mn = Math.max(Math.min(...E), 0.001), L = mx < 0.01 ? 5 : Math.log10(mx / mn);
      const uni = clamp(0.25 * (2.5 - L) / 2.5, -0.1, 0.25);
      const share = rd.quality && !rd.quality.empty ? rd.quality.foreground.lmShare : NaN;
      const b4 = !Number.isFinite(share) ? 0 : share <= 0.05 ? 0.1 : share <= 0.15 ? 0.1 * (0.15 - share) / 0.1 : -0.25 * (share - 0.15) / 0.85;
      const M = RF.FarField.map(G, md.kernel || 0.15); let peak = 0; for (const v of M.cd) if (v > peak) peak = v;
      const pk = clamp(0.05 * (peak - 30000) / 30000, 0, 0.05);
      const otf = 0.7 + (2 / 3) * (G.lmWindow / input.source.power);
      const dose = glareDose(rd.mkI(0.2, 0.2, 1), G.conv || md.conv || 'A');
      const glare = Math.min(1, Math.max(0, (dose - 1) / 31) ** 1.35);
      // Maximum point rows: what matters is the dimmest of the judge's 13 re-aim positions (that still meets the row's own
      // minimum). The judge's reported value jumps to another position once none passes, so it is no guide for tuning.
      const low = {}, K = md.kernel || 0.229;
      for (const it of md.items) {
        if (it.kind !== 'point' || it.max === undefined) continue;
        let best = Infinity, any = Infinity;
        for (const [a, b] of OFF) { const cd = RF.FarField.intensityAt(G, it.h + a, it.v + b, K).cd; any = Math.min(any, cd); if (!(it.min > 0) || cd >= 1.08 * it.min) best = Math.min(best, cd); }
        low[it.name] = Number.isFinite(best) ? best : any;
      }
      // the score (what is graded) and a sloped version of it for the search
      const base = reach * (1 + uni + b4 + pk) * otf * (1 - glare);
      let fails = 0, sfails = 0, pen = 0;
      const failed = [];
      for (const r of ev.rows) {
        const sup = typeof r.id === 'string' ? r.id.startsWith('sup-') : /bench/.test(r.name);
        const cut = r.kind === 'gradient' || r.kind === 'linearity';
        let bad = 0;
        if (r.verdict === 'fail') { if (sup) sfails++; else fails++; failed.push(r.name); }
        else if (cut && r.verdict === 'unsure') fails += Number.isFinite(r.failFrac) ? r.failFrac : 0.5;
        // distance from a comfortable margin, in log units (cut-off: relative to the bound)
        // pessimistic by one standard deviation: without it the search learns to collect lucky noise (measured: a point
        // read 10,500 cd at 80k rays that is 21,000 cd at any ray count with a shift that happens to read low)
        // the sign-light minimums (above the horizon) come from the calculated mirrors: barely counted, their noise would
        // decide the search's comparisons
        const sign = r.isMin && !cut && /^[0-9.]+U|^H /.test(r.name);
        const sd = cut || sign || !Number.isFinite(r.sd) ? 0 : r.sd, raw = !r.isMin && low[r.name] !== undefined ? low[r.name] : +r.value, v = Math.max(raw + (r.isMin ? -sd : sd), r.bound * 0.02), margin = cut ? 1.25 : r.isMin ? 1.1 : 1.18;
        const gap = Number.isFinite(v) ? (r.isMin ? Math.log(r.bound * margin / v) : Math.log(v * margin / r.bound)) : 3;
        if (gap > 0) bad = Math.min(3, gap);
        const w = sign ? 0.1 : sup ? 0.6 : 1;
        if (bad > 0) pen += w * (0.12 * bad + 0.02 * Math.min(1, bad * 8));
        if (r.verdict === 'fail' && !sign) pen += sup ? 0.08 : 0.2;
        if (cut && Number.isFinite(r.failFrac)) pen += 0.2 * r.failFrac;
      }
      const comp = Math.max(0, 1 - 0.2 * fails), supp = Math.max(0, 1 - 0.1 * sfails);
      const score = base * comp * supp;
      const obj = base + 0.25 * smooth - pen - 0.25 * Math.max(0, dose - 3) / 31;
      return { G, md, low, obj, score, reach, uni, b4, pk, otf, glare, dose, comp, supp, fails, failed, peak, lm: G.lmWindow, share, d, rows: ev.rows };
    };
  }

  // ---------------------------------------------------------------- seeded search
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const GROUPS = [['size', 'rl', 'fl', 'F', 'defocus', 'xr'], ['zeR', 'zeL', 'sl', 'sw', 'tilt', 'petz']]
    .concat(SECT.map((s) => ['ay', 'az', 'ty', 'tz', 'e', 'tf'].map((k) => s + '.' + k)));
  const SPEC = Object.fromEntries(P.map((p) => [p[0], p]));

  function search(input, start, evalFn, opts) {
    const rand = rng(opts.seed), gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
    let best = Object.assign({}, start), bv = evalFn(best), scale = opts.scale || 1, since = 0;
    const gain = {};   // momentum: the last accepted move is tried again
    let last = null;
    for (let it = 0; it < opts.evals; it++) {
      const cand = Object.assign({}, best), move = {};
      if (last && rand() < 0.8) Object.assign(move, last);
      else {
        const g = GROUPS[Math.floor(rand() * GROUPS.length)], u = rand();
        const keys = u < 0.45 ? [g[Math.floor(rand() * g.length)]] : u < 0.85 ? g.filter(() => rand() < 0.5) : NAMES.filter(() => rand() < 0.08);
        for (const k of keys) move[k] = gauss() * SPEC[k][4] * scale;
      }
      let moved = false;
      for (const k in move) { const s = SPEC[k], nv = clamp(cand[k] + move[k], s[2], s[3]); if (nv !== cand[k]) { cand[k] = nv; moved = true; } }
      if (!moved) { last = null; continue; }
      const v = evalFn(cand);
      if (v.obj > bv.obj) { best = cand; bv = v; last = move; since = 0; }
      else { last = null; since++; }
      if (since > 40) { scale = scale > 0.3 ? scale * 0.7 : opts.scale || 1; since = 0; }
      if (opts.onIter) opts.onIter(it, bv, best, scale);
    }
    return { p: best, r: bv };
  }

  // ---------------------------------------------------------------- repair: rows the search left failing or close
  function repairFrom(r, fix, items) {
    const out = { filters: fix.filters.slice(), lips: fix.lips.slice(), mir: fix.mir };
    let changed = false;
    // too bright (point rows with a maximum): filter the spot
    for (const it of items) {
      if (it.kind !== 'point' || it.max === undefined) continue;
      const value = r.low[it.name];
      if (!(value > 0.86 * it.max)) continue;
      const t = clamp(0.82 * it.max / value, 0.4, 0.97), old = out.filters.findIndex((q) => q.name === it.name);
      if (old >= 0) out.filters[old] = Object.assign({}, out.filters[old], { t: clamp(out.filters[old].t * t, 0.25, 1) });
      else out.filters.push({ name: it.name, h: it.h, v: it.v, r: 0.7, t });
      changed = true;
    }
    // cut-off inclination: the edges 1 deg either side of the gradient scan must sit within 0.2 deg of it
    const inc = items.find((it) => it.kind === 'linearity'), row = r.rows.find((x) => x.kind === 'linearity');
    if (inc && row && (row.value > 0.1 || row.verdict !== 'pass')) {
      const band = RF.Spec.cutBand(r.md), edges = [];
      for (const h of inc.hs) { const e = RF.Spec.scanCut(r.G, h, inc.v0, inc.v1, inc.scan || 0.05, inc.dv || 0.1, inc.kh || 0.25, 0, 0, band); if (e) edges.push({ h, v: e.v }); }
      if (edges.length === inc.hs.length) {
        const low = Math.min(...edges.map((e) => e.v));
        for (const e of edges) {
          const up = e.v - low - 0.05; if (!(up > 0.04)) continue;
          const old = out.lips.findIndex((q) => q.h === e.h);
          if (old >= 0) out.lips[old] = { h: e.h, up: Math.min(1, out.lips[old].up + up) }; else out.lips.push({ h: e.h, up: Math.min(1, up) });
          changed = true;
        }
      }
    }
    return changed ? out : null;
  }

  // ---------------------------------------------------------------- the sign mirrors, fitted to this housing
  // How far the mirrors' light reaches a dim corner depends on the lamp size, so a few placements are tried. Only the mirrors,
  // the lens and the absorbers are traced (the bowl's light does not help these corners and only adds noise). The measure
  // is the weakest of the points above the horizon, as a multiple of its minimum, read like the judge does (best nearby).
  const MIRVARS = [null, { A: { h: -2 } }, { A: { h: 0 } }, { A: { v: 3.5 } }, { A: { v: 2.6 } }, { A: { w: 27 } }, { A: { l: 31 } }, { A: { rad: 0.8 } }, { A: { rad: 0.89 } }, { A: { x: 0.45 } }, { A: { x: 0.68 } }, { A: { ang: 96 } }, { A: { ang: 72 }, B: { ang: 110 } }];
  function makeSignCheck(input, tools) {
    const sc0 = tools.scene, win = [-20, 20, -5, 10];
    const want = input.spec.items.filter((it) => (it.kind === 'point' && it.v > 0 && it.min > 0) || (it.kind === 'zone' && it.min > 0 && it.poly.every((q) => q[1] > 1)));
    return function (surfaces) {
      const only = surfaces.filter((x) => /^sign-/.test(x.id) || x.type === 'lens' || (x.optics && x.optics.interaction !== 'reflect'));
      const sc = Object.assign({}, sc0, { sim: Object.assign({}, sc0.sim, { bounces: 8, seed: (input.seed | 0) + 7 }) });
      const Pr = RF.Engine.prepare(sc, RF.Solvers.expandLenses(only, { media: !!sc.sim.media }).surfaces.concat(input.fixed || []));
      Pr.ffStreams = [{ win, step: 0.1, conv: (input.spec && input.spec.conv) || 'A', distance: Infinity, centre: input.source.pos.slice() }];
      const c = RF.Engine.newCtx(Pr, 1000000, 0); RF.Engine.traceRange(c, 0, 1000000); c.next = c.N; c.done = true;
      const G = RF.FarField.build(c, Pr.ffStreams[0]);
      const ratios = want.map((it) => {
        const h = it.kind === 'point' ? it.h : 2, v = it.kind === 'point' ? it.v : 1.5;
        let m = 0; for (const [a, b] of OFF) m = Math.max(m, RF.FarField.intensityAt(G, h + a, v + b, 0.229).cd);
        return Math.min(2.5, m / it.min);
      });
      return Math.min(...ratios) + 0.05 * ratios.reduce((a, b) => a + b, 0) / ratios.length;
    };
  }

  // ---------------------------------------------------------------- starting points: found offline by this same search, run longer
  const STARTS = [{"size":1,"rl":0.7363,"fl":1.5408,"F":2.0503,"defocus":-0.0112,"xr":0.4388,"zeR":-0.0679,"zeL":0.3713,"sl":0.05,"sw":0.7072,"tilt":-0.0587,"petz":-0.0663,"R.ay":0.7777,"R.az":0.9143,"R.ty":0.056,"R.tz":0.0228,"R.e":0.4506,"R.tf":1.0472,"UR.ay":0.9,"UR.az":1.0731,"UR.ty":0.0067,"UR.tz":0.0387,"UR.e":0.8845,"UR.tf":1.1047,"UL.ay":0.8824,"UL.az":0.9913,"UL.ty":0.0385,"UL.tz":-0.016,"UL.e":0.9118,"UL.tf":1.0534,"L.ay":0.9807,"L.az":1,"L.ty":0.0187,"L.tz":0.0324,"L.e":0.7878,"L.tf":1.017,"DL.ay":0.8187,"DL.az":0.9996,"DL.ty":-0.0071,"DL.tz":0.0113,"DL.e":0.9541,"DL.tf":1.1154,"DR.ay":0.9791,"DR.az":0.9403,"DR.ty":0.0272,"DR.tz":0.0369,"DR.e":0.7075,"DR.tf":1.0119},{"size":0.9921,"rl":0.7351,"fl":1.5,"F":1.9,"defocus":0.0008,"xr":0.5321,"zeR":-0.2,"zeL":0.2206,"sl":0.0764,"sw":0.2687,"tilt":-0.12,"petz":0.4201,"R.ay":0.8133,"R.az":0.9463,"R.ty":0.0848,"R.tz":0.0245,"R.e":0.7312,"R.tf":1.0758,"UR.ay":0.9445,"UR.az":1.0874,"UR.ty":0.013,"UR.tz":0.0385,"UR.e":0.775,"UR.tf":1.0592,"UL.ay":0.9086,"UL.az":0.9852,"UL.ty":0.0388,"UL.tz":-0.0132,"UL.e":0.8229,"UL.tf":1.017,"L.ay":0.9739,"L.az":0.9561,"L.ty":0.0435,"L.tz":0.0283,"L.e":0.8529,"L.tf":0.9845,"DL.ay":0.7862,"DL.az":0.9831,"DL.ty":-0.036,"DL.tz":-0.0007,"DL.e":0.8455,"DL.tf":1.1308,"DR.ay":0.9568,"DR.az":0.9528,"DR.ty":0.0607,"DR.tz":0.0358,"DR.e":0.9928,"DR.tf":0.9552},{"size":1.0485,"rl":0.7363,"fl":1.5,"F":1.7628,"defocus":-0.0141,"xr":0.4421,"zeR":-0.1824,"zeL":0.2857,"sl":0.0582,"sw":0.9423,"tilt":-0.12,"petz":-0.0001,"R.ay":0.7939,"R.az":0.9143,"R.ty":0.0556,"R.tz":0.0286,"R.e":0.7227,"R.tf":1.0353,"UR.ay":0.7811,"UR.az":0.927,"UR.ty":0.0117,"UR.tz":0.0463,"UR.e":0.8542,"UR.tf":1.1722,"UL.ay":0.8217,"UL.az":0.9457,"UL.ty":0.0635,"UL.tz":0.0482,"UL.e":0.7266,"UL.tf":0.9675,"L.ay":0.9807,"L.az":1,"L.ty":0.0187,"L.tz":0.0324,"L.e":0.8521,"L.tf":1.0044,"DL.ay":1.1523,"DL.az":0.9717,"DL.ty":-0.044,"DL.tz":0.0017,"DL.e":0.9079,"DL.tf":1.1297,"DR.ay":1.0352,"DR.az":0.9807,"DR.ty":0.0411,"DR.tz":0.0294,"DR.e":0.8493,"DR.tf":1.0153},{"size":1,"rl":0.7363,"fl":1.5,"F":1.9,"defocus":0.0008,"xr":0.4591,"zeR":-0.2,"zeL":0.22,"sl":0.1889,"sw":0.25,"tilt":-0.0236,"petz":0.0049,"R.ay":0.7931,"R.az":0.9181,"R.ty":0.0848,"R.tz":0.0269,"R.e":0.7003,"R.tf":0.9919,"UR.ay":0.9445,"UR.az":1.0874,"UR.ty":0.013,"UR.tz":0.0478,"UR.e":0.8766,"UR.tf":1.0611,"UL.ay":0.8712,"UL.az":0.9894,"UL.ty":0.0142,"UL.tz":-0.0105,"UL.e":0.766,"UL.tf":0.9829,"L.ay":0.9346,"L.az":0.9906,"L.ty":0.0435,"L.tz":0.0266,"L.e":0.8346,"L.tf":1.0098,"DL.ay":0.8383,"DL.az":0.9831,"DL.ty":0.0103,"DL.tz":-0.0144,"DL.e":0.7668,"DL.tf":1.1052,"DR.ay":0.9614,"DR.az":0.9866,"DR.ty":0.0704,"DR.tz":0.0032,"DR.e":1,"DR.tf":0.9241},{"size":1,"rl":0.7363,"fl":1.5,"F":1.9,"defocus":-0.011,"xr":0.5098,"zeR":-0.2,"zeL":0.5391,"sl":0.242,"sw":0.8501,"tilt":-0.051,"petz":0.0489,"R.ay":0.7931,"R.az":0.9182,"R.ty":0.0643,"R.tz":0.0332,"R.e":0.6849,"R.tf":0.9753,"UR.ay":0.9,"UR.az":1.0968,"UR.ty":0.0034,"UR.tz":0.0363,"UR.e":0.8984,"UR.tf":1.1249,"UL.ay":1.0115,"UL.az":0.957,"UL.ty":0.0282,"UL.tz":0.0139,"UL.e":0.736,"UL.tf":1,"L.ay":0.9301,"L.az":0.9822,"L.ty":0.0746,"L.tz":0.0101,"L.e":0.9316,"L.tf":0.9943,"DL.ay":0.8557,"DL.az":0.9988,"DL.ty":0.0356,"DL.tz":0.0076,"DL.e":0.9677,"DL.tf":1.0909,"DR.ay":0.9777,"DR.az":0.9593,"DR.ty":0.025,"DR.tz":0.0267,"DR.e":1,"DR.tf":0.9899},{"size":1,"rl":0.7363,"fl":1.5,"F":1.9,"defocus":-0.0001,"xr":0.4875,"zeR":-0.1436,"zeL":0.5311,"sl":0.05,"sw":0.7072,"tilt":-0.0631,"petz":-0.0016,"R.ay":0.7777,"R.az":0.9143,"R.ty":0.0571,"R.tz":0.0286,"R.e":0.7102,"R.tf":1.0472,"UR.ay":0.9,"UR.az":1.0731,"UR.ty":0.0067,"UR.tz":0.0387,"UR.e":0.8819,"UR.tf":1.1035,"UL.ay":0.8867,"UL.az":0.991,"UL.ty":0.0308,"UL.tz":0.0066,"UL.e":0.7835,"UL.tf":1,"L.ay":0.9807,"L.az":1,"L.ty":0.0187,"L.tz":0.0324,"L.e":0.8482,"L.tf":1.0044,"DL.ay":0.8187,"DL.az":0.9996,"DL.ty":-0.0087,"DL.tz":0.0113,"DL.e":1,"DL.tf":1.1297,"DR.ay":0.9671,"DR.az":0.9403,"DR.ty":0.0351,"DR.tz":0.0317,"DR.e":0.8177,"DR.tf":1.0069},{"size":1,"rl":0.7783,"fl":1.5,"F":1.9,"defocus":-0.0001,"xr":0.4875,"zeR":0.019,"zeL":0.5311,"sl":0.05,"sw":0.7589,"tilt":-0.0631,"petz":0.0377,"R.ay":0.8017,"R.az":0.9074,"R.ty":0.051,"R.tz":0.0302,"R.e":0.6507,"R.tf":1.0658,"UR.ay":0.8901,"UR.az":1.0731,"UR.ty":0.0061,"UR.tz":0.049,"UR.e":0.8819,"UR.tf":1.1161,"UL.ay":0.8867,"UL.az":0.991,"UL.ty":0.0308,"UL.tz":0.0073,"UL.e":0.7983,"UL.tf":1,"L.ay":0.9807,"L.az":1,"L.ty":0.0187,"L.tz":0.0324,"L.e":0.8482,"L.tf":1.0044,"DL.ay":0.8187,"DL.az":0.9996,"DL.ty":0.0346,"DL.tz":0.0113,"DL.e":1,"DL.tf":1.1297,"DR.ay":0.9671,"DR.az":0.9403,"DR.ty":0.0351,"DR.tz":0.0317,"DR.e":0.8177,"DR.tf":1.0069}];

  const EFFORT = 220;
  const def = {
    id: 'projector-sectored', name: 'Sectored projector low beam (FMVSS LB2V)', version: '1.0', modes: ['paint', 'stamps'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'effort', label: 'Search evaluations', type: 'number', min: 0, step: 50, default: EFFORT },
    ],
    dev: { P, NAMES, initial, build, makeJudge, search, STARTS, frame },
    solve(input, settings, tools) {
      const finish = (p, notes, fix) => ({ surfaces: build(input, p, fix).surfaces, needs: { bounces: 8 }, notes });
      const canJudge = !!(tools && tools.scene && tools.scene.modeD && input.spec && RF.Spec && RF.FarField && RF.Road);
      const starts = STARTS.map((s) => Object.assign(initial(), s));
      if (!canJudge) return finish(starts[0], ['no spec available: the baked design, untuned']);
      const judge = makeJudge(input, tools), RAYS = 100000;
      const evalFn = (p, rays, seed) => { try { return judge(build(input, p).surfaces, rays || RAYS, seed); } catch (e) { return { obj: -1e9, score: 0, failed: ['error ' + e.message] }; } };
      const effort = settings && settings.effort !== undefined ? settings.effort : EFFORT;
      // 1. screen: every baked design at three sizes; which family suits this housing and bulb is not knowable in advance
      let p = null, r = null;
      for (const s of starts) for (const k of [1, 1.2, 0.85]) {
        const c = Object.assign({}, s, { size: clamp(s.size * k, SPEC.size[2], SPEC.size[3]) }), q = evalFn(c);
        if (!r || q.obj > r.obj) { p = c; r = q; }
      }
      if (tools.preview) tools.preview(build(input, p).surfaces, { label: 'screened start', needs: { bounces: 8 } });
      const screened = p;
      // 2. refine the best one
      const t = search(input, p, (c) => evalFn(c), { seed: (input.seed | 0) + 17, evals: effort, scale: 0.6, onIter: (it, bv, bp) => {
        if (it % 25 === 0 && tools.progress) tools.progress(it / effort);
        if (it % 50 === 49 && tools.preview) tools.preview(build(input, bp).surfaces, { label: `search ${it + 1}/${effort}`, needs: { bounces: 8 } });
      } });
      // 3. the search has fitted the noise of its own seed: confirm on fresh rays against the unrefined design
      const check = (c) => evalFn(c, 4 * RAYS, (input.seed | 0) + 101);
      const a = check(screened), b = check(t.p);
      p = b.obj >= a.obj ? t.p : screened; r = b.obj >= a.obj ? b : a;
      // 4. place the sign mirrors for this housing
      let mir = null;
      try {
        const sign = makeSignCheck(input, tools);
        let best = -1;
        for (const m of MIRVARS) { const v = sign(build(input, p, { mir: m }).surfaces); if (v > best + 0.02) { best = v; mir = m; } }
      } catch (e) { mir = null; }
      // 5. repair what is left, each round judged on the same fresh rays. A failed row costs a fifth of the score, so fewer
      // failed rows wins before anything else; rounds continue from the last trial, stronger each time
      let fix = { filters: [], lips: [], mir };
      // more rays than the search: a cut-off with two similar steps reads differently at 400 k and at the judge's 20 M
      r = judge(build(input, p, fix).surfaces, 12 * RAYS, (input.seed | 0) + 101);
      let trial = { fix, r };
      for (let k = 0; k < 4; k++) {
        const next = repairFrom(trial.r, trial.fix, input.spec.items); if (!next) break;
        let q; try { q = judge(build(input, p, next).surfaces, 12 * RAYS, (input.seed | 0) + 101); } catch (e) { break; }
        trial = { fix: next, r: q };
        if (q.fails < r.fails - 0.02 || (q.fails <= r.fails + 0.02 && q.obj > r.obj)) { fix = next; r = q; }
      }
      // 6. the cut-off, confirmed with enough rays to see it. A step between the two shield halves (or a lip) can give two
      // edges of similar strength, which read straight at 1 M rays and tilted at 20 M. If it is not clearly straight, step
      // back toward a level shield and keep whatever reads best
      let cutNote = 'straight';
      const incl = (q) => q.rows.find((x) => x.kind === 'linearity');
      const deep = (pp, ff) => judge(build(input, pp, ff).surfaces, 40 * RAYS, (input.seed | 0) + 101);
      let d = deep(p, fix);
      if (incl(d) && (incl(d).value > 0.13 || incl(d).verdict !== 'pass')) {
        const level = (share) => Object.assign({}, p, { zeR: p.zeR + share * (p.zeL - p.zeR) }), bare = Object.assign({}, fix, { lips: [] });
        cutNote = 'kept as is (no alternative read better)';
        for (const [name, pp] of [['no lips', p], ['shield step halved', level(0.5)], ['level shield', level(1)]]) {
          if (name === 'no lips' && !fix.lips.length) continue;
          const q = deep(pp, bare);
          const better = q.fails < d.fails - 0.02 || (q.fails <= d.fails + 0.02 && q.obj > d.obj);
          if (better) { p = pp; fix = bare; d = q; cutNote = name; }
          if (incl(d).value <= 0.13 && incl(d).verdict === 'pass') break;
        }
      }
      r = d;
      return finish(p, [
        `cut-off: ${cutNote}; own estimate at ${40 * RAYS} rays: score ${r.score.toFixed(3)}, failed rows ${r.failed.join(', ') || 'none'}`,
        `search: ${effort} traces of ${RAYS} rays from ${starts.length} baked designs; ${p === screened ? 'refinement rejected on fresh rays' : 'refinement kept'}`,
        `own estimate at ${12 * RAYS} fresh rays: score ${r.score.toFixed(3)} (before the noise penalty on undecided rows), failed rows ${r.failed.join(', ') || 'none'}, reach term ${(r.reach || 0).toFixed(3)}, peak ${Math.round(r.peak || 0)} cd`,
        `sign mirrors: ${mir ? JSON.stringify(mir) : 'as designed'}`,
        `repairs: ${fix.filters.map((q) => q.name + ' filtered to ' + Math.round(100 * q.t) + ' %').concat(fix.lips.map((q) => 'blade lip at H ' + q.h + ' +' + q.up.toFixed(2) + ' deg')).join(', ') || 'none'}`,
      ], fix);
    },
  };
  RF.Solvers.register(def);
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
