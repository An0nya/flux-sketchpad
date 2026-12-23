/* controller.js — the action layer between UI and state (no DOM here).
 *
 * Every user-facing control is one row of CONTROLS: how to read it, how to write it, which modes it
 * applies to, whether it lives under Advanced, and which surface groups its change invalidates.
 * The DOM (ui.js) is generated from this table and calls exactly these setters, and verification
 * check #14 drives the same setters — so "the UI's own path" is literally the same code path.
 *
 * Groups are functions of intent: A = generate(paint, budget, …) · B = stamps · C = profile ·
 * L = lenses.  commit() rebuilds invalidated groups (A only on demand/idle — it is the expensive one).
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const { V } = RF;

  function createStore(scene) {
    const store = {
      scene, reports: { A: null, B: [], C: null, L: {}, feas: null }, version: 0,
      dirty: new Set(), listeners: [], notices: [],
    };
    // auto-solve for the reflector: the user's switch, off while the reflector is cleared (modeA.cleared is intent, so undo / redo carry it)
    let autoA = true;
    Object.defineProperty(store, 'autoA', { enumerable: true, get: () => autoA && !(store.scene.modeA && store.scene.modeA.cleared), set: (v) => { autoA = !!v; } });
    store.on = (fn) => store.listeners.push(fn);
    store.notify = (what) => { store.version++; for (const fn of store.listeners) fn(what); };
    store.notice = (msg) => { store.notices.unshift({ t: Date.now(), msg }); store.notices.length = Math.min(store.notices.length, 8); };
    store.invalidate = (groups) => {
      // SB2 fixed mounting: source edits replace only the bulb parts, then retrace the existing reflector/lens.
      if (groups === srcGroups && fixedSealedBeamSource(store)) { groups = groups.filter((g) => g !== 'A'); store.version++; }
      for (const g of groups || []) { store.dirty.add(g); if (g === 'A') store.version++; }
    };   // version = the token a running solve compares on return
    // Rebuild invalidated groups.  A is regenerated only when forceA (button / idle) or auto.
    store.commit = (opts) => {
      opts = opts || {};
      const sc = store.scene;
      if (sc.modeA && sc.modeA.cleared) { sc.groups.A.surfaces = []; store.dirty.delete('A'); }   // cleared: stays empty until a solve (Rebuild) ends it
      if (store.dirty.has('B')) { const b = RF.ModeB.build(sc); sc.groups.B.surfaces = b.surfaces; store.reports.B = b.reports; store.dirty.delete('B'); }
      if (store.dirty.has('C')) { const c = RF.Profile.build(sc); sc.groups.C.surfaces = c.surfaces; store.reports.C = c.report; store.dirty.delete('C'); }
      if (store.dirty.has('L')) { const l = RF.Lenses.buildAll(sc); sc.groups.L.surfaces = l.surfaces; store.reports.L = l.infos; store.dirty.delete('L'); }
      const waiting = RF.SolverHost && RF.SolverHost.loading() && !RF.Solvers.get(RF.Solvers.wanted(sc));   // boot: the chosen solver is still loading
      if (store.dirty.has('A') && (opts.forceA || (store.autoA && !opts.deferA)) && !waiting && !RF.Solvers.get(RF.Solvers.current(sc)).worker && !(RF.SolveCache && RF.SolveCache.enabled())) regenerateA(store);   // worker solvers: the UI runs them async
      return store;
    };
    return store;
  }
  // Paint mode goes through the solver interface (js/solvers.js): the registered solver makes the
  // geometry, the host verifies it.  reports.A keeps its old shape for the panels: the solver's own
  // extras, overridden by host-verified facts, plus the standard intent and what was solved.
  function regenerateA(store) { return applySolve(store, RF.Solvers.runSync(store.scene)); }
  // loaded solvers run in a worker: resolve to the same report (null if the scene changed meanwhile)
  // isCurrent(): false once a newer solve was requested, so a late result can't overwrite it (or its solver choice)
  // onPreview(msg): the solver's display-only previews (tools.preview), throttled by the worker
  async function regenerateAAsync(store, onProgress, isCurrent, onPreview) {
    const v = store.version, id = RF.Solvers.current(store.scene), r = await RF.Solvers.runAsync(store.scene, null, onProgress, onPreview);
    if (isCurrent && !isCurrent()) return null;
    return store.version === v && RF.Solvers.current(store.scene) === id ? applySolve(store, r) : null;
  }
  // "Use last candidate": a stopped solve's last preview, through the SAME path as a result (the host's verify, then
  // applySolve: envelope / clearance / budget facts and needs.bounces apply).  meta = RF.Solvers.metaOf at solve start.
  function applyCandidate(store, p, meta, note) {
    const out = { surfaces: p.surfaces || [], notes: [note || ('Last preview candidate of ' + meta.id + (p.label ? ' (' + p.label + ')' : '') + ', applied after the solve stopped: not the solver\'s final answer.')] };
    if (p.needs && p.needs.bounces > 0) out.needs = { bounces: p.needs.bounces };
    return applySolve(store, { output: out, facts: RF.Solvers.verify(store.scene, out), meta: Object.assign({}, meta, { candidate: p.label || true }), ms: 0 });
  }
  function applySolve(store, r) {
    const sc = store.scene, out = r.output || {}, f = r.facts, extras = out.extras || {};
    sc.groups.A.surfaces = f.errors.length ? [] : (f.surfaces || out.surfaces);   // f.surfaces: lens elements built into closed bodies (RF.Solvers.verify)
    delete sc.modeA.cleared;
    if (!f.errors.length && f.needsBounces) ensureBounces(store, f.needsBounces, 'the ' + r.meta.id + ' optic needs ' + f.needsBounces + ' interactions per ray (' + (f.parts && f.placed ? 'reflector + lens / shield parts' : f.parts ? 'lens / TIR parts' : 'several reflections') + ')', true);
    sc.solve = r.meta;
    const rep = Object.assign({}, extras, {
      placed: f.placed, parts: f.parts, facts: f, intent: out.intent || null, intentIndex: out.intent ? RF.Solvers.intentIndex(out.intent, sc.target.res) : null,
      solver: r.meta, solveMs: r.ms, fromCache: !!r.fromCache, warnings: (out.notes || []).slice(),
    });
    if (f.dropped !== null) rep.dropped = f.dropped;
    if (f.errors.length) { rep.error = 'Solver ' + r.meta.id + ' returned unusable output: ' + f.errors[0]; rep.ok = false; }
    const v = f.violations;
    if (v.envelope.length) rep.warnings.push(v.envelope.length + ' surface(s) reach outside the envelope (' + v.envelope.slice(0, 3).join(', ') + (v.envelope.length > 3 ? '…' : '') + ').');
    if (v.budget) rep.warnings.push('The solver placed ' + v.budget.placed + ' facets — over your budget of ' + v.budget.budget + '.');
    if (v.keepOut.length) rep.warnings.push(v.keepOut.length + ' surface(s) enter the keep-out around the LED (' + v.keepOut.slice(0, 3).join(', ') + (v.keepOut.length > 3 ? '…' : '') + ').');
    if (f.intentErrors.length) rep.warnings.push('Solver intent is malformed: ' + f.intentErrors[0]);
    store.reports.A = rep;
    store.dirty.delete('A');
    return rep;
  }

  // Raise bounce cap visibly when a preset needs it (never silently)
  function ensureBounces(store, need, why, solved) {
    const sim = store.scene.sim;
    if (sim.bounces < need) {
      store.notice('Bounces raised ' + sim.bounces + ' → ' + need + ': ' + why);
      if (solved) sim.autoBounces = { from: RF.Solvers.baseBounces(store.scene), to: need };   // a solve raised it: the next solve counts from the user's own number, and undo skips the raise
      sim.bounces = need;
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- the control table
  const all = ['A', 'B', 'C', 'D'];
  const srcGroups = ['A', 'B', 'C', 'L'];
  function fixedSealedBeamSource(store) {
    const sc = store.scene, id = 'sealed-beam-v2';
    if (!RF.SealedBeamSource || RF.Solvers.current(sc) !== id) return false;
    const s = RF.Solvers.settingsOf(sc, id);
    if (s.mount !== 'fixed' || !RF.SealedBeamSource.replaceBulb(sc, s)) return false;
    sc.solverSettings = sc.solverSettings || {};
    sc.solverSettings[id] = Object.assign({}, s, RF.SealedBeamSource.poseOf(sc, s));
    const facts = RF.Solvers.verify(sc, { surfaces: sc.groups.A.surfaces });
    if (store.reports.A) { store.reports.A.facts = facts; store.reports.A.solveMs = undefined; }
    ensureBounces(store, RF.SealedBeamSource.isH4(sc.source, s) && s.bulbGlass ? 12 : s.lens === 'none' ? 3 : 8, 'sealed-beam-v2 source assembly / connecting faces.');
    return true;
  }

  function num(id, label, get, set, o) {
    return Object.assign({ id, label, type: 'number', get, set, modes: all, adv: false, groups: [], min: -Infinity, max: Infinity, step: 'any' }, o || {});
  }

  // ---- facet shell helpers (the data is modeC.shell; which cell is selected is store.shellSel = { i, a }, view state, not saved)
  const shellOf = (s) => s.scene.modeC.shell || null;
  const shellShown = (s) => !!(s.scene.modeC.shell && s.scene.modeC.shell.on);
  const cellOf = (s) => { const sh = shellOf(s), c = s.shellSel; return sh && sh.on && c && c.i < sh.nRad && c.a < sh.nAng ? c : null; };
  const cellShown = (s) => shellShown(s) && !!cellOf(s);
  const cellGet = (s, f) => { const c = cellOf(s); return c ? ((shellOf(s).cells[RF.Profile.shellKey(c.i, c.a)] || {})[f] || 0) : 0; };
  function cellSet(s, f, v) {
    const c = cellOf(s); if (!c) return;
    const sh = shellOf(s), key = RF.Profile.shellKey(c.i, c.a), cfg = Object.assign({}, sh.cells[key] || {});
    if (v) cfg[f] = v; else delete cfg[f];
    if (Object.keys(cfg).length) sh.cells[key] = cfg; else delete sh.cells[key];
  }
  // the shell as it is, or as it would start (switched off, from the preset): scripted writes to a shell control create the switched-off shell
  const shellSeed = (s) => s.scene.modeC.shell || Object.assign({ on: false, nRad: 12, nAng: 24, cells: {} }, RF.Profile.shellFromPreset(s.scene.modeC.preset) || { R: 24, k: -1, zv: -12, r1: 45 });
  const shellEnsure = (s) => s.scene.modeC.shell || (s.scene.modeC.shell = shellSeed(s));
  function shellSample(s) { const mc = s.scene.modeC; mc.profile = RF.Profile.shellProfile(mc.shell, mc.preset.n); delete mc.curve; }   // the profile stays the shell's cross-section
  function shellSwitch(s, on) {
    const mc = s.scene.modeC;
    if (!on) { if (mc.shell) mc.shell.on = false; return; }
    if (!mc.shell) {
      const c = RF.Profile.shellFromPreset(mc.preset);
      if (!c) { s.notice('Facet shell: the ' + mc.preset.kind + ' preset is not a single conic. Pick parabola, ellipse or sphere first.'); return; }
      mc.shell = Object.assign({ on: true, nRad: 12, nAng: 24, cells: {} }, c);
    } else mc.shell.on = true;
    shellSample(s);
  }
  function shellCount(s, f, v) {
    const sh = shellEnsure(s);
    v = Math.round(v); if (v === sh[f]) return;
    if (Object.keys(sh.cells).length) s.notice('Facet shell: the ' + (f === 'nRad' ? 'ring' : 'sector') + ' count changed, so the per-cell edits were cleared (undo brings them back).');
    sh[f] = v; sh.cells = {}; s.shellSel = null;
  }
  function shellConic(s, f, v) { const sh = shellEnsure(s); sh[f] = v; if (sh.on) shellSample(s); }
  // anything that rewrites the profile by hand ends the shell (the cells stay in the scene)
  function shellRetire(s, why) { const sh = s.scene.modeC.shell; if (sh && sh.on) { sh.on = false; s.notice('Facet shell turned off: ' + why + ' Its cells are kept; tick it again to bring the shell back.'); } }
  const BRUSH_MODES = ['raise', 'set', 'lower'];
  const BRUSH_HELP = 'Raise: a cell takes the brush level only if that is brighter (the default). Set: a cell becomes exactly the brush level, brighter or darker. Lower: a lit cell takes the brush level only if that is darker; empty cells stay empty.';
  function sel(id, label, options, get, set, o) { return Object.assign(num(id, label, get, set, o), { type: 'select', options }); }
  function chk(id, label, get, set, o) { return Object.assign(num(id, label, get, set, o), { type: 'check' }); }
  const S = (s) => s.scene.source, EN = (s) => s.scene.envelope, TG = (s) => s.scene.target, SIM = (s) => s.scene.sim;

  const CONTROLS = [
    // ---- simulation
    num('rays', 'Rays', (s) => SIM(s).rays, (s, v) => { SIM(s).rays = Math.round(RF.U.clamp(v, 100, 2e7)); }, { section: 'run', min: 100, max: 2e7, step: 100, log: true, help: 'Rays per run (100 – 20,000,000). Big runs render progressively; Refine adds more to a finished run without starting over.' }),
    num('bounces', 'Max bounces', (s) => SIM(s).bounces, (s, v) => { SIM(s).bounces = Math.round(RF.U.clamp(v, 1, 16)); }, { section: 'sim', adv: true, min: 1, max: 16, step: 1, help: 'Surface interactions per ray (default 1, hard cap 16). A ray that meets a surface after its budget is spent is stopped there (occlusion still applies).' }),
    num('floor', 'Energy floor %', (s) => SIM(s).floor * 100, (s, v) => { SIM(s).floor = RF.U.clamp(v, 0, 100) / 100; }, { section: 'sim', adv: true, min: 0, max: 100, step: 0.1, help: 'Rays whose remaining energy drops below this fraction of their initial energy are terminated (counted as "cut").' }),
    num('seed', 'Seed', (s) => SIM(s).seed, (s, v) => { SIM(s).seed = Math.round(v) | 0; }, { section: 'sim', adv: true, min: -2147483647, max: 2147483647, step: 1, help: 'PRNG seed. Same inputs + same seed ⇒ byte-identical grid.' }),
    // ---- source
    sel('src.kind', 'Source type', [['point', 'Point'], ['planar', 'Planar (LED die)'], ['volume', 'Volume (filament)'], ['arc', 'HID arc (optically thin)']], (s) => S(s).kind,
      (s, v) => { const o = S(s); o.kind = v; if (v === 'planar' && !['rect', 'disc'].includes(o.shape)) o.shape = 'rect'; if (v === 'volume' && !['sphere', 'cylinder'].includes(o.shape)) o.shape = 'cylinder'; if (v === 'arc') { o.shape = 'cylinder'; o.dist = 'isotropic'; o.arc = RF.Source.arcParams(o); } if (v === 'volume' && o.dist === 'lambertian') o.dist = 'isotropic'; }, { section: 'source', groups: srcGroups }),
    sel('src.shape', 'Shape', [['rect', 'Rectangle'], ['disc', 'Disc'], ['sphere', 'Sphere'], ['cylinder', 'Cylinder']], (s) => S(s).shape, (s, v) => { S(s).shape = v; }, { section: 'source', groups: srcGroups, show: (s) => !['point', 'arc'].includes(S(s).kind), optionFilter: (s, v) => (S(s).kind === 'planar' ? ['rect', 'disc'] : ['sphere', 'cylinder']).includes(v) }),
    num('src.w', 'Width (mm)', (s) => S(s).w, (s, v) => { S(s).w = Math.max(1e-6, v); }, { section: 'source', groups: srcGroups, min: 0.001, max: 1000, step: 0.1, show: (s) => S(s).kind === 'planar' && S(s).shape === 'rect' }),
    num('src.h', 'Height (mm)', (s) => S(s).h, (s, v) => { S(s).h = Math.max(1e-6, v); }, { section: 'source', groups: srcGroups, min: 0.001, max: 1000, step: 0.1, show: (s) => S(s).kind === 'planar' && S(s).shape === 'rect' }),
    num('src.radius', 'Radius (mm)', (s) => S(s).radius, (s, v) => { S(s).radius = Math.max(1e-6, v); }, { section: 'source', groups: srcGroups, min: 0.001, max: 1000, step: 0.1, show: (s) => !['point', 'arc'].includes(S(s).kind) && S(s).shape !== 'rect' }),
    num('src.length', 'Length (mm)', (s) => S(s).length, (s, v) => { S(s).length = Math.max(1e-6, v); }, { section: 'source', groups: srcGroups, min: 0.001, max: 1000, step: 0.1, show: (s) => S(s).kind === 'volume' && S(s).shape === 'cylinder' }),
    num('src.arc.gap', 'Electrode gap (mm)', (s) => S(s).length, (s, v) => { S(s).length = v; }, { section: 'source', groups: srcGroups, min: 0.1, max: 100, step: 0.05, show: (s) => S(s).kind === 'arc', help: 'Nominal c = 4.2 mm in R99 DxS/5 and DxR/5. Production tolerances are electrode-tip regions, not a simple ± gap tolerance.' }),
    num('src.arc.bow', 'Arc bow upward (mm)', (s) => RF.Source.arcParams(S(s)).bow, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).bow = v; }, { section: 'source', groups: srcGroups, min: 0, max: 10, step: 0.05, show: (s) => S(s).kind === 'arc', help: 'Arc shape / bulb geometry: tuning, unverified. FWHM is the full width at half maximum brightness. Bow follows world up, independent of axial or transverse mounting.' }),
    num('src.arc.fwhm', 'Arc cross-section FWHM (mm)', (s) => RF.Source.arcParams(S(s)).fwhm, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).fwhm = v; }, { section: 'source', groups: srcGroups, min: 0.01, max: 10, step: 0.05, show: (s) => S(s).kind === 'arc', help: 'Arc shape / bulb geometry: tuning, unverified. FWHM is the full width at half maximum brightness. Bow follows world up, independent of axial or transverse mounting.' }),
    num('src.arc.hot', 'Electrode tip brightness boost', (s) => RF.Source.arcParams(S(s)).hot, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).hot = v; }, { section: 'source', groups: srcGroups, min: 0, max: 20, step: 0.1, show: (s) => S(s).kind === 'arc', help: 'Arc shape / bulb geometry: tuning, unverified. FWHM is the full width at half maximum brightness. Bow follows world up, independent of axial or transverse mounting.' }),
    num('src.arc.tipWidth', 'Tip bright region length (mm)', (s) => RF.Source.arcParams(S(s)).tipWidth, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).tipWidth = v; }, { section: 'source', groups: srcGroups, min: 0.01, max: 10, step: 0.05, show: (s) => S(s).kind === 'arc', help: 'Arc shape / bulb geometry: tuning, unverified. FWHM is the full width at half maximum brightness. Bow follows world up, independent of axial or transverse mounting.' }),
    num('src.arc.tubeRadius', 'Quartz inner radius (mm)', (s) => RF.Source.arcParams(S(s)).tubeRadius, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).tubeRadius = v; }, { section: 'source', groups: srcGroups, min: 0.1, max: 100, step: 0.1, show: (s) => S(s).kind === 'arc', help: 'Arc shape / bulb geometry: tuning, unverified. FWHM is the full width at half maximum brightness. Bow follows world up, independent of axial or transverse mounting.' }),
    num('src.arc.wall', 'Quartz wall (mm)', (s) => RF.Source.arcParams(S(s)).wall, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).wall = v; }, { section: 'source', groups: srcGroups, min: 0.01, max: 10, step: 0.05, show: (s) => S(s).kind === 'arc', help: 'Arc shape / bulb geometry: tuning, unverified. FWHM is the full width at half maximum brightness. Bow follows world up, independent of axial or transverse mounting.' }),
    num('src.arc.tubeLength', 'Quartz inner length (mm)', (s) => RF.Source.arcParams(S(s)).tubeLength, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).tubeLength = v; }, { section: 'source', groups: srcGroups, min: 0.1, max: 200, step: 0.1, show: (s) => S(s).kind === 'arc', help: 'Arc shape / bulb geometry: tuning, unverified. FWHM is the full width at half maximum brightness. Bow follows world up, independent of axial or transverse mounting.' }),
    num('src.arc.index', 'Quartz refractive index', (s) => RF.Source.arcParams(S(s)).index, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).index = v; }, { section: 'source', groups: srcGroups, min: 1, max: 3, step: 0.01, show: (s) => S(s).kind === 'arc', help: 'Arc shape / bulb geometry: tuning, unverified. FWHM is the full width at half maximum brightness. Bow follows world up, independent of axial or transverse mounting.' }),
    num('src.arc.stripeRadius', 'Outer bulb shading radius (mm)', (s) => RF.Source.arcParams(S(s)).stripeRadius, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).stripeRadius = v; }, { section: 'source', groups: srcGroups, min: 0.1, max: 200, step: 0.1, show: (s) => S(s).kind === 'arc', help: 'Arc shape / bulb geometry: tuning, unverified. FWHM is the full width at half maximum brightness. Bow follows world up, independent of axial or transverse mounting.' }),
    num('src.arc.stripeWidth', 'Each stripe angular width (°)', (s) => RF.Source.arcParams(S(s)).stripeWidth, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).stripeWidth = v; }, { section: 'source', groups: srcGroups, min: 0, max: 80, step: 1, show: (s) => S(s).kind === 'arc', help: 'Arc shape / bulb geometry: tuning, unverified. FWHM is the full width at half maximum brightness. Bow follows world up, independent of axial or transverse mounting.' }),
    num('src.arc.stripeAngle', 'Stripe angle about arc (°)', (s) => RF.Source.arcParams(S(s)).stripeAngle, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).stripeAngle = v; }, { section: 'source', groups: srcGroups, min: -360, max: 360, step: 1, show: (s) => S(s).kind === 'arc', help: 'Arc shape / bulb geometry: tuning, unverified. FWHM is the full width at half maximum brightness. Bow follows world up, independent of axial or transverse mounting.' }),
    chk('src.arc.tube', 'Refract through quartz arc tube', (s) => RF.Source.arcParams(S(s)).tube, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).tube = !!v; }, { section: 'source', groups: srcGroups, show: (s) => S(s).kind === 'arc', help: 'Lossless hollow quartz ellipsoid (Snell + TIR, no Fresnel), or two opposing black bands on an outer cylinder. Rated lumens are outside the bulb; blocked rays are resampled to avoid subtracting the coating loss twice. Geometry is tuning, unverified.' }),
    chk('src.arc.stripes', 'R-type outer bulb shading stripes', (s) => RF.Source.arcParams(S(s)).stripes, (s, v) => { (S(s).arc = RF.Source.arcParams(S(s))).stripes = !!v; }, { section: 'source', groups: srcGroups, show: (s) => S(s).kind === 'arc', help: 'Lossless hollow quartz ellipsoid (Snell + TIR, no Fresnel), or two opposing black bands on an outer cylinder. Rated lumens are outside the bulb; blocked rays are resampled to avoid subtracting the coating loss twice. Geometry is tuning, unverified.' }),
    sel('src.arc.mount', 'Arc mounting', [['axial', 'Axial (along optical axis +x)'], ['transverse', 'Side-entry (across optical axis +y)'], ['custom', 'Custom axis']], (s) => Math.abs(RF.V.norm(S(s).axis)[0]) > 0.999 ? 'axial' : Math.abs(RF.V.norm(S(s).axis)[1]) > 0.999 ? 'transverse' : 'custom', (s, v) => { if (v !== 'custom') S(s).axis = v === 'axial' ? [1, 0, 0] : [0, 1, 0]; }, { section: 'source', groups: srcGroups, show: (s) => S(s).kind === 'arc' }),
    num('src.domeR', 'Dome radius (mm, 0 = none)', (s) => (S(s).dome ? S(s).dome.r : 0), (s, v) => { if (v > 0) { const d = S(s).dome = Object.assign({ n: 1.41, z: 0 }, S(s).dome || {}, { r: v }); d.z = RF.U.clamp(d.z, -0.95 * v, 0.95 * v); } else delete S(s).dome; }, { section: 'source', groups: srcGroups, min: 0, max: 100, step: 0.1, show: (s) => S(s).kind === 'planar', help: 'A silicone dome over the die, traced for real: refraction, total internal reflection, Fresnel reflection, and light recycled off the base. The optics see the die magnified (× n for a die at the dome centre); solvers plan with that apparent emitter.' }),
    num('src.domeN', 'Dome index n', (s) => (S(s).dome ? S(s).dome.n : 1.41), (s, v) => { if (S(s).dome) S(s).dome.n = RF.U.clamp(v, 1.0001, 3); }, { section: 'source', groups: srcGroups, min: 1, max: 3, step: 0.01, show: (s) => S(s).kind === 'planar' && !!S(s).dome, help: 'Silicone ≈ 1.41 (methyl) – 1.53 (phenyl); PMMA 1.49; glass 1.5.' }),
    num('src.domeZ', 'Dome centre above die (mm)', (s) => (S(s).dome ? S(s).dome.z || 0 : 0), (s, v) => { if (S(s).dome) S(s).dome.z = RF.U.clamp(v, -0.95 * S(s).dome.r, 0.95 * S(s).dome.r); }, { section: 'source', groups: srcGroups, min: -100, max: 100, step: 0.05, show: (s) => S(s).kind === 'planar' && !!S(s).dome, help: '0 = a hemisphere centred on the die (magnification n). Above the die (> 0): more than a hemisphere, a bigger image and a narrower beam.' }),
    sel('src.emission', 'Emits from', [['volume', 'its volume (glowing gas, arc, tube)'], ['surface', 'its surface (opaque coil)']], (s) => S(s).emission || 'volume', (s, v) => { S(s).emission = v; }, { section: 'source', groups: srcGroups, show: (s) => S(s).kind === 'volume', help: 'Volume: light from every point inside, directions set by Distribution (an optically thin glow). Surface: an opaque body with a Lambertian skin (a tightly wound filament): as bright as its projected area, so a coil is dark end-on.' }),
    sel('src.dist', 'Distribution', [['lambertian', 'Lambertian'], ['gaussian', 'Gaussian'], ['cone', 'Uniform cone'], ['isotropic', 'Isotropic']], (s) => S(s).dist, (s, v) => { S(s).dist = v; }, { section: 'source', groups: srcGroups, show: (s) => S(s).kind !== 'arc' && !(S(s).kind === 'volume' && S(s).emission === 'surface') }),
    num('src.sigma', 'Gaussian σ (°)', (s) => S(s).sigma, (s, v) => { S(s).sigma = RF.U.clamp(v, 0.5, 180); }, { section: 'source', groups: srcGroups, min: 0.5, max: 180, step: 0.5, show: (s) => S(s).dist === 'gaussian' }),
    num('src.half', 'Cone half-angle (°)', (s) => S(s).halfAngle, (s, v) => { S(s).halfAngle = RF.U.clamp(v, 0.5, 180); }, { section: 'source', groups: srcGroups, min: 0.5, max: 180, step: 0.5, show: (s) => S(s).dist === 'cone' }),
    num('src.az', 'Axis azimuth (°)', (s) => V.toAzEl(S(s).axis)[0], (s, v) => { const e = V.toAzEl(S(s).axis)[1]; S(s).axis = V.fromAzEl(v, e); }, { section: 'source', groups: srcGroups, min: -180, max: 180, step: 1, help: 'Emission axis, any 3D direction (also draggable in the scene: grab the arrow tip).' }),
    num('src.el', 'Axis elevation (°)', (s) => V.toAzEl(S(s).axis)[1], (s, v) => { const a = V.toAzEl(S(s).axis)[0]; S(s).axis = V.fromAzEl(a, RF.U.clamp(v, -90, 90)); }, { section: 'source', groups: srcGroups, min: -90, max: 90, step: 1 }),
    num('src.roll', 'Roll (°)', (s) => S(s).roll || 0, (s, v) => { S(s).roll = v; }, { section: 'source', adv: true, groups: srcGroups, min: -360, max: 360, step: 1 }),
    num('src.x', 'Position x', (s) => S(s).pos[0], (s, v) => { S(s).pos[0] = v; }, { section: 'source', adv: true, groups: srcGroups, min: -10000, max: 10000, step: 0.5 }),
    num('src.y', 'Position y', (s) => S(s).pos[1], (s, v) => { S(s).pos[1] = v; }, { section: 'source', adv: true, groups: srcGroups, min: -10000, max: 10000, step: 0.5 }),
    num('src.z', 'Position z', (s) => S(s).pos[2], (s, v) => { S(s).pos[2] = v; }, { section: 'source', adv: true, groups: srcGroups, min: -10000, max: 10000, step: 0.5 }),
    num('src.power', 'Power (lm)', (s) => S(s).power, (s, v) => { S(s).power = Math.max(1e-9, v); }, { section: 'source', adv: true, min: 0.001, max: 1e7, step: 10 }),
    // optional: blank = unset (the light renders white). Presets fill it on apply (js/cct.js); legacy scenes never have it.
    num('src.cct', 'Colour temperature (K)', (s) => S(s).cct, (s, v) => { if (v > 0) S(s).cct = Math.round(v); else delete S(s).cct; S(s).cctManual = true; }, { section: 'source', adv: true, blankUnset: true, viewOnly: true, groups: srcGroups, min: 1667, max: 25000, step: 100, help: 'Tints the Drive view lamps toward this colour temperature (brightness unchanged). Blank = unset, white. LED presets fill it from their stated K; halogen 3200 K and HID 4200 K are assumed.' }),
    num('src.duv', 'Tint (Duv, + green / - pink)', (s) => S(s).duv, (s, v) => { if (v > 0 || v < 0) S(s).duv = v; else delete S(s).duv; S(s).duvManual = true; }, { section: 'source', adv: true, blankUnset: true, viewOnly: true, groups: srcGroups, min: -0.05, max: 0.05, step: 0.001, help: 'Shifts the lamp colour off the black-body line: + greener, - pinker (magenta). Needs a colour temperature (Colour temperature, above); with none the lamp stays white. Blank = unset. Only the YLX N3535B preset sets a value (0.0189, from koef3).' }),
    // ---- envelope
    sel('env.shape', 'Envelope', [['box', 'Box'], ['cylinder', 'Cylinder'], ['ellipsoid', 'Ellipsoid']], (s) => EN(s).shape, (s, v) => { EN(s).shape = v; }, { section: 'envelope', groups: ['A', 'B'] }),
    sel('env.axis', 'Cylinder axis', [['0', 'x'], ['1', 'y'], ['2', 'z']], (s) => String(EN(s).axis), (s, v) => { EN(s).axis = +v; }, { section: 'envelope', groups: ['A', 'B'], show: (s) => EN(s).shape === 'cylinder' }),
    num('env.keep', 'LED clearance (mm)', (s) => EN(s).keepOut, (s, v) => { EN(s).keepOut = RF.U.clamp(v, 0, RF.State.CLEAR_MAX); }, { section: 'envelope', groups: ['A', 'B'], min: 0, max: RF.State.CLEAR_MAX, step: 0.1, help: 'Hard clearance around the emitter (LED dome / package / board): no surface may come closer. Checked by the app, whatever the solver. To keep facets farther away for sharper images, use the solver\u2019s Min facet distance.' }),
    num('env.hx', 'Half-size x', (s) => EN(s).half[0], (s, v) => { EN(s).half[0] = Math.max(1e-6, v); }, { section: 'envelope', adv: true, groups: ['A', 'B'], min: 0.001, max: 10000, step: 1 }),
    num('env.hy', 'Half-size y', (s) => EN(s).half[1], (s, v) => { EN(s).half[1] = Math.max(1e-6, v); }, { section: 'envelope', adv: true, groups: ['A', 'B'], min: 0.001, max: 10000, step: 1 }),
    num('env.hz', 'Half-size z', (s) => EN(s).half[2], (s, v) => { EN(s).half[2] = Math.max(1e-6, v); }, { section: 'envelope', adv: true, groups: ['A', 'B'], min: 0.001, max: 10000, step: 1 }),
    num('env.cx', 'Centre x', (s) => EN(s).center[0], (s, v) => { EN(s).center[0] = v; }, { section: 'envelope', adv: true, groups: ['A', 'B'], min: -10000, max: 10000, step: 1 }),
    num('env.cy', 'Centre y', (s) => EN(s).center[1], (s, v) => { EN(s).center[1] = v; }, { section: 'envelope', adv: true, groups: ['A', 'B'], min: -10000, max: 10000, step: 1 }),
    num('env.cz', 'Centre z', (s) => EN(s).center[2], (s, v) => { EN(s).center[2] = v; }, { section: 'envelope', adv: true, groups: ['A', 'B'], min: -10000, max: 10000, step: 1 }),
    // ---- target
    num('tgt.dist', 'Target distance (mm)', (s) => TG(s).distance, (s, v) => { TG(s).distance = Math.max(targetFloor(s.scene), v); }, { section: 'target', groups: ['A', 'B', 'C', 'L'], min: 1, max: 1000000, step: 10, help: 'Also draggable in the scene (the handle at the target centre).' }),
    num('tgt.size', 'Target width (mm)', (s) => TG(s).size, (s, v) => { TG(s).size = Math.max(1e-6, v); }, { section: 'target', groups: ['A', 'B'], min: 1, max: 1000000, step: 10 }),
    num('tgt.tiltX', 'Tilt about u (°)', (s) => TG(s).tiltX, (s, v) => { TG(s).tiltX = RF.U.clamp(v, -89, 89); }, { section: 'target', groups: ['A', 'B'], min: -89, max: 89, step: 1 }),
    num('tgt.tiltY', 'Tilt about v (°)', (s) => TG(s).tiltY, (s, v) => { TG(s).tiltY = RF.U.clamp(v, -89, 89); }, { section: 'target', groups: ['A', 'B'], min: -89, max: 89, step: 1 }),
    chk('tgt.linked', 'Aim point moves with target', (s) => TG(s).linked !== false, (s, v) => { const t = TG(s); if (!v && t.linked !== false) t.aim = [t.distance, 0, 0]; t.linked = !!v; }, { section: 'target', groups: ['A', 'B', 'C', 'L'], help: 'Unlink to move the target plane without moving the optical target point the facets aim at (the design stays focused at the aim point).' }),
    num('aim.x', 'Aim x', (s) => RF.Engine.aimPoint(TG(s))[0], (s, v) => { TG(s).aim[0] = v; }, { section: 'target', groups: ['A', 'B', 'C', 'L'], min: -1000000, max: 1000000, step: 10, show: (s) => TG(s).linked === false }),
    num('aim.y', 'Aim y', (s) => RF.Engine.aimPoint(TG(s))[1], (s, v) => { TG(s).aim[1] = v; }, { section: 'target', groups: ['A', 'B', 'C', 'L'], min: -1000000, max: 1000000, step: 10, show: (s) => TG(s).linked === false }),
    num('aim.z', 'Aim z', (s) => RF.Engine.aimPoint(TG(s))[2], (s, v) => { TG(s).aim[2] = v; }, { section: 'target', groups: ['A', 'B', 'C', 'L'], min: -1000000, max: 1000000, step: 10, show: (s) => TG(s).linked === false }),
    num('tgt.res', 'Paint grid', (s) => TG(s).res, (s, v) => setResolution(s, Math.round(RF.U.clamp(v, 10, 200))), { section: 'heatmap', min: 10, max: 200, step: 1, help: 'Paint / design grid N×N (default 50, up to 200). The simulation has its own grid.' }),
    num('sim.res', 'Sim grid', (s) => SIM(s).res, (s, v) => { SIM(s).res = Math.round(RF.U.clamp(v, 10, 1000)); }, { section: 'heatmap', min: 10, max: 1000, step: 10, help: 'Simulation accumulator N×N (10–1000). Every statistic is computed on this grid.' }),
    chk('sim.autoRes', 'Auto sim grid', (s) => !!SIM(s).autoRes, (s, v) => { SIM(s).autoRes = !!v; }, { section: 'heatmap', help: 'Pick the sim grid for ~50 rays per lit cell, from a 4,000-ray pilot.' }),
    // ---- Mode A
    num('A.budget', 'Facet budget', (s) => s.scene.modeA.budget, (s, v) => { s.scene.modeA.budget = Math.round(RF.U.clamp(v, 1, 2000)); }, { primary: true, section: 'modeA', modes: ['A', 'D'], groups: ['A'], min: 1, max: 2000, step: 1, help: 'How many segments you are willing to make. Everything else (search resolution etc.) is derived.' }),
    num('A.minDist', 'Min facet distance (mm)', (s) => s.scene.modeA.minDistance || 0, (s, v) => { s.scene.modeA.minDistance = Math.max(0, v); }, { section: 'modeA', modes: ['A', 'D'], groups: ['A'], min: 0, max: 1000, step: 0.5, help: 'Solver preference: facets at least this far from the LED. Farther ⇒ sharper images; nearer ⇒ more light caught in tight corners. 0 = let the solver use the whole envelope.' }),
    sel('A.type', 'Facets', [['curved', 'Curved (tile size solved)'], ['flat', 'Flat (tile locked to footprint)']], (s) => s.scene.modeA.facetType, (s, v) => { s.scene.modeA.facetType = v; }, { primary: true, section: 'modeA', modes: ['A', 'D'], groups: ['A'] }),
    num('A.refl', 'Mirror reflectivity', (s) => s.scene.modeA.reflectivity, (s, v) => { s.scene.modeA.reflectivity = RF.U.clamp(v, 0, 1); }, { section: 'modeA', modes: ['A', 'D'], groups: ['A'], min: 0, max: 1, step: 0.01 }),
    num('A.req', 'Required delivered flux %', (s) => s.scene.modeA.requiredFlux, (s, v) => { s.scene.modeA.requiredFlux = RF.U.clamp(v, 0, 100); }, { section: 'modeA', modes: ['A', 'D'], adv: true, min: 0, max: 100, step: 1, help: '0 = shape only. Otherwise the feasibility report checks this absolute level against what the envelope can intercept.' }),
    num('A.brush', 'Brush size (cells)', (s) => s.scene.modeA.brush.size, (s, v) => { s.scene.modeA.brush.size = RF.U.clamp(v, 0.5, 20); }, { section: 'heatmap', modes: ['A', 'D'], min: 0.5, max: 20, step: 0.5 }),
    num('A.strength', 'Brush level', (s) => s.scene.modeA.brush.strength, (s, v) => { s.scene.modeA.brush.strength = RF.U.clamp(v, 0.05, 1); }, { section: 'heatmap', modes: ['A', 'D'], min: 0.05, max: 1, step: 0.05 }),
    sel('A.brushMode', 'Brush mode', [['raise', 'Raise (only brightens)'], ['set', 'Set (exact level)'], ['lower', 'Lower (only darkens)']], (s) => s.scene.modeA.brush.mode, (s, v) => { if (BRUSH_MODES.includes(v)) s.scene.modeA.brush.mode = v; }, { section: 'heatmap', modes: ['A', 'D'], help: BRUSH_HELP }),
    chk('A.erase', 'Erase', (s) => !!s.scene.modeA.brush.erase, (s, v) => { s.scene.modeA.brush.erase = !!v; }, { section: 'heatmap', modes: ['A', 'D'] }),
    // ---- Mode B (selected stamp)
    num('B.scale', 'Tile scale (mm)', (s) => selStamp(s) ? selStamp(s).scale : s.scene.modeB.defaultScale, (s, v) => { const st = selStamp(s); if (st) st.scale = Math.max(1e-6, v); else s.scene.modeB.defaultScale = Math.max(1e-6, v); }, { primary: true, section: 'modeB', modes: ['B'], groups: ['B'], min: 1, max: 5000, step: 1, help: 'Range clamps to what this facet can physically paint (reason shown below).' }),
    sel('B.type', 'Facet', [['curved', 'Curved (curvature sets size)'], ['flat', 'Flat (size sets size)']], (s) => (selStamp(s) ? selStamp(s).facetType : s.scene.modeB.facetType), (s, v) => { const st = selStamp(s); if (st) st.facetType = v; else s.scene.modeB.facetType = v; }, { primary: true, section: 'modeB', modes: ['B'], groups: ['B'] }),
    num('B.ap', 'Facet half-angle (°)', (s) => (selStamp(s) ? selStamp(s).apDeg : 10), (s, v) => { const st = selStamp(s); if (st) st.apDeg = RF.U.clamp(v, 0.2, 30); }, { section: 'modeB', modes: ['B'], groups: ['B'], min: 0.2, max: 30, step: 0.2, show: (s) => selStamp(s) && selStamp(s).facetType === 'curved', help: 'Angular size of a curved facet as seen from the source (sets its flux).' }),
    sel('B.dir', 'Direction', [['auto', 'Auto (brightest free direction)'], ['manual', 'Manual (picker)']], (s) => (selStamp(s) ? selStamp(s).dirMode : 'auto'), (s, v) => { const st = selStamp(s); if (st) st.dirMode = v; }, { section: 'modeB', modes: ['B'], groups: ['B'], show: (s) => !!selStamp(s) }),
    // ---- Mode C
    sel('C.preset', 'Preset', [['parabola', 'Parabola (focus at source)'], ['ellipse', 'Ellipse (2nd focus on axis)'], ['cpc', 'CPC collimator'], ['cone', 'Cone'], ['sphere', 'Sphere (retro)'], ['flat', 'Flat disc']], (s) => s.scene.modeC.preset.kind, (s, v) => { s.scene.modeC.preset.kind = v; applyPreset(s); }, { section: 'modeC', modes: ['C'], groups: ['C'] }),
    num('C.f', 'Focal length (mm)', (s) => s.scene.modeC.preset.f, (s, v) => { s.scene.modeC.preset.f = Math.max(0.01, v); applyPreset(s); }, { primary: true, section: 'modeC', modes: ['C'], groups: ['C'], min: 0.01, max: 10000, step: 0.5, show: (s) => ['parabola', 'ellipse', 'flat'].includes(s.scene.modeC.preset.kind) }),
    num('C.rim', 'Rim radius (mm)', (s) => s.scene.modeC.preset.rim, (s, v) => { s.scene.modeC.preset.rim = Math.max(0.01, v); applyPreset(s); }, { section: 'modeC', modes: ['C'], groups: ['C'], min: 0.01, max: 10000, step: 0.5, show: (s) => s.scene.modeC.preset.kind !== 'cpc' }),
    num('C.depth', 'Focus separation (mm)', (s) => s.scene.modeC.preset.depth, (s, v) => { s.scene.modeC.preset.depth = Math.max(0.01, v); applyPreset(s); }, { section: 'modeC', modes: ['C'], groups: ['C'], min: 0.01, max: 10000, step: 1, show: (s) => ['ellipse', 'cone'].includes(s.scene.modeC.preset.kind) }),
    num('C.theta', 'Angle (°)', (s) => s.scene.modeC.preset.theta, (s, v) => { s.scene.modeC.preset.theta = RF.U.clamp(v, 1, 170); applyPreset(s); }, { section: 'modeC', modes: ['C'], groups: ['C'], min: 1, max: 170, step: 1, show: (s) => ['cpc', 'cone', 'sphere'].includes(s.scene.modeC.preset.kind), help: 'CPC: acceptance half-angle. Cone: wall angle. Sphere: cap span.' }),
    num('C.a1', 'Small aperture radius (mm)', (s) => s.scene.modeC.preset.a1 || 2, (s, v) => { s.scene.modeC.preset.a1 = Math.max(0.01, v); applyPreset(s); }, { section: 'modeC', modes: ['C'], groups: ['C'], min: 0.01, max: 10000, step: 0.1, show: (s) => ['cpc', 'cone'].includes(s.scene.modeC.preset.kind) }),
    num('C.n', 'Profile segments', (s) => s.scene.modeC.preset.n, (s, v) => { s.scene.modeC.preset.n = Math.round(RF.U.clamp(v, 1, 400)); applyPreset(s); }, { section: 'modeC', modes: ['C'], groups: ['C'], min: 1, max: 400, step: 1, help: 'Facets along the profile (rings after revolving).' }),
    sel('C.sweep', 'Sweep', [['revolve', 'Revolve (dish / cup)'], ['extrude', 'Extrude (trough)']], (s) => s.scene.modeC.sweep, (s, v) => { s.scene.modeC.sweep = v; }, { primary: true, section: 'modeC', modes: ['C'], groups: ['C'] }),
    num('C.len', 'Extrude length (mm)', (s) => s.scene.modeC.extrudeLength, (s, v) => { s.scene.modeC.extrudeLength = Math.max(0.01, v); }, { section: 'modeC', modes: ['C'], groups: ['C'], min: 0.01, max: 10000, step: 1, show: (s) => s.scene.modeC.sweep === 'extrude' }),
    num('C.az', 'Azimuthal facets (0 = smooth)', (s) => s.scene.modeC.azSegments, (s, v) => { s.scene.modeC.azSegments = Math.round(RF.U.clamp(v, 0, 360)); }, { section: 'modeC', modes: ['C'], groups: ['C'], min: 0, max: 360, step: 1, show: (s) => s.scene.modeC.sweep === 'revolve' }),
    sel('C.axis', 'Sweep axis', [['aim', 'Source → aim point'], ['source', 'Source emission axis'], ['x', 'World x'], ['y', 'World y'], ['z', 'World z']], (s) => s.scene.modeC.axisMode, (s, v) => { s.scene.modeC.axisMode = v; }, { section: 'modeC', modes: ['C'], groups: ['C'] }),
    chk('C.mirror', 'Mirror copy', (s) => s.scene.modeC.mirror, (s, v) => { s.scene.modeC.mirror = !!v; }, { section: 'modeC', modes: ['C'], groups: ['C'] }),
    chk('C.flip', 'Flip facing', (s) => s.scene.modeC.flipFacing, (s, v) => { s.scene.modeC.flipFacing = !!v; }, { section: 'modeC', modes: ['C'], groups: ['C'] }),
    chk('C.rev', 'Reverse axis', (s) => s.scene.modeC.reverseAxis, (s, v) => { s.scene.modeC.reverseAxis = !!v; }, { section: 'modeC', modes: ['C'], groups: ['C'] }),
    // ---- facet shell (js/profile.js shellBuild): one conic cut into ring x sector cells, each cell editable
    chk('C.shell', 'Facet shell (ring × sector cells)', (s) => !!(s.scene.modeC.shell && s.scene.modeC.shell.on), (s, v) => shellSwitch(s, !!v), { primary: true, section: 'modeC', modes: ['C'], groups: ['C'], help: 'Cuts one conic mirror into rings × sectors, each cell its own surface that you can tilt or refocus. With every cell at 0 it traces the same as the plain conic. Needs a reflecting, un-mirrored, un-flipped revolve. Edits made to the shape in the Editor, or switching to a preset that is not a conic, turn it off (the cells are kept).' }),
    num('C.shNr', 'Rings', (s) => shellSeed(s).nRad, (s, v) => shellCount(s, 'nRad', v), { section: 'modeC', modes: ['C'], groups: ['C'], min: 1, max: 32, step: 1, show: shellShown, help: 'Equal steps in radius. Changing the ring or sector count clears the per-cell edits (undo brings them back).' }),
    num('C.shNa', 'Sectors', (s) => shellSeed(s).nAng, (s, v) => shellCount(s, 'nAng', v), { section: 'modeC', modes: ['C'], groups: ['C'], min: 3, max: 72, step: 1, show: shellShown }),
    num('C.shR', 'Shell vertex radius R (mm)', (s) => shellSeed(s).R, (s, v) => shellConic(s, 'R', Math.max(0.01, v)), { section: 'modeC', modes: ['C'], groups: ['C'], min: 0.01, max: 100000, step: 0.5, show: shellShown, help: 'The shell is x²+y²+(1+k)(z−zv)² = 2R(z−zv) about the sweep axis, z from the source. Parabola preset: R = 2f, k = −1, zv = −f. The preset controls above rewrite these.' }),
    num('C.shK', 'Conic constant k', (s) => shellSeed(s).k, (s, v) => shellConic(s, 'k', v), { section: 'modeC', modes: ['C'], groups: ['C'], min: -50, max: 50, step: 0.05, show: shellShown, help: '0 sphere, −1 paraboloid, between −1 and 0 an ellipsoid, below −1 a hyperboloid.' }),
    num('C.shZv', 'Shell vertex z (mm)', (s) => shellSeed(s).zv, (s, v) => shellConic(s, 'zv', v), { section: 'modeC', modes: ['C'], groups: ['C'], min: -10000, max: 10000, step: 0.5, show: shellShown }),
    num('C.shRim', 'Shell rim radius (mm)', (s) => shellSeed(s).r1, (s, v) => shellConic(s, 'r1', Math.max(0.01, v)), { section: 'modeC', modes: ['C'], groups: ['C'], min: 0.01, max: 100000, step: 0.5, show: shellShown }),
    num('C.cdv', 'Cell focus (1/m)', (s) => cellGet(s, 'dv'), (s, v) => cellSet(s, 'dv', v), { section: 'modeC', modes: ['C'], groups: ['C'], min: -1000, max: 1000, step: 0.5, show: cellShown, help: 'Adds focusing power to the selected cell: the reflected beam’s vergence changes by this much (+ converges, − diverges). 1 per m = a focus 1 m away from a collimated cell. 0 = on the shell.' }),
    num('C.cth', 'Cell aim, outward (°)', (s) => cellGet(s, 'dTheta'), (s, v) => cellSet(s, 'dTheta', v), { section: 'modeC', modes: ['C'], groups: ['C'], min: -30, max: 30, step: 0.1, show: cellShown, help: 'Turns the selected cell’s reflected beam away from the axis (+) or toward it (−). The cell’s normal tilts by half.' }),
    num('C.cph', 'Cell aim, around (°)', (s) => cellGet(s, 'dPhi'), (s, v) => cellSet(s, 'dPhi', v), { section: 'modeC', modes: ['C'], groups: ['C'], min: -30, max: 30, step: 0.1, show: cellShown, help: 'Turns the selected cell’s reflected beam sideways, toward increasing sector number (+).' }),
    sel('C.inter', 'Profile is', [['reflect', 'Reflector'], ['refract', 'Refractor (lens)'], ['absorb', 'Absorber']], (s) => s.scene.modeC.interaction, (s, v) => { s.scene.modeC.interaction = v; if (v === 'refract') ensureBounces(s, 2, 'a refracting profile needs an entry and an exit interaction.'); }, { section: 'modeC', modes: ['C'], groups: ['C'] }),
    num('C.refl', 'Reflectivity', (s) => s.scene.modeC.reflectivity, (s, v) => { s.scene.modeC.reflectivity = RF.U.clamp(v, 0, 1); }, { section: 'modeC', modes: ['C'], groups: ['C'], min: 0, max: 1, step: 0.01, show: (s) => s.scene.modeC.interaction === 'reflect' }),
    num('C.ior', 'Index of refraction', (s) => s.scene.modeC.ior, (s, v) => { s.scene.modeC.ior = RF.U.clamp(v, 1, 4); }, { section: 'modeC', modes: ['C'], groups: ['C'], min: 1, max: 4, step: 0.01, show: (s) => s.scene.modeC.interaction === 'refract' }),
    num('C.T', 'Fresnel transmission', (s) => s.scene.modeC.fresnelT, (s, v) => { s.scene.modeC.fresnelT = RF.U.clamp(v, 0, 1); }, { section: 'modeC', modes: ['C'], groups: ['C'], min: 0, max: 1, step: 0.01, show: (s) => s.scene.modeC.interaction === 'refract', help: 'Per-interface transmitted fraction (Fresnel reflection loss) — separate from the index.' }),
  ];
  const BY_ID = {}; for (const c of CONTROLS) BY_ID[c.id] = c;

  function selStamp(s) { const id = s.scene.modeB.selected; return s.scene.modeB.stamps.find((t) => t.id === id) || null; }
  function applyPreset(s) {
    const mc = s.scene.modeC;
    mc.profile = RF.Profile.presetProfile(mc.preset, s.scene); delete mc.curve;
    if (mc.shell && mc.shell.on) {                       // a facet shell follows the preset while it describes a conic
      const c = RF.Profile.shellFromPreset(mc.preset);
      if (c) { Object.assign(mc.shell, c); shellSample(s); } else shellRetire(s, 'the ' + mc.preset.kind + ' preset is not a single conic.');
    }
    if (mc.preset.kind === 'cpc') ensureBounces(s, 4, 'a CPC needs several wall bounces.');
  }
  function setResolution(s, res) {
    const t = s.scene.target, old = t.res, p = s.scene.modeA.paint;
    if (res === old) return;
    const np = new Array(res * res).fill(0);
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const oi = Math.min(old - 1, Math.floor((i + 0.5) * old / res)), oj = Math.min(old - 1, Math.floor((j + 0.5) * old / res));
      np[j * res + i] = p[oj * old + oi] || 0;
    }
    s.scene.modeA.paint = np; t.res = res;
    s.invalidate(['A']);
  }

  // The least the target distance may be: just in front of the envelope (the optic), never inside it
  function targetFloor(scene) { const en = scene.envelope; return Math.max(1, en.center[0] + en.half[0] + 1); }
  // Lens parameter ranges (mm unless noted); anything else is stored as given
  const LENS_RANGE = {
    f: { min: 0.1, max: 1e4 }, a: { min: 0.1, max: 1e3 }, edge: { min: 0, max: 1e3 }, tb: { min: 0.01, max: 1e3 }, d: { min: 0.1, max: 1e4 },
    A: { min: 0.1, max: 1e3 }, rc: { min: 0.1, max: 1e3 }, hc: { min: 0, max: 1e3 }, thMax: { min: 1, max: 89 },
    rings: { min: 1, max: 200, int: true }, ior: { min: 1.01, max: 4 }, fresnelT: { min: 0, max: 1 },
  };

  // Set a control through its table row (the path the DOM uses)
  function setControl(store, id, value) {
    const c = BY_ID[id];
    if (!c) throw new Error('no control ' + id);
    if (c.blankUnset && value === null) { c.set(store, null); store.invalidate(c.groups); return c; }   // an optional value cleared by a blank field (src.cct)
    if (c.type === 'number') { if (typeof value !== 'number' || !isFinite(value)) return c; value = RF.U.clamp(value, c.min, c.max); }   // the one place every typed / dragged / scripted number passes: reject non-numbers, clamp to the row's range
    c.set(store, value);
    store.invalidate(c.groups);
    return c;
  }
  function controlVisible(store, c) {
    if (!c.modes.includes(store.scene.mode)) return false;
    if (c.show && !c.show(store)) return false;
    return true;
  }

  // ---------------------------------------------------------------- non-table actions
  const actions = {
    setMode(store, m) { store.scene.mode = m; },
    // Paint a disc of cells at target (u, v) mm with the current brush (UI path for painting); erase overrides the brush's mode
    paintAt(store, u, v, erase) {
      const sc = store.scene, T = RF.Engine.targetFrame(sc.target), res = T.res, cell = 2 * T.half / res, b = sc.modeA.brush;
      const ci = (u + T.half) / cell - 0.5, cj = (v + T.half) / cell - 0.5, rad = b.size / 2;
      let changed = false;
      for (let j = Math.floor(cj - rad - 1); j <= Math.ceil(cj + rad + 1); j++) for (let i = Math.floor(ci - rad - 1); i <= Math.ceil(ci + rad + 1); i++) {
        if (i < 0 || j < 0 || i >= res || j >= res) continue;
        if ((i - ci) ** 2 + (j - cj) ** 2 > rad * rad + 0.25) continue;
        const k = j * res + i, old = sc.modeA.paint[k], nv = (erase === undefined ? b.erase : erase) ? 0 : b.mode === 'set' ? b.strength : b.mode === 'lower' ? Math.min(old, b.strength) : Math.max(old, b.strength);   // raise (default) = max
        if (nv !== old) { sc.modeA.paint[k] = nv; changed = true; }
      }
      if (changed) store.invalidate(['A']);
      return changed;
    },
    clearPaint(store) { store.scene.modeA.paint.fill(0); store.invalidate(['A']); },
    invertPaint(store) { const p = store.scene.modeA.paint; for (let k = 0; k < p.length; k++) p[k] = +Math.min(1, Math.max(0, 1 - p[k])).toFixed(4); store.invalidate(['A']); },
    // a saved pattern (any resolution) → current paint grid, nearest-cell resample
    setPaint(store, src, srcRes) {
      const sc = store.scene, res = sc.target.res, p = sc.modeA.paint;
      for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) p[j * res + i] = src[Math.min(srcRes - 1, Math.floor((j + 0.5) * srcRes / res)) * srcRes + Math.min(srcRes - 1, Math.floor((i + 0.5) * srcRes / res))] || 0;
      store.invalidate(['A']);
    },
    paintPreset(store, kind) {
      const sc = store.scene, res = sc.target.res, p = sc.modeA.paint, c = (res - 1) / 2;
      for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
        const x = (i - c) / res, y = (j - c) / res, r = Math.hypot(x, y);
        let v = 0;
        if (kind === 'spot') v = r < 0.08 ? 1 : 0;
        else if (kind === 'beam') v = (x / 0.11) ** 2 + (y / 0.06) ** 2 <= 1 ? 1 : (x / 0.28) ** 2 + (y / 0.12) ** 2 <= 1 ? 0.45 : 0;
        else if (kind === 'ring') v = r > 0.14 && r < 0.22 ? 1 : 0;
        else if (kind === 'band') v = Math.abs(y) < 0.06 && Math.abs(x) < 0.35 ? 1 : 0;
        else if (kind === 'checker') v = Math.abs(x) < 0.2 && Math.abs(y) < 0.2 && ((i + j) % 2 === 0) ? 1 : 0;
        else if (kind === 'wall') v = y > -0.1 && y < 0.3 && Math.abs(x) < 0.3 ? 0.4 + 0.6 * (0.3 - y) / 0.4 : 0;
        else if (kind === 'lowbeam') {            // asymmetric cutoff: flat left, 15° step up on the right; hotspot under the kink
          const cut = x < 0 ? 0 : Math.min(x * Math.tan(15 * Math.PI / 180), 0.05);
          v = y <= cut && y > -0.22 && Math.abs(x) < 0.42 ? ((x / 0.1) ** 2 + ((y + 0.035) / 0.04) ** 2 <= 1 ? 1 : 0.4) : 0;
        }
        else if (kind === 'twospot') v = Math.hypot(x - 0.18, y) < 0.06 || Math.hypot(x + 0.18, y) < 0.06 ? 1 : 0;
        else if (kind === 'cross') v = (Math.abs(x) < 0.035 && Math.abs(y) < 0.28) || (Math.abs(y) < 0.035 && Math.abs(x) < 0.28) ? 1 : 0;
        else if (kind === 'frame') { const m = Math.max(Math.abs(x), Math.abs(y)); v = m > 0.2 && m < 0.26 ? 1 : 0; }
        else if (kind === 'gradient') v = Math.abs(x) < 0.3 && Math.abs(y) < 0.14 ? 0.15 + 0.85 * (x + 0.3) / 0.6 : 0;
        else if (kind === 'stripes') v = Math.abs(y) < 0.22 && Math.abs(x) < 0.3 && Math.floor((x + 0.3) / 0.12) % 2 === 0 ? 1 : 0;
        else if (kind === 'thinring') v = r > 0.18 && r < 0.205 ? 1 : 0;
        p[j * res + i] = v;
      }
      store.invalidate(['A']);
    },
    addStamp(store, u, v) {
      const st = RF.ModeB.newStamp(store.scene, u, v);
      store.scene.modeB.stamps.push(st); store.scene.modeB.selected = st.id; store.invalidate(['B']);
      return st;
    },
    moveStamp(store, id, u, v) { const st = store.scene.modeB.stamps.find((t) => t.id === id); if (st && isFinite(u) && isFinite(v)) { const h = RF.Engine.designFrame(store.scene.target).half; st.u = RF.U.clamp(u, -h, h); st.v = RF.U.clamp(v, -h, h); store.invalidate(['B']); } },   // on the target, like onTap
    setStampDir(store, id, th, ph) { const st = store.scene.modeB.stamps.find((t) => t.id === id); if (st) { st.dirMode = 'manual'; st.th = th; st.ph = ph; store.invalidate(['B']); } },
    duplicateStamp(store, id) {
      const st = store.scene.modeB.stamps.find((t) => t.id === id); if (!st) return null;
      const T = RF.Engine.targetFrame(store.scene.target), d = 4 * T.half / T.res;
      const cp = Object.assign(RF.ModeB.newStamp(store.scene, st.u + d, st.v - d, st.scale), { facetType: st.facetType, apDeg: st.apDeg });
      store.scene.modeB.stamps.push(cp); store.scene.modeB.selected = cp.id; store.invalidate(['B']);
      return cp;
    },
    deleteStamp(store, id) { const b = store.scene.modeB; b.stamps = b.stamps.filter((t) => t.id !== id); if (b.selected === id) b.selected = null; store.invalidate(['B']); },
    clearStamps(store) { store.scene.modeB.stamps = []; store.scene.modeB.selected = null; store.invalidate(['B']); },
    setProfile(store, pts) { shellRetire(store, 'the profile was edited.'); store.scene.modeC.profile = pts.map((p) => [p[0], p[1]]); delete store.scene.modeC.curve; store.invalidate(['C']); },
    setCurve(store, cv) { shellRetire(store, 'the profile was edited.'); const mc = store.scene.modeC; mc.curve = { nodes: cv.nodes.map((p) => [p[0], p[1]]), bulge: cv.bulge.slice() }; mc.profile = RF.Profile.curveFlatten(mc.curve); store.invalidate(['C']); },
    applyPreset(store) { applyPreset(store); store.invalidate(['C']); },
    addLens(store, kind) {
      const ids = new Set(store.scene.lenses.map((l) => l.id)); let k = 1; while (ids.has('l' + k)) k++;
      const L = { id: 'l' + k, kind, params: RF.Lenses.defaults(kind) };
      store.scene.lenses.push(L);
      ensureBounces(store, RF.Lenses.bouncesNeeded(kind), kind === 'tir' ? 'a TIR collimator needs entry + TIR + exit.' : 'a lens needs an entry and an exit interaction.');
      store.invalidate(['L']);
      return L;
    },
    updateLens(store, id, key, value) {
      const L = store.scene.lenses.find((l) => l.id === id); if (!L) return;
      if (typeof value === 'number') { if (!isFinite(value)) return; const r = LENS_RANGE[key]; if (r) value = RF.U.clamp(r.int ? Math.round(value) : value, r.min, r.max); }   // an unusable entry leaves the lens as it was
      if (key === 'auto' && value === false && !(L.params.d > 0)) L.params.d = 20;   // the field shows 20 until edited: store what it shows
      L.params[key] = value; store.invalidate(['L']);
    },
    removeLens(store, id) { store.scene.lenses = store.scene.lenses.filter((l) => l.id !== id); store.invalidate(['L']); },
    // extra emitters (multi-LED optics): a copy of the main source, offset sideways; the solve and the trace see them all
    addEmitter(store) {
      const sc = store.scene; sc.emitters = sc.emitters || [];
      const ids = new Set(sc.emitters.map((e) => e.id)); let k = 2; while (ids.has('e' + k)) k++;
      const last = sc.emitters.length ? sc.emitters[sc.emitters.length - 1] : sc.source, fr = RF.Source.frame(sc.source), pitch = Math.max(5, 3 * RF.Source.boundingRadius(sc.source));
      const e = Object.assign(RF.U.deepCopy(sc.source), { id: 'e' + k, enabled: true, pos: V.add(last.pos, V.mul(fr.u, pitch)) });
      delete e.preset;
      sc.emitters.push(e); store.invalidate(srcGroups);
      return e;
    },
    updateEmitter(store, id, key, value) {
      const e = (store.scene.emitters || []).find((x) => x.id === id); if (!e) return;
      if (key === 'x' || key === 'y' || key === 'z') e.pos['xyz'.indexOf(key)] = value;
      else if (key === 'az' || key === 'el') { const ae = V.toAzEl(e.axis); e.axis = key === 'az' ? V.fromAzEl(value, ae[1]) : V.fromAzEl(ae[0], RF.U.clamp(value, -90, 90)); }
      else if (key === 'power') e.power = Math.max(0, value);
      else if (key === 'enabled') e.enabled = !!value;
      else if (key === 'matchMain') { const keep = { id: e.id, enabled: e.enabled, pos: e.pos, axis: e.axis, power: e.power }; Object.assign(e, RF.U.deepCopy(store.scene.source), keep); delete e.preset; }
      store.invalidate(srcGroups);
    },
    removeEmitter(store, id) { store.scene.emitters = (store.scene.emitters || []).filter((e) => e.id !== id); store.invalidate(srcGroups); },
    // facet shell: pick a cell, and bulk edits (the per-cell numbers themselves are the C.cdv / C.cth / C.cph controls)
    shellSelect(store, i, a) { const sh = store.scene.modeC.shell; store.shellSel = sh && i >= 0 && a >= 0 && i < sh.nRad && a < sh.nAng ? { i, a } : null; },
    shellCells(store, how) {                   // how: 'reset-cell' | 'ring' | 'sector' | 'reset-all'  (ring / sector: copy the selected cell's numbers to its whole ring / sector)
      const sh = store.scene.modeC.shell, c = store.shellSel; if (!sh) return;
      const K = RF.Profile.shellKey, cfg = c ? sh.cells[K(c.i, c.a)] : null;
      if (how === 'reset-all') sh.cells = {};
      else if (!c) return;
      else if (how === 'reset-cell') delete sh.cells[K(c.i, c.a)];
      else {
        const n = how === 'ring' ? sh.nAng : sh.nRad;
        for (let q = 0; q < n; q++) { const key = how === 'ring' ? K(c.i, q) : K(q, c.a); if (cfg) sh.cells[key] = Object.assign({}, cfg); else delete sh.cells[key]; }
      }
      store.invalidate(['C']);
    },
    setGroupEnabled(store, g, on) { store.scene.groups[g].enabled = !!on; },
    clearGroup(store, g) {
      store.scene.groups[g].surfaces = [];
      if (g === 'B') { store.scene.modeB.stamps = []; store.scene.modeB.selected = null; }
      if (g === 'L') store.scene.lenses = [];
      if (g === 'C') { store.scene.modeC.profile = []; if (store.scene.modeC.shell) store.scene.modeC.shell.on = false; }
      if (g === 'A') { store.scene.modeA.cleared = true; store.dirty.delete('A'); store.version++; }   // version: a solve still running is dropped on return
    },
    // Scene-view handle drags (UI path for direct manipulation)
    // a real emitter (js/source-presets.js): geometry, emission and power; position kept
    applySourcePreset(store, id, opts) { const p = RF.SourcePresets.apply(store.scene.source, id, opts); if (p) store.invalidate(srcGroups); return p; },
    setDriveCurrent(store, amps) { const s = store.scene.source; if (RF.SourcePresets.PRESETS[s.preset] && RF.SourcePresets.PRESETS[s.preset].drive) { RF.SourcePresets.apply(s, s.preset, { amps }); store.invalidate(srcGroups); } },
    setLampVolts(store, volts) { const s = store.scene.source; const p = RF.SourcePresets.PRESETS[s.preset]; if (p && p.volts) { RF.SourcePresets.apply(s, s.preset, { volts }); store.invalidate(srcGroups); } },
    prepareSolverScene(store, id, settings, keys) {   // the solver's optional prepareScene hook (SOLVER_API.md), then retrace
      const sc = store.scene;
      RF.Solvers.prepareScene(id, sc, settings, keys);
      sc.solverSettings = sc.solverSettings || {}; sc.solverSettings[id] = settings;
      store.invalidate(srcGroups);
    },
    moveSource(store, p) { store.scene.source.pos = p.slice(); store.invalidate(srcGroups); },
    setSourceAxis(store, a) { store.scene.source.axis = V.norm(a); store.invalidate(srcGroups); },
    setTargetDistance(store, d) { if (!isFinite(d)) return; store.scene.target.distance = RF.U.clamp(d, targetFloor(store.scene), BY_ID['tgt.dist'].max); store.invalidate(['A', 'B', 'C', 'L']); },
    setEnvelopeHalf(store, axis, h) { store.scene.envelope.half[axis] = Math.max(1e-6, h); store.invalidate(['A', 'B']); },
    setEnvelopeCenter(store, c) { store.scene.envelope.center = c.slice(); store.invalidate(['A', 'B']); },
  };

  // Simulate a store's scene synchronously (used by checks and the headless runner)
  function simulate(store, N) {
    const sc = store.scene;
    const P = RF.Engine.prepare(sc, RF.State.allSurfaces(sc));
    const ctx = RF.Engine.runSync(P, N || sc.sim.rays);
    return { P, ctx, hash: RF.Engine.gridHash(ctx), stats: RF.Engine.stats(ctx) };
  }

  RF.Controller = { createStore, regenerateA, regenerateAAsync, applyCandidate, CONTROLS, BY_ID, setControl, controlVisible, actions, simulate, ensureBounces, selStamp };
})(typeof globalThis !== 'undefined' ? globalThis : this);
