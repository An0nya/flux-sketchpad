/* Flux headlamp bench: dsv41flash-proj12-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-proj12-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// Halogen projector low-beam solver, v2 (rev bowl + faceted outer ring + shield + aspheric/cylindrical lenses)
RF.Solvers.register({
  id: 'proj-halogen-v1', name: 'Halogen projector low beam', version: '2.0', modes: ['paint'],
  settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
  solve(input, s, tools) {
    const src = input.source, env = input.envelope, D2R = Math.PI / 180, n = 1.49, keep = env.keepOut || 0;
    const back = env.center[0] - env.half[0], front = env.center[0] + env.half[0], depth = front - back;
    const Rmax = Math.min(env.half[1], env.half[2]);
    const dBack = src.pos[0] - back;
    const vx = back + Math.max(0.8, Math.min(2.0, dBack - keep - 1));
    const f1 = src.pos[0] - vx;
    let D2 = Math.min(0.38 * depth, 0.62 * (front - vx)); D2 = Math.max(D2, f1 * 1.35);
    const Fd = Math.max(1, D2 - f1);
    const ecc = (D2 - f1) / (D2 + f1), kc = -ecc * ecc, Rc = f1 * (1 + kc) / (1 - ecc);
    const z0 = 0.018 * Math.min(0.55 * (front - vx - f1), 0.24 * depth);
    const th = Math.asin(Math.max(-0.08, Math.min(0.08, z0 / Fd)));
    const Wr = [Math.cos(th), 0, Math.sin(th)], Fx = Fd * Math.cos(th), Fz = Fd * Math.sin(th);
    let f = Math.max(12, Math.min(0.55 * (front - Fx), 0.24 * depth));
    const aL = Math.min(0.99 * Rmax, 1.35 * f * Math.tan(38 * D2R));
    const Rl = (n - 1) * f, kl = -n * n;
    const sag = (R, k, r) => { const c = 1 / R, q = 1 - (1 + k) * c * c * r * r; return q < 0 ? Infinity : c * r * r / (1 + Math.sqrt(q)); };
    let t = sag(Rl, kl, aL) + Math.max(1.2, 0.03 * f);
    for (let it = 0; it < 24 && Fx + f + t > front - 1; it++) { f *= 0.94; const R2 = (n - 1) * f; t = sag(R2, kl, aL) + Math.max(1.2, 0.03 * f); }
    const Lx = Fx + f;
    const rMaxConic = 0.985 * Math.abs(Rc) / Math.sqrt(1 + kc);
    const rAll = Math.max(2, Math.min(0.92 * Rmax, rMaxConic, (aL * (Fx - vx) / Math.max(1e-6, f)) * 0.95));
    const surf = [];
    const conicX = (r) => -f1 + (Rc / (1 + kc)) * (1 - Math.sqrt(Math.max(0, 1 - (1 + kc) * (r / Rc) ** 2)));
    // central rev: inner 72% of the available radius
    const rRev = 0.72 * rAll;
    surf.push({ type: 'rev', id: 'refl', O: [0,0,0], W: Wr, seg: { kind: 'conic', zv: -f1, R: Rc, k: kc, r0: 0.2, r1: rRev },
      front: -1, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity } });
    // outer ring of 6 facet patches, each images the bulb at a chosen point in the lens focal plane
    const targets = [[-12,-2.0,1.0],[2,-1.5,1.45],[12,-2.0,1.0],
                     [-14,-5.0,1.0],[0,-3.0,0.9],[14,-5.0,1.0]];
    const rP = 0.86 * rAll, dphi = 2 * Math.PI / targets.length;
    for (let i = 0; i < targets.length; i++) {
      const phi = i * dphi + dphi / 2;
      const r = rP, x = conicX(r);
      const P = [x, r * Math.cos(phi), r * Math.sin(phi)];
      const hh = targets[i][0] * D2R, vv = targets[i][1] * D2R, sc = targets[i][2];
      const I = [Fx, f * Math.tan(hh), -f * Math.tan(vv)];
      const ephi = [0, -Math.sin(phi), Math.cos(phi)];
      const hx = rP * Math.sin(dphi / 2) * 1.12 * sc, hy = 0.16 * rAll * sc;
      surf.push({ type: 'facet', id: 'ring' + i, P, S0: src.pos, Z: I, di: Math.hypot(...I.map((q, k) => q - P[k])),
        clip: { kind: 'rect', hx, hy, ref: ephi }, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity } });
    }
    // two small sign facets close to the axis: a wide outer-ring cone misses the deep projector lens
    for (let i = 0; i < 2; i++) {
      const phi = i * Math.PI + 0.5;
      const r = 0.50 * rAll, x = conicX(r) + 3;
      const P = [x, r * Math.cos(phi), r * Math.sin(phi)];
      const hh = (i ? 8 : -8) * D2R, vv = 3.6 * D2R;
      const I = [Fx, f * Math.tan(hh), -f * Math.tan(vv)];
      const ephi = [0, -Math.sin(phi), Math.cos(phi)];
      const hx = 0.17 * rAll, hy = 0.17 * rAll;
      surf.push({ type: 'facet', id: 'signf' + i, P, S0: src.pos, Z: I, di: Math.hypot(...I.map((q, k) => q - P[k])),
        clip: { kind: 'rect', hx, hy, ref: ephi }, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity } });
    }
    // bulb cap
    const capX = src.pos[0] + Math.max(keep + 0.8, 5.5);
    surf.push({ type: 'plane', id: 'bulbcap', P: [capX, 0, 0], n: [1,0,0], clip: { kind: 'disc', r: 4.25, ref: [0,0,1] }, optics: { interaction: 'absorb' } });
    // shield + sign filters
    const edge = f * Math.tan(0.58 * D2R), zb = -Math.max(1.5, 0.99 * aL);
    const signBands = [
      [0.85, 0.40, 0.0035],   // 0.5U (window just below the cut-off)
      [2.55, 1.25, 0.0080],   // 1.5U / 2U
      [4.75, 2.55, 0.0800]    // 4U
    ].map(([a, b, T]) => [-f * Math.tan(a * D2R), -f * Math.tan(b * D2R), T]);
    const strip = (id, z0s, z1s, optics) => {
      const za = Math.min(Math.abs(z0s), Math.abs(z1s)), zx = Math.max(Math.abs(z0s), Math.abs(z1s));
      const need = Math.sqrt(Math.max(0.01, aL * aL - za * za)), allow = Math.sqrt(Math.max(0.01, Rmax * Rmax - zx * zx));
      const hy = Math.min(need + 1.5, allow * 0.995);
      surf.push({ type: 'plane', id, P: [Fx, 0, (z0s + z1s) / 2], n: [1,0,0], clip: { kind: 'rect', hx: (z1s - z0s) / 2 * 1.02, hy, ref: [0,0,1] }, optics });
    };
    const NS = 56;
    for (let i = 0; i < NS; i++) {
      const z0s = zb + (edge - zb) * i / NS, z1s = zb + (edge - zb) * (i + 1) / NS;
      if (signBands.some(([a, b]) => z1s > a && z0s < b)) continue;
      strip('shield' + i, z0s, z1s, { interaction: 'absorb' });
    }
    signBands.forEach(([a, b, T], i) => strip('sign' + i, a, b, { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: T }));
    // top cap
    const zTop = Math.min(0.75 * Rmax, f * Math.tan(5.8 * D2R)), NH = 18;
    for (let i = 0; i < NH; i++) {
      const z0s = zTop + (0.97 * Rmax - zTop) * i / NH, z1s = zTop + (0.97 * Rmax - zTop) * (i + 1) / NH;
      const allow = Math.sqrt(Math.max(0.01, Rmax * Rmax - Math.max(Math.abs(z0s), Math.abs(z1s)) ** 2));
      surf.push({ type: 'plane', id: 'top' + i, P: [Fx, 0, (z0s + z1s) / 2], n: [1,0,0], clip: { kind: 'rect', hx: (z1s - z0s) / 2 * 1.02, hy: allow * 0.99, ref: [0,0,1] }, optics: { interaction: 'absorb' } });
    }
    // projector lens
    surf.push({ type: 'lens', id: 'proj', O: [Lx,0,0], W: [1,0,0], r: aL, ior: n, fresnelT: 0.985, front: { z: 0, R: Rl, k: kl }, back: { z: t } });
    // weak horizontal spreader
    const aS = aL * 0.97, xs = Lx + t + Math.max(1.0, 0.015 * f);
    let fS = 2.1 * aS, cyS = 0;
    for (let it = 0; it < 40; it++) { cyS = 1 / ((n - 1) * fS); if (xs + 1.2 + 0.5 * cyS * aS * aS < front - 1) break; fS *= 1.08; }
    surf.push({ type: 'lens', id: 'spread', O: [xs,0,0], W: [1,0,0], r: aS, ior: n, fresnelT: 0.985, front: { z: 0 }, back: { z: 1.2, curv: [0, cyS, 0] } });
    return { surfaces: surf, needs: { bounces: 5 }, notes: ['vx ' + vx.toFixed(1) + ' f1 ' + f1.toFixed(1) + ' Rc ' + Rc.toFixed(1) + ' kc ' + kc.toFixed(2) + ' rRev ' + rRev.toFixed(1) + ' rAll ' + rAll.toFixed(1) + ' rP ' + rP.toFixed(1) + ' xP ' + conicX(rP).toFixed(1) + ' F ' + Fx.toFixed(1) + ' f ' + f.toFixed(1) + ' aL ' + aL.toFixed(1) + ' fS ' + fS.toFixed(1)] };
  }
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
