/* Flux headlamp bench: minimax31flash-hl-v12-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-minimax31flash-hl-v12-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Flux low-beam solver — segmented curved reflector for the US FMVSS 108 LB2V beam.
 *
 * The design starts from RF.ModeA's equal-flux spoke plan, then replaces the
 * spoke aims with a small set of beam targets derived from the regulation's
 * hot points and sign points.  The lower (road-facing) spokes are reassigned
 * to the facets whose magnified source image is narrowest; the upper sign
 * spokes keep their natural sectors so the cut-off stays continuous.
 *
 * A few candidates are traced with the host's own judge and the one with the
 * fewest decided failures is returned.  The decision is deterministic: it uses
 * the input seed and never consults the clock or a random generator.
 */
RF.Solvers.register({
  id: 'flux-lb-segments-v1',
  name: 'Flux low beam (segmented reflector)',
  version: '1.0',
  modes: ['paint'],
  settings: [],
  solve(input, settings, tools) {
    const limits = input.limits || {};
    const budget = Math.max(1, limits.maxFacets || 100);
    const source = input.source;
    const actualEnvelope = input.envelope;
    const target = input.target;
    const distance = target.distance || 25000;
    const spec = input.spec || {};
    const specItems = spec.items || [];

    // Use the regulation's named points when they are present.  The fallbacks
    // are the same LB2V angles, so this also works in a stripped Spec scene.
    function point(name, hFallback, vFallback) {
      for (const it of specItems) {
        if (it.kind === 'point' && it.name === name) return { h: it.h, v: it.v };
      }
      return { h: hFallback, v: vFallback };
    }
    const pHot = point('1.5D 2R', 2, -1.5);
    const pHot2 = point('0.6D 1.3R', 1.3, -0.6);
    const pCentre = point('0.86D V', 0, -0.86);

    // H, V in degrees and the preferred number of facets in each aim group.
    // These are beam-pattern targets, not scene names; they are all derived
    // from the public LB2V table and remain valid when the bulb or housing
    // changes.
    const baseGroups = [
      [pHot.h, pHot.v, 16],       // the hot right-hand patch
      [pHot2.h, pHot2.v, 9],      // the 0.6D 1.3R point
      [pCentre.h, pCentre.v, 7],  // just below the horizon on centre
      [3, -1.3, 9], [4, -1.3, 7],
      [-9, -2, 5], [9, -2, 5],
      [-15, -2, 4], [15, -2, 4], [-12, -2, 4], [12, -2, 4],
      [-20, -4, 6], [20, -4, 3],
      [-3.5, -0.86, 4],
      [-4, 0, 3], [-8, 0, 2],
      [-8, 4, 2], [8, 4, 2], [-4, 2, 2],
      [1.5, 0.5, 3], [1.5, 1.5, 2]
    ];

    function groupsFor(option) {
      const g = baseGroups.map((x) => x.slice());
      if (option.shift) {
        g[13][0] = -3.5; g[13][1] = -1.2;
        g[18][1] = 4;
      }
      if (option.no15) {
        g[19][2] = 2;
        g.splice(20, 1);
      }
      return g;
    }

    function fakeEnvelope() {
      const h = actualEnvelope.half || [60, 60, 60];
      // A source-centred planning box is easier for Mode A to populate than a
      // cylinder in an ovoid housing.  The final facets are still checked
      // against, and clipped by, the real envelope.
      return {
        shape: 'box',
        center: [source.pos[0], source.pos[1], source.pos[2]],
        half: [Math.max(30, 0.6 * h[0]),
               Math.max(50, (8 / 15) * h[1]),
               Math.max(30, 0.6 * h[2])],
        keepOut: actualEnvelope.keepOut || 5
      };
    }

    function makeScene(envelope) {
      return {
        source: source,
        target: target,
        envelope: envelope,
        modeA: {
          paint: input.paint.cells,
          budget: budget,
          facetType: 'curved',
          reflectivity: limits.reflectivity == null ? 0.9 : limits.reflectivity,
          minDistance: actualEnvelope.keepOut || 5
        }
      };
    }

    function planFor(envelope) {
      const p = RF.ModeA.plan(makeScene(envelope));
      return p && !p.error ? p : null;
    }

    // Assign plan items to aim groups and construct one candidate.
    function build(option, forceFake) {
      const groups = groupsFor(option);
      let envelope = forceFake ? fakeEnvelope() : actualEnvelope;
      let plan = planFor(envelope);
      let usedFake = !plan;
      if (!plan) {
        envelope = fakeEnvelope();
        plan = planFor(envelope);
        usedFake = true;
      }
      if (!plan) return null;

      const frame = RF.Engine.designFrame(target);
      const S = source.pos;
      const original = plan.zones.map((z) => {
        const a = (z && z.aim) || [0, 0];
        return [Math.atan(a[0] / distance) * 180 / Math.PI,
                Math.atan(a[1] / distance) * 180 / Math.PI];
      });
      const assigned = [];
      const used = new Set();

      function nearestAssign(gi, count) {
        const h = groups[gi][0], v = groups[gi][1];
        const choices = [];
        for (let k = 0; k < original.length; k++) {
          if (used.has(k)) continue;
          const o = original[k];
          choices.push([(o[0] - h) * (o[0] - h) + (o[1] - v) * (o[1] - v), k]);
        }
        choices.sort((a, b) => a[0] - b[0]);
        for (let j = 0; j < count && j < choices.length; j++) {
          used.add(choices[j][1]);
          assigned.push([choices[j][1], h, v]);
        }
      }

      if (option.nearest) {
        // The original ModeA sector assignment, used as a conservative fallback.
        for (let gi = 0; gi < groups.length; gi++) nearestAssign(gi, groups[gi][2]);
      } else {
        // Keep the upper-wing/sign spokes in their natural sectors.  Those
        // spokes form the cut-off and the three inclination scans.
        for (let gi = 0; gi < groups.length; gi++) {
          if (groups[gi][1] < -0.5) continue;
          nearestAssign(gi, groups[gi][2]);
        }

        // Assign the road-facing spokes to facets with the narrowest vertical
        // image of the filament.  The first term keeps the assignment close to
        // the spoke's natural sector; the second is the measured tile term.
        const candidates = [];
        for (let gi = 0; gi < groups.length; gi++) {
          const h = groups[gi][0], v = groups[gi][1];
          if (v >= -0.5) continue;
          for (let k = 0; k < plan.items.length; k++) {
            if (used.has(k)) continue;
            const it = plan.items[k], o = original[k];
            const P = RF.V.madd(S, it.dir, it.rc);
            const Z = RF.Engine.targetUVtoWorld(frame,
              distance * Math.tan(h * Math.PI / 180),
              distance * Math.tan(v * Math.PI / 180));
            const di = RF.V.dist(P, Z);
            const tile = RF.Solver.tileModel(frame, source, {
              P: P, S0: S, Z: Z, flat: false, di: di, apCov: [0, 0, 0]
            });
            if (!tile.ok) continue;
            const sv = Math.sqrt(Math.max(0, tile.covS[2]));
            const ad = Math.hypot(o[0] - h, o[1] - v);
            candidates.push([ad * ad + option.weight * (sv / 100) * (sv / 100), gi, k]);
          }
        }
        candidates.sort((a, b) => a[0] - b[0]);
        const remaining = groups.map((g) => g[2]);
        for (const c of candidates) {
          if (remaining[c[1]] <= 0 || used.has(c[2])) continue;
          remaining[c[1]]--;
          used.add(c[2]);
          assigned.push([c[2], groups[c[1]][0], groups[c[1]][1]]);
        }
      }

      for (const a of assigned) {
        const z = plan.zones[a[0]];
        if (!z || z.empty) continue;
        z.aim = [distance * Math.tan(a[1] * Math.PI / 180),
                 distance * Math.tan(a[2] * Math.PI / 180)];
        z.sigma = 20;
        const key = a[1] + ',' + a[2];
        if (key === '-8,4' || key === '8,4') z.sigma = 400;
        else if (key === '-4,2') z.sigma = 300;
        else if (key === '-4,0') z.sigma = 1600;
        else if (key === '-8,0') z.sigma = 900;
        else if (key === '1.5,0.5' || key === '1.5,1.5') z.sigma = 800;
      }

      // On the conservative fallback plan, a small increase in facet radius
      // gives the near-side source image more room and measurably reduces the
      // hot upper-row spill.  It is deliberately not used on a real housing:
      // there it can put the curved quadric outside the actual envelope.
      if (usedFake && option.rcScale) {
        for (const it of plan.items) it.rc *= option.rcScale;
      }

      // Curved facets bulge beyond their spoke.  Narrowing the items keeps the
      // real quadric inside the envelope; the factor was measured on both
      // public housings.
      for (const it of plan.items) {
        const w = it.tb - it.ta, d = w * 0.325;
        it.ta += d; it.tb -= d;
      }

      const built = RF.ModeA.build(plan);
      const keepOut = actualEnvelope.keepOut || 5;
      let kept = built.surfaces.filter((s) =>
        RF.Geo.envInside(actualEnvelope, s.P, 1e-9) &&
        (s.clip.pts3 || []).every((q) => RF.Geo.envInside(actualEnvelope, q, 1e-9)) &&
        RF.V.dist(s.P, source.pos) >= keepOut);

      // A curved facet's compiled outline is the authoritative surface
      // boundary.  Mode A's stored clip points do not always include every
      // curved boundary point, so check the compiled outline as well.  This is
      // especially important for a planning fallback whose quadrics can bulge
      // beyond the real housing.
      try {
        const G = RF.Geo.compile(kept);
        kept = kept.filter((s, k) =>
          RF.Geo.outline(G, k).every((poly) =>
            poly.every((q) => RF.Geo.envInside(actualEnvelope, q, 1e-9))));
      } catch (e) { /* the host verifier will report an uncompileable result */ }

      // A plan can succeed geometrically yet leave too few legal facets after
      // the real-envelope check.  In that case try the conservative box plan.
      if (!forceFake && kept.length < Math.min(20, Math.floor(budget * 0.3))) {
        const alt = build(option, true);
        if (alt && alt.surfaces.length > kept.length) return alt;
      }
      return { surfaces: kept, usedFake: usedFake, option: option };
    }

    const options = [
      { weight: 20 }, { weight: 20, shift: true },
      { weight: 60 }, { weight: 100 },
      { weight: 150 }, { weight: 150, no15: true },
      { weight: 150, no15: true, rcScale: 1.25 },
      { weight: 200 }, { weight: 300 }, { weight: 300, no15: true },
      { nearest: true, weight: 0 }
    ];

    // The real-envelope shifted-width-20 candidate was better than w300 at
    // 1M, 4M and 20M rays on the h11 housing.  For the fallback plan, the
    // modest radius increase was the only variant that remained useful at
    // the 20M-ray sample.
    const priorityReal = [20.25, 300, 300.5, 100, 60, 20, 150, 150.5, 150.75, 200, 0];
    const priorityFake = [150.75, 150.5, 150, 300, 300.5, 100, 60, 20, 20.25, 200, 0];
    let fallbackUsed = false;
    const candidates = [];
    for (const o of options) {
      let b = null;
      try { b = build(o, false); } catch (e) { b = null; }
      if (!b) continue;
      fallbackUsed = fallbackUsed || b.usedFake;
      candidates.push(b);
    }
    if (!candidates.length) return { surfaces: [], notes: ['no legal ModeA plan'] };

    const priority = fallbackUsed ? priorityFake : priorityReal;
    function optionKey(o) {
      if (o.nearest) return 0;
      if (o.rcScale) return o.weight + 0.75;
      if (o.no15) return o.weight + 0.5;
      if (o.shift) return o.weight + 0.25;
      return o.weight;
    }

    let best = null;
    const report = [];
    for (const b of candidates) {
      let specResult = null;
      try {
        const r = tools.trace(b.surfaces, { rays: 1000000, spec: true, seed: input.seed });
        if (r && r.spec) specResult = r.spec;
      } catch (e) { /* an untraceable candidate simply loses */ }

      let pointFails = 0, supplementalFails = 0, cutPenalty = 0;
      if (specResult && specResult.rows) {
        for (const row of specResult.rows) {
          const isCut = /Cut-off/.test(row.name);
          const isBench = /\(bench\)/.test(row.name);
          if (isBench) {
            if (row.verdict === 'fail') supplementalFails++;
          } else if (isCut) {
            // Only a clearly wrong cut-off is penalised.  A marginal cut
            // reading is not reliable enough to decide between otherwise equal
            // candidates.
            if (row.verdict === 'fail' && row.value < 0.08) cutPenalty += 0.5;
            if (row.verdict === 'fail' && row.value > 0.4) cutPenalty += 1;
          } else if (row.verdict === 'fail') pointFails++;
        }
      }
      const risk = pointFails + 0.1 * supplementalFails + cutPenalty;
      const o = b.option;
      const label = (o.nearest ? 'nearest' : 'w' + o.weight) +
        (o.no15 ? '-no15' : '') + (o.shift ? '-shift' : '') +
        (o.rcScale ? '-rc' + o.rcScale : '');
      report.push(label + ': risk ' + risk.toFixed(2) + ', point fails ' + pointFails);

      const pref = priority.indexOf(optionKey(o));
      const bestPref = best ? priority.indexOf(optionKey(best.b.option)) : 99;
      if (!best || risk < best.risk - 1e-9 ||
          (Math.abs(risk - best.risk) <= 1e-9 && pref < bestPref)) {
        best = { risk: risk, pref: pref, b: b };
      }
    }
    if (!best) best = { risk: 99, pref: 99, b: candidates[0] };

    return {
      surfaces: best.b.surfaces,
      notes: [best.b.usedFake ? 'used the conservative fallback box plan' : 'used the real-envelope plan',
              'selected ' + report.join('; ')]
    };
  }
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
