/* Flux headlamp bench: museember11-proj-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-museember11-proj-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* proj-glow-v1 — projector low-beam solver for FMVSS 108 LB2V (as designed, no re-aim).
 *
 * Architecture (1 reflecting surface of the 10 allowed, the rest are free lens/shield parts):
 *   - one ellipsoidal reflector (rev conic) with foci at the filament centre and a second focus
 *     on the (slightly right-tilted) lamp axis beyond the shield: it collects the backward/side
 *     emission and sends it toward the second focus;
 *   - an absorbing shield at the front focal plane of an aspheric (hyperbolic) lens. The shield
 *     edge, as a function of lateral position, is the cut-off line mapped through the lens
 *     (beam V = -z_shield/f, beam H = +y_shield/f, chief-ray mapping); a trimmer strip above the
 *     window caps the beam at about -5.5 deg (foreground share);
 *   - a perforated strip in the shield just above the edge: its local hole fraction sets the
 *     dim glow above the cut-off that FMVSS asks for (sign points 4U/2U, 0.5U/1.5U right zones),
 *     while staying under the zone maxima on the left.
 * Geometry is sized from the envelope (housing radius/depth, source position) and the bulb
 * (luminance from filament size/flux), so it scales across housings and bulb types, axial or
 * side-mounted (the ellipsoid only needs the filament centre). Two short spec traces inside the
 * solve then calibrate (a) the shield edge height per lateral strip (cut-off flatness) and
 * (b) the glow hole fraction (above-cut-off levels), deterministically at the scene seed.
 */
RF.Solvers.register({
  id: 'proj-glow-v1', name: 'Projector + glow shield (FMVSS LB2V)', version: '0.1', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'calibrate', label: 'Calibrate by tracing', type: 'checkbox', default: true },
    { key: 'calibRays', label: 'Calibration rays', type: 'number', min: 100000, step: 50000, default: 700000 },
  ],
  solve(input, settings, tools) {
    const D2R = Math.PI / 180;
    const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
    const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dirOf = (H, V) => { const h = H * D2R, v = V * D2R; return [Math.cos(v) * Math.cos(h), -Math.cos(v) * Math.sin(h), Math.sin(v)]; };
    const conicSag = (R, k, r) => { if (!isFinite(R) || R === 0) return 0; const c = 1 / R, q = 1 - (1 + k) * c * c * r * r; return q < 0 ? NaN : c * r * r / (1 + Math.sqrt(q)); };

    const src = input.source || {};
    const S = (src.pos || [0, 0, 0]).slice();
    const env = input.envelope || { center: [100, 0, 0], half: [120, 60, 60], keepOut: 5 };
    const hc = env.center || [0, 0, 0], hh = env.half || [120, 60, 60];
    const Renv = Math.min(hh[1], hh[2]);
    const xBack = hc[0] - hh[0], xFront = hc[0] + hh[0];
    const Af = Math.max(30, xFront - S[0]), Ab = Math.max(8, S[0] - xBack);
    const keepOut = env.keepOut || 5;
    const refl = (input.limits && input.limits.reflectivity) || 0.9;

    // bulb luminance (cd/mm2) for the glow-duty estimate: surface-emitting filament cylinder
    let lum = 22;
    if (src.kind === 'volume' && src.emission === 'surface' && src.shape === 'cylinder') {
      const skin = 2 * Math.PI * (src.radius || 0.7) * ((src.length || 5) + (src.radius || 0.7));
      lum = (src.power || 1800) / (Math.PI * skin);
    } else if (src.kind === 'planar') {
      const area = src.shape === 'disc' ? Math.PI * (src.radius || 1) ** 2 : (src.w || 2) * (src.h || 2);
      lum = (src.power || 1800) / (Math.PI * Math.max(0.5, area));
    }

    const srcAx = src.axis || [1, 0, 0];
    const plateauEst = 0.30 * lum * Math.pow(0.86 * Renv, 2);
    const P = {
      aLensFrac: 0.86, fLensFrac: 0.87, frontMargin: 6, d1Frac: 0.30, RrFrac: 0.85,
      beamRadiusDeg: 30, hAxis: plateauEst > 26000 ? 0.5 : 0.9, vAxis: 0,
      vCutL: -0.35, vCutR: plateauEst > 30000 ? -0.28 : plateauEst > 22000 ? -0.18 : 0.12, hStep: -0.5, diagHW: 3.5, vBottom: -5.5, yGain: 1,
      shieldMargin: Math.min(22, Math.max(8, 0.27 * Renv)),
      Hb: [-26,-18,-14,-12,-8,-5,-3.5,-2.5,-1.5,-0.5,0.5,1.5,2.5,3.5,5,8,12,14,18,26],
      edgeCorr: [], glow: true, glowAmp: 950, glowAmp2: 300, glowLeftScale: 0.4, glowGapDeg: 0.25,
      glowDisk: Math.min(60000, Math.max(2500, 0.30 * lum * Math.pow(0.86 * Renv, 2))),
      glowScale: 1,
    };
    const vCutOf = (H) => {
      const h0 = P.hStep, h1 = P.hStep + P.diagHW;
      if (H <= h0) return P.vCutL;
      if (H >= h1) return P.vCutR;
      return P.vCutL + (P.vCutR - P.vCutL) * (H - h0) / (h1 - h0);
    };

    function build() {
      const n = 1.49;
      const glass = { interaction: 'refract', reflectivity: 0.9, ior: n, fresnelT: 0.96, twoSided: false };
      const absorb = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
      const minXs = Math.max(20, keepOut + 3);
      let d1 = Math.min(Math.max(P.d1Frac * Renv, keepOut + 2.5), Math.max(keepOut + 2.5, Ab - 4));
      let RrT = P.RrFrac * Renv;
      let aL = Math.min(P.aLensFrac * Renv, Renv - 4);
      let fL = P.fLensFrac * aL;
      const lensEdge = 1.5;
      const sagL = () => conicSag((n - 1) * fL, -n * n, aL);
      let Df = Math.max(18, (RrT * RrT) / d1 - d1);
      Df = Math.min(Df, Math.max(24, Af * 0.78));
      let Delta = 0, xs = 0;
      const setDelta = () => {
        const b = Math.sqrt(Math.max(1, d1 * (d1 + Df)));
        const rr = Math.min(RrT, b * 0.99);
        const aE = d1 + Df / 2;
        const xrimE = Df / 2 - aE * Math.sqrt(Math.max(0, 1 - (rr * rr) / (b * b)));
        const rhoT = fL * Math.tan(P.beamRadiusDeg * D2R);
        Delta = Math.min(Math.max(6, Df - xrimE - 6), Math.max(6, rhoT * (Df / 2) / Math.max(1, rr)));
        xs = Df - Delta;
      };
      setDelta();
      for (let it = 0; it < 90; it++) {
        const exitAx = xs + fL + sagL() + lensEdge;
        if (exitAx <= Af - P.frontMargin && xs >= minXs) break;
        if (xs < minXs) { Df *= 0.9; setDelta(); continue; }
        Df *= 0.96; aL *= 0.97; fL *= 0.98;
        if (fL < 0.5 * aL) fL = 0.5 * aL;
        if (aL < 11) aL = 11;
        setDelta();
      }
      // final fit guarantee: pull shield forward until the lens exit is inside
      const exitAx = xs + fL + sagL() + lensEdge;
      if (exitAx > Af - 3) xs = Math.max(minXs, Af - 3 - (fL + sagL() + lensEdge));
      const bOf = Math.sqrt(Math.max(1, d1 * (d1 + Df)));
      let Rr = Math.min(RrT, bOf * 0.99);
      aL = Math.min(aL, Math.max(11, Rr * 1.45), Renv - 3);
      const rhoAt = (D, xs_) => {
        const a = d1 + D / 2, c = D / 2, b = Math.sqrt(Math.max(1e-9, a * a - c * c));
        const rr = Math.min(Rr, b * 0.995);
        const xrim = D / 2 - a * Math.sqrt(Math.max(0, 1 - (rr * rr) / (b * b)));
        return { rho: rr * Math.max(0, (D - xs_)) / Math.max(1, (D - xrim)), xrim, rr };
      };
      const rhoDisk = rhoAt(Df, xs).rho, xrim = rhoAt(Df, xs).xrim;
      // frame
      const A = dirOf(P.hAxis, P.vAxis);
      let Y = norm3(cross([0, 0, 1], A)); if (Math.hypot(Y[0], Y[1], Y[2]) < 1e-9) Y = [0, 1, 0];
      const Z = cross(A, Y);
      const pt = (axial, yy, zz) => add(S, add(mul(A, axial), add(mul(Y, yy), mul(Z, zz))));
      const xLv = xs + fL;
      const out = [];
      // reflector
      {
        const a = d1 + Df / 2, b = bOf;
        const Rc = b * b / a, kc = (b / a) * (b / a) - 1;
        const rr = Math.min(Rr, b * 0.995);
        out.push({ type: 'rev', id: 'refl', O: S.slice(), W: A.slice(), ref: Y.slice(),
          seg: { kind: 'conic', zv: -d1, R: Rc, k: kc, r0: 0, r1: rr }, front: -1,
          optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } });
      }
      // shield
      const Hb = P.Hb, corr = P.edgeCorr;
      const yAt = (H) => fL * Math.tan(H * D2R);
      const zzAt = (H, V, i) => -fL * Math.tan((V - P.vAxis) * D2R) + (corr[i] || 0);
      let shieldExtent = Math.min(rhoDisk + P.shieldMargin, 0.62 * Renv);
      shieldExtent = Math.max(shieldExtent, Math.min(rhoDisk + 4, 0.62 * Renv));
      const Csh = pt(xs, 0, 0);
      const planeSurf = (id, ptsYZ) => out.push({ type: 'plane', id, P: Csh.slice(), n: A.slice(),
        clip: { kind: 'poly', pts3: ptsYZ.map(([yy, zz]) => pt(xs, yy, zz)) }, optics: absorb });
      const glowOn = P.glow !== false;
      const gapMm = fL * Math.tan(P.glowGapDeg * D2R);
      const glowLo = -fL * Math.tan((5.0 - P.vAxis) * D2R);
      const gy0 = yAt(-14 - P.hAxis), gy1 = yAt(14 - P.hAxis);
      const edgeZatY = (yy) => {
        const H = Math.atan(yy / fL) / D2R + P.hAxis;
        return -fL * Math.tan((vCutOf(H) - P.vAxis) * D2R);
      };
      for (let i = 0; i < Hb.length - 1; i++) {
        const H0 = Hb[i], H1 = Hb[i + 1];
        const y0 = yAt(H0 - P.hAxis), y1 = yAt(H1 - P.hAxis);
        const z0 = zzAt(H0, vCutOf(H0), i), z1 = zzAt(H1, vCutOf(H1), i + 1);
        if (glowOn && y1 > gy0 && y0 < gy1) {
          planeSurf('shb' + i, [[y0, -shieldExtent], [y1, -shieldExtent], [y1, glowLo], [y0, glowLo]]);
          planeSurf('sha' + i, [[y0, z0 - gapMm], [y1, z1 - gapMm], [y1, z1], [y0, z0]]);
        } else {
          planeSurf('sh' + i, [[y0, -shieldExtent], [y1, -shieldExtent], [y1, z1], [y0, z0]]);
        }
        if (P.vBottom !== null && P.vBottom !== undefined) {
          const zb = -fL * Math.tan((P.vBottom - P.vAxis) * D2R);
          planeSurf('sht' + i, [[y0, zb], [y1, zb], [y1, shieldExtent], [y0, shieldExtent]]);
        }
      }
      {
        const yFirst = yAt(Hb[0] - P.hAxis), yLast = yAt(Hb[Hb.length - 1] - P.hAxis);
        const zFirst = zzAt(Hb[0], vCutOf(Hb[0]), 0), zLast = zzAt(Hb[Hb.length - 1], vCutOf(Hb[Hb.length - 1]), corr.length - 1);
        planeSurf('shLend', [[-shieldExtent, -shieldExtent], [yFirst, -shieldExtent], [yFirst, zFirst], [-shieldExtent, zFirst]]);
        planeSurf('shRend', [[yLast, -shieldExtent], [shieldExtent, -shieldExtent], [shieldExtent, zLast], [yLast, zLast]]);
        if (P.vBottom !== null && P.vBottom !== undefined) {
          const zb = -fL * Math.tan((P.vBottom - P.vAxis) * D2R);
          planeSurf('shtL', [[-shieldExtent, zb], [yFirst, zb], [yFirst, shieldExtent], [-shieldExtent, shieldExtent]]);
          planeSurf('shtR', [[yLast, zb], [shieldExtent, zb], [shieldExtent, shieldExtent], [yLast, shieldExtent]]);
        }
      }
      if (glowOn) {
        const pc = Math.max(0.45, fL * Math.tan(0.9 * D2R));
        const IDisk = P.glowDisk || 15000;
        let ci = 0;
        for (let yy = gy0 + pc / 2; yy < gy1; yy += pc) {
          const top = edgeZatY(yy) - gapMm;
          for (let zz = glowLo + pc / 2; zz < top + pc; zz += pc) {
            const H = Math.atan(yy / fL) / D2R + P.hAxis;
            const V = -Math.atan(zz / fL) / D2R + P.vAxis;
            let Ig = P.glowAmp * Math.exp(-0.5 * (Math.pow((H - 2.0) / 4.5, 2) + Math.pow((V - 0.55) / 1.05, 2)));
            if (H < 0) Ig *= P.glowLeftScale;
            Ig += P.glowAmp2 * Math.exp(-0.5 * (Math.pow(H / 8, 2) + Math.pow((V - 3.2) / 2.2, 2)));
            const rhoA = Math.hypot(H, V);
            const diskEquiv = IDisk / Math.pow(1 + Math.pow(rhoA / 10, 2), 2);
            let duty = Math.min(0.85, Math.max(0, Ig * (P.glowScale || 1) / Math.max(800, diskEquiv)));
            if (duty > 0.8) continue;
            const side = duty < 0.015 ? pc * 1.02 : pc * Math.sqrt(Math.max(0, 1 - duty));
            const h = side / 2;
            const zHi = Math.min(zz + h, top);
            if (zz - h >= top) continue;
            planeSurf('gl' + (ci++), [[yy - h, zz - h], [yy + h, zz - h], [yy + h, zHi], [yy - h, zHi]]);
          }
        }
      }
      // lens
      {
        const R = (n - 1) * fL, k = -n * n;
        const sag = conicSag(R, k, aL), t = sag + lensEdge;
        out.push({ type: 'rev', id: 'lensFront', O: S.slice(), W: A.slice(), ref: Y.slice(), seg: { kind: 'conic', zv: xLv, R, k, r0: 0, r1: aL }, front: 1, optics: glass });
        out.push({ type: 'rev', id: 'lensEdge', O: S.slice(), W: A.slice(), ref: Y.slice(), seg: { kind: 'line', z0: xLv + sag, r0: aL, z1: xLv + t, r1: aL }, front: 1, optics: absorb });
        out.push({ type: 'rev', id: 'lensBack', O: S.slice(), W: A.slice(), ref: Y.slice(), seg: { kind: 'line', z0: xLv + t, r0: 0, z1: xLv + t, r1: aL }, front: 1, optics: glass });
      }
      return { surfaces: out, geom: { xs, fL, aL, d1, Df, Rr, rhoDisk, xrim } };
    }

    const notes = [];
    let built = build();
    // ---- deterministic calibration by tracing (edge flatness + glow level)
    if (settings.calibrate && tools && typeof tools.trace === 'function') {
      try {
        const raysC = Math.max(200000, Math.min(1200000, Math.round(settings.calibRays || 700000)));
        const Hb = P.Hb;
        const edgeIdx = Hb.map((H, i) => i).filter((i) => Math.abs(Hb[i]) <= 12);
        const Vs = []; for (let v = -2; v <= 2.01; v += 0.2) Vs.push(+v.toFixed(2));
        const glowPts = [[2,1.5,850],[3,1.5,800],[1,2,800],[2,2,700],[-4,2,320],[8,4,220],[-8,4,200],[0,2,650]];
        const probes = [];
        for (const i of edgeIdx) for (const v of Vs) probes.push([Hb[i], v]);
        for (const g of glowPts) probes.push([g[0], g[1]]);
        const tailPts = [[2, 0.5], [3, 0.5]];
        for (const g of tailPts) probes.push(g);
        const nEdgeProbes = edgeIdx.length * Vs.length;
        if (!P.edgeCorr || P.edgeCorr.length !== Hb.length) P.edgeCorr = new Array(Hb.length).fill(0);
        for (let round = 0; round < 3; round++) {
          built = build();
          const r = tools.trace(built.surfaces, { rays: raysC, spec: true, bounces: 3, probe: probes });
          if (!r || !r.spec || !r.spec.probe) break;
          const fL = built.geom.fL;
          // edge corrections
          let k = 0;
          const newCorr = P.edgeCorr.slice();
          for (const i of edgeIdx) {
            const vals = Vs.map(() => r.spec.probe[k++].cd);
            let plateau = 0; for (let q = 0; q < Vs.length; q++) if (Vs[q] <= -1.0 && vals[q] > plateau) plateau = vals[q];
            if (plateau < 700) continue;
            let edge = NaN;
            for (let q = 0; q < Vs.length - 1; q++) {
              if (vals[q] >= 0.5 * plateau && vals[q + 1] < 0.5 * plateau) {
                const t = (vals[q] - 0.5 * plateau) / Math.max(1e-9, vals[q] - vals[q + 1]);
                edge = Vs[q] + t * 0.2; break;
              }
            }
            if (!isFinite(edge)) continue;
            const dV = edge - vCutOf(Hb[i]);
            newCorr[i] = P.edgeCorr[i] + Math.max(-1.5, Math.min(1.5, fL * Math.tan(dV * D2R) * 0.85));
          }
          // mild smoothing over neighbouring breakpoints
          const sm = newCorr.slice();
          for (let i = 1; i < Hb.length - 1; i++) sm[i] = 0.25 * newCorr[i - 1] + 0.5 * newCorr[i] + 0.25 * newCorr[i + 1];
          P.edgeCorr = sm;
          // glow scale from tail-free control points
          const ratios = [];
          glowPts.forEach((g, gi) => {
            const meas = r.spec.probe[nEdgeProbes + gi].cd;
            if (isFinite(meas)) ratios.push(Math.max(meas, 12) / g[2]);
          });
          if (ratios.length) {
            ratios.sort((a, b) => a - b);
            const med = ratios[Math.floor(ratios.length / 2)];
            const fac = Math.max(0.35, Math.min(3.0, med));
            P.glowScale = Math.max(0.15, Math.min(6, (P.glowScale || 1) / fac));
          }
          // right-edge tail safeguard: if the 0.5U right-zone reading is near its 2700 max, drop vCutR
          if (round === 0) {
            const t0 = r.spec.probe[nEdgeProbes + glowPts.length].cd, t1 = r.spec.probe[nEdgeProbes + glowPts.length + 1].cd;
            if (isFinite(t0) && isFinite(t1) && Math.max(t0, t1) > 2100) P.vCutR = Math.max(-0.45, P.vCutR - 0.18);
          }
          tools.progress && tools.progress(0.25 + 0.25 * round);
        }
        notes.push('calibrated: glowScale=' + (P.glowScale || 1).toFixed(2) + ', edgeCorr max ' + Math.max(...P.edgeCorr.map(Math.abs)).toFixed(2) + ' mm');
      } catch (e) {
        notes.push('calibration skipped: ' + (e && e.message || e));
      }
    }
    built = build();
    if (tools.progress) tools.progress(1);
    notes.push('projector: xs=' + built.geom.xs.toFixed(0) + ' f=' + built.geom.fL.toFixed(0) + ' lensR=' + built.geom.aL.toFixed(0) + ' reflR=' + built.geom.Rr.toFixed(0) + ' Df=' + built.geom.Df.toFixed(0) + ' lum=' + lum.toFixed(1));
    return { surfaces: built.surfaces, needs: { bounces: 3 }, notes };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
