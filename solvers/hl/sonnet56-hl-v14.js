/* Flux headlamp bench: sonnet56-hl-v14's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-sonnet56-hl-v14--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* US low beam for a single axial halogen filament: a segmented reflector, one curved facet per cell.
 * 1. layout: per azimuth round the bulb, pick the paraboloid focal length that suits the housing there; cut into cells.
 * 2. forward model: each facet's far field from a fixed low-discrepancy set of (mirror point, filament point) pairs.
 * 3. search: move each facet's aim (h), sideways spread and drop below the cut-off, keeping what improves a copy of
 *    the bench's score terms (spec rows, reach, evenness, foreground, lumens used, stray light above the cut-off).
 * 4. build, trace, correct the model where the tracer disagrees, search on; twice, keep the better lamp.
 * 5. drop any facet whose second bounce throws light high into the sky.
 * Deterministic: seeded generator, fixed iteration counts, no clock. */
RF.Solvers.register({
  id: 'facet-lowbeam', name: 'Faceted low beam (halogen)', version: '0.1', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'iters', label: 'Search proposals per facet', type: 'number', min: 0, step: 50, default: 450 },
    { key: 'cutLeft', label: 'Cut-off left of centre (deg)', type: 'number', step: 0.05, default: -0.36 },
    { key: 'cutRight', label: 'Cut-off right of centre (deg)', type: 'number', step: 0.05, default: 0.0 },
    { key: 'checks', label: 'Trace-and-correct rounds', type: 'number', min: 0, step: 1, default: 2 },
    { key: 'restarts', label: 'Independent searches (best kept)', type: 'number', min: 1, step: 1, default: 2 },
    { key: 'checkRays', label: 'Rays per check', type: 'number', min: 1000, step: 100000, default: 1200000 },
    { key: 'sectors', label: 'Azimuth sectors', type: 'number', min: 4, step: 1, default: 20 },
  ],
  solve(input, settings, tools) {
    const V = RF.V, Geo = RF.Geo, D2R = Math.PI / 180, R2D = 180 / Math.PI;
    const src = input.source, S = src.pos.slice(), env = input.envelope, keep = env.keepOut || 0;
    const fl = src.length || 4.5, fr = src.radius || 0.7, power = src.power, refl = input.limits.reflectivity;
    const spec = input.spec, conv = (spec && spec.conv) || 'A';
    const MARGIN = 0.8;   // mm kept from the housing wall
    const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

    // ---- the bulb's black top, if the scene carries one (an absorbing disc ahead of the filament)
    let capX = null, capR = 0;
    for (const s of input.fixed || []) if (s.P && s.clip && s.clip.r && s.optics && s.optics.interaction === 'absorb') { capX = s.P[0] - S[0]; capR = s.clip.r; }
    const capAngle = capX > 0 ? Math.atan(capR / capX) : 30 * D2R;

    // ---------------------------------------------------------------- 1. layout
    const shrunk = { shape: env.shape, center: env.center, axis: env.axis, half: env.half.map((h) => Math.max(1, h - MARGIN)) };
    const minDist = Math.max(keep + 2, settings.minDistance || 0);
    const dirAt = (psi, phi) => [-Math.cos(psi), Math.sin(psi) * Math.cos(phi), Math.sin(psi) * Math.sin(phi)];   // psi from straight back, phi 0 = left, 90 = up
    const rhoAt = (f, psi) => 2 * f / (1 + Math.cos(psi));
    const okAt = (f, psi, phi) => { const r = rhoAt(f, psi); return r >= minDist && Geo.envInside(shrunk, V.madd(S, dirAt(psi, phi), r), 0); };
    function span(f, phi0, phi1) {   // the longest run of psi where the whole sector's paraboloid is inside
      let best = [0, 0], a = null;
      const phis = [phi0, phi0 + 0.25 * (phi1 - phi0), 0.5 * (phi0 + phi1), phi0 + 0.75 * (phi1 - phi0), phi1];
      for (let i = 0; i <= 360; i++) {
        const psi = (8 + 150 * i / 360) * D2R, ok = i < 360 && phis.every((p) => okAt(f, psi, p));
        if (ok && a === null) a = psi;
        if (!ok && a !== null) { const b = (8 + 150 * (i - 1) / 360) * D2R; if (b - a > best[1] - best[0]) best = [a, b]; a = null; }
      }
      return best;
    }
    // worth of a focal length: the light it catches, discounted where the filament image is large
    function worth(f, sp) {
      let w = 0; const n = 40, dp = (sp[1] - sp[0]) / n;
      if (!(dp > 0)) return 0;
      for (let i = 0; i < n; i++) {
        const psi = sp[0] + (i + 0.5) * dp, rho = rhoAt(f, psi), size = Math.hypot(fl * Math.sin(psi), 2 * fr) / rho;
        w += Math.sin(psi) * Math.sin(psi) * dp / (1 + Math.pow(size / 0.11, 1.5));
      }
      return w;
    }
    const nFac = Math.max(1, input.limits.maxFacets | 0);
    let nPhi = Math.max(4, Math.min(settings.sectors | 0, Math.floor(nFac / 2)));
    if (nFac < 8) nPhi = Math.max(1, nFac);
    const sectors = [];
    for (let k = 0; k < nPhi; k++) {
      const phi0 = -Math.PI / 2 + k * 2 * Math.PI / nPhi, phi1 = phi0 + 2 * Math.PI / nPhi;
      let best = null;
      for (let f = 8; f <= 60; f += 0.5) { const sp = span(f, phi0, phi1), w = worth(f, sp); if (w > 0 && (!best || w > best.w)) best = { f, sp, w }; }
      if (best) sectors.push({ phi0, phi1, f: best.f, psi0: best.sp[0], psi1: best.sp[1], w: best.w });
    }
    if (!sectors.length) return { surfaces: [], notes: ['no room for a reflector in this envelope'] };
    // bands per sector in proportion to the light each catches
    const bandsFor = (() => {
      const tot = sectors.reduce((a, s) => a + s.w, 0);
      const n = sectors.map((s) => Math.max(1, Math.floor(nFac * s.w / tot)));
      let used = n.reduce((a, b) => a + b, 0);
      while (used < nFac) { let bi = 0; for (let i = 1; i < n.length; i++) if (sectors[i].w / n[i] > sectors[bi].w / n[bi]) bi = i; n[bi]++; used++; }
      while (used > nFac) { let bi = -1; for (let i = 0; i < n.length; i++) if (n[i] > 1 && (bi < 0 || sectors[i].w / n[i] < sectors[bi].w / n[bi])) bi = i; if (bi < 0) break; n[bi]--; used--; }
      return n;
    })();
    sectors.length = Math.min(sectors.length, nFac);
    const cells = [];
    sectors.forEach((s, si) => {
      const n = bandsFor[si], M = 200, cum = [0];
      for (let i = 0; i < M; i++) { const psi = s.psi0 + (i + 0.5) / M * (s.psi1 - s.psi0); cum.push(cum[i] + Math.sin(psi) * Math.sin(psi)); }
      let prev = s.psi0;
      for (let b = 1; b <= n; b++) {
        const t = cum[M] * b / n; let i = 0; while (i < M && cum[i + 1] < t) i++;
        const next = b === n ? s.psi1 : s.psi0 + (i + (t - cum[i]) / Math.max(1e-12, cum[i + 1] - cum[i])) / M * (s.psi1 - s.psi0);
        cells.push({ f: s.f, psiA: prev, psiB: next, phiA: s.phi0, phiB: s.phi1 });
        prev = next;
      }
    });

    // ---------------------------------------------------------------- 2. forward model
    const NS = 1300;
    const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
    const skin = 2 * Math.PI * fr * (fl + fr), pSide = fl / (fl + fr);
    const fil = [];   // points over the filament skin, uniform by area: position and outward normal
    for (let i = 0; i < NS; i++) {
      const u = halton(i + 1, 5), v = halton(i + 1, 7), w = halton(i + 1, 11);
      if (u < pSide) { const a = 2 * Math.PI * v, c = Math.cos(a), s = Math.sin(a); fil.push({ q: [S[0] + (w - 0.5) * fl, S[1] + fr * c, S[2] + fr * s], n: [0, c, s] }); }
      else { const sg = (u - pSide) / (1 - pSide) < 0.5 ? 1 : -1, r = fr * Math.sqrt(w), a = 2 * Math.PI * v; fil.push({ q: [S[0] + sg * fl / 2, S[1] + r * Math.cos(a), S[2] + r * Math.sin(a)], n: [sg, 0, 0] }); }
    }
    for (const c of cells) {
      const phiM = 0.5 * (c.phiA + c.phiB), psiM = 0.5 * (c.psiA + c.psiB);
      c.P = V.madd(S, dirAt(psiM, phiM), rhoAt(c.f, psiM));
      c.q = new Float64Array(3 * NS); c.d = new Float64Array(3 * NS); c.w = new Float64Array(NS); c.rho = new Float64Array(NS);
      const cpA = Math.cos(c.psiA), cpB = Math.cos(c.psiB), omega = (cpA - cpB) * (c.phiB - c.phiA);
      for (let i = 0; i < NS; i++) {
        const psi = Math.acos(cpA - halton(i + 1, 2) * (cpA - cpB)), phi = c.phiA + halton(i + 1, 3) * (c.phiB - c.phiA), d = dirAt(psi, phi);
        c.d[3 * i] = d[0]; c.d[3 * i + 1] = d[1]; c.d[3 * i + 2] = d[2]; c.rho[i] = rhoAt(c.f, psi);
        const j = (i * 617) % NS, q = fil[j]; c.q[3 * i] = q.q[0]; c.q[3 * i + 1] = q.q[1]; c.q[3 * i + 2] = q.q[2];
        const X = V.madd(S, d, c.rho[i]), u = V.norm(V.sub(X, q.q)), cs = Math.max(0, V.dot(q.n, u));
        c.w[i] = power * refl * omega / NS * cs * skin / (Math.PI * skin);
      }
      // sideways width of the cell as the beam sees it (mm), for turning a spread in degrees into a vergence
      let lo = Infinity, hi = -Infinity;
      for (const psi of [c.psiA, psiM, c.psiB]) for (const phi of [c.phiA, phiM, c.phiB]) { const y = S[1] + rhoAt(c.f, psi) * dirAt(psi, phi)[1]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
      c.wy = Math.max(2, hi - lo);
    }
    // each cell's light must add up to what its solid angle catches: scale so the whole-sphere integral is the bulb's power
    {
      let acc = 0; const M = 2000;
      for (let i = 0; i < M; i++) { const th = (i + 0.5) / M * Math.PI; acc += (2 * fr * fl * Math.sin(th) + Math.PI * fr * fr * Math.abs(Math.cos(th))) * Math.sin(th) * Math.PI / M * 2 * Math.PI; }
      for (const c of cells) {
        const cpA = Math.cos(c.psiA), cpB = Math.cos(c.psiB); let want = 0, have = 0; const n = 24;
        for (let i = 0; i < n; i++) { const psi = Math.acos(cpA - (i + 0.5) / n * (cpA - cpB)), th = Math.PI - psi; want += (2 * fr * fl * Math.sin(th) + Math.PI * fr * fr * Math.abs(Math.cos(th))) / n; }
        want *= power * refl * (cpA - cpB) * (c.phiB - c.phiA) / acc;
        for (let i = 0; i < NS; i++) have += c.w[i];
        if (have > 0) for (let i = 0; i < NS; i++) c.w[i] *= want / have;
      }
    }

    // a small hood above the black top stops the direct light that would reach 10U and higher
    const hood = { surfaces: [], x: null, y: 0, z0: 0, z1: 0 };
    if (capX > 0) {
      const x = capX - 0.05, z0 = capR - 0.6, z1 = Math.max(z0 + 1, Math.min(x * Math.tan(36 * D2R), capR + 3)), y = x * Math.tan(34 * D2R) + 0.5;
      const pts3 = [[-y, z0], [y, z0], [y, z1], [-y, z1]].map(([b, c]) => [S[0] + x, S[1] + b, S[2] + c]);
      if (pts3.every((p) => Geo.envInside(env, p, -0.001) && V.dist(p, S) >= keep + 0.1)) {
        hood.surfaces.push({ type: 'plane', id: 'hood', group: 'A', P: [S[0] + x, S[1], S[2] + 0.5 * (z0 + z1)], n: [1, 0, 0], clip: { kind: 'poly', pts3 }, optics: { interaction: 'absorb' } });
        hood.x = x; hood.y = y; hood.z0 = z0; hood.z1 = z1;
      }
    }
    const facetOptics = (h0, v0, sp, c) => ({ Z: V.madd(c.P, RF.FarField.dirOf(h0, v0, conv), 25000), vg: [-(sp * D2R) / c.wy, 0] });
    // trace one facet's samples at aim (h0, v0) with sideways spread sp: fills hs / vs (NaN = lost on the black top)
    function shoot(c, h0, v0, sp, hs, vs) {
      const o = facetOptics(h0, v0, sp, c);
      const q = sp > 0.05 ? Geo.facetQuadric2(c.P, S, o.Z, o.vg, [0, 1, 0]) : Geo.facetQuadric(c.P, S, o.Z, null);
      const A = q.A, b = q.b, P = c.P;
      for (let i = 0; i < NS; i++) {
        const dx = c.d[3 * i], dy = c.d[3 * i + 1], dz = c.d[3 * i + 2];
        const ox = S[0] - P[0], oy = S[1] - P[1], oz = S[2] - P[2];
        const a = dx * (A[0] * dx + A[1] * dy + A[2] * dz) + dy * (A[3] * dx + A[4] * dy + A[5] * dz) + dz * (A[6] * dx + A[7] * dy + A[8] * dz);
        const Aox = A[0] * ox + A[1] * oy + A[2] * oz, Aoy = A[3] * ox + A[4] * oy + A[5] * oz, Aoz = A[6] * ox + A[7] * oy + A[8] * oz;
        const bb = 2 * (dx * Aox + dy * Aoy + dz * Aoz) + b[0] * dx + b[1] * dy + b[2] * dz;
        const cc = ox * Aox + oy * Aoy + oz * Aoz + b[0] * ox + b[1] * oy + b[2] * oz;
        let t = c.rho[i];
        for (let it = 0; it < 6; it++) { const g = a * t * t + bb * t + cc, dg = 2 * a * t + bb; if (!dg) break; const step = g / dg; t -= step; if (step < 1e-3 && step > -1e-3) break; }
        const X = S[0] + t * dx, Y = S[1] + t * dy, Zc = S[2] + t * dz, x = X - P[0], y = Y - P[1], z = Zc - P[2];
        let nx = 2 * (A[0] * x + A[1] * y + A[2] * z) + b[0], ny = 2 * (A[3] * x + A[4] * y + A[5] * z) + b[1], nz = 2 * (A[6] * x + A[7] * y + A[8] * z) + b[2];
        const nl = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= nl; ny *= nl; nz *= nl;
        const q3 = c.q;
        let ix = X - q3[3 * i], iy = Y - q3[3 * i + 1], iz = Zc - q3[3 * i + 2]; const il = 1 / Math.sqrt(ix * ix + iy * iy + iz * iz); ix *= il; iy *= il; iz *= il;
        const k = 2 * (ix * nx + iy * ny + iz * nz), rx = ix - k * nx, ry = iy - k * ny, rz = iz - k * nz;
        if (capX !== null && rx > 0) {
          const tc = (S[0] + capX - X) / rx;
          if (tc > 0 && (Y + tc * ry - S[1]) ** 2 + (Zc + tc * rz - S[2]) ** 2 < capR * capR) { hs[i] = NaN; vs[i] = NaN; continue; }
        }
        if (hood.x !== null && rx > 0) {
          const th = (S[0] + hood.x - X) / rx;
          if (th > 0) { const hy = Y + th * ry - S[1], hz = Zc + th * rz - S[2]; if (Math.abs(hy) < hood.y && hz > hood.z0 && hz < hood.z1) { hs[i] = NaN; vs[i] = NaN; continue; } }
        }
        if (!(t > 0) || !(rx > -1)) { hs[i] = NaN; vs[i] = NaN; continue; }
        hs[i] = Math.atan2(-ry, rx) * R2D; vs[i] = Math.asin(clamp(rz, -1, 1)) * R2D;
      }
    }

    // ---- the cut-off line the images hang from
    const cutL = settings.cutLeft, cutR = settings.cutRight;
    const cutAt = (h) => (h <= 0 ? cutL : h >= 2 ? cutR : cutL + (cutR - cutL) * h / 2);

    // ---- the far-field map
    const H0 = -60, DH = 0.5, NH = 240, V0 = -16, DV = 0.1, NV = 260;
    const map = new Float64Array(NH * NV);
    const omegaCell = DH * D2R * DV * D2R;
    const UH = 60, UV = 15, up = new Float64Array(UH * UV);   // 30L..30R, 10U..25U
    function splat(hs, vs, w, sign) {
      for (let i = 0; i < NS; i++) {
        const h = hs[i]; if (h !== h) continue;
        if (vs[i] >= 10 && vs[i] < 10 + UV && h >= -30 && h < 30) { up[((vs[i] - 10) | 0) * UH + ((h + 30) | 0)] += sign * w[i]; continue; }
        const x = (h - H0) / DH - 0.5, y = (vs[i] - V0) / DV - 0.5;
        if (!(x >= 0 && x < NH - 1 && y >= 0 && y < NV - 1)) continue;
        const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, e = sign * w[i], m = iy * NH + ix;
        map[m] += e * (1 - fx) * (1 - fy); map[m + 1] += e * fx * (1 - fy); map[m + NH] += e * (1 - fx) * fy; map[m + NH + 1] += e * fx * fy;
      }
    }
    // direct light: what leaves the bulb forward past the black top, the hood and the reflector's rim
    {
      const skinI = power / (Math.PI * skin);
      const direct = (h, v) => {   // cd
        const d = RF.FarField.dirOf(h, v, conv), th = Math.acos(clamp(d[0], -1, 1));
        if (th < capAngle) return 0;
        if (hood.x !== null && d[0] > 0) { const t = hood.x / d[0], y = t * d[1], z = t * d[2]; if (Math.abs(y) < hood.y && z > hood.z0 && z < hood.z1) return 0; }
        let phi = Math.atan2(d[2], d[1]); if (phi < -Math.PI / 2) phi += 2 * Math.PI;
        const sec = sectors.find((s) => phi >= s.phi0 && phi < s.phi1);
        if (sec && Math.PI - th <= sec.psi1) return 0;
        return skinI * (2 * fr * fl * Math.sin(th) + Math.PI * fr * fr * Math.abs(Math.cos(th)));
      };
      for (let j = 0; j < NV; j++) for (let i = 0; i < NH; i++) {
        const h = H0 + (i + 0.5) * DH, v = V0 + (j + 0.5) * DV;
        map[j * NH + i] += direct(h, v) * omegaCell * Math.cos(v * D2R);
      }
      for (let j = 0; j < UV; j++) for (let i = 0; i < UH; i++) up[j * UH + i] += direct(i - 29.5, j + 10.5) * D2R * D2R * Math.cos((j + 10.5) * D2R);
    }
    function upMax() {   // brightest 2 x 2 deg patch 10U-25U, cd (the scorer's second reading of the 10U-90U row)
      let top = 0;
      for (let j = 0; j + 1 < UV; j++) {
        const om = 4 * D2R * D2R * Math.cos((j + 11) * D2R);
        for (let i = 0; i + 1 < UH; i++) { const m = j * UH + i, x = (up[m] + up[m + 1] + up[m + UH] + up[m + UH + 1]) / om; if (x > top) top = x; }
      }
      return top;
    }

    // ---- reading points: a list of (cell, weight) so that a reading is one dot product
    function reader(h, v) {   // mean over the judge's +-0.229 deg box, as intensity in cd
      const idx = [], wt = [];
      const x = (h - H0) / DH - 0.5, ix = Math.floor(x), fx = x - ix;
      const y0 = (v - 0.229 - V0) / DV, y1 = (v + 0.229 - V0) / DV;
      for (let j = Math.floor(y0); j < y1; j++) {
        const cover = Math.min(j + 1, y1) - Math.max(j, y0); if (cover <= 0 || j < 0 || j >= NV) continue;
        for (const [i, f] of [[ix, 1 - fx], [ix + 1, fx]]) if (i >= 0 && i < NH && f > 0) { idx.push(j * NH + i); wt.push(f * cover / (y1 - y0) / omegaCell); }
      }
      return { idx: Int32Array.from(idx), wt: Float64Array.from(wt) };
    }
    function thin(h, v) {   // narrow in v: linear between the two nearest rows of bins
      const x = (h - H0) / DH - 0.5, ix = Math.floor(x), fx = x - ix, y = (v - V0) / DV - 0.5, iy = Math.floor(y), fy = y - iy;
      const idx = [], wt = [];
      for (const [j, g] of [[iy, 1 - fy], [iy + 1, fy]]) for (const [i, f] of [[ix, 1 - fx], [ix + 1, fx]]) { idx.push(j * NH + i); wt.push(f * g / omegaCell); }
      return { idx: Int32Array.from(idx), wt: Float64Array.from(wt) };
    }
    const read = (r) => { let s = 0; const I = r.idx, W = r.wt; for (let k = 0; k < I.length; k++) s += map[I[k]] * W[k]; return s; };

    // ---- spec rows
    const SHIFTS = [[0, 0], [0, 0.25], [0, -0.25], [0, 0.125], [0, -0.125], [0.25, 0], [-0.25, 0]];
    const rows = [], cutRows = [];
    for (const it of (spec && spec.items) || []) {
      if (it.kind === 'point' || it.kind === 'zone') {
        let pts;
        if (it.kind === 'point') pts = [[it.h, it.v]];
        else {
          const hs = it.poly.map((p) => p[0]), vs = it.poly.map((p) => p[1]), h0 = Math.min(...hs), h1 = Math.max(...hs), v0 = Math.min(...vs), v1 = Math.max(...vs);
          const nh = Math.max(4, Math.round((h1 - h0) / 0.75)), nv = v1 - v0 > 0.5 ? 3 : 1; pts = [];
          for (let j = 0; j < nv; j++) for (let i = 0; i <= nh; i++) pts.push([h0 + (h1 - h0) * i / nh, nv === 1 ? (v0 + v1) / 2 : v0 + (v1 - v0) * j / (nv - 1)]);
        }
        rows.push({ name: it.name, min: it.min, max: it.max, sup: /bench/.test(it.name), at: pts, scale: 1, reads: SHIFTS.map(([a, b]) => pts.map(([h, v]) => reader(h + a, v + b))) });
      } else if (it.kind === 'gradient' || it.kind === 'linearity') {
        for (const h of it.kind === 'gradient' ? [it.h] : it.hs) if (!cutRows.some((c) => c.h === h)) { const scan = []; for (let v = -1.5; v <= 0.701; v += 0.05) scan.push({ v, r: thin(h, v) }); cutRows.push({ h, scan }); }
      }
    }
    // margin of a row: >= 1 passes (the best of the re-aim shifts)
    function margin(row) {
      let best = 0;
      for (const set of row.reads) {
        let lo = Infinity, hi = 0;
        for (const r of set) { const x = read(r) * row.scale; if (x < lo) lo = x; if (x > hi) hi = x; }
        let m = Infinity;
        if (row.min !== undefined) m = Math.min(m, lo / row.min);
        if (row.max !== undefined) m = Math.min(m, row.max / Math.max(hi, 1e-9));
        if (m > best) best = m;
        if (best >= 2) break;
      }
      return best;
    }
    function rowValue(row, isMin) {
      let best = -1, val = 0;
      for (const set of row.reads) {
        let lo = Infinity, hi = 0;
        for (const r of set) { const x = read(r); if (x < lo) lo = x; if (x > hi) hi = x; }
        let m = Infinity;
        if (row.min !== undefined) m = Math.min(m, lo * row.scale / row.min);
        if (row.max !== undefined) m = Math.min(m, row.max / Math.max(hi * row.scale, 1e-9));
        if (m > best) { best = m; val = isMin ? lo : hi; }
      }
      return val;
    }
    // one clear edge at the wanted height: its step (log10 per 0.1 deg), and the best step anywhere else
    function cutPenalty(cr) {   // as the judge finds it: log readings smoothed by 0.05 deg, step over 0.1 deg
      const sc = cr.scan, n = sc.length, val = new Array(n), y = new Array(n); let top = 0;
      for (let i = 0; i < n; i++) { val[i] = read(sc[i].r); if (val[i] > top) top = val[i]; }
      for (let i = 0; i < n; i++) y[i] = Math.log10(Math.max(val[i], 0.02 * top + 20));
      const ys = y.map((_, i) => { let a = 0, w = 0; for (let k = -2; k <= 2; k++) { if (i + k < 0 || i + k >= n) continue; const g = k === 0 ? 1 : k === 1 || k === -1 ? 0.61 : 0.135; a += g * y[i + k]; w += g; } return a / w; });
      let here = -1, other = -1;
      for (let i = 0; i + 2 < n; i++) {
        if (val[i] < 0.02 * top) continue;
        let g = ys[i] - ys[i + 2];
        let above = 0; for (let k = i + 12; k < n; k++) if (val[k] > above) above = val[k];
        if (above > 0.25 * val[i]) g *= 0.6;   // no darkness above: the judge passes such a step over
        const d = Math.abs(sc[i].v + 0.05 - cutL);
        if (d <= 0.101) { if (g > here) here = g; } else if (d > 0.16) { if (g > other) other = g; }
      }
      return 0.45 * Math.max(0, 0.34 - here) + 0.5 * Math.max(0, other + 0.1 - Math.max(0, here));
    }

    // ---- road: reach stations (two lamps, 0.65 m up, +-0.7 m), as readings
    const LAMPS = [0.7, -0.7], MH = 0.65, SENSOR = 0.25;
    function station(p, face) {   // p metres; face = 'up' or the travel direction the light must have
      const terms = [];
      for (const ly of LAMPS) {
        const d = [p[0], p[1] - ly, p[2] - MH], r2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], r = Math.sqrt(r2);
        const cos = face === 'up' ? -d[2] / r : (d[0] * face[0] + d[1] * face[1]) / r;
        if (!(cos > 0)) continue;
        const h = Math.atan2(-d[1], d[0]) * R2D, v = Math.asin(d[2] / r) * R2D;
        const x = (h - H0) / DH - 0.5, y = (v - V0) / DV - 0.5;
        if (!(x >= 0 && x < NH - 1 && y >= 0 && y < NV - 1)) continue;
        const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, m = iy * NH + ix, k = cos / r2 / omegaCell;
        // a sensor reading is smoothed over three vertical bins to steady the model
        for (const [dv, wv] of [[-NH, 0.25], [0, 0.5], [NH, 0.25]]) terms.push([m + dv, (1 - fx) * (1 - fy) * k * wv], [m + 1 + dv, fx * (1 - fy) * k * wv], [m + NH + dv, (1 - fx) * fy * k * wv], [m + NH + 1 + dv, fx * fy * k * wv]);
      }
      const ok = terms.filter((t) => t[0] >= 0 && t[0] < NH * NV);
      return { idx: Int32Array.from(ok.map((t) => t[0])), wt: Float64Array.from(ok.map((t) => t[1])) };
    }
    const REACH = [['sR', 100, 0.14], ['sL', 60, 0.10], ['75L', 40, 0.05], ['75R', 40, 0.05], ['100L', 50, 0.06], ['100R', 50, 0.06], ['150L', 60, 0.06], ['150R', 60, 0.06], ['200L', 65, 0.05], ['200R', 65, 0.05],
      ['250L', 70, 0.05], ['250R', 70, 0.05], ['350L', 68, 0.04], ['350R', 78, 0.04], ['500L', 65, 0.04], ['500R', 88, 0.04], ['1000L', 62, 0.03], ['1000R', 95, 0.03]];
    const roads = REACH.map(([name, full, w]) => {
      const lines = [], dist = [];
      if (name[0] === 's') {
        for (let x = 10; x <= full * 1.6; x += x < 40 ? 4 : 3) dist.push(x);
        const y = name === 'sR' ? -1.65 : 4.95;
        lines.push(dist.map((x) => station([x, y, SENSOR], [1, 0])));
        return { full, w, dist, lines, tight: false };
      }
      const R = parseInt(name, 10), sg = name.slice(-1) === 'L' ? 1 : -1;
      for (let x = 10; x <= Math.min(full * 1.6, R * Math.PI / 2); x += x < 34 ? 4 : 3) dist.push(x);
      for (const sd of [-1, 1]) lines.push(dist.map((s) => { const a = s / R, t = [Math.cos(a), sg * Math.sin(a)]; return station([R * Math.sin(a) - sd * 1.65 * t[1], sg * R * (1 - Math.cos(a)) + sd * 1.65 * t[0], SENSOR], t); }));
      return { full, w, dist, lines, tight: R <= 150 };
    });
    const KNOTS = [[0, 0.6], [0.55, 0.75], [0.72, 1], [1, 1.5]];
    function reachF(d, full, tight) {
      const x = d / full; if (!(d > 0)) return 0.6;
      if (x >= 1) return 1.5 + (tight ? 0.30 : 0.15) * Math.log2(x);
      for (let i = 1; i < KNOTS.length; i++) if (x <= KNOTS[i][0]) { const [a, ya] = KNOTS[i - 1], [b, yb] = KNOTS[i]; return ya + (yb - ya) * (x - a) / (b - a); }
      return 1.5;
    }
    function reachMult() {
      let m = 0;
      for (const rd of roads) {
        let d = Infinity;
        for (const line of rd.lines) {
          let reach = 0, prev = 0;
          for (let k = 0; k < line.length && rd.dist[k] <= d; k++) {
            const E = read(line[k]);
            if (E < 5.5) { if (k) reach = rd.dist[k - 1] + (rd.dist[k] - rd.dist[k - 1]) * clamp((prev - 5.5) / Math.max(1e-9, prev - E), 0, 1); break; }
            reach = rd.dist[k]; prev = E;
          }
          d = Math.min(d, reach);
        }
        m += rd.w * reachF(d, rd.full, rd.tight);
      }
      return m;
    }
    const lane = [];
    for (let x = 10; x <= 100; x += 5) lane.push([-1.5, -0.9, -0.3, 0.3, 0.9, 1.5].map((y) => station([x, y, 0], 'up')));
    function uni() {
      let mx = 0, mn = Infinity;
      for (const row of lane) { let e = 0; for (const r of row) e += read(r); e /= row.length; if (e > mx) mx = e; if (e < mn) mn = e; }
      const L = mx < 0.01 ? 5 : Math.log10(mx / Math.max(mn, 0.001));
      return Math.max(-0.10, Math.min(0.25, 0.25 * (2.5 - L) / 2.5));
    }

    // ---- light above the cut-off: allowance in cd (the glare and sky terms, and the spec's holes)
    const veil = [];
    for (let h = -30; h <= 30; h += 1) for (const up of [0.45, 0.75, 1.1, 1.7, 2.6, 4, 6, 8.5]) {
      const v = cutAt(h) + up;
      let a = up < 0.6 ? 650 : up < 0.9 ? 500 : up < 1.4 ? 450 : 420;
      if (h >= 1) a = up < 0.6 ? 2000 : up < 1.4 ? 1300 : 900;
      if (up >= 4) a = 350;
      if (h < -14) a = Math.min(a, 450);
      veil.push({ a, r: reader(h, v), w: (h < 1 && h > -12 && up < 2 ? 1.5 : 0.5) });
    }
    function skyMax() {   // brightest spot 2U-10U within 45 deg, cd (read over 3 x 4 bins, about the judge's kernel)
      let top = 0;
      const j0 = Math.round((2 - V0) / DV), j1 = Math.round((10 - V0) / DV), i0 = Math.round((-45.5 - H0) / DH), i1 = Math.round((45.5 - H0) / DH);
      for (let j = j0; j < j1; j += 4) for (let i = i0; i < i1; i += 2) {
        const m = j * NH + i, x = map[m] + map[m + NH] + map[m - NH] + map[m - 2 * NH] + map[m + 1] + map[m + NH + 1] + map[m - NH + 1] + map[m - 2 * NH + 1];
        if (x > top) top = x;
      }
      return top / 8 / omegaCell;
    }
    const foreground = [];
    for (let h = -20; h <= 20; h += 2) for (const v of [-3, -4, -5.5]) foreground.push({ v, r: reader(h, v) });

    // ---------------------------------------------------------------- facet state and the objective
    const lumens = (c) => {   // used (within 45 deg, below 2U) and more than 4 deg down
      let used = 0, low = 0;
      for (let i = 0; i < NS; i++) { const h = c.hs[i]; if (h !== h) continue; const v = c.vs[i]; if (Math.abs(h) <= 45 && v <= 2) used += c.w[i]; if (v < -4) low += c.w[i]; }
      return [used, low];
    };
    const hist = new Float64Array(800);
    // the v-shift that puts the image's top (all but a sliver of its light) on the cut-off line
    function flush(hs, vs, w) {
      hist.fill(0); let tot = 0;
      for (let i = 0; i < NS; i++) { const h = hs[i]; if (h !== h) continue; const u = clamp(Math.floor((vs[i] - cutAt(h) + 20) * 20), 0, 799); hist[u] += w[i]; tot += w[i]; }
      let acc = 0, u = 799; while (u > 0 && acc + hist[u] < 0.015 * tot) acc += hist[u--];
      return -((u + 1) / 20 - 20);
    }
    const tmpH = new Float64Array(NS), tmpV = new Float64Array(NS);
    function evalFacet(c, h0, sp, dv) {   // -> new samples in tmpH / tmpV and the aim elevation
      const vg = c.v0 !== undefined ? c.v0 : -2;
      shoot(c, h0, vg, sp, tmpH, tmpV);
      let sh = flush(tmpH, tmpV, c.w) - dv;
      if (Math.abs(sh) > 0.9) { shoot(c, h0, vg + sh, sp, tmpH, tmpV); const sh2 = flush(tmpH, tmpV, c.w) - dv; for (let i = 0; i < NS; i++) tmpV[i] += sh2; return vg + sh + sh2; }
      for (let i = 0; i < NS; i++) tmpV[i] += sh;
      return vg + sh;
    }
    let lmUsed = 0, lmLow = 0, lastQ = 0, cutW = 1.8;
    function objective() {
      let pen = 0;
      for (const row of rows) {
        // room for a different bulb and for ray noise: most on the dim minimums, and on a minimum whose maximum is far above it
        const wide = row.min !== undefined && row.max !== undefined && row.max / row.min > 4;
        const m = margin(row), need = wide ? 1.5 : 1.2, want = row.min === undefined ? 1.2 : wide ? 1.7 : row.max === undefined && row.min < 600 ? 2 : 1.25;
        row.m = m;
        if (m < want) pen += (row.sup ? 0.5 : 1) * (0.25 * clamp((need - m) / 0.35, 0, 1) + 0.07 * (want - m) / want + (m < 1 ? 0.05 * Math.min(3, -Math.log(Math.max(m, 0.05))) : 0));
      }
      for (const cr of cutRows) pen += cutW * cutPenalty(cr);
      let vg = 0;
      for (const p of veil) { const x = read(p.r); if (x > p.a) vg += p.w * Math.min(4, x / p.a - 1); }
      let fg = 0;   // more than 4 deg down is wasted and hides the road beyond
      for (const p of foreground) { const x = read(p.r), a = p.v > -3.5 ? 12000 : p.v > -5 ? 6000 : 2500; if (x > a) fg += x / a - 1; }
      const share = lmLow / Math.max(1, lmUsed);
      const b4 = share <= 0.05 ? 0.10 : share <= 0.15 ? (0.15 - share) : -0.25 * (share - 0.15) / 0.85;
      const q = reachMult() * (1 + uni() + b4) * (0.7 + (2 / 3) * (lmUsed / power));
      const sky = 0.09 * Math.max(0, Math.log2(skyMax() / 550));
      // over 125 cd up there is a failed regulation row; a brighter bulb adds 10 %, hence the margin
      const over = upMax(), upPen = over > 114 ? 0.1 + 0.15 * Math.min(1, (over - 114) / 30) + 0.03 * Math.log(over / 114) : 0;
      lastQ = Math.log(q) - sky - upPen - 0.012 * vg - 0.004 * fg;
      return lastQ - pen;
    }

    // ---------------------------------------------------------------- 3. search
    let rng = null;
    const gauss = () => { let u = 0; while (u <= 1e-12) u = rng.next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng.next()); };
    // start: the facets with the smallest images make the bright centre, the rest are fanned out sideways
    const size = cells.map((c, i) => { const psi = 0.5 * (c.psiA + c.psiB); return { i, s: Math.hypot(fl * Math.sin(psi), 2 * fr) / rhoAt(c.f, psi) }; }).sort((a, b) => a.s - b.s);
    const fan = [0, -12, 12, -5, 5, -22, 22, -32, 32, -8, 8, -17, 17];
    const baseMap = map.slice(), baseUp = up.slice();   // the bulb's direct light alone
    let cur = 0;
    function start(n) {
    rng = new RF.rng.Rng(RF.rng.streamSeed(0x51f0 ^ (input.seed | 0), 7 + n));
    map.set(baseMap); up.set(baseUp); lmUsed = 0; lmLow = 0; cutW = 1.8;
    for (const row of rows) row.scale = 1;
    size.forEach((z, rank) => {
      const c = cells[z.i], t = rank / cells.length;
      if (t < 0.4) { c.h0 = -1 + 5 * halton(rank + 1, 2); c.sp = 2 + 8 * halton(rank + 1, 3); c.dv = t < 0.2 ? 0 : 0.4; }
      else { c.h0 = fan[rank % fan.length]; c.sp = 14 + 14 * halton(rank + 1, 3); c.dv = 0.2 + 1.2 * halton(rank + 1, 5); }
    });
    for (const c of cells) {
      c.hs = new Float64Array(NS); c.vs = new Float64Array(NS); c.v0 = undefined;
      c.v0 = evalFacet(c, c.h0, c.sp, c.dv); c.hs.set(tmpH); c.vs.set(tmpV);
      splat(c.hs, c.vs, c.w, 1); c.lm = lumens(c); lmUsed += c.lm[0]; lmLow += c.lm[1];
    }
    const SIGN = [[-7, 3.5, 30], [7, 3.5, 30], [-4, 1.7, 26], [3, 1.0, 12]];
    if (cells.length >= 20) SIGN.forEach(([h0, vt, sp], k) => {
      const c = cells[size[size.length - 1 - k].i];
      const flushed = evalFacet(c, h0, sp, 0), dv = clamp(flushed - vt, -10, 7), v0 = evalFacet(c, h0, sp, dv);
      splat(c.hs, c.vs, c.w, -1); lmUsed -= c.lm[0]; lmLow -= c.lm[1];
      c.h0 = h0; c.sp = sp; c.dv = dv; c.v0 = v0; c.hs.set(tmpH); c.vs.set(tmpV);
      splat(c.hs, c.vs, c.w, 1); c.lm = lumens(c); lmUsed += c.lm[0]; lmLow += c.lm[1];
    });
    cur = objective();
    }
    function search(rounds, cool) {
      const oldH = new Float64Array(NS), oldV = new Float64Array(NS);
      for (let round = 0; round < rounds; round++) {
        const T = cool(round / rounds);
        for (const c of cells) {
          let h0 = c.h0, sp = c.sp, dv = c.dv;
          const kind = rng.next();
          if (kind < 0.27) h0 += gauss() * 4 * T;
          else if (kind < 0.47) sp += gauss() * 8 * T;
          else if (kind < 0.67) dv += gauss() * 0.6 * T;
          else if (kind < 0.85) { h0 += gauss() * 2 * T; sp += gauss() * 5 * T; dv += gauss() * 0.3 * T; }
          else if (kind < 0.93) { h0 = -35 + 70 * rng.next(); sp = 40 * rng.next() * rng.next(); }
          else if (kind < 0.98) { h0 = -3 + 8 * rng.next(); sp = 12 * rng.next(); dv = rng.next() * 0.8; }
          else { dv = -5 * rng.next(); h0 = -10 + 20 * rng.next(); sp = 10 + 30 * rng.next(); }   // sign light above the cut-off
          // aim a facet straight at a minimum that is still short of its margin
          if (rng.next() < 0.12) {
            const short = rows.filter((r) => r.min !== undefined && r.m < 1.3);
            if (short.length) {
              const r = short[Math.floor(rng.next() * short.length)], at = r.at[Math.floor(rng.next() * r.at.length)];
              h0 = at[0] + gauss() * 3; sp = at[1] > 0.8 ? 15 + 30 * rng.next() : 30 * rng.next() * rng.next(); dv = c.v0 + c.dv - at[1] + gauss() * 1.0;
            }
          }
          h0 = clamp(h0, -42, 42); sp = clamp(sp, 0, 45); dv = clamp(dv, -10, 7);
          const v0 = evalFacet(c, h0, sp, dv);
          oldH.set(c.hs); oldV.set(c.vs);
          splat(c.hs, c.vs, c.w, -1); c.hs.set(tmpH); c.vs.set(tmpV); splat(c.hs, c.vs, c.w, 1);
          const lm = lumens(c), oU = lmUsed, oL = lmLow; lmUsed += lm[0] - c.lm[0]; lmLow += lm[1] - c.lm[1];
          const was = rows.map((r) => r.m), val = objective();
          if (val > cur + 1e-6) { cur = val; c.h0 = h0; c.sp = sp; c.dv = dv; c.v0 = v0; c.lm = lm; }
          else { splat(c.hs, c.vs, c.w, -1); c.hs.set(oldH); c.vs.set(oldV); splat(c.hs, c.vs, c.w, 1); lmUsed = oU; lmLow = oL; rows.forEach((r, k) => { r.m = was[k]; }); }
        }
        if (round % 25 === 24) {
          tools.progress(Math.min(0.99, (round + 1) / rounds));
          if (tools.preview) tools.preview(build(), { label: 'round ' + (round + 1) + '/' + rounds });
        }
      }
    }

    // ---------------------------------------------------------------- 4. build
    // one facet, its cell's corners put on its own surface; scale < 1 shrinks the whole facet toward the bulb (same angles)
    function facetOf(c, i, scale) {
      const P = V.madd(S, V.sub(c.P, S), scale);
      const Z = V.madd(P, RF.FarField.dirOf(c.h0, c.v0, conv), 25000);
      const vg = [-(c.sp * D2R) / (c.wy * scale), 0], curved = c.sp > 0.05;
      const q = curved ? Geo.facetQuadric2(P, S, Z, vg, [0, 1, 0]) : Geo.facetQuadric(P, S, Z, null);
      const corner = (psi, phi) => {
        const d = dirAt(psi, phi), want = rhoAt(c.f, psi) * scale;
        const roots = Geo.quadricRay(q.A, q.b, P, S, d).filter((t) => t > 0);
        const t = roots.length ? roots.reduce((m, x) => (Math.abs(x - want) < Math.abs(m - want) ? x : m), Infinity) : want;
        return V.madd(S, d, t);
      };
      const pts3 = [corner(c.psiA, c.phiA), corner(c.psiB, c.phiA), corner(c.psiB, c.phiB), corner(c.psiA, c.phiB)];
      const f = { type: 'facet', id: 'F' + i, group: 'A', P, S0: S.slice(), Z, flat: false, di: null, clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
      if (curved) { f.vg = vg; f.ax = [0, 1, 0]; }
      return f;
    }
    // does the facet, measured as the app measures it (the lifted rim of the clip), stay in the housing and off the bulb?
    function fits(f) {
      const C = Geo.compile([f]);
      for (const poly of Geo.outline(C, 0)) for (const p of poly) if (!Geo.envInside(env, p, -0.002) || V.dist(p, S) < keep + 0.25) return false;
      return true;
    }
    function build() {
      const out = [];
      cells.forEach((c, i) => {
        for (let scale = 1; scale > 0.6; scale -= 0.012) { const f = facetOf(c, i, scale); if (fits(f)) { out.push(f); return; } }
      });
      return out;
    }

    const rounds = Math.round(Math.max(0, settings.iters | 0) * Math.min(1, 100 / cells.length));   // larger budgets: same total work
    const notes = [];
    // ---------------------------------------------------------------- 5. check against the real tracer, correct the model, search on
    const lamp = () => build().concat(hood.surfaces);
    let best = null;
    const loops = tools.trace && spec ? Math.max(0, settings.checks | 0) : 0;
    const restarts = loops ? Math.max(1, settings.restarts | 0) : 1;
    for (let n = 0; n < restarts; n++) {
    start(n);
    search(rounds, (x) => Math.max(0.12, 1.4 * (1 - x)));
    for (let k = 0; k <= loops; k++) {
      const surfaces = lamp();
      if (!loops) { best = { surfaces }; break; }
      const tr = tools.trace(surfaces, { rays: Math.max(1000, settings.checkRays | 0), spec: true });
      if (!tr || !tr.spec) { best = { surfaces }; break; }
      objective();
      let value = lastQ, fails = 0, unsure = 0;
      for (const r of tr.spec.rows) {
        const sup = /bench/.test(r.name), w = sup ? 0.5 : 1;
        if (r.verdict === 'fail') { fails++; value -= 0.22 * w; }
        else if (r.verdict === 'unsure') { unsure++; value -= 0.05 * w * (/Cut-off/.test(r.name) ? 2 : 1); }
      }
      notes.push('search ' + n + ' check ' + k + ': ' + fails + ' fail, ' + unsure + ' unsure, value ' + value.toFixed(3) + (fails ? ' | ' + tr.spec.rows.filter((r) => r.verdict === 'fail').map((r) => r.name).join(', ') : ''));
      if (!best || value > best.value) best = { surfaces, value };
      if (k === loops || (!fails && !unsure)) break;
      // where the tracer and the model disagree on a row, believe the tracer
      for (const row of rows) {
        const r = tr.spec.rows.find((q) => q.name === row.name); if (!r) continue;
        const mine = rowValue(row, r.isMin); if (!(mine > 1)) continue;
        const want = clamp(r.value / mine, 0.45, 1.6);
        row.scale = clamp(row.scale + 0.7 * (want - row.scale), 0.45, 1.6);
      }
      if (tr.spec.rows.some((r) => /Cut-off/.test(r.name) && r.verdict !== 'pass')) cutW *= 1.5;
      cur = objective();
      search(Math.ceil(rounds * 0.3), (x) => Math.max(0.12, 0.8 * (1 - x)));
    }
    }
    // ---------------------------------------------------------------- 6. light thrown 10U-25U by a second bounce
    // The model follows one reflection. Light that leaves one facet, clips a neighbour and ends up high in the sky is only
    // visible in a real trace, and counts against the 10U-90U row (125 cd): find the facet it last left and drop it.
    function highPatch(surfaces) {
      const scene = { source: input.source, envelope: env, target: input.target, sim: { res: 100, autoRes: false, bounces: 3, floor: 0.01, seed: input.seed | 0 } };
      const P = RF.Engine.prepare(scene, surfaces.concat(input.fixed || []));
      P.recordExit = true;
      const N = Math.max(1000, settings.checkRays | 0), ctx = RF.Engine.runSync(P, N, 0), x = ctx.ex;
      if (!x) return null;
      const scale = N / Math.max(1, RF.Engine.exitCoverage(ctx)), W = 60, H = 15, grid = new Float64Array(W * H), hits = [];
      for (let k = 0; k < x.n; k++) {
        const dx = x.d[3 * k], dy = x.d[3 * k + 1], dz = x.d[3 * k + 2], v = Math.asin(clamp(dz, -1, 1)) * R2D, h = Math.atan2(-dy, dx) * R2D;
        if (!(v >= 10 && v < 10 + H && h >= -30 && h < 30)) continue;
        const i = (h + 30) | 0, j = (v - 10) | 0; grid[j * W + i] += x.e[k] * scale; hits.push([k, i, j]);
      }
      let top = 0, ti = 0, tj = 0;
      for (let j = 0; j + 1 < H; j++) for (let i = 0; i + 1 < W; i++) {
        const m = j * W + i, cd = (grid[m] + grid[m + 1] + grid[m + W] + grid[m + W + 1]) / (4 * D2R * D2R * Math.cos((j + 11) * D2R));
        if (cd > top) { top = cd; ti = i; tj = j; }
      }
      const by = new Map();   // energy in that patch by the cell the ray last left
      for (const [k, i, j] of hits) {
        if (i < ti || i > ti + 1 || j < tj || j > tj + 1 || !x.b[k]) continue;
        const ox = x.o[3 * k] - S[0], oy = x.o[3 * k + 1] - S[1], oz = x.o[3 * k + 2] - S[2], r = Math.hypot(ox, oy, oz), psi = Math.acos(clamp(-ox / r, -1, 1));
        let phi = Math.atan2(oz, oy); if (phi < -Math.PI / 2) phi += 2 * Math.PI;
        const c = cells.findIndex((c) => phi >= c.phiA && phi < c.phiB && psi >= c.psiA && psi < c.psiB);
        if (c >= 0) by.set('F' + c, (by.get('F' + c) || 0) + x.e[k]);
      }
      let worst = null; for (const [id, e] of by) if (!worst || e > worst[1]) worst = [id, e];
      return { cd: top, worst: worst && worst[0] };
    }
    if (loops && RF.Engine.runSync && RF.Engine.exitCoverage) for (let k = 0; k < 4; k++) {
      const q = highPatch(best.surfaces);
      if (!q) break;
      notes.push('brightest 10U-25U patch ' + Math.round(q.cd) + ' cd' + (q.cd > 118 && q.worst ? ', dropping ' + q.worst : ''));
      if (!(q.cd > 118 && q.worst)) break;
      best.surfaces = best.surfaces.filter((f) => f.id !== q.worst);
    }
    if (tools.debug) tools.debug({ shoot, NS, map, H0, DH, NH, V0, DV, NV, omegaCell, cells, rows: rows.map((r) => ({ name: r.name, m: margin(r), vals: r.reads[0].slice(0, 3).map(read) })) });
    notes.unshift('facets ' + cells.length);
    return { surfaces: best.surfaces, notes };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
