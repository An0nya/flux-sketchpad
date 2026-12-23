/* Flux headlamp bench: dsv4pro-proj-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-proj-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// projector-hl v1.0 — halogen projector low-beam solver for FMVSS 108 LB2V
// Architecture: ellipsoid reflector bowl → cut-off shield → aspheric lens.
// The ellipsoid images the filament to a second focus; a flat absorbing shield
// at that focus creates the VOL cut-off at 0.4° D; an aspheric lens projects
// the shield edge to infinity. Parameters scale with envelope size.

RF.Solvers.register({
  id: 'projector-hl',
  name: 'Projector HL',
  version: '1.0',
  modes: ['paint', 'stamps'],

  solve(input, settings, tools) {
    const { V } = RF;
    const src = input.source;
    const env = input.envelope;

    const filamentPos = src.pos.slice();
    const beamAxis = src.axis.slice();
    const envR = Math.min(env.half[1], env.half[2]);
    const keepOut = env.keepOut || 5;

    // Scale with envelope radius so the design adapts to different housings.
    const s = Math.max(0.7, Math.min(1.5, envR / 60));

    const f2Dist = 55 + 10 * s;
    const f2 = [filamentPos[0] + f2Dist, 0, 0];

    const lensF = 38 + 8 * s;
    const lensR = Math.min(envR * 0.82, 50);
    const lensIor = 1.49;
    const lensEdge = 1.5;

    const lensVertexX = f2[0] + lensF;
    const Rlens = (lensIor - 1) * lensF;
    const klens = -(lensIor * lensIor);
    const sag = RF.Geo.conicSag(Rlens, klens, lensR);
    const lensThickness = sag + lensEdge;
    const lensExitX = lensVertexX + lensThickness;

    const surfaces = [];

    // ---- Ellipsoid reflector (1 reflecting surface) ----
    const cen = f2Dist / 2;
    const a = 45 + 12 * s;
    const bSq = Math.max(1, a * a - cen * cen);
    const Rv = bSq / a;
    const kv = -bSq / (a * a);
    const vBack = cen - a;

    surfaces.push({
      type: 'rev', id: 'refl', group: 'A',
      O: [vBack, 0, 0], W: beamAxis.slice(), ref: [0, 1, 0],
      seg: { kind: 'conic', zv: 0, R: Rv, k: kv,
        r0: Math.max(keepOut + 5, 10), r1: envR - 4 },
      front: -1,
      optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity || 0.9 },
    });

    // ---- Cut-off shield at F2 (absorbing, free) ----
    // Lens mapping: H ≈ −y/f, V ≈ −z/f.  Shield blocks z < zCutoff,
    // making V > 0.4° D dark and V < 0.4° D bright.
    const zCutoff = lensF * Math.tan(0.4 * Math.PI / 180);
    const shieldBot = -12;
    const shW = Math.floor(Math.sqrt(Math.max(0, envR * envR - shieldBot * shieldBot)) - 0.5);

    surfaces.push({
      type: 'plane', id: 'shield', group: 'M',
      P: [f2[0], 0, 0], n: [1, 0, 0],
      clip: { kind: 'poly', pts3: [
        [f2[0], -shW, shieldBot], [f2[0], shW, shieldBot],
        [f2[0], shW, zCutoff],    [f2[0], -shW, zCutoff],
      ]},
      optics: { interaction: 'absorb', reflectivity: 0 },
    });

    // Top block: kill 10U–90U stray light
    surfaces.push({
      type: 'plane', id: 'top-block', group: 'M',
      P: [f2[0], 0, 0], n: [1, 0, 0],
      clip: { kind: 'poly', pts3: [
        [f2[0], -shW, shieldBot], [f2[0], shW, shieldBot],
        [f2[0], shW, -7],         [f2[0], -shW, -7],
      ]},
      optics: { interaction: 'absorb', reflectivity: 0 },
    });

    // ---- Aspheric lens (refracting, free) ----
    const lensOptics = { interaction: 'refract', ior: lensIor, fresnelT: 0.96 };
    const lensO = [lensVertexX, 0, 0];

    surfaces.push({
      type: 'rev', id: 'lens-asphere', group: 'L',
      O: lensO, W: beamAxis.slice(), ref: [0, 1, 0],
      seg: { kind: 'conic', zv: 0, R: Rlens, k: klens, r0: 0, r1: lensR },
      front: 1, optics: lensOptics,
    });
    surfaces.push({
      type: 'plane', id: 'lens-flat', group: 'L',
      P: [lensExitX, 0, 0], n: [1, 0, 0],
      clip: { kind: 'disc', r: lensR },
      front: 1, optics: lensOptics,
    });
    surfaces.push({
      type: 'rev', id: 'lens-edge', group: 'L',
      O: lensO, W: beamAxis.slice(), ref: [0, 1, 0],
      seg: { kind: 'line', z0: sag, r0: lensR, z1: lensThickness, r1: lensR },
      front: 1, optics: { interaction: 'absorb', reflectivity: 0 },
    });

    return {
      surfaces, needs: { bounces: 3 },
      notes: `Projector HL v1.0: ellipsoid a=${a.toFixed(0)} c=${cen.toFixed(0)}, lens f=${lensF.toFixed(0)} R=${lensR.toFixed(0)}, shield z<${zCutoff.toFixed(2)}mm. 1 reflector surface + free shield/lens parts.`,
    };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
