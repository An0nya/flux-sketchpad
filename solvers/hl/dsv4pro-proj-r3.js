/* Flux headlamp bench: dsv4pro-proj-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-proj-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
'use strict';
// proj-v2: classical projector low-beam solver
// Components: ellipsoid reflector, filament cap, stepped cut-off shield,
// aspheric lens, cylindrical spread lens.
// Parameters are computed from the input source and housing envelope.

RF.Solvers.register({
  id: 'proj-v2',
  name: 'Projector low-beam v2',
  version: '0.2',
  modes: ['paint'],
  settings: [],
  solve(input, settings, tools) {
    const V = RF.V;
    const Geo = RF.Geo;
    const src = input.source;
    const env = input.envelope;

    // ---- Read source ----
    const srcPos = src.pos.slice();
    const srcLen = src.length || 5.1;
    const srcR = src.radius || 0.7;

    // ---- Read housing ----
    const envC = env.center.slice();
    const envHalf = env.half.slice();
    const envR = Math.min(envHalf[1], envHalf[2]);
    const envDepth = 2 * envHalf[0];

    // ---- Optical design parameters ----
    const lensF = 40;          // asphere focal length
    const nGlass = 1.49;      // IOR (PMMA)

    // Focus 2 position: distance from source to shield/lens focal plane.
    // Limited by housing depth.
    const f2 = Math.min(envDepth * 0.35, envC[0] + envHalf[0] - srcPos[0] - 35);
    const cFocus = f2 / 2;

    // Ellipsoid semi-major axis a:
    // Fills the housing (r_max = sqrt(a² - c²) ≈ envR).
    // Clamp to reasonable range.
    const aFull = Math.sqrt(envR * envR + cFocus * cFocus);
    const a = Math.max(cFocus + 8, Math.min(aFull, 60));
    const magnification = (a + cFocus) / Math.max(a - cFocus, 1e-6);

    // Conic parameters
    const k = -(cFocus * cFocus) / (a * a);
    const Rc = a - (cFocus * cFocus) / a;
    const zv = cFocus - a;
    const rMax = Math.sqrt(Math.max(0, a * a - cFocus * cFocus));
    const rRefl = Math.min(rMax * 0.92, envR * 0.88);

    // Lens radius: slightly smaller than reflector
    const rLens = Math.min(rRefl * 0.85, envR * 0.80);
    const sagLens = Geo.conicSag((nGlass - 1) * lensF, -(nGlass * nGlass), rLens);
    const lensThk = sagLens + 3;

    // ---- Build surfaces ----
    const surfs = [];
    const srcOrigin = srcPos.slice();

    // 1. Cap: small absorbing disc blocking direct forward light
    // Must respect keepOut (5 mm from source centre).
    const keepOut = env.keepOut || 0;
    const capX = srcOrigin[0] + keepOut + 5;
    const capR = Math.min(5, keepOut);
    surfs.push({
      type: 'plane', id: 'cap',
      P: [capX, 0, 0], n: [1, 0, 0],
      clip: { kind: 'disc', r: capR },
      optics: { interaction: 'absorb' },
      group: 'M',
    });

    // 2. Ellipsoid reflector
    surfs.push({
      type: 'rev', id: 'refl',
      O: srcOrigin, W: [1, 0, 0], front: -1,
      seg: { kind: 'conic', zv, R: Rc, k, r0: 0, r1: rRefl },
      optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity || 0.90 },
      group: 'A',
    });

    // 3-4. Stepped shield (FMVSS asymmetric cut-off)
    // Left side (oncoming): zHigh → cut-off at ~0.7°D
    // Right side (own): zLow  → cut-off at ~0.7°U (allows sign light)
    const zHigh = 0.5;   // left (oncoming), maps to V ≈ -0.7°D
    const zLow = -0.5;    // right (own), maps to V ≈ +0.7°U
    const shieldW = rLens * 1.2;
    const xS = srcOrigin[0] + f2;

    // Shield A: own side (y<0 in shield plane → far field right)
    surfs.push({
      type: 'plane', id: 'shA',
      P: [xS, 0, zLow], n: [1, 0, 0],
      clip: { kind: 'poly', pts3: [
        [xS, -shieldW, zLow], [xS, 0, zLow],
        [xS, 0, -shieldW], [xS, -shieldW, -shieldW],
      ]},
      optics: { interaction: 'absorb' },
      group: 'M',
    });

    // Shield B: oncoming side (y>0 → far field left)
    surfs.push({
      type: 'plane', id: 'shB',
      P: [xS, 0, zHigh], n: [1, 0, 0],
      clip: { kind: 'poly', pts3: [
        [xS, 0, zHigh], [xS, shieldW, zHigh],
        [xS, shieldW, -shieldW], [xS, 0, -shieldW],
      ]},
      optics: { interaction: 'absorb' },
      group: 'M',
    });

    // 5-6. Aspheric lens (hyperbolic entry + flat exit)
    const lensOrigin = [srcOrigin[0] + f2, 0, 0];

    surfs.push({
      type: 'rev', id: 'lh',
      O: lensOrigin, W: [1, 0, 0],
      seg: { kind: 'conic', zv: lensF,
        R: (nGlass - 1) * lensF, k: -(nGlass * nGlass), r0: 0, r1: rLens },
      optics: { interaction: 'refract', ior: nGlass, fresnelT: 0.96 },
      group: 'L',
    });

    surfs.push({
      type: 'rev', id: 'lf',
      O: lensOrigin, W: [1, 0, 0],
      seg: { kind: 'line', z0: lensF + lensThk, z1: lensF + lensThk, r0: 0, r1: rLens },
      optics: { interaction: 'refract', ior: 1, iorFront: nGlass, fresnelT: 0.96 },
      group: 'L',
    });

    // 7. Cylindrical spread lens (small-radius to avoid TIR)
    const cylC = -0.03;
    const quadR = 25;  // reduced radius prevents TIR (critical y ≈ 26mm for |cy|=0.03)
    const cylX = f2 + lensF + lensThk + 5;

    surfs.push({
      type: 'quad', id: 'cyl',
      P: [srcOrigin[0] + cylX, 0, 0], n: [1, 0, 0], ref: [0, 0, 1],
      clip: { kind: 'disc', r: quadR },
      curv: [0, cylC, 0],
      optics: { interaction: 'refract', ior: nGlass, fresnelT: 0.96 },
      group: 'L',
    });

    // ---- Return ----
    const notes = [
      `f2=${f2.toFixed(0)} a=${a.toFixed(0)} mag=${magnification.toFixed(1)}`,
      `reflector r1=${rRefl.toFixed(0)} lens r=${rLens.toFixed(0)}`,
      `shield zHigh=${zHigh.toFixed(1)} zLow=${zLow.toFixed(1)}`,
      `cyl cy=${cylC.toFixed(3)} quadR=${quadR}`,
      `cap r=${capR.toFixed(1)}`,
    ];

    return {
      surfaces: surfs,
      needs: { bounces: 4 },
      notes,
    };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
