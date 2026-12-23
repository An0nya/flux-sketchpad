/* Flux headlamp bench: dsv41flash-hl-v14's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-hl-v14--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — wall-segmented collimating reflector for a single-filament halogen low beam.
 * See solvers/NOTES.md for the idea and measurements.
 */
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const V = RF.V, Geo = RF.Geo;
  const DI = 1e300;                       // collimating facet (paraboloid patch)

  const CFG = {
    ntheta: 8, nphiSide: 24,              // main wall grid (per-row phi scales with sin theta)
    thetaLo: 40, thetaHi: 176,            // degrees from +x (forward) — the reflector wall
    inset: 0.82,                          // put facet centres this fraction of the way to the wall
    rows: [                               // beam rows: left top edge, right top edge (deg V), share of main facets
      { top: -0.45, right: 0.00, w: 0.34 },
      { top: -1.30, right: -0.80, w: 0.34 },
      { top: -2.30, right: -2.00, w: 0.20 },
      { top: -3.50, right: -3.30, w: 0.14 },
    ],
    hmax: 25, hp: 1.10,                   // horizontal spread and concentration (|s|^p)
    sign: [                               // dim supplementary facets: [h, v, half-angle deg]
      [2.0, 0.40, 4.5],                     // 0.5U 1R-3R  (500..2700)
      [2.2, 1.50, 3.5],                     // 1.5U 1R-3R  (min 200)
      [-4.0, 2.00, 4.0],                    // 2U 4L       (min 135)
      [-8.0, 6.50, 2.8], [8.0, 6.50, 3.2],  // 4U 8L / 4U 8R (min 64)
    ],
    ped: [                                // broad dim pedestal above the cut-off: [h, v, half-angle deg]
      [-18, -1.2, 3.5], [-10, -1.2, 3.5], [-3, -1.2, 3.5], [2, -1.2, 3.5], [9, -1.2, 3.5], [16, -1.2, 3.5],
    ],
  };

  function unit(v) { return V.norm(v); }
  function envDist(env, S, u) { const iv = Geo.envInterval(env, S, u); return iv[1] > 0 && isFinite(iv[1]) ? iv[1] : null; }
  function basisOf(u) {
    let e1 = Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const b1 = unit(V.sub(e1, V.mul(u, V.dot(e1, u))));
    return [b1, V.cross(u, b1)];
  }

  // chief reflected direction of source point Q from facet centre P (normal from S->P and aim d)
  function reflect(Q, P, n) { const inc = unit(V.sub(Q, P)); return V.sub(V.mul(n, 2 * V.dot(inc, n)), inc); }

  /* one facet: centre P on the wall along u, aim direction daim, tangent half-angles (a1,a2).
     Returns null if it cannot be placed inside the envelope. */
  function makeFacet(S, env, P, daim, a1, a2, id) {
    const u = unit(V.sub(P, S)), r = V.dist(S, P);
    const [e1, e2] = basisOf(u);
    const n = unit(V.add(unit(V.sub(S, P)), daim));
    const Z = V.add(P, V.mul(daim, 1e4));
    const fq = Geo.facetQuadric(P, S, Z, DI);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s1, s2]) => {
      const dir = unit(V.add(u, V.add(V.mul(e1, s1 * Math.tan(a1)), V.mul(e2, s2 * Math.tan(a2)))));
      const roots = Geo.quadricRay(fq.A, fq.b, P, S, dir).filter((t) => t > 0);
      if (!roots.length) return null;
      const want = r;
      return V.madd(S, dir, roots.reduce((m, t) => (Math.abs(t - want) < Math.abs(m - want) ? t : m), Infinity));
    });
    if (corners.some((p) => !p)) return null;
    return { id, P, S0: S.slice(), Z, n, di: DI, clip: { kind: 'poly', pts3: corners }, r };
  }

  function insideAll(env, S, keep, pts) {
    for (const p of pts) if (!Geo.envInside(env, p, -0.015) || V.dist(p, S) < keep) return false;
    return true;
  }

  function buildFacetTrying(S, env, keep, P, daim, a1, a2, id) {
    // keep the full aperture if at all possible: move the patch in towards the bulb first
    // (a smaller solid angle costs less light than a smaller aperture, and gaps matter more),
    // and only then shrink it.
    for (let k = 1; k > 0.34; k *= 0.9) {
      for (let pull = 1; pull > 0.70; pull -= 0.03) {
        const Pt = V.add(S, V.mul(V.sub(P, S), pull));
        const f = makeFacet(S, env, Pt, daim, a1 * k, a2 * k, id);
        if (!f) continue;
        const pts = [f.P].concat(f.clip.pts3);
        const c = V.mul(f.clip.pts3.reduce((a, p) => V.add(a, p), [0, 0, 0]), 0.25);
        pts.push(c);
        for (let i = 0; i < f.clip.pts3.length; i++) pts.push(V.mul(V.add(f.clip.pts3[i], f.clip.pts3[(i + 1) % 4]), 0.5));
        if (!insideAll(env, S, keep, pts)) continue;
        return f;
      }
    }
    return null;
  }

  // beamlet extent of a facet: sample the filament surface densely, reflect each point's chief ray,
  // and take robust percentiles of the far-field direction. src: source object.
  function bladeExtents(S, P, daim, src) {
    const n = unit(V.add(unit(V.sub(S, P)), daim));
    const ax = unit(src.axis || [1, 0, 0]), L = src.length || 4.5, R = src.radius || 0.7;
    const [e1, e2] = basisOf(ax);
    const hs = [], vs = [];
    const add = (Q) => {
      const inc = unit(V.sub(Q, P));
      const d = V.sub(V.mul(n, 2 * V.dot(inc, n)), inc);
      const hv = RF.FarField.hvOf(d, 'A');
      if (isFinite(hv[0]) && isFinite(hv[1])) { hs.push(hv[0]); vs.push(hv[1]); }
    };
    const NL = 24, NP = 24;
    for (let i = 0; i <= NL; i++) {
      const t = -0.5 + i / NL;
      for (let j = 0; j < NP; j++) {
        const ph = 2 * Math.PI * j / NP, c = Math.cos(ph), sn = Math.sin(ph);
        add([S[0] + ax[0] * t * L + (e1[0] * c + e2[0] * sn) * R,
             S[1] + ax[1] * t * L + (e1[1] * c + e2[1] * sn) * R,
             S[2] + ax[2] * t * L + (e1[2] * c + e2[2] * sn) * R]);
      }
    }
    for (const t of [-0.5, 0.5]) for (let r = 0; r <= 4; r++) for (let j = 0; j < NP; j++) {
      const rad = R * r / 4, ph = 2 * Math.PI * j / NP, c = Math.cos(ph), sn = Math.sin(ph);
      add([S[0] + ax[0] * t * L + (e1[0] * c + e2[0] * sn) * rad,
           S[1] + ax[1] * t * L + (e1[1] * c + e2[1] * sn) * rad,
           S[2] + ax[2] * t * L + (e1[2] * c + e2[2] * sn) * rad]);
    }
    const q = (a, p) => { const b = a.slice().sort((x, y) => x - y); return b[Math.max(0, Math.min(b.length - 1, Math.round(p * (b.length - 1))))]; };
    return { vLo: q(vs, 0.004), vHi: q(vs, 0.996), hLo: q(hs, 0.004), hHi: q(hs, 0.996), vMed: q(vs, 0.5), hMed: q(hs, 0.5) };
  }

  function generate(input) {
    const S = input.source.pos.slice();
    const env = input.envelope, keep = Math.max(env.keepOut || 0, 2.0) + 0.5;
    const src = input.source;
    const budget = Math.max(4, Math.min(input.limits.maxFacets || 100, 200));
    const nSign = CFG.sign.length, nPed = CFG.ped.length, nMain = Math.max(8, budget - nSign - nPed);
    const surfaces = [];

    // ---- main wall facets, equal-area direction grid over the back/side wall
    const thLo = CFG.thetaLo * D2R, thHi = CFG.thetaHi * D2R;
    const cLo = Math.cos(thLo), cHi = Math.cos(thHi), dC = (cHi - cLo) / CFG.ntheta;
    const dTh = (thHi - thLo) / CFG.ntheta;
    const cand = [];
    for (let i = 0; i < CFG.ntheta; i++) {
      const c = cLo + dC * (i + 0.5), th = Math.acos(c), st = Math.sin(th);
      const mp = Math.max(1, Math.round(CFG.nphiSide * st)), dphi = 2 * Math.PI / mp;
      for (let j = 0; j < mp; j++) {
        const ph = dphi * (j + 0.5);
        const u = [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
        const dist = envDist(env, S, u);
        if (!dist || dist < keep + 2) continue;
        const P = V.madd(S, u, dist * CFG.inset);
        // tangent half-sizes: theta half-step and phi half-step (in tangent degrees)
        cand.push({ P, u, dist, a1: dTh * 0.5, a2: dphi * st * 0.5, phi: ph, th });
      }
    }
    // trim to nMain evenly, keeping the furthest (sharpest) on average: sort by distance and interleave
    cand.sort((a, b) => (a.phi - b.phi) || (a.th - b.th));
    let sel = cand;
    if (cand.length > nMain) { sel = []; for (let k = 0; k < nMain; k++) sel.push(cand[Math.floor(k * cand.length / nMain)]); }
    // facets kept from a denser grid must grow to cover the cells that were dropped, or a
    // large share of the bulb sees the open front/back and never reaches a facet.
    const gs = Math.sqrt(cand.length / Math.max(1, sel.length)) * 1.04;
    for (const c of sel) { c.a1 *= gs; c.a2 *= gs; }

    // ---- choose each facet's blade quality from its wall elevation: the equatorial belt
    // (u_z ~ 0) gives wide horizontal blades that make a clean cutoff; the top/bottom walls
    // (|u_z| ~ 1) give tall narrow blades that belong lower in the beam.
    for (const c of sel) {
      const d = RF.FarField.dirOf(0, -1, 'A');
      c.ext = bladeExtents(S, c.P, d, src);
      c.elev = Math.abs(c.u[2]);
      c.side = c.u[1] >= 0 ? -1 : 1;         // +y is left (negative h)
      c.theta = Math.acos(Math.max(-1, Math.min(1, c.u[0])));
    }
    sel.sort((a, b) => (a.ext.vHi - a.ext.vLo) - (b.ext.vHi - b.ext.vLo));
    const place = [];
    let idx = 0;
    const floors = [[0.4, 2.0], [1.2, 5.0], [4.0, 4.0], [7.0, 7.0]];
    CFG.rows.forEach((r, ri) => {
      const cnt = Math.max(1, Math.round(nMain * r.w));
      const grp = sel.slice(idx, idx + cnt); idx += cnt;
      const left = grp.filter((c) => c.side < 0).sort((a, b) => b.r - a.r);
      const right = grp.filter((c) => c.side > 0).sort((a, b) => b.r - a.r);
      const assign = (g, sign, floorH) => {
        g.forEach((c, j) => {
          const s = g.length === 1 ? 0 : j / (g.length - 1);
          const mag = floorH + (CFG.hmax - floorH) * Math.pow(s, ri < 2 ? (sign < 0 ? 1.25 : 1.70) : 1.20);
          place.push({ c, top: r.top, right: r.right, h: sign * mag });
        });
      };
      assign(left, -1, floors[ri][1]); assign(right, 1, floors[ri][0]);
    });
    for (let k = idx; k < sel.length; k++) place.push({ c: sel[k], top: -3.5, right: -3.3, h: 0 });
    // The top of the housing sees the bulb and can send light forward *above* the bulb shield.
    // Use the two highest facets for the 4U 8L / 4U 8R minimums.
    const byTop = place.slice().sort((a, b) => b.c.u[2] - a.c.u[2]);
    const pick = (sign) => byTop.find((q) => q.c.u[1] * sign > 0.15 && q.c.u[2] > 0.25);
    const tfL = pick(1), tfR = pick(-1);
    if (tfL) { tfL.h = -8; tfL.aimV = 3.3; tfL.small = true; }
    if (tfR) { tfR.h = 8; tfR.aimV = 3.3; tfR.small = true; }

    // build main facets, aims with top edge aligned on the row's top
    place.forEach((row, k) => {
      const c = row.c;
      if (!c.P) return;
      const top = row.h > 0.5 ? row.right : row.top;
      let v;
      if (row.aimV !== undefined) v = row.aimV;
      else {
        v = top - (c.ext.vHi - c.ext.vMed);
        for (let it = 0; it < 2; it++) {
          const d0 = RF.FarField.dirOf(row.h, v, 'A');
          const e0 = bladeExtents(S, c.P, d0, src);
          v = top - (e0.vHi - e0.vMed);
        }
      }
      const d = RF.FarField.dirOf(row.h, v, 'A');
      const sh = row.small ? 0.35 : 1.0;
      const f = buildFacetTrying(S, env, keep, c.P, d, (c.a1 * 1.15 + 0.3 * D2R) * sh, (c.a2 * 1.15 + 0.3 * D2R) * sh, 'M' + k);
      if (f) surfaces.push({ type: 'facet', id: f.id, group: 'A', P: f.P, S0: f.S0, Z: f.Z, flat: false, di: f.di, clip: f.clip, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false } });
    });

    // ---- supplementary facets sit in FRONT of the main shell (half way in), where the bulb
    //      light reaches them and their forward beams leave through the open front.
    const sideU = (h, k) => {
      // spiral over the far wall so no auxiliary facet shadows another
      const th = (55 + 5.5 * k) * D2R;
      const al = 2.39996 * k;
      return [Math.cos(th), Math.sin(th) * Math.cos(al), Math.sin(th) * Math.sin(al)];
    };
    const addAux = (h, v, a2, id, k) => {
      const u = sideU(h, k);
      const dist = envDist(env, S, u);
      if (!dist) return;
      const P = V.madd(S, u, dist * 0.45);
      // the filament is long and the aux facet sits off its centre: aim so the *beam centre*
      // lands on the required point, not the chief ray.
      let hh = h, vv = v;
      for (let it = 0; it < 4; it++) {
        const e = bladeExtents(S, P, RF.FarField.dirOf(hh, vv, 'A'), src);
        hh += h - e.hMed; vv += v - e.vMed;
      }
      const d = RF.FarField.dirOf(hh, vv, 'A');
      const f = buildFacetTrying(S, env, keep, P, d, a2 * D2R, a2 * D2R, id);
      if (f) surfaces.push({ type: 'facet', id: f.id, group: 'A', P: f.P, S0: f.S0, Z: f.Z, flat: false, di: f.di, clip: f.clip, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false } });
    };
    CFG.sign.forEach((sg, k) => addAux(sg[0], sg[1], sg[2], 'S' + k, k));
    CFG.ped.forEach((pg, k) => addAux(pg[0], pg[1], pg[2], 'P' + k, k + CFG.sign.length));

    const notes = ['main ' + surfaces.filter((f) => f.id[0] === 'M').length + '/' + nMain + ' + sign ' + surfaces.filter((f) => f.id[0] === 'S').length + ' facets'];
    return { surfaces, notes };
  }

  RF.Solvers.register({
    id: 'wallseg-lb', name: 'Wall segments (low beam)', version: '0.1', modes: ['paint'],
    settings: [],
    solve(input) { return generate(input); },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
