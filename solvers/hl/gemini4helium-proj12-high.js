/* Flux headlamp bench: gemini4helium-proj12-high's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-gemini4helium-proj12-high--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — Parametric projector low-beam solver (v1.2).
 * Conic rear bowl + 9 side-matched wings + biconvex lens + curved absorbing cut-off shield
 * + glare cap + exact-Snell calibrated sign wedges (using tools.trace with bounces: 10).
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const D2R = Math.PI / 180;

  function norm3(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }

  function makeBiconvexLens(xLensFront, fL, r, ior, R1, tEdge) {
    const P1 = (ior - 1) / R1;
    const R2 = -(ior - 1) / (1 / fL - P1);
    const s1 = RF.Geo.conicSag(R1, 0, r);
    const s2 = -RF.Geo.conicSag(R2, -1, r);
    const tC = s1 + s2 + (tEdge || 2.0);
    return {
      lens: {
        type: 'lens', id: 'lens', O: [xLensFront, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], r,
        front: { z: 0, R: R1, k: 0 }, back: { z: tC, R: R2, k: -1 }, ior, fresnelT: 0.96,
      },
      tC, R1, R2,
    };
  }

  // Trace marginal rays from (xNom+dx, y, 0) through the lens to map the curved focal surface x(y), h(y).
  function measureShieldCurve(lens, xNom, ySamples, dxRange) {
    const X = RF.Solvers.expandLenses([lens], { media: true });
    const G = RF.Geo.compile(X.surfaces);
    const nS = X.surfaces.length;
    const targetX = lens.O[0] + lens.front.z;
    const rAp = lens.r * 0.85;
    const pts = [];
    const nrm = new Float64Array(3);
    for (let yi = 0; yi < ySamples.length; yi++) {
      const y = ySamples[yi];
      let bestX = xNom, bestStd = Infinity, bestH = 0;
      for (let dx = -dxRange; dx <= dxRange; dx += 0.5) {
        const ox = xNom + dx, oy = y, oz = 0;
        const vs = [], hs = [];
        for (const fy of [-0.55, -0.33, -0.11, 0.11, 0.33, 0.55]) {
          for (const fz of [-0.47, -0.24, 0, 0.24, 0.47]) {
            const py = fy * lens.r, pz = fz * lens.r;
            if (py * py + pz * pz > rAp * rAp) continue;
            const tx = targetX - ox, ty = py - oy, tz = pz - oz;
            const L = Math.hypot(tx, ty, tz);
            let dxr = tx / L, dyr = ty / L, dzr = tz / L;
            let oxr = ox, oyr = oy, ozr = oz, ok = true;
            for (let step = 0; step < 2 && ok; step++) {
              let tB = Infinity, kB = -1;
              for (let k = 0; k < nS; k++) {
                const t = RF.Geo.intersect(G.D, G.poly, k, oxr, oyr, ozr, dxr, dyr, dzr, 1e-4, tB);
                if (t >= 0 && t < tB) { tB = t; kB = k; }
              }
              if (kB < 0 || X.surfaces[kB].optics.interaction !== 'refract') { ok = false; break; }
              const hx = oxr + tB * dxr, hy = oyr + tB * dyr, hz = ozr + tB * dzr;
              RF.Geo.intersect(G.D, G.poly, kB, oxr, oyr, ozr, dxr, dyr, dzr, 1e-4, Infinity);
              RF.Geo.frontNormal(G.D, kB, RF.Geo.HIT[0], RF.Geo.HIT[1], RF.Geo.HIT[2], nrm);
              let ci = dxr * nrm[0] + dyr * nrm[1] + dzr * nrm[2];
              let n1, n2, mx = nrm[0], my = nrm[1], mz = nrm[2];
              if (ci < 0) { n1 = 1; n2 = lens.ior; ci = -ci; }
              else { n1 = lens.ior; n2 = 1; mx = -mx; my = -my; mz = -mz; }
              const eta = n1 / n2;
              const kk = 1 - eta * eta * (1 - ci * ci);
              if (kk < 0) { ok = false; break; }
              const f = eta * ci - Math.sqrt(kk);
              dxr = eta * dxr + f * mx; dyr = eta * dyr + f * my; dzr = eta * dzr + f * mz;
              const dl = Math.hypot(dxr, dyr, dzr);
              dxr /= dl; dyr /= dl; dzr /= dl;
              oxr = hx; oyr = hy; ozr = hz;
            }
            if (ok) {
              const hv = RF.FarField.hvOf([dxr, dyr, dzr], 'A');
              hs.push(hv[0]); vs.push(hv[1]);
            }
          }
        }
        if (vs.length >= 10) {
          let mv = 0, mh = 0;
          for (let i = 0; i < vs.length; i++) { mv += vs[i]; mh += hs[i]; }
          mv /= vs.length; mh /= vs.length;
          let s2 = 0;
          for (let i = 0; i < vs.length; i++) { const d = vs[i] - mv; s2 += d * d; }
          const std = Math.sqrt(s2 / vs.length);
          if (std < bestStd) { bestStd = std; bestX = ox; bestH = mh; }
        }
      }
      pts.push({ y, x: bestX, h: bestH, std: bestStd });
    }
    return pts;
  }

  // Deterministic trace from the full filament cylinder to bin forward-exiting rays across the lens exit plane.
  function measureExitBeam(surfaces, source, lens, nRays) {
    const X = RF.Solvers.expandLenses(surfaces, { media: true });
    const G = RF.Geo.compile(X.surfaces);
    const nS = X.surfaces.length;
    const xExit = lens.O[0] + lens.back.z + 0.05;
    const rLens = lens.r;
    const ny = 21, nz = 21;
    const bins = Array.from({ length: ny * nz }, () => ({ w: 0, h: 0, v: 0, h2: 0, v2: 0 }));
    const nrm = new Float64Array(3);
    const GA = 2.399963229728653;
    const S0 = source.pos;
    const filL = source.length || 0;
    const filR = source.radius || 0;
    const axis = source.axis || [1, 0, 0];
    const up = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
    const ux = axis[1] * up[2] - axis[2] * up[1], uy = axis[2] * up[0] - axis[0] * up[2], uz = axis[0] * up[1] - axis[1] * up[0];
    const ul = Math.hypot(ux, uy, uz) || 1;
    const u = [ux / ul, uy / ul, uz / ul];
    const v = [axis[1] * u[2] - axis[2] * u[1], axis[2] * u[0] - axis[0] * u[2], axis[0] * u[1] - axis[1] * u[0]];

    for (let i = 0; i < nRays; i++) {
      const s = ((i * 0.6180339887498949) % 1) - 0.5;
      const th = i * 3.883222077450933;
      let ox = S0[0] + s * filL * axis[0] + filR * (Math.cos(th) * u[0] + Math.sin(th) * v[0]);
      let oy = S0[1] + s * filL * axis[1] + filR * (Math.cos(th) * u[1] + Math.sin(th) * v[1]);
      let oz = S0[2] + s * filL * axis[2] + filR * (Math.cos(th) * u[2] + Math.sin(th) * v[2]);
      const z = 1 - 2 * (i + 0.5) / nRays;
      const r = Math.sqrt(Math.max(0, 1 - z * z));
      const phi = i * GA;
      let dx = r * Math.cos(phi), dy = r * Math.sin(phi), dz = z;
      let w = 1, curIor = 1, ok = true;
      for (let b = 0; b < 8 && ok; b++) {
        let tB = Infinity, kB = -1;
        for (let k = 0; k < nS; k++) {
          const t = RF.Geo.intersect(G.D, G.poly, k, ox, oy, oz, dx, dy, dz, 1e-4, tB);
          if (t >= 0 && t < tB) { tB = t; kB = k; }
        }
        if (kB < 0) { ok = false; break; }
        const surf = X.surfaces[kB];
        const hx = ox + tB * dx, hy = oy + tB * dy, hz = oz + tB * dz;
        if (surf.optics.interaction === 'absorb') { ok = false; break; }
        RF.Geo.intersect(G.D, G.poly, kB, ox, oy, oz, dx, dy, dz, 1e-4, Infinity);
        RF.Geo.frontNormal(G.D, kB, RF.Geo.HIT[0], RF.Geo.HIT[1], RF.Geo.HIT[2], nrm);
        const ci0 = dx * nrm[0] + dy * nrm[1] + dz * nrm[2];
        if (surf.optics.interaction === 'reflect') {
          if (!surf.optics.twoSided && ci0 > 0) { ok = false; break; }
          dx -= 2 * ci0 * nrm[0]; dy -= 2 * ci0 * nrm[1]; dz -= 2 * ci0 * nrm[2];
          w *= (surf.optics.reflectivity || 0.9);
          ox = hx + 1e-3 * dx; oy = hy + 1e-3 * dy; oz = hz + 1e-3 * dz;
        } else if (surf.optics.interaction === 'refract') {
          let n1, n2, mx = nrm[0], my = nrm[1], mz = nrm[2], ci = ci0;
          if (ci < 0) { n1 = surf.optics.iorFront || 1; n2 = surf.optics.ior; ci = -ci; }
          else { n1 = surf.optics.ior; n2 = surf.optics.iorFront || 1; mx = -mx; my = -my; mz = -mz; }
          const eta = n1 / n2, kk = 1 - eta * eta * (1 - ci * ci);
          if (kk < 0) { ok = false; break; }
          const f = eta * ci - Math.sqrt(kk);
          dx = eta * dx + f * mx; dy = eta * dy + f * my; dz = eta * dz + f * mz;
          const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
          curIor = n2;
          w *= (surf.optics.fresnelT || 0.96);
          ox = hx + 1e-3 * dx; oy = hy + 1e-3 * dy; oz = hz + 1e-3 * dz;
          if (curIor === 1 && ox > lens.O[0] + lens.back.z * 0.5 && dx > 0.2) {
            const tE = (xExit - ox) / dx;
            const ey = oy + tE * dy, ez = oz + tE * dz;
            const iy = Math.floor((ey + rLens) / (2 * rLens) * ny);
            const iz = Math.floor((ez + rLens) / (2 * rLens) * nz);
            if (iy >= 0 && iy < ny && iz >= 0 && iz < nz) {
              const hv = RF.FarField.hvOf([dx, dy, dz], 'A');
              const bin = bins[iz * ny + iy];
              bin.w += w;
              bin.h += w * hv[0]; bin.v += w * hv[1];
              bin.h2 += w * hv[0] * hv[0]; bin.v2 += w * hv[1] * hv[1];
            }
            break;
          }
        }
      }
    }
    const cell = (2 * rLens) / ny;
    const out = [];
    for (let iz = 0; iz < nz; iz++) {
      for (let iy = 0; iy < ny; iy++) {
        const b = bins[iz * ny + iy];
        if (b.w <= 0) continue;
        const cy = -rLens + (iy + 0.5) * cell;
        const cz = -rLens + (iz + 0.5) * cell;
        if (Math.hypot(cy, cz) > rLens * 0.80) continue;
        const mh = b.h / b.w, mv = b.v / b.w;
        const sh = Math.sqrt(Math.max(0.01, b.h2 / b.w - mh * mh));
        const sv = Math.sqrt(Math.max(0.01, b.v2 / b.w - mv * mv));
        out.push({ cy, cz, w: b.w / nRays, mh, mv, sh, sv });
      }
    }
    return { xExit, cell, bins: out };
  }

  // Exact ray check of each wedge's exit beam centroid (mean h,v and spread) in pure JS.
  function measureWedgeExits(surfs, source, wedgeIds, nRays) {
    const X = RF.Solvers.expandLenses(surfs, { media: true });
    const G = RF.Geo.compile(X.surfaces);
    const nS = X.surfaces.length;
    const nrm = new Float64Array(3);
    const GA = 2.399963229728653;
    const S0 = source.pos, filL = source.length || 0, filR = source.radius || 0;
    const axis = source.axis || [1, 0, 0];
    const up = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
    const ux = axis[1] * up[2] - axis[2] * up[1], uy = axis[2] * up[0] - axis[0] * up[2], uz = axis[0] * up[1] - axis[1] * up[0];
    const ul = Math.hypot(ux, uy, uz) || 1;
    const u = [ux / ul, uy / ul, uz / ul];
    const v = [axis[1] * u[2] - axis[2] * u[1], axis[2] * u[0] - axis[0] * u[2], axis[0] * u[1] - axis[1] * u[0]];

    const tagToIdx = new Map();
    const acc = wedgeIds.map((id, idx) => { tagToIdx.set(id + '_B', idx); return { w: 0, h: 0, v: 0, hits: 0 }; });

    for (let i = 0; i < nRays; i++) {
      const s = ((i * 0.6180339887498949) % 1) - 0.5;
      const th = i * 3.883222077450933;
      let ox = S0[0] + s * filL * axis[0] + filR * (Math.cos(th) * u[0] + Math.sin(th) * v[0]);
      let oy = S0[1] + s * filL * axis[1] + filR * (Math.cos(th) * u[1] + Math.sin(th) * v[1]);
      let oz = S0[2] + s * filL * axis[2] + filR * (Math.cos(th) * u[2] + Math.sin(th) * v[2]);
      const z = 1 - 2 * (i + 0.5) / nRays, r = Math.sqrt(Math.max(0, 1 - z * z)), phi = i * GA;
      let dx = r * Math.cos(phi), dy = r * Math.sin(phi), dz = z;
      let w = 1;
      for (let b = 0; b < 10; b++) {
        let tB = Infinity, kB = -1;
        for (let k = 0; k < nS; k++) {
          const t = RF.Geo.intersect(G.D, G.poly, k, ox, oy, oz, dx, dy, dz, 1e-4, tB);
          if (t >= 0 && t < tB) { tB = t; kB = k; }
        }
        if (kB < 0) break;
        const surf = X.surfaces[kB];
        const hx = ox + tB * dx, hy = oy + tB * dy, hz = oz + tB * dz;
        if (surf.optics.interaction === 'absorb') break;
        RF.Geo.intersect(G.D, G.poly, kB, ox, oy, oz, dx, dy, dz, 1e-4, Infinity);
        RF.Geo.frontNormal(G.D, kB, RF.Geo.HIT[0], RF.Geo.HIT[1], RF.Geo.HIT[2], nrm);
        const ci0 = dx * nrm[0] + dy * nrm[1] + dz * nrm[2];
        if (surf.optics.interaction === 'reflect') {
          if (!surf.optics.twoSided && ci0 > 0) break;
          dx -= 2 * ci0 * nrm[0]; dy -= 2 * ci0 * nrm[1]; dz -= 2 * ci0 * nrm[2];
          w *= (surf.optics.reflectivity || 0.9);
          ox = hx + 1e-3 * dx; oy = hy + 1e-3 * dy; oz = hz + 1e-3 * dz;
        } else if (surf.optics.interaction === 'refract') {
          let n1, n2, mx = nrm[0], my = nrm[1], mz = nrm[2], ci = ci0;
          if (ci < 0) { n1 = surf.optics.iorFront || 1; n2 = surf.optics.ior; ci = -ci; }
          else { n1 = surf.optics.ior; n2 = surf.optics.iorFront || 1; mx = -mx; my = -my; mz = -mz; }
          const eta = n1 / n2, kk = 1 - eta * eta * (1 - ci * ci);
          if (kk < 0) break;
          const f = eta * ci - Math.sqrt(kk);
          dx = eta * dx + f * mx; dy = eta * dy + f * my; dz = eta * dz + f * mz;
          const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
          w *= (surf.optics.fresnelT || 0.96);
          ox = hx + 1e-3 * dx; oy = hy + 1e-3 * dy; oz = hz + 1e-3 * dz;
          const idx = tagToIdx.get(surf.id);
          if (idx !== undefined) {
            const hv = RF.FarField.hvOf([dx, dy, dz], 'A');
            acc[idx].w += w; acc[idx].h += w * hv[0]; acc[idx].v += w * hv[1]; acc[idx].hits++;
            break;
          }
        }
      }
    }
    return acc.map((a) => (a.hits > 0 ? { hits: a.hits, w: a.w / nRays, mh: a.h / a.w, mv: a.v / a.w } : { hits: 0, w: 0 }));
  }

  // Closed rectangular glass wedge on lens exit face with absorbing side walls.
  // Always keeps every corner strictly inside envelope x <= xMaxLimit - 0.15 and r <= RenvMax.
  function makeWedge(id, cx, cy, cz, hy, hz, hIn, vIn, hOut, vOut, ior, trans, xMaxLimit, RenvMax) {
    const rCorner = Math.hypot(Math.abs(cy) + hy, Math.abs(cz) + hz);
    if (rCorner >= RenvMax) return [];
    const dIn = RF.FarField.dirOf(hIn, vIn, 'A');
    const dOut = RF.FarField.dirOf(hOut, vOut, 'A');
    const nIn = [-dIn[0], -dIn[1], -dIn[2]];
    const nx = ior * dIn[0] - dOut[0], ny = ior * dIn[1] - dOut[1], nz = ior * dIn[2] - dOut[2];
    const nL = Math.hypot(nx, ny, nz);
    const nEx = [nx / nL, ny / nL, nz / nL];
    const tMid = 0.22 + Math.max(Math.abs(ny / nx) * hy, Math.abs(nz / nx) * hz)
                      + Math.max(Math.abs(nIn[1] / nIn[0]) * hy, Math.abs(nIn[2] / nIn[0]) * hz) + 0.06;
    const cxUse = Math.min(cx, xMaxLimit - tMid - 0.4);
    const xF = (y, z) => cxUse - (nIn[1] * (y - cy) + nIn[2] * (z - cz)) / nIn[0];
    const xB = (y, z) => cxUse + tMid - (nEx[1] * (y - cy) + nEx[2] * (z - cz)) / nEx[0];
    const y0 = cy - hy, y1 = cy + hy, z0 = cz - hz, z1 = cz + hz;
    const f00 = [xF(y0, z0), y0, z0], f10 = [xF(y1, z0), y1, z0], f11 = [xF(y1, z1), y1, z1], f01 = [xF(y0, z1), y0, z1];
    const b00 = [xB(y0, z0), y0, z0], b10 = [xB(y1, z0), y1, z0], b11 = [xB(y1, z1), y1, z1], b01 = [xB(y0, z1), y0, z1];
    let cxFinal = cxUse;
    const maxB = Math.max(b00[0], b10[0], b11[0], b01[0]);
    if (maxB > xMaxLimit - 0.15) {
      const shift = maxB - (xMaxLimit - 0.15);
      for (const p of [f00, f10, f11, f01, b00, b10, b11, b01]) p[0] -= shift;
      cxFinal -= shift;
    }
    const minF = Math.min(f00[0], f10[0], f11[0], f01[0]);
    if (minF < cx - 0.48) return [];
    return [
      { type: 'plane', id: id + '_F', P: [cxFinal, cy, cz], n: nIn, clip: { kind: 'poly', pts3: [f00, f10, f11, f01] }, optics: { interaction: 'refract', iorFront: 1, ior, fresnelT: trans, twoSided: false } },
      { type: 'plane', id: id + '_B', P: [cxFinal + tMid, cy, cz], n: nEx, clip: { kind: 'poly', pts3: [b00, b10, b11, b01] }, optics: { interaction: 'refract', iorFront: 1, ior, fresnelT: 0.96, twoSided: false } },
      { type: 'plane', id: id + '_L', P: [cxFinal + tMid / 2, y0, cz], n: [0, -1, 0], clip: { kind: 'poly', pts3: [f00, b00, b01, f01] }, optics: { interaction: 'absorb', twoSided: true } },
      { type: 'plane', id: id + '_R', P: [cxFinal + tMid / 2, y1, cz], n: [0, 1, 0], clip: { kind: 'poly', pts3: [f10, b10, b11, f11] }, optics: { interaction: 'absorb', twoSided: true } },
      { type: 'plane', id: id + '_D', P: [cxFinal + tMid / 2, cy, z0], n: [0, 0, -1], clip: { kind: 'poly', pts3: [f00, f10, b10, b00] }, optics: { interaction: 'absorb', twoSided: true } },
      { type: 'plane', id: id + '_U', P: [cxFinal + tMid / 2, cy, z1], n: [0, 0, 1], clip: { kind: 'poly', pts3: [f01, f11, b11, b01] }, optics: { interaction: 'absorb', twoSided: true } },
    ];
  }

  function buildBase(input, cfg) {
    const S0 = input.source.pos.slice();
    const env = input.envelope;
    const Renv = Math.min(env.half[1], env.half[2]);
    const xMin = env.center[0] - env.half[0];
    const xMax = env.center[0] + env.half[0];
    const L = xMax - xMin;
    const D = 2 * Renv;
    const keep = env.keepOut || 5;
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const maxFacets = Math.max(1, (input.limits && input.limits.maxFacets) || 10);
    const filLen = input.source.length || 5;

    const backAvail = S0[0] - xMin;
    const d1 = Math.max(keep + 1.0, Math.min(backAvail - 1.5, cfg.d1Frac * D, backAvail * 0.92));

    const frontReserve = Math.min(10.0, Math.max(6.0, 0.045 * L));
    const availFwd = xMax - S0[0] - frontReserve;
    const rLens = Renv - cfg.lensMargin;
    const ior = cfg.ior;
    const fL = Math.max(rLens * cfg.fMinMul, Math.min(rLens * cfg.fMaxMul, availFwd * cfg.fAvailFrac));
    const R1 = fL * cfg.R1Mul;
    const { lens, tC } = makeBiconvexLens(0, fL, rLens, ior, R1, 2.0);
    const xLensFront = xMax - frontReserve - tC;
    lens.O = [xLensFront, 0, 0];

    const xFNom = xLensFront - fL + 0.35 * tC;
    const ySamples = [];
    for (let i = 0; i <= 8; i++) ySamples.push(rLens * 0.80 * i / 8);
    const pts = measureShieldCurve(lens, xFNom, ySamples, Math.min(35, fL * 0.45));

    const xOfY = (y) => {
      const ay = Math.abs(y);
      if (ay <= pts[0].y) return pts[0].x;
      for (let i = 1; i < pts.length; i++) {
        if (ay <= pts[i].y) return pts[i - 1].x + (ay - pts[i - 1].y) / (pts[i].y - pts[i - 1].y) * (pts[i].x - pts[i - 1].x);
      }
      return pts[pts.length - 1].x;
    };
    const yOfH = (h) => {
      const ah = Math.abs(h);
      for (let i = 1; i < pts.length; i++) {
        if (ah <= pts[i].h) return Math.sign(h) * (pts[i - 1].y + (ah - pts[i - 1].h) / (pts[i].h - pts[i - 1].h) * (pts[i].y - pts[i - 1].y));
      }
      return Math.sign(h) * pts[pts.length - 1].y;
    };
    const zOfV = (v, y) => -(lens.O[0] + 0.5 * tC / ior - xOfY(y)) * Math.tan(v * D2R);
    const fEff = lens.O[0] + 0.5 * tC / ior - pts[0].x;
    const cutRUse = cfg.cutRAuto ? Math.max(-0.28, Math.min(-0.10, -13.5 / fEff)) : cfg.cutR;

    const d2 = Math.max(20, pts[0].x - S0[0] + cfg.d2Bias);
    const a = d1 + d2 * 0.5, c = d2 * 0.5, b2 = a * a - c * c;
    const Rv = b2 / a, k = -Math.pow(c / a, 2);
    const xAtR = (r) => S0[0] + c - a * Math.sqrt(Math.max(0.01, 1 - r * r / b2));
    const rOut = Math.min(Renv - 1.5, Math.sqrt(b2) * 0.96);
    const rSplit = rOut * cfg.rSplitFrac;

    const yRear = fEff * Math.tan(cfg.rearH * D2R);
    const zRear = -fEff * Math.tan(cfg.rearV * D2R);
    const rear = {
      type: 'rev', id: 'rear', O: S0.slice(),
      W: norm3([d2, yRear, zRear]), ref: [0, 0, 1],
      seg: { kind: 'conic', zv: -d1, R: Rv, k, r0: 0, r1: rSplit },
      front: -1, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
    };

    const wingSpecs = cfg.wings;
    const nWings = Math.min(maxFacets - 1, wingSpecs.length);
    const x0 = xAtR(rSplit), x1 = xAtR(rOut);
    const xM = 0.5 * (x0 + x1), rM = 0.5 * (rSplit + rOut);
    const wings = [];
    for (let i = 0; i < nWings; i++) {
      const [h, v, sh] = wingSpecs[i];
      const dPhi = 360 / nWings;
      const phi0 = i * dPhi * D2R;
      const phi1 = (i + 1) * dPhi * D2R;
      const phiM = 0.5 * (phi0 + phi1);
      const P = [xM, rM * Math.cos(phiM), rM * Math.sin(phiM)];
      const yt = yOfH(h), Z = [xOfY(yt), yt, zOfV(v, yt)];
      const distZ = Math.hypot(Z[0] - P[0], Z[1] - P[1], Z[2] - P[2]);
      wings.push({
        type: 'facet', id: 'w_' + i, P, S0: S0.slice(), Z, flat: false, di: distZ,
        vg: [sh / distZ, 1 / distZ], ax: [0, 1, 0],
        clip: { kind: 'poly', pts3: [
          [x0, rSplit * Math.cos(phi0), rSplit * Math.sin(phi0)],
          [x0, rSplit * Math.cos(phi1), rSplit * Math.sin(phi1)],
          [x1, rOut * Math.cos(phi1), rOut * Math.sin(phi1)],
          [x1, rOut * Math.cos(phi0), rOut * Math.sin(phi0)],
        ]},
        optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
      });
    }

    // Flat left shelf through h = -1.5..-3.5 so Cut-off inclination passes cleanly (< 0.2 deg).
    const zCutFn = (y) => {
      const y0 = yOfH(cfg.stepH0), y1 = yOfH(cfg.stepH1);
      const ay = Math.abs(y);
      const hApprox = Math.atan2(ay, fEff) / D2R;
      const comaDrop = hApprox > 4.0 ? cfg.comaDrop * (hApprox - 4.0) : 0;
      const zL = zOfV(cfg.cutL - comaDrop, y);
      const zR = zOfV(cutRUse - comaDrop, y);
      return y <= y0 ? zL : y >= y1 ? zR : zL + (y - y0) / (y1 - y0) * (zR - zL);
    };
    const zBotAt = (y) => -Math.sqrt(Math.max(1, (Renv - 1) * (Renv - 1) - y * y));
    const yMax = Math.min(Renv - 1.5, rLens);
    const nSeg = 28;
    const ys = [];
    for (let i = 0; i <= nSeg; i++) ys.push(-yMax + 2 * yMax * i / nSeg);
    const sh = [];
    for (let i = 0; i < nSeg; i++) {
      const a0 = ys[i], b0 = ys[i + 1];
      const za = zCutFn(a0), zb = zCutFn(b0);
      const xa = Math.min(xOfY(a0), lens.O[0] - 2), xb = Math.min(xOfY(b0), lens.O[0] - 2);
      const zba = Math.min(za - 0.1, zBotAt(a0)), zbb = Math.min(zb - 0.1, zBotAt(b0));
      const dy = b0 - a0, dx = xb - xa, l = Math.hypot(dx, dy);
      sh.push({
        type: 'plane', id: 'sh_' + i,
        P: [(xa + xb) / 2, (a0 + b0) / 2, (zba + za) / 2],
        n: [-dy / l, dx / l, 0],
        clip: { kind: 'poly', pts3: [[xa, a0, zba], [xb, b0, zbb], [xb, b0, zb], [xa, a0, za]] },
        optics: { interaction: 'absorb', twoSided: true },
      });
    }

    const xCap = S0[0] + filLen * 0.5 + keep + 1.0;
    const rCap = Math.max(4.5, (xCap - S0[0]) * 0.42);
    const baf = [
      { type: 'rev', id: 'baf1', O: [0, 0, 0], W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'line', r0: Renv - 0.5, z0: x1, r1: Renv - 0.5, z1: lens.O[0] + 1 }, front: -1, optics: { interaction: 'absorb', twoSided: true } },
      { type: 'rev', id: 'msk1', O: [0, 0, 0], W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'line', r0: rLens - 0.5, z0: lens.O[0] + tC + 0.3, r1: Renv - 0.5, z1: lens.O[0] + tC + 0.3 }, front: -1, optics: { interaction: 'absorb', twoSided: true } },
    ];
    if (xCap < xLensFront - 2 && rCap < rLens * 0.35 && xCap < pts[0].x - 5) {
      baf.push({ type: 'plane', id: 'gcap', P: [xCap, S0[1], S0[2]], n: [-1, 0, 0], clip: { kind: 'disc', r: rCap }, optics: { interaction: 'absorb', twoSided: true } });
    }

    return { baseSurfs: [rear, ...wings, lens, ...sh, ...baf], lens, tC, xMax, Renv, fEff };
  }

  function buildWedgesFromState(states, xP, xMax, RenvMax) {
    const out = [];
    for (let i = 0; i < states.length; i++) {
      const s = states[i];
      const w = makeWedge(s.id, xP, s.cy, s.cz, s.half, s.half, s.hIn, s.vIn, s.hOut, s.vOut, s.ior, s.tr, xMax, RenvMax);
      for (let j = 0; j < w.length; j++) out.push(w[j]);
    }
    return out;
  }

  RF.Solvers.register({
    id: 'proj-lowbeam',
    name: 'Projector low beam (conic bowl + wings + biconvex + calibrated sign wedges)',
    version: '1.2',
    modes: ['spec'],
    settings: [],
    solve(input, _settings, tools) {
      const cfg = {
        d1Frac: 0.28,
        lensMargin: 3.5,
        ior: 1.59,
        fMinMul: 1.15,
        fMaxMul: 1.65,
        fAvailFrac: 0.40,
        R1Mul: 5.6,
        d2Bias: 0,
        rSplitFrac: 0.57,
        rearH: 1.5,
        rearV: -1.1,
        cutL: -0.60,
        cutR: -0.32,
        cutRAuto: true,
        stepH0: 0.7,
        stepH1: 1.8,
        comaDrop: 0.045,
        wings: [
          [ 19.5, -2.6, 0.66],
          [ 11.5, -1.5, 0.80],
          [  1.8, -1.0, 0.90],
          [-11.5, -1.6, 0.78],
          [-19.5, -2.6, 0.66],
          [ -6.8, -1.3, 0.84],
          [  4.5, -1.1, 0.88],
          [  7.5, -1.2, 0.84],
          [ 14.5, -1.8, 0.74],
        ],
      };

      const { baseSurfs, lens, tC, xMax, Renv } = buildBase(input, cfg);
      const fixedSurfs = Array.isArray(input.fixed) ? input.fixed : [];
      const xP = lens.O[0] + tC + 0.45;
      const RenvMax = Renv - 1.5;

      // Measure clean exit-beam cells with a deterministic filament trace.
      const eb = measureExitBeam(baseSurfs.concat(fixedSurfs), input.source, lens, 24000);
      // Prefer sharp cells slightly off the peak hotspot (|mh|>0.8) so wedges don't rob straight-ahead reach;
      // fall back to any sharp cell if needed.
      const sharp = eb.bins.filter((b) => b.w > 0.0007 && b.sv < 0.75 && b.sh < 1.3 && Math.abs(b.mh) < 12);
      const candidates = sharp
        .map((b) => {
          const hotPen = Math.abs(b.mh) < 1.0 ? 0.35 : 1.0;
          return { b, score: hotPen * b.w / ((b.sh + 0.14) * (b.sv + 0.14)) };
        })
        .sort((p, q) => q.score - p.score);

      // Prioritize point rows (especially 4U 8R/8L) so they always get clean, bright cells that fit the envelope.
      const targets = [
        ['p_4U8R',   8.0,  4.0, 145],
        ['p_4U8L',  -8.0,  4.0, 145],
        ['p_2U4L',  -4.0,  2.0, 230],
        ['p_H4L',   -4.0,  0.0, 250],
        ['p_H8L',   -8.0,  0.0, 155],
        ['p_05U12',  1.25, 0.5, 760],
        ['p_05U17',  1.75, 0.5, 760],
        ['p_05U22',  2.25, 0.5, 760],
        ['p_05U27',  2.75, 0.5, 760],
        ['p_15U12',  1.25, 1.5, 310],
        ['p_15U17',  1.75, 1.5, 310],
        ['p_15U22',  2.25, 1.5, 310],
        ['p_15U27',  2.75, 1.5, 310],
      ];

      const canTrace = tools && typeof tools.trace === 'function';
      let sf = [0, 0];
      let baseProbe = null;
      let frozen = null;
      const probePts = targets.map((t) => [t[1], t[2], 0]);

      if (canTrace) {
        const trB = tools.trace(baseSurfs, { rays: 250000, seed: 101, spec: true, bounces: 10, probe: probePts });
        if (trB && trB.spec) {
          sf = trB.spec.shift || [0, 0];
          frozen = trB.spec.frozen;
          baseProbe = trB.spec.probe || null;
        }
      }

      // Assign distinct non-overlapping compact cells so wedges preserve hotspot flux.
      const used = [];
      const states = [];
      const halfBase = Math.max(1.25, Math.min(1.55, eb.cell * 0.34));
      const minDist = halfBase * 2.15;
      for (let ti = 0; ti < targets.length; ti++) {
        const [id, hTgt, vTgt, desiredCd] = targets[ti];
        const baseCd = baseProbe && baseProbe[ti] ? baseProbe[ti].cd : 0;
        if (baseCd >= desiredCd * 1.15) continue;
        let pick = null;
        for (let ci = 0; ci < candidates.length; ci++) {
          const b = candidates[ci].b;
          let ok = true;
          for (let ui = 0; ui < used.length; ui++) {
            if (Math.hypot(b.cy - used[ui].cy, b.cz - used[ui].cz) < minDist) { ok = false; break; }
          }
          if (!ok) continue;
          const testW = makeWedge(id, xP, b.cy, b.cz, halfBase, halfBase, b.mh, b.mv, hTgt - sf[0], vTgt - sf[1], 1.56, 0.94, xMax, RenvMax);
          if (testW.length === 0) continue;
          pick = b;
          break;
        }
        if (!pick) continue;
        used.push(pick);
        states.push({
          id, cy: pick.cy, cz: pick.cz, half: halfBase, maxHalf: halfBase * 1.45,
          hIn: pick.mh, vIn: pick.mv,
          hOut: hTgt - sf[0], vOut: vTgt - sf[1],
          hTgt, vTgt, desiredCd, baseCd, ior: 1.56, tr: 0.94,
        });
      }

      // 1) Pure-JS exact aim correction so each wedge centroid lands within ~0.01 deg of target.
      if (states.length) {
        const wAll = buildWedgesFromState(states, xP, xMax, RenvMax);
        const meas = measureWedgeExits(baseSurfs.concat(fixedSurfs, wAll), input.source, states.map((s) => s.id), 55000);
        const kept = [];
        for (let i = 0; i < states.length; i++) {
          const m = meas[i];
          if (m.hits < 2) continue;
          states[i].hOut += (states[i].hTgt - sf[0] - m.mh);
          states[i].vOut += (states[i].vTgt - sf[1] - m.mv);
          kept.push(states[i]);
        }
        states.length = 0;
        for (let i = 0; i < kept.length; i++) states.push(kept[i]);
      }

      // 2) Closed-loop calibration with tools.trace (bounces: 10, fixed seed).
      // Scale transmittance linearly; if saturated at tr=0.95 and still short, expand wedge half up to maxHalf.
      if (canTrace && states.length) {
        const wProbe = states.map((s) => [s.hTgt, s.vTgt, 0]);
        for (let iter = 0; iter < 3; iter++) {
          const wedges = buildWedgesFromState(states, xP, xMax, RenvMax);
          const tr = tools.trace(baseSurfs.concat(wedges), {
            rays: 300000, seed: 303 + iter, spec: true, bounces: 10, probe: wProbe, frozen,
          });
          if (!tr || !tr.spec || !tr.spec.probe) break;
          for (let i = 0; i < states.length; i++) {
            const st = states[i];
            const cur = tr.spec.probe[i].cd;
            const delta = Math.max(0, cur - st.baseCd);
            const need = Math.max(20, st.desiredCd - st.baseCd);
            if (delta > 15) {
              const wantTr = st.tr * (need / delta);
              if (wantTr > 0.95 && st.half < st.maxHalf) {
                const scale = Math.min(1.35, Math.sqrt(wantTr / 0.95));
                const nextHalf = Math.min(st.maxHalf, st.half * scale);
                const tCheck = makeWedge(st.id, xP, st.cy, st.cz, nextHalf, nextHalf, st.hIn, st.vIn, st.hOut, st.vOut, st.ior, 0.95, xMax, RenvMax);
                if (tCheck.length) st.half = nextHalf;
                st.tr = 0.95;
              } else {
                st.tr = Math.max(0.05, Math.min(0.95, wantTr));
              }
            } else if (st.half < st.maxHalf) {
              const nextHalf = Math.min(st.maxHalf, st.half * 1.25);
              const tCheck = makeWedge(st.id, xP, st.cy, st.cz, nextHalf, nextHalf, st.hIn, st.vIn, st.hOut, st.vOut, st.ior, 0.95, xMax, RenvMax);
              if (tCheck.length) st.half = nextHalf;
              st.tr = 0.95;
            }
          }
        }
      }

      const finalWedges = buildWedgesFromState(states, xP, xMax, RenvMax);
      return {
        surfaces: baseSurfs.concat(finalWedges),
        needs: { bounces: 10 },
        notes: ['Rev conic bowl + 9 wings + biconvex lens + flat-shelf curved shield + glare cap + exact-Snell calibrated wedges'],
      };
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
