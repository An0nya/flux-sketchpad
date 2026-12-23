/* Flux headlamp bench: qwen4max-hl-v14-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-hl-v14-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* hl-mosaic: faceted reflector low beam for single-filament halogen bulbs (FMVSS LB2V).
 * Bowl of paraboloid facets around the bulb (theta 75-178 deg from +x). Each facet steers its
 * captured flux to a far-field aim chosen greedily against a target intensity map. Blur kernels
 * are sampled from the filament capsule reflected at the facet centre (captures the axial-coil
 * blur of top/bottom facets and the sharpness of side facets). Tiny dedicated facets light the
 * sign points above the cut-off. Cap shadow respected. */
RF.Solvers.register({
  id: 'hl-mosaic', name: 'HL mosaic reflector', version: '1.0', modes: ['paint'],
  settings: [
    { key: 'cutV', label: 'Cut-off aim (deg V)', type: 'number', min: -1.5, max: 0.5, step: 0.05, default: -0.45 },
    { key: 'peakCd', label: 'Target peak (cd)', type: 'number', min: 5000, max: 40000, step: 500, default: 24000 },
    { key: 'refine', label: 'Trace-refine passes', type: 'range', min: 0, max: 4, step: 1, default: 1 },
  ],
  solve(input, settings, tools) {
    const V = RF.V, Geo = RF.Geo, FF = RF.FarField, D2R = Math.PI / 180;
    const src = input.source, S = src.pos.slice();
    const L = src.length || 4.5, rad = src.radius || 0.7, power = src.power || 1350;
    const env = input.envelope, keep = env.keepOut || 5;
    const refl = input.limits.reflectivity, budget = input.limits.maxFacets;
    const conv = (input.spec && input.spec.conv) || 'A';
    const cutV = settings.cutV, peakCd = settings.peakCd;
    const notes = [];

    let cap = null;
    for (const f of (input.fixed || [])) {
      if (f.optics && f.optics.interaction === 'absorb' && f.clip && f.clip.kind === 'disc')
        cap = { p: f.P.slice(), r: f.clip.r };
    }
    const capClear = (P, a) => {
      if (!cap) return true;
      if (a[0] <= 1e-6) return true;
      const t = (cap.p[0] - P[0]) / a[0];
      if (t <= 0) return true;
      const hy = P[1] + t * a[1] - cap.p[1], hz = P[2] + t * a[2] - cap.p[2];
      return Math.hypot(hy, hz) > cap.r + 0.7;
    };
    const distTo = (u) => Geo.envInterval(env, S, u)[1];
    const dirOf = (th, ph) => [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];

    // ---- bowl tiling
    const rings = [75, 90, 105, 125, 150].map((d) => d * D2R);
    const naz = [24, 24, 12, 10];
    const tiles = [];
    for (let i = 0; i < rings.length - 1; i++) {
      const ta = rings[i], tb = rings[i + 1], tc = (ta + tb) / 2, n = naz[i];
      for (let j = 0; j < n; j++) {
        const pa = 2 * Math.PI * j / n, pb = 2 * Math.PI * (j + 1) / n;
        tiles.push({ ta, tb, pa, pb, th: tc, ph: (pa + pb) / 2 });
      }
    }
    for (const t of tiles) {
      t.u = dirOf(t.th, t.ph);
      t.f = Math.max(keep + 2, (distTo(t.u) - 1.5) / 1.25);
      t.P = V.madd(S, t.u, t.f);
      t.dOm = (Math.cos(t.ta) - Math.cos(t.tb)) * (t.pb - t.pa);
      t.flux = refl * power * t.dOm / (4 * Math.PI);
      t.rear = t.th > 125 * D2R;
      t.blockR = 0.55 * Math.sqrt(t.dOm) * t.f;
    }
    // beams must not cross other facets: sphere approximation at each tile centre
    const clearPath = (P, a, skip) => {
      for (let j = 0; j < tiles.length; j++) {
        if (j === skip) continue;
        const t = tiles[j];
        const ox = t.P[0] - P[0], oy = t.P[1] - P[1], oz = t.P[2] - P[2];
        const tt = ox * a[0] + oy * a[1] + oz * a[2];
        if (tt <= 0) continue;
        if (ox * ox + oy * oy + oz * oz - tt * tt < t.blockR * t.blockR) return false;
      }
      return true;
    };

    // ---- target intensity (cd): smooth sum, satisfies every min with margin
    const fw = Math.max(1, Math.min(1.8, tiles[0].f / 75)); // beam-sharpness scale vs H11 reference
    const G = (h, v, h0g, v0g, sh, sv) => Math.exp(-(((h - h0g) / (sh * fw)) ** 2) / 2 - (((v - v0g) / (sv * fw)) ** 2) / 2);
    const It = (h, v) => {
      let I = peakCd * G(h, v, 1.6, -0.8, 2.3, 0.6);
      I += 9000 * G(h, v, 2, -1.4, 2.0, 0.7);
      const vw = Math.exp(-(((v + 1.5) / 1.0) ** 2) / 2);
      const hw = 1 / (1 + Math.exp(-(h + 13) / 2)) * 1 / (1 + Math.exp((h - 13) / 2));
      I += 4200 * vw * hw;
      I += 5000 * G(h, v, -5.5, -0.8, 2.2, 0.5); // left reach under the cut-off
      I += 2600 * Math.exp(-(((v + 2) / 0.8) ** 2) / 2) / (1 + Math.exp(-(Math.abs(h) - 16) / 1.5)); // 2D shelf
      I += 2000 * G(h, v, -12, -2, 2, 0.7) + 2000 * G(h, v, 12, -2, 2, 0.7);
      I += (600 * fw) * Math.exp(-(((v + 3.1) / 0.9) ** 2) / 2) / (1 + (h / 22) ** 4) * (1 - 0.85 * G(h, v, 4, -3.6, 3, 1.2)); // foreground, notched at 4D4R
      return I;
    };
    // regulation max map (cd): heavy penalty above these
    const Mt = (h, v) => {
      if (v >= 9.9 && v <= 12.1 && Math.abs(h) <= 20) return 125;
      if (v >= 1.4 && v <= 1.6 && h >= 1 && h <= 20) return 1400;
      if (v >= 0.9 && v <= 1.1 && h <= -1.5 && h >= -20) return 700;
      if (v >= 0.4 && v <= 0.6) { if (h <= -1.5 && h >= -20) return 1000; if (h >= 1 && h <= 3) return 2700; }
      if (Math.abs(h - 4) < 0.6 && Math.abs(v + 4) < 0.6) return 12500;
      if (Math.abs(h + 3.5) < 0.6 && Math.abs(v + 0.86) < 0.6) return 12000;
      return Infinity;
    };
    const h0 = -24, h1 = 24, v0 = -5.5, v1 = 5, dh = 0.5, dv = 0.25;
    const nh = Math.round((h1 - h0) / dh) + 1, nv = Math.round((v1 - v0) / dv) + 1;
    const need = new Float64Array(nh * nv), om = new Float64Array(nh * nv), mx = new Float64Array(nh * nv), cur = new Float64Array(nh * nv);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) {
      const h = h0 + i * dh, v = v0 + j * dv;
      need[j * nh + i] = It(h, v);
      mx[j * nh + i] = Mt(h, v);
      om[j * nh + i] = dh * D2R * Math.cos(v * D2R) * dv * D2R;
    }
    // per-tile blocked-aim mask (cap + cross-facet clearance)
    for (let ti = 0; ti < tiles.length; ti++) {
      const t = tiles[ti];
      const m = new Uint8Array(nh * nv);
      for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) {
        const a = FF.dirOf(h0 + i * dh, v0 + j * dv, conv);
        if (!capClear(t.P, a) || !clearPath(t.P, a, ti)) m[j * nh + i] = 1;
      }
      t.block = m;
    }

    // ---- filament samples for blur kernels
    const fil = [];
    for (let i = 0; i < 5; i++) {
      const x = -L / 2 + L * i / 4, wAx = (i === 0 || i === 4) ? 1.3 : 1;
      for (let j = 0; j < 6; j++) {
        const ph = 2 * Math.PI * j / 6;
        fil.push({ q: [S[0] + x, S[1] + rad * Math.cos(ph), S[2] + rad * Math.sin(ph)], w: wAx });
      }
    }
    const kernelOf = (t, a, h, v) => {
      const n = V.norm(V.add(V.norm(V.sub(S, t.P)), a));
      let m0 = 0, mh = 0, mv = 0, vh = 0, vv = 0;
      for (const s of fil) {
        const d = V.norm(V.sub(t.P, s.q));
        const r = V.sub(d, V.mul(n, 2 * V.dot(d, n)));
        const hv = FF.hvOf(r, conv);
        m0 += s.w; mh += s.w * hv[0]; mv += s.w * hv[1];
        vh += s.w * hv[0] * hv[0]; vv += s.w * hv[1] * hv[1];
      }
      mh /= m0; mv /= m0;
      let sh = Math.sqrt(Math.max(1e-6, vh / m0 - mh * mh)), sv = Math.sqrt(Math.max(1e-6, vv / m0 - mv * mv));
      const ap = Math.sqrt(t.dOm) * t.f;
      const def = (L / 2) * ap / (t.f * t.f) / D2R / 2;
      sh = Math.hypot(sh, def); sv = Math.hypot(sv, def);
      return { sh: Math.max(0.15, sh), sv: Math.max(0.15, sv), ic: Math.round((mh - h) / dh), jc: Math.round((mv - v) / dv) };
    };

    // ---- phase 0: explicit cut-off row with the sharpest side facets (uniform edge for inclination)
    const aims = new Array(tiles.length).fill(null);
    const used = new Array(tiles.length).fill(false);
    const sideSharp = tiles.map((t, i) => ({ t, i }))
      .filter((x) => !x.t.rear && Math.abs(Math.cos(x.t.ph)) > 0.5 && x.t.th < 106 * D2R)
      .sort((a, b) => b.t.f - a.t.f);
    const signTh = (distTo(dirOf(78 * D2R, 0)) > 110 ? 72 : 78) * D2R; // big envelopes need signs further forward
    const cutHs = [-5, -3.5, -2, -0.5, 1];
    for (const h of cutHs) {
      const cv = h >= 1 ? cutV - 0.25 : cutV; // right cut-off slightly lower: less spill into 0.5U 1-3R
      const a = FF.dirOf(h, cv, conv);
      let pick = null;
      for (const x of sideSharp) {
        if (used[x.i]) continue;
        if (!capClear(x.t.P, a) || !clearPath(x.t.P, a, x.i)) continue;
        const k = kernelOf(x.t, a, h, cv);
        if (k.sv > 0.65) continue;
        if (!pick || k.sv < pick.k.sv) pick = { x, k };
      }
      if (!pick) { // fallback: sharpest available
        for (const x of sideSharp) {
          if (used[x.i] || !capClear(x.t.P, a) || !clearPath(x.t.P, a, x.i)) continue;
          const k = kernelOf(x.t, a, h, cv);
          if (!pick || k.sv < pick.k.sv) pick = { x, k };
        }
      }
      if (!pick) continue;
      used[pick.x.i] = true;
      if (h >= 1) { // quarter tile: less flux, weaker tail into 0.5U 1-3R
        const t = pick.x.t, hth = (t.tb - t.ta) / 4, hph = (t.pb - t.pa) / 4;
        t.ta = t.th - hth; t.tb = t.th + hth; t.pa = t.ph - hph; t.pb = t.ph + hph;
        t.dOm /= 4; t.flux /= 4; t.blockR /= 2;
      }
      aims[pick.x.i] = [h, cv];
      // subtract its contribution from need
      const k = pick.k, F = pick.x.t.flux;
      const rh = Math.ceil(3 * k.sh / dh), rv = Math.ceil(3 * k.sv / dv);
      const ic = Math.round((h - h0) / dh) + k.ic, jc = Math.round((cv - v0) / dv) + k.jc;
      let norm = 0; const vals = [];
      for (let jj = -rv; jj <= rv; jj++) for (let ii = -rh; ii <= rh; ii++) {
        const i = ic + ii, j = jc + jj;
        if (i < 0 || i >= nh || j < 0 || j >= nv) continue;
        const g = Math.exp(-(((ii * dh) / k.sh) ** 2) / 2 - (((jj * dv) / k.sv) ** 2) / 2);
        vals.push([j * nh + i, g]); norm += g * om[j * nh + i];
      }
      for (const [idx, g] of vals) { const c = F * g / norm; need[idx] -= c; cur[idx] += c; }
    }

    // ---- hotspot row: dedicated facets just under the cut-off (0.6D 1.3R / 0.86D V / 1.5D 2R)
    const hotAims = [[2, -1.5], [2.2, -1.5], [1.3, -0.65], [0.3, -0.8], [2.5, -1.4], [1.6, -1.0], [3, -1.3]];
    for (const [h, v] of hotAims) {
      const a = FF.dirOf(h, v, conv);
      let pick = null;
      for (const x of sideSharp) {
        if (used[x.i]) continue;
        if (!capClear(x.t.P, a) || !clearPath(x.t.P, a, x.i)) continue;
        const k = kernelOf(x.t, a, h, v);
        if (k.sv > 0.8) continue;
        if (!pick || k.sv < pick.k.sv) pick = { x, k };
      }
      if (!pick) continue;
      used[pick.x.i] = true;
      aims[pick.x.i] = [h, v];
      const k = pick.k, F = pick.x.t.flux;
      const rh = Math.ceil(3 * k.sh / dh), rv = Math.ceil(3 * k.sv / dv);
      const ic = Math.round((h - h0) / dh) + k.ic, jc = Math.round((v - v0) / dv) + k.jc;
      let norm = 0; const vals = [];
      for (let jj = -rv; jj <= rv; jj++) for (let ii = -rh; ii <= rh; ii++) {
        const i = ic + ii, j = jc + jj;
        if (i < 0 || i >= nh || j < 0 || j >= nv) continue;
        const g = Math.exp(-(((ii * dh) / k.sh) ** 2) / 2 - (((jj * dv) / k.sv) ** 2) / 2);
        vals.push([j * nh + i, g]); norm += g * om[j * nh + i];
      }
      if (norm > 0) for (const [idx, g] of vals) { const c = F * g / norm; need[idx] -= c; cur[idx] += c; }
    }
    // ---- pre-deposit sign micro-facet contributions so the greedy respects their maxima
    const signDefs = [
      [-8, 4, 110], [8, 4, 110], [-4, 2, 240], [-4, 0, 240], [-8, 0, 120],
      [1.5, 1.55, 260], [2.5, 1.55, 260],
      [1.5, 0.42, 420], [2.5, 0.42, 420],
    ];
    const signK = [];
    for (let si = 0; si < signDefs.length; si++) {
      const [h, v, cd] = signDefs[si];
      const side = (si % 2 === 0) ? 1 : -1;
      const th = signTh, ph = side * (2 + 3 * (si >> 1)) * D2R;
      const u = dirOf(th, ph);
      const a = FF.dirOf(h, v, conv);
      const fEst = Math.max(keep + 2, distTo(u) - 8);
      const tt = { th, ph, u, P: V.madd(S, u, fEst), f: fEst, dOm: 0.0004 };
      const k = kernelOf(tt, a, h, v);
      const omK = 2 * Math.PI * (k.sh * D2R) * (k.sv * D2R);
      const F = cd * omK * (fw > 1.2 ? 2.6 : 1.7);
      signK.push({ k, F });
      const rh = Math.ceil(3 * k.sh / dh), rv = Math.ceil(3 * k.sv / dv);
      const ic = Math.round((h - h0) / dh) + k.ic, jc = Math.round((v - v0) / dv) + k.jc;
      let norm = 0; const vals = [];
      for (let jj = -rv; jj <= rv; jj++) for (let ii = -rh; ii <= rh; ii++) {
        const i = ic + ii, j = jc + jj;
        if (i < 0 || i >= nh || j < 0 || j >= nv) continue;
        const g = Math.exp(-(((ii * dh) / k.sh) ** 2) / 2 - (((jj * dv) / k.sv) ** 2) / 2);
        vals.push([j * nh + i, g]); norm += g * om[j * nh + i];
      }
      if (norm > 0) for (const [idx, g] of vals) { const c = F * g / norm; need[idx] -= c; cur[idx] += c; }
    }

    // ---- greedy aim assignment (main beam)
    const order = tiles.map((t, i) => i).filter((i) => !used[i]).sort((a, b) => tiles[b].f - tiles[a].f);
    const gridA = [];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) gridA.push([h0 + i * dh, v0 + j * dv]);
    for (const ti of order) {
      const t = tiles[ti];
      let best = null;
      for (let j = 0; j < nv; j++) { for (let i = 0; i < nh; i++) {
        const h = h0 + i * dh, v = v0 + j * dv;
        if (v > cutV || v < -5.2) continue;
        if (t.block[j * nh + i]) continue;
        if (t.rear && (h < 10 || h > 20)) continue; // rear facets: right foreground only (big blur)
        if (t.rear && (v > (fw > 1.2 ? -3.4 : -3.1) || v < (fw > 1.2 ? -3.75 : -3.5))) continue;
        if (!t.rear && Math.abs(Math.cos(t.ph)) <= 0.5 && v > -2.9 && h < 4) continue; // left/centre top-bottom: tails stay low
        if (!t.rear && Math.abs(Math.cos(t.ph)) <= 0.5 && v > -1.5) continue;
        if (v < -3.75) continue;
        const a = FF.dirOf(h, v, conv);
        const k = kernelOf(t, a, h, v);
        const ksv = k.sv * 1.25, ksh = k.sh * 1.15; // conservative tails
        if (v > -1.5 && ksv > 0.6) continue; // cut-off region: sharp facets only
        if (v > -2.5 && ksv > 0.9) continue;
        let cap = 0, over = 0, overUp = 0;
        const rh = Math.ceil(3 * ksh / dh), rv = Math.ceil(3 * ksv / dv);
        const ic = Math.round((h - h0) / dh) + k.ic, jc = Math.round((v - v0) / dv) + k.jc;
        let norm = 0; const vals = [];
        for (let jj = -rv; jj <= rv; jj++) for (let ii = -rh; ii <= rh; ii++) {
          const i = ic + ii, j = jc + jj;
          if (i < 0 || i >= nh || j < 0 || j >= nv) continue;
          const g = Math.exp(-(((ii * dh) / ksh) ** 2) / 2 - (((jj * dv) / ksv) ** 2) / 2);
          vals.push([j * nh + i, g, v0 + j * dv]); norm += g * om[j * nh + i];
        }
        if (!(norm > 0)) continue;
        const F = t.flux;
        for (const [idx, g, vv] of vals) {
          const c = F * g / norm, nd = Math.max(need[idx], 0);
          cap += Math.min(nd, c) * om[idx];
          const o = Math.max(0, c - nd);
          if (vv > cutV) overUp += o * om[idx]; else over += o * om[idx];
          const tot = cur[idx] + c;
          if (tot > mx[idx]) over += 40 * (tot - mx[idx]) * om[idx];
        }
        const score = cap - 0.6 * over - 4 * overUp;
        if (!best || score > best.score) best = { score, h, v, vals, norm };
      }
      }
      if (!best) continue;
      aims[ti] = [best.h, best.v];
      for (const [idx, g] of best.vals) { const c = t.flux * g / best.norm; need[idx] -= c; cur[idx] += c; }
    }

    // ---- surface builder
    const surfaces = [];
    const buildFacet = (id, t, h, v, fOffset) => {
      const a = FF.dirOf(h, v, conv);
      const Z = V.madd(S, a, 1e6);
      const cornerDirs = [[t.ta, t.pa], [t.tb, t.pa], [t.tb, t.pb], [t.ta, t.pb]].map(([th, ph]) => dirOf(th, ph));
      let fmax = Infinity;
      const ua = 1 - V.dot(t.u, a);
      for (const d of cornerDirs) fmax = Math.min(fmax, distTo(d) * (1 - V.dot(d, a)) / ua);
      const f = Math.max(keep + 2, fmax - 1.5 - (fOffset || 0));
      const P = V.madd(S, t.u, f);
      const cq = Geo.facetQuadric(P, S, Z, 1e300);
      const onQuadric = (dirs) => dirs.map((d) => {
        const roots = Geo.quadricRay(cq.A, cq.b, P, S, d).filter((x) => x > 0);
        if (!roots.length) return null;
        return V.madd(S, d, Math.min(...roots));
      });
      let corners = onQuadric(cornerDirs);
      const fits = (cs) => cs.every((p) => p && Geo.envInside(env, p, -1e-4) && V.dist(p, S) >= keep);
      if (!fits(corners)) {
        let ok = false;
        for (let s = 0.9; s >= 0.3 && !ok; s -= 0.1) {
          const hth = (t.tb - t.ta) / 2 * s, hph = (t.pb - t.pa) / 2 * s;
          const cs = onQuadric([[t.th - hth, t.ph - hph], [t.th + hth, t.ph - hph], [t.th + hth, t.ph + hph], [t.th - hth, t.ph + hph]].map(([th, ph]) => dirOf(th, ph)));
          if (fits(cs)) { corners = cs; ok = true; }
        }
        if (!ok) return null;
      }
      return {
        type: 'facet', id, P, S0: S.slice(), Z, flat: false, di: 1e300,
        clip: { kind: 'poly', pts3: corners },
        optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
        info: { aim: [h, v], f, th: t.th / D2R, ph: t.ph / D2R, flux: refl * power * (Math.cos(t.ta) - Math.cos(t.tb)) * (t.pb - t.pa) / (4 * Math.PI) },
      };
    };
    let placed = 0, cornerFail = 0;
    tiles.forEach((t, ti) => {
      if (!aims[ti] || placed >= budget) return;
      const s = buildFacet('R' + ti, t, aims[ti][0], aims[ti][1]);
      if (!s) { cornerFail++; return; }
      surfaces.push(s); placed++;
    });

    // ---- sign micro-facets above the cut-off (forward-side positions clear the cap)
    let si = 0;
    for (const [h, v, cd] of signDefs) {
      if (placed >= budget) break;
      const side = (si % 2 === 0) ? 1 : -1; // left / right
      const th = signTh, ph = side * (2 + 3 * (si >> 1)) * D2R;
      const u = dirOf(th, ph);
      const a = FF.dirOf(h, v, conv);
      const { k, F } = signK[si];
      const dOm = 4 * Math.PI * F / (refl * power);
      const half = Math.sqrt(dOm) / 2;
      const t = { ta: th - half, tb: th + half, pa: ph - half, pb: ph + half, th, ph, u };
      const s = buildFacet('S' + si, t, h, v, signTh < 75 * D2R ? 0 : 6);
      si++;
      if (!s) { cornerFail++; continue; }
      if (!capClear(s.P, a) || !clearPath(s.P, a, -1)) continue;
      surfaces.push(s); placed++;
    }
    notes.push('placed ' + placed + ' facets (cornerFail ' + cornerFail + '), capture ' + Math.round(100 * tiles.reduce((s, t) => s + t.dOm, 0) / (4 * Math.PI)) + '%');

    if (settings.refine > 0 && surfaces.length) {
      const tr = tools.trace(surfaces, { rays: 400000, spec: true });
      if (tr.spec) notes.push('pilot: ' + tr.spec.n.pass + ' pass / ' + tr.spec.n.fail + ' fail / ' + tr.spec.n.unsure + ' unsure; fails: ' + tr.spec.rows.filter((r) => r.verdict === 'fail').map((r) => r.name + '=' + Math.round(r.value) + (r.isMin ? '<' : '>') + r.bound).join(', '));
    }
    return { surfaces, notes };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
