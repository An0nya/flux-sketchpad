/* Flux headlamp bench: qwen4max-hl-h11-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-hl-h11-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — H11 (and general R37) US low-beam faceted-paraboloid solver.
 * Designs a segmented paraboloid reflector whose per-facet filament images are edge-anchored to a
 * cut-off, plus dim above-cut-off shelves and a controlled foreground. Reads input.spec / source /
 * envelope; generalises across housing size/shape and bulb. Deterministic. */
(function (root) {
  'use strict';
  const RF = root.RF;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const V = RF.V;

  // ---- frame from the source axis (beam = a, right = r, up = u) ----
  function frame(src) {
    const a = V.norm(src.axis || [1, 0, 0]);
    let up0 = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
    const r = V.norm(V.cross(a, up0)), u = V.cross(r, a);
    return { a, r, u, pos: src.pos || [0, 0, 0] };
  }
  function dirOf(F, h, v) {
    const H = h * D2R, Vr = v * D2R, cv = Math.cos(Vr);
    return V.add(V.add(V.mul(F.a, cv * Math.cos(H)), V.mul(F.r, cv * Math.sin(H))), V.mul(F.u, Math.sin(Vr)));
  }
  // base paraboloid point: focus F.pos, focal f, radius r, azimuth phi (from right toward up)
  function bpoint(F, f, r, phi) {
    const x = r * r / (4 * f) - f;
    return V.add(F.pos, V.add(V.mul(F.a, x), V.add(V.mul(F.r, r * Math.cos(phi)), V.mul(F.u, r * Math.sin(phi)))));
  }
  // reflect a filament sample S off the base paraboloid at (r,phi) -> [h,v]
  function imgHV(F, f, r, phi, S) {
    const X = bpoint(F, f, r, phi);
    const u = V.norm(V.sub(X, S));
    const w = V.sub(V.norm(V.sub(X, F.pos)), F.a), n = V.norm(w);
    const dn = V.dot(u, n);
    const d = V.sub(u, V.mul(n, 2 * dn));
    const L = V.len(d) || 1;
    const h = Math.atan2(V.dot(d, F.r), V.dot(d, F.a)) * R2D;
    const v = Math.asin(Math.max(-1, Math.min(1, V.dot(d, F.u) / L))) * R2D;
    return [h, v];
  }
  // filament sample points (cylinder surface) in world
  function filament(F, src) {
    const L = src.length || 4.5, rad = src.radius || 0.7, pts = [];
    const nx = 7, na = 8;
    for (let i = 0; i < nx; i++) {
      const x = -L / 2 + L * i / (nx - 1);
      for (let j = 0; j < na; j++) {
        const ang = 2 * Math.PI * j / na;
        pts.push(V.add(F.pos, V.add(V.mul(F.a, x), V.add(V.mul(F.r, rad * Math.cos(ang)), V.mul(F.u, rad * Math.sin(ang))))));
      }
    }
    pts.push(F.pos);
    return pts;
  }
  // base image bbox of a cell (aim +x): sample mirror grid × filament
  function cellBBox(F, f, r0, r1, p0, p1, fil) {
    let h0 = 1e9, h1 = -1e9, v0 = 1e9, v1 = -1e9, hs = 0, hn = 0;
    const nr = 3, np = 3;
    for (let i = 0; i < nr; i++) for (let j = 0; j < np; j++) {
      const r = r0 + (r1 - r0) * (i + 0.5) / nr, phi = p0 + (p1 - p0) * (j + 0.5) / np;
      for (const S of fil) {
        const [h, v] = imgHV(F, f, r, phi, S);
        if (h < h0) h0 = h; if (h > h1) h1 = h; if (v < v0) v0 = v; if (v > v1) v1 = v;
        hs += h; hn++;
      }
    }
    return { h0, h1, v0, v1, hc: hs / hn, vy: (v1 - v0) / 2, vc: (v0 + v1) / 2 };
  }

  function envelopeGeom(env, F) {
    const ax = env.axis === undefined ? 0 : env.axis;
    // beam axis index: assume aligned with env axis; use component of F.a
    const c = env.center, h = env.half;
    const back = c[ax] - h[ax], front = c[ax] + h[ax];
    const sPos = F.pos[ax];
    const fmax = sPos - back, depth = front - sPos;
    const i = (ax + 1) % 3, j = (ax + 2) % 3;
    const trans = Math.min(h[i], h[j]);
    return { fmax, trans, depth, ax };
  }

  function generate(input, knobs) {
    const src = input.source, F = frame(src), env = input.envelope;
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const G = envelopeGeom(env, F);
    const f = G.fmax * (knobs.fFrac || 0.95);
    const rFront = Math.sqrt(Math.max(1, 4 * f * (G.depth + f)));
    const rmax = Math.min(G.trans, rFront) * (knobs.rFrac || 0.95);
    const keep = (env.keepOut || 5);
    const rmin = Math.max(keep + 1.5, rmax * 0.07);
    const fil = filament(F, src);
    const rings = knobs.rings || 6;
    const cellW0 = knobs.cellW || 18;
    const Cof = (r) => { const x = r * r / (4 * f) - f; return x / Math.hypot(x, r); };
    const Cmin = Cof(rmin), Cmax = Cof(rmax);
    const rOfC = (C) => { const x = 2 * f * C / (1 - C); return Math.sqrt(Math.max(0, 4 * f * (x + f))); };
    const cutL = knobs.cutL !== undefined ? knobs.cutL : 0.3;
    const cutR = knobs.cutR !== undefined ? knobs.cutR : 0.1;
    const cutoff = (h) => h < 0.5 ? cutL : cutR;
    const surfaces = [];
    let id = 0;
    const tol = 1e-6 * Math.max(...env.half);
    const fits = (s) => {
      let Gc; try { Gc = RF.Geo.compile([s]); } catch (e) { return false; }
      for (let k = 0; k < Gc.n; k++) {
        for (const poly of RF.Geo.outline(Gc, k)) {
          for (const p of poly) {
            if (!RF.Geo.envInside(env, p, tol)) return false;
            if (V.dist(p, F.pos) < keep * (1 - 1e-6)) return false;
          }
        }
      }
      return true;
    };
    // envelope-safe facet: relax the aim tilt toward the base axis until the real surface fits
    const mkFacet = (P, dh, dv, clip, flat) => {
      let scale = 1, s = null;
      for (let it = 0; it < 6; it++) {
        const d = dirOf(F, dh * scale, dv * scale);
        const Z = V.add(P, V.mul(d, 1000));
        s = { type: 'facet', id: 'F' + id, P, S0: F.pos.slice(), Z, di: flat ? null : 1e308, flat: !!flat, clip, optics: { interaction: 'reflect', reflectivity: refl } };
        if (fits(s)) break;
        scale *= 0.6;
      }
      s.id = 'F' + (id++);
      surfaces.push(s);
      return s;
    };
    const cellClip = (r0, r1, p0, p1) => ({ kind: 'poly', pts3: [bpoint(F, f, r0, p0), bpoint(F, f, r1, p0), bpoint(F, f, r1, p1), bpoint(F, f, r0, p1)] });
    const clamp = (x, m) => Math.max(-m, Math.min(m, x));

    const buildCells = (cw) => {
      const cs = [];
      for (let k = 0; k < rings; k++) {
        const C0 = Cmin + (Cmax - Cmin) * k / rings, C1 = Cmin + (Cmax - Cmin) * (k + 1) / rings;
        const r0 = rOfC(C0), r1 = rOfC(C1), rm = (r0 + r1) / 2;
        const ns = Math.min(knobs.nsMax || 1000, Math.max(4, Math.round(2 * Math.PI * rm / cw)));
        for (let s = 0; s < ns; s++) {
          const p0 = 2 * Math.PI * s / ns, p1 = 2 * Math.PI * (s + 1) / ns, pm = (p0 + p1) / 2;
          const bb = cellBBox(F, f, r0, r1, p0, p1, fil);
          cs.push({ r0, r1, p0, p1, rm, pm, bb });
        }
      }
      return cs;
    };
    let cellW = cellW0;
    let cells = buildCells(cellW);
    const cellBudget = knobs.cellBudget || 78;
    for (let it = 0; it < 8 && cells.length > cellBudget; it++) { cellW *= Math.sqrt(cells.length / cellBudget) * 1.03; cells = buildCells(cellW); }
    // desired plateau intensity profile (kcd) just below cut-off -> facet count density
    const prof = (h) => {
      const a = Math.abs(h);
      if (h >= 0) return (a < 5 ? 18 : a < 10 ? 12 : a < 15 ? 7 : 2.5) * (a > 10 ? (knobs.rightFar !== undefined ? knobs.rightFar : 2) : 1);
      return (a < 3 ? 7 : a < 8 ? 7 : a < 15 ? 4.5 : 1.8) * (knobs.leftScale !== undefined ? knobs.leftScale : 1.8);
    };
    const NH = 400, hs = [], cw = []; let acc = 0;
    for (let i = 0; i < NH; i++) { const h = -20 + 40 * (i + 0.5) / NH; acc += prof(h); hs.push(h); cw.push(acc); }
    const sampH = (u) => { const t = u * acc; let lo = 0, hi = NH - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cw[m] < t) lo = m + 1; else hi = m; } return hs[lo]; };
    const tallFg = knobs.tallFg !== undefined ? knobs.tallFg : 0.15;
    const sharpVy = knobs.sharpVy || 2.6;
    const tallAll = cells.filter((c) => c.bb.vy > sharpVy);
    const tall = tallAll.filter((c, i) => c.rm >= 0.65 * rmax || i % 3 === 0);
    const sharp = cells.filter((c) => c.bb.vy <= sharpVy);
    let sharpCount = 0, tallCount = 0;
    const placeS = (c, h, vt) => {
      const P = bpoint(F, f, c.rm, c.pm);
      mkFacet(P, clamp(h - c.bb.hc, 13), clamp(vt - c.bb.v1, 8), cellClip(c.r0, c.r1, c.p0, c.p1));
      sharpCount++;
    };
    // left cut-off from ONE rim ring's side sectors: uniform radius/orientation -> uniform blur -> flat inclination
    const leftComp = knobs.leftComp !== undefined ? knobs.leftComp : 0.05;
    const ringCells = sharp.filter((c) => c.rm >= 0.78 * rmax && c.rm <= 0.97 * rmax && Math.abs(Math.cos(c.pm)) >= 0.45)
      .sort((a, b) => a.pm - b.pm);
    const usedL = new Set();
    const LN = ringCells.length;
    const leftUse = Math.max(3, Math.round(LN * (knobs.leftUseFrac !== undefined ? knobs.leftUseFrac : 0.6)));
    for (let i = 0; i < leftUse && i < LN; i++) { const c = ringCells[i]; placeS(c, -10 + 9.7 * (i + 0.5) / leftUse, cutL + leftComp * c.bb.vy); usedL.add(c); }
    const remRing = ringCells.slice(leftUse);
    remRing.forEach((c, idx) => placeS(c, 0.5 + 4.5 * (idx + 0.5) / Math.max(1, remRing.length), cutR));
    const mkSamp = (pf) => { const cw = []; let a = 0; for (let i = 0; i < NH; i++) { a += pf(hs[i]); cw.push(a); } return (u) => { const t = u * a; let lo = 0, hi = NH - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cw[m] < t) lo = m + 1; else hi = m; } return hs[lo]; }; };
    const sampR = mkSamp((h) => (h > -8 && h < -0.3) ? 0 : prof(h));
    const rest = sharp.filter((c) => !usedL.has(c));
    rest.forEach((c, idx) => { const h = sampR((idx + 0.5) / Math.max(1, rest.length)); placeS(c, h, h < -8 ? cutL - 0.6 : cutoff(h)); });
    tall.forEach((c, idx) => {
      const fg = (idx % 10) < Math.round(tallFg * 10);
      let h, vt;
      if (fg) { h = sampH((idx + 0.5) / tall.length); vt = knobs.fgTop !== undefined ? knobs.fgTop : -1.4; }
      else { h = 5 + (idx % 6) * 2.6; vt = knobs.softTop !== undefined ? knobs.softTop : 0.2; }
      const P = bpoint(F, f, c.rm, c.pm);
      mkFacet(P, clamp(h - c.bb.hc, 13), clamp(vt - c.bb.v1, 8), cellClip(c.r0, c.r1, c.p0, c.p1));
      tallCount++;
    });
    // wide flat facets for far test points and near-field reach (divergent, small, envelope-safe)
    const dsc = rmax / 79;   // scale disc radii with the reflector so their angular size (and beam role) is invariant
    const wide = [[-15, -2.5], [15, -2.5], [-18, -3], [18, -3], [-12, -1.2], [12, -1.2]];
    wide.forEach(([h, v], i) => {
      const phi = (i * 1.7 + 0.4) % (2 * Math.PI), r = rmax * 0.55;
      const P = bpoint(F, f, r, phi);
      mkFacet(P, h, v, { kind: 'disc', r: 6 * dsc }, true);
    });
    // dedicated 4D 20L/R facets (>=300 cd at +-20,-4) and left near-reach helpers, symmetric pairs
    [[-20, -4.0, 6], [20, -4.0, 6], [-20, -3.7, 5], [20, -3.7, 5], [-18, -3.4, 7], [18, -3.4, 7], [-16, -2.2, 7], [16, -2.2, 7]].forEach(([h, v, rad], i) => {
      const phi = (h < 0 ? 1.9 : -1.9) + (i % 3) * 0.55;
      const P = bpoint(F, f, rmax * 0.5, phi);
      mkFacet(P, h, v, { kind: 'disc', r: rad * dsc }, true);
    });
    // shelves: small disc facets displaced toward the source so they sit in front of the ring facets
    const shelfR = rmax * 0.85;
    const shelves = [
      [1.5, 0.8, 5.0], [2.5, 1.0, 5.0], [3.5, 1.3, 4.0],
      [-4.2, 2.1, 3.0], [-8, 3.6, 2.2], [8, 3.6, 2.2],
    ];
    shelves.forEach(([h, v, rad], i) => {
      const phi = (i * 2.399 + 0.7) % (2 * Math.PI);
      let P = bpoint(F, f, shelfR, phi);
      P = V.add(P, V.mul(V.norm(V.sub(F.pos, P)), 1.6 * dsc));
      mkFacet(P, h, v, { kind: 'disc', r: rad * dsc });
    });
    // hard budget guard: keep the most important facets (sharp/left band first) if we ever exceed the cap
    const cap = (knobs.maxFacets || 100);
    if (surfaces.length > cap) surfaces.length = cap;
    return { surfaces, report: { sharpCount, tallCount, f, rmax, cells: cells.length } };
  }

  // ---- score replica (mirrors tools/score-hl.js) used by the internal auto-tuner ----
  const REACH = { straightR: [50, 70, 140, 0.20], straightL: [40, 50, 70, 0.20], c250R: [40, 50, 70, 0.15], c250L: [40, 50, 70, 0.15], c150R: [40, 45, 60, 0.15], c150L: [40, 45, 60, 0.15] };
  function reachF(d, s) { const fl = s[0], base = s[1], ceil = s[2]; if (!(d > 0)) return 0.6; if (d < fl) return 0.6 + 0.15 * d / fl; if (d < base) return 0.75 + 0.25 * (d - fl) / (base - fl); if (d < ceil) return 1 + 0.5 * (d - base) / (ceil - base); return 1.5; }
  function below4Term(s) { if (!Number.isFinite(s)) return 0; return s <= 0.05 ? 0.10 : s <= 0.15 ? 0.10 * (0.15 - s) / 0.10 : -0.25 * (s - 0.15) / 0.85; }
  function peakTerm(pk, T) { return Math.max(0, Math.min(0.05, 0.05 * (pk - T) / T)); }
  function otfTerm(lw, ls) { return 0.7 + (2 / 3) * (lw / ls); }
  function replicaScore(res, power) {
    if (!res || !res.spec || !res.road) return -1;
    const rows = res.spec.rows || [];
    const isSup = (r) => /\(bench\)/.test(r.name) || /^sup-/.test(r.name);
    const isCut = (r) => r.kind === 'gradient' || r.kind === 'linearity';
    const reg = rows.filter((r) => !isSup(r)), sup = rows.filter(isSup);
    const regFails = reg.filter((r) => r.verdict === 'fail').length;
    const supFails = sup.filter((r) => r.verdict === 'fail').length;
    const cutUnsure = reg.filter((r) => r.verdict === 'unsure' && isCut(r));
    const expCut = cutUnsure.reduce((t, r) => t + (Number.isFinite(r.failFrac) ? r.failFrac : 0.5), 0);
    const ptUnsure = rows.filter((r) => r.verdict === 'unsure' && !isCut(r));
    const pen = ptUnsure.reduce((t, r) => { const w = 4 * r.sd / Math.abs(r.bound); return t + (isSup(r) ? 0.5 : 1) * 0.05 * Math.min(1, Number.isFinite(w) ? w / 0.2 : 1); }, 0);
    const rd = res.road, R = rd.right || 0, L = rd.left || 0;
    const d = { straightR: R, straightL: L, c250R: R * 0.9, c250L: L * 0.9, c150R: R * 0.85, c150L: L * 0.85 };
    let reach = 0; for (const k in REACH) reach += REACH[k][3] * reachF(d[k], REACH[k]);
    const share = rd.quality && rd.quality.foreground ? rd.quality.foreground.lmShare : NaN;
    const comp = Math.max(0, 1 - 0.2 * (regFails + expCut)), supp = Math.max(0, 1 - 0.1 * supFails), uns = Math.max(0, 1 - pen);
    const score = Math.max(0, reach * (1 + below4Term(share) + peakTerm(res.peakCd || 0, 30000)) * otfTerm(res.spec.lmWindow || 0, power) * comp * supp * uns);
    return score;
  }
  function tune(input, tools, base) {
    const power = (input.source && input.source.power) || 1350;
    const grid = [];
    for (const ls of [1.5, 1.8, 2.2]) for (const lu of [0.5, 0.6]) for (const cl of [0.28, 0.3, 0.32]) for (const rf of [1.5, 2]) grid.push({ leftScale: ls, leftUseFrac: lu, cutL: cl, rightFar: rf, leftComp: 0.05 });
    let best = generate(input, base), bestScore = -1;
    const scoreOf = (g) => { let res; try { res = tools.trace(g.surfaces, { rays: 280000, spec: true, road: true, quality: true }); } catch (e) { return -1; } return replicaScore(res, power); };
    bestScore = scoreOf(best);
    const baseScore = bestScore;
    for (const k of grid) {
      const g = generate(input, Object.assign({}, base, k));
      const s = scoreOf(g);
      if (s > bestScore && s > baseScore * 1.03) { bestScore = s; best = g; }
    }
    return best;
  }

  RF.Solvers.register({
    id: 'hl-parab-v1', name: 'H11 low-beam faceted paraboloid', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'cutL', label: 'Left cut-off (deg)', type: 'number', default: 0.3, step: 0.05 },
      { key: 'cutR', label: 'Right cut-off (deg)', type: 'number', default: 0.1, step: 0.05 },
      { key: 'leftComp', label: 'Left cut-off blur compensation', type: 'number', default: 0.05, step: 0.05 },
      { key: 'leftScale', label: 'Left plateau flux scale', type: 'number', default: 1.8, step: 0.05 },
      { key: 'leftUseFrac', label: 'Rim ring fraction to left cut-off', type: 'range', min: 0.3, max: 0.8, step: 0.05, default: 0.6 },
      { key: 'tallFg', label: 'Tall facets to foreground', type: 'range', min: 0, max: 1, step: 0.05, default: 0.15 },
      { key: 'rightFar', label: 'Far-right plateau flux scale', type: 'number', default: 2, step: 0.5 },
    ],
    solve(input, settings, tools) {
      const base = Object.assign({ cutL: 0.3, cutR: 0.1, tallFg: 0.15, leftComp: 0.05, leftScale: 1.8, leftUseFrac: 0.6, rightFar: 2 }, settings || {});
      const g = (tools && tools.trace && base.tune !== false) ? tune(input, tools, base) : generate(input, base);
      return { surfaces: g.surfaces, notes: ['sharp ' + g.report.sharpCount + ' tall ' + g.report.tallCount + ' f ' + g.report.f.toFixed(1) + ' rmax ' + g.report.rmax.toFixed(1)] };
    },
  });
  if (typeof module !== 'undefined') module.exports = { generate, frame, dirOf, envelopeGeom };
})(typeof globalThis !== 'undefined' ? globalThis : this);
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
