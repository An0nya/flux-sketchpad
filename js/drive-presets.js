// DRIVE PRESETS (12-23, Anya: too many competing controls). Two levels over the options in js/options-registry.js:
//   LEVELS  one choice for the whole look (Classic / Balanced / Full); it only picks a step for every group
//   GROUPS  eight controls (trees, roadside, terrain, wet road, shadows, fog, eye glare, resolution); a step writes a bundle of options
// Nothing here is stored: the step shown is read back from the options (stepOf), so a hand-made change reads as Custom and old profiles still work.
// Classic is the shipped default of every option it names (tests/drive-presets.js holds that), so the look nobody touched reads as Classic.
// Weather, wetness, traffic and the scene are not in any preset: "how wet" is the weather's, "how good the wet looks" is the Wet road group's.
(function (root) {
  'use strict';
  const RF = root.RF = root.RF || {};
  const D = () => RF.Drive, onPass = (o) => !!(o && o.mountainPass);
  const omit = (o, ks) => { const r = Object.assign({}, o); for (const k of ks) delete r[k]; return r; };

  const TREES0 = { leafyFoliage: false, treeStyle: 'classic', treeDist: 140, undergrowth: false, underCards: 0, meshTrees: false, meshFar: 'traced', meshHoles: 'off', meshDetail: 'off', meshDetailNear: 20, meshUnder: false, treeVerge: 0 };
  // far trees as flat cards, leaf holes depth-first and lod detail were free on the 18 Pro Max (experiments/halo-perf/HANDOFF-mesh-trees.md, 12-02)
  const TREES = Object.assign({}, TREES0, { leafyFoliage: true, treeStyle: 'natural', meshTrees: true, meshFar: 'card', meshHoles: 'prepass', meshDetail: 'lod' });
  const ROADSIDE = ['detailedModels', 'meshRail', 'meshLamps', 'meshSigns', 'meshDelineators', 'meshPowerlines', 'meshActors'];
  const all = (ks, v) => Object.fromEntries(ks.map((k) => [k, v]));
  const WET0 = { wetSheen: false, surfaceSheen: false, streakLampPattern: false, streakOcclusion: false, markingWet: 'off', wetRipple: 0, wetWobble: 0, wetPatches: false, wetVeil: false, wetVeilStreak: false, glareReuse: 'off', streakLimit: 'off', roadFilm: 'glossy' };
  const WET1 = Object.assign({}, WET0, { wetSheen: true, streakLimit: 'faint', roadFilm: 'matte' });
  const WET2 = Object.assign({}, WET1, { surfaceSheen: true, streakLampPattern: true, streakOcclusion: true, markingWet: 'standard', wetRipple: 0.25 });
  const SHADOW_KEYS = ['trafficShadows', 'shadowRes', 'trafficShadowSoft'];   // the Shadows group owns these; the halo bundles also carry them
  const RANGE_KEYS = ['haloRange', 'trafficRange', 'trafficLightRange'];       // written with a fog step, not compared (like haloLevelOf)
  // 12-24 (Anya): our own beam is the baseline level at every step: coarse, half size and strongly blurred looks more like real mist than the finer levels
  const fog = (level, res) => Object.assign({ trafficHalo: 16, lampConeRes: res }, D().airLevelBundle('baseline'), omit(D().haloLevelBundle(level), SHADOW_KEYS), { haloDiv: 4, haloBlur: 'off', carBeamLimit: 'quick' });   // carBeamLimit 12-27: her phone, foggy traffic, 1.9 ms (cool) to 8 ms (warm) a frame, no visible change. 12-24: a quarter of the picture width costs half the frame of 1/1.4 in foggy traffic; coarser gains nothing. 12-25 (Anya: 1/4 puts fog above the lamps): the table blur spreads in table cells, so at 1/4 it smeared the cutoff; off, 1/4 is as close to the fine table as 1/1.8 with medium blur
  const GLARE = (o) => (o && o.glare && o.glare !== 'off' ? {} : { glare: 'dry' });   // a glare strength already chosen in the top strip stays

  // step: [id, label, bundle | (options) => bundle, what it does]
  const GROUPS = [
    { id: 'trees', label: 'Trees and plants', steps: [
      ['classic', 'Classic', TREES0, 'the original traced trees'],
      ['cards', 'Flat cards', Object.assign({}, TREES, { treeDist: 1, undergrowth: true, meshUnder: true, underCards: 1 }), 'detailed flat pictures at every distance, nothing pops in; no tree shadows'],
      ['near', 'Mesh, near', Object.assign({}, TREES, { treeDist: 30, meshDetailNear: 10 }), '3D to 30 m, flat cards beyond, no undergrowth'],
      ['verge', 'Mesh, roadside', Object.assign({}, TREES, { treeDist: 60, treeVerge: 5, undergrowth: true, meshUnder: true }), '3D within 5 m of the shoulder and 60 m ahead, flat cards of the same trees elsewhere, with undergrowth'],
      ['far', 'Mesh, far', Object.assign({}, TREES, { treeDist: 60, undergrowth: true, meshUnder: true }), '3D to 60 m, with undergrowth'],
      ['max', 'Mesh, max', Object.assign({}, TREES, { treeDist: 140, meshDetailNear: 40, undergrowth: true, meshUnder: true }), '3D to 140 m, with undergrowth']] },
    { id: 'roadside', label: 'Cars and roadside', steps: [
      ['classic', 'Classic', all(ROADSIDE, false), 'simple cars, traced rails and poles'],
      ['mesh', 'Mesh', all(ROADSIDE, true), 'detailed cars, mesh people and deer, lamps, signs, signals, posts and wires; the guardrail on the mountain pass']] },
    { id: 'terrain', label: 'Terrain', shown: onPass, steps: [
      ['smooth', 'Smooth', { terrainDetail: false }, 'plain hillsides'],
      ['detailed', 'Detailed', { terrainDetail: true }, 'rock, benches, shrubs and overlooks']] },
    { id: 'wet', label: 'Wet road', steps: [
      ['off', 'Off', WET0, 'no light streaks'],
      ['simple', 'Simple', WET1, 'streaks from lamps'],
      ['good', 'Good', WET2, 'streaks dim behind things; signs, ripples and wet paint too'],
      ['full', 'Full', Object.assign({}, WET2, { wetRipple: 0.5, wetWobble: 0.25, wetPatches: true, wetVeil: true, wetVeilStreak: true, glareReuse: 'on' }), 'adds puddles, wobble and glare off the road']],
    skip: ['glareReuse', 'streakLimit'],   // speed only: an older saved look without it still reads as its step
    note: 'Shows on a damp or wet road (set under Weather and traffic).' },
    { id: 'shadows', label: 'Shadows', steps: [
      ['off', 'Off', { trafficShadows: 'off', lampShadows: 'off' }, 'no shadows from oncoming cars or street lamps'],
      ['cars', 'Oncoming cars', { trafficShadows: 'all', shadowRes: '512x512', trafficShadowSoft: 'off', lampShadows: 'off' }, 'shadows from oncoming headlamps'],
      ['lamps', 'Cars and lamps', { trafficShadows: 'all', shadowRes: '512x512', trafficShadowSoft: '2x2', lampShadows: '4' }, 'softer, plus four street lamps (needs mesh trees)']] },
    { id: 'fog', label: 'Fog and beams', skip: [...RANGE_KEYS, 'carBeamLimit'], steps: [
      ['basic', 'Basic', { scatter: 0, trafficHalo: 0, lampConeRes: 'legacy', carBeamLimit: 'off' }, 'no headlamp beams in the air'],
      ['low', 'Low', () => fog('low', 'quarter'), 'your beam, and the two nearest cars'],
      ['medium', 'Medium', () => fog('medium', 'quarter'), 'your beam, and four cars'],
      ['high', 'High', () => fog('high', 'half'), 'your beam, and finer beams from eight cars']],
    note: 'A beam step in clear air starts a light haze.' },
    { id: 'glare', label: 'Eye glare', steps: [
      ['off', 'Off', { glare: 'off', glareModel: 'current' }, 'lamps never dazzle'],
      ['simple', 'Simple', (o) => Object.assign({ glareModel: 'current' }, GLARE(o)), 'haze around bright lamps'],
      ['perceptual', 'Perceptual', (o) => Object.assign({ glareModel: 'perceptual' }, GLARE(o), RF.Options.GLARE_MODELS.perceptual), 'starbursts and scatter, as an eye sees them']] },
    { id: 'resolution', label: 'Resolution', steps: [
      ['smallest', 'Smallest', { simCeiling: 'small', dynamicResolution: false, qualityGovernor: 'off', samples: '1', sharpReflectors: 'on' }, '480 wide, with sharp reflectors and lane lines'],
      ['battery', 'Battery', { simCeiling: 'medium', dynamicResolution: true, qualityGovernor: 'on', samples: '1', sharpReflectors: 'on' }, 'smaller picture, sheds detail to hold the frame rate'],
      ['standard', 'Standard', { simCeiling: 'high', dynamicResolution: false, qualityGovernor: 'off', samples: '1', sharpReflectors: 'off' }, 'the usual size'],
      ['sharp', 'Sharp', { simCeiling: 'ultra', dynamicResolution: false, qualityGovernor: 'off', samples: '1', sharpReflectors: 'off' }, 'up to 2560 wide']] },
  ];
  const LEVELS = [
    ['classic', 'Classic', { trees: 'classic', roadside: 'classic', terrain: 'smooth', wet: 'off', shadows: 'cars', fog: 'basic', glare: 'off', resolution: 'standard' }, 'the original look'],
    ['balanced', 'Balanced', { trees: 'cards', roadside: 'mesh', terrain: 'detailed', wet: 'simple', shadows: 'cars', fog: 'low', glare: 'perceptual', resolution: 'standard' }, 'mesh everything, light effects kept cheap'],
    ['full', 'Full', { trees: 'max', roadside: 'mesh', terrain: 'detailed', wet: 'full', shadows: 'lamps', fog: 'high', glare: 'perceptual', resolution: 'standard' }, 'everything on: heavy'],
  ];
  // WEATHER (12-25, Anya: a rainy preset). Its own row, in no whole-look level: air, wetness, falling drops and the windscreen together
  const DRYAIR = { weather: 'legacy', visibility: null, wetness: 0, wet: false, rainFall: 'off', windscreen: 'off' };
  const wetLook = (b) => (o) => (stepOf(o, 'wet') === 'off' ? Object.assign({}, WET1, b) : Object.assign({}, b));   // rain without a sheen on the road looks dry
  const SKYROW = { id: 'weather', label: 'Weather', skip: Object.keys(WET0), steps: [
    ['clear', 'Clear and dry', DRYAIR, 'dry road, clear air'],
    ['mist', 'Mist', Object.assign({}, DRYAIR, { weather: 'mist', wetness: 0.3, wet: true }), 'damp road, a kilometre of visibility'],
    ['fog', 'Fog', Object.assign({}, DRYAIR, { weather: 'fog', wetness: 0.3, wet: true }), 'damp road, 300 m of visibility'],
    ['rain', 'Rain', wetLook({ weather: 'rain', visibility: null, wetness: 0.6, wet: true, rainFall: 'steady', windscreen: 'wipers' }), 'wet road, falling rain, wipers'],
    ['downpour', 'Downpour', wetLook({ weather: 'light-mist', visibility: null, wetness: 1, wet: true, rainFall: 'heavy', windscreen: 'wipers' }), 'standing water, heavy rain, fast wipers']],
    note: 'Falling drops and wipers show on the 3D road.' };
  // ERAS (12-26, Anya): lamps, signs, street lights and signals of one time together. In no whole-look level
  const eraStep = (id, sheet, street, sig) => (o) => ({ trafficShuffle: id, carLamps: id, signSheeting: sheet, signalLamps: sig, streetLamps: o.streetLamps === 'off' ? 'off' : street, carModels: o.carModels === 'lineup' ? 'lineup' : 'modern', detailedModels: true });
  const ERAROW = { id: 'era', label: 'Era', skip: ['carModels', 'detailedModels'], steps: [
    ['mixed', 'Mixed', (o) => ({ trafficShuffle: o.trafficShuffle === 'library' ? 'library' : 'off', carLamps: 'body', signSheeting: 'sheeting', signalLamps: 'fixed', streetLamps: ['off', 'led'].includes(o.streetLamps) ? o.streetLamps : 'sodium' }), 'no era: lamps as set elsewhere'],
    ['sealed', 'Sealed beam (to early 80s)', eraStep('sealed', 'beads', 'mercury', 'bulb'), 'round and rectangular sealed beams, mercury street lamps, bulb signals, dim signs'],
    ['halogen', 'Halogen and early HID (mid 80s to 2000s)', eraStep('halogen', 'sheeting', 'sodium', 'bulb'), 'moulded lamps and a few early HIDs, sodium street lamps, bulb signals'],
    ['modern', 'Modern', eraStep('modern', 'prismatic', 'led', 'led'), 'LED headlamps, street lamps and signals, bright prismatic signs']],
    note: 'Beams are stand-ins until a saved beam is named with #sealed, #halogen or #modern. Car faces need the 3D renderer.' };
  const ROWS = [SKYROW, ERAROW, ...GROUPS];
  const groupOf = (id) => ROWS.find((g) => g.id === id);
  const defs = (() => { let d = null; return () => d || (d = RF.Options.defaults ? RF.Options.defaults() : {}); })();
  const val = (o, k) => (k === 'wetness' ? D().wetnessOf(o || {}) : k === 'wet' ? D().wetnessOf(o || {}) > 0 : o && o[k] !== undefined ? o[k] : k === 'glareModel' ? 'current' : defs()[k]);
  const same = (a, b) => (typeof b === 'boolean' ? !!a === b : typeof b === 'number' ? Number(a) === b : String(a) === String(b));
  const bundle = (g, id, o) => { const s = g.steps.find((x) => x[0] === id); return s ? Object.assign({}, typeof s[2] === 'function' ? s[2](o || {}) : s[2]) : null; };
  // the step whose bundle the options already hold, else 'custom'. Eye glare Simple and Perceptual accept any glare strength but off.
  function stepOf(o, gid) {
    const g = groupOf(gid);
    for (const [id] of g.steps) {
      const b = omit(bundle(g, id, o), g.skip || []);
      if (Object.keys(b).every((k) => same(val(o, k), b[k]))) return id;
    }
    return 'custom';
  }
  // the options one group step writes. Fog in clear air also starts the light haze (3 km), as the air beam level does; otherwise nothing would show.
  function stepPatch(o, gid, id) {
    const b = bundle(groupOf(gid), id, o); if (!b) return null;
    if (gid === 'fog' && id !== 'basic' && val(o, 'visibility') == null && val(o, 'weather') === 'legacy') b.visibility = 3000;
    return b;
  }
  function levelPatch(o, id) {
    const l = LEVELS.find((x) => x[0] === id); if (!l) return null;
    return Object.assign({}, ...GROUPS.map((g) => stepPatch(o, g.id, l[2][g.id])));
  }
  // the endless 3D road, as the scene menu picks it: with traffic, and flat-card trees unless a tree step was chosen
  const freeRoadPatch = (o) => Object.assign({ mountainPass: true, freeRoad: true, oncoming: true, preceding: true }, stepOf(o, 'trees') === 'classic' ? stepPatch(o, 'trees', 'cards') : {});
  /* STARTER (12-28, Anya: what a new visitor sees first). The endless road at the Balanced steps, but with eye glare off (it can flash, and the notice says it is off) and a picture that shrinks to
     hold the frame rate. Written once as ordinary saved options, when somebody opens Drive for the first time by its button; the shipped defaults stay as they are. */
  const STARTER = { trees: 'cards', roadside: 'mesh', terrain: 'detailed', wet: 'simple', shadows: 'cars', fog: 'low', glare: 'off', resolution: 'standard' };
  function starterPatch(o) {
    const r = freeRoadPatch(o || {}); for (const g of GROUPS) Object.assign(r, stepPatch(Object.assign({}, o, r), g.id, STARTER[g.id]));
    return Object.assign(r, { dynamicResolution: true, seed: 13 });   // seed 13 (picked from pictures of eight): a lit suburban street with houses, people and traffic; on the dark rural seeds only the beam's patch shows
  }
  // the whole-look level: every group at that level's step. A group hidden in this scene does not count.
  function levelOf(o) {
    const at = {}; for (const g of GROUPS) if (!g.shown || g.shown(o)) at[g.id] = stepOf(o, g.id);
    const l = LEVELS.find((x) => Object.keys(at).every((k) => x[2][k] === at[k])); return l ? l[0] : 'custom';
  }

  // ---- the Look tab: one row of level buttons, one select per group. sync() runs on every redraw and touches the page only when the text changes.
  const E = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const k in attrs || {}) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
  function build(ui, levelRow, groupBox) {
    const apply = (patch) => { if (patch) RF.SpecUI.setDVMany(ui, patch); };
    const U = { levels: {}, groups: {}, sig: '' };
    for (const [id, label, , what] of LEVELS) {
      const b = E('button', { type: 'button', 'data-look': id, 'aria-pressed': 'false', title: label + ': ' + what }, label);
      b.addEventListener('click', () => apply(levelPatch(ui.dvOpts, id))); levelRow.append(b); U.levels[id] = b;
    }
    U.custom = E('span', { class: 'look-custom', 'data-look': 'custom', hidden: '' }, 'Custom'); levelRow.append(U.custom);
    for (const g of ROWS) {
      const s = E('select', { 'data-look-group': g.id, 'aria-label': g.label }, ...g.steps.map(([id, label]) => E('option', { value: id }, label)), E('option', { value: 'custom', disabled: '', hidden: '' }, 'Custom'));
      const what = E('small', {}); s.addEventListener('change', () => apply(stepPatch(ui.dvOpts, g.id, s.value)));
      const row = E('label', { class: 'look-row' }, E('span', {}, g.label), s, what); groupBox.append(row); U.groups[g.id] = { row, s, what };
    }
    ui.drivePresets = U; sync(ui); return U;
  }
  function sync(ui) {
    const U = ui.drivePresets, o = ui.dvOpts; if (!U || !o) return;
    const lv = levelOf(o), at = ROWS.map((g) => (g.shown && !g.shown(o) ? '-' : stepOf(o, g.id))), sig = lv + '|' + at.join();
    if (sig === U.sig) return; U.sig = sig;
    for (const id in U.levels) U.levels[id].setAttribute('aria-pressed', String(id === lv));
    U.custom.hidden = lv !== 'custom';
    ROWS.forEach((g, i) => {
      const { row, s, what } = U.groups[g.id], step = g.steps.find((x) => x[0] === at[i]);
      row.hidden = at[i] === '-'; if (row.hidden) return;
      s.value = at[i]; what.textContent = step ? step[3] + '.' + (g.note && at[i] !== g.steps[0][0] ? ' ' + g.note : '') : 'changed by hand in Advanced.';
    });
  }
  RF.DrivePresets = { GROUPS, ROWS, LEVELS, stepOf, stepPatch, levelOf, levelPatch, freeRoadPatch, starterPatch, STARTER, build, sync };
})(typeof window !== 'undefined' ? window : globalThis);
