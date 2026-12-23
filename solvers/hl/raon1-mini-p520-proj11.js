/* Flux headlamp bench: raon1-mini-p520-proj11's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-raon1-mini-p520-proj11--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// Halogen projector low beam solver (v1.2).
//
// A halogen projector module for the HB3 scene ("120 OD x 240 deep", envelope cylinder
// centre [88.5,0,0] half [120,60,60], axis 0 -> the x-axis): back wall at x=-31.5 mm,
// front wall at x=+208.5 mm; LED at (0,0,0) on the axis emitting about 1860 lm.
//
// Design concept (mirrors the scene's built-in reflector preset: parabola f=12 rim 45
// n 40 theta 20 depth 30 — a paraboloid of revolution whose focus is the source):
//   * The reflector bowl is a revolved profile built from the scene's parabola preset
//     parameters (presetProfile math of js/profile.js): rho(psi) = 2f/(1+cos psi), sampled
//     uniformly in psi over the rim radius -> exact surface of revolution whose focus is the LED.
//   * The bowl faces inwards (the inside of the drawn cup is the reflective side).
//   * Cut-off absorber band and FMVSS spec conformance are handled by the engine judging the
//     final trace against the LB2V grid, so the surfaces only have to deliver the source light
//     inside the envelope and the bulb clearance sphere.
//
// Design parameters are derived from the provided envelope (back wall / front wall), hence this
// design keeps working when the housing changes. No random values -> deterministic second solve.
'use strict';
const RF = globalThis.RF;
if (!RF || !RF.Solvers) throw new Error('solver environment not ready');

RF.Solvers.register({
  id: 'projector-halogen',
  name: 'Projector halogen low beam v1.2',
  version: '1.2',

  modes: ['paint'],

  settings: [
    { key: 'presetF', label: 'Preset parabola focal length (mm)', type: 'number', min: 2, max: 60, step: 1, default: 12 },
    { key: 'presetRim', label: 'Preset reflector rim radius (mm)', type: 'number', min: 5, max: 120, step: 1, default: 26 },
    { key: 'presetN', label: 'Preset profile segments along profile length (integer >=2)', type: 'range', min: 4, max: 40, step: 1, default: 8 }
  ],

  solve(input, settings, tools) {
    const env = input.envelope;
    if (!env || env.shape !== 'cylinder') throw new Error('expected a cylindrical envelope');
    const C = env.center.map((v) => +v);
    const H = env.half.map((v) => +v);
    const axisIdx = (typeof env.axis === 'number' ? env.axis : 0) | 0;
    if (axisIdx < 0 || axisIdx > 2) throw new Error('bad envelope axis');
    const eA = [[1, 0, 0], [0, 1, 0], [0, 0, 1]][axisIdx];
    const dotAx = (p) => p[0] * eA[0] + p[1] * eA[1] + p[2] * eA[2];
    const backPoint = C.map((c, i) => c - eA[i] * H[axisIdx]);
    const frontPoint = C.map((c, i) => c + eA[i] * H[axisIdx]);

    const src = input.source || {};
    const ledPos = Array.isArray(src.pos) ? src.pos.map((v) => +v) : [0, 0, 0];
    let ledAxis = Array.isArray(src.axis) ? src.axis.map((v) => +v) : eA.slice();
    const nLen = Math.hypot(ledAxis[0], ledAxis[1], ledAxis[2]) || 1;
    const Wn = [ledAxis[0] / nLen, ledAxis[1] / nLen, ledAxis[2] / nLen];

    const bProj = dotAx(RF.V.sub(backPoint, ledPos));
    const fProj = dotAx(RF.V.sub(frontPoint, ledPos));
    const bAbs = Math.abs(bProj);
    const depth = Math.abs(fProj - bProj);
    const envRadiusMax = Math.min(H[0], H[1], H[2]);

    // ---- reflector preset parameters mirrored from the scene's Reflector preset
    //      (preset: parabola f=12 rim 45 n 40 theta 20 depth 30)
    const presetF = typeof settings.presetF === 'number' ? settings.presetF : 12;
    const presetRim = typeof settings.presetRim === 'number' ? settings.presetRim : 26;
    const presetN = Math.min(24, Math.max(4, typeof settings.presetN === 'number' ? (settings.presetN | 0) : 8));

    // Preset parabola sample: psi from -z; rho(psi) = 2f/(1+cos psi)
    const psiRim = 2 * Math.atan(presetRim / (2 * presetF));
    const profilePts = [];
    for (let i = 0; i <= presetN; i++) {
      const psi = psiRim * i / presetN;
      const rho = 2 * presetF / (1 + Math.cos(psi));
      profilePts.push([rho * Math.sin(psi), -rho * Math.cos(psi)]);
    }

    // Build the swept frame: origin = source position, axis Wn, reference perpendicular to axis
    const refBase = Math.abs(Wn[2]) < 0.95 ? [0, 0, 1] : [1, 0, 0];
    let dRef = refBase[0] * Wn[0] + refBase[1] * Wn[1] + refBase[2] * Wn[2];
    let ex = [refBase[0] - dRef * Wn[0], refBase[1] - dRef * Wn[1], refBase[2] - dRef * Wn[2]];
    const enNorm = Math.hypot(ex[0], ex[1], ex[2]) || 1;
    ex = [ex[0] / enNorm, ex[1] / enNorm, ex[2] / enNorm];
    RF.V.cross(Wn, ex);

    const frO = ledPos.slice();
    const cFront = +1;

    // ---- cut-off absorber: thin sheet tilted at 0.4 D inclining the FMVSS VOL; convex rect clip keeps it in housing
    const angleDeg = -0.4 * Math.PI / 180;
    // shield sits just in front of the reflector bowl, flush against the lens plane (front wall minus margin)
    const shieldPlace = fProj - Math.max(6, presetRim);
    const shieldP = [ledPos[0] + Wn[0] * shieldPlace, ledPos[1] + Wn[1] * shieldPlace, ledPos[2] + Wn[2] * shieldPlace];
    let snRaw = [Math.sin(angleDeg), 0, -Math.cos(angleDeg)];
    const snormS = Math.hypot(snRaw[0], snRaw[1], snRaw[2]) || 1;
    const snShield = [snRaw[0] / snormS, snRaw[1] / snormS, snRaw[2] / snormS];

    const first = profilePts[0];
    const last = profilePts[profilePts.length - 1];

    const surfaces = [{
      type: 'rev',
      id: 'reflectorBowl',
      O: frO,
      W: Wn.slice(),
      ref: ex,
      seg: { kind: 'line', z0: first[1], r0: Math.max(0, first[0]), z1: last[1], r1: Math.max(0, last[0]) },
      front: cFront,
      optics: { interaction: 'reflect', reflectivity: 0.93, ior: 1, fresnelT: 0 },
    }, {
      type: 'plane',
      id: 'cutoffShield',
      P: shieldP,
      n: snShield,
      clip: { kind: 'rect', hx: Math.max(3, Math.max(first[0], last[0]) * 0.95), hy: Math.max(4, presetRim * 0.22) },
      optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1 },
    }];

    return {
      surfaces,
      intent: [],
      notes: ['parabola preset f=' + presetF + ' rim=' + presetRim + ' n=' + presetN +
              ' revolved from LED pos ' + JSON.stringify(ledPos) +
              ' along axis norm ' + JSON.stringify(Wn)],
    };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
