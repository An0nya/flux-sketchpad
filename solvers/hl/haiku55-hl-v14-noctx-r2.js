/* Flux headlamp bench: haiku55-hl-v14-noctx-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-haiku55-hl-v14-noctx-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — headlamp low-beam solver (FMVSS 108 LB2V, Spec mode).
 *
 * Approach (v0.4; measured results and the failures are in solvers/NOTES.md):
 *   1. Start from the app's own FMVSS low-beam painting (RF.Spec.seedPaint), with a dim overhead glow
 *      above the cut-off (seedGlow 200 cd) so the 4U 8L / 4U 8R minimums can be reached.
 *   2. Turn that painting into the working paint the paint solver takes (RF.Spec.workingPaint: floors at
 *      minimums, holes at maximums), and build the reflector with RF.ModeA (the app's paint-to-facets
 *      solver; facets are cut from equal-flux direction cells, and the facet budget is the user's).
 *   3. Judge the candidate with the judge's own spec trace (tools.trace(..., { spec: true })), and move the
 *      painting where a row fails: a Gaussian amplitude is added at the row's worst place, up for a
 *      minimum, down for a maximum. Repeat a fixed number of times.
 *   4. Return the best traced candidate (lowest cost: fails and how far off they are), not the last one.
 *   Facets outside the envelope or inside the LED clearance are dropped before returning (a few of
 *   ModeA's facets fall outside a cylinder housing), so the output never breaks the solver rules.
 *   In an ellipsoid housing ModeA places nothing with the real envelope; the fallback gives it the housing's
 *   bounding box and drops the facets outside the ellipsoid, which leaves very few (the H7 scene is nearly dark).
 *   Not done: a shield for the cut-off, facets placed by the solver itself, the bulb-tolerance margins.
 *
 * Deterministic: fixed iteration count, fixed ray count and seed; no clock.
 */
(function () {
  'use strict';
  const SEED_GLOW_CD = 200;      // overhead glow above the cut-off (cd), for the 4U 8L / 4U 8R minimums
  const ITER = 12;               // row-driven repaint rounds (each one traces once at TRACE_RAYS)
  const TRACE_RAYS = 400000;     // guided spec trace per round (the judge's pilot is 312,500)
  const ETA = 0.4;               // step of the row correction (fraction of the way to the target)
  const AMP_MAX = 5;             // a correction may not exceed this many times the painting's full scale

  RF.Solvers.register({
    id: 'hl-solver', name: 'Headlamp low beam (FMVSS LB2V)', version: '0.4', modes: ['paint'], settings: [],
    solve(input, settings, tools) {
      const sc = tools.scene, md = sc.modeD, res = sc.target.res;
      const T = RF.Engine.designFrame(sc.target), c = sc.source.pos;
      const items = input.spec.items;
      // the painting's full scale (cd) is the regulation's largest minimum, as RF.Spec.workingPaint takes it
      const auto = Math.max(0, ...items.filter((it) => it.min > 0 && !['gradient', 'linearity', 'imax', 'sum'].includes(it.kind)).map((it) => it.min));
      const pcd = md.paintCd > 0 ? md.paintCd : (auto || 10000);
      const seed = RF.Spec.seedPaint(Object.assign({}, sc, { modeD: Object.assign({}, md, { seedGlow: SEED_GLOW_CD }) }));
      // direction (h, v in degrees) of every painting cell, as RF.Spec.workingPaint reads them
      const cellHV = [];
      for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
        const [u, v] = RF.Engine.cellCenter(T, i, j), wpt = RF.Engine.targetUVtoWorld(T, u, v), d = RF.V.sub(wpt, c);
        cellHV.push(RF.FarField.hvOf(d, md.conv));
      }
      const centre = (it) => it.kind === 'point' ? [it.h, it.v]
        : it.poly.reduce((a, p) => [a[0] + p[0] / it.poly.length, a[1] + p[1] / it.poly.length], [0, 0]);
      const amp = {}, loc = {};     // row name -> correction (cd) and where it sits (the row's worst place)

      const build = () => {
        const P = seed.map((p, k) => {
          let add = 0; const [h, v] = cellHV[k];
          for (const it of items) if (amp[it.name]) {
            const [ch, cv] = loc[it.name] || centre(it), s = it.kind === 'point' ? 1.0 : 2.5;
            add += amp[it.name] * Math.exp(-((h - ch) ** 2 + (v - cv) ** 2) / (2 * s * s));
          }
          return Math.max(0, p + add / pcd);
        });
        const paint = RF.Spec.workingPaint(Object.assign({}, sc, { modeA: { paint: P } }));
        const scene = { source: input.source, target: input.target, envelope: input.envelope, sim: { seed: input.seed },
          modeA: { paint, budget: input.limits.maxFacets, facetType: 'curved', reflectivity: input.limits.reflectivity, minDistance: 0 } };
        const own = fit(scene, input.envelope);
        if (own.length >= 10) return own;
        const box = Object.assign({}, input.envelope, { shape: 'box' });
        return fit(Object.assign({}, scene, { envelope: box }), input.envelope);
      };
      // ModeA plans for a box: in an ellipsoid housing it can place nothing (H7 scene), so it is given the box
      // around the housing and its facets outside the housing are dropped. Only used when the first try leaves
      // fewer than 10 facets.
      const fit = (scene, env) => {
        const out = RF.ModeA.generate(scene);
        const v = RF.Solvers.verify(Object.assign({}, scene, { envelope: env }), { surfaces: out.surfaces }).violations;
        const bad = new Set([...v.envelope, ...v.keepOut]);
        return out.surfaces.filter((s) => !bad.has(s.id));
      };
      // cost of a traced candidate: a regulation fail costs 1 plus its relative miss, an unsure point 0.3;
      // cut-off rows 1 for a fail, 0.5 for unsure
      const cost = (rows) => rows.reduce((t, r) => {
        if (r.verdict === 'pass') return t;
        if (r.kind === 'gradient' || r.kind === 'linearity') return t + (r.verdict === 'fail' ? 1 : 0.5);
        if (r.verdict === 'fail') return t + 1 + Math.abs(r.value - r.bound) / Math.abs(r.bound);
        return t + 0.3;
      }, 0);

      let surfaces = build(), best = null;
      for (let it = 0; it < ITER; it++) {
        const tr = tools.trace(surfaces, { rays: TRACE_RAYS, spec: true });
        const k = cost(tr.spec.rows);
        if (!best || k < best.k) best = { k, surfaces };
        if (tools.progress) tools.progress((it + 1) / ITER);
        for (const r of tr.spec.rows) {
          if (r.kind === 'gradient' || r.kind === 'linearity' || r.verdict === 'pass') continue;
          const item = items.find((x) => x.name === r.name); if (!item || item.kind === 'sum') continue;
          if (r.at) loc[r.name] = [r.at[0], r.at[1]];
          const target = r.isMin ? r.bound * 1.2 : r.bound * 0.8;
          amp[r.name] = Math.max(-pcd, Math.min(AMP_MAX * pcd, (amp[r.name] || 0) + ETA * (target - r.value)));
        }
        surfaces = build();
      }
      return { surfaces: best.surfaces, notes: 'hl-solver: best of ' + ITER + ' traced rounds (cost ' + best.k.toFixed(2) + ')' };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
