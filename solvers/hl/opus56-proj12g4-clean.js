/* Flux headlamp bench: opus56-proj12g4-clean's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus56-proj12g4-clean--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js: halogen projector low beam (FMVSS 108 LB2V) for Flux Spec mode.
 *
 * Layout: up to 8 bowl patches (each an ellipsoid-like facet with its own aim and its own horizontal / vertical image
 * distance) -> a cut-off shield, with up to 2 mirrored shelves that fold the light that would hit it back over its edge
 * -> one glass body with conic / toric faces that images the shield edge onto the horizon.  A small wedge lens in front
 * of the main lens lifts about 1 % of the light to the overhead-sign test points.  An absorbing tube closes the sides.
 *
 * Method: a compact quasi-Monte-Carlo tracer (same geometry code as the host: RF.Geo.compile) + a copy of the bench's
 * road, glare and regulation arithmetic with margins, driven by CMA-ES from a small table of start designs.
 * Self-contained; deterministic (fixed evaluation counts, no clock).
 */
(function (root) {
  'use strict';
  const RF = root.RF, D2R = Math.PI / 180, R2D = 180 / Math.PI;

  // ================================================================== parameters
  // [name, default, lo, hi, step].  Lengths: 'R' = envelope radius, 'L' = room in front of the filament, 'B' = room behind.
  const DEFS = [
    ['p', 0.9, 0.2, 0.99, 0.08],          // bowl vertex distance behind the filament, x B
    ['xs', 0.52, 0.2, 0.8, 0.03],         // shield plane, x L
    ['f2', 1.0, 0.7, 1.6, 0.05],          // second focus of the base bowl, x xs
    ['rim', 0.5, 0.15, 0.95, 0.05],       // bowl rim plane, x xs
    ['mid', 0.72, 0.4, 0.95, 0.05],       // where each patch is anchored (share of the rim radius)
    ['g', 1.25, 0.4, 3.0, 0.06],          // shield to lens distance, x R
    ['rl', 0.985, 0.4, 0.985, 0.03],      // lens radius, x R
    ['c1', 0.15, -0.8, 1.2, 0.08],        // front face vertical curvature, x 1/R
    ['k1', 0, -6, 3, 0.4],                // front face conic
    ['k2', -1.2, -6, 0.6, 0.2],           // back face conic
    ['h1', 0.1, -1.2, 1.4, 0.08],         // front face horizontal curvature, x 1/R
    ['h2', 0.95, -0.2, 1.8, 0.05],        // back face horizontal / vertical curvature
    ['df', 0, -6, 6, 0.4],                // lens focus relative to the shield edge, mm
    ['VL', -0.35, -1.0, 0.1, 0.06],       // cut-off, left (deg)
    ['VR', 0.0, -0.7, 0.5, 0.06],         // cut-off, right (deg)
    ['ya', -0.3, -2.0, 1.0, 0.2],         // step position: right end of the left part (deg)
    ['yw', 1.2, 0.1, 6, 0.3],             // step width (deg)
    ['cs', 0.1, -0.6, 1.2, 0.08],         // shield curvature, x 1/R
    ['wg', 0, -1.5, 1.5, 0.12],           // shield edge bow (height), x 1/(20 R)
    ['Ls', 0.12, 0.0, 0.9, 0.04],         // mirrored shelf length, x R
    ['ts', 0, -0.25, 0.25, 0.02],         // shelf slope
    ['dz', 0.0, -0.4, 0.4, 0.05],         // sign prism: height on the lens, x R
    ['dr', 0.09, 0.03, 0.25, 0.012],      // sign prism: radius, x R
    ['da', 3.4, 0.5, 8, 0.35],            // sign prism: lift (deg)
    ['ds', 2.6, 0.2, 7, 0.35],            // sign prism: vertical spread (+- deg)
    ['dh', 1.0, -8, 10, 0.8],             // sign prism: horizontal spread (+- deg)
    ['fc', 4.25, 0, 14, 0.5],             // own bulb shade radius, mm (0..3 = none)
    ['sl', 0.72, 0.03, 0.9, 0.05],        // shelf half width, left part, x R
    ['sr', 0.72, 0.03, 0.9, 0.05],        // shelf half width, right part, x R
    ['rr', 0.6, 0.3, 0.97, 0.05],         // return mirror radius, x min(B, R) (layout B)
    ['ro', 1.2, -4, 4, 0.2],              // return mirror centre: offset across the filament, mm
    ['rx', 0, -4, 4, 0.3],                // return mirror centre: offset along x, mm
    ['gr', 0.9, 0.5, 0.97, 0.03],         // return ring radius, x R (layout R)
    ['gf', 38, 24, 60, 2],                // return ring: front edge, deg from the axis
    ['zc', 0.35, 0.1, 0.8, 0.04],         // return cap: lower edge, x its radius (layout U)
    ['xt', 0, 0, 1, 0.08],                // start of the closing tube: 0 = shield plane, 1 = lens rim
    ['fr', 0.3, 0.0, 0.8, 0.05],          // side patches: rim plane, x xs
    ['fm', 0.72, 0.35, 0.95, 0.05],       // side patches: anchor
    ['rt', 1, 0.3, 1.6, 0.06],            // rim plane of the patches above the bulb, x rim
    ['D5', 1, 0.5, 1.3, 0.05], ['D6', 1, 0.5, 1.3, 0.05], ['D7', 1, 0.5, 1.3, 0.05],   // side patches: distance scale
    ['hd', -8, -45, 20, 4],                                // lower edge of the hood over the open part, degrees round the axis from the horizontal
    ['uR', 1, 0.4, 1, 0.02], ['uB', 1, 0.3, 1, 0.02], ['uL', 1, 0.4, 1, 0.02],   // how much of the housing the lamp uses: radius, behind the bulb, in front of it
  ];
  const NP = 9;                            // patches, centred on azimuth i x 45 deg (0 = left side +y, 2 = top)
  for (let i = 0; i < NP; i++) {
    const up = i === 8 ? 1 : Math.sin(i * Math.PI / 4);
    DEFS.push(['Y' + i, 0, -0.9, 0.9, 0.05], ['Z' + i, 0.03 - 0.01 * up, -0.2, 0.4, 0.02], ['A' + i, 0.2, -1.6, 1.6, 0.12], ['B' + i, 0, -0.8, 0.8, 0.06]);
  }
  // the parameters a layout really uses (the search leaves the others alone)
  const active = (lay) => DEFS.map((d, i) => i).filter((i) => { const n = DEFS[i][0]; if (n === 'rr') return lay === 'B'; if (n === 'ro' || n === 'rx') return 'BRUW'.includes(lay); if (n === 'gr') return 'RUW'.includes(lay); if (n === 'gf') return lay === 'R'; if (n === 'zc') return 'UW'.includes(lay); if (['fr', 'fm', 'D5', 'D6', 'D7'].includes(n)) return 'CUWXS'.includes(lay); if (/^[YZAB]7$/.test(n)) return !'BWX'.includes(lay); if (/^[YZAB]8$/.test(n)) return lay === 'S'; return true; });
  const NAMES = DEFS.map((d) => d[0]), IDX = Object.fromEntries(NAMES.map((n, i) => [n, i]));
  const defaults = () => DEFS.map((d) => d[1]);
  const clampV = (v) => v.map((x, i) => Math.max(DEFS[i][2], Math.min(DEFS[i][3], x)));

  // ================================================================== geometry
  const IOR = 1.586;                       // polycarbonate
  function boxOf(input) {
    const e = input.envelope, s = input.source.pos, c = e.center, h = e.half;
    const cy = c[1], cz = c[2];
    return { R: Math.min(h[1], h[2]), B: s[0] - (c[0] - h[0]), L: c[0] + h[0] - s[0], O: [s[0], cy, cz], keep: e.keepOut || 0, refl: input.limits.reflectivity, max: input.limits.maxFacets, ax: input.source.axis, rf: input.source.radius || 0.7 };
  }
  const hull = (pts) => {                  // convex hull of [x, y, tag]
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (q) => { const o = []; for (const x of q) { while (o.length > 1 && cr(o[o.length - 2], o[o.length - 1], x) <= 1e-9) o.pop(); o.push(x); } o.pop(); return o; };
    return half(p).concat(half(p.reverse()));
  };
  const sagQ = (cy, cz, kk, y, z) => { const s = cy * y * y + cz * z * z, q = 1 - kk * s; return q <= 0.02 ? NaN : s / (1 + Math.sqrt(q)); };

  // the main lens: thinnest body with the asked faces whose vertical focus sits on the shield edge.
  function lensOf(P, E) {
    const n = IOR, R = E.R, r = P.rl * R; let c1 = P.c1 / R, xs = P.xs * E.L, g = P.g * R, T = 5, c2 = -0.01, ok = false, cy1 = P.h1 / R, cy2 = 0;
    const rim = []; for (let j = 0; j < 24; j++) for (const q of [0.5, 0.8, 1]) rim.push([q * r * Math.cos(j * Math.PI / 12), q * r * Math.sin(j * Math.PI / 12)]);
    for (let it = 0; it < 14; it++) {
      const u = g + P.df; if (!(u > 2)) return null;
      // paraxial: object at distance u, front face, thickness T, back face collimates
      let V1 = -1 / u + (n - 1) * c1;                                  // n x vergence after the front face
      const vb = V1 / (1 - T * V1 / n);                                // at the back face
      c2 = vb / (n - 1);                                               // (1 - n) c2 = -vb
      cy2 = c2 * P.h2;
      const k1 = (1 + P.k1) * c1, k2 = (1 + P.k2) * c2; let need = -Infinity, bad = false, fr = Infinity;
      for (const [y, z] of rim) { const a = sagQ(cy1, c1, k1, y, z), b = sagQ(cy2, c2, k2, y, z); if (!(a === a && b === b)) { bad = true; break; } need = Math.max(need, a - b); fr = Math.min(fr, b); }
      if (bad) return null;
      const T1 = Math.max(3, need + 0.8), x1 = xs + g + T1;
      const over = x1 + Math.max(0, 0) - (E.L - 0.15);
      ok = Math.abs(T1 - T) < 1e-7 && over <= 1e-7;
      if (over > 0) g -= over;
      T = T1; if (ok) break;
    }
    if (!ok || g < 0.25 * R) return null;
    const f = 1 / Math.abs(1 / (g + P.df)) , V1 = -1 / f + (n - 1) * c1, m = 1 - T * V1 / n;  // ray at height h from the focus: exit height h m -> efl = f / m^-1
    return { xF: xs + g, xB: xs + g + T, r, c1, c2, cy1, cy2, k1: (1 + P.k1) * c1, k2: (1 + P.k2) * c2, T, xs, efl: f * m, g };
  }

  const absorb = () => ({ interaction: 'absorb' });
  /* v (parameter vector) -> { surfaces, ... } in world coordinates, or null when the design is not buildable */
  function build(v, E0) {
    const P = {}; for (let i = 0; i < NAMES.length; i++) P[NAMES[i]] = v[i];
    const E = Object.assign({}, E0, { R: E0.R * P.uR, B: E0.B * P.uB, L: E0.L * P.uL });
    const V = RF.V, R = E.R, O = E.O, w = (x, y, z) => [O[0] + x, O[1] + y, O[2] + z], S = [];
    const Lz = lensOf(P, E); if (!Lz) return null;
    const xs = Lz.xs, p = Math.max(E.keep + 1.2, P.p * E.B - 0.3); if (p > E.B - 0.2) return null;
    // ---- base bowl: ellipse with foci 0 and F2
    const F2 = Math.max(P.f2 * xs, 30), a = (p + F2) / 2, b2 = p * F2, cx = a - p, rMax = R - 0.35;
    const rOf = (x) => Math.sqrt(Math.max(0, b2 * (1 - (x - cx) ** 2 / (a * a))));
    let xr = P.rim * xs; if (xr <= cx) { if (rOf(xr) > rMax) xr = cx - a * Math.sqrt(1 - rMax * rMax / b2); }
    else if (b2 > rMax * rMax) xr = cx - a * Math.sqrt(1 - rMax * rMax / b2);
    xr = Math.min(xr, xs - P.Ls * R - 2); if (!(xr > 3)) return null;
    const rr = rOf(xr), rm = P.mid * Math.min(rr, rOf(Math.min(cx, xr))), xm = cx - a * Math.sqrt(1 - rm * rm / b2);
    // layout A: 8 patches all round.  Layout B: 7 patches over the upper 231 deg and one spherical return mirror under the
    // bulb, centred off the coil so that the image it makes lies beside the filament, not on it (a real coil is opaque).
    const B = E.layout === 'B', RG = E.layout === 'R', W7 = E.layout === 'W' || E.layout === 'X', U = E.layout === 'U' || E.layout === 'W', S6 = E.layout === 'S', FLD = U || W7 || S6 || E.layout === 'C', nr = E.max - (P.Ls * R > 0.4 ? (RG || S6 || (U && !W7) ? 1 : 2) : 0) - (B || RG || U ? 1 : 0), n = Math.min(B || W7 ? 7 : S6 ? 9 : 8, nr), H0 = B ? 16.5 * D2R : Math.PI / 8, azs = [];
    const plan = [], F0 = FLD ? (S6 ? 6 : 5) : 99; for (let i = 0; i < n; i++) plan.push(!S6 ? { j: i, H: W7 && i >= 5 ? 33.75 * D2R : H0 } : i < 6 ? { j: [0, 1, 2, 8, 3, 4][i], H: 18.75 * D2R } : { j: i - 1, H: H0 });
    for (let i = 0; i < n; i++) azs.push(S6 ? (i < 6 ? 37.5 * i - 3.75 : 225 + 45 * (i - 6)) * D2R : B ? (90 + 33 * (i - 3)) * D2R : W7 && i >= 5 ? (i === 5 ? 236.25 : 303.75) * D2R : i * Math.PI / 4);
    if (B) {
      const rs = P.rr * Math.min(E.B, R), dmin = 1.15 * E.rf + 0.05, along = Math.abs(E.ax[2]) > 0.7; let oz = along ? 0 : P.ro, ox = along ? P.ro : P.rx; if (along) { if (Math.abs(ox) < dmin) ox = ox < 0 ? -dmin : dmin; } else if (Math.abs(oz) < dmin) oz = oz < 0 ? -dmin : dmin;
      if (rs - Math.hypot(ox, oz) < E.keep + 1 || rs * 0.9 - ox > E.B - 0.2) return null;
      S.push({ type: 'quad', id: 'return', P: w(ox, 0, oz - rs), n: [0, 0, 1], ref: [1, 0, 0], clip: { kind: 'disc', r: 0.9 * rs }, front: 1, curv: [1 / rs, 1 / rs, 0, 1 / rs], optics: { interaction: 'reflect', reflectivity: E.refl } });
    }
    // layout R: a full spherical ring ahead of the bowl returns the light that leaves the bulb forwards, past the coil, to the
    // bowl behind it.  Its centre sits off the coil (sideways for an axial filament), so the image lies beside the wire.
    if (RG) {
      const rs = P.gr * R, dmin = 1.15 * E.rf + 0.05, side = Math.abs(E.ax[1]) > 0.7; let oo = P.ro; if (Math.abs(oo) < dmin) oo = oo < 0 ? -dmin : dmin;
      const z0 = xr + 0.4 - P.rx, z1 = rs * Math.cos(P.gf * D2R); if (z1 < z0 + 1 || rs + Math.abs(oo) > R - 0.15 || Math.sqrt(rs * rs - z0 * z0) - Math.abs(oo) < rr - 1.5 || z1 + P.rx > xs - 2) return null;
      S.push({ type: 'rev', id: 'return', O: w(P.rx, side ? 0 : oo, side ? oo : 0), W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'arc', zc: 0, R: rs, z0, z1 }, front: -1, optics: { interaction: 'reflect', reflectivity: E.refl } });
    }
    // layout U: the ring's upper part only, ending above the beam; it feeds the side patches below
    if (U) {
      const rs = P.gr * R, dmin = 1.15 * E.rf + 0.05, side = Math.abs(E.ax[1]) > 0.7; let oo = P.ro; if (Math.abs(oo) < dmin) oo = oo < 0 ? -dmin : dmin;
      const c = w(P.rx, side ? 0 : oo, side ? oo : 0), z0 = xr + 0.4 - P.rx, zc = P.zc * rs; if (rs + Math.abs(oo) > R - 0.15 || Math.sqrt(rs * rs - z0 * z0) - Math.abs(oo) < rr - 1.5 || z0 > 0.7 * rs) return null;
      const d0 = V.norm([0.55, 0, 0.835]), Pc = V.add(c, V.mul(d0, rs)), nn = V.neg(d0), ex = V.inPlane(nn, [0, 1, 0]), ey = V.cross(nn, ex), q = [], rx = Math.sqrt(rs * rs - z0 * z0), rz = Math.sqrt(rs * rs - zc * zc);
      const push = (x, y, z) => { if (z < zc - 1e-9 || x < z0 - 1e-9) return; const d = V.sub([c[0] + x, c[1] + y, c[2] + z], Pc); if ((x * d0[0] + z * d0[2]) / rs > 0.12) q.push([V.dot(d, ex), V.dot(d, ey)]); };
      for (let j = 0; j <= 14; j++) { const t = j * Math.PI / 14; push(z0, rx * Math.cos(t), rx * Math.sin(t)); push(rz * Math.sin(t), rz * Math.cos(t), zc); }
      if (rx > zc) for (const sg of [-1, 1]) push(z0, sg * Math.sqrt(rx * rx - zc * zc), zc);
      if (q.length < 5) return null;
      S.push({ type: 'quad', id: 'return', P: Pc, n: nn, ref: [0, 1, 0], clip: { kind: 'poly', pts3: hull(q).map((t) => V.add(Pc, V.add(V.mul(ex, t[0]), V.mul(ey, t[1])))) }, front: 1, curv: [1 / rs, 1 / rs, 0, 1 / rs], optics: { interaction: 'reflect', reflectivity: E.refl } });
    }
    const xr0 = xr, xm0 = xm, xrF = Math.max(3, Math.min(cx, P.fr * xs, rOf(cx) > rMax ? cx - a * Math.sqrt(1 - rMax * rMax / b2) : 1e9)), rmF = P.fm * rOf(xrF), xmF = cx - a * Math.sqrt(1 - rmF * rmF / b2);
    for (let i = 0; i < n; i++) {
      const isF = i >= F0, { j: pi, H } = plan[i], sc = isF ? P['D' + pi] : 1, xr = isF ? xrF : Math.sin(azs[i]) > 0.5 ? Math.max(3, Math.min(xr0 * P.rt, cx, xs - P.Ls * R - 2, rOf(cx) > rMax ? cx - a * Math.sqrt(1 - rMax * rMax / b2) : 1e9)) : xr0, xm = isF ? xmF : xm0;
      const az = azs[i], pt = (x, t) => { const r = rOf(x) * sc; return w(x * sc, r * Math.cos(t), r * Math.sin(t)); };
      // side patches (layout C): no lens, no shield; they throw their light out of the open side of the housing, low and wide
      const flood = isF, Pc = pt(xm, az), Hf = -P['Y' + pi] * 60 * D2R, Vf = P['Z' + pi] * 20 * D2R, Z = flood ? V.add(Pc, [1e5 * Math.cos(Vf) * Math.cos(Hf), 1e5 * Math.cos(Vf) * Math.sin(Hf), 1e5 * Math.sin(Vf)]) : w(xs, P['Y' + pi] * R, P['Z' + pi] * R), D = flood ? R : V.dist(Pc, Z);
      const q0 = flood ? 0 : 1, vg = [(q0 + P['A' + pi]) / D, (q0 + P['B' + pi]) / D], s = { type: 'facet', id: 'bowl' + i, P: Pc, S0: w(0, 0, 0), Z, vg, ax: [0, 1, 0], di: D, flat: false, optics: { interaction: 'reflect', reflectivity: E.refl } };
      const sh = V.norm(V.sub(s.S0, Pc)), nn = V.norm(V.add(sh, V.norm(V.sub(Z, Pc)))), ex = V.inPlane(nn), ey = V.cross(nn, ex), pts = [];
      const add = (q) => { const d = V.sub(q, Pc); pts.push([V.dot(d, ex), V.dot(d, ey)]); };
      const xv = -p; add(w(xv, 0, 0));
      for (let j = 1; j <= 8; j++) { const x = xv + (xr - xv) * (j / 8) ** 2; add(pt(x, az - H)); add(pt(x, az + H)); }
      for (let j = 1; j < 6; j++) add(pt(xr, az - H + 2 * H * j / 6));
      let poly = hull(pts);
      // keep the real (lifted) surface inside the housing: pull corners in where it pokes out
      s.clip = { kind: 'poly', pts3: [] };
      const lift = (q) => { const G = compiled(s, poly, Pc, ex, ey); return G; };
      for (let it = 0; it < 12; it++) {
        s.clip.pts3 = poly.map((q) => V.add(Pc, V.add(V.mul(ex, q[0]), V.mul(ey, q[1]))));
        const G = lift(); let bad = false;
        const np = poly.map((q, j) => {
          let ok = true; const nx = poly[(j + 1) % poly.length];
          for (const t of [0, 0.25, 0.5, 0.75]) { const X = q[0] + (nx[0] - q[0]) * t, Y = q[1] + (nx[1] - q[1]) * t, z = RF.Geo.localSag(G.D, 0, X, Y); if (!(z === z)) { ok = false; break; } const m = G.at(X, Y, z); if (Math.hypot(m[1] - O[1], m[2] - O[2]) > R - 0.12 || m[0] - O[0] < -E.B + 0.05) ok = false; }
          if (ok) return q; bad = true; return null;
        });
        if (!bad) break; if (it === 11) return null;
        const k = 0.965; poly = poly.map((q, j) => (np[j] && np[(j + poly.length - 1) % poly.length] ? q : [q[0] * k, q[1] * k])); poly = hull(poly);
      }
      S.push(s);
    }
    // ---- shield: vertical strips under the edge line, following the lens's curved focus
    const fv = Lz.efl, yOf = (h) => fv * Math.tan(h * D2R), zE = (V0) => -fv * Math.tan(V0 * D2R), ya = yOf(P.ya), yb = ya + yOf(P.yw), zL = zE(P.VL), zR = zE(P.VR);
    const Rs = R - 0.2, xAt = (y) => xs + P.cs / R * Math.min(y * y, 0.36 * R * R), zAt = (y) => (y <= ya ? zL : y >= yb ? zR : zL + (zR - zL) * (y - ya) / (yb - ya)) + P.wg * y * y / (20 * R);
    const ys = [-1, -0.75, -0.55, -0.4, -0.27, -0.15, ya / Rs, yb / Rs, 0.15, 0.27, 0.4, 0.55, 0.75, 1].sort((q, t) => q - t).filter((q, i, A) => q >= -1 && q <= 1 && (i === 0 || q - A[i - 1] > 0.012)).map((q) => q * Rs * 0.9995);
    for (let i = 0; i + 1 < ys.length; i++) {
      const y0 = ys[i], y1 = ys[i + 1], x0 = xAt(y0), x1 = xAt(y1), at = (t, z) => w(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z), pts3 = [];
      const zc = (y) => Math.sqrt(Math.max(0, Rs * Rs - y * y)); if (zAt(y0) < -zc(y0) + 0.05 && zAt(y1) < -zc(y1) + 0.05) continue;
      pts3.push(at(0, Math.min(zc(y0), Math.max(-zc(y0) + 0.01, zAt(y0)))), at(1, Math.min(zc(y1), Math.max(-zc(y1) + 0.01, zAt(y1)))));
      for (let j = 0; j <= 4; j++) { const t = 1 - j / 4, y = y0 + (y1 - y0) * t; pts3.push(at(t, -zc(y))); }
      const nn = V.norm([-(y1 - y0), x1 - x0, 0]);
      S.push({ type: 'plane', id: 'shield' + i, P: at(0.5, -0.5 * zc((y0 + y1) / 2)), n: nn, clip: { kind: 'poly', pts3 }, optics: absorb() });
    }
    // ---- mirrored shelves
    const Lsh = P.Ls * R;
    if (Lsh > 0.4) {
      const xe = xs - 0.05 + Math.min(0, P.cs * R * 0.1), nz = V.norm([-P.ts, 0, 1]);
      for (const [id, y0, y1, z0] of RG || S6 || (U && !W7) ? [['shelf', -P.sl * R, P.sr * R, Math.min(zL, zR)]] : [['shelfL', -P.sl * R, ya, zL], ['shelfR', yb, P.sr * R, zR]]) {
        if (y1 - y0 < 1) continue; const z = z0 - 0.02, q = (x, y) => w(x, y, z + P.ts * (x - xe));
        S.push({ type: 'plane', id, P: q(xe - Lsh / 2, (y0 + y1) / 2), n: nz, clip: { kind: 'poly', pts3: [q(xe - Lsh, y0), q(xe, y0), q(xe, y1), q(xe - Lsh, y1)] }, optics: { interaction: 'reflect', reflectivity: E.refl } });
      }
    }
    // ---- main lens
    const X = [1, 0, 0], ref = [0, 0, 1], glass = () => ({ interaction: 'refract', reflectivity: 0, ior: IOR, iorFront: 1, fresnelT: 0.96, twoSided: false });
    const face = (id, x, cy, cz, k, front) => ({ type: 'quad', id, P: w(x, 0, 0), n: X, ref, clip: { kind: 'disc', r: Lz.r }, front, quadric: { A: [cz, cy, k, 0, 0, 0], b: [0, 0, -2] }, optics: glass() });
    S.push(face('lens/front', Lz.xF, Lz.cy1, Lz.c1, Lz.k1, -1), face('lens/back', Lz.xB, Lz.cy2, Lz.c2, Lz.k2, 1));
    let e0 = Infinity, e1 = -Infinity; for (let j = 0; j < 48; j++) { const t = j * Math.PI / 24, y = Lz.r * Math.cos(t), z = Lz.r * Math.sin(t), q0 = Lz.xF + sagQ(Lz.cy1, Lz.c1, Lz.k1, y, z), q1 = Lz.xB + sagQ(Lz.cy2, Lz.c2, Lz.k2, y, z); e0 = Math.min(e0, q0); e1 = Math.max(e1, q1); }
    const cyl = (id, x0, x1, r0, r1) => ({ type: 'rev', id, O: w(0, 0, 0), W: X, ref, seg: { kind: 'line', z0: x0, r0, z1: x1, r1 }, front: 1, optics: Object.assign(absorb(), { twoSided: true }) });
    S.push(cyl('lens/edge', e0, e1, Lz.r, Lz.r));
    if (e1 > E.L - 0.05 || e0 < xs + 1) return null;
    // ---- sign prism: a small wedge with a weak cylinder, just before the lens
    const rd = P.dr * R, zd = P.dz * R, na = IOR - 1, sl = P.da * D2R / na, cv = P.ds * D2R / na / rd, ch = P.dh * D2R / na / rd;
    let lo = Infinity; for (let j = 0; j < 16; j++) { const t = j * Math.PI / 8; for (const q of [0, 0.5, 1.05]) lo = Math.min(lo, sagQ(Lz.cy1, Lz.c1, Lz.k1, q * rd * Math.cos(t), zd + q * rd * Math.sin(t))); }
    let s0 = 0, s1 = 0; for (let j = 0; j < 32; j++) { const t = j * Math.PI / 16, a1 = rd * Math.sin(t), b1 = rd * Math.cos(t), q = sl * a1 + 0.5 * cv * a1 * a1 + 0.5 * ch * b1 * b1; s0 = Math.min(s0, q); s1 = Math.max(s1, q); }
    if (cv > 0) { const q = -sl / cv; if (Math.abs(q) < rd) s0 = Math.min(s0, sl * q / 2); }
    const xb = Lz.xF + lo - 0.4 - s1, xa = xb + s0 - 0.4;
    if (xa < Math.max(...ys.map(xAt)) + 1.5 || Math.abs(zd) + rd > 0.9 * Lz.r) return null;
    S.push({ type: 'quad', id: 'sign/front', P: w(xa, 0, zd), n: X, ref, clip: { kind: 'disc', r: rd }, front: -1, curv: [0, 0, 0, 0], optics: glass() },
      { type: 'quad', id: 'sign/back', P: w(xb, 0, zd), n: X, ref, clip: { kind: 'disc', r: rd }, front: 1, quadric: { A: [cv / 2, ch / 2, 0, 0, 0, 0], b: [sl, 0, -1] }, optics: glass() });
    S.push(Object.assign(cyl('sign/edge', xa, xb + s1, rd, rd), { O: w(0, 0, zd) }));
    // ---- own bulb shade
    if (P.fc > 3) S.push({ type: 'plane', id: 'shade', P: w(Math.max(E.keep + 0.3, 10.2), 0, 0), n: [-1, 0, 0], clip: { kind: 'disc', r: P.fc }, optics: absorb() });
    // ---- closing tube, from the shield forward (the housing is open beside the bulb)
    const xT = Math.min(...ys.map(xAt)) - 0.5 + P.xt * Math.max(0, e0 - Math.min(...ys.map(xAt)) - 1);
    S.push(cyl('tube', xT, e0, R - 0.05, R - 0.05), cyl('ring', e0, e0, Lz.r, R - 0.05));
    // ---- hood: absorbing plates on the upper part of the wall between the bowl and the tube, so nothing leaves upward (10U-90U) beside the lens
    const hx = -3, h0 = P.hd * D2R, nh = Math.ceil((Math.PI - 2 * h0) / 0.17), rh = R - 0.05;
    if (xT > hx + 1) for (let i = 0; i < nh; i++) {
      const a0 = h0 + (Math.PI - 2 * h0) * i / nh, a1 = h0 + (Math.PI - 2 * h0) * (i + 1) / nh, c = (x, a) => w(x, rh * Math.cos(a), rh * Math.sin(a)), am = (a0 + a1) / 2, q = rh * Math.cos((a1 - a0) / 2);
      S.push({ type: 'plane', id: 'hood' + i, P: w((hx + xT) / 2, q * Math.cos(am), q * Math.sin(am)), n: [0, -Math.cos(am), -Math.sin(am)], clip: { kind: 'poly', pts3: [c(hx, a0), c(xT, a0), c(xT, a1), c(hx, a1)] }, optics: absorb() });
    }
    return { surfaces: S, hx: O[0] + hx, hs: Math.sin(h0), lens: Lz, P, azs, flood: FLD ? F0 : 0, refl: E.refl, xT: O[0] + xT, rT: R - 0.05, cy: O[1], cz: O[2], nRefl: S.filter((s) => s.optics.interaction === 'reflect').length };
  }
  function compiled(s, poly, P, ex, ey) {
    const V = RF.V, t = Object.assign({}, s, { clip: { kind: 'poly', pts3: poly.map((q) => V.add(P, V.add(V.mul(ex, q[0]), V.mul(ey, q[1])))) } });
    const G = RF.Geo.compile([t]), D = G.D, F = [0, 1, 2].map((i) => [D[3 + 3 * i], D[4 + 3 * i], D[5 + 3 * i]]);
    return { D, at: (x, y, z) => [0, 1, 2].map((i) => P[i] + F[0][i] * x + F[1][i] * y + F[2][i] * z) };
  }

  // ================================================================== rays (rank-1 additive recurrence, scrambled start)
  // a legal bulb other than the nominal one (UN R37 tolerances; the bench's own recipe), drawn from a seeded generator
  function otherBulb(src, seed) {
    if (!(src.axis[0] > 0.999) || src.shape !== 'cylinder') return src;
    const r = new RF.rng.Rng(seed), u = (a) => (2 * r.next() - 1) * a, b = [u(0.17), u(0.17)], t = [u(0.17), u(0.17)], k = 1 - 0.07 * r.next(), f = RF.U.deepCopy(src);
    f.length *= k; f.radius *= k; f.power *= 1 + 1.2 * (1 - k); const a = [f.length, t[0] - b[0], t[1] - b[1]], L = Math.hypot(...a); f.pos = [f.pos[0] + u(0.2), f.pos[1] + (b[0] + t[0]) / 2, f.pos[2] + (b[1] + t[1]) / 2]; f.axis = a.map((x) => x / L); return f;
  }
  function makeRays(source, N, shift) {
    const S = RF.Source.makeSampler(source), g = 1.1347241384015194, a = [1, 2, 3, 4, 5].map((k) => Math.pow(1 / g, k) % 1), x = [1, 2, 3, 4, 5].map((k) => (0.5 + (shift || 0) * 0.137 * k * k) % 1), o = [0, 0, 0], d = [0, 0, 0], A = new Float64Array(6 * N);
    for (let i = 0; i < N; i++) { for (let k = 0; k < 5; k++) { x[k] += a[k]; if (x[k] >= 1) x[k] -= 1; } RF.Source.sampleRay(S, x[0], x[1], x[2], x[3], x[4], o, d); A.set(o, 6 * i); A.set(d, 6 * i + 3); }
    return { A, N, e: source.power / N };
  }

  // ================================================================== compact tracer
  const BS = 48, MAXE = 40;
  function pack(surfaces) {
    const G = RF.Geo.compile(surfaces), n = G.n, D = G.D, W = new Float64Array(n * BS), PE = new Float64Array(n * MAXE * 4), ids = surfaces.map((s) => s.id);
    for (let k = 0; k < n; k++) {
      const o = k * 40, b = k * BS, E = [[D[o + 3], D[o + 4], D[o + 5]], [D[o + 6], D[o + 7], D[o + 8]], [D[o + 9], D[o + 10], D[o + 11]]];
      const Q = [[D[o + 12], D[o + 15], D[o + 16]], [D[o + 15], D[o + 13], D[o + 17]], [D[o + 16], D[o + 17], D[o + 14]]], L = [D[o + 18], D[o + 19], D[o + 20]];
      const Aij = (i, j) => { let s = 0; for (let u = 0; u < 3; u++) for (let v = 0; v < 3; v++) s += Q[u][v] * E[u][i] * E[v][j]; return s; };
      W[b] = D[o]; W[b + 1] = D[o + 1]; W[b + 2] = D[o + 2];
      W[b + 3] = Aij(0, 0); W[b + 4] = Aij(1, 1); W[b + 5] = Aij(2, 2); W[b + 6] = Aij(0, 1); W[b + 7] = Aij(0, 2); W[b + 8] = Aij(1, 2);
      for (let i = 0; i < 3; i++) W[b + 9 + i] = L[0] * E[0][i] + L[1] * E[1][i] + L[2] * E[2][i];
      W[b + 12] = D[o + 21]; W[b + 13] = D[o + 34]; W[b + 14] = D[o + 33]; W[b + 15] = D[o + 22];
      for (let i = 0; i < 9; i++) W[b + 16 + i] = D[o + 3 + i];
      W[b + 25] = D[o + 23]; W[b + 26] = D[o + 24]; W[b + 27] = D[o + 27]; W[b + 28] = D[o + 14]; W[b + 29] = D[o + 16]; W[b + 30] = D[o + 17]; W[b + 31] = D[o + 20]; W[b + 32] = D[o + 28]; W[b + 33] = D[o + 25]; W[b + 34] = D[o + 26];
      if (D[o + 22] === 2) { const off = D[o + 23], c = D[o + 24]; if (c > MAXE) throw new Error('polygon too long'); for (let i = 0; i < c; i++) { const j = (i + 1) % c, q = 4 * (k * MAXE + i); PE[q] = G.poly[2 * (off + i)]; PE[q + 1] = G.poly[2 * (off + i) + 1]; PE[q + 2] = G.poly[2 * (off + j)] - PE[q]; PE[q + 3] = G.poly[2 * (off + j) + 1] - PE[q + 1]; }
        let mx = 0, my = 0; for (let i = 0; i < c; i++) { mx += PE[4 * (k * MAXE + i)] / c; my += PE[4 * (k * MAXE + i) + 1] / c; } let ri = Infinity, ro = 0;
        for (let i = 0; i < c; i++) { const q = 4 * (k * MAXE + i), l = Math.hypot(PE[q + 2], PE[q + 3]); if (l > 0) ri = Math.min(ri, (PE[q + 2] * (my - PE[q + 1]) - PE[q + 3] * (mx - PE[q])) / l); ro = Math.max(ro, Math.hypot(PE[q] - mx, PE[q + 1] - my)); }
        W[b + 35] = mx; W[b + 36] = my; W[b + 37] = Math.max(0, ri) ** 2; W[b + 38] = ro * ro * 1.000001; }
    }
    return { W, PE, ids, n };
  }
  let HX = 0, HY = 0, HZ = 0;              // hit point relative to P
  function hit(W, PE, k, ox, oy, oz, dx, dy, dz, tmin, tmax) {
    const b = k * BS, rx = ox - W[b], ry = oy - W[b + 1], rz = oz - W[b + 2], lx = W[b + 9], ly = W[b + 10], lz = W[b + 11]; let t0, t1 = -1;
    if (W[b + 13] === 1) { const den = lx * dx + ly * dy + lz * dz; if (den === 0) return -1; t0 = -(lx * rx + ly * ry + lz * rz + W[b + 12]) / den; }
    else {
      const xx = W[b + 3], yy = W[b + 4], zz = W[b + 5], xy = W[b + 6], xz = W[b + 7], yz = W[b + 8];
      const ax = xx * dx + xy * dy + xz * dz, ay = xy * dx + yy * dy + yz * dz, az = xz * dx + yz * dy + zz * dz;
      const A = dx * ax + dy * ay + dz * az, B = 2 * (rx * ax + ry * ay + rz * az) + lx * dx + ly * dy + lz * dz;
      const C = rx * (xx * rx + 2 * (xy * ry + xz * rz) + lx) + ry * (yy * ry + 2 * yz * rz + ly) + rz * (zz * rz + lz) + W[b + 12];
      if (A === 0) { if (B === 0) return -1; t0 = -C / B; }
      else { const disc = B * B - 4 * A * C; if (disc < 0) return -1; const q = -0.5 * (B + (B >= 0 ? Math.sqrt(disc) : -Math.sqrt(disc))), r1 = q / A, r2 = q !== 0 ? C / q : r1; if (r1 < r2) { t0 = r1; t1 = r2; } else { t0 = r2; t1 = r1; } }
    }
    for (let pass = 0; pass < 2; pass++) {
      const t = pass === 0 ? t0 : t1; if (!(t > tmin && t < tmax)) continue;
      const px = rx + t * dx, py = ry + t * dy, pz = rz + t * dz, X = px * W[b + 16] + py * W[b + 17] + pz * W[b + 18], Y = px * W[b + 19] + py * W[b + 20] + pz * W[b + 21], Z = px * W[b + 22] + py * W[b + 23] + pz * W[b + 24];
      if (W[b + 15] === 3) { const r2 = X * X + Y * Y; if (!(Z >= W[b + 25] && Z <= W[b + 26] && r2 >= W[b + 33] && r2 <= W[b + 34])) continue; HX = px; HY = py; HZ = pz; return t; }
      if (Math.abs(Z) > W[b + 27]) continue;
      const zz = W[b + 28]; if (zz !== 0) { const zo = -(2 * (W[b + 29] * X + W[b + 30] * Y) + W[b + 31]) / zz - Z, az = Math.abs(Z), ao = Math.abs(zo); if (az - ao > 1e-12 * (az + ao)) continue; }
      const ct = W[b + 15];
      if (ct === 1) { if (X * X + Y * Y > W[b + 25] * W[b + 25]) continue; }
      else { let ok = true; const c = W[b + 26], ux = X - W[b + 35], uy = Y - W[b + 36], u2 = ux * ux + uy * uy; if (u2 > W[b + 38]) continue; if (u2 > W[b + 37]) for (let i = 0, q = 4 * k * MAXE; i < c; i++, q += 4) { const ex = PE[q + 2], ey = PE[q + 3]; if (ex * (Y - PE[q + 1]) - ey * (X - PE[q]) < -1e-9 * (ex * ex + ey * ey)) { ok = false; break; } } if (!ok) continue; }
      HX = px; HY = py; HZ = pz; return t;
    }
    return -1;
  }
  // far-field grid of the design work: finer in V than in H
  const FF = { h0: -45, v0: -15, dh: 0.1, dv: 0.05, nh: 900, nv: 600 };
  function newGrid() { return { E: new Float64Array(FF.nh * FF.nv), sat: new Float64Array((FF.nh + 1) * (FF.nv + 1)), lm: 0, used: 0 }; }
  /* traces the ray set through source -> bowl -> (shelf) -> (sign prism) -> lens; everything else is absorbed by the tube */
  function trace(D, fixed, rays, G, only) {
    const surfaces = D.surfaces;
    const all = surfaces.filter((s) => (s.type !== 'rev' && !s.id.startsWith('hood')) || s.id === 'return').concat(fixed), K = pack(all), { W, PE, ids } = K, find = (id) => ids.indexOf(id);
    const pre = (p) => ids.map((id, i) => (id.startsWith(p) ? i : -1)).filter((i) => i >= 0);
    const caps = fixed.map((_, i) => all.length - fixed.length + i).concat(pre('shade')), bowl = pre('bowl'), LF = find('lens/front'), LB = find('lens/back'), DF = find('sign/front'), DB = find('sign/back');
    const mid = Int32Array.from(caps.concat(pre('shelf'), pre('return'), [DF, LF])), nm = mid.length, nc = caps.length, nb = bowl.length;
    // shield strips by y range, patches by azimuth: only the ones a ray can reach are tested
    const sh = pre('shield'), ns = sh.length, sy0 = new Float64Array(ns), sy1 = new Float64Array(ns); let sx0 = Infinity, sx1 = -Infinity;
    sh.forEach((k, i) => { const q = all[k].clip.pts3; sy0[i] = Math.min(...q.map((t) => t[1])); sy1[i] = Math.max(...q.map((t) => t[1])); for (const t of q) { sx0 = Math.min(sx0, t[0]); sx1 = Math.max(sx1, t[0]); } });
    const by = new Float64Array(nb), bz = new Float64Array(nb); bowl.forEach((k, i) => { const t = D.azs[+ids[k].slice(4)]; by[i] = Math.cos(t); bz[i] = Math.sin(t); });
    const { A, N, e } = rays, eps = 1e-6, Eg = G.E, nh = FF.nh, nv = FF.nv; Eg.fill(0); let lm = 0, dead = 0; const U = G.up || (G.up = new Float64Array(45 * 20)); U.fill(0); G.e = e;
    const FL = new Uint8Array(all.length); if (D.flood) for (const j of bowl) if (+ids[j].slice(4) >= D.flood) FL[j] = 1;
    const refrIn = 1 / IOR, RT = find('return'), RHO = D.refl;
    for (let i = 0; i < N; i++) {
      const q = 6 * i; let ox = A[q], oy = A[q + 1], oz = A[q + 2], dx = A[q + 3], dy = A[q + 4], dz = A[q + 5], w = e, best = Infinity, k = -1, hx = 0, hy = 0, hz = 0;
      let nx, ny, nz, b, c;
      for (let j = 0; j < nc; j++) { const s = caps[j], t = hit(W, PE, s, ox, oy, oz, dx, dy, dz, eps, best); if (t >= 0) { best = t; k = s; } }
      if (k >= 0) continue;
      for (let pass = 0; pass < 2; pass++) {
        const tr = RT >= 0 ? hit(W, PE, RT, ox, oy, oz, dx, dy, dz, eps, Infinity) : -1; if (tr >= 0) { best = tr; k = RT; hx = HX; hy = HY; hz = HZ; }
        const lat = Math.sqrt(dy * dy + dz * dz), lim = lat > 0.25 ? 0.6 * lat : -2;
        for (let j = 0; j < nb; j++) { if (dy * by[j] + dz * bz[j] < lim) continue; const s = bowl[j], t = hit(W, PE, s, ox, oy, oz, dx, dy, dz, eps, best); if (t >= 0) { best = t; k = s; hx = HX; hy = HY; hz = HZ; } }
        if (k !== RT || RT < 0) break; if (pass) { k = -2; break; }
        b = RT * BS; nx = 2 * (W[b + 3] * hx + W[b + 6] * hy + W[b + 7] * hz) + W[b + 9]; ny = 2 * (W[b + 6] * hx + W[b + 4] * hy + W[b + 8] * hz) + W[b + 10]; nz = 2 * (W[b + 7] * hx + W[b + 8] * hy + W[b + 5] * hz) + W[b + 11];
        c = dx * nx + dy * ny + dz * nz; if (c * W[b + 14] > 0) { k = -2; break; } c *= 2 / (nx * nx + ny * ny + nz * nz); ox += tr * dx; oy += tr * dy; oz += tr * dz; dx -= c * nx; dy -= c * ny; dz -= c * nz; w *= RHO; best = Infinity; k = -1;
        for (let j = 0; j < nc; j++) if (hit(W, PE, caps[j], ox, oy, oz, dx, dy, dz, eps, Infinity) >= 0) k = -2; if (k === -2) break;
      }
      if (k === -2) continue;
      if (k >= 0) {
        if (W[k * BS + 32] === 2) continue;
        b = k * BS; nx = 2 * (W[b + 3] * hx + W[b + 6] * hy + W[b + 7] * hz) + W[b + 9]; ny = 2 * (W[b + 6] * hx + W[b + 4] * hy + W[b + 8] * hz) + W[b + 10]; nz = 2 * (W[b + 7] * hx + W[b + 8] * hy + W[b + 5] * hz) + W[b + 11];
        c = (dx * nx + dy * ny + dz * nz); if (c * W[b + 14] > 0) continue; c *= 2 / (nx * nx + ny * ny + nz * nz);
        ox += best * dx; oy += best * dy; oz += best * dz; dx -= c * nx; dy -= c * ny; dz -= c * nz; w *= RHO;
      }
      if (!(dx > 0.05) || (only === 'flood' && !(k >= 0 && FL[k])) || (only === 'lens' && (k < 0 || FL[k]))) continue;
      let fl = k >= 0 && FL[k] === 1;    // side-patch light can meet the rim of a neighbour
      let alive = false;
      for (let leg = 0; leg < 6; leg++) {
        best = Infinity; k = -1;
        for (let j = 0; j < nm; j++) { const s = mid[j], t = hit(W, PE, s, ox, oy, oz, dx, dy, dz, eps, best); if (t >= 0) { best = t; k = s; hx = HX; hy = HY; hz = HZ; } }
        if (ox < sx1) {
          const m = dy / dx, u = oy + (Math.max(sx0, ox) - ox) * m, v = oy + (sx1 - ox) * m, lo = u < v ? u : v, hi = u < v ? v : u;
          for (let j = 0; j < ns; j++) { if (hi < sy0[j] || lo > sy1[j]) continue; const t = hit(W, PE, sh[j], ox, oy, oz, dx, dy, dz, eps, best); if (t >= 0) { best = t; k = sh[j]; break; } }
        }
        if (fl) { for (let j = 0; j < nb; j++) { const t = hit(W, PE, bowl[j], ox, oy, oz, dx, dy, dz, eps, best); if (t >= 0) { best = t; k = bowl[j]; hx = HX; hy = HY; hz = HZ; } } }
        // does it leave through the open side first?
        { const yy = oy - D.cy, zz = oz - D.cz, aa = dy * dy + dz * dz, bb = yy * dy + zz * dz, cc = yy * yy + zz * zz - D.rT * D.rT, te = (-bb + Math.sqrt(Math.max(0, bb * bb - aa * cc))) / aa; if (te < best) { const xe = ox + te * dx; if (xe < D.xT && (xe < D.hx || zz + te * dz < D.hs * D.rT)) alive = true; break; } }
        if (k < 0) break; const ty = W[k * BS + 32]; if (ty === 2 || k === RT) break;
        b = k * BS; nx = 2 * (W[b + 3] * hx + W[b + 6] * hy + W[b + 7] * hz) + W[b + 9]; ny = 2 * (W[b + 6] * hx + W[b + 4] * hy + W[b + 8] * hz) + W[b + 10]; nz = 2 * (W[b + 7] * hx + W[b + 8] * hy + W[b + 5] * hz) + W[b + 11];
        ox += best * dx; oy += best * dy; oz += best * dz; c = dx * nx + dy * ny + dz * nz;
        if (ty === 0) { if (c * W[b + 14] > 0) break; c *= 2 / (nx * nx + ny * ny + nz * nz); dx -= c * nx; dy -= c * ny; dz -= c * nz; w *= RHO; fl = false; continue; }
        // into glass, then out of its back face
        let m = (c < 0 ? 1 : -1) / Math.hypot(nx, ny, nz), ci = Math.abs(c * m), ct = Math.sqrt(1 - refrIn * refrIn * (1 - ci * ci)), f = refrIn * ci - ct;
        dx = refrIn * dx + f * m * nx; dy = refrIn * dy + f * m * ny; dz = refrIn * dz + f * m * nz;
        const kb = k === LF ? LB : DB, t = hit(W, PE, kb, ox, oy, oz, dx, dy, dz, eps, Infinity); if (t < 0) break;
        b = kb * BS; nx = 2 * (W[b + 3] * HX + W[b + 6] * HY + W[b + 7] * HZ) + W[b + 9]; ny = 2 * (W[b + 6] * HX + W[b + 4] * HY + W[b + 8] * HZ) + W[b + 10]; nz = 2 * (W[b + 7] * HX + W[b + 8] * HY + W[b + 5] * HZ) + W[b + 11];
        ox += t * dx; oy += t * dy; oz += t * dz; c = dx * nx + dy * ny + dz * nz; m = (c < 0 ? 1 : -1) / Math.hypot(nx, ny, nz); ci = Math.abs(c * m);
        const kk = 1 - IOR * IOR * (1 - ci * ci); if (kk < 0) break; f = IOR * ci - Math.sqrt(kk);
        dx = IOR * dx + f * m * nx; dy = IOR * dy + f * m * ny; dz = IOR * dz + f * m * nz; w *= 0.96 * 0.96;
        if (k === LF) { alive = true; break; }
      }
      if (!alive || !(dx > 0)) { dead++; continue; }
      const h = Math.atan2(-dy, dx) * R2D, v = Math.asin(dz) * R2D, ih = Math.floor((h - FF.h0) / FF.dh), iv = Math.floor((v - FF.v0) / FF.dv); lm += w;
      if (v >= 10) U[Math.min(19, Math.floor((v - 10) / 4)) * 45 + Math.min(44, Math.floor((h + 90) / 4))] += w;
      if (ih >= 0 && ih < nh && iv >= 0 && iv < nv) Eg[iv * nh + ih] += w;
    }
    G.lm = lm; finish(G); return G;
  }
  function finish(G) {
    const { nh, nv } = FF, W1 = nh + 1, S = G.sat, E = G.E; let used = 0; const jv = Math.round((2 - FF.v0) / FF.dv);
    for (let j = 0; j < nv; j++) { let row = 0; for (let i = 0; i < nh; i++) { row += E[j * nh + i]; S[(j + 1) * W1 + i + 1] = S[j * W1 + i + 1] + row; } if (j < jv) used += row; }
    G.used = used;
  }
  const VCOS = new Float64Array(FF.nv + 1); for (let j = 0; j <= FF.nv; j++) VCOS[j] = Math.sin((FF.v0 + j * FF.dv) * D2R);
  // mean cd in the box [h +- kh] x [v +- kv]
  function cd(G, h, v, kh, kv) {
    const W1 = FF.nh + 1; let a = Math.round((h - kh - FF.h0) / FF.dh), b = Math.round((h + kh - FF.h0) / FF.dh), c = Math.round((v - kv - FF.v0) / FF.dv), d = Math.round((v + kv - FF.v0) / FF.dv);
    if (a < 0) a = 0; if (b > FF.nh) b = FF.nh; if (c < 0) c = 0; if (d > FF.nv) d = FF.nv; if (b <= a || d <= c) return 0;
    const S = G.sat; return (S[d * W1 + b] - S[c * W1 + b] - S[d * W1 + a] + S[c * W1 + a]) / ((b - a) * FF.dh * D2R * (VCOS[d] - VCOS[c]));
  }

  // ================================================================== road model tables (tools/road-tests.js, js/road.js, js/drive.js; copied arithmetic)
  let ROAD = null;
  function hvd(f, l, u) { const L = Math.hypot(f, l, u); return [Math.atan2(-l, f) * R2D, Math.asin(u / L) * R2D]; }
  function roadTables() {
    if (ROAD) return ROAD;
    const lamps = [0.7, -0.7], zL = 0.65, st = 0.5;
    const REACH = [['straightR', 100, 0.14], ['straightL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
      ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]];
    const station = (x, y, tx, ty) => { const o = []; for (const l of lamps) { const d = [x, y - l, 0.25 - zL], r2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], c = (d[0] * tx + d[1] * ty) / Math.sqrt(r2), hv = hvd(d[0], d[1], d[2]); o.push(hv[0], hv[1], Math.max(0, c) / r2); } return o; };
    const reach = REACH.map(([k, full, w]) => {
      const lines = [];
      if (k[0] === 's') { const y = k === 'straightR' ? -1.65 : 4.95, near = k === 'straightR' ? 10 : 15, a = []; for (let x = near; x <= 200; x += st) a.push(station(x, y, 1, 0)); lines.push({ s0: near, a }); }
      else { const R = parseInt(k, 10), sg = k.slice(-1) === 'L' ? 1 : -1; for (const sd of [-1, 1]) { const a = []; for (let s = 10; s <= 160 && s < R * Math.PI / 2; s += st) { const q = s / R, t = [Math.cos(q), sg * Math.sin(q)]; a.push(station(R * Math.sin(q) - sd * 1.65 * t[1], sg * R * (1 - Math.cos(q)) + sd * 1.65 * t[0], t[0], t[1])); } lines.push({ s0: 10, a }); } }
      return { k, full, w, tight: k[0] !== 's' && parseInt(k, 10) <= 150, lines: lines.map((l) => ({ s0: l.s0, n: l.a.length, a: Float64Array.from(l.a.flat()) })) };
    });
    const uni = []; for (let x = 10; x <= 100; x += 5) { const o = []; for (let i = 0; i < 19; i++) for (const l of lamps) { const d = [x, -1.8 + 0.2 * i - l, -zL], r2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], hv = hvd(d[0], d[1], d[2]); o.push(hv[0], hv[1], -d[2] / Math.sqrt(r2) / r2 / 19); } uni.push(Float64Array.from(o)); }
    // ---- glare: per situation a list of time steps [h, v, coef] x 2 lamps; coef turns cd into veil / base
    const EYE = [-2, 0.37, 1.2], LANE = 3.6, BL = [-0.62, 0.62], LZ = 0.68, RV = 500, LOOK = 40, WB = 2.7, OVER = 0.9, base = 5, dt = 0.05, G0 = 500;
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], sit = [];
    const mk = (R, dip) => {
      const S = 700, s = 0.25, n = 2 * S / s + 1, P = new Float64Array(n * 3), H = new Float64Array(n), g = new Float64Array(n), half = Math.abs(R) * Math.PI / 4, gm = dip * D2R / 2;
      for (let i = 0; i < n; i++) { const u = -S + i * s; H[i] = R ? Math.max(-half, Math.min(half, u)) / R : 0; g[i] = Math.max(-gm, Math.min(gm, u / RV)); if (i) { const h = (H[i] + H[i - 1]) / 2, p = (g[i] + g[i - 1]) / 2; P[3 * i] = P[3 * i - 3] + s * Math.cos(p) * Math.cos(h); P[3 * i + 1] = P[3 * i - 2] + s * Math.cos(p) * Math.sin(h); P[3 * i + 2] = P[3 * i - 1] + s * Math.sin(p); } }
      return (u) => { const f = Math.max(0, Math.min(n - 1.001, (u + S) / s)), i = Math.floor(f), k = f - i, m = (A, w, o) => A[w * i + o] * (1 - k) + A[w * (i + 1) + o] * k, h = m(H, 1, 0), p = m(g, 1, 0); return { p: [m(P, 3, 0), m(P, 3, 1), m(P, 3, 2)], T: [Math.cos(p) * Math.cos(h), Math.cos(p) * Math.sin(h), Math.sin(p)], L: [-Math.sin(h), Math.cos(h), 0], U: [-Math.sin(p) * Math.cos(h), -Math.sin(p) * Math.sin(h), Math.cos(p)] }; };
    };
    const at = (q, f, l, u) => [0, 1, 2].map((k) => q.p[k] + f * q.T[k] + l * q.L[k] + u * q.U[k]), veil = (gz, dir) => { const th = Math.max(1, Math.acos(Math.max(-1, Math.min(1, dot(gz, dir)))) * R2D); return 10 / (th * th) / base; };
    const CW = { 0: 1, 500: 1, 250: 0.9, 150: 0.75, 50: 0.4 }, DW = { 0: 1, 5: 0.7, 10: 0.4 };
    for (const R of [0, 500, -500, 250, -250, 150, -150, 50, -50]) for (const dip of [0, 5, 10]) {
      const road = mk(R, dip), VV = Math.min(50 / 3.6, R ? Math.sqrt(0.3 * 9.81 * Math.abs(R)) : Infinity), runs = [];
      for (const meet of [-30, 0, 30]) {
        const o = [];
        for (let t = 0; t <= G0 / (2 * VV) + 1e-9; t += dt) {
          const gap = G0 - 2 * VV * t, me = road(meet - gap / 2), it = road(meet + gap / 2), eye = at(me, ...EYE), look = sub(at(road(meet - gap / 2 + LOOK), 0, EYE[1], EYE[2]), eye), ln = Math.hypot(...look), gaze = look.map((x) => x / ln);
          for (const b of BL) {
            let r3 = [0, 0, 0];
            if (gap > 0) { const lamp = at(it, 0, LANE + b, LZ), v = sub(eye, lamp), fwd = -dot(v, it.T); if (fwd > 0) { const r = Math.hypot(...v), dir = v.map((x) => -x / r), c = dot(dir, me.T); let hid = c <= 0; for (let k = 1; k < 12 && !hid; k++) { const w = k / 12; if (road(meet - gap / 2 + gap * w).p[2] > eye[2] * (1 - w) + lamp[2] * w) hid = true; } if (!hid) { const hv = hvd(fwd, -dot(v, it.L), dot(v, it.U)); r3 = [hv[0], hv[1], c / (r * r) * c0(gaze, dir)]; } } }
            o.push(...r3);
          }
        }
        runs.push(Float64Array.from(o));
      }
      sit.push({ k: (R ? Math.abs(R) + (R > 0 ? 'L' : 'R') : 'straight') + (dip ? ' dip ' + dip : ''), w: CW[Math.abs(R)] * DW[dip], ref: 1, runs });
    }
    function c0(gz, dir) { return veil(gz, dir); }
    const crest = (A) => { const g = A / 2 * D2R, x1 = RV * g; return (x) => { const a = Math.abs(x); return a < x1 ? -a * a / (2 * RV) : -x1 * x1 / (2 * RV) - g * (a - x1); }; };
    const crown = (h, s) => (x) => -Math.min(Math.abs(x), h) * s, bump = (x) => (Math.abs(x) < 1.85 ? 0.08 * Math.cos(Math.PI * x / 3.7) ** 2 : 0);
    const car = (z, x, dir) => { const f = x - dir * OVER, r = f - dir * WB, zf = z(f), p = Math.atan2(zf - z(r), WB); return { x, z: zf + OVER * Math.sin(p), p, dir }; };
    const seen = (z, me, it) => {
      const c = Math.cos(me.p), s = Math.sin(me.p), ex = me.x + me.dir * (EYE[0] * c - EYE[2] * s), ez = me.z + EYE[0] * s + EYE[2] * c, o = [];
      for (const b of BL) {
        const lx = it.x - it.dir * LZ * Math.sin(it.p), lz = it.z + LZ * Math.cos(it.p), dx = (ex - lx) * it.dir, dz = ez - lz, lat = LANE + b - EYE[1], fwd = dx * Math.cos(it.p) + dz * Math.sin(it.p), up = -dx * Math.sin(it.p) + dz * Math.cos(it.p); let r3 = [0, 0, 0];
        if (fwd > 0) { let hid = false; for (let k = 1; k < 40 && !hid; k++) { const w = k / 40; if (z(lx + (ex - lx) * w) > lz + (ez - lz) * w) hid = true; } if (!hid) { const hv = hvd(fwd, lat, up), r = Math.hypot(dx, lat, dz), fx = (lx - ex) * me.dir, d = [(fx * c + (lz - ez) * s) / r, lat / r, (-fx * s + (lz - ez) * c) / r]; if (d[0] > 0) r3 = [hv[0], hv[1], d[0] / (r * r) * veil([1, 0, 0], d)]; } }
        o.push(...r3);
      }
      return o;
    };
    for (const [k, z, ref] of [['crest 1', crest(1), 18.89], ['crest 2', crest(2), 12.625], ['speed bump', bump, 5.195]]) { const VV = 40 / 3.6, runs = []; for (let m = -30; m <= 30; m += 10) { const o = []; for (let t = 0; t <= 100 / VV + 1e-9; t += dt) { const g = 100 - VV * t; o.push(...seen(z, car(z, m - g, 1), car(z, m + g, -1))); } runs.push(Float64Array.from(o)); } sit.push({ k, w: 1, ref, runs }); }
    for (const [k, z, ref] of [['wait flat', () => 0, 3.8], ['wait 2% crown', crown(20, 0.02), 14.965]]) sit.push({ k, w: 1 / 6, ref, wait: 60, runs: [Float64Array.from(seen(z, car(z, -11, 1), car(z, 11, -1)))] });
    // steps nobody can light: drop leading zero coefficients cheaply by keeping them (the loop skips coef 0)
    return (ROAD = { reach, uni, sit, dt });
  }
  const KN = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
  function reachF(d, full, tight) { const x = d / full; if (!(d > 0)) return 0.6; if (x >= 1) return 1.5 + (tight ? 0.30 : 0.15) * Math.log2(x); for (let i = 1; i < 4; i++) if (x <= KN[i][0]) { const [a, ya] = KN[i - 1], [b, yb] = KN[i]; return ya + (yb - ya) * (x - a) / (b - a); } return 1.5; }

  function roadScore(G, lux5) {
    const T = roadTables(), I = (h, v) => (v > 14 || v < -14.8 || h > 44.8 || h < -44.8 ? 0 : cd(G, h, v, 0.2, 0.2)), d = {}; let mult = 0; const L5 = lux5 || 5;
    for (const r of T.reach) {
      let m = Infinity;
      for (const l of r.lines) {
        let s = 0, prev = 0; const a = l.a;
        for (let i = 0; i < l.n; i++) { const q = 6 * i, e = a[q + 2] * I(a[q], a[q + 1]) + a[q + 5] * I(a[q + 3], a[q + 4]); if (e < L5) { s = i === 0 ? 10 * e / L5 * 0.3 : l.s0 + 0.5 * (i - 1) + 0.5 * Math.max(0, Math.min(1, (prev - L5) / (prev - e))); break; } prev = e; s = l.s0 + 0.5 * i; }
        m = Math.min(m, s);
      }
      d[r.k] = m; mult += r.w * reachF(m, r.full, r.tight);
    }
    let mx = 0, mn = Infinity; for (const a of T.uni) { let e = 0; for (let q = 0; q < a.length; q += 3) e += a[q + 2] * I(a[q], a[q + 1]); mx = Math.max(mx, e); mn = Math.min(mn, e); }
    const uL = mx < 0.01 ? 5 : Math.log10(mx / Math.max(mn, 0.001)), uni = Math.max(-0.10, Math.min(0.25, 0.25 * (2.5 - uL) / 2.5));
    // glare
    const raw = {}, ad = 1 - Math.exp(-T.dt / 0.4), au = 1 - Math.exp(-T.dt / 3), tail = 3 * (1 - Math.exp(-8 / 3)); let c1 = 0, c2 = 0, c3 = 0, w1 = '';
    for (const s of T.sit) {
      let worst = 0;
      for (const a of s.runs) {
        let w = -1, dose = 0;
        for (let q = 0; q < a.length; q += 6) {
          let x = 0; if (a[q + 2] > 0) x += a[q + 2] * I(a[q], a[q + 1]); if (a[q + 5] > 0) x += a[q + 5] * I(a[q + 3], a[q + 4]);
          const t = Math.log2(1 + x); if (w < 0) w = t; else w += (t - w) * (t > w ? ad : au); dose += w * (s.wait || T.dt);
        }
        dose += w * tail; if (dose > worst) worst = dose;
      }
      raw[s.k] = worst; const x = s.w * Math.max(0, worst - s.ref); if (x > c1) { c3 = c2; c2 = c1; c1 = x; w1 = s.k; } else if (x > c2) { c3 = c2; c2 = x; } else if (x > c3) c3 = x;
    }
    const dose = 1 + (c1 + c2 + c3) / 3, pen = Math.min(1, 0.04 * Math.max(0, dose - 1)), ref = { 'crest 1': 18.89, 'crest 2': 12.625, 'speed bump': 5.195, 'wait 2% crown': 14.965 };
    let bonus = 0; for (const k in ref) bonus += Math.max(0, 1 - raw[k] / ref[k]) * 0.05 / 4;
    return { mult, d, uL, uni, dose, pen, bonus, raw, worst: w1 };
  }

  // ================================================================== regulation rows with margins
  const OFF = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, 0.7071], [-0.7071, -0.7071], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]];
  function rowsOf(spec) {
    const items = (spec && spec.items) || [], k = (spec && spec.kernel) || 0.229, ra = 0.25, out = [];
    for (const it of items) {
      if (it.kind === 'point') out.push({ name: it.name, pts: [[it.h, it.v]], min: it.min, max: it.max, k, ra });
      else if (it.kind === 'zone') { let h0 = Infinity, h1 = -Infinity, v0 = Infinity, v1 = -Infinity; for (const [h, v] of it.poly) { h0 = Math.min(h0, h); h1 = Math.max(h1, h); v0 = Math.min(v0, v); v1 = Math.max(v1, v); } const pts = [], nh = Math.max(2, Math.round((h1 - h0) / 0.4)), nv = Math.max(1, Math.round((v1 - v0) / 0.4)); for (let j = 0; j < nv; j++) for (let i = 0; i <= nh; i++) pts.push([h0 + (h1 - h0) * i / nh, v0 + (v1 - v0) * (j + 0.5) / nv]); out.push({ name: it.name, pts, min: it.min, max: it.max, k, ra }); }
    }
    return out;
  }
  // brightest 4 x 4 deg patch over the whole of 10U-90U, 90L-90R (the regulation's area, not only the part that is checked), one sigma of ray noise off
  function upper(G) {
    let m = 0, at = null, tot = 0; for (let j = 0; j < 20; j++) { const om = 4 * D2R * (Math.sin(Math.min(90, 14 + 4 * j) * D2R) - Math.sin((10 + 4 * j) * D2R)); if (j > 14) break; for (let i = 0; i < 45; i++) { const x = G.up[j * 45 + i]; tot += x; const c = (x - Math.sqrt(x * G.e)) / om; if (c > m) { m = c; at = [-88 + 4 * i, 12 + 4 * j]; } } }
    return { cd: m, at, lm: tot };
  }
  // worst log margin of a row at its best allowed offset
  function rowMargin(G, r, mMin, mMax, coarse) {   // coarse (few rays): wide windows and no re-aim - the best of 13 noisy readings is biased
    const dim = r.min > 0 && r.pts.length > 1 && r.pts[0][1] > 0, kh = coarse ? (dim ? 0.9 : 0.45) : r.k, kv = coarse && !dim ? 0.3 : r.k;
    let best = -Infinity, val = 0;
    for (const [a, b] of coarse ? [[0, 0]] : OFF) {
      let lo = Infinity, hi = 0; for (const p of r.pts) { const x = cd(G, p[0] + a * r.ra, p[1] + b * r.ra, kh, kv); if (x < lo) lo = x; if (x > hi) hi = x; }
      let m = Infinity; if (r.min > 0) m = Math.log(Math.max(lo, 0.5) / r.min) / mMin; if (r.max > 0) m = Math.min(m, Math.log(r.max / Math.max(hi, 0.5)) / mMax);
      if (m > best) { best = m; val = r.min > 0 ? lo : hi; } if (best > 3) break;
    }
    return { m: best, val };
  }
  // cut-off edge and gradient as the judge finds them: steepest step of the smoothed log profile that has darkness above it
  function cutEdge(G, h, kh) {
    const n = 61, I = new Float64Array(n), L = new Float64Array(n), M = new Float64Array(n + 13); let top = 0;
    for (let i = 0; i < n; i++) { I[i] = cd(G, h, -1.9 + 0.05 * i, kh, 0.05); top = Math.max(top, I[i]); }
    for (let i = n - 1; i >= 0; i--) M[i] = Math.max(M[i + 1], I[i]);
    for (let i = 0; i < n; i++) { let a = 0, b = 0; for (let k = Math.max(0, i - 3); k <= Math.min(n - 1, i + 3); k++) { if (!(I[k] > 0)) continue; const w = Math.exp(-0.5 * (k - i) * (k - i)); a += w; b += w * Math.log10(I[k]); } L[i] = a > 0 ? b / a : -1; }
    let g = 0, at = -1; const st = new Float64Array(n); for (let i = 0; i + 2 < n; i++) { if (I[i] < 0.02 * top || M[i + 12] > 0.25 * I[i]) continue; st[i] = L[i] - L[i + 2]; if (st[i] > g) { g = st[i]; at = i; } }
    if (at < 0) return { g: 0, v: 0, ok: false };
    const l = st[at - 1] || 0, r = st[at + 1] || 0, den = l - 2 * g + r; return { g, v: -1.85 + 0.05 * (at + (den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (l - r) / den)) : 0)), ok: true };
  }
  function cutRows(G, coarse) {
    const E = [-1.5, -2.5, -3.5].map((h) => cutEdge(G, h, coarse ? 0.45 : 0.25)); return { g: E[1].g, inc: E.every((e) => e.ok) ? Math.max(Math.abs(E[0].v - E[1].v), Math.abs(E[2].v - E[1].v)) : 0.4, edge: E[1].v, edges: E.map((e) => +e.v.toFixed(3)) };
  }
  /* the design objective: the bench score with soft, margin-seeking regulation terms */
  function score(G, ctx, o) {
    const rd = roadScore(G), rows = ctx.rows, ms = []; let pen = 0; const q = (x) => (x <= 0 ? 0 : x < 1 ? x * x : 1 + 2 * Math.log(x));
    for (const r of rows) { const m = rowMargin(G, r, r.name.includes('bench') ? 0.12 : 0.16, 0.25, ctx.coarse); ms.push([r.name, m.val, m.m]); pen += (r.name.includes('bench') ? 0.12 : 0.24) * q(1 - m.m); }
    const cu = cutRows(G, ctx.coarse); pen += 0.24 * q((0.24 - cu.g) / 0.1) + 0.24 * q((cu.inc - 0.08) / 0.08);
    const up = upper(G); pen += 0.24 * q(1 + Math.log(Math.max(1, up.cd) / 125) / 0.25);
    let sky = 0; for (let h = -45; h <= 45; h += 1) for (let v = 2; v <= 10; v += 0.5) sky = Math.max(sky, cd(G, h, v, 0.4, 0.3)); const skyP = Math.min(0.25, 0.05 * Math.max(0, Math.log2(sky / 560)));
    let pk = 0; for (let h = -6; h <= 8; h += 0.2) for (let v = -3; v <= 0.4; v += 0.1) pk = Math.max(pk, cd(G, h, v, 0.25, 0.25)); const pkT = Math.max(0, Math.min(0.05, 0.05 * (pk - 30000) / 30000));
    const W1 = FF.nh + 1, bx = (h0, h1, v0, v1) => { const a = Math.round((h0 - FF.h0) / FF.dh), b = Math.round((h1 - FF.h0) / FF.dh), c = Math.round((v0 - FF.v0) / FF.dv), d = Math.round((v1 - FF.v0) / FF.dv), S = G.sat; return S[d * W1 + b] - S[c * W1 + b] - S[d * W1 + a] + S[c * W1 + a]; };
    const sh = bx(-30, 30, -15, -4.06) / Math.max(1e-9, bx(-30, 30, -15, 5)), b4 = sh <= 0.05 ? 0.10 : sh <= 0.15 ? 0.10 * (0.15 - sh) / 0.10 : -0.25 * (sh - 0.15) / 0.85;
    const otf = 0.7 + (2 / 3) * G.used / ctx.power, qual = rd.mult * (1 + rd.uni + b4 + pkT) * otf * (1 - rd.pen) * (1 - skyP) * (1 + rd.bonus);
    return { s: qual * Math.exp(-pen), qual, pen, rd, b4, sh, pk, pkT, otf, sky, skyP, cu, up, ms, used: G.used };
  }

  // ================================================================== search
  function context(input, N, layout) {
    const E = boxOf(input); E.layout = layout || 'A'; return { E, fixed: input.fixed || [], rays: makeRays(input.source, N), rows: rowsOf(input.spec), power: input.source.power, G: newGrid() };
  }
  function evalV(v, ctx, full) { ctx.coarse = ctx.rays.N < 350000; const D = build(v, ctx.E); if (!D) return full ? null : 0; trace(D, ctx.fixed, ctx.rays, ctx.G); const r = score(ctx.G, ctx); return full ? Object.assign(r, { D }) : r.s; }

  /* CMA-ES (full covariance, rank-mu + rank-one), maximising f.  ask/tell so a pool can evaluate. */
  function CMA(x0, sig, seed, lambda, sub) {
    const J = sub || x0.map((_, i) => i), n = J.length, rng = new RF.rng.Rng(seed), gs = () => { let u = 0; while (u <= 1e-12) u = rng.next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng.next()); };
    const lam = lambda || 4 + Math.floor(3 * Math.log(n)), mu = Math.floor(lam / 2), w = []; for (let i = 0; i < mu; i++) w.push(Math.log(mu + 0.5) - Math.log(i + 1)); const sw = w.reduce((a, b) => a + b, 0); for (let i = 0; i < mu; i++) w[i] /= sw;
    const me = 1 / w.reduce((a, b) => a + b * b, 0), cc = (4 + me / n) / (n + 4 + 2 * me / n), cs = (me + 2) / (n + me + 5), c1 = 2 / ((n + 1.3) ** 2 + me), cm = Math.min(1 - c1, 2 * (me - 2 + 1 / me) / ((n + 2) ** 2 + me)), ds = 1 + 2 * Math.max(0, Math.sqrt((me - 1) / (n + 1)) - 1) + cs, chi = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));
    let m = new Float64Array(n), s = sig, C = [], A = [], pc = new Float64Array(n), ps = new Float64Array(n), gen = 0, last = []; const D = J.map((j) => DEFS[j][4]), full = (x) => { const v = x0.slice(); for (let i = 0; i < n; i++) v[J[i]] = x[i]; return clampV(v); };
    for (let i = 0; i < n; i++) { C.push(new Float64Array(n)); C[i][i] = 1; m[i] = x0[J[i]] / D[i]; }
    const chol = () => { A = []; for (let i = 0; i < n; i++) { const r = new Float64Array(n); A.push(r); for (let j = 0; j <= i; j++) { let q = C[i][j]; for (let k = 0; k < j; k++) q -= r[k] * A[j][k]; r[j] = i === j ? Math.sqrt(Math.max(1e-12, q)) : q / A[j][j]; } } }; chol();
    const lin = (y) => { const z = new Float64Array(n); for (let i = 0; i < n; i++) { let q = y[i]; for (let k = 0; k < i; k++) q -= A[i][k] * z[k]; z[i] = q / A[i][i]; } return z; };
    return {
      ask() { last = []; for (let l = 0; l < lam; l++) { const z = Array.from({ length: n }, gs), x = new Array(n); for (let i = 0; i < n; i++) { let q = 0; for (let k = 0; k <= i; k++) q += A[i][k] * z[k]; x[i] = (m[i] + s * q) * D[i]; } last.push(full(x)); } return last; },
      tell(f) {
        const ord = f.map((v, i) => i).sort((a, b) => f[b] - f[a] || a - b), m0 = m, y = new Float64Array(n); m = new Float64Array(n);
        for (let r = 0; r < mu; r++) for (let i = 0; i < n; i++) m[i] += w[r] * last[ord[r]][J[i]] / D[i]; for (let i = 0; i < n; i++) y[i] = (m[i] - m0[i]) / s;
        const z = lin(y); let nn = 0; for (let i = 0; i < n; i++) { ps[i] = (1 - cs) * ps[i] + Math.sqrt(cs * (2 - cs) * me) * z[i]; nn += ps[i] * ps[i]; } nn = Math.sqrt(nn); gen++;
        const hs = nn / Math.sqrt(1 - Math.pow(1 - cs, 2 * gen)) < (1.4 + 2 / (n + 1)) * chi ? 1 : 0; for (let i = 0; i < n; i++) pc[i] = (1 - cc) * pc[i] + hs * Math.sqrt(cc * (2 - cc) * me) * y[i];
        const Y = []; for (let r = 0; r < mu; r++) { const x = last[ord[r]], q = new Float64Array(n); for (let i = 0; i < n; i++) q[i] = (x[J[i]] / D[i] - m0[i]) / s; Y.push(q); }
        for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let q = 0; for (let r = 0; r < mu; r++) q += w[r] * Y[r][i] * Y[r][j]; C[i][j] = C[j][i] = (1 - c1 - cm + (1 - hs) * c1 * cc * (2 - cc)) * C[i][j] + c1 * pc[i] * pc[j] + cm * q; }
        s *= Math.exp(Math.min(1, (cs / ds) * (nn / chi - 1))); chol();
      },
      mean: () => full(Array.from(m, (x, i) => x * D[i])), sigma: () => s, lam,
    };
  }

  const CORE = { DEFS, active, NAMES, IDX, defaults, clampV, boxOf, build, lensOf, makeRays, otherBulb, trace, newGrid, finish, cd, score, roadScore, context, evalV, CMA, rowsOf, FF, IOR };

  // ================================================================== start designs (found offline by the same search)
  /*STARTS*/ const STARTS = [
    { from: "hb3-proj (scored)", box: [60,31.5,208.5], P: {p:0.35759,xs:0.33909,f2:1.07609,rim:0.51094,mid:0.47998,g:1.51774,rl:0.97965,c1:0.35551,k1:-0.92196,k2:-3.27425,h1:0.65514,h2:1.4057,df:-1.73226,VL:-0.16694,VR:-0.07333,ya:0.76176,yw:1.50075,cs:-0.02728,wg:-0.31828,Ls:0.45915,ts:0.06311,dz:-0.06992,dr:0.08673,da:5.20999,ds:2.98775,dh:-6.10205,fc:2.01635,sl:0.77429,sr:0.7648,rr:0.41773,ro:1.73436,rx:-0.53804,gr:0.9,gf:38,zc:0.35,xt:0.02136,fr:0.61931,fm:0.48782,rt:1.06369,D5:1.2623,D6:0.88073,D7:1.28078,Y0:0.0971,Z0:0.0146,A0:-1.43975,B0:0.32685,Y1:0.07121,Z1:-0.05891,A1:1.24682,B1:0.2596,Y2:0.15546,Z2:-0.05614,A2:0.75235,B2:-0.05337,Y3:0.0412,Z3:-0.05415,A3:0.15859,B3:-0.64566,Y4:-0.12244,Z4:0.0061,A4:0.05892,B4:-0.2873,Y5:0.65185,Z5:-0.19895,A5:0.91791,B5:-0.26157,Y6:-0.05293,Z6:0.1509,A6:0.86177,B6:0.26013,Y7:-0.53479,Z7:-0.17717,A7:0.23762,B7:-0.07602,Y8:0.10592,Z8:-0.0697,A8:0.46094,B8:-0.38386} },
    { from: "h7-proj-short (scored)", box: [50,17.708,152.292], P: {p:0.48162,xs:0.34736,f2:0.95433,rim:0.70072,mid:0.65489,g:1.39375,rl:0.90974,c1:0.38812,k1:-0.29173,k2:-3.27814,h1:0.48234,h2:1.47327,df:-1.96788,VL:-0.13255,VR:0.31036,ya:0.11007,yw:2.81395,cs:-0.24405,wg:0.01591,Ls:0.47917,ts:0.12686,dz:-0.13314,dr:0.08406,da:5.07945,ds:1.62546,dh:-7.11711,fc:1.87923,sl:0.84426,sr:0.67009,rr:0.41773,ro:1.73436,rx:-0.53804,gr:0.9,gf:38,zc:0.35,xt:0.48985,fr:0.51429,fm:0.49929,D5:1.09873,D6:0.83732,D7:1.29576,Y0:0.24069,Z0:0.01151,A0:-0.64943,B0:0.13462,Y1:-0.19658,Z1:-0.01045,A1:0.45025,B1:0.27565,Y2:0.08918,Z2:-0.07633,A2:0.62383,B2:-0.5386,Y3:-0.0131,Z3:-0.04391,A3:0.25114,B3:-0.62967,Y4:-0.14035,Z4:0.01127,A4:0.15334,B4:-0.29496,Y5:0.60391,Z5:-0.09671,A5:0.95947,B5:-0.28972,Y6:-0.19151,Z6:0.1043,A6:0.85817,B6:0.34505,Y7:-0.60814,Z7:-0.16013,A7:0.55074,B7:-0.27795} },
    { from: "hb3-proj", box: [60,31.5,208.5], P: {p:0.51603,xs:0.346,f2:0.97277,rim:0.68995,mid:0.65662,g:1.39397,rl:0.91621,c1:0.38923,k1:-0.26023,k2:-3.37728,h1:0.49124,h2:1.4705,df:-1.94747,VL:-0.11979,VR:0.3839,ya:0.03688,yw:2.75435,cs:-0.27319,wg:0.09477,Ls:0.4761,ts:0.12678,dz:-0.13405,dr:0.08882,da:4.85281,ds:1.64443,dh:-6.42008,fc:1.48431,sl:0.85535,sr:0.71886,rr:0.41773,ro:1.73436,rx:-0.53804,gr:0.9,gf:38,zc:0.35,xt:0.46423,fr:0.50508,fm:0.54697,rt:0.99234,D5:1.09735,D6:0.83278,D7:1.29017,hd:-8.50405,uR:0.90936,uB:0.61723,uL:0.80093,Y0:0.25578,Z0:0.01472,A0:-0.70257,B0:0.12392,Y1:-0.19585,Z1:0.00465,A1:0.42384,B1:0.25351,Y2:0.10147,Z2:-0.08964,A2:0.64882,B2:-0.59294,Y3:0.02098,Z3:-0.06115,A3:0.06004,B3:-0.60524,Y4:-0.1474,Z4:0.00917,A4:0.09097,B4:-0.28658,Y5:0.60863,Z5:-0.109,A5:1.06338,B5:-0.30085,Y6:-0.15635,Z6:0.0945,A6:0.88702,B6:0.36593,Y7:-0.61613,Z7:-0.14814,A7:0.57793,B7:-0.28865,Y8:0,Z8:0.02,A8:0.2,B8:0} },
    { from: "h7-proj-short", box: [50,17.708,152.292], P: {p:0.51506,xs:0.34606,f2:0.97315,rim:0.69263,mid:0.65848,g:1.3967,rl:0.91323,c1:0.38907,k1:-0.29794,k2:-3.36453,h1:0.49173,h2:1.47602,df:-1.75957,VL:-0.12579,VR:0.38423,ya:0.01889,yw:2.74901,cs:-0.2759,wg:0.08899,Ls:0.47629,ts:0.12603,dz:-0.13206,dr:0.08979,da:4.87231,ds:1.62718,dh:-6.48862,fc:1.49198,sl:0.85331,sr:0.71646,rr:0.41773,ro:1.73436,rx:-0.53804,gr:0.9,gf:38,zc:0.35,xt:0.46975,fr:0.50713,fm:0.54701,rt:0.98708,D5:1.09354,D6:0.83377,D7:1.29131,hd:-8.59082,uR:0.99183,uB:0.99672,uL:0.99804,Y0:0.25421,Z0:0.01361,A0:-0.70339,B0:0.12497,Y1:-0.1977,Z1:0.00366,A1:0.41676,B1:0.25106,Y2:0.10369,Z2:-0.08819,A2:0.65134,B2:-0.58274,Y3:0.02141,Z3:-0.06159,A3:0.06879,B3:-0.60813,Y4:-0.14664,Z4:0.00956,A4:0.08921,B4:-0.28375,Y5:0.60664,Z5:-0.11004,A5:1.06199,B5:-0.30335,Y6:-0.15552,Z6:0.09463,A6:0.89057,B6:0.36741,Y7:-0.61845,Z7:-0.14751,A7:0.57642,B7:-0.29035,Y8:0,Z8:0.02,A8:0.2,B8:0} },
    { from: "h11,80,160", box: [40,16.667,143.333], P: {p:0.5272,xs:0.33789,f2:1.06081,rim:0.64536,mid:0.68178,g:1.73323,rl:0.97551,c1:0.33568,k1:-1.93762,k2:-2.87084,h1:0.51161,h2:1.27116,df:-0.36073,VL:-0.15144,VR:0.1763,ya:0.23544,yw:1.34715,cs:-0.00091,wg:0.10788,Ls:0.52935,ts:0.11166,dz:-0.0758,dr:0.09123,da:4.94449,ds:1.12646,dh:-4.93581,fc:0.29168,sl:0.84469,sr:0.42455,rr:0.41773,ro:1.73436,rx:-0.53804,gr:0.9,gf:38,zc:0.35,xt:0.14132,fr:0.69688,fm:0.57615,D5:1.15816,D6:0.81114,D7:1.12938,Y0:0.22882,Z0:-0.00537,A0:-0.72439,B0:0.33829,Y1:0.10081,Z1:-0.01788,A1:1.12992,B1:0.44137,Y2:0.07221,Z2:-0.08819,A2:0.36985,B2:-0.38772,Y3:0.04254,Z3:-0.05699,A3:-0.27023,B3:-0.55408,Y4:-0.22896,Z4:0.01732,A4:0.20931,B4:-0.21008,Y5:0.6249,Z5:-0.10866,A5:1.01107,B5:-0.18782,Y6:-0.13113,Z6:0.13032,A6:0.58046,B6:0.29789,Y7:-0.67973,Z7:-0.15486,A7:0.58905,B7:-0.26496} },
    { from: "hir2,180,360", box: [90,47.25,312.75], P: {p:0.29024,xs:0.39049,f2:0.86947,rim:0.59705,mid:0.72192,g:1.68317,rl:0.96909,c1:0.37908,k1:-2.47803,k2:-3.12195,h1:0.46276,h2:1.47023,df:-0.98345,VL:-0.11469,VR:0.33337,ya:0.34949,yw:2.80235,cs:-0.30135,wg:0.96515,Ls:0.60345,ts:0.05772,dz:0.0017,dr:0.06065,da:4.56819,ds:3.08211,dh:-7.35781,fc:1.88478,sl:0.73081,sr:0.67355,rr:0.41773,ro:1.73436,rx:-0.53804,gr:0.9,gf:38,zc:0.35,xt:0.04147,fr:0.7259,fm:0.4541,rt:1.13211,D5:1.2033,D6:0.82071,D7:1.143,hd:-8.14507,Y0:0.03944,Z0:0.05105,A0:-1.56689,B0:0.33166,Y1:0.16214,Z1:-0.07735,A1:1.23412,B1:0.51518,Y2:0.14537,Z2:-0.13331,A2:0.50118,B2:-0.72549,Y3:0.18257,Z3:-0.01915,A3:0.17254,B3:-0.71942,Y4:-0.04953,Z4:-0.00101,A4:-0.01126,B4:-0.10268,Y5:0.65248,Z5:-0.14508,A5:1.04562,B5:-0.25656,Y6:-0.05058,Z6:0.18297,A6:0.61307,B6:0.28309,Y7:-0.66962,Z7:-0.18008,A7:0.50381,B7:-0.46714,Y8:0,Z8:0.02,A8:0.2,B8:0} },
    { from: "hb3,120,240,010", box: [60,31.5,208.5], P: {p:0.41469,xs:0.40005,f2:0.88551,rim:0.62214,mid:0.68715,g:1.70798,rl:0.97864,c1:0.39866,k1:-2.2533,k2:-2.93316,h1:0.48912,h2:1.38384,df:-0.30756,VL:-0.08052,VR:0.21402,ya:0.15179,yw:2.68043,cs:-0.26002,wg:0.97897,Ls:0.56385,ts:0.0831,dz:0.05465,dr:0.06759,da:4.57648,ds:2.46117,dh:-6.47282,fc:2.46118,sl:0.78125,sr:0.70403,rr:0.41773,ro:1.73436,rx:-0.53804,gr:0.9,gf:38,zc:0.35,xt:0.08239,fr:0.68574,fm:0.52528,rt:1.07128,D5:1.28922,D6:0.85262,D7:1.24802,hd:-4.98827,uR:0.98577,uB:0.97334,uL:0.99122,Y0:0.07597,Z0:0.02512,A0:-1.53678,B0:0.37602,Y1:0.15996,Z1:-0.05107,A1:1.30484,B1:0.43714,Y2:0.12243,Z2:-0.12836,A2:0.52079,B2:-0.7907,Y3:0.22595,Z3:-0.02712,A3:-0.0229,B3:-0.71937,Y4:-0.06862,Z4:0.01165,A4:-0.14053,B4:-0.04259,Y5:0.63229,Z5:-0.16995,A5:0.9296,B5:-0.29777,Y6:-0.06124,Z6:0.24738,A6:0.56539,B6:0.34315,Y7:-0.58821,Z7:-0.16892,A7:0.38318,B7:-0.54993,Y8:0,Z8:0.02,A8:0.2,B8:0} },
    { from: "hb3,120,240,001", box: [60,31.5,208.5], P: {p:0.28977,xs:0.40787,f2:0.8996,rim:0.664,mid:0.72067,g:1.59593,rl:0.97472,c1:0.40475,k1:-2.47441,k2:-2.98558,h1:0.52768,h2:1.28448,df:0.35655,VL:-0.08246,VR:0.24666,ya:0.12402,yw:2.17929,cs:-0.26938,wg:1.09852,Ls:0.4694,ts:0.11136,dz:0.04745,dr:0.05848,da:4.78742,ds:2.69857,dh:-4.9182,fc:2.66861,sl:0.87339,sr:0.67771,rr:0.41773,ro:1.73436,rx:-0.53804,gr:0.9,gf:38,zc:0.35,xt:0.0504,fr:0.67462,fm:0.61995,rt:0.97071,D5:1.27083,D6:0.88451,D7:1.27793,hd:-8.85039,uR:0.99531,uB:0.94801,uL:0.99817,Y0:0.00871,Z0:0.02816,A0:-1.46947,B0:0.3819,Y1:0.08324,Z1:-0.00713,A1:1.21726,B1:0.40384,Y2:0.06221,Z2:-0.10307,A2:0.53784,B2:-0.76055,Y3:0.19725,Z3:-0.06403,A3:-0.38556,B3:-0.6842,Y4:-0.06457,Z4:-0.01238,A4:-0.07514,B4:-0.20271,Y5:0.55286,Z5:-0.17216,A5:0.85984,B5:-0.22226,Y6:-0.15077,Z6:0.23609,A6:0.44556,B6:0.43195,Y7:-0.55791,Z7:-0.12953,A7:0.52534,B7:-0.52367,Y8:0,Z8:0.02,A8:0.2,B8:0} },
  ]; /*END*/
  CORE.STARTS = STARTS; CORE.carry = (q, E) => carry(q, E); CORE.TUNE = { racers: 1, race: 0, n1: 100000, sigma: 0.5, rounds: 3, iters: 70, n2: 300000, sigma2: 0.4, nf: 400000, judge: 2000000 };
  const v0 = (v) => v;
  // a saved design carried over to another housing: stretched with it, or as a true scaled copy that need not fill it
  function carry(q, E) {
    const g = (n) => (n in q.P ? q.P[n] : DEFS[IDX[n]][1]), [R0, B0, L0] = [q.box[0] * g('uR'), q.box[1] * g('uB'), q.box[2] * g('uL')], kx = Math.min(E.R / R0, E.B / B0, E.L / L0), out = [{ how: 'stretched', P: q.P }];
    for (const k of kx > 1.02 ? [kx, Math.sqrt(kx), 1] : [kx]) out.push({ how: 'x' + k.toFixed(2), P: Object.assign({}, q.P, { df: g('df') * k, uR: k * R0 / E.R, uB: k * B0 / E.B, uL: k * L0 / E.L }) });
    return out.map((o) => ({ from: q.from + ' ' + o.how, v: vecOf(o.P) }));
  }
  const vecOf = (P) => clampV(DEFS.map((d) => (d[0] in P ? P[d[0]] : d[1])));

  RF.Solvers.register({
    id: 'fold-projector', name: 'Folded projector low beam', version: '0.1', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    core: CORE,
    solve(input, settings, tools) {
      const o = Object.assign({}, CORE.TUNE, (settings && settings.tune) || {}), ctx = context(input, 1000, 'C'), src = input.source, notes = [];
      const at = (v, rays) => { ctx.rays = rays; return evalV(v, ctx); };
      // 1. the start design that does best here
      let r0 = makeRays(src, 60000, 1), starts = [].concat(...STARTS.map((q) => carry(q, ctx.E))); starts.forEach((q) => { q.s = at(q.v, r0); });
      starts.sort((a, b) => b.s - a.s);
      if (!(starts[0].s > 0)) {                  // an unusual housing: look for anything buildable around the start designs
        const rng = new RF.rng.Rng(7); let best = null;
        for (let k = 0; k < 6000 && !(best && k % 600 === 0); k++) { const q = starts[k % starts.length], w = 1 + 8 * (k / 6000), v = clampV(q.v.map((x, i) => x + w * DEFS[i][4] * (2 * rng.next() - 1))); if (!build(v, ctx.E)) continue; const s = at(v, r0); if (!best || s > best.s) best = { from: 'random around ' + q.from, v, s }; }
        if (!best) throw new Error('no buildable projector in this envelope'); starts.unshift(best);
      }
      // 2. hill climb on fixed rays: sparse steps in a few parameters, kept only when the mean over the nominal and other legal bulbs gains
      const act = active('C'), rng = new RF.rng.Rng(20261225), gauss = () => Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
      const climb = (v0, n, N, seed, sig) => {
        const sets = [[makeRays(src, N, seed), 0.5], [makeRays(otherBulb(src, seed + 10), N / 2, seed + 1), 0.25], [makeRays(otherBulb(src, seed + 20), N / 2, seed + 2), 0.25]];
        const f = (v, bar) => { let s = 0, left = 1; for (const [r, w] of sets) { s += w * at(v, r); left -= w; if (s + left * 1.9 <= bar) return -1; } return s; };
        let x = v0.slice(), fx = f(x, -1), step = null, acc = 0;
        for (let k = 0; k < n; k++) {
          if (!step) { const m = 2 + Math.floor(rng.next() * 9); step = new Array(x.length).fill(0); for (let j = 0; j < m; j++) { const i = act[Math.floor(rng.next() * act.length)]; step[i] = sig * DEFS[i][4] * gauss(); } }
          const y = clampV(x.map((q, i) => q + step[i])), fy = f(y, fx);
          if (fy > fx) { x = y; fx = fy; acc++; sig *= 1.25; step = step.map((q) => q * 1.3); } else { sig = Math.max(0.05, sig * 0.95); step = step && step.tried ? null : Object.assign(step.map((q) => -0.7 * q), { tried: true }); }
        }
        return { v: x, f: fx, acc, sig };
      };
      const cand = starts.slice(0, 3).map((q) => q.v), log = [];
      const r1 = starts.slice(0, o.racers).map((q) => climb(q.v, o.race, o.n1, 31, o.sigma)).sort((a, b) => b.f - a.f); cand.push(r1[0].v); let cur = r1[0].v;
      for (let k = 0; k < o.rounds; k++) { const c = climb(cur, o.iters, o.n2, 41 + k, o.sigma2); cur = c.v; cand.push(cur); log.push(c.acc + '@' + c.sig.toFixed(2) + ' f' + c.f.toFixed(3)); }
      CORE.last = cand;
      // 3. pick on nominal and other bulbs with many rays, then ask the host's own judge
      const sets = [makeRays(src, o.nf, 501), makeRays(otherBulb(src, 1), o.nf, 502), makeRays(otherBulb(src, 2), o.nf, 503), makeRays(otherBulb(src, 3), o.nf, 504)];
      const fin = cand.map((v) => ({ v, s: sets.reduce((a, r, i) => a + (i ? 1 : 3) * at(v, r), 0) / 6 })).sort((a, b) => b.s - a.s); let pick = null;
      for (const c of fin.slice(0, 4)) {
        const D = build(v0(c.v), ctx.E), f = RF.Solvers.verify({ envelope: input.envelope, source: input.source, sim: { media: true, bounces: 3 }, target: { res: 1 }, modeA: { budget: input.limits.maxFacets } }, { surfaces: D.surfaces });
        if (f.errors.length || f.violations.envelope.length || f.violations.keepOut.length || f.violations.budget) { notes.push('rejected: ' + JSON.stringify([f.errors, f.violations]).slice(0, 200)); continue; }
        const t = tools && tools.trace && o.judge ? tools.trace(D.surfaces, { rays: o.judge, spec: true, bounces: 12 }) : null, nf = t && t.spec ? t.spec.n.fail + 0.3 * t.spec.n.unsure : 0;
        if (!pick || nf < pick.nf) pick = { D, nf, c, t }; if (nf === 0) break;
      }
      if (!pick) throw new Error('no design passed the host checks');
      notes.push('candidates ' + cand.map((v) => fin.find((c) => c.v === v).s.toFixed(3)).join(' '));
      notes.push('climb ' + log.join(', ') + '; best start ' + starts[0].from + ', own score ' + pick.c.s.toFixed(3) + ' (start ' + starts[0].s.toFixed(3) + '), judge fails ' + (pick.t && pick.t.spec ? pick.t.spec.n.fail + ', unsure ' + pick.t.spec.n.unsure : 'n/a'));
      return { surfaces: pick.D.surfaces, needs: { bounces: 12 }, notes };
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
