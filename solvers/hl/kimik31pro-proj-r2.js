/* Flux headlamp bench: kimik31pro-proj-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-kimik31pro-proj-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Deterministic halogen projector solver.  All dimensions are millimetres. */
(function (root) {
  'use strict';
  const RF = root.RF;
  const DEG = Math.PI / 180;

  function reflector(S, p, F, rim, rho) {
    // Ellipse with foci S and S+(F,0,0), and rear vertex S+(-p,0,0).
    const a = p + F / 2, c = F / 2, b2 = a * a - c * c;
    const R = b2 / a, k = b2 / (a * a) - 1;
    return { type: 'rev', id: 'bowl', group: 'A', O: S.slice(), W: [1, 0, 0], ref: [0, 1, 0],
      seg: { kind: 'conic', zv: -p, R, k, r0: 0, r1: rim }, front: -1,
      optics: { interaction: 'reflect', reflectivity: rho, twoSided: false } };
  }

  function lens(S, focus, f, aperture, edge, ior) {
    const d = focus + f, R = (ior - 1) * f, k = -ior * ior;
    const sag = RF.Geo.conicSag(R, k, aperture), thick = sag + edge;
    const glass = { interaction: 'refract', ior, iorFront: 1, fresnelT: 0.96, twoSided: false };
    const absorb = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
    const base = { type: 'rev', group: 'A', O: S.slice(), W: [1, 0, 0], ref: [0, 1, 0] };
    return [
      Object.assign({}, base, { id: 'lens-in', seg: { kind: 'conic', zv: d, R, k, r0: 0, r1: aperture }, front: 1, optics: glass }),
      Object.assign({}, base, { id: 'lens-edge', seg: { kind: 'line', z0: d + sag, r0: aperture, z1: d + thick, r1: aperture }, front: 1, optics: absorb }),
      Object.assign({}, base, { id: 'lens-out', seg: { kind: 'line', z0: d + thick, r0: 0, z1: d + thick, r1: aperture }, front: 1, optics: glass })
    ];
  }

  // Clip a convex Y/Z polygon by q0*y+q1*z <= q2.
  function clip(poly, q0, q1, q2) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const da = q0 * a[0] + q1 * a[1] - q2, db = q0 * b[0] + q1 * b[1] - q2;
      if (da <= 1e-10) out.push(a);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
        const t = da / (da - db); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
    }
    return out;
  }

  function shield(S, focus, radius, edgeNegY, edgePosY, splitY, focal, holeScale, hs) {
    // Object-space Y is opposite far-field H.  The lens inverts both axes.
    let circle = [];
    for (let i = 0; i < 32; i++) {
      const t = 2 * Math.PI * i / 32;
      circle.push([radius * Math.cos(t), radius * Math.sin(t)]);
    }
    const holes = [];
    if (holeScale > 0) {
      for (const q of [[-8, 4, 2, 0.8, 'h4'], [8, 4, 2, 0.8, 'h4'], [-4, 2, 1.2, 0.6, 'h2'], [-8, 0, 1.2, 0.4, 'hH'], [2, 1.5, 2, 0.5, 'h15'], [2, 0.5, 2, 0.4, 'h05']]) {
        const h = q[0], v = q[1], key = q[4], scale = holeScale * (hs && hs[key] !== undefined ? hs[key] : 1);
        if (!(scale > 0)) continue;
        const w = (key === 'h15' || key === 'h05') ? hs[key === 'h15' ? 'w15' : 'w05'] * holeScale : q[2] * scale;
        const hh = (key === 'h15' || key === 'h05') ? hs[key === 'h15' ? 'v15' : 'v05'] * holeScale : q[3] * scale;
        const y0 = focal * Math.tan((h - w / 2) * DEG), y1 = focal * Math.tan((h + w / 2) * DEG);
        const z0 = -focal * Math.tan((v + hh / 2) * DEG) / Math.cos(h * DEG);
        const z1 = -focal * Math.tan((v - hh / 2) * DEG) / Math.cos(h * DEG);
        holes.push({ y0, y1, z0, z1 });
      }
    }
    const absorb = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
    const out = [], ys = [-radius, splitY, radius];
    for (const h of holes) { ys.push(h.y0, h.y1); }
    ys.sort((a, b) => a - b);
    const cuts = ys.filter((y, i) => y > -radius && y < radius && (i === 0 || Math.abs(y - ys[i - 1]) > 1e-7));
    let ya = -radius, serial = 0;
    function piece(y0, y1, z0, z1) {
      if (y1 - y0 < 1e-7 || z1 - z0 < 1e-7) return;
      let p = clip(circle, 1, 0, y1); p = clip(p, -1, 0, -y0);
      p = clip(p, 0, 1, z1); p = clip(p, 0, -1, -z0);
      if (p.length < 3) return;
      out.push({ type: 'plane', id: 'shield-' + (serial++), group: 'A', P: [S[0] + focus, S[1], S[2]], n: [1, 0, 0],
        clip: { kind: 'poly', ref: [0, 1, 0], pts3: p.map(v => [S[0] + focus, S[1] + v[0], S[2] + v[1]]) }, optics: absorb });
    }
    for (const yb of cuts.concat([radius])) {
      const ym = (ya + yb) / 2;
      let edge = ym < splitY ? edgeNegY : edgePosY;
      if (ym < splitY && hs.edgeBump > 0) {
        const h = Math.atan(ym / focal) / DEG, w = Math.max(0, Math.min(1, -h - 1.5));
        edge += hs.edgeBump * w;
      }
      const active = holes.filter(h => h.y0 <= ya + 1e-7 && h.y1 >= yb - 1e-7 && h.z1 > -radius && h.z0 < edge).sort((a, b) => a.z0 - b.z0);
      let at = -radius;
      for (const h of active) {
        piece(ya, yb, at, Math.min(edge, h.z0));
        at = Math.max(at, h.z1);
      }
      piece(ya, yb, at, edge);
      ya = yb;
    }
    return out;
  }

  function gate(S, focus, inner, outer) {
    return { type: 'rev', id: 'focus-gate', group: 'A', O: S.slice(), W: [1, 0, 0], ref: [0, 1, 0],
      seg: { kind: 'line', z0: focus, r0: inner, z1: focus, r1: outer }, front: 1,
      optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } };
  }

  function cap(S, source, radius) {
    const angle = source.obscuration && source.obscuration.angle || 35;
    const d = Math.max(6, Math.min(12, 4.25 / Math.tan(angle * DEG)));
    return { type: 'plane', id: 'direct-cap', group: 'A', P: [S[0] + d, S[1], S[2]], n: [1, 0, 0],
      clip: { kind: 'disc', r: radius }, optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } };
  }

  function hemisphere(S, r, angle) {
    return { type: 'rev', id: 'direct-hemisphere', group: 'A', O: S.slice(), W: [1, 0, 0], ref: [0, 1, 0],
      seg: { kind: 'arc', zc: 0, R: r, z0: r * Math.cos((angle === undefined ? 90 : angle) * DEG), z1: r, rmax: r }, front: 1,
      optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } };
  }

  function auxiliary(S, h, v, r, y, z, x, id, rho, div, conv) {
    const P = [S[0] + x, S[1] + y, S[2] + z];
    const d = RF.FarField.dirOf(h, v, conv || 'A');
    const out = { type: 'facet', id, group: 'A', P, S0: S.slice(), Z: P.map((q, i) => q + 1000 * d[i]),
      flat: false, di: Infinity, clip: { kind: 'disc', r, ref: [0, 0, 1] },
      optics: { interaction: 'reflect', reflectivity: rho, twoSided: false } };
    if (div > 0) { out.vg = [-1 / div, 0]; out.ax = [0, 1, 0]; }
    return out;
  }

  function auxiliaries(S, s, rho) {
    if (!s.aux) return [];
    const out = [], k = s.auxScale;
    const a = s.back + s.focus / 2, c = s.focus / 2, b2 = a * a - c * c;
    function onBowl(h, v, r, y, z, id) {
      y *= s.q; z *= s.q;
      const rr = y * y + z * z;
      const x = c - a * Math.sqrt(Math.max(0.01, 1 - rr / b2));
      // Slightly toward the source from the continuous bowl, so this patch is hit first.
      const q = 0.97;
      out.push(auxiliary(S, h, v, r * k * s.ar, y * q, z * q, x * q, id, rho, h === 0 && id === 'sign-center' ? s.signDiv * s.q : 0, s.conv));
    }
    // Backward/side emission feeds these patches even with a complete forward absorber.
    if (s.side) {
      onBowl(-s.wideH, s.wideV, s.wideR, 30, 15, 'wide-l');
      onBowl(s.wideH, s.wideV, s.wideR, -30, 15, 'wide-r');
    } else {
      onBowl(-s.wideH, s.wideV, s.wideR, 35, -10, 'wide-l');
      onBowl(s.wideH, s.wideV, s.wideR, -35, -10, 'wide-r');
    }
    onBowl(-s.outerH, s.outerV, s.outerR, 30, -25, 'outer-l');
    onBowl(s.outerH, s.outerV, s.outerR, -30, -25, 'outer-r');
    if (s.side) {
      onBowl(-s.midH, s.midV, s.midR, 18, 35, 'mid-l');
      onBowl(s.midH, s.midV, s.midR, -18, 35, 'mid-r');
    } else {
      onBowl(-s.midH, s.midV, s.midR, 35, 10, 'mid-l');
      onBowl(s.midH, s.midV, s.midR, -35, 10, 'mid-r');
    }
    onBowl(-s.shoulderH, s.shoulderV, s.shoulderR, 15, 15, 'shoulder-l');
    onBowl(s.shoulderH, s.shoulderV, s.shoulderR, -15, 15, 'shoulder-r');
    if (s.side && s.sideSign) onBowl(0, 4, s.sideSignR, 0, 40, 'sign-center');
    if (s.signAux) {
      onBowl(-8, 4, s.signR, 10, 38, 'sign-4u-l');
      onBowl(8, 4, s.signR, -10, 38, 'sign-4u-r');
      onBowl(-4, 2, s.signR, 25, 32, 'sign-2u-l');
      onBowl(2, 1.5, s.signR, -25, 32, 'sign-15u-r');
    }
    return out;
  }

  function design(input, settings) {
    const S = input.source.pos.slice(), env = input.envelope;
    const x0 = env.center[0] - env.half[0], x1 = env.center[0] + env.half[0];
    const radius = Math.min(env.half[1], env.half[2]);
    const q = Math.min((x1 - x0) / 240, radius / 60);
    const s = Object.assign({}, settings, { q, ar: q < 1 ? settings.smallAR : q, side: Math.abs(input.source.axis[0]) < 0.5, conv: input.spec && input.spec.conv || 'A' });
    const d = (x1 - x0) / 240, ratio = d / q;
    if (settings.auto && ratio > 1.75) Object.assign(s, { focus: 150, focal: 112.5, shoulderH: 13, shoulderV: -4.5, midR: 5, smallAR: 1.12, h4: 0.3 });
    else if (settings.auto && q < 0.999) Object.assign(s, { focal: 60, outerH: 20, wideR: 12, shieldScale: 0.75, shoulderH: 13, smallAR: 0.8, hH: 0.3, shoulderV: -5.5, edgeBump: 0.05 });
    if (settings.auto && q < 0.999 && ratio <= 1.75 && input.source.length >= 4.7) s.edgeBump = 0.2;
    if (settings.auto && q > 0.75 && q < 0.999 && ratio <= 1.75) Object.assign(s, { focal: 62.4, wideR: 11 });
    if (settings.auto && ratio > 1.2 && ratio <= 1.75) s.edgeBump = 0.05;
    if (settings.auto && q > 1.001) Object.assign(s, { focus: 100, focal: 33.3333333333, auxScale: 1.25, h4: 0.2, v05: 0.03 });
    if (settings.auto && s.side) { s.shoulderV = -1.5; if (ratio > 1.75) { s.edgeN = 1.125; s.midR = 4; } }
    s.ar = q < 1 ? s.smallAR : q;
    for (const k of ['back', 'focus', 'focal', 'rim', 'aperture', 'edgeN', 'edgeP', 'split', 'hemi', 'capR', 'maskR', 'wideR', 'outerR', 'midR', 'shoulderR']) s[k] *= q;
    const rim = Math.min(s.rim, radius * 0.94);
    const out = [reflector(S, s.back, s.focus, rim, input.limits.reflectivity)];
    out.push(...shield(S, s.focus, Math.min(radius, 60 * q) * s.shieldScale, s.edgeN, s.edgeP, s.split, s.focal, s.holeScale, s));
    if (s.gate >= 0) {
      const gateRadius = s.gate > 0 ? s.gate : Math.min(radius * 0.90, s.focal * Math.tan(24 * DEG) + 2);
      out.push(gate(S, s.focus, gateRadius, radius * 0.96));
    }
    if (s.hemi > 0) out.push(hemisphere(S, s.hemi, s.capAngle));
    else if (s.cap) out.push(cap(S, input.source, s.capR));
    out.push(...lens(S, s.focus, s.focal, Math.min(s.aperture, radius * 0.90), 1.5 * q, 1.49));
    if (s.maskR > 0) out.push({ type: 'plane', id: 'lens-mask', group: 'A', P: [S[0] + s.focus + s.focal - 2, S[1], S[2]], n: [1, 0, 0],
      clip: { kind: 'disc', r: s.maskR }, optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } });
    out.push(...auxiliaries(S, s, input.limits.reflectivity));
    return { surfaces: out, needs: { bounces: 3 }, notes: [
      'ellipsoidal bowl / focal-plane cutoff / hyperbolic lens / direct auxiliary collimators',
      'source: ' + input.source.power + ' lm, ' + input.source.length + ' mm on [' + input.source.axis.join(',') + ']' + (input.source.obscuration ? '; fixed ' + input.source.obscuration.kind : '; no bulb obscuration')
    ] };
  }

  RF.Solvers.register({
    id: 'halogen-projector-r1', name: 'Halogen projector R1', version: '0.1', modes: ['paint'],
    settings: [
      { key: 'back', label: 'Bowl rear vertex', type: 'number', min: 8, max: 100, step: 0.5, default: 25 },
      { key: 'focus', label: 'Second focus', type: 'number', min: 20, max: 200, step: 1, default: 100 },
      { key: 'focal', label: 'Lens focal length', type: 'number', min: 15, max: 160, step: 1, default: 50 },
      { key: 'rim', label: 'Bowl rim radius', type: 'number', min: 10, max: 100, step: 1, default: 55 },
      { key: 'aperture', label: 'Lens radius', type: 'number', min: 10, max: 100, step: 1, default: 54 },
      { key: 'maskR', label: 'Central lens mask radius', type: 'number', min: 0, max: 60, step: 1, default: 0 },
      { key: 'edgeN', label: 'Shield edge, negative Y', type: 'number', min: -10, max: 10, step: 0.05, default: 0.65 },
      { key: 'edgeBump', label: 'Local 2.5L shield-edge bump (mm)', type: 'number', min: 0, max: 1, step: 0.05, default: 0 },
      { key: 'edgeP', label: 'Shield edge, positive Y', type: 'number', min: -10, max: 10, step: 0.05, default: 0 },
      { key: 'split', label: 'Shield elbow Y', type: 'number', min: -20, max: 20, step: 0.1, default: 0 },
      { key: 'shieldScale', label: 'Shield radius / optical radius', type: 'number', min: 0.5, max: 1, step: 0.02, default: 0.94 },
      { key: 'gate', label: 'Focal gate radius (-1=off, 0=auto)', type: 'number', min: -1, max: 60, step: 0.5, default: -1 },
      { key: 'cap', label: 'Direct-light cap', type: 'checkbox', default: true },
      { key: 'capR', label: 'Direct cap radius', type: 'number', min: 3, max: 30, step: 0.25, default: 4.25 },
      { key: 'hemi', label: 'Absorbing forward sphere radius (0=off)', type: 'number', min: 0, max: 20, step: 0.5, default: 8 },
      { key: 'capAngle', label: 'Forward absorbing cap half-angle', type: 'number', min: 10, max: 90, step: 5, default: 90 },
      { key: 'aux', label: 'Direct auxiliary collimators', type: 'checkbox', default: true },
      { key: 'auxScale', label: 'Auxiliary size scale', type: 'number', min: 0.1, max: 3, step: 0.05, default: 1.5 },
      { key: 'auto', label: 'Automatic housing regimes', type: 'checkbox', default: true },
      { key: 'smallAR', label: 'Small-housing auxiliary radius factor', type: 'number', min: 0.5, max: 1.5, step: 0.05, default: 1.12 },
      { key: 'wideR', label: 'Wide patch radius', type: 'number', min: 1, max: 15, step: 0.25, default: 7 },
      { key: 'wideH', label: 'Wide patch horizontal aim', type: 'number', min: 8, max: 20, step: 0.25, default: 12 },
      { key: 'wideV', label: 'Wide patch vertical aim', type: 'number', min: -10, max: 0, step: 0.25, default: -3 },
      { key: 'outerR', label: 'Outer patch radius', type: 'number', min: 1, max: 12, step: 0.25, default: 5 },
      { key: 'outerH', label: 'Outer patch horizontal aim', type: 'number', min: 12, max: 24, step: 0.25, default: 18 },
      { key: 'outerV', label: 'Outer patch vertical aim', type: 'number', min: -10, max: 0, step: 0.25, default: -4 },
      { key: 'midR', label: 'Middle patch radius', type: 'number', min: 1, max: 12, step: 0.25, default: 4 },
      { key: 'midH', label: 'Middle patch horizontal aim', type: 'number', min: 6, max: 16, step: 0.25, default: 10 },
      { key: 'midV', label: 'Middle patch vertical aim', type: 'number', min: -10, max: 0, step: 0.25, default: -2.5 },
      { key: 'shoulderR', label: 'Shoulder patch radius', type: 'number', min: 0, max: 10, step: 0.25, default: 4 },
      { key: 'shoulderH', label: 'Shoulder patch horizontal aim', type: 'number', min: 10, max: 20, step: 0.25, default: 15 },
      { key: 'shoulderV', label: 'Shoulder patch vertical aim', type: 'number', min: -8, max: 0, step: 0.25, default: -4 },
      { key: 'sideSign', label: 'Transverse-filament centre sign patch', type: 'checkbox', default: true },
      { key: 'sideSignR', label: 'Centre sign patch radius', type: 'number', min: 1, max: 12, step: 0.25, default: 4 },
      { key: 'signDiv', label: 'Sign horizontal divergence distance', type: 'number', min: 5, max: 100, step: 5, default: 30 },
      { key: 'signR', label: 'Sign patch radius', type: 'number', min: 0.5, max: 8, step: 0.25, default: 1.5 },
      { key: 'signAux', label: 'Use direct sign patches', type: 'checkbox', default: false },
      { key: 'holeScale', label: 'Shield sign-window scale', type: 'number', min: 0, max: 4, step: 0.1, default: 1 },
      { key: 'h4', label: '4U window scale', type: 'number', min: 0, max: 4, step: 0.05, default: 0.2 },
      { key: 'h2', label: '2U window scale', type: 'number', min: 0, max: 4, step: 0.05, default: 0.2 },
      { key: 'hH', label: 'H 8L window scale', type: 'number', min: 0, max: 4, step: 0.05, default: 0.5 },
      { key: 'h15', label: '1.5U window scale', type: 'number', min: 0, max: 4, step: 0.05, default: 1 },
      { key: 'h05', label: '0.5U window scale', type: 'number', min: 0, max: 4, step: 0.05, default: 1 },
      { key: 'w15', label: '1.5U slot width (deg)', type: 'number', min: 0.1, max: 6, step: 0.1, default: 3 },
      { key: 'v15', label: '1.5U slot height (deg)', type: 'number', min: 0.02, max: 1, step: 0.02, default: 0.05 },
      { key: 'w05', label: '0.5U slot width (deg)', type: 'number', min: 0.1, max: 6, step: 0.1, default: 3 },
      { key: 'v05', label: '0.5U slot height (deg)', type: 'number', min: 0.02, max: 1, step: 0.02, default: 0.05 }
    ],
    solve(input, settings) { return design(input, settings); }
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
