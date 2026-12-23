/* Flux headlamp bench: museember11-hl-h11's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-museember11-hl-h11--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* hl-h11: a faceted paraboloid-bowl reflector solver for a single-filament halogen
 * (axial filament, black top) in a round or rectangular housing, judged as designed
 * against FMVSS 108 LB2V (the spec in input.spec).
 *
 * Architecture (see NOTES.md for measurements):
 *  - Facets sit on a per-azimuth paraboloid shell (focus at the filament centre, rim at the
 *    housing's front-side edge), which captures ~82% of the bulb flux with no shelf/backface
 *    losses (a cylindrical bucket wall loses ~40% to backface hits between stacked facets).
 *  - Each facet is a collimating paraboloid segment (di = inf) whose axis is its aim direction.
 *    Its tile is the filament image: strongly anisotropic.  Side facets (left/right of the bulb)
 *    have a narrow vertical tile (filament diameter across), top/bottom facets a narrow
 *    horizontal tile (filament length along the beam).  The allocation exploits this:
 *    a "sub-edge" row just below the cut-off is formed only by side facets, the hot core and
 *    mid band by small-tile facets, wide/deep points by large-tile back facets.
 *  - Aim points are a partition of the LB2V beam (edge rows, hot core, wide, deep, a dim
 *    shelf above the cut-off on the right, faint glow points at 4U).  Facets are assigned to
 *    points by role priority, flux demand and tile suitability, subject to two geometric
 *    checks: the reflected chief ray must exit through the front opening, and must miss the
 *    bulb's black-top disc (input.fixed).
 *  - The design is then calibrated with traced spec verdicts (tools.trace, the judge's own
 *    readings at the scene seed): the sub-edge offset follows the measured cut-off position,
 *    leaking rows push the edge rows down, and under-lit shelf/glow/hotspot points swap in a
 *    facet from over-lit deep points.  Deterministic: fixed rays, fixed rules, no clock.
 */
RF.Solvers.register({
  id: 'hl-h11', name: 'H11 halogen low beam (faceted paraboloid bowl)', version: '1.0', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
  ],
  solve(input, settings, tools) {
    const D2R = Math.PI / 180, R2D = 180 / Math.PI;
    const S = input.source.pos.slice();
    const env = input.envelope;
    const refl = input.limits.reflectivity;
    const budget = Math.max(1, input.limits.maxFacets | 0);
    const keep = Math.max(env.keepOut || 0, (settings && settings.minDistance) || 0);
    const notes = [];
    const sq = (x) => x * x;
    const spec = input.spec || {};
    const aimLine = (spec.aim && isFinite(spec.aim.line)) ? spec.aim.line : -0.4;
    // main (high-intensity) cut-off height by H: flat at the aim line on the left,
    // rising to aimLine+0.5 on the right (the US shoulder; the dim shelf sits above it)
    function vcMain(h) { if (h <= 0) return aimLine; if (h < 1) return aimLine + 0.5 * h; return aimLine + 0.5; }
    // desired intensity shape (cd), used only for flux demands per aim point
    function Itarget(h, v) {
      const vc = vcMain(h); let I = 0;
      if (v > vc) {
        if (h > 0) I += 1400 * Math.exp(-sq((v - (aimLine + 1.25)) / 0.65)) * Math.exp(-sq((h - 2.5) / 4.5));
        I += 210 * Math.exp(-sq((v - 2.3) / 2.1)) * Math.exp(-sq(h / 11));
        if (v > 6) I *= Math.exp(-sq((v - 6) / 2));
        return I;
      }
      const dv = vc - v;
      I += 36000 * Math.exp(-sq((h - 2) / 5) - sq((v + 1.35) / 1.2));
      I += 19000 * Math.exp(-sq((dv - 0.55) / 1.05)) * Math.exp(-sq((h + 0.5) / 13));
      I += 8000 * Math.exp(-sq((v + 2.1) / 1.8)) * Math.exp(-sq(h / 20));
      I += 2200 * Math.exp(-sq((v + 4.3) / 2.0)) * Math.exp(-sq(h / 24));
      I *= 1 - 0.62 * Math.exp(-sq((h + 3.5) / 1.6) - sq((v + 0.86) / 0.8));   // dip at the capped 0.86D 3.5L point
      I *= 1 / (1 + Math.exp((Math.abs(h) - 25) / 2.5));
      I *= 1 / (1 + Math.exp((-v - 7.5) / 1.2));
      return I;
    }
    // ---- inner envelope and the per-azimuth paraboloid shell
    const margin = Math.max(0.8, Math.min(2.0, 0.05 * Math.min(env.half[0], env.half[1], env.half[2])));
    const inner = Object.assign({}, env, { half: env.half.map((x) => x - margin) });
    function dirSA(thDeg, Adeg) { const th = thDeg * D2R, A = Adeg * D2R; return [Math.cos(th), Math.sin(th) * Math.sin(A), Math.sin(th) * Math.cos(A)]; }
    function wallValYZ(y, z) {
      const c = inner.center, h = inner.half;
      if (inner.shape === 'box') return Math.max(Math.abs(y - c[1]) / h[1], Math.abs(z - c[2]) / h[2]);
      const ax = inner.axis === undefined ? 0 : inner.axis, i = (ax + 1) % 3, j = (ax + 2) % 3;
      const P = [0, 0, 0]; P[i] = y; P[j] = z;
      // for a cylinder on x (axis 0) this is the (y,z) ellipse; other axes are not expected here
      return Math.sqrt(sq((P[1] - c[1]) / h[1]) + sq((P[2] - c[2]) / h[2]));
    }
    const fCache = new Map();
    function fOf(Adeg) {
      const key = Math.round(Adeg * 4); if (fCache.has(key)) return fCache.get(key);
      const xf = inner.center[0] + inner.half[0] - S[0];
      let f = 10;
      if (xf > 0.5) {
        const wv = (th) => { const R = xf / Math.cos(th * D2R), d = dirSA(th, Adeg); return wallValYZ(S[1] + R * d[1], S[2] + R * d[2]); };
        if (wv(89.5) >= 1) {
          let lo = 0.01, hi = 89.5;
          for (let it = 0; it < 36; it++) { const mid = (lo + hi) / 2; if (wv(mid) < 1) lo = mid; else hi = mid; }
          const Rr = xf / Math.cos(hi * D2R);
          f = (Rr - xf) / 2;   // paraboloid through the front-side rim point, focus at S
        }
      }
      const fmaxBack = Math.max(2, S[0] - (inner.center[0] - inner.half[0]));
      f = Math.max(fmaxBack * 0.45, Math.min(f, fmaxBack));
      if (!(f > 0.5)) f = 0.5;
      fCache.set(key, f); return f;
    }
    function rimTheta(Adeg) {
      const f = fOf(Adeg), xf = inner.center[0] + inner.half[0] - S[0];
      return Math.atan2(Math.sqrt(Math.max(0, 4 * f * (xf + f))), xf) * R2D;
    }
    function shellR(thDeg, Adeg) { const f = fOf(Adeg); return 2 * f / Math.max(1e-6, 1 - Math.cos(thDeg * D2R)); }
    function srcI(dir) {
      const ax = RF.V.norm(input.source.axis);
      const th = Math.acos(Math.max(-1, Math.min(1, RF.V.dot(dir, ax))));
      return input.source.power / RF.Source.totalIntegral(input.source) * RF.Source.intensity(input.source, th);
    }
    // fixed discs (black top / cap): chief rays must miss them
    const discs = [];
    for (const sf of (input.fixed || [])) if (sf.clip && sf.clip.kind === 'disc' && sf.P) discs.push({ x: sf.P[0], cy: sf.P[1], cz: sf.P[2], r: sf.clip.r });
    function exitOK(f, ah) {
      const Pc = RF.V.add(S, RF.V.mul(f.dir, f.Rc * 0.94));
      if (!(ah[0] > 0.05)) return false;
      const xf = inner.center[0] + inner.half[0], t = (xf - Pc[0]) / ah[0];
      if (!(t > 0)) return false;
      if (!RF.Geo.envInside(inner, RF.V.add(Pc, RF.V.mul(ah, t * 0.999)), 0)) return false;
      for (const dc of discs) {
        if (Pc[0] < dc.x - 0.01) {
          const tc = (dc.x - Pc[0]) / ah[0];
          if (tc > 0) { const dy = Pc[1] + ah[1] * tc - dc.cy, dz = Pc[2] + ah[2] * tc - dc.cz; if (dy * dy + dz * dz < (dc.r + 0.15) * (dc.r + 0.15)) return false; }
        }
      }
      return true;
    }
    // ---- facet cells on the shell (theta from +x, azimuth A: 0 up, 90 left)
    const aspect = Math.max(inner.half[1], inner.half[2]) / Math.max(1, Math.min(inner.half[1], inner.half[2]));
    let bands = aspect > 1.6
      ? [[50, 62, 24], [62, 75, 24], [75, 88, 12], [88, 102, 10], [102, 120, 8], [120, 140, 6], [140, 162, 4], [162, 176, 4]]
      : [[50, 62, 16], [62, 75, 16], [75, 88, 16], [88, 102, 12], [102, 120, 10], [120, 140, 8], [140, 162, 6], [162, 176, 6]];
    const nominal = bands.reduce((s, b) => s + b[2], 0);
    if (budget < nominal) {
      const k = budget / nominal;
      bands = bands.map((b) => [b[0], b[1], Math.max(2, Math.round(b[2] * k))]);
      while (bands.reduce((s, b) => s + b[2], 0) > budget) { let bi = 0; for (let i = 1; i < bands.length; i++) if (bands[i][2] > bands[bi][2]) bi = i; bands[bi][2]--; }
    }
    const T = RF.Engine.designFrame(input.target);
    const facets = [];
    for (let bi = 0; bi < bands.length; bi++) {
      const tha = bands[bi][0], thb = bands[bi][1], NA = bands[bi][2];
      for (let a = 0; a < NA; a++) {
        const Aa = a * 360 / NA, Ab = (a + 1) * 360 / NA, Ac = (Aa + Ab) / 2;
        const th0 = Math.max(tha, rimTheta(Ac));
        if (th0 >= thb - 1) continue;
        const thc = (th0 + thb) / 2;
        let flux = 0; const NS = 3;
        for (let i = 0; i < NS; i++) for (let j = 0; j < NS; j++) {
          const thd = th0 + (i + 0.5) / NS * (thb - th0), Ad = Aa + (j + 0.5) / NS * (Ab - Aa);
          const d = dirSA(thd, Ad);
          flux += srcI(d) * Math.sin(thd * D2R) * (thb - th0) * D2R / NS * (Ab - Aa) * D2R / NS;
        }
        const dir = dirSA(thc, Ac), Rc = shellR(thc, Ac);
        if (!(Rc > keep + 2)) continue;
        // chief-ray tile (source image) at a nominal forward aim, in degrees
        let su = 1.2, sv = 1.2;
        try {
          const Pc0 = RF.V.add(S, RF.V.mul(dir, Rc * 0.86));
          const ah0 = RF.FarField.dirOf(0, -1, spec.conv || 'A');
          const Z0 = RF.V.add(S, RF.V.mul(ah0, 20000));
          const tm = RF.Solver.tileModel(T, input.source, { P: Pc0, S0: S, Z: Z0, flat: false, di: 1e308, apCov: [100, 0, 100] });
          if (tm.ok) { su = Math.sqrt(Math.max(0, tm.covS[0])) / 25000 * R2D; sv = Math.sqrt(Math.max(0, tm.covS[2])) / 25000 * R2D; }
        } catch (e) { /* keep defaults */ }
        facets.push({ bi, th0, thb, Aa, Ab, thc, Ac, dir, Rc, flux, su, sv, aim: null });
      }
    }
    if (facets.length > budget) facets.length = budget;
    // ---- aim points
    const params = { suboffAdj: -0.6, edgeScale: 1.0, edgeDown: 0 };
    function sigEff(f) { return Math.sqrt(sq(1.9 * f.sv) + 0.09); }
    function aimVFor(p, f) {
      if (!p) return 0;
      if (p.role === 'subedge') return vcMain(p.h) - (1.35 * f.sv + 0.1) - params.edgeDown;
      if (p.role === 'edge') { const se = sigEff(f); const eo = se <= 1.6 ? 1.5 * se + 0.35 : 2.75 + 2.2 * (se - 1.6); return vcMain(p.h) - Math.min(4.2, Math.max(0.9, eo * params.edgeScale)) - params.edgeDown * 0.5; }
      return p.v;
    }
    const pts = [];
    function addPt(h, v, role, om) { pts.push({ h, v, role, om, I: Itarget(h, v), dem: 0, assigned: [] }); }
    for (let h = -12; h <= 12.01; h += 3) addPt(h, vcMain(h) - 0.6, 'subedge', 3 * 1.1 * D2R * D2R);
    for (const h of [-2, 0, 2]) addPt(h, vcMain(h) - 0.6, 'subedge', 3 * 1.1 * D2R * D2R);
    for (let h = -14; h <= 14.01; h += 2) addPt(h, vcMain(h) - 1.9, 'edge', 2 * 1.3 * D2R * D2R);
    for (const h of [-2, 0, 2, 4, 6]) for (const v of [-2.3, -3.1]) addPt(h, v, 'coreb', 2 * 0.9 * D2R * D2R);
    for (const h of [-6, -3, 0, 3, 6, 9]) addPt(h, -3.9, 'cored', 3 * 1.1 * D2R * D2R);
    for (const h of [-18, -14, -10, 10, 14, 18]) addPt(h, -2.4, 'mid', 4 * 1.3 * D2R * D2R);
    for (const h of [-20, -16, -12, 12, 16, 20]) addPt(h, -2.0, 'wide', 4 * 1.3 * D2R * D2R);
    for (let h = -20; h <= 20.01; h += 4) addPt(h, -4.3, 'wide', 4 * 1.3 * D2R * D2R);
    for (const h of [-16, 0, 16]) addPt(h, -5.3, 'fore', 6 * 1.4 * D2R * D2R);
    addPt(-8, 0.1, 'above', 2 * 1.2 * D2R * D2R); addPt(-4, 0.1, 'above', 2 * 1.2 * D2R * D2R);
    addPt(2.2, 0.75, 'shelf', 2.2 * 1.0 * D2R * D2R); addPt(3, 1.3, 'shelf', 2.2 * 1.0 * D2R * D2R); addPt(1.8, 1.0, 'shelf', 2.2 * 1.0 * D2R * D2R);
    addPt(-4, 2.2, 'glow', 3 * 2 * D2R * D2R); addPt(-8, 3.2, 'glow', 3 * 2 * D2R * D2R); addPt(8, 3.2, 'glow', 3 * 2 * D2R * D2R);
    let sumDem = 0; for (const p of pts) { p.dem = p.I * p.om; sumDem += p.dem; }
    const Fcap = facets.reduce((s, f) => s + f.flux, 0) * refl;
    if (sumDem > 0) for (const p of pts) p.dem *= Fcap / sumDem;
    // ---- assignment
    const pool = facets.slice();
    function takeFromPool(f) { const i = pool.indexOf(f); if (i >= 0) pool.splice(i, 1); }
    function eligible(p, f) {
      if (p.role === 'subedge') return f.sv <= 0.55;
      if (p.role === 'hot') return f.sv <= 0.7;
      const vc = vcMain(p.h), vA = aimVFor(p, f);
      if (vA > vc) return true;
      return (vc - vA) >= 1.15 * sigEff(f) + 0.45;
    }
    function assignPoint(p, scoreFn, maxN) {
      const avail = pool.slice().sort(scoreFn);
      let got = 0, n = 0;
      for (const f of avail) {
        if (!pool.length || got >= p.dem || n >= maxN) break;
        if (!eligible(p, f)) continue;
        if (!exitOK(f, RF.FarField.dirOf(p.h, aimVFor(p, f), spec.conv || 'A'))) continue;
        takeFromPool(f); f.aim = p; p.assigned.push(f); got += f.flux * refl; n++;
      }
      return n;
    }
    const byEdge = (a, b) => (a.sv - b.sv) || (b.su - a.su);
    const byCore = (a, b) => (a.su * a.sv - b.su * b.sv);
    const byWide = (a, b) => (a.su - b.su) || (a.sv - b.sv);
    const byFore = (a, b) => (b.su * b.sv - a.su * a.sv);
    const byLowPeak = (a, b) => (a.flux / (a.su * a.sv) - b.flux / (b.su * b.sv));
    function doRole(role, scoreFn, maxN) {
      for (const p of pts.filter((q) => q.role === role).sort((x, y) => y.dem - x.dem)) assignPoint(p, scoreFn, maxN);
    }
    doRole('subedge', byEdge, 1);
    doRole('edge', byEdge, 2);
    doRole('coreb', byCore, 2);
    doRole('shelf', byLowPeak, 1);
    doRole('glow', byLowPeak, 1);
    doRole('cored', byCore, 2);
    doRole('mid', byCore, 2);
    doRole('wide', byWide, 2);
    doRole('fore', byFore, 2);
    // leftovers: cycle through points by target intensity; facets that fit nowhere near the
    // cut-off (large-tile back facets) go to the deepest points in rotation
    {
      const ps = pts.filter((q) => !['shelf', 'glow', 'above'].includes(q.role)).sort((a, b) => b.I - a.I);
      const deep = pts.filter((q) => q.v <= -3.5).sort((a, b) => b.I - a.I);
      let i = 0, guard = 0;
      while (pool.length && guard++ < 20000) {
        const p = ps[i % ps.length];
        const f = pool[pool.length - 1];
        const ah = RF.FarField.dirOf(p.h, aimVFor(p, f), spec.conv || 'A');
        if (eligible(p, f) && exitOK(f, ah)) {
          pool.pop(); f.aim = p; p.assigned.push(f);
        } else if (i >= ps.length * 3 && deep.length) {
          const dp = deep[i % deep.length];
          pool.pop(); f.aim = dp; dp.assigned.push(f);
        }
        i++;
      }
      while (pool.length) { const f = pool.pop(); const dp = deep.length ? deep[0] : pts[0]; f.aim = dp; dp.assigned.push(f); }
    }
    // ---- build surfaces from the current assignment + params
    const fBack = S[0] - (env.center[0] - env.half[0]);
    function buildFacet(f, idx) {
      const p = f.aim; if (!p) return null;
      if (!f.diOverride && !f._fillDone && fBack > 30 && ['mid', 'wide', 'cored', 'fore'].includes(p.role) && f.su < 0.55 && f.sv < 0.55) {
        f._fillDone = true;
        try {
          const ah0 = RF.FarField.dirOf(p.h, aimVFor(p, f), spec.conv || 'A');
          const Pc0 = RF.V.add(S, RF.V.mul(f.dir, f.Rc * 0.94));
          const Z0 = RF.V.add(S, RF.V.mul(ah0, 20000));
          const hh = f.Rc * 0.16;
          const sv = RF.Solver.solveVergence(T, input.source, { P: Pc0, S0: S, Z: Z0, apCov: [hh * hh / 3, 0, hh * hh / 3] }, 25000 * Math.tan(0.9 * D2R));
          if (sv && sv.ok && isFinite(sv.di) && sv.di > 0) { f.diOverride = sv.di; f.su = f.sv = 0.9; }
        } catch (e) { /* keep collimating */ }
      }
      const ah = RF.FarField.dirOf(p.h, aimVFor(p, f), spec.conv || 'A');
      const Zp = RF.V.add(S, RF.V.mul(ah, 20000));
      for (const pull of [0.94, 0.88, 0.8, 0.7, 0.6]) {
        const Pc = RF.V.add(S, RF.V.mul(f.dir, f.Rc * pull));
        const fq = RF.Geo.facetQuadric(Pc, S, Zp, f.diOverride || 1e308);
        for (const shrink of [1.12, 1, 0.85, 0.7, 0.55]) {
          const cdirs = [[f.th0, f.Aa], [f.thb, f.Aa], [f.thb, f.Ab], [f.th0, f.Ab]].map(([th, A]) => {
            const d = dirSA(th, A);
            return RF.V.norm(RF.V.add(RF.V.mul(f.dir, 1 - shrink), RF.V.mul(d, shrink)));
          });
          const pts3 = []; let ok = true;
          for (const d of cdirs) {
            const den = RF.V.dot(fq.n, d);
            const tf = den !== 0 ? RF.V.dot(fq.n, RF.V.sub(Pc, S)) / den : NaN;
            const roots = RF.Geo.quadricRay(fq.A, fq.b, Pc, S, d).filter((t) => t > 0);
            if (!roots.length) { ok = false; break; }
            const t = roots.reduce((m, x) => (Math.abs(x - tf) < Math.abs(m - tf) ? x : m), roots[0]);
            pts3.push(RF.V.add(S, RF.V.mul(d, t)));
          }
          if (!ok) continue;
          if (!pts3.every((q) => RF.Geo.envInside(env, q, 0) && RF.V.dist(q, S) > keep + 0.05)) continue;
          if (!RF.Geo.envInside(env, Pc, 0)) continue;
          return { type: 'facet', id: 'F' + idx, P: Pc, S0: S.slice(), Z: Zp, flat: false, di: f.diOverride || 1e308, clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
        }
      }
      return null;
    }
    function buildAll() {
      const out = []; let dropped = 0;
      facets.forEach((f, i) => { const s = buildFacet(f, i); if (s) out.push(s); else dropped++; });
      return { surfaces: out, dropped };
    }
    // ---- traced calibration
    function probeTargets() {
      const list = [];
      for (const it of (spec.items || [])) {
        if (it.kind === 'point') {
          let tg = 0;
          if (it.min > 0 && it.max > 0) tg = Math.sqrt(it.min * it.max);
          else if (it.min > 0) tg = it.min * 1.7;
          else if (it.max > 0) tg = it.max * 0.55;
          list.push({ h: it.h, v: it.v, id: it.id, name: it.name, tg });
        } else if (it.kind === 'zone' && it.poly) {
          const h = it.poly.reduce((s, q) => s + q[0], 0) / it.poly.length;
          const v = it.poly.reduce((s, q) => s + q[1], 0) / it.poly.length;
          let tg = 0;
          if (it.min > 0 && it.max > 0) tg = Math.sqrt(it.min * it.max);
          else if (it.min > 0) tg = it.min * 1.7;
          else if (it.max > 0) tg = it.max * 0.55;
          list.push({ h, v, id: it.id, name: it.name, tg });
        }
      }
      for (const [h, v] of [[0, -0.46], [-6, -0.46], [6, -0.46], [-11, -0.5], [11, -0.5],  [1.2, 1.5], [3, 1.5], [-2, 0.5], [-2, 1.0], [1.2, 0.5], [3, 0.5]]) list.push({ h, v, id: 'reach', name: 'reach', tg: 12000 });
      return list;
    }
    function peakEst(f) { return f.flux / (2 * Math.PI * (f.su * D2R) * (f.sv * D2R)); }
    function findPt(h, v) {
      let best = null, bd = 1e9;
      for (const p of pts) { const d = sq(p.h - h) + sq(p.v - v); if (d < bd) { bd = d; best = p; } }
      return best;
    }
    function swapAim(recipientPt, pred, peakTarget, roles) {
      // move one donor facet (currently aimed at a deep point) to recipientPt; the recipient's old facet takes the donor's point
      const donors = facets.filter((f) => f.aim && f.aim !== recipientPt && (roles || ['fore', 'wide', 'cored', 'glow', 'shelf']).includes(f.aim.role) && pred(f));
      if (!donors.length || !recipientPt.assigned.length) return false;
      if (peakTarget) donors.sort((a, b) => Math.abs(Math.log(peakEst(a) / peakTarget)) - Math.abs(Math.log(peakEst(b) / peakTarget)));
      const recip = recipientPt.assigned[0];
      let donor = null;
      for (const cand of donors) {
        const ah = RF.FarField.dirOf(recipientPt.h, aimVFor(recipientPt, cand), spec.conv || 'A');
        if (exitOK(cand, ah)) { donor = cand; break; }
      }
      if (!donor) return false;
      const oldDonorPt = donor.aim;
      const i1 = oldDonorPt.assigned.indexOf(donor);
      if (i1 >= 0) oldDonorPt.assigned.splice(i1, 1);
      donor.aim = recipientPt; recipientPt.assigned.push(donor);
      if (recip) { recip.aim = oldDonorPt; oldDonorPt.assigned.push(recip); const i2 = recipientPt.assigned.indexOf(recip); if (i2 >= 0) recipientPt.assigned.splice(i2, 1); }
      return true;
    }
    let best = null;
    const canTrace = tools && typeof tools.trace === 'function';
    const rounds = canTrace ? 4 : 1;
    for (let round = 0; round < rounds; round++) {
      const built = buildAll();
      if (tools.progress) tools.progress(0.15 + 0.25 * round);
      let scoreKey = null;
      if (canTrace && built.surfaces.length) {
        let tr = null;
        try {
          const targets = probeTargets();
          tr = tools.trace(built.surfaces, { rays: 800000, spec: true, road: true, probe: targets.map((t) => [t.h, t.v, 0]) });
        } catch (e) { tr = null; }
        if (tr && tr.spec) {
          const rows = tr.spec.rows || [];
          let failsReg = 0, failsSup = 0, marginSum = 0;
          for (const r of rows) {
            const sup = r.name && /bench/.test(r.name);
            if (r.verdict === 'fail') { if (sup) failsSup++; else failsReg++; }
            marginSum += Math.max(-1, Math.min(1, r.margin || 0));
          }
          const reachSum = tr.road ? ((tr.road.right || 0) + (tr.road.left || 0)) : 0;
          scoreKey = [failsReg, failsSup, -marginSum, -reachSum];
          const keyLess = (a, b) => { for (let i = 0; i < a.length; i++) { if (a[i] < b[i] - 1e-9) return true; if (a[i] > b[i] + 1e-9) return false; } return false; };
          if (!best || keyLess(scoreKey, best.key)) best = { key: scoreKey, surfaces: built.surfaces, dropped: built.dropped };
          const probeVals = new Map();
          if (tr.spec.probe) probeTargets().forEach((t, i) => probeVals.set(t.h.toFixed(2) + ',' + t.v.toFixed(2), tr.spec.probe[i].cd));
          const probeAt = (h, v) => {
            let tg = null, bd = 1e9;
            for (const t of probeTargets()) { const d = sq(t.h - h) + sq(t.v - v); if (d < bd) { bd = d; tg = t; } }
            return tg && bd < 1.2 ? probeVals.get(tg.h.toFixed(2) + ',' + tg.v.toFixed(2)) : undefined;
          };
          const rowNamed = (nm) => rows.find((r) => r.name === nm);
          let adj = [];
          // left above-cutoff leak (0.5U/1U zones): drop the edge rows further below the cut-off
          {
            const lk05 = probeAt(-2, 0.5), lk10 = probeAt(-2, 1.0);
            if ((lk05 !== undefined && lk05 > 1100) || (lk10 !== undefined && lk10 > 750)) {
              params.edgeDown = Math.min(1.8, params.edgeDown + Math.max(0.3, Math.min(0.8, ((lk05 || 0) - 1100) / 1500 + 0.3)));
              adj.push('edgeDown->' + params.edgeDown.toFixed(2) + ' (left leak 0.5U ' + Math.round(lk05 || 0) + ', 1U ' + Math.round(lk10 || 0) + ')');
            }
          }
          // shelf (near (2,0.5)): needs 500..2700 cd; swap in a stronger facet if it is starved
          const shelfV = probeAt(2, 0.5);
          if (shelfV !== undefined && shelfV < 650) {
            const sp = findPt(2, 0.65);
            if (sp && swapAim(sp, (f) => peakEst(f) > 1200 && peakEst(f) < 3400 && f.sv <= 1.35, 2100)) adj.push('shelf swap (was ' + Math.round(shelfV) + ' cd)');
          }
          // shelf too strong at 1.5U (zone max 1400 to the right): swap in a weaker facet per shelf point
          for (const sp2 of pts.filter((q) => q.role === 'shelf').sort((a, b) => peakEst(b.assigned[0] || a) - peakEst(a.assigned[0] || b))) {
            const sv15 = probeAt(sp2.h, 1.5);
            const recip = sp2.assigned[0];
            const recipPk = recip ? peakEst(recip) : 0;
            if (sv15 !== undefined && sv15 > 750 && recip && recipPk > 1800) {
              // defocus the strong facet itself to a ~1100 cd tile (keeps its flux on the shelf strip)
              let done = false;
              try {
                const ah = RF.FarField.dirOf(sp2.h, aimVFor(sp2, recip), spec.conv || 'A');
                const Pc0 = RF.V.add(S, RF.V.mul(recip.dir, recip.Rc * 0.94));
                const Z0 = RF.V.add(S, RF.V.mul(ah, 20000));
                const sigT = 25000 * Math.sqrt(Math.max(1, recip.flux * refl) / (2 * Math.PI * 1250));
                const hh = recip.Rc * 0.16;
                const sv = RF.Solver.solveVergence(T, input.source, { P: Pc0, S0: S, Z: Z0, apCov: [hh * hh / 3, 0, hh * hh / 3] }, sigT);
                if (sv && sv.ok && isFinite(sv.di) && sv.di > 0) { recip.diOverride = sv.di; recip.su = recip.sv = sigT / 25000 * R2D; done = true; }
              } catch (e) { done = false; }
              if (done) adj.push('shelf defocus-weaken at h=' + sp2.h + ' (1.5U was ' + Math.round(sv15) + ')');
              else if (swapAim(sp2, (f) => peakEst(f) < 2400, 900, ['fore', 'wide', 'cored'])) adj.push('shelf weaken at h=' + sp2.h + ' (1.5U was ' + Math.round(sv15) + ')');
            }
          }
          // shelf strip starved (0.5U 1R-3R min 500 across h=1..3): put ONE defocused facet on the shelf point,
          // sized by solveVergence so its tile peak lands near 1100 cd across the whole strip
          {
            const s05 = Math.min(probeAt(2, 0.5) || 0, probeAt(1.2, 0.5) || 0, probeAt(3, 0.5) || 0);
            if (shelfV !== undefined && s05 < 700) {
              const sp = findPt(2, 0.65);
              if (sp && sp.assigned.length) {
                const donors = facets.filter((f) => f.aim && ['fore', 'wide', 'cored'].includes(f.aim.role) && f.flux >= 8 && !f.diOverride)
                  .sort((a, b) => Math.abs(Math.log(peakEst(a) / 2600)) - Math.abs(Math.log(peakEst(b) / 2600)));
                let done = false;
                for (const donor of donors) {
                  const ah = RF.FarField.dirOf(sp.h, aimVFor(sp, donor), spec.conv || 'A');
                  if (!exitOK(donor, ah)) continue;
                  const recip = sp.assigned[0], oldPt = donor.aim;
                  const Pc0 = RF.V.add(S, RF.V.mul(donor.dir, donor.Rc * 0.94));
                  const Z0 = RF.V.add(S, RF.V.mul(ah, 20000));
                  const sigT = 25000 * Math.sqrt(Math.max(1, donor.flux * refl) / (2 * Math.PI * 1250));
                  let diOv = null;
                  try {
                    const fq0 = RF.Geo.facetQuadric(Pc0, S, Z0, 1e308);
                    const exey = RF.Solver.facetFrame(fq0, null);
                    const hh = donor.Rc * 0.16;
                    const sv = RF.Solver.solveVergence(T, input.source, { P: Pc0, S0: S, Z: Z0, apCov: [hh * hh / 3, 0, hh * hh / 3] }, sigT);
                    if (sv && sv.ok && isFinite(sv.di) && sv.di > 0) diOv = sv.di;
                  } catch (e) { diOv = null; }
                  if (!diOv) continue;
                  const i1 = oldPt.assigned.indexOf(donor); if (i1 >= 0) oldPt.assigned.splice(i1, 1);
                  donor.aim = sp; donor.diOverride = diOv; donor.su = donor.sv = sigT / 25000 * R2D;
                  sp.assigned = [donor];
                  recip.aim = oldPt; recip.diOverride = null; oldPt.assigned.push(recip);
                  adj.push('shelf defocus swap (0.5U min probe ' + Math.round(s05) + ' cd)');
                  done = true; break;
                }
                if (!done) { /* no usable donor this round */ }
              }
            }
          }
          // glow points 4U 8L/R (min 64): swap in a facet that actually delivers there (cap-safe)
          for (const gh of [-8, 8]) {
            const gv = probeAt(gh, 4);
            if (gv !== undefined && gv < 110) {
              const gp = findPt(gh, 4);
              if (gp && swapAim(gp, (f) => peakEst(f) > 700 && peakEst(f) < 1200 && f.su <= 1.7 && f.sv >= 0.85, 850)) adj.push('glow ' + gh + ' swap (was ' + Math.round(gv) + ' cd)');
            }
          }
          // hotspot (1.5D 2R, min 15000): strengthen via the nearest coreb point if slim
          const hotV = probeAt(2, -1.5);
          if (hotV !== undefined && hotV < 19000) {
            const hp = findPt(2, -2.3);
            if (hp && swapAim(hp, (f) => f.sv <= 0.95 && peakEst(f) > 1200, 4200)) adj.push('hotspot swap (was ' + Math.round(hotV) + ')');
          }
          // H4L/H8L holes (sharp-tile housings): move a modest deep facet onto the above-cutoff point
          for (const [ah2, athr] of [[-8, 220], [-4, 400]]) {
            const av = probeAt(ah2, 0);
            if (av !== undefined && av < athr) {
              const ap = findPt(ah2, 0.1);
              const donors = facets.filter((f) => f.aim && ['fore', 'wide', 'cored'].includes(f.aim.role) && peakEst(f) > 600 && peakEst(f) < 1800 && f.sv >= 0.8 && f.sv <= 1.5)
                .sort((a, b) => Math.abs(Math.log(peakEst(a) / 1000)) - Math.abs(Math.log(peakEst(b) / 1000)));
              for (const donor of donors) {
                const ah = RF.FarField.dirOf(ap.h, aimVFor(ap, donor), spec.conv || 'A');
                if (!exitOK(donor, ah)) continue;
                const oldPt = donor.aim; const i1 = oldPt.assigned.indexOf(donor);
                if (i1 >= 0) oldPt.assigned.splice(i1, 1);
                donor.aim = ap; ap.assigned.push(donor);
                adj.push('above-point facet at h=' + ah2 + ' (was ' + Math.round(av) + ' cd)');
                break;
              }
            }
          }
          // deep cap (4D 4R, max 12500): move facets aimed near (4,-4) out to the wide deep points
          const deepV = probeAt(4, -4);
          if (deepV !== undefined && deepV > 11000) {
            let moved = 0;
            for (const f of facets) {
              if (!f.aim) continue;
              const pp = f.aim;
              if (pp.v <= -3.5 && Math.abs(pp.h - 4) <= 3 && pp.role !== 'fore') {
                const dest = findPt(pp.h < 4 ? -16 : 16, -4.3);
                if (dest && dest !== pp && exitOK(f, RF.FarField.dirOf(dest.h, aimVFor(dest, f), spec.conv || 'A'))) {
                  const i1 = pp.assigned.indexOf(f); if (i1 >= 0) pp.assigned.splice(i1, 1);
                  f.aim = dest; dest.assigned.push(f); moved++;
                }
              }
            }
            if (moved) adj.push('deep-cap: moved ' + moved + ' facet(s) off (4,-4) (was ' + Math.round(deepV) + ')');
          }
          notes.push('round ' + round + ': ' + tr.spec.n.pass + ' pass / ' + tr.spec.n.fail + ' fail / ' + tr.spec.n.unsure + ' unsure, lmWin ' + Math.round(tr.spec.lmWindow || 0) + (adj.length ? ' | ' + adj.join('; ') : ''));
          if (round === rounds - 1) break;
          if (!adj.length && round >= 1) break;
        } else { break; }
      } else { break; }
    }
    const finalBuilt = best ? { surfaces: best.surfaces, dropped: best.dropped } : buildAll();
    notes.push('placed ' + finalBuilt.surfaces.length + ' facets, dropped ' + finalBuilt.dropped + ', captured ' + Math.round(Fcap) + ' lm of ' + input.source.power + ' lm through the bowl');
    if (tools.progress) tools.progress(1);
    return { surfaces: finalBuilt.surfaces, notes };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
