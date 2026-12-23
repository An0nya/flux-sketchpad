/* Flux headlamp bench: qwen4max-proj12-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-proj12-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* projector low-beam solver — US FMVSS 108 LB2V (Spec mode).
 *
 * Layout: an ellipsoidal reflector bowl images the filament (F1) onto a cut-off shield at F2;
 * an aspheric lens collimates the shield plane into the far field. The shield is a horizontal
 * slit (the low-beam window) with a left/right step, plus small attenuated "sign windows" above
 * the cut-off for the overhead-sign minimums. Everything is derived from the scene's envelope and
 * bulb; a short deterministic calibration tunes the cut-off height and sign-window transmission to
 * the actual bulb flux by tracing the judge's own verdict.
 *
 * Sign convention (verified by mapping): the lens inverts both axes, so shield y>0 -> beam RIGHT
 * (h>0) and shield z>0 -> beam DOWN (v<0). The shield therefore blocks z BELOW the edge to leave a
 * low beam; the right piece (world y>0) carries the right cut-off edge and vice-versa.
 */
'use strict';
const D2R = Math.PI / 180;

function bowl(F1, axis, d, a, r1, refl) {
  const c = d / 2, b2 = a * a - c * c, R = b2 / a, k = -(c / a) * (c / a), zv = -a + c;
  return { type: 'rev', id: 'bowl', O: F1, W: axis, ref: [0, 0, 1], seg: { kind: 'conic', zv, R, k, r0: 0, r1 }, front: -1, optics: { interaction: 'reflect', reflectivity: refl } };
}
function absRect(id, X, y0, y1, z0, z1) {
  return { type: 'plane', id, P: [X, (y0 + y1) / 2, (z0 + z1) / 2], n: [1, 0, 0], clip: { kind: 'rect', hx: (y1 - y0) / 2, hy: (z1 - z0) / 2, ref: [0, 1, 0] }, optics: { interaction: 'absorb' } };
}

// p: { d, a, f, r1, rL, cutL, cutR, winL, winR, signs:[{h,v,w,hh,t}], ior }
function design(input, p) {
  const F1 = input.source.pos.slice();
  const ax = input.envelope.axis || 0;
  const axis = ax === 1 ? [0, 1, 0] : ax === 2 ? [0, 0, 1] : [1, 0, 0];
  const d = p.d, a = p.a, fv = p.f, n = p.ior || 1.49;
  const xL = d + fv, X = F1[0];
  const zR = -fv * Math.tan(p.cutR * D2R), zL = -fv * Math.tan(p.cutL * D2R);
  const HwinL = fv * Math.tan((p.winL || 4) * D2R), HwinR = fv * Math.tan((p.winR || 4) * D2R);
  const W = Math.min(70, ((input.envelope.half[1] || 60) - 1) / Math.SQRT2);
  const surfs = [];
  surfs.push(bowl(F1, axis, d, a, p.r1, input.limits.reflectivity));
  surfs.push(absRect('topR', X + d, 0, W, zR + HwinR, W));
  surfs.push(absRect('topL', X + d, -W, 0, zL + HwinL, W));
  const signs = (p.signs || []).map(s => ({ y0: fv * Math.tan((s.h - s.w) * D2R), y1: fv * Math.tan((s.h + s.w) * D2R), z0: -fv * Math.tan((s.v + s.hh) * D2R), z1: -fv * Math.tan((s.v - s.hh) * D2R), t: s.t == null ? 1 : s.t }));
  for (const [y0, y1, ze, tag] of [[0, W, zR, 'R'], [-W, 0, zL, 'L']]) {
    const holes = signs.filter(s => s.y1 > y0 && s.y0 < y1).map(s => ({ y0: Math.max(s.y0, y0), y1: Math.min(s.y1, y1), z0: s.z0, z1: s.z1 })).sort((A, B) => A.y0 - B.y0);
    let cur = y0; const pieces = [];
    for (const h of holes) {
      if (h.y0 > cur) pieces.push([cur, h.y0, -W, ze]);
      if (h.z1 < ze) pieces.push([h.y0, h.y1, h.z1, ze]);
      pieces.push([h.y0, h.y1, -W, h.z0]);
      cur = h.y1;
    }
    if (cur < y1) pieces.push([cur, y1, -W, ze]);
    pieces.forEach((q, i) => surfs.push(absRect('bot' + tag + i, X + d, q[0], q[1], q[2], q[3])));
  }
  signs.forEach((s, i) => { if (s.t < 1) surfs.push({ type: 'plane', id: 'filt' + i, P: [X + d - 0.4, (s.y0 + s.y1) / 2, (s.z0 + s.z1) / 2], n: [1, 0, 0], clip: { kind: 'rect', hx: (s.y1 - s.y0) / 2, hy: (s.z1 - s.z0) / 2, ref: [0, 1, 0] }, optics: { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: s.t } }); });
  const Rl = (n - 1) * fv, kl = -n * n;
  const sag = r => r * r / (Rl * (1 + Math.sqrt(Math.max(1e-9, 1 - (1 + kl) * r * r / (Rl * Rl)))));
  const tc = Math.max(3, sag(p.rL) + 1);
  surfs.push({ type: 'lens', id: 'lens', O: [X + xL, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], r: p.rL, front: { z: 0, R: Rl, k: kl }, back: { z: tc }, ior: n, fresnelT: 0.96 });
  // optional absorbing shroud tube around the lens: catches upward stray (10U) at the cost of wide spill
  if (p.shroud) {
    const rr = p.rL + (p.shroud === true ? 2 : p.shroud);
    surfs.push({ type: 'rev', id: 'shroud', O: [X + d - 2, 0, 0], W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'line', z0: 0, z1: (xL + tc + 3) - (d - 2), r0: rr, r1: rr }, front: -1, optics: { interaction: 'absorb', twoSided: true } });
  }
  return surfs;
}

// base geometry: the validated d60/a38/f35 projector when it fits the envelope, else scaled down
function geom(input) {
  const env = input.envelope, R = env.half[1] || 60, depthHalf = env.half[0] || 120;
  const keepOut = env.keepOut || 5;
  const xMin = env.center[0] - depthHalf, xMax = env.center[0] + depthHalf;
  const F1x = input.source.pos[0];
  const backRoom = F1x - xMin;
  // validated design fits if: bowl vertex (F1x-8) inside, lens+thickness ahead inside, aperture within radius
  const tc35 = 8.5;
  if (backRoom >= 9 && F1x + 60 + 35 + tc35 + 3 <= xMax && R >= 26) {
    return { d: 60, a: 38, f: 35, r1: 23, rL: 18 };
  }
  const f = Math.max(24, Math.min(35, R * 0.62));
  const rL = Math.max(12, Math.min(18, R * 0.32));
  let d = Math.max(44, Math.min(60, depthHalf * 0.5));
  d = Math.min(d, xMax - F1x - f - rL * 0.6 - 4);
  let a = d / 2 + keepOut + 4;
  a = Math.min(a, d / 2 + backRoom - 2);
  const b = Math.sqrt(Math.max(1, a * a - (d / 2) * (d / 2)));
  const r1 = Math.min(b - 0.3, R * 0.46);
  return { d, a, f, r1, rL };
}

function signsFor(scale) {
  return [
    { h: -8, v: 4, w: 0.6, hh: 0.35, t: 0.35 * scale },
    { h: 8, v: 4, w: 0.6, hh: 0.35, t: 0.35 * scale },
    { h: -4, v: 2, w: 0.5, hh: 0.3, t: 0.25 * scale },
    { h: 2, v: 1.5, w: 1.0, hh: 0.25, t: 0.15 * scale },
  ];
}

RF.Solvers.register({
  id: 'projector-lowbeam', name: 'Projector low beam (FMVSS LB2V)', version: '1.0',
  modes: ['paint'],
  settings: [{ key: 'calibrate', label: 'Calibrate cut-off', type: 'checkbox', default: 1 }],
  solve(input, settings, tools) {
    const g = geom(input);
    const base = Object.assign({ cutL: -1.0, cutR: 0.3, winL: 4, winR: 5, ior: 1.49 }, g);
    // capped bulbs block direct forward light; their stray needs a shroud (wide spill is already cap-limited)
    const capped = (input.fixed || []).some(s => /cap/i.test(s.id || '') || (s.optics && s.optics.interaction === 'absorb' && s.type === 'plane'));
    if (capped) base.shroud = 2;
    const doCal = !settings || settings.calibrate !== 0;
    if (!doCal || !tools || !tools.trace) {
      return { surfaces: design(input, Object.assign({}, base, { signs: signsFor(1) })), notes: 'projector (no calibration)' };
    }
    // deterministic coarse-to-fine search on the judge's own verdict (fixed grid, no timing branches)
    const budget = tools.budget || { rays: 400000 };
    const rays = Math.max(300000, Math.min(500000, Math.floor((budget.rays || 400000))));
    const evalP = (p) => {
      const r = tools.trace(design(input, p), { rays, spec: true, guided: true });
      const sp = r.spec || { n: { fail: 99, unsure: 99 }, score: 0 };
      return { obj: -1000 * sp.n.fail - 20 * sp.n.unsure + (sp.score || 0), fail: sp.n.fail, unsure: sp.n.unsure, score: sp.score || 0 };
    };
    let best = null, bestP = null;
    const consider = (p) => {
      const e = evalP(p);
      if (!best || e.obj > best.obj) { best = e; bestP = p; }   // strict > keeps the first on ties (deterministic)
    };
    // coarse grid centred on the validated cut-off (edge lands ~+0.7deg above nominal cutL)
    for (const cutL of [-1.1, -0.9, -0.7]) {
      for (const cutR of [0.2, 0.3, 0.4]) {
        consider(Object.assign({}, base, { cutL, cutR, signs: signsFor(1) }));
      }
    }
    // refine sign transmission around the best cut-off
    if (bestP) {
      for (const sc of [0.7, 1.3, 1.7]) consider(Object.assign({}, bestP, { signs: signsFor(sc) }));
    }
    // refine cutL around the best
    if (bestP) {
      for (const cutL of [bestP.cutL - 0.2, bestP.cutL + 0.2]) consider(Object.assign({}, bestP, { cutL }));
    }
    // try a shroud only if it actually clears the 10U stray (it costs wide spill)
    if (bestP) {
      const row10 = (p) => { const r = tools.trace(design(input, p), { rays, spec: true, guided: true }); const q = (r.spec.rows || []).find(x => /10U/.test(x.name)); return q ? q.value : 1e9; };
      for (const sh of [2, 5]) {
        const cand = Object.assign({}, bestP, { shroud: sh });
        if (row10(cand) < 125) consider(cand);
      }
    }
    const chosen = bestP || Object.assign({}, base, { signs: signsFor(1) });
    return { surfaces: design(input, chosen), notes: `projector cal fail=${best ? best.fail : '?'} unsure=${best ? best.unsure : '?'} score=${best ? best.score.toFixed(3) : '?'} geom=${JSON.stringify(g)}` };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
