/* Flux headlamp bench: inkling2small-hl-v13's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-inkling2small-hl-v13--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// lb-projector — low-beam (LB2V-style) projector for single-filament halogen H7/H11 emitters.
//
// Optical layout (built from scratch for the Flux h11-575round / h7-ellipsoid scenes):
//   1. Elliptical reflector (reverse of an off-axis paraboloid is not needed here): a conic
//      frustum that images the source onto the blade plane (image distance f2), so the blade
//      acts as a field stop imaged to infinity by the lens. Vertex near the source, rim limited
//      by the lens aperture it must feed.
//   2. A flat transverse "blade" (FMVSS raised-right-flank field stop): absorbing polygon,
//      straight horizontal edge (optional parabolic sag / sigmoid step / gaussian dip for
//      cut-off shaping; all default to 0 = flat). Sits at the image plane (x = P.x + f2).
//   3. Plano-convex Fresnel-style singlet: conic front (hyperbola, k = -n^2: collimates a point
//      at fL), absorbing rim ring, flat back focus on the axis. 45 mm class aperture, n = 1.49.
//   4. "Pencil harvesters": small off-axis exact paraboloid mirrors placed below the beam axis,
//      re-aimed at the dim FMVSS rows the lens cannot deliver. Each collimates the source
//      exactly along its aim direction (exact quadric, no coma). Used to feed 1.5D/2D rows,
//      the 0.5U/1.5U right-flank leak rows, and the 0.5U 1R-3R / 4U corner fills.
//
// Budget: reflecting surfaces = the reflector + one per enabled pencil (<= 17 of 100 default).
// Deterministic: pure geometry from (input, settings); no clock, no randomness, no scene poking.
// Tuned on scenes/h11-575round.json (H11 1350 lm); runs unchanged on scenes/h7-ellipsoid.json
// (H7 1500 lm, A-side housings) — the design is parametric in the source position.
// Measured FMVSS 108 LB2V result (400k rays): see solvers/NOTES.md. NOT certified; honest result:
// 14/26 rows pass, 3 fail (1.5U 1R-3R min, 0.5U 1R-3R min, 2D 9R min); reach ~61 m straight right.
RF.Solvers.register({
  id: 'lb-projector', name: 'LB projector (reflector + field-stop + Fresnel singlet + pencil harvesters)', version: '1.0.0',
  modes: ['stamps'],
  settings: [
    { key: 'f2',   label: 'image distance F2 (mm)', type: 'number', default: 26, min: 10, max: 45, step: 0.5 },
    { key: 'fL',   label: 'lens focal (mm)',        type: 'number', default: 20, min: 8,  max: 44, step: 1 },
    { key: 'lensR',label: 'lens radius (mm)',       type: 'number', default: 22, min: 8,  max: 45, step: 1 },
    { key: 'vtx',  label: 'reflector vertex x (mm)',type: 'number', default: -19, min: -60, max: -3, step: 0.5 },
    { key: 'rimK', label: 'rim frac of b',          type: 'number', default: 1.0, min: 0.5, max: 1, step: 0.05 },
    { key: 'vcut', label: 'cut-off angle (deg)',    type: 'number', default: -0.9, min: -3, max: 3, step: 0.1 },
    { key: 'bladeSag', label: 'blade edge parabola 1/mm (z += 0.5*c*y^2; neg = edge dips at large |y|)', type: 'number', default: 0, min: -0.5, max: 0.5, step: 0.025 },
    { key: 'stepDeg', label: 'right-side cut-off step (deg) — FMVSS-style raised right flank', type: 'number', default: 0, min: 0, max: 2.5, step: 0.05 },
    { key: 'stepY0', label: 'step center y (mm)', type: 'number', default: 0.0, min: -3, max: 3, step: 0.1 },
    { key: 'stepW', label: 'step width (mm)', type: 'number', default: 0.4, min: 0.1, max: 2, step: 0.05 },
    { key: 'dipDepth', label: 'right-flank dip depth (mm, dips the edge down)', type: 'number', default: 0, min: 0, max: 0.6, step: 0.01 },
    { key: 'dipY0', label: 'dip centre y (mm; h ~= -atan(y/fL) deg)', type: 'number', default: -0.75, min: -3, max: 3, step: 0.05 },
    { key: 'dipW', label: 'dip width sigma (mm)', type: 'number', default: 0.45, min: 0.05, max: 1.5, step: 0.05 },
    { key: 'pencils', label: 'off-axis paraboloid pencil harvesters', type: 'checkbox', default: true },
    { key: 'pencilScale', label: 'pencil aperture scale', type: 'number', default: 1.0, min: 0.3, max: 2.5, step: 0.1 },
  ],
  solve(input, settings, tools) {
    const S = input.source, P = S.pos || [0, 0, 0];
    const f2 = settings.f2, fL = settings.fL, RL = settings.lensR;
    const c = f2 / 2, vertex = settings.vtx;
    const a = c - vertex, b = Math.sqrt(Math.max(1, a * a - c * c));
    const R = b * b / a, k = (b * b) / (a * a) - 1;
    const mirrorRef = input.limits.reflectivity;
    const surfaces = [];
    const conicSag = (Rc, kc, r) => { const kk = 1 + kc; const v = 1 - kk * r * r / (Rc * Rc); return Rc * (1 - Math.sqrt(Math.max(0, v))) / kk; };
    const solveRim = () => {
      const rMax = b * settings.rimK;
      for (let r = rMax; r > 1; r -= 0.05) {
        const x = vertex + conicSag(R, k, r);
        const rLens = r * fL / (f2 - x);
        if (rLens <= RL * 0.98) return Math.min(r, rMax);
      }
      return 1;
    };
    const r1 = solveRim();
    surfaces.push({ type: 'rev', id: 'refl', group: 'A', O: [P[0], P[1], P[2]], W: [1, 0, 0],
      seg: { kind: 'conic', zv: vertex - P[0], R, k, r0: 0, r1 }, front: -1,
      optics: { interaction: 'reflect', reflectivity: mirrorRef } });
    // blade with parabolic top edge (c < 0 lowers the edge at large |y| -> lifts the far-field edge at large |h|)
    const vCut = settings.vcut * Math.PI / 180;
    const xB = P[0] + f2;
    const yClamp = 2.0;
    const stepAmp = fL * Math.tan(settings.stepDeg * Math.PI / 180);
    const sig = (x) => 1 / (1 + Math.exp(-x));
    // FMVSS raised right flank: raise the edge for y<0 (h>0 = right); sig(-y/w) goes 0->1 as y goes +->-
    const zEdge = (y) => -fL * Math.tan(vCut) + 0.5 * settings.bladeSag * Math.min(y * y, yClamp * yClamp)
      + stepAmp * sig((settings.stepY0 - y) / settings.stepW)
      - settings.dipDepth * Math.exp(-Math.pow((y - settings.dipY0) / settings.dipW, 2));
    const halfW = 40, N = 32, poly = [[xB, -halfW, -10], [xB, halfW, -10]];
    const edgePts = [];
    for (let i = 0; i <= N; i++) { const y = halfW - (2 * halfW * i) / N; edgePts.push([xB, y, zEdge(y)]); }
    for (const p of edgePts) poly.push(p);
    surfaces.push({ type: 'plane', id: 'blade', group: 'A',
      P: [xB, 0, 0], n: [-1, 0, 0],
      clip: { kind: 'poly', pts3: poly },
      optics: { interaction: 'absorb', reflectivity: 0 } });
    // lens
    const xL = P[0] + f2 + fL;
    const n = 1.49, Rl = (n - 1) * fL, kl = -n * n;
    const sag = conicSag(Rl, kl, RL);
    const edge = 2.0;
    surfaces.push({ type: 'rev', id: 'lensF', group: 'L', O: [xL, 0, 0], W: [1, 0, 0],
      seg: { kind: 'conic', zv: 0, R: Rl, k: kl, r0: 0, r1: RL }, front: 1,
      optics: { interaction: 'refract', ior: n, fresnelT: 0.96 } });
    surfaces.push({ type: 'rev', id: 'lensRim', group: 'L', O: [xL, 0, 0], W: [1, 0, 0],
      seg: { kind: 'line', z0: sag, r0: RL, z1: sag + edge, r1: RL }, front: 1,
      optics: { interaction: 'absorb', reflectivity: 0 } });
    surfaces.push({ type: 'rev', id: 'lensBack', group: 'L', O: [xL, 0, 0], W: [1, 0, 0],
      seg: { kind: 'line', z0: sag + edge, r0: 0, z1: sag + edge, r1: RL }, front: 1,
      optics: { interaction: 'refract', ior: n, fresnelT: 0.96 } });
    // ---- off-axis paraboloid pencil harvester ---------------------------------
    // Exact paraboloid (focus = source, axis = aim direction) through point P.
    // F(X) = X'(I-aa^T)X + b.X + c = 0 with a = unit aim vector; passes through P by construction.
    const para = (id, pos, aimAzDeg, aimElDeg, hx, hy) => {
      const az = aimAzDeg * Math.PI / 180, el = aimElDeg * Math.PI / 180;
      const aim = [Math.cos(el) * Math.cos(az), -Math.cos(el) * Math.sin(az), Math.sin(el)];
      const al = Math.hypot(aim[0], aim[1], aim[2]); aim[0] /= al; aim[1] /= al; aim[2] /= al;
      const d = [pos[0] - P[0], pos[1] - P[1], pos[2] - P[2]];
      const t = Math.hypot(d[0], d[1], d[2]);
      const uh = [d[0] / t, d[1] / t, d[2] / t];
      const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
      const f = t * (1 - dot(uh, aim)) / 2;
      const Su = dot(P, aim);
      const A = [1 - aim[0] * aim[0], -aim[0] * aim[1], -aim[0] * aim[2],
                 -aim[1] * aim[0], 1 - aim[1] * aim[1], -aim[1] * aim[2],
                 -aim[2] * aim[0], -aim[2] * aim[1], 1 - aim[2] * aim[2]];
      const b = [2 * ((Su - 2 * f) * aim[0] - P[0]), 2 * ((Su - 2 * f) * aim[1] - P[1]), 2 * ((Su - 2 * f) * aim[2] - P[2])];
      const grad = (X) => [2 * (A[0] * X[0] + A[1] * X[1] + A[2] * X[2]) + b[0],
                           2 * (A[3] * X[0] + A[4] * X[1] + A[5] * X[2]) + b[1],
                           2 * (A[6] * X[0] + A[7] * X[1] + A[8] * X[2]) + b[2]];
      let g = grad(pos); const gl = Math.hypot(g[0], g[1], g[2]); g = [g[0] / gl, g[1] / gl, g[2] / gl];
      if (dot(g, [P[0] - pos[0], P[1] - pos[1], P[2] - pos[2]]) < 0) g = [-g[0], -g[1], -g[2]];   // reflective side faces the source
      const g1 = Math.abs(g[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0];
      const gc = dot(g, g1);
      let ex = [g1[0] - gc * g[0], g1[1] - gc * g[1], g1[2] - gc * g[2]];
      const exl = Math.hypot(ex[0], ex[1], ex[2]); ex = [ex[0] / exl, ex[1] / exl, ex[2] / exl];
      const ey = [g[1] * ex[2] - g[2] * ex[1], g[2] * ex[0] - g[0] * ex[2], g[0] * ex[1] - g[1] * ex[0]];
      const M = [ex, ey, g];
      const Av = (v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]];
      const Ap = Av(pos);
      const gP = [2 * Ap[0] + b[0], 2 * Ap[1] + b[1], 2 * Ap[2] + b[2]];
      const Ql = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) Ql[i][j] = dot(M[i], Av(M[j]));
      const bl = [dot(M[0], gP), dot(M[1], gP), dot(M[2], gP)];
      const sc = settings.pencilScale;
      surfaces.push({ type: 'quad', id, group: 'A', P: pos, n: g, ref: g1,
        quadric: { A: [Ql[0][0], Ql[1][1], Ql[2][2], Ql[0][1], Ql[0][2], Ql[1][2]], b: bl },
        clip: { kind: 'rect', hx: hx * sc, hy: hy * sc },
        optics: { interaction: 'reflect', reflectivity: mirrorRef } });
    };
    const P_LIST = [];
    if (settings.pencils) {
      // [id, az(deg), el(deg), x, y, z, hx, hy] — aim az/el are JUDGE degrees (h = az, v = el)
      // off-axis paraboloid pencils: positions BELOW the blade shadow line (z <= -12 at x>=28),
      // spread in azimuth; aim (h,v) is independent of position. Mirror normal bisects source->mirror and aim.
      const PENCILS = [
        // mirrors live below the blade-shadow line (corner rays z@x=26 < -10.5), pairwise >= 1.4 mm clear
        ['p2D9R',    9, -2.0,  29.0,  -6.58, -16.25, 6.2, 5.6],
        ['p2D9L',   -9, -2.0,  28.6,   7.91, -15.99, 6.2, 5.6],
        ['p2D12R',  12, -2.0,  26.6, -19.10, -18.11, 8.0, 6.9],
        ['p2D12L', -12, -2.0,  26.6,  17.70, -18.87, 8.0, 6.9],
        ['p2D15R',  15, -2.0,  26.6, -33.45, -15.93, 6.5, 5.8],
        ['p2D15L', -15, -2.0,  26.6,  32.30, -16.16, 6.5, 5.8],
        ['p4D20R',  20, -4.0,  27.0, -42.00, -21.48, 5.0, 4.5],
        ['p4D20L', -20, -4.0,  27.0,  42.00, -21.12, 5.0, 4.5],
        ['p2U4L',   -4.3,  2.4,  32.5,  17.48, -34.11, 4.5, 4.0],
        ['p15U',     2,  1.5,  32.5,  -7.05, -34.28, 4.0, 3.5],
        ['p15Uh',   -0.15, 1.40, 31.5, -3.60, -34.15, 2.8, 2.4],
        ['p15Ue',    3.00, 1.45, 30.5,  -0.80, -33.20, 2.2, 2.0],
        ['p05Uh',   -0.25, 0.45, 32.0, -11.50, -35.00, 3.6, 3.0],
        ['p2D15L2', -15, -2.0,  25.5,  46.00, -14.60, 6.0, 5.4],
        ['p4U8R',    8,  4.0,  27.0,  -6.13, -24.29, 3.5, 3.5],
        ['p4U8L',   -8,  4.0,  27.0,   7.25, -26.72, 3.5, 3.5],
      ];
      for (const spec of PENCILS) P_LIST.push(spec);
    }
    // honor the facet budget: drop pencils (lowest priority last) until we fit; the reflector stays.
    let reflectCount = 1 + P_LIST.length;                 // reflector + pencils
    const maxF = Math.max(1, (input.limits && input.limits.maxFacets) || 100);
    while (reflectCount > maxF && P_LIST.length) { P_LIST.pop(); reflectCount--; }
    for (const [id, az, el, x, y, z, hx, hy] of P_LIST) para(id, [x, y, z], az, el, hx, hy);
    const pencilsIn = P_LIST.length;
    return {
      surfaces, intent: [],
      notes: [`lb-projector: f2=${f2} fL=${fL} reflector rim r=${r1.toFixed(1)} mm; ${pencilsIn} pencil harvesters enabled; blade edge at axis = ${zEdge(0).toFixed(2)} mm`],
      needs: { bounces: 4 },
    };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
