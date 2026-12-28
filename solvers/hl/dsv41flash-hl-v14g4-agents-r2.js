/* Flux headlamp bench: dsv41flash-hl-v14g4-agents-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-hl-v14g4-agents-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// Low-beam segmented reflector for single-filament halogen bulbs.
// A parabolic base bowl around the bulb axis; each facet is a focusing (or deliberately
// defocused) patch aimed at a designed far-field direction.  Targets are an FMVSS LB2V
// low-beam shape: a hot band just below the horizon, a wide foreground and a weak shelf
// above the cut-off for the sign/supplemental points.
(function () {
  'use strict';
  const D2R = Math.PI / 180;
  const INF = 1e300;

  function build(input, opt) {
    const V = RF.V, Geo = RF.Geo, S = input.source.pos.slice();
    const env = input.envelope, T = RF.Engine.designFrame(input.target);
    const conv = (input.spec && input.spec.conv) || 'A';
    const keep = Math.max(env.keepOut || 0, 0.5);
    const budget = Math.max(1, Math.min(400, input.limits.maxFacets | 0));
    const refl = input.limits.reflectivity;

    // envelope distance behind / in front of the bulb, along the beam axis
    const bi = Geo.envInterval(env, S, [-1, 0, 0]), fi = Geo.envInterval(env, S, [1, 0, 0]);
    const back = Math.max(6, Math.min(80, bi[1] > 0 ? bi[1] : 20));
    const front = Math.max(10, Math.min(200, fi[1] > 0 ? fi[1] : 40));
    const f = Math.max(7, Math.min(30, back - 4));               // parabola focal length
    const xMax = Math.min(0.5 * front, 0.9 * back + 12);        // rim not too far forward
    // angular limit of the base bowl: x = -r cos(t) <= xMax, r = 2f/(1+cos t)
    const tMax = 128 * D2R;
    const rOf = (d) => { const iv = Geo.envInterval(env, S, d); return iv[1] > keep ? iv[1] * 0.90 : keep + 2; };

    // ---- target lists
    // Hot band: top edge of each spot is put on the VOL cut-off by the builder; here we
    // only choose where along H the spots sit (multiplicity builds the centre).
    const hotH = [];
    const smallBack = back < 30;
    for (let h = -12; h <= 12; h += 1) hotH.push(h);
    // mid / wide band (2D points and the road edges)
    const mid = [];
    for (const v of [-2.5, -3.8, -5.2]) for (let h = -24; h <= 24; h += 4) mid.push({ h, v });
    // weak shelf above the cut-off (the FMVSS sign / overhead points)
    const shelf = [
      [-4, 1.5], [1, 1.6], [4, 2.4], [9, 2.6],
    ];

    // ---- reflector cells: rings in theta (from the back axis), many cells near the
    // horizontal equator (phi = 0 / pi), where the filament image is compact vertically.
    const nCells = Math.min(budget, 100);
    const nHot = 0; // set after the cell grid is built
    const cells = [];
    const nRing = 10;
    const edges = [];
    for (let i = 0; i <= nRing; i++) edges.push(Math.acos(1 - (1 - Math.cos(tMax)) * i / nRing));
    const perRing = Math.round(nCells / nRing);
    const W = 30 * D2R;
    for (let i = 0; i < nRing; i++) {
      const ta = edges[i], tb = edges[i + 1], tc = 0.5 * (ta + tb);
      const m = perRing;
      const nEq = Math.max(2, Math.round(m * 0.3)); // per equator band
      const nSide = m - 2 * nEq;
      const push = (pa, pb, hot) => cells.push({ ta, tb, pa, pb, tc, pc: 0.5 * (pa + pb), hot });
      for (let j = 0; j < nEq; j++) { push(-W + 2 * W * j / nEq, -W + 2 * W * (j + 1) / nEq, true); }
      for (let j = 0; j < nEq; j++) { push(Math.PI - W + 2 * W * j / nEq, Math.PI - W + 2 * W * (j + 1) / nEq, true); }
      const arcs = [[W, Math.PI - W], [Math.PI + W, 2 * Math.PI - W]];
      for (const [a0, b0] of arcs) for (let j = 0; j < nSide; j++) push(a0 + (b0 - a0) * j / nSide, a0 + (b0 - a0) * (j + 1) / nSide, false);
    }
    const hotCells = cells.filter((c) => c.hot).sort((a, b) => (b.tc - a.tc) || (Math.abs(a.pc - Math.PI) - Math.abs(b.pc - Math.PI)));
    const offCells = cells.filter((c) => !c.hot).sort((a, b) => (Math.abs(Math.sin(a.tc) * Math.sin(a.pc)) - Math.abs(Math.sin(b.tc) * Math.sin(b.pc))) || (b.tc - a.tc));
    const shelfCells = offCells.slice(-shelf.length);
    const midCells = offCells.slice(0, offCells.length - shelfCells.length).slice(0, mid.length);
    const nHC = hotCells.length;
    const nMC = Math.min(mid.length, Math.max(0, nCells - nHC - shelfCells.length));
    const ordered = hotCells.slice(0, nHC).concat(midCells.slice(0, nMC), shelfCells);
    while (ordered.length < nCells) ordered.push(offCells[ordered.length % Math.max(1, offCells.length)]);
    cells.length = 0; cells.push(...ordered.slice(0, nCells));

    const dirOf = (t, p) => {
      const c = Math.cos(t), s = Math.sin(t);
      return [-c, s * Math.cos(p), s * Math.sin(p)];   // around -x; e1=+z? see below (y=cos, z=sin)
    };
    // Use d=(-cos t, sin t cos p, sin t sin p): p=0 is +y (left), p=90deg is +z (up).
    // Source direction (S->P) is d. A ray from S hits the bowl.
    const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

    const surfaces = [];
    let dropped = 0; const sds = [];
    const cutV = (h) => (h <= 0 ? -0.35 : 0.40);
    const edgeOff = [0];
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k];
      const nHot = nHC, nMid = Math.min(mid.length, Math.max(0, cells.length - nHot - shelf.length));
      const isShelf = k >= nHot + nMid;
      const isHot = k < nHot;
      let tgt = isShelf ? { h: shelf[k - nHot - nMid][0], v: shelf[k - nHot - nMid][1], shelf: true }
        : isHot ? { h: hotH[k % hotH.length] }
        : { h: mid[k - nHot].h, v: mid[k - nHot].v, mid: true };
      if (smallBack && isHot && k < 20) {
        const left = c.pc < Math.PI / 2 || c.pc > 1.5 * Math.PI;
        tgt = { h: (left ? -1 : 1) * (2 + (k % 12) * 2), v: left ? -1.8 : -1.2, near: true };
      }
      let made = null;
      for (let sh = 1; sh >= 0.45 && !made; sh *= 0.96) {
        const d = dirOf(c.tc, c.pc);
        const r = rOf(d) * (tgt.shelf ? 0.92 : 0.86) * sh;
        const P = [S[0] + d[0] * r, S[1] + d[1] * r, S[2] + d[2] * r];
        if (!Geo.envInside(env, P, -1e-3) || V.dist(P, S) < keep + 0.2) continue;
        const a0 = RF.FarField.dirOf(tgt.h, tgt.shelf ? tgt.v : cutV(tgt.h) - 1.0, conv);
        let Z = V.madd(P, a0, 100000);
        const fq0 = Geo.facetQuadric(P, S, Z, null);
        const pref = [dirOf(c.ta, c.pa), dirOf(c.tb, c.pa), dirOf(c.tb, c.pb), dirOf(c.ta, c.pb)];
        const qref = [];
        for (let uu = 0; uu <= 6; uu++) for (let vv = 0; vv <= 6; vv++) {
          if ((uu === 0 || uu === 6) && (vv === 0 || vv === 6)) continue; // corners already in pref
          qref.push(dirOf(c.ta + (c.tb - c.ta) * uu / 6, c.pa + (c.pb - c.pa) * vv / 6));
        }
        const flatPts = [];
        let bad = false;
        const k0 = V.dot(fq0.n, V.sub(P, S));
        for (const dd of pref) { const den = V.dot(fq0.n, dd); if (!(den < 0)) { bad = true; break; } flatPts.push(V.madd(S, dd, k0 / den)); }
        if (bad) continue;
        const { ex, ey } = RF.Solver.facetFrame(fq0, null);
        const apCov = RF.Solver.apertureCov({ kind: 'poly', pts3: flatPts }, P, ex, ey);
        let di = INF;
        if (tgt.shelf) {
          Z = V.madd(P, RF.FarField.dirOf(tgt.h, tgt.v, conv), 100000);
          di = null;                                    // flat: a wide, dim, sharp-edged shelf
        } else if (tgt.mid || tgt.near) {
          const sigT = Math.tan((tgt.near ? 1.0 : 1.6) * D2R) * (T.distance || 25000);
          Z = V.madd(P, RF.FarField.dirOf(tgt.h, tgt.v, conv), 100000);
          const sv = RF.Solver.solveVergence(T, input.source, { P, S0: S, Z, apCov }, sigT);
          if (sv.ok && isFinite(sv.di)) di = sv.di;
        } else {
          // put the top edge of this collimated source image on the cut-off
          let vC = cutV(tgt.h) - 1.0;
          for (let it = 0; it < 2; it++) {
            Z = V.madd(P, RF.FarField.dirOf(tgt.h, vC, conv), 100000);
            const tm = RF.Solver.tileModel(T, input.source, { P, S0: S, Z, flat: false, di: Infinity, apCov });
            if (!tm.ok) break;
            const sd = Math.atan(tm.sigmaS / (T.distance || 25000)) / D2R;
            vC = cutV(tgt.h) - 2.0 * sd; if (it === 1) sds.push(+sd.toFixed(2));
          }
        }
        const fq = Geo.facetQuadric(P, S, Z, di);
        let pts = flatPts;
        if (di !== null) {
          pts = [];
          for (let ci = 0; ci < pref.length; ci++) {
            const roots = Geo.quadricRay(fq.A, fq.b, P, S, pref[ci]).filter((t) => t > 0);
            if (!roots.length) { bad = true; break; }
            const want = V.dist(S, flatPts[ci]);
            let best = Infinity;
            for (const t of roots) if (Math.abs(t - want) < Math.abs(best - want)) best = t;
            pts.push(V.madd(S, pref[ci], best));
          }
          if (bad || pts.length !== 4) continue;
        }
        const qpts = qref.map((dd) => {
          if (di === null) { const den = V.dot(fq.n, dd); return den < 0 ? V.madd(S, dd, k0 / den) : null; }
          const roots = Geo.quadricRay(fq.A, fq.b, P, S, dd).filter((t) => t > 0);
          if (!roots.length) return null;
          let best = Infinity; for (const t of roots) if (Math.abs(t - V.dist(S, P)) < Math.abs(best - V.dist(S, P))) best = t;
          return V.madd(S, dd, best);
        });
        if (qpts.some((q) => !q)) continue;
        const all = pts.concat(qpts, [P]);
        if (all.some((q) => !Geo.envInside(env, q, -5e-3) || V.dist(q, S) < keep + 0.3)) continue;
        made = { P, pts, di, Z };
      }
      if (!made) { dropped++; continue; }
      surfaces.push({
        type: 'facet', id: 'F' + k, group: 'A', P: made.P, S0: S.slice(), Z: made.Z,
        flat: made.di === null, di: made.di,
        clip: { kind: 'poly', pts3: made.pts },
        optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
        info: { target: tgt.h },
      });
    }
    return { surfaces, dropped, sds };
  }

  RF.Solvers.register({
    id: 'lb-bowl', name: 'LB segmented bowl', version: '0.3', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    ],
    solve(input, s, tools) {
      const r = build(input, s);
      return { surfaces: r.surfaces, notes: ['placed ' + r.surfaces.length + ', dropped ' + r.dropped, 'sigmaS deg: ' + r.sds.slice(0,20).join(',')] };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
