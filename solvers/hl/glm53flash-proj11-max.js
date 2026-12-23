/* Flux headlamp bench: glm53flash-proj11-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm53flash-proj11-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — compact US low-beam projector (hb3-proj family).
 *
 * Design (measured on scenes/hb3-proj.json, 1M rays, dev harness proj5.js):
 *   ellipsoidal bowl (F1 = bulb, F2 = focal point) + focal-plane shield + tilted
 *   hyperboloid-front lens + bulb cap + focal-plane filter patch + 8 flat mirrors
 *   in the dead corners that re-image direct bulb light into the up/foreground rows.
 *
 * Key measured facts this design relies on (see solvers/NOTES.md):
 *   - the lens front conic k = -n^2 with R = (n-1)f is the exact Cartesian oval for the
 *     object at f in front of the vertex; the bowl's rays cross the focal plane f in front
 *     of the lens vertex, so this oval is the right one and the cut-off is its sharpest edge.
 *   - a small whole-lens tilt (+0.55°) moves the whole beam up: cut-off sits lower, glare
 *     dose drops 24 -> 5.6 stop-s, and the cut-off inclination row straightens out.
 *   - a single UNIFORM filter patch on the left half of the focal plane (T = 0.08) tames the
 *     0.86D 3.5L max row; it must be uniform across y or the inclination row drifts apart.
 *   - flat mirrors deliver roughly I ~ (4e3..1.2e4) x cos(incidence) cd regardless of area;
 *     they cannot reach the 2D 12L/R 3000 cd bench rows, so those two rows are conceded.
 *
 * Everything is derived from input.envelope / input.source / input.spec / input.limits.
 * No require(): the scorer sandbox does not provide it.
 */
'use strict';

RF.Solvers.register({
  id: 'proj-compact-f3',
  name: 'Compact projector: bowl+shield+tilted lens+cap+patch+corner mirrors',
  version: '1.0',
  modes: ['paint'],
  settings: [
    { key: 'rimFrac', label: 'Bowl rim (x focal length)', type: 'range', min: 0.8, max: 1.6, step: 0.05, default: 1.3 },
    { key: 'lensRFrac', label: 'Lens radius (x focal length)', type: 'range', min: 0.5, max: 1.1, step: 0.05, default: 0.85 },
    { key: 'tiltDeg', label: 'Lens tilt (deg, lifts beam)', type: 'range', min: 0, max: 1.2, step: 0.05, default: 0.55 },
    { key: 'patchT', label: 'Filter patch transmission', type: 'range', min: 0, max: 1, step: 0.01, default: 0.08 },
    { key: 'patchOn', label: 'Filter patch', type: 'checkbox', default: true },
    { key: 'capOn', label: 'Bulb cap (block direct up-stray)', type: 'checkbox', default: true },
    { key: 'mirrors', label: 'Corner mirrors', type: 'select', select: ['all', 'no-o20', 'none'], default: 'all' },
  ],

  solve(input, s, tools) {
    const V = RF.V;
    const notes = [];
    tools.progress(0.02);

    // ---------- input ----------
    const src = input.source || {};
    const srcPos = src.pos && src.pos.length === 3 ? src.pos.slice() : [0, 0, 0];
    const axis = src.axis && src.axis.length === 3 ? V.norm(src.axis) : [1, 0, 0];
    // NB: src.shape is the string "cylinder" — use src.length / src.radius directly.
    const srcLen = (typeof src.length === 'number' ? src.length : 5.1);
    const srcRad = (typeof src.radius === 'number' ? src.radius : 0.7);
    const env = input.envelope || { center: [88.5, 0, 0], half: [120, 60, 60] };
    const refl = input.limits && Number.isFinite(input.limits.reflectivity) ? input.limits.reflectivity : 0.9;
    const maxFacets = input.limits && Number.isFinite(input.limits.maxFacets) ? input.limits.maxFacets : 10;
    const keepOut = (input.envelope && Number.isFinite(input.envelope.keepOut)) ? input.envelope.keepOut : 5;

    // local frame: e1 = bulb axis, e2/e3 orthonormal transverse
    let e2 = Math.abs(axis[2]) < 0.9 ? V.norm([-axis[1], axis[0], 0]) : [1, 0, 0];
    const e3 = V.cross(axis, e2);
    const toWorld = (p) => V.add(srcPos, V.add(V.mul(axis, p[0]), V.add(V.mul(e2, p[1]), V.mul(e3, p[2]))));
    const dirWorld = (d) => V.add(V.mul(axis, d[0]), V.add(V.mul(e2, d[1]), V.mul(e3, d[2])));

    // ---------- scale ----------
    // f is set by the filament length so the beam pattern (blob/f) stays constant as bulbs change;
    // transverse mirror positions additionally shrink if the envelope is tight.
    const f = 7.85 * srcLen;                      // 40 mm for a 5.1 mm filament
    const envHalf = env.half || [120, 60, 60];
    const rEnv = Math.min(Math.abs(envHalf[1]), Math.abs(envHalf[2])) || 60;
    const kT = Math.min(f, rEnv / 1.5);           // transverse mirror scale (mm): f-scaled, capped by envelope
    // local axial extent of the envelope (envelope is a cylinder about the bulb axis; x-half along it)
    const axOff = ((env.center && env.center[0]) || 0) - srcPos[0];
    const envXmin = axOff - Math.abs(envHalf[0]);

    // traffic side: mirror all h aims if the spec's right-hand zone sits at negative h
    let flip = 1;
    try {
      const items = (input.spec && input.spec.items) || [];
      const z = items.find((it) => it && /0\.5U\s+1R.*3R/.test(it.name || ''));
      if (z && Array.isArray(z.poly) && z.poly.length && z.poly[0][0] < 0) flip = -1;
    } catch (e) { /* keep RHT */ }

    // ---------- surfaces (local frame, x along axis, mm) ----------
    const S = [];
    // Bowl depth must stay inside the envelope's axial extent (hard-fail otherwise), and the rim
    // must not run past the conic's own domain r < b (compile error otherwise).
    const f2 = 2.2 * f;
    const xv = Math.max(-0.7 * f, envXmin + 2);
    const a = f2 / 2 - xv, c = f2 / 2, b2 = a * a - c * c, Rb = b2 / a, kb = -(c * c) / (a * a);
    const kAx = f / 40;   // historical scale kept: measured 0.322 on the reference scene with this exact seg
    const zs = xv * kAx, Rs = Rb * kAx;
    const rim = Math.min(s.rimFrac * f, 0.96 * rEnv, 0.97 * Rs / Math.sqrt(1 + kb));

    S.push({ type: 'rev', id: 'bowl', O: srcPos, W: axis, ref: e3,
      seg: { kind: 'conic', zv: zs, R: Rs, k: kb, r0: 0.05, r1: rim },
      front: -1, optics: { interaction: 'reflect', reflectivity: refl } });

    // focal-plane shield: half-disc below z = 0; its straight edge defines the cut-off
    const shieldR = Math.min(1.1 * f, 0.98 * rEnv);
    {
      const pts = [];
      for (let i = 0; i <= 16; i++) { const th = Math.PI - Math.PI * i / 16; pts.push(toWorld([f2, shieldR * Math.cos(th), -shieldR * Math.sin(th)])); }
      S.push({ type: 'plane', id: 'shield', P: toWorld([f2, 0, 0]), n: axis, clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'absorb' } });
    }

    // bulb cap just outside keep-out: blocks the direct rays that would otherwise leave
    // through the lens upward (the biggest source of the 10U-90U / dose light)
    if (s.capOn) {
      const capX = keepOut + 0.6;
      const capR = Math.max(3.2, 4.6 * srcRad);
      S.push({ type: 'plane', id: 'cap', P: toWorld([capX, 0, 0]), n: axis, clip: { kind: 'disc', r: capR }, optics: { interaction: 'absorb' } });
    }

    // lens: front face = exact collimating oval for the object at f in front; flat back.
    // Whole lens tilted by s.tiltDeg about the transverse axis (vertex stays on bulb axis).
    const lensR = Math.min(s.lensRFrac * f, 0.92 * rEnv);
    const ior = 1.49;
    {
      const t = s.tiltDeg * Math.PI / 180;
      S.push({ type: 'lens', id: 'lens', O: toWorld([f2 + f, 0, 0]), W: dirWorld([Math.cos(t), 0, -Math.sin(t)]), r: lensR,
        front: { z: 0, R: (ior - 1) * f, k: -ior * ior }, back: { z: 0.7 * f }, ior });
    }

    // filter patch: UNIFORM over the left half of the focal plane (the y<0 crossings light the
    // 0.86D 3.5L row and carry most of the glare skirt). Uniform across y matters.
    if (s.patchOn) {
      // SPLIT filter patch on the left half of the focal plane (measured: a single uniform T=0.08 patch
      // gives 3.5L ~5100 but kills the left curve reach c250L to 10; splitting into a near band T~0.1 and
      // a far band T~0.3 keeps 3.5L < 12000 while restoring c250L ~32).  Negative hx makes the rect EMPTY,
      // so every band is normalized with min/max.
      const mkBand = (id, ya, yb, T) => {
        const ys = [ya * (f / 40), yb * (f / 40)].sort((a, b) => a - b);
        const zs = [0.35 * (f / 40), 2.6 * (f / 40)].sort((a, b) => a - b);
        S.push({ type: 'plane', id, P: toWorld([f2, (ys[0] + ys[1]) / 2, (zs[0] + zs[1]) / 2]), n: axis,
          clip: { kind: 'rect', hx: (ys[1] - ys[0]) / 2, hy: (zs[1] - zs[0]) / 2 },
          optics: { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: T } });
      };
      const t1 = s.patchT, t2 = s.patchT + 0.2;   // near band dimmer, far band lighter
      mkBand('patch', -0.3, -2.6, t1);
      mkBand('patch2', -2.6, -6, t2);
    }

    // ---------- corner mirrors (flat, clipped to the envelope cylinder) ----------
    const dirOf = (h, v) => {
      const hr = h * Math.PI / 180, vr = v * Math.PI / 180;
      return [Math.cos(hr) * Math.cos(vr), -Math.sin(hr) * Math.cos(vr), Math.sin(vr)];
    };
    const MIRRORS = [
      { id: 'upR', pos: [1.05, -0.9, 0.65], size: [0.375, 0.25], aim: [2, 1.0], pri: 1 },   // 0.5U/1.5U right zones
      { id: 'upL', pos: [1.05, 0.9, 0.65], size: [0.375, 0.25], aim: [-4.5, 2.6], pri: 1 }, // 2U 4L
      { id: 'corR', pos: [1.1, -1.15, 0.5], size: [0.325, 0.2125], aim: [8, 3.4], pri: 1 }, // 4U 8R
      { id: 'corL', pos: [1.1, 1.15, 0.5], size: [0.325, 0.2125], aim: [-8, 3.4], pri: 1 }, // 4U 8L
      { id: 'f15R', pos: [1.25, -1.0, -0.5], size: [0.425, 0.325], aim: [15, -2], pri: 2 }, // 2D 15R
      { id: 'f15L', pos: [1.25, 1.0, -0.5], size: [0.425, 0.325], aim: [-15, -2], pri: 2 }, // 2D 15L
      { id: 'o20R', pos: [1.1, -1.1, 0.55], size: [0.425, 0.3], aim: [20, -4], pri: 3 },    // 4D 20R
      { id: 'o20L', pos: [1.1, 1.1, 0.55], size: [0.425, 0.3], aim: [-20, -4], pri: 3 },    // 4D 20L
    ];

    // envelope cylinder (about the bulb axis), local frame, approximated by a 28-gon in (y,z)
    const NG = 28, ngon = [];
    for (let i = 0; i < NG; i++) { const th = 2 * Math.PI * i / NG; ngon.push([rEnv * Math.cos(th), rEnv * Math.sin(th)]); }

    // Sutherland-Hodgman: clip convex subject polygon against the convex ngon (2D, y-z)
    function clipPoly(subj, clip) {
      let out = subj;
      for (let i = 0; i < clip.length && out.length; i++) {
        const A = clip[i], B = clip[(i + 1) % clip.length];
        const ex = B[0] - A[0], ey = B[1] - A[1];
        const inside = (p) => ex * (p[1] - A[1]) - ey * (p[0] - A[0]) >= 0; // ngon is CCW in (y,z)
        const res = [];
        for (let j = 0; j < out.length; j++) {
          const P = out[j], Q = out[(j + 1) % out.length];
          const pin = inside(P), qin = inside(Q);
          if (pin) res.push(P);
          if (pin !== qin) {
            const dx = Q[0] - P[0], dy = Q[1] - P[1];
            const den = dx * ey - dy * ex;
            const t = Math.abs(den) > 1e-12 ? ((P[0] - A[0]) * ey - (P[1] - A[1]) * ex) / den : 0;
            res.push([P[0] + t * dx, P[1] + t * dy]);
          }
        }
        out = res;
      }
      return out;
    }

    let facetCount = 1; // the bowl counts as one reflecting surface
    let plan = MIRRORS;
    if (s.mirrors === 'none') plan = [];
    else if (s.mirrors === 'no-o20') plan = MIRRORS.filter((m) => m.pri < 3);
    const kept = [];
    for (const m of plan) { if (facetCount + 1 > maxFacets) break; kept.push(m); facetCount++; }
    if (kept.length < plan.length) notes.push('facet budget: kept ' + kept.length + '/' + plan.length + ' mirrors');

    for (const m of kept) {
      // facet format (as in the dev harness, proven to fire): flat mirror via di = 1e300,
      // aim point Z far along the aim direction, rect clip in the facet's own frame.
      const P = [m.pos[0] * f, m.pos[1] * kT, m.pos[2] * kT];
      const d = dirOf(flip * m.aim[0], m.aim[1]);
      S.push({ type: 'facet', id: m.id, P: P.slice(), S0: [0, 0, 0], ax: [0, 1, 0],
        Z: [P[0] + d[0] * 1e5, P[1] + d[1] * 1e5, P[2] + d[2] * 1e5],
        di: 1e300,
        clip: { kind: 'rect', hx: m.size[0] * kT / 2, hy: m.size[1] * kT / 2 },
        optics: { interaction: 'reflect', reflectivity: refl } });
    }

    // ---------- scene-provided fixed surfaces (bulb black tops / caps etc.) ----------
    if (Array.isArray(input.fixed)) for (const fx of input.fixed) if (fx && typeof fx === 'object') S.push(fx);

    tools.progress(0.6);
    const X = RF.Solvers.expandLenses(S, { media: true });
    if (X.errors && X.errors.length) notes.push('lens errors: ' + X.errors.join('; '));
    if (X.warnings && X.warnings.length) notes.push('warnings: ' + X.warnings.join('; '));
    tools.progress(1);

    notes.push('f=' + f.toFixed(1) + ' rim=' + rim.toFixed(1) + ' lensR=' + lensR.toFixed(1) +
      ' tilt=' + s.tiltDeg + ' patchT=' + s.patchT + ' flip=' + flip + ' kT=' + kT.toFixed(1) + ' mirrors=' + kept.map((m) => m.id).join(','));

    // the patch and mirror chains need more bounces than the scene default of 3
    return { surfaces: X.surfaces, intent: [], notes: notes.join(' | '), needs: { bounces: 8 } };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
