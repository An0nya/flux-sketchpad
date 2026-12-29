/* Flux headlamp bench: qwen4-35b-hl-v15's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4-35b-hl-v15--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US low beam (FMVSS 108 Table XIX-a LB2V) for single-filament halogen bulbs.
 *
 * v0.3 — Mode A inverse design (RF.ModeA on the Spec-mode working paint) with an envelope
 * fallback chain, because Mode A's facet march fails outright on tapered (ellipsoid) envelopes
 * (measured: h7-ellipsoid → "No facet fits inside the envelope with a line of sight to the
 * source", while a cylinder of the same x-extent places 100 facets fine):
 *   1. Mode A on the real envelope, shrunk 0.25 mm (its curved facets bulge ~0.03 mm past the
 *      wall they were given — a known Mode A overshoot; verify would fail the whole solve).
 *   2. Mode A on a self-checked cylinder inscribed in the real envelope (rim samples must be
 *      inside; shrink 15 % per failure). Wins on ellipsoid housings (100/100 facets survive the
 *      drop pass there).
 *   3. Last resort: closed ellipsoidal cup reflector (foci: source and source+D·axis), shrunk
 *      until its compiled outline is inside the envelope. Always valid; no cutoff control.
 * Facets whose compiled outline still leaves the real envelope (or the bulb keep-out) are dropped.
 *
 * Deterministic: no RNG anywhere; same (input, settings) → identical surfaces. Self-contained;
 * runs in a Web Worker. */
RF.Solvers.register({
  id: 'hl-lowbeam', name: 'Halogen low beam', version: '0.3', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
  ],
  solve(input, s, tools) {
    const notes = [];
    tools.progress(0.2);
    // 1. real envelope
    let best = modeAAttempt(input, s, shrinkEnv(input.envelope, 0.25), notes, 'envelope');
    tools.progress(0.5);
    // 2. inscribed cylinder (tapered/ellipsoid housings defeat the march on the real wall)
    const cyl = inscribedCylinder(input);
    if (cyl) {
      const alt = modeAAttempt(input, s, shrinkEnv(cyl, 0.25), notes, 'inscribed');
      if (alt.surfaces.length > best.surfaces.length) best = alt;
    }
    tools.progress(0.8);
    // 3. last resort: ellipsoidal cup
    if (!best.surfaces.length) best = cupFallback(input, notes);
    tools.progress(1);
    return { surfaces: best.surfaces, intent: best.intent, notes };
  },
});

/* ---- Mode A attempt + envelope drop pass ---- */

function modeAAttempt(input, s, env, notes, tag) {
  const scene = {
    source: input.source, target: input.target, envelope: env,
    modeA: {
      paint: input.paint && input.paint.cells,
      budget: input.limits.maxFacets,
      facetType: 'curved',
      reflectivity: input.limits.reflectivity,
      minDistance: s.minDistance || 0,
    },
  };
  let g;
  try { g = RF.ModeA.generate(scene); }
  catch (e) { notes.push(tag + ': ' + (e && e.message)); return { surfaces: [], intent: null }; }
  if (!g || !g.surfaces || !g.surfaces.length) {
    notes.push(tag + ': ' + ((g && g.report && g.report.error) || 'no facets'));
    return { surfaces: [], intent: null };
  }
  const surfaces = dropViolating(g.surfaces, input.envelope, input.source);
  if (!surfaces.length) notes.push(tag + ': every facet dropped (envelope violation)');
  else if (surfaces.length < g.surfaces.length) notes.push(tag + ': dropped ' + (g.surfaces.length - surfaces.length) + ' envelope-violating facets');
  return { surfaces, intent: g.intent };
}

function shrinkEnv(env, m) {
  const half = env.half.map((h) => Math.max(0.1, h - m));
  return Object.assign({}, env, { half });
}

/* Drop any surface whose compiled real-surface outline leaves the envelope or enters the bulb
 * clearance. Mode A's curved facets can bulge a few hundredths of a mm past the wall. */
function dropViolating(surfaces, env, source) {
  let G;
  try { G = RF.Geo.compile(surfaces); } catch (e) { return surfaces; }
  const bad = new Set();
  for (let k = 0; k < G.n; k++) {
    let out = false;
    for (const poly of RF.Geo.outline(G, k)) {
      for (const p of poly) if (!RF.Geo.envInside(env, p, 0)) { out = true; break; }
      if (out) break;
    }
    if (out) bad.add(G.metas[k].id);
  }
  if (!bad.size) return surfaces;
  return surfaces.filter((f) => !bad.has(f.id));
}

/* ---- inscribed-cylinder envelope (fallback for tapered housings) ---- */

function dominantAxis(axis) {
  const a = axis || [1, 0, 0];
  let best = 0;
  for (let i = 1; i < 3; i++) if (Math.abs(a[i]) > Math.abs(a[best])) best = i;
  return best;
}

function inscribedCylinder(input) {
  const env = input.envelope;
  if (!env || !env.half || !env.center) return null;
  const ax = dominantAxis(input.source.axis);
  const others = [0, 1, 2].filter((i) => i !== ax);
  let L = 0.6 * env.half[ax];
  let r = 0.78 * Math.min(env.half[others[0]], env.half[others[1]]);
  for (let t = 0; t < 8 && r > 1.5 && L > 1.5; t++) {
    if (cylFits(env, env.center, ax, L, r)) break;
    L *= 0.85; r *= 0.85;
  }
  if (!(r > 1.5 && L > 1.5) || !cylFits(env, env.center, ax, L, r)) return null;
  const half = [0, 0, 0];
  half[ax] = L; half[others[0]] = r; half[others[1]] = r;
  return { shape: 'cylinder', center: env.center.slice(), half, axis: ax, keepOut: env.keepOut || 0 };
}

/* A cylinder is the convex hull of its two rim circles; if the (convex) envelope contains both
 * rims, it contains the cylinder. Sample rims densely, require strict containment. */
function cylFits(env, C, ax, L, r) {
  const u = [0, 0, 0], v = [0, 0, 0];
  const o1 = (ax + 1) % 3, o2 = (ax + 2) % 3;
  u[o1] = 1; v[o2] = 1;
  for (const sgn of [-1, 1]) {
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * 2 * Math.PI, ca = Math.cos(a) * r, sa = Math.sin(a) * r;
      const p = C.slice();
      p[ax] += sgn * L; p[o1] += ca * u[o1]; p[o2] += sa * v[o2];
      if (!RF.Geo.envInside(env, p, 0)) return false;
    }
  }
  return true;
}

/* ---- last resort: closed ellipsoidal cup ---- */

function cupFallback(input, notes) {
  const env = input.envelope, S = input.source.pos || [0, 0, 0];
  const a = unit(input.source.axis || [1, 0, 0]);
  if (!env || !env.half || !env.center) return { surfaces: [], intent: null };
  const ax = dominantAxis(input.source.axis);
  const lo = env.center[ax] - env.half[ax], hi = env.center[ax] + env.half[ax];
  const back = Math.max(1, S[ax] - lo), fwd = Math.max(1, hi - S[ax]);
  let D = Math.min(0.6 * fwd, Math.max(4, 1.2 * back));
  let A = D / 2 + Math.max(3, 0.6 * back);
  const refl = { interaction: 'reflect', reflectivity: input.limits.reflectivity };
  for (let t = 0; t < 24; t++) {
    const surf = cupSurface(S, a, D, A, refl);
    if (surf) {
      let G;
      try { G = RF.Geo.compile([surf]); } catch (e) { G = null; }
      let ok = !!G;
      if (ok) {
        for (const poly of RF.Geo.outline(G, 0)) {
          for (const p of poly) if (!RF.Geo.envInside(env, p, 0)) { ok = false; break; }
          if (!ok) break;
        }
      }
      if (ok) { notes.push('cup fallback (D=' + D.toFixed(1) + ', A=' + A.toFixed(1) + ')'); return { surfaces: [surf], intent: null }; }
    }
    A *= 0.88;
    if (A <= D / 2 + 0.5) { D *= 0.9; A = D / 2 + Math.max(1, 0.3 * back); }
    if (D < 2 || A <= D / 2 + 0.2) break;
  }
  notes.push('cup fallback failed to fit');
  return { surfaces: [], intent: null };
}

function cupSurface(S, a, D, A, refl) {
  const c = D / 2, b2 = A * A - c * c;
  if (!(b2 > 0.01)) return null;
  const b = Math.sqrt(b2);
  const ref = perp(a);
  return {
    type: 'rev', id: 'cup', O: S.slice(), W: a.slice(), ref,
    seg: { kind: 'conic', zv: c - A, R: b2 / A, k: -c * c / (A * A), r0: 0.02, r1: b - 0.03 },
    front: -1, optics: refl,
  };
}

function unit(v) {
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
}

function perp(a) {
  // least-aligned coordinate axis, projected perpendicular to a (rev phase is arbitrary)
  let e = [0, 0, 0], i = 0;
  for (let k = 1; k < 3; k++) if (Math.abs(a[k]) < Math.abs(a[i])) i = k;
  e[i] = 1;
  const d = e[0] * a[0] + e[1] * a[1] + e[2] * a[2];
  return unit([e[0] - d * a[0], e[1] - d * a[1], e[2] - d * a[2]]);
}
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
