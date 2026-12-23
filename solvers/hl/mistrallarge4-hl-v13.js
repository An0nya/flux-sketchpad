/* Flux headlamp bench: mistrallarge4-hl-v13's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-mistrallarge4-hl-v13--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — US low-beam (FMVSS 108 LB2V style) reflector solver for Flux, spec mode.
 *
 * Idea: tile the housing shell (seen from the filament) with curved facets, one per (θ-band × h-column)
 * cell of direction space. Each facet is a paraboloid (di = 1e300, focus = filament, axis = its aim), so
 * every ray from the filament that hits it — anywhere on the facet — leaves parallel to the aim: the
 * facet's far-field tile is just the filament's image (a small box ≈ (L/r) × (2R/r) deg) at the aim.
 * Facet SIZE is therefore free: a big cell collects more flux into the same pixel. The cell is placed
 * with P on the cell corner nearest the aim direction, pulled in by min(shell)/shell(P) so the whole
 * paraboloid patch stays inside the envelope; corner directions are shared with neighbouring cells, so
 * facets tile the shell exactly with no gaps and no self-shadowing.
 *
 * The beam is a mosaic of these boxes: a row of facets whose box TOPS all sit on the cut-off line makes a
 * knife-edge cut-off (steep gradient G, straight inclination); rows aimed at the FMVSS test points put
 * light where the spec wants it. h of a column maps to facet azimuth via h = H·sin φ (both y-mirrored
 * sides aim the same h, doubling the flux per beam cell). Deterministic: no clock, no randomness.
 */
(function () {
'use strict';
const D2R = Math.PI / 180;
const V = RF.V, Geo = RF.Geo, FF = RF.FarField;

function uOf(th, ph) { const c = Math.cos(th), s = Math.sin(th); return [c, s * Math.cos(ph), s * Math.sin(ph)]; }
function firstHit(G, o, d) {
  let best = Infinity;
  for (let k = 0; k < G.n; k++) {
    const t = Geo.intersect(G.D, G.poly, k, o[0], o[1], o[2], d[0], d[1], d[2], 1e-9, Infinity);
    if (t >= 0 && t < best) best = t;
  }
  return best;
}

RF.Solvers.register({
  id: 'lowbeam-facets', name: 'Low-beam facet reflector', version: '0.3', modes: ['paint'],
  settings: [
    { key: 'vergK', label: 'Hot-facet vergence (fraction of 1/2f)', type: 'number', min: 0, max: 1.5, step: 0.05, default: 0, help: 'output vergence vg = vergK/(r(1+cos)) on every facet: converges the beam, shrinking the far-field pixel (spread = delta*(1/f - vg))' },
    { key: 'cutQ', label: 'CUT-anchor quantile', type: 'number', min: 0.9, max: 1, step: 0.005, default: 0.999, help: 'quantile used to anchor CUT columns (edge sharpness)' },
    { key: 'topQ', label: 'Top-anchor quantile', type: 'number', min: 0.9, max: 1, step: 0.005, default: 0.97, help: 'which quantile of the sampled pixel v-distribution the top-anchored facets put at their target line' },
    { key: 'cutV', label: 'Cut-off V (deg)', type: 'number', min: -3, max: 1, step: 0.05, default: -0.35, help: 'left-side cut-off line; box tops of all h<=-1 facets sit here' },
    { key: 'clipShrink', label: 'Clip quad scale', type: 'number', min: 0.3, max: 1.6, step: 0.05, default: 1, help: 'scale the facet clip quad about its centroid (<1 less flare, >1 covers the full cell cone)' },
    { key: 'kickV', label: 'Right-side rise V (deg)', type: 'number', min: -1, max: 2, step: 0.05, default: 1.50, help: 'aim of the right-side kick columns (1.5U row)' },
    { key: 'hotV', label: 'Hot-spot row V (deg)', type: 'number', min: -3, max: 0, step: 0.05, default: -1.0, help: 'upper hot row aim' },
    { key: 'hotV2', label: 'Lower hot row V (deg)', type: 'number', min: -3, max: 0, step: 0.05, default: -1.3, help: 'lower hot row aim' },
    { key: 'spreadV', label: 'Spread row V (deg)', type: 'number', min: -4, max: 0, step: 0.05, default: -1.50, help: '2D spread row aim' },
    { key: 'H', label: 'Max aim |H| (deg)', type: 'number', min: 15, max: 40, step: 1, default: 26, help: 'facet azimuth map h = H·sin φ' },
  ],
  solve(input, s, tools) {
    const src = input.source, S = src.pos.slice();
    const axis = V.norm(src.axis && V.len(src.axis) > 0 ? src.axis : [1, 0, 0]);
    const env = input.envelope, keep = env.keepOut || 0;
    const conv = (input.spec && input.spec.conv) || 'A';
    const budget = Math.max(1, input.limits.maxFacets || 100);
    const refl = input.limits.reflectivity != null ? input.limits.reflectivity : 0.9;
    const fixed = input.fixed || [];
    const Gfix = fixed.length ? Geo.compile(fixed) : null;
    const notes = [];

    // ---- blocked cone from the fixed parts (bulb cap): max angle from the axis over their outline points
    let capHalf = 0;
    if (Gfix) {
      for (let k = 0; k < Gfix.n; k++) {
        for (const poly of Geo.outline(Gfix, k)) {
          for (const p of poly) {
            const d = V.norm(V.sub(p, S));
            const a = Math.acos(Math.max(-1, Math.min(1, V.dot(d, axis))));
            if (a > capHalf) capHalf = a;
          }
        }
      }
    }
    const minTh = capHalf + 2.0 * D2R;
    notes.push('cap cone half-angle ' + (capHalf / D2R).toFixed(2) + ' deg');

    // ---- shell radius along a direction from the filament (pulled in from the wall)
    const shell = (u) => {
      const iv = Geo.envInterval(env, S, u);
      let t = iv && iv[1];
      if (!isFinite(t) || t <= 0) return 0;
      return Math.max(t - Math.max(0.4, 0.012 * t), keep + 0.3);
    };

    // ---- source silhouette bbox → pixel bbox in (h,v) for a facet at P with normal n aiming at `aim`
    const sax = axis, sL = (src.length || 2) / 2, sR = src.radius || 0.5;
    const su = V.basis(sax)[0], sv = V.cross(sax, su);
    // points on the emitting skin of the volume source (cylinder side + end caps): the true silhouette
    const skin = [];
    for (const sa of [-1, -0.5, 0, 0.5, 1]) for (let k = 0; k < 24; k++) {
      const a = k / 24 * 2 * Math.PI, ca = Math.cos(a), sa2 = Math.sin(a);
      skin.push([sax[0] * sL * sa + (su[0] * ca + sv[0] * sa2) * sR,
                 sax[1] * sL * sa + (su[1] * ca + sv[1] * sa2) * sR,
                 sax[2] * sL * sa + (su[2] * ca + sv[2] * sa2) * sR]);
    }
    for (const sa of [-1, 1]) for (let k = 0; k < 12; k++) {
      const a = k / 12 * 2 * Math.PI, rr = Math.sqrt(k / 12) * sR;
      skin.push([sax[0] * sL * sa + (su[0] * Math.cos(a) + sv[0] * Math.sin(a)) * rr,
                 sax[1] * sL * sa + (su[1] * Math.cos(a) + sv[1] * Math.sin(a)) * rr,
                 sax[2] * sL * sa + (su[2] * Math.cos(a) + sv[2] * Math.sin(a)) * rr]);
    }
    // True pixel bbox: sample hit points ACROSS the clipped patch (bilinear in the clip quad's (x,y)),
    // reflect coarse skin points about each hit's true quadric normal.  (The paraboloid is only paraxially
    // stigmatic: off-axis skin points hitting away from P spread the pixel by a coma term.)
    function pixelBBox(P, cq, pts3) {
      let h0 = 1e9, h1 = -1e9, v0 = 1e9, v1 = -1e9;
      const vs = [], hs = [];
      const add = (r) => { const hv = FF.hvOf(r, conv); hs.push(hv[0]); vs.push(hv[1]); if (hv[0] < h0) h0 = hv[0]; if (hv[0] > h1) h1 = hv[0]; if (hv[1] < v0) v0 = hv[1]; if (hv[1] > v1) v1 = hv[1]; };
      const n0 = cq.n;
      const e1 = V.norm(V.cross(n0, Math.abs(n0[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]));
      const e2 = V.cross(n0, e1);
      const skinC = skin.filter((_, i) => i % 3 === 0);
      const A = cq.A, b = cq.b;
      for (let a = 0; a <= 4; a++) for (let bb2 = 0; bb2 <= 4; bb2++) {
        const u = a / 4, w = bb2 / 4;
        // bilinear point on the chord quad (3D), then project along n0 onto the paraboloid
        const X0 = [0, 0, 0];
        for (let k = 0; k < 4; k++) {
          const ck = [0, 1, 2, 3][k];
          const wgt = (k === 0 ? (1 - u) * (1 - w) : k === 1 ? u * (1 - w) : k === 2 ? u * w : (1 - u) * w);
          X0[0] += wgt * pts3[ck][0]; X0[1] += wgt * pts3[ck][1]; X0[2] += wgt * pts3[ck][2];
        }
        // f(P + X0 + t*n0) = 0  (quadratic in t; quadric relative to P)
        const r0 = [X0[0] - P[0] + 0, X0[1] - P[1], X0[2] - P[2]];   // X0 world → local (X0 is world; local = X0 - P)
        const l0 = [X0[0] - P[0], X0[1] - P[1], X0[2] - P[2]];
        const d = n0;
        const qa = A[0] * d[0] * d[0] + A[4] * d[1] * d[1] + A[8] * d[2] * d[2] + 2 * (A[1] * d[0] * d[1] + A[2] * d[0] * d[2] + A[5] * d[1] * d[2]);
        const qb = 2 * (A[0] * l0[0] * d[0] + A[4] * l0[1] * d[1] + A[8] * l0[2] * d[2] + A[1] * (l0[0] * d[1] + l0[1] * d[0]) + A[2] * (l0[0] * d[2] + l0[2] * d[0]) + A[5] * (l0[1] * d[2] + l0[2] * d[1])) + b[0] * d[0] + b[1] * d[1] + b[2] * d[2];
        const qc = A[0] * l0[0] * l0[0] + A[4] * l0[1] * l0[1] + A[8] * l0[2] * l0[2] + 2 * (A[1] * l0[0] * l0[1] + A[2] * l0[0] * l0[2] + A[5] * l0[1] * l0[2]) + b[0] * l0[0] + b[1] * l0[1] + b[2] * l0[2];
        const disc = qb * qb - 4 * qa * qc;
        if (disc < 0 || Math.abs(qa) < 1e-12) continue;
        const t1 = (-qb - Math.sqrt(disc)) / (2 * qa), t2 = (-qb + Math.sqrt(disc)) / (2 * qa);
        const t = Math.abs(t1) <= Math.abs(t2) ? t1 : t2;
        const xl = [l0[0] + t * d[0], l0[1] + t * d[1], l0[2] + t * d[2]];
        const g = [2 * (A[0] * xl[0] + A[1] * xl[1] + A[2] * xl[2]) + b[0],
                   2 * (A[3] * xl[0] + A[4] * xl[1] + A[5] * xl[2]) + b[1],
                   2 * (A[6] * xl[0] + A[7] * xl[1] + A[8] * xl[2]) + b[2]];
        let n = V.norm(g);
        const xw = [P[0] + xl[0], P[1] + xl[1], P[2] + xl[2]];
        if (V.dot(n, V.sub(S, xw)) < 0) n = V.mul(n, -1);
        for (const q of skinC) {
          const sp = [S[0] + q[0], S[1] + q[1], S[2] + q[2]];
          add(V.reflect(V.norm(V.sub(xw, sp)), n));
        }
      }
      vs.sort((a, b) => a - b); hs.sort((a, b) => a - b);
      const q = (arr, f) => arr[Math.min(arr.length - 1, Math.floor(f * arr.length))];
      return { h0, h1, v0, v1, ch: (h0 + h1) / 2, cv: (v0 + v1) / 2, hh: (h1 - h0) / 2, hv: (v1 - v0) / 2,
               vq: q(vs, topQ), vqC: q(vs, cutQ), vq03: q(vs, 0.03), hq: q(hs, 0.97) };
    }

    // ---- one facet: cell (thC±dth, phC±dph) in direction space. P sits on the cell corner whose direction
    // has the largest dot with the aim (so every other corner lies "behind" P w.r.t. the paraboloid and
    // cannot flare past it), pulled in so all corner points stay inside the envelope. `ci` fixes WHICH
    // corner P sits on (chosen once from the nominal aim) so the aim→pixel mapping stays smooth while aiming.
    // quadric actually used by the facet (paraboloid, or two-curvature collimator+vergence when vergK>0)
    function facetQuad(P, Z) {
      const sv = V.sub(S, P), r = V.len(sv), sh = V.mul(sv, 1 / r);
      const ah = V.norm(V.sub(Z, P));
      const as = V.dot(ah, sh);
      if (vergK > 0) {
        const w = vergK / (r * (1 + as));      // = vergK / (2f): image at 2f/vergK in front of the facet
        return { cq: Geo.facetQuadric2(P, S, Z, [w, w]), vg: [w, w] };
      }
      return { cq: Geo.facetQuadric(P, S, Z, 1e300), vg: null };
    }

    function buildFacet(id, thC, phC, dth, dph, hAim, vAim, ci, cs) {
      const clipShrink = cs === undefined ? 1 : cs;
      const aim = FF.dirOf(hAim, vAim, conv);
      const rP0 = shell(uOf(thC, phC));
      if (!(rP0 > keep + 0.2)) return null;
      const pull0 = 1;   // computed per candidate below from the actual corners
      for (const pullF of [1, 0.97, 0.93, 0.85, 0.6]) {
        for (const shrink of [1, 0.8, 0.6, 0.4]) {
          const dthS = dth * shrink, dphS = dph * shrink;
          const cs2 = [[thC - dthS, phC - dphS], [thC + dthS, phC - dphS], [thC + dthS, phC + dphS], [thC - dthS, phC + dphS]];
          const corners2 = cs2.map((c) => uOf(c[0], c[1]));
          const uc2 = corners2[ci];
          const rP = shell(uc2);
          if (!(rP > keep + 0.2)) continue;
          let minEnv = Infinity;
          for (const d of corners2) {
            const iv = Geo.envInterval(env, S, d);
            if (!iv || !isFinite(iv[1]) || iv[1] <= keep) { minEnv = -1; break; }
            minEnv = Math.min(minEnv, iv[1]);
          }
          if (minEnv < 0) continue;
          const pull = Math.min(pullF, (minEnv - 0.4) / rP);
          const r2 = rP * pull;
          if (!(r2 > keep + 0.2)) continue;
          const P = V.madd(S, uc2, r2);
          if (Gfix && firstHit(Gfix, P, aim) < Infinity) continue;   // chief ray hits the cap
          const Z = V.madd(P, aim, 1e6);
          const fq = facetQuad(P, Z);
          const cq = fq.cq;
          const pts3 = [];
          let bad = false;
          for (const d of corners2) {
            const roots = Geo.quadricRay(cq.A, cq.b, P, S, d).filter((t) => t > 1e-6);
            if (!roots.length) { bad = true; break; }
            const t = Math.min.apply(null, roots);
            const p = V.madd(S, d, t);
            if (!Geo.envInside(env, p, 1e-9) || V.dist(p, S) < keep * (1 - 1e-9)) { bad = true; break; }
            pts3.push(p);
          }
          if (bad) continue;
          if (clipShrink !== 1) {   // scale the clip quad about its centroid (<1 less flare, >1 cover the full cell cone)
            const c = [0, 0, 0];
            for (const q of pts3) { c[0] += q[0] / 4; c[1] += q[1] / 4; c[2] += q[2] / 4; }
            for (let i = 0; i < 4; i++) pts3[i] = V.madd(c, V.sub(pts3[i], c), clipShrink);
            let out = false;
            for (const q of pts3) if (!Geo.envInside(env, q, 1e-9)) { out = true; break; }
            if (out) continue;      // expanded patch would leave the envelope
          }
          if (!Geo.envInside(env, P, 1e-9) || V.dist(P, S) < keep * (1 - 1e-9)) continue;
          return {
            type: 'facet', id, group: 'A', P, S0: S.slice(), Z, flat: false, di: 1e300,
            vg: fq.vg,
            clip: { kind: 'poly', pts3 },
            optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
            info: { h: hAim, v: vAim, th: thC / D2R, ph: phC / D2R, pull: +pull.toFixed(3), shrink },
          };
        }
      }
      return null;
    }

    // pick the aim-nearest cell corner once, from the nominal aim
    function cornerOf(thC, phC, dth, dph, hAim, vAim) {
      const aim = FF.dirOf(hAim, vAim, conv);
      const cs = [[thC - dth, phC - dph], [thC + dth, phC - dph], [thC + dth, phC + dph], [thC - dth, phC + dph]];
      let bi = 0, bd = -2;
      for (let i = 0; i < 4; i++) { const q = V.dot(uOf(cs[i][0], cs[i][1]), aim); if (q > bd) { bd = q; bi = i; } }
      return bi;
    }

    // anchor the pixel top (top=true) or centre at (hWant, vWant): a few passes (aim → bbox is near-affine)
    function place(id, thC, phC, dth, dph, hWant, vWant, top, cs, isCutV) {
      const ci = cornerOf(thC, phC, dth, dph, hWant, top ? vWant - 0.6 : vWant);
      let hAim = hWant, vAim = top ? vWant - 0.6 : vWant, f = null;
      for (let it = 0; it < 6; it++) {
        f = buildFacet(id, thC, phC, dth, dph, hAim, vAim, ci, cs);
        if (!f) return null;
        const P = f.P;
        const cq = facetQuad(P, f.Z).cq;
        const bb = pixelBBox(P, cq, f.clip.pts3);
        const ev = top ? (vWant - (isCutV ? bb.vqC : bb.vq)) : (vWant - bb.cv);
        const eh = top ? 0 : (hWant - bb.ch);
        if (Math.abs(ev) < 0.005 && Math.abs(eh) < 0.005) break;
        vAim += ev; hAim += eh;
      }
      f.info.h = hAim; f.info.v = vAim;
      return f;
    }

    // ---- beam plan: θ bands × h columns, each column aimed at (h, v); v = CUT means "box top on the cut line"
    const vergK = s.vergK || 0;
    const topQ = s.topQ !== undefined ? s.topQ : 0.97;
    const cutQ = s.cutQ !== undefined ? s.cutQ : topQ;
    const H = s.H, cutV = s.cutV, kickV = s.kickV, hotV = s.hotV, spreadV = s.spreadV;
    // probe facet at mid-band to measure this housing's pixel half-height, then adapt the lower hot row:
    // its box must cover v=-0.6 (0.6D row) and v=-1.5 (1.5D row) while staying below the 0.5U zone (0.45)
    let hotV2 = s.hotV2;
    {
      const pf = buildFacet('probe', 52 * D2R, 0, 8 * D2R, 1.2 * D2R, 0, -1, 0, 1);
      if (pf) {
        const cq = facetQuad(pf.P, pf.Z).cq;
        const hv = pixelBBox(pf.P, cq, pf.clip.pts3).hv;
        hotV2 = Math.max(hotV2, -0.6 - hv);
        hotV2 = Math.min(hotV2, -1.5 + hv, 0.45 - hv);
        notes.push('probe pixel halfV ' + hv.toFixed(2) + ' -> hotV2 ' + hotV2.toFixed(2));
      }
    }
    const clipShrink = s.clipShrink !== undefined ? s.clipShrink : 1;
    const CUT = 1e9;   // sentinel: anchor the box top at cutV
    const TOP = (v) => v === CUT;
    const VAIM = (v) => (v === CUT ? cutV - 0.6 : v);
    const PLAN = [
      { pr: 0, b: [44, 60], cols: [[-1, CUT], [0, hotV], [1, hotV2], [2, hotV2], [2.5, hotV2], [3.3, hotV2]] },
      { pr: 1, b: [60, 76], cols: [[-1, CUT], [0, hotV], [1, hotV2], [2, hotV2], [2.5, hotV2], [3.3, hotV2]] },
      { pr: 2, b: [76, 92], cols: [[-1, CUT], [-3.5, hotV], [0, hotV], [1, hotV2], [2, hotV2], [3.3, hotV2]] },
      { pr: 3, b: [92, 108], cols: [[-1, CUT], [0, hotV], [1, hotV2], [2, hotV2], [3.3, hotV2], [-15, spreadV], [-12, spreadV], [-9, spreadV], [9, spreadV], [12, spreadV], [15, spreadV]] },
      { pr: 4, b: [30, 44], cs: 0.8, cols: [[-16, -1.5], [-12, -1.5], [-8, 0.3, 'top'], [-4, 0.3, 'top'], [-3.5, CUT], [-2.5, CUT], [-1.5, CUT], [1, 0.5], [2, 0.5], [3, 0.5], [4, 0.5], [1.5, kickV], [5, hotV2, 0, 2.5], [9, hotV2, 0, 3], [13, hotV2, 0, 2.5], [17, hotV2, 0, 3], [22, hotV2, 0, 2.5]] },
      { pr: 5, b: [108, 124], cols: [[-8, 4.6], [-4, 2.6], [8, 4.6]] },
      { pr: 6, b: [124, 142], cols: [[-20, -4], [20, -4]] },
    ];

    // ---- slots: one per (band, column, side); φ cells are the Voronoi gaps between neighbouring columns
    const slots = [];
    for (const row of PLAN) {
      const thC = (row.b[0] + row.b[1]) / 2 * D2R, dth = (row.b[1] - row.b[0]) / 2 * D2R;
      if (thC - dth < minTh) continue;
      for (const side of [1, -1]) {
        const phs = row.cols.map(([h]) => {
          const a = Math.asin(Math.max(-0.999, Math.min(0.999, h / H)));
          return side > 0 ? a : Math.PI - a;
        });
        const order = phs.map((_, i) => i).sort((a, b) => phs[a] - phs[b]);
        const lo = side > 0 ? -Math.PI / 2 : Math.PI / 2, hi = side > 0 ? Math.PI / 2 : 3 * Math.PI / 2;
        order.forEach((oi, k) => {
          const plo = k > 0 ? (phs[order[k - 1]] + phs[oi]) / 2 : lo;
          const phi = k < order.length - 1 ? (phs[order[k + 1]] + phs[oi]) / 2 : hi;
          const dph = Math.max(1.2 * D2R, Math.min(phs[oi] - plo, phi - phs[oi]));
          const [h, v, mode, hAim] = row.cols[oi];
          const isCut = TOP(v) || mode === 'top';
          slots.push({ pr: row.pr, thC, dth, ph: phs[oi], dph, h: hAim !== undefined ? hAim : h, v, top: isCut, cut: TOP(v), cs: isCut ? 1 : (row.cs !== undefined ? row.cs : clipShrink) });
        });
      }
    }
    slots.sort((a, b) => a.pr - b.pr || a.thC - b.thC || a.ph - b.ph);

    const surfaces = [];
    let dropped = 0;
    for (const sl of slots) {
      if (surfaces.length >= budget) { dropped++; continue; }
      const f = place('F' + surfaces.length, sl.thC, sl.ph, sl.dth, sl.dph, sl.h, sl.v === CUT ? cutV : sl.v, sl.top, sl.cs, sl.cut);
      if (f) surfaces.push(f); else dropped++;
    }
    if (tools.progress) tools.progress(1);
    notes.push(surfaces.length + ' facets placed, ' + dropped + ' slots dropped (budget ' + budget + ')');

    const px = [];
    for (const f of surfaces.slice(0, 8)) {
      const P = f.P;
      const cq = facetQuad(P, f.Z).cq;
      const bb = pixelBBox(P, cq, f.clip.pts3);
      px.push([+f.info.h.toFixed(1), +bb.hh.toFixed(2), +bb.hv.toFixed(2)]);
    }
    notes.push('pixel half-sizes (h,v) sample: ' + px.map((p) => p.join('/')).join(' '));

    return { surfaces, intent: [], notes };
  },
});
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
