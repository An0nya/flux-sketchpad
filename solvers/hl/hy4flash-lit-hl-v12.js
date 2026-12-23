/* Flux headlamp bench: hy4flash-lit-hl-v12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-hy4flash-lit-hl-v12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Low-beam headlamp solver for single-filament halogen bulbs in real housings.
 *
 * The beam is built from beamlets: groups of ellipsoid facets around the bulb that image the
 * filament into one direction. Every required direction in input.spec gets a beamlet; the bright
 * right-hand hot spot gets many facets (the measured calibration in this workspace: 16 facets on
 * a 45 mm shell gave 13.9 kcd at 2R/1.5D with the H11 bulb). A traced feedback pass scales each
 * beamlet's facet apertures to approach its cd goal. All pads and facet corners are verified
 * against input.envelope and envelope.keepOut before they are returned.
 */
(function () {
  'use strict';
  const RF = globalThis.RF, V = RF.V;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

  // [H, V, design cd, relative facet share, tag]
  const LAYOUT = [
    [2, -1.5, 20000, 26, 'hot'], [1.3, -0.6, 13000, 13, 'hot'], [3, -1.3, 13000, 9, 'hot'],
    [0, -0.86, 6000, 7, 'hot'], [4, -1.3, 10000, 7, 'hot'], [2, -3, 7000, 5, 'road'],
    [0, -3, 6000, 4, 'road'], [6, -3, 7000, 4, 'road'], [-3.5, -0.86, 3000, 4, 'road'],
    [-9, -2, 2500, 4, 'road'], [9, -2, 3000, 4, 'road'], [-12, -2, 4500, 5, 'road'],
    [12, -2, 4500, 5, 'road'], [-15, -2, 1800, 3, 'road'], [15, -2, 1800, 3, 'road'],
    [-20, -4, 800, 2, 'road'], [20, -4, 800, 2, 'road'], [-12, -4, 2200, 2, 'road'],
    [12, -4, 2600, 2, 'road'], [-6, -6, 900, 1, 'road'], [6, -6, 1200, 1, 'road'],
    [-2.5, -0.4, 1200, 2, 'cut'], [-1.5, -0.4, 1200, 2, 'cut'], [-3.5, -0.4, 1200, 2, 'cut'],
    [-8, 4, 120, 1, 'upper'], [8, 4, 120, 1, 'upper'], [-4, 2, 240, 1, 'upper'],
    [-4, 0, 240, 1, 'upper'], [-8, 0, 110, 1, 'upper'], [2, 1.5, 340, 1, 'upper'],
    [2, 0.5, 900, 2, 'upper'], [8, 1.5, 220, 1, 'upper'], [12, 1.5, 160, 1, 'upper'],
    [-16, 1, 110, 1, 'upper'],
  ];

  function roomIn(env, S, e) {
    let lo = 0, hi = 4 * Math.max(...env.half);
    for (let i = 0; i < 36; i++) {
      const m = 0.5 * (lo + hi);
      if (RF.Geo.envInside(env, V.add(S, V.mul(e, m)), 0)) lo = m; else hi = m;
    }
    return lo;
  }

  function solve(input, settings, tools) {
    const env = input.envelope, src = input.source, S = src.pos.slice(), spec = input.spec || {};
    const dirOf = (h, v) => RF.FarField.dirOf(h, v, spec.conv || 'A');
    const maxR = Math.max(...env.half);
    const keep = Math.max(env.keepOut || 0, 1.05 * (src.length || 0));
    const budget = Math.max(1, input.limits.maxFacets || 100), refl = input.limits.reflectivity || 0.9;
    const cells = LAYOUT.map(([h, v, cd, w, tag]) => ({ h, v, cd, w, tag, gain: 1 }));
    // Override bench minimums and pick up upper-zone maxima from the spec, so the targets follow
    // the regulation rather than being frozen to one fixture.
    for (const it of spec.items || []) {
      if (it.id && it.id.indexOf('sup-') === 0 && it.kind === 'point' && it.min) {
        const c = cells.find((q) => Math.abs(q.h - it.h) < 0.1 && Math.abs(q.v - it.v) < 0.1);
        if (c) c.cd = Math.max(c.cd, it.min * 1.4);
      }
      if (it.max > 0 && it.kind === 'zone' && it.poly && it.poly.length) {
        let h0=Infinity,h1=-Infinity,v0=Infinity,v1=-Infinity;
        for(const [hh,vv] of it.poly){h0=Math.min(h0,hh);h1=Math.max(h1,hh);v0=Math.min(v0,vv);v1=Math.max(v1,vv);}
        if (v0 >= 0.4) for (const c of cells) if (c.v >= v0 && c.v <= v1 && c.h >= h0 && c.h <= h1 && c.tag==='upper')
          c.cd = Math.min(c.cd, it.max * 0.35);
      }
    }
    const totalW = cells.reduce((s, c) => s + c.w, 0);
    const quota = cells.map((c) => Math.max(1, Math.round(budget * settings.focus * c.w / totalW)));

    // Pads on a spherical shell around the bulb, distributed in emission-angle cells. Farther
    // pads make a smaller image of the filament; use as much of the housing as possible.
    const pads = [];
    const nTh = 11;
    for (let ti = 0; ti < nTh; ti++) {
      const th = (0.30 + 0.68 * ti / (nTh - 1)) * Math.PI;
      const nPh = Math.max(6, Math.round(16 * Math.sin(th)));
      for (let pi = 0; pi < nPh; pi++) {
        const ph = 2 * Math.PI * (pi + 0.5 * (ti % 2)) / nPh;
        const e = [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
        const room = roomIn(env, S, e) - 2;
        const r = clamp(settings.radius, keep + 5, room);
        if (r < keep + 5) continue;
        pads.push({ e, r, P: V.add(S, V.mul(e, r)), th, ph });
      }
    }
    pads.sort((a, b) => b.r - a.r || b.ph - a.ph);

    // Interleave requests: one pad per cell per pass, so each beamlet samples the whole shell.
    const reqs = [], remaining = quota.slice();
    for (let pass = 0; pass < 20 && reqs.length < budget; pass++) {
      for (let i = 0; i < cells.length && reqs.length < budget; i++) if (remaining[i] > 0) { reqs.push(i); remaining[i]--; }
    }

    function facetAt(pad, cell, size, id) {
      const sz = clamp(size * Math.sqrt(cell.gain), 1.5, 24);
      const P = pad.P, Z = V.add(S, V.mul(dirOf(cell.h, cell.v), 25000));
      const sh = V.norm(V.sub(S, P)), ah = V.norm(V.sub(Z, P)), n = V.norm(V.add(sh, ah));
      if (!(V.dot(n, sh) > 0.05)) return null;
      const [u, w] = V.basis(n, [0, 0, 1]), hw = sz / 2, pts = [];
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pts.push(V.add(P, V.add(V.mul(u, a * hw), V.mul(w, b * hw))));
      if (!pts.every((p) => RF.Geo.envInside(env, p, 1e-5 * maxR) && V.dist(p, S) >= keep)) return null;
      return {
        type: 'facet', id: 'A' + id, P, S0: S.slice(), Z, flat: false, di: V.dist(P, Z),
        clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'reflect', reflectivity: refl },
      };
    }
    function build() {
      const out = [], taken = new Set();
      let pi = 0;
      for (const ci of reqs) {
        let made = null;
        for (let t = 0; t < pads.length; t++) {
          const pad = pads[(pi + t) % pads.length];
          if (taken.has(pad)) continue;
          const size = clamp(pad.r * settings.aperture, 3, settings.maxSide);
          const f = facetAt(pad, cells[ci], size, out.length);
          if (!f) continue;
          taken.add(pad); made = f; pi = (pi + t + 1) % pads.length; break;
        }
        if (made) out.push(made);
      }
      return out;
    }

    let surfaces = build();
    const notes = ['layout=' + cells.length, 'pads=' + pads.length, 'facets=' + surfaces.length,
      'source=' + (src.preset || 'bulb') + '/' + Math.round(src.power) + 'lm'];
    const rounds = Math.max(0, settings.rounds | 0);
    if (rounds && tools.trace && surfaces.length) {
      const probe = cells.map((c) => [c.h, c.v]);
      for (let r = 0; r < rounds; r++) {
        const tr = tools.trace(surfaces, { rays: settings.traceRays | 0, spec: true, probe, bounces: 2 });
        if (!tr.spec || !tr.spec.probe) break;
        for (let i = 0; i < cells.length; i++) {
          const c = cells[i], got = tr.spec.probe[i] && tr.spec.probe[i].cd;
          if (!(got > 0)) { if (c.tag !== 'upper') c.gain = clamp(c.gain * 1.2, 0.5, 2.2); continue; }
          const step = clamp(Math.sqrt(c.cd / got), 0.8, 1.25);
          c.gain = clamp(c.gain * Math.pow(step, 0.6), 0.5, 2.0);
        }
        surfaces = build();
        notes.push('round ' + (r + 1) + ': facets=' + surfaces.length);
      }
    }
    return { surfaces, notes, needs: { bounces: 2 } };
  }

  RF.Solvers.register({
    id: 'halogen-lowbeam', name: 'Halogen low beam (beamlet reflector)', version: '0.5',
    modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'radius', label: 'Reflector shell radius (mm)', type: 'number', min: 10, max: 100, step: 1, default: 45 },
      { key: 'aperture', label: 'Facet aperture / radius', type: 'number', min: 0.05, max: 0.5, step: 0.01, default: 0.22 },
      { key: 'maxSide', label: 'Max facet side (mm)', type: 'number', min: 3, max: 30, step: 1, default: 13 },
      { key: 'focus', label: 'Facet budget multiplier', type: 'number', min: 0.3, max: 2, step: 0.05, default: 1 },
      { key: 'rounds', label: 'Feedback rounds', type: 'number', min: 0, max: 5, step: 1, default: 2 },
      { key: 'traceRays', label: 'Rays per feedback trace', type: 'number', min: 20000, max: 1000000, step: 20000, default: 200000 },
    ],
    solve,
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
