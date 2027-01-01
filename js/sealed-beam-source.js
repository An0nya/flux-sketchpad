/* sealed-beam-source.js — SB2 mounting and H4 parts, shared by the page, CLI and solver worker.
 * Uses existing scene.source fields and ordinary surfaces; no scene/solver format extension.
 * R37 constraints vs assumed shape: docs/sealed-beam-v2.md. */
(function (root) {
  'use strict';
  const RF = root.RF, V = RF.V, D2R = Math.PI / 180;
  const ABSORB = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
  const glassOf = (ior) => ({ interaction: 'refract', reflectivity: 0.9, ior, fresnelT: 0.96, twoSided: false });
  const LAMPS = { '7': { r: 85, f: 25, label: '7" round (6014 / H6024 family)' }, '5.75': { r: 69.5, f: 20, label: '5¾" round (4000 family)' } };
  function layout(input, s) {
    const lamp = LAMPS[s.lamp] || LAMPS['7'], src = input.source, S = src.pos.slice();
    const low = s.beam === 'low', f = s.focal > 0 ? s.focal : lamp.f;
    const offset = low ? [s.lowFwd, s.lowLeft, s.lowUp] : [0, 0, 0];
    const F = s.mount === 'follow' ? V.sub(S, offset) : [s.focusX, s.focusY, s.focusZ];
    const designS = s.mount === 'follow' ? S : V.add(F, offset);
    const a = lamp.r, vx = F[0] - f, depth = a * a / (4 * f), xin = vx + depth;
    const env = input.envelope && input.envelope.center && input.envelope.half ? { c0: input.envelope.center[0], h0: input.envelope.half[0] } : null;   // the envelope's far end along x bounds the lens thickness
    return { lamp, f, F, S: designS, actual: S, a, vx, depth, xin, low, env };
  }
  const ACTIVE = { low: [31.25, 0.6], high: [24.55, -0.8] };   // filament centres from the reference plane: 28.5 + 5.5/2, and 28.5 - 1.7 - 4.5/2 (H4/3: IC is the passing filament, IR the driving one)
  // Axial spans from the reference plane (mm), read off sheets H4/1-4; ASSUMED where R37 leaves the shape free.
  const GLASS = { x0: 14, x1: 45 }, CUP = { x0: 26.9, x1: 37.5 };
  const tipStart = (R) => 28.95 + R / Math.tan(40 * D2R);   // H4/2: seen from 28.95 mm on the axis, the black top may hide at most a 40° half-angle
  const activeOf = (src, s) => ACTIVE[/-high$/.test(src.preset || '') ? 'high' : /-low$/.test(src.preset || '') ? 'low' : s.beam];
  const isH4 = (src, s) => s.assembly === 'h4' || (s.assembly === 'auto' && /^h4-assembly-/.test(src.preset || ''));
  // how far ahead of the lit filament's centre the bulb ends (mm); 0 = no bulb there
  const frontOf = (src, s) => isH4(src, s) && (s.bulbGlass || s.bulbTip) ? GLASS.x1 + 0.01 - activeOf(src, s)[0] : 0;
  function bulbSurfaces(src, s) {
    if (!isH4(src, s)) return [];
    const { a, u, v } = RF.Source.frame(src), active = activeOf(src, s);
    const O = V.sub(src.pos, V.add(V.mul(a, active[0]), V.mul(v, active[1]))), at = (x, y, z) => V.add(O, V.add(V.mul(a, x), V.add(V.mul(u, y), V.mul(v, z))));
    const surf = [], R = s.bulbRadius, wall = s.bulbWall, ri = R - wall, glass = glassOf(s.bulbIor);
    const tube = (id, r, x0, x1, front, optics) => surf.push({ type: 'rev', id: 'sb2_bulb_' + id, O, W: a, ref: u, seg: { kind: 'line', z0: x0, r0: r, z1: x1, r1: r }, front, optics });
    const disc = (id, x, r, n, optics) => surf.push({ type: 'plane', id: 'sb2_bulb_' + id, P: at(x, 0, 0), n: V.mul(a, n), clip: { kind: 'disc', r }, optics });
    const { x0: gx0, x1: gx1 } = GLASS;
    if (s.bulbGlass) {
      tube('glass_outer', R, gx0, gx1, -1, glass); tube('glass_inner', ri, gx0, gx1 - wall, 1, glass);
      disc('glass_front_outer', gx1, R, 1, glass); disc('glass_front_inner', gx1 - wall, ri, -1, glass);
      // Rear annulus closes the shell; the central stem/holder is opaque (shape ASSUMED).
      surf.push({ type: 'rev', id: 'sb2_bulb_glass_back', O, W: a, ref: u, seg: { kind: 'line', z0: gx0, r0: ri, z1: gx0, r1: R }, front: -1, optics: glass });
      disc('stem', gx0, ri, -1, ABSORB);
    }
    if (s.bulbTip) { tube('tip_side', R + 0.01, tipStart(R), gx1 + 0.01, 1, ABSORB); disc('tip_front', gx1 + 0.01, R + 0.01, 1, ABSORB); }
    if (s.bulbCup) {
      // H4/3-4: a trough under the passing filament. Its closed, rounded end points at the cap, its front end is open towards the tip,
      // its rims lie in plane HH, and the rim on the vehicle's LEFT is 15° lower (the kick-up on the right of a right-hand-traffic beam).
      // Radius, length and end form ASSUMED (read off the drawing). Both beams keep the same physical cup.
      const r = s.cupRadius, xc = CUP.x0 + r, T = 12, K = 4, t = (i) => (15 + 165 * i / T) * D2R, rim = (i) => at(CUP.x1, r * Math.cos(t(i)), -r * Math.sin(t(i)));
      const P = (i, k) => { const e = Math.PI / 2 * k / K, q = k === K ? 0 : r * Math.cos(e); return at(xc - r * Math.sin(e), q * Math.cos(t(i)), -q * Math.sin(t(i))); };   // k = 0: where the end starts to close; K: its pole
      const patch = (id, pts) => surf.push({ type: 'plane', id: 'sb2_bulb_cup' + id, P: pts[0], n: V.norm(V.cross(V.sub(pts[1], pts[0]), V.sub(pts[2], pts[0]))), clip: { kind: 'poly', pts3: pts }, optics: ABSORB });
      for (let i = 0; i < T; i++) {
        patch(i, [rim(i), P(i, 0), P(i + 1, 0), rim(i + 1)]);
        for (let k = 0; k < K; k++) patch('_end' + i + '_' + k, k === K - 1 ? [P(i, k), P(i, K), P(i + 1, k)] : [P(i, k), P(i, k + 1), P(i + 1, k + 1), P(i + 1, k)]);
      }
    }
    return surf;
  }
  const POSE_KEYS = ['sourceFwd', 'sourceLeft', 'sourceUp', 'sourceAz', 'sourceEl', 'sourceRoll'];
  function poseOf(scene, s) {
    const F = layout({ source: scene.source, envelope: scene.envelope }, s).F, d = V.sub(scene.source.pos, F), ae = V.toAzEl(scene.source.axis);
    return { sourceFwd: d[0], sourceLeft: d[1], sourceUp: d[2], sourceAz: ae[0], sourceEl: ae[1], sourceRoll: scene.source.roll || 0 };
  }
  // UI/CLI helper, outside solve: edits existing scene.source fields, never a new solver output/API field.
  function adjustSource(scene, s, changed) {
    if (s.mount === 'follow' && (changed || []).some((k) => POSE_KEYS.slice(0, 3).includes(k))) throw new Error('Filament offsets require fixed mounting; in follow mode edit the ordinary Source position.');
    const keys = changed || [], pose = Object.assign(poseOf(scene, s), Object.fromEntries(POSE_KEYS.filter((k) => keys.includes(k)).map((k) => [k, s[k]])));
    if (keys.includes('sourceModel') || keys.includes('beam')) {
      const id = s.sourceModel === 'sealed' ? 'sealed-beam-assumed-' + s.beam : s.sourceModel === 'h4' ? 'h4-assembly-' + s.beam : null;
      if (id) {
        const src = scene.source, keepMount = keys.includes('beam') && s.sourceModel === 'h4' && /^h4-assembly-/.test(src.preset || '');
        const old = keepMount ? { pos: src.pos.slice(), axis: src.axis.slice(), roll: src.roll || 0, fr: RF.Source.frame(src), active: activeOf(src, s) } : null;
        RF.SourcePresets.apply(src, id);
        if (old) {
          // Select the other filament inside the SAME mounted bulb, rather than translating the entire assembly.
          src.axis = old.axis; src.roll = old.roll;
          const active = activeOf(src, s), d = V.add(V.mul(old.fr.a, active[0] - old.active[0]), V.mul(old.fr.v, active[1] - old.active[1]));
          src.pos = V.add(old.pos, d); Object.assign(pose, poseOf(scene, s));
        } else { const ae = V.toAzEl(src.axis); pose.sourceAz = ae[0]; pose.sourceEl = ae[1]; pose.sourceRoll = 0; }
      }
      for (const k of POSE_KEYS) if (keys.includes(k)) pose[k] = s[k];
    }
    const F = layout({ source: scene.source, envelope: scene.envelope }, s).F;
    scene.source.pos = V.add(F, [pose.sourceFwd, pose.sourceLeft, pose.sourceUp]);
    scene.source.axis = V.fromAzEl(pose.sourceAz, pose.sourceEl); scene.source.roll = pose.sourceRoll;
    Object.assign(s, pose);
    return pose;
  }
  function replaceBulb(scene, s) {
    const a = scene.groups.A.surfaces;
    if (!a.some((f) => f.id === 'sb_reflector')) return false;
    scene.groups.A.surfaces = a.filter((f) => !f.id.startsWith('sb2_bulb_')).concat(bulbSurfaces(scene.source, s));
    return true;
  }

  // scene hook for sealed-beam-v2 (RF.Solvers.prepareScene, SOLVER_API.md): source pose / bulb settings edit scene.source before a solve or retrace
  RF.SolverHooks = RF.SolverHooks || {}; RF.SolverHooks['sealed-beam-v2'] = { prepareScene: (scene, settings, setKeys) => adjustSource(scene, settings, setKeys) };
  RF.SealedBeamSource = { layout, isH4, bulbSurfaces, frontOf, POSE_KEYS, poseOf, adjustSource, replaceBulb };
})(typeof globalThis !== 'undefined' ? globalThis : this);
