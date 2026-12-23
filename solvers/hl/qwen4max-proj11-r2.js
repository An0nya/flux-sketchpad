/* Flux headlamp bench: qwen4max-proj11-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-proj11-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// Projector low-beam solver for FMVSS LB2V (spec mode).
// Ellipsoid bowl (foci: filament -> shield plane) + absorbing cut-off shield + aspheric collimator lens.
// Self-contained: reads source/envelope/spec from input, scales geometry to the housing.
'use strict';
(function () {
  const RF = (typeof globalThis !== 'undefined' && globalThis.RF) || (typeof window !== 'undefined' && window.RF);
  const D2R = Math.PI / 180;

  // Ellipsoid of revolution about +x, foci F1=(x1,0,0), F2=(x2,0,0). Semi-major am.
  function bowlConic(x1, x2, am, r0, r1) {
    const c = (x1 + x2) / 2, f = (x2 - x1) / 2;
    if (am <= f) throw new Error('am must exceed focal half-distance');
    const b2 = am * am - f * f, R = b2 / am, k = -(f * f) / (am * am);
    const xv = c - am;
    return { O: [xv, 0, 0], W: [1, 0, 0], seg: { kind: 'conic', zv: 0, R, k, r0, r1 }, front: -1 };
  }
  function conicSag(R, k, r) {
    const q = 1 + k;
    if (q > 0 && r >= Math.abs(R) / Math.sqrt(q)) return NaN;
    const c = 1 / R, qq = 1 - q * c * c * r * r;
    return c * r * r / (1 + Math.sqrt(Math.max(0, qq)));
  }

  function build(p, conv) {
    const S = [];
    const x1 = p.x1, x2 = x1 + p.d2;
    const b = bowlConic(x1, x2, p.am, p.holeR, p.rimR);
    const sag = (r) => conicSag(b.seg.R, b.seg.k, r);
    const xRim = b.O[0] + sag(p.rimR);
    const keep = p.keep || 5;
    let r0 = p.holeR;
    const distAt = (r) => Math.hypot(b.O[0] + sag(r) - x1, r);
    if (distAt(r0) < keep) {
      let lo = r0, hi = p.rimR;
      for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (distAt(mid) < keep) lo = mid; else hi = mid; }
      r0 = hi;
    }
    b.seg.r0 = r0;
    S.push({ type: 'rev', id: 'bowl', O: b.O, W: b.W, seg: b.seg, front: -1, optics: { interaction: 'reflect', reflectivity: p.refl || 0.9 } });

    const f = p.f, ys = p.shield;
    const zOf = (vdeg) => -Math.tan(vdeg * D2R) * f;
    const zL = zOf(ys.leftV);
    const Rs = Math.min(ys.shieldR || p.lensR + 6, p.envR - 2);
    const shieldPlane = (id, ptsYZ) => ({ type: 'plane', id, P: [x2, 0, 0], n: [1, 0, 0], ref: [0, 1, 0], clip: { kind: 'poly', pts3: ptsYZ.map(([y, z]) => [x2, y, z]) }, optics: { interaction: 'absorb', twoSided: true } });
    // Cutoff shield built as convex vertical strips (one per edge segment) to avoid non-convex clip leaks.
    // Edge height zEdge(y): flat for y<=0 (LEFT side of beam, H<0, keeps inclination),
    // raised by a STEP for y>0 (RIGHT side, H>0). H>0 (right) maps to y_F2>0 via the inverting lens.
    // stepDeg = how many degrees higher the right cutoff sits vs the left (US asymmetric cut-off).
    const stepZ = Math.tan((ys.stepDeg || 0) * D2R) * f;
    const tilt = ys.tilt || 0; // optional extra slope on the right
    const y0 = ys.stepY0 || 0; // y boundary of the step (negative extends raised region to lower H)
    const leftTilt = ys.leftTilt || 0; // counteract far-field edge tilt on the left (raise edge at more negative y)
    const zEdge = (y) => y <= y0 ? zL + leftTilt * (-y) : zL - stepZ - tilt * (y - y0);
    const nStrip = 96;
    const gradH = ys.gradH || 0, gradT = ys.gradT || 0; // soft right edge: partial band of height gradH below the right edge
    for (let i = 0; i < nStrip; i++) {
      const ya = -Rs + 2 * Rs * i / nStrip, yb = -Rs + 2 * Rs * (i + 1) / nStrip;
      const za = zEdge(ya), zb = zEdge(yb);
      const lo = Math.min(za, zb);
      if (lo <= -Rs) continue;
      const right = ya > y0;
      if (right && gradH > 0 && gradT > 0 && gradT < 1) {
        // fully absorbing below the graded band
        S.push(shieldPlane('sh' + i, [[ya, -Rs], [yb, -Rs], [yb, zb - gradH], [ya, za - gradH]]));
        // partial-transmission band at the edge (soft cutoff in V on the right)
        S.push({ type: 'plane', id: 'sg' + i, P: [x2, 0, 0], n: [1, 0, 0], ref: [0, 1, 0], clip: { kind: 'poly', pts3: [[ya, za - gradH], [yb, zb - gradH], [yb, zb], [ya, za]].map(([y, z]) => [x2, y, z]) }, optics: { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: gradT, twoSided: true } });
      } else {
        S.push(shieldPlane('sh' + i, [[ya, -Rs], [yb, -Rs], [yb, zb], [ya, za]]));
      }
    }

    // shroud cylinders around the beam to catch stray high-angle light
    if (p.shrouds) p.shrouds.forEach((c, i) => S.push({ type: 'rev', id: 'shroud' + i, O: [0, 0, 0], W: [1, 0, 0], seg: { kind: 'line', r0: c.r, z0: c.x0, r1: c.r, z1: c.x1 }, front: 1, optics: { interaction: 'absorb', twoSided: true } }));

    // Thin partial-transmission filter just ABOVE the right cutoff edge: tames the bright 0.5U-right region
    // (which sits just below the raised right cutoff) without touching the hot spots further down or the 1.5U tail.
    if (ys.filterT > 0 && ys.filterT < 1 && (ys.stepDeg || 0) > 0) {
      const fh = ys.filterH || 0.6; // mm thickness of the filter band above the right edge
      const zRe = zL - stepZ; // right edge height (flat part)
      const fy0 = Math.max(y0, 0);
      S.push({ type: 'plane', id: 'shFilter', P: [x2, 0, 0], n: [1, 0, 0], ref: [0, 1, 0], clip: { kind: 'poly', pts3: [[fy0, zRe], [Rs, zRe], [Rs, zRe + fh], [fy0, zRe + fh]].map(([y, z]) => [x2, y, z]) }, optics: { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: ys.filterT, twoSided: true } });
    }

    // aspheric collimator: front hyperbolic (R=(n-1)f, k=-n^2), flat back. Front focal plane at x2.
    const ior = p.ior || 1.49;
    const xl = x2 + f;
    const Rl = (ior - 1) * f, k = -ior * ior;
    const sagL = (r) => { const c = 1 / Rl, q = 1 - (1 + k) * c * c * r * r; return c * r * r / (1 + Math.sqrt(Math.max(0, q))); };
    const t = p.lensT || 5;
    const back = { z: sagL(p.lensR) + t };
    if (p.backCurv) back.curv = p.backCurv;
    S.push({ type: 'lens', id: 'lens', O: [xl, 0, 0], W: [1, 0, 0], r: p.lensR, front: { z: 0, R: Rl, k }, back, ior });

    // Sign-illumination facets: small flat mirrors above/behind the bulb that catch stray bulb light
    // and aim it at the above-cutoff sign points (2U4L, 4U8L, 4U8R). Flat facet = bisector mirror.
    if (p.signs && RF.FarField) {
      const conv = (p.conv) || 'A';
      const L = 25000;
      p.signs.forEach((sg, i) => {
        const dir = RF.FarField.dirOf(sg.h, sg.v, conv);
        const P = sg.P;
        const Z = [P[0] + dir[0] * L, P[1] + dir[1] * L, P[2] + dir[2] * L];
        const sz = sg.size || 3;
        // square clip in the plane perpendicular to the bisector normal; build via facet flat
        S.push({ type: 'facet', id: 'sign' + i, P, S0: [x1, 0, 0], Z, di: sg.di, flat: !sg.di, clip: { kind: 'disc', r: sz }, optics: { interaction: 'reflect', reflectivity: p.refl || 0.9 } });
      });
    }
    // Horizontal absorber baffle above the beam after the lens: catches upward stray (10U) without blocking the downward main beam.
    if (p.baffle) {
      const bz = p.baffle.z, bx0 = p.baffle.x0, bx1 = p.baffle.x1, bw = p.baffle.w || 40;
      S.push({ type: 'plane', id: 'baffle', P: [bx0, 0, bz], n: [0, 0, 1], ref: [1, 0, 0], clip: { kind: 'poly', pts3: [[bx0, -bw, bz], [bx1, -bw, bz], [bx1, bw, bz], [bx0, bw, bz]] }, optics: { interaction: 'absorb', twoSided: true } });
    }
    return { surfaces: S, info: { xRim, x2, xl, zL } };
  }

  // Derive design parameters from the scene input (source position, envelope, spec).
  function params(input) {
    const src = input.source || {};
    const pos = src.pos || [0, 0, 0];
    const env = input.envelope || {};
    const half = env.half || [120, 60, 60];
    const center = env.center || [88.5, 0, 0];
    const axis = env.axis || 0; // 0=x
    const envR = Math.min(half[1], half[2]);
    const envLen = half[0];
    const xBack = center[0] - envLen, xFront = center[0] + envLen;
    const x1 = pos[0];
    // place F2 (shield) and lens within the envelope, leaving room behind bulb for bowl vertex.
    const d2 = Math.min(120, (xFront - x1) * 0.55);
    const x2 = x1 + d2;
    const f = Math.min(40, (xFront - x2) * 0.6);
    const xl = x2 + f;
    // bowl: semi-major am = d2/2 + (distance from filament to vertex). Vertex must stay inside back wall.
    // For the public housing (x1=0, back=-31.5) the proven design uses am=70 (vertex=-10, rimR=43).
    const vF1 = Math.min(30, Math.max(8, (x1 - xBack) * 0.6));
    const am = d2 / 2 + vF1;
    const c = (x1 + x2) / 2, ff = (x2 - x1) / 2;
    const b2 = am * am - ff * ff, R = b2 / am, k = -(ff * ff) / (am * am);
    const rmax = (1 + k) > 0 ? Math.abs(R) / Math.sqrt(1 + k) : envR;
    const rimR = Math.min(rmax * 0.995, envR - 2, 43);
    const lensR = Math.min(20, envR - 5, f * 0.55);
    return {
      x1, d2, am, holeR: 6, rimR, f, lensR, ior: 1.49, lensT: 5,
      shield: { leftV: -0.8, rightV: -0.8, shieldR: Math.min(40, envR - 2), stepDeg: 1.25, gradH: 3.5, gradT: 0.07, leftTilt: 0.03 },
      shrouds: [{ r: 45, x0: x2 - 62, x1: x2 - 7 }, { r: lensR + 5, x0: x2 - 3, x1: xl - 1 }],
      signs: [
        { h: -4, v: 1.8, P: [x1 - 10, 4, 6], size: 4, di: 40 },
        { h: -8, v: 3.5, P: [x1 - 10, -4, 6], size: 4, di: 40 },
        { h: 8, v: 3.5, P: [x1 - 10, 0, 7], size: 4, di: 40 },
      ],
      refl: (input.limits && input.limits.reflectivity) || 0.9,
      keep: env.keepOut || 5, envR,
    };
  }

  RF.Solvers.register({
    id: 'proj-lb2v', name: 'Projector LB2V', version: '0.1',
    modes: ['spec'],
    settings: [],
    solve(input, settings, tools) {
      const p = params(input);
      if (settings && settings._override) Object.assign(p, settings._override);
      p.conv = (input.spec && input.spec.conv) || 'A';
      const d = build(p);
      return { surfaces: d.surfaces, needs: { bounces: 4 }, notes: ['ellipsoid bowl + flat cutoff shield + aspheric lens', JSON.stringify(d.info)] };
    },
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = { build, params, bowlConic, conicSag };
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
