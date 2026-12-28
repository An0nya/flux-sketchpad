/* Flux headlamp bench: particle1-proj12-max-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-particle1-proj12-max-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — halogen projector low beam (US FMVSS 108 LB2V).
 *
 * Projector module: elliptical reflector bowl (rev conic), cut-off shield + graded mask at the
 * second focus, aspheric (hyperbolic) collimator lens with a weak cylindrical back face that
 * spreads the beam horizontally, and an absorbing cap in front of the filament that blocks the
 * direct light.  The shield/mask is designed from a trace of the module's own image: the solver
 * traces the unmasked module to learn the intensity map at the shield plane (in angle space) and
 * then solves cell-by-cell for the transmission that lands the beam on a target pattern.
 */
(function () {
  'use strict';
  const RF = globalThis.RF;
  const D2R = Math.PI / 180;
  const R2D = 180 / Math.PI;

  // ---- target beam: intensity (cd) wanted for the nominal bulb --------------------------------
  function targetCd(h, v) {
    const ah = Math.abs(h);
    let I = 0;
    if (v <= -0.25 && v > -5.4) {
      let V;
      if (v > -0.75) V = 11500;
      else if (v > -1.0) V = 9200;
      else if (v > -1.35) V = 12500;
      else if (v > -1.72) V = 18500;
      else if (v > -2.05) V = 11000;
      else if (v > -2.6) V = 8000;
      else if (v > -3.2) V = 5000;
      else if (v > -4.2) V = 1500;
      else V = 600;
      // horizontal shape
      let Hh = 1;
      if (h < -2.5 && v > -1.05) Hh = 0.78;           // left side of the 0.86D row (max 12 000)
      if (ah > 26) Hh *= Math.max(0, 1 - (ah - 26) / 8);
      I = V * Hh;
    }
    // glow above the cut-off: sign points and the right-hand step
    if (v > -0.25 && v <= 5.2 && ah <= 16) {
      let G = 120;
      if (ah > 10) G = 120 * Math.max(0, (16 - ah) / 6);
      if (v > 3.6) G *= Math.max(0, (5.2 - v) / 1.6);
      if (h < -1.5) {
        if (v > 0.85) G = Math.min(G, 150);
        else if (v > 0.35) G = Math.min(G, 280);
      }
      if (h >= 0.8 && h <= 3.5) {
        if (v > 0.3 && v < 0.75) G = Math.max(G, 2100);
        else if (v > 1.25 && v < 1.75) G = Math.max(G, 620);
      }
      I = Math.max(I, G);
    }
    return I;
  }

  // ---- mask grid (degrees) ---------------------------------------------------------------------
  const H_EDGES = [-35, -28, -22, -18, -15, -13, -11, -9, -7.5, -6, -5, -4.2, -3.5, -2.8, -2.2, -1.6, -1.0, -0.4, 0.4, 1.0, 1.6, 2.2, 2.8, 3.5, 4.2, 5, 6, 7.5, 9, 11, 13, 15, 18, 22, 28, 35];
  const V_EDGES = [-9, -7, -6, -5.2, -4.6, -4.2, -3.8, -3.4, -3.0, -2.7, -2.4, -2.1, -1.9, -1.75, -1.6, -1.45, -1.3, -1.15, -1.0, -0.9, -0.8, -0.7, -0.6, -0.5, -0.42, -0.35, -0.3, -0.25, -0.2, -0.15, 0, 0.15, 0.3, 0.45, 0.6, 0.9, 1.2, 1.45, 1.6, 1.8, 2.1, 2.5, 3.0, 3.6, 4.2, 5, 6];
  const QUANT = [0, 0.01, 0.02, 0.04, 0.07, 0.12, 0.2, 0.3, 0.42, 0.56, 0.7, 0.85, 1];
  const quant = (T) => { let b = 1; for (const q of QUANT) if (Math.abs(q - T) < Math.abs(b - T)) b = q; return b; };

  function buildCells() {
    const cells = [];
    for (let i = 0; i + 1 < H_EDGES.length; i++) for (let j = 0; j + 1 < V_EDGES.length; j++)
      cells.push({ h0: H_EDGES[i], h1: H_EDGES[i + 1], v0: V_EDGES[j], v1: V_EDGES[j + 1], T: 1 });
    return cells;
  }

  function maskSurfaces(cells, xS, f, beta, hLim) {
    const out = [];
    let i = 0;
    const mk = (h0, h1, v0, v1, T) => {
      const y0 = f * Math.tan(h0 * D2R), y1 = f * Math.tan(h1 * D2R);
      const z0 = f * Math.tan((beta - v0) * D2R), z1 = f * Math.tan((beta - v1) * D2R);
      const zl = Math.min(z0, z1), zh = Math.max(z0, z1);
      const pts = [[xS, y0, zl], [xS, y1, zl], [xS, y1, zh], [xS, y0, zh]];
      const optics = T <= 0.001 ? { interaction: 'absorb' } : { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: T };
      out.push({ type: 'plane', id: 'mk' + (i++), P: [xS, 0, 0], n: [-1, 0, 0], clip: { kind: 'poly', pts3: pts }, optics });
    };
    for (const c of cells) if (c.T < 0.999) mk(c.h0, c.h1, c.v0, c.v1, c.T);
    // frame: everything else on the shield plane is black (cover the whole disc inside the envelope)
    const Rf = hLim.Rf, ylo = f * Math.tan(-35 * D2R), yhi = f * Math.tan(35 * D2R);
    const zlo = f * Math.tan((beta - 6) * D2R), zhi = f * Math.tan((beta + 9) * D2R);   // grid z range
    const yAt = (z) => { const q = (Rf - 0.06) * (Rf - 0.06) - z * z; return q > 1 ? Math.sqrt(q) : 0; };
    const rect = (y0, y1, z0, z1) => {
      if (!(y1 > y0 + 0.01) || !(z1 > z0 + 0.01)) return;
      out.push({ type: 'plane', id: 'mk' + (i++), P: [xS, 0, 0], n: [-1, 0, 0],
        clip: { kind: 'poly', pts3: [[xS, y0, z0], [xS, y1, z0], [xS, y1, z1], [xS, y0, z1]] }, optics: { interaction: 'absorb' } });
    };
    rect(yhi, yAt(Math.max(Math.abs(zlo), Math.abs(zhi))), zlo, zhi);
    rect(-yAt(Math.max(Math.abs(zlo), Math.abs(zhi))), ylo, zlo, zhi);
    const zR = Rf - 0.06;
    for (let a = zhi; a < zR - 0.5; a += 5) { const b = Math.min(a + 5, zR); const yl = yAt(b); rect(-yl, yl, a, b); }
    for (let b = zlo; b > -zR + 0.5; b -= 5) { const a = Math.max(b - 5, -zR); const yl = yAt(a); rect(-yl, yl, a, b); }
    return out;
  }

  // ---- geometry ------------------------------------------------------------------------------
  function opticalCore(input, over) {
    const S = input.source.pos, env = input.envelope;
    const cx = env.center[0], hx = env.half[0];
    const xmin = cx - hx, xmax = cx + hx;
    const R = Math.min(env.half[1], env.half[2]);
    const xs = S[0] - xmin;
    const n = 1.49;
    let aL = Math.min(58, R - 2);
    aL = Math.min(aL, (xmax - S[0]) / 3.25);
    const f = 0.72 * aL;
    let d = 1.38 * aL;
    if (over && over.d) d = over.d;
    let v1 = Math.min(29.5, xs - 2.0);
    if (!(v1 > 6)) v1 = Math.max(5.5, xs - 1.5);
    const v2 = v1 + d;
    const Rb = 2 * v1 * v2 / (v1 + v2), kb = -Math.pow((v2 - v1) / (v2 + v1), 2);
    const rmax = Math.sqrt(v1 * v2);
    let rrim = Math.min(R - 1.0, rmax - 0.4);
    if (over && over.rrim) rrim = over.rrim;
    const beta = over && over.beta !== undefined ? over.beta : -1.0;
    const out = [];
    out.push({ type: 'rev', id: 'bowl', O: [S[0] - v1, S[1], S[2]], W: [1, 0, 0], seg: { kind: 'conic', zv: 0, R: Rb, k: kb, r0: 0, r1: rrim }, front: -1, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity } });

    // wide/low corner facets: outer rim sectors aimed at the +/-20 deg, 4 deg down corners
    if (!over || over.corners !== false) {
      const r0 = Math.max(rrim - 5.5, 0.8 * rrim), r1 = rrim;
      const xAt = (r) => S[0] - v1 + RF.Geo.conicSag(Rb, kb, r);
      const zc = f * Math.tan((beta + 4.0) * D2R), yc = f * Math.tan(20 * D2R);
      for (const sgn of [1, -1]) {
        const F2i = [S[0] + d, S[1] + sgn * yc, S[2] + zc];
        const az0 = sgn > 0 ? 20 * D2R : 160 * D2R, az1 = az0 + 50 * D2R;
        out.push(sectorFacet('cf' + (sgn > 0 ? 'R' : 'L'), xAt, r0, r1, az0, az1, F2i, S, input.limits.reflectivity));
      }
    }

    // cap: blocks the direct filament light that would reach the lens
    const xL = S[0] + d + f;
    const rcap = 4.25;
    const xcap = rcap * (xL - S[0]) / aL * 0.92;
    out.push({ type: 'plane', id: 'cap', P: [S[0] + xcap, S[1], S[2]], n: [-1, 0, 0], clip: { kind: 'disc', r: rcap }, optics: { interaction: 'absorb' } });

    // lens: hyperbolic front face (focus at F2), cylindrical spreader on the back face, tilted about F2
    const fc = aL / 0.341;
    const cxH = 1 / ((n - 1) * fc);
    const Rl = (n - 1) * f;
    const sagF = RF.Geo.conicSag(Rl, -n * n, aL);
    const back = { z: sagF + 1.5, curv: [cxH, 0, 0] };
    const O0 = [xL, S[1], S[2]];
    const b = beta * D2R, cs = Math.cos(b), sn = Math.sin(b), F2 = [S[0] + d, S[1], S[2]];
    const rot = (p) => { const qx = p[0] - F2[0], qz = p[2] - F2[2]; return [F2[0] + qx * cs - qz * sn, p[1], F2[2] + qx * sn + qz * cs]; };
    const rv = (v) => [v[0] * cs - v[2] * sn, v[1], v[0] * sn + v[2] * cs];
    out.push({ type: 'lens', id: 'lens', O: rot(O0), W: rv([1, 0, 0]), r: aL, ref: rv([0, 1, 0]),
      front: { z: 0, R: Rl, k: -n * n }, back, ior: n });
    // aperture stop: light that misses the lens is absorbed
    out.push({ type: 'rev', id: 'stop', O: [xL - 0.2, S[1], S[2]], W: [1, 0, 0],
      seg: { kind: 'line', z0: 0, r0: aL - 0.4, z1: 0, r1: R - 0.15 }, front: 1, optics: { interaction: 'absorb' } });
    return { out, d, f, aL, beta, xL, S, R, rrim };
  }

  // one sector patch of an ellipsoid with foci S0 and F2i
  function sectorFacet(id, xAt, r0, r1, az0, az1, F2i, S0, refl) {
    const azm = (az0 + az1) / 2, rm = (r0 + r1) / 2;
    const P = [xAt(rm), S0[1] + rm * Math.cos(azm), S0[2] + rm * Math.sin(azm)];
    const dv = [F2i[0] - P[0], F2i[1] - P[1], F2i[2] - P[2]], di = Math.hypot(dv[0], dv[1], dv[2]);
    const Z = [P[0] + dv[0] * 2, P[1] + dv[1] * 2, P[2] + dv[2] * 2];
    const poly = [[r0, az0], [r1, az0], [r1, az1], [r0, az1]].map(([r, az]) => [xAt(r), S0[1] + r * Math.cos(az), S0[2] + r * Math.sin(az)]);
    return { type: 'facet', id, P, S0: S0.slice(), Z, di, clip: { kind: 'poly', pts3: poly, ref: [Math.cos(azm), Math.sin(azm), 0] },
      optics: { interaction: 'reflect', reflectivity: refl } };
  }

  // ---- trace helper: far-field image at probe points -----------------------------------------
  function probe(tools, surfaces, cells, rays) {
    const pts = cells.map((c) => [(c.h0 + c.h1) / 2, (c.v0 + c.v1) / 2, 0]);
    const r = tools.trace(surfaces, { rays, spec: true, probe: pts, bounces: 6 });
    if (!r || !r.spec || !r.spec.probe) return null;
    return r.spec.probe.map((q) => (q && q.cd > 0 ? q.cd : 0));
  }

  function solve(input, settings, tools) {
    const { out: core, d, f, aL, beta, xL } = opticalCore(input, input && settings && settings._over);
    const cells = buildCells();
    const xS = input.source.pos[0] + d;
    const Rr = Math.min(input.envelope.half[1], input.envelope.half[2]);
    const zfr = f * Math.tan((beta + 20) * D2R);
    const hLim = { Rf: Rr, hl: Math.atan(Math.sqrt(Math.max(1, (Rr - 1.5) * (Rr - 1.5) - zfr * zfr)) / f) * R2D };
    const mk = (c) => maskSurfaces(c, xS, f, beta, hLim);

    // 1. unmasked image
    let got = probe(tools, core, cells, 100000);
    if (!got) return { surfaces: core, needs: { bounces: 5 }, notes: ['no probe'] };
    for (const c of cells) c.T = 1;
    // 2. multiplicative fit of the mask transmission
    for (let it = 0; it < 5; it++) {
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i], g = Math.max(got[i], 0.5), tg = targetCd((c.h0 + c.h1) / 2, (c.v0 + c.v1) / 2);
        const ratio = tg > 0.5 ? tg / g : 1e-4;
        c.T = Math.max(0, Math.min(1, c.T * Math.pow(ratio, 0.75) * (ratio > 1 ? 1 : 1)));
      }
      const surfaces = core.concat(mk(cells));
      got = probe(tools, surfaces, cells, 100000);
      if (!got) break;
    }
    for (const c of cells) c.T = quant(c.T);
    const surfaces = core.concat(mk(cells));
    return { surfaces, needs: { bounces: 5 }, notes: ['aL ' + aL.toFixed(1) + ' f ' + f.toFixed(1) + ' d ' + d.toFixed(1)] };
  }

  RF.Solvers.register({
    id: 'halogen-proj', name: 'Halogen projector low beam (US LB2V)', version: '1.0', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve,
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
