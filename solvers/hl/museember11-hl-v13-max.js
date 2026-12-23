/* Flux headlamp bench: museember11-hl-v13-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-museember11-hl-v13-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* hl-facet-v1 — low-beam solver for single-filament halogen bulbs (FMVSS 108 LB2V).
 *
 * Architecture: a faceted reflector whose facet centres lie on a common paraboloid bowl
 * (focus = filament centre, axis = beam +x, focal length fitted to the envelope).  Each
 * facet is a paraboloid segment (exact quadric, focus at the filament) aimed at a target
 * direction (H,V); neighbouring aims are kept smooth so facet surfaces stay close to the
 * bowl and beams from behind facets exit the rim opening instead of hitting facet backs.
 *
 * Roles (by facet tile shape, from the filament-extent Jacobian):
 *  - edge facets (side facets: narrow vertical tile) aim along the cut-off line, with
 *    horizontal vergence divergence (vg) elongating the tile along the cut;
 *  - hotspot facets (smallest tiles, rim) aim at the hot spot;
 *  - glow facets (back facets, broad tiles, defocused with vg) aim above the cut-off for
 *    the overhead-sign points, plus one right-shoulder glow facet for 0.5U/1.5U 1R-3R;
 *  - the rest fill the wide band / foreground.
 *
 * Aims are optimised (Adam, deterministic) so the Gaussian-tile predicted far field matches
 * a parametric target pattern, with spec-driven caps (max zones at 55% of bound) and floors
 * (min points at 170% of bound).  One tools.trace feedback round then tightens/loosens the
 * caps and weights where the traced judge disagrees, and the better of the two designs wins.
 */
(function () {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  RF.Solvers.register({
    id: 'hl-facet-v1', name: 'HL faceted bowl (FMVSS LB2V)', version: '1.0', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    ],
    solve(input, settings, tools) {
      const V = RF.V;
      const src = input.source, S = src.pos.slice(), env = input.envelope;
      const refl = (input.limits && input.limits.reflectivity) || 0.9;
      const maxFacets = Math.max(8, Math.min(160, (input.limits && input.limits.maxFacets) || 100));
      const keep = Math.max(env.keepOut || 0, (settings && +settings.minDistance) || 0);
      const spec = input.spec || null;
      const conv = (spec && spec.conv) || 'A';
      const specItems = (spec && spec.items) || [];
      const own = spec && spec.traffic === 'LHT' ? -1 : 1;   // +1: own side at H>0 (RHT)
      const aimLine = spec && spec.aim && isFinite(spec.aim.line) ? spec.aim.line : -0.4;
      const CFG = {
        cut0: Math.max(-0.5, Math.min(-0.08, aimLine + 0.1)), cutRise: 0.28, cutCap: 0.55 - 0.30, // Vc(h) for h*own>0: cut0+min(cutCap+0.30, ...)
        cutS: 0.22, fluxEff: 0.95, sigmaScale: 1.22, sigmaFloor: 0.12,
        thetaMin: 58, thetaMax: 168, cellDeg: 26, shrinkShell: 0.95, polyShrink: 0.82, smoothW: 0.35,
        hot: { a: 1.0, h: 2.6, v: -1.45, sh: 2.0, su: 0.70, sd: 1.15, pd: 3.0 },
        wide: { a: 0.20, h: -0.5, v: -1.9, sh: 14, su: 0.80, sd: 1.25, pd: 2.6 },
        skirt: { a: 0.06, h: 0, v: -2.3, sh: 21, su: 1.3, sd: 1.6, pd: 2.2 },
        edgeA: 0.105, edgeSig: 0.42, glowA: 0.022, glowSh: 9, glowV: 3.8,
      };
      CFG.cutCap = 0.55; // rise cap above cut0 (deg) on own side
      const dirHV = (h, v) => RF.FarField.dirOf(h, v, conv);
      const cutLine = (h) => { const hs = own * h; return CFG.cut0 + (hs > 0 ? Math.min(CFG.cutCap, CFG.cutRise * hs) : 0); };

      // ---------- target pattern ----------
      function comp(c, h, v) {
        const dh = (h - c.h * own) / c.sh;
        let vf;
        if (v >= c.v) { const dv = (v - c.v) / c.su; vf = Math.exp(-0.5 * dv * dv); }
        else { const dv = (c.v - v) / c.sd; vf = Math.exp(-0.5 * Math.pow(dv, c.pd)); }
        return c.a * Math.exp(-0.5 * dh * dh) * vf;
      }
      function targetShape(h, v, cutS) {
        const base = comp(CFG.hot, h, v) + comp(CFG.wide, h, v) + comp(CFG.skirt, h, v);
        const cut = 1 / (1 + Math.exp((v - cutLine(h)) / cutS));
        const glow = CFG.glowA * Math.exp(-0.5 * (h / CFG.glowSh) ** 2) * (v >= 0 ? Math.exp(-v / CFG.glowV) : Math.exp(v / 2.0));
        const hs = own * h;
        let ew = 1;
        if (hs > 0.3) ew = Math.exp(-0.5 * ((hs - 0.3) / 3) ** 2);
        else if (hs < -19) ew = Math.exp(-0.5 * (((-hs) - 19) / 3) ** 2);
        const dvE = (v - (cutLine(h) - 0.35)) / CFG.edgeSig;
        const edgeBand = CFG.edgeA * ew * Math.exp(-0.5 * dvE * dvE);
        return base * cut + glow * (1 - cut) + edgeBand;
      }

      // ---------- tile model (Jacobian of reflected chief ray wrt source displacement) ----------
      function tileCov(Pp, aimDir) {
        const sh = V.norm(V.sub(S, Pp)), ah = V.norm(aimDir);
        const n = V.norm(V.add(sh, ah));
        let eh = V.cross([0, 0, 1], ah); if (V.len(eh) < 1e-6) eh = [0, -1, 0]; eh = V.norm(V.neg(V.norm(eh)));
        let ev = V.cross(ah, eh); if (V.dot(ev, [0, 0, 1]) < 0) ev = V.neg(ev);
        const hs = 0.01, Jm = [[0, 0, 0], [0, 0, 0]];
        const reflAt = (Sp) => V.reflect(V.norm(V.sub(Pp, Sp)), n);
        for (let ax = 0; ax < 3; ax++) {
          const dp = [0, 0, 0]; dp[ax] = hs;
          const dd = V.mul(V.sub(reflAt(V.add(S, dp)), reflAt(V.sub(S, dp))), 1 / (2 * hs));
          Jm[0][ax] = V.dot(dd, eh); Jm[1][ax] = V.dot(dd, ev);
        }
        const C = RF.Source.extentCov(src), sig = [0, 0, 0];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
          const c = C[3 * i + j]; sig[0] += Jm[0][i] * c * Jm[0][j]; sig[1] += Jm[0][i] * c * Jm[1][j]; sig[2] += Jm[1][i] * c * Jm[1][j];
        }
        const s2 = CFG.sigmaScale * CFG.sigmaScale;
        return [sig[0] * s2 * R2D * R2D + CFG.sigmaFloor * CFG.sigmaFloor,
                sig[1] * s2 * R2D * R2D,
                sig[2] * s2 * R2D * R2D + CFG.sigmaFloor * CFG.sigmaFloor];
      }
      function facetSigmaA(cell, aimDir) {
        const Pp = cell.P0;
        const sh = V.norm(V.sub(S, Pp)), ah = V.norm(aimDir), n = V.norm(V.add(sh, ah));
        let eh = V.cross([0, 0, 1], ah); if (V.len(eh) < 1e-6) eh = [0, -1, 0]; eh = V.norm(V.neg(V.norm(eh)));
        let ev = V.cross(ah, eh); if (V.dot(ev, [0, 0, 1]) < 0) ev = V.neg(ev);
        const th = V.norm(V.sub(eh, V.mul(n, V.dot(eh, n))));
        const tv = V.norm(V.sub(ev, V.mul(n, V.dot(ev, n))));
        const offs = cell.cornerShell.map((cs) => V.sub(cs.pt, Pp));
        const std = (t) => {
          const vals = offs.map((o) => V.dot(o, t));
          const m = vals.reduce((a, b) => a + b, 0) / vals.length;
          return Math.max(0.5, Math.sqrt(vals.reduce((a, x) => a + (x - m) * (x - m), 0) / vals.length) / Math.sqrt(3));
        };
        return [std(th), std(tv)];
      }

      // ---------- tessellation on the bowl ----------
      function buildCells() {
        const bands = [];
        for (let th = CFG.thetaMin; th < CFG.thetaMax - 1e-9; th += 14) {
          const thb = Math.min(CFG.thetaMax, th + 14), mid = (th + thb) / 2;
          bands.push({ ta: th, tb: thb, nph: Math.max(2, Math.round(360 * Math.sin(mid * D2R) / CFG.cellDeg)) });
        }
        let cellDeg = CFG.cellDeg;
        let total = bands.reduce((s, b) => s + b.nph, 0);
        for (let iter = 0; iter < 24 && total > maxFacets; iter++) {
          cellDeg *= 1.07;
          for (const b of bands) b.nph = Math.max(2, Math.round(360 * Math.sin((b.ta + b.tb) / 2 * D2R) / cellDeg));
          total = bands.reduce((s, b) => s + b.nph, 0);
        }
        for (let iter = 0; iter < 24 && total < maxFacets - 6; iter++) {
          cellDeg *= 0.96; let t2 = 0;
          for (const b of bands) { b.nph = Math.max(2, Math.round(360 * Math.sin((b.ta + b.tb) / 2 * D2R) / cellDeg)); t2 += b.nph; }
          if (t2 > maxFacets) break;
          total = t2;
        }
        const backD = RF.Geo.envInterval(env, S, [-1, 0, 0])[1];
        const frontD = RF.Geo.envInterval(env, S, [1, 0, 0])[1];
        const thMinR = CFG.thetaMin * D2R;
        const t90y = RF.Geo.envInterval(env, S, [0, 1, 0])[1], t90z = RF.Geo.envInterval(env, S, [0, 0, 1])[1];
        const fBowl = Math.max(6, Math.min(backD * 0.85, 0.9 * frontD * (1 - Math.cos(thMinR)) / (2 * Math.cos(thMinR)), 0.42 * Math.min(t90y, t90z)));
        const tBowl = (thD) => 2 * fBowl / Math.max(1e-6, 1 - Math.cos(thD * D2R));
        const Itot = RF.Source.totalIntegral(src);
        const cells = [];
        const dirTP = (thD, phD) => { const th = thD * D2R, ph = phD * D2R; return [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)]; };
        bands.forEach((b, bi) => {
          for (let j = 0; j < b.nph; j++) {
            const pa = j * 360 / b.nph, pb = (j + 1) * 360 / b.nph, pc = (pa + pb) / 2, tc = (b.ta + b.tb) / 2;
            const uc = dirTP(tc, pc);
            const tout = RF.Geo.envInterval(env, S, uc)[1];
            if (!(tout > 0)) continue;
            const tC = Math.min(tBowl(tc), tout * CFG.shrinkShell);
            const ks = CFG.polyShrink;
            const tha = b.ta + (1 - ks) / 2 * (b.tb - b.ta), thb = b.tb - (1 - ks) / 2 * (b.tb - b.ta);
            const pha = pa + (1 - ks) / 2 * (pb - pa), phb = pb - (1 - ks) / 2 * (pb - pa);
            const dOm = (Math.cos(tha * D2R) - Math.cos(thb * D2R)) * (phb - pha) * D2R;
            const Isrc = src.power * RF.Source.intensity(src, tc * D2R) / Itot;
            const corners = [[tha, pha], [tha, phb], [thb, phb], [thb, pha]].map(([t, p]) => dirTP(t, p));
            const cornerShell = corners.map((u) => {
              const e = RF.Geo.envInterval(env, S, u)[1];
              const thC = Math.acos(Math.max(-1, Math.min(1, u[0]))) / D2R;
              const tt = Math.min(tBowl(thC), e * CFG.shrinkShell);
              return { u, tout: tt, pt: V.add(S, V.mul(u, tt)) };
            });
            cells.push({ band: bi, sec: j, ta: b.ta, tb: b.tb, pa, pb, pc, tc, uc, P0: V.add(S, V.mul(uc, tC)), tC, flux: Isrc * dOm, cornerDirs: corners, cornerShell });
          }
        });
        return cells;
      }

      // ---------- roles + initial aims ----------
      function initAims(cells) {
        for (const c of cells) {
          const cov = tileCov(c.P0, dirHV(0, -1.5));
          c.cov0 = cov;
          c.sh = Math.sqrt(Math.max(0, cov[0])); c.sv = Math.sqrt(Math.max(0, cov[2]));
          const tr = cov[0] + cov[2], det = cov[0] * cov[2] - cov[1] * cov[1];
          const disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
          c.smin = Math.sqrt(Math.max(0, tr / 2 - disc)); c.smax = Math.sqrt(Math.max(0, tr / 2 + disc));
          c.aim = [0, -1.5]; c.bnd = { h: [-23, 23], v: [-7.5, 5.5] }; c.role = 'free';
          c.isSide = (c.sv < 0.72 * c.sh && c.sv < 0.6);
          c.isTopBot = (c.sh < 0.72 * c.sv && c.sh < 0.6);
        }
        const glowC = cells.filter((c) => c.tc >= 148).sort((a, b) => a.flux - b.flux || a.pc - b.pc || a.tc - b.tc).slice(0, 6);
        for (const c of glowC) { c.role = 'glow'; c.bnd = { h: [-13, 13], v: [0.5, 5.2] }; }
        const gs = [...glowC].sort((a, b) => a.pc - b.pc || a.tc - b.tc);
        gs.forEach((c, i) => { const f = gs.length > 1 ? i / (gs.length - 1) : 0.5; c.aim = [-10 + 20 * f, i % 2 ? 3.1 : 1.9]; });
        // right/own-shoulder glow facet
        const shoulderPc = own > 0 ? 180 : 0;
        const cand = cells.filter((c) => c.role === 'free' && c.tc >= 130 && c.tc <= 158)
          .sort((a, b) => (Math.min(Math.abs(a.pc - shoulderPc), 360 - Math.abs(a.pc - shoulderPc)) - Math.min(Math.abs(b.pc - shoulderPc), 360 - Math.abs(b.pc - shoulderPc))) || a.pc - b.pc)[0];
        if (cand) { cand.role = 'glowR'; cand.aim = [2 * own, 0.75]; cand.bnd = { h: own > 0 ? [0, 4.5] : [-4.5, 0], v: [0.2, 1.7] }; }
        // edge facets along the cut (own side = hs>0 is the shoulder; cut line runs across)
        const edgeC = cells.filter((c) => c.isSide && c.tc < 135 && c.role === 'free').sort((a, b) => a.sv - b.sv || a.tc - b.tc || a.pc - b.pc).slice(0, 12);
        const edgeHbase = [-17, -14, -11, -8, -5.5, -3.8, -2.4, -1.2, -0.2, 0.9, 2.0, 3.0];
        edgeC.forEach((c, i) => {
          const h = edgeHbase[i % edgeHbase.length] * own;
          c.role = 'edge'; c.aim = [h, cutLine(h) - 0.30];
          c.bnd = { h: [Math.min(h - 2.5, h + 2.5), Math.max(h - 2.5, h + 2.5)], v: [cutLine(h) - 0.85, cutLine(h) - 0.02] };
        });
        const free = cells.filter((c) => c.role === 'free');
        const hotC = [...free].sort((a, b) => (a.smin * a.smax) - (b.smin * b.smax) || a.pc - b.pc).slice(0, 14);
        const hotOff = [[0, 0], [-2.5, 0.6], [2.5, 0.6], [-2.5, -0.9], [2.5, -0.9], [0, 1.0], [0, -1.4], [-4.5, 0], [4.5, 0], [-1.5, 1.4], [1.5, -1.8], [-4, -1.2], [4, -1.2], [0, 0.3]];
        hotC.forEach((c, i) => {
          const o = hotOff[i % hotOff.length];
          c.role = 'hot'; c.aim = [(2.2 + o[0]) * own, -1.45 + o[1]];
          c.bnd = { h: own > 0 ? [-3, 8] : [-8, 3], v: [-3.6, -0.85] };
        });
        for (const c of cells) {
          if (c.role !== 'free') continue;
          const ph = c.pc % 360;
          if (c.isTopBot) {
            const sgn = (Math.round(c.tc / 14) % 2 === 0) ? 1 : -1;
            c.aim = [sgn * (10 + (Math.round(c.tc) % 3) * 2), c.tc > 110 ? -2.8 : -2.6];
            c.bnd = { h: [-23, 23], v: [-7, 0.4] };
            c.role = 'wideTB';
          } else {
            const hGuess = -14 * Math.cos(ph * D2R);
            c.aim = [hGuess * 0.8, -2.0 - (ph > 180 ? 0.8 : 0) + (c.tc < 80 ? 0.5 : 0)];
            c.bnd = { h: [-23, 23], v: [-7, 0.6] };
            c.role = 'wide';
          }
        }
        for (const c of cells) {
          if (c.role === 'wide' || c.role === 'wideTB') {
            if (c.sv > 1.05) c.bnd.v[1] = Math.min(c.bnd.v[1], -1.7);
            else if (c.sv > 0.75) c.bnd.v[1] = Math.min(c.bnd.v[1], -0.9);
          }
        }
        for (const c of cells) {
          c.vg = null; c.vgAp = [0, 0];
          if (c.role === 'edge') {
            const ad = dirHV(c.aim[0], c.aim[1]);
            const sah = facetSigmaA(c, ad)[0];
            const shNat = Math.sqrt(Math.max(0, c.cov0[0])), desH = 1.9;
            const extraDeg = Math.sqrt(Math.max(0, desH * desH - shNat * shNat));
            const vh = extraDeg > 0.05 ? -(extraDeg * D2R) / sah : 0;
            if (Math.abs(vh) > 1e-5) { const vhC = Math.max(-0.012, Math.min(0, vh)); c.vg = [vhC, 0]; c.vgAp = [Math.abs(vhC) * sah * R2D, 0]; }
          }
          if (c.role === 'glow' || c.role === 'glowR') {
            const ad = dirHV(c.aim[0], c.aim[1]);
            const sa = facetSigmaA(c, ad);
            const des = c.role === 'glowR' ? 1.6 : 2.1;
            const exH = Math.sqrt(Math.max(0, des * des - c.cov0[0])), exV = Math.sqrt(Math.max(0, des * des - c.cov0[2]));
            const vhC = Math.max(-0.02, -(exH * D2R) / sa[0]), vvC = Math.max(-0.02, -(exV * D2R) / sa[1]);
            c.vg = [vhC, vvC]; c.vgAp = [Math.abs(vhC) * sa[0] * R2D, Math.abs(vvC) * sa[1] * R2D];
          }
        }
        return cells;
      }

      // ---------- facet builder (shrink search + host outline check) ----------
      function buildFacets(cells) {
        const surfs = [];
        const inside = (p) => RF.Geo.envInside(env, p, -0.004) && V.dist(p, S) >= keep;
        cells.forEach((c, idx) => {
          const aimDir = dirHV(c.aim[0], c.aim[1]);
          let built = null;
          for (let s = 1; s >= 0.38 && !built; s -= 0.06) {
            const Pp = V.add(S, V.mul(V.sub(c.P0, S), s));
            if (!inside(Pp)) continue;
            const Z = V.add(Pp, V.mul(aimDir, 25000));
            const fq = c.vg ? RF.Geo.facetQuadric2(Pp, S, Z, c.vg, [0, -1, 0]) : RF.Geo.facetQuadric(Pp, S, Z, 1e308);
            const corners = []; let ok = true;
            for (let ci = 0; ci < 4; ci++) {
              const u = c.cornerDirs[ci], want = c.cornerShell[ci].tout * s;
              const roots = RF.Geo.quadricRay(fq.A, fq.b, Pp, S, u).filter((t) => t > 0);
              if (!roots.length) { ok = false; break; }
              const t = roots.reduce((m, x) => Math.abs(x - want) < Math.abs(m - want) ? x : m, Infinity);
              const pt = V.add(S, V.mul(u, t));
              if (!inside(pt)) { ok = false; break; }
              corners.push(pt);
            }
            if (!ok) continue;
            for (let e = 0; e < 4 && ok; e++) {
              const a = corners[e], b = corners[(e + 1) % 4];
              const mid = V.add(a, b), um = V.norm(V.sub(mid, S)), want = V.dist(S, mid);
              const roots = RF.Geo.quadricRay(fq.A, fq.b, Pp, S, um).filter((t) => t > 0);
              if (!roots.length) { ok = false; break; }
              const t = roots.reduce((m, x) => Math.abs(x - want) < Math.abs(m - want) ? x : m, Infinity);
              if (!inside(V.add(S, V.mul(um, t)))) ok = false;
            }
            if (!ok) continue;
            try {
              const cs = { type: 'facet', id: 'tmp', P: Pp, S0: S.slice(), Z, flat: false, di: 1e308, clip: { kind: 'poly', pts3: corners }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
              if (c.vg) { cs.vg = c.vg.slice(); cs.ax = [0, -1, 0]; }
              const G = RF.Geo.compile([cs]); let bad = false;
              for (const poly of RF.Geo.outline(G, 0)) for (const p of poly) { if (!RF.Geo.envInside(env, p, 0) || V.dist(p, S) < keep) { bad = true; break; } }
              if (bad) continue;
            } catch (err) { continue; }
            built = { P: Pp, Z, corners, s };
          }
          if (!built) { c.builtId = null; return; }
          const id = 'F' + idx;
          c.builtId = id; c.shrink = built.s; c.builtP = built.P.slice();
          const surf = { type: 'facet', id, P: built.P, S0: S.slice(), Z: built.Z, flat: false, di: 1e308, clip: { kind: 'poly', pts3: built.corners }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
          if (c.vg) { surf.vg = c.vg.slice(); surf.ax = [0, -1, 0]; }
          surfs.push(surf);
        });
        return surfs;
      }

      // ---------- aim optimiser (Gaussian tile model vs target pattern) ----------
      function optimize(cells, iters, lr, adj) {
        adj = adj || {};
        const cutS = CFG.cutS * (adj.cutScale || 1);
        for (const c of cells) {
          c.cov = tileCov(c.builtP || c.P0, dirHV(c.aim[0], c.aim[1]));
          if (c.vgAp) { c.cov[0] += c.vgAp[0] * c.vgAp[0]; c.cov[2] += c.vgAp[1] * c.vgAp[1]; }
          c.smax = Math.sqrt(Math.max(c.cov[0], c.cov[2]));
        }
        const hs = [], vs = [];
        for (let h = -24; h <= 24.01; h += 1.0) hs.push(+h.toFixed(3));
        for (let v = -8; v <= 6.01; v += 0.5) vs.push(+v.toFixed(3));
        const ng = hs.length * vs.length;
        const gridH = new Float64Array(ng), gridV = new Float64Array(ng);
        let k = 0;
        for (let j = 0; j < vs.length; j++) for (let i = 0; i < hs.length; i++) { gridH[k] = hs[i]; gridV[k] = vs[j]; k++; }
        const shape = new Float64Array(ng); let intShape = 0;
        for (let g = 0; g < ng; g++) { const s = targetShape(gridH[g], gridV[g], cutS); shape[g] = s; intShape += s * 0.5 * D2R * D2R; }
        const capFlux = cells.reduce((s, c) => s + c.flux, 0) * refl * CFG.fluxEff;
        const Kscale = capFlux / Math.max(1e-12, intShape);
        const Itarg = new Float64Array(ng);
        for (let g = 0; g < ng; g++) Itarg[g] = shape[g] * Kscale;
        const W = new Float64Array(ng).fill(1);
        const capMul = adj.capMul || {}, floorMul = adj.floorMul || {}, wMul = adj.wMul || {};
        for (const it of specItems) {
          const nm = it.name;
          const cm = capMul[nm] || 1, fm = floorMul[nm] || 1, wm = wMul[nm] || 1;
          if (it.kind === 'zone' && it.poly && it.max > 0) for (let g = 0; g < ng; g++) if (RF.Spec.inPoly(it.poly, gridH[g], gridV[g])) { Itarg[g] = Math.min(Itarg[g], 0.50 * cm * it.max); W[g] *= 6 * wm; }
          if (it.kind === 'zone' && it.poly && it.min > 0) for (let g = 0; g < ng; g++) if (RF.Spec.inPoly(it.poly, gridH[g], gridV[g])) { Itarg[g] = Math.max(Itarg[g], 1.7 * fm * it.min); W[g] *= 4 * wm; }
          if (it.kind === 'point') for (let g = 0; g < ng; g++) {
            const dh = gridH[g] - it.h, dv = gridV[g] - it.v, d2 = dh * dh + dv * dv;
            if (it.max > 0 && d2 < 0.16) { Itarg[g] = Math.min(Itarg[g], 0.45 * cm * it.max); W[g] *= 8 * wm; }
            if (it.min > 0 && d2 < 0.36) { Itarg[g] = Math.max(Itarg[g], 1.7 * fm * it.min); W[g] *= 3 * wm; }
          }
        }
        for (let g = 0; g < ng; g++) {
          if (Math.abs(gridV[g] - cutLine(gridH[g])) < 0.9) W[g] *= 2.2 * (adj.cutWeight || 1);
          if (gridV[g] > cutLine(gridH[g]) + 0.25) W[g] *= 2.0;
        }
        for (const c of cells) {
          const det = Math.max(1e-9, c.cov[0] * c.cov[2] - c.cov[1] * c.cov[1]);
          c.detC = det; c.inv = [c.cov[2] / det, -c.cov[1] / det, c.cov[0] / det];
          c.normF = c.flux * refl * CFG.fluxEff / (2 * Math.PI * Math.sqrt(det)) * (R2D * R2D);
          const h0 = Math.min(c.bnd.h[0], c.bnd.h[1]) - 4 * c.smax - 2, h1 = Math.max(c.bnd.h[0], c.bnd.h[1]) + 4 * c.smax + 2;
          const v0 = c.bnd.v[0] - 4 * c.smax - 2, v1 = c.bnd.v[1] + 4 * c.smax + 2;
          c.idx = [];
          for (let g = 0; g < ng; g++) if (gridH[g] >= h0 && gridH[g] <= h1 && gridV[g] >= v0 && gridV[g] <= v1) c.idx.push(g);
        }
        const pairs = []; const pairKey = new Set();
        const addPair = (i, j) => { const a = Math.min(i, j), b = Math.max(i, j), kk = a + '_' + b; if (pairKey.has(kk)) return; pairKey.add(kk); pairs.push([a, b]); };
        cells.forEach((c, i) => {
          cells.forEach((d, j) => {
            if (j <= i) return;
            const dphi = Math.min(Math.abs(c.pc - d.pc), 360 - Math.abs(c.pc - d.pc));
            if (c.band === d.band && dphi < 40) addPair(i, j);
            else if (Math.abs(c.band - d.band) === 1 && dphi < 22) addPair(i, j);
          });
        });
        const eps = 25, Ip = new Float64Array(ng);
        const computeIp = () => {
          Ip.fill(0);
          for (const c of cells) {
            const ah = c.aim[0], av = c.aim[1], iv = c.inv;
            for (const g of c.idx) {
              const dh = gridH[g] - ah, dv = gridV[g] - av;
              const q = iv[0] * dh * dh + 2 * iv[1] * dh * dv + iv[2] * dv * dv;
              if (q > 25) continue;
              Ip[g] += c.normF * Math.exp(-0.5 * q);
            }
          }
        };
        const objOf = () => { let o = 0; for (let g = 0; g < ng; g++) { const r = Math.log((Ip[g] + eps) / (Itarg[g] + eps)); o += W[g] * r * r; } return o; };
        const smoothPen = () => { let s2 = 0; for (const [i, j] of pairs) { const dh = cells[i].aim[0] - cells[j].aim[0], dv = cells[i].aim[1] - cells[j].aim[1]; s2 += dh * dh + dv * dv; } return CFG.smoothW * s2; };
        const M = cells.map(() => [0, 0]), Vv = cells.map(() => [0, 0]);
        computeIp();
        for (let it = 1; it <= iters; it++) {
          const grad = cells.map(() => [0, 0]);
          for (let ci = 0; ci < cells.length; ci++) {
            const c = cells[ci], ah = c.aim[0], av = c.aim[1], iv = c.inv;
            let gh = 0, gv = 0;
            for (const g of c.idx) {
              const dh = gridH[g] - ah, dv = gridV[g] - av;
              const q = iv[0] * dh * dh + 2 * iv[1] * dh * dv + iv[2] * dv * dv;
              if (q > 25) continue;
              const Ii = c.normF * Math.exp(-0.5 * q);
              if (Ii < 1e-9) continue;
              const r = Math.log((Ip[g] + eps) / (Itarg[g] + eps));
              const dO = 2 * W[g] * r / (Ip[g] + eps);
              gh += dO * Ii * (iv[0] * dh + iv[1] * dv);
              gv += dO * Ii * (iv[1] * dh + iv[2] * dv);
            }
            grad[ci] = [gh, gv];
          }
          for (const [i, j] of pairs) {
            const dh = cells[i].aim[0] - cells[j].aim[0], dv = cells[i].aim[1] - cells[j].aim[1];
            grad[i][0] += 2 * CFG.smoothW * dh; grad[i][1] += 2 * CFG.smoothW * dv;
            grad[j][0] -= 2 * CFG.smoothW * dh; grad[j][1] -= 2 * CFG.smoothW * dv;
          }
          const b1 = 0.9, b2 = 0.999, lr = lr_ * (1 - 0.6 * it / iters);
          for (let ci = 0; ci < cells.length; ci++) {
            const c = cells[ci];
            for (let a = 0; a < 2; a++) {
              const gr = grad[ci][a];
              M[ci][a] = b1 * M[ci][a] + (1 - b1) * gr;
              Vv[ci][a] = b2 * Vv[ci][a] + (1 - b2) * gr * gr;
              const mh = M[ci][a] / (1 - Math.pow(b1, it)), vh = Vv[ci][a] / (1 - Math.pow(b2, it));
              const step = lr * mh / (Math.sqrt(vh) + 1e-8);
              c.aim[a] -= Math.max(-0.9, Math.min(0.9, step));
            }
            c.aim[0] = Math.max(Math.min(c.bnd.h[0], c.bnd.h[1]), Math.min(Math.max(c.bnd.h[0], c.bnd.h[1]), c.aim[0]));
            c.aim[1] = Math.max(c.bnd.v[0], Math.min(c.bnd.v[1], c.aim[1]));
            if (c.role === 'edge') { const cl = cutLine(c.aim[0]) - 0.05; if (c.aim[1] > cl) c.aim[1] = cl; }
            else if (c.role !== 'glow' && c.role !== 'glowR') {
              const hs2 = own * c.aim[0];
              if (hs2 > -4.5 && hs2 < 0.5 && c.aim[1] > -1.6) c.aim[1] = -1.6;
              else if (hs2 >= 0.5 && hs2 < 3.5 && c.aim[1] > -1.1) c.aim[1] = -1.1;
            }
          }
          computeIp();
        }
        return { obj: objOf() + smoothPen() };
      }
      // lr_ shadow (set per call below via closure variable)
      let lr_ = 0.32;

      function traceFeedback(surfs) {
        if (!tools || typeof tools.trace !== 'function' || !spec) return null;
        let tr;
        try { tr = tools.trace(surfs, { rays: 900000, spec: true, bounces: 3 }); } catch (e) { return null; }
        if (!tr || !tr.spec || !Array.isArray(tr.spec.rows)) return null;
        const adj = { capMul: {}, floorMul: {}, wMul: {}, cutScale: 1, cutWeight: 1 };
        for (const r of tr.spec.rows) {
          const bad = r.verdict === 'fail' || (r.verdict === 'unsure' && ((r.isMin && r.value < r.bound) || (!r.isMin && r.value > r.bound)));
          if (r.kind === 'gradient') {
            if (r.verdict !== 'pass') { adj.cutScale = Math.max(0.55, adj.cutScale * 0.75); adj.cutWeight *= 1.8; }
            continue;
          }
          if (r.kind === 'linearity') {
            if (r.verdict !== 'pass') adj.cutWeight *= 1.8;
            continue;
          }
          if (!bad) continue;
          if (r.isMin) { adj.floorMul[r.name] = (adj.floorMul[r.name] || 1) * 1.5; adj.wMul[r.name] = (adj.wMul[r.name] || 1) * 2; }
          else { adj.capMul[r.name] = (adj.capMul[r.name] || 1) * 0.7; adj.wMul[r.name] = (adj.wMul[r.name] || 1) * 2; }
        }
        const empty = !Object.keys(adj.capMul).length && !Object.keys(adj.floorMul).length && adj.cutScale === 1 && adj.cutWeight === 1;
        const score = isFinite(tr.spec.score) ? tr.spec.score : -1e9;
        const fails = tr.spec.rows.filter((r) => r.verdict === 'fail').length;
        return { adj, score, empty, fails };
      }

      // ---------- pipeline ----------
      let cells, surfs = null;
      try {
        cells = buildCells();
        initAims(cells);
        buildFacets(cells);
        lr_ = 0.32; optimize(cells, 130, lr_, null);
        surfs = buildFacets(cells);
        lr_ = 0.16; optimize(cells, 60, lr_, null);
        surfs = buildFacets(cells);
        const fb1 = traceFeedback(surfs);
        if (fb1 && !fb1.empty) {
          const savedAims = cells.map((c) => c.aim.slice());
          lr_ = 0.14; optimize(cells, 60, lr_, fb1.adj);
          const surfs2 = buildFacets(cells);
          const fb2 = traceFeedback(surfs2);
          const score2 = fb2 ? fb2.score : null;
          if (score2 === null || score2 < fb1.score + 0.015 || (fb2 && fb2.fails > fb1.fails)) {
            // keep the traced-better first design: rebuild it from saved aims
            cells.forEach((c, i) => { c.aim = savedAims[i]; });
            surfs = buildFacets(cells);
          } else {
            surfs = surfs2;
          }
        }
      } catch (e) {
        try {
          if (!cells) { cells = buildCells(); initAims(cells); }
          cells.forEach((c) => { if (!c.aim) c.aim = [0, -1.5]; });
          surfs = buildFacets(cells);
        } catch (e2) { surfs = []; }
      }
      if (!surfs || !surfs.length) { try { surfs = buildFacets(cells || buildCells()); } catch (e) { surfs = []; } }
      const placed = surfs ? surfs.length : 0;
      return {
        surfaces: surfs || [],
        notes: ['hl-facet-v1: ' + placed + ' facets on paraboloid bowl f-fit envelope, edge/hot/glow roles, Adam tile-model fit' + (spec ? ' to ' + (spec.preset || 'spec') : '')],
      };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
