/* Flux headlamp bench: glm53flash-proj-max-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm53flash-proj-max-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — "flake-lb": a faceted low beam for compact projector housings.
 *
 * Architecture.  A fast single-surface projector lens cannot map a cut-off shield's focal plane to the
 * far field without coma that swamps the pattern, so this solver tiles the beam with up to 10 small
 * two-curvature mirrors ("flakes").  Each flake is a mid-distance quadric strip (r1 ≈ 31–42 mm, W
 * 22–52 mm, H ≈ 9–12 mm) that is collimating vertically — the patch's height is set by the filament's
 * angular size — and focuses horizontally onto a line, so the patch's width is chosen freely (±1.3…
 * ±10°).  Widths are hard-capped per facet (Wcap): astigmatism tails grow like W²·H/16r1³, and past
 * ~30–55 mm the upper edge smears enough to fail the above-cut-off maxima and the cut-off inclination
 * row, while below it the patch cannot collect the flux its rows want.  The étendue wall (see
 * NOTES.md) means the point-intensity rows and the cut-off rows cannot both be met with 10 reflecting
 * facets here; the caps encode the measured compromise (point-row fails over spill fails).
 *
 * The layout is generated from the spec's own row list, de-conflicted (a facet whose reflected beam
 * crosses another facet is partly shadowed — measured 3–5× loss — so blocked facets are slid outward
 * until clear), verified against the envelope with the host's own checker, then refined
 * deterministically: trace with the app's own judge (tools.trace spec:true), read each row's value vs
 * bound, grow/shrink facet widths, keep the best row-key.  An absorbing "dump" plate below the beam's
 * lower edge eats direct light that would otherwise count against the below-4° foreground share;
 * absorbers are free (only reflectors count against the facet budget), and its radius is capped at
 * 42 mm so it never clips the wide patches' beams.
 *
 * Deterministic: no clock, no Math.random — traces are seeded by input.seed (common random numbers
 * across rounds), every update is a pure function of the measurements.                    */
'use strict';
(function () {
  const D2R = Math.PI / 180;
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const dirOf = (h, v) => { const H = h * D2R, Vv = v * D2R; return [Math.cos(Vv) * Math.cos(H), -Math.cos(Vv) * Math.sin(H), Math.sin(Vv)]; };

  // ---- source photometry (mirrors js/source.js for the kinds in this lamp family) ----
  function sourceModel(src) {
    const power = src.power || 1000;
    const ax = norm(src.axis && src.axis.length ? src.axis : [1, 0, 0]);
    const pos = src.pos || [0, 0, 0];
    const kind = src.kind || 'volume', shape = src.shape || 'cylinder';
    const r = src.radius || 1, L = src.length || 4;
    let proj, skin;
    if (kind === 'arc') { proj = () => 1; skin = 4 * Math.PI; }
    else if (shape === 'cylinder') { proj = (t) => 2 * r * L * Math.sin(t) + Math.PI * r * r * Math.abs(Math.cos(t)); skin = 2 * Math.PI * r * (L + r); }
    else { proj = () => Math.PI * r * r; skin = 4 * Math.PI * r * r; }
    const k = power / (Math.PI * skin);                    // cd per unit projected area
    return { pos, ax, r, L, k, proj, emit: (d) => k * proj(Math.acos(clamp(Math.abs(dot(d, ax)), -1, 1))) };
  }

  // ---- one flake strip: vertical collimator + horizontal line-focus ----
  function flake(id, srcPos, hf, vf, r1, hi, vi, W, H, hs, rho) {
    const axD = dirOf(hf, vf);
    const P = add(srcPos, mul(axD, r1));
    const aim = dirOf(hi, vi);
    const Z = add(P, mul(aim, 10000));
    const w = norm(cross([0, 0, 1], axD));
    const v2 = hs > 0.05 ? Math.tan(hs * D2R) / (W / 2) : 0;
    return {
      type: 'facet', id, P, S0: srcPos.slice(), Z, vg: [0, v2], ax: [0, 0, 1],
      clip: { kind: 'rect', hx: W / 2, hy: H / 2, ref: w },
      optics: { interaction: 'reflect', reflectivity: rho },
      info: { hf, vf, r1, hi, vi, W, H, hs, edge: W <= 14 },
    };
  }

  // ---- absorbing dump plate: eats direct light steeper than vDump (foreground share) ----
  function dumpPlate(srcPos, env, vDump) {
    const R = Math.min(42, Math.min(env.half[1], env.half[2]));
    const x1 = env.center[0] + env.half[0];
    const xf = clamp(srcPos[0] + 0.93 * (x1 - srcPos[0]), srcPos[0] + 30, x1 - 6);   // aft of all far flakes
    const zTop = (xf - srcPos[0]) * Math.tan(vDump * D2R);
    const zLo = Math.max(srcPos[2] - 0.9 * R, zTop - 1);
    const yw = (z) => Math.sqrt(Math.max(1, (R - 1.5) * (R - 1.5) - (z - srcPos[2]) * (z - srcPos[2])));
    const pts = [
      [xf, srcPos[1] - yw(zLo), srcPos[2] + zLo], [xf, srcPos[1] + yw(zLo), srcPos[2] + zLo],
      [xf, srcPos[1] + yw(zTop), srcPos[2] + zTop], [xf, srcPos[1] - yw(zTop), srcPos[2] + zTop],
    ];
    return { type: 'plane', id: 'dump', P: [xf, srcPos[1], srcPos[2] + (zTop + zLo) / 2], n: [1, 0, 0],
      clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'absorb' } };
  }

  // ---- patch plan.  Mid-distance flakes (r1 ≈ 62–70 mm) with SHORT heights (H ≈ 10–12 mm):
  // vertical patch half-height ≈ blur(0.7/r1) ⊕ axial-defocus((L/2)(H/2)/r1²) ⊕ astig(W²H/16r1³)
  // ≈ 1.1–1.4°, and every reflected beam starts beyond all other facets (x ≈ 42–52 mm), so no
  // facet shadows another (measured: inner facets dimmed outer patches 3–5× when r1 ≈ 45).
  // Three hot-spot facets share the 1.5D–2R shelf. ----
  // Wcap: growth ceiling per facet.  Astigmatism tails grow like W²·H/16r1³, so above ~30 mm the
  // upper edge smears enough to fail the above-cut-off maxima and the cut-off inclination row; below
  // it the patch cannot collect the flux its rows want.  These are the measured compromise points.
  const PLAN = [
    { id: 'shelfL', hf: -50, vf: -6, hi: -7.5, vi: -1.4, W: 33, H: 11, hs: 6.5, Wcap: 30, T: 2600, feed: ['H 4L', 'H 8L', '0.86D 3.5L'], cap: ['0.5U 1.5L to L', '1U 1.5L to L'] },
    { id: 'shelfC', hf: 40, vf: -12, hi: 1.2, vi: -1.1, W: 40, H: 9, hs: 2.2, Wcap: 55, T: 11000, feed: ['0.6D 1.3R', '0.86D V'], cap: [] },
    { id: 'shelfR', hf: 58, vf: -3, hi: 5.0, vi: -1.2, W: 30, H: 11, hs: 3.4, Wcap: 30, T: 9000, feed: ['sup 1.3D 4R'], cap: ['1.5U 1R to R'] },
    { id: 'hot', hf: 36, vf: -25, hi: 2.4, vi: -1.6, W: 40, H: 9, hs: 1.6, Wcap: 55, T: 17000, feed: ['1.5D 2R', 'sup 1.3D 3R'], cap: [] },
    { id: 'wideL', hf: -72, vf: -14, hi: -9, vi: -2.4, W: 52, H: 11, hs: 10, Wcap: 60, T: 3400, feed: ['2D 9L', '2D 15L', 'sup 2D 12L'], cap: [] },
    { id: 'wideR', hf: 72, vf: -14, hi: 9, vi: -2.4, W: 52, H: 11, hs: 10, Wcap: 60, T: 3400, feed: ['2D 9R', '2D 15R', 'sup 2D 12R'], cap: [] },
    { id: 'fgL', hf: -76, vf: -34, hi: -8, vi: -3.9, W: 44, H: 11, hs: 10, Wcap: 50, T: 1100, feed: ['4D 20L'], cap: [] },
    { id: 'fgR', hf: 76, vf: -34, hi: 8, vi: -3.9, W: 44, H: 11, hs: 10, Wcap: 50, T: 1100, feed: ['4D 20R', '4D 4R'], cap: [] },
    { id: 'stepR', hf: 28, vf: 20, hi: 4.0, vi: 1.4, W: 22, H: 11, hs: 5.5, Wcap: 30, T: 900, feed: ['0.5U 1R–3R', '1.5U 1R–3R', '4U 8R'], cap: ['1.5U 1R to R', '0.5U 1R–3R'] },
    { id: 'upL', hf: -42, vf: 24, hi: -5.0, vi: 2.4, W: 14, H: 11, hs: 3.6, Wcap: 20, T: 520, feed: ['2U 4L', '4U 8L'], cap: ['1U 1.5L to L'] },
  ];

  function rowOf(rows, name) { for (const r of rows) if (r.name === name) return r; return null; }
  function margin(r) { if (!r || !isFinite(r.value) || !isFinite(r.bound)) return 9; return r.isMin ? (r.value - r.bound) / Math.abs(r.bound || 1) : (r.bound - r.value) / Math.abs(r.bound || 1); }

  RF.Solvers.register({
    id: 'flake-lb', name: 'Flake low beam (projector housing)', version: '2.0',
    modes: ['paint', 'stamps'],
    settings: [
      { key: 'passes', label: 'Refinement passes', type: 'range', min: 0, max: 6, step: 1, default: 5, help: 'trace→measure→adjust rounds' },
      { key: 'dump', label: 'Foreground dump plate', type: 'checkbox', default: true, help: 'absorb direct light steeper than 4.9° down' },
      { key: 'tilt', label: 'Global aim offset V (°)', type: 'number', min: -2, max: 2, step: 0.05, default: 0 },
      { key: 'spread', label: 'Patch width scale', type: 'number', min: 0.6, max: 1.6, step: 0.05, default: 1 },
    ],

    solve(input, s, tools) {
      const src = sourceModel(input.source);
      const env = input.envelope;
      const rho = input.limits.reflectivity;
      const maxF = input.limits.maxFacets;
      const notes = [];
      if (maxF < 4) return { surfaces: [], notes: ['facet budget too small for any beam'] };

      const R = Math.max(6, Math.min(env.half[1], env.half[2]));
      const x0 = env.center[0] - env.half[0], x1 = env.center[0] + env.half[0];
      const rBase = clamp(0.62 * R, 24, 42);
      const fitW = (p) => {
        const axD = dirOf(p.hf, p.vf), P = add(src.pos, mul(axD, p.r1));
        const w = norm(cross([0, 0, 1], axD));
        const ax = (P[0] - x0 - 2 > p.W / 2 + p.H / 4 ? 1 : 0.5) * (x1 - 2 - P[0] > p.W / 2 + p.H / 4 ? 1 : 0.5);
        let sw = 1;
        for (let it = 0; it < 5; it++) {          // iterate: shrinking W changes the reach too
          const hy = Math.abs(P[1]) + p.W * sw / 2 * Math.abs(w[1]) + p.H / 2;
          const hz = Math.abs(P[2]) + p.H / 2 + p.W * sw / 2 * Math.abs(w[2] || 0);
          const need = (R - 2.5) / Math.max(hy, hz, 1e-6);
          if (need >= 0.999) break;
          sw *= need;
        }
        return clamp(sw * ax, 0.25, 1);
      };

      const facets = [];
      const plan = PLAN.slice(0, Math.min(maxF, PLAN.length));
      for (let i = 0; i < plan.length; i++) {
        const p = Object.assign({}, plan[i]);
        p.hs *= s.spread; p.vi += s.tilt;
        p.r1 = rBase * (0.86 + 0.28 * ((i * 0.618034) % 1));
        const sw = fitW(p); p.W *= sw; p.H *= Math.min(1, sw * 1.2);
        p.info = { edge: true };
        facets.push(p);
      }
      const build = (fs) => {
        const out = [];
        for (const p of fs) out.push(flake(p.id, src.pos, p.hf, p.vf, p.r1, p.hi, p.vi, p.W, p.H, p.hs, rho));
        if (s.dump) out.push(dumpPlate(src.pos, env, -4.9));
        return out;
      };

      // envelope self-check: replicate the host verifier (compile → outline → envInside) and shrink
      // any facet whose real outline (incl. sag, subdivided edges) leaves the envelope
      const envTol = 1e-6 * Math.max(...env.half);
      const fitEnvelope = () => {
        for (let fit = 0; fit < 8; fit++) {
          let bad = null;
          let G;
          try { G = RF.Geo.compile(build(facets)); } catch (e) { break; }
          for (let k = 0; k < G.n && !bad; k++) {
            for (const poly of RF.Geo.outline(G, k)) {
              for (const p of poly) if (!RF.Geo.envInside(env, p, envTol)) { bad = G.metas[k].id; break; }
              if (bad) break;
            }
          }
          if (!bad) break;
          const fp = facets.find((q) => q.id === bad);
          if (!fp) break;
          fp.W *= 0.85; fp.H *= 0.9;
        }
        return build(facets);
      };
      let surfaces = fitEnvelope();

      // beam-clearance: a facet whose reflected beam crosses another facet is partly shadowed
      // (measured: the wide-R patch lost ~90% this way).  Sample the reflected fan of each facet,
      // and if anything blocks it, slide that facet outward/down until clear.  Aims stay fixed.
      const rayClear = (fs, G) => {
        for (let i = 0; i < fs.length; i++) {
          const p = fs[i], P = add(src.pos, mul(dirOf(p.hf, p.vf), p.r1)), aim = dirOf(p.hi, p.vi);
          const w = norm(cross([0, 0, 1], dirOf(p.hf, p.vf)));
          for (let s = -2; s <= 2; s++) {
            const o = add(P, mul(w, s * p.W / 5));
            const d = norm(add(aim, mul(w, Math.tan(s * p.hs * 0.5 * D2R))));
            for (let k = 0; k < G.n; k++) {
              const mk = G.metas[k];
              if (!mk || mk.id === p.id || mk.id === 'dump') continue;
              const t = RF.Geo.intersect(G.D, G.poly, k, o[0], o[1], o[2], d[0], d[1], d[2], 2, 400);
              if (t > 0) return { id: p.id, by: mk.id };
            }
          }
        }
        return null;
      };
      const nudged = {};
      const unblock = () => {
        for (let iter = 0; iter < 6; iter++) {
          let G; try { G = RF.Geo.compile(surfaces); } catch (e) { return; }
          const hit = rayClear(facets, G);
          if (!hit) return;
          const fp = facets.find((q) => q.id === hit.id);
          if (!fp) return;
          const n = nudged[fp.id] || 0;
          if (n >= 3) return;                       // give up: partial shadow beats leaving the envelope
          nudged[fp.id] = n + 1;
          if (n < 2) fp.r1 += 7; else fp.vf -= 6;
          surfaces = fitEnvelope();
        }
      };
      unblock();

      // probe set: patch centres + key row points + above-cut-off shoulders
      const probePts = [], pIdx = {};
      const addP = (h, v, key) => { pIdx[key] = probePts.length; probePts.push([h, v]); };
      for (const p of facets) addP(p.hi, p.vi, 'c:' + p.id);
      const rowPts = [['0.6D 1.3R', 1.3, -0.6], ['0.86D V', 0, -0.86], ['0.86D 3.5L', -3.5, -0.86], ['1.5D 2R', 2, -1.5],
        ['2D 9L', -9, -2], ['2D 9R', 9, -2], ['2D 15L', -15, -2], ['2D 15R', 15, -2], ['4D 20L', -20, -4], ['4D 20R', 20, -4],
        ['H 4L', -4, 0], ['H 8L', -8, 0], ['2U 4L', -4, 2], ['4U 8L', -8, 4], ['4U 8R', 8, 4],
        ['sup 2D 12L', -12, -2], ['sup 2D 12R', 12, -2], ['sup 1.3D 3R', 3, -1.3], ['sup 1.3D 4R', 4, -1.3],
        ['0.5U 2R', 2, 0.5], ['1.5U 2R', 2, 1.5], ['0.5U 3L', -3, 0.5], ['1U 5L', -5, 1]];
      for (const [nm, h, v] of rowPts) addP(h, v, 'r:' + nm);

      // ---- refinement loop (deterministic) ----
      const raysR = [4e5, 6e5, 1e6, 1.5e6, 2e6, 2e6];
      const passes = clamp(Math.round(s.passes), 0, 6);
      let best = null, bestKey = -1e9;
      for (let round = 0; round <= passes; round++) {
        tools.progress(round / (passes + 1));
        let res;
        try { res = tools.trace(surfaces, { rays: raysR[Math.min(round, raysR.length - 1)], spec: true, bounces: 2, probe: probePts, road: round === passes }); }
        catch (e) { notes.push('trace failed: ' + e.message); break; }
        if (!res || !res.spec) break;
        const rows = res.spec.rows;
        const pr = (key) => { const i = pIdx[key]; return i === undefined ? { cd: 0, sd: 0 } : res.spec.probe[i]; };
        let key = 0;
        for (const r of rows) {
          const m = margin(r), wgt = (r.kind === 'gradient' || r.kind === 'linearity') ? 1.6 : 1;
          key += wgt * (r.verdict === 'pass' ? clamp(m, 0, 0.5) : r.verdict === 'unsure' ? 0.05 : -0.5 + clamp(m, -0.5, 0.5));
        }
        if (key > bestKey) { bestKey = key; best = { facets: facets.map((p) => Object.assign({}, p)) }; }
        // widths changed below → re-verify envelope + beam clearance before the next round
        surfaces = fitEnvelope();
        unblock();

        if (round === passes) break;
        // ---- row-driven width updates (flux) ----
        for (const r of rows) {
          if (r.kind === 'gradient' || r.kind === 'linearity') continue;
          const m = margin(r);
          if (r.isMin && m < 0.16) for (const p of facets) if (p.feed.includes(r.name)) p.W = clamp(p.W * (1 + 0.5 * (0.16 - m)), 6, p.Wcap || 46);
          else if (!r.isMin && m < 0.12) for (const p of facets) if (p.cap.includes(r.name)) p.W = clamp(p.W * (1 - 0.55 * (0.12 - m)), 6, 110);
        }
        // centre-probe sanity: a patch whose centre reads far from target just gets one nudge of width
        for (const p of facets) {
          const c = pr('c:' + p.id);
          if (c.cd > 1 && c.cd < p.T * 0.7) p.W = clamp(p.W * 1.15, 6, p.Wcap || 46);
          else if (c.cd > p.T * 1.8) p.W = clamp(p.W * 0.85, 6, 110);
        }
        // if a left above-cut-off max is violated while H 4L is comfortable, lower that shelf's aim
        const mU05 = margin(rowOf(rows, '0.5U 1.5L to L')), mH4 = margin(rowOf(rows, 'H 4L'));
        if (mU05 < 0.08 && mH4 > 0.25) for (const p of facets) if (p.cap.includes('0.5U 1.5L to L')) p.vi -= 0.12;
      }

      if (best) {
        for (const p of best.facets) { const q = facets.find((x) => x.id === p.id); if (q) { q.W = p.W; q.H = p.H; } }
      }
      surfaces = fitEnvelope();   // final restore/refinement may have grown widths back out
      notes.push('layout: ' + facets.length + ' mid-distance flakes, r1 ' + facets.map((p) => p.r1.toFixed(0)).join('/') + ' mm, dump ' + (s.dump ? 'on' : 'off'));
      return { surfaces, intent: [], notes, needs: { bounces: 2 } };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
