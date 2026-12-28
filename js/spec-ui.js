/* spec-ui.js — Spec mode (D) on the page: the sidebar section (preset, settings, the constraint table, the compliance
 * report), the far-field map in the Result pane, the spec overlay on the Editor, and the Editor's extra tools.
 * Judging and the working target live in js/spec.js; intensity by direction in js/farfield.js.  ui.js calls in here;
 * nothing here runs a trace (the run loop records exit rays in Spec mode and hands its context over).            */
(function (root) {
  'use strict';
  const RF = root.RF;
  const P = RF.Panels, el = P.el;
  const COL = { pass: '#5aa7ff', fail: '#ff9a3d', unsure: '#f2b441', min: '#88d7d4', max: '#f4c17c', sel: '#ffffff' };
  const md = (ui) => ui.store.scene.modeD;
  // render() skips the focused input, so after a change / blur the field is written back with the value in use (a rejected or clamped entry must not stay on screen)
  const writeBack = (i) => { if (i._get) { const v = i._get(); i.value = v === undefined || v === null ? '' : v; } };
  const fmtCd = (x) => !isFinite(x) ? '—' : x >= 1e5 ? (x / 1000).toFixed(0) + 'k' : x >= 1e3 ? (x / 1000).toFixed(x >= 1e4 ? 1 : 2).replace(/\.?0+$/, '') + 'k' : Math.round(x).toString();
  // a sampling offset → the beam move it stands for, in words (beam right = offset −x)
  const fmtMove = (o, traffic) => { const h = -o[0], v = -o[1], p = []; if (Math.abs(h) > 1e-9) p.push(Math.abs(h).toFixed(2) + '° ' + (h > 0 ? 'right' : 'left')); if (Math.abs(v) > 1e-9) p.push(Math.abs(v).toFixed(2) + '° ' + (v > 0 ? 'up' : 'down')); return p.join(', ') || 'none'; };
  const fmtDist = (d) => !(d > 0) || !isFinite(d) ? '∞ (goniometer)' : d >= 1000 ? (d / 1000).toPrecision(3).replace(/\.0+$/, '') + ' m screen' : d + ' mm screen';

  // ---------------------------------------------------------------- evaluation (cached per run, spec and distance)
  const evalKey = (m, tg) => JSON.stringify([m.items, m.kernel, m.aimTol, m.aimMode, m.aimLine, m.aimManual, m.aimScan, m.itemReaim, m.aimBox, m.aimMoveCost, m.traffic, m.conv, m.step, RF.Spec.measureAt({ modeD: m, target: tg })]);
  // (re)judge the current run; cheap to call often: rebuilds only when the run grew or the spec changed
  function update(ui, force) {
    const run = ui.run, sc = ui.store.scene, gb = run && sc.mode === 'D' && RF.GradedBeam ? RF.GradedBeam.current(ui) : null;
    if (gb) {                                          // a graded beam came with the link: show it, whatever this browser's own (coarser) trace says
      const s = ui.spec; if (s && s.graded === gb && s.ctx === run.ctx && s.done === run.ctx.done) return s;
      if (s && s.graded === gb) return (ui.spec = Object.assign({}, s, { ctx: run.ctx, next: run.ctx.next, done: run.ctx.done }));
      const ev = RF.GradedBeam.evaluate(gb, sc.modeD);
      return (ui.spec = { graded: gb, ctx: run.ctx, key: evalKey(sc.modeD, sc.target), next: run.ctx.next, done: run.ctx.done, full: true, t: performance.now(), G: gb.G, Gw: gb.W, Gf: gb.G, Gwf: gb.W, ev, evF: ev, map: null });
    }
    if (!run || sc.mode !== 'D' || !(run.ctx.ex || run.ctx.ff) || !(run.ctx.next > 0)) return ui.spec || null;
    const key = evalKey(sc.modeD, sc.target), now = performance.now(), c = run.ctx;
    const s = ui.spec && !ui.spec.graded ? ui.spec : null, live = !c.done;
    // a judgement made while the run was still tracing (aim held) is not final: when the run ends it is judged again, fully
    if (!force && s && s.ctx === c && s.key === key && ((s.next === c.next && (s.full || live)) || (live && now - s.t < 700))) return s;
    try {
      const G = RF.FarField.build(c, RF.Spec.gridOpts(sc));
      // while rays are still being traced, do NOT search for an aim at all (the cut-off scan + re-aim box cost seconds per judgement, FMVSS worst): judge at
      // the aim the scene had when the trace started (the last finished judgement of this spec; none yet: the design aim), the finished run is judged fully
      const fin = live && ui._specFinal && ui._specFinal.key === key ? ui._specFinal.frozen : null;
      const ev = RF.Spec.evaluate(G, sc.modeD, live ? { frozen: fin || { base: [0, 0], reaim: [0, 0], note: 'design aim (no finished judgement of this spec yet)' } } : undefined);
      if (!live && ev.aim) ui._specFinal = { key, frozen: { base: ev.aim.base.slice(), reaim: (ev.reaim || [0, 0]).slice(), note: ev.aim.note, cutV: ev.aim.cutV } };
      let Gw = null; try { const wo = RF.Spec.wideOpts(sc); if (c.ff && RF.FarField.streamOf(c, wo)) Gw = RF.FarField.build(c, wo); } catch (e) { /* the picture just stays narrow */ }
      // the far field (∞), judged at its own aim, that the Road / Drive / beam quality / goals read, whatever Measure at is (RF.Spec.roadSource); held at the
      // aim the last finished judgement of this spec found there while tracing, like the report's
      const finF = live && ui._specFinal && ui._specFinal.key === key ? ui._specFinal.frozenFar : null;
      const src = RF.Spec.roadSource(c, sc, ev, G, Gw, live ? (finF || { base: [0, 0], reaim: [0, 0], note: 'design aim (no finished judgement of this spec yet)' }) : undefined);
      if (!live && ui._specFinal && ui._specFinal.key === key && src.ev.aim) ui._specFinal.frozenFar = { base: src.ev.aim.base.slice(), reaim: (src.ev.reaim || [0, 0]).slice(), note: src.ev.aim.note, cutV: src.ev.aim.cutV };
      const Gf = src.G, Gwf = src.W, evF = src.ev;
      if (src.fallback && !live && ui._roadFallbackKey !== key) { ui._roadFallbackKey = key; ui.store.notice('This run has no far-field (∞) record, so Road, Drive, IIHS reach, beam quality and goals were read at Measure at instead: they can differ from a far-field read. Re-trace to read them at ∞.'); }
      ui.spec = { ctx: c, key, next: c.next, done: c.done, full: !live, t: now, G, Gw, Gf, Gwf, ev, evF, map: null };
    } catch (e) {
      ui.spec = { ctx: c, key, next: c.next, t: now, error: e.message };
      // the grid settings (window, bin, angles) changed since this run started: its streams don't cover them — re-trace once
      if (c.ff && !RF.FarField.streamOf(c, RF.Spec.gridOpts(sc)) && ui._specRetrace !== c) { ui._specRetrace = c; ui.requestRun(false); }
    }
    return ui.spec;
  }
  // the far-field grids a Spec run streams: the report's distance plus the comparison set (∞, 25 m, 10 m, the target)
  function streams(sc) {
    const ds = [RF.Spec.measureAt(sc), 0, 25000, 10000, sc.target.distance];
    // + the wide grid at the report's distance, and at ∞ when that differs: the Road / Drive / beam-quality / goals read the far field
    const wide = [RF.Spec.wideOpts(sc)]; if (RF.Spec.measureAt(sc) > 0) wide.push(RF.Spec.wideOpts(sc, 0));
    return ds.filter((d, i) => ds.indexOf(d) === i).map((d) => RF.Spec.gridOpts(sc, d)).concat(wide);
  }
  // the two grids a solver's traced preview candidate gets (js/preview-worker.js): the report's own fine and wide grids at Measure at, because the preview
  // only draws the Result's far-field picture (no judging, no road numbers: those read the ∞ grids of a real run, roadSource)
  const previewFF = (sc) => ({ fine: RF.Spec.gridOpts(sc), wide: RF.Spec.wideOpts(sc), k: Math.max(sc.modeD.kernel || 0.15, 0.15) });
  // a different measuring distance on the same run (no re-trace) — for the comparison table
  function evalAt(ui, distance) {
    const sc = ui.store.scene, G = RF.FarField.build(ui.run.ctx, RF.Spec.gridOpts(sc, distance));
    return RF.Spec.evaluate(G, sc.modeD);
  }

  // ---------------------------------------------------------------- sidebar
  function section(ui, sectionFn) {
    const m = () => md(ui);
    const presetSel = el('select', { 'aria-label': 'Spec preset' }, ...Object.entries(RF.Spec.PRESETS).map(([id, p]) => el('option', { value: id }, p.label)));
    const apply = P.confirmButton('Load preset', 'Replace every constraint?', () => { RF.Spec.applyPreset(m(), presetSel.value); changed(ui, true); });
    const fit = el('button', { type: 'button', title: 'Resize the target plane so the Editor and Result show the whole spec window at the current distance' }, 'Fit target to spec');
    fit.addEventListener('click', () => {
      const sc = ui.store.scene, before = sc.target.size, after = Math.round(RF.Spec.fitTargetSize(sc)), w = RF.Spec.windowOf(sc.modeD), ext = Math.max(...w.map(Math.abs));
      sc.target.size = after; ui._histHint = 'Fit target to spec'; ui.vLeft.fitted = ui.vHeat.fitted = false; ui.store.invalidate(['A', 'B']); ui.afterChange();
      // say what changed: the plane is what you paint on and see; the solver already works on its own plane (Solve at)
      ui.store.notice('Fit target to spec: the target plane went from ' + (before / 1000).toFixed(1) + ' m to ' + (after / 1000).toFixed(1) + ' m wide at ' + (sc.target.distance / 1000).toFixed(1) + ' m, so it shows ±' + ext + '° (the spec window). It sets what you can paint and see; the solver ' + ((sc.modeD.solveAt === undefined ? 25000 : sc.modeD.solveAt) > 0 ? 'already uses its own plane at Solve at, sized to the spec.' : 'aims at this plane (Solve at = 0).'));
    });
    const seed = P.confirmButton('Seed low-beam paint', 'Replace the painting?', () => { const sc = ui.store.scene; sc.modeA.paint = RF.Spec.seedPaint(sc); ui._histHint = 'Seed low-beam paint'; changed(ui, true); });
    // the painting from the road: each direction gets what it needs for 5 lx on the road out to 100 m right / 60 m left
    const roadSeed = P.confirmButton('Seed from road reach', 'Replace the painting with the road-reach goal?', () => {
      const sc = ui.store.scene, g = RF.Spec.roadGoalPaint(sc); if (!(g.cd > 0)) return;
      sc.modeA.paint = g.paint; sc.modeD.paintCd = g.cd; sc.modeD.usePaint = true; ui._histHint = 'Seed from road reach'; changed(ui, true);
    });
    roadSeed.title = 'Secondary goal = light the road: each direction asks for the intensity that puts 5 lx (IIHS, 25 cm up) where it lands, out to 100 m along the right edge and 60 m along the left road edge. Sets Paint level 1 to that intensity; the spec\u2019s floors and ceilings still win. Uses Spec → Road (height, lamps).';
    const row = (label, input, help) => el('div', {}, el('div', { class: 'row', title: help || '' }, el('label', {}, label), input));
    const sel = (opts, get, set, evalOnly) => { const s = el('select', {}, ...opts.map(([v, t]) => el('option', { value: v }, t))); s.dataset.spec = '1'; s._get = get; s.addEventListener('change', () => { set(s.value); changed(ui, !evalOnly); }); return s; };
    const num = (get, set, o, evalOnly) => { const i = el('input', Object.assign({ type: 'number', step: 'any' }, o || {})); i.dataset.spec = '1'; i._get = get; i.addEventListener('change', () => { const v = parseFloat(i.value); if (isFinite(v)) { set(v); changed(ui, !evalOnly); } writeBack(i); }); i.addEventListener('blur', () => writeBack(i)); return i; };
    const chk = (get, set) => { const i = el('input', { type: 'checkbox' }); i.dataset.spec = '1'; i._get = get; i._chk = true; i.addEventListener('change', () => { set(i.checked); changed(ui, true); }); return i; };
    const distSel = el('div', { class: 'seg spec-dist', role: 'radiogroup', 'aria-label': 'Measure at' });
    for (const [d, t] of [[0, '∞'], [25000, '25 m'], [10000, '10 m'], [-1, 'target']]) {
      const b = el('button', { type: 'button', 'data-dist': d, title: d === 0 ? 'Far field: intensity by direction, what a goniometer measures' : d < 0 ? 'A screen at the target plane’s distance' : 'A screen at ' + t + ' from the source, read as apparent intensity (illuminance × r² / cos θ)' }, t);
      b.addEventListener('click', () => { m().distance = d; changed(ui, false); });
      distSel.append(b);
    }
    const body = el('div', { id: 'spec-box' },
      el('div', { class: 'note' }, 'A beam spec in the regulations’ terms: test points and zones in degrees (H right, V up, from the source) with min / max intensity in cd, and a cut-off sharpness scan. Rebuild solves for the spec plus your painting; the report judges the traced far field.'),
      el('div', { class: 'btnrow' }, presetSel, apply),
      el('div', { id: 'spec-source', class: 'note' }),
      row('Traffic', sel([['RHT', 'Right-hand (mirror: none)'], ['LHT', 'Left-hand (mirror H)']], () => m().traffic, (v) => { m().traffic = v; })),
      row('Measure at', distSel, 'Where the report reads intensity. ∞ = far field (goniometer). A finite screen shows the near-field error: how a test at that distance would read this lamp. Only the spec table and its far-field map are judged (and aimed) at this distance; the Road, Drive, IIHS reach, beam quality and goals always read the far field (∞) at its own aim.'),
      sectionFn('Measurement', { open: false, key: 'D-meas' },
        row('Kernel ± (°)', num(() => m().kernel, (v) => { m().kernel = Math.max(0.05, Math.min(5, v)); }, { min: 0.05, max: 5, step: 0.05 }, true), 'Half-width of the square each point is read over. Smaller = sharper but noisier.'),
        row('Aim', sel([['design', 'As designed'], ['cutoff', 'By the cut-off (R112 Annex 9 §3.1)'], ['peak', 'Maximum on HV (§6.3.1)'], ['manual', 'Manual (set below)']], () => m().aimMode || 'design', (v) => { m().aimMode = v; }, true), 'How the lab aims the lamp before measuring. By the cut-off: the inflection of a vertical scan at 2.5° from V-V goes on 0.57° D. Manual: the beam is moved exactly as set below — no cut-off scan, no re-aim box (re-aim per point still applies).'),
        row('Manual aim R / up (°)', el('span', { class: 'numpair' },
          num(() => (m().aimManual || {}).h || 0, (v) => { m().aimManual = Object.assign({ h: 0, v: 0 }, m().aimManual, { h: Math.max(-5, Math.min(5, v)) }); }, { min: -5, max: 5, step: 0.05, 'aria-label': 'Manual aim, beam right' }, true),
          num(() => (m().aimManual || {}).v || 0, (v) => { m().aimManual = Object.assign({ h: 0, v: 0 }, m().aimManual, { v: Math.max(-5, Math.min(5, v)) }); }, { min: -5, max: 5, step: 0.05, 'aria-label': 'Manual aim, beam up' }, true)),
          'Used when Aim is Manual: how far the beam is moved before it is read, right and up in degrees (negative = left / down). Example: −0.25 up reads the beam a quarter degree lower.'),
        row('Aim line (° D)', num(() => -(m().aimLine === undefined ? -0.57 : m().aimLine), (v) => { m().aimLine = -Math.max(-2, Math.min(3, v)); }, { min: -2, max: 3, step: 0.01 }, true), 'Where the cut-off goes when aiming by it: R112 0.57° D (line B); FMVSS 108 VOL 0.4° D, VOR 0 (H-H).'),
        row('Aim scan ± (°)', num(() => m().aimScan || 3, (v) => { m().aimScan = Math.max(0.5, Math.min(6, v)); }, { min: 0.5, max: 6, step: 0.5 }, true), 'The cut-off is looked for this far around the aim line first (then anywhere): a stray streak far above the beam must not set the aim.'),
        row('Re-aim per point (°)', num(() => m().itemReaim || 0, (v) => { m().itemReaim = Math.max(0, Math.min(1, v)); }, { min: 0, max: 1, step: 0.05 }, true), 'Each test point / zone may be read this far off, whichever reads best. FMVSS 108 S14.2.5.5: ¼° in any direction at any test point. R112: 0 (it re-aims the whole lamp instead).'),
        row('Re-aim L / R (°)', el('span', { class: 'numpair' },
          num(() => (m().aimBox || {}).left || 0, (v) => { m().aimBox = Object.assign({ left: 0, right: 0, up: 0, down: 0 }, m().aimBox, { left: Math.max(0, Math.min(2, v)) }); }, { min: 0, max: 2, step: 0.05, 'aria-label': 'Re-aim left' }, true),
          num(() => (m().aimBox || {}).right || 0, (v) => { m().aimBox = Object.assign({ left: 0, right: 0, up: 0, down: 0 }, m().aimBox, { right: Math.max(0, Math.min(2, v)) }); }, { min: 0, max: 2, step: 0.05, 'aria-label': 'Re-aim right' }, true)),
          'After aiming, the lamp may be moved this far (beam axis, right-hand traffic; mirrored for left-hand) and the best result kept. R112 §6.2.2.3: 0.5° left, 0.75° right.'),
        row('Re-aim ± V (°)', num(() => (m().aimBox || {}).up || 0, (v) => { const x = Math.max(0, Math.min(2, v)); m().aimBox = Object.assign({ left: 0, right: 0, up: 0, down: 0 }, m().aimBox, { up: x, down: x }); }, { min: 0, max: 2, step: 0.05 }, true), 'R112 §6.2.2.3: 0.25° up or down.'),
        row('Re-aim cost (per °)', num(() => (m().aimMoveCost >= 0 ? m().aimMoveCost : 0.5), (v) => { m().aimMoveCost = Math.max(0, Math.min(20, v)); }, { min: 0, max: 20, step: 0.25 }, true), 'How much a re-aim must gain to be taken, in expected failing rows per degree moved (re-aim box and per-point re-aim). 0 = take whatever aim gives the slimmest margins; 0.5 = default (one sure fail can still be re-aimed away anywhere in the R112 box); higher = keep the design aim unless a move clearly fixes rows. ⚠ Above ~0.6 the verdict can be stricter than the regulation: it may report a fail the lab would have re-aimed away.'),
        row('Angles', sel([['A', 'A: V = elevation, H = azimuth'], ['B', 'B: H out of the vertical plane'], ['S', 'Flat screen: atan(x/D), atan(y/D)']], () => m().conv, (v) => { m().conv = v; }), 'Which (H, V) a direction gets. R112 (Annex 3, Figure A) uses A: a vertical polar axis, h = azimuth, v = latitude. B and the flat screen differ by < 0.05° inside ±10° H.'),
        row('Bin (°)', num(() => m().step, (v) => { m().step = Math.max(0.02, Math.min(1, v)); }, { min: 0.02, max: 1, step: 0.02 }, true), 'Far-field grid resolution.')),
      sectionFn('Road', { open: false, key: 'D-road', tag: 'IIHS-style view' }, ...roadRows(ui, row)),
      sectionFn('Ideal beam', { open: false, key: 'D-ideal', tag: 'goals, report only' }, ...idealRows(ui, row)),
      sectionFn('Paint as a secondary goal', { open: true, key: 'D-paint' },
        row('Solve at (m)', num(() => (m().solveAt === undefined ? 25000 : m().solveAt) / 1000, (v) => { m().solveAt = Math.max(0, Math.min(1000, v)) * 1000; }, { min: 0, max: 1000, step: 5 }), 'The paint solvers aim at a flat plane; Spec mode hands them one this far away, sized to the spec window, so near-field parallax doesn’t shift the beam (0.2° at 10 m for a facet 40 mm off-axis). 0 = your target plane.'),
        row('Use the painting', chk(() => m().usePaint !== false, (v) => { m().usePaint = v; }), 'Off: the solver sees only the spec (floors at minimums, holes at maximums).'),
        row('Paint level 1 = (cd)', num(() => m().paintCd, (v) => { m().paintCd = Math.max(0, v); }, { min: 0, step: 100 }), '0 = auto: the largest minimum in the spec.'),
        row('Paint weight', num(() => m().paintWeight, (v) => { m().paintWeight = Math.max(0, v); }, { min: 0, max: 10, step: 0.1 }), 'Scales the painting against the spec floor and ceiling in the solver’s target.'),
        el('div', { class: 'btnrow' }, seed, roadSeed, fit)),
      sectionFn('Constraints', { open: true, key: 'D-items' },
        el('div', { id: 'spec-table', class: 'spec-table' }),
        el('div', { class: 'btnrow' },
          el('button', { type: 'button', onclick: () => addItem(ui, { kind: 'point', name: 'P', h: 0, v: 0, min: 1000 }) }, '+ point'),
          el('button', { type: 'button', onclick: () => addItem(ui, { kind: 'zone', name: 'Zone', max: 1000, poly: [[-2, 1], [2, 1], [2, 2], [-2, 2]] }) }, '+ zone'),
          el('button', { type: 'button', onclick: () => addItem(ui, { kind: 'gradient', name: 'Cut-off', h: -2.5, v0: -1.5, v1: 0.5, dv: 0.1, min: 0.13 }) }, '+ cut-off scan'),
          el('button', { type: 'button', onclick: () => addItem(ui, { kind: 'imax', name: 'Max intensity', max: 100000 }) }, '+ intensity cap'))),
      el('div', { id: 'spec-report', class: 'spec-report' }));
    presetSel.value = m().preset in RF.Spec.PRESETS ? m().preset : 'blank';
    return body;
  }
  function addItem(ui, it) { const m = md(ui); m.items.push(Object.assign({ id: RF.Spec.newId(m.items), on: true, w: 1 }, it)); ui._histHint = 'Add ' + it.kind; changed(ui, true); }
  // solve: the working target changed (re-solve per the auto switches); otherwise only the judging did
  function changed(ui, solve) {
    if (solve) { ui.store.invalidate(['A']); ui.afterChange(); }
    else { ui.autosave(); update(ui, true); ui.redrawSpec(); if (ui.rerenderStats) ui.rerenderStats(); }
    render(ui);
  }

  // the constraint table: one row per item, editable in place
  function renderTable(ui) {
    const box = document.getElementById('spec-table'); if (!box) return;
    const m = md(ui), ev = ui.spec && ui.spec.ev, rowsOf = (id) => ev ? ev.rows.filter((r) => r.id === id) : [];
    box.innerHTML = '';
    const head = el('div', { class: 'st-row st-head' }, el('span', {}, ''), el('span', {}, 'name'), el('span', {}, 'H°'), el('span', {}, 'V°'), el('span', {}, 'min'), el('span', {}, 'max'), el('span', {}, ''));
    box.append(head);
    for (const it of m.items) {
      const rs = rowsOf(it.id), verdict = !rs.length ? '' : rs.some((r) => r.verdict === 'fail') ? 'fail' : rs.some((r) => r.verdict === 'unsure') ? 'unsure' : 'pass';
      const inp = (key, o) => {
        const i = el('input', Object.assign({ type: key === 'name' ? 'text' : 'number', step: 'any', value: it[key] === undefined || it[key] === null ? '' : it[key], 'aria-label': key + ' of ' + it.name }, o || {}));
        i.addEventListener('change', () => {
          if (key === 'name') it.name = i.value || it.name;
          else { const v = i.value === '' ? undefined : parseFloat(i.value); if (v === undefined || !isFinite(v)) delete it[key]; else it[key] = v; }
          ui._histHint = 'Edit ' + it.name; changed(ui, true);
        });
        return i;
      };
      const on = el('input', { type: 'checkbox', title: 'Include this constraint' }); on.checked = it.on !== false;
      on.addEventListener('change', () => { it.on = on.checked; changed(ui, true); });
      const del = el('button', { type: 'button', class: 'icon', title: 'Delete ' + it.name, 'aria-label': 'Delete ' + it.name }, '✕');
      del.addEventListener('click', () => { m.items = m.items.filter((x) => x !== it); ui._histHint = 'Delete ' + it.name; changed(ui, true); });
      let hCell, vCell;
      if (it.kind === 'point') { hCell = inp('h'); vCell = inp('v'); }
      else if (it.kind === 'sum') { hCell = el('span', { class: 'st-note', title: it.pts.map((p) => '(' + p.join(', ') + ')').join(' ') }, 'sum'); vCell = el('span', { class: 'st-note' }, it.pts.length + ' pts'); }
      else if (it.kind === 'linearity') { hCell = el('span', { class: 'st-note', title: 'Inflection points at H = ' + it.hs.join('°, ') + '°' }, it.hs.map(Math.abs).join('/')); vCell = el('span', { class: 'st-note' }, 'spread°'); }
      else if (it.kind === 'gradient') { hCell = inp('h'); vCell = el('span', { class: 'st-note', title: 'Scanned from V = ' + it.v0 + '° to ' + it.v1 + '° in ' + (it.dv || 0.1) + '° steps' }, it.v0 + '…' + it.v1); }
      else if (it.kind === 'zone') { hCell = el('span', { class: 'st-note', title: it.poly.map((p) => '(' + p.join(', ') + ')').join(' ') }, 'polygon'); vCell = el('span', { class: 'st-note' }, it.poly.length + ' pts'); }
      else { hCell = el('span', { class: 'st-note' }, 'whole'); vCell = el('span', { class: 'st-note' }, 'map'); }
      const r = el('div', { class: 'st-row' + (ui.specSel === it.id ? ' sel' : '') + (verdict ? ' v-' + verdict : ''), title: (it.note || '') + (it.kind === 'gradient' ? ' (min = log₁₀ step)' : '') },
        on, inp('name'), hCell, vCell,
        it.minRel ? el('span', { class: 'st-note', title: 'Relative: ' + it.minRel.factor + ' × ' + it.minRel.ref }, '≥' + it.minRel.factor + '×' + it.minRel.ref) : it.kind === 'linearity' ? el('span', {}) : inp('min', { min: 0, placeholder: '—' }),
        it.maxRel ? el('span', { class: 'st-note', title: 'Relative: ' + it.maxRel.factor + ' × the value measured at ' + it.maxRel.ref }, '≤' + it.maxRel.factor + '×' + it.maxRel.ref) : inp('max', { min: 0, placeholder: '—' }), del);
      if (it.ref) r.title = (r.title ? r.title + ' · ' : '') + it.ref;
      r.addEventListener('click', (e) => { if (e.target.closest('input,button')) return; ui.specSel = ui.specSel === it.id ? null : it.id; render(ui); ui.redrawSpec(); });
      box.append(r);
    }
    if (!m.items.length) box.append(el('div', { class: 'note' }, 'No constraints. Add some, or load a preset.'));
  }

  // the report under the table
  function renderReport(ui) {
    const box = document.getElementById('spec-report'); if (!box) return;
    box.innerHTML = '';
    const sc = ui.store.scene, m = sc.modeD, s = ui.spec;
    if (!(sc.source.power > 0)) { box.append(el('div', { class: 'reason' }, 'Set the source power (lm) to read intensities in cd.')); return; }
    const win = RF.Spec.windowOf(m), T = RF.Engine.targetFrame(sc.target), seen = Math.atan(T.half / sc.target.distance) * 180 / Math.PI;
    const ext = Math.max(Math.abs(win[0]), Math.abs(win[1]));
    if (seen < ext - 3) box.append(el('div', { class: 'reason' }, 'The target plane shows ±' + seen.toFixed(1) + '°, the spec spans ±' + ext + '° in H: ' + ((m.solveAt === undefined ? 25000 : m.solveAt) > 0 ? 'you can’t paint or see outside it (the solver uses its own plane at Solve at, sized to the spec, so it isn’t limited). “Fit target to spec” resizes yours.' : 'with Solve at = 0 the solver aims at this plane and can’t reach outside it. “Fit target to spec” resizes it.')));
    // the spec is absolute: the emitter's luminance and lumens matter here, unlike in Paint mode
    const src = sc.source, Lsrc = RF.SourcePresets ? RF.SourcePresets.luminanceOf(src) : null;
    if (!src.preset || src.preset === 'sketch') box.append(el('div', { class: 'note' }, 'Emitter: ' + (src.preset === 'sketch' ? 'the sketch LED' : 'custom') + (Lsrc ? ' (' + Math.round(Lsrc) + ' cd/mm²)' : '') + '. Spec mode reads absolute cd, so the emitter decides the numbers; the sketch LED is brighter per mm² than any real LED in the presets (Light source → Emitter).'));
    if (!s || !s.ev) { box.append(el('div', { class: 'note' }, s && s.error ? 'Report failed: ' + s.error : 'The report appears when the trace runs.')); return; }
    const ev = s.ev, pc = (x) => Math.round(100 * x) + '%';
    if (s.graded) box.append(gradedNote(ui, s.graded));
    const head = { pass: '✓ PASS', fail: '✗ FAIL', unsure: '? UNSURE', empty: '— no constraints' }[ev.verdict];
    box.append(el('div', { class: 'spec-verdict v-' + ev.verdict },
      el('b', {}, head), ' ', el('span', {}, ev.n.pass + ' pass · ' + ev.n.fail + ' fail · ' + ev.n.unsure + ' unsure'), ' ',
      el('span', { class: 'note', title: 'Soft score: each constraint scores 1 when met, falling linearly (in log) to 0 at a factor of 2 off; weighted mean.' }, 'score ' + pc(ev.score))));
    box.append(el('div', { class: 'note' }, 'Measured at ' + fmtDist(s.G.distance) + ' · kernel ±' + ev.kernel + '° · ' + (s.done || s.graded ? '' : 'partial: ') + s.G.coverage.toLocaleString() + ' rays' +
      ' · aimed: ' + ev.aim.note +
      (Math.hypot(ev.reaim[0], ev.reaim[1]) > 1e-9 ? ' · then re-aimed (beam) ' + fmtMove(ev.reaim, m.traffic) + ' (before: ' + ev.atAim.n.fail + ' fail)' : m.aimBox ? ((m.aimMode || 'design') === 'manual' ? ' · re-aim box not used (manual aim)' : s.full ? ' · no re-aim helps' : '') : '') +
      (m.verified === false ? ' · ⚠ preset values unverified' : '')));
    const tbl = el('div', { class: 'spec-rows' });
    for (const r of ev.rows) {
      const t = rowText(r), need = t.need, got = t.got, mk = t.mk, off = r.margin < 0 ? t.off : '';
      const line = el('div', { class: 'sr v-' + r.verdict + (ui.specSel === r.id ? ' sel' : ''), title: r.at ? 'read at H ' + r.at[0].toFixed(2) + '°, V ' + r.at[1].toFixed(2) + '°' : '' },
        el('span', { class: 'mk' }, mk), el('span', { class: 'nm' }, r.name), el('span', { class: 'need' }, need), el('span', { class: 'got' }, got), el('span', { class: 'off' }, off));
      line.addEventListener('click', () => { ui.specSel = ui.specSel === r.id ? null : r.id; render(ui); ui.redrawSpec(); });
      tbl.append(line);
    }
    box.append(tbl);
    if (ev.rows.some((r) => r.extreme > 0)) box.append(el('div', { class: 'note' }, 'Zones: the brightest (or dimmest) of many noisy spot readings strays by chance, so a zone fails only if it clears the limit by 2σ plus that expected stray (√(2 ln n) σ over n independent spots).'));
    if (ev.n.unsure) {
      const note = el('div', { class: 'note' }, 'Unsure = the shot noise (±2σ) straddles the limit. ≈ ×' + (ev.moreRays >= 100 ? '100+' : ev.moreRays.toFixed(1)) + ' the rays would settle ' + (ev.n.unsure > 1 ? 'them' : 'it') + ' (or widen the kernel). ');
      if (ui.canRefine && ui.canRefine()) note.append(refineButton(ui));
      box.append(note);
    }
    // brightness-theorem feasibility: no design can beat these, whatever the solver
    const fz = RF.Spec.feasibility(sc), bad = fz.filter((f) => !f.ok);
    if (fz.length) box.append(el('div', { class: bad.length ? 'reason' : 'note' }, bad.length ? 'Out of reach for ANY design in this envelope: ' + bad.map((f) => f.kind === 'flux' ? 'the min-zones need ≥ ' + Math.round(f.need) + ' lm (LED: ' + Math.round(f.ceiling) + ')' : f.name + ' needs ' + fmtCd(f.need) + ' cd, ceiling ' + fmtCd(f.ceiling)).join('; ') + '.'
      : 'Feasibility (brightness theorem): every minimum is under its ceiling — tightest ' + (() => { const pts = fz.filter((f) => f.kind !== 'flux').sort((a, b) => b.need / b.ceiling - a.need / a.ceiling)[0]; return pts ? pts.name + ' at ' + pc(pts.need / pts.ceiling) + ' of what the envelope could give' : 'n/a'; })() + '.'));
    // near field vs far field on this same run
    const cmp = el('button', { type: 'button', title: 'Judge this same trace at several measuring distances (no re-trace)' }, 'Compare distances');
    const out = el('div', { class: 'spec-cmp' });
    cmp.addEventListener('click', () => {
      out.innerHTML = '';
      const ds = [0, 25000, 10000, sc.target.distance].filter((d, i, a) => a.indexOf(d) === i);
      for (const d of ds) {
        const e = evalAt(ui, d), worst = e.rows.slice().sort((a, b) => a.margin - b.margin)[0];
        out.append(el('div', { class: 'sr v-' + e.verdict }, el('span', { class: 'mk' }, { pass: '✓', fail: '✗', unsure: '?', empty: '—' }[e.verdict]), el('span', { class: 'nm' }, fmtDist(d)),
          el('span', {}, e.n.pass + '/' + e.rows.length + ' · ' + pc(e.score)), el('span', { class: 'off' }, worst && worst.margin < 0 ? 'worst ' + worst.name : '')));
      }
    });
    if (ui.run && ui.run.ctx.done && !s.graded) box.append(el('div', { class: 'btnrow' }, cmp), out);   // it reads this browser's own trace
  }
  // one judged row in words — the report table and the hover card say the same thing
  function rowText(r) {
    const raw = r.unit === 'log' || r.unit === 'deg', f = (x) => (raw ? (+x).toFixed(2) + (r.unit === 'deg' ? '°' : '') : fmtCd(x));
    const need = (r.isMin ? '≥ ' : '≤ ') + (r.rel ? r.rel.factor + '×' + r.rel.ref + (isFinite(r.bound) ? ' (' + fmtCd(r.bound) + ')' : '') : f(r.bound));
    const got = isFinite(r.value) ? f(r.value) + ' ± ' + f(r.sd) : '—';
    const fac = isFinite(r.margin) ? Math.pow(10, Math.abs(r.margin)) : NaN;
    const off = !(r.margin < 0) ? (isFinite(fac) && r.verdict === 'pass' && r.value > 0 && r.unit !== 'deg' && r.unit !== 'log' ? (fac > 1000 ? '> ×1000' : '×' + fac.toFixed(2)) + ' headroom' : '') : r.unit === 'deg' ? (r.value - r.bound).toFixed(2) + '° over' : r.isMin && !(r.value > 0) ? 'no light read here' : '×' + fac.toFixed(2) + (r.isMin ? ' short' : ' over');
    const mk = { pass: '✓', fail: '✗', unsure: '?' }[r.verdict];
    return { need, got, off, mk };
  }
  // keep tracing the finished run to ×2 the rays (no restart)
  function refineButton(ui) {
    const N = ui.run ? ui.run.ctx.N : 0, b = el('button', { type: 'button', class: 'text', title: 'Keep tracing this run up to twice the rays. The new rays are GUIDED: emission directions whose light lands in the dim parts of the spec window (sign points, zone III, B50L) get more of them, each weighted so every intensity stays unbiased — ~3–50× the effective rays at the dim points for ~30 % fewer in the hot spot.' }, 'Refine → ' + RF.U.fmtInt(2 * N) + ' rays (guided)');
    b.addEventListener('click', () => ui.refine(2));
    return b;
  }
  const fmtRays = (n) => (n >= 1e6 ? +(n / 1e6).toPrecision(3) + 'M' : RF.U.fmtInt(n));
  // the banner over a graded beam's report: what it is, its grade, and the way back to a trace made here
  function gradedNote(ui, g) {
    const n = fmtRays(g.rays), b = el('button', { type: 'button', id: 'btn-retrace-graded', title: 'Put the graded beam away and trace this lamp here, up to the same ray count. Asks first.' }, 'Re-trace at ' + n);
    b.disabled = !(ui.canRefine && ui.canRefine());
    b.addEventListener('click', () => ui.retraceGraded());
    const s = g.grade, box = el('div', { class: 'graded-beam', id: 'graded-beam', role: 'note' }, el('b', {}, 'Graded beam, ' + n + ' rays'),
      el('div', { class: 'note' }, 'This beam and its rows came with the link: they were traced beforehand, not by this browser. Road distances are read from a compressed copy and can be a few percent off. Change the lamp and the app goes back to its own trace.'));
    if (s) box.append(el('div', { class: 'note' }, 'Official grade ' + s.score.toFixed(3) + ' · ' + s.pass + ' pass · ' + s.fail + ' fail · ' + s.unsure + ' unsure (regulation rows only)' + (s.held ? '. This is a held-out scene: it was graded at slightly shifted test points, so rows can differ from the ones below.' : '.')));
    box.append(el('div', { class: 'btnrow' }, b));
    return box;
  }
  function render(ui) {
    if (ui.store.scene.mode !== 'D') return;
    const m = md(ui);
    for (const i of document.querySelectorAll('#spec-box [data-spec]')) { if (document.activeElement === i) continue; const v = i._get(); if (i._chk) i.checked = !!v; else i.value = v === undefined ? '' : v; }
    const d = m.distance > 0 ? m.distance : m.distance < 0 ? -1 : 0;
    for (const b of document.querySelectorAll('#spec-box [data-dist]')) { const bd = +b.dataset.dist; b.classList.toggle('on', bd === d); }
    const src = document.getElementById('spec-source');
    if (src) src.textContent = (m.verified === false ? '⚠ ' : '') + (m.source || '');
    renderTable(ui); renderReport(ui);
  }

  // ---------------------------------------------------------------- drawing
  // items with their verdicts, at the positions the judge read them (shifted by any re-aim)
  function drawItems(ctx, ui, toScreen, scale, evArg) {
    const m = md(ui), ev = evArg !== undefined ? evArg : ui.spec && ui.spec.ev, sh = ev ? ev.shift : [0, 0];
    const items = RF.Spec.itemsOf(m);
    const verdictOf = (id) => { if (!ev) return null; const rs = ev.rows.filter((r) => r.id === id); return !rs.length ? null : rs.some((r) => r.verdict === 'fail') ? 'fail' : rs.some((r) => r.verdict === 'unsure') ? 'unsure' : 'pass'; };
    ctx.save(); ctx.font = '11px system-ui, sans-serif'; ctx.lineWidth = 1.5;
    // labels skip any spot an earlier label already took (points first, so test-point names win over zone names)
    const taken = [], label = (txt, x, y) => {
      const w = ctx.measureText(txt).width, r = [x - 1, y - 10, x + w + 1, y + 2];
      if (taken.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) return;
      taken.push(r); ctx.fillText(txt, x, y);
    };
    items.sort((a, b) => (a.kind === 'point' ? 0 : 1) - (b.kind === 'point' ? 0 : 1) || (ui.specSel === b.id) - (ui.specSel === a.id));
    for (const it of items) {
      const v = verdictOf(it.id), sel = ui.specSel === it.id;
      const col = sel ? COL.sel : v ? COL[v] : it.min > 0 ? COL.min : COL.max;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = sel ? 2.5 : 1.5;
      const S = (h, vv) => toScreen(h + sh[0], vv + sh[1]);
      if (it.kind === 'point') {
        const p = S(it.h, it.v); if (!p) continue;
        ctx.beginPath(); ctx.arc(p[0], p[1], 4, 0, 2 * Math.PI); it.min > 0 ? ctx.fill() : ctx.stroke();
        label(it.name, p[0] + 6, p[1] - 5);
      } else if (it.kind === 'zone') {
        const pts = it.poly.map(([h, vv]) => S(h, vv)); if (pts.some((p) => !p)) continue;
        ctx.setLineDash(it.max > 0 && !(it.min > 0) ? [5, 3] : []);
        ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
        const top = pts.reduce((a, p) => (p[1] < a[1] || (p[1] === a[1] && p[0] < a[0]) ? p : a), pts[0]);
        label(it.name, top[0] + 3, top[1] + 12);
      } else if (it.kind === 'sum') {
        it.pts.forEach(([h, vv], i) => { const p = S(h, vv); if (!p) return; ctx.strokeRect(p[0] - 3.5, p[1] - 3.5, 7, 7); if (i === 0) label(it.name, p[0] + 6, p[1] - 5); });
      } else if (it.kind === 'linearity') {
        for (const h of it.hs) { const a = S(h, it.v0), b = S(h, it.v1); if (!a || !b) continue; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.setLineDash([]); }
      } else if (it.kind === 'gradient') {
        const a = S(it.h, it.v0), b = S(it.h, it.v1); if (!a || !b) continue;
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        for (const p of [a, b]) { ctx.beginPath(); ctx.moveTo(p[0] - 4, p[1]); ctx.lineTo(p[0] + 4, p[1]); ctx.stroke(); }
        label(it.name, b[0] + 5, b[1] + 4);
      }
    }
    ctx.restore();
  }
  // Editor overlay: the spec projected onto the design plane, as seen from the source
  function editorOverlay(ui) {
    const sc = ui.store.scene, T = RF.Engine.targetFrame(sc.target);
    return (ctx, view) => {
      drawItems(ctx, ui, (h, v) => { const uv = RF.Spec.planeUV(sc, h, v); if (!uv) return null; const c = RF.Render2D.uvToCell(T, uv[0], uv[1]); return view.toScreen(c[0], c[1]); });
    };
  }
  // log-scale intensity image of a far-field grid (3 decades under the robust peak)
  // the picture is smoothed over at least ±0.15° (a regulation photocell, ±0.075°, leaves single rays as speckle); the
  // judge and the tap readout use the real kernel
  const dispK = (ui) => Math.max(md(ui).kernel || 0.15, 0.15);
  // far-field view options (per viewer, remembered): colour scale, isocandela contours, spec overlay, aim marker
  const FF_DEF = { scale: 'log', contours: true, overlay: true, aim: true, road: false, heat: 'beam' };
  function ffOpts(ui) {
    if (!ui.ffOpts) { let o = {}; try { o = JSON.parse(localStorage.getItem('flux/ffView') || '{}'); } catch (e) { /* ignore */ } ui.ffOpts = Object.assign({}, FF_DEF, o); }
    return ui.ffOpts;
  }
  function setFF(ui, k, v) {
    ffOpts(ui)[k] = v;
    try { localStorage.setItem('flux/ffView', JSON.stringify(ui.ffOpts)); } catch (e) { /* ignore */ }
    ui.redrawSpec();
  }
  // intensity image of a far-field grid: log = 3 decades under the robust peak, lin = 0 … robust peak
  function ffImage(ui, s) {
    const k = dispK(ui), scale = ffOpts(ui).scale;
    if (s.img && s.imgK === k && s.imgScale === scale) return s.img;
    const G = s.G;
    if (!s.preview && (!s.M || s.imgK !== k)) {
      s.M = RF.FarField.map(G, k); s.cont = null;
      const cd = s.M.cd, lit = []; for (let q = 0; q < cd.length; q++) if (cd[q] > 0) lit.push(cd[q]); lit.sort((a, b) => a - b);
      s.top = lit.length ? lit[Math.min(lit.length - 1, Math.floor(0.999 * lit.length))] : 1; s.lo = s.top / 1000;
    }
    const cd = s.M.cd, top = s.top, lo = s.lo, log = scale !== 'lin';
    const cv = s.img || document.createElement('canvas'); cv.width = G.nh; cv.height = G.nv;
    const g = cv.getContext('2d'), im = g.createImageData(G.nh, G.nv), LUT = RF.Render.LUT;
    for (let j = 0; j < G.nv; j++) for (let i = 0; i < G.nh; i++) {
      const x = cd[j * G.nh + i], o = 4 * ((G.nv - 1 - j) * G.nh + i);
      const t = log ? (x > lo ? Math.min(255, Math.round(255 * Math.log10(x / lo) / 3)) : 0) : Math.max(0, Math.min(255, Math.round(255 * x / top)));
      im.data[o] = LUT[3 * t]; im.data[o + 1] = LUT[3 * t + 1]; im.data[o + 2] = LUT[3 * t + 2]; im.data[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    s.img = cv; s.imgK = k; s.imgScale = scale;
    return cv;
  }
  // the wide context grid, coloured on the fine grid's scale (call after ffImage)
  function ffImageWide(ui, s) {
    if (!s.Gw) return null;
    const k = dispK(ui), scale = ffOpts(ui).scale;
    if (s.imgW && s.imgWK === k && s.imgWScale === scale && s.imgWTop === s.top) return s.imgW;
    const G = s.Gw, cd = s.MW ? s.MW.cd : RF.FarField.map(G, k).cd, top = s.top, lo = s.lo, log = scale !== 'lin';
    const cv = s.imgW || document.createElement('canvas'); cv.width = G.nh; cv.height = G.nv;
    const g = cv.getContext('2d'), im = g.createImageData(G.nh, G.nv), LUT = RF.Render.LUT;
    for (let j = 0; j < G.nv; j++) for (let i = 0; i < G.nh; i++) {
      const x = cd[j * G.nh + i], o = 4 * ((G.nv - 1 - j) * G.nh + i);
      const t = log ? (x > lo ? Math.min(255, Math.round(255 * Math.log10(x / lo) / 3)) : 0) : Math.max(0, Math.min(255, Math.round(255 * x / top)));
      im.data[o] = LUT[3 * t]; im.data[o + 1] = LUT[3 * t + 1]; im.data[o + 2] = LUT[3 * t + 2]; im.data[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    s.imgW = cv; s.imgWK = k; s.imgWScale = scale; s.imgWTop = top;
    return cv;
  }
  // isocandela levels: the 1–3 half-decade series from top/30 to the peak (≤ 6 lines). Dimmer levels sit in shot noise
  // even at ~2M rays and draw speckle loops, so they're left to the colour scale.
  function contourLevels(lo, top) {
    const out = [], floor = Math.max(lo * 2, top / 30);
    for (let e = Math.floor(Math.log10(floor)); e <= Math.ceil(Math.log10(top)); e++) for (const m of [1, 3]) { const L = m * 10 ** e; if (L >= floor && L < top * 0.95) out.push(L); }
    return out.slice(-6);
  }
  // marching squares on the smoothed map (corners = bin centres) → per level, segments as [h0, v0, h1, v1, …] in degrees
  function contours(s) {
    if (s.cont) return s.cont;
    const G = s.G, cd = s.M.cd, nh = G.nh, nv = G.nv, st = G.step, H = (i) => G.h0 + (i + 0.5) * st, V = (j) => G.v0 + (j + 0.5) * st;
    s.cont = contourLevels(s.lo, s.top).map((L) => {
      const seg = [], f = (a, b) => (L - a) / (b - a);
      for (let j = 0; j + 1 < nv; j++) for (let i = 0; i + 1 < nh; i++) {
        const a = cd[j * nh + i], b = cd[j * nh + i + 1], c = cd[(j + 1) * nh + i + 1], d = cd[(j + 1) * nh + i];
        const idx = (a > L ? 1 : 0) | (b > L ? 2 : 0) | (c > L ? 4 : 0) | (d > L ? 8 : 0);
        if (idx === 0 || idx === 15) continue;
        // edge crossings: bottom (a–b), right (b–c), top (d–c), left (a–d)
        const E = [
          (a > L) !== (b > L) ? [H(i) + f(a, b) * st, V(j)] : null,
          (b > L) !== (c > L) ? [H(i + 1), V(j) + f(b, c) * st] : null,
          (d > L) !== (c > L) ? [H(i) + f(d, c) * st, V(j + 1)] : null,
          (a > L) !== (d > L) ? [H(i), V(j) + f(a, d) * st] : null,
        ].filter(Boolean);
        // 2 crossings: one segment; 4 (saddle): pair them by the cell's mean
        if (E.length === 2) seg.push(E[0][0], E[0][1], E[1][0], E[1][1]);
        else if (E.length === 4) { const hi = (a + b + c + d) / 4 > L; const [p0, p1, p2, p3] = E; if (hi === (a > L)) seg.push(p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]); else seg.push(p0[0], p0[1], p3[0], p3[1], p1[0], p1[1], p2[0], p2[1]); }
      }
      return { L, seg };
    });
    return s.cont;
  }
  // the Result pane in Spec mode, "Far field" view: content = degrees (H right, V up)
  function drawFarField(ui, cv, view, sArg) {
    const s = sArg || ui.spec; ui.ffShown = s; const box = RF.Render.fitCanvas(cv), ctx = cv.getContext('2d');
    const win = s && s.G ? [s.G.h0, s.G.v0, s.G.h1, s.G.v1] : (() => { const w = RF.Spec.windowOf(md(ui)); return [w[0], w[2], w[1], w[3]]; })();
    // the far field is in degrees, not the paint grid: no size pairing with the Editor (that cap shrank it to the
    // smaller pane). Default fit = the spec window; zoom out to see the wide context grid around it.
    const cap = view.cap; view.cap = 0;
    if (!(box.w > 0 && box.h > 0)) { /* collapsed pane (0×0): keep the last good view, as prepare2d does */ }
    else if (!view.fitted || view.bounds.join() !== win.join()) view.fit(win, box.w, box.h);
    else if (view.w !== box.w || view.h !== box.h) { if (view.zoomed) view.refitKeep(win, box.w, box.h); else view.fit(win, box.w, box.h); }
    view.cap = cap; view.capAt = cap;
    ctx.setTransform(box.dpr, 0, 0, box.dpr, 0, 0); ctx.clearRect(0, 0, box.w, box.h);
    const a = view.toScreen(win[0], win[3]), b = view.toScreen(win[2], win[1]);
    const Gw = s && s.G && s.Gw, ext = Gw ? [Gw.h0, Gw.v0, Gw.h1, Gw.v1] : win;            // what is drawn (wide when there is a context grid)
    const A = view.toScreen(ext[0], ext[3]), B = view.toScreen(ext[2], ext[1]);
    ctx.fillStyle = '#0c0d10'; ctx.fillRect(A[0], A[1], B[0] - A[0], B[1] - A[1]);
    if (s && s.G) {
      ctx.imageSmoothingEnabled = false;
      const fine = ffImage(ui, s), heat = ffOpts(ui).heat;
      if (heat === 'limits' || heat === 'margin') ctx.drawImage(heatImage(ui, s, heat), a[0], a[1], b[0] - a[0], b[1] - a[1]);   // the regulation over the spec window
      else { const wide = ffImageWide(ui, s); if (wide) ctx.drawImage(wide, A[0], A[1], B[0] - A[0], B[1] - A[1]); ctx.drawImage(fine, a[0], a[1], b[0] - a[0], b[1] - a[1]); }
    }
    // degree grid: H / V axes and 5° ticks (10° when zoomed far out), labels pinned to the visible edge
    const stepDeg = view.s * 5 < 22 ? 10 : 5, L = Math.max(A[0], 0), Bo = Math.min(B[1], box.h);
    ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1; ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = '10px system-ui, sans-serif';
    for (let h = Math.ceil(ext[0] / stepDeg) * stepDeg; h <= ext[2]; h += stepDeg) { const p = view.toScreen(h, 0); ctx.beginPath(); ctx.moveTo(p[0], A[1]); ctx.lineTo(p[0], B[1]); ctx.stroke(); ctx.fillText((h > 0 ? h + 'R' : h < 0 ? -h + 'L' : '0'), p[0] + 2, Bo - 3); }
    for (let v = Math.ceil(ext[1] / stepDeg) * stepDeg; v <= ext[3]; v += stepDeg) { const p = view.toScreen(0, v); ctx.beginPath(); ctx.moveTo(A[0], p[1]); ctx.lineTo(B[0], p[1]); ctx.stroke(); ctx.fillText((v > 0 ? v + 'U' : v < 0 ? -v + 'D' : 'H'), L + 3, p[1] - 2); }
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; const o = view.toScreen(0, 0); ctx.beginPath(); ctx.moveTo(o[0], A[1]); ctx.lineTo(o[0], B[1]); ctx.moveTo(A[0], o[1]); ctx.lineTo(B[0], o[1]); ctx.stroke();
    ctx.strokeStyle = 'rgba(143,184,255,0.35)'; ctx.strokeRect(a[0] + 0.5, a[1] + 0.5, b[0] - a[0] - 1, b[1] - a[1] - 1);
    const fo = ffOpts(ui), ev = s && s.ev;
    if (fo.contours && fo.heat === 'beam' && s && s.G && s.M && !s.preview && s.done) drawContours(ctx, s, view, a, b);   // a finished trace only: partial runs and 200k previews draw noise loops
    if (fo.road && s && !s.preview) drawRoadOverlay(ctx, ui, view, a, b);
    if (fo.aim && ev) drawAim(ctx, ui, ev, view, a, b);
    if (fo.overlay) drawItems(ctx, ui, (h, v) => view.toScreen(h, v), undefined, s && s.preview ? null : undefined);
    ffTools(ui, cv);
    document.getElementById('right-caption').textContent = 'Far field · ' + (s && s.G ? fmtDist(s.G.distance) : '') + ' · ' + (fo.scale === 'lin' ? 'linear' : 'log') + ' scale';
    // colour bar with ticks at real cd values (heat modes: their own legend)
    const cb = document.getElementById('colorbar'); cb.innerHTML = '';
    if (s && s.top && (fo.heat === 'limits' || fo.heat === 'margin')) {
      const grad = fo.heat === 'margin' ? 'linear-gradient(90deg, rgb(255,154,61), rgb(70,70,70) 50%, rgb(90,167,255))' : 'linear-gradient(90deg, rgb(27,50,77), rgb(90,167,255) 45%, rgb(77,46,18) 55%, rgb(255,154,61))';
      cb.append(el('i', { style: 'background:' + grad }), fo.heat === 'margin'
        ? el('div', { class: 'cb-labels', title: 'Each bin’s light against the limit that covers it (log ratio). Grey picture: no limit there. Per bin, not the verdict: zones are judged on their extreme spot with noise allowances (hover a zone for its verdict).' }, el('span', {}, '×2 short / over'), el('span', {}, 'at the limit'), el('span', {}, '×2 headroom'))
        : el('div', { class: 'cb-labels', title: 'Blue: a floor (minimum) applies, brighter = higher. Orange: a ceiling (maximum), brighter = looser. Stripes: both. Points are drawn ±' + Math.max(0.25, 2 * (md(ui).kernel || 0.15)).toFixed(2) + '° wide so they show.' }, el('span', {}, 'floors (min)'), el('span', {}, 'stripes = both'), el('span', {}, 'ceilings (max)')));
    } else if (s && s.top) {
      const log = fo.scale !== 'lin', lo = log ? s.lo : 0, top = s.top;
      const pos = (x) => 100 * (log ? Math.log10(x / lo) / 3 : x / top);
      const ticks = [];
      if (log) { for (let e = Math.ceil(Math.log10(lo)); 10 ** e < top; e++) ticks.push(10 ** e); }
      else { const raw = top / 4, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((m) => m * p).find((x) => x >= raw); for (let x = step; x < top; x += step) ticks.push(x); }
      const inner = ticks.filter((x) => pos(x) > 14 && pos(x) < 80);   // clear of the end labels (the right one is wider)
      const bar = el('i', { style: 'background:' + RF.Render2D.colorbarCSS() });
      for (const x of ticks) bar.append(el('b', { style: 'left:' + pos(x).toFixed(1) + '%' }));
      const labels = el('div', { class: 'cb-labels ticks', title: (log ? 'Log scale, 3 decades under the robust peak. ' : 'Linear scale, 0 to the robust peak (99.9th percentile). ') + (s.G && isFinite(s.G.distance) ? 'Apparent intensity on a screen at ' + fmtDist(s.G.distance) : 'Far field: intensity by direction') + '. Picture smoothed over ±' + dispK(ui) + '°; the report reads ±' + md(ui).kernel + '°.' },
        el('span', { class: 'end-l' }, fmtCd(lo) + ' cd'));
      for (const x of inner) labels.append(el('span', { style: 'left:' + pos(x).toFixed(1) + '%' }, fmtCd(x)));
      labels.append(el('span', { class: 'end-r' }, fmtCd(top) + ' cd'));
      cb.append(bar, labels);
    }
  }
  function drawFarFieldPreview(ui, cv, view, t) {
    if (!t._s) {
      const f = t.ff[0], wd = t.ff[1], cd = f.cd, lit = [];
      for (let q = 0; q < cd.length; q++) if (cd[q] > 0) lit.push(cd[q]); lit.sort((a, b) => a - b);
      const top = lit.length ? lit[Math.min(lit.length - 1, Math.floor(0.999 * lit.length))] : 1;
      const G = (g) => ({ nh: g.nh, nv: g.nv, h0: g.h0, v0: g.v0, h1: g.h1, v1: g.v1, step: g.step, distance: g.distance });
      t._s = { preview: true, G: G(f), Gw: wd ? G(wd) : null, M: { cd }, MW: wd ? { cd: wd.cd } : null, top, lo: top / 1000, imgK: dispK(ui), ev: null };
    }
    drawFarField(ui, cv, view, t._s);
  }
  // isocandela lines (unshifted: they belong to the beam, like the picture)
  function drawContours(ctx, s, view, a, b) {
    ctx.save(); ctx.beginPath(); ctx.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.clip();
    ctx.lineWidth = 1; ctx.font = '10px system-ui, sans-serif';
    for (const { L, seg } of contours(s)) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath();
      let lab = null;
      for (let q = 0; q < seg.length; q += 4) {
        const p = view.toScreen(seg[q], seg[q + 1]), r = view.toScreen(seg[q + 2], seg[q + 3]);
        ctx.moveTo(p[0], p[1]); ctx.lineTo(r[0], r[1]);
        if (!lab || p[1] < lab[1]) lab = p;                              // label at the line's top
      }
      ctx.stroke();
      if (lab) { const t = fmtCd(L); ctx.fillStyle = 'rgba(12,13,16,0.75)'; ctx.fillRect(lab[0] - 1, lab[1] - 10, ctx.measureText(t).width + 2, 11); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillText(t, lab[0], lab[1] - 1); }
    }
    ctx.restore();
  }
  // where the judge aimed: the spec's H-V on the beam (the overlay sits on it) and the line the cut-off was put on
  function drawAim(ctx, ui, ev, view, a, b) {
    const m = md(ui), sh = ev.shift || [0, 0], c = view.toScreen(sh[0], sh[1]);
    ctx.save(); ctx.beginPath(); ctx.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1; ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(a[0], c[1]); ctx.lineTo(b[0], c[1]); ctx.moveTo(c[0], a[1]); ctx.lineTo(c[0], b[1]); ctx.stroke();
    if ((m.aimMode || 'design') === 'cutoff') {
      const line = m.aimLine === undefined ? -0.57 : m.aimLine, y = view.toScreen(0, line + sh[1])[1];
      ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(a[0], y); ctx.lineTo(b[0], y); ctx.stroke();
    }
    ctx.setLineDash([]); ctx.beginPath(); ctx.arc(c[0], c[1], 5, 0, 2 * Math.PI); ctx.stroke();
    ctx.font = '10px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.9)';
    // summary in the plot's top-right corner (away from the beam): how far the judge moved the beam
    const mv = fmtMove(sh, m.traffic).replace(/ right/g, ' R').replace(/ left/g, ' L').replace(/ up/g, ' U').replace(/ down/g, ' D');
    const t = 'aim: beam ' + (mv === 'none' ? 'as designed' : mv) + ((m.aimMode || 'design') === 'cutoff' ? ' · cut-off on ' + RF.Spec.fmtVert(m.aimLine === undefined ? -0.57 : m.aimLine) : '');
    const w = ctx.measureText(t).width, x = Math.max(a[0] + 3, b[0] - w - 5), y = a[1] + 13;
    ctx.fillStyle = 'rgba(12,13,16,0.75)'; ctx.fillRect(x - 2, y - 10, w + 4, 13); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillText(t, x, y);
    ctx.restore();
  }
  // the far-field view's toggles, floating in the canvas corner (no layout change)
  function ffTools(ui, cv) {
    const wrap = cv.parentElement; let bar = wrap.querySelector('.ff-tools');
    if (!bar) {
      bar = el('div', { class: 'ff-tools' });
      const mk = (k, label, title, val) => {
        const b = el('button', { type: 'button', class: 'toggle', 'data-ff': k, title }, label);
        b.addEventListener('click', () => { const o = ffOpts(ui); setFF(ui, k, k === 'scale' ? (o.scale === 'lin' ? 'log' : 'lin') : !o[k]); });
        return b;
      };
      const hb = el('button', { type: 'button', class: 'toggle', 'data-ff': 'heat', title: 'What the picture shows: the beam, the regulation’s limits (floors blue, ceilings orange), or the margin (the beam against its local limit: blue headroom, orange short / over)' }, 'beam');
      hb.addEventListener('click', () => { const o = ffOpts(ui), nx = { beam: 'limits', limits: 'margin', margin: 'beam' }; setFF(ui, 'heat', nx[o.heat] || 'beam'); });
      bar.append(hb);
      bar.append(mk('scale', 'log', 'Colour scale: log (3 decades) or linear (like Hits / Grid)'), mk('contours', 'isocd', 'Isocandela lines at 1–3 steps per decade, labelled in cd'),
        mk('overlay', 'spec', 'The spec’s points and zones with their verdicts'), mk('aim', 'aim', 'Where the judge aimed: the spec’s H-V on the beam (dashed cross) and the line the cut-off was put on (dotted)'),
        mk('road', 'road', 'The road’s lane lines and the horizon as the right-hand lamp sees them on the car (Spec → Road sets lanes, height, aim)'));
      wrap.append(bar);
    }
    const o = ffOpts(ui);
    for (const b of bar.querySelectorAll('[data-ff]')) {
      const k = b.dataset.ff;
      if (k === 'scale') { b.textContent = o.scale === 'lin' ? 'lin' : 'log'; b.setAttribute('aria-pressed', 'true'); }
      else if (k === 'heat') { b.textContent = o.heat || 'beam'; b.setAttribute('aria-pressed', String((o.heat || 'beam') !== 'beam')); }
      else b.setAttribute('aria-pressed', String(!!o[k]));
    }
  }
  // ---------------------------------------------------------------- regulation heat map (Far field → beam / limits / margin)
  // floor / ceiling per fine-grid bin, in the beam's frame (the judge's aim shift applied, like the overlay); cached
  function limitsGrid(ui, s) {
    const m0 = md(ui), sh = s.ev ? s.ev.shift : [0, 0], key = JSON.stringify([m0.items, m0.preset, sh, m0.kernel, s.G.nh, s.G.nv, s.G.h0, s.G.v0]);
    if (s.lim && s.limKey === key) return s.lim;
    const G = s.G, items = RF.Spec.itemsOf(m0), rad = Math.max(0.25, 2 * (m0.kernel || 0.15)), n = G.nh * G.nv, lo = new Float32Array(n), hi = new Float32Array(n);
    for (let j = 0; j < G.nv; j++) for (let i = 0; i < G.nh; i++) {
      const L = RF.Spec.limitsAt(items, G.h0 + (i + 0.5) * G.step - sh[0], G.v0 + (j + 0.5) * G.step - sh[1], rad);
      lo[j * G.nh + i] = L.lo; hi[j * G.nh + i] = isFinite(L.hi) ? L.hi : 0;
    }
    s.lim = { lo, hi }; s.limKey = key; s.heatImg = null;
    return s.lim;
  }
  const BLUE = [90, 167, 255], ORANGE = [255, 154, 61];
  // limits: blue = a floor (darker = lower), orange = a ceiling (darker = stricter), stripes = both.
  // margin: the beam against its local limit (log ratio; ×2 = full colour): blue = headroom, orange = short / over; the
  // unconstrained beam stays as a grey picture for context. Per bin, not the judge (zones judge their extreme spot).
  function heatImage(ui, s, mode) {
    const lim = limitsGrid(ui, s), key = mode + '|' + s.limKey + '|' + (s.imgK || '') + '|' + (s.next || 0);
    if (s.heatImg && s.heatKey === key) return s.heatImg;
    const G = s.G, cd = s.M.cd, top = s.top || 1, cv = document.createElement('canvas'); cv.width = G.nh; cv.height = G.nv;
    const g = cv.getContext('2d'), im = g.createImageData(G.nh, G.nv);
    const shade = (x) => Math.max(0.3, Math.min(1, 0.3 + 0.7 * Math.log10(Math.max(10, x) / 10) / 4));   // 10 cd … 100k cd
    for (let j = 0; j < G.nv; j++) for (let i = 0; i < G.nh; i++) {
      const k = j * G.nh + i, lo = lim.lo[k], hi = lim.hi[k], o = 4 * ((G.nv - 1 - j) * G.nh + i);
      let r = 12, gg = 13, b = 16;
      if (mode === 'limits') {
        const pick = lo > 0 && hi > 0 ? (((i + j) >> 1) & 1 ? 'lo' : 'hi') : lo > 0 ? 'lo' : hi > 0 ? 'hi' : null;
        if (pick) { const c = pick === 'lo' ? BLUE : ORANGE, t = shade(pick === 'lo' ? lo : hi); r = c[0] * t; gg = c[1] * t; b = c[2] * t; }
      } else {
        const x = cd[k], mF = lo > 0 ? Math.log10(Math.max(x, 1e-9) / lo) : Infinity, mC = hi > 0 ? Math.log10(hi / Math.max(x, 1e-9)) : Infinity, m = Math.min(mF, mC);
        if (isFinite(m)) { const a = Math.min(1, Math.abs(m) / Math.log10(2)), c = m >= 0 ? BLUE : ORANGE, base = 70; r = base + (c[0] - base) * a; gg = base + (c[1] - base) * a; b = base + (c[2] - base) * a; }
        else { const t = x > 0 ? Math.min(1, Math.log10(Math.max(1, x * 1000 / top)) / 3) : 0; r = gg = b = 16 + 90 * t; }
      }
      im.data[o] = r; im.data[o + 1] = gg; im.data[o + 2] = b; im.data[o + 3] = 255;
    }
    g.putImageData(im, 0, 0); s.heatImg = cv; s.heatKey = key;
    return cv;
  }
  // ---------------------------------------------------------------- road (Road view, far-field road overlay, IIHS reach)
  const roadOf = (ui) => {
    const m0 = md(ui); if (!m0.road) m0.road = RF.Road.defaults();
    // scenes saved before regulation defaults hold the old generic 0.65 m: that was a default, not a choice
    if (!m0.road.v) { m0.road.v = 2; if (m0.road.mountH === 0.65) m0.road.mountH = null; }
    return m0.road;
  };
  // road settings only redraw: no new trace, no re-judging
  // Road view / Drive view rows only change the picture: setRV / setDV already redrew once, so just echo the stored (clamped) value
  function viewChanged(ui) { render(ui); }
  function roadChanged(ui) { ui.autosave(); if (ui.spec) ui.spec.road = null; ui.redrawSpec(); if (ui.rerenderStats) ui.rerenderStats(); render(ui); }
  function roadRows(ui, row) {
    const r = () => roadOf(ui);
    const rsel = (opts, get, set, view) => { const x = el('select', {}, ...opts.map(([v, t]) => el('option', { value: v }, t))); x.dataset.spec = '1'; x._get = get; x.addEventListener('change', () => { set(x.value); (view ? viewChanged : roadChanged)(ui); }); return x; };
    const rnum = (get, set, o, view) => { const x = el('input', Object.assign({ type: 'number', step: 'any' }, o)); x.dataset.spec = '1'; x._get = get; x.addEventListener('change', () => { const v = +x.value; if (isFinite(v)) set(v); (view ? viewChanged : roadChanged)(ui); writeBack(x); }); x.addEventListener('blur', () => writeBack(x)); return x; };
    const rchk = (get, set) => { const x = el('input', { type: 'checkbox' }); x.dataset.spec = '1'; x._get = get; x._chk = true; x.addEventListener('change', () => { set(x.checked); roadChanged(ui); }); return x; };
    return [
      el('div', { class: 'note' }, 'A straight two-lane road lit by this beam: Result → Road (bird’s-eye), Far field → road, and the 5 lx reach in the footer. The reach follows IIHS (5 lx, 25 cm up, at the IIHS points, the edges of IIHS\u2019s own 6.6 m road (two 3.3 m lanes): 1.65 m right and 4.95 m left of the car); the lanes drawn follow the width below, so the blue IIHS markers need not sit on the drawn edges. Right-hand traffic (mirrored for left-hand).'),
      row('Lane width', rsel([['auto', 'By preset (ECE → R112 reference, FMVSS → US)'], ['r112', 'R112 reference: right edge 1.5 m from the lamp'], ['us', 'US 3.6 m (12 ft)'], ['eu', 'EU 3.5 m'], ['iihs', 'IIHS 3.3 m']], () => r().lane, (v) => { r().lane = v; }),
        'R112’s 75R and 50R test points sit 1.5 m right of the lamp axis, so on the reference road its right edge passes through them (Road view and the far-field overlay). The Drive view keeps a real lane (ECE 3.5 m, FMVSS 3.6 m) unless you pick the reference lane here. FMVSS points are plain angles, so it keeps the US 3.6 m.'),
      row('Mounting height (m)', rnum(() => r().mountH > 0 ? r().mountH : RF.Road.mountDefault(md(ui).preset), (v) => { r().mountH = v > 0 ? Math.max(0.2, Math.min(2, v)) : null; }, { min: 0.2, max: 2, step: 0.05 }), 'Height of the lamp above the road. A regulation spec sets its own until you type one: ECE R112 0.75 m (its V angles are 1 % / 1.5 % / 3 % of 75 / 50 / 25 m at that height), otherwise 0.65 m. R48 §6.2.6.1.2 sets the dipped-beam aim by it: under 0.8 m, −1.0 to −1.5 %; over 1.0 m, −1.5 to −2.0 %.'),
      row('Lamp spacing (m)', rnum(() => r().spacing, (v) => { r().spacing = Math.max(0, Math.min(2.5, v)); }, { min: 0, max: 2.5, step: 0.05 }), 'Between the two lamps’ centres. Both lamps are this same design (a real pair has the same beam, not mirror images), so two lamps cost no extra rays.'),
      row('Two lamps', rchk(() => r().two !== false, (v) => { r().two = v; }), 'Off: only the right-hand lamp.'),
      row('Road view: scale top (lx)', rnum(() => rvOpts(ui).max || '', (v) => { setRV(ui, 'max', v > 0 ? v : 0); }, { min: 0, step: 'any', placeholder: 'auto' }, true), 'Top of the Road view’s colour scale. Empty = automatic: 30 lx on the log scale, the 99.5th percentile of the picture on the linear one.'),
      row('Road view: extra outline (lx)', rnum(() => rvOpts(ui).extra || '', (v) => { setRV(ui, 'extra', v > 0 ? v : 0); }, { min: 0, step: 'any', placeholder: 'none' }, true), 'One more outline at this level, besides the 1 / 3 / 5 / 10 / 30 lx toggles on the Road view.'),
      row('Road view: sideways stretch', rsel([['fit', 'Fit the pane (straight road)'], ['1', '×1 (true shape)'], ['2', '×2'], ['4', '×4']], () => String(rvOpts(ui).stretch), (v) => { setRV(ui, 'stretch', v === 'fit' ? 'fit' : +v); }, true), 'A straight road is a long thin strip; this stretches it sideways to fill the pane (the caption says by how much). A bend is always drawn true.'),
      row('Drive view: marking reflectivity (mcd/m²/lx)', rnum(() => dvOpts(ui).RL, (v) => { setDV(ui, 'RL', Math.max(0, Math.min(1000, v))); }, { min: 0, max: 1000, step: 10 }, true), 'Retroreflected luminance coefficient R_L of white road paint, at the standard headlamp-and-driver geometry (EN 1436: classes R2–R5 are 100–300 minimum; worn paint is lower, glass-bead paint when new is higher). Yellow paint uses 0.6 ×.'),
      row('Drive view: oncoming headlamp intensity (kcd)', rnum(() => dvOpts(ui).onKcd, (v) => { setDV(ui, 'onKcd', Math.max(1, Math.min(500, v))); }, { min: 1, max: 500, step: 5 }, true), 'Manual mode only: both lamps together toward you. Tens of kcd describe high beam; low-beam spill toward a driver is of order 1 kcd or less.'),
      row('Drive view: beam smoothing', rsel([['sharp', 'Sharp (0.2° × 0.2°)'], ['smooth', 'Smooth along H (0.5° × 0.15°)'], ['soft', 'Soft (1° × 0.3°)']], () => dvOpts(ui).smooth, (v) => { setDV(ui, 'smooth', v); }, true), 'The trace is a few million rays, so the beam has shot noise that the picture shows as mottled asphalt. Smoothing along H leaves the cut-off (a vertical edge) sharp. Raise the ray count (Simulation) for a cleaner picture.'),
      row('Aim on the car', rsel([['spec', 'As the spec’s lab aims it'], ['manual', 'Manual inclination (%)']], () => r().aim, (v) => { r().aim = v; }), 'As the lab aims it: the aim the judge finds on the far field (∞), which can differ slightly from the spec table’s own aim when Measure at is a screen. Manual: the cut-off (where the judge found it) is set at this downward slope; 1 % = 1 cm per metre ≈ 0.57°. Beam quality and the ideal-beam goals are always measured at the judge\u2019s aim, whatever you pick here.'),
      row('Inclination (%)', rnum(() => r().aimPct, (v) => { r().aimPct = Math.max(-5, Math.min(1, v)); }, { min: -5, max: 1, step: 0.1 }), 'Used with "Manual". R48 initial aim: −1.0 to −1.5 % below 0.8 m mounting height; FMVSS VOL ≈ −0.7 % (0.4° D).'),
    ];
  }
  // ---------------------------------------------------------------- ideal beam (js/ideal-beam.js): goals beside the spec, report only
  // md.ideal holds only the knobs you changed: the rest follow RF.IdealBeam.defaults(), so new defaults reach saved scenes
  const idealOf = (ui) => { const m0 = md(ui); if (!m0.ideal) m0.ideal = {}; return m0.ideal; };
  const IDEAL_ROWS = [
    ['on', 'Report the goals', 'chk', 'Off: no goals tile in the footer. The goals never change the spec verdict or what a solver does (yet).'],
    ['hotH', 'Hotspot centre H (°, + = own side)', 0.25, 'Where the hotspot sits left / right. Right-hand traffic: + is right.'],
    ['hotPosTol', 'Hotspot position tolerance (± °)', 0.25, 'The brightest point must sit within the centre ± this (catches a peak that drifted up the 15° rise).'],
    ['hotLeft', 'Hotspot box, left edge (° L)', 0.5, 'The hotspot box runs from this far left …'],
    ['hotRight', 'Hotspot box, right edge (° R)', 0.5, '… to this far right (own side).'],
    ['hotTop', 'Hotspot top, max depth (° D)', 0.125, 'The hotspot’s top (where it falls under 90 % going up, over centre ± 1°) may sit at most this far below the horizon at the judged aim. Lower = the hotspot lands nearer the car.'],
    ['hotHt', 'Hotspot height (°)', 0.25, 'The hotspot box runs from the wash top down this far.'],
    ['hotContrast', 'Hotspot contrast (× wash)', 0.1, 'The hotspot box must average this many times the wash box: a hotspot that stands out. A flat band reads ~1, a tight hotspot in a filled wash ~1.8.'],
    ['washW', 'Wash half-width (°)', 1, 'The next step down, around the hotspot (the hotspot box is left out): ± this wide, from the wash top down the wash height.'],
    ['washTop', 'Wash top (° D)', 0.25, 'Where the wash box starts below the horizon. Keep it under the cut-off (ECE’s left side is at 0.57° D), or the dark above the line counts as holes. Road distance for a lamp 0.75 m up (ECE; FMVSS 0.65 m): 0.6° ≈ 72 m, 1° ≈ 43 m, 2° ≈ 21 m, 3.5° ≈ 12 m.'],
    ['washHt', 'Wash height (°)', 0.5, 'How far down the wash box runs from its top.'],
    ['washRatio', 'Wash level (× peak)', 0.05, 'The wash box must average at least this share of the peak (Anya: 1/3–1/5).'],
    ['washHoles', 'Wash holes: full credit up to', 0.05, 'Graded goal. Share of the wash box under half the wash level (dark patches, gaps between lobes): full credit up to this, falling to none at the next value. Anya: under 20 % is fine, up to 40 % okay for a shallow strip.'],
    ['washHolesZero', 'Wash holes: no credit from', 0.05, 'Where the wash-holes credit reaches zero.'],
    ['streakFrom', 'Right strip from (° R)', 0.5, 'The right-side strip starts here and runs out to the wash half-width: light along the horizon right of the elbow (a 15° kink or a 45° step both fill it), where right-curve road edges sit at 30–60 m.'],
    ['streakHt', 'Right strip depth (°)', 0.125, 'From the horizon (or the cut-off, where that is lower) down this far. 1° covers right-curve road edges at 30–60 m (0.5–0.95° D); 0.45° is the far road (~95 m and beyond) and signs only.'],
    ['streakCd', 'Right strip level (cd, 0 = off)', 500, 'The dimmer quarter of the strip must reach this many candela (absolute, like the left edge strip, so neither side can be traded for the other).'],
    ['edgeFrom', 'Left edge strip from (° L)', 0.5, 'The left edge strip: from this far left …'],
    ['edgeTo', 'Left edge strip to (° L)', 0.5, '… to this far left, under the left cut-off line: where the IIHS left road edge sits at ~22–50 m. Its 5 lx reach depends on this light.'],
    ['edgeHt', 'Left edge strip depth (°)', 0.125, 'From the left cut-off line down this far.'],
    ['edgeCd', 'Left edge strip level (cd, 0 = off)', 500, 'The dimmer quarter of the strip must reach this many candela (absolute: ECE caps the light toward oncoming traffic near 10–13 kcd here, so a share of a bright hotspot would ask for illegal light). ~8 kcd ≈ 5 lx at the left road edge out to ~40 m.'],
    ['fill3L', '3L fill (× right side)', 0.05, '3L → 0 under the line (0.5–1.5° D) must average this share of 0 → 3R: light toward the oncoming side, under the cut-off.'],
    ['fgCap', 'Foreground cap (share of lm)', 0.05, 'At most this share of the lumens may land below 4° D (the road just ahead of the car).'],
    ['strayLow', 'Low stray lobe max (× peak)', 0.05, 'No separate lobe below 4° D brighter than this share of the peak (light dumped near the car). Side lobes in the 0–4° D band are only reported, not counted.'],
    ['nearLeft', 'Near-left edge lit by (m, 0 = off)', 0.5, 'The IIHS left road edge should reach 5 lx by this distance (IIHS asks for 15 m). 0 = no goal.'],
    ['reachR', 'Right reach goal (m, 0 = off)', 5, 'Farthest 5 lx on the right road edge.'],
    ['reachL', 'Left reach goal (m, 0 = off)', 5, 'Farthest 5 lx on the left road edge.'],
  ];
  function idealRows(ui, row) {
    const g = () => idealOf(ui), cur = () => RF.IdealBeam.of(md(ui));
    const out = [el('div', { class: 'note' }, 'What a good low beam looks like between the spec’s test points, as goals measured at the judged aim. Report only: the footer’s “goals” tile, never the verdict. All relative to the beam’s own centre peak except the road distances. Defaults come from three hand-tuned SQM scenes (10-09); tune them to taste.')];
    for (const [k, label, step, tip] of IDEAL_ROWS) {
      let x;
      if (step === 'chk') { x = el('input', { type: 'checkbox' }); x._chk = true; x._get = () => cur()[k] !== false; x.addEventListener('change', () => { g()[k] = x.checked; roadChanged(ui); }); }
      else { x = el('input', k === 'hotH' ? { type: 'number', step } : { type: 'number', step, min: 0 }); x._get = () => cur()[k]; x.addEventListener('change', () => { const v = +x.value; if (isFinite(v)) g()[k] = k === 'hotH' ? v : Math.max(0, v); roadChanged(ui); writeBack(x); }); x.addEventListener('blur', () => writeBack(x)); }
      x.dataset.spec = '1'; out.push(row(label, x, tip));
    }
    out.push(row('Reset to defaults', Object.assign(el('button', {}, 'Reset'), { onclick: () => { md(ui).ideal = {}; roadChanged(ui); ui.redrawSpec(); } }), 'Back to the current defaults (forgets every knob you changed).'));
    return out;
  }
  // the road model on the judged far field (the fine grid where it covers the direction, else the wide one); cached
  function roadModel(ui) {
    if (ui.dvAnim && ui.dvAnim.gameMode && ui.dvAnim.gameLamp) return ui.dvAnim.gameLamp.rd;
    const s = ui.spec; if (!s || !s.G || !s.ev || !RF.Road) return null;
    const road = roadOf(ui), key = JSON.stringify([road, md(ui).preset, md(ui).ideal || null]);
    if (s.road && s.roadKey === key) return s.road;
    // the far field (∞) at its own aim (s.evF), whatever Measure at is (RF.Spec.roadSource); the fine grid where it covers the direction, else the wide one;
    // beam quality and the ideal-beam goals are measured at the judge's own aim (what their label says), not the Road's "Aim on the car"
    const idl = Object.assign(RF.IdealBeam ? RF.IdealBeam.defaults() : {}, md(ui).ideal || {});
    const a = RF.Road.analyse({ G: s.Gf || s.G, W: s.Gwf || s.Gw, ev: s.evF || s.ev }, md(ui), road, { quality: true, ideal: idl.on !== false }), mdl = a.mdl;
    s.road = { mdl, sh: a.sh, mir: a.mir, mkI: a.mkI, iihs: a.iihs, curves: mdl.curves(), quality: a.quality, lane: RF.Road.laneWidth(mdl.road, md(ui).preset), laneDrive: RF.Road.laneWidth(mdl.road, md(ui).preset, true), map: null, ideal: a.ideal }; s.roadKey = key;
    return s.road;
  }
  // a tiny marching squares for one level on a grid E[j·ny + i] (j along x, i along y) → segment end points in (x, y)
  function iso(Mp, L) {
    const { E, nx, ny, x0, x1, y0, y1 } = Mp, dx = (x1 - x0) / nx, dy = (y1 - y0) / ny, X = (j) => x0 + (j + 0.5) * dx, Y = (i) => y0 + (i + 0.5) * dy, seg = [];
    for (let j = 0; j + 1 < nx; j++) for (let i = 0; i + 1 < ny; i++) {
      const a = E[j * ny + i], b = E[(j + 1) * ny + i], c = E[(j + 1) * ny + i + 1], d = E[j * ny + i + 1], pts = [];
      if ((a >= L) !== (b >= L)) pts.push([X(j) + (L - a) / (b - a) * dx, Y(i)]);
      if ((b >= L) !== (c >= L)) pts.push([X(j + 1), Y(i) + (L - b) / (c - b) * dy]);
      if ((d >= L) !== (c >= L)) pts.push([X(j) + (L - d) / (c - d) * dx, Y(i + 1)]);
      if ((a >= L) !== (d >= L)) pts.push([X(j), Y(i) + (L - a) / (d - a) * dy]);
      if (pts.length >= 2) seg.push(pts[0], pts[1]);
      if (pts.length === 4) seg.push(pts[2], pts[3]);
    }
    return seg;
  }
  // ---- Road view options (per viewer, remembered, like the far field's): the bend, how far, the colour scale and its top,
  // which lux outlines, which sensor. Only the picture changes; the road settings (Spec → Road) are the scene's.
  const RV_DEF = { shape: 'straight', range: 100, scale: 'log', max: 0, lev: [5], extra: 0, sensor: 'car', stretch: 1 };
  const RV_SHAPES = ['straight', '250R', '250L', '150R', '150L'], RV_RANGES = [50, 100, 200, 300], RV_LEVELS = [1, 3, 5, 10, 30];
  function rvOpts(ui) {
    if (!ui.rvOpts) { let o = {}; try { o = JSON.parse(localStorage.getItem('flux/roadView') || '{}'); } catch (e) { /* ignore */ } ui.rvOpts = Object.assign({}, RV_DEF, o); }
    return ui.rvOpts;
  }
  function setRV(ui, k, v) {
    rvOpts(ui)[k] = v;
    try { localStorage.setItem('flux/roadView', JSON.stringify(ui.rvOpts)); } catch (e) { /* ignore */ }
    ui.redrawSpec();
  }
  const parseShape = (sh) => { const m = /^(\d+)([RL])$/.exec(sh || ''); return m ? { R: +m[1], dir: m[2] === 'R' ? 'right' : 'left' } : null; };
  // the view's content box in metres (x ahead, y left): ±10 m of a straight road; a bend's lane centre ± 9 m
  function roadBox(o) {
    const sp = parseShape(o.shape), range = o.range;
    if (!sp) return { sp: null, A: null, B: [0, -10, range, 10] };
    const A = RF.Road.arc(sp.R, sp.dir); let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
    for (let q = 0; q <= 60; q++) { const p = A.at(range * q / 60, 0).p; x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    return { sp, A, B: [x0 - 3, y0 - 9, x1 + 9, y1 + 9] };
  }
  // the lux map for the current view (cached on the road model; recolouring does not recompute it)
  function roadMap(ui, rd, o, bx) {
    const key = JSON.stringify([o.shape, o.range, o.sensor, bx.B]);
    if (rd.map && rd.map.key === key) return rd.map;
    const B = bx.B, w = B[2] - B[0], h = B[3] - B[1], dx = Math.max(0.25, Math.sqrt(w * h / 110000)), nx = Math.max(20, Math.ceil(w / dx)), ny = Math.max(10, Math.ceil(h / dx));
    const up = o.sensor === 'up';
    const Mp = rd.mdl.map({ nx, ny, x0: B[0], x1: B[2], y0: B[1], y1: B[3], z: up ? 0 : RF.Road.IIHS.sensorZ, facing: up ? 'up' : 'car', arc: up ? null : bx.sp });
    rd.map = { key, Mp, isos: {}, img: null, imgKey: '' };
    return rd.map;
  }
  // colour scale: log = two decades under the top (30 lx unless overridden), linear = 0 … top (auto: the 99.5th percentile of the map)
  function roadScale(o, Mp) {
    if (o.scale === 'lin') {
      let top = o.max > 0 ? o.max : 0;
      if (!(top > 0)) { const v = []; for (let q = 0; q < Mp.E.length; q++) if (Mp.E[q] > 0) v.push(Mp.E[q]); v.sort((a, b) => a - b); top = v.length ? v[Math.min(v.length - 1, Math.floor(0.995 * v.length))] : 1; }
      return { log: false, lo: 0, top };
    }
    const top = o.max > 0 ? o.max : 30; return { log: true, lo: top / 100, top };
  }
  const niceTicks = (lo, hi) => { const t = []; for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const m of [1, 2, 5]) { const v = m * Math.pow(10, e); if (v > lo * 1.0001 && v < hi * 0.9999) t.push(+v.toPrecision(2)); } return t; };
  const fmtLx = (x) => x >= 100 ? Math.round(x) + '' : x >= 10 ? x.toFixed(0) : x.toFixed(1).replace(/\.0$/, '');
  // the floating toggles in the canvas corner (Road view only)
  function roadTools(ui, cv) {
    const wrap = cv.parentElement; let bar = wrap.querySelector('.road-tools');
    if (!bar) {
      bar = el('div', { class: 'road-tools' });
      const mk = (k, title, fn) => { const b = el('button', { type: 'button', class: 'toggle', 'data-rv': k, title }); b.addEventListener('click', fn); bar.append(b); return b; };
      mk('shape', 'The road: straight, or an IIHS bend (250 / 150 m radius, right or left). The beam keeps pointing straight ahead; the lanes bend away.', () => { const o = rvOpts(ui); setRV(ui, 'shape', RV_SHAPES[(RV_SHAPES.indexOf(o.shape) + 1) % RV_SHAPES.length]); });
      mk('range', 'How far ahead the view starts at (100 m by default; high beams reach 200 m). Along the lane centre on a bend.', () => { const o = rvOpts(ui); setRV(ui, 'range', RV_RANGES[(RV_RANGES.indexOf(o.range) + 1) % RV_RANGES.length]); });
      mk('scale', 'Colour scale: log (two decades, bright zones clip) or linear (0 to the top; the top is automatic unless Spec → Road sets one)', () => { const o = rvOpts(ui); setRV(ui, 'scale', o.scale === 'lin' ? 'log' : 'lin'); });
      mk('sensor', 'What measures the light: a vertical sensor 25 cm up facing the car (IIHS), or the road surface itself (a ground-plane sensor: about r / h times dimmer far out)', () => { const o = rvOpts(ui); setRV(ui, 'sensor', o.sensor === 'up' ? 'car' : 'up'); });
      for (const L of RV_LEVELS) mk('lev' + L, 'Outline where the light reaches ' + L + ' lx' + (L === 5 ? ' (the IIHS visibility level)' : ''), () => { const o = rvOpts(ui), has = o.lev.indexOf(L) >= 0; setRV(ui, 'lev', has ? o.lev.filter((x) => x !== L) : o.lev.concat([L]).sort((a, b) => a - b)); });
      wrap.append(bar);
    }
    const o = rvOpts(ui);
    for (const b of bar.querySelectorAll('[data-rv]')) {
      const k = b.dataset.rv;
      if (k === 'shape') { b.textContent = o.shape === 'straight' ? 'straight' : o.shape.replace(/([RL])$/, ' $1'); b.setAttribute('aria-pressed', String(o.shape !== 'straight')); }
      else if (k === 'range') { b.textContent = o.range + ' m'; b.setAttribute('aria-pressed', 'false'); }
      else if (k === 'scale') { b.textContent = o.scale === 'lin' ? 'lin' : 'log'; b.setAttribute('aria-pressed', 'true'); }
      else if (k === 'sensor') { b.textContent = o.sensor === 'up' ? 'ground' : 'vertical'; b.setAttribute('aria-pressed', String(o.sensor === 'up')); }
      else { const L = +k.slice(3); b.textContent = L + ' lx'; b.setAttribute('aria-pressed', String(o.lev.indexOf(L) >= 0)); }
    }
  }
  // Result → Road: bird's-eye, x ahead to the right, y (left) up; lux on a vertical sensor 25 cm up facing the car, or on the road
  function drawRoad(ui, cv, view) {
    const box = RF.Render.fitCanvas(cv), ctx = cv.getContext('2d'), rd = roadModel(ui), o = rvOpts(ui);
    roadTools(ui, cv);
    const bx = roadBox(o), B0 = bx.B;
    // a straight road is a long thin strip: stretch it sideways to fill the pane (the caption says by how much); a bend is drawn true
    const k = bx.sp ? 1 : o.stretch === 'fit' ? Math.max(1, Math.min(6, Math.round(10 * box.h * (B0[2] - B0[0]) / (box.w * (B0[3] - B0[1]))) / 10)) : +o.stretch || 1;
    const B = [B0[0], B0[1] * k, B0[2], B0[3] * k]; view.roadK = k;
    const cap = view.cap; view.cap = 0;
    if (!(box.w > 0 && box.h > 0)) { /* collapsed pane (0×0): keep the last good view, as prepare2d does */ }
    else if (!view.fitted || view.bounds.join() !== B.join()) view.fit(B, box.w, box.h);
    else if (view.w !== box.w || view.h !== box.h) { if (view.zoomed) view.refitKeep(B, box.w, box.h); else view.fit(B, box.w, box.h); }
    view.cap = cap; view.capAt = cap;
    ctx.setTransform(box.dpr, 0, 0, box.dpr, 0, 0); ctx.clearRect(0, 0, box.w, box.h);
    const S = (x, y) => view.toScreen(x, y * k), a = S(B0[0], B0[3]), b = S(B0[2], B0[1]);
    ctx.fillStyle = '#0c0d10'; ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
    const up = o.sensor === 'up';
    document.getElementById('right-caption').textContent = 'Road · bird’s-eye · lux on ' + (up ? 'the road surface' : 'a vertical sensor 25 cm up, facing the car (IIHS)') + ' · ' + (bx.sp ? o.shape.replace(/([RL])$/, ' m $1') + ' bend' : 'straight' + (k > 1.05 ? ', sideways ×' + k.toFixed(1) : '')) + (roadOf(ui).aim === 'manual' && rd && !isFinite((ui.spec.evF || ui.spec.ev).aim.cutV) ? ' · no cut-off found in the beam: inclination counted from 0°' : '');
    const cb = document.getElementById('colorbar'); cb.innerHTML = '';
    if (!rd) { ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '12px system-ui'; ctx.fillText('The road appears when the trace has been judged.', a[0] + 10, a[1] + 20); return; }
    const M = roadMap(ui, rd, o, bx), Mp = M.Mp, sc = roadScale(o, Mp), imgKey = JSON.stringify([sc.log, sc.lo, sc.top]);
    if (M.imgKey !== imgKey) {
      const cvs = M.img || document.createElement('canvas'); cvs.width = Mp.nx; cvs.height = Mp.ny;
      const g = cvs.getContext('2d'), im = g.createImageData(Mp.nx, Mp.ny), LUT = RF.Render.LUT, dec = Math.log10(sc.top / (sc.lo || 1));
      for (let j = 0; j < Mp.nx; j++) for (let i = 0; i < Mp.ny; i++) {
        const e = Mp.E[j * Mp.ny + i], t = sc.log ? (e > sc.lo ? Math.min(255, Math.round(255 * Math.log10(e / sc.lo) / dec)) : 0) : Math.max(0, Math.min(255, Math.round(255 * e / sc.top))), q = 4 * ((Mp.ny - 1 - i) * Mp.nx + j);
        im.data[q] = LUT[3 * t]; im.data[q + 1] = LUT[3 * t + 1]; im.data[q + 2] = LUT[3 * t + 2]; im.data[q + 3] = 255;
      }
      g.putImageData(im, 0, 0); M.img = cvs; M.imgKey = imgKey;
    }
    ctx.imageSmoothingEnabled = true; ctx.drawImage(M.img, a[0], a[1], b[0] - a[0], b[1] - a[1]);
    ctx.save(); ctx.beginPath(); ctx.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.clip();
    // lanes (the chosen width): own lane's right edge, the centre line (dashed), the left road edge; car centred in its lane
    const Lw = rd.lane, offLine = (off, dash, col) => {
      ctx.setLineDash(dash); ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath();
      if (bx.A) { const sMax = Math.min(o.range * 1.6, Math.PI * bx.sp.R * 1.2); for (let s = 0; s <= sMax; s += 1) { const p = S(...bx.A.at(s, off).p); if (s === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); } }
      else { const p = S(B0[0], off), q = S(B0[2], off); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
      ctx.stroke(); ctx.setLineDash([]);
    };
    offLine(-Lw / 2, [], 'rgba(255,255,255,0.75)'); offLine(Lw / 2, [10, 8], 'rgba(242,180,65,0.8)'); offLine(1.5 * Lw, [], 'rgba(255,255,255,0.75)');
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = '10px system-ui, sans-serif'; ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1;
    const step = o.range > 150 ? 50 : 10, lab = view.s * step < 34 ? step * 2 : step;   // a label every step, every other one when too narrow
    for (let x = step; x < B0[2]; x += step) { const p = S(x, B0[1]), q = S(x, B0[3]); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); if (x % lab === 0) ctx.fillText(x + ' m', p[0] + 2, p[1] - 3); }
    // lux outlines: each chosen level, the 5 lx one strongest, each labelled where it reaches farthest
    const lev = o.lev.concat(o.extra > 0 ? [o.extra] : []), levs = Array.from(new Set(lev)).sort((p, q) => p - q);
    ctx.font = '10px system-ui, sans-serif';
    for (const L of levs) {
      const sg = M.isos[L] || (M.isos[L] = iso(Mp, L)), five = L === RF.Road.IIHS.lux; let far = null;
      ctx.strokeStyle = five ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.6)'; ctx.lineWidth = five ? 1.4 : 1; ctx.setLineDash(five ? [] : [5, 3]); ctx.beginPath();
      for (let q = 0; q + 1 < sg.length; q += 2) { const p0 = S(sg[q][0], sg[q][1]), p1 = S(sg[q + 1][0], sg[q + 1][1]); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); if (!far || sg[q][0] > far[0]) far = sg[q]; }
      ctx.stroke(); ctx.setLineDash([]);
      if (far) { const p = S(far[0], far[1]), t = fmtLx(L) + ' lx', w = ctx.measureText(t).width; ctx.fillStyle = 'rgba(12,13,16,0.8)'; ctx.fillRect(p[0] + 3, p[1] - 14, w + 4, 12); ctx.fillStyle = '#ffffff'; ctx.fillText(t, p[0] + 5, p[1] - 4); }
    }
    for (const L of rd.mdl.lamps) { const p = S(0.4, L[1]); ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(p[0], p[1], 3, 0, 2 * Math.PI); ctx.fill(); }
    // IIHS 5 lx reach on each edge (the vertical sensor's metric: not drawn for the ground sensor).  The markers are IIHS's measurement
    // points, not the drawn road: IIHS Headlight Test and Rating Protocol, Version III, July 2018, "Test Conditions" (printed p. 5) + Figure 2:
    // straightaway = points 1 and 3, the right and left edges of a 6.6 m road (two 3.3 m lanes, origin X on the car's lane centre), 25 cm up;
    // curves = points 1 and 2, the edges of the 3.3 m travel lane.  Matches road.js IIHS.lane = 3.3 (right -1.65 m, left +4.95 m).
    const I3 = RF.Road.IIHS, R = rd.iihs, mark = (x, y, txt) => { const p = S(Math.max(x, 0.5), y); ctx.fillStyle = '#5aa7ff'; ctx.beginPath(); ctx.moveTo(p[0], p[1] - 6); ctx.lineTo(p[0] + 5, p[1]); ctx.lineTo(p[0], p[1] + 6); ctx.closePath(); ctx.fill(); ctx.fillStyle = 'rgba(12,13,16,0.8)'; const w = ctx.measureText(txt).width; ctx.fillRect(p[0] + 7, p[1] - 7, w + 4, 13); ctx.fillStyle = '#ffffff'; ctx.fillText(txt, p[0] + 9, p[1] + 3); };
    if (!up) {
      if (!bx.sp) { mark(R.right, -I3.lane / 2, 'IIHS R point: 5 lx to ' + R.right + ' m'); mark(R.left, 1.5 * I3.lane, 'IIHS L point: 5 lx to ' + R.left + ' m'); }
      else {
        const c = rd.curves.find((q) => q.R === bx.sp.R && q.dir === bx.sp.dir);
        if (c) { const pr = bx.A.at(c.right, -I3.lane / 2).p, pl = bx.A.at(c.left, I3.lane / 2).p; mark(pr[0], pr[1], 'IIHS R point: 5 lx to ' + c.right + ' m'); mark(pl[0], pl[1], 'IIHS L point: 5 lx to ' + c.left + ' m'); }
      }
    }
    ctx.restore();
    // IIHS curves: 5 lx reach on the shorter travel-lane edge, top-right of the map (the toggles own the top-left)
    if (!up) {
      let cl = rd.curves.map((c) => c.R + (c.dir === 'right' ? 'R' : 'L') + ' ' + c.d + ' m').join(' · ');
      ctx.font = '10px system-ui, sans-serif'; let tw = ctx.measureText('curves: ' + cl).width;
      if (tw > (b[0] - a[0]) * 0.6) { cl = rd.curves.map((c) => c.R + (c.dir === 'right' ? 'R' : 'L') + ' ' + c.d).join(' · ') + ' m'; tw = ctx.measureText('curves: ' + cl).width; }
      const tb = cv.parentElement.querySelector('.road-tools'), tbBottom = tb && tb.offsetHeight ? tb.getBoundingClientRect().bottom - cv.getBoundingClientRect().top : 0;
      const x = Math.max(6, Math.min(b[0], box.w) - tw - 12), y = Math.max(a[1] + 2, tbBottom + 2);
      ctx.fillStyle = 'rgba(12,13,16,0.8)'; ctx.fillRect(x - 4, y, tw + 8, 14); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillText('curves: ' + cl, x, y + 10);
    }
    // colour bar
    const pos = (v) => (sc.log ? 100 * Math.log10(v / sc.lo) / Math.log10(sc.top / sc.lo) : 100 * v / sc.top).toFixed(1) + '%';
    const ticks = sc.log ? niceTicks(sc.lo, sc.top) : niceTicks(sc.top / 12, sc.top).filter((v) => v >= sc.top / 8);
    const bar = el('i', { style: 'background:' + RF.Render2D.colorbarCSS() }); for (const v of ticks) bar.append(el('b', { style: 'left:' + pos(v) }));
    const labels = el('div', { class: 'cb-labels ticks', title: (sc.log ? 'Log scale, two decades under the top. ' : 'Linear scale, 0 to the top (' + (o.max > 0 ? 'set in Spec → Road' : 'automatic: the 99.5th percentile of this view') + '). ') + 'White outline: 5 lx (the IIHS visibility level). Blue markers: the IIHS measurement points (straightaway points 1 and 3: the edges of IIHS\u2019s own 6.6 m road, 1.65 m right and 4.95 m left of the car, 25 cm up), where the 5 lx reach is read; they are not the drawn road edges.' }, el('span', { class: 'end-l' }, sc.log ? fmtLx(sc.lo) + ' lx' : '0'));
    for (const v of ticks) labels.append(el('span', { style: 'left:' + pos(v) }, fmtLx(v)));
    labels.append(el('span', { class: 'end-r' }, fmtLx(sc.top) + ' lx')); cb.append(bar, labels);
  }
  // the lux under a tap on the Road view (the same sensor and bend as the picture)
  function roadReadout(ui, x, y) {
    const rd = roadModel(ui), o = rvOpts(ui), view = ui.vHeat; if (!rd) return '';
    const c = view.toContent(x, y), px = c[0], py = c[1] / (view.roadK || 1), bx = roadBox(o), up = o.sensor === 'up', z = up ? 0 : RF.Road.IIHS.sensorZ;
    if (bx.sp) {
      const f = bx.A.frame(px, py), E = rd.mdl.lux([px, py, z], up ? 'up' : [f.t[0], f.t[1], 0]);
      return f.s.toFixed(0) + ' m along the lane centre, ' + Math.abs(f.off).toFixed(1) + ' m ' + (f.off >= 0 ? 'left' : 'right') + ' of it: ' + E.toFixed(1) + ' lx';
    }
    if (!(px > 0)) return '';
    return px.toFixed(1) + ' m ahead, ' + Math.abs(py).toFixed(1) + ' m ' + (py >= 0 ? 'left' : 'right') + ' of lane centre: ' + rd.mdl.lux([px, py, z], up ? 'up' : 'car').toFixed(1) + ' lx';
  }
  // ---------------------------------------------------------------- Drive: the driver's-eye view (js/drive.js, js/drive-scenes.js)
  // The defaults are generated from the option registry (js/options-registry.js); tests/options-registry.js holds a frozen copy of the old literal.
  const DV_DEF = RF.Options.defaults();
  const DV_GLARE = Object.keys(RF.Drive.GLARE).map((k) => [k, k]);
  const DV_SMOOTH = { sharp: [0.2, 0.2, 1], smooth: [0.5, 0.15, 2], soft: [1.0, 0.3, 3] };    // kernel half-widths: horizontal, vertical (°), wide-grid bins
  // Drive view lamp colour: the flux-weighted tint of the scene's emitters (RF.CCT). All-unset scenes give [1,1,1].
  const lampTint = (ui) => { const sc = ui.store.scene; return RF.CCT ? RF.CCT.lampRGB([sc.source].concat(sc.emitters || [])) : [1, 1, 1]; };
  // WT: the road button cycles dry, damp, wet, standing (wetness 0, 0.3, 0.6, 1). wet mirrors wetness > 0 for older readers. Detents per Anya §7 (c=W²: 0.09/0.36/1.0).
  const WET_LEVELS = [RF.Drive.wetnessLevels.dry, RF.Drive.wetnessLevels.damp, RF.Drive.wetnessLevels.wet, RF.Drive.wetnessLevels.standing];
  const wetLabel = (w) => (w >= 1 ? 'standing' : w >= 0.6 ? 'wet' : w > 0 ? 'damp' : 'dry');
  function cycleWetness(ui) {
    const w = RF.Drive.wetnessOf(dvOpts(ui)), near = WET_LEVELS.reduce((best, v, j) => (Math.abs(v - w) < Math.abs(WET_LEVELS[best] - w) ? j : best), 0);
    const next = WET_LEVELS[(near + 1) % WET_LEVELS.length];
    dvOpts(ui).wet = next > 0; setDV(ui, 'wetness', next);
  }
  // FG: air visibility in metres, cycled clear, haze, mist, fog, dense. null = clear (off); the renderer reads 3.912 / V as extinction.
  const VIS_LEVELS = [null, 3000, 1000, 200, 60], VIS_NAMES = ['clear', 'haze', 'mist', 'fog', 'dense'];
  const clearAir = (o) => !(RF.Drive.visOf(o) > 0);   // WX: clear when neither a weather type nor a visibility is set
  const visIndex = (v) => { const j = VIS_LEVELS.indexOf(v == null || !(+v > 0) ? null : +v); return j < 0 ? 0 : j; };
  const visLabel = (v) => VIS_NAMES[visIndex(v)];
  // SC3: visible beam in fog, in-scatter steps off, low, mid, high (0, 4, 8, 16). Shown only in air (visibility not clear).
  const SCAT_LEVELS = [0, 4, 8, 16], SCAT_NAMES = ['off', 'low', 'mid', 'high'];
  const scatIndex = (s) => { const j = SCAT_LEVELS.indexOf(+s || 0); return j < 0 ? 0 : j; };
  // SD3: table mode (look.scatterMode 'table') takes table steps 16, 32, 64 for the same off/low/mid/high levels. The mode button keeps the level.
  const SCAT_TABLE_LEVELS = [0, 16, 32, 64];
  const scatLevels = (o) => o.scatterMode === 'table' ? SCAT_TABLE_LEVELS : SCAT_LEVELS;
  // OHQ (10-29): the oncoming headlamp scatter. trafficHalo is its on/off (on = 16; an old 4 or 8 still reads as on). Shown only in air, like the air beam.
  const scatOn = (o) => +o.trafficHalo > 0;
  // A quality level writes its bundle in one go (RF.Drive.HALO_LEVELS_B); it never turns the scatter on. 'custom' does nothing when picked.
  function applyHaloLevel(ui, name) { const b = RF.Drive.haloLevelBundle(name); if (b) setDVMany(ui, b); }
  // OHR: the range row sets car spawn (trafficRange), their road light (trafficLightRange) and the oncoming scatter range (haloRange) together.
  // 800 = spawn 800, light as far as cars spawn, scatter 400 (the scatter range tops out at 400). The three stay separately settable in advanced.
  const HALO_RANGE_ROW = { 160: { trafficRange: 160, trafficLightRange: '160', haloRange: 160 }, 250: { trafficRange: 250, trafficLightRange: '250', haloRange: 250 }, 400: { trafficRange: 400, trafficLightRange: '400', haloRange: 400 }, 800: { trafficRange: 800, trafficLightRange: 'cars', haloRange: 400 } };
  const haloRangeRowOf = (o) => Object.keys(HALO_RANGE_ROW).find((k) => { const r = HALO_RANGE_ROW[k]; return +o.trafficRange === r.trafficRange && String(o.trafficLightRange) === r.trafficLightRange && +o.haloRange === r.haloRange; }) || 'custom';
  function cycleScatterMode(ui) {
    const o = dvOpts(ui), j = Math.max(0, scatLevels(o).indexOf(+o.scatter || 0)), table = o.scatterMode !== 'table';
    setDV(ui, 'scatter', (table ? SCAT_TABLE_LEVELS : SCAT_LEVELS)[j]); setDV(ui, 'scatterMode', table ? 'table' : 'direct');
  }
  // SF2: the range a look resolves to (scatterNearFadeRange wins; saved scatterNearFade on/off map to medium/off).
  function fadeName(o) { return ['off', 'short', 'medium', 'long'].includes(o.scatterNearFadeRange) ? o.scatterNearFadeRange : (o.scatterNearFade === 'off' ? 'off' : 'medium'); }
  function cycleSD(ui, k, names) { const o = dvOpts(ui); setDV(ui, k, names[(Math.max(0, names.indexOf(o[k])) + 1) % names.length]); }
  // DD: a heavy cycle button that stays a button (beam res, beam cycle). The label moves at once; the apply waits DV_DEBOUNCE_MS after the last click.
  // The pending value lives in ui.dvPending, not dvOpts, because drive-anim reads dvOpts every frame and would apply it early.
  const DV_DEBOUNCE_MS = 500;
  function cycleDebounced(ui, k, names, cv) {
    ui.dvPending = ui.dvPending || {}; ui.dvTimers = ui.dvTimers || {};
    const cur = k in ui.dvPending ? ui.dvPending[k] : dvOpts(ui)[k];
    const next = names[(Math.max(0, names.indexOf(cur)) + 1) % names.length];
    ui.dvPending[k] = next; clearTimeout(ui.dvTimers[k]);
    ui.dvTimers[k] = setTimeout(() => { delete ui.dvPending[k]; delete ui.dvTimers[k]; setDV(ui, k, next); }, DV_DEBOUNCE_MS);
    driveTools(ui, cv);   // re-sync the labels now; setDV above does the real apply later
  }
  function dvOpts(ui) {
    if (!ui.dvOpts) { let o = {}; try { o = JSON.parse(localStorage.getItem('flux/driveView') || '{}'); } catch (e) { /* ignore */ } o = RF.Options.migrateProfile(o).profile;   /* H2: a key still at a superseded default takes the new default; the registry says which (js/options-registry.js) */ ui.dvOpts = Object.assign({}, DV_DEF, o); if (!('scatterNearFadeRange' in o)) ui.dvOpts.scatterNearFadeRange = o.scatterNearFade === 'off' ? 'off' : 'medium';   /* SF2: saved on/off becomes medium/off */ if (ui.dvOpts.scene === 'intersection') ui.dvOpts.scene = 'road';   /* GI2: the scene is removed; a stored one loads as the open road */ ui.dvOpts.glare = RF.Drive.glareLevel(ui.dvOpts.glare); { const lr = String(ui.dvOpts.trafficLightRange); ui.dvOpts.trafficLightRange = ['150', '250', '400', 'cars'].includes(lr) ? lr : '150'; const tn = String(ui.dvOpts.trafficNearest); ui.dvOpts.trafficNearest = ['8', '16', '32'].includes(tn) ? tn : '8'; }   /* TL2: unknown stored values fall back to the defaults */ { const f = RF.DriveAnim.fpsSettings(o); ui.dvOpts.minFps = f.minFps; ui.dvOpts.frameTargetMs = f.frameTargetMs; }   /* old stored frameTargetMs (ms) -> nearest min fps; a stored minFps wins */ if (!o.onMode && o.onKcd !== undefined && +o.onKcd !== DV_DEF.onKcd) ui.dvOpts.onMode = 'manual'; /* WT: the old wet boolean loads as wetness 1; while wetness is unset, wet alone still sets the road (RF.Drive.wetnessOf) */ if (ui.dvOpts.wetness !== undefined) ui.dvOpts.wetness = Math.max(0, Math.min(1, +ui.dvOpts.wetness || 0)); else if (o.wet) ui.dvOpts.wetness = 1; ui.dvOpts.wet = RF.Drive.wetnessOf(ui.dvOpts) > 0; }   // old numeric/boolean glare -> off/rain. Old setDV saved the whole option set, so onKcd = 30 is the old default, not a choice: it migrates to symmetric; only a different saved kcd stays manual (tester fix)
    if (ui.dvOpts.view === 'still' || ui.dvOpts.view === 'static') {
      ui.dvOpts.view = 'anim'; ui.dvOpts.playing = false;
      if (ui.dvAnim) { ui.dvAnim.view = 'anim'; ui.dvAnim.playing = false; }
      try { localStorage.setItem('flux/driveView', RF.Options.serialize(ui.dvOpts)); } catch (e) { /* ignore */ }
    }
    return ui.dvOpts;
  }
  // NE5: a level's bundle, applied together (one save, one redraw). 'off' only sets scatter 0; visibility is never touched here.
  // Several options in one save and one redraw (a preset bundle). Same base handling as setDV.
  // the road's country (12-26): picked, or on automatic US on the endless road and by the lamp design's rules elsewhere, as before
  const roadIsUs = (o, dm) => (o.roadCountry === 'us' || o.roadCountry === 'eu' ? o.roadCountry === 'us' : !!(o.freeRoad && o.mountainPass) || !/^ece/.test(dm.preset || ''));
  function setDVMany(ui, patch) {
    Object.assign(dvOpts(ui), patch); if (ui.dvBase) Object.assign(ui.dvBase, patch);
    persistDV(ui);
    ui.redrawSpec();
  }
  function setAirLevel(ui, name) {
    const patch = name === 'off' ? { scatter: 0 } : RF.Drive.airLevelBundle(name);
    if (!patch) return;
    if (name !== 'off' && clearAir(dvOpts(ui))) patch.visibility = VIS_LEVELS[1];   // a level in clear air would show no beam: start from the light haze (3 km); 'off' never touches the haze
    Object.assign(dvOpts(ui), patch); if (ui.dvBase) Object.assign(ui.dvBase, patch);
    persistDV(ui);
    ui.redrawSpec();
  }
  // While a minigame runs, ui.dvBase is the options as they were at game start. The live object also holds the game's overlay,
  // so the saved profile is written from dvBase (base plus the owner's own changes), never from the live object (GAME-LEAK, H1).
  // 'playing' is game state (the game pauses on entry and restores it on exit), so it is not carried into the base.
  function persistDV(ui) {
    try { localStorage.setItem('flux/driveView', RF.Options.serialize(ui.dvBase || ui.dvOpts)); } catch (e) { /* ignore */ }   // serialize adds the defaults version the profile was written under
  }
  function setDV(ui, k, v) {
    dvOpts(ui)[k] = v;
    if (ui.dvBase && k !== 'playing') ui.dvBase[k] = v;
    persistDV(ui);
    ui.redrawSpec();
  }
  const fmtL = (x) => x >= 100 ? Math.round(x) + '' : x >= 10 ? x.toFixed(0) : x >= 1 ? x.toFixed(1) : x >= 0.1 ? x.toFixed(2) : x.toPrecision(2);
  function driveTools(ui, cv) {
    const wrap = cv.parentElement; let bar = ui.driveBar || wrap.querySelector('.drive-tools');       // the bar moves into the large view (drive-anim.js) and back
    if (!bar) {
      bar = ui.driveBar = el('div', { class: 'drive-tools' });
      const btn = (k, title, fn) => { const b = el('button', { type: 'button', class: 'toggle', 'data-dv': k, title }); b.addEventListener('click', fn); bar.append(b); return b; };
      // DD: a heavy option with 3+ values is a select: one change, one apply. onPick reads s.value before it calls setDV (setDV re-syncs this select).
      const dvSelect = (k, aria, title, opts, onPick) => { const s = el('select', { 'data-dv': k, 'aria-label': aria, title }, ...opts.map(([v, t]) => el('option', { value: v }, t))); s.addEventListener('change', () => onPick(s)); bar.append(s); return s; };
      const sel = el('select', { 'data-dv': 'scene', title: 'Where the beam is: an open road, a forest road or a city street' }, ...Object.keys(RF.Drive.scenes).filter((k) => !RF.Drive.scenes[k].hidden).map((k) => el('option', { value: k }, RF.Drive.scenes[k].label)), el('option', { value: '__pass', title: 'Prototype: grades, hairpins, banking. Needs the GPU drive renderer for elevation; the CPU stays flat.' }, 'Mountain pass (prototype)'), el('option', { value: '__endless', title: 'Endless road (prototype): a generated tile road whose settlement, road class, relief, cover and water are scheduled along the route. Sets tiles + endless road; the axis settings live in the scene tab.' }, 'Endless road (prototype)'), el('option', { value: '__free', title: 'Endless road on the 3D ribbon (prototype): multi-lane roads, hills, bridges and tunnels, planned from the scene seed. Needs the GPU drive renderer.' }, 'Endless road 3D (new)'));
      sel.addEventListener('change', () => { const v = sel.value; if (v !== '__free' && dvOpts(ui).freeRoad) setDV(ui, 'freeRoad', false); if (v === '__free') setDVMany(ui, Object.assign({ mountainPass: true, freeRoad: true, oncoming: true, preceding: true }, RF.DrivePresets && RF.DrivePresets.stepOf(dvOpts(ui), 'trees') === 'classic' ? RF.DrivePresets.stepPatch(dvOpts(ui), 'trees', 'cards') : {})); else if (v === '__pass') setDV(ui, 'mountainPass', true); else if (v === '__endless') { if (dvOpts(ui).mountainPass) setDV(ui, 'mountainPass', false); setDV(ui, 'tiles', true); setDV(ui, 'endlessRoad', true); } else { if (dvOpts(ui).mountainPass) setDV(ui, 'mountainPass', false); if (dvOpts(ui).endlessRoad) setDV(ui, 'endlessRoad', false); setDV(ui, 'scene', v); } }); bar.append(sel);   // v read first: setDV re-syncs this select; __endless sets tiles+endlessRoad (harbert 11-10, endless-road-v2 part 2)
      btn('shape', 'The road: straight, or an IIHS bend (shared with the Road view)', () => { const o = rvOpts(ui); setRV(ui, 'shape', RV_SHAPES[(RV_SHAPES.indexOf(o.shape) + 1) % RV_SHAPES.length]); });
      btn('wetness', 'Road surface, cycling dry, damp (a light wet film), wet (darker) and standing water (mirror-like)', () => cycleWetness(ui));
      // ayrton 11-04 (Anya: wetness slider): when cabinWetnessSlider is on, a range slider replaces the cycle button.
      const ws = el('input', { type: 'range', 'data-dv': 'wetnessSlider', 'aria-label': 'Road wetness', title: 'Road wetness: dry (0) to standing water (1). Detents at damp (0.3), wet (0.6), standing (1.0) per Anya §7.', min: '0', max: '1', step: '0.01', list: 'wetnessDetents' });
      ws.addEventListener('input', () => { const v = +ws.value; dvOpts(ui).wet = v > 0; setDV(ui, 'wetness', v); });
      bar.append(ws);
      if (!document.getElementById('wetnessDetents')) document.body.append(el('datalist', { id: 'wetnessDetents' }, el('option', { value: '0' }), el('option', { value: '0.3' }), el('option', { value: '0.6' }), el('option', { value: '1' })));   // ayrton 11-04: datalist on body (not the bar) so DriveLayout.unplaced() does not list it; referenced by the slider's list attribute
      btn('wetSheen', 'Wet-road streaks: cheap anisotropic mirror-lobe approximation for our beam, traffic and street lamps. Turning it on also turns on lit surface sheen (sign and bright-face streaks). Off keeps the previous wet material.', () => { const on = !dvOpts(ui).wetSheen; setDVMany(ui, on ? { wetSheen: true, surfaceSheen: true } : { wetSheen: false }); });   // UI (10-29): wet sheen on couples lit surface sheen on; off leaves it
      btn('wetVeil', 'Wet-road reflections in the glare veil: the same mirror idea as wet sheen, for the veil only - every lamp is also emitted mirrored in the road plane, so the veil gains the streak glow below the horizon (measured about 0.08 beside the direct 0.09 at the horizon on a wet road). Needs wet sheen on; off keeps the veil to direct sources.', () => setDV(ui, 'wetVeil', !dvOpts(ui).wetVeil));   // step5-preview: the option had no control (registry where: 'none'); le-chonk owns it
      btn('dryStreaks', 'Dry-pavement streaks (DRYGRAZE): dry road adds its own faint streak from other lights, which sharpens only at glancing angles (distant lamps). Strength and roughness follow the road surface: tar snakes and fresh asphalt show it, worn asphalt and concrete barely. Own headlamps keep the dry gloss. Off (default) = streaks only on actually wet road.', () => { const o = dvOpts(ui); setDV(ui, 'dryStreaks', !o.dryStreaks); });
      btn('wetBounce', 'Wet-road bounce (opt-in, weak): mirrors our own lamps in the road plane and marches them into the fog, weighted by grazing Fresnel x wetness. Measured ~0.2% of the air-beam light at haze 3 km / wet 0.4 - only clearly visible in dense fog on a wet road. Conservation caveat: the direct own-beam term is NOT attenuated by what the road reflects, so in fog the bounce adds energy the road also intercepted. Off (default) = shipped picture, byte-identical.', () => { const o = dvOpts(ui); setDV(ui, 'wetBounce', !o.wetBounce); });
      btn('wetBouncePlane', 'Bounce plane: mirror the wet-road bounce off the LOCAL road plane (grade+bank at the lamp road contact) instead of the flat plane at our car - fixes the bounced column landing ~2x grade off over a crest. Off (default) = shipped mirror, unchanged. Needs the wet-road bounce on.', () => { const o = dvOpts(ui); setDV(ui, 'wetBouncePlane', !o.wetBouncePlane); });
      btn('roadSurfaces', 'Road surfaces: per-surface smoothness physics (wet bounce weight k(s), dry-streak floor d0*s) from the chosen surface. Off (default) = stock asphalt, unchanged.', () => setDV(ui, 'roadSurfaces', !dvOpts(ui).roadSurfaces));   // claude brief 11-09 item 1: this btn() had no click handler, so the option could never turn on and roadSurface stayed greyed
      dvSelect('roadSurface', 'Road surface', 'Road surface while road surfaces are on: stock (today), fresh asphalt, old asphalt (cracks/tar), concrete, tar snake.', [['stock', 'stock asphalt'], ['fresh', 'fresh asphalt'], ['old', 'old asphalt'], ['concrete', 'concrete'], ['tar-snake', 'tar snake']], (s) => setDV(ui, 'roadSurface', s.value));
      btn('driveScrub', 'Time scrubber: a slider over the last 60 s of this drive. Dragging it pauses and goes back: where you were, how fast, and the cars that were there. Recording starts when this is turned on. Press Drive to carry on from that point. Off hides the slider.', () => setDV(ui, 'driveScrub', !dvOpts(ui).driveScrub));   // step5-preview: the bool had no control of its own (le-chonk's slider only re-poses); a state file was the only switch
      btn('wetModel', 'Streak model. legacy: the original mirror-lobe approximation. GGX: a physically based anisotropic microfacet BRDF (Trowbridge-Reitz, Smith, Fresnel), evaluated per lamp from its candela toward the road point. Needs wet sheen on.', () => setDV(ui, 'wetModel', dvOpts(ui).wetModel === 'ggx' ? 'legacy' : 'ggx'));
      dvSelect('visibility', 'Air visibility (haze)', 'Air visibility: clear, haze (3 km), mist (1 km), fog (200 m) or dense (60 m). Fog darkens distant road, objects and lamps; the air beam is added on top.', VIS_NAMES.map((n) => [n, 'air: ' + n]), (s) => setDV(ui, 'visibility', VIS_LEVELS[VIS_NAMES.indexOf(s.value)]));
      // NE5: the top air beam dropdown. Its value is derived from the options (RF.Drive.airLevelOf); 'custom' is shown but does nothing when picked.
      const airCount = (n) => RF.Drive.qualityCounts(n).reduce((a, b) => a + b, 0);
      dvSelect('airLevel', 'Air beam', 'Air beam: off, or a level (baseline to max) that sets the table sample counts, resolution, blur and cache together and ignores the global steps and near sampling; custom means the advanced settings match no level.', [['off', 'air beam: off'], ['baseline', 'air beam: baseline (' + airCount('baseline') + ')'], ['low', 'air beam: low (' + airCount('low') + ')'], ['medium', 'air beam: medium (' + airCount('medium') + ')'], ['high', 'air beam: high (' + airCount('high') + ')'], ['max', 'air beam: max (' + airCount('max') + ')'], ['custom', 'air beam: custom']], (s) => { if (s.value !== 'custom') setAirLevel(ui, s.value); });
      dvSelect('scatter', 'Air beam steps', 'Visible beam in fog (single scatter off our own lamps): off, low, mid or high. Direct: 4, 8 or 16 steps per pixel. Table: 16, 32 or 64 table steps. Only shown in air. Costs frame time.', [['0', 'air beam: off'], ['1', 'air beam: low'], ['2', 'air beam: mid'], ['3', 'air beam: high']], (s) => { const v = +s.value; setDV(ui, 'scatter', scatLevels(dvOpts(ui))[v]); });
      dvSelect('lampCone', 'Lamp cone (mist)', 'Lit cone of mist under each street lamp, from single scattering (Henyey-Greenstein g 0.6, assumption) through the same air as the fog. Needs visibility set (mist). Auto (default) = on whenever street lamps are on and visibility is set; off and on are your choice. This is the only way street lamps light the haze. GPU drive view only. Adds light, so it costs frame time.', [['auto', 'lamp cone: auto'], ['off', 'lamp cone: off'], ['on', 'lamp cone: on']], (s) => setDV(ui, 'lampCone', s.value));
      dvSelect('lampConeGain', 'Cone gain', 'Brightness of the lamp cone only (x0.25 to x2). Scales the scattered light; the haze density (visibility) is unchanged. Shown only with the lamp cone on and visibility set.', [['0.25', 'cone gain: x0.25'], ['0.5', 'cone gain: x0.5'], ['1', 'cone gain: x1'], ['1.5', 'cone gain: x1.5'], ['2', 'cone gain: x2']], (s) => setDV(ui, 'lampConeGain', +s.value));
      dvSelect('weather', 'Weather', 'Weather type: sets the visibility and how the air scatters light (mostly forward in fog and rain, more evenly in haze) for the fog, our air beam and the lamp cones. Legacy: the air visibility setting and the old scatter mix.', [['legacy', 'weather: legacy'], ['haze', 'weather: haze (5 km)'], ['light-mist', 'weather: light mist (2 km)'], ['mist', 'weather: mist (1 km)'], ['fog', 'weather: fog (300 m)'], ['dense-fog', 'weather: dense fog (100 m)'], ['rain', 'weather: rain (3 km)']], (s) => setDV(ui, 'weather', s.value));
      dvSelect('wetGain', 'Streak gain', 'WETTUNE: multiplies the wet-road streaks only (not the road darkening, wet bounce or glare veil). x1 is as computed. Needs wet sheen on.', [['0.25', 'streak gain: x0.25'], ['0.5', 'streak gain: x0.5'], ['1', 'streak gain: x1'], ['2', 'streak gain: x2'], ['4', 'streak gain: x4'], ['8', 'streak gain: x8']], (s) => setDV(ui, 'wetGain', +s.value));
      dvSelect('wetAlong', 'Streak length', 'WETTUNE: how rough the water film is along the road. Smaller = a smoother film: shorter streaks whose bright part moves down from the pole base toward the lamp mirror image. 0.25 is the shipped value. GGX streak model only.', [['0.03', 'streak length: 0.03'], ['0.06', 'streak length: 0.06'], ['0.1', 'streak length: 0.10'], ['0.15', 'streak length: 0.15'], ['0.25', 'streak length: 0.25']], (s) => setDV(ui, 'wetAlong', +s.value));
      dvSelect('wetAcross', 'Streak width', 'WETTUNE: how rough the water film is across the road. 0.05 is the shipped value. GGX streak model only.', [['0.02', 'streak width: 0.02'], ['0.05', 'streak width: 0.05'], ['0.08', 'streak width: 0.08'], ['0.12', 'streak width: 0.12']], (s) => setDV(ui, 'wetAcross', +s.value));
      dvSelect('wetTail', 'Streak tail', 'WETTUNE: GGX has a long, slowly fading tail (shipped); Beckmann fades like a bell curve, so streaks end sooner. GGX streak model only.', [['ggx', 'streak tail: long (GGX)'], ['beckmann', 'streak tail: short (Beckmann)']], (s) => setDV(ui, 'wetTail', s.value));
      dvSelect('wetRoughDry', 'Dry-road roughness', 'WETROUGH: the streak length and width grow as the road dries: as set at full wetness, this many times at wetness 0, in between in proportion. A rougher film spreads the same light, so drier streaks are dimmer as well as longer and wider. x1 = off. GGX streak model only.', [['1', 'dry roughness: off'], ['1.5', 'dry roughness: x1.5'], ['2', 'dry roughness: x2'], ['3', 'dry roughness: x3'], ['4', 'dry roughness: x4']], (s) => setDV(ui, 'wetRoughDry', +s.value));
      dvSelect('wetRipple', 'Streak ripple', 'WETRIPPLE: the water is deeper in some bands across the road than others, so streaks break into horizontal dashes that stay put on the road. Deeper bands are brighter and sharper; the average brightness is unchanged. Off by default. Needs wet sheen on.', [['0', 'streak ripple: off'], ['0.25', 'streak ripple: light'], ['0.5', 'streak ripple: medium'], ['1', 'streak ripple: heavy']], (s) => setDV(ui, 'wetRipple', +s.value));
      dvSelect('wetRippleSize', 'Ripple size', 'RIPSIZE: how long the ripple bands are along the road. Finer bands show only on the near road (they fade out where a pixel covers more road than a band), and risk flicker in motion. Also scales the edge wobble.', [['4', 'ripple size: 4 m'], ['2', 'ripple size: 2 m'], ['0.6', 'ripple size: 0.6 m']], (s) => setDV(ui, 'wetRippleSize', +s.value));
      dvSelect('wetWobble', 'Streak edge wobble', 'WOBBLE: the water surface tilts slightly across the road, varying along it, so streak edges wander left and right. Fixed to the road. Off by default. GGX streak model only; needs wet sheen on.', [['0', 'edge wobble: off'], ['0.25', 'edge wobble: light'], ['0.5', 'edge wobble: medium'], ['1', 'edge wobble: heavy']], (s) => setDV(ui, 'wetWobble', +s.value));
      dvSelect('retroStreakCone', 'Reflector streak cone', 'RETROCONE: cat\'s eyes, post reflectors and reflective clothing send our light back in a narrow cone toward our lamps, not down onto the road, so their wet and dry streaks fade with how far the road point is off that cone. Off = the old streak, as if they shone every way.', [['0', 'reflector cone: off'], ['0.33', 'reflector cone: 0.33\u00b0 (tight)'], ['1', 'reflector cone: 1\u00b0'], ['2', 'reflector cone: 2\u00b0 (wide)']], (s) => setDV(ui, 'retroStreakCone', +s.value));
      dvSelect('markingCondition', 'Marking condition', 'MARKCOND: new = fresh paint (shipped). Worn: dimmer by day, half the headlight return (R_L 200 -> 100). Faded: dimmer still, a fifth of the headlight return, and the paint is gone in patches. From the EN 1436 classes and FHWA studies.', [['new', 'markings: new'], ['worn', 'markings: worn'], ['faded', 'markings: faded']], (s) => setDV(ui, 'markingCondition', s.value));
      dvSelect('markingWet', 'Wet markings', 'MARKCOND: water over the glass beads cuts the headlight return of wet markings. Off = wetness leaves it alone (shipped). Standard paint keeps a fifth at full wetness; wet-reflective markings keep 60 %. Needs a wet road.', [['off', 'wet markings: as dry'], ['standard', 'wet markings: standard'], ['reflective', 'wet markings: wet-reflective']], (s) => setDV(ui, 'markingWet', s.value));
      dvSelect('distantLights', 'Distant lights', 'Town and farm lights far below in the valley, seen past the cliff edge on the mountain pass. They fade with the air: faint in haze, gone in mist and fog. Mountain pass only.', [['off', 'distant lights: off'], ['on', 'distant lights: on']], (s) => setDV(ui, 'distantLights', s.value));
      dvSelect('nightSky', 'Night sky', 'A sky for the 3D road: moon, stars, thin cloud and the glow of towns, with moonlight on the hills from one side. Tunnels block it, wet road and water mirror it, haze hides it. Realistic = true light levels, so very dim. Moonlit = brighter than any real night, for mood. Replaces the flat night light; dusk and noon keep theirs.', [['off', 'night sky: off'], ['real', 'night sky: realistic'], ['moonlit', 'night sky: moonlit']], (s) => setDV(ui, 'nightSky', s.value));
      dvSelect('moonShadows', 'Moon shadows', 'Hills, trees, poles, buildings and cars throw shadows in the moonlight. Easy to see with the moonlit sky, faint with the realistic one. Needs the night sky on and mesh trees for tree shadows.', [['off', 'moon shadows: off'], ['on', 'moon shadows: on']], (s) => setDV(ui, 'moonShadows', s.value));
      dvSelect('bounceLight', 'Bounced light', 'Light that reaches a surface by way of another one, on the 3D road. Tunnels: lamp light off the floor and walls reaches the ceiling (almost free). Full: also the light your headlamps throw back up off whatever they hit, which is faint on a dry open road.', [['off', 'bounced light: off'], ['tunnels', 'bounced light: tunnels'], ['full', 'bounced light: tunnels + headlamps']], (s) => setDV(ui, 'bounceLight', s.value));
      dvSelect('fogLight', 'Fog light', 'Light that bounces about in the fog before it reaches you: a wide soft glow around every lamp, beam and passing car, and a soft fill on what stands in it. Needs fog or haze, and the 3D road.', [['off', 'fog glow: off'], ['on', 'fog glow: on']], (s) => setDV(ui, 'fogLight', s.value));
      dvSelect('rainFall', 'Rain', 'Falling drops on the 3D road, lit by headlamps and street lamps. They stretch out as you speed up, and none fall in a tunnel. The weather setting makes the air; this makes the drops.', [['off', 'rain: off'], ['light', 'rain: light'], ['steady', 'rain: steady'], ['heavy', 'rain: heavy']], (s) => setDV(ui, 'rainFall', s.value));
      dvSelect('windscreen', 'Windscreen', 'Drops on the glass in front of you, which bend the view and the lights behind them. Needs rain.', [['off', 'windscreen: none'], ['drops', 'windscreen: drops'], ['wipers', 'windscreen: drops and wipers']], (s) => setDV(ui, 'windscreen', s.value));
      dvSelect('driverAge', 'Driver age', 'Glare gets worse with age: the eye scatters more light. Compared with a 25-year-old, about 1.3 times the haze at 50, 1.8 at 65 and 3.4 at 85 (CIE 146 formula, 5 degrees from the lamp). Needs glare on.', [['0', 'driver age: not set'], ['25', 'driver: 25'], ['35', 'driver: 35'], ['50', 'driver: 50'], ['65', 'driver: 65'], ['75', 'driver: 75'], ['85', 'driver: 85']], (s) => setDV(ui, 'driverAge', +s.value));
      dvSelect('eyeModel', 'Eye adaptation', 'Partial: strong glare keeps a big haze instead of only darkening the picture, and the eye recovers slowly after a long dazzle. Needs exposure on adapt.', [['off', 'eye: adapts fully'], ['on', 'eye: adapts partly']], (s) => setDV(ui, 'eyeModel', s.value));
      dvSelect('eyeShare', 'Scene dimming', 'How much of the glare the eye makes up for. Lower = the road stays brighter under glare.', [['0.3', 'scene dims: 30%'], ['0.45', 'scene dims: 45%'], ['0.6', 'scene dims: 60%'], ['0.8', 'scene dims: 80%'], ['1', 'scene dims: fully']], (s) => setDV(ui, 'eyeShare', +s.value));
      dvSelect('glareComp', 'Glare compensation', 'How much of the scene\'s dimming the haze follows in the end. 0% = the haze never shrinks.', [['0', 'haze shrinks: never'], ['0.25', 'haze shrinks: 25%'], ['0.5', 'haze shrinks: 50%'], ['0.75', 'haze shrinks: 75%'], ['1', 'haze shrinks: with the scene']], (s) => setDV(ui, 'glareComp', +s.value));
      dvSelect('glareHold', 'Glare hold', 'How long the haze keeps its size before it eases down.', [['0.5', 'haze holds: 0.5 s'], ['1', 'haze holds: 1 s'], ['2', 'haze holds: 2 s'], ['4', 'haze holds: 4 s'], ['8', 'haze holds: 8 s']], (s) => setDV(ui, 'glareHold', +s.value));
      dvSelect('roadFilm', 'Damp road', 'Matte: a damp or wet road only shines in its puddles; the rest gives soft, weak reflections. Standing water looks the same either way.', [['glossy', 'damp road: glossy'], ['matte', 'damp road: matte']], (s) => setDV(ui, 'roadFilm', s.value));
      dvSelect('drySoft', 'Dry streak softness', 'How blurred the streaks on a dry road are. Softer ones are wider and dimmer.', [['1', 'dry streaks: crisp'], ['1.5', 'dry streaks: soft'], ['2', 'dry streaks: softer'], ['3', 'dry streaks: softest']], (s) => setDV(ui, 'drySoft', +s.value));
      dvSelect('carBeamLimit', 'Other cars\u2019 light and fog', 'Speed, for city traffic and fog. Quick: surfaces leave out car lamps too weak to show there, a car more than 45 m away lights its surroundings with one lamp instead of two, and with halo smoothing (Halo TAA) on, every pixel reads the cars\u2019 fog glow with a quarter of the lookups.', [['off', 'car light and fog: full'], ['quick', 'car light and fog: quick']], (s) => setDV(ui, 'carBeamLimit', s.value));
      dvSelect('streakLimit', 'Streak limit', 'Speed. Skip faint: the road leaves out streaks too weak to see, most of all on a dry road. Fewer and fewest also let only the 24 or 12 strongest lights throw a streak, for busy cities.', [['off', 'streak limit: draw all'], ['faint', 'streak limit: skip faint'], ['fewer', 'streak limit: 24 strongest'], ['fewest', 'streak limit: 12 strongest']], (s) => setDV(ui, 'streakLimit', s.value));
      dvSelect('roadWear', 'Road surface', 'By road type: motorways are fresh asphalt or concrete, town streets old asphalt, back roads chip seal. Each has its own dry and wet streaks and its own wheel tracks: polished, rubbed dark or holding water. Wet streaks also change with the angle you look at, and ripples get larger near the car. The dry part needs dry streaks. 3D road only.', [['off', 'road surface: one for all'], ['by-type', 'road surface: by road type']], (s) => setDV(ui, 'roadWear', s.value));
      dvSelect('carModels', 'Car bodies', 'Modern: five new bodies (saloon, hatchback, SUV, electric fastback, van), each with another kind of lamp. Line-up also parks one of each by the 3D road every 400 m.', [['classic', 'cars: classic'], ['modern', 'cars: modern'], ['lineup', 'cars: modern + line-up']], (s) => setDV(ui, 'carModels', s.value));
      dvSelect('carLamps', 'Headlamp shape', 'The lit front lamps on the modern car bodies. As modelled: each body its own.', [['body', 'headlamps: as modelled'], ['sealed', 'headlamps: sealed beam'], ['halogen', 'headlamps: moulded halogen'], ['modern', 'headlamps: modern']], (s) => setDV(ui, 'carLamps', s.value)),
      dvSelect('signSheeting', 'Sign sheeting', 'How strongly road signs send your light back: old glass beads, high-intensity sheeting, or modern prisms.', [['beads', 'signs: glass beads'], ['sheeting', 'signs: high intensity'], ['prismatic', 'signs: prismatic']], (s) => setDV(ui, 'signSheeting', s.value)),
      dvSelect('signalLamps', 'Traffic signals', 'Bulbs are dimmer and warmer and fade on and off. LEDs are purer and switch at once.', [['fixed', 'signals: standard'], ['bulb', 'signals: bulbs'], ['led', 'signals: LED']], (s) => setDV(ui, 'signalLamps', s.value)),
      dvSelect('minimap', 'Minimap', 'A small map of the road over the picture, with your heading up. Dashed = tunnel, side lines = bridge, yellow bars = crossing, a short side road = junction, dot = speed bump, triangle = roadworks. Filled dots go your way, rings come towards you.', [['off', 'minimap: off'], ['500', 'minimap: next 500 m'], ['1500', 'minimap: next 1.5 km']], (s) => setDV(ui, 'minimap', s.value));
      dvSelect('glareReuse', 'Reuse reflections', 'Speed: on the 3D road, each lamp\'s glare off the wet road starts from where it was in the last frame instead of being searched for from scratch. Less work per frame and less flicker; a new reflection can appear a few frames late. Streaks of lamps and signs that are not close are refreshed every third frame and move with them in between. Needs wet-road reflections in the glare veil on.', [['off', 'reuse reflections: off'], ['on', 'reuse reflections: on']], (s) => setDV(ui, 'glareReuse', s.value));
      dvSelect('apsfGlow', 'APSF glow', 'The soft glow light makes around street lamps and signals after scattering more than once (Narasimhan & Nayar 2003). Shows in mist and fog, from lamps far enough away that the air between is optically thick. Needs the lamp cone on and cone res half, quarter or eighth.', [['off', 'APSF glow: off'], ['0.5', 'APSF glow: 0.5x'], ['1', 'APSF glow: on'], ['2', 'APSF glow: 2x']], (s) => setDV(ui, 'apsfGlow', s.value));
      dvSelect('lampConeRes', 'Cone resolution', 'How the lamp cone is drawn. Legacy: full screen, every pixel checks every lamp. Half / quarter / eighth: one mesh per lamp into a smaller glow image, blended back by depth (faster). Shown only with the lamp cone on and visibility set.', [['legacy', 'cone res: legacy'], ['half', 'cone res: half'], ['quarter', 'cone res: quarter'], ['eighth', 'cone res: eighth']], (s) => setDV(ui, 'lampConeRes', s.value));
      dvSelect('lampClass', 'Lamp class', 'Street-lamp light distribution (lateral spread), the shared table in js/lamp-dist.js: II narrow, III wide (default), IV wider, V symmetric round. Sodium and LED keep their own cutoff edge (the Street lamps setting). Affects the lamp halos and the road lighting option.', [['II', 'lamp class: II (narrow)'], ['III', 'lamp class: III (wide)'], ['IV', 'lamp class: IV (wider)'], ['V', 'lamp class: V (round)']], (s) => setDV(ui, 'lampClass', s.value));
      dvSelect('lampRoad', 'Road lamp light', 'Light on the road under street lamps: off = a plain point source (today), table = the lamp class distribution (pools thrown toward the street side). CPU and GPU drive view.', [['off', 'road lamp light: off'], ['table', 'road lamp light: table']], (s) => setDV(ui, 'lampRoad', s.value));
      btn('trafficHalo', 'Oncoming headlamp scatter: the oncoming lamps light the fog along your line of sight (single scatter). Needs oncoming headlamps (traffic beams) on and air (visibility not clear). Costs frame time.', () => setDV(ui, 'trafficHalo', scatOn(dvOpts(ui)) ? 0 : 16));
      dvSelect('trafficLighting', 'Traffic lighting preset', 'Traffic-lighting preset: applies streetLamps + lamp class + lamp rule together (sodium/LED urban, sodium all-road, LED sparse, no lamps). off (default) leaves the individual controls alone; changing one by hand sets this back to off.', [['off', 'preset: off'], ['sodium-urban', 'preset: sodium urban'], ['led-urban', 'preset: LED urban'], ['sodium-all', 'preset: sodium all'], ['led-sparse', 'preset: LED sparse'], ['no-lamps', 'preset: no lamps']], (sl) => { const v = sl.value; setDV(ui, 'trafficLighting', v); const w = RF.Options.TRAFFIC_LIGHTING[v]; if (w) for (const k in w) setDV(ui, k, w[k]); });   // frenchie (trafficLighting)
      // OHQ: how many cars scatter, the quality level (low..max) and the range row. Greyed while the scatter is off.
      dvSelect('haloCars', 'Scattering cars', 'How many of the nearest oncoming cars light the fog (2 lamps each, at most 16 lamps). More costs frame time.', [['1', 'cars: 1'], ['2', 'cars: 2'], ['4', 'cars: 4'], ['8', 'cars: 8']], (s) => setDV(ui, 'haloCars', +s.value));
      dvSelect('haloQuality', 'Oncoming scatter quality', 'Oncoming headlamp scatter quality: low, medium, high, xhigh or max. A level sets the table size, sampling, blur, culling, shadow maps, car count and range together; custom means the advanced settings match no level. Changing the range row alone keeps the level.', [['low', 'quality: low'], ['medium', 'quality: medium'], ['high', 'quality: high'], ['xhigh', 'quality: xhigh'], ['max', 'quality: max'], ['custom', 'quality: custom']], (s) => { if (s.value !== 'custom') applyHaloLevel(ui, s.value); });
      dvSelect('haloRangeRow', 'Oncoming range', 'How far out oncoming cars spawn, light the road and light the fog, set together: 160, 250, 400 m, or 800 m (light as far as cars spawn, fog 400 m, its limit). custom: set separately in advanced.', [['160', 'range: 160 m'], ['250', 'range: 250 m'], ['400', 'range: 400 m'], ['800', 'range: 800 m'], ['custom', 'range: custom']], (s) => { if (HALO_RANGE_ROW[s.value]) setDVMany(ui, HALO_RANGE_ROW[s.value]); });
      dvSelect('haloRange', 'Oncoming scatter range', 'How far along your line of sight oncoming lamps light the fog. same as air beam = the air beam range (scatter range).', [['0', 'scatter range: same as air beam'], ['120', 'scatter range: 120 m'], ['160', 'scatter range: 160 m'], ['250', 'scatter range: 250 m'], ['400', 'scatter range: 400 m']], (s) => setDV(ui, 'haloRange', +s.value));
      dvSelect('haloBins', 'Scatter bins', 'Scatter distance bins: 4 to 32. A change recompiles nothing; more bins follow the glow more closely and cost more per pixel.', ['4', '6', '8', '12', '16', '24', '32'].map((n) => [n, 'scatter bins: ' + n]), (s) => setDV(ui, 'haloBins', +s.value));
      dvSelect('haloDiv', 'Scatter table divisor', 'Scatter table resolution: auto (the lamp-count rule), or the screen divided by 4, 2.8, 2, 1.8 or 1.4. Clamped so the table fits the GPU texture width (a clamp is shown in the stats).', [['0', 'scatter table: auto'], ['4', 'scatter table: 1/4'], ['2.8', 'scatter table: 1/2.8'], ['2', 'scatter table: 1/2'], ['1.8', 'scatter table: 1/1.8'], ['1.4', 'scatter table: 1/1.4']], (s) => setDV(ui, 'haloDiv', +s.value));
      dvSelect('haloAutoRange', 'Scatter table auto range', 'With scatter table auto: the two table resolutions the lamp-count rule picks between (few lamps in the table: the first, finer; more: the second). 1/4-1/8 is the old rule. It switches back to the coarser one only at 6 lamps, so a car crossing the line does not flicker.', [['4-8', 'auto range: 1/4-1/8'], ['2-4', 'auto range: 1/2-1/4'], ['2-8', 'auto range: 1/2-1/8'], ['1.4-2', 'auto range: 1/1.4-1/2']], (s) => setDV(ui, 'haloAutoRange', s.value));
      dvSelect('haloNearSub', 'Scatter near quality', 'Oncoming lamps within 45 m are drawn into the scatter table several times with finer steps, against shimmer as a close car moves. x4 is the old value; x2 or x1 is cheaper when a car passes close, with a little more shimmer.', [['4', 'near quality: x4'], ['2', 'near quality: x2'], ['1', 'near quality: x1']], (s) => setDV(ui, 'haloNearSub', +s.value));
      dvSelect('haloLampWin', 'Lamp-window steps', 'step5-preview: the depth bin that catches an oncoming lamp\'s crossing also samples a lamp-centred window (K log steps from 24 m in front of the lamp to just past it, plus a few steps a side) instead of the six fixed log steps, which are ~7-8 m apart exactly where the whole glow of a far lamp sits. off = the old schedule, unchanged.', [['off', 'lamp window: off'], ['8', 'lamp window: 8 steps'], ['12', 'lamp window: 12 steps'], ['16', 'lamp window: 16 steps'], ['24', 'lamp window: 24 steps'], ['32', 'lamp window: 32 steps']], (s) => setDV(ui, 'haloLampWin', s.value === 'off' ? 'off' : +s.value));
      dvSelect('haloFarStagger', 'Far lamp stagger', 'halo-temporal (FS): oncoming cars past the stagger distance are split into groups and only one group is redrawn each frame, so their glow is up to K-1 frames old and costs about 1/K. The ms settings keep the age about the same on any device (a fast phone uses more groups, a slow one fewer; under 2 groups it stops). Near cars stay fresh every frame. It only runs with at least 4 far lamps (stops at 2 or fewer). off = every lamp every frame, as before. Ignored with moment: CDF.', [['off', 'far stagger: off'], ['2', 'far stagger: every 2nd frame'], ['3', 'far stagger: every 3rd frame'], ['4', 'far stagger: every 4th frame'], ['6', 'far stagger: every 6th frame'], ['8', 'far stagger: every 8th frame'], ['t50', 'far stagger: every 50 ms'], ['t100', 'far stagger: every 100 ms'], ['t200', 'far stagger: every 200 ms']], (s) => setDV(ui, 'haloFarStagger', s.value));
      dvSelect('haloTaa', 'Halo TAA', 'halo-taa: the oncoming scatter table is built each frame with a small new offset (cells and bin edges) and the picture averages the last 2, 3 or 4 tables, so the jumps between bins and cells smooth out over frames. No motion correction yet: a moving glow trails by up to that many frames, most on near cars. Far stagger is off while this is on. Ignored with moment: CDF. off = one table, as before.', [['off', 'halo TAA: off'], ['2', 'halo TAA: 2 frames'], ['3', 'halo TAA: 3 frames'], ['4', 'halo TAA: 4 frames']], (s) => setDV(ui, 'haloTaa', s.value));
      dvSelect('haloFarFine', 'Far bins fine', 'The last 1 or 2 depth bins (nearest the oncoming lamps, where a coarse table blobs the glow) are built at twice the table resolution, the rest at the table resolution: most of the look of the finer table for part of its cost. Polar is off while this is on. off = one size, as before.', [['off', 'far bins fine: off'], ['1', 'far bins fine: last 1'], ['2', 'far bins fine: last 2']], (s) => setDV(ui, 'haloFarFine', s.value));
      dvSelect('haloTaaJitter', 'Halo TAA jitter', 'With halo TAA on: what moves each frame. edges: all the depth-bin edges shift together (against the glow jumping as a car crosses a bin). grid: the table cells shift by part of a cell (against cell stairs). both: the two together.', [['both', 'TAA jitter: both'], ['edges', 'TAA jitter: edges'], ['grid', 'TAA jitter: grid']], (s) => setDV(ui, 'haloTaaJitter', s.value));
      dvSelect('haloConeEqui', 'Cone-clipped equiangular halo', 'B6: each oncoming lamp bin is clipped to its beam cone and sampled equiangularly about the lamp inside the lit interval, so every sample lands in lit air (off = the shipped 6-step log ladder).', [['off', 'cone-clipped equiangular: off'], ['on', 'cone-clipped equiangular: on']], (s) => setDV(ui, 'haloConeEqui', s.value));
      dvSelect('haloCrossingRefine', 'Scatter crossing refinement', 'Reference-quality quadrature for the one depth bin where an oncoming ray crosses the lamp\'s forward plane. 32 to 2048 steps replace that bin\'s six; the other bins keep the shipped schedule. Very costly, but it removes the six-step lottery on the sharp built-in beams. Off = the old schedule.', [['0', 'crossing refinement: off'], ['8', 'crossing refinement: 8 steps'], ['16', 'crossing refinement: 16 steps'], ['32', 'crossing refinement: 32 steps'], ['64', 'crossing refinement: 64 steps'], ['128', 'crossing refinement: 128 steps'], ['256', 'crossing refinement: 256 steps'], ['512', 'crossing refinement: 512 steps'], ['2048', 'crossing refinement: 2048 steps']], (s) => setDV(ui, 'haloCrossingRefine', +s.value));
      dvSelect('haloRefineNeighbour', 'Refine neighbour bin', 'With crossing refinement on: refine the crossing bin\'s eye-side neighbour too. The trigger sits at the lamp\'s forward-plane crossing, but the glow that lights a pixel below the lamp sits nearer you, usually in the next bin in: at 199 m that bin held 97-99.6% of the row\'s light and refining only the crossing bin left it untouched. About twice the refinement cost.', [['off', 'neighbour bin: off'], ['on', 'neighbour bin: refined']], (s) => setDV(ui, 'haloRefineNeighbour', s.value));
      dvSelect('haloMoment', 'Halo first-moment bins', 'glm5.2: each bin\'s glow mass is placed at its glow-weighted mean depth (the first moment rides in the table\'s free alpha channel) instead of the bin edge, removing the steady dim step at bin edges that the lamp window (P1) leaves. off = the old edge knots, byte for byte; on = a monotone Hermite (Fritsch-Carlson PCHIP) through the means, no hard step; blend = L2d sin² blend (means blended toward the upper edges, pinned at both edges, a zero-new-data fallback ~20-25% better than shipped that does not fully fix either field); moment2 = log-normal second-moment CDF (a second texture carries Σw·s² per bin; the lookup places mass via a renormalized log-normal CDF using the bin\'s own mean and variance, monotone by construction — retires the Hermite clamp apparatus, ~6-8× better than shipped). Pairs with the lamp window; composes with crossing refinement.', [['off', 'moment: off'], ['on', 'moment: on'], ['blend', 'moment: blend'], ['moment2', 'moment: CDF']], (s) => setDV(ui, 'haloMoment', s.value));
      dvSelect('haloJitter', 'Scatter sampling', 'How the oncoming in-scatter table samples each depth slice. even (default): the same points for every cell. interleaved: neighbouring cells sample at four different offsets and are merged by a small blur,, so a narrow beam seen side-on shows as denser beads. jittered: the same plus a fixed random offset per cell, so the beads break up into grain. Softens sharp glow edges by about one table cell.', [['off', 'scatter sampling: even'], ['interleaved', 'scatter sampling: interleaved'], ['jittered', 'scatter sampling: jittered']], (s) => setDV(ui, 'haloJitter', s.value));
      dvSelect('haloBlur', 'Scatter blur', 'Blur of the oncoming in-scatter table before its running totals. light (default since the halo defaults moved in 5dadaa7): 3 cells, merges the 2 x 2 sampling pattern. auto: light when scatter sampling is interleaved or jittered, off when even. light: 3 cells, merges the 2 x 2 sampling pattern. medium: 5 cells with a 3 x 3 pattern. heavy: 7 cells with a 4 x 4 pattern, smoother but softens the beam top edge more.', [['auto', 'scatter blur: auto'], ['off', 'scatter blur: off'], ['light', 'scatter blur: light'], ['medium', 'scatter blur: medium'], ['heavy', 'scatter blur: heavy']], (s) => setDV(ui, 'haloBlur', s.value));
      dvSelect('haloDepthBlur', 'Scatter depth blur', 'Blur of the oncoming in-scatter along each eye ray, over neighbouring depth slices: smooths the pulse as a beam crosses from one slice to the next. light: 3 slices, heavy: 5. Never leaks sideways past a silhouette; a little light can show just in front of a surface.', [['off', 'scatter depth blur: off'], ['light', 'scatter depth blur: light'], ['heavy', 'scatter depth blur: heavy']], (s) => setDV(ui, 'haloDepthBlur', s.value));
      dvSelect('haloConePass', 'Cone pass', 'The nearest oncoming lamps seen side-on (beam axis more than the cone pass angle away from you) are drawn per pixel along the exact part of each eye ray inside their beam, instead of by the scatter table: no slices, so no beads or banding on a narrow beam crossing the view. 1 or 2 lamps. Costs a full-screen pass per lamp. Off by default.', [['off', 'cone pass: off'], ['1', 'cone pass: 1 lamp'], ['2', 'cone pass: 2 lamps']], (s) => setDV(ui, 'haloConePass', s.value));
      dvSelect('trafficShadows', 'Traffic shadows', 'Mountain pass only: one depth map per oncoming car, so air its lamps cannot see (behind a crest, the other leg of a hairpin, past where the beam meets the road) gets none of their glow. The road itself counts; guardrails, trees and cars do not cast yet. 1, 2, 3 or all cars (up to 8). Off by default.', [['off', 'traffic shadows: off'], ['1', 'traffic shadows: 1 car'], ['2', 'traffic shadows: 2 cars'], ['3', 'traffic shadows: 3 cars'], ['all', 'traffic shadows: all cars']], (s) => setDV(ui, 'trafficShadows', s.value));
      dvSelect('shadowRes', 'Traffic shadow map size', 'Size of each oncoming car\'s shadow map. Larger = sharper shadow edges, more GPU memory and render time.', [['512x256', 'shadow map: 512x256'], ['512x512', 'shadow map: 512x512'], ['512x1024', 'shadow map: 512x1024'], ['1024x512', 'shadow map: 1024x512'], ['1024x1024', 'shadow map: 1024x1024'], ['2048x1024', 'shadow map: 2048x1024']], (s) => setDV(ui, 'shadowRes', s.value));
      dvSelect('trafficShadowRoad', 'Traffic shadows on the road', 'With traffic shadows on: the road too is lit only where the oncoming car\'s lamps can see it (a crest shades the road behind it). off: the maps darken the air only.', [['on', 'shadows on road: on'], ['off', 'shadows on road: off']], (s) => setDV(ui, 'trafficShadowRoad', s.value));
      dvSelect('trafficShadowObjects', 'Objects cast traffic shadows', 'With traffic shadows on: guardrails, trees and proxy cars are drawn into the oncoming cars\' shadow maps too, so the air and road behind them stay dark. off: only the road surface casts.', [['on', 'object shadows: on'], ['off', 'object shadows: off']], (s) => setDV(ui, 'trafficShadowObjects', s.value));
      dvSelect('haloWidthStep', 'Scatter sample spacing', 'The oncoming in-scatter table samples every depth bin with six log-spaced points, so the far bins are sampled metres apart and the glow breaks into bands. With this on, each bin gets a sample count from its own width, so the samples spread evenly in depth. 1 m, 0.5 m or 0.25 m: more samples, a slower table. Off by default.', [['off', 'scatter spacing: shipped six per bin'], ['1', 'scatter spacing: 1 m'], ['0.5', 'scatter spacing: 0.5 m'], ['0.25', 'scatter spacing: 0.25 m']], (s) => setDV(ui, 'haloWidthStep', s.value));
      dvSelect('trafficSubTick', 'Traffic motion', 'The traffic is stepped at 20 Hz, so the cars - and the oncoming glow built from their lamps - jump five times a second, whatever the closing speed. With this on, the drawn pose moves smoothly between the steps; the simulation still runs at 20 Hz. Off by default.', [['off', 'traffic motion: 20 Hz steps'], ['on', 'traffic motion: interpolated']], (s) => setDV(ui, 'trafficSubTick', s.value));
      dvSelect('trafficShadowSoft', 'Road shadow softening', 'With traffic shadows on the road: off = hard, stepped shadow edges (one map texel); 2x2 = edges averaged over 4 texels; 3x3 = over 9, softest. All remove the sawtooth where the road surface bends.', [['off', 'road shadow edge: hard'], ['2x2', 'road shadow edge: 2x2'], ['3x3', 'road shadow edge: 3x3']], (s) => setDV(ui, 'trafficShadowSoft', s.value));
      dvSelect('crestOcclusion', 'Crest occlusion', 'Mountain pass only: a crest or cliff between an oncoming car and the air in front of you hides that car\'s glow. Tests the lamp-to-air line against a height map of the road ribbon; costs one more table sample per step. Off by default. Where two legs of a hairpin overlap, each point takes the height of the nearest leg.', [['off', 'crest occlusion: off'], ['on', 'crest occlusion: on']], (s) => setDV(ui, 'crestOcclusion', s.value));
      dvSelect('scatterCull', 'Oncoming in-scatter culling', 'Each oncoming lamp draws only the depth slices and screen cells its beam can light. exact: identical picture, fewer cells drawn (default). fast: also drops the air far from the lamp where its light is under the threshold below; a little different, cheaper. off: draws the whole table for every lamp. GPU drive view only.', [['off', 'in-scatter culling: off'], ['exact', 'in-scatter culling: exact'], ['fast', 'in-scatter culling: fast']], (s) => setDV(ui, 'scatterCull', s.value));
      dvSelect('haloGain', 'Scatter gain', 'Multiplies the oncoming scatter (the glow only). 1 is as computed.', [['0.25', 'scatter gain: x0.25'], ['0.5', 'scatter gain: x0.5'], ['1', 'scatter gain: x1'], ['2', 'scatter gain: x2'], ['4', 'scatter gain: x4']], (s) => setDV(ui, 'haloGain', +s.value));
      btn('scatterMode', 'Air beam method. direct: the scatter is integrated per pixel in the shader (the default). table: one scatter table per frame at half or full res, looked up by distance; objects cost one lookup.', () => cycleScatterMode(ui));
      dvSelect('scatterRes', 'Beam res', 'Scatter table resolution: half (default), full, or quarter, which is cheaper and blurrier, so pair it with strong blur. Table mode only.', [['half', 'beam res: half'], ['full', 'beam res: full'], ['quarter', 'beam res: quarter']], (s) => setDV(ui, 'scatterRes', s.value));
      dvSelect('scatterBlur', 'Beam blur', 'Blur of the scatter table: off, mid (1.5 texels) or strong (3 texels). Table mode only.', [['off', 'beam blur: off'], ['mid', 'beam blur: mid'], ['strong', 'beam blur: strong']], (s) => setDV(ui, 'scatterBlur', s.value));
      btn('scatterCache', 'Scatter table cache: off redraws the table every frame; on redraws only when the lamp pose, beam, fog or size changes. Table mode only.', () => cycleSD(ui, 'scatterCache', ['off', 'on']));
      dvSelect('scatterNearFadeRange', 'Beam near fade', 'Near-eye fade of the table, the metres over which near-eye scatter is weighted in: off (the plain table), short (0.5-3 m), medium (1-10 m, default) or long (2-20 m). Table mode only.', [['off', 'beam near fade: off'], ['short', 'beam near fade: short (0.5-3 m)'], ['medium', 'beam near fade: medium (1-10 m)'], ['long', 'beam near fade: long (2-20 m)']], (s) => setDV(ui, 'scatterNearFadeRange', s.value));
      dvSelect('scatterNearBias', 'Near-eye sampling', 'Table sample placement: off spreads the samples evenly over the eye ray; on moves them out of the empty 0-2 m and 26-120 m bins into 2-26 m, where the road-view noise is, at the same total cost. Table mode only.', [['0', 'near sampling: even'], ['1', 'near sampling: 2-26 m']], (s) => setDV(ui, 'scatterNearBias', +s.value));
      // NE4: scatterQuality has no control of its own any more; the air beam dropdown writes it (NE5). The stored key and precedence are unchanged.
      // NE3 debug: hand-set counts per slice. Commits on change (Enter or leaving the field); the total and hint update while typing.
      const binIn = el('input', { type: 'text', 'data-dv': 'scatterBinCounts', 'aria-label': 'Slice samples (debug)', placeholder: '12 counts', size: 24,
        title: 'Debug: 12 comma-separated sample counts, one per slice: 0-0.5, 0.5-0.8, 0.8-1.35, 1.35-2.2, 2.2-3.6, 3.6-5.9, 5.9-9.7, 9.7-15.9, 15.9-26, 26-43, 43-71, 71-120 m. 0 skips a slice. Empty uses the normal rule. Table mode only; a valid entry overrides the air beam level.' });
      const binTotal = el('span', { class: 'note' }), binHint = el('span', { class: 'note' });
      binHint.style.color = 'red';
      const binShow = () => { const raw = binIn.value.trim(), c = RF.Drive.parseBinCounts(raw); binTotal.textContent = c ? 'total ' + c.reduce((a, b) => a + b, 0) : ''; binHint.textContent = raw && !c ? 'need 12 numbers' : ''; };
      binIn.binShow = binShow; binIn.spans = [binTotal, binHint];
      binIn.addEventListener('input', binShow);
      binIn.addEventListener('change', () => setDV(ui, 'scatterBinCounts', binIn.value.trim()));
      bar.append(binIn, binTotal, binHint);
      btn('scatterCycle', 'Scatter table cycle: off shows one table; 8 keeps eight jitter versions and rotates them (less visible noise). Needs the cache on. Table mode only.', () => cycleDebounced(ui, 'scatterCycle', [0, 8], cv));
      btn('scatterCycleFade', 'Cycle blend: off steps between the eight versions (hard switch); on fades each step into the next, so the shimmer slides with distance. Shown with the beam cycle at 8. Table mode only.', () => cycleSD(ui, 'scatterCycleFade', ['off', 'on']));
      const onMode = el('select', { 'data-dv': 'onMode', 'aria-label': 'Oncoming headlamps', title: 'Symmetric: their lamps carry our design, sampled toward our eye each frame. Generic: approximate low beam. High: generic high beam, always on. High then dip: seeded 150–400 m switch, 5% forget (scenario assumptions). Manual: saved kcd (Spec → Road).' }, ...[['symmetric', 'oncoming: our design'], ['generic', 'oncoming: generic low'], ['high', 'oncoming: high beam (always)'], ['high-dip', 'oncoming: high, then dip'], ['manual', 'oncoming: manual kcd']].map(([value, label]) => el('option', { value }, label)));
      onMode.addEventListener('change', () => setDV(ui, 'onMode', onMode.value)); bar.append(onMode);
      // View angle (horizontal FOV, degrees). Moved here from the sidebar; the saved key is still 'fov'. 30 is the telephoto preset below 45.
      const fov = el('select', { 'data-dv': 'fov', 'aria-label': 'Drive view field of view', title: 'Horizontal field of view of the wide picture (3:4 and square canvases keep its vertical angle and crop the sides). Narrower is more telephoto (the picture is larger). The eye is 1.2 m up, 2 m behind the lamps, 0.37 m left of the car centre (mirrored for left-hand traffic).' }, ...[['30', '30 (extreme telephoto)'], ['45', '45 (telephoto)'], ['60', '60'], ['75', '75'], ['90', '90 (wide)']].map(([v, t]) => el('option', { value: v }, t)));
      fov.addEventListener('change', () => setDV(ui, 'fov', +fov.value)); bar.append(fov);
      const samples = el('select', { 'data-dv': 'samples', 'aria-label': 'supersampling: 1 / 2 / auto', title: 'Samples per pixel for the drive view. 1 is the default. 2 renders objects and foliage at twice the view size (4x the pixels) and is costly on phones. auto uses 2 on canvases up to 1100 px wide and drops to 1 while frames run slow; wider canvases use 1.' }, ...[['1', 'supersampling: 1'], ['2', 'supersampling: 2'], ['auto', 'supersampling: auto']].map(([v, t]) => el('option', { value: v }, t)));
      samples.addEventListener('change', () => setDV(ui, 'samples', samples.value)); bar.append(samples);
      dvSelect('sharpReflectors', 'Sharp reflectors and lane lines', 'Draws far reflectors, lamps and (on the endless road) lane lines at full screen resolution when the picture is smaller than the screen, so they stay clean when the picture is small.', [['off', 'reflectors and lines: as the picture'], ['on', 'reflectors and lines: sharp']], (s) => setDV(ui, 'sharpReflectors', s.value));
      btn('expMode', 'Exposure. Fixed: an absolute EV, so two designs at the same EV are comparable (EV 0 puts 10 cd/m² at white). Auto: the average lit pixel goes to mid grey, so every picture looks exposed and brightness differences hide. Adapt: fixed reference white plus the oncoming veil at the centre of view, updated every frame.', () => setDV(ui, 'expMode', ['fixed', 'auto', 'adapt'][(['fixed', 'auto', 'adapt'].indexOf(dvOpts(ui).expMode) + 1) % 3]));
      btn('evm', 'Half a stop darker', () => setDV(ui, 'ev', Math.max(-8, dvOpts(ui).ev - 0.5)));
      btn('ev', 'Exposure value (click to reset)', () => setDV(ui, 'ev', DV_DEF.ev));
      btn('evp', 'Half a stop brighter', () => setDV(ui, 'ev', Math.min(10, dvOpts(ui).ev + 0.5)));
      btn('glare', 'Eye scatter + contrast-reducing Stiles–Holladay veil: off / dry-low / dry / rain. Round Gaussian scales, capped bright input. Visual approximation, not a calibrated eye/weather model.', () => { const i = DV_GLARE.findIndex((g) => g[0] === RF.Drive.glareLevel(dvOpts(ui).glare)); setDV(ui, 'glare', DV_GLARE[(i + 1) % DV_GLARE.length][0]); });
      btn('oncoming', 'Traffic in the oncoming lane with headlamps on (manual intensity: Spec → Road)', () => setDV(ui, 'oncoming', !dvOpts(ui).oncoming));
      btn('preceding', 'Traffic ahead in our lane, with tail lamps, plates and red reflectors', () => setDV(ui, 'preceding', !dvOpts(ui).preceding));
      btn('trafficMarkers', 'Side marker lamps on traffic cars: small amber front / red rear corner lights in the glare veil (not in the halo table). Off: cars unchanged.', () => setDV(ui, 'trafficMarkers', !dvOpts(ui).trafficMarkers));
      btn('signalConesOn', 'Signal cones: give each traffic-signal head a side-profile visor so heads read from the side (geometry; the lit lamp already glares). Off (default) = shipped heads.', () => { const o = dvOpts(ui); setDV(ui, 'signalConesOn', !o.signalConesOn); });
      btn('crossSignals', 'Cross signals: a signal head for each side road at junctions, facing down that road, on the opposite cycle to ours (green while ours is red). Seen side-on from our lane; in mist its cone glows across the side road. Off (default) = no extra heads.', () => { const o = dvOpts(ui); setDV(ui, 'crossSignals', !o.crossSignals); });
      btn('streakLampPattern', 'Streaks follow the lamp light pattern: a street lamp\'s wet streak uses its light distribution toward the road (the same table as road lamp light), so far lamps lose most of their long streak. Needs road lamp light: table. GPU renderer. Off (default) = flat brightness in every direction.', () => { const o = dvOpts(ui); setDV(ui, 'streakLampPattern', !o.streakLampPattern); });
      btn('streakOcclusion', 'Blocked streaks: a lamp whose light path to its road reflection is blocked by a tree, building or car streaks nothing (one test ray per lamp, so the whole streak goes). Off (default) = nothing blocks a streak.', () => { const o = dvOpts(ui); setDV(ui, 'streakOcclusion', !o.streakOcclusion); });
      btn('wetPatches', 'Patchy wet road: the water film is uneven - puddles (about a quarter of the road) gathered in the wheel ruts and toward the edges, drier on the crown. Puddles are darker and mirror-smooth, so streaks break into bright pieces over them. Off (default) = an even film.', () => { const o = dvOpts(ui); setDV(ui, 'wetPatches', !o.wetPatches); });
      btn('wetVeilStreak', 'Wet glare follows the streak: the glare from the wet road comes from the streaks as drawn (their length, width, tail, gain and blocking) instead of one point at each lamp\'s ideal reflection, so brighter streaks spread more glare. Needs wet-road reflections in the glare veil on. Off (default) = one point per lamp.', () => { const o = dvOpts(ui); setDV(ui, 'wetVeilStreak', !o.wetVeilStreak); });
      btn('wetGlareFlat', 'Flat wet glare (old): on the mountain pass, use the old wet-road glare that treats the road as flat (and the lamp-plane mirror under the bounce plane setting) instead of the reflection found on the real road, which follows crests, dips, bank and curves and drops reflections the road cannot make. Flat scenes are the same either way. Off (default) = the real-road glare.', () => { const o = dvOpts(ui); setDV(ui, 'wetGlareFlat', !o.wetGlareFlat); });   // RIBBONGLARE fallback
      btn('wetGlareEllipse', 'Wet glare ellipse: the glare from each wet-road reflection takes the streak\'s shape - an upright ellipse centred where the streak is brightest, stretched with the streak length (but shorter than the streak) - instead of a point; reflections of one lamp that overlap merge. Near the source the glare spikes melt into the glow. Same total light. Needs wet-road reflections in the glare veil on. Off (default) = a point per reflection.', () => { const o = dvOpts(ui); setDV(ui, 'wetGlareEllipse', !o.wetGlareEllipse); });
      btn('signalLight', 'Signal light: lit signal heads light the road, posts and trees around them (the nearest 8 within 200 m, 600 cd on axis, 15 degree beam). GPU renderer, flat and tile scenes. Off (default) = signals light nothing.', () => { const o = dvOpts(ui); setDV(ui, 'signalLight', !o.signalLight); });
      // NE5: the air beam steps, method, res, blur, cache, cycle, near fade, near sampling and the slice text sit in a collapsed group
      // inside More. It remembers open or closed, as More does.
      const adv = el('details', { class: 'drive-air-adv', 'data-dv-group': 'air-advanced' }, el('summary', { 'aria-controls': 'drive-air-adv-body' }, 'advanced air beam'));
      const advBody = el('div', { class: 'drive-air-adv-body', id: 'drive-air-adv-body' });
      adv.append(advBody); ui.airAdvBody = advBody;
      for (const k of ['scatter', 'scatterMode', 'scatterRes', 'scatterBlur', 'scatterCache', 'scatterCycle', 'scatterCycleFade', 'scatterNearFadeRange', 'scatterNearBias']) { const c = bar.querySelector('[data-dv="' + k + '"]'); if (c) advBody.append(c); }
      advBody.append(binIn, binTotal, binHint);
      // HDX7: the traffic halo's advanced group (a collapsed details, remembered like the air beam's). The air beam gain (scatterGain) joins it from drive-anim.
      const haloAdv = el('details', { class: 'drive-halo-adv', 'data-dv-group': 'halo-advanced' }, el('summary', { 'aria-controls': 'drive-halo-adv-body' }, 'advanced oncoming scatter'));
      const haloBody = el('div', { class: 'drive-halo-adv-body', id: 'drive-halo-adv-body' });
      haloAdv.append(haloBody); ui.haloAdvBody = haloBody;
      for (const k of ['haloRange', 'haloBins', 'haloDiv', 'haloAutoRange', 'haloTaa', 'haloTaaJitter', 'haloFarFine', 'haloConeEqui', 'haloCrossingRefine', 'haloRefineNeighbour', 'haloMoment', 'crestOcclusion', 'haloJitter', 'haloBlur', 'haloDepthBlur', 'haloConePass', 'trafficShadows', 'shadowRes', 'trafficShadowRoad', 'trafficShadowObjects', 'trafficShadowSoft', 'trafficSubTick', 'scatterCull', 'haloGain']) { const c = bar.querySelector('[data-dv="' + k + '"]'); if (c) haloBody.append(c); }
      // Deprecated (Anya, 12-27): the five that did not earn their place. Always starts closed; drive-anim adds the jitter amount and stagger distance. Off, none costs a texture or shader text.
      const oldBody = el('div', { class: 'drive-halo-adv-body' }); ui.haloOldBody = oldBody; ui.haloOldSum = el('summary', {}, 'deprecated');
      haloBody.append(el('details', { class: 'drive-halo-old', 'data-dv-group': 'halo-deprecated' }, ui.haloOldSum, oldBody));
      for (const k of ['haloFarStagger', 'haloWidthStep', 'haloLampWin', 'haloNearSub']) { const c = bar.querySelector('[data-dv="' + k + '"]'); if (c) oldBody.append(c); }
      try { haloAdv.open = localStorage.getItem('flux/driveHaloAdv') === 'true'; } catch (e) { /* ignore */ }
      haloAdv.addEventListener('toggle', () => { try { localStorage.setItem('flux/driveHaloAdv', String(haloAdv.open)); } catch (e) { /* ignore */ } });
      bar.append(haloAdv);
      try { adv.open = localStorage.getItem('flux/driveAirAdv') === 'true'; } catch (e) { /* ignore */ }
      adv.addEventListener('toggle', () => { try { localStorage.setItem('flux/driveAirAdv', String(adv.open)); } catch (e) { /* ignore */ } });
      bar.append(adv);
      // UI (10-29, step C): the controls go into the layout shell (js/drive-layout.js): its staging div is where every creator appends
      // (ui.driveExtras, the old More panel's name), and place() moves each control to its tab. The bar is the shell's root.
      const L = RF.DriveLayout.build(ui, bar), staged = [...bar.children].filter((c) => !c.matches('.dl-top,.dl-strip,.dl-body,.dl-sheet,.dl-staging'));
      L.staging.append(...staged); ui.driveExtras = L.staging;
      wrap.append(bar);
      const ro = el('div', { class: 'drive-readout' }); wrap.append(ro);
      cv.addEventListener('mousemove', (e) => {
        if (ui.display !== 'drive' || !ui.driveShown || !ui.driveShown.res || (RF.DriveAnim && RF.DriveAnim._.V.canvas && !RF.DriveAnim._.V.canvas.hidden)) { ro.textContent = ''; return; }       // the readout probes the CPU recovery picture
        const r = cv.getBoundingClientRect(), d = ui.driveShown, x = (e.clientX - r.left - d.ox) / d.sc, y = (e.clientY - r.top - d.oy) / d.sc;
        if (x < 0 || y < 0 || x >= d.res.w || y >= d.res.h) { ro.textContent = ''; return; }
        const p = RF.Drive.probe(d.res, d.flip ? d.res.w - 1 - x : x, y);
        ro.textContent = fmtL(p.L) + ' cd/m²' + (isFinite(p.depth) ? ' · ' + (p.depth < 100 ? p.depth.toFixed(1) : Math.round(p.depth)) + ' m · ' + p.mat : ' · sky');
      });
      cv.addEventListener('mouseleave', () => { ro.textContent = ''; });
    }
    const o = dvOpts(ui), rv = rvOpts(ui), tm = ui.driveShown && ui.driveShown.tm;
    const pend = ui.dvPending || {}, ov = (k) => (k in pend ? pend[k] : o[k]);   // DD: a debounced button shows its pending value at once
    for (const b of new Set([...bar.querySelectorAll('[data-dv]'), ...[]])) {
      const k = b.dataset.dv;
      if (k === 'scene') b.value = o.mountainPass ? (o.freeRoad ? '__free' : '__pass') : (o.endlessRoad && o.tiles ? '__endless' : o.scene);   // endless-road-v2 (harbert): the endless pick reflects tiles+endlessRoad
      else if (k === 'onMode') b.value = o.onMode;
      else if (k === 'fov') b.value = String(o.fov);
      else if (k === 'sharpReflectors') { b.value = o.sharpReflectors === 'on' ? 'on' : 'off'; b.hidden = !o.gpuRenderer; }
      else if (k === 'samples') b.value = ['1', '2', 'auto'].includes(String(o.samples)) ? String(o.samples) : '1';
      else if (k === 'wetSheen') { b.textContent = 'wet sheen'; b.disabled = !(RF.Drive.wetnessOf(o) > 0 || o.dryStreaks); b.setAttribute('aria-pressed', String(o.wetSheen)); }   // frenchie (dryStreaks): sheen is also meaningful on dry pavement
      else if (k === 'wetModel') { b.textContent = 'streaks: ' + (o.wetModel === 'ggx' ? 'GGX' : 'legacy'); b.disabled = !((RF.Drive.wetnessOf(o) > 0 || o.dryStreaks) && o.wetSheen); b.setAttribute('aria-pressed', String(o.wetModel === 'ggx')); }
      else if (k === 'wetVeil') { b.textContent = 'wet-road veil'; b.disabled = !((RF.Drive.wetnessOf(o) > 0 || o.dryStreaks) && o.wetSheen); b.setAttribute('aria-pressed', String(!!o.wetVeil)); }
      else if (k === 'dryStreaks') { b.textContent = 'dry streaks'; b.disabled = !o.wetSheen; b.setAttribute('aria-pressed', String(!!o.dryStreaks)); }   // frenchie: dry-pavement streak floor (needs wet sheen)
      else if (k === 'wetBounce') { b.textContent = 'wet bounce'; b.disabled = !(RF.Drive.wetnessOf(o) > 0); b.setAttribute('aria-pressed', String(!!o.wetBounce)); }
      else if (k === 'wetBouncePlane') { b.textContent = 'bounce plane'; b.disabled = !(RF.Drive.wetnessOf(o) > 0) || !o.wetBounce; b.setAttribute('aria-pressed', String(!!o.wetBouncePlane)); }
      else if (k === 'roadSurfaces') { b.textContent = 'road surfaces'; b.setAttribute('aria-pressed', String(!!o.roadSurfaces)); }
      else if (k === 'roadSurface') { b.value = ['stock', 'fresh', 'old', 'concrete', 'tar-snake'].includes(o.roadSurface) ? o.roadSurface : 'stock'; b.disabled = !o.roadSurfaces; }   // frenchie (wetBounce): needs a wet road to do anything
      else if (k === 'driveScrub') { b.textContent = 'time scrubber'; b.setAttribute('aria-pressed', String(!!o.driveScrub)); }
      else if (k === 'shape') { b.textContent = rv.shape === 'straight' ? 'straight' : rv.shape.replace(/([RL])$/, ' $1'); b.setAttribute('aria-pressed', String(rv.shape !== 'straight')); }
      else if (k === 'visibility') { b.value = visLabel(o.visibility); b.hidden = !!RF.Drive.weatherOf(o); }   // WX: a weather type sets the visibility
      else if (k === 'weather') { b.value = RF.Drive.weatherOf(o) ? o.weather : 'legacy'; }
      else if (k === 'airLevel') { b.value = RF.Drive.airLevelOf(o); }
      else if (k === 'scatter') { const L = scatLevels(o), j = Math.max(0, L.indexOf(+o.scatter || 0)); [...b.options].forEach((op, i) => { op.textContent = 'air beam: ' + SCAT_NAMES[i] + (o.scatterMode === 'table' && i > 0 ? ' (' + L[i] + ')' : ''); }); b.value = String(j); b.hidden = clearAir(o); }
      else if (k === 'wetGain' || k === 'wetAlong' || k === 'wetAcross' || k === 'wetTail' || k === 'wetRoughDry' || k === 'wetRipple' || k === 'wetRippleSize' || k === 'wetWobble' || k === 'retroStreakCone') { const dflt = { wetGain: '1', wetAlong: '0.25', wetAcross: '0.05', wetTail: 'ggx', wetRoughDry: '1', wetRipple: '0', wetRippleSize: '4', wetWobble: '0', retroStreakCone: '0' }[k], v = String(o[k]), ok = { wetGain: ['0.25', '0.5', '1', '2', '4', '8'], wetAlong: ['0.03', '0.06', '0.1', '0.15', '0.25'], wetAcross: ['0.02', '0.05', '0.08', '0.12'], wetTail: ['ggx', 'beckmann'], wetRoughDry: ['1', '1.5', '2', '3', '4'], wetRipple: ['0', '0.25', '0.5', '1'], wetRippleSize: ['4', '2', '0.6'], wetWobble: ['0', '0.25', '0.5', '1'], retroStreakCone: ['0', '0.33', '1', '2'] }[k]; b.value = ok.includes(v) ? v : dflt; b.disabled = !((RF.Drive.wetnessOf(o) > 0 || o.dryStreaks) && o.wetSheen) || (k !== 'wetGain' && k !== 'wetRipple' && k !== 'wetRippleSize' && k !== 'retroStreakCone' && o.wetModel !== 'ggx'); }   // WETTUNE (WETRIPPLE works with either streak model)
      else if (k === 'markingCondition') { b.value = ['worn', 'faded'].includes(o.markingCondition) ? o.markingCondition : 'new'; }   // MARKCOND
      else if (k === 'markingWet') { b.value = ['standard', 'reflective'].includes(o.markingWet) ? o.markingWet : 'off'; b.disabled = !(RF.Drive.wetnessOf(o) > 0); }   // MARKCOND
      else if (k === 'nightSky') { b.value = o.nightSky === 'real' || o.nightSky === 'moonlit' ? o.nightSky : 'off'; b.hidden = !o.gpuRenderer || !o.mountainPass; }
      else if (k === 'moonShadows') { b.value = o.moonShadows === 'on' ? 'on' : 'off'; b.hidden = !o.gpuRenderer || !o.mountainPass || !(o.nightSky === 'real' || o.nightSky === 'moonlit'); }
      else if (k === 'fogLight') { b.value = o.fogLight === 'on' ? 'on' : 'off'; b.hidden = !o.gpuRenderer || !o.mountainPass; }
      else if (k === 'bounceLight') { b.value = o.bounceLight === 'tunnels' || o.bounceLight === 'full' ? o.bounceLight : 'off'; b.hidden = !o.gpuRenderer || !o.mountainPass; }
      else if (k === 'rainFall') { b.value = ['light', 'steady', 'heavy'].includes(o.rainFall) ? o.rainFall : 'off'; b.hidden = !o.gpuRenderer || !o.mountainPass; }
      else if (k === 'windscreen') { b.value = ['drops', 'wipers'].includes(o.windscreen) ? o.windscreen : 'off'; b.hidden = !o.gpuRenderer || !o.mountainPass || !['light', 'steady', 'heavy'].includes(o.rainFall); }
      else if (k === 'driverAge') { b.value = String(+o.driverAge || 0); b.disabled = !(RF.Drive.glareStrength(o.glare) > 0); b.hidden = !o.gpuRenderer; }
      else if (k === 'eyeModel') { b.value = o.eyeModel || 'off'; b.disabled = o.expMode !== 'adapt' || !(RF.Drive.glareStrength(o.glare) > 0); b.hidden = !o.gpuRenderer; }
      else if (k === 'eyeShare' || k === 'glareComp' || k === 'glareHold') { b.value = String(o[k]); b.disabled = o.expMode !== 'adapt' || !(RF.Drive.glareStrength(o.glare) > 0); b.hidden = !o.gpuRenderer || o.eyeModel !== 'on'; }
      else if (k === 'roadFilm') { b.value = o.roadFilm === 'matte' ? 'matte' : 'glossy'; b.disabled = !(RF.Drive.wetnessOf(o) > 0); b.hidden = !o.gpuRenderer; }
      else if (k === 'drySoft') { b.value = String(+o.drySoft || 1); b.disabled = !(o.dryStreaks && o.wetSheen); b.hidden = !o.gpuRenderer; }
      else if (k === 'carBeamLimit') { b.value = o.carBeamLimit === 'quick' ? 'quick' : 'off'; b.disabled = !o.trafficBeams; b.hidden = !o.gpuRenderer; }
      else if (k === 'streakLimit') { b.value = o.streakLimit || 'off'; b.disabled = !((RF.Drive.wetnessOf(o) > 0 || o.dryStreaks) && o.wetSheen); b.hidden = !o.gpuRenderer; }
      else if (k === 'roadWear') { b.value = o.roadWear === 'by-type' ? 'by-type' : 'off'; b.hidden = !o.gpuRenderer || !o.mountainPass; }
      else if (k === 'carLamps') { b.value = ['sealed', 'halogen', 'modern'].includes(o.carLamps) ? o.carLamps : 'body'; b.disabled = !(o.gpuRenderer && o.detailedModels && (o.carModels === 'modern' || o.carModels === 'lineup')); }
      else if (k === 'signSheeting') b.value = ['beads', 'prismatic'].includes(o.signSheeting) ? o.signSheeting : 'sheeting';
      else if (k === 'signalLamps') b.value = ['bulb', 'led'].includes(o.signalLamps) ? o.signalLamps : 'fixed';
      else if (k === 'carModels') { b.value = ['modern', 'lineup'].includes(o.carModels) ? o.carModels : 'classic'; b.hidden = !o.gpuRenderer; b.disabled = !o.detailedModels; }
      else if (k === 'minimap') b.value = ['500', '1500'].includes(o.minimap) ? o.minimap : 'off';
      else if (k === 'glareReuse') { b.value = o.glareReuse === 'on' ? 'on' : 'off'; b.disabled = !((RF.Drive.wetnessOf(o) > 0 || o.dryStreaks) && o.wetSheen === true && o.wetVeil === true); }
      else if (k === 'distantLights') { b.value = o.distantLights === 'on' ? 'on' : 'off'; b.hidden = !o.mountainPass; }
      else if (k === 'apsfGlow') { b.value = ['0.5', '1', '2'].includes(String(o.apsfGlow)) ? String(o.apsfGlow) : 'off'; b.hidden = clearAir(o) || (o.fogLight === 'on' && !!o.gpuRenderer && !!o.mountainPass) || !RF.Drive.lampConeOn(o) || !['half', 'quarter', 'eighth'].includes(o.lampConeRes); }
      else if (k === 'lampConeRes') { b.value = ['half', 'quarter', 'eighth'].includes(o.lampConeRes) ? o.lampConeRes : 'legacy'; b.hidden = clearAir(o) || !RF.Drive.lampConeOn(o); }
      else if (k === 'lampConeGain') { b.value = ['0.25', '0.5', '1.5', '2'].includes(String(o.lampConeGain)) ? String(o.lampConeGain) : '1'; b.hidden = clearAir(o) || !RF.Drive.lampConeOn(o); }
      else if (k === 'lampCone') { b.value = o.lampCone === 'on' || o.lampCone === 'off' ? o.lampCone : 'auto'; b.hidden = clearAir(o); }
      else if (k === 'lampClass') { b.value = ['II', 'III', 'IV', 'V'].includes(o.lampClass) ? o.lampClass : 'III'; }
      else if (k === 'trafficLighting') { b.value = RF.Options.trafficLightingOf(o); }   // frenchie: preset select re-syncs to the matching preset or off
      else if (k === 'lampRoad') { b.value = o.lampRoad === 'table' ? 'table' : 'off'; }
      else if (k === 'trafficHalo') { b.textContent = 'oncoming headlamp scatter'; b.setAttribute('aria-pressed', String(scatOn(o))); b.disabled = !o.trafficBeams; b.hidden = clearAir(o); }
      else if (k === 'haloCars') { b.value = ['1', '2', '4', '8'].includes(String(o.haloCars)) ? String(o.haloCars) : '8'; b.hidden = clearAir(o); b.disabled = !(scatOn(o) && o.trafficBeams); }
      else if (k === 'haloQuality') { b.value = RF.Drive.haloLevelOf(o); b.hidden = clearAir(o); b.disabled = !(scatOn(o) && o.trafficBeams); }
      else if (k === 'haloRangeRow') { b.value = haloRangeRowOf(o); b.disabled = !(scatOn(o) && o.trafficBeams); }
      else if (k === 'haloRange') { b.value = ['120', '160', '250', '400'].includes(String(o.haloRange)) ? String(o.haloRange) : '0'; b.hidden = clearAir(o); }
      else if (k === 'haloBins') { b.value = String(['4', '6', '8', '12', '16', '24', '32'].includes(String(o.haloBins)) ? o.haloBins : 24); b.hidden = clearAir(o); }
      else if (k === 'haloDiv') { b.value = ['2', '4', '2.8', '1.8', '1.4'].includes(String(o.haloDiv)) ? String(o.haloDiv) : '0'; b.hidden = clearAir(o); }
      else if (k === 'haloJitter') { b.value = ['interleaved', 'jittered'].includes(o.haloJitter) ? o.haloJitter : 'off'; b.hidden = clearAir(o); }
      else if (k === 'haloBlur') { b.value = ['off', 'light', 'medium', 'heavy'].includes(o.haloBlur) ? o.haloBlur : 'auto'; b.hidden = clearAir(o); }
      else if (k === 'haloDepthBlur') { b.value = ['light', 'heavy'].includes(o.haloDepthBlur) ? o.haloDepthBlur : 'off'; b.hidden = clearAir(o); }
      else if (k === 'haloAutoRange') { b.value = ['2-4', '2-8', '1.4-2'].includes(o.haloAutoRange) ? o.haloAutoRange : '4-8'; b.hidden = clearAir(o) || +o.haloDiv > 0; }
      else if (k === 'haloNearSub') { if (ui.haloOldSum) { const n = [['haloFarStagger', 'off'], ['haloWidthStep', 'off'], ['haloLampWin', 'off'], ['haloNearSub', '1']].filter(([q, d]) => String(o[q]) !== d).length; ui.haloOldSum.textContent = 'deprecated' + (n ? ' (' + n + ' in use)' : ''); ui.haloOldSum.parentElement.hidden = clearAir(o); } b.value = ['1', '2'].includes(String(o.haloNearSub)) ? String(o.haloNearSub) : '4'; b.hidden = clearAir(o); }
      else if (k === 'haloLampWin') { b.value = ['off', '8', '12', '16', '24', '32'].includes(String(o.haloLampWin)) ? String(o.haloLampWin) : 'off'; b.hidden = clearAir(o); b.disabled = !!o.haloCrossingRefine; }
      else if (k === 'haloFarStagger') { b.value = ['2', '3', '4', '6', '8', 't50', 't100', 't200'].includes(String(o.haloFarStagger)) ? String(o.haloFarStagger) : 'off'; b.hidden = clearAir(o); }
      else if (k === 'haloTaa') { b.value = ['2', '3', '4'].includes(String(o.haloTaa)) ? String(o.haloTaa) : 'off'; b.hidden = clearAir(o); }
      else if (k === 'haloFarFine') { b.value = ['1', '2'].includes(String(o.haloFarFine)) ? String(o.haloFarFine) : 'off'; b.hidden = clearAir(o); }
      else if (k === 'haloTaaJitter') { b.value = ['edges', 'grid'].includes(o.haloTaaJitter) ? o.haloTaaJitter : 'both'; b.hidden = clearAir(o); b.disabled = !['2', '3', '4'].includes(String(o.haloTaa)); }
      else if (k === 'haloConeEqui') { b.value = o.haloConeEqui === 'on' ? 'on' : 'off'; b.hidden = clearAir(o); }
      else if (k === 'haloCrossingRefine') { b.value = ['8', '16', '32', '64', '128', '256', '512', '2048'].includes(String(o.haloCrossingRefine)) ? String(o.haloCrossingRefine) : '0'; b.hidden = clearAir(o); }
      else if (k === 'haloRefineNeighbour') { b.value = o.haloRefineNeighbour === 'on' ? 'on' : 'off'; b.hidden = clearAir(o); b.disabled = !+o.haloCrossingRefine; }
      else if (k === 'haloMoment') { b.value = ['off', 'on', 'blend', 'moment2'].includes(String(o.haloMoment)) ? String(o.haloMoment) : 'off'; b.hidden = clearAir(o); }
      else if (k === 'haloConePass') { b.value = ['1', '2'].includes(String(o.haloConePass)) ? String(o.haloConePass) : 'off'; b.hidden = clearAir(o); }
      else if (k === 'trafficShadows') { b.value = ['1', '2', '3', 'all'].includes(String(o.trafficShadows)) ? String(o.trafficShadows) : 'off'; b.hidden = !o.mountainPass; }
      else if (k === 'shadowRes') { b.value = ['512x256', '512x512', '512x1024', '1024x1024', '2048x1024'].includes(o.shadowRes) ? o.shadowRes : '1024x512'; b.hidden = !o.mountainPass || !['1', '2', '3', 'all'].includes(String(o.trafficShadows)); }
      else if (k === 'trafficShadowSoft') { b.value = ['off', '3x3'].includes(o.trafficShadowSoft) ? o.trafficShadowSoft : '2x2'; b.hidden = !o.mountainPass || !['1', '2', '3', 'all'].includes(String(o.trafficShadows)) || o.trafficShadowRoad === 'off'; }
      else if (k === 'trafficShadowObjects') { b.value = o.trafficShadowObjects === 'off' ? 'off' : 'on'; b.hidden = !o.mountainPass || !['1', '2', '3', 'all'].includes(String(o.trafficShadows)); }
      else if (k === 'trafficShadowRoad') { b.value = o.trafficShadowRoad === 'off' ? 'off' : 'on'; b.hidden = !o.mountainPass || !['1', '2', '3', 'all'].includes(String(o.trafficShadows)); }
      else if (k === 'trafficSubTick') { b.value = o.trafficSubTick === 'on' ? 'on' : 'off'; b.hidden = false; }
      else if (k === 'haloWidthStep') { b.value = ['1', '0.5', '0.25'].includes(String(o.haloWidthStep)) ? String(o.haloWidthStep) : 'off'; b.hidden = clearAir(o); }
      else if (k === 'crestOcclusion') { b.value = o.crestOcclusion === 'on' ? 'on' : 'off'; b.hidden = clearAir(o) || !o.mountainPass; }
      else if (k === 'scatterCull') { b.value = ['off', 'fast'].includes(o.scatterCull) ? o.scatterCull : 'exact'; b.hidden = clearAir(o); }
      else if (k === 'haloGain') { b.value = ['0.25', '0.5', '2', '4'].includes(String(o.haloGain)) ? String(o.haloGain) : '1'; b.hidden = clearAir(o); }
      else if (k === 'scatterMode') { b.textContent = 'air beam mode: ' + (o.scatterMode === 'table' ? 'table' : 'direct'); b.hidden = clearAir(o); b.setAttribute('aria-pressed', String(o.scatterMode === 'table')); }
      else if (k === 'scatterRes') { b.value = ['full', 'quarter'].includes(ov('scatterRes')) ? ov('scatterRes') : 'half'; b.hidden = clearAir(o); b.disabled = o.scatterMode !== 'table'; }
      else if (k === 'scatterQuality') { b.value = ['baseline', 'low', 'medium', 'high', 'max'].includes(o.scatterQuality) ? o.scatterQuality : 'steps'; b.hidden = clearAir(o) || o.scatterMode !== 'table'; }
      else if (k === 'scatterBlur') { b.value = o.scatterBlur === 'mid' || o.scatterBlur === 'strong' ? o.scatterBlur : 'off'; b.hidden = clearAir(o); b.disabled = o.scatterMode !== 'table'; }
      else if (k === 'scatterCache') { b.textContent = 'beam cache: ' + (o.scatterCache === 'on' ? 'on' : 'off'); b.hidden = clearAir(o); b.disabled = o.scatterMode !== 'table'; }
      else if (k === 'scatterNearFadeRange') { b.value = fadeName(o); b.hidden = clearAir(o); b.disabled = o.scatterMode !== 'table'; }
      else if (k === 'scatterNearBias') { b.value = +o.scatterNearBias > 0 ? '1' : '0'; b.hidden = clearAir(o) || o.scatterMode !== 'table'; }
      else if (k === 'scatterBinCounts') { if (document.activeElement !== b) b.value = o.scatterBinCounts || ''; b.hidden = o.scatterMode !== 'table'; b.spans.forEach((s) => { s.hidden = b.hidden; }); b.binShow(); }
      else if (k === 'scatterCycle') { b.textContent = 'beam cycle: ' + (ov('scatterCycle') === 8 ? '8' : 'off'); b.hidden = clearAir(o); b.disabled = o.scatterMode !== 'table' || o.scatterCache !== 'on'; }
      else if (k === 'scatterCycleFade') { b.textContent = 'cycle blend: ' + (o.scatterCycleFade === 'on' ? 'on' : 'off'); b.setAttribute('aria-pressed', String(o.scatterCycleFade === 'on')); b.hidden = clearAir(o) || ov('scatterCycle') !== 8; b.disabled = o.scatterMode !== 'table' || o.scatterCache !== 'on'; }
      else if (k === 'wetness') { const slider = !!o.cabinWetnessSlider; b.hidden = slider; if (!slider) { b.textContent = 'road: ' + wetLabel(RF.Drive.wetnessOf(o)); b.setAttribute('aria-pressed', String(RF.Drive.wetnessOf(o) > 0)); } }
      else if (k === 'wetnessSlider') { b.hidden = !o.cabinWetnessSlider; if (!b.hidden && document.activeElement !== b) b.value = String(RF.Drive.wetnessOf(o)); }   // ayrton 11-04: the slider mirrors wetness; not focused = sync from option (authoritative on its own input event per nemo's display-lag note)
      else if (k === 'expMode') { b.textContent = o.expMode; b.setAttribute('aria-pressed', String(o.expMode === 'fixed')); }
      else if (k === 'evm') b.textContent = '−';
      else if (k === 'evp') b.textContent = '+';
      else if (k === 'ev') { b.textContent = 'EV ' + (o.ev >= 0 ? '+' : '−') + Math.abs(o.ev).toFixed(1) + (tm ? ' · white ' + fmtL(tm.white) + ' cd/m²' : ''); b.setAttribute('aria-pressed', 'false'); }
      else if (k === 'glare') { const lvl = RF.Drive.glareLevel(RF.Drive.capGlare(o.glare)), capped = lvl !== RF.Drive.glareLevel(o.glare); b.textContent = 'glare ' + lvl + (capped ? ' (capped: reduced motion)' : ''); b.setAttribute('aria-pressed', String(RF.Drive.glareStrength(RF.Drive.capGlare(o.glare)) > 0)); }
      else { b.textContent = { people: 'people', animals: 'deer', signs: 'signs', oncoming: 'oncoming', preceding: 'preceding', trafficMarkers: 'markers', signalConesOn: 'signal cones', crossSignals: 'cross signals', signalLight: 'signal light', streakLampPattern: 'streak lamp pattern', streakOcclusion: 'blocked streaks', wetPatches: 'patchy wet road', wetVeilStreak: 'wet glare follows streak', wetGlareFlat: 'flat wet glare (old)', wetGlareEllipse: 'wet glare ellipse' }[k] || k; b.setAttribute('aria-pressed', String(!!o[k])); }
      if (k === 'wetPatches') b.disabled = !(RF.Drive.wetnessOf(o) > 0);   // the registry's wetOn
      if (k === 'streakLampPattern' || k === 'streakOcclusion' || k === 'wetVeilStreak' || k === 'wetGlareFlat' || k === 'wetGlareEllipse') b.disabled = !(RF.Drive.wetnessOf(o) > 0 && o.wetSheen === true) || ((k === 'wetVeilStreak' || k === 'wetGlareFlat' || k === 'wetGlareEllipse') && o.wetVeil !== true);   // the registry's wetOn + wetSheenOn (+ wetVeilOn)
    }
    const rd = roadModel(ui);
    if (rd) {
      const road = rd.mdl.road;
      let aim = ui.driveBar.querySelector('[data-dv-aim]');
      if (!aim) { aim = el('span', { class: 'drive-aim', 'data-dv-aim': '' }); ui.driveExtras.append(aim); }
      const aimText = road.aim === 'manual' ? 'manual road aim ' + road.aimPct + '%' : 'aimed per ' + (md(ui).preset || 'Spec judge').replace(/-/g, ' ').toUpperCase();
      aim.textContent = 'Our beam + symmetric oncoming: ' + aimText;
      aim.title = 'Lookup shift H ' + rd.sh[0].toFixed(3) + '°, V ' + rd.sh[1].toFixed(3) + '°; fine far field with wide-field fallback. Both lamps use this same aimed lookup.';
      const symmetric = ui.driveBar.querySelector('[data-dv=onMode] option[value=symmetric]');
      symmetric.textContent = 'oncoming: our design · ' + aimText;
      ui.driveBar.querySelector('[data-dv=oncoming]').title = 'Oncoming lamps: ' + o.onMode + (o.onMode === 'symmetric' ? ' · ' + aimText : '') + '. Lamp selection in Lighting > Oncoming.';
      // UI step C: the strip button stays 'oncoming'; the aim is in its title and in Lighting > Oncoming
    }
    RF.DriveLayout.place(ui);
  }
  // Result → Drive: what the driver sees. The beam lookup, the scene and the render are cached; exposure only redoes the tone map.
  // ---------------------------------------------------------------- the CPU driver's-eye still (LAZYCPU)
  // drive.js renders the still on the CPU (~2.5 s for a medium air beam). While the GPU drive view is showing nothing reads it
  // except the click probe (ensureCpuStill), so drawDrive skips it then. Fixed and adapt exposure: auto exposure freezes from the
  // still's tone map, so it keeps the CPU still on every redraw. (Adapt was excluded until 11-28; the GPU view's adapt reads its own glare sources.)
  let cpuStillRenders = 0;
  function cpuStill(ui, rd, o, rv) {
    const gameLamp = ui.dvAnim && ui.dvAnim.gameMode && ui.dvAnim.gameLamp, dm = gameLamp ? gameLamp.scene.modeD : md(ui), beamG = gameLamp ? gameLamp.G : ui.spec && ui.spec.G;
    const road = rd.mdl.road, mirrored = dm.traffic === 'LHT', key = RF.Options.cacheKey('stillFrame', o, [rd.laneDrive, rv.shape, lampTint(ui)]);   // 3-P: cache key derived from registry metadata (B3)
    if (!rd.drive || rd.drive.key !== key) {
      cpuStillRenders++; const t0 = performance.now(), sm = DV_SMOOTH[o.smooth] || DV_SMOOTH.smooth, lut = RF.Drive.lutFrom(rd.mkI(sm[0], sm[1], sm[2])), sp = parseShape(rv.shape), A = sp ? RF.Road.arc(sp.R, sp.dir) : null;
      const scene = RF.Drive.buildScene(o.scene, { Lw: rd.laneDrive, A, us: roadIsUs(o, dm), seed: 7, reflectiveClothing: o.reflectiveClothing, foliageSeed: o.seed }, { people: o.people, animals: o.animals, signs: o.signs, oncoming: o.oncoming ? { dist: o.onDist, kcd: o.onKcd } : null, preceding: o.preceding ? { dist: o.preDist } : null, trafficMarkers: !!o.trafficMarkers });
      if (o.onMode !== 'manual') RF.Drive.Headlamp.apply(scene.objects, { mode: o.onMode, kcd: o.onKcd, seed: o.seed, lut, conv: (beamG && beamG.conv) || dm.conv || 'A' });
      const W = o.res, H = Math.round(W * 9 / 16);
      const res = RF.Drive.render({ w: W, h: H, hfov: o.fov, eye: RF.Drive.eyeFor(), lamps: rd.mdl.lamps, lut, conv: (beamG && beamG.conv) || dm.conv || 'A', arc: A, lane: rd.laneDrive, scene, lampRGB: lampTint(ui), look: { wet: RF.Drive.wetnessOf(o) > 0, wetness: RF.Drive.wetnessOf(o), wetSheen: o.wetSheen, powerlineReflectance: o.powerlineReflectance, wetModel: o.wetModel, wetGain: o.wetGain, wetAlong: o.wetAlong, wetAcross: o.wetAcross, wetTail: o.wetTail, wetRoughDry: o.wetRoughDry, wetRipple: o.wetRipple, wetRippleSize: o.wetRippleSize, wetWobble: o.wetWobble, retroStreakCone: o.retroStreakCone, streakLampPattern: o.streakLampPattern === true, streakOcclusion: o.streakOcclusion === true, markingCondition: o.markingCondition, markingWet: o.markingWet, wetPatches: o.wetPatches === true, visibility: o.visibility, scatter: o.scatter, scatterMode: o.scatterMode, scatterRes: o.scatterRes, scatterBlur: o.scatterBlur, scatterCache: o.scatterCache, scatterCycle: o.scatterCycle, scatterNearFade: o.scatterNearFade, scatterNearFadeRange: o.scatterNearFadeRange, scatterNearBias: o.scatterNearBias, scatterBinCounts: o.scatterBinCounts, scatterQuality: o.scatterQuality, scatterGain: o.scatterGain, RL: o.RL / 1000, ambient: o.ambient } });
      rd.drive = { key, res, sources: RF.Drive.glareSources(scene.objects, undefined, undefined, { lights: scene.lights || [], lampClass: o.lampClass, lampKind: o.streetLamps }), ms: performance.now() - t0, tmKey: '' };
    }
    const D = rd.drive, tmKey = JSON.stringify([o.expMode, o.ev, o.glare]);
    if (D.tmKey !== tmKey) {
      D.tm = RF.Drive.tonemap(D.res, { mode: o.expMode, ev: o.ev, glare: o.glare, sources: D.sources }); D.tmKey = tmKey;
      const c2 = D.img || document.createElement('canvas'); c2.width = D.res.w; c2.height = D.res.h; c2.getContext('2d').putImageData(new ImageData(D.tm.px, D.res.w, D.res.h), 0, 0); D.img = c2;
    }
    return { D, mirrored };
  }
  // Where the still sits in the canvas box (no canvas write, so reading it cannot clear the canvas).
  // UI step C: in the Drive layout the picture sits in the stage between the panels; b = the stage box in the canvas (null = the whole canvas)
  function stillPlace(D, w, h, mirrored, b) {
    const W = D.res.w, H = D.res.h, bx = b ? b.x : 0, by = b ? b.y : 0, bw = b ? b.w : w, bh = b ? b.h : h, sc = Math.min(bw / W, bh / H);
    return { ox: bx + (bw - W * sc) / 2, oy: by + (bh - H * sc) / 2, sc, flip: mirrored };
  }
  const stageOf = (ui, cv) => (RF.DriveLayout ? RF.DriveLayout.stageBox(ui, cv) : null);
  function paintStill(ui, box, ctx, D, mirrored) {
    const W = D.res.w, H = D.res.h, p = stillPlace(D, box.w, box.h, mirrored, stageOf(ui, document.getElementById('heat-canvas'))), ox = p.ox, oy = p.oy, sc = p.sc;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    if (mirrored) { ctx.save(); ctx.translate(ox + W * sc, oy); ctx.scale(-sc, sc); ctx.drawImage(D.img, 0, 0); ctx.restore(); } else ctx.drawImage(D.img, ox, oy, W * sc, H * sc);
    ui.driveShown = { res: D.res, tm: D.tm, ox, oy, sc, flip: mirrored };
  }
  // The GPU drive view is on screen and healthy: the CPU still is not needed for it. Set false to force the still (test hook).
  function skipStill(ui, o) {
    return !RF.SpecUI.forceCpuStill && o.expMode !== 'auto' && !!o.gpuRenderer;   // LAZYCPU2b (claude 11-28): the expanded view too. It covers the page (fixed, inset 0), so the still under it is never seen; closePop() redraws, and drawDrive paints the still then if the GPU view did not come back.   // LAZYCPU2 (claude 11-28): adapt too. The GPU view's adapt computes its own glare sources (drive-anim.js adaptK frameSources); only auto exposure reads the still's tone map (sync I.tm -> V.kAuto)
  }
  function gpuShowing(o) {
    const V = RF.DriveAnim && RF.DriveAnim._ && RF.DriveAnim._.V;
    return !!(V && V.canvas && !V.canvas.hidden && V.three && !V.gpuFailure && !V.lost && o.gpuRenderer);
  }
  // Fixed exposure: the white level is L_REF / 2^ev, the same number the still's tone map would give, so the EV label is unchanged.
  function lazyStill(o) {
    return { res: null, tm: { white: RF.Drive.L_REF / Math.pow(2, o.ev || 0) }, lazy: true };
  }
  // Readers that need the still (the click probe) call this. It renders on demand, returns the still's placement, or null.
  function ensureCpuStill(ui) {
    const s = ui.driveShown;
    if (s && s.res) return s;
    const rd = roadModel(ui), cv = document.getElementById('heat-canvas');
    if (!rd || !cv) return null;
    const { D, mirrored } = cpuStill(ui, rd, dvOpts(ui), rvOpts(ui));
    const r = cv.getBoundingClientRect(), p = stillPlace(D, r.width, r.height, mirrored, stageOf(ui, cv));
    ui.driveShown = { res: D.res, tm: D.tm, ox: p.ox, oy: p.oy, sc: p.sc, flip: mirrored };
    return ui.driveShown;
  }

  function drawDrive(ui, cv, view) {
    const gameLamp = ui.dvAnim && ui.dvAnim.gameMode && ui.dvAnim.gameLamp, dm = gameLamp ? gameLamp.scene.modeD : md(ui), beamG = gameLamp ? gameLamp.G : ui.spec && ui.spec.G;
    const box = RF.Render.fitCanvas(cv), ctx = cv.getContext('2d'), rd = roadModel(ui), o = dvOpts(ui), rv = rvOpts(ui);
    driveTools(ui, cv);
    ctx.setTransform(box.dpr, 0, 0, box.dpr, 0, 0); ctx.fillStyle = '#05060a'; ctx.fillRect(0, 0, box.w, box.h);
    const cap = document.getElementById('right-caption'), cb = document.getElementById('colorbar'); cb.innerHTML = '';
    const dscene = RF.Drive.scenes[o.scene];
    cap.textContent = 'Drive · what the driver sees · ' + (dscene ? dscene.label.toLowerCase() : 'pass') + ' · ' + (rv.shape === 'straight' ? 'straight' : rv.shape.replace(/([RL])$/, ' m $1') + ' bend') + ' · ' + wetLabel(RF.Drive.wetnessOf(o));
    if (!rd) { ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '12px system-ui'; ctx.fillText('The drive view appears when the trace has been judged.', 14, 80); return; }
    const road = rd.mdl.road, mirrored = dm.traffic === 'LHT';
    const lazy = skipStill(ui, o);
    const still = lazy ? null : cpuStill(ui, rd, o, rv);
    if (still) paintStill(ui, box, ctx, still.D, still.mirrored);
    else ui.driveShown = lazyStill(o);
    driveTools(ui, cv);      // the EV button shows the white level of THIS picture
    if (RF.DriveAnim) RF.DriveAnim.sync(ui, cv, { rd, o, lampRGB: lampTint(ui), designName: ui.store.scene.name, lampCct: ui.store.scene.source && ui.store.scene.source.cct, A: parseShape(rv.shape) ? RF.Road.arc(parseShape(rv.shape).R, parseShape(rv.shape).dir) : null, mirrored, us: roadIsUs(o, dm), conv: (beamG && beamG.conv) || dm.conv || 'A', tm: still ? still.D.tm : null, setDV: (u, k, v, quiet) => { if (quiet) { dvOpts(u)[k] = v; if (u.dvBase && k !== 'playing') u.dvBase[k] = v; persistDV(u); } else setDV(u, k, v); },   // glm5.2 T4: quiet path (speed slider) was bypassing serialize() (no defaultsVersion stamp) and dvBase (GAME-LEAK during minigame) — now matches the non-quiet path minus redrawSpec
      lut: () => { const sm = DV_SMOOTH[o.smooth] || DV_SMOOTH.smooth; if (!rd.animLut || rd.animLut.k !== o.smooth) rd.animLut = { k: o.smooth, lut: RF.Drive.lutFrom(rd.mkI(sm[0], sm[1], sm[2])) }; return rd.animLut.lut; },
      groundKey: RF.Options.cacheKey('ground', o, [rd.laneDrive, roadIsUs(o, dm), rv.shape, mirrored]), toolbar: ui.driveBar });   // 3-P cache key derived from registry metadata (B3)
    if (lazy && !gpuShowing(o)) {          // the GPU did not take over after all: paint the CPU still now
      const late = cpuStill(ui, rd, o, rv); paintStill(ui, box, ctx, late.D, late.mirrored); driveTools(ui, cv);
    }
    cb.append(el('div', { class: 'cb-labels', title: 'Fixed: EV 0 puts 10 cd/m² at display white and each stop doubles it, so two designs at the same EV are comparable. Auto: the geometric mean of the lit pixels goes to mid grey (plus the EV offset). Hover the picture for the luminance under the pointer. ' + (still ? 'Rendered in ' + Math.round(still.D.ms) + ' ms: ' : 'GPU view on, CPU still not rendered: ') + road.mountH.toFixed(2) + ' m lamps, ' + (road.two ? 'two' : 'one') + '.' }, el('span', {}, o.expMode + ' exposure · display white = ' + fmtL((still ? still.D.tm : ui.driveShown.tm).white) + ' cd/m²')));
  }

  const driveReadout = (ui) => ui.driveShown && ui.driveShown.res && !(RF.DriveAnim && RF.DriveAnim._.V.canvas && !RF.DriveAnim._.V.canvas.hidden) ? 'Hover the picture for the luminance (cd/m²), distance and material under the pointer.' : '';
  // Far field → road: the lane lines and the horizon in degrees, as the right-hand lamp sees them on the car
  function drawRoadOverlay(ctx, ui, view, a, b) {
    const rd = roadModel(ui); if (!rd) return;
    const L = rd.mdl.lamps[rd.mdl.lamps.length - 1], conv = (ui.spec.G && ui.spec.G.conv) || 'A', sh = rd.sh, mir = rd.mir;
    const P = (x, y) => { const hv = RF.FarField.hvOf([x, y - L[1], -L[2]], conv); return view.toScreen(mir * hv[0] + sh[0], hv[1] + sh[1]); };
    ctx.save(); ctx.beginPath(); ctx.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.clip();
    const Lw = rd.lane, poly = (y, dash, col) => { ctx.setLineDash(dash); ctx.strokeStyle = col; ctx.lineWidth = 1.3; ctx.beginPath(); let first = true; for (let x = 4; x <= 400; x *= 1.08) { const p = P(x, y); if (first) { ctx.moveTo(p[0], p[1]); first = false; } else ctx.lineTo(p[0], p[1]); } ctx.stroke(); ctx.setLineDash([]); };
    poly(-Lw / 2, [], 'rgba(255,255,255,0.7)'); poly(Lw / 2, [8, 6], 'rgba(200,205,215,0.6)'); poly(1.5 * Lw, [], 'rgba(255,255,255,0.7)');   // grey centre line: amber dashes are the spec's
    const hz = view.toScreen(0, sh[1])[1]; ctx.setLineDash([2, 4]); ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.beginPath(); ctx.moveTo(a[0], hz); ctx.lineTo(b[0], hz); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = '10px system-ui, sans-serif'; ctx.fillText('horizon (lamp ' + L[2].toFixed(2) + ' m up)', a[0] + 4, hz - 3);
    ctx.restore();
  }
  // ---------------------------------------------------------------- hover cards
  const KIND = { point: 'test point', zone: 'zone', sum: 'sum of points', gradient: 'cut-off sharpness scan', linearity: 'cut-off straightness' };
  // the spec item under a screen point of the far-field view, matched where the overlay draws it (shifted by the judge's
  // aim). Points and lines beat zones; of overlapping zones the smallest wins.
  function itemAt(ui, view, x, y) {
    if (!ffOpts(ui).overlay) return null;
    const s = ui.ffShown || ui.spec, ev = s && s.ev, sh = ev ? ev.shift : [0, 0];
    const S = (h, v) => view.toScreen(h + sh[0], v + sh[1]), c = view.toContent(x, y), H = c[0] - sh[0], Vv = c[1] - sh[1];
    const dist = (p) => Math.hypot(p[0] - x, p[1] - y);
    const seg = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)) : 0; return Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y); };
    const area = (P) => { let A = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; A += p[0] * q[1] - q[0] * p[1]; } return Math.abs(A) / 2; };
    let best = null, bs = Infinity;
    for (const it of RF.Spec.itemsOf(md(ui))) {
      let sc = Infinity;
      if (it.kind === 'point') { const d = dist(S(it.h, it.v)); if (d <= 9) sc = d; }
      else if (it.kind === 'sum') { for (const q of it.pts) { const d = dist(S(q[0], q[1])); if (d <= 9) sc = Math.min(sc, d); } }
      else if (it.kind === 'gradient') { const d = seg(S(it.h, it.v0), S(it.h, it.v1)); if (d <= 6) sc = 10 + d; }
      else if (it.kind === 'linearity') { for (const hh of it.hs) { const d = seg(S(hh, it.v0), S(hh, it.v1)); if (d <= 6) sc = Math.min(sc, 10 + d); } }
      else if (it.kind === 'zone' && it.poly && RF.Spec.inPoly(it.poly, H, Vv)) sc = 100 + area(it.poly);
      if (sc < bs) { bs = sc; best = it; }
    }
    return best;
  }
  function hideCard(cv) { const c = cv && cv.parentElement && cv.parentElement.querySelector('.spec-card'); if (c) c.hidden = true; }
  // a card for one spec item at screen (x, y): what the rule asks, what was measured, the verdict in words
  function showCard(ui, cv, it, x, y) {
    const wrap = cv.parentElement; let card = wrap.querySelector('.spec-card');
    if (!card) { card = el('div', { class: 'spec-card' }); wrap.append(card); }
    const s = ui.ffShown || ui.spec, ev = s && !s.preview ? s.ev : null, rows = ev ? ev.rows.filter((r) => r.id === it.id) : [];
    const words = { pass: 'passes', fail: 'fails', unsure: 'unsure: the ±2σ noise band crosses the limit (more rays would settle it)' };
    card.innerHTML = '';
    card.append(el('div', { class: 'sc-h' }, el('b', {}, it.name), ' ', el('span', {}, KIND[it.kind] || it.kind)));
    if (it.kind === 'point') card.append(el('div', { class: 'sc-l' }, 'at H ' + (+it.h).toFixed(2) + '°, V ' + (+it.v).toFixed(2) + '°'));
    if (rows.length) for (const r of rows) {
      const t = rowText(r);
      card.append(el('div', { class: 'sc-r v-' + r.verdict }, el('span', { class: 'mk' }, t.mk || ''), ' needs ' + t.need + (r.unit === 'deg' || r.unit === 'log' ? '' : ' cd') + ', read ' + t.got + (r.unit === 'deg' || r.unit === 'log' ? '' : ' cd')));
      card.append(el('div', { class: 'sc-l v-' + r.verdict }, words[r.verdict] || r.verdict, t.off ? ' · ' + t.off : ''));
      if (r.at && it.kind === 'zone') card.append(el('div', { class: 'sc-l' }, (r.isMin ? 'dimmest' : 'brightest') + ' spot at H ' + r.at[0].toFixed(2) + '°, V ' + r.at[1].toFixed(2) + '°'));
      if (r.pointReaim) card.append(el('div', { class: 'sc-l' }, 'read ' + Math.hypot(r.pointReaim[0], r.pointReaim[1]).toFixed(2) + '° off the point (re-aim allowed per test point)'));
    } else {
      const lim = [it.min > 0 ? '≥ ' + fmtCd(it.min) + ' cd' : '', it.max > 0 ? '≤ ' + fmtCd(it.max) + ' cd' : ''].filter(Boolean).join(' and ');
      if (lim) card.append(el('div', { class: 'sc-r' }, 'needs ' + lim));
      card.append(el('div', { class: 'sc-l' }, s && s.preview ? 'preview candidate: not judged' : 'not judged yet'));
    }
    if (it.note || it.ref) card.append(el('div', { class: 'sc-n' }, [it.note, it.ref].filter(Boolean).join(' · ')));
    card.hidden = false;
    const W = wrap.clientWidth, Hh = wrap.clientHeight, cw = card.offsetWidth, ch = card.offsetHeight;
    card.style.left = Math.max(2, Math.min(W - cw - 2, x + 14)) + 'px'; card.style.top = Math.max(2, Math.min(Hh - ch - 2, y + 14)) + 'px';
  }
  // H/V under a screen point of the far-field view (spot readout)
  function readout(ui, view, x, y) {
    const s = ui.spec; if (!s || !s.G) return null;
    const c = view.toContent(x, y), r = RF.FarField.intensityAt(s.G, c[0], c[1], md(ui).kernel);
    return { h: c[0], v: c[1], cd: r.cd, sd: r.sd };
  }
  // the Editor's extra tools in Spec mode
  function leftTools(ui, box) {
    const wt = el('button', { type: 'button', class: 'toggle', 'aria-pressed': String(!!ui.specWorking), title: 'Show what the solver is asked for: the spec’s floors and ceilings merged with your painting, as illuminance on this plane' }, 'Solver target');
    wt.addEventListener('click', () => { ui.specWorking = !ui.specWorking; wt.setAttribute('aria-pressed', String(ui.specWorking)); ui.sceneDirty = true; ui.redrawSpec(); });
    box.append(el('span', { class: 'btn-pair' }, wt));
  }

  RF.SpecUI = { evalKey, fmtRays, dvOpts, setDV, setDVMany, streams, previewFF, refineButton, section, render, update, evalAt, drawFarField, drawFarFieldPreview, itemAt, showCard, hideCard, rowText, roadModel, drawRoad, roadReadout, drawDrive, driveReadout, driveTools, editorOverlay, readout, leftTools, COL,
    // LAZYCPU hooks. forceCpuStill = true paints the CPU still on every redraw (tests that compare the CPU picture); cpuStillRenders() counts CPU renders; ensureCpuStill(ui) renders on demand.
    forceCpuStill: false, cpuStillRenders: () => cpuStillRenders, ensureCpuStill };
})(typeof globalThis !== 'undefined' ? globalThis : this);
