/* Flux headlamp bench: kimik31pro-hl-v12-high-nudge-robust's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-kimik31pro-hl-v12-high-nudge-robust--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Deterministic faceted halogen low-beam solver. */
(function () {
  'use strict';
  const V = RF.V, Geo = RF.Geo;
  const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };

  function design(input, settings) {
    const src = input.source, S = src.pos.slice(), spec = input.spec;
    const O = Object.assign({ planThrow: 15000, hotSpan: 6.5, hotScale: 1, leftScale: .55, wideTop: -1.0, hotTop: -.25, cutTilt: 0, cutDedicated: 6, widePct: .38, midMode: 0, upperScale: 1, upperCount: 12, upperFront: 1 }, settings || {});
    const env = input.envelope, refl = input.limits.reflectivity;
    const scene = { source: src, target: Object.assign({}, input.target, { distance: O.planThrow, size: O.planThrow * 7 / 30 }), envelope: env,
      modeA: { paint: input.paint.cells, budget: input.limits.maxFacets, facetType: 'curved', reflectivity: refl, minDistance: 0 } };
    const plan = RF.ModeA.plan(scene);
    if (plan.error || !plan.items.length) return { surfaces: [], notes: ['Mode A shell: ' + (plan.error || 'no cells') + ' budget ' + input.limits.maxFacets + ' env ' + JSON.stringify(env)] };

    // Flux-weighted aperture distance is a useful first-order predictor of peak intensity.
    const N0 = plan.items.length, nUpper = Math.min(N0, Math.max(4, Math.round(N0 * O.upperCount / 100)));
    const byFront = plan.items.slice().sort((a, b) => ((b.dir[0] * b.rc) - (a.dir[0] * a.rc)) || (a.spoke - b.spoke) || (a.tc - b.tc));
    const upperSet = new Set(O.upperFront ? byFront.slice(0, nUpper) : byFront.slice(-nUpper));
    const mainItems = plan.items.filter(it => !upperSet.has(it)).sort((a, b) => (b.w * b.rc * b.rc - a.w * a.rc * a.rc) || (a.spoke - b.spoke) || (a.tc - b.tc));
    const items = mainItems.concat(O.upperFront ? byFront.slice(0, nUpper) : byFront.slice(-nUpper));
    const N = items.length, nHot = Math.round(N * 0.35), nWide = Math.round(N * O.widePct);
    const maxRc = Math.max(...plan.items.map(it => it.rc));
    const upperAdapt = Math.min(1, 80 / maxRc * Math.sqrt(1350 / src.power));
    const wideH = Math.max(12, Math.min(22, Math.max(Math.abs(spec.window[0]), Math.abs(spec.window[1]))));
    let leftHot = 0;
    const aims = items.map((it, i) => {
      const u = halton(i + 1, 2), w = halton(i + 1, 3);
      if (i < nHot) {
        const h0 = 1.3 + O.hotSpan * (2 * u - 1);
        if (h0 < 0 && leftHot++ < O.cutDedicated) return { h: -2.5, v: -1.2, scale: O.hotScale * O.leftScale, top: -.55, cut: true };
        return { h: h0, v: -1.20 + 0.85 * (2 * w - 1), scale: O.hotScale * (h0 < 0 ? O.leftScale * .55 : 1), top: h0 < 0 ? -.55 : O.hotTop };
      }
      if (i < nHot + nWide) {
        const j = i - nHot, m = j % 9, pair = [-12, 12, -15, 15, -9, 9, -20, 20];
        const h = m < 8 ? pair[m] : wideH * (2 * u - 1);
        return { h, v: -2.05 + 1.45 * (2 * w - 1), scale: 1, top: Math.abs(h) > 18 ? -2.2 : Math.abs(h) > 7 ? O.wideTop : -1.65 };
      }
      if (i >= N - nUpper) {
        const upper = [[-8, 4], [8, 4], [-4, 2], [1, 1.5], [2, 1.5], [3, 1.5], [1, .5], [2, .5], [3, .5], [-4, 0], [-8, 0], [0, 2.8]];
        const q = upper[(i - (N - nUpper)) % upper.length];
        return { h: q[0], v: q[1], scale: O.upperScale * upperAdapt * (q[1] >= 3.5 ? .28 : q[1] >= 1.8 ? .28 : q[1] >= 1 ? .22 : q[1] > 0 ? .25 : .18) };
      }
      let mid;
      if (O.midMode === 1) {
        mid = [-4, 1, -5, 3, -6, 5, -7, 7, -8, 2, -9, 4, -10, -11, -12, -13, 6];
      } else if (O.midMode === 2) {
        mid = [-10, 2, -3, 4, 5, 6, -13, 8, -1, 10, -8, 12, -6, -15, 5, -5, 8];
      } else {
        mid = [-10, -3, 1, 3, 5, -13, 7, -1, -8, -12, 2, 4, -6, -15, 6, -5, 8];
      }
      const h = mid[(i - nHot - nWide) % mid.length];
      const top = O.midMode === 1 ? (h < 0 ? -.4 : Math.abs(h) >= 5 ? -.25 : -.6) : (h <= -9 ? -.55 : Math.abs(h) >= 5 ? -.25 : -.6);
      const scale = O.midMode === 1 ? (h < 0 ? .9 : 1) : (h < 0 ? (h <= -8 ? .9 : .7) : 1);
      return { h, v: -.9 + .5 * (2 * w - 1), scale, top };
    });

    const surfaces = [];
    let dropped = 0;
    items.forEach((it, idx) => {
      const a = aims[idx];
      if (a.top !== undefined && !a.cut && a.h < 0 && a.h > -8) a.top += O.cutTilt * Math.max(-1, Math.min(1, a.h + 2.5));
      let dir = RF.FarField.dirOf(a.h, a.v, spec.conv), av = a.v;
      let built = null;
      for (let pull = 1; pull >= .34 && !built; pull *= .95) {
        dir = RF.FarField.dirOf(a.h, a.v, spec.conv); av = a.v;
        const P = V.madd(S, it.dir, it.rc * pull); let Z = V.madd(P, dir, 25000);
        let cq = Geo.facetQuadric(P, S, Z, Infinity);
        const corners = [[it.ta, it.pa], [it.tb, it.pa], [it.tb, it.pb], [it.ta, it.pb]].map(([t, p]) => RF.Solver.dirOf(plan.F, t, p));
        let pts3 = [];
        for (const d0 of corners) {
          const d = V.norm(V.add(V.mul(it.dir, 1 - a.scale), V.mul(d0, a.scale)));
          const roots = Geo.quadricRay(cq.A, cq.b, P, S, d).filter(t => t > 0);
          if (!roots.length) { pts3.length = 0; break; }
          const flatDen = V.dot(cq.n, d), flatT = V.dot(cq.n, V.sub(P, S)) / flatDen;
          const t = roots.reduce((m, x) => Math.abs(x - flatT) < Math.abs(m - flatT) ? x : m, Infinity);
          pts3.push(V.madd(S, d, t));
        }
        if (pts3.length !== 4) continue;
        if (a.top !== undefined) {
          const fr = RF.Solver.facetFrame(cq, null), apCov = RF.Solver.apertureCov({ kind: 'poly', pts3 }, P, fr.ex, fr.ey);
          const tm = RF.Solver.tileModel(plan.T, src, { P, S0: S, Z, flat: false, di: Infinity, apCov });
          if (tm.ok) {
            const sigmaV = Math.sqrt(Math.max(0, tm.covS[2])) / O.planThrow * 180 / Math.PI;
            av = a.top - 1.8 * sigmaV;
            dir = RF.FarField.dirOf(a.h, av, spec.conv); Z = V.madd(P, dir, 25000); cq = Geo.facetQuadric(P, S, Z, Infinity); pts3 = [];
            for (const d0 of corners) {
              const d = V.norm(V.add(V.mul(it.dir, 1 - a.scale), V.mul(d0, a.scale)));
              const roots = Geo.quadricRay(cq.A, cq.b, P, S, d).filter(t => t > 0);
              if (!roots.length) { pts3.length = 0; break; }
              const flatDen = V.dot(cq.n, d), flatT = V.dot(cq.n, V.sub(P, S)) / flatDen;
              const t = roots.reduce((m, x) => Math.abs(x - flatT) < Math.abs(m - flatT) ? x : m, Infinity);
              pts3.push(V.madd(S, d, t));
            }
          }
        }
        if (pts3.length !== 4) continue;
        if (!pts3.every(p => Geo.envInside(env, p, 1e-9) && V.dist(p, S) >= plan.keep * (1 - 1e-9)) || !Geo.envInside(env, P, 1e-9)) continue;
        const cand = { type: 'facet', id: 'F' + idx, group: 'A', P, S0: S.slice(), Z,
          flat: false, di: Infinity, clip: { kind: 'poly', pts3 },
          optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
          info: { h: a.h, v: av, flux: it.w / plan.Itot } };
        const C = Geo.compile([cand]);
        let safe = true;
        for (const poly of Geo.outline(C, 0)) {
          const cen = V.mul(poly.reduce((a, q) => V.add(a, q), [0, 0, 0]), 1 / poly.length);
          for (const p of poly) if (!Geo.envInside(env, p, 1e-7) || V.dist(p, S) < plan.keep * (1 - 1e-7)) safe = false;
          for (let e = 0; e < poly.length && safe; e++) {
            const p1 = poly[e], p2 = poly[(e + 1) % poly.length];
            for (let a = 0; a <= 4 && safe; a++) for (let b = 0; a + b <= 4 && safe; b++) {
              const q = V.add(cen, V.add(V.mul(V.sub(p1, cen), a / 4), V.mul(V.sub(p2, cen), b / 4))), dq = V.norm(V.sub(q, S));
              const t = Geo.intersect(C.D, C.poly, 0, S[0], S[1], S[2], dq[0], dq[1], dq[2], 1e-9, Infinity);
              if (t >= 0 && t < plan.keep * (1 - 1e-7)) safe = false;
            }
          }
        }
        if (safe) built = cand;
      }
      if (!built) { dropped++; return; }
      surfaces.push(built);
    });
    return { surfaces, notes: ['collimating mosaic: ' + surfaces.length + ' facets, ' + dropped + ' dropped'] };
  }

  function reachF(d, fl, base, ceil) {
    if (!(d > 0)) return .6;
    if (d < fl) return .6 + .15 * d / fl;
    if (d < base) return .75 + .25 * (d - fl) / (base - fl);
    return d < ceil ? 1 + .5 * (d - base) / (ceil - base) : 1.5;
  }
  function fullTrace(input, tools, surfaces, N) {
    const sc = Object.assign({}, tools.scene, {
      sim: Object.assign({}, tools.scene.sim, { seed: input.seed, bounces: Math.max(3, tools.scene.sim.bounces | 0) }),
      modeD: Object.assign({}, tools.scene.modeD, { distance: 0 })
    });
    const fine = RF.Spec.gridOpts(sc, 0), wide = RF.Spec.wideOpts(sc, 0);
    const P = RF.Engine.prepare(sc, surfaces.concat(input.fixed || []));
    P.ffStreams = [fine, wide]; P.guideLearn = true;
    let c = RF.Engine.newCtx(P, Math.min(N, 312500), 0);
    RF.Engine.traceRange(c, 0, c.N); c.next = c.N; c.done = true;
    while (c.N < N) {
      const n1 = c.N, g = RF.Engine.buildGuide(c);
      c = RF.Engine.extend(c, Math.min(N, 2 * n1), g);
      RF.Engine.traceRange(c, n1, c.N); c.next = c.N; c.done = true;
    }
    const G = RF.FarField.build(c, fine), W = RF.FarField.build(c, wide), ev = RF.Spec.evaluate(G, sc.modeD);
    const rd = RF.Road.analyse({ G, W, ev }, sc.modeD, RF.Road.resolve(sc.modeD.road, sc.modeD.preset), { quality: true });
    return { sc, G, W, ev, rd };
  }

  function glareDose(I, conv) {
    const EYE = [-2, .37, 1.2], V = 50 / 3.6, dt = 1 / 60, base = 5;
    const veilAt = (src) => { let L = 0; for (const q of src) { const th = Math.max(1, Math.acos(Math.max(-1, Math.min(1, q[0]))) * 180 / Math.PI); L += 10 * q[3] / (th * th); } return L; };
    const adapt = (state, target, step) => {
      if (!state || !(state.k > 0) || !(target > 0) || !(step >= 0) || step > .5) return { k: target };
      if (step === 0) return state;
      const tau = target < state.k ? .4 : 3, a = 1 - Math.exp(-step / tau), l0 = Math.log2(state.k);
      return { k: Math.pow(2, l0 + (Math.log2(target) - l0) * a) };
    };
    let st = null, dose = 0;
    for (let t = 0; t <= 500 / (2 * V) + 8; t += dt) {
      const gap = 500 - 2 * V * t, src = [];
      for (const b of [-.62, .62]) {
        const L = [gap, 3.6 + b, .68], dx = EYE[0] - L[0], dy = EYE[1] - L[1], dz = EYE[2] - L[2];
        if (!(-dx > 0)) continue;
        const hv = RF.FarField.hvOf([-dx, -dy, dz], conv), cd = I(hv[0], hv[1]);
        if (!(cd > 0)) continue;
        const ex = -dx, ey = -dy, ez = -dz, rr = Math.hypot(ex, ey, ez); if (ex <= 0) continue;
        src.push([ex / rr, ey / rr, ez / rr, cd * ex / rr / (rr * rr)]);
      }
      st = adapt(st, 1 / (base + veilAt(src)), st ? dt : NaN);
      dose += Math.log2(1 / st.k / base) * dt;
    }
    return dose;
  }

  function fullRank(t, sourcePower) {
    const cv = t.rd.mdl.curves(), d = { straightR: t.rd.iihs.right, straightL: t.rd.iihs.left, c250R: cv[0].d, c250L: cv[1].d, c150R: cv[2].d, c150L: cv[3].d };
    const R = { straightR: [50, 70, 140, .2], straightL: [40, 50, 70, .2], c250R: [40, 50, 70, .15], c250L: [40, 50, 70, .15], c150R: [40, 45, 60, .15], c150L: [40, 45, 60, .15] };
    let reach = 0; for (const k of Object.keys(R)) { const q = R[k]; reach += q[3] * reachF(d[k], q[0], q[1], q[2]); }
    const ys = Array.from({ length: 19 }, (_, i) => -1.8 + 3.6 * i / 18), E = [];
    for (let x = 10; x <= 100; x += 5) E.push(ys.reduce((a, y) => a + t.rd.mdl.lux([x, y, 0], 'up'), 0) / ys.length);
    const mx = Math.max(...E), mn = Math.max(Math.min(...E), .001), L = mx < .01 ? 5 : Math.log10(mx / mn);
    const uni = Math.max(-.1, Math.min(.25, .25 * (2.5 - L) / 2.5));
    const share = t.rd.quality && !t.rd.quality.empty ? t.rd.quality.foreground.lmShare : NaN;
    const below = !Number.isFinite(share) ? 0 : share <= .05 ? .1 : share <= .15 ? .1 * (.15 - share) / .1 : -.25 * (share - .15) / .85;
    let peak = 0; const M = RF.FarField.map(t.G, t.sc.modeD.kernel || .15); for (const x of M.cd) if (x > peak) peak = x;
    const pk = Math.max(0, Math.min(.05, .05 * (peak - 30000) / 30000));
    const otf = .7 + 2 / 3 * t.G.lmWindow / sourcePower;
    const reg = t.ev.rows.filter(r => !/bench/.test(r.name || '')), sup = t.ev.rows.filter(r => /bench/.test(r.name || ''));
    const rf = reg.filter(r => r.verdict === 'fail').length, sf = sup.filter(r => r.verdict === 'fail').length;
    let expCut = 0, uns = 1;
    for (const r of t.ev.rows) if (r.verdict === 'unsure') {
      if (r.kind === 'gradient' || r.kind === 'linearity') expCut += Number.isFinite(r.failFrac) ? r.failFrac : .5;
      else {
        const supp = /bench/.test(r.name || ''), w = 4 * r.sd / Math.abs(r.bound);
        uns -= (supp ? .5 : 1) * .05 * Math.min(1, Number.isFinite(w) ? w / .2 : 1);
      }
    }
    const comp = Math.max(0, 1 - .2 * (rf + expCut)), supp = Math.max(0, 1 - .1 * sf);
    const dose = glareDose(t.rd.mkI(.2, .2, 1), t.G.conv || t.sc.modeD.conv || 'A');
    t.dose = dose;
    const glare = Math.min(1, Math.max(0, (dose - 1) / 31) ** 1.35);
    return Math.max(0, reach * (1 + uni + below + pk) * otf * comp * supp * Math.max(0, uns) * (1 - glare));
  }

  RF.Solvers.register({ id: 'halogen-mosaic', name: 'Halogen FMVSS mosaic', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'planThrow', label: 'Shell planning throw', type: 'number', default: 15000 },
      { key: 'hotSpan', label: 'Hot span', type: 'number', default: 6.5 },
      { key: 'hotScale', label: 'Hot facet scale', type: 'number', default: 1 },
      { key: 'leftScale', label: 'Left hot facet scale', type: 'number', default: .55 },
      { key: 'wideTop', label: 'Wide top', type: 'number', default: -1.05 },
      { key: 'upperScale', label: 'Upper scale', type: 'number', default: 1 },
      { key: 'upperCount', label: 'Upper facet count', type: 'number', default: 12 },
      { key: 'upperFront', label: 'Use front upper facets', type: 'number', default: 1 },
      { key: 'autoTune', label: 'Trace shell candidates', type: 'checkbox', default: true }
    ],
    solve(input, settings, tools) {
      if (settings.autoTune === false || !tools || !tools.trace) return design(input, settings);
      let best = null, usedRays = 0;
      const evaluate = (opt, rays) => {
        const N = rays || 4000000;
        if (tools.budget && Number.isFinite(tools.budget.rays) && usedRays + N > tools.budget.rays) return null;
        usedRays += N;
        const cand = design(input, Object.assign({}, settings, opt));
        if (!cand.surfaces.length) return null;
        const tr = fullTrace(input, tools, cand.surfaces, N);
        const rank = fullRank(tr, input.source.power);
        cand.notes = (cand.notes || []).concat(['candidate ' + JSON.stringify(opt) + ': full rank ' + rank.toFixed(4) + ', straight ' + tr.rd.iihs.right + '/' + tr.rd.iihs.left + ' m']);
        const out = { cand, tr, rank, opt: Object.assign({}, settings, opt) };
        if (!best || rank > best.rank) best = out;
        return out;
      };
      for (const planThrow of [15000, 12000, 18000, 10000, 8000]) evaluate({ planThrow });
      if (!best) return design(input, settings);
      const shell = best.opt.planThrow;
      const shellBest = best;
      for (const cutTilt of [-.15, .15, -.3]) evaluate({ planThrow: shell, cutTilt }, 2000000);
      const tiltBest = best;
      const tilt = best.opt.cutTilt === undefined ? 0 : best.opt.cutTilt;
      for (const upperScale of [.85, 1.15]) evaluate({ planThrow: shell, cutTilt: tilt, upperScale }, 2000000);
      const upperBest = best;
      const base = Object.assign({}, best.opt), structural = [];
      for (const extra of [{ midMode: 2 }, { hotTop: -.1 }, { leftScale: .65 }, { wideTop: -.6 }]) structural.push(evaluate(Object.assign({}, base, extra), 2000000));
      const rankedStructural = structural.filter(Boolean).sort((a, b) => b.rank - a.rank);
      best.cand.notes.push('selected ' + JSON.stringify({ shell, tilt: best.opt.cutTilt || 0, upperScale: best.opt.upperScale, midMode: best.opt.midMode || 0, widePct: best.opt.widePct, hotTop: best.opt.hotTop, leftScale: best.opt.leftScale }) + ', full rank ' + best.rank.toFixed(4));
      const finalists = [shellBest, tiltBest, upperBest].concat(rankedStructural.slice(0, 2)), seen = new Set();
      best = null;
      for (const f of finalists) {
        const key = JSON.stringify(f.opt);
        if (seen.has(key)) continue;
        seen.add(key); evaluate(f.opt, 20000000);
      }
      if (!best) return shellBest.cand;
      best.cand.notes.push('20 M runoff rank ' + best.rank.toFixed(4) + ', glare ' + best.tr.dose.toFixed(3));
      return best.cand;
    } });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
