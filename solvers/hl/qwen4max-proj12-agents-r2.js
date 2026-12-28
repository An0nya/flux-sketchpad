/* Flux headlamp bench: qwen4max-proj12-agents-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-proj12-agents-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
'use strict';
/* Projector low beam (FMVSS 108 LB2V). Ellipsoidal bowl -> cut-off shield -> aspheric lens.
 * An absorbing shroud + top baffle kill upward stray (10U). Two small sign facets with filter
 * windows in the shield put light above the cut-off at the right (0.5U/1.5U 1R-3R) and left
 * (2U 4L) sign points without flooding the near-cut-off left maxima. Designs from
 * input.source/envelope/spec; self-tunes with tools.trace. Deterministic. */
(function () {
  const D2R = Math.PI / 180;
  const ABS = { interaction: 'absorb', reflectivity: 0, twoSided: true };

  function bowl(F1, x2, ae, r1, refl) {
    const c = (x2 - F1[0]) / 2, b2 = ae * ae - c * c, Rv = b2 / ae, k = -(c / ae) * (c / ae), zv = F1[0] + c - ae;
    return { type: 'rev', id: 'bowl', O: F1.slice(), W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'conic', zv, R: Rv, k, r0: 0, r1 }, front: -1, optics: { interaction: 'reflect', reflectivity: refl } };
  }
  function lens(x2, f, a, n, edge) {
    const R = (n - 1) * f, k = -n * n, s = RF.Geo.conicSag(R, k, a), t = s + edge;
    return { type: 'lens', id: 'lens', O: [x2 + f, 0, 0], W: [1, 0, 0], ref: [0, 0, 1], r: a, front: { z: 0, R, k }, back: { z: t }, ior: n, fresnelT: 0.96 };
  }
  function rect(id, x2, y0, y1, z0, z1, optics) {
    return { type: 'quad', id, P: [x2, 0, 0], n: [1, 0, 0], clip: { kind: 'poly', pts3: [[x2, y0, z0], [x2, y1, z0], [x2, y1, z1], [x2, y0, z1]] }, optics };
  }
  // shield lower half-plane up to zEdge, with rectangular filter windows cut out (sign light)
  function shield(x2, zEdge, half, wins) {
    const out = [], zC = zEdge - 0.02;
    const ws = wins.map(w => ({ y0: w.y0, y1: w.y1, z0: Math.max(w.z0, -half), z1: Math.min(w.z1, zC), T: w.T })).filter(w => w.z1 > w.z0).sort((a, b) => a.y0 - b.y0);
    let yCur = -half, i = 0;
    for (const w of ws) {
      if (w.y0 > yCur) out.push(rect('shL' + i, x2, yCur, w.y0, -half, zEdge, ABS));
      out.push(rect('shB' + i, x2, w.y0, w.y1, -half, w.z0, ABS));
      out.push(rect('shT' + i, x2, w.y0, w.y1, w.z1, zEdge, ABS));
      out.push(rect('win' + i, x2, w.y0, w.y1, w.z0, w.z1, { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: w.T }));
      yCur = w.y1; i++;
    }
    if (yCur < half) out.push(rect('shR' + i, x2, yCur, half, -half, zEdge, ABS));
    if (!out.length) out.push(rect('shield', x2, -half, half, -half, zEdge, ABS));
    return out;
  }
  function shroud(x0, x1, r) {
    return { type: 'rev', id: 'shroud', O: [0, 0, 0], W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'line', r0: r, z0: x0, r1: r, z1: x1 }, front: -1, optics: ABS };
  }
  function baffle(x0, x1, z, half) {
    return { type: 'quad', id: 'baffle', P: [x0, 0, z], n: [0, 0, 1], clip: { kind: 'poly', pts3: [[x0, -half, z], [x1, -half, z], [x1, half, z], [x0, half, z]] }, optics: ABS };
  }
  function facet(id, P, I, r, refl, S0) {
    return { type: 'facet', id, P, S0: S0.slice(), Z: I, di: Math.hypot(I[0] - P[0], I[1] - P[1], I[2] - P[2]), clip: { kind: 'disc', r }, optics: { interaction: 'reflect', reflectivity: refl } };
  }
  const img = (x2, f, h, v) => [x2, Math.tan(h * D2R) * f, -Math.tan(v * D2R) * f];

  function build(p, refl) {
    const x2 = p.x2, f = p.f, a = p.a, s = [bowl(p.F1, x2, p.ae, p.r1, refl)];
    const wins = [];
    const IR = img(x2, f, p.sign.h, p.sign.v), wr = p.sign.wr;
    wins.push({ y0: IR[1] - wr, y1: IR[1] + wr, z0: IR[2] - wr, z1: IR[2] + wr, T: p.sign.T });
    s.push(facet('signR', p.sign.PR, IR, p.sign.rR, refl, p.F1));
    if (p.left && p.left.T > 0) {
      const IL = img(x2, f, p.left.h, p.left.v), wl = p.left.wl;
      wins.push({ y0: IL[1] - wl, y1: IL[1] + wl, z0: IL[2] - wl, z1: IL[2] + wl, T: p.left.T });
      s.push(facet('signL', p.left.PL, IL, p.left.rL, refl, p.F1));
    }
    if (p.up && p.up.T > 0) {
      for (const hh of [8, -8]) {
        const IU = img(x2, f, hh, 4), wu = p.up.wu;
        wins.push({ y0: IU[1] - wu, y1: IU[1] + wu, z0: IU[2] - wu, z1: IU[2] + wu, T: p.up.T });
        s.push(facet('signU' + (hh > 0 ? 'R' : 'L'), [p.up.P[0], hh > 0 ? -p.up.P[1] : p.up.P[1], p.up.P[2]], IU, p.up.r, refl, p.F1));
      }
    }
    s.push(...shield(x2, p.zEdge, p.half, wins));
    s.push(lens(x2, f, a, p.n, p.edge));
    s.push(shroud(p.shroud[0], p.shroud[1], p.shroud[2]));
    s.push(baffle(p.baffle[0], p.baffle[1], p.baffle[2], p.half));
    return s;
  }

  function initial(input) {
    const env = input.envelope, src = input.source;
    const R = env.half[1], F1 = src.pos.slice();
    const frontX = env.center[0] + env.half[0];
    const sc = Math.max(0.6, Math.min(1, (R - 4) / 20, (frontX - F1[0] - 12) / 75));
    const x2 = F1[0] + 45 * sc, ae = 30 * sc;
    const c = (x2 - F1[0]) / 2, b2 = ae * ae - c * c, Rv = b2 / ae, k = -(c / ae) * (c / ae);
    const r1 = Math.min(18 * sc, (Rv / Math.sqrt(1 + k)) * 0.95);
    const f = 24 * sc, a = Math.min(20 * sc, R - 4);
    const lensExit = x2 + f + RF.Geo.conicSag((1.49 - 1) * f, -1.49 * 1.49, a) + 1.5;
    return {
      F1, x2, ae, r1, f, a, n: 1.49, edge: 1.5, zEdge: 0.25 * sc, half: Math.min(R - 2, a + 5),
      shroud: [F1[0] + 8 * sc, lensExit + 2 * sc, a + 2],
      baffle: [lensExit, Math.min(frontX - 5, lensExit + 50 * sc), a + 2],
      sign: { PR: [F1[0] + 28 * sc, -18 * sc, 22 * sc], h: 2, v: 1.2, rR: 2.2 * sc, wr: 1.3 * sc, T: 0.1 },
      left: { PL: [F1[0] + 28 * sc, 18 * sc, 22 * sc], h: -4, v: 2, rL: 0.6 * sc, wl: 0.5 * sc, T: 0.06 },
      up: { P: [F1[0] + 24 * sc, 14 * sc, 20 * sc], r: 1.2 * sc, wu: 0.8 * sc, T: 0.08 },
    };
  }

  RF.Solvers.register({
    id: 'proj-lowbeam', name: 'Projector low beam', version: '0.3', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve(input, settings, tools) {
      const p0 = initial(input), refl = input.limits.reflectivity, fixed = input.fixed || [];
      const trace = (p, rays) => tools.trace(build(p, refl).concat(fixed), { rays, spec: true, road: true, bounces: 8 });
      const score = (t) => {
        const reg = t.spec.rows.filter(r => !r.name.includes('bench'));
        const sup = t.spec.rows.filter(r => r.name.includes('bench'));
        const rf = reg.filter(r => r.verdict === 'fail').length;
        const sf = sup.filter(r => r.verdict === 'fail').length;
        const ru = reg.filter(r => r.verdict === 'unsure').length;
        const reach = t.road ? (t.road.right + t.road.left) : 0;
        return { rf, sf, ru, reach, peak: t.peakCd, key: rf * 1000 + sf * 60 + ru * 8 - reach * 0.15 - t.peakCd * 1e-5 };
      };
      let best = null, bestP = p0;
      const consider = (p, rays) => {
        let t; try { t = trace(p, rays); } catch (e) { return; }
        if (t.lensErrors) return;
        const s = score(t);
        if (!best || s.key < best.key) { best = s; bestP = p; }
      };
      consider(p0, 600000);
      for (const T of [0.09, 0.12]) for (const TL of [0.05, 0.08]) {
        consider(Object.assign({}, p0, { sign: Object.assign({}, p0.sign, { T }), left: Object.assign({}, p0.left, { T: TL }) }), 600000);
      }
      for (const zm of [0.85, 1.15]) consider(Object.assign({}, bestP, { zEdge: p0.zEdge * zm }), 600000);
      const surfaces = build(bestP, refl);
      return { surfaces, needs: { bounces: 8 }, notes: ['projector LB2V; regFails=' + (best ? best.rf : '?') + ' reach=' + (best ? best.reach.toFixed(0) : '?')] };
    },
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
