/* Flux headlamp bench: qwen4-35b-proj-r4's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4-35b-proj-r4--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
'use strict';
/* solver.js — Halogen projector low-beam designer (FMVSS 108 / LB2V, US).
 *
 * Architecture (all measured on scenes/hb3-proj.json, see solvers/NOTES.md + ROADBLOCKS.md):
 *   1. ELLIPSOID MIRROR (`rev`, conic zone): the halogen filament sits at focus F1; the bowl images it
 *      to F2 on the optical axis.  One reflecting surface.
 *   2. CUTOFF SHIELD (two absorbing `plane` pieces at x = shieldX): a horizontal hard edge forms the
 *      US cut-off (edge at ~0.4 deg below horizontal); everything above the edge is blocked, everything
 *      below V = -beamEdge is blocked, leaving a window that becomes the beam.  Free (absorb).
 *   3. ASPHERIC COLLIMATOR (`rev`, hyperbolic face k = -n^2, R = (n-1) f): a point at its focal point is
 *      collimated, so the shield window is projected to a far-field angle.  Free (refract).
 *
 * The whole assembly is anchored to the source (filament at focus F1) and scaled to the housing:
 * every linear dimension is p6's tuned value times s = housingRadius / 60 mm, clamped so the assembly
 * still fits the envelope axially.  The lamp frame (origin = filament, +x = throw, +z = up) is rebuilt
 * from input.source.axis / .roll so side-mounted or re-aimed bulbs still work.
 *
 * KNOWN LIMITS (blunt, see ROADBLOCKS.md): the far field passes the core / cut-off / 10U-90U / most glare
 * rows but the wide-angle skirt (2D 9-20 deg) and a few above-cutoff minimum rows fail: getting them needs
 * discrete channel facets that fight the cut-off shield for the same shield-plane real estate.  Documented,
 * not solved.
 */
RF.Solvers.register({
  id: 'halo-proj-lb2v', name: 'Halogen projector low beam (LB2V)', version: '0.1', modes: ['paint'],
  settings: [
    { key: 'cutoffDeg', label: 'Cut-off edge below horizontal (deg)', type: 'number', min: 0.1, max: 1.0, step: 0.05, default: 0.4, help: 'FMVSS LB2V cut-off line; the shield edge sits here' },
    { key: 'beamEdgeDeg', label: 'Beam lower edge below horizontal (deg)', type: 'number', min: 2, max: 8, step: 0.25, default: 4.5, help: 'bottom of the light window; below this is blocked (keeps below-4-degree spill down)' },
    { key: 'scaleRef', label: 'Reference housing radius (mm)', type: 'number', min: 30, max: 120, step: 1, default: 60, help: 'the tuned design was built for a 60 mm-radius housing; other housings scale about it' },
    { key: 'radialMargin', label: 'Mirror rim clearance to housing (mm)', type: 'number', min: 0, max: 15, step: 0.5, default: 0, help: 'extra radial clearance beyond the keep-out sphere' },
  ],
  solve(input, s, tools) {
    const V = RF.V, env = input.envelope, src = input.source || {};
    tools.progress(0.1);
    const notes = [];
    // ---- lamp frame: origin at the filament, +x = throw axis, +z = up (rolled) ----
    const S0 = src.pos || [0, 0, 0];
    let ex = V.norm(src.axis || [1, 0, 0]);
    let u0 = Math.abs(V.dot([0, 0, 1], ex)) > 0.98 ? [0, 1, 0] : [0, 0, 1];
    let ez = V.norm(V.sub(u0, V.mul(ex, V.dot(u0, ex))));
    let ey = V.cross(ez, ex);
    const roll = (src.roll || 0) * Math.PI / 180;
    if (roll) { const c = Math.cos(roll), sn = Math.sin(roll); const a = V.add(V.mul(ey, c), V.mul(ez, sn)); const b = V.sub(V.mul(ez, c), V.mul(ey, sn)); ey = a; ez = b; }
    // point/direction transforms local->world (local frame: filament at 0, axes ex/ey/ez)
    const W = (p) => V.add(S0, V.add(V.mul(ex, p[0]), V.add(V.mul(ey, p[1]), V.mul(ez, p[2]))));
    const D = (d) => V.add(V.mul(ex, d[0]), V.add(V.mul(ey, d[1]), V.mul(ez, d[2])));
    tools.progress(0.2);
    // ---- housing geometry + scale ----
    // envelope is a cylinder about the lamp axis; radial extent = the two half-extents perpendicular to it.
    const half = env.half, ctr = env.center || [0, 0, 0];
    // find the envelope axis index: the lamp axis ex should align with one of the world axes for a cylinder env.
    let axI = 0; { let best = -1; for (let i = 0; i < 3; i++) { const e = [0, 0, 0]; e[i] = 1; const d = Math.abs(V.dot(e, ex)); if (d > best) { best = d; axI = i; } } }
    const perp = [0, 1, 2].filter((i) => i !== axI);
    const Renv = Math.min(half[perp[0]], half[perp[1]]);
    const keep = env.keepOut || 0;
    // axial room from the filament to each end of the envelope, measured along the lamp axis
    const tC = V.dot(ctr, ex), tS = V.dot(S0, ex), axH = half[axI];
    const backRoom = Math.max(0, tS - (tC - axH)), fwdRoom = Math.max(0, (tC + axH) - tS);
    const sRef = s.scaleRef || 60;
    let sc = Renv / sRef;                                   // p6 tuned at Renv=60
    // clamp so the assembly fits axially: mirror reaches (a-c)*sc behind, lens ~ (2c+delta+f)*sc ahead
    const fitBack = backRoom > 0 ? backRoom / 26 : 9;       // p6 mirror 26 mm behind filament
    const fitFwd = fwdRoom > 0 ? fwdRoom / 92 : 9;          // p6 lens ~92 mm ahead
    sc = Math.min(sc, fitBack, fitFwd);
    sc = Math.max(sc, 0.2);
    notes.push('housing R=' + Renv.toFixed(0) + 'mm -> scale ' + sc.toFixed(2) + ' (back ' + backRoom.toFixed(0) + ', fwd ' + fwdRoom.toFixed(0) + ' mm)');
    tools.progress(0.35);
    // ---- adaptive optical parameters (p6 tuned values x scale) ----
    const P = {
      c: 32 * sc, a: 58 * sc, r0: 4 * sc, r1: Math.min(47 * sc, Renv - keep - (s.radialMargin || 0)),
      delta: 2 * sc, f: 25 * sc, lensR: 22 * sc, ior: 1.49, fresnelT: 0.96, refl: 0.9,
    };
    const b2 = P.a * P.a - P.c * P.c, b = Math.sqrt(b2);
    const shieldX = 2 * P.c + P.delta;
    const D2R = Math.PI / 180;
    const z1 = P.f * Math.tan((s.cutoffDeg || 0.4) * D2R);     // cut-off edge height at the shield
    const z2 = P.f * Math.tan((s.beamEdgeDeg || 4.5) * D2R);   // beam lower edge
    const Y = Math.min(40 * sc, Renv - 1), Zt = Math.min(40 * sc, Renv - 1);
    const out = [];
    // ---- 1. mirror: conic zone of the ellipsoid, focus F1 at the filament ----
    out.push({ type: 'rev', id: 'mirror', group: 'A', O: W([0, 0, 0]), W: D([1, 0, 0]), ref: D([0, 1, 0]),
      seg: { kind: 'conic', zv: (P.c - P.a), R: b2 / P.a, k: -(P.c * P.c) / (P.a * P.a), r0: P.r0, r1: P.r1 },
      front: -1, optics: { interaction: 'reflect', reflectivity: P.refl } });
    // ---- 2. cutoff shield: two absorbing planes at x = shieldX, window z in [z1, z2] ----
    const plane = (id, ptsLocal) => ({ type: 'plane', id, group: 'M', P: W([shieldX, 0, 0]), n: D([1, 0, 0]),
      clip: { kind: 'poly', pts3: ptsLocal.map(W), ref: D([0, 1, 0]) },
      optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } });
    out.push(plane('shTop', [[shieldX, -Y, z2], [shieldX, Y, z2], [shieldX, Y, Zt], [shieldX, -Y, Zt]]));
    out.push(plane('shBot', [[shieldX, -Y, -Zt], [shieldX, Y, -Zt], [shieldX, Y, z1], [shieldX, -Y, z1]]));
    tools.progress(0.6);
    // ---- 3. aspheric collimator: hyperbolic face (k=-n^2) with vertex at shieldX + f ----
    const Rl = (P.ior - 1) * P.f, kl = -P.ior * P.ior, xv = shieldX + P.f;
    const sag = (r) => { const q = 1 - (1 + kl) * (r * r) / (Rl * Rl); return q < 0 ? NaN : (r * r / Rl) / (1 + Math.sqrt(q)); };
    const sEdge = sag(P.lensR), t = sEdge + 1.5 * sc;
    out.push({ type: 'rev', id: 'lensFace', group: 'L', O: W([0, 0, 0]), W: D([1, 0, 0]), ref: D([0, 1, 0]),
      seg: { kind: 'conic', zv: xv, R: Rl, k: kl, r0: 0, r1: P.lensR }, front: 1,
      optics: { interaction: 'refract', ior: P.ior, fresnelT: P.fresnelT } });
    out.push({ type: 'rev', id: 'lensEdge', group: 'L', O: W([0, 0, 0]), W: D([1, 0, 0]), ref: D([0, 1, 0]),
      seg: { kind: 'line', z0: xv + sEdge, r0: P.lensR, z1: xv + t, r1: P.lensR }, front: 1,
      optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } });
    out.push({ type: 'rev', id: 'lensBack', group: 'L', O: W([0, 0, 0]), W: D([1, 0, 0]), ref: D([0, 1, 0]),
      seg: { kind: 'line', z0: xv + t, r0: 0, z1: xv + t, r1: P.lensR }, front: 1,
      optics: { interaction: 'refract', ior: P.ior, fresnelT: P.fresnelT, iorFront: 1 } });
    tools.progress(0.85);
    // ---- self-check: compile + envelope containment (the scorer re-checks; report locally) ----
    try {
      const G = RF.Geo.compile(out);
      let outE = 0;
      for (let k = 0; k < G.n; k++) for (const poly of RF.Geo.outline(G, k)) for (const p of poly)
        if (!RF.Geo.envInside(env, p, 1e-6 * Math.max(...env.half))) { outE++; break; }
      if (outE) notes.push('WARNING: ' + outE + ' surface(s) outside the envelope');
    } catch (e) { notes.push('compile error: ' + e.message); }
    notes.push('cut-off at -' + (s.cutoffDeg || 0.4) + ' deg, beam edge -' + (s.beamEdgeDeg || 4.5) + ' deg, ' + out.length + ' surfaces (2 reflecting)');
    tools.progress(1);
    return { surfaces: out, intent: [], notes };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
