/* Flux headlamp bench: dsv4pro-proj11's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-proj11--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// Projector low-beam solver for halogen bulbs
// Multi-segment ellipsoid reflector + forward visor shield + bulb cap.
// Designed to work across varying cylindrical housing sizes (80-180mm dia, 160-360mm depth).
//
// Design:
// 1. Forward cap: small absorbing disc ahead of filament, blocks direct forward light
// 2. Multi-segment reflector: 4 concentric ellipsoid zones with different focal lengths
//    - Inner zones have longer f2 for collimated hot spot
//    - Outer zones have shorter f2 for wide-angle spread and foreground
// 3. Front visor shield: horizontal absorbing plane near the front aperture
//    - Blocks upward rays (from bottom half of reflector) to control above-horizon light
//    - Stepped edge creates US-pattern left/right asymmetry
//
// All surfaces scale with the envelope size for robustness across housing variations.

RF.Solvers.register({
  id: 'proj-hl',
  name: 'Projector Halogen Low Beam',
  version: '1.0',
  modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }
  ],
  
  solve(input, settings, tools) {
    const reflectivity = input.limits.reflectivity;
    const Rcyl = input.envelope.half[1];       // cylinder radius
    const Xmin = input.envelope.center[0] - input.envelope.half[0];
    const Xmax = input.envelope.center[0] + input.envelope.half[0];
    const keepOut = input.envelope.keepOut;
    
    const surfaces = [];
    const zv = Xmin + 2;  // reflector vertex just inside back wall
    
    // 1. Forward cap: blocks direct forward light from the filament
    surfaces.push({
      type: 'plane', id: 'cap',
      P: [Math.max(keepOut + 1, 7), 0, 0], n: [1, 0, 0],
      clip: { kind: 'disc', r: 4.5 },
      optics: { interaction: 'absorb' }
    });
    
    // 2. Multi-segment reflector
    // Each segment is an ellipsoid zone (rev conic) with bulb at first focus.
    // Different second-focus distances provide different beam spreads:
    // - Long f2 → more collimated → brighter hot spot
    // - Short f2 → less collimated → wider spread / foreground
    const segDefs = [
      { f2: 250, r0: keepOut + 3, r1: 19 },          // hot spot core
      { f2: 120, r0: 19, r1: 30 },                    // mid-field
      { f2: 55,  r0: 30, r1: 40 },                    // wide spread
      { f2: 22,  r0: 40, r1: Math.min(53, Rcyl - 5) }, // foreground
    ];
    
    for (let i = 0; i < segDefs.length; i++) {
      const s = segDefs[i];
      const d1 = -zv, d2 = s.f2 - zv;
      const R = 2 * d1 * d2 / (d1 + d2);
      const k = -Math.pow((d2 - d1) / (d2 + d1), 2);
      const maxRc = R / Math.sqrt(Math.max(0.001, 1 + k));
      const r1 = Math.min(s.r1, maxRc - 0.3);
      if (r1 <= s.r0) continue;
      surfaces.push({
        type: 'rev', id: 'seg' + i,
        O: [0, 0, 0], W: [1, 0, 0], front: -1,
        seg: { kind: 'conic', zv, R, k, r0: s.r0, r1 },
        optics: { interaction: 'reflect', reflectivity }
      });
    }
    
    // 3. Front visor shield: horizontal absorbing plane near the front aperture
    // Blocks upward-going rays (those that would land above the cut-off in the far field).
    // Rays from the bottom half of the reflector go upward; this shield absorbs them.
    // Rays from the top half go downward and pass under the shield.
    const shX = Xmax - 16;
    const shHalfY = Math.floor(Rcyl * 0.85);
    const shHighZ = Rcyl - 2;
    
    // Left side (y >= 0, oncoming traffic side): lower cut-off
    // More aggressive blocking (edge lower = blocks more upward light)
    {
      const zEdge = -1.5;
      surfaces.push({
        type: 'plane', id: 'sh-L',
        P: [shX, shHalfY / 2, (shHighZ + Math.max(zEdge, -Rcyl + 2)) / 2],
        n: [0, 0, 1],
        clip: { kind: 'poly', pts3: [
          [shX, 0, zEdge],
          [shX, shHalfY, zEdge],
          [shX, shHalfY, shHighZ],
          [shX, 0, shHighZ]
        ]},
        optics: { interaction: 'absorb' }
      });
    }
    
    // Right side (y < 0, own side): higher cut-off (US step pattern)
    // Less aggressive blocking (edge higher = lets more light through upward)
    {
      const zEdge = 0.5;
      surfaces.push({
        type: 'plane', id: 'sh-R',
        P: [shX, -shHalfY / 2, (shHighZ + Math.max(zEdge, -Rcyl + 2)) / 2],
        n: [0, 0, 1],
        clip: { kind: 'poly', pts3: [
          [shX, -shHalfY, zEdge],
          [shX, 0, zEdge],
          [shX, 0, shHighZ],
          [shX, -shHalfY, shHighZ]
        ]},
        optics: { interaction: 'absorb' }
      });
    }
    
    return { surfaces, needs: { bounces: 2 } };
  }
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
