/* Flux headlamp bench: gemini4helium-app-hl-v14-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-gemini4helium-app-hl-v14-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — Self-calibrating free-form multi-segment reflector solver for FMVSS 108 LB2V low beam (v1.4).
 * Self-contained single file; uses only RF.* from js/solver-env.js.
 */
(function () {
  'use strict';
  const D2R = Math.PI / 180;
  const R2D = 180 / Math.PI;

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function len(a) { return Math.hypot(a[0], a[1], a[2]); }
  function norm(a) { const L = len(a) || 1; return [a[0] / L, a[1] / L, a[2] / L]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

  function shrinkEnv(env, marginMm) {
    return Object.assign({}, env, { half: env.half.map((v) => Math.max(1, v - marginMm)) });
  }

  function parabPt(S0, f, r, phi) {
    return [S0[0] - f + (r * r) / (4 * f), S0[1] + r * Math.cos(phi), S0[2] + r * Math.sin(phi)];
  }

  function maxRParaboloid(env, S0, f, phi, rCap) {
    const cp = Math.cos(phi), sp = Math.sin(phi);
    const ok = (r) => RF.Geo.envInside(env, [S0[0] - f + (r * r) / (4 * f), S0[1] + r * cp, S0[2] + r * sp], 0);
    if (!ok(0)) return 0;
    let lo = 0, hi = rCap, probe = 10;
    while (probe < hi && ok(probe)) probe *= 1.35;
    hi = Math.min(hi, probe);
    for (let i = 0; i < 24; i++) {
      const mid = 0.5 * (lo + hi);
      if (ok(mid)) lo = mid; else hi = mid;
    }
    return lo;
  }

  function filamentHalfVAtPoint(Q, S0, src, ah) {
    const ax = norm(src.axis || [1, 0, 0]);
    const hL = 0.5 * (src.length || 4.1);
    const R = src.radius || 0.65;
    const u0 = Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
    const b1 = norm(cross(ax, u0));
    const b2 = norm(cross(ax, b1));
    const baseV = Math.asin(clamp(ah[2], -1, 1)) * R2D;
    const shQ = norm(sub(S0, Q));
    const nQ = norm(add(shQ, ah));
    let maxUp = 0;
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const dS = add(mul(ax, sx * hL), add(mul(b1, R * Math.cos(a)), mul(b2, R * Math.sin(a))));
        const inc = norm(sub(Q, add(S0, dS)));
        const k = 2 * dot(inc, nQ);
        const rd = norm(sub(inc, mul(nQ, k)));
        const v = Math.asin(clamp(rd[2], -1, 1)) * R2D;
        if (v - baseV > maxUp) maxUp = v - baseV;
      }
    }
    return maxUp;
  }

  function estimateFacetLumens(pts3, S0, src, refl) {
    const c = [0, 0, 0];
    for (const p of pts3) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
    c[0] /= pts3.length; c[1] /= pts3.length; c[2] /= pts3.length;
    const sv = sub(c, S0);
    const r = len(sv) || 1;
    const sh = mul(sv, 1 / r);
    let area = 0;
    for (let i = 1; i + 1 < pts3.length; i++) {
      area += 0.5 * len(cross(sub(pts3[i], pts3[0]), sub(pts3[i + 1], pts3[0])));
    }
    const n = norm(add(mul(sh, -1), [1, 0, 0]));
    const cosInc = Math.max(0, dot(mul(sh, -1), n));
    const dOmega = (area * cosInc) / (r * r);
    const ax = norm(src.axis || [1, 0, 0]);
    const cosT = clamp(Math.abs(dot(sh, ax)), 0, 1);
    const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
    return src.power * refl * (sinT * dOmega) / (Math.PI * Math.PI);
  }

  function sourceLuminance(src) {
    const R = src.radius || 0.65;
    const L = src.length || 4.1;
    const skinArea = 2 * Math.PI * R * (L + R);
    return src.power / (Math.PI * skinArea);
  }

  function makeFacet(id, pts3, S0, hDeg, vDeg, refl, divH, conv) {
    const c = [0, 0, 0];
    for (const p of pts3) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
    c[0] /= pts3.length; c[1] /= pts3.length; c[2] /= pts3.length;
    const d = RF.FarField.dirOf(hDeg, vDeg, conv);
    const Z = add(c, mul(d, 25000));
    const s = {
      type: 'facet',
      id,
      P: c,
      S0: S0.slice(),
      Z,
      flat: false,
      di: Infinity,
      clip: { kind: 'poly', pts3 },
      optics: { interaction: 'reflect', reflectivity: refl },
    };
    if (divH && Math.abs(divH) > 1e-6) {
      s.vg = [0, -divH];
      s.ax = [0, 0, 1];
    }
    return s;
  }

  function surfaceOk(surf, env, S0, keepOut) {
    let C;
    try { C = RF.Geo.compile([surf]); } catch (e) { return false; }
    const polys = RF.Geo.outline(C, 0);
    for (const poly of polys) {
      for (const p of poly) {
        if (!RF.Geo.envInside(env, p, 0)) return false;
        if (keepOut > 0 && len(sub(p, S0)) < keepOut) return false;
      }
      if (keepOut > 0) {
        const c = poly.reduce((a, q) => add(a, q), [0, 0, 0]);
        c[0] /= poly.length; c[1] /= poly.length; c[2] /= poly.length;
        for (let i = 0; i < poly.length; i++) {
          const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
          for (let a = 0; a <= 3; a++) for (let b = 0; a + b <= 3; b++) {
            const q = add(c, add(mul(sub(p1, c), a / 3), mul(sub(p2, c), b / 3)));
            const dq = norm(sub(q, S0));
            const t = RF.Geo.intersect(C.D, C.poly, 0, S0[0], S0[1], S0[2], dq[0], dq[1], dq[2], 1e-9, Infinity);
            if (t >= 0 && t < keepOut) return false;
          }
        }
      }
    }
    return true;
  }

  function makeSafeFacet(id, S0, f, phi0, phi1, r0a, r0b, r1a, r1b, hDeg, vDeg, refl, divH, conv, envRaw, keepOut) {
    for (let s = 0; s < 6; s++) {
      const shrink = 1 - s * 0.04;
      const ra1 = r0a + (r0b - r0a) * shrink;
      const rb1 = r1a + (r1b - r1a) * shrink;
      if (ra1 - r0a < 0.8 || rb1 - r1a < 0.8) return null;
      const pts3 = [
        parabPt(S0, f, r0a, phi0),
        parabPt(S0, f, ra1, phi0),
        parabPt(S0, f, rb1, phi1),
        parabPt(S0, f, r1a, phi1),
      ];
      const surf = makeFacet(id, pts3, S0, hDeg, vDeg, refl, divH, conv);
      if (surfaceOk(surf, envRaw, S0, keepOut)) return surf;
    }
    return null;
  }

  function makeSignFacet(id, S0, f, phi, rPos, sideMm, hDeg, vDeg, refl, spreadDeg, fwdBase, conv, envRaw, keepOut) {
    const fwds = [fwdBase, Math.max(4.0, fwdBase - 2.5), fwdBase + 2.5, 3.0];
    for (const fwd of fwds) {
      const P0 = parabPt(S0, f, rPos, phi);
      const toSrc = norm(sub(S0, P0));
      const P = add(P0, mul(toSrc, fwd));
      const n = norm(add(toSrc, RF.FarField.dirOf(hDeg, vDeg, conv)));
      const u0 = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
      const ex = norm(cross(n, u0));
      const ey = norm(cross(n, ex));
      const hw = 0.5 * sideMm * (spreadDeg > 0 ? 1.6 : 1.0);
      const hh = 0.5 * sideMm * (spreadDeg > 0 ? 0.65 : 1.0);
      const pts3 = [
        add(P, add(mul(ex, -hw), mul(ey, -hh))),
        add(P, add(mul(ex,  hw), mul(ey, -hh))),
        add(P, add(mul(ex,  hw), mul(ey,  hh))),
        add(P, add(mul(ex, -hw), mul(ey,  hh))),
      ];
      const divH = spreadDeg > 0 ? (spreadDeg * D2R) / Math.max(4, 2 * hw) : 0;
      const surf = makeFacet(id, pts3, S0, hDeg, vDeg, refl, divH, conv);
      if (surfaceOk(surf, envRaw, S0, keepOut)) return surf;
    }
    return null;
  }

  function chooseFocalLength(envSafe, S0, keepOut) {
    const backInterval = RF.Geo.envInterval(envSafe, S0, [-1, 0, 0]);
    const backDist = Math.max(keepOut + 2, backInterval[1] - 0.5);
    return clamp(backDist * 0.96, keepOut + 6, 48);
  }

  function buildGeometry(input, state) {
    const src = input.source;
    const S0 = src.pos.slice();
    const envRaw = input.envelope;
    const envSafe = shrinkEnv(envRaw, 0.9);
    const keepOut = (envRaw.keepOut || 0) + 0.5;
    const refl = input.limits.reflectivity;
    const maxFacets = input.limits.maxFacets;
    const conv = (input.spec && input.spec.conv) || 'A';

    const f = chooseFocalLength(envSafe, S0, keepOut);
    const rCap = Math.max(envSafe.half[1], envSafe.half[2]) * 2.2;
    const Lsrc = sourceLuminance(src);

    const nSign = Math.min(state.signSpecs.length, Math.max(0, maxFacets - 20));
    const mainBudget = maxFacets - nSign;

    const nAz = 18;
    const nRad = Math.min(5, Math.floor(mainBudget / nAz));
    const cells = [];

    for (let ia = 0; ia < nAz; ia++) {
      const phi0 = (2 * Math.PI * ia) / nAz;
      const phi1 = (2 * Math.PI * (ia + 1)) / nAz;
      const phiM = 0.5 * (phi0 + phi1);
      const rMax0 = maxRParaboloid(envSafe, S0, f, phi0, rCap);
      const rMax1 = maxRParaboloid(envSafe, S0, f, phi1, rCap);
      const rMaxM = Math.min(rMax0, rMax1);
      const sp = Math.abs(Math.sin(phiM));
      const minFloor = keepOut + 3.0 + sp * 12.0;
      const rMin = Math.max(minFloor, rMaxM * 0.16);
      if (rMaxM <= rMin + 4.0) continue;

      for (let ir = 0; ir < nRad; ir++) {
        const t0 = ir / nRad, t1 = (ir + 1) / nRad;
        const r0a = lerp(rMin, rMax0, t0), r0b = lerp(rMin, rMax0, t1);
        const r1a = lerp(rMin, rMax1, t0), r1b = lerp(rMin, rMax1, t1);
        const pts3 = [
          parabPt(S0, f, r0a, phi0),
          parabPt(S0, f, r0b, phi0),
          parabPt(S0, f, r1b, phi1),
          parabPt(S0, f, r1a, phi1),
        ];
        const P = [0, 1, 2].map((k) => 0.25 * (pts3[0][k] + pts3[1][k] + pts3[2][k] + pts3[3][k]));
        const ahNom = RF.FarField.dirOf(0, -1, conv);
        const halfV = filamentHalfVAtPoint(P, S0, src, ahNom);
        const lm = estimateFacetLumens(pts3, S0, src, refl);
        const sectorW = 0.5 * (len(sub(pts3[3], pts3[0])) + len(sub(pts3[2], pts3[1])));
        cells.push({ ia, ir, phi0, phi1, phiM, r0a, r0b, r1a, r1b, pts3, P, halfV, lm, sectorW });
      }
    }

    cells.sort((a, b) => a.halfV - b.halfV);

    const surfaces = [];
    let sid = 0;
    const totalLm = cells.reduce((s, c) => s + c.lm, 0) || 1;
    let accLm = 0;

    let slotCutL = 0, slotHot = 0, slotMid = 0, slotWide = 0;
    for (const c of cells) {
      if (surfaces.length >= mainBudget) break;
      const frac = accLm / totalLm;
      accLm += c.lm;

      let hAim = 0, vTop = state.vCutL, spreadDeg = 3.0;
      if (frac < state.cutLFrac) {
        // One continuous flat cliff across 1.5L, 2.5L, and 3.5L
        const hs = [-2.0, -2.6, -2.3, -2.9];
        hAim = hs[slotCutL % hs.length];
        spreadDeg = 5.6;
        vTop = state.vCutL;
        slotCutL++;
      } else if (frac < state.cutLFrac + state.hotRFrac) {
        // Keep hotR shifted slightly right so filament horizontal width does not blur scan 1.5L
        const hs = [2.6, 4.6, 2.4, 5.0, 2.9, 5.6, 2.7, 4.3];
        const sps = [3.2, 6.8, 3.0, 7.2, 3.5, 7.0, 3.2, 6.5];
        hAim = hs[slotHot % hs.length];
        spreadDeg = sps[slotHot % sps.length];
        vTop = state.vCutR;
        slotHot++;
      } else if (frac < state.cutLFrac + state.hotRFrac + state.midFrac) {
        const hs = [9.0, -10.0, 12.5, -13.0, 7.5, -9.0, 14.5, -14.5];
        hAim = hs[slotMid % hs.length];
        spreadDeg = 9.0;
        vTop = hAim > 0 ? (state.vCutR - 0.18) : (state.vCutL - 0.08);
        slotMid++;
      } else {
        const hs = [16.5, -16.5, 19.5, -19.5, 13.5, -13.5, 12.0, -12.0];
        hAim = hs[slotWide % hs.length];
        spreadDeg = 18.0;
        vTop = state.vCutL - 0.30;
        slotWide++;
      }

      const ahGuess = RF.FarField.dirOf(hAim, vTop - c.halfV, conv);
      const extC = filamentHalfVAtPoint(c.P, S0, src, ahGuess);
      const vAim = clamp(vTop - extC - 0.05, -4.6, vTop - 0.15);
      const divH = (spreadDeg * D2R) / Math.max(8, c.sectorW);

      const surf = makeSafeFacet(
        'F' + (sid++), S0, f, c.phi0, c.phi1, c.r0a, c.r0b, c.r1a, c.r1b,
        hAim, vAim, refl, divH, conv, envRaw, envRaw.keepOut || 0
      );
      if (surf) surfaces.push(surf);
    }

    for (let i = 0; i < nSign; i++) {
      const st = state.signSpecs[i];
      const rMax = maxRParaboloid(envSafe, S0, f, st.phi, rCap);
      const rPos = Math.max(keepOut + 10.0, rMax * st.rFrac);
      const sideMm = clamp(st.sideMm, st.minSide, 15.0);
      const sf = makeSignFacet(st.id, S0, f, st.phi, rPos, sideMm, st.h, st.v, refl, st.spreadDeg, st.fwd, conv, envRaw, envRaw.keepOut || 0);
      if (sf) surfaces.push(sf);
    }

    return { surfaces, f, Lsrc };
  }

  function rowByName(rows, name, isMin) {
    return rows.find((r) => r.name === name && (isMin === undefined || r.isMin === isMin));
  }

  RF.Solvers.register({
    id: 'ff-lb2v',
    name: 'Free-form LB2V reflector',
    version: '1.4',
    modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    ],
    solve(input, settings, tools) {
      const src = input.source;
      const refl = input.limits.reflectivity;
      const Lsrc = sourceLuminance(src);
      const baseSide = (cd) => clamp(Math.sqrt(cd / (Math.max(1, Lsrc) * refl * 0.65)), 3.2, 13.5);

      const state = {
        cutLFrac: 0.044,
        hotRFrac: 0.396,
        midFrac: 0.30,
        vCutL: -0.46,
        vCutR: -0.10,
        signSpecs: [
          { id: 'S_4U8L',  row: '4U 8L',      h: -8.0, v:  4.0,  target: 400,  maxRow: null,             maxBound: 0,    phi:  0.08,           rFrac: 0.65, fwd: 10.0, sideMm: baseSide(620),  minSide: baseSide(520), spreadDeg: 0 },
          { id: 'S_4U8R',  row: '4U 8R',      h:  8.0, v:  4.0,  target: 400,  maxRow: null,             maxBound: 0,    phi:  Math.PI - 0.08, rFrac: 0.65, fwd: 10.0, sideMm: baseSide(620),  minSide: baseSide(520), spreadDeg: 0 },
          { id: 'S_2U4L',  row: '2U 4L',      h: -4.0, v:  2.0,  target: 580,  maxRow: '1U 1.5L to L',   maxBound: 600,  phi: -0.08,           rFrac: 0.65, fwd: 10.0, sideMm: baseSide(1100), minSide: baseSide(900), spreadDeg: 0 },
          { id: 'S_H4L',   row: 'H 4L',       h: -4.0, v: -0.08, target: 300,  maxRow: '0.5U 1.5L to L', maxBound: 680,  phi:  Math.PI + 0.08, rFrac: 0.86, fwd: 7.5,  sideMm: baseSide(280),  minSide: baseSide(160), spreadDeg: 0 },
          { id: 'S_H8L',   row: 'H 8L',       h: -8.0, v: -0.08, target: 320,  maxRow: '0.5U 1.5L to L', maxBound: 680,  phi:  0.20,           rFrac: 0.86, fwd: 7.5,  sideMm: baseSide(320),  minSide: baseSide(280), spreadDeg: 0 },
          { id: 'S_15U2R', row: '1.5U 1R–3R', h:  2.0, v:  1.5,  target: 650,  maxRow: '1.5U 1R to R',   maxBound: 1050, phi:  Math.PI - 0.20, rFrac: 0.86, fwd: 7.5,  sideMm: baseSide(820),  minSide: baseSide(560), spreadDeg: 2.2 },
          { id: 'S_05U2R', row: '0.5U 1R–3R', h:  2.0, v:  0.5,  target: 1250, maxRow: '0.5U 1R–3R',     maxBound: 2200, phi:  Math.PI + 0.20, rFrac: 0.86, fwd: 7.5,  sideMm: baseSide(1400), minSide: baseSide(950), spreadDeg: 2.2 },
        ],
      };

      let built = buildGeometry(input, state);
      const notes = [];

      if (tools && typeof tools.trace === 'function') {
        const calRays = 600000;
        const nIter = 3;
        for (let iter = 0; iter < nIter; iter++) {
          const tr = tools.trace(built.surfaces, { rays: calRays, spec: true, seed: input.seed });
          const rows = tr && tr.spec && tr.spec.rows;
          if (!rows) break;

          for (const st of state.signSpecs) {
            const r = rowByName(rows, st.row, true);
            const rm = st.maxRow ? rowByName(rows, st.maxRow, false) : null;
            if (!r) continue;
            if (rm && rm.value > st.maxBound) {
              st.sideMm = clamp(st.sideMm * clamp(Math.pow(st.maxBound / rm.value, 0.40), 0.72, 0.92), st.minSide, 15.0);
            } else if (r.value < 15) {
              st.sideMm = clamp(st.sideMm * 1.30, st.minSide, 15.0);
            } else {
              const ratio = clamp(Math.pow(st.target / r.value, 0.28), 0.80, 1.35);
              st.sideMm = clamp(st.sideMm * ratio, st.minSide, 15.0);
            }
          }

          const r35Lmax = rowByName(rows, '0.86D 3.5L', false);
          if (r35Lmax && r35Lmax.value > 8500) {
            const scale = clamp(7500 / r35Lmax.value, 0.50, 0.85);
            state.cutLFrac = Math.max(0.015, state.cutLFrac * scale);
          } else if (r35Lmax && r35Lmax.value < 3500) {
            state.cutLFrac = Math.min(0.12, state.cutLFrac + 0.012);
          }

          built = buildGeometry(input, state);
          if (tools.progress) tools.progress((iter + 1) / nIter);
        }
        notes.push('cal3 cutL=' + state.cutLFrac.toFixed(3) + ' vCutL=' + state.vCutL.toFixed(2) + ' vCutR=' + state.vCutR.toFixed(2));
      }

      notes.unshift('v1.4 free-form facets=' + built.surfaces.length + ' f=' + built.f.toFixed(1) + 'mm');
      return { surfaces: built.surfaces, notes };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
