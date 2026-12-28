/* ui.js — page controller: boot, mode switching, the progressive run loop, and canvas
 * interactions (scene handles, painting, stamping, direction picking, profile drawing).
 *
 * Progressive accumulation: a run is traced in ~12 ms slices per animation frame, so the page
 * never blocks; while the user is dragging, runs restart as a coarse preview (≤ 1,500 rays) and
 * the full count refines once they let go.  Rays keep their index-seeded streams, so the finished
 * progressive grid is byte-identical to a one-shot run (check #8).                             */
(function (root) {
  'use strict';
  const RF = root.RF;
  const { V } = RF;
  const C = RF.Controller, P = RF.Panels, R2 = RF.Render2D;
  const PREVIEW_RAYS = 1500;
  // A full trace (not a drag preview) is mostly waiting on the UI: at 12 ms of tracing per frame and a redraw every 90 ms (heat / far field, the 3D views, the
  // live judgement, the footer) a 500 k Spec trace spent ~5 % of its time tracing (10-10, measured: 0.6 s of 14 s).  While one runs: trace TRACE_STEP_MS per frame
  // and redraw every TRACE_UI_MS; previews keep the fast cadence.  The finished run is drawn and judged in full as before.
  const TRACE_STEP_MS = 40, TRACE_UI_MS = 1000, GPU_BATCH_MS = 150;
  const isPaint = (m) => m === 'A' || m === 'D';     // Spec mode (D) extends Paint: same painting, same solver, plus a beam spec

  const ui = {
    store: null,
    cam: new RF.Render.Camera(193.8, 19.3), camS: new RF.Render.Camera(193.8, 19.3),   // Anya's preset: eye behind the lamp (lit face of the target), a little to one side: reflector bottom-left, target up and right
    vLeft: new R2.View2D(), vHeat: new R2.View2D(), vPick: new R2.View2D(), vProf: new R2.View2D(),
    fitMode: 'all', showRays: true, smooth: false, view: 'total', surfaceView: 'shaded',
    interacting: false, run: null, model: null, handles: [], activeHandle: null, preview: null,
    raf: 0, display: 'grid', pendingA: 0, lastHeat: 0, lastStats: 0, pickMarks: [], profHandles: [], profSel: -1, profSeg: -1, heatImg: null, sceneDirty: true,
  };
  RF.UI = ui;

  // Recovery is browser-local; the scene on disk keeps its requested ray count.
  const BOOT_KEY = 'flux/booting', SAFE_RAYS = 100000;
  let unfinished = false;
  try { unfinished = localStorage.getItem(BOOT_KEY) === '1'; } catch (e) { /* ignore */ }
  // UX3: ?safe and ?reset (query or hash) are the one rescue URL. Both clear the saved Drive options before the Drive view reads them,
  // so a bad saved setting cannot lock the owner out of the Drive tab; ?reset also turns on safe mode.
  const rescueQ = new URLSearchParams(location.search), safeHash = /(?:^#|[&#])safe(?:[=&]|$)/.test(location.hash), resetHash = /(?:^#|[&#])reset(?:[=&]|$)/.test(location.hash);
  const resetReq = rescueQ.has('reset') || resetHash, driveRescue = resetReq || rescueQ.has('safe') || safeHash;
  ui.safeMode = unfinished || rescueQ.has('safe') || safeHash || resetReq;
  ui.driveRescued = false;
  if (driveRescue) {
    try { ui.driveRescued = localStorage.getItem('flux/driveView') !== null; localStorage.removeItem('flux/driveView'); } catch (e) { /* no storage: nothing to clear */ }
    if (ui.driveRescued) console.info('saved drive settings cleared (rescue URL)');
  }
  // SHARE-PRESET: #preset=<name> (js/share-presets.js) replaces the saved drive settings, then boot opens Spec mode on the drive view.
  // The hash is cleared at once so a reload does not apply the preset again over later changes.
  ui.presetBoot = null;
  const presetName = !driveRescue && RF.SharePresets ? RF.SharePresets.fromHash(location.hash) : null;
  if (presetName) {
    if (!RF.SharePresets.get(presetName)) console.warn('unknown preset "' + presetName + '": nothing applied');
    else {
      try { RF.SharePresets.apply(presetName, localStorage); ui.presetBoot = presetName; console.info('preset "' + presetName + '" applied: saved drive settings replaced'); }
      catch (e) { console.warn('preset "' + presetName + '" not applied: ' + e.message); }
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* no history API: the hash stays */ }
    }
  }
  // OPEN-SCENE LINK (12-16): #scene=<deflate-raw, base64url scene JSON>[&name=<label>] opens that scene once boot is done
  // (the headlamp contact sheet's "Open in app"). The scene rides in the hash, which browsers never send to the server.
  // The hash is cleared at once so a reload doesn't load it again; the scene it replaces is one undo away.
  ui.linkScene = null;
  { const m = /(?:^#|&)scene=([A-Za-z0-9_-]+)/.exec(location.hash), n = /(?:^#|&)name=([^&]*)/.exec(location.hash);
    if (m && !driveRescue) {
      let name = null; try { name = n ? decodeURIComponent(n[1]) : null; } catch (e) { /* bad escape: no label */ }
      const bm = /(?:^#|&)beam=([A-Za-z0-9_-]+)/.exec(location.hash);
      ui.linkScene = { blob: m[1], name, beam: bm ? bm[1] : null };
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* no history API: the hash stays */ }
    } }
  async function bytesFromLink(blob) {
    const b64 = blob.replace(/-/g, '+').replace(/_/g, '/'), bin = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  }
  const sceneFromLink = async (blob) => RF.State.deserialize(new TextDecoder().decode(await bytesFromLink(blob)));
  // &beam=: the graded far field of that scene (js/graded-beam.js).  A damaged one is reported and skipped: the scene still opens
  const beamFromLink = async (blob) => { try { return { beam: RF.GradedBeam.parse(await bytesFromLink(blob)) }; } catch (e) { console.warn('graded beam not read: ' + e.message); return { bad: true }; } };
  ui.bootPending = true;
  function bootMark(on) { try { if (on) localStorage.setItem(BOOT_KEY, '1'); else localStorage.removeItem(BOOT_KEY); } catch (e) { /* ignore */ } }
  function leaveSafe() { ui.safeMode = false; const b = document.getElementById('safe-banner'); if (b) b.hidden = true; }
  function allowLargeRun(n) {
    const r = RF.GpuTrace && RF.GpuTrace.rayLimit();
    return !r || !r.mobile || n <= r.cap || confirm('Trace ' + n.toLocaleString() + ' rays? This exceeds this device’s automatic limit (' + r.cap.toLocaleString() + ') and may close the page.');
  }
  ui.traceExplicit = function () { if (!allowLargeRun(ui.store.scene.sim.rays)) return; leaveSafe(); ui.explicitRays = ui.store.scene.sim.rays; ui.requestRun(false); };

  // ---------------------------------------------------------------- state changes
  ui.setControl = function (id, v) {
    C.setControl(ui.store, id, v);
    ui.afterChange({ settings: true });
  };
  ui.previewControl = function (id, v) {           // live slider drags: coarse preview
    C.setControl(ui.store, id, v);
    ui.store.commit({ deferA: true });
    ui.requestRun(true);
  };
  ui.afterChange = function (opts) {
    const store = ui.store;
    const aDirty = store.dirty.has('A');
    store.commit({ deferA: true });                 // B, C, L rebuild immediately (cheap)
    // Two switches (Anya, 09-30): 'painting' = paint, an image, a pattern, a solver swap, a drag in the 3D views (on by
    // default); 'settings' = any sidebar number or solver setting (off by default: with solves taking seconds, every nudge
    // shouldn't restart one).  Off → the design is marked stale until Rebuild.
    if (!ui.safeMode && aDirty && (opts && opts.settings ? store.autoSet : store.autoA)) ui.pendingA = performance.now() + (ui.interacting ? 600 : 250);
    ui.refreshPanels(); markStale();
    ui.requestRun(ui.interacting);
    ui.autosave();
  };
  ui.generateA = function (ready) {
    if (!ready && !allowLargeRun(ui.store.scene.sim.rays)) return;
    leaveSafe(); ui.explicitRays = ui.store.scene.sim.rays;
    if (RF.SolverHost && RF.SolverHost.loading() && !RF.Solvers.get(RF.Solvers.wanted(ui.store.scene))) {   // the chosen solver is still loading: current() would fall back to Spoke and applySolve would save that
      ui.rebuildWaiting = true; ui.store.invalidate(['A']); ui.setStatus('waiting for the solvers to load…'); ui.progress('solve');   // restore() (boot) solves once they are in
      return;
    }
    ui.rebuildWaiting = false;
    const def = RF.Solvers.get(RF.Solvers.current(ui.store.scene));
    if (ui.bootPending) bootMark(true);
    if (def.worker || (RF.SolveCache && RF.SolveCache.enabled())) { ui.store.invalidate(['A']); ui.solveArmed = true; schedule(); return; }   // worker path lives in tick()
    stopWorkerSolve('replaced by ' + def.name);        // a page solver wins over a worker solve still running
    ui.setStatus('Rebuilding reflector…'); ui.progress('solve');
    setTimeout(() => {                               // let the status paint first
      const t0 = performance.now();
      C.regenerateA(ui.store);
      const r = ui.store.reports.A;
      if (r && r.error) ui.store.notice('Mode A: ' + r.error);
      ui.lastGenMs = performance.now() - t0;
      ui.pendingA = 0;
      ui.refreshPanels(); ui.requestRun(false); ui.autosave();
    }, 20);
  };
  ui.autosave = function () { histCheckpoint(); saveSoon(); };
  function saveSoon() {
    clearTimeout(ui._saveT);
    ui._saveT = setTimeout(() => {
      if (RF.State.saveLocal(ui.store.scene)) ui._saveFailed = false;
      else if (!ui._saveFailed) { ui._saveFailed = true; ui.store.notice('Autosave failed: the scene is too big for this browser\u2019s storage (a facet shell with many cells is the usual cause). Use Save to disk, or lower the ring / sector count.'); P.renderNotices(ui); }
    }, 800);
  }

  // ---------------------------------------------------------------- undo / redo (see history.js)
  // Checkpoint wherever the app autosaves; ui._histHint labels whole-scene loads.
  function histCheckpoint() {
    if (!ui.hist || ui.restoring) return;
    ui.hist.checkpoint(RF.History.intent(ui.store.scene), performance.now(), ui._histHint || null, ui._histMode);
    ui._histHint = null; ui._histMode = undefined; updateUndoButtons();
  }
  function restoreIntent(it, mode) {
    ui.restoring = true;
    try {
      const tk = (t) => [t.res, t.size, t.distance].join(':'), before = tk(ui.store.scene.target);
      RF.History.apply(ui.store.scene, it);
      if (mode) ui.store.scene.mode = mode;
      ui.store.invalidate(['A', 'B', 'C', 'L']); ui.store.commit({ forceA: true });
      // history holds intent, not solved geometry: a worker solver re-solves through the normal (async) path
      if (ui.store.dirty.has('A') && (RF.Solvers.get(RF.Solvers.current(ui.store.scene)).worker || (RF.SolveCache && RF.SolveCache.enabled()))) ui.pendingA = performance.now();
      ui.setMode(ui.store.scene.mode, true);
      // keep the maps' zoom unless the undo changed what they show (target size or resolution)
      if (tk(ui.store.scene.target) !== before) ui.vLeft.fitted = ui.vHeat.fitted = false;
      ui.vPick.fitted = ui.vProf.fitted = false;
      ui.refreshPanels(); ui.requestRun(false); saveSoon();
    } finally { ui.restoring = false; }
  }
  ui.undo = function () {
    histCheckpoint();                                  // flush an edit that hasn't checkpointed yet
    const e = ui.hist.undo(RF.History.intent(ui.store.scene), ui.store.scene.mode);
    if (!e) { toast('Nothing to undo'); return; }
    restoreIntent(e.it, e.mode); toast('Undid: ' + e.label); updateUndoButtons();
  };
  ui.redo = function () {
    histCheckpoint();
    const e = ui.hist.redo(RF.History.intent(ui.store.scene), ui.store.scene.mode);
    if (!e) { toast('Nothing to redo'); return; }
    restoreIntent(e.it, e.mode); toast('Redid: ' + e.label); updateUndoButtons();
  };
  function updateUndoButtons() {
    const u = document.getElementById('btn-undo'), r = document.getElementById('btn-redo'), h = ui.hist;
    if (!u || !h) return;
    const p = h.past[h.past.length - 1], f = h.future[h.future.length - 1];
    u.disabled = !p; u.title = p ? 'Undo: ' + p.label + ' (⌘Z)' : 'Nothing to undo';
    r.disabled = !f; r.title = f ? 'Redo: ' + f.label + ' (⇧⌘Z)' : 'Nothing to redo';
  }
  function toast(msg) {
    let el = document.getElementById('toast');
    if (!el) { el = P.el('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
    el.textContent = msg; el.classList.add('show');
    clearTimeout(ui._toastT); ui._toastT = setTimeout(() => el.classList.remove('show'), 1800);
  }
  // the two auto-solve switches, kept per browser
  function autoPrefs() { try { return Object.assign({ paint: true, settings: false }, JSON.parse(localStorage.getItem('flux/autoSolve') || '{}')); } catch (e) { return { paint: true, settings: false }; } }
  ui.setAuto = function (k, on) { const a = autoPrefs(); a[k] = on; try { localStorage.setItem('flux/autoSolve', JSON.stringify(a)); } catch (e) { /* ignore */ } if (ui.store) { ui.store.autoA = a.paint; ui.store.autoSet = a.settings; } };
  ui.autoPrefs = autoPrefs;
  ui.loadScene = function (scene, notice, silent) {
    const prev = ui.store, store = C.createStore(scene);        // all-or-nothing: the new store is built and committed on the side, and replaces the live one only once the load works
    const au = autoPrefs(); store.autoA = au.paint; store.autoSet = au.settings;
    // Saved A geometry is authoritative. Its unsaved solver report is recomputed only by Rebuild.
    store.invalidate(['B', 'C', 'L']);
    store.commit({ deferA: true });
    if (notice) store.notice(notice);
    ui.store = store;
    const specPick = document.querySelector('[aria-label="Spec preset"]'); if (specPick && scene.modeD) specPick.value = scene.modeD.preset;
    if (!silent) {
      try {
        ui.setMode(scene.mode, true);
        ui.fit(ui.fitMode || 'all');
        ui.vLeft.fitted = ui.vHeat.fitted = ui.vPick.fitted = ui.vProf.fitted = false;
      } catch (e) { ui.store = prev; document.body.classList.remove('mode-' + scene.mode); if (prev) { try { ui.setMode(prev.scene.mode, true); } catch (e2) { /* best effort */ } } throw e; }   // a bad scene leaves the old one live
    }
    stopWorkerSolve('a new scene was loaded'); dropWatch(); ui.pendingA = 0; ui.solveArmed = false; ui.rebuildWaiting = false; ui.explicitRays = false;   // the old scene's solve, preview and queued rebuild don't carry over
    if (silent) return;
    if (RF.CompareUI) RF.CompareUI.loaded(ui);
    ui.refreshPanels(); ui.requestRun(false); ui.autosave();
  };

  // ---------------------------------------------------------------- modes
  ui.setMode = function (m, quiet) {
    const sc = ui.store.scene;
    C.actions.setMode(ui.store, m);
    // each mode shows only its own optics (lenses / manual surfaces stay); B re-aims around what's left
    for (const g of ['A', 'B', 'C']) sc.groups[g].enabled = g === (m === 'D' ? 'A' : m);
    ui.store.invalidate(['B']); ui.store.commit({ deferA: true });
    document.body.classList.remove('mode-A', 'mode-B', 'mode-C', 'mode-D');
    document.body.classList.add('mode-' + m);
    specLayout(m === 'D');
    const gt = document.getElementById('btn-generate-top');
    if (gt) { gt.disabled = !isPaint(m); gt.title = isPaint(m) ? 'Solve the reflector for the painted target' : 'Stamp and Profile modes rebuild live; Rebuild is for Paint and Spec modes'; }
    // Spec mode opens on its far-field view; leaving it, a far-field view falls back to the grid
    if (m === 'D' && !ui.specSeen) { ui.specSeen = true; setDisplay('ff'); } else if (m !== 'D' && (ui.display === 'ff' || ui.display === 'road' || ui.display === 'drive')) setDisplay('grid');
    for (const b of document.querySelectorAll('.modes button')) b.setAttribute('aria-selected', b.dataset.mode === m ? 'true' : 'false');
    const cap = { A: ['Intended — paint here', 'Simulated'], B: ['Direction from the source', 'Simulated · tap to stamp'], C: ['Profile cross-section — tap to add points', 'Simulated'], D: ['Intended — paint here · spec overlaid (from the source)', 'Simulated'] }[m];
    document.getElementById('left-caption').textContent = cap[0];
    document.getElementById('right-caption').textContent = cap[1];
    buildLeftTools();
    ui.refreshPanels();
    ui.requestRun(false);
    if (!quiet) saveSoon();                          // the mode is saved with the scene, but a switch alone is view state: autosave without a history entry
  };
  function buildLeftTools() {
    const box = document.getElementById('left-tools'); box.innerHTML = '';
    const m = ui.store.scene.mode;
    if (isPaint(m)) {
      // one slim row: size · level (slider + scrub field each) · Erase toggle · Invert
      // one slim row: size · level (short sliders; value on hover) · [Erase Invert] kept together
      for (const [id, short] of [['A.brush', 'size'], ['A.strength', 'level']]) {
        const c = C.BY_ID[id];
        const sl = P.el('input', { type: 'range', 'data-control': id, 'aria-label': c.label, min: c.min, max: c.max, step: c.step });
        const tip = () => { sl.title = c.label + ': ' + c.get(ui.store); };
        sl.addEventListener('input', () => { ui.setControl(id, parseFloat(sl.value)); tip(); });
        box.append(P.el('label', { 'data-wrap': id, class: 'brushctl' }, P.el('span', {}, short), sl)); tip();
      }
      const bm = C.BY_ID['A.brushMode'];
      const bsel = P.el('select', { 'data-control': 'A.brushMode', 'aria-label': bm.label, title: bm.label + '. ' + bm.help });
      for (const [v, t] of bm.options) bsel.append(P.el('option', { value: v }, t.split(' (')[0]));   // short names in the row; the tooltip explains
      bsel.addEventListener('change', () => ui.setControl('A.brushMode', bsel.value));
      const er = P.el('button', { type: 'button', id: 'erase-btn', class: 'toggle', 'aria-pressed': String(!!C.BY_ID['A.erase'].get(ui.store)), title: 'Erase (paint level 0)' }, 'Erase');
      er.addEventListener('click', () => { const v = !C.BY_ID['A.erase'].get(ui.store); ui.setControl('A.erase', v); er.setAttribute('aria-pressed', String(v)); });
      const inv = P.el('button', { type: 'button', title: 'Invert the painting (level → 1 − level)' }, 'Invert');
      inv.addEventListener('click', () => { ui._histHint = 'Invert paint'; C.actions.invertPaint(ui.store); ui.afterChange(); });
      box.append(P.el('span', { class: 'btn-pair', 'data-wrap': 'A.brushMode' }, bsel, er, inv));   // the mode select rides with Erase / Invert: no extra wrapped row under the map
      if (m === 'D' && RF.SpecUI) RF.SpecUI.leftTools(ui, box);
    } else if (m === 'B') {
      box.append(P.el('span', {}, 'centre = emission axis, rings = 30° steps · bright = source intensity · dim = no room in the envelope'));
    } else {
      const pc = P.el('input', { type: 'checkbox', id: 'prof-pairs' }); pc.checked = ui.profPairs !== false;
      pc.addEventListener('change', () => { ui.profPairs = pc.checked; ui.sceneDirty = true; schedule(); });
      const cc = P.el('input', { type: 'checkbox', id: 'prof-curve' }); cc.checked = ui.profCurve !== false;
      cc.addEventListener('change', () => { ui.profCurve = cc.checked; ui.profSel = -1; ui.profSeg = -1; ui.sceneDirty = true; ui.refreshPanels(); schedule(); });
      const sn = P.el('input', { type: 'checkbox', id: 'prof-snap' }); sn.checked = ui.profSnap !== false;
      sn.addEventListener('change', () => { ui.profSnap = sn.checked; });
      box.append(P.el('label', { class: 'tog', title: 'On: segments are curves (drag the body to move, the ends to extend, the diamond to bend). Off: the old editor, one draggable point per vertex.' }, cc, ' curve editor'),
        P.el('label', { class: 'tog', title: 'Curve editor: nodes snap to the axis (r = 0) and to other nodes when dropped close to them' }, sn, ' snap joins'),
        P.el('label', { class: 'tog', title: 'Source → segment → reflected / refracted chief ray, in this plane' }, pc, ' ray pairs'), P.el('span', { id: 'prof-info' }, ''));
    }
  }

  // ---------------------------------------------------------------- panels
  // Reference & debug → Solver: which solver, its schema-rendered settings (non-default solvers), loading
  // solver files, and the host-verified facts of the last solve.  Hidden by default: not the main purpose.
  // The headlamp benches (solvers/hl-index.json, packed by agent-qa): one dropdown for the reflector bench, one for the projector bench, one for the pilots (each pilot opens only its own lamps), each with the
  // lamp to solve.  These solvers need a housing, a bulb and the headlamp spec, so picking one opens the bench lamp chosen beside it (one undo step),
  // or keeps the scene that is open.  A file loads only when it is picked.
  const hlScene = { refl: null, proj: null, pilot: null };
  const hlName = (e) => e.seat + ' \u00b7 ' + (e.score == null ? 'not scored' : e.score.toFixed(3));
  function hlBenchRows(hlCur) {
    const I = RF.SolverHost && RF.SolverHost.hlIndex && RF.SolverHost.hlIndex(), el = P.el; if (!I) return [];
    const rows = [];
    for (const [key, b] of Object.entries(I.benches)) {
      const lamp = el('select', { 'aria-label': b.label + ' lamp', title: 'The lamp to design. The bench\u2019s public lamps open in place of your scene (undo brings it back).' }, ...b.scenes.map((s) => el('option', { value: s.id }, s.name)), el('option', { value: '' }, 'My current scene'));
      lamp.value = hlScene[key] === null ? b.scenes[0].id : hlScene[key];
      const by = b.pilot ? [['Pilot seats (exploratory, own scorers: not comparable with the benches)', () => true]] : [['Current bench (' + b.version + ')', (e) => !e.orig && !e.stale && e.score > 0], ['Earlier seats, scored again on ' + b.version, (e) => !!e.orig && !e.stale && e.score > 0], ['Earlier seats, original score', (e) => e.stale && e.score > 0], ['Scored zero', (e) => !(e.score > 0)]];
      const sel = el('select', { 'aria-label': b.label + ' solver' }, el('option', { value: '' }, 'Choose one of ' + b.seats.length + ' solvers\u2026'),
        ...by.map(([g, f]) => [g, b.seats.filter(f).sort((x, y) => (y.score || 0) - (x.score || 0) || (x.seat < y.seat ? -1 : 1))]).filter(([, l]) => l.length).map(([g, l]) => el('optgroup', { label: g }, ...l.map((e) => el('option', { value: e.id }, hlName(e))))));
      sel.value = hlCur && hlCur.key === key ? hlCur.e.id : '';
      const go = (id) => { const e = b.seats.find((x) => x.id === id); if (!e) return;
        if (e.lamps && !e.lamps.includes(lamp.value)) { lamp.value = e.lamps[0]; hlScene[key] = lamp.value; }   // a pilot opens only its own lamps
        openHl(b, e, b.scenes.find((s) => s.id === lamp.value) || null); };
      sel.addEventListener('change', () => go(sel.value));
      lamp.addEventListener('change', () => { hlScene[key] = lamp.value; if (sel.value && lamp.value) go(sel.value); });
      rows.push(el('div', { class: 'row' }, el('label', {}, b.label), sel), el('div', { class: 'row' }, el('label', {}, '\u2003lamp'), lamp));
    }
    return rows;
  }
  let hlSeq = 0;
  async function openHl(b, e, lamp) {
    const seq = ++hlSeq, say = (m) => { ui.store.notice(m); P.renderNotices(ui); };
    say('Loading ' + e.seat + '\u2026');
    try {
      const get = async () => { const r = await fetch('solvers/' + lamp.file); if (!r.ok) throw new Error('its lamp did not load (' + r.status + ')'); return r.text(); };
      const [text] = await Promise.all([lamp ? get() : null, RF.SolverHost.loadHl(e)]);
      if (seq !== hlSeq) return;                       // another one was picked meanwhile
      if (text) { stopWorkerSolve('solver changed'); const sc = RF.State.deserialize(text); sc.solve = { id: e.id }; ui._histHint = 'Open ' + lamp.name; ui._histMode = ui.store.scene.mode; ui.loadScene(sc, 'Opened \u201c' + lamp.name + '\u201d for ' + e.seat + '. Undo brings back your previous scene.'); }
      else if (ui.store.scene.mode !== 'D') say(e.seat + ' designs headlamps: it needs a scene in Spec mode with a housing and a bulb. Pick one of the bench lamps beside it if this one gives nothing useful.');
      stopWorkerSolve('solver changed'); ui.store.scene.solve = { id: e.id }; ui.graded = null; ui.store.invalidate(['A']);   // not remembered as the default solver: a painted scene has no use for it
      ui.pendingA = performance.now() + 100; markStale(); schedule(); renderSolverBox();
    } catch (err) { if (seq === hlSeq) { say('Could not load ' + e.seat + ': ' + err.message); renderSolverBox(); } }
  }
  function hlCard({ key, bench, e }) {
    const el = P.el, line = (k, v) => (v == null || v === '' ? null : el('div', {}, el('b', {}, k + ': '), v)), f3 = (x) => (x == null ? 'not scored' : x.toFixed(3));
    const pub = bench.scenes.filter((s) => e.pub[s.id]).map((s) => { const c = e.pub[s.id]; return s.name + ' ' + (c.broken ? '0 (no usable lamp)' : f3(c.score) + (c.pass == null ? '' : ', ' + c.pass + ' pass / ' + c.fail + ' fail / ' + c.unsure + ' unsure')); }).join(' \u00b7 ');
    const extra = [e.nudge ? 'continued after a follow-up prompt' : null, e.sawClaudeMd ? 'saw its owner\u2019s general working notes' : null, e.sawAgentsMd ? 'given a general working-habits file' : null].filter(Boolean).join(', ');
    return el('div', { class: 'note bench-card', id: 'hl-card' },
      line('Source', e.model + ' \u00b7 ' + e.host + (e.effort ? ' \u00b7 effort ' + e.effort : '')), line('Run', e.run), line('Notes', extra),
      line(bench.label, e.stale ? f3(e.score) + ' on ' + e.version + ' (not scored on ' + bench.version + ' yet)' : f3(e.score) + ' on ' + bench.version + (e.orig ? ' \u00b7 originally ' + f3(e.orig.score) + ' on ' + e.orig.version : '') + (bench.pilot ? ', average over its own lamps (its own scorer)' : ', average over all lamps, hidden ones included')),
      line('Public lamps', pub), line('Solve time', e.solveS >= 5 ? 'up to ' + (e.solveS >= 90 ? (e.solveS / 60).toFixed(1) + ' min' : Math.round(e.solveS) + ' s') + ' per lamp when graded' + (e.solveS > 60 ? '. If it is stopped by the time limit, raise it in Simulation \u2192 Advanced' : '') : e.solveS > 0 ? 'a few seconds or less' : null),
      el('div', {}, 'Graded at 20M rays: this browser\u2019s quick trace reads coarser. Single runs, so small score gaps mean little.'));
  }
  function renderSolverBox() {
    const box = document.getElementById('solver-box'); if (!box) return;
    const sc = ui.store.scene, el = P.el, cur = RF.Solvers.current(sc), def = RF.Solvers.get(cur), rep = ui.store.reports.A;
    // grouped: the app's own, the bundled model solvers (who wrote them, which benchmark run), your loaded files
    const paintDefs = RF.Solvers.list().filter((d) => d.modes.includes('paint')), opt = (d, label) => el('option', { value: d.id }, label);
    // solvers/index.json sorts the bundled files: group 'default' | 'benchmark' | 'legacy' per file, and per-id overrides in "groups" (one file can register a static and an auto-tuned id)
    const grpOf = (d) => (d.bundled.groups && d.bundled.groups[d.id]) || d.bundled.group || (d.bundled.note === 'lab' ? 'default' : 'benchmark');
    const groups = [['Default', paintDefs.filter((d) => d.bundled && grpOf(d) === 'default')], ['Legacy', paintDefs.filter((d) => (d.bundled && grpOf(d) === 'legacy') || !d.worker)], ['Loaded by you', paintDefs.filter((d) => d.loaded)]];
    const pick = el('select', { 'aria-label': 'Solver' }, ...groups.filter(([, ds]) => ds.length).map(([g, ds]) => el('optgroup', { label: g }, ...ds.map((d) => opt(d, d.name + ' v' + d.version + (d.bundled ? ' — ' + d.bundled.model.replace(/ \(.*\)$/, '') + ', ' + d.bundled.run.slice(5) : ''))))));
    // Benchmark solvers (solvers/bench-index.json, Anya 11-20): every scored bench seat's solver (static, and its tuner when it wrote one) plus the earlier benchmark runs.
    // The seats' files load when picked (SolverHost.loadBench); the earlier runs are bundled and already registered.  `benchOf`: solver id -> { e: index entry, kind }.
    const BI = (RF.SolverHost && RF.SolverHost.benchIndex && RF.SolverHost.benchIndex()) || { bench: [], earlier: [] }, benchOf = new Map(), earlierBy = new Map(BI.earlier.map((x) => [x.file, x]));
    for (const e of BI.bench) { benchOf.set(e.staticId, { e, kind: 'static' }); if (e.autoId) benchOf.set(e.autoId, { e, kind: 'tuner' }); }
    for (const d of paintDefs) if (d.bundled && earlierBy.has(d.bundled.file) && grpOf(d) === 'benchmark') benchOf.set(d.id, { e: earlierBy.get(d.bundled.file), kind: /-auto$/.test(d.id) ? 'tuner' : 'static', earlier: true });
    const hlCur = RF.SolverHost && RF.SolverHost.hlEntry ? RF.SolverHost.hlEntry(cur) : null, isBench = benchOf.has(cur) || !!hlCur;
    if (isBench) pick.insertBefore(el('option', { value: '', disabled: '' }, '(a benchmark solver: see below)'), pick.firstChild);
    pick.value = isBench ? '' : cur;
    const choose = (id) => { stopWorkerSolve('solver changed'); sc.solve = { id }; try { localStorage.setItem('flux/solverChoice', id); } catch (e) { /* ignore */ } ui.store.invalidate(['A']); if (ui.store.autoA) ui.pendingA = performance.now() + 100; markStale(); schedule(); renderSolverBox(); };
    pick.addEventListener('change', () => { if (pick.value) choose(pick.value); });
    const bsel = el('select', { 'aria-label': 'Benchmark solver' }, el('option', { value: '' }, 'Choose a benchmark solver\u2026'));
    { const sec = (e) => (e.earlier ? 'Earlier runs (before the bench harness)' : e.harness.startsWith('Claude Code') ? 'Claude Code seats' : e.tier === 'paid' ? 'Bench seats, paid API' : e.tier === 'free tier' ? 'Bench seats, free tier (Google AI Studio)' : 'Bench seats, free API'), by = new Map();
      const add = (id, b) => { const g = sec(Object.assign({ earlier: b.earlier }, b.e)); if (!by.has(g)) by.set(g, []); const sc_ = b.earlier ? (b.kind === 'static' ? b.e.score : null) : (b.kind === 'tuner' ? b.e.autoScore : b.e.staticScore);
        by.get(g).push(el('option', { value: id }, (b.earlier ? b.e.model + ' ' + b.e.run.slice(5) : b.e.seat) + ' \u00b7 ' + (b.kind === 'tuner' ? 'tuner' : 'static') + (sc_ != null ? ' \u00b7 ' + sc_.toFixed(3) : ''))); };
      for (const [id, b] of benchOf) add(id, b);
      for (const g of ['Bench seats, free API', 'Bench seats, free tier (Google AI Studio)', 'Bench seats, paid API', 'Claude Code seats', 'Earlier runs (before the bench harness)']) if (by.has(g)) bsel.append(el('optgroup', { label: g }, ...by.get(g))); }
    bsel.value = benchOf.has(cur) ? cur : '';
    bsel.addEventListener('change', async () => {
      const id = bsel.value, b = benchOf.get(id); if (!b) return;
      if (!RF.Solvers.get(id)) { ui.store.notice('Loading ' + b.e.seat + '\u2026'); P.renderNotices(ui); try { await RF.SolverHost.loadBench(b.e); } catch (err) { ui.store.notice('Could not load ' + b.e.seat + ': ' + err.message); P.renderNotices(ui); renderSolverBox(); return; } }
      choose(id);
    });
    const hlRows = hlBenchRows(hlCur);
    const file = el('input', { type: 'file', accept: '.js,text/javascript', hidden: '' });
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0]; if (!f) return;
      try { const defs = await RF.SolverHost.load(await f.text()); sc.solve = { id: defs[0].id }; try { localStorage.setItem('flux/solverChoice', defs[0].id); } catch (e) { /* ignore */ } ui.store.notice('Loaded solver ' + defs.map((d) => d.name).join(', ') + ' (runs isolated in a worker).'); ui.store.invalidate(['A']); if (ui.store.autoA) ui.pendingA = performance.now() + 100; markStale(); schedule(); }
      catch (err) { ui.store.notice('Could not load ' + f.name + ': ' + err.message); }
      renderSolverBox(); P.renderNotices(ui);
    });
    const loadBtn = el('label', { class: 'filebtn', title: 'A self-contained .js file that calls RF.Solvers.register({...}). It runs in a worker, never on this page.' }, 'Load solver file…', file);
    const forget = el('button', { type: 'button', title: 'Unload every loaded solver and go back to the default' }, 'Forget loaded');
    forget.addEventListener('click', () => { RF.SolverHost.forget(); try { localStorage.removeItem('flux/solverChoice'); } catch (e) { /* ignore */ } sc.solve = { id: RF.Solvers.PREFERRED_ID }; ui.generateA(); renderSolverBox(); });
    const fields = [], advFields = [];
    if (cur !== RF.Solvers.DEFAULT_ID) {                // the default's settings are the Paint controls above
      sc.solverSettings = sc.solverSettings || {}; const vals = RF.Solvers.settingsOf(sc, cur);
      if (cur === 'sealed-beam-v2') Object.assign(vals, RF.SealedBeamSource.poseOf(sc, vals));
      if (cur === 'sealed-beam-v2') fields.push(el('div', { class: 'note' }, 'Fixed optics: filament position/orientation and bulb changes retrace the saved reflector and lens. Design offsets change the lens design on Rebuild. H4 shape assumptions: docs/sealed-beam-v2.md.'));
      const shared = def.settings.filter((f) => RF.Solvers.SHARED.includes(f.key)).map((f) => f.label || f.key);
      if (shared.length) fields.push(el('div', { class: 'note' }, shared.join(', ') + ': from the Paint settings above (shared by every solver).'));
      for (const f of def.settings) {
        if (RF.Solvers.SHARED.includes(f.key) || f.hidden) continue;      // hidden: a solver's internal constant (still overridable from a bench or a saved scene)
        const set = (v) => {
          sc.solverSettings[cur] = Object.assign({}, vals, sc.solverSettings[cur], { [f.key]: v });
          if (cur !== 'sealed-beam-v2') { ui.store.invalidate(['A']); if (ui.store.autoSet) ui.pendingA = performance.now() + 400; markStale(); schedule(); return; }
          const sourceOnly = cur === 'sealed-beam-v2' && (RF.SealedBeamSource.POSE_KEYS.includes(f.key) || ['sourceModel', 'assembly', 'bulbCup', 'bulbTip', 'bulbGlass', 'bulbRadius', 'bulbWall', 'bulbIor', 'cupRadius'].includes(f.key));
          if (sourceOnly || (cur === 'sealed-beam-v2' && f.key === 'beam')) C.actions.prepareSolverScene(ui.store, cur, RF.Solvers.sanitize(def, sc.solverSettings[cur]), [f.key]);
          if (!sourceOnly) ui.store.invalidate(['A']);
          ui.afterChange({ settings: true });
        };
        let inp;
        if (f.type === 'select') { inp = el('select', {}, ...(f.options || []).map((o) => el('option', { value: o.value !== undefined ? o.value : o }, o.label || o.value || o))); inp.value = vals[f.key]; inp.addEventListener('change', () => set(inp.value)); }
        else if (f.type === 'checkbox') { inp = el('input', { type: 'checkbox' }); inp.checked = !!vals[f.key]; inp.addEventListener('change', () => set(inp.checked)); }
        else { inp = el('input', { type: f.type === 'range' ? 'range' : 'number', min: f.min, max: f.max, step: f.step || 'any', value: vals[f.key] }); inp.addEventListener('change', () => set(+inp.value)); }
        inp.dataset.solverSetting = f.key; inp.dataset.solver = cur;
        if (cur === 'sealed-beam-v2' && vals.mount === 'follow' && RF.SealedBeamSource.POSE_KEYS.slice(0, 3).includes(f.key)) inp.disabled = true;
        // a solver that marks its expert knobs (adv) gets its own split; a bundled model solver that doesn't has them all tucked away
        (f.adv || (def.bundled && !def.settings.some((x) => x.adv)) ? advFields : fields).push(el('div', { class: 'row', title: f.help || '' }, el('label', {}, f.label || f.key), inp));
      }
      if (advFields.length) {
        const det = el('details', { class: 'solver-adv' }, el('summary', {}, 'Advanced (' + advFields.length + ')'), ...advFields);
        det.open = !!ui.solverAdvOpen; det.addEventListener('toggle', () => { ui.solverAdvOpen = det.open; });
        fields.push(det);
      }
      // back to the solver's own defaults (one undo step): for when the sliders have wandered and the solver no longer behaves
      const changed = def.settings.filter((f) => !RF.Solvers.SHARED.includes(f.key) && sc.solverSettings[cur] && f.key in sc.solverSettings[cur] && sc.solverSettings[cur][f.key] !== f.default).length;
      const reset = el('button', { type: 'button', title: 'Put every setting of this solver back to its default (undo brings yours back)' }, changed ? 'Reset to defaults (' + changed + ' changed)' : 'Reset to defaults');
      reset.disabled = !changed;
      reset.addEventListener('click', () => { histCheckpoint(); delete sc.solverSettings[cur]; ui._histHint = 'Reset ' + def.name + ' settings'; histCheckpoint(); ui.store.invalidate(['A']); if (ui.store.autoSet) ui.pendingA = performance.now() + 400; markStale(); schedule(); renderSolverBox(); });
      fields.push(el('div', { class: 'btnrow' }, reset));
    }
    const fx = rep && rep.facts, facts = !fx ? '—' : fx.errors.length ? 'unusable output: ' + fx.errors[0] :
      fx.placed + ' placed' + (fx.dropped !== null ? ' · ' + fx.dropped + ' unplaced intents' : '') + ' · envelope ' + (fx.violations.envelope.length ? fx.violations.envelope.length + ' outside' : 'ok') + ' · keep-out ' + (fx.violations.keepOut.length ? fx.violations.keepOut.length + ' inside' : 'ok') + ' · budget ' + (fx.violations.budget ? 'EXCEEDED (' + fx.violations.budget.placed + ' > ' + fx.violations.budget.budget + ')' : 'ok') + (fx.intentErrors.length ? ' · intent malformed' : '') + (rep.solveMs !== undefined ? ' · ' + Math.round(rep.solveMs) + ' ms' : '');
    box.innerHTML = '';
    const who = (cur === RF.Solvers.PREFERRED_ID ? 'The app\'s default. ' : '') + (def.bundled ? (def.bundled.note === 'lab' ? 'Built in the Flux solver lab (' + def.bundled.model.replace(/^.*\((.*)\)$/, '$1') + ', ' + def.bundled.run + '; solvers/' + def.bundled.file + ').' : 'Written by ' + def.bundled.model + ' in the Flux solver benchmark run of ' + def.bundled.run + ' (solvers/' + def.bundled.file + ').') + (/-auto$/.test(def.id) ? ' A tuner: it traces candidates, so it takes longer.' : '')
      : def.loaded ? 'Loaded from a file in this browser.' : cur === RF.Solvers.DEFAULT_ID ? 'The built-in fallback solver; its settings are the Paint controls.' : 'Built into the app.');
    const watch = el('input', { type: 'checkbox', id: 'watch-solve' }); watch.checked = ui.watchOn !== false;
    watch.addEventListener('change', () => ui.setWatch(watch.checked));
    const watchRow = el('label', { class: 'tog', title: 'While a solver runs, draw the candidates it reports (tools.preview) in the Scene, Optics and Result views, marked PREVIEW. A solve that stops without a result keeps its last candidate on offer either way.' }, watch, ' Watch solve (show candidates while it runs)');
    const ptog = el('input', { type: 'checkbox', id: 'trace-previews' }); ptog.checked = ui.previewTrace !== false;
    ptog.addEventListener('change', () => ui.setPreviewTrace(ptog.checked));
    const ptRow = el('label', { class: 'tog', title: 'A candidate sent without a picture (most solvers send geometry only) is traced at 200k rays in a separate worker, so the Result map (and the far field in Spec mode) shows it too. Display only: it never changes the result. Costs a CPU core while a solve runs; off for raw speed.' }, ptog, ' Trace previews (200k rays)');
    const stog = el('input', { type: 'checkbox', id: 'preview-stats' }); stog.checked = ui.previewStats !== false;
    stog.addEventListener('change', () => ui.setPreviewStats(stog.checked));
    const stRow = el('label', { class: 'tog', title: 'While a solve runs, the footer and Details show the newest traced candidate\u2019s numbers (200k rays: coarse), marked PREVIEW. The real numbers return with the result.' }, stog, ' Live numbers from previews');
    const bcur = benchOf.get(cur), tierOf = (e) => (e.tier === 'subscription' ? 'subscription' : e.tier === 'free tier' ? 'free tier' : e.tier) + (e.flex ? ', flex' : '');
    const card = hlCur ? hlCard(hlCur) : !bcur ? null : (() => {
      const e = Object.assign({ earlier: !!bcur.earlier }, bcur.e), line = (k, v) => v == null || v === '' ? null : el('div', {}, el('b', {}, k + ': '), v), f3 = (x) => (x == null ? 'not scored' : x.toFixed(3));
      return el('div', { class: 'note bench-card' },
        line('Kind', bcur.kind === 'tuner' ? 'tuner (auto). The same file\u2019s second solver: it traces candidates and searches settings, so it runs longer. Seats were invited to write one after their static solver was scored.' : 'static. The solver the seat wrote first (stage 1 of the benchmark).'),
        line('Source', e.earlier ? e.model : e.model + ' \u00b7 ' + e.provider + ' \u00b7 ' + tierOf(e) + (e.effort ? ' \u00b7 effort ' + e.effort : '')),
        line('Harness', e.harness + (e.tier && e.earlier ? ' \u00b7 ' + e.tier : '')),
        line('Run', e.run + ' \u00b7 ' + e.workspace),
        line('Benchmark', e.earlier ? (e.score != null ? f3(e.score) + ' (' + e.scoreNote + ')' : e.scoreNote) : 'static ' + f3(e.staticScore) + (e.autoId ? ' \u00b7 tuner ' + f3(e.autoScore) : ' \u00b7 no scored tuner')),
        line('About', e.earlier ? e.note : e.blurb), el('div', {}, 'Not like-for-like across seats: harness, effort, free or paid API and who watched the run all differ. The contact sheet has the details.'));
    })();
    box.append(el('div', { class: 'row' }, el('label', {}, 'Solver'), pick), el('div', { class: 'row' }, el('label', {}, 'Benchmark solvers'), bsel), ...hlRows, card || el('div', { class: 'note' }, who), el('div', { class: 'btnrow' }, watchRow, ptRow, stRow), ...fields);
    const files = document.getElementById('solver-files');
    if (files) { files.innerHTML = ''; files.append(el('div', { class: 'btnrow' }, loadBtn, forget),
      el('div', { class: 'note' }, 'Verified by the app, not the solver: ' + facts + '. Saved with the scene: ' + (sc.solve ? sc.solve.id + ' v' + (sc.solve.version || '?') : '—') + '.')); }
  }
  ui.refreshPanels = function () {
    renderSolverBox();
    P.syncControls(ui);
    const eb = document.getElementById('erase-btn'); if (eb) eb.setAttribute('aria-pressed', String(!!C.BY_ID['A.erase'].get(ui.store)));
    if (RF.CompareUI) RF.CompareUI.refresh(ui);
    P.renderShell(ui); P.renderStampList(ui); P.renderLensList(ui); P.renderEmitterList(ui); P.renderGroups(ui); P.renderNotices(ui);
    if (RF.SpecUI) RF.SpecUI.render(ui);
    P.renderSourcePreset(ui);
    P.syncControls(ui);
    const rA = ui.store.reports.A, box = document.getElementById('modeA-report');
    const nA = ui.store.scene.groups.A.surfaces.length;
    if (box) box.textContent = rA ? (rA.error ? rA.error : rA.placed + ' facets placed' + (isFinite(rA.capturedFraction) ? ', intercepting ' + (rA.capturedFraction * 100).toFixed(1) + '% of the lamp (solid-angle accounting)' : '') + '.' + (rA.warnings.length ? ' ' + rA.warnings.join(' ') : '') + (ui.lastGenMs ? ' Solve took ' + ui.lastGenMs.toFixed(0) + ' ms.' : ''))
      : nA ? nA + ' facets loaded with the scene (the solver report is not stored — press Rebuild to recompute it).' : 'No design yet.';
    const rC = ui.store.reports.C, bc = document.getElementById('modeC-report');
    if (bc) bc.textContent = rC ? (rC.error || rC.segments + ' surfaces from ' + ui.store.scene.modeC.profile.length + ' profile points.') : '';
    const diag = document.getElementById('diag');
    if (diag && rA && rA.search) diag.textContent = 'Derived from budget/envelope, not user controls — spokes: ' + rA.search.spokes + ', r0 candidates: ' + rA.search.r0Candidates + '. Per spoke r0 / captured θ-range / flux: ' + rA.spokes.map((s) => s.r0 ? s.r0.toFixed(1) + ' mm [' + s.span[0].toFixed(0) + '°–' + s.span[1].toFixed(0) + '°] ' + (s.flux * 100).toFixed(1) + '%' : '—').join('; ');
    ui.sceneDirty = true;
  };
  ui.setStatus = function (t) {
    document.getElementById('progress-text').textContent = t;
    const s = document.getElementById('run-state'); s.textContent = t; s.title = t;
  };
  // Progress: one line for the whole job (solve → trace).  'solve' = indeterminate shimmer (a
  // compositor animation, so it keeps moving while a blocking solve holds the main thread);
  // 'trace' = determinate.  The strip under the header opens only for jobs that outlast 400 ms
  // (never for drag previews), overlays the panels instead of pushing them, and tucks away 0.8 s
  // after the job ends.
  ui.progress = function (phase, frac) {
    const line = document.querySelector('.progress-line'), bar = document.getElementById('progress-bar');
    const strip = document.getElementById('progress-strip'), now = performance.now();
    if (phase !== 'done' && !ui.jobT0) {
      // new job: snap the bar to its real width with the transition off, or it animates down from
      // the previous run's 100% while fading in (read as "spawns at 50%, bounces to 20%")
      ui.jobT0 = now; bar.style.transition = 'none'; bar.style.width = phase === 'trace' ? (frac * 100).toFixed(1) + '%' : '0%';
      void bar.offsetWidth; bar.style.transition = '';
    }
    line.classList.toggle('solving', phase === 'solve');
    document.body.classList.toggle('solving', phase !== 'done' && (phase === 'solve' || !!ui.solving));
    line.classList.toggle('done', phase === 'done');
    if (phase === 'trace') bar.style.width = (frac * 100).toFixed(1) + '%';
    if (phase === 'done') { bar.style.width = '100%'; ui.jobT0 = 0; clearTimeout(ui._stripT); ui._stripT = setTimeout(() => strip.classList.remove('open'), 800); return; }
    if (!ui.previewRun && now - ui.jobT0 > 400) { clearTimeout(ui._stripT); strip.classList.add('open'); }
  };

  // ---------------------------------------------------------------- worker solves: status, stop
  // One worker solve at a time (ui.solving = { seq, name, t0, pct, stage }).  Its status line shows the solver, the
  // stage it reports (tools.progress(pct, stage)), % and elapsed time; the bar is determinate once it reports a %.
  ui.solveSeq = 0; ui.solving = null;
  function solveStatus() {
    const j = ui.solving; if (!j) return;
    const secs = (performance.now() - j.t0) / 1000;
    ui.setStatus('Solving · ' + j.name + (j.stage ? ' · ' + j.stage : '') + (j.pct > 0 ? ' · ' + Math.round(100 * Math.min(1, j.pct)) + '%' : '') + ' · ' + secs.toFixed(secs < 10 ? 1 : 0) + ' s');
    if (j.pct > 0) ui.progress('trace', Math.min(1, j.pct)); else ui.progress('solve');
  }
  function showStop(on) {
    const b = document.getElementById('btn-stop'); if (b) b.hidden = !on;
    if (!on) document.body.classList.remove('solving');
    markStale();                                      // a solve that starts or ends changes whether the design is out of date
    clearInterval(ui._solveTick); if (on) ui._solveTick = setInterval(solveStatus, 250);
  }
  function stopWorkerSolve(why) {                    // stop the running worker solve; its promise then rejects (and is ignored if superseded)
    if (RF.SolveCache) RF.SolveCache.cancelPending();
    if (!ui.solving) return false;
    const name = ui.solving.name, secs = (performance.now() - ui.solving.t0) / 1000; ui.solving = null; ui.solveSeq++; showStop(false);
    if (RF.SolverHost) RF.SolverHost.abort(why, 'replaced');
    dropWatch();                                     // replaced: its preview goes quietly (no 'not applied' notice)
    if (secs > 1.5) ui.store.notice('Stopped the running solve (' + name + ', after ' + secs.toFixed(0) + ' s): ' + why + '.');   // quick re-solves while you drag a slider stay quiet
    return true;
  }
  // Stop leaves dirty A set: the shown design was not solved for the current scene
  ui.stopSolve = () => { const j = ui.solving; if (!j) return; const seq = j.seq; if (RF.SolveCache) RF.SolveCache.cancelPending(); RF.SolverHost.abort('stopped by you', 'user'); if (ui.solving && ui.solving.seq === seq) { ui.solving = null; showStop(false); ui.solveSeq++; ui.setStatus('stopped — design out of date, press Rebuild'); ui.progress('done'); if (!solveFailed(j, 'user', 'stopped by you')) ui.store.notice('Solve stopped (' + j.name + '). The previous design is kept.'); P.renderNotices(ui); schedule(); } };

  // ---------------------------------------------------------------- watching a solve (tools.preview, SOLVER_API.md)
  // ui.watch = { seq, name, meta, version, t0, msg (the latest preview), n, model / heat (built on the next frame), failed? }.
  // While a worker solve runs with Watch on, the Scene and Optics views draw msg.surfaces in place of the reflector (group
  // A) in the preview tint, and the Result map shows msg.grid when the solver passed one; a badge names the round.  Only
  // what the solver already computed is shown (nothing is traced here).  A solve that ends without a result (over its
  // budget, a crashed worker, a solver error, Stop) keeps its last preview on screen marked NOT APPLIED, with a notice
  // that stays and "Use last candidate" (RF.Controller.applyCandidate: the host's verify + applySolve, like a result).
  // A solve replaced by a newer request (you changed something) drops its preview silently.
  try { ui.watchOn = localStorage.getItem('flux/watchSolve') !== '0'; } catch (e) { ui.watchOn = true; }
  ui.setWatch = (on) => { ui.watchOn = !!on; try { localStorage.setItem('flux/watchSolve', on ? '1' : '0'); } catch (e) { /* ignore */ } ui.watchDirty = true; if (!on && ui.run) renderStats(!ui.run.ctx.done); schedule(); };   // off: the footer goes back to the design's numbers
  const watchShown = () => !!(ui.watch && ui.watch.msg && isPaint(ui.store.scene.mode) && (ui.watch.failed || (ui.watchOn && ui.solving && ui.solving.seq === ui.watch.seq)));
  ui.watchShown = watchShown; ui.watchStats = { previews: 0, prepMs: 0 };   // measured in tests/watch-solve-e2e.js --perf
  function onPreview(job, msg) {                     // worker → page, ≤ 4/s; the drawing waits for the next frame (tick)
    if (ui.solving !== job) return;
    const w = ui.watch && ui.watch.seq === job.seq ? ui.watch : (ui.watch = { seq: job.seq, name: job.name, meta: job.meta, version: job.version, t0: job.t0, n: 0 });
    ui.watchStats.previews++; w.msg = msg; w.n++; w.model = null; w.heatFresh = false; w.at = performance.now();
    if (!msg.grid && ui.previewTrace && ui.watchOn) tracePreview(job, msg);
    ui.watchDirty = true; schedule();
  }
  // ---- traced previews: a candidate sent without a grid is traced by js/preview-worker.js (display only). Latest wins:
  // while one is tracing, a newer candidate replaces any waiting one. The map shows the newest TRACED candidate, which can
  // be one behind the geometry in the 3D views; its badge names it.
  try { ui.previewTrace = localStorage.getItem('flux/previewTrace') !== '0'; } catch (e) { ui.previewTrace = true; }
  ui.setPreviewTrace = (on) => { ui.previewTrace = !!on; try { localStorage.setItem('flux/previewTrace', on ? '1' : '0'); } catch (e) { /* ignore */ } };
  const CANDIDATE_RAYS = 200000, ptr = { worker: null, busy: null, next: null, seq: 0 };
  function previewScene() {                          // the user's own target plane (not the solver's 25 m one): the map you know
    const sc = ui.store.scene;
    return RF.U.deepCopy(Object.assign({ source: sc.source, emitters: sc.emitters || [], target: sc.target, envelope: sc.envelope, sim: sc.sim, modeA: { paint: RF.Solvers.paintOf(sc) }, mode: sc.mode }, sc.mode === 'D' ? { modeD: sc.modeD } : {}));
  }
  function tracePreview(job, msg) { const req = { job, msg }; if (ptr.busy) ptr.next = req; else sendPreview(req); }
  function sendPreview(req) {
    if (!ptr.worker) {
      try { ptr.worker = new Worker('js/preview-worker.js'); ptr.worker.onmessage = onTraced; ptr.worker.onerror = () => { ptr.busy = null; }; }
      catch (e) { ui.previewTrace = false; return; }
    }
    const sc = ui.store.scene, ff = sc.mode === 'D' && RF.Spec && RF.SpecUI ? RF.SpecUI.previewFF(sc) : null;
    req.id = ++ptr.seq; ptr.busy = req;
    try { ptr.worker.postMessage({ id: req.id, scene: previewScene(), surfaces: req.msg.surfaces, rays: CANDIDATE_RAYS, bounces: req.msg.needs && req.msg.needs.bounces, ff }); }
    catch (e) { ptr.busy = null; }
  }
  function onTraced(e) {
    const d = e.data, req = ptr.busy; ptr.busy = null;
    if (ptr.next) { const n = ptr.next; ptr.next = null; if (ui.solving === n.job) sendPreview(n); }
    if (!req || d.id !== req.id || d.type !== 'traced') return;
    const w = ui.watch; if (!w || w.seq !== req.job.seq) return;
    w.traced = { label: req.msg.label, grid: d.grid, res: d.res, rays: d.rays, ms: d.ms, fidelity: d.fidelity, ff: d.ff, st: d.st, fid: d.fid, ph: d.ph };
    renderPreviewStats();
    ui.watchDirty = true; schedule();
  }
  // the footer follows the newest traced candidate while a solve runs (Solver → "Live numbers"); the real run's
  // numbers come back when the result is traced. Coarse (200k rays) and marked as a preview.
  try { ui.previewStats = localStorage.getItem('flux/previewStats') !== '0'; } catch (e) { ui.previewStats = true; }
  ui.setPreviewStats = (on) => { ui.previewStats = !!on; try { localStorage.setItem('flux/previewStats', on ? '1' : '0'); } catch (e) { /* ignore */ } if (!on && ui.run) renderStats(!ui.run.ctx.done); else renderPreviewStats(); };
  function previewStatsOn() { const w = ui.watch; return !!(ui.previewStats && ui.watchOn && isPaint(ui.store.scene.mode) && ui.solving && w && w.seq === ui.solving.seq && !w.failed && w.traced && w.traced.st); }
  function renderPreviewStats() {
    if (!previewStatsOn()) return false;
    const t = ui.watch.traced;
    P.renderStats(ui, t.st, { running: false, fid: t.fid || null, photo: t.ph || null, previewOf: (t.label || 'candidate') + ' · ' + Math.round(t.rays / 1000) + 'k rays' });
    return true;
  }
  function dropWatch() { if (!ui.watch) return; ui.watch = null; ui.watchDirty = true; P.renderNotices(ui); schedule(); }
  function prepWatch() {                             // the preview's draw model: its own compiled surfaces, tinted ('P')
    const w = ui.watch; if (!watchShown() || w.model) return;
    try { const G = RF.Geo.compile(w.msg.surfaces); w.model = RF.Render.buildDrawModel(ui.store.scene, { G }); for (const p of w.model.polys) p.g = 'P'; }
    catch (e) { w.model = { polys: [], P: { G: { n: 0, metas: [] } } }; }
  }
  // the model the 3D views draw: the scene's own (lenses, other groups) with the reflector swapped for the preview
  function viewModel() {
    if (!watchShown() || !ui.watch.model || !ui.model) return ui.model;
    const w = ui.watch; if (w.view && w.view.base === ui.model && w.view.of === w.model) return w.view.m;
    const m = { polys: ui.model.polys.filter((p) => p.g !== 'A').concat(w.model.polys), P: w.model.P, scene: ui.model.scene };
    w.view = { base: ui.model, of: w.model, m }; return m;
  }
  function drawWatchHeat() {                         // the preview's own grid on the Result map (false: none given)
    const w = ui.watch, m = w && w.msg; if (!watchShown()) return false;
    const src = m.grid ? m : w.traced;
    if (src && src.grid && w.heatOf !== src) {                       // also the Scene view's texture while the preview shows
      const g = src.grid, lit = []; for (let i = 0; i < g.length; i++) if (g[i] > 0) lit.push(g[i]);
      lit.sort((a, b) => a - b); w.heat = R2.gridCanvas(g, src.res, w.heat, RF.Engine.pctl(lit, 0.995)); w.heatOf = src;
    }
    if (ui.store.scene.mode === 'D' && ui.display === 'ff') {        // the far field: a traced candidate's, else the design's
      if (m.grid || !w.traced || !w.traced.ff || !RF.SpecUI) return false;
      RF.SpecUI.drawFarFieldPreview(ui, document.getElementById('heat-canvas'), ui.vHeat, w.traced); alignFigure('heat-canvas', ui.vHeat);
      return true;
    }
    if (!src || !src.grid) return false;
    R2.drawGridPanel(document.getElementById('heat-canvas'), ui.vHeat, w.heat, ui.store.scene.target.res, null);
    alignFigure('heat-canvas', ui.vHeat);
    return true;
  }
  const pctS = (x) => Math.round(100 * x) + '%';
  function watchSummary(m) {
    if (m.spec) return m.spec.n.fail + ' fail' + (m.spec.n.fail === 1 ? '' : 's') + ' · ' + m.spec.n.unsure + ' unsure';
    if (m.fidelity) return 'fidelity ' + pctS(m.fidelity.fidelity);
    return '';
  }
  function syncWatchBadges() {
    const on = watchShown(), w = ui.watch;
    for (const id of ['scene-canvas', 'surface-canvas', 'heat-canvas']) {
      const cv = document.getElementById(id), wrap = cv && cv.parentElement; if (!wrap) continue;
      let b = wrap.querySelector('.watch-badge');
      if (!b) { if (!on) continue; b = P.el('div', { class: 'watch-badge', 'data-badge': id }); wrap.append(b); }
      b.hidden = !on; if (!on) continue;
      const m = w.msg, sum = watchSummary(m), heat = id === 'heat-canvas';
      const t = (w.failed ? 'NOT APPLIED' : 'PREVIEW') + (m.label ? ' · ' + m.label : '') + (heat ? (m.grid ? (sum ? ' · ' + sum : '') : w.traced ? ' · map: traced ' + (w.traced.label || 'candidate') + (w.traced.fidelity ? ' · fidelity ' + pctS(w.traced.fidelity.fidelity) : '') : ' · map: current design') : (sum && !m.grid ? ' · ' + sum : ''));
      if (b.textContent !== t) b.textContent = t;
      b.classList.toggle('failed', !!w.failed); b.title = (w.failed ? 'The last candidate of a solve that did not finish: not applied. ' : 'What ' + w.name + ' is trying now (preview #' + w.n + '): the real result replaces it when the solve finishes. ') + (m.note || '');
    }
  }
  // a solve that ended without a result: keep its last preview (if any) and say what happened.  true = handled (noticed).
  function solveFailed(job, kind, why) {
    if (kind === 'replaced' || kind === 'forgotten') { dropWatch(); return true; }
    const w = ui.watch && ui.watch.seq === job.seq ? ui.watch : null, secs = (performance.now() - job.t0) / 1000;
    const clock = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const at = w && w.msg && w.msg.label ? ' at ' + w.msg.label : '', kept = '; your previous design is kept.';
    const text = kind === 'timeout' ? job.name + ' ran past its ' + Math.round((job.budgetMs || RF.SolverHost.BUDGET.ms) / 1000) + ' s budget and was stopped' + at + ' (' + clock + ')' + kept
      : kind === 'crash' ? job.name + ': the solver worker crashed after ' + secs.toFixed(0) + ' s' + at + ' (' + clock + ', ' + why + ')' + kept
      : kind === 'user' ? 'You stopped ' + job.name + ' after ' + secs.toFixed(0) + ' s' + at + ' (' + clock + ')' + kept
      : job.name + ' failed after ' + secs.toFixed(0) + ' s' + at + ' (' + clock + '): ' + why + kept;
    if (!w) { if (kind === 'user') return false; ui.watch = { seq: job.seq, name: job.name, meta: job.meta, version: job.version, t0: job.t0, n: 0, msg: null }; }
    ui.watch.failed = { kind, why, text, clock };
    ui.watchDirty = true; P.renderNotices(ui); schedule();   // the notice that stays (renderSolveFail), not a fading one
    return true;
  }
  // the persistent notice (P.renderNotices draws it above the fading ones)
  ui.renderSolveFail = function (box) {
    const w = ui.watch; if (!w || !w.failed) return;
    const kids = [P.el('span', {}, w.failed.text)];
    if (w.msg && w.msg.surfaces && w.msg.surfaces.length) {
      const use = P.el('button', { type: 'button', class: 'primary', id: 'btn-use-candidate', title: 'Apply the last preview (' + (w.msg.label || 'unlabelled') + ') as the design: the app verifies it like any result (envelope, LED clearance, facet budget)' }, 'Use last candidate');
      use.addEventListener('click', ui.useCandidate); kids.push(use);
    } else kids.push(P.el('span', { class: 'note' }, ' (the solver sent no preview to fall back on)'));
    const x = P.el('button', { type: 'button', class: 'text', title: 'Hide this notice and the candidate' }, 'Dismiss');
    x.addEventListener('click', dropWatch); kids.push(x);
    box.append(P.el('div', { class: 'solve-fail', id: 'solve-fail', role: 'alert' }, ...kids));
  };
  // The one-time question after a solve that ran while the tab was hidden (SolverHost.askAwake; the OS slows a background tab 4-5x): keep solving at full speed with an
  // inaudible tone?  Either answer is stored (Simulation → Advanced has the same setting), so it is asked once.  The click is the user gesture audio needs.
  ui.renderAwakePrompt = function (box) {
    const H = RF.SolverHost; if (!H || !H.askAwake || !H.askAwake()) return;
    const yes = P.el('button', { type: 'button', class: 'primary', id: 'btn-awake-yes', title: 'Play an inaudible tone while a solve runs so the browser does not slow this tab down when it is in the background' }, 'Keep it fast');
    const no = P.el('button', { type: 'button', class: 'text', id: 'btn-awake-no', title: 'Do not ask again; Simulation → Advanced has the setting' }, 'No thanks');
    yes.addEventListener('click', () => { H.answerAwake(true); P.renderNotices(ui); ui.refreshPanels(); }); no.addEventListener('click', () => { H.answerAwake(false); P.renderNotices(ui); ui.refreshPanels(); });
    box.append(P.el('div', { class: 'solve-fail', id: 'awake-prompt', role: 'alert' }, P.el('span', {}, 'The last solve ran while this tab was in the background, which the browser slows 4-5x. Keep solves at full speed there by playing an inaudible tone while they run? '), yes, no));
  };
  if (typeof document !== 'undefined') document.addEventListener('flux-awake-ask', () => { if (ui.store) P.renderNotices(ui); });
  ui.useCandidate = function () {
    const w = ui.watch, store = ui.store; if (!w || !w.failed || !w.msg) return null;
    if (ui.solving || store.version !== w.version || RF.Solvers.current(store.scene) !== w.meta.id) { store.notice('The scene or the solver changed since that solve: its candidate would describe old settings, so it was not applied. Rebuild instead.'); dropWatch(); return null; }
    ui._histHint = 'Use last candidate (' + w.name + ')';
    const rep = C.applyCandidate(store, w.msg, w.meta);
    ui.watch = null; ui.watchDirty = true;
    store.notice(rep.error ? rep.error : 'Applied the last candidate of ' + w.name + (w.msg.label ? ' (' + w.msg.label + ')' : '') + ', verified by the app: ' + rep.placed + ' placed' + (rep.parts ? ' + ' + rep.parts + ' parts' : '') + (rep.warnings.length ? ' · ' + rep.warnings.join(' ').replace(/\.$/, '') : ' · envelope, clearance and budget ok') + '.');
    ui.refreshPanels(); ui.needCompile = true; ui.autosave(); schedule();
    return rep;
  };

  // ---------------------------------------------------------------- run loop
  ui.requestRun = function (interactive) {
    if (ui.safeMode) return;
    if (ui.bootPending) bootMark(true);
    ui.needCompile = true; ui.previewRun = !!interactive;
    schedule();
  };
  // rAF drives the loop; a timer fallback keeps it alive in hidden tabs (rAF is paused there),
  // where bigger slices are fine because there is no UI to keep responsive.
  // stale = paint mode, the design no longer matches the settings, and no solve is queued or running
  const stale = () => isPaint(ui.store.scene.mode) && ui.store.dirty.has('A') && !ui.pendingA && !ui.solveArmed && !ui.solving;
  function refreshRefine() {                         // also when a solve starts or ends / the design goes stale (canRefine reads both)
    P.refreshExports(ui);
    const run = ui.run, b = document.getElementById('btn-refine'); if (!run) return;
    if (b) { const d = !ui.canRefine(), t = run.ctx.N < REFINE_MAX ? 'Refine → ' + RF.U.fmtInt(Math.min(REFINE_MAX, 2 * run.ctx.N)) + ' rays' : 'Refine (at 50M)'; if (b.disabled !== d) b.disabled = d; if (b.textContent !== t) b.textContent = t; }
    ui._refineN = run.ctx.N;
  }
  function markStale() {
    const on = stale();
    refreshRefine();
    for (const id of ['btn-generate', 'btn-generate-top']) { const b = document.getElementById(id); if (b) { b.classList.toggle('stale', on); b.title = on ? 'Changed since the last solve: rebuild to see it' : 'Re-solve the reflector for the painted target and re-trace'; } }
  }
  function schedule() {
    if (ui.raf) return;
    ui.raf = requestAnimationFrame(tick);
    ui.tmo = setTimeout(tick, 80);
  }
  // One bad frame must not end the loop: an exception in any draw or update is reported once per message, and the next frame is
  // always scheduled when work remains.  guard() isolates a single draw so the rest of the frame (trace step, status) still runs.
  function tickError(e) { const m = String(e && e.message || e); if (ui._tickErr !== m) { ui._tickErr = m; console.error('frame error:', e); if (ui.store) ui.store.notice('Display error (' + m + '): the app keeps running; please reload if the views look wrong.'); } }
  function guard(fn) { try { return fn(); } catch (e) { tickError(e); } }
  function tick() {
    try { tickFrame(); } catch (e) { tickError(e); ui.sceneDirty = false; ui.watchDirty = false; }
    const run = ui.run;
    if ((run && !run.ctx.done) || (ui.pendingA && ui.store.dirty.has('A')) || ui.solveArmed) schedule();
  }
  function tickFrame() {
    cancelAnimationFrame(ui.raf); clearTimeout(ui.tmo);
    ui.raf = 0;
    const now = performance.now(), store = ui.store;
    if (ui.safeMode) { ui.pendingA = 0; ui.solveArmed = false; return; }
    if (ui.pendingA && !ui.interacting && now >= ui.pendingA && store.dirty.has('A') && !ui.solveArmed) {
      ui.solveArmed = true; ui.setStatus('Rebuilding reflector…'); ui.progress('solve');   // let this frame paint first
    } else if (ui.solveArmed) {
      ui.solveArmed = false; ui.pendingA = 0;
      const t0 = performance.now(), def = RF.Solvers.get(RF.Solvers.current(store.scene));
      if (def.worker || (RF.SolveCache && RF.SolveCache.enabled())) { // cache lookups are async too
        // a worker solver (bundled or loaded): stay responsive
        // a newer request replaces a running solve: stop it (its result would describe old settings)
        if (ui.solving) stopWorkerSolve('replaced by a newer request');
        if (ui.watch) dropWatch();                       // a new solve: an older one's preview / failure notice no longer applies
        const seq = ++ui.solveSeq, job = ui.solving = { seq, name: def.name, t0, pct: null, stage: '', meta: RF.Solvers.metaOf(store.scene), version: store.version };
        solveStatus(); showStop(true);
        C.regenerateAAsync(store, (pct, stage) => { if (ui.solving === job) { job.pct = pct; job.stage = stage || job.stage; solveStatus(); } }, () => seq === ui.solveSeq, (msg) => onPreview(job, msg)).then((rep) => {
          if (seq !== ui.solveSeq) return;                // superseded: a newer solve owns the UI
          ui.solving = null; showStop(false); ui.lastGenMs = performance.now() - t0;
          if (ui.watch && ui.watch.seq === seq) { ui.watch = null; ui.watchDirty = true; }   // the verified result replaces the preview
          if (!rep) { ui.refreshPanels(); schedule(); return; }   // scene changed meanwhile: result dropped, dirty A stays (the edit already queued its own auto-solve if its switch is on)
          ui.refreshPanels(); ui.needCompile = true; ui.autosave(); schedule();
        }, (err) => {
          if (seq !== ui.solveSeq) return;
          ui.solving = null; showStop(false);               // dirty A stays set: this solve's result was never applied, the kept design is out of date
          if (err && err.aborted) { job.budgetMs = err.budgetMs; if (!solveFailed(job, err.kind, err.message)) store.notice('Solve stopped (' + def.name + ', ' + err.message + '). The previous design is kept.'); ui.setStatus('stopped — design out of date, press Rebuild'); ui.progress('done'); ui.refreshPanels(); schedule(); return; }
          if (!store.reports.A) store.reports.A = { error: 'Solver ' + def.name + ': ' + err.message, warnings: [], placed: 0 };
          solveFailed(job, 'error', err.message); ui.refreshPanels(); schedule();
        });
        return;
      }
      stopWorkerSolve('replaced by ' + def.name);        // a page solver wins over a worker solve still running (its preview would sit on the new design)
      C.regenerateA(store); ui.lastGenMs = performance.now() - t0;
      ui.refreshPanels(); ui.needCompile = true; ui.autosave();
    }
    if (ui.watchDirty) {                               // a new preview (or the watch ended): at most once per frame
      const tw = performance.now(); ui.watchDirty = false; prepWatch(); ui.sceneDirty = true;
      guard(() => { if (!drawWatchHeat() && ui.run) drawHeat(); });
      guard(syncWatchBadges); ui.watchStats.prepMs += performance.now() - tw;   // compile + map image + badges (the view redraw is any frame's)
    }
    if (ui.needCompile) {
      ui.needCompile = false;
      const sc = store.scene;
      const Pc = RF.Engine.prepare(sc, RF.State.allSurfaces(sc));
      ui.model = RF.Render.buildDrawModel(sc, Pc); ui.model.scene = sc;
      // the optics-only view follows the optics: refit when their bounding box changes
      const key = Pc.G.n + ':' + Pc.G.lo.concat(Pc.G.hi).map((v) => Math.round(v * 10)).join(',');
      if ((key !== ui.surfKey || !ui.camS.fitted) && !ui.interacting && !(ui.camS.fitted && (ui.camS.userMoved || ui.camS.holdFit))) {   // also: never fitted yet (load order); a view you moved or are editing in stays put
        ui.surfKey = key;
        refitSurfaces();
      }
      if (ui.bootPending) bootMark(true);
      const limit = RF.GpuTrace && RF.GpuTrace.rayLimit();
      const nAsk = sc.sim.rays, nCap = limit && limit.mobile ? (ui.explicitRays === nAsk ? nAsk : Math.min(nAsk, limit.cap)) : RF.GpuTrace ? RF.GpuTrace.capRays(nAsk) : nAsk, N = ui.previewRun ? Math.min(nAsk, PREVIEW_RAYS) : nCap;   // nCap: this device's ray cap (js/gpu-trace.js rayCap), liftable in Simulation → Advanced
      ui.explicitRays = false;
      Pc.recordHits = true;
      if (sc.mode === 'D' && RF.SpecUI) { Pc.ffStreams = RF.SpecUI.streams(sc); Pc.guideLearn = true; }   // Spec mode judges the far field: bin every ray's last leg as it goes (∞, 25 m, 10 m, target)
      ui.run = { P: Pc, ctx: RF.Engine.newCtx(Pc, N, ui.rayPaths === undefined ? 240 : ui.rayPaths), preview: ui.previewRun, started: now, capped: !ui.previewRun && nCap < nAsk ? { asked: nAsk, why: RF.GpuTrace.rayLimit().why } : null };
      ui.lastHeat = 0; ui.sceneDirty = true;
    }
    const run = ui.run;
    let justDone = false;
    if (run && !run.ctx.done) {
      // GPU trace (Simulation → Advanced): one batch in flight, sized to ~GPU_BATCH_MS from the measured rate; it lands between frames.
      // A GPU error drops this run back to the CPU from where it got to (ctx.gpuError)
      if (RF.GpuTrace && RF.GpuTrace.use(run.ctx)) {
        if (!run.ctx._gpuBusy) {
          const rate = ui._gpuRate || 2e6, batch = Math.max(65536, Math.min(RF.GpuTrace.batchMax(), Math.round(rate * (run.preview ? 30 : GPU_BATCH_MS) / 1000))), t0 = performance.now(), n0 = run.ctx.next;
          RF.GpuTrace.step(run.ctx, batch, (err) => { if (!err) ui._gpuRate = (run.ctx.next - n0) / Math.max(1e-3, (performance.now() - t0) / 1000); else console.warn('GPU trace failed, continuing on the CPU:', err); run.ctx._landed = true; schedule(); });
        }
      } else RF.Engine.step(run.ctx, document.hidden ? 200 : run.preview ? 12 : TRACE_STEP_MS);
      justDone = run.ctx.done;
    }
    if (run && run.ctx._landed) { run.ctx._landed = false; justDone = justDone || run.ctx.done; }
    if (run && (justDone || now - ui.lastHeat > (run.preview ? 90 : TRACE_UI_MS))) { guard(drawHeat); ui.lastHeat = now; ui.sceneDirty = true; }
    if (run) {
      const c = run.ctx, pct = c.N ? c.next / c.N : 1;
      if (ui.solving) { /* the solve owns the status line and the bar until it ends */ }
      else if (!ui.solveArmed) ui.progress(c.done ? 'done' : 'trace', pct);
      if (ui.solving) { /* see solveStatus() */ }
      else if (stale()) ui.setStatus('out of date — press Rebuild');
      else if (!ui.pendingA || !store.dirty.has('A')) ui.setStatus(c.done ? (run.preview ? 'preview' : 'up to date') : 'tracing ' + Math.floor(100 * c.next / c.N) + '%' + (run.preview ? ' (preview)' : ''));   // counts + ms live in the footer
      else ui.setStatus('design changed — regenerating when you pause…');
    }
    if (run && (justDone || now - ui.lastStats > (run.preview ? 300 : TRACE_UI_MS))) { guard(() => renderStats(!run.ctx.done)); ui.lastStats = now; }
    if (run && (justDone || ui._refineN !== run.ctx.N)) refreshRefine();
    markStale();
    if (ui.sceneDirty) { guard(drawSceneView); guard(drawSurfaceView); guard(drawLeft); ui.sceneDirty = false; }
    if (ui.bootPending && run && run.ctx.done && !run.preview && !ui._tickErr) { ui.bootPending = false; bootMark(false); }
  }
  // Refine: keep tracing the finished run up to ×2 the rays (exactly the run a bigger ray count would have made: see Engine.extend)
  const REFINE_MAX = 5e7;
  ui.canRefine = () => !!(ui.run && ui.run.ctx.done && !ui.run.preview && ui.run.ctx.N < REFINE_MAX && !ui.solving && !ui.store.dirty.has('A'));
  ui.refine = function (factor) {
    if (!ui.canRefine()) return false;
    const run = ui.run, N2 = Math.min(REFINE_MAX, Math.round(run.ctx.N * (factor || 2)));
    if (!allowLargeRun(N2)) return false;
    // Spec mode: the new rays go preferentially where the window is dim (test points, zone III), weighted so nothing is biased
    const guide = run.ctx.gl ? RF.Engine.buildGuide(run.ctx) : null;
    run.ctx = RF.Engine.extend(run.ctx, N2, guide); run.refined = true; run.guided = !!guide || run.guided;
    ui.setStatus('refining to ' + RF.U.fmtInt(N2) + ' rays'); ui.lastHeat = 0; schedule();
    return true;
  };
  // leave the graded beam that came with a link (js/graded-beam.js) for a trace made here, up to its ray count.  Always asks: it can take minutes
  ui.retraceGraded = function () {
    const g = ui.graded, run = ui.run; if (!g || !ui.canRefine()) return false;
    const N = Math.min(REFINE_MAX, g.rays), ms = run.ctx.elapsed * Math.max(0, N / run.ctx.N - 1), t = !(ms > 0) ? '' : ms < 9e4 ? ' At this device’s speed so far that is about ' + Math.max(1, Math.round(ms / 1000)) + ' s.' : ' At this device’s speed so far that is about ' + Math.round(ms / 6e4) + ' min.';
    if (!confirm('Trace ' + N.toLocaleString() + ' rays in this browser?' + t + ' The graded beam is put away; open the link again to get it back.')) return false;
    ui.graded = null; ui.spec = null;
    if (N > run.ctx.N && !ui.refine(N / run.ctx.N)) { ui.graded = g; return false; }
    renderStats(!ui.run.ctx.done); return true;
  };
  // Spec mode measures paint fidelity against the solver's working target (spec floors / ceilings + the painting)
  const paintScene = (s) => (s.mode === 'D' && RF.Spec ? Object.assign({}, s, { mode: 'A', modeA: Object.assign({}, s.modeA, { paint: RF.Spec.workingPaint(s) }) }) : s);
  function renderStats(running) {
    const run = ui.run; if (!run) return;
    if (renderPreviewStats()) return;                 // a solve's traced candidate owns the footer until its result arrives
    const sc0 = ui.store.scene, sc = paintScene(sc0);
    const st = RF.Engine.stats(run.ctx, sc.mode === 'A' ? { paint: sc.modeA.paint, paintRes: sc.target.res } : null);
    let match = null;
    if (sc.mode === 'A' && run.ctx.next > 0) {
      // intent only exists at paint resolution: sum sim cells into paint cells first
      const gs = RF.Engine.gridTotal(run.ctx), rs = run.P.res, rp = sc.target.res, p = sc.modeA.paint, n = rp * rp;
      const g = RF.Engine.toPaintGrid(gs, rs, rp);
      let sg = 0, sp = 0; for (let i = 0; i < n; i++) { sg += g[i]; sp += p[i]; }
      const mg = sg / n, mp = sp / n; let cov = 0, vg = 0, vp = 0, on = 0;
      for (let i = 0; i < n; i++) { cov += (g[i] - mg) * (p[i] - mp); vg += (g[i] - mg) ** 2; vp += (p[i] - mp) ** 2; if (p[i] > 0) on += g[i]; }
      match = { r: vg > 0 && vp > 0 ? cov / Math.sqrt(vg * vp) : 0, onPaint: sg > 0 ? on / sg : 0 };
    }
    // photometry once per finished run (it walks every surface outline); selection panels reuse it
    if (!running && (!ui.photo || ui.photo.ctx !== run.ctx)) { ui.photo = RF.Photometry.fixture(sc, run.P, run.ctx); ui.photo.ctx = run.ctx; ui.inspCache = null; renderInspector(); }
    // paint fidelity (Mode A): cheap (one pass over paint cells), so it follows the progressive trace; the spot
    // inspector and the fidelity map view read ui.fid
    ui.fid = sc.mode === 'A' && run.ctx.next > 0 ? RF.Photometry.fidelity(sc, run.P, run.ctx) : null;
    if (ui.fid) ui.fid.ctx = run.ctx;
    if (ui.display === 'fid') drawHeat();
    // goal check (Details): what kind of painting this is, and the goal's own measures + guardrails on the finished trace
    // (RF.Modes, the same code Auto judges with).  Once per finished run; ~10–100 ms.
    if (!running && sc0.mode === 'A' && RF.Modes && ui.fid && ui.photo && ui.photo.ctx === run.ctx && (!ui.goal || ui.goal.ctx !== run.ctx)) {
      try {
        const input = RF.Solvers.inputOf(sc), mctx = RF.Modes.context(input, run.ctx.N), cls = RF.Modes.classify(sc.modeA.paint, sc.target.res, mctx.kernelCells);
        const rA = ui.store.reports.A, autoKind = rA && rA.auto && rA.auto.kind, kind = autoKind || cls.kind;
        const tr = { grid: RF.Engine.gridTotal(run.ctx), res: run.P.res, energy: run.ctx.E, fidelity: ui.fid, peakCd: ui.photo.peakCd };
        const tol = rA && rA.solver && rA.solver.settings && rA.solver.settings.tol;
        const ev = RF.Modes.evaluate(kind, RF.Modes.runFromTrace(input, tr, mctx), { tol: tol === undefined ? undefined : tol });
        let recs = []; try { recs = RF.Modes.recommend(kind, cls.features, mctx, input); } catch (e) { /* none */ }
        ui.goal = { ctx: run.ctx, kind, cls, auto: !!autoKind, ev, recs };
      } catch (e) { ui.goal = { ctx: run.ctx, error: e.message }; }
    }
    if (sc0.mode === 'D' && RF.SpecUI) {               // the spec report follows the trace (re-judged at most every 0.7 s, and at the end)
      // force one final judgement when the run ends; after that the cache holds (it rebuilds itself when the run grows
      // or the spec changes). Forcing on every idle redraw re-judged the spec per orbit/zoom frame (~3 s each on FMVSS).
      const judged = ui.spec && !(ui.graded && !ui.spec.graded) && ui.spec.ctx === run.ctx && ui.spec.done && ui.spec.next === run.ctx.next;
      const s = RF.SpecUI.update(ui, !running && !judged);
      if (s && s !== ui._specShown) { ui._specShown = s; RF.SpecUI.render(ui); if (ui.display === 'ff') drawHeat(); }
    }
    P.renderStats(ui, st, { running, preview: run.preview, capped: run.capped, match, fid: ui.fid, photo: !running && ui.photo && ui.photo.ctx === run.ctx ? ui.photo : null, goal: !running && ui.goal && ui.goal.ctx === run.ctx ? ui.goal : null });
    if (!running) {
      const f = RF.Feasibility.analyze(sc, { designReport: sc.mode === 'A' ? ui.store.reports.A : null, stats: st, stampReports: ui.store.reports.B });
      P.renderFeasibility(ui, f, { warnings: sc.mode === 'A' && ui.store.reports.A ? ui.store.reports.A.warnings : [] });
    }
  }

  // ---------------------------------------------------------------- drawing
  function heatValues() {
    const c = ui.run.ctx, n = c.gridD.length;
    const g = RF.Engine.gridTotal(c);
    return ui.display === 'smooth' ? R2.smoothCopy(g, ui.run.P.res) : g;
  }
  // Ray-hits picture: bin every recorded hit into an M×M image, brightness clipped at the 99.5th
  // percentile of lit pixels so one hot pixel doesn't flatten the rest.  M snaps to a power of two
  // (64…2048) and each slot ('panel', 'scene') is cached until M or the hit count changes, so orbiting
  // doesn't re-bin every frame.  Percentile from an evenly strided sample of ≤20k lit pixels.
  const HIT_SIZES = [64, 128, 256, 512, 1024, 2048];
  function hitsCanvas(slot, px) {
    const c = ui.run.ctx, T = ui.run.P.T;
    const M = HIT_SIZES.find((s) => s >= px) || 2048;
    const key = M + ':' + c.nHits, cache = ui.hitsCache || (ui.hitsCache = {});
    const hit = cache[slot];
    if (hit && hit.ctx === c && hit.key === key) return hit.img;
    const buf = new Float64Array(M * M), k = M / (2 * T.half), h = c.hits;
    for (let q = 0; q < 3 * c.nHits; q += 3) {
      let i = Math.floor((h[q] + T.half) * k), j = Math.floor((h[q + 1] + T.half) * k);
      if (i >= M) i = M - 1; if (j >= M) j = M - 1; if (i < 0 || j < 0) continue;
      buf[j * M + i] += h[q + 2];
    }
    let nLit = 0; for (let i = 0; i < buf.length; i++) if (buf[i] > 0) nLit++;
    const stride = Math.max(1, Math.floor(nLit / 20000)), sample = [];
    for (let i = 0, n = 0; i < buf.length; i++) if (buf[i] > 0 && (n++ % stride === 0)) sample.push(buf[i]);
    sample.sort((x, y) => x - y);
    const clip = sample.length ? sample[Math.min(sample.length - 1, Math.floor(0.995 * sample.length))] : 0;
    const img = R2.gridCanvas(buf, M, hit ? hit.img : null, clip);
    cache[slot] = { ctx: c, key, img };
    return img;
  }
  function hitsImage(pres) {
    const dpr = Math.min(2, root.devicePixelRatio || 1), a = ui.vHeat.toScreen(0, pres), b = ui.vHeat.toScreen(pres, 0);
    return hitsCanvas('panel', Math.abs(b[0] - a[0]) * dpr);
  }
  // Scene texture: same picture setting as the panel, sized to the target's on-screen footprint.
  function sceneHeatTexture() {
    if (ui.selImgs && selScene()) return ui.selImgs.tex;      // selection: only its light on the target
    if (!ui.run || ui.display !== 'hits' || !ui.run.ctx.hits) return ui.heatImg;
    const T = RF.Engine.targetFrame(ui.store.scene.target), dpr = Math.min(2, root.devicePixelRatio || 1);
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ui.cam.project(RF.Engine.targetUVtoWorld(T, a * T.half, b * T.half)));
    let edge = 0; for (let i = 0; i < 4; i++) edge = Math.max(edge, Math.hypot(q[(i + 1) % 4][0] - q[i][0], q[(i + 1) % 4][1] - q[i][1]));
    return hitsCanvas('scene', edge * dpr);
  }
  // Fidelity view: each paint cell by its verdict.  Blue = too dim, orange = too bright (deeper = further off, full at
  // ×/÷2), neutral = within ×/÷1.25; unpainted cells show their light (spill) in faint grey.  Protan-safe.
  function fidImage(R) {
    const f = ui.fid; if (!f) return null;
    const cv = ui.fidImg || (ui.fidImg = document.createElement('canvas')); cv.width = cv.height = R;
    const x = cv.getContext('2d'), im = x.createImageData(R, R), bg = [14, 20, 24], ok = [150, 160, 166], lo = [70, 140, 235], hi = [245, 150, 50];
    let gmax = 0; for (let k = 0; k < R * R; k++) if (f.verdict[k] < 0 && f.G[k] > gmax) gmax = f.G[k];
    const inPaint = []; for (let k = 0; k < R * R; k++) if (f.verdict[k] >= 0) inPaint.push(f.G[k]); inPaint.sort((a, b) => a - b);
    const ref = RF.Engine.pctl(inPaint, 0.95) || 1;             // spill brightness relative to the painted area's
    const mix = (a, b, t) => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
      const k = j * R + i, v = f.verdict[k], o = 4 * ((R - 1 - j) * R + i); let c;
      if (v < 0) c = mix(bg, [120, 124, 128], Math.min(1, Math.sqrt(f.G[k] / ref)));
      else if (v === 3) c = mix(bg, hi, 0.35 + 0.65 * Math.min(1, Math.sqrt(f.G[k] / ref)));   // a gap that should be dark
      else if (v === 0) c = ok;
      else { const d = Math.min(1, Math.abs(Math.log2(Math.max(1e-6, f.ratioAt[k])))); c = mix(ok, v === 1 ? lo : hi, 0.45 + 0.55 * d); }
      im.data[o] = c[0]; im.data[o + 1] = c[1]; im.data[o + 2] = c[2]; im.data[o + 3] = 255;
    }
    x.putImageData(im, 0, 0); return cv;
  }
  function drawHeat() {
    if (!ui.run) return;
    if (watchShown() && drawWatchHeat()) return;       // a solve's preview owns the map until its result arrives
    const res = ui.run.P.res, vals = heatValues();
    const si = document.querySelector('[data-control="sim.res"]');           // auto: show the grid actually used
    if (si) { si.disabled = !!ui.store.scene.sim.autoRes; if (si.disabled) si.value = res; }
    // same brightness scale as the ray-hits view: white = 99.5th percentile, not the single max cell
    const litV = []; for (let i = 0; i < vals.length; i++) if (vals[i] > 0) litV.push(vals[i]);
    litV.sort((a, b) => a - b); const clip = RF.Engine.pctl(litV, 0.995);
    ui.heatImg = R2.gridCanvas(vals, res, ui.heatImg, clip); ui.heatImg.clipValue = clip;   // also the 3D scene texture
    ui.selImgs = selImages();
    const sc = ui.store.scene, pres = sc.target.res;
    if (sc.mode === 'D' && ui.display === 'drive' && RF.SpecUI) {  // Spec mode's driver's-eye view: a rendered picture, not a plot
      RF.SpecUI.update(ui); RF.SpecUI.drawDrive(ui, document.getElementById('heat-canvas'), ui.vHeat);
      return;
    }
    if (sc.mode === 'D' && ui.display === 'road' && RF.SpecUI) {  // Spec mode's road view: content = metres on the road
      RF.SpecUI.update(ui); RF.SpecUI.drawRoad(ui, document.getElementById('heat-canvas'), ui.vHeat); alignFigure('heat-canvas', ui.vHeat);
      return;
    }
    if (sc.mode === 'D' && ui.display === 'ff' && RF.SpecUI) {   // Spec mode's far-field view: content = degrees, not the paint grid
      RF.SpecUI.update(ui); RF.SpecUI.drawFarField(ui, document.getElementById('heat-canvas'), ui.vHeat); alignFigure('heat-canvas', ui.vHeat);
      ui.peakInfo = { lux: ui.peakInfo ? ui.peakInfo.lux : '—', res }; return;
    }
    const overlay = sc.mode === 'B' ? R2.stampOverlay(sc, ui.store.reports.B, sc.modeB.selected) : zoneOverlay();
    // The panel's content frame is always the PAINT grid (so taps/stamps map the same at any sim res);
    // the sim image is stretched into it.
    const fidC = ui.display === 'fid' ? fidImage(pres) : null;
    const base = ui.display === 'hits' ? hitsImage(pres) : fidC || ui.heatImg;
    R2.drawGridPanel(document.getElementById('heat-canvas'), ui.vHeat, ui.selImgs ? dimUnder(base, ui.selImgs.over) : base, pres, overlay);
    alignFigure('heat-canvas', ui.vHeat);
    const T = ui.run.P.T, cellArea = (2 * T.half / res) ** 2 * 1e-6;       // m²
    const peak = ui.heatImg.clipValue / Math.max(1e-300, ui.run.ctx.next / ui.run.ctx.N);
    const cb = document.getElementById('colorbar');
    cb.innerHTML = '';
    const fmt = (lx) => (lx >= 100 ? Math.round(lx).toLocaleString() : lx.toPrecision(3));
    const lux = peak / cellArea, luxTxt = fmt(lux);
    // with a selection the bar follows ITS scale (its own peak), and names the full map's peak for comparison
    const selLux = ui.selImgs ? ui.selImgs.clip / Math.max(1e-300, RF.Engine.hitCoverage(ui.run.ctx) / ui.run.ctx.N) / cellArea : null;   // selection light comes from the hit list
    if (fidC) {
      const f = ui.fid, pc = (x) => Math.round(100 * x) + '%';
      cb.append(P.el('i', { style: 'background:linear-gradient(90deg,rgb(70,140,235),rgb(150,160,166) 40%,rgb(150,160,166) 60%,rgb(245,150,50))' }), P.el('div', { class: 'cb-labels' },
        P.el('span', {}, 'dim ' + pc(f.under)), P.el('span', { title: 'Fidelity ' + pc(f.fidelity) + ' = painted cells within ×/÷1.25 (' + pc(f.within) + ') and gaps dark (' + pc(f.gapsDark) + '). Orange outside the paint = a gap that should be dark; grey = other spill (' + pc(f.spill) + ' of target light).' }, 'fidelity ' + pc(f.fidelity)), P.el('span', {}, 'bright / lit gap')));
      ui.peakInfo = { lux: fmt(lux), res }; return;
    }
    cb.append(P.el('i', { style: 'background:' + R2.colorbarCSS() }), P.el('div', { class: 'cb-labels' }, P.el('span', {}, '0'),
      P.el('span', {}, selLux !== null ? 'selection peak ≈ ' + fmt(selLux) + ' lx (full map ' + luxTxt + ')' : 'peak ≈ ' + luxTxt + ' lx')));
    ui.peakInfo = { lux: luxTxt, res };
  }
  // captions / tools line up with the drawn square (the canvas letterboxes it), using the view's own fit
  function alignFigure(id, view) {
    const f = document.getElementById(id).closest('figure');
    if (f && view.fitSq) { const v = Math.floor(view.fitSq) + 'px'; if (f.style.getPropertyValue('--sq') !== v) f.style.setProperty('--sq', v); }
  }
  function drawLeft() {
    const sc = ui.store.scene, cv = document.getElementById('left-canvas');
    if (isPaint(sc.mode)) {
      const spec = sc.mode === 'D' && RF.SpecUI;
      ui.paintImg = R2.gridCanvas(spec && ui.specWorking ? RF.Spec.workingPaint(sc) : sc.modeA.paint, sc.target.res, ui.paintImg);
      R2.drawGridPanel(cv, ui.vLeft, ui.paintImg, sc.target.res, (ctx, view) => {
        const zo = zoneOverlay(true); if (zo) zo(ctx, view);
        if (spec) RF.SpecUI.editorOverlay(ui)(ctx, view);
        if (ui.brushAt) { const b = sc.modeA.brush, p = view.toScreen(ui.brushAt[0], ui.brushAt[1]); ctx.beginPath(); ctx.arc(p[0], p[1], b.size / 2 * view.s, 0, 2 * Math.PI); ctx.strokeStyle = b.erase || ui.modErase ? '#ff9a3d' : '#f2b441'; ctx.lineWidth = 1.5; ctx.stroke(); }
      });
    } else if (sc.mode === 'B') {
      const r = R2.drawPicker(cv, ui.vPick, sc, ui.store.reports.B, sc.modeB.selected);
      ui.pickMarks = r.marks; ui.pickTmax = r.tmax;
    } else {
      const cvo = ui.curveNow();
      const r = R2.drawProfile(cv, ui.vProf, sc, ui.profSel, false, { pairs: ui.profPairs !== false, curve: cvo, selSeg: ui.profSeg, shell: RF.Profile.shellOn(sc.modeC) ? { sh: sc.modeC.shell, sel: ui.store.shellSel } : null });
      ui.profHandles = r.handles;
      const info = document.getElementById('prof-info');
      if (info && cvo) { info.textContent = cvo.nodes.length + ' nodes' + (ui.profSeg >= 0 ? ' · segment ' + (ui.profSeg + 1) : ui.profSel >= 0 ? ' · node ' + (ui.profSel + 1) : ''); info.title = 'Drag a segment to move it, an end to extend it, the diamond to bend it; tap empty space to extend the chain.'; }   // short on purpose: a wrapping line resizes the canvas mid-drag
      else if (info && sc.modeC.shell && RF.Profile.shellOn(sc.modeC)) { info.title = 'The Editor shows the shell\u2019s cross-section and does not edit it: change the shape with the preset or Shell conic numbers, tap a ring here or a cell in the map to select it.'; info.textContent = 'Facet shell · ' + sc.modeC.shell.nRad + ' rings × ' + sc.modeC.shell.nAng + ' sectors'; }
      else if (info) { info.title = ''; info.textContent = sc.modeC.profile.length < 2 ? 'Empty profile — tap to add points, or use “Apply preset to profile” in the sidebar.' : sc.modeC.profile.length + ' points · ' + (ui.profSel >= 0 ? 'point ' + (ui.profSel + 1) + ' selected' : 'tap empty space to add a point'); }
    }
    alignFigure('left-canvas', isPaint(sc.mode) ? ui.vLeft : sc.mode === 'B' ? ui.vPick : ui.vProf);
  }
  // WebGL scene view + Result display 'hits' (no selection): every recorded ray hit as a point on the target plane (the Canvas 2D view shows them binned into a texture)
  function glHits() {
    const run = ui.run; if (!(RF.RenderGL && RF.RenderGL.on()) || ui.display !== 'hits' || !run || !run.ctx.hits || !run.ctx.nHits || selScene()) return null;
    const c = run.ctx; return { n: c.nHits, uv: c.hits, b: c.hitB, key: c };
  }
  function drawSceneView() {
    if (!ui.model) return;
    const sc = ui.store.scene, wv = watchShown() && ui.watch.model;   // a solve preview: no rays (they belong to the old design)
    const gh = !wv && glHits();
    ui.handles = RF.Render.drawScene(document.getElementById('scene-canvas'), ui.cam, {
      scene: sc, model: viewModel(), paths: selScene() ? selScene().paths : ui.run ? ui.run.ctx.paths : null, heatCanvas: wv ? ui.watch.heat || null : gh ? null : sceneHeatTexture(), hits: gh || null, showRays: !wv && (ui.showRays || !!selScene()), setup: !!ui.setup,
      selPrimary: selScene() ? selScene().primaries : null, selSecondary: selScene() ? selScene().secondary : null,
      activeHandle: ui.activeHandle, preview: ui.preview && performance.now() < ui.preview.until ? ui.preview.pts : null, highlight: ui.highlight, sel: selEmph(true),
    });
    const hint = document.getElementById('scene-hint');
    hint.classList.toggle('dragging', !!ui.activeHandle);
    hint.textContent = ui.activeHandle ? 'dragging ' + ui.activeHandle.label : (ui.turntable ? 'drag: orbit (level)' : 'drag: orbit (free)') + ' · pinch/wheel: zoom · two fingers/shift-drag: pan' + (ui.setup ? ' · handles: source, axis tip, envelope faces, target' : ' · Setup shows the edit handles (also in Optics)');
  }
  function drawSurfaceView() {
    if (!ui.model) return;
    const wv = watchShown() && ui.watch.model;
    const model = viewModel(), manufacturability = RF.ManufacturabilityUI.overlay(ui, model, wv);
    ui.handlesS = RF.Render.drawSurfaceView(document.getElementById('surface-canvas'), ui.camS, { scene: ui.store.scene, model, manufacturability, style: ui.surfaceView, envelope: ui.opticsEnv !== false, activeHandle: ui.activeHandle, handles: ui.opticsSetup !== false, sel: wv ? null : selEmph(false), selPrimary: !wv && selInfo() ? selInfo().primaries : null, selSecondary: !wv && selInfo() ? selInfo().secondary : null });
    renderSelChips();
  }

  // camera fitting
  ui.fit = function (mode) {
    ui.fitMode = mode; ui.cam.userMoved = ui.camS.userMoved = false;
    {   // always rebuild: surfaces can be regenerated into the same scene object (stale model ⇒ bad fit on load)
      const Pc = RF.Engine.prepare(ui.store.scene, RF.State.allSurfaces(ui.store.scene));
      ui.model = RF.Render.buildDrawModel(ui.store.scene, Pc); ui.model.scene = ui.store.scene;
    }
    const sc = ui.store.scene, pts = [sc.source.pos];
    const e = sc.envelope;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) pts.push([e.center[0] + sx * e.half[0], e.center[1] + sy * e.half[1], e.center[2] + sz * e.half[2]]);
    // fit to the actual surface outlines (a revolved surface's origin is just the source point)
    const outlinePts = [];
    if (ui.model) for (const p of ui.model.polys) for (const q of p.pts) outlinePts.push(q);
    pts.push(...outlinePts);
    const cvs = document.getElementById('scene-canvas').getBoundingClientRect();
    ui.cam.w = cvs.width; ui.cam.h = cvs.height;
    if (mode === 'all') {
      const T = RF.Engine.targetFrame(sc.target);
      for (const a of [-1, 1]) for (const b of [-1, 1]) pts.push(RF.Engine.targetUVtoWorld(T, a * T.half, b * T.half));
    }
    ui.cam.fit(pts, 0.1);
    const cs = document.getElementById('surface-canvas').getBoundingClientRect();
    ui.camS.w = cs.width; ui.camS.h = cs.height; ui.camS.R = ui.cam.R.map((r) => r.slice());
    ui.camS.fit(opticsFitPoints(), 0.12); ui.camS.holdFit = false;
    for (const b of document.querySelectorAll('[data-fit]')) b.classList.toggle('on', b.dataset.fit === mode);
    ui.sceneDirty = true; schedule();
  };

  // ---------------------------------------------------------------- canvas interactions
  function interact(on) {
    const was = ui.interacting;
    ui.interacting = on;
    if (was && !on) {                                   // gesture ended: refine to full quality
      // only a gesture that moved something (a handle) may start a solve: orbiting a view with the design already out of
      // date (a sidebar setting, 'settings' switch off) re-solved on every spin (Anya, 09-30)
      if (ui.movedSomething && ui.store.dirty.has('A') && ui.store.autoA) ui.pendingA = performance.now() + 250;
      if (ui.movedSomething) { ui.movedSomething = false; ui.requestRun(false); ui.autosave(); ui.refreshPanels(); }
      ui.activeHandle = null; ui.sceneDirty = true; schedule();
    }
  }
  // click-to-focus: was this canvas's pane active when the press began (press) / is it now (wheel)?
  // Phones show one pane at a time, and that pane is always the active one.
  const liveFor = (cv) => (press) => { const el = cv.closest('.pane'); return !el || phone() || (press ? !!el._wasActive : el.classList.contains('active')); };
  function wireScene() {
    const cv = document.getElementById('scene-canvas');
    const nearestHandle = (list, x, y) => {
      let best = null, bd = Infinity;
      for (const h of list || []) { const d = Math.hypot(h.x - x, h.y - y); if (d <= Math.max(h.r, 14) && d < bd) { best = h; bd = d; } }
      return best;
    };
    RF.Input.attach(cv, {
      isLive: liveFor(cv), cold: 'view',
      onInteract: interact,
      hitTest(x, y) { return ui.setup ? nearestHandle(ui.handles, x, y) : null; },   // Scene handles only in Setup mode
      onDragStart(h) { ui.activeHandle = h; },
      onDrag(h, x, y, dx, dy) { dragHandle(h, ui.cam, dx, dy); },
      onDragEnd() {},
      onTap(x, y, h, e) { if (!h && ui.selScene !== false) tapPick(ui.cam, x, y, e); },
      onPrimary(x, y, dx, dy) { ui.cam[ui.turntable ? 'turntable' : 'orbit'](dx, dy); ui.cam.userMoved = true; ui.sceneDirty = true; schedule(); },
      onPan(dx, dy) { ui.cam.pan[0] += dx; ui.cam.pan[1] += dy; ui.cam.userMoved = true; ui.sceneDirty = true; schedule(); },
      onZoom(f, x, y) { ui.cam.zoomAt(f, x, y); ui.cam.userMoved = true; ui.sceneDirty = true; schedule(); },
    });
    // Drag a setup handle in whichever view it was grabbed (screen deltas → world through that view's camera)
    const ENV_MIN = 0.1;                             // mm: thinnest envelope a face drag can make
    function dragHandle(h, cam, dx, dy) {
        const sc = ui.store.scene;
        const along = (axis) => {                        // world distance moved along a unit axis
          const sv = [V.dot(cam.R[0], axis) * cam.scale, -V.dot(cam.R[1], axis) * cam.scale];
          const l2 = sv[0] * sv[0] + sv[1] * sv[1];
          return l2 > 1e-9 ? (dx * sv[0] + dy * sv[1]) / l2 : 0;
        };
        if (h.id === 'src') C.actions.moveSource(ui.store, V.add(sc.source.pos, cam.screenToWorldDelta(dx, dy)));
        else if (h.id === 'axis') {
          h.tip = V.add(h.tip, cam.screenToWorldDelta(dx, dy));
          C.actions.setSourceAxis(ui.store, V.sub(h.tip, sc.source.pos));
        } else if (h.id === 'env') {
          const ax = [0, 0, 0]; ax[h.axis] = 1;
          const d = along(ax), e = sc.envelope;
          const lo = e.center[h.axis] - e.half[h.axis], hi = e.center[h.axis] + e.half[h.axis];
          // the face follows the pointer's accumulated travel (not the live width), so pushing it past the opposite face stops at a
          // minimum thickness and dragging back un-sticks it; a new drag, or an edit from elsewhere, restarts from the face itself
          const face = h.sign > 0 ? hi : lo, st = dragHandle.env;
          if (!st || st.h !== h || Math.abs(st.face - face) > 1e-9) dragHandle.env = { h, face, raw: face };
          dragHandle.env.raw += d;
          let nlo = lo, nhi = hi;
          if (h.sign > 0) nhi = Math.max(lo + ENV_MIN, dragHandle.env.raw); else nlo = Math.min(hi - ENV_MIN, dragHandle.env.raw);
          dragHandle.env.face = h.sign > 0 ? nhi : nlo;
          const c = e.center.slice(); c[h.axis] = (nlo + nhi) / 2;
          C.actions.setEnvelopeCenter(ui.store, c); C.actions.setEnvelopeHalf(ui.store, h.axis, (nhi - nlo) / 2);
        } else if (h.id === 'tgt') {
          C.actions.setTargetDistance(ui.store, sc.target.distance + along([1, 0, 0]));
        }
        ui.movedSomething = true;
        ui.store.commit({ deferA: true });
        if (ui.store.dirty.has('A') && ui.store.autoA) ui.pendingA = performance.now() + 600;
        P.syncControls(ui);
        ui.requestRun(true);
    }
    // Optics: the fixture's own view — source, emission axis and envelope faces are edited here
    const cs = document.getElementById('surface-canvas');
    RF.Input.attach(cs, {
      isLive: liveFor(cs), cold: 'view',
      onInteract: interact,
      hitTest(x, y) { return ui.opticsSetup !== false ? nearestHandle(ui.handlesS, x, y) : null; },
      onDragStart(h) { ui.activeHandle = h; ui.camS.holdFit = true; orbitTouched(); },   // don't re-frame the view you're editing in
      onDrag(h, x, y, dx, dy) { dragHandle(h, ui.camS, dx, dy); },
      onTap(x, y, h, e) { if (!h) tapPick(ui.camS, x, y, e); },
      onPrimary(x, y, dx, dy) { ui.camS[ui.turntable ? 'turntable' : 'orbit'](dx, dy); ui.camS.userMoved = true; orbitTouched(); ui.sceneDirty = true; schedule(); },
      onPan(dx, dy) { ui.camS.pan[0] += dx; ui.camS.pan[1] += dy; ui.camS.userMoved = true; orbitTouched(); ui.sceneDirty = true; schedule(); },
      onZoom(f, x, y) { ui.camS.zoomAt(f, x, y); ui.camS.userMoved = true; orbitTouched(); ui.sceneDirty = true; schedule(); },
    });
  }
  function wireHeat() {
    const cv = document.getElementById('heat-canvas');
    const T = () => RF.Engine.targetFrame(ui.store.scene.target);
    const toUV = (x, y) => { const c = ui.vHeat.toContent(x, y); return R2.cellToUV(T(), c[0], c[1]); };
    RF.Input.attach(cv, {
      isLive: liveFor(cv), cold: 'view',
      onInteract: interact,
      hitTest(x, y) {
        const sc = ui.store.scene; if (sc.mode !== 'B') return null;
        const t = T(), cell = 2 * t.half / t.res;
        let best = null, bd = Infinity;
        for (const st of sc.modeB.stamps) {
          const c = R2.uvToCell(t, st.u, st.v), p = ui.vHeat.toScreen(c[0], c[1]);
          const d = Math.hypot(p[0] - x, p[1] - y), half = st.scale / cell / 2 * ui.vHeat.s;
          if ((d < 16 || (Math.abs(p[0] - x) < half && Math.abs(p[1] - y) < half)) && d < bd) { best = st; bd = d; }
        }
        return best;
      },
      onDragStart(st) { ui.store.scene.modeB.selected = st.id; },
      onDrag(st, x, y) { const uv = toUV(x, y); C.actions.moveStamp(ui.store, st.id, uv[0], uv[1]); ui.movedSomething = true; ui.store.commit({ deferA: true }); firePreview(st.id); ui.requestRun(true); },
      onTap(x, y, st, e) {
        const sc = ui.store.scene, add = !!(e && e.shiftKey);
        if (sc.mode === 'D' && ui.display === 'drive' && RF.SpecUI && RF.SpecUI.ensureCpuStill(ui)) {   // drive view (renders the CPU still on demand while the GPU shows): the luminance under the tap (hover does the same on a mouse)
          const d = ui.driveShown, px = (x - d.ox) / d.sc, py = (y - d.oy) / d.sc;
          if (px >= 0 && py >= 0 && px < d.res.w && py < d.res.h) { const p = RF.Drive.probe(d.res, d.flip ? d.res.w - 1 - px : px, py); toast(p.L.toPrecision(2) + ' cd/m²' + (isFinite(p.depth) ? ' at ' + p.depth.toFixed(0) + ' m (' + p.mat + ')' : ' (sky)')); }
          return;
        }
        if (sc.mode === 'D' && ui.display === 'road' && RF.SpecUI) {  // road view: lux at the tapped spot (25 cm up, facing the car)
          const t = RF.SpecUI.roadReadout(ui, x, y); if (t) toast(t);
          return;
        }
        if (sc.mode === 'D' && ui.display === 'ff' && RF.SpecUI) {   // far-field view: a spec item's card, else the intensity under the tap
          const it = RF.SpecUI.itemAt(ui, ui.vHeat, x, y);
          if (it) { ui.specPinned = it.id; ui.specSel = it.id; RF.SpecUI.render(ui); drawHeat(); RF.SpecUI.showCard(ui, cv, it, x, y); return; }
          ui.specPinned = null; RF.SpecUI.hideCard(cv);
          const r = RF.SpecUI.readout(ui, ui.vHeat, x, y);
          if (r && isFinite(r.cd)) toast('H ' + r.h.toFixed(2) + '°, V ' + r.v.toFixed(2) + '°: ' + Math.round(r.cd).toLocaleString() + ' ± ' + Math.round(r.sd).toLocaleString() + ' cd');
          return;
        }
        if (sc.mode !== 'B') {                          // select a spot ~30 px across (finer when zoomed in); off the map → clear
          const uv = toUV(x, y), t = T();
          if (Math.abs(uv[0]) > t.half || Math.abs(uv[1]) > t.half) { if (!add) ui.select(null); return; }
          ui.select({ kind: 'spot', u: uv[0], v: uv[1], r: 15 / ui.vHeat.s * (2 * t.half / t.res) }, add); return;
        }
        if (sc.mode !== 'B') return;
        if (st) { ui.selectStamp(st.id); return; }
        const uv = toUV(x, y), t = T();
        if (Math.abs(uv[0]) > t.half || Math.abs(uv[1]) > t.half) return;
        ui.addStampAt(uv[0], uv[1]);
      },
      // DW: the Drive display is drawn through this canvas, so a pan or zoom of the heat view would zoom/shift the drive image (a free-spin wheel zoomed it out and
      // shrank the render). The Drive display has no view to move: ignore them there.
      onPrimary(x, y, dx, dy) { if (ui.display === 'drive') return; ui.vHeat.panBy(dx, dy); drawHeat(); },
      onPan(dx, dy) { if (ui.display === 'drive') return; ui.vHeat.panBy(dx, dy); drawHeat(); },
      onZoom(f, x, y) { if (ui.display === 'drive') return; ui.vHeat.zoomAt(f, x, y); drawHeat(); },
    });
    // hover cards on the far field's spec overlay (mouse / pen; a touch tap pins one instead, in onTap)
    cv.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || e.buttons || !RF.SpecUI) return;
      if (ui.store.scene.mode !== 'D' || ui.display !== 'ff') return;
      const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, it = RF.SpecUI.itemAt(ui, ui.vHeat, x, y);
      if (it) { cv.style.cursor = 'help'; RF.SpecUI.showCard(ui, cv, it, x, y); }
      else { cv.style.cursor = ''; if (!ui.specPinned) RF.SpecUI.hideCard(cv); }
    });
    cv.addEventListener('pointerleave', () => { cv.style.cursor = ''; if (!ui.specPinned && RF.SpecUI) RF.SpecUI.hideCard(cv); });
  }
  function wireLeft() {
    const cv = document.getElementById('left-canvas');
    const view = () => ({ A: ui.vLeft, B: ui.vPick, C: ui.vProf, D: ui.vLeft }[ui.store.scene.mode]);
    RF.Input.attach(cv, {
      isLive: liveFor(cv), cold: 'swallow',
      onInteract: interact,
      hitTest(x, y) {
        const m = ui.store.scene.mode;
        // nearest handle within reach (handles can be packed tightly, e.g. near a profile vertex)
        const nearest = (list, r) => { let best = null, bd = r; for (const k of list) { const d = Math.hypot(k.x - x, k.y - y); if (d < bd) { bd = d; best = k; } } return best; };
        if (m === 'B') { const k = nearest(ui.pickMarks, 16); if (k) return { kind: 'mark', id: k.id }; }
        if (m === 'C' && RF.Profile.shellOn(ui.store.scene.modeC)) return null;      // the shell is picked, not dragged
        if (m === 'C' && ui.curveNow()) {
          const hd = nearest(ui.profHandles, 11); if (hd) return { kind: hd.kind, i: hd.i };   // tighter than the point editor's 14: the body must stay grabbable between handles
          const sg = ui.curveSegAt(x, y); return sg >= 0 ? { kind: 'seg', i: sg } : null;
        }
        if (m === 'C') { const hd = nearest(ui.profHandles, 14); if (hd) return { kind: 'pt', i: hd.i }; }
        return null;
      },
      onDragStart(t, x, y) {
        if (t.kind === 'node' || t.kind === 'mid' || t.kind === 'seg') {
          ui.profSel = t.kind === 'node' ? t.i : -1; ui.profSeg = t.kind === 'node' ? -1 : t.i; ui.vProf.lockBounds = ui.vProf.bounds.slice();
          ui.curveDrag = { start: ui.vProf.toContent(x, y), cv: RF.U.deepCopy(ui.curveNow()) };
        }
        if (t.kind === 'pt') { ui.profSel = t.i; ui.vProf.lockBounds = ui.vProf.bounds.slice(); } if (t.kind === 'mark') ui.store.scene.modeB.selected = t.id; },
      onDrag(t, x, y) {
        if (t.kind === 'mark') {
          const c = ui.vPick.toContent(x, y), rr = Math.min(1, Math.hypot(c[0], c[1]));
          C.actions.setStampDir(ui.store, t.id, Math.max(0.5, rr * ui.pickTmax), Math.atan2(c[1], c[0]) * 180 / Math.PI);
          ui.store.commit({ deferA: true }); firePreview(t.id);
        } else if (t.kind === 'node' || t.kind === 'mid' || t.kind === 'seg') {
          ui.curveDragTo(t, x, y);
        } else if (t.kind === 'pt') {
          const c = ui.vProf.toContent(x, y), pts = ui.store.scene.modeC.profile.map((p) => p.slice());
          pts[t.i] = [ui.store.scene.modeC.sweep === 'revolve' ? Math.max(0, c[0]) : c[0], c[1]];
          C.actions.setProfile(ui.store, pts); ui.store.commit({ deferA: true });
        }
        ui.movedSomething = true; ui.sceneDirty = true; ui.requestRun(true);
      },
      onDragEnd(t) { if (t && (t.kind === 'pt' || t.kind === 'node' || t.kind === 'mid' || t.kind === 'seg')) { ui.vProf.lockBounds = null; ui.curveDrag = null; if (t.kind !== 'pt') ui.autosave(); } },
      onTap(x, y, t) {
        const m = ui.store.scene.mode;
        if (m === 'B' && t && t.kind === 'mark') { ui.selectStamp(t.id); return; }
        if (m === 'C' && RF.Profile.shellOn(ui.store.scene.modeC)) {                   // read-only cross-section: a tap picks the ring under it (keeping the sector)
          const sh = ui.store.scene.modeC.shell, c = ui.vProf.toContent(x, y), r = c[0];
          if (r >= 0 && r <= sh.r1) ui.pickShellCell(Math.min(sh.nRad - 1, Math.floor(r / sh.r1 * sh.nRad)), ui.store.shellSel ? ui.store.shellSel.a : 0);
          return;
        }
        if (m === 'C') {
          if (t && t.kind === 'pt') { ui.profSel = t.i; ui.sceneDirty = true; schedule(); return; }
          if (t && (t.kind === 'node' || t.kind === 'mid' || t.kind === 'seg')) { ui.profSel = t.kind === 'node' ? t.i : -1; ui.profSeg = t.kind === 'node' ? -1 : t.i; ui.sceneDirty = true; ui.refreshPanels(); schedule(); return; }
          if (ui.profCurve !== false) {                       // curve editor: a tap in empty space extends the chain
            const c = ui.vProf.toContent(x, y), cv = ui.curveNow() || RF.Profile.curveFromPoints(ui.store.scene.modeC.profile), np = ui.curveSnap([ui.store.scene.modeC.sweep === 'revolve' ? Math.max(0, c[0]) : c[0], c[1]], -1, cv);
            const nodes = cv.nodes.map((q) => q.slice()), bulge = cv.bulge.slice(); if (nodes.length) bulge.push(0); nodes.push(np);
            ui.profSel = nodes.length - 1; ui.profSeg = -1; ui.vProf.lockBounds = ui.vProf.bounds.slice();
            if (nodes.length < 2) C.actions.setProfile(ui.store, nodes); else C.actions.setCurve(ui.store, { nodes, bulge });
            ui.afterChange(); setTimeout(() => { ui.vProf.lockBounds = null; }, 0);
            return;
          }
          const c = ui.vProf.toContent(x, y), pts = ui.store.scene.modeC.profile.map((p) => p.slice());
          pts.push([ui.store.scene.modeC.sweep === 'revolve' ? Math.max(0, c[0]) : c[0], c[1]]);
          ui.profSel = pts.length - 1;
          ui.vProf.lockBounds = ui.vProf.bounds.slice();
          C.actions.setProfile(ui.store, pts); ui.afterChange();
          setTimeout(() => { ui.vProf.lockBounds = null; }, 0);
        }
        // (a paint tap is handled in onPrimaryEnd: it has to wait to see whether it is half of a double-click)
      },
      // The first dab waits until the pointer moves a few px (a second finger or a double-click then paints nothing); a click paints on release,
      // after the double-click window, and a second click close to the first (the double-click that resets the view) cancels both.
      onPrimaryStart(x, y) { ui.paintLast = null; if (isPaint(ui.store.scene.mode)) { ui.paintPend = { x, y, t: performance.now(), erase: !!ui.modErase }; } },
      onPrimary(x, y, dx, dy) {
        const m = ui.store.scene.mode;
        if (isPaint(m)) {
          const p = ui.paintPend;
          if (p) { if (Math.hypot(x - p.x, y - p.y) < 4) return; ui.paintPend = null; flushTap(); paintAt(p.x, p.y, false); }
          paintAt(x, y, false);
        } else { view().panBy(dx, dy); ui.sceneDirty = true; schedule(); }
      },
      onPrimaryEnd(cancelled) {
        ui.paintLast = null;
        const p = ui.paintPend; ui.paintPend = null;
        if (p && !cancelled) tapPaint(p);                  // released without moving: a click (a second finger arriving instead drops it)
        if (isPaint(ui.store.scene.mode) && ui.painted) { ui.painted = false; ui.afterChange(); }
      },
      onHover(x, y) { if (isPaint(ui.store.scene.mode) && liveFor(cv)(false)) { ui.brushAt = ui.vLeft.toContent(x, y); ui.sceneDirty = true; schedule(); } },
      onLeave() { if (ui.brushAt) { ui.brushAt = null; ui.sceneDirty = true; schedule(); } },
      onPan(dx, dy) { view().panBy(dx, dy); ui.sceneDirty = true; schedule(); },
      onZoom(f, x, y) { const v = view(); v.zoomAt(f, x, y); if (v === ui.vProf) v.lockBounds = v.bounds.slice(); ui.sceneDirty = true; schedule(); },
    });
    const DBL_MS = 400, DBL_PX = 8;                  // a second click inside this window and radius counts as the double-click
    function flushTap() { const t = ui.paintTap; if (!t) return; clearTimeout(t.id); ui.paintTap = null; if (isPaint(ui.store.scene.mode)) paintAt(t.x, t.y, true, t.erase); }
    function tapPaint(p) {
      const t = ui.paintTap;
      if (t && p.t - t.t < DBL_MS && Math.hypot(p.x - t.x, p.y - t.y) < DBL_PX) { clearTimeout(t.id); ui.paintTap = null; return; }
      flushTap();
      ui.paintTap = { x: p.x, y: p.y, t: p.t, erase: p.erase, id: setTimeout(flushTap, DBL_MS) };
    }
    // Stamp the brush at (x, y); after the first dab of a stroke, also along the segment from the previous dab (spacing <= a quarter of the
    // brush) so a fast stroke with few pointer samples leaves no gaps.  commit: end the stroke here (one undo entry for all of it).
    function paintAt(x, y, commit, erase) {
      const c = ui.vLeft.toContent(x, y), T = RF.Engine.targetFrame(ui.store.scene.target), prev = ui.paintLast, size = ui.store.scene.modeA.brush.size;
      const n = prev ? Math.min(256, Math.ceil(Math.hypot(c[0] - prev[0], c[1] - prev[1]) / Math.max(0.1, size / 4))) : 1;
      for (let i = 1; i <= n; i++) {
        const q = prev ? [prev[0] + (c[0] - prev[0]) * i / n, prev[1] + (c[1] - prev[1]) * i / n] : c, uv = R2.cellToUV(T, q[0], q[1]);
        if (C.actions.paintAt(ui.store, uv[0], uv[1], (erase === undefined ? ui.modErase : erase) ? true : undefined)) ui.painted = true;   // ⌘/Ctrl held = erase
      }
      ui.brushAt = c; ui.paintLast = commit ? null : c;
      ui.sceneDirty = true; schedule();
      if (commit && ui.painted) { ui.painted = false; ui.afterChange(); }
    }
  }

  // Single-ray preview through the engine: source centre → facet centre → onward
  function firePreview(stampId) {
    const sc = ui.store.scene, f = sc.groups.B.surfaces.find((s) => s.id === 'B' + stampId);
    if (!f) { ui.preview = null; return; }
    const Pc = RF.Engine.prepare(sc, RF.State.allSurfaces(sc));
    const pr = RF.Engine.probeRay(Pc, sc.source.pos, V.sub(f.P, sc.source.pos));
    const pts = [sc.source.pos.slice()];
    for (const e of pr.events) { if (e.point) pts.push(e.point); else if (e.dir) pts.push(V.madd(pts[pts.length - 1], e.dir, Pc.scale * 1.5)); }
    ui.preview = { pts, until: performance.now() + 4000 };
    ui.highlight = f.id; ui.sceneDirty = true; schedule();
    setTimeout(() => { ui.sceneDirty = true; ui.highlight = null; schedule(); }, 4100);
  }

  // ---------------------------------------------------------------- inspector selection
  // ui.sel: null | { kind: 'facet', items: [id…] } | { kind: 'spot', items: [{ u, v, r }…] } (target mm).
  // One kind at a time.  View state only: not saved, not undoable.  Facet ids are slots ('A12' = zone
  // 12's facet), so a selection survives a rebuild.  A spot is solver-agnostic (any light, anywhere);
  // zones are only drawn as the solver's intent there.
  ui.sel = null;
  const SEL_RAY_BOOST = 5;                              // a selection draws its rays this much denser than the full view
  // select(one, add): one = { kind: 'facet', id } | { kind: 'spot', u, v, r } | null.
  //   click: select just that (clicking the only selection again clears it) · shift (add): toggle it in the
  //   list of the same kind (a different kind starts over)
  ui.select = function (one, add) {
    if (!one) ui.sel = null;
    else {
      const item = one.kind === 'facet' ? one.id : { u: one.u, v: one.v, r: one.r };
      const list = ui.sel && ui.sel.kind === one.kind ? ui.sel.items.slice() : [];
      const at = list.findIndex((x) => (one.kind === 'facet' ? x === item : Math.hypot(x.u - item.u, x.v - item.v) < x.r));
      if (add) { if (at >= 0) list.splice(at, 1); else list.push(item); }
      else if (at >= 0 && list.length === 1) list.length = 0;
      else { list.length = 0; list.push(item); }
      ui.sel = list.length ? { kind: one.kind, items: list } : null;
    }
    if (ui.sel && ui.sel.kind === 'facet' && ui.sel.items.length === 1 && RF.Profile.shellOn(ui.store.scene.modeC)) {   // a shell cell picked anywhere (Optics, Scene) is the cell the panel edits
      const m = /^S(\d+)_(\d+)$/.exec(ui.sel.items[0]); if (m) { C.actions.shellSelect(ui.store, +m[1], +m[2]); ui.refreshPanels(); }
    }
    ui.selCache = null; ui.sceneDirty = true; drawHeat(); renderSelChips(); schedule();   // sceneDirty also redraws the Editor
  };
  // What the selection lights up.  Contributors come from the per-hit first-surface tags: every facet
  // whose light lands in the spot, not only the ones the solver meant to light it.
  function selInfo() {
    const s = ui.sel, run = ui.run; if (!s || !run) return null;
    const c = run.ctx, key = c.nHits + ':' + run.started, sc = ui.store.scene, rep = isPaint(sc.mode) ? ui.store.reports.A : null, surfs = RF.State.allSurfaces(sc);
    if (ui.selCache && ui.selCache.sel === s && ui.selCache.key === key && ui.selCache.rep === rep) return ui.selCache.info;   // a new report (re-solve) has other zones
    const info = { emph: new Map(), zones: [], primaries: [], secondary: [], contrib: [], landed: 0, vals: null, paths: [], loss: null };
    const T = run.P.T, sr = run.P.res, metas = run.P.G.metas;
    const simCell = (h) => { let i = Math.floor((c.hits[3 * h] + T.half) / (2 * T.half) * sr), j = Math.floor((c.hits[3 * h + 1] + T.half) / (2 * T.half) * sr); if (i >= sr) i = sr - 1; if (j >= sr) j = sr - 1; return j * sr + i; };
    const vals = new Float64Array(sr * sr), rays = [];
    if (s.kind === 'facet') {
      const ids = s.items.filter((id) => metas.some((m) => m.id === id)); if (!ids.length) return null;
      const labels = new Set(ids.map((id) => metas.findIndex((m) => m.id === id) + 1));
      for (const id of ids) {
        info.emph.set(id, 1); info.primaries.push(id);
        const f = surfs.find((x) => x.id === id);
        if (rep && rep.intent) rep.intent.forEach((it, zi) => { if (it.facet === id) info.zones.push(zi); });   // its intent(s), from the standard output
      }
      // as if they were the only reflectors: their own landed light, and their rays whatever became of them
      for (let h = 0; h < c.nHits; h++) if (labels.has(c.hitK[h])) vals[simCell(h)] += c.hits[3 * h + 2];
      for (let i = 0; i < c.next; i++) if (labels.has(c.rayK[i])) rays.push(i);
      if (ids.length === 1) {                           // loss view: one facet at a time
        info.loss = facetLosses(run, [...labels][0] - 1, rays);
        info.secondary = [...new Set(info.loss.shadowers.concat(info.loss.blockers))];
      }
    } else if (s.kind === 'spot') {
      const spots = s.items, inSpot = (u, v) => spots.some((q) => (u - q.u) ** 2 + (v - q.v) ** 2 <= q.r * q.r);
      // the solver's intent here: every intent holding a cell under the spot (intents may overlap), and its facet
      if (rep && rep.intentIndex) {
        const pr = rep.intentIndex.res, cw = 2 * T.half / pr, zs = new Set();
        for (const [cell, list] of rep.intentIndex.byCell) {
          const cu = -T.half + (cell % pr + 0.5) * cw, cv = -T.half + (Math.floor(cell / pr) + 0.5) * cw;
          if (spots.some((q) => { const du = Math.max(0, Math.abs(cu - q.u) - cw / 2), dv = Math.max(0, Math.abs(cv - q.v) - cw / 2); return du * du + dv * dv < q.r * q.r; })) for (const z of list) zs.add(z);
        }
        info.zones = [...zs].sort((a, b) => a - b);
        info.primaries = [...new Set(info.zones.map((z) => rep.intent[z].facet).filter(Boolean))];
      }
      // is there paint under the spot at all?  (a painted spot no intent claims is a solver gap, not "unpainted")
      const paint = sc.modeA && sc.modeA.paint, pr2 = sc.target.res;
      if (paint) { const cw2 = 2 * T.half / pr2;
        for (let k = 0; k < paint.length && !info.painted; k++) if (paint[k] > 0) {
          const cu = -T.half + (k % pr2 + 0.5) * cw2, cv = -T.half + (Math.floor(k / pr2) + 0.5) * cw2;
          info.painted = spots.some((q) => { const du = Math.max(0, Math.abs(cu - q.u) - cw2 / 2), dv = Math.max(0, Math.abs(cv - q.v) - cw2 / 2); return du * du + dv * dv < q.r * q.r; });
        }
      }
      const byK = new Map();
      // only the light that landed in the spot(s), and where it came from
      for (let h = 0; h < c.nHits; h++) {
        if (!inSpot(c.hits[3 * h], c.hits[3 * h + 1])) continue;
        const e = c.hits[3 * h + 2], k = c.hitK[h]; info.landed += e;
        byK.set(k, (byK.get(k) || 0) + e);
        vals[simCell(h)] += e; rays.push(c.hitI[h]);
      }
      for (const [k, e] of byK) info.contrib.push({ id: k ? metas[k - 1].id : null, share: info.landed ? e / info.landed : 0 });
      info.contrib.sort((a, b) => b.share - a.share);
      const top = info.contrib.reduce((m, x) => (x.id ? Math.max(m, x.share) : m), 0);
      for (const x of info.contrib) if (x.id && x.share >= 0.005) info.emph.set(x.id, 0.25 + 0.75 * x.share / top);
      for (const id of info.primaries) if (!info.emph.has(id)) info.emph.set(id, 0.25);   // meant to light it, lands nothing: faint
    } else return null;
    info.vals = vals;
    // drawn rays = (rays drawn with nothing selected) × (the selection's share of the traced light) × SEL_RAY_BOOST
    const share = rays.length / Math.max(1, c.next), total = ui.rayPaths === undefined ? 240 : ui.rayPaths;
    const MAXR = Math.min(rays.length, Math.max(rays.length ? 1 : 0, Math.round(total * share * SEL_RAY_BOOST))), step = Math.max(1, rays.length / MAXR);   // an even sample, retraced exactly
    for (let t = 0; t < rays.length && info.paths.length < MAXR; t += step) { const p = RF.Engine.retrace(run.P, rays[Math.floor(t)]); p.sel = true; info.paths.push(p); }
    if (info.loss) info.paths.push(...info.loss.ghosts);
    ui.selCache = { sel: s, key, rep, info };
    return info;
  }
  // where a facet's light went (Engine.facetLosses), plus ghost rays sampled like the bundle
  function facetLosses(run, k, rays) {
    const c = run.ctx, out = RF.Engine.facetLosses(run.P, c, k, rays);
    const total = ui.rayPaths === undefined ? 240 : ui.rayPaths, hk = out.shadowSegs, n = Math.min(hk.length, Math.round(total * hk.length / Math.max(1, c.next) * SEL_RAY_BOOST));
    out.ghosts = [];
    for (let t = 0, st = hk.length / Math.max(1, n); out.ghosts.length < n; t += st) { const g = hk[Math.floor(t)].slice(); g.ghost = true; out.ghosts.push(g); }
    return out;
  }
  const selEmph = (scene) => { const i = selInfo(); return i && (!scene || ui.selScene !== false) ? i.emph : null; };
  const selScene = () => { const i = selInfo(); return i && ui.selScene !== false ? i : null; };
  // selection light, alone (scene texture) or over a dimmed full map (Result).  Its OWN brightness scale:
  // one facet is ~1/N of the pattern and would be invisible on the full map's scale.
  function selImages() {
    const i = selInfo(); if (!i || !ui.heatImg) return null;
    const res = ui.run.P.res, lit = [];
    for (let k = 0; k < i.vals.length; k++) if (i.vals[k] > 0) lit.push(i.vals[k]);
    lit.sort((a, b) => a - b); const clip = RF.Engine.pctl(lit, 0.995) || 1;
    ui.selTex = R2.gridCanvas(i.vals, res, ui.selTex, clip);
    ui.selOver = R2.gridCanvas(i.vals, res, ui.selOver, clip, true);
    return { tex: ui.selTex, over: ui.selOver, clip };
  }
  function dimUnder(base, over) {
    const c = ui.selComp || (ui.selComp = document.createElement('canvas'));
    if (c.width !== base.width || c.height !== base.height) { c.width = base.width; c.height = base.height; }
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    g.globalAlpha = 1; g.fillStyle = '#0c0d10'; g.fillRect(0, 0, c.width, c.height);
    g.globalAlpha = 0.35; g.drawImage(base, 0, 0);
    g.globalAlpha = 1; g.drawImage(over, 0, 0, c.width, c.height);
    return c;
  }
  // nearest facet under a screen point: the front-most projected outline containing it
  function pickFacet(cam, x, y) {
    if (!ui.model) return null;
    let best = null, bz = -Infinity;
    for (const p of ui.model.polys) {
      const pr = p.pts.map((q) => cam.project(q));
      let inside = false;
      for (let i = 0, j = pr.length - 1; i < pr.length; j = i++) {
        if ((pr[i][1] > y) !== (pr[j][1] > y) && x < (pr[j][0] - pr[i][0]) * (y - pr[i][1]) / (pr[j][1] - pr[i][1]) + pr[i][0]) inside = !inside;
      }
      const z = pr.reduce((a, q) => a + q[2], 0) / pr.length;
      if (inside && z > bz) { bz = z; best = p.id; }
    }
    return best;
  }
  function tapPick(cam, x, y, e) { const id = pickFacet(cam, x, y), add = !!(e && e.shiftKey); if (id) ui.select({ kind: 'facet', id }, add); else if (!add) ui.select(null); }
  // Result overlay: outline of the selected zone (cells it holds the larger part of)
  function zoneOverlay(outlineOnly) {
    const i = selInfo(), rep = ui.store.reports.A, s = ui.sel;
    if (!i) return null;
    const T = RF.Engine.targetFrame(ui.store.scene.target);
    const spotRing = (ctx, view) => {                   // the spot itself: a dashed ring
      if (s.kind !== 'spot') return;
      ctx.save(); ctx.setLineDash([3, 2]); ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.2;
      for (const q of s.items) {
        const c = R2.uvToCell(T, q.u, q.v), p = view.toScreen(c[0], c[1]), rad = q.r / (2 * T.half / T.res) * view.s;
        ctx.beginPath(); ctx.arc(p[0], p[1], Math.max(3, rad), 0, 2 * Math.PI); ctx.stroke();
      }
      ctx.restore();
    };
    if (!i.zones.length || !rep || !rep.intent) return spotRing;
    // each selected intent's own cell set; outlined separately (intents may overlap or share edges)
    const r = rep.intentIndex.res, sets = i.zones.map((z) => new Set(rep.intent[z].cells.filter((c) => c[1] > 0).map((c) => c[0])));
    const union = new Set(); for (const st of sets) for (const c of st) union.add(c);
    return (ctx, view) => {
      ctx.save();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      ctx.fillStyle = 'rgba(242,180,65,0.28)';
      for (const cell of union) {
        const a = cell % r, b = Math.floor(cell / r), p = view.toScreen(a, b + 1), q = view.toScreen(a + 1, b);
        if (!outlineOnly) ctx.fillRect(p[0], p[1], q[0] - p[0], q[1] - p[1]);
        x0 = Math.min(x0, p[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, q[1]);
      }
      if (s.kind === 'facet' && isFinite(x0) && Math.max(x1 - x0, y1 - y0) < 14) {    // too small to spot: a locator ring around it
        ctx.strokeStyle = 'rgba(242,180,65,0.9)'; ctx.lineWidth = 1.2; ctx.beginPath();
        ctx.arc((x0 + x1) / 2, (y0 + y1) / 2, 11, 0, 2 * Math.PI); ctx.stroke();
      }
      ctx.strokeStyle = 'rgb(242,180,65)'; ctx.lineWidth = 1.6; ctx.beginPath();
      const seg = (x0, y0, x1, y1) => { const p = view.toScreen(x0, y0), q = view.toScreen(x1, y1); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); };
      for (const st of sets) for (const cell of st) {
        const a = cell % r, b = Math.floor(cell / r), has = (a2, b2) => a2 >= 0 && b2 >= 0 && a2 < r && b2 < r && st.has(b2 * r + a2);
        if (!has(a - 1, b)) seg(a, b, a, b + 1);
        if (!has(a + 1, b)) seg(a + 1, b, a + 1, b + 1);
        if (!has(a, b - 1)) seg(a, b, a + 1, b);
        if (!has(a, b + 1)) seg(a, b + 1, a + 1, b + 1);
      }
      ctx.stroke(); ctx.restore();
      spotRing(ctx, view);
    };
  }
  // Expanded Optics: the selection's numbers (collapsed/normal size: the chip only)
  // the fidelity verdicts of the paint cells a spot touches (same cell-overlap test as the intent lookup), judged
  // at the WHOLE design's brightness: a spot that is uniformly half as bright as its share reads 'under', not 'fine'
  function spotFid(items) {
    const f = ui.fid, sc = ui.store.scene; if (!f || !ui.run || f.ctx !== ui.run.ctx) return null;
    const R = sc.target.res, half = ui.run.P.T.half, cw = 2 * half / R, out = { within: 0, under: 0, over: 0, cells: 0, spillG: 0, allG: 0, litGaps: 0, ratios: [] };
    for (let k = 0; k < R * R; k++) {
      const cu = -half + (k % R + 0.5) * cw, cv = -half + (Math.floor(k / R) + 0.5) * cw;
      if (!items.some((q) => { const du = Math.max(0, Math.abs(cu - q.u) - cw / 2), dv = Math.max(0, Math.abs(cv - q.v) - cw / 2); return du * du + dv * dv < q.r * q.r; })) continue;
      out.allG += f.G[k]; const v = f.verdict[k];
      if (v < 0 || v === 3) { out.spillG += f.G[k]; if (v === 3) out.litGaps++; continue; }
      out.cells++; out[v === 0 ? 'within' : v === 1 ? 'under' : 'over']++; out.ratios.push(f.ratioAt[k]);
    }
    out.ratios.sort((a, b) => a - b);
    return out;
  }
  // one line: "2 of 3 cells within · 1 under" (counts below 20 cells, shares above)
  const fidLine = (q) => { if (!q || !q.cells) return null; const big = q.cells >= 20, f = (x) => big ? Math.round(100 * x / q.cells) + '%' : String(x);
    return (big ? f(q.within) + ' of ' + q.cells + ' cells within' : q.within + ' of ' + q.cells + ' cell' + (q.cells > 1 ? 's' : '') + ' within') + (q.under ? ' · ' + f(q.under) + ' too dim' : '') + (q.over ? ' · ' + f(q.over) + ' too bright' : ''); };
  function renderInspector() {
    const box = document.getElementById('insp-panel'); if (!box) return;
    const pane = box.closest('.pane'), i = selInfo(), s = ui.sel, run = ui.run;
    const show = !!(i && run && pane && pane.classList.contains('expanded'));
    if (pane && pane.classList.contains('insp-open') !== show) {   // canvas narrows/widens: reframe beside the panel
      pane.classList.toggle('insp-open', show);
      if (!ui.camS.userMoved) refitSurfaces();          // a view you moved keeps its angle and zoom (it stays centred)
      ui.sceneDirty = true; schedule();
    }
    box.hidden = !show; if (!show) return;
    const key = ui.selCache && ui.selCache.info;
    if (ui.inspCache === key && box.childElementCount) return;
    ui.inspCache = key;
    const sc = ui.store.scene, c = run.ctx, el = P.el, rows = [], pct = (x) => (x === null || x === undefined ? '—' : (100 * x).toFixed(x < 0.1 ? 1 : 0) + '%');
    const row = (k, v, tip) => rows.push(el('div', { class: 'ir', title: tip || '' }, el('span', {}, k), el('b', {}, v)));
    const cdRow = (k, cd, rays, tip) => row(k, P.fmtCd(cd) + ' ±' + Math.round(100 * P.noiseOf(rays)) + '%', (tip || '') + (P.noiseOf(rays) > 0.03 ? ' Noise-limited: ~' + P.raysFor3pc(rays, c.next) + ' rays for ±3%.' : ''));
    let title = '';
    if (s.kind === 'facet' && s.items.length === 1) {
      const m = RF.Photometry.facet(sc, run.P, c, s.items[0], i.vals, i.loss);
      title = 'Facet ' + s.items[0];
      if (m) {
        cdRow('peak', m.peakCd, m.peakRays, 'Brightest cell of its own footprint (99.5th pct) × distance².');
        row('ceiling', P.fmtCd(m.ceilingCd), 'Brightness theorem: LED luminance ' + m.luminance.toFixed(0) + ' cd/mm² × reflectivity ' + m.R + ' × its area facing its aim (' + P.fmtMm2(m.proj) + '). A mirror can make the LED look bigger, never brighter.');
        const nz = P.noiseOf(m.peakRays), over = m.ofCeiling > 1;
        row('% of ceiling', pct(m.ofCeiling) + (over && m.ofCeiling - 1 <= 3 * nz * m.ofCeiling ? ' · noise' : over ? ' ⚠' : ''),
          'Near 100% = fully flashed: the whole facet shows the LED at full luminance.' + (over ? (m.ofCeiling - 1 <= 3 * nz * m.ofCeiling ? ' Over 100% here is shot noise (±' + Math.round(100 * nz) + '%): physically it can\u2019t exceed 100%. The brightest of many noisy cells reads high.' : ' Over 100% beyond noise: that shouldn\u2019t be physically possible — worth reporting.') : ''));
        row('area · facing aim', P.fmtMm2(m.area) + ' · ' + P.fmtMm2(m.proj));
        row('from LED', m.distance.toFixed(1) + ' mm');
        if (m.lmCone !== undefined) {
          row('its cone holds', P.fmtLm(m.lmCone), 'LED light inside the cone this facet spans (what it would catch alone).');
          row('caught · landed', P.fmtLm(m.lmCaught) + ' · ' + P.fmtLm(m.lmLanded), 'Caught first by this facet · of that, what lands on the target (after reflectivity and losses).');
          row('share of LED', pct(m.fluxShare));
          row('shadowed', pct(m.shadowed) + (i.loss.shadowers.length ? ' (' + i.loss.shadowers.slice(0, 3).join(', ') + ')' : ''), 'Light in its cone that another surface caught first.');
          row('blocked', pct(m.blocked) + (i.loss.blockers.length ? ' (' + i.loss.blockers.slice(0, 3).join(', ') + ')' : ''), 'Light it reflected that ran into another surface instead of the target.');
        }
      }
    } else if (s.kind === 'facet') {
      title = s.items.length + ' facets';
      let e = 0; for (let k = 0; k < i.vals.length; k++) e += i.vals[k];
      row('landed', P.fmtLm(e / Math.max(1e-300, RF.Engine.hitCoverage(c) / c.N)));
      rows.push(el('div', { class: 'note' }, 'Ceilings and losses are per facet: select one.'));
    } else {
      const m = RF.Photometry.spots(sc, run.P, c, s.items, i.landed, ui.photo);
      title = s.items.length > 1 ? s.items.length + ' spots' : 'Spot';
      row('landing here', P.fmtLm(m.lm));
      row('mean', Math.round(m.lux).toLocaleString() + ' lx', 'Over the spot area.');
      const q = spotFid(s.items);
      if (q && q.cells) {
        row('fidelity here', fidLine(q), 'Painted cells under the spot within ×/÷1.25 of the paint, judged at the whole design\u2019s brightness.');
        const r = q.ratios, at = (p) => r[Math.min(r.length - 1, Math.floor(p * (r.length - 1)))].toFixed(2);
        row('delivered ÷ intended', r.length > 1 ? at(0) + ' – ' + at(0.5) + ' – ' + at(1) : at(0), 'Per painted cell under the spot: lowest · median · highest (1 = as painted).');
      }
      if (q && q.litGaps) row('lit gaps', q.litGaps + ' cell' + (q.litGaps > 1 ? 's' : ''), 'Unpainted cells near the paint that should be dark but are lit (they count against fidelity).');
      if (q && q.allG > 0 && q.spillG > 0) row('spill here', Math.round(100 * q.spillG / q.allG) + '% of the light in the spot', 'Light landing on unpainted cells inside the spot.');
      row('facets landing', String(i.contrib.filter((x) => x.id && x.share >= 0.005).length));
      row('direction ceiling', P.fmtCd(m.ceilingCd), 'The most this reflector could send toward here if every facet aimed here. A spot far below it is usually intended — the paint isn\u2019t a white box.');
    }
    box.innerHTML = ''; box.append(el('h4', {}, title), ...rows);
  }
  // one-line summary + ✕ on the Optics and Result panes
  function renderSelChips() {
    const i = selInfo(), s = ui.sel;
    let txt = '';
    if (s && i) {
      if (s.kind === 'facet') {
        const L = i.loss, pc = (x, of) => Math.round(100 * x / Math.max(1, of)) + '%', names = (a) => a.length ? ' (' + a.slice(0, 2).join(', ') + (a.length > 2 ? '…' : '') + ')' : '';
        const n = s.items.length, zl = !i.zones.length ? '' : i.zones.length > 6 ? ' → ' + i.zones.length + ' zones' : ' → zone' + (i.zones.length > 1 ? 's ' : ' ') + i.zones.join(', ');
        txt = (n > 1 ? n + ' facets (' + s.items.slice(0, 3).join(', ') + (n > 3 ? '…' : '') + ')' : 'Facet ' + s.items[0]) + zl;
        if (L && L.shadowed) txt += ' · ' + pc(L.shadowed, L.caught + L.shadowed) + ' shadowed' + names(L.shadowers);
        if (L && L.fate.blocked) txt += ' · ' + pc(L.fate.blocked, L.caught) + ' blocked' + names(L.blockers);
      }
      else {
        const n = i.contrib.filter((x) => x.id && x.share >= 0.005).length, strays = i.contrib.filter((x) => x.id && x.share >= 0.005 && !i.primaries.includes(x.id)).length;
        const direct = i.contrib.some((x) => !x.id && x.share >= 0.005);
        txt = (s.items.length > 1 ? s.items.length + ' spots · ' : 'Spot · ') + (n ? n + ' facet' + (n > 1 ? 's' : '') + ' land here' : 'no facet light') + (direct ? ' + direct' : '') + ' · ' +
          (i.zones.length ? 'meant for ' + (i.zones.length > 6 ? i.zones.length + ' zones' : 'zone' + (i.zones.length > 1 ? 's ' : ' ') + i.zones.join(', ')) + (strays ? ' · ' + strays + ' stray' : '') : i.painted ? 'painted, but no facet is meant for it' : 'outside the paint');
      }
    }
    renderInspector();
    for (const el of document.querySelectorAll('.sel-chip')) {
      el.hidden = !txt; if (!txt) continue;
      el.firstChild.textContent = txt; el.title = txt;
    }
  }

  // ---------------------------------------------------------------- Optics slow orbit
  // First load: Optics turns until you move it by hand, click into it, or the page sits idle for ORBIT_STOP_S (no pointer / key /
  // wheel input, no solve or trace running); then never again this load.  Idle orbit (sidebar,
  // default never): it resumes after that many seconds untouched.  Off under reduced motion, while the tab
  // is hidden, while Optics is collapsed, and while you're dragging anything.  A turn doesn't count as
  // "moved by you", so an untouched view still refits.
  const ORBIT_DEG_S = 4, IDLE_STEPS = [0, 5, 10, 20, 30, 60, Infinity];
  const ORBIT_STOP_S = 10;
  ui.orbitFirst = true; ui.orbitIdle = Infinity; ui.orbitLast = ui.pageLast = performance.now();
  function orbitTouched() { ui.orbitFirst = false; ui.orbitLast = performance.now(); }
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel']) document.addEventListener(ev, () => { ui.pageLast = performance.now(); }, { passive: true, capture: true });
  document.addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('.optics-pane')) orbitTouched(); }, { passive: true, capture: true });   // clicking into Optics ends the first orbit
  function orbitWanted() {
    const pane = document.querySelector('.optics-pane');
    if (!ui.model || document.hidden || ui.interacting || ui.activeHandle || !pane || pane.classList.contains('bar') || pane.classList.contains('rail')) return false;
    if (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    const now = performance.now();
    if (ui.solving || (ui.run && !ui.run.ctx.done)) ui.pageLast = now;                      // a solve or trace running is not idle
    if (ui.orbitFirst && now - ui.pageLast > ORBIT_STOP_S * 1000) { ui.orbitFirst = false; ui.orbitLast = now; }   // the first orbit ends for good; the sidebar option can still restart it
    return ui.orbitFirst || performance.now() - ui.orbitLast > ui.orbitIdle * 1000;
  }
  let orbitRaf = 0, orbitT = 0;
  function orbitFrame(t) {
    orbitRaf = 0;
    if (!orbitWanted()) { orbitT = 0; return; }
    const dt = orbitT ? Math.min(100, t - orbitT) : 16; orbitT = t;
    const moved = ui.camS.userMoved;
    ui.camS.turntable(ORBIT_DEG_S * dt / 1000 / (0.008 * 180 / Math.PI), 0);   // turntable() takes drag pixels
    ui.camS.userMoved = moved;
    drawSurfaceView();
    orbitRaf = requestAnimationFrame(orbitFrame);
  }
  setInterval(() => { if (!orbitRaf && orbitWanted()) orbitRaf = requestAnimationFrame(orbitFrame); }, 250);

  // ---------------------------------------------------------------- actions used by panels
  ui.addStampAt = function (u, v, quiet) {
    const st = C.actions.addStamp(ui.store, u, v);
    ui.store.commit({ deferA: true });
    if (!quiet) { firePreview(st.id); ui.afterChange(); }
    return st;
  };
  ui.selectStamp = function (id) { ui.store.scene.modeB.selected = id; firePreview(id); ui.refreshPanels(); drawHeat(); };
  ui.duplicateStamp = function (id) { const s = C.actions.duplicateStamp(ui.store, id); ui.afterChange(); if (s) firePreview(s.id); };
  ui.deleteStamp = function (id) { C.actions.deleteStamp(ui.store, id); ui.afterChange(); };
  ui.clearStamps = function () { C.actions.clearStamps(ui.store); ui.afterChange(); };
  ui.paintPreset = function (k) { C.actions.paintPreset(ui.store, k); ui.afterChange(); };
  // paint patterns: built-ins + saved in this browser (resampled to the current paint grid on load)
  const BUILTIN_PATTERNS = [['beam', 'Beam (two-level)'], ['lowbeam', 'Low beam (15° cutoff)'], ['spot', 'Spot'], ['twospot', 'Two spots'], ['ring', 'Ring'], ['thinring', 'Thin ring'],
    ['band', 'Band'], ['stripes', 'Stripes'], ['cross', 'Cross'], ['frame', 'Frame'], ['gradient', 'Gradient'], ['wall', 'Wall wash'], ['checker', 'Checker (1-cell)']];
  // sample photos (Anya's own, shared for this; small, metadata stripped) — loaded through "From image…" so Levels apply
  const SAMPLE_PHOTOS = [['moon', 'Moon'], ['monstera', 'Monstera leaf'], ['cat', 'Cat'], ['flowers', 'Flowers (hard)']];
  const loadPatterns = () => { try { return JSON.parse(localStorage.getItem('flux/patterns') || '{}'); } catch (e) { return {}; } };
  const savePatterns = (o) => { try { localStorage.setItem('flux/patterns', JSON.stringify(o)); return true; } catch (e) { return false; } };
  function renderPatterns() {
    const box = document.getElementById('pattern-box'); if (!box) return;
    box.innerHTML = '';
    const saved = loadPatterns(), sel = P.el('select', { 'aria-label': 'Paint pattern' }, P.el('option', { value: '' }, 'Pattern…'),
      P.el('optgroup', { label: 'Built-in' }, ...BUILTIN_PATTERNS.map(([k, n]) => P.el('option', { value: 'b:' + k }, n))),
      P.el('optgroup', { label: 'Sample photos' }, ...SAMPLE_PHOTOS.map(([k, n]) => P.el('option', { value: 'p:' + k }, n))),
      ...(Object.keys(saved).length ? [P.el('optgroup', { label: 'Saved' }, ...Object.keys(saved).sort().map((n) => P.el('option', { value: 's:' + n }, n)))] : []));
    sel.addEventListener('change', () => {
      const v = sel.value; if (!v) return;
      if (v.startsWith('b:')) ui.paintPreset(v.slice(2));
      else if (v.startsWith('p:')) {
        const k = v.slice(2);
        fetch('samples/' + k + '.jpg').then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); })
          .then((b) => imageToPaint(new File([b], k + '.jpg', { type: 'image/jpeg' })))
          .catch((e) => ui.store.notice('Could not load the sample photo (' + e.message + ').'));
      } else { const s = loadPatterns()[v.slice(2)]; if (s) { C.actions.setPaint(ui.store, s.paint, s.res); ui.afterChange(); } }
      del.disabled = !v.startsWith('s:'); ui._patSel = v;
    });
    const name = P.el('input', { type: 'text', placeholder: 'name', 'aria-label': 'Pattern name', class: 'pat-name' });
    const saveBtn = P.el('button', { type: 'button', title: 'Save the current painting as a pattern in this browser' }, 'Save');
    saveBtn.addEventListener('click', () => {
      const n = name.value.trim() || ('Pattern ' + new Date().toLocaleString());
      const o = loadPatterns(); o[n] = { res: ui.store.scene.target.res, paint: ui.store.scene.modeA.paint.slice() };
      ui.store.notice(savePatterns(o) ? 'Saved pattern “' + n + '”.' : 'Could not save the pattern (browser storage full or unavailable).');
      ui._patSel = 's:' + n; renderPatterns(); ui.refreshPanels();
    });
    const del = confirmDel(() => { const o = loadPatterns(); delete o[(ui._patSel || '').slice(2)]; savePatterns(o); ui._patSel = ''; renderPatterns(); });
    del.disabled = !(ui._patSel || '').startsWith('s:');
    if (ui._patSel && [...sel.options].some((o) => o.value === ui._patSel)) sel.value = ui._patSel;
    // image → paint: read locally (never uploaded), fit (contain) into the paint grid, sRGB → linear
    // luminance (paint = intended light, and image values are gamma-encoded), alpha → dark, < 2% → 0
    const file = P.el('input', { type: 'file', accept: 'image/*', hidden: true });
    const imgBtn = P.el('button', { type: 'button', title: 'Convert a picture to a paint pattern (stays in this browser)' }, 'From image…');
    imgBtn.addEventListener('click', () => file.click());
    file.addEventListener('change', () => { const f = file.files[0]; if (f) imageToPaint(f); file.value = ''; });
    // image levels (after an import, this browser session only): black point = drop the darkest part of the picture;
    // curve = gamma on the kept range (1 = the photo's linear light, as a physically faithful beam; < 1 lifts the
    // shadows toward how the picture LOOKS; > 1 deepens them).  Photos have a long dim tail that a reflector's blur
    // can't hold next to bright areas, so trimming it is often the difference between legible and mush.
    const lv = [];
    if (ui.imgSrc && ui.imgSrc.res === ui.store.scene.target.res) {
      const I = ui.imgSrc, mk = (label, key, min, max, step, fmt, help) => {
        const out = P.el('span', { class: 'note' }, fmt(I[key])), r = P.el('input', { type: 'range', min, max, step, value: I[key], 'aria-label': label });
        r.addEventListener('input', () => { out.textContent = fmt(+r.value); });
        r.addEventListener('change', () => { I[key] = +r.value; applyImageCurve(); });
        return P.el('div', { class: 'row', title: help }, P.el('label', {}, label + ' ', out), r);
      };
      lv.push(P.el('div', { class: 'note' }, 'Levels for “' + I.name + '”:'),
        mk('Black point', 'black', 0, 0.6, 0.01, (x) => Math.round(100 * x) + '%', 'Everything darker than this share of the brightest part becomes unpainted; the rest is stretched to fill 0–100%.'),
        mk('Curve', 'gamma', 0.3, 3, 0.05, (x) => (Math.abs(x - 1) < 1e-9 ? 'linear' : (x < 1 ? 'lifted ' : 'deepened ') + x.toFixed(2)), '1 = the photo\'s real (linear) light. Below 1 lifts shadows and midtones (closer to how the picture looks on screen); above 1 deepens them.'));
    }
    box.append(P.el('div', { class: 'row' }, P.el('label', {}, 'Pattern'), sel),
      P.el('div', { class: 'btnrow' }, imgBtn, file), ...lv,
      P.el('div', { class: 'btnrow' }, name, saveBtn, del, P.confirmButton('Clear paint', 'Clear the painting?', () => ui.clearPaint())));
  }
  function applyImageCurve(first) {
    const I = ui.imgSrc; if (!I) return;
    const b = I.black, g = I.gamma, out = new Array(I.Y.length);
    for (let k = 0; k < out.length; k++) { const v = I.Y[k] <= b ? 0 : Math.pow((I.Y[k] - b) / (1 - b), g); out[k] = v < 0.02 ? 0 : +v.toFixed(3); }
    ui._histHint = first ? 'Image: ' + I.name : 'Image levels: black ' + Math.round(100 * b) + '%, curve ' + g.toFixed(2);
    C.actions.setPaint(ui.store, out, I.res); ui.afterChange(); renderPatterns();
  }
  function imageToPaint(fileObj) {
    const url = URL.createObjectURL(fileObj), img = new Image();
    img.onload = () => {
      const res = ui.store.scene.target.res, cv = document.createElement('canvas'); cv.width = cv.height = res;
      const g = cv.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      const s = Math.min(res / img.width, res / img.height), w = img.width * s, h = img.height * s;
      g.drawImage(img, (res - w) / 2, (res - h) / 2, w, h);
      const d = g.getImageData(0, 0, res, res).data, lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
      const Y = new Float64Array(res * res); let mx = 0;
      for (let y = 0; y < res; y++) for (let x = 0; x < res; x++) {
        const o = 4 * (y * res + x), v = (0.2126 * lin(d[o]) + 0.7152 * lin(d[o + 1]) + 0.0722 * lin(d[o + 2])) * d[o + 3] / 255;
        const k = (res - 1 - y) * res + x; Y[k] = v; if (v > mx) mx = v;          // image row 0 = top; paint row 0 = bottom
      }
      for (let k = 0; k < Y.length; k++) Y[k] = mx > 0 ? Y[k] / mx : 0;
      URL.revokeObjectURL(url);
      ui.imgSrc = { res, Y, name: fileObj.name, black: 0, gamma: 1 };             // kept for the Levels controls (not saved)
      applyImageCurve(true);
      ui.store.notice('Painted from “' + fileObj.name + '” (' + img.width + '×' + img.height + ' → ' + res + '², linear light). Levels controls are under Pattern.'); ui.refreshPanels();
    };
    img.onerror = () => { URL.revokeObjectURL(url); ui.store.notice('Could not read that image.'); ui.refreshPanels(); };
    img.src = url;
  }
  const confirmDel = (fn) => { const b = P.confirmButton('Delete', 'Delete this saved pattern?', fn); b.title = 'Delete the selected saved pattern'; return b; };
  ui.renderPatterns = renderPatterns; ui.imageToPaint = imageToPaint;
  ui.clearPaint = function () { C.actions.clearPaint(ui.store); ui.afterChange(); };
  // ---- facet shell (js/profile.js shellBuild): pick a cell (map, Editor ring tap, keyboard); the cell lights up in every view through the inspector selection
  ui.pickShellCell = function (i, a, keepFocus) {
    C.actions.shellSelect(ui.store, i, a);
    const id = 'S' + i + '_' + a;
    if (!(ui.sel && ui.sel.kind === 'facet' && ui.sel.items.length === 1 && ui.sel.items[0] === id)) ui.select({ kind: 'facet', id });
    ui.refreshPanels(); ui.sceneDirty = true; schedule();
    if (keepFocus) { const m = document.getElementById('shell-map'); if (m) m.focus(); }
  };
  ui.shellCells = function (how) { C.actions.shellCells(ui.store, how); ui.afterChange(); };
  ui.applyPreset = function (quiet) { C.actions.applyPreset(ui.store); ui.profSel = -1; ui.vProf.fitted = false; ui.store.commit({ deferA: true }); if (!quiet) ui.afterChange(); };
  // ---- curve editor (see js/profile.js "curve objects").  The curve in force: the stored one, or the profile read as a straight chain.
  ui.curveNow = function () {
    const mc = ui.store.scene.modeC;
    if (ui.profCurve === false || mc.profile.length < 2 || RF.Profile.shellOn(mc)) return null;
    return RF.Profile.curveLive(mc) || RF.Profile.curveFromPoints(mc.profile);
  };
  ui.curveSegAt = function (x, y) {                    // nearest curve segment within 8 px of a screen point, or -1
    const cv = ui.curveNow(); if (!cv) return -1;
    let best = -1, bd = 8;
    for (let i = 0; i + 1 < cv.nodes.length; i++) {
      const sp = RF.Profile.segPoints(cv.nodes[i], cv.nodes[i + 1], cv.bulge[i] || 0).map((p) => ui.vProf.toScreen(p[0], p[1]));
      for (let j = 0; j + 1 < sp.length; j++) {
        const ax = sp[j][0], ay = sp[j][1], bx = sp[j + 1][0], by = sp[j + 1][1], L2 = (bx - ax) * (bx - ax) + (by - ay) * (by - ay) || 1e-9;
        const u = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2)), d = Math.hypot(x - (ax + u * (bx - ax)), y - (ay + u * (by - ay)));
        if (d < bd) { bd = d; best = i; }
      }
    }
    return best;
  };
  ui.curveSnap = function (p, skip, cv) {              // snap a content point to the axis and to other nodes (within 8 screen px)
    if (ui.profSnap === false || !cv) return p;
    const s = ui.vProf.toScreen(p[0], p[1]); let q = p.slice();
    if (ui.store.scene.modeC.sweep === 'revolve' && Math.abs(ui.vProf.toScreen(0, p[1])[0] - s[0]) < 8) q[0] = 0;
    let bd = 8; cv.nodes.forEach((n, i) => { if (i === skip) return; const m = ui.vProf.toScreen(n[0], n[1]), d = Math.hypot(m[0] - s[0], m[1] - s[1]); if (d < bd) { bd = d; q = n.slice(); } });
    return q;
  };
  ui.curveDragTo = function (t, x, y) {
    const d = ui.curveDrag; if (!d) return;
    const cv = RF.U.deepCopy(d.cv), c = ui.vProf.toContent(x, y), rev = ui.store.scene.modeC.sweep === 'revolve', fix = (p) => [rev ? Math.max(0, p[0]) : p[0], p[1]];
    if (t.kind === 'node') cv.nodes[t.i] = ui.curveSnap(fix(c), t.i, cv);
    else if (t.kind === 'mid') cv.bulge[t.i] = Math.max(-2, Math.min(2, RF.Profile.kFromMid(cv.nodes[t.i], cv.nodes[t.i + 1], c)));
    else { const dx = c[0] - d.start[0], dz = c[1] - d.start[1]; for (const i of [t.i, t.i + 1]) cv.nodes[i] = fix([cv.nodes[i][0] + dx, cv.nodes[i][1] + dz]); }
    C.actions.setCurve(ui.store, cv); ui.store.commit({ deferA: true });
    ui.movedSomething = true; ui.sceneDirty = true; ui.requestRun(true);
  };
  ui.splitCurveSegment = function () {
    const cv = ui.curveNow(); if (!cv || ui.profSeg < 0 || ui.profSeg >= cv.bulge.length) return;
    C.actions.setCurve(ui.store, RF.Profile.curveSplit(cv, ui.profSeg)); ui.afterChange();
  };
  ui.straightenCurveSegment = function () {
    const cv = ui.curveNow(); if (!cv || ui.profSeg < 0 || ui.profSeg >= cv.bulge.length) return;
    const b = cv.bulge.slice(); b[ui.profSeg] = 0; C.actions.setCurve(ui.store, { nodes: cv.nodes, bulge: b }); ui.afterChange();
  };
  ui.deleteProfilePoint = function () {
    if (ui.profSel < 0) return;
    const cv = ui.curveNow();
    if (cv) {
      const nx = RF.Profile.curveDeleteNode(cv, ui.profSel); ui.profSel = -1;
      if (nx.nodes.length < 2) C.actions.setProfile(ui.store, nx.nodes); else C.actions.setCurve(ui.store, nx);
      ui.afterChange(); return;
    }
    const pts = ui.store.scene.modeC.profile.filter((p, i) => i !== ui.profSel);
    ui.profSel = -1; C.actions.setProfile(ui.store, pts); ui.afterChange();
  };
  ui.clearProfile = function () { ui.profSel = -1; ui.profSeg = -1; C.actions.setProfile(ui.store, []); ui.afterChange(); };
  ui.addLens = function (kind) { C.actions.addLens(ui.store, kind); ui.afterChange(); };
  ui.updateLens = function (id, k, v) { C.actions.updateLens(ui.store, id, k, v); ui.afterChange(); };
  ui.removeLens = function (id) { C.actions.removeLens(ui.store, id); ui.afterChange(); };
  ui.addEmitter = function () { C.actions.addEmitter(ui.store); ui.afterChange(); };
  ui.updateEmitter = function (id, k, v) { C.actions.updateEmitter(ui.store, id, k, v); ui.afterChange(); };
  ui.removeEmitter = function (id) { C.actions.removeEmitter(ui.store, id); ui.afterChange(); };
  ui.setGroupEnabled = function (g, on) { C.actions.setGroupEnabled(ui.store, g, on); ui.store.invalidate(g === 'B' ? [] : ['B']); ui.afterChange(); };
  ui.clearGroup = function (g) { C.actions.clearGroup(ui.store, g); ui.afterChange(); };
  ui.runChecks = function () { P.runChecks(ui); };

  // ---------------------------------------------------------------- layout grid
  // Computes the main grid from the sidebar and collapsed-panel state (a static CSS grid can't express
  // every combination).  Collapsed panels keep only their title bar; the others take the space.
  // Workspace layout: state in ui.layout (view state — saved per browser, never an undo entry);
  // all sizing arithmetic is RF.Layout.compute.  Phones show one pane at a time via the tab strip.
  const phone = () => root.matchMedia('(max-width: 760px)').matches;
  const px = (v) => v + 'px';
  function saveLayout() { try { localStorage.setItem('flux/layout', JSON.stringify(ui.layout)); } catch (e) { /* ignore */ } }
  function layoutGrid() {
    const st = ui.layout = RF.Layout.sanitize(ui.layout);
    const W = document.getElementById('workspace'), R = document.getElementById('right'), PR = document.getElementById('pair');
    const panes = {}; for (const el of document.querySelectorAll('.pane')) panes[el.dataset.pane] = el;
    document.body.classList.toggle('target-collapsed', !!st.collapsed.editor);
    for (const [k, el] of Object.entries(panes)) { el.classList.toggle('active', st.active === k); el.classList.toggle('expanded', st.expanded === k); }
    ui.inspCache = null; renderInspector();             // the numbers panel exists only while Optics is expanded
    for (const b of document.querySelectorAll('[data-tab]')) { b.classList.toggle('on', b.dataset.tab === st.active); b.setAttribute('aria-pressed', String(b.dataset.tab === st.active)); }
    for (const b of document.querySelectorAll('button.collapse')) b.setAttribute('aria-expanded', String(!st.collapsed[b.dataset.collapse]));
    for (const b of document.querySelectorAll('[data-expand]')) { const on = st.expanded === b.dataset.expand; b.textContent = on ? '↙' : '⤢'; b.title = on ? 'Restore size' : 'Expand'; b.setAttribute('aria-pressed', String(on)); }
    if (phone()) {
      for (const el of [W, R, PR]) el.removeAttribute('style');
      PR.classList.remove('stacked', 'both-bars');
      for (const [k, el] of Object.entries(panes)) { el.classList.remove('rail', 'bar', 'collapsed'); el.classList.toggle('phone-hidden', k !== st.active); }
      return;
    }
    const r = RF.Layout.compute(st, W.clientWidth, W.clientHeight);
    W.style.gridTemplateColumns = r.cols.map(px).join(' ');
    R.style.gridTemplateRows = r.rows.map(px).join(' ');
    PR.classList.toggle('stacked', r.pair.stacked); PR.classList.toggle('both-bars', r.pair.both);
    if (r.pair.both) { PR.style.gridTemplateColumns = 'minmax(0, 1fr) 10px minmax(0, 1fr)'; PR.style.gridTemplateRows = 'minmax(0, 1fr)'; }
    else if (r.pair.stacked) { PR.style.gridTemplateColumns = 'minmax(0, 1fr)'; PR.style.gridTemplateRows = r.pair.sizes.map(px).join(' '); }
    else { PR.style.gridTemplateColumns = r.pair.sizes.map(px).join(' '); PR.style.gridTemplateRows = 'minmax(0, 1fr)'; }
    for (const [k, el] of Object.entries(panes)) {
      el.classList.remove('phone-hidden');
      el.classList.toggle('rail', r.cls[k] === 'rail'); el.classList.toggle('bar', r.cls[k] === 'bar'); el.classList.toggle('collapsed', !!r.cls[k]);
    }
    const eff = { split: [r.cols[0], r.cols[2]], rowSplit: [r.rows[0], r.rows[2]], pairSplit: [r.pair.sizes[0], r.pair.sizes[2]] };
    for (const d of document.querySelectorAll('.divider')) {
      const on = !!r.dividers[{ split: 'main', rowSplit: 'row', pairSplit: 'pair' }[d.dataset.split]], e = eff[d.dataset.split], share = on && e[0] + e[1] > 0 ? e[0] / (e[0] + e[1]) : st[d.dataset.split];
      d.classList.toggle('off', !on); d.tabIndex = on ? 0 : -1; d.setAttribute('aria-disabled', String(!on)); d.setAttribute('aria-valuenow', String(Math.round(100 * share)));   // an off divider is inert for the keyboard too
    }
  }
  // Spec mode opens with Editor collapsed and Result expanded; leaving it restores the layout from before (whatever was changed in
  // between).  The pre-Spec layout is kept per browser, so a reload in Spec stays in its layout and the other modes keep theirs.
  function specLayout(on) {
    if (!ui.layout) return;
    if (on && !ui.preSpec) {
      if (phone()) return;
      ui.preSpec = JSON.parse(JSON.stringify(ui.layout));
      const st = ui.layout; st.collapsed.editor = true; st.collapsed.result = false; st.expanded = 'result'; st.active = 'result';
    } else if (!on && ui.preSpec) { ui.layout = ui.preSpec; ui.preSpec = null; }
    else return;
    try { if (ui.preSpec) localStorage.setItem('flux/layoutPre', JSON.stringify(ui.preSpec)); else localStorage.removeItem('flux/layoutPre'); } catch (e) { /* ignore */ }
    saveLayout(); animateLayout();
  }
  // Collapse / expand / restore animate the grid tracks (px → px interpolates); resizes and divider drags don't.
  function animateLayout() {
    const W = document.getElementById('workspace');
    W.classList.add('animating'); clearTimeout(ui._animT); ui._animT = setTimeout(() => W.classList.remove('animating'), 320);
    layoutGrid();
  }
  // Editor (paint) and Result share one on-screen size, so the two maps compare cell for cell
  // even when the Editor | Result divider isn't centred.  Picker / profile views are not target maps.
  function syncMapCap() {
    const a = document.getElementById('left-canvas').getBoundingClientRect(), b = document.getElementById('heat-canvas').getBoundingClientRect();
    const cap = a.width > 0 && b.width > 0 && a.height > 0 && b.height > 0 ? Math.floor(Math.min(a.width, a.height, b.width, b.height)) : 0;
    ui.vLeft.cap = ui.vHeat.cap = ui.layout && (ui.layout.expanded === 'editor' || ui.layout.expanded === 'result') ? 0 : cap;   // an expanded map may outgrow its partner
  }
  ui.setPane = function (k, change) {           // change: 'collapse' | 'expand' | 'activate'
    const st = ui.layout, was = JSON.stringify(st);
    if (change === 'collapse') {
      st.collapsed[k] = !st.collapsed[k];
      if (st.collapsed[k] && st.expanded === k) st.expanded = null;
      else if (!st.collapsed[k] && k === 'result' && ui.store.scene.mode === 'D' && !phone()) st.expanded = 'result';   // Spec's layout has Result expanded: reopening it comes back that way
    } else if (change === 'expand') {
      st.expanded = st.expanded === k ? null : k; st.collapsed[k] = false; st.active = k;
    } else { st.active = k; st.collapsed[k] = phone() ? false : st.collapsed[k]; }
    if (JSON.stringify(st) === was) return;
    saveLayout(); animateLayout();
  };
  // Dividers: drag writes the stored share (and ends an expand, so the pane follows the pointer);
  // arrow keys nudge; double-click resets.
  // An expand shows the other splits at pixel sizes that differ from their stored shares; ending the expand by
  // dragging one divider must keep those sizes, so write them back as shares first.
  function freezeExpand() {
    const st = ui.layout; if (!st.expanded || phone()) return;
    const W = document.getElementById('workspace'), r = RF.Layout.compute(st, W.clientWidth, W.clientHeight);
    const sh = (a, b) => a + b > 0 ? Math.min(0.9, Math.max(0.1, a / (a + b))) : null;
    const m = sh(r.cols[0], r.cols[2]), w = sh(r.rows[0], r.rows[2]), p = r.pair.both ? null : sh(r.pair.sizes[0], r.pair.sizes[2]);
    if (r.dividers.main && m) st.split = m; if (r.dividers.row && w) st.rowSplit = w; if (r.dividers.pair && p) st.pairSplit = p;
  }
  function wireDividers() {
    for (const d of document.querySelectorAll('.divider')) {
      const key = d.dataset.split;
      const share = (e) => {
        const box = (key === 'split' ? document.getElementById('workspace') : key === 'rowSplit' ? document.getElementById('right') : document.getElementById('pair')).getBoundingClientRect();
        const vert = key === 'rowSplit' || (key === 'pairSplit' && document.getElementById('pair').classList.contains('stacked'));
        return vert ? (e.clientY - box.top) / box.height : (e.clientX - box.left) / box.width;
      };
      const set = (v) => { freezeExpand(); ui.layout[key] = Math.min(0.9, Math.max(0.1, v)); ui.layout.expanded = null; layoutGrid(); };
      const live = () => !d.classList.contains('off');
      d.setAttribute('aria-valuemin', '10'); d.setAttribute('aria-valuemax', '90');
      let id = null;
      d.addEventListener('pointerdown', (e) => { if (!live()) return; id = e.pointerId; try { d.setPointerCapture(id); } catch (err) { /* ignore */ } d.classList.add('dragging'); e.preventDefault(); });
      d.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(share(e)); });
      const stop = (e) => { if (e.pointerId !== id) return; id = null; d.classList.remove('dragging'); saveLayout(); };
      d.addEventListener('pointerup', stop); d.addEventListener('pointercancel', stop);
      d.addEventListener('keydown', (e) => {
        const k = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (!k || !live()) return;
        e.preventDefault(); freezeExpand(); set(ui.layout[key] + k * 0.02); saveLayout();
      });
      d.addEventListener('dblclick', () => { if (!live()) return; set(RF.Layout.defaults()[key]); saveLayout(); });
    }
  }
  ui.layoutGrid = layoutGrid;
  function refitSurfaces() {
    if (!ui.model) return;
    const pts = opticsFitPoints();
    const cs = document.getElementById('surface-canvas').getBoundingClientRect();
    ui.camS.w = cs.width; ui.camS.h = cs.height; ui.camS.fit(pts, 0.12); ui.camS.userMoved = false;
  }
  // Optics frames the fixture: source + surfaces, plus the envelope box while it's shown (its handles live there)
  function opticsFitPoints() {
    const sc = ui.store.scene, pts = [sc.source.pos];
    if (ui.model) for (const p of ui.model.polys) for (const q of p.pts) pts.push(q);
    if (ui.opticsEnv !== false) { const e = sc.envelope; for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) pts.push([e.center[0] + sx * e.half[0], e.center[1] + sy * e.half[1], e.center[2] + sz * e.half[2]]); }
    return pts;
  }
  // after a layout change: a camera whose canvas was 0×0 (collapsed) has no valid scale — refit it
  // Also refit a camera the user hasn't moved when its canvas changes size: a perspective fit only holds
  // at the size it was made for (the eye distance scales with the frame), and the first fit can run
  // before the layout settles.  A camera the user has orbited / panned / zoomed keeps its view.
  function healCameras() {
    const sz = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
    const s1 = sz('scene-canvas'), s2 = sz('surface-canvas');
    const moved = (cam, s) => cam.w !== s[0] || cam.h !== s[1];
    if (!ui.cam.fitted || !(ui.cam.scale > 0) || (!ui.cam.userMoved && s1[0] > 0 && moved(ui.cam, s1))) ui.fit(ui.fitMode || 'all');
    else if (!ui.camS.fitted || !(ui.camS.scale > 0) || (!ui.camS.userMoved && s2[0] > 0 && moved(ui.camS, s2))) refitSurfaces();
  }

  function setDisplay(d) {
    ui.display = d;
    const corner = document.querySelector('[data-reset=heat]'), drive = d === 'drive';
    corner.textContent = drive ? '⤢' : '⌖'; corner.setAttribute('aria-label', drive ? 'Large view' : 'Reset zoom'); corner.title = drive ? 'Large view' : 'Reset zoom (or double-click)';
    if (drive) corner.dataset.anim = 'popout'; else { delete corner.dataset.anim; corner.removeAttribute('aria-pressed'); corner.disabled = false; }
    for (const o of document.querySelectorAll('#heat-display button')) { o.classList.toggle('on', o.dataset.disp === d); o.setAttribute('aria-checked', String(o.dataset.disp === d)); }
    document.getElementById('heat-canvas').parentElement.classList.toggle('ff', d === 'ff');   // shows the far-field toggles
    document.getElementById('heat-canvas').parentElement.classList.toggle('road', d === 'road');   // shows the road-view toggles
    document.getElementById('heat-canvas').parentElement.classList.toggle('drive', d === 'drive');   // shows the drive-view toggles
    if (RF.SpecUI) { ui.specPinned = null; RF.SpecUI.hideCard(document.getElementById('heat-canvas')); }
    if (d !== 'ff' && ui.store && ui.store.scene.mode === 'D') document.getElementById('right-caption').textContent = 'Simulated';
    if (ui.run) drawHeat();
    ui.sceneDirty = true; schedule();
  }
  ui.setDisplay = setDisplay;
  ui.redrawSpec = function () { if (ui.run) drawHeat(); ui.sceneDirty = true; schedule(); };
  ui.rerenderStats = function () { if (ui.run) renderStats(!ui.run.ctx.done); };

  // ---------------------------------------------------------------- boot
  function wireTopbar() {
    RF.ManufacturabilityUI.init(ui, schedule);
    for (const b of document.querySelectorAll('.modes button')) b.addEventListener('click', () => ui.setMode(b.dataset.mode));
    document.querySelector('[data-control="tgt.res"]').addEventListener('change', () => { ui.vLeft.fitted = ui.vHeat.fitted = false; });
    document.querySelector('[data-control-view="surfaceView"]').addEventListener('change', (e) => { ui.surfaceView = e.target.value; ui.sceneDirty = true; schedule(); });
    for (const b of document.querySelectorAll('#heat-display button')) b.addEventListener('click', () => { const first = b.dataset.disp === 'drive' && RF.DriveTips && RF.DriveTips.firstOpen(ui); setDisplay(b.dataset.disp); if (first) RF.DriveTips.start(ui, true); });
    // reset zoom on the target canvases (button or double-click)
    const resetView = (w) => { if (w === 'heat') ui.vHeat.fitted = false; else ui.vLeft.fitted = ui.vPick.fitted = ui.vProf.fitted = false; drawHeat(); ui.sceneDirty = true; schedule(); };
    for (const b of document.querySelectorAll('[data-reset]')) b.addEventListener('click', () => { if (b.dataset.reset === 'heat' && ui.display === 'drive') { ui.dvAnim && ui.dvAnim.popout ? RF.DriveAnim.closePop(ui) : RF.DriveAnim.openPop(ui); } else resetView(b.dataset.reset); });
    document.getElementById('left-canvas').addEventListener('dblclick', () => resetView('left'));
    // ⌘-click / Ctrl-click (and drag) on the paint grid erases.  Captured on window so it is set before the canvas
    // handlers read it; key events keep the brush ring's colour honest while hovering.
    const setMod = (e) => { const on = !!(e.metaKey || e.ctrlKey); if (on !== !!ui.modErase) { ui.modErase = on; if (ui.brushAt) { ui.sceneDirty = true; schedule(); } } };
    for (const ev of ['pointerdown', 'pointermove', 'keydown', 'keyup']) window.addEventListener(ev, setMod, true);
    window.addEventListener('blur', () => { ui.modErase = false; });
    document.getElementById('left-canvas').addEventListener('contextmenu', (e) => { if (e.ctrlKey && isPaint(ui.store.scene.mode)) e.preventDefault(); });   // macOS: Ctrl-click is a right-click
    document.getElementById('heat-canvas').addEventListener('dblclick', () => resetView('heat'));
    // panes: chevron / title collapses; a collapsed rail or bar restores on click; ⤢ expands
    try { ui.layout = JSON.parse(localStorage.getItem('flux/layout') || 'null'); } catch (e) { ui.layout = null; }
    ui.layout = RF.Layout.sanitize(ui.layout);
    try { ui.preSpec = JSON.parse(localStorage.getItem('flux/layoutPre') || 'null'); } catch (e) { ui.preSpec = null; }
    if (ui.preSpec) ui.preSpec = RF.Layout.sanitize(ui.preSpec);
    for (const b of document.querySelectorAll('[data-collapse]')) b.addEventListener('click', (e) => { e.stopPropagation(); ui.setPane(b.dataset.collapse, 'collapse'); });
    for (const b of document.querySelectorAll('[data-expand]')) b.addEventListener('click', (e) => { e.stopPropagation(); ui.setPane(b.dataset.expand, 'expand'); });
    for (const el of document.querySelectorAll('.pane')) {
      el.addEventListener('click', () => { if (el.classList.contains('collapsed')) ui.setPane(el.dataset.pane, 'collapse'); });
      el.addEventListener('pointerdown', () => { el._wasActive = el.classList.contains('active'); if (!el.classList.contains('collapsed')) ui.setPane(el.dataset.pane, 'activate'); }, true);
    }
    for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => ui.setPane(b.dataset.tab, 'activate'));
    wireDividers();
    layoutGrid();
    // canvases size themselves on draw; a ResizeObserver says when (replaces rAF/timeout guesswork after layout changes)
    let roT = 0;
    const onResize = () => { if (roT) return; roT = requestAnimationFrame(() => { roT = 0; syncMapCap(); healCameras(); ui.sceneDirty = true; drawHeat(); schedule(); }); };
    if (root.ResizeObserver) {
      const ro = new ResizeObserver(onResize);
      for (const w of document.querySelectorAll('.canvas-wrap')) ro.observe(w);
      new ResizeObserver(() => layoutGrid()).observe(document.getElementById('workspace'));
    }
    // scene hint: on load, and again after a long idle; any interaction hides it
    const hint = document.getElementById('scene-hint');
    const showHint = (ms) => { hint.classList.add('show'); clearTimeout(ui._hintT); ui._hintT = setTimeout(() => { if (!ui.activeHandle) hint.classList.remove('show'); }, ms); };
    const poke = () => { clearTimeout(ui._idleT); ui._idleT = setTimeout(() => showHint(8000), 60000); };
    for (const ev of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(ev, () => { if (!ui.activeHandle) hint.classList.remove('show'); poke(); }, { passive: true });
    showHint(6000); poke();
    // loaded solvers persist per browser; once they're back, honour a saved choice
    if (RF.SolverHost) RF.SolverHost.restore().then(async () => {
      let want = null; try { want = localStorage.getItem('flux/solverChoice'); } catch (e) { /* ignore */ }
      if (want && !RF.Solvers.get(want) && RF.SolverHost.benchIndex()) { const be = RF.SolverHost.benchIndex().bench.find((x) => x.staticId === want || x.autoId === want); if (be) { try { await RF.SolverHost.loadBench(be); } catch (e) { /* the saved choice is dropped */ } } }
      const hs = ui.store.scene.solve && RF.SolverHost.hlEntry(ui.store.scene.solve.id); if (hs) { try { await RF.SolverHost.loadHl(hs.e); } catch (e) { /* the design stays; the solver is just not loaded */ } }
      if (want && !ui.store.scene.solve && RF.Solvers.get(want)) ui.store.scene.solve = { id: want };
      if (!ui.safeMode && (ui.rebuildWaiting || (ui.store.autoA && RF.State.allSurfaces(ui.store.scene).length === 0))) ui.generateA(true);
      renderSolverBox();
    });
    // Scene: Reset view = the view the app opens with; Setup = show the edit handles here too
    const resetOptics = () => { ui.camS.setAngles(193.8, 19.3); refitSurfaces(); ui.sceneDirty = true; schedule(); };   // Optics: the view the app opens with
    document.getElementById('btn-optics-reset').addEventListener('click', resetOptics);
    document.getElementById('surface-canvas').addEventListener('dblclick', resetOptics);
    document.getElementById('btn-reset-view').addEventListener('click', () => { ui.cam.setAngles(193.8, 19.3); ui.fit('all'); });
    const setupBtn = document.getElementById('btn-setup');
    setupBtn.addEventListener('click', () => { ui.setup = !ui.setup; setupBtn.setAttribute('aria-pressed', String(ui.setup)); ui.sceneDirty = true; schedule(); });
    const oSetup = document.getElementById('btn-optics-setup');
    try { ui.opticsSetup = localStorage.getItem('flux/opticsSetup') !== '0'; } catch (e) { ui.opticsSetup = true; }
    oSetup.setAttribute('aria-pressed', String(ui.opticsSetup));
    oSetup.addEventListener('click', () => { ui.opticsSetup = !ui.opticsSetup; oSetup.setAttribute('aria-pressed', String(ui.opticsSetup)); try { localStorage.setItem('flux/opticsSetup', ui.opticsSetup ? '1' : '0'); } catch (e) { /* ignore */ } ui.sceneDirty = true; schedule(); });
    const io = document.getElementById('idle-orbit'), ioOut = document.getElementById('idle-orbit-out');
    const applyIO = () => { const v = IDLE_STEPS[+io.value]; ui.orbitIdle = v; ioOut.textContent = isFinite(v) ? v + ' s' : 'never'; try { localStorage.setItem('flux/idleOrbit', io.value); } catch (e) { /* ignore */ } };
    try { const v = localStorage.getItem('flux/idleOrbit'); if (v !== null) io.value = v; } catch (e) { /* ignore */ }
    io.addEventListener('input', applyIO); applyIO();
    const envT = document.getElementById('optics-env');
    try { ui.opticsEnv = localStorage.getItem('flux/opticsEnv') !== '0'; } catch (e) { ui.opticsEnv = true; }
    envT.checked = ui.opticsEnv;
    envT.addEventListener('change', () => { ui.opticsEnv = envT.checked; try { localStorage.setItem('flux/opticsEnv', envT.checked ? '1' : '0'); } catch (e) { /* ignore */ } refitSurfaces(); ui.sceneDirty = true; schedule(); });
    document.getElementById('btn-download').addEventListener('click', () => P.download(ui));
    P.initExports(ui);
    document.getElementById('btn-generate-top').addEventListener('click', () => ui.generateA());
    document.getElementById('btn-stop').addEventListener('click', () => ui.stopSolve());
    // Lens slider: 0–99 → 12–400 mm on a log scale; 100 → ∞ (orthographic).
    const lens = document.getElementById('lens'), lensOut = document.getElementById('lens-out');
    const focalOf = (t) => t >= 100 ? Infinity : 12 * Math.pow(400 / 12, t / 99);
    const applyLens = () => {
      const f = focalOf(+lens.value); ui.cam.focal = ui.camS.focal = f;
      lensOut.textContent = isFinite(f) ? Math.round(f) + ' mm' : '∞';
      try { localStorage.setItem('flux/lens', lens.value); } catch (e) { /* ignore */ }
      ui.sceneDirty = true; schedule();
    };
    try { const v = localStorage.getItem('flux/lens'); if (v !== null) lens.value = v; } catch (e) { /* ignore */ }
    lens.addEventListener('input', applyLens); applyLens();
    // ⋯ menu: toggle, close on outside click / Escape / after picking an item (confirm buttons keep it open)
    document.getElementById('btn-undo').addEventListener('click', () => ui.undo());
    document.getElementById('btn-redo').addEventListener('click', () => ui.redo());
    document.addEventListener('keydown', (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const t = e.target;   // typing in a field keeps the browser's own text undo
      if (t && t.matches && t.matches('input:not([type=checkbox]):not([type=range]):not([type=file]), select, textarea, [contenteditable]')) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); ui.undo(); }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); ui.redo(); }
    });
    // stats footer: minimal by default, Details expands to the full readout (remembered)
    const det = document.getElementById('btn-details'), full = document.getElementById('stats-full');
    // Details: a drawer that opens upward OVER the panes (they never resize); starts closed
    const setDetails = (open) => { full.hidden = !open; document.getElementById('footer').classList.toggle('open', open); det.setAttribute('aria-expanded', String(open)); det.textContent = open ? 'Details ▾' : 'Details ▴'; };
    setDetails(false); det.addEventListener('click', () => setDetails(full.hidden));
    document.getElementById('btn-details-close').addEventListener('click', () => setDetails(false));
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!full.hidden) setDetails(false); else if (ui.sel) ui.select(null);
    });
    for (const el of document.querySelectorAll('.sel-chip button')) el.addEventListener('click', () => ui.select(null));
    // Scene highlight follows the selection (Optics and Result always do); per browser
    const ss = document.getElementById('sel-scene');
    try { ui.selScene = localStorage.getItem('flux/selScene') !== '0'; } catch (e) { ui.selScene = true; }
    ss.checked = ui.selScene;
    ss.addEventListener('change', () => { ui.selScene = ss.checked; try { localStorage.setItem('flux/selScene', ss.checked ? '1' : '0'); } catch (e) { /* ignore */ } ui.sceneDirty = true; schedule(); });
    // settings sidebar: collapsible (desktop) / drawer (phone); remembered per browser
    const sideBtn = document.getElementById('btn-side'), narrow = () => root.matchMedia('(max-width: 1024px)').matches;   // ≤1024: sidebar overlays
    const setSide = (show) => {
      document.body.classList.toggle('side-hidden', !show); sideBtn.setAttribute('aria-pressed', String(show));
      if (!narrow()) try { localStorage.setItem('flux/side', show ? '1' : '0'); } catch (e) { /* ignore */ }   // phones: drawer state isn't remembered
      if (ui.layout) layoutGrid();
    };
    let sidePref = null; try { sidePref = localStorage.getItem('flux/side'); } catch (e) { /* ignore */ }
    setSide(narrow() ? false : sidePref !== '0');
    sideBtn.addEventListener('click', () => setSide(document.body.classList.contains('side-hidden')));
    // overlay mode: a press outside the sidebar closes it
    document.addEventListener('pointerdown', (e) => { if (narrow() && !document.body.classList.contains('side-hidden') && !e.target.closest('#sidebar, #btn-side')) setSide(false); }, true);
    // heat-map colours (view state, per browser)
    const fc = document.getElementById('falsecolor');
    const applyRamp = () => { RF.Render.setRamp(fc.checked ? 'inferno' : 'teal'); try { localStorage.setItem('flux/ramp', fc.checked ? 'inferno' : 'teal'); } catch (e) { /* ignore */ }
      ui.hitsCache = null; ui.sceneDirty = true; drawHeat(); schedule(); };
    try { fc.checked = localStorage.getItem('flux/ramp') === 'inferno'; } catch (e) { /* ignore */ }
    fc.addEventListener('change', applyRamp); applyRamp();
    // drawn ray paths in the scene (display only — the trace itself is unaffected)
    const rp = document.getElementById('ray-paths'), rpOut = document.getElementById('ray-paths-out');
    try { const v = localStorage.getItem('flux/rayPaths'); if (v !== null) rp.value = v; } catch (e) { /* ignore */ }
    ui.applyRayPaths = () => { rp.max = RF.RenderGL && RF.RenderGL.on() ? 20000 : 2000; applyRP(true); };   // the WebGL scene view lifts the drawn-rays limit
    const applyRP = (rerun) => { ui.rayPaths = +rp.value; rpOut.textContent = rp.value; try { localStorage.setItem('flux/rayPaths', rp.value); } catch (e) { /* ignore */ } if (rerun) ui.requestRun(false); };
    rp.addEventListener('input', () => { rpOut.textContent = rp.value; }); rp.addEventListener('change', () => applyRP(true)); rp.max = RF.RenderGL && RF.RenderGL.on() ? 20000 : 2000; try { const v = localStorage.getItem('flux/rayPaths'); if (v !== null) rp.value = v; } catch (e) { /* ignore */ } applyRP(false);
    const tt = document.getElementById('turntable');
    try { ui.turntable = localStorage.getItem('flux/turntable') !== '0'; } catch (e) { ui.turntable = true; }
    tt.checked = ui.turntable;
    tt.addEventListener('change', () => {
      ui.turntable = tt.checked; try { localStorage.setItem('flux/turntable', tt.checked ? '1' : '0'); } catch (e) { /* ignore */ }
      if (ui.turntable) { ui.cam.turntable(0, 0); ui.camS.turntable(0, 0); ui.fit(ui.fitMode); }   // level it now
      ui.sceneDirty = true; schedule();
    });
    const snapTitle = () => { const t = RF.State.snapshotTime(); return t ? 'Restore the snapshot saved ' + new Date(t).toLocaleString() : 'No snapshot saved in this browser yet'; };
    const rs = P.confirmButton('Restore', 'Replace current scene?', () => {
      const s = RF.State.loadSnapshot(); if (!s) { ui.store.notice('No snapshot saved in this browser yet.'); ui.refreshPanels(); return; }
      ui._histHint = 'Restore snapshot'; ui._histMode = ui.store.scene.mode; ui.loadScene(s, 'Restored the snapshot from ' + new Date(RF.State.snapshotTime()).toLocaleString() + '.');
    });
    rs.id = 'btn-restore'; rs.classList.remove('danger'); rs.classList.add('text'); rs.title = snapTitle();
    document.getElementById('btn-restore').replaceWith(rs);
    document.getElementById('btn-snapshot').addEventListener('click', () => {
      const ok = RF.State.saveSnapshot(ui.store.scene); rs.title = snapTitle();
      ui.store.notice(ok ? 'Snapshot saved in this browser. Restore brings it back; autosave never overwrites it.' : 'Could not save: browser storage unavailable or full.');
      ui.setStatus(ok ? 'snapshot saved' : 'snapshot failed'); ui.refreshPanels();
    });
    document.getElementById('file-input').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) P.upload(ui, f); e.target.value = ''; });
    const reset = document.getElementById('btn-reset');
    const rb = P.confirmButton('Reset', 'Reset everything?', () => { RF.State.clearLocal(); ui._histHint = 'Reset'; ui._histMode = ui.store.scene.mode; ui.loadScene(RF.State.defaultScene(), 'Scene reset to defaults.'); });
    rb.id = 'btn-reset'; reset.replaceWith(rb);
    const guide = document.getElementById('first-guide');
    document.getElementById('btn-help').addEventListener('click', () => { guide.hidden = !guide.hidden; });
    document.getElementById('guide-drive').addEventListener('click', () => { document.getElementById('guide-close').click(); if (ui.store.scene.mode !== 'D') ui.setMode('D'); ui.setPane('result', 'activate'); setDisplay('drive'); RF.DriveTips.start(ui, true); });
    document.getElementById('guide-close').addEventListener('click', () => { guide.hidden = true; try { localStorage.setItem('flux/guideSeen', '1'); } catch (e) { /* ignore */ } });
    try { guide.hidden = ui.safeMode || localStorage.getItem('flux/guideSeen') === '1'; } catch (e) { guide.hidden = ui.safeMode; }
    const sel = document.getElementById('preset-select');
    sel.addEventListener('change', () => {
      const name = sel.value; if (!name) return;
      const bar = document.getElementById('preset-confirm') || P.el('div', { id: 'preset-confirm', class: 'btnrow' });
      bar.innerHTML = '';
      const presetLabel = sel.options[sel.selectedIndex].text;
      const ok = P.el('button', { type: 'button', class: 'primary' }, 'Replace scene with “' + presetLabel + '”');
      const no = P.el('button', { type: 'button' }, 'Cancel');
      ok.addEventListener('click', async () => { let p; try { p = name.startsWith('starter-') ? await RF.StarterLamps.load(name) : P.presetScene(name); } catch (e) { ui.store.notice(e.message); P.renderNotices(ui); return; } bar.remove(); sel.value = ''; if (p) { ui._histHint = 'Preset: ' + presetLabel; ui._histMode = ui.store.scene.mode; } if (p) { ui.loadScene(p.scene, 'Preset: ' + p.notes.join('; ') + '.'); if (ui.store.dirty.has('A') && ui.store.autoA) ui.generateA(); } });   // a worker solver (Auto) isn't run by the load itself: start it
      no.addEventListener('click', () => { bar.remove(); sel.value = ''; });
      bar.append(ok, no);
      document.querySelector('.side-top').append(bar);
    });
    let wasNarrow = narrow();
    root.addEventListener('resize', () => { const n = narrow(); if (n && !wasNarrow && !document.body.classList.contains('side-hidden')) setSide(false); wasNarrow = n; layoutGrid(); ui.sceneDirty = true; drawHeat(); schedule(); });   // phone ↔ desktop switch (ResizeObserver does the rest)
  }

  function boot() {
    let scene = null, restored = false;
    try { scene = RF.State.loadLocal(); restored = !!scene; } catch (e) { scene = null; }
    const bad = !scene && RF.State.loadError && RF.State.loadError();   // the saved scene was unreadable: say so once
    if (!scene) scene = RF.State.defaultScene();
    if (ui.safeMode) scene.sim.rays = Math.min(scene.sim.rays, SAFE_RAYS);
    ui.store = C.createStore(scene);
    P.buildSide(ui); renderPatterns();
    wireTopbar(); wireScene(); wireHeat(); wireLeft();
    document.getElementById('btn-trace').addEventListener('click', ui.traceExplicit);
    const banner = document.getElementById('safe-banner'); banner.hidden = !ui.safeMode;
    document.getElementById('safe-retry').addEventListener('click', () => { leaveSafe(); ui.requestRun(false); });
    document.getElementById('safe-reset').addEventListener('click', () => { RF.State.clearLocal(); leaveSafe(); const sc = RF.State.defaultScene(); sc.sim.rays = SAFE_RAYS; ui.loadScene(sc, 'Restored defaults. Press Rebuild or load a starter lamp.'); });
    ui.loadScene(scene, restored ? 'Restored your last scene from this browser (localStorage).' : bad ? 'Your saved scene could not be read (' + bad.message + '), so this is the default scene. ' + (bad.kept ? 'The unreadable copy is kept in this browser under “' + bad.key + '”.' : 'It could not be kept: browser storage is full.') : null, true);
    if (RF.CompareUI) RF.CompareUI.init(ui);
    ui.hist = RF.History.create(100); ui.hist.reset(RF.History.intent(ui.store.scene)); updateUndoButtons();   // history doesn't survive a reload
    ui.setMode(scene.mode, true);
    if (ui.presetBoot) { ui.setMode('D', true); ui.setDisplay('drive'); }   // SHARE-PRESET: Spec mode, drive display (after setMode, which opens D on its far-field view)
    setTimeout(() => { ui.fit(ui.fitMode || 'all'); ui.refreshPanels(); ui.requestRun(false); }, 0);

    if (ui.linkScene) {   // OPEN-SCENE LINK: after boot, so undo goes back to the scene this browser had
      const { blob, name, beam } = ui.linkScene; ui.linkScene = null;
      Promise.all([sceneFromLink(blob), beam ? beamFromLink(beam) : {}]).then(([sc, gb]) => {
        ui._histHint = 'Open ' + (name || 'linked scene'); ui._histMode = ui.store.scene.mode;
        ui.loadScene(sc, 'Opened ' + (name ? '\u201c' + name + '\u201d' : 'a scene') + ' from a link. Undo brings back your previous scene.' + (gb.bad ? ' Its graded beam could not be read, so the numbers come from this browser’s own trace.' : ''));
        if (gb.beam && ui.store.scene.mode === 'D') RF.GradedBeam.attach(ui, gb.beam);
        try { ui.setPane('optics', 'activate'); } catch (e) { /* layout without an Optics pane */ }
      }).catch((e) => { console.warn('scene link not opened: ' + e.message); ui.store.notice('The scene in this link could not be opened: the link may be damaged or cut short. Your own scene is unchanged.'); P.renderNotices(ui); });
    }
  }
  function safeBoot() {
    try {
      const need = ['V', 'Geo', 'Source', 'Engine', 'State', 'Solvers', 'ModeB', 'Feasibility', 'Profile', 'Lenses', 'Controller', 'Render', 'Render2D', 'Input', 'Layout', 'Panels'];
      const missing = need.filter((k) => !RF[k]);
      if (missing.length) throw new Error('module(s) did not load: ' + missing.join(', ') + ' — check the js/ folder is complete.');
      boot();
    } catch (e) {
      const el = document.getElementById('boot-error');
      if (el) { el.hidden = false; el.textContent = 'The app failed to start: ' + e.message + ' (No HTTP server is needed — index.html runs from file://.)'; }
      throw e;
    }
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', safeBoot); else safeBoot();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
