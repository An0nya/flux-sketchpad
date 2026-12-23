/* Flux headlamp bench: kimik31pro-proj's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-kimik31pro-proj--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Deterministic halogen projector: ellipsoid, graded cutoff shield, zoned toric lens. */
(function () {
  'use strict';
  const V = RF.V;
  const ABSORB = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
  const GLASS = { interaction: 'refract', reflectivity: 0.9, ior: 1.49, fresnelT: 1, twoSided: false };

  function design(input, settings) {
    settings = settings || {};
    const source = input.source, env = input.envelope, src = source.pos.slice();
    const spec = input.spec || {};
    const filamentLength = source.length || 5.1, filamentRadius = source.radius || 0.7;
    const obscuration = source.obscuration || 0;
    const back = src[0] - (env.center[0] - env.half[0]);
    const front = env.center[0] + env.half[0] - src[0];
    const depth = back + front, radius = Math.min(env.half[1], env.half[2]);
    // All reference dimensions are measured from the filament, not from world zero.
    const scale = Math.max(0.40, Math.min(1.5, radius / 60, depth / 240, back / 31.5));
    const curve = Math.pow(scale, -0.5);
    const transverse = Math.abs(source.axis[0]) < 0.5;
    const val = (key, fallback) => settings[key] === undefined ? fallback : settings[key];
    const f2 = val('f2', 70) * scale, rear = val('rear', -25) * scale;
    const focal = 50 * scale, aperture = Math.min(55 * scale, radius - 0.5);
    const cyl = val('cyl', 0.015) * curve, coreCyl = val('coreCyl', 0.015) * curve;
    const midCyl = val('cylY', 0.001) * curve, midZV = val('zVertex', 40) * scale;
    const coreTilt = val('coreTilt', 0);
    const coreTiltY = val('coreTiltY', transverse ? 0.12 : (scale > 1.15 ? 0.12 : 0.05));
    const leftT = val('leftT', 1), leftWideT = val('leftWideT', 1);
    const leak = val('leak', 0.05);
    const nearNeg = val('nearNeg', transverse ? 0.25 : (scale > 1.15 ? 0.6 : 1));
    const nearPos = val('nearPos', transverse ? 1 : (scale > 1.15 ? 0.4 : 0.6));
    const P = (x, y, z) => [src[0] + x, src[1] + y, src[2] + z];
    const out = [];
    function rev(id, seg, frontSide, optics) {
      out.push({ type: 'rev', id, group: 'A', O: src.slice(), W: [1, 0, 0], ref: [0, 1, 0], seg, front: frontSide, optics });
    }
    const reflectivity = input.limits.reflectivity;
    const xc = f2 / 2, a = xc - rear, c = xc, b2 = a * a - c * c;
    const bowlK = -c * c / (a * a), bowlR = b2 / a, bowlB = Math.sqrt(b2);
    rev('bowl', { kind: 'conic', zv: rear, R: bowlR, k: bowlK, r0: 0, r1: bowlB * 0.995 }, -1,
      { interaction: 'reflect', reflectivity });
    const hasCap = (input.fixed || []).some((s) => s.id === 'Mcap' || /cap/i.test(s.id || ''));
    if (!hasCap) out.push({ type: 'plane', id: 'bulb-cap', group: 'A', P: P(6, 0, 0), n: [1, 0, 0],
      clip: { kind: 'disc', r: (scale < 0.9 ? 2.5 : 3) * Math.sqrt(source.power / 1860) }, optics: ABSORB });

    // Lens object-space height z maps to far-field V = -atan(z/focal).
    const cutDown = spec.aim && isFinite(spec.aim.line) ? Math.max(0, -spec.aim.line) : 0.4;
    const cutZ = focal * Math.tan(cutDown * Math.PI / 180);
    const sh = Math.min(35 * scale, (radius - 0.5) / Math.sqrt(2));
    function shieldBand(z0, z1, transmission, id, directional, slope) {
      slope = slope || 0;
      const piece = (y0, y1, t, suffix) => {
        let pts;
        if (slope) {
          const cap = 6 * scale, ys = [y1];
          for (const yy of [-cap, cap]) if (yy > Math.min(y0, y1) && yy < Math.max(y0, y1)) ys.push(yy);
          ys.push(y0);
          pts = [P(f2, y0, z0), P(f2, y1, z0)];
          for (const yy of ys) pts.push(P(f2, yy, z1 + slope * Math.max(-cap, Math.min(cap, yy))));
        } else pts = [P(f2, y0, z0), P(f2, y1, z0), P(f2, y1, z1), P(f2, y0, z1)];
        out.push({ type: 'plane', id: id + suffix, group: 'A', P: P(f2, (y0 + y1) / 2, (z0 + z1) / 2), n: [1, 0, 0],
          clip: { kind: 'poly', pts3: pts },
          optics: { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: t, twoSided: true } });
      };
      if (directional) {
        piece(-sh, 0, transmission * nearNeg, '-n');
        piece(0, sh, transmission * nearPos, '-p');
      } else piece(-sh, sh, transmission, '');
    }
    shieldBand(-sh, -6 * scale, leak * 0.15, 'shield-top', false);
    shieldBand(-6 * scale, -3.5 * scale, leak * 0.6, 'shield-high', false);
    shieldBand(-3.5 * scale, -0.85 * scale, leak, 'shield-sign', true);
    shieldBand(-0.85 * scale, cutZ, leak * 1.6, 'shield-near', true, transverse ? val('shieldSlope', 0) : 0);

    const lensR = 0.49 * focal, lensK = -1.49 * 1.49;
    const entrySag = RF.Geo.conicSag(lensR, lensK, aperture);
    const edge = 1.5 * scale, lensX = f2 + focal, thick = entrySag + edge;
    rev('lens-in', { kind: 'conic', zv: lensX, R: lensR, k: lensK, r0: 0, r1: aperture }, 1, GLASS);
    let exitSag = 0;
    function circleStrip(y0, y1, zv, cy, id, transmission, cx, tilt, tiltY) {
      cx = cx === undefined ? cyl : cx;
      tilt = tilt || 0; tiltY = tiltY || 0;
      const pts = [], n = 12;
      const t0 = Math.acos(Math.max(-1, Math.min(1, y1 / aperture)));
      const t1 = Math.acos(Math.max(-1, Math.min(1, y0 / aperture)));
      for (let i = 0; i <= n; i++) {
        const t = t0 + (t1 - t0) * i / n;
        pts.push(P(lensX + thick, aperture * Math.cos(t), aperture * Math.sin(t)));
      }
      for (let i = 0; i <= n; i++) {
        const t = 2 * Math.PI - t1 + (t1 - t0) * i / n;
        pts.push(P(lensX + thick, aperture * Math.cos(t), aperture * Math.sin(t)));
      }
      for (let i = 0; i < 64; i++) {
        const t = 2 * Math.PI * i / 64, yy = aperture * Math.cos(t), zz = aperture * Math.sin(t);
        exitSag = Math.max(exitSag, 0.5 * cx * yy * yy + 0.5 * cy * (zz - zv) * (zz - zv));
      }
      out.push({ type: 'quad', id, group: 'A', P: P(lensX + thick, 0, zv), n: V.norm([1, tiltY, tilt]), ref: [0, 1, 0],
        curv: [cx, cy, 0, 0], front: 1, clip: { kind: 'poly', pts3: pts },
        optics: Object.assign({}, GLASS, { fresnelT: transmission }) });
    }
    const split = 12 * scale, wide = 34 * scale;
    circleStrip(-aperture, -wide, 55 * scale, 0.002 * curve, 'exit-far-l', 1);
    circleStrip(-wide, -split, midZV, midCyl, 'exit-mid-l', leftWideT);
    circleStrip(-split, 0, 0, 0, 'exit-core-l', leftT, coreCyl, coreTilt, coreTiltY);
    circleStrip(0, split, 0, 0, 'exit-core-r', 1, coreCyl, coreTilt, coreTiltY);
    circleStrip(split, wide, midZV, midCyl, 'exit-mid-r', 1);
    circleStrip(wide, aperture, 55 * scale, 0.002 * curve, 'exit-far-r', 1);
    rev('lens-edge', { kind: 'line', z0: lensX + entrySag, r0: aperture,
      z1: lensX + thick + exitSag, r1: aperture }, 1, ABSORB);
    // Small post-lens prisms supply 4U sign light when the filament image is too narrow.
    if (transverse || scale > 0.9 || source.power < 1500) {
      const prism = val('signPrism', 0.20), yc = 19 * Math.sqrt(scale);
      const areaFactor = Math.max(0.5, Math.min(1.2, 930 / source.power));
      const hx = 4 * Math.sqrt(scale * areaFactor), hy = 3 * scale * Math.sqrt(areaFactor), xq = lensX + thick + exitSag + 2 * scale;
      for (const side of [-1, 1]) {
        const yy = side * yc;
        out.push({ type: 'quad', id: 'sign-' + side + '-in', group: 'A', P: P(xq, yy, 0), n: [-1, 0, 0], ref: [0, 1, 0],
          curv: [0, 0, 0, 0], front: 1, clip: { kind: 'rect', hx, hy }, optics: GLASS });
        const poly = [P(xq + 0.8 * scale, yy - hx, -hy), P(xq + 0.8 * scale, yy + hx, -hy),
          P(xq + 0.8 * scale, yy + hx, hy), P(xq + 0.8 * scale, yy - hx, hy)];
        out.push({ type: 'quad', id: 'sign-' + side + '-out', group: 'A', P: P(xq + 0.8 * scale, yy, 0),
          n: V.norm([1, 0, -prism]), ref: [0, 0, 1], curv: [0, 0, 0, 0], front: 1,
          clip: { kind: 'poly', pts3: poly }, optics: GLASS });
      }
    }
    return { surfaces: out, needs: { bounces: 6 }, notes: [
      'projector scale ' + scale.toFixed(3) + '; filament axis ' + source.axis.map((x) => +x.toFixed(3)).join(','),
      'F2 ' + f2.toFixed(2) + ' mm; lens f ' + focal.toFixed(2) + ' mm; aperture ' + aperture.toFixed(2) + ' mm',
      'filament ' + filamentLength + ' x ' + (2 * filamentRadius) + ' mm; obscuration ' + obscuration + ' deg',
    ] };
  }

  RF.Solvers.register({
    id: 'halogen-projector-pilot', name: 'Adaptive halogen projector', version: '0.3', modes: ['paint'], settings: [],
    solve(input, settings) { return design(input, settings); },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
