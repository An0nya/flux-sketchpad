/* spec.js — RF.Spec: Spec mode (mode D).  A beam specification in the style of the automotive headlamp regulations:
 * test points and zones in (H, V) degrees with minimum and/or maximum intensities (cd), a cut-off sharpness scan, and a
 * global intensity cap — plus, optionally, a painted target as a secondary goal.  Pure functions on plain data.
 *
 * Two halves:
 *   1. JUDGING a trace: evaluate(G, md) reads a far-field grid (js/farfield.js) and reports, per constraint, the value,
 *      its shot noise, a margin in decades, a soft score, and a hard verdict that respects the noise:
 *        pass   — met even at value ∓ 2σ          fail — missed even at value ± 2σ        unsure — decided by noise
 *      The lamp is aimed first as the regulation does it (by the cut-off, or the peak on HV), then re-aimed within the
 *      allowed box (searching small ΔH, ΔV moves) and the best result kept.
 *   2. ASKING a solver: workingPaint(scene) turns the spec + the painting into the relative target the existing paint
 *      solvers understand (phase 1: no solver changes).  Minimums become a floor, maximums a ceiling, the painting the
 *      shape in between; the result is converted from intensity to illuminance on the design plane.
 *
 * Item coordinates are written for right-hand traffic (H > 0 = right).  Left-hand traffic mirrors H.
 * Intensities need the source power in lumens (Problem → Light source → Power).                                   */
(function (root) {
  'use strict';
  const RF = root.RF;
  const { V } = RF;
  const LOG2 = Math.log10(2);

  // ---------------------------------------------------------------- presets
  // UN R112 rows transcribed from E/ECE/324/Rev.2/Add.111/Rev.4 (Revision 4, 18 September 2023; text up to Supplement 1
  // to the 02 series), checked against the PDF.  Each row's `ref` names its paragraph / table / page.  Coordinates are
  // right-hand traffic (left-hand traffic mirrors them, §6.2.4).  Angles are the Annex 3 Figure A system: polar axis
  // vertical, h = longitudinal planes around it (azimuth), v = latitude — this app's convention 'A'.
  const R112 = 'UN R112 Rev.4 (E/ECE/324/Rev.2/Add.111/Rev.4, 18 Sep 2023)';
  const R112_MEAS = { kernel: 0.0745, distance: 25000, step: 0.05, conv: 'A' };   // §6.1.2: 25 m, photocell within a 65 mm square (= ±0.0745°); Annex 9 scans in 0.05° steps
  const R112_AIM = { aimMode: 'cutoff', aimLine: -0.57, aimBox: { left: 0.5, right: 0.75, up: 0.25, down: 0.25 } };   // Annex 9 §3.1 (inflection at 2.5° on line B, 0.57° D) · §6.2.2.3 re-aim limits
  const zone3 = [[-8, 1], [-8, 4], [8, 4], [8, 2], [6, 1.5], [1.5, 1.5], [0, 0], [-4, 0]];     // §6.2.4 table: 8L1U 8L4U 8R4U 8R2U 6R1.5U 1.5R1.5U V-V/H-H 4L/H-H
  const zone4 = [[-5.15, -0.86], [5.15, -0.86], [5.15, -1.72], [-5.15, -1.72]];
  const zone1 = [[-9, -1.72], [9, -1.72], [9, -4], [-9, -4]];
  function passing(cls) {
    const B = cls === 'B', T = '§6.2.4 table (p. 18), class ' + cls;
    const rows = [
      { kind: 'point', name: 'B50L', h: -3.43, v: 0.57, max: 350, ref: T, note: 'glare toward an oncoming driver' },
      { kind: 'point', name: 'BR', h: 2.5, v: 1.0, max: 1750, ref: T },
      { kind: 'point', name: '75R', h: 1.15, v: -0.57, min: B ? 10100 : 5100, ref: T },
      { kind: 'point', name: '75L', h: -3.43, v: -0.57, max: 10600, ref: T },
      { kind: 'point', name: '50L', h: -3.43, v: -0.86, max: 13200, ref: T + ' (***)', note: '18,500 cd for LED modules with an electronic light source control gear (footnote ***)' },
      { kind: 'point', name: '50R', h: 1.72, v: -0.86, min: B ? 10100 : 5100, ref: T },
    ];
    if (B) rows.push({ kind: 'point', name: '50V', h: 0, v: -0.86, min: 5100, ref: T });
    rows.push(
      { kind: 'point', name: '25L', h: -9, v: -1.72, min: B ? 1700 : 1250, ref: T },
      { kind: 'point', name: '25R', h: 9, v: -1.72, min: B ? 1700 : 1250, ref: T },
      { kind: 'zone', name: 'Zone III', poly: zone3, max: 625, ref: T, note: 'any point in zone III' },
      { kind: 'zone', name: 'Zone IV', poly: zone4, min: B ? 2500 : 1700, ref: T, note: 'any point, 0.86D–1.72D, 5.15L–5.15R' },
      B ? { kind: 'zone', name: 'Zone I', poly: zone1, maxRel: { ref: '50R', factor: 2 }, ref: T, note: '< 2 × the value actually measured at 50R; 1.72D–4D, 9L–9R' }
        : { kind: 'zone', name: 'Zone I', poly: zone1, max: 17600, ref: T, note: '1.72D–4D, 9L–9R' },
      { kind: 'sum', name: 'Points 1+2+3', pts: [[-8, 4], [0, 4], [8, 4]], min: 190, ref: '§6.2.4 second table (p. 19)' },
      { kind: 'sum', name: 'Points 4+5+6', pts: [[-4, 2], [0, 2], [4, 2]], min: 375, ref: '§6.2.4 second table (p. 19)' },
      { kind: 'point', name: 'Point 7', h: -8, v: 0, min: 65, ref: '§6.2.4 second table (p. 19)' },
      { kind: 'point', name: 'Point 8', h: -4, v: 0, min: 125, ref: '§6.2.4 second table (p. 19)' },
      { kind: 'gradient', name: 'Cut-off sharpness', h: -2.5, v0: -1.5, v1: 0.5, scan: 0.05, dv: 0.1, min: 0.13, max: 0.40, ref: 'Annex 9 §2.2', note: 'G = log E(β) − log E(β + 0.1°), vertical scan through the horizontal part at 2.5° from V-V, 0.05° steps; 0.13 ≤ G ≤ 0.40 (the max at 25 m only)' },
      { kind: 'linearity', name: 'Cut-off linearity', hs: [-1.5, -2.5, -3.5], v0: -1.5, v1: 0.5, scan: 0.05, dv: 0.1, max: 0.2, ref: 'Annex 9 §2.3', note: 'inflection points at 1.5°, 2.5°, 3.5° within 0.2° vertically' });
    return rows;
  }
  function driving(cls) {
    const B = cls === 'B', T = '§6.3.3 table (p. 20), class ' + cls;
    return [
      { kind: 'imax', name: 'Imax', min: B ? 40500 : 27000, max: 215000, ref: T + ' · §6.3.3.2 (≤ 215,000 cd)' },
      { kind: 'point', name: 'HV', h: 0, v: 0, minRel: { ref: 'Imax', factor: 0.8 }, ref: '§6.3.3.1', note: 'HV inside the 80 % isolux of Imax' },
      { kind: 'point', name: 'H-5L', h: -5, v: 0, min: B ? 5100 : 3400, ref: T },
      { kind: 'point', name: 'H-2.5L', h: -2.5, v: 0, min: B ? 20300 : 13500, ref: T },
      { kind: 'point', name: 'H-2.5R', h: 2.5, v: 0, min: B ? 20300 : 13500, ref: T },
      { kind: 'point', name: 'H-5R', h: 5, v: 0, min: B ? 5100 : 3400, ref: T },
    ];
  }
  // FMVSS No. 108 (49 CFR 571.108, 10-1-23 edition, read from the govinfo PDF): Table XIX-a lower beam, Table XVIII upper
  // beam; photometry at ≥ 18.3 m (S14.2.5.3) with a sensor inside a circle 0.009 × the distance across (S14.2.5.7.2.1:
  // ±0.258°, as a square of the same area ±0.229°); a 1/4° reaim at any test point (S14.2.5.5).  Goniometer horizontal
  // rotation over elevation (S14.2.5.6) = convention 'A'.  Visually aimed lower beams (VOL, S10.18.9 / S14.2.5.5.3.1): the
  // cut-off's maximum gradient, scanned at 2.5° L from 1.5° U to 1.5° D, on 0.4° D; G ≥ 0.13 (no maximum); the
  // gradient 1° either side within ±0.2° of it (S10.18.9.1.4).  Mechanically aimed lamps: as designed (aiming pads).
  // "1R to R" / "1.5L to L": a line from that point outward — taken to 20° here (assumption).  The 10U–90U × 90L–90R
  // 125 cd boundary is checked only over 10–12° U × ±20° (the grid window).  LB2 = a 2-lamp system (Table II-b/c/d).
  const FM = '49 CFR 571.108 (FMVSS 108, 10-1-23 ed.)', FM_MEAS = { kernel: 0.229, distance: 18300, step: 0.05, conv: 'A', itemReaim: 0.25 };
  const line = (name, v, h0, h1, b, ref) => Object.assign({ kind: 'zone', name, poly: [[h0, v - 0.05], [h1, v - 0.05], [h1, v + 0.05], [h0, v + 0.05]], ref }, b);
  const pt = (name, h, v, b, ref) => Object.assign({ kind: 'point', name, h, v, ref }, b);
  function fmvssLower(v) {      // v: 'LB2V' | 'LB2M'
    const T = 'Table XIX-a, ' + v, V = v.endsWith('V');
    const rows = [
      { kind: 'zone', name: '10U–90U boundary', poly: [[-20, 10], [20, 10], [20, 12], [-20, 12]], max: 125, ref: T, note: 'regulation: 10° U–90° U, 90° L–90° R; checked 10–12° U × ±20° here' },
      pt('4U 8L', -8, 4, { min: 64 }, T), pt('4U 8R', 8, 4, { min: 64 }, T), pt('2U 4L', -4, 2, { min: 135 }, T),
      line('1.5U 1R–3R', 1.5, 1, 3, { min: 200 }, T), line('1.5U 1R to R', 1.5, 1, 20, { max: 1400 }, T + ' (to 20R assumed)'),
      line('1U 1.5L to L', 1, -20, -1.5, { max: 700 }, T + ' (to 20L assumed)'), line('0.5U 1.5L to L', 0.5, -20, -1.5, { max: 1000 }, T + ' (to 20L assumed)'),
      line('0.5U 1R–3R', 0.5, 1, 3, { min: 500, max: 2700 }, T), pt('H 4L', -4, 0, { min: 135 }, T), pt('H 8L', -8, 0, { min: 64 }, T),
    ];
    if (V) rows.push(pt('0.6D 1.3R', 1.3, -0.6, { min: 10000 }, T), pt('0.86D V', 0, -0.86, { min: 4500 }, T), pt('0.86D 3.5L', -3.5, -0.86, { min: 1800, max: 12000 }, T),
      pt('1.5D 2R', 2, -1.5, { min: 15000 }, T), pt('2D 9L', -9, -2, { min: 1250 }, T), pt('2D 9R', 9, -2, { min: 1250 }, T), pt('2D 15L', -15, -2, { min: 1000 }, T), pt('2D 15R', 15, -2, { min: 1000 }, T),
      pt('4D 4R', 4, -4, { max: 12500 }, T), pt('4D 20L', -20, -4, { min: 300 }, T), pt('4D 20R', 20, -4, { min: 300 }, T),
      { kind: 'gradient', name: 'Cut-off gradient', h: -2.5, v0: -1.9, v1: 1.1, scan: 0.05, dv: 0.1, min: 0.13, ref: 'S10.18.9.1.2, S10.18.9.1.5', note: 'G = log E(a) − log E(a + 0.1°) at 2.5° L, scanned 1.5° U–1.5° D of the preliminary aim; G ≥ 0.13' },
      { kind: 'linearity', name: 'Cut-off inclination', hs: [-1.5, -2.5, -3.5], ref: 'centre', v0: -1.9, v1: 1.1, scan: 0.05, dv: 0.1, max: 0.2, note: 'S10.18.9.1.4: the maximum gradient 1° either side within ±0.2° of the one at 2.5° L' });
    else rows.push(line('0.5D 1.5L to L', -0.5, -20, -1.5, { max: 3000 }, T + ' (to 20L assumed)'), pt('0.5D 1.5R', 1.5, -0.5, { min: 10000, max: 20000 }, T),
      pt('1D 6L', -6, -1, { min: 1000 }, T), pt('1.5D 2R', 2, -1.5, { min: 15000 }, T), pt('1.5D 9L', -9, -1.5, { min: 1000 }, T), pt('1.5D 9R', 9, -1.5, { min: 1000 }, T),
      pt('2D 15L', -15, -2, { min: 850 }, T), pt('2D 15R', 15, -2, { min: 850 }, T), pt('4D 4R', 4, -4, { max: 12500 }, T));
    return rows;
  }
  function fmvssUB2() {
    const T = 'Table XVIII, UB2';
    return [pt('2U V', 0, 2, { min: 1500 }, T), pt('1U 3L', -3, 1, { min: 5000 }, T), pt('1U 3R', 3, 1, { min: 5000 }, T), pt('H V', 0, 0, { min: 40000, max: 75000 }, T),
      pt('H 3L', -3, 0, { min: 15000 }, T), pt('H 3R', 3, 0, { min: 15000 }, T), pt('H 6L', -6, 0, { min: 5000 }, T), pt('H 6R', 6, 0, { min: 5000 }, T),
      pt('H 9L', -9, 0, { min: 3000 }, T), pt('H 9R', 9, 0, { min: 3000 }, T), pt('H 12L', -12, 0, { min: 1500 }, T), pt('H 12R', 12, 0, { min: 1500 }, T),
      pt('1.5D V', 0, -1.5, { min: 5000 }, T), pt('1.5D 9L', -9, -1.5, { min: 2000 }, T), pt('1.5D 9R', 9, -1.5, { min: 2000 }, T), pt('2.5D V', 0, -2.5, { min: 2500 }, T),
      pt('2.5D 12L', -12, -2.5, { min: 1000 }, T), pt('2.5D 12R', 12, -2.5, { min: 1000 }, T), pt('4D V', 0, -4, { max: 12000 }, T)];
  }
  const PRESETS = {
    'ece-r112-b': Object.assign({ label: 'ECE R112 class B passing beam', source: R112 + ': §6.2.4 tables, Annex 3, Annex 9. Measured at 25 m with a 65 mm photocell (§6.1.2); aimed by the cut-off (Annex 9 §3.1) and re-aimed within 0.5° L / 0.75° R / ±0.25° (§6.2.2.3).', verified: true, items: passing('B') }, R112_MEAS, R112_AIM),
    'ece-r112-a': Object.assign({ label: 'ECE R112 class A passing beam', source: R112 + ': §6.2.4 tables (class A columns), Annex 3, Annex 9.', verified: true, items: passing('A') }, R112_MEAS, R112_AIM),
    'ece-r112-b-drive': Object.assign({ label: 'ECE R112 class B driving beam', source: R112 + ': §6.3.3. A driving-beam-only lamp is aimed with its maximum on HV (§6.3.1).', verified: true, items: driving('B') }, R112_MEAS, { aimMode: 'peak', aimBox: null }),
    'ece-r112-a-drive': Object.assign({ label: 'ECE R112 class A driving beam', source: R112 + ': §6.3.3 (class A). Aimed with its maximum on HV (§6.3.1).', verified: true, items: driving('A') }, R112_MEAS, { aimMode: 'peak', aimBox: null }),
    'fmvss-lb2v': Object.assign({ label: 'FMVSS 108 lower beam LB2V (2-lamp, visual aim VOL)', source: FM + ': Table XIX-a LB2V (min/max columns), S10.18.9 (VOL cut-off at 0.4° D, gradient ≥ 0.13, inclination ±0.2°), S14.2.5.3 (≥ 18.3 m), S14.2.5.7.2.1 (sensor), S14.2.5.5 (¼° reaim at any test point). Lines "to L / to R" taken to 20°; the 10U–90U boundary checked over 10–12° U × ±20°.', verified: true, items: fmvssLower('LB2V') }, FM_MEAS, { aimMode: 'cutoff', aimLine: -0.4, aimScan: 1.5, aimBox: null }),
    'fmvss-lb2m': Object.assign({ label: 'FMVSS 108 lower beam LB2M (2-lamp, mechanical aim)', source: FM + ': Table XIX-a LB2M; mechanically aimed (S14.2.5.5.1: aiming plane at the design angles, so judged as designed); S14.2.5.3, S14.2.5.7.2.1, S14.2.5.5 (¼° reaim at any test point).', verified: true, items: fmvssLower('LB2M') }, FM_MEAS, { aimMode: 'design', aimBox: null }),
    'fmvss-ub2': Object.assign({ label: 'FMVSS 108 upper beam UB2 (2-lamp)', source: FM + ': Table XVIII UB2. Aimed as designed (mechanical, or the lower beam’s aim when combined: S10.18.9.3.1); a stand-alone visually aimed upper beam puts its maximum on H-V (S14.2.5.5.5.2) — set Aim to "peak" for that.', verified: true, items: fmvssUB2() }, FM_MEAS, { aimMode: 'design', aimBox: null }),
    'hotspot': {
      label: 'Spot beam (not a regulation)', source: 'A made-up flashlight-style spec to experiment with.', verified: true,
      kernel: 0.25, distance: 0, step: 0.1, aimMode: 'design', aimBox: null,
      items: [
        { kind: 'point', name: 'HV', h: 0, v: 0, min: 20000 },
        { kind: 'zone', name: 'Spill ring', min: 500, poly: ring(8, 24) },
        { kind: 'imax', name: 'Peak cap', max: 120000 },
      ],
    },
    blank: { label: 'Blank (add your own)', source: '', verified: true, kernel: 0.2, distance: 0, step: 0.1, aimMode: 'design', aimBox: null, items: [] },
  };
  function ring(r, n) { const out = []; for (let k = 0; k < n; k++) { const a = 2 * Math.PI * k / n; out.push([r * Math.cos(a), r * Math.sin(a)]); } return out; }

  let idSeq = 1;
  const newId = (items) => { const ids = new Set((items || []).map((x) => x.id)); let id; do id = 'c' + idSeq++; while (ids.has(id)); return id; };
  function defaults() {
    return Object.assign({ traffic: 'RHT', conv: 'A', paintCd: 0, paintWeight: 1, usePaint: true, selected: null }, presetState('ece-r112-b'), { distance: 0 });   // a new scene measures the far field (∞); loading a preset sets its own distance (R112 25 m, FMVSS 18.3 m)
  }
  const PRESET_KEYS = ['kernel', 'distance', 'step', 'conv', 'aimMode', 'aimLine', 'aimBox', 'aimScan', 'itemReaim'];
  function presetState(id) {
    const p = PRESETS[id] || PRESETS.blank, items = [];
    for (const it of p.items) items.push(Object.assign({ id: newId(items), on: true, w: 1 }, JSON.parse(JSON.stringify(it))));
    const o = { preset: id, label: p.label, source: p.source, verified: p.verified, items, aimTol: 0 };
    for (const k of PRESET_KEYS) if (p[k] !== undefined) o[k] = p[k] && typeof p[k] === 'object' ? Object.assign({}, p[k]) : p[k];
    if (o.aimLine === undefined) o.aimLine = -0.57;
    for (const [k, d] of [['aimScan', 0], ['itemReaim', 0], ['aimBox', null]]) if (o[k] === undefined) o[k] = d;   // never inherit them from the previous preset
    return o;
  }
  function applyPreset(md, id) { Object.assign(md, presetState(id)); md.selected = null; return md; }

  // ---------------------------------------------------------------- geometry helpers
  const mirrorH = (md) => md.traffic === 'LHT' ? -1 : 1;
  // the items as they apply (traffic side resolved), enabled ones only unless all
  function itemsOf(md, all) {
    const s = mirrorH(md);
    return (md.items || []).filter((it) => all || it.on !== false).map((it) => {
      const o = Object.assign({}, it);
      if (o.h !== undefined) o.h = s * o.h;
      if (o.poly) o.poly = o.poly.map(([h, v]) => [s * h, v]);
      if (o.pts) o.pts = o.pts.map(([h, v]) => [s * h, v]);
      if (o.hs) o.hs = o.hs.map((h) => s * h);
      return o;
    });
  }
  function inPoly(poly, h, v) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > v) !== (yj > v) && h < (xj - xi) * (v - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  // the H/V window the far-field grid needs: every item plus a margin, never smaller than ±10° × [−5°, +5°]
  function windowOf(md) {
    let h0 = -10, h1 = 10, v0 = -5, v1 = 5;
    for (const it of itemsOf(md, true)) {
      const pts = it.poly || it.pts || (it.kind === 'gradient' ? [[it.h, it.v0], [it.h, it.v1]] : it.kind === 'linearity' ? it.hs.map((h) => [h, it.v0]).concat(it.hs.map((h) => [h, it.v1])) : it.h !== undefined ? [[it.h, it.v]] : []);
      for (const [h, v] of pts) { h0 = Math.min(h0, h - 3); h1 = Math.max(h1, h + 3); v0 = Math.min(v0, v - 2); v1 = Math.max(v1, v + 2); }
    }
    const r = (x, f) => f(x / 5) * 5;
    return [Math.max(-89, r(h0, Math.floor)), Math.min(89, r(h1, Math.ceil)), Math.max(-80, r(v0, Math.floor)), Math.min(80, r(v1, Math.ceil))];
  }
  // far-field grid options for a scene: distance 0 = far field (∞); otherwise a screen at that many mm
  // modeD.distance < 0 is the "target" link: the screen sits wherever the target plane is now
  function measureAt(scene) { const d = scene.modeD.distance; return d < 0 ? scene.target.distance : d > 0 ? d : 0; }
  function gridOpts(scene, distanceOverride) {
    const md = scene.modeD, d = distanceOverride !== undefined ? distanceOverride : measureAt(scene);
    return { win: windowOf(md), step: md.step || 0.1, conv: md.conv || 'A', distance: d > 0 ? d : Infinity, centre: scene.source.pos.slice() };
  }
  // the far-field picture's context grid: the spec window widened to ±45° H × 30° D–15° U at 0.25° bins (a road a few
  // metres ahead sits 7–17° down). Display only: the judge reads gridOpts.
  const WIDE = [-45, 45, -30, 15];
  function wideOpts(scene, distanceOverride) {
    const o = gridOpts(scene, distanceOverride), w = o.win;
    return Object.assign(o, { win: [Math.min(w[0], WIDE[0]), Math.max(w[1], WIDE[1]), Math.min(w[2], WIDE[2]), Math.max(w[3], WIDE[3])], step: 0.25 });
  }
  /* The one source of the road-side readings (Road view, Drive view, IIHS reach, beam quality, ideal-beam goals): the far field (∞), judged at its
   * OWN aim, whatever "Measure at" is. The report (the spec table) keeps judging at Measure at; with a cut-off aim that judge finds the aim on its
   * own grid, so its shift moves with Measure at and the road would move with it. ev, G, Gw = the report's judgement and grids (they are the far field
   * when Measure at is ∞); frozen (optional) = the aim to hold, as evaluate()'s opts. A run that lacks the ∞ streams falls back to the report's.
   * Shared by Spec mode's page and tools.trace, so both read the same numbers. → { G, W, ev } (W = the wide grid or null) */
  function roadSource(c, scene, ev, G, Gw, frozen) {
    if (!(measureAt(scene) > 0)) return { G, W: Gw, ev };
    let Gf = null, Gwf = null;
    try { const fo = gridOpts(scene, 0); if (RF.FarField.streamOf(c, fo)) Gf = RF.FarField.build(c, fo); } catch (e) { /* the report's grid stands in */ }
    try { const fw = wideOpts(scene, 0); if (c.ff && RF.FarField.streamOf(c, fw)) Gwf = RF.FarField.build(c, fw); } catch (e) { /* the report's grid stands in */ }
    if (!Gf) return { G, W: Gw, ev, fallback: true };   // no ∞ stream in this run: the road reads the report's grid. Say so (fallback) — never silently
    return { G: Gf, W: Gwf || Gw, ev: evaluate(Gf, scene.modeD, frozen ? { frozen } : undefined) };
  }
  // (H, V) → design-plane (u, v) mm, as seen from the photometric centre (the source).  null if the plane is behind.
  function planeUV(scene, h, v) {
    const T = RF.Engine.designFrame(scene.target), c = scene.source.pos, d = RF.FarField.dirOf(h, v, scene.modeD.conv);
    const den = V.dot(d, T.n); if (!(Math.abs(den) > 1e-12)) return null;
    const t = V.dot(V.sub(T.C, c), T.n) / den; if (!(t > 0)) return null;
    return RF.Engine.worldToTargetUV(T, V.add(c, V.mul(d, t)));
  }
  // design-plane (u, v) → (H, V)
  function hvAtUV(scene, u, v) { const T = RF.Engine.designFrame(scene.target); return RF.FarField.hvOf(V.sub(RF.Engine.targetUVtoWorld(T, u, v), scene.source.pos), scene.modeD.conv); }

  // ---------------------------------------------------------------- judging
  const sure = (val, sd, bound, isMin) => {
    if (!isFinite(val)) return 'unsure';
    if (isMin) return val - 2 * sd >= bound ? 'pass' : val + 2 * sd < bound ? 'fail' : 'unsure';
    return val + 2 * sd <= bound ? 'pass' : val - 2 * sd > bound ? 'fail' : 'unsure';
  };
  const marginOf = (val, bound, isMin) => {
    if (!(bound > 0)) return 0;
    if (isMin) return val > 0 ? Math.log10(val / bound) : -3;
    return val > 0 ? Math.log10(bound / val) : 3;
  };
  // the extreme (max or min) of n independent noisy readings strays ≈ σ √(2 ln n) from the truth by chance alone, so a
  // zone's FAIL must clear that too (a pass needs no correction: if the extreme passes, every reading does)
  const sureX = (val, sd, bound, isMin, ze) => {
    if (!isFinite(val)) return 'unsure';
    if (isMin) return val - 2 * sd >= bound ? 'pass' : val + (2 + ze) * sd < bound ? 'fail' : 'unsure';
    return val + 2 * sd <= bound ? 'pass' : val - (2 + ze) * sd > bound ? 'fail' : 'unsure';
  };
  const softOf = (m) => Math.max(0, Math.min(1, 1 + m / LOG2));     // 1 when met, 0 at a factor of 2 off
  // bin centres inside a zone polygon (unshifted), at the grid's resolution — at most ~4000 (coarsened if bigger)
  function zoneSamples(G, poly) {
    let hs = Infinity, he = -Infinity, vs = Infinity, ve = -Infinity;
    for (const [h, v] of poly) { hs = Math.min(hs, h); he = Math.max(he, h); vs = Math.min(vs, v); ve = Math.max(ve, v); }
    let st = G.step; while (((he - hs) / st) * ((ve - vs) / st) > 4000) st *= 2;
    const out = [];
    for (let v = vs + st / 2; v < ve; v += st) for (let h = hs + st / 2; h < he; h += st) if (inPoly(poly, h, v)) out.push([h, v]);
    if (!out.length) out.push([(hs + he) / 2, (vs + ve) / 2]);
    out.st = st;
    return out;
  }
  // steepest descent of log I on a vertical scan at h (sampling offset dh, dv): the inflection of the cut-off
  // (Annex 9: G = log E(β) − log E(β + dv), the inflection where d²(log E)/dβ² = 0 — taken as where G peaks).
  // A wide horizontal kernel (kh, default ±0.25°) against noise: the horizontal part is flat by definition (§2.3).
  // The cut-off is the beam's own light–dark edge, not any steep step in the dark above it (a dim glow's top edge, 80 → 1 cd,
  // is steeper in log terms): only steps whose bright side holds ≥ CUT_FLOOR of the scan line's maximum count.
  const CUT_FLOOR = 0.02;
  // CUT.minRays: the steepest step of a traced (shot-noisy) scan is a winner's curse — a dark side of 1–3 rays makes huge, fake steps (8 M rays read G 1.75 where
  // 32 M converge on 0.42).  A step counts only when its dark side holds ≥ minRays rays (10: reached the 32 M value at 8 M; 30 pulled the cut-off 0.1° low).
  // CUT.above: the cut-off is the beam's UPPER boundary — an edge with darkness above it.  The steepest step anywhere in the window let the bottom of a hotspot
  // or of a dim notch win by noise (SQM 7" bucket: 1 trace in 5 aimed 2.8° low).  A step qualifies only if nothing from CUT.gap° above it to the top of the scan is brighter
  // than CUT.above × its bright side (a soft edge falls ~1.5 decades in 0.5°); the steepest qualifying step wins (none qualifies → the steepest overall, the old rule).  (10-09)
  // CUT.fit (traced grids only): the steepest single 0.05° step of a noisy profile is a lottery — on a soft cut-off several steps tie within noise and the
  // pick moved the aim 0.15–0.35° between trace seeds of one design.  Fit instead: smooth the log profile (Gaussian, σ CUT.sigma°, unlit samples skipped), take
  // the steepest qualifying gradient of the SMOOTH profile (same 10-09 qualification), and refine its position with a parabola through it and its neighbours
  // (sub-step).  The reported G stays a raw reading — the best raw step within ±1 step of the fitted edge, not the window's luckiest one.  false = the 10-09 pick.  (10-10)
  // CUT.boot (traced grids, with CUT.fit): a parametric bootstrap of the fitted edge (12-12).  The fit still picks ONE step, and on a soft or two-stepped
  // cut-off noise decides which (the 10-10 note above: 0.15–0.35° between seeds), while the inclination row carried a fixed ±0.025° band, so it flipped
  // pass ↔ fail instead of reading unsure.  Now: CUT.boot copies of the scan, each reading jittered by its own σ (seeded from the scan's position, so
  // deterministic), are re-fitted.  The edge stays the single fit's (bootPos 'fit'; the copies' MEDIAN hopped between tied steps) and its σ is the copies' spread (half the 16–84 %
  // range, floored at scan/√12); G is the raw step at the bagged edge (no best-of-neighbours pick, so no winner's curse) with σ from the copies.  The inclination row
  // decides from the copies (pass / fail when ≥ 97.7 % agree, the one-sided 2σ rule; else unsure).  0 = off (the 10-10 fit alone).
  // CUT.locate 'hump' (12-27, Anya; the headlamp bench v1.5 re-aim): the 12-12 rules below decided ties by noise (tau = CUT.tie σ) and by the aim band, so the
  // answer moved with ray count (fewer rays: more steps tie, the band wins) and soft shoulders inside the band beat a sharper edge above it.  Now:
  //   1. the steepest smooth step is the edge (the regulation's rule).  Candidates within CUT.tieRel (a FIXED fraction, not σ) of it tie;
  //   2. a tie goes to the candidate steepest on the scan averaged over ±CUT.wideKh° horizontally (the cut-off is flat there; a blob or a slot at
  //      one column is not), then to the one nearest the aim band;
  //   3. the edge is the CENTRE of that step's hump: the middle of where the smooth step stays ≥ half its peak (gaps under CUT.walkGap° bridged),
  //      so a soft ramp is aimed by its middle and a flat-topped step does not hop;
  //   4. the reported G (the sharpness row) stays the raw step at the hump's PEAK: a ramp still fails G ≥ 0.13; it is aimed all the same.
  // 'peak' = the 12-12 rules (the tie by σ and band, the edge at the steepest step).
  const CUT = { minRays: 10, above: 0.25, gap: 0.5, fit: true, sigma: 0.05, boot: 64, bootPos: 'mean', tie: 2, tieSep: 0.15, locate: 'hump', tieRel: 0.15, wideKh: 1.0, walkGap: 0.1, humpSigma: 0.05, center: 'mid' };   // bootPos 'fit' (default, 12-12 gate): the edge from the single fit, copies only for σ and verdicts; 'median' = bagged edge (hopped between tied steps: 4x6 aim 0.02 → 0.21° across seeds)
  function scanCut(G, h, v0, v1, scan, dvd, kh, dh, dv, prior) {
    const kv = Math.max(G.step / 2, 0.035) * 0.99;            // Annex 9: ~30 mm detector at 25 m ≈ 0.07° across
    // CUT.minRays and CUT.above guard against SHOT NOISE; a noise-free model (eRay 0: SQM's and spec-hl's judge grids) has none, and there the
    // guards misfire: minRays reads every bin as 0 rays (all steps skipped, rows NaN), above aimed SQM's model 2.9° high.  Traces: unchanged.
    const noisy = G.eRay > 0;
    const I = []; let top = 0;
    for (let v = v0; v <= v1 + 1e-9; v += scan) { const a = RF.FarField.intensityAt(G, h + dh, v + dv, kh, kv); I.push({ v, a }); if (a.cd > top) top = a.cd; }
    const W = CUT.locate === 'hump' && noisy && CUT.fit ? I.map((x) => ({ v: x.v, a: RF.FarField.intensityAt(G, h + dh, x.v + dv, Math.max(kh, CUT.wideKh), kv) })) : null;
    const supMax = new Array(I.length + 1).fill(0); for (let q = I.length - 1; q >= 0; q--) supMax[q] = Math.max(supMax[q + 1], I[q].a.cd > 0 ? I[q].a.cd : 0);      // brightest at or above each scan point
    const kd = Math.round((dvd + CUT.gap) / scan);
    let best = null, bestTop = null;
    for (let q = 0; q < I.length; q++) {
      const v = I[q].v; if (!(v + dvd <= v1 + 1e-9)) break;
      const a = I[q].a, b = RF.FarField.intensityAt(G, h + dh, v + dvd + dv, kh, kv);
      if (!(a.cd > 0 && b.cd > 0) || a.cd < CUT_FLOOR * top || (noisy && CUT.minRays > 0 && b.neff < CUT.minRays)) continue;
      const g = Math.log10(a.cd / b.cd), sg = Math.hypot(a.sd / a.cd, b.sd / b.cd) / Math.LN10, st = { g, sg, v: v + dvd / 2 };
      if (!best || g > best.g) best = st;
      if (noisy && CUT.above > 0 && supMax[Math.min(I.length, q + kd)] <= CUT.above * a.cd && (!bestTop || g > bestTop.g)) bestTop = st;
    }
    if (noisy && CUT.fit && CUT.boot > 0) { const r = bootCut(I, h + dh, v1, scan, dvd, top, v0 + dv, prior, W); if (r) return r; }
    if (noisy && CUT.fit) return fitCut(I, G, h, v1, scan, dvd, kh, kv, dh, dv, top, prior, W) || bestTop || (best && Object.assign(best, { soft: CUT.above > 0 }));
    return bestTop || (best && Object.assign(best, { soft: noisy && CUT.above > 0 }));   // soft: no step had darkness above it (a traced beam without a cut-off)
  }
  // the CUT.fit edge (see CUT): I = the scan's readings {v, a: {cd, sd, neff}} at `scan` spacing from scanCut
  function fitCut(I, G, h, v1, scan, dvd, kh, kv, dh, dv, top, prior, W) {
    const e = fitEdge(I, v1, scan, dvd, top, prior, W); if (!e) return null; const q = e.q, n = I.length, d = e.d;
    // the raw G near the fitted edge: the best raw 0.1° step within ±1 step of it
    let rb = null;
    for (let k = Math.max(0, q - 1); k <= Math.min(n - 1 - d, q + 1); k++) {
      const a = I[k].a, b = RF.FarField.intensityAt(G, h + dh, I[k].v + dvd + dv, kh, kv);
      if (!(a.cd > 0 && b.cd > 0)) continue;
      const g = Math.log10(a.cd / b.cd), sg = Math.hypot(a.sd / a.cd, b.sd / b.cd) / Math.LN10; if (!rb || g > rb.g) rb = { g, sg };
    }
    if (!rb) return null;
    return { g: rb.g, sg: rb.sg, v: e.v, fit: true, gSmooth: e.gSmooth, soft: e.soft };
  }
  // the CUT.boot edge (see CUT): bootstrap copies of the scan readings I, re-fitted with fitEdge.  key = the scan's position (seeds the copies).
  const quant = (x) => Math.round(x * 1e4) | 0;
  function bootCut(I, hKey, v1, scan, dvd, top, vKey, prior, W) {
    const e0 = fitEdge(I, v1, scan, dvd, top, prior, W); if (!e0) return null;
    const K = CUT.boot, d = e0.d, n = I.length, base = RF.rng.streamSeed(quant(hKey) ^ 0x2c1b3c6d, quant(vKey)), vs = new Float64Array(K).fill(NaN), gs = new Float64Array(K).fill(NaN);
    const raw = (J, v) => { const q = Math.round((v - dvd / 2 - J[0].v) / scan); if (q < 0 || q + d >= n) return NaN; const a = J[q].a.cd, b = J[q + d].a.cd; return a > 0 && b > 0 ? Math.log10(a / b) : NaN; };
    const rng = new RF.rng.Rng(base), gauss = () => { let u = 0; while (u <= 1e-12) u = rng.next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng.next()); };
    for (let j = 0; j < K; j++) {
      const J = I.map((x) => { const a = x.a, sd = a.sd > 0 ? a.sd : 0, cd = a.cd > 0 ? Math.max(0, a.cd + sd * gauss()) : a.cd; return { v: x.v, a: { cd, sd, neff: a.neff } }; });
      const e = fitEdge(J, v1, scan, dvd, top, prior, W); if (e) { vs[j] = e.v; gs[j] = raw(J, e.vPeak); }   // G at the hump's peak, the edge at its centre ('peak': the same place)
    }
    const ok = Array.from(vs).filter(Number.isFinite); if (ok.length < K / 2) return null;   // most copies found no edge: leave it to the single fit
    // bootPos 'mean' (12-27): the copies' mean edge — continuous in the data, so two near-equal steps blend by how often each wins instead of flipping
    const v = CUT.bootPos === 'fit' ? e0.v : CUT.bootPos === 'mean' ? ok.reduce((s, x) => s + x, 0) / ok.length : quantile(ok, 0.5), vG = CUT.bootPos === 'fit' || CUT.bootPos === 'mean' ? e0.vPeak : v, g = raw(I, vG), gOk = Array.from(gs).filter(Number.isFinite);
    if (!Number.isFinite(g)) return null;
    const qv = Math.round((vG - dvd / 2 - I[0].v) / scan), a = I[qv].a, b = I[qv + d].a, sgShot = Math.hypot(a.sd / a.cd, b.sd / b.cd) / Math.LN10;
    // sv floor: one scan step's quantisation (the copies can all land on one step)
    const sv = Math.max(scan / Math.sqrt(12), (quantile(ok, 0.84) - quantile(ok, 0.16)) / 2), sgBoot = gOk.length >= K / 2 ? (quantile(gOk, 0.84) - quantile(gOk, 0.16)) / 2 : NaN;
    return { g, sg: Number.isFinite(sgBoot) ? Math.max(sgShot, sgBoot) : sgShot, v, vG, sv, vs, gCopies: gOk, boot: ok.length, fit: true, gSmooth: e0.gSmooth, soft: e0.soft };
  }
  function quantile(a, p) { const s = a.slice().sort((x, y) => x - y), x = p * (s.length - 1), i = Math.floor(x); return i + 1 < s.length ? s[i] + (x - i) * (s[i + 1] - s[i]) : s[i]; }
  // the CUT.fit edge from readings alone: { q (step index), d (steps per dvd), v (sub-step edge position), gSmooth, soft } or null
  function fitEdge(I, v1, scan, dvd, top, prior, W) {
    const n = I.length, y = new Float64Array(n), w = new Float64Array(n);
    for (let q = 0; q < n; q++) { const a = I[q].a; if (a.cd > 0) { y[q] = Math.log10(a.cd); w[q] = 1; } }   // equal weights: inverse-variance weights differ ~100× across an edge and drag the smooth edge to the dark side
    const R = Math.max(1, Math.ceil(3 * CUT.sigma / scan)), ys = new Float64Array(n), ok = new Uint8Array(n);
    for (let q = 0; q < n; q++) {
      let sw = 0, sy = 0;
      for (let k = Math.max(0, q - R); k <= Math.min(n - 1, q + R); k++) { if (!(w[k] > 0)) continue; const u = (k - q) * scan / CUT.sigma, ww = w[k] * Math.exp(-0.5 * u * u); sw += ww; sy += ww * y[k]; }
      if (sw > 0) { ys[q] = sy / sw; ok[q] = 1; }
    }
    const kd = Math.round((dvd + CUT.gap) / scan), d = Math.max(1, Math.round(dvd / scan));
    const sup = new Float64Array(n + 1).fill(-Infinity); for (let q = n - 1; q >= 0; q--) sup[q] = Math.max(sup[q + 1], ok[q] ? ys[q] : -Infinity);   // smooth log, brightest at or above
    const gs = new Float64Array(n).fill(NaN), lt = Math.log10(CUT_FLOOR * top), la = Math.log10(CUT.above);
    let qb = -1, qt = -1; const above = new Uint8Array(n);
    for (let q = 0; q + d < n && I[q].v + dvd <= v1 + 1e-9; q++) {
      if (!ok[q] || !ok[q + d] || ys[q] < lt) continue;
      const b = I[q + d].a; if (CUT.minRays > 0 && !(b.neff >= CUT.minRays)) continue;
      gs[q] = ys[q] - ys[q + d];
      if (qb < 0 || gs[q] > gs[qb]) qb = q;
      if (CUT.above > 0 && sup[Math.min(n, q + kd)] <= la + ys[q]) { above[q] = 1; if (qt < 0 || gs[q] > gs[qt]) qt = q; }
    }
    let q = qt >= 0 ? qt : qb; if (q < 0) return null;
    // CUT.tie (12-12): steps that tie with the steepest within noise are the SAME evidence; the intended cut-off is the one nearest the aim line
    // (prior: a band from the preset's aimLine up to H, e.g. LB2V 0.4 D – 0; inside wins, then the steepest).  Candidates = local maxima of the smooth gradient (in the same pool: qualifying-above if
    // any) within CUT.tie σ of the steepest, merged when closer than CUT.tieSep° (one edge's shoulders).  σ of a smooth step from the
    // readings' own σ (log units) through the smoothing weights.  A clearly steeper step elsewhere still wins.
    const band = Array.isArray(prior) ? prior : Number.isFinite(prior) ? [prior, prior] : null;
    if (CUT.locate === 'hump') return humpEdge(I, W, ys, ok, gs, q, qt, above, n, d, R, scan, dvd, band);
    if (CUT.tie > 0 && band && band.every(Number.isFinite)) {
      let sw = 0, sw2 = 0; for (let k = -R; k <= R; k++) { const u = k * scan / CUT.sigma, ww = Math.exp(-0.5 * u * u); sw += ww; sw2 += ww * ww; }
      const fac = Math.sqrt(sw2) / sw, sy = (k) => { const a = I[k].a; return a.cd > 0 && a.sd > 0 ? a.sd / a.cd / Math.LN10 : 0; };
      const tau = CUT.tie * fac * Math.hypot(sy(q), sy(q + d)), pool = (k) => isFinite(gs[k]) && (qt < 0 || above[k]);
      const cands = [];
      for (let k = 0; k < n; k++) {
        if (!pool(k) || !(gs[k] >= gs[q] - tau)) continue;
        if ((k > 0 && isFinite(gs[k - 1]) && gs[k - 1] > gs[k]) || (k + 1 < n && isFinite(gs[k + 1]) && gs[k + 1] > gs[k])) continue;   // local maxima only
        const last = cands[cands.length - 1];
        if (last !== undefined && (k - last) * scan < CUT.tieSep) { if (gs[k] > gs[last]) cands[cands.length - 1] = k; continue; }
        cands.push(k);
      }
      // inside the band beats outside; inside, the steepest; outside, the nearest to the band (Anya 12-12: LB2V's edge belongs in 0–0.4 D)
      if (cands.length > 1) { let bestD = Infinity, bestG = -Infinity; for (const k of cands) { const v = I[k].v + dvd / 2, dd = v < band[0] ? band[0] - v : v > band[1] ? v - band[1] : 0; if (dd < bestD - 1e-9 || (Math.abs(dd - bestD) <= 1e-9 && gs[k] > bestG)) { bestD = dd; bestG = gs[k]; q = k; } } }
    }
    let off = 0;                                                       // parabola through (q−1, q, q+1): vertex offset in steps, clamped to ±½
    if (q > 0 && isFinite(gs[q - 1]) && isFinite(gs[q + 1])) { const den = gs[q - 1] - 2 * gs[q] + gs[q + 1]; if (den < 0) off = Math.max(-0.5, Math.min(0.5, 0.5 * (gs[q - 1] - gs[q + 1]) / den)); }
    const vq = I[q].v + off * scan + dvd / 2;
    return { q, d, v: vq, vPeak: vq, gSmooth: gs[q], soft: qt < 0 && CUT.above > 0 };
  }
  // CUT.locate 'hump' (see CUT): ys / ok the smooth log profile, gs its qualifying smooth steps (NaN where a step does not count), q the steepest
  function humpEdge(I, W, ys, ok, gs, q, qt, above, n, d, R, scan, dvd, band) {
    const smooth = (J) => { const y = new Float64Array(n), o = new Uint8Array(n);
      for (let a = 0; a < n; a++) { let sw = 0, sy = 0;
        for (let k = Math.max(0, a - R); k <= Math.min(n - 1, a + R); k++) { if (!(J[k].a.cd > 0)) continue; const u = (k - a) * scan / CUT.sigma, ww = Math.exp(-0.5 * u * u); sw += ww; sy += ww * Math.log10(J[k].a.cd); }
        if (sw > 0) { y[a] = sy / sw; o[a] = 1; } }
      return { y, o }; };
    const pool = (k) => isFinite(gs[k]) && (qt < 0 || above[k]);
    const isMax = (k) => !((k > 0 && isFinite(gs[k - 1]) && gs[k - 1] > gs[k]) || (k + 1 < n && isFinite(gs[k + 1]) && gs[k + 1] > gs[k]));
    // 1. candidates: local maxima within CUT.tieRel of the steepest, merged within CUT.tieSep (one edge's shoulders)
    const cands = [];
    for (let k = 0; k < n; k++) {
      if (!pool(k) || !(gs[k] >= gs[q] * (1 - CUT.tieRel)) || !isMax(k)) continue;
      const last = cands[cands.length - 1];
      if (last !== undefined && (k - last) * scan < CUT.tieSep) { if (gs[k] > gs[last]) cands[cands.length - 1] = k; continue; }
      cands.push(k);
    }
    if (!cands.length) cands.push(q);
    // 2. ties: steepest on the wide scan (its best smooth step within ±tieSep/2), then the nearest to the band
    let pick = cands[0];
    if (cands.length > 1) {
      const wd = W ? smooth(W) : null, half = Math.max(1, Math.round(CUT.tieSep / 2 / scan));
      const gw = (k) => { if (!wd) return 0; let b = -Infinity; for (let j = Math.max(0, k - half); j <= Math.min(n - 1 - d, k + half); j++) if (wd.o[j] && wd.o[j + d]) b = Math.max(b, wd.y[j] - wd.y[j + d]); return b; };
      const dist = (k) => { if (!band || !band.every(Number.isFinite)) return 0; const v = I[k].v + dvd / 2; return v < band[0] ? band[0] - v : v > band[1] ? v - band[1] : 0; };
      const sc = cands.map((k) => ({ k, w: gw(k), dd: dist(k) })), wBest = Math.max(...sc.map((s) => s.w));
      const tied = isFinite(wBest) ? sc.filter((s) => s.w >= wBest - CUT.tieRel * Math.abs(wBest)) : sc;
      tied.sort((a, b) => a.dd - b.dd || b.w - a.w); pick = (tied[0] || sc[0]).k;
    }
    // 3. the hump around the pick: every smooth step ≥ half its peak (floor and darkness rules do not trim it), gaps < walkGap bridged
    let yh = ys, oh = ok;
    if (CUT.humpSigma > CUT.sigma) { const R2 = Math.max(1, Math.ceil(3 * CUT.humpSigma / scan)); yh = new Float64Array(n); oh = new Uint8Array(n);
      for (let a = 0; a < n; a++) { let sw = 0, sy = 0; for (let k = Math.max(0, a - R2); k <= Math.min(n - 1, a + R2); k++) { if (!(I[k].a.cd > 0)) continue; const u = (k - a) * scan / CUT.humpSigma, ww = Math.exp(-0.5 * u * u); sw += ww; sy += ww * Math.log10(I[k].a.cd); } if (sw > 0) { yh[a] = sy / sw; oh[a] = 1; } } }
    const ga = (k) => (k >= 0 && k + d < n && oh[k] && oh[k + d] ? yh[k] - yh[k + d] : NaN);
    // the hump's peak on the broad profile: the local maximum nearest the pick
    { let k = pick; for (let it = 0; it < n; it++) { const up = ga(k + 1), dn = ga(k - 1), g = ga(k); if (up > g) k++; else if (dn > g) k--; else break; } pick = k; }
    const hp = ga(pick) / 2, gapK = Math.max(1, Math.round(CUT.walkGap / scan));
    const walk = (dir) => { let edge = pick, miss = 0; for (let k = pick + dir; k >= 0 && k + d < n; k += dir) { const g = ga(k); if (g >= hp) { edge = k; miss = 0; } else if (++miss > gapK) break; } return edge; };
    const lo = walk(-1), hi = walk(1);
    // sub-step: the half-height crossings, linear between the last sample above half and the next one
    const cross = (k, dir) => { const g0 = ga(k), g1 = ga(k + dir); return isFinite(g1) && g0 > g1 ? k + dir * (g0 - hp) / (g0 - g1) : k + dir * 0.5; };
    const vLo = I[0].v + cross(lo, -1) * scan, vHi = I[0].v + cross(hi, 1) * scan, vPeak = I[pick].v + dvd / 2;
    // CUT.center 'centroid': the step-weighted mean position over the hump (every sample ≥ half), less sensitive to where noise crosses the half line
    let vC = (vLo + vHi) / 2;
    if (CUT.center === 'centroid') { let sw = 0, sv = 0; for (let k = lo; k <= hi; k++) { const g = ga(k); if (g >= hp) { sw += g - hp; sv += (g - hp) * (I[0].v + k * scan); } } if (sw > 0) vC = sv / sw; }
    return { q: pick, d, v: vC + dvd / 2, vPeak, width: vHi - vLo, gSmooth: isFinite(gs[pick]) ? gs[pick] : ga(pick), soft: qt < 0 && CUT.above > 0, cands: cands.length };
  }
  /* evaluate one constraint at sampling offset (dh, dv) — reading the beam at (h + dh, v + dv) is the lamp re-aimed by
   * (−dh, −dv).  Returns rows { value, sd, at: [h, v], bound, isMin, margin, verdict, soft } (zones/min: the dimmest
   * sample; zones/max and imax: the brightest; sum: Σ of its points; gradient: the steepest step; linearity: the spread of
   * the inflection points).  A relative bound (minRel / maxRel: factor × another item's value, e.g. Zone I < 2 × 50R)
   * folds the reference's noise into the verdict.                                                                  */
  function evalItem(G, it, k, dh, dv, cache, refOf) {
    const I = (h, v, kh, kv) => RF.FarField.intensityAt(G, h + dh, v + dv, kh === undefined ? k : kh, kv);
    const res = [];
    const judge = (value, sd, at, bound, isMin, extra) => Object.assign({ value, sd, at, bound, isMin, margin: marginOf(value, bound, isMin), verdict: sure(value, sd, bound, isMin), soft: softOf(marginOf(value, bound, isMin)) }, extra || {});
    // a relative bound: bound = f × ref; the verdict uses σ of (value − bound)
    const judgeRel = (value, sd, at, rel, isMin) => {
      const r = refOf(rel.ref); if (!r || !isFinite(r.cd)) return judge(NaN, NaN, at, NaN, isMin, { rel });
      const bound = rel.factor * r.cd, s2 = Math.hypot(sd, rel.factor * r.sd), diff = isMin ? value - bound : bound - value;
      const verdict = !isFinite(value) ? 'unsure' : diff - 2 * s2 >= 0 ? 'pass' : diff + 2 * s2 < 0 ? 'fail' : 'unsure';
      return { value, sd: s2, at, bound, isMin, rel, margin: marginOf(value, bound, isMin), verdict, soft: softOf(marginOf(value, bound, isMin)) };
    };
    const both = (value, sd, at) => {                         // absolute and relative bounds of a value-type item
      if (it.min > 0) res.push(judge(value, sd, at, it.min, true));
      if (it.max > 0) res.push(judge(value, sd, at, it.max, false));
      if (it.minRel) res.push(judgeRel(value, sd, at, it.minRel, true));
      if (it.maxRel) res.push(judgeRel(value, sd, at, it.maxRel, false));
    };
    if (it.kind === 'point') {
      const r = I(it.h, it.v); both(r.cd, r.sd, [it.h, it.v]);
    } else if (it.kind === 'sum') {
      let e = 0, s2 = 0; for (const [h, v] of it.pts) { const r = I(h, v); e += r.cd; s2 += r.sd * r.sd; }
      both(e, Math.sqrt(s2), it.pts[0]);
    } else if (it.kind === 'zone') {
      const S = cache.get(it.id + ':z') || (cache.set(it.id + ':z', zoneSamples(G, it.poly)), cache.get(it.id + ':z'));
      let lo = null, hi = null;
      for (const [h, v] of S) {
        const r = I(h, v); if (!isFinite(r.cd)) continue;
        if (!lo || r.cd < lo.cd) lo = { cd: r.cd, sd: r.sd, at: [h, v] };
        if (!hi || r.cd > hi.cd) hi = { cd: r.cd, sd: r.sd, at: [h, v] };
      }
      const L = lo || { cd: NaN, sd: NaN, at: null }, H = hi || { cd: NaN, sd: NaN, at: null };
      // independent readings in the zone ≈ its samples × (sample spacing / kernel width)²
      const nInd = Math.max(1, S.length * Math.min(1, (S.st / (2 * k)) ** 2)), ze = Math.sqrt(2 * Math.log(nInd));
      const fix = (row) => { if (isFinite(row.value) && isFinite(row.bound)) { row.verdict = sureX(row.value, row.sd, row.bound, row.isMin, ze); row.extreme = ze; } return row; };
      if (it.min > 0) res.push(fix(judge(L.cd, L.sd, L.at, it.min, true)));
      if (it.minRel) res.push(fix(judgeRel(L.cd, L.sd, L.at, it.minRel, true)));
      if (it.max > 0) res.push(fix(judge(H.cd, H.sd, H.at, it.max, false)));
      if (it.maxRel) res.push(fix(judgeRel(H.cd, H.sd, H.at, it.maxRel, false)));
    } else if (it.kind === 'gradient') {
      const b = scanCut(G, it.h, it.v0, it.v1, it.scan || 0.05, it.dv || 0.1, it.kh || 0.25, dh, dv, it.cutPrior);
      const value = b ? b.g : NaN, sd = b ? b.sg : NaN, at = b ? [it.h, b.v] : null;
      const lg = { unit: 'log' };
      // failFrac (CUT.boot): the share of bootstrap copies on the wrong side of the bound, for an expected-fails reading of an unsure row
      const ff = (bound, isMin) => b && b.gCopies && b.gCopies.length ? { failFrac: b.gCopies.filter((x) => isMin ? x < bound : x > bound).length / b.gCopies.length } : {};
      if (it.min > 0) res.push(Object.assign(judge(value, sd, at, it.min, true), lg, ff(it.min, true)));
      if (it.max > 0) res.push(Object.assign(judge(value, sd, at, it.max, false), lg, ff(it.max, false)));
    } else if (it.kind === 'linearity') {
      const vs = it.hs.map((h) => scanCut(G, h, it.v0, it.v1, it.scan || 0.05, it.dv || 0.1, it.kh || 0.25, dh, dv, it.cutPrior));
      const ok = vs.every(Boolean), vv = ok ? vs.map((b) => b.v) : [];
      // R112: the spread of all inflections.  FMVSS 108 S10.18.9.1.4 (it.ref = 'centre'): each end within ± max of the middle scan
      const mid = vv[Math.floor(vv.length / 2)];
      const spread = !ok ? NaN : it.ref === 'centre' ? Math.max(...vv.map((v) => Math.abs(v - mid))) : Math.max(...vv) - Math.min(...vv), sd = (it.scan || 0.05) / 2;   // the scan step limits it, not shot noise
      // margin for a spread allowed to be 0: linear, in units of the limit (1 decade ≈ the whole limit)
      const r = judge(spread, sd, ok ? [it.hs[1] !== undefined ? it.hs[1] : it.hs[0], vv[1] !== undefined ? vv[1] : vv[0]] : null, it.max, false, { unit: 'deg' });
      r.margin = ok ? (it.max - spread) / Math.max(1e-9, it.max) : -1; r.soft = softOf(r.margin);
      // CUT.boot: decide from the bootstrap copies (copy j of each scan, jointly; the scans' noise is independent).  value stays the spread of the
      // bagged edges; sd = the copies' spread; pass / fail when ≥ 97.7 % of the usable copies agree (one-sided 2σ), else unsure
      if (ok && vs.every((b) => b.vs)) {
        const K = Math.min(...vs.map((b) => b.vs.length)), sp = [];
        for (let j = 0; j < K; j++) {
          const w = vs.map((b) => b.vs[j]); if (!w.every(Number.isFinite)) continue;
          const m = w[Math.floor(w.length / 2)]; sp.push(it.ref === 'centre' ? Math.max(...w.map((v) => Math.abs(v - m))) : Math.max(...w) - Math.min(...w));
        }
        if (sp.length >= 0.9 * K) {
          const inside = sp.filter((x) => x <= it.max).length / sp.length;
          r.sd = (quantile(sp, 0.84) - quantile(sp, 0.16)) / 2; r.boot = sp.length; r.failFrac = 1 - inside;
          r.verdict = inside >= 0.977 ? 'pass' : 1 - inside >= 0.977 ? 'fail' : 'unsure';
        } else r.verdict = 'unsure';
      }
      res.push(r);
    } else if (it.kind === 'imax') {
      const M = cache.get('map:' + k) || (cache.set('map:' + k, RF.FarField.map(G, k)), cache.get('map:' + k));
      let m = -1; for (let q = 0; q < M.cd.length; q++) if (M.cd[q] > (m < 0 ? -1 : M.cd[m])) m = q;
      const at = m >= 0 ? RF.FarField.binCentre(G, m % G.nh, Math.floor(m / G.nh)) : null;
      both(m >= 0 ? M.cd[m] : NaN, m >= 0 ? M.sd[m] : NaN, at);
    }
    return res;
  }
  /* Re-aim choices read ONE traced map at many offsets, so ranking them by verdict LABELS (fails, then unsure) chases shot noise: a row ~1σ from its bound is
   * 'unsure' in one trace and 'pass' in the next, and the chosen aim jumped 0.25° between traces of one design.  AIM.expected: rank by expected fails
   * Σ P(row fails) = Φ((bound − value)/σ) (min rows; mirrored for max) — smooth in noise, a sure fail still ≈ 1; the box moves only when it beats the aim by
   * AIM.hyst, and then by the SMALLEST move within AIM.tie of the best (since 10-10 at any move cost λ — before, λ > 0 took the strict minimum, a coin toss between ±0.5° moves — and only among the tied moves with the fewest sure fails, then fewest unsure rows: the smallest move must not be the one that leaves a row undecided) (many aims tie within noise; the strict minimum among them was a coin toss).  AIM.pointLcb: a per-point re-aim (FMVSS: best of 13 readings of one noisy map) CHOOSES with every reading pushed σ × pointLcb toward failing
   * (less winner's curse) and REPORTS the plain reading.  AIM.expected = false restores the label rules.  (10-09)                                         */
  // AIM.onlyFails: the lab re-aims to make a lamp PASS — with no sure fail at the instrumental aim, the box is not searched.  Before, rows within noise of
  // their bounds let ±0.5° moves tie and noise picked the side (one design, 3 seeds: h −0.5 / +0.5 / 0).  false = search the box whenever it helps.  (10-10)
  // AIM.noCutDesign false (12-27, Anya): a soft edge (no darkness above it) is aimed by the middle of its ramp like any other and pays at the sharpness row; judging it as
  // designed let a seat escape the aim by softening its edge.  Only a beam with no edge at all is judged as designed.
  const AIM = { expected: true, hyst: 0.5, tie: 0.1, pointLcb: 1, onlyFails: true, noCutDesign: false };
  const Phi = (z) => { const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z / 2); return z >= 0 ? (1 + y) / 2 : (1 - y) / 2; };
  const pFail = (r, push) => {
    if (!isFinite(r.value) || !isFinite(r.bound) || !(r.sd > 0)) return r.verdict === 'fail' ? 1 : r.verdict === 'pass' ? 0 : 0.5;
    const z = (r.isMin ? r.bound - r.value : r.value - r.bound) / r.sd + (push || 0); return Phi(z);
  };
  const expFails = (rows, push) => { let e = 0; for (const r of rows) e += pFail(r, push); return e; };
  // md.aimMoveCost (λ, expected fails per degree moved; default 0.5: with the 0.5 hysteresis a move must gain 0.5 + 0.5·|move|°, so one sure fail can still be fixed anywhere in the R112 box): a re-aim must pay for its size — 0 = seek the slimmest margins anywhere in the box,
  // large = stay at the instrumental / design aim unless a move clearly fixes rows.  ⚠️ Above the regulation's intent: a large λ can report a fail the
  // lab's re-aim would have passed.  (Anya 10-09: a dim notch near a test point must not drag the aim by noise.)
  const moveCostOf = (md) => (md && md.aimMoveCost >= 0 ? md.aimMoveCost : 0.5);
  const REAIM_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, 0.7071], [-0.7071, -0.7071], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]];
  function evalAt(G, items, k, dh, dv, cache, itemReaim, lamP) {
    lamP = lamP || 0;
    // references for relative bounds: a point item by name (read at this aim), or 'Imax' (the map's maximum)
    const refOf = (name) => {
      if (name === 'Imax') {
        const M = cache.get('map:' + k) || (cache.set('map:' + k, RF.FarField.map(G, k)), cache.get('map:' + k));
        let m = -1; for (let q = 0; q < M.cd.length; q++) if (M.cd[q] > (m < 0 ? -1 : M.cd[m])) m = q;
        return m >= 0 ? { cd: M.cd[m], sd: M.sd[m] } : null;
      }
      const it = items.find((x) => x.name === name && x.kind === 'point'); if (!it) return null;
      return RF.FarField.intensityAt(G, it.h + dh, it.v + dv, k);
    };
    const rows = [];
    for (const it of items) {
      let rs = evalItem(G, it, k, dh, dv, cache, refOf), off = null;
      // per-test-point re-aim (FMVSS 108 S14.2.5.5: "a 1/4° reaim is permitted in any direction at any test point"): each
      // point / zone / sum may be read up to itemReaim away, whichever reading does best (fewest fails, then unsure, then margin)
      if (itemReaim > 0 && (it.kind === 'point' || it.kind === 'zone' || it.kind === 'sum')) {
        const key = AIM.expected ? (r, off) => { let m = Infinity; for (const x of r) if (x.margin < m) m = x.margin; return [expFails(r, AIM.pointLcb) + lamP * (off || 0), 0, -m]; }
          : (r) => { let f = 0, u = 0, m = Infinity; for (const x of r) { if (x.verdict === 'fail') f++; else if (x.verdict === 'unsure') u++; if (x.margin < m) m = x.margin; } return [f, u, -m]; };
        let kb = key(rs);
        for (const [ox, oy] of REAIM_DIRS) {
          const alt = evalItem(G, it, k, dh + ox * itemReaim, dv + oy * itemReaim, cache, refOf), ka = key(alt, Math.hypot(ox, oy) * itemReaim);
          if (ka[0] < kb[0] - (AIM.expected ? 1e-6 : 0) || (Math.abs(ka[0] - kb[0]) <= (AIM.expected ? 1e-6 : 0) && (ka[1] < kb[1] || (ka[1] === kb[1] && ka[2] < kb[2] - 1e-12)))) { rs = alt; kb = ka; off = [+(-ox * itemReaim).toFixed(3), +(-oy * itemReaim).toFixed(3)]; }
        }
      }
      for (const r of rs) rows.push(Object.assign(r, { id: it.id, name: it.name, kind: it.kind, w: it.w > 0 ? it.w : 1 }, off ? { pointReaim: off } : {}));
    }
    let sw = 0, ss = 0, worst = Infinity; const n = { pass: 0, fail: 0, unsure: 0 };
    for (const r of rows) { sw += r.w; ss += r.w * r.soft; n[r.verdict]++; if (r.margin < worst) worst = r.margin; }
    return { rows, score: sw > 0 ? ss / sw : 1, worst: rows.length ? worst : 0, n, shift: [dh, dv] };
  }
  // a vertical angle with its direction: + is up (U), − down (D); dp = decimals (omit to print the number as is)
  const fmtVert = (v, dp) => (dp === undefined ? Math.abs(v) : Math.abs(v).toFixed(dp)) + '°' + (v > 0 ? ' U' : v < 0 ? ' D' : '');
  // the beam's cut-off (the inflection of a vertical scan at the gradient item's H, in the beam's own V), whatever the aim mode: null if none
  // where a cut-off edge belongs (tie-break band): from the preset's aim line up to H (LB2V: 0.4 D – 0)
  function cutBand(md) { const l = md.aimLine === undefined ? -0.57 : md.aimLine; return [Math.min(l, 0), Math.max(l, 0)]; }
  function findCut(G, md, items) {
    const g = items.find((x) => x.kind === 'gradient'), h = g ? g.h : -2.5 * mirrorH(md), line = md.aimLine === undefined ? -0.57 : md.aimLine;
    // search near the line first (the lab finds THE cut-off, not a stray streak at 4° U: SQM in the 7" bucket), then widely
    // (a lamp built far off its line still gets aimed)
    const S = md.aimScan > 0 ? md.aimScan : 3, kh = (g && g.kh) || 0.25;
    return scanCut(G, h, Math.max(G.v0 + 0.2, line - S), Math.min(G.v1 - 0.2, line + S), 0.05, 0.1, kh, 0, 0, cutBand(md)) || scanCut(G, h, Math.max(G.v0 + 0.2, -6), Math.min(G.v1 - 0.2, 4), 0.05, 0.1, kh, 0, 0, cutBand(md));
  }
  /* How the lamp is aimed before it is judged (as a sampling offset [dh, dv]):
   *   'design' — as built.   'peak' — maximum on HV (§6.3.1, a driving-beam-only lamp).
   *   'cutoff' — instrumental vertical aim (Annex 9 §3.1): the inflection of a vertical scan through the horizontal
   *              part of the cut-off at 2.5° from V-V goes on line B (aimLine, 0.57° D).  Horizontal: as designed.  */
  function aimOf(G, md, items, k, cache) {
    const mode = md.aimMode || 'design';
    if (mode === 'peak') {
      const M = cache.get('map:' + k) || (cache.set('map:' + k, RF.FarField.map(G, k)), cache.get('map:' + k));
      let m = -1; for (let q = 0; q < M.cd.length; q++) if (M.cd[q] > (m < 0 ? -1 : M.cd[m])) m = q;
      if (m < 0) return { base: [0, 0], note: 'no light to aim by' };
      const c = RF.FarField.binCentre(G, m % G.nh, Math.floor(m / G.nh));
      return { base: [c[0], c[1]], note: 'maximum (' + c[0].toFixed(2) + '°, ' + c[1].toFixed(2) + '°) put on HV' };
    }
    if (mode === 'manual') {   // md.aimManual { h, v }: beam moved right / up (°); no cut-off scan, no re-aim box (per-point re-aim still applies)
      const a = md.aimManual || {}, h = +a.h || 0, v = +a.v || 0;
      return { base: [-h, -v], note: 'manual: beam ' + (h ? Math.abs(h) + '° ' + (h > 0 ? 'R' : 'L') : '') + (h && v ? ', ' : '') + (v ? Math.abs(v) + '° ' + (v > 0 ? 'up' : 'down') : '') + (h || v ? '' : 'as designed') };
    }
    if (mode === 'cutoff') {
      const g = items.find((x) => x.kind === 'gradient'), h = g ? g.h : -2.5 * mirrorH(md), line = md.aimLine === undefined ? -0.57 : md.aimLine, b = findCut(G, md, items);
      if (!b) return { base: [0, 0], note: 'no cut-off found at ' + Math.abs(h) + '° to aim by: judged as designed' };
      // AIM.noCutDesign: a traced beam with no edge that has darkness above it has no cut-off to aim by; the steepest soft step is noise (HB3 s11, one design,
      // 3 seeds: aimed 2.9° down / 2.6° UP / 1.9° down).  The lab could not aim it either: judge it as designed and say so.  (10-10)
      // ⚠ Rarely fires: a step near the scan's top passes the darkness check by default (nothing above it is read), the known 10-09 window-edge limitation.
      if (b.soft && AIM.noCutDesign) return { base: [0, 0], note: 'no clear cut-off at ' + Math.abs(h) + '° (no edge with darkness above it): judged as designed', noCut: true };
      return { base: [0, +(b.v - line).toFixed(4)], note: 'cut-off inflection at ' + fmtVert(b.v, 2) + ' put on ' + fmtVert(line), cutV: b.v };
    }
    return { base: [0, 0], note: 'as designed' };
  }
  /* Judge a far-field grid against the spec.  → { rows, score (0–1), worst margin (decades), n: {pass, fail, unsure},
   * verdict: 'pass'|'fail'|'unsure'|'empty', aim (how it was aimed), shift: total sampling offset, reaim: the part from
   * the re-aim box, atAim (before re-aiming), moreRays (what would settle the unsure rows) }.
   * Re-aim box (aimBox, beam displacement for right-hand traffic: left / right / up / down degrees; §6.2.2.3 gives
   * 0.5 / 0.75 / 0.25 / 0.25) or, for older scenes, a symmetric aimTol.  Best = fewest sure fails, then fewest undecided rows,
   * then the smallest move (no move unless it changes a verdict).                                                                                                     */
  /* opts (optional, for the live view while rays are still being traced): the aim search is the expensive part — the re-aim box is ~250
   * full judgements and FMVSS's per-point re-aim multiplies each of them — so a growing run does not redo it:
   *   frozen: { base: [dh, dv], reaim: [dh, dv], note?, cutV? } — judge at exactly this aim (a previous full judgement's aim): no cut-off scan, no box search;
   *   noBox: true — find the instrumental aim (cheap) but skip the re-aim box search.
   * The finished run is judged without opts: that is the number to trust.                                                                                    */
  const HELD = ' (held while the trace runs)';   // the live note's suffix: added once, however many live judgements feed their note back
  function evaluate(G, md, opts) {
    const items = itemsOf(md);
    // the cut-off rows break ties between near-equal steps toward the preset's aim line (CUT.tie; items are copies, md is untouched)
    if (Number.isFinite(md.aimLine)) for (const it of items) if (it.kind === 'gradient' || it.kind === 'linearity') it.cutPrior = cutBand(md);
    const k = md.kernel > 0 ? md.kernel : 0.15, cache = new Map(), fz = opts && opts.frozen, skipBox = !!(fz || (opts && opts.noBox) || md.aimMode === 'manual');
    const aim = fz ? { base: fz.base.slice(), note: (fz.note || 'aim').replace(HELD, '') + HELD, cutV: fz.cutV } : aimOf(G, md, items, k, cache), [bh, bv] = aim.base;
    // the Road's manual inclination needs the cut-off position even when the judge aimed another way (design / peak / manual): note it, aim nothing
    if (!fz && aim.cutV === undefined && md.aimMode !== 'cutoff') { const cb = findCut(G, md, items); if (cb && !(cb.soft && AIM.noCutDesign)) aim.cutV = cb.v; }
    const ir = md.itemReaim > 0 ? md.itemReaim : 0, held = fz ? fz.reaim : [0, 0];
    const atAim = evalAt(G, items, k, bh, bv, cache, ir, moveCostOf(md));
    let best = held[0] || held[1] ? evalAt(G, items, k, bh + held[0], bv + held[1], cache, ir, moveCostOf(md)) : atAim, reaim = held.slice();
    let box = md.aimBox ? Object.assign({}, md.aimBox) : md.aimTol > 0 ? { left: md.aimTol, right: md.aimTol, up: md.aimTol, down: md.aimTol } : null;
    if (box && md.traffic === 'LHT') box = { left: box.right, right: box.left, up: box.up, down: box.down };
    if (!skipBox && box && items.length && (box.left || box.right || box.up || box.down) && !(AIM.onlyFails && !atAim.n.fail)) {
      const st = Math.max(G.step, md.aimStep || 0.05);
      const eBase = expFails(best.rows), cands = [], lam = moveCostOf(md);
      // beam moved right by x ⇔ sampling offset −x: dh ∈ [−right, +left], dv ∈ [−up, +down]
      for (let dv = -(box.up || 0); dv <= (box.down || 0) + 1e-9; dv += st) for (let dh = -(box.right || 0); dh <= (box.left || 0) + 1e-9; dh += st) {
        const ddh = +dh.toFixed(6) || 0, ddv = +dv.toFixed(6) || 0; if (!ddh && !ddv) continue;
        const r = evalAt(G, items, k, bh + ddh, bv + ddv, cache, ir, moveCostOf(md));
        // the lab re-aims only to make the lamp PASS: fewest sure fails, then fewest undecided rows, then the smallest move.  A move
        // that changes no verdict is not taken.  (Ranking by worst margin or soft score let rows no aim can fix — a sign point with
        // no light at all — drag the beam half a degree and sink 75R.)
        if (AIM.expected) { const e = expFails(r.rows) + lam * Math.hypot(ddh, ddv); if (e <= eBase - AIM.hyst) cands.push({ r, e, d: [ddh, ddv] }); continue; }
        const dF = r.n.fail - best.n.fail, dU = r.n.unsure - best.n.unsure;
        if (dF < 0 || (dF === 0 && dU < 0) || (dF === 0 && dU === 0 && Math.hypot(ddh, ddv) < Math.hypot(reaim[0], reaim[1]) - 1e-9)) { best = r; reaim = [ddh, ddv]; }
      }
      // the aim landscape is flat within noise: of the moves that beat the aim by ≥ hyst, take the best (expected fails + λ·move); with λ = 0, the SMALLEST within AIM.tie of the best (λ > 0 already prefers small moves)
      if (cands.length) { const eMin = Math.min(...cands.map((c) => c.e)), tie = AIM.tie, near = cands.filter((c) => c.e <= eMin + tie), fMin = Math.min(...near.map((c) => c.r.n.fail)), uMin = Math.min(...near.filter((c) => c.r.n.fail === fMin).map((c) => c.r.n.unsure)); let pick = null; for (const c of near) if (c.r.n.fail === fMin && c.r.n.unsure === uMin && (!pick || Math.hypot(c.d[0], c.d[1]) < Math.hypot(pick.d[0], pick.d[1]) - 1e-9 || (Math.abs(Math.hypot(c.d[0], c.d[1]) - Math.hypot(pick.d[0], pick.d[1])) <= 1e-9 && c.e < pick.e))) pick = c; best = pick.r; reaim = pick.d; }
    }
    const out = Object.assign({}, best, { expFails: expFails(best.rows), aim, reaim, atAim, atZero: atAim, kernel: k, distance: G.distance, conv: G.conv, rays: G.rays });
    out.verdict = !best.rows.length ? 'empty' : best.n.fail ? 'fail' : best.n.unsure ? 'unsure' : 'pass';
    // how many times more rays would turn each unsure row into a decided one (σ ∝ 1/√N): (2σ / |value − bound|)²
    let need = 1;
    for (const r of best.rows) if (r.verdict === 'unsure' && isFinite(r.value) && r.sd > 0 && r.unit !== 'deg') { const gap = Math.abs(r.value - r.bound); need = Math.max(need, gap > 0 ? (2 * r.sd / gap) ** 2 : 100); }
    out.moreRays = best.n.unsure ? Math.min(1000, need) : 1;
    return out;
  }

  // ---------------------------------------------------------------- feasibility (no trace needed)
  // Brightness theorem per direction: a passive mirror can't make the LED brighter, only bigger, so toward u the
  // envelope can add at most R · L · A⊥(u) cd (its silhouette), plus the LED's own direct intensity.  Upper bounds:
  // a min above it can't be met by ANY design in this envelope.  Flux: Σ over min-zones of min × Ω ≤ what the
  // LED emits (× R for reflected light).
  function feasibility(scene) {
    const md = scene.modeD, src = scene.source, out = [];
    if (!(src.power > 0)) return out;
    // several emitters: the envelope's ceiling is still R × the BRIGHTEST luminance × its silhouette (étendue doesn't add
    // up past the aperture), the direct light sums, and so does the flux
    const srcs = RF.Source.all(scene), R = scene.modeA.reflectivity || 0.9, P = RF.Source.totalPower(scene);
    const L = srcs.reduce((m, x) => Math.max(m, RF.Photometry.luminance(x, RF.Source.frame(x).a)), 0);
    const items = itemsOf(md);
    for (const it of items) {
      if (it.kind !== 'point' || !(it.min > 0)) continue;
      const u = RF.FarField.dirOf(it.h, it.v, md.conv);
      const env = isFinite(L) ? R * L * RF.Photometry.boxProj(scene.envelope.half, u) : Infinity;
      let direct = 0;
      for (const x of srcs) { const c = Math.max(-1, Math.min(1, V.dot(u, RF.Source.frame(x).a))); direct += x.power * RF.Source.intensity(x, Math.acos(c)) / RF.Source.totalIntegral(x); }
      const ceil = env + (isFinite(direct) ? direct : 0);
      out.push({ id: it.id, name: it.name, need: it.min, ceiling: ceil, ok: it.min <= ceil });
    }
    let lm = 0; const parts = [];
    for (const it of items) {
      if (it.kind !== 'zone' || !(it.min > 0)) continue;
      let om = 0; const st = 0.1;
      let hs = Infinity, he = -Infinity, vs = Infinity, ve = -Infinity;
      for (const [h, v] of it.poly) { hs = Math.min(hs, h); he = Math.max(he, h); vs = Math.min(vs, v); ve = Math.max(ve, v); }
      for (let v = vs; v < ve; v += st) for (let h = hs; h < he; h += st) if (inPoly(it.poly, h + st / 2, v + st / 2)) om += RF.FarField.binOmega(h, h + st, v, v + st, md.conv);
      lm += it.min * om; parts.push(it.name);
    }
    if (parts.length) out.push({ kind: 'flux', names: parts, need: lm, ceiling: P, ok: lm <= P });
    return out;
  }

  // The limits at one direction: floor = the largest min of any point (within `rad` degrees) / sum point / min-zone
  // covering it; ceiling = the smallest max (relative caps like "Zone I < 2 × 50R" resolved against the referenced
  // point's min). { lo: 0 = no floor, hi: Infinity = no ceiling }. Shared by the solver's working target and the
  // far-field limits / margin map, so the two can't disagree.
  function limitsAt(items, h, vv, rad) {
    let lo = 0, hi = Infinity;
    for (const it of items) {
      let covers = false, mn = it.min, mx = it.max;
      if (it.kind === 'point') covers = Math.hypot(h - it.h, vv - it.v) <= rad;
      else if (it.kind === 'zone') covers = inPoly(it.poly, h, vv);
      else if (it.kind === 'sum') { covers = it.pts.some(([ph, pv]) => Math.hypot(h - ph, vv - pv) <= rad); mn = it.min > 0 ? it.min / it.pts.length : 0; }
      if (!covers) continue;
      if (it.maxRel) { const r = items.find((x) => x.name === it.maxRel.ref); if (r && r.min > 0) mx = Math.min(mx > 0 ? mx : Infinity, it.maxRel.factor * r.min); }
      if (mn > 0) lo = Math.max(lo, mn);
      if (mx > 0) hi = Math.min(hi, mx);
    }
    return { lo, hi };
  }
  // ---------------------------------------------------------------- asking a solver
  // The relative illuminance target on the design plane (paint grid) for this spec + painting.
  //   floor(H, V)   = the largest min of any point (within `rad` of it) or min-zone covering the cell
  //   ceiling(H, V) = the smallest max of any point (within `rad`) or max-zone covering it
  //   shape(H, V)   = painting × paintCd (paintCd 0 = auto: the largest min in the spec, or 10,000 cd)
  //   I* = min(ceiling, max(floor, paintWeight × shape))   then E ∝ I* cos³θ (flat plane), normalised to 1.
  function workingPaint(scene) {
    const md = scene.modeD, res = scene.target.res, T = RF.Engine.designFrame(scene.target), c = scene.source.pos;
    const items = itemsOf(md), paint = scene.modeA.paint, out = new Array(res * res).fill(0);
    const pcd = paintCdOf(md), w = md.usePaint === false ? 0 : (md.paintWeight === undefined ? 1 : md.paintWeight);
    const cellDeg = Math.atan(2 * T.half / res / Math.max(1e-9, V.dist(T.C, c))) * 180 / Math.PI, rad = Math.max(0.5, 1.5 * cellDeg);
    let mx = 0;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const [u, v] = RF.Engine.cellCenter(T, i, j), wpt = RF.Engine.targetUVtoWorld(T, u, v), d = V.sub(wpt, c), [h, vv] = RF.FarField.hvOf(d, md.conv);
      const { lo, hi } = limitsAt(items, h, vv, rad);
      const k = j * res + i, I = Math.min(hi, Math.max(lo, w * (paint[k] || 0) * pcd));
      const cosT = Math.abs(V.dot(V.norm(d), T.n)), L = V.len(d);
      const E = I * cosT / (L * L);                       // E = I cos θ / r²
      out[k] = E; if (E > mx) mx = E;
    }
    if (mx > 0) for (let k = 0; k < out.length; k++) out[k] = +(out[k] / mx).toFixed(5);
    return out;
  }
  // A plausible low-beam painting in (H, V), drawn onto the paint grid: a flat cut-off at 0.57° down on the oncoming
  // side, a 15° rise on the own side, a hot zone under the elbow, a wide foreground spread.  A starting shape to edit.
  // md.seedGlow (cd, 0 = none): a dim even glow ABOVE the cut-off, up to 4.5° U across ±9° — the overhead-sign light
  // (points 1–8 need 65–125 cd each) that a pure low-beam painting never asks for.  Kept under B50L's 350 cd.
  function seedPaint(scene) {
    const md = scene.modeD, res = scene.target.res, T = RF.Engine.designFrame(scene.target), s = mirrorH(md), out = new Array(res * res).fill(0);
    const t15 = Math.tan(15 * Math.PI / 180);
    const line = md.aimLine < 0 ? md.aimLine : -0.57;                // the cut-off where the spec aims it (R112 0.57° D, FMVSS VOL 0.4° D)
    const us = /^fmvss/.test(md.preset || '');
    const glowCd = md.seedGlow > 0 ? md.seedGlow : 0, pcd = paintCdOf(md), above = new Array(res * res).fill(0);
    let mx = 0;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const [u, v] = RF.Engine.cellCenter(T, i, j), [h0, vv] = hvAtUV(scene, u, v), h = s * h0;
      // ECE: a 15° rise on the own side.  US (FMVSS VOL): the own side steps up within ~1° to ~1° U — Table XIX wants
      // 500–2,700 cd at 0.5° U and ≥ 200 cd at 1.5° U, 1°–3° R.
      const cut = h <= 0 ? line : us ? Math.min(line + 1.4 * h, 1.0) : Math.min(line + h * t15, 1.0);
      if (!(vv <= cut)) {                                // above the cut-off: only the glow, if any
        // (a notch at B50L, 3.43° L 0.57° U, max 350 cd: the glow there would be half the budget, and Point 8 (≥ 125 cd) is 0.8° away)
        if (glowCd > 0 && vv <= 6) above[j * res + i] = Math.min(1, Math.exp(-(((Math.max(0, Math.abs(h) - 9)) / 2) ** 2)) * Math.exp(-(((Math.max(0, vv - 4.5)) / 0.8) ** 2))) * (1 - 0.65 * Math.exp(-((h + 3.43) ** 2 + (vv - 0.57) ** 2) / 0.5));
        continue;
      }
      if (vv < -10 || Math.abs(h) > 40) continue;
      const hot = Math.exp(-(((h - 1.5) / 4) ** 2) - (((vv + 1.2) / 0.9) ** 2));
      const wide = Math.exp(-((h / 20) ** 2)) * Math.exp(-(((vv + 1.5) / 2.5) ** 2));
      const I = 0.8 * hot + 0.35 * wide;
      out[j * res + i] = I; if (I > mx) mx = I;
    }
    if (mx > 0) for (let k = 0; k < out.length; k++) out[k] = +(Math.min(1, out[k] / mx + above[k] * glowCd / pcd)).toFixed(5);
    return out;
  }
  // A painting from the road instead of a shape: each direction gets the intensity it needs to put 5 lx (IIHS, 25 cm up,
  // sensor facing the car) on the road where it lands, out to 100 m along the right edge and 60 m along the left road
  // edge (the IIHS no-demerit distances), interpolated across the lanes; nothing above the horizon or past the goal.
  // I = 5 lx · r² / cosθ, split over the lamps (Spec → Road: height, spacing, one / two). → { paint (0–1), cd: the
  // intensity a painted 1.0 stands for }. The secondary goal "light the road", not a beam shape someone drew.
  function roadGoalPaint(scene) {
    const md = scene.modeD, res = scene.target.res, T = RF.Engine.designFrame(scene.target), s = mirrorH(md), out = new Array(res * res).fill(0);
    const road = RF.Road ? RF.Road.resolve(md.road, md.preset) : Object.assign({ mountH: 0.65, two: true }, md.road || {}), I3 = RF.Road ? RF.Road.IIHS : { lane: 3.3, sensorZ: 0.25, lux: 5 };
    const drop = road.mountH - I3.sensorZ, nl = road.two === false ? 1 : 2, yR = -I3.lane / 2, yL = 1.5 * I3.lane;
    let mx = 0;
    if (!(drop > 0)) return { paint: out, cd: 0 };
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const [u, v] = RF.Engine.cellCenter(T, i, j), [h0, vv] = hvAtUV(scene, u, v), h = s * h0;
      if (!(vv < -0.05)) continue;                       // at or above the horizon: never reaches the sensor height
      const dist = drop / Math.tan(-vv * Math.PI / 180), x = dist * Math.cos(h * Math.PI / 180), y = -dist * Math.sin(h * Math.PI / 180);
      if (x < 5 || y < yR || y > yL) continue;          // off the road (or under the bumper)
      const goal = 100 + (60 - 100) * (y - yR) / (yL - yR);
      if (x > goal) continue;
      const r = Math.hypot(x, y, drop), I = I3.lux * r * r / (x / r) / nl;
      out[j * res + i] = I; if (I > mx) mx = I;
    }
    if (mx > 0) for (let k = 0; k < out.length; k++) out[k] = +(out[k] / mx).toFixed(5);
    return { paint: out, cd: Math.round(mx) };
  }
  // the intensity a painted 1.0 stands for: md.paintCd, or (0 = auto) the largest single-point / zone minimum, or 10,000 cd
  function paintCdOf(md) {
    let auto = 0; for (const it of itemsOf(md)) if (it.min > 0 && it.kind !== 'gradient' && it.kind !== 'linearity' && it.kind !== 'imax' && it.kind !== 'sum') auto = Math.max(auto, it.min);
    return md.paintCd > 0 ? md.paintCd : auto || 10000;
  }
  /* The scene a paint solver is handed in Spec mode: the same, but with the target plane moved to md.solveAt (default 25 m;
   * 0 = the user's plane), square, untilted, centred on the axis and sized to the spec window — the solvers aim at points on a
   * flat plane, and at 10 m a facet 40 mm off-axis aims 0.2° wrong.  The painting (the secondary goal, drawn on the user's
   * plane) is carried over by direction.  The user's scene is not touched.                                              */
  function solveScene(scene) {
    const md = scene.modeD || {}, D = md.solveAt === undefined ? 25000 : +md.solveAt, t0 = scene.target;
    if (scene.mode !== 'D' || !(D > 0) || (D === t0.distance && !t0.tiltX && !t0.tiltY && t0.linked !== false)) return scene;
    const t = Object.assign({}, t0, { distance: D, tiltX: 0, tiltY: 0, linked: true, aim: [D, 0, 0] });
    const out = Object.assign({}, scene, { target: t });
    t.size = Math.round(fitTargetSize(out));
    const res = t0.res, T = RF.Engine.designFrame(t), To = RF.Engine.designFrame(t0), p = scene.modeA.paint, np = new Array(res * res).fill(0);
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const [u, v] = RF.Engine.cellCenter(T, i, j), [h, vv] = hvAtUV(out, u, v), uv = planeUV(scene, h, vv);
      if (!uv) continue;
      const io = Math.floor((uv[0] + To.half) / (2 * To.half) * res), jo = Math.floor((uv[1] + To.half) / (2 * To.half) * res);
      if (io >= 0 && io < res && jo >= 0 && jo < res) np[j * res + i] = p[jo * res + io] || 0;
    }
    out.modeA = Object.assign({}, scene.modeA, { paint: np });
    return out;
  }
  /* Fixtures: envelopes to compare solvers and emitters in (the spec bench, tests/bench-spec.js, and the scene presets).
   * Box-type: the LED on the envelope's floor facing up, placed as in the default scene (just above the floor, near the back);
   * half = [depth/2, width/2, height/2] (x = throw).  sealed7: a 7-inch round sealed-beam bucket with the LED at the front
   * firing back into it — an H6024 is Ø178 × 127 mm overall (retail listings); Ø165 × 100 mm usable is an estimate — and a
   * Ø30 mm mount in front of the LED that absorbs.                                                                   */
  const FIXTURES = {
    box: { label: 'Reflector box 105 × 55 × 56 mm (the default)', half: [27.95, 52.59, 27.46] },
    slim: { label: 'Slim reflector 120 × 35 × 50 mm', half: [25, 60, 17.5] },
    module: { label: 'Small module 60 × 40 × 45 mm', half: [22.5, 30, 20] },
    sealed7: { label: '7-inch sealed-beam bucket Ø165 × 100 mm, LED at the front firing back', bucket: { r: 82.5, depth: 100, mount: 15 } },
  };
  const BOX0 = { pos: [-36.58, -3.53, 13.58], axis: [-0.0086, 0.0052, 0.99995], d: [4.53, -3.39, 26.89], half: [27.95, 52.59, 27.46] };
  function applyFixture(scene, id) {
    const f = FIXTURES[id]; if (!f) return null;
    scene.groups.M.surfaces = (scene.groups.M.surfaces || []).filter((x) => x.id !== 'Mmount');
    if (f.bucket) {
      const b = f.bucket;
      Object.assign(scene.source, { pos: [0, 0, 0], axis: [-1, 0, 0], roll: 0 });
      Object.assign(scene.envelope, { shape: 'cylinder', axis: 0, center: [-b.depth / 2, 0, 0], half: [b.depth / 2, b.r, b.r], keepOut: 5 });
      scene.groups.M.surfaces.push({ type: 'plane', id: 'Mmount', P: [0.6, 0, 0], n: [-1, 0, 0], clip: { kind: 'disc', r: b.mount }, optics: { interaction: 'absorb' } });
    } else {
      const h = f.half, k = h.map((x, i) => x / BOX0.half[i]);
      Object.assign(scene.source, { pos: BOX0.pos.slice(), axis: BOX0.axis.slice(), roll: 0 });
      Object.assign(scene.envelope, { shape: 'box', axis: 2, center: [BOX0.pos[0] + BOX0.d[0] * k[0], BOX0.pos[1] + BOX0.d[1] * k[1], BOX0.pos[2] + h[2] - (BOX0.half[2] - BOX0.d[2])], half: h.slice(), keepOut: 5 });
    }
    scene.groups.A.surfaces = [];
    return f;
  }
  // what a spec-aware solver reads (input.spec): the constraints with traffic resolved, in (H, V) degrees, plus how they're measured
  function solverSpec(scene) {
    const md = scene.modeD;
    return { preset: md.preset, items: itemsOf(md), conv: md.conv || 'A', kernel: md.kernel, step: md.step, window: windowOf(md), traffic: md.traffic,
      measure: { distance: measureAt(scene) > 0 ? measureAt(scene) : Infinity }, aim: { mode: md.aimMode || 'design', line: md.aimLine === undefined ? -0.57 : md.aimLine, scan: md.aimScan || 3, box: md.aimBox || null, itemReaim: md.itemReaim || 0 },
      centre: scene.source.pos.slice(), ideal: RF.IdealBeam ? RF.IdealBeam.of(md) : null };   // ideal-beam goals: only solvers that ask for them read this
  }
  // target size that shows the whole spec window at the current distance (square plane, centred on the axis)
  function fitTargetSize(scene) {
    const win = windowOf(scene.modeD), D = scene.target.distance;
    const ext = Math.max(Math.abs(win[0]), Math.abs(win[1]), Math.abs(win[2]), Math.abs(win[3]));
    return 2 * D * Math.tan(Math.min(80, ext) * Math.PI / 180);
  }

  RF.Spec = { CUT, AIM, scanCut, cutBand, FIXTURES, applyFixture, solveScene, solverSpec, PRESETS, defaults, applyPreset, presetState, newId, itemsOf, inPoly, windowOf, fmtVert, measureAt, gridOpts, wideOpts, roadSource, limitsAt, planeUV, hvAtUV, evaluate, feasibility, workingPaint, seedPaint, roadGoalPaint, fitTargetSize };
})(typeof globalThis !== 'undefined' ? globalThis : this);
