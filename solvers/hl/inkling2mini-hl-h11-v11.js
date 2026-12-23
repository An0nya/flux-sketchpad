/* Flux headlamp bench: inkling2mini-hl-h11-v11's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-inkling2mini-hl-h11-v11--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// solver.js — US low beam (FMVSS 108 LB2V) for an H11 halogen in a round sealed-beam housing.
// Mode A (faceted reflector, curved facets) over the spec's working target.
// After generation: every facet's outline is re-checked against the envelope with a safety
// margin (the host hard-fails any outline point outside the envelope, and the app's own
// generator can overshoot by ~1e-4).  Offenders are shrunk about their centroid until the
// outline is comfortably inside; any facet that still cannot fit is dropped (intent → null).
// No clock or random references: the solve is a pure function of the input.
RF.Solvers.register({
  id: 'hl-low-v1',
  name: 'Low-beam v1 (Mode A + envelope margin)',
  version: '0.2',
  modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0, help: 'keep facets at least this far from the source' },
    { key: 'envMargin', label: 'Envelope safety margin (fraction of half-size)', type: 'number', min: 0, max: 0.02, step: 0.001, default: 0.004, help: 'require every outline point to be this far inside the envelope (stronger than the host’s ~1e-4 check)' },
  ],
  solve(input, settings, tools) {
    const scene = { source: input.source, target: input.target, envelope: input.envelope,
      modeA: { paint: input.paint.cells, budget: input.limits.maxFacets, facetType: 'curved', reflectivity: input.limits.reflectivity, minDistance: settings.minDistance } };
    const g = RF.ModeA.generate(scene);
    tools.progress(0.5);
    const report = g.report || {};
    if (report.error || !g.surfaces || !g.surfaces.length) {
      return { surfaces: [], intent: [], notes: ['Mode A failed: ' + (report.error || 'no facets placed')] };
    }
    const env = input.envelope;
    const srcR = RF.Source.boundingRadius(input.source);
    const keep = Math.max(env.keepOut || 0, settings.minDistance || 0, 1.5 * srcR);
    const keepMargin = (env.keepOut || 0) + keep * 0.01 + 0.02;   // keep-out with a small margin
    const emitters = [];
    if (input.sources && input.sources.length) { for (const s of input.sources) if (s && s.pos) emitters.push(s.pos); }
    if (!emitters.length && input.source && input.source.pos) emitters.push(input.source.pos);
    const margin = settings.envMargin !== undefined ? settings.envMargin : 0.004;

    const surfaces = g.surfaces.slice();
    const intent = (g.intent || []).map((it) => Object.assign({}, it, { cells: it.cells.slice() }));
    const notes = [];

    // fast path: compile everything once, flag facets whose outline is already comfortably inside
    let flagged = new Set();
    try {
      const G = RF.Geo.compile(surfaces);
      for (let k = 0; k < G.n; k++) {
        let ok = true;
        for (const poly of RF.Geo.outline(G, k)) {
          for (const p of poly) {
            if (!RF.Geo.envInside(env, p, -margin)) { ok = false; break; }
            if (keep > 0 && emitters.some((S) => RF.V.norm(RF.V.sub(p, S)) < keepMargin)) { ok = false; break; }
          }
          if (!ok) break;
        }
        if (!ok) flagged.add(k);
      }
    } catch (e) {
      for (let k = 0; k < surfaces.length; k++) flagged.add(k);
    }

    const newSurfaces = [], newIntent = [];
    let shrunkN = 0, droppedN = 0;
    for (let i = 0; i < surfaces.length; i++) {
      const f = surfaces[i];
      if (!flagged.has(i)) { newSurfaces.push(f); newIntent.push(intent[i]); continue; }
      if (!f.clip || f.clip.kind !== 'poly') { newSurfaces.push(f); newIntent.push(intent[i]); continue; }
      const kept = shrinkFacet(f, env, emitters, keepMargin, margin);
      if (kept) {
        newSurfaces.push(Object.assign({}, f, { clip: { kind: 'poly', pts3: kept } }));
        newIntent.push(intent[i]);
        shrunkN++;
      } else {
        droppedN++;
        newIntent.push(Object.assign({}, intent[i], { facet: null }));
      }
    }
    const finalSurfaces = newSurfaces.filter(Boolean);
    const dropped = surfaces.length - finalSurfaces.length;
    notes.push('Mode A: ' + finalSurfaces.length + ' facet placed, ' + (g.report.dropped || 0) + ' dropped by the generator, ' + shrunkN + ' shrunk to fit the envelope, ' + dropped + ' dropped by the solver' + (dropped ? ' (intent → null)' : ''));
    if (report.capturedFraction !== undefined) notes.push('captured flux fraction ' + report.capturedFraction.toFixed(3));
    tools.progress(1);
    return { surfaces: finalSurfaces, intent: newIntent, notes };
  },
});

// Shrink one facet's clip polygon toward its own centroid until every outline point is
// inside the envelope (with margin) and matches the keep-out.  Returns the new pts3, or null
// if a tiny facet still cannot fit (→ caller drops it).
function shrinkFacet(facet, env, emitters, keepMargin, margin) {
  const pts = facet.clip.pts3;
  let cx = 0, cy = 0, cz = 0;
  for (const p of pts) { cx += p[0]; cy += p[1]; cz += p[2]; }
  cx /= pts.length; cy /= pts.length; cz /= pts.length;
  const probe = (s) => {
    const cand = pts.map((p) => [cx + (p[0] - cx) * s, cy + (p[1] - cy) * s, cz + (p[2] - cz) * s]);
    const test = Object.assign({}, facet, { clip: { kind: 'poly', pts3: cand } });
    let PG;
    try { PG = RF.Geo.compile([test]); } catch (e) { return null; }
    for (const poly of RF.Geo.outline(PG, 0)) {
      for (const p of poly) {
        if (!RF.Geo.envInside(env, p, -margin)) return null;
        if (emitters && emitters.some((S) => keepMargin > 0 && RF.V.norm(RF.V.sub(p, S)) < keepMargin)) return null;
      }
    }
    return cand;
  };
  if (probe(1)) return pts;
  const tiny = probe(0.05);
  if (!tiny) return null;              // even a tiny facet cannot fit (shouldn't happen)
  let lo = 0.05, hi = 1;               // lo passes, hi fails
  for (let it = 0; it < 20; it++) {
    const mid = (lo + hi) / 2;
    const cand = probe(mid);
    if (cand) lo = mid; else hi = mid;
  }
  return pts.map((p) => [cx + (p[0] - cx) * lo, cy + (p[1] - cy) * lo, cz + (p[2] - cz) * lo]);
}

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
