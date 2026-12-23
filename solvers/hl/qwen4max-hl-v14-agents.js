/* Flux headlamp bench: qwen4max-hl-v14-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-hl-v14-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Halogen low-beam solver (FMVSS 108 LB2V). Edge-anchored faceted collimating reflector.
 * v8: main bowl = flat-left / stepped-right cut-off + hot spot; centre facets boost the h=0 column;
 * wide facets (h12 boosted) fill the far foreground; small dim facets light the sign band.
 * di=1e308 (deepCopy-safe collimating). Optional trace-based cut-off calibration (auto by focal
 * length). Adapts focal length to the housing and aims to the bulb position. See NOTES/ROADBLOCKS. */
(function () {
  'use strict';
  const RF = globalThis.RF;
  const V = RF.V, Geo = RF.Geo, D2R = Math.PI / 180;
  const INF = 1e308;

  function filamentPts(src, n) {
    const pts = [], L = src.length, r = src.radius, a = V.norm(src.axis || [1, 0, 0]);
    let u = V.basis(a)[0], v = V.cross(a, u);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = -L / 2 + L * t, ph = i * 2.399963229;
      pts.push(V.add(V.add(V.mul(a, x), V.mul(u, r * Math.cos(ph))), V.mul(v, r * Math.sin(ph))));
    }
    pts.push(V.mul(a, L / 2), V.mul(a, -L / 2));
    return pts;
  }
  function imageTop(P, aimH, src, pts, apR) {
    const S = src.pos, d = RF.FarField.dirOf(aimH, 0, 'A');
    const fq = Geo.facetQuadric(P, S, V.add(P, V.mul(d, 1000)), INF);
    const { ex, ey } = RF.Solver.facetFrame(fq, null);
    const ap = [[0, 0]]; for (let k = 0; k < 8; k++) { const a = k / 8 * 2 * Math.PI; ap.push([apR * Math.cos(a), apR * Math.sin(a)]); }
    let vmax = -1e9;
    for (const Sp0 of pts) {
      const Sp = V.add(S, Sp0);
      for (const [ax, ay] of ap) {
        const sp = RF.Solver.surfPoint(fq, P, ex, ey, ax, ay); if (!sp) continue;
        const hv = RF.FarField.hvOf(V.reflect(V.norm(V.sub(sp.X, Sp)), sp.n), 'A');
        if (isFinite(hv[1]) && hv[1] > vmax) vmax = hv[1];
      }
    }
    return vmax;
  }
  function cutAt(h, cutV, stepH, stepV) {
    if (h <= 0) return cutV;
    if (h <= stepH) return cutV + stepV * h / stepH;
    if (h <= stepH + 2) return cutV + stepV;
    return cutV + stepV * Math.max(0, 1 - (h - stepH - 2) / 6);
  }

  function solve(input, settings, tools) {
    const src = input.source, S = src.pos.slice(), env = input.envelope;
    const refl = input.limits.reflectivity, budget = input.limits.maxFacets;
    const cutV = settings.cutV, stepH = settings.stepH, stepV = settings.stepV;
    const signGain = settings.signGain;
    const pts = filamentPts(src, 90);
    const keep = Math.max(env.keepOut || 0, 1.5 * RF.Source.boundingRadius(src));
    const inside = (p) => Geo.envInside(env, p, 1e-6 * Math.max(...env.half)) && V.dist(p, S) >= keep * (1 - 1e-6);

    const backX = env.center[0] - env.half[0];
    let rEnv = 0;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1])
      rEnv = Math.max(rEnv, V.dist(S, [env.center[0] + sx * env.half[0], env.center[1] + sy * env.half[1], env.center[2] + sz * env.half[2]]));
    let f = Math.min(Math.max(12, S[0] - backX - 3), 0.45 * rEnv);
    const minTrans = Math.min(env.half[1], env.half[2]);
    f = Math.min(f, 0.30 * minTrans);
    f = Math.max(f, keep + 2);
    const rOf = (th) => 2 * f / (1 - Math.cos(th));
    const Pof = (thc, phc) => V.add(S, V.mul([Math.cos(thc), Math.sin(thc) * Math.cos(phc), Math.sin(thc) * Math.sin(phc)], rOf(thc)));

    function makeFacet(P, hAim, vAim, th0, th1, ph0, ph1, clipScale, id) {
      if (!inside(P)) return null;
      const d = RF.FarField.dirOf(hAim, vAim, 'A');
      const Z = V.add(P, V.mul(d, 25000));
      const fq = Geo.facetQuadric(P, S, Z, INF);
      const cornerDirs = [[th0, ph0], [th0, ph1], [th1, ph1], [th1, ph0]].map(([t, p]) =>
        [Math.cos(t), Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p)]);
      const k = V.dot(fq.n, V.sub(P, S));
      let pts3 = cornerDirs.map((dd) => { const den = V.dot(fq.n, dd); return den < 0 ? V.add(S, V.mul(dd, k / den)) : null; });
      if (pts3.some((p) => !p)) return null;
      if (clipScale !== 1) pts3 = pts3.map((p) => V.add(P, V.mul(V.sub(p, P), clipScale)));
      if (pts3.some((p) => !inside(p))) {
        pts3 = pts3.map((p) => V.add(P, V.mul(V.sub(p, P), 0.7)));
        if (pts3.some((p) => !inside(p))) return null;
      }
      return { type: 'facet', id, P, S0: S.slice(), Z, flat: false, di: INF,
        clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
    }

    const nTh = 8, nPh = 12, thMin = settings.thMin * D2R;
    const nWide = 8, nSign = 10, nCtr = 4, mainBudget = budget - nWide - nSign - nCtr;
    const descs = [];
    for (let i = 0; i < nTh && descs.length < mainBudget; i++) {
      const th0 = thMin + (Math.PI - thMin) * i / nTh, th1 = thMin + (Math.PI - thMin) * (i + 1) / nTh, thc = 0.5 * (th0 + th1);
      for (let j = 0; j < nPh && descs.length < mainBudget; j++) {
        const ph0 = 2 * Math.PI * j / nPh, ph1 = 2 * Math.PI * (j + 1) / nPh, phc = 0.5 * (ph0 + ph1);
        const hAim = 8 * Math.cos(phc);
        const clipScale = (Math.abs(Math.sin(phc)) > 0.7 && Math.abs(hAim) > 2) ? settings.fore : 1;
        const apR = 0.5 * Math.max(th1 - th0, (ph1 - ph0) * Math.sin(thc)) * rOf(thc);
        const top = imageTop(Pof(thc, phc), hAim, src, pts, Math.min(apR, 12));
        descs.push({ thc, phc, th0, th1, ph0, ph1, hAim, clipScale, top, off: 0 });
      }
    }
    function buildMain() {
      const out = []; let k = 0;
      for (const d of descs) {
        const vAim = cutAt(d.hAim, cutV, stepH, stepV) - d.top + d.off;
        const fc = makeFacet(Pof(d.thc, d.phc), d.hAim, vAim, d.th0, d.th1, d.ph0, d.ph1, d.clipScale, 'F' + (k++));
        if (fc) out.push(fc);
      }
      return out;
    }
    function buildExtra(startId) {
      const out = []; let id = startId;
      // centre hot-spot facets: boost the h=0 column (0.86D V) without lighting h=4 foreground
      const ctr = [[90, 0], [270, 0], [78, 0], [282, 0]];
      for (const [phd, h] of ctr) {
        const phc = phd * D2R, thc = 95 * D2R;
        const P = Pof(thc, phc);
        const top = imageTop(P, h, src, pts, 8);
        const fc = makeFacet(P, h, cutV - top, thc - 7 * D2R, thc + 7 * D2R, phc - 11 * D2R, phc + 11 * D2R, 1, 'C' + (id++));
        if (fc) out.push(fc);
      }
      for (let k = 0; k < nWide; k++) {
        const side = k < nWide / 2 ? 1 : -1;
        const hAim = side * (12 + 3 * (k % (nWide / 2)));
        const phc = (side > 0 ? 90 : 270) * D2R + (k % 2 ? 18 : -18) * D2R;
        const thc = (95 + 8 * (k % 4)) * D2R;
        const P = Pof(thc, phc);
        const top = imageTop(P, hAim, src, pts, 8);
        const wg = settings.wideGain * (k % (nWide / 2) === 0 ? 1.6 : 1);
        const fc = makeFacet(P, hAim, cutV - top, thc - 6 * D2R, thc + 6 * D2R, phc - 10 * D2R, phc + 10 * D2R, wg, 'W' + (id++));
        if (fc) out.push(fc);
      }
      const signTargets = [[-8, 3.0, 1.6], [-5, 1.9, 1.8], [-5, 0.0, 1.3], [-8, 0.0, 1.3], [8, 3.4, 1.8], [4, 1.9, 1.0], [2, 0.9, 0.9], [1.5, 0.6, 0.9], [3, 0.7, 0.9], [2.5, 1.4, 1.1]];
      for (let k = 0; k < signTargets.length; k++) {
        const [h, v, g] = signTargets[k];
        const phc = (h >= 0 ? 180 : 270) * D2R + (k % 2 ? (h >= 0 ? 22 : 15) : (h >= 0 ? -22 : -15)) * D2R;
        const thc = (100 + (k - 5) * 4) * D2R;
        const P = Pof(thc, phc);
        if (!inside(P)) continue;
        const d = RF.FarField.dirOf(h, v, 'A');
        const Z = V.add(P, V.mul(d, 25000));
        const fq = Geo.facetQuadric(P, S, Z, INF);
        const { ex, ey } = RF.Solver.facetFrame(fq, null);
        const a = signGain * g * (f / 19);
        const pts3 = [[-a * 0.6, -a], [a * 0.6, -a], [a * 0.6, a], [-a * 0.6, a]].map(([x, y]) => V.add(P, V.add(V.mul(ex, x), V.mul(ey, y))));
        if (pts3.some((p) => !inside(p))) continue;
        out.push({ type: 'facet', id: 'S' + (id++), P, S0: S.slice(), Z, flat: false, di: INF,
          clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } });
      }
      return out;
    }
    // calibrate the left cut-off: trace vertical scans, shift each left facet so its edge lands on cutV
    const calib = settings.calib >= 0 ? (settings.calib | 0) : (f < 21 ? 2 : 0);
    if (calib > 0 && tools && tools.trace) {
      const hs = [-0.5, -1, -1.5, -2, -2.5, -3, -3.5, -4];
      const vs = []; for (let v = cutV - 1.0; v <= cutV + 0.7 + 1e-9; v += 0.05) vs.push(+v.toFixed(3));
      const probe = []; hs.forEach((h) => vs.forEach((v) => probe.push([h, v])));
      for (let it = 0; it < calib; it++) {
        const main = buildMain(); const all = main.concat(buildExtra(main.length));
        let r; try { r = tools.trace(all, { rays: 1500000, seed: 12345, spec: true, probe }); } catch (e) { break; }
        if (!r || !r.spec || !r.spec.probe) break;
        const edges = hs.map((h, hi) => {
          const I = vs.map((v, vi) => r.spec.probe[hi * vs.length + vi].cd);
          const top = Math.max(...I); let best = -1, bv = cutV;
          for (let q = 0; q + 2 < vs.length; q++) { const a = I[q], b = I[q + 2]; if (a > 0.02 * top && b > 0) { const g = Math.log10(a / b); if (g > best) { best = g; bv = vs[q] + 0.05; } } }
          return bv;
        });
        const offAt = (h) => {
          if (h <= hs[0]) return edges[0] - cutV;
          if (h >= hs[hs.length - 1]) return edges[edges.length - 1] - cutV;
          for (let q = 0; q + 1 < hs.length; q++) if (h >= hs[q] && h <= hs[q + 1]) { const t = (h - hs[q]) / (hs[q + 1] - hs[q]); return (edges[q] * (1 - t) + edges[q + 1] * t) - cutV; }
          return 0;
        };
        for (const d of descs) if (d.hAim < 0.2) d.off -= 0.5 * offAt(d.hAim);
      }
    }
    const surfaces = buildMain();
    for (const s of buildExtra(surfaces.length)) surfaces.push(s);
    return { surfaces, needs: { bounces: 1 }, notes: ['v8 f=' + f.toFixed(1) + ' n=' + surfaces.length] };
  }

  RF.Solvers.register({
    id: 'hl-lowbeam', name: 'Halogen low beam', version: '0.8', modes: ['paint'],
    settings: [
      { key: 'cutV', label: 'Cut-off height left (deg)', type: 'number', min: -1, max: 0.5, step: 0.05, default: -0.2 },
      { key: 'stepH', label: 'Right step width (deg)', type: 'number', min: 0.5, max: 6, step: 0.5, default: 2 },
      { key: 'stepV', label: 'Right step height (deg)', type: 'number', min: 0, max: 3, step: 0.1, default: 0.7 },
      { key: 'fore', label: 'Foreground facet scale', type: 'number', min: 0.4, max: 1, step: 0.05, default: 0.7 },
      { key: 'wideGain', label: 'Wide facet scale', type: 'number', min: 0.6, max: 1.6, step: 0.05, default: 1.05 },
      { key: 'thMin', label: 'Bowl rim angle (deg)', type: 'number', min: 45, max: 75, step: 1, default: 60 },
      { key: 'signGain', label: 'Sign facet half-size (mm)', type: 'number', min: 1, max: 10, step: 0.5, default: 2.2 },
      { key: 'calib', label: 'Cut-off calibration passes (-1 auto)', type: 'number', min: -1, max: 4, step: 1, default: -1 },
    ],
    solve(input, settings, tools) { return solve(input, settings, tools); }
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
