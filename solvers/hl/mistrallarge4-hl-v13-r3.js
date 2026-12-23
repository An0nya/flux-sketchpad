/* Flux headlamp bench: mistrallarge4-hl-v13-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-mistrallarge4-hl-v13-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — "hl-facet": a faceted freeform low-beam reflector for single-filament halogen bulbs in a real
 * headlamp housing (Spec mode, FMVSS-style judged far field).
 *
 * Approach
 * --------
 * 1. Read the regulation spec (input.spec) and the bulb/housing (input.source, input.envelope) and synthesise a
 *    wanted beam pattern in cd as a function of (H, V) degrees: a flat cut-off line (left, rising slightly to the
 *    right shoulder), a left band for left-edge reach, a hot spot right of centre, a right band and far corners,
 *    fading out below ~4D. Above the line: nothing but a few blurred "glow" tiles (sign / shoulder minimums).
 * 2. Rasterise that pattern as a paint on the spec target plane and hand it to RF.ModeA.plan, which carves the
 *    housing wall into `maxFacets` equal-flux paraboloid tiles (spokes) and partitions the paint into zones whose
 *    aims become the tiles' aims. Because every tile carries ~equal flux, aims may be permuted freely:
 *    cut-off zones go to the tiles whose images are thinnest in V, and each is edge-anchored (its image top is put
 *    on the cut-off line) — that is what makes a sharp, level cut-off.
 * 3. Compliance: every tile is rebuilt with shrinking radii until it lies inside the envelope and outside the bulb
 *    clearance, tested with the host's own checks; tiles whose direction is blocked by the bulb cap (input.fixed)
 *    are never used.
 * 4. Calibrate: trace the design (tools.trace, spec: true) and feed back (a) a global image-blur multiplier so the
 *    peak lands near ~24,000 cd whatever the housing captures, and (b) per-cell paint boosts at the spec test
 *    points that miss their bounds. Two iterations. Deterministic: traces use the scene seed, no clocks, no RNG.
 */
(function () {
  'use strict';

  // ---- the wanted beam pattern, in cd, as a function of (h, v) degrees (convention A: h+ = right, v+ = up)
  const DEFAULTS = {
    lineL: -0.15, lineR: 0.15, rise: 0.5,        // cut-off line v(h): flat left, rising to the right shoulder
    left: 14000, leftH: -5.5, leftW: 10,         // left band (left-edge reach)
    hot: 34000, hotH: 2.5, hotW: 3.2,            // hot spot just right of centre, under the cut-off
    right: 7500, rightH: 12, rightW: 12,         // right mid band
    far: 4500, farW: 5,                          // far corners (4D 20L/R, curve reach)
    bandDip: 0.95, botV: -4.3,                   // vertical profile: flat band, fade out at the bottom
    glowLeftH: [], glowLeftV: [0.45],   // above-cut-off aims, left (signs)
    glowRightH: [1.5, 3, 6, 11, 15], glowRightV: [0.4],  // right shoulder
    signAims: [[-8, 3.8], [8, 3.8], [-4, 2.2]],             // 4U 8L / 4U 8R
    cornerAims: [[-21, -4.2], [21, -4.2], [-20, -2.2], [20, -2.2], [-16, -2.5], [16, -2.5], [-12, -2.2], [12, -2.2], [-15, -2.5], [15, -2.5]],
    glowSigma: 1200, glowScale: 0.9,                             // blur (mm on the 25 m plane) of above-cut-off tiles
    anchorQ: 0.995, anchorLift: 0.15, edgeSigmaMul: 0.6,            // edge anchoring: image quantile put at line + lift
    edgeBand: 0.35, edgeDepth: 4.0,
    peakWant: 24000,                             // calibration target for the beam peak (cd)
    calRays: 300000, calIters: 1, hotScale: 1, shrinkAll: 1,
  };

  function targetCd(h, v, P) {
    const line = h <= 0 ? P.lineL : Math.min(P.lineL + P.rise * h, P.lineR);
    if (v > line + 0.02) return 0;                       // above the cut-off: only the explicit glow aims
    const hprof = P.left * Math.exp(-(((h - P.leftH) / P.leftW) ** 2))
      + P.hot * Math.exp(-(((h - P.hotH) / P.hotW) ** 2))
      + P.right * Math.exp(-(((h - P.rightH) / P.rightW) ** 2))
      + P.far * Math.exp(-(((Math.abs(h) - 20) / P.farW) ** 2));
    let g;
    if (v >= -0.6) g = 1;
    else if (v >= -3.6) g = P.bandDip;
    else g = P.bandDip * Math.max(0, (v - P.botV) / (-3.6 - P.botV));
    return hprof * g;
  }

  function sourceSamples(RF, src, S) {
    const fr = RF.Source.frame(src);
    const L = src.length || 1, R = src.radius || 0.5;
    const out = [];
    const push = (s, r, ps) => out.push([
      S[0] + s * L / 2 * fr.a[0] + r * (Math.cos(ps) * fr.u[0] + Math.sin(ps) * fr.v[0]),
      S[1] + s * L / 2 * fr.a[1] + r * (Math.cos(ps) * fr.u[1] + Math.sin(ps) * fr.v[1]),
      S[2] + s * L / 2 * fr.a[2] + r * (Math.cos(ps) * fr.u[2] + Math.sin(ps) * fr.v[2])]);
    for (const s of [-1, -0.5, 0, 0.5, 1]) for (const ps of [0, 1.05, 2.09, 3.14, 4.19, 5.24]) push(s, R, ps);
    for (const s of [-1, 1]) { push(s, 0.6 * R, 1.2); push(s, 0.6 * R, 4.0); push(s, 0, 0); }
    return out;
  }

  function solve(input, settings, tools) {
    const RF = globalThis.RF;
    const V = RF.V, Geo = RF.Geo;
    const P = Object.assign({}, DEFAULTS, settings || {});
    const S = input.source.pos.slice();
    const src = input.source;
    const env = input.envelope;
    const keep = env.keepOut || 0;
    const refl = input.limits.reflectivity;
    const budget = Math.max(1, input.limits.maxFacets | 0);
    const conv = (input.spec && input.spec.conv) || 'A';
    const T = RF.Engine.designFrame(input.target);
    const res = T.res;
    const lineOf = (h) => (h <= 0 ? P.lineL : Math.min(P.lineL + P.rise * h, P.lineR));
    const emitters = (input.sources && input.sources.length ? input.sources : [src]).map((x) => x.pos);
    const D2R = Math.PI / 180;

    // ---- base paint (angular; valid for any target distance)
    const base = new Float64Array(res * res);
    const HB = 100, VB = 60, H0 = -25, V0 = -6;                 // paint histograms for aim sampling
    const hMass = new Float64Array(HB), colVMass = [];
    for (let b = 0; b < HB; b++) colVMass.push(new Float64Array(VB));
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const [u, v] = RF.Engine.cellCenter(T, i, j);
      const w = RF.Engine.targetUVtoWorld(T, u, v);
      const d = V.norm(V.sub(w, S));
      const [h, vv] = RF.FarField.hvOf(d, conv);
      const c = targetCd(h, vv, P);
      if (c > 0) {
        base[j * res + i] = c;
        const hb = Math.max(0, Math.min(HB - 1, Math.floor((h - H0) / (50 / HB))));
        const vb = Math.max(0, Math.min(VB - 1, Math.floor((vv - V0) / (10 / VB))));
        hMass[hb] += c; colVMass[hb][vb] += c;
      }
    }
    const invCDF = (mass) => {
      const cdf = new Float64Array(mass.length), tot = mass.reduce((a, b) => a + b, 0);
      if (!(tot > 0)) return null;
      for (let i = 0; i < mass.length; i++) cdf[i] = (i ? cdf[i - 1] : 0) + mass[i];
      return (f) => {
        const x = f * tot;
        let lo = 0, hi = mass.length - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cdf[m] <= x) lo = m; else hi = m; }
        const t = (x - cdf[lo]) / Math.max(1e-300, cdf[lo + 1] - cdf[lo]);
        return (lo + Math.max(0, Math.min(1, t))) / mass.length;
      };
    };
    const hInv = invCDF(hMass), vInvOf = [];
    for (let b = 0; b < HB; b++) vInvOf.push(invCDF(colVMass[b]));
    const cellOf = (h, v) => {
      const uv = RF.Spec.planeUV({ target: input.target, source: { pos: S }, modeD: { conv } }, h, v);
      if (!uv) return null;
      const i = Math.max(0, Math.min(res - 1, Math.floor((uv[0] + T.half) / (2 * T.half / res))));
      const j = Math.max(0, Math.min(res - 1, Math.floor((uv[1] + T.half) / (2 * T.half / res))));
      return j * res + i;
    };

    // ---- ModeA plan (retry with a nearer same-angle target if the first rMin is past the back wall)
    const planOf = (paint) => {
      for (let d = input.target.distance; d >= 400; d = Math.max(400, d / 2)) {
        const tgt = d === input.target.distance ? input.target
          : Object.assign({}, input.target, { distance: d, size: input.target.size * d / input.target.distance });
        const plan = RF.ModeA.plan({
          source: src, target: tgt, envelope: env,
          modeA: { paint: Array.from(paint), budget, facetType: 'curved', reflectivity: refl, minDistance: 0 },
        });
        if (plan && plan.items && plan.items.length) return plan;
      }
      return null;
    };

    const Ssamples = sourceSamples(RF, src, S);

    // ---- build all tiles for a given paint (with per-cell boost) and blur multiplier
    function place(boost, sigmaMul, gs, hotScale, shrinkAll) {
      const paint = new Float64Array(res * res);
      for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
        const k = j * res + i;
        let m = boost ? boost[k] : 1;
        if (hotScale && hotScale !== 1) {
          const [u, v] = RF.Engine.cellCenter(T, i, j);
          const w = RF.Engine.targetUVtoWorld(T, u, v);
          const [h, vv] = RF.FarField.hvOf(V.norm(V.sub(w, S)), conv);
          const line = lineOf(h);
          if (vv < line + 0.02 && vv > line - 2.5 && h > -1) m *= Math.pow(hotScale, Math.exp(-(((h - P.hotH) / P.hotW) ** 2)) * 2);
        }
        paint[k] = base[k] * m;
      }
      const plan = planOf(paint);
      if (!plan) return { surfaces: [], notes: ['plan error: no facet fits'], plan: null };
      const items = plan.items, zones = plan.zones;
      const cornerDirsOf = (it) => [[it.ta, it.pa], [it.tb, it.pa], [it.tb, it.pb], [it.ta, it.pb]]
        .map(([t, p]) => RF.Solver.dirOf(plan.F, t, p));

      // drop direction cells blocked by the fixed parts (bulb cap)
      let capG = null;
      if (input.fixed && input.fixed.length) { try { capG = Geo.compile(input.fixed); } catch (e) { capG = null; } }
      const blocked = (d) => {
        if (!capG) return false;
        for (let k = 0; k < capG.n; k++) {
          const t = Geo.intersect(capG.D, capG.poly, k, S[0], S[1], S[2], d[0], d[1], d[2], 1e-9, Infinity);
          if (t >= 0) return true;
        }
        return false;
      };
      const keepItems = [];
      for (let k = 0; k < items.length; k++) {
        const it = items[k];
        if (blocked(it.dir) || cornerDirsOf(it).some(blocked)) continue;
        keepItems.push(k);
      }

      const clipOf = (Pp, aim, di, cornerDirs) => {
        const Z = V.madd(Pp, RF.FarField.dirOf(aim.h, aim.v, conv), input.target.distance || 25000);
        const fq = Geo.facetQuadric(Pp, S, Z, di);
        if (!fq.n || !fq.n.every(Number.isFinite)) return null;
        const kk = V.dot(fq.n, V.sub(Pp, S));
        const pts3 = cornerDirs.map((d) => {
          const den = V.dot(fq.n, d);
          if (!(den < 0)) return null;
          const roots = Geo.quadricRay(fq.A, fq.b, Pp, S, d).filter((t) => t > 0);
          if (!roots.length) return null;
          const want = kk / den;
          const t = roots.reduce((m, x) => (Math.abs(x - want) < Math.abs(m - want) ? x : m), Infinity);
          return V.madd(S, d, t);
        });
        if (pts3.some((p) => !p)) return null;
        return { Z, fq, pts3 };
      };
      const imageSamples = (Pp, aim, di, cornerDirs) => {
        const c = clipOf(Pp, aim, di, cornerDirs);
        if (!c) return null;
        const { ex, ey } = RF.Solver.facetFrame(c.fq, null);
        const loc = c.pts3.map((q) => { const d = V.sub(q, Pp); return [V.dot(d, ex), V.dot(d, ey)]; });
        const vs = [], hs = [];
        for (const [x, y] of [[0, 0]].concat(loc)) {
          const sp = RF.Solver.surfPoint(c.fq, Pp, ex, ey, x, y);
          if (!sp) continue;
          for (const F of Ssamples) {
            const [hh, vv] = RF.FarField.hvOf(V.reflect(V.norm(V.sub(sp.X, F)), sp.n), conv);
            vs.push(vv); hs.push(hh);
          }
        }
        if (!vs.length) return null;
        vs.sort((a, b) => a - b); hs.sort((a, b) => a - b);
        return { vs, h0: hs[0], h1: hs[hs.length - 1] };
      };

      // candidate tiles with their image V-extent (provisional aim = zone aim)
      const cand = [];
      for (const k of keepItems) {
        const z = zones[k];
        if (!z || z.empty) continue;
        const it = items[k], cd = cornerDirsOf(it);
        const W = RF.Engine.targetUVtoWorld(T, z.aim[0], z.aim[1]);
        const aim = RF.FarField.hvOf(V.norm(V.sub(W, S)), conv);
        const img = imageSamples(V.madd(S, it.dir, it.rc), { h: aim[0], v: aim[1] }, 1e308, cd);
        cand.push({
          k, aim: { h: aim[0], v: aim[1] },
          vext: img ? img.vs[img.vs.length - 1] - img.vs[0] : 9,
          h0: img ? img.h0 : -99, h1: img ? img.h1 : 99,
          natH: RF.FarField.hvOf(it.dir, conv)[0],
        });
      }
      const byThin = cand.slice().sort((a, b) => a.vext - b.vext || Math.abs(a.natH) - Math.abs(b.natH));
      const glowAims = [];
      for (const a of P.signAims) glowAims.push({ h: a[0], v: a[1], glow: true, sig: 700 });
      for (const h of P.glowRightH) for (const v of P.glowRightV) glowAims.push({ h, v, glow: true, sig: 800 });
      for (const h of P.glowLeftH) for (const v of P.glowLeftV) glowAims.push({ h, v, glow: true, sig: 800 });
      glowAims.sort((a, b) => ((a.sig ? 0 : 1) - (b.sig ? 0 : 1)) || ((b.glow && !b.sig && b.h > 0) - (a.glow && !a.sig && a.h > 0)) || a.h - b.h || a.v - b.v);
      const glowCount = () => Math.max(0, Math.round(gs * glowAims.length));
      // beam aims sampled from the paint distribution (quantiles: no h-gaps, density ∝ paint)
      const isEdge = (a) => a.v < lineOf(a.h) + P.edgeBand && a.v > lineOf(a.h) - P.edgeDepth;
      const nGlow0 = Math.min(glowCount(), Math.max(0, byThin.length - 8));
      const nBeam = Math.max(0, byThin.length - nGlow0);
      const beamAims = [];
      if (hInv) for (let j = 0; j < nBeam; j++) {
        const hb = Math.max(0, Math.min(HB - 1, Math.floor(hInv((j + 0.5) / nBeam) * HB)));
        const h = H0 + (hb + 0.5) * (50 / HB);
        const vInv = vInvOf[hb];
        const v = vInv ? V0 + (vInv(((j * 0.6180339887) % 1 + 1) % 1) * VB) * (10 / VB) : lineOf(h) - 1.5;
        beamAims.push({ h, v });
      }
      for (const a of P.cornerAims) beamAims.push({ h: a[0], v: a[1], corner: true });
      const edgeAims = beamAims.filter((a) => isEdge(a) && !a.corner).sort((a, b) => a.h - b.h || a.v - b.v);
      const otherAims = beamAims.filter((a) => !isEdge(a) || a.corner).sort((a, b) => a.h - b.h || a.v - b.v);
      const thetaOf = (c) => Math.acos(Math.max(-1, Math.min(1, V.dot(items[c.k].dir, plan.F.w0)))) / D2R;
      const nGlow = nGlow0;
      // assign aims to tiles that can actually reach them (image h-range), thinnest tiles first for the cut-off
      const aims = new Map();
      const take = (aim, cmp) => {
        const elig = cand.filter((c) => !aims.has(c.k) && c.h0 - 0.4 <= aim.h && aim.h <= c.h1 + 0.4);
        const pool = elig.length ? elig : cand.filter((c) => !aims.has(c.k));
        if (!pool.length) return false;
        pool.sort(cmp);
        aims.set(pool[0].k, aim);
        return true;
      };
      for (const a of edgeAims) take(a, (x, y) => x.vext - y.vext || Math.abs(x.natH) - Math.abs(y.natH));
      const nSign = P.signAims.length;
      for (let gi = 0; gi < Math.min(Math.max(nGlow, nSign), glowAims.length); gi++) { const a = glowAims[gi]; take(a, (x, y) => ((thetaOf(y) > 95) - (thetaOf(x) > 95)) || y.vext - x.vext); }
      for (const a of otherAims) take(a, (x, y) => (Math.abs(x.natH - a.h) - Math.abs(y.natH - a.h)) || x.vext - y.vext);

      const tryFacet = (k, rr) => {
        const it = items[k], z = zones[k], aim0 = aims.get(k);
        if (!z || z.empty || !aim0) return null;
        const cornerDirs = cornerDirsOf(it);
        const edgeZone = isEdge(aim0) && !aim0.glow && !aim0.corner;
        const glowZone = !!aim0.glow;
        const Pp = V.madd(S, it.dir, rr);
        let aim = aim0, out = null, diUsed = 1e308;
        if (edgeZone) {
          // finite blur (scaled by the calibration) so the peak can be tuned; anchor with the same di
          const cE = clipOf(Pp, aim0, 1e308, cornerDirs);
          if (!cE) return null;
          const frE = RF.Solver.facetFrame(cE.fq, null);
          const apE = RF.Solver.apertureCov({ kind: 'poly', pts3: cE.pts3 }, Pp, frE.ex, frE.ey);
          const svE = RF.Solver.solveVergence(T, src, { P: Pp, S0: S, Z: cE.Z, apCov: apE }, Math.max(z.sigma, 30) * sigmaMul * (P.edgeSigmaMul || 1));
          const diE = (svE.ok && isFinite(svE.di) && svE.di > 0) ? Math.min(svE.di, 1e308) : 1e308;
          let a = aim0;
          for (let iter = 0; iter < 5; iter++) {
            const img = imageSamples(Pp, a, diE, cornerDirs);
            if (!img || img.vs.length < 8) break;
            const vs = img.vs;
            const vq = vs[Math.min(vs.length - 1, Math.floor(P.anchorQ * (vs.length - 1)))];
            const target = lineOf(a.h) + P.anchorLift;
            const nv = a.v - (vq - target);
            if (Math.abs(nv - a.v) < 1e-4) break;
            a = { h: a.h, v: nv };
          }
          aim = a;
          out = clipOf(Pp, aim, diE, cornerDirs);
          if (!out) return null;
          diUsed = diE;
        } else {
          const c0 = clipOf(Pp, aim, 1e308, cornerDirs);
          if (!c0) return null;
          const { ex, ey } = RF.Solver.facetFrame(c0.fq, null);
          const apCov = RF.Solver.apertureCov({ kind: 'poly', pts3: c0.pts3 }, Pp, ex, ey);
          let sigmaT = (glowZone ? Math.max(z.sigma, aim0.sig || P.glowSigma) : Math.max(z.sigma, 30)) * sigmaMul;
          if (glowZone) {
            for (let it2 = 0; it2 < 6; it2++) {           // keep the glow spill under 10U at +-25H
              const sv0 = RF.Solver.solveVergence(T, src, { P: Pp, S0: S, Z: c0.Z, apCov }, sigmaT);
              const d0 = sv0.ok && isFinite(sv0.di) && sv0.di > 0 ? Math.min(sv0.di, 1e308) : 1e308;
              const img = imageSamples(Pp, aim, d0, cornerDirs);
              if (!img || img.vs[img.vs.length - 1] <= 8.5) break;
              sigmaT *= 0.7;
            }
          }
          const sv = RF.Solver.solveVergence(T, src, { P: Pp, S0: S, Z: c0.Z, apCov }, sigmaT);
          diUsed = (sv.ok && isFinite(sv.di) && sv.di > 0) ? Math.min(sv.di, 1e308) : 1e308;
          out = clipOf(Pp, aim, diUsed, cornerDirs);
          if (!out) return null;
        }
        const pts3 = out.pts3;
        const ok = pts3.every((p) => Geo.envInside(env, p, -1e-9) && V.dist(p, S) >= keep * (1 - 1e-6))
          && Geo.envInside(env, Pp, -1e-9) && V.dist(Pp, S) >= keep * (1 - 1e-6);
        if (!ok) return null;
        return { P: Pp, Z: out.Z, pts3, di: diUsed };
      };
      const buildFacet = (k, shrink) => {
        const r0 = items[k].rc * shrink * (shrinkAll || 1);
        for (const f of [1, 0.95, 0.9, 0.82, 0.72, 0.6]) {
          const fac = tryFacet(k, r0 * f);
          if (fac) return fac;
        }
        return null;
      };

      // place; enforce envelope / keep-out with the host's own test by shrinking violators
      const badIds = (surfaces) => {
        const bad = new Set();
        let G; try { G = Geo.compile(surfaces); } catch (e) { return bad; }
        for (let k = 0; k < G.n; k++) {
          let outE = false, outK = false;
          for (const poly of Geo.outline(G, k)) {
            for (const p of poly) if (!Geo.envInside(env, p, 0)) outE = true;
            if (keep > 0) for (const Sp of emitters) {
              for (const p of poly) if (V.dist(p, Sp) < keep * (1 - 1e-9)) outK = true;
              const c = V.mul(poly.reduce((a, q) => V.add(a, q), [0, 0, 0]), 1 / poly.length), M = 4;
              for (let i = 0; i < poly.length && !outK; i++) {
                const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
                for (let a = 0; a <= M && !outK; a++) for (let b = 0; a + b <= M; b++) {
                  const q = V.add(c, V.add(V.mul(V.sub(p1, c), a / M), V.mul(V.sub(p2, c), b / M))), dq = V.norm(V.sub(q, Sp));
                  const t = Geo.intersect(G.D, G.poly, k, Sp[0], Sp[1], Sp[2], dq[0], dq[1], dq[2], 1e-9, Infinity);
                  if (t >= 0 && t < keep * (1 - 1e-9)) { outK = true; break; }
                }
              }
            }
          }
          if (outE || outK) bad.add(G.metas[k].id);
        }
        return bad;
      };
      const state = keepItems.map((k) => ({ k, shrink: 1, surf: null }));
      let surfaces = [];
      for (let round = 0; round < 6; round++) {
        surfaces = [];
        let changed = false;
        for (const st of state) {
          if (st.shrink < 0.34) { st.surf = null; continue; }
          const f = buildFacet(st.k, st.shrink);
          if (!f) { st.shrink *= 0.9; changed = true; st.surf = null; continue; }
          st.surf = {
            type: 'facet', id: 'A' + surfaces.length, group: 'A', P: f.P, S0: S.slice(), Z: f.Z,
            flat: false, di: f.di, clip: { kind: 'poly', pts3: f.pts3 },
            optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
          };
          surfaces.push(st.surf);
        }
        const bad = badIds(surfaces);
        if (!bad.size) break;
        for (const st of state) if (st.surf && bad.has(st.surf.id)) { st.shrink *= 0.9; changed = true; }
        if (!changed) break;
      }
      surfaces = [];
      for (const st of state) if (st.surf) { st.surf.id = 'A' + surfaces.length; surfaces.push(st.surf); }
      // final safety: drop anything still violating (the host hard-fails on any violation)
      const still = badIds(surfaces);
      if (still.size) surfaces = surfaces.filter((f) => !still.has(f.id));
      return { surfaces, plan, notes: [] };
    }

    // ---- calibration loop
    let boost = null, sigmaMul = 1, glowScale = P.glowScale, hotScale = P.hotScale, shrinkAll = P.shrinkAll, out = null, notes = [];
    const iters = Math.max(1, P.calIters | 0);
    for (let iter = 0; iter < iters; iter++) {
      out = place(boost, sigmaMul, glowScale, hotScale, shrinkAll);
      if (!out.surfaces.length) return { surfaces: [], notes: ['hl-facet: no facets placed'].concat(notes, out.notes) };
      if (iter === iters - 1 || !tools || !tools.trace) break;
      let r;
      try { r = tools.trace(out.surfaces, { rays: P.calRays, spec: true }); } catch (e) { break; }
      if (!r) break;
      if (tools.progress) tools.progress(0.3 + 0.5 * iter / iters);
      // (a) global blur scale: peak cd ~ 1/sigma^2
      const peak = r.peakCd || (r.spec && r.spec.rows && 0) || 0;
      if (peak > 0) {
        const want = Math.max(1, Math.min(3, Math.sqrt(peak / P.peakWant)));
        sigmaMul *= Math.max(0.6, Math.min(1.8, want));
        if (peak > P.peakWant * 1.3) { hotScale *= 0.85; shrinkAll *= 0.8; }
        else if (peak < P.peakWant * 0.7) { hotScale *= 1.15; shrinkAll *= 1.2; }
      }
      // (b) glow count from the above-cut-off rows (they scale with captured flux, not with the paint)
      const rows0 = r.spec && r.spec.rows;
      if (rows0 && rows0.length) {
        let f = 1;
        for (const row of rows0) {
          if (!row || !isFinite(row.value) || !row.bound) continue;
          const pts = row.kind === 'point' ? [[row.h, row.v]] : (row.poly || []);
          if (!pts.length || Math.min(...pts.map((q) => q[1])) < 0.4) continue;   // above the cut-off only
          if (row.isMin) { if (row.value < row.bound * 0.6) f = Math.max(f, Math.pow(row.bound / Math.max(1, row.value), 0.7)); }
          else if (row.value > row.bound * 1.05) f = Math.min(f, Math.pow(row.bound / Math.max(1, row.value), 0.7));
        }
        if (isFinite(f) && f !== 1) glowScale = Math.max(0.15, Math.min(1.6, glowScale * f));
      }
      // (c) per-cell paint boost from the judged rows
      const rows = r.spec && r.spec.rows;
      if (rows && rows.length) {
        if (!boost) boost = new Float64Array(res * res).fill(1);
        for (const row of rows) {
          if (!row || !isFinite(row.value) || !row.bound || row.kind === 'gradient' || row.kind === 'linearity' || row.kind === 'imax' || row.kind === 'sum') continue;
          const pts = row.kind === 'point' ? [[row.h, row.v]] : (row.poly || []);
          if (!pts.length) continue;
          let f;
          if (row.isMin) { if (row.value < row.bound * 1.15) f = Math.pow(row.bound / Math.max(1, row.value), 0.8); }
          else { if (row.value > row.bound * 0.85) f = Math.pow(row.bound / Math.max(1, row.value), 0.8); }
          if (!isFinite(f)) continue;
          f = Math.max(0.25, Math.min(4, f));
          for (const [h, v] of pts) {
            const c = cellOf(h, v);
            if (c !== null && base[c] > 0) boost[c] = Math.max(0.2, Math.min(6, boost[c] * (0.4 + 0.6 * f)));
            // also nudge the neighbouring cells so the zone partition sees it
            for (const [dh, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const c2 = cellOf(h + dh * 1.1, v + dv * 1.1);
              if (c2 !== null && base[c2] > 0) boost[c2] = Math.max(0.2, Math.min(6, boost[c2] * (0.6 + 0.4 * f)));
            }
          }
        }
      }
      notes.push('cal ' + iter + ': ' + out.surfaces.length + ' facets, peak ' + Math.round(peak) + ' cd, sigmaMul ' + sigmaMul.toFixed(2) + ', glowScale ' + glowScale.toFixed(2) + ', hotScale ' + hotScale.toFixed(2) + ', shrinkAll ' + shrinkAll.toFixed(2));
    }
    return {
      surfaces: out.surfaces,
      notes: ['hl-facet: ' + out.surfaces.length + ' paraboloid tiles, spec-derived beam paint, edge-anchored cut-off (line ' + P.lineL + '/' + P.lineR + ' deg)'].concat(notes),
    };
  }

  RF.Solvers.register({
    id: 'hl-facet',
    name: 'HL facet reflector (spec-mode low beam)',
    version: '1.1',
    modes: ['paint'],
    settings: [
      { key: 'lineL', label: 'Cut-off line, left (deg V)', type: 'number', min: -1, max: 1, step: 0.05, default: DEFAULTS.lineL },
      { key: 'lineR', label: 'Cut-off line, right shoulder (deg V)', type: 'number', min: -1, max: 2, step: 0.05, default: DEFAULTS.lineR },
      { key: 'hot', label: 'Hot spot (cd)', type: 'number', min: 5000, max: 60000, step: 1000, default: DEFAULTS.hot },
      { key: 'left', label: 'Left band (cd)', type: 'number', min: 2000, max: 30000, step: 1000, default: DEFAULTS.left },
      { key: 'anchorLift', label: 'Edge anchor lift (deg)', type: 'number', min: 0, max: 0.6, step: 0.05, default: DEFAULTS.anchorLift },
      { key: 'glowSigma', label: 'Above-cut-off blur (mm)', type: 'number', min: 400, max: 4000, step: 100, default: DEFAULTS.glowSigma },
      { key: 'peakWant', label: 'Calibration peak (cd)', type: 'number', min: 10000, max: 40000, step: 1000, default: DEFAULTS.peakWant },
    ],
    solve,
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
