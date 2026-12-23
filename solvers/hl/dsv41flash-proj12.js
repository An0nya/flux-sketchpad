/* Flux headlamp bench: dsv41flash-proj12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-proj12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Projector low-beam solver: elliptical bowl -> cut-off shield (partly transmitting) -> aspheric
 * projector lens -> weak cylindrical spreader.  All dimensions are mm; x is the optical axis.
 * The shield is a flat plane with a polygonal aperture; its transmission bands trim the sign
 * points without a grey filter across the whole beam. */
RF.Solvers.register({
  id: 'proj-lb', name: 'Projector LB', version: '0.2', modes: ['paint'],
  settings: [
    { key: 'xs', label: 'bowl focus x', type: 'number', default: 80, min: 40, max: 120 },
    { key: 'e', label: 'bowl eccentricity', type: 'number', default: 0.7, min: 0.55, max: 0.9, step: 0.01 },
    { key: 'fl', label: 'lens focal length', type: 'number', default: 24, min: 14, max: 40 },
    { key: 'edge', label: 'shield edge z', type: 'number', default: 0.8, min: -1, max: 2, step: 0.01 },
    { key: 'delta', label: 'shield before focus', type: 'number', default: 2, min: 0, max: 8, step: 0.5 },
    { key: 'spread', label: 'spreader focal length', type: 'number', default: -40, min: -200, max: -20 },
    { key: 'tl', label: 'left inner T', type: 'number', default: 0.004, min: 0, max: 1, step: 0.001 },
    { key: 'tm', label: 'left mid T', type: 'number', default: 0.009, min: 0, max: 1, step: 0.001 },
    { key: 'tf', label: 'left outer T', type: 'number', default: 0.025, min: 0, max: 1, step: 0.001 },
    { key: 'tr', label: 'right inner T', type: 'number', default: 0.03, min: 0, max: 1, step: 0.001 }
      ],
  solve(input, s, tools) {
    const n = 1.49;
    const src = input.source || {};
    const env = input.envelope || {};
    const c = (env.center || [0, 0, 0]).slice(), h = (env.half || [100, 50, 50]).slice();
    const rad = Math.max(20, Math.min(h[1], h[2]));
    const maxX = c[0] + h[0], minX = c[0] - h[0];
    const sx = (src.pos && src.pos[0]) || 0, sy = (src.pos && src.pos[1]) || 0, sz = (src.pos && src.pos[2]) || 0;
    const sr = src.radius || 0.7, sl = src.length || 5;
    const fl = s.fl;
    const e = s.e;
    const xs = Math.min(s.xs, maxX - (fl + 40));
    const R = xs * (1 - e * e) / (2 * e), xv = -R / (1 + e), b = R / Math.sqrt(1 - e * e);
    const conic = (R0, k, r) => { const q = 1 - (1 + k) * r * r / (R0 * R0); return q < 0 ? NaN : (R0 - Math.sqrt(q) * R0) / (1 + k); };
    const rlens = Math.max(8, Math.min(30, 0.55 * rad));
    const Rl = (n - 1) * fl, t = conic(Rl, -n * n, rlens) + 2;
    const lensX = sx + xs + fl;
    const xsh = sx + xs - s.delta;
    const hw = Math.max(6, 0.5 * rad), zlo = -Math.max(8, 0.5 * rad);
    const out = [];
    out.push({ type: 'rev', id: 'bowl', group: 'A', O: [sx + xv, sy, sz], W: [1, 0, 0],
      seg: { kind: 'conic', zv: 0, R, k: -e * e, r0: Math.max(0.8, sr * 1.2), r1: b * 0.995 }, front: -1,
      optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity } });
    // shield aperture: piecewise transmission bands, each a flat clipping plane at xsh
    const yOf = (deg) => Math.max(-hw, Math.min(hw, fl * Math.tan(deg * Math.PI / 180)));
    const ye = [-90, -15, -10, -6, -4.1, 0, 3.5, 6, 9, 15, 90].map(yOf);
    const Ts = [0.05, 0.05, s.tf, s.tm, s.tl, s.tr, s.tr, 0.04, 0.05, 0.05];
    for (let i = 0; i + 1 < ye.length; i++) {
      const y0 = ye[i], y1 = ye[i + 1]; if (!(y1 > y0 + 1e-6)) continue;
      const zt = s.edge, pts = [[xsh, sy + y0, sz + zt], [xsh, sy + y1, sz + zt], [xsh, sy + y1, sz + zlo], [xsh, sy + y0, sz + zlo]];
      out.push({ type: 'plane', id: 'shield' + i, group: 'M', P: [xsh, sy, sz], n: [-1, 0, 0],
        clip: { kind: 'poly', pts3: pts },
        optics: { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: Ts[i], twoSided: true } });
    }
    out.push({ type: 'lens', id: 'lens', O: [lensX, sy, sz], W: [1, 0, 0], r: rlens,
      front: { z: 0, R: Rl, k: -n * n }, back: { z: t }, ior: n });
    let xEnd = lensX + t;
    if (s.spread) {
      const rs = Math.max(6, Math.min(16, 0.55 * rlens)), cx = 1 / ((n - 1) * s.spread), ts = Math.abs(0.5 * cx * rs * rs) + 3;
      xEnd = lensX + t + 3 + ts;
      out.push({ type: 'lens', id: 'spread', O: [lensX + t + 3, sy, sz], W: [1, 0, 0], ref: [0, 1, 0], r: rs,
        front: { z: 0, curv: [cx, 0, 0] }, back: { z: ts }, ior: n });
    }
    return { surfaces: out.concat((input.fixed || []).map((x) => Object.assign({}, x))), needs: { bounces: 6 },
      notes: ['projector bowl e=' + e + ', f=' + fl + ', shield T bands, spreader ' + s.spread + ' mm'] };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
