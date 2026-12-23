/* Flux headlamp bench: qwen4max-hl-h11's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-hl-h11--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// hl-lowbeam-v3 — far-shell faceted reflector low beam for axial-filament halogens.
// Each direction cell around the bulb gets a collimating facet near the envelope boundary (max distance
// => min filament-image blur). Side sectors sit on pure +/-y so the filament axis stays horizontal in the
// image (sharp cut-off). Aims are edge-anchored below the cut-off; a stacked right hot spot, left wall,
// foreground band and small above-cutoff glows complete the FMVSS LB2V pattern. Derives from input.envelope
// and input.source so it adapts when the housing or bulb changes.
'use strict';
(function () {
  const RF = globalThis.RF;
  const D2R = Math.PI / 180;
  const norm = (x) => { const l = Math.hypot(x[0], x[1], x[2]) || 1; return [x[0] / l, x[1] / l, x[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];

  function design(input, settings) {
    const src = input.source, env = input.envelope, spec = input.spec || {};
    const conv = spec.conv || 'A';
    const refl = input.limits.reflectivity;
    const pos = src.pos.slice();
    const a = norm(src.axis || [1, 0, 0]);
    let t1 = cross([0, 0, 1], a); if (Math.hypot(...t1) < 1e-6) t1 = cross([1, 0, 0], a);
    t1 = norm(t1); const t2 = norm(cross(a, t1));
    const uOf = (phi) => add(mul(t1, Math.cos(phi * D2R)), mul(t2, Math.sin(phi * D2R)));
    const dirOfCell = (th, ph) => add(mul(a, Math.cos(th * D2R)), mul(uOf(ph), Math.sin(th * D2R)));

    // envelope: distance from bulb to boundary along a direction
    const rel = sub(env.center, pos), eh = env.half;
    const isCyl = env.shape === 'cylinder';
    const axIdx = isCyl ? (env.axis || 0) : 0;
    const rmaxOf = (phi) => {
      if (isCyl) return eh[(axIdx + 1) % 3];
      const u = uOf(phi); let r = Infinity;
      for (let i = 0; i < 3; i++) if (Math.abs(u[i]) > 1e-9) r = Math.min(r, eh[i] / Math.abs(u[i]));
      return r;
    };
    const M = 3.0;
    const boundDist = (th, ph) => {
      const d = dirOfCell(th, ph);
      let t = Infinity;
      if (isCyl) {
        const da = dot(d, a);
        if (da > 1e-9) t = Math.min(t, (rel[axIdx] + eh[axIdx]) / da);
        else if (da < -1e-9) t = Math.min(t, (rel[axIdx] - eh[axIdx]) / da);
        const dp = Math.sqrt(Math.max(0, 1 - da * da));
        if (dp > 1e-9) t = Math.min(t, rmaxOf(ph) / dp);
      } else {
        for (let i = 0; i < 3; i++) {
          if (d[i] > 1e-9) t = Math.min(t, (rel[i] + eh[i]) / d[i]);
          else if (d[i] < -1e-9) t = Math.min(t, (rel[i] - eh[i]) / d[i]);
        }
      }
      return t - M;
    };

    // filament samples
    const hl = (src.length || 4.5) / 2, fr = src.radius || 0.7;
    const samples = [];
    for (const t of [-hl, -hl / 2, 0, hl / 2, hl]) for (let k = 0; k < 8; k++) {
      const ps = k * Math.PI / 4;
      samples.push(add(pos, add(mul(a, t), mul(uOf(ps / D2R), fr))));
    }
    const blobOf = (P, dir) => {
      const sh = norm(sub(pos, P));
      const n = norm(add(sh, dir));
      let h0 = 1e9, h1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (const s of samples) {
        const d = norm(sub(P, s));
        const r = sub(d, mul(n, 2 * dot(d, n)));
        const hv = RF.FarField.hvOf(r, conv);
        h0 = Math.min(h0, hv[0]); h1 = Math.max(h1, hv[0]);
        v0 = Math.min(v0, hv[1]); v1 = Math.max(v1, hv[1]);
      }
      // the traced image is narrower than the chief-ray paraxial blob (facet-aperture averaging): shrink about centre
      const rho = Math.hypot(...sub(P, pos));
      const k = (settings.blobShrink === undefined ? 1 : settings.blobShrink) * (0.78 + 0.55 * Math.max(0, Math.min(1, (60 - rho) / 30)));
      const hc = (h0 + h1) / 2, vc = (v0 + v1) / 2;
      return { h0: hc + (h0 - hc) * k, h1: hc + (h1 - hc) * k, v0: vc + (v0 - vc) * k, v1: vc + (v1 - vc) * k };
    };
    const aimFor = (P, hc, vtop, anchorTop) => {
      let h = hc, v = anchorTop ? vtop - 1 : vtop;
      for (let it = 0; it < 5; it++) {
        const dir = RF.FarField.dirOf(h, v, conv);
        const b = blobOf(P, dir);
        const dv = anchorTop ? vtop - b.v1 : vtop - (b.v0 + b.v1) / 2;
        const dh = hc - (b.h0 + b.h1) / 2;
        v += dv; h += dh;
        if (Math.abs(dv) < 0.004 && Math.abs(dh) < 0.004) break;
      }
      return RF.FarField.dirOf(h, v, conv);
    };

    const surfaces = [];
    const L = 1e4;
    const envTol = 1e-6 * Math.max(...env.half);
    const fitEnv = (s, dir) => {   // curved patches bulge past their clip corners: sink P inward until the real outline fits
      const rad = norm(sub(s.P, pos));
      for (let it = 0; it < 14; it++) {
        const C = RF.Geo.compile([s]);
        let ex = 0, dirSink = rad;
        for (const poly of RF.Geo.outline(C, 0)) for (const p of poly) {
          const rel = sub(p, env.center);
          let e, ds = rad;
          if (isCyl) {
            const ax = rel[axIdx], rp = Math.hypot(...rel.filter((_, i) => i !== axIdx));
            e = Math.max(rp - eh[(axIdx + 1) % 3], ax - eh[axIdx], -ax - eh[axIdx]);
          } else {
            e = -Infinity;
            for (let i = 0; i < 3; i++) { const ei = Math.abs(rel[i]) - eh[i]; if (ei > e) { e = ei; ds = [0, 0, 0]; ds[i] = rel[i] > 0 ? 1 : -1; } }
          }
          if (e > ex) { ex = e; dirSink = ds; }
        }
        if (ex <= envTol) return s;
        const step = mul(dirSink, ex + 0.4);
        s.P = sub(s.P, step);
        if (s.clip.kind === 'poly' && !isCyl) s.clip.pts3 = s.clip.pts3.map((p) => sub(p, step));
        s.Z = add(s.P, mul(dir, L));
      }
      return s;
    };
    const addFacet = (id, P, dir, clip) => {
      const s = { type: 'facet', id, P, S0: pos.slice(), Z: add(P, mul(dir, L)), di: 1e308,
        clip, optics: { interaction: 'reflect', reflectivity: refl } };
      surfaces.push(fitEnv(s, dir));
    };

    const cutV = settings.cutV !== undefined ? settings.cutV : -0.2;
    const thB = [172, 155, 138, 121, 104, 87, 70, 56];
    const nSec = 12, dPh = 360 / nSec;
    let idc = 0;
    for (let ri = 0; ri < thB.length - 1; ri++) {
      const th0 = thB[ri], th1 = thB[ri + 1], thc = (th0 + th1) / 2;
      for (let si = 0; si < nSec; si++) {
        const phc = si * dPh, ph0 = phc - dPh / 2, ph1 = phc + dPh / 2;   // side sectors land on pure +/-y (sharp cut-off)
        const sphi = Math.sin(phc * D2R), cphi = Math.cos(phc * D2R);
        const rho = boundDist(thc, phc);
        if (!(rho > 12)) continue;
        const rp = rho * Math.sin(thc * D2R);
        if (thc > 120 && rp < 6) continue;   // rear near-axis beams hit the bulb cap
        const P = add(pos, mul(dirOfCell(thc, phc), rho));
        const corner = (t, p) => add(pos, mul(dirOfCell(t, p), boundDist(t, p)));
        const topbot = Math.abs(sphi) >= 0.71;
        const diag = !topbot && Math.abs(sphi) >= 0.35;
        const side = !topbot && !diag;
        if (side && thc > 121) continue;      // rear side facets: blur floods the cut-off
        if (diag && thc > 132) continue;
        if (diag && cphi > 0 && thc > 104) continue;   // rear LEFT diag leaks above the cut-off at h~-3.5
        const ins = 0.82;
        const tc = thc, pc = phc;
        const pts = [
          corner(tc + (th0 - tc) * ins, pc + (ph0 - pc) * ins),
          corner(tc + (th0 - tc) * ins, pc + (ph1 - pc) * ins),
          corner(tc + (th1 - tc) * ins, pc + (ph1 - pc) * ins),
          corner(tc + (th1 - tc) * ins, pc + (ph0 - pc) * ins),
        ];
        const outer = thc <= 104;
        const vmargin = (rho < 60 && !side) ? 0.25 : 0;  // close non-side facets: extra cut-off margin
        const leftCut = cutV - 0.1;   // small extra margin on the left wall
        let hc, vtop, anchor = true;
        if (topbot) {
          if (thc >= 121) { hc = (cphi >= 0 ? -1 : 1) * ((si === 2 || si === 4) ? 15 : 19.5); vtop = cphi >= 0 ? -4.4 : -3.6; anchor = false; }
          else if (outer) { const sp = [6, 10, 14, 17], vv = [-1.0, -1.6, -2.2, -2.2]; const j = (ri + si) % 4; hc = sp[j] * (si % 2 ? 1 : -1); vtop = vv[j]; anchor = false; }
          else { hc = (si % 2 ? 12 : -12); vtop = cutV - vmargin; }
        } else if (diag) {
          if (cphi > 0) { vtop = leftCut - vmargin; hc = [-5, -9, -13][(ri - 4) % 3]; }   // left diag (outer only)
          else if (ri === 3) { if (sphi > 0) { hc = 7; vtop = -1.3; } else { hc = 9; vtop = -2.2; } anchor = false; }   // right curve / foreground
          else if (sphi > 0) { if (ri === 4) { hc = 2; vtop = -1.5; anchor = false; } else { hc = [2, 3.5][ri - 5]; vtop = cutV; } }  // si5 upper-right diag
          else { hc = [2, 2.5, 3][ri - 4]; vtop = -1.5; anchor = false; }   // si7 lower-right diag hot
        } else {
          if (cphi > 0) { vtop = leftCut - vmargin; hc = [-1.5, -4.5, -7, -9.5][(ri - 3) % 4]; }   // left wall
          else if (ri >= 5) { hc = [1.5, 2.5][ri - 5]; vtop = cutV; }        // hot upper (pure right side)
          else if (ri >= 3) { hc = [2, 2.5][ri - 3]; vtop = -1.5; anchor = false; }   // hot lower lane
          else continue;
        }
        const dir = aimFor(P, hc, vtop, anchor);
        addFacet('F' + (idc++), P, dir, { kind: 'poly', pts3: pts });
      }
    }

    // small glow facets above / at the cut-off, at distinct azimuths so they neither shadow nor block each other
    const glows = [
      [2, 0.5, 1500, 47, 195],
      [2.2, 1.5, 500, 47, 165],
      [-4, 2.0, 350, 47, 45],
      [-8, 4.0, 300, 47, 15],
      [8, 4.0, 300, 47, 225],
      [-4, 0.0, 150, 47, 345],
      [-8, 0.0, 80, 47, 315],
    ];
    const Aemit = 2 * Math.PI * fr * (2 * hl + fr);
    const Lum = src.power / (Math.PI * Aemit);
    for (const [h, v, cd, th, ph] of glows) {
      const rho = boundDist(th, ph) - 2.5;
      const P = add(pos, mul(dirOfCell(th, ph), rho));
      const dir = aimFor(P, h, v, false);
      const sh = norm(sub(pos, P));
      const cosi = Math.sqrt(Math.max(0.05, (1 + dot(sh, dir)) / 2));
      const A = cd / (refl * Lum * cosi);
      addFacet('G' + (idc++), P, dir, { kind: 'disc', r: Math.sqrt(A / Math.PI) });
    }
    return { surfaces, cutV };
  }

  RF.Solvers.register({
    id: 'hl-lowbeam-v3', name: 'HL low beam v3', version: '0.3',
    modes: ['paint', 'stamps'],
    settings: [
      { key: 'cutV', label: 'Cut-off height (deg)', type: 'number', min: -1.5, max: 0.5, step: 0.02, default: -0.2 },
      { key: 'blobShrink', label: 'Blob size multiplier', type: 'number', min: 0.5, max: 1.5, step: 0.02, default: 1.0 },
    ],
    solve(input, settings) {
      const d = design(input, settings || {});
      return { surfaces: d.surfaces, notes: ['facets=' + d.surfaces.length] };
    },
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
