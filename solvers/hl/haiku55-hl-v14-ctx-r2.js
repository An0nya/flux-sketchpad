/* Flux headlamp bench: haiku55-hl-v14-ctx-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-haiku55-hl-v14-ctx-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// solver.js: FMVSS 108 LB2V low-beam solver (judge-in-the-loop paint shaping).
//  1. Target intensity I*(H,V): spec floors and ceilings (RF.Spec.limitsAt) with a cut-off on the oncoming side
//     at -0.4 deg, a hot spot near 2 deg right / 1.5 deg down, and a wide spread.
//  2. Solve with the app's spoke paint solver on that target, inside a 0.9x copy of the envelope (its facet
//     outlines otherwise poke out of the real housing; the real envelope is checked before a round is kept).
//  3. Trace at RAYS with spec:true, and move the paint toward the achieved plane illuminance.
//  4. Keep the round with the fewest judge fails, then the least total violation. Deterministic (fixed seed).
(function (root) {
  'use strict';
  const RF = root.RF;
  const V = RF.V;
  const ROUNDS = 6, RAYS = 1000000, ETA = 0.7, IPK = 20000;
  const CUT = -0.4, HOT_H = 2, HOT_V = -1.5, WIDE = 0.35;

  // target intensity (cd) at direction (h, v), before the floor/ceiling clamp
  function shape(h, v) {
    const cut = h <= 0 ? CUT : Math.min(CUT + 1.4 * h, 1.0);
    if (!(v <= cut) || v < -10 || Math.abs(h) > 40) return 0;
    const hot = Math.exp(-(((h - HOT_H) / 4) ** 2) - (((v - HOT_V) / 0.9) ** 2));
    const wide = Math.exp(-((h / 20) ** 2)) * Math.exp(-(((v + 1.5) / 2.5) ** 2));
    return IPK * (0.8 * hot + WIDE * wide);
  }
  // judge-style badness of a trace: fails, unsure, and how far past each bound
  function badness(spec) {
    let fails = 0, unsure = 0, pen = 0;
    for (const r of spec.rows) {
      if (r.verdict === 'fail') fails++; else if (r.verdict === 'unsure') unsure++;
      if (r.bound === undefined || r.bound === null || r.kind === 'gradient' || r.kind === 'linearity') continue;
      const d = r.isMin ? (r.bound - r.value) / Math.abs(r.bound) : (r.value - r.bound) / Math.abs(r.bound);
      if (d > 0) pen += d;
    }
    return { fails, unsure, pen, J: 10 * fails + 2 * unsure + pen };
  }

  RF.Solvers.register({
    id: 'hl-paint-loop', name: 'HL paint loop (FMVSS LB2V)', version: '0.1', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve(input, s, tools) {
      const T = RF.Engine.designFrame(input.target), c = input.source.pos, res = input.paint.res;
      const items = input.spec.items, conv = input.spec.conv || 'A';
      const cellDeg = Math.atan(2 * T.half / res / Math.max(1e-9, V.dist(T.C, c))) * 180 / Math.PI, rad = Math.max(0.5, 1.5 * cellDeg);
      const Estar = new Float64Array(res * res);
      let mxE = 0;
      for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
        const [u, w] = RF.Engine.cellCenter(T, i, j), d = V.sub(RF.Engine.targetUVtoWorld(T, u, w), c);
        const [h, v] = RF.FarField.hvOf(d, conv), L = V.len(d), k = j * res + i;
        const { lo, hi } = RF.Spec.limitsAt(items, h, v, rad);
        const I = Math.min(hi === Infinity ? Infinity : 0.8 * hi, Math.max(1.3 * lo, shape(h, v)));
        const ct = Math.abs(V.dot(V.norm(d), T.n)) / (L * L);
        Estar[k] = I * ct; if (Estar[k] > mxE) mxE = Estar[k];
      }
      for (let k = 0; k < Estar.length; k++) Estar[k] /= (mxE || 1);
      let paint = Float64Array.from(Estar, (x) => Math.max(x, 1e-3));

      const envBase = input.envelope;
      // The spoke finds no facet in an ellipsoid (it places zero curves), so for an ellipsoid it gets a box inscribed
      // in the ellipsoid instead (a box whose half-sizes are the ellipsoid's / sqrt(3) lies inside it). The real
      // envelope is still checked by verify() below.
      const shrunk = (f) => (envBase.shape === 'ellipsoid'
        ? { shape: 'box', center: envBase.center.slice(), half: envBase.half.map((x) => x * f / Math.sqrt(3)), keepOut: envBase.keepOut }
        : Object.assign({}, envBase, { half: envBase.half.map((x) => x * f) }));
      const shrinkTry = [0.9, 0.85, 0.8];
      let best = null; const hist = [];
      for (let r = 0; r <= ROUNDS; r++) {
        let out = null;
        for (const f of shrinkTry) {
          const g = RF.ModeA.generate({ source: input.source, target: input.target, envelope: shrunk(f),
            modeA: { paint: Array.from(paint), budget: input.limits.maxFacets, facetType: 'curved', reflectivity: input.limits.reflectivity, minDistance: 0 } });
          if (!g.surfaces || !g.surfaces.length) continue;
          const chk = RF.Solvers.verify({ source: input.source, sources: [input.source], envelope: envBase, modeA: { budget: input.limits.maxFacets }, emitters: [] }, { surfaces: g.surfaces });
          const bad = chk.violations && ((chk.violations.envelope || []).length + (chk.violations.keepOut || []).length);
          if (!bad) { out = g.surfaces; break; }
        }
        if (!out) break;
        const tr = tools.trace(out, { rays: RAYS, spec: true });
        const b = badness(tr.spec);
        hist.push({ r, fails: b.fails, unsure: b.unsure, pen: +b.pen.toFixed(3), J: +b.J.toFixed(3) });
        if (!best || b.J < best.J) best = { J: b.J, surfaces: out, round: r };
        if (r === ROUNDS) break;
        // update: achieved plane illuminance vs the target (same layout: k = j*res + i), 3x3 smoothed
        const G = tr.res === res ? tr.grid : RF.Engine.toPaintGrid(tr.grid, tr.res, res);
        let sA = 0, sT = 0;
        for (let k = 0; k < G.length; k++) { sA += G[k]; sT += Estar[k]; }
        const sc = sA > 0 ? sT / sA : 1;
        const Gs = new Float64Array(G.length);
        for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
          let a = 0, n = 0;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
            const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= res || jj >= res) continue;
            a += G[jj * res + ii]; n++;
          }
          Gs[j * res + i] = a / n;
        }
        const next = new Float64Array(paint.length);
        let mx = 0;
        for (let k = 0; k < paint.length; k++) {
          const ach = Gs[k] * sc, want = Estar[k];
          const ratio = Math.min(3, Math.max(0.3, (want + 1e-4) / (ach + 1e-4)));
          next[k] = paint[k] * Math.pow(ratio, ETA);
          if (next[k] > mx) mx = next[k];
        }
        for (let k = 0; k < next.length; k++) next[k] = Math.max(next[k] / (mx || 1), 1e-4);
        paint = next;
      }
      if (!best) return { surfaces: [], notes: ['no round passed the envelope check'] };
      return { surfaces: best.surfaces, notes: ['kept round ' + best.round, 'history ' + JSON.stringify(hist)] };
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
