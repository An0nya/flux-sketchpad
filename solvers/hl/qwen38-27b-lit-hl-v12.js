/* Flux headlamp bench: qwen38-27b-lit-hl-v12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen38-27b-lit-hl-v12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US low beam (FMVSS 108 LB2V) for single-filament halogen bulbs in real housings.
 *
 * Design: rasterise a target intensity pattern I(h, v) — a low-beam plow with a left cut-off — onto a
 * far target plane, and let RF.ModeA partition it across faceted reflector cells (source→target
 * transport, curved facets).  The pattern is anchored to the spec's (h, v) frame, so it adapts to
 * other housings and bulbs.  See ROADBLOCKS.md for the physics limits (filament blur vs cut-off).
 */
RF.Solvers.register({
  id: 'halogen-lowbeam', name: 'Halogen low beam (plow paint + ModeA)', version: '0.2', modes: ['paint'],
  settings: [
    { key: 'solveDist', label: 'Solve target distance (mm)', type: 'number', min: 2000, step: 500, default: 5000 },
    { key: 'curved', label: 'Curved facets', type: 'checkbox', default: true },
    { key: 'shield', label: 'Cut-off shield', type: 'checkbox', default: false },
  ],
  solve(input, s, tools) {
    const D2R = Math.PI / 180, V = RF.V;
    const src = input.source, env = input.envelope, conv = input.spec.conv, res = input.target.res;
    const TD = Math.max(2000, s.solveDist || 5000);
    const t2 = Object.assign({}, input.target, { distance: TD, size: 2 * TD * Math.tan(25 * D2R), tiltX: 0, tiltY: 0, linked: true, aim: [TD, 0, 0] });
    const T2 = RF.Engine.designFrame(t2);
    const cc = new Array(res * res).fill(0); let m2 = 0;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const [u, vv] = RF.Engine.cellCenter(T2, i, j);
      const d = V.sub(RF.Engine.targetUVtoWorld(T2, u, vv), src.pos);
      const [h, va] = RF.FarField.hvOf(d, conv), L = V.len(d);
      cc[j * res + i] = Math.max(0, ITarget(h, va)) * Math.abs(V.dot(V.norm(d), T2.n)) / (L * L);
      if (cc[j * res + i] > m2) m2 = cc[j * res + i];
    }
    if (m2 > 0) for (let k = 0; k < cc.length; k++) cc[k] = +(cc[k] / m2).toFixed(5);
    const scene = { source: src, target: t2, envelope: env,
      modeA: { paint: cc, budget: input.limits.maxFacets, facetType: s.curved ? 'curved' : 'flat', reflectivity: input.limits.reflectivity, minDistance: 0 } };
    const g = RF.ModeA.generate(scene);
    let surfaces = g.surfaces;
    if (s.shield && surfaces.length) surfaces = surfaces.concat(makeShield(input, surfaces));
    return { surfaces, intent: g.intent, notes: ['facets ' + g.surfaces.length + (s.shield ? ' + shield' : '')] };
  },
});

// Target intensity pattern (cd) for a US low beam: bright low-right plow, dim left wing, faint high terms.
function ITarget(h, v) {
  const g2 = (x) => x * x;
  let band = 0;
  band += 15000 * Math.exp(-(g2((h - 3.5) / 7) + g2((v + 1.5) / 1.4)));
  band += 8000 * Math.exp(-(g2((h - 6) / 5) + g2((v + 2.2) / 1.8)));
  band += 5000 * Math.exp(-(g2((h - 1.5) / 3.5) + g2((v + 1.0) / 1.2)));
  band += 3000 * Math.exp(-(g2((h - 14) / 6) + g2((v + 3.0) / 2.2)));
  band += 1400 * Math.exp(-(g2((h + 15) / 5) + g2((v + 2.5) / 2.2)));
  band += 3200 * Math.exp(-(g2((h - 2.5) / 4.5) + g2((v + 1.5) / 1.4)));
  band += 3000 * Math.exp(-(g2((h - 12) / 5) + g2((v + 2.0) / 1.8)));
  let edge = (h > 0 ? 1500 : 0) * Math.exp(-(g2((h - 2) / 3) + g2((v - 0.35) / 0.55)));
  let faint = 0;
  faint += 200 * Math.exp(-(g2((h + 4) / 5) + g2((v - 2.5) / 2.5)));
  faint += 100 * Math.exp(-(g2((h + 8) / 5) + g2((v - 4.0) / 2.5)));
  faint += 100 * Math.exp(-(g2((h - 8) / 5) + g2((v - 4.0) / 2.5)));
  faint += 300 * Math.exp(-(g2((h - 2) / 3.5) + g2((v - 1.5) / 0.6)));
  return band + edge + faint;
}
// A flat absorbing plate forward of the reflector, blocking the upper-left (cut-off) and the plow's top edge.
function makeShield(input, surfaces) {
  const D2R = Math.PI / 180, V = RF.V, env = input.envelope;
  let xmax = 0; for (const f of surfaces) xmax = Math.max(xmax, f.P[0]);
  const D = Math.min(xmax + 6, env.center[0] + env.half[0] - 8); // forward of all facets, inside envelope
  const zcut = (h) => h <= 0 ? -0.4 : (h < 6 ? -0.4 + (h / 6) * 1.2 : 0.8);
  const hs = []; for (let h = -25; h <= 25; h += 1) hs.push(h);
  const poly3 = hs.map((h) => [D, D * Math.tan(h * D2R), D * Math.tan(zcut(h) * D2R)])
    .concat([...hs].reverse().map((h) => [D, D * Math.tan(h * D2R), -D]));
  return [{ type: 'plane', id: 'cutshield', P: [D, 0, 0], n: [-1, 0, 0], clip: { kind: 'poly', pts3: poly3 }, optics: { interaction: 'absorb' } }];
}

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
