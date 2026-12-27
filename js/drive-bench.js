// BEN: the drive benchmark (a "timedemo"). Same scenes, same settings changes, same order, one results file at the end, so a phone run
// and a Mac run (or two builds) can be compared row by row. Anya 11-28: forest (foliage), city (traffic headlamps, models), mountain
// (haze, oncoming scatter beams). Scene and spot come from the saves in samples/bench/; every quality setting comes from PROFILE, so a
// file from next month compares with one from today even after defaults or the saves' own settings drift.
// Per scene: load the save + PROFILE, settle, baseline = real played frames + the GST2 stage breakdown + a screenshot, then each variant
// (real frames only). At the end the first scene's baseline runs again: drift = last / first shows heat throttling.
// The user's own state (every option, the pose) is saved first and loaded back afterwards. Results wait in RF.DriveBench.last until the
// "save benchmark" button shares or downloads them (sharing needs a fresh tap: iOS drops the permission during an 85 s run).
(function () {
  const RF = (window.RF = window.RF || {});
  const BENCH_VERSION = 11, DIR = 'samples/bench/';
  // v11 (11-30): timedemo mode (run({ timedemo: true }), the Timedemo button). Anya: shuffled traffic and phone throttling make timings jumpy.
  // The real-frame runs drove by the wall clock, so a 30 fps device and a 60 fps one simulated different traffic and drew different frames.
  // Timedemo: every frame advances the drive by TIMEDEMO.fixedDt (the Quake "timedemo" idea), from the reset start pose and traffic, at
  // TIMEDEMO.speed, so the frame sequence is the same on every device and run; caches and TAA see the same history. Each row's track =
  // a hash of the end pose + traffic state: equal hashes = the same frames. Plain run() is unchanged (v10 rows still compare).
  // v10 (11-29, merge): + the trees-road v4 forest steps (all tree cards, object lighting skipped) and the soak test; treeNear 128 pinned in the profile.
  // v9 (11-28, halo-perf): baselines you can trust and a startup record. (1) A warm-up: the first scene is loaded and played once, unrecorded, before
  // the run (the old phone's first baseline ran 30-50 % slow: forest 113.5 -> 77.0 ms at the end, v8). (2) Each scene ends with 'baseline end';
  // bench-read takes deltas against the mean of the two baselines and prints how far they drifted apart. (3) out.startup.open: the page's first
  // Drive open/load timeline (drive-anim.js TL.first: when it began, marks to the first GPU frame) and the page's own load timing.
  // v8 (11-28, halo-perf, for the TAA plan): what the halo quality levers cost on city and mountain. Bins and cells change the look; the TAA
  // session measures the error, this measures the time. Crossing refine is forced off while cone equiangular is on (the profile), so it is
  // measured only as a pair with CE off: 'CE off' = the ladder with refine 32 (and the jitter), 'CE off, refine 0' isolates the refine.
  // v7 (11-28, halo-perf): settle waits (SW) replace the fixed sleeps; every row records a hash of the full option set and each scene the set
  // itself (OH), so two runs can be checked for a setting that differed; index.html?bench (BL) writes forest + PROFILE as the saved drive settings at page load.
  // v6 (11-28): merge of v4 (switch costs, driving steps; halo-perf) and v5 (far stagger steps; halo-temporal).
  // Anya 11-28: her medium look with supersampling off ("should run in the teens on the old phone"), plus haze (the mountain save's
  // 3000 m) in every scene: in clear air the oncoming scatter has nothing to light, so forest and city would not exercise the halo.
  const PROFILE = {
    samples: '1', treeNear: 128, gpuRenderer: true, debugTimings: true, gpuStages: true, sceneDetails: false, dynamicResolution: false, qualityGovernor: 'off', distanceLod: 'off',
    simCeiling: 'high', res: 640, fov: 60, cabinView: false, playing: false,
    trafficBeams: true, surfaceSheen: true, lampPitch: true, trafficLogic: true, trafficSubTick: 'on', trafficRange: 400, trafficLightRange: '400', trafficNearest: '8',
    trafficHalo: 16, haloCars: 8, haloRange: 400, lampCone: 'auto', lampConeGain: 0.5, lampClass: 'IV', lampRoad: 'table', haloBins: 16, haloDiv: 2.8,
    crestOcclusion: 'off', haloJitter: 'jittered', haloJitterAmount: 0.25, haloBlur: 'light',
    haloDepthBlur: 'off', haloLampWin: 'off', haloCrossingRefine: 32, haloRefineNeighbour: 'on', haloMoment: 'on', haloAutoRange: '4-8', haloNearSub: 1,
    haloConePass: '2', haloConeAngle: 30, haloConeEqui: 'on', haloWidthStep: 'off', haloFarStagger: 'off', haloFarFrom: 45,   // v4: FS options pinned off in the baseline (steps turn them on)
    trafficShadows: 'all', shadowRes: '512x512', trafficShadowRoad: 'on', trafficShadowObjects: 'on', trafficShadowSoft: '2x2',
    visibility: 3000, scatter: 0, scatterCull: 'fast', glare: 'dry-low', expMode: 'adapt', ev: 1, wet: false, wetSheen: false, wetness: 0, wetVeil: false, wetBounce: false, wetBouncePlane: false, wetModel: 'ggx',
  };
  // wet road (Anya 11-28: "wet road with the streaks and even bounce beam"): its own step, so one heavy row doesn't slow every baseline
  // wetVeil stays off: with wetBouncePlane on a tiles road it crashes the GPU renderer (drive.js glareSources calls A.surface, which tiles
  // roads don't have; found by this benchmark 11-28, not fixed here).
  // BL (claude 11-28): index.html?bench makes the saved drive settings forest + PROFILE (every other option at its default) before spec-ui.js reads
  // them (it loads after this file), so the startup compiles in out.startup are measured from the same state every time. Overwrites flux/driveView
  // (Anya 11-28: OK). A synchronous request, once, at page load. out.startup.clean says whether this page load did it.
  let CLEAN = false;
  const WET = { wetness: 0.6, wet: true, wetSheen: true, wetModel: 'ggx', wetBounce: true, wetBouncePlane: true };
  // v4 (11-28, halo-temporal FS): far lamp stagger 2 and 3 on city and mountain (the scenes with far cars); the profile pins it off. v5: + stagger 6 and 100 ms.
  if (/[?&]bench(=|&|$)/.test(location.search)) {
    try {
      const x = new XMLHttpRequest(); x.open('GET', DIR + 'forest.json', false); x.send();
      if (x.status !== 200) throw new Error(DIR + 'forest.json ' + x.status);
      localStorage.setItem('flux/driveView', RF.Options.serialize(Object.assign({}, RF.Options.defaults(), JSON.parse(x.responseText).options, PROFILE))); CLEAN = true;
    } catch (e) { console.warn('flux bench: ?bench could not write the saved drive settings: ' + (e && e.message || e)); }
  }
  const HALO_Q = [['bins 12', { haloBins: 12 }], ['bins 8', { haloBins: 8 }], ['cells 4', { haloDiv: 4 }], ['CE off (refine 32)', { haloConeEqui: 'off' }], ['CE off, refine 0', { haloConeEqui: 'off', haloCrossingRefine: 0 }]];
  const SCENES = [
    // v4 (11-28, trees-road): 'all tree cards' = every tree a far card (treeNear 0); 'object lighting skipped' = test switch (objLight, drive-three.js): objects stop after
    // the hit, so the picture is wrong but the time shows what their lighting costs. On the Mac the lighting was ~72 % of the object pass (NOTES-trees.md).
    { name: 'forest', file: 'forest.json', variants: [['trees off', { veg: false }], ['leafy off', { leafyFoliage: false }], ['density 1', { density: 1 }], ['all tree cards', { treeNear: 0 }], ['object lighting skipped', {}, { objLight: 'skip' }]] },
    { name: 'city', file: 'city.json', variants: [['headlamps off', { trafficBeams: false }], ['models off', { detailedModels: false }], ['far stagger 2', { haloFarStagger: '2' }], ['far stagger 3', { haloFarStagger: '3' }], ['far stagger 6', { haloFarStagger: '6' }], ['far stagger 100 ms', { haloFarStagger: 't100' }], ...HALO_Q, ['wet road', WET]] },
    // v3 (11-28): the mountain's lit road/terrain draw costs 2-4x the forest's on the phones but not on the Mac. Traffic shadows exist only on the pass; the last three
    // steps are test switches (globalThis.SL_PASS_TEST, drive-touge-three.js passShader), not settings: each drops one pass-only per-pixel cost.
    { name: 'mountain', file: 'mountain.json', variants: [['haze off', { visibility: null }], ['scatter beams off', { trafficHalo: 0 }], ['traffic shadows off', { trafficShadows: 'off' }],
      ['own-lamp shadows skipped', {}, { ownShadow: 'skip' }], ['lamp pitch math skipped', {}, { pitch: 'skip' }], ['ribbon real depth', {}, { depthZ: 'on' }], ['driving 50 km/h', { speed: 50 }], ['driving + ribbon cache', { speed: 50, ribbonCache: true }], ['far stagger 2', { haloFarStagger: '2' }], ['far stagger 3', { haloFarStagger: '3' }], ['far stagger 6', { haloFarStagger: '6' }], ['far stagger 100 ms', { haloFarStagger: 't100' }], ...HALO_Q, ['wet road', WET]] },
  ];
  // v4 (11-28): every settings step also records what the switch cost (switch / back: programs built, ms spent building them, the longest
  // gap between animation frames = the hitch you feel, and how long the setting call itself took), and the file records the compile totals
  // since the page loaded (startup: mostly the first drive frame) and whether the browser can compile in the background (parallel).
  // The mountain save is parked (speed 0; traffic moves), so its two driving steps set 50 km/h: plain, and with the ribbon cache (RC).
  const compiles = () => { const C = globalThis.SL_COMPILE, n = RF.SpecUI && RF.SpecUI.cpuStillRenders ? RF.SpecUI.cpuStillRenders() : null; return C ? { programs: C.programs, ms: C.ms, stills: n } : { programs: 0, ms: 0, stills: n }; };
  // SW (claude 11-28): wait for the switch to settle instead of sleeping a fixed time. The bench keeps the drive paused, so nothing draws unless
  // asked: draw one frame per animation frame (the browser paints in between) until 3 frames in a row built no new GPU program, at least 3
  // frames are drawn and the first-open air deferral (V.airHold, drive-anim.js airTick) is over; stop at the cap. settleMs = how long that took.
  async function watch(fn, cap) {
    const A = RF.DriveAnim._, V = A.V, c0 = compiles(); let last = performance.now(), gap = 0, on = true;
    const tick = (t) => { if (!on) return; gap = Math.max(gap, t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    const t0 = performance.now(); fn(); const call = performance.now() - t0;
    await A.prepared();   // shaders built in the background (drive-anim.js PREPARING): until then the old settings are on screen
    let frames = 0, quiet = 0, prev = compiles().programs, capped = false;
    for (;;) {
      await new Promise((r) => requestAnimationFrame(r));
      if (V.glFailed || !V.three) break;
      A.frame(); frames++;
      const p = compiles().programs; quiet = p === prev ? quiet + 1 : 0; prev = p;
      if (frames >= 3 && quiet >= 3 && !V.airHold) break;
      if (performance.now() - t0 > cap) { capped = true; break; }
    }
    on = false; gap = Math.max(gap, performance.now() - last); const c1 = compiles();
    return { programs: c1.programs - c0.programs, compileMs: r2(c1.ms - c0.ms), callMs: r2(call), maxGapMs: r2(gap), cpuStills: c1.stills === null ? null : c1.stills - c0.stills, settleMs: r2(performance.now() - t0), frames, capped };   // cpuStills: CPU driver's-eye stills drawn (spec-ui.js cpuStill)
  }
  // OH (claude 11-28): a short fingerprint of the full option set (FNV-1a over the keys in sorted order), so a row that ran with a different setting shows.
  const optHash = (o) => { const t = JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]])); let h = 0x811c9dc5; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, '0'); };

  const TIMEDEMO = { fixedDt: 1 / 30, speed: 50, real: 90, realWarm: 30 };   // TD: 120 frames = 4 s of drive, ~56 m at 50 km/h
  const FULL = { real: 48, realWarm: 12, stages: 40, stageWarm: 8, settleLoad: 6000, settleToggle: 4000, settleBack: 4000 }   // v7: caps, not sleeps (SW);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const r2 = (v) => (v === null || v === undefined ? v : Math.round(v * 100) / 100);

  async function fetchSave(file) { const r = await fetch(DIR + file, { cache: 'no-cache' }); if (!r.ok) throw new Error(DIR + file + ' ' + r.status); return r.json(); }
  // the canvas as a small JPEG, read in the same task as a render (WebGL keeps the buffer until it is composited)
  function shot(A, w = 480) {
    A.frame();
    const c = A.V.canvas, h = Math.round(w * c.height / c.width), o = document.createElement('canvas'); o.width = w; o.height = h;
    o.getContext('2d').drawImage(c, 0, 0, w, h); return o.toDataURL('image/jpeg', 0.7);
  }
  function stageMeans(ring) {
    if (!ring || !ring.length) return null;
    const names = []; for (const q of ring) for (const n of q.order) if (!names.includes(n)) names.push(n);
    return Object.fromEntries(names.map((n) => [n, r2(mean(ring.map((q) => q.ms[n] || 0)))]));
  }
  // cfg: { scenes, real, realWarm, stages, stageWarm, settleLoad, settleToggle, drift } (tests shorten it)
  async function run(cfg = {}) {
    const A = RF.DriveAnim && RF.DriveAnim._, V = A && A.V, ui = V && V.ui;
    if (!V || !V.three || !V.three.setProbe) return { error: 'Benchmark needs the GPU renderer running.' };
    if (V.benchRun && V.benchRun.running) return { error: 'A benchmark is already running.' };
    const c = Object.assign({}, FULL, cfg.timedemo ? { real: TIMEDEMO.real, realWarm: TIMEDEMO.realWarm, fixedDt: TIMEDEMO.fixedDt } : {}, cfg), scenes = c.scenes || SCENES, set = (k, v) => V.setOwn(k, v);
    const total = scenes.reduce((n, s) => n + 1 + s.variants.length + (c.endBaseline === false ? 0 : 1), 0) + (c.drift === false ? 0 : 1);
    const B = (V.benchRun = { running: true, step: 0, total, phase: 'starting', t0: performance.now() });
    const say = (phase) => { B.phase = phase; if (A.perfLabel) A.perfLabel(); };
    const mine = RF.DriveAnim.stateDump(ui), C0 = globalThis.SL_COMPILE, out = { kind: 'flux-bench', version: BENCH_VERSION, mode: c.timedemo ? 'timedemo' : 'real-time', timedemo: c.timedemo ? TIMEDEMO : null, started: new Date().toISOString(), url: location.href, profile: PROFILE, cfg: { real: c.real, stages: c.stages }, rows: [], shots: {}, effective: {}, view: { expanded: !!(ui.dvAnim && ui.dvAnim.popout) },
      startup: C0 ? { clean: CLEAN, programs: C0.programs, compileMs: r2(C0.ms), parallel: C0.parallel, biggest: C0.log.slice().sort((a, b) => b.ms - a.ms).slice(0, 5).map((q) => r2(q.ms)) } : null };
    if (out.startup) { const nav = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null; out.startup.open = RF.DriveAnim.timelineFirst ? RF.DriveAnim.timelineFirst() : null; out.startup.firstFrames = RF.DriveAnim.firstFrames ? RF.DriveAnim.firstFrames() : null; out.startup.page = nav ? { domContentLoaded: r2(nav.domContentLoadedEventEnd), load: r2(nav.loadEventEnd) } : null; }
    const load = async (sc) => {
      const d = await fetchSave(sc.file); d.options = Object.assign({}, d.options, PROFILE, c.timedemo ? { speed: TIMEDEMO.speed } : {});
      let msg; const sw = await watch(() => { msg = RF.DriveAnim.loadState(ui, d, (u, k, v) => set(k, v)); }, c.settleLoad); if (!/^Loaded/.test(msg)) throw new Error(sc.name + ': ' + msg);
      return { msg, sw };
    };
    const timed = async (sc, name, ch, stages) => {
      B.step++; say(sc.name + ' · ' + name);
      const ring = await A.timeFrame(stages ? c.stages + c.stageWarm : 0, stages ? c.stageWarm : 0, { real: c.real, realWarm: c.realWarm, fixedDt: c.fixedDt || 0 });
      const T = V.timeRun || {}, real = T.real ? { n: T.real.n, ms: r2(T.real.ms), p95: r2(T.real.p95), min: r2(T.real.min), max: r2(T.real.max) } : null;
      const st = stageMeans(ring), row = { scene: sc.name, variant: name, ch, optHash: optHash(RF.DriveAnim.stateDump(ui).options), real, stages: st, probe: st ? r2(mean(ring.map((q) => q.total))) : null, at: r2((performance.now() - B.t0) / 1000) };
      if (c.fixedDt && T.track) row.track = T.track;   // TD
      out.rows.push(row);
      if (V.glFailed) throw new Error('the GPU renderer failed at ' + sc.name + ' · ' + name + ' (the drive fell back to the CPU picture; reload the page)');
      return row;
    };
    try {
      if (c.warmup !== false) { say('warm-up · ' + scenes[0].name); await load(scenes[0]); await A.timeFrame(0, 0, { real: c.real, realWarm: c.realWarm }); }   // v9: not recorded
      for (const sc of scenes) {
        say(sc.name + ' · loading'); const L = await load(sc);
        const base = await timed(sc, 'baseline', {}, true); base.load = L.msg; base.switch = L.sw;
        { const o = RF.DriveAnim.stateDump(ui).options; out.effective[sc.name] = { hash: optHash(o), options: o }; }
        try { out.shots[sc.name] = shot(A); } catch (e) { out.shots[sc.name] = 'error: ' + e.message; }
        for (const [name, ch, pt] of sc.variants) {
          const undo = Object.fromEntries(Object.keys(ch).map((k) => [k, ui.dvOpts[k]]));
          const sw = await watch(() => { for (const [k, v] of Object.entries(ch)) set(k, v); if (pt) globalThis.SL_PASS_TEST = pt; }, c.settleToggle); let row = null;
          try { row = await timed(sc, name, pt ? { passTest: pt } : ch, false); row.switch = sw; }
          finally { const back = await watch(() => { if (pt) delete globalThis.SL_PASS_TEST; for (const [k, v] of Object.entries(undo)) set(k, v); }, c.settleBack); if (row) row.back = back; }
        }
        if (c.endBaseline !== false) await timed(sc, 'baseline end', {}, false);   // v9
      }
      if (c.drift !== false) {
        const sc = scenes[0]; say('heat check · ' + sc.name + ' again'); await load(sc);   // its switch numbers are not kept: the programs are warm by now
        const again = await timed(sc, 'baseline again', {}, false), first = out.rows.find((r) => r.scene === sc.name && r.variant === 'baseline');
        out.drift = first && first.real && again.real ? { first: first.real.ms, last: again.real.ms, ratio: r2(again.real.ms / first.real.ms) } : null;
      }
      out.env = RF.DriveAnim.stateDump(ui).env;
      out.device = deviceInfo(V);
    } catch (e) { out.error = String(e && e.message || e); }
    finally {
      out.finished = new Date().toISOString(); out.seconds = r2((performance.now() - B.t0) / 1000);
      try { RF.DriveAnim.loadState(ui, mine, (u, k, v) => set(k, v)); } catch (e) { out.restoreError = String(e); }
      B.running = false; B.phase = out.error ? 'failed: ' + out.error : 'done in ' + Math.round(out.seconds) + ' s, tap "save benchmark"';
      RF.DriveBench.last = out; if (A.perfLabel) A.perfLabel();
      const bs = ui.driveBar && ui.driveBar.querySelector('[data-anim="bench-save"]'); if (bs) bs.hidden = false;
    }
    return out;
  }
  // SOAK (trees-road 11-29, Anya's phone: ~40 fps for 30 s, then 10 fps). Unlike run(), it keeps YOUR settings (the ones that slow
  // down) and plays: 1) `secs` s as you have it, a sample every `step` s; 2) `offSecs` s with the trees-road options off (natural trees,
  // undergrowth, spread, ground grass): fast again = the load, still slow = heat or a leak; 3) `offSecs` s back on. Each sample: real
  // frame ms (rAF deltas: mean, p95), JS heap (Chrome only), three.js geometries / textures, object counts, distance. Then
  // your state is loaded back; "save benchmark" shares the file (kind flux-soak).
  const SOAK_OFF = { treeStyle: 'classic', treeWedges: false, treeSeeThrough: false, treeTranslucency: false, undergrowth: false, undergrowthSpread: false, groundGrass: false };
  async function soak(cfg = {}) {
    const A = RF.DriveAnim && RF.DriveAnim._, V = A && A.V, ui = V && V.ui;
    if (!V || !V.three) return { error: 'The soak test needs the GPU renderer running.' };
    if (V.benchRun && V.benchRun.running) return { error: 'A benchmark is already running.' };
    const c = Object.assign({ secs: 120, step: 5, offSecs: 20 }, cfg), set = (k, v) => V.setOwn(k, v);
    const B = (V.benchRun = { running: true, step: 0, total: Math.ceil((c.secs + 2 * c.offSecs) / c.step), phase: 'starting', t0: performance.now() });
    const say = (phase) => { B.phase = phase; if (A.perfLabel) A.perfLabel(); };
    const mine = RF.DriveAnim.stateDump(ui), on = Object.fromEntries(Object.keys(SOAK_OFF).map((k) => [k, ui.dvOpts[k]]));
    const out = { kind: 'flux-soak', version: BENCH_VERSION, started: new Date().toISOString(), url: location.href, cfg: c, options: { ...ui.dvOpts }, rows: [] };
    let ft = [], last = performance.now(), live = true, wasPlaying = null;
    const tick = (t) => { if (!live) return; ft.push(t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    const sample = (phase) => {
      const f = ft.splice(0).sort((a, b) => a - b), m = V.three.modelState ? V.three.modelState() : {};
      const ms = mean(f), st = A.S(ui);
      out.rows.push({ at: r2((performance.now() - B.t0) / 1000), phase, frames: f.length, ms: r2(ms), fps: ms ? r2(1000 / ms) : null, p95: r2(f[Math.floor(f.length * .95)]), worst: r2(f[f.length - 1]),
        heapMB: performance.memory ? r2(performance.memory.usedJSHeapSize / 1e6) : null, geometries: m.memory ? m.memory.geometries : null, textures: m.memory ? m.memory.textures : null,
        under: m.underPieces, natural: m.naturalPieces, near: m.nearTrees, far: m.farTrees, dist: st && st.dist !== undefined ? Math.round(st.dist) : null });
      B.step++;
    };
    const span = async (phase, secs) => { for (let t = 0; t < secs; t += c.step) { say(phase + ' · ' + Math.round(t) + '/' + secs + ' s'); await sleep(c.step * 1000); sample(phase); } };
    try {
      // drive, as the Drive button does: the anim state, then the option (the option alone is only stored, so the car stayed parked; 11-29)
      const st0 = A.S(ui); wasPlaying = !!st0.playing; st0.playing = true; set('playing', true); await sleep(1000); ft = [];
      await span('as set', c.secs);
      for (const [k, v] of Object.entries(SOAK_OFF)) set(k, v); await A.prepared(); await sleep(1500); ft = [];
      await span('trees-road off', c.offSecs);
      for (const [k, v] of Object.entries(on)) set(k, v); await A.prepared(); await sleep(1500); ft = [];
      await span('back on', c.offSecs);
      const first = out.rows.slice(0, 3), asSet = out.rows.filter((r) => r.phase === 'as set'), lastAs = asSet.slice(-3), off = out.rows.filter((r) => r.phase === 'trees-road off');
      const fps = (rows) => r2(mean(rows.map((r) => r.fps).filter((v) => v)));
      const dists = out.rows.map((r) => r.dist).filter((v) => v !== null);
      out.summary = { firstFps: fps(first), lastFps: fps(lastAs), offFps: fps(off), backOnFps: fps(out.rows.filter((r) => r.phase === 'back on')), drivenM: dists.length ? Math.round(dists[dists.length - 1] - dists[0]) : null };
      out.device = deviceInfo(V);
    } catch (e) { out.error = String(e && e.message || e); }
    finally {
      live = false; out.finished = new Date().toISOString(); out.seconds = r2((performance.now() - B.t0) / 1000);
      try { RF.DriveAnim.loadState(ui, mine, (u, k, v) => set(k, v)); if (wasPlaying !== null) A.S(ui).playing = wasPlaying; } catch (e) { out.restoreError = String(e); }
      B.running = false; const s = out.summary; B.phase = out.error ? 'failed: ' + out.error : 'soak done: fps ' + (s ? s.firstFps + ' -> ' + s.lastFps + ', off ' + s.offFps + ', on again ' + s.backOnFps : '?') + '; tap "save benchmark"';
      RF.DriveBench.last = out; if (A.perfLabel) A.perfLabel();
      const bs = ui.driveBar && ui.driveBar.querySelector('[data-anim="bench-save"]'); if (bs) bs.hidden = false;
    }
    return out;
  }
  // MESH-AB (PROTOTYPE meshTrees, 12-01, Anya: "a few densities, 3d tree distances, turn off anything extraneous", interleaved for throttling).
  // Forest save + PROFILE + MESH_AB_FIX, timedemo (same frames every run). Grid: forest tree density (meshTreeRate) x 3D tree distance (treeDist);
  // per cell traced, mesh, mesh, traced (ABBA: a steady heat drift cancels in the pair means). Each row: real frames, GPU stages, tree counts,
  // the timedemo track hash (traced and mesh rows of a cell must match = same frames). The first cell's traced row runs again at the end (drift).
  // Fairness: traffic shadows off (mesh trees cast none yet); natural trees in both arms (traced ~35 % conifers, mesh all broadleaf: a known
  // difference); shadeOnce on (the best traced setup, as in the t-junction state); treeNear lifted so the distance, not the 128 cap, decides.
  const MESH_AB_FIX = {
    oncoming: false, preceding: false, trafficBeams: false, trafficHalo: 0, haloConePass: 'off', trafficShadows: 'off', lampCone: 'off',
    visibility: null, scatter: 0, glare: 'off', wet: false, wetness: 0, wetSheen: false, wetBounce: false, wetBouncePlane: false, wetVeil: false,
    people: false, animals: false, signs: false, posts: false, undergrowth: false, undergrowthSpread: false, groundGrass: false,
    leafyFoliage: true, detailedModels: true, treeStyle: 'natural', treeWedges: false, treeSeeThrough: false, treeTranslucency: false,
    shadeOnce: true, treeNear: 9999,   // treeNear off-enum on purpose (setDV does not validate); the user's own value is loaded back afterwards
  };
  // arms: name -> the options it sets; order: the arm names per cell, a palindrome so a steady drift cancels in each arm's mean.
  const MESH_ARMS = { traced: { meshTrees: false, meshFar: 'traced', meshHoles: 'off', meshDetail: 'off', meshUnder: false, lampShadows: 'off' }, mesh: { meshTrees: true, meshFar: 'traced', meshHoles: 'off', meshDetail: 'off', meshUnder: false, lampShadows: 'off' }, 'mesh + card': { meshTrees: true, meshFar: 'card', meshHoles: 'off', meshDetail: 'off', meshUnder: false, lampShadows: 'off' }, 'mesh + lowmesh': { meshTrees: true, meshFar: 'lowmesh', meshHoles: 'off', meshDetail: 'off', meshUnder: false, lampShadows: 'off' },
    'holes, depth first': { meshTrees: true, meshFar: 'card', meshHoles: 'prepass', meshDetail: 'off', meshUnder: false, lampShadows: 'off' }, 'holes, discard': { meshTrees: true, meshFar: 'card', meshHoles: 'discard', meshDetail: 'off', meshUnder: false, lampShadows: 'off' },
    'detailed, lod': { meshTrees: true, meshFar: 'card', meshHoles: 'prepass', meshDetail: 'lod', meshUnder: false, lampShadows: 'off' }, 'detailed, full': { meshTrees: true, meshFar: 'card', meshHoles: 'prepass', meshDetail: 'full', meshUnder: false, lampShadows: 'off' },
    'traced undergrowth': { meshTrees: true, meshFar: 'card', meshHoles: 'prepass', meshDetail: 'lod', meshUnder: false, lampShadows: 'off' }, 'mesh undergrowth': { meshTrees: true, meshFar: 'card', meshHoles: 'prepass', meshDetail: 'lod', meshUnder: true, lampShadows: 'off' } ,
    'lamp shadows off': { meshTrees: true, meshFar: 'card', meshHoles: 'prepass', meshDetail: 'lod', meshUnder: true, lampShadows: 'off' }, 'lamp shadows 2': { meshTrees: true, meshFar: 'card', meshHoles: 'prepass', meshDetail: 'lod', meshUnder: true, lampShadows: '2' }, 'lamp shadows 4': { meshTrees: true, meshFar: 'card', meshHoles: 'prepass', meshDetail: 'lod', meshUnder: true, lampShadows: '4' } ,
    everything: { meshTrees: true, meshFar: 'card', meshHoles: 'prepass', meshDetail: 'lod', meshUnder: true, lampShadows: '4' } };
  const MESH_AB = { densities: [1, 2, 4, 8], dists: [140, 60, 30], order: ['traced', 'mesh', 'mesh', 'traced'], real: 60, realWarm: 30, stages: 16, stageWarm: 4, skipMs: 400 };
  // FAR-AB (12-01, step 3.1): far trees traced card vs quad card vs low-detail mesh, near trees mesh in all three mesh arms
  const FAR_AB = { densities: [4, 8], dists: [140, 30], order: ['traced', 'mesh', 'mesh + card', 'mesh + lowmesh', 'mesh + lowmesh', 'mesh + card', 'mesh', 'traced'] };
  // leaf holes (12-02): near mesh trees + far quad cards, holes off / depth drawn first / discard only
  const HOLES_AB = { densities: [4, 8], dists: [140, 30], order: ['mesh + card', 'holes, depth first', 'holes, discard', 'holes, discard', 'holes, depth first', 'mesh + card'] };
  // detailed trees (12-02): ez-tree oak / pine near trees vs today's mesh tree, both with flat far cards and depth-first cut-outs
  // undergrowth (12-02): traced vs mesh plants, undergrowth + spread on, detailed trees (lod) underneath
  const UNDER_AB = { densities: [1, 4], dists: [60], fix: { undergrowth: true, undergrowthSpread: true }, order: ['traced undergrowth', 'mesh undergrowth', 'mesh undergrowth', 'traced undergrowth'] };
  // lamp shadows (12-02): street lamp shadow maps off / 2 / 4, with detailed trees and mesh undergrowth (the casters) on
  const LAMP_AB = { densities: [1, 4], dists: [60], fix: { undergrowth: true, undergrowthSpread: true }, order: ['lamp shadows off', 'lamp shadows 2', 'lamp shadows 4', 'lamp shadows 4', 'lamp shadows 2', 'lamp shadows off'] };
  // everything (12-02, step 3.5): today's traced scene vs plain mesh trees vs every prototype on, undergrowth + spread on throughout
  const COMBINED_AB = { densities: [1, 4, 8], dists: [140, 60], fix: { undergrowth: true, undergrowthSpread: true }, order: ['traced', 'mesh', 'everything', 'everything', 'mesh', 'traced'] };
  // pass (12-02, step 4): the mountain pass sample, today vs plain mesh trees vs everything. Traffic, car shadows (with mesh casters, step 3) and the traffic halo
  // are on, with fog: the car shadow maps only run with the halo (drive-three.js haloN). Tree density does not reach the pass trees, so density 1 only.
  // RECV_AB (12-02): what it costs for trees and objects to receive the car shadow maps. Everything on, clear air (the car maps run without the halo), one switch: the test control SL_SM_NORECV.
  MESH_ARMS['receive off'] = Object.assign({}, MESH_ARMS.everything, { SL_SM_NORECV: true }); MESH_ARMS['receive on'] = Object.assign({}, MESH_ARMS.everything, { SL_SM_NORECV: false });
  const PASS_AB = { sample: 'mountain.json', startDist: 12250, densities: [1], dists: [140, 60], fix: { undergrowth: true, undergrowthSpread: true, oncoming: true, preceding: true, trafficBeams: true, trafficHalo: 16, trafficShadows: 'all', trafficShadowObjects: 'on', visibility: 800 }, order: ['traced', 'mesh', 'everything', 'everything', 'mesh', 'traced'] };
  const RECV_AB = { sample: 'mountain.json', startDist: 12000, densities: [1], dists: [60], fix: Object.assign({}, PASS_AB.fix, { visibility: null }), order: ['receive off', 'receive on', 'receive on', 'receive off', 'receive off', 'receive on'] };
  // FURN_AB (12-02): what the traced pass furniture costs. Same scene as RECV_AB (everything on, clear air, pass from 12000 m), one test control, SL_HIDE_FURN
  // (drive-touge.js): 'furniture' hides the guardrail and the lamp poles and arms, 'studs' hides the lane studs. The row's hidden = how many objects went.
  MESH_ARMS['furniture on'] = Object.assign({}, MESH_ARMS.everything, { SL_HIDE_FURN: null }); MESH_ARMS['furniture off'] = Object.assign({}, MESH_ARMS.everything, { SL_HIDE_FURN: 'furniture' }); MESH_ARMS['studs off'] = Object.assign({}, MESH_ARMS.everything, { SL_HIDE_FURN: 'studs' });
  const FURN_AB = Object.assign({}, RECV_AB, { order: ['furniture on', 'furniture off', 'studs off', 'studs off', 'furniture off', 'furniture on'] });
  // RAIL_AB (12-02): the traced guardrail vs the mesh guardrail (option meshRail), same scene as RECV_AB. Two arms, so the order is balanced (no middle arm).
  MESH_ARMS['rail traced'] = Object.assign({}, MESH_ARMS.everything, { meshRail: false }); MESH_ARMS['rail mesh'] = Object.assign({}, MESH_ARMS.everything, { meshRail: true });
  const RAIL_AB = Object.assign({}, RECV_AB, { order: ['rail traced', 'rail mesh', 'rail mesh', 'rail traced', 'rail traced', 'rail mesh'] });
  // KIT_AB (12-02): all pass furniture traced vs all as meshes (meshRail + meshLamps + meshSigns), same scene as RECV_AB. Both arms turn the warning signs
  // on (the profile has them off), so the sign comparison is there to see. Two arms, balanced order. Rail style follows the scene's US / ECE flag.
  MESH_ARMS['kit traced'] = Object.assign({}, MESH_ARMS.everything, { signs: true, meshRail: false, meshLamps: false, meshSigns: false }); MESH_ARMS['kit mesh'] = Object.assign({}, MESH_ARMS.everything, { signs: true, meshRail: true, meshLamps: true, meshSigns: true });
  const KIT_AB = Object.assign({}, RECV_AB, { order: ['kit traced', 'kit mesh', 'kit mesh', 'kit traced', 'kit traced', 'kit mesh'] });
  const DETAIL_AB = { densities: [1, 4], dists: [140, 60], order: ['holes, depth first', 'detailed, lod', 'detailed, full', 'detailed, full', 'detailed, lod', 'holes, depth first'] };
  async function meshAB(cfg = {}) {
    const A = RF.DriveAnim && RF.DriveAnim._, V = A && A.V, ui = V && V.ui;
    if (!V || !V.three || !V.three.setProbe) return { error: 'The mesh A/B needs the GPU renderer running.' };
    if (V.benchRun && V.benchRun.running) return { error: 'A benchmark is already running.' };
    const c = Object.assign({}, MESH_AB, { fixedDt: TIMEDEMO.fixedDt, settleLoad: FULL.settleLoad, settleToggle: FULL.settleToggle }, cfg), set = (k, v) => V.setOwn(k, v), FIX = Object.assign({}, MESH_AB_FIX, c.fix || {});
    const cells = c.densities.length * c.dists.length;
    const B = (V.benchRun = { running: true, step: 0, total: cells * c.order.length + 1, phase: 'starting', t0: performance.now() });
    const say = (phase) => { B.phase = phase; if (A.perfLabel) A.perfLabel(); };
    const mine = RF.DriveAnim.stateDump(ui);
    const out = { kind: 'flux-mesh-ab', version: BENCH_VERSION, mode: 'timedemo', timedemo: TIMEDEMO, started: new Date().toISOString(), url: location.href, profile: PROFILE, fix: FIX, cfg: c, rows: [], effective: null };
    const counts = () => { A.frame(); const m = V.three.modelState ? V.three.modelState() : {}; return { near: m.nearTrees, far: m.farTrees, meshTrees: m.meshTrees, meshTris: m.meshTreeTriangles, meshFar: m.meshFar, meshFarTris: m.meshFarTriangles, detailFull: m.meshDetailFull, underMesh: m.meshUnder, underTris: m.meshUnderTriangles, underPieces: m.underPieces, lampMaps: V.three.lampState ? V.three.lampState().maps : null, carMaps: V.three.smState ? ((V.three.smState().cars || {}).maps || 0) : null, recv: V.three.smState && V.three.smState().objRecv ? V.three.smState().objRecv.took : null }; };   // carMaps (12-02): traffic shadow maps drawn
    const timed = async (cell, arm) => {
      B.step++; say('density ' + cell.density + 'x · ' + cell.dist + ' m · ' + arm);
      const ring = await A.timeFrame(c.stages + c.stageWarm, c.stageWarm, { real: c.real, realWarm: c.realWarm, fixedDt: c.fixedDt });
      const T = V.timeRun || {}, real = T.real ? { n: T.real.n, ms: r2(T.real.ms), p95: r2(T.real.p95), min: r2(T.real.min), max: r2(T.real.max) } : null, st = stageMeans(ring);
      const row = { density: cell.density, dist: cell.dist, arm, real, stages: st, probe: st ? r2(mean(ring.map((q) => q.total))) : null, track: T.track, ...counts(), hidden: globalThis.SL_HIDE_FURN ? globalThis.SL_HIDE_N : 0, railPieces: (V.three.modelState ? V.three.modelState().railPieces : 0) || 0, furnPieces: (V.three.modelState ? V.three.modelState().furnPieces : 0) || 0, furnTris: (V.three.modelState ? V.three.modelState().furnTris : 0) || 0, railTris: (V.three.modelState ? V.three.modelState().railTris : 0) || 0, optHash: optHash(RF.DriveAnim.stateDump(ui).options), at: r2((performance.now() - B.t0) / 1000) };
      out.rows.push(row);
      if (V.glFailed) throw new Error('the GPU renderer failed at density ' + cell.density + ' · ' + cell.dist + ' m (reload the page)');
      return row;
    };
    try {
      const sample = c.sample || 'forest.json'; say('loading ' + sample); const d = await fetchSave(sample);
      if (c.startDist) { d.pose = Object.assign({}, d.pose, { dist: c.startDist, total: c.startDist }); if (d.where) d.where.dist = c.startDist; }   // startDist (12-02): start somewhere other than the save's pose
      d.options = Object.assign({}, d.options, PROFILE, FIX, { speed: TIMEDEMO.speed }, MESH_ARMS.traced);
      let msg; await watch(() => { msg = RF.DriveAnim.loadState(ui, d, (u, k, v) => set(k, v)); }, c.settleLoad); if (!/^Loaded/.test(msg)) throw new Error(sample + ': ' + msg);
      for (const [k, v] of Object.entries(FIX)) if (ui.dvOpts[k] !== v) set(k, v);   // loadState may coerce treeNear to its enum
      say('warm-up'); await A.timeFrame(0, 0, { real: c.real, realWarm: c.realWarm, fixedDt: c.fixedDt });   // not recorded
      out.effective = { hash: optHash(RF.DriveAnim.stateDump(ui).options), options: RF.DriveAnim.stateDump(ui).options };
      for (const density of c.densities) {
        say('density ' + density + 'x · building'); await watch(() => set('meshTreeRate', density), c.settleLoad);
        for (const dist of c.dists) {
          const cell = { density, dist }; await watch(() => set('treeDist', dist), c.settleToggle);
          // a quick look first: a traced cell slower than skipMs per frame would take minutes on the old phone, so it is recorded as skipped
          const arm = async (name) => { await watch(() => { for (const [k, v] of Object.entries(MESH_ARMS[name])) { if (k.startsWith('SL_')) globalThis[k] = v; else if (ui.dvOpts[k] !== v) set(k, v); } }, c.settleToggle);
            // detailed trees load their data on first use: wait for it (up to 30 s) so no run times the stand-in trees
            if (MESH_ARMS[name].meshDetail && MESH_ARMS[name].meshDetail !== 'off') for (let i = 0; i < 120; i++) { A.frame(); const m = V.three.modelState(); if (m.meshDetailReady) break; if (m.meshDetailError) throw new Error('detailed trees: ' + m.meshDetailError); await new Promise((r) => setTimeout(r, 250)); } };
          await arm('traced');
          await A.timeFrame(0, 0, { real: 4, realWarm: 1, fixedDt: c.fixedDt });
          const look = V.timeRun && V.timeRun.real ? V.timeRun.real.ms : 0;
          if (look > c.skipMs) { out.rows.push({ density, dist, arm: 'skipped', lookMs: r2(look), ...counts() }); B.step += c.order.length; continue; }
          for (const name of c.order) { await arm(name); await timed(cell, name); }
        }
      }
      // heat check: the first cell, traced, again
      const first = out.rows.find((r) => r.arm === 'traced');
      if (first) {
        await watch(() => { set('meshTreeRate', first.density); set('treeDist', first.dist); for (const [k, v] of Object.entries(MESH_ARMS.traced)) set(k, v); }, c.settleLoad);
        const again = await timed({ density: first.density, dist: first.dist }, 'traced'); again.arm = 'traced again';
        out.drift = first.real && again.real ? { first: first.real.ms, last: again.real.ms, ratio: r2(again.real.ms / first.real.ms) } : null;
      }
      out.env = RF.DriveAnim.stateDump(ui).env; out.device = deviceInfo(V);
    } catch (e) { out.error = String(e && e.message || e); }
    finally {
      out.finished = new Date().toISOString(); out.seconds = r2((performance.now() - B.t0) / 1000);
      delete globalThis.SL_SM_NORECV;   // RECV_AB's switch
      delete globalThis.SL_HIDE_FURN; delete globalThis.SL_HIDE_N;   // FURN_AB's switch
      try { RF.DriveAnim.loadState(ui, mine, (u, k, v) => set(k, v)); } catch (e) { out.restoreError = String(e); }
      B.running = false; B.phase = out.error ? 'failed: ' + out.error : 'mesh A/B done in ' + Math.round(out.seconds) + ' s, tap "save benchmark"';
      RF.DriveBench.last = out; if (A.perfLabel) A.perfLabel();
      const bs = ui.driveBar && ui.driveBar.querySelector('[data-anim="bench-save"]'); if (bs) bs.hidden = false;
    }
    return out;
  }
  // PHONE BENCHMARK (12-24, Anya: "a new benchmark on the timings tab ... I can run it on a hot phone"). Two fixed spots on the endless road with a full, foggy, wet
  // night (samples/bench/phone-*.json, cars included): everything on, then one thing off at a time, over exactly the same frames (timedemo). The all-on frame
  // is timed again after every third step and each step is compared with the all-on frames around it, so a phone that is still warming up does not blame the last steps.
  // js = main-thread time per frame, gpu = the synced stage total. Before every row HEAT times one fixed sum on the CPU and one fixed drawing on the GPU, which have
  // nothing to do with the scene: if those got slower, the phone did. No browser on iOS reports temperature or load; this is the way to see it.
  const OFF_WET = { wet: false, wetness: 0, wetSheen: false, wetVeil: false, wetBounce: false, wetBouncePlane: false };
  const PHONE = [
    { name: 'city', file: 'phone-city.json', variants: [['fog and haze', { visibility: null }], ['fog glow', { fogLight: 'off' }], ['our beam in the air', { scatter: 0 }], ['oncoming beams in the air', { trafficHalo: 0, haloConePass: 'off' }], ['street lamp cones', { lampCone: 'off' }], ['headlamps of other cars', { trafficBeams: false }],
      ['shadows from headlamps', { trafficShadows: 'off' }], ['street lamp shadows', { lampShadows: 'off' }], ['moon shadows', { moonShadows: 'off' }], ['wet road', OFF_WET], ['glare', { glare: 'off' }], ['people', { people: false }], ['picture at 640 wide', { simCeiling: 'low' }]] },
    { name: 'forest hills', file: 'phone-hills.json', variants: [['full detail far trees (cards instead)', { meshDetail: 'lod', meshDetailNear: 20, meshFar: 'card' }], ['all trees', { veg: false }], ['undergrowth', { undergrowth: false, undergrowthSpread: false, meshUnder: false }],
      ['shadows from headlamps', { trafficShadows: 'off' }], ['moon shadows', { moonShadows: 'off' }], ['picture at 640 wide', { simCeiling: 'low' }]] },
  ];
  // PICTURE SIZE BENCHMARK (12-25, Anya: "I can't seem to get clean readings on my own"). Her own foggy drive with traffic (samples/bench/phone-drive.json: scene, settings and cars; a bundled
  // headlamp in place of her design), 640 wide with sharp reflectors and lines and the 1/4 table as the base. Same machinery as the phone benchmark, reported as whole frames, not savings.
  const SIZES = [{ name: 'foggy drive', file: 'phone-drive.json', baseName: '640 wide', base: { simCeiling: 'low', sharpReflectors: 'on', haloDiv: 4, haloBlur: 'off', dynamicResolution: false, qualityGovernor: 'off', distanceLod: 'off' },
    variants: [['360 wide', { simCeiling: 'tiny' }], ['480 wide', { simCeiling: 'small' }], ['960 wide', { simCeiling: 'medium' }], ['640, reflectors and lines not sharp', { sharpReflectors: 'off' }], ['640, table 1/2.8', { haloDiv: 2.8 }], ['640, table 1/1.8', { haloDiv: 1.8 }]] }];
  // OBJECTS BENCHMARK (12-25): what each kind of object costs. On her phone the objects stage took ~8 ms at 360, 480 and 640 wide alike, so it is draws and data, not pixels, and the Mac cannot
  // tell what matters there. SL_*: test switches in the renderer, not options (no control, never saved).
  const KINDS = [['other cars’ light and fog, quick', { carBeamLimit: 'quick' }], ['other cars’ fog glow', { trafficHalo: 0 }], ['other cars’ light and fog', { trafficBeams: false }], ['trees and plants', { veg: false }], ['3D trees past 50 m (cards instead)', { treeDist: 50 }], ['3D trees away from the road (cards instead)', { treeDist: 60, treeVerge: 5 }], ['undergrowth', { undergrowth: false, undergrowthSpread: false, meshUnder: false }], ['car bodies', { SL_NO_CARS: true }], ['buildings and other boxes', { SL_NO_BOXES: true }],
    ['signs, rails, lamp posts, wires', { SL_NO_FURN: true }], ['people and animals', { SL_NO_ACTORS: true }], ['sharp reflectors and lines', { sharpReflectors: 'off' }], ['skipping repeated uploads (minus = it helps)', { SL_RESEND: true }], ['skipping hidden walls (minus = it helps)', { SL_NO_BDEPTH: true }], ['skipping trees off screen (minus = it helps)', { SL_NO_TREECULL: true }]];
  const OBJ_BASE = { simCeiling: 'low', sharpReflectors: 'on', haloDiv: 4, haloBlur: 'off', dynamicResolution: false, qualityGovernor: 'off', distanceLod: 'off', treeDist: 140, meshFar: 'card', meshDetail: 'lod', meshDetailNear: 25 };
  const OBJECTS = [{ name: 'foggy drive', file: 'phone-drive.json', baseName: 'everything on', base: OBJ_BASE, variants: KINDS }, { name: 'forest road', file: 'phone-hills.json', baseName: 'everything on', base: OBJ_BASE, variants: KINDS }];
  function objectText(o) {
    if (o.error) return 'Objects benchmark failed: ' + o.error; const L = heatText(o), f = (v) => (v === null || v === undefined ? '-' : v.toFixed(1)).padStart(7), m = (R, k) => { const v = R.map((r) => r[k]).filter((x) => x !== null && x !== undefined); return v.length ? mean(v) : null; };
    for (const s of [...new Set(o.rows.map((r) => r.spot))]) { const A = o.rows.filter((r) => r.spot === s && r.variant === 'everything on'), n = (k) => f(phoneNoise(o.rows, s, k)); L.push('', s.toUpperCase() + ', everything on:' + f(m(A, 'ms')) + ' ms per frame (JS alone' + f(m(A, 'alone')) + ', GPU' + f(m(A, 'gpu')) + ')', '  frame     JS    GPU  ms saved without:', n('ms') + n('alone') + n('gpu') + '  (nothing: anything this small is noise)'); for (const c of o.costs.filter((q) => q.spot === s).sort((a, b) => b.frame - a.frame)) L.push(f(c.frame) + f(c.alone) + f(c.gpu) + '  ' + c.variant); }
    L.push('', 'JS is measured with the GPU idle, so it holds no waiting. A frame cannot be shorter than one screen refresh: near 8, 13 or 17 ms look at the JS and GPU columns instead.'); return L.join('\n');
  }
  // whole-frame rows with the heating taken out: the base's average plus how much each row differed from the base rows around it
  function sizeRows(o) { return [...new Set(o.rows.map((r) => r.spot))].flatMap((s) => { const A = o.rows.filter((r) => r.spot === s && r.variant === 'everything on'), base = {}; for (const k of ['ms', 'js', 'gpu']) { const v = A.map((r) => (k === 'js' && r.alone ? r.alone : r[k])).filter((x) => x !== null); base[k] = v.length ? mean(v) : null; }
    const at = (c, k, j) => (c[j] === null || base[k] === null ? null : r2(base[k] - c[j])); return [{ spot: s, variant: null, ms: r2(base.ms), js: r2(base.js), gpu: r2(base.gpu) }, ...o.costs.filter((c) => c.spot === s).map((c) => ({ spot: s, variant: c.variant, ms: at(c, 'ms', 'frame'), js: at(c, 'js', c.alone === null || c.alone === undefined ? 'js' : 'alone'), gpu: at(c, 'gpu', 'gpu') }))]; }); }
  function sizeText(o) {
    if (o.error) return 'Picture size benchmark failed: ' + o.error; const f = (v, n = 7) => (v === null ? '-' : v.toFixed(1)).padStart(n), L = heatText(o), s = o.rows[0].spot;
    L.push('', '    fps  frame     JS    GPU'); for (const r of sizeRows(o)) L.push(f(r.ms ? 1000 / r.ms : null) + f(r.ms) + f(r.js) + f(r.gpu) + '  ' + (r.variant || SIZES[0].baseName) + ' (' + o.rows.find((q) => q.spot === s && q.variant === (r.variant || 'everything on')).sim.join(' x ') + ')');
    L.push('', 'Milliseconds, except fps. Differences under ' + f(phoneNoise(o.rows, s, 'ms'), 0) + ' (frame), ' + f(phoneNoise(o.rows, s, o.rows[0].alone ? 'alone' : 'js'), 0) + ' (JS) and ' + f(phoneNoise(o.rows, s, 'gpu'), 0) + ' (GPU) are noise.', 'JS is measured with the GPU idle. If it is close to the whole frame, a smaller picture cannot help much.'); return L.join('\n');
  }
  // ONCOMING FOG BENCHMARK (12-27): what each setting of other cars' beams in the fog costs. The same foggy drive with one fog setup as the base (FOG_BASE: the settings she drives with; fog light off, or CDF could not run), one
  // setting changed at a time. How each setting LOOKS is measured apart: experiments/halo-perf/look/. + = the change makes a frame longer.
  const FOG_BASE = { simCeiling: 'low', sharpReflectors: 'on', dynamicResolution: false, qualityGovernor: 'off', distanceLod: 'off', fogLight: 'off', bounceLight: 'tunnels', trafficHalo: 16, haloCars: 4, haloRange: 250, haloBins: 12, haloDiv: 4, haloJitter: 'jittered', haloJitterAmount: 0.25, haloBlur: 'off', haloDepthBlur: 'light', haloLampWin: 'off',
    haloCrossingRefine: 32, haloRefineNeighbour: 'on', haloMoment: 'on', haloNearSub: 1, haloConePass: '2', haloConeAngle: 30, scatterCull: 'fast', scatterCullEps: 0.001, haloWidthStep: 'off', haloConeEqui: 'off', haloFarStagger: 'off', haloTaa: '4', haloTaaJitter: 'both', haloFarFine: '2', shadowRes: '2048x1024', carBeamLimit: 'quick' };
  const FOG = [{ name: 'foggy drive', file: 'phone-drive.json', baseName: 'usual fog setup', base: FOG_BASE, variants: [['no oncoming fog at all', { trafficHalo: 0, haloConePass: 'off' }], ['table 1/2.8', { haloDiv: 2.8 }], ['table 1/1.8', { haloDiv: 1.8 }], ['24 bins', { haloBins: 24 }], ['6 bins', { haloBins: 6 }],
    ['crossing refinement off', { haloCrossingRefine: 0 }], ['crossing refinement 256', { haloCrossingRefine: 256 }], ['moment off', { haloMoment: 'off' }], ['moment: CDF', { haloMoment: 'moment2' }], ['frame averaging (TAA) off', { haloTaa: 'off' }], 
    ['depth blur off', { haloDepthBlur: 'off' }], ['cone equi instead of refinement, no depth blur', { haloCrossingRefine: 0, haloConeEqui: 'on', haloDepthBlur: 'off' }], ['frame averaging 2', { haloTaa: '2' }], ['light and fog limit off (not quick)', { carBeamLimit: 'off' }], ['refine neighbour off', { haloRefineNeighbour: 'off' }], ['sample spacing 0.25', { haloWidthStep: '0.25' }],
    ['cleaner mix: spacing 0.25, no jitter, no depth blur', { haloWidthStep: '0.25', haloJitter: 'off', haloDepthBlur: 'off' }], ['the same mix, frame averaging off', { haloWidthStep: '0.25', haloJitter: 'off', haloDepthBlur: 'off', haloTaa: 'off' }], ['frame averaging (TAA) off, second try', { haloTaa: 'off' }]] }];
  function fogText(o) {
    if (o.error) return 'Oncoming fog benchmark failed: ' + o.error; const L = heatText(o), f = (v) => (v === null || v === undefined ? '-' : (v > 0 ? '+' : '') + v.toFixed(1)).padStart(7), neg = (v) => (v === null || v === undefined ? null : -v), s = o.rows[0].spot, A = o.rows.filter((r) => r.variant === 'everything on'), h = A[0].fog || {};
    const m = (k) => { const v = A.map((r) => r[k]).filter((x) => x !== null && x !== undefined); return v.length ? mean(v).toFixed(1) : '-'; };
    L.push('', FOG[0].baseName.toUpperCase() + ': ' + m('ms') + ' ms per frame (JS alone ' + m('alone') + ', GPU ' + m('gpu') + '), ' + A[0].sim.join(' x ') + ', ' + h.lamps + ' lamps in the fog table, table ' + (h.tab || []).join(' x '), '', '  frame     JS    GPU  ms added by changing one thing');
    for (const c of o.costs.slice().sort((a, b) => a.gpu - b.gpu)) L.push(f(neg(c.frame)) + f(neg(c.alone)) + f(neg(c.gpu)) + '  ' + c.variant);
    const n = (k) => { const v = phoneNoise(o.rows, s, k); return v === null ? '-' : v.toFixed(1); }; L.push('', 'Minus = faster. Differences under ' + n('ms') + ' (frame), ' + n('alone') + ' (JS) and ' + n('gpu') + ' (GPU) are noise.', 'GPU is the column to trust: a frame cannot be shorter than one screen refresh.'); return L.join('\n');
  }
  const HEAT_KEY = 'flux/heatBest';
  function heatProbe() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 512; const gl = cv.getContext('webgl2', { antialias: false, depth: false }); let prog = null;
    if (gl) {
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }; prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}'));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;out vec4 o;void main(){vec4 v=gl_FragCoord.xyxy*.001;for(int i=0;i<9000;i++)v=fract(v*1.37+v.wxyz*.61+.017);o=v;}'));
      gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) prog = null; else { gl.useProgram(prog); gl.bindVertexArray(gl.createVertexArray()); gl.viewport(0, 0, 512, 512); }
    }
    const px = new Uint8Array(4), best = (n, f) => { let b = 1e9; for (let i = 0; i < n; i++) { const t = performance.now(); f(); b = Math.min(b, performance.now() - t); } return b; };   // the best of a few: what the chip can do now, whatever else ran in between
    let sink = 0; const sum = () => { let x = .5; for (let i = 0; i < 1.8e7; i++) x = 3.99 * x * (1 - x); sink += x; };
    return { run: () => ({ cpu: r2(best(3, sum)), gpu: prog ? r2(best(4, () => { gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); })) : null }), end: () => { const x = gl && gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return sink; } };
  }
  // rows -> what each thing costs: the all-on frame at that moment (between the all-on rows before and after it) minus the row
  function phoneCosts(rows) {
    const out = []; for (const r of rows) { if (r.variant === 'everything on') continue; const L = rows.filter((q) => q.spot === r.spot && q.variant === 'everything on'), a = L.filter((q) => q.at <= r.at).pop(), b = L.find((q) => q.at > r.at) || a; if (!a) continue;
      const w = b === a ? 0 : (r.at - a.at) / (b.at - a.at), diff = (k) => ([a[k], b[k], r[k]].some((v) => v === null || v === undefined) ? null : r2(a[k] + (b[k] - a[k]) * w - r[k])); out.push({ spot: r.spot, variant: r.variant, frame: diff('ms'), js: diff('js'), gpu: diff('gpu'), alone: diff('alone') }); } return out;
  }
  // how far the all-on rows of a spot differ among themselves: a saving smaller than this says nothing
  function phoneNoise(rows, spot, k) { const v = rows.filter((r) => r.spot === spot && r.variant === 'everything on' && r[k] !== null && r[k] !== undefined).map((r) => r[k]); let m = 0; for (let i = 1; i < v.length; i++) m = Math.max(m, Math.abs(v[i] - v[i - 1])); return v.length > 1 ? r2(m) : null; }
  const median = (a) => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : null; };
  // how much slower the phone itself is now than the best it has shown: { cpu, gpu } ratios
  function heatOf(rows, best) { const L = rows.map((r) => r.heat), last = L[L.length - 1], lo = (k) => Math.min(...L.map((q) => q[k]).concat(best && best[k] ? [best[k]] : [])); return last ? { cpu: r2(last.cpu / lo('cpu')), gpu: last.gpu === null ? null : r2(last.gpu / lo('gpu')), startCpu: r2(L[0].cpu / lo('cpu')), startGpu: last.gpu === null ? null : r2(L[0].gpu / lo('gpu')), known: !!best } : null; }
  function heatText(o) { const L = []; if (o.heat) L.push('Phone speed at the start: CPU ' + o.heat.startCpu + 'x, GPU ' + o.heat.startGpu + 'x its best time. At the end: CPU ' + o.heat.cpu + 'x, GPU ' + o.heat.gpu + 'x.', o.heat.known ? '(1 = as fast as it has ever been here, 2 = half speed)' : '(first run on this phone: "best" is only from this run. Run it once on a cool phone too.)'); return L; }
  function phoneText(o) {
    const L = heatText(o), f = (v) => (v === null ? '-' : v.toFixed(1)), pad = (s, n) => String(s).padStart(n); if (o.error) return 'Phone benchmark failed: ' + o.error;
    for (const s of [...new Set(o.rows.map((r) => r.spot))]) { const A = o.rows.filter((r) => r.spot === s && r.variant === 'everything on'), m = (k) => f(mean(A.map((r) => r[k]).filter((v) => v !== null))); L.push('', s.toUpperCase() + ', everything on: ' + m('ms') + ' ms per frame (JavaScript ' + m('js') + ', GPU ' + m('gpu') + ')', '  frame     JS    GPU  ms saved without:', pad(f(phoneNoise(o.rows, s, 'ms')), 7) + pad(f(phoneNoise(o.rows, s, 'js')), 7) + pad(f(phoneNoise(o.rows, s, 'gpu')), 7) + '  (nothing: anything this small is noise)'); for (const c of o.costs.filter((q) => q.spot === s).sort((a, b) => b.frame - a.frame)) L.push(pad(f(c.frame), 7) + pad(f(c.js), 7) + pad(f(c.gpu), 7) + '  ' + c.variant); }
    L.push('', 'A frame cannot be shorter than one screen refresh, so near 8, 13 or 17 ms look at the JS and GPU columns instead.');
    return L.join('\n');
  }
  // what the fog table really did in this row (settings override each other): cars in it, its size, bins
  function fogState(V) { const q = V.three.haloState ? V.three.haloState() : null; return q ? { lamps: Array.isArray(q.lamps) ? q.lamps.length : q.lamps, tab: q.tab, bins: q.bins, cross: q.cross, taa: q.taa ? q.taa.n : 0, moment: q.moment } : null; }
  async function phone(cfg = {}) {
    const A = RF.DriveAnim && RF.DriveAnim._, V = A && A.V, ui = V && V.ui; if (!V || !V.three || !V.three.setProbe) return { error: 'The phone benchmark needs the GPU renderer running.' }; if (V.benchRun && V.benchRun.running) return { error: 'A benchmark is already running.' };
    const c = Object.assign({ spots: PHONE, real: 45, realWarm: 15, stages: 17, stageWarm: 3, every: 3, alone: 24, fixedDt: TIMEDEMO.fixedDt }, cfg), set = (k, v) => { if (k.startsWith('SL_')) globalThis[k] = v; else V.setOwn(k, v); }, show = (t) => { if (V.phoneOut) { V.phoneOut.textContent = t; V.phoneOut.hidden = !t; } };
    const again = (s) => Math.ceil(s.variants.length / c.every) + 1, total = c.spots.reduce((n, s) => n + s.variants.length + again(s), 0), B = (V.benchRun = { running: true, step: 0, total, phase: 'starting', t0: performance.now() });
    const mine = RF.DriveAnim.stateDump(ui), out = { kind: 'flux-phone', test: c.test || 'costs', version: 1, started: new Date().toISOString(), url: location.href, cfg: { real: c.real, stages: c.stages, fixedDt: c.fixedDt }, rows: [], costs: [], options: {} }, heat = heatProbe(); let best = null; try { best = JSON.parse(localStorage.getItem(HEAT_KEY) || 'null'); } catch (e) { /* no storage */ }
    try {
      heat.run();   // compiled and warm before it counts
      for (const spot of c.spots) {
        show('Loading ' + spot.name + '...'); const d = await fetchSave(spot.file); let msg; await watch(() => { msg = RF.DriveAnim.loadState(ui, d, (u, k, v) => set(k, v)); }, 15000); if (!/^Loaded/.test(msg)) throw new Error(spot.name + ': ' + msg);
        if (spot.base) await watch(() => { for (const [k, v] of Object.entries(spot.base)) set(k, v); }, 6000);
        for (let i = 0; i < 160 && !A.beamReady(); i++) await sleep(250); if (!A.beamReady()) throw new Error('the bundled headlamp did not load');
        for (let i = 0; i < 120; i++) { A.frame(); const m = V.three.modelState(); if (m.meshDetailReady || m.meshDetailError || ui.dvOpts.meshDetail === 'off') break; await sleep(250); }
        for (let i = 0, was = 0; i < 6; i++) { await A.timeFrame(0, 0, { real: c.real, realWarm: c.realWarm, fixedDt: c.fixedDt }); const m = V.timeRun && V.timeRun.real ? V.timeRun.real.ms : 0; if (i && Math.abs(m - was) < .04 * was) break; was = m; }   // until two runs agree: the first ones still fill caches
        out.options[spot.name] = plainOpts(ui);
        const row = async (variant, ch) => {
          B.step++; show('Step ' + B.step + ' of ' + total + ': ' + spot.name + ', ' + (ch && !spot.base ? 'without ' : '') + (ch || !spot.base ? variant : spot.baseName) + '\nLeave the page open; your own settings come back at the end.');
          const h = heat.run(), ring = await A.timeFrame(c.stages + c.stageWarm, c.stageWarm, { real: c.real, realWarm: c.realWarm, fixedDt: c.fixedDt, alone: c.alone }), T = V.timeRun || {}, R = T.real || {}, st = stageMeans(ring);
          out.rows.push({ spot: spot.name, variant, sim: [V.p.w, V.p.h], ms: r2(R.ms === undefined ? null : R.ms), p95: r2(R.p95), js: r2(R.work === undefined ? null : R.work), alone: r2(R.alone === undefined ? null : R.alone), gpu: ring && ring.length ? r2(median(ring.map((q) => q.total))) : null, stages: st, tris: V.three.triangles ? V.three.triangles() : null, fog: fogState(V), heat: h, track: T.track ? T.track.hash : null, at: r2((performance.now() - B.t0) / 1000) });
          if (V.glFailed) throw new Error('the GPU renderer stopped at ' + spot.name + ', ' + variant + ' (reload the page)');
        };
        await row('everything on', null);
        for (let i = 0; i < spot.variants.length; i++) {
          const [name, ch] = spot.variants[i], undo = Object.fromEntries(Object.keys(ch).map((k) => [k, ui.dvOpts[k]]));
          await watch(() => { for (const [k, v] of Object.entries(ch)) set(k, v); }, 6000); try { await row(name, ch); } finally { await watch(() => { for (const [k, v] of Object.entries(undo)) set(k, v); }, 6000); }
          if ((i + 1) % c.every === 0 || i === spot.variants.length - 1) await row('everything on', null);
        }
      }
      out.costs = phoneCosts(out.rows); out.heat = heatOf(out.rows, best); out.env = RF.DriveAnim.stateDump(ui).env; out.device = deviceInfo(V);
      const lo = (k) => Math.min(...out.rows.map((r) => r.heat[k]).concat(best && best[k] ? [best[k]] : []).filter((v) => v)); out.heatBest = { cpu: lo('cpu'), gpu: lo('gpu') }; try { localStorage.setItem(HEAT_KEY, JSON.stringify(out.heatBest)); } catch (e) { /* no storage */ }
    } catch (e) { out.error = String(e && e.message || e); }
    finally {
      heat.end(); out.finished = new Date().toISOString(); out.seconds = r2((performance.now() - B.t0) / 1000); try { RF.DriveAnim.loadState(ui, mine, (u, k, v) => set(k, v)); } catch (e) { out.restoreError = String(e); }
      B.running = false; B.phase = out.error ? 'failed: ' + out.error : 'phone benchmark done in ' + Math.round(out.seconds) + ' s'; RF.DriveBench.last = out; show((c.report || phoneText)(out) + (out.error ? '' : '\n\nTap "save benchmark" to send the full numbers.')); if (A.perfLabel) A.perfLabel();
      const bs = ui.driveBar && ui.driveBar.querySelector('[data-anim="bench-save"]'); if (bs) bs.hidden = false;
    }
    return out;
  }
  const sizes = (cfg = {}) => phone(Object.assign({ spots: SIZES, every: 1, test: 'sizes', report: sizeText }, cfg));
  const objects = (cfg = {}) => phone(Object.assign({ spots: OBJECTS, every: 2, test: 'objects', report: objectText }, cfg));
  const fog = (cfg = {}) => phone(Object.assign({ spots: FOG, every: 1, test: 'fog', report: fogText }, cfg));
  const plainOpts = (ui) => JSON.parse(JSON.stringify(ui.dvOpts));
  // what the browser will say about the device: the name the user typed (Safari hides the model), screen, cores, GPU string
  function deviceInfo(V) {
    let name = null; try { name = (localStorage.getItem('flux/benchDevice') || '').trim() || null; } catch (e) { /* no storage */ }
    let gpu = null; try { const gl = V.canvas.getContext('webgl2'), x = gl && gl.getExtension('WEBGL_debug_renderer_info'); gpu = x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl && gl.getParameter(gl.RENDERER); } catch (e) { /* not exposed */ }
    return { name, screen: typeof screen === 'object' ? [screen.width, screen.height] : null, dpr: window.devicePixelRatio || null, cores: navigator.hardwareConcurrency || null, memoryGB: navigator.deviceMemory || null, gpu };
  }
  function fileName(o) { const n = o.device && o.device.name ? '-' + o.device.name.replace(/[^\w-]+/g, '_').slice(0, 24) : ''; return (o.test === 'sizes' ? 'flux-sizes' : o.test === 'objects' ? 'flux-objects' : o.test === 'fog' ? 'flux-fog' : o.kind === 'flux-phone' ? 'flux-phone' : o.kind === 'flux-soak' ? 'flux-soak' : o.kind === 'flux-mesh-ab' ? 'flux-mesh-ab' : 'flux-bench') + n + '-' + String(o.started || '').replace(/[:.]/g, '-').slice(0, 19) + '.json'; }
  // share sheet where the browser can share files (iOS: AirDrop to the Mac), else a download. Needs a fresh tap.
  async function save(o = RF.DriveBench.last) {
    if (!o) return 'No benchmark yet.';
    const name = fileName(o), blob = new Blob([JSON.stringify(o, null, 1)], { type: 'application/json' });
    try {
      const f = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: name }); return 'Shared ' + name; }
    } catch (e) { if (e && e.name === 'AbortError') return 'Share cancelled.'; }
    const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    return 'Downloaded ' + name;
  }
  function text() {
    const B = RF.DriveAnim && RF.DriveAnim._.V.benchRun; if (!B) return '';
    return 'Benchmark: ' + (B.running ? 'step ' + B.step + '/' + B.total + ' · ' + B.phase + ' (' + Math.round((performance.now() - B.t0) / 1000) + ' s)' : B.phase);
  }
  RF.DriveBench = { clean: () => CLEAN, optHash: (o) => optHash(o), BENCH_VERSION, PROFILE, TIMEDEMO, SCENES, WET, SOAK_OFF, MESH_AB, MESH_AB_FIX, MESH_ARMS, FAR_AB, HOLES_AB, DETAIL_AB, UNDER_AB, LAMP_AB, COMBINED_AB, PASS_AB, RECV_AB, FURN_AB, RAIL_AB, KIT_AB, deviceInfo, FULL, run, soak, meshAB, phone, sizes, objects, fog, FOG, fogText, OBJECTS, objectText, SIZES, sizeRows, sizeText, PHONE, phoneCosts, phoneNoise, heatOf, phoneText, heatProbe, save, text, fileName, last: null };
})();
