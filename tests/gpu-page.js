/* gpu-page.js — the in-page half of tests/gpu.js: the same scenes traced by the CPU engine and by RF.GpuTrace, compared
 * ray by ray where the context records it (first surface per ray, hits) and in total everywhere else.  Loaded into a page
 * that has the app's engine files + js/gpu-trace.js (tests/gpu.js injects them).  window.GpuCompare.run(name) → report. */
(function () {
  'use strict';
  const RF = window.RF, E = RF.Engine;
  const sum = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; };
  const l1 = (a, b) => { let d = 0, s = 0; for (let i = 0; i < a.length; i++) { d += Math.abs(a[i] - b[i]); s += Math.abs(a[i]); } return s > 0 ? d / s : d; };

  // ---- scenes
  function modeA() { const st = RF.Controller.createStore(RF.State.testScene()); RF.Controller.regenerateA(st); return { sc: st.scene, surfaces: RF.State.allSurfaces(st.scene) }; }
  function withSource(fn) { const s = modeA(); fn(s.sc.source, s.sc); return s; }
  function lens() {           // facets + an exact-Fresnel glass slab in front + an absorbing shield + a paraboloid dish (ring clip)
    const s = modeA(); s.sc.sim.bounces = 8;
    const T = s.sc.target, x0 = Math.min(60, T.distance * 0.2);
    s.surfaces = s.surfaces.concat([
      { type: 'plane', id: 'g1', P: [x0, 0, 0], n: [-1, 0, 0], clip: { kind: 'rect', hx: 60, hy: 60 }, optics: { interaction: 'refract', ior: 1.5, fresnel: 'exact' } },
      { type: 'plane', id: 'g2', P: [x0 + 6, 0, 0], n: [1, 0, 0], clip: { kind: 'rect', hx: 60, hy: 60 }, optics: { interaction: 'refract', ior: 1.5 } },
      { type: 'plane', id: 'sh', P: [x0 - 5, 0, 18], n: [-1, 0, 0], clip: { kind: 'disc', r: 6 }, optics: { interaction: 'absorb' } },
      { type: 'rev', id: 'dish', O: [0, 0, 0], W: [-1, 0, 0], seg: { kind: 'conic', zv: -12, R: 24, k: -1, r0: 40, r1: 55 }, front: -1, optics: { interaction: 'reflect', reflectivity: 0.85 } },
    ]);
    return s;
  }
  function spec(fix, preset) {
    const sc = RF.State.defaultScene(); sc.mode = 'D';
    RF.Spec.applyPreset(sc.modeD, preset || 'ece-r112-b'); RF.Spec.applyFixture(sc, fix || 'box');
    for (const g of ['A', 'B', 'C']) sc.groups[g].enabled = g === 'A';
    RF.SourcePresets.apply(sc.source, 'generic');
    sc.target.distance = 25000; sc.target.size = Math.round(RF.Spec.fitTargetSize(sc)); sc.modeA.paint = RF.Spec.seedPaint(sc);
    return sc;
  }
  async function specSolved(fix, preset, id, set) {
    const sc = spec(fix, preset); sc.solve = { id: id || 'auto' }; sc.solverSettings = { [sc.solve.id]: set || {} };
    const r = await RF.Solvers.runAsync(sc); return { sc, surfaces: r.output.surfaces, problem: problemOf(sc) };
  }
  function problemOf(sc) { const input = RF.Solvers.inputOf(sc); return Object.assign(RF.U.deepCopy({ source: sc.source, envelope: sc.envelope, sim: sc.sim, modeD: sc.modeD, mode: 'D' }), { target: input.target, modeA: { paint: input.paint.cells } }); }

  // ---- one trace both ways
  async function both(sc, surfaces, N, opt) {
    opt = opt || {};
    const mk = () => { const P = E.prepare(sc, surfaces); P.recordHits = opt.hits !== false; if (opt.ff) { P.ffStreams = opt.ff; P.guideLearn = true; } return P; };
    const Pc = mk(), t0 = performance.now(), c = E.newCtx(Pc, N, opt.paths || 0); E.traceRange(c, 0, N); c.next = N; c.done = true; const cpuMs = performance.now() - t0;
    const Pg = mk(), g = E.newCtx(Pg, N, opt.paths || 0);
    await RF.GpuTrace.traceRange(g, 0, Math.min(N, 4096));                 // warm-up (pipeline, buffers) excluded from the timing
    const g2 = E.newCtx(mk(), N, opt.paths || 0), t1 = performance.now(); await RF.GpuTrace.traceRange(g2, 0, N); g2.next = N; g2.done = true; const gpuMs = performance.now() - t1;
    return { c, g: g2, cpuMs, gpuMs };
  }
  function compare(c, g) {
    const em = c.E.emitted, led = {};
    let worst = 0, worstK = '';
    for (const k of Object.keys(c.E)) { const d = Math.abs(g.E[k] - c.E[k]) / em; led[k] = d; if (d > worst) { worst = d; worstK = k; } }
    const out = { rays: c.N, ledgerWorst: worst, ledgerWorstKey: worstK, ledger: led,
      conservationCpu: E.stats(c).conservationError, conservationGpu: E.stats(g).conservationError,
      grid: l1(E.gridTotal(c), E.gridTotal(g)), surfIn: l1(c.surfIn, g.surfIn), out1K: l1(c.occ.out1K, g.occ.out1K), blockedK: l1(c.occ.blockedK, g.occ.blockedK) };
    if (c.rayK && g.rayK) { let diff = 0; for (let i = 0; i < c.N; i++) if (c.rayK[i] !== g.rayK[i]) diff++; out.rayKDiff = diff / c.N; out.hits = [c.nHits, g.nHits]; }
    if (c.hits && g.hits && c.nHits && g.nHits) {           // the same rays land: compare hit positions of rays both recorded (ray-indexed)
      const at = new Map(); for (let h = 0; h < c.nHits; h++) at.set(c.hitI[h], h);
      let n = 0, dE = 0, same = 0; const ds = [];
      for (let h = 0; h < g.nHits; h++) { const k = at.get(g.hitI[h]); if (k === undefined) continue; n++; const d = Math.hypot(g.hits[3 * h] - c.hits[3 * k], g.hits[3 * h + 1] - c.hits[3 * k + 1]); ds.push(d); if (d < 1e-2) same++; dE += Math.abs(g.hits[3 * h + 2] - c.hits[3 * k + 2]) / c.hits[3 * k + 2]; }
      ds.sort((a, b) => a - b); const cell = 2 * c.P.T.half / c.P.res, q = (p) => ds[Math.min(ds.length - 1, Math.floor(p * ds.length))] || 0;
      out.hitsMatched = n / Math.max(c.nHits, g.nHits); out.hitsSamePlace = same / Math.max(1, n); out.hitEnergyRel = dE / Math.max(1, n);
      out.hitShift = { cellMm: cell, p50: q(0.5), p99: q(0.99), p999: q(0.999), overCell: ds.filter((d) => d > cell).length / Math.max(1, n), distanceMm: c.P.T.C[0] };
    }
    if (c.ff) out.ff = c.ff.map((S, s) => ({ E: l1(S.E, g.ff[s].E), E2: l1(S.E2, g.ff[s].E2), lm: Math.abs(g.ff[s].lm - S.lm) / Math.max(1e-30, S.lm), rays: [S.rays, g.ff[s].rays] }));
    if (c.gl) out.gl = { Hn: l1(c.gl.Hn, g.gl.Hn), H: l1(c.gl.H, g.gl.H) };
    return out;
  }

  // the rays themselves: every source kind, GPU-sampled direction vs the CPU's (P.gpuEmitDump), in radians
  async function emission() {
    const st = RF.Controller.createStore(RF.State.testScene()); RF.Controller.regenerateA(st); const sc = st.scene, out = {};
    const kinds = { lambRect: { kind: 'planar', shape: 'rect', w: 2, h: 2, dist: 'lambertian' }, gaussDisc: { kind: 'planar', shape: 'disc', radius: 1.2, dist: 'gaussian', sigma: 40 },
      cone: { kind: 'planar', shape: 'rect', w: 2, h: 2, dist: 'cone', halfAngle: 70 }, point: { kind: 'point', dist: 'isotropic' }, ballGlow: { kind: 'volume', shape: 'sphere', radius: 1, dist: 'isotropic', emission: 'volume' },
      coil: { kind: 'volume', shape: 'cylinder', radius: 0.6, length: 4.5, dist: 'isotropic', emission: 'surface' }, ballSkin: { kind: 'volume', shape: 'sphere', radius: 1, dist: 'isotropic', emission: 'surface' }, dome: { kind: 'planar', shape: 'rect', w: 2, h: 2, dist: 'lambertian', dome: { r: 2.5, n: 1.41, z: 0 } } };
    for (const id of ['d2s', 'd2s-transverse', 'd2r']) { const src = RF.U.deepCopy(sc.source); RF.SourcePresets.apply(src, id); kinds['hid-' + id] = src; const glass = RF.U.deepCopy(src); glass.arc.tube = true; kinds['hid-' + id + '-quartz'] = glass; }
    for (const [name, src] of Object.entries(kinds)) {
      const s2 = Object.assign({}, sc, { source: Object.assign(RF.U.deepCopy(sc.source), { dome: null, emission: undefined }, src) }), N = 50000;
      const P = E.prepare(s2, RF.State.allSurfaces(s2)); P.gpuEmitDump = true; const g = E.newCtx(P, N, 0); await RF.GpuTrace.traceRange(g, 0, N);
      const F = g.emitDump, o = new Float64Array(3), d = new Float64Array(3), e = [], origins = [], raw = [];
      for (let i = 0; i < N; i++) { E.rayAt(P, i, o, d); const de = Math.hypot(F[6 * i] - d[0], F[6 * i + 1] - d[1], F[6 * i + 2] - d[2]), oe = Math.hypot(F[6 * i + 3] - o[0], F[6 * i + 4] - o[1], F[6 * i + 5] - o[2]); e.push(de); origins.push(oe); if (i < 5 || (raw.length < 10 && (de > 1e-4 || oe > 1e-3))) raw.push({ i, cpu: [...o, ...d], gpu: [F[6*i+3], F[6*i+4], F[6*i+5], F[6*i], F[6*i+1], F[6*i+2]] }); }
      e.sort((a, b) => a - b); origins.sort((a, b) => a - b); out[name] = { p50: e[N >> 1], p999: e[Math.floor(0.999 * N)], worst: e[N - 1], over: e.filter((x) => x > 1e-4).length / N, originP999: origins[Math.floor(.999 * N)], originWorst: origins[N - 1], originOver: origins.filter((x) => x > 1e-3).length / N, raw: name.startsWith('hid-') ? raw : undefined };
    }
    return out;
  }

  const CASES = {
    emission,
    async hidArc() { const s = lens(); RF.SourcePresets.apply(s.sc.source, 'd2r-transverse'); s.sc.source.arc.tube = true; const r = await both(s.sc, s.surfaces, 300000); return Object.assign(compare(r.c, r.g), { cpuMs: r.cpuMs, gpuMs: r.gpuMs }); },
    async modeA() { const s = modeA(); const r = await both(s.sc, s.surfaces, 400000, { paths: 240 }); return Object.assign(compare(r.c, r.g), { cpuMs: r.cpuMs, gpuMs: r.gpuMs, paths: [r.c.paths.length, r.g.paths.length] }); },
    async domeLed() { const s = withSource((src) => Object.assign(src, { kind: 'planar', shape: 'rect', w: 2, h: 2, dist: 'lambertian', dome: { r: 2.5, n: 1.41, z: 0 } })); const r = await both(s.sc, s.surfaces, 300000); return Object.assign(compare(r.c, r.g), { cpuMs: r.cpuMs, gpuMs: r.gpuMs }); },
    async gaussianDisc() { const s = withSource((src) => Object.assign(src, { kind: 'planar', shape: 'disc', radius: 1.2, dist: 'gaussian', sigma: 40, dome: null })); const r = await both(s.sc, s.surfaces, 300000); return Object.assign(compare(r.c, r.g), { cpuMs: r.cpuMs, gpuMs: r.gpuMs }); },
    async filamentHB3() { const s = withSource((src) => RF.SourcePresets.apply(src, 'hb3')); const r = await both(s.sc, s.surfaces, 300000); return Object.assign(compare(r.c, r.g), { cpuMs: r.cpuMs, gpuMs: r.gpuMs, source: s.sc.source.kind + '/' + s.sc.source.shape + '/' + (s.sc.source.emission || '') }); },
    async multiEmitter() { const s = modeA(); s.sc.emitters = [Object.assign(RF.U.deepCopy(s.sc.source), { id: 'e2', enabled: true, pos: [0, 4, 0], power: s.sc.source.power * 0.5 })]; const r = await both(s.sc, s.surfaces, 300000); return Object.assign(compare(r.c, r.g), { cpuMs: r.cpuMs, gpuMs: r.gpuMs }); },
    async lensShieldDish() { const s = lens(); const r = await both(s.sc, s.surfaces, 300000); return Object.assign(compare(r.c, r.g), { cpuMs: r.cpuMs, gpuMs: r.gpuMs }); },
    // A deep ellipsoid bowl (cut to 0.999 of its widest point, so its far sheet sits inside the quad depth slab): the GPU
    // tracing it as two half-disc quads must match the CPU tracing it as one rev conic.  Without the near-sheet test the
    // quads also reflect off the undrawn far sheet (+14 % hits from the source).  Per-ray surface ids differ by design
    // (one rev vs two quads), so only the ledger and the grid are compared.
    // sim.media (projector v1.1): lens elements (closed), a same-glass union, a different-glass overlap, a glass tunnel (lone face)
    async media() {
      const s = modeA(); s.sc.sim.bounces = 12; s.sc.sim.media = true;
      const T = s.sc.target, x0 = Math.min(60, T.distance * 0.2);
      const L = (id, O, z1, extra) => Object.assign({ type: 'lens', id, O, W: [1, 0, 0], r: 25, front: { z: 0 }, back: { z: z1 }, ior: 1.5 }, extra || {});
      const X = RF.Solvers.expandLenses([
        L('pc', [x0, 0, 0], 8, { back: { z: 8, R: -60 } }),
        L('u1', [x0, 0, 55], 8), L('u2', [x0 + 4, 0, 55], 8),
        L('d1', [x0, 55, 0], 8), L('d2', [x0 + 4, 55, 0], 8, { ior: 1.7 }),
        L('tun', [x0, -55, 0], 8),
        { type: 'solid', id: 'tirc', O: [x0, -55, 55], W: [1, 0, 0], ior: 1.5, profile: [[0, 4], [3, 4], [3, 1], [6, 1], [20, 22], [0, 22]], edges: [null, null, { optics: { interaction: 'absorb' } }] },
        { type: 'solid', id: 'domec', O: [x0, 55, 55], W: [1, 0, 0], ior: 1.5, profile: [[0, 0], [10, 0], [10, 4], [0, 10]], edges: [null, null, { kind: 'arc' }] },
      ]);
      const surfaces = s.surfaces.concat(X.surfaces.filter((q) => q.id !== 'tun/back' && q.id !== 'tun/edge'));
      const r = await both(s.sc, surfaces, 300000);
      const out = Object.assign(compare(r.c, r.g), { cpuMs: r.cpuMs, gpuMs: r.gpuMs, source: 'media buckets CPU ' + ['mediumMismatch', 'trappedInGlass'].map((k) => (100 * r.c.E[k] / r.c.E.emitted).toFixed(3) + ' %').join(' / ') + ', GPU ' + ['mediumMismatch', 'trappedInGlass'].map((k) => (100 * r.g.E[k] / r.g.E.emitted).toFixed(3) + ' %').join(' / ') });
      out.mediaCpu = [r.c.E.mediumMismatch / r.c.E.emitted, r.c.E.trappedInGlass / r.c.E.emitted];
      return out;
    },
    // Small slightly tilted tiles (3 mm wide, 70 mm out: the tinted slide of a projector lamp): the depth slab of a tile is nanometres, below f32 there,
    // so the GPU used to let up to half their light through untouched.
    async smallTiles() {
      const s = modeA(), T = s.sc.target, x0 = Math.min(70, T.distance * 0.2), w = 3; s.sc.sim.bounces = 8;
      for (let i = -8; i < 8; i++) for (let j = -8; j < 8; j++) { const a = 0.004 * i, c = Math.cos(a), q = Math.sin(a), P = [x0, (i + 0.5) * w, (j + 0.5) * w], n = [-c, -q, 0], e = [-q, c, 0], h = w / 2;
        const at = (u, v) => [P[0] + u * h * e[0], P[1] + u * h * e[1], P[2] + v * h];
        s.surfaces.push({ type: 'plane', id: 'tile' + i + '_' + j, P, n, clip: { kind: 'poly', pts3: [at(-1, 1), at(1, 1), at(1, -1), at(-1, -1)] }, optics: { interaction: 'refract', ior: 1, iorFront: 1, reflectivity: 0, fresnelT: 0.05, twoSided: false } }); }
      const r = await both(s.sc, s.surfaces, 300000); return Object.assign(compare(r.c, r.g), { cpuMs: r.cpuMs, gpuMs: r.gpuMs });
    },
    // 12-27: small ABSORBING flat tiles away from the origin (a perforated shield): with a slab of only rad * 1e-6 the GPU's f32
    // local z threw away a share of their real hits and the light went through (MiniMax / Opus projector seats, up to 10,000x
    // off above the cut-off). Checkerboard of 1.5 mm tiles 30 mm out, off-axis like a real shield; the CPU absorbs what it hits.
    async smallAbsorbers() {
      // a tilted plane (no axis-aligned shortcuts that a fused multiply-add rounds exactly), 1.5 mm tiles on a 24 x 24 checkerboard
      const s = modeA(), w = 1.5, h = w / 2; s.sc.sim.bounces = 8;
      const nn = Math.hypot(1, 0.13, 0.07), n = [-1 / nn, 0.13 / nn, 0.07 / nn], e = (() => { const a = [n[1], -n[0], 0], l = Math.hypot(a[0], a[1]); return [a[0] / l, a[1] / l, 0]; })();
      const f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]], C = [31.3, 5.7, -2.3];
      const at = (u, v) => [C[0] + u * e[0] + v * f[0], C[1] + u * e[1] + v * f[1], C[2] + u * e[2] + v * f[2]];
      for (let i = -12; i < 12; i++) for (let j = -12; j < 12; j++) { if ((i + j) & 1) continue; const u = (i + 0.5) * w, v = (j + 0.5) * w;
        s.surfaces.push({ type: 'plane', id: 'abs' + i + '_' + j, P: at(u, v), n, clip: { kind: 'poly', pts3: [at(u - h, v + h), at(u + h, v + h), at(u + h, v - h), at(u - h, v - h)] }, optics: { interaction: 'absorb' } }); }
      const r = await both(s.sc, s.surfaces, 300000); return Object.assign(compare(r.c, r.g), { cpuMs: r.cpuMs, gpuMs: r.gpuMs });
    },
    // the real lamp that showed the leak (tests/gpu-fixtures/tiled-shield.json): before the slab floor the GPU absorbed 3 points less
    async tiledShield() {
      const j = await (await fetch('tests/gpu-fixtures/tiled-shield.json')).json(), sc = RF.State.deserialize(j.scene);
      const r = await both(sc, RF.State.allSurfaces(sc), 300000); return Object.assign(compare(r.c, r.g), { cpuMs: r.cpuMs, gpuMs: r.gpuMs, source: 'MiniMax 3.1 Flash projector, 118 shield panels' });
    },
    async quadDeep() {
      const s = modeA(); s.sc.sim.bounces = 8;
      const zv = -15, R = 25.90909090909091, k = -0.5289256198347108, r1 = 0.999 * R / Math.sqrt(1 + k), optics = { interaction: 'reflect', reflectivity: 0.9 };
      const half = (top) => { const z = RF.Geo.conicSag(R, k, r1), pts = []; for (let i = 0; i <= 128; i++) { const a = (top ? 0 : Math.PI) + Math.PI * i / 128; pts.push([zv + z, r1 * Math.cos(a), r1 * Math.sin(a)]); }
        return { type: 'quad', id: top ? 'top' : 'bot', P: [zv, 0, 0], n: [1, 0, 0], ref: [0, 1, 0], quadric: { A: [1, 1, 1 + k, 0, 0, 0], b: [0, 0, -2 * R] }, clip: { kind: 'poly', pts3: pts }, front: 1, optics }; };
      const rev = [{ type: 'rev', id: 'refl', O: [0, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], seg: { kind: 'conic', zv, R, k, r0: 0.001, r1 }, front: -1, optics }];
      const N = 300000, mk = (surfs) => { const P = E.prepare(s.sc, surfs); P.recordHits = false; return P; };
      const t0 = performance.now(), c = E.newCtx(mk(rev), N, 0); E.traceRange(c, 0, N); c.next = N; c.done = true; const cpuMs = performance.now() - t0;
      await RF.GpuTrace.traceRange(E.newCtx(mk([half(true), half(false)]), N, 0), 0, 4096);
      const g = E.newCtx(mk([half(true), half(false)]), N, 0), t1 = performance.now(); await RF.GpuTrace.traceRange(g, 0, N); g.next = N; g.done = true; const gpuMs = performance.now() - t1;
      c.rayK = g.rayK = null;
      return Object.assign(compare(c, g), { cpuMs, gpuMs, source: 'CPU rev bowl vs GPU quad halves' });
    },
    // Spec mode: a solved design, the judge's own far-field streams + guided rounds, compared through RF.Solvers.trace vs traceAsync
    async specBox() {
      const s = await specSolved('box', 'ece-r112-b', 'auto');
      const o = { rays: 2e6, spec: true, road: true, ideal: true }, t0 = performance.now(), a = RF.Solvers.trace(s.problem, s.surfaces, o), cpuMs = performance.now() - t0;
      await RF.Solvers.traceAsync(s.problem, s.surfaces, { rays: 50000, spec: true, gpu: true });   // warm-up
      const t1 = performance.now(), b = await RF.Solvers.traceAsync(s.problem, s.surfaces, Object.assign({ gpu: true }, o)), gpuMs = performance.now() - t1;
      // guided rounds build their guide from the trace so far, and the guide weights dim cells by 1 / I: the few rays f32 moves across a
      // bin edge shift it by ~1 %, so later rounds are a different (equally valid) sample.  Compare as two independent estimates: Δ / (σ√2)
      const rows = a.spec.rows.map((r, i) => { const q = b.spec.rows[i]; return { name: r.name, cpu: r.value, gpu: q.value, sd: r.sd, z: r.sd > 0 ? (q.value - r.value) / (r.sd * Math.SQRT2) : 0, vc: r.verdict, vg: q.verdict }; });
      const zs = rows.map((r) => Math.abs(r.z)).filter(isFinite);
      // unguided at the CPU's aim: the same rays both ways, so the rows must agree far inside the noise
      const u = { rays: 1e6, spec: true, guided: false, frozen: a.spec.frozen }, uc = RF.Solvers.trace(s.problem, s.surfaces, u), ug = await RF.Solvers.traceAsync(s.problem, s.surfaces, Object.assign({ gpu: true }, u));
      // cut-off rows apart (12-27): the 'hump' aim is the mean of 64 bootstrap edges, and f32 moves a few copies across a half-height crossing, so these read a few
      // tenths of sigma apart on the same rays; every other row must still agree far inside noise
      const isCutRow = (r) => /Cut-off/.test(r.name || '');
      const zf = uc.spec.rows.map((r, i) => (!isCutRow(r) && r.sd > 0 ? Math.abs((ug.spec.rows[i].value - r.value) / r.sd) : 0)).filter(isFinite);
      const zfCut = uc.spec.rows.map((r, i) => (isCutRow(r) && r.sd > 0 ? Math.abs((ug.spec.rows[i].value - r.value) / r.sd) : 0)).filter(isFinite);
      return { cpuMs, gpuMs, usedGpu: b.gpu && ug.gpu, surfaces: s.surfaces.length, verdict: [a.spec.verdict, b.spec.verdict], n: [a.spec.n, b.spec.n], aim: [a.spec.aim, b.spec.aim], lmWindow: [a.spec.lmWindow, b.spec.lmWindow],
        road: [a.road, b.road].map((r) => r && { right: r.right, left: r.left, glareMax: r.glareMax }), verdictFlips: rows.filter((r) => r.vc !== r.vg).map((r) => r.name + ' ' + r.vc + '→' + r.vg),
        zMax: Math.max(0, ...zs), zMean: zs.reduce((x, y) => x + y, 0) / Math.max(1, zs.length),
        zFrozenMax: Math.max(0, ...zf), zFrozenCutMax: Math.max(0, ...zfCut), zFrozenMean: zf.reduce((x, y) => x + y, 0) / Math.max(1, zf.length), frozenFlips: uc.spec.rows.filter((r, i) => r.verdict !== ug.spec.rows[i].verdict).map((r) => r.name), rows };
    },
    // throughput only: plain spec trace at the same ray count, CPU vs GPU
    async speed() {
      const s = await specSolved('box', 'ece-r112-b', 'auto'), out = [];
      for (const N of [250000, 1000000, 2000000]) {
        const t0 = performance.now(); RF.Solvers.trace(s.problem, s.surfaces, { rays: N, spec: true, guided: false }); const cpu = performance.now() - t0;
        await RF.Solvers.traceAsync(s.problem, s.surfaces, { rays: 20000, spec: true, guided: false, gpu: true });
        const t1 = performance.now(); await RF.Solvers.traceAsync(s.problem, s.surfaces, { rays: N, spec: true, guided: false, gpu: true }); const gpu = performance.now() - t1;
        out.push({ N, cpuMs: cpu, gpuMs: gpu, cpuMraysPerS: N / cpu / 1e3, gpuMraysPerS: N / gpu / 1e3 });
      }
      return { surfaces: s.surfaces.length, out };
    },
    // the same GPU trace twice: integer sums make it order-independent, so bit-identical
    async deterministic() { const s = modeA(); const mk = () => { const P = E.prepare(s.sc, s.surfaces); P.recordHits = true; return E.newCtx(P, 200000, 0); };
      const a = mk(), b = mk(); await RF.GpuTrace.traceRange(a, 0, 200000); await RF.GpuTrace.traceRange(b, 0, 100000); await RF.GpuTrace.traceRange(b, 100000, 200000);
      const ga = E.gridTotal(a), gb = E.gridTotal(b); let same = true; for (let i = 0; i < ga.length; i++) if (Math.abs(ga[i] - gb[i]) > 1e-12 * Math.abs(ga[i])) { same = false; break; }
      let rk = true; for (let i = 0; i < 200000; i++) if (a.rayK[i] !== b.rayK[i]) { rk = false; break; }
      return { oneShotVsChunked: same, rayK: rk, emitted: [a.E.emitted, b.E.emitted] }; },
  };
  window.GpuCompare = { CASES, run: async (name) => CASES[name](), init: () => { RF.GpuTrace.enable(true); return RF.GpuTrace.init(); }, info: () => ({ ready: RF.GpuTrace.ready(), info: RF.GpuTrace.info(), error: RF.GpuTrace.error() }) };
})();
