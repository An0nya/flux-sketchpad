/* Flux headlamp bench: glm52-hl-v14-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-hl-v14-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — halogen low-beam solver v0.15
 *
 * Structured placement of paraboloid facets for FMVSS LB2V.
 *
 * CRITICAL: di must be 1e308, NOT Infinity (JSON.stringify turns Infinity→null→FLAT).
 *
 * Filament image size: L/r radians → at r=60: ~4.3° V, at r=30: ~8.6° V.
 * Deep facets (r≥50) → sharp hot beam. Shallow facets (r≈30) → wide gradient.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const { V, Geo } = RF;
  const sub = V.sub, add = V.add, mul = V.mul, dot = V.dot, norm = V.norm, len = V.len, cross = V.cross, madd = V.madd;
  const D2R = Math.PI / 180;

  // Each aim: [H, V, zone, rMin, rMax, maxHalf]
  // hot: deep facets for the hot zone (0.6D, 1.5D, 0.86D)
  // spread: facets for 2D 9L/9R/15L/15R
  // fore: facets for 4D 20L/20R
  // grad: SHALLOW facets (r≈30) for above-cut-off sign points (0.5U, 1.5U, H, 2U, 4U)
  //   At r=30, image ~8.6° tall. Aimed at V=-1: spans V=-5.3 to V=+2.3
  //   V=0.5 gets ~21% of peak, V=1.5 gets ~9% of peak, V=2 gets ~3% of peak
  const AIMS = [
    // SIGN facets: placed first at th=95, far sides. Small maxHalf → minSep 8°.
    // SIGN facets: at r≈65, V half-height ≈1.7°. Aimed at V=-0.5: V image spans -2.2 to +1.2.
    //   V=0.5 gets full intensity, V=1.5 gets 0 (outside image). Solves 0.5U without leaking 1.5U.
    //   H half-width ≈1.1° at r=65: covers H=0.9-3.1. maxHalf=4 → peak ~1100 cd.
    [2.0, -0.5, 'grad', 22, 30, 4],
    // 1.5U 1R-3R (min 200 max 1400): separate facet at V=1.5. V image spans -0.2 to +3.2.
    //   V=0.5 gets full (1° from center, within 1.7°), V=1.5 gets full. Both maxes pass if peak <1400.
    //   maxHalf=6 → A=144mm², peak ~700 cd.
    [2.0, 1.5, 'grad', 22, 30, 4],
    // 4U 8R/8L (min 64): tiny facets at (±8,4)
    [8.0, 4.0, 'signR', 50, 60, 4],
    [-8.0, 4.0, 'signL', 50, 60, 4],
    // H 8L (min 64) at (-8, 0): small facet, left side
    [-8.0, 0.0, 'signL', 50, 60, 4],
    // 2U 4L (min 135) at (-4, 2): small facet, left side
    [-4.0, 2.0, 'signL', 50, 60, 4],
    // H 4L (min 135) at (-4, 0): small facet, left side
    [-4.0, 0.0, 'signL', 50, 60, 4],
    // 0.86D 3.5L (min 1800): place BEFORE hot cluster, left side, larger facet
    [-3.5, -1.8, 'hotL', 50, 60, 11],
    // hot zone: ALL at V=-3.0 to keep image top at V≈+0.4° (kernel at V=0.5 catches only the edge → no 0.5U leak)
    // At r=60: V half-height=3.4°. Image top at +0.4°. Kernel at V=0.5 averages V=0.27-0.73.
    //   Only V=0.27-0.40 has light (0.13° out of 0.46°) → ~28% of peak. With 7 facets at 5k → ~10k. TOO BRIGHT.
    //   Need V=-3.2: top at +0.2°. Kernel at V=0.5 catches 0° → 0% of peak. Safe.
    [2.0, -2.5, 'hot', 55, 60, 13],
    [1.5, -2.5, 'hot', 55, 60, 13],
    [2.5, -2.5, 'hot', 55, 60, 13],
    [1.3, -2.5, 'hot', 55, 60, 13],
    [3.0, -1.5, 'hot', 55, 60, 13],
    [0.5, -2.5, 'hot', 55, 60, 13],
    [1.0, -2.5, 'hot', 55, 60, 13],
    // 0.6D 1.3R boost: V=-1.8 facet leaks at 0.5U on h7 (peak too high). Removed.
    // Hot facets at V=-2.0 are sufficient for 0.6D 1.3R on both scenes.
    // spread: 2D 9L/9R, 15L/15R
    [9.0, -2.0, 'spreadR', 40, 60, 13],
    [-9.0, -2.0, 'spreadL', 40, 60, 13],
    [15.0, -2.0, 'spreadR', 35, 60, 13],
    [-15.0, -2.0, 'spreadL', 35, 60, 13],
    // foreground: 4D 20L/20R need 300 cd
    [20.0, -4.0, 'fore', 25, 60, 13],
    [-20.0, -4.0, 'foreL', 25, 60, 13],
    [0.0, -4.0, 'fore', 25, 60, 13],
  ];

  // zone → (θ range, φ range) in degrees
  const ZONES = {
    signR:   { th0: 95, th1: 105, ph0: 260, ph1: 320 }, // front, far right (narrowed to avoid hot zone)
    signL:   { th0: 95, th1: 105, ph0: 40,  ph1: 95  }, // front, far left (narrowed to avoid hot zone)
    hot:     { th0: 95, th1: 115, ph0: 120, ph1: 240 },
    hotL:    { th0: 95, th1: 115, ph0: 110, ph1: 160 }, // left part of hot zone for 0.86D 3.5L
    spreadR: { th0: 98, th1: 125, ph0: 210, ph1: 280 },
    spreadL: { th0: 98, th1: 125, ph0: 80,  ph1: 150 },
    fore:    { th0: 95, th1: 110, ph0: 150, ph1: 280 },
    foreL:   { th0: 95, th1: 110, ph0: 80,  ph1: 150 },
    grad:    { th0: 95, th1: 110, ph0: 150, ph1: 210 }, // front center (φ≈180°) so H image stays centered
    grad2:   { th0: 95, th1: 110, ph0: 150, ph1: 210 }, // same as grad, for second sign facet
    gradR:   { th0: 110, th1: 130, ph0: 230, ph1: 300 }, // below hot, far right
    gradL:   { th0: 110, th1: 130, ph0: 60,  ph1: 130 }, // below hot, far left
    throw:   { th0: 110, th1: 140, ph0: 150, ph1: 210 },
  };

  function solve(input, settings, tools) {
    const S = input.source.pos.slice();
    const env = input.envelope;
    const spec = input.spec;
    const conv = (spec && spec.conv) || 'A';
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const keep = Math.max(env.keepOut || 0, 5);

    // build candidates per zone
    const zoneCands = {};
    for (const [zn, z] of Object.entries(ZONES)) {
      const cs = [];
      for (let th = z.th0 * D2R; th <= z.th1 * D2R; th += 1 * D2R) {
        for (let ph = z.ph0 * D2R; ph <= z.ph1 * D2R; ph += 2 * D2R) {
          const df = [Math.cos(th), Math.sin(th) * Math.sin(ph), Math.sin(th) * Math.cos(ph)];
          const iv = Geo.envInterval(env, S, df);
          if (iv[1] > keep + 10) cs.push({ df, th, ph, rHi: iv[1] });
        }
      }
      zoneCands[zn] = cs;
    }

    const placed = [];
    const placedDirs = [];
    let idc = 0;

    // quick tangent-plane reach estimate at P = S + df*r: min reach in two perpendicular dirs
    function reachEst(df, r, aimH, aimV) {
      const ah = RF.FarField.dirOf(aimH, aimV, conv);
      const P = madd(S, df, r);
      const sh = norm(sub(S, P));
      let n = norm(add(sh, ah));
      if (len(n) < 1e-6) return 0;
      if (dot(n, sh) < 0) n = mul(n, -1);
      const ex = norm(sub(df, mul(n, dot(df, n))));
      const exv = len(ex) > 1e-6 ? ex : V.basis(n)[0];
      const eyv = norm(cross(n, exv));
      const reach = (dir) => { const i = Geo.envInterval(env, P, dir); return i[1] > 0 ? i[1] : 0; };
      return Math.min(reach(exv), reach(mul(exv, -1)), reach(eyv), reach(mul(eyv, -1)));
    }

    for (const [aimH, aimV, zone, rMin, rMax, maxHalf] of AIMS) {
      const cands = zoneCands[zone] || [];
      const sep = (maxHalf <= 6 ? 8 : 12) * D2R;   // small sign facets need less separation
      let best = null, bestScore = -1;
      for (const c of cands) {
        if (c.rHi < rMin) continue;
        let minAng = Infinity;
        for (const pd of placedDirs) {
          const ang = Math.acos(Math.max(-1, Math.min(1, dot(c.df, pd))));
          if (ang < minAng) minAng = ang;
        }
        if (minAng < sep) continue;
        const r = Math.min(c.rHi - 6, rMax);
        if (r < keep + 8) continue;
        // score by actual facet reach (area proxy), then separation
        const reach = reachEst(c.df, r, aimH, aimV);
        // for grad zone: prefer φ≈180° (front center) so H image stays centered on the aim point
        const phiPenalty = (zone === 'grad') ? Math.abs(c.ph - 180 * D2R) * 50 : 0;
        const sepBonus = placedDirs.length ? minAng * 0.3 : 0;
        const score = reach + sepBonus - phiPenalty;
        if (score > bestScore) { bestScore = score; best = c; }
      }
      if (!best) continue;
      const r = Math.min(best.rHi - 6, rMax);
      if (r < keep + 8) continue;
      const surf = attempt(best.df, r, aimH, aimV, S, env, keep, conv, refl, 'F' + (++idc), maxHalf);
      if (surf) {
        placed.push(surf);
        placedDirs.push(best.df);
      }
    }

    return { surfaces: placed, needs: { bounces: 3 }, notes: ['facets: ' + placed.length] };
  }

  function attempt(df, r, aimH, aimV, S, env, keep, conv, refl, id, maxHalf) {
    const ah = RF.FarField.dirOf(aimH, aimV, conv);
    const P = madd(S, df, r);
    if (len(sub(P, S)) < keep) return null;
    const sh = norm(sub(S, P));
    let n = norm(add(sh, ah));
    if (len(n) < 1e-6) return null;
    if (dot(n, sh) < 0) n = mul(n, -1);
    const ex = norm(sub(df, mul(n, dot(df, n))));
    const exv = len(ex) > 1e-6 ? ex : V.basis(n)[0];
    const eyv = norm(cross(n, exv));
    const reach = (dir) => { const i = Geo.envInterval(env, P, dir); return i[1] > 0 ? i[1] : 0; };
    const margin = 4;
    let hx = Math.min(reach(exv), reach(mul(exv, -1))) - margin;
    let hy = Math.min(reach(eyv), reach(mul(eyv, -1))) - margin;
    if (hx < 4 || hy < 4) return null;
    hx = Math.min(hx, maxHalf); hy = Math.min(hy, maxHalf);
    const Pc = P;
    const corners = [
      add(add(Pc, mul(exv, -hx)), mul(eyv, -hy)),
      add(add(Pc, mul(exv,  hx)), mul(eyv, -hy)),
      add(add(Pc, mul(exv,  hx)), mul(eyv,  hy)),
      add(add(Pc, mul(exv, -hx)), mul(eyv,  hy)),
    ];
    for (const p of corners) if (!Geo.envInside(env, p, 1e-3) || len(sub(p, S)) < keep) return null;
    const testSurf = { type: 'facet', id: 'test', P: Pc, S0: S.slice(), Z: add(Pc, mul(ah, 1e6)),
      flat: false, di: 1e308, clip: { kind: 'poly', pts3: corners }, optics: { interaction: 'reflect', reflectivity: refl } };
    try {
      const testG = Geo.compile([testSurf]);
      for (const poly of Geo.outline(testG, 0)) for (const p of poly)
        if (!Geo.envInside(env, p, 1e-6 * Math.max(...env.half))) return null;
    } catch (e) { return null; }
    return {
      type: 'facet', id, group: 'A', P: Pc, S0: S.slice(),
      Z: add(Pc, mul(ah, 1e6)), flat: false, di: 1e308,
      clip: { kind: 'poly', pts3: corners },
      optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
    };
  }

  RF.Solvers.register({
    id: 'hl-lowbeam', name: 'Halogen low beam', version: '0.15', modes: ['paint'],
    settings: [],
    solve(input, settings, tools) { return solve(input, settings, tools); },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
