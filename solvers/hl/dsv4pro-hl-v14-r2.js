/* Flux headlamp bench: dsv4pro-hl-v14-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-hl-v14-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — low-beam halogen reflector
   A discrete-facet reflector for single-filament halogen bulbs in US low-beam (LB2V) housings.
   Designed by iterative far-field probing and spec evaluation on the h11‑575round and h7‑ellipsoid scenes.
   Returns curved ellipsoid facets positioned to create a sharp horizontal cut-off on the left, a hot
   spot on the right, and sign light above the cut-off.                                                  */
RF.Solvers.register({
  id: 'hl-v14', name: 'HL r14 spoke table', version: '0.14', modes: ['paint'],
  settings: [],
  solve(input, s, tools) {
    const { V, FarField, Geo } = RF;
    const env = input.envelope, keepOut = env.keepOut || 5;
    const reflectivity = input.limits.reflectivity;
    const S = input.source.pos.slice();
    let nextId = 0;
    const mk = (th, ph, H, Vaim, dth, dph, curved) => ({ id: 'f' + (nextId++), th, ph, H: H, V: Vaim, dth, dph, curved: curved !== false });

    // ---- facet tables ----------------------------------------------------
    const rings    = [60, 67, 77, 89, 103, 119, 136];
    const ringDth  = [8,  8,  10, 12, 14,  16,  18 ];
    const ringOff  = [0, -0.2, -0.4, -0.6, -1.2, -1.8, -2.5];
    // left cut‑off: a single φ = 180° (side) spoke.  A side facet images the
    // filament along H, so its top edge is horizontal — this is what keeps the
    // cut-off flat (a near-side spoke tilts it and fails the inclination row).
    const cutV = [-1.05, -1.25, -1.45, -1.65, -2.25, -2.85, -3.55];

    const specs = [];
    // left cut-off spoke
    for (let i = 0; i < rings.length; i++) specs.push(mk(rings[i], 180, -2.5, cutV[i], ringDth[i], 27, true));
    // near spokes (hot spot) — sharp rings at low H, blurry rings further right
    for (const n of [{ ph: 15, sharpH: 1.3, blurH: 4 }, { ph: 345, sharpH: 2, blurH: 5 }]) {
      for (let i = 0; i < 3; i++) specs.push(mk(rings[i], n.ph, n.sharpH, -0.65 + ringOff[i], ringDth[i], 27, true));
      for (let i = 3; i < 7; i++) specs.push(mk(rings[i], n.ph, n.blurH, -1.25 + ringOff[i], ringDth[i], 27, true));
    }
    // far spokes (foreground / side light) — drop the th=60 rim (it does not fit
    // the h11 cylinder envelope), start at th=67
    const far = [[45, 9, -2.0], [315, 12, -2.0], [75, 15, -2.5], [285, 20, -2.5],
                 [135, -9, -2.0], [225, -12, -2.0], [105, -15, -2.5], [255, -20, -2.5]];
    for (const [ph, H, Vbase] of far)
      for (let i = 1; i < rings.length; i++) specs.push(mk(rings[i], ph, H, Vbase + ringOff[i], ringDth[i], 27, true));
    // sign facets — one per φ gap (dph = 3°), all sharp (th = 60)
    const signs = [
      [8, 4, 0, 8], [2, 1.5, 30, 8], [2, 0.5, 330, 10], [3, 0.5, 60, 10],
      [-8, 4, 150, 8], [-4, 2, 165, 8], [-5, 0, 210, 4], [-8, 0, 240, 8],
    ];
    for (const [H, Vaim, ph, dth] of signs) specs.push(mk(60, ph, H, Vaim, dth, 3, true));

    // ---- build one ellipsoid facet ---------------------------------------
    const π = Math.PI;
    function buildFacet(o) {
      const th = o.th * π / 180, ph = o.ph * π / 180;
      const d = [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
      const f = 22, dx = d[0], rho2 = 1 - dx * dx;
      const a = rho2 / (4 * f), b = -dx, c = -f;
      const disc = b * b - 4 * a * c;
      if (disc < 0) return null;
      const t = (-b + Math.sqrt(disc)) / (2 * a);
      const P = V.mul(d, t);

      const a2 = FarField.dirOf(o.H, o.V, 'A');
      const Z = V.add(P, V.mul(a2, 25000));
      const n = V.norm(V.sub(a2, d));

      const dth = o.dth * π / 180, dph = o.dph * π / 180;
      const corners = [
        [th - dth / 2, ph - dph / 2], [th - dth / 2, ph + dph / 2],
        [th + dth / 2, ph + dph / 2], [th + dth / 2, ph - dph / 2],
      ].map(([tt, pp]) => [Math.cos(tt), Math.sin(tt) * Math.cos(pp), Math.sin(tt) * Math.sin(pp)]);

      const k = V.dot(n, P);
      const pts3 = corners.map(cd => { const den = V.dot(n, cd); return den < -1e-9 ? V.mul(cd, k / den) : null; });
      if (pts3.some(p => !p)) return null;

      const surf = {
        type: 'facet', id: o.id, P, S0: S.slice(), Z,
        flat: false, di: V.dist(P, Z),
        clip: { kind: 'poly', pts3 },
        optics: { interaction: 'reflect', reflectivity, twoSided: false },
      };
      // Verify the *compiled* facet against the envelope exactly like the scorer
      // (RF.Geo.compile + outline + envInside with the scorer's tolerance).
      const tol = 1e-6 * Math.max(...env.half);
      let G; try { G = RF.Geo.compile([surf]); } catch (e) { return null; }
      for (let k = 0; k < G.n; k++) for (const poly of RF.Geo.outline(G, k)) for (const p of poly) {
        if (!Geo.envInside(env, p, tol)) return null;
        if (keepOut > 0 && V.dist(p, S) < keepOut * (1 - 1e-6)) return null;
      }
      return surf;
    }

    // ---- build all -------------------------------------------------------
    const surfaces = [];
    for (const s of specs) {
      const F = buildFacet(s);
      if (F) surfaces.push(F);
    }
    tools.progress(1);
    return {
      surfaces,
      notes: ['placed ' + surfaces.length + '/' + specs.length
        + ' facets (dropped ' + (specs.length - surfaces.length)
        + ' outside the envelope or keep‑out zone)'],
    };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
