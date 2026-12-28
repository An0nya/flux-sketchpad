/* Flux headlamp bench: dsv41flash-proj12-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-proj12-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Projector low beam: ellipsoid bowl + focal shield + aspheric Fourier lens + rear fill facets.
   Geometry is scaled from the envelope so it survives housing/bulb changes. */
RF.Solvers.register({
  id: 'proj-lb', name: 'Projector low beam', version: '1.0', modes: ['paint', 'stamps'],
  settings: [
    { key: 'fill', label: 'Rear fill facets', type: 'range', min: 0, max: 9, step: 1, default: 9 },
  ],
  solve(input, s, tools) {
    const V = RF.V, D2R = Math.PI / 180;
    const S = (input.source && input.source.pos) || [0, 0, 0];
    const env = input.envelope || { center: [0, 0, 0], half: [100, 50, 50] };
    const refl = input.limits && input.limits.reflectivity != null ? input.limits.reflectivity : 0.9;
    const xmax = env.center[0] + env.half[0] - S[0], xmin = env.center[0] - env.half[0] - S[0];
    const rad = Math.min(env.half[1], env.half[2]);
    let f = Math.min(0.192 * xmax, 0.72 * rad, 42);
    f = Math.max(16, f);
    const m = Math.min(0.75 * f, 0.95 * Math.abs(xmin));
    const c = Math.min(1.5 * f, 0.9 * (xmax - 1.45 * f) / 2);
    const zs = 2 * c, zl = zs + f;
    const rim = m * (2 - m / (m + c));
    const r1 = Math.max(8, Math.min(1.375 * f, 1.1 * rim, 0.92 * rad));
    const rl = Math.max(4, 0.625 * f);
    const n = 1.49;
    const out = []; let shN = 0;

    // reflector bowl: source at first focus, shield at second focus
    {
      const a = m + c, b2 = a * a - c * c, b = Math.sqrt(b2);
      out.push({ type: 'rev', id: 'bowl', O: [S[0], S[1], S[2]], W: [1, 0, 0],
        seg: { kind: 'conic', zv: -m, R: b2 / a, k: -c * c / (a * a), r0: Math.min(0.2 * f, 7), r1 },
        front: -1, optics: { interaction: 'reflect', reflectivity: refl } });
    }
    // aspheric Fourier lens at zs+f; hyperbolic front collimates a point at distance f
    {
      const R = (n - 1) * f, k = -n * n, cc = 1 / R;
      const sag = cc * rl * rl / (1 + Math.sqrt(1 - (1 + k) * cc * cc * rl * rl));
      out.push({ type: 'lens', id: 'lens', O: [S[0] + zl, S[1], S[2]], W: [1, 0, 0], r: rl,
        front: { z: 0, R, k }, back: { z: sag + 2.5 }, ior: n, ref: [0, 0, 1] });
    }
    // patterned shield at the focal plane (all coordinates relative to S, x = zs)
    const rectAbs = (y0, z0, hy, hz) => ({ type: 'plane', id: 'sh' + (shN++), P: [S[0] + zs, S[1] + y0, S[2] + z0],
      n: [-1, 0, 0], clip: { kind: 'rect', hx: hz, hy, ref: [0, 0, 1] }, optics: { interaction: 'absorb' } });
    {
      const feats = [];
      const add = (v, h, sz) => feats.push({ y0: h * f * D2R, z0: -v * f * D2R, hy: sz * f * D2R, hz: sz * f * D2R });
      add(4, -8, 0.30); add(4, 8, 0.30); add(2, -4, 0.30); add(0, -8, 0.30);
      // thin horizontal bands for the 1.5U / 0.5U minima, h = 0.5..3.5
      feats.push({ y0: 2 * f * D2R, z0: -1.5 * f * D2R, hy: 1.5 * f * D2R, hz: 0.06 * f * D2R });
      feats.push({ y0: 2 * f * D2R, z0: -0.5 * f * D2R, hy: 1.5 * f * D2R, hz: 0.03 * f * D2R });
      const zlo = 0.025 * f, zhi = 0.075 * f, ylim = Math.max(0.65 * rad, 0.5 * r1), zlim = ylim;
      const fs = feats.slice().sort((a, b) => (a.z0 - a.hz) - (b.z0 - b.hz));
      let z = -zlim;
      for (const q of fs) {
        const a = Math.max(z, q.z0 - q.hz), b = Math.min(zlo, q.z0 + q.hz);
        if (a > z) out.push(rectAbs(0, (z + a) / 2, ylim, (a - z) / 2));
        if (b > a) {
          const lo = q.y0 - q.hy, hi = q.y0 + q.hy;
          if (lo > -ylim) out.push(rectAbs((-ylim + lo) / 2, (a + b) / 2, (lo + ylim) / 2, (b - a) / 2));
          if (hi < ylim) out.push(rectAbs((hi + ylim) / 2, (a + b) / 2, (ylim - hi) / 2, (b - a) / 2));
        }
        z = Math.max(z, b);
      }
      if (z < zlo) out.push(rectAbs(0, (z + zlo) / 2, ylim, (zlo - z) / 2));
      out.push(rectAbs(0, (zhi + zlim) / 2, ylim, (zlim - zhi) / 2));
    }
    // rear fill facets: direct wide beams, unaffected by the bulb cap
    const aims = [[12, -2.5], [-12, -2.5], [15, -3], [-15, -3], [20, -5], [-20, -5], [4, -1.3], [1.3, -0.6], [12, -2]];
    const want = Math.max(0, Math.min(aims.length, (input.limits && input.limits.maxFacets ? input.limits.maxFacets : 10) - 1, s && s.fill != null ? s.fill : 9));
    const conv = (input.spec && input.spec.conv) || 'A';
    for (let i = 0; i < want; i++) {
      const [h, v] = aims[i], phi = i * 2 * Math.PI / aims.length;
      const fz = Math.min(0.55 * f, Math.abs(xmin) - 0.20 * f - 0.6);
      const P = [S[0] - fz, S[1] + 0.35 * f * Math.cos(phi), S[2] + 0.35 * f * Math.sin(phi)];
      const d = RF.FarField.dirOf(h, v, conv);
      const Z = [S[0] + d[0] * 10000, S[1] + d[1] * 10000, S[2] + d[2] * 10000];
      out.push({ type: 'facet', id: 'fill' + i, P, S0: [S[0], S[1], S[2]], Z, di: Infinity,
        flat: false, clip: { kind: 'disc', r: 0.125 * f, ref: [0, 0, 1] },
        optics: { interaction: 'reflect', reflectivity: refl } });
    }
    tools.progress(1);
    return { surfaces: out, needs: { bounces: 3 },
      notes: ['f=' + f.toFixed(1) + ' mm, bowl m=' + m.toFixed(1) + ' c=' + c.toFixed(1) + ', lens z=' + zl.toFixed(1) + ' r=' + rl.toFixed(1) + ', ' + (out.length) + ' surfaces'] };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
