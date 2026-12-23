/* Flux headlamp bench: gemini4hydrogen-hl-v12-nudge-robust's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-gemini4hydrogen-hl-v12-nudge-robust--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — Edge-anchored segmented paraboloid reflector solver for FMVSS 108 low beam
 * with single-filament halogen bulbs in arbitrary housings, plus 1-pass traced calibration.
 */
(function () {
  'use strict';
  const D2R = Math.PI / 180;
  const R2D = 180 / Math.PI;

  function getCapInfo(input) {
    let capR = 4.25;
    let capX = 9.5;
    if (Array.isArray(input.fixed)) {
      for (const s of input.fixed) {
        if (s && s.clip && s.clip.kind === 'disc' && s.P) {
          capR = Math.max(capR, s.clip.r || 4.25);
          capX = s.P[0];
        }
      }
    }
    return { capR, capX };
  }

  function findFocalProfile(env, S0, keepOut, capR, phis) {
    const { envInterval } = RF.Geo;
    const minR = Math.max(keepOut + 1.0, capR + 0.8);
    const prof = [];

    for (let j = 0; j < phis.length; j++) {
      const phi = phis[j];
      const cp = Math.cos(phi), sp = Math.sin(phi);

      const nT = 56;
      const touts = new Float64Array(nT);
      const thetas = new Float64Array(nT);
      let maxTout = 0;
      for (let i = 0; i < nT; i++) {
        const th = (35 + (135 * i) / (nT - 1)) * D2R;
        thetas[i] = th;
        const dir = [Math.cos(th), Math.sin(th) * cp, Math.sin(th) * sp];
        const iv = envInterval(env, S0, dir);
        const t = iv[1] > 0 ? iv[1] * 0.96 : 0;
        touts[i] = t;
        if (t > maxTout) maxTout = t;
      }

      let bestF = minR * 0.6;
      let bestScore = -1;
      let bestThLo = 1.0, bestThHi = 1.0;

      for (let k = 0; k < 48; k++) {
        const f = minR * 0.5 + ((maxTout * 0.75 - minR * 0.5) * k) / 47;
        if (f <= 1) continue;
        let score = 0;
        let thLo = Infinity, thHi = -Infinity;
        for (let i = 0; i < nT; i++) {
          const th = thetas[i];
          const rParab = (2 * f) / (1 - Math.cos(th));
          const cylR = rParab * Math.sin(th);
          if (rParab >= minR && rParab <= touts[i] && cylR >= capR + 0.8) {
            const w = Math.sin(th) * Math.sin(th);
            score += w;
            if (th < thLo) thLo = th;
            if (th > thHi) thHi = th;
          }
        }
        const adjScore = score * Math.pow(f, 0.35);
        if (score > 0 && adjScore > bestScore) {
          bestScore = adjScore;
          bestF = f;
          bestThLo = thLo;
          bestThHi = thHi;
        }
      }

      prof.push({ phi, f: bestF, thLo: bestThLo, thHi: bestThHi });
    }
    return prof;
  }

  function shellPoint(env, S0, keepOut, capR, f, th, phi) {
    const { envInterval } = RF.Geo;
    const { V } = RF;
    const dir = [Math.cos(th), Math.sin(th) * Math.cos(phi), Math.sin(th) * Math.sin(phi)];
    const iv = envInterval(env, S0, dir);
    const maxT = iv[1] > 0 ? iv[1] * 0.96 : 0;
    const minT = Math.max(keepOut + 0.8, (capR + 0.6) / Math.max(0.15, Math.sin(th)));
    let r = (2 * f) / (1 - Math.cos(th));
    r = Math.max(minT, Math.min(maxT, r));
    return V.add(S0, V.mul(dir, r));
  }

  function filamentHalfAngles(P, S0, aimDir, source) {
    const { V } = RF;
    const dVec = V.sub(P, S0);
    const R = V.len(dVec) || 1;
    const u = V.mul(dVec, 1 / R);
    const n = V.norm(V.sub(aimDir, u));
    const aFil = V.norm(source.axis || [1, 0, 0]);
    const L = source.length || 4.5;
    const rad = source.radius || 0.7;

    const crossA = V.cross(aFil, u);
    const sinAlpha = V.len(crossA);
    let eAx = V.sub(aFil, V.mul(u, V.dot(aFil, u)));
    const eLen = V.len(eAx);
    eAx = eLen > 1e-6 ? V.mul(eAx, 1 / eLen) : [0, 1, 0];

    const eRef = V.sub(eAx, V.mul(n, 2 * V.dot(eAx, n)));
    const ez = Math.abs(eRef[2]);
    const ey = Math.abs(eRef[1]);

    const halfL = (L * 0.5 * sinAlpha) / R;
    const halfR = rad / R;

    const hv = R2D * (halfL * ez + halfR * Math.sqrt(Math.max(0, 1 - ez * ez)));
    const hh = R2D * (halfL * ey + halfR * Math.sqrt(Math.max(0, 1 - ey * ey)));
    return { hv, hh, R };
  }

  function facetViolates(facet, env, S0, keepOut) {
    const G = RF.Geo.compile([facet]);
    const tolE = 1e-6 * Math.max(...env.half);
    for (const poly of RF.Geo.outline(G, 0)) {
      for (const p of poly) {
        if (!RF.Geo.envInside(env, p, tolE)) return true;
        if (keepOut > 0 && RF.V.dist(p, S0) < keepOut * (1 - 1e-6)) return true;
      }
      if (keepOut > 0) {
        const c = RF.V.mul(poly.reduce((a, q) => RF.V.add(a, q), [0, 0, 0]), 1 / poly.length);
        const M = 4;
        for (let i = 0; i < poly.length; i++) {
          const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
          for (let a = 0; a <= M; a++) {
            for (let b = 0; a + b <= M; b++) {
              const q = RF.V.add(c, RF.V.add(RF.V.mul(RF.V.sub(p1, c), a / M), RF.V.mul(RF.V.sub(p2, c), b / M)));
              const dq = RF.V.norm(RF.V.sub(q, S0));
              const t = RF.Geo.intersect(G.D, G.poly, 0, S0[0], S0[1], S0[2], dq[0], dq[1], dq[2], 1e-9, Infinity);
              if (t >= 0 && t < keepOut * (1 - 1e-6)) return true;
            }
          }
        }
      }
    }
    return false;
  }

  function makeValidFacet(id, P, S0, Z, vg, ax, pts3, optics, env, keepOut) {
    const { V } = RF;
    const c = V.mul(pts3.reduce((a, q) => V.add(a, q), [0, 0, 0]), 1 / pts3.length);
    for (const scale of [1.0, 0.94, 0.85, 0.72]) {
      const sPts = scale === 1.0 ? pts3 : pts3.map((q) => V.add(c, V.mul(V.sub(q, c), scale)));
      const f = {
        type: 'facet',
        id,
        P,
        S0,
        Z,
        flat: false,
        di: Infinity,
        vg,
        ax,
        clip: { kind: 'poly', pts3: sPts },
        optics
      };
      if (!facetViolates(f, env, S0, keepOut)) return f;
    }
    return null;
  }

  function scalePoly(pts3, s) {
    const { V } = RF;
    const c = V.mul(pts3.reduce((a, q) => V.add(a, q), [0, 0, 0]), 1 / pts3.length);
    return pts3.map((q) => V.add(c, V.mul(V.sub(q, c), s)));
  }

  function buildDesign(input, params) {
    const { V } = RF;
    const S0 = input.source.pos.slice();
    const env = input.envelope;
    const keepOut = env.keepOut || 0;
    const maxFacets = Math.max(1, (input.limits && input.limits.maxFacets) || 100);
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const conv = (input.spec && input.spec.conv) || 'A';
    const optics = { interaction: 'reflect', reflectivity: refl };
    const { capR } = getCapInfo(input);

    const nTheta = maxFacets >= 80 ? 5 : maxFacets >= 40 ? 4 : 3;
    const nPhi = Math.max(4, Math.floor(maxFacets / nTheta));

    const phiEdges = [];
    const phiMids = [];
    for (let j = 0; j <= nPhi; j++) phiEdges.push((j / nPhi) * 2 * Math.PI);
    for (let j = 0; j < nPhi; j++) phiMids.push(0.5 * (phiEdges[j] + phiEdges[j + 1]));

    const profEdges = findFocalProfile(env, S0, keepOut, capR, phiEdges);
    const profMids = findFocalProfile(env, S0, keepOut, capR, phiMids);

    const surfaces = [];
    const meta = []; // store role for optional refinement
    let fid = 0;
    let signMask = 0;
    let fg4Done = 0;
    let sideIdx = 0;
    let cutDone = 0;

    for (let j = 0; j < nPhi; j++) {
      const p0 = profEdges[j], p1 = profEdges[j + 1], pm = profMids[j];
      const phi0 = phiEdges[j], phi1 = phiEdges[j + 1], phiMid = phiMids[j];
      const thLo = Math.max(p0.thLo, p1.thLo, pm.thLo);
      let thHi = Math.min(p0.thHi, p1.thHi, pm.thHi);
      if (!(thHi > thLo + 0.05)) continue;

      const horizWeight = Math.abs(Math.cos(phiMid));
      const isSide = horizWeight >= 0.50;
      const isDeadHoriz = horizWeight >= 0.85;

      if (!isSide) {
        thHi = Math.min(thHi, 94 * D2R);
        if (!(thHi > thLo + 0.05)) continue;
      }

      const rings = isSide ? nTheta : Math.min(3, nTheta);

      for (let i = 0; i < rings; i++) {
        const t0 = thLo + ((thHi - thLo) * i) / rings;
        const t1 = thLo + ((thHi - thLo) * (i + 1)) / rings;
        const tMid = 0.5 * (t0 + t1);

        let pts3 = [
          shellPoint(env, S0, keepOut, capR, p0.f, t0, phi0),
          shellPoint(env, S0, keepOut, capR, p0.f, t1, phi0),
          shellPoint(env, S0, keepOut, capR, p1.f, t1, phi1),
          shellPoint(env, S0, keepOut, capR, p1.f, t0, phi1)
        ];
        const P = shellPoint(env, S0, keepOut, capR, pm.f, tMid, phiMid);

        const approxAim = RF.FarField.dirOf(0, -0.5, conv);
        const { hv, hh } = filamentHalfAngles(P, S0, approxAim, input.source);

        let h = 0, v = -1.0, vgH = 0, vgV = 0, role = 'fill';

        if (isSide) {
          if (isDeadHoriz && i <= 1 && cutDone < 3) {
            // Dedicated dead-horizontal sectors for razor-sharp, flat cut-off at -1.5L..-3.5L
            h = -2.4;
            v = params.cutV - hv;
            vgH = params.cutVgH;
            role = 'cutL';
            cutDone++;
          } else if (i === 0) {
            // Outer sharpest ring: straight reach R & hot spot (keep left edge >= +0.5 deg)
            const sub = sideIdx % 3;
            if (sub === 0) {
              h = Math.max(1.1, hh * 0.6);
              v = -0.18 - hv * 0.88;
              vgH = 0;
              role = 'reachR';
            } else if (sub === 1) {
              h = Math.max(1.9, hh * 0.85 + 0.3);
              v = -0.15 - hv * 0.90;
              vgH = 0;
              role = 'hotR';
            } else {
              h = 1.6;
              v = params.cutV - hv;
              vgH = -0.001;
              role = 'hotR';
            }
          } else if (i === 1) {
            const sub = sideIdx % 4;
            if (sub === 0) { h = 2.4; v = -0.20 - hv; vgH = -0.001; role = 'hotR'; }
            else if (sub === 1) { h = 4.2; v = -0.25 - hv; vgH = -0.002; role = 'hotR'; }
            else if (sub === 2) { h = 1.3; v = params.cutV - hv; vgH = -0.002; role = 'hotR'; }
            else { h = -7.2; v = params.cutV - hv; vgH = -0.004; role = 'curveL'; }
          } else if (i === 2) {
            // 250m curves & 2D 9L/R
            const sub = sideIdx % 4;
            if (sub === 0) { h = 7.5; v = -0.25 - hv; vgH = -0.003; role = 'curveR'; }
            else if (sub === 1) { h = -7.5; v = params.cutV - hv; vgH = -0.003; role = 'curveL'; }
            else if (sub === 2) { h = 6.5; v = -0.30 - hv; vgH = -0.002; role = 'curveR'; }
            else { h = -6.0; v = params.cutV - hv; vgH = -0.004; role = 'curveL'; }
          } else if (i === 3) {
            // 150m curves & 2D 12L/R
            const side = (sideIdx % 2 === 0 ? 1 : -1);
            h = side * 11.5;
            v = params.cutV - hv;
            vgH = -0.004;
            role = side > 0 ? 'wideR' : 'wideL';
          } else {
            // Wide 2D 15L/R & 4D 20L/R
            const side = (sideIdx % 2 === 0 ? 1 : -1);
            if (fg4Done < params.fg4Max) {
              h = (fg4Done % 2 === 0 ? 18.5 : -18.5);
              v = -3.4 + 0.3 * hv;
              vgH = -0.003;
              role = 'fg20';
              fg4Done++;
            } else {
              h = side * 14.5;
              v = Math.min(-1.2, params.cutV - hv);
              vgH = -0.005;
              role = 'wide';
            }
          }
        } else {
          // Top / bottom sectors: place 4 dedicated sign facets on inner ring
          if (i === rings - 1 && (signMask & 15) !== 15) {
            if (!(signMask & 1)) {
              // 4U 8L (min 64)
              pts3 = scalePoly(pts3, params.signScaleL4);
              h = -7.8; v = 3.6; vgH = -0.005; vgV = 0; role = 'sign4L';
              signMask |= 1;
            } else if (!(signMask & 2)) {
              // 4U 8R (min 64)
              pts3 = scalePoly(pts3, params.signScaleR4);
              h = 7.8; v = 3.6; vgH = -0.005; vgV = 0; role = 'sign4R';
              signMask |= 2;
            } else if (!(signMask & 4)) {
              // 2U 4L (min 135) & H 4L (min 135), keep 1U 1.5L-L <= 700
              pts3 = scalePoly(pts3, params.signScaleL2);
              h = -4.2; v = 2.0; vgH = -0.005; vgV = 0; role = 'sign2L';
              signMask |= 4;
            } else {
              // 0.5U 1R-3R (500..2700) & 1.5U 1R-3R (200..1400), keep 1.5U 1R-R <= 1400
              pts3 = scalePoly(pts3, params.signScaleR1);
              h = 2.0; v = 0.58; vgH = -0.004; vgV = 0; role = 'sign1R';
              signMask |= 8;
            }
          } else if (i === rings - 1 && params.extraSign1R && !params._extra1RDone) {
            pts3 = scalePoly(pts3, 0.55);
            h = 2.0; v = 0.58; vgH = -0.004; vgV = 0; role = 'sign1R';
            params._extra1RDone = true;
          } else {
            const hs = [-14, -8, 1, 8, 14];
            h = hs[(j + i) % 5];
            v = params.cutV - hv;
            vgH = params.topVgH;
            vgV = 0;
            role = 'topbot';
          }
        }

        const aimDir = RF.FarField.dirOf(h, v, conv);
        const Z = V.add(P, V.mul(aimDir, 25000));
        const ax = [0, 1, 0];
        const f = makeValidFacet('f' + fid++, P, S0, Z, [vgH, vgV], ax, pts3, optics, env, keepOut);
        if (f) {
          surfaces.push(f);
          meta.push({ role, h, v, hv });
        }
      }
      if (isSide) sideIdx++;
    }

    return { surfaces, meta, nPhi, nTheta };
  }

  RF.Solvers.register({
    id: 'hl-parab-v1',
    name: 'Headlamp Paraboloid Segmenter',
    version: '1.4',
    modes: ['paint'],
    settings: [
      { key: 'cutV', label: 'Cut-off top (deg)', type: 'number', min: -1.5, max: 0.5, step: 0.05, default: -0.28 },
      { key: 'refine', label: 'Traced calibration', type: 'checkbox', default: true }
    ],
    solve(input, settings, tools) {
      const params = {
        cutV: settings.cutV,
        cutVgH: -0.006,
        topVgH: -0.005,
        signScaleL4: 0.45,
        signScaleR4: 0.45,
        signScaleL2: 0.40,
        signScaleR1: 0.90,
        extraSign1R: false,
        _extra1RDone: false,
        fg4Max: 6
      };

      let best = buildDesign(input, params);

      if (settings.refine && tools && typeof tools.trace === 'function' && input.spec) {
        const tr = tools.trace(best.surfaces, { rays: 180000, spec: true });
        if (tr && tr.spec && Array.isArray(tr.spec.rows)) {
          const get = (sub) => tr.spec.rows.find((r) => r.name.includes(sub));
          let changed = false;

          // 1. Check 0.86D 3.5L (max 12000, min 1800)
          const r35L = get('0.86D 3.5L');
          if (r35L && r35L.value > 8500) {
            params.cutVgH = -0.011;
            changed = true;
          }

          // 2. Check 0.5U 1R-3R (500..2700) & 1.5U 1R to R (max 1400)
          const r05R = get('0.5U 1R');
          const r15RR = get('1.5U 1R to R');
          if (r05R && r05R.value < 380) {
            params.extraSign1R = true;
            changed = true;
          } else if (r05R && r05R.value > 2100) {
            params.signScaleR1 = params.signScaleR1 * 0.72;
            changed = true;
          }
          if (r15RR && r15RR.value > 1250) {
            params.signScaleR1 = params.signScaleR1 * 0.88;
            changed = true;
          }

          // 3. Check 1U 1.5L to L (max 700) & 2U 4L (min 135)
          const r1UL = get('1U 1.5L');
          const r2UL = get('2U 4L');
          if (r2UL && r2UL.value < 170) {
            params.signScaleL2 = Math.min(0.85, params.signScaleL2 * 1.45);
            changed = true;
          } else if (r1UL && r1UL.value > 580) {
            params.signScaleL2 = params.signScaleL2 * 0.75;
            changed = true;
          }

          // 4. Check 4U 8L & 4U 8R (min 64)
          const r4UL = get('4U 8L');
          const r4UR = get('4U 8R');
          if (r4UL && r4UL.value < 90) { params.signScaleL4 = Math.min(0.95, params.signScaleL4 * 1.35); changed = true; }
          if (r4UR && r4UR.value < 90) { params.signScaleR4 = Math.min(0.95, params.signScaleR4 * 1.35); changed = true; }

          // 5. Check 4D 20L & 4D 20R (min 300) & 4D 4R (max 12500)
          const r4DL = get('4D 20L');
          const r4DR = get('4D 20R');
          if ((r4DL && r4DL.value < 420) || (r4DR && r4DR.value < 420)) {
            params.fg4Max = 8;
            changed = true;
          }
          const r4D4R = get('4D 4R');
          if (r4D4R && r4D4R.value > 9500) {
            params.topVgH = -0.010;
            changed = true;
          }

          if (changed) {
            best = buildDesign(input, params);
          }
        }
      }

      return {
        surfaces: best.surfaces,
        notes: [`placed ${best.surfaces.length} facets on ${best.nPhi}x${best.nTheta} paraboloid shell`]
      };
    }
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
