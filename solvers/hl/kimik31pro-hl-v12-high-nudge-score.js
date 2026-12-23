/* Flux headlamp bench: kimik31pro-hl-v12-high-nudge-score's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-kimik31pro-hl-v12-high-nudge-score--' + d.id, modes: ['paint'], solve(input, settings, tools) {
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
    const O = Object.assign({ planThrow: 15000, hotSpan: 6.5, hotScale: 1, rightScale: null, leftScale: .55, wideTop: -1.0, hotTop: -.25, cutTilt: 0, cutDedicated: 6, cutSpread: .001, midSpread: 0, wideSpread: 0, widePct: .38, upperScale: 1, upperCount: 12, upperFront: 1 }, settings || {});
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
    const wideSpread = O.wideSpread === null ? Math.max(0, Math.min(.002, (maxRc - 85) * .00015)) : O.wideSpread;
    const rightScale = O.rightScale === null ? (maxRc >= 90 ? 1.2 : 1) : O.rightScale;
    const wideH = Math.max(12, Math.min(22, Math.max(Math.abs(spec.window[0]), Math.abs(spec.window[1]))));
    let leftHot = 0;
    const aims = items.map((it, i) => {
      const u = halton(i + 1, 2), w = halton(i + 1, 3);
      if (i < nHot) {
        const h0 = 1.3 + O.hotSpan * (2 * u - 1);
        if (h0 < 0 && leftHot++ < O.cutDedicated) return { h: -2.5, v: -1.2, scale: O.hotScale * O.leftScale, top: -.55, cut: true, spreadH: O.cutSpread };
        return { h: h0, v: -1.20 + 0.85 * (2 * w - 1), scale: O.hotScale * (h0 < 0 ? O.leftScale * .55 : rightScale), top: h0 < 0 ? -.55 : O.hotTop };
      }
      if (i < nHot + nWide) {
        const j = i - nHot, m = j % 9, pair = [-12, 12, -15, 15, -9, 9, -20, 20];
        const h = m < 8 ? pair[m] : wideH * (2 * u - 1);
        return { h, v: -2.05 + 1.45 * (2 * w - 1), scale: 1, top: Math.abs(h) > 18 ? -2.2 : Math.abs(h) > 7 ? O.wideTop : -1.65, spreadH: wideSpread };
      }
      if (i >= N - nUpper) {
        const upper = [[-8, 4], [8, 4], [-4, 2], [1, 1.5], [2, 1.5], [3, 1.5], [1, .5], [2, .5], [3, .5], [-4, 0], [-8, 0], [0, 2.8]];
        const q = upper[(i - (N - nUpper)) % upper.length];
        return { h: q[0], v: q[1], scale: O.upperScale * upperAdapt * (q[1] >= 3.5 ? .28 : q[1] >= 1.8 ? .28 : q[1] >= 1 ? .22 : q[1] > 0 ? .25 : .18) };
      }
      const mid = [-10, -3, 1, 3, 5, -13, 7, -1, -8, -12, 2, 4, -6, -15, 6, -5, 8], h = mid[(i - nHot - nWide) % mid.length];
      return { h, v: -.9 + .5 * (2 * w - 1), scale: h < 0 ? (h <= -8 ? .9 : .7) : 1, top: h <= -9 ? -.55 : Math.abs(h) >= 5 ? -.25 : -.6, spreadH: O.midSpread };
    });

    const surfaces = [];
    const quadric = (P, Z, a) => a.spreadH > 0 ? Geo.facetQuadric2(P, S, Z, [a.spreadH, 0], [0, -1, 0]) : Geo.facetQuadric(P, S, Z, Infinity);
    let dropped = 0;
    items.forEach((it, idx) => {
      const a = aims[idx];
      if (a.top !== undefined && !a.cut && a.h < 0 && a.h > -8) a.top += O.cutTilt * Math.max(-1, Math.min(1, a.h + 2.5));
      let dir = RF.FarField.dirOf(a.h, a.v, spec.conv), av = a.v;
      let built = null;
      for (let pull = 1; pull >= .34 && !built; pull *= .95) {
        dir = RF.FarField.dirOf(a.h, a.v, spec.conv); av = a.v;
        const P = V.madd(S, it.dir, it.rc * pull); let Z = V.madd(P, dir, 25000);
        let cq = quadric(P, Z, a);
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
            dir = RF.FarField.dirOf(a.h, av, spec.conv); Z = V.madd(P, dir, 25000); cq = quadric(P, Z, a); pts3 = [];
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
        if (a.spreadH > 0) { cand.vg = [a.spreadH, 0]; cand.ax = [0, -1, 0]; }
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
  function candidateRank(tr, sourcePower) {
    if (!tr || !tr.spec) return -1e9;
    let fails = 0, supFails = 0, uns = 1;
    for (const r of tr.spec.rows) {
      const sup = /bench/.test(r.name || '');
      if (r.verdict === 'fail') { if (sup) supFails++; else fails++; }
      else if (r.verdict === 'unsure') {
        if (r.kind === 'gradient' || r.kind === 'linearity') {
          const z = (r.isMin ? r.bound - r.value : r.value - r.bound) / Math.max(.025, r.sd || .05);
          fails += Math.min(1, .1 + .8 / (1 + Math.exp(-z)));
        } else {
          const w = 4 * r.sd / Math.abs(r.bound), pen = (sup ? .5 : 1) * .05 * Math.min(1, Number.isFinite(w) ? w / .2 : 1);
          uns -= pen;
        }
      }
    }
    const comp = Math.max(0, 1 - .2 * fails), supp = Math.max(0, 1 - .1 * supFails);
    const reach = .5 * reachF(tr.road && tr.road.right, 50, 70, 140) + .5 * reachF(tr.road && tr.road.left, 40, 50, 70);
    const share = tr.road && tr.road.quality && tr.road.quality.foreground.lmShare;
    const below = !Number.isFinite(share) ? 0 : share <= .05 ? .1 : share <= .15 ? .1 * (.15 - share) / .1 : -.25 * (share - .15) / .85;
    const otf = .7 + 2 / 3 * tr.spec.lmWindow / sourcePower;
    return reach * (1 + below) * otf * comp * supp * Math.max(0, uns);
  }

  RF.Solvers.register({ id: 'halogen-mosaic', name: 'Halogen FMVSS mosaic', version: '0.2', modes: ['paint'],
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
      let best = null;
      const evaluate = (opt) => {
        const trialOpt = Object.assign({}, opt);
        if (settings.wideSpread === undefined) trialOpt.wideSpread = 0;
        if (settings.cutSpread === undefined) trialOpt.cutSpread = 0;
        if (settings.rightScale === undefined) trialOpt.rightScale = 1;
        const cand = design(input, Object.assign({}, settings, trialOpt));
        if (!cand.surfaces.length) return null;
        const tr = tools.trace(cand.surfaces, { rays: 1000000, seed: input.seed, spec: true, road: true, quality: true });
        const rank = candidateRank(tr, input.source.power);
        cand.notes = (cand.notes || []).concat(['candidate ' + JSON.stringify(opt) + ': rank ' + rank.toFixed(4) + ', straight ' + (tr.road && tr.road.right) + '/' + (tr.road && tr.road.left) + ' m']);
        const out = { cand, tr, rank, opt: Object.assign({}, settings, trialOpt) };
        if (!best || rank > best.rank) best = out;
        return out;
      };
      for (const planThrow of [15000, 12000, 18000, 10000, 8000]) evaluate({ planThrow });
      if (!best) return design(input, settings);
      if (settings.cutSpread === undefined) {
        const cand = design(input, Object.assign({}, best.opt, { cutSpread: .001, rightScale: null }));
        cand.notes.push('selected shell ' + best.opt.planThrow + ' mm; cut-only vergence 0.001');
        return cand;
      }
      best.cand.notes.push('selected shell ' + best.opt.planThrow + ' mm, rank ' + best.rank.toFixed(4));
      return best.cand;
    } });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
