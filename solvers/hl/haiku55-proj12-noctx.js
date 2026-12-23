/* Flux headlamp bench: haiku55-proj12-noctx's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-haiku55-proj12-noctx--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — projector low beam (10 ellipsoidal facets + aspheric lens + cut-off shield with two windows), headlamp bench v1.2.
 *
 * Optics (beam along the envelope axis, +x; the bulb at source.pos):
 *   - 10 facets, each an ellipsoid with foci at the bulb centre and an image point I_k on the lens's front focal
 *     plane. Light from the bulb through facet k leaves the lens toward the road direction d_k = unit(O_L − I_k), so
 *     for a wanted road direction d_k:  I_k = O_L − (f / d_k.x) d_k.  Each facet's patch sits on a sphere about the
 *     bulb, spread over the back and sides so little light escapes forward-sideways.
 *   - an aspheric projector lens (glass, built by the host): hyperbolic front face, flat back, focal length f, aperture rL.
 *   - an absorbing shield in the focal plane covering the part whose image is above the cut-off (the cut-off is the
 *     lens image of the shield's edge: road V = vCut), with two windows that let a few minimum points above it light up.
 *   - an absorbing forward cap ahead of the bulb (the direct forward light the scene's black top would block).
 *
 * The facet road directions (h, v), the cut-off vCut, the window edges and the window top are the design variables. The solver searches them with a
 * deterministic pattern search, scoring each candidate with the judge's own spec rows (tools.trace, spec + road)
 * at a modest ray count. Same input and settings give the same surfaces every time (no clock, no random numbers).
 */
(function () {
  'use strict';

  const D2R = Math.PI / 180;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const norm = (a) => mul(a, 1 / (len(a) || 1));

  // a unit vector ⟂ to n, and the second in-plane axis
  function basis(n) {
    const t = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const ex = norm(sub(t, mul(n, dot(t, n))));
    return [ex, cross(n, ex)];
  }

  // ---- geometry that depends only on the housing and the bulb ----------------------------------------------
  function layout(input) {
    const env = input.envelope, S0 = input.source.pos.slice();
    const R = Math.min(env.half[1], env.half[2]);                 // housing radius (cylinder about the axis)
    const xFront = env.center[0] + env.half[0];
    const f = 1.0 * R;                                            // focal length: focus to the front vertex
    const rL = 0.5 * R;                                           // lens aperture (about f/1.0): wide facets must not be clipped
    // aspheric projector lens: the front face is a hyperbola, k = −n², vertex radius R = (n−1) f, which images a point
    // at distance f exactly; the back face is flat. Its rim sag sets the centre thickness.
    const n = 1.49, k = -n * n, Rl = (n - 1) * f, c = 1 / Rl;
    const sag = c * rL * rL / (1 + Math.sqrt(1 - (1 + k) * c * c * rL * rL));
    const tc = sag + 3;                                           // 3 mm of glass left at the rim
    const xLf = xFront - 3 - tc;                                  // lens front vertex (3 mm short of the front wall)
    const OL = [xLf, 0, 0];                                       // chief rays pass the lens near its vertex (approx.)
    return { S0, R, f, rL, Rl, k, tc, xLf, OL, xs: xLf - f, rho: 0.5 * R, keep: env.keepOut || 0, xFront, xBack: env.center[0] - env.half[0] };
  }

  // design variables: x = [h_1, v_1, … h_10, v_10, vCut, hL1, hL2, hR1, hR2, vTop]  (degrees)
  const NF = 10;
  function facetSpots(L) {
    // equal-area spiral over polar angles 35–130° from the beam: the facet patch centres
    const out = [], zA = Math.cos(35 * D2R), zB = Math.cos(130 * D2R);
    for (let i = 0; i < NF; i++) {
      const z = zA + (zB - zA) * (i + 0.5) / NF, polar = Math.acos(z), az = (i * 137.508) * D2R;
      out.push({ ph: polar, az });
    }
    return out;
  }

  // inside the housing with a 2 mm margin: between the back and front walls, within the housing radius
  function inside(L, q) {
    return q[0] >= L.xBack + 2 && q[0] <= L.xFront - 2 && Math.hypot(q[1], q[2]) <= L.R - 2;
  }

  function build(input, L, x) {
    const surfaces = [], conv = (input.spec && input.spec.conv) || 'A', refl = input.limits.reflectivity;
    const vCut = x[2 * NF];
    const xs = L.xs, f = L.f;
    // lens: a closed glass body (free)
    surfaces.push({ type: 'lens', id: 'lens', O: [L.xLf, 0, 0], W: [1, 0, 0], r: L.rL, ref: [0, 1, 0],
      front: { z: 0, R: L.Rl, k: L.k }, back: { z: L.tc }, ior: 1.49, fresnelT: 0.96 });
    // shield: absorbing, in the focal plane, covering the part with image height z < zc (road V > vCut)
    // Shield: the disc in the focal plane, minus two windows (the lens images them above the cut-off, so a few
    // minimum points just above the line are lit on purpose). Each window is the rectangle y in [yA, yB] × z in
    // [zTop, zc]; the shield is cut into convex pieces (disc ∩ half-planes), since a clip must be convex.
    const zc = -f * Math.tan(vCut * D2R), Rs = Math.min(L.R - 1, L.rL * 1.6);
    const yOf = (h) => f * Math.tan(h * D2R);                     // focal-plane height of road angle h (y: +h = right)
    const zTop = -f * Math.tan(x[2 * NF + 5] * D2R);              // the window's upper road edge (V) as a focal-plane z
    const win = [[x[2 * NF + 1], x[2 * NF + 2]], [x[2 * NF + 3], x[2 * NF + 4]]].filter(([a, b]) => b > a + 0.25)
      .map(([a, b]) => [yOf(a), yOf(b)]);
    if (Math.abs(zc) < Rs - 1) {
      const disc = [];
      const NS = 96;
      for (let i = 0; i < NS; i++) { const t = 2 * Math.PI * i / NS; disc.push([Rs * Math.cos(t), Rs * Math.sin(t)]); }
      // keep points with a·y + b·z ≤ c (Sutherland–Hodgman against one half-plane; convex in, convex out)
      const cut = (poly, a, b, c) => {
        const out = [];
        for (let i = 0; i < poly.length; i++) {
          const P = poly[i], Q = poly[(i + 1) % poly.length];
          const fp = a * P[0] + b * P[1] - c, fq = a * Q[0] + b * Q[1] - c;
          if (fp <= 0) out.push(P);
          if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) { const t = fp / (fp - fq); out.push([P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]); }
        }
        return out;
      };
      const pieces = [];
      const lower = cut(disc, 0, 1, zTop);                        // below the windows' top edge: all shield
      pieces.push(lower);
      // the band between the window top and the cut-off, minus the windows (y bands in between)
      let edges = [-Rs - 1].concat(win.flatMap(([a, b]) => [a, b]), [Rs + 1]);
      for (let i = 0; i < edges.length; i += 2) {
        let q = cut(cut(cut(cut(disc, 0, 1, zc), 0, -1, -zTop), 1, 0, edges[i + 1]), -1, 0, -edges[i]);
        if (q.length >= 3) pieces.push(q);
      }
      pieces.forEach((q, i) => {
        if (q.length < 3) return;
        surfaces.push({ type: 'plane', id: 'shield' + i, P: [xs, 0, 0], n: [1, 0, 0],
          clip: { kind: 'poly', pts3: q.map(([y, z]) => [xs, y, z]) },
          optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } });
      });
    }
    // forward cap (free): 4.25 mm radius, 7.4 mm ahead of the bulb, as the scene's black top
    const S0 = L.S0, cx = S0[0] + 7.4, cr = 4.25, NC = 24, cap = [];
    for (let i = 0; i < NC; i++) { const a = 2 * Math.PI * i / NC; cap.push([cx, S0[1] + cr * Math.cos(a), S0[2] + cr * Math.sin(a)]); }
    surfaces.push({ type: 'plane', id: 'cap', P: [cx, S0[1], S0[2]], n: [1, 0, 0], clip: { kind: 'poly', pts3: cap },
      optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } });
    // facets
    const spots = facetSpots(L);
    for (let k = 0; k < NF; k++) {
      const d = RF.FarField.dirOf(x[2 * k], x[2 * k + 1], conv);      // wanted road direction (unit)
      const t = (L.OL[0] - xs) / d[0];
      const Z = sub(L.OL, mul(d, t));                                 // image point on the focal plane
      const u = [Math.cos(spots[k].ph), Math.sin(spots[k].ph) * Math.cos(spots[k].az), Math.sin(spots[k].ph) * Math.sin(spots[k].az)];
      const P = add(S0, mul(u, L.rho));
      const di = len(sub(Z, P));
      const n = norm(add(norm(sub(S0, P)), norm(sub(Z, P))));
      const [ex, ey] = basis(n);
      // the patch's corners must stay inside the housing (2 mm margin): shrink it until they do
      let w = 0.45 * L.rho, pts3 = null;
      for (let tries = 0; tries < 40; tries++) {
        pts3 = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([sx, sy]) => add(P, add(mul(ex, sx * w), mul(ey, sy * w))));
        if (pts3.every((q) => inside(L, q))) break;
        w *= 0.92;
      }
      surfaces.push({ type: 'facet', id: 'facet' + k, P, S0, Z, di, clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl } });
    }
    return surfaces;
  }

  // ---- the judge's own rows, as a penalty (0 = every row clears its limit with a little room) ----------------
  // regulation rows weigh 1, the bench's supplemental points 0.5; the cut-off rows use the scorer's own limits
  // (gradient ≥ 0.13, inclination ≤ 0.2); reach to the 5 lx edges counts a little.
  function penalty(tr) {
    let J = 0;
    for (const r of tr.spec.rows) {
      const sup = typeof r.name === 'string' && r.name.indexOf('(bench)') >= 0, w = sup ? 0.5 : 1;
      const v = +r.value, b = +r.bound;
      let p;
      if (r.kind === 'gradient') p = Math.max(0, (0.16 - v) / 0.13);
      else if (r.kind === 'linearity') p = Math.max(0, (v - 0.17) / 0.2);
      else if (r.isMin) p = Math.max(0, (b * 1.08 - v) / b);
      else p = Math.max(0, (v - b * 0.92) / b);
      J += w * (Number.isFinite(p) ? p : 1);                    // a row that did not read counts as a full miss
    }
    const rd = tr.road || {};
    const reachShort = (x) => Math.max(0, (50 - (+x || 0)) / 50);
    J += 0.3 * (reachShort(rd.farRight) + reachShort(rd.farLeft));
    return J;
  }

  RF.Solvers.register({
    id: 'projector-facets', name: 'Projector: facets + lens + shield', version: '0.2',
    modes: ['paint'],
    settings: [
      { key: 'rays', label: 'Rays per search trace', type: 'number', min: 20000, step: 10000, default: 60000 },
      { key: 'evals', label: 'Search trace budget', type: 'number', min: 0, step: 10, default: 300 },
    ],
    solve(input, settings, tools) {
      const L = layout(input);
      const N = Math.max(20000, Math.round(+settings.rays || 60000));
      const budget = Math.max(0, Math.round(+settings.evals == null ? 300 : +settings.evals));
      const x0 = [];
      // starting road directions (h right +, v up +): the hot spot right of centre, the sides, the far corners, two
      // facets through the windows just above the cut-off
      const init = [[1.3, -0.9], [2.5, -1.5], [3.5, -1.1], [0.8, -1.8], [2.0, 0.6], [-9, -2.0], [9, -2.6], [-15, -2.8], [15, -3.5], [-20, -4.2]];
      for (const [h, v] of init) x0.push(h, v);
      x0.push(-0.6, -9, -5, 2, 9, 4.5);      // vCut, window L (h from, to), window R (h from, to), window top (V)
      const score = (x) => {
        const surfaces = build(input, L, x);
        const tr = tools.trace(surfaces, { rays: N, spec: true, road: true, guided: false });
        return { J: penalty(tr), surfaces };
      };
      let best = score(x0), evals = 1;
      // pattern search: each variable ±step, keep any improvement; halve the steps when a sweep finds none
      const lo = [], hi = [];
      for (let k = 0; k < NF; k++) { lo.push(-25, -7); hi.push(25, 5); }
      lo.push(-0.9, -25, -25, 0.5, 0.5, 0); hi.push(-0.35, -4.5, -4.5, 25, 25, 8);   // window L stays left of −4.5° (the cut-off is read at 1.5, 2.5, 3.5° L)
      let x = x0.slice(), steps = [2, 1, 0.5];
      for (const s0 of steps) {
        let s = s0, improved = true;
        while (improved && evals < budget) {
          improved = false;
          for (let i = 0; i < x.length && evals < budget; i++) {
            const st = i === 2 * NF ? s * 0.25 : s;
            for (const dir of [1, -1]) {
              if (evals >= budget) break;
              const y = x.slice();
              y[i] = Math.min(hi[i], Math.max(lo[i], y[i] + dir * st));
              if (y[i] === x[i]) continue;
              const c = score(y); evals++;
              if (c.J < best.J - 1e-9) { best = c; x = y; improved = true; break; }
            }
          }
          if (!improved) break;
        }
      }
      return { surfaces: best.surfaces, needs: { bounces: 3 },
        notes: 'search: ' + evals + ' traces at ' + N + ' rays, penalty ' + best.J.toFixed(4) + ', vCut ' + x[2 * NF].toFixed(3) };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
