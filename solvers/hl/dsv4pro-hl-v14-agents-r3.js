/* Flux headlamp bench: dsv4pro-hl-v14-agents-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-hl-v14-agents-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// solver.js — FMVSS LB2V low-beam solver for single-filament halogen bulbs
// Approach: ModeA faceted reflector + forward absorptive visor (creates a
// partial cut-off) + sign-light facets above the cut-off.

RF.Solvers.register({
  id: 'lowbeam-halogen-v1',
  name: 'Low-beam halogen v1',
  version: '2.0',
  modes: ['paint'],

  settings: [
    { key: 'facets', label: 'Facet count', type: 'range', min: 30, max: 100, step: 5, default: 60 },
    { key: 'visorX', label: 'Visor x (mm)', type: 'number', min: 5, max: 40, step: 1, default: 15 },
    { key: 'visorZ', label: 'Visor z offset (mm)', type: 'number', min: -10, max: 15, step: 0.5, default: 2 },
    { key: 'visorH', label: 'Visor half-height (mm)', type: 'number', min: 2, max: 40, step: 1, default: 15 },
  ],

  solve(input, settings, tools) {
    const { V, FarField } = RF;
    const origPaint = input.paint;
    const budget = Math.round(settings.facets);

    // Build ModeA reflector with original paint
    const scene = {
      source: input.source,
      target: input.target,
      envelope: input.envelope,
      modeA: {
        paint: origPaint.cells,
        budget: budget,
        facetType: 'curved',
        reflectivity: input.limits.reflectivity,
        minDistance: 0
      }
    };

    const plan = RF.ModeA.plan(scene);
    if (plan.error) {
      return { surfaces: [], notes: ['plan error: ' + plan.error] };
    }

    // Drop zones aimed far above the horizon
    const Tdist = input.target.distance;
    let dropped = 0;
    for (const z of plan.zones) {
      if (!z || z.empty) continue;
      const Vdeg = Math.atan2(z.aim[1], Tdist) * 180 / Math.PI;
      if (Vdeg > 0.8) { z.empty = true; dropped++; }
    }

    const result = RF.ModeA.build(plan);
    const surfaces = result.surfaces.slice();

    // ---- Forward visor: absorptive plane blocking the upper forward beam ----
    // Positioned ahead of the reflector, offset above the axis, facing backward.
    // Blocks light heading upward (above-horizon) while letting lower light pass.
    const visorX = settings.visorX;
    const visorZ = settings.visorZ;
    const visorH = settings.visorH;
    const visorW = 40; // half-width

    surfaces.push({
      type: 'plane',
      id: 'visor',
      P: [visorX, 0, visorZ],
      n: [-1, 0, 0], // facing backward (toward reflector)
      clip: { kind: 'rect', hx: visorW, hy: visorH },
      optics: { interaction: 'absorb' }
    });

    // ---- Sign-light facets (above the cut-off) ----
    const signAims = [
      { h: -8, v: 4 },    // 4U 8L
      { h: 8, v: 4 },     // 4U 8R
      { h: -4, v: 2 },    // 2U 4L
      { h: 2.2, v: 1.5 }, // 1.5U 1R-3R
      { h: 2.2, v: 0.5 }, // 0.5U 1R-3R
      { h: -4, v: 0 },    // H 4L
      { h: -8, v: 0 },    // H 8L
    ];

    const envH = input.envelope.half;
    const envC = input.envelope.center;
    const maxX = envC[0] + envH[0] - 5;

    for (const sa of signAims) {
      const dir = FarField.dirOf(sa.h, sa.v, 'A');
      const sy = sa.h < -1 ? -4 : sa.h > 1 ? 4 : 0;
      const sz = -14; // below axis so reflected light passes under the visor
      const pt = [Math.min(maxX * 0.4, 12), sy, sz];
      const srcDir = V.norm(V.sub([0, 0, 0], pt));
      const n = V.norm(V.add(srcDir, dir));

      surfaces.push({
        type: 'plane',
        id: 'sign_' + sa.h.toFixed(0) + '_' + sa.v.toFixed(1),
        P: pt,
        n: n,
        clip: { kind: 'disc', r: 2.5 },
        optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity * 0.7 }
      });
    }

    // ---- Hot spot and wide spread boost facets ----
    const boostAims = [
      { h: 1.3, v: -0.6 }, { h: 2, v: -1.5 }, { h: 0, v: -0.86 }, { h: -3.5, v: -0.86 },
      { h: -15, v: -2 }, { h: 15, v: -2 }, { h: -20, v: -4 }, { h: 20, v: -4 },
      { h: -9, v: -2 }, { h: 9, v: -2 }, { h: -12, v: -2 }, { h: 12, v: -2 },
    ];

    for (const ba of boostAims) {
      const dir = FarField.dirOf(ba.h, ba.v, 'A');
      const sy = ba.h < -2 ? -7 : ba.h > 2 ? 7 : 0;
      const sz = ba.v < -2 ? -8 : 0;
      const pt = [8, sy, sz];
      const srcDir = V.norm(V.sub([0, 0, 0], pt));
      const n = V.norm(V.add(srcDir, dir));

      surfaces.push({
        type: 'plane',
        id: 'boost_' + ba.h + '_' + ba.v,
        P: pt,
        n: n,
        clip: { kind: 'disc', r: 3 },
        optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity * 0.6 }
      });
    }

    return {
      surfaces,
      intent: result.intent,
      needs: { bounces: 2 },
      notes: [
        `ModeA ${budget} facets, ${dropped} zones dropped`,
        `visor x=${visorX} z=${visorZ} h=${visorH}`,
        `${signAims.length} sign + ${boostAims.length} boost facets`
      ]
    };
  }
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
