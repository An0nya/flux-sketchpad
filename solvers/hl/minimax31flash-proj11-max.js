/* Flux headlamp bench: minimax31flash-proj11-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-minimax31flash-proj11-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* US low-beam projector-module solver.
 *
 * A split paraboloid feeds a positive toric projector lens.  A segmented
 * absorber at the pupil removes the upper field; a direct-light stop and
 * stigmatic/overhead facets provide the bright road hotspot and the small
 * amounts of light required at overhead-sign points.
 *
 * The transverse hardware is scaled down below the reference 120 mm housing
 * so that the complete optical train remains inside smaller cylinders.  At
 * and above the reference diameter the measured reference geometry is used.
 */
(function () {
  'use strict';
  const RF = globalThis.RF;
  if (!RF || !RF.Solvers) throw new Error('Flux solver environment is not available');
  const D2R = Math.PI / 180;

  function design(input) {
    const src = input.source;
    const env = input.envelope;
    const pos = (src.pos || [0, 0, 0]).slice();
    const W = [1, 0, 0];
    const ref = [0, 0, 1];

    // Radial half-width of the cylindrical module.  All returned coordinates
    // are relative to the fixed bulb position.
    const Renv = env.shape === 'cylinder'
      ? Math.min(env.half[(env.axis + 1) % 3], env.half[(env.axis + 2) % 3])
      : Math.min(env.half[1], env.half[2]);
    const scale = Math.min(1, Renv / 60);

    // Paraboloid.  r0 leaves a small axial clearance for the filament.
    // The fitted curve reproduces the measured HB3 geometry at Renv=60 mm.
    const fp = Math.max(13, Math.min(20, 8 + Renv / 6));
    const rBowl = Math.min(44, 24 + 0.32 * Renv);
    const r0 = 10.5;
    const xRim = -fp + rBowl * rBowl / (4 * fp);

    // Toric biconvex lens: a weak horizontal power gives a broad road pattern,
    // while a stronger vertical power keeps the beam shallow (less foreground).
    const n = 1.49;
    const fx = 105;
    const fy = Math.max(165, Math.min(270, Renv * 3.67));
    // curv[0] is along ref (vertical), curv[1] is horizontal.
    const sumX = 1 / ((n - 1) * fy);
    const sumY = 1 / ((n - 1) * fx);
    const lensR = Math.min(Renv * 0.94, rBowl + 2);
    const sagX = 0.5 * (sumX / 2) * lensR * lensR;
    const sagY = 0.5 * (sumY / 2) * lensR * lensR;
    const centreT = 2 * Math.max(sagX, sagY) + 1.0;

    // Retain a compact optical train in shallow housings.  This also keeps
    // the lens clear of the fixed bulb.
    const xLens = Math.max(34, xRim + 24);
    const d = Math.min(fy - 8, Math.max(23, centreT + sagX + 2));

    // At the cutoff plate, transverse coordinates are (f-d) tan(angle).
    const zAtV = (v) => -(fy - d) * Math.tan(v * D2R);
    const vc = (y) => {
      if (y >= 2 * scale && y <= 12 * scale) return 5; // raised right-hand band
      if (y >= 12 * scale) return 0;                  // hard right cutoff
      return 1;                                       // low cutoff elsewhere
    };
    const hs = [-39 * scale, 2 * scale, 12 * scale, 39 * scale];
    const zBot = -45 * scale;
    const at = (x, y, z) => [pos[0] + x, pos[1] + y, pos[2] + z];
    const surfaces = [];

    // Split the paraboloid into upper and lower half-patches.  The upper
    // branch is tilted down, so it does not form a second bright upper lobe.
    const addHalf = (baseId, upper, tilt) => {
      const nAx = [Math.cos(tilt), 0, -Math.sin(tilt)];
      const ex = [Math.sin(tilt), 0, Math.cos(tilt)];
      const ey = [
        nAx[1] * ex[2] - nAx[2] * ex[1],
        nAx[2] * ex[0] - nAx[0] * ex[2],
        nAx[0] * ex[1] - nAx[1] * ex[0]
      ];
      const V = at(-fp * nAx[0], 0, -fp * nAx[2]);
      const point = (rr, a) => {
        const u = rr * Math.cos(a);
        const v = rr * Math.sin(a);
        return [
          V[0] + ex[0] * u + ey[0] * v,
          V[1] + ex[1] * u + ey[1] * v,
          V[2] + ex[2] * u + ey[2] * v
        ];
      };
      const a0 = upper ? 0 : Math.PI;
      for (let j = 0; j < 2; j++) {
        const b0 = a0 + Math.PI * j / 2;
        const b1 = a0 + Math.PI * (j + 1) / 2;
        surfaces.push({
          type: 'quad', id: baseId + '-' + j, group: 'A', P: V, n: nAx, ref: ex,
          curv: [1 / (2 * fp), 1 / (2 * fp), 0, 0],
          clip: { kind: 'poly', pts3: [point(rBowl, b0), point(rBowl, b1), point(r0, b1), point(r0, b0)] },
          optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false }
        });
      }
    };
    addHalf('reflector-upper', true, 2 * D2R);
    addHalf('reflector-lower', false, 0.75 * D2R);

    // Annular stop close to the bulb: it removes most direct forward light,
    // while its tiny central hole supplies an axial component of the hotspot.
    surfaces.push({
      type: 'rev', id: 'direct-light-stop', group: 'M', O: at(13, 0, 0), W, ref,
      seg: { kind: 'line', r0: 0, r1: 14, z0: 0, z1: 0 }, front: 1,
      optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true }
    });

    // Black upper-boundary panels between lens and focus.
    const xMask = xLens + d;
    for (let i = 0; i < hs.length - 1; i++) {
      const h0 = hs[i];
      const h1 = hs[i + 1];
      const ya = Math.min(h0, h1);
      const yb = Math.max(h0, h1);
      const z0 = zAtV(vc((h0 + h1) / 2));
      surfaces.push({
        type: 'plane', id: 'cutoff-' + i, group: 'M', P: at(xMask, 0, 0), n: W,
        clip: { kind: 'poly', pts3: [at(xMask, ya, zBot), at(xMask, yb, zBot), at(xMask, yb, z0), at(xMask, ya, z0)] },
        optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true }
      });
    }

    surfaces.push({
      type: 'lens', id: 'projector-lens', group: 'L', O: at(xLens, 0, 0), W, ref,
      r: lensR, ior: n, fresnelT: 0.96,
      front: { z: 0, curv: [sumX / 2, sumY / 2, 0] },
      back: { z: centreT, curv: [-sumX / 2, -sumY / 2, 0] }
    });

    // Four small stigmatic facets put controlled bright spots on the 1.5D 2R
    // hotspot.  Their second focus is the corresponding point at the target.
    const far = input.target.distance || 25000;
    const hotH = 2 * D2R;
    const hotV = -2.0 * D2R;
    const Zhot = [
      pos[0] + far,
      pos[1] - far * Math.tan(hotH),
      pos[2] + far * Math.tan(hotV)
    ];
    const hotP = [
      at(35 * scale, -48.9 * scale, -20 * scale),
      at(35 * scale, 48.9 * scale, -20 * scale),
      at(35 * scale, 0, 51.9 * scale),
      at(35 * scale, 0, -51.9 * scale)
    ];
    hotP.forEach((P, i) => surfaces.push({
      type: 'facet', id: 'hotspot-facet-' + i, group: 'A',
      P, S0: pos, Z: Zhot, flat: false,
      di: Math.hypot(Zhot[0] - P[0], Zhot[1] - P[1], Zhot[2] - P[2]),
      clip: { kind: 'rect', hx: 12 * scale, hy: 12 * scale, ref: [0, 0, 1] },
      optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false }
    }));

    // Two small overhead-sign facets provide the FMVSS minimum points without
    // opening the broad upper cutoff.  These use the last two facet slots.
    const overhead = [
      { P: at(35 * scale, -40 * scale, 30 * scale), h: -8, v: 4 },
      { P: at(35 * scale, -50 * scale, 10 * scale), h: -4, v: 2 }
    ];
    overhead.forEach((o, i) => {
      const Z = [
        pos[0] + far,
        pos[1] - far * Math.tan(o.h * D2R),
        pos[2] + far * Math.tan(o.v * D2R)
      ];
      surfaces.push({
        type: 'facet', id: 'overhead-facet-' + i, group: 'A',
        P: o.P, S0: pos, Z, flat: false,
        di: Math.hypot(Z[0] - o.P[0], Z[1] - o.P[1], Z[2] - o.P[2]),
        clip: { kind: 'rect', hx: 5 * scale, hy: 5 * scale, ref: [0, 0, 1] },
        optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false }
      });
    });

    return {
      surfaces,
      needs: { bounces: 4 },
      notes: [
        'paraboloid f=' + fp.toFixed(1) + ' mm; toric projector lens fx/fy=' +
          fx.toFixed(1) + '/' + fy.toFixed(1) + ' mm',
        '10 reflecting surfaces; lens and absorbers are free'
      ]
    };
  }

  RF.Solvers.register({
    id: 'halogen-projector-v1',
    name: 'Halogen projector low beam (v1)',
    version: '1.3.0',
    modes: ['paint'],
    settings: [],
    solve(input) { return design(input); }
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
