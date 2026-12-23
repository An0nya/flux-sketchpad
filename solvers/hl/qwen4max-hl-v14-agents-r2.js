/* Flux headlamp bench: qwen4max-hl-v14-agents-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-hl-v14-agents-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* hl-lowbeam v0.3 — projector-module low beam for single-filament halogen bulbs.
 * A rear bowl of ellipsoidal reflector facets images the filament to points in a focal plane; a single
 * aspheric lens collimates each focal-plane point to its road direction; an absorbing shield at the focal
 * plane blocks everything above the cut-off (sharp cut-off, near-zero glare/sky). Flux-aware greedy facet
 * assignment with per-cell caps. Geometry (lens f/aperture, focal-plane position, bowl size) is derived
 * from the housing envelope, so it adapts when the housing or bulb changes. */
(function () {
  'use strict';
  const RF = globalThis.RF;
  const D2R = Math.PI / 180;

  const dirOf = (h, v) => RF.FarField.dirOf(h, v, 'A');
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const norm = (a) => mul(a, 1 / (len(a) || 1));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  function envInside(env, p, tol) {
    const t = tol || 0, c = env.center, h = env.half;
    const d = sub(p, c);
    if (env.shape === 'box') return Math.abs(d[0]) <= h[0] * (1 + t) && Math.abs(d[1]) <= h[1] * (1 + t) && Math.abs(d[2]) <= h[2] * (1 + t);
    if (env.shape === 'ellipsoid') return (d[0] / h[0]) ** 2 + (d[1] / h[1]) ** 2 + (d[2] / h[2]) ** 2 <= (1 + t) * (1 + t);
    const ax = env.axis === undefined ? 2 : env.axis, i = (ax + 1) % 3, j = (ax + 2) % 3;
    return Math.abs(d[ax]) <= h[ax] * (1 + t) && (d[i] / h[i]) ** 2 + (d[j] / h[j]) ** 2 <= (1 + t) * (1 + t);
  }
  function envReach(env, S, u) {
    const c = env.center, h = env.half, o = sub(S, c);
    let tout = Infinity;
    const slab = (a) => {
      if (Math.abs(u[a]) < 1e-12) return;
      const t1 = (-h[a] - o[a]) / u[a], t2 = (h[a] - o[a]) / u[a];
      tout = Math.min(tout, Math.max(t1, t2));
    };
    const quad = (axes) => {
      let A = 0, B = 0, C = -1;
      for (const a of axes) { A += (u[a] / h[a]) ** 2; B += 2 * o[a] * u[a] / (h[a] * h[a]); C += (o[a] / h[a]) ** 2; }
      if (A < 1e-15) return;
      const disc = B * B - 4 * A * C; if (disc < 0) return;
      tout = Math.min(tout, (-B + Math.sqrt(disc)) / (2 * A));
    };
    if (env.shape === 'box') { slab(0); slab(1); slab(2); }
    else if (env.shape === 'ellipsoid') quad([0, 1, 2]);
    else { const ax = env.axis === undefined ? 2 : env.axis; slab(ax); quad([(ax + 1) % 3, (ax + 2) % 3]); }
    return tout;
  }

  // ---------- target pattern (cd) ----------
  function pattern(h, v, P) {
    const vc = P.cutoff + (h > 0 ? Math.min(h, 3) * P.kick : 0);
    const g = (x) => Math.exp(-0.5 * x * x);
    if (v <= vc) {
      const dv = vc - v;
      // reach shelf: rises toward the cutoff (5 lx at d needs ~5 d^2 cd, d = 0.4/tan(dv))
      const shelf = Math.min(24000, 6.5 * Math.pow(0.4 / Math.max(0.004, Math.tan(dv * D2R)), 2)) * g((h - 0.5) / 8.5);
      const hot = P.hot * g((h - 1.9) / 2.3) * g((v - (vc - 0.75)) / 0.85);
      const mid = 5200 * g((h - 0.5) / 6.5) * g((v - (vc - 1.3)) / 1.5);
      const wide = 3000 * g(h / 12) * g((v + 2.0) / 1.6);
      const fore = 700 * g(h / 17) * g((v + 3.8) / 1.3);
      return Math.max(shelf, hot, mid, wide, fore);
    }
    const dv = v - vc;
    const left = 190 * g((h + 5) / 6) * Math.exp(-dv / 2.4);
    const right = 800 * g((h - 2) / 2.6) * Math.exp(-dv / 1.8);
    const sign = 130 * g(h / 9) * Math.exp(-dv / 3.2);
    return Math.max(left, right, sign);
  }

  // ---------- build: projector module (ellipsoid bowl + aspheric lens + focal-plane shield) ----------
  function build(input, settings, tools) {
    const src = input.source, env = input.envelope;
    const S = src.pos.slice();
    const L = src.length || 4.5, rad = src.radius || 0.7;
    const power = src.power || 1350;
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const budget = (input.limits && input.limits.maxFacets) || 100;
    const P = { cutoff: settings.cutoff, kick: settings.kick, hot: settings.hot };
    const Asurf = Math.PI * (2 * rad) * L + 2 * Math.PI * rad * rad;
    const Lfil = power / (Math.PI * Asurf);
    const n = 1.5;
    const fwd = envReach(env, S, [1, 0, 0]);
    const back = envReach(env, S, [-1, 0, 0]);
    // lens geometry from available forward depth
    const f = Math.max(12, Math.min(45, fwd * 0.30));
    const a = f * (settings.ap || 1.3);
    const R = (n - 1) * f, kc = -n * n;
    const sag = RF.Geo.conicSag(R, kc, a), edge = 1.5, t = sag + edge;
    const F2x = Math.max(12, Math.min(fwd * 0.5, fwd - f - t - 2));
    const F2 = [S[0] + F2x, S[1], S[2]];
    const vcut = P.cutoff - (settings.shift === undefined ? 0.4 : settings.shift);
    const zedge = -f * Math.tan(vcut * D2R);
    const surfaces = [];
    const glass = { interaction: 'refract', ior: n, fresnelT: 0.96 };
    surfaces.push({ type: 'rev', id: 'lensIn', O: F2, W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'conic', zv: f, R, k: kc, r0: 0, r1: a }, front: 1, optics: glass });
    surfaces.push({ type: 'rev', id: 'lensOut', O: F2, W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'line', z0: f + t, r0: 0, z1: f + t, r1: a }, front: 1, optics: glass });
    const imgOf = (H, Vv) => [F2[0], F2[1] - f * Math.tan(H * D2R), F2[2] - f * Math.tan(Vv * D2R)];
    // shield at the focal plane: absorbs z < zedge (above-cutoff glare), one convex rect
    const shHy = (zedge + a) / 2;
    surfaces.push({ type: 'quad', id: 'shield', P: [F2[0], F2[1], F2[2] + (zedge - a) / 2], n: [1, 0, 0], clip: { kind: 'rect', hx: a, hy: shHy, ref: [0, 1, 0] }, curv: [0, 0, 0], optics: { interaction: 'absorb' } });
    // reflector bowl: paraboloid focus S axis +x, focal fb; rear rings of ellipsoid facets
    const fb = Math.max(8, Math.min(back * 0.8, 22));
    const r0 = Math.max(6.5, fb * 0.35);
    let r1 = 0;
    const corner = (r, ang) => { const x = r * r / (4 * fb) - fb; return [S[0] + x, S[1] + r * Math.cos(ang), S[2] + r * Math.sin(ang)]; };
    for (let r = r0 + 2; r < 400; r += 2) {
      let ok = true;
      for (let kk = 0; kk < 24; kk++) { const q = corner(r, kk * Math.PI / 12); if (!envInside(env, q, -0.012) || len(sub(q, S)) < 5.3) { ok = false; break; } }
      if (ok) r1 = r; else break;
    }
    const facets = [];
    const nr = Math.max(4, Math.round((r1 - r0) / 5));
    for (let i = 0; i < nr; i++) {
      const ra = r0 + (r1 - r0) * i / nr, rb = r0 + (r1 - r0) * (i + 1) / nr, rm = (ra + rb) / 2;
      const ns = Math.max(8, Math.min(40, Math.round(2 * Math.PI * rm / 6)));
      for (let j = 0; j < ns; j++) {
        const a0 = 2 * Math.PI * j / ns, a1 = 2 * Math.PI * (j + 1) / ns, am = (a0 + a1) / 2;
        const Pm = corner(rm, am);
        if (Pm[0] > S[0] + 3) continue;
        const pts3 = [corner(ra, a0), corner(rb, a0), corner(rb, a1), corner(ra, a1)];
        let bad = len(sub(Pm, S)) < 5.6;
        for (const q of pts3) if (!envInside(env, q, -0.004) || len(sub(q, S)) < 5.3) bad = true;
        if (bad) continue;
        const A = 0.5 * len(cross(sub(pts3[1], pts3[0]), sub(pts3[3], pts3[0]))) + 0.5 * len(cross(sub(pts3[3], pts3[2]), sub(pts3[1], pts3[2])));
        facets.push({ P: Pm, pts3, r: len(sub(Pm, S)), u: norm(sub(Pm, S)), A });
      }
    }
    const facetI = (fc, H, Vv) => {
      const I = imgOf(H, Vv);
      const d = norm(sub(I, fc.P));
      const cosT = Math.sqrt(Math.max(0, (1 - dot(fc.u, d)) / 2));
      return refl * Lfil * fc.A * cosT * 0.5;
    };
    // demand cells (below cutoff) + explicit wide / hot points
    const cells = [];
    for (let v = -5.5; v <= P.cutoff - 0.1; v += 0.4) for (let h = -20; h <= 20; h += 1.5) {
      const I = pattern(h, v, P);
      if (I > 40) cells.push({ h, v, I, need: I, cap: 4, count: 0 });
    }
    for (const [h, v, I] of [[1.3, -0.6, 12000], [2, -1.5, 17000], [-3.5, -0.86, 6000], [0, -0.86, 6000], [-9, -2, 3000], [9, -2, 3000], [-15, -2, 2000], [15, -2, 2000], [-12, -2, 3400], [12, -2, 3400], [-9, -2, 2600], [9, -2, 2600], [-15, -2, 2200], [15, -2, 2200], [-20, -4, 900], [20, -4, 900], [-15, -4, 900], [15, -4, 900], [2, -1.5, 17000]]) cells.push({ h, v, I, need: I, prio: 1, cap: (Math.abs(v) <= 1.6 && Math.abs(h) <= 3 ? 16 : 6), count: 0 });
    cells.sort((a, b) => (b.prio || 0) - (a.prio || 0) || b.I - a.I);
    const used = new Array(facets.length).fill(false);
    const assign = [];
    const maxFacets = Math.min(budget, facets.length);
    const prof = (dh, dv) => { const e = Math.max(Math.abs(dh) - 1.0, Math.abs(dv) - 0.8); return 1 / (1 + Math.exp(e / 0.25)); };
    let progress = true;
    while (progress && assign.length < maxFacets) {
      progress = false;
      let bc = null;
      for (const c of cells) { if (c.need <= 100 || c.count >= c.cap) continue; const cp = c.prio || 0, bp = bc ? (bc.prio || 0) : -1; if (!bc || cp > bp || (cp === bp && c.need > bc.need)) bc = c; }
      if (!bc) break;
      const c = bc;
      let best = -1, bestScore = Infinity;
      for (let kk = 0; kk < facets.length; kk++) {
        if (used[kk]) continue;
        const fc = facets[kk];
        const I = facetI(fc, c.h, c.v);
        const over = Math.max(0, I / c.need - 1.5);
        const score = over * 3 + 0.02 * fc.r;
        if (score < bestScore) { bestScore = score; best = kk; }
      }
      if (best < 0) { c.need = 0; progress = true; continue; }
      used[best] = true;
      c.count++;
      const fc = facets[best];
      const I0 = facetI(fc, c.h, c.v);
      const scale = Math.max(0.15, Math.min(1, Math.sqrt(Math.min(c.need, I0) / I0)));
      const I = I0 * scale * scale;
      const pts3 = scale >= 0.999 ? fc.pts3 : fc.pts3.map((q) => add(fc.P, mul(sub(q, fc.P), scale)));
      assign.push({ fc, pts3, h: c.h, v: c.v, I });
      progress = true;
      for (const o of cells) { if (o.need <= 0) continue; o.need -= I * prof(o.h - c.h, o.v - c.v); }
    }
    for (let kk = 0; kk < assign.length; kk++) {
      const aa = assign[kk], fc = aa.fc;
      const I = imgOf(aa.h, aa.v);
      const d = norm(sub(I, fc.P));
      const di = len(sub(I, fc.P));
      surfaces.push({ type: 'facet', id: 'r' + kk, P: fc.P, S0: S.slice(), Z: add(fc.P, mul(d, 1000)), di, flat: false, clip: { kind: 'poly', pts3: aa.pts3 }, optics: { interaction: 'reflect', reflectivity: refl } });
    }
    const ui = 0;
    const notes = ['projector f ' + f.toFixed(1) + ' a ' + a.toFixed(1) + ' F2x ' + F2x.toFixed(1) + ' facets ' + assign.length + '/' + facets.length + ' upper ' + ui];
    return { surfaces, notes, needs: { bounces: 4 } };
  }
  RF.Solvers.register({
    id: 'hl-lowbeam', name: 'HL low beam', version: '0.3', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'cutoff', label: 'Cutoff height (deg)', type: 'number', min: -1.5, max: 0.5, step: 0.05, default: -0.3 },
      { key: 'kick', label: 'Right cutoff rise (deg/deg)', type: 'number', min: 0, max: 0.3, step: 0.02, default: 0.06 },
      { key: 'hot', label: 'Hot plateau (cd)', type: 'number', min: 5000, max: 60000, step: 1000, default: 26000 },
      { key: 'shift', label: 'Cutoff aberration shift (deg)', type: 'number', min: 0, max: 1, step: 0.05, default: 0.4 },
      { key: 'ap', label: 'Lens aperture / f', type: 'number', min: 0.5, max: 2, step: 0.1, default: 0.92 },
      { key: 'focal', label: 'Bowl focal length (mm, 0=auto)', type: 'number', min: 0, max: 100, step: 1, default: 0 },
      { key: 'debug', label: 'Debug notes', type: 'checkbox', default: false },
    ],
    solve(input, settings, tools) {
      return build(input, settings, tools);
    },
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
