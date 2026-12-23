/* Flux headlamp bench: gemini4helium-app-hl-v14's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-gemini4helium-app-hl-v14--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — Free-form Multi-Facet Reflector (MFR) solver for US FMVSS 108 LB2V low beam.
 * Deterministic, self-contained, adapts to housing envelope (cylinder, ellipsoid, box),
 * bulb position (including off-center), and halogen filament dimensions. */
(function () {
  'use strict';

  const V = RF.V;
  const Geo = RF.Geo;
  const FF = RF.FarField;

  const D2R = Math.PI / 180;
  // RF.U.deepCopy uses JSON.parse(JSON.stringify(x)), which turns Infinity into null
  // (compiled as a FLAT mirror). 1e305 survives JSON and compiles as an exact paraboloid.
  const DI_PARAB = 1e305;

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
    const P = surf.P;
    for (const s of [1.0, 0.96, 0.92, 0.87, 0.81, 0.74, 0.65, 0.55, 0.45, 0.35]) {
      if (s < 1.0) {
        surf.clip.pts3 = origPts.map((q) => V.add(P, V.mul(V.sub(q, P), s)));
      }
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
    let xVis = 9.0;
    if (fixed && fixed.length) {
      const cap = fixed.find((s) => s.id === 'Mcap' || (s.optics && s.optics.interaction === 'absorb'));
      if (cap && cap.P) xVis = cap.P[0] - S[0] - 0.15;
    }
    xVis = Math.max(keepOut + 1.5, xVis);
    const zBot = xVis * Math.tan(9.5 * D2R);
    const zTop = xVis * Math.tan(62 * D2R);
    const yHalf = xVis * Math.tan(48 * D2R);
    const zBotSafe = Math.max(zBot, Math.sqrt(Math.max(0, (keepOut + 0.8) ** 2 - xVis ** 2)));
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
    const nSign = Math.min(signTargets.length, Math.max(0, maxFacets - 16));
    const mainBudget = Math.max(8, maxFacets - nSign);
    const nRings = params.nRings;
    const nSec = Math.floor(mainBudget / nRings);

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
        const t0 = Math.acos(Math.max(-1, Math.min(1, cA)));
        const t1 = Math.acos(Math.max(-1, Math.min(1, cB)));
        const tMid = 0.5 * (t0 + t1);
        const dMid = sphereDir(tMid, pMid);
        const rMid = Math.max(keepOut + 1.5, Math.min(parabDist(fBase, tMid), safeEnvDist(env, S, dMid, 0.94)));
        const P = V.madd(S, dMid, rMid);
        const sideScore = Math.abs(Math.cos(pMid));
        cells.push({ j, i, p0, p1, pMid, t0, t1, tMid, P, rMid, sideScore, sharp: sideScore * rMid });
      }
    }

    const bySharp = cells.slice().sort((a, b) => b.sharp - a.sharp);

    // Slight upward ramp from -1.8 to -3.2 compensates for larger filament dropoff on the left edge
    // of compact round housings while keeping wide ellipsoid housings flat within <= 0.1 deg.
    const vLC = params.vLeftCut;
    const vRC = params.vRightCut;

    const aimTargets = [
      // Tier 1: Sharpest side facets cover straightR, flat left VOL cut-off, and key bends
      { h: 1.5, v: vRC }, { h: 1.8, v: vRC }, { h: -3.2, v: vLC }, { h: 2.2, v: vRC },
      { h: -2.5, v: vLC - 0.02 }, { h: 5.5, v: vRC - 0.04 }, { h: -1.8, v: vLC - 0.08 }, { h: 1.2, v: vRC },
      { h: 8.0, v: vRC - 0.06 }, { h: -7.5, v: vLC - 0.02 }, { h: 11.5, v: vRC - 0.08 }, { h: -11.5, v: vLC - 0.04 },
      { h: 14.5, v: vRC - 0.10 }, { h: -14.5, v: vLC - 0.06 }, { h: 17.5, v: vRC - 0.12 }, { h: -17.5, v: vLC - 0.08 },
      { h: 2.6, v: vRC - 0.02 }, { h: -3.5, v: vLC + 0.12 }, { h: 6.8, v: vRC - 0.06 }, { h: -6.0, v: vLC },
      { h: 9.5, v: vRC - 0.08 }, { h: -9.5, v: vLC - 0.04 }, { h: 13.0, v: vRC - 0.10 }, { h: -13.0, v: vLC - 0.06 },
      { h: 16.0, v: vRC - 0.12 }, { h: -16.0, v: vLC - 0.08 }, { h: 2.0, v: vRC }, { h: 1.4, v: vRC },
      // Tier 2: Curve continuity & straight support
      { h: 1.6, v: vRC - 0.02 }, { h: 2.4, v: vRC - 0.04 }, { h: -5.5, v: vLC + 0.02 }, { h: 5.0, v: vRC - 0.06 },
      { h: 7.5, v: vRC - 0.08 }, { h: -8.0, v: vLC - 0.04 }, { h: 10.5, v: vRC - 0.10 }, { h: -10.5, v: vLC - 0.06 },
      { h: 13.5, v: vRC - 0.12 }, { h: -13.5, v: vLC - 0.08 }, { h: 16.5, v: vRC - 0.14 }, { h: -16.5, v: vLC - 0.10 },
      { h: 19.5, v: vRC - 0.18 }, { h: -19.5, v: vLC - 0.14 }, { h: 2.8, v: vRC - 0.04 }, { h: -2.8, v: vLC + 0.04 },
      // Tier 3: Wide fill & 2D 9/12/15 + 4D 20L/R
      { h: 12.0, v: vRC - 0.14 }, { h: -12.0, v: vLC - 0.10 }, { h: 15.0, v: vRC - 0.16 }, { h: -15.0, v: vLC - 0.12 },
      { h: 18.0, v: vRC - 0.20 }, { h: -18.0, v: vLC - 0.16 }, { h: 20.5, v: vRC - 0.30 }, { h: -20.5, v: vLC - 0.25 },
      { h: 8.5, v: vRC - 0.14 }, { h: -8.5, v: vLC - 0.10 }, { h: 6.0, v: vRC - 0.12 }, { h: -6.0, v: vLC - 0.10 },
      { h: 1.8, v: vRC - 0.08 }, { h: -11.5, v: vLC - 0.14 }, { h: 11.5, v: vRC - 0.14 }, { h: -4.8, v: vLC - 0.04 },
    ];

    const surfaces = [];
    let idx = 0;
    const padP = 0.004;

    for (let k = 0; k < bySharp.length; k++) {
      const c = bySharp[k];
      const aim = aimTargets[k % aimTargets.length];
      let hAim = aim.h;
      let vTopTarget = aim.v;

      // Slightly lower top/bottom facets to keep 0.5U clean
      if (c.sideScore < 0.45 && vTopTarget > -0.14) {
        vTopTarget = -0.14;
      }

      const cAngles = [
        [c.t0, c.p0 - padP], [c.t0, c.p1 + padP], [c.t1, c.p1 + padP], [c.t1, c.p0 - padP],
      ];
      const cornerDirs = cAngles.map(([th, ph]) => sphereDir(th, ph));
      const rGuesses = cAngles.map(([th, ph]) => {
        const cd = sphereDir(th, ph);
        return Math.max(keepOut + 1.5, Math.min(parabDist(fBase, th), safeEnvDist(env, S, cd, 0.94)));
      });

      let vAim = vTopTarget - 1.2;
      let Z = null, fq = null, corners = null;
      for (let it = 0; it < 6; it++) {
        const dirAim = FF.dirOf(hAim, vAim, conv);
        Z = V.madd(c.P, dirAim, 25000);
        fq = Geo.facetQuadric(c.P, S, Z, DI_PARAB);
        corners = cornerDirs.map((cd, m) => {
          const tProj = projectOntoFacet(fq, c.P, S, cd, rGuesses[m]);
          return V.madd(S, cd, tProj);
        });
        const vMax = facetVMax([c.P, ...corners], fq, c.P, fSamples, conv);
        if (!Number.isFinite(vMax)) break;
        const err = vTopTarget - vMax;
        vAim += err;
        if (Math.abs(err) < 0.01) break;
      }

      const surf = {
        type: 'facet',
        id: 'F' + (idx++),
        P: c.P, S0: S, Z, flat: false, di: DI_PARAB,
        clip: { kind: 'poly', pts3: corners },
        optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
      };
      const fitted = ensureInsideEnv(surf, env, S, keepOut, margin);
      if (fitted) surfaces.push(fitted);
    }

    // ALL dedicated overhead sign facets sit BELOW the optical axis (sin(phi) < 0, z < 0)
    // so Bvisor (above axis) NEVER shadows them!
    for (let s = 0; s < nSign; s++) {
      const st = signTargets[s];
      const th = Math.min(Math.max(thetaMinGlobal + 0.14, st.th || 0.74), thetaMax - 0.15);
      const dMid = sphereDir(th, st.phi);
      const rMid = Math.max(keepOut + 3.0, Math.min(parabDist(fBase, th) - 2.5, safeEnvDist(env, S, dMid, 0.86)));
      const P = V.madd(S, dMid, rMid);
      const dirAim = FF.dirOf(st.h, st.v, conv);
      const Z = V.madd(P, dirAim, 25000);
      const fq = Geo.facetQuadric(P, S, Z, DI_PARAB);
      const ex = V.inPlane(fq.n, [0, 0, 1]);
      const ey = V.cross(fq.n, ex);
      const corners = [
        [-st.hw, -st.hh], [st.hw, -st.hh], [st.hw, st.hh], [-st.hw, st.hh],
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

    return { surfaces, fBase };
  }

  RF.Solvers.register({
    id: 'mfr-lb2v',
    name: 'MFR LB2V (free-form)',
    version: '1.2',
    modes: ['paint'],
    settings: [],
    solve(input, settings, tools) {
      // ALL sign facets placed at z < 0 (phi in [-0.14..-0.58] or [3.28..3.92]) to stay clear of Bvisor!
      const signTargets = [
        { h: -8.0, v: 4.0, hw: 4.0, hh: 3.2, phi: -0.14, th: 0.72 },  // 4U 8L >= 64
        { h: 8.0,  v: 4.0, hw: 4.0, hh: 3.2, phi: 3.28,  th: 0.72 },  // 4U 8R >= 64
        { h: -4.0, v: 2.0, hw: 4.6, hh: 3.3, phi: -0.28, th: 0.74 },  // 2U 4L >= 135
        { h: -4.0, v: 0.0, hw: 5.8, hh: 3.8, phi: -0.44, th: 0.74 },  // H 4L >= 135
        { h: -8.0, v: 0.0, hw: 4.2, hh: 3.2, phi: -0.58, th: 0.74 },  // H 8L >= 64
        { h: 1.2,  v: 0.50, hw: 7.6, hh: 4.8, phi: 3.44,  th: 0.74 },  // 0.5U 1R-3R (left) >= 500
        { h: 2.8,  v: 0.50, hw: 7.6, hh: 4.8, phi: 3.60,  th: 0.74 },  // 0.5U 1R-3R (right) >= 500
        { h: 1.2,  v: 1.35, hw: 6.4, hh: 4.0, phi: 3.76, th: 0.74 },  // 1.5U 1R-3R (left) >= 200
        { h: 2.8,  v: 1.35, hw: 6.4, hh: 4.0, phi: 3.92, th: 0.74 },  // 1.5U 1R-3R (right) >= 200
      ];
      const params = {
        thetaMinDeg: 35,
        thetaMaxDeg: 162,
        nRings: 4,
        vLeftCut: -0.18,
        vRightCut: 0.04,
        signTargets,
      };
      const out = makeDesign(input, params);
      return {
        surfaces: out.surfaces,
        notes: ['v1.2 MFR: ' + out.surfaces.length + ' surfaces, fBase=' + out.fBase.toFixed(1) + ' mm'],
      };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
