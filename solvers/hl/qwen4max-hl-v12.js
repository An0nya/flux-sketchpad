/* Flux headlamp bench: qwen4max-hl-v12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-hl-v12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* hl-low-v1: faceted free-form low-beam reflector for single-filament halogen bulbs.
 * Bowl of collimating ellipsoid facets around the axial filament; each facet's aim is chosen so the
 * filament image's TOP edge sits on the beam's cut-off line (edge anchoring). Aims come from a
 * road-derived intensity goal + spec minimums, allocated by greedy marginal gain, then calibrated
 * with a few judge traces. Deterministic: no clock, no Math.random. */
(function () {
  'use strict';
  const RF = globalThis.RF, V = RF.V;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  // ---------- small helpers ----------
  function dirOf(h, v) { return RF.FarField.dirOf(h, v, 'A'); }
  function hvOf(d) { return RF.FarField.hvOf(d, 'A'); }

  // envelope: max radius along unit dir u from S inside env (binary search), and keep-out
  function envRadius(env, S, u, rmax) {
    let lo = 0, hi = rmax;
    if (RF.Geo.envInside(env, V.add(S, V.mul(u, hi)), 0)) return hi;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (RF.Geo.envInside(env, V.add(S, V.mul(u, m)), 0)) lo = m; else hi = m; }
    return lo;
  }

  // ---------- the beam plan ----------
  // cut-off line (degrees): flat on the oncoming side, US step on the own side
  function cutLine(h) {
    if (h <= 1.0) return -0.45;
    if (h <= 2.6) return -0.45 + (h - 1.0) * (1.45 / 1.6);   // rise to +1.0 at 2.6R
    if (h <= 3.6) return 1.0;
    if (h <= 6.0) return Math.max(-0.45, 1.0 - (h - 3.6) * 0.6);
    return -0.45;
  }

  // desired far-field intensity (cd) — road goal (IIHS 5 lx lines, two lamps) shaped into a beam,
  // plus floors near the spec's min points. Caps handled separately in the allocation.
  function makeTarget(items) {
    // spec min points (not supplemental handled same), for bumping
    const mins = [];
    for (const it of items) {
      if (it.kind === 'point' && it.min > 0) mins.push({ h: it.h, v: it.v, min: it.min });
      if (it.kind === 'zone' && it.min > 0) {
        let h0 = 1e9, h1 = -1e9, v0 = 1e9, v1 = -1e9;
        for (const [h, v] of it.poly) { h0 = Math.min(h0, h); h1 = Math.max(h1, h); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
        mins.push({ h: (h0 + h1) / 2, v: (v0 + v1) / 2, min: it.min, zone: true });
      }
    }
    const drop = 0.4, yR = -1.65, yL = 4.95;   // road geometry (m), two lamps ±0.7
    function T(h, v) {
      if (v > cutLine(h) - 0.05) {
        // above the cut-off: only the sign band on the own side
        if (h >= 0.8 && h <= 3.6 && v >= 0.3 && v <= 1.7) return 800;
        if (Math.abs(h) >= 6 && Math.abs(h) <= 10 && v >= 3.2 && v <= 4.6) return 150;
        if (h <= -3 && h >= -5.5 && v >= 1.5 && v <= 2.6) return 260;
        return 0;
      }
      if (v < -5.5) return 0;
      const t = Math.tan(-v * D2R); if (!(t > 1e-4)) return 0;
      const x = drop / t, y = -x * Math.tan(h * D2R);
      let I = 0;
      if (x >= 6 && x <= 165 && y >= yR - 1.2 && y <= yL + 1.2) {
        const goal = 118 + (62 - 118) * (y - yR) / (yL - yR);
        if (x <= goal) I = 2.6 * 5 * x * x / 2;      // per lamp, margin 2.6 over 5 lx
        else I = 2.6 * 5 * x * x / 2 * Math.exp(-(((x - goal) / 14) ** 2));
        // lateral edges soft
        const eR = y < yR ? Math.exp(-(((y - yR) / 1.0) ** 2)) : 1, eL = y > yL ? Math.exp(-(((y - yL) / 1.2) ** 2)) : 1;
        I *= eR * eL;
      }
      // foreground shelf (near field, uniformity): modest
      if (x < 22 && x >= 7 && Math.abs(y) < 6) I = Math.max(I, 450 * Math.exp(-((x - 14) ** 2) / 90));
      // spec min bumps
      for (const m of mins) {
        const dh = h - m.h, dv = v - m.v, s = m.zone ? 1.3 : 0.8;
        const g = Math.exp(-(dh * dh + dv * dv) / (2 * s * s));
        if (g > 0.05) I = Math.max(I, m.min * 1.35 * g);
      }
      return I;
    }
    return T;
  }

  // ---------- facet bowl ----------
  function buildBowl(input, settings) {
    const src = input.source, env = input.envelope, keep = (env.keepOut || 5) + 0.4;
    const C = src.pos.slice();
    const ax = V.norm(src.axis || [1, 0, 0]);
    // frame: e1 = axis, e2/e3 transverse
    const up0 = Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const e2 = V.norm(V.cross(up0, ax)), e3 = V.cross(ax, e2);   // e3 ~ up when ax=+x
    const L = src.length || 4.5, r = src.radius || 0.7;
    const f = settings.focal > 0 ? settings.focal : 18;
    const budget = input.limits.maxFacets || 100;
    const refl = input.limits.reflectivity || 0.9;

    // rings in polar angle th from +axis; azimuth ph around it (ph=0 -> e3 ~ up)
    const ths = [58, 72, 86, 100, 114, 128, 142, 156, 168];
    const cells = [];
    for (const th of ths) {
      const thr = th * D2R, st = Math.sin(thr), ct = Math.cos(thr);
      const rhoPar = 2 * f / (1 - ct);
      const nAz = Math.max(4, Math.round(budget * 0.16 * st + 3));
      for (let k = 0; k < nAz; k++) {
        const ph = 2 * Math.PI * (k + 0.5) / nAz;
        if (Math.cos(ph) < -0.15) continue;   // lower bowl: reflects upward, causes glare — drop
        const u = V.add(V.mul(ax, ct), V.add(V.mul(e2, st * Math.sin(ph)), V.mul(e3, st * Math.cos(ph))));
        const rmax = envRadius(env, C, u, 400) - 1.0;
        const rho = Math.min(rhoPar, rmax);
        if (rho < keep + 4) continue;
        const P = V.add(C, V.mul(u, rho));
        // cell angular size
        const dth = 13 * D2R, dph = 2 * Math.PI / nAz;
        cells.push({ P, u, rho, th, ph, dth, dph, st });
      }
    }
    // sort by captured flux proxy (solid angle), keep best `budget`
    for (const c of cells) c.om = c.dth * c.dph * c.st;
    cells.sort((a, b) => b.om - a.om);
    const chosen = cells.slice(0, budget);

    // per-facet image model + clip
    const surfaces = [], metas = [];
    chosen.forEach((c, idx) => {
      const P = c.P, d = c.rho;
      const sh = V.norm(V.sub(C, P));                 // facet -> source
      // image of filament: sample ends + rim, later against aim; store geometry
      // clip: rectangle in plane ⊥ bisector-ish; build in plane ⊥ sh first approx using normal from aim later.
      // tangent sizes on the bowl
      const wTan = c.rho * c.dph * c.st * 0.92, hTan = c.rho * c.dth * 0.92;
      metas.push({ idx, P, d, sh, wTan, hTan, om: c.om, th: c.th, ph: c.ph, u: c.u, flat: false, extFn: imageExtents, vUpFix: 1 });
    });
    return { C, ax, e2, e3, L, r, keep, env, refl, metas, f };
  }

  // image extents (deg) of the filament through a collimating (paraboloid) facet aimed at unit a.
  function imageExtents(m, bowl, a) {
    const { C, ax, L, r, e2, e3 } = bowl;
    const n = V.norm(V.add(m.sh, a));
    const up = [0, 0, 1];
    let bv = V.sub(up, V.mul(a, V.dot(up, a))); if (V.len(bv) < 1e-6) bv = [1, 0, 0]; bv = V.norm(bv);
    const bh = V.norm(V.cross(bv, a));
    let vMin = 1e9, vMax = -1e9, hMin = 1e9, hMax = -1e9;
    const prof = [];
    const refl = (Q) => {
      let Xp = m.P, din = V.norm(V.sub(Xp, Q)), nloc = n;
      for (let it = 0; it < 3; it++) {
        din = V.norm(V.sub(Xp, Q));
        const t = V.dot(V.sub(m.P, Xp), n) / Math.max(1e-6, V.dot(din, n));
        Xp = V.add(Xp, V.mul(din, t));
        din = V.norm(V.sub(Xp, Q));
        nloc = V.norm(V.add(V.norm(V.sub(Xp, C)), din));
      }
      const dout = V.sub(din, V.mul(nloc, 2 * V.dot(din, nloc)));
      return [V.dot(dout, bh) * R2D, V.dot(dout, bv) * R2D];
    };
    for (let i = 0; i <= 4; i++) {
      const sx = (i / 4 - 0.5) * L;
      for (let k = 0; k < 6; k++) {
        const an = 2 * Math.PI * k / 6;
        const Q = V.add(C, V.add(V.mul(ax, sx), V.add(V.mul(e2, r * Math.cos(an)), V.mul(e3, r * Math.sin(an)))));
        const [hh, vv] = refl(Q);
        if (vv < vMin) vMin = vv; if (vv > vMax) vMax = vv;
        if (hh < hMin) hMin = hh; if (hh > hMax) hMax = hh;
        prof.push([hh, vv]);
      }
    }
    const ac = refl(C);
    const pr = prof.map(([hh, vv]) => [hh - ac[0], vv - ac[1]]);
    return { vert: Math.max(vMax - ac[1], ac[1] - vMin), horz: Math.max(hMax - ac[0], ac[0] - hMin),
      vUp: vMax - ac[1], vDn: ac[1] - vMin, hL: ac[0] - hMin, hR: hMax - ac[0], n, prof: pr };
  }

  // image extents for a FLAT facet: reflection fan across the aperture + filament size.
  // Aperture = rectangle in the tangent plane (⊥ bisector normal), half sizes wR (incidence dir) × hR.
  function imageExtentsFlat(m, bowl, a) {
    const { C, ax, L, r, e2, e3 } = bowl;
    const n = V.norm(V.add(m.sh, a));
    const up = [0, 0, 1];
    let bv = V.sub(up, V.mul(a, V.dot(up, a))); if (V.len(bv) < 1e-6) bv = [1, 0, 0]; bv = V.norm(bv);
    const bh = V.norm(V.cross(bv, a));
    let vMin = 1e9, vMax = -1e9, hMin = 1e9, hMax = -1e9;
    const add = (dout) => {
      const hh = V.dot(dout, bh) * R2D, vv = V.dot(dout, bv) * R2D;
      if (vv < vMin) vMin = vv; if (vv > vMax) vMax = vv;
      if (hh < hMin) hMin = hh; if (hh > hMax) hMax = hh;
    };
    const shp = V.sub(m.sh, V.mul(n, V.dot(m.sh, n)));
    const t1 = V.len(shp) > 1e-6 ? V.norm(shp) : V.norm(V.sub(m.u, V.mul(n, V.dot(m.u, n))));
    const t2 = V.cross(n, t1);
    const wR = m.wTan / 2, hR = m.hTan / 2;
    for (const sa of [-1, -0.5, 0, 0.5, 1]) for (const sb of [-1, 0, 1]) {
      const X = V.add(m.P, V.add(V.mul(t1, sa * wR), V.mul(t2, sb * hR)));
      for (let i = 0; i <= 2; i++) {
        const sx = (i / 2 - 0.5) * L;
        for (let k = 0; k < 4; k++) {
          const an = 2 * Math.PI * k / 4 + 0.4;
          const Q = V.add(C, V.add(V.mul(ax, sx), V.add(V.mul(e2, r * Math.cos(an)), V.mul(e3, r * Math.sin(an)))));
          const din = V.norm(V.sub(X, Q));
          add(V.sub(din, V.mul(n, 2 * V.dot(din, n))));
        }
      }
    }
    return { vert: Math.max(vMax, -vMin), horz: Math.max(hMax, -hMin), vUp: vMax, vDn: -vMin, hL: -hMin, hR: hMax, n };
  }

  // build the actual facet surface for meta m aimed at (h,v)
  function makeFacet(m, bowl, h, v, id, flat) {
    const a = dirOf(h, v);
    const ext = m.extFn(m, bowl, a);
    const n = ext.n;
    // clip frame
    const ref = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const ex = V.norm(V.sub(ref, V.mul(n, V.dot(ref, n)))), ey = V.cross(n, ex);
    // obliquity: angle between incoming (−sh) and normal
    const cosI = Math.max(0.25, V.dot(V.mul(m.sh, -1), n));
    let hw = m.wTan / 2, hh = m.hTan / 2;
    const shp = V.sub(m.sh, V.mul(n, V.dot(m.sh, n)));
    const spl = V.len(shp);
    const exInc = spl > 1e-6 ? V.mul(shp, 1 / spl) : ex;
    const stretch = flat ? 1 : Math.min(2.2, 1 / cosI);
    const c1 = V.mul(exInc, stretch), c2 = V.mul(V.cross(n, exInc), 1);
    let pts = [];
    const shrinkTry = [1, 0.9, 0.8, 0.7, 0.6, 0.5];
    for (const s of shrinkTry) {
      const wx = hw * s, wy = hh * s;
      const p = (sa, sb) => V.add(m.P, V.add(V.mul(c1, sa * wx), V.mul(c2, sb * wy)));
      pts = [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)];
      if (pts.every((q) => RF.Geo.envInside(bowl.env, q, -1e-7) && V.dist(q, bowl.C) >= bowl.keep)) break;
      pts = null;
    }
    if (!pts) return null;
    const Z = V.add(m.P, V.mul(a, 1e6));
    const mk = (pp) => ({
      type: 'facet', id, group: 'A', P: m.P.slice(), S0: bowl.C.slice(), Z, flat: !!flat, di: flat ? null : 1e308,
      clip: { kind: 'poly', pts3: pp }, optics: { interaction: 'reflect', reflectivity: bowl.refl, twoSided: false },
    });
    // verify on the REAL curved surface (outline lifts corners by sag), shrink until inside
    let pp = pts;
    for (let t = 0; t < 8; t++) {
      const s = mk(pp);
      let bad = false;
      try {
        const G = RF.Geo.compile([s]);
        for (const poly of RF.Geo.outline(G, 0)) for (const q of poly) {
          if (!RF.Geo.envInside(bowl.env, q, -1e-6) || V.dist(q, bowl.C) < bowl.keep) { bad = true; break; }
          if (bad) break;
        }
      } catch (e) { bad = true; }
      if (!bad) return s;
      pp = pp.map((q) => V.add(m.P, V.mul(V.sub(q, m.P), 0.88)));
    }
    return null;
  }

  // clamp an aim so the facet's whole image stays under the cut-off line (empirical profile when available)
  function clampAim(m, bowl, h, v) {
    const ext = m.extFn(m, bowl, dirOf(h, v));
    let vCap = cutLine(h) - ext.vUp - 0.05;
    if (m.empProf) {
      let bestE = m.empProf[0], bd = 1e9;
      for (const e of m.empProf) { const d = Math.abs(e.h0 - h) + Math.abs(e.v0 - v); if (d < bd) { bd = d; bestE = e; } }
      for (const [dh, dv] of bestE.prof) if (dv > 0) vCap = Math.min(vCap, cutLine(h + dh) - dv - 0.05);
    } else if (ext.prof) for (const [dh, dv] of ext.prof) vCap = Math.min(vCap, cutLine(h + dh) - dv - 0.12);
    return Math.min(v, vCap);
  }

  // ---------- allocation ----------
  function allocate(bowl, input, settings) {
    const items = input.spec.items;
    const T = makeTarget(items);
    const power = input.source.power || 1350;
    const regions = [
      { h0: -1.5, h1: 3.5, v0: -1.9, v1: -0.1, lm: 150 },
      { h0: 3.5, h1: 8.5, v0: -2.4, v1: -0.3, lm: 70 },
      { h0: 8.5, h1: 16, v0: -3.2, v1: -0.8, lm: 70 },
      { h0: 16, h1: 22, v0: -4.6, v1: -1.5, lm: 25 },
      { h0: -8.5, h1: -1.5, v0: -1.9, v1: -0.35, lm: 80 },
      { h0: -16, h1: -8.5, v0: -3.0, v1: -0.8, lm: 70 },
      { h0: -22, h1: -16, v0: -4.6, v1: -1.5, lm: 20 },
      { h0: -6, h1: 6, v0: -3.6, v1: -2.1, lm: 12 },
      { h0: 1.0, h1: 3.0, v0: 1.2, v1: 1.6, lm: 1 },
      { h0: -4.6, h1: -3.4, v0: 1.7, v1: 2.3, lm: 1 },
      { h0: 7, h1: 9, v0: 3.6, v1: 4.4, lm: 1 },
      { h0: -9, h1: -7, v0: 3.6, v1: 4.4, lm: 1 },
      { h0: -8.5, h1: -3.5, v0: -0.2, v1: 0.2, lm: 2 },
    ];
    const omMean = bowl.metas.reduce((a, m) => a + m.om, 0) / bowl.metas.length;
    const lmPerFacet = power * omMean / (4 * Math.PI) * bowl.refl;
    let quotas = regions.map((r) => Math.max(1, Math.round(r.lm / lmPerFacet)));
    const budget = bowl.metas.length;
    let tot = quotas.reduce((a, b) => a + b, 0);
    if (tot > budget) quotas = quotas.map((q) => Math.max(1, Math.floor(q * budget / tot)));
    const candByRegion = regions.map((r) => {
      const out = [];
      for (let h = r.h0 + 0.3; h <= r.h1; h += 0.9) for (let v = r.v0 + 0.15; v <= r.v1; v += 0.35) out.push({ h, v });
      return out;
    });
    const orderR = [8, 9, 10, 11, 12, 4, 5, 1, 2, 6, 3, 7, 0];
    const used = new Array(bowl.metas.length).fill(false);
    const assigned = new Array(bowl.metas.length).fill(null);
    function suit(m, ri) {
      const r = regions[ri];
      const nearCut = r.v1 > -0.5;
      const sideness = Math.abs(Math.sin(m.ph));
      const hc = (r.h0 + r.h1) / 2, vc = Math.min((r.v0 + r.v1) / 2, cutLine(hc) - 0.3);
      const ext = m.extFn(m, bowl, dirOf(hc, vc));
      let s = 1;
      if (nearCut) { s *= 0.3 + sideness; if (m.P[0] < 0) s *= 0.15; }
      s *= Math.exp(-Math.max(0, ext.vert - 1.6) / 1.2);
      if (r.v1 < -1.5) s *= 0.6 + 0.4 * (1 - sideness);
      return s;
    }
    for (const ri of orderR) {
      const need = quotas[ri];
      const avail = bowl.metas.map((m, i) => ({ i, s: suit(m, ri) })).filter((x) => !used[x.i]);
      avail.sort((a, b) => b.s - a.s);
      const pick = avail.slice(0, need);
      const cands = candByRegion[ri];
      pick.forEach((pk, k) => {
        const m = bowl.metas[pk.i];
        let best = null;
        for (let t = 0; t < cands.length; t++) {
          const c = cands[(k * 7 + t) % cands.length];
          const vAim = clampAim(m, bowl, c.h, c.v);
          if (vAim < Math.max(-5.2, regions[ri].v0 - 1.2)) continue;
          const g = T(c.h, vAim) * (0.7 + 0.3 * pk.s);
          if (!best || g > best.g) best = { g, h: c.h, v: vAim };
        }
        if (!best) { const c = cands[k % cands.length]; best = { h: c.h, v: c.v }; }
        used[pk.i] = true; assigned[pk.i] = best;
      });
    }
    bowl.metas.forEach((m, i) => {
      if (assigned[i]) return;
      const ext = m.extFn(m, bowl, dirOf(1.0, -0.8));
      assigned[i] = { h: 1.0, v: Math.min(-0.8, cutLine(1.0) - ext.vUp - 0.06) };
    });
    const surfaces = [];
    bowl.metas.forEach((m, i) => {
      const a = assigned[i]; if (!a) return;
      const s = makeFacet(m, bowl, a.h, a.v, 'F' + i, m.flat);
      if (s) { s.info = { aim: [a.h, a.v], flat: m.flat }; surfaces.push(s); }
    });
    return surfaces;
  }

  // Measure each facet's real upward footprint at a representative near-cutoff aim (own trace, few rays).
  // Cache keyed on geometry signature so repeated solves of the same housing are free.
  const _topCache = new Map();
  function calibrateTops(bowl, input, tools) {
    const sig = JSON.stringify([bowl.C, bowl.L, bowl.r, bowl.metas.map((m) => [m.P, m.wTan, m.hTan])]);
    let cache = _topCache.get(sig);
    if (!cache) {
      cache = [];
      for (const m of bowl.metas) {
        const sideness = Math.abs(Math.sin(m.ph));
        const aims = sideness > 0.5 ? [[-3, -1.0], [-8, -1.0]] : [[0, -1.0], [-1.5, -1.0], [1.5, -2.5]];
        const DH = [-4, -3, -2, -1, 0, 1, 2, 3, 4], DV = [0.2, 0.6, 1.0, 1.5, 2.0, 2.6, 3.2, 4.0];
        const entry = [];
        for (const [h0, v0] of aims) {
          const s = makeFacet(m, bowl, h0, v0, 'C' + m.idx, m.flat);
          if (!s) continue;
          const probe = []; for (const dh of DH) for (const dv of DV) probe.push([h0 + dh, v0 + dv, 0]);
          const tr = tools.trace([s], { rays: 40000, spec: true, guided: false, seed: input.seed, probe });
          const pr = tr.spec && tr.spec.probe; if (!pr) continue;
          const peak = Math.max(1, tr.peakCd);
          const prof = [];
          DH.forEach((dh, i) => {
            let top = 0;
            DV.forEach((dv, j) => { if (pr[i * DV.length + j].cd > 0.10 * peak && dv > top) top = dv; });
            prof.push([dh, top]);
          });
          entry.push({ h0, v0, prof });
        }
        cache.push(entry.length ? entry : null);
      }
      _topCache.set(sig, cache);
    }
    bowl.metas.forEach((m, i) => { m.empProf = cache[i]; });
  }

  RF.Solvers.register({
    id: 'hl-low-v1', name: 'Halogen low beam v1', version: '0.1',
    modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'focal', label: 'Bowl focal length (mm)', type: 'number', min: 8, max: 60, step: 1, default: 18 },
      { key: 'calRounds', label: 'Calibration trace rounds', type: 'range', min: 0, max: 8, step: 1, default: 3 },
    ],
    solve(input, settings, tools) {
      const notes = [];
      if (!input.spec) return { surfaces: [], notes: ['no spec'] };
      const bowl = buildBowl(input, settings);
      calibrateTops(bowl, input, tools);
      let surfaces = allocate(bowl, input, settings);
      notes.push('facets ' + surfaces.length + ' of ' + bowl.metas.length + ' cells');
      // calibration: trace with the judge; fix failed MIN rows by shifting the nearest aim GROUP
      const rounds = settings.calRounds | 0;
      for (let rd = 0; rd < rounds; rd++) {
        const tr = tools.trace(surfaces, { rays: 700000, spec: true, seed: input.seed });
        const sp = tr.spec;
        notes.push('round ' + rd + ': ' + sp.n.pass + 'p/' + sp.n.fail + 'f/' + sp.n.unsure + 'u peak ' + Math.round(tr.peakCd));
        const fails = sp.rows.filter((r) => r.verdict === 'fail' && r.at && r.at.length === 2 && !/^Cut/.test(r.name));
        if (!fails.length) break;
        let changed = false;
        // MIN fails first (reach), then MAX fails (glare)
        fails.sort((a, b) => (a.isMin ? 0 : 1) - (b.isMin ? 0 : 1));
        for (const f of fails.slice(0, 5)) {
          const [h, v] = f.at;
          const grp = surfaces.filter((s) => Math.hypot(s.info.aim[0] - h, s.info.aim[1] - v) < 2.2);
          if (!grp.length) continue;
          const mh = grp.reduce((a, s) => a + s.info.aim[0], 0) / grp.length;
          const mv = grp.reduce((a, s) => a + s.info.aim[1], 0) / grp.length;
          let dh, dv;
          if (f.isMin) { dh = h - mh; dv = v - mv; }
          else { dh = 0; dv = -0.35; }   // glare: nudge the group down gently
          const dl = Math.hypot(dh, dv); if (dl > 1.2) { dh *= 1.2 / dl; dv *= 1.2 / dl; }
          for (const s of grp) {
            const m = bowl.metas[+s.id.slice(1)];
            const nh = s.info.aim[0] + dh, nv = clampAim(m, bowl, s.info.aim[0] + dh, s.info.aim[1] + dv);
            const ns = makeFacet(m, bowl, nh, nv, s.id, m.flat);
            if (ns) { ns.info = { aim: [nh, nv], flat: m.flat }; Object.assign(s, ns); changed = true; }
          }
        }
        if (!changed) break;
      }
      return { surfaces, notes };
    },
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
