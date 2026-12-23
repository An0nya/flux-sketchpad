/* Flux headlamp bench: qwen4-35b-proj-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4-35b-proj-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// US low-beam projector solver  (HB3-class source, compact cylindrical housing)
//
// Architecture
//   ellipsoid reflector bowl  ->  cut-off shield  ->  aspheric collimating lens
//   + reflecting "fan" facets (wide off-axis rows) + small facets (above-cut-off zones)
//
// The bowl images the source into a caustic focus at the shield plane (x = xF2).  The shield's
// window passes the upper part of that caustic; the aspheric lens (focal length f, vertex at
// xF2+f) collimates it, mapping a shield point (y,z) to an exit direction ~(-y/f, -z/f).  The
// window's bottom edge sets the cut-off.  Wide off-axis rows (2D 9/12/15, 4D 20) and the
// above-cut-off zone rows are fed by dedicated stigmatic facet tiles that image the source
// directly and bypass the shield+lens (their beams cross the shield plane outside its extent).
//
// Adaptivity: the bowl rim is derived from the envelope radius minus keep-out; the whole
// assembly shifts with the source position; shield/facet radii scale with the envelope radius.
// The optical core (xF2, a, f) is calibrated on scenes/hb3-proj.json.
//
// Reflecting-surface budget: bowl(1) + 7 facets = 8  <=  maxFacets (10).
'use strict';
const RF = globalThis.RF;

function solve(input, settings, tools) {
  const D2R = Math.PI / 180;
  const src = (input && input.source) || {};
  const env = (input && input.envelope) || {};
  const P0 = (src.pos && src.pos[0]) || 0;                 // source x (source axis assumed ~ +x)
  const half = (env.half && env.half.length === 3) ? env.half : [120, 60, 60];
  const Re = Math.min(half[1], half[2]);                   // envelope transverse radius
  const ko = (env.keepOut != null) ? env.keepOut : 5;

  // ---- calibrated optical core (hb3-proj) ----
  const f = 30, xF2 = 85, a = 70;
  const rRim = Math.max(20, Re - ko);                      // bowl rim radius
  const rs = Re / 60;                                      // radial scale for shield / facets

  // ---- bowl: ellipsoid, focus F1 at source, F2 at shield plane ----
  const c = xF2 / 2, b2 = a * a - c * c, R = b2 / a, k = -(c * c) / (a * a), zv = c - a;
  const bowl = { type: 'rev', id: 'refl', O: [P0, 0, 0], W: [1, 0, 0], ref: [0, 1, 0],
    seg: { kind: 'conic', zv, R, k, r0: 0, r1: rRim }, front: -1,
    optics: { interaction: 'reflect', reflectivity: 0.9 } };

  // ---- cut-off shield (window above the axis; bottom edge = cut-off) ----
  const wyDeg = 10, edgeDeg = 0.4;
  const xSh = P0 + xF2;
  const wy = f * Math.tan(wyDeg * D2R), zBot = f * Math.tan(edgeDeg * D2R), zTop = f * Math.tan(4.2 * D2R);
  const W = 42 * rs, ZB = 42 * rs, ZT = 42 * rs;
  const ABS = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
  const Pt = (x, y, z) => [x, y, z];
  const rect = (y0, y1, z0, z1) => ({ kind: 'poly', pts3: [Pt(xSh, y0, z0), Pt(xSh, y1, z0), Pt(xSh, y1, z1), Pt(xSh, y0, z1)] });
  const shield = [
    { type: 'plane', id: 'sh_t', P: Pt(xSh, 0, 0), n: [1, 0, 0], clip: rect(-W, W, zTop, ZT), optics: ABS },
    { type: 'plane', id: 'sh_b', P: Pt(xSh, 0, 0), n: [1, 0, 0], clip: rect(-W, W, -ZB, zBot), optics: ABS },
    { type: 'plane', id: 'sh_l', P: Pt(xSh, 0, 0), n: [1, 0, 0], clip: rect(-W, -wy, zBot, zTop), optics: ABS },
    { type: 'plane', id: 'sh_r', P: Pt(xSh, 0, 0), n: [1, 0, 0], clip: rect(wy, W, zBot, zTop), optics: ABS }];

  // ---- aspheric collimating lens (k = -n^2 corrects on-axis spherical; aperture 26) ----
  const xVert = P0 + xF2 + f, ior = 1.49, Rl = (ior - 1) * f, kl = -ior * ior, al = 26;
  const s = RF.Geo.conicSag(Rl, kl, al), t = s + 1.5;
  const glass = { interaction: 'refract', reflectivity: 0.9, ior, fresnelT: 0.96, twoSided: false };
  const lens = [
    { type: 'rev', id: 'l_f', O: [0, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], seg: { kind: 'conic', zv: xVert, R: Rl, k: kl, r0: 0, r1: al }, front: 1, optics: glass },
    { type: 'rev', id: 'l_e', O: [0, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], seg: { kind: 'line', z0: xVert + s, r0: al, z1: xVert + t, r1: al }, front: 1, optics: ABS },
    { type: 'rev', id: 'l_x', O: [0, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], seg: { kind: 'line', z0: xVert + t, r0: 0, z1: xVert + t, r1: al }, front: 1, optics: glass }];

  // ---- reflecting facets: stigmatic tiles imaging the source toward (h,v); beams bypass shield+lens ----
  function facet(id, x, y, h, v, clipR, vg, zz) {
    const Pf = [P0 + x, y * rs, zz || 0];
    const dir = RF.FarField.dirOf(h, v, 'A');
    const o = { type: 'facet', id, P: Pf, S0: [P0, 0, 0],
      Z: [Pf[0] + dir[0] * 1000, Pf[1] + dir[1] * 1000, Pf[2] + dir[2] * 1000], di: Infinity, flat: false,
      clip: { kind: 'disc', r: clipR }, optics: { interaction: 'reflect', reflectivity: 0.92 } };
    if (vg) { o.vg = vg; o.ax = [0, 0, 1]; }
    return o;
  }
  const facets = [
    facet('fan_r', 20, -46, 16, -2.8, 12, [0, -0.03]),   // wide fan, below cut-off (2D 15 / 4D 20)
    facet('fan_l', 20, 46, -16, -2.8, 12, [0, -0.03]),
    facet('f_05uR', 48, -48, 2, 0.5, 7),                 // 0.5U 1R-3R (min 500)
    facet('f_15uR', 64, -48, 2, 1.5, 7, null, 10),                 // 1.5U 1R-3R (min 200)
    facet('f_4uR', 76, -48, 8, 4, 7, null, -10),                    // 4U 8R (min 64)
    facet('f_2uL', 48, 48, -4, 2, 7),                    // 2U 4L (min 135)
    facet('f_4uL', 64, 48, -8, 4, 7)];                   // 4U 8L (min 64)

  return { surfaces: [bowl, ...shield, ...lens, ...facets] };
}

RF.Solvers.register({ id: 'proj-lb', name: 'Projector low beam', version: '0.1', modes: ['paint'], settings: [], solve });
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
