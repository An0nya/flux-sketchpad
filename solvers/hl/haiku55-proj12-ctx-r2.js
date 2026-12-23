/* Flux headlamp bench: haiku55-proj12-ctx-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-haiku55-proj12-ctx-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — projector low beam: one reflector bowl, one absorbing cut-off shield, one forward cap, one aspheric lens.
 *
 * Geometry on the bulb axis (+x = beam; the filament centre is source.pos; y > 0 images to the road's RIGHT,
 * measured with the tracer, so the right side of the road is the y > 0 side of the shield):
 *   bowl    one `rev` conic = an ellipsoid of revolution with focus 1 on the bulb and focus 2 (F2) ahead of it.
 *           Light from the bulb that hits the bowl converges on F2 (its near-branch zone from r0 to the equator).
 *   shield  absorbing plates at x = F2 − gap. Each plate blocks the cross-section below its own top edge z_top;
 *           a top edge at z = −f·tan(v) images (through the lens) to road height v. There are four plates:
 *           centre (the cut-off), a near-right elbow, a far-right step, and a far-left step.
 *   cap     an absorbing disc just ahead of the bulb: direct light outside the cone the bowl reaches would otherwise
 *           leave the lens at any angle (it stands in for the black top of the uncapped bulbs).
 *   lens    an aspheric entrance (hyperbola, k = −n², R = (n−1)·f, facing the shield) and a flat exit. Its focal
 *           point is on the shield plane, so it collimates the light that the shield lets through.
 * The settings are scaled by the housing radius; the bulb and envelope come from the scene.
 *
 * solve(): builds the lamp for the default settings, then runs a short deterministic coordinate search over the
 * shield and gap settings, judging each candidate with tools.trace(…, { spec: true }) (the report's own judge, at a
 * modest ray count). The candidate with the least regulation penalty is returned. Same input, same output.
 */
(function () {
  'use strict';
  const RF = globalThis.RF;
  const IOR = 1.49;
  const BOUNCES = 5;           // bowl (1) + lens (2 per element) + margin, the judge raises the bounce cap to this

  const DEFAULTS = {
    kF: 1.8,            // bowl focus F2, × housing radius from the bulb
    kB: 0.85,           // bowl equator radius, × housing radius
    kGap: 0.27,         // shield plane this far in front of F2, × housing radius
    kF_lens: 0.67,      // lens focal length, × housing radius
    kRL: 0.8,           // lens radius, × housing radius
    tLens: 5,           // minimum lens thickness, mm (the rim sag sets the real one)
    bowlInner: 0.4,     // bowl inner radius, × bowl radius (leaves out the pole, which images badly)
    cutoffDeg: 0.5,     // cut-off below the horizon, degrees (the centre shield plate)
    elbowDeg: -0.5,     // right-side cut-off just past the elbow (+ = above the horizon); −0.5 = no elbow
    elbowAtDeg: 1,      // where the elbow starts, degrees to the right
    farRightDeg: -0.5,  // far-right cut-off (+ = above the horizon); −0.5 = no step
    farRightAtDeg: 4,   // where the far-right step starts, degrees to the right
    farLeftDeg: -0.5,   // far-left cut-off; −0.5 = no step
    farLeftAtDeg: 3,    // where the far-left step starts, degrees to the left
    capX: 9.4,          // forward cap disc: distance ahead of the bulb, mm
    capAngleDeg: 42,    // forward cap disc: the cone it blocks, degrees
  };

  const tanD = (d) => Math.tan(d * Math.PI / 180);

  // Build the lamp for one envelope and one bulb. Returns { surfaces, notes }.
  function lamp(input, S) {
    const env = input.envelope, src = input.source;
    const c = env.center, h = env.half;
    const x0 = src.pos[0], y0 = src.pos[1], z0 = src.pos[2];
    const xBack = c[0] - h[0], xFront = c[0] + h[0];
    const Rh = Math.min(h[1], h[2]);                 // housing radius (cylinder along x)
    const notes = [];

    const F2 = x0 + S.kF * Rh;                       // second focus of the bowl
    const b = S.kB * Rh;                             // bowl radius at its equator
    const gap = S.kGap * Rh;                         // shield plane sits this far in front of F2
    const f = S.kF_lens * Rh;                        // lens focal length
    const RL = S.kRL * Rh;                           // lens radius
    // the aspheric entrance bulges toward the shield: the flat exit must sit behind the rim's sag
    const Rc = (IOR - 1) * f, kc = -IOR * IOR;
    const sagRim = (RL * RL) / (Rc * (1 + Math.sqrt(Math.max(0, 1 - (1 + kc) * RL * RL / (Rc * Rc)))));
    const t = Math.max(S.tLens, sagRim + 1);

    const xs = F2 - gap;                             // shield plane
    const xL = xs + f;                               // lens entrance vertex (focal point on the shield plane)

    // the bowl: ellipsoid with foci at the bulb and F2
    const cE = (F2 - x0) / 2, zcE = (F2 + x0) / 2;
    const a = Math.sqrt(b * b + cE * cE);
    const rearVertex = zcE - a;

    const surfaces = [];
    const r0 = S.bowlInner * b;
    surfaces.push({
      type: 'rev', id: 'bowl', O: [x0, y0, z0], W: [1, 0, 0], ref: [0, 1, 0],
      seg: { kind: 'conic', zv: rearVertex - x0, R: (b * b) / a, k: (b * b) / (a * a) - 1, r0: r0, r1: b * 0.999 },
      front: -1, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity },
    });

    // shield plates. A plate is a convex polygon: its top edge (capped by the housing disc) and the disc below it.
    const Rs = Rh - 2;
    const piece = (yLo, yHi, zTop, id) => {
      const NS = 32, up = [], dn = [];
      for (let i = 0; i <= NS; i++) {
        const y = yLo + (yHi - yLo) * i / NS, rim = Math.sqrt(Math.max(0, Rs * Rs - y * y));
        const top = Math.min(zTop, rim);
        up.push([xs, y0 + y, z0 + top]);
        dn.push([xs, y0 + y, z0 + Math.min(-rim, top)]);   // never above the top edge (a self-crossing clip is ignored by the tracer)
      }
      return { type: 'plane', id, P: [xs, y0, z0], n: [1, 0, 0], clip: { kind: 'poly', pts3: up.concat(dn.reverse()) }, optics: { interaction: 'absorb' } };
    };
    // edges on the shield (y): right of the road = y > 0. Each angle v images to a top edge z = −f·tan(v).
    const yRn = f * tanD(S.elbowAtDeg);                   // near-right elbow starts
    const yRf = Math.max(yRn + 1e-3, f * tanD(S.farRightAtDeg));  // far-right step starts
    const yLf = Math.min(-1e-3, -f * tanD(S.farLeftAtDeg));       // far-left step starts (y < 0 = left of the road)
    const zCut = f * tanD(S.cutoffDeg);
    const zRn = -f * tanD(S.elbowDeg), zRf = -f * tanD(S.farRightDeg), zLf = -f * tanD(S.farLeftDeg);
    surfaces.push(piece(yLf, yRn, zCut, 'shield-centre'));
    surfaces.push(piece(-Rs - 1, yLf, zLf, 'shield-left-far'));
    surfaces.push(piece(yRn, yRf, zRn, 'shield-right-near'));
    surfaces.push(piece(yRf, Rs + 1, zRf, 'shield-right-far'));

    // forward cap disc: absorbs the direct light the bowl does not reach
    surfaces.push({
      type: 'plane', id: 'cap', P: [x0 + S.capX, y0, z0], n: [1, 0, 0],
      clip: { kind: 'disc', r: S.capX * tanD(S.capAngleDeg) }, optics: { interaction: 'absorb' },
    });

    // lens: aspheric entrance (faces the shield), flat exit (faces the road)
    surfaces.push({
      type: 'lens', id: 'lens', O: [xL, y0, z0], W: [1, 0, 0], r: RL, ior: IOR,
      front: { z: 0, R: (IOR - 1) * f, k: -IOR * IOR },
      back: { z: t },
    });

    if (!(xL + t < xFront - 1) || !(xBack + 2 < rearVertex)) notes.push('housing too short for this lamp');
    notes.push('bowl F2 x=' + F2.toFixed(1) + ' a=' + a.toFixed(1) + ' b=' + b.toFixed(1) + '; shield x=' + xs.toFixed(1) +
      ' centre ' + zCut.toFixed(2) + ' near-right ' + zRn.toFixed(2) + ' far-right ' + zRf.toFixed(2) + ' far-left ' + zLf.toFixed(2) +
      '; lens x=' + xL.toFixed(1) + '..' + (xL + t).toFixed(1) + ' f=' + f.toFixed(1) + ' R=' + RL.toFixed(1));
    return { surfaces, notes, S };
  }

  // regulation penalty from the report's rows: a failed row costs 1 + its relative shortfall (capped), an unsure row a
  // quarter, and the bench's supplemental points half of that. Lower is better; 0 = every row clears with no doubt.
  function penalty(rows) {
    let p = 0;
    for (const r of rows || []) {
      const w = /\(bench\)/.test(r.name) ? 0.5 : 1;
      if (r.verdict === 'fail') {
        const d = Math.abs(r.value - r.bound) / Math.max(Math.abs(r.bound), 1e-9);
        p += w * (1 + Math.min(3, d));
      } else if (r.verdict === 'unsure') p += w * 0.25;
    }
    return p;
  }

  // coordinate search: each dimension in turn over its values, keep the best, two rounds. Deterministic.
  const SEARCH = [
    { key: 'kGap', values: [0.15, 0.2, 0.27, 0.35] },
    { key: 'cutoffDeg', values: [0.3, 0.5, 0.7] },
    { key: 'elbowDeg', values: [-0.5, 0, 0.5, 1] },
    { key: 'farRightDeg', values: [-0.5, 1, 2, 3, 4, 6] },
    { key: 'farRightAtDeg', values: [2, 3, 4, 6] },
    { key: 'farLeftDeg', values: [-0.5, 0.5, 1, 1.5, 2, 3] },
    { key: 'farLeftAtDeg', values: [2, 3, 4, 6] },
  ];

  RF.Solvers.register({
    id: 'projector-hl', name: 'Projector low beam (bowl + shield + aspheric lens)', version: '0.2',
    modes: ['paint'],
    settings: [
      { key: 'kF', label: 'Bowl focus F2 (× housing radius, from the bulb)', type: 'number', min: 0.5, max: 4, step: 0.01, default: DEFAULTS.kF },
      { key: 'kB', label: 'Bowl radius (× housing radius)', type: 'number', min: 0.2, max: 1, step: 0.01, default: DEFAULTS.kB },
      { key: 'kGap', label: 'Shield gap in front of F2 (× housing radius)', type: 'number', min: 0, max: 1, step: 0.01, default: DEFAULTS.kGap },
      { key: 'kF_lens', label: 'Lens focal length (× housing radius)', type: 'number', min: 0.2, max: 2, step: 0.01, default: DEFAULTS.kF_lens },
      { key: 'kRL', label: 'Lens radius (× housing radius)', type: 'number', min: 0.3, max: 0.98, step: 0.01, default: DEFAULTS.kRL },
      { key: 'tLens', label: 'Lens thickness floor (mm)', type: 'number', min: 0, max: 20, step: 0.5, default: DEFAULTS.tLens },
      { key: 'bowlInner', label: 'Bowl inner radius (× bowl radius)', type: 'number', min: 0, max: 0.9, step: 0.01, default: DEFAULTS.bowlInner },
      { key: 'cutoffDeg', label: 'Cut-off angle below horizon (deg)', type: 'number', min: 0, max: 3, step: 0.05, default: DEFAULTS.cutoffDeg },
      { key: 'elbowDeg', label: 'Near-right cut-off (deg, + = above horizon; −0.5 = none)', type: 'number', min: -3, max: 10, step: 0.1, default: DEFAULTS.elbowDeg },
      { key: 'elbowAtDeg', label: 'Near-right step starts (deg right)', type: 'number', min: 0, max: 10, step: 0.1, default: DEFAULTS.elbowAtDeg },
      { key: 'farRightDeg', label: 'Far-right cut-off (deg; −0.5 = none)', type: 'number', min: -3, max: 10, step: 0.1, default: DEFAULTS.farRightDeg },
      { key: 'farRightAtDeg', label: 'Far-right step starts (deg right)', type: 'number', min: 0, max: 15, step: 0.1, default: DEFAULTS.farRightAtDeg },
      { key: 'farLeftDeg', label: 'Far-left cut-off (deg; −0.5 = none)', type: 'number', min: -3, max: 10, step: 0.1, default: DEFAULTS.farLeftDeg },
      { key: 'farLeftAtDeg', label: 'Far-left step starts (deg left)', type: 'number', min: 0, max: 15, step: 0.1, default: DEFAULTS.farLeftAtDeg },
      { key: 'capX', label: 'Forward cap disc: distance ahead of the bulb (mm)', type: 'number', min: 1, max: 30, step: 0.1, default: DEFAULTS.capX },
      { key: 'capAngleDeg', label: 'Forward cap disc: cone it blocks (deg)', type: 'number', min: 0, max: 80, step: 0.5, default: DEFAULTS.capAngleDeg },
      { key: 'searchRays', label: 'Search: rays per candidate', type: 'number', min: 50000, max: 1000000, step: 50000, default: 200000 },
      { key: 'search', label: 'Search: 1 = tune the shield with traces, 0 = use the settings as given', type: 'number', min: 0, max: 1, step: 1, default: 1 },
    ],
    solve(input, settings, tools) {
      const base = Object.assign({}, DEFAULTS, settings || {});
      const canTrace = tools && typeof tools.trace === 'function';
      if (!canTrace || !base.search) {
        const out = lamp(input, base);
        return { surfaces: out.surfaces, notes: out.notes.join('; ') };
      }
      const judge = (S) => {
        const out = lamp(input, S);
        const tr = tools.trace(out.surfaces, { rays: base.searchRays, spec: true, bounces: BOUNCES });
        return { S, out, pen: tr.spec ? penalty(tr.spec.rows) : Infinity, tr };
      };
      let best = judge(base), evals = 1;
      for (let round = 0; round < 2; round++) {
        for (const dim of SEARCH) {
          for (const v of dim.values) {
            if (best.S[dim.key] === v) continue;
            const cand = judge(Object.assign({}, best.S, { [dim.key]: v })); evals++;
            if (cand.pen < best.pen) best = cand;
          }
        }
      }
      const notes = best.out.notes.concat(['search: ' + evals + ' candidates, penalty ' + best.pen.toFixed(3)]);
      return { surfaces: best.out.surfaces, notes: notes.join('; ') };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
