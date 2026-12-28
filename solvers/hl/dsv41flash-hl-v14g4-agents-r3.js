/* Flux headlamp bench: dsv41flash-hl-v14g4-agents-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-hl-v14g4-agents-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// Low-beam solver: analytic desired intensity painted on the far field, ModeA tiles it into a reflector.
RF.Solvers.register({
  id: 'hl-paint', name: 'HL analytic paint', version: '0.2', modes: ['paint'],
  settings: [
    { key: 'facetDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'solveAt', label: 'ModeA aim distance (mm)', type: 'number', min: 100, step: 100, default: 2000 },
    { key: 'shrink', label: 'Envelope inset (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'facetType', label: 'facet type', type: 'select', options: ['curved','flat'], default: 'curved' },
    { key: 'ftype', label: 'Facet type', type: 'select', options: ['curved','flat'], default: 'curved' },
    { key: 'manual', label: 'Manual spot map (1=on)', type: 'number', min: 0, max: 1, step: 1, default: 1 },
    { key: 'sigmaSpot', label: 'Spot sigma (deg)', type: 'number', min: 0.2, step: 0.05, default: 0.5 },
    { key: 'rmax', label: 'Push facets to envelope (1=on)', type: 'number', min: 0, max: 1, step: 1, default: 1 },
    { key: 'zoneSigma', label: 'Max zone sigma (deg, 0=off)', type: 'number', min: 0, step: 0.1, default: 0 },
    { key: 'useFacets', label: 'Facets to use', type: 'number', min: 4, step: 1, default: 100 },
    { key: 'peak', label: 'Hotspot weight', type: 'number', min: 100, step: 100, default: 16000 },
    { key: 'wide', label: 'Wide-beam weight', type: 'number', min: 0, step: 100, default: 4000 },
    { key: 'wideH', label: 'Wide lobe |H| (deg)', type: 'number', min: 0, step: 0.5, default: 11 },
    { key: 'hotH', label: 'Hotspot H (deg)', type: 'number', step: 0.1, default: 2.0 },
    { key: 'hotV', label: 'Hotspot V (deg)', type: 'number', step: 0.1, default: -1.4 },
    { key: 'halo', label: 'Halo weight above H', type: 'number', min: 0, step: 50, default: 900 },
    { key: 'haloV', label: 'Halo V (deg)', type: 'number', step: 0.1, default: 1.5 },
    { key: 'haloSig', label: 'Halo V sigma (deg)', type: 'number', min: 0.5, step: 0.1, default: 2.5 },
    { key: 'haloLeft', label: 'Halo left factor', type: 'number', min: 0, max: 1, step: 0.05, default: 0.3 },
    { key: 'ped', label: 'Above-cutoff sign floor (cd)', type: 'number', min: 0, step: 10, default: 250 },
    { key: 'sigV', label: 'Hotspot vertical sigma (deg)', type: 'number', min: 0.3, step: 0.05, default: 1.1 },
    { key: 'cutR', label: 'Right cut-off (deg)', type: 'number', min: -1, max: 1, step: 0.05, default: 0.1 },
    { key: 'cutL', label: 'Left cut-off (deg)', type: 'number', min: -1, max: 1, step: 0.05, default: -0.4 },
  ],
  solve(input, s, tools) {
    const DEG = 180 / Math.PI, res = input.paint.res || 100, d = input.target.distance;
    const half = input.target.size / 2, cell = input.target.size / res;
    const paint = new Float64Array(res * res);
    const sig = (x) => 1 / (1 + Math.exp(-x));
    const cl = (x, a, b) => Math.max(a, Math.min(b, x));
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const u = -half + (i + 0.5) * cell, v = -half + (j + 0.5) * cell;
      const h = Math.atan2(u, d) * DEG, vv = Math.atan2(v, d) * DEG;
      if (Math.abs(h) > 25 || vv > 7 || vv < -14) continue;
      // VOL-shaped cut-off: left low, right a little higher
      const vc = s.cutL + (s.cutR - s.cutL) * sig(h / 0.55);
      const w = 0.18;
      const mask = 1 / (1 + Math.exp((vv - vc) / w));
      const left = h < 0 ? 0.78 : 1;                       // the right-hand side carries the hotspot
      const main = s.peak * left * Math.exp(-((h - 2) ** 2) / (2 * 5 * 5) - ((vv - s.hotV) ** 2) / (2 * s.sigV * s.sigV));
      const wide = s.wide * Math.exp(-((Math.abs(h) - s.wideH) ** 2) / (2 * 6 * 6) - ((vv + 2.5) ** 2) / (2 * 1.8 * 1.8));
      const ped = s.ped * Math.exp(-((vv - 2.5) ** 2) / (2 * 2.5 * 2.5)) * Math.exp(-(h * h) / (2 * 14 * 14));
      paint[j * res + i] = mask * (main + wide) + ped;
    }
    const env = RF.U.deepCopy(input.envelope);
    if (env.half) env.half = env.half.map((x) => x - s.shrink);
    const target = RF.U.deepCopy(input.target);
    if (target.distance) { const k = s.solveAt / target.distance; target.distance = s.solveAt; target.size *= k; }
    const scene = { source: input.source, target, envelope: env,
      modeA: { paint, budget: Math.min(input.limits.maxFacets, Math.max(4, Math.round(s.useFacets))), facetType: s.ftype, reflectivity: input.limits.reflectivity, minDistance: s.facetDistance } };
    let g;
    if (s.manual > 0) {
      const p = RF.ModeA.plan(scene);
      if (p.error) g = RF.ModeA.build(p); else {
        const D2R = Math.PI / 180, dd = target.distance, keep = Math.max(env.keepOut || 0, scene.modeA.minDistance || 0);
        const dirs = p.items.map((it, k) => {
          const iv = RF.Geo.envInterval(env, p.S, it.dir);
          const t = Math.min(iv[1] - 1.0, s.rmax > 0 ? iv[1] - 1.0 : Math.max(it.rc, keep));
          return { k, w: it.w, t };
        }).filter((q) => q.w > 0 && q.t > keep);
        // deterministic low-discrepancy sample of the desired intensity
        const I = (h, vv) => {
          const vc = s.cutL + (s.cutR - s.cutL) * sig(h / 0.55);
          const mask = 1 / (1 + Math.exp((vv - vc) / 0.18));
          const left = h < 0 ? 0.78 : 1;
          const dv = vv - s.hotV, sv = dv > 0 ? s.sigV * 0.55 : s.sigV;
          const main = s.peak * left * Math.exp(-((h - s.hotH) ** 2) / (2 * 5 * 5) - (dv * dv) / (2 * sv * sv));
          const wide = s.wide * Math.exp(-((Math.abs(h) - s.wideH) ** 2) / (2 * 6 * 6) - ((vv + 2.5) ** 2) / (2 * 1.8 * 1.8));
          const ped = s.ped * Math.exp(-((vv - 2.5) ** 2) / (2 * 2.5 * 2.5)) * Math.exp(-(h * h) / (2 * 14 * 14));
          return mask * (main + wide) + ped;
        };
        const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
        const N = dirs.length;
        const sign = [[-8, 1.5, 500, 2.5, 0.02], [8, 1.5, 500, 2.5, 0.02], [-4, 1.5, 600, 2.5, 0.02], [4, 1.5, 600, 2.5, 0.02], [0, 1.5, 600, 2.5, 0.02], [-8, 3.5, 250, 1.0, 0.5], [8, 3.5, 250, 1.0, 0.5], [1.3, -1.2, 50000, 0.45, 1.0], [0, -1.2, 50000, 0.5, 1.0], [-3.5, -0.9, 2000, 1.2, 0.2], [2, 1.5, 600, 2.5, 0.0005], [1.5, 1.5, 500, 0.5, 0.04], [8, 4, 500, 0.8, 0.02], [-8, 4, 500, 0.8, 0.02]];
        const nSign = Math.min(sign.length, Math.max(0, N - 20)), nRoad = N - nSign;
        const spots = [], Imax = s.peak + s.wide * 1.2 + s.ped;
        for (let m = 1; spots.length < nRoad && m < 200000; m++) {
          const h = -21 + 42 * halton(m, 2), vv = -8 + 9 * halton(m, 3), ii = I(h, vv);
          if (vv > s.cutL + (s.cutR - s.cutL) * sig(h / 0.55) - 2.0) continue;
          if (ii / Imax > halton(m, 5)) {
            const st = Math.min(1.8, s.sigmaSpot * Math.sqrt(Imax / Math.max(ii, 1)));
            spots.push([h, vv, ii, st]);
          }
        }
        while (spots.length < nRoad) spots.push([0, -2, 1, s.sigmaSpot, 1]);
        for (let i = 0; i < nSign; i++) spots.push(sign[i % sign.length].slice());
        const sigT0 = dd * Math.tan(s.sigmaSpot * D2R);
        dirs.sort((a, b) => b.w - a.w || a.k - b.k);
        spots.sort((a, b) => b[2] - a[2]);
        p.items.forEach((it, k) => { p.zones[k] = { empty: true, cells: [], W: 0 }; });
        dirs.forEach((q, i) => {
          const sp = spots[i % spots.length], h = sp[0], vv = sp[1], aim = [dd * Math.tan(h * D2R), dd * Math.tan(vv * D2R)];
          const st = dd * Math.tan((sp[3] || s.sigmaSpot) * D2R);
          p.items[q.k].rc = q.t;
          p.zones[q.k] = { empty: false, cells: [], W: q.w, centroid: aim, aim, cov: [st * st, 0, st * st], sigma: st, dim: sp[4] || 1 };
        });
        g = RF.ModeA.build(p);
        for (const f of g.surfaces) { const z = p.zones[f.info.zone]; if (z && z.dim != null) f.optics = Object.assign({}, f.optics, { reflectivity: z.dim }); }
      }
    } else if (s.rmax > 0) {
      const p = RF.ModeA.plan(scene);
      if (p.error) g = RF.ModeA.build(p); else {
        const keep = Math.max(env.keepOut || 0, scene.modeA.minDistance || 0);
        p.items.forEach((it, k) => {
          const iv = RF.Geo.envInterval(env, p.S, it.dir);
          const t = iv[1] - 1.0;
          if (!(t > keep)) { p.zones[k] = { empty: true, cells: [], W: 0 }; it.w = 0; return; }
          it.rc = t;
        });
        if (s.zoneSigma > 0) for (const z of p.zones) if (z && !z.empty) z.sigma = Math.min(z.sigma, s.zoneSigma * Math.PI / 180);
        g = RF.ModeA.build(p);
      }
    } else g = RF.ModeA.generate(scene);
    // drop any facet whose actual outline is not inside the envelope / outside the bulb clearance
    try {
      const G = RF.Geo.compile(g.surfaces), keep0 = env.keepOut || 0, S0 = scene.source.pos;
      const ok = new Set();
      for (let k = 0; k < G.n; k++) {
        let good = true;
        for (const poly of RF.Geo.outline(G, k)) for (const q of poly)
          if (!RF.Geo.envInside(env, q, 1e-6 * Math.max.apply(null, env.half)) || RF.V.dist(q, S0) < keep0 * (1 - 1e-6)) good = false;
        if (good) ok.add(G.metas[k].id);
      }
      const keepSurf = g.surfaces.filter((f) => ok.has(f.id));
      if (keepSurf.length < g.surfaces.length) g = Object.assign({}, g, { surfaces: keepSurf });
    } catch (e) { /* let the host report it */ }
    return { surfaces: g.surfaces, intent: g.intent, notes: [JSON.stringify(g.report && { err: g.report.error, captured: g.report.capturedFraction, warn: g.report.warnings })] };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
