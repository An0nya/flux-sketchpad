/* Flux headlamp bench: dsv41flash-hl-v12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-hl-v12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* hl-flux v1.0 — faceted low-beam reflector for an axial single-filament halogen bulb (H1/H7/H11/HB4-like).
 *
 * Layout   the reflector bowl is cut into equal-flux (ring, azimuth) cells hugging the envelope shell.
 * Aim      the beam is painted in (H, V) degrees on a wide, fine far plane; `RF.Solver.partitionZones` hands each
 *          facet its share of the paint by flux (equal-flux transport) and its aim is the centroid of that share.
 * Focus    the image distance of each facet is chosen so its spot fills its own share exactly: bright zones get a
 *          sharp facet (the filament's image, ~1 deg), wide dim zones a strongly defocused one.  That is what keeps
 *          the cut-off sharp where the beam is bright and still fills the wide dark field instead of burning holes.
 * Bulb     filament length/width, lumens and the housing's keep-out are read from the input, never assumed.
 */
RF.Solvers.register({
  id: 'hl-flux', name: 'hl-flux faceted low beam', version: '1.0', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'shell', label: 'Shell pull', type: 'range', min: 0.5, max: 0.99, step: 0.01, default: 0.9 },
    { key: 'thMin', label: 'Min polar angle (deg)', type: 'range', min: 2, max: 70, step: 1, default: 38 },
    { key: 'thMax', label: 'Max polar angle (deg)', type: 'range', min: 40, max: 130, step: 1, default: 115 },
    { key: 'azim', label: 'Azimuth cells', type: 'range', min: 3, max: 30, step: 1, default: 16 },
    { key: 'cut0', label: 'Cut-off V (deg)', type: 'range', min: -1.5, max: 0.5, step: 0.05, default: -0.35 },
    { key: 'kick', label: 'Own-side kick-up (deg)', type: 'range', min: 0, max: 2.5, step: 0.05, default: 0.70 },
    { key: 'hot', label: 'Hot spot (cd)', type: 'range', min: 1000, max: 40000, step: 500, default: 22000 },
    { key: 'mid', label: 'Mid band (cd)', type: 'range', min: 500, max: 20000, step: 100, default: 3000 },
    { key: 'fore', label: 'Foreground (cd)', type: 'range', min: 100, max: 5000, step: 50, default: 800 },
    { key: 'deep', label: 'Deep (cd)', type: 'range', min: 0, max: 1500, step: 25, default: 0 },
    { key: 'up', label: 'Upper halo (cd)', type: 'range', min: 0, max: 1500, step: 25, default: 900 },
    { key: 'fill', label: 'Spot fill', type: 'range', min: 0.4, max: 2, step: 0.05, default: 1.15 },
  ],
  solve(input, settings, tools) {
    const spec = input.spec, conv = (spec && spec.conv) || 'A';
    const env = input.envelope, src = input.source, S = src.pos.slice();
    const refl = input.limits.reflectivity || 0.9;
    const budget = Math.max(4, Math.min(400, input.limits.maxFacets | 0));
    const keep = Math.max(env.keepOut || 0, settings.minDistance || 0) + 0.5;
    const D2R = Math.PI / 180, V = RF.V;

    // ---------------- the beam, in (H, V) degrees (cd; the transport only redistributes flux) --------------
    const cutV = (h) => {
      const hi = h > 0.5 ? Math.min(1, (h - 0.5) / 2.5) * settings.kick : 0;
      const lo = h < -0.5 ? Math.min(1, (-h - 0.5) / 2.5) * 0.10 : 0;
      return settings.cut0 + hi - lo;
    };
    const I = (h, v) => {
      const s = cutV(h) - v;
      if (s > 0) {
        const hot = settings.hot * Math.exp(-Math.pow((s - 1.05) / 0.62, 2)) * Math.exp(-Math.pow((h - 1.4) / 4.6, 2));
        const mid = settings.mid * Math.exp(-Math.pow(Math.max(0, s - 1.4) / 2.6, 2)) * (0.45 + 0.55 * Math.exp(-Math.pow(h / 15, 2)));
        const fore = settings.fore * Math.exp(-Math.max(0, s - 4) / 3.2) * (0.45 + 0.55 * Math.exp(-Math.pow(h / 18, 2)));
        const deep = settings.deep * Math.exp(-Math.max(0, s - 9) / 5) * (0.45 + 0.55 * Math.exp(-Math.pow(h / 20, 2)));
        return hot + mid + fore + deep;
      }
      return settings.up * Math.exp(-Math.pow(s / 1.7, 2)) * Math.exp(-Math.pow(h / 9, 2));
    };
    const DD = 200000, RD = 161, HALF = 30;          // design plane: 30 deg half field, 0.37 deg cells
    const tFar = { distance: DD, size: 2 * DD * Math.tan(HALF * D2R), tiltX: 0, tiltY: 0, res: RD, linked: true, aim: [DD, 0, 0] };
    const Tfar = RF.Engine.targetFrame(tFar);
    const paint = new Float64Array(RD * RD);
    for (let j = 0; j < RD; j++) for (let i = 0; i < RD; i++) {
      const [u, v] = RF.Engine.cellCenter(Tfar, i, j);
      const [h, vv] = RF.FarField.hvOf(V.sub(RF.Engine.targetUVtoWorld(Tfar, u, v), S), conv);
      if (isFinite(h) && isFinite(vv)) paint[j * RD + i] = I(h, vv);
    }

    // ---------------- layout: equal-flux (ring, azimuth) cells on the shell --------------------------------
    const envR = (d) => RF.Geo.envInterval(env, S, d)[1];
    const dirOf = (th, ph) => [Math.cos(th), Math.sin(th) * Math.sin(ph), Math.sin(th) * Math.cos(ph)];
    const NA = Math.max(3, Math.min(30, settings.azim | 0));
    const NR = Math.max(1, Math.floor(budget / NA));
    const th0 = settings.thMin * D2R, th1 = settings.thMax * D2R;
    const items = [];
    let omSum = 0;
    for (let a = 0; a < NA; a++) {
      const pa = a / NA * 2 * Math.PI, pb = (a + 1) / NA * 2 * Math.PI, pc = 0.5 * (pa + pb);
      const cA = Math.cos(th0), cB = Math.cos(th1), span = cB - cA;
      for (let r = 0; r < NR; r++) {
        const ta = Math.acos(cA + span * r / NR), tb = Math.acos(cA + span * (r + 1) / NR);
        const tc = 0.5 * (ta + tb), d = dirOf(tc, pc), rH = envR(d);
        if (!isFinite(rH) || rH < keep + 2) continue;
        const w = Math.cos(ta) - Math.cos(tb);
        if (!(w > 0)) continue;
        const rA = envR(dirOf(ta, pc)), rB = envR(dirOf(tb, pc));
        omSum += w * (pb - pa);
        items.push({ ta, tb, pa, pb, pc, tc, dir: d, w, p: (pc + Math.PI) % (2 * Math.PI), q: tc, rH, rFar: Math.max(rA, rH, rB) });
      }
    }
    if (!items.length) return { surfaces: [], notes: ['no cells'] };
    // scale the design so the flux integral of the paint equals the flux the bowl collects: then the painted
    // cd are the achieved cd, for any bulb and any housing.
    let normInfo = [0, 0];
    {
      let fInt = 0;
      const du = 2 * HALF * D2R / RD;
      for (let j = 0; j < RD; j++) for (let i = 0; i < RD; i++) {
        const w = paint[j * RD + i];
        if (!(w > 0)) continue;
        const vv = (-HALF + (j + 0.5) * 2 * HALF / RD) * D2R;
        fInt += w * du * du * Math.max(0.2, Math.cos(vv));
      }
      const lampLm0 = src.lumen || src.lumens || 1350;
      const phiEst = lampLm0 * (omSum / (4 * Math.PI)) * refl * 0.85;
      if (fInt > 0) for (let k = 0; k < paint.length; k++) paint[k] *= phiEst / fInt;
      normInfo = [fInt.toFixed(0), phiEst.toFixed(0)];
    }
    const info = RF.Solver.paintInfo({ source: src, target: tFar, envelope: env, modeA: { paint: Array.from(paint) } });
    if (!info.n) return { surfaces: [], notes: ['empty paint'] };
    const zones = RF.Solver.partitionZones(items.map((it) => ({ w: it.w, p: it.p, q: it.q })), info);
    const lampLm = src.lumen || src.lumens || 1350;
    const phiCol = lampLm * (omSum / (4 * Math.PI)) * refl * 0.8;
    const phiFacet = phiCol / items.length;

    // ---------------- surfaces -----------------------------------------------------------------------------
    const rMaxBowl = items.reduce((m, it) => Math.max(m, it.rH), 1);
    const surfaces = [];
    let dropped = 0; const why = { z: 0, rc: 0, pt: 0, env: 0 };
    items.forEach((it, idx) => {
      const z = zones[idx];
      if (!z || z.empty) { dropped++; why.z++; return; }
      const Pc0 = V.madd(S, it.dir, settings.shell * it.rH);
      if (!(V.dist(Pc0, S) > keep + 2)) { dropped++; why.rc++; return; }
      const aimW = RF.Engine.targetUVtoWorld(Tfar, z.aim[0], z.aim[1]);
      // target spot size = the share's own radius (sd of a uniform disc of that area), in degrees
      const sdMax = Math.max(2.0, Math.min(4.0, 2.6 * Math.sqrt(rMaxBowl / 95)));   // spot cap scales with the housing
      const sdT = Math.max(0.42, Math.min(sdMax, settings.fill * z.sigma / DD / D2R));
      // pick the image distance whose tile matches it
      let bestDi = 1e6, bestE = Infinity;
      for (let k = 0; k <= 36; k++) {
        const di = 1e6 * Math.pow(0.15 / 1e6, k / 36);
        const aim = V.norm(V.sub(aimW, Pc0));
        const probe = { type: 'facet', P: Pc0, S0: S.slice(), Z: V.madd(Pc0, aim, 1e5), flat: false, di };
        const tm = RF.Solver.tileModel(Tfar, src, probe);
        if (!tm.ok) continue;
        const sd = Math.sqrt(Math.max(0, (tm.cov[0] + tm.cov[2]) / 2)) / DD / D2R;
        const e = Math.abs(Math.log(Math.max(1e-3, sd / sdT)));
        if (e < bestE) { bestE = e; bestDi = di; if (e < 0.06) break; }
      }
      let done = false;
      for (let f = settings.shell; f >= 0.55 && !done; f -= 0.1) {
        const rc = f * it.rH;
        const Pc = V.madd(S, it.dir, rc);
        const aim = V.norm(V.sub(aimW, Pc));
        const Z = V.madd(Pc, aim, 1e5);
        const fq = RF.Geo.facetQuadric(Pc, S, Z, bestDi);
        const pts = [];
        for (const [th, ph] of [[it.ta, it.pa], [it.tb, it.pa], [it.tb, it.pb], [it.ta, it.pb]]) {
          const cd = dirOf(th, ph);
          const roots = RF.Geo.quadricRay(fq.A, fq.b, Pc, S, cd).filter((t) => t > 0 && t < 1.7 * it.rFar);
          if (!roots.length) { pts.push(null); continue; }
          const t0 = roots.reduce((m, t) => (Math.abs(t - it.rH) < Math.abs(m - it.rH) ? t : m), roots[0]);
          pts.push(V.madd(S, cd, t0));
        }
        if (pts.some((p) => !p)) { why.pt++; continue; }
        if (!pts.every((p) => RF.Geo.envInside(env, p, 1e-9) && V.dist(p, S) >= keep * 0.999)) { why.env++; continue; }
        surfaces.push({ type: 'facet', id: 'F' + idx, P: Pc, S0: S.slice(), Z, flat: false, di: bestDi,
          clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'reflect', reflectivity: refl },
          info: { th: it.tc / D2R, di: bestDi, sd: sdT } });
        done = true;
      }
      if (!done) dropped++;
    });
    // final guard: the engine subdivides a curved patch's edges and lifts them, so check the real outline of every
    // compiled patch against the envelope (and the keep-out) and drop any that grazes out.  Never ship a violation.
    let droppedOutline = 0;
    try {
      const G = RF.Geo.compile(surfaces);
      const bad = new Set();
      for (let k = 0; k < G.n; k++) {
        const id = G.metas[k].id;
        for (const poly of RF.Geo.outline(G, k)) {
          for (const p of poly) {
            if (!RF.Geo.envInside(env, p, 1e-7)) bad.add(id);
            if (V.dist(p, S) < keep * (1 - 1e-7)) bad.add(id);
          }
        }
      }
      if (bad.size) { for (let k = surfaces.length - 1; k >= 0; k--) if (bad.has(surfaces[k].id)) { surfaces.splice(k, 1); droppedOutline++; } }
    } catch (e) { /* compile failure: the host reports it */ }
    const dis = surfaces.map((s) => s.info.di);
    const sharp = dis.filter((d) => d > 1e4).length;
    return { surfaces, notes: ['facets ' + surfaces.length + ' of ' + items.length + ' (dropped ' + dropped + ') ' + JSON.stringify(why),
      'omBowl ' + (omSum / (4 * Math.PI) * 100).toFixed(0) + '% phiCol ' + phiCol.toFixed(0) + ' lm phiFacet ' + phiFacet.toFixed(1) + ' lm',
      'droppedOutline ' + droppedOutline, 'int ' + normInfo.join('/') + ' sharp ' + sharp + '/' + surfaces.length] };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
