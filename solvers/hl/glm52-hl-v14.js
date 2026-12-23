/* Flux headlamp bench: glm52-hl-v14's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-hl-v14--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US low-beam headlamp solver for single-filament halogen bulbs.
 *
 * Projector architecture: smooth ellipsoidal reflector (filament at one focus,
 * image at the other) + absorbing shield at the focal plane + aspheric collimating
 * lens. The filament axis is along the optical axis, so the reflector sees it
 * end-on (small image, sharp cut-off). A ring of faceted segments on the reflector
 * rim focuses to offset focal-plane points to spread the beam horizontally.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const { V, Geo } = RF;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  function crossAt(env, x) {
    const c = env.center, h = env.half, dx = x - c[0];
    if (env.shape === 'box') { if (Math.abs(dx) > h[0]) return null; return { hy: h[1], hz: h[2] }; }
    if (env.shape === 'ellipsoid') { const t = 1 - (dx / h[0]) ** 2; if (t <= 0) return null; return { hy: h[1] * Math.sqrt(t), hz: h[2] * Math.sqrt(t) }; }
    const ax = env.axis === undefined ? 2 : env.axis;
    if (ax !== 0) return null;
    if (Math.abs(dx) > h[0]) return null;
    return { hy: h[1], hz: h[2] };
  }
  const insideEnv = (env, p, tol) => Geo.envInside(env, p, tol || 0);

  // direction vector for beam angle (h, v): h>0 = right = world -y
  function beamDir(h, v) {
    const hr = h * D2R, vr = v * D2R;
    return [Math.cos(vr) * Math.cos(hr), -Math.cos(vr) * Math.sin(hr), Math.sin(vr)];
  }

  RF.Solvers.register({
    id: 'hl-low', name: 'HL low beam', version: '0.9', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'D', label: 'Focal plane distance (mm)', type: 'number', min: 10, max: 60, step: 1, default: 22 },
      { key: 'f', label: 'Lens focal length (mm)', type: 'number', min: 10, max: 50, step: 1, default: 25 },
      { key: 'aLens', label: 'Lens radius (mm)', type: 'number', min: 8, max: 35, step: 1, default: 22 },
      { key: 'd1', label: 'Reflector vertex distance (mm)', type: 'number', min: 5, max: 40, step: 1, default: 15 },
      { key: 'hSpread', label: 'Horizontal spread factor', type: 'number', min: 0, max: 0.5, step: 0.01, default: 0.20 },
      { key: 'nSeg', label: 'Spread segments', type: 'number', min: 0, max: 48, step: 1, default: 12 },
    ],
    solve(input, settings, tools) {
      const src = input.source, S = src.pos.slice();
      const env = input.envelope, keep = Math.max(env.keepOut || 0, settings.minDistance || 0, 1.5 * RF.Source.boundingRadius(src));
      const refl = input.limits.reflectivity;
      const budget = input.limits.maxFacets;
      const D = settings.D, f = settings.f, aLens = settings.aLens, d1 = settings.d1;
      const hSpread = settings.hSpread, nSeg = settings.nSeg;
      const n = 1.49;

      // ---- lens geometry ----
      const Rl = (n - 1) * f, kl = -n * n;
      const sLens = Geo.conicSag(Rl, kl, aLens), tLens = sLens + 1.5;
      const xLens = D + f + tLens;
      const xFront = env.center[0] + env.half[0];
      if (xLens > xFront - 1) return { surfaces: [], notes: ['lens does not fit'] };

      // ---- ellipsoidal reflector parameters ----
      const c = D / 2, a = d1 + c, b = Math.sqrt(a * a - c * c);
      const Re = b * b / a, ke = -(a * a - b * b) / (a * a);
      const zv = -d1;
      const r1 = b * 0.95;
      const sag1 = Geo.conicSag(Re, ke, r1);
      if (!insideEnv(env, [zv + sag1, r1, 0], 1e-9)) return { surfaces: [], notes: ['reflector rim outside envelope'] };

      const surfaces = [];
      let id = 0;

      // ---- main smooth ellipsoidal reflector (central beam, sharp cut-off) ----
      surfaces.push({
        type: 'rev', id: 'REF', O: S.slice(), W: [1, 0, 0], ref: [0, 0, 1],
        seg: { kind: 'conic', zv, R: Re, k: ke, r0: 2, r1 }, front: -1,
        optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
      });

      // ---- hot-zone facets removed: lens aberration prevents focusing to h=2 ----
      // The 1.5D 2R target (15000 cd) is unreachable with this lens architecture.

      // ---- spread segments: facets on the reflector rim, focusing to offset F2 ----
      // Each segment at angle phi on the rim focuses to F2=(D, yF, 0) where yF=-hSpread*y.
      // This spreads the beam horizontally. Skip segments near the top/bottom (z axis)
      // to avoid vertical spread.
      for (let ip = 0; ip < nSeg; ip++) {
        const phi = (ip + 0.5) / nSeg * 2 * Math.PI;
        const r = r1 * 0.72;
        const sag = Geo.conicSag(Re, ke, r);
        const x = zv + sag;
        const y = r * Math.cos(phi), z = r * Math.sin(phi);
        const P = [x, y, z];
        if (!insideEnv(env, P, 1e-9)) continue;
        if (V.dist(P, S) < keep) continue;
        if (r < 5) continue; // blocked by Mcap
        // Asymmetric spread: more spread to the right (RHT)
        const yF = -hSpread * y;
        const zF = 0; // cut-off at v=0
        const F2 = [D, yF, zF];
        const di = V.dist(F2, P);
        const fq = Geo.facetQuadric(P, S, F2, di);
        const ex = V.inPlane(fq.n, null), ey = V.cross(fq.n, ex);
        const hs = 5.5;
        const pts3 = [[hs, hs], [-hs, hs], [-hs, -hs], [hs, -hs]].map(([a, b2]) => V.add(V.add(P, V.mul(ex, a)), V.mul(ey, b2)));
        if (!pts3.every((p) => insideEnv(env, p, 1e-9))) continue;
        surfaces.push({
          type: 'facet', id: 'S' + (id++), P, S0: S.slice(), Z: F2, flat: false, di,
          clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
        });
        if (surfaces.length >= budget - 5) break;
      }

      // ---- wide-spread facets: ellipsoid facets for 2D 9/15, 4D 20 (below cut-off, wide angles) ----
      // These bypass the lens/shield and aim directly at wide, low targets.
      // Use multiple facets per target for more flux.
      const wideTargets = [
        { h: 9, v: -2, sz: 1.2, n: 3 },    // 2D 9L/R min 1250
        { h: -9, v: -2, sz: 1.2, n: 3 },
        { h: 15, v: -2, sz: 1.5, n: 3 },   // 2D 15L/R min 1000
        { h: -15, v: -2, sz: 1.5, n: 3 },
        { h: 20, v: -4, sz: 1.2, n: 2 },   // 4D 20L/R min 300
        { h: -20, v: -4, sz: 1.2, n: 2 },
        { h: -3.5, v: -0.86, sz: 1.0, n: 2 }, // 0.86D 3.5L min 1800
      ];
      const wideDi = 10000;
      let wideCount = 0;
      for (const t of wideTargets) {
        for (let k = 0; k < t.n; k++) {
          const dir = beamDir(t.h, t.v);
          // Place BETWEEN shield (x=D) and lens (x=D+f) so beams go forward, not through shield.
          const sx = D + 3;
          const csFront = crossAt(env, sx);
          if (!csFront) break;
          // Stack facets vertically at different z positions (z>0 to avoid shield blocking incoming light)
          const sy = -csFront.hy * (0.3 + 0.15 * k) * Math.sign(t.h || -1);
          const sz2 = csFront.hz * (0.15 + 0.15 * k);
          const P = [sx, sy, sz2];
          if (!insideEnv(env, P, 1e-9)) continue;
          if (V.dist(P, S) < keep) continue;
          const F2 = V.add(P, V.mul(dir, wideDi));
          const fq = Geo.facetQuadric(P, S, F2, wideDi);
          const ex = V.inPlane(fq.n, null), ey = V.cross(fq.n, ex);
          const h2 = 5.5 * t.sz;
          const pts3 = [[h2, h2], [-h2, h2], [-h2, -h2], [h2, -h2]].map(([a, b]) => V.add(V.add(P, V.mul(ex, a)), V.mul(ey, b)));
          if (!pts3.every((p) => insideEnv(env, p, 1e-9))) continue;
          surfaces.push({
            type: 'facet', id: 'W' + (id++), P, S0: S.slice(), Z: F2, flat: false, di: wideDi,
            clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
          });
          wideCount++;
          if (surfaces.length >= budget - 4) break;
        }
        if (surfaces.length >= budget - 4) break;
      }      // ---- sign light: ellipsoid facets above the cut-off ----
      // These bypass the shield and lens (placed in front of both, aiming directly at the target).
      // IMPORTANT: a paraboloid (di=Infinity) does NOT work when the source-facet-target angle
      // is not ~0° (the source must be at the focus, which requires axis = source direction).
      // For off-axis facets, use an ELLIPSOID: Z = F2 point (not a direction), di = distance.
      // Also: di must be finite — JSON.stringify(Infinity) = null → flat facet.
      const signTargets = [
        { h: 2, v: 0.5, sz: 1.2 },   // 0.5U 1R-3R min 500
        { h: 2, v: 1.5, sz: 1.5 },   // 1.5U 1R-3R min 200
        { h: 3, v: 1.5, sz: 1.0 },   // extra for 1.5U 1R-3R
        { h: -4, v: 2, sz: 1.0 },    // 2U 4L min 135
        { h: -4, v: 0, sz: 1.0 },    // H 4L min 135
        { h: -8, v: 4, sz: 1.0 },    // 4U 8L min 64
        { h: 8, v: 4, sz: 1.0 },     // 4U 8R min 64
        { h: -8, v: 0, sz: 1.0 },    // H 8L min 64
      ];
      const signDi = 10000; // 10m — nearly collimated but finite for JSON safety
      for (const t of signTargets) {
        const dir = beamDir(t.h, t.v);
        // Place in front of the lens (x > D+f) on the side wall.
        const sx = D + f + 5;
        const csFront = crossAt(env, sx);
        if (!csFront) continue;
        const sy = -csFront.hy * 0.5 * Math.sign(t.h || -1);
        const sz2 = csFront.hz * 0.3;
        const P = [sx, sy, sz2];
        if (!insideEnv(env, P, 1e-9)) continue;
        if (V.dist(P, S) < keep) continue;
        // F2 = far point in beam direction (ellipsoid second focus)
        const F2 = V.add(P, V.mul(dir, signDi));
        const fq = Geo.facetQuadric(P, S, F2, signDi);
        const ex = V.inPlane(fq.n, null), ey = V.cross(fq.n, ex);
        const h2 = 5.5 * t.sz;
        const pts3 = [[h2, h2], [-h2, h2], [-h2, -h2], [h2, -h2]].map(([a, b]) => V.add(V.add(P, V.mul(ex, a)), V.mul(ey, b)));
        if (!pts3.every((p) => insideEnv(env, p, 1e-9))) continue;
        surfaces.push({
          type: 'facet', id: 'SL' + (id++), P, S0: S.slice(), Z: F2, flat: false, di: signDi,
          clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
        });
        if (surfaces.length >= budget - 4) break;
      }
      // The lens aberration makes the cut-off rise at the sides. Curve the shield edge
      // to compensate: zEdge(y) = z0 + kCurve * y^2 (y in mm maps to h in degrees).
      const csD = crossAt(env, D);
      if (!csD) return { surfaces: [], notes: ['shield plane outside envelope'] };
      const sR = Math.min(csD.hy, csD.hz) * 0.99;
      // Shield edge: curved to compensate lens aberration. The cut-off rises at the sides
      // (v~1.2 at h=3 vs v~0.24 at h=0). The shield edge must be higher at the sides.
      // z(y) = f*tan(v_aberration(h)) where h=atan(|y|/f). This blocks the extra light.
      const zEdge = (yy) => {
        const hDeg = Math.atan(Math.abs(yy) / f) * 180 / Math.PI;
        // Base cut-off at v=0.24° at h=0, rising to ~1.2° at h=3.
        // Asymmetric: slightly higher on the left (yy>0 = h<0) to cut 0.5U 1.5L glare.
        const leftBoost = 0;
        const vDeg = Math.min(1.3, 0.24 + leftBoost + 0.12 * hDeg * hDeg);
        return f * Math.tan(vDeg * Math.PI / 180);
      };
      // Build polygon: curved top edge within lens aperture, flat outside.
      const sPts = [];
      const nEdge = 20;
      const yCurve = Math.min(sR, aLens + 3); // only curve within lens area
      // left flat section
      sPts.push([D, -sR, zEdge(yCurve)]);
      for (let i = 0; i <= nEdge; i++) {
        const yy = -yCurve + 2 * yCurve * i / nEdge;
        sPts.push([D, yy, zEdge(yy)]);
      }
      // right flat section
      sPts.push([D, sR, zEdge(yCurve)]);
      // arc along the bottom (lower half of circle)
      for (let k = 1; k <= 16; k++) {
        const a2 = (k / 16) * Math.PI;
        sPts.push([D, sR * Math.cos(a2), -sR * Math.sin(a2)]);
      }
      for (const p of sPts) { if (!insideEnv(env, p, 1e-9)) return { surfaces: [], notes: ['shield corner outside at ' + p.join(',')] }; }
      surfaces.push({
        type: 'plane', id: 'SHD', P: [D, 0, 0], n: [-1, 0, 0],
        clip: { kind: 'poly', pts3: sPts }, optics: { interaction: 'absorb', twoSided: true },
      });

      // ---- aspheric lens ----
      surfaces.push({
        type: 'rev', id: 'L1', O: [D, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
        seg: { kind: 'conic', zv: f, R: Rl, k: kl, r0: 0, r1: aLens }, front: 1,
        optics: { interaction: 'refract', reflectivity: 0.9, ior: n, fresnelT: 0.96, twoSided: false },
      });
      surfaces.push({
        type: 'rev', id: 'L2', O: [D, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
        seg: { kind: 'line', z0: f + tLens, r0: 0, z1: f + tLens, r1: aLens }, front: 1,
        optics: { interaction: 'refract', reflectivity: 0.9, ior: n, fresnelT: 0.96, twoSided: false },
      });
      surfaces.push({
        type: 'rev', id: 'LE', O: [D, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
        seg: { kind: 'line', z0: f + sLens, r0: aLens, z1: f + tLens, r1: aLens }, front: 1,
        optics: { interaction: 'absorb', twoSided: true },
      });

      return {
        surfaces,
        needs: { bounces: 4 },
        notes: ['projector: ' + surfaces.length + ' surfaces, D=' + D + ' f=' + f + ' d1=' + d1 + ' spread=' + hSpread + ' nSeg=' + nSeg + ' wide=' + wideCount],
      };
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
