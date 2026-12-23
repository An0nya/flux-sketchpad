/* Flux headlamp bench: gemini4helium-app-proj12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-gemini4helium-app-proj12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — Parametric multi-segment halogen projector low-beam solver (FMVSS 108 LB2V).
 *
 * Architecture (uses at most 10 reflecting surfaces: 1 conic bowl + up to 9 curved ellipsoidal facets):
 *   1. Main ellipsoidal reflector bowl (rev conic): captures the rear hemisphere around the bulb
 *      and focuses into the cut-off shield plane at F2, yawed slightly right (+1.5 deg) for RHT
 *      hotspot placement and 0.86D 3.5L glare margin.
 *   2. 9-segment ring of curved ellipsoidal facets around the forward cavity: captures side/forward
 *      bulb light that would otherwise hit the shroud and focuses each segment onto a targeted
 *      (H, V) location on the shield focal plane (hotspot at +2.0° R / -1.3° D, mid/wide wings,
 *      and far ±19.5° / -3.5° D wings for 4D 20L/R and tight bends).
 *   3. Convex hyperbolic front / toric back projection lens (`lens` element): exact on-axis
 *      vertical collimation (sharp cut-off) with dimensionless horizontal curvature
 *      (hCurv = kH / lensR) to blend the segments seamlessly across ±25° H.
 *   4. Multi-column convex cut-off shield at the lens focal plane: flat VOL left core
 *      (-4.2° to -0.5° H) for FMVSS gradient/inclination, drooped outer wings to suppress
 *      off-axis field-curvature glare above the horizon, and lumen-normalized overhead sign-light
 *      filter strips (ior = iorFront = 1, 0° to 4.5° U).
 *   5. Absorbing shroud tube and lens mask sealing unlensed stray light out of 10U–90U.
 *
 * All dimensions scale analytically from input.envelope, input.source, and input.limits.
 * Deterministic and self-contained; does not mutate global state.
 */
(function () {
  'use strict';

  const D2R = Math.PI / 180;

  function buildProjector(input, p) {
    const env = input.envelope;
    const src = input.source;
    const refl = input.limits.reflectivity;
    const maxFacets = Math.max(1, input.limits.maxFacets || 10);
    const margin = 0.5;

    const xBack = env.center[0] - env.half[0] + margin;
    const xFront = env.center[0] + env.half[0] - margin;
    const rEnv = Math.min(env.half[1], env.half[2]) - margin;
    const keepOut = (env.keepOut || 5) + 0.4;

    const sx = src.pos[0], sy = src.pos[1], sz = src.pos[2];
    const S0 = [sx, sy, sz];
    const rel = (pt) => [pt[0] + sx, pt[1] + sy, pt[2] + sz];
    const bMin = xBack - sx;   // negative (space behind bulb)
    const fMax = xFront - sx;  // positive (space in front of bulb)

    const surfaces = [];

    // 1. Main ellipsoidal reflector bowl parameters
    const backDist = Math.max(keepOut + 0.5, Math.min(Math.abs(bMin), p.backFrac * Math.abs(bMin)));
    const zv = -backDist;

    const lensR = Math.min(rEnv * 0.95, p.lensRFrac * rEnv);
    const ior = p.ior || 1.52;
    const hCurv = p.kH / Math.max(10, lensR);
    const sagBackMax = hCurv > 0 ? 0.5 * hCurv * lensR * lensR : 0;
    const edgeThick = 2.0;

    // Choose fLens proportional to envelope radius, capped to leave space for f2 and lens sag
    const fLens = Math.max(18, Math.min(rEnv * p.fLensRFrac, fMax * p.fLensFFrac));
    const Rfront = (ior - 1) * fLens;
    const kFront = -ior * ior;
    const sagFront = Math.abs(RF.Geo.conicSag(Rfront, kFront, lensR));
    const lensThick = edgeThick + sagFront;

    const availF2 = Math.max(20, fMax - fLens - lensThick - sagBackMax - 1.0);
    const f2 = Math.max(18, Math.min(availF2, rEnv * p.f2RFrac));

    const c = f2 / 2;
    const a = c - zv;
    const b = Math.sqrt(Math.max(1, a * a - c * c));
    const rimR = Math.min(rEnv * 0.94, b * p.rimFrac);
    const b2 = a * a - c * c;
    const R = b2 / a;
    const k = -(c * c) / (a * a);
    const rimX = zv + RF.Geo.conicSag(R, k, rimR);

    const xShield = f2 + (p.shieldDx || 0);
    let zFront = xShield + fLens;
    let zBack = zFront + lensThick;
    if (zBack + sagBackMax > fMax) {
      const shift = (zBack + sagBackMax) - fMax;
      zFront -= shift;
      zBack -= shift;
    }

    // Ensure lens front stays well ahead of bulb clearance
    const minLensFront = keepOut + 2.0;
    if (zFront < minLensFront) {
      const shift = minLensFront - zFront;
      zFront += shift;
      zBack += shift;
    }

    // 2. Projection lens: convex hyperbolic front + toric back
    surfaces.push({
      type: 'lens',
      id: 'lens',
      O: rel([0, 0, 0]),
      W: [1, 0, 0],
      r: lensR,
      front: { z: zFront, R: Rfront, k: kFront },
      back: hCurv !== 0 ? { z: zBack, curv: [0, hCurv, 0] } : { z: zBack },
      ior,
      fresnelT: 0.96,
    });

    // 3. Multi-column convex cut-off shield at x = xShield
    const dS = Math.max(10, zFront - xShield);
    const sW = rEnv * 0.98;
    const clampIn = (y, z) => {
      const r2 = sW * sW - y * y;
      const zm = r2 > 0 ? Math.sqrt(r2) : 0;
      return Math.max(-zm, Math.min(zm, z));
    };

    const vAt = (h) => {
      if (h >= 0.5 && h <= 3.5) return p.vRight;
      if (h >= -4.2 && h <= -0.5) return p.vLeft;
      if (h < -4.2) return p.vLeft - p.droopL * Math.min(1, (-4.2 - h) / 10);
      if (h > 3.5) return p.vRight - p.droopR * Math.min(1, (h - 3.5) / 10);
      const t = (h + 0.5) / 1.0;
      return p.vLeft + t * (p.vRight - p.vLeft);
    };

    const signVMax = p.signVMax || 4.5;
    const zSignBot = -dS * Math.tan(signVMax * D2R);
    const hBreaks = [-45, -14, -4.2, -0.5, 0.5, 3.5, 14, 45];
    const yBreaks = hBreaks.map((h, idx) => {
      if (idx === 0) return -sW * 0.95;
      if (idx === hBreaks.length - 1) return sW * 0.95;
      return Math.max(-sW * 0.92, Math.min(sW * 0.92, dS * Math.tan(h * D2R)));
    });

    for (let i = 0; i < yBreaks.length - 1; i++) {
      const y0 = yBreaks[i], y1 = yBreaks[i + 1];
      if (y1 - y0 < 0.05) continue;
      const h0 = hBreaks[i], h1 = hBreaks[i + 1];
      const zTop0 = clampIn(y0, -dS * Math.tan(vAt(h0) * D2R));
      const zTop1 = clampIn(y1, -dS * Math.tan(vAt(h1) * D2R));
      const hMid = (h0 + h1) / 2;
      const signT = hMid >= 0.5 ? p.signTR : hMid <= -0.5 ? p.signTL : (p.signTL + p.signTR) / 2;

      if (signT > 0 && Math.abs(y0) < sW * 0.8 && Math.abs(y1) < sW * 0.8) {
        const zb0 = clampIn(y0, zSignBot), zb1 = clampIn(y1, zSignBot);
        surfaces.push({
          type: 'plane',
          id: `sf${i}`,
          P: rel([xShield, 0, 0]),
          n: [-1, 0, 0],
          clip: { kind: 'poly', pts3: [
            rel([xShield, y0, zTop0]),
            rel([xShield, y1, zTop1]),
            rel([xShield, y1, zb1]),
            rel([xShield, y0, zb0]),
          ] },
          optics: { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: signT, twoSided: true },
        });
        const zBot0 = clampIn(y0, -sW * 0.98), zBot1 = clampIn(y1, -sW * 0.98);
        surfaces.push({
          type: 'plane',
          id: `so${i}`,
          P: rel([xShield, 0, 0]),
          n: [-1, 0, 0],
          clip: { kind: 'poly', pts3: [
            rel([xShield, y0, zb0]),
            rel([xShield, y1, zb1]),
            rel([xShield, y1, zBot1]),
            rel([xShield, y0, zBot0]),
          ] },
          optics: { interaction: 'absorb', twoSided: true },
        });
      } else {
        const zBot0 = clampIn(y0, -sW * 0.98), zBot1 = clampIn(y1, -sW * 0.98);
        surfaces.push({
          type: 'plane',
          id: `so${i}`,
          P: rel([xShield, 0, 0]),
          n: [-1, 0, 0],
          clip: { kind: 'poly', pts3: [
            rel([xShield, y0, zTop0]),
            rel([xShield, y1, zTop1]),
            rel([xShield, y1, zBot1]),
            rel([xShield, y0, zBot0]),
          ] },
          optics: { interaction: 'absorb', twoSided: true },
        });
      }
    }

    // Main ellipsoidal bowl, yawed slightly right (+y on shield = H>0)
    const yaw = (p.bowlYaw || 0) * D2R;
    const Wbowl = [Math.cos(yaw), Math.sin(yaw), 0];
    // Clamp rimR slightly for yaw so bowl stays inside cylinder envelope
    const maxRimYaw = Math.max(5, rEnv * 0.94 - Math.abs(Math.sin(yaw)) * Math.max(0, Math.abs(rimX) + Math.abs(zv)));
    const rimRBowl = Math.min(rimR, maxRimYaw);
    surfaces.push({
      type: 'rev',
      id: 'bowl',
      O: rel([0, 0, 0]),
      W: Wbowl,
      seg: { kind: 'conic', zv, R, k, r0: 0.5, r1: rimRBowl },
      front: -1,
      optics: { interaction: 'reflect', reflectivity: refl },
    });

    // 4. Multi-segment ring of curved ellipsoidal facets catching forward/side bulb light
    const nRing = Math.max(0, Math.min(maxFacets - 1, p.ring.length));
    if (nRing > 0 && isFinite(rimX)) {
      const x0 = rimX + 1.0;
      const x1 = Math.min(xShield - 8.0, rimX + Math.max(15, f2 * p.ringLenFrac));
      if (x1 > x0 + 6.0) {
        const xm = (x0 + x1) / 2;
        const rf = Math.min(rEnv * 0.82, rimR * 0.95);
        const halfLen = (x1 - x0) / 2;

        for (let i = 0; i < nRing; i++) {
          const it = p.ring[i];
          const phi = it.phi * D2R;
          const P = rel([xm, rf * Math.cos(phi), rf * Math.sin(phi)]);
          const ys = dS * Math.tan(it.H * D2R);
          const zs = -dS * Math.tan(it.V * D2R);
          const Z = rel([xShield, ys, zs]);
          const di = Math.max(5, RF.V.dist(P, Z));
          const n = RF.V.norm(RF.V.add(RF.V.norm(RF.V.sub(S0, P)), RF.V.norm(RF.V.sub(Z, P))));
          const tangAz = [0, -Math.sin(phi), Math.cos(phi)];
          let t1 = RF.V.sub(tangAz, RF.V.mul(n, RF.V.dot(tangAz, n)));
          t1 = RF.V.norm(t1);
          const t2 = RF.V.norm(RF.V.cross(n, t1));
          const halfAz = (rf * Math.PI / nRing) * (it.w || 0.90);
          const halfAx = halfLen * (it.l || 0.94);

          const clampPt = (q) => {
            const dy = q[1] - sy, dz = q[2] - sz;
            const r = Math.hypot(dy, dz);
            const rMax = rEnv * 0.96;
            if (r > rMax) {
              const s = rMax / r;
              return [Math.max(xBack, Math.min(xFront, q[0])), sy + dy * s, sz + dz * s];
            }
            return [Math.max(xBack, Math.min(xFront, q[0])), q[1], q[2]];
          };

          const pts3 = [
            clampPt(RF.V.add(P, RF.V.add(RF.V.mul(t1, -halfAz), RF.V.mul(t2, -halfAx)))),
            clampPt(RF.V.add(P, RF.V.add(RF.V.mul(t1, halfAz), RF.V.mul(t2, -halfAx)))),
            clampPt(RF.V.add(P, RF.V.add(RF.V.mul(t1, halfAz), RF.V.mul(t2, halfAx)))),
            clampPt(RF.V.add(P, RF.V.add(RF.V.mul(t1, -halfAz), RF.V.mul(t2, halfAx)))),
          ];
          surfaces.push({
            type: 'facet',
            id: `f${i}`,
            P,
            S0,
            Z,
            flat: false,
            di,
            clip: { kind: 'poly', pts3 },
            optics: { interaction: 'reflect', reflectivity: refl },
          });
        }
      }
    }

    // 5. Absorbing shroud tube and lens mask
    const edgeZ = zFront + RF.Geo.conicSag(Rfront, kFront, lensR);
    if (isFinite(rimX) && edgeZ > rimX + 0.5) {
      surfaces.push({
        type: 'rev',
        id: 'shroud',
        O: rel([0, 0, 0]),
        W: [1, 0, 0],
        seg: { kind: 'line', r0: rEnv * 0.99, z0: rimX, r1: rEnv * 0.99, z1: edgeZ },
        front: -1,
        optics: { interaction: 'absorb', twoSided: true },
      });
    }
    if (lensR < rEnv * 0.97) {
      surfaces.push({
        type: 'rev',
        id: 'lensMask',
        O: rel([0, 0, 0]),
        W: [1, 0, 0],
        seg: { kind: 'line', r0: lensR, z0: edgeZ, r1: rEnv * 0.99, z1: edgeZ },
        front: -1,
        optics: { interaction: 'absorb', twoSided: true },
      });
    }

    return { surfaces, meta: { a, c, zv, rimR: rimRBowl, rimX, f2, xShield, zFront, zBack, lensR, fLens, dS, hCurv } };
  }

  RF.Solvers.register({
    id: 'proj-multi',
    name: 'Multi-segment halogen projector',
    version: '1.2',
    modes: ['paint', 'spec'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    ],
    solve(input, settings, tools) {
      // Scale overhead sign-light filter transmission inversely with bulb lumens
      // so 1,350-2,300 lm bulbs all clear 4U 8L/R & 0.5U 1R-3R while keeping skyCd < 625.
      const lm = (input.source && input.source.power) || 1700;
      const lmScale = Math.max(0.65, Math.min(1.25, 1700 / lm));

      // 9 curved ellipsoidal ring facets around the forward cavity (1 bowl + 9 = 10 reflecting surfaces)
      const ring9 = [
        { phi:   0, H:  19.5, V: -3.5, w: 0.90, l: 0.94 }, // far right (4D 20R, 75R)
        { phi:  40, H:  13.0, V: -1.9, w: 0.90, l: 0.94 }, // wide right (2D 12R, 15R)
        { phi:  80, H:   2.0, V: -1.3, w: 0.92, l: 0.94 }, // hotspot (1.5D 2R, 0.6D 1.3R)
        { phi: 120, H:   2.0, V: -1.3, w: 0.92, l: 0.94 }, // hotspot (1.5D 2R, straightR)
        { phi: 160, H: -13.0, V: -1.9, w: 0.90, l: 0.94 }, // wide left (2D 12L, 15L)
        { phi: 185, H: -19.5, V: -3.5, w: 0.90, l: 0.94 }, // far left (4D 20L, 75L)
        { phi: 225, H: -10.5, V: -1.9, w: 0.90, l: 0.94 }, // mid left (2D 9L, 150L)
        { phi: 265, H:   2.0, V: -1.3, w: 0.92, l: 0.94 }, // hotspot (1.5D 2R, straightR)
        { phi: 315, H:   8.5, V: -1.9, w: 0.90, l: 0.94 }, // mid right (2D 9R, 150R)
      ];

      const p = {
        backFrac: 0.94,
        rimFrac: 0.80,
        lensRFrac: 0.92,
        fLensRFrac: 0.86,
        fLensFFrac: 0.32,
        f2RFrac: 1.55,
        ringLenFrac: 0.65,
        ior: 1.52,
        kH: 0.90,        // dimensionless horizontal spread = hCurv * lensR
        bowlYaw: 1.5,    // slight rightward aim for US RHT hotspot / 0.86D 3.5L margin
        vLeft: -0.50,
        vRight: -0.10,
        droopL: 2.3,
        droopR: 1.6,
        signTL: 0.041 * lmScale,
        signTR: 0.050 * lmScale,
        signVMax: 4.5,
        ring: ring9,
      };

      const { surfaces, meta } = buildProjector(input, p);
      return {
        surfaces,
        needs: { bounces: 6 },
        notes: [
          `proj-multi v1.2: zv=${meta.zv.toFixed(1)} rimR=${meta.rimR.toFixed(1)} f2=${meta.f2.toFixed(1)} fL=${meta.fLens.toFixed(1)} hCurv=${meta.hCurv.toFixed(4)} signT=[${p.signTL.toFixed(3)},${p.signTR.toFixed(3)}]`,
        ],
      };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
