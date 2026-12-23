/* Flux headlamp bench: glm52-proj12-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-proj12-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — halogen projector low-beam (v0.1: bowl + shield + lens, no spread yet).
   Classic projector module: ellipsoid reflector bowl images filament to a shield at
   the lens front focal plane; aspheric lens collimates; shield edge = cut-off. */
RF.Solvers.register({
  id: 'proj-hl', name: 'Halogen projector low beam', version: '0.3', modes: ['paint'],
  settings: [
    { key: 'lensF', label: 'Lens focal length f (mm)', type: 'number', min: 20, max: 120, step: 1, default: 50 },
    { key: 'lensR', label: 'Lens aperture radius (mm)', type: 'number', min: 10, max: 70, step: 1, default: 38 },
    { key: 'lensX', label: 'Lens front vertex x (mm)', type: 'number', min: 60, max: 250, step: 1, default: 175 },
    { key: 'bowlR1', label: 'Bowl outer radius (mm)', type: 'number', min: 10, max: 60, step: 1, default: 55 },
    { key: 'ior', label: 'Lens index', type: 'number', min: 1.3, max: 2.0, step: 0.01, default: 1.49 },
  ],
  solve(input, s, tools) {
    const V = RF.V, G = RF.Geo;
    const src = input.source;
    const env = input.envelope;
    const refl = input.limits.reflectivity;
    const n = s.ior;
    // --- envelope: cylinder along +x (axis 0). back wall at env.center[0]-env.half[0]; lens near front.
    const ax = env.axis === undefined ? (env.shape === 'cylinder' ? 0 : 2) : env.axis;
    if (ax !== 0) throw new Error('proj-hl: envelope axis must be 0 (cylinder along +x); got ' + ax);
    const xBack = env.center[0] - env.half[0];
    const xFront = env.center[0] + env.half[0];
    const envR = Math.min(env.half[1], env.half[2]);   // cylinder cross-section radius
    // --- source: filament along +x at src.pos. (side-mount not handled in v0.1.)
    const S = src.pos.slice();
    // --- lens: front vertex at s.lensX, focal length f, hyperbolic face toward source.
    // Adapt defaults to envelope: lens must fit inside, shield must fit inside.
    const L = Math.min(s.lensX, xFront - 5), f = s.lensF;
    // Lens sag grows with rLens; ensure back of lens fits inside envelope.
    let rLens = Math.min(s.lensR, envR - 1);
    let _sag = G.conicSag((n - 1) * f, -n * n, rLens);
    while (rLens > 10 && L + _sag + 3 > xFront - 1) { rLens -= 1; _sag = G.conicSag((n - 1) * f, -n * n, rLens); }
    const R = (n - 1) * f, k = -n * n;
    // front face sag at r=rLens (hyperbola, defined for all r since k<-1)
    const sag = G.conicSag(R, k, rLens);
    const backZ = sag + 3;   // edge thickness ~3mm
    const lens = { type: 'lens', id: 'lens', O: [L, 0, 0], W: [1, 0, 0], r: rLens,
      front: { z: 0, R, k }, back: { z: backZ }, ior: n, fresnelT: 0.96 };
    // --- shield at front focal plane F2 = L - f. Horizontal edge at z_edge = f*tan(0.4deg) (above axis),
    //     blocks z < z_edge (the side toward the filament center). A plane with a polygon clip.
    const F2 = L - f;
    // Lens is thick (sag ~20mm); effective focal length > f. Calibrated slope ~0.75 deg/mm
    // (measured: point at z=1mm in focal plane -> v=-0.75deg). So z_edge = 0.4/0.75 = 0.533mm.
    const zEdge = 0.533;   // shield edge height for cut-off at v=-0.4 deg
    // Solid shield with targeted slots for up-light minimums.
    // Lens inverts z+ -> v-, so z<0 maps to v>0 (up-light). Slope ~0.75 deg/mm.
    // For each slot, create 4 convex pieces around the gap. Overlap is fine (absorbing).
    const shW = Math.min(38, envR * 0.7);  // shield half-width, fit inside circular envelope
    const shZlo = -shW;
    // Slots: [y1, y2, z1, z2] (z1<z2<zEdge). Light at y in [y1,y2], z in [z1,z2] passes.
    // Right slots only (left max constraints too tight). Left up-light from facet blur.
    const slots = [
      [1.3, 4, -0.60, -0.54],  // R: h=1-3°, v=0.72-0.80° (0.5U 1R-3R min 500, max 2700)
      [1.3, 4, -2.08, -1.92],  // R: h=1-3°, v=2.56-2.88° (1.5U 1R-3R min 200)
      [9, 12, -6.0, -4.6],     // R: h=6.8-9°, v=6.13-8.0° (4U 8R min 64)
      [-6.5, -4.5, -3.06, -2.94], // L: h=-3.4 to -4.9°, v=3.92-4.08° (2U 4L min 135, 4U 8L min 64)
      [-11.5, -9.5, -0.20, 0.10], // L: h=-7.1 to -8.6°, v=-0.13 to 0.13° (H 8L min 64)
    ];
    // Build shield: full rect minus slots. For each slot, 4 convex pieces around it.
    // Start with full rect, then for each slot add pieces that avoid the slot area.
    const shieldParts = [];
    // Full rectangle split at slot y-boundaries to handle overlapping y ranges:
    // Collect all unique y boundaries from slots and shW.
    const yBounds = [-shW];
    for (const s of slots) { yBounds.push(s[0], s[1]); }
    yBounds.push(shW);
    yBounds.sort((a, b) => a - b);
    // For each y strip [yb[i], yb[i+1]], find slots that overlap, build z pieces.
    for (let i = 0; i < yBounds.length - 1; i++) {
      const ya = yBounds[i], yb = yBounds[i + 1];
      if (yb - ya < 0.01) continue;  // skip tiny strips
      // Find z openings in this y strip
      const opens = [];
      for (const [y1, y2, z1, z2] of slots) {
        if (y1 <= ya && yb <= y2) opens.push([z1, z2]);
      }
      opens.sort((a, b) => a[0] - b[0]);
      // Build z pieces: cover [shZlo, zEdge] minus opens
      let zCursor = shZlo;
      for (const [z1, z2] of opens) {
        if (z1 > zCursor) shieldParts.push([ya, zCursor, yb, z1]);
        zCursor = Math.max(zCursor, z2);
      }
      if (zEdge > zCursor) shieldParts.push([ya, zCursor, yb, zEdge]);
    }
    const shields = shieldParts.map(([ya, za, yb, zb], i) => ({
      type: 'plane', id: 'sh' + i, P: [F2, 0, 0], n: [1, 0, 0],
      clip: { kind: 'poly', pts3: [[F2, ya, za], [F2, yb, za], [F2, yb, zb], [F2, ya, zb]] },
      optics: { interaction: 'absorb' }
    }));
    // --- ellipsoid bowl: foci S (filament) and F2=(F2,0,0). center c=d/2, a=d/2, b=sqrt(a^2-c^2) where c=d/2... wait.
    //   Ellipse foci at x=0 and x=F2. center at F2/2. semi-major a = F2/2... no: 2a = dist between foci + ... 
    //   Foci distance 2c = F2. a = (r1 + r2)/2 where r1,r2 are distances from foci. For a point on ellipse, r1+r2=2a.
    //   Here 2c = F2 (distance between foci). a >= c. We pick a (controls bowl size). b = sqrt(a^2 - c^2), c_ell = F2/2.
    //   Use a = (F2 - xBack)/2 + something so the back vertex (x = center - a) is near/behind the filament, inside the housing.
    //   Bowl back vertex at x_bv = F2/2 - a. Want x_bv near xBack (just inside back wall, behind filament at 0... filament at 0,
    //   back wall at xBack<0). So a = F2/2 - xBack + margin. Then b = sqrt(a^2 - (F2/2)^2).
    const cEll = F2 / 2;
    const aEll = cEll - xBack - 1;   // back vertex 1mm inside back wall
    const bEll = Math.sqrt(Math.max(1, aEll * aEll - cEll * cEll));
    const Rb = bEll * bEll / aEll, kb = -(cEll / aEll) * (cEll / aEll);
    // bowl zone: r from r0 (near axis, behind filament — but filament is at 0, keep r0 small) to r1 (rim).
    //   The bowl is a zone of the ellipsoid. Vertex at x_bv = cEll - aEll (on axis, behind filament).
    //   We want the zone that faces the filament: r from ~ (filament clearance) to r1.
    //   r1 = min(bowlR1, bEll, envR-1). r0 = small (the bowl wraps around the filament).
    const xBv = cEll - aEll;
    // sag of ellipsoid at radius r: z_sag (here x-sag) = aEll - aEll*sqrt(1 - (r/bEll)^2) from vertex? For ellipsoid
    //   x^2/a^2 + r^2/b^2 = 1 about center cEll: x = cEll - a*sqrt(1 - r^2/b^2) (near side). At r=0, x=cEll-a=xBv. At r=b, x=cEll.
    //   So the bowl zone r in [r0, r1] sits at x in [xBv + sag(r0), xBv + sag(r1)].
    const r0 = Math.max(src.radius + 1, 6);   // clear the filament
    const r1 = Math.min(s.bowlR1, bEll - 0.5, envR - 1);
    const bowl = { type: 'rev', id: 'bowl', O: [0, 0, 0], W: [1, 0, 0],
      seg: { kind: 'conic', zv: xBv, R: Rb, k: kb, r0, r1 }, front: -1,
      optics: { interaction: 'reflect', reflectivity: refl } };
    // --- spread facets: flat ellipsoid facets that image filament to spread points in the
    //     focal plane. Lens slope ~0.75 deg/mm, inverts y+->h-, z+->v-.
    //     Each facet: S0=filament, Z=focal-plane point, P=on the facet surface.
    //     Use facetQuadric to get the plane, then clip to a rectangle.
    const slope = 0.75;  // deg/mm (calibrated)
    const hToY = (h) => h / slope;    // h+ -> y+ (lens does NOT invert y)
    const vToZ = (v) => -v / slope;   // v+ -> z- (lens inverts z)
    // spread targets: [name, h, v, rFacet (radial pos), phiFacet (azimuth)]
    // Left spread (h<0) facets at y>0 (catch light going +y, reflect to y>0)
    // Source halfAngle 60deg: facets must be within atan(r/x) < 60 from axis.
    // At x=15, r_max = 15*tan(55) = 21.4. At x=10, r_max=14.3.
    // spread targets: [name, h, v, rFacet, phiFacet]
    // Aim slightly below target v to compensate for shield blocking the blurred image bottom.
    // z_aim must be well above z_edge=0.533 so the blurred image passes the shield.
    const spreadTargets = [
      // [name, h, v, rFacet, phiFacet, xFacet, flat, halfW, halfH]
      ['sp15L', -15, -2.5, 18, 180, 25, false, 16, 12],
      ['sp15R', 15, -2.5, 18, 0, 25, false, 16, 12],
      ['sp12L', -12, -2.5, 16, 180, 25, false, 16, 12],
      ['sp12R', 12, -2.5, 16, 0, 25, false, 16, 12],
      ['sp20L', -20, -4.0, 20, 180, 20, false, 20, 14],
      ['sp20R', 20, -4.0, 20, 0, 20, false, 20, 14],
      ['sp20L2', -20, -4.0, 24, 180, 20, false, 20, 14],
      ['sp20R2', 20, -4.0, 24, 0, 20, false, 20, 14],
    ];
    const spreadFacets = [];
    for (const [id, h, v, rF, phiDeg, xFacet, useFlat, hwOv, hhOv] of spreadTargets) {
      const yAim = hToY(h), zAim = vToZ(v);
      const Z = [F2, yAim, zAim];   // aim point in focal plane
      const phi = phiDeg * Math.PI / 180;
      const P = [xFacet, rF * Math.cos(phi), rF * Math.sin(phi)];  // facet center
      // check envelope
      if (!G.envInside(env, P, 1e-9)) continue;
      if (V.dist(P, S) < (src.radius + 2)) continue;
      const fq = G.facetQuadric(P, S, Z, null);  // flat facet quadric (for normal/frame)
      const { ex, ey } = RF.Solver.facetFrame(fq, null);
      const isFlat = useFlat;
      const halfW = hwOv || (isFlat ? 20 : 16), halfH = hhOv || (isFlat ? 16 : 12);
      // Curved facet: di so image I = P + di*unit(Z-P) is at Z (focal plane)
      const di = isFlat ? null : V.dist(P, Z);
      const cq = isFlat ? fq : G.facetQuadric(P, S, Z, di);
      // corner dirs from source through flat facet corners
      const corners = [[-halfW, -halfH], [halfW, -halfH], [halfW, halfH], [-halfW, halfH]];
      const flatCorners = corners.map(([x, y]) =>
        [P[0] + ex[0] * x + ey[0] * y, P[1] + ex[1] * x + ey[1] * y, P[2] + ex[2] * x + ey[2] * y]);
      const cornerDirs = flatCorners.map((fc) => V.norm(V.sub(fc, S)));
      const pts3 = isFlat ? flatCorners : cornerDirs.map((d, ci) => {
        const roots = G.quadricRay(cq.A, cq.b, P, S, d).filter((t) => t > 0);
        if (!roots.length) return null;
        const want = V.dist(S, flatCorners[ci]);
        const t = roots.reduce((m, x) => (Math.abs(x - want) < Math.abs(m - want) ? x : m), Infinity);
        return V.madd(S, d, t);
      });
      if (pts3.some((p) => !p)) continue;
      if (!pts3.every((p) => G.envInside(env, p, 1e-9))) continue;
      spreadFacets.push({ type: 'facet', id, P, S0: S.slice(), Z, flat: isFlat, di: di || undefined,
        clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl } });
    }
    const surfaces = [bowl].concat(shields).concat([lens]).concat(spreadFacets);
    return { surfaces, needs: { bounces: 4 }, notes: ['v0.3 bowl+' + shields.length + 'shield+lens+' + spreadFacets.length + 'spread; f=' + f + ' L=' + L + ' r1=' + r1.toFixed(1) + ' slots=' + slots.length] };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
