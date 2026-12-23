/* Flux headlamp bench: dsv41f1214-proj-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41f1214-proj-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — compact projector low-beam solver (US FMVSS LB2V, Spec mode).
 * Self-contained: uses only RF.* symbols in the solver environment (RF.Geo, RF.FarField, RF.Solvers).
 * Geometry (all mm, relative to input.source.pos, beam along +x, right = -y, up = +z):
 *   1 ellipsoidal reflector bowl + cutoff shield (two absorbing blades, shaped stop annulus)
 *   1 hyperbolic projector lens + 1 cylindrical field lens (disc aperture, horizontally offset)
 *   7 small curved (paraboloid) auxiliary facets that paint the sign/upper minima and the
 *       ±20° / 4°D corner minima and boost the 1.5°D 2°R hot-spot point.
 * The main projector is scaled to the envelope and source radiance; auxiliary radii scale to
 * source luminance so their candela stays in the required windows for different halogen bulbs.
 */
RF.Solvers.register({
  id: 'proj-low-us-v1',
  name: 'US projector low beam (reflector + shield + asphere + cylinder + sign facets)',
  version: '1.0',
  modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0,
      help: 'Reserved clearance preference (the lamp also respects envelope.keepOut).' },
  ],
  solve(input, settings, tools) {
    const src = input.source || {};
    const S = (src.pos || [0, 0, 0]).slice();
    const env = input.envelope;
    const Rf = input.limits && input.limits.reflectivity !== undefined ? input.limits.reflectivity : 0.9;
    const maxFacets = input.limits && input.limits.maxFacets ? input.limits.maxFacets : 10;
    const spec = input.spec || null;
    const items = (spec && Array.isArray(spec.items)) ? spec.items : [];
    const conv = (spec && spec.conv) || 'A';

    // ---- source luminance (cd/mm^2) of an opaque cylindrical coil, relative to HB3 1860 lm
    const rad = Math.max(0.05, +src.radius || 0.7), len = Math.max(0.05, +src.length || 5.1);
    const skin = 2 * Math.PI * rad * (rad + len);
    const Lsrc = (+src.power || 1860) / (Math.PI * skin);
    const L0 = 1860 / (Math.PI * 2 * Math.PI * 0.7 * (0.7 + 5.1)); // ~23.21 cd/mm^2
    const rho = Math.max(0.45, Math.min(1.8, Lsrc / L0));
    const ap = Math.max(0.84, Math.min(1.18, Math.pow(1 / rho, 0.5)));

    // ---- spec-driven auxiliary aim points
    const ctr = (it) => {
      if (!it) return null;
      if (it.kind === 'point' && it.h !== undefined) return [it.h, it.v];
      if (it.kind === 'zone' && Array.isArray(it.poly) && it.poly.length) {
        let h = 0, v = 0; for (const p of it.poly) { h += p[0]; v += p[1]; }
        return [h / it.poly.length, v / it.poly.length];
      }
      return null;
    };
    const near = (pred, h0, v0) => {
      let best = null, bd = 1e9;
      for (const it of items) {
        if (!pred(it)) continue;
        const c = ctr(it); if (!c) continue;
        const d = Math.abs(c[0] - h0) + Math.abs(c[1] - v0);
        if (d < bd) { bd = d; best = c; }
      }
      return (best && bd < 9) ? best : [h0, v0];
    };
    const limMin = (it) => it && it.min !== undefined && it.min !== null;
    const p2UL = near((it) => limMin(it) && (it.kind === 'point' || it.kind === 'zone'), -4, 2);
    const p4UL = near((it) => limMin(it) && (it.kind === 'point' || it.kind === 'zone'), -8, 4);
    const p4UR = near((it) => limMin(it) && (it.kind === 'point' || it.kind === 'zone'), 8, 4);
    const z05R = near((it) => limMin(it) && it.kind === 'zone', 2, 0.5);
    const z15R = near((it) => limMin(it) && it.kind === 'zone', 2, 1.5);
    const p4DL = near((it) => limMin(it), -20, -4);
    const p4DR = near((it) => limMin(it), 20, -4);
    const p15D2R = near((it) => limMin(it) && it.kind === 'point', 2, -1.5);
    const aimRlow = [(z05R[0] + z15R[0]) * 0.5, (z05R[1] + z15R[1]) * 0.5];

    // ---- envelope-relative scale (never enlarge beyond the tuned public module; shrink to fit)
    const C = env.center, Hh = env.half;
    const ax = env.axis === undefined ? 0 : env.axis;
    const i1 = (ax + 1) % 3, i2 = (ax + 2) % 3;
    const Rcap = Math.min(Hh[i1] > 0 ? Hh[i1] : 60, Hh[i2] > 0 ? Hh[i2] : 60);
    const front = C[0] + Hh[0], back = C[0] - Hh[0];
    const dF = Math.max(20, front - S[0]), dB = Math.max(10, S[0] - back);
    let s = Math.min(1, Rcap / 60, dF / 195, dB / 30);
    s = Math.max(0.28, s);
    // transverse (side-mounted) filaments spread the source image across the focal plane;
    // steering the beam a little further down restores the 1.5D hot spot and tames 0.86D 3.5L
    const axv = src.axis || [1, 0, 0];
    const axn = Math.hypot(axv[0] || 0, axv[1] || 0, axv[2] || 0) || 1;
    const uax = [ (axv[0] || 0) / axn, (axv[1] || 0) / axn, (axv[2] || 0) / axn ];
    const trans = Math.max(0, 1 - Math.abs(uax[0]));
    const transZ = (uax[2] * uax[2]) / Math.max(1e-6, uax[1] * uax[1] + uax[2] * uax[2] || 1);

    const baseAux = [
      // role, x, yMag, z, aim, radius  (public frame: right-side targets have world y<0)
      { role: 'Llow',  x: 30, y: 52, z: 0,   aim: p2UL,    r: 3.5, h: p2UL[0] > 0 ? 1 : -1 },
      { role: 'Lhigh', x: 50, y: 45, z: 12,  aim: p4UL,    r: 3.5, h: p4UL[0] > 0 ? 1 : -1 },
      { role: 'Rlow',  x: 30, y: 52, z: 0,   aim: aimRlow, r: 7.0, h: aimRlow[0] > 0 ? 1 : -1 },
      { role: 'Rhigh', x: 50, y: 45, z: 12,  aim: p4UR,    r: 3.0, h: p4UR[0] > 0 ? 1 : -1 },
      { role: 'D20L',  x: 35, y: 50, z: -14, aim: p4DL,    r: 5.0, h: p4DL[0] > 0 ? 1 : -1 },
      { role: 'D20R',  x: 35, y: 50, z: -14, aim: p4DR,    r: 5.0, h: p4DR[0] > 0 ? 1 : -1 },
      { role: 'Boost', x: 45, y: 52, z: 20,  aim: p15D2R,  r: 6.0, h: p15D2R[0] > 0 ? 1 : -1 },
    ];

    const build = (sc, auxR) => {
      const surf = [];
      const addP = (p) => [S[0] + p[0], S[1] + p[1], S[2] + p[2]];
      // public tuned module, scaled by sc (transverse apertures also by ap for source luminance)
      const xv = -15 * sc, d2 = 80 * sc, f = 60 * sc, rmax = 0.9;
      const lensA = 44 * sc * ap;
      const nIor = 1.49;
      const lensDz = (-0.17 - 0.38 * trans) * sc;
      const edge = 0.4 * sc;
      const sx = d2;
      const shieldHalfY = 35 * sc;
      const shieldZ0 = -35 * sc, shieldZ1 = 35 * sc;
      const zbot = 4.5 * sc;
      const stopR = 42 * sc * ap, stopOuter = 50 * sc;
      const cylF = 120 * sc * ap, cylHalfY = 44 * sc * ap, cylGap = 1 * sc, cylDy = -3.0 * sc * ap;
      const baffleX = 25 * sc, baffleR = 6 * sc;

      // reflector ellipsoid: foci at source (0) and (d2,0,0), vertex xv
      const a = d2 / 2 - xv, c = d2 / 2, e = c / a, b2 = a * a - c * c, R = b2 / a, k = -e * e;
      const rcon = Math.sqrt(Math.max(0, b2)) * rmax;
      surf.push({ type: 'rev', id: 'refl', group: 'A', O: S.slice(), W: [1, 0, 0], ref: [0, 1, 0],
        seg: { kind: 'conic', zv: xv, R, k, r0: 0.001, r1: rcon }, front: -1,
        optics: { interaction: 'reflect', reflectivity: Rf } });

      // shield: two absorbing strips leaving a horizontal slot [edge, zbot]
      const rectX = (x, y0, y1, za, zb) => [[S[0] + x, S[1] - y0, S[2] + za], [S[0] + x, S[1] + y0, S[2] + za],
        [S[0] + x, S[1] + y0, S[2] + zb], [S[0] + x, S[1] - y0, S[2] + zb]];
      surf.push({ type: 'plane', id: 'shield', group: 'S', P: addP([sx, 0, 0]), n: [1, 0, 0],
        clip: { kind: 'poly', pts3: rectX(sx, shieldHalfY, shieldHalfY, shieldZ0, edge) }, optics: { interaction: 'absorb' } });
      surf.push({ type: 'plane', id: 'shieldBot', group: 'S', P: addP([sx, 0, 0]), n: [1, 0, 0],
        clip: { kind: 'poly', pts3: rectX(sx, shieldHalfY, shieldHalfY, zbot, shieldZ1) }, optics: { interaction: 'absorb' } });

      // stop annulus in front of lens; to the outer radius it blocks stray main light
      const xl = d2 + f;
      if (stopR > 0) surf.push({ type: 'rev', id: 'stop', group: 'S', O: S.slice(), W: [1, 0, 0], ref: [0, 1, 0],
        seg: { kind: 'line', z0: xl - 0.5 * sc, z1: xl - 0.5 * sc, r0: stopR, r1: Math.max(stopR + 1, stopOuter) },
        front: 1, optics: { interaction: 'absorb' } });

      // central baffle suppressing direct forward light
      if (baffleR > 0) surf.push({ type: 'plane', id: 'baffle', group: 'S', P: addP([baffleX, 0, 0]), n: [1, 0, 0],
        clip: { kind: 'disc', r: baffleR }, optics: { interaction: 'absorb' } });

      // hyperbolic aspheric projector lens + flat exit + absorbing edge
      const Rl = (nIor - 1) * f, kl = -nIor * nIor;
      const cL = 1 / Rl, qL = 1 - (1 + kl) * cL * cL * lensA * lensA;
      const sag = qL > 0 ? cL * lensA * lensA / (1 + Math.sqrt(qL)) : Math.max(0, lensA / 2);
      const thick = sag + 1.5 * sc;
      const glass = { interaction: 'refract', ior: nIor, fresnelT: 0.96, twoSided: false };
      const OL = [S[0], S[1], S[2] + lensDz];
      surf.push({ type: 'rev', id: 'lensF', group: 'L', O: OL, W: [1, 0, 0], ref: [0, 1, 0],
        seg: { kind: 'conic', zv: xl, R: Rl, k: kl, r0: 0, r1: lensA }, front: 1, optics: glass });
      surf.push({ type: 'rev', id: 'lensB', group: 'L', O: OL, W: [1, 0, 0], ref: [0, 1, 0],
        seg: { kind: 'line', z0: xl + thick, z1: xl + thick, r0: 0, r1: lensA }, front: 1, optics: glass });
      surf.push({ type: 'rev', id: 'lensE', group: 'L', O: OL, W: [1, 0, 0], ref: [0, 1, 0],
        seg: { kind: 'line', z0: xl, z1: xl + Math.max(0, sag), r0: lensA, r1: lensA }, front: 1,
        optics: { interaction: 'absorb' } });

      // cylindrical field lens (circular aperture, shifted horizontally to steer the US beam right)
      const cylX = xl + thick + cylGap;
      const cc = 1 / ((nIor - 1) * cylF);
      const sagY = 0.5 * Math.abs(cc) * cylHalfY * cylHalfY;
      const tcyl = sagY + 1.5 * sc;
      const cP = [S[0] + cylX, S[1] + cylDy, S[2]];
      surf.push({ type: 'quad', id: 'cylF', group: 'L', P: cP, n: [1, 0, 0], ref: [0, 1, 0],
        curv: [cc, 0, 0, 0], clip: { kind: 'disc', r: cylHalfY }, front: -1, optics: glass });
      surf.push({ type: 'plane', id: 'cylB', group: 'L', P: [S[0] + cylX + tcyl, S[1] + cylDy, S[2]], n: [1, 0, 0],
        clip: { kind: 'disc', r: cylHalfY }, front: 1, optics: glass });

      // auxiliary curved facets (paraboloids aimed at spec directions)
      const radFactor = Math.sqrt(1 / rho);
      const auxList = baseAux.slice(0, Math.max(0, Math.min(baseAux.length, maxFacets - 1)));
      auxList.forEach((a, i) => {
        const sy = a.h >= 0 ? -1 : 1;
        const P = [S[0] + a.x * sc, S[1] + sy * a.y * sc, S[2] + a.z * sc];
        const dir = RF.FarField.dirOf(a.aim[0], a.aim[1], conv);
        const Z = [P[0] + dir[0] * 1000, P[1] + dir[1] * 1000, P[2] + dir[2] * 1000];
        const rbase = (auxR && auxR[i] !== undefined) ? auxR[i] : a.r;
        const rr = rbase * sc * radFactor;
        // vertical side-mounted filaments give a tall, narrow sign spot from a collimating facet;
        // a finite conjugate (slight defocus) fans it across the 1R-3R zone without raising the peak
        const diVal = (a.role === 'Rlow' && transZ > 0.5) ? 200 * sc : 1e12;
        surf.push({ type: 'facet', id: 'aux' + (i + 1), group: 'A', P, S0: S.slice(), Z, flat: false, di: diVal,
          clip: { kind: 'disc', r: rr }, optics: { interaction: 'reflect', reflectivity: Rf } });
      });
      return surf;
    };

    const fits = (surf) => {
      let G;
      try { G = RF.Geo.compile(surf); } catch (e) { return false; }
      const keep = env.keepOut || 0;
      const tol = 1e-6 * Math.max.apply(null, Hh);
      const SS = (input.sources && input.sources.length ? input.sources : [src]).map((x) => x.pos || S);
      for (let k = 0; k < G.n; k++) {
        let polys;
        try { polys = RF.Geo.outline(G, k); } catch (e) { return false; }
        for (const poly of polys) for (const p of poly) {
          if (!RF.Geo.envInside(env, p, tol)) return false;
          if (keep > 0) for (const sp of SS) {
            const dx = p[0] - sp[0], dy = p[1] - sp[1], dz = p[2] - sp[2];
            if (Math.hypot(dx, dy, dz) < keep * (1 - 1e-6)) return false;
          }
        }
      }
      return true;
    };

    let auxR = baseAux.map((a) => a.r);
    let surfaces = null;
    for (let it = 0; it < 24; it++) {
      const cand = build(s, auxR);
      if (fits(cand)) { surfaces = cand; break; }
      s *= 0.94;
      if (s < 0.22) break;
    }
    if (!surfaces) surfaces = build(Math.max(0.2, s), auxR);
    const sBase = s;

    // ---- one noisy feedback trace: only correct auxiliary facets that are grossly off their windows
    if (tools && typeof tools.trace === 'function') {
      try {
        const tr = tools.trace(surfaces, { rays: 240000, spec: true, bounces: 7 });
        const rows = tr && tr.spec && Array.isArray(tr.spec.rows) ? tr.spec.rows : [];
        const findRow = (re, isMin) => rows.find((r) => re.test(r.name || '') && (isMin === undefined || r.isMin === isMin));
        const clip = (v, a, b) => Math.max(a, Math.min(b, v));
        const DEAD = 1.10;                       // only act when a row is off by >~3x (gross failures)
        const adjLog = (val, target) => {
          const ratio = target / Math.max(val, target * 0.02);
          const l = Math.log(ratio);
          return Math.abs(l) < DEAD ? 1 : Math.exp(clip(l * 0.55, -0.42, 0.42));
        };
        const rMin = (re) => findRow(re, true);
        const rMax = (re) => findRow(re, false);
        const r_2UL = rMin(/^2U 4L$/), r_4UL = rMin(/^4U 8L$/), r_4UR = rMin(/^4U 8R$/);
        const r_05min = rMin(/^0\.5U 1R/), r_05max = rMax(/^0\.5U 1R/);
        const r_15min = rMin(/^1\.5U 1R–3R$/), r_15max = rMax(/^1\.5U 1R to R$/);
        const r_D20L = rMin(/^4D 20L$/), r_D20R = rMin(/^4D 20R$/), r_15D = rMin(/^1\.5D 2R$/);
        const f = auxR.map(() => 1);
        const set = (i, k) => { f[i] *= k; };
        if (r_2UL) set(0, adjLog(+r_2UL.value, 2.9 * Math.abs(r_2UL.bound)));
        if (r_4UL) set(1, adjLog(+r_4UL.value, 3.5 * Math.abs(r_4UL.bound)));
        if (r_4UR) set(3, adjLog(+r_4UR.value, 2.5 * Math.abs(r_4UR.bound)));
        if (r_D20L) set(4, adjLog(+r_D20L.value, 1.9 * Math.abs(r_D20L.bound)));
        if (r_D20R) set(5, adjLog(+r_D20R.value, 1.7 * Math.abs(r_D20R.bound)));
        // Rlow: keep min rows above target and max rows below caps
        {
          let lf = 0, hardCap = 1;
          if (r_05min) { const v = +r_05min.value, b = Math.abs(r_05min.bound); const l = Math.log(Math.max(b * 1.8, 600) / Math.max(v, b * 0.15)); if (Math.abs(l) > DEAD) lf += 0.55 * l; }
          if (r_15min) { const v = +r_15min.value, b = Math.abs(r_15min.bound); const l = Math.log(Math.max(b * 2.2, 420) / Math.max(v, b * 0.15)); if (Math.abs(l) > DEAD) lf += 0.35 * l; }
          if (r_05max && isFinite(+r_05max.value)) { const b = Math.abs(r_05max.bound); const l = Math.log((+r_05max.value) / (0.82 * b)); if (l > 0) lf -= 0.6 * l; }
          if (r_15max && isFinite(+r_15max.value)) { const b = Math.abs(r_15max.bound); const l = Math.log((+r_15max.value) / (0.80 * b)); if (l > 0) { lf -= 0.7 * l; hardCap = Math.min(hardCap, 0.95 * Math.sqrt(b / (+r_15max.value))); } }
          const k = clip(Math.exp(lf), 0.72, Math.min(1.38, hardCap));
          set(2, k);
        }
        if (r_15D) {
          const v = +r_15D.value, b = Math.abs(r_15D.bound);
          const l = Math.log((1.10 * b) / Math.max(v, b * 0.2));
          if (Math.abs(l) > DEAD) set(6, Math.exp(clip(l * 0.28, -0.35, 0.42)));
        }
        let changed = false;
        const candR = auxR.map((r, i) => {
          const q = clip(r * clip(f[i], 0.72, 1.42), 0.35 * baseAux[i].r, 2.2 * baseAux[i].r);
          if (Math.abs(q - r) > 0.005) changed = true;
          return q;
        });
        if (changed) {
          // keep the main module's scale; shrink only the auxiliary radii if they no longer fit
          let ok = build(sBase, candR);
          for (let k = 0; k < 12 && !fits(ok); k++) {
            for (let i = 0; i < candR.length; i++) candR[i] = auxR[i] + (candR[i] - auxR[i]) * 0.85;
            ok = build(sBase, candR);
          }
          if (fits(ok)) { auxR = candR; surfaces = ok; }
        }
      } catch (e) { /* feedback is optional; the analytic design stands */ }
    }
    if (tools && typeof tools.progress === 'function') tools.progress(1);

    const nRefl = surfaces.filter((x) => ((x.optics && x.optics.interaction) || 'reflect') === 'reflect').length;
    return {
      surfaces,
      needs: { bounces: 7 },
      notes: [
        'scale=' + sBase.toFixed(3) + ' apertureComp=' + ap.toFixed(3) + ' lumRatio=' + rho.toFixed(3) + ' trans=' + trans.toFixed(2),
        'reflecting=' + nRefl + '/' + maxFacets + ' parts=' + (surfaces.length - nRefl),
        'aims: Rlow=' + aimRlow.map((x) => x.toFixed(2)).join(',') + ' 2U4L=' + p2UL.map((x) => x.toFixed(2)).join(',')
      ],
    };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
