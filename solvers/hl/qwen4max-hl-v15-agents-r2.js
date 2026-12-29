/* Flux headlamp bench: qwen4max-hl-v15-agents-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-hl-v15-agents-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* low-beam halogen solver — faceted paraboloid bowl, edge-anchored cutoff (side facets only).
 * Axial filament: side facets (near +-y) image the filament with a small vertical extent and a sharp
 * top edge; the cutoff is formed by anchoring each side facet's filament-image top on the cut-off line.
 */
RF.Solvers.register({
  id: 'hl-lowbeam', name: 'Halogen low beam (edge-anchored bowl)', version: '0.1', modes: ['paint'],
  settings: [
    { key: 'focal', label: 'Bowl focal length (mm, 0=auto)', type: 'number', min: 0, step: 1, default: 0 },
    { key: 'cell', label: 'Facet cell size (mm)', type: 'number', min: 4, step: 0.5, default: 12 },
    { key: 'margin', label: 'Cutoff anchor margin (deg)', type: 'number', min: 0, step: 0.05, default: 0.6 },
    { key: 'hotFrac', label: 'Hot-spot flux share', type: 'range', min: 0, max: 1, step: 0.05, default: 0.5 },
    { key: 'signGlow', label: 'Sign glow above cutoff', type: 'checkbox', default: true },
  ],
  solve(input, s, tools) {
    const V = RF.V, Geo = RF.Geo, Solver = RF.Solver, FF = RF.FarField;
    const src = input.source, S = src.pos, env = input.envelope;
    const keep = (env.keepOut || 5), refl = input.limits.reflectivity;
    const budget = input.limits.maxFacets || 100;
    const conv = (input.spec && input.spec.conv) || 'A';
    const cut = (input.spec && input.spec.aim && input.spec.aim.line != null) ? input.spec.aim.line : -0.4;

    const backX = env.center[0] - env.half[0];
    const depthBehind = Math.max(6, S[0] - backX);
    let f = s.focal > 0 ? s.focal : Math.min(24, 0.95 * depthBehind);
    f = Math.max(8, f);
    const bowlR = (th) => 2 * f / (1 - Math.cos(th));
    const dirThPh = (th, ph) => { const st = Math.sin(th); return [Math.cos(th), st * Math.cos(ph), st * Math.sin(ph)]; };

    let rs = 7 >>> 0;
    const rand = () => { rs = (rs * 1664525 + 1013904223) >>> 0; return rs / 4294967296; };

    const pts = [];
    const L = src.length || 4.5, R = src.radius || 0.7;
    for (let i = 0; i < 5; i++) { const a = -L / 2 + L * i / 4;
      for (let j = 0; j < 8; j++) { const t = 2 * Math.PI * j / 8;
        pts.push([S[0] + a, S[1] + R * Math.cos(t), S[2] + R * Math.sin(t)]); } }
    const imageTop = (P, aim) => { const Z = V.add(P, V.mul(aim, 1000)); const fq = Geo.facetQuadric(P, S, Z, Infinity); const n = fq.n;
      let top = -1e9; for (const Sp of pts) { const d = V.norm(V.sub(P, Sp)); const r = V.sub(d, V.mul(n, 2 * V.dot(d, n)));
        const v = FF.hvOf(r, conv)[1]; if (v > top) top = v; } return top; };
    const anchorAim = (P, h, vtop, margin) => { let aim = FF.dirOf(h, vtop - 1.2, conv);
      for (let it = 0; it < 3; it++) { const top = imageTop(P, aim); const hv = FF.hvOf(aim, conv);
        aim = FF.dirOf(h, hv[1] + ((vtop - margin) - top), conv); } return aim; };

    const sq = (P, ex, ey, h) => [[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b]) => V.add(P, V.add(V.mul(ex,a*h), V.mul(ey,b*h))));
    const inside = (p) => Geo.envInside(env, p, 1e-9);
    const surfs = []; let id = 0;
    const addFacet = (P, aim, half) => {
      if (surfs.length >= budget) return false;
      if (!inside(P) || V.dist(P, S) < keep) return false;
      const Z = V.add(P, V.mul(aim, 1000));
      const fq = Geo.facetQuadric(P, S, Z, Infinity); const { ex, ey } = Solver.facetFrame(fq, null);
      const pts3 = sq(P, ex, ey, half);
      if (!pts3.every(inside)) return false;
      surfs.push({ type:'facet', id:'F'+(id++), group:'A', P, S0:S.slice(), Z, flat:false, di:1e308,
        clip:{kind:'poly',pts3}, optics:{interaction:'reflect', reflectivity:refl, twoSided:false} });
      return true;
    };

    // ---- tessellate the bowl; keep SIDE facets (|sin ph| < 0.5) for the sharp-cutoff beam
    const cell = s.cell;
    const th0 = 58, th1 = 176, dth = 10;
    const sideFacets = [];
    for (let th = th0; th <= th1 + 1e-6; th += dth) {
      const thr = th * Math.PI / 180, r = bowlR(thr);
      const nph = Math.max(8, Math.round(2 * Math.PI * r * Math.sin(thr) / cell));
      for (let j = 0; j < nph; j++) { const ph = (j + 0.5) * 2 * Math.PI / nph;
        if (Math.abs(Math.sin(ph)) >= 0.5) continue;
        const P = V.add(S, V.mul(dirThPh(thr, ph), r));
        if (!inside(P) || V.dist(P, S) < keep) continue;
        sideFacets.push({ P, ph });
      }
    }
    const half = cell * 0.62;
    const hotFrac = s.hotFrac, spreadFrac = 0.32;
    const nSign = s.signGlow ? 14 : 0;
    const nMain = Math.min(sideFacets.length - nSign, budget - nSign);
    for (let i = 0; i < nMain; i++) {
      const fc = sideFacets[i];
      const u = rand();
      let h, v;
      if (u < hotFrac) { h = -4 + 8 * rand(); v = cut; }
      else if (u < hotFrac + spreadFrac) { h = (rand() < 0.5 ? -1 : 1) * (2 + 16 * rand()); v = cut; }
      else { h = (rand() * 2 - 1) * 13; v = cut - 2.2; }
      const aim = anchorAim(fc.P, h, v, s.margin);
      addFacet(fc.P, aim, half);
    }

    // ---- sign glow: tiny facets above the cutoff (left at v=0,2,4 to avoid glare lines v=0.5,1)
    if (s.signGlow) {
      const glow = [ [-8,4,1.1],[8,4,1.1],[-4,2,0.9],[-4,0,1.1],[-8,0,0.95],[2,1.5,1.2],[2,0.5,3.2] ];
      let gi = nMain;
      for (const [h, v, hh] of glow) {
        for (let k = 0; k < 2 && gi < sideFacets.length; k++, gi++) {
          const fc = sideFacets[gi];
          // the second 0.5U facet is repurposed to feed 2D12R (right foreground), which the spread leaves dim
          if (h === 2 && v === 0.5 && k === 1) addFacet(fc.P, anchorAim(fc.P, 12, cut - 1.0, s.margin), 4.5);
          else addFacet(fc.P, FF.dirOf(h, v, conv), hh);
        }
      }
    }

    return { surfaces: surfs, notes: ['bowl f=' + f.toFixed(1) + ', facets=' + surfs.length] };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
