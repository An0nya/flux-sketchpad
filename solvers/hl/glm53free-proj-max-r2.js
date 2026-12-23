/* Flux headlamp bench: glm53free-proj-max-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm53free-proj-max-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — "proj-us": a halogen projector low beam for FMVSS LB2V.
 *
 * Architecture: an ellipsoidal reflector bowl (1 reflecting facet) images the filament onto a
 * shield at the focal plane of an aspheric (hyperbolic) lens; the shield's straight edge at V=0
 * makes the cut-off, the lens projects it (inverted). Free (non-facet) parts shape the rest:
 *   - a "flute plate": tilted prism strips across the lens exit face. Every beam direction's light
 *     fills the whole aperture, so each strip re-emits an area-share copy of the whole pattern,
 *     shifted by (dh, dv) — always to equal or lower V (a copy never crosses the cut-off). The
 *     copies widen the beam and build the road-edge shoulders (2D 9/12/15/20 L/R, curve reach).
 *   - three small flat mirror facets ("sign facets") placed forward of the bowl's rim plane, where
 *     their sight of the filament passes outside the bowl's zone clip. They throw local patches
 *     above the cut-off: the overhead-sign minimums (2U 4L, 4U 8L/R) and the right-side step-up
 *     plateau (0.5U/1.5U at 1-3R) that global copies cannot make without glaring oncoming drivers.
 * Flute weights and facet sizes are tuned inside solve() against the judge's own tools.trace
 * verdicts and probes, so the design adapts to housing size, bulb (power, filament, black cap) and
 * budget. Deterministic: all traces use the scene's seed; no clocks, no unseeded randomness.
 */
RF.Solvers.register({
  id: 'proj-us', name: 'Projector low beam (halogen, FMVSS LB2V)', version: '3.0', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'tune', label: 'Trace-tune the design', type: 'checkbox', default: true },
    { key: 'rays', label: 'Tune trace rays', type: 'range', min: 200000, max: 2000000, step: 100000, default: 600000 },
  ],

  solve(input, settings, tools) {
    const V = RF.V, D2R = Math.PI / 180;
    const src = input.source, env = input.envelope;
    const lim = input.limits || { maxFacets: 10, reflectivity: 0.9 };
    const notes = [];

    const conicSag = (R, k, r) => { const c = 1 / R, q = 1 - (1 + k) * c * c * r * r; return q < 0 ? NaN : c * r * r / (1 + Math.sqrt(q)); };
    // prism tilt (air-side unit normal) refracting an internal +x ray into beam direction (dh, dv) deg
    function stripTilt(n, dh, dv) {
      const w = [1, -Math.tan(dh * D2R), Math.tan(dv * D2R)], L = Math.hypot(w[0], w[1], w[2]);
      const d = w.map((x) => x / L);
      const dir = [-d[1], -d[2]], dl = Math.hypot(dir[0], dir[1]) || 1;
      let lo = 0, hi = 3;
      for (let it = 0; it < 60; it++) {
        const m = (lo + hi) / 2, my = m * dir[0] / dl, mz = m * dir[1] / dl;
        const nn = Math.hypot(1, my, mz), nx = 1 / nn;
        const s2 = n * n * (1 - nx * nx);
        if (s2 >= 1) { hi = m; continue; }
        const ct = Math.sqrt(1 - s2);
        const oy = (n * nx - ct) * (-(my / nn)), oz = (n * nx - ct) * (-(mz / nn));
        if (Math.hypot(oy, oz) < Math.hypot(d[1], d[2])) lo = m; else hi = m;
      }
      const m = (lo + hi) / 2, my = m * dir[0] / dl, mz = m * dir[1] / dl, nn = Math.hypot(1, my, mz);
      return [1 / nn, my / nn, mz / nn];
    }

    // ---- layout from the scene ------------------------------------------------
    const S0 = src.pos.slice();
    const hx = env.half[0], Renv = Math.min(env.half[1], env.half[2]);
    const backX = env.center[0] - hx, frontX = env.center[0] + hx;
    const D = frontX - backX, keep = env.keepOut || 5;
    const roomBack = S0[0] - backX, roomFront = frontX - S0[0];
    const vtx = Math.max(keep + 0.8, Math.min(0.115 * D, roomBack - 1));
    const F2 = Math.max(2 * keep + 6, Math.min(0.19 * D, 0.45 * roomFront));
    const n = 1.49, edge = 1.5;
    const fLens = F2;
    const depthBudget = roomFront - 2 - F2 - fLens - edge - 9;
    let aLens = Math.min((Renv - 1) / Math.SQRT2, 62);
    for (let it = 0; it < 40 && conicSag((n - 1) * fLens, -n * n, aLens) > depthBudget; it++) aLens *= 0.97;
    const c2 = F2 / 2, aBowl = c2 + vtx, b2 = aBowl * aBowl - c2 * c2, Rb = b2 / aBowl, kb = -(c2 / aBowl) * (c2 / aBowl);
    const r1 = Math.min(0.985 * Math.sqrt(b2), Renv - 1.2);
    const rimX = c2 - aBowl + conicSag(Rb, kb, r1);
    const shieldD = Math.min(40, 0.72 * Renv);
    const shieldW = Math.min(42, Math.sqrt(Math.max(1, (Renv - 2) * (Renv - 2) - shieldD * shieldD)));
    const ax = V.norm(src.axis || [1, 0, 0]);
    const axial = Math.abs(ax[0]) > 0.7, alongY = Math.abs(ax[1]) > 0.7;
    const wideK = axial ? 1 : (alongY ? 0.55 : 1.3);
    const maxFacets = Math.max(1, lim.maxFacets | 0);
    const nSign = Math.max(0, Math.min(3, maxFacets - 1));

    // does the sight of the filament from (x, y, z) pass outside the bowl's zone clip?
    const sightClear = (px, py, pz) => {
      const rz = Math.hypot(py, pz);
      const A = (px * px) / (aBowl * aBowl) + (rz * rz) / b2;
      const B = -2 * c2 * px / (aBowl * aBowl);
      const C = (c2 * c2) / (aBowl * aBowl) - 1;
      const disc = B * B - 4 * A * C;
      if (disc <= 0) return true;                      // no crossing at all
      const s = (-B - Math.sqrt(disc)) / (2 * A);      // first crossing (from the bulb at s=0)
      if (s <= 0 || s >= 1) return true;
      const cx = s * px, cr = s * rz;
      return cx > rimX + 0.3 || cr > r1 + 0.3;         // crossing outside the zone: free
    };

    // ---- flute plan ------------------------------------------------------------
    const flutes = [
      { id: 'rc', dh: 2.4, dv: -0.35, w: 0.11 },
      { id: 'lc', dh: -2.4, dv: -0.35, w: 0.07 },
      { id: 'rs', dh: 4.2, dv: -0.65, w: 0.04 },
      { id: 'rm', dh: 6.5, dv: -0.35, w: 0.05 },
      { id: 'lm', dh: -5.5, dv: -0.5, w: 0.035 },
      { id: 'rw', dh: 9.5, dv: -1.2, w: 0.05 * wideK },
      { id: 'lw', dh: -9.5, dv: -1.2, w: 0.05 * wideK },
      { id: 'rf', dh: 13.5, dv: -1.4, w: 0.045 * wideK },
      { id: 'lf', dh: -13.5, dv: -1.4, w: 0.045 * wideK },
      { id: 'rr', dh: 17, dv: -2.6, w: 0.02 * wideK },
      { id: 'lr', dh: -17, dv: -2.6, w: 0.02 * wideK },
    ];
    // ---- sign facets: forward of the bowl, outside the lens silhouette --------
    const ups = [];
    const AIMS = [
      { id: 'upL', aim: [-4.5, 3.0], row: '2U 4L', tgt: 190 },   // 2U 4L + 4U 8L
      { id: 'upP', aim: [2.3, 1.0], row: null, tgt: 0 },         // 0.5U/1.5U 1-3R plateau
      { id: 'upR', aim: [6.5, 3.0], row: '4U 8R', tgt: 95 },    // 4U 8R
    ].slice(0, nSign);
    const exitX = F2 + fLens + conicSag((n - 1) * fLens, -n * n, aLens) + edge;
    for (const A of AIMS) {
      const d = RF.FarField.dirOf(A.aim[0], A.aim[1], 'A');
      let placed = null;
      for (let tries = 0; tries < 8 && !placed; tries++) {
        const xf = Math.min(roomFront - 4, rimX + 14 + tries * 6);
        if (xf >= roomFront - 4 && tries > 0) break;
        const rf = 0.82 * Renv, zf = 0.17 * rf * (A.aim[0] < 0 ? 1 : 1);
        const pos = [xf, A.aim[0] < 0 ? rf : -rf, zf];
        if (!sightClear(pos[0], pos[1], pos[2])) continue;
        // the beam must clear the lens (radius aLens at the exit plane) and stay in the housing
        const t = (exitX - pos[0]) / d[0];
        if (t > 0 && Math.hypot(pos[1] + t * d[1], pos[2] + t * d[2]) > aLens + 1) { placed = { ...A, pos, s1: 4.5, s2: 3.4, d }; break; }
      }
      if (placed) ups.push(placed); else notes.push(A.id + ': no clear placement, dropped');
    }

    // ---- build -----------------------------------------------------------------
    function build(fl, up) {
      const S = [];
      S.push({ type: 'rev', id: 'bowl', O: [0, 0, 0], W: [1, 0, 0], seg: { kind: 'conic', zv: c2 - aBowl, R: Rb, k: kb, r0: 0, r1 }, front: -1,
        optics: { interaction: 'reflect', reflectivity: lim.reflectivity } });
      S.push({ type: 'plane', id: 'shield', P: [F2, 0, -shieldD / 2], n: [1, 0, 0],
        clip: { kind: 'poly', pts3: [[F2, -shieldW, 0], [F2, shieldW, 0], [F2, shieldW, -shieldD], [F2, -shieldW, -shieldD]] },
        optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1 } });
      if (!axial) {   // a transverse (vertical) coil images tall: shade off the deep foreground
        const zc = fLens * Math.tan(6.5 * D2R);
        S.push({ type: 'plane', id: 'shade', P: [F2 - 0.3, 0, zc + 8], n: [1, 0, 0],
          clip: { kind: 'poly', pts3: [[F2 - 0.3, -shieldW, zc], [F2 - 0.3, shieldW, zc], [F2 - 0.3, shieldW, zc + 24], [F2 - 0.3, -shieldW, zc + 24]] },
          optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1 } });
      }
      const Rl = (n - 1) * fLens, kl = -n * n;
      const lv = F2 + fLens, sag = conicSag(Rl, kl, aLens), exit = lv + sag + edge;
      const glass = { interaction: 'refract', reflectivity: 0, ior: n, fresnelT: 0.97 };
      S.push({ type: 'rev', id: 'lensIn', O: [0, 0, 0], W: [1, 0, 0], seg: { kind: 'conic', zv: lv, R: Rl, k: kl, r0: 0, r1: aLens }, front: 1, optics: glass });
      const halfSpan = aLens * 0.99, zh = (y) => Math.sqrt(Math.max(0, aLens * aLens - y * y)), total = Math.PI * aLens * aLens;
      const mkW = (w, y0) => {
        const want = w * total; let lo = y0, hi = halfSpan;
        for (let it = 0; it < 50; it++) { const y1 = (lo + hi) / 2, a = (y1 - y0) * 2 * zh(y1) * 0.995; if (a < want) lo = y1; else hi = y1; }
        return (lo + hi) / 2;
      };
      let yCur = -halfSpan, maxD = 0.05, k = 0;
      for (const st of fl) {
        if (!(st.w > 0.003)) continue;
        const y1 = mkW(st.w, yCur);
        if (y1 - yCur < 0.05) continue;
        const tn = stripTilt(n, st.dh, st.dv);
        const ym = (yCur + y1) / 2, hzh = zh(y1) * 0.995;
        const loc = []; let sMin = Infinity, sMax = -Infinity;
        for (const [ty, tz] of [[yCur - ym, -hzh], [y1 - ym, -hzh], [y1 - ym, hzh], [yCur - ym, hzh]]) {
          const s = -(ty * tn[1] + tz * tn[2]) / tn[0];
          loc.push([s, ym + ty, tz]); sMin = Math.min(sMin, s); sMax = Math.max(sMax, s);
        }
        const shift = 0.02 - sMin;
        const corners = loc.map(([s, y, z]) => [exit + s + shift, y, z]);
        maxD = Math.max(maxD, sMax + shift);
        S.push({ type: 'plane', id: 'flute' + k++, P: corners[0], n: tn, clip: { kind: 'poly', pts3: corners }, optics: glass });
        yCur = y1;
      }
      S.push({ type: 'plane', id: 'lensOut', P: [exit - 0.05, (yCur + halfSpan) / 2, 0], n: [1, 0, 0],
        clip: { kind: 'poly', pts3: [[exit - 0.05, yCur, -aLens], [exit - 0.05, halfSpan, -aLens], [exit - 0.05, halfSpan, aLens], [exit - 0.05, yCur, aLens]] }, optics: glass });
      S.push({ type: 'rev', id: 'lensEdge', O: [0, 0, 0], W: [1, 0, 0], seg: { kind: 'line', z0: lv + sag, r0: aLens, z1: exit + maxD + 0.1, r1: aLens }, front: 1,
        optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1 } });
      for (const u of up) {
        const sh = V.norm(V.mul(u.pos, -1));       // bulb is at the build-frame origin
        const nv = V.norm(V.add(sh, u.d));
        let e1 = V.cross(nv, [0, 0, 1]); if (V.len(e1) < 1e-6) e1 = V.cross(nv, [0, 1, 0]);
        e1 = V.norm(e1); const e2 = V.norm(V.cross(nv, e1));
        const pts3 = [[-u.s1, -u.s2], [u.s1, -u.s2], [u.s1, u.s2], [-u.s1, u.s2]].map(([a, b]) => V.add(u.pos, V.add(V.mul(e1, a), V.mul(e2, b))));
        S.push({ type: 'facet', id: u.id, P: u.pos.slice(), S0: [0, 0, 0], Z: V.add(u.pos, V.mul(u.d, 300)), flat: true,
          clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: lim.reflectivity } });
      }
      const mv = (p) => [p[0] + S0[0], p[1] + S0[1], p[2] + S0[2]];
      for (const s of S) {
        if (s.O) s.O = mv(s.O);
        if (s.P) s.P = mv(s.P);
        if (s.S0) s.S0 = mv(s.S0);
        if (s.Z) s.Z = mv(s.Z);
        if (s.clip && s.clip.pts3) s.clip.pts3 = s.clip.pts3.map(mv);
      }
      return S;
    }

    // ---- tuning -------------------------------------------------------------------
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const byId = {}; for (const f of flutes) byId[f.id] = f;
    const upById = {}; for (const u of ups) upById[u.id] = u;
    const N = Math.max(200000, Math.min(1500000, +settings.rays || 600000));
    const PROBE = [[-4.85, -0.46], [-6, -0.6], [-15.8, -1.5], [5, -0.5], [7.5, -0.55]];
    for (let round = 0; round < (settings.tune ? 3 : 0); round++) {
      const r = tools.trace(build(flutes, ups), { rays: N, spec: true, bounces: 8, road: true, probe: PROBE });
      const rows = r.spec.rows, probe = r.spec.probe || [];
      const get = (name, isMin) => rows.find((q) => q.name === name && !!q.isMin === !!isMin);
      const val = (q) => (q && isFinite(q.value) ? q.value : NaN);
      const pv = (i) => (probe[i] && isFinite(probe[i].cd) ? probe[i].cd : NaN);
      const scale = (id, q, target, lo, hi) => {
        if (!q || !isFinite(q.value) || !(q.value > 0)) return;
        const f = byId[id]; if (f) f.w = clamp(f.w * clamp(target / q.value, 0.45, 2.2), lo, hi);
      };
      const grow = (id, v, target, hi) => {
        if (!isFinite(v) || !(v > 0)) return;
        const f = byId[id]; if (f) f.w = clamp(f.w * clamp(target / v, 1, 2.2), 0.003, hi);
      };
      const core = val(get('1.5D 2R', true));
      if (isFinite(core) && core < 17500) {
        const g = clamp(17500 / core, 0.6, 1);
        for (const f of flutes) f.w *= g;
        notes.push('r' + round + ' core ' + Math.round(core) + ' -> all x' + g.toFixed(2));
      }
      // road edges: curve right (probes 3,4), straight left (probes 0,1,2 + road.left)
      grow('rm', pv(3), 6000, 0.12); grow('rm', pv(4), 4200, 0.12);
      const lreach = r.road ? r.road.left : NaN;
      if (isFinite(lreach) && lreach < 42) { grow('lc', pv(0) || 3000, 6300, 0.1); grow('lm', pv(1) || 2000, 4200, 0.07); grow('lf', pv(2) || 600, 1100, 0.12); }
      const l35 = get('0.86D 3.5L', false);
      if (l35 && isFinite(l35.value) && l35.value > 10200) scale('lc', l35, 9000, 0.01, 0.1);
      scale('rs', get('1.3D 4R (bench)', true), 9500, 0.0, 0.12);
      scale('rc', get('1.3D 3R (bench)', true), 12000, 0.0, 0.2);
      scale('rw', get('2D 9R', true), 1900, 0.005, 0.14);
      scale('lw', get('2D 9L', true), 1900, 0.005, 0.14);
      const f12r = get('2D 12R (bench)', true), f12l = get('2D 12L (bench)', true), f15r = get('2D 15R', true), f15l = get('2D 15L', true);
      if (isFinite(val(f12r)) && val(f12r) < 3400) grow('rf', val(f12r), 3600, 0.12);
      if (isFinite(val(f12l)) && val(f12l) < 3400) grow('lf', val(f12l), 3600, 0.12);
      if (f15r && val(f15r) < 1300) scale('rf', f15r, 1600, 0.0, 0.12);
      if (f15l && val(f15l) < 1300) scale('lf', f15l, 1600, 0.0, 0.12);
      scale('rr', get('4D 20R', true), 450, 0.0, 0.08);
      scale('lr', get('4D 20L', true), 450, 0.0, 0.08);
      // sign + plateau facets: size them toward their minimums, shrink on the maxima
      const sz = (u, q, tgt, gmax) => {
        if (!u) return;
        if (q && isFinite(q.value) && q.value > 0 && q.value < tgt) { const g = clamp(Math.sqrt(tgt / q.value), 1, gmax); u.s1 *= g; u.s2 *= g; }
      };
      sz(upById.upL, get('2U 4L', true), 190, 1.6);
      sz(upById.upL, get('4U 8L', true), 85, 1.35);
      sz(upById.upR, get('4U 8R', true), 95, 1.6);
      sz(upById.upP, get('0.5U 1R–3R', true), 700, 1.5);
      sz(upById.upP, get('1.5U 1R–3R', true), 420, 1.4);
      const shr = (u, q, tgt) => {
        if (!u) return;
        if (q && isFinite(q.value) && q.value > tgt) { const g = clamp(Math.sqrt(tgt / q.value), 0.5, 0.95); u.s1 *= g; u.s2 *= g; }
      };
      shr(upById.upP, get('0.5U 1R–3R', false), 2100);
      shr(upById.upP, get('1.5U 1R to R', false), 1150);
      shr(upById.upL, get('1U 1.5L to L', false), 560);
      shr(upById.upL, get('0.5U 1.5L to L', false), 800);
      const sumW = flutes.reduce((t, f) => t + f.w, 0);
      if (sumW > 0.6) { const g = 0.6 / sumW; for (const f of flutes) f.w *= g; }
      notes.push('r' + round + ': core ' + Math.round(val(get('1.5D 2R', true))) + ', 3.5L ' + Math.round(val(get('0.86D 3.5L', false))) + ', probes [' + PROBE.map((p, i) => Math.round(pv(i))).join(',') + '], roadL ' + (r.road ? r.road.left : '?') + ', sumW ' + sumW.toFixed(3) + ', up[' + ups.map((u) => Math.round(u.s1) + 'x' + Math.round(u.s2)).join(',') + ']');
    }

    const surfaces = build(flutes, ups);
    const sumW = flutes.reduce((t, f) => t + f.w, 0);
    notes.push('layout: F2 ' + F2.toFixed(1) + ' f ' + fLens.toFixed(1) + ' aLens ' + aLens.toFixed(1) + ' r1 ' + r1.toFixed(1) + ' m ' + ((aBowl + c2) / (aBowl - c2)).toFixed(2) + ' sumW ' + sumW.toFixed(3) + (axial ? ' axial' : alongY ? ' transY' : ' transZ') + ', signs ' + ups.map((u) => u.id + '@' + u.pos.map((x) => x.toFixed(0))).join(' '));
    return { surfaces, notes, needs: { bounces: 8 } };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
