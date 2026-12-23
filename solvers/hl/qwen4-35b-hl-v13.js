/* Flux headlamp bench: qwen4-35b-hl-v13's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4-35b-hl-v13--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// LB2V low-beam projector for single-filament halogen bulbs (FMVSS LB2V).
//
// Architecture (all dimensions mm, optical axis +x from the source):
//   CUP  ellipsoidal reflector, foci S (filament) and F2 = S + (d,0,0). Every ray from the
//        filament centre is imaged onto F2 (ellipsoid property), forming a small bright blob
//        at F2 plus an aberrated halo from the rest of the filament.
//   CT*  eight small ellipsoidal "curtain" facets around the optical axis. Each images S onto a
//        target point T on the blob plane (x = d, offset y_c/z_c). The light they collect would
//        otherwise be absorbed by the annulus; converged at T (above the cut-off edge) it passes
//        the CE hole and the lens maps it to the 9-12 deg skirt band below the cut-off.
//   AN   absorbing annulus at the blob plane, r > holeR: blocks the direct cone and strays.
//   CE*  absorbing cut-off plane at the blob plane covering z <= ze inside the hole, with
//        rectangular pass-through "gaps" that leak controlled sign light (4U/2U/1.5U/0.5U rows).
//   LE/LF/LG  aspheric plano-convex collimating lens (front vertex at d+f), + absorbing rim.
//        The lens inverts: a blob-plane offset (y,z) maps to far-field angle ~ -(n/f)*(y,z).
//
// Known limits (measured, see NOTES.md): the lens mapping saturates near +-14 deg, so the
// +-15/+-20 deg wide-skirt rows cannot be fed; the cut-off edge is soft (blob forward emission
// and direct filament light never cross the CE plane), so the gradient row reads ~0.
RF.Solvers.register({
  id: 'hl-lb2v-projector', name: 'LB2V halogen projector', version: '1.0', modes: ['paint'],
  settings: [],
  solve(input, s, tools) {
    const { V } = RF;
    const S = input.source.pos.slice();
    const lim = input.limits || {};
    const refl = Math.min(0.95, lim.reflectivity !== undefined ? lim.reflectivity : 0.95);

    const d = 30, a = 36, thRim = 90;          // cup: foci S / S+(d,0,0), semi-major a, rim angle
    const f = 19, aLens = 19;                  // lens: focal length, aperture radius
    const ze = 0.24, holeR = 8;                // cut-off edge height, annulus hole radius at the blob plane
    const F2 = [S[0] + d, S[1], S[2]];
    const surf = [];

    // ---- cup: one rev conic (ellipsoid, foci S and F2): zv = rear vertex, R = b^2/a, k = -(c/a)^2
    const c = d / 2, b2 = a * a - c * c, zv = c - a;
    const thR = thRim * Math.PI / 180;
    const tR = (4 * a * a - d * d) / (4 * a - 2 * d * Math.cos(thR));
    const rRim = tR * Math.sin(thR);
    surf.push({
      type: 'rev', id: 'CUP', O: S.slice(), W: [1, 0, 0], ref: [0, 0, 1],
      seg: { kind: 'conic', zv, R: b2 / a, k: -(c * c) / (a * a), r0: 0, r1: rRim },
      front: -1, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
    });

    // ---- curtain: one ellipsoidal facet per target, azimuthally spread so patches never shadow.
    // Targets are blob-plane offsets [y_c, z_c] mm (the lens mapping compresses beyond ~+-3 mm;
    // these were tuned empirically, see NOTES.md).
    const targets = [[-2.02, 0.45], [2.02, 0.45], [-3.0, 0.45], [3.0, 0.45],
                     [-4.1, 0.45], [4.1, 0.45], [-6.0, 0.89], [6.0, 0.89]];
    const azis = [0, 45, 90, 135, 180, 225, 270, 315];
    const curtW = 6;
    let ci = 0;
    for (let ti = 0; ti < targets.length; ti++) {
      const T = [F2[0], F2[1] + targets[ti][0], F2[2] + targets[ti][1]];
      const ST = V.sub(T, S), L = V.dist(S, T), STn = V.norm(ST);
      const u = V.norm(V.cross(STn, [0, 0, 1]));
      const vv = V.cross(STn, u);
      const M = V.madd(S, STn, L / 2);
      const psi = azis[ti % azis.length] * Math.PI / 180;
      let placed = false;
      for (const station of [20, 12, 24, 8]) {
        for (const ae of [0.85, 0.8, 0.92]) {
          const aeL = ae * L, cc = L / 2, b = Math.sqrt(Math.max(1, aeL * aeL - cc * cc));
          const xp = (station - M[0]) / STn[0];
          if (Math.abs(xp) >= aeL * 0.98) continue;
          const rho = b * Math.sqrt(1 - (xp / aeL) * (xp / aeL));
          const dirv = V.add(V.mul(u, Math.cos(psi)), V.mul(vv, Math.sin(psi)));
          const P = V.add(V.add(M, V.mul(STn, xp)), V.mul(dirv, rho));
          // clear the cup-to-blob cone and stay between the cup rim and the blob plane
          const rCone = rRim * (1 - (P[0] - S[0]) / d);
          if (Math.hypot(P[1] - S[1], P[2] - S[2]) < rCone + 2 + curtW * 0.7 || P[0] - S[0] < 4 || P[0] - S[0] > d - 4) continue;
          const di = V.dist(P, T);
          const fq = RF.Geo.facetQuadric(P, S, T, di);
          const n = fq.n, k = V.dot(n, V.sub(P, S));
          const corners = [[-curtW, -curtW], [-curtW, curtW], [curtW, curtW], [curtW, -curtW]];
          const flat = corners.map(([cy, cz]) => {
            const C4 = [P[0], P[1] + cy, P[2] + cz];
            const dd = V.norm(V.sub(C4, S)), dn = V.dot(n, dd);
            return dn < 0 ? V.madd(S, dd, k / dn) : null;
          });
          if (flat.some((p) => !p)) continue;
          // snap the flat corners back onto the (S,T) quadric so the facet really images S -> T
          const pts3 = flat.map((p) => {
            const dq = V.norm(V.sub(p, S)), want = V.dist(S, p);
            const roots = RF.Geo.quadricRay(fq.A, fq.b, P, S, dq).filter((tt) => tt > 0);
            if (!roots.length) return p;
            const tt = roots.reduce((m, x) => (Math.abs(x - want) < Math.abs(m - want) ? x : m), Infinity);
            return isFinite(tt) ? V.madd(S, dq, tt) : p;
          });
          if (pts3.some((p) => !isFinite(p[0]))) continue;
          surf.push({ type: 'facet', id: 'CT' + (ci++), P, S0: S.slice(), Z: T, flat: false, di, clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } });
          placed = true;
          break;
        }
        if (placed) break;
      }
    }

    // ---- annulus at the blob plane: blocks everything crossing x = d beyond holeR
    const absorb = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
    surf.push({ type: 'rev', id: 'AN', O: S.slice(), W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'line', z0: d, r0: holeR, z1: d, r1: 60 }, front: 1, optics: absorb });

    // ---- cut-off plane with sign-light gaps: band-decompose the plane into rects around the gaps.
    // Gaps (tuned empirically): G1 right 0.5U band, G2 left 2U point, G3/G4 the 4U 8L/8R points.
    const gaps = [[-0.50, -0.28, -0.22, -0.08], [0.80, 1.40, -0.545, -0.515],
                  [-3.40, -1.80, -1.55, -1.35], [1.80, 3.40, -1.55, -1.35]];
    const zb = new Set([ze - 10, ze]);
    for (const g of gaps) { zb.add(g[2]); zb.add(g[3]); }
    const zs = [...zb].sort((p, q) => p - q);
    let ei = 0;
    for (let i = 0; i < zs.length - 1; i++) {
      const z0 = zs[i], z1 = zs[i + 1];
      const ys = gaps.filter((g) => g[2] < z1 && g[3] > z0)
        .map((g) => [Math.max(-holeR, g[0]), Math.min(holeR, g[1])]).sort((p, q) => p[0] - q[0]);
      let y = -holeR;
      const rects = [];
      for (const [gy0, gy1] of ys) { if (gy0 > y + 1e-9) rects.push([y, gy0]); y = Math.max(y, gy1); }
      if (y < holeR - 1e-9) rects.push([y, holeR]);
      for (const [ry0, ry1] of rects) surf.push({
        type: 'plane', id: 'CE' + (ei++), P: [F2[0], F2[1] + (ry0 + ry1) / 2, F2[2] + (z0 + z1) / 2],
        n: [-1, 0, 0], clip: { kind: 'rect', hx: (ry1 - ry0) / 2, hy: (z1 - z0) / 2, ref: [0, 1, 0] }, optics: absorb,
      });
    }

    // ---- aspheric lens: front conic (vertex d+f) + flat back at d+f+sag+1.5 + absorbing rim
    const n = 1.49, Rl = (n - 1) * f, kl = -n * n;
    const sag = RF.Geo.conicSag(Rl, kl, aLens);
    const xv = d + f, t = sag + 1.5;
    const glass = { interaction: 'refract', reflectivity: 0.9, ior: n, fresnelT: 0.96, twoSided: false };
    surf.push({ type: 'rev', id: 'LE', O: S.slice(), W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'conic', zv: xv, R: Rl, k: kl, r0: 0, r1: aLens }, front: 1, optics: glass });
    surf.push({ type: 'rev', id: 'LF', O: S.slice(), W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'line', z0: xv + t, r0: 0, z1: xv + t, r1: aLens }, front: 1, optics: glass });
    surf.push({ type: 'rev', id: 'LG', O: S.slice(), W: [1, 0, 0], ref: [0, 0, 1], seg: { kind: 'line', z0: xv + sag, r0: aLens, z1: xv + t, r1: aLens }, front: 1, optics: absorb });

    tools.progress(1);
    return {
      surfaces: surf,
      notes: ['ellipsoidal cup + curtain facets + aspheric collimator; gaps = sign light; see NOTES.md'],
      needs: { bounces: 4 },
    };
  },
});
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
