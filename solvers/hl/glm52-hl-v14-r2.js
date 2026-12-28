/* Flux headlamp bench: glm52-hl-v14-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-hl-v14-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US low-beam solver for single-filament halogen bulbs in real headlamp housings.
 *
 * Architecture:
 *  - Faceted free-form reflector in the UPPER half of the housing (z > 0 above the axial filament).
 *  - Facets placed via envInterval at ~90% of the envelope reach.
 *  - Each facet is a collimating ellipsoid (di=Infinity) sending the filament to a far-field aim.
 *  - Blur-aware aim assignment: large-r facets (small filament blur) aim near the cut-off;
 *    small-r facets (large blur) aim deep down. This keeps the blur top below the horizon.
 *  - A cylindrical cup shield around the filament blocks direct light at low upward angles
 *    (0-36° up), fixing the 10U-90U and sky glare caps. Light above 36° up reaches the reflector.
 *  - Trace-guided rounds re-aim facets toward under-filled minimum points.
 */
RF.Solvers.register({
  id: 'hl-low', name: 'HL low beam (faceted free-form)', version: '0.6', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 6 },
    { key: 'rim', label: 'Cut-off rim V (deg)', type: 'number', min: -2, max: 0, step: 0.05, default: -0.4 },
    { key: 'hot', label: 'Hot-zone weight', type: 'range', min: 1, max: 20, step: 1, default: 12 },
    { key: 'tune', label: 'Trace-tune rounds', type: 'range', min: 0, max: 4, step: 1, default: 2 },
    { key: 'shield', label: 'Cup shield', type: 'checkbox', default: true },
  ],
  solve(input, s, tools) {
    const V = RF.V, Geo = RF.Geo, FF = RF.FarField;
    const src = input.source, S = src.pos.slice(), env = input.envelope;
    const spec = input.spec, conv = spec ? spec.conv : 'A';
    const refl = input.limits.reflectivity;
    const budget = input.limits.maxFacets;
    const L = (input.target && input.target.distance) || 25000;
    const D2R = Math.PI / 180;
    const dirOf = (h, v) => FF.dirOf(h, v, conv);
    const envReach = (d) => { const iv = Geo.envInterval(env, S, d); return iv[1] > iv[0] && iv[1] > 0 ? iv[1] : -1; };
    const inside = (p) => Geo.envInside(env, p, 1e-6) && V.dist(p, S) >= (env.keepOut || 0);
    const filR = src.radius || 0.7;
    const filL = src.length || 4.5;
    const ko = env.keepOut || 0;

    // ---- reflector facet points: upper hemisphere (z >= 0), prefer large r ----
    const pts = [];
    const NTH = 11, NPH = 20;
    for (let i = 0; i < NTH; i++) {
      const th = (5 + (i + 0.5) / NTH * 145) * D2R;
      for (let j = 0; j < NPH; j++) {
        const ph = (j + 0.5) / NPH * Math.PI;
        const d = [-Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
        if (d[0] > 0.1) continue;
        const r = envReach(d);
        if (r < s.minDistance + 1) continue;
        const rr = Math.max(s.minDistance, r * 0.90);
        const P = V.madd(S, d, rr);
        if (!inside(P)) continue;
        pts.push({ P: P.slice(), d: d.slice(), r: V.dist(P, S) });
      }
    }

    // ---- blur-aware aim assignment ----
    // For each facet, compute the V blur = 2*filR/r * 180/pi (full width).
    // The aim V must be at most -blur/2 - 0.1 so the blur top stays below -0.1°.
    // The aim H is based on the facet's y-position (beam spread).
    // Hot-zone concentration: facets near (y>0, large z) aim at the hot zone.
    const yMax = Math.max(...pts.map(p => Math.abs(p.P[1])), 1);
    const zMax = Math.max(...pts.map(p => p.P[2]), 1);
    const W = s.hot;
    const aims = [];
    // HOT ZONE: just 3 aims to concentrate all flux
    aims.push({ h: 1.3, v: -0.6, w: W * 3 });   // 0.6D 1.3R (need 10000)
    aims.push({ h: 2.0, v: -1.5, w: W * 2 });   // 1.5D 2R (need 15000)
    aims.push({ h: 0.0, v: -0.9, w: W * 0.5 }); // 0.86D V (need 4500)

    // Assign aims: sort facets by r (desc), aims by V (desc = nearest cut-off first).
    // Largest-r facets get the highest-V aims (nearest cut-off).
    const ptsByR = pts.map((_, k) => k).sort((a, b) => pts[b].r - pts[a].r);
    const Wtot = aims.reduce((a, b) => a + b.w, 0);
    const quota = aims.map((a) => Math.max(1, Math.round(a.w / Wtot * pts.length)));
    let quotaLeft = quota.slice();
    const aimOf = new Array(pts.length).fill(undefined);

    // Sort aims by V descending (nearest cut-off first), but keep hot-zone aims mixed in
    // Assign aims by PRIORITY only (no H matching).
    // The aims list is ordered: hot zone first (high weight), then spread.
    // Sort aims by weight descending, then assign largest-r facets to highest-weight aims.
    const aimsByW = aims.map((_, i) => i).sort((a, b) => aims[b].w - aims[a].w);
    for (const pk of ptsByR) {
      const blurV = 2 * filR / pts[pk].r * 180 / Math.PI;
      const vMax = -blurV / 2 - 0.1;
      let best = -1;
      for (const ai of aimsByW) {
        if (quotaLeft[ai] <= 0) continue;
        if (aims[ai].v > vMax) continue;   // blur limit
        const dAim = dirOf(aims[ai].h, aims[ai].v);
        if (V.dot(dAim, pts[pk].d) >= 0.40) continue;
        best = ai; break;
      }
      if (best < 0) {
        for (const ai of aimsByW) {
          if (quotaLeft[ai] <= 0) continue;
          const dAim = dirOf(aims[ai].h, aims[ai].v);
          if (V.dot(dAim, pts[pk].d) >= 0.50) continue;
          best = ai; break;
        }
      }
      if (best < 0) continue;
      aimOf[pk] = best;
      quotaLeft[best]--;
    }

    // ---- build facets ----
    const buildFacets = (aimAssign, aimsList) => {
      const surfaces = [];
      let idc = 0;
      for (let k = 0; k < pts.length; k++) {
        const ai = aimAssign[k];
        if (ai === undefined) continue;
        const a = aimsList[ai];
        const P = pts[k].P;
        const r = pts[k].r;
        const blurV = 2 * filR / r * 180 / Math.PI;
        const vMax = -blurV / 2 - 0.1;
        const vAim = Math.min(a.v, vMax);
        const dAim = dirOf(a.h, vAim);
        const Z = V.madd(P, dAim, L);
        const size = Math.min(9, 0.30 * r);
        const fq = Geo.facetQuadric(P, S, Z, Infinity);
        const ang = Math.min(0.20, size / r);
        const dP = pts[k].d;
        let tx = V.inPlane(dP, [0, 0, 1]); let ty = V.cross(dP, tx);
        const mkCorner = (ax, ay, a) => {
          const dd = V.norm(V.add(V.add(dP, V.mul(tx, ax * a)), V.mul(ty, ay * a)));
          const roots = Geo.quadricRay(fq.A, fq.b, P, S, dd).filter((t) => t > 0);
          if (!roots.length) return null;
          const t = roots.reduce((m, x) => (Math.abs(x - r) < Math.abs(m - r) ? x : m), Infinity);
          return V.madd(S, dd, t);
        };
        const interiorSamples = (a) => {
          const samp = [];
          for (const [ax, ay] of [[0, 0], [0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
            const c = mkCorner(ax, ay, a); if (!c) return null; samp.push(c);
          }
          return samp;
        };
        let corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => mkCorner(x, y, ang));
        if (corners.some((c) => !c) || !inside(P)) continue;
        const okAll = (cs, is) => cs.every((c) => inside(c)) && (!is || is.every((c) => inside(c)));
        if (!okAll(corners, interiorSamples(ang))) {
          const a2 = ang * 0.55;
          corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => mkCorner(x, y, a2));
          if (corners.some((c) => !c)) continue;
          if (!okAll(corners, interiorSamples(a2))) continue;
        }
        surfaces.push({
          type: 'facet', id: 'F' + (idc++), group: 'A', P: P.slice(), S0: S.slice(), Z: Z.slice(),
          flat: false, di: Infinity,
          clip: { kind: 'poly', pts3: corners.map((c) => c.slice()) },
          optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
        });
        if (surfaces.length >= budget) break;
      }
      return surfaces;
    };

    let surfaces = buildFacets(aimOf, aims);
    const notes = ['facets: ' + surfaces.length + ' of ' + pts.length + ' points'];

    // ---- cup shield: ring around filament, blocks direct light at 10-25° up only ----
    if (s.shield) {
      const shR = ko + 1.0;   // just outside keepOut
      const shLo = 1.0;       // bottom of ring (z above filament) — lets horizontal light through
      const shHi = 3.5;       // top of ring — blocks atan(shLo/shR) to atan(shHi/shR) = 9.5° to 30.3°
      const nPanels = 12;
      const panels = [];
      for (let i = 0; i < nPanels; i++) {
        const a0 = (i / nPanels) * 2 * Math.PI, a1 = ((i + 1) / nPanels) * 2 * Math.PI;
        const am = (a0 + a1) / 2;
        if (Math.cos(am) < -0.3) continue;   // skip back panels — let light through to reflector
        const c0 = [S[0] + shR * Math.cos(a0), S[1] + shR * Math.sin(a0), S[2] + shLo];
        const c1 = [S[0] + shR * Math.cos(a1), S[1] + shR * Math.sin(a1), S[2] + shLo];
        const c2 = [c1[0], c1[1], c1[2] + (shHi - shLo)];
        const c3 = [c0[0], c0[1], c0[2] + (shHi - shLo)];
        const corners = [c0, c1, c2, c3];
        if (corners.every((p) => inside(p))) {
          const cx = (c0[0] + c1[0]) / 2 - S[0], cy = (c0[1] + c1[1]) / 2 - S[1];
          const nLen = Math.sqrt(cx * cx + cy * cy);
          panels.push({
            type: 'plane', id: 'sh' + i, P: c0.slice(), n: [-cx / nLen, -cy / nLen, 0],
            clip: { kind: 'poly', pts3: corners.map((p) => p.slice()) },
            optics: { interaction: 'absorb' },
          });
        }
      }
      surfaces.push(...panels);
      notes.push('shield: ring r=' + shR.toFixed(1) + ' z=' + shLo + '-' + shHi + ' ' + panels.length + ' panels');
    }

    // ---- trace-guided tuning ----
    if (s.tune > 0 && tools.trace && surfaces.length) {
      for (let round = 0; round < s.tune; round++) {
        const tr = tools.trace(surfaces, { rays: 300000, spec: true });
        const rows = (tr.spec && tr.spec.rows) || [];
        const minFails = rows.filter((r) => r.verdict === 'fail' && r.isMin && r.bound >= 800);
        if (!minFails.length) break;
        let added = 0;
        for (const r of minFails.slice(0, 5)) {
          const m = r.name.match(/(\d+\.?\d*)D\s*(\d+\.?\d*)([LR])|(\d+\.?\d*)D\s*V|(\d+\.?\d*)U\s*(\d+\.?\d*)([LR])/);
          let h = 0, v = 0;
          if (m && m[1]) { v = -parseFloat(m[1]); h = parseFloat(m[2]) * (m[3] === 'L' ? -1 : 1); }
          else if (m && m[4]) { v = -parseFloat(m[4]); h = 0; }
          else if (m && m[6]) { v = parseFloat(m[6]); h = parseFloat(m[7]) * (m[8] === 'L' ? -1 : 1); }
          else continue;
          if (v >= 0) continue;
          aims.push({ h, v, w: W * 0.6 });
          added++;
        }
        if (!added) break;
        const Wtot2 = aims.reduce((a, b) => a + b.w, 0);
        const quota2 = aims.map((a) => Math.max(1, Math.round(a.w / Wtot2 * pts.length)));
        let ql2 = quota2.slice();
        const ao2 = new Array(pts.length).fill(undefined);
        const aimsByW2 = aims.map((_, i) => i).sort((a, b) => aims[b].w - aims[a].w);
        for (const pk of ptsByR) {
          const blurV = 2 * filR / pts[pk].r * 180 / Math.PI;
          const vMax = -blurV / 2 - 0.1;
          let best = -1;
          for (const ai of aimsByW2) {
            if (ql2[ai] <= 0) continue;
            if (aims[ai].v > vMax) continue;
            const dAim = dirOf(aims[ai].h, aims[ai].v);
            if (V.dot(dAim, pts[pk].d) >= 0.40) continue;
            best = ai; break;
          }
          if (best < 0) { for (const ai of aimsByW2) { if (ql2[ai] <= 0) continue; const dAim = dirOf(aims[ai].h, aims[ai].v); if (V.dot(dAim, pts[pk].d) >= 0.50) continue; best = ai; break; } }
          if (best < 0) continue;
          ao2[pk] = best; ql2[best]--;
        }
        const newFacets = buildFacets(ao2, aims);
        // re-add shield
        if (s.shield) {
          const shR = ko + 1.0, shLo = 1.0, shHi = 3.5;
          const nPanels = 12;
          for (let i = 0; i < nPanels; i++) {
            const a0 = (i / nPanels) * 2 * Math.PI, a1 = ((i + 1) / nPanels) * 2 * Math.PI;
            const am = (a0 + a1) / 2;
            if (Math.cos(am) < -0.3) continue;
            const c0 = [S[0] + shR * Math.cos(a0), S[1] + shR * Math.sin(a0), S[2] + shLo];
            const c1 = [S[0] + shR * Math.cos(a1), S[1] + shR * Math.sin(a1), S[2] + shLo];
            const c2 = [c1[0], c1[1], c1[2] + (shHi - shLo)];
            const c3 = [c0[0], c0[1], c0[2] + (shHi - shLo)];
            const corners = [c0, c1, c2, c3];
            if (corners.every((p) => inside(p))) {
              const cx = (c0[0] + c1[0]) / 2 - S[0], cy = (c0[1] + c1[1]) / 2 - S[1];
              const nLen = Math.sqrt(cx * cx + cy * cy);
              newFacets.push({ type: 'plane', id: 'sh' + i, P: c0.slice(), n: [-cx / nLen, -cy / nLen, 0], clip: { kind: 'poly', pts3: corners.map((p) => p.slice()) }, optics: { interaction: 'absorb' } });
            }
          }
        }
        surfaces = newFacets;
        notes.push('tune ' + (round + 1) + ': +' + added + ' aims, ' + surfaces.length + ' facets');
      }
    }

    tools.progress(1);
    return { surfaces, notes };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
