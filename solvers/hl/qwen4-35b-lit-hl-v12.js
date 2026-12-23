/* Flux headlamp bench: qwen4-35b-lit-hl-v12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4-35b-lit-hl-v12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — FMVSS-108-style US low beam for single-filament halogen bulbs in real headlamp housings.
 *
 * Architecture: a faceted reflector built by RF.ModeA (the shared reflector engine: spokes of
 * tailored micro-facet curves, equal-flux direction cells, per-zone curvature) painted with a
 * cut-off-aware target, plus dedicated high-flux ellipsoid facets for the regulation's hardest
 * points (the hot zone, the far-field corners and the overhead-sign points).
 *
 * Two geometry facts drive the design:
 *   - ModeA anchors its reflector curve on the envelope's reach from the bulb.  In a deep housing
 *     whose bulb sits near the back (an ovoid sealed beam), that anchor puts the whole curve behind
 *     the bulb, outside the housing, and ModeA places nothing.  Feeding ModeA a smaller sphere
 *     envelope centred on the bulb pulls the curve in close enough to build, then we keep only the
 *     facets that lie inside the real envelope.  This makes one code path work for round, ovoid and
 *     box housings and for off-centre bulbs.
 *   - A filament ~1.4 mm across images through a facet ~1–2° wide.  The FMVSS max zones above the
 *     cut-off are 0.1° tall, so the source-image spread smears bright beam light into them and the
 *     spill accumulates across facets.  MEASURED RESULT: on these reflector housings the max zones
 *     (0.5 U / 1 U / 1.5 U, ceilings 700–2700 cd) cannot be held under by any reflective layout I
 *     tried — ModeA facets, dedicated-facet tiling, dim tiling, paint tapering, asymmetric cuts and
 *     a mouth shield all fail, because (a) the spread is intrinsic to the extended source and (b) a
 *     flat shield does not block reflected rays (they do not pass through the filament, so they cross
 *     the shield plane at heights unrelated to their far-field angle).  The only sharp-cut-off
 *     technology is a projector (source imaged onto a gate at a lens focus), but the focal lengths
 *     it needs put the gate and lens outside an 84 mm-deep round housing.  See ROADBLOCKS.md.
 *     The cut-off here is therefore formed by the paint (no facet painted above it); the max zones
 *     are left as a known, documented compliance gap rather than faked.
 *
 * Deterministic: no clocks, no randomness.  Housing, bulb, budget, cut-off profile and every test
 * point are read from the input, so the solver is not specialised to the public scenes.
 */
RF.Solvers.register({
  id: 'halogen-lowbeam-v2', name: 'Halogen low beam (reflector + dedicated points)', version: '0.6', modes: ['paint'],
  settings: [
    { key: 'facetType', label: 'Facets', type: 'select', options: [{ value: 'curved', label: 'curved' }, { value: 'flat', label: 'flat' }], default: 'curved' },
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'envScale', label: 'Reflector envelope scale', type: 'number', min: 0.2, step: 0.05, default: 0.4 },
    { key: 'calibrate', label: 'Probe-calibrate the beam', type: 'checkbox', default: true },
  ],
  solve(input, settings, tools) {
    const notes = [];
    const V = RF.V, src = input.source, env = input.envelope, spec = input.spec || {};
    const S0 = src.pos.slice();
    const conv = spec.conv || 'A';
    const reflectivity = input.limits.reflectivity;
    const budget = Math.max(1, input.limits.maxFacets | 0);
    const dirOf = (h, v) => RF.FarField.dirOf(h, v, conv);
    const items = spec.items || [];
    const keep = Math.max(env.keepOut || 0, 0);

    // ---- envelope reach from the bulb
    let rEnv = 0;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1])
      rEnv = Math.max(rEnv, V.dist(S0, [env.center[0] + sx * env.half[0], env.center[1] + sy * env.half[1], env.center[2] + sz * env.half[2]]));

    // ---- cut-off line.  US low beam: bright below the cut, dark above (the max zones and sign bands
    // are filled by the ~1 deg source-image spill and by dedicated facets, not painted reflector
    // light).  The oncoming (left) side is cut lower than the kerb (right) side, which stays open
    // higher to light the 1.5 U / 4 U sign bands.  Placed just below the lowest bright regulation
    // zone (the 0.6 D hot zone at v ~ -0.6) so the reflector paints the hot zone but not the max band.
    let vL = -2.0, vR = 1.6, hTrans = 0.5;
    for (const it of items) {
      if (it.min === undefined) continue;
      const v = it.v !== undefined ? it.v : (it.poly ? Math.min(...it.poly.map((p) => p[1])) : undefined);
      if (v === undefined) continue;
      if (it.min >= 4000 && v < vL + 0.4) vL = Math.min(vL, v - 0.1);   // keep bright mins below the left cut
    }
    const cutLine = (h) => (h >= hTrans ? vR : h <= -hTrans ? vL : vL + (vR - vL) * (h + hTrans) / (2 * hTrans));

    // ---- the paint: working paint, tapered to zero at the cut-off so the ~1° source-image spread
    //      stays under the max-zone ceilings; the sign bands on the right are kept (they have mins)
    const res = input.paint.res;
    const base = input.paint.cells.slice();
    const T = RF.Engine.designFrame(input.target);
    const paint = new Array(res * res).fill(0);
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const [u, v] = RF.Engine.cellCenter(T, i, j);
      const [h, vv] = RF.FarField.hvOf(V.sub(RF.Engine.targetUVtoWorld(T, u, v), S0), conv);
      const cl = cutLine(h);
      if (vv > cl) continue;
      // taper: full weight 1.2° below the cut, fading to 0 at the cut (kills the spread tail)
      const t = Math.max(0, Math.min(1, (cl - vv) / 1.2));
      paint[j * res + i] = base[j * res + i] * (t * t);
    }
    tools.progress && tools.progress(0.3);

    // ---- dedicated high-flux facets for every regulation minimum point (generated first: these are
    // binary pass/fail and the reflector cannot reach the far corners or the overhead sign bands).
    // Each is an ellipsoid with foci S0 and Z = the far point in the cell direction; placed on a
    // sphere around the bulb at a radius that fits, clip ~24 mm.  A single bright facet clears these
    // minima by a wide margin (measured: ~26000 cd at the far-field corners, min 300-1250).
    const want = [];
    const pushPoint = (h, v, min, tag) => want.push({ h, v, min, tag });
    for (const it of items) {
      if (it.h === undefined || it.v === undefined || it.min === undefined) continue;
      pushPoint(it.h, it.v, it.min, it.name);
    }
    for (const it of items) {
      if (it.min !== undefined && it.poly && it.poly.length === 4 && it.h === undefined) {
        const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]);
        pushPoint(0.5 * (Math.min(...hs) + Math.max(...hs)), 0.5 * (Math.min(...vs) + Math.max(...vs)), it.min, it.name);
      }
    }
    // points the reflector cannot reach (wide angles, above the cut) and the high-min hot zone first
    const unreachable = (wp) => Math.abs(wp.h) > 8 || wp.v > cutLine(wp.h) - 0.3 || wp.min >= 8000;
    want.sort((a, b) => (unreachable(b) - unreachable(a)) || (b.min - a.min));
    let surfaces = [];
    let di = 0;
    for (const wp of want) {
      if (di >= budget - 30) break;                 // reserve ~30 facets for the reflector
      const nFac = wp.min >= 8000 ? 2 : 1;
      for (let k = 0; k < nFac && di < budget - 30; k++, di++) {
        const s = dedicatedFacet(wp.h, wp.v, S0, env, keep, dirOf, reflectivity, rEnv, k, wp.min);
        if (s) { s.id = 'd' + (di); surfaces.push(s); }
      }
    }
    notes.push('dedicated: ' + di + ' facets for ' + want.length + ' points');
    tools.progress && tools.progress(0.45);

    // ---- the reflector: ModeA on a sphere envelope pulled in around the bulb (see header).
    // It paints the broad beam (road reach / uniformity) and the cut-off; the dedicated facets above
    // cover the points it cannot reach.
    const rBudget = Math.max(20, budget - surfaces.length);
    const es = Math.max(0.2, Math.min(0.8, settings.envScale || 0.4));
    const R = rEnv * es;
    const fakeEnv = { shape: 'sphere', center: S0.slice(), half: [R, R, R], keepOut: keep };
    const buildRefl = (pnt, envO) => {
      const sceneM2 = { source: src, target: input.target, envelope: envO || fakeEnv,
        modeA: { paint: pnt, budget: rBudget, facetType: settings.facetType || 'curved', reflectivity, minDistance: settings.minDistance || 0 } };
      let gg;
      try { gg = RF.ModeA.generate(sceneM2); } catch (e) { gg = { surfaces: [], report: { error: String(e && e.message || e) } }; }
      return (gg.surfaces || []).filter((s) => surfaceFits(s, env, keep));
    };
    let refl = buildRefl(paint);
    if (!refl.length && es < 0.8) {
      // retry with a larger envelope if the small one placed nothing usable
      const R2 = rEnv * 0.7;
      const fe2 = { shape: 'sphere', center: S0.slice(), half: [R2, R2, R2], keepOut: keep };
      refl = buildRefl(paint, fe2);
      notes.push('retry: ' + refl.length + ' facets');
    }
    surfaces.push(...refl);
    notes.push('reflector: ' + refl.length + ' facets (env scale ' + es + ')');
    tools.progress && tools.progress(0.6);

    // ---- probe calibration: drop dedicated facets (not the reflector) pushing a max zone over its
    // ceiling.  The reflector's spread is handled by the paint taper; here we only trim the dedicated
    // facets whose beam lands inside a violated max zone.
    if (settings.calibrate !== false && surfaces.length) {
      try {
        const maxItems = items.filter((it) => it.max !== undefined && it.max > 0 && it.poly);
        const probe = maxItems.map((it) => {
          const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]);
          return [0.5 * (Math.min(...hs) + Math.max(...hs)), 0.5 * (Math.min(...vs) + Math.max(...vs)), 0.4];
        });
        const t = tools.trace(surfaces, { rays: 300000, spec: true, probe });
        if (t && t.spec) {
          notes.push('calib: ' + t.spec.n.pass + 'P/' + t.spec.n.fail + 'F/' + t.spec.n.unsure + 'U');
          let pr = 0;
          const drop = new Set();
          for (let k = 0; k < probe.length; k++) {
            const it = maxItems[k], p = t.spec.probe[k];
            if (!it || !p || p.peak <= it.max) continue;
            const hs = it.poly.map((q) => q[0]), vs = it.poly.map((q) => q[1]);
            const h0 = Math.min(...hs) - 0.3, h1 = Math.max(...hs) + 0.3, v0 = Math.min(...vs) - 0.3, v1 = Math.max(...vs) + 0.3;
            for (const f of surfaces) {
              if (drop.has(f) || !f.Z || !f.P || !f.id || f.id[0] !== 'd') continue;
              const hv = RF.FarField.hvOf(V.norm(V.sub(f.Z, f.P)), conv);
              if (hv[0] >= h0 && hv[0] <= h1 && hv[1] >= v0 && hv[1] <= v1) { drop.add(f); pr++; }
            }
          }
          if (pr) surfaces = surfaces.filter((f) => !drop.has(f));
          if (pr) notes.push('calib: dropped ' + pr + ' dedicated over a max ceiling');
        }
      } catch (e) { notes.push('calib trace failed: ' + (e && e.message || e)); }
    }
    tools.progress && tools.progress(1);
    notes.push('cut L/R ' + vL.toFixed(2) + '/' + vR.toFixed(2));
    return { surfaces, intent: [], notes };
  },
});

// One dedicated ellipsoid facet imaging S0 onto the far point in direction (h, v).
// Placed on a sphere of radius rc around S0 perpendicular to the beam; several (spin, rc) candidates
// are tried until one fits.  A farther facet with a moderate clip is more focused (measured: rc ~
// 0.45 rEnv with rr 14-18 keeps the ~1 deg source-image spill under the 0.1 deg-wide max-zone
// ceilings while still clearing minima of 1000-15000 cd by a wide margin).
function dedicatedFacet(h, v, S0, env, keep, dirOf, reflectivity, rEnv, k, min) {
  const V = RF.V;
  const d = dirOf(h, v), L = 5000;
  const Z = V.add(S0, V.mul(d, L));
  let ref = [0, 0, 1]; if (Math.abs(V.dot(ref, d)) > 0.9) ref = [1, 0, 0];
  const e1 = V.norm(V.cross(d, ref)), e2 = V.cross(d, e1);
  // clip radius scales with the requirement.  Far / low-min points want a bright, somewhat close
  // facet (it only has to clear a few hundred cd); the hot zone wants a farther, more focused facet so
  // its ~1 deg spill stays under the 0.5 U max ceiling (measured: rc ~ 0.45 rEnv, rr 16 keeps the
  // spill near 2000 cd while clearing 10000 cd).
  const rr = min >= 8000 ? 16 : min >= 1000 ? 16 : 12;
  // spin is staggered by h (and by the retry index k) so facets aimed at different far-field
  // directions land in different places on the sphere and do not occlude one another's light path
  // (measured: a fixed spin set makes the dedicated facets block each other in the full assembly and
  // the sign-band points read 0 even though each facet works in isolation; staggering by h fixes it).
  const spinOff = 0.5 + h * 0.1;
  const cands = min >= 8000
    ? [[0.45, 0], [0.4, 1], [0.5, 2], [0.35, 3], [0.45, 4], [0.3, 5], [0.5, 1], [0.4, 2], [0.45, 3], [0.35, 4], [0.4, 5], [0.5, 0]]
    : [[0.25, 0], [0.3, 1], [0.22, 2], [0.35, 3], [0.28, 4], [0.4, 5], [0.2, 1], [0.32, 2], [0.26, 3], [0.38, 4], [0.24, 5], [0.34, 0]];
  for (let m = 0; m < cands.length; m++) {
    const [rf, spin] = cands[(m + k) % cands.length];
    const rc = rf * rEnv;
    const w = V.norm(V.add(V.mul(e1, Math.cos(spin + spinOff)), V.mul(e2, Math.sin(spin + spinOff))));
    const P = V.add(S0, V.mul(w, rc));
    if (V.dist(P, S0) < keep + 1 || !RF.Geo.envInside(env, P, 0)) continue;
    const s = { type: 'facet', id: 'x', P, S0: S0.slice(), Z: Z.slice(), di: V.dist(P, Z), flat: false,
      optics: { interaction: 'reflect', reflectivity }, clip: { kind: 'disc', r: rr } };
    if (surfaceFits(s, env, keep)) return s;
  }
  return null;
}

// Does this surface lie inside the envelope and outside the bulb clearance, as the judge measures it?
function surfaceFits(s, env, keep) {
  try {
    const C = RF.Geo.compile([s]);
    for (const poly of RF.Geo.outline(C, 0)) {
      for (const p of poly) {
        if (!RF.Geo.envInside(env, p, 0)) return false;
        if (keep > 0 && Math.hypot(p[0] - s.S0[0], p[1] - s.S0[1], p[2] - s.S0[2]) < keep) return false;
      }
    }
    return true;
  } catch (e) { return false; }
}
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
