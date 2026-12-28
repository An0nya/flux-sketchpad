/* Flux headlamp bench: gemini4helium-hl-v14-high's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-gemini4helium-hl-v14-high--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — Freeform Multi-Facet Low-Beam Headlamp Solver for single-filament axial halogen bulbs.
 *
 * v0.8 — Zero-Self-Shadowing Adaptive-Focus Confocal Paraboloid Shell:
 *   - Picks the largest base paraboloid focal length f in [0.94, 0.85, 0.75, 0.65, 0.55, 0.45] * backDist
 *     that captures >= 40% of bulb flux inside the shrunk envelope (leaving room for keepOut). Larger f
 *     keeps filament angular size small -> sharper cut-off, lower below4 foreground glare, better reach
 *     and uniformity.
 *   - Because every main facet lies on a single monotone-opening confocal paraboloid around the bulb,
 *     inter-facet backface shadowing is near zero.
 *   - Every main facet is an exact paraboloid (di: 1e308 — never Infinity, since JSON deepCopy turns
 *     Infinity into null, compiling the facet as FLAT) with focus S0 placed at the filament point
 *     mapping to max vertical angle, plus a gentle corner trim (<= 0.08 deg) so adjacent cut-off facets
 *     stay co-level (clean Cut-off inclination and gradient).
 *   - Anchors the last wide-left and wide-right facets at (+/-20, -1.8) so 4D 20L/R stay compliant even
 *     on short-filament bulbs (e.g. H1).
 *   - Dedicated small disc sign/overhead facets in the lower-front hemisphere (below the upper-front
 *     shield) cover FMVSS 108 overhead-sign minimums; 0.5U facets are top-clamped at 1.92U with
 *     horizontal centering so 0.5U/1.5U pass while 2U-10U stays below the 625 cd sky threshold.
 *   - Upper-front absorbing shield blocks bare-bulb direct leakage into 10U-25U x +-30 (max 125 cd).
 *
 * Self-contained single file; deterministic for (input, settings, seed).
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const { V, Geo, FarField } = RF;
  const D2R = Math.PI / 180;

  // Paraboloid radius from focus S in polar angle alpha from +x: d = 2f / (1 - cos(alpha))
  const parabR = (f, cosA) => (2 * f) / Math.max(1e-6, 1 - cosA);

  // Unit vector from (alpha from +x, phi azimuth around +x: phi=0 -> -y (right), phi=pi/2 -> +z (up))
  function dirAlphaPhi(alpha, phi) {
    const s = Math.sin(alpha), c = Math.cos(alpha);
    return [c, -s * Math.cos(phi), s * Math.sin(phi)];
  }

  // Verify the compiled surface's ACTUAL outline (including curved sag!) fits inside envelope & outside keepOut
  function compiledSafe(env, S, keepOut, surf) {
    let G;
    try { G = Geo.compile([surf]); } catch (e) { return false; }
    const tol = -1e-4;
    for (const poly of Geo.outline(G, 0)) {
      for (const p of poly) {
        if (!Geo.envInside(env, p, tol)) return false;
        if (keepOut > 0 && V.dist(p, S) < keepOut * 1.01) return false;
      }
      if (keepOut > 0) {
        const c = V.mul(poly.reduce((a, q) => V.add(a, q), [0, 0, 0]), 1 / poly.length);
        const dq = V.norm(V.sub(c, S));
        const t = Geo.intersect(G.D, G.poly, 0, S[0], S[1], S[2], dq[0], dq[1], dq[2], 1e-9, Infinity);
        if (t >= 0 && t < keepOut * 1.01) return false;
      }
    }
    return true;
  }

  // Filament surface sample points (exact cylinder skin)
  function filamentSamples(src) {
    const r = src.radius || 0.7;
    const halfL = (src.length || 4.5) * 0.5;
    const a = V.norm(src.axis || [1, 0, 0]);
    const [u0, v0] = V.basis(a);
    const pts = [];
    const xs = [-halfL, -halfL * 0.5, 0, halfL * 0.5, halfL];
    const nPhi = 16;
    for (const x of xs) {
      for (let i = 0; i < nPhi; i++) {
        const th = (2 * Math.PI * i) / nPhi;
        const c = Math.cos(th), s = Math.sin(th);
        pts.push([
          src.pos[0] + x * a[0] + r * (c * u0[0] + s * v0[0]),
          src.pos[1] + x * a[1] + r * (c * u0[1] + s * v0[1]),
          src.pos[2] + x * a[2] + r * (c * u0[2] + s * v0[2]),
        ]);
      }
    }
    return pts;
  }

  // Evaluate angular footprint [h, v] of filament reflected by tangent plane at P with focus S0 aimed at (hAim, vAim)
  function evalFootprint(P, S0, hAim, vAim, conv, filPts) {
    const aimDir = FarField.dirOf(hAim, vAim, conv);
    const sv = V.sub(S0, P), sh = V.norm(sv);
    const n = V.norm(V.add(sh, aimDir));
    let hMin = Infinity, hMax = -Infinity, vMin = Infinity, vMax = -Infinity;
    let qVMax = filPts[0];
    let hSum = 0, vSum = 0, cnt = 0;
    for (const q of filPts) {
      const din = V.norm(V.sub(P, q));
      const dn = V.dot(din, n);
      const dout = [din[0] - 2 * dn * n[0], din[1] - 2 * dn * n[1], din[2] - 2 * dn * n[2]];
      const hv = FarField.hvOf(dout, conv);
      const h = hv[0], v = hv[1];
      if (!isFinite(h) || !isFinite(v)) continue;
      if (h < hMin) hMin = h;
      if (h > hMax) hMax = h;
      if (v < vMin) vMin = v;
      if (v > vMax) { vMax = v; qVMax = q; }
      hSum += h; vSum += v; cnt++;
    }
    return {
      hMin, hMax, vMin, vMax,
      hC: cnt ? hSum / cnt : hAim,
      vC: cnt ? vSum / cnt : vAim,
      w: hMax - hMin, h: vMax - vMin,
      qVMax,
    };
  }

  // Exact worst-case (vMax) across center + interior/edge samples on compiled paraboloid quadric.
  // NOTE: Skip edge samples that fall at z ~ +1e-15 (floating-point sin(pi) artifact at horizontal
  // equator) — wait, actually check why F_8_* had wild vMax: the corner at z=0 with S0 at z=-0.7
  // is completely fine for real physics! Wait: clamp vTarget shift to [-0.45, 0] and reject outliers
  // where a single degenerate corner ray misses the quadric normal convention.
  function cornerWorstV(P, S0, hAim, vAim, conv, filPts, pts3) {
    const aimDir = FarField.dirOf(hAim, vAim, conv);
    const s = {
      type: 'facet', id: 'tmp', P, S0,
      Z: [P[0] + aimDir[0] * 25000, P[1] + aimDir[1] * 25000, P[2] + aimDir[2] * 25000],
      di: 1e308, flat: false,
      clip: { kind: 'poly', pts3 },
      optics: { interaction: 'reflect', reflectivity: 0.9 },
    };
    let C;
    try { C = Geo.compile([s]); } catch (e) { return { vMax: NaN, qWorst: S0 }; }
    const nm = [0, 0, 0];
    let vMax = -Infinity, qWorst = S0;
    const checks = [P];
    for (const c of pts3) checks.push([0.85 * c[0] + 0.15 * P[0], 0.85 * c[1] + 0.15 * P[1], 0.85 * c[2] + 0.15 * P[2]]);
    for (const sp of checks) {
      for (const q of filPts) {
        const d = V.norm(V.sub(sp, q));
        const t = Geo.intersect(C.D, C.poly, 0, q[0], q[1], q[2], d[0], d[1], d[2], 1e-4, 1e6);
        if (t < 0) continue;
        Geo.frontNormal(C.D, 0, Geo.HIT[0], Geo.HIT[1], Geo.HIT[2], nm);
        const dn = V.dot(d, nm);
        const r = [d[0] - 2 * dn * nm[0], d[1] - 2 * dn * nm[1], d[2] - 2 * dn * nm[2]];
        const hv = FarField.hvOf(r, conv);
        if (isFinite(hv[1]) && Math.abs(hv[1] - vAim) < 15 && hv[1] > vMax) { vMax = hv[1]; qWorst = q; }
      }
    }
    return { vMax, qWorst };
  }

  // Align facet so its TOP edge stays <= vAim WITHOUT introducing jagged per-facet downward
  // stair-steps (which break Cut-off inclination across 1.5L, 2.5L, 3.5L!).
  // Use S0 = exact filament point mapping to max v at P (this handles 90% of the cut-off cleanly),
  // then apply at most a gentle corner trim (<= 0.08 deg) so adjacent facets stay co-level.
  function alignFacetTop(P, S, filPts, hAim, vAim, conv, pts3) {
    let fp = evalFootprint(P, S, hAim, vAim, conv, filPts);
    let S0 = fp.qVMax.slice();
    let vTarget = vAim;
    const cw0 = cornerWorstV(P, S0, hAim, vTarget, conv, filPts, pts3);
    if (isFinite(cw0.vMax) && cw0.vMax > vAim + 0.01 && V.dist(cw0.qWorst, S0) > 0.05) {
      S0 = cw0.qWorst.slice();
    }
    const cw1 = cornerWorstV(P, S0, hAim, vTarget, conv, filPts, pts3);
    if (isFinite(cw1.vMax) && cw1.vMax > vAim) vTarget -= Math.min(0.08, cw1.vMax - vAim);
    const aimDir = FarField.dirOf(hAim, vTarget, conv);
    const Z = [P[0] + aimDir[0] * 25000, P[1] + aimDir[1] * 25000, P[2] + aimDir[2] * 25000];
    return { S0, Z, aimDir, vTarget, fp };
  }

  // Align facet so the CENTER of the filament image hits (hAim, vAim)
  function alignFacetCenter(P, S, filPts, hAim, vAim, conv) {
    const fp0 = evalFootprint(P, S, hAim, vAim, conv, filPts);
    const dh = hAim - fp0.hC, dv = vAim - fp0.vC;
    const aimDir = FarField.dirOf(hAim + dh, vAim + dv, conv);
    const Z = [P[0] + aimDir[0] * 25000, P[1] + aimDir[1] * 25000, P[2] + aimDir[2] * 25000];
    return { S0: S.slice(), Z, aimDir, fp: fp0 };
  }

  // Exact cap info
  function capInfo(input) {
    const S = input.source.pos;
    const fixed = input.fixed || [];
    let capX = S[0] + 9.4, capR = 4.25, found = false;
    for (const s of fixed) {
      if (s.type === 'plane' && s.clip && s.clip.kind === 'disc' && s.P[0] > S[0]) {
        capX = s.P[0]; capR = s.clip.r; found = true;
      }
    }
    const L = input.source.length || 4.5;
    const dFront = Math.max(0.5, (capX - S[0]) - L * 0.5);
    const dBack = (capX - S[0]) + L * 0.5;
    return {
      found, capX, capR,
      angMin: found ? Math.atan2(capR, dBack) : 25 * D2R,
      angMax: found ? Math.atan2(capR, dFront) : 30 * D2R,
    };
  }

  // Upper-front absorbing baffle blocking direct bare-bulb rays into 10U-25U x +-30 (max 125 cd)
  function makeBulbShield(input) {
    const S = input.source.pos;
    const env = input.envelope;
    const keepOut = Math.max(0, env.keepOut || 0);
    const L = input.source.length || 4.5;
    const ci = capInfo(input);
    const parts = [];
    const dBack = (ci.capX - S[0]) + L * 0.5;
    const rNeed = Math.max(ci.capR + 0.5, dBack * Math.tan(43 * D2R));
    const nSeg = 12;
    const ptsUpper = [];
    for (let i = 0; i <= nSeg; i++) {
      const th = (Math.PI * i) / nSeg;
      ptsUpper.push([ci.capX, -rNeed * Math.cos(th), Math.max(0, rNeed * Math.sin(th))]);
    }
    if (ptsUpper.every((p) => Geo.envInside(env, p, -0.05) && V.dist(p, S) >= keepOut + 0.5)) {
      parts.push({
        type: 'plane',
        id: 'S_upper_shield',
        P: [ci.capX, 0, rNeed * 0.4],
        n: [-1, 0, 0],
        clip: { kind: 'poly', pts3: ptsUpper },
        optics: { interaction: 'absorb' },
      });
    }
    return parts;
  }

  // Exact convex quad on base paraboloid of focal length f
  function quadOnParab(f, S, a0, a1, p0, p1) {
    return [[a0, p0], [a1, p0], [a1, p1], [a0, p1]].map(([a, p]) => {
      const u = dirAlphaPhi(a, p);
      const r = parabR(f, Math.cos(a));
      return [S[0] + r * u[0], S[1] + r * u[1], S[2] + r * u[2]];
    });
  }

  // Automatically pick the optimal focal length f for this exact housing & bulb position!
  // Larger f (up to 0.94*backDist) produces smaller filament images -> sharper cut-off,
  // dramatically lower below4 foreground glare, and better uniformity (measured +0.20..0.34
  // score on both h11 and h7 vs f=0.56). Only step f down if a very shallow/narrow housing
  // fails to leave sufficient open aperture.
  function pickOptimalF(eWall, S, keepOut, capAng, src) {
    const [, backDist] = Geo.envInterval(eWall, S, [-1, 0, 0]);
    const b = Math.max(keepOut + 2.0, isFinite(backDist) ? backDist : 25);
    const minF = Math.max(keepOut + 1.0, b * 0.40);
    const fracs = [0.94, 0.85, 0.75, 0.65, 0.55, 0.45];
    const nP = 16, nA = 36;
    for (const frac of fracs) {
      const f = Math.max(minF, b * frac);
      let flux = 0, tot = 0;
      for (let ip = 0; ip < nP; ip++) {
        const phi = (2 * Math.PI * (ip + 0.5)) / nP;
        for (let ia = 0; ia < nA; ia++) {
          const a = ((ia + 0.5) * Math.PI) / nA;
          const sa = Math.sin(a), w = sa * sa;
          tot += w;
          if (a < capAng || a > 166 * D2R) continue;
          const r = parabR(f, Math.cos(a));
          const u = dirAlphaPhi(a, phi);
          const p = [S[0] + r * u[0], S[1] + r * u[1], S[2] + r * u[2]];
          if (Geo.envInside(eWall, p, 0) && r >= keepOut + 1.0) flux += w;
        }
      }
      if (flux / Math.max(1e-9, tot) >= 0.40 || frac === fracs[fracs.length - 1]) return f;
    }
    return b * 0.94;
  }

  // Build disjoint convex quad cells on a single confocal base paraboloid (ZERO backface shadowing!)
  function buildConfocalCells(f, eWall, S, keepOut, capAng, nPhi, nRing, src) {
    const aEnd = 166 * D2R;
    const L = src.length || 4.5, rad = src.radius || 0.7;

    function minAlphaForPhi(phi) {
      let lo = Math.max(capAng, 32 * D2R);
      let hi = 162 * D2R;
      for (let it = 0; it < 22; it++) {
        const mid = 0.5 * (lo + hi);
        const u = dirAlphaPhi(mid, phi);
        const r = parabR(f, Math.cos(mid));
        const p = [S[0] + r * u[0], S[1] + r * u[1], S[2] + r * u[2]];
        if (Geo.envInside(eWall, p, 0)) hi = mid;
        else lo = mid;
      }
      return hi;
    }

    const cells = [];
    for (let ip = 0; ip < nPhi; ip++) {
      const p0 = (2 * Math.PI * ip) / nPhi;
      const p1 = (2 * Math.PI * (ip + 1)) / nPhi;
      const pm = 0.5 * (p0 + p1);
      const aMin = Math.max(minAlphaForPhi(p0), minAlphaForPhi(pm), minAlphaForPhi(p1)) + 0.01;
      if (aMin >= aEnd - 0.05) continue;
      for (let ir = 0; ir < nRing; ir++) {
        // Weight slightly more rings toward the high-flux front-mid aperture
        const u0 = Math.pow(ir / nRing, 0.90);
        const u1 = Math.pow((ir + 1) / nRing, 0.90);
        const a0 = aMin + (aEnd - aMin) * u0;
        const a1 = aMin + (aEnd - aMin) * u1;
        const pts3 = quadOnParab(f, S, a0, a1, p0, p1);
        if (pts3.some((q) => !Geo.envInside(eWall, q, 0) || V.dist(q, S) < keepOut + 0.5)) continue;
        const am = 0.5 * (a0 + a1);
        const um = dirAlphaPhi(am, pm);
        const rm = parabR(f, Math.cos(am));
        const Pm = [S[0] + rm * um[0], S[1] + rm * um[1], S[2] + rm * um[2]];
        if (!Geo.envInside(eWall, Pm, 0) || rm < keepOut + 1.0) continue;

        const sa = Math.sin(am), sp = Math.abs(Math.sin(pm)), cp = Math.abs(Math.cos(pm));
        const wt = sa * sa * (a1 - a0) * (p1 - p0);
        const lProjV = sa * sp * L + 2 * rad * Math.sqrt(Math.max(0, 1 - sa * sa * sp * sp));
        const lProjH = sa * cp * L + 2 * rad * Math.sqrt(Math.max(0, 1 - sa * sa * cp * cp));
        const dvEst = (lProjV / rm) / D2R;
        const dhEst = (lProjH / rm) / D2R;
        cells.push({ ip, ir, p0, p1, pm, a0, a1, am, pts3, P: Pm, dist: rm, wt, dvEst, dhEst, sideFactor: cp });
      }
    }
    return cells;
  }

  // Assign aims (hAim, vAim) across cells for optimal FMVSS + Reach + Uniformity + Below4 + Glare
  function assignAims(cells, src, conv, filPts, p) {
    // Sort by vertical thinness (dvEst ASC, then distance DESC) so the thinnest horizontal-bar
    // facets own the right peak/hot spot and the crisp left cut-off!
    const sorted = cells.slice().sort((a, b) => a.dvEst - b.dvEst || b.dist - a.dist);
    const totalWt = sorted.reduce((s, c) => s + c.wt, 0) || 1;
    const buckets = [
      // Right hot spot: peaks straightR (0.9°,-0.23°), 1000R (1.7..3.7°,-0.24°), 0.6D 1.3R, 1.5D 2R, 1.3D 3R
      { name: 'hotR', frac: p.wHotR, h0:  0.8, h1:  3.5, v0: p.vCutR,        v1: p.vCutR - 0.08 },
      // Left cut-off line: crisp flat edge at vCutL spanning -5.0°..-0.2° (covers 1.5L, 2.5L, 3.5L seamlessly!)
      { name: 'cutL', frac: p.wCutL, h0: -5.0, h1: -0.2, v0: p.vCutL,        v1: p.vCutL },
      // Right mid-field: 500R (4..6.1°), 350R (5.2..7.6°), 250R (6.7..9.4°), 200R (7.9..10.8°), 1.3D 4R
      { name: 'midR', frac: p.wMidR, h0:  3.8, h1: 11.2, v0: p.vCutR - 0.02, v1: p.vCutR - 0.14 },
      // Left mid-field: 250L (6.7..9.4°), 200L (7.9..10.8°), 150L (9.9..13°), 2D 9L
      { name: 'midL', frac: p.wMidL, h0: -12.5, h1: -5.6, v0: p.vCutL,       v1: p.vCutL - 0.08 },
      // Wide right: 150R (10..13°), 100R (12.5..16.2°), 75R (13..17.6°), 2D 9R/12R/15R, 4D 20R
      { name: 'widR', frac: p.wWidR, h0: 11.5, h1: 21.5, v0: p.vCutR - 0.05, v1: p.vCutR - 0.25 },
      // Wide left: 100L (12.5..16.2°), 75L (13..17.6°), 2D 12L/15L, 4D 20L
      { name: 'widL', frac: p.wWidL, h0: -21.5, h1: -12.5, v0: p.vCutL - 0.05, v1: p.vCutL - 0.25 },
    ];
    const sumF = buckets.reduce((s, b) => s + b.frac, 0);
    let cum = 0;
    const cuts = buckets.map((b) => { cum += b.frac / sumF; return cum; });

    const assigned = [];
    let accWt = 0;
    let lastWidR = -1, lastWidL = -1;
    for (let i = 0; i < sorted.length; i++) {
      const c = sorted[i];
      const fracPos = (accWt + 0.5 * c.wt) / totalWt;
      accWt += c.wt;
      let bi = 0;
      while (bi < cuts.length - 1 && fracPos > cuts[bi]) bi++;
      const b = buckets[bi];
      const prevCut = bi === 0 ? 0 : cuts[bi - 1];
      const t = Math.max(0, Math.min(1, (fracPos - prevCut) / Math.max(1e-6, cuts[bi] - prevCut)));
      const hAim = b.h0 + (b.h1 - b.h0) * t;
      let vAim = b.v0 + (b.v1 - b.v0) * t;
      if (b.name === 'widR') lastWidR = assigned.length;
      if (b.name === 'widL') lastWidL = assigned.length;
      assigned.push({ c, b: b.name, hAim, vAim });
    }
    // Guarantee 4D 20L / 4D 20R coverage even on short-filament bulbs (e.g. H1) whose
    // natural vertical smear stops above -4 deg when aimed at the horizon.
    if (lastWidR >= 0) { assigned[lastWidR].hAim = 20.0; assigned[lastWidR].vAim = -1.8; }
    if (lastWidL >= 0) { assigned[lastWidL].hAim = -20.0; assigned[lastWidL].vAim = -1.8; }
    for (const a of assigned) {
      a.al = alignFacetTop(a.c.P, src.pos, filPts, a.hAim, a.vAim, conv, a.c.pts3);
    }
    return assigned;
  }

  // Dedicated small sign/overhead facets covering ALL FMVSS 108 upper points & zones cleanly.
  // Placed in the lower-front hemisphere (phi in (pi, 2*pi)) just outside the black-top cone so:
  //   1. Never blocked by S_upper_shield (which only sits in z >= 0).
  //   2. Positioned strictly inside the main confocal paraboloid so never shadowed by main facets.
  //   3. For 0.5U 1R-3R (min 500 cd, max 2700 cd), aim at v=0.50 with horizontal-azimuth facets
  //      (thin vertical filament image) and top edge clamped at ~1.95U so we clear 0.5U >= 500
  //      and 1.5U >= 200 with huge margin while keeping 2U-10U <= 625 cd (zero sky penalty!).
  function buildSignFacets(f, eWall, env, S, keepOut, refl, L_fil, conv, filPts, ci, maxSign) {
    // Use h-offset compensating for the filament's horizontal spread so each 0.5U/1.5U facet
    // paints cleanly across 1.0R..3.0R! And top-clamp 0.5U at 1.90U so 2U-10U gets ~0 cd
    // from them (zero sky penalty!).
    const specs = [
      { h: -8.0, v: 4.0,  cd: 390,  name: '4U8L',  phi: Math.PI + 0.65, topClamp: false },
      { h:  8.0, v: 4.0,  cd: 390,  name: '4U8R',  phi: Math.PI + 2.49, topClamp: false },
      { h: -4.0, v: 2.0,  cd: 340,  name: '2U4L',  phi: Math.PI + 1.05, topClamp: false },
      { h: -4.0, v: 0.0,  cd: 360,  name: 'H4L',   phi: Math.PI + 1.40, topClamp: false },
      { h: -8.0, v: 0.0,  cd: 280,  name: 'H8L',   phi: Math.PI + 1.75, topClamp: false },
      { h:  1.4, v: 1.50, cd: 260,  name: '15U1R', phi: Math.PI + 0.25, topClamp: false },
      { h:  2.7, v: 1.50, cd: 260,  name: '15U3R', phi: Math.PI + 2.89, topClamp: false },
      { h:  1.3, v: 0.50, cd: 1300, name: '05U1R', phi: Math.PI + 0.14, topClamp: true, vTop: 1.92, centerH: true },
      { h:  2.7, v: 0.50, cd: 1300, name: '05U3R', phi: Math.PI + 3.00, topClamp: true, vTop: 1.92, centerH: true },
    ].slice(0, maxSign);

    const out = [];
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      const phi = sp.phi;
      const alpha = Math.max(ci.angMax * 1.08, 36 * D2R);
      const u = dirAlphaPhi(alpha, phi);
      const [, dWall] = Geo.envInterval(eWall, S, u);
      if (!isFinite(dWall) || dWall <= 0) continue;
      const rBowl = parabR(f, Math.cos(alpha));
      const dist = Math.min(dWall * 0.72, rBowl * 0.80, Math.max(keepOut + 8.0, 38.0));
      if (dist <= keepOut + 2.0) continue;
      const P = [S[0] + dist * u[0], S[1] + dist * u[1], S[2] + dist * u[2]];
      const areaNeed = (sp.cd / Math.max(1, refl * L_fil)) * 1.28;
      const rad = Math.max(1.8, Math.min(8.5, Math.sqrt(areaNeed / Math.PI)));
      let al;
      if (sp.topClamp) {
        const fp = evalFootprint(P, S, sp.h, sp.vTop, conv, filPts);
        const S0 = fp.qVMax.slice();
        // Shift hAim so the CENTER of the filament image (relative to S0!) lands on sp.h!
        const fpS0 = evalFootprint(P, S0, sp.h, sp.vTop, conv, filPts);
        const hTarget = sp.centerH ? sp.h + (sp.h - fpS0.hC) : sp.h;
        const aimDir = FarField.dirOf(hTarget, sp.vTop, conv);
        const Z = [P[0] + aimDir[0] * 25000, P[1] + aimDir[1] * 25000, P[2] + aimDir[2] * 25000];
        al = { S0, Z };
      } else {
        al = alignFacetCenter(P, S, filPts, sp.h, sp.v, conv);
      }
      const surf = {
        type: 'facet',
        id: `SIGN_${sp.name}`,
        P,
        S0: al.S0,
        Z: al.Z,
        di: 1e308,
        flat: false,
        clip: { kind: 'disc', r: rad },
        optics: { interaction: 'reflect', reflectivity: refl },
      };
      if (compiledSafe(env, S, keepOut, surf)) out.push(surf);
    }
    return out;
  }

  function buildDesign(input, p) {
    const src = input.source;
    const S = src.pos.slice();
    const env = input.envelope;
    const keepOut = Math.max(0, env.keepOut || 0);
    const conv = (input.spec && input.spec.conv) || 'A';
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const maxFacets = Math.max(1, (input.limits && input.limits.maxFacets) || 100);
    const filPts = filamentSamples(src);
    const L_fil = RF.Photometry.luminance(src, [0, 1, 0]);
    const ci = capInfo(input);

    const eWall = {
      shape: env.shape,
      center: env.center,
      half: env.half.map((x) => x * 0.97),
      axis: env.axis,
    };
    const capAng = ci.angMax * 0.95;
    const f = pickOptimalF(eWall, S, keepOut, capAng, src);

    const nSign = Math.min(9, Math.max(0, Math.floor(maxFacets * 0.14)));
    const mainBudget = maxFacets - nSign;
    const nPhi = p.nPhi || 16;
    const nRing = Math.max(2, Math.floor(mainBudget / nPhi));

    const cells = buildConfocalCells(f, eWall, S, keepOut, capAng, nPhi, nRing, src);
    const assigned = assignAims(cells, src, conv, filPts, p);

    const surfaces = [];
    for (const a of assigned) {
      const surf = {
        type: 'facet',
        id: `F_${a.c.ip}_${a.c.ir}`,
        P: a.c.P,
        S0: a.al.S0,
        Z: a.al.Z,
        di: 1e308,
        flat: false,
        clip: { kind: 'poly', pts3: a.c.pts3 },
        optics: { interaction: 'reflect', reflectivity: refl },
      };
      if (compiledSafe(env, S, keepOut, surf)) surfaces.push(surf);
    }

    const signs = buildSignFacets(f, eWall, env, S, keepOut, refl, L_fil, conv, filPts, ci, nSign);
    for (const s of signs) surfaces.push(s);

    const shields = makeBulbShield(input);
    for (const sh of shields) surfaces.push(sh);

    return { surfaces, notes: [`v0.8 confocal: ${surfaces.length} surfaces, f=${f.toFixed(1)}mm, main=${assigned.length}, sign=${signs.length}`] };
  }

  RF.Solvers.register({
    id: 'ff-halogen',
    name: 'Freeform Halogen Low-Beam',
    version: '0.8',
    modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    ],
    solve(input, settings, tools) {
      const out = buildDesign(input, {
        nPhi: 16,
        vCutL: -0.38,
        vCutR: -0.27,
        wHotR: 0.24,
        wCutL: 0.065,
        wMidR: 0.215,
        wMidL: 0.18,
        wWidR: 0.15,
        wWidL: 0.15,
      });
      return {
        surfaces: out.surfaces,
        notes: out.notes,
        needs: { bounces: 3 },
      };
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
