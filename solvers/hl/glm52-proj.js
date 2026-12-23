/* Flux headlamp bench: glm52-proj's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-proj--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// solver.js — direct freeform halogen low beam (v0.5)
// Paraboloid facets (di=Inf) via ModeA, no lens, no shield.
// The filament's finite size creates a natural smear that lights sign points above horizon.
// Paint: hot24w2 — concentrated hot zone (weight 24) + moderate wide spread (weight 2).
RF.Solvers.register({
  id: 'freeform-hl', name: 'Direct freeform halogen low beam', version: '0.5', modes: ['paint'],
  settings: [
    { key: 'D', label: 'Target distance (mm)', type: 'number', min: 1000, max: 20000, step: 500, default: 5000 },
    { key: 'hotW', label: 'Hot zone weight', type: 'number', min: 10, max: 40, step: 1, default: 24 },
    { key: 'wideW', label: 'Wide spread weight', type: 'number', min: 0.5, max: 5, step: 0.5, default: 2.0 },
  ],
  solve(input, s, tools) {
    const RF = globalThis.RF;
    const { V, Geo, ModeA, Solver, Engine } = RF;
    const env = input.envelope;
    const refl = input.limits.reflectivity;
    const maxFacets = input.limits.maxFacets;
    const D = s.D, hotW = s.hotW, wideW = s.wideW;
    const D2R = Math.PI / 180;

    // Paint in angular (H,V) coordinates on the target plane at distance D.
    // H = horizontal angle (deg), V = vertical angle (deg). V<0 = below horizon (road).
    const Hmax = 25, Vmax = 8;
    const size = 2 * Math.max(Hmax * D * D2R, Vmax * D * D2R);
    const res = 120;
    const cellU = size / res;
    const paint = new Array(res * res).fill(0);
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const u = -size/2 + (i + 0.5) * cellU;
        const v = -size/2 + (j + 0.5) * cellU;
        const H = u / D / D2R, V = v / D / D2R;
        if (V >= 0) { paint[j * res + i] = 0; continue; }
        const aH = Math.abs(H), aV = Math.abs(V);
        let w = 0;
        if (H > -1 && H < 5 && aV > 0.5 && aV < 1.5) w = hotW;
        else if (aH < 4 && aV > 0.5 && aV < 1.5) w = hotW * 0.55;
        else if (aH < 8 && aV > 0.8 && aV < 2) w = 5;
        else if (aH < 14 && aV > 1 && aV < 3) w = 3;
        else if (aH < 22 && aV > 2 && aV < 5) w = wideW;
        paint[j * res + i] = w;
      }
    }

    // ModeA plan: partition source emission into facets
    const scene = {
      source: input.source, envelope: env,
      target: { distance: D, size, res, tiltX: 0, tiltY: 0, aim: [D, 0, 0] },
      modeA: { paint, budget: maxFacets, facetType: 'curved', reflectivity: refl, minDistance: 0 }
    };
    const plan = ModeA.plan(scene);
    if (plan.error) return { surfaces: [], notes: [plan.error] };

    const T = plan.T, S = plan.S, F = plan.F, Itot = plan.Itot;
    const keep = Math.max(env.keepOut || 0, 1.5 * (input.source.radius || 1));
    const surfaces = [];
    for (let idx = 0; idx < plan.items.length; idx++) {
      const it = plan.items[idx];
      const z = plan.zones[idx];
      if (!z || z.empty) continue;
      const Z = Engine.targetUVtoWorld(T, z.aim[0], z.aim[1]);
      const cornerDirs = [[it.ta, it.pa], [it.tb, it.pa], [it.tb, it.pb], [it.ta, it.pb]].map(([t, p]) => Solver.dirOf(F, t, p));
      let built = null;
      for (let shrink = 1; shrink >= 0.35 && !built; shrink *= 0.95) {
        const P = V.madd(S, it.dir, it.rc * shrink);
        const di = Infinity;  // paraboloid: collimates to infinity
        const cq = Geo.facetQuadric(P, S, Z, di);
        const pts3 = cornerDirs.map((dd) => {
          const roots = Geo.quadricRay(cq.A, cq.b, P, S, dd).filter((t) => t > 0);
          if (!roots.length) return null;
          const want = V.dist(S, V.madd(S, dd, V.dist(S, P)));
          const t = roots.reduce((m, x) => (Math.abs(x - want) < Math.abs(m - want) ? x : m), Infinity);
          return V.madd(S, dd, t);
        });
        if (pts3.some((p) => !p)) continue;
        if (!pts3.every((p) => Geo.envInside(env, p, 1e-9) && V.dist(p, S) >= keep * (1 - 1e-9))) continue;
        if (!Geo.envInside(env, P, 1e-9)) continue;
        built = { P, pts3, di };
      }
      if (!built) continue;
      surfaces.push({
        type: 'facet', id: 'A' + idx, group: 'A', P: built.P, S0: S.slice(), Z, flat: false, di: built.di,
        clip: { kind: 'poly', pts3: built.pts3 },
        optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
        info: { zone: idx, flux: it.w / Itot }
      });
    }

    return { surfaces, needs: { bounces: 3 }, notes: ['facets: ' + surfaces.length] };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
