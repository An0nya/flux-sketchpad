/* Flux headlamp bench: inkling2mini-hl-h11-v11-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-inkling2mini-hl-h11-v11-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// baseline: spoke solver in spec mode (mirrors the built-in default)
RF.Solvers.register({
  id: 'hl-solver', name: 'H11 low beam (baseline)', version: '0.1', modes: ['paint'],
  settings: [
    { key: 'facetType', label: 'Facets', type: 'select', options: [{ value: 'curved', label: 'curved' }, { value: 'flat', label: 'flat' }], default: 'curved' },
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
  ],
  solve(input, s, tools) {
    const scene = { source: input.source, target: input.target, envelope: input.envelope,
      modeA: { paint: input.paint.cells, budget: input.limits.maxFacets, facetType: s.facetType, reflectivity: input.limits.reflectivity, minDistance: s.minDistance } };
    const g = RF.ModeA.generate(scene);
    const fixed = (input.fixed || []).map(x => Object.assign({}, x, { id: 'fx-' + x.id }));
    return { surfaces: g.surfaces, intent: [], notes: ['baseline spoke, ' + g.surfaces.length + ' facets'] };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
