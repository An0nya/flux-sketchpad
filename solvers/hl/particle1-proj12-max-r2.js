/* Flux headlamp bench: particle1-proj12-max-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-particle1-proj12-max-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Flux projector low-beam solver (dev v3) */
(function () {
  'use strict';
  const V = RF.V, D2R = Math.PI / 180;
  const nG = 1.49;
  const ABS = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };

  function geom(input) {
    const src = input.source, env = input.envelope;
    const S = src.pos.slice();
    const R = Math.min(env.half[1], env.half[2]);
    const back = env.center[0] - env.half[0], front = env.center[0] + env.half[0];
    const D = front - back, keep = env.keepOut || 5;
    const bulbX = S[0];
    const xv = back + keep + 1.5;
    const d1 = bulbX - xv;
    let xf = back + 0.34 * D;
    if (xf < xv + 2.4 * d1) xf = xv + 2.4 * d1;
    if (xf > front - 0.3 * D) xf = front - 0.3 * D;
    const f = Math.min(0.62 * R, 0.5 * (front - xf));
    const xl = xf + f;
    const lensR = Math.min(0.8 * R, f * 0.85);
    return { S, R, back, front, D, keep, bulbX, xv, d1, xf, f, xl, lensR, Rp: 0.5 * R };
  }

  function build(input, P) {
    P = P || {};
    const g = geom(input);
    const rec = input.limits.reflectivity;
    const surf = [];
    function facet(Ppos, Z, hx, hy, vg, id) {
      const n = V.norm(V.add(V.norm(V.sub(g.S, Ppos)), V.norm(V.sub(Z, Ppos))));
      const ex = V.inPlane(n, [0, 1, 0]), ey = V.cross(n, ex);
      const pts = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([x, y]) => V.add(Ppos, V.add(V.mul(ex, x), V.mul(ey, y))));
      const s = { type: 'facet', id, P: Ppos, S0: g.S, Z, di: V.dist(Z, Ppos), flat: false, clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'reflect', reflectivity: rec } };
      if (vg) { s.vg = vg; s.ax = [0, 1, 0]; }
      return s;
    }
    const f = g.f, xf = g.xf, S = g.S;
    // base projector ellipsoid: vertex xv, bulb at focus1, shield at focus2 = xf
    const dd1 = g.bulbX - g.xv, dd2 = xf - g.xv;
    const Rb = 2 * dd1 * dd2 / (dd1 + dd2), kb = -Math.pow((dd2 - dd1) / (dd2 + dd1), 2);
    const bmax = Math.sqrt(dd1 * dd2);
    let rrim = Math.min(0.9 * g.R, 0.95 * bmax) * (P.rrimScale || 1);
    // keep the converging cone inside the lens aperture
    for (let it = 0; it < 20; it++) {
      const xr = g.xv + RF.Geo.conicSag(Rb, kb, rrim);
      if (rrim * f / Math.max(0.1, xf - xr) <= g.lensR * 0.98) break;
      rrim *= 0.95;
    }
    const bowlP = (rr, phiDeg) => {
      const phi = phiDeg * D2R, x = g.xv + RF.Geo.conicSag(Rb, kb, rr);
      return [x, S[1] + rr * Math.cos(phi), S[2] + rr * Math.sin(phi)];
    };
    const yOf = (hdeg) => -f * Math.tan(hdeg * D2R), zOf = (vdeg) => -f * Math.tan(vdeg * D2R);
    const spec = [
      // [id, rFrac, phi, hx, hy, H, V, line]
      ['c1', P.c1r || 0.80, P.c1p || 90, (P.c1s || 0.42) * rrim, (P.c1t || 0.44) * rrim, P.c1H !== undefined ? P.c1H : -2.0, P.c1V !== undefined ? P.c1V : -1.2, 0],
      ['c2', P.c2r || 0.80, P.c2p || 270, (P.c2s || 0.42) * rrim, (P.c2t || 0.44) * rrim, P.c2H !== undefined ? P.c2H : -3.0, P.c2V !== undefined ? P.c2V : -1.5, 0],
      ['w1', 0.92, 0, 0.34 * rrim, 0.30 * rrim, -11, -1.3, 1],
      ['w2', 0.92, 180, 0.34 * rrim, 0.30 * rrim, 11, -1.3, 1],
      ['w3', 0.55, 90, 0.34 * rrim, 0.30 * rrim, 0, -1.5, 1],
      ['w5', 0.92, 40, 0.34 * rrim, 0.30 * rrim, -11, -2.8, 1],
      ['w6', 0.92, 140, 0.34 * rrim, 0.30 * rrim, 11, -2.8, 1],
      ['w7', 0.82, 210, 0.34 * rrim, 0.30 * rrim, 0, -3.6, 1],
    ];
    for (const [id, rf, ph, ax, ay, Hd, Vd, line] of spec) {
      const Ppos = bowlP(rf * rrim, ph);
      const Z = [xf, S[1] + yOf(Hd), S[2] + zOf(Vd)];
      const L = V.dist(Z, Ppos);
      surf.push(facet(Ppos, Z, ax, ay, line ? [0, 1 / L] : null, id));
    }
    // pick-off mirror between shield and lens: taps a little of the beam into a defocused glow above the cut-off
    // central glow facets: small spots on the shield plane above the cut-off, passed by the weak filter bands
    if (!P.noPick) {
      const glows = P.glows || [];
      glows.forEach((gl, ii) => {
        const Ppos = bowlP((gl.r || 0.15) * rrim, gl.phi || 90);
        const Z = [xf, S[1] + yOf(gl.H), S[2] + zOf(gl.V)];
        surf.push(facet(Ppos, Z, (gl.s || 0.10) * rrim, (gl.t || 0.10) * rrim, null, 'gl' + ii));
      });
    }
    // bulb cap
    const capR = P && P.capR !== undefined ? P.capR : 0.040 * g.R;
    if (capR > 0) {
      const capT = P.capT !== undefined ? P.capT : 0;
      const capOpt = capT > 0 ? { interaction: 'refract', reflectivity: 0, ior: 1, iorFront: 1, fresnelT: capT, twoSided: true } : ABS;
      surf.push({ type: 'plane', id: 'bulbcap', P: [g.bulbX + (P.capX || 0.11 * g.R), S[1], S[2]], n: [1, 0, 0], clip: { kind: 'disc', r: capR }, optics: capOpt });
    }
    // shield (part filter): covers z < hE at xf
    const cut = P.cut !== undefined ? P.cut : -0.45, hE = -f * Math.tan(cut * D2R);
    const ext = 0.62 * g.R;
    // banded filter shield: [zlo, zhi, T] bands (z in mm at the focal plane; V = -z/f)
    const zAtV = (v) => -f * Math.tan(v * D2R);
    // shield: left half (y>0, beam H<0) sharp + graded; right half (y<0, H>0) uniformly weak-transmitting
    const bands = P && P.bands ? P.bands(f) : [
      [-0.62, hE, 0.02], [-2.3, -0.62, 0.03], [-3.3, -2.3, 0.2], [-ext, -3.3, 0.005]];
    const rightT = P && P.rightT !== undefined ? P.rightT : 0.10;   // <0: same bands both sides
    let bi = 0;
    const mkFilter = (T) => T > 0.999 ? { interaction: 'refract', reflectivity: 0, ior: 1, iorFront: 1, fresnelT: 1, twoSided: true }
      : T <= 0 ? { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true }
      : { interaction: 'refract', reflectivity: 0, ior: 1, iorFront: 1, fresnelT: T, twoSided: true };
    const rect = (y0, y1, z0, z1, T, id) => surf.push({ type: 'plane', id, P: [xf, S[1], S[2]], n: [1, 0, 0], clip: { kind: 'poly', pts3: [[xf, S[1] + y0, S[2] + z0], [xf, S[1] + y1, S[2] + z0], [xf, S[1] + y1, S[2] + z1], [xf, S[1] + y0, S[2] + z1]] }, optics: mkFilter(T) });
    for (const [z0, z1, T] of bands) {
      const lo = Math.max(-ext, Math.min(z0 === -ext ? -ext : z0, z1)), hi = Math.min(hE, Math.max(z0, z1));
      if (!(hi > lo)) continue;
      if (rightT < 0) rect(-ext, ext, lo, hi, T, 'shield' + (bi++));
      else rect(0, ext, lo, hi, T, 'shieldL' + (bi++));
    }
    if (rightT >= 0) {
      rect(-ext, 0, zAtV(6.0), hE, rightT, 'shieldR0');
      rect(-ext, 0, -ext, zAtV(6.0), 0.008, 'shieldR1');
    }
    surf.push({ type: 'rev', id: 'stop', O: [xf, S[1], S[2]], W: [1, 0, 0], seg: { kind: 'line', z0: 0, r0: 0.28 * g.R, z1: 0, r1: ext - 1 }, front: 1, optics: ABS });
    // brow: an absorbing hood above the beam catches the upward fan (sky / 10U-90U)
    {
      const zh = 0.5 * g.R, x0 = g.xl + 0.15 * f, x1 = g.front - 1, yh = 0.8 * g.R;
      surf.push({ type: 'plane', id: 'brow', P: [0, S[1], S[2] + zh], n: [0, 0, -1], clip: { kind: 'poly', pts3: [[x0, S[1] - yh, S[2] + zh], [x1, S[1] - yh, S[2] + zh], [x1, S[1] + yh, S[2] + zh], [x0, S[1] + yh, S[2] + zh]] }, optics: ABS });
    }
    const sagg = RF.Geo.conicSag((nG - 1) * f, -nG * nG, g.lensR);
    surf.push({ type: 'lens', id: 'lens', O: [g.xl, S[1], S[2]], W: [1, 0, 0], r: g.lensR, ior: nG, front: { z: 0, R: (nG - 1) * f, k: -nG * nG }, back: { z: 1.5 + sagg } });
    return { surfaces: surf, info: g };
  }

  RF.Solvers.register({
    id: 'proj3', name: 'Projector low beam v3', version: '0.1', modes: ['spec', 'paint'],
    settings: [],
    solve(input, settings, tools) {
      const { surfaces, info } = build(input, {});
      return { surfaces, notes: ['proj ' + JSON.stringify(info)], needs: { bounces: 5 } };
    },
  });
  RF.__projBuild = build;
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
