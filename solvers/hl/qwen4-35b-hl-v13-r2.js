/* Flux headlamp bench: qwen4-35b-hl-v13-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4-35b-hl-v13-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
'use strict';
/*
 * US low beam (FMVSS 108 LB2V) for single-filament halogen bulbs in real housings.
 *
 * Idea: the bulb is an extended axial filament (4-5 mm long, 1.4 mm across).  A flat mirror turns it into a
 * blur of the filament's own angular size - a few hundred candela, useless.  A *curved* facet whose quadric
 * has the filament as one focus and a point 20 m away as the other (RF.Geo.facetQuadric, "facet" surfaces)
 * images the filament onto that point, so the far field sees a beam as narrow as the filament's angular size
 * seen from the facet: about 4.5/d degrees across, 1.4/d up.  Measured on this app: a 60 mm disc 60 mm from
 * an H11 filament gives 39,000 cd where the same disc flat gives 540.
 *
 * So the reflector is a set of such facets on the housing wall, each aimed at one cell of the required
 * pattern.  Facet area sets its intensity (I = L_source * A), its position sets how much flux it intercepts
 * and how sharp its beam is.  The pattern is the sum of the beams, so the design is: pick the cells, give
 * each the area its target intensity needs, then trace and correct the areas against the judge's own readings.
 *
 * Everything is read from the scene: input.source (filament size, lumens), input.envelope (the wall),
 * input.spec (every test point, zone and bound), input.fixed (the bulb's black top).  Nothing is special
 * cased to a housing.
 */
(function (root) {
  const D2R = Math.PI / 180;

  // ---- design defaults (overridable in development through globalThis.__HLCFG) --------------------
  const DEF = {
    D: 20000,          // image distance of the facets (mm) - the far field is read at infinity
    vcut: -0.42,       // cut-off line (deg V); the judge prefers a step inside [aimLine, 0]
    // main-beam rows (deg V) and columns (deg H).  A facet's beam is ~1.4 deg tall, so rows 0.8 deg apart
    // overlap and sum into a smooth vertical profile; the top row's upper edge *is* the cut-off.
    rows: [-1.0, -1.9, -2.8, -3.9],
    hspan: 21, ncol: 15,
    // the beam shape: a peaked core (the 1.5D/0.86D/1.3D points), shoulders (the 2D 9-15 points and the
    // bench 2D 12) and a wide low wing (the 4D 20 points and the road)
    core: [1.6, -1.35, 26000, 4.0, 1.45],
    shoulder: [11.5, -2.0, 5200, 4.6, 1.5],
    wing: [0, -2.7, 2400, 16, 3.1],
    // the strip above the cut-off: sign light.  The glare model only ever sees h<0, v>0 (the oncoming car
    // is on our left and above the lamp), so this stays low; the spec's own maxima cap it anyway.
    signL: [[-4, 0, 190], [-8, 0, 95], [-4, 2, 190], [-8, 4, 95], [-2.5, 0.5, 120], [-12, 1, 120], [-18, 0.5, 90]],
    signR: [[2, 0.5, 780], [1.5, 1.5, 300], [2.5, 1.5, 300], [8, 4, 95], [6, 0.5, 220], [-0.5, 0.5, 220]],
    // layout: facets live on the housing wall, directions from the bulb between thLo and thHi from +x
    thLo: 84, thHi: 110, margin: 0.055, minR: 18,
    nFacets: 94,          // never exceed the housing's facet budget (scene modeA.budget, usually 100)
    nslot: 320,
    Rmax: 17,          // biggest facet radius on the wall (mm); bigger atoms are split over several facets
    rFrac: 0.62,       // a slot is only used if its wall distance is at least this fraction of the best
    gapDeg: 1.2,       // clear angle left between two facets
    atomMin: 60,       // atoms below this many candela are not worth a facet
    // trace-correction loop
    rounds: 2, rays: 260000, corrRad: 3.2, corrDamp: 0.75, corrMin: 0.6, corrMax: 1.5,
    debug: 0,
    mLo: 1.3, mHi: 0.75,   // aim each row into [min x mLo, max x mHi]
    Lguess: 15.5,      // lm/mm^2/sr of the filament surface, refined from the first trace
  };
  function cfgOf() {
    const g = (typeof root !== 'undefined' && root.__HLCFG) || {};
    const out = {};
    for (const k in DEF) out[k] = DEF[k];
    for (const k in g) if (Object.prototype.hasOwnProperty.call(DEF, k)) out[k] = g[k];
    return out;
  }

  // ---- small vector helpers ------------------------------------------------------------------------
  const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const vmul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const vlen = (a) => Math.hypot(a[0], a[1], a[2]);
  const vnorm = (a) => { const l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  // ---- the target pattern (cd at one direction, degrees) ------------------------------------------
  function blob(h, v, b) { return b[2] * Math.exp(-(((h - b[0]) / b[3]) ** 2) - (((v - b[1]) / b[4]) ** 2)); }
  function shapeAt(h, v, cfg) {
    if (v > cfg.vcut) return signAt(h, v, cfg);
    return blob(h, v, cfg.core) + blob(h, v, cfg.shoulder) + blob(-h, v, [-cfg.shoulder[0], cfg.shoulder[1], cfg.shoulder[2], cfg.shoulder[3], cfg.shoulder[4]]) + blob(h, v, cfg.wing);
  }
  function signAt(h, v, cfg) {
    // the closest sign atom, floored by a gentle sheet so the whole strip is lit (the spec asks for zones)
    let best = 0, w = 0;
    for (const s of cfg.signL.concat(cfg.signR)) {
      const d2 = ((h - s[0]) / 6) ** 2 + ((v - s[1]) / 1.1) ** 2;
      const q = s[2] * Math.exp(-d2);
      if (q > best) best = q;
      w += q;
    }
    return Math.max(best, 0.35 * w);
  }

  // ---- spec bounds at one direction ----------------------------------------------------------------
  function inPoly(poly, h, v) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a[1] > v) !== (b[1] > v) && h < (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  // { lo, hi }: the largest min and the smallest max that cover (h, v) within rad degrees
  function boundsAt(items, h, v, rad) {
    let lo = 0, hi = Infinity;
    for (const it of items) {
      let cov = false;
      if (it.kind === 'point') cov = Math.hypot(h - it.h, v - it.v) <= rad;
      else if (it.kind === 'zone' && it.poly) cov = inPoly(it.poly, h, v);
      if (!cov) continue;
      if (it.min > 0) lo = Math.max(lo, it.min);
      if (it.max > 0 && it.max < hi) hi = it.max;
    }
    return { lo, hi };
  }

  // ---- the housing wall ---------------------------------------------------------------------------
  // distance from the bulb to the envelope's wall along a direction (the envelope is convex and holds the
  // bulb, so it is star-shaped from it: rays leave once, and facets on the wall cannot block each other)
  function wallDist(env, S, dir) {
    const iv = RF.Geo.envInterval(env, S, dir);
    return iv && iv[1] > 0 ? iv[1] : 0;
  }
  // ---- the pattern's atoms --------------------------------------------------------------------------
  // one facet per atom; a facet whose area is too big for one slot on the wall is split into several
  // facets that share its aim (they simply add).
  function atomsOf(cfg) {
    const A = [];
    for (const v of cfg.rows) for (let i = 0; i < cfg.ncol; i++) {
      const h = cfg.ncol === 1 ? 0 : -cfg.hspan + 2 * cfg.hspan * i / (cfg.ncol - 1);
      const I = shapeAt(h, v, cfg);
      if (I >= cfg.atomMin) A.push({ h, v, I, sign: 0 });
    }
    for (const s of cfg.signL.concat(cfg.signR)) A.push({ h: s[0], v: s[1], I: s[2], sign: 1 });
    return A;
  }

  // an orthonormal basis of the plane through P square to n (any basis: the clip is a disc)
  function tangentBasis(n) {
    let e1 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    e1 = vnorm(vsub(e1, vmul(n, vdot(e1, n))));
    const e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
    return [e1, e2];
  }
  // does a disc of radius R centred at P in the plane square to n stay inside the housing and outside the
  // bulb's clearance?  Tested on the rim, which is where a tilted facet on a curved wall pokes through.
  function discFits(env, S, keep, P, n, R) {
    const [e1, e2] = tangentBasis(n), tol = 1e-7 * Math.max(env.half[0], env.half[1], env.half[2]);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6, c = Math.cos(a) * R, s2 = Math.sin(a) * R;
      const p = [P[0] + c * e1[0] + s2 * e2[0], P[1] + c * e1[1] + s2 * e2[1], P[2] + c * e1[2] + s2 * e2[2]];
      if (!RF.Geo.envInside(env, p, tol)) return false;
      if (keep > 0 && vlen(vsub(p, S)) < keep) return false;
    }
    return true;
  }

  // ---- candidate facets on the housing wall --------------------------------------------------------
  // Directions on a fibonacci spiral between thLo and thHi from +x.  cos(theta) is spaced evenly so the
  // points spread evenly over the band; each candidate sits on the wall (pulled in by margin) along its
  // own ray, which is what keeps facets from shading each other's incoming light.
  function slotsOf(input, cfg) {
    const S = input.source.pos, env = input.envelope, out = [];
    const c0 = Math.cos(cfg.thHi * D2R), c1 = Math.cos(cfg.thLo * D2R), ga = Math.PI * (3 - Math.sqrt(5));
    const n = Math.max(240, cfg.nslot * 6);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const ct = c1 + (c0 - c1) * t, st = Math.sqrt(Math.max(0, 1 - ct * ct)), ph = ga * i;
      const p = [ct, st * Math.cos(ph), st * Math.sin(ph)];
      const r = wallDist(env, S, p) * (1 - cfg.margin);
      if (!(r >= cfg.minR)) continue;
      out.push({ p, r });
    }
    return out;
  }

  // place the facets: biggest first, each on the widest free slot clear of the others by the sum of their
  // angular radii.  Deterministic, and it is the only packing the geometry needs (the wall is star shaped
  // from the bulb, so no facet ever sits in front of another's incoming ray).
  // how far a facet may sit in front of its slot before its tilted disc leaves the housing: pull the
  // centre toward the bulb until the rim is in.  (A facet that images the filament has to be tilted about
  // 45 deg off the wall where it faces forward, and that tilt is what pokes through a curved wall.)
  const PULL = [1, 0.975, 0.95, 0.92, 0.88, 0.84, 0.79, 0.73];

  function placeFacets(input, cfg, atoms) {
    const S = input.source.pos, L = cfg.Lguess, Rmax = cfg.Rmax;
    const env = input.envelope, keep = env.keepOut || 0;
    const conv = (input.spec && input.spec.conv) || 'A';
    const want = [];
    for (const a of atoms) {
      const A = a.I * (a.amp === undefined ? 1 : a.amp) / L;
      const k = Math.max(1, Math.ceil(A / (Math.PI * Rmax * Rmax)));
      for (let j = 0; j < k; j++) want.push({ h: a.h, v: w2v(a), I: a.I * (a.amp === undefined ? 1 : a.amp) / k, sign: a.sign, ai: a.ai });
    }
    want.sort((x, y) => y.I - x.I || y.h - x.h || x.v - y.v);
    const slots = slotsOf(input, cfg);
    if (cfg.debug) console.log('[dbg] atoms', atoms.length, 'want', want.length, 'slots', slots.length);
    if (!slots.length) return [];
    const rMax = slots.reduce((m, s) => Math.max(m, s.r), 0);
    const pool = slots.filter((s) => s.r >= cfg.rFrac * rMax);
    const use = pool.length >= want.length ? pool : slots;
    const taken = [];
    const out = [];
    for (const w of want) {
      if (out.length >= cfg.nFacets) break;
      const A = w.I / L, R = Math.min(Math.sqrt(A / Math.PI), Rmax);
      const aim = RF.FarField.dirOf(w.h, w.v, conv);
      let best = null, bestR = -1;
      for (const s of use) {
        if (s.taken) continue;
        const n = vnorm(vadd(vmul(s.p, -1), aim));          // the facet's normal: it bisects bulb and aim
        let pick = 0;
        for (const k of PULL) {
          const Pk = [S[0] + s.p[0] * s.r * k, S[1] + s.p[1] * s.r * k, S[2] + s.p[2] * s.r * k];
          if (discFits(env, S, keep, Pk, n, R)) { pick = k; break; }
        }
        if (!pick) continue;
        const rr = s.r * pick;
        const rhoS = Math.asin(Math.min(1, R / rr));
        let ok = true;
        for (const t of taken) {
          const dot = Math.max(-1, Math.min(1, vdot(s.p, t.p)));
          if (Math.acos(dot) < rhoS + t.rho + cfg.gapDeg * D2R) { ok = false; break; }
        }
        if (!ok) continue;
        if (rr > bestR) { bestR = rr; best = { s, pick }; }
      }
      if (!best) { if (cfg.debug) console.log('[dbg] no slot for', w.h, w.v, 'R', R.toFixed(1), 'pool', use.length); continue; }
      best.s.taken = true;
      const s = best.s, rr = s.r * best.pick;
      taken.push({ p: s.p, rho: Math.asin(Math.min(1, R / rr)) });
      out.push({ h: w.h, v: w.v, I: w.I, sign: w.sign, ai: w.ai, p: s.p, r: rr,
        P: [S[0] + s.p[0] * rr, S[1] + s.p[1] * rr, S[2] + s.p[2] * rr], R });
    }
    if (cfg.debug) {
      console.log('[dbg] placed', out.length, 'of', want.length, 'L', L.toFixed(1));
      const top = out.slice().sort((x, y) => y.I - x.I).slice(0, 12);
      for (const f of top) console.log('[dbg]   facet h', f.h.toFixed(1), 'v', f.v.toFixed(2), 'I', Math.round(f.I), 'R', f.R.toFixed(1), 'r', Math.round(f.r), 'sign', !!f.sign);
    }
    return out;
  }
  function w2v(a) { return a.v; }

  // ---- surfaces -------------------------------------------------------------------------------------
  function surfaceOf(input, cfg, f, i, refl) {
    const S = input.source.pos, conv = (input.spec && input.spec.conv) || 'A';
    const w = RF.FarField.dirOf(f.h, f.v, conv);
    // the image point D away from the facet itself, so the far-field direction is exactly (h, v) and not
    // (h, v) shifted by the facet's own offset from the bulb seen from 20 m away
    const Z = [f.P[0] + w[0] * cfg.D, f.P[1] + w[1] * cfg.D, f.P[2] + w[2] * cfg.D];
    return { type: 'facet', id: 'Z' + i, P: f.P.slice(), S0: S.slice(), Z, flat: false,
      di: cfg.D, clip: { kind: 'disc', r: f.R },
      optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
  }

  // the wall check: a disc on a curved facet can poke through the housing even when its centre cannot.
  // Compile, look at the real outline, and shrink whatever is outside until everything is in.
  function fitToHousing(input, cfg, surfs) {
    const env = input.envelope, S = input.source.pos, keep = env.keepOut || 0;
    const tol = 1e-6 * Math.max(env.half[0], env.half[1], env.half[2]);
    let list = surfs.map((s) => Object.assign({}, s));
    for (let round = 0; round < 6; round++) {
      let G;
      try { G = RF.Geo.compile(list); } catch (e) { return { surfs: list, bad: list.length }; }
      const badIds = new Set();
      for (let k = 0; k < G.n; k++) {
        for (const poly of RF.Geo.outline(G, k)) {
          for (const p of poly) if (!RF.Geo.envInside(env, p, tol) || vlen(vsub(p, S)) < keep) badIds.add(G.metas[k].id);
        }
      }
      if (!badIds.size) return { surfs: list, bad: 0 };
      for (const s of list) if (badIds.has(s.id)) s.clip = { kind: 'disc', r: Math.max(1.0, s.clip.r * 0.8) };
    }
    return { surfs: list, bad: 1 };
  }

  // ---- what the judge will read, and what we want it to read ---------------------------------------
  function polyCentroid(poly) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
      a += f; cx += (poly[j][0] + poly[i][0]) * f; cy += (poly[j][1] + poly[i][1]) * f;
    }
    if (Math.abs(a) < 1e-12) { const p = poly[0]; return [p[0], p[1]]; }
    return [cx / (3 * a), cy / (3 * a)];
  }
  // one correction target per regulation / bench row: { h, v, lo, hi } (the band we aim the reading into)
  function targetsOf(input, cfg) {
    const out = [];
    for (const it of input.spec.items) {
      if (it.on === false) continue;
      let h = it.h, v = it.v;
      if (it.kind === 'zone' && it.poly) { const c = polyCentroid(it.poly); h = c[0]; v = c[1]; }
      if (!(typeof h === 'number' && typeof v === 'number')) continue;
      const lo = it.min > 0 ? it.min * cfg.mLo : 0;
      const hi = it.max > 0 ? it.max * cfg.mHi : Infinity;
      out.push({ name: it.name, h, v, lo: lo > hi ? 0.5 * (lo + hi) : lo, hi: lo > hi ? 0.5 * (lo + hi) : hi, min: it.min > 0, max: it.max > 0 });
    }
    return out;
  }

  function solve(input, settings, tools) {
    const cfg = cfgOf();
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const atoms = atomsOf(cfg).map((a, i) => Object.assign(a, { ai: i }));
    const tg = targetsOf(input, cfg);
    const notes = [];
    let amps = atoms.map(() => 1);
    let surfs = [], info = null;
    const rounds = tools && tools.trace ? cfg.rounds : 0;
    for (let round = 0; round <= rounds; round++) {
      const at = atoms.map((a, i) => Object.assign({}, a, { ai: i, amp: amps[i] }));
      const placed = placeFacets(input, cfg, at);
      surfs = placed.map((f, i) => surfaceOf(input, cfg, f, i, refl));
      const fit = fitToHousing(input, cfg, surfs);
      surfs = fit.surfs;
      info = { placed: placed.length, want: atoms.length, bad: fit.bad };
      if (round === rounds) break;
      const probe = tg.map((t) => [t.h, t.v, 0]);
      let tr;
      try { tr = tools.trace(surfs, { rays: cfg.rays, spec: true, probe }); } catch (e) { notes.push('trace failed: ' + e); break; }
      const pr = (tr && tr.spec && tr.spec.probe) || [];
      let moved = 0;
      for (let k = 0; k < tg.length; k++) {
        const t = tg[k];
        let m = pr[k] && pr[k].cd;
        if (!(m > 0)) m = 0;
        const want = Math.min(Math.max(m, t.lo), t.hi);
        if (!(want > 0) || Math.abs(want - m) < 1e-9 * Math.max(1, m)) continue;
        const g = Math.pow(want / Math.max(m, 1e-6), cfg.corrDamp);
        const gg = Math.max(cfg.corrMin, Math.min(cfg.corrMax, g));
        if (Math.abs(gg - 1) < 0.02) continue;
        for (const a of atoms) {
          const d = Math.hypot(a.h - t.h, (a.v - t.v) * 0.8);
          if (d <= cfg.corrRad) { amps[a.ai] = Math.max(0.05, Math.min(8, amps[a.ai] * gg)); moved++; }
        }
      }
      notes.push('round ' + round + ': ' + placed.length + ' facets, ' + moved + ' amp touches, peak ' + Math.round(tr.peakCd || 0) + ' lmWin ' + Math.round((tr.spec && tr.spec.lmWindow) || 0) + ' refl ' + Math.round((tr.energy && tr.energy.reflected) || 0) + ' int ' + Math.round((tr.energy && tr.energy.intercepted) || 0) + ' blk ' + ((tr.blocked || 0)).toFixed(2) + ' led ' + ['emitted', 'direct', 'reflected', 'absorbed', 'backface', 'escaped', 'truncated', 'reHit', 'tir'].map((k) => k + '=' + Math.round((tr.energy && tr.energy[k]) || 0)).join(' ') + ' amps ' + amps.map((a) => a.toFixed(2)).join(' '));
      if (moved === 0) break;
    }
    notes.unshift('envelope ' + input.envelope.shape + ' half ' + input.envelope.half.map((x) => +x.toFixed(1)).join('/') +
      ', bulb ' + (input.source.length || input.source.radius) + ' mm, ' + (input.source.power || 0) + ' lm');
    return { surfaces: surfs, notes };
  }

  RF.Solvers.register({
    id: 'hl-faceted-lb', name: 'Faceted US low beam', version: '1', modes: ['paint'],
    settings: [],
    solve,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
