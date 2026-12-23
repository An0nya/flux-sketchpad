/* Flux headlamp bench: dsv4pro-proj12-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-proj12-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — Projector-module US low-beam solver for FMVSS LB2V
 *
 * Architecture: ellipsoid reflector + flat shield at F2 + aspheric projector lens.
 * A small internal pilot search picks the fixed parameters (magnification, focal
 * length, shield edge) that minimise the number of hard regulation-row fails.
 *
 * The reflector is a conic-of-revolution zone (kind: 'conic') with one focus on the
 * source and the other at F2.  The shield is two convex rectangular plates whose top
 * edges create the Z-shaped cut-off.  The lens is a hyperbolic-plano asphere expanded
 * by the host.  Scene-fixed parts (H7 Mcap / black top) are added by tools.trace. */

RF.Solvers.register({
  id: 'proj-fmvss', name: 'Projector (FMVSS)', version: '1.7',
  modes: ['spec'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
  ],

  solve(input, settings, tools) {
    const env = input.envelope, src = input.source;
    if (!input.spec) throw new Error('Spec mode only');

    const backWall = env.center[0] - env.half[0];
    const housingR = Math.min(env.half[1], env.half[2]);
    const srcX = Array.isArray(src.pos) ? src.pos[0] : 0;
    const d = srcX - backWall - 1;                         // reflector depth (mm)
    const r1 = Math.max(8, housingR - 6);                  // rim radius

    const IOR = 1.49, EDGE = 2;
    const RLENS = Math.max(18, Math.min(24, housingR - 4));

    function build(p) {
      const { m, f, zlow, zhigh } = p;
      const a = d * (m + 1) / 2, c = d * (m - 1) / 2;
      const k = -(c * c) / (a * a);
      const R = (a * a - c * c) / a;
      const zv = -d, F2 = 2 * c;
      const bEll = a * a - c * c;
      const effR1 = Math.min(r1, bEll > 0 ? Math.sqrt(bEll) - 0.5 : r1);
      const rlens = RLENS;
      const Rl = (IOR - 1) * f, kl = -(IOR * IOR);
      const sag = RF.Geo.conicSag(Rl, kl, rlens);
      const backZ = sag + EDGE;

      const S = [];
      S.push({
        type: 'rev', id: 'refl', O: [0, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
        seg: { kind: 'conic', zv, R, k, r0: 0, r1: effR1 }, front: -1,
        optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity },
      });
      S.push({
        type: 'plane', id: 'shL', P: [F2, 0, 0], n: [1, 0, 0],
        clip: { kind: 'poly', pts3: [[F2, -rlens, -rlens], [F2, 0, -rlens], [F2, 0, zlow], [F2, -rlens, zlow]] },
        optics: { interaction: 'absorb' },
      });
      S.push({
        type: 'plane', id: 'shR', P: [F2, 0, 0], n: [1, 0, 0],
        clip: { kind: 'poly', pts3: [[F2, 0, -rlens], [F2, rlens, -rlens], [F2, rlens, zhigh], [F2, 0, zhigh]] },
        optics: { interaction: 'absorb' },
      });
      S.push({
        type: 'lens', id: 'lens', O: [F2 + f, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
        r: rlens, ior: IOR, fresnelT: 0.96,
        front: { z: 0, R: Rl, k: kl }, back: { z: backZ },
      });
      return S;
    }

    // ---- candidate grid ----
    const candidates = [];
    const mList = [4, 4.5, 5], fList = [22, 25];
    const zlowVals = [0.45, 0.55], zhighVals = [-0.25, -0.1, 0.1];
    for (const m of mList) {
      for (const f of fList) {
        for (const zlow of zlowVals) {
          for (const zhigh of zhighVals) {
            candidates.push({ m, f, zlow, zhigh });
          }
        }
      }
    }

    const N_PILOT = 300000;
    let best = null, bestKey = -Infinity;
    const notes = [];
    for (const c of candidates) {
      let S;
      try { S = build(c); } catch (e) { continue; }
      let tr;
      try { tr = tools.trace(S, { rays: N_PILOT, spec: true, bounces: 5 }); } catch (e) { continue; }
      const cutoffUnsure = tr.spec.rows.filter(rr => (rr.kind === 'gradient' || rr.kind === 'linearity') && rr.verdict === 'unsure').length;
      const key = -(tr.spec.n.fail + 0.5 * cutoffUnsure) + tr.spec.n.pass * 0.01 + tr.spec.lmWindow * 0.0001;
      notes.push(`${c.m}/${c.f}/zl${c.zlow} zh${c.zhigh} P${tr.spec.n.pass}F${tr.spec.n.fail}U${tr.spec.n.unsure} lm${Math.round(tr.spec.lmWindow)}`);
      if (key > bestKey) { bestKey = key; best = c; }
    }
    if (!best) throw new Error('No valid candidate found');
    return {
      surfaces: build(best),
      intent: [],
      notes: ['best: ' + JSON.stringify(best), ...notes],
      needs: { bounces: 3 },
    };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
