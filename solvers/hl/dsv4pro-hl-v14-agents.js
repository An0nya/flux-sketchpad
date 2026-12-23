/* Flux headlamp bench: dsv4pro-hl-v14-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-hl-v14-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — faceted low-beam reflector for single-filament halogen bulbs (FMVSS 108 LB2V).
 * v4: envelope-boundary facets; side facets (horizontal images) for the hot-spot band and near
 * spread, top/bottom for deep spread; a few FLAT facets paint the dim sign-light glow.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const V = RF.V;
  const Geo = RF.Geo;
  const D2R = Math.PI / 180;
  function dirA(th, ph) { return [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)]; }

  function targets() {
    return [
      // hot spot — two tight rows, side facets only
      { h: 1.3, v: -0.9, mult: 4, kind: 'band' },   // 0.6D 1.3R
      { h: 2.0, v: -1.0, mult: 3, kind: 'band' },
      { h: 0.0, v: -0.83, mult: 3, kind: 'band' },   // 0.86D V
      { h: 2.0, v: -1.5, mult: 5, kind: 'band' },  // 1.5D 2R
      { h: 1.3, v: -1.4, mult: 2, kind: 'band' },
      { h: 3.0, v: -1.5, mult: 3, kind: 'band' },   // 1.3D 3R
      { h: 0.0, v: -1.3, mult: 2, kind: 'band' },
      // left hot spot (moderate; 0.86D 3.5L max 12000)
      { h: -3.5, v: -1.05, mult: 3, kind: 'band' },
      { h: -2.0, v: -1.4, mult: 2, kind: 'band' },
      { h: -2.5, v: -0.63, mult: 2, kind: 'band' },
      // right fill
      { h: 4.0, v: -1.5, mult: 2, kind: 'band' },   // 1.3D 4R
      { h: 5.0, v: -1.7, mult: 2, kind: 'band' },
      { h: 6.0, v: -1.8, mult: 2, kind: 'band' },
      // near spread
      { h: 9, v: -2, mult: 2, kind: 'near' },  { h: -9, v: -2, mult: 2, kind: 'near' },
      { h: 12, v: -2, mult: 3, kind: 'near' }, { h: -12, v: -2, mult: 3, kind: 'near' },
      { h: 6, v: -2, mult: 1, kind: 'near' },  { h: -6, v: -2, mult: 1, kind: 'near' },
      // deep spread (top/bottom facets, vertical images)
      { h: 15, v: -2.5, mult: 2, kind: 'deep' }, { h: -15, v: -2.5, mult: 3, kind: 'deep' },
      { h: 20, v: -4, mult: 2, kind: 'deep' },  { h: -20, v: -4, mult: 2, kind: 'deep' },
      { h: 17, v: -3.5, mult: 1, kind: 'deep' }, { h: -17, v: -3.5, mult: 1, kind: 'deep' },
      { h: 10, v: -3, mult: 1, kind: 'deep' },  { h: -10, v: -3, mult: 1, kind: 'deep' },
      { h: 8, v: -3, mult: 1, kind: 'deep' },
      // sign light (collimated, small blob) — far points only
      { h: -8, v: 4, sig: 2.5, mult: 1, kind: 'sign' },   // 4U 8L
      { h: 8, v: 4, sig: 2.5, mult: 1, kind: 'sign' },    // 4U 8R
      { h: -4, v: 2, sig: 1.0, mult: 1, kind: 'sign' },   // 2U 4L
      { h: -8, v: 0, sig: 1.5, mult: 1, kind: 'sign' },   // H 8L
      { h: 2, v: 1.5, sig: 2.5, mult: 1, kind: 'sign' },  // 1.5U 1R-3R
      { h: 2, v: 0.5, sig: 2.5, mult: 1, kind: 'sign' },  // 0.5U 1R-3R
    ];
  }

  function solve(input, settings, tools) {
    const S = input.source.pos, env = input.envelope, refl = input.limits.reflectivity;
    const budget = input.limits.maxFacets, keep = Math.max(env.keepOut || 0, 1.5 * (input.source.radius || 1));
    const fr = RF.Source.frame(input.source), ax = fr.a;

    const nTh = 14, nPh = 40, thMin = 55 * D2R, thMax = 178 * D2R;
    const cand = [];
    for (let i = 0; i < nTh; i++) {
      const thA = thMin + (thMax - thMin) * i / nTh, thB = thMin + (thMax - thMin) * (i + 1) / nTh, thC = 0.5 * (thA + thB);
      for (let j = 0; j < nPh; j++) {
        const phA = 2 * Math.PI * j / nPh, phB = 2 * Math.PI * (j + 1) / nPh, phC = 0.5 * (phA + phB);
        const dC = dirA(thC, phC);
        const iv = Geo.envInterval(env, S, dC);
        const reach = iv[1] > iv[0] ? iv[1] : 0;
        const r = reach * 0.92;
        if (!(r > keep * 1.05)) continue;
        const P = V.mul(dC, r);
        if (!Geo.envInside(env, P, 0) || V.dist(P, S) < keep * (1 + 1e-9)) continue;
        const I = RF.Source.intensity(input.source, Math.acos(Math.max(-1, Math.min(1, V.dot(dC, ax)))));
        cand.push({ thA, thB, phA, phB, thC, phC, P, r, flux: I * Math.sin(thC) * (thB - thA) * (phB - phA) });
      }
    }
    cand.sort((a, b) => (b.r * b.flux) - (a.r * a.flux) || b.flux - a.flux || b.r - a.r);

    const isSide = (c) => Math.abs(Math.cos(c.phC)) > 0.5;
    const tgt = targets();
    const aims = { band: [], near: [], deep: [], sign: [] };
    for (const t of tgt) for (let q = 0; q < t.mult; q++) aims[t.kind].push({ h: t.h, v: t.v, kind: t.kind, sig: t.sig });

    const sideCand = [], topCand = [];
    for (const c of cand) {
      if (sideCand.length + topCand.length >= budget) break;
      if (isSide(c)) sideCand.push(c); else topCand.push(c);
    }
    sideCand.sort((a, b) => b.r - a.r);
    topCand.sort((a, b) => b.r - a.r);

    // Cleanliness pairing (ph nearest 0/180) gives the least-tilted images -> sharp horizontal cut-off.
    function pairClean(facets, aimsList) {
      const left = facets.filter((c) => Math.cos(c.phC) >= 0);
      const right = facets.filter((c) => Math.cos(c.phC) < 0);
      left.sort((a, b) => (Math.abs(a.phC) - Math.abs(b.phC)) || (b.r - a.r));
      right.sort((a, b) => (Math.abs(Math.abs(a.phC) - Math.PI) - Math.abs(Math.abs(b.phC) - Math.PI)) || (b.r - a.r));
      const lAims = aimsList.filter((a) => a.h < 0).sort((a, b) => Math.abs(a.h) - Math.abs(b.h));
      const rAims = aimsList.filter((a) => a.h >= 0).sort((a, b) => Math.abs(a.h) - Math.abs(b.h));
      const out = [];
      for (let i = 0; i < Math.min(left.length, lAims.length); i++) out.push({ c: left[i], aim: lAims[i] });
      for (let i = 0; i < Math.min(right.length, rAims.length); i++) out.push({ c: right[i], aim: rAims[i] });
      return out;
    }
    // Beam-azimuth pairing (natural direction of the facet) maximizes flux for the hot spot.
    function pairHb(facets, aimsList) {
      const n = Math.min(facets.length, aimsList.length);
      if (!n) return [];
      const am = aimsList.slice(0, n).sort((x, y) => x.h - y.h);
      const f = facets.slice(0, n).sort((a, b) => Math.atan2(-a.P[1], a.P[0]) - Math.atan2(-b.P[1], b.P[0]));
      return f.map((c, i) => ({ c, aim: am[i] }));
    }
    const allPairs = [];
    const bandAims = aims.band.filter((a) => Math.abs(a.h) <= 5).concat(aims.sign.filter((a) => Math.abs(a.h) <= 4));
    const farAims = aims.band.filter((a) => Math.abs(a.h) > 5).concat(aims.near).concat(aims.sign.filter((a) => Math.abs(a.h) > 4));
    // th > 70° facets give small (~0.6°) images; use them for the cut-off region (h ≤ 0) so the
    // horizontal edge is sharp. th ≤ 70° facets (bigger images, more flux) drive the right hot spot.
    const cutCand = sideCand.filter((c) => c.thC > 70 * D2R);
    const mainCand = sideCand.filter((c) => c.thC <= 70 * D2R);
    allPairs.push(...pairClean(cutCand, bandAims.filter((a) => a.h <= 0)));
    const usedSet = new Set(allPairs.map((p) => p.c));
    const restFacets = sideCand.filter((c) => !usedSet.has(c));
    allPairs.push(...pairHb(restFacets, bandAims.filter((a) => a.h > 0).concat(farAims)));
    const usedSet2 = new Set(allPairs.map((p) => p.c));
    const remSide = sideCand.filter((c) => !usedSet2.has(c));
    const deepTop = pairClean(topCand, aims.deep);
    allPairs.push(...deepTop);
    allPairs.push(...pairHb(remSide, aims.deep.slice(deepTop.length)));
    for (const p of allPairs) if (p.aim.kind === 'sign') { p.flat = false; p.c = shrunken(p.c, (p.aim.sig || 2.5) * D2R); }

    const surfaces = [], L = 1e6;
    function shrunken(c, delta) {
      const dth = delta, dph = delta / Math.max(0.3, Math.sin(c.thC));
      return Object.assign({}, c, { thA: c.thC - dth, thB: c.thC + dth, phA: c.phC - dph, phB: c.phC + dph });
    }
    function buildOne(c, aim, flat) {
      const d = RF.FarField.dirOf(aim.h, aim.v, 'A');
      const Z = V.add(c.P, V.mul(d, L));
      const cds = [[c.thA, c.phA], [c.thB, c.phA], [c.thB, c.phB], [c.thA, c.phB]].map(([t, p]) => dirA(t, p));
      for (let shrink = 1; shrink >= 0.3; shrink *= 0.95) {
        const P = V.mul(dirA(c.thC, c.phC), c.r * shrink);
        if (V.dist(P, S) < keep * (1 - 1e-9)) continue;
        const fq = Geo.facetQuadric(P, S, Z, flat ? null : Infinity);
        const kk = V.dot(fq.n, V.sub(P, S));
        const flat3 = cds.map((dd) => { const den = V.dot(fq.n, dd); return den < 0 ? V.mul(dd, kk / den) : null; });
        if (flat3.some((p) => !p)) continue;
        const pts3 = cds.map((dd, ci) => {
          if (flat) return flat3[ci];
          const roots = Geo.quadricRay(fq.A, fq.b, P, S, dd).filter((t) => t > 0);
          if (!roots.length) return null;
          const want = V.dist(S, flat3[ci]);
          const t = roots.reduce((m, x) => (Math.abs(x - want) < Math.abs(m - want) ? x : m), Infinity);
          return V.mul(dd, t);
        });
        if (pts3.some((p) => !p)) continue;
        if (!pts3.every((p) => Geo.envInside(env, p, 0) && V.dist(p, S) >= keep * (1 - 1e-9))) continue;
        return { P, pts3 };
      }
      return null;
    }
    let fail = 0;
    for (const { c, aim, flat } of allPairs) {
      const b = buildOne(c, aim, !!flat);
      if (!b) { fail++; continue; }
      surfaces.push({ type: 'facet', id: 'A' + surfaces.length, group: 'A', P: b.P, S0: S.slice(),
        Z: V.add(b.P, V.mul(RF.FarField.dirOf(aim.h, aim.v, 'A'), L)), flat: !!flat, di: flat ? null : 1e308,
        clip: { kind: 'poly', pts3: b.pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
        info: { aimH: aim.h, aimV: aim.v, kind: aim.kind } });
    }
    const notes = ['facets placed ' + surfaces.length + '/' + budget + ' (failed ' + fail + ')',
      'side ' + sideCand.length + ' top ' + topCand.length + ', sign ' + allPairs.filter((p) => p.aim.kind === 'sign').length];
    return { surfaces, notes };
  }

  RF.Solvers.register({
    id: 'facets-hl-v4', name: 'Faceted low beam v4', version: '0.4', modes: ['paint'],
    settings: [], solve,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
