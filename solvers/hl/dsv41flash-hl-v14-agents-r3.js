/* Flux headlamp bench: dsv41flash-hl-v14-agents-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-hl-v14-agents-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — low-beam headlamp solver for single-filament halogen bulbs.
 *
 * A faceted, freeform paraboloid bowl around the bulb, plus a few above-horizon
 * "sign" facets.  Facets tile the bulb's emission directions in equal solid angle,
 * so nearly all the light that can reach the housing is caught; each facet is an
 * ellipsoid/paraboloid patch that collimates its cell toward an assigned far-field
 * direction.  The direction assignment fills the FMVSS LB2V beam: a flat left
 * cut-off, a right-hand step, a bright down-road hotspot, and wide low fill.
 */
RF.Solvers.register({
  id: 'halogen-lowbeam-v1',
  name: 'Halogen low beam (faceted freeform bowl)',
  version: '1.0',
  modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'fill', label: 'Beam fill weight', type: 'range', min: 0.2, max: 2, step: 0.1, default: 1 },
  ],
  solve(input, settings, tools) {
    return design(input, settings, tools);
  },
});

function design(input, settings, tools) {
  const V = RF.V, Geo = RF.Geo;
  const D2R = Math.PI / 180;
  const src = input.source, S = src.pos.slice();
  const env = input.envelope, refl = input.limits.reflectivity;
  const NMAX = Math.max(8, Math.min(2000, input.limits.maxFacets | 0));
  const keep = Math.max(env.keepOut || 0, (settings && settings.minDistance) || 0);
  const envp = (x, tol) => Geo.envInside(env, x, tol || 0);
  const distInside = (p) => { // distance from S to the envelope boundary along p
    let t = 0, step = 1;
    while (step > 1e-4) {
      if (envp([S[0] + p[0] * (t + step), S[1] + p[1] * (t + step), S[2] + p[2] * (t + step)], 0)) t += step;
      else step *= 0.5;
    }
    return t;
  };
  const dirOf = (th, ph) => [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];

  // ---- vertex distance f: back of the housing, but keep the bowl out of the keep-out sphere
  const back = distInside([-1, 0, 0]);
  let f = Math.max(keep * 1.15, Math.min(back, 1e9));
  if (!(f > 0)) f = 10;
  // H11: 22; H7: 37.5.  Shortening f widens the captured cone; try the range and keep the widest
  // bowl that still reaches the front without leaving the envelope.
  // The rim: walk forward from the back until the paraboloid leaves the envelope.  A large f keeps
  // every facet away from the bulb (a facet close to the 4.5 mm filament images it very broadly).
  const thetaOf = (fv) => {
    let last = Math.PI - 1e-6;
    for (let th = Math.PI - 2 * D2R; th > 4 * D2R; th -= 1 * D2R) {
      const r = 2 * fv / (1 - Math.cos(th));
      const p = [r * Math.cos(th), r * Math.sin(th), 0];
      if (!envp(p, -1e-4)) break;
      last = th;
    }
    return last;
  };
  f = Math.max(keep * 1.15, Math.min(back, 1e9));
  const thetaMax = Math.min(thetaOf(f), Math.PI - 1e-3);
  const cosMax = Math.cos(thetaMax);

  // ---- equal-solid-angle cells over the capture cone
  const n = NMAX;
  const nR = Math.max(2, Math.min(n, Math.round(Math.sqrt(n * (1 - cosMax) / 2))));
  const dcos = (cosMax + 1) / nR;
  const ringTh = [];
  for (let i = 0; i < nR; i++) ringTh.push(Math.acos(cosMax - (i + 0.5) * dcos));
  let counts = ringTh.map((th) => Math.max(1, Math.round(6 * Math.sin(th))));
  let tot = counts.reduce((a, b) => a + b, 0);
  while (tot > n) {
    let bi = 0, bv = -1;
    for (let i = 0; i < nR; i++) if (counts[i] > 1) { const sg = Math.sin(ringTh[i]) / counts[i]; if (sg > bv) { bv = sg; bi = i; } }
    if (counts[bi] <= 1) break; counts[bi]--; tot--;
  }
  while (tot < n) { let bi = 0, bv = -1; for (let i = 0; i < nR; i++) { const sg = Math.sin(ringTh[i]) / (counts[i] + 1); if (sg > bv) { bv = sg; bi = i; } } counts[bi]++; tot++; }
  const cells = [];
  for (let i = 0; i < nR; i++) {
    const c0 = cosMax - i * dcos, c1 = cosMax - (i + 1) * dcos;
    const th0 = Math.acos(c0), th1 = Math.acos(c1), tc = Math.acos((c0 + c1) / 2);
    for (let j = 0; j < counts[i]; j++) {
      const p1 = (j + 1) / counts[i] * 2 * Math.PI;
      cells.push({ th0, th1, p0: j / counts[i] * 2 * Math.PI, p1, tc, pc: (j + 0.5) / counts[i] * 2 * Math.PI, w: (c0 - c1) * 2 * Math.PI / counts[i] });
    }
  }
  cells.sort((a, b) => a.tc - b.tc || a.p0 - b.p0);   // narrowest (largest r) first

  // ---- beam targets.
  // Side facets (small |sin phi|) image the axial filament into a narrow horizontal band: they make
  // the cut-off and the hot spot.  Top/bottom facets image it into a vertical streak and are used
  // for the wide low fill (V < -2), where the streak is an asset, never at the cut-off.
  const fill = settings && settings.fill !== undefined ? settings.fill : 1;
  const TF = [], TH = [], TS = [];
  const addF = (h, v, w) => TF.push({ h, v, w });
  const addH = (h, v, w) => TH.push({ h, v, w });
  const addS = (h, v, w) => TS.push({ h, v, w });
  const TOPH = [-18, -13, -9, -5, -3.5, -2.5, -1.5, 0, 1, 2, 4, 7, 11, 16];
  const TW = { '-3.5': 1, '-2.5': 3, '-1.5': 2, '0': 1.5, '1': 2, '2': 1.5, '-3.5': 2 };
  const TV = { '-3.5': -1.4, '-2.5': -1.4, '-1.5': -1.4 };
  for (const h of TOPH) addF(h, TV[h] || -1.4, TW[h] || 1);
  const HOT = [[-15, -2.3], [-10, -2.2], [-9, -2.4], [-5, -2.6], [-2, -2.4], [0, -2.2], [2, -2.2], [4, -2.2],
               [9, -2.2], [15, -2.3], [2, -2.8], [4, -2.8], [6, -2.4], [-2, -2.9], [-9, -3.2], [9, -3.2]];
  for (const [h, v] of HOT) addH(h, v, 1);
  for (let h = -20; h <= 20; h += 2.5) addS(h, -3.2, 1.0 * fill);
  for (let h = -19; h <= 19; h += 3) addS(h, -4.0, 1.0 * fill);
  for (let h = -16; h <= 16; h += 4) addS(h, -4.9, 0.7 * fill);
  const SIGNS = [
    { h: -8, v: 4, shrink: 0.20 }, { h: 8, v: 4, shrink: 0.20 },
    { h: -4, v: 2.2, shrink: 0.50 }, { h: 2, v: 1.7, shrink: 0.56 },
  ];

  const nSign = SIGNS.length;
  const flat = [], steep = [];
  for (const c of cells) (Math.abs(Math.sin(c.pc)) < 0.45 ? flat : steep).push(c);
  flat.sort((a, b) => Math.abs(Math.sin(a.pc)) - Math.abs(Math.sin(b.pc)) || a.tc - b.tc);
  steep.sort((a, b) => a.tc - b.tc || a.p0 - b.p0);
  // signs: clean but not the very sharpest (a tiny beam is too dim / too easily missed)
  const clean = flat.filter((c) => Math.abs(Math.sin(c.pc)) < 0.30);
  const signCells = [];
  for (let i = 0; i < nSign; i++) signCells.push(clean[Math.min(clean.length - 1, Math.round((0.30 + 0.13 * i) * (clean.length - 1)))]);
  const skip = new Set(signCells);
  const rest = flat.filter((c) => !skip.has(c));
  rest.sort((a, b) => a.tc - b.tc || Math.abs(Math.sin(a.pc)) - Math.abs(Math.sin(b.pc)));
  const nCut = Math.max(1, Math.round(rest.length * 0.65));
  const cutCells = rest.slice(0, nCut), hotCells = rest.slice(nCut);

  function slotList(T, n) {
    const totW = T.reduce((s, t) => s + t.w, 0);
    const q = T.map((t) => t.w / totW * n);
    const cnt = q.map((x) => Math.floor(x));
    let left = n - cnt.reduce((a, b) => a + b, 0);
    const rema = q.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let k = 0; left > 0; k++, left--) cnt[rema[k % rema.length][1]]++;
    const out = [];
    for (let i = 0; i < T.length; i++) for (let k = 0; k < cnt[i]; k++) out.push(i);
    return out;
  }
  const slotsF = slotList(TF, cutCells.length), slotsH = slotList(TH, hotCells.length), slotsS = slotList(TS, steep.length);

  const surfaces = [];
  let id = 0;
  const Laim = 1e6;
  function makeFacet(c, t, shrinkMax) {
    const d0 = dirOf(c.tc, c.pc);
    const r = 2 * f / (1 - Math.cos(c.tc));
    const P = [S[0] + d0[0] * r, S[1] + d0[1] * r, S[2] + d0[2] * r];
    if (!envp(P, -1e-4) || V.dist(P, S) < keep * 0.999) return null;
    const dA = RF.FarField.dirOf(t.h, t.v, 'A');
    const Z = [P[0] + dA[0] * Laim, P[1] + dA[1] * Laim, P[2] + dA[2] * Laim];
    const fq = Geo.facetQuadric(P, S, Z, 1e300);
    for (let shrink = shrinkMax; shrink >= 0.05; shrink *= 0.97) {
      const corners = [[c.th0, c.p0], [c.th1, c.p0], [c.th1, c.p1], [c.th0, c.p1]].map(([th, ph]) => {
        const d = dirOf(th, ph), dd = [d0[0] + (d[0] - d0[0]) * shrink, d0[1] + (d[1] - d0[1]) * shrink, d0[2] + (d[2] - d0[2]) * shrink];
        return RF.V.norm(dd);
      });
      const q3 = corners.map((d) => {
        const roots = Geo.quadricRay(fq.A, fq.b, P, S, d).filter((x) => x > 0);
        if (!roots.length) return null;
        const t0 = roots.reduce((m, x) => Math.abs(x - r) < Math.abs(m - r) ? x : m, Infinity);
        return [S[0] + d[0] * t0, S[1] + d[1] * t0, S[2] + d[2] * t0];
      });
      if (q3.every((p) => p && envp(p, -1e-4) && V.dist(p, S) >= keep * 0.999))
        return { type: 'facet', id: 'F' + (id++), P: P.slice(), S0: S.slice(), Z, flat: false, di: 1e300, clip: { kind: 'poly', pts3: q3 }, optics: { interaction: 'reflect', reflectivity: refl } };
    }
    return null;
  }
  const push = (c, t, sh) => { const s = makeFacet(c, t, sh); if (s) surfaces.push(s); return !!s; };
  const TSH = { '-3.5': 0.35 };
  // Assign each target the next cell that actually builds: in a tighter housing many rim cells are
  // rejected, and a fixed pairing would silently drop whole targets (signs, cut-off row).
  function assign(cells, slots, T, shrinkOf) {
    let cur = 0;
    for (const si of slots) {
      let made = false;
      while (cur < cells.length) { const c = cells[cur++]; if (push(c, T[si], shrinkOf(T[si]))) { made = true; break; } }
      if (!made) return;
    }
  }
  assign(cutCells, slotsF, TF, (t) => TSH[String(t.h)] || 1);
  assign(hotCells, slotsH, TH, () => 1);
  assign(steep, slotsS, TS, () => 1);
  // signs may fall back to another clean cell if their preferred one does not fit
  let sc = 0;
  for (let i = 0; i < nSign; i++) {
    if (push(signCells[i], SIGNS[i], SIGNS[i].shrink)) continue;
    for (let tries = 0; tries < clean.length; tries++) {
      const c = clean[sc++ % clean.length];
      if (signCells.indexOf(c) >= 0) continue;
      if (push(c, SIGNS[i], SIGNS[i].shrink)) break;
    }
  }
  return { surfaces, notes: ['f=' + f.toFixed(1) + ' thMax=' + (thetaMax * 180 / Math.PI).toFixed(1) + ' facets=' + surfaces.length] };
}

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
