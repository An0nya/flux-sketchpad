/* Flux headlamp bench: particle1-hl-v15-agents-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-particle1-hl-v15-agents-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — US low-beam (FMVSS 108 LB2V) solver for single-filament halogen bulbs.
 *
 * A faceted reflector dish with the bulb at its focus (r = 2f/(1-cos b), the largest f that
 * fits the housing), cut into equal-flux angular cells around the bulb so that every facet
 * carries the same light.  Each facet is an exact stigmatic ellipsoid aimed at one beam
 * direction; a few extra cells of the lower half (which can only aim above the horizon) make
 * the sign / kerb light above the cut-off.
 *
 * The aim map.  A facet at azimuth phi (about the lamp axis) only reflects cleanly if its aim
 * is "inward": in direction space (X, Y) = (sin h, sin v) that is the half-plane of angle
 * centred on -phi.  The map used here keeps every aim at the centre of that half-plane
 * (direction-space angle psi = -phi, mirrored for the far half of the dish) and spends the
 * dish's polar angle beta on the radius rho along that ray by the cumulative of a target
 * intensity profile D(h, v); phi spends itself on psi by the cumulative of D's flux per
 * angle.  With that map the realised far field is proportional to D (to within the
 * bulb's own angular blur).  D is the FMVSS LB2V shape: a narrow shelf at the cut-off, a
 * dip, a hot spot 1.5-2.2 deg below it, then a wide decaying skirt.
 *
 * Defocusing: a facet whose aim wants a low intensity is built with a short image distance
 * (a strongly curved ellipsoid, i.e. a defocused spot) so its flux is spread over
 * flux / D(aim) of solid angle instead of piling into the bulb's own image.
 */
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const V = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
    madd: (a, d, t) => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t],
  };

  // ---- target beam shape: D(h, v) (relative intensity) ----
  let VTOP = -0.3;            // top of the aim density (deg); the cut-off lands above it
  const VTOP_BASE = -0.3;
  function Aof(h) {
    const ah = Math.abs(h);
    return ah <= 4.5 ? 1 : ah <= 6.5 ? 0.8 : ah <= 9 ? 0.65 : ah <= 12 ? 0.55 : ah <= 15 ? 0.4 : ah <= 18 ? 0.27
      : ah <= 22 ? 0.19 : ah <= 30 ? 0.12 : 0.07;
  }
  function Bof(v) {
    const d = VTOP - v;
    if (d < 0) return 0;
    if (d <= 0.3) return 1.0;         // cut-off shelf: a narrow, dense aim band
    if (d <= 1.2) return 0.30;
    if (d <= 2.2) return 1.0;         // hot spot
    if (d <= 3) return 0.55;
    if (d <= 4) return 0.3;
    if (d <= 6) return 0.12;
    if (d <= 8) return 0.03;
    return 0;
  }
  function Tshape(h, v) { return Aof(h) * Bof(v); }

  function build(RF, src, env, conv, opt) {
    opt = opt || {};
    conv = conv || 'A';
    const S = src.pos.slice();
    const N = 100, refl = opt.refl === undefined ? 0.9 : opt.refl;
    const bmin = 50 * D2R;
    const I = (b) => RF.Source.intensity(src, b);
    const dirU = (b, p) => [Math.cos(b), Math.sin(b) * Math.cos(p), Math.sin(b) * Math.sin(p)];

    // ---- equal-flux angular cells over the whole bowl (phi in (0, 2pi)) ----
    const NB = 400, cum = [0];
    for (let i = 1; i <= NB; i++) { const b = bmin + (Math.PI - bmin) * (i - 0.5) / NB; cum.push(cum[i - 1] + I(b) * Math.sin(b) * (Math.PI - bmin) / NB); }
    const Ftot = cum[NB];
    const bAt = (f) => { let lo = 0, hi = NB; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= f * Ftot) lo = m; else hi = m; } return bmin + (Math.PI - bmin) * (lo + 0.5) / NB; };
    const nR = opt.rings || 6;
    const cells = [];
    for (let r = 0; r < nR; r++) {
      const ba = bAt(r / nR), bb = bAt((r + 1) / nR);
      const fl = cum[Math.round(NB * (r + 1) / nR)] - cum[Math.round(NB * r / nR)];
      const nc = Math.max(1, Math.round(N * fl / Ftot));
      for (let k = 0; k < nc; k++) cells.push({ ba, bb, pa: 2 * Math.PI * k / nc, pb: 2 * Math.PI * (k + 1) / nc });
    }
    while (cells.length > N) cells.pop();
    // parabolic dish with the bulb at its focus: r = 2f/(1 - cos b), f the largest that fits the housing
    let f = Infinity;
    for (let i = 0; i <= 240; i++) {
      const b = bmin + (Math.PI - bmin) * i / 240;
      for (let j = 0; j < 12; j++) {
        const u = dirU(b, 2 * Math.PI * j / 12);
        const ed = RF.Geo.envInterval(env, S, u)[1] || 0;
        f = Math.min(f, 0.96 * ed * (1 - Math.cos(b)) / 2);
      }
    }
    let fluxSum = 0;
    for (const c of cells) {
      c.bc = 0.5 * (c.ba + c.bb); c.pc = 0.5 * (c.pa + c.pb);
      c.uc = dirU(c.bc, c.pc);
      c.r = Math.min(0.96 * (RF.Geo.envInterval(env, S, c.uc)[1] || 0), 2 * f / (1 - Math.cos(c.bc)));
      c.omega = (Math.cos(c.ba) - Math.cos(c.bb)) * (c.pb - c.pa);
      c.flux = I(c.bc) * c.omega * src.power / (2 * Math.PI * Ftot);
      fluxSum += c.flux;
    }
    // ---- aim map ----
    // Direction space (X,Y) = (sin h, sin v).  A facet at dish azimuth phi may only aim within
    // the half-plane of direction-space angle centred on -phi (else its reflected ray grazes the
    // dish).  The dish is uniform in phi (the bulb is isotropic in azimuth), so the map is:
    //   phi -> psi (direction-space angle) by the cumulative of the beam flux per angle,
    //   beta -> rho (direction-space radius) by the cumulative of D along the ray.
    // with D the target intensity.  Then T_real = const * D.
    const fracBeta = (b) => { const i = Math.max(0, Math.min(NB, Math.round((b - bmin) / (Math.PI - bmin) * NB))); return cum[i] / Ftot; };
    const RM = 0.85, NR = 340, rstep = RM / NR;
    const rayC = (psi) => {          // integral of D along the ray at direction-space angle psi
      const cx = Math.cos(psi), sy = Math.sin(psi); let cc = 0;
      for (let i = 0; i <= NR; i++) { const rho = (i + 0.5) * rstep, X = rho * cx, Y = rho * sy; if (Math.abs(X) >= 0.97 || Math.abs(Y) >= 0.97) continue; cc += Tshape(Math.asin(X) * R2D, Math.asin(Y) * R2D) * rho * rstep; }
      return cc;
    };
    const NP = 720, psGrid = [], psCum = [0];
    for (let i = 0; i <= NP; i++) { const psi = -Math.PI * i / NP; psGrid.push(psi); }
    for (let i = 1; i <= NP; i++) { psCum.push(psCum[i - 1] + 0.5 * (rayC(psGrid[i - 1]) + rayC(psGrid[i]))); }
    const psTot = psCum[NP];
    const psiFromPhi = (phi) => {      // phi in (0, 2pi) -> psi in (-pi, 0]; mirror for the second half
      const f = (phi < Math.PI ? phi : 2 * Math.PI - phi) / Math.PI;     // 0..1
      const t = f * psTot;             // f=0 -> psi=0, f=1 -> psi=-pi
      let lo = 0, hi = NP; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (psCum[m] <= t) lo = m; else hi = m; }
      const a = psCum[lo], b2 = psCum[hi], u = b2 > a ? (t - a) / (b2 - a) : 0;
      return psGrid[lo] + (psGrid[hi] - psGrid[lo]) * u;
    };
    for (const c of cells) {
      c.psi = psiFromPhi(c.pc);
      const cx = Math.cos(c.psi), sy = Math.sin(c.psi);
      // cumulative of D along the ray (rho), so beta quantile -> rho
      const w = [0]; let acc = 0;
      for (let i = 1; i <= NR; i++) {
        const rho = (i - 0.5) * rstep, X = rho * cx, Y = rho * sy;
        if (Math.abs(X) >= 0.97 || Math.abs(Y) >= 0.97) { w.push(acc); continue; }
        acc += Tshape(Math.asin(X) * R2D, Math.asin(Y) * R2D) * rho * rstep;
        w.push(acc);
      }
      const want = fracBeta(c.bc) * acc;
      let lo = 0, hi = NR;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (w[m] <= want) lo = m; else hi = m; }
      const t = w[hi] > w[lo] ? (want - w[lo]) / (w[hi] - w[lo]) : 0;
      const rho = (lo + 0.5 + t) * rstep;
      c.aimH = Math.asin(Math.max(-0.99, Math.min(0.99, rho * cx))) * R2D;
      c.aimV = Math.asin(Math.max(-0.99, Math.min(0.99, rho * sy))) * R2D;
    }
    // ---- a few cells of the lower half (which can only aim above the horizon) make the light
    // above the cut-off: the right-hand kerb shelf and the sign light points ----
    const ups = [
      { h: 4.0, v: 0.85, T: 900 },      // right kerb shelf (0.5U/1.5U 1R..R)
      { h: -5.5, v: 3.2, T: 220 },      // 2U 4L and 4U 8L
      { h: 8.5, v: 3.6, T: 160 },       // 4U 8R
    ];
    const lowCells = cells.filter((c) => c.pc > Math.PI).slice(0, ups.length);
    for (let i = 0; i < ups.length && i < lowCells.length; i++) {
      const c = lowCells[i];
      c.aimH = ups[i].h; c.aimV = ups[i].v; c.fixT = ups[i].T;
    }
    // intensity scale for defocus sizing: Tcd = Tshape * shapeScale
    {
      let integ = 0;
      for (let h = -45; h <= 45; h += 0.5) for (let v = -14; v <= 0; v += 0.25) integ += Tshape(h, v) * Math.cos(v * D2R) * (0.5 * D2R) * (0.25 * D2R);
      var shapeScale = fluxSum * refl / integ;
    }
    // ---- build surfaces ----
    const surfaces = [];
    let id = 0;
    for (const c of cells) {
      const d = RF.FarField.dirOf(c.aimH, c.aimV, conv);
      const tt = c.fixT ? 1 : Tshape(c.aimH, c.aimV);
      let di = 25000;
      if (c.fixT) {
        const want = c.flux / c.fixT;
        di = Math.min(25000, Math.max(100, c.r / Math.sqrt(want / c.omega)));
      } else if (tt > 0) {
        const Tcd = tt * shapeScale;
        const want = (opt.blobF || 1.0) * c.flux / Tcd;
        const ratio = Math.sqrt(want / c.omega);
        di = Math.min(25000, Math.max(120, c.r / ratio));
        if (c.aimV > -1.25) di = 25000;      // cut-off band: source-limited spots (sharpest edge)
      }
      const uc = c.uc, r0 = 0.96 * c.r;
      const cds = [[c.ba, c.pa], [c.bb, c.pa], [c.bb, c.pb], [c.ba, c.pb]].map(([b, p]) => dirU(b, p));
      let built = null, sc = r0;
      for (let it = 0; it < 14 && !built; it++) {
        const P = V.madd(S, uc, sc);
        const Z = V.madd(P, d, di);
        const fq = RF.Geo.facetQuadric(P, S, Z, di);
        const n = fq.n;
        let ok = true; const cs = [];
        for (const u2 of cds) {
          const den = V.dot(n, u2);
          if (!(den < 0)) { ok = false; break; }
          const want = V.dot(n, V.sub(P, S)) / den;
          const roots = RF.Geo.quadricRay(fq.A, fq.b, P, S, u2).filter((t) => t > 0);
          if (!roots.length) { ok = false; break; }
          let t = roots[0]; for (const x of roots) if (Math.abs(x - want) < Math.abs(t - want)) t = x;
          cs.push(V.madd(S, u2, t));
        }
        if (!ok) { sc *= 0.97; continue; }
        const cand = { type: 'facet', id: 'F' + id, group: 'A', P, S0: S.slice(), Z, flat: false, di,
          clip: { kind: 'poly', pts3: cs }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
        try {
          const G = RF.Geo.compile([cand]);
          for (const poly of RF.Geo.outline(G, 0)) for (const q of poly) {
            if (!RF.Geo.envInside(env, q, 0) || V.len(V.sub(q, S)) < (env.keepOut || 0) + 0.3) { ok = false; break; }
          }
        } catch (e) { ok = false; }
        if (ok) built = cand; else sc *= 0.97;
      }
      if (!built) continue;
      built.id = 'F' + (id++);
      surfaces.push(built);
    }
    return { surfaces, needs: { bounces: 3 } };
  }

  RF.Solvers.register({
    id: 'lb-solver', name: 'low beam solver', version: '0.3', modes: ['paint'],
    settings: [],
    solve(input, settings, tools) {
      const conv = (input.spec && input.spec.conv) || 'A';
      VTOP = VTOP_BASE;
      const out = build(RF, input.source, input.envelope, conv, {});
      return { surfaces: out.surfaces, needs: out.needs, notes: ['lb-solver v0.4'] };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
