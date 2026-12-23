/* Flux headlamp bench: glm52-proj-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-proj-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — halogen projector low-beam solver.
 * Revolved ellipsoid reflector bowl + absorbing shield at the 2nd focal plane (edge at z=0) +
 * aspheric lens with cylindrical exit face (H spread) + cap disc. The lens inverts the focal plane:
 * blocking z<0 darkens the upper far field. Tilt 0.5° puts the cut-off near V=-0.5°.
 *
 * The cylinder spreads H but introduces V smear (coupling between H curvature and ray V angle).
 * aLensF=1.0 (max aperture) gives the best balance: enough H spread for supplemental pass,
 * fewest hard fails. Feedback sweeps cxExit at 500k rays to confirm the choice. */
RF.Solvers.register({
  id: 'proj-hl', name: 'Projector low beam', version: '0.8', modes: ['paint'],
  settings: [
    { key: 'cxExit', label: 'Exit-face H curvature (1/mm)', type: 'number', min: -0.03, max: 0, step: 0.001, default: -0.025 },
    { key: 'aLensF', label: 'Lens aperture factor', type: 'number', min: 0.3, max: 1, step: 0.05, default: 1.0 },
  ],
  solve(input, s, tools) {
    const V = RF.V, Geo = RF.Geo;
    const src = input.source, env = input.envelope;
    const refl = input.limits.reflectivity;
    const n = 1.49, D2R = Math.PI / 180;

    const cx0 = env.center[0], hx = env.half[0], Renv = Math.min(env.half[1], env.half[2]);
    const xBack = cx0 - hx, xFront = cx0 + hx;
    const S = src.pos.slice();
    const ax = [1, 0, 0];

    const frontRoom = xFront - S[0];
    const dS = Math.max(20, Math.min(0.27 * frontRoom, 0.45 * (frontRoom + (S[0] - xBack))));
    const f = Math.max(20, Math.min(0.40 * frontRoom, dS));
    const Rlens = (n - 1) * f, klens = -n * n;
    const f1 = S[0], f2 = S[0] + dS, xce = (f1 + f2) / 2, cE = dS / 2;
    const aMinusC = Math.max(10, (S[0] - xBack) - 3);
    const aE = cE + aMinusC;
    const bE = Math.sqrt(aE * aE - cE * cE);
    const RE = bE * bE / aE, kE = -(cE * cE) / (aE * aE);
    const zvE = xce - aE;
    const r0 = Math.max(4, src.radius || 2);
    const rMax = Math.min(bE * 0.98, Renv * 0.95);
    const tilt = 0.5 * D2R;
    const rot = (p) => V.rotate(p, [0, 1, 0], tilt);
    const GLASS = { interaction: 'refract', reflectivity: refl, ior: n, fresnelT: 0.96, twoSided: false };
    const ABSORB = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
    const REFLECT = { interaction: 'reflect', reflectivity: refl, ior: 1, fresnelT: 1, twoSided: false };
    const xShield = S[0] + dS;
    const xLensV = S[0] + dS + f;
    const Oref = [S[0] + zvE, S[1], S[2]];
    const Olv = [xLensV, S[1], S[2]];
    const capDist = Math.max(8, 0.10 * dS), capR = Math.max(3.5, 0.05 * dS);

    // --- build surfaces for a given (cxExit, aLensF) ---
    function build(cxExit, aLensF) {
      const aLens = Math.min(Renv * 0.78, 42) * aLensF;
      const sag = Geo.conicSag(Rlens, klens, aLens), edge = 2, tlens = sag + edge;
      const surfs = [];
      surfs.push({ type: 'rev', id: 'refl', O: rot(Oref), W: rot(ax.slice()), ref: rot([0, 0, 1]),
        seg: { kind: 'conic', zv: 0, R: RE, k: kE, r0: r0, r1: rMax }, front: -1, optics: REFLECT });
      const sHalf = Math.min(aLens, Renv * 0.62), szBot = -Math.min(aLens, Renv * 0.62);
      const shieldPts = [[xShield, -sHalf, szBot], [xShield, sHalf, szBot], [xShield, sHalf, 0], [xShield, -sHalf, 0]].map(rot);
      surfs.push({ type: 'plane', id: 'shield', P: rot([xShield, 0, -1]), n: rot([1, 0, 0]),
        clip: { kind: 'poly', pts3: shieldPts }, optics: ABSORB });
      surfs.push({ type: 'plane', id: 'cap', P: rot([S[0] + capDist, 0, 0]), n: rot([1, 0, 0]),
        clip: { kind: 'disc', r: capR }, optics: ABSORB });
      surfs.push({ type: 'rev', id: 'lens1', O: rot(Olv), W: rot(ax.slice()), ref: rot([0, 0, 1]),
        seg: { kind: 'conic', zv: 0, R: Rlens, k: klens, r0: 0, r1: aLens }, front: 1, optics: GLASS });
      surfs.push({ type: 'quad', id: 'lens2', P: rot([xLensV + tlens, S[1], S[2]]), n: rot([1, 0, 0]), ref: rot([0, 1, 0]),
        clip: { kind: 'disc', r: aLens }, curv: [cxExit, 0, 0, 0], front: 1, optics: GLASS });
      surfs.push({ type: 'rev', id: 'lensEdge', O: rot(Olv), W: rot(ax.slice()), ref: rot([0, 0, 1]),
        seg: { kind: 'line', z0: sag, r0: aLens, z1: tlens, r1: aLens }, front: 1, optics: ABSORB });
      return surfs;
    }

    // feedback: sweep cxExit at aF=1.0, pick fewest fails at 500k rays
    let bestCx = -0.025, bestFails = 99, bestSurfs = null;
    if (tools && tools.trace) {
      for (const cx of [-0.020, -0.025, -0.030]) {
        const surfs = build(cx, 1.0);
        try {
          const t = tools.trace(surfs, { rays: 500000, spec: true });
          const ev = t.spec;
          const fails = ev.n.fail;
          if (fails < bestFails) { bestFails = fails; bestCx = cx; bestSurfs = surfs; }
        } catch (e) { /* ignore */ }
      }
    }
    const cxExit = bestSurfs ? bestCx : -0.025;
    const aLensF = 1.0;
    const surfaces = bestSurfs || build(-0.025, aLensF);

    return { surfaces, needs: { bounces: 3 }, notes: ['proj v0.8', 'dS=' + dS.toFixed(1) + ' f=' + f.toFixed(1) + ' cx=' + cxExit + ' aF=' + aLensF + ' fails=' + bestFails] };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
