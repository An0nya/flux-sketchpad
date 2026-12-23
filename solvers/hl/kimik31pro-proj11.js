/* Flux headlamp bench: kimik31pro-proj11's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-kimik31pro-proj11--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Flux halogen projector solver.  One ellipsoidal bowl, focal shield, closed asphere. */
(function () {
  'use strict';

  function design(input, p) {
    const V = RF.V, S = input.source.pos.slice();
    const e = input.envelope, x0 = e.center[0] - e.half[0], x1 = e.center[0] + e.half[0];
    const Renv = Math.min(e.half[1], e.half[2]);
    const scale = Math.max(0.1, Math.min((x1 - x0) / 240, Renv / 60));
    const rim = Math.min(p.rim * scale, Renv - 0.5);
    const f2 = p.f2 * scale;
    const c = f2 / 2;
    const a = p.a * scale;
    const b2 = a * a - c * c;
    const k = -c * c / (a * a);
    const R = b2 / a;
    const zv = c - a;
    const mirror = {
      type: 'rev', id: 'bowl', O: S, W: [1, 0, 0], front: -1,
      seg: { kind: 'conic', zv, R, k, r0: p.r0 * scale, r1: Math.min(rim, Math.sqrt(b2) * 0.995) },
      optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false }
    };
    const n = p.ior, f = p.focal * scale, LR = (n - 1) * f, LK = -n * n;
    const lensX = f2 + f;
    const sag = RF.Geo.conicSag(LR, LK, rim);
    const lens = {
      type: 'lens', id: 'projection', O: S, W: [1, 0, 0], ref: [0, 0, 1], r: rim,
      front: { z: lensX, R: LR, k: LK }, back: { z: lensX + sag + p.edge * scale + 0.5 * Math.max(0, -p.vCurv / scale, -p.hCurv / scale) * rim * rim, curv: [p.vCurv / scale, p.hCurv / scale, 0] },
      ior: n, fresnelT: p.fresnelT
    };
    // Focal-plane upper/lower half shield.  The rectangle is deliberately larger than the converging bundle.
    const shY = Math.min(rim * 1.1, (Renv - 0.6) / Math.SQRT2), shZ = shY;
    const zedge = p.shieldZ * scale;
    const za = p.shieldUp ? zedge : -shZ, zb = p.shieldUp ? shZ : zedge;
    const sx = p.shieldX * scale;
    const pts = [[f2 + sx, -shY, za], [f2 + sx, shY, za], [f2 + sx, shY, zb], [f2 + sx, -shY, zb]]
      .map(q => V.add(S, q));
    const shieldOptics = p.shieldT > 0 ? { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: p.shieldT, twoSided: true } : { interaction: 'absorb', reflectivity: 0, twoSided: true };
    const shield = { type: 'plane', id: 'cutoff', P: V.add(S, [f2 + sx, 0, (za + zb) / 2]), n: [1, 0, 0], clip: { kind: 'poly', pts3: pts }, optics: shieldOptics };
    const surfaces = [mirror, shield, lens];
    if (p.baffle) {
      const bx = 70 * scale, by = 30 * scale, z0 = 12 * scale, z1 = 50 * scale;
      const bp = [[bx, -by, z0], [bx, by, z0], [bx, by, z1], [bx, -by, z1]].map(q => V.add(S, q));
      surfaces.push({ type: 'plane', id: 'high-stray-baffle', P: V.add(S, [bx, 0, (z0 + z1) / 2]), n: [1, 0, 0], clip: { kind: 'poly', pts3: bp }, optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } });
      if (p.lowBaffle) {
        const lo = p.lowBaffleZ0 * scale, hi = p.lowBaffleZ1 * scale;
        const lp = [[bx, -by, lo], [bx, by, lo], [bx, by, hi], [bx, -by, hi]].map(q => V.add(S, q));
        surfaces.push({ type: 'plane', id: 'horizon-baffle', P: V.add(S, [bx, 0, (lo + hi) / 2]), n: [1, 0, 0], clip: { kind: 'poly', pts3: lp }, optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } });
      }
    }
    if (p.aux) {
      // Small outward-looking patches sit outside the bowl's collection solid angle.  Their beams
      // walk away from the lens silhouette, so they need no extra refracting interaction.
      const jobs = [
        ['sign4L', -8, 4, 3.2, 25, 0], ['sign4R', 8, 4, 3.2, 25, 0],
        ['sign2L', -4, 2, 3.2, 5, 0], ['sign15R', 2, 1.5, 3.2, 5, 0],
        ['wide20L', -20, -4, 4.5, 15, 0], ['wide20R', 20, -4, 4.5, 15, 0]
      ];
      if (p.extraAux) jobs.push(['sign05R', 2, 0.5, 3.2, 10, 10], ['wide15L', -15, -2, 3.6, 15, 10], ['wide15R', 15, -2, 3.6, 15, 10]);
      jobs.splice(Math.max(0, (input.limits.maxFacets || 1) - 1));
      for (const [id, h0, v0, rad, zz, xx] of jobs) {
        const yy = -Math.sign(h0) * 41.4 * scale;
        const h = h0 - (id.startsWith('wide15') ? Math.sign(h0) * p.wide15HIn : id.startsWith('wide') ? Math.sign(h0) * p.wideHIn : 0) + (id === 'sign2L' ? p.sign2H : id === 'wide20R' ? p.wide20RH : 0);
        const v = v0 + (id === 'sign2L' ? p.sign2V : id === 'sign15R' ? p.sign15V : id === 'wide20R' ? p.wide20RV : id.startsWith('wide') ? p.wideV : 0);
        const rs = scale * rad * p.auxScale * (id === 'sign15R' ? p.sign15Scale : id === 'sign2L' ? p.sign2Scale : id === 'sign05R' ? p.sign05Scale : id.startsWith('sign4') ? p.sign4Scale : id.startsWith('wide15') ? p.wide15Scale : id.startsWith('wide') ? p.wideScale : 1);
        const P = V.add(S, [(15 + (p.auxX || 0) + xx + (id.startsWith('wide20') ? p.wide20X : 0)) * scale, yy, zz * scale]);
        const d = RF.FarField.dirOf(h + (p.auxH || 0), v + (p.auxV || 0), input.spec.conv);
        const di = id.startsWith('wide15') ? p.wide15Di : p.auxDi;
        const facet = { type: 'facet', id: 'aux-' + id, P, S0: S, Z: V.add(P, V.mul(d, 1000)), flat: !(di > 0), di: di > 0 ? di : null,
          clip: { kind: 'disc', r: rs }, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false } };
        if (id.startsWith('wide15') && p.wide15Anam > 0) {
          const right = V.norm(V.sub([0, -1, 0], V.mul(d, V.dot([0, -1, 0], d))));
          facet.flat = false; facet.vg = [1 / p.wide15Anam, 0]; facet.ax = right;
        }
        surfaces.push(facet);
      }
    }
    return { surfaces, needs: { bounces: 3 }, notes: ['scale=' + scale.toFixed(4) + '; ellipsoid f2=' + f2 + ' a=' + a + ' lens f=' + f + ' rim=' + rim + '; filament=' + input.source.length + 'x' + (2 * input.source.radius) + ' mm, ' + input.source.power + ' lm'] };
  }

  const settings = [
    { key: 'f2', label: 'Second focus (mm)', type: 'number', min: 20, max: 200, step: 1, default: 65 },
    { key: 'a', label: 'Ellipsoid semi-major axis (mm)', type: 'number', min: 20, max: 150, step: 1, default: 48 },
    { key: 'rim', label: 'Aperture radius (mm)', type: 'number', min: 10, max: 85, step: 0.5, default: 42 },
    { key: 'r0', label: 'Bowl inner radius (mm)', type: 'number', min: 0, max: 20, step: 0.5, default: 5.5 },
    { key: 'focal', label: 'Lens focal length (mm)', type: 'number', min: 15, max: 120, step: 1, default: 42 },
    { key: 'edge', label: 'Lens edge thickness (mm)', type: 'number', min: 0, max: 10, step: 0.1, default: 1 },
    { key: 'hCurv', label: 'Exit horizontal curvature (1/mm)', type: 'number', min: -0.03, max: 0.03, step: 0.001, default: 0.015 },
    { key: 'vCurv', label: 'Exit vertical curvature (1/mm)', type: 'number', min: -0.03, max: 0.03, step: 0.001, default: 0 },
    { key: 'ior', label: 'Lens index', type: 'number', min: 1.3, max: 2, step: 0.01, default: 1.49 },
    { key: 'fresnelT', label: 'Transmission per lens face', type: 'number', min: 0.5, max: 1, step: 0.01, default: 0.96 },
    { key: 'shieldUp', label: 'Shield upper half', type: 'checkbox', default: false },
    { key: 'shieldZ', label: 'Shield edge height (mm)', type: 'number', min: -10, max: 10, step: 0.1, default: 0.625 },
    { key: 'shieldX', label: 'Shield axial offset (mm)', type: 'number', min: -15, max: 15, step: 0.1, default: 0 },
    { key: 'shieldT', label: 'Blocked-half transmission', type: 'number', min: 0, max: 0.2, step: 0.001, default: 0 },
    { key: 'adaptive', label: 'Adapt optics to housing and filament', type: 'checkbox', default: true },
    { key: 'aux', label: 'Auxiliary sign / shoulder patches', type: 'checkbox', default: true },
    { key: 'baffle', label: 'High stray-light baffle', type: 'checkbox', default: true },
    { key: 'lowBaffle', label: 'Central horizon baffle', type: 'checkbox', default: false },
    { key: 'lowBaffleZ0', label: 'Horizon baffle lower edge (mm)', type: 'number', min: -3, max: 5, step: 0.1, default: 0.3 },
    { key: 'lowBaffleZ1', label: 'Horizon baffle upper edge (mm)', type: 'number', min: -2, max: 6, step: 0.1, default: 2 },
    { key: 'auxScale', label: 'Auxiliary patch scale', type: 'number', min: 0.1, max: 2, step: 0.1, default: 2 },
    { key: 'auxDi', label: 'Auxiliary image distance (0 = flat)', type: 'number', min: 0, max: 1e308, step: 100, default: 1e308 },
    { key: 'sign15Scale', label: '1.5U patch extra scale', type: 'number', min: 0.5, max: 3, step: 0.1, default: 1 },
    { key: 'sign4Scale', label: '4U patches extra scale', type: 'number', min: 0.2, max: 2, step: 0.1, default: 0.5 },
    { key: 'sign2Scale', label: '2U patch extra scale', type: 'number', min: 0.2, max: 2, step: 0.1, default: 0.75 },
    { key: 'sign2V', label: '2U patch vertical offset (deg)', type: 'number', min: -2, max: 2, step: 0.1, default: 0 },
    { key: 'sign2H', label: '2U patch horizontal offset (deg)', type: 'number', min: -4, max: 2, step: 0.25, default: -1 },
    { key: 'extraAux', label: 'Dedicated 0.5U and 15-degree patches', type: 'checkbox', default: true },
    { key: 'sign05Scale', label: '0.5U patch extra scale', type: 'number', min: 0.2, max: 2, step: 0.1, default: 1 },
    { key: 'wide15Scale', label: '15-degree patches extra scale', type: 'number', min: 0.2, max: 2, step: 0.1, default: 1.8 },
    { key: 'wide15HIn', label: '15-degree aim inward offset (deg)', type: 'number', min: -3, max: 3, step: 0.25, default: 0 },
    { key: 'wide15Di', label: '15-degree image distance (mm)', type: 'number', min: 50, max: 1e308, step: 50, default: 1e308 },
    { key: 'wide15Anam', label: '15-degree horizontal focus distance (0 = off)', type: 'number', min: 0, max: 2000, step: 50, default: 0 },
    { key: 'sign15V', label: '1.5U patch vertical offset (deg)', type: 'number', min: -2, max: 2, step: 0.1, default: 0 },
    { key: 'wideScale', label: 'Wide patch extra scale', type: 'number', min: 0.5, max: 2, step: 0.1, default: 0.7 },
    { key: 'wideHIn', label: 'Wide aim inward offset (deg)', type: 'number', min: -5, max: 5, step: 0.5, default: 0 },
    { key: 'wideV', label: 'Wide vertical aim offset (deg)', type: 'number', min: -3, max: 3, step: 0.5, default: 0 },
    { key: 'wide20RH', label: 'Right 20-degree horizontal aim trim', type: 'number', min: -4, max: 4, step: 0.5, default: 0 },
    { key: 'wide20RV', label: 'Right 20-degree vertical aim trim', type: 'number', min: -3, max: 3, step: 0.5, default: 0 },
    { key: 'wide20X', label: '20-degree patches axial separation (mm)', type: 'number', min: 0, max: 35, step: 5, default: 0 },
    { key: 'auxX', label: 'Auxiliary axial offset (mm)', type: 'number', min: -10, max: 40, step: 1, default: 30 },
    { key: 'auxH', label: 'Auxiliary horizontal aim offset (deg)', type: 'number', min: -5, max: 5, step: 0.25, default: 0 },
    { key: 'auxV', label: 'Auxiliary vertical aim offset (deg)', type: 'number', min: -5, max: 5, step: 0.25, default: 0 }
  ];

  RF.Solvers.register({
    id: 'halogen-projector-k31', name: 'Halogen projector K31', version: '0.3',
    modes: ['spec'], settings,
    solve(input, settings) {
      const p = Object.assign({}, settings), e = input.envelope;
      const scale = Math.max(0.1, Math.min((2 * e.half[0]) / 240, Math.min(e.half[1], e.half[2]) / 60));
      const ax = input.source.axis || [1, 0, 0], al = Math.hypot(ax[0], ax[1], ax[2]) || 1;
      const transverse = Math.abs(ax[0]) / al < 0.9;
      if (p.adaptive) {
        const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
        if (transverse) {
          if (scale < 0.8) {
            if (input.source.obscuration) Object.assign(p, { hCurv: 0.016, vCurv: -0.0005, shieldZ: 0.8, sign15Scale: 3, wide15Scale: 2, sign2Scale: 1.2, sign05Scale: 1.3, wide20X: 25, wide15Anam: 0 });
            else Object.assign(p, { hCurv: 0.02, vCurv: -0.001, shieldZ: 1.2, wideScale: 1, wide15Scale: 2, wide20X: 25, wide15Anam: 0 });
          } else Object.assign(p, { hCurv: 0.02, vCurv: -0.001, shieldZ: 1, wideScale: 1, wide15Scale: 2, wide15Anam: 0 });
        } else {
          const t = clamp((scale - 2 / 3) * 3), big = clamp((scale - 1) / 0.25), boost = 1 - t;
          p.hCurv = 0.0115 + 0.0035 * t + 0.003 * big;
          p.vCurv = 0;
          p.shieldZ = 0.5 + 0.125 * t + 0.025 * big;
          p.sign2Scale = 0.75 + 0.75 * boost;
          p.sign15Scale = p.sign05Scale = 1 + 0.3 * boost;
          p.sign2H = -1 - boost;
          p.wideScale = big > 0 ? 1 : scale < 0.999 ? 1.2 : 1;
          p.wide15Scale = 2;
          p.wide15Anam = scale < 0.8 ? 200 : scale < 0.999 ? 400 : 0;
          if (input.source.obscuration && scale < 1.1) Object.assign(p, { hCurv: 0.012, shieldZ: 0.6, sign2Scale: 1.2, sign15Scale: 1.3, sign05Scale: 1.2, sign2H: -1 });
          if (input.source.power > 2000 && scale < 0.9) Object.assign(p, { hCurv: 0.015, shieldZ: 0.625, sign2Scale: 0.75, sign15Scale: 1, sign05Scale: 1, sign2H: -1, wideScale: 0.7, wide15Scale: 1.8, wide15Anam: 0 });
        }
      }
      return design(input, p);
    }
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
