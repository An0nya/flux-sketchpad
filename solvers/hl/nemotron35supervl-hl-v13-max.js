/* Flux headlamp bench: nemotron35supervl-hl-v13-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-nemotron35supervl-hl-v13-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — FMVSS 108 LB2V low-beam solver (final).
 *
 * Architecture:
 *   * Dedicated paraboloidal (collimating) facets for the high-intensity minimum points,
 *     two per point from opposite sideways sides of the bulb at r=50 mm, ap=14 deg (the
 *     largest reliable fitting aperture).  Delivers 10k-18 kcd at the hot spots.
 *   * RF.ModeA curved faceted reflector fills the rest of the beam.  Target paint is exactly
 *     zero above the cut-off line on the oncoming (left) side so no fill light is sent into
 *     the glare zone; the own (right) side steps up only modestly via the paint shape.
 *   * A single absorbing vertical shield plate at the front, left side only, lower edge at
 *     z = x*tan(V_cut): forces a straight, sharp cut-off (gradient + inclination) and blocks
 *     residual left glare.  Width covers the cut-off scan (H -1.5..-3.5) but stops before
 *     H=-4 so the far-left horizon minimums (H 4L/H 8L) can pass.
 *
 * The shield cut-off height V_cut is self-tuned by tracing internally with tools.trace(spec:true).
 *
 * Deterministic: no clocks, no unseeded randomness. Surfaces only; bulb + black top untouched.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const { V, Geo } = RF;
  const D2R = Math.PI / 180;
  const ID = 'fmvss-hl-final';

  function nrm(v) { const L = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / L, v[1] / L, v[2] / L]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function mul(v, c) { return [v[0] * c, v[1] * c, v[2] * c]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function gauss(x, s) { return Math.exp(-0.5 * (x / s) * (x / s)); }

  function surfaceFits(surface, env, keepOut, srcPos) {
    let G;
    try { G = Geo.compile([surface]); } catch (e) { return false; }
    const tol = 1e-6 * Math.max(Math.max(...env.half), 1);
    for (let k = 0; k < G.n; k++) {
      for (const poly of Geo.outline(G, k)) {
        for (const p of poly) {
          if (!Geo.envInside(env, p, tol)) return false;
          if (keepOut > 0 && V.dist(p, srcPos) < keepOut * (1 - 1e-6)) return false;
        }
      }
    }
    return true;
  }
  function fitRect(env, P, eu, ev) {
    const s = (a, c) => [a[0] * c, a[1] * c, a[2] * c];
    const cs = [add(add(P, eu), ev), add(add(P, eu), s(ev, -1)), add(sub(P, eu), ev), add(sub(P, eu), s(ev, -1))];
    let sc = 1;
    for (let it = 0; it < 100; it++) {
      let ok = true;
      for (const p of cs) { const q = add(P, s(sub(p, P), sc)); if (!Geo.envInside(env, q, 1e-9)) { ok = false; break; } }
      if (ok) break;
      sc *= 0.85;
      if (sc < 0.2) return null;
    }
    return { eu: s(eu, sc), ev: s(ev, sc) };
  }
  function hotFacet(id, S, dIn, dOut, r, apDeg, env, keepOut, srcPos, refl) {
    const P = mul(dIn, r);
    const Z = add(P, mul(dOut, 1e5));
    const fq = Geo.facetQuadric(P, S, Z, Infinity);
    const ex = nrm(cross(fq.n, Math.abs(fq.n[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const ey = nrm(cross(fq.n, ex));
    const a = Math.tan(apDeg * D2R);
    const dirs = [[-a, -a], [a, -a], [a, a], [-a, a]].map((q) => nrm(add(add(dIn, mul(ex, q[0])), mul(ey, q[1]))));
    const pts3 = dirs.map((d) => {
      const roots = Geo.quadricRay(fq.A, fq.b, P, S, d).filter((t) => t > 0);
      if (!roots.length) return null;
      const t = roots.reduce((m, x) => (Math.abs(x - r) < Math.abs(m - r) ? x : m), Infinity);
      return V.madd(S, d, t);
    });
    if (pts3.some((p) => !p)) return null;
    const s = { type: 'facet', id, P, S0: S.slice(), Z, flat: false, di: Infinity,
      clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
    return surfaceFits(s, env, keepOut, srcPos) ? s : null;
  }
  function placeBest(id, S, dOut, env, keepOut, srcPos, refl, cands) {
    let bestF = null, bestAp = -1;
    for (const c of cands) {
      const f = hotFacet(id, S, c.dIn, dOut, c.r, c.ap, env, keepOut, srcPos, refl);
      if (f && c.ap > bestAp) { bestF = f; bestAp = c.ap; }
    }
    return bestF;
  }
  function candList() {
    const out = [];
    const dirs = [[-0.2, 0.9, 0], [-0.2, -0.9, 0], [-0.35, 0.7, 0], [-0.35, -0.7, 0],
                  [-0.2, 0, 0.9], [-0.2, 0, -0.9], [-0.35, 0, 0.7], [-0.35, 0, -0.7]];
    for (const d of dirs) for (const r of [45, 50, 55, 60]) for (const ap of [14, 12, 10])
      out.push({ dIn: nrm(d), r, ap });
    return out;
  }
  const CANDS = candList();
  const SIDES = [nrm([-0.2, 0.9, 0]), nrm([-0.2, -0.9, 0])];
  let fbCounter = 0;

  function fmvssPaint(scene) {
    const md = scene.modeD || {};
    const us = /^fmvss/.test(md.preset || '');
    const cut = us ? -0.30 : -0.57;
    const rise = us ? 1.1 : 0.6;
    function paint(H, V) {
      let I = 0;
      const add = (h0, v0, sh, sv, w) => { I += w * gauss(H - h0, sh) * gauss(V - v0, sv); };
      add(0.0, -0.86, 1.2, 0.4, 0.25);
      add(-3.5, -0.86, 1.6, 0.45, 0.2);
      add(-9, -2, 2.2, 0.7, 0.18);
      add(9, -2, 2.2, 0.7, 0.18);
      add(-12, -2, 2.4, 0.7, 0.14);
      add(12, -2, 2.4, 0.7, 0.14);
      add(-15, -2, 2.6, 0.7, 0.10);
      add(15, -2, 2.6, 0.7, 0.10);
      add(-20, -4, 3.5, 0.8, 0.05);
      add(20, -4, 3.5, 0.8, 0.05);
      I += 0.10 * gauss(V + 1.8, 1.6) * gauss(H, 26);
      if (us && H > 0) {
        I += 0.03 * gauss(H - 2, 1.5) * gauss(V - 1.2, 0.6);
        I += 0.02 * gauss(H - 0.5, 1.0) * gauss(V - 0.5, 0.4);
      }
      const cutLine = H <= 0 ? cut : Math.min(cut + rise * Math.max(0, H), us ? 1.1 : 0.6);
      if (V > cutLine) I = 0;
      if (I < 0) I = 0;
      if (I > 1) I = 1;
      return I;
    }
    const T = RF.Engine.designFrame(scene.target);
    const res = T.res | 0;
    const half = T.half, s = 2 * half / res;
    const c = scene.source.pos;
    const out = new Float64Array(res * res);
    let mx = 0;
    for (let j = 0; j < res; j++) {
      const vv = -half + (j + 0.5) * s;
      for (let i = 0; i < res; i++) {
        const u = -half + (i + 0.5) * s;
        const p = V.add(T.C, V.add(V.mul(T.tu, u), V.mul(T.tv, vv)));
        const d = nrm(sub(p, c));
        const [H, Vv] = RF.FarField.hvOf(d, md.conv || 'A');
        out[j * res + i] = paint(H, Vv);
        if (out[j * res + i] > mx) mx = out[j * res + i];
      }
    }
    if (mx > 0) for (let k = 0; k < out.length; k++) out[k] = +(out[k] / mx).toFixed(5);
    return Array.from(out);
  }
  function buildReflector(scene, env, keepOut, srcPos) {
    const paint = fmvssPaint(scene);
    const mscene = {
      source: scene.source, target: scene.target, envelope: scene.envelope,
      modeA: { paint, budget: Math.max(4, Math.min(400, (scene.limits && scene.limits.maxFacets) || 100)),
        facetType: 'curved', reflectivity: (scene.limits && scene.limits.reflectivity) || 0.9,
        minDistance: Math.max((scene.limits && scene.limits.minDistance) || 0, 2.0) },
    };
    const g = RF.ModeA.generate(mscene);
    const surf = (g && g.surfaces) || [];
    const kept = [], refl = mscene.modeA.reflectivity;
    for (const s of surf) {
      if (surfaceFits(s, env, keepOut, srcPos)) {
        s.group = s.group || 'A';
        s.optics = s.optics || { interaction: 'reflect', reflectivity: refl, twoSided: false };
        kept.push(s);
      }
    }
    return { surfaces: kept, report: g.report };
  }
  function buildShield(env, cutVdeg) {
    const surf = [];
    const frontX = env.center[0] + env.half[0];
    const topZ = Math.abs(env.center[2] + env.half[2]);
    const x = frontX - 8;
    const zEdge = x * Math.tan(cutVdeg * D2R);
    const zTop = Math.min(topZ - 5, zEdge + 90);
    if (!(zTop > zEdge + 6)) return surf;
    const Pz = 0.5 * (zEdge + zTop);
    const hy = 0.5 * (zTop - zEdge);
    const py = x * Math.tan(3.9 * D2R);
    const eu = [0, py, 0];
    const ev = [0, 0, hy];
    const fit = fitRect(env, [x, 0, Pz], eu, ev);
    if (!fit) return surf;
    const ex = [0, 0, -1], ey = [0, -1, 0];
    const pts = [[-fit.ev[2], -fit.eu[1]], [fit.ev[2], -fit.eu[1]], [fit.ev[2], fit.eu[1]], [-fit.ev[2], fit.eu[1]]].map((q) =>
      add(add([x, 0, Pz], mul(ex, q[0])), mul(ey, q[1])));
    surf.push({ type: 'plane', id: 'S-cutoff', group: 'M', P: [x, 0, Pz], n: [-1, 0, 0],
      clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'absorb' }, isShield: true });
    return surf;
  }
  function evaluateSpec(surfaces, tools, rays) {
    const res = tools.trace(surfaces, { rays: rays, spec: true });
    const spec = res.spec || {};
    let fails = 0;
    for (const r of (spec.rows || [])) if (r.verdict === 'fail') fails++;
    return { fails, score: spec.score || 0, n: spec.n || {}, rows: spec.rows };
  }
  function solve(input, settings, tools) {
    const scene = input;
    const md = scene.modeD || {};
    const us = /^fmvss/.test(md.preset || '');
    const env = scene.envelope;
    const keepOut = env.keepOut || 0;
    const srcPos = scene.source.pos.slice();
    const S = srcPos;
    const refl = (scene.limits && scene.limits.reflectivity) || 0.9;
    const dOut = (h, v) => RF.FarField.dirOf(h, v, md.conv || 'A');

    // ---- dedicated hot-spot facets: 2 per point, opposite sides, r=50, ap=14
    const hot = [
      { id: 'H1', h: 2, v: -1.5, n: 2 },   // 1.5D 2R  >=15000
      { id: 'H2', h: 1.3, v: -0.6, n: 2 }, // 0.6D 1.3R >=10000
      { id: 'H3', h: 3, v: -1.3, n: 2 },   // 1.3D 3R  >=10000 supp
      { id: 'H4', h: 4, v: -1.3, n: 2 },   // 1.3D 4R  >=8000 supp
      { id: 'H5', h: 0, v: -0.86, n: 2 },  // 0.86D V  >=4500
      { id: 'H6', h: -3.5, v: -0.86, n: 1 },// 0.86D 3.5L >=1800
    ];
    const hotSurfs = [];
    let placed = 0;
    const hotBudget = Math.max(6, Math.floor(((scene.limits && scene.limits.maxFacets) || 100) * 0.4));
    for (const h of hot) {
      let placedThis = 0;
      for (const dIn of SIDES) {
        if (placed >= hotBudget || placedThis >= h.n) break;
        const f = hotFacet(h.id + '-' + placedThis, S, dIn, dOut(h.h, h.v), 50, 14, env, keepOut, S, refl);
        if (!f) {
          const fb = placeBest(h.id + '-fb' + (fbCounter++), S, dOut(h.h, h.v), env, keepOut, S, refl, CANDS);
          if (fb) { hotSurfs.push(fb); placed++; placedThis++; }
        } else { hotSurfs.push(f); placed++; placedThis++; }
      }
    }

    // ---- ModeA fill
    const maxF = (scene.limits && scene.limits.maxFacets) || 100;
    const fillBudget = Math.max(4, maxF - hotSurfs.length);
    const fillScene = Object.assign({}, scene, { limits: Object.assign({}, scene.limits, { maxFacets: fillBudget }) });
    const reflFill = buildReflector(fillScene, env, keepOut, S);
    let surfaces = hotSurfs.concat(reflFill.surfaces);

    // ---- shield self-tune
    const cutCandidates = us ? [0.0, -0.1, -0.25, -0.4] : [-0.57, -0.4, -0.3];
    let best = null;
    const rays = 1000000;
    for (let i = 0; i < cutCandidates.length; i++) {
      const cutV = cutCandidates[i];
      const sh = buildShield(env, cutV);
      if (sh.length === 0) continue;
      const ev = evaluateSpec(surfaces.concat(sh), tools, rays);
      const quality = ev.fails * 1000 - ev.score;
      if (best === null || quality < best.quality) best = { cutV, surfaces: surfaces.concat(sh), ev, quality };
      if (tools.progress) tools.progress(0.3 + 0.55 * (i / cutCandidates.length));
    }
    const chosen = best || { surfaces };
    if (tools.trace && chosen.surfaces.length) chosen.finalEv = evaluateSpec(chosen.surfaces, tools, Math.min(2000000, rays * 2));
    const notes = [];
    notes.push('FMVSS LB2V: dedicated hot-spot facets + ModeA fill + self-tuned left cut-off shield');
    notes.push('hot facets ' + hotSurfs.length + ' fill facets ' + reflFill.surfaces.length);
    const ev = chosen.finalEv || chosen.ev;
    notes.push('cut-off V ' + (chosen.cutV === undefined ? 'n/a' : chosen.cutV.toFixed(2)) + ' fails ' + (ev ? ev.fails : '?') + ' specScore ' + (ev ? ev.score.toFixed(3) : '?'));
    return { surfaces: chosen.surfaces, notes: notes, extras: { report: reflFill.report, ev: ev } };
  }

  RF.Solvers.register({
    id: ID, name: 'FMVSS low beam', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 2 },
      { key: 'cutV', label: 'Cut-off height (deg V, down negative)', type: 'number', min: -2, max: 2, step: 0.1, default: 0 },
    ],
    solve,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
