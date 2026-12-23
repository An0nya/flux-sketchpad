/* Flux headlamp bench: dsv41flash-hl-v14-r3's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-hl-v14-r3--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — low-beam reflector for a single-filament halogen bulb.
 *
 * A segmented, two-curvature reflector around the bulb.  The bulb's emission directions toward the
 * reflector are split into a grid.  Most cells form the low beam: a vertical intensity profile
 * (sharp below the cut-off, a hot band at 1-2 deg down, taper into the foreground) is distributed
 * over the azimuth so the fan covers the road.  The few weak back-facing cells are used as small
 * auxiliary facets for the regulation's above-horizon sign points; one polar band is concentrated
 * into the hot spot.  Everything is placed just inside the housing and outside the bulb clearance.
 */
RF.Solvers.register({
  id: 'hl-lowbeam', name: 'Low-beam reflector', version: '0.4', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'hMax', label: 'Horizontal spread (deg)', type: 'number', min: 5, max: 45, step: 1, default: 32 },
    { key: 'vTop', label: 'Cut-off (deg, down)', type: 'number', min: -2, max: 1, step: 0.1, default: -1.2 },
    { key: 'vBottom', label: 'Foreground edge (deg, down)', type: 'number', min: -8, max: -1, step: 0.1, default: -4.2 },
  ],
  solve(input, s, tools) {
    const V = RF.V, Geo = RF.Geo, D2R = Math.PI / 180;
    const src = input.source, S = src.pos.slice(), env = input.envelope;
    const budget = Math.max(1, input.limits.maxFacets | 0);
    const refl = input.limits.reflectivity;
    const keep = Math.max(0, env.keepOut || 0, s.minDistance || 0) * (1 + 1e-9);
    const axis = V.norm(src.axis || [1, 0, 0]);
    const w0 = V.neg(axis);
    let e1 = [0, 1, 0]; e1 = V.sub(e1, V.mul(w0, V.dot(e1, w0)));
    if (V.len(e1) < 1e-6) e1 = [1, 0, 0];
    e1 = V.norm(e1);
    const e2 = V.norm(V.cross(w0, e1));
    const dirOf = (th, ph) => V.add(V.mul(w0, Math.cos(th)), V.mul(V.add(V.mul(e1, Math.cos(ph)), V.mul(e2, Math.sin(ph))), Math.sin(th)));
    const thMax = 106 * D2R;
    const inside = (p) => Geo.envInside(env, p, 1e-9) && V.dist(p, S) >= keep * (1 - 1e-9);
    const surfaces = [];
    let serial = 0;

    // ---- polar bands and their source flux
    let nTh = Math.max(3, Math.round(Math.sqrt(budget * 0.55)));
    nTh = Math.min(nTh, 12);
    const band = [], cum = [0];
    for (let j = 0; j < nTh; j++) {
      const a = thMax * j / nTh, b = thMax * (j + 1) / nTh, N = 32; let w = 0;
      for (let k = 0; k < N; k++) { const th = a + (k + 0.5) / N * (b - a); w += RF.Source.intensity(src, Math.acos(Math.max(-1, Math.min(1, -Math.cos(th))))) * Math.sin(th) * (b - a) / N; }
      band.push({ a, b, w }); cum.push(cum[j] + w);
    }
    const jMain = Math.min(2, nTh - 1);
    const nMain = nTh - jMain;
    const ded = 0;

    // ---- cell builder: one direction cell -> one two-curvature facet aiming at v
    function makeFacet(tha, thb, pha, phb, v, opts) {
      const o = opts || {};
      const thc = 0.5 * (tha + thb), phc = 0.5 * (pha + phb);
      const uc = dirOf(thc, phc);
      const ax = V.norm(V.cross(v, [0, 0, 1]));
      let built = null;
      for (let sh = 0.94; sh >= 0.30 && !built; sh *= 0.92) {
        const [tin, tout] = Geo.envInterval(env, S, uc);
        if (!(tout > 0)) break;
        const t = Math.min(sh * tout, 1400);
        const P = V.madd(S, uc, t);
        if (!inside(P)) continue;
        const Z = V.madd(P, v, 900);
        const vg = [1 / Math.max(28, (o.diHf || 2.5) * t), 1 / (o.diV || 1600)];
        const fq = Geo.facetQuadric2(P, S, Z, vg, ax);
        const k = V.dot(fq.n, V.sub(P, S));
        const cd = [[tha, pha], [thb, pha], [thb, phb], [tha, phb]];
        const corners = cd.map(([th, ph]) => { const d = dirOf(th, ph), den = V.dot(fq.n, d); return den < 0 ? V.madd(S, d, k / den) : null; });
        if (corners.some((p) => !p)) continue;
        const pts3 = cd.map(([th, ph], ii) => {
          const d = dirOf(th, ph), roots = Geo.quadricRay(fq.A, fq.b, P, S, d).filter((x) => x > 0);
          if (!roots.length) return null;
          const want = V.dist(S, corners[ii]);
          const tt = roots.reduce((m, x) => (Math.abs(x - want) < Math.abs(m - want) ? x : m), Infinity);
          return V.madd(S, d, tt);
        });
        if (pts3.some((p) => !p) || !pts3.every(inside)) continue;
        const cand = { type: 'facet', id: 'F' + (serial++), P, S0: S.slice(), Z, flat: false, vg, ax,
          clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
        let ok = true;
        try {
          const C = Geo.compile([cand]);
          for (const poly of Geo.outline(C, 0)) for (const p of poly) if (!inside(p)) { ok = false; break; }
        } catch (e) { ok = false; }
        if (!ok) continue;
        built = cand;
      }
      if (built) surfaces.push(built);
      return !!built;
    }

    // ---- 1. the main beam: bands from jMain outwards, azimuth -> horizontal fan
    const nPh = Math.min(13, Math.max(4, Math.floor((budget - ded) / Math.max(1, nMain))));
    for (let jt = jMain; jt < nTh; jt++) {
      const tha = band[jt].a, thb = band[jt].b;
      const f0 = cum[jt] - cum[jMain], f1 = cum[jt + 1] - cum[jMain], ftot = Math.max(1e-12, cum[nTh] - cum[jMain]);
      const Vdeg = invTargetProfile((f0 + 0.5 * (f1 - f0)) / ftot, s);
      for (let ip = 0; ip < nPh; ip++) {
        const pha = 2 * Math.PI * ip / nPh, phb = 2 * Math.PI * (ip + 1) / nPh, phc = 0.5 * (pha + phb);
        const hotRes = (jt === 3 && ip < 6);
        if (hotRes) {
          const ha2 = [[1.3, -0.6], [2, -1.5], [0, -0.86], [1.3, -0.6], [2, -1.5], [3, -1.3]];
          const [H, Vd] = ha2[ip % ha2.length];
          makeFacet(tha, thb, pha, phb, RF.FarField.dirOf(H, Vd, 'A'), { diHf: 1.2, diV: 20000 });
          continue;
        }
        let hf = s.hMax;
        if (Vdeg > -1.05) hf *= 1.0;
        else if (Vdeg > -1.20) hf *= 1.0 - 0.70 * ((-Vdeg - 1.05) / 0.15);
        else if (Vdeg > -1.60) hf *= 0.27;
        else if (Vdeg > -2.0) hf *= 0.27 + 0.73 * ((-Vdeg - 1.60) / 0.40);
        const Hdeg = hf * (2 / Math.PI) * Math.asin(Math.sin(2 * phc));
        const Vaim = Vdeg > -1.05 ? Vdeg + (Hdeg < 0 ? 0.025 * Hdeg : 0) : Vdeg;
        const v = RF.FarField.dirOf(Hdeg, Vaim, 'A');
        makeFacet(tha, thb, pha, phb, v, { diHf: 2.5, diV: 1800 });
      }
    }

    // ---- small hot-band cells (sharp vertical edges)
    const ha = [[1.3, -0.6], [2, -1.5], [0, -0.86], [1.3, -0.6], [2, -1.5], [1.3, -0.6], [3, -1.3], [2, -1.5],
      [1.3, -0.6], [0, -0.86], [2, -1.5], [1.3, -0.6], [2, -1.5], [3, -1.3], [1.3, -0.6], [2, -1.5]];
    for (let k = 0; k < ha.length; k++) {
      const t0 = (30 + (k % 4) * 7) * D2R, t1 = t0 + 5 * D2R;
      const pa = 2 * Math.PI * k / ha.length, pb = pa + 0.45;
      const [H, Vd] = ha[k];
      makeFacet(t0, t1, pa, pb, RF.FarField.dirOf(H, Vd, 'A'), { diHf: 2.0, diV: 20000 });
    }

    // ---- tiny back cells for the above-horizon sign points
    const sa = [[-8, 4], [-8, 4], [-4, 2], [-4, 2], [-4, -0.2], [-8, -0.2], [8, 4], [8, 4], [8, 4], [2, 1.5], [2, 1.5], [2, 0.5], [2, 0.5]];
    for (let k = 0; k < sa.length; k++) {
      const t0 = (1 + (k % 3) * 5) * D2R, t1 = t0 + 6 * D2R;
      const pa = 2 * Math.PI * k / sa.length, pb = pa + 0.7;
      const [H, Vd] = sa[k];
      makeFacet(t0, t1, pa, pb, RF.FarField.dirOf(H, Vd, 'A'), { diHf: 1.5, diV: 2000 });
    }

    return { surfaces, notes: ['facets ' + surfaces.length + '/' + budget + ' (' + nMain + 'x' + nPh + ' main)'] };
  },
});

// target vertical intensity shape (relative cd per degree), inverted against the bulb's flux CDF
function invTargetProfile(frac, s) {
  const D2R = Math.PI / 180;
  const key = [[-4.6, 0.22], [-4.0, 0.30], [-3.5, 0.40], [-3.0, 0.55], [-2.5, 0.75], [-2.0, 1.00], [-1.6, 1.32], [-1.3, 1.55], [-1.0, 1.45], [-0.9, 1.10], [-0.8, 0.70], [-0.75, 0.30], [-0.7, 0.02]];
  const f = (v) => { if (v >= key[0][0]) return key[0][1]; for (let k = 1; k < key.length; k++) if (v >= key[k][0]) { const [v0, i0] = key[k - 1], [v1, i1] = key[k]; return i0 + (i1 - i0) * (v - v0) / (v1 - v0); } return key[key.length - 1][1]; };
  const a = s.vTop, b = s.vBottom, N = 600, q = []; let acc = 0;
  for (let i = 0; i <= N; i++) {
    const v = a + (b - a) * i / N, g = f(v) * Math.cos(v * D2R);
    if (i) acc += 0.5 * (g + q[i - 1][2]) * Math.abs(b - a) / N;
    q.push([v, acc, g]);
  }
  const tot = q[N][1] || 1, x = Math.max(0, Math.min(1, frac)) * tot;
  let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (q[m][1] <= x) lo = m; else hi = m; }
  const den = q[hi][1] - q[lo][1], t = den > 0 ? (x - q[lo][1]) / den : 0;
  return q[lo][0] + t * (q[hi][0] - q[lo][0]);
}

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
