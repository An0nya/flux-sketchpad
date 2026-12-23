/* Flux headlamp bench: qwen4max-proj-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-proj-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Projector low-beam solver — FMVSS LB2V, judged as designed. Deterministic.
 * Architecture: ellipsoidal bowl (bulb at focus 1) -> windowed cut-off shield at focus 2 ->
 * aspheric lens with horizontal cylindrical lenslet array (spread) -> vertical field stop. */
(function () {
  'use strict';
  const RF = globalThis.RF;
  const D2R = Math.PI / 180;
  const ABS = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };

  // Subtract axis-aligned hole rects [y0,y1,z0,z1] from a big rect; return the remaining absorbing rects.
  // Sweep in y: between consecutive hole y-edges, subtract the spanning holes' z-intervals from the big z-range.
  function rectSubtract(big, holes) {
    const [Y0, Y1, Z0, Z1] = big;
    const hs = holes.map((h) => [Math.max(Y0, h[0]), Math.min(Y1, h[1]), Math.max(Z0, h[2]), Math.min(Z1, h[3])]).filter((h) => h[1] > h[0] && h[3] > h[2]);
    const ys = [Y0, Y1]; for (const h of hs) { ys.push(h[0], h[1]); }
    const uy = Array.from(new Set(ys)).sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i + 1 < uy.length; i++) {
      const ya = uy[i], yb = uy[i + 1]; if (yb - ya < 1e-6) continue;
      const zs = []; for (const h of hs) if (h[0] <= ya + 1e-6 && h[1] >= yb - 1e-6) zs.push([h[2], h[3]]);
      zs.sort((a, b) => a[0] - b[0]);
      let cur = Z0;
      for (const [z0, z1] of zs) { if (z0 > cur + 1e-6) out.push([ya, yb, cur, z0]); cur = Math.max(cur, z1); }
      if (cur < Z1 - 1e-6) out.push([ya, yb, cur, Z1]);
    }
    return out;
  }

  function module(x2, f, a, bowl, cutV, o) {
    o = o || {};
    const n = o.n || 1.49, edge = o.edge || 1.5, refl = o.reflectivity || 0.9;
    const surfs = [];
    const xL = x2 + f;
    const R = (n - 1) * f, k = -n * n;
    const sag = RF.Geo.conicSag(R, k, a), t = sag + edge;
    const O = [xL, 0, 0], W = [1, 0, 0];
    const glass = { interaction: 'refract', ior: n, iorFront: 1, fresnelT: o.fresnelT || 0.99 };
    surfs.push({ type: 'rev', id: o.pfx + 'lensIn', O, W, ref: [0, 0, 1],
      seg: { kind: 'conic', zv: 0, R, k, r0: 0, r1: a }, front: 1, optics: glass });
    const dy = o.lensDY || 0;   // decenter lens exit in y -> steers beam horizontally
    if (o.prismDeg) {           // wedge exit face: tilts wavefront -> shifts beam h by ~prismDeg/(n-1)
      const cx = Math.tan(o.prismDeg * D2R) / (n - 1);
      surfs.push({ type: 'quad', id: o.pfx + 'lensOut', P: [xL + t, 0, 0], n: [1, 0, 0], ref: [0, 1, 0],
        curv: [0, cx, 0, 0], clip: { kind: 'circle', r: a }, front: 1, optics: glass });
    } else if (o.spreadDeg > 0) {
      const w = o.lensletW || 3, cx = 2 * o.spreadDeg * D2R / ((n - 1) * w), nS = Math.ceil(2 * a / w);
      for (let j = 0; j < nS; j++) {
        const yj = -a + w / 2 + j * w, hy = Math.sqrt(Math.max(0, a * a - Math.pow(Math.abs(yj) + w / 2, 2)));
        if (hy < 0.5) continue;
        surfs.push({ type: 'quad', id: o.pfx + 'll' + j, P: [xL + t, yj + dy, 0], n: [1, 0, 0], ref: [0, 1, 0],
          curv: [cx, 0, 0, 0], clip: { kind: 'rect', hx: w / 2, hy }, front: 1, optics: glass });
      }
    } else {
      surfs.push({ type: 'rev', id: o.pfx + 'lensOut', O, W, ref: [0, 0, 1],
        seg: { kind: 'line', z0: t, r0: 0, z1: t, r1: a }, front: 1, optics: glass });
    }
    surfs.push({ type: 'rev', id: o.pfx + 'lensRim', O, W, ref: [0, 0, 1],
      seg: { kind: 'line', z0: sag, r0: a, z1: t, r1: a }, front: 1, optics: ABS });

    // windowed cut-off shield at focus 2 (disc frame + rectangular window + ceiling)
    const ze = -f * Math.tan(cutV * D2R);
    const P = [x2, 0, 0], nn = [1, 0, 0];
    const winY = o.winY || 16, zWinTop = -f * Math.tan((o.winBotV || -5) * D2R);
    const zCeil = -f * Math.tan((o.ceilV != null ? o.ceilV : 0.6) * D2R);
    const Rh = o.discR || 59;
    const arc = (a0, a1, m) => { const p = []; for (let i = 0; i <= m; i++) { const ang = a0 + (a1 - a0) * i / m; p.push([x2, Rh * Math.cos(ang), Rh * Math.sin(ang)]); } return p; };
    const poly = (id, pts) => surfs.push({ type: 'plane', id: o.pfx + id, P, n: nn, clip: { kind: 'poly', pts3: pts }, optics: ABS });
    // window = zLo<z<zHi, |y|<winY. Beam passes z>ze (cutoff) up to zWinTop (foreground limit);
    // ceiling blocks z<zCeil (stray above topV). For cutV<0, ze>0>zCeil so cutoff binds the bottom.
    const zLo = Math.max(ze, zCeil), zHi = zWinTop;
    const seg = (id, zc, side) => { // side -1: below zc, +1: above zc; vertices ON the circle (convex, inside disc)
      const thC = Math.asin(Math.max(-0.999, Math.min(0.999, zc / Rh)));
      const a0 = side < 0 ? -Math.PI + thC : thC, a1 = side < 0 ? -thC : Math.PI - thC, m = 20, pts = [];
      for (let i = 0; i <= m; i++) { const th = a0 + (a1 - a0) * i / m; pts.push([x2, Rh * Math.cos(th), Rh * Math.sin(th)]); }
      poly(id, pts);
    };
    const ycLo = Math.sqrt(Math.max(0, Rh * Rh - zLo * zLo)), ycHi = Math.sqrt(Math.max(0, Rh * Rh - zHi * zHi));
    const yw = Math.min(winY, Rh * 0.95);
    if (o.blockAbove === true) {
      seg('shB', zLo, -1); seg('shT', zLo, +1);
    } else if (o.signV != null) {
      // Sign light via ISOLATED rectangular holes in the shield above the cutoff. Each hole at shield (y,z)
      // images to output (h,v)=(y/f,-z/f)*57.3 deg. Narrow holes feed the FMVSS sign minima (4U8L/R, 2U4L,
      // 1.5U1R-3R) without flooding the whole above-cutoff field (which would break the maxima & glare).
      const hw = (o.signHW != null ? o.signHW : 1.6) * f / 57.3;   // hole half-width (mm) from deg
      const hh = (o.signHH != null ? o.signHH : 0.9) * f / 57.3;   // hole half-height (mm)
      const hole = (hDeg, vDeg, w, h) => { const yc = hDeg * f / 57.3, zc = -vDeg * f / 57.3, ww = (w != null ? w : hw), hhh = (h != null ? h : hh); return [yc - ww, yc + ww, zc - hhh, zc + hhh]; };
      const sc = o.signScale != null ? o.signScale : 1;
      const holes = [
        hole(-8, 4, 1.0 * sc * f / 57.3, 0.30 * sc * f / 57.3),   // 4U 8L  (min 64)
        hole(8, 4, 1.0 * sc * f / 57.3, 0.30 * sc * f / 57.3),    // 4U 8R  (min 64)
        hole(-4, 2.6, 0.8 * sc * f / 57.3, 0.22 * sc * f / 57.3), // 2U 4L  (min 135); raised to limit 1U/0.5U-left leak
        hole(2, 1.6, 0.6 * sc * f / 57.3, 0.20 * sc * f / 57.3),  // 1.5U 1R-3R (min 200, max 1400)
        hole(2, 0.7, 1.0 * sc * f / 57.3, 0.28 * sc * f / 57.3),  // 0.5U 1R-3R (min 500, max 2700)
      ];
      // central absorbing rectangle y[-yw,yw] x z[zBot,zHi] minus the main window and the sign holes.
      const zBot = Math.min(-o.signV * f / 57.3 - hh - 1, zLo - 1);
      const win = [-yw, yw, zLo, zHi];
      const rects = rectSubtract([-yw, yw, zBot, zHi], [win].concat(holes));
      rects.forEach((r, i) => poly('sc' + i, [[x2, r[0], r[2]], [x2, r[1], r[2]], [x2, r[1], r[3]], [x2, r[0], r[3]]]));
      // outer absorbing caps: top (z>zHi), bottom (z<zBot), left/right of yw over [zBot,zHi]
      seg('shT', zHi, +1); seg('shB', -zBot, -1);   // seg side -1 puts the chord at -zc, so pass -zBot to block z<zBot
      const ycB = Math.sqrt(Math.max(0, Rh * Rh - zBot * zBot));
      poly('shL', [[x2, -yw, zBot], [x2, -yw, zHi], [x2, -ycHi, zHi], [x2, -ycB, zBot]]);
      poly('shR', [[x2, yw, zBot], [x2, yw, zHi], [x2, ycHi, zHi], [x2, ycB, zBot]]);
    } else {
      seg('shB', zLo, -1); seg('shT', zHi, +1);
      poly('shL', [[x2, -yw, zLo], [x2, -yw, zHi], [x2, -ycHi, zHi], [x2, -ycLo, zLo]]);
      poly('shR', [[x2, yw, zLo], [x2, yw, zHi], [x2, ycHi, zHi], [x2, ycLo, zLo]]);
    }

    // horizontal field stop just after the lens: clips output |h| (kills wide horizontal stray flood)
    if (o.slitH > 0) {
      const xs = xL + t + 0.6, yH = f * Math.tan(o.slitH * D2R), ap = a + 1;
      const ph = (id, y0, y1) => surfs.push({ type: 'plane', id: o.pfx + id, P: [xs, 0, 0], n: [1, 0, 0],
        clip: { kind: 'poly', pts3: [[xs, y0, -ap], [xs, y1, -ap], [xs, y1, ap], [xs, y0, ap]] }, optics: ABS });
      ph('slitHL', -ap - 2, -yH); ph('slitHR', yH, ap + 2);
    }
    // vertical field stop just after the lens: clips output vertical angle (kills stray flood)
    if (o.slitUp > 0) {
      const xs = xL + t + 0.5, zT = f * Math.tan(o.slitUp * D2R), zB = f * Math.tan((o.slitDn || -6) * D2R), ap = a + 1;
      const ps = (id, z0, z1) => surfs.push({ type: 'plane', id: o.pfx + id, P: [xs, 0, 0], n: [1, 0, 0],
        clip: { kind: 'poly', pts3: [[xs, -ap, z0], [xs, ap, z0], [xs, ap, z1], [xs, -ap, z1]] }, optics: ABS });
      ps('slitT', zT, ap + 2); ps('slitB', -ap - 2, zB);
    }
    // baffle: absorbing cone hugging the diverging beam from the shield window to the lens rim.
    // blocks stray bowl rays that pass the window but would miss the lens & escape at high angles.
    if (o.baffleR > 0) {
      const bx0 = x2 + 0.5, bx1 = xL + t;
      const r0 = o.baffleR, r1 = o.baffleR1 != null ? o.baffleR1 : a + 0.5;
      surfs.push({ type: 'rev', id: o.pfx + 'baffle', O: [0, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
        seg: { kind: 'line', z0: bx0, r0, z1: bx1, r1 }, front: 1, optics: ABS });
    }

    // bowl: ellipsoid zone(s) wrapping the bulb. Each zone is a conic band [rLo,rHi] about the near vertex.
    const aE = bowl.aEll, c = x2 / 2, cx = c, bE = Math.sqrt(Math.max(1e-6, aE * aE - c * c));
    const Rv = bE * bE / aE, ke = -(c * c) / (aE * aE), xv = cx - aE;
    const uOf = (th) => (4 * aE * aE - x2 * x2) / (4 * aE - 2 * x2 * Math.cos(th * D2R));
    const rOf = (th) => Math.min(uOf(th) * Math.sin(th * D2R), bE * 0.999);
    const zones = bowl.zones || [[bowl.thMin, bowl.thMax]];
    zones.forEach((zn, i) => {
      const ra = rOf(zn[0]), rb = rOf(zn[1]);
      surfs.push({ type: 'rev', id: o.pfx + 'bowl' + i, O: [xv, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
        seg: { kind: 'conic', zv: 0, R: Rv, k: ke, r0: Math.min(ra, rb), r1: Math.max(ra, rb) }, front: o.bowlFront || -1,
        optics: { interaction: 'reflect', reflectivity: refl } });
    });
    return { surfs, xL, ze, xv, info: { R, k, t, sag, Rv, ke, aE, bE } };
  }

  // Transform a surface from the local module frame (beam=+x, bulb at origin) to world:
  // rotate local +x->b, +y->u, +z->v, then translate by org.
  function xformSurf(s, b, u, v, org) {
    const rot = (p) => [b[0] * p[0] + u[0] * p[1] + v[0] * p[2], b[1] * p[0] + u[1] * p[1] + v[1] * p[2], b[2] * p[0] + u[2] * p[1] + v[2] * p[2]];
    const tr = (p) => { const q = rot(p); return [q[0] + org[0], q[1] + org[1], q[2] + org[2]]; };
    const o = Object.assign({}, s);
    if (s.O) o.O = tr(s.O);
    if (s.P) o.P = tr(s.P);
    if (s.W) o.W = rot(s.W);
    if (s.n) o.n = rot(s.n);
    if (s.ref) o.ref = rot(s.ref);
    if (s.clip && s.clip.pts3) o.clip = Object.assign({}, s.clip, { pts3: s.clip.pts3.map(tr) });
    return o;
  }

  function design(input, settings) {
    const env = input.envelope, src = input.source || {};
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const s = settings || {};
    const g = (key, d) => (s[key] != null ? s[key] : d);
    const gA = (key, d) => (s[key] != null && s[key] > 0 ? s[key] : d);   // auto-scale geometry when unset (0)
    // housing frame: beam along the cylinder axis; transverse radius = min of the other two halves.
    const ax = env.axis | 0;
    const org = src.pos || [0, 0, 0];
    const keep = env.keepOut || 5;
    // The beam runs along world +x (photometric convention A). Fit the module inside the housing along that
    // direction: transverse radius is limited by the y/z extents at the beam line; depth by the x walls.
    const radY = env.half[1] - Math.abs(org[1] - env.center[1]);
    const radZ = env.half[2] - Math.abs(org[2] - env.center[2]);
    const rad = Math.max(8, Math.min(radY, radZ));
    const front = env.center[0] + env.half[0];             // front wall (+x)
    const back = env.center[0] - env.half[0];              // back wall (-x)
    const avail = Math.max(40, front - org[0]);            // room from bulb to front wall along the beam
    // scale the optical layout to the housing (public scene: avail~208, rad 60 -> x2 90, f 50, a 25, aEll 55)
    // Fit the whole module (bulb -> shield x2 -> lens x2+f+t) inside the front wall along +x.
    const nn = 1.49, edge = 1.5;
    const tOf = (aa, ff) => RF.Geo.conicSag((nn - 1) * ff, -nn * nn, aa) + edge;
    const D = front - org[0] - 2;                          // usable depth from bulb to just inside front wall
    let x2 = gA('x2', Math.min(90, avail * 0.43));
    let f = gA('f', Math.min(50, avail * 0.24));
    let a = gA('a', Math.min(25, rad * 0.42));
    if (x2 + f + tOf(a, f) > D) {                          // scale the layout down to fit the depth
      const s0 = D / (x2 + f + tOf(a, f));
      // thickness grows super-linearly with aperture, so iterate a couple of times
      for (let it = 0; it < 3 && x2 + f + tOf(a, f) > D; it++) {
        const sc = D / (x2 + f + tOf(a, f));
        x2 *= sc; f *= sc; a *= Math.sqrt(sc);
      }
    }
    // ellipsoid: vertex must stay inside the back wall and the bowl must clear the bulb keep-out sphere.
    const c = x2 / 2;
    const roomBack = org[0] - back;                          // bulb distance from back wall along beam
    // ellipsoid vertex (c-aEll) must stay inside the back wall; its nearest point to the bulb (aEll-c) must clear keep-out.
    let aEll = gA('aEll', Math.min(55, avail * 0.27));
    const lo = c + keep + 1, hi = c + roomBack - 1;        // keep-out lower bound, envelope upper bound
    if (hi >= lo) aEll = Math.max(lo, Math.min(aEll, hi));
    else if (hi > c) aEll = hi;                            // shallow housing: fit the envelope, bowl as large as room allows
    else aEll = c + 0.5;                                   // very shallow: minimal bowl (keep-out may be tight)
    const thMin = g('thMin', 36), thMax = g('thMax', 165), cutV = g('cutV', -0.4);
    const m = module(x2, f, a, { aEll, thMin, thMax, zones: s.zones }, cutV, {
      pfx: 'm', reflectivity: refl, fresnelT: 0.99,
      spreadDeg: g('spreadDeg', 12), lensletW: g('lensletW', 3), lensDY: g('lensDY', -4), prismDeg: g('prismDeg', 0),
      winY: gA('winY', Math.min(20, rad * 0.34)), winBotV: g('winBotV', -5), ceilV: g('ceilV', 0.6), discR: Math.min(59, rad - 1),
      slitUp: g('slitUp', 0), slitDn: g('slitDn', -6), slitH: g('slitH', 0), baffleR: gA('baffleR', Math.min(20, a * 0.8)), baffleR1: gA('baffleR1', Math.min(26, rad - 1)), blockAbove: g('blockAbove', false), signV: g('signV', 4.5), signScale: g('signScale', 1),
    });
    // World frame aligned to the photometric convention A: forward=+x, horizontal h=+y, vertical v=+z.
    // The module's local axes (beam=+x, h=+y, v=+z) therefore map straight onto world axes; only the bulb
    // position translates. This keeps the cutoff horizontal and the RHT asymmetry correct for any housing axis.
    const ID = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const surfs = m.surfs.map((sf) => xformSurf(sf, ID[0], ID[1], ID[2], org));
    return { surfaces: surfs, needs: { bounces: 3 }, notes: ['projector v1', JSON.stringify(m.info)] };
  }

  RF.Solvers.register({
    id: 'proj-hl', name: 'Projector HL', version: '0.2', modes: ['paint'],
    settings: [
      { key: 'x2', label: '2nd focus x', type: 'number', default: 0 },
      { key: 'f', label: 'lens f', type: 'number', default: 0 },
      { key: 'a', label: 'lens aperture', type: 'number', default: 0 },
      { key: 'aEll', label: 'ellipsoid a', type: 'number', default: 0 },
      { key: 'thMin', label: 'cone min deg', type: 'number', default: 36 },
      { key: 'thMax', label: 'cone max deg', type: 'number', default: 165 },
      { key: 'cutV', label: 'cutoff deg', type: 'number', default: -0.4 },
      { key: 'spreadDeg', label: 'h spread deg', type: 'number', default: 12 },
      { key: 'lensletW', label: 'lenslet width', type: 'number', default: 3 },
      { key: 'winY', label: 'shield window half-y', type: 'number', default: 0 },
      { key: 'winBotV', label: 'window bottom deg', type: 'number', default: -5 },
      { key: 'ceilV', label: 'ceiling deg', type: 'number', default: 0.6 },
      { key: 'slitUp', label: 'exit slit up deg', type: 'number', default: 0 },
      { key: 'slitDn', label: 'exit slit down deg', type: 'number', default: -6 },
      { key: 'baffleR', label: 'baffle start radius', type: 'number', default: 0 },
      { key: 'baffleR1', label: 'baffle end radius', type: 'number', default: 0 },
      { key: 'signV', label: 'sign top deg', type: 'number', default: 4.5 },
      { key: 'signScale', label: 'sign hole size scale', type: 'number', default: 0.75 },
    ],
    solve(input, settings) { return design(input, settings); },
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
