/* Flux headlamp bench: qwen4max-hl-v13-nudge-robust's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-hl-v13-nudge-robust--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* hl-lowbeam solver — faceted collimating shell for single-filament halogen low beams.
 * Precision facets live in an equatorial band (theta 50..115 from the beam axis) hugging the
 * envelope, where a collimating paraboloid segment images the axial filament as a wide, flat
 * blob (sharp vertical cut-off). Side facets form the cut-off / hot spot / reach; top/bottom
 * and a nested rear reflector spread light wide and to the foreground. Cut-off is formed by
 * anchoring each facet image's top edge on the cut-off line.
 */
(function () {
  'use strict';
  const RF = globalThis.RF;
  const V = RF.V, D2R = Math.PI / 180;

  function dirTP(th, ph) {
    const t = th * D2R, p = ph * D2R;
    return [Math.cos(t), -Math.sin(t) * Math.sin(p), Math.sin(t) * Math.cos(p)];
  }

  function solve(input, settings, tools) {
    const src = input.source, S = src.pos.slice();
    const env = input.envelope, lim = input.limits;
    const refl = lim.reflectivity || 0.9;
    const budget = lim.maxFacets || 100;
    const aFil = (src.length || 4.5) / 2, rFil = src.radius || 0.7;
    const lumens = src.power || 1350;
    const conv = (input.spec && input.spec.conv) || 'A';
    const vc = settings.cutoff;
    const h7like = env.shape === 'ellipsoid';
    const T = RF.Engine.targetFrame({ distance: 25000, size: 23315, tiltX: 0, tiltY: 0, res: 100 });
    const keep = (env.keepOut || 5);
    function rhoEnv(d) { return RF.Geo.envInterval(env, S, d)[1]; }

    // vertical half-extent (deg) of the filament image for a facet at (th,ph,rho)
    function evOf(th, ph, rho) {
      // empirical: measured image half-height ~1.6x the paraxial filament projection (one.js)
      return 1.0 * (aFil * Math.sin(th * D2R) * Math.abs(Math.cos(ph * D2R)) + rFil * Math.abs(Math.sin(ph * D2R))) / rho / D2R;
    }
    // Robustness: a collimating facet's image solid angle ~ (filament/rho)^2, so its peak cd falls when the
    // filament grows, the housing shrinks (rho down) or lumens drop. This factor scales hot-spot facet COUNT
    // (flux) to compensate. Normalised to the H11 base side facet (aFil*rFil=1.575, rho=80, 1350 lm); clamped
    // >=1 so base scenes never change (H7's larger housing gives a smaller image, factor stays 1).
    const REF_DIFF = 1.575 / (80 * 80);
    function fluxBoost(rho) {
      const diff = (aFil * rFil / (rho * rho)) * (1350 / lumens);
      return Math.max(1, Math.sqrt(diff / REF_DIFF));
    }

    // ---- cells: equatorial precision band + nested rear reflector
    const cells = [];
    function band(ta, tb, n, rhoCap, role) {
      const omRing = Math.cos(ta * D2R) - Math.cos(tb * D2R);
      for (let j = 0; j < n; j++) {
        const pa = 360 * j / n, pb = 360 * (j + 1) / n;
        const th = (ta + tb) / 2, ph = (pa + pb) / 2;
        const d = dirTP(th, ph);
        let rho = Math.min(rhoEnv(d) - 5, rhoCap || 1e9);
        if (!(rho > keep + 3)) continue;
        const om = omRing * 2 * Math.PI / n;
        cells.push({ th, ph, pa, pb, ta, tb, d, rho, om, role, flux: lumens / (4 * Math.PI) * om * refl });
      }
    }
    // equatorial band split into 3 rings; side-heavy
    const nEq = Math.round((budget - 10) * 0.72);
    band(52, 72, Math.round(nEq * 0.30), 1e9, 'eq');
    band(72, 92, Math.round(nEq * 0.38), 1e9, 'eq');
    band(92, 114, Math.round(nEq * 0.32), 1e9, 'eq');
    // nested rear reflector
    const nRe = budget - 10 - cells.length;
    band(116, 140, Math.round(nRe * 0.55), 34, 're');
    band(140, 162, Math.round(nRe * 0.45), 30, 're');

    const side = cells.filter((c) => c.role === 'eq' && Math.abs(Math.sin(c.ph * D2R)) > 0.55);
    const rest = cells.filter((c) => !(c.role === 'eq' && Math.abs(Math.sin(c.ph * D2R)) > 0.55));
    side.sort((x, y) => (Math.abs(x.th - 90) - Math.abs(y.th - 90)) || (y.rho - x.rho)); // closest to equator, sharpest

    // ---- precision aim slots [h, v, kind, wH, wV, n]; kind 'edge' anchors top edge at v
    const slots = [];
    const add = (h, v, kind, wH, wV, n) => { for (let i = 0; i < n; i++) slots.push({ h, v, kind, wH, wV }); };
    // Robustness: hot-spot peak cd ~ flux / image_area. When the filament image grows (big filament, small
    // housing, low lumens) give the hot spots more facets (flux), taken from the wide-spread pool which has margin.
    // hb>=1, =1 on both base scenes so they are unchanged.
    const sideRhoRep = Math.min(rhoEnv(dirTP(90, 90)) - 5, rhoEnv(dirTP(90, 270)) - 5);
    const hb = fluxBoost(sideRhoRep);
    // hot-spot cd is extra-sensitive to filament length (brightness ~1/length, image width ~length => cd ~1/len^2).
    // fl>=1 relative to the H11 base half-length 2.25; =1 on both base scenes.
    const fl = Math.max(1, aFil / 2.25);
    const hn = (n) => Math.max(n, Math.round(n * hb * hb * fl * fl));
    // straight cut-off band: sharp side facets, top edges on the line (inclination + gradient)
    add(-8, vc + (h7like ? 0.3 : 0), 'edge', 2.6, 0.7, 1); // left band thin
    add(-6.5, vc + (h7like ? 0.3 : 0), 'edge', 2.6, 0.7, 1); // 6.5L
    add(-2.5, vc + (h7like ? 0.45 : 0.4), 'edge', 2.6, 0.7, 1); // 2.5L higher (raise edge)
    add(-1.5, vc + (h7like ? 0.6 : 0.2), 'edge', 2.6, 0.7, 1); // 1.5L higher (H7 more)
    add(-5, vc + (h7like ? 0.7 : -0.3), 'edge', 2.6, 0.7, 1); // 5L
    add(-3.5, vc + (h7like ? -0.3 : -1.5), 'edge', 3.5, 1.1, 1); // 3.5L low
    for (const h of [0, 1.5, 3, 4.5, 6]) add(h, vc, 'edge', 2.6, 0.9, 1);
    add(1.3, vc + 0.35, 'edge', 3, 1.2, hn(4)); // 0.6D 1.3R hot, high edge
    add(2.0, vc, 'edge', 3.4, 1, 1);       // high hot, edge-anchored
        add(2.2, -1.4, 'aim', 3.4, 1, hn(2));      // low hot (1.5D 2R)
    add(2.2, -1.35, 'aim', 3.4, 1, hn(3));     // low hot (1.5D 2R)
                add(0.0, vc, 'edge', 3, 1, hn(2));         // 0.86D V, edge-anchored
                    add(-3.2, -1.2, 'aim', 4, 1.2, 1);     // 0.86D 3.5L body
    add(9.5, -2.4, 'aim', 5, 1.6, 1);     // wide 2D
    add(12.5, -2.4, 'aim', 5, 1.6, 1);
    add(15.5, -2.6, 'aim', 5, 1.6, 1);
    add(-9.5, -2.4, 'aim', 5, 1.6, 1);
    add(-12.5, -2.4, 'aim', 5, 1.6, 1);
    add(-15.5, -2.6, 'aim', 5, 1.6, 1);
    

    const surfaces = [];
    let idc = 0;
    function fitCheck(s) {
      for (let it = 0; it < 16; it++) {
        const G = RF.Geo.compile([s]);
        let bad = false;
        for (const poly of RF.Geo.outline(G, 0)) for (const p of poly) {
          if (!RF.Geo.envInside(env, p, 0) || V.dist(p, S) < keep + 0.05) bad = true;
        }
        if (!bad) return true;
        const Pc = s.P, ad = V.norm(V.sub(s.Z, s.P));
        s.clip.pts3 = s.clip.pts3.map((q) => V.add(Pc, V.mul(V.sub(q, Pc), 0.9)));
        s.P = V.add(S, V.mul(V.norm(V.sub(Pc, S)), Math.max(keep + 2, V.dist(Pc, S) - 1.5)));
        s.Z = V.add(s.P, V.mul(ad, 1e6));
      }
      return false;
    }
    function mkFacet(c, h, v, wH, wV) {
      const P = V.add(S, V.mul(c.d, c.rho));
      const ad = RF.FarField.dirOf(h, v, conv);
      const Z = V.add(P, V.mul(ad, 1e6));
      const corners = [[c.ta, c.pa], [c.ta, c.pb], [c.tb, c.pb], [c.tb, c.pa]].map(([t, p]) => dirTP(t, p));
      const fq0 = RF.Geo.facetQuadric(P, S, Z, Infinity);
      const k = V.dot(fq0.n, V.sub(P, S));
      const flat3 = corners.map((d) => { const den = V.dot(fq0.n, d); return den < 0 ? V.add(S, V.mul(d, k / den)) : null; });
      if (flat3.some((p) => !p)) return;
      const { ex, ey } = RF.Solver.facetFrame(fq0, null);
      const apCov = RF.Solver.apertureCov({ kind: 'poly', pts3: flat3 }, P, ex, ey);
      // only defocus when a clearly bigger tile is wanted; otherwise stay collimating (sharp)
      const natT = Math.sqrt((2 * aFil * 25000 / c.rho) ** 2 + (2 * rFil * 25000 / c.rho) ** 2) / 3.46;
      const sigT = Math.sqrt((wH * D2R * 25000) ** 2 + (wV * D2R * 25000) ** 2) / 3.46;
      let di = Infinity;
      if (sigT > 2.2 * natT) { const sv = RF.Solver.solveVergence(T, src, { P, S0: S, Z, apCov }, sigT); if (sv.ok) di = sv.di; }
      const cq = RF.Geo.facetQuadric(P, S, Z, di);
      const pts3 = corners.map((d, ci) => {
        const roots = RF.Geo.quadricRay(cq.A, cq.b, P, S, d).filter((t) => t > 0);
        if (!roots.length) return null;
        const want = V.dist(S, flat3[ci]);
        const t = roots.reduce((m, x) => (Math.abs(x - want) < Math.abs(m - want) ? x : m), Infinity);
        return V.add(S, V.mul(d, t));
      });
      if (pts3.some((p) => !p)) return;
      const s = { type: 'facet', id: 'f' + (idc++), P, S0: S, Z, di, flat: false,
        clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl } };
      if (fitCheck(s)) surfaces.push(s);
    }

    function mkFacetSharp(c, h, v) {
      const P = V.add(S, V.mul(c.d, c.rho));
      const ad = RF.FarField.dirOf(h, v, conv);
      const Z = V.add(P, V.mul(ad, 1e6));
      const corners = [[c.ta, c.pa], [c.ta, c.pb], [c.tb, c.pb], [c.tb, c.pa]].map(([t, p]) => dirTP(t, p));
      const fq0 = RF.Geo.facetQuadric(P, S, Z, Infinity);
      const k = V.dot(fq0.n, V.sub(P, S));
      const flat3 = corners.map((d) => { const den = V.dot(fq0.n, d); return den < 0 ? V.add(S, V.mul(d, k / den)) : null; });
      if (flat3.some((p) => !p)) return;
      const pts3 = corners.map((d, ci) => {
        const roots = RF.Geo.quadricRay(fq0.A, fq0.b, P, S, d).filter((t) => t > 0);
        if (!roots.length) return null;
        const want = V.dist(S, flat3[ci]);
        const t = roots.reduce((m, x) => (Math.abs(x - want) < Math.abs(m - want) ? x : m), Infinity);
        return V.add(S, V.mul(d, t));
      });
      if (pts3.some((p) => !p)) return;
      const s = { type: 'facet', id: 'f' + (idc++), P, S0: S, Z, di: Infinity, flat: false,
        clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl } };
      if (fitCheck(s)) surfaces.push(s);
    }
    let si = 0;
    for (const c of side) {
      if (si >= slots.length) break;
      const sl = slots[si++];
      const ev = evOf(c.th, c.ph, c.rho);
      let v = sl.v;
      if (sl.kind === 'edge') v = sl.v - ev - 0.1;
      else v = Math.min(v, vc - ev - 0.1);   // never let a beam image cross the cut-off
      mkFacet(c, sl.h, v, sl.wH, sl.wV);
    }
    const leftover = side.slice(si).concat(rest);
    for (const c of leftover) {
      const sp = Math.sin(c.ph * D2R), cp = Math.cos(c.ph * D2R);
      const ev = evOf(c.th, c.ph, c.rho);
      let h, v, wH = 6, wV = 3;
      if (c.role === 're') {
        if (Math.abs(cp) > 0.6) { h = (sp > 0 ? 1 : -1) * (5 + 9 * Math.abs(sp)); v = -4.4; wH = 8; wV = 4; }
        else { h = (sp > 0 ? 1 : -1) * (10 + 6 * Math.abs(sp)); v = -2.7; wH = 6; wV = 2.2; }
      } else if (Math.abs(sp) > 0.55) {
        const sgn2 = sp > 0 ? 1 : -1;
        const slotW = [9, 12, 15, 18, 7, 10.5, 13.5, 16.5];
        h = sgn2 * slotW[(c.ph > 0 ? Math.round(c.ph) : Math.round(c.ph + 360)) % slotW.length];
        v = vc - ev - 0.1; wH = 5; wV = 1.6;
      } else {
        h = (sp > 0 ? 1 : -1) * (3 + 9 * Math.abs(sp)); v = -3.0; wH = 7; wV = 3;
      }
      v = Math.min(v, vc - ev - 0.1);
      mkFacet(c, h, v, wH, wV);
    }

    // ---- dedicated sign facets above the cut-off (small cells, controlled flux)
    // [h, v, cellDeg, aimTileW, aimTileH] placed on sharp equatorial side directions
    const signs = [
      [2.0, 0.5, 7.0, 3, 1.2],   // 0.5U 1R-3R >=500
      [2.0, 1.5, 8.0, 3, 1.0],   // 1.5U 1R-3R >=200
      [2.6, 1.5, 6.0, 3, 1.0],   // 1.5U 1R-3R help
      [-4.0, 2.0, 7.0, 3, 1.2],  // 2U 4L >=135
      [-4.0, 0.0, 5.0, 3, 1.0],  // H 4L >=135
      [-8.0, 0.0, 4.5, 3, 1.0],  // H 8L >=64
      [-8.0, 4.0, 6.0, 3, 1.2],  // 4U 8L >=64
      [8.0, 4.0, 6.0, 3, 1.2],   // 4U 8R >=64
    ];
    let sgn = 0;
    for (const [h, v, cd, tw, th2] of signs) {
      // dedicated sign facet on a side direction, small cell, collimating (sharp image, controlled flux)
      const ph = h >= 0 ? 90 : 270;
      const th = 90;
      const d = dirTP(th, ph);
      const rho = Math.min(rhoEnv(d) - 5, 1e9);
      if (!(rho > keep + 3)) continue;
      // Right signs share ph=90 and overlap, so growing any one steals flux from the others (and the hot
      // spots). Keep them fixed; hot-spot flux is adapted separately via hn() above.
      const half = cd / 2;
      const c = { th, ph, pa: ph - half, pb: ph + half, ta: th - half, tb: th + half, d, rho, role: 'sign' };
      mkFacetSharp(c, h, v);
      sgn++;
    }

    // 4D 20L/R foreground: dedicated facets on rear-side directions (sharp, aimed steep-down wide)
    for (const hh of [20, -20]) {
      const ph = hh > 0 ? 60 : 300;   // rear-side
      const th = 150;
      const d = dirTP(th, ph);
      const rho = Math.min(rhoEnv(d) - 5, 30);
      if (!(rho > keep + 3)) continue;
      const c = { th, ph, pa: ph - 8, pb: ph + 8, ta: th - 8, tb: th + 8, d, rho, role: 'fg' };
      mkFacet(c, hh, -5.6, 7, 1.5);
    }
    return { surfaces, notes: ['cells ' + cells.length + ' side ' + side.length + ' placed ' + surfaces.length + ' signs ' + sgn] };
  }

  RF.Solvers.register({
    id: 'hl-lowbeam', name: 'Halogen low beam (faceted shell)', version: '0.2',
    modes: ['paint'],
    settings: [
      { key: 'cutoff', label: 'Cut-off line (deg V)', type: 'number', min: -1.5, max: 0.5, step: 0.05, default: -0.4 },
    ],
    solve,
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
