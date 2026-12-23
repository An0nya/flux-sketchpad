/* Flux headlamp bench: glm52-proj12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-proj12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — halogen projector low-beam solver (v0.30).
   ellipsoid bowl + rectangular shield + aspheric lens (fLens=27, lensR=28)
   + 2 wide-angle facets (22°) + 2 fill facets (15°).
   Finite-di ellipsoid facets image source to shield point for lens-aware aim. */
RF.Solvers.register({
  id: 'proj-hl', name: 'Halogen projector LB', version: '0.30', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
  ],
  solve(input, s, tools) {
    const V = RF.V;
    const src = input.source;
    const env = input.envelope;
    const limits = input.limits;
    const reflectivity = limits.reflectivity;
    const spec = input.spec;
    const conv = (spec && spec.conv) || 'A';
    const D2R = Math.PI / 180;
    const conicSag = RF.Geo.conicSag;
    const dirOf = RF.FarField.dirOf;

    const envCx = env.center[0];
    const xMin = envCx - env.half[0], xMax = envCx + env.half[0];
    const rEnv = Math.min(env.half[1], env.half[2]);
    const S = src.pos.slice();
    const n = 1.49;
    const edge = 1.0;

    // --- aspheric lens (fLens=27, lensR=28) ---
    const lensR = Math.min(rEnv - 3, 28);
    const fLens = 27;
    const klens = -n * n;
    const Rlens = (n - 1) * fLens;
    const sagLens = conicSag(Rlens, klens, lensR);
    const tLens = sagLens + edge;
    const xLensFront = xMax - 1 - tLens;
    const xShieldX = xLensFront - fLens;
    const zEdge = fLens * Math.tan(0.4 * D2R);
    const F2 = [xShieldX, 0, zEdge];

    // --- ellipsoid bowl ---
    const L = V.dist(F2, S);
    const W = V.norm(V.sub(F2, S));
    const cEll = L / 2;
    const aMax = cEll + (S[0] - xMin);
    const aEll = Math.min(aMax, cEll * 1.2);
    const e = cEll / aEll;
    const Rell = aEll * (1 - e * e);
    const kEll = -e * e;
    const bEll = aEll * Math.sqrt(Math.max(0.01, 1 - e * e));
    const zv = cEll - aEll;
    const rRim = Math.min(rEnv - 2, bEll - 0.5);

    const reflector = {
      type: 'rev', id: 'bowl',
      O: S, W: W, ref: [0, 0, 1],
      seg: { kind: 'conic', zv, R: Rell, k: kEll, r0: 0, r1: rRim },
      front: -1,
      optics: { interaction: 'reflect', reflectivity, twoSided: false },
    };

    // --- rectangular shield (v0.23 style — better cut-off inclination) ---
    const zTop = 4;
    const sy = Math.min(rEnv * 0.75, 48);
    const szBot = Math.min(Math.sqrt(Math.max(0, (rEnv - 3) * (rEnv - 3) - sy * sy)), 35);
    const szTopHi = Math.min(Math.sqrt(Math.max(0, (rEnv - 3) * (rEnv - 3) - sy * sy)), rEnv - 3);
    const shieldBot = {
      type: 'plane', id: 'shieldBot',
      P: [xShieldX, 0, (zEdge - szBot) / 2], n: [1, 0, 0],
      clip: { kind: 'poly', pts3: [
        [xShieldX, -sy, -szBot], [xShieldX,  sy, -szBot],
        [xShieldX,  sy, zEdge], [xShieldX, -sy, zEdge],
      ] },
      optics: { interaction: 'absorb', reflectivity: 0, twoSided: true },
    };
    const shieldTop = {
      type: 'plane', id: 'shieldTop',
      P: [xShieldX, 0, (zTop + szTopHi) / 2], n: [1, 0, 0],
      clip: { kind: 'poly', pts3: [
        [xShieldX, -sy, zTop], [xShieldX,  sy, zTop],
        [xShieldX,  sy, szTopHi], [xShieldX, -sy, szTopHi],
      ] },
      optics: { interaction: 'absorb', reflectivity: 0, twoSided: true },
    };

    // --- absorbing cylinder (blocks direct glare light at r > rAbs) ---
    const rAbs = rEnv - 2;
    const absorber = {
      type: 'rev', id: 'absorber',
      O: [0, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'line', z0: 5, r0: rAbs, z1: xShieldX - 30, r1: rAbs },
      front: 1,
      optics: { interaction: 'absorb', reflectivity: 0, twoSided: true },
    };

    // --- sign-point facets ---
    // The lens inverts: a ray through the shield plane at (y_s, z_s) exits at
    // far-field h = y_s/fLens, v = -z_s/fLens. So to target (hF, vF), the ray
    // must pass through the shield at y_s = hF*D2R*fLens, z_s = -vF*D2R*fLens.
    // The facet images the source S to that shield point (finite-di ellipsoid).
    const mkFacetFF = (id, hF, vF, Pf, r) => {
      const yS = hF * D2R * fLens;
      const zS = -vF * D2R * fLens;
      const target = [xShieldX, yS, zS];
      const di = V.dist(target, Pf);
      return {
        type: 'facet', id, P: Pf, S0: S, Z: target, flat: false, di,
        clip: { kind: 'disc', r },
        optics: { interaction: 'reflect', reflectivity, twoSided: true },
      };
    };
    const fWL = mkFacetFF('fWL', -22, -4, [10, 15, 8], 4);
    const fWR = mkFacetFF('fWR', 22, -4, [10, -15, 8], 4);
    // Second pair: 4D 15L/R (fills in beam width)
    const f15L = mkFacetFF('f15L', -15, -4, [10, 10, 8], 3);
    const f15R = mkFacetFF('f15R', 15, -4, [10, -10, 8], 3);

    // --- aspheric lens ---
    const lens = {
      type: 'lens', id: 'lens',
      O: [xShieldX, 0, 0], W: [1, 0, 0], r: lensR,
      front: { z: fLens, R: Rlens, k: klens },
      back: { z: fLens + tLens },
      ior: n, fresnelT: 0.96,
    };

    const surfaces = [reflector, shieldBot, shieldTop, absorber, fWL, fWR, f15L, f15R, lens];
    const needs = { bounces: 6 };
    return { surfaces, needs, notes: ['projector v0.30', 'fLens=' + fLens, 'lensR=' + lensR, 'zTop=' + zTop, 'rAbs=' + rAbs.toFixed(0), 'xShield=' + xShieldX.toFixed(1), 'zEdge=' + zEdge.toFixed(3), 'rRim=' + rRim.toFixed(1), 'facets=4'] };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
