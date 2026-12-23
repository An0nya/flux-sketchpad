/* Flux headlamp bench: glm53cheap-lit-hl-v13's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm53cheap-lit-hl-v13--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — spec-aware faceted reflector for US low beam (FMVSS LB2V).
 *
 * A single-filament halogen bulb sits at source.pos firing +x (isotropic, with a black cap
 * ahead of the filament that blocks direct forward light). We build a faceted free-form
 * reflector of paraboloidal (collimating) facets: each facet collimates the filament light
 * into a beam whose angular width is the filament's own angular size as seen from the facet
 * (≈ filament_diameter / distance), the smallest image a single reflector can make — so the
 * cut-off is as sharp as the source allows. Facets are placed as far from the bulb as the
 * housing permits (farther = sharper image) and aimed so the filament's upper edge images
 * onto the cut-off line (edge anchoring): a facet's beam centre sits below the cut-off by
 * the filament's half-height in angle, putting the hard top of the filament image on the line.
 *
 * Aims come from a demand field built from the FMVSS LB2V test points: a hot spot under the
 * elbow, a wide spread below the cut-off, and a few dim facets above the cut-off for the
 * overhead-sign minimums. Catch cells (the source directions that carry flux and have room
 * for a facet) are tiled over the rear/side of the housing and matched to the aims so a facet
 * below the bulb lights the upper beam and one on the left lights the right (the crossover).
 *
 * The same code fits a round, rectangular or ovoid housing of any size, and a bulb anywhere
 * in it: envelope reach is found by marching along each catch direction.
 */
RF.Solvers.register({
  id: 'hl-spec', name: 'HL spec faceted reflector', version: '0.5', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 1.5 },
    { key: 'cutV', label: 'Cut-off vertical (deg)', type: 'number', min: -3, max: 1, step: 0.05, default: -0.4 },
    { key: 'hotH', label: 'Hot spot H (deg)', type: 'number', min: -5, max: 8, step: 0.1, default: 1.5 },
    { key: 'hotV', label: 'Hot spot V (deg)', type: 'number', min: -4, max: 0, step: 0.05, default: -1.3 },
    { key: 'edgeFactor', label: 'Edge-anchor factor', type: 'number', min: 0, max: 3, step: 0.1, default: 1.5 },
  ],
  solve(input, s, tools) {
    const V = RF.V, Geo = RF.Geo;
    const src = input.source, S = src.pos.slice(), env = input.envelope;
    const spec = input.spec, conv = (spec && spec.conv) || 'A';
    const refl = input.limits.reflectivity, budget = input.limits.maxFacets;
    const keep = Math.max(env.keepOut || 0, 1.5 * RF.Source.boundingRadius(src), s.minDistance || 0);
    const dirOf = (h, v) => RF.FarField.dirOf(h, v, conv);
    const cutV = s.cutV, hotH = s.hotH, hotV = s.hotV, edgeFactor = s.edgeFactor;
    // filament half-height (the radius, in z) — the edge that makes the cut-off
    const filR = (src.radius || 0.7);

    const fr = RF.Source.frame(src);
    const intensityToward = (d) => RF.Source.intensity(src, Math.acos(Math.max(-1, Math.min(1, V.dot(d, fr.a)))));

    const rmax = (d) => {
      let best = 0;
      for (let r = keep; r < 500; r += 0.2) {
        const p = [S[0] + r * d[0], S[1] + r * d[1], S[2] + r * d[2]];
        if (Geo.envInside(env, p, 0) && V.dist(p, S) >= keep * (1 - 1e-9)) best = r; else if (best > 0) break;
      }
      return best;
    };

    // ---- sample catch cells over the rear/side hemisphere ----
    const D2R = Math.PI / 180, R2D = 180 / Math.PI;
    const cells = [];
    const thMin = 80 * D2R, thMax = 168 * D2R;
    // tile the rear/side hemisphere with a grid whose cells are ~facet-sized surface patches,
    // so facets tile without overlap. Choose the grid resolution from the envelope's reach so
    // the patch size is roughly constant in mm across housings.
    const reach = rmax([0, -1, 0]) || rmax([-1, 0, 0]) || 50;   // a typical side/rear reach
    const patch = Math.max(10, Math.min(30, reach * 0.35));     // target facet size in mm
    const dph = patch / Math.max(reach, 8);                       // radians
    const dth = patch / Math.max(reach, 8);
    const NTH = Math.max(4, Math.round((thMax - thMin) / dth));
    const NPH = Math.max(8, Math.round(2 * Math.PI / dph));
    for (let i = 0; i < NTH; i++) {
      const th = thMin + (i + 0.5) / NTH * (thMax - thMin);
      for (let j = 0; j < NPH; j++) {
        const ph = (j + 0.5) / NPH * 2 * Math.PI;
        const d = [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
        const rm = rmax(d);
        if (rm < keep + 4) continue;
        const dthL = (thMax - thMin) / NTH, dphL = 2 * Math.PI / NPH;
        const omega = dphL * (Math.cos(th - dthL / 2) - Math.cos(th + dthL / 2));
        const flux = intensityToward(d) * omega;
        // local facet size: the surface patch extent at this cell
        const fSize = Math.min(patch, rm * Math.min(dthL, dphL) * 0.9);
        cells.push({ th, ph, d, rm, flux, fSize, key: cellKey(th, ph, d) });
      }
    }
    if (!cells.length) return { surfaces: [], intent: [], notes: ['no envelope room for facets'] };

    // pick the budget cells with the most flux (each catches more light → brighter beam)
    cells.sort((a, b) => b.flux - a.flux);
    const use = cells.slice(0, Math.min(budget, cells.length));

    // ---- demand field, expanded to `use.length` aims ----
    const demands = buildDemands(cutV, hotH, hotV);
    const aims = expandDemands(demands, use.length);

    // ---- match catch cells to aims by 2D key, pooled by sharpness ----
    // sharp (side) facets make the near-cut-off and hot spot (a sharp image); blurry (rear)
    // facets only serve the deep foreground (V well below the cut-off) where blur is harmless.
    // Near-cut-off aims (V > -1) MUST get sharp cells (a blurry facet there leaks above the line
    // and creates a sloped cut-off → inclination fail).
    const sharpRaw = use.filter((c) => c.th < 128 * D2R).sort((a, b) => b.key[1] - a.key[1]);  // high-Vkey (below) first
    const blurryRaw = use.filter((c) => c.th >= 128 * D2R);
    const mustSharp = aims.filter((a) => a.v > -1.0 && !a.sign);   // near-cut-off + hot spot
    const rest = aims.filter((a) => !(a.v > -1.0 && !a.sign));
    // assign mustSharp to sharp cells first
    const nMust = Math.min(mustSharp.length, sharpRaw.length);
    const mustSharpCells = sharpRaw.slice(0, nMust);
    const sharpLeft = sharpRaw.slice(nMust);
    // remaining aims split: V > -2.5 prefer sharp, else blurry
    const restSharp = rest.filter((a) => a.v > -2.5);
    const restBlurry = rest.filter((a) => a.v <= -2.5);
    let sharpCells = sharpLeft.slice(), blurryCells = blurryRaw.slice();
    let sharpAims = restSharp.slice(), blurryAims = restBlurry.slice();
    if (sharpCells.length < sharpAims.length) { const extra = blurryCells.splice(0, sharpAims.length - sharpCells.length); sharpCells = sharpCells.concat(extra); }
    if (blurryCells.length < blurryAims.length) { const extra = sharpCells.splice(0, blurryAims.length - blurryCells.length); blurryCells = blurryCells.concat(extra); }
    // sort each pool by 2D key for the crossover mapping
    mustSharpCells.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
    const mustSharpAims = mustSharp.slice(0, nMust).sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
    sharpCells.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
    blurryCells.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
    sharpAims.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
    blurryAims.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
    const use2 = mustSharpCells.concat(sharpCells).concat(blurryCells);
    const aimsSorted = mustSharpAims.concat(sharpAims).concat(blurryAims);

    const surfaces = [], intent = [];
    const T = RF.Engine.designFrame(input.target);
    const degPerMM = 1 / (T.half / 25);   // 1° on the target plane (25 m → half ≈ 25° span)
    for (let i = 0; i < use2.length; i++) {
      const c = use2[i], aim = aimsSorted[i];
      const R = Math.max(keep + 3, c.rm - 3);
      // first pass: place at the nominal aim to measure the image size, then edge-anchor.
      const a0 = dirOf(aim.h, aim.v);
      const P = [S[0] + R * c.d[0], S[1] + R * c.d[1], S[2] + R * c.d[2]];
      const sh = V.norm(V.sub(S, P));
      const n0 = V.norm(V.add(sh, a0));
      const size0 = aim.sign ? Math.min(c.fSize || 8, 7) : (c.fSize || (c.rm * 0.45));
      const poly0 = facetPolygon(P, n0, env, S, keep, V, Geo, size0);
      let vAim = aim.v;
      // edge anchor the main-beam facets (near or below the cut-off) using the tile model:
      // shift the aim down by the image's vertical half-height so the image TOP sits on the cut-off.
      if (!aim.sign && aim.v > cutV - 1.5 && aim.v <= cutV + 0.05 && poly0) {
        let ex = V.inPlane(n0, [0, 0, 1]); if (!ex || V.len(ex) < 1e-6) ex = V.inPlane(n0, [0, 1, 0]); ex = V.norm(ex);
        const ey = V.norm(V.cross(n0, ex));
        const apCov = RF.Solver.apertureCov({ kind: 'poly', pts3: poly0 }, P, ex, ey);
        const tm = RF.Solver.tileModel(T, src, { P, S0: S, Z: V.madd(P, a0, 1e9), flat: false, di: 1e9, apCov });
        if (tm.ok) {
          const imgHalfDeg = edgeFactor * Math.sqrt(Math.max(tm.cov[2], 0)) * degPerMM;
          vAim = aim.v - imgHalfDeg;
        }
      }
      const a = dirOf(aim.h, vAim);
      const n = V.norm(V.add(sh, a));
      const poly = facetPolygon(P, n, env, S, keep, V, Geo, size0);
      if (!poly) continue;
      const id = 'A' + surfaces.length;
      surfaces.push({
        type: 'facet', id, group: 'A', P, S0: S.slice(), Z: V.madd(P, a, 1e9), flat: false, di: 1e9,
        clip: { kind: 'poly', pts3: poly }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
        info: { h: aim.h, v: vAim },
      });
      intent.push({ facet: id, cells: [] });
    }
    return { surfaces, intent, needs: { bounces: 3 }, notes: ['placed ' + surfaces.length + ' paraboloid facets, cutV ' + cutV + ' edgeF ' + edgeFactor] };
  },
});

// catch-cell key: [horizontal, vertical]. +y (left side) → lights right (H>0); -y → left.
// Below the bulb (z<0) → near cut-off (high V); above (z>0) → low beam — but only SIDE facets
// (theta≈90°) are sharp enough for the near-cut-off, so rear facets (theta far from 90°) are
// weighted toward the deep beam (low V) by the sin(theta) sharpness factor.
function cellKey(th, ph, d) {
  const sharp = Math.sin(th);   // 1 at the side (theta=90°), →0 at the rear (theta→180°)
  return [d[1], -d[2] * (0.4 + 0.6 * sharp)];   // Hkey = y; Vkey = -z weighted by sharpness
}

function buildDemands(cutV, hotH, hotV) {
  const out = [];
  // hot spot + elbow (bright core, below cut-off)
  out.push({ h: hotH, v: hotV, w: 18 });
  out.push({ h: 2, v: -1.5, w: 12 });
  out.push({ h: 1.3, v: -0.6, w: 8 });
  out.push({ h: 0, v: -0.86, w: 6 });
  out.push({ h: 3, v: -1.3, w: 6 });
  out.push({ h: 4, v: -1.3, w: 5 });
  // near-cut-off band (just below the line)
  out.push({ h: 1, v: cutV - 0.05, w: 5 });
  out.push({ h: 2, v: cutV - 0.05, w: 5 });
  out.push({ h: 3, v: cutV - 0.05, w: 4 });
  out.push({ h: 0, v: cutV - 0.05, w: 4 });
  out.push({ h: -2, v: cutV - 0.05, w: 3 });
  // wide spread
  for (const [h, v, w] of [
    [0, -1, 3], [0, -2, 3], [0, -3, 2], [0, -4, 2],
    [5, -2, 3], [9, -2, 3], [12, -2, 2], [15, -2, 2],
    [-5, -2, 3], [-9, -2, 3], [-12, -2, 2], [-15, -2, 2],
    [9, -1, 2], [-9, -1, 2], [6, -1, 2], [-6, -1, 2],
    [4, -4, 2], [-4, -4, 2], [12, -4, 1.5], [-12, -4, 1.5],
    [20, -4, 1.5], [-20, -4, 1.5], [16, -3, 1.5], [-16, -3, 1.5],
    // left-side minimums (H 4L, H 8L, 0.86D 3.5L)
    [-4, 0, 2], [-8, 0, 2], [-3.5, -0.86, 2], [-9, -2, 2],
  ]) out.push({ h, v, w });
  // a few dim sign facets above the cut-off (very tiny weight + small size → just enough for the minimums)
  // Keep them away from H=-1.5..-3.5 (the inclination scan range) to avoid confusing the cut-off edge.
  for (const [h, v, w] of [
    [8, 4, 0.12], [-4, 2, 0.15],
    [2, 1.5, 0.15], [1, 0.5, 0.18], [3, 0.5, 0.18],
  ]) out.push({ h, v, w, sign: true });
  return out;
}

function expandDemands(demands, n) {
  const Wtot = demands.reduce((a, d) => a + d.w, 0);
  const counts = demands.map((d) => Math.max(d.sign ? 1 : 1, Math.round(n * d.w / Wtot)));
  let over = counts.reduce((a, b) => a + b, 0) - n;
  while (over > 0) { let mi = 0; for (let i = 1; i < counts.length; i++) if (counts[i] > counts[mi]) mi = i; if (counts[mi] <= 1) break; counts[mi]--; over--; }
  while (over < 0) { let mi = 0; for (let i = 1; i < demands.length; i++) if (demands[i].w > demands[mi].w) mi = i; counts[mi]++; over++; }
  const out = [];
  for (let i = 0; i < demands.length; i++) for (let k = 0; k < counts[i]; k++) {
    const d = demands[i];
    out.push({ h: d.h, v: d.v, sign: !!d.sign, key: demandKey(d.h, d.v) });
  }
  return out;
}
function demandKey(h, v) { return [h / 25, (v + 3) / 6]; }

function facetPolygon(P, n, env, S, keep, V, Geo, size0) {
  let ex = V.inPlane(n, [0, 0, 1]);
  if (!ex || V.len(ex) < 1e-6) ex = V.inPlane(n, [0, 1, 0]);
  ex = V.norm(ex);
  const ey = V.norm(V.cross(n, ex));
  let size = Math.min(35, Math.max(4, size0));
  for (let attempt = 0; attempt < 16; attempt++) {
    const hx = size * 0.5, hy = size * 0.5;
    const corners = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([x, y]) =>
      [P[0] + ex[0] * x + ey[0] * y, P[1] + ex[1] * x + ey[1] * y, P[2] + ex[2] * x + ey[2]*y]);
    if (corners.every((c) => Geo.envInside(env, c, 1e-9) && V.dist(c, S) >= keep * (1 - 1e-9))) return corners;
    size *= 0.82;
  }
  return null;
}

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
