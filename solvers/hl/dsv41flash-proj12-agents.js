/* Flux headlamp bench: dsv41flash-proj12-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-proj12-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Halogen projector low beam: reflector bowl + cut-off shield + aspheric main lens
 * + a cylindrical spreader lens after the main lens (to make the wide horizontal fan the
 * FMVSS LB2V / R112 wide points need).  All sizes are derived from input.envelope and
 * input.source; nothing is tied to one scene.
 *
 * World: +x forward, +y is RF's h<0 (traffic right = our left), +z up.
 * Filament is the emitter; the reflector is a prolate ellipsoid with the filament at the
 * first focus and the shield at the second focus.  The main lens is the exact hyperbola
 * (n-1)f, k=-n^2 so the shield plane is imaged to infinity.
 */
RF.Solvers.register({
  id: 'proj-halogen', name: 'Halogen projector low beam', version: '0.5',
  modes: ['paint'],
  settings: [
    { key: 'f', label: 'Main lens focal length (mm)', type: 'number', min: 28, max: 55, step: 1, default: 40 },
    { key: 'L', label: 'Filament to shield distance (mm)', type: 'number', min: 58, max: 92, step: 1, default: 74 },
    { key: 'd0', label: 'Filament to bowl vertex (mm)', type: 'number', min: 8, max: 30, step: 0.5, default: 18 },
    { key: 'fan', label: 'Horizontal fan half-angle (deg)', type: 'number', min: 8, max: 28, step: 1, default: 25 },
    { key: 'vlow', label: 'Lowest beam edge (deg down)', type: 'number', min: 3, max: 6, step: 0.1, default: 4.5 },
    { key: 'vcutL', label: 'Cut-off, left side (deg up)', type: 'number', min: -0.2, max: 0.8, step: 0.05, default: 0.0 },
    { key: 'vcutR', label: 'Cut-off, right side (deg up)', type: 'number', min: -0.2, max: 0.8, step: 0.05, default: 0.35 },
    { key: 'shelfT', label: '1.5U shelf transmission', type: 'range', min: 0, max: 1, step: 0.01, default: 0.10 },
    { key: 'band2T', label: '2U patch transmission', type: 'range', min: 0, max: 1, step: 0.01, default: 0.06 },
    { key: 'band4T', label: '4U patch transmission', type: 'range', min: 0, max: 1, step: 0.01, default: 0.07 },
    { key: 'coreR', label: 'Core disc radius fraction', type: 'range', min: 0, max: 0.9, step: 0.05, default: 0.6 },
    { key: 'coreC', label: 'Core disc power (x spreader)', type: 'range', min: -0.9, max: 0.9, step: 0.05, default: 0 },
  ],

  solve(input, settings) {
    const U = RF.U, V = RF.V;
    const s = Object.assign({ f: 40, L: 74, d0: 18, fan: 25, vlow: 4.5, vcutL: 0.0, vcutR: 0.35,
      shelfT: 0.10, band2T: 0.06, band4T: 0.07, coreR: 0.6, coreC: 0 }, settings || {});
    const S = input.source.pos, src = input.source;
    const env = input.envelope;
    const xmin = env.center[0] - env.half[0], xmax = env.center[0] + env.half[0];
    const Renv = Math.min(env.half[1], env.half[2]);
    const back = S[0] - xmin, depth = xmax - xmin;
    const n = 1.49;

    // Adapt the two main lengths to the housing: small housings get a shorter system.
    const sc = Math.max(0, Math.min(1, (depth - 165) / (240 - 165)));
    const f = Math.max(30, Math.min(s.f, s.f * (0.90 + 0.10 * sc)));
    const L = Math.max(60, Math.min(s.L, s.L * (0.945 + 0.055 * sc)));
    const d0 = Math.max(6, Math.min(s.d0, back - 2.5));

    // Ellipsoid bowl: first focus at the filament (x=0), vertex at -d0, second focus at +L.
    const e = L / (L + 2 * d0), R = L * (1 - e * e) / (2 * e), k = -e * e;
    const aR = R / Math.sqrt(1 + k);
    const r1 = Math.min(0.98 * aR, Renv - 1.5);
    const zr = (R - Math.sqrt(Math.max(0, R * R - (1 + k) * r1 * r1))) / (1 + k);
    const xrim = -d0 + zr;
    const bowl = { type: 'rev', id: 'bowl', O: [S[0], 0, 0], W: [1, 0, 0], ref: [0, 1, 0],
      seg: { kind: 'conic', zv: -d0, R, k, r0: 0, r1 }, front: -1,
      optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity } };

    // Shield at the second focus; a source image of about 4.5 deg half-height fills it.
    const rSpot = f * Math.tan((s.vlow + 0.3) * Math.PI / 180);
    const slope = r1 / (L - xrim);                         // cone slope at the rim
    const D = rSpot * (L - xrim) / r1;
    const xsh = L + D, xL = xsh + f;
    const rBeam = (xL - L) * slope + 2;
    const rL = Math.min(Renv - 1.5, Math.max(rBeam, 12));

    const Rf = (n - 1) * f, kf = -n * n;
    let sagF = 0;
    for (let i = 0; i <= 40; i++) sagF = Math.max(sagF, RF.Geo.conicSag(Rf, kf, rL * i / 40));
    const t = sagF + 1.5;
    const lens = { type: 'lens', id: 'lens', O: [xL, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], r: rL,
      front: { z: 0, R: Rf, k: kf }, back: { z: t }, ior: n, fresnelT: 0.99 };

    // Cylindrical spreader after the main lens.  Its surface slope at the rim is fixed by
    // the requested fan angle; the radius is whatever fits, so a small housing gets a
    // steeper but equally wide cylinder.
    const tanF = Math.tan(s.fan * Math.PI / 180);
    const inside = Math.max(0, Renv - 1.5);
    let rCyl = Math.min(inside, rL + 1.2);
    const cOf = (r) => (tanF / (n - 1)) / r;              // rim slope -> fan half-angle
    let cCyl = cOf(rCyl);
    // Optional central low-power disc in front of the spreader: the centre keeps a narrow,
    // bright fan (1.5D 2R) while the outer zone still reaches the wide points.
    let core = null, coreSag = 0;
    if (s.coreC) {
      const rCore = Math.min(rCyl - 1, Math.max(4, (s.coreR || 0.6) * rCyl));
      const cCore = s.coreC * cCyl, sag = Math.abs(cCore) * rCore * rCore / 2;
      coreSag = 2.0 + sag;
      const xc = xL + t + 2.6;
      core = { type: 'lens', id: 'core', O: [xc, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], r: rCore,
        front: { z: 0 }, back: { z: 2.0, curv: [cCore, 0, 0] }, ior: n, fresnelT: 0.99 };
    }
    const La = xL + t + (core ? coreSag + 3.2 : 1.0);
    const thick = Math.abs(cCyl) * rCyl * rCyl;          // 2*sag at the rim
    let cylT = 2.0;
    if (La + 2.0 + thick > xmax - 0.6) {                 // no room for a thick spreader
      const fit = Math.max(4, 2 * (n - 1) * (xmax - 0.6 - La - 2.0) / Math.max(1e-9, tanF));
      rCyl = Math.min(rCyl, fit);
      cCyl = cOf(rCyl); cylT = 2.0;
    } else cylT = 2.0 + thick / 2;                        // thick meniscus, better fan fill
    const cyl = { type: 'lens', id: 'spread', O: [La, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], r: rCyl,
      front: { z: 0 }, back: { z: cylT, curv: [cCyl, 0, 0] }, ior: n, fresnelT: 0.99 };

    // Cut-off shield and the upper patches (a low-cost way to fill 2U/4U wide points).
    const zOf = (v) => -f * Math.tan(v * Math.PI / 180);
    const YS = Math.min(Renv - 1, rL * xsh / xL + 3), ZMAX = Math.min(Renv - 1, rL * xsh / xL + 3);
    const surf = [bowl, cyl, lens];
    if (core) surf.push(core);
    const band = (id, y0, y1, zlo, zhi, optics) => ({ type: 'plane', id, P: [xsh, 0, 0], n: [1, 0, 0],
      clip: { kind: 'poly', pts3: [[xsh, y0, zlo], [xsh, y1, zlo], [xsh, y1, zhi], [xsh, y0, zhi]] }, optics });
    const ABS = { interaction: 'absorb' };
    const zcutL = zOf(s.vcutL), zcutR = zOf(s.vcutR), zlow = zOf(-s.vlow);
    surf.push(band('blkLow', -YS, YS, zlow, ZMAX, ABS));
    if (Math.abs(zcutL - zcutR) > 1e-9) surf.push(band('blkLstep', 0, YS, zcutR, zcutL, ABS));
    const fl = [[1.45, 1.65, s.shelfT, 'both'], [1.85, 2.35, s.band2T, 'both'], [3.35, 4.55, s.band4T, 'both']]
      .sort((a, b) => a[0] - b[0]);
    let vcur = Math.max(s.vcutL, s.vcutR), bi = 0;
    for (const [v0, v1, T, side] of fl) {
      const a = Math.max(v0, vcur);
      if (v1 <= a) { vcur = Math.max(vcur, v1); continue; }
      if (a - vcur > 1e-6) surf.push(band('blk' + (bi++), -YS, YS, zOf(a), zOf(vcur), ABS));
      const op = { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: Math.max(0, Math.min(1, T)) };
      if (side === 'both') surf.push(band('filt' + (bi++), -YS, YS, zOf(v1), zOf(a), op));
      vcur = Math.max(vcur, v1);
    }
    if (vcur < 88) surf.push(band('blkTop', -YS, YS, -ZMAX, zOf(vcur), ABS));

    return { surfaces: surf, intent: [], notes: 'bowl + focus shield + aspheric lens + cylindrical spreader',
      needs: { bounces: 9 } };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
