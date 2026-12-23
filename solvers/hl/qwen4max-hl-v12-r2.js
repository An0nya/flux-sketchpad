/* Flux headlamp bench: qwen4max-hl-v12-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-hl-v12-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// solver.js — FMVSS 108 US low beam designer for single-filament halogen bulbs.
// Edge-anchored faceted reflector: equal-flux direction cells assigned to beam regions by image
// sharpness; side facets anchor the cut-off, focused hot/left bands carry reach, dimmed right-step
// lobe meets the above-cut caps. Deterministic; reads source/envelope/limits from input.
'use strict';
(function () {
  const R = (typeof globalThis !== 'undefined' ? globalThis : this).RF;
  const V = R.V, D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const L = 25000, LS = 18300;

  function virtFrame() { return R.Engine.targetFrame({ distance: L, size: 2 * L * Math.tan(30 * D2R), tiltX: 0, tiltY: 0, res: 120, linked: true, aim: [L, 0, 0] }); }
  function screenFrame() { return R.Engine.targetFrame({ distance: LS, size: 2 * LS * Math.tan(30 * D2R), tiltX: 0, tiltY: 0, res: 120, linked: true, aim: [LS, 0, 0] }); }
  function hvToUV(T, h, v, S) {
    const d = R.FarField.dirOf(h, v, 'A');
    const t = (T.C[0] - S[0]) / d[0];
    const p = [S[0] + t * d[0] - T.C[0], S[1] + t * d[1] - T.C[1], S[2] + t * d[2] - T.C[2]];
    return [p[0] * T.tu[0] + p[1] * T.tu[1] + p[2] * T.tu[2], p[0] * T.tv[0] + p[1] * T.tv[1] + p[2] * T.tv[2]];
  }
  function uvToHV(T, u, v, S) {
    const w = R.Engine.targetUVtoWorld(T, u, v);
    return R.FarField.hvOf(V.sub(w, S), 'A');
  }

  const DEF = {
    rMin: 30, maxRc: 0, sideOnly: 0.6, sideMin: 0.6, screenAim: 0, maxSv: 99, leftFocus: 1, hotFocus: 1, allFocus: 0, leftDi: 25000, refine: 0, refineIters: 4, refineRays: 400000,
    cutL: -0.45, cutR: 0.9, elbow: 0.6, rise: 1.3, stepEnd: 3.5, fall: 0.30,
    // regions: [name, h0, h1, vTop, vBot, intensity(cd), sharp(0..1), edgeAnchor]
    bandI: 12000, bandH: 11, bandDrop: 1.3, bandLI: 5500, bandLH: 11,
    hotI: 18000, hotH0: 0.5, hotH1: 4.0, hotDrop: 1.9,
    midI: 4200, midH: 21, midV0: -1.2, midV1: -4.5,
    wideI: 1000, wideH: 21, wideV0: -3.6, wideV1: -5.0,
    deepI: 300, deepH: 18, deepV0: -5.0, deepV1: -7.5,
    upRI: 800, upRH0: 1.0, upRH1: 3.0, upRV0: 0.6, upRV1: 1.0, upRFocus: 0, upRRefl: 1.0,
    upLI: 130, upLH0: -9, upLH1: -3.5, upLV0: 2.0, upLV1: 4.5,
    signI: 130, sign2I: 200,
    hLI: 320,
    anchorK: 2.1, anchorKL: 2.2, hotAnchorK: 2.8, leftFixedDrop: 0.6, maxSvL: 0.5, leftSharpExtra: 0, dimBelowCut: 0.0, hotFixedDrop: 0,
  };

  function cutOf(h, P) {
    const c = h <= P.elbow ? P.cutL : Math.min(P.cutR, P.cutL + (h - P.elbow) * P.rise);
    return h > P.stepEnd ? Math.max(P.cutL, P.cutR - (h - P.stepEnd) * P.fall) : c;
  }



  // build facets directly with chosen vergence (di) and aim world point Z
  function buildFacets(items, zones, F, S, src, env, keep, refl, Tf) {
    const out = [];
    items.forEach((it, idx) => {
      const z = zones[idx];
      if (!z || z.empty) return;
      const Z = z.Z;
      const cornerDirs = [[it.ta, it.pa], [it.tb, it.pa], [it.tb, it.pb], [it.ta, it.pb]].map(([t, p]) => R.Solver.dirOf(F, t, p));
      let built = null;
      for (let shrink = 1; shrink >= 0.4 && !built; shrink *= 0.94) {
        const P = V.madd(S, it.dir, it.rc * shrink);
        const di = z.di;
        const cq = R.Geo.facetQuadric(P, S, Z, di);
        const { ex, ey } = R.Solver.facetFrame(cq, null);
        const flat3 = cornerDirs.map((d) => { const den = V.dot(cq.n, d); return den < 0 ? V.madd(S, d, V.dot(cq.n, V.sub(P, S)) / den) : null; });
        if (flat3.some(p => !p)) continue;
        const pts3 = cornerDirs.map((d, ci) => {
          const roots = R.Geo.quadricRay(cq.A, cq.b, P, S, d).filter(t => t > 0);
          if (!roots.length) return null;
          const want = V.dist(S, flat3[ci]);
          const t = roots.reduce((m, x) => Math.abs(x - want) < Math.abs(m - want) ? x : m, Infinity);
          return V.madd(S, d, t);
        });
        if (pts3.some(p => !p)) continue;
        if (!pts3.every(p => R.Geo.envInside(env, p, 1e-9) && V.dist(p, S) >= keep * (1 - 1e-9)) || !R.Geo.envInside(env, P, 1e-9)) continue;
        built = { P, pts3, di };
      }
      if (!built) return;
      out.push({ type: 'facet', id: 'A' + idx, group: 'A', P: built.P, S0: S.slice(), Z, flat: false, di: built.di,
        clip: { kind: 'poly', pts3: built.pts3 }, optics: { interaction: 'reflect', reflectivity: refl * (z.reflScale||1), twoSided: false },
        info: { zone: idx, flux: it.w, reg: z.reg } });
    });
    return out;
  }

  // shrink any facet whose real curved rim leaves the envelope (build only checks corners)
  function clampEnv(surfaces, env, S) {
    const tol = 1e-6 * Math.max(...env.half);
    for (let pass = 0; pass < 6; pass++) {
      let bad = [];
      let G;
      try { G = R.Geo.compile(surfaces); } catch (e) { break; }
      for (let k = 0; k < G.n; k++) {
        let out = false;
        for (const poly of R.Geo.outline(G, k)) for (const p of poly) if (!R.Geo.envInside(env, p, tol)) out = true;
        if (out) bad.push(k);
      }
      if (!bad.length) break;
      for (const k of bad) {
        const s = surfaces[k];
        if (!s.clip || !s.clip.pts3) { surfaces.splice(k, 1); continue; }
        // scale clip toward P
        const f = 0.9;
        s.clip.pts3 = s.clip.pts3.map(p => V.add(s.P, V.mul(V.sub(p, s.P), f)));
      }
    }
    // final drop of any still-bad
    try {
      const G = R.Geo.compile(surfaces);
      const keep = [];
      for (let k = 0; k < G.n; k++) {
        let out = false;
        for (const poly of R.Geo.outline(G, k)) for (const p of poly) if (!R.Geo.envInside(env, p, tol)) out = true;
        if (!out) keep.push(surfaces[k]);
      }
      return keep;
    } catch (e) { return surfaces; }
  }

  function design(input, settings, tools) {
    const P = Object.assign({}, DEF, settings.beam || {});
    const src = input.source, env = input.envelope, spec = input.spec;
    const mir = spec && spec.traffic === 'LHT' ? -1 : 1;
    const S = src.pos;
    const N = Math.max(8, input.limits.maxFacets | 0);
    const refl = input.limits.reflectivity;
    const Tf = virtFrame(), Ts = screenFrame();

    // reflector direction cells
    const fakeT = { distance: 1000, size: 1200, tiltX: 0, tiltY: 0, res: 60, linked: true, aim: [1000, 0, 0] };
    const paint = new Array(3600).fill(0.05);
    for (let j = 0; j < 60; j++) for (let i = 0; i < 60; i++) { const u = -600 + (i + .5) * 20, v = -600 + (j + .5) * 20; paint[j * 60 + i] += Math.exp(-Math.pow(u / 200, 2)) * Math.exp(-Math.pow((v + 40) / 150, 2)); }
    const sceneA = { source: src, target: fakeT, envelope: env, modeA: { paint, budget: N, facetType: 'curved', reflectivity: refl, minDistance: P.rMin } };
    const plan = R.ModeA.plan(sceneA);
    if (plan.error) return { surfaces: [], notes: ['plan: ' + plan.error] };
    const items = plan.items, F = plan.F;
    if (P.maxRc) for (const it of items) if (it.rc > P.maxRc) it.rc = P.maxRc;
    const Itot = plan.Itot;
    const itemFlux = items.length ? items[0].w : 0; // ~equal

    // per-item vertical/horizontal image blur (source image, collimating)
    const blur = items.map((it) => {
      const Pp = V.madd(S, it.dir, it.rc);
      const aim = R.FarField.dirOf(0, -1, 'A');
      const Z = V.add(Pp, V.mul(aim, L));
      const tm = R.Solver.tileModel(Tf, src, { P: Pp, S0: S, Z, flat: false, di: Infinity, apCov: [0, 0, 0] });
      const sv = tm.ok ? Math.sqrt(Math.max(0, tm.covS[2])) / L * R2D : 99;
      const sh = tm.ok ? Math.sqrt(Math.max(0, tm.covS[0])) / L * R2D : 99;
      const rad = Math.hypot(it.dir[1], it.dir[2]) || 1e-9;
      const side = Math.abs(it.dir[1]) / rad; // 1 = pure left/right facet
      const sgn = it.dir[1] >= 0 ? -1 : 1; // dir.y>0 (left) -> h<0
      return { sv, sh, rc: it.rc, sig0: tm.ok ? tm.sigma : 1, side, sgn };
    });

    // regions in sharpness order. flux quota = I * solidAngle / (itemFlux/Itot * bulbPower * refl)
    const bulb = src.power;
    const fluxPerItem = itemFlux / Itot * bulb * refl; // lm per facet
    const reg = (name, h0, h1, v0, v1, I, anchor) => {
      const om = R.FarField.binOmega(mir * h0, mir * h1, v0, v1, 'A');
      const need = I * om / fluxPerItem;
      return { name, h0, h1, v0, v1, I, anchor, need, got: 0, aims: [] };
    };
    const regions = [
      reg('hot', P.hotH0, P.hotH1, P.cutL - P.hotDrop, P.cutL, P.hotI, true),
      reg('bandR', 0, P.bandH, P.cutL - P.bandDrop, P.cutL, P.bandI, true),
      reg('bandL', -P.bandLH, 0, P.cutL - P.bandDrop, P.cutL, P.bandLI, true),
      reg('upR', P.upRH0, P.upRH1, P.upRV0, P.upRV1, P.upRI, false),
      reg('upL', P.upLH0, P.upLH1, P.upLV0, P.upLV1, P.upLI, false),
      reg('mid', -P.midH, P.midH, P.midV1, P.midV0, P.midI, false),
      reg('wide', -P.wideH, P.wideH, P.wideV1, P.wideV0, P.wideI, false),
      reg('sgnR', 7, 9.5, 3.4, 4.6, 90, false),
      reg('sgnL', -9.5, -7, 3.4, 4.6, 90, false),
    ];
    // H-line left glow as part of upL handled by intensity; add small hL region
    regions.splice(4, 0, reg('hL', -9, -4, -1.0, -0.6, P.hLI, false));

    // assign facets: sharpest (small sv) first to sharpest regions (anchor first)
    const assign = new Array(items.length).fill(-1);
    const anchorRegs = regions.map((r, i) => r.anchor ? i : -1).filter(i => i >= 0);
    const otherRegs = regions.map((r, i) => r.anchor ? -1 : i).filter(i => i >= 0);
    // sharpest SIDE facets -> anchor regions
    const sideOrder = items.map((_, i) => i).filter(i => blur[i].side > (P.sideMin || 0.8) && blur[i].sv < (P.maxSv || 99))
      .filter(i => blur[i].sgn > 0 || blur[i].sv < (P.maxSvL || 99))
      .sort((a, b) => blur[a].sv - blur[b].sv || blur[b].rc - blur[a].rc);
    // hot region (index 0) wants right-side facets; band (index 1) wants left+right
    const hotI = anchorRegs[0], bandRI = anchorRegs[1], bandLI = anchorRegs[2];
    const rightSide = sideOrder.filter(i => blur[i].sgn > 0);
    const leftSide = sideOrder.filter(i => blur[i].sgn < 0);
    const fill = (regI, pool) => { let c = 0; for (const idx of pool) { if (c >= regions[regI].need) break; if (assign[idx] >= 0) continue; assign[idx] = regI; regions[regI].got++; c++; } };
    fill(hotI, rightSide);
    fill(bandRI, rightSide);
    fill(bandLI, leftSide);
    // leftover side facets -> bandR/bandL overflow
    fill(bandRI, rightSide); fill(bandLI, leftSide);
    // remaining facets -> other regions by sharpness
    const deepIdx = -1;
    const restOrder = items.map((_, i) => i).filter(i => assign[i] < 0 && blur[i].side >= P.sideOnly)
      .sort((a, b) => blur[a].sv - blur[b].sv);
    let oi = 0;
    for (const idx of restOrder) {
      while (oi < otherRegs.length && regions[otherRegs[oi]].got >= regions[otherRegs[oi]].need) oi++;
      if (oi >= otherRegs.length) continue;
      const r = otherRegs[oi];
      assign[idx] = r; regions[r].got++;
    }
    // within each region spread aims across h (and v for non-anchor)
    const byReg = regions.map(() => []);
    items.forEach((_, i) => { if (assign[i] >= 0) byReg[assign[i]].push(i); });
    const zones = new Array(items.length);
    regions.forEach((rg, r) => {
      const list = byReg[r];
      // sort by facet azimuth-ish (pq p) so horizontal spread is orderly
      list.sort((a, b) => (blur[a].sgn * 1000 + items[a].pq[0]) - (blur[b].sgn * 1000 + items[b].pq[0]));
      const n = list.length;
      list.forEach((idx, k) => {
        const frac = n > 1 ? k / (n - 1) : 0.5;
        let h = mir * (rg.h0 + (rg.h1 - rg.h0) * frac);
        if (rg.anchor) { // keep facet on its own side
          const lo = blur[idx].sgn < 0 ? Math.min(rg.h0, 0) : Math.max(rg.h0, 0);
          const hi = blur[idx].sgn < 0 ? Math.min(rg.h1, 0) : Math.max(rg.h1, 0);
          const sideList = list.filter(j => blur[j].sgn === blur[idx].sgn);
          const kk = sideList.indexOf(idx), nn = sideList.length;
          const f2 = nn > 1 ? kk / (nn - 1) : 0.5;
          h = mir * (lo + (hi - lo) * f2);
        }
        let v;
        if (rg.anchor) {
          const cut = (rg.name === 'hot' || rg.name === 'bandR' ? P.cutL : cutOf(mir * h, P));
          let drop;
          if (blur[idx].sgn < 0 && P.leftFixedDrop) drop = P.leftFixedDrop;
          else { const ak = blur[idx].sgn < 0 ? P.anchorKL : (rg.name === 'hot' ? P.hotAnchorK : P.anchorK); drop = ak * blur[idx].sv; if (blur[idx].sgn < 0 && P.leftSharpExtra) drop += P.leftSharpExtra * Math.max(0, 0.5 - blur[idx].sv); if (blur[idx].sgn > 0 && P.hotFixedDrop) drop = Math.max(drop, P.hotFixedDrop); }
          v = cut - drop; // image top ~ cut
        } else {
          v = rg.v0 + (rg.v1 - rg.v0) * (0.3 + 0.4 * ((k * 0.618) % 1));
        }
        let u, vv;
        if (rg.anchor && P.screenAim) {
          const [us, vs] = hvToUV(Ts, h, v, S);
          const Wp = R.Engine.targetUVtoWorld(Ts, us, vs);
          const d = V.sub(Wp, S); const t = (Tf.C[0] - S[0]) / d[0];
          const q = [S[0] + t * d[0] - Tf.C[0], S[1] + t * d[1] - Tf.C[1], S[2] + t * d[2] - Tf.C[2]];
          u = q[0] * Tf.tu[0] + q[1] * Tf.tu[1] + q[2] * Tf.tu[2];
          vv = q[0] * Tf.tv[0] + q[1] * Tf.tv[1] + q[2] * Tf.tv[2];
        } else { [u, vv] = hvToUV(Tf, h, v, S); }
        const sigma = rg.anchor ? blur[idx].sig0 : (rg.name==='upR' && P.upRFocus ? blur[idx].sig0 : Math.max(0.5, (rg.v1 - rg.v0) * L * D2R * 0.25));
        const Z = R.Engine.targetUVtoWorld(Tf, u, vv);
        const di = rg.anchor ? (P.allFocus ? 25000 : ((P.hotFocus && rg.name==='hot') || (P.leftFocus && blur[idx].sgn<0) ? (P.leftDi||LS) : Infinity)) : (rg.name==='upR' && P.upRFocus ? 25000 : null);
        zones[idx] = { empty: false, aim: [u, vv], sigma, Z, di, cells: [], W: items[idx].w, reflScale: (rg.name==='upR' ? (P.upRRefl||1) : 1), reg: rg.name };
      });
    });
    for (let i = 0; i < items.length; i++) if (!zones[i]) zones[i] = { empty: true, cells: [], W: 0 };

    // resolve non-anchor vergence
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i]; if (!z || z.empty || z.di !== null) continue;
      const it = items[i]; const P = V.madd(S, it.dir, it.rc);
      const sv = R.Solver.solveVergence(Tf, src, { P, S0: S, Z: z.Z, apCov: [0,0,0] }, z.sigma);
      z.di = sv.ok ? sv.di : Infinity;
    }
    const keep = Math.max(env.keepOut || 0, P.rMin);
    const surfs = buildFacets(items, zones, plan.F, S, src, env, keep, refl, Tf);
    const clamped = clampEnv(surfs, env, S);

    // ---- adaptive compliance: trace the above-cut caps and dim the offending facets' reflectivity
    // until every cap is met with margin, while respecting the right-step / sign MINIMUMS.
    if (tools && tools.trace) {
      // [h, v, maxCd, minCd] — minCd>0 means this point also has a lower bound (right step / sign glow).
      const capPts = [[2, 1.5, 1400, 200], [2, 0.5, 2700, 500], [1, 1.5, 1400, 200], [3, 0.5, 2700, 500],
        [-6, 1, 700, 0], [-6, 0.5, 1000, 0], [-5, 1, 700, 0], [-5, 0.5, 1000, 0]];
      const probe = capPts.map(c => [c[0], c[1]]);
      const hvOfSurf = (s) => R.FarField.hvOf(V.norm(V.sub(s.Z, s.P)), 'A');
      for (let iter = 0; iter < 8; iter++) {
        const tr = tools.trace(clamped, { rays: 600000, spec: true, probe });
        if (!tr || !tr.spec || !tr.spec.probe) break;
        let worstR = 0, worstL = 0, minR = 1e9;
        tr.spec.probe.forEach((p, i) => {
          const c = capPts[i]; const r = p.cd / c[2];
          if (c[0] >= 0) { worstR = Math.max(worstR, r); if (c[3] > 0 && p.cd >= c[3]) minR = Math.min(minR, p.cd / c[3]); }
          else worstL = Math.max(worstL, r);
        });
        if (worstR <= 0.9 && worstL <= 0.9) break;
        const side = worstR >= worstL ? 1 : -1;
        const ratio = side > 0 ? worstR : worstL;
        let scale = Math.max(0.2, 0.85 / ratio);
        if (side > 0 && minR < 1e8) scale = Math.max(scale, Math.min(1, 1.05 / minR));
        if (scale >= 0.999) break;
        let changed = false;
        for (const s of clamped) {
          const hv = hvOfSurf(s);
          if ((hv[0] >= 0 ? 1 : -1) !== side) continue;
          if (hv[1] < 0.0) continue;
          s.optics.reflectivity *= scale; changed = true;
        }
        if (!changed) break;
      }
    }
    const cap = items.reduce((s, it) => s + it.w, 0) / plan.Itot;
    return { surfaces: clamped, notes: ['cap ' + cap.toFixed(3), 'placed ' + clamped.length, 'reg ' + regions.map(r => r.name + ':' + r.got).join(' ')], needs: { bounces: 2 } };
  }

  R.Solvers.register({
    id: 'solver', name: 'HL low-beam solver', version: '1.0', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'min distance', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve(input, settings, tools) { return design(input, settings, tools); },
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
