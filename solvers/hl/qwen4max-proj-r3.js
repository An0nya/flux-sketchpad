/* Flux headlamp bench: qwen4max-proj-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-proj-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US low-beam projector module (reflector bowl + cut-off shield + aspheric lens +
 * compound cylindrical spread lens), designed to fit a compact cylindrical housing and pass
 * FMVSS 108 LB2V as designed. Self-contained: uses the RF.* engine exposed to solvers.
 *
 * Layout (beam +x, right = -y, up = +z):
 *   bowl  : ellipsoidal reflector, F1 = filament, F2 ahead on the (tilted) module axis.
 *   shield: horizontal top edge at F2; below-edge light is attenuated by a partial-transmit
 *           (ND) film so a dim above-cut-off "sign" glow survives (sign points need 64-500 cd).
 *   lens  : hyperbolic aspheric (k=-n^2) collimator, shield at its focal plane -> sharp cut-off.
 *   spread: compound cylindrical lens — flat centre strip keeps the hot spot concentrated,
 *           curved outer wings throw wide tails (2D15 / 4D20) without moving the flat cut-off.
 *   cap   : absorbing disc ahead of the bulb blocks direct forward stray (10U-90U boundary).
 * The whole module axis is tilted (aimH/aimV) to place the hot spot right & slightly down.
 */
'use strict';
(function () {
  const V = RF.V, D2R = Math.PI / 180;

  function axisFrame(aimH, aimV) {
    const h = aimH * D2R, v = aimV * D2R;
    const u = V.norm([Math.cos(v) * Math.cos(h), -Math.cos(v) * Math.sin(h), Math.sin(v)]);
    const up = V.norm(V.sub([0, 0, 1], V.mul(u, u[2])));
    const right = V.norm(V.cross(up, u));
    return { u, up, right };
  }

  // Build the module. p carries all geometry parameters (mm / deg).
  function build(input, p) {
    const S = input.source.pos, refl = input.limits.reflectivity;
    const { u, up, right } = axisFrame(p.aimH || 0, p.aimV || 0);
    const ref = Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
    const out = [];
    const ABS = { interaction: 'absorb' };
    // --- bowl (ellipsoid F1=S, F2=S+u*f2) ---
    const f2 = p.f2, vb = p.vb;
    const aE = vb + f2 / 2, cE = f2 / 2, bE = Math.sqrt(aE * aE - cE * cE);
    const R = bE * bE / aE, k = -((cE / aE) ** 2);
    const rim = Math.min(p.rim, bE * 0.999);
    out.push({ type: 'rev', id: 'bowl', O: S, W: u, ref, seg: { kind: 'conic', zv: -vb, R, k, r0: p.r0 || 0, r1: rim }, front: -1, optics: { interaction: 'reflect', reflectivity: refl } });
    // --- shield (ND film below the cut-off edge) ---
    const sx = p.shieldX === undefined ? f2 - 1 : p.shieldX;
    const C = V.add(S, V.mul(u, sx)), big = p.shieldBig, ze = p.ze;
    // shield spans z in [ze-big, ze] (top edge at ze), y in [-big/2, big/2]; centre at ze-big/2.
    out.push({ type: 'plane', id: 'shield', P: V.add(C, V.mul(up, ze - big / 2)), n: u, clip: { kind: 'rect', hx: big / 2, hy: big / 2, ref: right }, optics: p.shieldT ? { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: p.shieldT } : ABS });
    // --- aspheric collimator lens ---
    const n = p.ior, f = p.f, a = p.a;
    const Rl = (n - 1) * f, kl = -n * n, sag = RF.Geo.conicSag(Rl, kl, a), vx = f2 + f, t = sag + p.edge;
    const glass = { interaction: 'refract', ior: n, fresnelT: p.fresnelT };
    out.push({ type: 'rev', id: 'lensIn', O: S, W: u, ref, seg: { kind: 'conic', zv: vx, R: Rl, k: kl, r0: 0, r1: a }, front: 1, optics: glass });
    out.push({ type: 'rev', id: 'lensEdge', O: S, W: u, ref, seg: { kind: 'line', z0: vx + sag, r0: a, z1: vx + t, r1: a }, front: 1, optics: ABS });
    out.push({ type: 'rev', id: 'lensOut', O: S, W: u, ref, seg: { kind: 'line', z0: vx + t, r0: 0, z1: vx + t, r1: a }, front: 1, optics: glass });
    // --- compound spread lens (DIVERGING wings: right wing -> +h, left wing -> -h) ---
    if (p.spread) {
      const as = p.as, si = p.sior || n;
      const sg = { interaction: 'refract', ior: si, fresnelT: p.fresnelT };
      const y0 = p.coreY, fcw = p.fcW;
      const Rsw = -(si - 1) * fcw, sagsW = as * as / (2 * Math.abs(Rsw));   // negative curv = diverging
      const xs = vx + t + p.sgap, th = sagsW + p.sedge;
      const Pe = V.add(S, V.mul(u, xs));
      const lift = (lx, ly) => V.add(Pe, V.add(V.mul(right, lx), V.add(V.mul(up, ly), V.mul(u, -lx * lx / (2 * Math.abs(Rsw))))));
      const zmax = as;
      const wingR = [lift(y0, -zmax), lift(as, -zmax), lift(as, zmax), lift(y0, zmax)];
      const wingL = [lift(-as, -zmax), lift(-y0, -zmax), lift(-y0, zmax), lift(-as, zmax)];
      out.push({ type: 'quad', id: 'spInR', P: Pe, n: V.mul(u, -1), ref: right, curv: [1 / Rsw, 0], clip: { kind: 'poly', pts3: wingR }, front: 1, optics: sg });
      out.push({ type: 'quad', id: 'spInL', P: Pe, n: V.mul(u, -1), ref: right, curv: [1 / Rsw, 0], clip: { kind: 'poly', pts3: wingL }, front: 1, optics: sg });
      out.push({ type: 'quad', id: 'spInC', P: Pe, n: V.mul(u, -1), ref: right, curv: [0, 0], clip: { kind: 'rect', hx: y0, hy: zmax, ref: right }, front: 1, optics: sg });
      out.push({ type: 'quad', id: 'spOut', P: V.add(S, V.mul(u, xs + th)), n: u, ref: right, curv: [0, 0], clip: { kind: 'disc', r: as }, front: 1, optics: sg });
      out.push({ type: 'rev', id: 'spEdge', O: Pe, W: u, ref, seg: { kind: 'line', z0: -sagsW, r0: as, z1: th, r1: as }, front: 1, optics: ABS });
    }
    // --- bulb cap (absorbing disc ahead of filament; blocks direct forward stray) ---
    if (p.cap) {
      out.push({ type: 'rev', id: 'cap', O: S, W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'line', z0: p.capX, r0: 0, z1: p.capX, r1: p.capR }, front: 1, optics: ABS });
    }
    return out;
  }
  // ---- parameter selection from the scene (envelope + bulb) ----
  function params(input) {
    const env = input.envelope, S = input.source.pos;
    const ax = env.axis === undefined ? 0 : env.axis;          // housing cylinder axis (0 = x)
    const c = env.center, h = env.half;
    const xMin = c[ax] - h[ax], xMax = c[ax] + h[ax];           // back / front of housing along beam
    const Rmax = Math.min(h[(ax + 1) % 3], h[(ax + 2) % 3]);    // housing radius
    const avail = xMax - S[ax];                                 // depth available ahead of bulb
    const backRoom = S[ax] - xMin;                              // room behind bulb for the bowl
    const n = 1.49;
    // lens aperture & focal length scale with housing radius
    let a = Math.min(0.73 * Rmax, 44);
    let f = 1.09 * a;
    let as = Math.min(a * 0.865, Rmax * 0.63);
    let fcW = 1.26 * as;                                        // diverging wing focal length -> ~±20° tails
    let coreY = Math.max(6, 0.21 * as);                        // flat centre half-width
    let sag = RF.Geo.conicSag((n - 1) * f, -n * n, a);
    let sagsW = as * as / (2 * (n - 1) * fcW);
    let spreadLen = sagsW + 2.5;
    // F2 distance: fill the available depth, leave room for lens + spread + margin
    let f2 = avail - f - sag - spreadLen - 6;
    f2 = Math.max(30, Math.min(f2, 0.40 * avail, 1.40 * Rmax));
    // If the module is too long for the housing (shallow), shrink lens & spread together.
    let guard = 0;
    while (f2 + f + sag + 2 + spreadLen > avail - 3 && guard++ < 12) {
      a *= 0.92; f = 1.09 * a; as = Math.min(a * 0.865, Rmax * 0.63);
      fcW = 1.26 * as; coreY = Math.max(4, 0.21 * as);
      sag = RF.Geo.conicSag((n - 1) * f, -n * n, a);
      sagsW = as * as / (2 * (n - 1) * fcW); spreadLen = sagsW + 2.5;
      f2 = Math.max(24, Math.min(avail - f - sag - spreadLen - 4, 0.40 * avail, 1.40 * Rmax));
    }
    // bowl: rim subtends <= atan(a/f2) at F2 (cone match); depth vb ~ 0.27*f2, capped by back room
    let vb = Math.max(10, Math.min(0.275 * f2, backRoom - 2));
    const aE = vb + f2 / 2, bE = Math.sqrt(aE * aE - (f2 / 2) ** 2);
    let rim = Math.min(0.92 * Rmax, bE * 0.98, a * 0.95);
    const shieldBig = Math.min(0.80 * Rmax, 48);                // tilted rect: bottom corners stay inside r<=Rmax
    return {
      f2, vb, rim, f, a, as, fcW, coreY, ior: n, sior: n,
      ze: 0.5, edge: 2, sgap: 2, sedge: 1, shieldBig,
      shieldT: 0.05, fresnelT: 1.0, spread: 1,
      aimH: 1.5, aimV: 0.25, cap: 1, capX: 8, capR: 5,
    };
  }

  RF.Solvers.register({
    id: 'proj-lowbeam', name: 'Projector low beam (bowl+shield+lens+spread)', version: '1.0', modes: ['paint'],
    settings: [],
    solve(input, s, tools) {
      const p = params(input);
      const surfaces = build(input, p);
      tools.progress(1);
      return { surfaces, intent: [], notes: ['projector f2=' + p.f2.toFixed(0) + ' f=' + p.f.toFixed(0) + ' a=' + p.a.toFixed(0) + ' fcW=' + p.fcW.toFixed(0)], needs: { bounces: 6 } };
    },
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
