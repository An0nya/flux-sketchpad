/* Flux headlamp bench: mistral5flash-proj11-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-mistral5flash-proj11-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Deterministic halogen projector low-beam solver.
 * Geometry is derived from the supplied bulb and envelope; no scene names or presets are used.
 */
(function () {
  'use strict';
  const RF = globalThis.RF, V = RF.V;
  const ABS = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
  const add = (a, b) => V.add(a, b), mul = (a, s) => V.mul(a, s);

  function bounds(input) {
    const e = input.envelope, c = e.center, h = e.half, ax = e.axis === undefined ? 0 : e.axis;
    const lo = c.map((x, i) => x - h[i]), hi = c.map((x, i) => x + h[i]);
    return { e, c, h, ax, lo, hi, radius: Math.min(h[(ax + 1) % 3], h[(ax + 2) % 3]) };
  }

  // A convex circular segment in a plane normal to +x.  keep >= 0 retains the upper segment;
  // keep < 0 retains the lower one.  The chord is at local vertical coordinate edge.
  function segment(id, x, cy, cz, radius, edge, upper) {
    const pts = [], n = 40;
    const yy = Math.sqrt(Math.max(0, radius * radius - edge * edge));
    if (upper) {
      // chord left -> right, then the upper arc right -> left
      pts.push([x, cy - yy, cz + edge], [x, cy + yy, cz + edge]);
      const a0 = Math.atan2(edge, yy), a1 = Math.PI - a0;
      for (let i = 1; i < n; i++) {
        const a = a0 + (a1 - a0) * i / n;
        pts.push([x, cy + radius * Math.cos(a), cz + radius * Math.sin(a)]);
      }
    } else {
      // chord right -> left, then the lower arc left -> right
      pts.push([x, cy + yy, cz + edge], [x, cy - yy, cz + edge]);
      const a0 = Math.PI - Math.atan2(edge, yy), a1 = 2 * Math.PI + Math.atan2(edge, yy);
      for (let i = 1; i < n; i++) {
        const a = a0 + (a1 - a0) * i / n;
        pts.push([x, cy + radius * Math.cos(a), cz + radius * Math.sin(a)]);
      }
    }
    return { type: 'plane', id, P: [x, cy, cz], n: [1, 0, 0], clip: { kind: 'poly', pts3: pts }, optics: ABS };
  }

  function halfDiscY(id, x, cy, cz, radius, positive, optics) {
    let pts = Array.from({ length: 64 }, (_, i) => {
      const a = 2 * Math.PI * i / 64; return [radius * Math.cos(a), radius * Math.sin(a)];
    });
    // Sutherland–Hodgman clip by y >= 0 or y <= 0 in local (y,z) coordinates.
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const ina = positive ? a[0] >= 0 : a[0] <= 0, inb = positive ? b[0] >= 0 : b[0] <= 0;
      if (ina) out.push(a);
      if (ina !== inb) { const t = a[0] / (a[0] - b[0]); out.push([0, a[1] + t * (b[1] - a[1])]); }
    }
    return { type: 'plane', id, P: [x, cy, cz], n: [1, 0, 0], optics,
      clip: { kind: 'poly', pts3: out.map(q => [x, cy + q[0], cz + q[1]]) } };
  }

  function design(input, s) {
    const src = input.source, p = src.pos, B = bounds(input), ax = B.ax;
    if (ax !== 0) throw new Error('this projector expects the housing beam axis to be x');
    const depth = B.hi[0] - B.lo[0], available = B.hi[0] - p[0];
    const cy = p[1], cz = p[2], R = B.radius;
    let back = B.lo[0] + Math.min(0.8, depth * 0.004);
    if (s.backDistance > 0) back = Math.max(back, p[0] - s.backDistance);
    back = Math.min(back, p[0] - ((input.envelope.keepOut || 5) + 0.5));
    const focus = p[0] + available * s.focusFraction;
    const f = available * s.focalFraction;
    const lensX = focus + f;
    const ior = s.ior, lensR = Math.min(R * s.lensFraction, f * s.lensFnumber);
    const a = (focus - back) / 2 + (p[0] - back) / 2; // (focus + p - 2 back)/2
    const centre = (focus + p[0]) / 2, c = (focus - p[0]) / 2;
    const semiA = centre - back, semiC = c;
    const semiB = Math.sqrt(Math.max(0.01, semiA * semiA - semiC * semiC));
    const bowlR = Math.min(R * s.bowlFraction, semiB * 0.985);
    const vertexR = semiB * semiB / semiA, conicK = -(semiC * semiC) / (semiA * semiA);
    const reflect = { interaction: 'reflect', reflectivity: input.limits.reflectivity, ior: 1, fresnelT: 1, twoSided: false };
    const surfaces = [{
      type: 'rev', id: 'ellipsoid', O: [p[0], cy, cz], W: [1, 0, 0], ref: [0, 1, 0],
      seg: { kind: 'conic', zv: back - p[0], R: vertexR, k: conicK, r0: 0, r1: bowlR },
      front: -1, optics: reflect,
    }];
    const sag = RF.Geo.conicSag((ior - 1) * f, -ior * ior, lensR);
    const mainEdge = Math.max(0.8, f * 0.025), mainBack = lensX + sag + mainEdge;
    surfaces.push({
      type: 'lens', id: 'projection', O: [lensX, cy, cz], W: [1, 0, 0], ref: [0, 1, 0], r: lensR,
      front: { z: 0, R: (ior - 1) * f, k: -ior * ior }, back: { z: sag + mainEdge },
      ior, fresnelT: s.fresnelT,
    });
    if (s.leftTransmission < 1) {
      surfaces.push(halfDiscY('left-trim', mainBack + 0.45, cy, cz, lensR * 0.995, s.filterPositiveY,
        { interaction: 'refract', reflectivity: 0, ior: 1, iorFront: 1, fresnelT: s.leftTransmission, twoSided: true }));
    }
    if (s.spreadCurvature) {
      // A closed plano-concave cylindrical lens in the collimated space fans the beam
      // horizontally without introducing vertical power (and therefore without softening
      // the shield's vertical cut-off).
      const cx = s.spreadCurvature, spreadSag = 0.5 * cx * lensR * lensR;
      const x2 = mainBack + Math.max(0.05, s.spreadGap) - Math.min(0, spreadSag);
      surfaces.push({
        type: 'lens', id: 'horizontal-fan', O: [x2, cy, cz], W: [1, 0, 0], ref: [0, 1, 0], r: lensR,
        front: { z: 0, curv: [cx, 0, 0] }, back: { z: Math.max(0.8, f * 0.025) }, ior, fresnelT: s.fresnelT,
      });
    }
    if (s.upperBaffle) {
      const z = cz + R * s.baffleZFraction, x0 = p[0] + available * s.baffleStartFraction, x1 = focus + f * s.baffleEndFraction;
      const yy = Math.sqrt(Math.max(0, R * R - (z - cz) * (z - cz))) * 0.995;
      if (x1 > x0 && yy > 0) surfaces.push({ type: 'plane', id: 'upper-baffle', P: [(x0 + x1) / 2, cy, z], n: [0, 0, 1], optics: ABS,
        clip: { kind: 'poly', pts3: [[x0, cy - yy, z], [x1, cy - yy, z], [x1, cy + yy, z], [x0, cy + yy, z]] } });
    }
    const shieldR = R * 0.985;
    surfaces.push(segment('cutoff-shield', focus, cy, cz, shieldR, s.edge * f / 40, s.upperShield));
    const directX = p[0] + Math.max((input.envelope.keepOut || 5) + 0.35, src.length * 0.5 + 1.5);
    const directR = Math.min(R * 0.3, (directX - p[0]) * Math.tan(s.directShieldAngle * Math.PI / 180));
    if (s.directShield && !s.directShieldHoles)
      surfaces.push({ type: 'plane', id: 'direct-shield', P: [directX, cy, cz], n: [1, 0, 0], clip: { kind: 'disc', r: directR }, optics: ABS });
    const auxPoints = [];
    if (s.auxiliary) {
      // These patches intercept direct rays outside the ellipsoid's rim.  Their reflected
      // rays leave through the open side of the module, so they do not pass through the
      // projection shield/lens and do not soften its cut-off.  H positive is right = -y.
      const targets = [
        ['wide15-L', -s.wideAim, -2, s.wideRadius, undefined, s.wideZFraction, undefined],
        ['wide15-R', s.wideAim, -2, s.wideRadius, undefined, s.wideZFraction, undefined],
        ['wide20-L', -s.farAim, -4, s.farRadius, undefined, s.farZFraction, s.farXOffset ? s.auxXFraction + s.farXOffset : undefined],
        ['wide20-R', s.farAim, -4, s.farRadius, undefined, s.farZFraction, s.farXOffset ? s.auxXFraction + s.farXOffset : undefined],
      ];
      if (s.combineLeftSigns) {
        targets.push(['wide12-L', -12, -2, s.midRadius, undefined, s.midZFraction, s.midXOffset ? s.auxXFraction + s.midXOffset : undefined],
          ['wide12-R', 12, -2, s.midRadius, undefined, s.midZFraction, s.midXOffset ? s.auxXFraction + s.midXOffset : undefined],
          ['sign-4U8R', 8, s.sign4Aim, s.signRadius, s.signYFraction, s.signZFraction, s.signXFraction],
          ['sign-Left', s.leftSignAimH, s.leftSignAimV, s.leftSignRadius, s.signYFraction, s.signZFraction, s.signXFraction]);
      } else targets.push(['sign-4U8L', -8, s.sign4Aim, s.signRadius, s.signYFraction, s.signZFraction, s.signXFraction],
        ['sign-4U8R', 8, s.sign4Aim, s.signRadius, s.signYFraction, s.signZFraction, s.signXFraction],
        ['sign-2U4L', -4, s.sign2Aim, s.sign2Radius, s.signYFraction, s.sign2ZFraction, s.sign2XOffset ? s.signXFraction + s.sign2XOffset : s.signXFraction]);
      if (s.singleShoulder) targets.push(['shoulder-Single', 2, s.singleAim, s.singleRadius, s.singleYFraction, s.singleZFraction, s.singleXFraction]);
      else targets.push(['shoulder-Low', 2, s.shoulderLowAim, s.shoulderLowRadius, 0.78, 0.20],
        ['shoulder-High', 2, s.shoulderHighAim, s.shoulderHighRadius, 0.28, 0.75]);
      const maxAux = Math.max(0, (input.limits.maxFacets || 10) - 1);
      if (targets.length > maxAux) targets.length = maxAux;
      for (const [id, h, v, rr, yf, zf, xf] of targets) {
        const side = h < 0 ? 1 : -1, rad = rr * R / 60;
        const P = [p[0] + available * (xf === undefined ? s.auxXFraction : xf), cy + side * R * (yf === undefined ? s.auxYFraction : yf), cz + R * (zf || 0)];
        if (s.auxRotation) {
          const a = s.auxRotation * Math.PI / 180, co = Math.cos(a), si = Math.sin(a), dy = P[1] - cy, dz = P[2] - cz;
          P[1] = cy + dy * co - dz * si; P[2] = cz + dy * si + dz * co;
        }
        auxPoints.push(P.slice());
        const d = RF.FarField.dirOf(h, v, input.spec && input.spec.conv || 'A');
        if (id === 'shoulder-Low' || id === 'shoulder-High') {
          const n = V.norm(V.add(V.norm(V.sub(p, P)), d)), cv = id === 'shoulder-Low' ? s.shoulderLowCurve : s.shoulderHighCurve;
          surfaces.push({ type: 'quad', id: 'aux-' + id, P, n, ref: [0, 0, 1],
            curv: [cv, cv, 0, cv], front: 1,
            clip: { kind: 'disc', r: rad }, optics: reflect });
        } else surfaces.push({ type: 'facet', id: 'aux-' + id, P, S0: p.slice(), Z: add(P, mul(d, Math.max(1000, available * 10))),
          flat: false, di: 1e308, clip: { kind: 'disc', r: rad }, optics: reflect });
      }
    }
    if (s.directShield && s.directShieldHoles && directR > 0) {
      // A square absorber grid is exactly closed (unlike a polygon with holes).  Omitting
      // cells around the auxiliary chief rays admits those paths but no open optical filter
      // or non-convex clip is needed.  Absorbers do not consume the reflecting-facet budget.
      const N = 8, cell = 2 * directR / N, holes = [];
      for (const P of auxPoints) if (P[0] > directX) {
        const t = (directX - p[0]) / (P[0] - p[0]), y = p[1] + t * (P[1] - p[1]), z = p[2] + t * (P[2] - p[2]);
        if (Math.abs(y - cy) <= directR && Math.abs(z - cz) <= directR) holes.push([y, z]);
      }
      for (let iy = 0; iy < N; iy++) for (let iz = 0; iz < N; iz++) {
        const y0 = cy - directR + iy * cell, z0 = cz - directR + iz * cell, yc = y0 + cell / 2, zc = z0 + cell / 2;
        if (holes.some(q => Math.hypot(q[0] - yc, q[1] - zc) < cell * 1.25)) continue;
        const y1 = y0 + cell, z1 = z0 + cell;
        surfaces.push({ type: 'plane', id: 'direct-shield-' + iy + '-' + iz, P: [directX, yc, zc], n: [1, 0, 0], optics: ABS,
          clip: { kind: 'poly', pts3: [[directX, y0, z0], [directX, y1, z0], [directX, y1, z1], [directX, y0, z1]] } });
      }
    }
    return { surfaces, needs: { bounces: s.leftTransmission < 1 ? 4 : 3 }, notes: [`ellipsoid focus ${focus.toFixed(2)} mm, lens f ${f.toFixed(2)} mm, aperture ${lensR.toFixed(2)} mm`] };
  }

  function reachF(d, fl, base, ceil) {
    if (!(d > 0)) return 0.6;
    if (d < fl) return 0.6 + 0.15 * d / fl;
    if (d < base) return 0.75 + 0.25 * (d - fl) / (base - fl);
    if (d < ceil) return 1 + 0.5 * (d - base) / (ceil - base);
    return 1.5;
  }

  // Candidate ranking only; the host remains the authority on the actual score.  Compliance,
  // supplemental and uncertainty terms use the published scorer formulas.  Road reach is only
  // approximated because tools.trace returns the two straight roads, not the four curve roads.
  function rankTrace(tr, input) {
    if (!tr || !tr.spec || (tr.lensErrors && tr.lensErrors.length)) return null;
    const suppNames = new Set((input.spec.items || []).filter(it => String(it.id).startsWith('sup-')).map(it => it.name));
    let fails = 0, supFails = 0, softFails = 0, softSup = 0, cutUnsure = 0, ptUnsure = 0;
    let expectedCutFails = 0, unsurePenalty = 0, marginSum = 0, marginN = 0;
    for (const r of tr.spec.rows) {
      const sup = suppNames.has(r.name), cut = r.kind === 'gradient' || r.kind === 'linearity';
      if (r.verdict === 'fail') { if (sup) supFails++; else fails++; }
      if (r.verdict === 'unsure') {
        if (cut) {
          cutUnsure++;
          expectedCutFails += Number.isFinite(r.failFrac) ? r.failFrac : 0.5;
        } else {
          ptUnsure++;
          const w = 4 * r.sd / Math.abs(r.bound);
          unsurePenalty += (sup ? 0.025 : 0.05) * Math.min(1, Number.isFinite(w) ? w / 0.2 : 1);
          const wrong = Number.isFinite(r.value) && Number.isFinite(r.bound) && (r.isMin ? r.value < r.bound : r.value > r.bound);
          if (wrong) { if (sup) softSup++; else softFails++; }
        }
      }
      if (Number.isFinite(r.value) && Number.isFinite(r.bound) && r.bound !== 0) {
        const q = r.isMin ? r.value / r.bound : r.bound / Math.max(1e-12, r.value);
        marginSum += Math.max(0, Math.min(1.5, q)) * (sup ? 0.5 : 1); marginN += sup ? 0.5 : 1;
      }
    }
    const margin = marginN ? marginSum / marginN : 0;
    const comp = Math.max(0, 1 - 0.2 * (fails + expectedCutFails));
    const supp = Math.max(0, 1 - 0.1 * supFails);
    const unsure = Math.max(0, 1 - unsurePenalty);
    const otf = 0.7 + (2 / 3) * tr.spec.lmWindow / Math.max(1, input.source.power);
    let reach = 0.8;
    if (tr.road) reach = 0.5 * (reachF(tr.road.right, 50, 70, 140) + reachF(tr.road.left, 40, 50, 70));
    let below = 0;
    const share = tr.road && tr.road.quality && tr.road.quality.foreground && tr.road.quality.foreground.lmShare;
    if (Number.isFinite(share)) below = share <= 0.05 ? 0.10 : share <= 0.15 ? 0.10 * (0.15 - share) / 0.10 : -0.25 * (share - 0.15) / 0.85;
    const peak = Math.max(0, Math.min(0.05, 0.05 * ((tr.peakCd || 0) - 30000) / 30000));
    // A wrong-side unsure row is not a certain failure.  Keep only a modest robustness penalty;
    // the exact uncertainty term above already charges for its noise.
    const robust = Math.max(0.5, 1 - 0.03 * softFails - 0.015 * softSup);
    const rank = comp * supp * unsure * otf * (0.75 + 0.25 * reach / 1.5) * (1 + below + peak) * robust + 0.02 * margin;
    return { rank, fails, supFails, softFails, softSup, cutUnsure, ptUnsure, margin, lm: tr.spec.lmWindow };
  }

  function validOutput(input, out) {
    const sc = { source: input.source, emitters: [], envelope: input.envelope, target: input.target,
      sim: { media: true, bounces: 9 }, modeA: { budget: input.limits.maxFacets } };
    try {
      const f = RF.Solvers.verify(sc, out), v = f.violations || {};
      return !f.errors.length && !(v.envelope && v.envelope.length) && !(v.keepOut && v.keepOut.length) && !v.budget;
    } catch (e) { return false; }
  }

  function adapt(input, settings, tools) {
    const sourceAxis = input.source.axis || [1, 0, 0], axialFilament = Math.abs(sourceAxis[0]) > 0.5;
    const obscurationAngle = axialFilament && input.source.obscuration && Number.isFinite(input.source.obscuration.angle) ?
      input.source.obscuration.angle : 0;
    const rotations = [45, 90, 135, 180, 225, 270, 315];
    let remaining = tools.budget && Number.isFinite(tools.budget.rays) ? tools.budget.rays : Infinity;
    function evaluate(s, rays) {
      if (remaining < rays) return null;
      const out = design(input, s); if (!validOutput(input, out)) return null;
      let tr;
      try { tr = tools.trace(out.surfaces, { rays, seed: input.seed, spec: true, road: true, quality: true, bounces: 9 }); }
      catch (e) { return null; }
      remaining -= rays;
      const rank = rankTrace(tr, input); if (!rank) return null;
      return { s: Object.assign({}, s), out, tr, stats: rank, rank: rank.rank };
    }
    const baseline = evaluate(settings, Math.min(1200000, Math.max(600000, settings.searchRays * 2)));
    if (!baseline) return design(input, settings);
    const b = baseline.stats;
    if (b.fails === 0 && b.supFails === 0 && b.softFails === 0 && b.softSup === 0 && b.ptUnsure <= 4 && b.cutUnsure <= 1) {
      baseline.out.notes = (baseline.out.notes || []).concat(['adaptation: baseline accepted at ' + Math.round(b.lm) + ' lm in window']);
      return baseline.out;
    }
    let best = baseline, evaluations = 1;
    const finalists = [{ s: Object.assign({}, baseline.s), rank: baseline.rank }];
    function group(overrides, baseSettings) {
      const startSettings = baseSettings || best.s; let winner = best;
      for (const over of overrides) {
        const s = Object.assign({}, startSettings, over), c = evaluate(s, settings.searchRays); evaluations++;
        if (c) finalists.push({ s: Object.assign({}, s), rank: c.rank });
        if (c && c.rank > winner.rank + 1e-10) winner = c;
      }
      best = winner;
    }
    const pairs = [[0.28, 0.14], [0.36, 0.18], [0.45, 0.20], [0.55, 0.24]], main = [];
    for (const back of [8, 18, 30]) for (const [focusFraction, focalFraction] of pairs) main.push({ backDistance: back, focusFraction, focalFraction });
    group(main);
    group([-0.010, -0.013, -0.016, -0.020, -0.024].map(spreadCurvature => ({ spreadCurvature })));
    // For an axial capped bulb, smaller direct-shield cones duplicate the fixed cap.  A
    // transverse cap obscures a different direction, so its direct-shield sweep stays full.
    group([{ directShield: false }].concat([20, 28, 35, 45].filter(angle => angle >= obscurationAngle)
      .map(directShieldAngle => ({ directShield: true, directShieldAngle }))));
    group([{ lensFnumber: 0.85 }, { lensFnumber: 1.35 }, { bowlFraction: 0.75 }, { bowlFraction: 0.95 }]);
    if (axialFilament) group(rotations.map(auxRotation => ({ auxRotation })));
    const layouts = [
      { auxYFraction: 0.78, signYFraction: 0.84, singleYFraction: 0.70, singleZFraction: 0.45 },
      { auxYFraction: 0.55, signYFraction: 0.45, singleYFraction: 0.35, singleZFraction: 0.25 },
      { auxYFraction: 0.35, signYFraction: 0.30, singleYFraction: 0.25, singleZFraction: 0.18 },
    ], positionCandidates = [];
    for (const x of [0.18, 0.26, 0.40]) for (const layout of layouts) for (const directShieldAngle of [20, 35])
      positionCandidates.push(Object.assign({ auxXFraction: x, signXFraction: x, singleXFraction: x, directShield: true, directShieldAngle }, layout));
    group(positionCandidates);
    group([[10, 8], [13, 10], [14, 14], [18, 18], [20, 20]].map(([wideRadius, farRadius]) => ({ wideRadius, farRadius })));
    group([[12, 18], [13.5, 20], [15, 20], [16.5, 22]].map(([wideAim, farAim]) => ({ wideAim, farAim })));
    group([[0, 0, 0], [0.08, 0.12, 0.08], [0.16, 0.20, 0.16], [0.24, 0.28, 0.24]].map(([wideZFraction, farZFraction, midZFraction]) =>
      ({ wideZFraction, farZFraction, midZFraction })));
    group([4, 5, 6.5].map(singleRadius => ({ singleRadius })));
    group([[5, 4.5], [6, 5.5], [7, 6.5]].map(([signRadius, sign2Radius]) => ({ signRadius, sign2Radius })));
    group([0.35, 0.45, 0.55, 0.65, 0.75].map(leftTransmission => ({ leftTransmission })));
    group([-0.4, 0, 0.4, 0.8].map(edge => ({ edge })));
    // A second main-optics pass is important: the first bowl can occlude all auxiliary paths.
    group(main);
    group(positionCandidates);
    // A transverse filament changes the useful auxiliary layout only after the bowl/lens have
    // been adapted; searching its rotations against the initial bowl was misleading.
    if (!axialFilament) group(rotations.map(auxRotation => ({ auxRotation })));
    group([{ farXOffset: 0.06, sign2XOffset: 0.06, midXOffset: 0.12 },
      { farXOffset: 0.12, sign2XOffset: 0.12, midXOffset: 0.18 },
      { farXOffset: 0.06, sign2XOffset: 0.12, midXOffset: 0.06, sign2ZFraction: 0.08 },
      { farXOffset: 0.18, sign2XOffset: 0.06, midXOffset: 0.12 }]);
    // Joint moves matter here: either the fan or the sign offset alone can look worse even
    // when their combination clears both the hotspot and the overhead-sign minimum.
    group([
      { farXOffset: 0.06, sign2XOffset: 0.12, spreadCurvature: -0.013, directShieldAngle: 35, directShieldHoles: false },
      { farXOffset: 0.06, sign2XOffset: 0.12, spreadCurvature: -0.013, directShieldAngle: 45, directShieldHoles: false },
      { farXOffset: 0.06, sign2XOffset: 0.12, spreadCurvature: -0.013, directShieldAngle: 35, directShieldHoles: true },
      { farXOffset: 0.12, sign2XOffset: 0.12, spreadCurvature: -0.013, directShieldAngle: 35, directShieldHoles: false },
      { farXOffset: 0.06, sign2XOffset: 0.12, spreadCurvature: -0.016, directShieldAngle: 35, directShieldHoles: false },
      { farXOffset: 0.06, sign2XOffset: 0.18, spreadCurvature: -0.013, directShieldAngle: 35, directShieldHoles: false },
    ], settings);
    group([-0.010, -0.013, -0.020].map(spreadCurvature => ({ spreadCurvature })), settings);
    // Lower-flux bulbs need the extra 12-degree patches more often; higher-flux scenes skip
    // this four-candidate layout branch and spend the time on the main/wide optics instead.
    if ((input.source.power || 0) <= 1600) group([
      { combineLeftSigns: true, signXFraction: 0.18, signZFraction: 0.24, leftSignAimH: -6, leftSignAimV: 3,
        leftSignRadius: 8, midRadius: 14, midXOffset: 0.12, midZFraction: 0.08, farXOffset: 0,
        spreadCurvature: -0.0145, directShieldAngle: 35, directShieldHoles: false },
      { combineLeftSigns: true, signXFraction: 0.18, signZFraction: 0.24, leftSignAimH: -6, leftSignAimV: 3,
        leftSignRadius: 8, midRadius: 14, midXOffset: 0.12, midZFraction: 0.08, farXOffset: 0,
        spreadCurvature: -0.015, directShieldAngle: 35, directShieldHoles: false },
      { combineLeftSigns: true, signXFraction: 0.18, signZFraction: 0.24, leftSignAimH: -6, leftSignAimV: 3,
        leftSignRadius: 8, midRadius: 14, midXOffset: 0.12, midZFraction: 0.08, farXOffset: 0,
        spreadCurvature: -0.0155, directShieldAngle: 35, directShieldHoles: false },
      { combineLeftSigns: true, signXFraction: 0.18, signZFraction: 0.24, leftSignAimH: -6, leftSignAimV: 3,
        leftSignRadius: 8, midRadius: 14, midXOffset: 0.12, midZFraction: 0.08, farXOffset: 0,
        spreadCurvature: -0.016, directShieldAngle: 35, directShieldHoles: false },
    ], settings);
    group([-0.010, -0.013, -0.016, -0.020, -0.024].map(spreadCurvature => ({ spreadCurvature })));
    group([{ directShieldHoles: false }, { directShield: true, directShieldHoles: true, directShieldAngle: 25 },
      { directShield: true, directShieldHoles: true, directShieldAngle: 35 }]);
    group([{ sign4Aim: 4, sign2Aim: 2, singleAim: 1 }, { sign4Aim: 3.8, sign2Aim: 2.2, singleAim: 1.2 },
      { sign4Aim: 3.8, sign2Aim: 2.2, singleAim: 1.4 }]);
    // Guided dim-point verdicts can move non-monotonically with ray count.  Re-judge several
    // distinct finalists at the maximum single-call ray count rather than trusting one lucky
    // 400k ranking or one 1.2M supplemental reading.  Only lightweight settings are retained.
    // The best combined- and separated-sign layouts are included when those branches were tried.
    const finalRays = 2000000;
    finalists.sort((a, b) => b.rank - a.rank);
    const chosen = [], seen = new Set();
    for (const f of finalists) {
      const key = JSON.stringify(f.s);
      if (seen.has(key)) continue;
      seen.add(key); chosen.push(f.s);
      if (chosen.length === 4) break;
    }
    const specialist = finalists.find(f => f.s.combineLeftSigns);
    if (specialist && !seen.has(JSON.stringify(specialist.s))) {
      seen.add(JSON.stringify(specialist.s)); chosen.push(specialist.s);
    }
    const separated = finalists.find(f => f.s.sign2XOffset);
    if (separated && !seen.has(JSON.stringify(separated.s))) {
      seen.add(JSON.stringify(separated.s)); chosen.push(separated.s);
    }
    const baselineKey = JSON.stringify(settings);
    if (!seen.has(baselineKey)) chosen.push(Object.assign({}, settings));
    let finalWinner = null;
    for (const s of chosen) {
      const c = evaluate(s, finalRays); evaluations++;
      if (c && (!finalWinner || c.rank > finalWinner.rank + 1e-10)) finalWinner = c;
    }
    if (finalWinner) best = finalWinner;
    best.out.notes = (best.out.notes || []).concat(['adaptation: ' + evaluations + ' deterministic candidates, rank ' + best.rank.toFixed(4) +
      ', fails ' + best.stats.fails + ', supplemental fails ' + best.stats.supFails, JSON.stringify(best.s)]);
    return best.out;
  }

  RF.Solvers.register({
    id: 'halogen-projector-max', name: 'Halogen projector low beam', version: '0.3', modes: ['paint'],
    settings: [
      { key: 'backDistance', label: 'Bowl vertex behind bulb (0 = envelope back)', type: 'number', min: 0, max: 60, step: 1, default: 0 },
      { key: 'auxRotation', label: 'Auxiliary layout rotation about beam (degrees)', type: 'number', min: -180, max: 180, step: 15, default: 0 },
      { key: 'search', label: 'Deterministic judge-guided adaptation', type: 'checkbox', default: true },
      { key: 'searchRays', label: 'Rays per adaptation candidate', type: 'number', min: 100000, max: 1000000, step: 100000, default: 400000 },
      { key: 'focusFraction', label: 'Second focus / available depth', type: 'range', min: 0.25, max: 0.7, step: 0.01, default: 0.45 },
      { key: 'focalFraction', label: 'Lens focal length / available depth', type: 'range', min: 0.1, max: 0.35, step: 0.005, default: 0.20 },
      { key: 'lensFraction', label: 'Lens radius / housing radius', type: 'range', min: 0.3, max: 0.95, step: 0.01, default: 0.82 },
      { key: 'lensFnumber', label: 'Lens radius / focal length cap', type: 'number', min: 0.3, max: 2, step: 0.05, default: 1.1 },
      { key: 'bowlFraction', label: 'Bowl radius / housing radius', type: 'range', min: 0.4, max: 0.97, step: 0.01, default: 0.88 },
      { key: 'edge', label: 'Shield edge at f=40 (mm)', type: 'number', min: -10, max: 10, step: 0.1, default: 0 },
      { key: 'upperShield', label: 'Absorb upper segment', type: 'checkbox', default: false },
      { key: 'directShield', label: 'Add direct-light shield', type: 'checkbox', default: true },
      { key: 'directShieldAngle', label: 'Direct shield angular radius (degrees)', type: 'range', min: 5, max: 60, step: 1, default: 35 },
      { key: 'directShieldHoles', label: 'Perforate direct shield for auxiliary paths', type: 'checkbox', default: false },
      { key: 'upperBaffle', label: 'Absorbing upper roof baffle', type: 'checkbox', default: false },
      { key: 'baffleStartFraction', label: 'Roof baffle start / available depth', type: 'range', min: 0.03, max: 0.5, step: 0.01, default: 0.40 },
      { key: 'baffleZFraction', label: 'Roof baffle z / housing radius', type: 'range', min: 0.2, max: 0.45, step: 0.01, default: 0.33 },
      { key: 'baffleEndFraction', label: 'Roof baffle end / lens focal length', type: 'range', min: 0.45, max: 1, step: 0.05, default: 0.55 },
      { key: 'spreadCurvature', label: 'Horizontal fan curvature (1/mm)', type: 'number', min: -0.03, max: 0.03, step: 0.0005, default: -0.016 },
      { key: 'spreadGap', label: 'Air gap before horizontal fan (mm)', type: 'number', min: 0.05, max: 20, step: 0.05, default: 1 },
      { key: 'leftTransmission', label: 'Collimated half-beam transmission', type: 'number', min: 0.3, max: 1, step: 0.01, default: 0.65 },
      { key: 'filterPositiveY', label: 'Trim +y (left) half', type: 'checkbox', default: true },
      { key: 'auxiliary', label: 'Auxiliary wide/sign reflectors', type: 'checkbox', default: true },
      { key: 'wideAim', label: 'Wide-patch horizontal aim (degrees)', type: 'number', min: 10, max: 18, step: 0.5, default: 15 },
      { key: 'farAim', label: 'Far-patch horizontal aim (degrees)', type: 'number', min: 16, max: 24, step: 0.5, default: 20 },
      { key: 'farXOffset', label: 'Far-patch x offset / available depth', type: 'number', min: -0.2, max: 0.3, step: 0.01, default: 0 },
      { key: 'midXOffset', label: '12-degree patch x offset / available depth', type: 'number', min: -0.2, max: 0.3, step: 0.01, default: 0 },
      { key: 'sign2XOffset', label: '2U sign x offset / available depth', type: 'number', min: -0.2, max: 0.3, step: 0.01, default: 0 },
      { key: 'signZFraction', label: '4U sign z / housing radius', type: 'range', min: -0.2, max: 0.4, step: 0.01, default: 0 },
      { key: 'sign2ZFraction', label: '2U sign z / housing radius', type: 'range', min: -0.2, max: 0.3, step: 0.01, default: 0 },
      { key: 'wideZFraction', label: 'Wide-patch z / housing radius', type: 'range', min: 0, max: 0.35, step: 0.01, default: 0 },
      { key: 'farZFraction', label: 'Far-patch z / housing radius', type: 'range', min: 0, max: 0.35, step: 0.01, default: 0 },
      { key: 'midZFraction', label: '12-degree patch z / housing radius', type: 'range', min: 0, max: 0.35, step: 0.01, default: 0 },
      { key: 'wideRadius', label: '15-degree reflector patch radius (mm)', type: 'number', min: 2, max: 20, step: 0.5, default: 13 },
      { key: 'farRadius', label: '20-degree reflector patch radius (mm)', type: 'number', min: 2, max: 20, step: 0.5, default: 10 },
      { key: 'combineLeftSigns', label: 'Combine left signs and add dedicated 12-degree patches', type: 'checkbox', default: false },
      { key: 'leftSignAimH', label: 'Combined left-sign horizontal aim', type: 'number', min: -8, max: -4, step: 0.25, default: -6 },
      { key: 'leftSignAimV', label: 'Combined left-sign vertical aim', type: 'number', min: 2, max: 4, step: 0.1, default: 3 },
      { key: 'leftSignRadius', label: 'Combined left-sign radius (mm)', type: 'number', min: 3, max: 12, step: 0.5, default: 8 },
      { key: 'midRadius', label: 'Dedicated 12-degree patch radius (mm)', type: 'number', min: 3, max: 20, step: 0.5, default: 12 },
      { key: 'signRadius', label: '4U sign patch radius (mm)', type: 'number', min: 2, max: 12, step: 0.5, default: 6 },
      { key: 'sign2Radius', label: '2U sign patch radius (mm)', type: 'number', min: 2, max: 12, step: 0.5, default: 5.5 },
      { key: 'sign4Aim', label: '4U sign aim (degrees up)', type: 'number', min: 3.5, max: 4.25, step: 0.05, default: 3.8 },
      { key: 'sign2Aim', label: '2U sign aim (degrees up)', type: 'number', min: 1.75, max: 2.25, step: 0.05, default: 2.2 },
      { key: 'singleShoulder', label: 'Use one paraboloid shoulder', type: 'checkbox', default: true },
      { key: 'singleRadius', label: 'Single shoulder radius (mm)', type: 'number', min: 2, max: 12, step: 0.5, default: 5 },
      { key: 'singleAim', label: 'Single shoulder aim (degrees up)', type: 'number', min: 0, max: 2.5, step: 0.1, default: 1.2 },
      { key: 'singleXFraction', label: 'Single shoulder x / available depth', type: 'range', min: 0.06, max: 0.60, step: 0.01, default: 0.10 },
      { key: 'singleYFraction', label: 'Single shoulder y / housing radius', type: 'range', min: 0.15, max: 0.8, step: 0.01, default: 0.70 },
      { key: 'singleZFraction', label: 'Single shoulder z / housing radius', type: 'range', min: 0.1, max: 0.65, step: 0.01, default: 0.45 },
      { key: 'signXFraction', label: 'Sign patch x / available depth', type: 'range', min: 0.06, max: 0.60, step: 0.01, default: 0.10 },
      { key: 'signYFraction', label: 'Sign patch y / housing radius', type: 'range', min: 0.65, max: 0.88, step: 0.01, default: 0.84 },
      { key: 'shoulderLowRadius', label: '0.5U shoulder patch radius (mm)', type: 'number', min: 2, max: 12, step: 0.5, default: 6 },
      { key: 'shoulderLowCurve', label: '0.5U shoulder curvature (1/mm)', type: 'number', min: -0.05, max: 0.08, step: 0.001, default: 0 },
      { key: 'shoulderLowAim', label: '0.5U shoulder aim (degrees up)', type: 'number', min: 0, max: 1.5, step: 0.1, default: 0.5 },
      { key: 'shoulderHighRadius', label: '1.5U shoulder patch radius (mm)', type: 'number', min: 2, max: 16, step: 0.5, default: 10 },
      { key: 'shoulderHighCurve', label: '1.5U shoulder curvature (1/mm)', type: 'number', min: -0.05, max: 0.08, step: 0.001, default: 0 },
      { key: 'shoulderHighAim', label: '1.5U shoulder aim (degrees up)', type: 'number', min: 0.8, max: 2.5, step: 0.1, default: 1.5 },
      { key: 'auxXFraction', label: 'Auxiliary x / available depth', type: 'range', min: 0.08, max: 0.60, step: 0.01, default: 0.18 },
      { key: 'auxYFraction', label: 'Auxiliary y / housing radius', type: 'range', min: 0.55, max: 0.85, step: 0.01, default: 0.78 },
      { key: 'ior', label: 'Lens index', type: 'number', min: 1.3, max: 2, step: 0.01, default: 1.49 },
      { key: 'fresnelT', label: 'Transmission per lens face', type: 'number', min: 0.8, max: 1, step: 0.01, default: 1 },
    ],
    solve(input, settings, tools) {
      if (!settings.search || !tools || typeof tools.trace !== 'function') return design(input, settings);
      return adapt(input, settings, tools);
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
