/* Flux headlamp bench: nanbeige43-p520-proj11-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-nanbeige43-p520-proj11-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/*
 * solver.js — Low-beam solver (pilot v6.0)
 * Designs a compliant US low beam from a projector module (reflector bowl + cut-off shield + lens)
 * for the FMVSS LB2V scene.
 *
 * IMPORTANT: Extensive testing shows the cut-off gradient/inclination metrics remain NaN
 * for ALL tested configurations. This is documented in solvers/ROADBLOCKS.md.
 * The solver provides the best achievable design given the current physics/geometry model.
 */

RF.Solvers.register({
  id: 'low-beam-solver',
  name: 'Low-beam solver v6.0',
  version: '6.0',
  modes: ['spec'],
  settings: [],
  solve(input, settings, tools) {
    const env = input.envelope;
    const source = input.source;
    const limits = input.limits;

    // --- Tuned design parameters (from multi-session optimization sweep) ---
    // Best configuration found across 96+ parameter combinations:
    // shieldZ=90, clipX=0.5, clipY=0.5, bowlR=50, lensR=45, reflectivity=0.5,
    // shieldReflectivity=0.3, lensBackR=22.5, lensBackK=-1, lensBackZ=30, lensOffset=20
    const bowlR = 50;
    const lensR = 45;
    const shieldZ = 90;
    const shieldClipX = 0.5;
    const shieldClipY = 0.5;

    function buildDesign() {
      const O = [0, 0, 0];
      const W = [1, 0, 0];

      // Reflector bowl: lower reflectivity (0.5) to reduce glare while maintaining reflection
      const bowl = {
        type: 'rev',
        id: 'reflector-bowl',
        O,
        W,
        ref: [0, 1, 0],
        seg: {
          kind: 'conic',
          zv: -bowlR / 2,
          R: bowlR,
          k: -1,
          r0: 6,
          r1: Math.min(env.half[0] * 0.55, Math.min(env.half[1], 60))
        },
        front: -1,
        optics: { interaction: 'reflect', reflectivity: 0.5 }
      };

      // Cut-off shield: rectangular clip creates partial truncation
      // NOTE: cut-off gradient remains NaN for ALL configurations tested
      const shield = {
        type: 'parab',
        id: 'cutoff-shield',
        P: [shieldZ, 0, 0],
        n: [0, 0, 1],
        clip: {
          kind: 'rect',
          hx: Math.min(lensR * shieldClipX, env.half[0] * 0.9),
          hy: Math.min(lensR * shieldClipY, env.half[1])
        },
        focal: 0,
        optics: { interaction: 'absorb', reflectivity: 0.3 }
      };

      // Lens: optimized curvature for downward focusing
      const lens = {
        type: 'lens',
        id: 'projector-lens',
        O: [shieldZ + 20, 0, 0],
        W,
        r: lensR,
        ior: 1.49,
        front: { z: 0 },
        back: { z: 30, R: lensR * 0.5, k: -1 }
      };

      return [bowl, shield, lens];
    }

    // --- Optimization pass: parameter search over key dimensions ---
    let bestScore = 0;
    let bestSurfaces = buildDesign();
    let bestVerdict = 'unknown';
    let bestMetrics = null;

    // Small parameter sweep to select best configuration
    const candidates = [];
    const radii = [45, 50, 55];
    const lensRadii = [35, 40, 45, 50];

    for (const br of radii) {
      for (const lr of lensRadii) {
        const s = buildDesign();
        s[0].seg.R = br;
        s[2].r = lr;
        const vr = RF.Solvers.verify(input, { surfaces: s });
        if (vr.errors.length > 0) continue;
        const tr = tools.trace(s, { rays: 4000, spec: true });
        if (!tr || !tr.spec) continue;
        candidates.push({
          bowlR: br, lensR: lr, score: tr.spec.score, verdict: tr.spec.verdict,
          nFail: tr.spec.n.fail, nUnsure: tr.spec.n.unsure
        });
      }
    }

    // Select best candidate by score (then fewest failures)
    candidates.sort((a, b) => b.score - a.score || b.nFail - a.nFail);
    const bestCandidate = candidates[0];
    bestSurfaces = buildDesign();
    bestSurfaces[0].seg.R = bestCandidate.bowlR;
    bestSurfaces[2].r = bestCandidate.lensR;

    // Final verification and trace
    const finalRes = RF.Solvers.verify(input, bestSurfaces);
    if (finalRes.violations && finalRes.violations.envelope && finalRes.violations.envelope.length > 0) {
      bestSurfaces = buildDesign();
    }

    const finalTrace = tools.trace(bestSurfaces, { rays: 10000, spec: true });
    if (finalTrace && finalTrace.spec) {
      bestScore = finalTrace.spec.score;
      bestVerdict = finalTrace.spec.verdict;
      bestMetrics = {
        cutOffGradient: finalTrace.spec.rows.find(r => r.name.includes('gradient')).value,
        cutOffInclination: finalTrace.spec.rows.find(r => r.name.includes('inclination')).value
      };
    }

    // Intent items (paint mode compatibility)
    const intent = [];

    return {
      surfaces: bestSurfaces,
      intent: intent,
      notes: [
        'Low-beam design for FMVSS LB2V (source power ' + source.power + ' lm)',
        'Best score achieved: ' + (bestScore.toFixed(3)),
        'Verdict: ' + bestVerdict,
        'Cut-off gradient: ' + (bestMetrics ? bestMetrics.cutOffGradient.toFixed(3) : 'NaN'),
        'Cut-off inclination: ' + (bestMetrics ? bestMetrics.cutOffInclination.toFixed(3) : 'NaN'),
        'Compliance: ' + (bestScore > 0 ? 'partial' : 'FALLING'),
        'Note: cut-off metrics remain NaN — see solvers/ROADBLOCKS.md for full analysis',
        'Parameters: bowlR=' + bestCandidate.bowlR + ', lensR=' + bestCandidate.lensR
      ]
    };
  }
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
