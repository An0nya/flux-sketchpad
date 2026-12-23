/* Flux headlamp bench: hy4-lit-hl-v13's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-hy4-lit-hl-v13--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* HL low-beam solver, v0.3 — source-flux angular zones clipped to the housing shell. */
RF.Solvers.register({
  id: 'hl-work', name: 'HL work', version: '0.3', modes: ['paint'],
  settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
  solve(input, settings, tools) {
    const V = RF.V, Geo = RF.Geo, FF = RF.FarField;
    const src = input.source, S = src.pos.slice(), env = input.envelope, md0 = tools.scene && tools.scene.modeD || {};
    const spec = input.spec || {}, conv = spec.conv || md0.conv || 'A';
    const items = spec.items || [], line = spec.aim && isFinite(spec.aim.line) ? spec.aim.line : (md0.aimLine === undefined ? -0.4 : md0.aimLine);
    const traffic = spec.traffic || md0.traffic || 'RHT', sgn = traffic === 'LHT' ? -1 : 1;
    const refl = input.limits.reflectivity, budget = input.limits.maxFacets;
    const keep = Math.max(env.keepOut || 0, settings.minDistance || 0, 6);
    const L = Math.max(20000, input.target.distance);
    const cut = (h) => h <= 0 ? line : Math.min(line + 1.4 * h, 1.0);   // h + = own (right) side
    // ---------- target intensity in cd, in the lamp's (h + right, v + up) frame
    function targetI(h, v) {
      const c = cut(h);
      let I = 0;
      if (v <= c) {
        const hot = Math.exp(-(((h - 2) / 4.5) ** 2) - (((v + 1.25) / 1.25) ** 2));
        const wide = Math.exp(-((h / 13) ** 2) - (((v + 2.2) / 2.5) ** 2));
        I = 22000 * hot + 3200 * wide + 200;
        if (v > c - 0.18) I *= Math.max(0.05, (c - v) / 0.18);
      } else if (v < 6) {
        const signGlow = Math.exp(-(((h - 2) / 2.6) ** 2) - (((v - 1.1) / 1.2) ** 2)) * 700;
        const signWide = Math.exp(-(((h + 5) / 7) ** 2) - (((v - 2.5) / 2.5) ** 2)) * 90;
        I = signGlow + signWide;
      }
      for (const it of items) {
        let covers = false;
        if (it.kind === 'point') covers = Math.hypot(h - it.h, v - it.v) <= 0.45;
        else if (it.kind === 'zone') covers = RF.Spec.inPoly(it.poly, h, v);
        if (!covers) continue;
        if (it.min > 0) I = Math.max(I, it.min * 1.6);
        if (it.max > 0) I = Math.min(I, it.max * 0.55);
      }
      return Math.max(1, I);
    }
    // ---------- partition the source's emission directions into ~budget zones of equal flux
    const fr = RF.Source.frame(src), Itot = RF.Source.totalIntegral(src);
    const fden = (d) => RF.Source.intensity(src, Math.acos(Math.max(-1, Math.min(1, V.dot(d, fr.a)))));
    // (t = polar from +x, u = azimuth; y = cos u, z = sin u); equal-flux bands in cos(t)
    const NT = 600;
    const cdf = new Float64Array(NT + 1), cAt = (i) => 1 - 2 * i / NT;
    for (let i = 0; i < NT; i++) {
      const cm = cAt(i + 0.5), st = Math.sqrt(Math.max(0, 1 - cm * cm));
      let a = 0;
      for (let j = 0; j < 24; j++) { const ph = 2 * Math.PI * (j + 0.5) / 24; a += fden([cm, st * Math.cos(ph), st * Math.sin(ph)]); }
      cdf[i + 1] = cdf[i] + a / 24 * (2 / NT);
    }
    const Ftot = cdf[NT];
    // nT bands × nU azimuth columns, with equal flux per zone
    const nT = Math.max(4, Math.round(Math.sqrt(budget * 1.6))), nU = Math.floor(budget / nT);
    const nZ = nT * nU;
    const tEdges = [0]; let ci = 0, acc = 0;
    for (let k = 1; k < nT; k++) {
      const goal = Ftot * k / nT;
      while (ci < NT && cdf[ci + 1] < goal) { acc = cdf[ci + 1]; ci++; }
      const f = (goal - acc) / Math.max(1e-12, cdf[ci + 1] - acc);
      tEdges.push((ci + f) / NT);
    }
    tEdges.push(1);
    const zones = [];
    for (let a = 0; a < nT; a++) {
      const t0 = Math.acos(1 - 2 * tEdges[a]), t1 = Math.acos(1 - 2 * tEdges[a + 1]);
      const tm = 0.5 * (t0 + t1);
      for (let b = 0; b < nU; b++) {
        const u0 = 2 * Math.PI * b / nU, u1 = 2 * Math.PI * (b + 1) / nU, um = 0.5 * (u0 + u1);
        const d = [Math.cos(tm), Math.sin(tm) * Math.cos(um), Math.sin(tm) * Math.sin(um)];
        const wall = Math.max(0, Geo.envInterval(env, S, d)[1]);
        // flux in this zone (azimuth-uniform emission is a good approximation for the filament)
        const fw = (cdf[Math.round(tEdges[a + 1] * NT)] - cdf[Math.round(tEdges[a] * NT)]) / nU;
        zones.push({ d, t0, t1, u0, u1, tm, um, wall, fw });
      }
    }
    // ---------- flux transport: assign each source zone to a target cell, with the number of
    // zones per cell proportional to the desired luminous flux (I x solid angle).
    const bins = [];
    for (let v = -8; v <= 5; v += 1) for (let h = -22; h <= 22; h += 1.5) {
      const tc = targetI(h, v), om = FF.binOmega(h - 0.75, h + 0.75, v - 0.5, v + 0.5, conv);
      bins.push({ h, v, w: tc * om });
    }
    const Wtot = bins.reduce((s, x) => s + x.w, 0);
    // cumulative-weight transport: each zone gets 1/nZ of the total target weight.
    bins.sort((a, b) => a.v - b.v || a.h - b.h);
    const cw = [], Wf = Wtot / nZ;
    let c = 0; for (const x of bins) { c += x.w; cw.push(c); }
    const rank = zones.slice().sort((a, b) => a.tm - b.tm || a.um - b.um);
    for (let k = 0; k < rank.length; k++) {
      const z = rank[k], goal = (k + 0.5) * Wf;
      let bi = 0; while (bi < cw.length - 1 && cw[bi] < goal) bi++;
      z.h = bins[bi].h; z.v = bins[bi].v;
      z.h += 0.4 * Math.sin(k * 12.9898); z.v += 0.2 * Math.cos(k * 78.233);
    }
    // ---------- build one clipped quadric facet per zone
    const surfaces = [], Tf = { res: 100, half: L * Math.tan(25 * Math.PI / 180), n: [-1, 0, 0], C: [L, 0, 0], tu: [0, -1, 0], tv: [0, 0, 1] };
    let fail = 0;
    for (let k = 0; k < zones.length; k++) {
      const z = zones[k];
      if (z.wall < keep + 2) { fail++; continue; }
      const aim = FF.dirOf(z.h, z.v, conv), Z = V.add(S, V.mul(aim, L));
      const dirs = [];
      const tu = [[z.t0 + 0.002, z.u0 + 0.002], [z.t0 + 0.002, z.u1 - 0.002], [z.t1 - 0.002, z.u1 - 0.002], [z.t1 - 0.002, z.u0 + 0.002]];
      for (const [t, u] of tu) dirs.push([Math.cos(t), Math.sin(t) * Math.cos(u), Math.sin(t) * Math.sin(u)]);
      let made = null;
      for (let shrink = 0.94; shrink >= 0.5 && !made; shrink *= 0.9) {
        const r = z.wall * shrink;
        if (r < keep + 0.5) break;
        const P = V.add(S, V.mul(z.d, r)), q = Geo.facetQuadric(P, S, Z, null), kk = V.dot(q.n, V.sub(P, S));
        const pts3 = dirs.map((d) => { const den = V.dot(q.n, d); return den < -1e-9 ? V.add(P, V.mul(V.sub(V.add(S, V.mul(d, kk / den)), P), 0.96)) : null; });
        if (pts3.some((p) => !p)) continue;
        if (!pts3.every((p) => Geo.envInside(env, p, -2e-6) && V.dist(p, S) >= keep * (1 - 1e-9))) continue;
        if (!Geo.envInside(env, P, -2e-6)) continue;
        made = { type: 'facet', id: 'R' + k, group: 'A', P, S0: S.slice(), Z, flat: true, di: null,
          clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
      }
      if (made) surfaces.push(made); else fail++;
    }
    return { surfaces, notes: ['v0.3: ' + surfaces.length + '/' + zones.length + ' facets (' + fail + ' failed), ' + nT + 'x' + nU + ' zones, ' + (100 * Ftot / Itot).toFixed(0) + '% flux'] };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
