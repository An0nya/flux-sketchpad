/* Flux headlamp bench: dsv41flash-proj12-agents-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-proj12-agents-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
RF.Solvers.register({
  id: 'proj-lowbeam-v1',
  name: 'Projector low beam (conic bowl + cut-off shield + aspheric lens)',
  version: '0.1',
  modes: ['paint'],
  settings: [
    { key: 'f', label: 'Lens focal length (mm)', type: 'number', min: 12, max: 50, step: 1, default: 26 },
    { key: 'R', label: 'Bowl vertex radius (mm)', type: 'number', min: 8, max: 40, step: 1, default: 15 },
    { key: 'e', label: 'Bowl conic eccentricity', type: 'number', min: 0.2, max: 0.95, step: 0.01, default: 0.8 },
    { key: 'rim', label: 'Bowl rim radius (mm)', type: 'number', min: 8, max: 24.4, step: 0.1, default: 24.5 },
    { key: 'lensR', label: 'Lens aperture radius (mm)', type: 'number', min: 6, max: 30, step: 0.5, default: 20 },
    { key: 'auxOn', label: 'Foreground auxiliary facets', type: 'checkbox', default: true },
    { key: 'slotOn', label: 'Sign-light slots in shield', type: 'checkbox', default: true },
    { key: 'edgeDeg', label: 'Cut-off edge angle (deg)', type: 'number', min: 0.1, max: 2, step: 0.01, default: 0.42 },
  ],
  solve(input, s) {
    const V = RF.V, Geo = RF.Geo;
    const src = input.source || {}, env = input.envelope || {};
    const pos = V.toArr ? V.toArr(src.pos || [0, 0, 0]) : (src.pos || [0, 0, 0]);
    let axis = src.axis || [1, 0, 0];
    const axl = Math.hypot(axis[0], axis[1], axis[2]) || 1;
    const ex = [axis[0] / axl, axis[1] / axl, axis[2] / axl];
    // local lateral axes: z stays world up where possible, y completes a right-handed frame
    let ez = [0, 0, 1];
    if (Math.abs(ex[2]) > 0.9) ez = [0, 1, 0];
    let ey = V.cross(ez, ex); const eyl = Math.hypot(ey[0], ey[1], ey[2]) || 1; ey = ey.map((q) => q / eyl);
    ez = V.cross(ex, ey);
    const W = (x, y, z) => [pos[0] + ex[0] * x + ey[0] * y + ez[0] * z,
                            pos[1] + ex[1] * x + ey[1] * y + ez[1] * z,
                            pos[2] + ex[2] * x + ey[2] * y + ez[2] * z];
    const half = env.half || [120, 60, 60], cen = env.center || [88.5, 0, 0];
    const availR = Math.min(half[1], half[2]) || 60;
    const availX = (cen[0] - pos[0]) + half[0];
    const REFL = (input.limits && +input.limits.reflectivity) || 0.9;
    let f = Math.max(12, Math.min(50, +s.f || 26));
    let R = Math.max(8, Math.min(40, +s.R || 15));
    let e = Math.max(0.2, Math.min(0.95, +s.e || 0.8));
    let rim = Math.min(+s.rim || 24.5, R / Math.sqrt(1 - e * e) * 0.999);
    const lensR = Math.min(+s.lensR || 20, availR - 2);
    // shrink the whole train if the housing cannot hold the nominal aperture / length
    const L0 = 2 * R * e / (1 - e * e), lensEnd0 = L0 + f + 6;
    let sc = Math.min(1, (availR - 2) / Math.max(rim, lensR), (availX - 3) / lensEnd0);
    const keep = +((env.keepOut) || 0);
    while (sc * R / (1 + e) < keep + 0.2) sc *= 0.97;
    f *= sc; R *= sc; rim *= sc;
    const L = 2 * R * e / (1 - e * e);
    const zv = -R / (1 + e);
    const n = 1.49, t = 1.2 * sc;
    const lr = Math.max(4, lensR * sc);
    const Rc = (n - 1) * f, kc = -n * n;
    const sagF = Geo.conicSag(Rc, kc, lr);
    const O = W(0, 0, 0);
    const surfaces = [];
    surfaces.push({
      type: 'rev', id: 'bowl', O, W: ex,
      seg: { kind: 'conic', zv, R, k: -e * e, r0: 0, r1: rim },
      front: -1, optics: { interaction: 'reflect', reflectivity: REFL },
    });
    // cut-off shield: a staircase of absorbing plane patches on the lens front focal plane.
    // Each patch covers z below its local edge, so the focal spot is cut by a line in v.
    const edge = f * Math.tan((+s.edgeDeg || 0.42) * Math.PI / 180) + 0.02 * sc;
    const DEG = Math.PI / 180, VEDGE = -0.4;
    // auxiliary facets near the focal plane (demagnified source image) and the shield openings they image into.
    // Above-cut-off light cannot come from the focal plane through the shield; it needs an opening plus a facet
    // that images the bulb into that opening.  Below-cut-off points need no opening.
    const AUX = (s.auxOn === false) ? [] : [
      { id: 'auxFgR', H: 20.0, V: -4.0, a: 5.0, pz: 0, px: 0.525 },
      { id: 'auxFgL', H: -20.0, V: -4.0, a: 5.0, pz: 0, px: 0.525 },
      { id: 'auxMidR', H: 12.0, V: -2.0, a: 4.5, pz: 12, px: 0.45 },
      { id: 'auxMidL', H: -12.0, V: -2.0, a: 4.5, pz: 12, px: 0.45 },
    ];
    for (const q of AUX) {
      q.yh = -f * Math.tan(q.H * DEG); q.zh = edge - (q.V - VEDGE) * f * DEG;
      // facet position: outside the bulb cap's shadow and off the main converging cone; its image at x=L sets the angle
      q.Px = (q.px || 0.45) * L; q.k = 1 + (L - q.Px) / f;
      q.Py = q.yh * q.k; q.Pz = q.pz ? q.pz * sc : q.zh * q.k;
    }
    const holes = [];
    if (s.slotOn !== false) {
      const slotW = (h0, h1) => [f * Math.tan(h0 * DEG), f * Math.tan(h1 * DEG)];  // world y: right = +y for this lens
      for (const q of [{ V: 0.5, hh: 0.011, H0: 0.5, H1: 3.5 }, { V: 1.5, hh: 0.045, H0: 0.5, H1: 3.5 }, { V: 2.0, hh: 0.03, H0: -5, H1: -3 }, { V: 4.0, hh: 0.05, H0: 7, H1: 9 }, { V: 4.0, hh: 0.05, H0: -9, H1: -7 }]) {
        const [y0, y1] = slotW(q.H0, q.H1);
        const zc = edge - (q.V - VEDGE) * f * DEG;
        holes.push({ y0: Math.min(y0, y1), y1: Math.max(y0, y1), z0: zc - q.hh, z1: zc + q.hh });
      }
    }
    const wallR = Math.min(availR - 1, Math.max(rim + 2.5, lr + 4, 26));
    const zLow = -Math.min(wallR + 2, availR - 1);
    const yMax = lr + 2, hbin = 1 * DEG;
    let id = 0;
    for (let H = -Math.atan(yMax / f); H < Math.atan(yMax / f) - 1e-9; H += hbin) {
      const H1 = Math.min(H + hbin, Math.atan(yMax / f));
      const y0 = f * Math.tan(H), y1 = f * Math.tan(H1);
      const ya = Math.min(y0, y1) - 0.02, yb = Math.max(y0, y1) + 0.02;
      // blocked interval(s) in z for this y column, after subtracting the openings
      let segs = [[zLow, edge]];
      for (const h of holes) {
        if (h.y1 <= ya || h.y0 >= yb) continue;
        const next = [];
        for (const [a, b] of segs) {
          if (h.z1 <= a || h.z0 >= b) { next.push([a, b]); continue; }
          if (h.z0 > a) next.push([a, h.z0]);
          if (h.z1 < b) next.push([h.z1, b]);
        }
        segs = next;
      }
      for (const [za, zb] of segs) if (zb - za > 1e-6) surfaces.push({
        type: 'plane', id: 'shield' + (id++), P: W(L, 0, 0), n: ex, ref: ez,
        clip: { kind: 'poly', pts3: [W(L, ya, za), W(L, yb, za), W(L, yb, zb), W(L, ya, zb)] },
        optics: { interaction: 'absorb' },
      });
    }
    for (const q of (s.auxOn ? AUX : [])) {
      const P = W(q.Px, q.Py, q.Pz), Z = W(L, q.yh, q.zh);
      const sv = V.norm(V.sub(O, P)), av = V.norm(V.sub(Z, P));
      let n = V.add(sv, av); const nl = V.len(n); if (!(nl > 1e-9)) continue; n = V.mul(n, 1 / nl);
      let e1 = V.cross(n, ez); if (V.len(e1) < 1e-6) e1 = V.cross(n, ey); e1 = V.norm(e1);
      const e2 = V.norm(V.cross(n, e1)), a = q.a * sc;
      surfaces.push({
        type: 'facet', id: q.id, P, S0: O, Z, di: V.dist(P, Z), clip: { kind: 'poly', pts3: [
          V.add(P, V.add(V.mul(e1, -a), V.mul(e2, -a))), V.add(P, V.add(V.mul(e1, a), V.mul(e2, -a))),
          V.add(P, V.add(V.mul(e1, a), V.mul(e2, a))), V.add(P, V.add(V.mul(e1, -a), V.mul(e2, a))) ] },
        optics: { interaction: 'reflect', reflectivity: REFL, twoSided: true },
      });
    }
    surfaces.push({
      type: 'lens', id: 'lens', O: W(L, 0, 0), W: ex, r: lr,
      front: { z: f, R: Rc, k: kc }, back: { z: f + sagF + t }, ior: n, fresnelT: 1,
    });
    // opaque housing: a cylindrical wall around the train and an annular front baffle around the lens.
    // Without it the isotropic bulb lights the whole far field and the sky/glare terms see direct stray.
    const xBack = zv - 2, xFront = L + f + sagF + t + 0.4;
    surfaces.push({ type: 'rev', id: 'housing', O, W: ex, seg: { kind: 'line', z0: xBack, z1: xFront, r0: wallR, r1: wallR }, front: 1, optics: { interaction: 'absorb' } });
    surfaces.push({ type: 'rev', id: 'baffle', O, W: ex, seg: { kind: 'line', z0: xFront, z1: xFront, r0: lr + 0.2, r1: wallR }, front: 1, optics: { interaction: 'absorb' } });
    return {
      surfaces,
      intent: [],
      notes: 'bowl e=' + e.toFixed(3) + ' R=' + R.toFixed(2) + ' rim=' + rim.toFixed(2) + '; lens f=' + f.toFixed(2) + ' r=' + lr.toFixed(2) + '; scale=' + sc.toFixed(3),
    };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
