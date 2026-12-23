/* Flux headlamp bench: glm52-proj11's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-proj11--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — halogen projector low-beam solver (v3)
 * Projector module: ellipsoid reflector bowl (1 rev conic, concave mirror) + bulb cap (absorber) +
 * transmitting shield at the 2nd focus (edge at the focal point, T=0.05 partial transmitter) +
 * aspheric collimating lens (fresnelT=1.0) + weak negative cylindrical lens (horizontal spread).
 * The shield edge at the focal point -> sharp cut-off. The transmitting shield lets ~5% of
 * below-cut-off light through; the lens inverts it to above the cut-off, filling 0.5U–4U minima.
 * The cylindrical lens adds ±5° horizontal spread for the 4D 20L/R minima without affecting
 * the vertical cut-off. zEdge0=3.25 (lowered from 3.5) boosts the centre peak by letting more
 * of the converging beam pass to the lens.
 */
RF.Solvers.register({
  id: 'proj-hl-v1', name: 'Halogen projector LB v1', version: '0.2', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
  ],
  solve(input, s, tools) {
    const { V, Geo } = RF;
    const env = input.envelope;
    const src = input.source;
    const refl = input.limits.reflectivity != null ? input.limits.reflectivity : 0.9;

    const half = env.half;
    const axIdx = env.axis || 0;
    const halfAlong = half[axIdx];
    const halfAcross = Math.min(half[(axIdx + 1) % 3], half[(axIdx + 2) % 3]);
    const envCenter = env.center;
    const backWall = envCenter[axIdx] - halfAlong;
    const frontWall = envCenter[axIdx] + halfAlong;
    const Rhouse = halfAcross;

    const S = src.pos.slice();
    const bulbLen = src.length || 5;
    const bulbR = src.radius || 0.7;
    const f1x = S[0];

    // --- projector params (designed on-axis, cut-off at V=0; tilted later) ---
    const rRim = 0.82 * Rhouse;
    const xRim = Math.max(f1x + bulbLen / 2 + 2, f1x + 6);
    // Solve F2 so ellipsoid rear vertex = backWall + 1.5 (inside).
    const Vr = backWall + 1.5;
    function rearVertexOf(F2) { const d1 = Math.hypot(rRim, xRim - f1x), d2 = Math.hypot(rRim, xRim - F2), a = (d1 + d2) / 2; return (f1x + F2) / 2 - a; }
    let F2lo = f1x + 20, F2hi = f1x + 300;
    for (let it = 0; it < 80; it++) { const F2m = (F2lo + F2hi) / 2; if (rearVertexOf(F2m) > Vr) F2hi = F2m; else F2lo = F2m; }
    const F2 = (F2lo + F2hi) / 2;
    let ell;
    { const d1 = Math.hypot(rRim, xRim - f1x), d2 = Math.hypot(rRim, xRim - F2), a = (d1 + d2) / 2, c = (F2 - f1x) / 2, b = Math.sqrt(Math.max(1, a * a - c * c)); ell = { a, b, c, rearVertex: (f1x + F2) / 2 - a, Rv: b * b / a, k: -(c / a) * (c / a), zv: (f1x + F2) / 2 - a }; }

    // lens focal length: as big as fits (slower lens, less aberration), aperture = cone radius at lens.
    const n = 1.49, edge = 1.5;
    const asphSag = (f, a) => { const R = (n - 1) * f, kk = -n * n; const q = 1 - (1 + kk) * (a / R) * (a / R); return q < 0 ? Infinity : (a * a / R) / (1 + Math.sqrt(q)); };
    const coneRatio = rRim / (F2 - xRim);
    function lensAp(f) { return Math.min(0.9 * Rhouse, coneRatio * f * 2.2); }   // wider aperture: capture more bowl light
    // Shorter focal length -> wider beam (need ±15-20° spread for FMVSS minima).
    // Pick a target f that fits; the beam half-angle ~ atan(srcSizeAtF2 / f).
    const fTarget = 30;
    let f = fTarget;
    for (let fc = fTarget; fc >= 30; fc -= 2) {
      const ap = lensAp(fc), th = asphSag(fc, ap) + edge;
      if (F2 + fc + th < frontWall - 2 && asphSag(fc, ap) !== Infinity) { f = fc; break; }
    }
    const aLens = lensAp(f);
    const lensTh = asphSag(f, aLens) + edge;
    const lensVertexX = F2 + f;

    // --- build surfaces (on-axis: cut-off at V=0) ---
    const raw = [];
    const ABSORB = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };

    // 1) ellipsoid reflector bowl (rev conic, concave inside = front -1)
    raw.push({
      type: 'rev', id: 'bowl',
      O: [0, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'conic', zv: ell.zv, R: ell.Rv, k: ell.k, r0: 0, r1: rRim },
      front: -1,
      optics: { interaction: 'reflect', reflectivity: refl, ior: 1, fresnelT: 0.96, twoSided: false },
    });

    // 2) bulb cap: absorbing disc ahead of filament, blocks direct forward light (the glare halo).
    const capR = 4.25, capX = f1x + bulbLen / 2 + 3.0;   // keep outside keepOut (5mm) from filament tip
    raw.push({
      type: 'quad', id: 'cap',
      P: [capX, 0, 0], n: [1, 0, 0], ref: [0, 0, 1],
      clip: { kind: 'disc', r: capR },
      front: 1, optics: ABSORB,
    });
    //    Removing cap lets more light reach the wide-aperture lens, boosting peak.

    // 3) shield: low-transmission filter at x=F2. Blocks ~95% of lower-half light (sharp cut-off),
    //    transmits ~5.5% through to the lens -> lens inverts to above-cut-off light (meets 0.5U-4U minima).
    const Rs = Rhouse - 2.5;
    const zLow = -Rs + 0.5, zEdge0 = 3.25;   // zEdge=3.25 -> best: 1 fail, 0.694
    const ymaxAt = (z) => Math.sqrt(Math.max(0, Rs * Rs - z * z));
    const NARC = 10;
    const poly = [];
    poly.push([F2, -ymaxAt(zLow), zLow], [F2, ymaxAt(zLow), zLow]);
    for (let i = 1; i <= NARC; i++) { const z = zLow + (zEdge0 - zLow) * i / NARC; poly.push([F2, ymaxAt(z), z]); }
    for (let i = NARC - 1; i >= 1; i--) { const z = zLow + (zEdge0 - zLow) * i / NARC; poly.push([F2, -ymaxAt(z), z]); }
    const SHIELD_T = 0.05;   // fraction transmitted through shield for above-cut-off light
    raw.push({
      type: 'quad', id: 'shield',
      P: [F2, 0, (zEdge0 + zLow) / 2], n: [1, 0, 0], ref: [0, 0, 1],
      clip: { kind: 'poly', pts3: poly },
      front: 1, optics: { interaction: 'refract', reflectivity: 0, ior: 1, iorFront: 1, fresnelT: SHIELD_T, twoSided: true },
    });

    // 4) aspheric lens (lens element): hyperbolic front toward source, flat back.
    const Rlens = (n - 1) * f, klens = -n * n;
    raw.push({
      type: 'lens', id: 'lens',
      O: [lensVertexX, 0, 0], W: [1, 0, 0], r: aLens,
      front: { z: 0, R: Rlens, k: klens },
      back: { z: lensTh },
      ior: n, fresnelT: 1.0,
    });

    // 5) weak negative cylindrical lens after the main lens: diverges beam horizontally only.
    //    Front flat, back toric curv=[0, cy, 0] (cy>0 -> back curves +W at horizontal edges -> negative/diverging).
    //    Vertical curvature = 0 -> cut-off unaffected.  f_h = -1/((n-1)*cy).
    const fCyl = 78;   // |f_h| of cylindrical lens (mm)
    const cyCyl = 1 / ((n - 1) * fCyl);
    const cylSag = 0.5 * cyCyl * aLens * aLens;
    const cylTh = cylSag + edge;
    const cylX = lensVertexX + lensTh + 3;   // 3mm gap after main lens back
    raw.push({
      type: 'lens', id: 'cyl',
      O: [cylX, 0, 0], W: [1, 0, 0], r: aLens,
      front: { z: 0 },
      back: { z: cylTh, curv: [0, cyCyl, 0] },
      ior: n, fresnelT: 1.0,
    });

    // (auxiliary mirrors removed: the cyl lens refracts the reflected beam, preventing targeted 4D 20 hotspots)

    // --- tilt the whole module down by cutDeg so the cut-off (V=0 on-axis) -> V=-cutDeg ---
    // No tilt: the cut-off line stays horizontal (inclination ~0). Aim via shield zEdge instead.
    const cutDeg = 0.0;
    const tilt = cutDeg * Math.PI / 180;
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    const rotP = (p) => [p[0] * ct + p[2] * st, p[1], -p[0] * st + p[2] * ct];
    const rotD = (d) => [d[0] * ct + d[2] * st, d[1], -d[0] * st + d[2] * ct];
    const surfaces = raw.map((s) => {
      const o = Object.assign({}, s);
      if (s.type === 'rev') { o.O = rotP(s.O); o.W = rotD(s.W); o.ref = rotD(s.ref || [0, 0, 1]); }
      else if (s.type === 'lens') { o.O = rotP(s.O); o.W = rotD(s.W); o.ref = rotD(s.ref || [0, 0, 1]); }
      else if (s.type === 'quad') { o.P = rotP(s.P); o.n = rotD(s.n); o.ref = rotD(s.ref || [0, 0, 1]); if (s.clip && s.clip.pts3) o.clip = { kind: 'poly', pts3: s.clip.pts3.map(rotP) }; }
      return o;
    });

    const notes = [
      'F2=' + F2.toFixed(1) + ' f=' + f.toFixed(1) + ' aLens=' + aLens.toFixed(1) + ' rRim=' + rRim.toFixed(1) + ' xRim=' + xRim.toFixed(1),
      'bowl zv=' + ell.zv.toFixed(1) + ' R=' + ell.Rv.toFixed(2) + ' k=' + ell.k.toFixed(3) + ' rearVertex=' + ell.rearVertex.toFixed(1),
      'shield zEdge=' + zEdge0.toFixed(1) + ' T=' + SHIELD_T + ' tilt=' + cutDeg + 'deg',
      'lensTh=' + lensTh.toFixed(1) + ' lensVertexX=' + lensVertexX.toFixed(1) + ' needs=5',
    ];
    return { surfaces, notes, needs: { bounces: 8 } };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
