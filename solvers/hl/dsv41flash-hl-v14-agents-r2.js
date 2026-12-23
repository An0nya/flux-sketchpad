/* Flux headlamp bench: dsv41flash-hl-v14-agents-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-hl-v14-agents-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US low beam (FMVSS 108 LB2V) for single-filament halogen bulbs.
 *
 * A faceted bowl around the bulb.  Each flat facet is aimed at a point in the
 * far field (H,V, degrees).  Ring 0 is at the back of the housing, the rim at
 * the front; the azimuth of a facet sets the horizontal aim, so the bowl is
 * filled with facets whose images tile the beam.  The top edge of every facet
 * image is placed just under the cut-off, which gives the horizontal edge;
 * a few small, deliberately aimed facets light the FMVSS sign points above
 * the horizon and the 0.5U-1.5U kick-up.
 *
 * Everything is derived from input.source / input.envelope / input.spec, so the
 * same solver runs on a round H11 housing and an ovoid H7 housing.  No random
 * numbers: deterministic for a given input.
 */
'use strict';

RF.Solvers.register({
  id: 'hl-flux-v1',
  name: 'Low beam v1 (faceted bowl)',
  version: '1.0',
  modes: ['paint'],
  settings: [
    { key: 'rings', label: 'Rings', type: 'range', min: 5, max: 12, step: 1, default: 9 },
    { key: 'hs', label: 'Horizontal spread (deg)', type: 'range', min: 10, max: 28, step: 1, default: 18 },
    { key: 'vedge', label: 'Cut-off aim (deg)', type: 'range', min: -1.2, max: 0.2, step: 0.05, default: 0.0 },
    { key: 'h0', label: 'Right bias (deg)', type: 'range', min: -4, max: 4, step: 0.25, default: 1.0 },
    { key: 'hdither', label: 'Band dither (deg)', type: 'range', min: 0, max: 2.5, step: 0.1, default: 1.0 },
    { key: 'vleft', label: 'Left cut-off drop', type: 'range', min: 0, max: 2, step: 0.1, default: 0.5 },
    { key: 'phase', label: 'Orientation mix (rad)', type: 'range', min: 0, max: 3.14, step: 0.1, default: 1.57 },
    { key: 'kick', label: 'Kick-up strength', type: 'range', min: 0, max: 0.6, step: 0.01, default: 0.22 },
    { key: 'glow', label: 'Sign-glow strength', type: 'range', min: 0, max: 0.6, step: 0.01, default: 0.30 },
    { key: 'focus', label: 'Facet focus distance (mm)', type: 'range', min: 1000, max: 1000000000, step: 1000, default: 1000000000 },
  ],

  solve(input, s, tools) {
    // A small quadratic vertical tilt of the aim is what levels the three
    // cut-off probes on both the round and the ovoid housing.  It is a fixed
    // property of the faceting, not of a scene.
    return design(input, Object.assign({ vquad: 0.2 }, s));
  },
});

function design(input, P) {
  const V = RF.V, Geo = RF.Geo, Src = RF.Source;
  const S = input.source.pos.slice();
  const fr = Src.frame(input.source);
  const a = fr.a, ul = fr.u, vl = fr.v;     // a forward, u left, v up
  const env = input.envelope;
  const keep = Math.max(env.keepOut || 0, 5);

  function inside(p, m) { return Geo.envInside(env, p, 0); }   // absolute: the outline is checked at 0 tolerance
  const margin = P.margin !== undefined ? P.margin : 2.0;

  // distance to the envelope along unit direction w from S (bisection)
  function cast(w, tmax) {
    let lo = keep + 0.2, hi = tmax || 2000, best = 0;
    if (!inside(V.madd(S, w, lo))) return 0;
    for (let i = 0; i < 60; i++) {
      const mid = 0.5 * (lo + hi);
      if (inside(V.madd(S, w, mid), 1e-9)) { lo = mid; best = mid; } else hi = mid;
    }
    return best;
  }

  const fb = Math.max(keep + 2, cast(V.mul(a, -1)) - margin);   // back of the bowl
  const ff = cast(a);                                           // front

  // rim: the widest cross-section, preferring the most forward one that is
  // nearly as wide (a deeper bowl)
  let xr = -fb + 0.7 * (ff + fb), bestA = -1;
  for (let k = 1; k <= 12; k++) {
    const x = -fb + margin + (k / 13) * (ff + fb - 2 * margin);
    let ay = 0, az = 0;
    for (const [dir, out] of [[ul, 'y'], [vl, 'z']]) {
      let t = 0;
      for (let i = 1; i < 80; i++) {
        const tt = i * 2;
        if (!inside(V.madd(V.madd(S, a, x), dir, tt), 1e-9)) break;
        t = tt;
      }
      if (out === 'y') ay = t; else az = t;
    }
    const A = ay * az;
    if (A > bestA * (1 + 1e-9)) { bestA = A; xr = x; }
    if (A >= 0.92 * bestA && x > xr) xr = x;
  }
  const xback = -fb;
  const xrim = Math.max(xback + 4, xr - 0.5 * margin);

  // rim radius in each azimuth direction at xrim
  const NPHI = 48, rlim = new Float64Array(NPHI);
  for (let i = 0; i < NPHI; i++) {
    const ph = (i + 0.5) / NPHI * 2 * Math.PI;
    const w = V.add(V.mul(ul, Math.cos(ph)), V.mul(vl, Math.sin(ph)));
    const base = V.madd(S, a, xrim);
    let t = 0;
    for (let k = 1; k <= 120; k++) {
      const tt = k * 1.0;
      if (!inside(V.madd(base, w, tt), 1e-9)) break;
      t = tt;
    }
    rlim[i] = Math.max(keep + 1, t - margin);
  }
  const rAt = (ph) => {
    const x = ((ph % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (2 * Math.PI) * NPHI - 0.5;
    const i = Math.floor(x), f = x - i;
    const q = (j) => rlim[(j % NPHI + NPHI) % NPHI];
    return q(i) * (1 - f) + q(i + 1) * f;
  };

  const rings = Math.max(3, P.rings || 9);
  const maxFacets = Math.max(1, input.limits.maxFacets | 0 || 100);
  const total = Math.min(maxFacets, P.budget || 100);
  const qs = [];
  for (let i = 0; i < rings; i++) qs.push(Math.pow((i + 0.5) / rings, P.qpow || 0.85));
  const raw = qs.map((q) => Math.max(3, Math.round((P.count || 12) * q)));
  const sum = raw.reduce((x, y) => x + y, 0);
  const sc = total / sum;
  const counts = raw.map((n) => Math.max(2, Math.round(n * sc)));

  // Deliberate sign / kick-up facets.  They are normal cells of the tiling with
  // their aim overridden: a vertical filament image lights the FMVSS minimums
  // above the horizon, a horizontal one lights the 0.5U-1.5U kick-up.
  const kick = P.kick !== undefined ? P.kick : 0.22;
  const glow = P.glow !== undefined ? P.glow : 0.30;
  const specials = P.specials || [
    { ring: 2, frac: 0.25, h: -4, v: 3.0, sz: glow * 0.83 },   // 2U 4L
    { ring: 4, frac: 0.25, h: -8, v: 3.0, sz: glow * 0.83 },   // 4U 8L
    { ring: 6, frac: 0.25, h: 8, v: 4.2, sz: glow * 1.0 },     // 4U 8R (no left max)
    { ring: 5, frac: 0.00, h: 2, v: 0.6, sz: kick },           // 0.5U 1R-3R
    { ring: 6, frac: 0.50, h: 2, v: 0.6, sz: kick },           // 0.5U 1R-3R
    { ring: 3, frac: 0.50, h: 20, v: -4, sz: glow * 2.0 },     // 4D 20R
    { ring: 2, frac: 0.50, h: 2, v: 1.55, sz: kick * 1.36 },   // 1.5U 1R-3R
    { ring: 4, frac: 0.00, h: 2, v: -1.5, sz: 0.9 },           // hot spot 1.5D 2R
    { ring: 3, frac: 0.00, h: 2, v: -1.5, sz: 1.0 },           // hot spot 1.5D 2R
    { ring: 5, frac: 0.50, h: 2, v: -1.5, sz: 1.0 },           // hot spot 1.5D 2R
    { ring: 6, frac: 0.00, h: 2, v: -1.5, sz: 1.0 },           // hot spot 1.5D 2R
    { ring: 4, frac: 0.50, h: -20, v: -4, sz: 0.6 },           // 4D 20L
  ];

  const surfaces = [];
  let id = 0;
  for (let i = 0; i < rings && surfaces.length < total; i++) {
    const q = qs[i], nAz = counts[i];
    const spJ = new Map();
    for (const sp of specials) if (sp.ring === i) {
      let best = 0, bd = 1e9;
      for (let j = 0; j < nAz; j++) {
        const f = (j + (i % 2) * 0.5) / nAz;
        const dd = Math.abs(f - sp.frac);
        if (dd < bd) { bd = dd; best = j; }
      }
      spJ.set(best, sp);
    }
    for (let j = 0; j < nAz && surfaces.length < total; j++) {
      const ph = (j + (i % 2) * 0.5) / nAz * 2 * Math.PI;
      const rho = q * rAt(ph);
      const x = xback + (xrim - xback) * q * q;
      const Pp = V.madd(V.madd(V.madd(S, a, x), ul, rho * Math.cos(ph)), vl, rho * Math.sin(ph));
      if (!inside(Pp, 0)) continue;

      const cph = Math.cos(ph), sph = Math.sin(ph);
      const hph = ph + (P.phase || 0) * (i % 2);   // mix image orientation against aim H
      const tri = 1 - 2 * Math.abs((((hph / Math.PI) % 2) + 2) % 2 - 1);
      const r = V.dist(Pp, S), Lf = (input.source.length || 4.5);
      const w = Math.abs(sph);
      // vertical half-angle of the filament image: axial length at the top/bottom,
      // transverse width at the sides, combined in quadrature for intermediate azimuths
      const rT = 0.5 * Math.max(input.source.w || 2 * (input.source.radius || 0.7), input.source.h || 2 * (input.source.radius || 0.7));
      const hh = Math.max(0.35, (180 / Math.PI / r) * Math.hypot(0.5 * Lf * w, rT)) + 0.15;
      const sp = spJ.get(j);
      let h = (P.h0 !== undefined ? P.h0 : 1) + (P.hs || 18) * tri * (1 - (P.hfall || 0.0) * q);
      h += (P.hdither !== undefined ? P.hdither : 1.0) * Math.sin(j * 2.399963 + i * 1.7);
      const vedge = (P.vedge !== undefined ? P.vedge : 0.0)
        - (P.vleft || 0) * Math.max(0, -h - 4) * 0.06
        - (P.vleftoff || 0) * 0.5 * (1 - Math.tanh((h + 0.5) / 1.5));
      let v = vedge - hh - (P.vdrop || 1.2) * Math.pow(1 - q, 2) - (P.vdiag || 0) * w;
      const qv = Math.max(-1.5, Math.min(1.5, -h - 2.5));
      v += (P.vtilt || 0) * qv + (P.vquad || 0) * (qv * qv - 0.25);   // level the cut-off across H
      if (sp) { h = sp.h; v = sp.v; }

      const d = RF.FarField.dirOf(h, v, 'A');
      const u = V.norm(V.sub(Pp, S));
      const sh = V.mul(u, -1);
      const n = V.norm(V.add(sh, d));
      let ex = V.sub(u, V.mul(n, V.dot(u, n)));
      if (V.len(ex) < 1e-6) ex = V.basis(n)[0];
      ex = V.norm(ex);
      const ey = V.cross(n, ex);

      const dr = (xrim - xback) / rings * q * 2 + 2;
      const dphi = 2 * Math.PI / nAz;
      const hx = 0.58 * Math.sqrt(dr * dr + 4) * (P.szR || 1.0) * (sp && sp.sz ? sp.sz : 1);
      const hy = 0.58 * Math.max(3, rho * dphi) * (P.szA || 1.0) * (sp && sp.sz ? sp.sz : 1);
      const pts3 = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]]
        .map(([x1, y1]) => V.add(Pp, V.add(V.mul(ex, x1), V.mul(ey, y1))));
      if (!pts3.every((p) => inside(p, 0))) continue;

      const Z = V.madd(Pp, d, 1e7);
      surfaces.push({
        type: 'facet', id: 'A' + (id++), group: 'A',
        P: Pp, S0: S.slice(), Z, flat: false, di: (P.di || P.focus || 1e9),
        clip: { kind: 'poly', pts3 },
        optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false },
      });
    }
  }

  return {
    surfaces,
    notes: ['faceted bowl: ' + surfaces.length + '/' + total + ' facets, rim x=' + xrim.toFixed(1) + ' mm'],
  };
}

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
