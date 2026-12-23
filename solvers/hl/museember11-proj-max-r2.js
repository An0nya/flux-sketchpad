/* Flux headlamp bench: museember11-proj-max-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-museember11-proj-max-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Projector low-beam solver for FMVSS 108 LB2V (see solvers/NOTES.md).
   Ellipsoid bowl (filament -> lens focal point), aspheric lens at the front, cut-off shield
   with small dimmed glass windows at the focal-plane points of the above-horizon test points,
   two ellipsoid patches imaging the filament to the (+-20 deg, -4 deg) points, slotted panel
   tube. The projector axis is tilted by (dh, dv) so the beam peak lands on the regulation
   hotspot; the shield edge shape is then corrected by two internal spec traces (edge position
   at the three inclination scans, hotspot level, sign-point levels). Deterministic: parametric
   build + traces at the scene seed only. */
RF.Solvers.register({
  id: 'proj-hl', name: 'Projector LB2V (ellipsoid bowl + shield windows + wide patches)', version: '0.2',
  modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'dh', label: 'Beam shift right (deg)', type: 'number', min: -3, max: 3, step: 0.1, default: 1.0 },
    { key: 'dv', label: 'Beam shift down (deg, negative = down)', type: 'number', min: -2, max: 2, step: 0.05, default: -0.15 },
    { key: 'fscale', label: 'Focal length scale', type: 'number', min: 0.5, max: 2, step: 0.05, default: 1 },
    { key: 'dfscale', label: 'Bowl focal separation scale', type: 'number', min: 0.4, max: 2.5, step: 0.05, default: 1 },
    { key: 'fb', label: 'Trace feedback (edge straightening)', type: 'checkbox', default: true },
  ],
  solve(input, s, tools) {
    const V = RF.V, D2R = Math.PI / 180;
    const env = input.envelope, S = input.source.pos.slice();
    const cy = env.center[1], cz = env.center[2];
    const backX = env.center[0] - env.half[0], frontX = env.center[0] + env.half[0];
    const Renv = Math.min(env.half[1], env.half[2]), depth = 2 * env.half[0];
    const refl = input.limits.reflectivity, n = 1.49;
    const glass = { interaction: 'refract', reflectivity: 0.9, ior: n, fresnelT: 0.96, twoSided: false };
    const absorb = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
    const conv = (input.spec && input.spec.conv) || 'A';
    const fscale = +s.fscale || 1, dfscale = +s.dfscale || 1;

    function build(P) {
      const dh = P.dh, dv = P.dv;
      const tiltRad = Math.hypot(dh, dv) * D2R;
      const Wp = V.norm(RF.FarField.dirOf(dh, dv, conv));
      let aV = V.norm(V.sub([0, 0, 1], V.mul(Wp, Wp[2])));
      let aH = V.sub([0, 1, 0], V.mul(Wp, Wp[1])); aH = V.norm(V.sub(aH, V.mul(aV, V.dot(aH, aV)))); // aH ~ world +y: local Y = f*tan(H)
      const Pt = (u, Y, Z) => V.add(S, V.add(V.mul(Wp, u), V.add(V.mul(aH, Y || 0), V.mul(aV, Z || 0))));
      const surf = [];
      const uFront = (frontX - 3 - S[0]) / Wp[0];
      const lensOff = Math.sin(tiltRad) * uFront;
      let aL = Math.min(Renv * 0.88, 0.24 * depth + 6) - lensOff - 2;
      aL = Math.max(18, Math.min(aL, Renv - lensOff - 2));
      let f = Math.max(16, aL * 0.72 * fscale);
      const klens = -n * n, edgeT = 1.5;
      let sagL = RF.Geo.conicSag((n - 1) * f, klens, aL);
      for (let it = 0; it < 10 && !(sagL > 0 && isFinite(sagL)); it++) { aL *= 0.85; sagL = RF.Geo.conicSag((n - 1) * f, klens, aL); }
      const keep = env.keepOut || 5;
      const vb = Math.max(keep + 4.5, Math.min(0.045 * depth, (S[0] - backX) - 3));
      const bowlParams = (Dfx) => {
        const aEll = vb + Dfx / 2, eEll = (Dfx / 2) / aEll, Rell = aEll * (1 - eEll * eEll), kell = -eEll * eEll;
        const bSemi = Rell / Math.sqrt(Math.max(1e-9, 1 - eEll * eEll));
        const rimOff = Math.sin(tiltRad) * Math.max(0, -vb + aEll);
        const r1 = Math.max(10, Math.min(Renv * 0.92 - rimOff, bSemi * 0.97));
        const sagB = RF.Geo.conicSag(Rell, kell, r1);
        return { aEll, eEll, Rell, kell, bSemi, r1, sagB, rimU: -vb + sagB };
      };
      let Df = Math.min(150, Math.max(24, (uFront - f - sagL - edgeT) * dfscale));
      let bp = bowlParams(Df), reduced = false;
      for (let it = 0; it < 16; it++) { // bound rim magnification: long housings otherwise blow up the blur disc
        const mT = Math.hypot(Df - bp.rimU, bp.r1) / Math.max(1e-9, Math.hypot(bp.rimU, bp.r1));
        if (mT <= 1.65) break;
        Df *= 0.92; reduced = true; bp = bowlParams(Df);
      }
      if (reduced) {
        f = Math.max(f, 0.36 * Df);
        sagL = RF.Geo.conicSag((n - 1) * f, klens, aL);
        if (!(sagL > 0 && isFinite(sagL))) { aL *= 0.85; sagL = RF.Geo.conicSag((n - 1) * f, klens, aL); }
        if (Df + f + sagL + edgeT > uFront) { Df = Math.max(24, uFront - f - sagL - edgeT); bp = bowlParams(Df); }
      }
      const { Rell, kell, r1, sagB, rimU } = bp;
      surf.push({ type: 'rev', id: 'lensFront', O: S.slice(), W: Wp, ref: aH, seg: { kind: 'conic', zv: Df + f, R: (n - 1) * f, k: klens, r0: 0, r1: aL }, front: 1, optics: glass });
      surf.push({ type: 'rev', id: 'lensEdge', O: S.slice(), W: Wp, ref: aH, seg: { kind: 'line', z0: Df + f + sagL, r0: aL, z1: Df + f + sagL + edgeT, r1: aL }, front: 1, optics: absorb });
      surf.push({ type: 'rev', id: 'lensExit', O: S.slice(), W: Wp, ref: aH, seg: { kind: 'line', z0: Df + f + sagL + edgeT, r0: 0, z1: Df + f + sagL + edgeT, r1: aL }, front: 1, optics: glass });
      surf.unshift({ type: 'rev', id: 'bowl', O: Pt(-vb, 0, 0), W: Wp, ref: aH, seg: { kind: 'conic', zv: 0, R: Rell, k: kell, r0: 0, r1 }, front: -1, optics: { interaction: 'reflect', reflectivity: refl, ior: 1.49, fresnelT: 0.96, twoSided: false } });
      // wide-patch placement (computed before the shield so the plate can leave their rays a path)
      let capAng = 0;
      for (const fx of (input.fixed || [])) {
        if (fx.clip && fx.clip.kind === 'disc' && fx.P) {
          const d = V.len(V.sub(fx.P, S));
          if (d > 1) capAng = Math.max(capAng, Math.atan((fx.clip.r || 4.25) / d) / D2R);
        }
      }
      const polar = Math.min(40, Math.max(36, capAng + 6)); // degrees from housing axis (outside the bulb cap cone, off grazing incidence)
      let xp = Df * 0.60;
      xp = Math.max(xp, rimU + 16); xp = Math.min(xp, Math.max(rimU + 16, Df - 12));
      let radial = xp * Math.tan(polar * D2R);
      const radMax = Renv * 0.78;
      if (radial > radMax) { radial = radMax; xp = Math.max(rimU + 16, radial / Math.tan(polar * D2R)); }
      const patchCrossY = radial * Math.sin(55 * D2R) + Math.max(0, Df - xp) * Math.tan(20 * D2R);
      // shield: edge height zEdge(Y); for Y<=0 the plateau carries feedback offsets at the
      // inclination-scan nodes (abs h = -3.5, -2.5, -1.5), interpolated in Y.
      const xSh = Df, fSh = f;
      const srcAx = input.source.axis || [1, 0, 0];
      const transverse = Math.abs(srcAx[0]) < 0.5; // filament across the beam (side mount)
      const vc0 = -0.35 - dv, vcR = (transverse ? -0.20 : 0.10) - dv;
      const zL0 = -fSh * Math.tan(vc0 * D2R), zR = -fSh * Math.tan(vcR * D2R);
      const shOff = Math.sin(tiltRad) * Df;
      const YW = Math.max(12, Math.min(Math.min(0.62 * Renv, 40), (Renv - shOff - 2) / Math.SQRT2, patchCrossY - 3));
      const Hdown = YW, Ystep = fSh * Math.tan(1.0 * D2R);
      const Yn = (habs) => fSh * Math.tan((habs - dh) * D2R);
      const nodes = [[-YW, P.off[0]], [Yn(-3.5), P.off[0]], [Yn(-2.5), P.off[1]], [Yn(-1.5), P.off[2]], [0, P.off[2]]];
      const zEdge = (Y) => {
        // side-mounted filament: spot is Y-elongated, so drop the edge away from the centre
        const tiltY = transverse ? (Y < 0 ? 0.13 * -Y : Y > Ystep ? 0.09 * (Y - Ystep) : 0) : 0;
        if (Y > 0) return (Y >= Ystep ? zR : (zL0 + P.off[2]) + (zR - (zL0 + P.off[2])) * (Y / Ystep)) + tiltY;
        for (let i = 0; i < nodes.length - 1; i++) {
          const [y0, o0] = nodes[i], [y1, o1] = nodes[i + 1];
          if (Y >= y0 && Y <= y1) return zL0 + (y1 > y0 ? o0 + (o1 - o0) * (Y - y0) / (y1 - y0) : o0) + tiltY;
        }
        return zL0 + P.off[0] + tiltY;
      };
      const wyS = f * Math.tan(2.4 * D2R), wzS = f * Math.tan(1.7 * D2R);
      const winDefs = [
        { h: -9, v: 4.5, T: P.winT[0] }, { h: 9, v: 4.5, T: P.winT[0] },
        { h: -3.5, v: 2.6, T: P.winT[1], wy: wyS, wz: wzS * 0.85 },
        { h: 2.0, v: 1.5, T: P.winT[2], wy: wyS * 1.55, wz: wzS * 0.6 },
      ];
      const wins = winDefs.map(w => {
        const hl = w.h - dh, vl = w.v - dv, wy = w.wy || wyS, wz = w.wz || wzS;
        return { y0: fSh * Math.tan(hl * D2R) - wy, y1: fSh * Math.tan(hl * D2R) + wy, z0: -fSh * Math.tan(vl * D2R) - wz, z1: -fSh * Math.tan(vl * D2R) + wz, T: w.T };
      });
      let pk = 0;
      const quadPiece = (ptsYZ) => { surf.push({ type: 'plane', id: 'sh' + (pk++), P: Pt(xSh, 0, 0), n: Wp.slice(), clip: { kind: 'poly', pts3: ptsYZ.map(([y, z]) => Pt(xSh, y, z)) }, optics: absorb }); };
      const ycrit = [...new Set([-YW, 0, Ystep, YW, Yn(-3.5), Yn(-2.5), Yn(-1.5), ...wins.flatMap(w => [Math.max(-YW, Math.min(YW, w.y0)), Math.max(-YW, Math.min(YW, w.y1))])])].sort((a, b) => a - b);
      for (let i = 0; i < ycrit.length - 1; i++) {
        const ya = ycrit[i], yb = ycrit[i + 1]; if (yb - ya < 1e-9) continue;
        const zEa = zEdge(ya), zEb = zEdge(yb), zTop = Math.max(zEa, zEb);
        const hs = wins.filter(w => w.y0 <= ya + 1e-9 && w.y1 >= yb - 1e-9).sort((a, b) => a.z0 - b.z0);
        let cur = -Hdown;
        for (const w of hs) { if (w.z0 > cur) quadPiece([[ya, cur], [yb, cur], [yb, Math.min(w.z0, zTop)], [ya, Math.min(w.z0, zTop)]]); cur = Math.max(cur, w.z1); }
        if (cur < zTop - 1e-9) quadPiece([[ya, cur], [yb, cur], [yb, zEb], [ya, zEa]]);
      }
      for (const w of wins) {
        const yc = (w.y0 + w.y1) / 2, hy = (w.y1 - w.y0) / 2 + 0.3, hz = (w.z1 - (w.z0 - 0.3)) / 2, zc = (w.z1 + (w.z0 - 0.3)) / 2, tt = Math.sqrt(Math.max(0.001, w.T));
        const go = { interaction: 'refract', reflectivity: 0.9, ior: n, fresnelT: tt, twoSided: false };
        surf.push({ type: 'plane', id: 'winIn' + pk, P: Pt(xSh - 0.4, yc, zc), n: V.mul(Wp, -1), clip: { kind: 'rect', hx: hy, hy: hz, ref: aH }, optics: go });
        surf.push({ type: 'plane', id: 'winOut' + pk++, P: Pt(xSh + 0.4, yc, zc), n: Wp.slice(), clip: { kind: 'rect', hx: hy, hy: hz, ref: aH }, optics: go });
      }
      // wide patches (placement computed above, before the shield)
      const pScale = Math.min(1, Renv / 60);
      const patchAz = [];
      for (const hSign of (input.limits.maxFacets >= 3 ? [-1, 1] : [])) {
        const Pp = [S[0] + xp, cy - hSign * radial * Math.sin(55 * D2R), cz - radial * Math.cos(55 * D2R)];
        const d = RF.FarField.dirOf(hSign * 20, -4, conv);
        patchAz.push(Math.atan2(V.dot(d, aH), V.dot(d, aV)));
        const Far = V.add(Pp, V.mul(d, 900));
        const nf = V.norm(V.add(V.norm(V.sub(S, Pp)), V.norm(V.sub(Far, Pp))));
        const e1 = V.inPlane(nf, [1, 0, 0]), e2 = V.cross(nf, e1);
        const sc = pScale * Math.max(0.6, Math.min(1.4, 95 / Math.max(40, xp)));
        let hwS = 24 * sc, hhS = 20 * sc;
        for (let shrink = 0; shrink < 7; shrink++) {
          const corners = [[hwS, hhS], [hwS, -hhS], [-hwS, -hhS], [-hwS, hhS]].map(([a, b]) => {
            const q = V.add(Pp, V.add(V.mul(e1, a), V.mul(e2, b)));
            const dy = q[1] - cy, dz = q[2] - cz, rr = Math.hypot(dy, dz), rmax = Renv - 9;
            if (rr > rmax) { q[1] = cy + dy * rmax / rr; q[2] = cz + dz * rmax / rr; }
            q[0] = Math.max(backX + 6, Math.min(frontX - 6, q[0]));
            return q;
          });
          const trial = { type: 'facet', id: 'wideP' + (hSign < 0 ? 'L' : 'R'), P: Pp, S0: S.slice(), Z: Far, di: 900, flat: false, clip: { kind: 'poly', pts3: corners }, optics: { interaction: 'reflect', reflectivity: refl, ior: 1.49, fresnelT: 0.96, twoSided: false } };
          let ok = shrink === 6;
          if (!ok) {
            try {
              const G = RF.Geo.compile([trial]);
              ok = true;
              for (const poly of RF.Geo.outline(G, 0)) for (const p of poly) {
                if (!RF.Geo.envInside(env, p, -0.01) || V.len(V.sub(p, S)) < keep + 0.5) { ok = false; break; }
              }
            } catch (e) { ok = false; }
          }
          if (ok) { surf.push(trial); break; }
          hwS *= 0.82; hhS *= 0.82;
        }
      }
      // panel tube with slots for the wide-patch rays
      {
        const Rt = aL + 2.5, u0 = rimU + 3, u1 = Math.min(uFront - 2, Df + f + sagL + edgeT + 18);
        const slot = (phi) => patchAz.some(a => { let dd = phi - a; dd = dd > Math.PI ? dd - 2 * Math.PI : dd < -Math.PI ? dd + 2 * Math.PI : dd; return dd > -28 * D2R && dd < 38 * D2R; });
        let pi = 0;
        for (let k = 0; k < 24; k++) {
          const phi = (k + 0.5) * 15 * D2R;
          const pm = phi > Math.PI ? phi - 2 * Math.PI : phi;
          if (slot(pm)) continue;
          const pA = phi, pB = phi + 15 * D2R;
          const c = (u, p) => Pt(u, Rt * Math.sin(p), Rt * Math.cos(p));
          const ctr = Pt((u0 + u1) / 2, Rt * Math.sin(phi + 7.5 * D2R), Rt * Math.cos(phi + 7.5 * D2R));
          const nrm = V.norm(V.sub(Pt((u0 + u1) / 2, 0, 0), ctr));
          surf.push({ type: 'plane', id: 'tube' + (pi++), P: ctr, n: nrm, clip: { kind: 'poly', pts3: [c(u0, pA), c(u1, pA), c(u1, pB), c(u0, pB)] }, optics: absorb });
        }
      }
      return { surfaces: surf, info: { f: Math.round(f), aL: Math.round(aL), Df: Math.round(Df), rim: Math.round(r1), capAng: Math.round(capAng) } };
    }

    const P0 = { dh: (+s.dh || 0), dv: (+s.dv || 0), off: [0, 0, 0], winT: [0.20, 0.05, 0.06] };
    let best = build(P0);
    const notes = ['proj-hl v0.2 ' + JSON.stringify(best.info)];
    // ---- trace feedback: place + straighten the judged edge, boost hotspot / sign points
    if (s.fb && tools.trace && input.spec) {
      const SCANV = [-1.4, -1.0, -0.6, -0.2, 0.2, 0.6, 1.0];
      const KEY = [[2, -1.5], [1.3, -0.6], [0, -0.86], [-12, -2], [12, -2], [8, 4], [-8, 4], [-4, 2], [2, 1.5], [2, 0.5], [-4, 0]];
      const PROBES = [];
      for (const h of [-1.5, -2.5, -3.5]) for (const v of SCANV) PROBES.push([h, v]);
      for (const q of KEY) PROBES.push(q);
      const at = (t, h, v) => { const i = PROBES.findIndex(q => q[0] === h && q[1] === v); return i >= 0 && t.spec.probe ? t.spec.probe[i].cd : NaN; };
      const edgeAt = (t, h) => {
        const prof = SCANV.map(v => at(t, h, v));
        if (prof.some(x => !isFinite(x))) return NaN;
        const plateau = Math.max(prof[0], prof[1]);
        if (!(plateau > 0)) return NaN;
        for (let i = 0; i < prof.length - 1; i++) {
          if (prof[i] >= plateau / 2 && prof[i + 1] < plateau / 2) {
            const fr = (prof[i] - plateau / 2) / Math.max(1e-9, prof[i] - prof[i + 1]);
            return SCANV[i] + fr * (SCANV[i + 1] - SCANV[i]);
          }
        }
        return prof[prof.length - 1] < plateau / 2 ? SCANV[0] - 0.4 : SCANV[SCANV.length - 1] + 0.4;
      };
      let P = { dh: P0.dh, dv: P0.dv, off: [0, 0, 0], winT: P0.winT.slice() };
      for (let round = 0; round < 2; round++) {
        let t;
        try { t = tools.trace(best.surfaces, { rays: 900000, spec: true, bounces: 6, probe: PROBES }); }
        catch (e) { break; }
        if (!t || !t.spec || !t.spec.probe) break;
        const fApprox = Math.max(16, best.info.f);
        let target = -0.45;
        if (round === 1) { const tail = at(t, -2.5, 0.6); if (isFinite(tail) && tail > 650) target = -0.85; } // stubborn tail (e.g. side mount): aim the edge lower
        const maxStep = round === 0 ? 0.9 : 0.55;
        const hs = [-3.5, -2.5, -1.5];
        for (let i = 0; i < 3; i++) {
          const e = edgeAt(t, hs[i]);
          if (!isFinite(e)) continue;
          const dz = Math.max(-maxStep, Math.min(maxStep, fApprox * Math.tan((e - target) * D2R)));
          P.off[i] = Math.max(-1.6, Math.min(1.6, P.off[i] + dz));
        }
        const hot = at(t, 2, -1.5);
        if (isFinite(hot) && hot < 18500) P.dh = Math.min(P.dh + 0.35, 2.0);
        const bump = (probeH, probeV, minTarget, idx, fac) => { const v = at(t, probeH, probeV); if (isFinite(v) && v < minTarget) P.winT[idx] = Math.min(0.45, P.winT[idx] * fac); };
        bump(8, 4, 150, 0, 1.7); bump(-8, 4, 150, 0, 1.7); bump(-4, 2, 280, 1, 1.6); bump(2, 1.5, 400, 2, 1.5);
        const hi = at(t, -2.5, 1.0);
        if (isFinite(hi) && hi > 500) P.winT[1] = Math.max(0.008, P.winT[1] * 0.6);
        best = build(P);
        notes.push('fb round ' + round + ': off=' + P.off.map(x => Math.round(x * 100) / 100).join(',') + ' dh=' + Math.round(P.dh * 100) / 100 + ' winT=' + P.winT.map(x => Math.round(x * 1000) / 1000).join(','));
      }
    }
    if (tools.progress) tools.progress(1);
    return { surfaces: best.surfaces, needs: { bounces: 6 }, notes };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
