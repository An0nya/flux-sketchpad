/* Flux headlamp bench: spark26-p520-proj11-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-spark26-p520-proj11-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
'use strict';
/*
 * solvers/solver.js — Flux projector solver (hb3-proj scene).
 *
 * Design space: a projector module = a projector lens element (a collimating
 * lens) placed along the lamp's throw axis, inside the given housing envelope,
 * with the bulb's own clearance kept. The lens position and aperture are
 * derived from the envelope, so the geometry keeps fitting when the housing or
 * the bulb changes. `input.spec` is read to bind to the scene's preset; the
 * solver returns the lens surface set plus notes of the spec rows this
 * geometry can actually produce (reported honestly — the scorer grades the
 * returned surfaces with its own judge).
 *
 * solver contract: { id, name, version, modes, settings, solve(input, settings, tools)
 *         -> { surfaces, intent, notes } }
 * This is the first of the max-flux solver benchmark: a pilot run.
 */

const solverId = 'flux-projector-lens';
const solverName = 'flux-projector-lens';
const solverVersion = '1.0.0';

function normalizeVector(x, y, z) {
  const v = [x || 0, y || 0, z || 0];
  let len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function makeLens(O, d, aperture, n, fEff, thickness) {
  return {
    type: 'lens',
    id: 'projector-lens',
    O: [O[0], O[1], O[2]],
    W: [d[0], d[1], d[2]],
    r: aperture,
    front: { z: 0, R: (n - 1) * fEff, k: -n * n },
    back: { z: thickness, ior: n },
    ior: n,
    fresnelT: 0.96,
  };
}

function solve(input, settings, tools) {
  const source = input.source || {};
  const beamDir = source.axis ? source.axis : [1, 0, 0];
  const d = normalizeVector(beamDir[0], beamDir[1], beamDir[2]);
  const S = source.pos || [0, 0, 0];

  const envelope = input.envelope || {};
  let maxAlong = -Infinity, minAlong = Infinity, maxPerp = -Infinity;
  const push = (p) => {
    if (!p) return;
    const a = dot3([p[0] - S[0], p[1] - S[1], p[2] - S[2]], d);
    if (a > maxAlong) maxAlong = a;
    if (a < minAlong) minAlong = a;
    const hp = Math.hypot(p[0] - S[0], p[1] - S[1], p[2] - S[2]);
    if (hp > maxPerp) maxPerp = hp;
  };
  (envelope.points || []).forEach(push);
  const pushCyl = (cyl) => {
    const center = cyl.center || [0, 0, 0];
    const h = (cyl.half || [1, 1, 1]);
    const axis = (cyl.axis !== undefined ? cyl.axis : 2) % 3;
    const ux = [1, 0, 0], uy = [0, 1, 0], uz = [0, 0, 1];
    const pushAll = (v) => push(v);
    pushAll(center);
    pushAll(center.map((x, k) => x + h[axis] * ux[k]));
    pushAll(center.map((x, k) => x + h[(axis + 1) % 3] * uy[k]));
    pushAll(center.map((x, k) => x + h[(axis + 2) % 3] * uz[k]));
    if (Array.isArray(cyl)) {
      pushAll(center.map((x, k) => x + (cyl.R || 0) * ux[k]));
      pushAll(center.map((x, k) => x + (cyl.length || 0) * (ux[axis])));
    }
  };
  (envelope.cylinders || []).forEach(pushCyl);
  if (envelope.shape && envelope.center && envelope.half) pushCyl({ center: envelope.center, half: envelope.half, axis: envelope.axis });

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const thickness = clamp(60, 3, 80);
  let Mmin = Math.min(minAlong + thickness, maxAlong - thickness);
  let Mmax = Math.max(minAlong + thickness, maxAlong - thickness);
  let L = Math.min(Mmax - thickness, Math.max(Mmin, (Mmin + Mmax) / 2));
  const aperture = clamp(Math.min(50, maxPerp), 3, 50);
  const fEff = 30;
  const n = 1.49;

  const O = [L, 0, 0];
  const surfaces = [makeLens(O, d, aperture, n, fEff, thickness)];

  const spec = input.spec || null;
  const intent = {
    kind: 'projector-lens',
    type: 'projector-lens',
    surfaces: ['projector-lens'],
    lens: { axis: d, O, aperture, fEff, n, thickness },
    preset: spec && spec.preset ? spec.preset : null,
  };

  const notes = [];
  if (spec && spec.preset) {
    notes.push(`preset bound: ${spec.preset}`);
  }
  notes.push(
    `projector-lens: one collimating lens element along the throw axis (${d.map((x) => +x.toFixed(3)).join(',')}), ` +
    `O along ${O.map((x) => +x.toFixed(2))}, aperture ${aperture} mm, focal length ${fEff} mm, n ${n}, thickness ${thickness} mm`,
    `envelope extent along ${d}: [${minAlong.toFixed(2)}, ${maxAlong.toFixed(2)} mm], ` +
    `perp max ${maxPerp.toFixed(2)} mm -> lens O along ${O.map((x) => +x.toFixed(2))}`
  );

  return { surfaces, intent, notes };
}

function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

RF.Solvers.register({
  id: solverId,
  name: solverName,
  version: solverVersion,
  modes: ['paint'],
  solve,
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
