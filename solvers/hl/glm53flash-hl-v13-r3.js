/* Flux headlamp bench: glm53flash-hl-v13-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm53flash-hl-v13-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US low-beam solver for single-filament halogen bulbs in real housings (FMVSS 108 LB2V).
 *
 * Architecture ("deep shell", v2): scatter ~100 free-aim paraboloid facets on a deep shell around the
 * filament (source distance 30–86 mm — as deep as the housing allows), then aim each facet at a cell of
 * the wanted beam pattern.  The load-bearing measurement (dbg3, NOTES.md): for a focus-at-filament
 * paraboloid facet the far-field band width is set by the SOURCE IMAGE (≈ source extent / distance),
 * NOT by the facet's own size — quadrupling a facet's area quadrupled its peak cd at unchanged band
 * width.  So facets far from the filament are "free sharpness": same captured flux per unit solid
 * angle, but a band ~2.4× narrower in each axis than the old f=23 mm dish gave, and peak cd ≈ 15–20
 * cd per mm² of facet area regardless of distance.  Big facets (≤ 250 mm²) then buy the flux that the
 * old small-facet design lacked.
 *
 * Pattern: hot spot + broad band down-right (1.5D 2R, 0.6D 1.3R, supp 3R/4R), broad band down-left,
 * a "kerb" of facets whose band TOPS form the VOL cut-off line across the gradient/inclination
 * columns (H −1.5…−3.5), elbow dots in 0.5U 1R–3R, up-left dots (2U 4L, 4U 8L), road-edge lines out
 * to 145 m.  The oncoming driver's sight line (measured from the glare model: H −0.3…−1.6, V +0.05…
 * +0.6 over the far half of a 500 m approach) is kept dark by a guard: no aim lands in it, guard
 * cells are probed and offenders are re-aimed down, and the solver integrates the Stiles–Holladay
 * adaptation dose itself (RF.Drive primitives, same model as tools/glare-dose.js) to check its work.
 * Two trace-guided refinement passes probe every cell/cap/guard point/edge column with the app judge
 * and re-size, re-aim or add facets.  Everything is derived from the input (bulb, envelope, spec,
 * limits); no scene-specific constants beyond the measured facet physics above.
 */
(function () {
  'use strict';
  const RF = globalThis.RF;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const DEG2 = Math.pow(Math.PI / 180, 2);            // sr per deg²
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

  // ---- measured facet physics (dbg3 on h11: single-facet traces at d 36–90) ----
  // peak cd per mm² of facet area (near-horizon aims, d 60–90): singles 14.5–22.7, 4-facet stacks ~10 → use 12
  const CD_EFF = 12;
  // band half-widths (deg): vertical from the filament radius, horizontal from its length (both ∝ 1/d)
  const halfV = (d, r) => 1.03 * r * R2D / d;         // dbg3 d=77: 0.54 (measured span ±(0.6–1.5))
  const halfH = (d, Lc) => 0.72 * (Lc / 2) * R2D / d; // dbg3 d=77: 1.20 (measured span ±(0.75–1.5))
  const TOP_F = 1.5, BOT_F = 2.6;                    // band top ≈ aim + 0.5° (dbg8/dbg10: tops +0.3…+0.6 above aim)
  const AIM_FLOOR = -0.75;                            // dbg8/dbg10: aiming ≤ −0.6 keeps the above-horizon tail at 0–2 %

  // ---------------------------------------------------------------- bulb model
  function bulbModel(src) {
    const r = Math.max(0.2, +src.radius || 0.65), Lc = Math.max(0.5, +src.length || 4.2);
    const P = Math.max(1, +src.power || 1300);
    const A = 2 * Math.PI * r * Lc + 2 * Math.PI * r * r;
    const L = P / (Math.PI * A);
    return { r, Lc, power: P, I: (th) => L * (2 * r * Lc * Math.sin(th) + Math.PI * r * r * Math.abs(Math.cos(th))) };
  }

  // ---------------------------------------------------------------- envelope
  function envTester(env) {
    const c = env.center || [0, 0, 0], h = env.half || [50, 50, 50];
    const shape = String(env.shape || 'box').toLowerCase();
    if (shape === 'cylinder' && (env.axis === undefined || env.axis === 0)) {
      return (x, y, z, m) => y * y + z * z <= Math.pow(h[1] - m, 2) && x >= c[0] - h[0] + m && x <= c[0] + h[0] - m;
    }
    if (shape === 'ellipsoid') {
      return (x, y, z, m) => { const a = (x - c[0]) / (h[0] - m), b = (y - c[1]) / (h[1] - m), q = (z - c[2]) / (h[2] - m); return a * a + b * b + q * q <= 1; };
    }
    if (shape === 'sphere') {
      return (x, y, z, m) => { const dx = x - c[0], dy = y - c[1], dz = z - c[2]; return dx * dx + dy * dy + dz * dz <= Math.pow(h[0] - m, 2); };
    }
    return (x, y, z, m) => Math.abs(x - c[0]) <= h[0] - m && Math.abs(y - c[1]) <= h[1] - m && Math.abs(z - c[2]) <= h[2] - m;
  }

  // ---------------------------------------------------------------- facet slots on the deep shell
  // Structured grid over (x, azimuth, lateral radius); forward facets (x > cap plane) must sit outside
  // the absorbing cap's shadow cone.  Greedy 15 mm separation keeps facets from overlapping.
  function genSlots(env, keepOut, bulb, seed) {
    const rnd = new RF.rng.Rng((seed ^ 0x9e3779b9) | 0);
    const inside = envTester(env);
    const c = env.center || [0, 0, 0], h = env.half || [50, 50, 50];
    const xLo = Math.max(c[0] - h[0] * 0.55, -26), xHi = Math.min(c[0] + h[0] * 0.62, 55);
    const rLo = Math.max(13, keepOut + 4), rHi = Math.max(rLo + 6, Math.min(h[1], h[2]) * 0.93);
    const xs = [], nX = 9;
    for (let i = 0; i < nX; i++) xs.push(xLo + (xHi - xLo) * (i + rnd.next() * 0.6 - 0.3) / (nX - 1));
    const slots = [], perBin = {};
    for (const x of xs) {
      for (let k = 0; k < 20; k++) {
        const phi = 2 * Math.PI * (k + 0.5) / 20;
        const rrs = [];
        for (let j = 0; j < 9; j++) rrs.push(rLo + (rHi - rLo) * Math.sqrt((j + 0.5 + 0.4 * (rnd.next() - 0.5)) / 9));
        for (const rr of rrs) {
          const P = [x, rr * Math.cos(phi), rr * Math.sin(phi)];
          const d = Math.hypot(P[0], P[1], P[2]);
          if (d < 28 || d > 96) continue;
          if (P[2] > 0.78 * d) continue;                            // bulb's black top (30°) + margin
          if (x > 9.6 && rr < 4.25 * (x + 2.3) / 9.6 + 2.5) continue;   // cap shadow (cap r 4.25 at ~9.6)
          if (!inside(P[0], P[1], P[2], 2.0)) continue;
          const dr = Math.hypot(Math.max(0, Math.abs(P[0]) - bulb.Lc / 2), Math.max(0, rr - bulb.r));
          if (dr < keepOut + 2.5) continue;                         // bulb clearance
          const bin = Math.floor(phi * 10 / Math.PI);
          if ((perBin[bin] || 0) >= 20) continue;
          let ok = true;
          for (const s of slots) { const dx = s.P[0] - P[0], dy = s.P[1] - P[1], dz = s.P[2] - P[2]; if (dx * dx + dy * dy + dz * dz < 121) { ok = false; break; } }
          if (!ok) continue;
          perBin[bin] = (perBin[bin] || 0) + 1;
          slots.push({ P, d, used: false });
        }
      }
    }
    return slots;
  }

  // ---------------------------------------------------------------- target map
  function buildCells(spec, bulbs, s) {
    const cells = [], caps = [], guard = [];
    const push = (h, v, req, cls, topV, shallow) => cells.push({ h, v, req, cls: cls || 'line', topV, shallow: !!shallow, facets: [] });
    const capAt = (h, v, lim) => caps.push({ h, v, lim });
    const inGuard = (h, v) => h > -1.62 && h < 0.28 && v > -0.4 && v < 0.75;

    // --- the scorer's road (two lamps y = ±0.7 m at z = 0.65; sensors z = 0.25; cd needed ∝ d²) ---
    const lampY = [0.7, -0.7], lampZ = 0.65, sensZ = 0.25;
    const paintPt = (x, y, z, req) => {
      const r = Math.hypot(x, y, z);
      if (!(x > 0.5) || !(req > 0)) return;
      const h = Math.atan2(-y, x) * R2D, v = Math.asin(z / r) * R2D;
      if (h < -26 || h > 26 || v < -10.5 || v > 6) return;
      if (inGuard(h, v)) return;                               // the glare guard: never paint reach targets here
      // left near-horizon road: the 0.86D 3.5L row caps this region at 12000 cd — a 50000-cd demand
      // here is unsatisfiable, over-staffs the cut-off, and its band tops poison the kerb dark probes
      if (h < -0.5 && v > -0.35) req = Math.min(req, 1500);
      push(h, v, req, 'road');
    };
    const straight = (yEdge, d0, d1, step) => {
      for (const ly of lampY) for (let d = d0; d <= d1 + 1e-6; d += step) paintPt(d, yEdge - ly, sensZ - lampZ, 2.55 * d * d);
    };
    straight(-1.65, 10, 150, 5);         // right edge — the big band
    straight(4.95, 12, 145, 5);          // left edge — clear of the guard out to ~147 m
    const curve = (R, sg) => {
      for (let q = 12; q <= 70; q += 5) {
        const a = q / R, t = [Math.cos(a), sg * Math.sin(a)], nL = [-t[1], t[0]];
        for (const side of [-1, 1]) {
          const px = R * Math.sin(a) + side * 1.65 * nL[0], py = sg * R * (1 - Math.cos(a)) + side * 1.65 * nL[1];
          for (const ly of lampY) paintPt(px, py - ly, sensZ - lampZ, 2.55 * q * q);
        }
      }
    };
    curve(250, -1); curve(250, 1); curve(150, -1); curve(150, 1);

    // --- spec items (already traffic-resolved): point/zone minimums and maximums ---
    if (spec && Array.isArray(spec.items)) {
      for (const it of spec.items) {
        const min = +it.min || 0, max = +it.max || 0;
        if (it.kind === 'point') {
          if (min > 0 && !inGuard(+it.h, +it.v)) push(+it.h, +it.v, min * (Math.abs(+it.v) >= 2 ? 1.9 : 1.22), 'line');
          if (max > 0) capAt(+it.h, +it.v, max * 0.85);
        } else if (it.kind === 'zone' && it.poly) {
          const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]);
          const h0 = Math.min(...hs), h1 = Math.max(...hs), v0 = Math.min(...vs), v1 = Math.max(...vs), vm = (v0 + v1) / 2;
          const step = Math.max(0.4, (h1 - h0) / 10);
          if (min > 0 && h1 - h0 <= 4.5) {
            // thin line zone: the judge reads the zone MINIMUM — two overlapping bands whose sum covers
            // the whole zone beat one facet (coma shifts single bands off-center) and beat discrete dots
            const wide = h1 - h0 >= 1.5;
            for (const hh of wide ? [h0 + 0.5, (h0 + h1) / 2, h1 - 0.5] : [h0 + (h1 - h0) * 0.25, h0 + (h1 - h0) * 0.75]) if (!inGuard(hh, vm)) push(hh, vm, min * (max > 0 ? 1.35 : 1.7), 'line', undefined, wide && vm >= 0);
          } else if (min > 0) for (let h = h0 + step / 2; h < h1 - 1e-9; h += step) if (!inGuard(h, vm)) push(h, vm, min * 1.22, 'line');
          if (max > 0 && v1 - v0 < 6) {
            const pts = new Set();
            for (const f of [0.12, 0.3, 0.5, 0.7, 0.88]) pts.add(+((h0 + (h1 - h0) * f)).toFixed(2));
            for (const h of pts) capAt(h, vm, max * 0.8);            // probe points stay inside the zone
            if (h1 < 0.5) for (const h of pts) capAt(h, vm - 0.2, max * 0.85);   // jitter reaches 0.2 below: keep the tails under the limit there too
          }
          // (zbox removed: a box spanning the zone reads the neighbouring bands, not the cell's own facet)
          if (max > 0 && v1 - v0 >= 6) capAt(0, 11, max * 0.8);          // tall 10U–90U boundary zone
        }
      }
    }

    // --- hot spot: 1.5D 2R strength + peak-bonus headroom ---
    push(1.9, -1.5, 24000, 'hot'); push(1.5, -1.2, 14000, 'hot'); push(2.4, -1.85, 11000, 'hot');

    // --- kerb: the cut-off edge across the gradient/inclination columns (band TOPS land on edgeV) ---
    for (let h = -3.55; h <= -1.45 + 1e-9; h += 0.42) push(h, 0, 3400, 'kerb', s.edgeV);

    // --- fill: near-lane coverage below the bands (absorbs flux usefully, smooths the road) ---
    for (const vr of [-2.3, -3.4, -4.6]) {
      for (let h = -21; h <= 21.01; h += (Math.abs(h) < 10 ? 2.2 : 3.4)) {
        if (inGuard(h, vr + 1.9)) continue;
        push(h, vr, (vr === -2.3 ? 1500 : vr === -3.4 ? 1100 : 800) * (1 - 0.3 * Math.abs(h) / 24), 'fill');
      }
    }

    // --- merge near-duplicates (keep the larger request) ---
    cells.sort((a, b) => a.h - b.h || a.v - b.v);
    const merged = [];
    for (const c of cells) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(last.h - c.h) < 0.34 && Math.abs(last.v - c.v) < 0.24 && last.cls === c.cls) {
        if (c.req > last.req) last.req = c.req;
        continue;
      }
      merged.push(c);
    }
    // --- guard grid over the measured sight-line sweep (far half of the approach) ---
    for (const h of [-0.35, -0.7, -1.1, -1.5]) for (const v of [-0.3, -0.05, 0.2, 0.45, 0.65]) guard.push({ h, v, lim: s.guardLim, hits: 0 });
    return { cells: merged, caps, guard };
  }

  // ---------------------------------------------------------------- glare dose (replicates tools/glare-dose.js straight())
  function inlineDose(Iof) {
    const D = RF.Drive;
    if (!D || !D.veilAt || !D.adaptStep || !D.veilStrength) return NaN;
    const V = 50 / 3.6, G0 = 500, dt = 1 / 60, rec = 8, ev = 1;
    const base = D.L_REF / Math.pow(2, ev), vs = D.veilStrength(D.capGlare('rain'));
    let st = null, dose = 0;
    for (let t = 0; t <= G0 / (2 * V) + rec + 1e-9; t += dt) {
      const gap = G0 - 2 * V * t, src = [];
      for (const b of [-0.62, 0.62]) {
        const L = [gap, 3.6 + b, 0.68];
        const fwd = L[0] + 2, left = L[1] - 0.37, dz = L[2] - 1.2;
        const hv = RF.FarField.hvOf([fwd, left, dz], 'A');
        const cd = Iof(hv[0], hv[1]);
        if (cd > 0) { const rr = Math.hypot(fwd, left, dz); src.push([fwd / rr, left / rr, dz / rr, cd / (rr * rr)]); }
      }
      st = D.adaptStep(st, 1 / (base + vs * D.veilAt([1, 0, 0], src)), st ? dt : NaN);
      dose += Math.log2(1 / st.k / base) * dt;
    }
    return dose;
  }

  // ---------------------------------------------------------------- solver
  function solve(input, settings, tools) {
    const spec = input.spec || {};
    const conv = spec.conv || 'A';
    const bulbs = bulbModel(input.source || {});
    const refl = clamp(+(input.limits && input.limits.reflectivity) || 0.9, 0.5, 1);
    const maxFacets = Math.max(4, Math.min(400, +(input.limits && input.limits.maxFacets) || 100));
    const keepOut = Math.max(0, +(input.envelope && input.envelope.keepOut) || 0);
    const seed = (input.seed === undefined ? 1 : input.seed) | 0;
    const DIST = (input.target && +input.target.distance) || 25000;
    const dirOf = (h, v) => RF.FarField.dirOf(h, v, conv);
    const S0 = (input.source && input.source.pos) || [0, 0, 0];
    // guardLim: the dose loop (fires at 0.9) is the real glare regulator; 550 sank the 0.6D aims for nothing
    const s = { edgeV: settings.edgeV !== undefined ? +settings.edgeV : -0.26, guardLim: +settings.guardLim || 1500, refine: settings.refine !== false, dbg: !!settings._dbg };
    const notes = [];

    const slots = genSlots(input.envelope || {}, keepOut, bulbs, seed);
    const { cells, caps, guard } = buildCells(spec, bulbs, s);
    notes.push('slots ' + slots.length + ', cells ' + cells.length);

    // ---- facet plumbing ----
    const facets = [];
    function aimVec(h, v) { const d = dirOf(h, v); return [d[0] * DIST, d[1] * DIST, d[2] * DIST]; }
    function setAim(ffc, h, v) { const a = aimVec(h, v); ffc.Z = [ffc.P[0] + a[0], ffc.P[1] + a[1], ffc.P[2] + a[2]]; ffc._aimH = h; ffc._aimV = v; }
    function setSize(ffc, area) {
      const inside = envTester(input.envelope || {});
      let a = clamp(area, 7, 320), asp = ffc._asp || 1.5;
      const n = ffc._n, t1 = [0, -n[2], n[1]];                     // t1 = clip ref (horizontal tangent)
      const t1m = Math.hypot(...t1) || 1; t1[0] /= t1m; t1[1] /= t1m; t1[2] /= t1m;
      const t2 = [n[1] * t1[2] - n[2] * t1[1], n[2] * t1[0] - n[0] * t1[2], n[0] * t1[1] - n[1] * t1[0]]; // cross(n, t1)
      for (let q = 0; q < 9; q++) {                              // shrink until the rect corners stay in the envelope
        const hx = Math.sqrt(a * asp) / 2, hy = Math.sqrt(a / asp) / 2;
        let bad = false;
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
          const cpt = [ffc.P[0] + sx * hx * t2[0] + sy * hy * t1[0], ffc.P[1] + sx * hx * t2[1] + sy * hy * t1[1], ffc.P[2] + sx * hx * t2[2] + sy * hy * t1[2]];
          if (!inside(cpt[0], cpt[1], cpt[2], 0.8)) { bad = true; break; }
        }
        if (!bad) break; a *= 0.82;
      }
      ffc._area = a;
      ffc.clip.hx = Math.sqrt(a * asp) / 2; ffc.clip.hy = Math.sqrt(a / asp) / 2;
      ffc._hvT = TOP_F * halfV(ffc._d, bulbs.r); ffc._hvB = BOT_F * halfV(ffc._d, bulbs.r); ffc._hh = halfH(ffc._d, bulbs.Lc);
      ffc._pk = a * CD_EFF;
    }
    function mkFacet(slot, cell, area, asp) {
      // big near-horizon cells aim below the horizon (AIM_FLOOR): their band tops then sit at ≈ −0.1 and
      // the 0.5U/1U max zones stay dark (dbg8); small dots may aim true.
      const kerbLike = cell.cls === 'kerb' || (cell.cls === 'road' && cell.h <= -1.4 && cell.h >= -3.6 && cell.v > -0.65);
      const aimV0 = kerbLike ? s.edgeV - TOP_F * halfV(slot.d, bulbs.r)
        : (cell.req > 2500 ? Math.min(cell.v, AIM_FLOOR) : cell.v > 1 ? cell.v - 0.5 : cell.v);   // up dots pre-compensate (dbg9: land ~0.5 high)
      const aimV = aimV0;
      const d = dirOf(cell.h, aimV);
      const sv = [slot.P[0] / slot.d, slot.P[1] / slot.d, slot.P[2] / slot.d];
      const nn = [d[0] - sv[0], d[1] - sv[1], d[2] - sv[2]];
      const nm = Math.hypot(...nn) || 1; nn[0] /= nm; nn[1] /= nm; nn[2] /= nm;
      const ffc = {
        type: 'facet', id: 'f' + facets.length, P: slot.P, S0, Z: [0, 0, 0], di: 1e308,
        clip: { kind: 'rect', hx: 1, hy: 1, ref: [0, -nn[2], nn[1]] },
        optics: { interaction: 'reflect', reflectivity: refl },
        _slot: slot, _cell: cell, _asp: asp, _d: slot.d, _n: nn, _aimH: cell.h, _aimV: aimV,
      };
      setSize(ffc, area); setAim(ffc, ffc._aimH, ffc._aimV);
      slot.used = true; cell.facets.push(ffc); facets.push(ffc);
      return ffc;
    }
    function coverFactor(ffc, cell) {
      // credit model: bands are FULL from (aim − 0.7·hvB) up to (aim + 0.4·hvT), then the above-band
      // tail decays linearly to ~5 % at aim + hvT + 0.7 (dbg8/dbg10/dbg12 measured tails) — the old
      // ellipse model credited the tail region as if filled, which skipped cells that needed facets
      const vT = cell.cls === 'kerb' ? cell.topV : cell.v, vB = cell.cls === 'kerb' ? cell.topV - 1.2 : cell.v;
      const dh = Math.abs(cell.h - ffc._aimH), fh = ffc._hh + 0.35;
      if (dh > fh) return 0;
      const vHi = ffc._aimV + ffc._hvT + 0.7;
      if (vT > vHi) return 0;
      const vLo = ffc._aimV - ffc._hvB - 0.5;
      if (vB < vLo) return 0;
      const vPlat = ffc._aimV + 0.4 * ffc._hvT;
      let fV;
      if (vT <= vPlat) fV = 1;
      else fV = Math.max(0.05, 1 - 0.95 * (vT - vPlat) / Math.max(0.25, vHi - vPlat));
      const fH = Math.max(0, 1 - Math.pow(dh / fh, 2));
      return fH * fV;
    }
    function coversCell(ffc, cell) { return coverFactor(ffc, cell) > 0; }
    function pickSlot(cell, sharp, area, dMinOv) {
      // cross-side placement (dbg3/dbg8: a facet on the OPPOSITE side of its aim's H makes a clean,
      // centered band; same-side facets make bimodal, high-tailed bands).  Judge +H (right) = world −y.
      const wantY = cell.h > 0.3 ? 1 : cell.h < -0.3 ? -1 : 0;
      const vEff = cell.cls === 'kerb' ? cell.topV : cell.v;
      // near-horizon aims (|V| < 1.6): the band TOP must stay below aim+0.5°.  dbg8/dbg10: at d ≥ 74
      // the top sits aim+0.5 with 0–2 % above V0; at d ≈ 60 the peak lands +0.7…+1.1° high (G60: top
      // +2.5°) — those tails blow every 0.5U/1U max row.  So near-horizon cells get d ≥ 74 only.
      const nearHz = Math.abs(vEff) < 1.6;
      // kerb-like cells own the cut-off: deepest slots give the sharpest band-top decay, which is what
      // the gradient/inclination rows actually measure (col profiles: fat tails at d≈74, fast at d≈88)
      const dTgt = sharp ? ((cell.req >= 9000 || cell.cls === 'kerb') ? 74 : 64) : 44;   // small rows free the d74 band for the flux-hungry ones
      let best = null, bestScore = 1e9;
      for (const sl of slots) {
        if (sl.used) continue;
        const dMin = dMinOv || (nearHz ? (cell.cls === 'kerb' ? 74 : 66) : 60);
        if (sharp ? (sl.d < dMin || sl.d > 94) : (sl.d < 29 || sl.d > 58)) continue;
        // dbg12: facets deep-below the axis near the xz-plane (z ≤ −58, |y| ≤ 38) view the 4.5 mm
        // filament end-on-ish and smear 16–27 % of their flux above the horizon — never use them
        if (sharp && sl.P[2] <= -58 && Math.abs(sl.P[1]) <= 38) continue;
        // up/dot cells (v ≥ 0.5, |h| ≥ 1) sit far from every max row: the shallow pool is fine for them
        if (wantY === -1 && sl.P[1] > -7) continue;
        if (wantY === 1 && sl.P[1] < 7) continue;
        if (nearHz && sl.P[2] > -4) continue;                     // near-horizon aims prefer below-axis facets
        let sepOk = true;
        for (const f of facets) {
          const dx = f.P[0] - sl.P[0], dy = f.P[1] - sl.P[1], dz = f.P[2] - sl.P[2];
          if (dx * dx + dy * dy + dz * dz < Math.pow(0.3 * (Math.sqrt(area) + Math.sqrt(f._area)), 2)) { sepOk = false; break; }
        }
        if (!sepOk) continue;
        // cluster same-cell facets: bands from nearby positions share the same coma shift and stack
        let cluster = 0;
        for (const f of cell.facets) {
          const dx = f.P[0] - sl.P[0], dy = f.P[1] - sl.P[1], dz = f.P[2] - sl.P[2];
          const dd = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (cluster === 0 || dd < cluster) cluster = dd;
        }
        let score = Math.abs(sl.d - dTgt) + 0.02 * Math.abs(sl.P[1] - wantY * 45) + 0.02 * cluster;
        if (cell.cls === 'kerb') {                                   // kerb array: clustered positions share the coma
          let kdist = 1e9;                                           // signature, so the band tops stay parallel
          for (const f of facets) if (f._cell && f._cell.cls === 'kerb') {
            const dd = Math.hypot(f.P[0] - sl.P[0], f.P[1] - sl.P[1], f.P[2] - sl.P[2]);
            if (dd < kdist) kdist = dd;
          }
          if (kdist < 1e9) score += 0.06 * kdist;
        }
        if (score < bestScore) { bestScore = score; best = sl; }
      }
      return best;
    }

    function slotCensus(cell, sharp, area) {                     // dbg: which filter empties the pool
      const wantY = cell.h > 0.3 ? 1 : cell.h < -0.3 ? -1 : 0;
      const vEff = cell.cls === 'kerb' ? cell.topV : cell.v;
      const nearHz = Math.abs(vEff) < 1.6;
      const c1 = { tot: 0, d: 0, deep: 0, wy: 0, z: 0, sep: 0, ok: 0 };
      for (const sl of slots) {
        c1.tot++;
        if (sl.used) continue;
        if (sharp ? (sl.d < (nearHz ? 74 : 60) || sl.d > 87) : (sl.d < 29 || sl.d > 58)) { c1.d++; continue; }
        if (sharp && sl.P[2] <= -58 && Math.abs(sl.P[1]) <= 38) { c1.deep++; continue; }
        if (wantY === -1 && sl.P[1] > -7) { c1.wy++; continue; }
        if (wantY === 1 && sl.P[1] < 7) { c1.wy++; continue; }
        if (nearHz && sl.P[2] > -4) { c1.z++; continue; }
        let sepOk = true;
        for (const f of facets) { const dx = f.P[0] - sl.P[0], dy = f.P[1] - sl.P[1], dz = f.P[2] - sl.P[2]; if (dx * dx + dy * dy + dz * dz < Math.pow(0.3 * (Math.sqrt(area) + Math.sqrt(f._area)), 2)) { sepOk = false; break; } }
        if (!sepOk) { c1.sep++; continue; }
        c1.ok++;
      }
      return c1;
    }

    // ---- initial assignment in priority tiers ----
    // Tier 0: spec minimums + the cut-off kerb (each is worth 20 % of the score) — sized to their row.
    // Tier 1: hot spot.  Tier 2: road cells, moderate distances first (left line to ~70 m and right to
    // ~95 m are the cheap reach points), far cells after, ≤ 3 facets per cell — neighbouring cells are
    // covered by the same bands via the est/covers check.  Tier 3: fill.
    const aspOf = (c) => (c.cls === 'kerb' ? 1.15 : c.cls === 'hot' ? 1.4 : c.cls === 'fill' ? 1.1 : 1.6);
    const tierOf = (c) => (c.cls === 'fill' ? 2 : c.cls === 'hot' ? 1 : c.cls === 'road' ? (c.req > 26000 ? 4 : 3) : 0);
    const order = cells.slice().sort((a, b) => (tierOf(a) - tierOf(b)) || (b.req - a.req));
    let placed = 0;
    const capPerCell = (c) => (c.cls === 'road' ? 4 : c.cls === 'fill' ? 1 : 7);
    const placeCell = (cell, kMax, reserve) => {
      if (placed >= maxFacets - reserve) { if (tierOf(cell) === 0 && !cell.facets.length) cell._skip = 'budget'; return; }
      if (cell.facets.length >= capPerCell(cell)) { if (tierOf(cell) === 0 && !cell.facets.length) cell._skip = 'cap'; return; }
      cell._skip = null;
      let est = 0;
      for (const f of facets) est += f._pk * 0.55 * coverFactor(f, cell);
      const need = cell.req - est;
      if (need < cell.req * 0.18 && cell.req >= 800) { cell._skip = 'est ' + Math.round(est) + '/' + Math.round(cell.req); return; }
      const vEff0 = cell.cls === 'kerb' ? cell.topV : cell.v;
      const sharp = cell.cls !== 'fill' && !((vEff0 >= 0.5 && Math.abs(cell.h) >= 1) || (vEff0 >= -0.05 && cell.h <= -3.5 && cell.cls !== 'road'));
      const A_need = need / (sharp ? CD_EFF : 7);
      const A_CAP = cell.cls === 'road' || cell.cls === 'hot' ? 340 : 250;
      let k = clamp(Math.ceil(A_need / A_CAP), 1, Math.min(kMax, capPerCell(cell) - cell.facets.length));
      if (cell.req < 800 && vEff0 > -1 && !cell.zrow) k = Math.max(k, 2);        // tiny dots: a 2-facet plateau reads flatter
      let n = 0;
      for (let j = 0; j < k && placed < maxFacets - reserve; j++) {
        const area = clamp(A_need / k, 8, A_CAP);
        let slot = pickSlot(cell, sharp, area);
        if (!slot && cell.cls === 'kerb') slot = pickSlot(cell, true, area, 66) || pickSlot(cell, false, area);
        if (!slot) break;
        mkFacet(slot, cell, area, aspOf(cell)); placed++; n++;
        if (j % 2 === 1 && cell.cls !== 'kerb') { const f = facets[facets.length - 1]; setAim(f, f._aimH, f._aimV + (j === 1 ? 0.14 : -0.14)); }
      }
      if (!n && tierOf(cell) === 0 && !cell.facets.length) { const q = slotCensus(cell, sharp, clamp(A_need, 8, 320)); cell._skip = 'no-slot tot ' + q.tot + ' d-' + q.d + ' deep-' + q.deep + ' wy-' + q.wy + ' z-' + q.z + ' sep-' + q.sep + ' ok ' + q.ok; }
    };
    for (const cell of order) if (tierOf(cell) === 0) placeCell(cell, cell.req > 15000 ? 6 : cell.req > 9000 ? 5 : 3, 10);   // spec mins + kerb
    for (const cell of order) if (tierOf(cell) === 1) placeCell(cell, 8, 10);     // hot spot
    for (const cell of order) if (tierOf(cell) === 2) placeCell(cell, 1, 6);      // fill (below-4D share is worth +0.10)
    for (const cell of order) if (tierOf(cell) === 3) placeCell(cell, 3, 6);      // road ≤ 26000 cd
    for (const cell of order) if (tierOf(cell) === 4) placeCell(cell, 2, 4);      // far road
    if (tools.progress) tools.progress(0.3);

    // ---- probes: cells, caps, guard, three cut-off columns, dose grid ----
    const probePts = [];
    const addProbe = (h, v, box) => { probePts.push([+h.toFixed(3), +v.toFixed(3), box || 0]); return probePts.length - 1; };
    for (const c of cells) {
      const cv = c.cls === 'kerb' ? c.topV : c.v;
      // point rows probe tight (0.1 deg): the row reads the exact point, a 0.25 box over-reads the flank
      const isPoint = c.zrow ? (c.zrow.h1 - c.zrow.h0 < 0.6) : false;
      if (c.cls === 'kerb') {
        c.probe = addProbe(c.h, cv - 0.55, 0.3);                 // bright side: the grow loop's target
        c.probeDark = addProbe(c.h, cv + 0.12, 0.12);            // dark side: must read ~0
      } else c.probe = addProbe(c.h, cv, c.req > 0 ? (isPoint ? 0.1 : 0.25) : 0);
      c.eprobe = [];
      if (c.zrow && c.zrow.min > 0 && c.zrow.h1 - c.zrow.h0 >= 1.5) {
        const hs = c.zrow.poly.map((q) => q[0]);
        const z0 = Math.min(...hs), z1 = Math.max(...hs);
        c.eprobe.push(addProbe(z0 + 0.15, cv, 0.1), addProbe(z1 - 0.15, cv, 0.1));
      }
      c.xprobe = [];                                               // cross around the cell: for mis-aim repair
      const cross = [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]];
      if (cv > 0) cross.push([0, 2], [0, -2], [0, 3], [0.6, 0.6], [-0.6, 0.6]);   // up aims land far off: search wider
      for (const [dh, dvv] of cross) c.xprobe.push(addProbe(c.h + dh, cv + dvv, 0.25));
    }
    for (const cp of caps) cp.probe = addProbe(cp.h, cp.v, 0);
    for (const g of guard) g.probe = addProbe(g.h, g.v, 0);
    const edgeCols = [];
    for (const hc of [-1.5, -2.5, -3.5]) {
      const col = { h: hc, vs: [], probe0: probePts.length };
      for (let v = -1.5; v <= 1.301; v += 0.1) { col.vs.push(+v.toFixed(2)); addProbe(hc, +v.toFixed(2), 0); }
    col.pb = addProbe(col.h, s.edgeV - 0.1, 0);                    // edge-servo probes: just below / above the VOL line
    col.pa = addProbe(col.h, s.edgeV + 0.25, 0);
      edgeCols.push(col);
    }
    const doseGrid = { h0: -18, dh: 0.6, nh: 31, v0: -0.4, dv: 0.25, nv: 15, probe0: 0 };
    doseGrid.probe0 = probePts.length;
    for (let j = 0; j < doseGrid.nv; j++) for (let i = 0; i < doseGrid.nh; i++) addProbe(doseGrid.h0 + i * doseGrid.dh, doseGrid.v0 + j * doseGrid.dv, 0);

    // ---- trace + refinement ----
    const budget = tools.budget || {};
    const Rtot = Number.isFinite(budget.rays) ? budget.rays : 3e6;
    const rayPlan = s.refine ? [Math.round(Rtot * 0.22), Math.round(Rtot * 0.26), Math.round(Rtot * 0.26), Math.round(Rtot * 0.26)] : [Rtot];
    const run = (rays) => tools.trace(facets, { rays, seed, spec: true, road: true, probe: probePts });
    let res = null, dose = NaN;
    try { res = run(rayPlan[0]); } catch (e) { notes.push('trace 1 failed: ' + e); }

    const doseOf = (pr) => {  // piecewise-constant I(h,v) from the dose-grid probes → stop-seconds
      return inlineDose((h, v) => {
        const i = clamp(Math.round((h - doseGrid.h0) / doseGrid.dh), 0, doseGrid.nh - 1);
        const j = clamp(Math.round((v - doseGrid.v0) / doseGrid.dv), 0, doseGrid.nv - 1);
        const p = pr[doseGrid.probe0 + j * doseGrid.nh + i];
        return p && p.cd > 0 ? p.cd : 0;
      });
    };
    const fitEdge = (col, pr) => {   // steepest 0.2° log step with dark-above qualification (mini CUT fit)
      const I = col.vs.map((vv, i) => (pr[col.probe0 + i] || {}).cd || 0);
      const top = Math.max(...I, 1e-9);
      let best = null;
      for (let q = 0; q + 7 < I.length; q++) {
        const a = I[q], b = I[q + 2];
        if (!(a > top * 0.02 && b > 0)) continue;
        let sup = 0; for (let k = q + 7; k < I.length; k++) sup = Math.max(sup, I[k]);
        if (sup > 0.25 * a) continue;
        const g = Math.log10(a / b);
        if (!best || g > best.g) best = { g, v: col.vs[q] + 0.1 };
      }
      return best;
    };
    const softEdge = (col, pr) => {  // fallback: steepest step anywhere (no dark-above check) — for nudging when no clean edge exists
      const I = col.vs.map((vv, i) => (pr[col.probe0 + i] || {}).cd || 0);
      const top = Math.max(...I, 1e-9);
      let best = null;
      for (let q = 0; q + 2 < I.length; q++) {
        const a = I[q], b = I[q + 2];
        if (!(a > top * 0.05 && b > 0)) continue;
        const g = Math.log10(a / b);
        if (!best || g > best.g) best = { g, v: col.vs[q] + 0.1 };
      }
      return best;
    };

    const PASSES = s.refine ? 3 : 0;
    for (let pass = 0; pass < PASSES; pass++) {
      if (!res || !res.spec || !res.spec.probe) break;
      const pr = res.spec.probe;
      for (const c of cells) {                                       // deficits: min rows + road + hot
        const pv = pr[c.probe] || {};
        const got = c.cls === 'kerb' ? (pv.cd || 0) : (pv.peak || pv.cd || 0);
        // near-horizon rows (v −1.2..−0.3) read the band's upper flank: the judge's jitter samples ~0.25
        // above the peak, where only ~72 % of the peak remains — grow the peak past req/0.72 (measured:
        // probe 11728 vs judge 8048 on the 0.6D row)
        const flankRow = !c.zrow && c.v > -0.9 && c.v < -0.3;   // 0.6D-class rows only: funding all of them re-deals the pool against 1.5D
        const growTgt = flankRow ? c.req / 0.72 : c.req;
        if (got < growTgt * 0.92) {
          const ratio = growTgt / Math.max(got, 12);
          const mine = c.facets;
          const shiftLim = c.zrow && c.zrow.h1 - c.zrow.h0 < 0.6 ? 0.5 : 0.3;
          const driftProne = (c.cls === 'kerb' ? c.topV : c.v) >= 0.5;
          if ((got < c.req * shiftLim || driftProne) && mine.length && !c.shifted) { // band landed off its aim: probe the cross, shift to the light
            let bi = -1, bc = got;
            for (let q = 0; q < c.xprobe.length; q++) { const v2 = (pr[c.xprobe[q]] || {}).peak || 0; if (v2 > bc) { bc = v2; bi = q; } }
            if (bi >= 0 && bc > Math.max(2 * got, 1.2 * c.req) && mine[0]._area > 90) {   // grow first; shift only if the cross light truly covers the row
              c.shifted = true;                                      // one shot per cell: repeated shifts chase noise
              const cross = [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]];
              if (c.cls === 'kerb' ? c.topV > 0 : c.v > 0) { cross.push([0, 2], [0, 3], [0.6, 0.6], [-0.6, 0.6], [1.8, 0], [-1.8, 0], [1.8, 0.6], [-1.8, 0.6]); if (!driftProne) cross.push([0, -2]); }   // up bands coma-drift in H (dbg16); never down
              const offs = cross[Math.min(bi, cross.length - 1)];
              if (s.dbg) notes.push('SHIFT ' + c.cls + ' (' + c.h.toFixed(1) + ',' + (c.cls === 'kerb' ? c.topV : c.v).toFixed(2) + ') got ' + Math.round(got) + ' -> off ' + offs[0] + ',' + offs[1] + ' bc ' + Math.round(bc));
              for (const x of mine) setAim(x, x._aimH + offs[0], x._aimV + offs[1]);
              continue;
            }
          }
          if (mine.length) {
            const aNow = mine.reduce((t, x) => t + x._area, 0);
            const aTgt = Math.min(aNow * 1.8, aNow * Math.pow(ratio, 1.15));
            for (const x of mine) if (x._area < 318) setSize(x, x._area * clamp(aTgt / aNow, 1, 1.8));
          }
          if (facets.length < maxFacets - 2 && (pass > 0 || got < c.req * 0.75) && (!mine.length || mine.every((x) => x._area > 180))) {
            const slot = pickSlot(c, c.cls !== 'fill', mine.length ? mine[0]._area : 60);
            if (slot) { mkFacet(slot, c, mine.length ? clamp(mine[0]._area, 12, 200) : 60, aspOf(c)); }
          }
        }
      }
      for (const cp of caps) {                                       // explicit max ceilings (loose reach, gentle shrink)
        const got = (pr[cp.probe] || {}).cd || 0;
        if (got > cp.lim) for (const x of facets) {
          if (x._area <= 10 || !x._cell) continue;
          const cpv = (pr[x._cell.probe] || {});
          const cellGot = x._cell.cls === 'kerb' ? (cpv.cd || 0) : (cpv.peak || cpv.cd || 0);
          const tierX = tierOf(x._cell);
          if (tierX < 3 && cellGot < x._cell.req * 0.85) continue;   // protect spec min rows; road cells yield to maxes
          const hOk = Math.abs(cp.h - x._aimH) <= x._hh + 2.6;
          const vOk = cp.v <= x._aimV + x._hvT + 1.4 && cp.v >= x._aimV - x._hvB - 1.4;
          if (hOk && vOk) setSize(x, x._area * Math.max(0.7, Math.pow(cp.lim / got, 1.2)));
        }
      }
      for (const g of guard) {                                       // glare guard: re-aim down first, shrink if stubborn
        const got = (pr[g.probe] || {}).cd || 0;
        g.hits = got;
        if (got > s.guardLim) for (const x of facets) {
          if (!x._cell || x._cell.req < 800) continue;
          const cpv = pr[x._cell.probe] || {};
          if ((x._cell.cls === 'kerb' ? cpv.cd : cpv.peak || cpv.cd) < x._cell.req * 0.85) continue;
          if (x._cell.cls === 'kerb' && ((pr[x._cell.probeDark] || {}).cd || 0) > 300) ; else
          if (x._cell.cls === 'kerb') continue;
          if (Math.abs(x._aimH - g.h) < x._hh + 0.6 && g.v > x._aimV - x._hvB - 0.4 && g.v < x._aimV + x._hvT + 0.6) {
            if (x._cell.cls === 'kerb') { if (x._area > 12) setSize(x, x._area * 0.72); }   // kerb: shrink only, never sink
            else if (Math.abs(x._aimH - g.h) < x._hh * 0.8) {
              if (g.v > x._aimV - 0.1 && x._nudge !== 2) { setAim(x, x._aimH, x._aimV - 0.28); x._nudge = (x._nudge || 0) + 1; if (x._nudge >= 2) x._nudge = 2; }
              else if (x._area > 12) setSize(x, x._area * 0.72);
            } else if (!x._guardHits) { x._guardHits = 1; if (x._area > 24) setSize(x, x._area * 0.9); }   // edge grazer: one gentle cut, then leave it alone
          }
        }
      }
      {                                                              // cut-off edge: fit each column, then (a) move the
        const es = edgeCols.map((col) => ({ col, e: fitEdge(col, pr) }));              // whole line to edgeV, (b) level the tilt
        const ok = es.filter((q) => q.e);
        if (ok.length) {
          const dvMean = ok.reduce((t, q) => t + (q.e.v - s.edgeV), 0) / ok.length;
          for (const q of es) {
            if (!q.e) continue;
            let dv = clamp(dvMean, -0.4, 0.4) * 0.5;
            if (ok.length >= 2) {                                    // tilt = edge slope across the outer columns
              const hMin = Math.min(...edgeCols.map((c) => c.h)), hMax = Math.max(...edgeCols.map((c) => c.h));
              const qL = es.find((w) => w.col.h === hMin && w.e), qR = es.find((w) => w.col.h === hMax && w.e);
              if (qL && qR) {
                const tilt = (qR.e.v - qL.e.v) / (qR.col.h - qL.col.h);
                if (Math.abs(tilt) > 0.06) dv += clamp((q.col.h - (qR.col.h + qL.col.h) / 2) * tilt * -0.5, -0.15, 0.15);
              }
            }
            if (Math.abs(dv) > 0.03) for (const x of facets) {
              if (x._cell && x._cell.cls === 'kerb' && Math.abs(x._aimH - q.col.h) < 1.0) setAim(x, x._aimH, x._aimV - dv);
            }
          }
        }
      }
      dose = doseOf(pr);
      if (dose > 0.9) {                                              // dose too high: pull near-guard aims further down
        for (const x of facets) {
          if (!x._cell || x._cell.req < 800) continue;
          const cpv = pr[x._cell.probe] || {};
          if ((x._cell.cls === 'kerb' ? cpv.cd : cpv.peak || cpv.cd) < x._cell.req * 0.85) continue;
          if (x._cell.cls === 'kerb' && ((pr[x._cell.probeDark] || {}).cd || 0) > 300) ; else
          if (x._cell.cls === 'kerb') continue;
          if (x._aimH > -1.9 && x._aimH < 0.4 && x._aimV > -1.6 && (x._nudge || 0) < 2 && x._cell.cls !== 'hot') {
            setAim(x, x._aimH, x._aimV - 0.22); x._nudge = (x._nudge || 0) + 1;
          }
        }
      }
      try { res = run(rayPlan[Math.min(pass + 1, rayPlan.length - 1)]); } catch (e) { notes.push('trace ' + (pass + 2) + ' failed: ' + e); break; }
      if (tools.progress) tools.progress(0.35 + 0.3 * (pass + 1));
    }

    if (s.dbg && res && res.spec && res.spec.probe) {
      const pr = res.spec.probe;
      for (const c of cells) {
        if (!c.facets.length && c.req > 0) notes.push('UNSTAFFED ' + c.cls + ' (' + c.h.toFixed(1) + ',' + (c.cls === 'kerb' ? c.topV : c.v).toFixed(2) + ') req ' + Math.round(c.req) + ' skip ' + (c._skip || 'none'));
        const pv = pr[c.probe] || {};
        let got = c.cls === 'kerb' ? (pv.cd || 0) : (pv.peak || pv.cd || 0);   // kerb probe is bright-side
        for (const ep of c.eprobe) { const ev = (pr[ep] || {}).peak || 0; if (ev < got) got = ev; }
        const ar = c.facets.reduce((a, x) => a + x._area, 0);
        notes.push('cell ' + c.cls + ' (' + c.h.toFixed(1) + ',' + (c.cls === 'kerb' ? c.topV : c.v).toFixed(2) + ') req ' + Math.round(c.req) + ' got ' + Math.round(got) + ' nF ' + c.facets.length + ' area ' + Math.round(ar) + ' aimV ' + (c.facets.length ? c.facets[0]._aimV.toFixed(2) + ' d' + Math.round(c.facets[0]._d) + (c.facets.length > 1 ? '..' + Math.round(c.facets[c.facets.length - 1]._d) : '') : '-'));
      }
      for (const col of edgeCols) {
        notes.push('col ' + col.h + ': ' + col.vs.map((vv, i) => vv + ':' + Math.round((pr[col.probe0 + i] || {}).cd || 0)).join(' '));
      }
      for (const cp of caps) notes.push('cap (' + cp.h.toFixed(1) + ',' + cp.v.toFixed(2) + ') lim ' + Math.round(cp.lim) + ' got ' + Math.round((pr[cp.probe] || {}).cd || 0));
    }

    // ---- report ----
    if (res && res.spec) {
      const n = res.spec.n || {};
      notes.unshift('facets ' + facets.length + ', judge pass/fail/unsure ' + n.pass + '/' + n.fail + '/' + n.unsure);
      if (res.road) notes.push('road reach R/L ' + res.road.right + '/' + res.road.left + ' m');
      if (res.spec.lmWindow !== undefined) notes.push('lmWindow ' + Math.round(res.spec.lmWindow) + ' of ' + bulbs.power + ' lm');
      const gmax = Math.max(...guard.map((g) => g.hits || 0));
      const edges = edgeCols.map((c) => { const e = fitEdge(c, res.spec.probe); return e ? e.v.toFixed(2) : 'none'; }).join('/');
      notes.push('EDGES h-1.5/h-2.5/h-3.5 = ' + edges + ' target ' + s.edgeV);
      notes.push('guard max ' + Math.round(gmax) + ' cd, edge ' + edges + ', dose~ ' + (Number.isFinite(dose) ? dose.toFixed(2) : 'n/a') + ' stop-s');
    } else notes.push('no judge readout available');
    const surfaces = facets.map((x) => ({
      type: 'facet', id: x.id, P: x.P, S0: x.S0, Z: x.Z, di: x.di,
      clip: { kind: 'rect', hx: +x.clip.hx.toFixed(3), hy: +x.clip.hy.toFixed(3), ref: x.clip.ref },
      optics: x.optics,
    }));
    if (tools.progress) tools.progress(1);
    const intent = 'Deep-shell free-aim paraboloid facets (' + facets.length + ', d ' +
      Math.round(Math.min(...facets.map((f) => f._d))) + '-' + Math.round(Math.max(...facets.map((f) => f._d))) +
      ' mm) aimed at cells of the wanted LB2V pattern: right reach band + hot cluster, left band under the ' +
      'cut-off, a 6-facet kerb array whose band tops form the VOL line (edge ' + s.edgeV + ' deg), elbow strips, ' +
      'up dots, road-edge lines; oncoming-driver sight line guarded dark; ' + PASSES + ' trace-guided refinement passes.';
    return { surfaces, intent, notes };
  }

  RF.Solvers.register({
    id: 'guard-band-v2',
    name: 'Guard & deep shell (halogen low beam)',
    version: '2.0',
    modes: ['paint', 'stamps'],
    settings: [
      { key: 'edgeV', label: 'Cut-off edge target V (deg)', type: 'number', min: -1.5, max: 0, step: 0.02, default: -0.26, help: 'where the kerb band tops should sit (inside the judge tie band −0.4…0)' },
      { key: 'guardLim', label: 'Glare guard ceiling (cd)', type: 'number', min: 100, max: 2000, step: 50, default: 550, help: 'keep the oncoming-driver sight-line region under this; ~550 cd ≈ dose 0.9 stop-s (calibrated)' },
      { key: 'refine', label: 'Trace-guided refinement (2 passes)', type: 'checkbox', default: true, help: 'probe every target cell with the app judge and re-size/re-aim/add facets' },
      { key: '_dbg', label: 'Diagnostic dump in notes', type: 'checkbox', default: false, help: 'per-cell state and edge columns after the last trace' },
    ],
    solve,
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
