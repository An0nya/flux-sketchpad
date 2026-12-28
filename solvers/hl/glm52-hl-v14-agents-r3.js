/* Flux headlamp bench: glm52-hl-v14-agents-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-hl-v14-agents-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — single-filament halogen low-beam solver (FMVSS LB2V).
 * v0.16: paraboloid facets (di=1e15), upper+side only, no lower facets.
 *
 * Key fix: di must be large FINITE (1e15), not Infinity (JSON turns Infinity→null→flat).
 *
 * The upper-spread points (4U 8L/R, 2U 4L, etc.) have very low mins (64-500 cd).
 * They get light from the natural spread of the paraboloid images and from
 * slightly mis-aimed side facets. Lower facets are NOT used (they create glare).
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const { V, Geo } = RF;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  function dirAt(th, ph) {
    const s = Math.sin(th), c = Math.cos(th);
    return [-c, s * Math.sin(ph), s * Math.cos(ph)];
  }

  function vShiftAt(Pedge, S, dAim, L, rf) {
    const dInc = V.norm(V.sub(Pedge, S));
    const n = V.norm(V.add(V.mul(dInc, -1), dAim));
    const refl = (Sp) => {
      const d = V.norm(V.sub(Pedge, Sp));
      const dot = V.dot(d, n);
      return V.sub(d, V.mul(n, 2 * dot));
    };
    const vAng = (d) => Math.atan2(d[2], d[0]) * R2D;
    const vc = vAng(refl(S));
    let maxV = vc;
    for (let ai = 0; ai < 72; ai++) {
      const a = ai * 5 * D2R;
      const pt = [S[0] - L / 2, S[1] + Math.cos(a) * rf, S[2] + Math.sin(a) * rf];
      const v = vAng(refl(pt));
      if (v > maxV) maxV = v;
    }
    return maxV - vc;
  }

  RF.Solvers.register({
    id: 'hl-lowbeam', name: 'HL low beam (FMVSS LB2V)', version: '0.16', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    ],
    solve(input, s) {
      const conv = (input.spec && input.spec.conv) || 'A';
      const refl = input.limits.reflectivity;
      const budget = input.limits.maxFacets;
      const env = input.envelope, S = input.source.pos.slice();
      const src = input.source;
      const Lfil = src.length || 4.5;
      const rf = src.radius || 0.7;
      const keep = Math.max(env.keepOut || 0, s.minDistance || 0, 5);
      const inside = (p) => Geo.envInside(env, p, 1e-9) && V.dist(p, S) >= keep * (1 - 1e-9);
      const margin = 1.0;
      const maxR = (d) => {
        const iv = Geo.envInterval(env, S, d);
        if (!iv || !isFinite(iv[1]) || iv[1] <= 0) return 0;
        return Math.max(0, iv[1]) - margin;
      };

      // ---- layout: upper + side only (no lower — lower creates glare)
      const thMin = 12 * D2R, thMax = 88 * D2R;
      const makeFacets = (phLo, phHi, nPh, nTh) => {
        const dth = (thMax - thMin) / nTh, dph = (phHi - phLo) / nPh;
        const out = [];
        for (let i = 0; i < nTh; i++) {
          const th0 = thMin + i * dth, th1 = th0 + dth, thc = 0.5 * (th0 + th1);
          for (let j = 0; j < nPh; j++) {
            const ph = phLo + (j + 0.5) / nPh * (phHi - phLo);
            const c00 = dirAt(th0, ph - dph / 2), c01 = dirAt(th0, ph + dph / 2);
            const c10 = dirAt(th1, ph - dph / 2), c11 = dirAt(th1, ph + dph / 2);
            const dirs = [dirAt(thc, ph), c00, c01, c10, c11];
            let r = Infinity;
            for (const dd of dirs) { const rr = maxR(dd); if (rr < r) r = rr; }
            if (r <= keep) continue;
            const P = V.madd(S, dirAt(thc, ph), r);
            if (!inside(P)) continue;
            const Ptop = V.madd(S, dirAt(th1, ph), r);
            const cornerDirs = [c00, c01, c11, c10];
            out.push({ P, th: thc, ph, r, cornerDirs, Ptop });
          }
        }
        return out;
      };

      // Upper: phi in [-0.7, 0.7] (±40°), 5 phi × 10 theta = 50
      // Side L: phi in [0.7, 1.8], 3 phi × 10 theta = 30
      // Side R: phi in [-1.8, -0.7], 3 phi × 10 theta = 30
      // (phi > 2.0 creates glare — lower-side facets reflect filament image above horizon)
      const upperF = makeFacets(-0.7, 0.7, 5, 10);
      const sideLF = makeFacets(0.7, 1.8, 3, 10);
      const sideRF = makeFacets(-1.8, -0.7, 3, 10);

      // ---- aim targets
      const hotAims = [
        { h: 2.0, v: -1.5 }, { h: 2.0, v: -1.5 }, { h: 2.0, v: -1.5 }, { h: 2.0, v: -1.5 },
        { h: 1.3, v: -0.6 }, { h: 1.3, v: -0.6 },
        { h: 0.0, v: -0.86 },
        { h: -3.5, v: -0.86 },
        { h: 2.0, v: -1.5 }, { h: 2.0, v: -1.5 },
      ];
      const spreadLAims = [
        { h: -9, v: -2 }, { h: -15, v: -2 }, { h: -20, v: -4 },
        { h: -4, v: -2 }, { h: -8, v: 4 },
      ];
      const spreadRAims = [
        { h: 9, v: -2 }, { h: 15, v: -2 }, { h: 20, v: -4 },
        { h: 4, v: -2 }, { h: 8, v: 4 },
      ];

      // Reserved facets for upper-spread points that need careful aiming
      // Pick specific small facets from the grid (theta ~45°, safe phi)
      // 2U 4L (H=-4, V=2, min 135): aim at V=3.5
      // 1.5U 1R-3R (H=2, V=1.5, min 200): aim at V=2.5
      // 0.5U 1R-3R (H=2, V=0.5, min 500): aim at V=0.5
      const resGrid = makeFacets(0.9, 1.3, 1, 10).concat(makeFacets(-1.3, -0.9, 2, 10));
      // Pick the 5th theta ring (~50°) for each
      const reservedF = resGrid.filter(f => f.th > 40*D2R && f.th < 60*D2R).slice(0, 3);
      const reservedAims = [
        { h: -4, v: 3.5 }, // left: 2U 4L
        { h: 2, v: 2.5 },  // right: 1.5U 1R-3R
        { h: 2, v: 0.5 },  // right: 0.5U 1R-3R
      ];
      const reservedAssigned = [];
      for (let i = 0; i < reservedF.length; i++) {
        reservedAssigned.push({ f: reservedF[i], aim: reservedAims[i % reservedAims.length], flat: false });
      }

      // Interleave: reserved first, then round-robin upper, sideL, sideR
      const assigned = [...reservedAssigned];
      const maxLen = Math.max(upperF.length, sideLF.length, sideRF.length);
      for (let i = 0; i < maxLen; i++) {
        if (i < upperF.length) assigned.push({ f: upperF[i], aim: hotAims[i % hotAims.length], flat: false });
        if (i < sideLF.length) assigned.push({ f: sideLF[i], aim: spreadLAims[i % spreadLAims.length], flat: false });
        if (i < sideRF.length) assigned.push({ f: sideRF[i], aim: spreadRAims[i % spreadRAims.length], flat: false });
      }

      // ---- build surfaces
      const surfaces = [];
      const Lt = (input.target && input.target.distance) || 25000;
      let id = 0;
      for (const item of assigned) {
        if (surfaces.length >= budget) break;
        const f = item.f, aim = item.aim, useFlat = item.flat;
        let aimH = aim.h, aimV = aim.v;
        // V-shift only for downward aims (keep top of filament image below horizon)
        if (aimV < 0) {
          for (let iter = 0; iter < 8; iter++) {
            const dAim = RF.FarField.dirOf(aimH, aimV, conv);
            // V-shift from both top edge and center — take the max
            const deltaTop = vShiftAt(f.Ptop, S, dAim, Lfil, rf);
            const deltaCenter = vShiftAt(f.P, S, dAim, Lfil, rf);
            const delta = Math.max(deltaTop, deltaCenter);
            const newV = -(delta + 0.3);
            if (Math.abs(newV - aimV) < 0.02) { aimV = newV; break; }
            aimV = newV;
          }
          aimV = Math.min(aimV, -0.3);
        }

        const d = RF.FarField.dirOf(aimH, aimV, conv);
        const Z = V.madd(f.P, d, Lt);
        const di = useFlat ? null : 1e15;
        const fq = Geo.facetQuadric(f.P, S, Z, di);
        const pts3 = f.cornerDirs.map((cd) => {
          const roots = Geo.quadricRay(fq.A, fq.b, f.P, S, cd).filter((t) => t > 0);
          if (!roots.length) return null;
          const want = V.dist(S, V.madd(S, cd, f.r));
          const t = roots.reduce((m, x) => (Math.abs(x - want) < Math.abs(m - want) ? x : m), Infinity);
          return V.madd(S, cd, t);
        });
        if (pts3.some((p) => !p)) continue;
        if (!pts3.every((p) => inside(p)) || !inside(f.P)) continue;
        surfaces.push({
          type: 'facet', id: 'A' + (id++), group: 'A', P: f.P.slice(), S0: S.slice(), Z, flat: useFlat, di,
          clip: { kind: 'poly', pts3: pts3.map((p) => p.slice()) },
          optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
        });
      }

      return { surfaces, notes: ['placed ' + surfaces.length + ' facets'] };
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
