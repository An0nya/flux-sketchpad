/* Flux headlamp bench: dsv41f1214lit-proj's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41f1214lit-proj--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — US low beam (FMVSS 108 LB2V) projector module.
 *
 * Layout (all lengths mm, angles deg; +x = beam axis, +y = right / -y = left in the H convention of the spec,
 * +z = up):
 *   - a conic-of-revolution reflector bowl, vertex on the back wall, sourced from the bulb at x = 0 and imaging
 *     it on the shield plane x = L (foci of the conic at x = 0 and x = L);
 *   - an aspheric (hyperboloid, k = -n^2) lens at xv = L + f that collimates the image; its back face is a
 *     cylindrical quad, decentred slightly so the hot spot lands right of the H,V axis;
 *   - a flat absorbing shield at x = L: a slightly tilted cut-off edge (left flat, right edge dropped kR mm/mm)
 *     with three rectangular windows that let a controlled amount of light above the cut-off (4U/2U sign rows
 *     and the 1.5U / 0.5U zones) without violating the upper maximum rows.  The windows are the only source of
 *     the upper minimum rows: a plain flat edge leaves 4U 8L/R, 2U 4L, 1.5U 1R-3R and 0.5U 1R-3R all at zero.
 *   - an absorbing bulb cap ahead of the filament (blocks direct forward light; stops the 10U-90U leak).
 *
 * Sizing.  The angular beam is set by (image size)/(lens focal length).  The bowl magnification m = L/p is held
 * at the reference value (100/31.5), so the filament image keeps the same mm size in every housing; the lens
 * focal length f is then the largest that fits in the envelope (capped at 60 mm), and the shield edge, windows
 * and lens decenter scale with f/60 so the beam angles are invariant where possible.
 *
 * Measured on scenes/hb3-proj.json (score-hl, 1e6 rays): score 0.456, 18 pass / 2 fail / 6 unsure; the two
 * remaining fails are the 4D 20L / 4D 20R wide-angle minimums (0 cd), which a ~60 mm focal-length projector
 * lens cannot reach (the beam footprint at the shield is |y| < 12 mm, so |h| < ~11 deg).  See ROADBLOCKS.md.
 */
(function () {
  'use strict';

  var REF = { f: 60, m: 100 / 31.5, a: 0.75, r1: 55, cy: -1 / 60, lensY: -2.5, zc: 0.2, kR: 0.1,
              windows: [[-6, -2, -6, -3], [0, 2, -7, -4], [7, 11, -3, 1]],
              capx: 6, capr: 7, thick: 1.5, n: 1.49 };

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  function conicSag(R, k, r) {
    var t = 1 - (1 + k) * r * r / (R * R);
    return t <= 0 ? r * r / (2 * R) : r * r / (R * (1 + Math.sqrt(t)));
  }

  function rect(x, y0, y1, z0, z1, id) {
    return { type: 'plane', id: id, P: [x, (y0 + y1) / 2, (z0 + z1) / 2], n: [1, 0, 0],
      clip: { kind: 'poly', pts3: [[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]] },
      optics: { interaction: 'absorb', twoSided: true } };
  }

  // ---- bowl: conic of revolution, vertex at x = xv0, foci at source (x=0) and image plane (x=L) ------------
  function bowl(p, L, r1, refl, id) {
    var a = (L + 2 * p) / 2, c = L / 2, e = c / a, k = -e * e, R = (a * a - c * c) / a;
    var maxr = R / Math.sqrt(1 + k);
    var rr = Math.min(r1, maxr * 0.995);
    return { type: 'rev', id: id || 'bowl', O: [-p, 0, 0], W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'conic', zv: 0, R: R, k: k, r0: 0, r1: rr }, front: -1,
      optics: { interaction: 'reflect', reflectivity: refl } };
  }

  // ---- lens: aspheric front (hyperboloid) + cylindrical back quad + absorbing edge ------------------------
  function lens(xv, f, a, n, cy, dy, id) {
    var R = (n - 1) * f, k = -n * n;
    var sf = conicSag(R, k, a);
    var maxSag = 0.5 * Math.abs(cy) * a * a;
    var xb = xv + sf + REF.thick + maxSag;
    var out = [];
    out.push({ type: 'rev', id: (id || 'lens') + '_f', O: [xv, dy, 0], W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'conic', zv: 0, R: R, k: k, r0: 0, r1: a }, front: 1,
      optics: { interaction: 'refract', ior: n, fresnelT: 0.96 } });
    out.push({ type: 'rev', id: (id || 'lens') + '_e', O: [xv, dy, 0], W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'line', r0: a, z0: sf, r1: a, z1: xb - xv }, front: 1,
      optics: { interaction: 'absorb' } });
    if (cy) {
      out.push({ type: 'quad', id: (id || 'lens') + '_b', P: [xb, dy, 0], n: [1, 0, 0], ref: [0, 0, 1],
        clip: { kind: 'disc', r: a }, front: 1, curv: [0, cy],
        optics: { interaction: 'refract', ior: n, fresnelT: 0.96 } });
    } else {
      out.push({ type: 'rev', id: (id || 'lens') + '_b', O: [xb, dy, 0], W: [1, 0, 0], ref: [0, 0, 1],
        seg: { kind: 'line', r0: 0, z0: 0, r1: a, z1: 0 }, front: 1,
        optics: { interaction: 'refract', ior: n, fresnelT: 0.96 } });
    }
    return { surfaces: out, xb: xb, sf: sf };
  }

  // ---- shield: absorbing plane at x with an edge and rectangular windows -------------------------------
  // Built as vertical strips spanning the full disc (the beam footprint at the shield is |y| < 12 mm, but the
  // strip partition is what sets the effective step of the cut-off edge, so keep the reference 60-strip layout).
  function shield(x, zc, kL, kR, windows, Re, id) {
    var out = [], n = 60, Y0 = -Re, Y1 = Re, dy = (Y1 - Y0) / n;
    var edge = function (y) { return zc - (y < 0 ? kL : kR) * y; };
    var idx = 0;
    for (var i = 0; i < n; i++) {
      var ya = Y0 + i * dy, yb = ya + dy;
      var ycuts = [ya, yb];
      for (var q = 0; q < windows.length; q++) {
        var w = windows[q];
        if (w[0] > ya && w[0] < yb) ycuts.push(w[0]);
        if (w[1] > ya && w[1] < yb) ycuts.push(w[1]);
      }
      ycuts.sort(function (a, b) { return a - b; });
      for (var j = 0; j < ycuts.length - 1; j++) {
        var A = ycuts[j], B = ycuts[j + 1];
        var ww = null;
        for (q = 0; q < windows.length; q++) {
          if (A >= windows[q][0] - 1e-9 && B <= windows[q][1] + 1e-9) { ww = windows[q]; break; }
        }
        var zlo = -Math.min(Re, Math.sqrt(Math.max(0, Re * Re - Math.max(A * A, B * B))));
        var zt = Math.min(Re, Math.max(edge(A), edge(B)));
        if (zt <= zlo) continue;
        if (ww) {
          if (zlo < ww[2]) out.push(rect(x, A, B, zlo, ww[2], (id || 'sh') + (idx++)));
          if (ww[3] < zt) out.push(rect(x, A, B, ww[3], zt, (id || 'sh') + (idx++)));
        } else {
          out.push(rect(x, A, B, zlo, zt, (id || 'sh') + (idx++)));
        }
      }
    }
    return out;
  }

  RF.Solvers.register({
    id: 'projector-us-low',
    name: 'Projector US low beam (FMVSS LB2V)',
    version: '1.0',
    modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'cutEdge', label: 'Cut-off edge (mm above axis @ f=60)', type: 'number', min: -0.5, max: 1.0, step: 0.05, default: 0.2 },
      { key: 'rightDrop', label: 'Right edge drop (mm/mm)', type: 'number', min: 0, max: 0.3, step: 0.02, default: 0.1 },
      { key: 'lensShift', label: 'Lens decenter (mm @ f=60)', type: 'number', min: -5, max: 2, step: 0.25, default: -2.5 },
    ],
    solve: function (input, s, tools) {
      s = s || {};
      var env = input.envelope || {};
      var src = input.source || {};
      var limits = input.limits || {};
      var refl = limits.reflectivity === undefined ? 0.9 : limits.reflectivity;
      var n = REF.n;

      // --- envelope frame: cylinder along x (axis 0) ---
      var c = env.center || [0, 0, 0], h = env.half || [120, 60, 60];
      var xback = c[0] - h[0], xfront = c[0] + h[0];
      var R = Math.min(h[1], h[2]);
      var spos = src.pos || [0, 0, 0];
      var srcX = spos[0] || 0, srcY = spos[1] || 0, srcZ = spos[2] || 0;
      var p = Math.max(8, srcX - xback);          // source to bowl vertex (back wall)
      var xfrontRel = xfront - srcX;              // distance from source to the front wall
      var Rrel = Math.min(h[1], h[2]);

      // --- choose focal length so the module (image plane + lens + lens sag) fits, capped at 60 mm ---
      var lensExt = function (f) {
        var a = REF.a * f, Rl = (n - 1) * f, sf = conicSag(Rl, -n * n, a);
        return sf + REF.thick + 0.5 * Math.abs(REF.cy) * a * a;
      };
      // L = m*p*(f/60); total = L + f + lensExt(f) <= xfrontRel - 2
      var denom = REF.m * p / REF.f + 1 + (lensExt(REF.f)) / REF.f;
      var fMax = (xfrontRel - 2) / denom;
      var f = clamp(fMax, 22, 60);
      var k = f / REF.f;              // all lens/shield lengths scale with f

      var L = REF.m * p * k;          // image (shield) plane
      var a = Math.min(REF.a * f, 0.92 * Rrel);
      var r1 = Math.min(REF.r1 * k, 0.95 * Rrel);
      var xv = L + f;
      var dy = (s.lensShift === undefined ? REF.lensY : s.lensShift) * k;
      var zc = (s.cutEdge === undefined ? REF.zc : s.cutEdge) * k;
      var kR = (s.rightDrop === undefined ? REF.kR : s.rightDrop);
      var cy = REF.cy / k;            // cylindrical power scales with the module so the beam angle holds

      var surfaces = [];
      var dY = srcY, dZ = srcZ;   // optical axis = housing axis through the source light centre
      surfaces.push(bowl(p, L, r1, refl, 'bowl'));
      var ln = lens(xv, f, a, n, cy, dy, 'lens');
      for (var i = 0; i < ln.surfaces.length; i++) surfaces.push(ln.surfaces[i]);

      // shield windows scale with k
      var windows = REF.windows.map(function (w) { return [w[0] * k, w[1] * k, w[2] * k, w[3] * k]; });
      var Re = Math.min(59, Math.max(4, Rrel - 1.0));
      var sh = shield(L, zc, 0, kR, windows, Re, 'sh');
      for (i = 0; i < sh.length; i++) surfaces.push(sh[i]);

      // bulb cap: absorbing disc ahead of the filament (belongs to the bulb; keep clear of the keep-out)
      var ko = input.envelope.keepOut || 0;
      var capx = Math.max(REF.capx, ko + 0.5), capr = Math.max(REF.capr, ko + 1.5);
      surfaces.push({ type: 'plane', id: 'cap', P: [capx, 0, 0], n: [-1, 0, 0],
        clip: { kind: 'disc', r: capr }, optics: { interaction: 'absorb', twoSided: true } });

      // translate the whole module to the source light centre if the bulb is off the x axis
      if (dY || dZ) for (var si = 0; si < surfaces.length; si++) {
        var q = surfaces[si];
        if (q.O) q.O = [q.O[0], q.O[1] + dY, q.O[2] + dZ];
        if (q.P) q.P = [q.P[0], q.P[1] + dY, q.P[2] + dZ];
        if (q.clip && q.clip.pts3) q.clip.pts3 = q.clip.pts3.map(function (w) { return [w[0], w[1] + dY, w[2] + dZ]; });
      }

      tools && tools.progress && tools.progress(1);
      return {
        surfaces: surfaces,
        needs: { bounces: 6 },
        intent: [],
        notes: ['projector-us-low: p=' + p.toFixed(1) + ' L=' + L.toFixed(1) + ' f=' + f.toFixed(1) +
          ' a=' + a.toFixed(1) + ' xv=' + xv.toFixed(1) + ' xb=' + ln.xb.toFixed(1) + ' R=' + R.toFixed(1) +
          ' surfaces=' + surfaces.length]
      };
    }
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
