/* Flux headlamp bench: dsv41flash-hl-v14-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-hl-v14-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// Low-beam headlamp solver for single-filament halogen bulbs (FMVSS 108 LB2V).
// Base geometry: RF.ModeA spoke/curve carving (envelope-aware), with our own beam aims.
RF.Solvers.register({
  id: 'hl-lowbeam', name: 'Halogen low beam', version: '0.4', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'shrink', label: 'Envelope margin (mm)', type: 'number', min: 0, max: 12, step: 0.5, default: 3 },
  ],
  solve(input, s, tools) {
    const D2R = Math.PI / 180;
    const env = input.envelope, sh = s.shrink;
    const env2 = Object.assign({}, env, { half: env.half.map((h) => Math.max(1, h - sh)) });
    // synthetic design plane at 10 m: same angles, but lets reflector curves start close to the bulb
    const D10 = 10000, halfAng = 26; // degrees
    const target = Object.assign({}, input.target, { distance: D10, size: 2 * D10 * Math.tan(halfAng * D2R), res: 100, linked: true });
    const res = 100, paint = new Float64Array(res * res).fill(1);
    const scene = { source: input.source, target, envelope: env2,
      modeA: { paint, budget: input.limits.maxFacets, facetType: 'curved', reflectivity: input.limits.reflectivity, minDistance: s.minDistance } };
    const p = RF.ModeA.plan(scene);
    if (p.error) return { surfaces: [], notes: [p.error] };
    // build the facets focused at the far field (collimated), not on the 10 m design plane
    const DF = 2e6, R2D = 180 / Math.PI;
    const T = RF.Engine.designFrame({ distance: DF, size: 2 * DF * Math.tan(26 * D2R), res: 100, tiltX: 0, tiltY: 0, linked: true });
    p.T = T;
    const S = p.S;
    // ---- desired beam: lobes in (h, v) degrees; weight = target intensity x solid angle on a grid
    const mkzone = (it, h, v, sigDeg) => {
      const d = RF.FarField.dirOf(h, v, 'A');
      const Z = [S[0] + d[0] * (DF / d[0]), S[1] + d[1] * (DF / d[0]), S[2] + d[2] * (DF / d[0])];
      const uv = RF.Engine.worldToTargetUV(T, Z);
      return { cells: [], W: it.w, centroid: uv, aim: uv, cov: [0, 0, 0], sigma: sigDeg * DF * D2R };
    };
    const items = p.items.slice().sort((a, b) => a.spoke - b.spoke || a.tc - b.tc);
    // ---- pass 1: every facet maximally sharp, all aimed down: learn each facet's image blur
    p.zones = p.items.map((it) => mkzone(it, 0, -1.0, 0.01));
    p.intent = p.items.map(() => ({ facet: null, cells: [] }));
    const g0 = RF.ModeA.build(p);
    const blur = new Map();   // item -> min image sigma (deg)
    for (const f of g0.surfaces) { const it = p.items[+f.id.slice(1)]; if (it) blur.set(it, f.info.minSigma / DF * R2D); }
    for (const it of items) if (!blur.has(it)) blur.set(it, 1.2);
    const ap = new Map(items.map((it) => [it, Math.max(1e-9, (it.tb - it.ta) * (it.pb - it.pa) * Math.sin(it.tc))]));
    const sharp = items.slice().sort((a, b) => (blur.get(a) * Math.sqrt(ap.get(a))) - (blur.get(b) * Math.sqrt(ap.get(b))));
    const role = new Map();
    // upper band: deliberately defocused (2 deg), low intensity, above-cutoff minima
    // top edge (just below the cut-off) and hot spot, on the sharpest facets
    const keyRank = [
      [0, 1.3, -0.80], [1, 3.1, -1.25], [2, 4.2, -1.30],
      [3, 2.0, -1.55], [4, 0.5, -1.55], [5, 0.0, -0.95],
      [9, -1.5, -2.6], [11, -2.5, -2.6], [13, -3.5, -2.6],
    ];
    for (const [rank, h, v] of keyRank) { const it = sharp[Math.min(rank, sharp.length - 1)]; if (it) role.set(it, { h, v, sig: rank >= 6 ? 0.35 : 0.01, kind: 'key' }); }
    const upper = [[2.0, 0.5, 3.1], [3.0, 0.5, 3.4], [2.3, 1.7, 3.8], [8, 4, 2.8], [-6, 3.5, 3.4]];
    const free = items.filter((it) => !role.has(it));
    for (let k = 0; k < Math.min(upper.length, Math.floor(items.length / 5)); k++) { const it = free[free.length - 1 - k]; if (it) role.set(it, { h: upper[k][0], v: upper[k][1], sig: upper[k][2], kind: 'upper' }); }
    // main fan: everything else, quantiles of the below-cut-off target
    const rest = items.filter((it) => !role.has(it));
    const lobes = [
      { h: 0.0, v: -3.9, sh: 12.0, sv: 1.1, a: 1.00 },
      { h: 1.5, v: -3.1, sh: 2.5, sv: 0.8, a: 0.80 },
      { h: 0.0, v: -4.2, sh: 8.0, sv: 0.8, a: 0.45 },
      { h: 13.0, v: -3.5, sh: 5.0, sv: 1.1, a: 0.30 },
      { h: -13.0, v: -3.5, sh: 5.0, sv: 1.1, a: 0.30 },
      { h: 20.0, v: -3.8, sh: 2.5, sv: 0.9, a: 0.20 },
      { h: -20.0, v: -3.8, sh: 2.5, sv: 0.9, a: 0.20 },
    ];
    const h0 = -24, h1 = 24, v0 = -6.8, v1 = -3.6, st = 0.25;
    const list = []; let sum = 0;
    for (let v = v0 + st / 2; v < v1; v += st) for (let h = h0 + st / 2; h < h1; h += st) {
      let I = 0;
      for (const L of lobes) I += L.a * Math.exp(-0.5 * ((h - L.h) / L.sh) ** 2 - 0.5 * ((v - L.v) / L.sv) ** 2);
      I *= 0.12 + 0.88 * (1 - Math.exp(-((h - 4) ** 2 + (v + 4) ** 2) / (2 * 2.2 ** 2)));
      const w = I * Math.cos(v * D2R) * st * st;
      if (w > 1e-12) { list.push([h, v, w]); sum += w; }
    }
    let acc = 0; for (const e of list) { acc += e[2]; e[2] = acc / sum; }
    rest.forEach((it, k) => {
      const q = (k + 0.5) / rest.length;
      let lo = 0, hi = list.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (list[m][2] < q) lo = m + 1; else hi = m; }
      role.set(it, { h: list[lo][0], v: list[lo][1], sig: 0.01, kind: 'main' });
    });
    const zones = items.map((it) => { const r = role.get(it); return mkzone(it, r.h, r.v, r.sig); });
    const zmap = new Map(items.map((it, k) => [it, zones[k]]));
    p.zones = p.items.map((it) => zmap.get(it));
    p.intent = p.items.map(() => ({ facet: null, cells: [] }));
    const g = RF.ModeA.build(p);
    tools.progress(1);
    const notes = (g.report && g.report.warnings) || [];
    notes.push('captured ' + Math.round(100 * (p.report.capturedFraction || 0)) + '%, placed ' + g.surfaces.length);
    return { surfaces: g.surfaces, intent: g.intent, notes };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
