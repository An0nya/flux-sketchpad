/* Flux headlamp bench: dsv41flash-hl-v12-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-hl-v12-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// solvers/solver.js — US low beam (FMVSS-108 LB2V / ECE-shape VOL cut-off) for a single-filament
// halogen capsule (H1/H7/H11/HB4 class), built only from the surfaces API.
//
// Shape: a ring-and-sector mirror lying on the housing's own inside wall.  Every cell is a flat patch
// of that wall (so the reflector uses the aperture the housing gives it and cannot poke through it),
// aimed by the law of reflection: the normal bisects the bulb ray and the wanted far-field direction.
// The aiming roof is a low beam's: the cell band nearest the rim holds the shoulders and the rows
// just under the cut-off, every band inboard of it aims lower so the pool is built from below, and the
// horizontal stagger spreads the pool out to +/-20 degrees so the 2D and 4D rows are lit.
//
// The bulb image of a flat cell is the filament smeared over (cell size / standoff); see ROADBLOCKS.md
// — that, not the aiming, is what limits this design.
//
// Contract (SOLVER_API.md): a registered solver whose solve(input, settings, tools) returns
// { surfaces, intent, notes }.  `input` = { source, envelope, limits, target, sim, ... }.  Nothing
// here assumes the 5.75" H11 scene: the axis, the wall, the cap clearance, the reflectivity and the
// facet budget all come from `input`, so the same code runs on a different housing or capsule.
(function () {
  'use strict';
  const G = globalThis;
  const RF = G.RF;
  if (!RF) return;
  const V = RF.V, Geo = RF.Geo;
  const D2R = Math.PI / 180;
  const DEFAULT_OPTS = {
    nPhi: 24,            // sectors around the axis
    rings: [0.25, 0.45, 0.65, 0.85, 1.0],   // radial ring edges, as fractions of the rim radius
    sectorAi: 3,         // exponent of the sector aspect equaliser (1 = pure aspect, bigger = closer to equal angle)
    aimV: -1.3,          // the inner cell band aims this far below the horizon (the cut-off side)
    poolV: -3.2,         // where the outer (pool) cells put their light
    poolSpread: 1.6,     // pool cell defocus (gives width instead of a hotspot)
    cutH: 8.0,           // cut-off cell aim: horizontal stagger across the sector (deg)
    hSpread: 14,         // horizontal aim spread of the inner ring (+- deg)
    hSpreadOuter: 24,
    hSign: -1,           // -1: +h (beam right) runs one way round the housing; measured, not derived
    shoulder: 0.6,       // extra lift (deg) of the rim ring at the outer sectors (fills the 1.5U shoulder)
    thin: 1.0,           // how much of a flattened cell corner is kept before it leaves the housing
  };

  // ------------------------------------------------------------------ scene facts (all from input)
  function frameOf(src) {
    const S = src.pos ? src.pos.slice() : [0, 0, 0];
    const a = V.norm(src.axis && V.len(src.axis) > 0 ? src.axis : [1, 0, 0]);
    let up = [0, 0, 1];
    if (Math.abs(V.dot(up, a)) > 0.9) up = [0, 1, 0];
    const eUp = V.norm(V.sub(up, V.mul(a, V.dot(up, a))));
    const eRight = V.norm(V.cross(a, eUp));       // +h (beam right) points along eRight
    const dirOf = (psi, phi) => V.norm(V.add(V.mul(a, Math.cos(psi)), V.mul(V.add(V.mul(eUp, Math.cos(phi)), V.mul(eRight, Math.sin(phi))), Math.sin(psi))));
    return { S, a, eUp, eRight, dirOf };
  }
  const angDir = (h, v) => { const H = h * D2R, Vv = v * D2R; return [Math.cos(Vv) * Math.cos(H), -Math.cos(Vv) * Math.sin(H), Math.sin(Vv)]; };

  // how far the envelope extends along a ray from the source
  function envRadius(env, S, dir) {
    const inE = (t) => Geo.envInside(env, V.add(S, V.mul(dir, t)), 1e-9);
    if (!inE(1e-6)) return 0;
    let lo = 0, hi = 1;
    while (inE(hi)) { lo = hi; hi *= 1.7; if (hi > 1e5) break; }
    for (let i = 0; i < 32; i++) { const m = 0.5 * (lo + hi); if (inE(m)) lo = m; else hi = m; }
    return lo;
  }

  // ------------------------------------------------------------------ the design
  function design(input, opts) {
    const o = Object.assign({}, DEFAULT_OPTS, opts || {});
    const fr = frameOf(input.source), env = input.envelope, S = fr.S;
    const refl = Math.min(0.95, Math.max(0.5, (input.limits && input.limits.reflectivity) || 0.9));
    const maxF = (input.limits && input.limits.maxFacets) || 100;
    const nS = Math.max(4, Math.min(24, o.nPhi | 0));
    const nR = Math.max(1, o.rings.length | 0);

    // mirror point: the point on the ray at distance t, then pulled onto the envelope surface (housing wall)
    const point = (psi, phi, t) => V.add(S, V.mul(fr.dirOf(psi, phi), t));
    // rim of the usable dish: the wall direction furthest from the bulb along the meridian, in *radius* terms
    const rhoAt = (psi, phi) => envRadius(env, S, fr.dirOf(psi, phi)) * Math.sin(psi);
    const rimOf = (phi) => {
      let best = 1e-3, br = -1;
      for (let i = 0; i <= 480; i++) { const ps = 0.01 + (Math.PI - 0.02) * i / 480; const r = rhoAt(ps, phi); if (r > br) { br = r; best = ps; } }
      return { psi: best, rho: br };
    };
    // wall point at radius rho on meridian phi (rho falls monotonically from the rim to the vertex direction)
    const wallAt = (rho, phi) => {
      let lo = 0.01, hi = Math.PI - 0.004;
      for (let i = 0; i < 42; i++) { const m = 0.5 * (lo + hi); if (rhoAt(m, phi) > rho) lo = m; else hi = m; }
      const t = envRadius(env, S, fr.dirOf(hi, phi)) * 0.9985;
      return V.add(S, V.mul(fr.dirOf(hi, phi), t));
    };
    const dphi = 2 * Math.PI / nS;
    const cache = [];
    for (let ip = 0; ip < nS; ip++) cache.push(rimOf((ip + 0.5) * dphi));
    const info = [];
    for (let ir = 0; ir < nR; ir++) {
      for (let ip = 0; ip < nS; ip++) {
        const phi = (ip + 0.5) * dphi, R = cache[ip];
        const r0 = o.rings[ir] * R.rho, r1 = o.rings[ir + 1] * R.rho;
        if (!(r1 - r0 > 0.4)) continue;
        const grid = [wallAt(r0, phi - dphi / 2), wallAt(r1, phi - dphi / 2), wallAt(r1, phi + dphi / 2), wallAt(r0, phi + dphi / 2)];
        const P = V.mul(grid.reduce((a, b) => V.add(a, b), [0, 0, 0]), 0.25);
        if (!Geo.envInside(env, P, 0.25)) continue;        // the wall cell grid sits ON the wall, so test with a tolerance
        const ex0 = V.norm(V.sub(V.mul(V.add(grid[1], grid[2]), 0.5), V.mul(V.add(grid[0], grid[3]), 0.5)));
        const ey0 = V.norm(V.sub(V.mul(V.add(grid[2], grid[3]), 0.5), V.mul(V.add(grid[0], grid[1]), 0.5)));
        const sh = V.norm(V.sub(S, P));
        let nn = V.norm(V.cross(ex0, ey0)); if (V.dot(nn, sh) < 0) nn = V.mul(nn, -1);
        info.push({ P, n: nn, sh, phi, ir, ip, r0, r1, rho: 0.5 * (r0 + r1), psi: Math.acos(Math.max(-1, Math.min(1, V.dot(sh, fr.a)))), grid, ex0, ey0 });
      }
    }
    return { fr, o, info, refl, maxF, env };
  }

  // psi of the wall point at distance t along meridian `phi` (bisection on the ray distance)
  function psiOfT(R, t, phi) {
    // distance along the meridian grows monotonically from psi = 0 (behind the bulb) to the rim
    let lo = 0.004, hi = Math.PI - 0.004;
    for (let i = 0; i < 30; i++) { const m = 0.5 * (lo + hi); if (m < R.psi) lo = m; else hi = m; }
    return hi;
  }

  function build(input, opts) {
    const d = design(input, opts);
    return d;
  }

  const solver = {
    id: 'us-lowbeam-ring',
    name: 'US low beam — ring/sector reflector (envelope-hugging facets)',
    modes: ['paint', 'stamps'],
    settings: [
      { key: 'nPhi', type: 'number', default: DEFAULT_OPTS.nPhi, min: 4, max: 24, step: 1, label: 'Sectors' },
      { key: 'aimV', type: 'number', default: DEFAULT_OPTS.aimV, min: -6, max: 0, step: 0.1, label: 'Body aim (deg below horizon)' },
    ],
    solve(input, settings, tools) {
      const o = Object.assign({}, DEFAULT_OPTS, settings || {});
      const d = design(input, o);
      const nR = Math.max(1, o.rings.length - 1);
      // aim each cell: the law of reflection puts the bulb's image at (h, v)
      const surfaces = [], aims = [];
      let id = 0;
      // intent: which paint cell each cell is aimed at (contract: { facet | null, cells: [[cell, w]] })
      const T = input.target || {};
      const res = Math.max(1, (T.res | 0) || 100), size = T.size || 23315;
      const cellOf = (h, v) => {
        const i = Math.floor((h / size + 0.5) * res), j = Math.floor((v / size + 0.5) * res);
        return i >= 0 && i < res && j >= 0 && j < res ? j * res + i : null;
      };
      for (const c of d.info) {
        // u = 0 at the rim (the light that goes up and to the sides), 1 at the vertex cell (the pool)
        const u = nR > 1 ? c.ir / (nR - 1) : 0;
        const sH = ((c.ip + 0.5) / o.nPhi - 0.5);                  // -0.5 .. +0.5 across the sectors
        const side = Math.abs(sH) * 2;                             // 0 on the mirror axis of the beam, 1 at +/-H
        // the ring nearest the rim is the one that can put light high and wide: it holds the shoulders
        // and the horizon rows; every ring inboard of it aims lower, so the pool is built from below.
        const h = -sH * o.hSign * (o.hSpread * (1 - u) + o.hSpreadOuter * u);
        const v = o.aimV - (o.poolV - o.aimV) * u * (0.55 + 0.45 * side) + o.shoulder * (1 - u) * side;
        const dOut = angDir(h, v), dIn = V.norm(V.sub(c.P, d.fr.S));
        let nA = V.sub(dOut, dIn);
        if (V.len(nA) < 1e-6) continue;
        nA = V.norm(nA);
        if (V.dot(nA, c.n) < 0) nA = V.mul(nA, -1);
        const ex = V.norm(V.sub(c.ex0, V.mul(nA, V.dot(c.ex0, nA))));
        // clip: the wall cell corners, flattened onto the aiming plane; a corner that would poke out of
        // the housing is pulled in toward the cell centre until it is back inside (verify() checks it too)
        const flat = c.grid.map((q) => { const w = V.sub(q, c.P); return V.sub(w, V.mul(nA, V.dot(w, nA))); });
        const at = (w, f) => V.add(c.P, V.mul(w, f));
        const pts = flat.map((w) => {
          if (Geo.envInside(d.env, at(w, 1), 0)) return at(w, 1);
          let lo = 0, hi = 1;                       // lo inside, hi outside
          for (let k = 0; k < 22; k++) { const m = 0.5 * (lo + hi); if (Geo.envInside(d.env, at(w, m), 0)) lo = m; else hi = m; }
          return at(w, lo * (o.thin || 0.995));
        });
        const sid = 'R' + (id++);
        aims.push({ facet: sid, h, v, cell: cellOf(h, v) });
        surfaces.push({ type: 'plane', id: sid, group: 'M', P: c.P, n: nA, clip: { kind: 'poly', pts3: pts, ref: ex }, optics: { interaction: 'reflect', reflectivity: d.refl } });
        if (surfaces.length >= d.maxF) break;
      }
      const intent = aims.filter((a) => a.cell !== null).map((a) => ({ facet: a.facet, cells: [[a.cell, 1]] }));
      return { surfaces, intent, notes: ['ring/sector reflector against the housing wall; flat cells aimed by the law of reflection'] };
    },
  };
  if (RF.Solvers && RF.Solvers.register) RF.Solvers.register(solver);
  solver._design = design;
  if (typeof module !== 'undefined' && module.exports) module.exports = solver;
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
