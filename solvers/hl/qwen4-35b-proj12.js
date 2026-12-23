/* Flux headlamp bench: qwen4-35b-proj12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4-35b-proj12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* halogen-projector-lb — US low beam from a projector module.
 *
 * Architecture (SPEC-MODE phase 3): ellipsoidal reflector bowl images the filament
 * (F1) onto the second focus F2; an absorbing cut-off shield sits at F2; an aspheric
 * collimating lens (hyperbolic front, k=-n^2, focus at F2) projects the shield-modulated
 * field to infinity. Far-field pattern = filament image (the "blob") mapped by the lens,
 * shaped by the shield.
 *
 * This first version: bowl + lens + a half-plane cut-off shield (blocks the blob light
 * that maps above the cut-off line). Tuned for the public scenes; see NOTES.md.
 */
RF.Solvers.register({
  id: 'halogen-projector-lb', name: 'Halogen projector low beam', version: '0.1', modes: ['paint'],
  settings: [],
  solve(input, settings, tools) {
    const src = input.source;
    const F1 = src.pos.slice();
    const a = unit(src.axis);                      // beam axis (throw direction)
    const refl = (input.limits && input.limits.reflectivity) || 0.9;

    // ---- tunable geometry (mm) ----
    const F2X = P.F2X;            // second-focus distance from F1 along the axis
    const A = P.A;                // bowl semi-major axis
    const f = P.f;                // lens focal length
    const rLens = P.rLens;        // lens radius
    const n = 1.49;               // PMMA

    const F2 = add(F1, scale(a, F2X));
    // orthonormal frame about the axis: up = world +z projected off-axis, right = a x up
    let up = unit(sub([0, 0, 1], scale(a, dot([0, 0, 1], a))));
    if (!isFinite(up[0])) up = [0, 1, 0];
    const rt = unit(cross(a, up));

    const surfaces = [];

    // ---- reflector bowl: rev conic, foci F1 & F2 ----
    const c = F2X / 2, B2 = A * A - c * c, B = Math.sqrt(B2);
    const R = B2 / A, k = -(c * c) / (A * A), zv = c - A;   // vertex at F1 + a*zv
    const r1 = Math.min(P.rBowl !== undefined ? P.rBowl : B, B - 1e-6);
    surfaces.push({
      type: 'rev', id: 'bowl', O: F1, W: a, ref: rt, front: -1,
      seg: { kind: 'conic', zv, R, k, r0: 0, r1 },
      optics: { interaction: 'reflect', reflectivity: refl },
    });

    // ---- cut-off shield: absorbing plane at F2, blocks blob light mapping above the cut-off ----
    // shield edge at blob-height z = P.cutZ (maps to far-field v = -atan(cutZ/f)); blocks below it.
    if (P.shield) {
      const sz = P.cutZ, hw = P.shieldHalf;
      // convex rectangle in the shield plane: from z=-hw..sz, y=-hw..hw  (blocks z < sz)
      const pts = [
        add(add(F2, scale(rt, -hw)), scale(up, -hw)),
        add(add(F2, scale(rt, hw)), scale(up, -hw)),
        add(add(F2, scale(rt, hw)), scale(up, sz)),
        add(add(F2, scale(rt, -hw)), scale(up, sz)),
      ];
      surfaces.push({
        type: 'plane', id: 'cutoff', P: F2, n: scale(a, -1),
        clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'absorb' },
      });
    }

    // ---- collimating aspheric lens: hyperbolic front (focus at F2), flat back ----
    const Rs = (n - 1) * f, ks = -n * n;
    const th = conicSag(Rs, ks, rLens) + 2;
    surfaces.push({
      type: 'lens', id: 'coll', O: F2, W: a, ref: rt, r: rLens, ior: n,
      front: { z: f, R: Rs, k: ks }, back: { z: f + th },
    });

    return { surfaces, needs: { bounces: 3 }, notes: ['projector v0.1'] };
  },
});

// ---- tunables (module-level so the dev harness can poke them if needed) ----
const P = {
  F2X: 50, A: 40, f: 18, rLens: 35,
  shield: true, cutZ: 0.13, shieldHalf: 16,
};

// ---- vector helpers (self-contained) ----
function unit(v) { const L = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / L, v[1] / L, v[2] / L]; }
function add(p, q) { return [p[0] + q[0], p[1] + q[1], p[2] + q[2]]; }
function sub(p, q) { return [p[0] - q[0], p[1] - q[1], p[2] - q[2]]; }
function scale(v, s) { return [v[0] * s, v[1] * s, v[2] * s]; }
function dot(p, q) { return p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; }
function cross(p, q) { return [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; }
function conicSag(R, k, r) { const cc = 1 / R; const arg = 1 - (1 + k) * cc * cc * r * r; return (cc * r * r) / (1 + Math.sqrt(Math.max(arg, 1e-9))); }
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
