/* Flux headlamp bench: qwen4max-proj12-agents-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-proj12-agents-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// Projector low-beam solver for FMVSS 108 LB2V.
// Architecture: ellipsoidal bowl (1 reflector) images the filament onto a cut-off shield plane;
// an aspheric lens collimates that plane to the far field (beam v = -z_s/f, h = +y_s/f, inverted).
// The shield is a graded transmission filter above the cut-off (sign light + glare control), open below.
// A field stop blocks direct bulb stray; a few ellipsoidal facets spread light to the road periphery.
// Self-contained, deterministic. Reads input.spec / source / envelope / limits.
'use strict';
(function () {
  const RF = (typeof globalThis !== 'undefined' && globalThis.RF) || this.RF;
  const D2R = Math.PI / 180;

  function design(input, P) {
    const env = input.envelope, src = input.source, lim = input.limits;
    const envR = env.half[1], depth = 2 * env.half[0];
    const xFront = env.center[0] + env.half[0];
    const px = src.pos[0], py = src.pos[1], pz = src.pos[2];
    const refl = lim.reflectivity, n = P.ior;
    const x2 = P.x2f * depth, e = P.e;
    const f = Math.min(P.fK / (src.length || 5), xFront - x2 - 6);
    const cf = x2 / 2, a = cf / e, zv = cf - a, R = a * (1 - e * e), k = -e * e, b = a * Math.sqrt(1 - e * e);
    const r1 = Math.min(P.rimFrac * b, envR - 1.5);
    const S = [];
    // ellipsoidal bowl, focus1 = filament, focus2 = shield plane
    S.push({ type: 'rev', id: 'bowl', O: src.pos.slice(), W: [1, 0, 0], seg: { kind: 'conic', zv, R, k, r0: 0, r1 }, front: -1, optics: { interaction: 'reflect', reflectivity: refl } });
    // aspheric collimating lens (front hyperbola k=-n^2, R=(n-1)f; flat back)
    const xL = px + x2 + f, RL = (n - 1) * f, kL = -n * n;
    const sag = (r) => { const q = 1 - (1 + kL) * r * r / (RL * RL); return r * r / (RL * (1 + Math.sqrt(q))); };
    const rL = Math.min(P.rLf * envR, envR - 1.5, xFront - xL - 2);
    const t = sag(rL) + P.ct;
    S.push({ type: 'lens', id: 'lens', O: [xL, 0, 0], W: [1, 0, 0], r: rL, front: { z: 0, R: RL, k: kL }, back: { z: t }, ior: n, fresnelT: 0.96 });
    const xs = px + x2, Ws = P.Ws * envR;
    const zCut = f * Math.tan(P.cut * D2R), zvOf = (v) => -f * Math.tan(v * D2R);
    const rect = (id, x, y0, y1, z0, z1, optics) => S.push({ type: 'plane', id, P: [x, 0, 0], n: [1, 0, 0], clip: { kind: 'poly', pts3: [[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]] }, optics });
    const absorb = { interaction: 'absorb' };
    const filt = (t) => ({ interaction: 'refract', ior: 1, iorFront: 1, fresnelT: t });
    // graded filter shield (above cut-off), open below
    const yS = 0;
    const zc = (y) => zCut + P.cutTiltK * f * y;   // shield cut-off edge (may be tilted to cancel lens aberration)
    const nearPoly = (id, y0, y1, t) => S.push({ type: 'plane', id, P: [xs, 0, 0], n: [1, 0, 0], clip: { kind: 'poly', pts3: [[xs, y0, zvOf(2)], [xs, y1, zvOf(2)], [xs, y1, zc(y1)], [xs, y0, zc(y0)]] }, optics: filt(t) });
    nearPoly('fNearL', -Ws, yS, P.fNearL);
    nearPoly('fNearR', yS, Ws, P.fNearR);
    rect('fMidL', xs, -Ws, yS, zvOf(5), zvOf(2), filt(P.fMid));
    rect('fMidR', xs, yS, Ws, zvOf(5), zvOf(2), filt(P.fMid));
    rect('fHighL', xs, -Ws, yS, -Ws, zvOf(5), filt(P.fHigh));
    rect('fHighR', xs, yS, Ws, -Ws, zvOf(5), filt(P.fHigh));
    // bottom stop: block deep foreground (beam below vBottom) to keep the road beyond visible
    const zBot = f * Math.tan(P.vBottom * D2R);
    rect('botStop', xs, -Ws, Ws, zBot, Ws, absorb);
    // field stop: absorber frame with square hole, blocks direct bulb stray
    const xf = xs - P.fsGap, h = Math.max(P.fsHole * envR, f * Math.tan(22 * D2R) + 1);
    rect('fsT', xf, -Ws, Ws, h, Ws, absorb); rect('fsB', xf, -Ws, Ws, -Ws, -h, absorb);
    rect('fsL', xf, -Ws, -h, -h, h, absorb); rect('fsR', xf, h, Ws, -h, h, absorb);
    // spread facets: image filament to periphery shield-plane points; they partially intercept the converging
    // cone (needed to catch enough light) at the cost of some core intensity
    const fx = px + P.fxf * depth, fr = P.frf * envR, sz = P.szf * envR;
    const imgs = [[12, -2, 1, 0], [-12, -2, -1, 0], [18, -3, 0, 1], [-18, -3, 0, -1], [20, -3.5, 0.7, 0.7], [-20, -3.5, -0.7, -0.7]];
    const maxF = Math.max(0, (lim.maxFacets || 10) - 1);
    imgs.slice(0, maxF).forEach((im, i) => {
      const [hh, vv, ay, az] = im;
      const Pp = [fx, py + fr * ay, pz + fr * az];
      const I = [xs, f * Math.tan(hh * D2R), -f * Math.tan(vv * D2R)];
      const di = Math.hypot(I[0] - Pp[0], I[1] - Pp[1], I[2] - Pp[2]);
      S.push({ type: 'facet', id: 'sf' + i, P: Pp, S0: src.pos.slice(), Z: I, di, flat: false, clip: { kind: 'disc', r: sz }, optics: { interaction: 'reflect', reflectivity: refl } });
    });
    return { surfaces: S, needs: { bounces: P.bounces } };
  }

  const DEF = {
    x2f: 0.40, fK: 147, e: 0.87, rimFrac: 0.995, rLf: 0.55, ct: 2, ior: 1.49, cut: 0.4, Ws: 0.6,
    fNearL: 0.03, fNearR: 0.045, fMid: 0.05, fHigh: 0.006, fsGap: 3, fsHole: 0.20, vBottom: 5.0, cutTiltK: -0.0005,
    fxf: 0.29, frf: 0.30, szf: 0.15, bounces: 12
  };

  RF.Solvers.register({
    id: 'proj-lb', name: 'Projector low beam', version: '0.2', modes: ['spec'],
    settings: [],
    solve(input, settings) {
      const P = Object.assign({}, DEF);
      const out = design(input, P);
      return { surfaces: out.surfaces, needs: out.needs, notes: ['projector v0.2: bowl + graded filter shield + field stop + spread facets'] };
    }
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
