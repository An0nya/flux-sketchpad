/* Flux headlamp bench: glm52-proj-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-proj-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — halogen projector low-beam solver for Flux (FMVSS 108 LB2V).
 *
 * Architecture: ellipsoidal reflector bowl (images filament F1 -> F2) + cut-off shield
 * (absorbing half-disc at F2) + aspheric projector lens (collimates from F2) + fluted
 * cylindrical spread lens (spreads H, keeps the V cut-off sharp). The axial halogen
 * filament images to a small transverse spot at F2, so the beam is naturally narrow in H;
 * the fluted lens (flat centre for the hot spot, curved edges for the spread) widens it.
 *
 * One reflecting surface (the bowl). Lens, shield and fluted lens are refracting/absorbing
 * parts (free of the facet budget). Deterministic. Reads input.spec/source/envelope/limits.
 */
'use strict';
(function (root) {
  const RF = root.RF;
  const V = RF.V;
  const D2R = Math.PI / 180;

  const N_GLASS = 1.49;

  // ---- geometry helpers ----
  // ellipsoid conic params for foci F1, F2 on the beam axis, vertex at xV (back wall).
  // returns {R, k, zv, rRim} for a rev conic about the beam axis (W = beam), opening forward.
  function bowlParams(F1, F2, beam, back, envR) {
    const D = V.dot(V.sub(F2, F1), beam);          // F1->F2 distance along beam
    const c = D / 2;
    const center = V.add(F1, V.mul(beam, D / 2));
    const vertex = V.add(center, V.mul(beam, V.dot(V.sub(back, center), beam))); // project back wall onto axis
    const a = V.dist(center, vertex);              // semi-major (vertex to centre)
    const b = Math.sqrt(Math.max(1, a * a - c * c));
    const R = a - c * c / a;
    const k = -(c / a) * (c / a);
    const zv = V.dot(V.sub(vertex, F1), beam);     // vertex offset along beam from F1 (rev frame origin at F1)
    const rRim = Math.min(b, envR) * 0.985;
    return { R, k, zv, rRim, a, b, c };
  }

  RF.Solvers.register({
    id: 'proj-hl', name: 'Halogen projector low beam', version: '0.2',
    modes: ['paint'],
    settings: [
      { key: 'f2Dist', label: 'F2 distance (mm)', type: 'number', min: 20, step: 1, default: 80 },
      { key: 'fLens', label: 'Lens focal length (mm)', type: 'number', min: 15, step: 1, default: 40 },
      { key: 'cutV', label: 'Cut-off V (deg)', type: 'number', min: -1.5, max: 1.0, step: 0.05, default: -0.5 },
      { key: 'cylEdgeF', label: 'Cyl edge focal (mm)', type: 'number', min: 50, step: 5, default: 250 },
      { key: 'cylFlatR', label: 'Flat-centre radius (mm)', type: 'number', min: 0, step: 1, default: 25 },
      { key: 'shieldT', label: 'Shield transmission', type: 'number', min: 0, max: 0.5, step: 0.01, default: 0 },
    ],
    solve(input, settings, tools) {
      const lim = input.limits;
      const refl = (lim && lim.reflectivity != null) ? lim.reflectivity : 0.9;
      const src = input.source;
      const env = input.envelope;
      const F1 = src.pos.slice();
      // beam axis = housing axis (cylinder axis). env.axis is 0/1/2; beam = +that axis.
      const ax = env.axis || 0;
      const beam = [0, 0, 0]; beam[ax] = 1;
      // housing extents along beam and radial
      const half = env.half.slice();
      const along = half[ax];                         // half-depth along beam
      const center = env.center.slice();
      const front = center[ax] + along;               // front wall x (along beam)
      const back = center[ax] - along;                // back wall x
      const envR = Math.min(half[(ax + 1) % 3], half[(ax + 2) % 3]); // cylinder radius
      const f1Ax = F1[ax];                            // F1 coordinate along beam axis

      // settings
      const f2Dist = settings.f2Dist || 80;
      const fLens = settings.fLens || 40;
      const cutV = settings.cutV != null ? settings.cutV : -0.4;
      const cylEdgeF = settings.cylEdgeF || 250;
      const cylFlatR = settings.cylFlatR != null ? settings.cylFlatR : 25;
      const shieldT = settings.shieldT != null ? settings.shieldT : 0;

      const F2 = V.add(F1, V.mul(beam, f2Dist));
      const bp = bowlParams(F1, F2, beam, V.add(F1, V.mul(beam, back - f1Ax)), envR);
      // rev frame: origin at F1, W = beam. zv = vertex offset along beam from F1.
      const bowl = { type: 'rev', id: 'bowl', O: F1.slice(), W: beam.slice(), ref: [0, 0, 1],
        seg: { kind: 'conic', zv: bp.zv, R: bp.R, k: bp.k, r0: 0, r1: bp.rRim }, front: -1,
        optics: { interaction: 'reflect', reflectivity: refl } };

      // asphere lens
      const aLens = envR * 0.97;
      const Rl = (N_GLASS - 1) * fLens, kl = -N_GLASS * N_GLASS;
      const sLens = RF.Geo.conicSag(Rl, kl, aLens);
      const lensEdgeThick = 1.5;
      const lensVertexX = f2Dist + fLens;             // along beam from F1
      const lensExitX = lensVertexX + sLens + lensEdgeThick;
      const lensO = V.add(F1, V.mul(beam, lensVertexX));
      const lensExitO = V.add(F1, V.mul(beam, lensExitX));
      const lensFront = { type: 'rev', id: 'lensFront', O: lensO, W: beam.slice(), ref: [0, 0, 1],
        seg: { kind: 'conic', zv: 0, R: Rl, k: kl, r0: 0, r1: aLens }, front: 1,
        optics: { interaction: 'refract', reflectivity: refl, ior: N_GLASS, fresnelT: 0.96 } };
      const lensExit = { type: 'rev', id: 'lensExit', O: lensExitO, W: beam.slice(), ref: [0, 0, 1],
        seg: { kind: 'line', z0: 0, r0: 0, z1: 0, r1: aLens }, front: 1,
        optics: { interaction: 'refract', reflectivity: refl, ior: N_GLASS, fresnelT: 0.96 } };
      const lensEdge = { type: 'rev', id: 'lensEdge', O: V.add(F1, V.mul(beam, lensVertexX + sLens)), W: beam.slice(), ref: [0, 0, 1],
        seg: { kind: 'line', z0: 0, r0: aLens, z1: lensEdgeThick, r1: aLens }, front: 1,
        optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } };

      // shield: absorbing half-disc at F2+1mm, blocking z <= zCut (the lower half at F2 -> dark above horizon).
      // cut-off V = -atan(zCut/fLens) -> zCut = -fLens*tan(cutV). (cutV<0 -> zCut>0.)
      const zCut = -fLens * Math.tan(cutV * D2R);
      const sx = f2Dist + 1;
      const sO = V.add(F1, V.mul(beam, sx));
      // build half-disc pentagon in the plane perpendicular to beam, z (up) from zCut downward.
      // local: beam = +x, y = left, z = up. Pentagon points (y, z) on r=envR*0.97, z from zCut down.
      const sr = envR * 0.97;
      const sPts = [[sr, zCut], [sr * 0.707, zCut - sr * 0.707], [0, zCut - sr], [-sr * 0.707, zCut - sr * 0.707], [-sr, zCut]];
      // convert to world: point = sO + beam*sx... sx already in sO. y axis = perpendicular, z = up.
      const yAxis = (ax === 0) ? [0, 1, 0] : [1, 0, 0];
      const zAxis = (ax === 2) ? [0, 1, 0] : [0, 0, 1];
      const pts3 = sPts.map(([yy, zz]) => V.add(sO, V.add(V.mul(yAxis, yy), V.mul(zAxis, zz))));
      const shield = { type: 'plane', id: 'shield', P: V.add(sO, V.mul(zAxis, zCut - sr / 2)), n: V.neg(beam),
        clip: { kind: 'poly', pts3 }, optics: shieldT > 0
          ? { interaction: 'refract', reflectivity: 0, ior: 1, iorFront: 1, fresnelT: shieldT, twoSided: true }
          : { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } };

      // fluted cylindrical spread lens: flat centre strip (preserves hot spot) + curved edge
      // strips (diverge H for spread). Each strip is a disc∩strip polygon, P on axis, curv at axis.
      const cylX0 = lensExitX + 2;
      const cylThick = 8;
      const cylX1 = cylX0 + cylThick;
      const cylO0 = V.add(F1, V.mul(beam, cylX0));
      const cylO1 = V.add(F1, V.mul(beam, cylX1));
      const cxCyl = -1 / ((N_GLASS - 1) * cylEdgeF);   // edge curvature (diverging, negative)
      // disc∩strip: convex polygon = disc clipped to x in [x0,x1]. Returns [[x,y],...] CCW.
      function discStrip(r, x0, x1) {
        const pts = [];
        // arc points within the strip
        const N = 128;
        for (let i = 0; i <= N; i++) {
          const a = Math.PI * (0.5 - i / N);  // top to bottom, x = r*cos(a)
          const x = r * Math.cos(a), y = r * Math.sin(a);
          if (x >= x0 - 1e-9 && x <= x1 + 1e-9) pts.push([x, y, a]);
        }
        // bottom arc (continuing CCW)
        for (let i = 1; i < N; i++) {
          const a = -Math.PI * i / N;
          const x = r * Math.cos(a), y = r * Math.sin(a);
          if (x >= x0 - 1e-9 && x <= x1 + 1e-9) pts.push([x, y, a]);
        }
        // add chord points at x0 and x1
        for (const xc of [x1, x0]) {
          if (Math.abs(xc) < r - 1e-9) {
            const yh = Math.sqrt(r * r - xc * xc);
            pts.push([xc, yh, Math.atan2(yh, xc)]);
            pts.push([xc, -yh, Math.atan2(-yh, xc)]);
          }
        }
        pts.sort((p, q) => {
          const ap = Math.atan2(p[1], p[0]), aq = Math.atan2(q[1], q[0]);
          return ap - aq;
        });
        const out = [];
        for (const p of pts) { if (!out.length || Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 1e-6) out.push(p); }
        if (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-6) out.pop();
        return out.map((p) => [p[0], p[1]]);
      }
      const cylSurfs = [];
      const flatR = cylFlatR;
      const strips = flatR > 0
        ? [[-aLens, -flatR, 0], [-flatR, flatR, 1], [flatR, aLens, 0]]  // [y0, y1, isFlat]
        : [[-aLens, aLens, 0]];
      strips.forEach((s, i) => {
        const [y0, y1, isFlat] = s;
        const cxv = isFlat ? 0 : cxCyl;
        const local = discStrip(aLens, y0, y1);
        if (local.length < 3) return;
        const pts3 = local.map(([lx, ly]) => V.add(V.add(cylO0, V.mul(yAxis, lx)), V.mul(zAxis, ly)));
        cylSurfs.push({ type: 'quad', id: 'cylE' + i, P: cylO0.slice(), n: beam.slice(), ref: yAxis.slice(),
          clip: { kind: 'poly', pts3 }, curv: [cxv, 0, 0, 0], front: 1,
          optics: { interaction: 'refract', reflectivity: refl, ior: N_GLASS, fresnelT: 0.96 } });
      });
      // flat exit face (disc)
      cylSurfs.push({ type: 'quad', id: 'cylExit', P: cylO1, n: beam.slice(), ref: yAxis.slice(),
        clip: { kind: 'disc', r: aLens }, curv: [0, 0, 0, 0], front: 1,
        optics: { interaction: 'refract', reflectivity: refl, ior: N_GLASS, fresnelT: 0.96 } });

      const surfaces = [bowl, lensFront, lensExit, lensEdge, shield].concat(cylSurfs);
      return { surfaces, needs: { bounces: 5 }, notes: ['projector: bowl+F2+' + f2Dist + 'mm, lens f' + fLens + ', cylF' + cylEdgeF + ' flatR' + cylFlatR + ' cutV' + cutV] };
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
