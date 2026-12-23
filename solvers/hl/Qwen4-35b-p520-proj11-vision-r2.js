/* Flux headlamp bench: Qwen4-35b-p520-proj11-vision-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-Qwen4-35b-p520-proj11-vision-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// solver.js — halogen projector low-beam solver (US, FMVSS 108 LB2V), v1.1 bench.
//
// Architecture: ellipsoidal reflector (F1 = filament, F2 = shield plane) -> split cut-off shield at F2
// -> aspheric collimating lens (front hyperbola k=-n^2, R=(n-1)f, flat back). The lens inverts the caustic:
// caustic light above the axis exits below the horizon (the road wash); the shield's lower edge on the
// own side lets a band of caustic light exit just above the horizon (the FMVSS step-up).
//
// Deterministic: pure geometry, no RNG, no time. Same input -> same surfaces, bit for bit.
// Scale-invariant: the whole design is built in mm for the public scene and uniformly scaled to fit any
// envelope (angles are preserved, so the regulation behaviour is scale-invariant); the filament size does
// not scale, which is the residual weakness on small housings.
'use strict';

RF.Solvers.register({
  id: 'proj-halogen-us',
  name: 'Halogen projector, US low beam',
  version: '0.1',
  modes: ['paint'],
  settings: [
    { key: 'f2', label: 'Focal distance F1->F2 (mm)', type: 'number', min: 30, max: 120, step: 1, default: 50 },
    { key: 'bowlA', label: 'Bowl semi-major axis a (mm)', type: 'number', min: 26, max: 80, step: 0.5, default: 32 },
    { key: 'bowlR0', label: 'Bowl inner radius (mm)', type: 'number', min: 2, max: 20, step: 0.5, default: 5 },
    { key: 'bowlR1', label: 'Bowl rim radius (mm)', type: 'number', min: 5, max: 60, step: 0.5, default: 19 },
    { key: 'cutL', label: 'Cut-off edge height, oncoming side (mm)', type: 'number', min: -2, max: 2, step: 0.05, default: 0.35 },
    { key: 'cutR', label: 'Step-up edge height, own side (mm)', type: 'number', min: -4, max: 1, step: 0.05, default: -0.9 },
    { key: 'shieldHalf', label: 'Shield half width (mm)', type: 'number', min: 5, max: 50, step: 0.5, default: 20 },
    { key: 'lensF', label: 'Lens focal length (mm)', type: 'number', min: 20, max: 150, step: 1, default: 50 },
    { key: 'focusRatio', label: 'Effective focus / f (empirical)', type: 'number', min: 0.5, max: 1.2, step: 0.01, default: 0.95 },
    { key: 'lensR', label: 'Lens radius (mm)', type: 'number', min: 5, max: 50, step: 0.5, default: 20 },
    { key: 'lensT', label: 'Lens thickness (mm)', type: 'number', min: 1, max: 60, step: 0.5, default: 25 },
    { key: 'ior', label: 'Lens index', type: 'number', min: 1.3, max: 2.0, step: 0.01, default: 1.49 },
  ],

  solve(input, settings, tools) {
    const src = input.source || {}, env = input.envelope || {}, lim = input.limits || {};
    const refl = Number.isFinite(lim.reflectivity) ? lim.reflectivity : 0.9;
    const p0 = src.pos || [0, 0, 0];

    // ---- envelope frame: cylinder along x (axis 0). radius = min(half.y, half.z) ----
    const cx = env.center ? env.center[0] : 0;
    const hx = env.half ? env.half[0] : 120, hy = env.half ? env.half[1] : 60, hz = env.half ? env.half[2] : 60;
    const xBack = cx - hx, xFront = cx + hx;
    const envR = Math.min(hy, hz);
    const spaceFront = xFront - p0[0];          // room in front of the filament
    const spaceBack = p0[0] - xBack;            // room behind it

    // ---- uniform scale S: the design (lens back at +122.5 mm, bowl back at -6 mm, radius 21 mm)
    // fits with S = 1 for every real projector housing (80-180 mm across, 160-360 mm deep); shrink only
    // when the envelope is smaller. Angles are preserved under uniform scaling.
    const S = Math.max(0.3, Math.min(1,
      (spaceFront - 3) / 125.5,
      (spaceBack - 3) / 9,
      (envR - 2) / 21));

    const d = (settings.f2 || 50) * S;             // F1 -> F2 distance (shield plane)
    const a = (settings.bowlA || 32) * S;
    const r0 = (settings.bowlR0 || 5) * S;
    let r1 = (settings.bowlR1 || 19) * S;
    const c = d / 2;
    if (a <= c) throw new Error('bowl semi-major a must exceed F2 distance / 2');
    const b2 = a * a - c * c;
    const bMax = Math.sqrt(b2);                    // a conic segment is only defined out to b
    if (r1 > bMax) r1 = bMax * 0.999;
    if (r0 >= r1) throw new Error('bowl inner radius must be below the rim radius');

    const xs = d;                                  // shield plane at F2
    const zcL = (settings.cutL !== undefined ? settings.cutL : 0.35) * S;
    const zcR = (settings.cutR !== undefined ? settings.cutR : -0.9) * S;
    // Shield must cover the caustic (radius ~19 mm at S=1) but also stay inside the cylindrical
    // envelope. Its bottom corners (y = +-shx, z = zc - 2*shy) are the farthest points, so clamp the
    // half-width and half-height to the envelope radius with clearance. On the public housing (R=60)
    // the clamp is inactive; on narrow housings (R=40) it shrinks the shield, which still covers the
    // caustic (it only reaches ~18 mm) at the cost of a little stray light beside it.
    const envMargin = 2.5;
    const shx = Math.min((settings.shieldHalf || 20) * S, Math.max(2, envR - envMargin));
    const roomZ = Math.sqrt(Math.max(0, (envR - envMargin) * (envR - envMargin) - shx * shx));
    const shyMax = (Math.min(zcL, zcR) + roomZ) / 2;
    const shy = Math.max(1, Math.min(20 * S, shyMax));   // shield covers z in [zc-2*shy, zc]

    const n = settings.ior || 1.49;
    const f = (settings.lensF || 50) * S;
    const focusOff = (settings.focusRatio !== undefined ? settings.focusRatio : 0.95) * f;
    const rLens = (settings.lensR || 20) * S;
    const thick = (settings.lensT || 25) * S;

    // ---- reflector: rev conic, ellipsoid with F1 at the filament, F2 at [d,0,0] ----
    const reflector = {
      type: 'rev', id: 'reflector', O: [p0[0], p0[1], p0[2]], W: [1, 0, 0], ref: [0, 1, 0],
      seg: { kind: 'conic', zv: c - a, R: b2 / a, k: -(c * c) / (a * a), r0, r1 },
      front: -1,
      optics: { interaction: 'reflect', reflectivity: refl },
    };

    // ---- split cut-off shield at F2: two convex rect clips meeting at y = 0 ----
    // Oncoming side (world y < 0, beam-left): top edge zcL -> the FMVSS cut-off.
    // Own side (world y > 0, beam-right): lower top edge zcR -> caustic band exits just above the horizon.
    const shield = (id, yc, zc) => ({
      type: 'plane', id, P: [p0[0] + xs, p0[1] + yc, p0[2] + zc - shy], n: [1, 0, 0],
      clip: { kind: 'rect', hx: shx / 2, hy: shy }, optics: { interaction: 'absorb' },
    });
    const shieldL = shield('shieldL', -shx / 2, zcL);
    const shieldR = shield('shieldR', shx / 2, zcR);

    // ---- aspheric collimating lens element (host builds the closed glass body) ----
    const lens = {
      type: 'lens', id: 'lens', O: [p0[0] + xs + focusOff, p0[1], p0[2]], W: [1, 0, 0], ref: [0, 1, 0],
      r: rLens, ior: n,
      front: { z: 0, R: (n - 1) * f, k: -n * n }, back: { z: thick },
      fresnelT: 0.96,
    };

    if (tools && tools.progress) tools.progress(1);
    return {
      surfaces: [reflector, shieldL, shieldR, lens],
      needs: { bounces: 3 },
      notes: [
        `projector halogen US low beam: ellipsoid F1=filament F2=+${d.toFixed(1)}mm a=${a.toFixed(1)} rim r=${r1.toFixed(1)}`,
        `split shield at F2: cutL=${zcL.toFixed(2)} own-side=${zcR.toFixed(2)} half-width ${shx.toFixed(1)}; lens f=${f.toFixed(1)} r=${rLens.toFixed(1)} t=${thick.toFixed(1)} n=${n} scale S=${S.toFixed(3)}`,
      ],
    };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
