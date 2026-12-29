/* Flux headlamp bench: hy41flash-hl-v15-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-hy41flash-hl-v15-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Low-beam solver for single-filament halogen bulbs in real headlamp housings.
 *
 * Architecture: a star-shaped shell around the filament catches every ray leaving
 * the bulb outside its black cap.  The shell is a black absorber; on selected tiles
 * a full-size collimating reflector facet sits behind a partially transmitting
 * filter sheet (a graded coating / attenuator).  The filter controls each facet's
 * flux linearly without changing its aperture or beam footprint, so one attributed
 * engine trace gives an exact linear basis for fitting the beam.
 *
 * Facets that form the cut-off are edge-anchored: only tiles whose vertical source
 * image is small (side / equator of the bulb) are used, and their aim puts the
 * sharp upper limb of the filament's image on the 0.4 D cut-off line.  A measured
 * per-facet exit-energy basis drives a direct multiplicative closed-loop flux fit to
 * an FMVSS LB2V / IIHS target with upper caps, plus per-facet top-edge alignment
 * and a measured glow trim against the upper-band regulations.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const V = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  const CUT = -0.4;
  function target(H, Vv) {
    const ah = Math.abs(H), u = CUT - Vv;
    if (u >= -0.02) {
      let g;
      if (H < 0.5) g = 240 * Math.exp(-Math.max(0, Vv + 0.4) / 5.0);
      else {
        const right = Math.exp(-(((H - 2.0) / 7.0) ** 2));
        g = 250 + 700 * right * Math.exp(-Math.max(0, Vv - 0.1) / 2.8);
      }
      g *= Math.exp(-((ah / 24) ** 2));
      g *= clamp((8.5 - Vv) / 2.5, 0, 1);
      return g;
    }
    const base = 10500 * Math.exp(-((H / 21) ** 2));
    const I0 = H <= 0 ? base : base + 20000 * Math.exp(-(((H - 2.5) / 5.0) ** 2));
    const decay = u <= 3 ? Math.exp(-u / 2.6) : Math.exp(-3 / 2.6) * Math.exp(-(u - 3) / 1.25);
    return I0 * decay;
  }

  const SH0 = -25, SH1 = 25, SV0 = -10, SV1 = 10, SST = 0.5;
  const NSH = Math.round((SH1 - SH0) / SST) + 1, NSV = Math.round((SV1 - SV0) / SST) + 1, NS = NSH * NSV;
  const TARGET = new Float64Array(NS), CAP = new Float64Array(NS), W = new Float64Array(NS);
  for (let j = 0; j < NSV; j++) for (let i = 0; i < NSH; i++) {
    const h = SH0 + i * SST, v = SV0 + j * SST, q = j * NSH + i;
    TARGET[q] = target(h, v) * (v < CUT - 0.05 && h > 0.5 && h < 5 && v > -4.5 ? 1.35 : 1);
    let c = 36000;
    if (v >= CUT - 0.05) {
      if (v > 7) c = 80;
      else if (v > 3) c = 300;
      else if (h < 0.5) c = 450;
      else if (h < 3.5) c = 1100;
      else c = 650;
    } else {
      if (Math.hypot(h + 3.5, v + 0.86) < 0.6) c = Math.min(c, 10500);
      if (Math.hypot(h - 4, v + 4) < 0.6) c = Math.min(c, 11000);
    }
    CAP[q] = c;
    let w = v < CUT - 0.05 ? 2.0 : 1.0;
    for (const [ph, pv] of [[1.3, -0.6], [2, -1.5], [3, -1.3], [4, -1.3], [-3.5, -0.86], [0, -0.86], [-9, -2], [9, -2], [-12, -2], [12, -2], [-15, -2], [15, -2], [-20, -4], [20, -4]]) {
      if (Math.abs(h - ph) < 0.8 && Math.abs(v - pv) < 0.8) w = Math.max(w, (ph === 2 && pv === -1.5) || (ph === 4 && pv === -1.3) ? 12.0 : 6.0);
    }
    W[q] = w;
  }
  const FH0 = -25, FV0 = -10, FST = 0.25;
  const NFH = Math.round((SH1 - SH0) / FST) + 2, NFV = Math.round((SV1 - SV0) / FST) + 2;
  const KOM = (2 * SST * D2R) ** 2;

  function solve(input, settings, tools) {
    const src = input.source, env = input.envelope, lim = input.limits || {};
    const S = src.pos.slice();
    const reflect = lim.reflectivity > 0 ? lim.reflectivity : 0.9;
    const budget = Math.max(20, lim.maxFacets || 100);
    const filamentL = src.length || 4.5, filamentD = 2 * (src.radius || 0.7);
    const minHalf = Math.min(...env.half);
    const margin = clamp(minHalf * 0.055, 2.0, 5.0);
    const gap = clamp(margin * 1.5, 3.0, 6.0);

    const sDir = (th, ph) => [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
    const thMin = 78 * D2R, thMax = 174 * D2R;
    const nTh = 5, nPh = Math.min(18, Math.max(8, Math.floor((budget - 6) / nTh)));
    const dTh = (thMax - thMin) / nTh, dPh = 2 * Math.PI / nPh;
    const oD = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];

    const tiles = [];
    for (let i = 0; i < nTh; i++) {
      const th = thMin + (i + 0.5) * dTh;
      for (let j = 0; j < nPh; j++) {
        const ph = -Math.PI + (j + 0.5) * dPh;
        const s = sDir(th, ph), Rmax = RF.Geo.envInterval(env, S, s)[1];
        if (!(Rmax > 14)) continue;
        const cs4 = oD.map(([dt, dp]) => sDir(th + dt * dTh, ph + dp * dPh));
        const proj = (cs, rad) => {
          const c = V.dot(cs, s);
          return [S[0] + rad * (s[0] + cs[0] - c * s[0]),
                  S[1] + rad * (s[1] + cs[1] - c * s[1]),
                  S[2] + rad * (s[2] + cs[2] - c * s[2])];
        };
        const tol = -margin / Math.max(1, minHalf);
        const fits = (rad) => rad > 10 && RF.Geo.envInside(env, V.add(S, V.mul(s, rad)), tol) &&
          cs4.every((cs) => RF.Geo.envInside(env, proj(cs, rad), tol));
        let lo = 10, hi = Rmax, R = 0;
        for (let it = 0; it < 24; it++) {
          const mid = (lo + hi) / 2;
          if (fits(mid)) { lo = mid; R = mid; } else hi = mid;
        }
        if (R < 11) continue;
        const P = V.add(S, V.mul(s, R));
        const corners = cs4.map((cs) => V.add(S, V.mul(cs, R)));
        const axV = Math.abs(Math.sin(th) * Math.cos(th) * Math.sin(ph));
        const vSrc = (filamentL * axV + filamentD * Math.sqrt(Math.max(0, 1 - axV * axV))) / R * R2D;
        const side = 2 * (src.radius || 0.7) * filamentL, ends = Math.PI * (src.radius || 0.7) ** 2;
        const wSrc = (side * Math.sin(th) + ends * Math.abs(Math.cos(th))) / (Math.PI * 2 * Math.PI * (src.radius || 0.7) * (filamentL + (src.radius || 0.7)));
        tiles.push({ i, j, th, ph, s, R, P, corners, cs4,
          vSrc, dtop: 0.5 * vSrc,
          flux: src.power * wSrc * Math.sin(th) * dTh * dPh * reflect });
      }
    }
    const nT = tiles.length;

    // Only side facets (|sin ph| small) avoid projecting the 4.5 mm axial
    // filament vertically, so only they can form the sharp cut-off.
    const order = Array.from({ length: nT }, (_, k) => k).sort((a, b) => tiles[a].vSrc - tiles[b].vSrc || a - b);
    const nFg = Math.round(nT * 0.35);
    const roles = new Array(nT);
    const cutSet = new Set(), fgSet = new Set();
    for (let k = 0; k < nT; k++) if (Math.abs(Math.sin(tiles[k].ph)) < 0.40) cutSet.add(k);
    for (const k of order) if (!cutSet.has(k) && fgSet.size < nFg) fgSet.add(k);
    for (let k = 0; k < nT; k++) {
      const t = tiles[k], i = t.i, j = t.j, cosPh = Math.cos(t.ph);
      const u = ((j * 5 + i * 7 + 3) % 17) / 16;
      const side = cosPh >= 0 ? -1 : 1;
      const H = side < 0 ? -22 + 23 * Math.pow(u, 1.25) : -1 + 23 * Math.pow(u, 1.25);
      if (cutSet.has(k)) roles[k] = { H, Vtop: CUT, soft: false };
      else if (fgSet.has(k)) roles[k] = { H, Vtop: CUT - 1.4 - 1.8 * ((i * 3 + j) % 5) / 5, soft: false };
      else {
        const gh = ((j * 7 + i * 3 + 2) % 13) / 12, gv = ((i * 5 + j * 2) % 7) / 6;
        const gH = gh < 0.4 ? 0.5 + 3 * (gh / 0.4) : -12 + 24 * ((gh - 0.4) / 0.6);
        const gV = gv < 0.4 ? 0.25 + 0.35 * (gv / 0.4) : 1.0 + 2.0 * ((gv - 0.4) / 0.6);
        roles[k] = { H: gH, Vtop: gV, soft: true };
      }
    }
    // a few dedicated sign-point glow facets (4U 8L/R)
    let nSign = 0;
    for (const k of order) {
      if (nSign >= 4) break;
      if (!roles[k].soft) continue;
      roles[k] = { H: nSign % 2 ? 8 : -8, Vtop: 4.0, soft: true };
      nSign++;
    }

    const pars = [];
    for (let k = 0; k < nT; k++) {
      const t = tiles[k], r = roles[k];
      const Vaim = r.soft ? r.Vtop : r.Vtop - t.dtop;
      pars.push({ H: r.H, Vaim, aim: RF.FarField.dirOf(r.H, Vaim, 'A') });
    }

    function build(tr) {
      const surfaces = [], mirrors = [];
      for (let k = 0; k < nT; k++) {
        const t = tiles[k], p = pars[k], tr_k = tr[k];
        surfaces.push({ type: 'plane', id: 'abs' + k, P: t.P, n: V.mul(t.s, -1),
          clip: { kind: 'poly', pts3: t.corners }, optics: { interaction: 'absorb' } });
        if (tr_k < 0.01) continue;
        const Rm = Math.max(10, t.R - gap);
        const Rf = Math.max(6.5, Rm - Math.max(3.0, 0.06 * Rm));
        const Pm = V.add(S, V.mul(t.s, Rm));
        const Pf = V.add(S, V.mul(t.s, Rf));
        const ptsM = t.cs4.map((cs) => V.add(Pm, V.mul(V.sub(cs, t.s), Rm)));
        // the filter sits well in front of the curved mirror's maximum sag and is
        // slightly oversized, so no ray from the filament can bypass it
        const ptsF = t.cs4.map((cs) => V.add(Pf, V.mul(V.sub(cs, t.s), Rf * 1.06)));
        surfaces.push({ type: 'plane', id: 'flt' + k, P: Pf, n: V.mul(t.s, -1),
          clip: { kind: 'poly', pts3: ptsF },
          optics: { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: tr_k } });
        surfaces.push({ type: 'facet', id: 'mir' + k, P: Pm, S0: S, Z: V.add(Pm, V.mul(p.aim, 1000)),
          vg: [0, 0], axv: [0, 0, 1], flat: false, clip: { kind: 'poly', pts3: ptsM },
          optics: { interaction: 'reflect', reflectivity: reflect } });
        mirrors.push({ k, idx: surfaces.length - 1, flt: surfaces.length - 2 });
      }
      return { surfaces, mirrors };
    }

    function calibrate(tr, rays) {
      const { surfaces, mirrors } = build(tr);
      const all = surfaces.concat([shield]).concat(input.fixed || []);
      const sc = Object.assign({}, input, { sim: Object.assign({}, input.sim || {}, { bounces: Math.max(4, (input.limits && input.limits.bounces) || 4) }) });
      const P = RF.Engine.prepare(sc, all);
      P.recordExit = true; P.exitCap = rays; P.recordHits = true; P.hitCap = rays;
      const c = RF.Engine.runSync(P, rays, 0);
      const map = new Int32Array(surfaces.length).fill(-1);
      for (let j = 0; j < mirrors.length; j++) map[mirrors[j].flt] = j;
      const nM = mirrors.length;
      const fine = new Float64Array(nM * NFH * NFV), back = new Float64Array(NFH * NFV);
      const ex = c.ex, rayK = c.rayK, nFine = NFH * NFV;
      for (let q = 0; q < ex.n; q++) {
        const hv = RF.FarField.hvOf([ex.d[3 * q], ex.d[3 * q + 1], ex.d[3 * q + 2]], 'A');
        const ih = Math.floor((hv[0] - FH0) / FST), jv = Math.floor((hv[1] - FV0) / FST);
        if (!(ih >= 0 && ih < NFH && jv >= 0 && jv < NFV)) continue;
        const cell = jv * NFH + ih, e = ex.e[q];
        const k = ex.b[q] === 0 ? -1 : map[(rayK ? rayK[ex.i[q]] : 0) - 1];
        if (k >= 0) fine[k * nFine + cell] += e; else back[cell] += e;
      }
      const B = new Float64Array(NS * nM), D = new Float64Array(NS);
      for (let j = 0; j < NSV; j++) for (let i = 0; i < NSH; i++) {
        const fi = 2 * i, fj = 2 * j, s = j * NSH + i;
        let dsum = 0;
        for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) dsum += back[(fj + dj) * NFH + fi + di];
        D[s] = dsum / KOM;
        for (let k = 0; k < nM; k++) {
          const off = k * nFine;
          let esum = 0;
          for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) esum += fine[off + (fj + dj) * NFH + fi + di];
          B[s * nM + k] = esum / KOM;
        }
      }
      // Direct multiplicative closed-loop controller on the ACTUAL intensity.
      // B[s,k] already includes each facet's current transmission, so the
      // current intensity is D[s] + sum_k B[s,k] and the contribution share is B[s,k]/act.
      const logF = new Float64Array(nM);
      for (let s = 0; s < NS; s++) {
        const off = s * nM;
        let act = D[s]; for (let k = 0; k < nM; k++) act += B[off + k];
        if (!(act > 0)) continue;
        let r = 1;
        if (act < TARGET[s] * 0.95) r = (TARGET[s] + 5) / (act + 5);
        else if (act > CAP[s]) r = CAP[s] / act;
        else continue;
        const lr = clamp(Math.log(r), -1.2, 1.2) * W[s];
        for (let k = 0; k < nM; k++) {
          const c = B[off + k];
          if (c > 0) logF[k] += lr * (c / act);
        }
      }
      const next = tr.slice();
      for (let j = 0; j < nM; j++) {
        const k = mirrors[j].k;
        const hi = roles[k].soft ? clamp(2.5 / Math.max(1, tiles[k].flux), 0.04, 0.35) : 1.0;
        next[k] = clamp(tr[k] * Math.exp(clamp(logF[j], -0.9, 0.9)), 0.004, hi);
      }
      // per-facet top-edge alignment from the measured basis
      const edge = new Float64Array(nT);
      for (let j = 0; j < nM; j++) {
        const k = mirrors[j].k;
        if (roles[k].soft || roles[k].Vtop !== CUT) continue;
        const prof = new Float64Array(NFV), off = j * nFine;
        for (let vi = 0; vi < NFV; vi++) {
          let z = 0;
          for (let hi = 0; hi < NFH; hi++) z += fine[off + vi * NFH + hi];
          prof[vi] = z;
        }
        let tot = 0; for (let vi = 0; vi < NFV; vi++) tot += prof[vi];
        if (tot < 1) continue;
        let acc = 0, topV = SV1;
        for (let vi = 0; vi < NFV; vi++) {
          acc += prof[vi];
          if (acc >= 0.96 * tot) { topV = FV0 + vi * FST; break; }
        }
        edge[k] = CUT - topV;
      }
      const gOpts = { win: (input.spec && input.spec.window) || [-25, 25, -10, 15], step: (input.spec && input.spec.step) || 0.05, conv: (input.spec && input.spec.conv) || 'A', distance: Infinity };
      return { tr: next, mirrors: nM, G: RF.FarField.build(c, [gOpts]), edge };
    }

    // Front spill shield: block direct filament rays into the sky and deep
    // foreground without touching the reflected low beam (V ~ -0.4 .. -6 deg).
    const front = RF.Geo.envInterval(env, S, [1, 0, 0])[1];
    let xSh = S[0] + Math.max(12, front - 2);
    let ySh = Math.min(env.half[1] * 0.8, 55), zSh = Math.min(env.half[2] * 0.7, 35);
    for (let it = 0; it < 12; it++) {
      const z0 = S[2] + zSh * 0.25, z1 = S[2] + zSh * 1.15;
      const corners = [[-ySh, z0], [ySh, z0], [ySh, z1], [-ySh, z1]];
      if (corners.every(([dy, dz]) => RF.Geo.envInside(env, [xSh, S[1] + dy, dz], -0.01))) break;
      ySh *= 0.85; zSh *= 0.85;
    }
    const shield = { type: 'plane', id: 'spillTop', P: [xSh, S[1], S[2] + zSh * 0.7], n: [-1, 0, 0],
      clip: { kind: 'rect', hx: ySh, hy: zSh * 0.45 }, optics: { interaction: 'absorb' } };

    let tr = new Float64Array(nT);
    for (let k = 0; k < nT; k++) tr[k] = roles[k].soft ? clamp(2.5 / Math.max(1, tiles[k].flux), 0.04, 0.35) : 1.0;
    let info = null, edgeCorr = 0;
    for (let round = 0; round < 5; round++) {
      info = calibrate(tr, 200000 + round * 100000);
      tr = info.tr;
      if (round < 4) {
        for (let k = 0; k < nT; k++) {
          const e = info.edge[k];
          if (!e) continue;
          const d = clamp(0.7 * e, -1.5, 1.5);
          pars[k].Vaim += d;
          pars[k].aim = RF.FarField.dirOf(pars[k].H, pars[k].Vaim, 'A');
          edgeCorr = Math.max(edgeCorr, Math.abs(d));
        }
      }
    }
    // final per-facet top-edge alignment on the converged transmissions
    info = calibrate(tr, 600000);
    for (let k = 0; k < nT; k++) {
      const e = info.edge[k];
      if (!e) continue;
      const d = clamp(0.9 * e, -1.5, 1.5);
      pars[k].Vaim += d;
      pars[k].aim = RF.FarField.dirOf(pars[k].H, pars[k].Vaim, 'A');
      edgeCorr = Math.max(edgeCorr, Math.abs(d));
    }
    // centre the built cut-off on -0.4 deg so the VOL aim does not shift the beam
    {
      const b = RF.Spec.scanCut(info.G, -2.5, -1.9, 1.1, 0.05, 0.1, 0.25, 0, 0, [CUT, 0]);
      if (b && b.g > 0.13) {
        const d = clamp(0.8 * (CUT - b.v), -1.5, 1.5);
        for (let k = 0; k < nT; k++) if (roles[k].Vtop === CUT) {
          pars[k].Vaim += d;
          pars[k].aim = RF.FarField.dirOf(pars[k].H, pars[k].Vaim, 'A');
        }
        edgeCorr += d;
      }
    }
    let out = build(tr);
    out.surfaces.push(shield);
    // Trim glow transmission against the measured upper-band caps and minimums.
    const gOpts2 = { win: (input.spec && input.spec.window) || [-25, 25, -10, 15], step: (input.spec && input.spec.step) || 0.05, conv: (input.spec && input.spec.conv) || 'A', distance: Infinity };
    for (let it = 0; it < 3; it++) {
      const sc2 = Object.assign({}, input, { sim: Object.assign({}, input.sim || {}, { bounces: 4 }) });
      const P = RF.Engine.prepare(sc2, out.surfaces.concat(input.fixed || []));
      P.recordExit = true; P.exitCap = 400000; P.recordHits = false;
      const c = RF.Engine.runSync(P, 400000, 0);
      const G = RF.FarField.build(c, [gOpts2]);
      const I = (h, v) => RF.FarField.intensityAt(G, h, v, 0.229).cd;
      let hi15 = 0, hi1 = 0, lo05 = 1e9, lo4 = 1e9;
      for (let h = 1; h <= 3; h += 0.5) { hi15 = Math.max(hi15, I(h, 1.5)); lo05 = Math.min(lo05, I(h, 0.5)); }
      for (let h = -10; h <= -1.5; h += 0.5) hi1 = Math.max(hi1, I(h, 1));
      lo4 = Math.min(I(8, 4), I(-8, 4));
      const sHi = Math.min(1080 / Math.max(1, hi15), 540 / Math.max(1, hi1));
      const sLo = Math.max(600 / Math.max(1, lo05), 78 / Math.max(1, lo4));
      const s = clamp(Math.min(sHi, sLo), 0.3, 2.0);
      if (Math.abs(s - 1) < 0.06) break;
      for (let k = 0; k < nT; k++) if (roles[k].soft) tr[k] = clamp(tr[k] * s, 0.005, 0.6);
      out = build(tr);
      out.surfaces.push(shield);
    }
    let flux = 0;
    for (let k = 0; k < nT; k++) flux += tr[k];
    return { surfaces: out.surfaces, needs: { bounces: 4 },
      notes: ['tiles=' + nT, 'mirrors=' + out.mirrors.length, 'cut=' + cutSet.size, 'sumT=' + flux.toFixed(1), 'corr=' + edgeCorr.toFixed(2)] };
  }

  root.RF.Solvers.register({
    id: 'halogen-lowbeam', name: 'Halogen low-beam reflector', version: '0.4',
    modes: ['spec'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
