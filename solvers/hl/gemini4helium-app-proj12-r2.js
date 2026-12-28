/* Flux headlamp bench: gemini4helium-app-proj12-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-gemini4helium-app-proj12-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — Adaptive Halogen Projector Low-Beam Solver (FMVSS 108 LB2V)
 * Self-contained single-file solver registered with RF.Solvers.register.
 *
 * Architecture:
 *  - Tilted ellipsoidal `rev` reflector bowl (1 facet) shifting the filament image
 *    above the cut-off shield edge for higher lumen efficiency.
 *  - Free hyperbolic-front + horizontal-diverging cylindrical-back `lens` (ior=1.59)
 *    for sharp vertical cut-off with wide horizontal ribbon spread.
 *  - Absorbing shield below 4.8U + semi-transparent sign filter band (cut-off..4.8U)
 *    for smooth, bulb-tolerance-robust overhead sign light with minimal sky glare.
 *    Note on lens inversion: shield y < 0 projects to +H (right road edge) and y > 0
 *    projects to -H (left/oncoming traffic); vCutRoadR sits higher than vCutRoadL
 *    to form the legal FMVSS LB2V step cut-off.
 *  - 4 chief-ray-centered auxiliary ellipsoidal `facet`s (5 of 10 max facets total):
 *      fg_L / fg_R aimed at 4D 20L / 4D 20R
 *      sg_L / sg_R aimed at 4U 8L / 4U 8R
 *  - Absorbing shroud tubes eliminating unshielded stray light.
 *  - Deterministic in-solver trace-guided search (15 traces at 400k rays, ~20s/scene)
 *    over (cyRad, yDeg, zDeg, dxF2) optimizing host spec compliance, expected fails,
 *    critical row margins, and road reach across any housing size or bulb orientation.
 */
(function () {
  'use strict';

  const D2R = Math.PI / 180;

  function vAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function vSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vMul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function vCross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }
  function vLen(a) { return Math.hypot(a[0], a[1], a[2]); }
  function vNorm(a) { const l = vLen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  function makeAbsorb() {
    return { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
  }
  function makeReflect(refl) {
    return { interaction: 'reflect', reflectivity: refl, ior: 1, fresnelT: 1, twoSided: false };
  }
  function makeFilter(t) {
    return { interaction: 'refract', reflectivity: 0, ior: 1, iorFront: 1, fresnelT: t, twoSided: true };
  }

  function polyYZ(id, x, ptsYZ, optics) {
    const pts3 = ptsYZ.map(([y, z]) => [x, y, z]);
    let yc = 0, zc = 0;
    for (const [y, z] of ptsYZ) { yc += y; zc += z; }
    yc /= ptsYZ.length; zc /= ptsYZ.length;
    return {
      type: 'plane',
      id,
      P: [x, yc, zc],
      n: [-1, 0, 0],
      clip: { kind: 'poly', pts3 },
      front: 1,
      optics: optics || makeAbsorb(),
    };
  }

  function bandYZ(id, x, r, zTop, zBot, yMin, yMax, optics) {
    const cl = (z) => Math.max(-r + 0.05, Math.min(r - 0.05, z));
    const zT = cl(zTop), zB = cl(zBot);
    const wT = Math.sqrt(Math.max(0, r * r - zT * zT)) * 0.995;
    const wB = Math.sqrt(Math.max(0, r * r - zB * zB)) * 0.995;
    const y0T = Math.max(-wT, yMin), y1T = Math.min(wT, yMax);
    const y0B = Math.max(-wB, yMin), y1B = Math.min(wB, yMax);
    if (y1T <= y0T + 0.01 || y1B <= y0B + 0.01) return null;
    return polyYZ(id, x, [[y0T, zT], [y1T, zT], [y1B, zB], [y0B, zB]], optics);
  }

  function shieldStrip(id, x, r, y0, z0, y1, z1, nArc) {
    const pts = [[y0, z0], [y1, z1]];
    const clampY = (y) => Math.max(-r, Math.min(r, y));
    const yy1 = clampY(y1), yy0 = clampY(y0);
    const a1 = Math.atan2(-Math.sqrt(Math.max(0, r * r - yy1 * yy1)), yy1);
    const a0 = Math.atan2(-Math.sqrt(Math.max(0, r * r - yy0 * yy0)), yy0);
    const steps = nArc || 10;
    for (let i = 0; i <= steps; i++) {
      const a = a1 + (a0 - a1) * (i / steps);
      pts.push([r * Math.cos(a), r * Math.sin(a)]);
    }
    return polyYZ(id, x, pts, makeAbsorb());
  }

  function revAbsorbLine(id, r0, x0, r1, x1) {
    return {
      type: 'rev',
      id,
      O: [0, 0, 0],
      W: [1, 0, 0],
      ref: [0, 0, 1],
      seg: { kind: 'line', r0, z0: x0, r1, z1: x1 },
      front: 1,
      optics: makeAbsorb(),
    };
  }

  function makeAimFacet(id, P, Z, halfW, halfH, refl, S0) {
    const s0 = S0 || [0, 0, 0];
    const toS = vNorm(vSub(s0, P));
    const toZ = vNorm(vSub(Z, P));
    const nrm = vNorm(vAdd(toS, toZ));
    const ref = Math.abs(nrm[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const u = vNorm(vCross(ref, nrm));
    const v = vCross(nrm, u);
    const p1 = vAdd(P, vAdd(vMul(u, -halfW), vMul(v, -halfH)));
    const p2 = vAdd(P, vAdd(vMul(u,  halfW), vMul(v, -halfH)));
    const p3 = vAdd(P, vAdd(vMul(u,  halfW), vMul(v,  halfH)));
    const p4 = vAdd(P, vAdd(vMul(u, -halfW), vMul(v,  halfH)));
    const di = vLen(vSub(Z, P));
    return {
      type: 'facet',
      id,
      P,
      S0: s0,
      Z,
      flat: false,
      di,
      clip: { kind: 'poly', pts3: [p1, p2, p3, p4] },
      front: 1,
      optics: makeReflect(refl),
    };
  }

  function buildProjector(input, cfg) {
    const env = input.envelope;
    const R = Math.min(env.half[1], env.half[2]);
    const xMin = env.center[0] - env.half[0];
    const xMax = env.center[0] + env.half[0];
    const keepOut = env.keepOut || 5;
    const src = input.source;
    const ax = src.axis || [1, 0, 0];
    const halfLen = 0.5 * (src.length || 0);
    const rad = src.radius || 0.7;
    const clrX = halfLen * Math.abs(ax[0]) + rad + keepOut + 1.0;
    const clrYZ = halfLen * Math.hypot(ax[1], ax[2]) + rad + keepOut + 1.0;
    const refl = input.limits.reflectivity;

    const m = 0.5;
    const Renv = R - m;
    const pBack = -(xMin + m);
    const f1Min = Math.min(pBack - 0.5, Math.max(clrX, 0.55 * clrYZ));
    const f1 = Math.max(f1Min, Math.min(pBack, pBack * cfg.f1Frac));

    const ior = cfg.ior;
    const depthTotal = xMax - xMin;
    let rLens = Renv * cfg.rLensFrac;
    let fLens = Math.max(22, Math.min(depthTotal * 0.46, cfg.fLensScale * Renv));
    const Rfront = (ior - 1) * fLens;
    const kfront = -ior * ior;
    const lensEdge = 2.0;
    const calcLens = (rl) => {
      const sag = RF.Geo.conicSag(Rfront, kfront, rl);
      const cy = cfg.cyRad / Math.max(20, rl);
      const bSag = cy >= 0 ? 0.5 * cy * rl * rl : 0;
      const cThick = sag + lensEdge + Math.max(0, -0.5 * cy * rl * rl);
      return { lensSagFront: sag, cyBack: cy, lensCenterThick: cThick, lensTotalDepth: cThick + bSag };
    };
    let L = calcLens(rLens);
    // For very wide/shallow housings, shrink rLens so lens thickness stays <= 38% of depth
    let guard = 0;
    while (L.lensTotalDepth > depthTotal * 0.38 && rLens > 18 && guard++ < 16) {
      rLens *= 0.90;
      L = calcLens(rLens);
    }
    const { lensSagFront, cyBack, lensCenterThick, lensTotalDepth } = L;

    const xLensFrontMax = (xMax - m - 0.5) - lensTotalDepth;
    let xF2 = Math.max(clrX + 4, xLensFrontMax - fLens + (cfg.dxF2 || 0));
    // For very narrow/deep housings, cap xF2 so the ellipsoid stays compact and bright
    const xF2Cap = Math.max(clrX + 12, 2.2 * Renv);
    let xLensFront = xLensFrontMax;
    if (xF2 > xF2Cap) {
      xF2 = xF2Cap;
      xLensFront = Math.min(xLensFrontMax, xF2 + fLens - (cfg.dxF2 || 0));
    }

    const f2 = f1 + xF2;
    const a = 0.5 * (f1 + f2);
    const c = 0.5 * (f2 - f1);
    const e = c / a;
    const kBowl = -e * e;
    const Rb = (1 - e * e) * a;
    const b = Math.sqrt(a * Rb);

    const tiltZ = fLens * Math.tan(cfg.zDeg * D2R);
    const tiltY = fLens * Math.tan(cfg.yDeg * D2R);
    const wLen = Math.hypot(xF2, tiltY, tiltZ);
    const Wbowl = [xF2 / wLen, tiltY / wLen, tiltZ / wLen];

    let rRimUse = Math.min(Renv - 1.5, b * 0.999, rLens * cfg.rBowlFrac);
    let xRimActual = -f1 + RF.Geo.conicSag(Rb, kBowl, rRimUse);
    if (xRimActual > xF2 - 1.0) {
      const s = Math.max(0.1, xF2 - 1.0 + f1);
      rRimUse = Math.min(rRimUse, Math.sqrt(Math.max(1, 2 * Rb * s - (1 + kBowl) * s * s)));
      xRimActual = -f1 + RF.Geo.conicSag(Rb, kBowl, rRimUse);
    }

    const surfaces = [];
    // 1. Main ellipsoidal reflector bowl (1 facet)
    surfaces.push({
      type: 'rev',
      id: 'bowl',
      O: [0, 0, 0],
      W: Wbowl,
      ref: [0, 0, 1],
      seg: { kind: 'conic', zv: -f1, R: Rb, k: kBowl, r0: 0, r1: rRimUse },
      front: -1,
      optics: makeReflect(refl),
    });

    // 2. Cut-off shield + semi-transparent sign filter band (cut-off..4.8U)
    // With the anamorphic lens (cyBack > 0), y < 0 on the shield projects to +H (right road edge)
    // and y > 0 projects to -H (left/oncoming side). Raising the shield edge on the left road
    // side (vCutRoadL = -0.80) relative to the right side (vCutRoadR = -0.15) keeps glare down
    // at 0.5U 1.5L to L while putting strong light on 1.5D 2R and the right shoulder.
    const zCutRoadR = -fLens * Math.tan(cfg.vCutRoadR * D2R);
    const zCutRoadL = -fLens * Math.tan(cfg.vCutRoadL * D2R);
    const yStep = fLens * Math.tan(cfg.hStep * D2R);
    const rShield = Math.min(Renv - 0.1, Math.max(rRimUse, rLens));
    const zSignBot = -fLens * Math.tan((cfg.vSignMax || 4.8) * D2R);

    const fRoadR = bandYZ('sign_R', xF2, rShield, zCutRoadR, zSignBot, -rShield, yStep, makeFilter(cfg.signT));
    const fRoadL = bandYZ('sign_L', xF2, rShield, zCutRoadL, zSignBot, yStep, rShield, makeFilter(cfg.signT));
    if (fRoadR) surfaces.push(fRoadR);
    if (fRoadL) surfaces.push(fRoadL);
    const wSB = Math.sqrt(Math.max(1, rShield * rShield - zSignBot * zSignBot)) * 0.995;
    surfaces.push(shieldStrip('shield_bot', xF2, rShield, -wSB, zSignBot, wSB, zSignBot, 12));

    // 3. Auxiliary chief-ray-centered facets (4 facets + 1 bowl = 5 of 10 max)
    const fyChief = (hDeg) => fLens * Math.tan(hDeg * D2R) * 0.90;
    const fzChief = (vDeg) => -fLens * Math.tan(vDeg * D2R);
    const xAuxMin = Math.max(clrX + 4, clrYZ + 1);
    const xAux = Math.max(xAuxMin, Math.min(xF2 - 12, xRimActual * 0.55));
    const sAux = (xLensFront - xAux) / Math.max(1, xLensFront - xF2);
    const makeCrossFacet = (id, tH, tV, hw, hh) => {
      const Z = [xF2, fyChief(tH), fzChief(tV)];
      const P = [xAux, Z[1] * sAux, Z[2] * sAux];
      return makeAimFacet(id, P, Z, hw, hh, refl);
    };
    const auxScale = Math.max(0.75, Math.min(1.5, Renv / 50));
    if (xAux > xAuxMin - 0.1 && xAux < xF2 - 6) {
      surfaces.push(makeCrossFacet('fg_L', -20.0, -4.0, cfg.fgSize * auxScale, cfg.fgSize * auxScale));
      surfaces.push(makeCrossFacet('fg_R',  20.0, -4.0, cfg.fgSize * auxScale, cfg.fgSize * auxScale));
      surfaces.push(makeCrossFacet('sg_L', -8.0, 4.0, cfg.sgSize * auxScale, cfg.sgSize * auxScale));
      surfaces.push(makeCrossFacet('sg_R',  8.0, 4.0, cfg.sgSize * auxScale, cfg.sgSize * auxScale));
    }

    // 4. Absorbing shroud tubes
    if (xF2 > xRimActual + 0.5) {
      surfaces.push(revAbsorbLine('shroud_rear', rRimUse, xRimActual, rShield, xF2));
    }
    if (xLensFront > xF2 + 0.5) {
      surfaces.push(revAbsorbLine('shroud_front', rShield, xF2, rLens, xLensFront + lensSagFront));
    }

    // 5. Anamorphic projection lens
    surfaces.push({
      type: 'lens',
      id: 'proj_lens',
      O: [xLensFront, 0, 0],
      W: [1, 0, 0],
      ref: [0, 0, 1],
      r: rLens,
      front: { z: 0, R: Rfront, k: kfront },
      back: cyBack !== 0 ? { z: lensCenterThick, curv: [0, cyBack, 0] } : { z: lensCenterThick },
      ior,
      fresnelT: 0.96,
    });

    return {
      surfaces,
      info: { f1, f2, e, rRimUse, fLens, rLens, cyBack, lensTotalDepth, xF2 },
    };
  }

  function evalSpecTrace(tr) {
    const spec = tr && tr.spec;
    if (!spec || !spec.rows) return -1e9;
    let fails = 0, unsure = 0, pen = 0;
    for (const r of spec.rows) {
      const isSup = typeof r.name === 'string' && r.name.indexOf('(bench)') >= 0;
      const w = isSup ? 0.5 : 1.0;
      if (r.verdict === 'fail') {
        fails += w;
        if (r.bound && Number.isFinite(r.value)) {
          const rel = Math.abs(r.value - r.bound) / Math.max(1e-3, Math.abs(r.bound));
          pen += Math.min(2.0, rel) * w * 2.0;
        }
      } else if (r.verdict === 'unsure') {
        unsure += 0.5 * w;
        if (r.bound && Number.isFinite(r.value)) {
          const rel = Math.abs(r.value - r.bound) / Math.max(1e-3, Math.abs(r.bound));
          if (rel < 0.10) pen += (0.10 - rel) * 4.0 * w;
        }
      }
      if (r.name === '0.86D 3.5L' && !r.isMin && r.bound && r.value > 10800) {
        pen += (r.value - 10800) / 1200 * 2.0;
      }
      if (r.name === '1.5D 2R' && r.isMin && r.bound && r.value < 16500) {
        pen += (16500 - r.value) / 1500 * 2.0;
      }
      if (r.name === '0.5U 1.5L to L' && !r.isMin && r.bound && r.value > 800) {
        pen += (r.value - 800) / 200 * 2.0;
      }
      if (r.name === '0.5U 1R–3R' && r.isMin && r.bound && r.value < 560) {
        pen += (560 - r.value) / 100 * 1.5;
      }
      if (r.name === '4U 8L' && r.isMin && r.bound && r.value < 80) {
        pen += (80 - r.value) / 20 * 1.0;
      }
      if (r.name === '4D 4R' && !r.isMin && r.bound && r.value > 11500) {
        pen += (r.value - 11500) / 1500 * 1.8;
      }
      if (r.name === 'Cut-off inclination' && r.value > 0.15) {
        pen += (r.value - 0.15) / 0.10 * 1.5;
      }
    }
    const expF = Number.isFinite(spec.expFails) ? spec.expFails : 0;
    const reachBonus = tr.road ? ((tr.road.right || 0) + (tr.road.left || 0)) * 0.04 : 0;
    const effBonus = Number.isFinite(spec.lmWindow) ? spec.lmWindow * 0.002 : 0;
    return -(fails * 15 + expF * 4.0 + unsure * 1.5 + pen) + reachBonus + effBonus;
  }

  RF.Solvers.register({
    id: 'projector-v11',
    name: 'Projector Low-Beam v11 (Adaptive)',
    version: '1.1',
    modes: ['spec', 'paint'],
    settings: [
      { key: 'minDistance', label: 'Min distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    ],
    solve(input, settings, tools) {
      const base = {
        f1Frac: 0.92,
        rLensFrac: 0.96,
        fLensScale: 1.0,
        rBowlFrac: 1.0,
        ior: 1.59,
        cyRad: 0.66,
        dxF2: -2.0,
        yDeg: 3.8,
        zDeg: 1.80,
        vCutRoadR: -0.15,
        vCutRoadL: -0.80,
        hStep: -0.5,
        signT: 0.036,
        vSignMax: 4.8,
        fgSize: 3.8,
        sgSize: 5.5,
      };

      let bestCfg = base;
      let bestScore = -1e12;
      let evals = 0;

      if (tools && typeof tools.trace === 'function') {
        const rays = 400000;
        const seed = input.seed || 1;
        // Stage 1: spread vs horizontal aim
        const candidates = [];
        for (const cyRad of [0.60, 0.66, 0.72]) {
          for (const yDeg of [3.2, 4.0, 4.8]) {
            candidates.push(Object.assign({}, base, { cyRad, yDeg }));
          }
        }
        for (const cfg of candidates) {
          const built = buildProjector(input, cfg);
          const tr = tools.trace(built.surfaces, { rays, bounces: 4, spec: true, road: true, seed });
          evals++;
          const sc = evalSpecTrace(tr);
          if (sc > bestScore) { bestScore = sc; bestCfg = cfg; }
        }
        // Stage 2: vertical tilt (efficiency vs 4D 4R) and focus offset
        const stage2 = [];
        for (const zDeg of [1.45, 1.80, 2.15]) {
          for (const dxF2 of [-2.0, -1.0]) {
            stage2.push(Object.assign({}, bestCfg, { zDeg, dxF2 }));
          }
        }
        for (const cfg of stage2) {
          const built = buildProjector(input, cfg);
          const tr = tools.trace(built.surfaces, { rays, bounces: 4, spec: true, road: true, seed });
          evals++;
          const sc = evalSpecTrace(tr);
          if (sc > bestScore) { bestScore = sc; bestCfg = cfg; }
        }
      }

      const finalBuilt = buildProjector(input, bestCfg);
      const info = finalBuilt.info;
      const notes = [
        `best: cyRad=${bestCfg.cyRad} yDeg=${bestCfg.yDeg} zDeg=${bestCfg.zDeg} dxF2=${bestCfg.dxF2} vCutRoadR=${bestCfg.vCutRoadR} vCutRoadL=${bestCfg.vCutRoadL} signT=${bestCfg.signT} (${evals} traces)`,
        `bowl f1=${info.f1.toFixed(1)} f2=${info.f2.toFixed(1)} e=${info.e.toFixed(3)} rRim=${info.rRimUse.toFixed(1)} | lens f=${info.fLens.toFixed(1)} r=${info.rLens.toFixed(1)} cy=${info.cyBack.toFixed(4)}`,
      ];
      return { surfaces: finalBuilt.surfaces, needs: { bounces: 4 }, notes };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
