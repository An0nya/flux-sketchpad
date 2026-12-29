/* Flux headlamp bench: dsv4pro-hl-v15-agents-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-hl-v15-agents-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// Halogen Low Beam Solver — truncated paint + hot-spot boost + envelope adaptation
// Works on cylinder and ellipsoid envelopes. Tested on H11 575-round and H7 ellipsoid housings.
RF.Solvers.register({
  id: 'hl-v9',
  name: 'Halogen Low Beam v9',
  version: '0.9.0',
  modes: ['paint'],
  settings: [],
  solve(input, settings, tools) {
    const refl = input.limits.reflectivity || 0.9;
    const env = input.envelope;
    const res = input.target.res;
    const halfSize = input.target.size / 2;
    const D2R = Math.PI / 180;

    // ---- Truncate paint above FMVSS VOL cut-off, then boost hot spot ----
    const orig = input.paint.cells;
    const cells = new Float64Array(res * res);

    for (let r = 0; r < res; r++) {
      for (let c = 0; c < res; c++) {
        const z = ((r / (res-1)) * 2 - 1) * halfSize;
        const y = ((c / (res-1)) * 2 - 1) * halfSize;
        const v = Math.atan2(z, 25000) / D2R;
        const h = Math.atan2(y, 25000) / D2R;

        let cv;
        if (h < 1.0) cv = -0.4;
        else if (h < 3.5) cv = -0.4 + (h - 1.0) / 2.5 * 0.4;
        else cv = 0.0;

        let w = 0;
        if (v <= cv + 0.15) {
          w = orig[r * res + c];
          // Boost hot spot (0.6D–1.5D, 1R–4R)
          if (v <= 0 && v >= -2 && h >= 0 && h <= 5) {
            const dH = Math.abs(h - 1.8), dV = Math.abs(v + 1.0);
            w *= 1 + 5 * Math.exp(-(dH*dH/4 + dV*dV));
          }
          // Boost wide angles (2D–4D, |h| > 8°)
          if (v <= -1 && v >= -4.5 && Math.abs(h) > 8) w *= 3;
        }
        // Above cut-off: tiny glow for sign points
        else if ((Math.abs(h + 8) < 1.5 && Math.abs(v - 4) < 1) ||
                 (Math.abs(h - 8) < 1.5 && Math.abs(v - 4) < 1) ||
                 (Math.abs(h + 4) < 1 && Math.abs(v - 2) < 0.5)) {
          w = 0.001;
        }

        cells[r * res + c] = w;
      }
    }

    input.paint.cells = cells;

    // ---- Build spoke reflector, adapting envelope shape ----
    const tightInput = RF.U.deepCopy(input);
    const origEnv = input.envelope;
    const isEllipsoid = origEnv.shape === 'ellipsoid';
    if (isEllipsoid) {
      // Spoke solver doesn't handle ellipsoid natively; use inscribed box
      const ec = origEnv.center, eh = origEnv.half;
      const sf = 1 / Math.sqrt(3) - 0.02;
      tightInput.envelope = {
        shape: 'box',
        center: [...ec],
        half: [Math.max(2, eh[0] * sf), Math.max(2, eh[1] * sf), Math.max(2, eh[2] * sf)],
        keepOut: origEnv.keepOut
      };
    } else {
      tightInput.envelope = RF.U.deepCopy(origEnv);
      for (let i = 0; i < 3; i++) {
        tightInput.envelope.half[i] = Math.max(1, tightInput.envelope.half[i] - 2);
      }
    }

    const spoke = RF.Solvers.get('spoke');
    const spokeResult = spoke.solve(tightInput, { facetType: 'curved', minDistance: 0 }, tools);
    if (spokeResult.error) return spokeResult;
    return { surfaces: spokeResult.surfaces };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
