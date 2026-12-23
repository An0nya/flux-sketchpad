/* Flux headlamp bench: inkling2mini-hl-h11-v11-low's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-inkling2mini-hl-h11-v11-low--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// low-beam solver: spoke generation (curved facets) + envelope repair.
// ModeA.generate clips facets with corner points only, but the judge tests the compiled outline
// (curved rim lifted by sag), so a few facets slip out. Repair: shrink the offending clip poly
// about its centroid until the judge's own check (compile + outline + envInside) passes.
RF.Solvers.register({
  id: 'hl-solver', name: 'H11 low beam solver', version: '0.2', modes: ['paint'],
  settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
  solve(input, s, tools) {
    const scene = { source: input.source, target: input.target, envelope: input.envelope,
      modeA: { paint: input.paint.cells, budget: input.limits.maxFacets, facetType: 'curved', reflectivity: input.limits.reflectivity, minDistance: s.minDistance } };
    const g = RF.ModeA.generate(scene);
    const surfaces = g.surfaces.map((x) => JSON.parse(JSON.stringify(x)));

    const env = input.envelope;
    const tol = 1e-6 * Math.max(...env.half);
    function violations() {
      const G = RF.Geo.compile(surfaces);
      const bad = [];
      for (let k = 0; k < G.n; k++) {
        let out = false;
        for (const poly of RF.Geo.outline(G, k)) {
          for (const p of poly) if (!RF.Geo.envInside(env, p, tol)) { out = true; break; }
          if (out) break;
        }
        if (out) bad.push(G.metas[k].id);
      }
      return bad;
    }
    function shrinkPoly(pts, f) {
      const inner = pts.slice(0, -1);
      let cx = 0, cy = 0, cz = 0;
      for (const p of inner) { cx += p[0]; cy += p[1]; cz += p[2]; }
      cx /= inner.length; cy /= inner.length; cz /= inner.length;
      const out = inner.map((p) => [cx + (p[0] - cx) * f, cy + (p[1] - cy) * f, cz + (p[2] - cz) * f]);
      out.push(out[0].slice());
      return out;
    }

    let repairs = 0;
    for (let it = 0; it < 30; it++) {
      const bad = violations();
      if (!bad.length) break;
      for (const id of bad) {
        const s = surfaces.find((x) => x.id === id);
        if (!s || !s.clip || !s.clip.pts3) continue;
        const orig = s.clip.pts3;
        for (let f = 0.9; f > 0.05; f *= 0.9) {
          s.clip.pts3 = shrinkPoly(orig, f);
          if (!violations().includes(id)) { repairs++; break; }
          s.clip.pts3 = orig;
        }
      }
    }
    return { surfaces, intent: g.intent, notes: (g.report.warnings || []).concat(repairs ? ['shrunk ' + repairs + ' facet(s) into the envelope'] : []) };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
