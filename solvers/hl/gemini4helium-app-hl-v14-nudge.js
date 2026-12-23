/* Flux headlamp bench: gemini4helium-app-hl-v14-nudge's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-gemini4helium-app-hl-v14-nudge--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — Free-form Multi-Facet Reflector (MFR) solver for US FMVSS 108 LB2V low beam.
 * Deterministic, self-contained, adapts to housing envelope (cylinder, ellipsoid, box),
 * bulb position (including off-center), and halogen filament dimensions.
 *
 * v4.1:
 *  - Dual-shell reflector: main paraboloid + adaptive front-collar catcher ring for the
 *    forward-side escape cone, aimed away from 0.86D 3.5L (only right straight/curves & far left curves).
 *  - Radial-shrink fallback in ensureInsideEnv (never drops outer wing facets).
 *  - Fixed-radius overhead sign facets (rMid ≈ 28 mm, z < 0, clear of Bvisor) so their filament
 *    angular spread covers the full 0.5U/1.5U 1R-3R zones uniformly on BOTH compact and huge housings.
 *  - Compact absorbing sky hood placed near keepOut (blocks direct >9.2 deg sky leak without
 *    shadowing the upper reflector).
 */
(function () {
  'use strict';

  const V = RF.V;
  const Geo = RF.Geo;
  const FF = RF.FarField;

  const D2R = Math.PI / 180;
  // RF.U.deepCopy uses JSON.parse(JSON.stringify(x)), which turns Infinity into null
  // (compiled as a FLAT mirror). 1e305 survives JSON and compiles as an exact paraboloid.
  const DI_PARAB = 1e305;

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }

  function sphereDir(theta, phi) {
    const st = Math.sin(theta), ct = Math.cos(theta);
    return [ct, st * Math.cos(phi), st * Math.sin(phi)];
  }

  function quadricNormalAt(fq, P, X) {
    if (fq.flat) return fq.n;
    const d = V.sub(X, P);
    const A = fq.A;
    const g = [
      2 * (A[0] * d[0] + A[1] * d[1] + A[2] * d[2]) + fq.b[0],
      2 * (A[3] * d[0] + A[4] * d[1] + A[5] * d[2]) + fq.b[1],
      2 * (A[6] * d[0] + A[7] * d[1] + A[8] * d[2]) + fq.b[2],
    ];
    const gn = V.norm(g);
    return V.dot(gn, fq.n) >= 0 ? gn : V.neg(gn);
  }

  function filamentSamples(src, nAz) {
    const ax = V.norm(src.axis || [1, 0, 0]);
    const halfL = 0.5 * (src.length || 4.0);
    const rf = src.radius || 0.7;
    const [u1, u2] = V.basis(ax);
    const pts = [];
    for (let e = -1; e <= 1; e += 2) {
      const c = V.madd(src.pos, ax, e * halfL);
      for (let k = 0; k < nAz; k++) {
        const ang = (2 * Math.PI * k) / nAz;
        pts.push(V.add(c, V.add(V.mul(u1, rf * Math.cos(ang)), V.mul(u2, rf * Math.sin(ang)))));
      }
    }
    return pts;
  }

  function facetVMax(ptsOnSurf, fq, P, fSamples, conv) {
    let vMax = -Infinity;
    for (let i = 0; i < ptsOnSurf.length; i++) {
      const Q = ptsOnSurf[i];
      const n = quadricNormalAt(fq, P, Q);
      for (let j = 0; j < fSamples.length; j++) {
        const Sp = fSamples[j];
        const dIn = V.norm(V.sub(Q, Sp));
        const rOut = V.reflect(dIn, n);
        if (!(rOut[0] > 0.05)) continue;
        const hv = FF.hvOf(rOut, conv);
        if (hv[1] > vMax) vMax = hv[1];
      }
    }
    return vMax;
  }

  function projectOntoFacet(fq, P, S, dir, t0) {
    if (fq.flat) {
      const den = V.dot(dir, fq.n);
      if (Math.abs(den) < 1e-9) return t0;
      const t = V.dot(V.sub(P, S), fq.n) / den;
      return t > 0 ? t : t0;
    }
    const roots = Geo.quadricRay(fq.A, fq.b, P, S, dir);
    let best = t0, bestDiff = Infinity;
    for (const t of roots) {
      if (t > 0) {
        const diff = Math.abs(t - t0);
        if (diff < bestDiff) { bestDiff = diff; best = t; }
      }
    }
    return best;
  }

  function safeEnvDist(env, S, dir, marginFrac) {
    const iv = Geo.envInterval(env, S, dir);
    if (!iv || iv[1] <= 0) return 0;
    return iv[1] * marginFrac;
  }

  function parabDist(f, theta) {
    return (2 * f) / Math.max(0.08, 1 - Math.cos(theta));
  }

  function findSafeFocalLength(env, S, keepOut, thetaMax) {
    const backIv = Geo.envInterval(env, S, [-1, 0, 0]);
    const backDist = backIv ? Math.max(keepOut + 2, -backIv[0]) : 20;
    let f = backDist * 0.90;
    const minF = keepOut + 1.5;
    for (let k = 0; k < 24; k++) {
      const phi = (2 * Math.PI * k) / 24;
      for (const th of [thetaMax, 135 * D2R, 110 * D2R, 90 * D2R]) {
        const d = sphereDir(th, phi);
        const rMax = safeEnvDist(env, S, d, 0.92);
        const fLim = rMax * (1 - Math.cos(th)) / 2;
        if (fLim < f) f = fLim;
      }
    }
    return Math.max(minF, f);
  }

  function ensureInsideEnv(surf, env, S, keepOut, margin) {
    const origPts = surf.clip.pts3;
    const origP = surf.P;
    const origZ = surf.Z;
    for (const s of [1.0, 0.96, 0.92, 0.87, 0.81, 0.74, 0.65, 0.55, 0.45, 0.35]) {
      surf.P = origP;
      surf.Z = origZ;
      surf.clip.pts3 = s < 1.0 ? origPts.map((q) => V.add(origP, V.mul(V.sub(q, origP), s))) : origPts;
      let G;
      try { G = Geo.compile([surf]); } catch (e) { continue; }
      let ok = true;
      for (const poly of Geo.outline(G, 0)) {
        for (const p of poly) {
          if (!Geo.envInside(env, p, -margin) || V.dist(p, S) < keepOut + 0.1) {
            ok = false;
            break;
          }
        }
        if (!ok) break;
      }
      if (ok) return surf;
    }
    for (const rs of [0.90, 0.82, 0.74]) {
      const P2 = V.add(S, V.mul(V.sub(origP, S), rs));
      if (V.dist(P2, S) < keepOut + 1.0) continue;
      const aimDir = V.norm(V.sub(origZ, origP));
      surf.P = P2;
      surf.Z = V.madd(P2, aimDir, 25000);
      surf.clip.pts3 = origPts.map((q) => V.add(S, V.mul(V.sub(q, S), rs)));
      let G;
      try { G = Geo.compile([surf]); } catch (e) { continue; }
      let ok = true;
      for (const poly of Geo.outline(G, 0)) {
        for (const p of poly) {
          if (!Geo.envInside(env, p, -margin) || V.dist(p, S) < keepOut + 0.1) {
            ok = false;
            break;
          }
        }
        if (!ok) break;
      }
      if (ok) return surf;
    }
    return null;
  }

  function buildSkyVisor(env, S, keepOut, margin, fixed) {
    let xVis = keepOut + 0.55;
    if (fixed && fixed.length) {
      const cap = fixed.find((s) => s.id === 'Mcap' || (s.optics && s.optics.interaction === 'absorb'));
      if (cap && cap.P) xVis = Math.min(xVis, cap.P[0] - S[0] - 0.15);
    }
    xVis = Math.max(keepOut + 0.45, xVis);
    const zBot = xVis * Math.tan(9.2 * D2R);
    const zTop = xVis * Math.tan(62 * D2R);
    const yHalf = xVis * Math.tan(56 * D2R);
    const zBotSafe = Math.max(zBot, Math.sqrt(Math.max(0, (keepOut + 0.35) ** 2 - xVis ** 2)));
    const pts = [
      [S[0] + xVis, S[1] - yHalf, S[2] + zBotSafe],
      [S[0] + xVis, S[1] + yHalf, S[2] + zBotSafe],
      [S[0] + xVis, S[1] + yHalf, S[2] + zTop],
      [S[0] + xVis, S[1] - yHalf, S[2] + zTop],
    ];
    for (const p of pts) {
      if (!Geo.envInside(env, p, -margin) || V.dist(p, S) < keepOut + 0.2) return [];
    }
    return [{
      type: 'plane',
      id: 'Bvisor',
      P: [S[0] + xVis, S[1], S[2] + 0.5 * (zBotSafe + zTop)],
      n: [-1, 0, 0],
      clip: { kind: 'poly', pts3: pts },
      optics: { interaction: 'absorb' },
    }];
  }

  function makeDesign(input, params) {
    const src = input.source;
    const S = src.pos;
    const env = input.envelope;
    const spec = input.spec;
    const conv = (spec && spec.conv) || 'A';
    const maxFacets = (input.limits && input.limits.maxFacets) || 100;
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const keepOut = env.keepOut || 5;
    const margin = 5e-4 * Math.max(...env.half);
    const fSamples = filamentSamples(src, 8);

    const thetaMax = params.thetaMaxDeg * D2R;
    const thetaMinGlobal = params.thetaMinDeg * D2R;
    const fBase = findSafeFocalLength(env, S, keepOut, thetaMax);

    const signTargets = params.signTargets || [];
    const nSign = Math.min(signTargets.length, Math.max(0, maxFacets - 24));
    const nFrontTarget = params.nFront || 0;
    const nRings = params.nRings;

    function sectorThetaMin(phi) {
      let best = thetaMax - 0.15;
      for (let th = thetaMax; th >= thetaMinGlobal; th -= 0.015) {
        const d = sphereDir(th, phi);
        const rP = parabDist(fBase, th);
        const rE = safeEnvDist(env, S, d, 0.94);
        if (rP <= rE && rP >= keepOut + 1.5) {
          best = th;
        } else {
          break;
        }
      }
      return best;
    }

    let sumThStart = 0;
    const nProbe = 16;
    for (let k = 0; k < nProbe; k++) sumThStart += sectorThetaMin((2 * Math.PI * k) / nProbe);
    const meanThStartDeg = (sumThStart / nProbe) / D2R;
    const nFront = meanThStartDeg > 58 ? nFrontTarget : 0;

    const mainBudget = Math.max(8, maxFacets - nSign - nFront);
    const nSec = Math.floor(mainBudget / nRings);

    const cells = [];
    for (let j = 0; j < nSec; j++) {
      const p0 = (2 * Math.PI * j) / nSec;
      const p1 = (2 * Math.PI * (j + 1)) / nSec;
      const pMid = 0.5 * (p0 + p1);
      const thStart = Math.max(sectorThetaMin(p0), sectorThetaMin(pMid), sectorThetaMin(p1));
      if (thStart >= thetaMax - 0.05) continue;
      const cos0 = Math.cos(thStart), cos1 = Math.cos(thetaMax);
      for (let i = 0; i < nRings; i++) {
        const cA = cos0 + (cos1 - cos0) * (i / nRings);
        const cB = cos0 + (cos1 - cos0) * ((i + 1) / nRings);
        const t0 = Math.acos(clamp(cA, -1, 1));
        const t1 = Math.acos(clamp(cB, -1, 1));
        const tMid = 0.5 * (t0 + t1);
        const dMid = sphereDir(tMid, pMid);
        const rMid = Math.max(keepOut + 1.5, Math.min(parabDist(fBase, tMid), safeEnvDist(env, S, dMid, 0.94)));
        const P = V.madd(S, dMid, rMid);
        const sideScore = Math.abs(Math.cos(pMid));
        cells.push({ j, i, p0, p1, pMid, t0, t1, tMid, P, rMid, sideScore, sharp: sideScore * rMid });
      }
    }

    const bySharp = cells.slice().sort((a, b) => b.sharp - a.sharp);

    const vLC = params.vLeftCut;
    const vRC = params.vRightCut;
    // Small-housing boost on right hotspot facets ONLY (keeps left cut-off and 0.5U 1.5L untouched)
    const smallRBoost = clamp((19.5 - fBase) * 0.028, 0, 0.24);

    const aimTargets = [
      // Tier 1: Right-side reach/hotspot (h >= 1.6) paired with a laser-flat LEFT cut-off (-1.6..-4.6)
      { h: 1.6, v: vRC + smallRBoost * 0.5 }, { h: 2.0, v: vRC + smallRBoost }, { h: 1.8, v: vRC + smallRBoost }, { h: 2.4, v: vRC },
      { h: -2.0, v: vLC }, { h: -2.8, v: vLC }, { h: -5.2, v: vLC }, { h: -2.4, v: vLC },
      { h: -5.8, v: vLC }, { h: -1.6, v: vLC }, { h: 5.5, v: vRC - 0.04 }, { h: -6.0, v: vLC },
      { h: 8.0, v: vRC - 0.06 }, { h: -7.5, v: vLC }, { h: 11.5, v: vRC - 0.08 }, { h: -11.5, v: vLC - 0.02 },
      { h: 14.5, v: vRC - 0.10 }, { h: -14.5, v: vLC - 0.04 }, { h: 17.5, v: vRC - 0.12 }, { h: -17.5, v: vLC - 0.06 },
      { h: 2.8, v: vRC - 0.02 }, { h: 6.8, v: vRC - 0.06 }, { h: -6.5, v: vLC }, { h: 9.5, v: vRC - 0.08 },
      { h: -9.5, v: vLC - 0.02 }, { h: 13.0, v: vRC - 0.10 }, { h: -13.0, v: vLC - 0.04 }, { h: 16.0, v: vRC - 0.12 },
      // Tier 2: Curve continuity & straight support
      { h: -16.0, v: vLC - 0.06 }, { h: 1.9, v: vRC }, { h: 2.2, v: vRC - 0.02 }, { h: -4.0, v: vLC },
      { h: 5.0, v: vRC - 0.06 }, { h: -5.0, v: vLC }, { h: 7.5, v: vRC - 0.08 }, { h: -8.0, v: vLC - 0.02 },
      { h: 10.5, v: vRC - 0.10 }, { h: -10.5, v: vLC - 0.04 }, { h: 13.5, v: vRC - 0.12 }, { h: -13.5, v: vLC - 0.06 },
      { h: 16.5, v: vRC - 0.14 }, { h: -16.5, v: vLC - 0.08 }, { h: 19.5, v: vRC - 0.16 }, { h: -19.5, v: vLC - 0.12 },
      // Tier 3: Wide fill & 2D 9/12/15 + 4D 20L/R
      { h: 12.0, v: vRC - 0.14 }, { h: -12.0, v: vLC - 0.08 }, { h: 15.0, v: vRC - 0.16 }, { h: -15.0, v: vLC - 0.10 },
      { h: 18.0, v: vRC - 0.18 }, { h: -18.0, v: vLC - 0.14 }, { h: 20.5, v: vRC - 0.25 }, { h: -20.5, v: vLC - 0.20 },
      { h: 8.5, v: vRC - 0.12 }, { h: -8.5, v: vLC - 0.08 }, { h: 6.0, v: vRC - 0.10 }, { h: -6.0, v: vLC - 0.08 },
      { h: 1.7, v: vRC - 0.04 }, { h: -11.5, v: vLC - 0.10 }, { h: 11.5, v: vRC - 0.12 }, { h: -4.8, v: vLC - 0.02 },
    ];

    const surfaces = [];
    let idx = 0;
    const padP = 0.004;

    function buildFacetFromAngles(id, t0, t1, p0, p1, rAt, hAim, vTopTarget) {
      const tMid = 0.5 * (t0 + t1);
      const pMid = 0.5 * (p0 + p1);
      const dMid = sphereDir(tMid, pMid);
      const P = V.madd(S, dMid, rAt(tMid, pMid));
      const cAngles = [
        [t0, p0 - padP], [t0, p1 + padP], [t1, p1 + padP], [t1, p0 - padP],
      ];
      const cornerDirs = cAngles.map(([th, ph]) => sphereDir(th, ph));
      const rGuesses = cAngles.map(([th, ph]) => rAt(th, ph));

      let vAim = vTopTarget - 1.2;
      let Z = null, fq = null, corners = null;
      for (let it = 0; it < 10; it++) {
        const dirAim = FF.dirOf(hAim, vAim, conv);
        Z = V.madd(P, dirAim, 25000);
        fq = Geo.facetQuadric(P, S, Z, DI_PARAB);
        corners = cornerDirs.map((cd, m) => {
          const tProj = projectOntoFacet(fq, P, S, cd, rGuesses[m]);
          return V.madd(S, cd, tProj);
        });
        const vMax = facetVMax([P, ...corners], fq, P, fSamples, conv);
        if (!Number.isFinite(vMax)) break;
        const err = vTopTarget - vMax;
        vAim += err;
        if (Math.abs(err) < 0.01) break;
      }
      const surf = {
        type: 'facet',
        id,
        P, S0: S, Z, flat: false, di: DI_PARAB,
        clip: { kind: 'poly', pts3: corners },
        optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
      };
      return ensureInsideEnv(surf, env, S, keepOut, margin);
    }

    const rMain = (th, ph) => Math.max(keepOut + 1.5, Math.min(parabDist(fBase, th), safeEnvDist(env, S, sphereDir(th, ph), 0.94)));
    for (let k = 0; k < bySharp.length; k++) {
      const c = bySharp[k];
      const aim = aimTargets[k % aimTargets.length];
      let vTopTarget = aim.v;
      if (c.sideScore < 0.45 && vTopTarget > vLC) vTopTarget = vLC;
      const fitted = buildFacetFromAngles('F' + (idx++), c.t0, c.t1, c.p0, c.p1, rMain, aim.h, vTopTarget);
      if (fitted) surfaces.push(fitted);
    }

    // Front-collar catcher ring: captures the escaped cone [30 deg .. thStart] on wide/deep housings.
    // Strictly avoids aiming at h in [-5, 0] so it NEVER spikes 0.86D 3.5L or lifts 1.5L!
    if (nFront > 0) {
      const fAims = [
        { h: 2.0, v: vRC - 0.14 }, { h: -7.5, v: vLC - 0.14 }, { h: 6.5, v: vRC - 0.14 }, { h: -11.0, v: vLC - 0.16 },
        { h: 10.5, v: vRC - 0.16 }, { h: -14.5, v: vLC - 0.16 }, { h: 14.0, v: vRC - 0.18 }, { h: -18.0, v: vLC - 0.18 },
        { h: 17.5, v: vRC - 0.20 }, { h: -9.0, v: vLC - 0.14 }, { h: 8.5, v: vRC - 0.16 }, { h: 3.2, v: vRC - 0.14 },
      ];
      const rCollar = (th, ph) => Math.max(keepOut + 2.0, safeEnvDist(env, S, sphereDir(th, ph), 0.90));
      for (let m = 0; m < nFront; m++) {
        const p0 = (2 * Math.PI * m) / nFront;
        const p1 = (2 * Math.PI * (m + 1)) / nFront;
        const pMid = 0.5 * (p0 + p1);
        const thHi = Math.max(sectorThetaMin(p0), sectorThetaMin(pMid), sectorThetaMin(p1)) - 0.02;
        const thLo = Math.max(30 * D2R, thHi - 0.65);
        if (thHi - thLo < 0.12) continue;
        const aim = fAims[m % fAims.length];
        const fitted = buildFacetFromAngles('C' + m, thLo, thHi, p0, p1, rCollar, aim.h, aim.v);
        if (fitted) surfaces.push(fitted);
      }
    }

    // Overhead sign facets placed BELOW optical axis (z < 0, clear of Bvisor) at a bounded
    // radius (~32 mm clamped to env/keepOut) so their filament angular spread ALWAYS covers
    // 0.5U 1R-3R and 1.5U 1R-3R smoothly even on huge housings like big-ellip-h7!
    for (let s = 0; s < nSign; s++) {
      const st = signTargets[s];
      const th = Math.min(Math.max(thetaMinGlobal + 0.14, st.th || 0.74), thetaMax - 0.15);
      const dMid = sphereDir(th, st.phi);
      const rEnvCap = safeEnvDist(env, S, dMid, 0.85);
      const rMid = clamp(32, keepOut + 4.0, Math.min(rEnvCap, Math.max(keepOut + 4.0, parabDist(fBase, th) - 2.5)));
      const rScale = clamp(rMid / 32, 0.55, 1.35);
      const hw = st.hw * rScale;
      const hh = st.hh * rScale;
      const P = V.madd(S, dMid, rMid);
      const dirAim = FF.dirOf(st.h, st.v, conv);
      const Z = V.madd(P, dirAim, 25000);
      const fq = Geo.facetQuadric(P, S, Z, DI_PARAB);
      const ex = V.inPlane(fq.n, [0, 0, 1]);
      const ey = V.cross(fq.n, ex);
      const corners = [
        [-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh],
      ].map(([u, v]) => {
        const q = V.add(P, V.add(V.mul(ex, u), V.mul(ey, v)));
        const dq = V.norm(V.sub(q, S));
        const tProj = projectOntoFacet(fq, P, S, dq, rMid);
        return V.madd(S, dq, tProj);
      });
      const surf = {
        type: 'facet',
        id: 'S' + s,
        P, S0: S, Z, flat: false, di: DI_PARAB,
        clip: { kind: 'poly', pts3: corners },
        optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
      };
      const fitted = ensureInsideEnv(surf, env, S, keepOut, margin);
      if (fitted) surfaces.push(fitted);
    }

    const visor = buildSkyVisor(env, S, keepOut, margin, input.fixed);
    for (const v of visor) surfaces.push(v);

    return { surfaces, fBase, meanThStartDeg, nFront };
  }

  RF.Solvers.register({
    id: 'mfr-lb2v',
    name: 'MFR LB2V (free-form)',
    version: '5.4',
    modes: ['paint'],
    settings: [],
    solve(input, settings, tools) {
      // Base half-sizes calibrated for rMid ≈ 32 mm (scales cleanly with rMid / 32)
      const signTargets = [
        { h: -8.0, v: 4.0, hw: 3.1, hh: 2.5, phi: -0.14, th: 0.72 },
        { h: 8.0,  v: 4.0, hw: 3.1, hh: 2.5, phi: 3.28,  th: 0.72 },
        { h: -4.0, v: 2.0, hw: 3.6, hh: 2.7, phi: -0.28, th: 0.74 },
        { h: -4.0, v: 0.0, hw: 4.5, hh: 3.0, phi: -0.44, th: 0.74 },
        { h: -8.0, v: 0.0, hw: 3.3, hh: 2.5, phi: -0.58, th: 0.74 },
        { h: 1.8,  v: -0.32, hw: 7.6, hh: 3.8, phi: 3.44, th: 0.74 },
        { h: 2.8,  v: -0.32, hw: 7.6, hh: 3.8, phi: 3.60, th: 0.74 },
        { h: 1.6,  v: 0.55, hw: 4.5, hh: 2.2, phi: 3.76, th: 0.74 },
        { h: 2.6,  v: 0.55, hw: 4.5, hh: 2.2, phi: 3.92, th: 0.74 },
      ];
      const params = {
        thetaMinDeg: 30,
        thetaMaxDeg: 168,
        nRings: 4,
        nFront: 12,
        vLeftCut: -0.18,
        vRightCut: 0.50,
        signTargets,
      };
      const out = makeDesign(input, params);
      return {
        surfaces: out.surfaces,
        notes: [`v4.4 MFR: ${out.surfaces.length} surfs, fBase=${out.fBase.toFixed(1)}, thStart=${out.meanThStartDeg.toFixed(1)}, collar=${out.nFront}`],
      };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
