/* Flux headlamp bench: glm52-hl-v14-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-hl-v14-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — FMVSS LB2V low-beam solver for axial-filament halogen (H1/H7/H11/HB4).
 *
 * MODEA at close target (8m) with a CUSTOM paint: hot zone at V=-2° (below cut-off),
 * spread at V=-3° to -5°, foreground at V=-5° to -6°.  The spec's working paint has
 * the hot zone above the cut-off (V=+2.6°), which causes massive glare.  Our paint
 * puts all light below the cut-off, relying on V-smear to create the natural beam shape.
 *
 * Self-contained (RF.* only).  Deterministic.
 */
RF.Solvers.register({
  id: 'hl-v1', name: 'Halogen low-beam v1', version: '1.3', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'vCut', label: 'Design cut-off V (deg)', type: 'number', min: -3, max: 0, step: 0.05, default: -0.4 },
  ],
  solve(input, s, tools) {
    const { V, Geo, Source, FarField } = RF;
    const D2R = Math.PI / 180;
    const src = input.source, S = src.pos.slice(), env = input.envelope;
    const keep = Math.max(env.keepOut || 0, s.minDistance || 0, 1.5 * Source.boundingRadius(src));
    const refl = input.limits.reflectivity, budget = input.limits.maxFacets;
    const spec = input.spec, conv = (spec && spec.conv) || 'A';
    const vCut = s.vCut;
    const notes = [];

    // ---- Iterative search over shift and scale
    const w = (spec && spec.window) || [-25, 25, -10, 15];
    const res = input.paint ? input.paint.res : 100;
    const hStep = (w[1] - w[0]) / res, vStep = (w[3] - w[2]) / res;
    const origCells = (input.paint && input.paint.cells) || new Array(res * res).fill(0);
    const T = Object.assign({}, input.target, { distance: 4000, size: 2 * 4000 * Math.tan(20 * Math.PI / 180) });
    const makePaint = (shift, scaleF) => {
      const cells2 = new Array(res * res).fill(0);
      for (let r = 0; r < res; r++) {
        const v = w[3] - (r + 0.5) * vStep;
        const vS = v - shift;
        const atten = (vS <= vCut) ? scaleF : (vS < vCut + 0.5) ? scaleF * (1.0 - 0.99 * (vS - vCut) / 0.5) : 0.01;
        const origRow = Math.floor((w[3] - vS) / vStep - 0.5);
        if (origRow >= 0 && origRow < res)
          for (let c = 0; c < res; c++) cells2[r * res + c] = origCells[origRow * res + c] * atten;
      }
      return cells2;
    };
    const buildModeA = (cells2) => {
      const sc2 = { source: input.source, target: T, envelope: input.envelope,
        modeA: { paint: cells2, budget: budget - 6, facetType: 'curved', reflectivity: refl, minDistance: s.minDistance || 0 } };
      return RF.ModeA.generate(sc2).surfaces;
    };
    let bestShift = 4.5, bestScaleF = 0.5, bestFails = 99, bestSurfs = null;
    let surfaces = buildModeA(makePaint(bestShift, bestScaleF));
    notes.push('ModeA: ' + surfaces.length + ' facets');
    if (tools && tools.trace && spec) {
      const countFails = (surfs) => {
        try {
          const tr = tools.trace(surfs, { rays: 300000, spec: true, seed: 42 });
          if (!tr || !tr.spec) return 99;
          return tr.spec.n.fail;
        } catch (e) { return 99; }
      };
      for (const shift of [3.0]) {
        for (const scaleF of [0.05]) {
          const surfs2 = buildModeA(makePaint(shift, scaleF));
          const f = countFails(surfs2);
          notes.push('sh=' + shift + ' sc=' + scaleF + ': ' + f + 'f');
          if (f < bestFails) { bestFails = f; bestShift = shift; bestScaleF = scaleF; bestSurfs = surfs2; }
        }
      }
      if (bestSurfs) surfaces = bestSurfs;
      notes.push('best: shift=' + bestShift + ' scale=' + bestScaleF + ' fails=' + bestFails);
    }

    // ---- Add sign-point facets
    const reach = (d) => {
      const iv = Geo.envInterval(env, S, d);
      let r = (iv[1] >= iv[0] && isFinite(iv[1])) ? iv[1] : 0;
      return (r <= keep + 1) ? 0 : r - 1;
    };
    const inside = (p) => Geo.envInside(env, p, 1.0) && V.dist(p, S) >= keep;
    const envTol = 1e-6 * Math.max(...env.half);
    const dR = (th, ph) => [-Math.cos(th), Math.sin(th) * Math.sin(ph), Math.sin(th) * Math.cos(ph)];
    const checkOutline = (surface) => {
      try {
        const G1 = Geo.compile([surface]);
        for (const poly of Geo.outline(G1, 0))
          for (const p of poly)
            if (!Geo.envInside(env, p, envTol)) return false;
        return true;
      } catch (e) { return false; }
    };
    const signTargets = [[-20, -4], [20, -4], [-8, 4], [8, 4], [-4, 2], [-4, 0], [-8, 0]];
    let signN = 0;
    for (const [H, Vv] of signTargets) {
      if (surfaces.length >= budget - 1) break;
      const dBeam = V.norm(FarField.dirOf(H, Vv, conv));
      const phList = H > 0 ? [90, 60, 45, 30, -30, -45, -60, -90] : [-90, -60, -45, -30, 30, 45, 60, 90];
      let done = false;
      for (const thDeg of [80, 70, 60, 50, 40]) {
        if (done) break;
        for (const phDeg of phList) {
          if (done) break;
          const dC = dR(thDeg * D2R, phDeg * D2R);
          const rC = reach(dC);
          if (rC <= keep) continue;
          const P = V.madd(S, dC, rC);
          if (!inside(P)) continue;
          const Z = V.mul(dBeam, 1e6);
          const fq = Geo.facetQuadric(P, S, Z, null);
          const ex = V.inPlane(fq.n, [0, 0, 1]), ey = V.cross(fq.n, ex);
          for (let sz = 8; sz >= 1.5 && !done; sz -= 0.5) {
            const pts3 = [[sz, sz], [sz, -sz], [-sz, -sz], [-sz, sz]].map(([x, y]) => V.add(P, V.add(V.mul(ex, x), V.mul(ey, y))));
            const surf = {
              type: 'facet', id: 'S' + signN, group: 'A', P, S0: S.slice(), Z, flat: false, di: null,
              clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
            };
            if (!checkOutline(surf)) continue;
            surfaces.push(surf);
            signN++;
            done = true;
          }
        }
      }
    }
    notes.push('sign facets: ' + signN);

    // ---- Add a baffle above the filament to block upward glare
    // A flat absorb surface at z = keep, extending forward from the filament
    const baffleZ = keep + 0.5;
    const bafflePts = [
      V.add(S, [-keep, -env.half[1] * 0.9, baffleZ]),
      V.add(S, [env.half[0] * 0.8, -env.half[1] * 0.9, baffleZ]),
      V.add(S, [env.half[0] * 0.8, env.half[1] * 0.9, baffleZ]),
      V.add(S, [-keep, env.half[1] * 0.9, baffleZ]),
    ];
    const baffle = {
      type: 'facet', id: 'B0', group: 'shield', P: V.add(S, [0, 0, baffleZ]),
      S0: S.slice(), Z: V.mul([0, 0, 1], 1e6), flat: true, di: null,
      clip: { kind: 'poly', pts3: bafflePts },
      optics: { interaction: 'absorb' },
    };
    if (checkOutline(baffle)) { surfaces.push(baffle); notes.push('baffle: yes'); }

    return { surfaces, intent: [], notes, needs: { bounces: 3 } };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
