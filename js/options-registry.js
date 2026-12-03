/* options-registry.js: the one declared list of the drive view's options.

   What it is: plain data (one entry per option) plus a few pure functions. It has no dependencies and touches no DOM, so it
   loads first in index.html, in the Node test loader (tests/load.js), and through require().

   What it replaces: the hand-written DV_DEF literal in spec-ui.js. DV_DEF is now RF.Options.defaults(), and a test
   (tests/options-registry.js) holds a frozen copy of the old literal and checks the two are identical.

   Adding an option: add one entry below (id, type, values, default, label, control, group, cost, owner, tests), plus
   `requires` / `ignoredWhen` / `conflicts` if it depends on another option. Then run
   `node docs/inventory/scripts/gen-options-docs.js` to refresh docs/inventory/OPTIONS.md and GROUPS.md.
   If you change a default, add a defaultHistory entry and bump DEFAULTS_VERSION (see "Changing a default" below).

   Entry fields
     id, kind        kind: profile (saved, in DV_DEF) | extra (saved, absent from DV_DEF until first written) |
                     derived (never stored; computed from other options) | session (not saved) | game (overlay, never saved)
     type, values    bool | enum | int | number | text | list. values: the allowed list for enums, {min, max, step} for numbers.
     default         the value in DV_DEF (undefined for extra, derived and game entries)
     label           the words on the control, for people and docs
     control, where  the existing selector (tracing only; nothing reads it at run time) and where it sits today:
                     toolbar | more | air-advanced | halo-advanced | sidebar | none
     query           a URL parameter that sets it (only ?halobins today; the app has no generic ?option=value)
     group           the proposed group (docs/inventory/GROUPS.md); today's UI does not use it
     cost            what changing it costs: free | per-frame-gpu | table-rebuild | scene-regenerate | recompile | renderer-swap |
                     cpu-still | worker
     owner           the files that implement it (seeded from tools: docs/inventory/scripts/options-scan.js; approximate)
     requires        what must hold for the option to do anything. ignoredWhen: situations where the stored value is ignored.
                     conflicts: situations where the control is disabled. Each is a need('name') from RULES below, which carries
                     the condition, the plain reason, how the UI shows it today (effect) and where the code enforces it (at).
     defaultHistory  the defaults this option has had, oldest first (see below)
     tests           the curated-gate tests that set it (names as in tests/gate.js; node: prefix = a Node test)

   Changing a default (the frozen-defaults fix, HAZARDS H2)
     setDV saves the whole options object, so every key is frozen into a saved profile at its first save. To let a changed
     default reach those profiles: add { since: N, value } to the entry's defaultHistory, set DEFAULTS_VERSION to N, and
     set `default` to the new value. On load, a profile saved before version N takes the new default for each key whose saved
     value equals the superseded default. A value that matches no earlier default is the user's choice and is kept. */
(function (root) {
  'use strict';
  const RF = root.RF || (root.RF = {});

  // Options removed from the build. A saved profile may still hold them; load drops the key so a stale value can never matter (Brief U:
  // glareSources = every source now glares; lampHalos = the lamp-halo sprite is gone, the lamp cone is the only street-lamp haze).
  const RETIRED_KEYS = ['glareSources', 'lampHalos', 'fitControls'];   // fitControls: removed 10-29 (the layout shell made it dead; its 4 px row gap is now the default)
  const DEFAULTS_VERSION = 4;   // the defaults generation this build writes into a saved profile (profile.defaultsVersion)

  // A profile saved before versioning holds every key that existed when it was saved, because setDV wrote the whole object.
  // These are the 18 keys of the first release (commit e323553); a profile that has them all is such a whole-object save.
  // A short profile (a hand-written or test seed) is not a snapshot of old defaults, so its values are always kept.
  const LEGACY_SIGNATURE = ['scene', 'wet', 'expMode', 'ev', 'glare', 'people', 'animals', 'signs', 'oncoming', 'preceding',
    'onDist', 'preDist', 'onKcd', 'RL', 'ambient', 'smooth', 'res', 'fov'];

  // ---- where the code enforces a rule (file, a snippet to search for, approximate line at main 251f801)
  const SPEC = 'js/spec-ui.js', ANIM = 'js/drive-anim.js', DRIVE = 'js/drive.js', THREE = 'js/drive-three.js', TOUGE = 'js/drive-touge.js';

  // ---- the shared rules. A condition is { opt, eq | ne | gt | in } on an option value, { ctx, eq } on the render context
  // (renderer: 'gpu' | 'cpu', preset: 'us' | 'ece'), or { any: [...] } / { all: [...] }. Missing eq/ne/gt/in means "truthy".
  // effect = what the UI does today when the rule is not met: hidden | disabled | tooltip | none (silent no-op).
  const RULES = {
    air: { cond: { any: [{ opt: 'visibility', ne: null }, { opt: 'weather', ne: 'legacy' }] }, why: 'needs air: a visibility or a weather type (not clear)', effect: 'hidden',   // WX: either sets the air
      at: { file: SPEC, fn: 'clearAir(o)', line: 1070 } },
    tableMode: { cond: { opt: 'scatterMode', eq: 'table' }, why: 'table mode only (air beam method = table)', effect: 'disabled',
      at: { file: SPEC, fn: "o.scatterMode !== 'table'", line: 1038 } },
    tableModeHidden: { cond: { opt: 'scatterMode', eq: 'table' }, why: 'table mode only (air beam method = table)', effect: 'hidden',
      at: { file: SPEC, fn: "o.scatterMode !== 'table'", line: 1047 } },
    tableModeTip: { cond: { opt: 'scatterMode', eq: 'table' }, why: 'multiplies the table lookup, which only exists in table mode', effect: 'none',
      at: { file: ANIM, fn: 'Air beam gain (table mode)', line: 2451 } },
    cacheOn: { cond: { opt: 'scatterCache', eq: 'on' }, why: 'needs the beam cache on', effect: 'disabled',
      at: { file: SPEC, fn: "o.scatterCache !== 'on'", line: 1049 } },
    cycle8: { cond: { opt: 'scatterCycle', eq: 8 }, why: 'shown with the beam cycle at 8', effect: 'hidden',
      at: { file: SPEC, fn: "k === 'scatterCycleFade'", line: 1050 } },
    trafficBeamsOn: { cond: { opt: 'trafficBeams', eq: true }, why: 'the halo is lit by traffic beams; with them off it is a silent no-op', effect: 'none',
      at: { file: DRIVE, fn: 'function haloN', line: 973 } },
    debugOn: { cond: { opt: 'debugTimings', eq: true }, why: 'the stage line is part of the Debug timings readout; without it no probe runs', effect: 'none',
      at: { file: ANIM, fn: 'o.gpuStages && o.debugTimings && V.three', line: 1997 } },
    gpuOn: { cond: { opt: 'gpuRenderer', eq: true }, why: 'times the GPU renderer\'s stages; the CPU renderer has none', effect: 'none',
      at: { file: ANIM, fn: 'o.gpuStages && o.debugTimings && V.three', line: 1997 } },
    haloOn: { cond: { opt: 'trafficHalo', gt: 0 }, why: 'there is no halo to modify while traffic halo is off', effect: 'none',
      at: { file: DRIVE, fn: 'function haloN', line: 973 } },
    passOnly: { cond: { opt: 'mountainPass', eq: true }, why: 'mountain pass only: the lights sit in the valley below the pass', effect: 'hidden',
      at: { file: SPEC, fn: "k === 'distantLights'", line: 1093 } },
    coneLow: { cond: { opt: 'lampConeRes', in: ['half', 'quarter', 'eighth'] }, why: 'the APSF glow draws in the low-res cone pass: set cone res to half, quarter or eighth', effect: 'hidden',
      at: { file: SPEC, fn: "k === 'apsfGlow'", line: 1092 } },
    coneOn: { cond: { any: [{ opt: 'lampCone', eq: 'on' }, { all: [{ opt: 'lampCone', ne: 'off' }, { opt: 'streetLamps', ne: 'off' }, { opt: 'visibility', ne: null }] }] }, why: 'the cone gain only scales the lamp cone (lampCone on, or auto with street lamps on and a visibility set)', effect: 'hidden',
      at: { file: SPEC, fn: 'RF.Drive.lampConeOn(o)', line: 1071 } },
    powerlinesOn: { cond: { opt: 'powerlines', eq: 'on' }, why: 'the wire reflectance only changes the power wires (powerlines on; the open-road wild chunk and the pass build them only then)', effect: 'hidden',
      at: { file: TOUGE, fn: "flags.powerlines === 'on'", line: 119 } },
    trafficBeamsLight: { cond: { opt: 'trafficBeams', eq: true }, why: 'road light from other cars only exists with traffic beams on', effect: 'none',
      at: { file: ANIM, fn: 'const lightRangeOf', line: 23 } },
    symmetricOncoming: { cond: { all: [{ opt: 'onMode', in: ['symmetric', 'high-dip'] }, { opt: 'oncoming', eq: true }] }, why: 'symmetric or high-then-dip oncoming traffic only', effect: 'tooltip',
      at: { file: ANIM, fn: 'Symmetric and high-then-dip traffic', line: 2263 } },
    shuffleLibrary: { cond: { opt: 'trafficShuffle', eq: 'library' }, why: 'only read when traffic beams come from the library', effect: 'none',
      at: { file: ANIM, fn: "o.trafficShuffle !== 'library'", line: 2268 } },
    manualMode: { cond: { opt: 'onMode', eq: 'manual' }, why: 'manual oncoming mode only', effect: 'none',
      at: { file: SPEC, fn: 'Manual mode only', line: 601 } },
    wetOn: { cond: { opt: 'wetness', gt: 0, legacy: 'wet' }, why: 'needs a damp or wet road', effect: 'disabled',
      at: { file: SPEC, fn: 'wetnessOf(o) > 0', line: 1061 } },
    wetVeilOn: { cond: { opt: 'wetVeil', eq: true }, why: 'needs wet-road reflections in the glare veil on', effect: 'disabled',
      at: { file: SPEC, fn: "wetVeilStreak: 'wet glare follows streak'", line: 1162 } },
    wetSheenOn: { cond: { opt: 'wetSheen', eq: true }, why: 'needs wet sheen on', effect: 'disabled',
      at: { file: SPEC, fn: 'o.wetSheen)', line: 1061 } },
    gpu: { cond: { ctx: 'renderer', eq: 'gpu' }, why: 'GPU drive view only; the CPU renderer ignores it', effect: 'tooltip',
      at: { file: SPEC, fn: 'GPU drive view only', line: 949 } },
    cpuRenderer: { cond: { ctx: 'renderer', eq: 'cpu' }, why: 'the worker threads render the CPU view; the GPU view ignores them', effect: 'none',
      at: { file: ANIM, fn: 'const want = !V.three', line: 1983 } },
    tilesOn: { cond: { opt: 'tiles', eq: true }, why: 'needs route tiles on (the pass does not allow it)', effect: 'disabled',
      at: { file: ANIM, fn: '"tile-cache"]\').disabled = !o.tiles', line: 2797 } },
    tiles: { cond: { opt: 'tiles', eq: true }, why: 'needs route tiles on (the prototype endless-road, drift and cabin options are silent no-ops without tiles)', effect: 'none',
      at: { file: ANIM, fn: 'if (o.tiles) src.tiles', line: 59 } },
    tilesOrPass: { cond: { any: [{ opt: 'tiles', eq: true }, { opt: 'mountainPass', eq: true }] }, why: 'needs route tiles or the mountain pass', effect: 'disabled',
      at: { file: ANIM, fn: '"street-lamps"]\').disabled', line: 2798 } },
    lampsPresent: { cond: { all: [{ opt: 'streetLamps', ne: 'off' }, { any: [{ opt: 'tiles', eq: true }, { opt: 'mountainPass', eq: true }] }] }, why: 'needs street lamps in the scene (tiles or pass, lamps not off)', effect: 'none',
      at: { file: ANIM, fn: 'lamps: o.streetLamps', line: 59 } },
    lampDistUsed: { cond: { opt: 'streetLamps', ne: 'off' }, why: 'the table sizes the street lamps\' glare, the lamp cone and the road lamp light, so it matters only with street lamps on', effect: 'none',
      at: { file: THREE, fn: 'lampRoadOn.value', line: 367 } },
    usRoad: { cond: { ctx: 'preset', eq: 'us' }, why: 'US road preset only (the centre line differs)', effect: 'disabled',
      at: { file: ANIM, fn: 'cl.disabled = !I.us', line: 2805 } },
    seedUsed: { cond: { any: [{ all: [{ opt: 'wild', eq: true }, { opt: 'scene', eq: 'road' }] }, { opt: 'oncoming', eq: true }, { opt: 'preceding', eq: true }, { opt: 'tiles', eq: true },
      { all: [{ opt: 'leafyFoliage', eq: true }, { opt: 'scene', in: ['road', 'forest'] }] }] }, why: 'random scenery, traffic, tiles or leafy foliage must be present', effect: 'disabled',
      at: { file: ANIM, fn: '"seed"]\').disabled', line: 2803 } },
    densityUsed: { cond: { any: [{ all: [{ opt: 'wild', eq: true }, { opt: 'scene', eq: 'road' }] }, { all: [{ opt: 'leafyFoliage', eq: true }, { opt: 'scene', in: ['road', 'forest'] }] }] }, why: 'random road scenery or leafy foliage must be present', effect: 'disabled',
      at: { file: ANIM, fn: '"density"]\').disabled', line: 2804 } },
    peoplePresent: { cond: { opt: 'people', eq: true }, why: 'clothing only applies to pedestrians', effect: 'none',
      at: { file: 'js/drive-scenes.js', fn: 'ctx.reflectiveClothing', line: 102 } },
    dynResOn: { cond: { opt: 'dynamicResolution', eq: true }, why: 'used only while dynamic resolution is on', effect: 'none',
      at: { file: ANIM, fn: 'if (!o.dynamicResolution', line: 1498 } },
    trafficLogicOn: { cond: { opt: 'trafficLogic', eq: true }, why: 'the gap guard is part of the original traffic; traffic logic has its own spacing', effect: 'disabled',
      at: { file: ANIM, fn: '"gap"]\').disabled', line: 2796 } },
    mtBlockers: { cond: { any: [{ opt: 'mountainPass', eq: true }, { opt: 'trafficBeams', eq: true }, { opt: 'trafficShuffle', eq: 'library' }, { opt: 'surfaceSheen', eq: true },
      { opt: 'lampPitch', eq: true }, { opt: 'afs', eq: true }, { opt: 'corneringLamps', eq: true }] }, why: 'these options force a single thread (no error shown)', effect: 'none',
      at: { file: ANIM, fn: 'const want = !V.three', line: 1983 } },
    mountainPassScene: { cond: { opt: 'mountainPass', eq: true }, why: 'the pass overrides scene to road and wild to off', effect: 'none',
      at: { file: ANIM, fn: 'opts.mountainPass', line: 33 } },
    mountainPassAir: { cond: { opt: 'mountainPass', eq: true }, why: 'the pass air beam table still uses the flat basis (HAZARDS H4); the traffic halo now renders on the pass (TOUGE-ELEV B, per-car tilt)', effect: 'none',
      at: { file: THREE, fn: '!p.airHold', line: 307 } },
    polarAuto: { cond: { opt: 'haloPolar', eq: 'auto' }, why: 'only read when the lamp-centred table is on auto', effect: 'none',
      at: { file: 'js/drive-three-halo.js', fn: "pmode === 'auto'", line: 605 } },   // step5-preview (LW): was 335, the window block above moved it; P3-M2/glm5.2: the second-moment march block moved it from 478 to 605
    crossingRefineOn: { cond: { opt: 'haloCrossingRefine', gt: 0 }, why: 'the crossing-bin refinement replaces the lamp-window schedule in the same bin', effect: 'none',
      at: { file: 'js/drive-three-halo.js', fn: 'const refineN = [8, 16, 32, 64, 128, 256, 512, 2048].includes', line: 737 } },
    farStaggerOn: { cond: { opt: 'haloFarStagger', in: ['2', '3', '4', '6', '8', 't50', 't100', 't200'] }, why: 'only read when far-lamp stagger is on', effect: 'none',
      at: { file: 'js/drive-three-halo.js', fn: 'const farK = halo.moment !== 3', line: 818 } },
    momentM2: { cond: { opt: 'haloMoment', eq: 'moment2' }, why: 'the second-moment table runs its own march with no far-lamp history, so far-lamp stagger stays off', effect: 'none',
      at: { file: 'js/drive-three-halo.js', fn: 'const farK = halo.moment !== 3', line: 818 } },
    taaOn: { cond: { opt: 'haloTaa', in: ['2', '3', '4'] }, why: 'only read when halo TAA is on', effect: 'none',
      at: { file: 'js/drive-three-halo.js', fn: "const taaN = look.haloMoment !== 'moment2'", line: 854 } },
    taaOnPolar: { cond: { opt: 'haloTaa', in: ['2', '3', '4'] }, why: 'the polar tables are single-frame: against the jittered TAA table they flicker (Anya 11-29), so polar stays off while TAA is on', effect: 'none',
      at: { file: 'js/drive-three-halo.js', fn: 'const pmode = taaPolarOff', line: 824 } },
    fineOnPolar: { cond: { opt: 'haloFarFine', in: ['1', '2'] }, why: 'the polar band variant assumes the one-size screen table, so polar stays off while far bins fine is on', effect: 'none',
      at: { file: 'js/drive-three-halo.js', fn: 'const taaPolarOff = ', line: 888 } },
    taaOnFar: { cond: { opt: 'haloTaa', in: ['2', '3', '4'] }, why: 'TAA jitters the table every frame, so a far table kept from an older frame would not line up: far-lamp stagger stays off while TAA is on', effect: 'none',
      at: { file: 'js/drive-three-halo.js', fn: 'const farK = halo.moment !== 3 && !taaN', line: 885 } },
    cullFast: { cond: { opt: 'scatterCull', eq: 'fast' }, why: 'only read when oncoming in-scatter culling is fast (exact never uses a threshold)', effect: 'none',
      at: { file: 'js/drive-three-halo.js', fn: "cullMode === 'fast'", line: 781 } },
    passHalo: { cond: { opt: 'mountainPass', eq: true }, why: 'mountain pass only: the occluder is the pass ribbon; on the flat road the option does nothing', effect: 'none',
      at: { file: THREE, fn: "p.look.crestOcclusion === 'on'", line: 378 } },
    mountainPassPeople: { cond: { opt: 'mountainPass', eq: true }, why: 'the pass builds no people', effect: 'none',
      at: { file: 'js/drive-scenes.js', fn: 'FEATURE_PRESETS', line: 172 } },
    cityScene: { cond: { opt: 'scene', eq: 'city' }, why: 'leafy foliage is ignored in the city', effect: 'none',
      at: { file: ANIM, fn: "name === 'road' || name === 'forest'", line: 35 } },
    endlessRoad: { cond: { opt: 'endlessRoad', eq: true }, why: 'needs the endless biome road on (tunnels and crossings are seeded into endless tiles)', effect: 'none',
      at: { file: ANIM, fn: 'o.endlessRoad ? endlessTile', line: 3205 } },   // le-chonk 11-09: re-pointed for the combined tree
    cabinView: { cond: { opt: 'cabinView', eq: true }, why: 'needs the in-cabin view on (the dashboard style and drift cabin ride on its overlay)', effect: 'none',
      at: { file: ANIM, fn: 'drawCabin(V, o.cabinView', line: 1914 } },
    roadSurfacesOn: { cond: { opt: 'roadSurfaces', eq: true }, why: 'needs road surfaces on (the per-surface smoothness physics gate)', effect: 'disabled',
      at: { file: SPEC, fn: 'b.disabled = !o.roadSurfaces', line: 1072 } },
    wetBounceOn: { cond: { opt: 'wetBounce', eq: true }, why: 'needs the wet-road bounce on (the mirror only exists then)', effect: 'disabled',
      at: { file: SPEC, fn: 'b.disabled = !(RF.Drive.wetnessOf(o) > 0)', line: 1072 } },
    cabinMiata: { cond: { opt: 'cabinStyle', eq: 'miata' }, why: 'only the miata photo cabin has backlit gauges', effect: 'disabled',
      at: { file: ANIM, fn: "s2.disabled = !o.cabinView || o.cabinStyle !== 'miata'", line: 2715 } },
    glareModelOn: { cond: { any: [{ opt: 'glareModel', eq: 'perceptual' }, { opt: 'glareModel', eq: 'cie146' }, { opt: 'glareModel', eq: 'custom' }] }, why: 'a glare model knob: only read with a glare model on (glare model is not "current")', effect: 'disabled',
      at: { file: ANIM, fn: 'el.disabled = !gmOn', line: 2956 } },
  };
  // need('air', { effect: 'tooltip' }) returns a copy of a rule, optionally with the UI effect overridden.
  // Throws a named error if `name` is not in RULES: a typo'd need('tiles') once made every option using it a
  // cond-less object, so unmet() -> holds(undefined) threw a misleading TypeError far from the cause (rule 15).
  const need = (name, over) => { if (!(name in RULES)) throw new Error('need(): unknown rule "' + name + '" (not in RULES; add it or fix the name)'); return Object.assign({ rule: name }, RULES[name], over || {}); };

  // ---- the proposed groups (docs/inventory/GROUPS.md explains them)
  const GROUPS = {
    view: 'Camera and playback',
    road: 'Road and route',
    surface: 'Road surface',
    air: 'Fog and air beam',
    halo: 'Traffic halo',
    'street-lamps': 'Street lamps',
    traffic: 'Traffic',
    scenery: 'Scenery and objects',
    'own-lamp': 'Our lamp',
    exposure: 'Exposure and eye',
    performance: 'Speed and quality',
    diagnostics: 'Panels and layout',
    internal: 'Internal (no control)',
  };

  // ---- glare model (hdr-spike port, 11-27, Anya): a perceptual eye-glare model on top of the glare level. One table, one entry per knob.
  // Every knob is an 'extra' option (absent from DV_DEF until written; the table's def is the value used until then), so a profile that
  // never touched the model is unchanged. glareModel 'current' (or unset) = the drive as before, byte for byte. Selecting perceptual or
  // cie146 writes that bundle into the knobs; moving a knob by hand makes the model 'custom'. Values marked TUNING are Anya's, by eye.
  // Units: angles in degrees; gains as in the spike (experiments/hdr-headlamp on the hdr-spike branch): luminance cd/m² per lux at the eye.
  const GLARE_PARAMS = [
    { id: 'gmVeil', type: 'enum', values: ['off', 'physical', 'perceptual'], def: 'off', label: 'veil drawn as', title: 'How the veil is drawn. physical = added as light (the drive today, a glowing disc); perceptual = cap·v/(1+v), haze that never reaches white; off = not drawn. Exposure (adapt) uses the veil either way.' },
    { id: 'gmVeilLaw', type: 'enum', values: ['stiles-holladay', 'cie146'], def: 'stiles-holladay', label: 'veil formula', title: 'Stiles–Holladay 10·E/θ², or the CIE 146:2002 general disability-glare equation (age and eye pigment, valid 0.1° to 100°). With a model on, adapt exposure uses the same formula.' },
    { id: 'gmAge', type: 'number', min: 15, max: 85, step: 1, def: 35, unit: ' yr', label: 'observer age', title: 'CIE 146 only: the age factor 1 + (age/62.5)⁴ on the 5/θ² and p/θ terms.' },
    { id: 'gmPigment', type: 'number', min: 0, max: 1, step: 0.5, def: 0.5, unit: '', label: 'eye pigment p', title: 'CIE 146 only: 0 very dark eyes, 0.5 brown, 1 light blue-green. Matters at wide angles.' },
    { id: 'gmVeilStr', type: 'number', min: 0, max: 2, step: 0.05, def: 1, unit: '×', label: 'veil strength', title: 'Multiplies the drawn veil only (not exposure).' },
    { id: 'gmVeilCap', type: 'number', min: 0.05, max: 1, step: 0.01, def: 0.4, unit: '', label: 'perceptual cap', title: 'perceptual veil: the display value it can approach and never reach.' },
    { id: 'gmVeilFloor', type: 'number', min: 0.05, max: 2, step: 0.05, def: 0.3, unit: '°', label: 'veil angle floor', title: 'Angles below this count as this (keeps the 1/θ terms finite). The drive today uses 1°.' },
    { id: 'gmTail', type: 'bool', def: false, label: 'scatter tail', title: 'Moffat scatter tail around each lamp: E·(1 + (θ/α)²)^-β, energy-normalised. Tail only: the rendered lamp pixels stay the core.' },
    { id: 'gmTailAlpha', type: 'number', min: 0.005, max: 0.5, step: 0.005, log: true, def: 0.15, unit: '°', label: 'tail α (width)', title: 'Moffat width. TUNING (Anya, phone sessions: 0.1 to 0.15).' },
    { id: 'gmTailBeta', type: 'number', min: 1.05, max: 4, step: 0.05, def: 1.5, unit: '', label: 'tail β', title: 'Moffat falloff: lower = longer tail, more veiling. TUNING (Anya: 1.6 barely interferes, 1.5 right, 1.4 strong).' },
    { id: 'gmTailGain', type: 'number', min: 0, max: 2, step: 0.01, def: 1, unit: '×', label: 'tail gain', title: 'Multiplies the scatter tail only (1 = energy-normalised: the tail holds the share of the lamp\'s light the Moffat puts outside one pixel). TUNING.' },
    { id: 'gmSdrBoost', type: 'number', min: 1, max: 4, step: 0.05, def: 1, unit: '×', label: 'SDR glare boost', title: 'Multiplies the tail and the drawn veil on a standard (non-HDR) display, where the lamp cannot look brighter than white.' },
    { id: 'gmSpike', type: 'bool', def: false, label: 'starburst', title: 'Fixed-size spokes around each lamp (from the eye, not the lamp): brightness ∝ E, length never grows. No flicker.' },
    { id: 'gmSpikeCount', type: 'number', min: 4, max: 240, step: 1, def: 74, unit: '', label: 'spokes', title: 'Number of spokes in the pattern.' },
    { id: 'gmSpikeLen', type: 'number', min: 0.3, max: 8, step: 0.05, def: 4.25, unit: '°', label: 'spoke length', title: 'Hard limit on spoke length, in degrees. TUNING (Anya).' },
    { id: 'gmSpikeLenJit', type: 'number', min: 0, max: 1, step: 0.01, def: 0.74, unit: '', label: 'length jitter', title: 'How much shorter a random spoke can be.' },
    { id: 'gmSpikeWidth', type: 'number', min: 0.1, max: 10, step: 0.01, def: 4.47, unit: '°φ', label: 'spoke width', title: 'Angular width of a spoke around the lamp.' },
    { id: 'gmSpikeGain', type: 'number', min: 0.05, max: 500, step: 0.05, log: true, def: 106.4, unit: '', label: 'spoke gain', title: 'Spoke luminance per lux at the eye (cd/m² per lx). TUNING (Anya).' },
    { id: 'gmSpikeTaper', type: 'number', min: 0.5, max: 8, step: 0.1, def: 3.4, unit: '', label: 'spoke taper', title: 'Falloff along a spoke: (1 − θ/length)^taper.' },
    { id: 'gmSpikeBase', type: 'number', min: 0, max: 1, step: 0.01, def: 0.18, unit: '', label: 'even corona', title: 'A spoke-free ring under the spokes, as a share of a spoke.' },
    { id: 'gmSpikeSeed', type: 'number', min: 1, max: 500, step: 1, def: 7, unit: '', label: 'pattern seed', title: 'Which random spoke pattern.' },
    { id: 'gmSpikeRot', type: 'number', min: 0, max: 360, step: 1, def: 0, unit: '°', label: 'pattern rotation', title: 'Rotates the spoke pattern.' },
    { id: 'gmBloom', type: 'bool', def: false, label: 'bloom with the model', title: 'Keep the drive\'s bloom (the blurred bright-pixel halo) with a model on. Off by default: bloom double-counts the scatter the tail models. The glare level still sets its strength.' },
    { id: 'gmAdaptDown', type: 'number', min: 0.05, max: 5, step: 0.05, def: 0.4, unit: ' s', label: 'adapt to glare', title: 'Adapt exposure: time constant when glare arrives (k falls). The drive today: 0.4 s.' },
    { id: 'gmAdaptUp', type: 'number', min: 0.5, max: 60, step: 0.5, def: 3, unit: ' s', label: 'glare recovery', title: 'Adapt exposure: time constant when glare leaves (k rises). The drive today: 3 s.' },
    { id: 'hdrOut', type: 'bool', def: false, label: 'HDR output', title: 'Show the drive on an HDR screen: lamps can be brighter than paper white instead of growing a bigger blob. Needs WebGPU and an HDR display (iPhone Safari 26+); the WebGL frame is handed to a WebGPU canvas each frame. Only with a glare model on.' },
    { id: 'hdrPeak', type: 'number', min: 1, max: 16, step: 0.25, def: 16, unit: '×', label: 'HDR peak', title: 'The brightest value sent to the screen, as a multiple of paper white. The screen clips at its own headroom (about 2-8x on a phone, less in bright surroundings). TUNING (Anya: 16).' },
    { id: 'hdrKnee', type: 'number', min: 0.25, max: 4, step: 0.05, def: 0.55, unit: '', label: 'HDR shoulder knee', title: 'Below the knee the picture is exactly the SDR tone curve; above it the curve rolls on toward the peak, slope-matched. TUNING (Anya: 0.55).' },
    { id: 'hdrTransport', type: 'enum', values: ['readback', 'copy'], def: 'readback', label: 'HDR hand-off', title: 'How the WebGL frame reaches the WebGPU canvas. readback (default): RGBM through a pixel-pack buffer, one frame late, about 1.3 ms of CPU a frame on the iPhone. copy: two canvas copies, byte-exact but each blocks the CPU about 4.2 ms on Safari 27 (probe D, 11-27).' },
  ];
  // Presets: the knobs each one writes. perceptual = Anya's "Anya Moffat" spike preset (phone sessions 1-3); cie146 = the spike's "CIE 146 veil".
  const GLARE_MODELS = {
    perceptual: { gmVeil: 'off', gmVeilLaw: 'stiles-holladay', gmTail: true, gmTailAlpha: 0.15, gmTailBeta: 1.5, gmSpike: true, gmSpikeCount: 74, gmSpikeLen: 4.25, gmSpikeLenJit: 0.74, gmSpikeWidth: 4.47, gmSpikeGain: 106.4, gmSpikeTaper: 3.4, gmSpikeBase: 0.18, gmBloom: false },
    cie146: { gmVeil: 'physical', gmVeilLaw: 'cie146', gmVeilStr: 1, gmVeilFloor: 0.1, gmTail: true, gmTailAlpha: 0.05, gmTailBeta: 3, gmSpike: true, gmSpikeCount: 60, gmSpikeLen: 2, gmSpikeLenJit: 0.5, gmSpikeWidth: 0.8, gmSpikeGain: 40, gmSpikeTaper: 2.5, gmSpikeBase: 0.05, gmBloom: false },
  };
  // Bool knobs default to false (an unset bool reads as off everywhere: the controls audit, the sync and the model agree); the presets write them on.
  // the knob values a model reads: the stored value, else the table default
  const glareParamsOf = (o) => { const out = {}; for (const p of GLARE_PARAMS) out[p.id] = o && o[p.id] !== undefined ? o[p.id] : p.def; return out; };
  const glareModelOf = (o) => { const m = o && o.glareModel; return m === 'perceptual' || m === 'cie146' || m === 'custom' ? m : 'current'; };
  const glareEntry = (p) => ({
    id: p.id, kind: 'extra', type: p.type, values: p.type === 'number' ? { min: p.min, max: p.max, step: p.step } : p.type === 'enum' ? p.values : null,
    default: undefined, label: p.label,
    control: '[data-anim="' + p.id + '"]', where: 'more', query: null,
    group: 'exposure', cost: 'per-frame-gpu',
    owner: ['js/drive-anim.js', 'js/drive.js'],
    requires: [need('glareModelOn')],
    tests: ['node:glare-model'],
    note: 'glare model knob (table GLARE_PARAMS; default ' + JSON.stringify(p.def) + ' until written). ' + p.title,
  });

  // ---- the options, in the order of the old DV_DEF literal (so a saved profile keeps the same key order)
  const OPTIONS = [
    // ---- profile options (in DV_DEF)
    {
      id: 'trafficShuffle', kind: 'profile', type: 'enum', values: ['off', 'library'],
      default: 'off', label: 'traffic beams source',
      control: '[data-anim="traffic-shuffle"]', where: 'more', query: null,
      group: 'traffic', cost: 'table-rebuild',
      owner: ['js/drive-anim.js'],
      requires: [need('symmetricOncoming')],
      tests: ['BA5-gpu-atlas', 'BT-traffic-beams', 'node:traffic-beams'],
      note: 'Falls back to the built-in beam when the pool is empty or longer than 16 on the GPU. In high-then-dip the pool is each car\'s low beam, and the atlas also holds the built-in low and high, so a pool over 14 falls back to the built-in low there.',
    },
    {
      id: 'trafficOutIds', kind: 'profile', type: 'list', values: null,
      default: [], label: 'beams left out of traffic',
      control: '[data-anim="traffic-beam-list"]', where: 'more', query: null,
      group: 'traffic', cost: 'table-rebuild',
      owner: ['js/drive-anim.js'],
      requires: [need('shuffleLibrary')],
      tests: ['node:traffic-beams'],
      note: 'List of saved-beam ids. The default [] is shared: defaults() returns a fresh copy.',
    },
    {
      id: 'playing', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'drive / pause',
      control: '[data-anim="play"]', where: 'toolbar', query: null,
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js'],
      tests: ['CD-controls-dedupe'],
      note: 'Mirrors S(ui).playing; read once when the animation state is created. A minigame pauses on entry and restores on exit.',
    },
    {
      id: 'driveScrub', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'time scrubber',
      control: '[data-dv="driveScrub"]', where: 'toolbar', query: null,
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js'],
      tests: ['node:le-chonk-scrub-veil'],
      note: 'le-chonk (backlog 6-L): a trailing-60 s time slider in the drive bar. Dragging pauses and re-poses t (dist unchanged); traffic re-seeds deterministically from (dist, t), so the same place + time replays the same cars (measured 10-30). Off = no slider shown, byte for byte as before.',
    },
    {
      id: 'wetVeil', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'wet-road reflections in the glare veil',
      control: '[data-dv="wetVeil"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/drive-anim.js'],
      requires: [need('wetOn'), need('wetSheenOn')],
      tests: ['node:le-chonk-scrub-veil'],
      note: 'le-chonk (backlog 4-N): glareSources also emits each lamp mirrored in the road plane (z -> -z), weighted by wetness x Fresnel-at-grazing, so the veil gains the wet-streak glow below the horizon. The road shading already has the sheen (reflectionSources); this is the veil side. Off = direct sources only, as before.',
    },
    {
      id: 'scene', kind: 'profile', type: 'enum', values: ['road', 'forest', 'city', 'targets'],
      default: 'road', label: 'scene',
      control: '[data-dv="scene"]', where: 'toolbar', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/spec-ui.js'],
      ignoredWhen: [need('mountainPassScene')],
      tests: ['CD-controls-dedupe', 'OV-scene-details', 'SB1-studs-everywhere'],
      note: '\'targets\' is a hidden scene. The select also offers \'__pass\', a UI-only value that sets mountainPass instead.',
    },
    {
      id: 'wet', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'wet (legacy mirror of wetness)',
      control: 'none', where: 'none', query: null,
      group: 'surface', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      tests: ['CD-controls-dedupe', 'FG-fog', 'WT-wetness'],
      note: 'Legacy boolean kept for older readers; wetness wins when defined (RF.Drive.wetnessOf). drive-anim.js reads it raw for texture amplitude.',
    },
    {
      id: 'visibility', kind: 'profile', type: 'enum', values: [null, 3000, 1000, 200, 60],
      default: null, label: 'air visibility',
      control: '[data-dv="visibility"]', where: 'more', query: null,
      group: 'air', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive.js'],
      tests: [
        'FG-fog', 'SC-beam-scatter', 'SD-scatter-table', 'SE-table-pacing', 'SF-silhouette-fade', 'node:fog', 'node:scatter', 'node:scatter-fade-gain', 'node:scatter-table', 'node:scatter-table-pace',
      ],
      note: 'null = clear. 3000 haze, 1000 mist, 200 fog, 60 dense. Everything in the air and halo families needs it.',
    },
    {
      id: 'scatter', kind: 'profile', type: 'enum', values: [0, 4, 8, 16, 32, 64],
      default: 0, label: 'air beam steps',
      control: '[data-dv="scatter"]', where: 'air-advanced', query: null,
      group: 'air', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive.js', 'js/drive-three.js'],
      requires: [need('air')],
      ignoredWhen: [need('mountainPassAir')],
      tests: ['SC-beam-scatter', 'SF-silhouette-fade', 'SF1-car-silhouette'],
      note: 'Direct mode 0/4/8/16, table mode 0/16/32/64.',
    },
    {
      id: 'trafficHalo', kind: 'profile', type: 'enum', values: [0, 4, 8, 16],
      default: 0, label: 'oncoming headlamp scatter',
      control: '[data-dv="trafficHalo"]', where: 'more', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/spec-ui.js', 'js/drive-anim.js'],
      requires: [need('air'), need('trafficBeamsOn')],
      tests: ['node:barbicane-trafficHalo'],
      note: 'The on/off of the oncoming headlamp scatter (was the traffic halo lamp count). The button writes 16 (on) or 0; an old 4 or 8 still reads as on and caps the lamps (RF.Drive.haloN). The count is haloCars. haloN() is 0 unless trafficBeams, air and trafficHalo > 0 (silent no-op otherwise). GPU and CPU.',
    },
    {
      id: 'haloCars', kind: 'profile', type: 'enum', values: [1, 2, 4, 8],
      default: 4, label: 'oncoming scatter cars',
      control: '[data-dv="haloCars"]', where: 'more', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/spec-ui.js', 'js/drive-anim.js'],
      requires: [need('air'), need('haloOn')],
      tests: ['node:halo-levels'],
      note: 'OHC (10-29): how many of the nearest oncoming cars scatter (2 lamps each); RF.Drive.haloN caps the total at 16 lamps, so 8 cars is the most. Absent (old looks) = no car cap. Pinned to 8 in tests/pinned-defaults.js (the old 16-lamp behaviour).',
    },
    {
      id: 'haloRange', kind: 'profile', type: 'enum', values: [0, 120, 160, 250, 400],
      default: 250, label: 'oncoming scatter range (m)',
      control: '[data-dv="haloRange"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/drive-three-halo.js', 'js/drive-three-shaders.js', 'js/spec-ui.js', 'js/drive-anim.js'],
      requires: [need('air'), need('haloOn')],
      tests: ['node:halo-levels'],
      note: 'OHR (10-29): the far limit of the oncoming headlamp scatter (CPU trafficHalo, the GPU table edges and its lookup clamp haloSMax), split from scatterRange, which is now our own air beam only. 0 = follow scatterRange (the old shared range; pinned to 0 in tests). Clamped to 50..400 (RF.Drive.haloRangeOf).',
    },
    {
      id: 'lampCone', kind: 'profile', type: 'enum', values: ['auto', 'off', 'on'],
      default: 'auto', label: 'lamp cone (mist)',
      defaultHistory: [
        { since: 0, value: 'off', date: '2026-10-22', commit: '303d9be' },
        { since: 2, value: 'auto', date: '2026-10-27', commit: '00e6c83' },   // Brief U; 00e6c83 = the commit this change sits on (a commit cannot name itself)
      ],
      control: '[data-dv="lampCone"]', where: 'more', query: null,
      group: 'street-lamps', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js', 'js/drive-three-lampcone.js', 'js/drive-three.js'],
      requires: [need('gpu'), need('lampsPresent'), need('air')],
      tests: ['node:barbicane-lampCone'],
      note: "GPU only; the CPU renderer ignores it. 'auto' (default, Brief U) = on whenever street lamps are on and visibility is set (RF.Drive.lampConeOn); 'off' and 'on' are the user's explicit choice. The cone is the only way street lamps light the haze (the lamp-halo sprite is gone). Clear air draws no cone. Single scattering off each street lamp, g 0.6 (assumption); no scene occlusion.",
    },
    {
      id: 'lampConeGain', kind: 'profile', type: 'enum', values: [0.25, 0.5, 1, 1.5, 2],
      default: 0.5, label: 'cone gain',
      defaultHistory: [
        { since: 0, value: 1, date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 0.5, date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="lampConeGain"]', where: 'more', query: null,
      group: 'street-lamps', cost: 'free',
      owner: ['js/spec-ui.js', 'js/drive-three-lampcone.js'],
      requires: [need('coneOn')],
      tests: ['LCM1-lamp-cone'],
      note: 'Brightness only: multiplies the cone scattered radiance (ground and object pass). Extinction and density are unchanged, so the haze stays the same thickness.',
    },
    {
      id: 'lampClass', kind: 'profile', type: 'enum', values: ['II', 'III', 'IV', 'V'],
      default: 'III', label: 'lamp class',
      control: '[data-dv="lampClass"]', where: 'more', query: null,
      group: 'street-lamps', cost: 'free',
      owner: ['js/drive-anim.js'],
      requires: [need('lampDistUsed')],
      tests: ['node:barbicane-lampClass'],
      note: 'Sizes the street lamps\' glare (D.glareSources via lampEyeCd), the lamp cone and the road lamp light.',
    },
    {
      id: 'lampRoad', kind: 'profile', type: 'enum', values: ['off', 'table'],
      default: 'off', label: 'road lamp light',
      control: '[data-dv="lampRoad"]', where: 'more', query: null,
      group: 'street-lamps', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js'],
      requires: [need('lampsPresent')],
      tests: ['node:barbicane-lampRoad'],
      note: 'Uniform plus a 480-float table upload when on. CPU and GPU.',
    },
    {
      id: 'haloBins', kind: 'profile', type: 'enum', values: [4, 6, 8, 12, 16, 24, 32],
      default: 12, label: 'halo bins',
      defaultHistory: [
        { since: 0, value: 24, date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 12, date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="haloBins"]', where: 'halo-advanced', query: 'halobins',
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js'],
      requires: [need('air'), need('haloOn')],
      tests: ['node:barbicane-haloBins'],
      note: '?halobins=N seeds a module value that this stored key overrides at the first halo build.',
    },
    {
      id: 'haloDiv', kind: 'profile', type: 'enum', values: [0, 4, 2.8, 2, 1.8, 1.4],
      default: 2.8, label: 'halo table divisor',
      defaultHistory: [
        { since: 0, value: 0, date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 2.8, date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="haloDiv"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'table-rebuild',
      owner: ['js/spec-ui.js'],
      requires: [need('air'), need('haloOn')],
      tests: ['node:barbicane-haloDiv'],
      note: '0 = auto.',
    },
    {
      id: 'haloPolar', kind: 'profile', type: 'enum', values: ['auto', 'off', 'merged', 'perlamp'],
      default: 'off', label: 'halo polar',
      defaultHistory: [
        { since: 0, value: 'off', date: '2026-10-22', commit: '303d9be' },
        { since: 3, value: 'auto', date: '2026-10-26', commit: '0ccd43f' },   // SP; 0ccd43f = the commit this change sits on (a commit cannot name itself)
        { since: 4, value: 'off', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="haloPolar"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js'],
      requires: [need('air'), need('haloOn')],
      ignoredWhen: [need('taaOnPolar'), need('fineOnPolar')],
      tests: ['node:scatter-cull', 'SP-polar-auto'],
      note: "auto (default since SP): the merged table while the nearest oncoming lamp is more than 12 m from the eye, faded out between 12 and 8 m (share = smoothstep(8, 12, d)), none inside 8 m; the table covers only an angle band about the beam's top edge, at the size set by haloPolarBand, and the screen volume carries every other angle. off / merged / perlamp are unchanged (whole circle, 512 x 64).",
    },
    {
      id: 'haloPolarBand', kind: 'profile', type: 'enum', values: ['64x16', '64x64', '128x32', '128x64', '256x48', '256x64', '512x16', '512x64'],
      default: '128x32', label: 'auto polar table size',
      control: '[data-dv="haloPolarBand"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'table-rebuild',
      owner: ['js/spec-ui.js', 'js/drive-anim.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn'), need('polarAuto')],
      tests: ['SP-polar-auto'],
      note: 'Angles x radii of the lamp-centred table in haloPolar auto (the band, not the whole circle). 512x64 is the size of the whole-circle tables; the smaller sizes are the proposal. The owner picks by eye. Changing it rebuilds the polar targets.',
    },
    {
      id: 'haloPolarLamps', kind: 'profile', type: 'enum', values: [1, 2],
      default: 2, label: 'halo polar lamps',
      control: '[data-dv="haloPolarLamps"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js'],
      requires: [need('air'), need('haloOn')],
      tests: ['node:barbicane-haloPolarLamps'],
    },
    {
      id: 'haloGain', kind: 'profile', type: 'enum', values: [0.25, 0.5, 1, 2, 4],
      default: 0.25, label: 'halo gain',
      defaultHistory: [
        { since: 0, value: 1, date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 0.25, date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="haloGain"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'free',
      owner: ['js/spec-ui.js'],
      requires: [need('air'), need('haloOn')],
      tests: ['node:barbicane-haloGain'],
    },
    {
      id: 'crestOcclusion', kind: 'profile', type: 'enum', values: ['off', 'on'],
      default: 'off', label: 'crest occlusion',
      control: '[data-dv="crestOcclusion"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-three.js', 'js/drive-three-halo.js', 'js/drive-touge-three.js'],
      requires: [need('gpu'), need('air'), need('haloOn'), need('passHalo')],
      tests: ['E2-crest-occlusion'],
      note: "GPU only, mountain pass only. A crest or cliff between an oncoming car and the air in front of us hides that car's in-scatter: the traffic-halo table pass (drive-three-halo.js) tests 3 points along each lamp-to-sample line against a top-down height map of the pass ribbon (drive-touge-three.js heightMap, one 1024 x 1024 float depth target, redrawn when the ribbon moves). One sampler more in the table pass only; the off frame is byte-identical. Known limit: the map keeps one height per texel (the highest), so where a hairpin's bands overlap in xy the upper leg can wrongly shadow the lower one. Not applied to the air-beam table or the lamp cone.",
    },
    {
      id: 'haloJitter', kind: 'profile', type: 'enum', values: ['off', 'interleaved', 'jittered'],
      default: 'jittered', label: 'halo sampling',
      defaultHistory: [
        { since: 0, value: 'off', date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 'jittered', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="haloJitter"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      tests: ['IL-halo-interleave'],
      note: "GPU only. 'interleaved': the traffic-halo table pass samples each step at one of four offsets by the cell's place in a 2 x 2 block, and the prefix pass merges them with a 3 x 3 tent (equal weight per phase). 'jittered': the same phase plus a fixed per-cell random fraction (jittered stratified sampling). Off compiles the old texts.",
    },
    {
      id: 'haloJitterAmount', kind: 'profile', type: 'number', values: { min: 0, max: 1, step: 0.05 },
      default: 0.25, label: 'halo jitter amount',
      defaultHistory: [
        { since: 0, value: 1, date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 0.25, date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-anim="halo-jitter-amount"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'free',
      owner: ['js/drive-anim.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      tests: ['IL-halo-interleave'],
      note: "Scales the per-cell noise of halo sampling 'jittered' (0 = the plain interleaved offsets, 1 = the whole quarter-step). A uniform: no recompile.",
    },
    {
      id: 'haloBlur', kind: 'profile', type: 'enum', values: ['auto', 'off', 'light', 'medium', 'heavy'],
      default: 'light', label: 'halo blur',
      defaultHistory: [
        { since: 0, value: 'auto', date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 'light', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="haloBlur"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      tests: ['IL-halo-interleave'],
      note: 'Separable tent blur of the traffic-halo bin table before the prefix pass (rows inside each tile, then columns). auto = light when haloJitter is on, else off (off = the old frame). heavy also switches the sampling pattern to 4 x 4.',
    },
    {
      id: 'haloDepthBlur', kind: 'profile', type: 'enum', values: ['off', 'light', 'heavy'],
      default: 'light', label: 'halo depth blur',
      defaultHistory: [
        { since: 0, value: 'off', date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 'light', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="haloDepthBlur"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      tests: ['IL-halo-interleave'],
      note: 'Tent blur of each table cell over neighbouring depth slices (3 or 5), in the same bin blur pass as haloBlur, before the prefix pass. Never mixes rays; leaks a little light in depth.',
    },
    {
      id: 'haloLampWin', kind: 'profile', type: 'enum', values: ['off', 8, 12, 16, 24, 32],
      default: 'off', label: 'lamp-window steps',
      control: null, where: 'halo-advanced', query: null,
      group: 'halo', cost: 'table-rebuild',
      owner: ['js/drive-three-halo.js', 'js/drive-three.js'],
      ignoredWhen: [need('crossingRefineOn')],
      tests: ['node:step5-lampwin'],
      note: 'step5-preview fix for the oncoming halo banding: the bin that catches a lamp\'s crossing also samples a lamp-centred window (s0 = the lamp\'s closest-approach depth on this cell\'s ray), K log steps over [max(lo, s0 - 24), s0 + 0.75] plus 3 stubs a side, instead of the six log steps that are ~7-8 m apart where the whole glow sits (step5-preview, drive-three-halo.js LW_*). off = the old schedule, byte for byte; no UI control yet (set it from a state file), GPU side only.',
    },
    {
      id: 'haloCrossingRefine', kind: 'profile', type: 'enum', values: [0, 8, 16, 32, 64, 128, 256, 512, 2048],
      default: 0, label: 'crossing-bin refinement',
      control: '[data-dv="haloCrossingRefine"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'table-rebuild',
      owner: ['js/spec-ui.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      tests: ['node:halo-crossing-refine'],
      note: 'Reference-quality quadrature for the one depth bin where an oncoming ray crosses the lamp\'s forward plane: 32 to 2048 log steps replace that bin\'s six; the other bins keep the shipped schedule. 2048 matched a 262144-point reference within 0.013% at the valley cell, but costs about 15x the table samples. Takes precedence over haloLampWin. GPU side only.',
    },
    {
      id: 'haloRefineNeighbour', kind: 'profile', type: 'enum', values: ['off', 'on'],
      default: 'off', label: 'refine eye-side neighbour bin',
      control: '[data-dv="haloRefineNeighbour"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'table-rebuild',
      owner: ['js/spec-ui.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn'), need('crossingRefineOn')],
      tests: ['node:halo-refine-neighbour'],
      note: 'With crossing-bin refinement on: refine that bin\'s eye-side neighbour as well. The trigger depth is pinned at the lamp\'s forward-plane crossing while the glow centroid slides toward the eye as the ray\'s closest approach grows, so the bin holding the light is usually the next one nearer: at the valley pose (D=199 m) the dominant bin was one nearer in 24/30 rows, always exactly one, and refining only the crossing bin left it byte-identical to the shipped six steps. About twice the refinement cost. GPU side only.',
    },
    {
      id: 'haloMoment', kind: 'profile', type: 'enum', values: ['off', 'on', 'blend', 'moment2'],
      default: 'off', label: 'halo first-moment bins',
      control: '[data-dv="haloMoment"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'table-rebuild',
      owner: ['js/spec-ui.js', 'js/drive-three-halo.js', 'js/drive-three-shaders.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      tests: ['node:halo-moment'],
      note: 'glm5.2: each bin\'s glow mass is placed at its glow-weighted mean depth (the first moment rides in the table\'s free alpha channel) instead of the bin edge, removing the steady dim step at bin edges that the lamp window (P1) leaves. Off = the old edge knots, byte for byte (the table text is unchanged); on = a monotone Hermite (Fritsch-Carlson PCHIP) through the means, no hard step; blend = L2d sin² blend (each mean blended toward its bin\'s upper edge by w=sin²(πu), pinned at both edges, a zero-new-data fallback ~20-25% better than shipped that does not fully fix either field). Pairs with the lamp window; composes with crossing refinement (the crossing variant is moment-aware via the second regex). GPU side only; the CPU twin mirrors it.',
    },
    {
      id: 'haloAutoRange', kind: 'profile', type: 'enum', values: ['4-8', '2-4', '2-8', '1.4-2'],
      default: '4-8', label: 'halo table auto range',
      control: '[data-dv="haloAutoRange"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      tests: ['node:halo-auto-range'],
      note: "With haloDiv auto: the divisors the lamp-count rule picks between (<= 4 lamps in the table: the first; >= 6: the second; 5 keeps the last). The count includes lamps handed to the cone pass. '4-8' is the old rule.",
    },
    {
      id: 'haloNearSub', kind: 'profile', type: 'enum', values: [4, 2, 1],
      default: 1, label: 'halo near quality',
      defaultHistory: [
        { since: 0, value: 4, date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 1, date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="haloNearSub"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      tests: ['node:halo-near-sub'],
      note: 'Sub-passes per table draw for the nearest 4 oncoming lamps within 45 m (finer steps against shimmer). 4 = as before; each step down halves that cost.',
    },
    {
      id: 'haloConePass', kind: 'profile', type: 'enum', values: ['off', '1', '2'],
      default: '2', label: 'cone pass',
      defaultHistory: [
        { since: 0, value: 'off', date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: '2', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="haloConePass"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-three-halo.js', 'js/drive-three-beamcone.js', 'js/drive-three.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      tests: ['CPSM-cone-shadow'],
      note: "GPU only. The nearest 1 or 2 oncoming lamps seen side-on leave the traffic-halo table and are marched per pixel along the part of each eye ray inside their beam's cone (drive-three-beamcone.js), ground and object layers. Hand-over by angle (haloConeAngle) with a 15 deg fade; the table keeps W * (1 - share). Off: no pass, the table is the old one.",
    },
    {
      id: 'haloConeAngle', kind: 'profile', type: 'number', values: { min: 0, max: 90, step: 1 },
      default: 30, label: 'cone pass angle',
      control: '[data-anim="halo-cone-angle"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'free',
      owner: ['js/drive-anim.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      tests: ['CPSM-cone-shadow'],
      note: 'Degrees between an oncoming beam axis and the line to our eye above which the cone pass takes the lamp (full share 15 deg higher). 0 = the nearest lamps always go to the cone pass. No recompile.',
    },
    {
      id: 'trafficShadows', kind: 'profile', type: 'enum', values: ['off', '1', '2', '3', 'all'],
      default: 'all', label: 'traffic shadows',
      defaultHistory: [
        { since: 0, value: 'off', date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 'all', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="trafficShadows"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-three-shadowmaps.js', 'js/drive-three-halo.js', 'js/drive-three.js', 'js/drive-touge-three.js'],
      requires: [need('gpu'), need('air'), need('haloOn'), need('passHalo')],
      tests: ['CPSM-cone-shadow'],
      note: "GPU only, mountain pass only. One depth map per oncoming car (nearest first, up to 8 for 'all'), rendered from the midpoint of its lamps along its beam, the ribbon and (trafficShadowObjects on) the object proxies cast. The traffic-halo table and the cone pass skip air the map hides; with trafficShadowRoad on the ribbon's traffic lighting does too. One float target, maps stacked, distance / 5000.",
    },
    {
      id: 'shadowRes', kind: 'profile', type: 'enum', values: ['512x256', '512x512', '512x1024', '1024x512', '1024x1024', '2048x1024'],
      default: '512x512', label: 'traffic shadow map size',
      defaultHistory: [
        { since: 0, value: '1024x512', date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: '512x512', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="shadowRes"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-three-shadowmaps.js'],
      requires: [need('gpu'), need('air'), need('haloOn'), need('passHalo')],
      tests: ['CPSM-cone-shadow'],
      note: 'Texels per traffic shadow map. Only read with trafficShadows on.',
    },
    {
      id: 'trafficShadowRoad', kind: 'profile', type: 'enum', values: ['on', 'off'],
      default: 'on', label: 'traffic shadows on the road',
      control: '[data-dv="trafficShadowRoad"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'recompile',
      owner: ['js/spec-ui.js', 'js/drive-three.js', 'js/drive-three-shadowmaps.js'],
      requires: [need('gpu'), need('passHalo')],
      tests: ['CPSM-cone-shadow'],
      note: "With trafficShadows on: the ribbon's oncoming-lamp lighting reads the same maps (texel-centre ray against the fragment's plane, no acne). Ribbon only: the pass object program is at the 13-sampler cap. Off or maps off: the ribbon text is the old one.",
    },
    {
      id: 'trafficShadowObjects', kind: 'profile', type: 'enum', values: ['on', 'off'],
      default: 'on', label: 'objects cast traffic shadows',
      control: '[data-dv="trafficShadowObjects"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-three.js', 'js/drive-three-objects.js', 'js/drive-three-shadowmaps.js'],
      requires: [need('gpu'), need('passHalo')],
      tests: ['CPSM-cone-shadow'],
      note: "SM1b. With trafficShadows on: the object proxies (rails, trees, proxy cars) are drawn into the maps after the ribbon, so air and road behind them get none of that car's light. Emissive and glow proxies do not cast; detailed mesh cars do not cast; only proxies the frame keeps for our own view are drawn. Off: the maps hold the ribbon only.",
    },
    {
      id: 'trafficShadowSoft', kind: 'profile', type: 'enum', values: ['off', '2x2', '3x3'],
      default: 'off', label: 'traffic road shadow softening',
      defaultHistory: [
        { since: 0, value: '2x2', date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 'off', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="trafficShadowSoft"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-three.js', 'js/drive-three-shadowmaps.js'],
      requires: [need('gpu'), need('passHalo')],
      tests: ['CPSM-cone-shadow'],
      note: "With trafficShadows and trafficShadowRoad on: how the ribbon's road test reads the map. off = one texel (hard, stepped edges); 2x2 = bilinear percentage-closer filtering (PCF: the yes/no answers of 4 texels averaged); 3x3 = a 9-texel tent. All three use the normal offset (the point lifted 1.5 texel footprints off its surface), which removes the crease sawtooth.",
    },
    {
      id: 'scatterCull', kind: 'profile', type: 'enum', values: ['off', 'exact', 'fast'],
      default: 'fast', label: 'oncoming in-scatter culling',
      defaultHistory: [
        { since: 0, value: 'exact', date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 'fast', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="scatterCull"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-anim.js', 'js/drive-three-halo.js', 'js/drive-three-halo-cull.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      tests: ['node:scatter-cull', 'SCULL-scatter-cull'],
      note: "GPU only. Each oncoming lamp draws only the depth slices and table cells its beam can light, not the whole table. exact: the region where the shader's integrand can be non-zero (in front of the lamp, inside the beam's non-zero angles); the table is byte for byte what off makes, so it is the default. fast: exact, also dropping the air beyond a radius where the lamp's best-case contribution is under the threshold (scatterCullEps); changes the picture a little and costs less. The bound is one function (drive-three-halo-cull.js litBound) over a list of clips, so the shadow-map work adds a terrain clip as one entry.",
    },
    {
      id: 'scatterCullEps', kind: 'profile', type: 'number', values: { min: 1e-4, max: 100, step: 'log10 0.25' },
      default: 0.001, label: 'culling threshold (fast)',
      defaultHistory: [
        { since: 0, value: 0.05, date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 0.001, date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-anim="scatter-cull-eps"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'free',
      owner: ['js/drive-anim.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn'), need('cullFast')],
      tests: ['node:barbicane-scatterCullEps'],
      note: 'Log scale slider, 1e-4 to 100. In fast mode a lamp stops being drawn where its best case in-scatter per metre of ray (sigma x the largest phase value x the beam\'s peak candela / r^2 x exp(-sigma r)) is below this. Higher = a smaller drawn region, a bigger change to the picture. The starting value is a first guess from shots (reports/SC.md), for the owner to set by eye.',
    },
    {
      id: 'scatterRange', kind: 'profile', type: 'number', values: { min: 50, max: 400, step: 5 },
      default: 120, label: 'scatter range (m)',
      control: '[data-anim="scatter-range"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/drive-anim.js', 'js/drive-three-halo.js', 'js/drive-three-shaders.js', 'js/spec-ui.js'],
      requires: [need('air')],
      tests: ['node:scatter-range', 'SR-scatter-range'],
      note: 'Far limit, in metres, of every air-scatter integral and table lookup: the in-scatter sums (CPU drive.js inScatter, trafficHalo, the 12-bin table), the traffic halo table (its last edge and log step follow the range; the slice count stays haloBins), the flat and touge sky, and the shader lookups (a uniform, so the slider never recompiles). 120 is the old fixed value and is byte-identical to it. Above 120 the air past 120 m now carries light: a car 250 m out on a straight shows its beam in the haze. Costs table-pass time with the distance (see reports/SR.md).'
    },
    {
      id: 'scatterMode', kind: 'profile', type: 'enum', values: ['direct', 'table'],
      default: 'direct', label: 'air beam method',
      control: '[data-dv="scatterMode"]', where: 'air-advanced', query: null,
      group: 'air', cost: 'recompile',
      owner: ['js/spec-ui.js', 'js/drive-anim.js'],
      requires: [need('air')],
      ignoredWhen: [need('mountainPassAir')],
      tests: [
        'SD-scatter-table', 'SE-table-pacing', 'SF-silhouette-fade', 'SF1-car-silhouette',
      ],
      note: 'Switching is a shader variant (program recompile).',
    },
    {
      id: 'scatterRes', kind: 'profile', type: 'enum', values: ['half', 'full', 'quarter'],
      default: 'half', label: 'beam res',
      control: '[data-dv="scatterRes"]', where: 'air-advanced', query: null,
      group: 'air', cost: 'table-rebuild',
      owner: ['js/spec-ui.js'],
      requires: [need('air'), need('tableMode')],
      tests: ['SD-scatter-table', 'SE-table-pacing'],
    },
    {
      id: 'scatterBlur', kind: 'profile', type: 'enum', values: ['off', 'mid', 'strong'],
      default: 'off', label: 'beam blur',
      control: '[data-dv="scatterBlur"]', where: 'air-advanced', query: null,
      group: 'air', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js'],
      requires: [need('air'), need('tableMode')],
      tests: ['SD-scatter-table'],
    },
    {
      id: 'scatterCache', kind: 'profile', type: 'enum', values: ['off', 'on'],
      default: 'off', label: 'beam cache',
      control: '[data-dv="scatterCache"]', where: 'air-advanced', query: null,
      group: 'air', cost: 'table-rebuild',
      owner: ['js/spec-ui.js'],
      requires: [need('air'), need('tableMode')],
      tests: ['SD-scatter-table', 'SE-table-pacing', 'SF1-car-silhouette'],
    },
    {
      id: 'scatterCycle', kind: 'profile', type: 'enum', values: [0, 8],
      default: 0, label: 'beam cycle',
      control: '[data-dv="scatterCycle"]', where: 'air-advanced', query: null,
      group: 'air', cost: 'table-rebuild',
      owner: ['js/spec-ui.js'],
      requires: [need('air'), need('tableMode'), need('cacheOn')],
      tests: ['SD-scatter-table', 'SE-table-pacing'],
      note: 'Debounced (cycleDebounced). Effective cycle = cache on and value 8.',
    },
    {
      id: 'scatterBinCounts', kind: 'profile', type: 'text', values: null,
      default: '', label: 'slice samples (debug)',
      control: '[data-dv="scatterBinCounts"]', where: 'air-advanced', query: null,
      group: 'air', cost: 'table-rebuild',
      owner: ['js/drive-three.js', 'js/spec-ui.js'],
      requires: [need('air'), need('tableModeHidden')],
      tests: ['node:barbicane-scatterBinCounts'],
      note: '12 comma-separated counts, or empty. A valid entry overrides the air beam level.',
    },
    {
      id: 'scatterQuality', kind: 'profile', type: 'enum', values: ['steps', 'baseline', 'low', 'medium', 'high', 'max'],
      default: 'steps', label: 'air beam quality (written by the air level)',
      control: 'none', where: 'none', query: null,
      group: 'air', cost: 'table-rebuild',
      owner: ['js/drive-three.js', 'js/spec-ui.js'],
      requires: [need('air'), need('tableModeHidden')],
      tests: ['node:barbicane-scatterQuality'],
      note: 'No control of its own; the air beam dropdown writes it (NE5).',
    },
    {
      id: 'scatterCycleFade', kind: 'profile', type: 'enum', values: ['off', 'on'],
      default: 'off', label: 'cycle blend',
      control: '[data-dv="scatterCycleFade"]', where: 'air-advanced', query: null,
      group: 'air', cost: 'recompile',
      owner: ['js/drive-anim.js'],
      requires: [need('air'), need('tableMode'), need('cacheOn'), need('cycle8')],
      tests: ['TOUGE-AIR'],
      note: 'The second-bank samplers are declared in every flat table-mode program, even with the fade off. Since B10 (sampler packing, 2026-10-26) the pass programs declare them too and blend like the flat road.',
    },
    {
      id: 'scatterNearFade', kind: 'profile', type: 'enum', values: ['on', 'off'],
      default: 'on', label: 'near fade (legacy)',
      control: 'none', where: 'none', query: null,
      group: 'internal', cost: 'free',
      owner: ['js/spec-ui.js'],
      tests: [
        'SF-silhouette-fade', 'node:scatter-fade-gain', 'node:scatter-table', 'node:scatter-table-pace',
      ],
      note: 'Replaced by scatterNearFadeRange; a stored on/off is migrated to medium/off at load (SF2).',
    },
    {
      id: 'scatterNearFadeRange', kind: 'profile', type: 'enum', values: ['off', 'short', 'medium', 'long'],
      default: 'medium', label: 'beam near fade',
      control: '[data-dv="scatterNearFadeRange"]', where: 'air-advanced', query: null,
      group: 'air', cost: 'table-rebuild',
      owner: ['js/spec-ui.js'],
      requires: [need('air'), need('tableMode')],
      tests: ['SE-table-pacing', 'SF-silhouette-fade', 'node:scatter-fade-gain'],
    },
    {
      id: 'scatterNearBias', kind: 'profile', type: 'enum', values: [0, 1],
      default: 0, label: 'near-eye sampling',
      control: '[data-dv="scatterNearBias"]', where: 'air-advanced', query: null,
      group: 'air', cost: 'table-rebuild',
      owner: ['js/spec-ui.js', 'js/drive-three.js'],
      requires: [need('air'), need('tableModeHidden')],
      tests: ['node:barbicane-scatterNearBias'],
    },
    {
      id: 'scatterGain', kind: 'profile', type: 'number', values: { min: 0.25, max: 4, step: 'log2 0.25' },
      default: 0.5, label: 'air beam gain',
      defaultHistory: [
        { since: 0, value: 1, date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 0.5, date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-anim="scatter-gain"]', where: 'halo-advanced', query: null,
      group: 'air', cost: 'free',
      owner: ['js/drive-anim.js', 'js/spec-ui.js'],
      requires: [need('tableModeTip')],
      tests: ['SF-silhouette-fade', 'node:scatter-fade-gain'],
      note: 'Log scale slider. Multiplies the table lookup only; sits in the advanced halo group though it belongs to the air beam.',
    },
    {
      id: 'wetSheen', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'wet sheen',
      control: '[data-dv="wetSheen"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-anim.js'],
      requires: [need('wetOn')],
      tests: [
        'CD-controls-dedupe', 'FG-fog', 'WT-wetness', 'node:fog', 'node:regress-node', 'node:scatter', 'node:wet-ggx', 'node:wetness',
      ],
      note: 'Forces the non-CPU-ground path and zeroes tex.',
    },
    {
      id: 'wetModel', kind: 'profile', type: 'enum', values: ['legacy', 'ggx'],
      default: 'ggx', label: 'streak model',
      defaultHistory: [
        { since: 0, value: 'legacy', date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 'ggx', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="wetModel"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js'],
      requires: [need('wetOn'), need('wetSheenOn')],
      tests: [
        'WG-wet-ggx', 'node:fog', 'node:scatter', 'node:wetness',
      ],
    },
    {
      id: 'expMode', kind: 'profile', type: 'enum', values: ['fixed', 'auto', 'adapt'],
      default: 'adapt', label: 'exposure mode',
      defaultHistory: [
        { since: 0, value: 'fixed', date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 'adapt', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-dv="expMode"]', where: 'more', query: null,
      group: 'exposure', cost: 'cpu-still',
      owner: ['js/drive-anim.js', 'js/spec-ui.js'],
      tests: ['CD-controls-dedupe'],
      note: 'auto and adapt force the slow CPU still on every redraw.',
    },
    {
      id: 'ev', kind: 'profile', type: 'number', values: { min: -8, max: 10, step: 0.5 },
      default: 1, label: 'exposure value',
      control: '[data-dv="ev"], [data-dv="evm"], [data-dv="evp"]', where: 'more', query: null,
      group: 'exposure', cost: 'free',
      owner: ['js/spec-ui.js', 'js/drive-anim.js'],
      tests: ['CD-controls-dedupe'],
    },
    {
      id: 'glare', kind: 'profile', type: 'enum', values: ['off', 'dry-low', 'dry', 'rain'],
      default: 'off', label: 'glare',
      control: '[data-dv="glare"]', where: 'toolbar', query: null,
      group: 'exposure', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js', 'js/spec-ui.js'],
      defaultHistory: [
        { since: 0, value: 0.3, date: '2026-10-07', commit: 'e323553' },
        { since: 0, value: 'dry', date: '2026-10-15', commit: '3916cb9' },
        { since: 0, value: 'off', date: '2026-10-16', commit: 'adee7c0' },
      ],
      tests: ['CD-controls-dedupe'],
      note: 'Old numeric or boolean values are normalised by RF.Drive.glareLevel at load. Reduced-motion caps it.',
    },
    {
      id: 'glareModel', kind: 'extra', type: 'enum', values: ['current', 'perceptual', 'cie146', 'custom'],
      default: undefined, label: 'glare model',
      control: '[data-anim="glareModel"]', where: 'more', query: null,
      group: 'exposure', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js', 'js/drive.js'],
      tests: ['node:glare-model'],
      note: 'hdr-spike port (11-27, Anya). current (or unset) = the drive as before, byte for byte. perceptual / cie146 write a bundle into the gm* knobs (GLARE_MODELS); moving a knob makes it custom. With a model on: the veil can be drawn as haze (or off), a Moffat scatter tail and a fixed-size starburst are added per source, bloom is its own switch, and adapt exposure uses the chosen veil formula and time constants. The glare level stays the master switch (off = no glare at all); the eye terms do not scale with it. Reduced motion turns the tail and the starburst off. Drawn by the WebGL compositor (FS_FINAL_GM), so it works with either ground renderer; the no-WebGL2 fallback (drive.js tonemap) and the spec-ui CPU still ignore it, and the Glare tab says so when the compositor is missing.',
    },
    ...GLARE_PARAMS.map(glareEntry),
    {
      id: 'onMode', kind: 'profile', type: 'enum', values: ['symmetric', 'generic', 'high', 'high-dip', 'manual'],
      default: 'symmetric', label: 'oncoming headlamps',
      control: '[data-dv="onMode"]', where: 'more', query: null,
      group: 'traffic', cost: 'free',
      owner: ['js/spec-ui.js', 'js/drive-anim.js'],
      tests: [
        'CD-controls-dedupe', 'node:beam-atlas', 'node:regress-node', 'node:tl-traffic-taper', 'node:traffic-beams',
      ],
      note: 'A stored profile with a non-default onKcd and no onMode loads as manual (D5 migration in dvOpts).',
    },
    {
      id: 'people', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'people',
      control: '[data-anim="c-people"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/drive-scenes.js'],
      ignoredWhen: [need('mountainPassPeople')],
      tests: [
        'CD-controls-dedupe', 'FG-fog', 'WT-wetness', 'node:foliage', 'node:regress-node', 'node:scenery-params',
      ],
    },
    {
      id: 'animals', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'deer',
      control: '[data-anim="c-animals"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/drive-scenes.js'],
      tests: ['CD-controls-dedupe', 'node:scenery-params'],
    },
    {
      id: 'signs', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'signs',
      control: '[data-anim="c-signs"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/drive-scenes.js'],
      tests: ['CD-controls-dedupe', 'node:scenery-params'],
    },
    {
      id: 'reflectiveClothing', kind: 'profile', type: 'enum', values: ['none', 'mix', 'small', 'vest'],
      default: 'mix', label: 'reflective clothing',
      control: '[data-anim="reflective-clothing"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('peoplePresent')],
      defaultHistory: [
        { since: 0, value: 'off', date: '2026-10-22', commit: 'b38c628' },
        { since: 0, value: 'mix', date: '2026-10-22', commit: 'f52ed8a' },
      ],
      tests: ['node:barbicane-reflectiveClothing'],
      note: 'Applied once in RF.Drive.kit person(); the junction crosser still ignores it (H8).',
    },
    {
      id: 'posts', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'posts',
      control: '[data-anim="c-posts"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      tests: ['node:barbicane-posts'],
    },
    {
      // POWERLINES (opt-in): wires between roadside poles on the open road. Off = no powerline objects, no random draws; scene byte-identical.
      id: 'powerlines', kind: 'profile', type: 'enum', values: ['off', 'on'],
      default: 'on', label: 'power lines',
      defaultHistory: [
        { since: 0, value: 'off', date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 'on', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-anim="powerlines"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-scenes.js', 'js/drive-anim.js', 'js/drive-touge.js'],
      tests: ['PL1-powerlines', 'PL2-powerlines-pass'],
    },
    {
      // POWERLINES: wire albedo (diffuse reflectance, tuning, not measured). materials(look) in js/drive.js reads it, so the CPU table and the GPU table both change at runtime.
      id: 'powerlineReflectance', kind: 'profile', type: 'number', values: { min: 0.02, max: 0.60, step: 0.01 },
      default: 0.22, label: 'wire reflectance',
      control: '[data-anim="powerline-reflectance"]', where: 'more', query: null,
      group: 'scenery', cost: 'free',
      owner: ['js/drive.js', 'js/drive-anim.js', 'js/spec-ui.js'],
      requires: [need('powerlinesOn')],
      tests: ['PL3-powerlines-reflectance'],
      note: 'Tuning value, not measured. Changes the wire material only: poles, road and the rest of the scene are unchanged.',
    },
    {
      id: 'veg', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'trees',
      control: '[data-anim="c-veg"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/drive-scenes.js'],
      tests: ['node:foliage'],
    },
    {
      id: 'obstacle', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'crates',
      control: '[data-anim="c-obstacle"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-scenes.js', 'js/drive-anim.js'],
      tests: ['node:regress-node'],
    },
    {
      id: 'rpm', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'road studs',
      control: '[data-anim="c-rpm"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/drive-scenes.js'],
      tests: ['SB1-studs-everywhere'],
      note: 'Studs on every scene, the pass included (SB1).',
    },
    {
      id: 'tex', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'road texture',
      control: 'none', where: 'none', query: null,
      group: 'surface', cost: 'free',
      owner: ['js/drive-anim.js'],
      tests: ['node:barbicane-tex'],
      note: 'No control found. Read by drive-anim.js compose; zeroed by wetSheen.',
    },
    {
      id: 'wild', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'random scenery',
      control: 'none', where: 'none', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      ignoredWhen: [need('mountainPassScene')],
      tests: ['node:barbicane-wild'],
      note: 'No control found. Read by the scene builder; forced off on the pass.',
    },
    {
      id: 'mt', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'threads',
      control: '[data-anim="c-mt"]', where: 'more', query: null,
      group: 'performance', cost: 'worker',
      owner: ['js/drive-anim.js'],
      requires: [need('cpuRenderer')],
      conflicts: [need('mtBlockers')],
      tests: ['node:barbicane-mt'],
      note: 'Silently single thread when blocked (drive-anim.js want gate).',
    },
    {
      id: 'largeCard', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'large scorecard',
      control: '[data-anim="large-card"]', where: 'more', query: null,
      group: 'diagnostics', cost: 'free',
      owner: ['js/drive-anim.js'],
      tests: ['UX2-drive-ux'],
    },
    {
      id: 'animateUI', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'animate UI',
      control: '[data-anim="animate-ui"]', where: 'more', query: null,
      group: 'diagnostics', cost: 'free',
      owner: ['js/drive-layout.js', 'css/app.css'],
      tests: ['UX2-drive-ux'],
      note: 'Owner 10-29: panels, sheet, tab switch animate (~200 ms); off by default; prefers-reduced-motion forces off. The canvas previews during a move and re-renders once at the end.',
    },
    {
      id: 'panelMode', kind: 'profile', type: 'enum', values: ['auto', 'push', 'overlay'],
      default: 'auto', label: 'panels',
      control: '[data-anim="panel-mode"]', where: 'more', query: null,
      group: 'diagnostics', cost: 'free',
      owner: ['js/drive-anim.js', 'js/drive-layout.js'],
      tests: ['UX2-drive-ux'],
      note: 'UI step C (owner 10-29): how the Drive panels share the host. push: the controls sit beside the picture and the canvas shrinks. overlay: the bars and panels float over a full-size canvas (panels start collapsed). auto: push when the host is at least 940 x 420 css px, overlay below that.',
    },
    {
      id: 'canvasShape', kind: 'profile', type: 'enum', values: ['wide', '3:4', 'square'],
      default: 'wide', label: 'canvas',
      control: '[data-anim="canvas-shape"]', where: 'more', query: null,
      group: 'diagnostics', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js', 'js/drive-layout.js'],
      tests: ['UX2-drive-ux'],
      note: 'UI step C (owner 10-29): the drive picture shape, every layout. 3:4 and square keep the wide view vertical field of view and crop the sides (hfovFor); the sim ceiling is a pixel budget (the area of a 16:9 frame that wide), so they cost no more pixels. Stacked (phone) with the panel open, 3:4 shows as square. The CPU recovery still stays 16:9.',
    },
    {
      id: 'seed', kind: 'profile', type: 'int', values: { min: 0, max: 99999, step: 1 },
      default: 7, label: 'scenery seed',
      control: '[data-anim="seed"], [data-anim="dice"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('seedUsed')],
      tests: ['node:barbicane-seed'],
    },
    {
      id: 'density', kind: 'profile', type: 'number', values: { min: 0.5, max: 6, step: 0.5 },
      default: 1.5, label: 'scenery density',
      control: '[data-anim="density"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('densityUsed')],
      tests: ['node:barbicane-density'],
      note: 'The pass still uses it for tree spacing even when the control is disabled. trees-road (11-29): range raised to 6; above 3 only the leafy verge plants get denser (the pass and random road scenery stay capped at 3), so 0.5-3 is unchanged.',
    },
    {
      id: 'trafficDensity', kind: 'profile', type: 'number', values: { min: 0, max: 3, step: 0.5 },
      default: 0.5, label: 'traffic density',
      defaultHistory: [
        { since: 0, value: 1, date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 0.5, date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-anim="traffic-density"]', where: 'more', query: null,
      group: 'traffic', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      tests: ['DC-drive-controls', 'node:regress-node'],
    },
    {
      id: 'trafficLogic', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'traffic logic',
      control: '[data-anim="traffic-logic"]', where: 'more', query: null,
      group: 'traffic', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      tests: ['node:barbicane-trafficLogic'],
      note: 'Rebuilds traffic state and changes the camera speed model.',
    },
    {
      id: 'safeGap', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'gap guard',
      control: '[data-anim="gap"]', where: 'more', query: null,
      group: 'traffic', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      conflicts: [need('trafficLogicOn')],
      tests: ['node:regress-node'],
      note: 'Disabled while traffic logic is on.',
    },
    {
      id: 'tiles', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'route tiles',
      control: '[data-anim="tiles"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/drive-game.js', 'js/drive-touge.js'],
      defaultHistory: [
        { since: 0, value: false, date: '2026-10-15', commit: 'f628861' },
        { since: 0, value: true, date: '2026-10-18', commit: '0f9b62c' },
      ],
      tests: ['node:barbicane-tiles'],
      note: 'Animation only. Off is the original constant road.',
    },

    {
      id: 'endlessRoad', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'endless biome road (prototype)',
      control: '[data-anim="endlessRoad"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/spec-ui.js'],
      requires: [need('tilesOn')],
      tests: ['node:le-chonk-endless'],
      note: 'le-chonk (backlog 2, Anya 10-30: endless generated road — prototype): with route tiles on, tiles come from a seeded biome walk (open/forest/city/mountain, one biome per 3.2 km) instead of the uniform pick. Kinds per biome — junctions only in city, alternating switchbacks in mountain — with no-loop chaining rules (never three same-sign curves, no tight S-curves). Per-tile props: lamp spacing, traffic density and speed cap per biome, deer/bushes in forest, signs on open road. Elevation (hilly biomes) is NOT in this prototype — the tile road is flat; that needs the touge-style z plumbing (solver boundary, for Anya). Off: tiles are exactly the shipped roadTile.',
    },
    {
      id: 'tileCache', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'cache ground',
      defaultHistory: [
        { since: 0, value: false, date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: true, date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-anim="tile-cache"]', where: 'more', query: null,
      group: 'road', cost: 'free',
      owner: ['js/drive-anim.js'],
      requires: [need('tilesOn')],
      tests: [
        'node:fog', 'node:scatter', 'node:wet-ggx', 'node:wetness',
      ],
      note: 'Reuses ground samples across route tiles.',
    },
    {
      id: 'mountainPass', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'mountain pass (scene select)',
      control: '[data-dv="scene"] value __pass', where: 'toolbar', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      tests: ['CD-controls-dedupe', 'SB1-studs-everywhere'],
      note: 'Prototype road. Elevation needs the GPU renderer; the CPU fallback is the flat road.',
    },

    {
      id: 'elevatedView', kind: 'profile', type: 'bool', values: null,
      default: false, label: '3D route pipeline for every scene (prototype)',
      control: '[data-anim="elevatedView"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/drive-touge.js', 'js/drive-three.js'],
      requires: [need('gpu')],
      tests: ['node:le-chonk-elevated'],
      note: 'le-chonk (Anya 10-30: reuse the touge route pipeline for ALL scenes, flat ones included, legacy fallback kept): with this on, every GPU drive frame routes through RF.Touge (route/elevate adds A.height/A.surface) — flat scenes and non-pass tile roads get height 0 and render flat through the same 3D pipeline, the pass keeps its real terrain. Pass furniture (guardrails, powerlines) stays pass-only; attitude is identity when flat. CPU renderer and OFF keep the legacy 2D path (fallback). Scene presets with their own elevation profiles (forested pass, rolling hills) plug in at RF.Touge.elevate.',
    },
    {
      id: 'endlessPreset', kind: 'profile', type: 'enum', values: ['off', 'rolling-hills', 'forested-pass', 'open-loop', 'forest-loop', 'city-loop', 'mountain-loop', 'switchbacks', 'highway-loop', 'gantry-loop', 'tunnel-loop', 'crossing-loop', 'layby-loop', 'fuel-loop', 'viewpoint-loop', 'sos-loop', 'picnic-loop', 'wildlife-loop', 'chainup-loop', 'culvert-loop', 'works-loop', 'toll-loop', 'vms-loop', 'custom'],
      default: 'off', label: 'endless road preset (prototype)',
      control: '[data-anim="endlessPreset"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('tiles')],
      tests: ['node:le-chonk-presets'],
      note: 'le-chonk (10-30; extended 11-01 per Anya: presets that act like the scene dropdown): <biome>-loop forces one biome for the whole road (a continuous generated loop of that road type), switchbacks = mountain, highway-loop = open 2+2, gantry-loop = city + gantries, and <feature>-loop presets (tunnel/crossing/layby/fuel/viewpoint/sos/picnic/wildlife/chainup/culvert/works/toll/vms) force that feature on every eligible tile for individual testing; the feature options/consent flags still gate rendering. custom reads endlessPresetCustom JSON (biome/mix/weights/grade/feature probabilities; saved in state dumps like every option). rolling-hills/forested-pass remain elevation presets. off: the seeded biome walk byte-for-byte.'
    },
    {
      id: 'endlessPresetCustom', kind: 'profile', type: 'text', values: null,
      default: '', label: 'custom endless preset JSON (used when endlessPreset = custom)',
      control: '[data-anim="endlessPresetCustom"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('tiles')],
      tests: ['node:le-chonk-presets'],
      note: 'le-chonk (11-01, Anya: configure and save presets): JSON for endlessPreset=custom — {"biome":"city"} or {"mix":{"open":0.7,"mountain":0.3},"weights":{"straight":5},"grade":[0.01,0.04],"tunnel":0.2,"props":{"speed":110,"density":0.8,"lampGap":50,"lampStyle":"cobra"}}. Validated per key in parseCustomPreset; invalid JSON falls back to off. Saved/loaded with the state dump like every profile option.',
    },
    {
      id: 'endlessAxes', kind: 'profile', type: 'text', values: null,
      default: '', label: 'endless road axis settings JSON (settlement/roadClass/relief/cover/water + userCurviness)',
      control: '[data-anim="endlessAxes"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/endless-axis-config.js', 'js/drive-anim.js'],
      requires: [need('tiles')],
      tests: ['node:endless-axis-ui'],
      note: 'harbert (11-10, Endless road v2 slice (a) part 2): per-axis settings for the endless tile road, consumed by js/endless-relief.js (pencroff) and js/endless-settlement-road.js (nemo) through RF.EndlessAxes.timeline/valueAt. JSON: {"settlement":"auto"|rung|{"min":rung,"max":rung}, ...five axes settlement/roadClass/relief/cover/water (ordered ladders in js/endless-axis-config.js), plus "userCurviness":0.25..4 (default 1) biasing tile-kind weights toward/away from curves. Empty string = all axes auto = the v1 seeded biome walk, byte-identical. Invalid JSON or unknown rungs fail soft to auto per axis (RF.EndlessAxes.parse); min>max swaps; fixed axes never leave their rung; relief never skips a rung. The scene-tab control edits each axis as a lo/hi pair of selects (lo===hi fixed, lo<hi auto-within, both auto = auto) plus a curviness input; mapping helpers axisPair/axisFromPair/fromUi live in js/endless-axis-config.js so the node test checks them without a DOM.',
    },
    {
      id: 'tileTerrain', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'terrain skirts on endless tile roads (opt-in, pricy)',
      control: '[data-anim="tileTerrain"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('tiles')],
      tests: ['node:le-chonk-verge'],
      note: 'le-chonk (10-31, Anya: pricy terrain opt-in): with endlessRoad + elevatedView (GPU pipeline), the ground beyond the carriageway undulates — pass-like falloff plus coarse seeded noise in endlessElev heightFn, off-aware only. Off (default): the verge follows the plain grade walk. Performance: the noise is a hash, no extra mesh; the road itself is unchanged.',
    },
    {
      id: 'multilaneRoad', kind: 'profile', type: 'bool', values: null,
      default: false, label: '2+2 highway on tile roads (drive view only)',
      control: '[data-anim="multilaneRoad"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('tiles')],
      tests: ['node:le-chonk-multilane'],
      note: 'le-chonk (10-31, Anya §2 multilane, phase 0 — animation-only, NO solver/scene-format change): on tile roads, renders a 2+2 highway (3.7 m lanes, 3 m median barrier, lane lines) as road content — the ribbon already spans ±75 m so no new ground geometry under the pipeline — and routes traffic across it: oncoming in the first lane across the median, preceding alternating own/right lane (right-lane preceding = the mirror-glare case, Anya). The solver keeps the two-lane spec road. Off (default): byte-identical to before.',
    },
    {
      id: 'endlessTunnel', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'tunnel tiles on endless forest/mountain blocks',
      control: '[data-anim="endlessTunnel"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('tiles'), need('endlessRoad')],
      tests: ['node:le-chonk-tunnel'],
      note: 'le-chonk (10-31, brainstorm call, Anya opt-in welcome): with endlessRoad on, seeded straight forest/mountain tiles become tunnels — a dark bore canopy plus concrete portal walls and lintels, no street lamps inside (behind the wild consent flag). Tiles never come back-to-back. Off (default): byte-identical.',
    },
    {
      id: 'endlessCrossing', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'level crossings on endless open-road tiles',
      control: '[data-anim="endlessCrossing"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('tiles'), need('endlessRoad')],
      tests: ['node:le-chonk-crossing'],
      note: 'le-chonk (10-31, brainstorm call): seeded straight open-biome tiles get a level crossing — gravel ballast strip, two steel rails and ties across the road, crossbuck posts (behind the signs flag), behind the wild flag. Never adjacent to another crossing or a tunnel. Off (default): byte-identical.',
    },
    {
      id: 'junctionGantries', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'overhead sign gantries at junction tiles',
      control: '[data-anim="junctionGantries"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('tiles')],
      tests: ['node:scene-digest'],
      note: 'le-chonk (10-31, brainstorm call): overhead sign gantry — two columns, beam, two green panels — across junction tiles, behind the signs+wild consent flags. glm5.2 (11-01): gated behind this option (default OFF) to restore rule 3 — the consent flags default ON, so without this gate the gantry changed the default built scene (scene-digest 8 seed-11 tile pins). Off (default): byte-identical to base.',
    },
    {
      id: 'cabinView', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'in-cabin view (dashboard + windshield frame over the drive render)',
      control: '[data-anim="cabinView"]', where: 'more', query: null,
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js'],
      requires: [],
      tests: ['node:le-chonk-cabin'],
      note: 'le-chonk (10-31, Anya-approved): pure 2D overlay canvas (dashboard, binnacle, A-pillars, roof bar) drawn over the GL canvas; the 3D render and the plain camera are untouched and remain the default. Off: overlay element absent, zero render cost.',
    },
    {
      id: 'driftMode', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'drift mode (easter egg): opposite-lock yaw on bends',
      control: '[data-anim="driftMode"]', where: 'more', query: null,
      group: 'view', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('tiles')],
      tests: ['node:le-chonk-cabin'],
      note: 'le-chonk (10-31, Anya-permitted prototype): render-level opposite lock on curved tiles — the camera arc is rotated (rotArc) and the lamp yaw swings (p.yaw), scaling with curvature and speed^2. Never touches speedLimit or the traffic-logic cap, so it composes with traffic logic. Solver untouched. Off (default): byte-identical.',
    },
    {
      id: 'driftDynamics', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'drift dynamics: lag and cap the drift angle (needs drift mode)',
      control: '[data-anim="driftDynamics"]', where: 'more', query: null,
      group: 'view', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('tiles')],
      tests: ['node:step5-drift-dynamics'],
      note: 'step5-preview (11-01, Anya: modelled is the way to go, but a stylised step is a cheap first step and both behind a toggle): the drift angle is applied instantly today, so it snaps on corner entry - the same class of artefact yawSmooth exists to remove. With this on it ramps to the target with a ~0.3 s time constant (tyre relaxation) and is clamped at 8 degrees, and the lamp yaw uses the SAME lagged angle, so the two drift sites can no longer disagree. Default OFF: the raw angle, byte for byte. From step5-preview/c15-bicycle.js: the peak slip angle of a 60kN/rad axle is ~4 deg, so the 8 deg cap only ever bites on the touge bends.'
    },
    {
      id: 'driftAfs', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'drift AFS: aim the beam along the road, not the nose (needs drift mode)',
      control: '[data-anim="driftAfs"]', where: 'more', query: null,
      group: 'view', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('tiles')],
      tests: ['node:step5-drift-dynamics'],
      note: 'step5-preview (11-01, Anya: a custom AFS that accounts for drifting and steers the headlamp onto the road): the lamp shader rotates the beam by -yaw while the arc rotation is +A (js/drive-three-shaders.js:467), so the existing 2.6 constant is a COMPENSATION of a third of the drift angle - the beam is left pointing 67.5% into the corner, which at 200 m is a ~10 m miss. With this on the lamp swivels by the full drift angle (the same lagged one driftDynamics uses), so the beam lights the direction of travel instead of the scenery inside the bend. Real AFS swivels ~8-15 degrees (ECE R123), so the 8 degree cap sits at the low end of the real range. Default OFF: the 2.6 behaviour, byte for byte.'
    },
    {
      id: 'yawSmooth', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'smooth camera yaw on curved tiles (lookahead-averaged tangent)',
      control: '[data-anim="yawSmooth"]', where: 'more', query: null,
      group: 'view', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('tiles')],
      tests: ['node:le-chonk-yaw'],
      note: 'le-chonk (10-31, Anya: corner entry/exit yaw snap is jarring): the arc tangent jumps where a bend\'s curve section starts, so the camera yaw snaps. With this on, the render arc tangent is averaged over [-8 m, +36 m], rounding the snap over ~44 m. Render-only (tiles are animation-only); OFF (default) uses the shipped arc untouched.',
    },
    {
      id: 'cabinStyle', kind: 'profile', type: 'enum', values: ['modern', 'miata', 'digital80s'],
      default: 'modern', label: 'cabin dashboard style (cabin view)',
      control: '[data-anim="cabinStyle"]', where: 'more', query: null,
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js'],
      requires: [need('cabinView')],
      tests: ['node:le-chonk-cabin'],
      note: "le-chonk (10-31, Anya's wishlist): cabinView overlay dashboard style — 'modern' round binnacle gauges, 'miata' NA-style tombstone binnacle, 'digital80s' segment-digit dash. Overlay only; no render change.",
    },
    {
      id: 'driftCabin', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'drift cabin: rotate the cockpit overlay with the car yaw (needs drift mode)',
      control: '[data-anim="driftCabin"]', where: 'more', query: null,
      group: 'view', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js'],
      requires: [need('tiles'), need('cabinView')],
      tests: ['node:step5-drift-dynamics'],
      note: 'step5-preview (11-01, Anya: have the cockpit overlay rotate to match the car yaw, as if looking out the side window): drawCabin now rotates the 2D overlay by the drift angle - the SAME lagged angle the lamp swivel reads - so the cockpit yaws with the body while the road stays put. Needs cabinView for the overlay to exist and driftMode for there to be a yaw. Default OFF: the overlay is not rotated. The companion idea, the camera itself staying along the direction of travel, is deliberately NOT in this option: the view basis comes from the arc and Touge.attitude, which has no app-side yaw, so it would need a renderer change and a product decision.'
    },
    {
      id: 'cabinLight', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'cabin light (dome + stray-light veil; dims the road render ~18%)',
      control: '[data-anim="cabinLight"]', where: 'more', query: null,
      group: 'view', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [],
      tests: ['node:le-chonk-cabin'],
      note: 'le-chonk (10-31, Anya: demonstrate how cabin light reduces road visibility): dome light + veil in the cabinView overlay, and a forward glare source [1,0,0.02,0.2,...] pushed into the sources so the EXISTING glare/veil path dims adapt/auto exposure (measured ~17% at glare=rain; glare=off or manual EV: no effect, by design). In skey. Default OFF: byte-identical.',
    },
    {
      id: 'cabinFovFrame', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'cabin frame tracks FOV (windshield narrows at wide view, widens at telephoto)',
      control: '[data-anim="cabinFovFrame"]', where: 'more', query: null,
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js'],
      requires: [need('cabinView')],
      tests: ['node:barbicane-cabinFovFrame'],
      note: 'ayrton (11-04, Anya): the windshield A-pillars and roof bar interpolate their screen fractions by the view-angle setting (30-90°). At the 60° default the fractions are exactly the originals; wide FOV narrows the frame (more road), narrow FOV widens it. Overlay only, no render change. Default OFF: fixed fractions as before.',
    },
    {
      id: 'cabinMirror', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'rear-view mirrors (headlamp glow of following cars in the cabin A-pillars + veil contribution)',
      control: '[data-anim="cabinMirror"]', where: 'more', query: null,
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js'],
      requires: [need('cabinView')],
      tests: ['node:barbicane-cabinMirror'],
      note: 'ayrton (11-04, Anya): rear-view mirrors showing the headlamp glow of following cars behind us. A mirror-local generator (deterministic, own cull ~100 m) produces (bearing, distance, candela) tuples consumed only by the mirror rects and the glare veil. Gated on traffic (oncoming || preceding): no followers when traffic is off. The veil contribution uses the mirror virtual-image direction (~45° off forward), not the raw behind bearing, so veilAt weights it properly. Default OFF: no mirrors, no generator, zero world coupling.'
    },
    {
      id: 'cabinDigitalRedesign', kind: 'profile', type: 'bool', values: null,
      default: false, label: '80s digital redesign (flat 300ZX-style LCD panel for the digital80s style)',
      control: '[data-anim="cabinDigitalRedesign"]', where: 'more', query: null,
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js'],
      requires: [need('cabinView')],
      tests: ['node:barbicane-cabinDigitalRedesign'],
      note: 'ayrton (11-04, Anya: true 80s digital redesign): replaces the round-gauge silhouette of the digital80s style with a flat 300ZX-style LCD panel — boxed speed numerals, horizontal bar-graph tach, vertical fuel bar, monochrome green. Only affects the digital80s cabinStyle; modern/miata untouched. Overlay only, no render change. Default OFF: round gauges as before.',
    },
    {
      id: 'imperialUnits', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'imperial units (speed readouts in mph)',
      control: '[data-anim="imperial-units"]', where: 'more', query: null,   // control lives in the Performance/Debug bar (btn helper), not the top extras crowd
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js'],
      requires: [],
      tests: ['node:le-chonk-units'],
      note: 'le-chonk (10-31, Anya): display-only toggle — speed slider label, cabin gauges and game readouts show mph (x0.621371); stored speeds stay km/h, nothing in the render or skey changes. Default OFF: metric, byte-identical.',
    },
    {
      id: 'gpuRenderer', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'GPU drive renderer',
      control: '[data-anim="gpu-renderer"]', where: 'more', query: null,
      group: 'performance', cost: 'renderer-swap',
      owner: ['js/drive-anim.js'],
      defaultHistory: [
        { since: 0, value: false, date: '2026-10-15', commit: '3425a24' },
        { since: 0, value: true, date: '2026-10-18', commit: '21695f3' },
      ],
      tests: ['BA5-gpu-atlas', 'BT-traffic-beams', 'TL2-traffic-light-range'],
      note: 'Off disables every GPU-only option at once.',
    },
    {
      id: 'trafficBeams', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'traffic beams',
      control: '[data-anim="traffic-beams"]', where: 'more', query: null,
      group: 'traffic', cost: 'recompile',
      owner: ['js/drive-anim.js', 'js/drive.js'],
      tests: [
        'BA5-gpu-atlas', 'BT-traffic-beams', 'node:tl-traffic-taper', 'node:traffic-beams',
      ],
      note: 'Per-frame GPU and a shader variant.',
    },
    {
      id: 'surfaceSheen', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'lit surface sheen',
      control: '[data-anim="surface-sheen"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js'],
      tests: ['node:barbicane-surfaceSheen'],
    },
    {
      id: 'lampPitch', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'lamp pitch',
      control: '[data-anim="lamp-pitch"]', where: 'more', query: null,
      group: 'own-lamp', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js'],
      tests: ['SD-scatter-table'],
    },
    {
      id: 'afs', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'AFS',
      control: '[data-anim="afs"]', where: 'more', query: null,
      group: 'own-lamp', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js'],
      tests: ['SD-scatter-table'],
    },
    {
      id: 'corneringLamps', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'cornering lamps',
      control: '[data-anim="cornering-lamps"]', where: 'more', query: null,
      group: 'own-lamp', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js'],
      tests: ['node:barbicane-corneringLamps'],
    },
    {
      id: 'fpsCounter', kind: 'profile', type: 'bool', values: null,
      default: true, label: 'FPS badge',
      defaultHistory: [
        { since: 0, value: false, date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: true, date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-anim="fps-counter"]', where: 'more', query: null,
      group: 'diagnostics', cost: 'free',
      owner: ['js/drive-anim.js'],
      tests: ['FG-fog', 'UX2-drive-ux', 'node:regress-node'],
    },
    {
      id: 'sceneDetails', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'scene details panel',
      control: '[data-anim="scene-details"]', where: 'more', query: null,
      group: 'diagnostics', cost: 'free',
      owner: ['js/drive-anim.js'],
      tests: ['OV-scene-details'],
    },
    {
      id: 'debugTimings', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'debug timings',
      control: '[data-anim="debug-timings"]', where: 'more', query: null,
      group: 'diagnostics', cost: 'free',
      owner: ['js/drive-anim.js'],
      tests: ['UX2-drive-ux'],
    },
    {
      id: 'gpuStages', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'GPU stage timings',
      control: '[data-anim="gpu-stages"]', where: 'more', query: null,
      group: 'diagnostics', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js', 'js/drive-three.js', 'js/drive-three-halo.js'],
      requires: [need('debugOn'), need('gpuOn')],
      tests: ['GST-gpu-stages'],
      note: 'GST (2026-11-27, halo-perf): every 8th frame waits for the GPU after each render stage (a 1-pixel read of a private 1x1 RGBA8 target) and the Debug timings readout shows each stage\'s median wall ms over the last 10 probes: air table, crest map, halo (prep, shadow maps, screen, polar, uniforms), scene, cones, objects, compose, glare, final. Safari has no GPU timer queries, so wall time to a forced finish is the measure on the phone. Probe frames run slower (stages cannot overlap). Probing inserts reads only, so frames are byte-identical on and off (tests/regress/GST-gpu-stages.js). CPU renderer: ignored, the line says GPU renderer only.',
    },
    {
      id: 'dynamicResolution', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'dynamic resolution',
      control: '[data-anim="dynamic-resolution"]', where: 'more', query: null,
      group: 'performance', cost: 'free',
      owner: ['js/drive-anim.js'],
      tests: ['node:option-rebuild'],
    },
    {
      id: 'frameTargetMs', kind: 'profile', type: 'int', values: null,
      default: 33, label: 'frame target (ms)',
      control: 'none', where: 'none', query: null,
      group: 'performance', cost: 'free',
      owner: ['js/drive-anim.js'],
      requires: [need('dynResOn')],
      tests: ['node:barbicane-frameTargetMs'],
      note: 'Derived from minFps (RF.DriveAnim.fpsSettings); the old stored ms is mapped to the nearest minFps at load.',
    },
    {
      id: 'streetLamps', kind: 'profile', type: 'enum', values: ['off', 'sodium', 'led'],
      default: 'sodium', label: 'street lamps',
      control: '[data-anim="street-lamps"]', where: 'more', query: null,
      group: 'street-lamps', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('tilesOrPass')],
      tests: ['PP-pass-parity', 'node:regress-node'],
    },
    {
      id: 'cline', kind: 'profile', type: 'enum', values: ['solid', 'broken'],
      default: 'solid', label: 'centre line',
      control: '[data-anim="cline"]', where: 'more', query: null,
      group: 'road', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      requires: [need('usRoad')],
      tests: ['node:barbicane-cline'],
    },
    {
      id: 'speed', kind: 'profile', type: 'int', values: { min: 0, max: 130, step: 1 },
      default: 50, label: 'speed (km/h)',
      control: '[data-anim="speed"]', where: 'toolbar', query: null,
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js'],
      tests: ['SPEED0-stop'],
      note: 'Quiet writes (no redraw) from the slider. 0 = stopped while traffic keeps moving (the benches step at 5 km/h when stopped). The game keeps its own 5-130 range.',
    },
    {
      id: 'oncoming', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'oncoming traffic',
      control: '[data-dv="oncoming"]', where: 'more', query: null,
      group: 'traffic', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/spec-ui.js'],
      tests: [
        'BA5-gpu-atlas', 'BT-traffic-beams', 'CD-controls-dedupe', 'OV-scene-details', 'PM-pass-mesh', 'SF1-car-silhouette', 'node:beam-atlas', 'node:regress-node', 'node:traffic-beams',
      ],
    },
    {
      id: 'preceding', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'preceding traffic',
      control: '[data-dv="preceding"]', where: 'more', query: null,
      group: 'traffic', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/spec-ui.js'],
      tests: [
        'BA5-gpu-atlas', 'BT-traffic-beams', 'CD-controls-dedupe', 'SF1-car-silhouette', 'node:regress-node',
      ],
    },
    {
      id: 'trafficMarkers', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'side marker lamps on traffic cars',
      control: '[data-dv="trafficMarkers"]', where: 'more', query: null,
      group: 'traffic', cost: 'scene-regenerate',
      owner: ['js/drive-scenes.js', 'js/drive-anim.js', 'js/drive.js', 'js/drive-three-models.js', 'js/drive-touge.js', 'js/spec-ui.js'],
      tests: ['node:le-chonk-markers'],
      note: 'le-chonk (backlog 5-M): traffic cars also carry ECE-style side markers — amber at the front corners, red at the rear — as small emitters. They join the glare veil (glareEmitter) but NOT the halo table (heads/tails only), so the 16-lamp halo cap is untouched. Off: cars are exactly as before (scene digest unchanged).',
    },
    {
      id: 'onDist', kind: 'profile', type: 'number', values: null,
      default: 80, label: 'oncoming distance (CPU still)',
      control: 'none', where: 'none', query: null,
      group: 'traffic', cost: 'cpu-still',
      owner: ['js/spec-ui.js'],
      tests: ['node:barbicane-onDist'],
      note: 'No control and no test found. Read only by the CPU still scene (spec-ui.js).',
    },
    {
      id: 'preDist', kind: 'profile', type: 'number', values: null,
      default: 50, label: 'preceding distance (CPU still)',
      control: 'none', where: 'none', query: null,
      group: 'traffic', cost: 'cpu-still',
      owner: ['js/spec-ui.js'],
      tests: ['node:barbicane-preDist'],
      note: 'No control and no test found. Read only by the CPU still scene (spec-ui.js).',
    },
    {
      id: 'onKcd', kind: 'profile', type: 'number', values: { min: 1, max: 500, step: 5 },
      default: 30, label: 'oncoming intensity (kcd)',
      control: 'Spec > Road sidebar row', where: 'sidebar', query: null,
      group: 'traffic', cost: 'free',
      owner: ['js/spec-ui.js', 'js/drive-anim.js'],
      requires: [need('manualMode')],
      tests: ['node:barbicane-onKcd'],
      note: 'Still used to build the template car lamps when not manual.',
    },
    {
      id: 'RL', kind: 'profile', type: 'number', values: { min: 0, max: 1000, step: 10 },
      default: 200, label: 'marking reflectivity RL',
      control: 'Spec > Road sidebar row', where: 'sidebar', query: null,
      group: 'surface', cost: 'free',
      owner: ['js/spec-ui.js'],
      tests: [
        'node:fog', 'node:pass-parity', 'node:regress-node', 'node:scatter', 'node:traffic-beams', 'node:wetness',
      ],
    },
    {
      id: 'ambient', kind: 'profile', type: 'enum', values: [0, 0.2, 5, 10000],   // 10000: noon, a daylight test setting (trees-road 11-29)
      default: 0, label: 'ambient light (lx)',
      control: '[data-anim="ambient"]', where: 'more', query: null,
      group: 'exposure', cost: 'free',
      owner: ['js/drive-anim.js', 'js/spec-ui.js'],
      tests: ['node:barbicane-ambient'],
    },
    {
      id: 'smooth', kind: 'profile', type: 'enum', values: ['sharp', 'smooth', 'soft'],
      default: 'smooth', label: 'beam smoothing',
      control: 'Spec > Road sidebar row', where: 'sidebar', query: null,
      group: 'own-lamp', cost: 'cpu-still',
      owner: ['js/spec-ui.js'],
      tests: ['node:barbicane-smooth'],
      note: 'No test found.',
    },
    {
      id: 'res', kind: 'profile', type: 'int', values: null,
      default: 640, label: 'still picture width',
      control: 'none', where: 'none', query: null,
      group: 'road', cost: 'cpu-still',
      owner: ['js/spec-ui.js'],
      tests: ['node:barbicane-res'],
      note: 'Width of the CPU still picture (spec-ui.js drawDrive). No control found.',
    },
    {
      id: 'fov', kind: 'profile', type: 'enum', values: [30, 45, 60, 75, 90],
      default: 60, label: 'view angle',
      control: '[data-dv="fov"]', where: 'more', query: null,
      group: 'view', cost: 'free',
      owner: ['js/spec-ui.js', 'js/drive-anim.js'],
      tests: ['DC-drive-controls'],
    },
    {
      id: 'leafyFoliage', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'leafy foliage',
      control: '[data-anim="leafy-foliage"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      ignoredWhen: [need('mountainPassScene'), need('cityScene')],
      tests: ['node:foliage'],
      note: 'Ignored on the pass and in the city.',
    },
    {
      id: 'detailedModels', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'detailed models',
      control: '[data-anim="detailed-models"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/drive-three-objects.js'],
      tests: [
        'PM-pass-mesh', 'PP-pass-parity', 'node:pass-parity', 'node:traffic-beams',
      ],
      note: 'Mesh cars, far tree cards and facade styles are GPU-only.',
    },
    {
      id: 'treeNear', kind: 'profile', type: 'enum', values: [128, 32, 0],
      default: 128, label: 'detailed trees (nearest)',
      control: null, where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js', 'js/drive-three-objects.js'],
      requires: [need('gpuOn')],
      tests: ['BEN-benchmark'],
      note: 'trees-road (11-28): how many of the nearest trees (within 140 m) are drawn as detailed branch-and-blob trees when detailed models or leafy foliage is on; the rest are far tree cards. 128 = the shipped D.Models.TREE_COUNT. 0 = every tree a card (the benchmark step "all tree cards"). GPU-only: the CPU picture has no tree cards and ignores it. No control yet (benchmark and saved states only).',
    },
    {
      id: 'treeStyle', kind: 'profile', type: 'enum', values: ['classic', 'natural'],
      default: 'classic', label: 'tree style',
      control: '[data-anim="tree-style"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-models.js', 'js/drive-three-objects.js', 'js/drive-three-models.js'],
      requires: [need('gpuOn')],
      tests: ['TS-tree-style'],
      note: 'trees-road (11-28): natural = broadleaf (tapered trunk, 3 limbs, a dome of 9 leaf clusters) and conifer (6 needle layers) in a ~65/35 mix (D.Models.SPECIES), leaf holes only near the outline, crown-shaped lighting; own far cards. Button "natural trees" (Scene > Objects). Applies where the tree cards do (detailed models or leafy foliage on, not the pass). GPU-only: the CPU picture keeps the classic trees. classic = the shipped trees, byte-identical.',
    },
    {
      id: 'treeWedges', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'conifer wedges',
      control: '[data-anim="tree-wedges"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-objects.js', 'js/drive-models.js'],
      requires: [need('gpuOn')],
      tests: ['TS-tree-style'],
      note: 'trees-road (11-29): natural trees only (treeStyle natural): conifer needle layers split into 4-5 wedges (36-72 degrees) with gaps; through a gap you see the far side of the layer, the trunk and the layers behind. The far cards are baked to match (wedges, see-through). GPU-only.',
    },
    {
      id: 'treeSeeThrough', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'see-through leaves',
      control: '[data-anim="tree-see-through"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-objects.js', 'js/drive-models.js'],
      requires: [need('gpuOn')],
      tests: ['TS-tree-style'],
      note: 'trees-road (11-29): natural trees only (treeStyle natural): leaf cells open more often toward the crown edge (none in the inner third), showing the far side of the cluster and what is behind. The far cards are baked to match (wedges, see-through). GPU-only.',
    },
    {
      id: 'treeTranslucency', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'leaf translucency',
      control: '[data-anim="tree-translucency"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-objects.js', 'js/drive-models.js'],
      requires: [need('gpuOn')],
      tests: ['TS-tree-style'],
      note: 'trees-road (11-29): natural trees only (treeStyle natural): lamps behind a leaf light it through at 40 %, inside the existing light loops (no extra lighting passes). The far cards are baked to match (wedges, see-through). GPU-only.',
    },
    {
      id: 'treeDist', kind: 'profile', type: 'enum', values: [140, 90, 60, 45, 30, 20],
      default: 140, label: '3D trees within (m)',
      control: '[data-anim="tree-dist"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js', 'js/drive-three-objects.js'],
      requires: [need('gpuOn')],
      tests: ['TS-tree-style'],
      note: 'trees-road (11-29): trees nearer than this are 3D, further ones far cards (the existing 8 m cross-fade). 140 = D.Models.TREE_DISTANCE, the shipped cut-off, so the default is unchanged; treeNear (count) still applies too. Phone bench: all cards saved 11 of 12.7 ms on the old phone.',
    },
    {
      id: 'undergrowth', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'natural undergrowth',
      control: '[data-anim="undergrowth"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-models.js', 'js/drive-three-objects.js'],
      requires: [need('gpuOn')],
      tests: ['TS-undergrowth'],
      note: 'trees-road (11-29): bushes (kit.bush) become 2-4 leafy clusters drawn like the natural trees; with leafy foliage the verge plants become a mix of bushes (45 %), a fern and a grass tuft (30 %) or three tufts (25 %), plus two tufts per plant within 60 m (D.Models.undergrowth). Ferns and tufts are one open funnel each, fronds and blades cut out in the shader. Built per frame in the GPU object pass from the existing plants, so the scene and its random stream do not change. The tree sub-toggles (see-through, translucency) apply to bushes too. Independent of tree style. GPU-only: the CPU picture keeps the blobs.',
    },
    {
      id: 'undergrowthSpread', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'undergrowth spread',
      control: '[data-anim="undergrowth-spread"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-models.js', 'js/drive-three-objects.js'],
      requires: [need('gpuOn')],
      tests: ['TS-undergrowth'],
      note: 'trees-road (11-29): natural undergrowth only: each verge plant also scatters 3 plants (bush 40 %, fern 35 %, tuft 25 %) past the verge, inside a band that widens with distance from the car (1.5 m beside it, 10 m from ~28 m on), smaller near the band edge so it does not pop; plants outside the view are not built. GPU-only.',
    },
    {
      id: 'shadeOnce', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'shade once (depth pre-pass)',
      control: '[data-anim="shade-once"]', where: 'more', query: null,
      group: 'performance', cost: 'per-frame-gpu',
      owner: ['js/drive-three-objects.js', 'js/drive-three.js'],
      requires: [need('gpuOn')],
      tests: ['TS-shade-once'],
      note: 'trees-road step 3 (11-29), a measurement spike: the object pass first traces every object for depth only (no lighting) into its own target, then draws as usual but a fragment behind the nearest object quits before its lighting, so each covered pixel is lit once instead of once per overlapping object (about 10 layers per pixel in a dense forest). Traces twice, lights once. Same picture. Flat roads only (the mountain pass keeps the plain path); mesh cars stay out of the pre-pass. GPU-only.',
    },
    {
      id: 'underCards', kind: 'profile', type: 'enum', values: [0, 90, 60, 45, 30, 20],
      default: 0, label: 'plant cards past (m)',
      control: '[data-anim="under-cards"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-models.js', 'js/drive-three-objects.js', 'js/drive-anim.js'],
      requires: [need('gpuOn')],
      tests: ['TS-undergrowth'],
      note: 'trees-road (11-29): natural undergrowth only; 0 = off (all plants 3D, unchanged). On: every bush, fern and tuft becomes a flat card (pre-baked atlas, 3 bush / 2 fern / 2 tuft shapes x 8 views, D.Models.bakeUnderCards) when it is a spread plant (behind the front row) or a front-row plant further than this, with a 4 m dithered cross-fade. GPU-only.',
    },
    {
      id: 'groundGrass', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'ground grass',
      control: '[data-anim="ground-grass"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-shaders.js', 'js/drive-three.js'],
      requires: [need('gpuOn')],
      tests: ['TS-undergrowth'],
      note: 'trees-road (11-29): the GPU flat ground draws grass past the gravel verge: a ragged strip 1.5-4.5 m wide fading into the outer material (leaf litter in the forest), or all of it where the outer material is grass; patchy clumps and fine blade streaks near the car. A splice (withGroundGrass) over the lit outer surface, no extra lighting. The pass ribbon and the CPU picture are unchanged.',
    },
    {
      id: 'trafficRange', kind: 'profile', type: 'enum', values: [160, 230, 250, 400, 600, 800],
      default: 250, label: 'traffic range',
      defaultHistory: [
        { since: 0, value: 400, date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: 250, date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-anim="traffic-range"]', where: 'more', query: null,
      group: 'traffic', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      tests: ['DC-drive-controls'],
    },
    {
      id: 'trafficLightRange', kind: 'profile', type: 'enum', values: ['150', '160', '250', '400', 'cars'],
      default: '250', label: 'traffic light range',
      defaultHistory: [
        { since: 0, value: '150', date: '2026-10-29', commit: '78fe76a' },   // the default at 78fe76a (tests/pinned-defaults.js)
        { since: 4, value: '250', date: '2026-10-29', commit: '5dadaa7' },   // OHQ/UI (10-29): owner's new defaults (oncoming scatter medium + UI pass); 5dadaa7 = the commit this change sits on
      ],
      control: '[data-anim="traffic-light-range"]', where: 'more', query: null,
      group: 'traffic', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js'],
      requires: [need('trafficBeamsLight')],
      tests: ['TL2-traffic-light-range'],
      note: 'Normalised at load: unknown stored values become 150 (TL2).',
    },
    {
      id: 'trafficNearest', kind: 'profile', type: 'enum', values: ['8', '16', '32'],
      default: '8', label: 'nearest cars with traffic light',
      control: '[data-anim="traffic-nearest"]', where: 'more', query: null,
      group: 'traffic', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js'],
      requires: [need('trafficBeamsLight')],
      tests: ['TL2-traffic-light-range'],
      note: 'Normalised at load: unknown stored values become 8 (TL2).',
    },
    {
      id: 'simCeiling', kind: 'profile', type: 'enum', values: ['low', 'medium', 'high', 'ultra', 'native'],
      default: 'high', label: 'resolution ceiling',
      control: '[data-anim="resolution"]', where: 'more', query: null,
      group: 'performance', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      tests: ['node:barbicane-simCeiling'],
      note: 'low 640, medium 960, high 1600, ultra 2560, native up to 3840.',
    },
    {
      id: 'minFps', kind: 'profile', type: 'enum', values: [20, 30, 45, 60],
      default: 30, label: 'minimum frame rate',
      control: '[data-anim="min-fps"]', where: 'more', query: null,
      group: 'performance', cost: 'free',
      owner: ['js/drive-anim.js'],
      requires: [need('dynResOn')],
      tests: ['node:barbicane-minFps'],
      note: 'Written together with frameTargetMs.',
    },
    {
      id: 'samples', kind: 'profile', type: 'enum', values: ['1', '2', 'auto'],
      default: '1', label: 'supersampling',
      control: '[data-dv="samples"]', where: 'more', query: null,
      group: 'performance', cost: 'per-frame-gpu',
      owner: ['js/drive-anim.js'],
      tests: ['node:barbicane-samples'],
      note: 'Objects trace cost x4 at 2.',
    },
    {
      id: 'haloWidthStep', kind: 'profile', type: 'enum', values: ['off', '1', '0.5', '0.25'],
      default: 'off', label: 'halo width-driven samples',
      control: '[data-dv="haloWidthStep"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'table-rebuild',
      owner: ['js/spec-ui.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      tests: ['node:halo-width-step'],
      note: 'minimax: each bin gets a sample count from its own width, so the samples spread evenly in depth (the shipped six are log-spaced, which leaves far bins sampled metres apart). 1 m, 0.5 m or 0.25 m: more samples, a slower table. Off by default. Mutually exclusive with crossing refinement (P1c wins when both are on).',
    },
    {
      id: 'trafficSubTick', kind: 'profile', type: 'enum', values: ['off', 'on'],
      default: 'off', label: 'traffic sub-tick interpolation',
      control: '[data-dv="trafficSubTick"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'free',
      owner: ['js/spec-ui.js', 'js/drive-anim.js'],
      requires: [],
      tests: ['node:traffic-subtick'],
      note: 'The traffic is stepped at 20 Hz (IDM.dt = 0.05 s), so the drawn cars - and the oncoming scatter table built from their lamp positions - jump every 0.05 s: a staircase at 20 Hz, whatever the closing speed. With this on, the drawn pose is interpolated between the last two steps; the simulation stays on the 20 Hz tick, so the physics is unchanged.',
    },
    // ---- saved options that DV_DEF does not declare, derived dropdowns, session and game state (never added to DV_DEF)
    {
      id: 'wetness', kind: 'extra', type: 'number', values: { min: 0, max: 1, step: 'cycles 0 / 0.3 / 0.6 / 1 (dry, damp, wet, standing)' },
      default: undefined, label: 'road: dry / damp / wet',
      control: '[data-dv="wetness"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/drive.js'],
      tests: [
        'CD-controls-dedupe', 'FG-fog', 'WT-wetness', 'node:wetness',
      ],
      note: 'Absent until the first click; clamped to 0..1 at load; readers use RF.Drive.wetnessOf and tolerate undefined. The minigame leaves it behind (H1, fixed on this base by the overlay).',
    },
    {
      id: 'cabinWetnessSlider', kind: 'extra', type: 'bool', values: null,
      default: undefined, label: 'wetness slider (continuous 0-1 with damp/wet/standing-water marks)',
      control: '[data-anim="cabinWetnessSlider"]', where: 'more', query: null,
      group: 'surface', cost: 'free',
      owner: ['js/spec-ui.js', 'js/drive-anim.js'],
      requires: [],
      tests: [],
      note: 'ayrton (11-04, Anya §7): replaces the dry/damp/wet/standing cycle button with a continuous 0-1 range slider. Detents at damp (0.3), wet (0.6) and standing (1.0) per Anya §7 (c=W²: 0.09/0.36/1.0; measured in-mask 1.45×/2.20×/3.09×, nemo job 34da). Same wetness option key; the legacy wet boolean mirror stays in sync. Default OFF: cycle button as before.'
    },
    {
      id: 'deerBehaviour', kind: 'extra', type: 'bool', values: null,
      default: undefined, label: 'deer behaviour',
      control: '[data-anim="deer-behaviour"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      tests: ['node:pass-parity', 'node:traffic-beams'],
      note: 'Undefined means "on when detailed models are on" (RF.Drive.Models.deerEnabled).',
    },
    {
      id: 'ownLow', kind: 'extra', type: 'text', values: null,
      default: undefined, label: 'own low beam',
      control: '[data-anim="own-low"]', where: 'more', query: null,
      group: 'own-lamp', cost: 'table-rebuild',
      owner: ['js/drive-anim.js'],
      tests: ['BA-beam-library-gpu'],
      note: '\'design\', or a library beam id; undefined = \'design\'.',
    },
    {
      id: 'ownHigh', kind: 'extra', type: 'text', values: null,
      default: undefined, label: 'own high beam',
      control: '[data-anim="own-high"]', where: 'more', query: null,
      group: 'own-lamp', cost: 'table-rebuild',
      owner: ['js/drive-anim.js'],
      tests: ['SF1-car-silhouette'],
      note: '\'generic\', or a library beam id; undefined = \'generic\'.',
    },
    {
      id: 'scatterTableSteps', kind: 'extra', type: 'number', values: null,
      default: undefined, label: 'table steps override (tests only)',
      control: 'none', where: 'none', query: null,
      group: 'internal', cost: 'table-rebuild',
      owner: ['js/drive-anim.js'],
      tests: ['SD-scatter-table', 'SF1-car-silhouette'],
      note: 'No writer in js/; set only by tests (NE-state-leak, SD-scatter-table).',
    },
    {
      id: 'view', kind: 'extra', type: 'enum', values: ['anim', 'still'],
      default: undefined, label: 'drive view mode',
      control: 'none', where: 'none', query: null,
      group: 'internal', cost: 'free',
      owner: ['js/spec-ui.js'],
      tests: [],
      note: 'Stored \'still\' or \'static\' is rewritten to \'anim\' (and playing false) at load.',
    },
    {
      id: 'pedStop', kind: 'extra', type: 'bool', values: null,
      default: undefined, label: 'pedestrians stop traffic (test control)',
      control: 'none', where: 'none', query: null,
      group: 'internal', cost: 'free',
      owner: ['js/drive-anim.js'],
      tests: [],
      note: 'Undefined = true; set only by tests.',
    },
    {
      id: 'lampRule', kind: 'extra', type: 'enum', values: ['urban-only', 'all', 'sparse', 'off'],
      default: undefined, label: 'where street lamps stand (test control)',
      control: 'none', where: 'none', query: null,
      group: 'internal', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js'],
      tests: ['node:tile-options'],
      note: 'Undefined = \'urban-only\'; set only by tests (tile-options).',
    },
    {
      id: 'airLevel', kind: 'derived', type: 'enum', values: ['off', 'baseline', 'low', 'medium', 'high', 'max', 'custom'],
      default: undefined, label: 'air beam level',
      control: '[data-dv="airLevel"]', where: 'more', query: null,
      group: 'air', cost: 'table-rebuild',
      owner: [],
      bundle: ['scatter', 'scatterMode', 'scatterQuality', 'scatterRes', 'scatterBlur', 'scatterCache', 'scatterCycle', 'scatterNearFadeRange', 'scatterNearBias', 'visibility'],
      tests: [],
      note: 'Never stored. Picking a level writes the bundle (RF.Drive.airLevelBundle); the shown value is RF.Drive.airLevelOf(o), custom when hand-edited.',
    },
    {
      id: 'haloQuality', kind: 'derived', type: 'enum', values: ['low', 'medium', 'high', 'xhigh', 'max', 'custom'],
      default: undefined, label: 'oncoming scatter quality',
      control: '[data-dv="haloQuality"]', where: 'more', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: [],
      bundle: ['haloCars', 'haloBins', 'haloDiv', 'haloJitter', 'haloJitterAmount', 'haloBlur', 'haloDepthBlur', 'haloPolar', 'haloPolarBand', 'haloNearSub', 'haloConePass', 'haloConeAngle', 'trafficShadows', 'shadowRes', 'trafficShadowRoad', 'trafficShadowObjects', 'trafficShadowSoft', 'scatterCull', 'scatterCullEps', 'crestOcclusion', 'haloRange', 'trafficRange', 'trafficLightRange'],
      tests: [],
      note: 'Never stored. Picking a level writes the bundle (RF.Drive.haloLevelBundle, one save); the shown value is RF.Drive.haloLevelOf(o). It never sets trafficHalo (the on/off) or haloGain, and ignores the three range keys when matching (the range row is its own knob).',
    },
    {
      id: 'haloRangeRow', kind: 'derived', type: 'enum', values: ['160', '250', '400', '800', 'custom'],
      default: undefined, label: 'oncoming range',
      control: '[data-dv="haloRangeRow"]', where: 'more', query: null,
      group: 'halo', cost: 'scene-regenerate',
      owner: [],
      bundle: ['trafficRange', 'trafficLightRange', 'haloRange'],
      tests: [],
      note: 'Never stored. Sets car spawn, their road light and the oncoming scatter range together (800 = spawn 800, light as far as cars spawn, scatter 400). custom when the three differ from every row.',
    },
    {
      id: 'high', kind: 'session', type: 'enum', values: ['off', 'on', 'auto'],
      default: 'off', label: 'high beam (H key)',
      control: '[data-anim="high-beam"]', where: 'more', query: null,
      group: 'own-lamp', cost: 'table-rebuild',
      owner: [],
      tests: [],
      note: 'V.high / V.highMode in drive-anim.js: session only, not saved, reset on every reload. Changes the beam table, so it is part of the prepare key.',
    },
    {
      id: 'gameOptions', kind: 'game', type: 'list', values: null,
      default: undefined, label: 'minigame overlay',
      control: 'none', where: 'none', query: null,
      group: 'internal', cost: 'scene-regenerate',
      owner: [],
      tests: [],
      note: 'st.gameOptions in drive-anim.js: the minigame overlay (mountainPass, scene, tiles, wild, seed, speed, wetness, people, animals, ...). Never saved; dropped on exit (game-options-leak fix).',
    },
    {
      id: 'qualityGovernor', kind: 'profile', type: 'enum', values: ['off', 'on'],
      default: 'off', label: 'quality governor',
      control: '[data-anim="quality-governor"]', where: 'more', query: null,
      group: 'performance', cost: 'free',
      owner: ['js/drive-anim.js', 'js/spec-ui.js', 'js/drive-layout.js'],
      requires: [],
      tests: ['node:frenchie-quality-governor'],
      note: 'frenchie (backlog 3-P): when frames run slower than the min-fps target, shed per-frame features step by step (near-lamp sub-passes, supersampling, cone pass, shadow softening and count, blurs, sheen, shadow-map size) and restore them with headroom, same governor shape as dynamic resolution. The shed values are applied per frame in prepare() (so every cache key sees them) and restored afterwards — your own settings are untouched; while a shed is active, changes to a shed key are overridden until it lifts. Off (default) changes nothing. Scope: frenchie/S3P-SCOPE.md. While a shed is active the picture is NOT reproducible (the level follows the frame-time EMA), so treat shed frames as approximate. Shedding order: supersampling first, the halo near-field sub-pass (haloNearSub) LAST (minimax F4).',
    },
    {
      id: 'distanceLod', kind: 'profile', type: 'enum', values: ['off', 'low', 'medium', 'high'],
      default: 'off', label: 'distance LOD',
      control: '[data-anim="distance-lod"]', where: 'more', query: null,
      group: 'performance', cost: 'free',
      owner: ['js/drive-anim.js', 'js/spec-ui.js', 'js/drive-layout.js'],
      requires: [],
      tests: ['node:frenchie-distance-lod'],
      note: 'frenchie (backlog 3 "level of detail by distance"): cap the distance-detail knobs to a fixed profile — scatterRange 100/80/50, trafficRange 230/160/160, scatterCullEps x4/x16/x64, haloCars 4/2/1 for low/medium/high. haloRange and haloBins are deliberately NOT capped (minimax F2/F2b, measured 11-01: the sample ladder is rebuilt from the range/bin count, so either re-phases the halo 3-16x — the halo cost is LOD-ed via the car count instead, which moves no sample). min() with your own values, so a lower setting you made always wins; applied per picture in prepare() (all cache keys see it). While a level is active, a knob edit is captured as the new base (minimax F5: it survives the lift, not destroyed). Off (default) changes nothing. Scope: frenchie/S3LOD-SCOPE.md.',
    },
    {
      id: 'dryStreaks', kind: 'profile', type: 'bool',
      default: false, label: 'dry-pavement streaks',
      control: '[data-dv="dryStreaks"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/drive-anim.js', 'js/drive-three.js', 'js/spec-ui.js', 'js/drive-layout.js'],
      requires: [],
      tests: ['node:frenchie-dry-streaks'],
      note: 'frenchie (Anya 10-31, IRL note: even dry pavement can be reflective enough for streaks): with wetSheen on, the streak/reflection weight uses max(wetness, 0.25) instead of wetness — CPU (drive.js streak sites + wetVeil) and GPU (the wetness uniform, which feeds only the ground shader\'s two streak terms) both. Road darkening/grain keep the true wetness. Off (default) = wetEff === wetness = byte-identical. Dry floor 0.25 is a starting point — Anya\'s call.',
    },
    {
      id: 'heatShimmer', kind: 'profile', type: 'enum', values: ['off', 'low', 'high'],
      default: 'off', label: 'heat shimmer',
      control: '[data-anim="heat-shimmer"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/drive-three-shaders.js', 'js/drive-three.js', 'js/drive-anim.js', 'js/spec-ui.js', 'js/drive-layout.js'],
      requires: [],
      tests: ['node:frenchie-heat-shimmer'],
      note: 'frenchie (backlog "Far, maybe never" -> ACTIVE per Anya 10-31; GPU ONLY per Anya 10-31: the CPU renderer is a legacy fallback and ignores it): grazing-angle LATERAL wobble of the far road in the ground shader (ray.y; screen.x is lateral in this shader), scrolling slowly with time (uniforms shimmerAmp/shimmerT; cell hash argument shimmerT*1.5 so cells do not re-randomise every frame); low 0.0008 / high 0.0025 rad. Applied only when on - OFF keeps the shipped shader text byte-for-byte (pinned by the test). Night scenes are dark near the horizon so expect little there. Scope: frenchie/HEAT-SHIMMER-SCOPE.md.',
    },
    {
      id: 'signalConesOn', kind: 'profile', type: 'bool',
      default: false, label: 'signal cones',
      control: '[data-dv="signalConesOn"]', where: 'more', query: null,
      group: 'traffic', cost: 'scene-regenerate',
      owner: ['js/drive-scenes.js', 'js/drive-anim.js', 'js/spec-ui.js', 'js/drive-layout.js'],
      requires: [],
      tests: ['node:frenchie-signal-cones'],
      note: 'frenchie (backlog 5 "4-way signals with side-profile cones", taken over from nemotron, re-scoped per qwen REVIEW-signal-cones.md): adds a side-profile visor to each signal head (K.signal cone arg) so heads read from the side. The lit lamp already feeds the glare/veil path (drive.js glareEmitter) — unchanged, no double-count. Volumetric cone in haze ships too: with lampCone on and mist, the cone pass draws a second pass for lit signal heads with a 15 deg half-angle table around the face normal (signalDist in lamp-dist.js). GPU/CPU both build the same geometry; the cone pass itself stays street-only. Off (default) = byte-identical.',
    },
    {
      id: 'trafficLighting', kind: 'profile', type: 'enum',
      values: ['off', 'sodium-urban', 'led-urban', 'sodium-all', 'led-sparse', 'no-lamps'],
      default: 'off', label: 'traffic lighting',
      control: '[data-dv="trafficLighting"]', where: 'more', query: null,
      group: 'street-lamps', cost: 'scene-regenerate',
      owner: ['js/options-registry.js', 'js/spec-ui.js', 'js/drive-layout.js'],
      requires: [],
      tests: ['node:frenchie-traffic-lighting'],
      note: 'frenchie (backlog 5 "Traffic-lighting presets"): one dropdown that applies a street-lighting preset by writing the existing knobs (streetLamps/lampClass/lampRule, see TRAFFIC_LIGHTING). off (default) writes nothing and leaves the individual controls alone; changing a knob by hand re-syncs this select to off. The scene rebuilds via the underlying knobs.',
    },
    {
      id: 'roadSurfaces', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'road surfaces (per-surface smoothness physics)',
      control: '[data-dv="roadSurfaces"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/options-registry.js', 'js/drive.js', 'js/drive-anim.js', 'js/drive-three.js', 'js/drive-three-shaders.js', 'js/drive-three-halo.js', 'js/spec-ui.js', 'js/drive-layout.js'],
      requires: [],
      tests: ['node:frenchie-road-surfaces'],
      note: 'frenchie (Anya item 4; nemo/ROAD-SURFACES.md §7 RESOLVED 11-04 22:23Z): OFF = byte-identical. ON + roadSurface != stock: smoothness s drives k(s)=0.4+0.6s on the landed c(W)=W^2 wetBounce weight and the dryStreaks floor d0*s (d0=0.10). Visual textures are the le-chonk lane; sheen unification is a separate kit.'
    },
    {
      id: 'roadSurface', kind: 'profile', type: 'enum', values: ['stock', 'fresh', 'old', 'concrete', 'tar-snake'],
      default: 'stock', label: 'road surface',
      control: '[data-dv="roadSurface"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/options-registry.js', 'js/drive.js', 'js/drive-anim.js', 'js/drive-three.js', 'js/drive-three-shaders.js', 'js/drive-three-halo.js', 'js/spec-ui.js', 'js/drive-layout.js'],
      requires: [need('roadSurfacesOn')],
      tests: ['node:frenchie-road-surfaces'],
      note: 'frenchie (ROAD-SURFACES §2/§7.5): surface for the scene road while roadSurfaces is ON; stock = today implicit asphalt (k=1, 0.25 floor). s: fresh 0.35, old 0.22, concrete 0.30, tar-snake 0.50.'
    },
    {
      id: 'wetBouncePlane', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'bounce off the local road plane (crest fix)',
      control: '[data-dv="wetBouncePlane"]', where: 'more', query: null,
      group: 'air', cost: 'table-rebuild',
      owner: ['js/options-registry.js', 'js/drive.js', 'js/drive-anim.js', 'js/drive-touge.js', 'js/drive-three.js', 'js/drive-three-shaders.js', 'js/drive-three-halo.js', 'js/spec-ui.js'],
      requires: [need('wetBounceOn')],
      tests: ['node:frenchie-crest-bounce'],
      note: 'frenchie (Anya crest bug; Ladder A green-lit by council 84cb 11-05, Anya ruling 7edc): OFF = shipped mirror (flat z=0 plane), byte-identical. ON: the wet-bounce/wetVeil mirrors reflect about the LOCAL ROAD PLANE at each lamp road-contact point, lampM′ = L - 2((L-C).n)n with n = A.surface normal (full grade+bank), instead of z -> -z about z=0; GPU own-lamp mirror computed in world frame after worldFromCar (nicholl FINDING 1). Flat road degenerates exactly to the shipped mirror. Valley-bottom residual documented; Ladder B (per-bounce-point) deferred.'
    },
    {
      id: 'wetBounce', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'wet-road bounce (own beam mirrored into the fog)',
      control: '[data-dv="wetBounce"]', where: 'more', query: null,
      group: 'air', cost: 'table-rebuild',
      owner: ['js/drive.js', 'js/drive-anim.js', 'js/drive-three.js', 'js/drive-three-shaders.js', 'js/spec-ui.js'],
      requires: [],
      tests: ['node:frenchie-wet-bounce'],
      note: 'frenchie (backlog 5, 4-O wet-road bounce; Anya opt-in 11-01): mirrors the own lamps in the road plane and marches them with the grazing-Fresnel weight (the same law as the wetVeil mirrorOf). Measured weak: ~0.2% of the scatter light at haze-3km/wet-0.4, only visible in dense fog on a wet road (frenchie/WET-BOUNCE-PROTO.md). Conservation caveat: the direct own-beam term is NOT attenuated by the road, so in fog the bounce adds energy the road also intercepted (bounded by Fresnel <= wetness).'
    },
    {
      id: 'haloConeEqui', kind: 'profile', type: 'enum', values: ['off', 'on'],
      default: 'off', label: 'cone-clipped equiangular halo',
      control: '[data-dv="haloConeEqui"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'table-rebuild',
      owner: ['js/options-registry.js', 'js/spec-ui.js', 'js/drive-anim.js', 'js/drive-three-halo.js', 'js/drive-three.js', 'js/drive.js'],
      requires: [need('air'), need('haloOn')],
      ignoredWhen: [need('crossingRefineOn')],
      tests: ['node:frenchie-halo-cone-equi'],
      note: 'frenchie (B6, handoff section 5/6): the oncoming table march clips each lamp bin to its beam cone (the same planes the cull and the CP pass use, drive-three-halo-cull.js coneClip) and samples equiangularly about the lamp inside the clipped interval (Kulla & Fajardo: ds/r^2 = dtheta/h), so every sample lands in lit air and the 1/r^2 peak is resolved; CPU twin in drive.js trafficHalo. OFF = the shipped 6-step log ladder, byte-identical. With haloCrossingRefine on the refinement wins (ignoredWhen); with haloLampWin / haloWidthStep / haloJitter on this schedule replaces them (forced off at build).'
    },
    {
      id: 'endlessDetails', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'endless road details panel',
      control: '[data-anim="endless-details"]', where: 'more', query: null,
      group: 'diagnostics', cost: 'free',
      owner: ['js/drive-anim.js'],
      tests: ['node:endless-details'],
    },
    {
      id: 'cabinGaugeLight', kind: 'profile', type: 'enum', values: ['off', 'dim', 'normal', 'bright'],
      default: 'off', label: 'gauge backlight (miata photo cabin)',
      control: '[data-anim="cabinGaugeLight"]', where: 'more', query: null,
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js', 'js/cabin-miata.js'],
      requires: [need('cabinView'), need('cabinMiata')],
      tests: ['node:cabin-miata'],
      note: "Anya 11-08 (photo NA Miata cabin): backlight for the code-drawn gauges of cabinStyle 'miata' — self-lit warm-white markings and orange-red needles at 0.35 / 0.65 / 1 strength, plus a faint radio LCD and hazard-button glow. Off (default): the gauges are lit only by the cabin light level, like the rest of the photo. Overlay only, no render change; the other cabin styles ignore it.",
    },
    {
      id: 'cabinZoom', kind: 'profile', type: 'number', values: { min: 0.5, max: 2, step: 0.05 },
      default: 1, label: 'cabin zoom (debug, miata photo cabin)',
      control: '[data-anim="cabinZoom"]', where: 'more', query: null,
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js', 'js/cabin-miata.js'],
      requires: [need('cabinView'), need('cabinMiata')],
      tests: ['node:cabin-miata'],
      note: "Anya 11-08 (debug for now): multiplies the photo cabin's view-angle zoom (frameFor in js/cabin-miata.js). 1 (default) = the zoom the view angle gives, so the default picture is unchanged. Zooming out stops where the photo would no longer cover the canvas. Overlay only, no render change; the other cabin styles ignore it.",
    },
    {
      id: 'cabinOffsetX', kind: 'profile', type: 'number', values: { min: -0.5, max: 0.5, step: 0.001 },
      default: 0, label: 'cabin offset x (miata photo cabin, fraction of the canvas width)',
      control: '[data-anim="cabinOffsetX"]', where: 'more', query: null,
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js', 'js/cabin-miata.js'],
      requires: [need('cabinView'), need('cabinMiata')],
      tests: ['node:cabin-miata'],
      note: "Anya 11-08: hand placement of the photo cabin, set by dragging it (the 'move cabin' unlock) or the -/+ nudges (0.002) in the drive extras; added to the framing before the edge clamp (frameFor in js/cabin-miata.js). 0 (default) = no shift. Read the tuned value off the readout and copy it into the image descriptor. Overlay only, no render change.",
    },
    {
      id: 'cabinOffsetY', kind: 'profile', type: 'number', values: { min: -0.5, max: 0.5, step: 0.001 },
      default: 0, label: 'cabin offset y (miata photo cabin, fraction of the canvas height)',
      control: '[data-anim="cabinOffsetY"]', where: 'more', query: null,
      group: 'view', cost: 'free',
      owner: ['js/drive-anim.js', 'js/cabin-miata.js'],
      requires: [need('cabinView'), need('cabinMiata')],
      tests: ['node:cabin-miata'],
      note: "Anya 11-08: hand placement of the photo cabin, set by dragging it (the 'move cabin' unlock) or the -/+ nudges (0.002) in the drive extras; added to the framing before the edge clamp (frameFor in js/cabin-miata.js). 0 (default) = no shift. Read the tuned value off the readout and copy it into the image descriptor. Overlay only, no render change.",
    },
    {
      id: 'ribbonCache', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'ribbon cache (mountain pass road mesh)',
      control: 'none', where: 'none', query: null,
      group: 'performance', cost: 'free',
      owner: ['js/drive-touge-three.js', 'js/drive-three.js', 'js/drive-anim.js'],
      requires: [need('gpu')],
      tests: ['BEN-benchmark'],
      note: "RC (claude 11-28, halo-perf): GPU renderer, 3D route scenes. The road ribbon (191 rows x 11 points) is rebuilt from the route every frame because each point is measured from the moving car. On: each row is built once in a fixed frame and moved with the car per frame (rotate + shift); only rows scrolling in are built, two rows per frame are rebuilt fresh as a check and any mismatch over 1 cm drops the cache. Same picture to float rounding, so default off (not byte-identical). Benchmark step only for now (no control). Counters: globalThis.SL_RIBBON.",
    },
    {
      id: 'haloFarStagger', kind: 'profile', type: 'enum', values: ['off', '2', '3', '4', '6', '8', 't50', 't100', 't200'],
      default: 'off', label: 'far lamp stagger',
      control: '[data-dv="haloFarStagger"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/options-registry.js', 'js/spec-ui.js', 'js/drive-anim.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      ignoredWhen: [need('momentM2'), need('taaOnFar')],
      tests: ['FS-far-stagger'],
      note: 'halo-temporal (FS): staggered updates for far oncoming lamps (the cached-shadow-map pattern). Cars past haloFarFrom go into 2 to 8 groups (t50 / t100 / t200: time mode, the group count follows the frame time so a far table is at most about 50 / 100 / 200 ms old on any device; 1 group = off), each with its own table, redrawn in turn (one group a frame) and added to the fresh near-lamp table before the blur and running totals. A far lamp is exact but up to 1 or 2 frames old; nothing is blended across frames, so no ghost trails. A group is redrawn at once when its cars change or one jumps (scrub, load); everything resets when the table, fog or view changes. Lamps the cone pass or a polar table shares are always fresh. It runs only with at least 4 far lamps (stops at 2 or fewer): below that the extra tables cost more than they save (old phone, mountain, one far car: +7 %). Off: the shipped loop, nothing allocated. GPU only (the CPU still has no stagger).',
    },
    {
      id: 'haloFarFrom', kind: 'profile', type: 'number', values: { min: 20, max: 150, step: 5 },
      default: 45, label: 'far lamp stagger from',
      control: '[data-anim="halo-far-from"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'free',
      owner: ['js/drive-anim.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn'), need('farStaggerOn')],
      tests: ['FS-far-stagger'],
      note: 'halo-temporal (FS): the distance (m, a car\'s nearest lamp to the eye) past which far lamp stagger takes a car; 5 m of hysteresis each side so a car near the line does not flip.',
    },
    {
      id: 'haloTaa', kind: 'profile', type: 'enum', values: ['off', '2', '3', '4'],
      default: 'off', label: 'halo TAA',
      control: '[data-dv="haloTaa"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/options-registry.js', 'js/spec-ui.js', 'js/drive-anim.js', 'js/drive-three-halo.js', 'js/drive-three.js', 'js/drive-three-shaders.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      ignoredWhen: [need('momentM2')],
      tests: ['TAA-halo', 'node:halo-taa'],
      note: 'halo-taa (Anya 11-29: try it by eye on the phones): temporal accumulation of the oncoming scatter table. Each frame the table is built with a new sub-cell grid offset and a new log shift of the bin edges (haloTaaJitter), and the lookup averages the last 2 to 4 tables, each read with its own jitter undone. Aims at the bin lottery (the glow jumping as a car slides through its bin at low refine) and cell stairs. v1: no reprojection, so a moving glow trails by up to N-1 frames (near cars most); no anti-ghost clamp; the polar tables are ignored while it is on (single-frame, they flicker against it: Anya 11-29); far stagger is ignored while it is on; moment2 ignores it. The history drops on a table / bins / range / quality change, a scrub or load, or a frame with no table. The lookup does N times the reads. Off: nothing allocated, the HALO_TAA define unset (the shipped shader text). GPU only.',
    },
    {
      id: 'haloTaaJitter', kind: 'profile', type: 'enum', values: ['both', 'edges', 'grid'],
      default: 'both', label: 'halo TAA jitter',
      control: '[data-dv="haloTaaJitter"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'free',
      owner: ['js/spec-ui.js', 'js/drive-anim.js', 'js/drive-three-halo.js'],
      requires: [need('gpu'), need('air'), need('haloOn'), need('taaOn')],
      tests: ['TAA-halo'],
      note: 'halo-taa: what halo TAA moves each frame. edges: every bin edge shifted together (in log depth, within one bin), against the bin lottery. grid: the table cells shifted by a sub-cell offset, against cell stairs. both (default).',
    },
    {
      id: 'haloFarFine', kind: 'profile', type: 'enum', values: ['off', '1', '2'],
      default: 'off', label: 'far bins fine',
      control: '[data-dv="haloFarFine"]', where: 'halo-advanced', query: null,
      group: 'halo', cost: 'per-frame-gpu',
      owner: ['js/options-registry.js', 'js/spec-ui.js', 'js/drive-anim.js', 'js/drive-three-halo.js', 'js/drive-three.js', 'js/drive-three-shaders.js'],
      requires: [need('gpu'), need('air'), need('haloOn')],
      ignoredWhen: [need('momentM2')],
      tests: ['FF-far-fine', 'node:halo-taa'],
      note: 'halo-taa (FF, Anya 11-29: a low setting): the last 1 or 2 depth bins (the ones nearest the oncoming lamps, whose glow is small on screen and blobs up in coarse cells) are built at twice the table resolution (half the divisor), the rest at the table resolution. One texture: the fine tiles are packed after the coarse ones; the running total of a fine tile starts from the coarse bins read at its cell. The polar tables are off while it is on. Composes with TAA and far stagger. Off: the one-size table, unchanged. GPU only.',
    },
    {
      id: 'lampConeRes', kind: 'profile', type: 'enum', values: ['legacy', 'half', 'quarter', 'eighth'],
      default: 'legacy', label: 'cone res',
      control: '[data-dv="lampConeRes"]', where: 'more', query: null,
      group: 'street-lamps', cost: 'per-frame-gpu',
      owner: ['js/spec-ui.js', 'js/drive-three-lampcone.js', 'js/drive-three.js'],
      requires: [need('coneOn')],
      tests: ['LCR-lamp-cone-res'],
      note: "LCR (11-29): 'legacy' = the two full-screen cone passes (every pixel x 8 lamps x 8 steps, the object pass at the object target's size). half / quarter / eighth (per axis) = one mesh per street lamp (up to 24) drawn into a low-res glow image after the objects, then added to the ground and object layers with depth-aware upsampling. Signal cones stay on the legacy draw.",
    },
    {
      id: 'weather', kind: 'profile', type: 'enum', values: ['legacy', 'haze', 'light-mist', 'mist', 'fog', 'dense-fog', 'rain'],
      default: 'legacy', label: 'weather',
      control: '[data-dv="weather"]', where: 'more', query: null,
      group: 'air', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/spec-ui.js', 'js/drive-three.js', 'js/drive-three-lampcone.js'],
      requires: [],
      tests: ['WX-weather', 'node:weather'],
      note: "WX (11-29): a weather type sets visibility and the scattering phase together (drive.js WEATHER: vis, forward g, lidar ratio S -> weak back lobe). Read by the fog, our air beam and the lamp cones; the oncoming halo keeps the legacy phase until the APSF glow lands. 'legacy' = look.visibility + the old SCAT mix / cone HG 0.6, byte-identical. When set, it overrides the air visibility setting (hidden). Snow later.",
    },
    {
      id: 'apsfGlow', kind: 'profile', type: 'enum', values: ['off', '0.5', '1', '2'],
      default: 'off', label: 'APSF glow',
      control: '[data-dv="apsfGlow"]', where: 'more', query: null,
      group: 'street-lamps', cost: 'per-frame-gpu',
      owner: ['js/apsf.js', 'js/drive-three-lampcone.js', 'js/spec-ui.js'],
      requires: [need('coneOn'), need('coneLow')],
      tests: ['APSF-glow'],
      note: "APSF (11-29): the multiple-scatter glow of street lamps and lit signals (Narasimhan & Nayar CVPR 2003, js/apsf.js), drawn in the low-res cone pass. Values are its strength. ASSUMPTIONS (js/apsf.js header): net-flux normalisation, the twice-or-more scattered share 1 - e^-T (1 + T), isotropic sources (lumens / 4 pi). Only where T = sigma R > ~1 (fog and mist; haze only beyond ~1.3 km). Oncoming headlamps later.",
    },
    {
      id: 'distantLights', kind: 'profile', type: 'enum', values: ['off', 'on'],
      default: 'off', label: 'distant lights',
      control: '[data-dv="distantLights"]', where: 'more', query: null,
      group: 'air', cost: 'per-frame-gpu',
      owner: ['js/drive-three-town.js', 'js/drive-touge.js', 'js/drive-three.js', 'js/spec-ui.js'],
      requires: [need('passOnly')],
      tests: ['TOWN-lights', 'node:town'],
      note: "TOWN (11-30, Anya: the cliff is a void): ~1000 fixed town and farm lights 4-16 km out in the valley below the pass, in absolute route coordinates (RF.Touge.absPose), 2x2 px points behind the ribbon; brightness cd / d^2 x the air's extinction (clear air floored at 40 km). ASSUMPTIONS in the js/drive-three-town.js header. No sky glow yet.",
    },
    {
      id: 'crossSignals', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'cross signals',
      control: '[data-dv="crossSignals"]', where: 'more', query: null,
      group: 'traffic', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/spec-ui.js', 'js/drive-layout.js'],
      requires: [],
      tests: ['XSIG-cross-signals', 'node:cross-signals'],
      note: "XSIG (11-30, Anya: the side-facing signals are missing): a head per side road at each junction, facing down that road, on the opposite cycle (green while ours is red, amber its last 3 s). Right side road: on our signal pole, 2 m lower; left: its own pole. Joins the glare, the signal cones and signalLight like any lit head. Off (default) = no extra heads.",
    },
    {
      id: 'signalLight', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'signal light',
      control: '[data-dv="signalLight"]', where: 'more', query: null,
      group: 'traffic', cost: 'per-frame-gpu',
      owner: ['js/drive-three.js', 'js/drive-three-shaders.js', 'js/spec-ui.js'],
      requires: [],
      tests: ['XSIG-cross-signals'],
      note: "SIGLIGHT (11-30, Anya: signals should light their surroundings): the nearest 8 lit signal heads within 200 m light the ground and objects (shared shade()): 600 cd on axis (SIG_PEAK_CD), Gaussian beam sigma 15 deg about the face normal, the same as the signal cone and APSF. Behind the SIGLIGHT define, set only while on and a signal is lit (the shipped shader text otherwise). GPU only; flat and tile scenes (no signals on the pass).",
    },
    {
      id: 'wetGain', kind: 'profile', type: 'enum', values: [0.25, 0.5, 1, 2, 4, 8],
      default: 1, label: 'streak gain',
      control: '[data-dv="wetGain"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/drive-three.js', 'js/drive-three-shaders.js', 'js/spec-ui.js'],
      requires: [need('wetOn'), need('wetSheenOn')],
      tests: ['node:wet-tune', 'WTUNE-wet-tune'],
      note: 'WETTUNE (11-30, Anya: a wet sheen/streak gain setting): multiplies the wet streak only (the streak-only wetness weight, CPU and GPU), not the road darkening, wet bounce or veil. 1 = as computed.',
    },
    {
      id: 'wetAlong', kind: 'profile', type: 'enum', values: [0.03, 0.06, 0.1, 0.15, 0.25],
      default: 0.25, label: 'streak length (along roughness)',
      control: '[data-dv="wetAlong"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/drive-three.js', 'js/drive-three-shaders.js', 'js/spec-ui.js'],
      requires: [need('wetOn'), need('wetSheenOn')],
      tests: ['node:wet-tune', 'WTUNE-wet-tune'],
      note: 'WETTUNE (11-30): the GGX/Beckmann roughness along the view direction (WET_GGX.alongAlpha, shipped 0.25). Smaller = a smoother film: shorter streaks whose bright part sits nearer the mirror image instead of the pole base (NOTES STREAK-TOP). GGX streak model only.',
    },
    {
      id: 'wetAcross', kind: 'profile', type: 'enum', values: [0.02, 0.05, 0.08, 0.12],
      default: 0.05, label: 'streak width (across roughness)',
      control: '[data-dv="wetAcross"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/drive-three.js', 'js/drive-three-shaders.js', 'js/spec-ui.js'],
      requires: [need('wetOn'), need('wetSheenOn')],
      tests: ['node:wet-tune', 'WTUNE-wet-tune'],
      note: 'WETTUNE (11-30): the roughness across the view direction (WET_GGX.acrossAlpha, shipped 0.05). GGX streak model only.',
    },
    {
      id: 'wetTail', kind: 'profile', type: 'enum', values: ['ggx', 'beckmann'],
      default: 'ggx', label: 'streak tail',
      control: '[data-dv="wetTail"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/drive-three.js', 'js/drive-three-shaders.js', 'js/spec-ui.js'],
      requires: [need('wetOn'), need('wetSheenOn')],
      tests: ['node:wet-tune', 'WTUNE-wet-tune'],
      note: 'WETTUNE (11-30, Anya: the GGX tail falls off too slowly): ggx = the shipped power-law tail; beckmann = an anisotropic Beckmann distribution (Gaussian-like tail) with its Smith shadowing (Walter 2007 fit), same roughness values. GPU: behind the WETTUNE define, set only while a tuned value differs from the shipped ones.',
    },
    {
      id: 'streakLampPattern', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'streaks follow lamp light pattern',
      control: '[data-dv="streakLampPattern"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/drive-three.js', 'js/drive-three-shaders.js', 'js/spec-ui.js'],
      requires: [need('wetOn'), need('wetSheenOn')],
      tests: ['node:streak-occlusion', 'STRK-streak-pattern'],
      note: 'STREAKPAT (11-30, Anya: lamps project streaks in the wrong place): a street lamp\'s wet streak is scaled by its light distribution toward the road point (lampRoadF, the table the road lamp light already uses), not a flat cd. Far lamps lose most of their streak: a cutoff luminaire sends little light at shallow angles. Needs road lamp light = table; GPU only (the CPU picture has no lamp table). Behind the STREAKPAT define.',
    },
    {
      id: 'streakOcclusion', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'blocked streaks',
      control: '[data-dv="streakOcclusion"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/drive-three.js', 'js/spec-ui.js'],
      requires: [need('wetOn'), need('wetSheenOn')],
      tests: ['node:streak-occlusion', 'STRK-streak-pattern'],
      note: 'STREAKOCC (11-30): a reflection source (street lamp, car lamp, sign) whose light path to its ideal road mirror point is blocked by an object (tree, building, car) streaks nothing: one ray per source (D.streakBlocked), so the whole streak goes. Hits within 1.5 m of the source are ignored. CPU and GPU. Flat road plane; approximate on the pass ribbon (step 6).',
    },
    {
      id: 'wetVeilStreak', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'wet glare follows the streak',
      control: '[data-dv="wetVeilStreak"]', where: 'more', query: null,
      group: 'surface', cost: 'per-frame-gpu',
      owner: ['js/drive.js', 'js/drive-anim.js', 'js/drive-touge.js', 'js/spec-ui.js'],
      requires: [need('wetOn'), need('wetSheenOn'), need('wetVeilOn')],
      tests: ['node:veil-streak', 'VSTR-veil-streak'],
      note: 'VEILSTREAK (11-30, Anya: the wet glare is miscalculated and brighter streaks do not widen): with wet-road reflections in the glare veil on, each source\'s wet glare comes from the streak as drawn (D.streakGlare: a 32 x 11 grid of eye rays over the road, the shading\'s streak law with the tuned roughness, tail and gain, summed into 6 glare points) instead of one point at the ideal mirror image. Honours blocked streaks. Flat road plane; no fog on the reflected path (as the old mirror point). Off = the single mirror point.',
    },
    {
      id: 'meshTrees', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'mesh trees (prototype)',
      control: '[data-anim="mesh-trees"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-objects.js', 'js/drive-three-treemesh.js'],
      requires: [need('gpuOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 11-30): near trees (detailed models or leafy foliage) draw as one instanced triangle mesh (the natural broadleaf, variant 0, ~3k triangles) with depth from the vertices, so the GPU skips hidden pixels. Every near tree is the same broadleaf; solid leaves; hard cut to the far cards. Not on the pass. GPU-only.',
    },
    {
      id: 'meshTreeRate', kind: 'profile', type: 'number', values: { min: 1, max: 8, step: 0.5 },
      default: 1, label: 'forest tree density (prototype)',
      control: '[data-anim="mesh-tree-rate"]', where: 'more', query: null,
      group: 'scenery', cost: 'scene-regenerate',
      owner: ['js/drive-anim.js', 'js/drive-scenes.js'],
      requires: [],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 11-30): multiplies the forest roadside tree count (SCENERY.forest.roadside.treeRate), traced or mesh, so the two can be compared at the same density. 1 = unchanged. Trees past treeNear become far cards.',
    },
    {
      id: 'meshFar', kind: 'profile', type: 'enum', values: ['traced', 'card', 'lowmesh'],
      default: 'traced', label: 'far trees (prototype)',
      control: '[data-anim="proto-far"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-objects.js', 'js/drive-three-treemesh.js'],
      requires: [need('gpuOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 12-01), with meshTrees on and natural trees: how the far trees (past the 3D distance) draw. traced = today (a traced card per tree). card = a 2-triangle quad with the same baked picture (normal, material, AO in the texels), alpha cut, depth from the vertices. lowmesh = the mesh broadleaf at low detail (~300 triangles). Control: Scene > Prototype trees (12-02).',
    },
    {
      id: 'meshHoles', kind: 'profile', type: 'enum', values: ['off', 'prepass', 'discard'],
      default: 'off', label: 'leaf holes (prototype)',
      control: '[data-anim="proto-holes"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-treemesh.js'],
      requires: [need('gpuOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 12-02), for mesh trees and meshFar card: cut-out holes in the leaves, fixed on the leaf (3D noise in the tree frame). prepass = a depth-only draw with the cut-outs first, then the colour draw with depth EQUAL and no discard (lighting once per visible pixel). discard = one pass with discard (measures what the pre-pass buys). Control: Scene > Prototype trees (12-02).',
    },
    {
      id: 'meshDetail', kind: 'profile', type: 'enum', values: ['off', 'lod', 'full'],
      default: 'off', label: 'detailed trees (prototype)',
      control: '[data-anim="proto-detail"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-treemesh.js', 'js/drive-tree-data.js', 'tools/bake-eztree.js'],
      requires: [need('gpuOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 12-02), with meshTrees on: near trees draw as detailed trees baked from ez-tree (MIT; tools/bake-eztree.js), broadleaf as an oak, conifer as a pine: real branches with bark, leaf cards cut out depth first. lod = full detail within 20 m, middle detail (half the leaf cards) beyond; full = full detail for every near tree. The data (~1.7 MB) loads on first use. Control: Scene > Prototype trees (12-02).',
    },
    {
      id: 'meshDetailNear', kind: 'profile', type: 'number', values: { min: 0, max: 140, step: 5 },
      default: 20, label: 'full-detail trees within (m, prototype)',
      control: '[data-anim="mesh-detail-near"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-treemesh.js'],
      requires: [need('gpuOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 12-02), with meshDetail lod: near trees closer than this draw at full detail, the rest at middle detail. 18 Pro Max: full detail was free up to ~1.7M triangles, 4.9M cost +11 ms.',
    },
    {
      id: 'meshUnder', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'mesh undergrowth (prototype)',
      control: '[data-anim="proto-under"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-undermesh.js', 'js/drive-three-objects.js'],
      requires: [need('gpuOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 12-02), with meshTrees and undergrowth on: undergrowth plants draw as instanced meshes instead of traced pieces. Grass tufts as real blades, ferns as fronds with real leaflets, bushes as single-leaf cards within meshDetailNear and twig cards round a dark core beyond. Undergrowth cards (underCards) stay traced. Control: Scene > Prototype trees (12-02).',
    },
    {
      id: 'lampShadows', kind: 'profile', type: 'enum', values: ['off', '2', '4', '8'],
      default: 'off', label: 'street lamp shadows (prototype)',
      control: '[data-anim="proto-lamps"]', where: 'more', query: null,
      group: 'street-lamps', cost: 'per-frame-gpu',
      owner: ['js/drive-three-lampsm.js', 'js/drive-three-shaders.js', 'js/drive-three.js'],
      requires: [need('gpuOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 12-02), flat scenes with meshTrees on: a 512 x 512 shadow map for each of the nearest N street lamps (looking down, 140 degrees wide). Casters: mesh trees (middle detail) and mesh undergrowth (ferns, bushes), leaf cards cut out; traced objects receive but do not cast. Everything lit by shade() receives (road, trees shadow each other). Not on the pass (oncoming headlamp maps there are trafficShadows). Control: Scene > Prototype trees (12-02).',
    },
    {
      id: 'meshRail', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'mesh guardrail (prototype)',
      control: '[data-anim="proto-rail"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-railmesh.js', 'js/drive-touge.js', 'js/drive-three-objects.js'],
      requires: [need('gpuOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 12-02), mountain pass only: the guardrail draws as instanced US-style mesh pieces (W-beam, wood spacer block, steel I-beam post, bolts; one piece per 2 m post span, lap-joint and dented variants) instead of traced boxes. The traced beams and posts stay in the world for the CPU glare and occlusion users; the post reflectors stay traced, raised onto the beam top. Casts into the car and street-lamp shadow maps. Style follows the US / ECE flag: US (wood blocks, I-beam posts, top 0.9 m) or EU (lower beam, steel spacer, C-section posts, top 0.75 m; 12-02). Control: Scene > Prototype trees (12-02).',
    },
    {
      id: 'meshLamps', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'mesh lamp poles (prototype)',
      control: '[data-anim="proto-lampmesh"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-furnmesh.js', 'js/drive-touge.js', 'js/drive-three-objects.js'],
      requires: [need('gpuOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 12-02), mountain pass only: street-lamp poles draw as instanced meshes (tapered pole, base plate, curved arm, cobra-head housing) instead of a traced cylinder and box. The glowing lens stays traced. The traced pole and arm stay in the world for the CPU users. Casts into the car and street-lamp shadow maps (the housing sits above the light, so a lamp does not shadow its own road). Control: Scene > Prototype trees (12-02).',
    },
    {
      id: 'meshSigns', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'mesh warning signs (prototype)',
      control: '[data-anim="proto-signmesh"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-furnmesh.js', 'js/drive-touge.js', 'js/drive-three-objects.js'],
      requires: [need('gpuOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 12-02), mountain pass only: the warning signs draw as meshes, US yellow diamond or EU red-bordered triangle (following the US / ECE flag), with a curve arrow pointing the way of the next bend. The traced board stays in the world for the CPU glare users. Control: Scene > Prototype trees (12-02).',
    },
    {
      id: 'meshDelineators', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'mesh delineators (prototype)',
      control: '[data-anim="proto-delinmesh"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-furnmesh.js', 'js/drive-touge.js', 'js/drive-three-objects.js'],
      requires: [need('gpuOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 12-02), mountain pass only: delineator posts on the left, spaced by the MUTCD 3G rules (US) or German defaults (EU, following the US / ECE flag): closer in bends, stepped spacing into and out of them. With the mesh guardrail on, the rail reflectors move onto brackets above the beam at the same spacing (they used to sit behind the beam). Reflectors fade with the marking R_L. Needs road posts on. Control: Scene > Prototype trees (12-02).',
    },
    {
      id: 'meshPowerlines', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'mesh power lines (prototype)',
      control: '[data-anim="proto-plmesh"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-three-wiremesh.js', 'js/drive-three-furnmesh.js', 'js/drive-touge.js', 'js/drive-three-objects.js'],
      requires: [need('gpuOn'), need('powerlinesOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 12-03), mountain pass only, with power lines on: utility poles as meshes behind the guardrail (wooden US pole or concrete EU pole, crossarm, three insulators) and three conductors drawn as camera-facing ribbons with phone-wire anti-aliasing (never thinner than a pixel; opacity = true width over drawn width), alpha-blended. The traced poles and wires stay in the world for the CPU users. Control: Scene > Prototype trees (12-03).',
    },
    {
      id: 'terrainDetail', kind: 'profile', type: 'bool', values: null,
      default: false, label: 'terrain detail (prototype)',
      control: '[data-anim="proto-terrain"]', where: 'more', query: null,
      group: 'scenery', cost: 'per-frame-gpu',
      owner: ['js/drive-touge.js', 'js/drive-touge-three.js', 'js/drive-three.js'],
      requires: [need('gpuOn')],
      tests: [],
      note: 'PROTOTYPE (proto/mesh-trees, 12-03; Anya: rocky uphill with shrubs, grass and trees where flatter, rock face where steeper; shallower stretches downhill; flat roadside past the rail in places), mountain pass only: each hillside is a piecewise-linear profile whose faces and benches drift along the road (seeded, lap-periodic); the ground ribbon puts a column pair at every knot so objects sit on what is drawn. Ground shading picks rock or grass by slope; trees grow on the benches and shallow shelves, shrubs on the middle slopes; four wide-verge stretches on the straights, the two downhill ones as gravel overlooks with the rail flared out to their edge. Off: the plain two-panel hillside, byte-identical.',
    },
  ];

  // ---- functions (pure)
  const byId = {};
  for (const e of OPTIONS) byId[e.id] = e;

  const clone = (v) => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);

  // The defaults object (what DV_DEF used to be): every kind 'profile' entry, in registry order. Arrays are copied.
  function defaults() {
    const o = {};
    for (const e of OPTIONS) if (e.kind === 'profile') o[e.id] = clone(e.default);
    // PIN: test control (tests/pinned-defaults.js, loaded by tests/serve.py): the pinned values replace the defaults of the options they list.
    const pin = typeof globalThis !== 'undefined' && globalThis.SL_PINNED_DEFAULTS;
    if (pin) for (const k of Object.keys(pin)) if (k in o) o[k] = clone(pin[k]);
    return o;
  }

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // Is value v a superseded default of entry e, for a profile saved at defaults version `version` (0 = before versioning)?
  // Before versioning we cannot know which earlier default was in force, so any earlier value counts. From version 1 on,
  // only the value that was the default at that version counts.
  function isStaleDefault(e, v, version) {
    const h = e.defaultHistory;
    if (!h || !h.length || same(v, e.default)) return false;
    if (version <= 0) return h.some((x) => same(x.value, v));
    let inForce = null;
    for (const x of h) if (x.since <= version) inForce = x;
    return !!inForce && same(inForce.value, v);
  }

  const hasAll = (o, keys) => keys.every((k) => Object.prototype.hasOwnProperty.call(o, k));

  // Load-time repair of frozen defaults. Input: the parsed saved profile. Output: { profile, changed, fromVersion }.
  //   - the defaultsVersion stamp is removed from the returned profile (the live options object never carries it);
  //   - a profile without a stamp is migrated only if it is a whole-object save (it holds the LEGACY_SIGNATURE keys);
  //   - a key whose saved value equals a superseded default takes the current default; any other value is kept;
  //   - RETIRED_KEYS (options removed from the build) are dropped;
  //   - other keys the registry does not know are kept untouched.
  // `cfg` ({ options, signature, current }) exists so tests can run the logic against a made-up registry.
  function migrateProfile(raw, cfg) {
    const c = cfg || {};
    const options = c.options || OPTIONS, signature = c.signature || LEGACY_SIGNATURE, current = c.current === undefined ? DEFAULTS_VERSION : c.current;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { profile: {}, changed: [], fromVersion: null };
    const profile = Object.assign({}, raw);
    const stamped = typeof raw.defaultsVersion === 'number' && isFinite(raw.defaultsVersion);
    delete profile.defaultsVersion;
    for (const k of RETIRED_KEYS) delete profile[k];
    const fromVersion = stamped ? raw.defaultsVersion : 0;
    const changed = [];
    if (fromVersion >= current || (!stamped && !hasAll(raw, signature))) return { profile, changed, fromVersion };
    for (const e of options) {
      if (e.kind !== 'profile' || !Object.prototype.hasOwnProperty.call(profile, e.id)) continue;
      if (isStaleDefault(e, profile[e.id], fromVersion)) { profile[e.id] = clone(e.default); changed.push(e.id); }
    }
    return { profile, changed, fromVersion };
  }

  // The text written to localStorage: the options plus the defaults version this build wrote them under.
  function serialize(opts) { return JSON.stringify(Object.assign({}, opts, { defaultsVersion: DEFAULTS_VERSION })); }

  // ---- conditions. ctx = { renderer: 'gpu' | 'cpu', preset: 'us' | 'ece' }. Not used by the UI yet; tests and docs use it.
  function holds(cond, opts, ctx) {
    if (cond.any) return cond.any.some((c) => holds(c, opts, ctx));
    if (cond.all) return cond.all.every((c) => holds(c, opts, ctx));
    let v;
    if (cond.ctx) v = (ctx || {})[cond.ctx];
    else {
      v = opts[cond.opt];
      if (v === undefined && cond.legacy) v = opts[cond.legacy] ? 1 : 0;
    }
    if ('eq' in cond) return same(v, cond.eq);
    if ('ne' in cond) return !same(v, cond.ne);
    if ('gt' in cond) return +v > cond.gt;
    if ('in' in cond) return cond.in.some((x) => same(x, v));
    return !!v;
  }

  // The rules of option `id` that are not satisfied: requires that do not hold, ignoredWhen and conflicts that do.
  function unmet(id, opts, ctx) {
    const e = byId[id], out = [];
    if (!e) return out;
    for (const r of e.requires || []) if (!holds(r.cond, opts, ctx)) out.push({ kind: 'requires', rule: r.rule, why: r.why, effect: r.effect });
    for (const r of e.ignoredWhen || []) if (holds(r.cond, opts, ctx)) out.push({ kind: 'ignoredWhen', rule: r.rule, why: r.why, effect: r.effect });
    for (const r of e.conflicts || []) if (holds(r.cond, opts, ctx)) out.push({ kind: 'conflicts', rule: r.rule, why: r.why, effect: r.effect });
    return out;
  }

  // frenchie (10-31, backlog 5 "Traffic-lighting presets"): option `trafficLighting` presets — each maps to writes
  // on the existing street-lamp knobs. 'off' (default) writes nothing. The UI select applies a preset via setDV on
  // each key; changing a knob by hand re-syncs the select to 'off' (labels() recomputes the match).
  const TRAFFIC_LIGHTING = {
    'sodium-urban': { streetLamps: 'sodium', lampClass: 'III', lampRule: 'urban-only' },
    'led-urban': { streetLamps: 'led', lampClass: 'III', lampRule: 'urban-only' },
    'sodium-all': { streetLamps: 'sodium', lampClass: 'IV', lampRule: 'all' },
    'led-sparse': { streetLamps: 'led', lampClass: 'II', lampRule: 'sparse' },
    'no-lamps': { streetLamps: 'off', lampRule: 'off' },
  };
  const trafficLightingOf = (o) => {   // which preset (if any) the current knob values match; 'off' = custom/none
    for (const [name, w] of Object.entries(TRAFFIC_LIGHTING)) if (Object.entries(w).every(([k, v]) => o[k] === v)) return name;
    return 'off';
  };
  RF.Options = { DEFAULTS_VERSION, TRAFFIC_LIGHTING, trafficLightingOf, GLARE_PARAMS, GLARE_MODELS, glareParamsOf, glareModelOf, RETIRED_KEYS, LEGACY_SIGNATURE, GROUPS, RULES, OPTIONS, byId, defaults, migrateProfile, serialize, holds, unmet };
  if (typeof module === 'object' && module && module.exports) module.exports = RF.Options;   // require() in Node tests
})(typeof globalThis !== 'undefined' ? globalThis : this);
