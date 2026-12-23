/* Flux headlamp bench: gemini35flashlite-hl-v13's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-gemini35flashlite-hl-v13--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — Robust Low-Beam Solver */
(function (root) {
  'use strict';
  const RF = root.RF;

  RF.Solvers.register({
    id: 'hl-solver-robust',
    name: 'Robust Low-Beam Solver',
    version: '1.6',
    modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'facetType', label: 'Facets', type: 'select', options: [{ value: 'flat', label: 'flat' }, { value: 'curved', label: 'curved' }], default: 'flat' },
      { key: 'minOnTarget', label: 'Drop facets landing under', type: 'number', min: 0, max: 1, step: 0.05, default: 0.2, help: 'share of a facet’s caught light that must land' },
    ],
    solve(input, s, tools) {
      const env = input.envelope;
      const S = input.source.pos || [0, 0, 0];
      const C = env && env.center ? env.center : S;

      const modEnv = RF.U.deepCopy(env);
      modEnv.center = S;

      const scene = {
        source: input.source,
        target: input.target,
        envelope: modEnv,
        modeA: {
          paint: input.paint.cells,
          budget: input.limits.maxFacets,
          facetType: s.facetType || 'flat',
          reflectivity: input.limits.reflectivity,
          minDistance: s.minDistance
        }
      };

      const g = RF.ModeA.generate(scene);
      if (!g || !Array.isArray(g.surfaces) || g.surfaces.length === 0) {
        return { surfaces: [], intent: [], notes: ['ModeA generate failed'] };
      }

      const delta = [C[0] - S[0], C[1] - S[1], C[2] - S[2]];
      const surfaces = g.surfaces.map(surf => {
        const surf2 = RF.U.deepCopy(surf);
        if (surf2.P) {
          surf2.P = [surf2.P[0] + delta[0], surf2.P[1] + delta[1], surf2.P[2] + delta[2]];
        }
        if (surf2.clip && surf2.clip.pts3) {
          surf2.clip.pts3 = surf2.clip.pts3.map(p => [p[0] + delta[0], p[1] + delta[1], p[2] + delta[2]]);
        }
        return surf2;
      });

      const keep = Math.max(env.keepOut || 0, s.minDistance || 0, 1.5 * RF.Source.boundingRadius(input.source));

      let validSurfaces = surfaces;
      try {
        const G = RF.Geo.compile(validSurfaces);
        const badIds = new Set();
        for (let k = 0; k < G.n; k++) {
          let outE = false;
          for (const poly of RF.Geo.outline(G, k)) {
            for (const p of poly) {
              if (!RF.Geo.envInside(env, p, -1e-6) || RF.V.dist(p, S) < keep * (1 - 1e-6)) {
                outE = true;
                break;
              }
            }
            if (outE) break;
          }
          if (outE) {
            badIds.add(G.metas[k].id);
          }
        }
        validSurfaces = validSurfaces.filter(f => !badIds.has(f.id));
      } catch (e) {
        validSurfaces = validSurfaces.filter(f => {
          if (!f || !f.clip || !Array.isArray(f.clip.pts3)) return false;
          return f.clip.pts3.every(p => RF.Geo.envInside(env, p, -1e-6) && RF.V.dist(p, S) >= keep * (1 - 1e-6));
        });
      }

      // Feedback pass
      let intent = Array.isArray(g.intent) ? g.intent : [];
      if (validSurfaces.length > 0 && tools && typeof tools.trace === 'function') {
        try {
          const t = tools.trace(validSurfaces, { rays: 20000, attribution: true });
          const perRay = input.source.power / 20000, caught = {};
          for (const f of validSurfaces) {
            caught[f.id] = (f.info && f.info.flux || 0) * input.source.power * input.limits.reflectivity;
          }
          const keepIds = new Set(validSurfaces.filter(f => !(caught[f.id] > 5 * perRay) || (t.perFacet[f.id] || 0) >= (s.minOnTarget || 0.2) * caught[f.id]).map(f => f.id));
          validSurfaces = validSurfaces.filter(f => keepIds.has(f.id));
          intent = intent.map(it => {
            if (it && it.facet && !keepIds.has(it.facet)) {
              return { facet: null, cells: it.cells };
            }
            return it;
          });
        } catch (e) {
          // ignore trace error if any
        }
      }

      const validIds = new Set(validSurfaces.map(f => f.id));
      intent = intent.map(it => {
        if (it && it.facet && !validIds.has(it.facet)) {
          return { facet: null, cells: it.cells };
        }
        return it;
      });

      return {
        surfaces: validSurfaces,
        intent,
        notes: (g.report && g.report.warnings || []).concat(['Generated and filtered ' + validSurfaces.length + ' compliant facets.']),
        extras: g.report || {}
      };
    }
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
