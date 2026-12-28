/* Flux headlamp bench: glm53flash-hl-v14-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm53flash-hl-v14-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — FMVSS low beam for replaceable-bulb reflector lamps (Spec mode / mode D).
 *
 * Architecture (v0.2.1): all-reflector, one mechanism, three regimes (measured, see NOTES.md):
 *
 *  - EDGE: far-forward-corner paraboloid facets (r 75-110 mm, viewing the coil nearly edge-on) make the
 *    cut-off.  Measured spot sigma ~0.23 deg there (vs ~0.45 deg at r=58): the raw 0.1 deg step at the edge
 *    gives G ~ 0.14-0.16 >= 0.13, and all edge facets aim at the same V so the inclination row passes by
 *    construction.  A shield/lens projector was tried first and CANNOT fit the h11 housing: the bulb cap
 *    (disc r 4.25 at x 9.61) blocks every back-collector path to a near-axis image point.
 *  - DISH: side-ring paraboloid facets (r ~ dishR) carry the hot spot, road corridors, wide beam, min points
 *    and the above-horizon lobes; patch levels from the LB2V rows + road corridors, scaled by bulb lumens.
 *  - INTERCEPTORS: the bare bulb puts ~120 cd into the brightest 2 deg patch of 10-25U vs the 125 cd limit
 *    (measured); the cap disc only shades |H| < 24 there, so a small ring of facets intercepts the
 *    |H| 24-30 annulus and re-emits it into the wide low beam.
 *
 * Facet placement is a deterministic constraint-checked candidate search (envelope, bulb clearance, cap-disc
 * and lens-free beam paths, view clear of the cap), spread so facets do not stack.  ~50 reflective surfaces
 * (budget 100).  Deterministic: fixed orders, no clock, no Math.random.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const D2R = Math.PI / 180;

  const DEFAULTS = {
    dishR: 76,          // side-ring shell radius (mm), clamped to the envelope
    edgeV: -0.13,       // cut-off line (deg U) - all edge facets aim here
    edgeLevel: 1800,    // cd of the edge plateau at H -2.5 (@1350 lm)
    intercept: 1,       // build the up-light interceptor ring
    reflMargin: 1.0,    // global scale on all levels
  };

  function settings() {
    const n = (key, label, def, min, max, step) => ({ key, label, type: 'number', default: def, min, max, step });
    return [
      n('dishR', 'Dish shell radius (mm)', DEFAULTS.dishR, 35, 80, 1),
      n('edgeV', 'Cut-off line (deg U)', DEFAULTS.edgeV, -0.5, 0.3, 0.01),
      n('edgeLevel', 'Edge plateau (cd)', DEFAULTS.edgeLevel, 600, 4000, 50),
      { key: 'intercept', label: 'Up-light interceptors', type: 'checkbox', default: true },
      n('reflMargin', 'Level margin', DEFAULTS.reflMargin, 0.5, 1.3, 0.01),
    ];
  }

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const norm = (a) => mul(a, 1 / (len(a) || 1));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  function solve(input, st, tools) {
    const progress = (p) => { try { tools && tools.progress && tools.progress(p); } catch (e) { /* view only */ } };
    st = Object.assign({}, DEFAULTS, st || {});
    const FF = RF.FarField, Src = RF.Source, Geo = RF.Geo;
    const S = input.source, env = input.envelope, lim = input.limits || {};
    const conv = (input.spec && input.spec.conv) || 'A';
    const S0 = (S.pos || [0, 0, 0]).slice();
    const power = S.power || 1350;
    const refl = lim.reflectivity > 0 ? lim.reflectivity : 0.9;
    const keep = (env.keepOut || 0) + 1.6;
    const dirOf = (h, v) => FF.dirOf(h, v, conv);
    const scale = power / 1350;

    const intensity = (thetaRad) => { try { return Src.intensity(S, thetaRad); } catch (e) { return 0; } };
    // the tracer importance-samples directions proportional to intensity() and gives every ray equal energy
    // (= power/N), so the effective cd of a direction is intensity(theta) * power / fluxIntegral (measured:
    // lmExit = power on the bare-bulb trace).  The hf formula must use the SCALED value.
    let fluxNorm = 0;
    for (let th = 0.125 * D2R; th < Math.PI; th += 0.25 * D2R) fluxNorm += intensity(th) * 2 * Math.PI * Math.sin(th) * 0.25 * D2R;
    if (!(fluxNorm > 0)) fluxNorm = 1;
    const ItScale = power / fluxNorm;
    const It = (thetaRad) => intensity(thetaRad) * ItScale;
    const envExit = (d) => { try { const iv = Geo.envInterval(env, S0, d); return (iv && iv[1] > 0) ? iv[1] : 0; } catch (e) { return 0; } };
    const inEnv = (pt) => { try { return Geo.envInside(env, pt); } catch (e) { return true; } };
    // exact single-facet verifier: compile + rim outline (sag included) + envInside at the scorer's
    // tolerance + keepOut fan - mirrors js/solvers.js verify() so "placed" never fails verify
    const keep0 = env.keepOut || 0;
    const SRCS = (() => { try { return RF.Source.all(input).map((x) => x.pos); } catch (e) { return [S0]; } })();
    const vdist = (a, b) => len(sub(a, b));
    const verifyOne = (P, aim, hf) => {
      const f = { type: 'facet', id: 'chk', P, S0, Z: add(P, mul(aim, 2000)), di: 1e300,
        clip: { kind: 'rect', hx: hf, hy: hf, ref: [0, 0, 1] } };
      try {
        const G = RF.Geo.compile([f]);
        const tolE = 1e-6 * Math.max(...env.half);
        let bad = false;
        for (const poly of RF.Geo.outline(G, 0)) {
          for (const p of poly) if (!RF.Geo.envInside(env, p, tolE)) { bad = true; break; }
          if (!bad && keep0 > 0) for (const Sp of SRCS) {
            for (const p of poly) if (vdist(p, Sp) < keep0 * (1 - 1e-6)) { bad = true; break; }
            if (bad) break;
            const c = mul(poly.reduce((a, q) => add(a, q), [0, 0, 0]), 1 / poly.length), M = 4;
            for (let i = 0; i < poly.length && !bad; i++) {
              const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
              for (let a = 0; a <= M && !bad; a++) for (let b = 0; a + b <= M; b++) {
                const q = add(c, add(mul(sub(p1, c), a / M), mul(sub(p2, c), b / M))), dq = norm(sub(q, Sp));
                const t = RF.Geo.intersect(G.D, G.poly, 0, Sp[0], Sp[1], Sp[2], dq[0], dq[1], dq[2], 1e-9, Infinity);
                if (t >= 0 && t < keep0 * (1 - 1e-6)) { bad = true; break; }
              }
            }
          }
          if (bad) break;
        }
        return !bad;
      } catch (e) { return true; }
    };

    // the bulb cap (input.fixed): an absorbing disc on the axis; every light path must clear it
    const MCP = (() => {
      const fx = (input.fixed || []).filter((s) => s && s.optics && s.optics.interaction === 'absorb');
      for (const s of fx) if (s.type === 'plane' && Math.abs(s.n[0]) > 0.9) return { x: s.P[0], r: (s.clip && s.clip.r) || 4.25 };
      return null;
    })();
    function capCross(a, b) {
      if (!MCP) return -1;
      const d = sub(b, a);
      if ((a[0] - MCP.x) * (b[0] - MCP.x) >= 0 || Math.abs(d[0]) < 1e-9) return -1;
      const s = (MCP.x - a[0]) / d[0];
      const p = add(a, mul(d, s));
      return Math.hypot(p[1], p[2]);
    }
    const capClear = (a, b, m) => { const r = capCross(a, b); return r < 0 || r > (MCP ? MCP.r + m : 0); };

    // ---- candidate view directions (from the filament), deterministic order ----
    const DIRS = [];
    for (const dx of [0.12, -0.08, -0.22, 0.3, 0.45, 0.58, 0.72]) {
      for (let k = 0; k < 64; k++) {
        const ph = k * 5.625 * D2R;
        const d = norm([dx, 0.97 * Math.cos(ph), 0.97 * Math.sin(ph)]);
        const th = Math.acos(clamp(d[0], -1, 1)) / D2R;
        if (th < 32 || th > 132) continue;
        DIRS.push(d);
      }
    }
    // exact far-field spot model.  A coil point at offset p reflects with deviation
    //   D(p) = (I - 2 n n^T) (P_perp p) / r  (n = bisector normal).
    // The image centroid is NOT the aim: the coil's emission (near cap + visible lateral surface) is
    // asymmetric (measured: spots land 0.1-1 deg off the aim, growing with view obliquity), so the model
    // returns the centroid shift and the sigmas AROUND it; placeFacet compensates the aim by the shift.
    function spotModel(d, aim, r) {
      const nrm = norm(sub(aim, d));
      const hl = (S.length || 4.5) / 2, hr = S.radius || 0.7;
      const ha = Math.atan2(-aim[1], aim[0]), va = Math.asin(clamp(aim[2], -1, 1));
      const hHat = [-Math.sin(ha), -Math.cos(ha), 0];
      const vHat = [-Math.sin(va) * Math.cos(ha), Math.sin(va) * Math.sin(ha), Math.cos(va)];
      const devs = [];
      let sw = 0;
      for (const t of [-hl, -hl / 2, 0, hl / 2, hl]) {
        for (let k = 0; k < 4; k++) {
          const a = k * Math.PI / 2 + Math.PI / 4;
          const ns = [0, Math.cos(a), Math.sin(a)];
          const w = Math.max(0, -dot(ns, d)) * (2 * Math.PI * hr / 4) * (2 * hl / 4);
          if (w <= 0) continue;
          let u = sub([t, hr * Math.cos(a), hr * Math.sin(a)], mul(d, dot([t, hr * Math.cos(a), hr * Math.sin(a)], d)));
          u = mul(u, 1 / r);
          u = sub(u, mul(nrm, 2 * dot(u, nrm)));
          devs.push([dot(u, hHat), dot(u, vHat), w]);
          sw += w;
        }
      }
      for (const sx of [-1, 1]) {
        const w = Math.max(0, sx * d[0]) * Math.PI * hr * hr;
        if (w <= 0) continue;
        let u = sub([sx * hl, 0, 0], mul(d, sx * hl * d[0]));
        u = mul(u, 1 / r);
        u = sub(u, mul(nrm, 2 * dot(u, nrm)));
        devs.push([dot(u, hHat), dot(u, vHat), w]);
        sw += w;
      }
      let cH = 0, cV = 0;
      for (const dv of devs) { cH += dv[2] * dv[0]; cV += dv[2] * dv[1]; }
      cH /= sw; cV /= sw;
      let mv = 0, mh = 0;
      for (const dv of devs) { mv = Math.max(mv, Math.abs(dv[1] - cV)); mh = Math.max(mh, Math.abs(dv[0] - cH)); }
      return { cH, cV, sv: Math.max(0.6 * mv, 0.6 / r), sh: Math.max(0.6 * mh, 0.6 / r) };
    }
    const placed = []; // {P, hf, d} - beams and source-fans must clear these
    // relax = 1: full clearance; < 1: partial overlap allowed (near-coincident paraboloids with different
    // aims depth-split the ray fan - measured in v0.2.1 - so overlaps cost flux but do not break the optics)
    const segClear = (P0, u, L, hw, relax) => {
      for (const q of placed) {
        const need = (hw + q.hf) * relax[0] + relax[1];
        const v = sub(q.P, P0);
        const along = dot(v, u);
        if (along < -need || along > L + need) continue;
        const perp = len(sub(v, mul(u, along)));
        if (perp < need) return false;
      }
      return true;
    };
    const DBG = (typeof process !== 'undefined' && process.env && process.env.FLUX_DBG) || '';
    function placeFacet(H, V, level, kind, aimHV, nSplit) {
      nSplit = nSplit || 1;
      level = level / nSplit;
      const aim = aimHV ? dirOf(aimHV[0], aimHV[1]) : dirOf(H, V);
      const dbg = DBG ? [] : null;
      // big patches take the DIAGONAL ring (psi ~ 20-60 deg): a side-wall facet aiming across the housing
      // sweeps its beam along the opposite wall where the z~0 edge facets sit (measured 'beam' conflicts);
      // the z-offset of the diagonals clears them at a modest V-blur cost
      const big = level >= 5000;
      const psiPen = big ? 2.2 : 0;
      // V-blur is view-intrinsic: fat-view spots poison the above-horizon max rows, so rank by it too
      const svPen = kind === 'e' ? 0 : 1.5;
      const svOf = (d) => spotModel(d, aim, 76).sv / D2R;
      let cands = DIRS.filter((d) => kind !== 'e' || d[0] >= 0.4).map((d) => ({ d, key: kind === 'e' ? (3.2 * Math.abs(d[2]) - 0.9 * Math.max(0, d[0] - 0.35))
        : kind === 'n' ? 2.5 * Math.abs(d[2]) + 3 * Math.max(0, Math.abs(d[2]) - 0.25) + psiPen * Math.max(0, 0.35 - Math.abs(d[2])) / 0.35 + 0.15 * Math.abs(d[0]) + svPen * Math.max(0, svOf(d) - 0.5)
        : kind === 'l' ? 1.2 * Math.abs(d[2]) + (d[2] > 0 ? 2 * d[2] : 0) + 3 * Math.max(0, Math.abs(d[2]) - 0.3) + psiPen * Math.max(0, 0.35 - Math.abs(d[2])) / 0.35 + 0.1 * Math.abs(d[0]) + svPen * Math.max(0, svOf(d) - 0.5)
        : 0.5 * Math.abs(d[2]) + 0.1 * Math.abs(d[0]) + svPen * Math.max(0, svOf(d) - 0.5) }));
      cands.sort((a, b) => a.key - b.key);
      for (let pass = 0; pass < 4; pass++) {
        // pass 3 allows exact coincidence: identical paraboloids tie in depth, but n-split facets get a
        // small aim jitter so the surfaces separate and the tracer depth-splits the ray fan between them
        const relax = pass === 0 ? [1, 1.5] : pass === 1 ? [1, 1.5] : pass === 2 ? [0.45, 1.5] : [0, 0.01];
        for (const c of cands) {
          const d = c.d;
          if (pass === 0) { let qb = null; for (const q of placed) if (dot(d, q.d) > Math.cos(3 * D2R)) { qb = q; break; } if (qb) { if (dbg) dbg.push('sp:' + qb.d.map(v=>v.toFixed(2))); continue; } }
          const rMax = (kind === 'e') ? 92 : st.dishR;
          const r = Math.min(rMax, envExit(d) - keep - (kind === 'e' ? 4 : 2));
          if (r < 30) { if (dbg) dbg.push('r'); continue; }
          const P = mul(d, r);
          if (len(P) < keep + 2 || !inEnv(P)) { if (dbg) dbg.push('Penv(' + P.map(v=>v.toFixed(0)) + ')'); continue; }
          if (d[0] > 0 && !capClear(S0, P, 0.8)) { if (dbg) dbg.push('capv'); continue; }              // view clear of the cap
          if (!capClear(P, add(P, mul(aim, 100)), 1.0)) { if (dbg) dbg.push('capb'); continue; }       // beam clear of the cap
          const sg = spotModel(d, aim, r);
          // compensate the aim so the spot CENTROID lands on (H,V)
          const ha = Math.atan2(-aim[1], aim[0]), va = Math.asin(clamp(aim[2], -1, 1));
          const hHat = [-Math.sin(ha), -Math.cos(ha), 0];
          const vHat = [-Math.sin(va) * Math.cos(ha), Math.sin(va) * Math.sin(ha), Math.cos(va)];
          // the model's cV is noise at side views (compensated aims scatter ±0.3 deg, spots land high into
          // the max zones) - trust the raw aim for 'u' and edge facets
          const aimC = norm(sub(aim, add(mul(hHat, sg.cH), mul(vHat, kind === 'u' || kind === 'e' ? 0 : sg.cV))));
          const sg2 = spotModel(d, aimC, r);
          const sgV = sg2.sv, sgH = sg2.sh;
          // fat views: derate the level (keep the flux that keeps tails inside the max rows)
          const svDeg = sgV / D2R;
          const lev2 = (kind === 'n' && svDeg > 0.75) ? level * (0.75 / svDeg) * (0.75 / svDeg) : level;
          const Itv = It(Math.acos(clamp(d[0], -1, 1)));
          const flux = lev2 * 2 * Math.PI * sgV * sgH;
          void lev2;
          const cosInc = Math.max(0.25, Math.sin(Math.acos(clamp(dot(d, aim), -1, 1)) / 2));
          const hfCap = kind === 'e' ? 6.2 : 15;
          const hfMin = kind === 'u' ? 3 : 1.2;
          const hf = clamp(r * Math.sqrt(flux / Math.max(1e-6, Itv * refl * 4 * cosInc)), hfMin, hfCap);
          if (!verifyOne(P, aimC, hf)) { if (dbg) dbg.push('cor(hf' + hf.toFixed(1) + ',P' + P.map(v=>v.toFixed(0)) + ')'); continue; }
          if (!segClear(S0, d, r, hf, relax)) { if (dbg) dbg.push('fan'); continue; }                        // source fan misses other facets
          const exitLen = envExit(aimC) || 130;
          if (!segClear(P, aimC, Math.max(20, exitLen) + hf, hf, relax)) { if (dbg) dbg.push('beam'); continue; } // output beam misses other facets
          placed.push({ P, hf, d });
          if (dbg) console.error('[place ' + H + ',' + V + (aimHV ? '->' + aimHV : '') + '] OK d=' + d.map(v=>v.toFixed(2)) + ' r=' + r.toFixed(1) + ' hf=' + hf.toFixed(1) + ' aimC ' + aimC.map(v=>v.toFixed(3)) + (dbg.length > 1 ? ' | rejected: ' + dbg.slice(0, 60).join(',') : ''));
          return { P, aim: aimC, r, hf, sgV, sgH };
        }
      }
      if (dbg) console.error('[place ' + H + ',' + V + (aimHV ? '->' + aimHV : '') + '] FAILED: ' + dbg.slice(0, 24).join(' | '));
      return null;
    }

    // ---- build ----------------------------------------------------------------
    const out = [], log = [];
    let nFacets = 0, nDrop = 0, fid = 0;
    const emitFacet = (P, aim, hf, idp) => {
      out.push({
        type: 'facet', id: idp + String(fid++).padStart(3, '0'),
        P, S0, Z: add(P, mul(aim, 2000)), di: 1e300,
        clip: { kind: 'rect', hx: hf, hy: hf, ref: [0, 0, 1] },
        optics: { interaction: 'reflect', reflectivity: refl },
      });
      nFacets++;
    };
    // interceptors: placed DIRECTLY at the sky direction they must shade (no candidate scan),
    // so they cannot steal side views from the dish patches
    const placeAtView = (HV, level, aimHV) => {
      const d = dirOf(HV[0], HV[1]);
      const r = Math.min(st.dishR, (envExit(d) || 0) - keep - 2);
      if (r < 30) return null;
      const P = mul(d, r);
      if (!inEnv(P)) return null;
      if (d[0] > 0 && !capClear(S0, P, 0.6)) return null;
      const aim = dirOf(aimHV[0], aimHV[1]);
      if (!capClear(P, add(P, mul(aim, 100)), 1.0)) return null;
      const sg2 = spotModel(d, aim, r), sgV = sg2.sv, sgH = sg2.sh;
      const Itv = It(Math.acos(clamp(d[0], -1, 1)));
      const flux = level * 2 * Math.PI * sgV * sgH;
      const cosInc = Math.max(0.25, Math.sin(Math.acos(clamp(dot(d, aim), -1, 1)) / 2));
      const hf = clamp(r * Math.sqrt(flux / Math.max(1e-6, Itv * refl * 4 * cosInc)), 1.2, 5);
      if (!verifyOne(P, aim, hf)) return null;
      if (!segClear(S0, d, r, hf, [1, 2])) return null;
      const exitLen = envExit(aim) || 130;
      if (!segClear(P, aim, Math.max(20, exitLen) + hf, hf, [1, 2])) return null;
      placed.push({ P, hf, d });
      return { P, aim, hf };
    };
    if (st.intercept) {
      const INTER = [
        [-26.5, 11, -13.5, -2.6], [-26.5, 17, -10, -2.3], [-26.5, 23, -7, -2.0],
        [26.5, 11, 13.5, -2.6], [26.5, 17, 10, -2.3], [26.5, 23, 7, -2.0],
        [-31.5, 14, -17, -3.1], [31.5, 14, 17, -3.1],
      ];
      for (const ip of INTER) {
        const f2 = placeAtView([ip[0], ip[1]], 1400, [ip[2], ip[3]]);
        if (f2) emitFacet(f2.P, f2.aim, f2.hf, 'ic'); else { nDrop++; log.push('dropped interceptor ' + ip[0]); }
      }
    }
    const L = st.reflMargin, eV = st.edgeV;
    // patch: [H, V, level(cd @1350 lm), kind, nFacets]  kind e=edge(far) n=near-horizon l=low u=up
    // big levels are split over several facets (each ~<=6.5 lm) so hf stays <= ~11 and views stay side-on
    const PATCH = [
      // right core FIRST: the hot spot + zone points claim the sharpest-view slots
      // (0.86D 3.5L-split patches go right after the trio so they get clean views too)
      [1.6, -0.95, 12000, 'n', 2], [2.1, -1.3, 22000, 'n', 3], [3.0, -1.3, 15000, 'n', 2],
      [0.2, -0.88, 6500, 'n', 1], [4.2, -1.3, 7500, 'n', 1],
      // edge ridges (the cut-off; x2 facets - hf at the far corners is corner-limited)
      [-1.3, eV, st.edgeLevel * 0.75, 'e', 1], [-2.3, eV, st.edgeLevel, 'e', 1], [-3.3, eV, st.edgeLevel, 'e', 2],
      [-4.6, eV, st.edgeLevel * 0.9, 'e', 2], [-6.2, eV, st.edgeLevel * 0.7, 'e', 2], [-8.2, eV, st.edgeLevel * 0.5, 'e', 2],
      [1.2, eV, st.edgeLevel * 0.7, 'e', 2], [2.2, eV, st.edgeLevel, 'e', 2], [3.3, eV, st.edgeLevel * 0.85, 'e', 2],
      [4.6, eV, st.edgeLevel * 0.65, 'e', 2], [6.2, eV, st.edgeLevel * 0.5, 'e', 2], [8.2, eV, st.edgeLevel * 0.35, 'e', 2],
      // corridors (2D zone points at (±9,−2), (±12,−2), (±15,−2), 4D at (±20,−4))
      [4.8, -1.9, 4200, 'l'], [6.4, -2.2, 3200, 'l'], [9.0, -2.0, 4000, 'l'],
      [12.0, -2.0, 8000, 'l'], [15.0, -2.0, 3000, 'l'],
      [18.5, -3.1, 1100, 'l'], [22.5, -3.5, 700, 'l'], [20.0, -4.0, 900, 'l'],
      [2.3, 0.45, 650, 'n'], [2.3, 1.55, 350, 'n'], [2.3, 2.05, 350, 'n'], [8.2, 4.1, 200, 'u'],
      // left (2U 4L up-lobe: min 135 at (−4,+2); then 2D-point-zone patches; then the 0.86D 3.5L split)
      [-4.0, 2.15, 420, 'u'],
      [-4.4, -1.6, 2200, 'l'],
      [-3.6, -0.85, 1100, 'e'], [-3.6, -1.05, 1100, 'e'], [-3.6, -1.25, 1100, 'e'],
      [-6.4, -1.9, 2600, 'l'], [-9.0, -2.0, 4000, 'l'],
      [-10.4, -2.4, 1800, 'l'], [-12.0, -2.0, 8000, 'l'], [-15.0, -2.0, 3000, 'l'],
      [-18.5, -3.0, 1000, 'l'], [-22.5, -3.4, 650, 'l'], [-20.0, -4.0, 600, 'l'],
      [-8.4, -0.4, 430, 'n'],
      [-8.4, 4.1, 200, 'u'],
    ];
    for (const pp of PATCH) {
      const lev = Math.min(pp[2] * scale, pp[2] * 1.4) * L;
      const nn = pp[4] || 1;
      let got = 0;
      for (let k = 0; k < nn; k++) {
        // small H-jitter per split so coincident-pair surfaces separate (the tracer depth-splits them)
        const jit = nn > 1 ? (k - (nn - 1) / 2) * 0.3 : 0; // eslint-disable-line
        const f2 = placeFacet(pp[0] + jit, pp[1], lev, pp[3], null, nn);
        if (f2) { emitFacet(f2.P, f2.aim, f2.hf, 'db'); got++; }
      }
      if (!got) { nDrop++; log.push('dropped patch ' + pp[0] + ',' + pp[1]); }
    }
    progress(0.85);

    log.unshift('v0.3.5: ' + nFacets + ' paraboloid facets (budget ' + (lim.maxFacets || '?') + '), ' + nDrop + ' placements dropped',
      'edge facets aim V ' + eV + ' deg; side ring r ' + st.dishR + ' mm; scale x' + scale.toFixed(2));
    return { surfaces: out, needs: { bounces: 3 }, notes: log.slice(0, 10) };
  }

  RF.Solvers.register({
    id: 'flux-lowbeam',
    name: 'Low beam · far-edge + dish facets',
    version: '0.3.30',
    modes: ['paint', 'stamps'],
    settings: settings(),
    solve,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
