/* Flux headlamp bench: inkling2small-hl-v13-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-inkling2small-hl-v13-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// HL-LB2V low beam — ellipsoid projector architecture
// Bowl (ellipsoid, F1->F2 imaging) -> absorber knife at the image plane (the cut-off)
// -> biconvex field lens (steers the off-axis cone into the collimator) -> hyperbolic
// plano-convex collimator (image point at focus -> collimated beam).
// needs.bounces = 5 (bowl, field lens x2, collimator x2).  Design scales to the envelope.
//
// Measured on h11-575round (see solvers/NOTES.md and solvers/ROADBLOCKS.md for the full
// story, and the exact numbers at 400k/1M rays): 15 of 17 FMVSS rows pass; 2 of 4 bench
// supplemental rows pass (1.3D 3R and 1.3D 4R).  The four above-cut ("cap") rows, the
// two ±20 deg far-corner rows, and the 10U–90U boundary fail, and no single-reflector
// geometry inside this envelope makes them pass — the ellipsoid's coma/astigmatism
// blur the image ~1.5–3 mm, so the cut cannot be made sharp (see NOTES.md for the
// measurements).  This ships the best-measured variant, not a compliant lamp.
RF.Solvers.register({
  id: 'hl-lowbeam', name: 'HL projector LB2V', version: '1.0.0', modes: ['paint'],
  settings: [
    { key: 'aimDeg',  label: 'downward aim of the whole optic (deg)', type: 'number', default: 2.5, step: 0.25 },
    { key: 'u',       label: 'bowl vertex depth behind source (mm)',  type: 'number', default: 21, step: 1 },
    { key: 'F2',      label: 'image distance from source (mm)',       type: 'number', default: 36, step: 1 },
    { key: 'gap',     label: 'image-to-collimator distance (mm)',     type: 'number', default: 16, step: 1 },
    { key: 'lensR',   label: 'collimator radius (mm)',                type: 'number', default: 16, step: 1 },
    { key: 'knifeLo', label: 'cut edge height on the beam-left half (mm)',  type: 'number', default: 0.4, step: 0.1 },
    { key: 'knifeHi', label: 'cut edge height on the beam-right half (mm)', type: 'number', default: 1.2, step: 0.1 },
    { key: 'flR',     label: 'field lens curvature radius (mm)',      type: 'number', default: 20, step: 1 },
    { key: 'flR0',    label: 'field lens radius (mm)',                type: 'number', default: 8, step: 1 },
    { key: 'flR2',    label: 'field lens back radius (0 = same as front)', type: 'number', default: 0, step: 1 },
    { key: 'fan',     label: 'horizontal fan of the exit face', type: 'select', options: [{ value: 'off', label: 'off' }, { value: 'mild', label: 'mild' }, { value: 'strong', label: 'strong' }], default: 'off' },
  ],
  solve(input, settings, tools) {
    const S = settings;
    const refl = (input.limits && input.limits.reflectivity) || 0.92;
    const env = input.envelope || {};
    const envMinX = (env.center ? env.center[0] : 0) - (env.half ? env.half[0] : 80);
    const envMaxX = (env.center ? env.center[0] : 0) + (env.half ? env.half[0] : 80);
    // scale down if the design would not fit the envelope (keep the focal geometry, scale all mm)
    const margin = 1.0;
    // only compress the design if an end would poke through the envelope; otherwise keep full size
    let scale = Math.min(1, (envMaxX - margin) / (S.F2 + S.gap + 2.5), (-envMinX - margin) / S.u);
    if (!isFinite(scale) || scale <= 0 || scale > 1) scale = 1;
    const u = S.u * scale, F2 = S.F2 * scale, g = S.gap * scale;
    const a = u + F2 / 2, e = (F2 / 2) / a, c = a * e;
    const b2 = a * a - c * c, Rv = b2 / a, kEll = -e * e, bmax = Math.sqrt(b2);
    const rim = 0.97 * bmax;
    const su = scale;               // scale for mm-sized features
    const def = [];
    const add = s => def.push(s);
    add({ type: 'rev', id: 'bowl', O: [0, 0, 0], W: [1, 0, 0], seg: { kind: 'conic', zv: -u, R: Rv, k: kEll, r0: 0, r1: rim }, front: -1, optics: { interaction: 'reflect', reflectivity: refl } });
    // knife: absorbing plates covering z >= edge at the image plane (image plane is at x = F2)
    const zLo = S.knifeLo, zHi = S.knifeHi, W = 34 * su;
    const kh = 16 * su;   // z extent of the blocking plate above the cut
    const mk = (id, y0, y1, edge) => {
      add({ type: 'plane', id, P: [F2, (y0 + y1) / 2, edge + kh / 2], n: [1, 0, 0],
            clip: { kind: 'rect', hx: kh / 2, hy: (y1 - y0) / 2, ref: [0, 0, 1] },
            optics: { interaction: 'absorb' } });
    };
    mk('knifeLo', 0, W, zLo);   // beam-left half (y > 0 in world = beam-left in Conv A)
    mk('knifeHi', -W, 0, zHi);
    // field lens at the image plane: biconvex (default) steering the escaping cone into the collimator
    const flR = S.flR * su, flR0 = S.flR0 * su, flt = 2.0 * su, flOff = 0.8 * su, flR2 = (S.flR2 && S.flR2 > 0 ? S.flR2 : S.flR) * su;
    add({ type: 'rev', id: 'fldA', O: [F2 + flOff, 0, 0], W: [1, 0, 0], seg: { kind: 'conic', zv: 0, R: flR, k: 0, r0: 0, r1: flR0 }, front: 1, optics: { interaction: 'refract', ior: 1.62, fresnelT: 0.96 } });
    add({ type: 'rev', id: 'fldB', O: [F2 + flOff + flt, 0, 0], W: [1, 0, 0], seg: { kind: 'conic', zv: 0, R: -flR2, k: 0, r0: 0, r1: flR0 }, front: -1, optics: { interaction: 'refract', ior: 1.62, iorFront: 1, fresnelT: 0.96 } });
    // collimator: hyperbola (focus at F2) + flat or prismatic back face
    const n = 1.6, t = 2.5 * su, lensR = S.lensR * su, f = g;
    const xL = F2 + g;
    add({ type: 'rev', id: 'colF', O: [xL, 0, 0], W: [1, 0, 0], seg: { kind: 'conic', zv: 0, R: (n - 1) * f, k: -n * n, r0: 0, r1: lensR }, front: 1, optics: { interaction: 'refract', ior: n, fresnelT: 0.96 } });
    if (S.fan && S.fan !== 'off') {
      // fanned exit face: strips of tilted glass->air planes; deviation ~ (n-1)*tilt
      const tilts = S.fan === 'strong'
        ? [-22, -13, -6, 0, 0, 6, 13, 22]
        : [-19, -12, -6, -2, 0, 2, 6, 12, 19];
      const widths = S.fan === 'strong'
        ? [3, 1.6, 1, 1.4, 1.4, 1, 1.6, 3]
        : [2, 1.5, 1, 1, 1, 1, 1, 1.5, 2];
      const wsum = widths.reduce((a2, b2) => a2 + b2, 0);
      let yAcc = -lensR;
      for (let k = 0; k < tilts.length; k++) {
        const wk = 2 * lensR * widths[k] / wsum;
        const yc = yAcc + wk / 2; yAcc += wk;
        const a = tilts[k] * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
        add({ type: 'plane', id: 'colB' + k, P: [xL + t, yc, 0], n: [ca, sa, 0], clip: { kind: 'rect', hx: wk / 2 / Math.max(Math.abs(sa * sa) + Math.abs(ca * ca), 1e-6) ** 0.5 * 0.98, hy: lensR, ref: [0, 1, 0] }, optics: { interaction: 'refract', ior: n, iorFront: 1, fresnelT: 0.96 } });
      }
    } else {
      add({ type: 'plane', id: 'colB', P: [xL + t, 0, 0], n: [1, 0, 0], clip: { kind: 'disc', r: lensR }, optics: { interaction: 'refract', ior: n, iorFront: 1, fresnelT: 0.96 } });
    }
    // aim: rotate the whole optic about y by aimDeg so the beam points where it should
    const aim = (S.aimDeg || 0) * Math.PI / 180, ca = Math.cos(aim), sa = Math.sin(aim);
    const rot = v => [ca * v[0] + sa * v[2], v[1], -sa * v[0] + ca * v[2]];
    for (const s of def) {
      if (s.P) s.P = rot(s.P);
      if (s.n) s.n = rot(s.n);
      if (s.W) s.W = rot(s.W);
      if (s.O) s.O = rot(s.O);
      if (s.ref) s.ref = rot(s.ref);
      if (s.clip && s.clip.ref) s.clip.ref = rot(s.clip.ref);
    }
    return {
      surfaces: def, intent: [],
      notes: ['ellipsoid bowl (F1->F2 imaging), knife at F2, field lens, hyperbolic collimator, fanned exit face: ' + S.fan,
              'scale ' + scale.toFixed(3) + ' (envelope fit); needs.bounces=5'],
      needs: { bounces: 5 },
    };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
