/* Flux headlamp bench: qwen4max-hl-v14-agents-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-hl-v14-agents-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
'use strict';
/* Low-beam headlamp solver for single-filament halogen bulbs.
 * Strategy: a faceted reflector built from design-intent facets (centre P, source S0, aim Z).
 *  - Hot-spot clusters: collimating side facets (di=1e300, NOT Infinity — JSON turns Infinity into null
 *    which the tracer reads as a FLAT mirror) concentrated at the regulation hot-spot test points.
 *  - Cut-off row: side facets aimed so the filament image top edge sits near the 0.4D cut-off line.
 *  - Sign facets: FLAT (di=null) top facets (ph~90) image the filament length HORIZONTALLY, giving the
 *    wide, smooth horizontal coverage the sign-line zones need (zone score = weakest 0.05deg sample).
 *  - Bowl: down/back facets for foreground flux, per-facet aim to keep their tall images below cut-off.
 * Distances scale with the housing (SC); a generic disc-containment search keeps every facet inside the
 * envelope (cylinder or ellipsoid) and clear of keepOut. Tuned against tools/score-hl.js (the official judge). */
(function (root) {
  const RF = root.RF; const { V } = RF; const D2R = Math.PI / 180;
  function design(input, settings) {
    const src = input.source, S = src.pos.slice();
    const env = input.envelope, keep = env.keepOut || 5, refl = input.limits.reflectivity, budget = input.limits.maxFacets;
    const conv = (input.spec && input.spec.conv) || 'A';
    const dir = (h, v) => RF.FarField.dirOf(h, v, conv);
    const surfaces = []; let fid = 0;
    const cx = env.center[0], hx = env.half[0], hy = env.half[1], hz = env.half[2], rad0 = Math.min(hy, hz);
    const xlo = cx - hx - S[0], xhi = cx + hx - S[0];
    const ellip = env.shape === 'ellipsoid';
    const inside = (p) => ellip
      ? (((p[0] - cx) / hx) ** 2 + (p[1] / hy) ** 2 + (p[2] / hz) ** 2) <= 1
      : (p[0] >= cx - hx && p[0] <= cx + hx && p[1] * p[1] + p[2] * p[2] <= rad0 * rad0);
    // generic disc containment: binary-search the largest R whose disc (centre S+uR, radius rad, plane perp u) fits the envelope
    function maxR(u, rad) {
      let e1 = Math.abs(u[0]) < 0.9 ? V.norm(V.cross(u, [1, 0, 0])) : V.norm(V.cross(u, [0, 1, 0]));
      const e2 = V.norm(V.cross(u, e1));
      const fits = (R) => { const P = V.add(S, V.mul(u, R)); if (!inside(P)) return false;
        for (let k = 0; k < 16; k++) { const a = k / 16 * 2 * Math.PI; const q = V.add(P, V.add(V.mul(e1, rad * Math.cos(a)), V.mul(e2, rad * Math.sin(a)))); if (!inside(q)) return false; } return true; };
      let lo = keep + 2, hi = 2 * (hx + hy + hz);
      if (!fits(lo)) return 0;
      for (let i = 0; i < 28; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
      return lo;
    }
    const SC = hy / 86.5;   // scale nominal distances to the housing size (h11 = 1)
    function facet(u, R, h, v, rad) {
      R *= SC;
      const rr = Math.min(R, maxR(u, rad) - 0.6);
      if (!(rr > keep + 2)) return;
      const P = V.add(S, V.mul(u, rr)), aim = dir(h, v), Z = V.add(P, V.mul(aim, 1000));
      surfaces.push({ type: 'facet', id: 'F' + (fid++), P, S0: S, Z, di: 1e300, flat: false, clip: { kind: 'disc', r: rad }, optics: { interaction: 'reflect', reflectivity: refl } });
    }
    const sph = (th, ph) => [Math.cos(th * D2R), Math.sin(th * D2R) * Math.cos(ph * D2R), Math.sin(th * D2R) * Math.sin(ph * D2R)];
    // flat sign facet: di null => spreads filament image over the sign test point
    function sign(u, R, h, v, rad) {
      R *= SC;
      const rr = Math.min(R, maxR(u, rad) - 0.6);
      if (!(rr > keep + 2)) return;
      const P = V.add(S, V.mul(u, rr)), aim = dir(h, v), Z = V.add(P, V.mul(aim, 1000));
      surfaces.push({ type: 'facet', id: 'F' + (fid++), P, S0: S, Z, di: null, flat: true, clip: { kind: 'disc', r: rad }, optics: { interaction: 'reflect', reflectivity: refl } });
    }
    function cluster(hc, vc, n, rad) {
      for (let k = 0; k < n; k++) {
        const h = hc + (((k * 0.618 + 0.07) % 1) - 0.5) * 0.5;
        const th = 72 + 18 * ((k * 0.37 + 0.11) % 1);
        const ph = (k % 2 === 0 ? 0 : 180) + (((k >> 1) % 5) - 2) * 3;
        facet(sph(th, ph), 46 + (k % 3 - 1) * 3, h, vc - (k % 3) * 0.1, rad);
      }
    }
    cluster(1.3, -1.3, 22, 20); cluster(2.0, -1.6, 12, 20); cluster(0.0, -1.65, 8, 18); cluster(-3.5, -1.65, 8, 18);
    const cutH = [-15, -11, -7, -3.5, 0, 3, 6.5, 10, 13.5, 16];
    cutH.forEach((h, i) => { const th = 64 + i * 5.5; facet(sph(th, i % 2 === 0 ? 0 : 180), 46, h, -1.65, 12); });
    // sign lines: TOP facets (ph90) image filament length HORIZONTALLY (wide h); dense + alternating R to smooth coil bumps
    [1, 1.5, 2, 2.5, 3].forEach((h, i) => { sign(sph(76, 90), 38 + (i % 2) * 5, h, 1.5, 8); sign(sph(78, 90), 38 + (i % 2) * 5, h, 0.5, 9); });
    [1.2, 1.7, 2.2].forEach((h) => sign(sph(80, 90), 40, h, 0.5, 9)); sign(sph(76, 90), 42, 3.2, 1.5, 8); sign(sph(76, 90), 42, 0.8, 1.5, 8);
    sign(sph(44, 25), 40, -8, 4, 5); sign(sph(44, 155), 40, 8, 4, 5); sign(sph(46, 50), 40, -4, 2, 5);
    sign(sph(50, 5), 40, -4, 0, 5); sign(sph(50, 175), 40, -8, 0, 5);
    facet(sph(150, 200), 24, -20, -4, 12); facet(sph(150, 160), 24, 20, -4, 12);
    // steep bowl (tops below -1), per-facet aim — fills remaining budget
    const offset = (ph) => 1.25 + 2.8 * Math.abs(Math.sin(ph * D2R));
    const rings = [ { th: 100, R: 38, rad: 10, hs: 17 }, { th: 130, R: 30, rad: 9, hs: 18 } ];
    for (const rg of rings) {
      const nseg = Math.max(8, Math.round(9 * Math.sin(rg.th * D2R)));
      for (let k = 0; k < nseg; k++) { const ph = (k + 0.5) / nseg * 360;
        const h = -rg.hs + 2 * rg.hs * ((k * 0.618 + 0.13) % 1);
        facet(sph(rg.th, ph), rg.R, h, -1.1 - offset(ph), rg.rad); }
    }
    return { surfaces: surfaces.slice(0, budget), needs: { bounces: 2 } };
  }
  RF.Solvers.register({ id: 'hl-lowbeam', name: 'HL low-beam faceted', version: '1.0', modes: ['paint'],
    settings: [],
    solve(input, settings, tools) { const out = design(input, settings); return { surfaces: out.surfaces, needs: out.needs }; } });
})(typeof globalThis !== 'undefined' ? globalThis : this);
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
