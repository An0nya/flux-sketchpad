/* Flux headlamp bench: qwen4max-proj's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-proj--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// proj-flux — a US low-beam projector-module solver (FMVSS 108 LB2V, judged as designed).
//
// Architecture (one self-contained file):
//   * ellipsoid reflector bowl (rev conic, concave) imaging the filament onto a cut-off shield plane;
//   * absorbing cut-off shield with a left edge and a raised right step (the US asymmetric cut-off);
//   * aspheric plano-convex lens (hyperbolic front, k=-n^2) with a CYLINDRICAL exit face that spreads
//     the beam horizontally while keeping the vertical cut-off sharp;
//   * small high reflector facets that throw the sign-glow above the cut-off (4U8L/R, 2U4L, right step);
//   * low/forward reflector facets that bypass the lens to fill the wide 2D/4D side points;
//   * a bypass "hot-zone" facet that reinforces 1.5D2R without being spread by the exit cylinder;
//   * an absorbing lens hood that trims steep stray light.
// Everything is laid out from input.envelope / input.source and scaled to the housing. A short
// deterministic trace search picks the spread / cut-off balance for the scene. needs.bounces = 4.
'use strict';
(function () {
  const D2R = Math.PI / 180;
  const REFL = (r) => ({ interaction: 'reflect', reflectivity: r });
  const GLASS = (n) => ({ interaction: 'refract', ior: n, fresnelT: 0.96 });
  const ABS = { interaction: 'absorb', reflectivity: 0, twoSided: true };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  function frame(input) {
    const e = input.envelope, c = e.center, h = e.half;
    const ax = (e.axis === undefined ? 0 : e.axis);
    const ti = [0, 1, 2].filter((i) => i !== ax);
    const envR = Math.min(h[ti[0]], h[ti[1]]);
    return { ax, envR, xBack: c[ax] - h[ax], xFront: c[ax] + h[ax], ko: e.keepOut || 0 };
  }

  // optical dimensions scaled to the envelope, clamped to fit
  function layout(input, fr) {
    const src = input.source, bx = src.pos[0];
    const Df = fr.xFront - bx, Db = bx - fr.xBack, envR = fr.envR;
    let f = clamp(0.19 * Df, 22, 60);
    let Ls = clamp(0.48 * Df, 55, 150);
    let vb = clamp(0.42 * envR, 10, 30); vb = Math.min(vb, Db - fr.ko - 1);
    let rimR = Math.min(0.92 * envR, 58);
    let aL = Math.min(0.68 * envR, f * 1.05, 46);
    const n = 1.49;
    for (let it = 0; it < 50; it++) {
      const x2 = bx + Ls, zv = bx - vb, c = Ls / 2, a = c + vb, b = Math.sqrt(Math.max(1, a * a - c * c));
      const sag = RF.Geo.conicSag((n - 1) * f, -n * n, aL), t = sag + 1.5;
      const okF = x2 + f + t < fr.xFront - 1.5;
      const okR = rimR < b - 0.5 && rimR < envR - 2 && aL < envR - 2;
      const okB = zv > fr.xBack + fr.ko + 0.5;
      if (okF && okR && okB) break;
      if (!okF) { f *= 0.94; Ls *= 0.95; }
      if (!okR) { rimR *= 0.95; aL *= 0.95; }
      if (!okB) vb *= 0.9;
    }
    const x2 = bx + Ls, zv = bx - vb, c = Ls / 2, a = c + vb, b = Math.sqrt(Math.max(1, a * a - c * c));
    rimR = Math.min(rimR, b - 0.5, envR - 2); aL = Math.min(aL, envR - 2);
    // shield width / bottom chosen so the rectangular strips' corners stay inside the cylindrical envelope
    const shieldW = 0.867 * envR, sR = envR - 1, shieldZB = -Math.sqrt(Math.max(1, sR * sR - shieldW * shieldW));
    return { bx, x2, zv, f, aL, rimR, r0: 0, ior: n, shieldW, shieldZB,
      edgeL: -1.5, edgeR: 0, stepY: 2.8, exitCurv: -0.022, b, vb, Ls, envR };
  }

  function build(RF, p, refl) {
    const S = [], bx = p.bx, x2 = p.x2, zv = p.zv;
    const c = (x2 - bx) / 2, a = c + (bx - zv), b2 = a * a - c * c, R = b2 / a, k = -(c * c) / (a * a);
    const f = p.f, n = p.ior, aL = p.aL;
    S.push({ type: 'rev', id: 'bowl', O: [bx, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'conic', zv: zv - bx, R, k, r0: p.r0 || 0, r1: p.rimR }, front: -1, optics: REFL(refl) });
    const W = p.shieldW, ZB = p.shieldZB, zOf = (v) => -f * Math.tan(v * D2R);
    const rect = (id, y0, y1, z0, z1) => { if (z1 > z0 && y1 > y0) S.push({ type: 'plane', id,
      P: [x2, (y0 + y1) / 2, (z0 + z1) / 2], n: [-1, 0, 0],
      clip: { kind: 'rect', hx: (y1 - y0) / 2, hy: (z1 - z0) / 2, ref: [0, 1, 0] }, optics: ABS }); };
    rect('shL', p.stepY, W, ZB, zOf(p.edgeL));
    rect('shR', -W, p.stepY, ZB, zOf(p.edgeR));
    const RL = (n - 1) * f, kk = -n * n, sag = RF.Geo.conicSag(RL, kk, aL), t = sag + 1.5, dv = x2 + f;
    S.push({ type: 'rev', id: 'lensF', O: [dv, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'conic', zv: 0, R: RL, k: kk, r0: 0, r1: aL }, front: 1, optics: GLASS(n) });
    S.push({ type: 'quad', id: 'lensE', P: [dv + t, 0, 0], n: [1, 0, 0], ref: [0, 0, 1],
      curv: [0, p.exitCurv || 0, 0, 0], clip: { kind: 'disc', r: aL }, front: 1, optics: GLASS(n) });
    S.push({ type: 'rev', id: 'lensEdge', O: [dv, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'line', z0: sag, r0: aL, z1: t, r1: aL }, front: 1, optics: ABS });
    // absorbing hood around the lens: trims steep stray light above the cut-off (10U-90U boundary).
    // Free (absorber). Only in small housings (envR < 50), where the bowl rim approaches the envelope
    // wall and direct/bowl stray above the cut-off is large; in roomy housings it would clip the glow facets.
    if (p.envR < 50) {
      const hr = Math.max(aL + 1, 0.86 * p.envR), hx0 = dv - 0.4 * f, hx1 = dv + t + 0.25 * f;
      S.push({ type: 'rev', id: 'hood', O: [bx, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
        seg: { kind: 'line', z0: hx0 - bx, r0: hr, z1: hx1 - bx, r1: hr }, front: -1, optics: ABS });
    }
    return S;
  }

  // reflector facet: images bulb (S0) toward far-field direction (h,v); di=Infinity collimates,
  // finite di defocuses (blurs) the image.
  function facet(RF, id, P, aim, size, refl, conv, S0, di) {
    const d = RF.FarField.dirOf(aim[0], aim[1], conv || 'A'), o = S0 || [0, 0, 0];
    return { type: 'facet', id, P, S0: o, Z: [P[0] + d[0] * 1000, P[1] + d[1] * 1000, P[2] + d[2] * 1000],
      di: di === undefined ? Infinity : di, clip: { kind: 'rect', hx: size[0] / 2, hy: size[1] / 2, ref: [0, 0, 1] }, optics: REFL(refl) };
  }

  function aux(RF, p, spec, refl, S0) {
    const bx = p.bx, E = p.envR, Ls = p.Ls, conv = (spec && spec.conv) || 'A';
    const items = (spec && spec.items) || [];
    const aimOf = (nm, fb) => { const it = items.find((x) => x.name === nm); return it && it.kind === 'point' ? [it.h, it.v] : fb; };
    const F = (id, P, aim, s, di) => facet(RF, id, P, aim, s, refl, conv, S0, di);
    const out = [];
    // sign glow (high, clears shield + lens); small left facets to avoid spilling into the 0.5U/1U left max zones
    out.push(F('g0', [bx + 0.22 * Ls, -0.15 * E, 0.67 * E], aimOf('4U 8L', [-8, 4]), [0.10 * E, 0.083 * E]));
    out.push(F('g1', [bx + 0.22 * Ls, 0.15 * E, 0.67 * E], aimOf('4U 8R', [8, 4]), [0.13 * E, 0.10 * E]));
    out.push(F('g2', [bx + 0.26 * Ls, -0.03 * E, 0.70 * E], aimOf('2U 4L', [-4, 2.7]), [0.167 * E, 0.117 * E]));
    // right-step glow, defocused to fill the 1-3R zone
    out.push(F('gr', [bx + 0.24 * Ls, 0.05 * E, 0.67 * E], [2, 1.5], [0.30 * E, 0.20 * E], 200));
    // bypass hot-zone facet (reinforces 1.5D2R, not spread by the exit cylinder)
    out.push(F('hz', [bx + 0.10 * Ls, 0.67 * E, 0.37 * E], [2, -1.5], [0.67 * E, 0.43 * E]));
    // wide spread facets (bypass lens)
    const x = bx + 0.12 * Ls;
    out.push(F('s0', [x, -0.57 * E, -0.27 * E], [15, -2], [0.43 * E, 0.27 * E]));
    out.push(F('s1', [x, 0.57 * E, -0.27 * E], [-15, -2], [0.43 * E, 0.27 * E]));
    out.push(F('s2', [x, -0.70 * E, -0.17 * E], [20, -4], [0.37 * E, 0.23 * E]));
    out.push(F('s3', [x, 0.70 * E, -0.17 * E], [-20, -4], [0.37 * E, 0.23 * E]));
    return out;
  }

  function cmpKey(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }

  RF.Solvers.register({
    id: 'proj-flux', name: 'Projector Flux', version: '0.2', modes: ['paint'],
    settings: [
      { key: 'search', label: 'Refinement traces', type: 'range', min: 0, max: 8, step: 1, default: 5 },
    ],
    solve(input, settings, tools) {
      const RF = globalThis.RF;
      const refl = (input.limits && input.limits.reflectivity) || 0.9;
      const fr = frame(input), p = layout(input, fr);
      const spec = input.spec, S0 = (input.source && input.source.pos) || [0, 0, 0];
      const ax = aux(RF, p, spec, refl, S0);
      const cands = [
        { exitCurv: -0.022, edgeL: -1.5, stepY: 2.8 },
        { exitCurv: -0.024, edgeL: -1.5, stepY: 2.8 },
        { exitCurv: -0.020, edgeL: -1.5, stepY: 2.8 },
        { exitCurv: -0.022, edgeL: -1.7, stepY: 2.8 },
        { exitCurv: -0.023, edgeL: -1.5, stepY: 3.2 },
        { exitCurv: -0.021, edgeL: -1.4, stepY: 2.8 },
        { exitCurv: -0.025, edgeL: -1.6, stepY: 2.8 },
        { exitCurv: -0.019, edgeL: -1.5, stepY: 2.8 },
      ];
      const nSearch = clamp(settings.search === undefined ? 5 : settings.search, 0, cands.length);
      const seed = input.seed;
      let best = null, bestKey = null;
      const evalCand = (cc, rays) => {
        const S = build(RF, Object.assign({}, p, cc), refl).concat(ax);
        const r = tools.trace(S, { rays, spec: true, bounces: 4, seed });
        const sp = r.spec || { n: { fail: 99, unsure: 99 }, score: 0 };
        return { S, sp, key: [sp.n.fail, sp.n.unsure, -(sp.score || 0)] };
      };
      if (nSearch === 0) { best = evalCand(cands[0], 400000); }
      else for (let i = 0; i < nSearch; i++) {
        const e = evalCand(cands[i], 600000);
        if (!best || cmpKey(e.key, bestKey) < 0) { best = e; bestKey = e.key; }
        if (tools.progress) tools.progress((i + 1) / nSearch);
      }
      const notes = ['projector bowl + shield + aspheric lens, cylindrical exit spread + bypass facets',
        'spec ' + best.sp.n.pass + '/' + best.sp.n.fail + '/' + best.sp.n.unsure + ' score ' + (best.sp.score || 0).toFixed(3)];
      return { surfaces: best.S, intent: [], notes, needs: { bounces: 4 } };
    },
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
