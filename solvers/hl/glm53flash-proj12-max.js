/* Flux headlamp bench: glm53flash-proj12-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm53flash-proj12-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — "halogen-projector LB2V" solver (measured design, see NOTES.md).
 *
 * Design (all lengths mm, in the lamp frame: source at origin, filament axis = +x):
 *   - Conic glass reflector (bowl), e = 0.55, second focus at x = d2 = 28: images the coil
 *     onto the focal plane at x = 28 with magnification m = (1+e)/(1-e) ~ 3.4.
 *   - Below-image absorbing shield (plate) at x = 28, top edge z = +0.31: sets the cut-off
 *     (the visible image z > 0.31 leaves the lens at V = -z/45 rad).
 *   - Absorbing disc (mcap) at x = 9.4 r = 4.25 (rear of capsule light) and an absorbing
 *     tube x 26..115 r = 45 (kills rays that miss the lens).
 *   - Hyperbolic condenser lens (k = -n^2, stigmatic for the on-axis focus) f = 45,
 *     aperture r = 40, decentered dy = -1.2; front vertex at x = 73.
 *   - Thin absorber blade after the lens at z = +0.45 (x 100..200): trims residual
 *     up-aberrated light (sky glow / 0.5U zone guard).
 *   - Nine bypass facets around the lens rim (via-lens facet at rho 20 + eight ring facets
 *     at rho 45..50), each an ellipsoid patch imaging the source onto a far aim point:
 *       A   via-lens   -> bench 1.3D 3R/4R hotspot (V -1.4, H +3)
 *       B'  12R bench  (V -2, H +12)      C'  12L bench (V -2, H -12)
 *       D'  15R        (V -2, H +15)      E'  15L       (V -2, H -15)
 *       M1  9L row     (V -2, H -9)       H1  0.5U 1R-3R (V +0.7, H +2)
 *       J1  2U 4L      (V +2, H -6)       K2  4U 8R     (V +4, H +8)
 *     Azimuths are spread so no patch shadows another's feed rays (see NOTES.md).
 *
 * Budget: bowl + 9 facets = 10 reflecting surfaces (lenses/shields/absorbers are free).
 * If limits.maxFacets < 10 the lowest-priority facets are dropped (order: A, K2, J1, M1,
 * H1, E', D', C'; the bowl is always kept).
 *
 * The whole construction is scaled uniformly if the housing box cannot fit it, and is
 * emitted in world coordinates (source.pos / source.axis). Deterministic: no randomness.
 */
'use strict';

RF.Solvers.register({
  id: 'halogen-proj-lb2v',
  name: 'Halogen projector LB2V (measured design)',
  version: '1.0',
  modes: ['paint'],

  settings: [],

  solve(input, s, tools) {
    const notes = [];
    const src = input.source;
    const pos = src.pos || [0, 0, 0];
    let ax = src.axis || [1, 0, 0];
    const alen = Math.hypot(ax[0], ax[1], ax[2]) || 1;
    ax = [ax[0] / alen, ax[1] / alen, ax[2] / alen];

    // ---- lamp frame (x along the filament) and world transform ----
    let e1, e2;
    if (Math.abs(ax[0]) > 0.9) { e1 = [0, 1, 0]; e2 = [0, 0, 1]; }
    else {
      e1 = [-ax[1], ax[0], 0];
      const l = Math.hypot(e1[0], e1[1], e1[2]) || 1; e1 = [e1[0] / l, e1[1] / l, e1[2] / l];
      e2 = [ax[1] * e1[2] - ax[2] * e1[1], ax[2] * e1[0] - ax[0] * e1[2], ax[0] * e1[1] - ax[1] * e1[0]];
    }
    const toW = (p) => [pos[0] + p[0] * ax[0] + p[1] * e1[0] + p[2] * e2[0],
                        pos[1] + p[0] * ax[1] + p[1] * e1[1] + p[2] * e2[1],
                        pos[2] + p[0] * ax[2] + p[1] * e1[2] + p[2] * e2[2]];
    const dirW = (d) => [d[0] * ax[0] + d[1] * e1[0] + d[2] * e2[0],
                         d[0] * ax[1] + d[1] * e1[1] + d[2] * e2[1],
                         d[0] * ax[2] + d[1] * e1[2] + d[2] * e2[2]];
    const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

    // ---- target frame: aim direction for (V deg up, H deg right) ----
    const t = input.target || {};
    const n = norm(t.n || [-1, 0, 0]);
    const tu = norm(t.tu || [0, -1, 0]);
    const tv = norm(t.tv || [0, 0, 1]);
    const fwd = [-n[0], -n[1], -n[2]];
    const aim = (V, H) => {
      const vr = V * Math.PI / 180, hr = H * Math.PI / 180;
      return norm([fwd[0] * Math.cos(vr) + tu[0] * Math.sin(hr) + tv[0] * Math.sin(vr),
                   fwd[1] * Math.cos(vr) + tu[1] * Math.sin(hr) + tv[1] * Math.sin(vr),
                   fwd[2] * Math.cos(vr) + tu[2] * Math.sin(hr) + tv[2] * Math.sin(vr)]);
    };

    // ---- housing fit: scale the whole construction if the housing is too small ----
    let sc = 1, xMax = 1e9, radMax = 1e9, isCyl = false;
    try {
      const c = input.envelope.center, h = input.envelope.half;
      isCyl = input.envelope.shape === 'cylinder';
      let mr = 0;
      for (let i = 0; i < 8; i++) {
        const w = [c[0] + (i & 1 ? h[0] : -h[0]), c[1] + (i & 2 ? h[1] : -h[1]), c[2] + (i & 4 ? h[2] : -h[2])];
        const p = [w[0] - pos[0], w[1] - pos[1], w[2] - pos[2]];
        const lx = p[0] * ax[0] + p[1] * ax[1] + p[2] * ax[2];
        const ly = p[0] * e1[0] + p[1] * e1[1] + p[2] * e1[2];
        const lz = p[0] * e2[0] + p[1] * e2[1] + p[2] * e2[2];
        xMax = Math.max(xMax, lx);
        mr = Math.max(mr, Math.hypot(ly, lz));
      }
      if (isCyl) {   // cylinder about the envelope axis: radius = the transverse half-extent
        const ai = input.envelope.axis || 0;
        const rp = Math.min(h[(ai + 1) % 3], h[(ai + 2) % 3]);
        const ca = [c[0] - pos[0], c[1] - pos[1], c[2] - pos[2]];
        const along = ca[0] * ax[0] + ca[1] * ax[1] + ca[2] * ax[2];
        xMax = Math.min(xMax, along + h[ai]);
        radMax = rp;
        mr = Math.min(mr, rp);
      }
      // 97 = axial need (lens back); 59.5 = radial need (outermost patch corner rho+w = 59)
      const sx = (xMax - 12) / 97, sr = (mr - 0.5) / 59.5;
      sc = Math.max(0.3, Math.min(1, sx, sr));
      if (sc < 0.999) notes.push('housing fit: construction scaled x' + sc.toFixed(2));
    } catch (e) { /* keep sc = 1, unbounded */ }
    const S = (x) => x * sc;

    const d2 = S(28), F = S(45), NGL = 1.49;
    const refl = Math.min(0.9, (input.limits && input.limits.reflectivity) || 0.9);

    // ---- conic bowl: second focus at x = d2 ----
    const eC = 0.55;
    const a = d2 / (2 * eC), Rv = a * (1 - eC * eC), kc = -eC * eC;
    const zv = -Rv / (1 + eC);
    const rho = (th) => Rv / (1 - eC * Math.cos(th));
    const th1 = 168 * Math.PI / 180, th2 = 88 * Math.PI / 180;

    // ---- hyperbolic condenser (k = -n^2, stigmatic for the focus at x = d2) ----
    const Rf = (NGL - 1) * F, kL = -NGL * NGL;
    const sag = (aL) => { const q = 1 - (1 + kL) * aL * aL / (Rf * Rf); return (aL * aL / Rf) / (1 + Math.sqrt(Math.max(q, 1e-9))); };
    const aL = S(40), dy = S(-1.2);

    // ---- facet builders ----
    const D = Math.PI / 180;
    const bp = (V, H, w, phi, rr, di) => {
      const P = [S(14), S(rr) * Math.cos(phi * D), S(rr) * Math.sin(phi * D)];
      const ad = aim(V, H);
      const I = [P[0] + S(di) * ad[0], P[1] + S(di) * ad[1], P[2] + S(di) * ad[2]];
      return { V, H, w: S(w), P, I, dir: norm(P) };
    };
    const via = (w) => ({ I: [d2, dy + F * Math.tan(3 * D), F * Math.tan(1.4 * D)],
                          P: [S(20) * 0.505, S(20) * -0.61, S(20) * -0.61], w: S(w), dir: norm([0.62, -0.75, -0.75]) });

    // priority order: later entries are dropped first when the budget is tight
    const FC = [
      bp(-2,  12, 14, -122, 45, 600),   // 12R bench
      bp(-2, -12, 14,   35, 45, 600),   // 12L bench
      bp(-2,  15,  9,  -90, 46, 700),   // 15R
      bp(-3.5, -16, 12, 80, 46, 700),   // 4D 20L (15L covered by the core's left tail)
      bp(-2,  -9,  9,  -65, 46, 700),   // 9L row
      bp(0.7,  2, 11, -153, 47, 300),   // 0.5U 1R-3R
      bp( 2,  -6,  9,  108, 48, 155),   // 2U 4L
      bp( 4,   8,  5, -172, 48, 100),   // 4U 8R
    ];
    const maxF = (input.limits && input.limits.maxFacets) || 10;
    const nRing = Math.max(0, Math.min(FC.length, maxF - 1));
    if (nRing < FC.length) notes.push('facet budget ' + maxF + ': kept ' + nRing + ' of 9 design facets');

    const mkFacet = (f, id) => {
      const P = f.P, w = f.w, dir = f.dir;
      let u1 = Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
      const dp = u1[0] * dir[0] + u1[1] * dir[1] + u1[2] * dir[2];
      u1 = norm([u1[0] - dir[0] * dp, u1[1] - dir[1] * dp, u1[2] - dir[2] * dp]);
      const u2 = norm([dir[1] * u1[2] - dir[2] * u1[1], dir[2] * u1[0] - dir[0] * u1[2], dir[0] * u1[1] - dir[1] * u1[0]]);
      const pts = [];
      for (let j = 0; j < 8; j++) {
        const tt = 2 * Math.PI * j / 8, ca = Math.cos(tt), sa = Math.sin(tt);
        pts.push(toW([P[0] + w * (ca * u1[0] + sa * u2[0]), P[1] + w * (ca * u1[1] + sa * u2[1]), P[2] + w * (ca * u1[2] + sa * u2[2])]));
      }
      const di = Math.hypot(f.I[0] - P[0], f.I[1] - P[1], f.I[2] - P[2]);
      return { type: 'facet', id, P: toW(P), S0: toW([0, 0, 0]), Z: toW(f.I), di, clip: { kind: 'poly', pts3: pts }, front: 1,
               optics: { interaction: 'reflect', reflectivity: refl } };
    };

    const quad = (id, P, n, ref, pts) => ({ type: 'quad', id, P: toW(P), n: dirW(n), ref: dirW(ref),
                                            clip: { kind: 'poly', pts3: pts.map(toW) }, optics: { interaction: 'absorb' } });

    const out = [];
    // 1. bowl (the only always-present reflecting surface)
    out.push({ type: 'rev', id: 'bowl', O: toW([0, 0, 0]), W: ax,
               seg: { kind: 'conic', zv: S(zv), R: S(Rv), k: kc, r0: S(rho(th1) * Math.sin(th1)), r1: S(rho(th2) * Math.sin(th2)) },
               front: -1, optics: { interaction: 'reflect', reflectivity: refl } });
    // 2. below-image shield (cut-off)
    out.push(quad('shield', [d2, 0, 0], [1, 0, 0], [0, 1, 0],
                  [[d2, -S(34), -S(34)], [d2, S(34), -S(34)], [d2, S(34), S(0.31)], [d2, -S(34), S(0.31)]]));
    // 3. rear disc (unless the lamp provides its own group-M cap)
    const fixed = input.fixed || [];
    if (!fixed.length) out.push(quad('cap', [S(9.4), 0, 0], [-1, 0, 0], [0, 1, 0],
                  (function () { const p = [], r = S(4.25); for (let j = 0; j < 12; j++) { const tt = 2 * Math.PI * j / 12; p.push([S(9.4), r * Math.cos(tt), r * Math.sin(tt)]); } return p; })()));
    // 4. absorber tube
    out.push({ type: 'rev', id: 'tube', O: toW([0, 0, 0]), W: ax,
               seg: { kind: 'line', z0: S(26), r0: S(45), z1: S(115), r1: S(45) }, front: 1, optics: { interaction: 'absorb' } });
    // 5. condenser lens
    out.push({ type: 'lens', id: 'condenser', O: toW([d2 + F, dy, 0]), W: ax, r: aL,
               front: { z: 0, R: Rf, k: kL }, back: { z: sag(aL) + S(1.6) }, ior: NGL });
    // 6. thin post-lens blade (trims residual up-aberrated light) — only if it fits behind the lens
    const lensBack = d2 + F + sag(aL) + S(1.6);
    const bx0 = lensBack + 3, bx1 = Math.min(S(200), xMax - 2);
    if (bx1 > bx0 + 4) {
      const byw = Math.min(S(46), (isCyl ? radMax : 1e9) - 2);
      out.push(quad('blade', [(bx0 + bx1) / 2, 0, S(0.45)], [0, 0, 1], [1, 0, 0],
                    [[bx0, -byw, S(0.45)], [bx1, -byw, S(0.45)], [bx1, byw, S(0.45)], [bx0, byw, S(0.45)]]));
    }
    // 7. via-lens hotspot facet + ring facets
    if (nRing >= FC.length) out.push(mkFacet(via(5), 'fcA'));
    for (let i = 0; i < nRing; i++) out.push(mkFacet(FC[i], 'fc' + i));

    tools.progress(1);
    return { surfaces: out, notes };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
