/* Flux headlamp bench: opus55-proj11-high's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-opus55-proj11-high--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* proj-hl — halogen projector low beam (FMVSS 108 LB2V), v0.2
 *
 * Optics (one reflector budget unit per bowl cell, everything else free):
 *   - bowl: up to maxFacets ellipsoidal cells. Each cell is an ellipsoid with one focus on the filament centre and the
 *     other on its own image point on the shield plane; the cells are pie sectors (and radial zones) of one nominal
 *     ellipsoid seen along the beam axis, all in one frame, so they tile without gaps. Moving a cell's image point
 *     sideways on the shield plane moves that cell's light sideways in the beam (the lens maps shield-plane position
 *     to beam angle), up/down moves how much of its image clears the shield edge.
 *   - shield at the image plane: a flat absorbing edge (the cut-off), and below it, a weak "filter" band (a refracting
 *     sheet with air on both sides passes fresnelT of the light) that makes the faint glow FMVSS wants above the
 *     cut-off (sign-light points); its transmission is set separately for the left and right halves.
 *   - lens: flat face toward the shield, conic back face; R, k and thickness are optimised by a small exact ray trace
 *     for the least angular blur over the field (a hyperbolic-front lens has strong coma here and smears the cut-off).
 *   - absorbers: a tube from the bowl rim to the lens rim, and a disc ahead of the filament when the bulb has no cap.
 *
 * Tuning (deterministic): the bowl is traced a few times with every cell at h = 0 (one trace per vertical aim level,
 * plus one with the filter open), each exit ray tagged with the cell it came from. A candidate design (a horizontal
 * aim and a level per cell, two filter transmissions) is then evaluated WITHOUT tracing: its rays are the cells' rays
 * rotated by the cells' aims, binned into the judge's own far-field grids and scored with the app's own judge
 * (RF.Spec.evaluate, RF.Road) and the bench's score formula (TASK.md). A coordinate search picks the best candidate.
 */
(function () {
  'use strict';
  const D2R = Math.PI / 180;

  // ---------------------------------------------------------------- lens design: exact 3D trace through two conics
  function conicHit(o, d, zv, R, k) {   // x²+y²+(1+k)(z-zv)²-2R(z-zv)=0 ; flat (z = zv) when !R
    if (!R) { if (Math.abs(d[2]) < 1e-12) return null; const t = (zv - o[2]) / d[2]; return t > 1e-9 ? t : null; }
    const k1 = 1 + k, oz = o[2] - zv;
    const A = d[0] * d[0] + d[1] * d[1] + k1 * d[2] * d[2];
    const B = 2 * (o[0] * d[0] + o[1] * d[1] + k1 * oz * d[2]) - 2 * R * d[2];
    const C = o[0] * o[0] + o[1] * o[1] + k1 * oz * oz - 2 * R * oz;
    let ts;
    if (Math.abs(A) < 1e-14) ts = [-C / B];
    else { const D = B * B - 4 * A * C; if (D < 0) return null; const s = Math.sqrt(D); ts = [(-B - s) / (2 * A), (-B + s) / (2 * A)]; }
    let best = null, bz = Infinity;
    for (const t of ts) if (t > 1e-9) { const z = o[2] + t * d[2] - zv; if (Math.abs(z) < bz) { bz = Math.abs(z); best = t; } }
    return best;
  }
  function normalAt(p, zv, R, k) { if (!R) return [0, 0, 1]; const n = [2 * p[0], 2 * p[1], 2 * (1 + k) * (p[2] - zv) - 2 * R]; const l = Math.hypot(n[0], n[1], n[2]); return [n[0] / l, n[1] / l, n[2] / l]; }
  function refract(d, n, n1, n2) {
    let c = -(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]), nn = n;
    if (c < 0) { nn = [-n[0], -n[1], -n[2]]; c = -c; }
    const e = n1 / n2, k = 1 - e * e * (1 - c * c); if (k < 0) return null;
    const f = e * c - Math.sqrt(k); return [e * d[0] + f * nn[0], e * d[1] + f * nn[1], e * d[2] + f * nn[2]];
  }
  function traceLens(L, o, d) {   // L = { n, t, R1, k1, R2, k2, r }: front vertex z = 0, back vertex z = t
    const t1 = conicHit(o, d, 0, L.R1, L.k1); if (t1 === null) return null;
    const p1 = [o[0] + t1 * d[0], o[1] + t1 * d[1], o[2] + t1 * d[2]]; if (Math.hypot(p1[0], p1[1]) > L.r) return null;
    const d1 = refract(d, normalAt(p1, 0, L.R1, L.k1), 1, L.n); if (!d1) return null;
    const t2 = conicHit(p1, d1, L.t, L.R2, L.k2); if (t2 === null) return null;
    const p2 = [p1[0] + t2 * d1[0], p1[1] + t2 * d1[1], p1[2] + t2 * d1[2]]; if (Math.hypot(p2[0], p2[1]) > L.r) return null;
    return refract(d1, normalAt(p2, L.t, L.R2, L.k2), L.n, 1);
  }
  // blur of the lens for the light the bowl actually sends: rays from a point (y, 0) on the shield plane (dist before the
  // lens), directions in the bowl's cone about the axis (half-angle thMax). Returns vertical sd and 95th-percentile excess
  // (deg), the share of rays that get through, and the mean horizontal angle (deg).
  function lensBundle(L, dist, y, thMax) {
    const vs = [], NT = 8, NP = 16; let tot = 0, hs = 0;
    for (let a = 0; a < NT; a++) {
      const th = thMax * Math.sqrt((a + 0.5) / NT);
      for (let b = 0; b < NP; b++) {
        const ph = 2 * Math.PI * (b + 0.5) / NP; tot++;
        const r = traceLens(L, [0, y, -dist], [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)]);
        if (r) { vs.push(Math.atan2(r[0], Math.hypot(r[1], r[2])) / D2R); hs += Math.atan2(r[1], r[2]) / D2R; }
      }
    }
    if (vs.length < 5) return { sd: 9, p95: 9, keep: vs.length / tot, h: 0 };
    vs.sort((p, q) => p - q);
    let m = 0; for (const x of vs) m += x; m /= vs.length;
    let v2 = 0; for (const x of vs) v2 += (x - m) ** 2;
    return { sd: Math.sqrt(v2 / vs.length), p95: vs[Math.floor(vs.length * 0.95)] - m, keep: vs.length / tot, h: hs / vs.length };
  }
  function nelder(f, x0, steps, iters) {
    let S = [x0.slice()]; for (let i = 0; i < x0.length; i++) { const x = x0.slice(); x[i] += steps[i]; S.push(x); }
    let F = S.map(f); const nn = x0.length;
    for (let it = 0; it < iters; it++) {
      const idx = F.map((v, i) => i).sort((a, b) => F[a] - F[b] || a - b); S = idx.map((i) => S[i]); F = idx.map((i) => F[i]);
      const c = new Array(nn).fill(0); for (let i = 0; i < nn; i++) for (let j = 0; j < nn; j++) c[j] += S[i][j] / nn;
      const xr = c.map((v, j) => v + (v - S[nn][j])), fr = f(xr);
      if (fr < F[0]) { const xe = c.map((v, j) => v + 2 * (v - S[nn][j])), fe = f(xe); if (fe < fr) { S[nn] = xe; F[nn] = fe; } else { S[nn] = xr; F[nn] = fr; } }
      else if (fr < F[nn - 1]) { S[nn] = xr; F[nn] = fr; }
      else { const xc = c.map((v, j) => v + 0.5 * (S[nn][j] - v)), fc = f(xc); if (fc < F[nn]) { S[nn] = xc; F[nn] = fc; } else { for (let i = 1; i <= nn; i++) { S[i] = S[i].map((v, j) => S[0][j] + 0.5 * (v - S[0][j])); F[i] = f(S[i]); } } }
    }
    return { x: S[0], f: F[0] };
  }
  // flat front at z = 0 facing the shield, conic back face (R2 < 0, k2) at z = t; the least blur over the field 0-11 deg
  function lensDesign(r, dist, n, thMax) {
    const fieldsDeg = [0, 4, 8, 11], wts = [3, 2, 1, 1], ys = fieldsDeg.map((d) => 1.4 * dist * Math.tan(d * D2R));
    const mk = (x) => ({ n, t: x[2], R1: 0, k1: 0, R2: x[0], k2: x[1], r });
    const f = (x) => {
      if (!(x[0] < 0) || !(x[2] > 1)) return 1e9;
      if (x[1] > -1 && r >= Math.abs(x[0]) / Math.sqrt(1 + x[1]) * 0.995) return 1e9;
      const sagR = RF.Geo.conicSag(x[0], x[1], r); if (!(x[2] + sagR > 1)) return 1e9;   // keep >= 1 mm of glass at the rim
      const L = mk(x); let s = 0;
      ys.forEach((y, i) => { const q = lensBundle(L, dist, y, thMax); s += wts[i] * (q.sd * q.sd + 0.3 * q.p95 * q.p95 + 20 * (1 - q.keep)); });
      return s;
    };
    let best = null;
    for (const R0 of [-0.6 * dist, -0.85 * dist]) for (const t0 of [0.5 * dist, 0.9 * dist]) { const o = nelder(f, [R0, -0.7, t0], [0.07 * dist, 0.3, 0.07 * dist], 250); if (!best || o.f < best.f) best = o; }
    const L = mk(best.x), y1 = 0.03 * dist, q1 = lensBundle(L, dist, y1, thMax), q0 = lensBundle(L, dist, 0, thMax);
    return { R2: L.R2, k2: L.k2, t: L.t, efl: y1 / Math.tan(-q1.h * D2R), rms: q0.sd * D2R, blur: fieldsDeg.map((d, i) => lensBundle(L, dist, ys[i], thMax).sd) };
  }

  // ---------------------------------------------------------------- glare (copied from tools/glare-dose.js, v1)
  // Needs RF.Drive (present in the bench's Node host, absent in the app's solver worker: then glare is not optimised).
  const GL = (function () {
    const DEF = { gap: 500, kmh: 50, ev: 1, glare: 'rain', recover: 8, dt: 1 / 60 };
    const EYE = [-2, 0.37, 1.2], LANE = 3.6, LAMPS = [-0.62, 0.62], LAMP_Z = 0.68;
    const penalty = (x) => Math.min(1, Math.max(0, (x - 1) / 31) ** 1.35);
    function source(RF, I, conv, L, h) {
      const lf = [-h[1], h[0]], dx = EYE[0] - L[0], dy = EYE[1] - L[1], dz = EYE[2] - L[2];
      const fwd = dx * h[0] + dy * h[1], left = dx * lf[0] + dy * lf[1];
      if (!(fwd > 0)) return null;
      const hv = RF.FarField.hvOf([fwd, left, dz], conv), cd = I(hv[0], hv[1]); if (!(cd > 0)) return null;
      const ex = -dx, ey = -dy, ez = -dz, rr = Math.hypot(ex, ey, ez); if (ex <= 0) return null;
      return [ex / rr, ey / rr, ez / rr, cd * ex / rr / (rr * rr)];
    }
    function straight(RF, I, conv) {
      const o = DEF, D = RF.Drive, V = o.kmh / 3.6, base = D.L_REF / Math.pow(2, o.ev), vs = D.veilStrength(D.capGlare(o.glare)), G0 = o.gap;
      let st = null, dose = 0;
      for (let t = 0; t <= G0 / (2 * V) + o.recover; t += o.dt) {
        const gap = G0 - 2 * V * t, src = [];
        for (const b of LAMPS) { const s = source(RF, I, conv, [gap, LANE + b, LAMP_Z], [-1, 0]); if (s) src.push(s); }
        st = D.adaptStep(st, 1 / (base + vs * D.veilAt([1, 0, 0], src)), st ? o.dt : NaN);
        dose += Math.log2((1 / st.k) / base) * o.dt;
      }
      return dose;
    }
    return { straight, penalty };
  })();

  // ---------------------------------------------------------------- the bench score (TASK.md), on a far field G (+ wide W)
  const REACH = { straightR: [50, 70, 140, 0.20], straightL: [40, 50, 70, 0.20], c250R: [40, 50, 70, 0.15], c250L: [40, 50, 70, 0.15], c150R: [40, 45, 60, 0.15], c150L: [40, 45, 60, 0.15] };
  function reachF(d, s) { const [fl, base, ceil] = s; if (!(d > 0)) return 0.6; if (d < fl) return 0.6 + 0.15 * d / fl; if (d < base) return 0.75 + 0.25 * (d - fl) / (base - fl); if (d < ceil) return 1 + 0.5 * (d - base) / (ceil - base); return 1.5; }
  const isSupp = (r) => typeof r.id === 'string' && r.id.startsWith('sup-');
  const isCut = (r) => r.kind === 'gradient' || r.kind === 'linearity';
  function benchScore(G, W, md, lmSource) {
    const ev = RF.Spec.evaluate(G, md);
    const road = RF.Road.resolve(md.road, md.preset), rd = RF.Road.analyse({ G, W, ev }, md, road, { quality: true });
    const cv = rd.mdl.curves(), d = { straightR: rd.iihs.right, straightL: rd.iihs.left, c250R: cv[0].d, c250L: cv[1].d, c150R: cv[2].d, c150L: cv[3].d };
    let reach = 0; for (const k in REACH) reach += REACH[k][3] * reachF(d[k], REACH[k]);
    const lane = 3.6, E = [];
    for (let x = 10; x <= 100; x += 5) { let s = 0; for (let i = 0; i < 19; i++) s += rd.mdl.lux([x, -lane / 2 + lane * i / 18, 0], 'up'); E.push(s / 19); }
    const mx = Math.max(...E), mn = Math.max(Math.min(...E), 0.001), Lr = mx < 0.01 ? 5 : Math.log10(mx / mn), uni = Math.max(-0.10, Math.min(0.25, 0.25 * (2.5 - Lr) / 2.5));
    const sh = rd.quality && !rd.quality.empty ? rd.quality.foreground.lmShare : NaN;
    const b4 = !Number.isFinite(sh) ? 0 : sh <= 0.05 ? 0.10 : sh <= 0.15 ? 0.10 * (0.15 - sh) / 0.10 : -0.25 * (sh - 0.15) / 0.85;
    let peak = 0; const k = md.kernel || 0.15;
    for (let h = -8; h <= 8; h += 0.1) for (let v = -3; v <= 0.5; v += 0.1) { const c = RF.FarField.intensityAt(G, h, v, k).cd; if (c > peak) peak = c; }
    const pk = Math.max(0, Math.min(0.05, 0.05 * (peak - 30000) / 30000));
    const otf = 0.7 + (2 / 3) * (G.lmWindow / lmSource);
    let regF = 0, supF = 0, expCut = 0, pen = 0, soft = 0;
    for (const r of ev.rows) {
      const sup = isSupp(r);
      if (r.verdict === 'fail') { if (sup) supF++; else if (isCut(r)) regF++; else regF++; }
      else if (r.verdict === 'unsure') {
        if (isCut(r)) expCut += Number.isFinite(r.failFrac) ? r.failFrac : 0.5;
        else { const w = 4 * r.sd / Math.abs(r.bound); pen += (sup ? 0.5 : 1) * 0.05 * Math.min(1, Number.isFinite(w) ? w / 0.2 : 1); }
      }
      // soft shortfall for the search (not part of the score): how far a failing / close row is from its bound
      if (!isCut(r) && Number.isFinite(r.value) && r.bound > 0) {
        const q = r.isMin ? Math.log(Math.max(1, r.value) / r.bound) : Math.log(r.bound / Math.max(1, r.value));
        // margin = 0.15 in log units plus 3 sd of the (tuning-ray-count) estimate
        const sdq = Number.isFinite(r.sd) && r.value > 0 ? 3 * r.sd / Math.max(r.value, r.bound) : 0;
        const m = 0.15 + Math.min(0.3, sdq);
        if (q < m) soft += (sup ? 0.5 : 1) * Math.min(2, m - q);
      }
    }
    const comp = Math.max(0, 1 - 0.2 * (regF + expCut)), supp = Math.max(0, 1 - 0.1 * supF), uns = Math.max(0, 1 - pen);
    let glare = 1, dose = NaN;
    if (RF.Drive) { dose = GL.straight(RF, rd.mkI(0.2, 0.2, 1), G.conv || 'A'); glare = 1 - GL.penalty(dose); }
    const score = Math.max(0, reach * (1 + uni + b4 + pk) * otf * comp * supp * uns * glare);
    return { score, obj: score - 0.12 * soft + 0.02 * reach * otf * glare, pick: score - 0.03 * soft, terms: { reach, uni, b4, pk, otf, comp, supp, uns, glare, dose, peak, lm: G.lmWindow }, reachM: d,
      fails: ev.rows.filter((r) => r.verdict === 'fail').map((r) => r.name) };
  }

  // ---------------------------------------------------------------- far-field grids from tagged ray lists
  function satOf(a, nh, nv) {
    const W = nh + 1, S = new Float64Array(W * (nv + 1));
    for (let j = 0; j < nv; j++) { let row = 0; for (let i = 0; i < nh; i++) { row += a[j * nh + i]; S[(j + 1) * W + i + 1] = S[j * W + i + 1] + row; } }
    return S;
  }
  function gridShell(o) {   // o = Spec.gridOpts / wideOpts
    const step = o.step, nh = Math.max(1, Math.round((o.win[1] - o.win[0]) / step)), nv = Math.max(1, Math.round((o.win[3] - o.win[2]) / step)), h0 = o.win[0], v0 = o.win[2], conv = o.conv || 'A';
    const Om = new Float64Array(nh * nv);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) Om[j * nh + i] = RF.FarField.binOmega(h0 + i * step, h0 + (i + 1) * step, v0 + j * step, v0 + (j + 1) * step, conv);
    return { nh, nv, h0, v0, step, conv, Om, satOm: satOf(Om, nh, nv), centre: o.centre };
  }

  RF.Solvers.register({
    id: 'proj-hl', name: 'Projector low beam (halogen, tuned bowl cells)', version: '0.2', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'tune', label: 'Tune the bowl cells (traces)', type: 'checkbox', default: true },
      { key: 'tuneRays', label: 'Rays per tuning trace', type: 'number', min: 200000, max: 2000000, step: 100000, default: 1000000 },
    ],

    solve(input, settings, tools) {
      const P = this.params(input);
      const ovr = (typeof globalThis !== 'undefined' && globalThis.__PROJ_OVR) || null;   // dev hook (absent when graded)
      if (ovr) Object.assign(P, ovr);
      this.geom(input, P);
      const notes = [];
      if (!P.cells) P.cells = this.layout(P);
      const scene = tools && tools.scene;
      if (settings.tune !== false && P.tune !== false && scene && scene.modeD && RF.Spec && RF.Road && RF.Engine) {
        try { const t = this.tune(input, P, scene, settings.tuneRays || 1000000); notes.push(t.note); }
        catch (e) { notes.push('tuning failed, untuned layout: ' + String(e && e.message || e).slice(0, 200)); }
      }
      if (typeof globalThis !== 'undefined' && globalThis.__PROJ_DBG) globalThis.__PROJ_DBG.P = P;   // dev hook (absent when graded)
      const out = this.design(input, P);
      return { surfaces: out.surfaces, needs: { bounces: 3 }, notes: notes.concat(out.notes) };
    },

    // ---------------------------------------------------------------- sizes from the envelope
    // The bowl's eccentricity u = D2 / v sets the cone half-angle at the shield (thMax = the forward cone it misses at the
    // filament, by the ellipse's symmetry): u = 11 -> about 32 deg, a cone the lens images sharply enough. Then the whole
    // system is scaled (v) to fit the housing: bowl radius b, lens radius, and filament -> lens back vertex length.
    geom(input, P) {
      const env = input.envelope, p = input.source.pos;
      const xb = env.center[0] - env.half[0], xf = env.center[0] + env.half[0], Rh = Math.min(env.half[1], env.half[2]);
      const back = p[0] - xb, Lf = xf - p[0], u = P.u, sq = Math.sqrt(1 + u), tanT = 2 * sq / u;
      P.thMax = Math.atan(tanT);
      const rad = Rh - 1;
      // lens radius = cone footprint at dist + a field margin (about 11 deg of field at efl ~ 1.4 dist)
      const rOf = (dist) => tanT * dist + 0.27 * dist;
      let v = Math.min(P.vMax || 1e9, back - 1, rad / sq, (Lf - 2) / (u * (1 + P.kd * 1.65)));
      for (let it = 0; it < 6; it++) {
        const D2 = u * v; let dist = P.kd * D2; if (rOf(dist) > rad) dist = rad / (tanT + 0.27);
        const rL = Math.min(rad, rOf(dist));
        const lens = lensDesign(rL, dist, P.ior, P.thMax);
        const end = D2 + dist + lens.t + 0.5;
        Object.assign(P, { v, D2, dist, rL, lens, rimR: rad });
        if (end <= Lf || v < 4) break;
        v *= Math.max(0.6, (Lf - 1) / end);
      }
    },

    // ---------------------------------------------------------------- default parameters from the envelope
    params(input) {
      const env = input.envelope, src = input.source;
      const xb = env.center[0] - env.half[0], Rh = Math.min(env.half[1], env.half[2]);
      return {
        u: 8,                                    // bowl eccentricity D2 / v (sets the cone angle at the shield)
        kd: 0.5,                                 // shield -> lens distance / D2
        ior: 1.49,
        cutL: -0.3, cutR: 0.0, stepAt: 1, stepDeg: 15,   // cut-off (deg); a step on the right if cutR > cutL
        wingH: 90, wingSlope: 0.15, wingMax: 1.5,  // the cut-off drops beyond |h| = wingH (off: the 32 deg lens is sharp enough)
        hLim: 14,                                // cell aims stay within +-hLim
        glowGap: 0.3,                            // the filter starts this far (deg in the beam) above the cut-off
        TL: 0.02, TR: 0.03, TLi: 0.02, TRi: 0.03, hZ: 3,  // filter transmission: outer left / right, inner (|h| < hZ deg) left / right
        levels: [0.3, -0.3, -0.9],               // vertical aim levels of the cells (deg, image centre vs. the axis)
        capR: 4.0, capD: 7,                      // own disc for uncapped bulbs
        nZones: 2, zoneSplit: 0.45,
      };
    },

    // default cells: an inner zone of 4 sectors and an outer zone of the rest of the budget
    layout(P, maxFacets) {
      const nTot = Math.max(1, Math.min(10, maxFacets || 10)), cells = [];
      const nIn = nTot >= 6 ? 4 : 0, nOut = nTot - nIn;
      for (let i = 0; i < nIn; i++) cells.push({ r0: 0, r1: P.zoneSplit, p0: -45 + 90 * i, p1: 45 + 90 * i, h: 0, lev: 1 });
      for (let i = 0; i < nOut; i++) cells.push({ r0: nIn ? P.zoneSplit : 0, r1: 1, p0: -180 / nOut + 360 * i / nOut, p1: 180 / nOut + 360 * i / nOut, h: 0, lev: 1 });
      return cells;
    },

    // ---------------------------------------------------------------- tuning by superposition of tagged rays
    tune(input, P, scene, NR) {
      const t0 = Date.now(), md = RF.U.deepCopy(scene.modeD), notes = [];
      Object.assign(md, { aimMode: 'design', aimBox: null, aimTol: 0, itemReaim: P.tuneReaim === undefined ? 0 : P.tuneReaim });   // re-aim off: stricter than the judge (its per-point re-aim can only help)
      const sc = Object.assign({}, scene, { modeD: md });
      const GS = gridShell(RF.Spec.gridOpts(sc, 0)), WS = gridShell(RF.Spec.wideOpts(sc, 0));
      const nC = P.cells.length, power = input.source.power, QS = 0.25;   // aims move on a 0.25 deg grid (whole bins of both grids)
      const gS = Math.round(QS / GS.step), wS = Math.round(QS / WS.step), iZg = Math.round(-GS.h0 / GS.step), iZgL = Math.round((-P.hZ - GS.h0) / GS.step), iZgR = Math.round((P.hZ - GS.h0) / GS.step), iZw = Math.round(-WS.h0 / WS.step);
      const eScale = NR / 20e6;   // judge's 20 M rays: scale the variance so noise verdicts read as they will there
      const mk = (Sh) => ({ nh: Sh.nh, nv: Sh.nv, h0: Sh.h0, v0: Sh.v0, step: Sh.step, h1: Sh.h0 + Sh.nh * Sh.step, v1: Sh.v0 + Sh.nv * Sh.step, conv: Sh.conv, distance: Infinity, centre: Sh.centre,
        E: new Float64Array(Sh.nh * Sh.nv), E2: new Float64Array(Sh.nh * Sh.nv), Om: Sh.Om, lmWindow: 0, lmExit: 0, rays: 0, coverage: NR, N: NR, streamed: true, eRay: power / 20e6,
        sat: { E: new Float64Array((Sh.nh + 1) * (Sh.nv + 1)), E2: new Float64Array((Sh.nh + 1) * (Sh.nv + 1)), Om: Sh.satOm } });
      const G = mk(GS), W = mk(WS);
      const satInto = (S, a, nh, nv) => { const Wd = nh + 1; for (let j = 0; j < nv; j++) { let row = 0; for (let i = 0; i < nh; i++) { row += a[j * nh + i]; S[(j + 1) * Wd + i + 1] = S[j * Wd + i + 1] + row; } } };
      let sets = [], evals = 0;
      // state: per cell, which traced set its rays come from and its shift (in 0.25 deg steps) relative to that set's aim
      // add (sg = +1) or remove (-1) one cell's light at (set, shift) with filter transmissions TL / TR
      const apply = (k, si, sh, c, sg) => {
        const s = sets[si], a0 = s.start[k], a1 = s.start[k + 1], dg = sh * gS, dw = sh * wS;
        for (let m = a0; m < a1; m++) {
          let e = s.e[m];
          if (s.glow[m]) { const ii = s.ig[m] + dg, T = ii < iZgL ? c.TL : ii < iZg ? c.TLi : ii < iZgR ? c.TRi : c.TR; if (!(T > 0)) continue; e *= T; }
          const e2 = e * e * eScale;
          const i = s.ig[m] + dg, j = s.jg[m];
          if (i >= 0 && i < G.nh && j >= 0 && j < G.nv) { const q = j * G.nh + i; G.E[q] += sg * e; G.E2[q] += sg * e2; G.lmWindow += sg * e; }
          const iw = s.iw[m] + dw, jw = s.jw[m];
          if (iw >= 0 && iw < W.nh && jw >= 0 && jw < W.nv) { const q = jw * W.nh + iw; W.E[q] += sg * e; W.E2[q] += sg * e2; }
        }
      };
      const score = () => {
        evals++;
        satInto(G.sat.E, G.E, G.nh, G.nv); satInto(G.sat.E2, G.E2, G.nh, G.nv); satInto(W.sat.E, W.E, W.nh, W.nv); satInto(W.sat.E2, W.E2, W.nh, W.nv);
        G.lmExit = G.lmWindow; W.lmWindow = W.lmExit = G.lmWindow;
        return benchScore(G, W, md, power);
      };
      // candidate c = { lev[k], H[k] (aim in QS steps), TL, TR }; the traced set a cell's rays come from: setFor(k, lev, H)
      let setFor = null;
      const rebuildC = (c) => { G.E.fill(0); G.E2.fill(0); W.E.fill(0); W.E2.fill(0); G.lmWindow = 0; for (let k = 0; k < nC; k++) { const q = setFor(k, c.lev[k], c.H[k]); apply(k, q.si, q.sh, c, 1); } };
      const search = (c, best, steps, maxEvals, opts) => {
        rebuildC(c); const e0 = evals, more = () => evals - e0 < maxEvals;
        const moveCell = (k, lev, H) => {
          const o = setFor(k, c.lev[k], c.H[k]), q = setFor(k, lev, H); if (!q) return false;
          apply(k, o.si, o.sh, c, -1); apply(k, q.si, q.sh, c, 1);
          const r = score();
          if (r.obj > best.obj + 1e-6) { best = r; c.lev[k] = lev; c.H[k] = H; return true; }
          apply(k, q.si, q.sh, c, -1); apply(k, o.si, o.sh, c, 1); return false;
        };
        for (const st of steps) {
          let improved = true, rounds = 0;
          while (improved && rounds < 3 && more()) {
            improved = false; rounds++;
            for (let k = 0; k < nC && more(); k++) {
              for (const d of [st, -st]) { const H = c.H[k] + d; if (Math.abs(H * QS) <= P.hLim && (!opts || Math.abs(H - opts.H0[k]) <= opts.trust) && moveCell(k, c.lev[k], H)) { improved = true; break; } }
              if (opts && opts.levels === false) continue;
              if (st >= 4) for (let L = 0; L < P.levels.length; L++) if (L !== c.lev[k] && moveCell(k, L, c.H[k])) improved = true;
            }
            for (const key of ['TL', 'TLi', 'TRi', 'TR']) for (const f of [1.25, 0.8]) {
              const T = Math.max(0.014, Math.min(0.2, c[key] * f)); if (T === c[key]) continue;
              const c2 = Object.assign({}, c, { [key]: T }); rebuildC(c2); const r = score();
              if (r.obj > best.obj + 1e-6) { best = r; c[key] = T; improved = true; } else rebuildC(c);
            }
          }
        }
        return best;
      };
      const traceSet = (cells) => { const s = this.traceTagged(input, Object.assign({}, P, { cells }), sc, NR, GS, WS); s.H = cells.map((x) => Math.round(x.h / QS)); return s; };
      // round 0: traced sets for every (level, aim base), all cells at that aim; a cell reads the set of the nearest base
      const bases = (P.hBases || [-7, 0, 7]).map((h) => Math.round(h / QS)), nB = bases.length;
      for (let L = 0; L < P.levels.length; L++) for (const bq of bases) sets.push(traceSet(P.cells.map((x) => Object.assign({}, x, { h: bq * QS, lev: L }))));
      setFor = (k, lev, H) => { let bi = 0; for (let i = 1; i < nB; i++) if (Math.abs(H - bases[i]) < Math.abs(H - bases[bi])) bi = i; return { si: lev * nB + bi, sh: H - bases[bi] }; };
      const init = P.initH || this.initSpread(P);
      const fresh = () => ({ lev: P.cells.map((x) => x.lev === undefined ? 1 : x.lev), H: init.map((h) => Math.round(h / QS)), TL: P.TL, TR: P.TR, TLi: P.TLi, TRi: P.TRi });
      // round 0 once per aim limit (a narrow and the full one: a wide search can land in a basin that leaks above the cut far
      // out), each from the same start on the same traced sets; then trace each result and refine the better one
      const hlFull = P.hLim, lims = [...new Set((P.hLims || [10, hlFull]).map((x) => Math.min(x, hlFull)))];
      let c = null, best = null, s0 = 0;
      const r0 = lims.map((lim) => {
        const cc = fresh(); rebuildC(cc); const b0 = score(); s0 = b0.score;
        P.hLim = lim; const b = search(cc, b0, P.steps || [16, 8, 4, 2], P.evals0 || 600); P.hLim = hlFull;
        return { c: cc, b, lim };
      });
      if (r0.length === 1) { c = r0[0].c; best = r0[0].b; }
      else {
        let bi = -1, bp = -Infinity;
        r0.forEach((q, i) => {
          const cells = P.cells.map((x, k) => Object.assign({}, x, { h: q.c.H[k] * QS, lev: q.c.lev[k] }));
          sets = [traceSet(cells)]; const H0 = q.c.H.slice(); setFor = (k, lev, H) => (lev === q.c.lev[k] ? { si: 0, sh: H - H0[k] } : null);
          rebuildC(q.c); const real = score(); q.real = real;
          if (real.pick > bp) { bp = real.pick; bi = i; }
        });
        c = r0[bi].c; best = r0[bi].real;
        notes.push(`round 0 per aim limit: ${r0.map((q) => '±' + q.lim + ' predicted ' + q.b.score.toFixed(3) + ' traced ' + q.real.score.toFixed(3)).join(', ')}; refining ±${r0[bi].lim}`);
      }
      notes.push(`round 0 (${lims.length} x ${(P.levels.length * (P.hBases || [-7, 0, 7]).length)} sets): ${s0.toFixed(3)} -> predicted ${best.score.toFixed(3)}`);
      // refinement: trace the design as it stands (its own rays: exact at shift 0), then moves within a trust region
      let keep = null;
      const nRef = P.refine === undefined ? 4 : P.refine;
      for (let r = 1; r <= nRef + 1; r++) {
        const cells = P.cells.map((x, k) => Object.assign({}, x, { h: c.H[k] * QS, lev: c.lev[k] }));
        sets = [traceSet(cells)];
        const H0 = c.H.slice(); setFor = (k, lev, H) => (lev === c.lev[k] || lev === undefined ? { si: 0, sh: H - H0[k] } : null);
        rebuildC(c); const real = score();
        notes.push(`traced ${real.score.toFixed(3)}`);
        if (!keep || real.pick > keep.r.pick) keep = { r: real, cells, T: { TL: c.TL, TR: c.TR, TLi: c.TLi, TRi: c.TRi } };
        if (r > nRef) break;
        const levNow = c.lev.slice(); setFor = (k, lev, H) => (lev === levNow[k] ? { si: 0, sh: H - H0[k] } : null);
        best = search(c, real, [4, 2, 1], P.evals1 || 150, { H0, trust: 8, levels: false });
        notes.push(`-> ${best.score.toFixed(3)}`);
      }
      P.cells = keep.cells; Object.assign(P, keep.T);
      const t = keep.r.terms;
      return { best: keep.r, note: `tuning ${((Date.now() - t0) / 1000).toFixed(1)} s, ${evals} evaluations: ${notes.join(', ')} | kept ${keep.r.score.toFixed(3)} (reach ${t.reach.toFixed(3)} otf ${t.otf.toFixed(3)} comp ${t.comp.toFixed(2)} supp ${t.supp.toFixed(2)} uns ${t.uns.toFixed(3)} glare ${t.glare.toFixed(3)}; fails ${keep.r.fails.join(', ') || 'none'}) | h ${P.cells.map((x) => x.h).join(' ')} | lev ${P.cells.map((x) => x.lev).join('')} | T L ${P.TL.toFixed(3)} Li ${P.TLi.toFixed(3)} Ri ${P.TRi.toFixed(3)} R ${P.TR.toFixed(3)}` };
    },

    initSpread(P) {
      // inner (big-image) cells wide, outer cells near the hot spot, right of centre
      return P.cells.map((c, k) => (c.r0 === 0 && P.cells.length > 4 ? [-10, 3, 10, -4][k % 4] : [1, 3, -1, 5, 2, -3][k % 6]));
    },

    // trace the design once with the filter at a marker transmission TAG: every exit ray that came off a bowl cell, grouped
    // by cell, as bin indices of the far-field grids GS (spec window) and WS (wide), its energy, and whether it came
    // through the filter (its energy carries the TAG factor: far below any reflect / lens loss combination)
    traceTagged(input, Q, sc, N, GS, WS) {
      const TAG = 0.3, out = this.design(input, Object.assign({}, Q, { TL: TAG, TR: TAG, TLi: TAG, TRi: TAG }));
      const X = RF.Solvers.expandLenses(out.surfaces.concat(input.fixed || []), { media: !!(sc.sim && sc.sim.media) });
      const sim = Object.assign({}, sc.sim, { bounces: Math.max(sc.sim.bounces | 0, 3) + 2 });
      const Pt = RF.Engine.prepare(Object.assign({}, sc, { sim }), X.surfaces);
      Pt.recordExit = true; Pt.exitCap = N; Pt.recordHits = true; Pt.hitCap = 1;
      const c = RF.Engine.runSync(Pt, N, 0), x = c.ex, e0 = input.source.power / N;
      const cellOf = new Int16Array(Pt.G.n + 1).fill(-1);
      for (let k = 0; k < Pt.G.n; k++) { const id = Pt.G.metas[k].id; if (/^cell\d+$/.test(id)) cellOf[k + 1] = +id.slice(4); }
      const nC = Q.cells.length, cnt = new Int32Array(nC + 1), conv = GS.conv, tag = new Int16Array(x.n);
      for (let m = 0; m < x.n; m++) { const kk = cellOf[c.rayK[x.i[m]]]; tag[m] = kk; if (kk >= 0) cnt[kk]++; }
      const start = new Int32Array(nC + 1); for (let k = 0; k < nC; k++) start[k + 1] = start[k] + cnt[k];
      const at = start.slice(0, nC), n = start[nC];
      const ig = new Int32Array(n), jg = new Int32Array(n), iw = new Int32Array(n), jw = new Int32Array(n), E = new Float32Array(n), glow = new Uint8Array(n);
      for (let m = 0; m < x.n; m++) {
        const kk = tag[m]; if (kk < 0) continue;
        const q = 3 * m, r = RF.FarField.hvOf([x.d[q], x.d[q + 1], x.d[q + 2]], conv), p = at[kk]++;
        ig[p] = Math.floor((r[0] - GS.h0) / GS.step); jg[p] = Math.floor((r[1] - GS.v0) / GS.step);
        iw[p] = Math.floor((r[0] - WS.h0) / WS.step); jw[p] = Math.floor((r[1] - WS.v0) / WS.step);
        const g = x.e[m] < 0.32 * e0; glow[p] = g ? 1 : 0; E[p] = g ? x.e[m] / TAG : x.e[m];
      }
      return { ig, jg, iw, jw, e: E, glow, start, n };
    },

    // ---------------------------------------------------------------- geometry
    design(input, P) {
      const V = RF.V, src = input.source, p = src.pos, env = input.envelope, notes = [];
      const xf = env.center[0] + env.half[0], Rh = Math.min(env.half[1], env.half[2]);
      const refl = input.limits.reflectivity, S = [];
      // nominal ellipsoid: vertex v behind the filament, F1 on it, F2 = D2 ahead (local z along +x)
      const v = P.v, D2 = P.D2, a = v + D2 / 2, c = D2 / 2, b2 = v * (v + D2), R = b2 / a, k = -(c * c) / (a * a);
      const b = Math.sqrt(b2), rim = Math.min(P.rimR, b * 0.999);
      const keep = env.keepOut || 0;
      let r0 = 0;
      if (v < keep + 0.2) for (r0 = 0; r0 < rim; r0 += 0.25) { const z = -v + RF.Geo.conicSag(R, k, r0); if (Math.hypot(z, r0) > keep + 0.2) break; }
      const efl = P.lens.efl;
      // bowl cells: ellipsoids with foci F1 and their own image point F2c, clipped to pie sectors of the nominal bowl seen
      // along the axis. All cells share one frame (local z = beam axis), so the sectors tile exactly.
      const rA = r0 + 0.05, F1 = p.slice(), E = [[0, 1, 0], [0, 0, 1], [1, 0, 0]];
      P.cells.forEach((cl, i) => {
        const ra = rA + (rim - rA) * cl.r0, rb = rA + (rim - rA) * cl.r1, f0 = cl.p0 * D2R, f1 = cl.p1 * D2R, fc = (f0 + f1) / 2;
        const lv = P.levels[cl.lev === undefined ? 1 : cl.lev];
        const F2c = [p[0] + D2, p[1] + efl * Math.tan((cl.h || 0) * D2R), p[2] + efl * Math.tan(-lv * D2R)];
        const rc = Math.sqrt((ra * ra + rb * rb) / 2), Pn = [p[0] - v + RF.Geo.conicSag(R, k, rc), p[1] + rc * Math.cos(fc), p[2] + rc * Math.sin(fc)];
        const ak = (V.dist(Pn, F1) + V.dist(Pn, F2c)) / 2, C = V.mul(V.add(F1, F2c), 0.5), cc = V.dist(F1, F2c) / 2, bk2 = ak * ak - cc * cc, u = V.norm(V.sub(F2c, F1));
        const M = [0, 1, 2].map((i2) => [0, 1, 2].map((j2) => (i2 === j2 ? 1 / bk2 : 0) + u[i2] * u[j2] * (1 / (ak * ak) - 1 / bk2)));
        const Mv = (x) => [0, 1, 2].map((i2) => M[i2][0] * x[0] + M[i2][1] * x[1] + M[i2][2] * x[2]);
        const A = [0, 1, 2].map((i2) => [0, 1, 2].map((j2) => V.dot(E[i2], Mv(E[j2]))));
        const g = Mv(V.sub(Pn, C)), bq = [0, 1, 2].map((i2) => 2 * V.dot(E[i2], g)), s = 1 / Math.hypot(bq[0], bq[1], bq[2]);
        const NO = Math.max(2, Math.ceil(Math.abs(cl.p1 - cl.p0) / 5)), pts3 = [];
        const at = (r, f) => [Pn[0], p[1] + r * Math.cos(f), p[2] + r * Math.sin(f)];
        pts3.push(at(ra, f0)); if (cl.r0 > 0) pts3.push(at(ra, f1));
        for (let j = 0; j <= NO; j++) pts3.push(at(rb, f1 + (f0 - f1) * j / NO));
        S.push({ type: 'quad', id: 'cell' + i, P: Pn, n: [1, 0, 0], ref: [0, 1, 0], clip: { kind: 'poly', pts3 }, front: 1,
          quadric: { A: [A[0][0] * s, A[1][1] * s, A[2][2] * s, A[0][1] * s, A[0][2] * s, A[1][2] * s], b: bq.map((x) => x * s) },
          optics: { interaction: 'reflect', reflectivity: refl } });
      });
      const zRim = -v + RF.Geo.conicSag(R, k, rim);
      // ---- shield at F2: absorbing edge = the cut-off (the lens inverts: beam right = +y, beam up = -z on this plane)
      const xs = p[0] + D2, f = efl;
      // cut-off line in the beam, cutAt(h) deg: cutL left of the step, ramping (stepDeg) up to cutR on the right, and
      // dropping by wingSlope deg/deg beyond |h| = wingH (wide-field lens blur needs the room), at most wingMax
      const rT = Rh - 0.6, hOf = (y) => Math.atan(y / f) / D2R, yOf = (h) => f * Math.tan(h * D2R);
      const rampW = Math.abs(P.cutR - P.cutL) / Math.tan(P.stepDeg * D2R);
      const cutAt = (h) => {
        let c0 = h <= P.stepAt ? P.cutL : h >= P.stepAt + rampW ? P.cutR : P.cutL + (P.cutR - P.cutL) * (h - P.stepAt) / Math.max(1e-9, rampW);
        const ex = Math.abs(h) - P.wingH; if (ex > 0) c0 -= Math.min(P.wingMax, ex * P.wingSlope);
        return c0;
      };
      const zTop = (y) => f * Math.tan(-cutAt(hOf(y)) * D2R);
      const hMax = hOf(rT) - 1e-6, bp = new Set([-hMax, hMax, 0, P.stepAt, P.stepAt + rampW]); if (P.hZ < hMax) { bp.add(P.hZ); bp.add(-P.hZ); }
      if (P.wingH < hMax) for (const sg of [-1, 1]) { for (let h = P.wingH; h < Math.min(hMax, P.wingH + P.wingMax / Math.max(1e-9, P.wingSlope)); h += 1.5) bp.add(sg * h); bp.add(sg * Math.min(hMax, P.wingH + P.wingMax / Math.max(1e-9, P.wingSlope))); }
      const hs = [...bp].filter((h) => h >= -hMax && h <= hMax).sort((x, y) => x - y);
      const circle = []; for (let i = 0; i < 96; i++) { const t = 2 * Math.PI * i / 96; circle.push([rT * Math.cos(t), rT * Math.sin(t)]); }
      const clipHP = (poly, nx, nz, c0) => {          // keep nx*y + nz*z <= c0 (Sutherland-Hodgman), no repeated points
        const out = [], inside = (q) => nx * q[0] + nz * q[1] <= c0 + 1e-12;
        for (let i = 0; i < poly.length; i++) {
          const A = poly[i], B = poly[(i + 1) % poly.length], ia = inside(A), ib = inside(B);
          if (ia) out.push(A);
          if (ia !== ib) { const da = nx * A[0] + nz * A[1] - c0, db = nx * B[0] + nz * B[1] - c0, t = da / (da - db); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
        }
        const ded = []; for (const q of out) { const l = ded[ded.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 1e-6) ded.push(q); }
        while (ded.length > 1 && Math.hypot(ded[0][0] - ded[ded.length - 1][0], ded[0][1] - ded[ded.length - 1][1]) <= 1e-6) ded.pop();
        return ded;
      };
      const plane = (id, poly, opt) => { if (poly.length >= 3) S.push({ type: 'plane', id, P: [xs, p[1], p[2]], n: [-1, 0, 0], clip: { kind: 'poly', pts3: poly.map(([y, z]) => [xs, p[1] + y, p[2] + z]) }, optics: Object.assign({}, opt) }); };
      const ABS = { interaction: 'absorb', reflectivity: 0 };
      const glow = P.TL > 0 || P.TR > 0 || P.TLi > 0 || P.TRi > 0, gapZ = f * Math.tan(P.glowGap * D2R);
      // below a line through (yA, zA)-(yB, zB):  -(zB-zA) y + (yB-yA) z <= (yB-yA) zA - (zB-zA) yA
      const below = (poly, yA, zA, yB, zB) => clipHP(poly, -(zB - zA), yB - yA, (yB - yA) * zA - (zB - zA) * yA);
      const above = (poly, yA, zA, yB, zB) => clipHP(poly, (zB - zA), -(yB - yA), -((yB - yA) * zA - (zB - zA) * yA));
      for (let i = 0; i + 1 < hs.length; i++) {
        const yA = yOf(hs[i]), yB = yOf(hs[i + 1]); if (yB - yA < 1e-6) continue;
        const zA = zTop(yA + 1e-9), zB = zTop(yB - 1e-9);
        let band = clipHP(clipHP(circle, -1, 0, -yA), 1, 0, yB);
        band = below(band, yA, zA, yB, zB);
        if (!glow) { plane('shield' + i, band, ABS); continue; }
        plane('shield' + i, above(band, yA, zA - gapZ, yB, zB - gapZ), ABS);
        const hm = hOf((yA + yB) / 2), T = hm < -P.hZ ? P.TL : hm < 0 ? P.TLi : hm < P.hZ ? P.TRi : P.TR;
        plane('filter' + i, below(band, yA, zA - gapZ, yB, zB - gapZ), T > 0 ? { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: Math.min(1, T) } : ABS);
      }
      // ---- lens: flat front facing the shield, conic back
      const LD = P.lens, xL = xs + P.dist, rL = P.rL;
      S.push({ type: 'lens', id: 'lens', O: [xL, p[1], p[2]], W: [1, 0, 0], ref: [0, 1, 0], r: rL, front: { z: 0 }, back: { z: LD.t, R: LD.R2, k: LD.k2 }, ior: P.ior });
      // ---- tube from the bowl rim to the lens rim
      S.push({ type: 'rev', id: 'tube', O: p.slice(), W: [1, 0, 0], seg: { kind: 'line', z0: zRim + 0.05, r0: Math.min(rim + 1, Rh - 0.2), z1: xL - p[0], r1: Math.min(rL + 0.3, Rh - 0.2) }, front: 1,
        optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } });
      // ---- own cap disc for bulbs without one
      // a fixed cap only counts if it sits ahead of the filament on the beam axis (a side-mounted bulb's cap points sideways)
      const hasCap = (input.fixed || []).some((s) => s && s.P && s.P[0] - p[0] > 0.5
        && Math.hypot(s.P[1] - p[1], s.P[2] - p[2]) < ((s.clip && s.clip.r) || 0) && s.n && Math.abs(s.n[0]) > 0.7);
      if (!hasCap && P.capR > 0) S.push({ type: 'plane', id: 'cap', P: [p[0] + P.capD, p[1], p[2]], n: [-1, 0, 0], clip: { kind: 'disc', r: P.capR }, optics: { interaction: 'absorb', reflectivity: 0 } });
      notes.push(`bowl v ${v.toFixed(1)} D2 ${D2} rim ${rim.toFixed(1)} at ${zRim.toFixed(1)}; lens efl ${f.toFixed(1)} dist ${P.dist} r ${rL} R2 ${LD.R2.toFixed(2)} k2 ${LD.k2.toFixed(3)} t ${LD.t.toFixed(1)} blur ${(LD.rms / D2R).toFixed(3)} deg rms; back at ${(xL + LD.t - p[0]).toFixed(1)} of ${(xf - p[0]).toFixed(1)} mm`);
      return { surfaces: S, notes };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
