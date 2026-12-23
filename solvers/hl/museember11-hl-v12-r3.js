/* Flux headlamp bench: museember11-hl-v12-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-museember11-hl-v12-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* HL low-beam solver v6.
 * Architecture: faceted ellipsoid reflector (ModeA machinery) from an analytic FMVSS
 * LB2V paint target whose cut-off sits ~1deg below the desired measured cut-off;
 * post-processed with cut-off sharpening (di -> focus at solve distance) and
 * edge-anchoring (facets near the cut-off shifted down by their excess vertical
 * source-image smear from the tile model); plus dedicated small facets for the dim
 * above-cut-off points, wide 2D points and corrective hotspot points.
 * ModeA's own spoke planner degenerates on some envelopes (wide ellipsoid: facets
 * only on one side); a coverage check detects that and falls back to a custom
 * ModeA plan (own emission-direction items on the envelope shell + partitionZones).
 * Several candidates (planner x paint/anchor variants) are built and the best by a
 * traced spec proxy (tools.trace, spec:true) is returned. Deterministic throughout. */
function hlPaint(input, P) {
  const src = input.source, S = src.pos.slice();
  const T = RF.Engine.designFrame(input.target), res = input.target.res;
  const paint = new Array(res * res).fill(0); let mx = 0;
  const vcOf = h => h <= 0 ? P.cutL : P.cutL + (P.cutR - P.cutL) * Math.min(1, h / 2.5);
  const G = (x, y) => Math.exp(-x * x - y * y);
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const [u, v] = RF.Engine.cellCenter(T, i, j);
    const wpt = RF.Engine.targetUVtoWorld(T, u, v);
    const [h, vv] = RF.FarField.hvOf(RF.V.sub(wpt, S), 'A');
    if (Math.abs(h) > 42 || vv > 14 || vv < -16) continue;
    const vc = vcOf(h); const below = 1 / (1 + Math.exp((vv - vc) / 0.16));
    let I = 0;
    I += P.hot * G((h - 1.7) / 3.5, (vv - P.hotV) / 1.05);
    I += P.strip * 0.75 * Math.exp(-(((vv - vc + 0.35) / 0.55) ** 2)) * Math.exp(-(((h + 1) / 7) ** 2)) * below;
    I += P.wide * 0.42 * G(h / 16, (vv + 2.0) / 1.7);
    I += P.ridge * 0.20 * Math.exp(-((((Math.abs(h) - 12) / 4.5) ** 2) + (((vv + 2) / 1.2) ** 2)));
    I += P.fore * 0.12 * G(h / 10, (vv + 4.0) / 2.4);
    I *= below;
    paint[j * res + i] = I; if (I > mx) mx = I;
  }
  if (mx > 0) for (let k = 0; k < paint.length; k++) paint[k] = +(paint[k] / mx).toFixed(5);
  return paint;
}
function hlCustomSurfaces(input, P, mainBudget) {
  const src = input.source, S = src.pos.slice(), env = input.envelope;
  const scene = { source: src, target: input.target, envelope: env,
    modeA: { paint: hlPaint(input, P), budget: mainBudget, facetType: 'curved', reflectivity: input.limits.reflectivity, minDistance: 0 } };
  const info = RF.Solver.paintInfo(scene), T = info.T;
  if (!info.cells.length) return [];
  const Zc = RF.Engine.targetUVtoWorld(T, info.cu, info.cv);
  const w0 = RF.V.norm(RF.V.sub(S, Zc));
  const F = RF.Solver.polarFrame(w0, T);
  const fr = RF.Source.frame(src);
  const keep = Math.max(env.keepOut || 0, 1.5 * RF.Source.boundingRadius(src));
  const thMin = 50 * Math.PI / 180, thMax = 135 * Math.PI / 180, nR = 8;
  const ths = []; for (let i = 0; i < nR; i++) ths.push(thMin + (thMax - thMin) * i / (nR - 1));
  const dTh = (thMax - thMin) / (nR - 1);
  const wts = ths.map(th => Math.sin(th)); const ws = wts.reduce((a, b) => a + b, 0);
  let alloc = wts.map(w => Math.max(5, Math.round(mainBudget * w / ws)));
  let g = 0; while (alloc.reduce((a, b) => a + b, 0) > mainBudget && g++ < 1000) alloc[alloc.indexOf(Math.max(...alloc))]--;
  g = 0; while (alloc.reduce((a, b) => a + b, 0) < mainBudget && g++ < 1000) alloc[alloc.indexOf(Math.max(...alloc))]++;
  const items = [];
  for (let ri = 0; ri < nR; ri++) {
    const tc = ths[ri], nPh = alloc[ri], dPh = 2 * Math.PI / nPh;
    for (let pi = 0; pi < nPh; pi++) {
      const pc = (pi + 0.5) * dPh, dir = RF.Solver.dirOf(F, tc, pc);
      const iv = RF.Geo.envInterval(env, S, dir);
      if (!(iv[1] > keep + 6)) continue;
      const rc = iv[1] * 0.92;
      if (rc < keep + 4) continue;
      const ta = Math.max(0, tc - dTh / 2), tb = Math.min(Math.PI, tc + dTh / 2);
      const pq = RF.Solver.areaMap(F, dir);
      const Om = dPh * (Math.cos(ta) - Math.cos(tb));
      items.push({ spoke: ri, ta, tb, tc, pa: pc - dPh / 2, pb: pc + dPh / 2, pc, w: RF.Solver.intensityToward(src, fr, dir) * Om, dir, rc, pq });
    }
  }
  if (!items.length) return [];
  const zones = RF.Solver.partitionZones(items.map(it => ({ w: it.w, p: it.pq[0], q: it.pq[1] })), info);
  const intent = zones.map(z => ({ facet: null, cells: z && !z.empty ? z.cells.map(c => [c.idx, c.w]) : [] }));
  const report = { warnings: [], zones: zones.map(z => ({ facet: null, flux: z && !z.empty ? z.W / info.sum : 0, aim: z && !z.empty ? z.aim : null })) };
  const plan = { scene, src, S, fr, info, T, F, env, keep, Itot: RF.Source.totalIntegral(src), Zc, spokes: [], items, zones, intent, report };
  return RF.ModeA.build(plan).surfaces || [];
}
function hlModeASurfaces(input, P, mainBudget, minDist) {
  const scene = { source: input.source, target: input.target, envelope: input.envelope,
    modeA: { paint: hlPaint(input, P), budget: mainBudget, facetType: 'curved', reflectivity: input.limits.reflectivity, minDistance: minDist || 0 } };
  const g = RF.ModeA.generate(scene);
  return (g && g.surfaces) || [];
}
function hlDegenerate(input, surfaces, mainBudget) {
  if (!surfaces.length || surfaces.length < 0.65 * mainBudget) return true;
  const S = input.source.pos;
  const ax = RF.V.norm(input.source.axis && RF.V.len(input.source.axis) > 0 ? input.source.axis : [1, 0, 0]);
  let e1 = RF.V.inPlane(ax, [0, 0, 1]); if (RF.V.len(e1) < 1e-9) e1 = RF.V.inPlane(ax, [0, 1, 0]);
  const e2 = RF.V.cross(ax, e1);
  const q = [0, 0, 0, 0];
  for (const s of surfaces) {
    const d = RF.V.sub(s.P, S);
    const a = RF.V.dot(d, e1), b = RF.V.dot(d, e2);
    q[(a >= 0 ? 1 : 0) + (b >= 0 ? 2 : 0)]++;
  }
  const mn = Math.min(...q);
  return mn < 0.06 * surfaces.length;
}
function hlVertSig(T, input, s) {
  try {
    const fq = RF.Geo.facetQuadric(s.P, s.S0, s.Z, s.flat ? null : s.di);
    const fr = RF.Solver.facetFrame(fq, null);
    const apCov = RF.Solver.apertureCov(s.clip, s.P, fr.ex, fr.ey);
    const tm = RF.Solver.tileModel(T, input.source, { P: s.P, S0: s.S0, Z: s.Z, flat: !!s.flat, di: s.di, apCov });
    if (!tm.ok) return 0.8;
    return Math.sqrt(Math.max(0, tm.covS[2])) / 25000 * 180 / Math.PI;
  } catch (e) { return 0.8; }
}
function hlDedicated(input) {
  const src = input.source, S = src.pos.slice(), env = input.envelope;
  const out = []; let k = 0;
  const spots = [
    [2, 0.9, 3.2, 100, 15], [1.4, 1.4, 2.8, 115, 165], [2.6, 1.4, 2.8, 85, 350],
    [-5.5, 0.3, 2.6, 105, 170], [-8, 0.4, 2.2, 95, 15], [-8, 0, 3.2, 92, 180],
    [-4, 2.2, 2, 120, 160], [0, 2.8, 2, 100, 20], [-8, 3.8, 2, 110, 175], [8, 3.8, 2, 90, 185],
    [-2, 4.2, 1.8, 125, 160], [4, 4.2, 1.8, 95, 10],
    [-12, -2, 12, 95, 175], [-13, -2.6, 10, 105, 160], [12, -2, 12, 95, 5], [13, -2.6, 10, 105, 20],
    [-15, -2, 9, 100, 185], [15, -2, 9, 100, -5], [20, -4, 11, 105, 170], [-20, -4, 11, 105, 10],
    [1.3, -0.6, 5, 95, 5], [2.0, -1.5, 6, 95, 175], [1.7, -1.05, 5, 100, 355]
  ];
  for (const [h, v, rp, thDeg, phDeg] of spots) {
    const th = thDeg * Math.PI / 180, ph = phDeg * Math.PI / 180;
    const u = [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
    const iv = RF.Geo.envInterval(env, S, u);
    if (!(iv[1] > 20)) continue;
    const rP = Math.max(Math.min(iv[1] * 0.4, 42), (env.keepOut || 0) + rp + 3);
    if (rP > iv[1] * 0.92) continue;
    const Pc = RF.V.madd(S, u, rP);
    const d = RF.FarField.dirOf(h, v, 'A');
    out.push({ type: 'facet', id: 'G' + (k++), P: Pc, S0: S.slice(), Z: RF.V.madd(Pc, d, 6000), flat: false, di: 25000,
      clip: { kind: 'disc', r: rp }, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity, twoSided: false } });
  }
  return out;
}
function hlFilter(input, surfaces) {
  const env = input.envelope, S = input.source.pos, keep = env.keepOut || 0;
  const out = [];
  for (const s of surfaces) {
    try {
      const G = RF.Geo.compile([s]);
      const polys = RF.Geo.outline(G, 0);
      let ok = polys.length > 0;
      for (const poly of polys) for (const pt of poly) {
        if (!RF.Geo.envInside(env, pt, -0.002) || RF.V.dist(pt, S) < keep * 1.005) { ok = false; break; }
      }
      if (ok) out.push(s);
    } catch (e) { /* drop */ }
  }
  return out;
}
function hlBuildCandidate(input, P, planner, mainBudget, ded, minDist) {
  let surfaces = planner === 'custom' ? hlCustomSurfaces(input, P, mainBudget) : hlModeASurfaces(input, P, mainBudget, minDist);
  surfaces = surfaces.map(x => Object.assign({}, x));
  const T = RF.Engine.designFrame(input.target);
  const vcOf = h => h <= 0 ? P.cutL : P.cutL + (P.cutR - P.cutL) * Math.min(1, h / 2.5);
  for (const sf of surfaces) {
    const d = RF.V.sub(sf.Z, sf.P);
    const hv = RF.FarField.hvOf(d, 'A'); const h = hv[0], v = hv[1];
    const vc = vcOf(h);
    if (v > vc - 2.5) sf.di = 25000;
    if (v > vc - P.aRange && v < vc + 1.2) {
      const sv = hlVertSig(T, input, sf);
      let shift;
      if (P.aForm === 'top') shift = Math.max(0, Math.min(P.aCap, (v + 1.7 * Math.min(3.2, sv)) - vc));
      else shift = Math.max(0, Math.min(P.aCap, (P.aAlpha || 1) * (sv - P.aRef)));
      if (h > 0 && P.rBoost) shift = Math.min(3.2, shift * P.rBoost);
      if (shift > 0.03) sf.Z = RF.V.madd(sf.P, RF.FarField.dirOf(h, v - shift, 'A'), 6000);
    }
  }
  surfaces = hlFilter(input, surfaces.concat(ded));
  return surfaces;
}

function hlEdgeAt(input, tr, hs) {
  if (!tr || !tr.grid || !tr.res) return null;
  const S = input.source.pos;
  const T = RF.Engine.designFrame(Object.assign({}, input.target, { res: tr.res }));
  const bins = {};
  for (let j = 0; j < tr.res; j++) for (let i = 0; i < tr.res; i++) {
    const val = tr.grid[j * tr.res + i];
    if (!(val > 0)) continue;
    const uv = RF.Engine.cellCenter(T, i, j);
    const wpt = RF.Engine.targetUVtoWorld(T, uv[0], uv[1]);
    const d = RF.V.sub(wpt, S);
    const hv = RF.FarField.hvOf(d, 'A');
    if (Math.abs(hv[0] - hs) > 0.35) continue;
    const b = Math.round(hv[1] / 0.25);
    const I = val * RF.V.dot(d, d);
    bins[b] = bins[b] || []; bins[b].push(I);
  }
  const bs = Object.keys(bins).map(Number).sort((a, b) => a - b);
  if (bs.length < 8) return null;
  const prof = {};
  let mx = 0;
  for (const b of bs) { const a = bins[b]; prof[b] = a.reduce((x, y) => x + y, 0) / a.length; if (prof[b] > mx) mx = prof[b]; }
  const sm = {};
  for (const b of bs) { let s = 0, n = 0; for (let k = -1; k <= 1; k++) if (prof[b + k] !== undefined) { s += prof[b + k]; n++; } sm[b] = n ? s / n : 0; }
  let best = null, bestG = -1;
  for (const b of bs) {
    const v = b * 0.25;
    if (v < -2.2 || v > 1.2) continue;
    if (!sm[b] || sm[b] < 0.12 * mx) continue;
    if (!sm[b + 2] || sm[b + 2] <= 0) continue;
    const g = Math.log(sm[b]) - Math.log(sm[b + 2]);
    if (g > bestG) { bestG = g; best = v + 0.25; }
  }
  return best;
}
function hlFlatten(input, surfaces, tools) {
  let tr;
  try { tr = tools.trace(surfaces, { rays: 1200000 }); } catch (e) { return surfaces; }
  const scans = [-3.5, -2.5, -1.5];
  const edges = scans.map(hs => hlEdgeAt(input, tr, hs));
  if (edges.some(e => e === null || !isFinite(e))) return surfaces;
  const target = edges[1];
  const out = surfaces.map(s => Object.assign({}, s));
  for (const sf of out) {
    if (/^G/.test(sf.id || '')) continue;
    const d = RF.V.sub(sf.Z, sf.P);
    const hv = RF.FarField.hvOf(d, 'A'); const h = hv[0], v = hv[1];
    let bi = 0, bd = 1e9;
    scans.forEach((hs, i) => { const dd = Math.abs(h - hs); if (dd < bd) { bd = dd; bi = i; } });
    if (bd > 1.4) continue;
    const eh = edges[bi];
    if (v < eh - 3.5 || v > eh + 0.8) continue;
    let shift = 0.85 * (eh - target);
    shift = Math.max(-1.2, Math.min(1.2, shift));
    if (Math.abs(shift) < 0.04) continue;
    sf.Z = RF.V.madd(sf.P, RF.FarField.dirOf(h, v - shift, 'A'), 6000);
  }
  return out;
}

function hlProxy(tr, input) {
  if (!tr || !tr.spec || !tr.spec.rows) return -1e9;
  let p = 0;
  for (const r of tr.spec.rows) {
    const sup = /bench/.test(r.name || '');
    const cut = r.kind === 'gradient' || r.kind === 'linearity';
    if (r.verdict === 'fail') p -= sup ? 3 : (cut ? 12 : 8);
    else if (r.verdict === 'unsure') p -= sup ? 0.4 : (cut ? 4 : 0.3);
    const b = Math.abs(r.bound) || 1, v = Math.max(0, r.value || 0);
    let m = r.isMin ? Math.log(Math.max(v, 0.5) / b) : Math.log(b / Math.max(v, 0.5));
    if (!isFinite(m)) m = -1.5;
    p += (cut ? 2.4 : 0.8) * Math.max(-1.5, Math.min(0.7, m));
  }
  const power = input.source.power || 1350;
  p += 1.2 * Math.min(1, (tr.lmOnTarget || 0) / power);
  p += 0.3 * Math.min(1, (tr.peakCd || 0) / 60000);
  return p;
}
RF.Solvers.register({
  id: 'hl-v6', name: 'HL beam v6 (hybrid planner + anchored + dedicated, traced selection)', version: '0.6', modes: ['paint'],
  settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
  solve(input, s, tools) {
    const budget = Math.max(10, input.limits.maxFacets | 0);
    const ded = hlDedicated(input);
    const dedReserve = Math.min(ded.length + 2, Math.max(4, Math.floor(budget * 0.3)));
    const mainBudget = Math.max(8, budget - dedReserve);
    const PA = { cutL: -1.45, cutR: -0.55, hot: 1.15, hotV: -1.1, strip: 1, wide: 1, ridge: 1, fore: 0.35, aRange: 3.2, aCap: 2.2, aRef: 0.55 };
    const PB = { cutL: -1.2, cutR: -0.35, hot: 1.3, hotV: -0.95, strip: 0.85, wide: 1, ridge: 1, fore: 0.5, aRange: 3.2, aCap: 2.2, aRef: 0.7, rBoost: 1.5 };
    const PF = Object.assign({}, PA, { fore: 0.1, wide: 0.55, hot: 1.2 });
    const PE2 = { cutL: -0.95, cutR: -0.3, hot: 1.35, hotV: -1.0, strip: 0.85, wide: 1, ridge: 1, fore: 0.35, aRange: 3.6, aCap: 4.2, aRef: 0.45, aForm: 'top' };
    const PE = { cutL: -0.6, cutR: 0.05, hot: 1.3, hotV: -1.15, strip: 0.85, wide: 1, ridge: 1, fore: 0.35, aRange: 3.6, aCap: 4.2, aRef: 0.45, aForm: 'top' };
    const cands = [];
    const modeAProbe = hlModeASurfaces(input, PA, mainBudget, s.minDistance || 0);
    const degenerate = hlDegenerate(input, modeAProbe, mainBudget);
    const add = (label, surfaces) => { if (surfaces.length >= 8) cands.push({ label, surfaces }); };
    if (!degenerate) {
      add('modeA-A', hlBuildCandidate(input, PA, 'modeA', mainBudget, ded, s.minDistance || 0));
      add('modeA-B', hlBuildCandidate(input, PB, 'modeA', mainBudget, ded, s.minDistance || 0));
      add('modeA-E', hlBuildCandidate(input, PE, 'modeA', mainBudget, ded, s.minDistance || 0));
      add('modeA-E2', hlBuildCandidate(input, PE2, 'modeA', mainBudget, ded, s.minDistance || 0));
      add('modeA-F', hlBuildCandidate(input, PF, 'modeA', mainBudget, ded, s.minDistance || 0));
    }
    add('custom-A', hlBuildCandidate(input, PA, 'custom', mainBudget, ded, 0));
    add('custom-B', hlBuildCandidate(input, PB, 'custom', mainBudget, ded, 0));
    const PC = Object.assign({}, PA, { fore: 0.18, wide: 0.85, hot: 1.25 });
    const PD = Object.assign({}, PA, { cutL: -1.75, cutR: -0.95, fore: 0.15, aAlpha: 1.6, aRef: 0.45, aCap: 3.0 });
    add('custom-D', hlBuildCandidate(input, PD, 'custom', mainBudget, ded, 0));
    add('custom-E', hlBuildCandidate(input, PE, 'custom', mainBudget, ded, 0));
    add('custom-E2', hlBuildCandidate(input, PE2, 'custom', mainBudget, ded, 0));
    add('custom-F', hlBuildCandidate(input, PF, 'custom', mainBudget, ded, 0));
    add('custom-C', hlBuildCandidate(input, PC, 'custom', mainBudget, ded, 0));
    if (!cands.length) add('fallback', hlFilter(input, ded));
    let best = cands[0], bestScore = -Infinity;
    const notes = ['hl-v6 degenerateModeA=' + degenerate];
    if (tools && tools.trace) {
      for (const c of cands) {
        let sc = -Infinity;
        try {
          const tr = tools.trace(c.surfaces, { rays: 2000000, spec: true });
          sc = hlProxy(tr, input);
          notes.push(c.label + ' proxy ' + sc.toFixed(2) + ' fails ' + (tr.spec ? tr.spec.n.fail : '?'));
        } catch (e) { notes.push(c.label + ' trace err'); }
        if (sc > bestScore) { bestScore = sc; best = c; }
      }
    }
    let surfaces = best.surfaces;
    if (surfaces.length > budget) surfaces = surfaces.slice(0, budget);
    if (tools.progress) tools.progress(1);
    return { surfaces, notes: notes.concat(['chosen ' + best.label + ' n=' + surfaces.length]) };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
