/* Flux headlamp bench: mistral5nano-proj11-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-mistral5nano-proj11-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Deterministic US-low-beam projector solver (v1.1 optics).
 * One ellipsoidal bowl, a second-focus cutoff mask, a closed aspheric lens,
 * and a few independently aimed fill mirrors.  All coordinates are mm.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const D = Math.PI / 180;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const unique = (a) => { const b = []; for (const x of a.slice().sort((u, v) => u - v)) if (!b.length || Math.abs(x - b[b.length - 1]) > 1e-7) b.push(x); return b; };

  /* Rectangular union complement.  Every input rectangle is aligned to the
   * grid, so testing cell centres gives an exact complement (not a raster
   * approximation).  Horizontal and then vertical merging keeps the BVH small. */
  function maskRectangles(allowed, M, bounds) {
    const B = bounds || { y0: -M, y1: M, z0: -M, z1: M };
    const ys = [B.y0, B.y1], zs = [B.z0, B.z1];
    for (const a of allowed) {
      ys.push(clamp(a.y0, B.y0, B.y1), clamp(a.y1, B.y0, B.y1));
      zs.push(clamp(a.z0, B.z0, B.z1), clamp(a.z1, B.z0, B.z1));
    }
    const Y = unique(ys), Z = unique(zs), out = [];
    let previous = [], previousRects = [];
    for (let k = 0; k + 1 < Z.length; k++) {
      const z0 = Z[k], z1 = Z[k + 1], zc = (z0 + z1) / 2, runs = [], rects = [];
      let run = null;
      const close = () => { if (run) { runs.push(run); run = null; } };
      for (let i = 0; i + 1 < Y.length; i++) {
        const y0 = Y[i], y1 = Y[i + 1], yc = (y0 + y1) / 2;
        const open = allowed.some((a) => yc > a.y0 && yc < a.y1 && zc > a.z0 && zc < a.z1);
        if (!open) {
          if (run && Math.abs(run.y1 - y0) < 1e-7) run.y1 = y1;
          else { close(); run = { y0, y1, z0, z1 }; }
        } else close();
      }
      close();
      for (const r of runs) {
        let q = previousRects[previous.findIndex((p) => Math.abs(p.y0 - r.y0) < 1e-7 && Math.abs(p.y1 - r.y1) < 1e-7)];
        if (q) q.z1 = r.z1;
        else { q = { y0: r.y0, y1: r.y1, z0: r.z0, z1: r.z1 }; out.push(q); }
        rects.push(q);
      }
      previous = runs; previousRects = rects;
    }
    return out.filter((r) => r.y1 - r.y0 > 1e-5 && r.z1 - r.z0 > 1e-5);
  }

  function solve(input, settings, tools) {
    const s = input.source, p = s.pos || [0, 0, 0];
    const env = input.envelope || { center: [100, 0, 0], half: [100, 60, 60] };
    const back = env.center[0] - env.half[0], front = env.center[0] + env.half[0];
    const housingRadius = Math.min(env.half[1], env.half[2]);
    const axisOffset = Math.hypot(p[1] - ((env.center && env.center[1]) || 0), p[2] - ((env.center && env.center[2]) || 0));
    const forward = front - p[0];
    const u = Math.max(0.25, Math.min(1, housingRadius / 60, forward / 208.5));
    const sc = (x) => x * u, ul = Math.max(u, 0.85), sl = (x) => x * ul;
    // A revolved part is centred on the bulb, not on the housing axis.  Reserve
    // both the offset and a mirror-radius margin when the bulb is off axis.
    const radius = Math.max(sc(4), housingRadius - axisOffset - (axisOffset > 1e-9 ? sc(8) : 0));
    const st = Object.assign({ second: 80, focal: 35, rearFraction: 0.20, aperture: 42,
      leftCutoff: -0.40, rightCutoff: -0.20, shieldRadius: 16, leftShield: 40, rightShield: 16, lensIor: 1.49,
      aux: true, auxScale: 2.0, holeScale: 0.5, auxDi: 5000, auxX: 0, auxR: 0, avoidUpper: 1, avoidV0: 8, avoidV1: 12, avoidH: 25,
      rightV1: 1.5, rightV2: 1.5, rightV3: 0.5, rightV4: 1.5, rightCH: 3.0, rightScale: 0.6, rightCScale: 1.5,
      extraSource: 2, extraH: 2, extraV: 1.5, extraR: 4, extraDi: 5000, extraRing: 1,
      supLeft: 0, supRight: 0, supH: 12, supV: -2, supR: 5, supDi: 5000,
      signLeft: 2, signRight: 1, signH: 8, signV: 4, signR: 4, farH: 20, farV: -4, farScale: 1, farR: 5,
      rightDrop: 0, capR: 12, capX: 20, capHoles: true, capPad: 0.1, capExtra: 0, capZ0: 2, capWithFixed: false,
      patchMode: 3, patchWide: true, patchCY: 16, patchCZ0: -30, patchCZ1: -16,
      upperShield: 40, upperY: 15, upperZ: 9, shieldHoles: true, shieldRim: 0, lensHood: false, lensStop: 0,
      backplates: true, mask: false, maskInner: 10, maskTop: 15, maskOuter: 40, maskRim: 55, maskHole: 2.5,
      stopR: 0, imageStop: 0, imageStopShift: 0 }, settings || {});
    // High-output bulbs need smaller fill bundles; never enlarge a bundle into the wall on a low-output bulb.
    const powerScale = clamp(1860 / Math.max(1, s.power || 1860), 0.85, 1);
    st.auxScale *= powerScale; st.holeScale *= powerScale;
    st.rightScale *= powerScale; st.rightCScale *= powerScale; st.farScale *= powerScale;
    const reflectivity = input.limits && input.limits.reflectivity > 0 ? input.limits.reflectivity : 0.9;
    const clearance = Math.max(5.5, (env.keepOut || 5) + 0.5);
    const fixedParts = Array.isArray(input.fixed) ? input.fixed : [];
    const hasFixedCap = fixedParts.some((q) => q && (q.id === 'Mcap' || (q.optics && q.optics.interaction === 'absorb')));
    const sourceAxis = RF.V.norm(s.axis || [1, 0, 0]);
    const transverseSource = Math.abs(sourceAxis[0]) < 0.9;
    const hs = st.holeScale * u, auxScale = st.auxScale * u, maskHole = st.maskHole;
    const rearNominal = Math.max(clearance, Math.min(sl(6.3) + 1e-9, (p[0] - back) * st.rearFraction));
    let rear = Math.max(back + sl(0.8), p[0] - rearNominal);
    rear = Math.min(rear, p[0] - clearance);
    const d = p[0] - rear;
    let secondActual = sl(st.second);
    let a = (secondActual + 2 * d) / 2, c = secondActual / 2;
    let b2 = Math.max(1, a * a - c * c), b = Math.sqrt(b2);
    if (b > radius - sc(1.0)) {
      const rr = radius - sc(1.0);
      secondActual = Math.max(sl(12), rr * rr / d - d);
      a = (secondActual + 2 * d) / 2; c = secondActual / 2;
      b2 = Math.max(1, a * a - c * c); b = Math.sqrt(b2);
    }
    const R = b2 / a, k = -(c * c) / (a * a), F = p[0] + secondActual;
    const lensF = Math.min(sl(st.focal), Math.max(sl(12), (front - F - sl(8)) * 0.55));
    const L = F + lensF;
    const n = clamp(st.lensIor, 1.30, 2.0);
    const lensR = Math.min(sc(st.aperture), radius - sc(1.5), Math.max(sc(8), (front - L - sl(2)) * 0.8));
    const edge = Math.max(sl(1.0), RF.Geo.conicSag((n - 1) * lensF, -n * n, Math.max(0.1, lensR)) + sl(1.2));
    const surfaces = [{
      type: 'rev', id: 'projector_bowl', O: p.slice(), W: [1, 0, 0], ref: [0, 1, 0],
      seg: { kind: 'conic', zv: rear - p[0], R, k, r0: 0, r1: Math.min(b * 0.995, radius - sc(1.0)) },
      front: -1, optics: { interaction: 'reflect', reflectivity }
    }];

    const zL = -Math.tan(st.leftCutoff * D) * lensF;
    const zR = -Math.tan(st.rightCutoff * D) * lensF;
    const baseJobs = [
      { id: 'fill_2U4L', h: -4, v: 2, turn: 90, r: 5.0, hole: 4.0 },
      { id: 'fill_right_glow_L', h: 1.3, v: st.rightV1, turn: -90, r: 6.0, hole: 4.0, scale: st.rightScale },
      { id: 'fill_right_glow_R', h: 2.7, v: st.rightV2, turn: 90, r: 6.0, hole: 4.0, scale: st.rightScale },
      { id: 'fill_right_glow_C', h: st.rightCH, v: st.rightV3, turn: -45, r: 4.0, hole: 3.0, scale: st.rightCScale },
      { id: 'fill_right_glow_D', h: 2.5, v: st.rightV4, turn: 45, r: 4.0, hole: 3.0, scale: st.rightScale },
      { id: 'fill_4D20L', h: -st.farH, v: st.farV, turn: 0, r: st.farR, hole: 3.5, scale: st.farScale },
      { id: 'fill_4D20R', h: st.farH, v: st.farV, turn: 0, r: st.farR, hole: 3.5, scale: st.farScale },
      { id: 'fill_2D15L', h: -15, v: -2, turn: 60, r: 5.0, hole: 3.5 },
      { id: 'fill_2D15R', h: 15, v: -2, turn: -60, r: 5.0, hole: 3.5 }
    ];
    const extraJob = { id: 'fill_right_glow_E', h: st.extraH, v: st.extraV, turn: 0, r: st.extraR, hole: 3.0, scale: 1.0, di: st.extraDi, ringScale: st.extraRing };
    const signJobL = { id: 'fill_sign_L', h: -st.signH, v: st.signV, turn: 0, r: st.signR, hole: 3.0, scale: 1.0 };
    const signJobR = { id: 'fill_sign_R', h: st.signH, v: st.signV, turn: 0, r: st.signR, hole: 3.0, scale: 1.0 };
    const supJobL = { id: 'fill_sup_L', h: -st.supH, v: st.supV, turn: 0, r: st.supR, hole: 3.0, scale: 1.0, di: st.supDi };
    const supJobR = { id: 'fill_sup_R', h: st.supH, v: st.supV, turn: 0, r: st.supR, hole: 3.0, scale: 1.0, di: st.supDi };
    const allJobs = baseJobs.slice();
    const replaceAt = { 1: 'fill_4D20R', 2: 'fill_2D15L', 3: 'fill_right_glow_C', 4: 'fill_right_glow_D', 5: 'fill_4D20L' }[st.extraSource];
    if (replaceAt) allJobs[allJobs.findIndex((j) => j.id === replaceAt)] = extraJob;
    const swap = { 1: 'fill_right_glow_D', 2: 'fill_2D15R', 3: 'fill_4D20L', 4: 'fill_4D20R', 5: 'fill_2U4L', 6: 'fill_right_glow_C', 7: 'fill_right_glow_L', 8: 'fill_right_glow_R', 9: 'fill_right_glow_E' };
    function swapJob(slot, job) { if (!slot || !swap[slot]) return; const k = allJobs.findIndex((j) => j.id === swap[slot]); if (k >= 0 && allJobs[k].id !== job.id) allJobs[k] = job; }
    swapJob(st.signLeft, signJobL); swapJob(st.signRight, signJobR); swapJob(st.supLeft, supJobL); swapJob(st.supRight, supJobR);
    const jobs = allJobs.slice(0, Math.max(0, (input.limits && input.limits.maxFacets || 10) - 1));
    const auxX = st.auxX > 0 ? Math.min(front - sl(3), st.auxX * ul) : Math.min(front - sl(3), L + edge + sl(6));
    const auxR = st.auxR > 0 ? Math.min(radius - sc(5), st.auxR * u) : Math.min(radius - sc(5), Math.max(sc(18), lensR * auxX / Math.max(1, L - p[0]) * 1.15 + sc(1)));
    const angleSep = (a, b) => { const q = Math.abs(a - b) % (2 * Math.PI); return Math.min(q, 2 * Math.PI - q); };
    // Allocate slots for the superset of jobs once.  Substituting a fill for
    // another one therefore cannot move any of the remaining mirrors.
    const slotMap = {}, placedAngles = [];
    for (const j of baseJobs.concat(extraJob, signJobL, signJobR, supJobL, supJobR)) {
      const d = RF.FarField.dirOf(j.h, j.v, input.spec && input.spec.conv || 'A');
      const base = Math.atan2(d[2], d[1]) + Math.PI;
      let best = null;
      for (let deg = 0; deg < 360; deg += 15) {
        const ang = deg * D, P = [p[0] + auxX, p[1] + auxR * Math.cos(ang), p[2] + auxR * Math.sin(ang)];
        const inc = RF.V.norm(RF.V.sub(P, p)), dot = RF.V.dot(inc, d);
        let sep = Math.PI;
        for (const a of placedAngles) sep = Math.min(sep, angleSep(ang, a));
        let score = Math.min(sep, Math.PI) * 5 + (1 - dot) * 80 - angleSep(ang, base) * 0.5;
        const ihv = RF.FarField.hvOf(inc, input.spec && input.spec.conv || 'A');
        if (st.avoidUpper && ihv[1] >= st.avoidV0 && ihv[1] <= st.avoidV1 && Math.abs(ihv[0]) <= st.avoidH) score -= st.avoidUpper * 1e6;
        if (!best || score > best.score) best = { ang, dot, score };
      }
      slotMap[j.id] = best.ang; placedAngles.push(best.ang);
    }
    const auxGeom = [];
    if (st.aux) for (const j of jobs) {
      const d = RF.FarField.dirOf(j.h, j.v, input.spec && input.spec.conv || 'A'), ang = slotMap[j.id] || 0;
      const ring = auxR * (j.ringScale || 1);
      const P = [p[0] + auxX, p[1] + ring * Math.cos(ang), p[2] + ring * Math.sin(ang)];
      const q = [p[0] + (P[0] - p[0]) * secondActual / auxX,
        p[1] + (P[1] - p[1]) * secondActual / auxX, p[2] + (P[2] - p[2]) * secondActual / auxX];
      auxGeom.push({ j, d, P, q });
    }

    const obscurationAngle = s.obscuration && +s.obscuration.angle > 0 ? +s.obscuration.angle : 0;
    const capRadiusSetting = hasFixedCap || transverseSource ? (st.capWithFixed ? st.capR : 0) : st.capR;
    if (capRadiusSetting > 0) {
      const capDistance = obscurationAngle > 0 ? 4.25 / Math.tan(obscurationAngle * D) + (s.length || 0) / 2 : st.capX;
      const capX = sl(capDistance), capR = sc(capRadiusSetting), capZ0 = sc(st.capZ0);
      const cx = p[0] + Math.max(capX, clearance), t = (cx - p[0]) / Math.max(1, auxX);
      const holes = auxGeom.map((g) => {
        const mr = g.j.r * auxScale * (g.j.scale || 1), src = Math.max(s.radius || 0, (s.length || 0) / 2);
        const hh = (mr + src + sc(st.capExtra)) * t + sc(st.capPad);
        return { y0: (g.P[1] - p[1]) * t - hh, y1: (g.P[1] - p[1]) * t + hh, z0: (g.P[2] - p[2]) * t - hh, z1: (g.P[2] - p[2]) * t + hh };
      });
      const z0 = Math.max(-capR, capZ0), rects = st.capHoles ? maskRectangles(holes, capR, { y0: -capR, y1: capR, z0, z1: capR }) : [{ y0: -capR, y1: capR, z0, z1: capR }];
      for (let i = 0; i < rects.length; i++) { const r = rects[i]; surfaces.push({ type: 'plane', id: 'source_cap_' + i, P: [cx, p[1], p[2]], n: [1, 0, 0],
        clip: { kind: 'poly', pts3: [[cx, p[1] + r.y0, p[2] + r.z0], [cx, p[1] + r.y1, p[2] + r.z0], [cx, p[1] + r.y1, p[2] + r.z1], [cx, p[1] + r.y0, p[2] + r.z1]] },
        optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } }); }
    }

    if (st.mask) {
      const M = Math.min(sc(st.maskOuter), (radius - sc(1.0)) / Math.SQRT2);
      const ri = Math.min(sc(st.maskInner), M * 0.6), top = Math.min(M, sc(st.maskTop));
      const allowed = [
        { y0: -ri, y1: 0, z0: zL, z1: top },
        { y0: 0, y1: ri, z0: zR, z1: top }
      ];
      for (const g of auxGeom) { const hh = (g.j.hole || maskHole) * hs * (g.j.scale || 1); allowed.push({ y0: g.q[1] - p[1] - hh, y1: g.q[1] - p[1] + hh,
        z0: g.q[2] - p[2] - hh, z1: g.q[2] - p[2] + hh }); }
      const rects = maskRectangles(allowed, M);
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i], y0 = r.y0, y1 = r.y1, z0 = r.z0, z1 = r.z1;
        surfaces.push({ type: 'plane', id: 'focus_mask_' + i, P: [F, p[1], p[2]], n: [1, 0, 0],
          clip: { kind: 'poly', pts3: [[F, p[1] + y0, p[2] + z0], [F, p[1] + y1, p[2] + z0],
            [F, p[1] + y1, p[2] + z1], [F, p[1] + y0, p[2] + z1]] },
          optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } });
      }
      const rim = Math.min(sc(st.maskRim), radius - sc(1.0));
      if (rim > M) surfaces.push({ type: 'rev', id: 'focus_mask_rim', O: p.slice(), W: [1, 0, 0], ref: [0, 1, 0],
        seg: { kind: 'line', z0: F - p[0], z1: F - p[0], r0: M, r1: rim }, front: 1,
        optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } });
    } else {
      const sr = Math.min(sc(st.shieldRadius), (radius - sc(1.0)) / Math.SQRT2);
      const srL = Math.min(sc(st.leftShield) || sr, (radius - sc(1.0)) / Math.SQRT2), srR = Math.min(sc(st.rightShield) || sr, (radius - sc(1.0)) / Math.SQRT2);
      const shield = (id, y0, y1, z0, z1) => ({ type: 'plane', id, P: [F, p[1], p[2]], n: [1, 0, 0],
        clip: { kind: 'poly', pts3: [[F, p[1] + y0, p[2] + z0], [F, p[1] + y1, p[2] + z0],
          [F, p[1] + y1, p[2] + z1], [F, p[1] + y0, p[2] + z1]] },
        optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } });
      if (st.shieldHoles) {
        const holes = auxGeom.map((g) => { const hh = (g.j.hole || maskHole) * hs * (g.j.scale || 1); return { y0: g.q[1] - p[1] - hh, y1: g.q[1] - p[1] + hh, z0: g.q[2] - p[2] - hh, z1: g.q[2] - p[2] + hh }; });
        const left = maskRectangles(holes, srL, { y0: -srL, y1: 0, z0: -srL, z1: zL });
        const right = maskRectangles(holes, srR, { y0: 0, y1: srR, z0: -srR - sc(st.rightDrop), z1: zR });
        left.forEach((r, i) => surfaces.push(shield('cutoff_left_' + i, r.y0, r.y1, r.z0, r.z1)));
        right.forEach((r, i) => surfaces.push(shield('cutoff_right_' + i, r.y0, r.y1, r.z0, r.z1)));
      } else {
        surfaces.push(shield('cutoff_left', -srL, 0, -srL, zL), shield('cutoff_right', 0, srR, -srR - sc(st.rightDrop), zR));
      }
      if (st.patchMode & 1) {
        const holes = auxGeom.map((g) => { const hh = (g.j.hole || maskHole) * hs * (g.j.scale || 1); return { y0: g.q[1] - p[1] - hh, y1: g.q[1] - p[1] + hh, z0: g.q[2] - p[2] - hh, z1: g.q[2] - p[2] + hh }; });
        maskRectangles(holes, sc(40), st.patchWide ? { y0: sc(18), y1: sc(28), z0: sc(-10), z1: 0 } : { y0: sc(20), y1: sc(24), z0: sc(-6), z1: sc(-2) }).forEach((r, i) => surfaces.push(shield('patch_right_' + i, r.y0, r.y1, r.z0, r.z1)));
      }
      if (st.patchMode & 2) {
        const holes = auxGeom.map((g) => { const hh = (g.j.hole || maskHole) * hs * (g.j.scale || 1); return { y0: g.q[1] - p[1] - hh, y1: g.q[1] - p[1] + hh, z0: g.q[2] - p[2] - hh, z1: g.q[2] - p[2] + hh }; });
        maskRectangles(holes, sc(40), { y0: 0, y1: sc(st.patchCY), z0: sc(st.patchCZ0), z1: sc(st.patchCZ1) }).forEach((r, i) => surfaces.push(shield('patch_center_' + i, r.y0, r.y1, r.z0, r.z1)));
      }
      if (st.upperShield > 0) {
        const M = Math.min(sc(st.upperShield), (radius - sc(1.0)) / Math.SQRT2);
        const holes = auxGeom.map((g) => { const hh = (g.j.hole || maskHole) * hs * (g.j.scale || 1); return { y0: g.q[1] - p[1] - hh, y1: g.q[1] - p[1] + hh, z0: g.q[2] - p[2] - hh, z1: g.q[2] - p[2] + hh }; });
        const regions = [{ y0: -M, y1: -sc(st.upperY), z0: sc(st.upperZ), z1: M }, { y0: sc(st.upperY), y1: M, z0: sc(st.upperZ), z1: M }];
        regions.forEach((B, side) => maskRectangles(holes, M, B).forEach((r, i) => surfaces.push(shield('upper_baffle_' + side + '_' + i, r.y0, r.y1, r.z0, r.z1))));
      }
      if (sc(st.shieldRim) > Math.max(srL, srR)) surfaces.push({ type: 'rev', id: 'shield_outer_rim', O: p.slice(), W: [1, 0, 0], ref: [0, 1, 0],
        seg: { kind: 'line', z0: F - p[0], z1: F - p[0], r0: Math.max(srL, srR), r1: Math.min(sc(st.shieldRim), radius - sc(1)) }, front: 1,
        optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } });
    }

    if (sc(st.stopR) > lensR) surfaces.push({ type: 'rev', id: 'lens_field_stop', O: [L, p[1], p[2]], W: [1, 0, 0], ref: [0, 1, 0],
      seg: { kind: 'line', z0: 0, z1: 0, r0: lensR, r1: Math.min(sc(st.stopR), radius - sc(1)) }, front: 1,
      optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } });
    if (st.lensHood) surfaces.push({ type: 'rev', id: 'lens_hood', O: [L, p[1], p[2]], W: [1, 0, 0], ref: [0, 1, 0],
      seg: { kind: 'line', z0: 0, z1: edge + sl(0.2), r0: lensR, r1: lensR }, front: 1,
      optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } });
    if (sc(st.lensStop) > 0 && sc(st.lensStop) < lensR) surfaces.push({ type: 'rev', id: 'lens_aperture_stop', O: [L, p[1], p[2]], W: [1, 0, 0], ref: [0, 1, 0],
      seg: { kind: 'line', z0: -sl(1), z1: -sl(1), r0: sc(st.lensStop), r1: lensR }, front: 1,
      optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } });
    surfaces.push({ type: 'lens', id: 'projector_lens', O: [L, p[1], p[2]], W: [1, 0, 0], ref: [0, 1, 0], r: lensR,
      front: { z: 0, R: (n - 1) * lensF, k: -n * n }, back: { z: edge }, ior: n, fresnelT: 0.96 });
    if (st.imageStop > 0) {
      const objectDistance = Math.max(1, L - p[0]);
      let imageX = L + lensF * objectDistance / Math.max(1, objectDistance - lensF) + sl(st.imageStopShift);
      imageX = Math.max(L + edge + sl(1), Math.min(front - sl(2), imageX));
      surfaces.push({ type: 'plane', id: 'direct_image_stop', P: [imageX, p[1], p[2]], n: [1, 0, 0],
        clip: { kind: 'disc', r: Math.min(sc(st.imageStop), radius - sc(1)) }, optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } });
    }
    for (const g of auxGeom) {
      const j = g.j, P = g.P, d = g.d, mr = j.r * auxScale * (j.scale || 1);
      const di = (j.di === undefined ? st.auxDi : j.di) * ul;
      surfaces.push({ type: 'facet', id: j.id, P, S0: p.slice(), Z: [P[0] + d[0] * 1000, P[1] + d[1] * 1000, P[2] + d[2] * 1000],
        flat: !(di > 0), di: di > 0 ? di : 1e308, clip: { kind: 'disc', r: mr },
        optics: { interaction: 'reflect', reflectivity } });
      if (st.backplates) {
        const sh = RF.V.norm(RF.V.sub(p, P)), normal = RF.V.norm(RF.V.add(sh, d));
        const projection = (j.hole || maskHole) * hs * (j.scale || 1) * auxX / Math.max(1, secondActual);
        const br = mr + sc(0.8);
        surfaces.push({ type: 'plane', id: j.id + '_back', P: RF.V.sub(P, RF.V.mul(normal, sc(0.05))), n: normal,
          clip: { kind: 'disc', r: br }, optics: { interaction: 'absorb', reflectivity: 0, twoSided: true } });
      }
    }
    return { surfaces, needs: { bounces: 8 }, notes: ['ellipsoidal projector; second focus ' + secondActual.toFixed(2) + ' mm, lens f ' + lensF.toFixed(2) + ' mm, mask rectangles ' + surfaces.filter((x) => x.id.startsWith('focus_mask_')).length] };
  }

  RF.Solvers.register({ id: 'halogen-projector-v1', name: 'Halogen projector v1', version: '0.2', modes: ['paint'], settings: [
    { key: 'second', label: 'Second focus distance', type: 'number', min: 12, max: 180, step: 1, default: 80 },
    { key: 'focal', label: 'Lens focal length', type: 'number', min: 12, max: 120, step: 1, default: 35 },
    { key: 'rearFraction', label: 'Rear wall fraction', type: 'number', min: 0.05, max: 0.8, step: 0.05, default: 0.20 },
    { key: 'aperture', label: 'Lens aperture radius', type: 'number', min: 8, max: 80, step: 1, default: 42 },
    { key: 'leftCutoff', label: 'Left cutoff (deg)', type: 'number', min: -3, max: 3, step: 0.05, default: -0.40 },
    { key: 'rightCutoff', label: 'Right cutoff (deg)', type: 'number', min: -3, max: 3, step: 0.05, default: -0.20 },
    { key: 'shieldRadius', label: 'Shield radius', type: 'number', min: 5, max: 100, step: 1, default: 16 },
    { key: 'leftShield', label: 'Left shield half-size', type: 'number', min: 5, max: 60, step: 1, default: 40 },
    { key: 'rightShield', label: 'Right shield half-size', type: 'number', min: 5, max: 60, step: 1, default: 16 },
    { key: 'shieldHoles', label: 'Shield fill corridors', type: 'checkbox', default: true },
    { key: 'shieldRim', label: 'Shield outer rim radius', type: 'number', min: 0, max: 80, step: 1, default: 0 },
    { key: 'lensHood', label: 'Absorbing lens hood', type: 'checkbox', default: false },
    { key: 'lensStop', label: 'Inner lens aperture stop radius', type: 'number', min: 0, max: 80, step: 1, default: 0 },
    { key: 'lensIor', label: 'Lens IOR', type: 'number', min: 1.30, max: 2.0, step: 0.01, default: 1.49 },
    { key: 'aux', label: 'Aim fill mirrors', type: 'checkbox', default: true },
    { key: 'auxScale', label: 'Fill mirror scale', type: 'number', min: 0.1, max: 3, step: 0.05, default: 2.0 },
    { key: 'holeScale', label: 'Fill corridor scale', type: 'number', min: 0.25, max: 3, step: 0.05, default: 0.5 },
    { key: 'auxDi', label: 'Fill imaging distance', type: 'number', min: 0, max: 10000, step: 10, default: 5000 },
    { key: 'auxX', label: 'Fill ring axial distance (0 = automatic)', type: 'number', min: 0, max: 300, step: 1, default: 0 },
    { key: 'auxR', label: 'Fill ring radius (0 = automatic)', type: 'number', min: 0, max: 100, step: 1, default: 0 },
    { key: 'avoidUpper', label: 'Avoid incoming fill directions in glare band', type: 'number', min: 0, max: 1, step: 1, default: 1 },
    { key: 'avoidV0', label: 'Glare-band incoming lower V', type: 'number', min: -20, max: 40, step: 1, default: 8 },
    { key: 'avoidV1', label: 'Glare-band incoming upper V', type: 'number', min: -20, max: 60, step: 1, default: 12 },
    { key: 'avoidH', label: 'Glare-band incoming horizontal half-width', type: 'number', min: 0, max: 90, step: 1, default: 25 },
    { key: 'rightV1', label: 'Right fill 1 height', type: 'number', min: -2, max: 4, step: 0.1, default: 1.5 },
    { key: 'rightV2', label: 'Right fill 2 height', type: 'number', min: -2, max: 4, step: 0.1, default: 1.5 },
    { key: 'rightV3', label: 'Right fill 3 height', type: 'number', min: -2, max: 4, step: 0.1, default: 0.5 },
    { key: 'rightV4', label: 'Right fill 4 height', type: 'number', min: -2, max: 4, step: 0.1, default: 1.5 },
    { key: 'rightCH', label: 'Right 0.5U fill horizontal aim', type: 'number', min: 0, max: 8, step: 0.1, default: 3.0 },
    { key: 'rightScale', label: 'Right 1.5U fill scale', type: 'number', min: 0.1, max: 2, step: 0.05, default: 0.6 },
    { key: 'rightCScale', label: 'Right 0.5U fill scale', type: 'number', min: 0.1, max: 2, step: 0.05, default: 1.5 },
    { key: 'extraSource', label: 'Extra right-fill source slot', type: 'number', min: 0, max: 5, step: 1, default: 2 },
    { key: 'extraH', label: 'Extra fill horizontal aim', type: 'number', min: -20, max: 20, step: 1, default: 2 },
    { key: 'extraV', label: 'Extra fill vertical aim', type: 'number', min: -8, max: 8, step: 0.5, default: 1.5 },
    { key: 'extraR', label: 'Extra fill base radius', type: 'number', min: 1, max: 12, step: 0.5, default: 4 },
    { key: 'extraDi', label: 'Extra fill imaging distance', type: 'number', min: 0, max: 10000, step: 100, default: 5000 },
    { key: 'extraRing', label: 'Extra fill ring-radius scale', type: 'number', min: 0.3, max: 1.2, step: 0.05, default: 1 },
    { key: 'supLeft', label: 'Left supplemental fill replacement slot', type: 'number', min: 0, max: 9, step: 1, default: 0 },
    { key: 'supRight', label: 'Right supplemental fill replacement slot', type: 'number', min: 0, max: 9, step: 1, default: 0 },
    { key: 'supH', label: 'Supplemental fill horizontal aim', type: 'number', min: 5, max: 25, step: 1, default: 12 },
    { key: 'supV', label: 'Supplemental fill vertical aim', type: 'number', min: -6, max: 0, step: 0.5, default: -2 },
    { key: 'supR', label: 'Supplemental fill base radius', type: 'number', min: 1, max: 10, step: 0.5, default: 5 },
    { key: 'supDi', label: 'Supplemental fill imaging distance', type: 'number', min: 0, max: 10000, step: 100, default: 5000 },
    { key: 'signLeft', label: 'Left sign fill replacement slot', type: 'number', min: 0, max: 9, step: 1, default: 2 },
    { key: 'signRight', label: 'Right sign fill replacement slot', type: 'number', min: 0, max: 9, step: 1, default: 1 },
    { key: 'signH', label: 'Sign fill horizontal aim', type: 'number', min: 2, max: 20, step: 1, default: 8 },
    { key: 'signV', label: 'Sign fill vertical aim', type: 'number', min: 1, max: 8, step: 0.5, default: 4 },
    { key: 'signR', label: 'Sign fill base radius', type: 'number', min: 1, max: 10, step: 0.5, default: 4 },
    { key: 'farH', label: 'Wide-angle fill horizontal aim', type: 'number', min: 5, max: 30, step: 1, default: 20 },
    { key: 'farV', label: 'Wide-angle fill vertical aim', type: 'number', min: -8, max: 0, step: 0.5, default: -4 },
    { key: 'farScale', label: 'Wide-angle fill scale', type: 'number', min: 0.2, max: 3, step: 0.1, default: 1 },
    { key: 'farR', label: 'Wide-angle fill base radius', type: 'number', min: 1, max: 10, step: 0.5, default: 5 },
    { key: 'rightDrop', label: 'Right shield downward extension', type: 'number', min: 0, max: 50, step: 1, default: 0 },
    { key: 'capR', label: 'Direct-light source cap radius', type: 'number', min: 0, max: 30, step: 0.5, default: 12 },
    { key: 'capWithFixed', label: 'Also add a synthetic cap with the fixed bulb cap', type: 'checkbox', default: false },
    { key: 'capX', label: 'Source cap distance ahead of filament', type: 'number', min: 5, max: 100, step: 1, default: 20 },
    { key: 'capHoles', label: 'Source cap fill corridors', type: 'checkbox', default: true },
    { key: 'capPad', label: 'Source cap corridor padding', type: 'number', min: 0, max: 5, step: 0.05, default: 0.1 },
    { key: 'capExtra', label: 'Source cap bundle allowance', type: 'number', min: 0, max: 10, step: 0.5, default: 0 },
    { key: 'capZ0', label: 'Source cap lower z (upper-half mask)', type: 'number', min: -100, max: 100, step: 1, default: 2 },
    { key: 'patchMode', label: 'Local glare patch mode', type: 'number', min: 0, max: 3, step: 1, default: 3 },
    { key: 'patchWide', label: 'Wide local right patch', type: 'checkbox', default: true },
    { key: 'patchCY', label: 'Central downward patch outer y', type: 'number', min: 1, max: 30, step: 1, default: 16 },
    { key: 'patchCZ0', label: 'Central downward patch lower z', type: 'number', min: -50, max: -5, step: 1, default: -30 },
    { key: 'patchCZ1', label: 'Central downward patch upper z', type: 'number', min: -40, max: 0, step: 1, default: -16 },
    { key: 'upperShield', label: 'Upper outer baffle size', type: 'number', min: 0, max: 60, step: 1, default: 40 },
    { key: 'upperY', label: 'Upper baffle inner |y|', type: 'number', min: 0, max: 50, step: 1, default: 15 },
    { key: 'upperZ', label: 'Upper baffle lower z', type: 'number', min: -20, max: 40, step: 1, default: 9 },
    { key: 'backplates', label: 'Fill backplates', type: 'checkbox', default: true },
    { key: 'mask', label: 'Second-focus mask', type: 'checkbox', default: false },
    { key: 'maskInner', label: 'Mask window half-width', type: 'number', min: 2, max: 30, step: 0.5, default: 10 },
    { key: 'maskTop', label: 'Mask window top', type: 'number', min: 2, max: 50, step: 1, default: 15 },
    { key: 'maskOuter', label: 'Mask square half-size', type: 'number', min: 5, max: 60, step: 1, default: 40 },
    { key: 'maskRim', label: 'Mask outer rim radius', type: 'number', min: 5, max: 80, step: 1, default: 55 },
    { key: 'maskHole', label: 'Fill corridor half-size', type: 'number', min: 0.5, max: 8, step: 0.25, default: 2.5 },
    { key: 'stopR', label: 'Lens field-stop outer radius', type: 'number', min: 0, max: 80, step: 1, default: 0 },
    { key: 'imageStop', label: 'Direct-image stop radius', type: 'number', min: 0, max: 60, step: 0.5, default: 0 },
    { key: 'imageStopShift', label: 'Direct-image stop shift', type: 'number', min: -100, max: 100, step: 1, default: 0 }
  ], solve });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
