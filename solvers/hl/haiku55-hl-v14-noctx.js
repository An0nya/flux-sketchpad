/* Flux headlamp bench: haiku55-hl-v14-noctx's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-haiku55-hl-v14-noctx--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US low beam (FMVSS 108 LB2V, Spec mode) for a single-filament halogen in a headlamp housing.
 *
 * What it does (see solvers/NOTES.md for the measurements behind each choice):
 *   1. Builds several candidate reflectors, all deterministic:
 *      - "shape-spoke": a hand-made painting in (H, V) degrees, turned into the solver's working target by
 *        RF.Spec.workingPaint (the spec's floors and ceilings applied), then the app's own paint solver
 *        (RF.ModeA.generate), optionally with an absorbing shield plate in front of the bulb on the oncoming side.
 *        It places nothing in some housings (an ovoid envelope gets 0 facets), so it is only one candidate.
 *      - "ray-shell": facets placed by ray-casting from the bulb to the housing wall (works for any convex
 *        housing), aimed by a simple placeholder map. Never tuned; it is the fallback that keeps the output legal.
 *   2. Drops every surface the host's own envelope / keep-out test rejects (RF.Solvers.verify), and trims to the
 *      facet budget.
 *   3. Judges each legal candidate with tools.trace(..., { spec: true }) (the report's own judge, 1 M rays, the same
 *      seed every time) and returns the one with the fewest regulation fails (unsure rows count half).
 *
 * Deterministic: no clock, no random numbers; every candidate is built from the input alone.
 * Plain JavaScript, no DOM, no process: it runs in the app's worker and in the headless scorer.
 */
RF.Solvers.register({
  id: 'hl-lb-candidates',
  name: 'Headlamp low beam: candidate search (spoke + ray-shell)',
  version: '0.14',
  modes: ['paint'],
  settings: [],
  solve(input, settings, tools) {
    const env = input.envelope, keep = env.keepOut || 0, S = input.source.pos.slice();
    const refl = input.limits.reflectivity, budget = Math.max(1, input.limits.maxFacets | 0);
    const V = RF.V, D2R = Math.PI / 180;
    const base = { source: input.source, target: input.target, envelope: input.envelope, emitters: [], sim: { bounces: 3 }, modeA: { budget } };
    const TRACE_RAYS = 1000000;

    // ---- legality: the host's own test (envelope, keep-out, budget) decides what stays
    const legal = (surfaces) => {
      let out = surfaces.slice();
      for (let k = 0; k < 6; k++) {
        const f = RF.Solvers.verify(base, { surfaces: out, intent: [] });
        const bad = new Set([...f.violations.envelope, ...f.violations.keepOut]);
        if (!bad.size) break;
        out = out.filter((x) => !bad.has(x.id));
      }
      const left = RF.Solvers.verify(base, { surfaces: out, intent: [] });   // still out of bounds after 6 rounds: discard the candidate
      if (left.violations.envelope.length || left.violations.keepOut.length) return [];
      const reflect = out.filter((x) => ((x.optics && x.optics.interaction) || 'reflect') === 'reflect');
      if (reflect.length > budget) {                                  // over budget: keep the first ones, drop the rest
        const drop = new Set(reflect.slice(budget).map((x) => x.id));
        out = out.filter((x) => !drop.has(x.id));
      }
      return out;
    };

    // ---- candidate 1: a painting in (H, V), turned into a working target by the spec, then the app's paint solver
    const spokeCandidate = (p) => {
      const items = input.spec ? input.spec.items : [];
      const T = RF.Engine.designFrame(input.target), c = S, res = input.paint.res, paint = new Array(res * res).fill(0);
      for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
        const [u, v] = RF.Engine.cellCenter(T, i, j), w = RF.Engine.targetUVtoWorld(T, u, v);
        const [h, vv] = RF.FarField.hvOf(V.sub(w, c), 'A');
        const cut = h < 0 ? p.cut : p.cut + p.rise * Math.min(h, 3);
        if (vv > cut) {                                               // above the cut-off: only the small upper-band glows
          const inL = h < -2 && h > -9 && vv > 1 && vv < 4.5, inR = h > 5 && h < 10 && vv > 3 && vv < 5;
          paint[j * res + i] = inL ? p.gl : inR ? p.gr : 0;
          continue;
        }
        const hot = Math.exp(-(((h - p.hotH) / p.hotW) ** 2) - (((vv - p.hotV) / p.hotS) ** 2));
        const wide = Math.exp(-((h / p.wideW) ** 2)) * Math.exp(-(((vv - p.wv) / p.wsd) ** 2));
        const upR = (h > 1 && h < 3 && vv > 0.3) ? p.up : 0;
        paint[j * res + i] = hot + p.wideS * wide + upR;
      }
      const md = { conv: 'A', traffic: 'RHT', usePaint: true, paintWeight: 1, paintCd: p.pcd, items };   // items are already resolved: no mirroring here
      const wp = RF.Spec.workingPaint(Object.assign({}, base, { mode: 'D', modeD: md, modeA: { paint, reflectivity: refl } }));
      const g = RF.ModeA.generate({ source: input.source, target: input.target, envelope: env,
        modeA: { paint: wp, budget, facetType: 'curved', reflectivity: refl, minDistance: 0 } });
      let out = (g && g.surfaces) ? g.surfaces.slice() : [];
      if (p.xs > 0) {                                                 // absorbing plate on the bulb's front, lower edge on the cut-off
        const xs = S[0] + p.xs, ze = S[2] + p.xs * Math.tan(p.cut * D2R), zt = S[2] + p.zt, ym = 60, y0 = S[1];
        const pts3 = [[xs, y0 - ym, ze], [xs, y0, ze], [xs, y0, zt], [xs, y0 - ym, zt]];
        out.push({ type: 'plane', id: 'SHIELD', P: [xs, y0, S[2]], n: [1, 0, 0], clip: { kind: 'poly', pts3 }, optics: { interaction: 'absorb' } });
      }
      return out;
    };

    // ---- candidate 2 (fallback): facets on the rear shell, each placed on the housing wall along its bulb direction
    const reach = (u) => {                                            // distance from the bulb to the housing wall along u
      const inside = (r) => RF.Geo.envInside(env, V.add(S, V.mul(u, r)), 0);
      if (!inside(0)) return 0;
      let lo = 0, hi = 2 * Math.max(...env.half) + 2 * V.len(S) + 10;
      for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (inside(m)) lo = m; else hi = m; }
      return lo;
    };
    const shellCandidate = (psi) => {
      const a = V.norm(input.source.axis), t = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      const e1 = V.norm(V.cross(a, t)), e2 = V.cross(a, e1), out = [];
      const nT = 6, nP = 12;
      for (let i = 0; i < nT; i++) for (let j = 0; j < nP; j++) {
        const th = (60 + (i + 0.5) * 110 / nT) * D2R, ph = 2 * Math.PI * (j + 0.5) / nP;
        const u = V.add(V.mul(a, Math.cos(th)), V.mul(V.add(V.mul(e1, Math.cos(ph)), V.mul(e2, Math.sin(ph))), Math.sin(th)));
        const r = reach(u) - 1.5;
        if (!(r > keep + 1)) continue;
        const P = V.add(S, V.mul(u, r));
        const d = RF.FarField.dirOf(psi * Math.sin(ph), -1 + 0.5 * psi * Math.cos(ph), 'A');
        out.push({ type: 'facet', id: 'R' + out.length, P, S0: S.slice(), Z: V.add(P, V.mul(d, 1000)), flat: true, di: null,
          clip: { kind: 'disc', r: 4 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } });
      }
      return out;
    };

    // ---- judge: the report's own spec verdict on 1 M rays (same seed every time)
    const judge = (surfaces) => {
      const t = tools.trace(surfaces, { rays: TRACE_RAYS, spec: true });
      const rows = (t.spec && t.spec.rows) || [];
      if (!rows.length) return { fails: NaN, unsure: NaN, supFails: NaN, score: Infinity };   // no judge rows: never preferred
      const reg = rows.filter((r) => !/\(bench\)$/.test(r.name)), sup = rows.filter((r) => /\(bench\)$/.test(r.name));
      const fails = reg.filter((r) => r.verdict === 'fail').length, unsure = reg.filter((r) => r.verdict === 'unsure').length;
      const supFails = sup.filter((r) => r.verdict === 'fail').length;
      return { fails, unsure, supFails, score: fails + 0.5 * unsure + 0.25 * supFails };
    };

    const spokeParams = [
      { cut: -0.5, rise: 0.3, hotH: 1.5, hotW: 3, hotV: -1.2, hotS: 0.8, wideW: 15, wideS: 0.35, wv: -3, wsd: 2, pcd: 15000, up: 0.03, gl: 0.2, gr: 0.05, xs: 40, zt: 7 },
      { cut: -0.5, rise: 0.3, hotH: 1.5, hotW: 3, hotV: -1.2, hotS: 0.8, wideW: 15, wideS: 0.35, wv: -3, wsd: 2, pcd: 15000, up: 0.03, gl: 0.2, gr: 0.05, xs: 0, zt: 7 },
    ];
    const cands = [];
    spokeParams.forEach((p, k) => cands.push({ name: 'spoke-' + (k + 1) + (p.xs > 0 ? '+shield' : ''), make: () => spokeCandidate(p) }));
    [3, 6].forEach((psi) => cands.push({ name: 'ray-shell psi' + psi, make: () => shellCandidate(psi) }));

    let best = null, log = [];
    cands.forEach((c, k) => {
      if (tools.progress) tools.progress(k / cands.length);
      let surfaces = [];
      try { surfaces = legal(c.make()); } catch (e) { log.push(c.name + ': build failed'); return; }
      if (!surfaces.length) { log.push(c.name + ': no legal surface'); return; }
      const j = judge(surfaces);
      log.push(c.name + ': ' + surfaces.length + ' surfaces, ' + j.fails + ' fail / ' + j.unsure + ' unsure');
      if (!best || j.score < best.j.score) best = { name: c.name, surfaces, j };
    });
    if (tools.progress) tools.progress(1);
    if (!best) return { surfaces: [], notes: ['no candidate could be placed in this housing'].concat(log) };
    return { surfaces: best.surfaces, notes: ['chosen: ' + best.name + ' (' + best.j.fails + ' fail, ' + best.j.unsure + ' unsure at 1 M rays)'].concat(log) };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
