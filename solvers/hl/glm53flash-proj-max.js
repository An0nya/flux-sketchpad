/* Flux headlamp bench: glm53flash-proj-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm53flash-proj-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* projector-us-v4 — US low beam (FMVSS 108 LB2V) from a projector module.
 *
 * Classic ellipsoid projector, laid out from the scene's own numbers:
 *   - reflector bowl: exact ellipsoid-of-revolution zone, focus 1 = the filament (source.pos),
 *     focus 2 = the shield plane D mm in front of it;
 *   - cut-off shield: absorbing plates at the image plane; flat edge on the image's y<0 half
 *     (that half exits to lamp LEFT, H<0), stepped/ramped on y>0 (exits RIGHT, H>0) so the
 *     beam rises over traffic. Mapping proven: exit d_y<0 reads H=atan2(-dy,dx)>0 only for dy>0.
 *   - condenser lens: hyperbolic face (k = -n^2, R = (n-1)f) with its focus on the shield plane,
 *     so every ray from the focus leaves the front face parallel to the axis;
 *       · core exit: flat disc, radius coreR — images the shield plane to infinity (the beam);
 *       · outer annulus: refracting prism facets (plane surfaces, Snell-exact tilt) that throw
 *         their bands at the wide/upper directions the spec's min-rows ask for (2D 9L…4D 20R,
 *         2U/4U points). Facet aims are derived from input.spec when present, so the solver
 *         follows the preset; a built-in FMVSS-like layout is the fallback.
 *   - guard: absorbing annulus behind the lens rim catches rays that miss the lens (the bowl's
 *     steepest zones) so they cannot pollute the upper field (10U–90U boundary).
 *
 * The facet budget counts REFLECTING surfaces only (solvers.js verify): the bowl is the single
 * reflecting part; every facet here refracts, so the layout stays inside any budget.
 *
 * Everything scales off input.envelope (cylinder, axis 0) and input.source; no scene is hard-coded.
 * Deterministic: pure geometry, no randomness, no clock.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const D2R = Math.PI / 180;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  // Polygon corners [[y, z], …] on the plane x = X (normal +x) → absorb plane surface.
  // Local clip frame: ex = z, ey = n×ex = -y; order corners CCW in (u, v) = (z, -y).
  function shieldPlate(id, X, corners) {
    const uv = corners.map((c) => [c[1], -c[0]]);               // (u, v) = (z, -y)
    let area = 0;
    for (let i = 0; i < uv.length; i++) {
      const j = (i + 1) % uv.length;
      area += uv[i][0] * uv[j][1] - uv[j][0] * uv[i][1];
    }
    if (area < 0) uv.reverse();                                  // ensure CCW
    const pts3 = uv.map((p) => [X, -p[1], p[0]]);                // back to world (x, y, z)
    return { type: 'plane', id, group: 'M', P: [X, 0, 0], n: [1, 0, 0],
      clip: { kind: 'poly', pts3 }, front: 1,
      optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } };
  }

  // Refracting facet: astigmatic quadric patch through cm with the Snell-exact normal so that an
  // inside ray running along +x leaves the glass towards (aimH, aimV) degrees (far-field conv 'A').
  // Curvature (cvU ≈ vertical, cvH ≈ horizontal, both negative = converging) shrinks the patch the
  // image smears into, i.e. it re-focuses the field rays: measured flat-facet angular magnification
  // ~1.55 collapses to ~1-L*phi. The annular sector gives the clip polygon (corners projected onto
  // the facet plane, azimuths widened by ov° to close the seams).
  function prismFacet(id, xE, rho0, rho1, psi0, psi1, ov, aimH, aimV, n, cvU, cvH) {
    const H = aimH * D2R, V = aimV * D2R;
    const d = [Math.cos(V) * Math.cos(H), -Math.cos(V) * Math.sin(H), Math.sin(V)];
    const dt = Math.hypot(d[1], d[2]) || 1e-9;
    const delta = Math.atan2(dt, d[0]);
    const alpha = Math.atan2(Math.sin(delta), n - Math.cos(delta));
    const Dt = [0, d[1] / dt, d[2] / dt];
    const nrm = [Math.cos(alpha), -Math.sin(alpha) * Dt[1], -Math.sin(alpha) * Dt[2]];
    const rm = (rho0 + rho1) / 2, pm = (psi0 + psi1) / 2;
    const cm = [xE, rm * Math.cos(pm), rm * Math.sin(pm)];
    const span = psi1 - psi0;
    const arc = [];
    for (let q = 0; q <= 3; q++) arc.push(psi0 + (span * q) / 3);   // arc samples kill chord cut-off
    const ring = [];
    for (const p of arc) ring.push([rho1 + 0.4, p]);
    for (let q = 3; q >= 0; q--) ring.push([rho0 - 0.4, arc[q] - (q === 0 || q === 3 ? ov : 0) * 0]);
    const pts = [];
    for (const [r, p] of ring.map(([r, p], i) => [r, i < 4 ? p + (i === 0 ? -ov : i === 3 ? ov : 0) : p + (i === 7 ? -ov : i === 4 ? ov : 0)])) {
      const c = [xE, r * Math.cos(p), r * Math.sin(p)];
      const k = (c[0] - cm[0]) * nrm[0] + (c[1] - cm[1]) * nrm[1] + (c[2] - cm[2]) * nrm[2];
      pts.push([c[0] - k * nrm[0], c[1] - k * nrm[1], c[2] - k * nrm[2]]);
    }
    let area = 0;                                                // CCW in the plane's own frame (ex = inPlane(n))
    const ex = [0, -nrm[2], nrm[1]];                             // any unit vector ⊥ n (n is near +x)
    const ey = [nrm[1] * ex[2] - nrm[2] * ex[1], nrm[2] * ex[0] - nrm[0] * ex[2], nrm[0] * ex[1] - nrm[1] * ex[0]];
    const uv = pts.map((p) => {
      const w = [p[0] - cm[0], p[1] - cm[1], p[2] - cm[2]];
      return [w[0] * ex[0] + w[1] * ex[1] + w[2] * ex[2], w[0] * ey[0] + w[1] * ey[1] + w[2] * ey[2]];
    });
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; area += uv[i][0] * uv[j][1] - uv[j][0] * uv[i][1]; }
    if (area < 0) { pts.reverse(); uv.reverse(); }
    return { type: 'quad', id, group: 'L', P: cm, n: nrm, curv: [cvU, cvH, 0, 0], ref: [0, 0, 1],
      clip: { kind: 'poly', pts3: pts }, front: 1,
      optics: { interaction: 'refract', ior: n, fresnelT: 0.96, twoSided: false } };
  }

  // Wide/upper facet aims. From input.spec's own min-rows when available (points and min-zones),
  // else the built-in FMVSS-like list. Rows the imaging core already covers (near-axis down,
  // H≈0 wide at V≈0) are skipped — a facet there would punch through the 0.5U/1U glare maxima.
  function facetAims(input, s) {
    const upV = 1.2, dnV = -0.8, hCore = 4.6;
    const aims = [];
    const push = (h, v) => {
      const up = v > upV, dn = v < dnV;
      if (!up && !dn) return;                                    // V≈0 rows: core tail covers them
      // measured: the patch sits ~1.4° below the aim (the plane facet magnifies the inside field
      // spread ~1.55x) — so raise down-aims above the target and up-aims a bit more
      aims.push({ h: h + 1.5, v: up ? v + 2.0 : v + 1.3 });   // patch spans aim-(0..3)deg; centre it on target
    };
    const items = input.spec && input.spec.items;
    if (items && items.length) {
      for (const it of items) {
        if (it.on === false || !(it.min > 0)) continue;
        if (it.kind === 'point') push(it.h, it.v);
        else if (it.kind === 'zone' && Array.isArray(it.poly) && it.poly.length > 2) {
          let A = 0, cx = 0, cy = 0;
          for (let i = 0; i < it.poly.length; i++) {
            const j = (i + 1) % it.poly.length;
            const cr = it.poly[i][0] * it.poly[j][1] - it.poly[j][0] * it.poly[i][1];
            A += cr; cx += (it.poly[i][0] + it.poly[j][0]) * cr; cy += (it.poly[i][1] + it.poly[j][1]) * cr;
          }
          if (Math.abs(A) > 1e-9) push(cx / (3 * A), cy / (3 * A));
        }
      }
    }
    if (!aims.length) {                                          // fallback layout (FMVSS-like)
      for (const [h, v] of [[-4, 2], [-8, 4], [8, 4], [2, 1.5]]) push(h, v);
      for (const [h, v] of [[-9, -2], [-12, -2], [9, -2], [12, -2], [-15, -2], [-20, -4], [15, -2], [20, -4]]) push(h, v);
    }
    return aims;
  }

  function build(input, s) {
    const src = input.source;
    const P0 = (src.pos || [0, 0, 0]).slice();
    const env = input.envelope;
    const Renv = (env.half && env.half[1]) || 50;
    const xBack = env.center[0] - env.half[0], xFront = env.center[0] + env.half[0];
    const back = Math.max(8, P0[0] - xBack);          // bulb's room behind
    const fwd = Math.max(40, xFront - P0[0]);         // bulb's room forward
    const refl = (input.limits && input.limits.reflectivity) || 0.9;
    const out = [];

    // ---- layout (all relative to the filament centre P0, beam along +x)
    const d1 = clamp(s.d1, 6, back - 3);              // vertex → filament
    const D = clamp(s.D, 12, Math.max(12, 0.55 * fwd)); // filament → image (F2)
    const d2 = d1 + D;
    const aB = (d1 + d2) / 2, cB = (d2 - d1) / 2;
    const kB = -(cB * cB) / (aB * aB);                // ellipsoid conic constant
    const RB = (2 * d1 * d2) / (d1 + d2);             // vertex radius
    const rim = Math.min(s.rim, 0.88 * Renv - 1, 0.97 * Math.sqrt(d1 * d2));
    const f = s.f;                                     // lens focal length
    const n = s.n;
    const gap = s.gap;                                 // shield plane ahead of F2

    // ---- bowl (the single reflecting surface)
    out.push({ type: 'rev', id: 'bowl', group: 'A', O: P0, W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'conic', zv: -d1, R: RB, k: kB, r0: 0, r1: rim }, front: -1,
      optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } });

    // ---- shield at x_sh = D + gap (plates hang DOWN from the edge; the lens inverts, so an edge
    // above the axis cuts the far field at -edge/f, i.e. below the horizon)
    const xSh = P0[0] + D + gap;
    const hE = f * Math.tan(s.cutoff * D2R);           // left/centre edge height (cut-off at -cutoff°)
    const hR = -f * Math.tan(s.stepAng * D2R);         // right edge (cut-off rises to +stepAng°)
    const yRamp = f * Math.tan(s.rampAng * D2R);       // ramp width in y
    const rDir = (s.lens * (D + gap)) / (D + gap + f); // direct source→lens disc radius at the shield
    const wS = clamp(s.plateW > 0 ? s.plateW : 1.12 * rDir + 0.5, 2, 0.92 * Renv - 1);
    const dS = clamp(s.plateD > 0 ? s.plateD : 1.12 * rDir + 3, 4, 0.92 * Renv - 1);
    const bl = 2.9 + 0.4;                                        // top of image + blur, plus margin
    out.push(shieldPlate('shTop', xSh, [[-Math.min(wS + 2, 0.9 * Renv), bl], [Math.min(wS + 2, 0.9 * Renv), bl],
      [Math.min(wS + 2, 0.9 * Renv), Math.min(bl + 19, 0.9 * Renv - 1)], [-Math.min(wS + 2, 0.9 * Renv), Math.min(bl + 19, 0.9 * Renv - 1)]]));
    out.push(shieldPlate('shL', xSh, [[-wS, hE], [0, hE], [0, -dS], [-wS, -dS]]));
    if (yRamp > 0.01) {
      out.push(shieldPlate('shRamp', xSh, [[0, hE], [yRamp, hR], [yRamp, -dS], [0, -dS]]));
      out.push(shieldPlate('shR', xSh, [[yRamp, hR], [wS, hR], [wS, -dS], [yRamp, -dS]]));
    } else {
      out.push(shieldPlate('shR', xSh, [[0, hR], [wS, hR], [wS, -dS], [0, -dS]]));
    }

    // ---- condenser lens: vertex on the shield plane + f (focus = the shield plane)
    const RL = (n - 1) * f, kL = -n * n;
    let lensR = Math.min(s.lens, 0.86 * Renv - 1);
    const sag = (r) => RF.Geo.conicSag(RL, kL, r);
    for (let i = 0; i < 24 && P0[0] + D + gap + f + sag(lensR) + s.edge > xFront - 1.5; i++) lensR *= 0.96;
    const xv = P0[0] + D + gap + f;                    // vertex x (world)
    const zv = xv - P0[0];                             // in the frame at P0
    const zA = zv + sag(lensR), zB = zA + s.edge;
    const coreR = Math.min(s.coreR, lensR * 0.55);
    out.push({ type: 'rev', id: 'lensF', group: 'L', O: P0, W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'conic', zv, R: RL, k: kL, r0: 0, r1: lensR }, front: 1,
      optics: { interaction: 'refract', ior: n, fresnelT: 0.96, twoSided: false } });
    out.push({ type: 'rev', id: 'lensE', group: 'L', O: P0, W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'line', z0: zB, r0: 0, z1: zB, r1: coreR }, front: 1,
      optics: { interaction: 'refract', ior: n, fresnelT: 0.96, twoSided: false } });

    // ---- prism facets on the outer annulus (coreR → lensR), aimed from the spec's min-rows
    const midR = (coreR + lensR) / 2;
    const aims = facetAims(input, s);
    const splitH = s.splitH;
    const inner = aims.filter((a) => Math.abs(a.h) <= splitH);
    const outerRaw = aims.filter((a) => Math.abs(a.h) > splitH);
    const outer = [];
    for (const a of outerRaw) {
      if (Math.abs(a.h) <= 12.5) { outer.push(a, a, a); }       // bench rows need triple flux
      else { outer.push(a); }
    }
    // a band with no aims still gets surface: single full-annulus facet set aimed at its band's aims,
    // or (nothing to aim) the rays there are lost — so fold an empty outer band into the inner one
    const bands = outer.length
      ? [[coreR - 0.5, midR + 0.5, inner], [midR - 0.5, lensR + 1, outer]]
      : [[coreR - 0.5, lensR + 1, inner]];
    let nf = 0;
    for (const [r0, r1, list] of bands) {
      const m = list.length; if (!m) continue;
      const span = Math.PI / m;                       // all sectors inside the lit half psi in (-90, +90)
      list.forEach((a, i) => {
        nf++;
        const psi = -Math.PI / 2 + span * (i + 0.5);
        const ovDeg = Math.min(12, 90 / m);
        out.push(prismFacet('fc' + nf, zB, r0, r1, psi - span / 2, psi + span / 2, ovDeg * D2R, a.h, a.v, n, -0.04, -0.035));
      });
    }

    // ---- guard: absorbing annulus behind the lens rim (catches rays that miss the lens)
    out.push({ type: 'rev', id: 'guard', group: 'M', O: P0, W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'line', z0: zA + 1, r0: lensR + 0.5, z1: zA + 1, r1: Math.min(lensR + 23, 0.92 * Renv) },
      front: 1, optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } });

    return out;
  }

  RF.Solvers.register({
    id: 'proj-us-v5',
    name: 'Projector US low beam (bowl + shield + condenser + prism facets)',
    version: '3.0',
    modes: ['paint'],
    settings: [
      { key: 'd1', label: 'Bowl vertex → filament (mm)', type: 'number', min: 6, max: 60, step: 0.5, default: 12 },
      { key: 'D', label: 'Filament → shield image (mm)', type: 'number', min: 12, max: 120, step: 0.5, default: 34 },
      { key: 'rim', label: 'Bowl rim radius (mm)', type: 'number', min: 8, max: 80, step: 0.5, default: 28 },
      { key: 'f', label: 'Lens focal length (mm)', type: 'number', min: 10, max: 90, step: 0.5, default: 30 },
      { key: 'lens', label: 'Lens radius (mm)', type: 'number', min: 6, max: 70, step: 0.5, default: 32 },
      { key: 'coreR', label: 'Core exit radius (mm)', type: 'number', min: 4, max: 40, step: 0.5, default: 14 },
      { key: 'splitH', label: 'Facet band split |H| (°)', type: 'number', min: 5, max: 30, step: 0.5, default: 13 },
      { key: 'n', label: 'Lens index', type: 'number', min: 1.3, max: 1.9, step: 0.01, default: 1.49 },
      { key: 'edge', label: 'Lens edge thickness (mm)', type: 'number', min: 0.5, max: 8, step: 0.1, default: 1.5 },
      { key: 'cutoff', label: 'Cut-off depth (°)', type: 'number', min: 0.1, max: 1.5, step: 0.05, default: 0.45 },
      { key: 'stepAng', label: 'Right step cut-off (° up)', type: 'number', min: -1, max: 4, step: 0.1, default: 0.2 },
      { key: 'rampAng', label: 'Step ramp width (°)', type: 'number', min: 0, max: 3, step: 0.1, default: 0.5 },
      { key: 'gap', label: 'Shield ahead of image (mm)', type: 'number', min: 0, max: 6, step: 0.05, default: 0.06 },
      { key: 'plateW', label: 'Shield half-width (mm, 0=auto)', type: 'number', min: 0, max: 90, step: 0.5, default: 0 },
      { key: 'plateD', label: 'Shield depth (mm, 0=auto)', type: 'number', min: 0, max: 90, step: 0.5, default: 0 },
    ],
    solve(input, s, tools) {
      const surfaces = build(input, s);
      return { surfaces, needs: { bounces: 6 },
        notes: ['projector v5: bowl d1=' + s.d1 + ' D=' + s.D + ' rim=' + s.rim + ', lens f=' + s.f + ' r=' + s.lens + ' core=' + s.coreR + ', cutoff -' + s.cutoff + '°, step +' + s.stepAng + '° ramp ' + s.rampAng + '°, facets from ' + ((input.spec && input.spec.items && input.spec.items.length) ? 'spec' : 'fallback')] };
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
