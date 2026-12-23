/* Flux headlamp bench: sonnet56-hl-v14-clean's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-sonnet56-hl-v14-clean--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US (FMVSS LB2V) low beam for a single-filament halogen in an arbitrary housing.
 * Multi-reflector: polar-grid facets, each a paraboloid with its focus on the bulb (optionally with diverging curvature
 * for spread).  A fast footprint model (filament surface x facet surface, exact reflection) gives each facet's far-field
 * light; coordinate descent picks every facet's aim and spread against a target distribution with caps and row floors.
 * Several such designs are then built, each judged with tools.trace (spec rows + a probed intensity map), corrected
 * where rows failed, and the best is returned (the top three are re-judged with twice the rays).
 * About 17 M traced rays and 50-85 s per scene in Node on the development machine.  See NOTES.md.
 * Deterministic: no clock, no Math.random. */
RF.Solvers.register({
  id: 'mr-footprint-lb', name: 'Multi-reflector footprint low beam', version: '1.0', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
  ],
  solve(input, settings, tools) {
    const V = RF.V, D2R = Math.PI / 180;
    const src = input.source, S = src.pos, env = input.envelope, conv = (input.spec && input.spec.conv) || 'A';
    const keepOut = env.keepOut || 0, mirrorT = (input.spec && input.spec.traffic === 'LHT') ? -1 : 1;
    const refl = input.limits.reflectivity > 0 ? input.limits.reflectivity : 0.9;
    const budget = Math.max(1, input.limits.maxFacets | 0);
    const scarce = Math.min(1, budget / 64);                        // below ~64 facets the caps have to give
    const fixed = input.fixed || [];
    const items = (input.spec && input.spec.items) || [];
    // design constants.  (The app passes only declared settings, so the extra keys are overrides for development runs.)
    const O = Object.assign({ rounds: 10, finalists: 3, rays: 1000000, cut: -0.34, step: 0.45, edgeCap: 9000, rowValue: 8, lin: 0.12, lc: 6 * scarce ** 4, rings: 0, wide: 2, fg: 1, hot: 1.4, down: 1.35, f: 0, spreads: 0, passes: 4, block: 0.1 * scarce ** 4, shield: 1, kink: 0.3, kf: 8000, kc: 1500 }, settings);

    // ------------------------------------------------------------------ filament samples (with bulb tolerance jitter)
    const axis = V.norm(src.axis), basis = V.basis(axis), U = basis[0], W = basis[1];
    const Rf = src.radius || 0.7, Lf = src.length || 4.5;
    const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
    function filament(n, jitter) {
      const pts = [], pSide = Lf / (Lf + Rf);
      for (let k = 0; k < n; k++) {
        const x0 = (k + 0.5) / n, x1 = halton(k + 1, 2), x2 = halton(k + 1, 3);
        let m, q;
        if (x0 < pSide) {
          const a = 2 * Math.PI * x1, c = Math.cos(a), s = Math.sin(a), h = (x2 - 0.5) * Lf;
          m = [c * U[0] + s * W[0], c * U[1] + s * W[1], c * U[2] + s * W[2]];
          q = [0, 1, 2].map((i) => Rf * m[i] + h * axis[i]);
        } else {
          const sg = (x0 - pSide) / (1 - pSide) < 0.5 ? 1 : -1, r = Rf * Math.sqrt(x2), a = 2 * Math.PI * x1;
          m = [sg * axis[0], sg * axis[1], sg * axis[2]];
          q = [0, 1, 2].map((i) => r * Math.cos(a) * U[i] + r * Math.sin(a) * W[i] + sg * Lf / 2 * axis[i]);
        }
        const jx = jitter * (halton(k + 1, 5) - 0.5), jy = jitter * (halton(k + 1, 7) - 0.5), jz = jitter * (halton(k + 1, 11) - 0.5);
        pts.push({ p: [S[0] + q[0] + jx, S[1] + q[1] + jy, S[2] + q[2] + jz], m });
      }
      return pts;
    }
    const FIL = filament(48, 0.22);
    const power = src.power;
    const capDiscs = fixed.filter((s) => s.type === 'plane' && s.clip && s.clip.kind === 'disc').map((s) => ({ P: s.P, n: V.norm(s.n), r: s.clip.r }));
    function capped(q, d) {
      for (const c of capDiscs) {
        const den = d[0] * c.n[0] + d[1] * c.n[1] + d[2] * c.n[2];
        if (Math.abs(den) < 1e-9) continue;
        const t = ((c.P[0] - q[0]) * c.n[0] + (c.P[1] - q[1]) * c.n[1] + (c.P[2] - q[2]) * c.n[2]) / den;
        if (t <= 1e-6) continue;
        const x = q[0] + t * d[0] - c.P[0], y = q[1] + t * d[1] - c.P[1], z = q[2] + t * d[2] - c.P[2];
        if (x * x + y * y + z * z <= c.r * c.r) return true;
      }
      return false;
    }

    // ------------------------------------------------------------------ far-field model grid
    const DH = 0.8, DV = 0.16, H0 = -80, V0 = -24, NH = 200, NV = 275, NC = NH * NV;
    const hOf = (i) => H0 + (i + 0.5) * DH, vOf = (j) => V0 + (j + 0.5) * DV;
    const OM = new Float64Array(NV);
    for (let j = 0; j < NV; j++) OM[j] = DH * DV * D2R * D2R * Math.cos(vOf(j) * D2R);

    // ------------------------------------------------------------------ layout: polar cells on paraboloids about the bulb
    const margin = 1.6;
    function inside(p, m) {
      const c = env.center, h = env.half.map((x) => x - m);
      return RF.Geo.envInside({ shape: env.shape, center: c, half: h, axis: env.axis }, p, 0);
    }
    const backDist = (() => { const iv = RF.Geo.envInterval(env, S, [-1, 0, 0]); return iv[1] > 0 ? iv[1] : env.half[0]; })();
    const thIntensity = (th) => 2 * Rf * Lf * Math.sin(th) + Math.PI * Rf * Rf * Math.abs(Math.cos(th));
    const thOfR = (f, r) => 2 * Math.atan(2 * f / r);             // polar angle from +x of the bowl point at radius r
    const rhoOfTh = (f, th) => 2 * f / (1 - Math.cos(th));
    const basePoint = (f, th, ph) => { const rho = rhoOfTh(f, th); return [S[0] + rho * Math.cos(th), S[1] + rho * Math.sin(th) * Math.cos(ph), S[2] + rho * Math.sin(th) * Math.sin(ph)]; };
    function rMax(f, ph, rIn) {
      let r = rIn, last = 0;
      for (; r < 1000; r += 0.5) {
        const th = thOfR(f, r), p = basePoint(f, th, ph);
        if (!inside(p, margin)) break;
        last = r;
        if (th < 36 * D2R) break;                                  // the cap shades everything further forward
      }
      return last;
    }

    function makeLayout(f, ringSecs) {
      const nRing = ringSecs.length;
      const rIn = Math.max(0.42 * f, keepOut + 3, +settings.minDistance || 0);
      const thIn = thOfR(f, rIn);
      const NP = 360, thOut = new Float64Array(NP), flux = new Float64Array(NP);
      for (let k = 0; k < NP; k++) {
        const ph = 2 * Math.PI * (k + 0.5) / NP, r = rMax(f, ph, rIn);
        thOut[k] = r > rIn + 3 ? thOfR(f, r) : thIn;
        let s = 0; const N = 40;
        for (let i = 0; i < N; i++) { const th = thOut[k] + (thIn - thOut[k]) * (i + 0.5) / N; s += thIntensity(th) * Math.sin(th) * (thIn - thOut[k]) / N; }
        flux[k] = s;
      }
      const total = flux.reduce((a, b) => a + b, 0);
      if (!(total > 0)) return null;
      const thOutAt = (ph) => { const x = ((ph / (2 * Math.PI)) % 1 + 1) % 1 * NP - 0.5, i = Math.floor(x), k = x - i; return thOut[(i + NP) % NP] * (1 - k) + thOut[(i + 1) % NP] * k; };
      // equal-flux ring edges at azimuth ph: the polar angle for share t (t = 0: at the inner hole, t = 1: at the outer rim)
      const thQ = (ph, t) => {
        const a = thOutAt(ph), N = 60, cum = [0];
        for (let i = 0; i < N; i++) { const th = a + (thIn - a) * (i + 0.5) / N; cum.push(cum[i] + thIntensity(th) * Math.sin(th)); }
        const want = (1 - t) * cum[N];
        let i = 0; while (i < N - 1 && cum[i + 1] < want) i++;
        const k = (want - cum[i]) / Math.max(1e-12, cum[i + 1] - cum[i]);
        return a + (thIn - a) * (i + k) / N;
      };
      // sector edges: equal flux, mirrored about the vertical plane, starting straight up
      const sectorEdges = (nSec) => {
        const edges = [], off = NP / 4;                             // index of phi = 90 deg (up)
        let acc = 0, next = 0;
        for (let k = 0; k < NP && edges.length < nSec; k++) {
          const fk = flux[(k + off) % NP];
          while (edges.length < nSec && acc + fk >= next * total / nSec) {
            const frac = fk > 0 ? (next * total / nSec - acc) / fk : 0;
            edges.push(2 * Math.PI * (off + k + frac) / NP); next++;
          }
          acc += fk;
        }
        while (edges.length < nSec) edges.push(edges[edges.length - 1] + 1e-3);
        edges.push(edges[0] + 2 * Math.PI);
        return edges;
      };
      const cells = [];
      for (let k = 0; k < nRing; k++) {
        const nSec = ringSecs[k], edges = sectorEdges(nSec);
        for (let s = 0; s < nSec; s++) {
          const pa = edges[s], pb = edges[s + 1];
          if (!(pb - pa > 0.01)) continue;
          const t0 = k / nRing, t1 = (k + 1) / nRing;
          const c = { f, pa, pb, qa0: thQ(pa, t0), qa1: thQ(pa, t1), qb0: thQ(pb, t0), qb1: thQ(pb, t1), ring: k, sec: s };
          if (Math.abs(c.qa0 - c.qa1) < 0.01 && Math.abs(c.qb0 - c.qb1) < 0.01) continue;
          c.thMid = (c.qa0 + c.qa1 + c.qb0 + c.qb1) / 4; c.phMid = (pa + pb) / 2;
          c.P = basePoint(f, c.thMid, c.phMid);
          c.rho = rhoOfTh(f, c.thMid);
          cells.push(c);
        }
      }
      if (cells.length > budget) cells.length = budget;             // a budget below the smallest layout
      return { f, cells, thIn, thOutAt, rIn };
    }

    // surface spec of a cell for an aim direction and spread (deg, full widths)
    function corners(c) {
      return [basePoint(c.f, c.qa0, c.pa), basePoint(c.f, c.qb0, c.pb), basePoint(c.f, c.qb1, c.pb), basePoint(c.f, c.qa1, c.pa)];
    }
    function facetSpec(c, h, v, sh, sv, scale, id) {
      const k = scale || 1, P = V.add(S, V.mul(V.sub(c.P, S), k));
      const d = RF.FarField.dirOf(h, v, conv);
      const spec = { type: 'facet', id: id || 'f', P, S0: S.slice(), Z: V.add(P, V.mul(d, 1e6)), flat: false, di: null, optics: { interaction: 'reflect', reflectivity: refl } };
      const cr = corners(c).map((p) => V.add(S, V.mul(V.sub(p, S), k)));
      if (sh > 0 || sv > 0) {
        const ys = cr.map((p) => p[1]), zs = cr.map((p) => p[2]);
        const wy = Math.max(3, Math.max(...ys) - Math.min(...ys)), wz = Math.max(3, Math.max(...zs) - Math.min(...zs));
        spec.vg = [-(sh * D2R) / wy, -(sv * D2R) / wz]; spec.ax = [0, 1, 0];
      }
      const Q = quadricOf(spec);
      const pts3 = cr.map((p) => {
        const dir = V.norm(V.sub(p, S)), rho0 = V.dist(p, S), t = hit(Q, P, S, dir, rho0);
        return V.add(S, V.mul(dir, t));
      });
      spec.clip = { kind: 'poly', pts3 };
      return spec;
    }
    function quadricOf(spec) { return spec.vg ? RF.Geo.facetQuadric2(spec.P, spec.S0, spec.Z, spec.vg, spec.ax) : RF.Geo.facetQuadric(spec.P, spec.S0, spec.Z, null); }
    function hit(Q, P, o, d, near) {
      const r = RF.Geo.quadricRay(Q.A, Q.b, P, o, d);
      let best = near, bd = Infinity;
      for (const t of r) if (t > 0 && Math.abs(t - near) < bd) { bd = Math.abs(t - near); best = t; }
      return best;
    }

    // footprint of one cell: sparse list of (cell index offset, lumens) for the aim (0, 0)
    const tmp = new Float64Array(NC);
    // does a reflected ray meet the bowl again?  (tested against the cell's base paraboloid, out to the rim)
    function bounced(layout, f, q, rx, ry, rz) {
      const x = q[0] - S[0], y = q[1] - S[1], z = q[2] - S[2];
      const a = ry * ry + rz * rz, b = 2 * (y * ry + z * rz) - 4 * f * rx, c = y * y + z * z - 4 * f * (x + f);
      if (a < 1e-12) return false;
      const disc = b * b - 4 * a * c; if (disc <= 0) return false;
      const t = (-b + Math.sqrt(disc)) / (2 * a); if (!(t > 3)) return false;
      const X2 = x + t * rx, Y = y + t * ry, Z = z + t * rz, th = Math.atan2(Math.hypot(Y, Z), X2);
      return th > layout.thOutAt(Math.atan2(Z, Y)) && th < layout.thIn;
    }
    function footprint(c, sh, sv, h0, v0, NU) {
      const spec = facetSpec(c, h0, v0, sh, sv);
      const Q = quadricOf(spec), P = spec.P, A = Q.A, b = Q.b;
      const used = [];
      const M = FIL.length, k0 = power / (Math.PI * M) * refl;
      let lm = 0;
      const dph = (c.pb - c.pa) / NU;
      for (let iu = 0; iu < NU; iu++) {
        const u = (iu + 0.5) / NU, ph = c.pa + u * (c.pb - c.pa);
        const th0 = c.qa0 * (1 - u) + c.qb0 * u, th1 = c.qa1 * (1 - u) + c.qb1 * u;
        for (let iw = 0; iw < NU; iw++) {
          const th = th0 + (th1 - th0) * (iw + 0.5) / NU;
          const dOm = Math.sin(th) * Math.abs(th1 - th0) / NU * dph;
          const dir = [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
          const t = hit(Q, P, S, dir, rhoOfTh(c.f, th));
          const q = [S[0] + t * dir[0], S[1] + t * dir[1], S[2] + t * dir[2]];
          const x = q[0] - P[0], y = q[1] - P[1], z = q[2] - P[2];
          let nx = 2 * (A[0] * x + A[1] * y + A[2] * z) + b[0], ny = 2 * (A[3] * x + A[4] * y + A[5] * z) + b[1], nz = 2 * (A[6] * x + A[7] * y + A[8] * z) + b[2];
          const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
          if (nx * dir[0] + ny * dir[1] + nz * dir[2] > 0) { nx = -nx; ny = -ny; nz = -nz; }
          const cos0 = -(nx * dir[0] + ny * dir[1] + nz * dir[2]);
          if (cos0 < 0.05) continue;
          const dA = t * t * dOm / cos0;
          for (let j = 0; j < M; j++) {
            const fp = FIL[j];
            let sx = q[0] - fp.p[0], sy = q[1] - fp.p[1], sz = q[2] - fp.p[2];
            const s2 = sx * sx + sy * sy + sz * sz, s = Math.sqrt(s2); sx /= s; sy /= s; sz /= s;
            const ce = fp.m[0] * sx + fp.m[1] * sy + fp.m[2] * sz;
            if (ce <= 0) continue;
            const cn = nx * sx + ny * sy + nz * sz;
            if (cn >= 0) continue;
            const w = k0 * ce * (-cn) * dA / s2;
            const rx = sx - 2 * cn * nx, ry = sy - 2 * cn * ny, rz = sz - 2 * cn * nz;
            if (capped(q, [rx, ry, rz])) continue;
            const h = Math.atan2(-ry, rx) / D2R, v = Math.asin(rz > 1 ? 1 : rz < -1 ? -1 : rz) / D2R;
            // bilinear splat
            const fx = (h - H0) / DH - 0.5, fy = (v - V0) / DV - 0.5, ix = Math.floor(fx), iy = Math.floor(fy);
            if (ix < 0 || iy < 0 || ix >= NH - 1 || iy >= NV - 1) continue;
            const ax = fx - ix, ay = fy - iy, at = iy * NH + ix;
            const w00 = w * (1 - ax) * (1 - ay), w10 = w * ax * (1 - ay), w01 = w * (1 - ax) * ay, w11 = w * ax * ay;
            if (!tmp[at]) used.push(at); tmp[at] += w00 + 1e-30;
            if (!tmp[at + 1]) used.push(at + 1); tmp[at + 1] += w10 + 1e-30;
            if (!tmp[at + NH]) used.push(at + NH); tmp[at + NH] += w01 + 1e-30;
            if (!tmp[at + NH + 1]) used.push(at + NH + 1); tmp[at + NH + 1] += w11 + 1e-30;
            lm += w;
          }
        }
      }
      // keep the brightest cells that hold 96.5 % of the light (and scale them back up to all of it)
      used.sort((p, q) => tmp[q] - tmp[p] || p - q);
      let acc = 0, n = 0;
      while (n < used.length && acc < 0.965 * lm) acc += tmp[used[n++]];
      const idx = new Int32Array(n), val = new Float64Array(n), gain = acc > 0 ? lm / acc : 1;
      let hm = 0, vm = 0, imin = NH, imax = 0, jmin = NV, jmax = 0;
      for (let k = 0; k < n; k++) {
        const at = used[k], i = at % NH, j = (at - i) / NH;
        idx[k] = at; val[k] = tmp[at] * gain;
        hm += val[k] * hOf(i); vm += val[k] * vOf(j);
        imin = Math.min(imin, i); imax = Math.max(imax, i); jmin = Math.min(jmin, j); jmax = Math.max(jmax, j);
      }
      for (const at of used) tmp[at] = 0;
      if (!(lm > 0)) return null;
      hm /= lm; vm /= lm;
      // top edge: the height above which 2.5 % of the light lies
      const rows = new Float64Array(NV);
      for (let k = 0; k < n; k++) rows[(idx[k] / NH) | 0] += val[k];
      let top = jmax, s = 0; while (top > jmin && s + rows[top] < 0.025 * lm) s += rows[top--];
      return { idx, val, lm, hm, vm, top: vOf(top) + DV / 2, imin, imax, jmin, jmax, sh, sv, h0, v0 };
    }

    // optional collar on the cap: a wider black disc just ahead of it, kept inside the reflector's hole
    function shields(layout) {
      if (!(O.shield > 0) || !capDiscs.length) return [];
      const c = capDiscs[0], r = Math.min(O.shield * layout.rIn, layout.rIn - 0.6);
      return r > c.r + 0.3 ? [{ P: [c.P[0] + 0.4, c.P[1], c.P[2]], r }] : [];
    }
    function shaded(discs, p, d) {
      for (const c of discs) { if (!(d[0] > 1e-9)) continue; const t = (c.P[0] - p[0]) / d[0]; if (t <= 0) continue; const y = p[1] + t * d[1] - c.P[1], z = p[2] + t * d[2] - c.P[2]; if (y * y + z * z <= c.r * c.r) return true; }
      return false;
    }

    // share of a cell's light that meets the bowl again, tabulated over the aim direction (deg)
    const BH = 25, BV = 7, BSTEP = 4;
    function bounceTable(layout, c) {
      const pts = [], T = new Float64Array(BH * BV);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const u = (i + 0.5) / 4, th0 = c.qa0 * (1 - u) + c.qb0 * u, th1 = c.qa1 * (1 - u) + c.qb1 * u;
        pts.push(basePoint(c.f, th0 + (th1 - th0) * (j + 0.5) / 4, c.pa + u * (c.pb - c.pa)));
      }
      for (let j = 0; j < BV; j++) for (let i = 0; i < BH; i++) {
        const d = RF.FarField.dirOf((i - (BH - 1) / 2) * BSTEP, (j - (BV - 1) / 2) * BSTEP, conv);
        let n = 0; for (const q of pts) if (bounced(layout, c.f, q, d[0], d[1], d[2])) n++;
        T[j * BH + i] = n / pts.length;
      }
      return T;
    }
    function bounceAt(T, h, v) {
      const x = Math.max(0, Math.min(BH - 1.001, h / BSTEP + (BH - 1) / 2)), y = Math.max(0, Math.min(BV - 1.001, v / BSTEP + (BV - 1) / 2));
      const i = x | 0, j = y | 0, a = x - i, b = y - j, at = j * BH + i;
      return T[at] * (1 - a) * (1 - b) + T[at + 1] * a * (1 - b) + T[at + BH] * (1 - a) * b + T[at + BH + 1] * a * b;
    }
    const bounceMean = (T, h, v, sh) => (sh > 0 ? (bounceAt(T, h - sh / 3, v) + bounceAt(T, h, v) + bounceAt(T, h + sh / 3, v)) / 3 : bounceAt(T, h, v));

    // direct light (filament -> open air, past the cap and the reflector rim)
    function directLight(layout) {
      const G = new Float64Array(NC), fil = filament(48, 0), NT = 90, NPH = 180;
      const discs = shields(layout);
      for (let it = 0; it < NT; it++) {
        const th = (it + 0.5) / NT * 90 * D2R;
        for (let ip = 0; ip < NPH; ip++) {
          const ph = 2 * Math.PI * (ip + 0.5) / NPH;
          if (th > layout.thOutAt(ph)) continue;
          const d = [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
          const dOm = Math.sin(th) * (90 * D2R / NT) * (2 * Math.PI / NPH);
          let I = 0;
          for (let j = 0; j < fil.length; j += 4) {
            const fp = fil[j], ce = fp.m[0] * d[0] + fp.m[1] * d[1] + fp.m[2] * d[2];
            if (ce > 0 && !capped(fp.p, d) && !shaded(discs, fp.p, d)) I += ce;
          }
          const lm = power / (Math.PI * (fil.length / 4)) * I * (2 * Math.PI * Rf * (Lf + Rf)) / (2 * Math.PI * Rf * (Lf + Rf)) * dOm;
          const h = Math.atan2(-d[1], d[0]) / D2R, v = Math.asin(d[2]) / D2R;
          const i = Math.floor((h - H0) / DH), j = Math.floor((v - V0) / DV);
          if (i >= 0 && i < NH && j >= 0 && j < NV) G[j * NH + i] += lm;
        }
      }
      // smooth the sparse samples
      const out = new Float64Array(NC);
      for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
        const x = G[j * NH + i]; if (!x) continue;
        for (let dj = -6; dj <= 6; dj++) for (let di = -2; di <= 2; di++) {
          const a = i + di, b2 = j + dj; if (a < 0 || b2 < 0 || a >= NH || b2 >= NV) continue;
          out[b2 * NH + a] += x / 65;
        }
      }
      return out;
    }

    // ------------------------------------------------------------------ target: desired cd, weight, caps, floors
    const lerpT = (tab, x) => { if (x <= tab[0][0]) return tab[0][1]; for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) { const [a, ya] = tab[i - 1], [b, yb] = tab[i]; return ya + (yb - ya) * (x - a) / (b - a); } return tab[tab.length - 1][1]; };
    function makeTarget(P) {
      const T = new Float64Array(NC), Wt = new Float64Array(NC), Cap = new Float64Array(NC), Floor = new Float64Array(NC), Wf = new Float64Array(NC), Wc = new Float64Array(NC);
      const vcL = P.cut;
      const vc = (h) => lerpT([[-90, vcL], [0, vcL], [1.6, vcL + P.step], [7, vcL + P.step], [12, vcL + 0.1], [90, vcL]], h);
      for (let j = 0; j < NV; j++) {
        const v = vOf(j);
        for (let i = 0; i < NH; i++) {
          const h = hOf(i) * mirrorT, at = j * NH + i, ah = Math.abs(h);
          const line = vc(h), d = line - v;                         // degrees below the cut-off
          const across = lerpT([[-60, 100], [-40, 900], [-30, 2200], [-20, 5200], [-14, 8500], [-9, 12000], [-5, 16000], [-2, 24000], [0, 34000], [1.5, 40000], [3, 34000], [5, 24000], [9, 14000], [14, 9000], [20, 5500], [30, 2200 * P.wide], [40, 900 * P.wide], [60, 100]], h) * P.hot;
          const down = lerpT([[0, 1], [0.6, 1], [1.2, 0.65], [2, 0.3], [3, 0.12], [4, 0.04], [6, 0.01], [10, 0.003], [30, 0.001]], Math.max(0, d) * P.down);
          T[at] = Math.max(30, across * down);
          let w = lerpT([[0, 1], [1.2, 1], [2, 0.7], [3.5, 0.4], [5, 0.12], [8, 0.02], [30, 0.002]], Math.max(0, d));
          w *= lerpT([[0, 1], [15, 1], [30, 0.7], [45, 0.3], [60, 0.05], [90, 0.01]], ah);
          if (d < 0) { w = 0.04; T[at] = 100; }
          Wt[at] = w;
          // caps
          let cap;
          if (d < 0) {
            const up = v - line;
            if (h < 0.8) cap = lerpT([[0, P.edgeCap], [0.15, 2200], [0.35, 800], [0.8, 450], [1.6, 330], [4, 300], [9, 250], [10, 75], [40, 60]], up);
            else cap = lerpT([[0, P.edgeCap * 1.3], [0.15, 5000], [0.4, 2000], [1.0, 1100], [2, 700], [4, 450], [8.5, 300], [10, 75], [40, 60]], up);
            Wc[at] = up < 0.15 ? 0.5 : (h < -0.5 && v < 2.5 ? 2.5 : (v > 9.5 ? 4 : 1));
          } else {
            cap = lerpT([[0, 80000], [1.0, 55000], [1.6, 26000], [2.4, 11000], [3.4, 4000], [4.5, 1500], [6, 600], [9, 300], [30, 150]], d);
            if (d > 1.6) cap *= O.fg;
            cap = Math.min(cap, lerpT([[0, 80000], [15, 40000], [30, 9000 * P.wide], [60, 3000 * P.wide]], ah));
            Wc[at] = 0.7;
          }
          Cap[at] = cap;
        }
      }
      // regulation and supplemental rows as floors / caps
      const boxFill = (h0, h1, v0, v1, fn) => {
        const i0 = Math.max(0, Math.floor((h0 - H0) / DH)), i1 = Math.min(NH - 1, Math.floor((h1 - H0) / DH));
        const j0 = Math.max(0, Math.floor((v0 - V0) / DV)), j1 = Math.min(NV - 1, Math.floor((v1 - V0) / DV));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * NH + i);
      };
      // the measured cut-off (1.5 L to 3.5 L): the same step, at the same height, in every column
      if (O.kf > 0) {
        const e = vcL + P.kink;
        for (let j = 0; j < NV; j++) {
          const v = vOf(j); if (v < e - 0.5 || v > e + 0.6) continue;
          for (let i = 0; i < NH; i++) {
            const h = hOf(i) * mirrorT, at = j * NH + i; if (h < -4.6 || h > -0.6) continue;
            if (v >= e - 0.4 && v <= e - 0.08) { Floor[at] = Math.max(Floor[at], O.kf); Wf[at] = Math.max(Wf[at], 3); }
            else if (v >= e + 0.12) { Cap[at] = Math.min(Cap[at], O.kc); Wc[at] = Math.max(Wc[at], 2.5); }
          }
        }
      }
      const floorRows = [];
      for (const it of items) {
        if (it.kind !== 'point' && it.kind !== 'zone') continue;
        const pts = it.kind === 'point' ? [[it.h, it.v]] : it.poly;
        const hs = pts.map((p) => p[0] * mirrorT), vs = pts.map((p) => p[1]);
        const h0 = Math.min(...hs), h1 = Math.max(...hs), v0 = Math.min(...vs), v1 = Math.max(...vs);
        const boost = (P.boost && P.boost[it.name]) || 1;
        if (it.min > 0) {
          const big = it.min >= 3000;
          const f = it.min * (big ? 1.3 : 1.7) * boost, list = [];
          boxFill(h0 - 0.25, h1 + 0.25, v0 - 0.15, v1 + 0.15, (at) => list.push(at));
          let om = 0; for (const at of list) om += OM[(at / NH) | 0];
          const wf = Math.max(5, P.rowValue / (f * om));
          for (const at of list) { Floor[at] = Math.max(Floor[at], f); Wf[at] = Math.max(Wf[at], wf); }
          if (it.min < 1500) floorRows.push({ h: (h0 + h1) / 2 * mirrorT, v: (v0 + v1) / 2 });
        }
        if (it.max > 0) {
          const shrink = (P.shrink && P.shrink[it.name]) || 1;
          boxFill(h0 - 0.3, h1 + 0.3, v0 - 0.2, v1 + 0.2, (at) => { const c = it.max * 0.72 * shrink; if (c < Cap[at]) { Cap[at] = c; Wc[at] = Math.max(Wc[at], 3); } });
        }
      }
      const K = new Float64Array(NC), iT = new Float64Array(NC);
      for (let at = 0; at < NC; at++) { K[at] = Wt[at] * T[at]; iT[at] = 1 / T[at]; }
      return { T, Wt, Cap, Floor, Wf, Wc, vc, K, iT, floorRows };
    }

    // ------------------------------------------------------------------ optimiser
    const LC = O.lc, OMC = DH * DV * D2R * D2R, LIN = O.lin;
    const NE = 4096, EMAX = 8, EXPT = new Float64Array(NE + 2);
    for (let k = 0; k < NE + 2; k++) EXPT[k] = 1 - Math.exp(-k * EMAX / NE);
    function optimise(cells, lib, base, tg, passes, state) {   // state: { layout }
      const I = new Float64Array(NC), U0 = new Float64Array(NC);
      const K = tg.K, iT = tg.iT, Cap = tg.Cap, Floor = tg.Floor, Wf = tg.Wf, Wc = tg.Wc, Wt = tg.Wt, sc = NE / EMAX, iom = 1 / OMC;
      const cellU = (at, i) => {
        let x = i * iT[at] * sc; if (x > NE) x = NE;
        let u = K[at] * EXPT[(x + 0.5) | 0] + LIN * Wt[at] * i;
        const over = i - Cap[at]; if (over > 0) u -= LC * Wc[at] * over;
        const under = Floor[at] - i; if (under > 0) u -= Wf[at] * under;
        return u;
      };
      for (let at = 0; at < NC; at++) { I[at] = base[at] * iom; U0[at] = cellU(at, I[at]); }
      const apply = (fp, di, dj, sign) => {
        const off = dj * NH + di;
        for (let k = 0; k < fp.idx.length; k++) {
          const at = fp.idx[k] + off;
          I[at] += sign * fp.val[k] * iom; if (I[at] < 0) I[at] = 0;
          U0[at] = cellU(at, I[at]);
        }
      };
      const bt = cells.map((c) => bounceTable(state.layout, c));
      let T = null;
      const gain = (fp, di, dj) => {
        const off = dj * NH + di; let g = 0;
        const idx = fp.idx, val = fp.val, n = idx.length;
        for (let k = 0; k < n; k++) {
          const at = idx[k] + off;
          g += cellU(at, I[at] + val[k] * iom) - U0[at];
        }
        return g - O.block * bounceMean(T, di * DH * mirrorT, dj * DV, fp.sh) * fp.lm * iom;
      };
      const rough = (fp, di, dj) => {                 // same sum on every 4th cell (cells are sorted by brightness)
        const off = dj * NH + di; let g = 0;
        const idx = fp.idx, val = fp.val, n = idx.length;
        for (let k = 1; k < n; k += 4) {
          const at = idx[k] + off;
          g += cellU(at, I[at] + val[k] * iom) - U0[at];
        }
        return 4 * g - O.block * bounceMean(T, di * DH * mirrorT, dj * DV, fp.sh) * fp.lm * iom;
      };
      const fits = (fp, di, dj) => fp.imin + di >= 0 && fp.imax + di < NH && fp.jmin + dj >= 0 && fp.jmax + dj < NV;
      const choice = new Array(cells.length).fill(null);
      const order = cells.map((c, i) => i).sort((a, b) => cells[b].rho - cells[a].rho || a - b);
      const hList = [-38, -32, -26, -21, -17, -13.5, -11, -8.5, -6.5, -5, -3.5, -2.5, -1.5, -0.5, 0.5, 1.5, 2.5, 3.5, 4.5, 6, 8, 10, 12.5, 15.5, 19, 23, 28, 34, 40];
      const topList = [0.25, 0.08, -0.05, -0.2, -0.4, -0.65, -1.0, -1.5, -2.2, -3.2];
      const upList = [0.9, 1.8, 3.2, 5];
      for (let pass = 0; pass < passes; pass++) {
        for (const c of order) {
          const cur = choice[c];
          T = bt[c];
          if (cur) apply(lib[c][cur.o], cur.di, cur.dj, -1);
          let best = null, bg = 0;
          const tryAt = (o, di, dj) => {
            const fp = lib[c][o];
            if (!fits(fp, di, dj)) return;
            const g = gain(fp, di, dj);
            if (g > bg) { bg = g; best = { o, di, dj }; }
          };
          const short = [];                            // the best few of the rough search
          const scan = (o, di, dj) => {
            const fp = lib[c][o];
            if (!fits(fp, di, dj)) return;
            const g = rough(fp, di, dj);
            if (short.length < 8) short.push({ g, o, di, dj });
            else { let w = 0; for (let k = 1; k < 8; k++) if (short[k].g < short[w].g) w = k; if (g > short[w].g) short[w] = { g, o, di, dj }; }
          };
          if (cur) tryAt(cur.o, cur.di, cur.dj);
          if (!cur || pass < 2 || (pass + c) % 3 === 0) {
            for (let o = 0; o < lib[c].length; o++) {
              const fp = lib[c][o];
              for (let hk = (pass + o) % 2; hk < hList.length; hk += 2) {
                const di = Math.round((hList[hk] - fp.hm) / DH), line = tg.vc(hList[hk] * mirrorT);
                for (const off of topList) scan(o, di, Math.round((line + off - fp.top) / DV));
                if (fp.sv >= 2) for (const vv of upList) scan(o, di, Math.round((vv - fp.vm) / DV));
              }
              if (fp.sh >= 17) for (const r of tg.floorRows) for (const [a, b] of [[0, 0], [-6, 0], [6, 0], [0, 1], [0, -1]]) scan(o, Math.round((r.h + a - fp.hm) / DH), Math.round((r.v + b - fp.vm) / DV));
            }
            for (const x of short) tryAt(x.o, x.di, x.dj);
          }
          // local refinement
          for (let it = 0; it < 4 && best; it++) {
            const b = best;
            for (const d of [[-2, 0], [-1, 0], [1, 0], [2, 0], [0, -3], [0, -1], [0, 1], [0, 3]]) tryAt(b.o, b.di + d[0], b.dj + d[1]);
            for (const o of [b.o - 1, b.o + 1]) if (o >= 0 && o < lib[c].length) {
              const a = lib[c][b.o], fp = lib[c][o];
              tryAt(o, b.di + Math.round((a.hm - fp.hm) / DH), b.dj + Math.round((a.top - fp.top) / DV));
            }
            if (best === b) break;
          }
          choice[c] = best;
          if (best) apply(lib[c][best.o], best.di, best.dj, 1);
        }
      }
      return { I, choice };
    }

    // ------------------------------------------------------------------ pseudo-score of a far-field map I(h, v)
    const ROADW = [['straightR', 100, 0.14], ['straightL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
      ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]];
    const KNOTS = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
    function roadScore(Ifn) {
      const lamps = [[0, 0.62, 0.65], [0, -0.62, 0.65]];
      const lux = (p, face) => {
        let E = 0;
        for (const L of lamps) {
          const dx = p[0] - L[0], dy = p[1] - L[1], dz = p[2] - L[2], r2 = dx * dx + dy * dy + dz * dz, r = Math.sqrt(r2);
          const cos = face ? (dx * face[0] + dy * face[1]) / r : -dz / r;
          if (!(cos > 0)) continue;
          const h = Math.atan2(-dy, dx) / D2R * mirrorT, v = Math.asin(dz / r) / D2R;
          E += Ifn(h, v) * cos / r2;
        }
        return E;
      };
      const reachF = (d, full, tight) => { const x = d / full; if (!(d > 0)) return 0.6; if (x >= 1) return 1.5 + (tight ? 0.3 : 0.15) * Math.log2(x); for (let i = 1; i < 4; i++) if (x <= KNOTS[i][0]) { const [a, ya] = KNOTS[i - 1], [b, yb] = KNOTS[i]; return ya + (yb - ya) * (x - a) / (b - a); } return 1.5; };
      let mult = 0;
      for (const [k, full, w] of ROADW) {
        let d = 0;
        if (k.startsWith('straight')) {
          const y = k === 'straightR' ? -1.65 : 4.95, near = 10;
          let x = near; if (lux([x, y, 0.25], [1, 0]) >= 5) { while (x + 1 <= 250 && lux([x + 1, y, 0.25], [1, 0]) >= 5) x += 1; d = x; }
        } else {
          const R = parseInt(k, 10), sg = k.slice(-1) === 'L' ? 1 : -1;
          const ok = (s, side) => { const a = s / R, t = [Math.cos(a), sg * Math.sin(a)]; return lux([R * Math.sin(a) - side * 1.65 * t[1], sg * R * (1 - Math.cos(a)) + side * 1.65 * t[0], 0.25], t) >= 5; };
          const one = (side) => { if (!ok(10, side)) return 0; let s = 10; while (s + 1 <= 250 && s + 1 < R * Math.PI / 2 && ok(s + 1, side)) s += 1; return s; };
          d = Math.min(one(-1), one(1));
        }
        mult += w * reachF(d, full, !k.startsWith('straight') && parseInt(k, 10) <= 150);
      }
      const E = [];
      for (let x = 10; x <= 100; x += 5) { let a = 0; for (let i = 0; i < 7; i++) a += lux([x, -1.8 + 3.6 * i / 6, 0], null); E.push(a / 7); }
      const Lg = Math.log10(Math.max(...E) / Math.max(0.001, Math.min(...E))), uni = Math.max(-0.1, Math.min(0.25, 0.25 * (2.5 - Lg) / 2.5));
      let low = 0, all = 0, used = 0, peak = 0;
      for (let h = -30; h < 30; h += 0.5) for (let v = -15; v < 5; v += 0.25) { const lm = Ifn(h + 0.25, v + 0.125) * 0.5 * 0.25 * D2R * D2R; all += lm; if (v < -4) low += lm; }
      for (let h = -45; h < 45; h += 0.5) for (let v = -20; v < 2; v += 0.25) { const c = Ifn(h + 0.25, v + 0.125); used += c * 0.5 * 0.25 * D2R * D2R; peak = Math.max(peak, c); }
      const s = all > 0 ? low / all : 1, b4 = s <= 0.05 ? 0.1 : s <= 0.15 ? 0.1 * (0.15 - s) / 0.1 : -0.25 * (s - 0.15) / 0.85;
      const pk = Math.max(0, Math.min(0.05, 0.05 * (peak - 30000) / 30000));
      const eff = 0.7 + (2 / 3) * (used / power);
      return { reach: mult, uni, b4, pk, eff, quality: mult * (1 + uni + b4 + pk) * eff, share: s, used, peak };
    }
    const gridI = (I) => (h, v) => {
      const fx = (h - H0) / DH - 0.5, fy = (v - V0) / DV - 0.5, ix = Math.floor(fx), iy = Math.floor(fy);
      if (ix < 0 || iy < 0 || ix >= NH - 1 || iy >= NV - 1) return 0;
      const ax = fx - ix, ay = fy - iy, at = iy * NH + ix;
      return I[at] * (1 - ax) * (1 - ay) + I[at + 1] * ax * (1 - ay) + I[at + NH] * (1 - ax) * ay + I[at + NH + 1] * ax * ay;
    };

    // ------------------------------------------------------------------ design
    const SPREADS = [[0, 0], [5, 0], [10, 0], [17, 0], [28, 0], [44, 0], [65, 0], [18, 3], [45, 6]].concat(O.spreads || []);
    function buildLib(layout, spreads, NU) {
      return layout.cells.map((c) => spreads.map(([sh, sv]) => footprint(c, sh, sv, 0, 0, NU)).filter(Boolean));
    }
    // sectors per ring, inner ring first
    function ringsFor(n) {
      if (O.rings) return O.rings;
      for (const r of [[24, 24, 24, 24], [20, 20, 20, 20], [16, 16, 16, 16], [14, 14, 14], [12, 12, 12], [12, 12], [10, 10], [8, 8], [6], [4]]) if (r.reduce((a, b) => a + b, 0) <= n) return r;
      return [Math.max(4, n)];
    }
    // rows the optimiser's own model says it misses (used to choose the depth)
    function rowModel(I) {
      const at = gridI(I);
      let fails = 0;
      for (const it of items) {
        if (it.kind !== 'point' && it.kind !== 'zone') continue;
        const pts = it.kind === 'point' ? [[it.h, it.v]] : it.poly;
        const h = pts.reduce((a, p) => a + p[0], 0) / pts.length * mirrorT, v = pts.reduce((a, p) => a + p[1], 0) / pts.length;
        const c = at(h, v);
        if ((it.min > 0 && c < it.min) || (it.max > 0 && c > it.max)) fails++;
      }
      return { fails, factor: Math.max(0.05, 1 - 0.15 * fails) };
    }

    // ------------------------------------------------------------------ one design: layout + footprints + optimisation
    function prepare(f, rings, NU) {
      const layout = makeLayout(f, rings);
      if (!layout || !layout.cells.length) return null;
      return { f, rings, layout, lib: buildLib(layout, SPREADS, NU), base: directLight(layout) };
    }
    function assemble(D, choice) {
      const out = [], layout = D.layout;
      for (let c = 0; c < layout.cells.length; c++) {
        const ch = choice[c]; if (!ch) continue;
        const fp = D.lib[c][ch.o], h = ch.di * DH * mirrorT, v = ch.dj * DV, cell = layout.cells[c];
        let spec = null;
        for (let k = 0, sc = 1; k < 16; k++, sc *= 0.965) {
          const s = facetSpec(cell, h, v, fp.sh, fp.sv, sc, 'r' + cell.ring + 's' + cell.sec);
          if (fitsEnvelope(s)) { spec = s; break; }
        }
        if (spec) out.push(spec);
      }
      for (const c of shields(layout)) if (V.dist(c.P, S) > keepOut + 0.3 && inside(V.add(c.P, [0, 0, c.r]), 0) && inside(V.add(c.P, [0, 0, -c.r]), 0) && inside(V.add(c.P, [0, c.r, 0]), 0) && inside(V.add(c.P, [0, -c.r, 0]), 0))
        out.push({ type: 'plane', id: 'collar', P: c.P, n: [-1, 0, 0], clip: { kind: 'disc', r: c.r }, optics: { interaction: 'absorb' } });
      return out;
    }
    function fitsEnvelope(spec) {
      const Q = quadricOf(spec), pts = spec.clip.pts3, n = pts.length;
      const C = V.mul(pts.reduce((a, q) => V.add(a, q), [0, 0, 0]), 1 / n);
      for (let i = 0; i < n; i++) for (let a = 0; a <= 4; a++) for (let b = 0; a + b <= 4; b++) {
        const p = pts[i], q = pts[(i + 1) % n];
        const x = V.add(C, V.add(V.mul(V.sub(p, C), a / 4), V.mul(V.sub(q, C), b / 4)));
        const dir = V.norm(V.sub(x, S)), t = hit(Q, spec.P, S, dir, V.dist(x, S));
        const y = V.add(S, V.mul(dir, t));
        if (!inside(y, 0.25) || t < keepOut + 0.3) return false;
      }
      return true;
    }

    // ------------------------------------------------------------------ check a lamp on the real tracer (scored as the bench does)
    const PH = [], PV = [-15, -12, -10, -8, -7, -6, -5, -4.5, -4, -3.5, -3, -2.5, -2, -1.75, -1.5, -1.25, -1, -0.8, -0.65, -0.5, -0.4, -0.3, -0.2, -0.1, 0, 0.15, 0.3, 0.5, 0.75, 1, 1.5, 2, 2.75, 3.5, 4.25, 5, 6, 7, 8, 9];
    for (let h = -45; h < -12; h += 2.5) PH.push(h);
    for (let h = -12; h <= 12; h += 1) PH.push(h);
    for (let h = 14.5; h <= 45; h += 2.5) PH.push(h);
    const UPV = 16, UPH = 61;
    const probeList = [];
    for (const v of PV) for (const h of PH) probeList.push([h, v]);
    for (let j = 0; j < UPV; j++) for (let i = 0; i < UPH; i++) probeList.push([-30 + i, 10 + j]);
    const locate = (a, x) => { if (x <= a[0]) return [0, 0]; const n = a.length; if (x >= a[n - 1]) return [n - 2, 1]; let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= x) lo = m; else hi = m; } return [lo, (x - a[lo]) / (a[lo + 1] - a[lo])]; };
    const tableI = (tab) => (h, v) => {
      if (h < -45 || h > 45 || v < -15 || v > 9) return 0;
      const [i, a] = locate(PH, h), [j, b] = locate(PV, v), n = PH.length, at = j * n + i;
      return tab[at] * (1 - a) * (1 - b) + tab[at + 1] * a * (1 - b) + tab[at + n] * (1 - a) * b + tab[at + n + 1] * a * b;
    };
    function check(surfaces, rays) {
      if (typeof tools.trace !== 'function') return null;
      const tr = tools.trace(surfaces, { rays: rays || O.rays, spec: true, probe: probeList });
      if (!tr || !tr.spec || !tr.spec.probe) return null;
      const cd = tr.spec.probe.map((p) => (p && p.cd > 0 ? p.cd : 0));
      const I = tableI(cd), rs = roadScore(I);
      let fails = 0, supp = 0, unsure = 0, soft = 0;
      let up = 0; const n0 = PV.length * PH.length;
      for (let j = 0; j + 2 < UPV; j++) for (let i = 0; i + 2 < UPH; i++) {
        let e = 0; for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) e += cd[n0 + (j + b) * UPH + i + a] * (a === 1 ? 2 : 1) * (b === 1 ? 2 : 1);
        up = Math.max(up, e / 16);
      }
      const rows = tr.spec.rows;
      for (const r of rows) {
        const sup = /\(bench\)/.test(r.name);
        let fail = r.verdict === 'fail';
        if (r.name === '10U–90U boundary' && up > 125) fail = true;
        if (r.kind === 'gradient' || r.kind === 'linearity') {
          const z = (r.isMin ? r.bound - r.value : r.value - r.bound) / Math.max(1e-6, r.sd);
          soft += 0.2 / (1 + Math.exp(-2.5 * z)); continue;
        }
        if (fail) { if (sup) supp++; else fails++; continue; }
        if (r.name === '10U\u201390U boundary' && r.value > 125) soft += 0.08;
        // margin left: how far inside its bound, against ray noise at grading (~1/4.5 of this trace's) and bulb tolerance
        const m = r.name === '10U–90U boundary' ? (125 - up) / 125 : (r.isMin ? (r.value - r.bound) : (r.bound - r.value)) / Math.abs(r.bound);
        const sd = r.sd / 4.5 / Math.abs(r.bound);
        if (m < 2 * sd) unsure += (sup ? 0.5 : 1) * 0.05 * Math.min(1, 20 * sd);
        if (m < 0.15) soft += 0.02 * (1 - Math.max(0, m) / 0.15);
      }
      let sky = 0; for (let h = -45; h <= 45; h += 1) for (let v = 2; v <= 9; v += 0.5) sky = Math.max(sky, I(h, v));
      const skyPen = Math.min(0.25, 0.05 * Math.max(0, Math.log2(Math.max(sky, 1) / 625)));
      const q = rs.quality * Math.max(0, 1 - 0.1 * supp) * (1 - skyPen) * Math.max(0.5, 1 - unsure - soft);
      // below zero the lamps are still ranked, by fails
      const score = fails >= 5 ? -fails : q * (1 - 0.2 * fails);
      return { score, fails, supp, rows, I, up, sky, rs };
    }

    // ------------------------------------------------------------------ design, check, correct what failed, keep the best
    const fMax = Math.max(8, backDist - margin - 0.6);
    const fList = [];
    for (const k of O.f ? [O.f] : [1, 0.8, 0.62]) { const f = Math.max(Math.min(fMax, 12), Math.min(42, fMax) * k); if (!fList.some((x) => Math.abs(x - f) < 1.5)) fList.push(f); }
    const rings = ringsFor(budget);
    const altRings = rings.length >= 3 && !O.rings ? rings.map((n, i) => (i === 0 ? Math.round(n * 2 / 3) : i >= rings.length - 2 ? n + Math.round(rings[0] / 6) : n)) : rings;
    const P0 = { cut: O.cut, step: O.step, edgeCap: O.edgeCap, rowValue: O.rowValue, wide: O.wide, hot: O.hot, kink: O.kink, down: O.down, boost: {}, shrink: {} };
    const tg0 = makeTarget(P0);

    const coarse = [];
    for (const f of fList) {
      const D = prepare(f, rings, 6); if (!D) continue;
      const res = optimise(D.layout.cells, D.lib, D.base, tg0, 2, { layout: D.layout });
      const rs = roadScore(gridI(res.I));
      coarse.push({ f, merit: rs.quality * rowModel(res.I).factor });
      tools.progress(0.04 * coarse.length);
    }
    if (!coarse.length) throw new Error('no usable reflector fits this envelope');
    coarse.sort((a, b) => b.merit - a.merit || b.f - a.f);

    const cache = new Map();
    const getD = (f, r) => { const k = f.toFixed(2) + ':' + r.join(','); if (!cache.has(k)) cache.set(k, prepare(f, r, 9)); return cache.get(k); };
    const copy = (p) => ({ cut: p.cut, step: p.step, edgeCap: p.edgeCap, rowValue: p.rowValue, wide: p.wide, hot: p.hot, kink: p.kink, down: p.down, boost: Object.assign({}, p.boost), shrink: Object.assign({}, p.shrink) });
    const done = [];
    function run(cfg) {
      const D = getD(cfg.f, cfg.rings); if (!D) return null;
      const P = cfg.P;
      let base = D.base;
      if (cfg.stray) { base = Float64Array.from(D.base); for (let k = 0; k < NC; k++) base[k] += cfg.stray[k]; }
      const res = optimise(D.layout.cells, D.lib, base, makeTarget(P), O.passes, { layout: D.layout });
      const surfaces = assemble(D, res.choice);
      const ck = O.rounds > 0 ? check(surfaces) : null;
      const out = { cfg, D, res, surfaces, ck };
      if (ck) done.push(out);
      return out;
    }
    // what the check says should change
    function correct(r) {
      const P = copy(r.cfg.P);
      for (const row of r.ck.rows) {
        if (row.kind === 'gradient' || row.kind === 'linearity' || !(row.bound > 0)) continue;
        if (row.isMin) {
          if (row.value < 1.15 * row.bound) P.boost[row.name] = Math.min(4, (P.boost[row.name] || 1) * (row.value < row.bound ? 1.5 : 1.2));
        } else if (row.value > 0.85 * row.bound) P.shrink[row.name] = Math.max(0.25, (P.shrink[row.name] || 1) * (row.value > row.bound ? 0.65 : 0.85));
      }
      // light the tracer found above the cut-off that the model does not have (second bounces, edges)
      const stray = new Float64Array(NC), model = gridI(r.res.I), tg = makeTarget(P);
      for (let j = 0; j < NV; j++) {
        const v = vOf(j); if (v < -0.3 || v > 9) continue;
        for (let i = 0; i < NH; i++) {
          const h = hOf(i); if (Math.abs(h) > 45 || v < tg.vc(h * mirrorT) + 0.3) continue;
          const d = r.ck.I(h, v) - model(h, v);
          stray[j * NH + i] = Math.max(0, 0.8 * d) * OMC + (r.cfg.stray ? 0.5 * r.cfg.stray[j * NH + i] : 0);
        }
      }
      return { f: r.cfg.f, rings: r.cfg.rings, P, stray };
    }

    const f0 = coarse[0].f, f1 = coarse.length > 1 ? coarse[1].f : f0 * 0.85;
    let best = run({ f: f0, rings, P: copy(P0) });
    if (!best) throw new Error('no usable reflector fits this envelope');
    const log = [];
    const note = (tag, r) => { if (r.ck) log.push(tag + ' ' + r.ck.score.toFixed(3) + ' (' + r.ck.fails + ' fail)'); };
    note('base', best);
    if (tools.preview) tools.preview(best.surfaces, { label: 'design 1' });
    if (best.ck) {
      let last = best;
      // alternate: a new variant of the best design, then a correction of what that one missed
      const VARIANTS = [
        (c) => { c.P.wide = c.P.wide * 1.5; },
        (c) => { c.P.rowValue = c.P.rowValue * 2; },
        (c) => { c.rings = altRings; },
        (c) => { c.P.kink -= 0.17; },
        (c) => { c.f = f1; },
        (c) => { c.P.cut += best.ck.fails ? -0.07 : 0.06; },
        (c) => { c.P.hot = 1; },
      ];
      const plan = [];
      // a host with a small ray budget gets fewer designs (the count never depends on the clock)
      const afford = tools.budget && tools.budget.rays > 0 ? Math.max(0, Math.floor(tools.budget.rays / O.rays) - 1 - 2 * O.finalists) : Infinity;
      const rounds = Math.min(O.rounds, afford);
      for (let k = 0; plan.length < rounds; k++) { plan.push(k % VARIANTS.length); if (plan.length < rounds && k % 2 === 1) plan.push(-1); }
      for (let k = 0; k < plan.length; k++) {
        let cfg;
        if (plan[k] < 0) cfg = correct(last);
        else { cfg = correct(best); cfg.stray = best.cfg.stray; cfg.P = copy(best.cfg.P); VARIANTS[plan[k]](cfg); }
        const r = run(cfg);
        if (!r || !r.ck) continue;
        note(plan[k] < 0 ? 'fix' : 'v' + plan[k], r);
        // the next correction works on this design, unless it has fallen well behind the best
        last = r.ck.score > best.ck.score - 0.2 ? r : best;
        if (r.ck.score > best.ck.score) best = r;
        if (tools.preview) tools.preview(best.surfaces, { label: 'design ' + (k + 2) + '/' + (plan.length + 1) });
        tools.progress(0.2 + 0.8 * (k + 1) / plan.length);
      }
    }
    // finalists: cut-off and sign-light rows can read differently with more rays
    if (best.ck && done.length > 1 && O.finalists > 1 && !(tools.budget && tools.budget.rays > 0 && (done.length + 2 * O.finalists) * O.rays > tools.budget.rays)) {
      const top = done.slice().sort((a, b) => b.ck.score - a.ck.score).slice(0, O.finalists);
      let pick = null;
      for (const r of top) {
        const ck = check(r.surfaces, 2 * O.rays);
        if (ck && (!pick || ck.score > pick.score)) pick = { score: ck.score, r, fails: ck.fails };
        if (tools.preview) tools.preview(pick.r.surfaces, { label: 'final check' });
      }
      if (pick) { best = pick.r; log.push('final ' + pick.score.toFixed(3) + ' (' + pick.fails + ' fail)'); }
    }
    const notes = ['f ' + best.cfg.f.toFixed(1) + ' mm, rings ' + best.cfg.rings.join('/') + ', cut ' + best.cfg.P.cut.toFixed(2) + ', ' + best.surfaces.length + ' surfaces', log.join(' | ')];
    tools.progress(1);
    return { surfaces: best.surfaces, notes };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
