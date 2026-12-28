/* drive-anim.js — the animated Drive view: the car drives down the road, the scenery comes at it. Play advances the world; Pause freezes distance and time. drive.js remains the CPU reference and recovery renderer.
 *
 * No new photometric model. Everything the picture is made of still comes from RF.Drive.render (the beam lookup, the BRDFs, the materials):
 *   ground   The car-frame geometry of the road never changes while the car drives (a straight road, or the constant-radius bends of RF.Road.arc), so the lit
 *            ground is rendered ONCE (drive.js, no objects). Only the phase of patterned markings (the EU centre dashes) moves: that stripe is a second
 *            render (the dash drawn solid minus the dash left out) that the compose shader fades by the stripe's coverage at s + dist, exactly as covLon does.
 *   objects  Posts, signs, people, deer, trees, bushes, crates are placed relative to the car every frame (the scenery repeats every PERIOD metres) and
 *            traced by RF.Drive.render in its `layer: 'objects'` mode: only the pixels they can touch, written as (luminance·coverage, coverage).
 *   GPU      compose (objects over ground + dash) → glare (Gaussian pyramid, shared levels with Drive.tonemap) → ACES + sRGB → the canvas.
 * Frame = objects·(coverage) + (1 − coverage)·(ground + stripe·dash), then the same tone map. composeCPU() is that sum in plain JS (tests, parity).
 * The ground and the objects are rendered at the "sim" size (the canvas, 640..1600 px wide); the canvas itself is css px × devicePixelRatio (≤ 2).
 *
 * Road frame as drive.js: x ahead of the lamps, y left, z up. The scenery is built on a straight road in (s, off) = (x, y); on a bend each piece is moved to
 * A.at(s − dist, off) and turned with the tangent (ellipsoids keep their axes, as in the still view).                                                       */
(function (root) {
  'use strict';
  const RF = root.RF || (root.RF = {}), D = RF.Drive;
  const PERIOD = 300, EYE = [-2.0, 0.37, 1.2], MIN_SIM = 640, ANIM_SCENES = { road: 1, forest: 1, city: 1 }, ACT = 110, CULL = 230, TEX_WRAP = 76.8, TEX_AMP = 0.4;
  // Traffic-car window (m), owner option 'trafficRange'. CULL above is still the window for scenery, street lamps, crossings and actors.
  const TRAFFIC_RANGES = [160, 230, 250, 400, 600, 800], trafficCullOf = (v) => (TRAFFIC_RANGES.includes(+v) ? +v : 400);
  // TL2: road-light range (m) and nearest-car count. 'cars' = as far as cars spawn (the traffic range). Never beyond the traffic range.
  const LIGHT_RANGES = ['150', '160', '250', '400', 'cars'], LIGHT_CARS = ['8', '16', '32'];
  const lightRangeOf = (o) => { const cull = trafficCullOf(o.trafficRange), v = String(o.trafficLightRange); return Math.min(v === 'cars' ? cull : LIGHT_RANGES.includes(v) ? +v : 150, cull); };
  const lightCarsOf = (o) => (LIGHT_CARS.includes(String(o.trafficNearest)) ? +o.trafficNearest : 8);
  // The camera eye: the fixed EYE, carried on the frame (drive.js eyeFor). Every consumer goes through here.
  const eyeOf = (p) => (p && p.eye) || EYE;
  const CLASSES = [['posts', 'posts', 'Delineator posts with reflectors'], ['signs', 'signs', 'Road signs (retroreflective sheeting)'], ['people', 'people', 'Pedestrians'], ['animals', 'deer', 'Deer, with retroreflecting eyes'], ['veg', 'trees', 'Trees and bushes at the roadside'], ['obstacle', 'crates', 'A dark crate on the road every 150 m (the hard target: 3 % reflectance, nothing retroreflective)'], ['rpm', 'studs', 'Raised reflective pavement markers on the centre and edge lines (random scenery only)'], ['tex', 'grain', 'Asphalt grain: a subtle texture on the road surface that moves with the drive'], ['mt', 'threads', 'Trace the objects on several CPU threads (Web Workers), so big scenes keep up. Off: this thread only. Needs the page served over http(s) (browsers block workers on file://)'], ['wild', 'random', 'Random scenery from a seed: denser, different every 300 m, walkers and deer that move. Off: the original fixed scenery, repeating every 300 m']];

  // ---------------------------------------------------------------- CPU: scenery, ground, composition (pure; tests use these)
  // the scenery on a straight road, in (s, off) coordinates
  // opts (the view's settings; none = the original scenery, as the tests build it): { wild: random scenery from `seed` (chunks of PERIOD m, `density`), cline: 'broken' = a US passing-zone centre line }
  function source(name, lane, us, flags, opts) {
    if (opts && opts.mountainPass) { opts = Object.assign({}, opts, { tiles: true, wild: false }); name = 'road'; }
    if (opts && opts.tiles) opts = Object.assign({}, opts, { flags: flags || {}, us });
    if (opts && opts.leafyFoliage && !opts.mountainPass && (name === 'road' || name === 'forest')) flags = { ...flags, leafyFoliage: true };
    const broken = !!(opts && us && opts.cline === 'broken');
    if (!(opts && opts.wild) || name !== 'road') {
      const sc = D.buildScene(name, { Lw: lane, A: null, us, seed: 7, reflectiveClothing: opts && opts.reflectiveClothing, foliageSeed: opts && opts.seed, density: opts && opts.density, kerbPeople: !!(opts && opts.tiles), broken, scenery: opts && opts.scenery }, flags), src = { objects: sc.objects, markings: sc.markings.map((m) => m.pat && m.pat.period >= 1e5 ? Object.assign({}, m, { pat: Object.assign({}, m.pat, { period: PERIOD }) }) : m), verge: sc.verge, cross: sc.cross, lane, pedMode: opts && opts.reflectiveClothing };      // a crossing or stop line that is there once on the still road comes round every lap, like the buildings
      if (broken && name === 'road') src.markings = D.laneMarkings(lane, { us, broken });
      return trafficSource(src, opts);
    }
    const mix = (k) => (Math.imul((+opts.seed || 0) | 0, 2654435761) ^ Math.imul(k + 1, 0x9E3779B1)) >>> 0, chunks = new Map();
    const src = { wild: true, lane, markings: D.laneMarkings(lane, { us, broken }), verge: ['gravel', 1.6, 'grass'], chunk(k) {
      let c = chunks.get(k); if (!c) { c = D.wildChunk({ Lw: lane, us, seed: mix(k), density: opts.density === undefined ? 1.5 : +opts.density, broken, reflectiveClothing: opts.reflectiveClothing }, flags); chunks.set(k, c); if (chunks.size > 8) chunks.delete(chunks.keys().next().value); } return c;
    }, pedMode: opts.reflectiveClothing, pedSeed: opts.seed };
    src.objects = src.chunk(0).objects; return trafficSource(src, opts);
  }
  // Traffic has its own stream of the scenery RNG: switching a class off never moves another class. Constant speeds (m/s) keep spacing steady.
  const TRAFFIC_SPEED = { oncoming: 50 / 3.6, preceding: 40 / 3.6 };
  function trafficSource(src, opts) {
    const o = opts || {}, dn = o.trafficDensity === undefined ? 1 : Math.max(0, Math.min(3, +o.trafficDensity || 0));
    src.traffic = { seed: (+o.seed || 0) | 0, density: dn, oncoming: !!o.oncoming, preceding: !!o.preceding, models: {} };
    src.traffic.cull = trafficCullOf(o.trafficRange);
    src.traffic.onMode = o.onMode || (o.onKcd === undefined ? 'symmetric' : 'manual'); src.traffic.onKcd = o.onKcd === undefined ? 30 : +o.onKcd;
    src.traffic.logic = !!o.trafficLogic; src.traffic.pedStop = o.pedStop !== false; src.traffic.safeGap = o.safeGap !== false; src.traffic.speed = o.speed === undefined ? 50 : +o.speed;
    if (o.tiles) src.markings = (o.multilaneRoad || !!(LOOP_MULTILANE[o.endlessPreset || 'off'])) ? [] : D.laneMarkings(src.lane, { us: o.us, broken: o.us && o.cline === 'broken' });   // multilane (option or a 2+2 loop preset) draws its own per-tile markings in tileWorld — B11: the loop implication must clear the two-lane markings too
    // highway-loop preset implies the 2+2 render cross-section (the multilaneRoad option itself is untouched)
    // gantry-loop preset implies the gantries (the junctionGantries option itself is untouched)
    if (o.tiles) src.tiles = { pedMode: o.reflectiveClothing, mountain: !!o.mountainPass, endless: !!o.endlessRoad, preset: o.endlessPreset || 'off', custom: o.endlessPreset === 'custom' ? parseCustomPreset(o.endlessPresetCustom) : null, terrain: !!o.tileTerrain, multilane: !!o.multilaneRoad || !!(LOOP_MULTILANE[o.endlessPreset || 'off']), tunnel: !!o.endlessTunnel, crossing: !!o.endlessCrossing, yawSmooth: !!o.yawSmooth, driftMode: !!o.driftMode, gantries: !!o.junctionGantries || o.endlessPreset === 'gantry-loop', density: o.density, seed: (+o.seed || 0) | 0, flags: o.flags || {}, lamps: o.streetLamps || 'sodium', lampRule: o.lampRule, broken: !!(o.us && o.cline === 'broken'), grain: o.tex !== false, wet: D.wetnessOf(o) > 0, groundCache: o.tileCache ? {} : null, axes: o.endlessAxes || '', ...(o.scenery && o.scenery.roadside && o.scenery.roadside.treeRate > 1 ? { treeRate: o.scenery.roadside.treeRate } : {}) };   // treeRate: the tree density setting, on the pass and the endless road too (12-23); endless-road-v2 (pencroff): the axes JSON string ('' = OFF = the legacy biome walk)
    // endless-road-v2 (barbicane 11-11): per-tile traffic override — trafficAt() queries consumed by trafficCars when axes are non-empty.
    // Guarded: RF.EndlessAxes may not be loaded in node test contexts that require drive-anim.js directly.
    if (src.tiles && src.tiles.axes && typeof RF !== 'undefined' && RF.EndlessAxes) {
      src.tiles._v2tl = RF.EndlessAxes.timeline((+o.seed || 0) | 0, RF.EndlessAxes.parse(src.tiles.axes), Infinity);
      // per-tile density helper — simple table mapping (settlement,roadClass)→density multiplier (biome baseline ≈ 1)
      const V2_DENSITY = { city: { 'street': 1.5, 'two-lane': 1.1, 'suburban-1+1': 0.9, 'surface-2+2': 1.2, 'remote-highway': 0.6, 'dense-highway': 1.3 },
        suburb: { 'street': 1.2, 'two-lane': 0.9, 'suburban-1+1': 1.0, 'surface-2+2': 1.1, 'remote-highway': 0.5, 'dense-highway': 1.2 },
        rural: { 'street': 0.7, 'two-lane': 0.8, 'suburban-1+1': 0.7, 'surface-2+2': 1.0, 'remote-highway': 0.9, 'dense-highway': 1.1 },
        wild: { 'street': 0.3, 'two-lane': 0.5, 'suburban-1+1': 0.4, 'surface-2+2': 0.7, 'remote-highway': 0.8, 'dense-highway': 1.0 } };
      const _cache = new Map();
      src.tiles._v2densityAt = (k) => {
        let v = _cache.get(k); if (v !== undefined) return v;
        const s = RF.EndlessAxes.valueAt(src.tiles._v2tl.axes.settlement, k);
        const r = RF.EndlessAxes.valueAt(src.tiles._v2tl.axes.roadClass, k);
        v = (V2_DENSITY[s] && V2_DENSITY[s][r]) || 1; _cache.set(k, v); return v;
      };
    }
    src._tileSig = o.tiles ? [o.endlessPreset || 'off', o.endlessPresetCustom || '', !!o.tileTerrain, !!o.multilaneRoad, !!o.endlessTunnel, !!o.endlessCrossing, !!o.junctionGantries, o.endlessAxes || ''].join('|') : '';   // junction-bringing signature for the traffic-state copy predicate below (pencroff): a same-seed toggle of these changes junction kinds, so old car routes may not be copied
    for (const kind of ['oncoming', 'preceding']) {   // both models always (a few objects each): a car of a kind switched off this frame must not throw (models[kind] undefined -> 'not iterable' -> sticky CPU fallback)
      const K = D.kit({ Lw: src.lane, A: null, rand: () => 0.5 });
      K.car(0, 0, kind === 'oncoming' ? { face: -1, lamps: 'head', kcd: +o.onKcd || 30, markers: !!o.trafficMarkers } : { face: 1, lamps: 'tail', markers: !!o.trafficMarkers }); src.traffic.models[kind] = K.O;
    }
    return src;
  }
  // One car in each seeded interval of road, then translated by its own travel and ours. Look up only the intervals in view: bounded work even after hours.
  function trafficCars(src, dist, t) {
    const tr = src.traffic, out = []; if (!tr || !tr.density) return out;
    if (tr.logic || src.tiles && src.tiles.mountain) return logicCars(src, dist, t);
    const gap = PERIOD / tr.density, cull = tr.cull || CULL;
    for (const kind of ['oncoming', 'preceding']) if (tr[kind]) {
      const shift = dist + (kind === 'oncoming' ? 1 : -1) * TRAFFIC_SPEED[kind] * t;
      for (let k = Math.floor((shift - 6) / gap); k <= Math.floor((shift + cull) / gap); k++) {
        const R = D.rng((Math.imul(tr.seed, 2654435761) ^ Math.imul(k, 0x9E3779B1) ^ (kind === 'oncoming' ? 0x51ED270B : 0x165667B1)) >>> 0);
        if (src.tiles && src.tiles.endless) { const bt = tileOf(src, k); let d = bt.props ? bt.props.density : 1;
        if (src.tiles._v2densityAt) { const dd = src.tiles._v2densityAt(k); d = dd; }   // endless-road-v2: axes-driven density overrides biome density
        if (R() > d) continue; }   // §2-endless: biome density (B5: read the rendered tile, preset/custom included) (city busy, mountain sparse)
        const rel = (k + 0.2 + 0.6 * R()) * gap - shift;
        const min = kind === 'preceding' && tr.safeGap ? Math.max(25, 2 * tr.speed / 3.6) : -6;
        if (rel >= min && rel <= cull) { const ml = src.tiles && src.tiles.multilane ? mlLanes(ML_LANE, ML_MEDIAN) : null; out.push({ id: kind + ':' + k, kind, rel, off: kind === 'oncoming' ? (ml ? ml.onc0 : src.lane) : (ml && (k & 1) ? ml.right : 0) }); }   // §2-multilane: oncoming in the first lane across the median, preceding alternating own/right lane
      }
    }
    return out;
  }
  // ayrton 11-04 (Anya: rear mirrors): a mirror-local generator for following cars BEHIND us. Deterministic, own cull
  // (~100 m, shorter than the forward 230 m), produces only (bearing, distance, candela) tuples consumed by the mirror
  // rects and the glare veil. Zero world coupling: no K.car model, no trafficCars() kind, no IDM. Gated on traffic
  // (oncoming || preceding): no followers when traffic is off. The bearing is degrees off the rear centre (0 = directly
  // behind, + = to our left, - = our right); the candela is a plausible low-beam headlamp intensity scaled by distance.
  const STAGE_EVERY = 8, STAGE_KEEP = 10, STAGE_KEEP_LIVE = 3, STAGE_GAP = 3000;   // GST (option gpuStages): a probe frame every 8th frame; the readout is the mean of the last 10 probes. While the drive plays, at most one per STAGE_GAP ms (12-27: each one waits for the GPU, a 25-33 ms hitch that came round 5 times a second)
  const TIME_N = 80, TIME_WARM = 16, TIME_REAL = 64, TIME_REAL_WARM = 16, TIME_REAL_MAX_MS = 20000;   // GST2 "Time this frame": 16 + 64 real played frames (20 s cap), then 80 synced renders of the pose (16 warm-up)
  const MIRROR_CULL = 100, MIRROR_KCD = 30;   // cull range (m) and headlamp candela (low beam, symmetric)
  function mirrorCars(src, dist, t) {
    const tr = src && src.traffic; if (!tr || !tr.density) return [];
    if (!tr.oncoming && !tr.preceding) return [];   // gated on traffic: no followers when traffic is off
    const gap = PERIOD / tr.density, shift = dist - TRAFFIC_SPEED.preceding * t, out = [];   // following cars travel at preceding speed (same direction as us, slower)
    for (let k = Math.floor((shift - MIRROR_CULL) / gap); k <= Math.floor((shift - 6) / gap); k++) {
      const R = D.rng((Math.imul(tr.seed, 2654435761) ^ Math.imul(k, 0x9E3779B1) ^ 0xA1B2C3D4) >>> 0);   // own hash salt (distinct from oncoming/preceding)
      const rel = (k + 0.2 + 0.6 * R()) * gap - shift;   // rel < 0: behind us (shift > k*gap)
      if (rel >= -6 || rel <= -MIRROR_CULL) continue;
      const laneOff = src.tiles && src.tiles.multilane && (k & 1) ? mlLanes(ML_LANE, ML_MEDIAN).right : 0;   // multilane: alternating own / right lane (same pattern as preceding); the median is to our left
      const distance = -rel, bearingDeg = Math.atan2(laneOff, distance) * 180 / Math.PI;   // bearing off rear centre: 0 = directly behind, + = left
      const cd = MIRROR_KCD * Math.max(0.1, 1 - distance / MIRROR_CULL);   // fade with distance (atmospheric + cull)
      out.push({ id: 'mirror:' + k, distance, bearing: bearingDeg, candela: cd });
    }
    return out;
  }
  // IDM: Treiber, Hennecke & Helbing (2000), Phys. Rev. E 62, 1805. SI units; s is bumper-to-bumper.
  const IDM = { T: 1.5, s0: 2, a: 1, b: 1.5, delta: 4, length: 4.4, dt: 0.05 };
  // TSUB: the traffic is stepped at 20 Hz (IDM.dt = 0.05), so the drawn cars - and the oncoming scatter table built from their lamp
  // positions - jump every 0.05 s: a staircase at 20 Hz, whatever the closing speed. With the option on, the drawn pose is interpolated
  // between the last two steps (the simulation stays on the 20 Hz tick). Off by default: the picture is unchanged.
  let SUBTICK = false;
  function idmAcceleration(v, dv, s, v0, params) {
    const q = Object.assign({}, IDM, params), star = q.s0 + Math.max(0, v * q.T + v * dv / (2 * Math.sqrt(q.a * q.b)));
    return q.a * (1 - Math.pow(v / Math.max(0.1, v0), q.delta) - (s === Infinity ? 0 : Math.pow(star / Math.max(0.01, s), 2)));
  }
  // Longitudinal coordinates increase in the direction of travel. A virtual stop has zero length and speed.
  // Ballistic integration stops within the step; the final constraint is a numerical safety guard, not extra IDM braking.
  function idmStep(car, leader, dt, v0, stop, params) {
    const q = Object.assign({}, IDM, params), half = q.length / 2;
    let gap = leader ? leader.x - car.x - q.length : Infinity, dv = leader ? car.v - leader.v : 0, bound = leader ? leader.x - q.length - q.s0 : Infinity;
    if (stop !== undefined && stop - car.x - half < gap) { gap = stop - car.x - half; dv = car.v; bound = Math.min(bound, stop - half - q.s0); }
    let requested = Math.min(q.maxAccel === undefined ? Infinity : q.maxAccel, idmAcceleration(car.v, dv, gap, v0, q));
    if (q.maxBrake !== undefined && stop !== undefined && stop - car.x - half - q.s0 > 0) {
      const required = car.v * car.v / (2 * (stop - car.x - half - q.s0));
      if (required >= q.b / 2 || car.v * dt >= (stop - car.x - half - q.s0) / 2) requested = Math.min(requested, -required);
    }
    const a = Math.max(q.maxBrake === undefined ? -Infinity : -q.maxBrake, requested), h = a < 0 ? Math.min(dt, -car.v / a) : dt;
    let x = car.x + car.v * h + 0.5 * a * h * h, v = Math.max(0, car.v + a * dt);
    // endless road (soft): a car that suddenly has another one too close ahead (lanes merging, a car turning in) falls back at up to 4 m/s instead of freezing on the spot
    if (q.soft && x > bound && leader && bound === leader.x - q.length - q.s0 && bound < car.x) { v = Math.max(v, Math.min(car.v, leader.v - 4)); return Object.assign({}, car, { x: car.x + (car.v + v) * dt / 2, v, a: (v - car.v) / dt }); }
    if (x > bound) { x = Math.max(car.x, bound); v = Math.min(v, leader && bound === leader.x - q.length - q.s0 ? leader.v : 0); }
    return Object.assign({}, car, { x, v, a });
  }
  const isJunction = (tile) => tile.kind === 'intersection' || tile.kind === 't-junction';
  function speedLimit(src, x) {
    if (src.tiles && src.tiles.mountain) return Math.min((RF.Touge.plan ? RF.Touge.plan.tile(Math.floor(x / TILE_LEN)).kmh : 80) / 3.6, curveSpeed(curvatureAt(src, x)));
    if (!src.tiles) return 80 / 3.6;
    const tile = tileOf(src, Math.floor(x / TILE_LEN));
    const cap = tile.props ? tile.props.speed : 80;   // §2-endless: the biome caps the speed (mountain 40, city 50, ...)
    return Math.min(isJunction(tile) || tile.kind === 'urban' ? 50 : tile.curvature ? 60 : 80, cap) / 3.6;
  }
  // Both directions are through traffic on the same road, so their heads share the main-road green (not the cross-road phase).
  // The endless 3D road's zebra crossings: red while someone is on the road or about to step on it (js/drive-road-world.js crosser).
  function crossingSignal(src, car, t) {
    const plan = RF.Touge.plan, W = RF.RoadWorld, dir = car.kind === 'oncoming' ? -1 : 1, k0 = Math.floor(car.x / TILE_LEN); let best = null;
    for (let i = 0; i <= 2; i++) { const k = k0 + dir * i, j = RF.Junction.at(plan, k); const ask = j && !j.signal && car.id !== 'camera' && src.traffic.state && src.traffic.state.ask && src.traffic.state.ask[k]; if (j && (j.signal || ask)) { const line = j.s - dir * RF.Junction.lineOf(src.lane), gap = dir * (line - car.x) - IDM.length / 2; if (gap >= -1e-7 && (!best || gap < best.gap)) best = { tile: plan.tile(k), line, gap, lit: ask ? 'red' : RF.Junction.signal(j, t).main }; }   // ask: someone has waited 20 s for a gap here, so the traffic lets them go
      if (k < 0 || !W.crosses(plan, k) || src.tiles.flags && src.tiles.flags.people === false) continue; const tile = plan.tile(k), line = tile.s0 + 100 - dir * W.CROSS.line, gap = dir * (line - car.x) - IDM.length / 2; if (gap >= -1e-7 && (!best || gap < best.gap)) best = { tile, line, gap, lit: W.crosser(plan, k, t, src.lane).stop ? 'red' : 'green' }; }
    return best;
  }
  function trafficSignal(src, car, t) {
    if (!src.tiles) return null; if (src.tiles.mountain) return roadPlan(src) ? crossingSignal(src, car, t) : null;
    const dir = car.kind === 'oncoming' ? -1 : 1, k0 = Math.floor(car.x / TILE_LEN); let best = null;
    for (let k = k0 - 2; k <= k0 + 2; k++) {
      const tile = tileOf(src, k); if (!isJunction(tile)) continue;   // B5: endless junctions, not the default walk's
      const line = tile.s0 + 100 + dir * (-src.lane - 5.7), gap = dir * (line - car.x) - IDM.length / 2;
      if (gap >= -1e-7 && (!best || gap < best.gap)) best = { tile, line, gap, lit: signalState(tile, t).lit };
    }
    return best;
  }
  function trafficSeed(tr, kind, k) {
    return D.rng((Math.imul(tr.seed, 2654435761) ^ Math.imul(k, 0x9E3779B1) ^ (kind === 'oncoming' ? 0x51ED270B : 0x165667B1)) >>> 0)();
  }
  // ---- traffic on the endless road (12-23): lanes. A car keeps a lane number (0 = nearest its own edge); where lanes run out it counts as the outermost one left from
  // 120 m before, so it has already found its gap when the road narrows. Every function here is used only while RF.Touge.plan is set.
  const roadPlan = (src) => (RF.Touge.plan && src.tiles && src.tiles.mountain ? RF.Touge.plan : null);
  const lanesAt = (src, kind, x) => { const e = RF.Touge.plan.section(x, src.lane); return Math.max(1, Math.round((kind === 'oncoming' ? e.left - e.theirsR : e.oursL - e.right) / src.lane)); };
  const laneOf = (src, c) => { const i = c.ln === undefined ? RF.RoadPlan.hash(c.id) % 3 : c.ln; return i && Math.min(i, lanesAt(src, c.kind, c.x) - 1, lanesAt(src, c.kind, c.x + (c.kind === 'oncoming' ? -120 : 120)) - 1); };
  function laneSpeed(src, c, cap) {   // oncoming keep about the limit; cars going our way drive near our own speed, the outer lanes faster
    const ln = laneOf(src, c), u = RF.RoadPlan.hash(c.id + 'v') % 100 / 100, top = cap * (1 + .1 * ln); if (c.kind === 'oncoming') return top * (.88 + .1 * u);
    return Math.min(top, Math.max(30, src.traffic.speed) / 3.6 * ([.8, 1.12, 1.24][ln] + .08 * u));
  }
  function seedPassing(src, state, dist, t) {   // faster cars come up from behind in the lanes beside ours
    const tr = src.traffic, m = Math.floor(t / 3 + 1e-6); if (!tr.preceding || state.passing === m) return; state.passing = m; if (state.ownV !== undefined && state.ownV < 4) return;   // nobody new comes up behind a standing queue (12-24: where a lane ended they kept merging in front of us, for minutes)
    { const x = dist - 95, q = RF.Touge.plan.tile(Math.max(0, Math.floor(x / TILE_LEN))); if ((q.piece === 'crossing' || q.junction) && x > q.s0 + 40 && x < q.s0 + 112) return; }   // nor on top of a crossing or junction, where it could not stop in time
    const n = Math.min(lanesAt(src, 'preceding', dist), lanesAt(src, 'preceding', dist + 200), lanesAt(src, 'preceding', dist + 400)), H = (s) => RF.RoadPlan.hash(tr.seed + s + m); if (n < 2 || H('p') % 1000 > 1000 * Math.min(.9, tr.density * (.2 + RF.Touge.plan.tile(Math.max(0, Math.floor(dist / TILE_LEN))).traffic) * .5 * (n - 1))) return;
    const c = { id: 'preceding:p' + m, kind: 'preceding', x: dist - 95, v: 0, ln: 1 + H('l') % (n - 1) }; c.v = laneSpeed(src, c, approachSpeed(src, c)); if (!state.cars.some((o) => o.kind === 'preceding' && laneOf(src, o) === laneOf(src, c) && Math.abs(o.x - c.x) < 45)) state.cars.push(c);
  }
  function seedTraffic(src, state, dist, t, initial) {
    const tr = src.traffic, plan = roadPlan(src), spacing = PERIOD / tr.density / (plan ? 3 : 1); if (plan && !initial) seedPassing(src, state, dist, t);
    for (const kind of ['oncoming', 'preceding']) {
      const dir = kind === 'oncoming' ? -1 : 1, ahead = kind === 'oncoming' ? 1900 : 1400, shift = dist - dir * TRAFFIC_SPEED[kind] * t, lo = Math.floor((shift - 400) / spacing), hi = Math.ceil((shift + ahead) / spacing);
      for (let k = lo; k <= hi; k++) {
        const id = kind + ':' + k; if (state.seen.has(id)) continue;
        const x = (k + 0.2 + 0.6 * trafficSeed(tr, kind, k)) * spacing + dir * TRAFFIC_SPEED[kind] * t;
        if (x > dist + ahead) continue; state.seen.add(id);
        if (plan && RF.RoadPlan.hash(id + '#') % 1000 > 1000 * Math.min(1, (.2 + plan.tile(Math.floor(x / TILE_LEN)).traffic) * lanesAt(src, kind, x) / 2.2)) continue;   // busier in town than in the wild, and more cars on more lanes
        if ((!initial && x < dist + (tr.cull || CULL) + 100) || x < dist - 100) continue;
        if (kind === 'preceding' && x < dist + Math.max(25, 2 * tr.speed / 3.6)) continue;
        // Reject insertion into an existing driver's braking space; nominal stream positions are not a safe merge.
        if (state.cars.some((c) => c.kind === kind && (!plan || laneOf(src, c) === laneOf(src, { id, kind, x })) && Math.abs(c.x - x) < IDM.length + IDM.s0 + Math.pow(Math.max(c.v, TRAFFIC_SPEED[kind]), 2) / (2 * TRAFFIC_BRAKE) + IDM.T * Math.max(c.v, TRAFFIC_SPEED[kind]))) continue;
        const car = { id, kind, x, v: TRAFFIC_SPEED[kind] }, sig = trafficSignal(src, car, t);
        const route = junctionPlan(src, car);
        car.v = plan ? laneSpeed(src, car, approachSpeed(src, car)) : Math.min(car.v, approachSpeed(src, car));
        if (route && route.take) car.v = Math.min(car.v, Math.sqrt(TURN_SPEED * TURN_SPEED + 2 * IDM.b * Math.max(0, route.start - car.x)));
        if (sig && sig.lit !== 'green') {
          car.v = Math.min(car.v, Math.sqrt(2 * IDM.b * Math.max(0, sig.gap - IDM.s0)));
          if (sig.gap < IDM.s0) { car.x = sig.line - dir * (IDM.length / 2 + IDM.s0); car.v = 0; }
        }
        state.cars.push(car);
      }
      for (const id of state.seen) if (id.startsWith(kind + ':') && (+id.split(':')[1] < lo - 8 || +id.split(':')[1] > hi + 8)) state.seen.delete(id);
    }
  }
  // Task's comfortable-stop design bound (3–4 m/s²), separate from IDM's desired b=1.5.
  const TRAFFIC_BRAKE = 3.5, TURN_SPEED = 4, TURN_PROBABILITY = 0.25, TURN_GAP = 5;
  // Same sections as the drawn route, in horizontal station metres. Shared with Touge.curvature.
  function curveSections(tile) {
    if (tile.sections) return tile.sections;   // the endless road plans its own bend lengths
    return tile.curvature ? [[tile.s0, 50, 0], [tile.s0 + 50, 100, tile.curvature], [tile.s0 + 150, 50, 0]] : [[tile.s0, TILE_LEN, 0]];
  }
  function curveSpeed(c) { return Math.abs(c) > 1e-6 ? Math.sqrt(3 / Math.abs(c)) : Infinity; }
  function curvatureAt(src, x, off = 0) {
    if (!src) return 0;
    if (!src.tiles) {
      // Tiles off: the drive-bar shape arc (V.info.A, a constant bend) is the only road curvature. No shape = straight = 0.
      const A = V.info && V.info.A; if (!A || !A.R) return 0;
      const c = (A.dir === 'left' ? 1 : -1) / A.R;
      return c / (1 - off * c);
    }
    const tile = (src.tiles.mountain ? RF.Touge.tile : roadTile)(src.tiles.seed, Math.floor(x / TILE_LEN));
    const c = curveSections(tile).find(q => x >= q[0] && x < q[0] + q[1])[2];
    return c / (1 - off * c);
  }
  // An offset lane has ds_lane = (1 - off * curvature) ds_center. Keep v in actual lane m/s.
  function laneDistance(src, x, end, off) {
    let length = 0;
    for (let k = Math.floor(Math.min(x,end)/TILE_LEN); k <= Math.floor(Math.max(x,end)/TILE_LEN); k++)
      for (const [s,len,c] of curveSections(RF.Touge.tile(src.tiles.seed,k)))
        length += Math.max(0,Math.min(Math.max(x,end),s+len)-Math.max(Math.min(x,end),s)) * (1-off*c);
    return length;
  }
  function laneAdvance(src, x, travel, off) {
    const dir = Math.sign(travel); let left = Math.abs(travel);
    while (left > 1e-9) {
      // Sample just inside the section in our travel direction to resolve exact joins.
      const probe = x + dir * 1e-7, tile = RF.Touge.tile(src.tiles.seed,Math.floor(probe/TILE_LEN));
      const q = curveSections(tile).find(q => probe >= q[0] && probe < q[0]+q[1]);
      const edge = dir > 0 ? q[0]+q[1] : q[0], scale = 1-off*q[2], distance = Math.abs(edge-x)*scale;
      if (left <= distance) return x + dir*left/scale;
      x = edge; left -= distance;
    }
    return x;
  }
  // Exact section edges, with 2 m of settling space before discontinuous curvature starts.
  // Braking envelope v² = v_bend² + 2 b distance; no metre-grid sampling can miss a short bend.
  const BUMP_SPEED = 25 / 3.6;   // over a speed bump: a 9 x 370 cm hump is comfortable at about 25 to 30 km/h
  function curveEnvelope(src, car) {
    const dir = car.kind === 'oncoming' ? -1 : 1, off = dir < 0 ? src.lane : 0;
    let cap = (RF.Touge.plan ? RF.Touge.plan.tile(Math.floor(car.x / TILE_LEN)).kmh : 80) / 3.6, acceleration = IDM.a;
    const k0 = Math.floor(car.x / TILE_LEN);
    for (let i = -1; i <= 4; i++) {
      const tile = RF.Touge.tile(src.tiles.seed, k0 + dir * i);
      for (const [s, len, c] of curveSections(tile)) {
        if (!c || dir * ((dir > 0 ? s + len : s) - car.x) < 0) continue;
        const v = curveSpeed(c / (1 - off * c));
        const edge = dir > 0 ? s : s + len;
        const gap = dir * (edge-car.x) > 0 ? Math.max(0,laneDistance(src,car.x,edge,off)-2) : 0;
        cap = Math.min(cap, Math.sqrt(v * v + 2 * IDM.b * gap));
        // Bound the next 50 ms step against the moving braking envelope. Far bends allow acceleration;
        // braking from the moment a bend enters the horizon would keep the whole pass at crawl speed.
        const travel = car.v * IDM.dt + .5 * IDM.a * IDM.dt * IDM.dt;
        const nextCap = Math.sqrt(v * v + 2 * IDM.b * Math.max(0, gap - travel));
        acceleration = Math.min(acceleration, (nextCap - car.v) / IDM.dt);
      }
      const bump = RF.Touge.plan && RF.Touge.plan.tile(k0 + dir * i).bump;   // endless road: slow before the front wheels reach a speed bump, speed up once the rear ones are over it
      if (bump) { const reach = bump.len / 2 + 2.5, at = dir * (bump.s - car.x); if (at > -reach) { const gap = Math.max(0, at - reach), travel = car.v * IDM.dt + .5 * IDM.a * IDM.dt * IDM.dt;
        cap = Math.min(cap, Math.sqrt(BUMP_SPEED * BUMP_SPEED + 2 * IDM.b * gap)); acceleration = Math.min(acceleration, (Math.sqrt(BUMP_SPEED * BUMP_SPEED + 2 * IDM.b * Math.max(0, gap - travel)) - car.v) / IDM.dt); } }
    }
    return { cap, acceleration };
  }
  function approachSpeed(src, car) {
    if (src.tiles && src.tiles.mountain) return curveEnvelope(src, car).cap;
    const dir = car.kind === 'oncoming' ? -1 : 1, k0 = Math.floor(car.x / TILE_LEN);
    let v = speedLimit(src, car.x);
    if (src.tiles) for (let i = 1; i <= 3; i++) {
      const k = k0 + dir * i, edge = dir > 0 ? k * TILE_LEN : (k + 1) * TILE_LEN, limit = speedLimit(src, k * TILE_LEN + 1);
      v = Math.min(v, Math.sqrt(limit * limit + 2 * IDM.b * Math.max(0, dir * (edge - car.x))));
    }
    return v;
  }
  function approachAcceleration(src, car, route) {
    if (src.tiles && src.tiles.mountain) return curveEnvelope(src, car).acceleration;
    const dir = car.kind === 'oncoming' ? -1 : 1, k0 = Math.floor(car.x / TILE_LEN); let a = IDM.a;
    const brakeTo = (v, distance) => { if (car.v > v && distance > 0) a = Math.min(a, (v * v - car.v * car.v) / (2 * distance)); };
    if (src.tiles) for (let i = 1; i <= 3; i++) {
      const k = k0 + dir * i, edge = dir > 0 ? k * TILE_LEN : (k + 1) * TILE_LEN;
      brakeTo(speedLimit(src, k * TILE_LEN + 1), dir * (edge - car.x));
    }
    if (route && route.take) brakeTo(TURN_SPEED, route.start - car.x);
    return a;
  }
  function signalStop(src, car, t) {
    const sig = trafficSignal(src, car, t);
    if (!sig) return undefined;
    if (sig.lit === 'green') { car.signalK = undefined; car.commit = undefined; return undefined; }
    if (car.signalK !== sig.tile.k) {
      car.signalK = sig.tile.k;
      // Decide once at onset/first encounter. A committed car clears this line even after red begins.
      car.commit = car.v * car.v / (2 * TRAFFIC_BRAKE) > Math.max(roadPlan(src) ? Math.min(.5, sig.gap) : 0, sig.gap - IDM.s0) ? sig.tile.k : undefined;   // endless road: a car creeping off as the light changes can still stop
    }
    return car.commit === sig.tile.k ? undefined : (car.kind === 'oncoming' ? -1 : 1) * sig.line;
  }
  function junctionPlan(src, car) {
    if (!src.tiles || src.tiles.mountain || car.kind !== 'preceding') return null;
    if (car.route && car.x <= car.route.mid + 10) return car.route;
    const k0 = Math.floor(car.x / TILE_LEN);
    for (let k = k0; k <= k0 + 3; k++) {
      const tile = tileOf(src, k), mid = tile.s0 + 100;   // B5
      if (!isJunction(tile) || mid - 3 < car.x - 1e-7) continue;
      let hash = src.traffic.seed ^ Math.imul(k + 1, 0x85EBCA6B);
      for (let i = 0; i < car.id.length; i++) hash = Math.imul(hash ^ car.id.charCodeAt(i), 16777619);
      car.route = { k, mid, start: mid - 3, side: tile.kind === 't-junction' ? tile.side : -1, take: D.rng(hash >>> 0)() < TURN_PROBABILITY };
      return car.route;
    }
    return null;
  }
  function turnPose(car) {
    const q = car.turn, angle = Math.min(Math.PI / 2, q.s / q.radius), tail = Math.max(0, q.s - q.radius * Math.PI / 2);
    return { x: q.x + q.radius * Math.sin(angle), off: q.side * (q.radius * (1 - Math.cos(angle)) + tail), yaw: q.side * angle };
  }
  function turnClear(src, cars, route, id, approachTime, t) {
    for (const c of cars) {
      if (c.id === id) continue;
      if (c.turn && c.turn.k === route.k && Math.abs(turnPose(c).off) < 10) return false;
      if (!c.turn && c.route && c.route.k === route.k && c.route.enter) return false;
      // Worst reachable position under +1 m/s² up to 80 km/h; include bodies already in the conflict area.
      const horizon = TURN_GAP + (approachTime || 0), free = Math.max(c.v, 80 / 3.6), accelerating = Math.min(horizon, Math.max(0, (free - c.v) / IDM.a));
      const reach = c.v * accelerating + IDM.a * accelerating * accelerating / 2 + free * (horizon - accelerating);
      if (route.side > 0 && c.kind === 'oncoming') {
        const sig = trafficSignal(src, c, t), phase = sig && signalState(sig.tile, t).phase;
        // Opposing cars that can stop at a red lasting the entire manoeuvre cannot enter its path.
        if (sig && sig.tile.k === route.k && sig.lit !== 'green' && c.commit !== sig.tile.k && c.v * c.v / (2 * TRAFFIC_BRAKE) <= sig.gap - IDM.s0 + 1e-7 && (sig.lit === 'red' ? 24 - phase : 74 - phase) > horizon) continue;
      }
      if (route.side > 0 && c.kind === 'oncoming' && c.x >= route.mid - 8 && c.x <= route.mid + 8 + reach) return false;
    }
    return true;
  }
  // Brake lamps on the endless road (12-24, Anya). A driver's foot is on the brake below about -0.6 m/s2 (gentler than that is lifting off), comes off above -0.25, stays on
  // while standing, and a press lasts at least 0.4 s so the lamps cannot flicker.
  // Candela on the axis, inside the FMVSS 108 ranges: tail 2-18, stop 80-300, high-mounted centre stop lamp (CHMSL) 25-160.
  const LAMP_CD = { model: 80, tail: 15, stop: 150, chmsl: 60 };
  function brakeStep(prev, n, dt) {
    const on = n.v < 0.3 || n.a < (prev.brake ? -0.25 : -0.6), held = prev.brake ? (prev.brakeT || 0) + dt : 0;
    n.brake = on || (!!prev.brake && held < 0.4); n.brakeT = n.brake ? held : 0; return n;
  }
  // Turn signals (12-24): amber, about 300 cd on the axis (FMVSS 108: 200 to 750 in front), at the corner where the side marker sits, which they replace while the car signals.
  function signalled(model, car) {
    const lamp = model.find((ob) => ob.taillamp || ob.headlamp); if (!lamp) return model; const F = lamp.headlamp ? Math.sign(lamp.nx) || 1 : -Math.sign(lamp.nx) || 1, sd = (car.ind === 'left' ? 1 : -1) * F, r = .045, I = 300 / (Math.PI * r * r), out = model.filter((ob) => !(ob.mat === 'marker-amber' || ob.mat === 'marker-red') || Math.sign(ob.y) !== sd);
    for (const end of [1, -1]) out.push({ ...lamp, headlamp: undefined, taillamp: undefined, detail: undefined, markerLamp: !!car.on, mat: 'marker-amber', sub: true, x: end * F * 2.205, y: sd * .84, z: end > 0 ? .6 : .66, r, nx: end * F, ny: 0, nz: 0, emitPow: 2, ind: sd * F, emit: car.on ? [I, .48 * I, .02 * I] : null }); return out;
  }
  const chmslOf = (tail) => ({ ...tail, x: -1.41, y: 0, z: 1.3, r: 0.035, chmsl: true, emit: tail.emit.map((v) => v * (LAMP_CD.chmsl / LAMP_CD.model) * (tail.r / 0.035) ** 2) });
  // ---- side roads on the endless road (js/drive-junction.js): cars that turn off, cross and join. state.cross = the movers.
  // the main-road car's plan at the next junction: { k, path, start, enter } while it means to turn there, { k, path: null } when it goes straight on
  function sideRoute(src, c, plan) {
    const J = RF.Junction, dir = c.kind === 'oncoming' ? -1 : 1, k0 = Math.floor(c.x / TILE_LEN);
    for (let i = 0; i <= 1; i++) { const j = J.at(plan, k0 + dir * i); if (!j || dir * (j.s - c.x) < 0 || dir * (j.s - c.x) > 170) continue; if (c.jr && c.jr.k === j.k) return c.jr;
      const name = dir > 0 ? 'ours' : 'theirs', e = plan.section(j.s, src.lane), n = J.lanesOf(e, src.lane), ln = laneOf(src, { ...c, x: j.s }), can = j.sides.map((sd) => (sd < 0 ? 'R' : 'L')).filter((to) => J.laneFor(name, J.turnOf(name, to), n) === ln), u = RF.RoadPlan.hash(c.id + '@' + j.k) % 1000 / 1000;
      const to = can[Math.floor(u / .16)], path = to ? J.path(name, to, e, src.lane) : null; return (c.jr = path && c.id !== 'camera' ? { k: j.k, path, start: j.s + path.p[0], enter: false } : { k: j.k, path: null }); }
    return null;
  }
  // the main road's cars as a junction sees them. held: stopped by our red light, so not coming
  function mainCars(src, state, j, own, ownV, t) {
    const J = RF.Junction, red = j.signal ? J.signal(j, t).main !== 'green' : !!(state.ask && state.ask[j.k]), line = J.lineOf(src.lane), out = [], add = (id, dir, x, v, off, commit, jr) => { const gap = dir * (j.s - x) - line - J.LEN / 2; out.push({ id, dir, x, v, off, ...(jr && jr.k === j.k && jr.path ? { path: jr.path, enter: jr.enter, start: jr.start } : {}), held: red && (j.signal || id !== 'own') && gap > -.6 && commit !== j.k && v * v / (2 * TRAFFIC_BRAKE) <= gap + 1 }); };
    for (const c of state.cars) if (Math.abs(c.x - j.s) < 260) add(c.id, c.kind === 'oncoming' ? -1 : 1, c.x, c.v, roadLane(c, c.x, src.lane), c.commit, c.jr);
    if (ownV !== undefined && Math.abs(own - j.s) < 260) add('own', 1, own, ownV, 0);
    out.sort((a, b) => b.dir * (b.x - j.s) - a.dir * (a.x - j.s));   // front cars first, so being held passes back along a queue
    for (const c of out) if (out.some((o) => o !== c && o.dir === c.dir && (o.held || o.path && !o.enter) && Math.abs(o.off - c.off) < 1 && o.dir * (o.x - c.x) > 0)) c.held = true;   // stuck behind a car that waits: not coming either
    return out;
  }
  function seedSide(src, state, own, t) {
    const J = RF.Junction, plan = RF.Touge.plan, tr = src.traffic, arms = state.arms || (state.arms = {}); if (!tr.density) return;
    for (let k = Math.max(0, Math.floor((own - 60) / TILE_LEN)); k <= Math.floor((own + 520) / TILE_LEN); k++) { const j = J.at(plan, k); if (!j) continue;
      for (const sd of j.sides) { const key = k + ':' + sd, every = Math.max(6, Math.min(70, 11 / (tr.density * (.15 + j.busy)))), n = Math.floor(t / every + J.hash(j.seed, sd, 1)), fresh = arms[key] === undefined; if (arms[key] === n) continue; arms[key] = n;
        const put = (i, s) => { const from = sd < 0 ? 'R' : 'L', u = J.hash(j.seed, sd, n, i, 5), others = ['ours', 'theirs', ...(j.sides.length > 1 ? [sd < 0 ? 'L' : 'R'] : [])], path = J.path(from, others[Math.floor(u * others.length)], plan.section(j.s, src.lane), src.lane), id = 'cross:' + (k * 64 + (sd < 0 ? 0 : 32) + ((n * 4 + i) % 32 + 32) % 32) + ':' + n;
          if (state.cross.some((m) => m.k === k && m.path.from === from && Math.abs(m.s - s) < 9)) return; state.cross.push({ id, k, at: j.s, path, s, v: s ? 0 : J.V_ARM, go: false, a: 0, brake: false, brakeT: 0 }); };
        if (fresh) for (let i = 0; i < Math.floor(J.hash(j.seed, sd, 2) * 3 * Math.min(1, j.busy + .2)); i++) put(i + 1, J.path(sd < 0 ? 'R' : 'L', 'ours', plan.section(j.s, src.lane), src.lane).stop - i * 7.5);
        else if (J.hash(j.seed, sd, n, 3) < .75) put(0, 0); } }
    for (const key of Object.keys(arms)) if ((parseInt(key, 10) + 1) * TILE_LEN < own - 100) delete arms[key];
  }
  function advanceSide(src, state, own, t, ownV) {
    const J = RF.Junction, plan = RF.Touge.plan, dt = IDM.dt, keep = [], byK = new Map(); for (const m of state.cross) byK.set(m.k, (byK.get(m.k) || []).concat(m));
    for (const [k, list] of byK) { const j = J.at(plan, k); if (!j || j.s < own - 90 || j.s > own + 760) continue; const light = J.signal(j, t), main = mainCars(src, state, j, own, ownV, t); list.sort((a, b) => b.s - a.s);
      for (const m of list) { const q = m.path;
        if (!m.go && q.stop - m.s < (j.signal ? 14 : 4) && (!j.signal || light.side === 'green') && !list.some((o) => o !== m && o.path.from === q.from && !o.go && o.s > m.s) && J.go(j, m, main, list, light)) m.go = true;
        let lead = null; const me = J.pose(q, m.s);   // the nearest car on my own path ahead that is going my way
        const look = (x, off, yaw, v) => { for (let u = 1.5; u <= 30; u += 1.5) { const p = J.pose(q, m.s + u); if ((p.d - x) ** 2 + (p.off - off) ** 2 < 3.2) { if (Math.cos(p.yaw - yaw) > .5 && (!lead || u < lead.x - m.s)) lead = { x: m.s + u, v: v * Math.cos(p.yaw - yaw) }; return; } } };
        for (const o of list) if (o !== m) { const p = J.pose(o.path, o.s); if (Math.abs(p.d - me.d) + Math.abs(p.off - me.off) < 40) look(p.d, p.off, p.yaw, o.v); } if (m.go && (q.to === 'ours' || q.to === 'theirs')) for (const c of main) if ((c.dir > 0) === (q.to === 'ours') && Math.abs(c.x - j.s) < 45) look(c.x - j.s, c.off, c.dir > 0 ? 0 : Math.PI, c.v);
        const top = q.turn === 'straight' || m.s > q.clear ? J.V_ARM : Math.sqrt(J.V_TURN ** 2 + 2 * IDM.b * Math.max(0, q.L0 - m.s)), n = idmStep({ x: m.s, v: m.v }, lead, dt, Math.min(top, J.V_ARM), m.go ? undefined : q.stop + IDM.length / 2 + IDM.s0, { maxBrake: TRAFFIC_BRAKE, maxAccel: IDM.a * 1.4 });
        m.a = (n.v - m.v) / dt; m.s = n.x; m.v = n.v; brakeStep({ brake: m.brake, brakeT: m.brakeT }, m, dt);
        if ((q.to === 'ours' || q.to === 'theirs') && m.s >= q.end) { const p = J.place(m); state.cars.push({ id: m.id, kind: q.to === 'ours' ? 'preceding' : 'oncoming', x: p.x, v: m.v, a: m.a, ln: q.ln, brake: m.brake, brakeT: m.brakeT, jr: { k, path: null } }); }
        else if (m.s < q.end) keep.push(m); } }
    state.cross = keep;
  }
  function advanceTraffic(src, state, own, t, ownV) {
    const next = [], plan = roadPlan(src); if (plan) { state.cross = state.cross || []; seedSide(src, state, own, t);
      state.ask = {}; for (const m of state.cross) { m.w = !m.go && m.path.stop - m.s < 1.5 ? (m.w || 0) + IDM.dt : 0; if (m.w > 20) state.ask[m.k] = true; }
      for (const c of state.cars) if (c.jr && c.jr.path) { c.jr.w = !c.jr.enter && Math.abs(c.jr.start - c.x) < 1.5 ? (c.jr.w || 0) + IDM.dt : 0; if (c.jr.w > 20) state.ask[c.jr.k] = true; } }
    for (const kind of ['oncoming', 'preceding']) {
      const dir = kind === 'oncoming' ? -1 : 1, cars = state.cars.filter((c) => c.kind === kind).sort((a,b) => dir * (b.x - a.x)), ahead = []; let leader = null;
      for (const c of cars) {
        const ln = plan ? laneOf(src, c) : 0; if (plan) { leader = ahead[ln] || null; if (dir > 0 && ln === 0 && ownV !== undefined && c.x < own && (!leader || leader.x > own)) leader = { x: own - 2.2, v: ownV }; const b = RF.Junction.blocker(state.cross, c.x, dir, roadLane(c, c.x, src.lane)); if (b && (!leader || dir * b.x < leader.x)) leader = { x: dir * b.x, v: b.v }; }   // 12-24: a car behind us in our lane follows us (a lane that ends can put it there); it used to drive through us
        if (c.turn) {
          const v = c.v + Math.max(-TRAFFIC_BRAKE * IDM.dt, Math.min(IDM.a * IDM.dt, TURN_SPEED - c.v));
          c.turn.s += (c.v + v) * IDM.dt / 2; c.a = (v - c.v) / IDM.dt; c.v = v;
          const pose = turnPose(c); c.x = pose.x; if (plan) brakeStep({ brake: c.brake, brakeT: c.brakeT }, c, IDM.dt); next.push(c);
          if (Math.abs(pose.off) < 3.2) leader = { x: c.x, v: c.v * Math.cos(pose.yaw) };
          continue;
        }
        const route = junctionPlan(src, c), turning = route && route.take;
        let desired = Math.min(approachSpeed(src, c), src.traffic.logic || !(src.tiles && src.tiles.mountain) ? Infinity : TRAFFIC_SPEED[c.kind]), stop = stopFor(src, c, t);
        if (plan) desired = laneSpeed(src, c, approachSpeed(src, c));
        const jr = plan ? sideRoute(src, c, plan) : null;
        if (jr && jr.path) { const J = RF.Junction, j = J.at(plan, jr.k), left = dir * (jr.start - c.x); desired = Math.min(desired, Math.sqrt(J.V_TURN ** 2 + 2 * IDM.b * Math.max(0, left)));
          const all = !jr.enter && left < 9 ? mainCars(src, state, j, own, ownV, t) : null; if (all && !all.find((o) => o.id === c.id).held && J.go(j, { id: c.id, path: jr.path, s: 0, v: Math.min(c.v, J.V_TURN) }, all, state.cross.filter((m) => m.k === jr.k), J.signal(j, t))) jr.enter = true;
          if (!jr.enter) stop = Math.min(stop === undefined ? Infinity : stop, dir * jr.start + IDM.length / 2 + IDM.s0); }
        if (turning) {
          desired = Math.min(desired, Math.sqrt(TURN_SPEED * TURN_SPEED + 2 * IDM.b * Math.max(0, route.start - c.x)));
          const distance = Math.max(0, route.start - c.x), eta = 2 * distance / Math.max(1, c.v + TURN_SPEED);
          // Reserve only after this car has cleared its signal: a red wait must not consume the accepted gap.
          if (!route.enter && distance < 8 && turnClear(src, state.cars, route, c.id, eta, t)) route.enter = true;
          if (!route.enter) stop = Math.min(stop === undefined ? Infinity : stop, route.start + IDM.length / 2 + IDM.s0);
        }
        const n = idmStep(Object.assign({}, c, { x: dir * c.x }), leader, IDM.dt, desired, stop, { maxBrake: TRAFFIC_BRAKE, maxAccel: approachAcceleration(src, c, route), soft: !!plan });
        n.x *= dir;
        if (src.tiles && src.tiles.mountain && dir < 0) n.x = laneAdvance(src,c.x,n.x-c.x,src.lane);
        if (turning && n.x >= route.start - 1e-7 && route.enter) {
          n.turn = { k: route.k, t, x: route.start, side: route.side, radius: route.side > 0 ? 5.1 : 3, s: Math.max(0, n.x - route.start) };
          n.x = turnPose(n).x;
        }
        if (plan) brakeStep(c, n, IDM.dt);
        if (jr && jr.path && jr.enter && dir * (n.x - jr.start) >= 0) { const m = { id: n.id, k: jr.k, at: RF.Junction.at(plan, jr.k).s, path: jr.path, s: dir * (n.x - jr.start), v: n.v, go: true, a: n.a || 0, brake: !!n.brake, brakeT: n.brakeT || 0 }; state.cross.push(m); ahead[ln] = { x: dir * n.x, v: n.v * .3 }; continue; }
        next.push(n); leader = { x: dir * n.x, v: n.v }; if (plan) ahead[ln] = leader;
      }
    }
    if (plan) { state.cars = next; advanceSide(src, state, own, t, ownV); }
    state.cars = (plan ? state.cars : next).filter((c) => c.x > own - 100 && c.x < own + 2100 && (!c.turn || Math.abs(turnPose(c).off) < 35));
  }
  // Put our car somewhere else on the road (the endless road's "Go to"): traffic starts afresh around it, the clock keeps running.
  function jumpTo(dist) { const st = S(V.ui); st.dist = st.total = dist; st.camera = { x: dist, v: Math.min(st.camera && st.camera.v || 0, 14) }; V.adapt = null; if (!st.playing) RF.SpecUI.setDV(V.ui, 'playing', false); }   // paused: draws the new place
  // The live camera is a through driver. Following replaces the old queue-pushing escape; slider speed remains its target.
  function cameraStep(src, camera, dt, t) {
    const desired = Math.max(0, src.traffic.speed / 3.6);
    if (!src.traffic.logic && !(src.tiles && src.tiles.mountain)) return Object.assign({}, camera, { x: camera.x + desired * dt, v: desired });
    // Slider 0 (stopped): brake at IDM's comfortable rate to a full stop. idmAcceleration floors v0 at 0.1 m/s (traffic needs that), which would leave us creeping.
    if (desired <= 0) { const v = Math.max(0, camera.v - IDM.b * dt); return Object.assign({}, camera, { x: camera.x + 0.5 * (camera.v + v) * dt, v, a: dt > 0 ? (v - camera.v) / dt : 0 }); }
    trafficCars(src, camera.x, t);
    let leader = null;
    const plan = roadPlan(src); if ((src.traffic.logic || plan) && src.traffic.preceding) for (const c of src.traffic.state ? src.traffic.state.cars : []) {
      if (c.kind !== 'preceding' || c.x <= camera.x || (c.turn && Math.abs(turnPose(c).off) >= 3.2) || plan && laneOf(src, c)) continue;
      if (!leader || c.x < leader.x) leader = { x: c.x, v: c.turn ? c.v * Math.cos(turnPose(c).yaw) : c.v };
    }
    if (plan && src.traffic.state) { const b = RF.Junction.blocker(src.traffic.state.cross, camera.x, 1, 0); if (b && (!leader || b.x < leader.x)) leader = b; }
    const c = Object.assign({}, camera, { id: 'camera', kind: 'preceding' }), stop = src.traffic.logic || plan ? stopFor(src, c, t) : undefined;
    return idmStep(c, leader, dt, Math.min(desired, approachSpeed(src, c)), stop, { maxBrake: TRAFFIC_BRAKE, maxAccel: approachAcceleration(src, c) });
  }
  function logicCars(src, dist, t) {
    const tr = src.traffic; if (tr.frame && tr.frame.dist === dist && tr.frame.t === t) return tr.frame.cars;
    let st = tr.state;
    // Enabling, seeking backwards or jumping the camera starts a new seeded local stream; normal play never reinitialises.
    if (!st || t < st.time - 1e-8 || (t === st.time && dist !== st.dist) || Math.abs(dist - st.dist) > 200 || t - st.time > 5) {
      st = tr.state = { time: t, tick: 0, epoch: t, dist, cars: [], seen: new Set() }; seedTraffic(src, st, dist, t, true);
    }
    if (t > st.time) st.ownV = Math.max(0, (dist - st.dist) / (t - st.time));
    const tick = Math.floor((t - st.epoch) / IDM.dt + 1e-8);
    for (; st.tick < tick; st.tick++) {
      const time = st.epoch + (st.tick + 1) * IDM.dt, f = t === st.time ? 1 : (time - st.time) / (t - st.time), own = st.dist + (dist - st.dist) * f;
      if (SUBTICK) st.prevX = new Map(st.cars.map((c) => [c.id, c.x]));   // TSUB: the positions before this step, to interpolate from
      seedTraffic(src, st, own, time, false); advanceTraffic(src, st, own, time, st.ownV);
    }
    st.time = t; st.dist = dist;
    const cars = [];
    // TSUB: the traffic pose is stepped at 20 Hz; with the option on, the drawn pose is interpolated between the last two steps.
    // At frac 0 exactly the pose is the previous one too (12-26): using the new one there threw every car one step ahead for one frame.
    // frac runs 0 (just after a tick: the pose is the previous tick's, the usual one-tick render lag) to 1 (the next tick's pose).
    // A car without a predecessor (newly seeded) and a turning car keep their tick pose.
    const frac = SUBTICK ? Math.max(0, Math.min(1, (t - (st.epoch + st.tick * IDM.dt)) / IDM.dt)) : 0;
    for (const c of st.cars) {
      if (!tr[c.kind]) continue;
      let cx = c.x;
      if (SUBTICK && !c.turn && st.prevX && st.prevX.has(c.id)) { const px = st.prevX.get(c.id); cx = px + (c.x - px) * frac; }
      const pose = c.turn ? turnPose(c, t) : { x: cx, off: 0, yaw: 0 }, rel = pose.x - dist;
      if (rel < (RF.Touge.plan && c.kind === 'preceding' ? -95 : -6) || rel > (tr.cull || CULL)) continue;   // endless road: a car coming up behind lights the road before it is level with us
      cars.push({ id: c.id, kind: c.kind, rel, off: (RF.Touge.plan ? roadLane(c, pose.x, src.lane) : c.kind === 'oncoming' ? src.lane : 0) + pose.off, yaw: pose.yaw, v: c.v, turning: !!c.turn, brake: !!c.brake, ...(c.jr && c.jr.path && Math.abs(c.jr.start - c.x) < 55 ? { ind: c.jr.path.turn, on: RF.Junction.blink(c.id, t) } : {}) });
    }
    // cars on the side roads: drawn with their headlamps when we are in front of them, with their tail lamps when we are behind (a model has one or the other)
    if (roadPlan(src) && (tr.oncoming || tr.preceding)) for (const m of st.cross || []) { const s = m.s + (SUBTICK ? m.v * (frac - 1) * IDM.dt : 0), q = RF.Junction.place({ ...m, s: Math.max(0, s) }), rel = q.x - dist; if (rel < -60 || rel > (tr.cull || CULL)) continue;
      const front = Math.cos(q.yaw) * -rel + Math.sin(q.yaw) * -q.off > 0, yaw = front ? q.yaw - Math.PI : q.yaw; cars.push({ id: m.id, kind: front ? 'oncoming' : 'preceding', side: true, rel, off: q.off, yaw, v: m.v, turning: true, brake: !!m.brake, ...(m.path.turn !== 'straight' && m.s < m.path.L0 + m.path.R * 1.3 ? { ind: m.path.turn, on: RF.Junction.blink(m.id, t) } : {}) }); }
    return cars;
  }
  const copyTraffic = (s) => s && Object.assign({}, s, { cars: s.cars.map((c) => Object.assign({}, c, { route: c.route && Object.assign({}, c.route) }, c.jr ? { jr: { ...c.jr } } : {}, c.turn ? { turn: Object.assign({}, c.turn) } : {})), seen: new Set(s.seen) }, s.cross ? { cross: s.cross.map((m) => ({ ...m })), arms: { ...s.arms } } : {});
  // Rotate the whole car around its centre (including emitter normals), so it stays rigid on a bend.
  // BT: the headlamp table per car. A car with a pick from the shuffle pool gets its own beam and colour; every other car gets the
  // one Headlamp.apply call the built-in path always made, so with no pool the output is unchanged.
  function applyTrafficHeadlamps(out, src, p) {
    const base = { mode: src.traffic.onMode, kcd: src.traffic.onKcd, lut: p.lowLut || p.lut, conv: p.conv, seed: src.traffic.seed };
    const own = p.trafficTint, dye = (obs, t) => { for (const ob of obs) if (ob.headlamp) { ob.emit = ob.emit.map((v, i) => v * t[i]); ob.beamTint = t; } };
    if (!p.trafficPool) { D.Headlamp.apply(out, base); if (own) dye(out, own); return; }
    const plain = [], byPick = new Map();
    for (const ob of out) { if (!ob.headlamp) continue; const pk = D.trafficPickOf(p, ob.traffic); if (!pk) plain.push(ob); else { if (!byPick.has(pk)) byPick.set(pk, []); byPick.get(pk).push(ob); } }
    D.Headlamp.apply(plain, base); if (own) dye(plain, own);
    for (const [pk, obs] of byPick) {
      if (base.mode === 'high-dip') { D.Headlamp.apply(obs, { ...base, lut: pk.lut, conv: pk.conv, pickLow: true, tint: pk.tint, highTint: own }); for (const ob of obs) ob.beamTint = pk.tint; continue; }   // HB: the colour tints the low half only; apply does it
      D.Headlamp.apply(obs, { ...base, lut: pk.lut, conv: pk.conv }); dye(obs, pk.tint);
    }
  }
  // The endless road: which lane a car keeps to, from its id; sideways places follow the road's own width, so a lane that ends squeezes the car over smoothly.
  function roadLane(car, x, lane) {
    const e = RF.Touge.plan.section(x, lane), i = car.ln === undefined ? RF.RoadPlan.hash(car.id) % 3 : car.ln, room = (w) => Math.max(0, Math.min(i, w / lane - 1));
    return car.kind === 'oncoming' ? e.theirsR + lane * (.5 + room(e.left - e.theirsR)) : lane * room(e.oursL - e.right);
  }
  function trafficObjects(src, cars, A, p) {
    const out = [];
    for (const car of cars) {
      const q = A ? A.at(car.rel, car.off) : { p: [car.rel, car.off], t: [1, 0] }, yaw = Math.atan2(q.t[1], q.t[0]) + (car.yaw || 0), c = car.yaw ? Math.cos(yaw) : q.t[0], sn = car.yaw ? Math.sin(yaw) : q.t[1];
      const model = car.ind ? signalled(src.traffic.models[car.kind], car) : src.traffic.models[car.kind], tail = RF.Touge.plan ? model.find((ob) => ob.taillamp) : null, red = (car.brake ? LAMP_CD.stop : LAMP_CD.tail) / LAMP_CD.model;
      for (const ob of tail && car.brake ? model.concat(chmslOf(tail)) : model) {
        const n = Object.assign({}, ob, { x: q.p[0] + ob.x * c - ob.y * sn, y: q.p[1] + ob.x * sn + ob.y * c, bs: undefined, traffic: car.id, modelId:car.id });
        if (ob.detail) n.detail = {...ob.detail,x:q.p[0]+ob.detail.x*c-ob.detail.y*sn,y:q.p[1]+ob.detail.x*sn+ob.detail.y*c,yaw:ob.detail.yaw+yaw,id:car.id};
        if (tail && ob.taillamp && !ob.chmsl) n.emit = ob.emit.map((v) => v * red);
        if (ob.k === 'box') n.yaw = (ob.yaw || 0) + yaw;
        if (ob.k === 'disc') { n.nx = ob.nx * c - ob.ny * sn; n.ny = ob.nx * sn + ob.ny * c; }
        out.push(n);
      }
    }
    if (p && src.traffic && src.traffic.onMode !== 'manual') applyTrafficHeadlamps(out, src, p);
    return out;
  }
  const placedObjects = (p, dist, t, tauOf) => D.Models.actors(place(p.src, dist, p.A, tauOf, p.detailedModels?null:dimFoliage(p), D.Models.deerEnabled(p)).concat(trafficObjects(p.src, trafficCars(p.src, dist, t), p.A, p)),p.detailedModels);
  // Same eye illuminance as Road.model.lux: far-field intensity / distance² × incidence cosine. Driver faces back along their lane, eye 1.1 m up.
  function eyeLux(p, car) {
    if (p.touge && p.A && p.A.touge) return RF.Touge.eyeLux(p, car);
    const q = p.A ? p.A.at(car.rel, car.off) : { p: [car.rel, car.off], t: [1, 0] }; let E = 0;
    for (const L of p.lamps) {
      const dx = q.p[0] - L[0], dy = q.p[1] - L[1], dz = 1.1 - L[2], r2 = dx * dx + dy * dy + dz * dz, cos = (dx * q.t[0] + dy * q.t[1]) / Math.sqrt(r2);
      if (!(cos > 0) || !(dx > 0)) continue;
      E += D.ownBeamAt(p, dx, dy, dz, L[1]) * cos / r2;
    }
    return E;
  }
  const flashState = () => ({ n: 0, seen: new Set() });
  function countFlashes(state, p, dist, t) {
    if (p.src.tiles) p = Object.assign({}, p, { A: p.src.tiles.mountain ? RF.Touge.route(dist,p.lane,!!p.touge,!!(p.touge&&p.terrainDetail)) : tileA(p, dist) });
    if (p.touge && !p.src.tiles) p = Object.assign({}, p, { A: RF.Touge.elevate(Object.assign({}, p.A), dist, p.lane, false) });   // elevatedView: a flat scene's arc through the 3D pipeline (height 0); copy — never mutate the shared I.A
    const cars = trafficCars(p.src, dist, t); state.cars = cars; state.p = p;      // scene details reads these (pointers only)
    for (const car of cars) if (car.kind === 'oncoming' && car.rel > 0 && eyeLux(p, car) > 1 && !state.seen.has(car.id)) { state.seen.add(car.id); state.n++; }
    // IDs behind this monotonically advancing stream can never return; keep only the small visible window.
    if (p.src.traffic && p.src.traffic.density) {
      const k0 = p.src.traffic.logic ? -Infinity : Math.floor((dist + TRAFFIC_SPEED.oncoming * t - 6) / (PERIOD / p.src.traffic.density));
      const active = p.src.traffic.logic && new Set((p.src.traffic.state ? p.src.traffic.state.cars.filter((c) => c.x - dist >= -6) : cars).map((c) => c.id));
      for (const id of state.seen) if (+id.split(':')[1] < k0 || (active && !active.has(id))) state.seen.delete(id);
    }
    return state.n;
  }
  // ---------------------------------------------------------------- optional route tiles (200 m each, bends only in the middle 100 m)
  const TILE_LEN = 200, TILE_KINDS = ['straight', '250R', '250L', '150R', '150L', 'intersection', 't-junction', 'urban'];
  // weights (SP3, optional): a multiplier per kind; a kind not named counts 1. Absent, or every weight 1, is the old pick floor(R x 8), byte for byte.
  // The kind takes one draw either way, so side and phase never move with the weights.
  function pickKind(R, weights) {
    if (!weights) return TILE_KINDS[Math.floor(R() * TILE_KINDS.length)];
    let total = 0; const cum = TILE_KINDS.map((kd) => (total += weights[kd] === undefined ? 1 : Math.max(0, +weights[kd] || 0)));
    if (!(total > 0)) return TILE_KINDS[Math.floor(R() * TILE_KINDS.length)];
    const u = R() * total, i = cum.findIndex((c) => u < c);
    return i < 0 ? TILE_KINDS[TILE_KINDS.length - 1] : TILE_KINDS[i];
  }
  function roadTile(seed, k, weights) {
    const R = D.rng((Math.imul(seed | 0, 2654435761) ^ Math.imul(k + 1, 0x85EBCA6B)) >>> 0), kind = pickKind(R, weights);
    return { k, s0: k * TILE_LEN, kind, curvature: /[RL]$/.test(kind) ? (kind.endsWith('L') ? 1 : -1) / parseInt(kind, 10) : 0, side: R() < 0.5 ? -1 : 1, phase: Math.floor(R() * 50) };
  }
  // §2-endless (prototype, behind `endlessRoad`, default OFF): biome tiles with coherent chaining, per-tile props.
  // Biome = one per 16-tile block (3.2 km), seeded — an endless walk through open/forest/city/mountain. Kinds per biome:
  // junctions only in city, switchbacks (a curve answers the previous curve with the opposite sign) in mountain, and a
  // no-loop rule: never three same-sign curves in a row — so the road cannot circle back on itself. The old tight-S
  // clause (opposite curve right after a >=250 m curve flattened) is dropped (B11): it matched every curve kind and only
  // fought the mountain switchbacks, not loops. Deterministic in (seed, k); OFF (no recipe) = the shipped roadTile byte for byte.
  const ENDLESS_BIOMES = ['open', 'forest', 'city', 'mountain'];
  const ENDLESS_PROPS = { open: { lampGap: 100, lampStyle: 'mast', density: 1, speed: 80, deer: 0.5, bushes: 2 }, forest: { lampGap: 0, lampStyle: 'cobra', density: 0.6, speed: 60, deer: 1, bushes: 4 }, city: { lampGap: 50, lampStyle: 'cobra', density: 2, speed: 50, deer: 0, bushes: 0 }, mountain: { lampGap: 0, lampStyle: 'low', density: 0.4, speed: 40, deer: 0.2, bushes: 2 } };   // lampStyle: open gets 9 m masts, city the 7 m cobra, mountain low 6 m (where lamps exist)
  // every kind must be named: pickKind counts an unnamed kind as weight 1
  const ENDLESS_WEIGHTS = { open: { straight: 3, '250R': 1, '250L': 1, '150R': 0.5, '150L': 0.5, intersection: 0, 't-junction': 0, urban: 0 }, forest: { straight: 3, '250R': 1, '250L': 1, '150R': 0, '150L': 0, intersection: 0, 't-junction': 0, urban: 0 }, city: { urban: 3, straight: 2, intersection: 0.7, 't-junction': 0.5, '250R': 0, '250L': 0, '150R': 0, '150L': 0 }, mountain: { straight: 1, '150R': 1, '150L': 1, '250R': 0, '250L': 0, intersection: 0, 't-junction': 0, urban: 0 } };
  // Anya 11-01 (preset loops): preset '<biome>-loop' forces one biome for the whole road (a continuous loop of that road
  // type, like a scene pick); 'switchbacks' = mountain; 'custom' reads the user JSON (endlessPresetCustom). 'off' and the
  // elevation presets keep the seeded biome walk byte-for-byte.
  const LOOP_BIOME = { 'open-loop': 'open', 'forest-loop': 'forest', 'city-loop': 'city', 'mountain-loop': 'mountain', switchbacks: 'mountain', 'highway-loop': 'open', 'gantry-loop': 'city', 'toll-loop': 'open', 'vms-loop': 'open' };   // highway-loop = open dual carriageway (multilane render implied)
  const LOOP_MULTILANE = { 'highway-loop': true, 'toll-loop': true };   // toll plaza needs the 2+2 cross-section
const LOOP_PROPS = { 'highway-loop': { speed: 110, density: 1.2, lampGap: 130 }, 'toll-loop': { speed: 90 }, switchbacks: { speed: 50, deer: 0.8 }, 'city-loop': { speed: 50, lampGap: 40, lampStyle: 'cobra', bushes: 4 }, 'gantry-loop': { speed: 60 }, 'mountain-loop': { speed: 60, deer: 0.8 } };   // per-loop sensible props; custom preset props still win
  function parseCustomPreset(txt) {   // user preset JSON: { biome?, mix?, weights?, grade?, tunnel?, crossing?, layby?, fuel? } — validated per key; unparsable -> null (= off)
    if (!txt || typeof txt !== 'string') return null;
    let j; try { j = JSON.parse(txt); } catch (e) { return null; }
    if (!j || typeof j !== 'object') return null;
    const out = {};
    if (j.biome && ENDLESS_BIOMES.includes(j.biome)) out.biome = j.biome;
    if (j.mix && typeof j.mix === 'object') { const m = {}; for (const b of ENDLESS_BIOMES) { const w = +j.mix[b]; if (Number.isFinite(w) && w >= 0) m[b] = w; } if (Object.keys(m).length) { const s = ENDLESS_BIOMES.reduce((a2, b) => a2 + (m[b] || 0), 0); if (s > 0) for (const b of ENDLESS_BIOMES) if (m[b]) m[b] /= s; out.mix = m; } }   // mix weights are shares of a whole, normalised before any clamp so {open:3,forest:1} keeps 75/25 ({open:1,forest:1} is 50/50, not 100% open)
    if (j.weights && typeof j.weights === 'object') { const w = {}; for (const k2 of Object.keys(ENDLESS_WEIGHTS.open)) { const v = +j.weights[k2]; if (Number.isFinite(v) && v >= 0) w[k2] = Math.min(10, v); } if (Object.keys(w).length) out.weights = w; }
    if (Array.isArray(j.grade) && j.grade.length === 2) { const [a, b] = j.grade.map(Number); if ([a, b].every(Number.isFinite) && Math.abs(a) <= 0.12 && Math.abs(b) <= 0.12) out.grade = [Math.min(a, b), Math.max(a, b)]; }
    else if (j.grade && typeof j.grade === 'object') { const g = {}; for (const bm of ['open', 'forest', 'city', 'mountain']) { const r = j.grade[bm]; if (Array.isArray(r) && r.length === 2) { const [a, b] = r.map(Number); if ([a, b].every(Number.isFinite)) { const lo = Math.min(0.12, Math.abs(Math.min(a, b))), hi = Math.min(0.12, Math.abs(Math.max(a, b))); g[bm] = [Math.min(lo, hi), Math.max(lo, hi)]; } } } if (Object.keys(g).length) out.gradeBiome = g; }   // per-biome grade ranges, clamped like the global range
    for (const f of ['tunnel', 'crossing', 'layby', 'fuel', 'works', 'toll', 'vms']) { const v = +j[f]; if (Number.isFinite(v)) out[f] = Math.min(0.5, Math.max(0, v)); }
    if (j.props && typeof j.props === 'object') { const pr = {}; if (Number.isFinite(+j.props.speed)) pr.speed = Math.min(130, Math.max(30, +j.props.speed)); if (Number.isFinite(+j.props.density)) pr.density = Math.min(3, Math.max(0, +j.props.density)); if (Number.isFinite(+j.props.lampGap)) pr.lampGap = Math.min(400, Math.max(0, +j.props.lampGap)); if (['mast', 'cobra', 'low'].includes(j.props.lampStyle)) pr.lampStyle = j.props.lampStyle; if (Number.isFinite(+j.props.deer)) pr.deer = Math.min(1, Math.max(0, +j.props.deer)); if (Number.isFinite(+j.props.bushes)) pr.bushes = Math.min(8, Math.max(0, +j.props.bushes)); if (Object.keys(pr).length) out.props = pr; }
    return Object.keys(out).length ? out : null;
  }
  function endlessBiome(seed, k, preset = 'off', custom = null) {
    if (preset && LOOP_BIOME[preset]) return LOOP_BIOME[preset];
    if (preset === 'custom' && custom) {
      if (custom.biome) return custom.biome;
      if (custom.mix) { const r = D.rng((Math.imul(seed | 0, 0x9E3779B1) ^ Math.imul(Math.floor(k / 16) + 1, 0x85EBCA6B)) >>> 0)(); let acc = 0; for (const b of ENDLESS_BIOMES) { acc += custom.mix[b] || 0; if (r < acc) return b; } return 'open'; }
    }
    return ENDLESS_BIOMES[Math.floor(D.rng((Math.imul(seed | 0, 0x9E3779B1) ^ Math.imul(Math.floor(k / 16) + 1, 0x85EBCA6B)) >>> 0)() * ENDLESS_BIOMES.length) % ENDLESS_BIOMES.length]; }
  const SWITCHBACK_WEIGHTS = { straight: 0.25, '250R': 0.1, '250L': 0.1, '150R': 4, '150L': 4, intersection: 0, 't-junction': 0, urban: 0 };   // switchbacks preset: hairpin-heavy
  function endlessTileRaw(seed, k, biome, custom = null, preset = 'off', axes = '') { const w = (custom && custom.weights) || (preset === 'switchbacks' ? SWITCHBACK_WEIGHTS : (axes ? RF.EndlessSettlementRoad.settlementRoadAt(seed, k, axes).tileWeights : ENDLESS_WEIGHTS[biome])); const t = roadTile(seed, k, w); t.biome = biome; return t; }   // the per-biome pick before the chaining rules (custom weights override; endless-road-v2: active axes swap in the settlement road class's tileWeights)
  // tileA: the tile road's route A; under elevatedView (p.touge pipeline on, not the pass) it goes through
  // RF.Touge.elevate with height 0, so the 3D pipeline renders it flat. Legacy: the plain 2D tileRoute.
  const tileA = (p, dist) => { const A2 = tileRoute(p.src.tiles.seed, dist, undefined, p.src.tiles.endless ? ((s2, k2) => endlessTile(s2, k2, p.src.tiles.preset, p.src.tiles.custom, p.src.tiles.axes)) : null);
    if (p.touge && !p.src.tiles.mountain) return p.src.tiles.endless ? RF.Touge.elevate(A2, dist, p.lane, true, endlessElev(p.src.tiles.seed, p.src.tiles.preset, !!p.src.tiles.terrain, p.src.tiles.custom, p.src.tiles.axes)) : RF.Touge.elevate(A2, dist, p.lane, false);
    return A2; };   // elevatedView: endless tiles ride the biome elevation (rolling hills / pass grades); plain tiles stay flat (height 0)
  // §2-endless elevation (rolling hills / forested pass): a seeded grade walk, one grade per 16-tile biome block
  // (mountain ±2–6%, open/forest ±0.5–1.5% rolling, city flat), lap-periodic like the pass so z(s) is O(1).
  const ENDLESS_BLOCK = 16 * 200;   // one biome block = 16 tiles = 3.2 km
  const endlessElevCache = new Map(), ENDLESS_ELEV_MAX = 16;
  function endlessGrade(seed, b, preset = 'off', custom = null, axes = '') {   // grade (rise/run) of biome block b, seeded from the block's biome; the preset sets the magnitudes
    if (axes) return RF.EndlessRelief.reliefGrade(seed, b, JSON.parse(axes));   // endless-road-v2 (pencroff): the relief axis decouples grade from biome
    const biome = endlessBiome(seed, b * 16, preset, custom), R = D.rng((Math.imul(seed | 0, 0x27D4EB2F) ^ Math.imul(b + 1, 0x9E3779B1)) >>> 0);
    if (preset === 'custom' && custom && custom.gradeBiome && custom.gradeBiome[biome]) { const g = custom.gradeBiome[biome]; return (R() < 0.5 ? -1 : 1) * (g[0] + (g[1] - g[0]) * R()); }   // custom per-biome grade range wins
    if (preset === 'custom' && custom && custom.grade) return (R() < 0.5 ? -1 : 1) * (custom.grade[0] + (custom.grade[1] - custom.grade[0]) * R());   // custom grade range
    if (biome === 'mountain') return (R() < 0.5 ? -1 : 1) * (preset === 'forested-pass' ? 0.04 + 0.04 * R() : preset === 'rolling-hills' ? 0.02 + 0.02 * R() : 0.02 + 0.04 * R());
    if (biome === 'city') return 0;
    return (R() < 0.5 ? -1 : 1) * (preset === 'forested-pass' ? 0.01 + 0.015 * R() : preset === 'rolling-hills' ? 0.008 + 0.012 * R() : 0.005 + 0.01 * R());   // open/forest: rolling
  }
  // §road-surfaces (Anya item 4, §7 RESOLVED): per-biome-block road surface, hash-seeded from (seed, block), constant within a 16-tile block like the biome
  const SURF_WEIGHTS = { open: [['fresh', .7], ['old', .2], ['concrete', .1]], city: [['concrete', .5], ['old', .4], ['fresh', .1]], mountain: [['fresh', .8], ['old', .2]], forest: [['old', .6], ['fresh', .4]] };
  function endlessSurface(seed, k, preset = 'off', custom = null) {
    const b = Math.floor(k / 16), biome = endlessBiome(seed, b * 16, preset, custom), R = D.rng((Math.imul(seed | 0, 0x5F3759DF) ^ Math.imul(b + 1, 0x9E3779B1)) >>> 0), w = SURF_WEIGHTS[biome] || SURF_WEIGHTS.open;
    const u = R(); let acc = 0; for (const [s2, p] of w) { acc += p; if (u < acc) return s2; } return w[w.length - 1][0];
  }
  const RAMP = 100;   // vertical-curve ramp at biome-block boundaries (m), like the pass's parabolas
  function endlessElev(seed, preset = 'off', terrain = false, custom = null, axes = '') {   // -> fn(absS, off) absolute elevation, deterministic in (seed, s, preset, custom); cumulative table extends lazily. terrain=true adds coarse verge undulation beyond the carriageway (opt-in via tileTerrain); the road stays on the pure grade walk
    const verge = (s, off) => {   // off-aware term: 0 on the carriageway, pass-like falloff + seeded noise beyond the edges
      const edge = 0.75 * 3.5 + 2.2, a = Math.abs(off);
      if (a <= edge) return 0;
      const fall = off < 0 ? Math.max(-24, (off + edge) * 3) : Math.min(24, (off - edge) * 0.9);
      const n = Math.sin((Math.floor(s / 20) * 12.9898 + Math.floor(off / 6) * 78.233 + seed * 3.7) * 43758.5453) * 0.5;
      return fall + n * Math.min(1, (a - edge) / 4) * 1.2;
    };
    const ck = seed + '|' + preset + '|' + (terrain ? 1 : 0) + '|' + JSON.stringify(custom || 0) + '|' + (axes || ''); if (endlessElevCache.has(ck)) return endlessElevCache.get(ck);
    if (endlessElevCache.size >= ENDLESS_ELEV_MAX) endlessElevCache.delete(endlessElevCache.keys().next().value);   // bounded: one entry per edited custom preset would otherwise leak
    if (axes) {   // endless-road-v2 (pencroff): the grade walk comes from RF.EndlessRelief, the verge term stays
      const rf = RF.EndlessRelief.reliefHeightFn(seed, JSON.parse(axes));
      const fn = (s, off) => { const z = rf(s); return terrain && off ? z + verge(s, off) : z; };
      endlessElevCache.set(ck, fn);
      return fn;
    }
    const g = [], cum = [0];   // g[b] = block grade; within a block the grade ramps g[b-1]->g[b] over the first RAMP m and g[b]->g[b+1] over the last
    // one vertical curve per block edge, centred on it: the last RAMP m of block b ramp g[b] -> (g[b]+g[b+1])/2 and the first RAMP m of
    // block b+1 carry on to g[b+1], so the grade is continuous at the edge (both halves used to ramp the full g[b] -> g[b+1], and the
    // slope snapped back to g[b] at every edge: a 2-9 % grade kink every 3.2 km)
    const mid = (b) => (g[b - 1 < 0 ? 0 : b - 1] + g[b]) / 2;
    const blockZ = (b) => RAMP * (mid(b) + g[b]) / 2 + (ENDLESS_BLOCK - 2 * RAMP) * g[b] + RAMP * (g[b] + mid(b + 1)) / 2;
    const ensure = (b) => { while (g.length <= b + 1) { const i = g.length; g.push(endlessGrade(seed, i, preset, custom)); if (i > 0) cum[i] = cum[i - 1] + blockZ(i - 1); } };
    ensure(1);
    const zAt = (s) => {
      const b = Math.max(0, Math.floor(s / ENDLESS_BLOCK)); ensure(b);
      const u = s - b * ENDLESS_BLOCK, g0 = g[b], m0 = mid(b), m1 = mid(b + 1);
      if (u < RAMP) return cum[b] + m0 * u + (g0 - m0) * u * u / (2 * RAMP);
      if (u > ENDLESS_BLOCK - RAMP) { const w = u - (ENDLESS_BLOCK - RAMP); return cum[b] + RAMP * (m0 + g0) / 2 + (ENDLESS_BLOCK - 2 * RAMP) * g0 + g0 * w + (m1 - g0) * w * w / (2 * RAMP); }
      return cum[b] + RAMP * (m0 + g0) / 2 + g0 * (u - RAMP);
    };
    const fn = (s, off) => { const z = zAt(s); return terrain && off ? z + verge(s, off) : z; };
    endlessElevCache.set(ck, fn);
    return fn;
  }
  function endlessVerge(seed, k, preset = 'off', custom = null, axes = '') {   // §2-endless verge: per-tile scenery descriptor for the tile loop — biome-specific props with a ramp blending across biome-block boundaries. When axes is non-empty (endless-road-v2), the cover+water axis values drive the scenery (barbicane 11-11).
    if (axes) {
      // endless-road-v2: per-tile cover+water scenery from the axis scheduler
      const cfg = RF.EndlessAxes.parse(axes), tl = RF.EndlessAxes.timeline(seed, cfg, Infinity);
      const cover = RF.EndlessAxes.valueAt(tl.axes.cover, k), water = RF.EndlessAxes.valueAt(tl.axes.water, k);
      const cw = RF.EndlessCoverWater.coverWaterAt(seed, k, { cover, water });
      return { biome: cw.cover, ramp: 1, trees: cw.trees, rocks: cw.rocks, buildings: 0, fence: cw.fence, rail: false, creek: cw.creek, suburb: false,
        bushes: cw.bushes, deer: cw.deer, waterWidth: cw.waterWidth, waterFeature: cw.waterFeature, bridgeProb: cw.bridgeProb };   // v2 fields: bushes/deer replace the biome-props values (read below)
    }
    const biome = endlessBiome(seed, Math.floor(k / 16) * 16, preset, custom), R = D.rng((Math.imul(seed | 0, 0x85EBCA6B) ^ Math.imul(k + 1, 0xC2B2AE35)) >>> 0);
    const kk16 = ((k % 16) + 16) % 16, ramp = kk16 === 15 ? 0.4 : kk16 === 0 ? 0.6 : 1;   // ((k%16)+16)%16: JS % keeps the sign, so negative tiles need the wrap too
    const v = { biome, ramp, trees: 0, rocks: 0, buildings: 0, fence: false, rail: false, creek: 0, suburb: false };
    if (biome === 'forest') v.trees = Math.round((2 + 2 * R()) * ramp);
    if (biome === 'mountain') { v.rocks = Math.round((2 + 2 * R()) * ramp); v.rail = true; }
    if (biome === 'city') v.buildings = Math.round((1 + R()) * ramp);
    if (biome === 'open') {   // open verge content: fence, plus seeded creekside / suburbia tiles
      v.fence = ramp > 0.5;
      if (preset === 'culvert-loop' || R() < 0.22 * ramp) v.creek = R() < 0.5 ? -1 : 1;   // a creek runs beside the road on one side (culvert-loop: every open tile)
      else if (R() < 0.18) v.suburb = true;   // suburbia: a house + driveway + parked car
    }
    return v;
  }
  const ML_LANE = 3.7, ML_MEDIAN = 3;   // §2-multilane phase 0: highway lane width for the RENDER cross-section (Anya 10-31: the spec lane stays for the solver; 3.7 m is the usual motorway lane); median 3 m
  function mlLanes(lane = ML_LANE, median = ML_MEDIAN) {   // §2-multilane phase 0 cross-section (animation-only; the solver keeps the two-lane road): y is LEFT of the own-lane centre. own [-h,h], right lane centre -lane, median [h, h+median], oncoming lane centres lane+median and 2*lane+median
    const h = lane / 2;
    return { h, right: -lane, med0: h, med1: h + median, medC: h + median / 2, onc0: lane + median, onc1: 2 * lane + median, oncMid: h + median + lane, outerR: -(h + lane), outerL: h + median + 2 * lane };
  }
  // endlessTile memo: (seed, k, preset, custom, axes) -> the finished tile. Callers only read tiles. FIFO-bounded.
  const ENDLESS_MEMO_MAX = 4096, endlessMemo = new Map(), customKeys = new WeakMap();
  const customKeyOf = (c) => { if (!c) return ''; let s = customKeys.get(c); if (s === undefined) { s = JSON.stringify(c); customKeys.set(c, s); } return s; };
  // The chaining rules read the ADJUSTED k-1 / k-2 tiles. A chain resets (raw neighbours) at k <= 0 and every ENDLESS_CHAIN_RESET
  // tiles, so a tile depends on a bounded, query-order-independent window even when the weights allow no straights.
  const ENDLESS_CHAIN_RESET = 256;
  function endlessTile(seed, k, preset = 'off', custom = null, axes = '') {
    const ck = customKeyOf(custom), key = (seed | 0) + '|' + k + '|' + preset + '|' + ck + '|' + axes, hit = endlessMemo.get(key);
    if (hit) return hit;
    const chained = k > 0 && k % ENDLESS_CHAIN_RESET !== 0;
    if (chained) {   // fill the chain bottom-up so the neighbour lookups below hit the memo (no deep recursion)
      let j = k - 1; const has = (i) => endlessMemo.has((seed | 0) + '|' + i + '|' + preset + '|' + ck + '|' + axes);
      while (j > 0 && j % ENDLESS_CHAIN_RESET !== 0 && !has(j)) j--;
      for (let i = Math.max(j - 1, k - 2 - ENDLESS_CHAIN_RESET); i < k; i++) if (!has(i)) endlessTile(seed, i, preset, custom, axes);
    }
    const t = endlessTileShaped(seed, k, preset, custom, chained, axes);
    endlessMemo.set(key, t); if (endlessMemo.size > ENDLESS_MEMO_MAX) endlessMemo.delete(endlessMemo.keys().next().value);
    return t;
  }
  function endlessTileShaped(seed, k, preset, custom, chained, axes) {
    const biome = endlessBiome(seed, k, preset, custom), t = endlessTileRaw(seed, k, biome, custom, preset, axes);
    const prev = (i) => chained ? endlessTile(seed, i, preset, custom, axes) : endlessTileRaw(seed, i, endlessBiome(seed, i, preset, custom), custom, preset, axes);
    const p1 = prev(k - 1), p2 = k > 1 ? prev(k - 2) : null;   // no-loop window (adjusted tiles when chained)
    if (biome === 'mountain' && k > 0) {   // switchbacks: a curve answers the previous curve with the opposite sign
      if (p1.curvature !== 0 && t.kind !== 'straight') { t.kind = p1.curvature > 0 ? '150R' : '150L'; t.curvature = (t.kind.endsWith('L') ? 1 : -1) / 150; }
    }
    if (t.curvature !== 0 && p1.curvature !== 0 && p2 && Math.sign(t.curvature) === Math.sign(p1.curvature) && Math.sign(p1.curvature) === Math.sign(p2.curvature)) { t.kind = 'straight'; t.curvature = 0; }
    // tight-S clause dropped (B11): it matched every curve kind (|c| >= 1/250), flattening all S-bends and fighting the mountain switchbacks
    t.props = Object.assign({}, ENDLESS_PROPS[biome], LOOP_PROPS[preset] || {}, custom && custom.props);   // loop preset props, then custom preset props win (speed cap, density, l
    t.surface = endlessSurface(seed, k, preset, custom);   // §road-surfaces: biome-block surface (Anya item 4 §7 set)amps, deer, bushes)
    t.tunnel = false;
    if (biome === 'forest' || biome === 'mountain') { const R2 = D.rng((Math.imul(seed | 0, 0x51633E2D) ^ Math.imul(k + 7, 0x9E3779B1)) >>> 0), Rn = (kk) => D.rng((Math.imul(seed | 0, 0x51633E2D) ^ Math.imul(kk + 7, 0x9E3779B1)) >>> 0)();
      const tp = custom && custom.tunnel != null ? custom.tunnel : 0.10; if (R2() < tp && t.kind === 'straight' && Rn(k - 1) >= tp && Rn(k + 1) >= tp) t.tunnel = true; }   // §2-tunnel: seeded straight tunnel tiles, never back-to-back (neighbour hash)
    t.crossing = false;
    if (biome === 'open' && t.kind === 'straight') { const R3 = D.rng((Math.imul(seed | 0, 0x2545F491) ^ Math.imul(k + 11, 0x4F6CDD1D)) >>> 0), Rn2 = (kk) => D.rng((Math.imul(seed | 0, 0x2545F491) ^ Math.imul(kk + 11, 0x4F6CDD1D)) >>> 0)();
      if (R3() < (custom && custom.crossing != null ? custom.crossing : 0.08) && Rn2(k - 1) >= (custom && custom.crossing != null ? custom.crossing : 0.08) && Rn2(k + 1) >= (custom && custom.crossing != null ? custom.crossing : 0.08)) { const Tn = (kk) => { const b = endlessBiome(seed, kk, preset, custom); return (b === 'forest' || b === 'mountain') && D.rng((Math.imul(seed | 0, 0x51633E2D) ^ Math.imul(kk + 7, 0x9E3779B1)) >>> 0)() < 0.10; }; if (!Tn(k - 1) && !Tn(k + 1)) t.crossing = true; } }   // §2-crossing: seeded level crossings in the open biome, never adjacent to another crossing or a tunnel (hash neighbours — endlessTile is not memoized)
    t.layby = false;
    if (biome === 'open' && t.kind === 'straight') { const R4 = D.rng((Math.imul(seed | 0, 0x165667B1) ^ Math.imul(k + 23, 0x27D4EB2F)) >>> 0);
      const lp = custom && custom.layby != null ? custom.layby : 0.07; if (R4() < lp && !t.crossing) { const Ln = (kk) => D.rng((Math.imul(seed | 0, 0x165667B1) ^ Math.imul(kk + 23, 0x27D4EB2F)) >>> 0)() >= lp; if (Ln(k - 1) && Ln(k + 1)) t.layby = true; } }   // layby: seeded open tiles, never adjacent, never on a crossing tile
    t.fuel = false;
    if (biome === 'open' && t.kind === 'straight') { const R5 = D.rng((Math.imul(seed | 0, 0x6D2B79F5) ^ Math.imul(k + 41, 0x85EBCA6B)) >>> 0);
      const fp = custom && custom.fuel != null ? custom.fuel : 0.05; if (R5() < fp && !t.crossing && !t.layby) { const Fn = (kk) => D.rng((Math.imul(seed | 0, 0x6D2B79F5) ^ Math.imul(kk + 41, 0x85EBCA6B)) >>> 0)() >= fp; if (Fn(k - 1) && Fn(k + 1)) t.fuel = true; } }   // custom scales the main roll only; the neighbour guard probes at a fixed 0.05 roll   // fuel station: seeded open tiles, never on a layby/crossing tile; never adjacent at the default 0.05, only approximately so for custom.fuel above that
    t.view = false;
    if (biome === 'mountain' && t.kind === 'straight') { const R6 = D.rng((Math.imul(seed | 0, 0xC2B2AE35) ^ Math.imul(k + 53, 0x165667B1)) >>> 0);
      if (R6() < 0.08 && !t.tunnel) { const Vn = (kk) => D.rng((Math.imul(seed | 0, 0xC2B2AE35) ^ Math.imul(kk + 53, 0x165667B1)) >>> 0)() >= 0.08; if (Vn(k - 1) && Vn(k + 1)) t.view = true; } }   // viewpoint: seeded mountain tiles, never on a tunnel tile, never adjacent
    t.sos = false;
    if ((biome === 'forest' || biome === 'mountain') && t.kind === 'straight') { const R7 = D.rng((Math.imul(seed | 0, 0x9E3779B9) ^ Math.imul(k + 67, 0xC2B2AE35)) >>> 0);
      if (R7() < 0.10 && !t.tunnel && !t.view) t.sos = true; }   // SOS emergency niche: seeded forest/mountain tiles, never on tunnel/view tiles
    t.picnic = false;
    if (biome === 'forest' && t.kind === 'straight') { const R8 = D.rng((Math.imul(seed | 0, 0x27D4EB2F) ^ Math.imul(k + 79, 0x9E3779B9)) >>> 0);
      if (R8() < 0.08 && !t.tunnel && !t.sos) { const Pn = (kk) => D.rng((Math.imul(seed | 0, 0x27D4EB2F) ^ Math.imul(kk + 79, 0x9E3779B9)) >>> 0)() >= 0.08; if (Pn(k - 1) && Pn(k + 1)) t.picnic = true; } }   // picnic area: seeded forest tiles, never on tunnel/SOS tiles, never adjacent
    t.wild = false;
    if (biome === 'forest' && t.kind === 'straight') { const R9 = D.rng((Math.imul(seed | 0, 0x85EBCA6B) ^ Math.imul(k + 97, 0x27D4EB2F)) >>> 0);
      if (R9() < 0.06 && !t.tunnel && !t.sos && !t.picnic) { const Wn = (kk) => D.rng((Math.imul(seed | 0, 0x85EBCA6B) ^ Math.imul(kk + 97, 0x27D4EB2F)) >>> 0)() >= 0.06; if (Wn(k - 1) && Wn(k + 1)) t.wild = true; } }   // wildlife overpass: seeded forest tiles, never on tunnel/SOS/picnic, never adjacent
    // order matters: works, then toll, then vms, so each '!t.<feature>' exclusivity check reads a field already decided this call
    t.works = false;
    if ((biome === 'open' || biome === 'city') && t.kind === 'straight') { const R11 = D.rng((Math.imul(seed | 0, 0x1B873593) ^ Math.imul(k + 131, 0x85EBCA6B)) >>> 0), Wn = (kk) => D.rng((Math.imul(seed | 0, 0x1B873593) ^ Math.imul(kk + 131, 0x85EBCA6B)) >>> 0)() >= (custom && custom.works != null ? custom.works : 0.06);
      if (R11() < (custom && custom.works != null ? custom.works : 0.06) && !t.crossing && !t.layby && !t.fuel && Wn(k - 1) && Wn(k + 1)) t.works = true; }   // roadworks zone: seeded open/city straight tiles, never on crossing/layby/fuel, never adjacent
    t.toll = false;
    if (biome === 'open' && t.kind === 'straight') { const R12 = D.rng((Math.imul(seed | 0, 0x27D4EB2F) ^ Math.imul(k + 149, 0x1B873593)) >>> 0), Tn = (kk) => D.rng((Math.imul(seed | 0, 0x27D4EB2F) ^ Math.imul(kk + 149, 0x1B873593)) >>> 0)() >= (custom && custom.toll != null ? custom.toll : 0.04);
      if (R12() < (custom && custom.toll != null ? custom.toll : 0.04) && !t.crossing && !t.layby && !t.fuel && !t.works && Tn(k - 1) && Tn(k + 1)) t.toll = true; }   // toll plaza: seeded open straights (needs the multilane cross-section to render), never on other feature tiles, never adjacent
    t.vms = false;
    if ((biome === 'open' || biome === 'city') && t.kind === 'straight') { const R13 = D.rng((Math.imul(seed | 0, 0x9E3779B9) ^ Math.imul(k + 167, 0x27D4EB2F)) >>> 0), Vn2 = (kk) => D.rng((Math.imul(seed | 0, 0x9E3779B9) ^ Math.imul(kk + 167, 0x27D4EB2F)) >>> 0)() >= (custom && custom.vms != null ? custom.vms : 0.04);
      if (R13() < (custom && custom.vms != null ? custom.vms : 0.04) && !t.crossing && !t.layby && !t.fuel && !t.works && !t.toll && Vn2(k - 1) && Vn2(k + 1)) t.vms = true; }   // VMS gantry: seeded open/city straights, never on other feature tiles, never adjacent
    t.chain = false;
    if (biome === 'mountain' && t.kind === 'straight') { const R10 = D.rng((Math.imul(seed | 0, 0x2545F491) ^ Math.imul(k + 113, 0x6D2B79F5)) >>> 0);
      if (R10() < 0.07 && !t.tunnel && !t.view && !t.sos) { const Cn = (kk) => D.rng((Math.imul(seed | 0, 0x2545F491) ^ Math.imul(kk + 113, 0x6D2B79F5)) >>> 0)() >= 0.07; if (Cn(k - 1) && Cn(k + 1)) t.chain = true; } }   // chain-up area: seeded mountain tiles, never on tunnel/view/SOS, never adjacent
    // Anya 11-01 (feature loops): preset '<feature>-loop' forces that feature on EVERY eligible tile (a test loop),
    // skipping the seeded probability and adjacency gaps. Eligibility (biome + straight) is unchanged; the per-feature
    // options/flags (endlessTunnel, endlessCrossing, junctionGantries, signs/wild consent) still gate rendering.
    if (t.kind === 'straight') {
      if (preset === 'tunnel-loop' && (biome === 'forest' || biome === 'mountain')) t.tunnel = true;
      if (preset === 'crossing-loop' && biome === 'open') t.crossing = true;
      if (preset === 'layby-loop' && biome === 'open') t.layby = true;
      if (preset === 'fuel-loop' && biome === 'open') t.fuel = true;
      if (preset === 'viewpoint-loop' && biome === 'mountain') t.view = true;
      if (preset === 'sos-loop' && (biome === 'forest' || biome === 'mountain')) t.sos = true;
      if (preset === 'picnic-loop' && biome === 'forest') t.picnic = true;
      if (preset === 'wildlife-loop' && biome === 'forest') t.wild = true;
      if (preset === 'chainup-loop' && biome === 'mountain') t.chain = true;
      if (preset === 'works-loop' && (biome === 'open' || biome === 'city')) t.works = true;
      if (preset === 'toll-loop' && biome === 'open') t.toll = true;
      if (preset === 'vms-loop' && (biome === 'open' || biome === 'city')) t.vms = true;
    }
    return t;
  }
  // Integrate only a local window, then put the camera at (0,0), facing its tangent. No accumulated drift or growing route history.
  function tileRoute(seed, dist, cached, recipe) {
    const parts = [], tiles = [], k0 = Math.floor(dist / TILE_LEN); let x = 0, y = 0, a = 0;
    const point = (q, u) => {
      const b = q.a + q.c * u;
      return q.c ? { p: [q.x + (Math.sin(b) - Math.sin(q.a)) / q.c, q.y + (Math.cos(q.a) - Math.cos(b)) / q.c], t: [Math.cos(b), Math.sin(b)] }
        : { p: [q.x + u * Math.cos(q.a), q.y + u * Math.sin(q.a)], t: [Math.cos(q.a), Math.sin(q.a)] };
    };
    for (let k = k0 - 1; k <= k0 + (recipe ? 7 : 2); k++) {
      const tile = (recipe || roadTile)(seed, k); tiles.push(tile);
      for (const [s, len, c] of curveSections(tile)) {
        const q = { s, len, c, x, y, a }, end = point(q, len); parts.push(q); x = end.p[0]; y = end.p[1]; a += c * len;
      }
    }
    const find = (s) => parts.find((q) => s >= q.s && s < q.s + q.len) || (s < parts[0].s ? parts[0] : parts[parts.length - 1]);
    const origin = find(dist), cam = point(origin, dist - origin.s), ca = cam.t[0], sn = cam.t[1];
    for (const q of parts) { const dx = q.x - cam.p[0], dy = q.y - cam.p[1]; q.x = dx * ca + dy * sn; q.y = -dx * sn + dy * ca; q.a -= Math.atan2(sn, ca); q.ca = Math.cos(q.a); q.sn = Math.sin(q.a); }
    if (cached) for (let i = 1; i < parts.length - 1; i++) {
      const q = parts[i], end = point(q, q.len), pad = Math.abs(q.c) * q.len * q.len / 8 + 1e-7;
      // An arc is inside its chord's box plus its sagitta (<= curvature * length² / 8).
      q.bounds = [Math.min(q.x, end.p[0]) - pad, Math.max(q.x, end.p[0]) + pad, Math.min(q.y, end.p[1]) - pad, Math.max(q.y, end.p[1]) + pad];
    }
    const at = (s, off) => { const q = find(s + dist), p = point(q, s + dist - q.s), o = off || 0; p.p[0] -= o * p.t[1]; p.p[1] += o * p.t[0]; return p; };
    const frame = (px, py) => {
      let best = Infinity, ans;
      for (let i = 0; i < parts.length; i++) {
        const q = parts[i];
        if (q.bounds) {
          const b = q.bounds, bx = Math.max(b[0] - px, px - b[1], 0), by = Math.max(b[2] - py, py - b[3], 0);
          if (bx * bx + by * by > best * (1 + 1e-12) + 1e-9) continue;
        }
        const dx = px - q.x, dy = py - q.y, lx = dx * q.ca + dy * q.sn, ly = -dx * q.sn + dy * q.ca;
        if (cached && !q.c && ly * ly > best * (1 + 1e-12) + 1e-9) continue;
        let u = q.c ? Math.atan2(q.c * lx, 1 - q.c * ly) / q.c : lx;
        u = Math.max(i === 0 ? -1e5 : 0, Math.min(i === parts.length - 1 ? 1e5 : q.len, u));
        const p = point(q, u), ex = px - p.p[0], ey = py - p.p[1], d = ex * ex + ey * ey;
        if (d < best) { best = d; ans = { s: q.s + u - dist, off: -ex * p.t[1] + ey * p.t[0], t: p.t }; }
      }
      return ans;
    };
    return { at, frame, tiles };
  }
  function signalState(tile, t) {
    const phase = ((t + tile.phase) % 50 + 50) % 50;
    return { lit: phase < 24 ? 'red' : phase < 47 ? 'green' : 'amber', phase };
  }
  // XSIG: the side road's signal from ours: green while ours is red, amber for the last 3 s of that, red otherwise (no all-red gap).
  function crossSignalState(sig) { return { lit: sig.lit === 'red' ? (sig.phase < 21 ? 'green' : 'amber') : 'red' }; }
  // the crosswalk walker at a red light: sigPhase (s into the red) walks it across in 12 s, then it stands on the far kerb. Off = its offset; motion/gait from its distance
  function crossingPose(lane, edgeR, sigPhase) {
    const d = (2 * lane + 1.4) * Math.min(1, sigPhase / 12), p = D.Models.pedestrian(d, sigPhase >= 12 ? sigPhase - 12 : null);
    return { off: edgeR - 0.7 + d, motion: p.motion, gait: p.gait };
  }
  // City crossers: at most one walker per urban tile per 50 s cycle, seeded by (seed, tile, cycle). It starts 5-30 s into the cycle,
  // walks the whole carriageway at 1.4 m/s, then stands on the far kerb until the cycle ends (no despawn inside the cycle).
  // lead: the stop window opens this long before the walker starts. Fixed, not speed-based: a longer lead made cars already on approach stop for ~12 s (measured), past the 9 s bound
  const PED = { cycle: 50, speed: 1.4, p: 0.5, walkStart: 5, walkSpread: 25, lead: 2.5, clear: 0.5 };
  function pedCrossing(seed, k, cyc) {
    const R = D.rng((Math.imul(seed | 0, 2654435761) ^ Math.imul(k + 1, 0x27D4EB2F) ^ Math.imul(cyc + 1, 0x165667B1)) >>> 0);
    if (R() >= PED.p) return null;
    const dir = R() < 0.5 ? 1 : -1, start = cyc * PED.cycle + PED.walkStart + R() * PED.walkSpread, s = k * TILE_LEN + 25 + R() * 50;
    return { k, s, dir, start, end: (cyc + 1) * PED.cycle };
  }
  // Pose at time t (only inside [start, end)): offset walks from one kerb to the other; gait from the distance walked, as the red-light walker.
  function pedCrossingPose(lane, ev, t) {
    const span = 2 * lane + 1.4, tau = t - ev.start, walked = Math.min(PED.speed * Math.max(0, tau), span), arrive = span / PED.speed;
    const off = ev.dir > 0 ? -lane / 2 - 0.7 + walked : 1.5 * lane + 0.7 - walked, p = D.Models.pedestrian(walked, tau > arrive ? tau - arrive : null);
    return { s: ev.s, off, dir: ev.dir, motion: p.motion, gait: p.gait };
  }
  // A pedestrian stop, in the same direction-space as signalStop: the car stops short of a walker who is on, or about to step onto, the carriageway.
  // The window opens PED.lead before the walker starts, and closes once the walker is across.
  // Off when people are off (the walkers do not exist), when traffic logic is off, or when the pedStop option is false (a test control).
  function pedestrianStop(src, car, t) {
    const tc = src.tiles, tr = src.traffic;
    if (!tc || tc.mountain || !tr.logic || tr.pedStop === false || tc.flags.people === false || car.turn) return undefined;
    const dir = car.kind === 'oncoming' ? -1 : 1, k0 = Math.floor(car.x / TILE_LEN), lead = PED.lead;
    let best;
    const consider = (s, from, to) => {
      // not yet in the window, or too close to stop short of it (a stop line closer than half a car plus s0 cannot be reached: the car would sit on it)
      if (t < from || t > to || dir * (s - car.x) < IDM.length / 2 + IDM.s0) return;
      if (best === undefined || dir * s < best) best = dir * s;
    };
    const cur = Math.floor(t / PED.cycle);
    for (let k = k0 - 2; k <= k0 + 3; k++) {
      const tile = tileOf(src, k);   // B5: ped crossings on the rendered tile
      if (tile.kind === 'urban') for (const cyc of [cur, cur + 1]) {
        const ev = pedCrossing(tc.seed, k, cyc);
        if (ev) consider(ev.s, ev.start - lead, ev.start + (2 * src.lane + 1.4) / PED.speed + PED.clear);
      }
      if (isJunction(tile)) {                                        // the red-light walker: crosses in the first 12 s of red
        const sig = signalState(tile, t);
        if (sig.lit === 'red' && sig.phase < 12.5) consider(tile.s0 + 100 - src.lane - 2.7, t, t);
      }
    }
    return best;
  }
  // The nearer of the signal and pedestrian stops (both in direction-space, so the smaller one is nearer).
  function stopFor(src, car, t) {
    const sig = signalStop(src, car, t), ped = pedestrianStop(src, car, t);
    return ped === undefined ? sig : sig === undefined ? ped : Math.min(sig, ped);
  }
  // A frame's markings stay in route coordinates, objects and light positions use the very same route transform.
  // SEEDED-KINDS: the junction and city crossers ask the scene builder for a seeded kind (person() resolves it); PED_FIXED_KINDS restores the old fixed 'dark'.
  const PED_SEED = (seed) => (globalThis.PED_FIXED_KINDS === true ? undefined : seed);   // the walkers' clothes follow the user seed; PED_FIXED_KINDS restores the old (scene seed) draw
  const CROSSER_KIND = () => (globalThis.PED_FIXED_KINDS === true ? 'dark' : 'seeded');
  // yawSmooth (opt-in, default OFF): the arc tangent jumps where a bend's curve section starts, so the camera yaw
  // snaps on corner entry/exit. A lookahead-averaged tangent rounds that over ~44 m (the smoothed tangent at s
  // equals the raw tangent ~14 m ahead). Render-only: the wrapper delegates frame/surface/tiles to the real arc.
  function smoothArc(A, look = 36, back = 8) {
    const SA = Object.create(A);
    SA.at = (s, off) => {
      let tx = 0, ty = 0;
      for (let d = -back; d <= look; d += 4) { const q = A.at(s + d, 0); tx += q.t[0]; ty += q.t[1]; }
      const l = Math.hypot(tx, ty) || 1, t = [tx / l, ty / l], p0 = A.at(s, 0).p, o = off || 0;
      return { p: [p0[0] - o * t[1], p0[1] + o * t[0]], t, s };
    };
    return SA;
  }
  // driftDynamics (opt-in, default OFF): the drift angle is applied instantly today, so it snaps on corner entry —
  // the same class of artefact yawSmooth exists to remove. Real body slip builds as the tyres develop force (a
  // relaxation length of ~0.3 m, i.e. a few hundred ms at road speed), so with this on the angle ramps to its target
  // with a ~0.3 s time constant and is clamped at DRIFT_CAP. OFF: the raw angle, byte for byte.
  const DRIFT_CAP = 8 * Math.PI / 180, DRIFT_TAU = 0.3;
  function relaxDrift(cur, tgt, dt) {
    const d = Math.max(0, Math.min(0.1, dt || 0));   // one frame is one step: a stall or a scrub cannot fling the angle
    const t = cur === undefined || cur === null ? tgt : cur + (tgt - cur) * (1 - Math.exp(-d / DRIFT_TAU));
    return Math.max(-DRIFT_CAP, Math.min(DRIFT_CAP, t));
  }
  // driftMode camera rotation: rotate the render arc by the opposite-lock angle (render-only; solver/traffic untouched)
  function rotArc(A, ang) {
    if (!ang) return A;
    const SA = Object.create(A), c = Math.cos(ang), sn = Math.sin(ang);
    SA.at = (s, off) => { const q = A.at(s, off); return { p: [q.p[0] * c - q.p[1] * sn, q.p[0] * sn + q.p[1] * c], t: [q.t[0] * c - q.t[1] * sn, q.t[0] * sn + q.t[1] * c], s: q.s }; };
    return SA;
  }
  function tileWorld(p, dist, t, tauOf) {
    if (p.src.tiles.mountain) return RF.Touge.world(p, dist, t, tauOf);
    const src = p.src, cfg = src.tiles, lane = p.lane, A0 = tileRoute(cfg.seed, dist, !!cfg.groundCache, cfg.endless ? ((s2, k2) => endlessTile(s2, k2, cfg.preset, cfg.custom, cfg.axes)) : null), mlx = cfg.multilane ? mlLanes(ML_LANE, ML_MEDIAN) : null, edgeR = mlx ? mlx.outerR : -lane / 2, edgeL = mlx ? mlx.outerL : 1.5 * lane, crossings = [], lights = [], extra = [], skip = [], marks = [];
    let A1 = (p.touge && !cfg.mountain) ? (cfg.endless ? RF.Touge.elevate(A0, dist, lane, true, endlessElev(cfg.seed, cfg.preset, !!cfg.terrain, cfg.custom, cfg.axes)) : RF.Touge.elevate(A0, dist, lane, false)) : A0;
    if (cfg.driftMode) {   // opposite-lock camera yaw on bends: rotate the render arc by the drift angle (traffic/solver keep the true arc via their own path)
      const tk = A1.tiles && A1.tiles.find((t2) => dist >= t2.s0 && dist < t2.s0 + 200);
      if (tk && tk.curvature) A1 = rotArc(A1, cfg.driftMode && cfg.driftDynamics && cfg.driftA !== undefined ? cfg.driftA : -tk.curvature * Math.pow((cfg.driftKmh || 80) / 130, 2) * 8);
    }
    const A = cfg.yawSmooth ? smoothArc(A1) : A1;
    const pp = Object.assign({}, p, { A });
    // Street lights can reach foliage outside our beam: keep it for actual per-point shading.
    const obs = place(src, dist, A, tauOf, cfg.lamps === 'off' && !p.detailedModels ? dimFoliage(pp) : null, D.Models.deerEnabled(p)).concat(trafficObjects(src, trafficCars(src, dist, t), A, pp));
    for (const tile of A.tiles) {
      const mid = tile.s0 + 100 - dist, junction = tile.kind === 'intersection' || tile.kind === 't-junction', bp = tile.props || null;
      if (cfg.gantries && junction && cfg.flags.signs !== false && cfg.flags.wild !== false) {   // brainstorm: overhead sign gantry across the junction (glm5.2 11-01: gated behind junctionGantries, default OFF)
        const gs = tile.s0 + 60 - dist, gcw = (edgeL - edgeR) / 2 + 1.8, gq = A.at(gs, 0), gy = Math.atan2(gq.t[1], gq.t[0]);
        for (const sd of [-1, 1]) { const pq = A.at(gs, sd < 0 ? edgeR - 1.5 : edgeL + 1.5); extra.push({ k: 'cyl', x: pq.p[0], y: pq.p[1], r: 0.12, z0: 0, z1: 5.6, mat: 'pole', cls: 'gantry' }); }
        extra.push({ k: 'box', x: gq.p[0], y: gq.p[1], z0: 5.3, z1: 5.85, hx: 0.35, hy: gcw, yaw: gy, mat: 'pole', cls: 'gantry' });
        for (const sd of [-1, 0.35]) { const pq = A.at(gs, sd * (lane + 1)); extra.push({ k: 'box', x: pq.p[0], y: pq.p[1], z0: 4.1, z1: 5.2, hx: 0.08, hy: 1.3, yaw: gy, mat: 'sign-green', cls: 'gantry' }); }
      }
  // §2-endless: per-tile props (biome), null on the shipped road
      if (cfg.multilane) {   // §2-multilane phase 0: 2+2 highway as render content — asphalt extension slabs, median barrier, lane lines (the ribbon already spans ±75 m, so no new ground geometry under the pipeline)
        const ml = mlLanes(ML_LANE, ML_MEDIAN), s0 = tile.s0 - dist;
        const q = A.at(mid, (ml.outerR + ml.outerL) / 2);
        extra.push({ k: 'box', x: q.p[0], y: q.p[1], z0: 0.012, z1: 0.035, hx: 100, hy: (ml.outerL - ml.outerR) / 2, yaw: Math.atan2(q.t[1], q.t[0]), mat: 'asphalt', cls: 'ml-road' });
        for (let u = 2; u < 200; u += 4) { const bq = A.at(tile.s0 + u - dist, ml.medC); extra.push({ k: 'box', x: bq.p[0], y: bq.p[1], z0: 0, z1: 0.9, hx: 2.1, hy: 0.3, yaw: Math.atan2(bq.t[1], bq.t[0]), mat: 'concrete', cls: 'rail' }); }   // median barrier
        const line = (off, w, mat, dash) => marks.push({ o0: off - w / 2, o1: off + w / 2, mat, pat: dash ? { s0, s1: s0 + 200, period: 12, on: 6 } : { s0, s1: s0 + 200, period: 1e9, on: 200 } });
        line(ml.outerR + 0.15, 0.12, 'white-paint', false); line(ml.outerL - 0.15, 0.12, 'white-paint', false);   // edge lines
        line(ml.med0, 0.12, 'yellow-paint', false); line(ml.med1, 0.12, 'yellow-paint', false);   // median edge lines
        line(-ml.h, 0.12, 'white-paint', true); line(ml.oncMid, 0.12, 'white-paint', true);   // dashed lane lines (own/right, between oncoming lanes)
      }
    const KR = D.rng((Math.imul(cfg.seed | 0, 2654435761) ^ Math.imul(tile.k + 1, 0x27D4EB2F)) >>> 0), KP = D.kit({ Lw: lane, A: null, rand: KR, foliageSeed: PED_SEED(cfg.seed) });   // KR/KP declared before the first KP user (piers/km posts) — TDZ fix 10-31
    if (cfg.endless && tile.biome === 'mountain' && cfg.flags.wild !== false && Math.abs(endlessGrade(cfg.seed, Math.floor(tile.k / 16), cfg.preset, cfg.custom, cfg.axes)) > 0.035) for (let i = 0; i < 2; i++) { const u = 40 + i * 120, sd = i ? 1 : -1, pq = A.at(tile.s0 + u - dist, sd < 0 ? edgeR - 1.5 : edgeL + 1.5); KP.add({ k: 'cyl', x: pq.p[0], y: pq.p[1], r: 0.55, z0: -14, z1: 0.05, mat: 'concrete', cls: 'pier' }); }   // viaduct piers on steep blocks (catalogue #9), down past the verge falloff
    if (tile.biome === 'mountain' && cfg.flags.posts !== false) {   // mountain guardrails — consent toggle: the posts feature flag; cls 'rail' rides the slope in lift
      for (let u = 0; u < 200; u += 8) for (const sd of [-1, 1]) { const off = sd < 0 ? edgeR - 0.7 : edgeL + 0.7, q = A.at(tile.s0 + u - dist, off); extra.push({ k: 'box', x: q.p[0], y: q.p[1], z0: .62, z1: .9, hx: 4.05, hy: .065, yaw: Math.atan2(q.t[1], q.t[0]), mat: 'sign-back', cls: 'rail' }, { k: 'box', x: q.p[0], y: q.p[1], z0: .34, z1: .5, hx: 4.05, hy: .055, yaw: Math.atan2(q.t[1], q.t[0]), mat: 'sign-back', cls: 'rail' }, { k: 'cyl', x: q.p[0], y: q.p[1], z0: 0, z1: .83, r: .06, mat: 'sign-back', cls: 'rail' }); }   // double-beam rail (catalogue #3 cheap: two stacked beams read as a W-profile at distance)
    }
    if (cfg.endless && cfg.flags.signs !== false && tile.s0 % 1000 === 0) { const q = A.at(tile.s0 - dist, edgeR - 1.6); KP.add({ k: 'cyl', x: q.p[0], y: q.p[1], z0: 0, z1: 1.1, r: 0.05, mat: 'pole' }); KP.add({ k: 'box', x: q.p[0], y: q.p[1], z0: 0.75, z1: 1.05, hx: 0.28, hy: 0.03, yaw: Math.atan2(q.t[1], q.t[0]), mat: 'white-paint' }); }   // kilometer post (catalogue), right edge, behind signs
    const vg = endlessVerge(cfg.seed, tile.k, cfg.preset, cfg.custom, cfg.axes);   // §2-endless verge: biome props + boundary ramp (v2: axes drive cover+water scenery)
    if (cfg.flags.veg !== false && bp && (bp.deer > 0 || bp.bushes > 0 || vg.biome === 'open' || vg.biome === 'mountain' || vg.biome === 'forest' || vg.biome === 'city')) {   // §2-endless: biome props — consent toggles: bushes/trees need veg, deer animals, signs signs
      const nBush = (vg.bushes !== undefined ? vg.bushes : (bp ? bp.bushes : 0)) + (cfg.preset === 'forested-pass' && (vg.biome === 'mountain' || vg.biome === 'forest') ? 3 : 0);   // forested-pass: denser verge; v2: cover-water bush count
      for (let i = 0; i < nBush; i++) { const u = 20 + KR() * 160, sd = KR() < 0.5 ? -1 : 1; KP.bush(tile.s0 + u - dist, sd < 0 ? edgeR - 2.5 - 3 * KR() : edgeL + 2.5 + 3 * KR(), 0.6 + 0.6 * KR()); }   // hills fix: never in a lane — the edgeL branch used to subtract, landing on the road
      if ((vg.deer !== undefined ? vg.deer > 0 : (bp && bp.deer > 0)) && cfg.flags.animals !== false && KR() < (vg.deer !== undefined ? vg.deer : bp.deer)) { const sd = KR() < 0.5 ? -1 : 1; KP.deer(tile.s0 + 40 + KR() * 120 - dist, sd < 0 ? edgeR - 3.5 : edgeL + 3.5); }
      if (vg.biome === 'open' && cfg.flags.signs !== false && KR() < 0.5) { const gs = tile.s0 + 60 + KR() * 80 - dist, go = KR() < 0.5 ? edgeR - 2.2 : edgeL + 2.0; KP.sign(gs, go, 'green', { w: 1.8, h: 1.0 }); const gq = A.at(gs, go + (go > 0 ? -0.06 : 0.06)); KP.add({ k: 'box', x: gq.p[0], y: gq.p[1], z0: 0.62, z1: 0.86, hx: 0.62, hy: 0.05, yaw: Math.atan2(gq.t[1], gq.t[0]), mat: 'white-paint' }); }   // direction sign + white chevron glyph (catalogue #4)
      if (vg.trees > 0 && cfg.flags.veg !== false) for (let i = 0; i < vg.trees; i++) { const u = 10 + KR() * 180, sd = KR() < 0.5 ? -1 : 1; KP.tree(tile.s0 + u - dist, sd < 0 ? edgeR - 6 - 8 * KR() : edgeL + 6 + 8 * KR(), { birch: KR() < 0.5 }); }   // forest verge: trees
      if (vg.rocks > 0 && cfg.flags.wild !== false) for (let i = 0; i < vg.rocks; i++) { const u = 15 + KR() * 170, sd = KR() < 0.5 ? -1 : 1, q = A.at(tile.s0 + u - dist, sd < 0 ? edgeR - 2 - 4 * KR() : edgeL + 2 + 4 * KR()), r = 0.5 + KR(); KP.add({ k: 'ell', x: q.p[0], y: q.p[1], z: r * 0.4, rx: r, ry: r * 0.8, rz: r * 0.5, mat: 'gravel' }); }   // mountain verge: boulders
      if (vg.buildings > 0 && cfg.flags.wild !== false) for (let i = 0; i < vg.buildings; i++) { const u = 10 + KR() * 60, sd = KR() < 0.5 ? -1 : 1, hOff = sd < 0 ? edgeR - 9 - 5 * KR() : edgeL + 9 + 5 * KR(), hgt = 8 + 14 * KR(), q = A.at(tile.s0 + u - dist, hOff); KP.add({ k: 'box', x: q.p[0], y: q.p[1], z0: 0, z1: hgt, hx: 10 + 12 * KR(), hy: 6 + 4 * KR(), yaw: Math.atan2(q.t[1], q.t[0]), mat: 'wall' });   // city verge: frontage
        const toward = sd < 0 ? 1 : -1;   // windows on the road-facing face (catalogue #2 for tiles; the pass backdrop keeps its own facade closure)
        for (let wy = 0; wy < Math.min(7, Math.floor(hgt / 2.6)); wy++) for (let wx = -1; wx <= 1; wx += 2) { const ws = tile.s0 + u - dist + wx * 3.2, wq = A.at(ws, hOff - toward * (6 + 4 * KR()) * 0.98); KP.add({ k: 'box', x: wq.p[0], y: wq.p[1], z0: 1.3 + wy * 2.6, z1: 2.5 + wy * 2.6, hx: 1.15, hy: 0.07, yaw: Math.atan2(wq.t[1], wq.t[0]), mat: KR() < 0.22 ? 'win-warm' : KR() < 0.3 ? 'win-cool' : 'win-dark' }); } }
      if (vg.fence && cfg.flags.wild !== false) for (let u = 4; u < 200; u += 8) for (const sd of [-1, 1]) { const off = sd < 0 ? edgeR - 1.2 : edgeL + 1.2, q = A.at(tile.s0 + u - dist, off), yaw = Math.atan2(q.t[1], q.t[0]);
        if (p.detailedModels) {   // catalogue #6: posts + two rails instead of one thin sheet
          KP.add({ k: 'cyl', x: q.p[0], y: q.p[1], r: 0.05, z0: 0, z1: 1.05, mat: 'concrete' });
          KP.add({ k: 'box', x: q.p[0], y: q.p[1], z0: 0.95, z1: 1.03, hx: 4, hy: 0.04, yaw, mat: 'concrete' });
          KP.add({ k: 'box', x: q.p[0], y: q.p[1], z0: 0.55, z1: 0.62, hx: 4, hy: 0.04, yaw, mat: 'concrete' });
        } else KP.add({ k: 'box', x: q.p[0], y: q.p[1], z0: 0.85, z1: 1.05, hx: 4, hy: 0.05, yaw, mat: 'concrete' }); }   // open verge: fence
      if (vg.creek && tile.biome === 'open' && tile.kind === 'straight' && cfg.flags.wild !== false && D.rng((Math.imul(cfg.seed | 0, 0x9E3779B9) ^ Math.imul(tile.k + 131, 0x85EBCA6B)) >>> 0)() < 0.35) {   // brainstorm: culvert — the creek crosses under the road here: water strip + parapets
        const xs = tile.s0 + 100 - dist, xw = (edgeL - edgeR) / 2 + 1.5, xq = A.at(xs, 0), xy = Math.atan2(xq.t[1], xq.t[0]);
        extra.push({ k: 'box', x: xq.p[0], y: xq.p[1], z0: -0.6, z1: 0.02, hx: 5, hy: xw, yaw: xy, mat: 'water', cls: 'culvert' });
        for (const sd of [-1, 1]) { const pq = A.at(xs, sd < 0 ? edgeR - 0.4 : edgeL + 0.4); extra.push({ k: 'box', x: pq.p[0], y: pq.p[1], z0: 0, z1: 0.9, hx: 5, hy: 0.25, yaw: xy, mat: 'concrete', cls: 'culvert' }); }
      }
      if (vg.creek && cfg.flags.wild !== false) {   // creekside: sunken water channel beside the road, bank stones, reeds
        const wHalf = (vg.waterFeature && vg.waterWidth) ? vg.waterWidth / 2 : 2.2;   // endless-road-v2: river/lake use the axis-derived waterWidth instead of the hardcoded 4.4 m creek
        const wOff = (vg.creek < 0 ? edgeR - 3 - wHalf : edgeL + 3 + wHalf), q = A.at(tile.s0 + 100 - dist, wOff);
        KP.add({ k: 'box', x: q.p[0], y: q.p[1], z0: -1.2, z1: -0.15, hx: 100, hy: wHalf, yaw: Math.atan2(q.t[1], q.t[0]), mat: 'water', cls: 'creek' });
        for (let i = 0; i < 3; i++) { const u = 20 + KR() * 160, r = 0.4 + KR() * 0.5, bq = A.at(tile.s0 + u - dist, wOff + (vg.creek < 0 ? 1.6 : -1.6)); KP.add({ k: 'ell', x: bq.p[0], y: bq.p[1], z: r * 0.35, rx: r, ry: r * 0.8, rz: r * 0.5, mat: 'gravel' }); }
        for (let i = 0; i < 4; i++) { const u = 10 + KR() * 180, r = 0.25 + KR() * 0.3, rq = A.at(tile.s0 + u - dist, wOff + (vg.creek < 0 ? -1.4 : 1.4) * (0.5 + KR())); KP.add({ k: 'ell', x: rq.p[0], y: rq.p[1], z: r, rx: r * 0.5, ry: r * 0.5, rz: r * 1.8, mat: 'foliage' }); }
      }
      if (vg.suburb && cfg.flags.wild !== false && KR() < 0.35) {   // brainstorm: bus stop shelter on the verge (roof, two posts, bench; sign behind signs)
        const bs = tile.s0 + 20 + KR() * 160, bsd = KR() < 0.5 ? -1 : 1, boff = bsd < 0 ? edgeR - 3.2 : edgeL + 3.2, bq = A.at(bs - dist, boff), by = Math.atan2(bq.t[1], bq.t[0]);
        extra.push({ k: 'box', x: bq.p[0], y: bq.p[1], z0: 2.3, z1: 2.5, hx: 4, hy: 1.1, yaw: by, mat: 'concrete', cls: 'bus-stop' });
        for (const du of [-1.6, 1.6]) { const pq = A.at(bs + du - dist, boff); extra.push({ k: 'cyl', x: pq.p[0], y: pq.p[1], r: 0.06, z0: 0, z1: 2.3, mat: 'pole', cls: 'bus-stop' }); }
        extra.push({ k: 'box', x: bq.p[0], y: bq.p[1], z0: 0.45, z1: 0.55, hx: 3.4, hy: 0.4, yaw: by, mat: 'concrete', cls: 'bus-stop' });
        if (cfg.flags.signs !== false) { extra.push({ k: 'cyl', x: bq.p[0], y: bq.p[1], r: 0.05, z0: 2.5, z1: 3.4, mat: 'pole', cls: 'bus-stop' }); extra.push({ k: 'box', x: bq.p[0], y: bq.p[1], z0: 3.3, z1: 3.7, hx: 0.3, hy: 0.3, yaw: by, mat: 'sign-yellow', cls: 'bus-stop' }); }
      }
      if (vg.suburb && cfg.flags.wild !== false) {   // suburbia: house, gravel driveway to the road, parked car
        const sd = KR() < 0.5 ? -1 : 1, hOff = sd < 0 ? edgeR - 9 - 4 * KR() : edgeL + 9 + 4 * KR(), u = 30 + KR() * 140, q = A.at(tile.s0 + u - dist, hOff), hgt = 4.5 + 2.5 * KR();
        KP.add({ k: 'box', x: q.p[0], y: q.p[1], z0: 0, z1: hgt, hx: 8 + 4 * KR(), hy: 6, yaw: Math.atan2(q.t[1], q.t[0]), mat: 'wall-light' });
        { const toward = sd < 0 ? 1 : -1; for (let wx = -1; wx <= 1; wx += 2) { const ws = tile.s0 + u - dist + wx * 2.6, wq = A.at(ws, hOff - toward * 5.9); KP.add({ k: 'box', x: wq.p[0], y: wq.p[1], z0: 1.4, z1: 2.6, hx: 0.95, hy: 0.07, yaw: Math.atan2(wq.t[1], wq.t[0]), mat: KR() < 0.3 ? 'win-warm' : 'win-dark' }); } }   // suburb facade windows
        marks.push({ o0: sd < 0 ? edgeR - 1 : hOff, o1: sd < 0 ? hOff : edgeL + 1, mat: 'gravel', pat: { s0: tile.s0 + u - 6 - dist, s1: tile.s0 + u + 2 - dist, period: 1e9, on: 8 } });
        KP.parkedCar(tile.s0 + u - 12 - dist, sd < 0 ? edgeR - 2.2 : edgeL + 2.2);
      }
      for (const ob of KP.O) extra.push(move(Object.assign({}, ob), ob, ob.x, A));
    }
      if (mid < -110 || mid > CULL + 110) continue;
      if (junction) {
        const c0 = mid - lane - 0.2, c1 = mid + lane + 0.2, both = tile.kind === 'intersection', o0 = both || tile.side < 0 ? -35 : edgeR, o1 = both || tile.side > 0 ? 35 : edgeL;
        crossings.push({ s0: c0, s1: c1, o0, o1 }); skip.push([c0 - 5, c1 + 5]);
        const paint = (s, len, b0, b1) => marks.push({ o0: b0, o1: b1, mat: 'white-paint', pat: { s0: s, s1: s + len, period: 1e9, on: len } });
        for (const s of [c0 - 4, c1 + 1]) for (let b = edgeR + 0.35; b < edgeL - 0.3; b += 1) paint(s, 3, b, Math.min(b + 0.5, edgeL));
        paint(c0 - 5.5, 0.4, edgeR + 0.15, lane / 2); paint(c1 + 5.1, 0.4, lane / 2, edgeL - 0.15);
        for (const side of [-1, 1]) if (both || side === tile.side) {
          const b = side < 0 ? edgeR - 4 : edgeL + 1;
          for (let s = c0 + 0.3; s < c1 - 0.3; s += 1) paint(s, 0.5, b, b + 3);
          paint(c0 + 0.3, c1 - c0 - 0.6, side < 0 ? edgeR - 5 : edgeL + 4.6, side < 0 ? edgeR - 4.6 : edgeL + 5);
        }
        const K = D.kit({ Lw: lane, A: null, rand: () => 0.5, foliageSeed: PED_SEED(cfg.seed) });
        for (const s of [c0 - 1, c1 + 1]) for (const b of [edgeR - 0.8, edgeL + 0.8]) if (cfg.flags.posts !== false) K.post(s, b);
        if (cfg.flags.signs !== false) K.sign(c0 - 10, edgeR - 1.5, 'yellow', { w: 0.7 });
        K.add({ k: 'cyl', x: c1 + 1, y: edgeR - 1, r: 0.07, z0: 0, z1: 5.8, mat: 'pole', cls: 'signal' });
        K.add({ k: 'box', x: c1 + 1, y: (edgeR - 1) / 2, hx: 0.05, hy: Math.abs(edgeR - 1) / 2, z0: 5.65, z1: 5.75, mat: 'pole', cls: 'signal' });
        const sig = signalState(tile, t); K.signal(c1 + 1, 0, 5.25, sig.lit, !!cfg.flags.signalConesOn);
        if (src.traffic.logic) {
          const first = K.O.length, x = c0 - 1; K.signal(x, lane, 5.25, sig.lit, !!cfg.flags.signalConesOn);
          for (const ob of K.O.slice(first)) {
            ob.x = 2 * x - ob.x; ob.y = 2 * lane - ob.y;
            if (ob.k === 'box') ob.yaw = (ob.yaw || 0) + Math.PI;
            if (ob.k === 'disc') { ob.nx = -ob.nx; ob.ny = -ob.ny; }
          }
        }
        // XSIG (option crossSignals, 11-30, Anya: "we're still not getting the side facing traffic lamps"): a head for each side road, facing
        // down it (the way its traffic approaches), on the opposite cycle (crossSignalState). Right side road: on our signal pole at the far
        // right corner, 2 m lower; left side road: its own pole at the near left corner. Built in this kit's straight frame (x = s, y = off)
        // and turned a quarter turn about the head, like the mirrored oncoming head above. Off (default): nothing added.
        if (cfg.flags.crossSignals) {
          const xs = crossSignalState(sig);
          for (const side of [-1, 1]) if (both || side === tile.side) {
            const ps = side < 0 ? c1 + 1 : c0 - 1, po = side < 0 ? edgeR - 1 : edgeL + 1, hx = ps, hy = po + side * 0.3, ang = side < 0 ? Math.PI / 2 : -Math.PI / 2;
            if (side > 0) K.add({ k: 'cyl', x: ps, y: po, r: 0.07, z0: 0, z1: 3.9, mat: 'pole', cls: 'signal' });
            const first = K.O.length; K.signal(hx, hy, 3.2, xs.lit, !!cfg.flags.signalConesOn);
            const ca = Math.cos(ang), sa = Math.sin(ang);
            for (const ob of K.O.slice(first)) {
              const dx = ob.x - hx, dy = ob.y - hy; ob.x = hx + dx * ca - dy * sa; ob.y = hy + dx * sa + dy * ca;
              if (ob.k === 'box') ob.yaw = (ob.yaw || 0) + ang;
              if (ob.k === 'disc') { const nx = ob.nx, ny = ob.ny; ob.nx = nx * ca - ny * sa; ob.ny = nx * sa + ny * ca; }
              ob.crossSignal = true;
            }
          }
        }
        // A deterministic crossing during red, with a fresh actor each cycle. This does not control the car or other traffic.
        if (cfg.flags.people !== false && sig.lit === 'red') {
          const w = crossingPose(lane, edgeR, sig.phase);
          K.person(c0 - 2.5, w.off, CROSSER_KIND(), { dir: [0, 1], gait: w.gait, motion: w.motion, id: globalThis.PED_FIXED_KINDS === true ? undefined : 'junction:' + tile.k });   // a stable id per junction (the walker counter restarts at 0 every frame and would give every junction the same draw)
        }
        for (const ob of K.O) { const n = move(Object.assign({}, ob), ob, ob.x, A); n.tile = tile.k; extra.push(n); }
      }
      // lamp rule (SP3): urban-only (the default, today) = junction and urban tiles, a lamp every 50 m; sparse = the same tiles, every 100 m; all = every tile, every 50 m; off = none
      if (cfg.tunnel && tile.tunnel && cfg.flags.wild !== false) {   // §2-tunnel: forest = full bore + portal walls; mountain = avalanche shed (roof on columns, open sides); no street lamps inside
        const shed = tile.biome === 'mountain', cw = (edgeL - edgeR) / 2 + 2.5, cq0 = A.at(tile.s0 - dist, (edgeR + edgeL) / 2);
        extra.push({ k: 'box', x: cq0.p[0], y: cq0.p[1], z0: 4.2, z1: shed ? 5.4 : 6.5, hx: 100, hy: cw, yaw: Math.atan2(cq0.t[1], cq0.t[0]), mat: shed ? 'concrete' : 'wall', cls: 'tunnel' });
        if (shed) for (let u = 5; u < 200; u += 10) for (const sd of [-1, 1]) { const pq = A.at(tile.s0 + u - dist, sd < 0 ? edgeR - 1.2 : edgeL + 1.2); extra.push({ k: 'cyl', x: pq.p[0], y: pq.p[1], r: 0.3, z0: 0, z1: 4.2, mat: 'concrete', cls: 'tunnel' }); }
        else for (const e of [tile.s0, tile.s0 + 200]) for (const sd of [-1, 1]) { const pq = A.at(e - dist, sd < 0 ? edgeR - 1.6 : edgeL + 1.6); extra.push({ k: 'box', x: pq.p[0], y: pq.p[1], z0: 0, z1: 6.5, hx: 0.8, hy: 1.6, yaw: Math.atan2(pq.t[1], pq.t[0]), mat: 'concrete', cls: 'tunnel' }); }
        for (const e of [tile.s0, tile.s0 + 200]) { const pq = A.at(e - dist, (edgeR + edgeL) / 2); extra.push({ k: 'box', x: pq.p[0], y: pq.p[1], z0: shed ? 5.4 : 6.5, z1: 7.4, hx: 0.8, hy: cw, yaw: Math.atan2(pq.t[1], pq.t[0]), mat: 'concrete', cls: 'tunnel' }); }
      }
      if (tile.chain && cfg.flags.wild !== false) {   // brainstorm: chain-up area — paved widening off the right edge, 2 parked cars, hivis delineator posts, sign (signs)
        const cs2 = tile.s0 + 80 - dist, co = edgeL + 5, cq = A.at(cs2, co), cy = Math.atan2(cq.t[1], cq.t[0]);
        extra.push({ k: 'box', x: cq.p[0], y: cq.p[1], z0: 0, z1: 0.07, hx: 24, hy: 4.5, yaw: cy, mat: 'asphalt', cls: 'chainup' });
        KP.parkedCar(cs2 - 8, co + 0.5); KP.parkedCar(cs2 + 8, co - 0.5);
        for (let u = -22; u <= 22; u += 4) { const pq = A.at(cs2 + u - dist, edgeL + 1.2); extra.push({ k: 'cyl', x: pq.p[0], y: pq.p[1], r: 0.06, z0: 0, z1: 0.8, mat: 'hivis', cls: 'chainup' }); }
        if (cfg.flags.signs !== false) { const sq = A.at(cs2 - 24 - dist, edgeL + 1.8); extra.push({ k: 'cyl', x: sq.p[0], y: sq.p[1], r: 0.05, z0: 0, z1: 2.6, mat: 'pole', cls: 'chainup' }); extra.push({ k: 'box', x: sq.p[0], y: sq.p[1], z0: 2.4, z1: 3.1, hx: 0.8, hy: 0.6, yaw: Math.atan2(sq.t[1], sq.t[0]), mat: 'sign-yellow', cls: 'chainup' }); }
      }
      if (tile.wild && cfg.flags.wild !== false && cfg.flags.veg !== false) {   // brainstorm: wildlife overpass — grass-topped bridge across the road, funnel fences on both verges (veg consent for the green top)
        const ws = tile.s0 + 100 - dist, wcw = (edgeL - edgeR) / 2 + 3, wq = A.at(ws, 0), wy = Math.atan2(wq.t[1], wq.t[0]);
        extra.push({ k: 'box', x: wq.p[0], y: wq.p[1], z0: 3.0, z1: 3.7, hx: 2.2, hy: wcw, yaw: wy, mat: 'wall', cls: 'wildlife' });
        extra.push({ k: 'box', x: wq.p[0], y: wq.p[1], z0: 3.7, z1: 4.3, hx: 2.6, hy: wcw, yaw: wy, mat: 'grass', cls: 'wildlife' });
        for (const sd of [-1, 1]) for (let u = -18; u <= 18; u += 6) { const pq = A.at(ws + u - dist, sd < 0 ? edgeR - 2.5 - Math.abs(u) * 0.12 : edgeL + 2.5 + Math.abs(u) * 0.12); extra.push({ k: 'box', x: pq.p[0], y: pq.p[1], z0: 0.85, z1: 1.05, hx: 3, hy: 0.05, yaw: Math.atan2(pq.t[1], pq.t[0]), mat: 'bark', cls: 'wildlife' }); }
      }
      if (tile.picnic && cfg.flags.wild !== false) {   // brainstorm: picnic area — gravel clearing, 2 picnic tables, shelter roof on posts, fire ring, sign (signs)
        const ps = tile.s0 + 90 - dist, po = edgeL + 8, pq = A.at(ps, po), py = Math.atan2(pq.t[1], pq.t[0]);
        extra.push({ k: 'box', x: pq.p[0], y: pq.p[1], z0: 0, z1: 0.06, hx: 10, hy: 6, yaw: py, mat: 'gravel', cls: 'picnic' });
        for (const du of [-2.5, 2.5]) { const tq = A.at(ps + du - dist, po);   // picnic tables: top + two bench boxes
          extra.push({ k: 'box', x: tq.p[0], y: tq.p[1], z0: 0.72, z1: 0.8, hx: 0.9, hy: 2.2, yaw: py, mat: 'bark', cls: 'picnic' });
          for (const dv of [-0.8, 0.8]) { const bq = A.at(ps + du - dist, po + dv); extra.push({ k: 'box', x: bq.p[0], y: bq.p[1], z0: 0.4, z1: 0.46, hx: 0.35, hy: 1.8, yaw: py, mat: 'bark', cls: 'picnic' }); } }
        { const rq = A.at(ps - dist, po - 2.5); extra.push({ k: 'cyl', x: rq.p[0], y: rq.p[1], r: 0.5, z0: 0, z1: 0.25, mat: 'concrete', cls: 'picnic' }); }   // fire ring
        { const cq = A.at(ps + 4 - dist, po + 2); extra.push({ k: 'box', x: cq.p[0], y: cq.p[1], z0: 2.2, z1: 2.4, hx: 2.6, hy: 1.6, yaw: py, mat: 'concrete', cls: 'picnic' });   // shelter roof
          for (const du of [-1.2, 1.2]) for (const dv of [-0.7, 0.7]) { const pq2 = A.at(ps + 4 + du - dist, po + 2 + dv); extra.push({ k: 'cyl', x: pq2.p[0], y: pq2.p[1], r: 0.07, z0: 0, z1: 2.2, mat: 'bark', cls: 'picnic' }); } }
        if (cfg.flags.signs !== false) { const sq = A.at(ps - 6 - dist, edgeL + 2); extra.push({ k: 'cyl', x: sq.p[0], y: sq.p[1], r: 0.05, z0: 0, z1: 2.4, mat: 'pole', cls: 'picnic' }); extra.push({ k: 'box', x: sq.p[0], y: sq.p[1], z0: 2.2, z1: 2.7, hx: 0.5, hy: 0.45, yaw: Math.atan2(sq.t[1], sq.t[0]), mat: 'sign-yellow', cls: 'picnic' }); }
      }
      if (tile.sos && cfg.flags.wild !== false) {   // brainstorm: SOS niche — small paved bay off the left edge, hivis emergency box, phone sign (signs)
        const ss = tile.s0 + 120 - dist, so = edgeR - 2.6, sq = A.at(ss, so), sy = Math.atan2(sq.t[1], sq.t[0]);
        extra.push({ k: 'box', x: sq.p[0], y: sq.p[1], z0: 0, z1: 0.08, hx: 3, hy: 1.6, yaw: sy, mat: 'asphalt', cls: 'sos' });
        extra.push({ k: 'box', x: sq.p[0], y: sq.p[1], z0: 0, z1: 2.2, hx: 0.5, hy: 0.7, yaw: sy, mat: 'hivis', cls: 'sos' });
        if (cfg.flags.signs !== false) { const pq = A.at(ss + 2.5 - dist, edgeR - 1.8); extra.push({ k: 'cyl', x: pq.p[0], y: pq.p[1], r: 0.05, z0: 0, z1: 2.4, mat: 'pole', cls: 'sos' }); extra.push({ k: 'box', x: pq.p[0], y: pq.p[1], z0: 2.2, z1: 2.7, hx: 0.45, hy: 0.4, yaw: Math.atan2(pq.t[1], pq.t[0]), mat: 'sign-white', cls: 'sos' }); }
      }
      if (tile.view && cfg.flags.wild !== false) {   // brainstorm: mountain viewpoint — paved overlook off the left edge, railing on the drop side, bench, sign (signs)
        const vs = tile.s0 + 70 - dist, vo = edgeR - 7, vq = A.at(vs, vo), vy = Math.atan2(vq.t[1], vq.t[0]);
        extra.push({ k: 'box', x: vq.p[0], y: vq.p[1], z0: 0, z1: 0.1, hx: 14, hy: 5, yaw: vy, mat: 'concrete', cls: 'viewpoint' });
        for (let u = -6; u <= 6; u += 3) { const pq = A.at(vs + u - dist, vo - 2.2); extra.push({ k: 'cyl', x: pq.p[0], y: pq.p[1], r: 0.05, z0: 0, z1: 0.9, mat: 'pole', cls: 'viewpoint' }); }
        { const pq = A.at(vs - dist, vo - 2.2); extra.push({ k: 'box', x: pq.p[0], y: pq.p[1], z0: 0.8, z1: 0.9, hx: 7, hy: 0.04, yaw: vy, mat: 'pole', cls: 'viewpoint' }); }
        extra.push({ k: 'box', x: vq.p[0], y: vq.p[1], z0: 0.1, z1: 0.5, hx: 1.4, hy: 1.4, yaw: vy, mat: 'concrete', cls: 'viewpoint' });   // bench block
        if (cfg.flags.signs !== false) { const pq = A.at(vs + 7 - dist, vo + 2.5); extra.push({ k: 'cyl', x: pq.p[0], y: pq.p[1], r: 0.05, z0: 0, z1: 2.6, mat: 'pole', cls: 'viewpoint' }); extra.push({ k: 'box', x: pq.p[0], y: pq.p[1], z0: 2.4, z1: 3.0, hx: 0.7, hy: 0.55, yaw: Math.atan2(pq.t[1], pq.t[0]), mat: 'sign-green', cls: 'viewpoint' }); }
      }
      if (tile.fuel && cfg.flags.wild !== false) {   // brainstorm: fuel station off the right edge — apron, canopy on 4 columns, 2 pumps, price sign (sign behind signs)
        const fs = tile.s0 + 60 - dist, fo = edgeL + 9, fq = A.at(fs, fo), fy = Math.atan2(fq.t[1], fq.t[0]);
        extra.push({ k: 'box', x: fq.p[0], y: fq.p[1], z0: 0, z1: 0.08, hx: 12, hy: 7, yaw: fy, mat: 'asphalt', cls: 'fuel' });
        for (const du of [-4, 4]) for (const dv of [-2.6, 2.6]) { const pq = A.at(fs + du - dist, fo + dv); extra.push({ k: 'cyl', x: pq.p[0], y: pq.p[1], r: 0.22, z0: 0, z1: 4.6, mat: 'concrete', cls: 'fuel' }); }
        extra.push({ k: 'box', x: fq.p[0], y: fq.p[1], z0: 4.6, z1: 5.3, hx: 9.5, hy: 6, yaw: fy, mat: 'concrete', cls: 'fuel' });
        extra.push({ k: 'box', x: fq.p[0], y: fq.p[1], z0: 5.3, z1: 5.55, hx: 9.5, hy: 6, yaw: fy, mat: 'sign-yellow', cls: 'fuel' });
        for (const du of [-2.5, 2.5]) { const pq = A.at(fs + du - dist, fo - 3.4); extra.push({ k: 'box', x: pq.p[0], y: pq.p[1], z0: 0, z1: 1.7, hx: 0.5, hy: 0.9, yaw: fy, mat: 'wall', cls: 'fuel' }); extra.push({ k: 'box', x: pq.p[0], y: pq.p[1], z0: 1.7, z1: 1.85, hx: 0.55, hy: 0.95, yaw: fy, mat: 'reflector-red', cls: 'fuel' }); }
        if (cfg.flags.signs !== false) { const pq = A.at(fs - 9 - dist, edgeL + 2); extra.push({ k: 'cyl', x: pq.p[0], y: pq.p[1], r: 0.06, z0: 0, z1: 4.2, mat: 'pole', cls: 'fuel' }); extra.push({ k: 'box', x: pq.p[0], y: pq.p[1], z0: 3.4, z1: 4.2, hx: 0.9, hy: 0.7, yaw: Math.atan2(pq.t[1], pq.t[0]), mat: 'sign-white', cls: 'fuel' }); }
      }
      if (tile.layby && cfg.flags.wild !== false) {   // layby: paved strip off the right edge + parked car + sign (sign behind signs)
        const ls = tile.s0 + 80 - dist, lq = A.at(ls, edgeL + 3.5);
        extra.push({ k: 'box', x: lq.p[0], y: lq.p[1], z0: 0, z1: 0.05, hx: 20, hy: 2.8, yaw: Math.atan2(lq.t[1], lq.t[0]), mat: 'asphalt', cls: 'layby' });
        KP.parkedCar(ls + 10, edgeL + 3.5);
        if (cfg.flags.signs !== false) { const sq = A.at(ls - 4, edgeL + 1.6), sy = Math.atan2(sq.t[1], sq.t[0]);
          extra.push({ k: 'cyl', x: sq.p[0], y: sq.p[1], r: 0.05, z0: 0, z1: 2.2, mat: 'pole', cls: 'layby' });
          extra.push({ k: 'box', x: sq.p[0], y: sq.p[1], z0: 2.0, z1: 2.7, hx: 0.45, hy: 0.35, yaw: sy, mat: 'sign-white', cls: 'layby' }); }
      }
      if (tile.works && cfg.flags.wild !== false && cfg.flags.signs !== false) {   // roadworks zone (brainstorm, consent-gated): cone taper narrowing the right lane + works sign at entry + hivis barrier
        const ws = tile.s0 + 40 - dist;
        if (cfg.flags.signs !== false) { const sq = A.at(ws - 6, edgeL + 1.6), sy = Math.atan2(sq.t[1], sq.t[0]);   // entry sign on the left verge
          extra.push({ k: 'cyl', x: sq.p[0], y: sq.p[1], r: 0.05, z0: 0, z1: 2.4, mat: 'pole', cls: 'works' });
          extra.push({ k: 'box', x: sq.p[0], y: sq.p[1], z0: 2.1, z1: 2.8, hx: 0.5, hy: 0.4, yaw: sy, mat: 'sign-yellow', cls: 'works' }); }
        for (let u = 0; u < 14; u++) {   // cone taper: every 8 m, easing from the right edge toward the lane centre
          const cs = ws + u * 8, taper = u / 13, co = edgeR + 0.9 + (lane * 0.55) * taper, cq = A.at(cs, co), cy = Math.atan2(cq.t[1], cq.t[0]);
          extra.push({ k: 'cyl', x: cq.p[0], y: cq.p[1], r: 0.16, z0: 0, z1: 0.7, mat: 'hivis', cls: 'works-cone' });
          extra.push({ k: 'box', x: cq.p[0], y: cq.p[1], z0: 0.32, z1: 0.46, hx: 0.17, hy: 0.05, yaw: cy, mat: 'white-paint', cls: 'works-cone' }); }
        const bs = ws + 100, bq = A.at(bs, edgeR + 0.9 + lane * 0.55 * 0.8);
        extra.push({ k: 'box', x: bq.p[0], y: bq.p[1], z0: 0, z1: 0.9, hx: 6, hy: 0.5, yaw: Math.atan2(bq.t[1], bq.t[0]), mat: 'hivis', cls: 'works' });   // barrier across the narrowed lane
      }
      if (tile.toll && cfg.multilane && cfg.flags.wild !== false && cfg.flags.signs !== false) {   // toll plaza (brainstorm, consent-gated, 2+2 only): canopy on columns across both carriageways + booth boxes at the lane centres + sign
        const ts = tile.s0 + 60 - dist, ml = mlLanes();
        const tc = A.at(ts, (ml.outerR + ml.outerL) / 2), ty = Math.atan2(tc.t[1], tc.t[0]);
        extra.push({ k: 'box', x: tc.p[0], y: tc.p[1], z0: 5.2, z1: 6.0, hx: (ml.outerL - ml.outerR) / 2 + 1.5, hy: 1.2, yaw: ty, mat: 'concrete', cls: 'toll' });   // canopy roof
        for (const co of [ml.outerR + 0.8, ml.outerL - 0.8]) { const cc = A.at(ts, co); extra.push({ k: 'cyl', x: cc.p[0], y: cc.p[1], r: 0.18, z0: 0, z1: 5.2, mat: 'pole', cls: 'toll' }); }   // columns
        for (const bc of [ml.right + 1.85, ml.medC, ml.oncMid]) { const bq = A.at(ts + 2, bc), by = Math.atan2(bq.t[1], bq.t[0]);   // booths on own right lane, median, oncoming lane
          extra.push({ k: 'box', x: bq.p[0], y: bq.p[1], z0: 0, z1: 2.6, hx: 1.1, hy: 1.4, yaw: by, mat: 'wall-light', cls: 'toll' });
          extra.push({ k: 'box', x: bq.p[0], y: bq.p[1], z0: 2.6, z1: 3.0, hx: 1.2, hy: 1.5, yaw: by, mat: 'sign-green', cls: 'toll' }); }
        const sq = A.at(ts - 8, edgeL + 1.6), sy = Math.atan2(sq.t[1], sq.t[0]);
        extra.push({ k: 'cyl', x: sq.p[0], y: sq.p[1], r: 0.05, z0: 0, z1: 2.4, mat: 'pole', cls: 'toll' });
        extra.push({ k: 'box', x: sq.p[0], y: sq.p[1], z0: 2.1, z1: 2.8, hx: 0.5, hy: 0.4, yaw: sy, mat: 'sign-green', cls: 'toll' });
      }
      if (tile.vms && cfg.flags.signs !== false && cfg.flags.wild !== false) {   // VMS gantry (brainstorm, consent-gated): two columns + beam over the road + dark sign face with amber legend
        const vs = tile.s0 + 70 - dist, span = (edgeL - edgeR) / 2 + 2.2;
        for (const co of [edgeR - 1.2, edgeL + 1.2]) { const cc = A.at(vs, co); extra.push({ k: 'cyl', x: cc.p[0], y: cc.p[1], r: 0.14, z0: 0, z1: 5.6, mat: 'pole', cls: 'vms' }); }
        const bc = A.at(vs, 0), by = Math.atan2(bc.t[1], bc.t[0]);
        extra.push({ k: 'box', x: bc.p[0], y: bc.p[1], z0: 5.0, z1: 5.7, hx: span, hy: 0.35, yaw: by, mat: 'wall', cls: 'vms' });   // gantry beam
        extra.push({ k: 'box', x: bc.p[0], y: bc.p[1], z0: 3.4, z1: 5.0, hx: span * 0.8, hy: 1.7, yaw: by, mat: 'sign-back', cls: 'vms' });   // sign housing
        extra.push({ k: 'box', x: bc.p[0], y: bc.p[1], z0: 3.6, z1: 4.8, hx: span * 0.72, hy: 1.5, yaw: by, mat: 'sign-yellow', cls: 'vms' });   // amber legend face
      }
      if (cfg.crossing && tile.crossing && cfg.flags.wild !== false) {   // §2-crossing: level crossing — ballast strip, two rails across the road, ties, crossbuck (behind the signs flag)
        const cs = tile.s0 + 100 - dist, cw = (edgeL - edgeR) / 2 + 5, cq = A.at(cs, 0);
        extra.push({ k: 'box', x: cq.p[0], y: cq.p[1], z0: 0, z1: 0.06, hx: 3, hy: cw, yaw: Math.atan2(cq.t[1], cq.t[0]), mat: 'gravel', cls: 'crossing' });
        for (const ro of [-0.75, 0.75]) { const rq = A.at(cs, ro); extra.push({ k: 'box', x: rq.p[0], y: rq.p[1], z0: 0.07, z1: 0.15, hx: 0.07, hy: cw, yaw: Math.atan2(rq.t[1], rq.t[0]), mat: 'pole', cls: 'crossing' }); }
        for (let ds = -3; ds <= 3; ds += 0.6) { const tq = A.at(cs + ds, 0); extra.push({ k: 'box', x: tq.p[0], y: tq.p[1], z0: 0, z1: 0.07, hx: 0.15, hy: cw - 0.5, yaw: Math.atan2(tq.t[1], tq.t[0]), mat: 'bark', cls: 'crossing' }); }
        if (cfg.flags.signs !== false) for (const sd of [-1, 1]) { const sq = A.at(cs + sd * 6, sd < 0 ? edgeR - 2.2 : edgeL + 2.2), sy = Math.atan2(sq.t[1], sq.t[0]);
          extra.push({ k: 'cyl', x: sq.p[0], y: sq.p[1], r: 0.05, z0: 0, z1: 2.5, mat: 'pole', cls: 'crossing' });
          extra.push({ k: 'box', x: sq.p[0], y: sq.p[1], z0: 2.35, z1: 2.55, hx: 0.95, hy: 0.06, yaw: sy + 0.55, mat: 'sign-white', cls: 'crossing' });
          extra.push({ k: 'box', x: sq.p[0], y: sq.p[1], z0: 2.35, z1: 2.55, hx: 0.95, hy: 0.06, yaw: sy - 0.55, mat: 'sign-white', cls: 'crossing' }); }
      }
      const lampRule = cfg.lampRule || 'urban-only', lampTile = !tile.tunnel && (bp ? bp.lampGap > 0 : (lampRule === 'all' || (lampRule !== 'off' && (junction || tile.kind === 'urban'))));   // §2-endless: the biome sets the lamp spacing
      if (lampTile && cfg.lamps !== 'off') {
        const rgb = RF.Era.lampRGB(cfg.lamps), K = D.kit({ Lw: lane, A: null, rand: () => 0.5 }), gap = bp ? bp.lampGap : (lampRule === 'sparse' ? 100 : 50);
        for (let u = 25, i = 0; u < TILE_LEN; u += gap, i++) {
          const s = tile.s0 + u - dist, side = i % 2 ? 1 : -1, b = side < 0 ? edgeR - 1 : edgeL + 1, lampStyle = bp && bp.lampStyle || 'cobra', hgt = lampStyle === 'mast' ? 9 : lampStyle === 'low' ? 6 : 7, arm = lampStyle === 'mast' ? 1.4 : 0.8, head = b - side * arm;
          if (s < -65 || s > CULL) continue;
          K.add({ k: 'cyl', x: s, y: b, r: 0.065, z0: 0, z1: hgt, mat: 'pole', cls: 'street-lamp' });
          K.add({ k: 'box', x: s, y: (b + head) / 2, hx: 0.08, hy: (arm + 0.2) / 2, z0: hgt - 0.1, z1: hgt, mat: 'pole', cls: 'street-lamp' });   // glm5.2/qwen3.8max: hy (arm + 0.2)/2 restores base 0.5 for cobra/low (arm=0.8) and gives 0.8 for mast — the §2-endless parameterisation had (arm + 0.4)/2 = 0.6, which moved every shipped lamp's bracket by 0.1 m (scene-digest 16 tile pins). qwen3.8max/SCENE-DIGEST-ATTRIBUTION.md
          K.add({ k: 'ell', x: s, y: head, z: hgt - 0.1, rx: 0.3, ry: 0.18, rz: 0.05, mat: 'lamp-head', emit: rgb.map((v) => 9000 * v), cls: 'street-lamp', roadSide: side });
          if (p.detailedModels) {   // catalogue #1: lamp housing + flat lens under the emissive head
            K.add({ k: 'box', x: s, y: head, hx: 0.36, hy: 0.22, z0: hgt - 0.02, z1: hgt + 0.12, mat: 'pole', cls: 'street-lamp' });
            K.add({ k: 'ell', x: s, y: head, z: hgt - 0.14, rx: 0.26, ry: 0.15, rz: 0.03, mat: 'lamp-head', emit: rgb.map((v) => 14000 * v), cls: 'street-lamp', roadSide: side });
          }
          const q = A.at(s, head); const psi = Math.atan2(q.t[1], q.t[0]); lights.push({ x: q.p[0], y: q.p[1], z: hgt - 0.15, cd: 900, rgb, street: [side * Math.sin(psi), -side * Math.cos(psi)] });
        }
        for (const ob of K.O) extra.push(move(Object.assign({}, ob), ob, ob.x, A));
      }
      // The city crosser (see pedCrossing): one walker per cycle, placed in the tile's own s range, so the stop line and the walker agree.
      if (tile.kind === 'urban' && cfg.flags.people !== false) {
        const ev = pedCrossing(cfg.seed, tile.k, Math.floor(t / PED.cycle));
        if (ev && t >= ev.start && t < ev.end && ev.s - dist > -65 && ev.s - dist < CULL) {
          const w = pedCrossingPose(lane, ev, t), K = D.kit({ Lw: lane, A: null, rand: () => 0.5, reflectiveClothing: cfg.pedMode, foliageSeed: PED_SEED(cfg.seed) });
          K.person(ev.s - dist, w.off, CROSSER_KIND(), { dir: [0, w.dir], gait: w.gait, motion: w.motion, id: 'cross:' + tile.k + ':' + ev.start });
          for (const ob of K.O) extra.push(move(Object.assign({}, ob), ob, ob.x, A));
        }
      }
    }
    for (const m of src.markings) { const n = Object.assign({}, m, { skip }); if (m.pat) n.pat = Object.assign({}, m.pat, { s0: m.pat.s0 - dist, s1: m.pat.s1 - dist }); marks.push(n); }
    // Clear the side-road openings of fixed roadside props (actors and moving traffic retain their own behaviour).
    const filtered = obs.filter((ob) => {
      if (ob.traffic || ob.cls === 'person' || ob.cls === 'deer') return true;
      const f = A.frame(ob.x, ob.y), a = (ob.yaw || 0) - Math.atan2(f.t[1], f.t[0]), c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
      const hs = ob.k === 'box' ? c * ob.hx + sn * ob.hy : Math.max(ob.r || 0, ob.rx || 0, ob.ry || 0), ho = ob.k === 'box' ? sn * ob.hx + c * ob.hy : hs;
      return !crossings.some((q) => f.s + hs >= q.s0 - 1 && f.s - hs <= q.s1 + 1 && f.off + ho >= q.o0 && f.off - ho <= q.o1);
    });
    const objs = filtered.concat(extra);   // hills: under the 3D pipeline every object sits on the elevated surface, not z=0
    return { A, objects: A.touge ? D.Models.actors(objs, p.detailedModels).map((ob) => RF.Touge.lift(ob, A)) : D.Models.actors(objs, p.detailedModels), markings: marks, crossings, lights };
  }
  // Filtered asphalt grain for the dynamic ground; no screen-space noise or moving texture on objects.
  function tileGrain(dist, wet) {
    return (s, off, h) => {
      let n = 0;
      for (const [scale, weight] of [[0.15, 0.45], [0.6, 0.35], [2.4, 0.2]]) {
        const f = Math.max(0, Math.min(1, (h / scale - 0.4) / 0.8)), fade = 1 - f * f * (3 - 2 * f);
        n += weight * fade * Math.sin((s + dist) / scale * 2.7 + Math.sin(off / scale * 3.1)) * Math.sin(off / scale * 2.3 + 0.7);
      }
      return 1 + TEX_AMP * (wet ? 0.5 : 1) * n;
    };
  }
  function tileFrame(p, dist, t, rgba, ss, tauOf, tileRow, world) {
    const sc = world || tileWorld(p, dist, t, tauOf), r = D.render(Object.assign({}, camOf(p), { arc: sc.A, layer: 'frame', rgba, ss: ss || 2, tight: true, tileRow, groundCache: p.src.tiles.groundCache, hazardMask: p.hazardMask, hazardBodyMask: p.hazardBodyMask, sampleTiles: p.sampleTiles, pointLights: sc.lights, lampRoad: p.lampRoad, lampClass: p.lampClass, lampKind: p.lampKind, crossings: sc.crossings,
      grain: p.src.tiles.grain ? tileGrain(dist, p.src.tiles.wet) : null, scene: { objects: sc.objects, markings: sc.markings, verge: p.src.verge } }));
    r.rows.trows = r.trows; r.rows.TS = r.TS; return r.rows;
  }
  // a pose of a walker or deer `tau` s after it started moving: where it is along the road (s) and across it (off), and its leg swing
  function actorPose(a, tau) {
    const run = a.mode === 'graze' ? 0 : Math.max(0, tau - (a.delay || 0)), d = Math.min(a.spd * run, a.len), moving = run > 0 && d < a.len;
    if (a.kind === 'person') {   // legs follow the distance walked, and settle when it stops (D.Models.pedestrian)
      const stoppedFor = run > 0 && d >= a.len ? run - a.len / a.spd : null, p = D.Models.pedestrian(d, stoppedFor);
      return { s: a.s0 + a.ds * d, off: a.off0 + a.doff * d, motion: p.motion, gait: p.gait };
    }
    return { s: a.s0 + a.ds * d, off: a.off0 + a.doff * d, motion:D.Models.locomotion(a.kind,d,a.spd,moving,a.gaitState), gait: moving ? (a.kind === 'deer' ? 0.14 : 0.11) * Math.sin(2 * Math.PI * (a.kind === 'deer' ? 1.4 : 1.8) * run) : 0 };
  }
  // the objects as the car at distance `dist` sees them (car frame). Every object appears once, at s ∈ [dist − 6, dist − 6 + PERIOD); A: RF.Road.arc or null
  // ob copied to n, moved to `rel` m ahead of the car (on a bend: along the lane, turned with the tangent)
  function move(n, ob, rel, A) {
    n.bs = undefined;
    if (A) {
      const q = A.at(rel, ob.y), psi = Math.atan2(q.t[1], q.t[0]), c = Math.cos(psi), sn = Math.sin(psi);
      n.x = q.p[0]; n.y = q.p[1];
      if(ob.detail){const a=A.at(rel+ob.detail.x-ob.x,ob.detail.y);n.detail={...ob.detail,x:a.p[0],y:a.p[1],yaw:ob.detail.yaw+psi};}
      if (ob.k === 'box') n.yaw = (ob.yaw || 0) + psi;
      if (ob.roadSide) n.street = [ob.roadSide * sn, -ob.roadSide * c];   // LAMP-DIST: the lamp's street side (world, horizontal) = the arm direction, local -side x-axis rotated by psi
      else if (ob.k === 'disc') { n.nx = ob.nx * c - ob.ny * sn; n.ny = ob.nx * sn + ob.ny * c; }
      // POWERLINES only: turn a sloped wire segment's axis with the road. Guarded so no existing sloped cylinder (birch branches) moves.
      if (ob.axis && ob.cls === 'powerline') n.axis = [ob.axis[0] * c - ob.axis[1] * sn, ob.axis[0] * sn + ob.axis[1] * c, ob.axis[2]];
    } else { n.x = rel; if(ob.detail)n.detail={...ob.detail,x:ob.detail.x+rel-ob.x}; }
    return n;
  }
  /* tauOf(id, rel0) → seconds since that walker/deer started moving (0 without it: they stand where they start). Random scenery: the chunks around the car, each object once */
  function place(src, dist, A, tauOf, skip, deerBehaviour) {
    const out = [];
    if (src.chunk) {
      const k0 = Math.floor((dist - 6) / PERIOD), K = D.kit({ Lw: src.lane, A: null, rand: () => 0.5, reflectiveClothing: src.pedMode, foliageSeed: PED_SEED(src.pedSeed) });
      for (let k = k0 - 1; k <= k0 + 1; k++) {
        const base = k * PERIOD, ch = src.chunk(k);
        if (k >= k0) for (const ob of ch.objects) { const rel = ob.x + base - dist; if (rel >= -6 && rel <= CULL) { const n = move(Object.assign({}, ob), ob, rel, A); if (!skip || !skip(n)) out.push(n); } }
        for (const a of ch.actors) {
          const id = k + ':' + a.id, tau = tauOf ? tauOf(id, base + a.s0 - dist) : 0, ps = actorPose(a, tau), rel = base + ps.s - dist; if (rel < -6 || rel > CULL) continue;
          const n0 = K.O.length, attention=deerBehaviour&&a.kind==='deer'?D.Models.deerAttention((src.traffic?.seed||0)+':'+id,tauOf?tauOf('@'+id):-1):null;
          // Behaviour on: the walk runs as it does with behaviour off until the bolt; the bolt starts from where the deer is then (walk clock frozen at bolt onset), so a deer that has stepped onto the carriageway bounds off it.
          if(attention&&attention.state==='bolt')Object.assign(ps,actorPose(a,Math.max(0,tau-(attention.elapsed-attention.bolt))));
          if (attention && attention.state==='bolt') { const d=Math.max(0,attention.elapsed-attention.bolt)*3.8;ps.off+=a.side*d;ps.motion=D.Models.locomotion('deer',d,3.8,true,'bound'); }
          if (a.kind === 'deer') K.deer(rel, ps.off, { face: (a.side > 0 ? 1 : -1)*(attention?.state==='bolt'?-1:1), gait: ps.gait, motion:ps.motion, attention, id }); else K.person(rel, ps.off, a.ptype, { dir: [a.ds, a.doff], gait: ps.gait, motion:ps.motion, id: a.id });
          for (let i = n0; i < K.O.length; i++) out.push(move(Object.assign({}, K.O[i]), K.O[i], K.O[i].x, A));
        }
      }
      return out;
    }
    for (const ob of src.objects) {
      const cycle=-Math.floor((ob.x-dist+6)/PERIOD),rel=ob.x-dist+cycle*PERIOD,n=move(Object.assign({},ob),ob,rel,A);
      if(deerBehaviour&&ob.detailPart==='deer'){
        if(!ob.detail)continue;
        const id=cycle+':static:'+ob.modelId,attention=D.Models.deerAttention((src.traffic?.seed||0)+':'+id,tauOf?tauOf('@'+id):-1),d=attention.state==='bolt'?Math.max(0,attention.elapsed-attention.bolt)*3.8:0,side=ob.y>src.lane/2?1:-1,K=D.kit({Lw:src.lane,A,rand:()=>.5});
        K.deer(rel,ob.detail.y+side*d,{attention,motion:D.Models.locomotion('deer',d,3.8,d>0,'bound'),face:d>0?-side:ob.detail.face,id});out.push(...K.O);continue;
      }
      if(!skip||!skip(n))out.push(n);
    }
    return out;
  }
  // Tuning, not an OEM control law: swivel follows the curvature under the car (a stand-in for steering angle; the sim has no
  // separate steering or yaw), 8..30 m gain, 15° clamp, 12°/s out into a bend, 30°/s back to centre.
  const AFS_MAX = Math.PI / 12, AFS_RATE = Math.PI / 15, AFS_RETURN = Math.PI / 6;
  function steeringSignal(src, x, v) {
    const c = curvatureAt(src, x), ahead = curvatureAt(src, x + Math.max(8, Math.min(30, v * .8)));
    // Straightening road ahead wins over the bend under the car, so the beam starts coming back as the wheels do.
    return { current: c, preview: Math.abs(ahead) < Math.abs(c) ? ahead : c };
  }
  function afsTarget(src, x, v) {
    const c = steeringSignal(src, x, v).preview;
    return Math.max(-AFS_MAX, Math.min(AFS_MAX, c * Math.max(8, Math.min(30, v * .8)) * Math.min(1, Math.max(0, v) / 3)));
  }
  function lightingStep(state, src, x, v, dt, afs, cornering) {
    state = state || { yaw: 0, left: 0, right: 0 };
    const slew = (a,b,rate) => a + Math.max(-rate * dt, Math.min(rate * dt, b-a));
    const swivel = (a,b) => slew(a, b, Math.abs(b) < Math.abs(a) ? AFS_RETURN : AFS_RATE);
    const c = steeringSignal(src,x,v).current;
    // Current curvature only: do not fire a discrete lamp early on a straight or through junctions we do not turn at.
    const strength = cornering ? Math.max(0, Math.min(1, (Math.abs(c)-.008)/.012)) * Math.max(0, Math.min(1,(40-v*3.6)/5)) : 0;
    return { yaw: afs ? swivel(state.yaw, RF.DriveAnim.afsTarget(src,x,v)) : 0,
      left: cornering ? slew(state.left,c>0?strength:0,2) : 0, right: cornering ? slew(state.right,c<0?strength:0,2) : 0 };
  }
  // Advance the lighting over dt in fixed ~1/60 s substeps (at most 12), so the swivel and the sampled target stay fps-independent.
  // dt <= 1/60 is one call with the original dt, so frames at 60+ fps are unchanged. x and v are the same for every substep.
  function lightingSubsteps(state, src, x, v, dt, afs, cornering) {
    const n = dt > 0 ? Math.max(1, Math.min(12, Math.ceil(dt * 60 - 1e-9))) : 1, h = dt / n;
    let s = state;
    for (let i = 0; i < n; i++) s = lightingStep(s, src, x, v, h, afs, cornering);
    return s;
  }
  const lightingExtras = p => !!(p.trafficBeams || p.surfaceSheen || p.lampPitch || p.pitch || p.afs || p.corneringLamps || p.yaw || p.cornerLeft || p.cornerRight);
  // Tuning, not a passenger-car measurement: 0.12 deg/(m/s²), critically damped 1.5 Hz.
  // Exact constant-input solution stays stable at low frame rates. Positive acceleration lifts the beam.
  function pitchStep(state, acceleration, dt) {
    const q = state || { angle: 0, rate: 0 }, target = Math.max(-2, Math.min(2, 0.12 * acceleration)) * Math.PI / 180, w = 2 * Math.PI * 1.5;
    const x = q.angle - target, b = q.rate + w * x, e = Math.exp(-w * Math.max(0, dt));
    return { angle: target + (x + b * dt) * e, rate: (q.rate - w * b * dt) * e };
  }
  const camOf = (p) => ({ w: p.w, h: p.h, hfov: p.hfov, eye: eyeOf(p), lamps: p.lamps, lut: p.lut, conv: p.conv, arc: p.A, lane: p.lane, look: p.look, profile: p.profile, src: p.src, trafficBeams: p.trafficBeams, lightRange: p.lightRange, lightCars: p.lightCars, surfaceSheen: p.surfaceSheen, pitch: p.pitch, yaw: p.yaw, cornerLeft: p.cornerLeft, cornerRight: p.cornerRight, lampRGB: p.lampRGB });
  /* the lit ground: A = everything that does not move; each patterned marking (the dashes, a crossing, a stop line) is a layer: the markings that share one pattern are drawn solid and what they add over A is its B,
   * which the compose shader fades by the pattern's coverage at s + dist. Lit paint adds linearly, so layers sum (where two overlap the sum is a little more than the still view's first-marking-wins: city's crossing over the dash).
   * layers = [{ pat, B }] (at most MAX_PAT; more patterned markings than that stay in A as they are at dist 0); B and pat = the first layer's (null: nothing patterned)  */
  const MAX_PAT = 4;
  function ground(p) {
    const cam = camOf(p), t0 = Date.now(), groups = new Map();
    for (const m of p.src.markings) if (m.pat) { const k = JSON.stringify(m.pat); if (groups.has(k) || groups.size < MAX_PAT) (groups.get(k) || groups.set(k, []).get(k)).push(m); }
    const moving = new Set([].concat(...groups.values())), stat = p.src.markings.filter((m) => !moving.has(m));
    const A = D.render(Object.assign({ ss: 1, scene: { objects: [], markings: stat, verge: p.src.verge } }, cam)).rgb, layers = [];
    for (const ms of groups.values()) {
      const S = D.render(Object.assign({ ss: 1, scene: { objects: [], markings: stat.concat(ms.map((m) => Object.assign({}, m, { pat: null }))), verge: p.src.verge } }, cam)).rgb, B = new Float32Array(S.length);
      for (let i = 0; i < S.length; i++) B[i] = S[i] - A[i];
      layers.push({ pat: ms[0].pat, B });
    }
    return { A, B: layers.length ? layers[0].B : null, pat: layers.length ? layers[0].pat : null, layers, ms: Date.now() - t0 };
  }
  // the shader's per-pattern inputs at a drive distance: each pattern's phase is dist mod its own period
  const patArgs = (g, dist) => g.layers.map((L) => ({ pat: L.pat, dist: dist % L.pat.period }));
  // the objects at `dist`, rendered into rgba (4·w·h, cleared by the caller where it was written last); → rows [y0, y1) touched
  /* Foliage and bark (reflectance ≤ 0.08, nothing retroreflective) the beam cannot reach is black on the screen whether or not it is traced, and the trees are what makes a
   * dense roadside slow (huge ellipsoids). An upper bound of its luminance, from the beam's largest intensity over the object's bounding cube and the nearest distance, below
   * 1e-3 cd/m² (a third of one 8-bit step at EV 0, black at any EV in range): not traced. Not with ambient light (it lights diffuse surfaces by itself).                       */
  function dimFoliage(p) {
    if (lightingExtras(p)) return null;
    if (p.look && p.look.ambient > 0) return null;
    return (n) => {
      if (n.cls !== 'veg') return false;
      D.boundOf(n); const b = n.bs, R = b[3], rho = typeof n.mat === 'string' && D.MAT_DEF[n.mat] ? Math.max(...D.MAT_DEF[n.mat].rho, 0.08) : 0.08; let I = 0;     // (birch bark reflects 0.45, not 0.08)
      for (const L of p.lamps) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
        D.hvFast(b[0] + i * R - L[0], b[1] + j * R - L[1], b[2] + k * R - L[2], p.conv || 'A'); const q = D.lutAt(p.lut, D.hv()[0], D.hv()[1]); if (q > I) I = q;
      }
      if (!(I > 0)) return true;
      const d = Math.max(Math.hypot(b[0] - p.lamps[0][0], b[1] - p.lamps[0][1], b[2] - p.lamps[0][2]) - R, 0.5);
      return 3 * p.lamps.length * rho / Math.PI * I / (d * d) < 1e-3;
    };
  }
  // Fixed intersections use the same repeating world as their objects. Move finite
  // cross-street markings and lane openings together; ordinary lane dashes retain their phase.
  function fixedIntersection(src, dist) {
    const shift = Math.ceil((dist - src.cross.s1) / PERIOD) * PERIOD - dist;
    const cross = { s0: src.cross.s0 + shift, s1: src.cross.s1 + shift };
    const markings = src.markings.map(m => Object.assign({}, m, m.skip
      ? { skip: m.skip.map(([a, b]) => [a + shift, b + shift]), ...(m.pat ? { pat: { ...m.pat, s0: m.pat.s0 - dist % m.pat.period, s1: m.pat.s1 - dist % m.pat.period } } : {}) }
      : m.pat ? { pat: { ...m.pat, s0: m.pat.s0 + shift, s1: m.pat.s1 + shift } } : {}));
    return { markings, crossings: [{ ...cross, o0: -1e5, o1: 1e5 }] };
  }
  // tileRow(ty) → true: trace only these 16-px tile rows (a worker's share); the rows come back with .trows = the tile rows that were traced
  function objects(p, dist, rgba, ss, tauOf, tileRow, placed, t) {
    if (p.src.tiles) return tileFrame(p, dist, t || 0, rgba, ss, tauOf, tileRow, placed);
    if (p.src.cross || (sheenOn(p.look)) || lightingExtras(p)) {   // sheenOn: wet sheen, incl. the dryStreaks floor at wetness 0
      const markings = p.src.markings.map((m) => m.pat ? Object.assign({}, m, { pat: Object.assign({}, m.pat, { s0: m.pat.s0 - dist % m.pat.period, s1: m.pat.s1 - dist % m.pat.period }) }) : m);
      const fixed = p.src.cross ? fixedIntersection(p.src, dist) : null;
      const r = D.render(Object.assign({}, camOf(p), { ss: ss || 2, layer: 'frame', tight: true, rgba, tileRow, crossings: fixed ? fixed.crossings : [], grain: D.wetnessOf(p.look) > 0 && p.look.grain ? tileGrain(dist, true) : null, scene: { objects: placed || placedObjects(p, dist, t || 0, tauOf), markings: fixed ? fixed.markings : markings, verge: p.src.verge } }));
      r.rows.trows = r.trows; r.rows.TS = r.TS; return r.rows;
    }
    const r = D.render(Object.assign({ ss: ss || 2, layer: 'objects', tight: true, rgba, tileRow, scene: { objects: placed || placedObjects(p, dist, t || 0, tauOf), markings: [], verge: p.src.verge } }, camOf(p)));
    r.rows.trows = r.trows; r.rows.TS = r.TS; return r.rows;
  }
  // walkers and deer start to move when the car is ACT m from where they stood: act = id → the clock (s) at that moment. Pure state, so every thread that sees the same frames keeps the same copy
  // @ clocks are deer attention onset, independent of the legacy movement clock; -1 means still grazing.
  const tauFor = (act, t) => (id) => { const t0 = act.get(id); return t0 === undefined ? (id[0]==='@'?-1:0) : t - t0; };
  // start the walkers and deer the car has come within ACT m of (the page does this once per frame and hands the result to every thread, so they all pose the same actor the same way)
  function activate(src, dist, t, act) {
    if (src.tiles && src.tiles.mountain) return RF.Touge.activate(src, dist, t, act);
    if (!src.chunk) {
      for(const ob of src.objects)if(ob.detailPart==='deer'&&ob.detail){const cycle=-Math.floor((ob.x-dist+6)/PERIOD),id=cycle+':static:'+ob.modelId;if(!act.has('@'+id)&&ob.x+cycle*PERIOD-dist<=D.Models.deerProfile((src.traffic?.seed||0)+':'+id).trigger)act.set('@'+id,t);}
      return;
    }
    const k0 = Math.floor((dist - 6) / PERIOD);
    for (let k = k0 - 1; k <= k0 + 1; k++) for (const a of src.chunk(k).actors) { const id = k + ':' + a.id; if (!act.has(id) && k * PERIOD + a.s0 - dist <= ACT) act.set(id, t); if(a.kind==='deer'&&!act.has('@'+id)&&k*PERIOD+a.s0-dist<=D.Models.deerProfile((src.traffic?.seed||0)+':'+id).trigger)act.set('@'+id,t); }
  }
  function pruneAct(act, dist) { if (act.size > 80) { const k0 = Math.floor((dist - 6) / PERIOD); for (const id of act.keys()) if (+id.replace(/^@/,'').split(':')[0] < k0 - 2) act.delete(id); } }
  /* The object trace of one worker thread (js/drive-worker.js; the page can run one too, tests do). It rebuilds the scenery itself from parameters (materials are functions: they cannot cross postMessage),
   * and for every frame traces its share of the picture: tile rows ty with ty % n === i, packed into one Float32Array (the rows of each traced tile row, in order). Same code as the page's own trace, so the pixels are the same. */
  function tracer() {
    let p = null, rgba = null, prev = [], cfgId = 0, seq = -1, placed = null;
    return {
      cfg(m) {
        const q = m.p; p = Object.assign({}, q, { A: m.arc ? RF.Road.arc(m.arc.R, m.arc.dir) : null }); p.src = source(m.src[0], m.src[1], m.src[2], m.src[3], m.src[4]);
        rgba = new Float32Array(4 * p.w * p.h); prev = []; cfgId = m.id; seq = -1; placed = null;
      },
      // job m: { seq, dist, t, ss, act (id, clock pairs), c, K (the tile rows ty % K === c), ret (a buffer to reuse), wid }
      job(m) {
        const t0 = performance.now(), W = p.w, H = p.h, TS = 16; p.profile = m.profile ? {} : null;
        for (const ty of prev) rgba.fill(0, ty * TS * W * 4, Math.min(H, (ty + 1) * TS) * W * 4);
        if (m.seq !== seq) { seq = m.seq; if (m.speed !== undefined) p.src.traffic.speed = m.speed; p.src.traffic.frame = m.traffic ? { dist: m.dist, t: m.t, cars: m.traffic } : null; placed = (p.src.tiles ? tileWorld : placedObjects)(p, m.dist, m.t, tauFor(new Map(m.act), m.t)); }          // the scenery of this frame, placed once for all this thread's jobs
        const rows = objects(p, m.dist, rgba, m.ss, null, m.K > 1 ? (ty) => ty % m.K === m.c : null, placed), tr = rows.trows;
        let len = 0; for (const ty of tr) len += (Math.min(H, (ty + 1) * TS) - ty * TS) * W * 4;
        const f = m.ret && m.ret.byteLength >= len * 4 ? new Float32Array(m.ret) : new Float32Array(len); let off = 0;
        for (const ty of tr) { const a = ty * TS * W * 4, b = Math.min(H, (ty + 1) * TS) * W * 4; f.set(rgba.subarray(a, b), off); off += b - a; }
        prev = tr;
        return { type: 'rows', seq: m.seq, cfg: cfgId, wid: m.wid, c: m.c, trows: tr, buf: f.buffer, len, ms: performance.now() - t0, profile: p.profile };
      },
    };
  }
  // coverage of a pixel's footprint [s − h, s + h] by the stripe pattern at s + dist (drive.js covLon with the pattern shifted)
  const stripe = (pat, s, h) => D.covLon(s, h, pat);
  // the sum the shader computes, in plain JS: rgb (cd/m²) of the whole picture at `dist`. g = ground(p), rgba = objects(...)'s buffer
  function composeCPU(p, g, rgba, dist) {
    const w = p.w, h = p.h, tanH = Math.tan(p.hfov * Math.PI / 360), tanV = tanH * h / w, d0 = 2 * tanH / w, A = p.A, out = new Float32Array(3 * w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const q = y * w + x, u = (x + 0.5) / w * 2 - 1, v = 1 - (y + 0.5) / h * 2; const ks = [];
      if (g.layers && g.layers.length) {
        let dx = 1, dy = -u * tanH, dz = v * tanV; const il = 1 / Math.hypot(dx, dy, dz); dx *= il; dy *= il; dz *= il;
        if (dz < -1e-6) {
          const eyeP = eyeOf(p), tg = -eyeP[2] / dz, px = eyeP[0] + tg * dx, py = eyeP[1] + tg * dy, s = A ? A.frame(px, py).s : px, hl = Math.max(0.5 * tg * d0, 1e-4) / Math.max(-dz, 0.003);
          for (const L of g.layers) ks.push(stripe(L.pat, s + dist, hl));
        }
      }
      const cov = rgba ? rgba[4 * q + 3] : 0;
      for (let c = 0; c < 3; c++) { let gr = g.A[3 * q + c]; for (let j = 0; j < ks.length; j++) gr += ks[j] * g.layers[j].B[3 * q + c]; out[3 * q + c] = (rgba ? rgba[4 * q + c] : 0) + (1 - cov) * gr; }
    }
    return out;
  }

  // ---------------------------------------------------------------- GPU
  const VS = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
  const FS_COMPOSE = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uA, uO; uniform highp sampler2DArray uB; uniform vec2 uSize; uniform vec3 uEye; uniform float uTanH, uTanV, uDelta0, uR, uSg, uTex, uTexDist, uLw, uVw; uniform int uNP; uniform vec4 uPat[4]; uniform float uPd[4];
out vec4 o;
float F(float x, vec4 pt) { float u = x - pt.x; float n = floor(u / pt.z); return n * pt.w + min(u - n * pt.z, pt.w); }
// asphalt grain: value noise in road coordinates (s along, off across), three scales (15 cm, 60 cm, 2.4 m), each faded out where a pixel's footprint F (m) is as big as its cells: no shimmer, same mean
float hsh(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 c, float N) { vec2 i = floor(c), f = fract(c); f = f * f * (3.0 - 2.0 * f); float x0 = mod(i.x, N), x1 = mod(i.x + 1.0, N);
  return mix(mix(hsh(vec2(x0, i.y)), hsh(vec2(x1, i.y)), f.x), mix(hsh(vec2(x0, i.y + 1.0)), hsh(vec2(x1, i.y + 1.0)), f.x), f.y); }
float grain(float s, float off, float F) {
  float a = 1.0 - smoothstep(0.4, 1.2, F / 0.15), b = 1.0 - smoothstep(0.4, 1.2, F / 0.6), c = 1.0 - smoothstep(0.4, 1.2, F / 2.4);
  return 0.45 * a * (vn(vec2(s / 0.15, off / 0.15), 512.0) * 2.0 - 1.0) + 0.35 * b * (vn(vec2(s / 0.6, off / 0.6), 128.0) * 2.0 - 1.0) + 0.2 * c * (vn(vec2(s / 2.4, off / 2.4), 32.0) * 2.0 - 1.0);
}
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy); vec3 g = texelFetch(uA, ip, 0).rgb; vec4 ob = texelFetch(uO, ip, 0);
  if (uNP > 0 || uTex > 0.0) {
    float u = gl_FragCoord.x / uSize.x * 2.0 - 1.0, v = 1.0 - gl_FragCoord.y / uSize.y * 2.0;
    vec3 d = normalize(vec3(1.0, -u * uTanH, v * uTanV));
    if (d.z < -1e-6) {
      float tg = -uEye.z / d.z; vec3 P = uEye + tg * d; float s = P.x, off = P.y;
      if (uR > 0.0) { float ry = P.y - uSg * uR; s = atan(P.x, -uSg * ry) * uR; float rr = length(vec2(P.x, ry)); off = uSg > 0.0 ? uR - rr : rr - uR; }
      float h = max(0.5 * tg * uDelta0, 1e-4) / max(-d.z, 0.003);
      for (int k = 0; k < 4; k++) { if (k >= uNP) break; vec4 pt = uPat[k]; float sw = s + uPd[k], a = max(sw - h, pt.x), b = min(sw + h, pt.y); if (b > a) g += (F(b, pt) - F(a, pt)) / (2.0 * h) * texelFetch(uB, ivec3(ip, k), 0).rgb; }
      if (uTex > 0.0 && off > -0.5 * uLw - uVw && off < 1.5 * uLw + uVw) g *= max(0.25, 1.0 + uTex * grain(s + uTexDist, off, h));
    }
  }
  o = vec4(min(vec3(65504.0), max(vec3(0.0), ob.rgb + (1.0 - ob.a) * g)), 1.0);
}`;
  const FS_BRIGHT = `#version 300 es
precision highp float; uniform sampler2D uT; uniform float uK; uniform vec2 uSize; out vec4 o;
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * 2, sz = textureSize(uT, 0); vec3 s = vec3(0.0);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) { vec3 x = max(texelFetch(uT, min(base + ivec2(i,j), sz-1), 0).rgb * uK - 1.0, 0.0); s += 64.0 * x / (64.0 + x); }
  o = vec4(s * 0.25, 1.0);
}`;
  const FS_REDUCE = `#version 300 es
precision highp float; uniform sampler2D uT; out vec4 o;
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * 2, sz = textureSize(uT, 0); vec3 s = vec3(0.0);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) s += texelFetch(uT, min(base + ivec2(i,j), sz-1), 0).rgb;
  o = vec4(s * 0.25, 1.0);
}`;
  const FS_BLUR = `#version 300 es
precision highp float; uniform sampler2D uT; uniform vec2 uSize, uDir, uSourceSize; uniform float uScale, uSigma; uniform int uRad; out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize; vec3 s = vec3(0.0); float norm = 0.0;
  for (int i = -uRad; i <= uRad; i++) { float wt = exp(-0.5 * pow(float(i) / uSigma, 2.0)); s += texture(uT, uv + float(i) * uDir / uSourceSize).rgb * wt; norm += wt; }
  o = vec4(s / norm * uScale, 1.0);
}`;
  const FS_FINAL = `#version 300 es
precision highp float; uniform sampler2D uHdr, uGlare; uniform vec2 uSize; uniform float uK, uFlip, uGl, uVeil, uTanH, uTanV; uniform int uNS; uniform vec4 uSources[32]; uniform vec3 uSrcRGB[32]; uniform float uSrcSize[32]; out vec4 o;
vec3 aces(vec3 x) { x = max(x, 0.0); return min((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 1.0); }
vec3 srgb(vec3 c) { return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 uv = gl_FragCoord.xy / uSize; uv.y = 1.0 - uv.y; if (uFlip > 0.5) uv.x = 1.0 - uv.x;
  vec3 dir = normalize(vec3(1.0, -(2.0 * uv.x - 1.0) * uTanH, (1.0 - 2.0 * uv.y) * uTanV));
  vec3 veil = vec3(0.0);
  if (uVeil > 0.0) for (int i = 0; i < 32; i++) { if (i >= uNS) break; float theta = max(max(1.0, degrees(acos(clamp(dot(dir, uSources[i].xyz), -1.0, 1.0)))), degrees(uSrcSize[i]));   /* VEILSTREAK: an extended source (a stretch of wet streak) has no core: the veil is flat inside its size (0 = a point, as before) */ veil += 10.0 * uSources[i].w / (theta * theta) * uSrcRGB[i]; }
  vec3 lin = (texture(uHdr, uv).rgb + uVeil * veil) * uK + (uGl > 0.0 ? texture(uGlare, uv).rgb : vec3(0.0));
  o = vec4(srgb(aces(lin)), 1.0);
}`;

  // Glare model final pass (hdr-spike port, 11-27; registry glareModel). Its own program, so FS_FINAL above stays byte for byte what it was
  // and a frame without a model is unchanged. Per source, in the same loop shape: the veil (Stiles–Holladay or CIE 146 general; drawn as
  // light or as haze cap·v/(1+v), or not at all), a Moffat scatter TAIL (energy-normalised, faded out inside one sim pixel so the rendered
  // lamp pixels stay the core), and a fixed-size starburst read from the spoke table (running sums: an arc of at least one canvas pixel is
  // averaged, so thin spokes do not alias). Uniforms: 5 vec4 + 3 floats more than FS_FINAL; 1 sampler more (3 in all).
  // SHARP REFLECTORS (option sharpReflectors): the same final passes plus the canvas-resolution disc layer (three's rows run bottom-up). Compiled on first use.
  const withSharp = (s) => { const a = 'uniform sampler2D uHdr,', b = 'texture(uHdr, uv).rgb'; if (s.split(a).length !== 2 || s.split(b).length !== 2) throw new Error('sharpReflectors: the final pass text changed'); return s.replace(a, 'uniform sampler2D uSharp; ' + a).replace(b, 'max(' + b + ' + texture(uSharp, vec2(uv.x, 1.0 - uv.y)).rgb, 0.3 * ' + b + ')'); };   // the floor: on a wet road the paint can be darker than the lamp mirrored beside it, and at canvas resolution that difference can be more than the picture holds (black dots, 12-25)
  const FS_FINAL_GM = `#version 300 es
precision highp float; uniform sampler2D uHdr, uGlare, uSpk; uniform vec2 uSize; uniform float uK, uFlip, uGl, uTanH, uTanV, uPxSim, uPxCv; uniform int uNS; uniform vec4 uSources[32]; uniform vec3 uSrcRGB[32]; uniform vec3 uSrcShape[32];   /* x = VEILSTREAK size, (y, z) = GLAREELL half-axes across, up (rad) */
uniform vec4 uGm0, uGm1, uGm2, uGm3, uGm4; uniform float uHdrOut, uPeak, uKnee; out vec4 o;
// uGm0: veil mode (0 off, 1 physical, 2 perceptual), veil strength x SDR boost, perceptual cap, angle floor (deg)
// uGm1: law (0 S-H, 1 CIE 146), age factor, pigment p, tail on    uGm2: alpha (rad), beta, tail scale (gain x SDR boost), starburst on
// uGm3: spoke length (deg), spoke gain, taper, rotation (rad)     uGm4: bins, table total, -, -
vec3 aces(vec3 x) { x = max(x, 0.0); return min((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 1.0); }
vec3 srgb(vec3 c) { return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
// HDR output (hdrOut): the spike's "ACES + HDR shoulder": ACES below the knee, then a slope-matched roll toward the peak. Linear display values (1 = paper white).
float aces1(float x) { x = max(x, 0.0); return (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14); }
float hcurve(float x) {
  float sdr = min(aces1(x), 1.0); if (x <= uKnee) return sdr;
  float y0 = min(aces1(uKnee), 1.0), room = uPeak - y0; if (room <= 0.0) return sdr;
  float s0 = max((aces1(uKnee + 1e-3) - aces1(uKnee - 1e-3)) / 2e-3, 1e-3);
  return y0 + room * (1.0 - exp(-(x - uKnee) * s0 / room));
}
const float GLX[8] = float[8](-0.9602898565, -0.7966664774, -0.5255324099, -0.1834346425, 0.1834346425, 0.5255324099, 0.7966664774, 0.9602898565);   /* GLAREELL: Gauss-Legendre nodes, weights */
const float GLW[8] = float[8](0.1012285363, 0.2223810345, 0.3137066459, 0.3626837834, 0.3626837834, 0.3137066459, 0.2223810345, 0.1012285363);
vec2 spk(int i) { return texelFetch(uSpk, ivec2(i, 0), 0).rg; }
float spkCum(float x) { float nb = uGm4.x, w = floor(x / nb), xr = x - w * nb; int i = min(int(floor(xr)), int(nb) - 1); float fr = xr - float(i); float c0 = i > 0 ? spk(i - 1).r : 0.0; return w * uGm4.y + c0 + (spk(i).r - c0) * fr; }
void main() {
  vec2 uv = gl_FragCoord.xy / uSize; uv.y = 1.0 - uv.y; if (uFlip > 0.5) uv.x = 1.0 - uv.x;
  vec3 dir = normalize(vec3(1.0, -(2.0 * uv.x - 1.0) * uTanH, (1.0 - 2.0 * uv.y) * uTanV));
  vec3 veil = vec3(0.0), sct = vec3(0.0);
  for (int i = 0; i < 32; i++) {
    if (i >= uNS) break;
    vec2 ell = uSrcShape[i].yz;
    if (ell.x + ell.y > 0.0) {   /* GLAREELL (option wetGlareEllipse): a wet-road reflection with an upright ellipse (half-axes ell, rad) in the frame the spikes use */
      vec3 s = uSources[i].xyz, rgb = uSrcRGB[i]; float E = uSources[i].w, th0 = acos(clamp(dot(dir, s), -1.0, 1.0));
      vec3 e1 = normalize(cross(s, vec3(0.0, 0.0, 1.0))), e2 = cross(e1, s); float ph = atan(dot(dir, e2), dot(dir, e1)), cp = cos(ph), sp = sin(ph), x = th0 * cp, y = th0 * sp;
      vec2 el = max(ell, vec2(1e-6)); float hh = el.x * el.x, vv = el.y * el.y;
      /* veil: distances shrink inside the ellipse (flat there, as an extended source), unchanged far out */
      if (uGm0.x > 0.5) { float F2 = radians(max(uGm0.w, 1e-3)); F2 *= F2; float t = max(uGm0.w, degrees(sqrt(x * x * F2 / (F2 + hh) + y * y * F2 / (F2 + vv)))); float psi = uGm1.x > 0.5 ? 10.0 / (t * t * t) + (5.0 / (t * t) + 0.1 * uGm1.z / t) * uGm1.y + 2.5e-3 * uGm1.z : 10.0 / (t * t); veil += psi * E * rgb; }
      /* tail: the point law summed along an upright segment (half-length el.y, weight 3/(4H) (1 - (t/H)^2)), the across axis widened by el.x and renormalised.
         Exact integral via s = sqrt(C) tan(p): the integrand becomes w x cos^(2b-2)(p), smooth for any b, 8-point Gauss-Legendre. Same total light as the point.
         No centre cut-out (the ellipse's glow is not in the frame). */
      if (uGm1.w > 0.5) {
        float a2 = uGm2.x * uGm2.x, b = uGm2.y, A = a2 + hh, C = a2 * (1.0 + x * x / A), sC = sqrt(C), H = el.y;
        float p0 = atan((y - H) / sC), p1 = atan((y + H) / sC), hm = 0.5 * (p1 - p0), mid = 0.5 * (p1 + p0), acc = 0.0;
        for (int k = 0; k < 8; k++) { float pk = mid + hm * GLX[k], tk = (y - sC * tan(pk)) / H; acc += GLW[k] * max(0.0, 1.0 - tk * tk) * pow(cos(pk), 2.0 * b - 2.0); }
        sct += E * (b - 1.0) / (3.14159265 * sqrt(A * a2)) * pow(a2 / C, b) * sC * acc * hm * 0.75 / H * uGm2.z * rgb;
      }
      /* spikes: start at the ellipse's edge; blurred sideways by the ellipse's width across each spike as seen from here, so they melt into a glow near it and stay crisp far out */
      if (uGm2.w > 0.5) {
        float r = el.x * el.y / sqrt(vv * cp * cp + hh * sp * sp), rP = el.x * el.y / sqrt(vv * sp * sp + hh * cp * cp), tsD = degrees(max(0.0, th0 - r));
        if (tsD < uGm3.x) {
          float phi = ph + uGm3.w, nb = uGm4.x, f = fract(phi / 6.2831853) * nb;
          float arcH = min(0.5 * max(1.0, (uPxCv * 2.0 + 2.0 * rP) / max(th0, 1e-6) / 6.2831853 * nb), 4.0 * nb);
          float amp = (spkCum(f + arcH) - spkCum(f - arcH)) / (2.0 * arcH), lenF = spk(int(f) % int(nb)).g;
          float t = clamp(tsD / max(uGm3.x * lenF, 1e-4), 0.0, 1.0);
          sct += uGm3.y * E * amp * pow(1.0 - t, uGm3.z) * rgb;
        }
      }
      continue;
    }
    vec3 s = uSources[i].xyz, rgb = uSrcRGB[i]; float E = uSources[i].w, th = max(acos(clamp(dot(dir, s), -1.0, 1.0)), uSrcShape[i].x), thD = degrees(th);   // VEILSTREAK: inside an extended source's size the veil and tail are flat (0 = a point, as before)
    if (uGm0.x > 0.5) { float t = max(uGm0.w, thD); float psi = uGm1.x > 0.5 ? 10.0 / (t * t * t) + (5.0 / (t * t) + 0.1 * uGm1.z / t) * uGm1.y + 2.5e-3 * uGm1.z : 10.0 / (t * t); veil += psi * E * rgb; }
    if (uGm1.w > 0.5) { float a2 = uGm2.x * uGm2.x, b = uGm2.y; sct += E * (b - 1.0) / 3.14159265 * pow(a2, b - 1.0) * pow(a2 + th * th, -b) * smoothstep(0.5 * uPxSim, 1.5 * uPxSim, th) * uGm2.z * rgb; }
    if (uGm2.w > 0.5 && thD < uGm3.x && thD > 1e-5 && uSrcShape[i].x <= 0.0) {   // VEILSTREAK: no spikes from a stretch of wet streak
      vec3 e1 = normalize(cross(s, vec3(0.0, 0.0, 1.0))), e2 = cross(e1, s);
      float phi = atan(dot(dir, e2), dot(dir, e1)) + uGm3.w, nb = uGm4.x, f = fract(phi / 6.2831853) * nb;
      float arcH = 0.5 * max(1.0, uPxCv * 2.0 / max(th, 1e-6) / 6.2831853 * nb);
      float amp = (spkCum(f + arcH) - spkCum(f - arcH)) / (2.0 * arcH), lenF = spk(int(f) % int(nb)).g;
      float t = clamp(thD / max(uGm3.x * lenF, 1e-4), 0.0, 1.0);
      sct += uGm3.y * E * amp * pow(1.0 - t, uGm3.z) * rgb;
    }
  }
  vec3 lin = (texture(uHdr, uv).rgb + sct) * uK + (uGl > 0.0 ? texture(uGlare, uv).rgb : vec3(0.0));
  if (uGm0.x > 1.5) { vec3 v = uK * uGm0.y * veil; lin += uGm0.z * v / (1.0 + v); } else if (uGm0.x > 0.5) lin += uK * uGm0.y * veil;
  o = uHdrOut > 0.5 ? vec4(hcurve(lin.r), hcurve(lin.g), hcurve(lin.b), 1.0) : vec4(srgb(aces(lin)), 1.0);
}`;

  // HDR hand-off encoder (hdrOut): reads the linear display frame (RGBA16F, canvas size) and writes 8 bits the WebGPU presenter decodes.
  // 1 low: sRGB(min(d, 1)), today's SDR precision; 2 high: sqrt(max(d - 1, 0) / (peak - 1)); 3 RGBM: sqrt(d / (M·peak)), M in alpha (readback only:
  // an opaque canvas has no alpha, and an alpha canvas does not copy bytes exactly, measured on Chromium).
  const FS_HDR_ENC = `#version 300 es
precision highp float; uniform sampler2D uD; uniform float uMode, uPeak; out vec4 o;
vec3 srgb(vec3 c) { return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 d = max(texelFetch(uD, ivec2(gl_FragCoord.xy), 0).rgb, 0.0);
  if (uMode < 1.5) o = vec4(srgb(min(d, 1.0)), 1.0);
  else if (uMode < 2.5) o = vec4(sqrt(clamp((d - 1.0) / max(uPeak - 1.0, 1e-3), 0.0, 1.0)), 1.0);
  else { float m = ceil(clamp(max(max(d.r, d.g), d.b) / uPeak, 1.0 / 255.0, 1.0) * 255.0) / 255.0; o = vec4(sqrt(clamp(d / (m * uPeak), 0.0, 1.0)), m); }
}`;
  // The WebGPU presenter: a canvas over the WebGL one, rgba16float with toneMapping 'extended' (values above 1 show above paper white).
  // Decodes the hand-off (copy: low + high textures; readback: RGBM, rows bottom-up) and writes extended sRGB. Resolves to { fail } without WebGPU.
  const WGSL_HDR = `struct U { mode: f32, peak: f32, h: f32, pad: f32 };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var lo: texture_2d<f32>;
@group(0) @binding(2) var hi: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return vec4f(p * 2.0 - 1.0, 0.0, 1.0); }
fn dec(c: f32) -> f32 { return select(pow((c + 0.055) / 1.055, 2.4), c / 12.92, c <= 0.04045); }
fn enc(c: f32) -> f32 { return select(1.055 * pow(c, 1.0 / 2.4) - 0.055, 12.92 * c, c <= 0.0031308); }
@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  var q = vec2i(p.xy); var d: vec3f;
  if (u.mode < 0.5) { let a = textureLoad(lo, q, 0).rgb; let b = textureLoad(hi, q, 0).rgb; d = vec3f(dec(a.r), dec(a.g), dec(a.b)) + b * b * (u.peak - 1.0); }
  else { q.y = i32(u.h) - 1 - q.y; let t = textureLoad(lo, q, 0); d = t.rgb * t.rgb * t.a * u.peak; }
  return vec4f(enc(d.r), enc(d.g), enc(d.b), 1.0);
}`;
  async function makeHDR() {
    const nav = root.navigator;
    if (!nav || !nav.gpu) return { fail: 'no WebGPU in this browser' };
    let dev; try { const ad = await nav.gpu.requestAdapter(); if (!ad) return { fail: 'no WebGPU adapter' }; dev = await ad.requestDevice(); } catch (e) { console.warn('drive HDR: no WebGPU device', e); return { fail: 'WebGPU: ' + (e.message || e) }; }
    dev.addEventListener('uncapturederror', (e) => console.error('drive HDR WebGPU: ' + e.error.message));
    const c = document.createElement('canvas'); c.className = 'drive-hdr'; c.setAttribute('aria-hidden', 'true'); c.hidden = true;
    const ctx = c.getContext('webgpu'), FMT = 'rgba16float', TU = root.GPUTextureUsage;
    const conf = (mode) => ctx.configure({ device: dev, format: FMT, alphaMode: 'opaque', toneMapping: { mode }, usage: TU.RENDER_ATTACHMENT | TU.COPY_SRC });   // COPY_SRC: P.capture (tests)
    try { conf('extended'); } catch (e) { console.warn('drive HDR: extended canvas refused', e); return { fail: 'extended canvas refused: ' + (e.message || e) }; }
    const mod = dev.createShaderModule({ code: WGSL_HDR });
    const pipe = dev.createRenderPipeline({ layout: 'auto', vertex: { module: mod, entryPoint: 'vs' }, fragment: { module: mod, entryPoint: 'fs', targets: [{ format: FMT }] }, primitive: { topology: 'triangle-list' } });
    const ubuf = dev.createBuffer({ size: 16, usage: root.GPUBufferUsage.UNIFORM | root.GPUBufferUsage.COPY_DST });
    let w = 0, h = 0, lo = null, hi = null, bg = null, last = null;
    const tex = () => dev.createTexture({ size: [w, h], format: 'rgba8unorm', usage: TU.COPY_DST | TU.COPY_SRC | TU.TEXTURE_BINDING | TU.RENDER_ATTACHMENT });
    const P = {
      canvas: c, dev,
      size(W, H) { if (W === w && H === h) return; w = W; h = H; c.width = W; c.height = H; if (lo) lo.destroy(); if (hi) hi.destroy(); lo = tex(); hi = tex();
        bg = dev.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: ubuf } }, { binding: 1, resource: lo.createView() }, { binding: 2, resource: hi.createView() }] }); },
      copy(slot, src) { dev.queue.copyExternalImageToTexture({ source: src }, { texture: slot ? hi : lo }, [w, h]); },
      upload(px) { dev.queue.writeTexture({ texture: lo }, px, { bytesPerRow: w * 4 }, [w, h]); },
      present(mode, peak) {
        last = [mode, peak]; dev.queue.writeBuffer(ubuf, 0, new Float32Array([mode, peak, h, 0]));
        const e = dev.createCommandEncoder(), pass = e.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
        pass.setPipeline(pipe); pass.setBindGroup(0, bg); pass.draw(3); pass.end();
        if (P.capture) {   // tests: the shown frame back as float16 bits (extended sRGB), rows top-down
          const bpr = Math.ceil(w * 8 / 256) * 256, buf = dev.createBuffer({ size: bpr * h, usage: root.GPUBufferUsage.COPY_DST | root.GPUBufferUsage.MAP_READ });
          e.copyTextureToBuffer({ texture: ctx.getCurrentTexture() }, { buffer: buf, bytesPerRow: bpr }, [w, h]); P.capture = false;
          dev.queue.submit([e.finish()]);   // before mapAsync: a buffer cannot be in a submit while it is being mapped
          P.captured = (async () => { await buf.mapAsync(root.GPUMapMode.READ); const src = new Uint16Array(buf.getMappedRange().slice(0)), out = new Uint16Array(w * h * 4); for (let y = 0; y < h; y++) out.set(src.subarray(y * bpr / 2, y * bpr / 2 + w * 4), y * w * 4); buf.unmap(); return { w, h, bits: out }; })();
          return;
        }
        dev.queue.submit([e.finish()]);
      },
      // iOS (spike, observed): the headroom drops to about 1.5x after the page is left; configuring standard then extended restores it
      rerequest() { try { conf('standard'); } catch (e) { console.warn('drive HDR: re-configure failed', e); return; } requestAnimationFrame(() => requestAnimationFrame(() => { try { conf('extended'); if (last && bg) P.present(last[0], last[1]); } catch (e) { console.warn('drive HDR: re-configure failed; the HDR canvas keeps its last state', e); } })); },
    };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !c.hidden) P.rerequest(); });
    root.addEventListener('pageshow', () => { if (!c.hidden) P.rerequest(); });
    return P;
  }

  function makeGL(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
    const prog = (fs) => {
      const p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('drive-anim shader: ' + gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('drive-anim link: ' + gl.getProgramInfoLog(p));
      const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
      return { p, u };
    };
    const P = { compose: prog(FS_COMPOSE), bright: prog(FS_BRIGHT), reduce: prog(FS_REDUCE), blur: prog(FS_BLUR), fin: prog(FS_FINAL) };
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const T = {};                                         // name → { t, f, w, h }
    const mk = (name, w, h, ifmt, filter) => {
      if (T[name]) { gl.deleteTexture(T[name].t); gl.deleteFramebuffer(T[name].f); }
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, ifmt, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Drive framebuffer unavailable');
      T[name] = { t, f, w, h }; return T[name];
    };
    const use = (prog_, uni) => { gl.useProgram(prog_.p); for (const k in uni) { const v = uni[k], l = prog_.u[k]; if (l === undefined || l === null) continue; if (Array.isArray(v)) { if (v.length === 2) gl.uniform2fv(l, v); else if (v.length === 3) gl.uniform3fv(l, v); else gl.uniform4fv(l, v); } else if (Number.isInteger(v) && k === 'uRad') gl.uniform1i(l, v); else gl.uniform1f(l, v); } };
    const bindTex = (unit, name, loc) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, T[name].t); gl.uniform1i(loc, unit); };
    const R = {
      gl, W: 0, H: 0, cw: 0, ch: 0,
      finSharp: (gm) => gm ? P.finGMS || (P.finGMS = prog(withSharp(FS_FINAL_GM))) : P.finS || (P.finS = prog(withSharp(FS_FINAL))),
      finFront: (gm, sharp, rain, cabin) => { const k = 'front' + [gm, sharp, rain, cabin].map(Number).join(''); if (P[k]) return P[k]; let s = gm ? FS_FINAL_GM : FS_FINAL; if (sharp) s = withSharp(s); if (rain) s = RF.Rain.withRain(s); if (cabin) s = RF.Cabin3D.withCabin(s); return P[k] = prog(s); },   // WINDSCREEN (option windscreen) and the 3D cabin (cabinStyle '3d')
      cabin: () => R.cabin3 || (R.cabin3 = RF.Cabin3D.renderer(gl)),
      finGM: () => P.finGM || (P.finGM = prog(FS_FINAL_GM)),
      hdrEnc: () => P.hdrEnc || (P.hdrEnc = prog(FS_HDR_ENC)),
      readDisp() { if (!T.disp) return null; const a = new Float32Array(4 * T.disp.w * T.disp.h); gl.bindFramebuffer(gl.FRAMEBUFFER, T.disp.f); gl.readPixels(0, 0, T.disp.w, T.disp.h, gl.RGBA, gl.FLOAT, a); return { w: T.disp.w, h: T.disp.h, a }; },   // tests: the linear display frame, rows bottom-up
      // HDR readback (hdrTransport readback): one pixel-pack buffer and a fence; a frame is fetched when its fence has signalled, never waited on
      pollHdr(sink) { const rb = R.rb; if (!rb || !rb.fence) return true; if (!gl.isSync(rb.fence)) { R.rb = null; return true; } /* made before the context was lost */ const st = gl.clientWaitSync(rb.fence, 0, 0); if (st !== gl.ALREADY_SIGNALED && st !== gl.CONDITION_SATISFIED) return false;
        gl.deleteSync(rb.fence); rb.fence = null; gl.bindBuffer(gl.PIXEL_PACK_BUFFER, rb.pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, rb.px); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); sink.upload(rb.px); sink.present(1, rb.peak); return true; },   // compiled on first use: a frame without a glare model never builds it
      // allocate for a sim size and a canvas size
      resize(W, H, cw, ch) {
        R.cw = cw; R.ch = ch; if (W === R.W && H === R.H) return false;
        R.W = W; R.H = H; const hw = Math.max(1, Math.ceil(W / 2)), hh = Math.max(1, Math.ceil(H / 2));
        mk('A', W, H, gl.RGBA16F, gl.NEAREST); R.BL = 0; mk('O', W, H, gl.RGBA32F, gl.NEAREST); mk('hdr', W, H, gl.RGBA16F, gl.LINEAR);
        mk('acc', hw, hh, gl.RGBA16F, gl.LINEAR);
        for (const factor of D.GLARE_BANDS) for (const n of ['s', 'p']) mk(n + factor, Math.max(1, Math.ceil(hw / factor)), Math.max(1, Math.ceil(hh / factor)), gl.RGBA16F, gl.LINEAR);
        gl.bindTexture(gl.TEXTURE_2D, T.O.t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.FLOAT, new Float32Array(4 * W * H));
        return true;
      },
      setGround(g) {
        const up = (name, rgb) => {
          const W = R.W, H = R.H, a = new Float32Array(4 * W * H); if (rgb) for (let i = 0, n = W * H; i < n; i++) { a[4 * i] = rgb[3 * i]; a[4 * i + 1] = rgb[3 * i + 1]; a[4 * i + 2] = rgb[3 * i + 2]; }
          gl.bindTexture(gl.TEXTURE_2D, T[name].t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.FLOAT, a);
        };
        up('A', g.A);
        const n = Math.max(1, g.layers ? g.layers.length : 0);          // the stripe layers: one array texture, a layer each
        if (R.BL < n) { if (T.Bt) gl.deleteTexture(T.Bt); T.Bt = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, T.Bt); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA16F, R.W, R.H, n); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v); R.BL = n; }
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, T.Bt);
        (g.layers || []).forEach((L, i) => { const W = R.W, H = R.H, a = new Float32Array(4 * W * H); for (let j = 0, m = W * H; j < m; j++) { a[4 * j] = L.B[3 * j]; a[4 * j + 1] = L.B[3 * j + 1]; a[4 * j + 2] = L.B[3 * j + 2]; } gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, W, H, 1, gl.RGBA, gl.FLOAT, a); });
      },
      // upload rows [y0, y1) of the object layer (rgba: Float32Array 4·W·H)
      setObjects(rgba, y0, y1) {
        if (y1 <= y0) return; gl.bindTexture(gl.TEXTURE_2D, T.O.t);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, R.W, y1 - y0, gl.RGBA, gl.FLOAT, rgba.subarray(y0 * R.W * 4, y1 * R.W * 4));
      },
      /* f: { cam: { tanH, hfov }, dist, A (arc|null), pat, k (exposure), glare (strength), flip } */
      draw(f) {
        const timing = f.profile, t0 = timing ? performance.now() : 0, pr = f.probe;   // GST: pr = the GPU stage probe on a probe frame (option gpuStages), else null
        const W = R.W, H = R.H, hw = T.acc.w, hh = T.acc.h, tanH = Math.tan(f.hfov * Math.PI / 360), tanV = tanH * H / W;
        if (pr) pr.start();
        if (f.groundGPU) f.groundGPU(T.A.f, T.O.f);
        gl.bindVertexArray(vao); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.colorMask(true, true, true, true);
        gl.disable(gl.BLEND);
        gl.bindFramebuffer(gl.FRAMEBUFFER, T.hdr.f); gl.viewport(0, 0, W, H);
        const pats = f.pats || [], U = P.compose.u;
        use(P.compose, { uSize: [W, H], uEye: f.eye || EYE, uTanH: tanH, uTanV: tanV, uDelta0: 2 * tanH / W, uR: f.A ? f.A.R : 0, uSg: f.A ? f.A.sg : 0, uTex: f.tex || 0, uTexDist: f.texDist || 0, uLw: f.lane || 3.5, uVw: f.vw || 1.6 });
        gl.uniform1i(U.uNP, pats.length); const pa = new Float32Array(16), pd = new Float32Array(4); pats.forEach((q, k) => { pa.set([q.pat.s0, q.pat.s1, q.pat.period, q.pat.on], 4 * k); pd[k] = q.dist; }); gl.uniform4fv(U['uPat[0]'], pa); gl.uniform1fv(U['uPd[0]'], pd);
        bindTex(0, 'A', P.compose.u.uA); bindTex(2, 'O', P.compose.u.uO); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, T.Bt); gl.uniform1i(P.compose.u.uB, 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (pr) pr.lap('compose');
        const tCompose = timing ? performance.now() : 0;
        const bloom = f.glare > 0 && (!f.gm || f.gm.bloom);   // glare model: bloom is its own switch (gmBloom)
        if (bloom) {
          const sigma = D.glareSigma(W, f.hfov), rad = Math.ceil(3 * sigma);
          gl.viewport(0, 0, hw, hh);
          gl.bindFramebuffer(gl.FRAMEBUFFER, T.s1.f); use(P.bright, { uK: f.kGlare > 0 ? f.kGlare : f.k, uSize: [hw, hh] }); bindTex(0, 'hdr', P.bright.u.uT); gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.bindFramebuffer(gl.FRAMEBUFFER, T.acc.f); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
          let prev = 's1';
          for (const factor of D.GLARE_BANDS) {
            const src = 's' + factor, tmp = 'p' + factor, a = T[src];
            if (factor !== 1) { gl.disable(gl.BLEND); gl.viewport(0, 0, a.w, a.h); gl.bindFramebuffer(gl.FRAMEBUFFER, a.f); use(P.reduce, {}); bindTex(0, prev, P.reduce.u.uT); gl.drawArrays(gl.TRIANGLES, 0, 3); }
            gl.disable(gl.BLEND); gl.viewport(0, 0, a.w, a.h); gl.bindFramebuffer(gl.FRAMEBUFFER, T[tmp].f);
            use(P.blur, { uSize: [a.w, a.h], uSourceSize: [a.w, a.h], uDir: [1, 0], uSigma: sigma, uRad: rad, uScale: 1 }); bindTex(0, src, P.blur.u.uT); gl.drawArrays(gl.TRIANGLES, 0, 3);
            gl.viewport(0, 0, hw, hh); gl.bindFramebuffer(gl.FRAMEBUFFER, T.acc.f); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
            use(P.blur, { uSize: [hw, hh], uSourceSize: [a.w, a.h], uDir: [0, 1], uSigma: sigma, uRad: rad, uScale: f.glare * D.GLARE_WEIGHT }); bindTex(0, tmp, P.blur.u.uT); gl.drawArrays(gl.TRIANGLES, 0, 3); prev = src;
          }
          gl.disable(gl.BLEND);
          if (pr) pr.lap('glare');
        }
        const tGlare = timing ? performance.now() : 0;
        const cabinTex = f.cabin ? R.cabin().draw(f.cabin, R.cw, R.ch, tanH, tanV, vao) : null;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, R.cw, R.ch);
        const gm = f.gm && f.glare > 0 ? f.gm : null, sharpTex = f.sharp ? f.sharp() : null, FP = f.rain || f.cabin ? R.finFront(!!gm, !!sharpTex, !!f.rain, !!f.cabin) : sharpTex ? R.finSharp(!!gm) : gm ? R.finGM() : P.fin;   // the glare level stays the master switch
        if (gm) {
          if (R.spkKey !== gm.spokeKey) { R.spkKey = gm.spokeKey; const tb = D.spokeTable(gm.gp); R.spkTotal = tb[2 * (D.GM_BINS - 1)]; if (!T.spk) { T.spk = { t: gl.createTexture() }; gl.bindTexture(gl.TEXTURE_2D, T.spk.t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG32F, D.GM_BINS, 1); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); } gl.bindTexture(gl.TEXTURE_2D, T.spk.t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, D.GM_BINS, 1, gl.RG, gl.FLOAT, tb); }
          const hdr = f.hdr || null;
          if (hdr) { if (!T.disp || T.disp.w !== R.cw || T.disp.h !== R.ch) { mk('disp', R.cw, R.ch, gl.RGBA16F, gl.NEAREST); mk('rgbm', R.cw, R.ch, gl.RGBA8, gl.NEAREST); } gl.bindFramebuffer(gl.FRAMEBUFFER, T.disp.f); }
          const g = gm.gp, boost = hdr ? 1 : g.gmSdrBoost, D2R_ = Math.PI / 180;
          use(FP, { uSize: [R.cw, R.ch], uK: f.k, uFlip: f.flip ? 1 : 0, uGl: bloom ? 1 : 0, uTanH: tanH, uTanV: tanV, uPxSim: 2 * tanH / (sharpTex ? R.cw : W) /* the glare leaves out one pixel for the lamp itself: a canvas pixel when small lamps are drawn sharp, or a dark ring shows */, uPxCv: 2 * tanH / R.cw,
            uGm0: [gm.veil, g.gmVeilStr * boost, g.gmVeilCap, g.gmVeilFloor], uGm1: [g.gmVeilLaw === 'cie146' ? 1 : 0, 1 + Math.pow(g.gmAge / 62.5, 4), g.gmPigment, gm.tail ? 1 : 0],
            uGm2: [g.gmTailAlpha * D2R_, g.gmTailBeta, boost * g.gmTailGain, gm.spike ? 1 : 0], uGm3: [g.gmSpikeLen, g.gmSpikeGain, g.gmSpikeTaper, g.gmSpikeRot * D2R_], uGm4: [D.GM_BINS, R.spkTotal, 0, 0], uHdrOut: hdr ? 1 : 0, uPeak: hdr ? hdr.peak : 1, uKnee: hdr ? hdr.knee : 1 });
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, T.spk.t); gl.uniform1i(FP.u.uSpk, 2);
        } else use(FP, { uSize: [R.cw, R.ch], uK: f.k, uFlip: f.flip ? 1 : 0, uGl: f.glare > 0 ? 1 : 0, uVeil: f.veil || 0, uTanH: tanH, uTanV: tanV });
        if (f.rain) { const q = RF.Rain.uniforms(f.rain, R.cw, R.ch); for (const k in q) gl.uniform4fv(FP.u[k], q[k]); }
        const sources = f.sources || [], sa = new Float32Array(128); const sc = new Float32Array(96); sources.slice(0, 32).forEach((q, i) => { sa.set(q.slice(0, 4), i * 4); sc.set([q[4] === undefined ? 1 : q[4], q[5] === undefined ? 1 : q[5], q[6] === undefined ? 1 : q[6]], i * 3); }); gl.uniform1i(FP.u.uNS, Math.min(32, sources.length)); gl.uniform4fv(FP.u['uSources[0]'], sa); gl.uniform3fv(FP.u['uSrcRGB[0]'], sc); if (FP.u['uSrcSize[0]']) { const sz = new Float32Array(32); sources.slice(0, 32).forEach((q, i) => { sz[i] = q[7] > 0 ? q[7] : 0; }); gl.uniform1fv(FP.u['uSrcSize[0]'], sz); } if (FP.u['uSrcShape[0]']) { const sh = new Float32Array(96); sources.slice(0, 32).forEach((q, i) => { sh[i * 3] = q[7] > 0 ? q[7] : 0; sh[i * 3 + 1] = q[8] > 0 ? q[8] : 0; sh[i * 3 + 2] = q[9] > 0 ? q[9] : 0; }); gl.uniform3fv(FP.u['uSrcShape[0]'], sh); }   /* GLAREELL: the perceptual shader packs size + ellipse */   // VEILSTREAK: q[7] = angular size (rad) of an extended source, 0 = a point   // BRIEF-U: per-source rgb (veil = E * rgb)
        bindTex(0, 'hdr', FP.u.uHdr); bindTex(1, 'acc', FP.u.uGlare); if (sharpTex) { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, sharpTex); gl.uniform1i(FP.u.uSharp, 3); } if (cabinTex) { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, cabinTex); gl.uniform1i(FP.u.uCabin, 4); } gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (gm && f.hdr) {   // hand the linear display frame to the WebGPU presenter (same task as the draw: the canvas buffer is only valid now)
          const hd = f.hdr, sink = hd.sink, E_ = R.hdrEnc(); sink.size(R.cw, R.ch);
          const encode = (mode, fb) => { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, R.cw, R.ch); use(E_, { uMode: mode, uPeak: hd.peak }); bindTex(0, 'disp', E_.u.uD); gl.drawArrays(gl.TRIANGLES, 0, 3); };
          if (hd.transport === 'readback') {
            R.pollHdr(sink);
            if (!R.rb || R.rb.w !== R.cw || R.rb.h !== R.ch) { if (R.rb) { if (R.rb.fence) gl.deleteSync(R.rb.fence); gl.deleteBuffer(R.rb.pbo); } const pbo = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, 4 * R.cw * R.ch, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); R.rb = { pbo, fence: null, w: R.cw, h: R.ch, px: new Uint8Array(4 * R.cw * R.ch), peak: hd.peak }; }
            if (!R.rb.fence) {   // a frame still in flight: this one is dropped, never waited on
              encode(3, T.rgbm.f); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, R.rb.pbo); gl.readPixels(0, 0, R.cw, R.ch, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
              R.rb.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); R.rb.peak = hd.peak; gl.flush();
              const poll = () => { if (!R.pollHdr(sink)) requestAnimationFrame(poll); }; requestAnimationFrame(poll);
            }
          } else { encode(1, null); sink.copy(0, gl.canvas); encode(2, null); sink.copy(1, gl.canvas); sink.present(0, hd.peak); }
        }
        if (pr) pr.lap('final');   // merge 11-29: after the HDR hand-off too, so the final stage includes its encode/readback
        if (timing) Object.assign(timing, { composeMs: tCompose - t0, glareMs: tGlare - tCompose, finalVeilMs: performance.now() - tGlare });
      },
      // the HDR sim image back on the CPU (tests): Float32Array 4·W·H, row 0 = top
      readHdr() { const a = new Float32Array(4 * R.W * R.H); gl.bindFramebuffer(gl.FRAMEBUFFER, T.hdr.f); gl.readPixels(0, 0, R.W, R.H, gl.RGBA, gl.FLOAT, a); return a; },
      readCanvas() { const a = new Uint8Array(4 * R.cw * R.ch); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, R.cw, R.ch, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; },
      sync() { gl.bindFramebuffer(gl.FRAMEBUFFER, null); const a = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, a); },     // waits for the GPU (benchmarks)
      // GST (option gpuStages): a stage probe for one frame. lap(name) waits for the GPU and books the wall time since the previous
      // lap to name. Safari has no GPU timer queries, so wall time to a forced finish is the measure. Probe frames run slower (no
      // overlap between stages); only every Nth frame is a probe.
      // The wait: gl.finish(), then a 1-pixel read of the framebuffer the stage just drew into, in that target's own read format.
      // A read of an untouched private target does NOT wait (drivers track writes per target): the first version did that and timed
      // only the CPU submit; tests/regress/GST-gpu-stages.js control 5 caught it. Read binding restored; a read the target refuses is skipped.
      stageProbe() {
        const bufs = {}, ms = {}, order = [];
        const sync = () => {
          gl.finish();
          const r = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), d = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, d);
          if (gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
            const fmt = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT), type = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE), k = fmt + ':' + type;
            const px = bufs[k] || (bufs[k] = type === gl.FLOAT ? new Float32Array(4) : type === gl.HALF_FLOAT || type === gl.UNSIGNED_SHORT ? new Uint16Array(4) : type === gl.UNSIGNED_INT || type === gl.INT ? new Uint32Array(4) : new Uint8Array(4));
            gl.readPixels(0, 0, 1, 1, fmt, type, px);
          }
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, r);
        };
        let t = 0, t0 = 0;
        return { ms, order,
          start() { sync(); t0 = t = performance.now(); },
          lap(name) { sync(); const n = performance.now(); if (!(name in ms)) { ms[name] = 0; order.push(name); } ms[name] += n - t; t = n; },
          total() { return t - t0; } };
      },
    };
    return R;
  }

  // ---------------------------------------------------------------- the view: state, canvas, loop
  // Scale is separate from samples per pixel. pinSS freezes both for reproducible comparisons.
  // Resolution selector: the sim width ceiling is the level picked in the drive controls (the same for every scene and mode).
  // Min fps replaces the frame-time target: frameTargetMs = 1000 / minFps, so the old stored frameTargetMs still means something.
  const SIM_CEILINGS = { tiny: 360, small: 480, low: 640, medium: 960, high: 1600, ultra: 2560, native: 3840 }, MIN_FPS = [20, 30, 45, 60];
  function simCeiling(o) { return (o && SIM_CEILINGS[o.simCeiling]) || SIM_CEILINGS.high; }
  function nearestMinFps(ms) { const fps = 1000 / ms; return MIN_FPS.reduce((a, b) => Math.abs(b - fps) < Math.abs(a - fps) ? b : a); }
  // stored settings: a stored minFps wins; else an old stored frameTargetMs (ms) becomes the nearest choice; else 30
  function fpsSettings(o) {
    const fps = o && MIN_FPS.includes(+o.minFps) ? +o.minFps : o && +o.frameTargetMs > 0 ? nearestMinFps(+o.frameTargetMs) : 30;
    return { minFps: fps, frameTargetMs: 1000 / fps };
  }
  // sim size for a canvas cssW css px wide at dpr: min(ceiling, backing width), floored at MIN_SIM, then the dynamic scale; even sizes
  // aspect = canvas width / height (16/9 = the wide view; the canvas shape option, js/drive-layout.js aspectOf). The ceiling is a pixel budget: the
  // area of a 16:9 frame ceiling px wide, so a square or 3:4 canvas costs no more pixels than the wide one at the same level.
  function simSize(ceiling, cssW, dpr, scale, aspect = 16 / 9) {
    const k = Math.sqrt(aspect * 9 / 16), capW = Math.round(ceiling * k), minW = Math.min(capW, Math.round(MIN_SIM * k));   // the floor scales with the budget too
    const baseW = Math.max(minW, Math.min(capW, Math.round(cssW * dpr))) & ~1, W = Math.max(160, Math.round(baseW * scale)) & ~1;
    return { baseW, W, H: Math.round(W / aspect) & ~1 };
  }
  // CANVAS SHAPE: a narrower canvas keeps the wide view's VERTICAL field of view and crops the sides (fov is the wide view's horizontal angle)
  function hfovFor(fov, aspect = 16 / 9) { return Math.abs(aspect - 16 / 9) < 1e-9 ? fov : 2 * Math.atan(Math.tan(fov * Math.PI / 360) * (9 / 16) * aspect) * 180 / Math.PI; }
  const RES_SCALES = [1, 0.85, 0.7, 0.55, 0.4, 0.3];
  const BOUNCE_MS = 30000, HOLD_MS = 30000, HOLD_MAX_MS = 240000;       // a step-down within BOUNCE_MS of a step-up doubles the wait before the next step-up (30 s, 60 s .. 240 s); BOUNCE_MS without a bounce resets it
  /* FRAME CAP (option fpsCap, 12-28, Anya: lock the frame rate to save battery and heat; fractions of the refresh rate, with 60 and 30 as the plain choices). The screen's own refresh sets the
     beat: a frame is drawn on every nth refresh, so each picture stays up equally long. '1/3' is every 3rd; '60' and '30' take the n that comes nearest without going more than an eighth or so
     over (30 on a 75 Hz screen is every 3rd: 25). The drive's clock runs on elapsed time, so the speed is right.
     With dynamic resolution on, the picture shrinks to hold the cap. A capped frame says nothing about how much time is left over, so going back up is a try: 5 s on the cap, and a try
     that fails doubles the wait (the bounce rule below). */
  const FPS_CAPS = ['1/2', '1/3', '1/4', '60', '30'], CAP_MIN_W = 340, SCREEN_HZ = [60, 75, 90, 100, 120, 144, 165, 240];
  const capOf = (o) => (o && FPS_CAPS.includes(String(o.fpsCap)) ? String(o.fpsCap) : '');
  // the refresh interval from the last gaps between animation frames: the average of the short ones, since a heavy frame only makes gaps longer; a rate near a usual one is taken as that. 0 = not known yet
  function refreshOf(gaps) { if (gaps.length < 8) return 0; const g = gaps.slice().sort((a, b) => a - b), low = g[Math.floor(g.length / 4)], near = g.filter((x) => x > 0.6 * low && x < 1.4 * low), r = near.reduce((a, b) => a + b, 0) / near.length, hz = SCREEN_HZ.find((q) => Math.abs(1000 / r / q - 1) < 0.05); return hz ? 1000 / hz : r; }
  function capGap(cap, refresh) { const f = /^1\/(\d)$/.exec(cap); if (f) return +f[1] * (refresh || 1000 / 60); const T = 1000 / +cap; return refresh > 0 ? Math.max(1, Math.ceil(0.86 * T / refresh)) * refresh : T; }   // ms from one drawn frame to the next
  const capLive = () => (V.info && V.three && !V.noProbe && !V.forceProbe && !(V.timeRun && V.timeRun.running) && !(V.fixedDt > 0) ? capOf(V.info.o) : '');   // never in a benchmark
  // true: too early for the next frame, leave the picture up
  function capWait(t) {
    const g = V.gaps || (V.gaps = []), d = t - (V.gapAt || 0); V.gapAt = t; if (d > 3 && d < 100) { g.push(d); if (g.length > 40) g.shift(); }
    const cap = capLive(); if (!cap) { V.cap = null; return false; }
    const c = V.cap || (V.cap = { drawn: 0, gap: 0 }), r = refreshOf(g); c.gap = capGap(cap, r);
    if (c.drawn && t - c.drawn < c.gap - (r || 8) / 2) { V.capSkips = (V.capSkips || 0) + 1; return true; } c.drawn = t; return false;
  }
  // what the menu says: the rate this screen really gives
  function capText(cap, refresh) { const n = Math.round(1000 / capGap(cap, refresh)); return cap[1] === '/' ? 'cap: ' + cap + ' of the screen' + (refresh ? ' (' + n + ' fps)' : '') : 'cap: ' + cap + ' fps' + (refresh && n !== +cap ? ' (' + n + ' here)' : ''); }
  const resolutionState = () => ({ scale: 1, index: 0, slow: 0, fast: 0, cooldown: 0, average: 0, clock: 0, upAt: -1e9, holdUntil: 0, hold: 0 });
  function resolutionStep(state, ms, opts) {
    const o = opts || {}, s = Object.assign(resolutionState(), state), target = Number.isFinite(+o.target) && +o.target > 0 ? +o.target : 33;
    if (!o.enabled || o.pinned) return resolutionState();
    if (!(ms > 0) || !Number.isFinite(ms)) return s;
    s.clock += ms; if (s.hold && s.upAt > -1e9 && s.clock - s.upAt >= BOUNCE_MS) { s.hold = 0; s.upAt = -1e9; }
    s.average = s.average ? 0.8 * s.average + 0.2 * ms : ms;
    if (s.cooldown > 0) { s.cooldown--; return s; }
    if (s.average > target * 1.15) { s.slow++; s.fast = 0; }
    else if (s.average < target * 0.7 || o.capped && s.average < target * 1.05 && !(o.work > target * 0.7)) { s.fast++; s.slow = 0; }
    else s.slow = s.fast = 0;
    if (o.capped && s.slow >= 6 && s.from && s.clock - s.from.at < 10000 && s.average > s.from.ms * 0.97) {   // the last step down bought nothing, so the picture is not what is slow: put it back and leave it for a minute
      s.index--; s.from = null; s.downAfter = s.clock + 60000; s.slow = s.fast = 0; s.cooldown = 20; s.average = 0;
    }
    else if (s.slow >= 6 && s.index < RES_SCALES.length - 1 && !(o.capped && (RES_SCALES[s.index + 1] < o.floor || s.clock < s.downAfter))) {
      if (o.capped) s.from = { ms: s.average, at: s.clock };
      if (s.clock - s.upAt < BOUNCE_MS) { s.hold = Math.min(HOLD_MAX_MS, s.hold ? s.hold * 2 : HOLD_MS); s.holdUntil = s.clock + s.hold; s.upAt = -1e9; }
      s.index++; s.slow = s.fast = 0; s.cooldown = 20; s.average = 0;
    }
    else if (s.fast >= (o.capped ? Math.max(60, 5000 / target) : 60) && s.index > 0 && s.clock >= s.holdUntil) { s.index--; s.from = null; s.upAt = s.clock; s.slow = s.fast = 0; s.cooldown = 20; s.average = 0; }
    s.scale = RES_SCALES[s.index]; return s;
  }
  // 3-P (option qualityGovernor): the feature-shed governor. Same shape as resolutionStep above: step a level down
  // when the EMA frame time runs hot, back up when it has headroom, with the same cooldown and bounce/hold. The shed
  // overlay itself is applied in prepare(), so skey/tkey/look/ground-key all see the shed values. Only per-frame-gpu
  // options are shed, so a step never triggers a scene or table rebuild. haloJitter is deliberately NOT shed (it is
  // a banding mitigation). Scope: frenchie/S3P-SCOPE.md.
  const SHED_LEVELS = [
    { samples: '1' },                                   // supersampling 2->1: up to 4x the object trace on the CPU/worker paths (no-op on the pure GPU path)
    { haloConePass: 'off' },
    { trafficShadows: '2', trafficShadowSoft: 'off' },
    { haloDepthBlur: 'off', scatterBlur: 'off' },
    { haloBlur: 'off', surfaceSheen: false, lampCone: 'off' },
    { shadowRes: '512x256' },
    { haloNearSub: 1 },                                 // frenchie 11-01 (minimax F4): shed LAST — the near-field sub-pass is where the halo's own error is largest (measured 6x), so it must be the final sacrifice, not the first
  ];
  const SHED_KEYS = [...new Set(SHED_LEVELS.flatMap((l) => Object.keys(l)))];
  const shedPatch = (level) => Object.assign({}, ...SHED_LEVELS.slice(0, Math.max(0, Math.min(level, SHED_LEVELS.length))));
  // 3-LOD (option distanceLod): level-of-detail by distance — a static profile that CAPS the existing distance
  // knobs (never adds a pass), min() with the user's own values so a lower user setting always wins. off = no patch,
  // byte-identical. Applied in prepare() like the shed overlay (keys are disjoint from SHED_KEYS), so skey/tkey/
  // look/ground-key all see the capped values. Scope: frenchie/S3LOD-SCOPE.md.
  const LOD_LEVELS = {
    // frenchie 11-01 (minimax F2 + F2b): haloRange is NOT capped — capping it truncates the oncoming halo's LOOK AND re-phases
    // the sample ladder (measured: 'high' removed 85-97% of a car's halo at 161-190 m; the shipped range knob itself swings
    // the halo 3-16x because the ladder is rebuilt from the range). Neither is haloBins capped any more: the GPU's bin edges
    // haloEdgesOf(n,R) depend on n, so changing the bin count re-phases the grid the same way. The halo's cost is LOD'd via
    // the CAR count instead (haloCars) — fewer lamps marched, no sample position moves.
    low:    { scatterRange: 100, trafficRange: 230, cullEps: 4,  cars: 4 },
    medium: { scatterRange: 80,  trafficRange: 160, cullEps: 16, cars: 2 },
    high:   { scatterRange: 50,  trafficRange: 160, cullEps: 64, cars: 1 },
  };
  const LOD_KEYS = ['scatterRange', 'trafficRange', 'scatterCullEps', 'haloCars'];
  const LOD_LABEL = { scatterRange: 'air-beam range', trafficRange: 'spawn/light range', scatterCullEps: 'cull eps', haloCars: 'halo cars' };   // B1+B8
  const lodPatch = (o) => {
    const L = LOD_LEVELS[o && o.distanceLod]; if (!L) return null;
    return { scatterRange: Math.min(+o.scatterRange || 120, L.scatterRange),
             trafficRange: Math.min(+o.trafficRange || 250, L.trafficRange), scatterCullEps: Math.min((+o.scatterCullEps || 0.001) * L.cullEps, 100),
             haloCars: Math.max(1, Math.min(Math.round(+o.haloCars) || 4, L.cars)) };
  };
  const shedState = () => ({ index: 0, slow: 0, fast: 0, cooldown: 0, average: 0, clock: 0, upAt: -1e9, holdUntil: 0, hold: 0 });
  function shedStep(state, ms, opts) {
    const o = opts || {}, s = Object.assign(shedState(), state), target = Number.isFinite(+o.target) && +o.target > 0 ? +o.target : 33;
    if (!o.enabled || o.pinned) return shedState();
    if (!(ms > 0) || !Number.isFinite(ms)) return s;
    s.clock += ms; if (s.hold && s.upAt > -1e9 && s.clock - s.upAt >= BOUNCE_MS) { s.hold = 0; s.upAt = -1e9; }
    s.average = s.average ? 0.8 * s.average + 0.2 * ms : ms;
    if (s.cooldown > 0) { s.cooldown--; return s; }
    if (s.average > target * 1.15) { s.slow++; s.fast = 0; }
    else if (s.average < target * 0.7 || o.capped && s.average < target * 1.05 && !(o.work > target * 0.7)) { s.fast++; s.slow = 0; }
    else s.slow = s.fast = 0;
    if (s.slow >= 6 && s.index < SHED_LEVELS.length) {
      if (s.clock - s.upAt < BOUNCE_MS) { s.hold = Math.min(HOLD_MAX_MS, s.hold ? s.hold * 2 : HOLD_MS); s.holdUntil = s.clock + s.hold; s.upAt = -1e9; }
      s.index++; s.slow = s.fast = 0; s.cooldown = 20; s.average = 0;
    }
    else if (s.fast >= (o.capped ? Math.max(60, 5000 / target) : 60) && s.index > 0 && s.clock >= s.holdUntil) { s.index--; s.upAt = s.clock; s.slow = s.fast = 0; s.cooldown = 20; s.average = 0; }
    return s;
  }
  function resolutionPrepare() {
    const o = info().o;
    if (!o.dynamicResolution || V.pinSS) V.resolution = resolutionState();
    const scale = o.dynamicResolution && !V.pinSS ? (V.resolution || resolutionState()).scale : 1;
    if (scale !== (V.renderScale || 1)) { prepare(layout()); if (Wk.list.length) workerCfg(); }
  }
  function shedPrepare() {   // 3-P (qualityGovernor): re-prepare when the shed level changed mid-play, so the overlay (applied in prepare) and every cache key follow; frame()/frameMT call this next to resolutionPrepare
    if (V.shedLevel !== V.shedApplied) { V.shedApplied = V.shedLevel; if (V.p) prepare(layout()); }
  }
  const profileOn = () => !!(V.info && V.info.o.debugTimings);
  function recordFrame(start, values, trace, cache, worker) {
    const now = performance.now(), o = info().o, elapsed = now - start;
    const live = S(V.ui).playing && V.last && !Wk.afterFrame, cadenceMs = live && V.completedAt ? now - V.completedAt : elapsed;
    V.completedAt = live ? now : 0;
    V.times.push(now); while (V.times.length > 2 && V.times[1] < now - 1000) V.times.shift();
    // FG: the last 120 drawn-frame intervals, for the FPS badge. UX3: a play/pause change restarts the window, a view paused after playing
    // records no frame times (V.pausedSeen, badge reads "paused"), and a gap above FRAME_GAP_CAP_MS (a stall or a hidden tab) is dropped.
    const playingNow = !!S(V.ui).playing, wasPlaying = V.playingPrev; V.playingPrev = playingNow;
    if (wasPlaying === true && !playingNow) V.pausedSeen = true;
    if (playingNow) V.pausedSeen = false;
    if (wasPlaying !== undefined && wasPlaying !== playingNow) { V.frameMs = []; V.lastDrawn = 0; }
    if (V.pausedSeen) V.frameMs = [];
    if (!V.pausedSeen && V.lastDrawn && now - V.lastDrawn <= FRAME_GAP_CAP_MS) { const ms = V.frameMs || (V.frameMs = []); ms.push(now - V.lastDrawn); if (ms.length > FRAME_MS_WINDOW) ms.shift(); }
    V.lastDrawn = now;
    const capGapMs = V.cap && live ? V.cap.gap : 0, was = V.resolution ? V.resolution.index : 0;
    V.resolution = resolutionStep(V.resolution, Math.max(elapsed, cadenceMs), { enabled: !!o.dynamicResolution, pinned: !!V.pinSS, target: capGapMs || o.frameTargetMs, capped: capGapMs > 0, work: V.jsMean, floor: V.p ? CAP_MIN_W / (V.p.w / (V.renderScale || 1)) : 0 });
    if (!o.dynamicResolution) V.sharpAuto = false; else if (V.resolution.index > was) V.sharpAuto = true;   // the first step down turns sharp reflectors and lane lines on; they stay on, so the shaders are built once
    V.shed = shedStep(V.shed, Math.max(elapsed, cadenceMs), { enabled: o.qualityGovernor === 'on', pinned: !!V.pinSS, target: Math.max(capGapMs, o.frameTargetMs || 0), capped: capGapMs > 0.7 * (o.frameTargetMs || 33), work: V.jsMean });   // 3-P: same clock as dynamic resolution
    if (elapsed > 0 && elapsed < 150) V.jsMean = V.jsMean > 0 ? V.jsMean + (elapsed - V.jsMean) / 30 : elapsed;   // the fps line's JS figure: our own time per frame, over about the last 30; a load or shader build (over 150 ms) is not a frame
    V.shedLevel = V.shed ? V.shed.index : 0;
    if (profileOn()) {
      const sample = { at: now, frameMs: Math.max(elapsed, cadenceMs), workMs: elapsed, cadenceMs, pacingMs: Math.max(0, cadenceMs - elapsed), workerOtherMs: Math.max(0, (values.workerCpuMs || 0) - (trace && trace.traceMs || 0)), mainMs: worker ? Math.max(0, elapsed - (values.workerRoundTripMs || 0)) + (values.dispatchMs || 0) : elapsed, worker: !!worker, ...values,
        objectMs: trace && trace.objectMs || 0, groundMs: trace && trace.groundMs || 0, wetMs: trace && trace.wetMs || 0, traceCpuMs: trace && trace.traceMs || 0,
        cacheHits: cache && cache.cacheHits || 0, cacheMisses: cache && cache.cacheMisses || 0, sampledRays: trace && trace.sampledRays || 0 };
      (V.profiles || (V.profiles = [])).push(sample); if (V.profiles.length > 600) V.profiles.shift();
    }
    if (RF.Minimap) RF.Minimap.frame(V, S(V.ui), o, now);
    if (o.eyeMeter || V.dimLab && !V.dimLab.hidden) dimMeter();
    if ((o.fpsCounter || o.debugTimings) && now - (V.perfLabelAt || 0) >= 500) { V.perfLabelAt = now; perfLabel(); }
  }
  const V = { ui: null, cv: null, info: null, gl: null, canvas: null, pop: null, g: null, gkey: '', src: null, skey: '', lut: null, rgba: null, band: [0, 0], frames: 0, raf: 0, last: 0, times: [], cpu: { obj: 0, up: 0, gl: 0, n: 0 }, kAuto: null, why: '', act: new Map(), shed: null, shedLevel: 0, shedBase: null, shedApplied: 0, lodBase: null };   // 3-P/3-LOD live overlay state; null = options off = no overlay   // 3-P: shedLevel/shedBase/shedApplied are the governor's live state; null/0 = option off = no overlay
  function S(ui) {
    const o = ui.dvOpts || {};
    const st = ui.dvAnim || (ui.dvAnim = { view: o.view || 'anim', playing: o.playing === true, popout: false, dist: 0, total: 0, t: 0 });
    // Old clients used a separate still/static view, sometimes with playing=true.
    // Migrate before any controls or render decisions; keep position and all other preferences.
    if (st.view === 'still' || st.view === 'static') { st.view = 'anim'; st.playing = false; }
    return st;
  }
  const supported = (o) => !!o.mountainPass || !!ANIM_SCENES[o.scene];
  const visible = () => {
    const ui = V.ui; if (!ui || !V.canvas || !V.info || typeof document === 'undefined') return false;
    if (document.visibilityState === 'hidden') return false;
    if (!V.canvas.isConnected || !V.canvas.getClientRects().length) return false;          // collapsed pane, display: none (the canvas itself, not its parent)
    return S(ui).popout || (ui.display === 'drive' && ui.store.scene.mode === 'D');
  };

  function size() {                                           // → { cssW, cssH, dpr, W, H } for the container the canvas lives in
    // UI step C: the canvas sits in the layout stage; while the shell is hidden (the Result pane not expanded) the stage has no box, so the host
    // (the pane's canvas-wrap or the large view's stage) sizes it, as before the layout
    let par = V.canvas.parentElement; if (!(par.clientWidth && par.clientHeight)) par = par.closest('.canvas-wrap, .dp-stage') || par;
    const bw = par.clientWidth, bh = par.clientHeight, dpr = Math.min(2, root.devicePixelRatio || 1);
    // the sim width ceiling is the owner's selected level, the same for every scene and mode (it used to be a per-scene cap: 640 tiles/wet, 960 forest/city, 1600 otherwise)
    const aspect = V.ui && RF.DriveLayout ? RF.DriveLayout.aspectOf(V.ui) : 16 / 9;   // the canvas shape (wide, 3:4, square)
    const cssW = Math.max(16, Math.min(bw, bh * aspect)), cssH = cssW / aspect;
    const scale = V.info && V.info.o.dynamicResolution && !V.pinSS ? (V.resolution || resolutionState()).scale : 1;
    const sim = simSize(simCeiling(V.info && V.info.o), cssW, dpr, scale, aspect);
    const Ly = V.ui && V.ui.driveLayout, pinTop = !!(Ly && Ly.tall && Ly.sheetMode === 'overlay');   // phone overlay: the sheet covers the bottom, so the picture sits at the top
    return { cssW, cssH, dpr, aspect, W: sim.W, H: sim.H, baseW: sim.baseW, scale, left: (bw - cssW) / 2, top: pinTop ? 0 : (bh - cssH) / 2 };
  }
  function ensureCanvas() {
    if (V.lost || V.glFailed) return false;
    if (V.canvas) return !!V.gl;
    const c = document.createElement('canvas'); c.className = 'drive-gl'; c.setAttribute('aria-label', 'Animated drive view')
    const cabin = document.createElement('canvas'); cabin.className = 'drive-cabin'; cabin.setAttribute('aria-hidden', 'true'); V.cabin = cabin;   // Anya-approved in-cabin overlay (cabinView, default OFF): dashboard + windshield frame over the render; c.setAttribute('role', 'img');
    c.addEventListener('webglcontextlost', contextLost);
    c.addEventListener('webglcontextrestored', contextRestored);
    if (!TL.cur) tlOpen('load');   // GL built outside a click (Drive on load): the load event times it
    try { V.gl = makeGL(c); } catch (e) { V.why = String(e.message || e); }
    if (!V.gl && recovery()) { const g = c.getContext('webgl2'); if (g && g.isContextLost()) { V.canvas = c; contextLost({ preventDefault() {} }); return false; } }   // the browser dropped the context while the first shaders were built: wait for it to come back, as in mid-drive (12-26; it used to give up for good)
    if (!V.gl) { say('WebGL2 with float render targets is unavailable; showing the CPU recovery picture.'); return false; }
    V.canvas = c; tlMark('GL context and shaders created'); return true;
  }
  const recovery = () => !RF.SolverHost || RF.SolverHost.recovery();
  function say(message) {
    V.why = message;
    if (V.protoState === 'showing') protoEnd();      // an error/fallback notice takes the same spot: the prototype note yields
    if (!V.cv) return;
    if (!V.notice) V.notice = E('div', { class: 'drive-notice', 'data-anim': 'notice', role: 'status' });
    V.notice.textContent = message; V.notice.hidden = !message;
    const host = V.popStage || V.cv.parentElement; if (V.notice.parentElement !== host) host.append(V.notice);
  }
  // Mountain pass prototype note: a short pill that fades after 6 s. Its own element (not V.notice) so the per-frame say() calls cannot
  // resurrect it; V.protoState is 'showing' or 'done' (done = gone for the rest of the page session, so it never comes back).
  function protoNote(on) {
    if (!on) { if (V.protoState === 'showing') protoEnd(); return; }
    if (V.protoState || !V.cv) return;
    V.protoState = 'showing';
    if (!V.protoEl) V.protoEl = E('div', { class: 'drive-notice drive-proto', 'data-anim': 'proto-notice', role: 'status' });
    const el = V.protoEl; el.textContent = info().o.freeRoad ? 'Endless road · prototype' : 'Mountain pass · prototype'; el.classList.remove('fading'); el.hidden = false;
    const host = V.popStage || V.cv.parentElement; if (el.parentElement !== host) host.append(el);
    V.protoTimer = setTimeout(() => { el.classList.add('fading'); V.protoTimer = setTimeout(protoEnd, 450); }, 6000);
  }
  function protoEnd() {
    clearTimeout(V.protoTimer); V.protoTimer = 0; V.protoState = 'done';
    if (V.protoEl) { V.protoEl.hidden = true; V.protoEl.classList.remove('fading'); }
  }
  // Photosensitivity notice: shown at the first animated frame of a page load; dismissal is remembered in localStorage.
  const PS_KEY = 'flux/photosafeNotice', PS_TEXT = 'Flashing lights: the drive view can flash (glare, passing headlamps). Glare is off by default; your system\'s Reduce Motion setting caps it.';
  function photosafeNotice() {
    if (V.psShown || !V.cv) return;
    V.psShown = true;
    try { if (localStorage.getItem(PS_KEY) === 'dismissed') return; } catch (e) { /* no storage: show it */ }
    const box = document.createElement('div');
    // Own fixed bottom banner, not .drive-notice: that class sits under the toolbar and is covered by the layout check (UX2).
    box.setAttribute('data-anim', 'photosafe-notice'); box.setAttribute('role', 'status');
    box.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:5;padding:6px 8px;background:#17283e;color:#fff;font-size:12px;';
    const text = document.createElement('span'); text.textContent = PS_TEXT;
    const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Dismiss'; btn.setAttribute('data-anim', 'photosafe-dismiss');
    btn.addEventListener('click', () => { try { localStorage.setItem(PS_KEY, 'dismissed'); } catch (e) { /* ignore */ } box.remove(); });
    box.append(text, ' ', btn);
    (V.popStage || V.cv.parentElement).append(box);
  }
  function contextFallback(why) {
    clearTimeout(V.restoreTimer); V.restoreTimer = 0; V.glFailed = true; stop(); killWorkers();
    const st = S(V.ui); if (st.gameMode) toggleGame(V.ui); st.playing = false; st.view = 'anim';
    if (V.canvas) V.canvas.hidden = true;
    if (st.popout) closePop(V.ui);
    say(why + '; showing the CPU recovery picture. Reload the page to retry animation.'); V.ui.redrawSpec();
  }
  function contextLost(e) {
    if (!recovery()) return;
    e.preventDefault(); if (V.lost || V.glFailed) return;
    prepClear(); tableStripClear(); if (V.three) { V.three.dispose(); V.three = null; V.gkey = ''; V.gpuTries = 0; }       // the GPU renderer is rebuilt on restore (gpuRenderer)
    V.lost = true; V.resume = S(V.ui).playing; S(V.ui).playing = false; stop(); killWorkers();
    const game = S(V.ui).game; if (game && !game.done) { game.pauseAt = performance.now(); if (game.inputs) game.inputs.clear(); RF.DriveGame.press(game, false, performance.now()); }
    if (V.canvas) V.canvas.hidden = true;
    say('Drive graphics context lost; paused while waiting for restore.');
    V.restoreTimer = setTimeout(() => contextFallback('Drive graphics did not restore within 8 seconds'), V.restoreMs || 8000);
    if (V.bar) labels(V.ui);
  }
  function contextRestored() {
    if (!V.lost || V.glFailed) return;
    clearTimeout(V.restoreTimer); V.restoreTimer = 0;
    try {
      V.gl = makeGL(V.canvas); if (!V.gl) throw new Error('float render targets unavailable');
      V.lost = false; V.gkey = ''; V.rdRef = null; V.band = [0, 0];
      const g = S(V.ui).game;   // UX1-DP-test: a running minigame stays paused after a restore until the player resumes (same as the hidden-tab path)
      S(V.ui).playing = !!V.resume && !(g && !g.done); say(''); V.ui.redrawSpec();
      PREP.tries = 0;
    } catch (e) {
      const g = V.canvas && V.canvas.getContext('webgl2');
      if (g && g.isContextLost() && ++PREP.tries < 3) { V.lost = true; V.restoreTimer = setTimeout(() => contextFallback('Drive graphics did not restore within 8 seconds'), V.restoreMs || 8000); return; }   // lost again while rebuilding
      contextFallback('Drive graphics rebuild failed: ' + (e.message || e)); }
  }
  function contextReady() {
    if (V.lost || V.glFailed || !V.gl) return false;
    if (recovery() && V.gl.gl.isContextLost()) { contextLost({ preventDefault() {} }); return false; }
    return true;
  }
  const info = () => V.info;
  const kmhOf = () => { const v = +info().o.speed; return Number.isFinite(v) ? v : 50; };   // 0 is a real speed (stopped, traffic still moves): never '|| 50'
  const mphOn = () => !!info().o.imperialUnits || !!(RF.Touge && RF.Touge.plan && RF.Touge.plan.us);   // the endless road shows its own country's unit (12-26)
  const fmtSpeed = (kmh) => (mphOn() ? Math.round(kmh * 0.621371) + ' mph' : Math.round(kmh) + ' km/h');   // imperialUnits (opt-in, display-only): stored speeds stay km/h
  // everything the picture depends on except the scenery classes and the car's position
  // §road-surfaces (Anya item 4, §7): the road material for this frame. Endless tiles take the current tile's biome-block surface; scene roads take roadSurface; roadSurfaces OFF or stock = 'asphalt' (byte-identical).
  const SURF_MAT = { fresh: 'asphalt-fresh', old: 'asphalt-old', concrete: 'concrete-road', 'tar-snake': 'tar-snake' };   // 'tar-snake' = frenchie's landed enum value (le-chonk 11-05) };
  function roadMatOf(o) {
    if (!o.roadSurfaces) return 'asphalt';
    if (o.tiles && o.endlessRoad && V.src && V.src.tiles) { const t = endlessTile(V.src.tiles.seed, Math.floor((S(V.ui).dist || 0) / TILE_LEN), V.src.tiles.preset, V.src.tiles.custom, V.src.tiles.axes); return SURF_MAT[t.surface] || 'asphalt'; }
    return SURF_MAT[o.roadSurface] || 'asphalt';
  }
  function prepare(sz) {
    V.rest = null;   // RESTING: a new picture
    const I = info(), o = I.o, pool = trafficPoolOf(o), W = sz.W, H = sz.H, ownNow = ownBeams(o);
    // 3-P (qualityGovernor): shed overlay on the live options for this picture. Restore the remembered base first, so
    // nothing persists between prepares; only the shed keys are managed. With the option off (default) the level is 0
    // and V.shedBase stays unset — the path is a no-op, byte-identical to before.
    // frenchie 11-01 (minimax F5) + B1+B8 (Anya 11-04, nemo review 07:33): a knob edited while the level is active is the user's
    // new base — AND an override (the cap lifts for that knob until the level changes). Re-capture BEFORE the restore: after it,
    // o[k] === V.lodBase[k] always, so the test never fires (F5 was dead on the live tree; the !==applied guard keeps pre-restore safe).
    if (V.lodBase) { for (const k of LOD_KEYS) if (o[k] !== V.lodBase[k] && o[k] !== (V.lodApplied || {})[k]) { V.lodBase[k] = o[k]; (V.lodOver = V.lodOver || {})[k] = true; } Object.assign(o, V.lodBase); }
    const lod = lodPatch(o);
    if (lod) {
      if (!V.lodBase) V.lodBase = LOD_KEYS.reduce((a, k) => (a[k] = o[k], a), {});
      for (const k of Object.keys(V.lodOver || {})) if (k in lod) delete lod[k];   // B1+B8: overridden knobs keep the user's value
      Object.assign(o, lod); V.lodApplied = lod;
    }
    else { V.lodBase = null; V.lodOver = null; }
    if (V.shedBase) Object.assign(o, V.shedBase);
    if (o.qualityGovernor === 'on' && V.shedLevel > 0) { if (!V.shedBase) V.shedBase = SHED_KEYS.reduce((a, k) => (a[k] = o[k], a), {}); Object.assign(o, shedPatch(V.shedLevel)); }
    else V.shedBase = null;
    SUBTICK = o.trafficSubTick === 'on';
    const ownLowKey = o.ownLow && o.ownLow !== 'design' ? (ownNow.low ? 'R:' + ownNow.lowId : 'U:' + o.ownLow) : o.ownLow, ownHighKey = o.ownHigh && o.ownHigh !== 'generic' ? (ownNow.high ? 'R:' + ownNow.highId : 'U:' + o.ownHigh) : o.ownHigh;
    const key = JSON.stringify([I.groundKey, W, H, hfovFor(o.fov, sz.aspect), simCeiling(o), I.us && o.cline === 'broken', !!o.tiles, !!V.three, !!o.trafficBeams, lightRangeOf(o), lightCarsOf(o), !!o.surfaceSheen, !!o.lampPitch, !!o.afs, !!o.corneringLamps, I.lampRGB, !!V.high, ownLowKey, ownHighKey, lampTintOf(I, ownNow).rgb, pool && pool.key, o.wetBounce, o.wetBouncePlane, !!o.roadSurfaces, o.roadSurface || 'stock']);     // V.high: the switch changes the lamp table; own beams (BA2) change it too, so the cached ground and picture rows are rebuilt
    if (V.shuf) V.shuf.title = shuffleTip(o);   // the tooltip follows the renderer, every frame
    const skey = RF.Options.cacheKey('animScene', o, [I.rd.laneDrive, I.us, SUBTICK]), tkey = skey;   // the traffic tail lives in the animScene recipe (js/cache-keys.js) — one key, one source
    RF.Touge.usePlan(o.mountainPass && o.freeRoad && V.three ? { seed: o.seed, settings: o.freeRoadSettings, dist: S(V.ui).dist || 0, lane: I.rd.laneDrive, us: I.us, log: V.stateRoad && V.stateRoad.seed === (o.seed | 0) ? V.stateRoad.log : null } : null); V.stateRoad = null;   // the endless road, before anything asks the route
    if (RF.Era) RF.Era.look = o.signalLamps || 'fixed';
    if (V.skey !== tkey || !V.src) { if (V.akey !== skey) V.act.clear(); V.akey = skey; V.srcArgs = [o.scene, I.rd.laneDrive, I.us, { people: o.people, animals: o.animals, signs: o.signs, posts: o.posts, signalConesOn: !!o.signalConesOn, crossSignals: !!o.crossSignals, powerlines: o.powerlines, veg: o.veg, obstacle: o.obstacle, rpm: o.rpm }, { leafyFoliage: !!o.leafyFoliage, reflectiveClothing: o.reflectiveClothing, wild: !!o.wild, seed: o.seed, density: o.density, scenery: +o.meshTreeRate > 1 ? { roadside: { treeRate: +o.meshTreeRate } } : undefined, cline: o.cline, oncoming: o.oncoming, preceding: o.preceding, onKcd: o.onKcd, onMode: o.onMode, trafficDensity: o.trafficDensity, trafficRange: o.trafficRange, safeGap: o.safeGap, trafficLogic: !!o.trafficLogic, trafficMarkers: !!o.trafficMarkers, trafficLighting: o.trafficLighting, endlessRoad: !!o.endlessRoad, elevatedView: !!o.elevatedView, speed: o.speed, mountainPass: !!o.mountainPass, tiles: !!o.tiles, tileCache: !!o.tileCache, streetLamps: o.streetLamps, signalLamps: o.signalLamps, roadCountry: o.roadCountry, tex: o.tex, wet: D.wetnessOf(o) > 0, endlessAxes: o.endlessAxes || '', endlessPreset: o.endlessPreset || 'off', endlessPresetCustom: o.endlessPresetCustom || '', tileTerrain: !!o.tileTerrain, multilaneRoad: !!o.multilaneRoad, endlessTunnel: !!o.endlessTunnel, endlessCrossing: !!o.endlessCrossing, junctionGantries: !!o.junctionGantries, yawSmooth: !!o.yawSmooth, driftMode: !!o.driftMode, lampRule: o.lampRule }]; const old = V.src; V.src = source.apply(null, V.srcArgs); if (old && old.traffic.logic && o.trafficLogic && old.traffic.seed === V.src.traffic.seed && old.traffic.density === V.src.traffic.density && !!old.tiles === !!V.src.tiles && old._tileSig === V.src._tileSig) V.src.traffic.state = old.traffic.state; V.skey = tkey; if ((old && old.traffic.logic) || V.src.traffic.logic) Wk.busy = null; }
    if (V.stateTraffic) { V.src.traffic.state = V.stateTraffic; V.src.traffic.frame = null; V.stateTraffic = null; }   // a loaded state's own cars, on the fresh source
    const fkey = JSON.stringify([o.scene, o.seed, o.trafficDensity, !!o.trafficLogic]);
    if (V.fkey !== fkey) { V.flash = flashState(); V.fkey = fkey; }
    V.renderScale = sz.scale || 1;
    const own = ownNow, tint = lampTintOf(I, own), baseLow = own.low || I.lut(), pickedLut = V.high && own.high ? combineCached(baseLow, own.high) : D.withHigh(baseLow, !!V.high);
    const lowTint = RF.Beams.lampFor(own.low ? own.lowColour : null, I.lampRGB, RF.CCT && RF.CCT.cctToRGB).rgb, inherit = V.three && lowTint.some((v) => Math.abs(v - 1) > 1e-6) ? lowTint : null;   // 12-24: cars without a library beam take our low beam's colour (GPU renderer)
    D.Models.carSet(o.gpuRenderer && o.detailedModels ? o.carModels : 'classic');
    V.p = { carModels: o.carModels, carLamps: o.carLamps, glareReuse: o.glareReuse, trafficTint: inherit, w: W, h: H, tableK: Math.min(1, simCeiling(o) * V.renderScale / 640), hfov: hfovFor(o.fov, sz.aspect), eye: D.eyeFor(), lampCone: D.lampConeOn(o) ? 'on' : 'off', lampConeGain: o.lampConeGain, lampConeRes: o.lampConeRes, apsfGlow: o.apsfGlow, lampKind: o.streetLamps, lampClass: o.lampClass, lampRoad: o.lampRoad, lamps: I.rd.mdl.lamps, lut: pickedLut, lowLut: baseLow, conv: I.conv, lampRGB: tint.rgb, A: I.A,lane: I.rd.laneDrive, trafficBeams: !!o.trafficBeams, trafficPool: pool, lightRange: lightRangeOf(o), lightCars: lightCarsOf(o), surfaceSheen: !!o.surfaceSheen, afs: !!o.afs, corneringLamps: !!o.corneringLamps, yaw: o.afs && S(V.ui).lighting ? S(V.ui).lighting.yaw : 0, cornerLeft: o.corneringLamps && S(V.ui).lighting ? S(V.ui).lighting.left : 0, cornerRight: o.corneringLamps && S(V.ui).lighting ? S(V.ui).lighting.right : 0, lampPitch: !!o.lampPitch, pitch: o.lampPitch && S(V.ui).pitch ? S(V.ui).pitch.angle : 0, look: { ribbonCache: !!o.ribbonCache, wet: D.wetnessOf(o) > 0, wetness: D.wetnessOf(o), wetSheen: o.wetSheen, powerlineReflectance: o.powerlineReflectance, wetModel: o.wetModel, wetGain: o.wetGain, wetAlong: o.wetAlong, wetAcross: o.wetAcross, wetTail: o.wetTail, wetRoughDry: o.wetRoughDry, wetRipple: o.wetRipple, wetRippleSize: o.wetRippleSize, wetWobble: o.wetWobble, retroStreakCone: o.retroStreakCone, streakLampPattern: o.streakLampPattern === true, streakOcclusion: o.streakOcclusion === true, markingCondition: o.markingCondition, markingWet: o.markingWet, wetPatches: o.wetPatches === true, roadFilm: o.roadFilm, visibility: o.visibility, weather: o.weather, distantLights: o.distantLights, nightSky: o.nightSky, moonShadows: o.moonShadows, bounceLight: o.bounceLight, fogLight: o.fogLight, sharpReflectors: o.sharpReflectors, rainFall: o.rainFall, windscreen: o.windscreen, roadWear: o.roadWear, carBeamLimit: o.carBeamLimit, streakLimit: o.streakLimit, signSheeting: o.signSheeting, signAge: o.mountainPass && o.freeRoad && V.three && RF.Touge.plan ? RF.RoadPlan.signAge(RF.Touge.plan, S(V.ui).dist || 0) : 1, drySoft: o.drySoft, signalLight: !!o.signalLight, scatter: o.scatter, trafficHalo: o.trafficHalo, haloCars: o.haloCars, haloRange: o.haloRange, haloBins: o.haloBins, haloDiv: o.haloDiv, crestOcclusion: o.crestOcclusion, haloJitter: o.haloJitter, haloJitterAmount: o.haloJitterAmount, haloLampWin: o.haloLampWin, haloConeEqui: o.haloConeEqui || 'off', haloBlur: o.haloBlur, haloDepthBlur: o.haloDepthBlur, haloAutoRange: o.haloAutoRange, haloNearSub: o.haloNearSub, haloFarStagger: o.haloFarStagger, haloFarFrom: o.haloFarFrom, haloTaa: o.haloTaa, haloTaaJitter: o.haloTaaJitter, haloFarFine: o.haloFarFine, haloCrossingRefine: o.haloCrossingRefine, haloRefineNeighbour: o.haloRefineNeighbour, haloMoment: momentOf(o), haloWidthStep: o.haloWidthStep, haloConePass: o.haloConePass, haloConeAngle: o.haloConeAngle, trafficShadows: o.trafficShadows, shadowRes: o.shadowRes, trafficShadowRoad: o.trafficShadowRoad, trafficShadowObjects: o.trafficShadowObjects, trafficShadowSoft: o.trafficShadowSoft, scatterCull: o.scatterCull, scatterCullEps: o.scatterCullEps, scatterRange: o.scatterRange, haloGain: o.haloGain, scatterMode: o.scatterMode, scatterRes: o.scatterRes, scatterBlur: o.scatterBlur, scatterTableSteps: o.scatterTableSteps, scatterCache: o.scatterCache, scatterCycle: o.scatterCycle, scatterBinCounts: o.scatterBinCounts, scatterQuality: o.scatterQuality, scatterCycleFade: o.scatterCycleFade, scatterNearFade: o.scatterNearFade, scatterNearFadeRange: o.scatterNearFadeRange, scatterNearBias: o.scatterNearBias, scatterGain: o.scatterGain, grain: o.tex !== false, RL: o.RL / 1000, ambient: o.ambient, trafficSubTick: o.trafficSubTick === 'on', qualityGovernor: o.qualityGovernor === 'on', distanceLod: o.distanceLod || 'off', dryStreaks: o.dryStreaks === true, heatShimmer: o.heatShimmer || 'off', signalConesOn: !!o.signalConesOn, wetBounce: o.wetBounce === true, wetBouncePlane: o.wetBouncePlane === true, roadSurfaces: o.roadSurfaces === true, roadSurface: o.roadSurface || 'stock', groundGrass: o.groundGrass === true, roadMat: roadMatOf(o)   /* §road-surfaces (le-chonk): derived road band material key */ }, src: V.src, us:I.us, leafyFoliage: !!o.leafyFoliage, detailedModels: !!o.detailedModels, treeNear: o.treeNear, treeDist: o.treeDist, treeVerge: o.treeVerge, cardBlend: o.cardBlend, treeStyle: o.treeStyle, treeWedges: !!o.treeWedges, treeSeeThrough: !!o.treeSeeThrough, treeTranslucency: !!o.treeTranslucency, meshTrees: !!o.meshTrees, meshFar: o.meshFar, meshHoles: o.meshHoles, meshDetail: o.meshDetail, meshDetailNear: o.meshDetailNear, meshUnder: !!o.meshUnder, lampShadows: o.lampShadows, meshRail: !!o.meshRail, meshLamps: !!o.meshLamps, meshSigns: !!o.meshSigns, meshDelineators: !!o.meshDelineators, meshActors: !!o.meshActors, meshPowerlines: !!o.meshPowerlines, terrainDetail: !!o.terrainDetail, undergrowth: !!o.undergrowth, undergrowthSpread: !!o.undergrowthSpread, underCards: +o.underCards || 0, shadeOnce: !!o.shadeOnce, deerBehaviour: D.Models.deerEnabled(o), touge: !!((o.mountainPass || o.elevatedView) && V.three), mountainPass: !!o.mountainPass };   // elevatedView: every scene through the 3D touge route (flat = height 0), legacy 2D path as fallback
    if (V.gkey !== key || V.rdRef !== I.rd) {
      V.g = V.three || V.src.cross || o.tiles || sheenOn(o) || o.trafficBeams || o.surfaceSheen || o.lampPitch || o.afs || o.corneringLamps ? { A: new Float32Array(3 * W * H), layers: [], ms: 0 } : ground(V.p); V.gkey = key; V.rdRef = I.rd; V.gl.resize(W, H, Math.round(sz.cssW * sz.dpr), Math.round(sz.cssH * sz.dpr)); V.gl.setGround(V.g); if (!TL.cur) tlOpen('rebuild'); tlMark(V.three ? 'ground (GPU path, drawn per frame)' : 'ground built (CPU)', V.three ? null : { groundMs: V.g.ms });
      V.rgba = new Float32Array(4 * W * H); V.band = [0, H];                    // the object texture may hold an older picture: the next frame rewrites all of it
    }
    V.gl.resize(W, H, Math.round(sz.cssW * sz.dpr), Math.round(sz.cssH * sz.dpr));
  }
  function frameSources(dist, t) {
    let p = V.p; if (p.src.tiles) p = Object.assign({}, p, { A: p.src.tiles.mountain ? RF.Touge.route(dist,p.lane,!!p.touge,!!(p.touge&&p.terrainDetail)) : tileA(p, dist) });
    else if (p.touge) p = Object.assign({}, p, { A: RF.Touge.elevate(Object.assign({}, p.A), dist, p.lane, false) });   // elevatedView, flat scene
    if(p.touge){const world=RF.Touge.world(p,dist,t);return RF.Touge.glareSources(world.objects,dist,world.A,glareOpts(info().o,world));}
    // occluders: the whole frame (world + traffic), as the rendered frame sees it, so a car or building between lamp and eye hides the lamp
    const tauOf = tauFor(V.act, t), occW = p.src.tiles ? tileWorld(V.p, dist, t, tauOf) : null, occ = occW ? occW.objects : placedObjects(p, dist, t, tauOf);
    V.framePlaced = occ;      // scene details: the hazard list reads this (pointer only)
    return D.glareSources(trafficObjects(p.src, trafficCars(p.src, dist, t), p.A, p), eyeOf(p), occ, glareOpts(info().o, occW));
  }
  // GLARE (Brief U): one path, every source. opts carry the street lamps (world.lights) and their class/kind; the lights' rgb is the lamp kind's tint. world = the frame's tile/pass world.
  function glareOpts(o, world) { return { lights: (world && world.lights) || [], streakLimit: o.streakLimit, lampClass: o.lampClass, lampKind: o.streetLamps, wetVeil: !!o.wetVeil, wetness: D.wetnessOf(o), wetSheen: !!o.wetSheen, A: world && world.A, wetBouncePlane: o.wetBouncePlane === true, drySoft: o.drySoft, roadFilm: o.roadFilm, dryStreaks: o.dryStreaks === true, roadSurfaces: o.roadSurfaces === true, roadSurface: o.roadSurface, wetModel: o.wetModel, wetGain: o.wetGain, wetAlong: o.wetAlong, wetAcross: o.wetAcross, wetTail: o.wetTail, wetRoughDry: o.wetRoughDry, wetVeilStreak: o.wetVeilStreak === true, streakOcclusion: o.streakOcclusion === true, wetGlareFlat: o.wetGlareFlat === true, wetGlareEllipse: o.wetGlareEllipse === true }; }   // VEILSTREAK: the streak settings reach the glare   // roadSurfaces/roadSurface: the veil mirrors take the same dry floor (dryStreakFloorOf) as the road they reflect off   // wetVeil (4-N): glareSources mirrors the lamps in the road when on; frenchie (dryStreaks): dry floor for the veil
  // HDR output (hdrOut): what draw() hands the frame to, or null. The presenter is made on first use (async: the first frames stay SDR).
  // Only with a glare model on and glare on; anything else hides the HDR canvas and shows the WebGL one as before.
  function hdrSink(o) {
    const Opt = RF.Options, gp = Opt.glareParamsOf(o);
    if (!gp.hdrOut || Opt.glareModelOf(o) === 'current' || !(D.glareStrength(D.capGlare(o.glare)) > 0) || !V.canvas) { hdrHide(); return null; }
    if (V.hdr === undefined) { V.hdr = null; makeHDR().then((p) => { V.hdr = p; if (V.ui) { labels(V.ui); V.ui.redrawSpec(); } }); return null; }
    if (!V.hdr || V.hdr.fail) return null;
    const c = V.hdr.canvas, cs = V.canvas.style;
    if (c.previousElementSibling !== V.canvas) V.canvas.after(c);
    for (const k of ['left', 'top', 'width', 'height']) if (c.style[k] !== cs[k]) c.style[k] = cs[k];
    if (c.hidden) { c.hidden = false; V.hdr.rerequest(); }
    if (cs.visibility !== 'hidden') cs.visibility = 'hidden';
    document.documentElement.classList.add('hdr-on');
    return { sink: V.hdr, transport: gp.hdrTransport, peak: gp.hdrPeak, knee: gp.hdrKnee };
  }
  function hdrHide() {
    if (!V.hdr || V.hdr.fail) return;   // nothing was ever shown (also: no DOM in the Node renderer tests)
    if (V.hdr && V.hdr.canvas && !V.hdr.canvas.hidden) V.hdr.canvas.hidden = true;
    if (V.canvas && V.canvas.style.visibility) V.canvas.style.visibility = '';
    if (document.documentElement.classList.contains('hdr-on')) document.documentElement.classList.remove('hdr-on');
  }
  // CDF reads a second table. With fog light or the headlamp bounce on, that would be a 17th texture (16 is the limit everywhere): the shader fails to link and the whole GPU view stops (12-27).
  const momentOf = (o) => (o.haloMoment === 'moment2' && o.mountainPass && (o.fogLight === 'on' || o.bounceLight === 'full') ? 'on' : o.haloMoment);
  const fogLevelNow = (o) => (o.fogLight === 'on' && V.three && V.three.fogLevel ? V.three.fogLevel() : 0);   // last frame's
  function exposure(sources) {
    const I = info(), o = I.o;
    if (o.expMode === 'auto' && V.kAuto) return V.kAuto;
    const k = Math.pow(2, o.ev) / D.L_REF;
    if (o.expMode !== 'adapt') return k;
    const src = sources || frameSources(S(V.ui).dist, S(V.ui).t), gm = D.glareModelGPU(o);
    const fogL = fogLevelNow(o);   // FOG LIGHT: the eye adapts to bright fog as it does to the glare veil; 0 when off
    // glare model on: the eye's veil at full strength whenever glare is on (the level does not scale the eye), under the model's formula
    if (gm) return 1 / (1 / k + (D.glareStrength(D.capGlare(o.glare)) > 0 ? D.veilModelAt([1, 0, 0], src, gm.gp) : 0) + fogL);
    return 1 / (1 / k + D.veilStrength(D.capGlare(o.glare)) * D.ageGlare(o) * D.veilAt([1, 0, 0], src) + fogL);
  }
  // EA: the adapt-mode gain eases toward exposure()'s target, once per drawn frame (drive.js adaptStep). It snaps when the options
  // (EV, glare, mode, ground) change, on a seek, a scrub that moves dist without moving t, and during a minigame (its visibility
  // rule reads the drawn pixels and must see the target). Other expMode values are not smoothed.
  function displayK(target, t, dist) {
    const I = info(), o = I.o;
    V.kGlare = 0;   // EYE: the glare's own gain, 0 = the scene's
    if (o.expMode !== 'adapt' || S(V.ui).game) { V.adapt = null; return target; }
    const eye = D.eyeOptOf(o), key = (eye ? 'eye' + Object.values(eye).join() + '|' : '') + (+o.driverAge > 0 ? 'age' + o.driverAge + '|' : '') + [I.groundKey, o.ev, o.glare, o.expMode].join('|') + (RF.Options.glareModelOf(o) === 'current' ? '' : '|' + RF.Options.glareModelOf(o)) + (fogLevelNow(o) > 0 ? '|fog' : ''), prev = V.adapt && V.adapt.key === key ? V.adapt : null;
    const moved = !!prev && dist !== prev.dist && t === prev.t;
    if (eye) {   // the full veil comes back out of exposure()'s target, whichever glare model made it
      const w0 = D.L_REF / Math.pow(2, o.ev), fog = fogLevelNow(o), e = D.eyeStep(moved || !prev ? null : prev.eye, w0, 1 / target - w0 - fog, fog, eye, prev ? t - prev.t : NaN);
      V.adapt = { key, t, dist, k: e.k, eye: { b: e.b, f: e.f, s: e.s, g: e.g } }; V.kGlare = e.kg; return e.k;
    }
    const gm = D.glareModelGPU(o), next = D.adaptStep(moved ? null : prev, target, prev ? t - prev.t : NaN, gm ? gm.taus : undefined);   // glare model: its own time constants
    V.adapt = { key, t, dist, k: next.k };
    return next.k;
  }
  // EYE: how much brighter the glare is drawn than the scene (1 = the same exposure). Folded into the glare's strengths, so the shaders do not change.
  const glareRatio = () => (V.kGlare > 0 && V.adapt && V.adapt.k > 0 ? V.kGlare / V.adapt.k : 1);
  function glareGm(o) {
    const gm = D.glareModelGPU(o, D.reducedMotion()), r = glareRatio(); if (!gm || r === 1) return gm;
    gm.gp = Object.assign({}, gm.gp, { gmVeilStr: gm.gp.gmVeilStr * r, gmTailGain: gm.gp.gmTailGain * r, gmSpikeGain: gm.gp.gmSpikeGain * r }); return gm;
  }
  function exposureLabel(k) {
    V.white = 1 / k; if (V.p) V.p.streakWhite = V.white;   // STREAKCUT: what counts as too faint to see
    const I = info(), o = I.o, b = V.ui.driveBar && V.ui.driveBar.querySelector('[data-dv="ev"]');
    if (o.expMode === 'adapt' && b) b.textContent = 'EV ' + (o.ev >= 0 ? '+' : '−') + Math.abs(o.ev).toFixed(1) + ' · white ' + V.white.toPrecision(3) + ' cd/m²';
    return k;
  }
  const ssRule = (w) => { const s = V.info && V.info.o.samples; return s === '1' ? 1 : s === '2' ? 2 : (w > 1100 ? 1 : (V.ss || 2)); };
  const ssNow = () => V.pinSS || ssRule(V.p.w);
  // samples per pixel for the objects: 2×2 where it is cheap; one while a big object is close (the cost is its area) and until things are calm again. ms = what the last frame's trace took
  function adaptSS(ms) {
    V.avg = V.avg === undefined ? ms : V.avg * 0.9 + ms * 0.1;       // a smoothed cost: one slow frame (a big object passing) must not drop the edges to hard 1-sample for a long while
    if (V.p.w <= 1100) { if ((V.ss || 2) === 2 && V.avg > 18) { V.ss = 1; V.calm = 0; } else if (V.ss === 1 && V.avg < 8) { if (++V.calm > 20) V.ss = 2; } else V.calm = 0; }
  }
  // cabinView overlay: dashboard + windshield frame + gauges drawn over the GL canvas; absent (zero render cost)
  // when off. Styles: 'modern' (two round binnacle gauges), 'miata' (NA tombstone binnacle), 'digital80s' (segment digits).
  // cabinLight adds a lit dome + a stray-light veil over the windshield AND dims the render exposure (see frame()).
  function cabinFrame(o, st, placed, sources, gOpts) {
    const C = RF.Cabin3D, tanH = Math.tan(V.p.hfov * Math.PI / 360), tanV = tanH * V.p.h / V.p.w, eye = eyeOf(V.p), touge = !!V.p.touge;
    for (let i = sources.length - 1; i >= 0; i--) { const f = C.clear(sources[i], tanH, tanV); if (f === 0) sources.splice(i, 1); else if (f < 1) { sources[i] = sources[i].slice(); sources[i][3] *= f; } }
    let axes = null, we = eye; if (touge) { const a = RF.Touge.attitude(st.dist, placed.A.touge, placed.A); axes = [a.forward, a.left, a.up]; we = [0, 1, 2].map((j) => eye[0] * a.forward[j] + eye[1] * a.left[j] + eye[2] * a.up[j]); }
    const objs = touge || V.src.tiles ? placed.objects : placed, L = C.lights(placed.lights, objs, axes, eye, (q) => D.lampEyeCd(q, we, gOpts), (ob) => { const pk = V.p.trafficPool && D.trafficPickOf(V.p, ob.traffic); return pk ? pk.tint : V.p.trafficTint; }), front = objs.filter((ob) => ob.headlamp);
    if (front.length) for (const q of touge ? RF.Touge.glareSources(front, st.dist, placed.A, Object.assign({}, gOpts, { lights: [], wetVeil: false })) : D.glareSources(front, eye, objs, Object.assign({}, gOpts, { lights: [], wetVeil: false }))) { q[3] = q[3] * 6 / (6 + q[3]); L.lamps.push(q); }   // 12-26: levels off at 6 lux, so a glaring lamp passing close brightens the cabin instead of flooding it
    L.lamps.sort((a, b) => b[3] - a[3]);
    const v = st.game ? st.game.v : st.camera && typeof st.camera.v === 'number' ? st.camera.v : kmhOf() / 3.6, mph = mphOn(), u = mph ? 2.236936 : 3.6, plan = touge ? RF.Touge.plan : null, lim = plan ? plan.tile(Math.max(0, Math.floor(st.dist / 200))).kmh : 0, curv = (s) => curvatureAt(V.src, s);
    return { steer: C.steerAngle(curv(st.dist)), lamps: L.lamps, behind: L.behind, ambient: +o.ambient || 0, dome: o.cabinLight ? 20 : 0, lit: Math.max(4, Math.min(1500, .15 * (+o.ambient || 0))),
      info: { speed: v * u, unit: mph ? 'mph' : 'km/h', limit: lim ? Math.round(mph ? lim * .621371 / 5 : lim / 5) * 5 : 0, power: Math.min(.95, .06 + v * v / 3600), high: !!V.high, flip: !!info().mirrored, map: RF.Minimap ? { curv, dist: st.dist, plan, lap: touge && !plan } : null } };
  }
  function drawCabin(V, on, style, light, kmh, yaw, fov, mirrors, oncoming) {   // yaw: driftCabin rotates the overlay to match the car's yaw (looking out the side window). fov: cabinFovFrame (ayrton, Anya 11-04). mirrors: rear-view mirror cars (ayrton 11-04, Anya). oncoming: lx at the eye from oncoming headlamps (miata photo dash glow)
    const cv = V.cabin; if (!cv) return;
    if (!on) { if (cv.parentNode) cv.parentNode.removeChild(cv); cv.width = 0; return; }
    const gl = V.canvas; if (!gl || !gl.parentNode) return;
    if (!cv.parentNode) gl.parentNode.appendChild(cv);
    const CM = RF.CabinMiata, photo = style === 'miata' && !!CM && CM.ready(() => { if (V.ui && !S(V.ui).playing && visible()) frame(); });   // cabinStyle 'miata' (Anya 11-08): the NA photo (js/cabin-miata.js); the vector tombstone below draws until it has loaded, or if it fails
    const box = photo ? cv : gl;   // the photo sizes the buffer to the overlay's own box (CSS stretches it over the whole wrap) and maps itself onto the GL canvas inside it; the vector styles keep the GL size
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height);
    const W2 = cv.width, H2 = cv.height, k = W2 / 1920;   // design at 1920 wide
    if (photo) {   // the NA photo: framed on the GL canvas by the view angle (always) and panned by driftCabin's yaw instead of rotated; night-lit by ambient + dome, live gauges (cabinGaugeLight), dark mirrors (cabinMirror glow), oncoming light on the dash top
      const o = info().o, r0 = cv.getBoundingClientRect(), r1 = gl.getBoundingClientRect(), f = W2 / (r0.width || 1);
      CM.draw(x, { W: W2, H: H2, gx: (r1.left - r0.left) * f, gy: (r1.top - r0.top) * f, gw: r1.width * f, gh: r1.height * f, hfov: V.p && V.p.hfov, yaw, zoom: +o.cabinZoom || 1, offset: [(+o.cabinOffsetX || 0) + (V.cabinDrag ? V.cabinDrag.dx : 0), (+o.cabinOffsetY || 0) + (V.cabinDrag ? V.cabinDrag.dy : 0)], ambient: +o.ambient || 0, dome: light, kmh, imperial: mphOn(), gaugeLight: o.cabinGaugeLight, mirrors, mirrorKcd: MIRROR_KCD, oncoming: oncoming || 0 });
      return;
    }
    if (yaw) { x.save(); x.translate(W2 / 2, H2 / 2); x.rotate(-yaw); x.translate(-W2 / 2, -H2 / 2); }   // the cockpit yaws with the car, the driver's eyes stay on the road
    if (light) {   // stray cabin light: veil over the windshield area (the render is also dimmed 18% in frame())
      const vg = x.createLinearGradient(0, 0, 0, H2 * 0.75);
      vg.addColorStop(0, 'rgba(255,244,214,0.10)'); vg.addColorStop(1, 'rgba(255,244,214,0.02)');
      x.fillStyle = vg; x.fillRect(0, 0, W2, H2 * 0.75);
      x.fillStyle = 'rgba(255,248,225,0.95)'; x.beginPath(); x.arc(W2 * 0.5, 30 * k, 14 * k, 0, 7); x.fill();   // dome light
    }
    x.fillStyle = 'rgba(8,10,14,0.96)';
    x.beginPath();   // dashboard band
    x.moveTo(0, H2); x.lineTo(0, H2 - 190 * k); x.quadraticCurveTo(W2 * 0.5, H2 - 260 * k, W2, H2 - 190 * k); x.lineTo(W2, H2); x.closePath(); x.fill();
    // cabinFovFrame (ayrton, Anya 11-04): the windshield frame narrows at wide FOV (more road visible) and widens at
    // narrow FOV (telephoto). Interpolated from the 60° design default; at fov 60 the fractions are exactly the originals.
    const fovF = fov && fov !== 60 ? Math.max(0.5, Math.min(1.5, 60 / fov)) : 1;   // 90° → 0.667 (narrower), 30° → 2 (wider), capped
    const pT = 0.16 / fovF, pM = 0.07 / fovF;   // pillar top/mid fractions (original 0.16/0.07 at fov 60)
    x.fillStyle = 'rgba(8,10,14,0.95)';   // A-pillars + roof bar
    x.beginPath(); x.moveTo(0, 0); x.lineTo(W2 * pT, 0); x.lineTo(W2 * pM, H2 * 0.62); x.lineTo(0, H2 * 0.5); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(W2, 0); x.lineTo(W2 * (1 - pT), 0); x.lineTo(W2 * (1 - pM), H2 * 0.62); x.lineTo(W2, H2 * 0.5); x.closePath(); x.fill();
    x.fillRect(0, 0, W2, 26 * k);
    // gauges — speed is functional (kmh); tach + fuel are plausible stand-ins derived from speed
    const cx = W2 * 0.5, gy = H2 - 150 * k, r = 105 * k, rpm = Math.min(1, kmh / 220) * 0.9 + 0.05;
    const face = (gx, gr, frac, label, val, col) => {
      x.fillStyle = style === 'digital80s' ? 'rgba(4,12,8,0.92)' : 'rgba(14,18,26,0.95)';
      x.beginPath(); x.arc(gx, gy, gr, 0, 7); x.fill();
      x.strokeStyle = 'rgba(140,160,190,0.35)'; x.lineWidth = 2 * k; x.beginPath(); x.arc(gx, gy, gr, 0, 7); x.stroke();
      if (style === 'digital80s') {   // 80s digital: segment-style digits
        x.fillStyle = col; x.font = `bold ${Math.round(gr * 0.5)}px monospace`; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(val, gx, gy - gr * 0.05); x.font = `${Math.round(gr * 0.16)}px monospace`; x.fillStyle = 'rgba(255,160,60,0.8)'; x.fillText(label, gx, gy + gr * 0.5);
      } else {   // analog needle
        x.strokeStyle = 'rgba(200,215,235,0.25)'; x.lineWidth = 2 * k;
        for (let i = 0; i <= 10; i++) { const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5; x.beginPath(); x.moveTo(gx + Math.cos(a) * gr * 0.82, gy + Math.sin(a) * gr * 0.82); x.lineTo(gx + Math.cos(a) * gr * 0.95, gy + Math.sin(a) * gr * 0.95); x.stroke(); }
        const a = Math.PI * 0.75 + frac * Math.PI * 1.5;
        x.strokeStyle = col; x.lineWidth = 3.5 * k; x.beginPath(); x.moveTo(gx, gy); x.lineTo(gx + Math.cos(a) * gr * 0.8, gy + Math.sin(a) * gr * 0.8); x.stroke();
        x.fillStyle = col; x.font = `${Math.round(gr * 0.2)}px monospace`; x.textAlign = 'center'; x.fillText(val, gx, gy + gr * 0.45);
      }
    };
    if (style === 'miata') {   // NA Miata: tombstone binnacle — rounded-top housing, two big gauges
      x.fillStyle = 'rgba(12,14,18,0.97)';
      x.beginPath(); x.moveTo(cx - 320 * k, H2); x.lineTo(cx - 320 * k, gy - 60 * k); x.quadraticCurveTo(cx, gy - 190 * k, cx + 320 * k, gy - 60 * k); x.lineTo(cx + 320 * k, H2); x.closePath(); x.fill();
      x.strokeStyle = 'rgba(120,140,170,0.25)'; x.lineWidth = 2 * k; x.stroke();
      face(cx - 150 * k, 110 * k, kmh / 260, mphOn() ? 'mph' : 'km/h', mphOn() ? Math.round(kmh * 0.621371) : Math.round(kmh), '#ffb050');
      face(cx + 150 * k, 110 * k, rpm, 'x1000rpm', (rpm * 8).toFixed(1), '#ffb050');
    } else if (style === 'digital80s' && info().o.cabinDigitalRedesign) {   // ayrton 11-04, Anya: true 300ZX-style 80s digital dash — flat panel, NO dial rings
      const dg = '#00ff66', dgD = 'rgba(0,255,102,0.15)';   // monochrome green LCD on black
      const pw = 700 * k, ph = 120 * k, px = cx - pw / 2, py = gy - 80 * k;
      x.fillStyle = 'rgba(2,8,4,0.95)'; x.fillRect(px, py, pw, ph);   // flat rectangular panel — no rings
      x.strokeStyle = 'rgba(0,255,102,0.3)'; x.lineWidth = 1.5 * k; x.strokeRect(px, py, pw, ph);
      // speed = large boxed LCD numerals, top-centre
      const sv = mphOn() ? Math.round(kmh * 0.621371) : Math.round(kmh);
      x.fillStyle = dg; x.font = `bold ${Math.round(48 * k)}px monospace`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(sv), cx, py + 38 * k);
      x.font = `${Math.round(14 * k)}px monospace`; x.fillStyle = dgD; x.fillText(mphOn() ? 'MPH' : 'KM/H', cx, py + 70 * k);
      // fuel = thin vertical bar, far left (drawCabin has no fuel signal; fixed near-full as a plausible stand-in, like the existing tach)
      const fbX = px + 18 * k, fbY = py + 15 * k, fbH = 70 * k, fbW = 8 * k, fuelF = 0.85;
      x.strokeStyle = dgD; x.lineWidth = 1 * k; x.strokeRect(fbX, fbY, fbW, fbH);
      x.fillStyle = dg; x.fillRect(fbX, fbY + fbH * (1 - fuelF), fbW, fbH * fuelF);
      x.font = `${Math.round(8 * k)}px monospace`; x.fillStyle = dgD; x.textAlign = 'center'; x.fillText('F', fbX + fbW / 2, fbY - 6 * k);
      // tach = horizontal bar graph across the bottom, lit segments (0-8 x1000 rpm)
      const tbY = py + ph - 22 * k, tbX = px + 40 * k, tbW = pw - 80 * k, tbH = 10 * k, segs = 8, lit = Math.round(rpm * segs);
      for (let i = 0; i < segs; i++) { x.fillStyle = i < lit ? (i >= segs - 2 ? '#ff3030' : dg) : dgD; x.fillRect(tbX + i * (tbW / segs) + 1 * k, tbY, (tbW / segs) - 2 * k, tbH); }
      x.font = `${Math.round(8 * k)}px monospace`; x.fillStyle = dgD; x.textAlign = 'left'; x.fillText('0', tbX, tbY + tbH + 10 * k); x.textAlign = 'right'; x.fillText('8', tbX + tbW, tbY + tbH + 10 * k);
      x.textAlign = 'center'; x.fillText('x1000 RPM', tbX + tbW / 2, tbY + tbH + 10 * k);
      // tiny warning glyphs
      x.font = `${Math.round(9 * k)}px monospace`; x.fillStyle = dgD; x.textAlign = 'right';
      x.fillText('FUEL', px + pw - 12 * k, py + 14 * k); x.fillText('BATT', px + pw - 12 * k, py + 26 * k);
    } else {
      x.fillStyle = 'rgba(16,20,28,0.9)'; x.fillRect(cx - 300 * k, gy - 85 * k, 600 * k, 60 * k);   // binnacle hump
      face(cx - 150 * k, r, kmh / 260, mphOn() ? 'mph' : 'km/h', mphOn() ? Math.round(kmh * 0.621371) : Math.round(kmh), style === 'digital80s' ? '#ff5a26' : '#9fd0ff');
      face(cx + 150 * k, r, rpm, 'rpm', (rpm * 8).toFixed(1), style === 'digital80s' ? '#ff5a26' : '#9fd0ff');
    }
    x.fillStyle = 'rgba(255,120,90,0.9)'; x.beginPath(); x.arc(cx - 260 * k, gy - 20 * k, 5 * k, 0, 7); x.fill();   // fuel tell-tale
    x.strokeStyle = 'rgba(120,140,170,0.25)'; x.lineWidth = 2 * k;
    x.beginPath(); x.moveTo(0, H2 - 190 * k); x.quadraticCurveTo(W2 * 0.5, H2 - 260 * k, W2, H2 - 190 * k); x.stroke();
    // ayrton 11-04 (Anya: rear mirrors): headlamp glow of following cars in the cabin A-pillars. Each mirror is a small
    // dark rectangle on the A-pillar; the glow is positioned by relative bearing (0 = directly behind, + = left, - = right).
    // A directly-behind car (bearing 0) appears in BOTH mirrors (as it does in reality); off-centre cars appear in the
    // mirror on their side only. The glow brightness scales with candela (distance-faded). No rects when mirrors is null/empty.
    if (mirrors && mirrors.length) {
      const mW = 48 * k, mH = 20 * k, mY = H2 * 0.18;   // mirror rect size and vertical position (upper A-pillar area)
      for (const side of [-1, 1]) {   // -1 = left mirror, +1 = right mirror
        const mX = side < 0 ? W2 * pM * 0.5 : W2 - W2 * pM * 0.5 - mW;   // tucked into the A-pillar
        x.fillStyle = 'rgba(4,6,10,0.9)'; x.fillRect(mX, mY, mW, mH);
        x.strokeStyle = 'rgba(80,90,110,0.4)'; x.lineWidth = 1 * k; x.strokeRect(mX, mY, mW, mH);
        for (const mc of mirrors) {
          if (side < 0 && mc.bearing < 0) continue;   // left mirror: bearing >= 0 (directly behind and to our left)
          if (side > 0 && mc.bearing > 0) continue;   // right mirror: bearing <= 0 (directly behind and to our right)
          const frac = Math.max(0, Math.min(1, 0.5 + mc.bearing / 60 * side * -0.5));   // bearing -60..+60 maps across the mirror
          const gx = mX + frac * mW, glow = Math.min(1, mc.candela / MIRROR_KCD);
          const gr = Math.max(2 * k, glow * 10 * k);
          const g = x.createRadialGradient(gx, mY + mH / 2, 0, gx, mY + mH / 2, gr);
          g.addColorStop(0, `rgba(255,240,200,${0.7 * glow})`); g.addColorStop(1, 'rgba(255,240,200,0)');
          x.fillStyle = g; x.beginPath(); x.arc(gx, mY + mH / 2, gr, 0, 7); x.fill();
        }
      }
    }
    if (yaw) x.restore();
  }
  // option suspension: the body's pose for this frame, read by the road, camera, lamps and glare (RF.Touge.attitude, elevate). After a jump, or on another road, it starts at rest there.
  function poseBody(st, o) {
    if (!suspOn(o)) { if (RF.Touge.body) RF.Touge.useBody(null); return; }
    const road = RF.Touge.bodyRoad(V.p.lane); let b = st.body;
    if (!b || b.dist !== st.dist || b.mode !== o.suspension || b.plan !== RF.Touge.plan) { b = st.body = RF.Suspension.settle(road, o.suspension, st.dist, st.camera ? st.camera.v : kmhOf() / 3.6); b.plan = RF.Touge.plan; }
    RF.Touge.useBody(RF.Suspension.pose(b, road));
  }
  // one frame at S.dist
  function frame(gated = false) {   // gated: may give up and return PREPARING while a shader is being built (see drawChanged)
    if (!contextReady()) return;
    airTick();
    tableStrip();
    if (V.highMode === 'auto') autoTick(V.ui, S(V.ui));
    const t0 = performance.now(); resolutionPrepare(); shedPrepare(); V.p.airHold = !!V.airHold;
    const ui = V.ui, st = S(ui), I = info(), o = I.o, W = V.p.w, pb = V.band, had = pb[1] > pb[0], profiling = profileOn(), trafficMs = V.cameraMs || 0;
    poseBody(st, o);
    V.p.yaw = o.afs && st.lighting ? st.lighting.yaw : 0;
    if (o.driftMode) {   // Anya-permitted prototype (default OFF): opposite-lock drift yaw on bends — render-level only, solver untouched (one frame of lag via last frame's placed world)
      const w0 = V.framePlaced, tl = w0 && w0.A && w0.A.tiles && w0.A.tiles.find((t2) => st.dist >= t2.s0 && st.dist < t2.s0 + 200);
      const lag = o.driftDynamics || o.driftAfs || o.driftCabin;   // all three drift options read one lagged angle, so the arc, the lamp and the cabin cannot disagree
      if (lag) {
        const raw = tl && tl.curvature ? -tl.curvature * Math.pow(kmhOf() / 130, 2) * 8 : 0;
        const dt = V.driftT === undefined ? 0 : Math.max(0, st.t - V.driftT);
        V.driftA = relaxDrift(V.driftA, raw, dt); V.driftT = st.t;
      } else V.driftA = undefined;
      // the lamp swivel: the shader rotates the beam by -yaw while the arc rotation is +A, so these signs are the compensation, not an amplification
      V.p.yaw += lag && V.driftA !== undefined ? V.driftA * (o.driftAfs ? 1 : 2.6 / 8) : (tl && tl.curvature ? -tl.curvature * Math.pow(kmhOf() / 130, 2) * 2.6 : 0);   // opposite lock scales with curvature and speed²
    }
    const _mc = o.cabinMirror && o.cabinView ? mirrorCars(V.src, st.dist, st.t) : null;
    V.p.cornerLeft = o.corneringLamps && st.lighting ? st.lighting.left : 0;
    V.p.cornerRight = o.corneringLamps && st.lighting ? st.lighting.right : 0;
    V.p.pitch = o.lampPitch && st.pitch && !suspOn(o) ? st.pitch.angle : 0;   // with the suspension on, the whole car pitches, lamps included
    V.cameraMs = 0; V.p.profile = profiling ? {} : null;
    if (had && !V.three) V.rgba.fill(0, pb[0] * W * 4, pb[1] * W * 4);                       // last frame's rows go back to zero, then this frame's are traced
    V.src.traffic.speed = kmhOf(); pruneAct(V.act, st.dist); activate(V.src, st.dist, st.t, V.act);
    if (o.driftMode && V.src.tiles) V.src.tiles.driftKmh = kmhOf();   // drift arc rotation reads the live speed
    if (V.src.tiles) V.src.tiles.driftA = V.driftA;   // driftDynamics (default OFF): the lagged angle for tileWorld; undefined leaves the raw angle in place
    const placed = (V.src.tiles ? tileWorld : placedObjects)(V.p, st.dist, st.t, tauFor(V.act, st.t));
    if (st.game) {
      const mask = V.p.hazardMask = new Uint8Array(W * V.p.h);
      V.p.hazardBodyMask = new Uint8Array(W * V.p.h); V.p.sampleTiles = new Uint8Array(Math.ceil(W / 16) * Math.ceil(V.p.h / 16));
      gameObjects(st.game, placed); V.gameMask = mask; V.gameBodyMask = V.p.hazardBodyMask;
    } else V.p.sampleTiles = V.p.hazardMask = V.p.hazardBodyMask = null;
    const tPlaced = performance.now(), ss = ssNow(), rows = V.three
      ? [0, V.p.h]
      : objects(V.p, st.dist, V.rgba, ss, null, null, placed, st.t);
    const traceProfile = V.p.profile && Object.assign({}, V.p.profile), t1 = performance.now();
    adaptSS(t1 - t0);
    if (!V.three) V.gl.setObjects(V.rgba, had ? Math.min(pb[0], rows[0]) : rows[0], had ? Math.max(pb[1], rows[1]) : rows[1]); V.band = rows;      // upload the rows either frame touched
    const t2 = performance.now();
    const gOpts = glareOpts(o, placed), sources = V.p.touge ? RF.Touge.glareSources(placed.objects,st.dist,placed.A,o.glareReuse === 'on' ? { ...gOpts, glareReuse: 'on' } : gOpts) : D.glareSources(V.src.tiles ? placed.objects : placed, eyeOf(V.p), undefined, gOpts);
    if (o.cabinLight && !(o.cabinView && o.cabinStyle === '3d')) sources.push([1, 0, 0.02, 0.2, 1, 0.95, 0.8]);   // cabinLight: interior stray light as a forward glare source — adapt/auto exposure dims through the existing veil path (measured ~17% at glare=rain); manual EV and glare=off unaffected, by design
    if (_mc) for (const mc of _mc) {   // ayrton 11-04 (Anya: rear mirrors): following-car headlamps reflected in the rear-view mirrors contribute to the glare veil. The direction is the MIRROR VIRTUAL-IMAGE bearing (~45° off forward), NOT the raw behind bearing — veilAt weights 10·q[3]/θ² from forward dir=[1,0,0], so a raw behind source (θ≈180°) would be silently inert. The mirror reflects the behind-light forward into the driver's eye at ~45° off axis. Intensity = eyeLux = candela / distance² × reflectance (~0.4 day).
      const reflectance = 0.4, eyeLux = mc.candela * 1000 / (mc.distance * mc.distance) * reflectance;   // candela is in kcd here; ×1000 for cd
      const sgn = mc.bearing >= 0 ? 1 : -1, ang = sgn * (45 + Math.abs(mc.bearing) * 0.5) * Math.PI / 180;   // virtual-image angle off forward: ~45° + |bearing|/2, sign = side (symmetric L/R — pencroff review)
      sources.push([Math.cos(ang), Math.sin(ang), 0.02, eyeLux, 1, 0.95, 0.8]);   // warm-white headlamp tint, same RGB as cabinLight
    }
    // cabinStyle 'miata' (Anya 11-08): oncoming headlamps light the dash top. Illuminance at the eye from the SAME glare path as the veil, run on the
    // headlamps alone (no street lamps, tail or marker lamps, cabinLight or mirror sources; a preceding car's headlamps face away and give 0)
    const _heads = o.cabinView && o.cabinStyle === 'miata' ? (V.src.tiles || V.p.touge ? placed.objects : placed).filter((ob) => ob.headlamp) : null, _hOpts = _heads && Object.assign({}, gOpts, { lights: [], wetVeil: false });
    const _cabE = _heads && _heads.length ? (V.p.touge ? RF.Touge.glareSources(_heads, st.dist, placed.A, _hOpts) : D.glareSources(_heads, eyeOf(V.p), V.src.tiles ? placed.objects : placed, _hOpts)).reduce((e, q) => e + q[3], 0) : 0;
    // THE 3D CABIN: lamps it hides leave the glare list before the eye adapts; what lights it is worked out here, in the car's axes
    const cabin3 = !!(o.cabinView && o.cabinStyle === '3d' && RF.Cabin3D && (st.popout || ui.display === 'drive')) ? cabinFrame(o, st, placed, sources, gOpts) : null;
    drawCabin(V, o.cabinView && !cabin3 && (st.popout || ui.display === 'drive'), o.cabinStyle || 'modern', !!o.cabinLight, (st.game ? st.game.v : st.camera && typeof st.camera.v === 'number' ? st.camera.v : kmhOf() / 3.6) * 3.6, o.driftCabin ? (V.driftA || 0) : 0, o.cabinFovFrame ? o.fov : 0, _mc, _cabE);   // after the sources: the miata dash glow reads this frame's oncoming light
    V.frameGlare = sources; V.framePlaced = placed;      // scene details reads these (pointers only)
    const sourceEnd = performance.now(), glProfile = profiling ? {} : null;
    const draw = { profile: glProfile, hfov: V.p.hfov, eye: eyeOf(V.p), pats: patArgs(V.g, st.dist), A: I.A, k: exposureLabel(displayK(exposure(sources), st.t, st.dist)), glare: D.glareStrength(D.capGlare(o.glare)), kGlare: V.kGlare, veil: D.veilStrength(D.capGlare(o.glare)) * D.ageGlare(o) * glareRatio(), sources, gm: glareGm(o), hdr: hdrSink(o), flip: I.mirrored, tex: o.tex && !o.tiles ? TEX_AMP * (o.wet ? 0.5 : 1) : 0, texDist: st.dist % TEX_WRAP, lane: V.p.lane };
    // CAR LINE-UP (carModels 'lineup'): the five bodies parked by the road every 400 m, backs and fronts by turns
    V.p.lineupAt = undefined; if (o.carModels === 'lineup' && V.p.touge && placed.A && placed.A.frame) { const A3 = placed.A, plan = RF.Touge.plan, list = V.p.lineupAt = []; for (let g = Math.floor((st.dist - 60) / 400); g <= Math.floor((st.dist + 150) / 400); g++) for (let i = 0; i < 5; i++) { const s = g * 400 + 100 + i * 9, rel = s - st.dist; if (rel < -20 || rel > 150) continue; const off = (plan ? plan.section(s, V.p.lane).right : -V.p.lane / 2) - 1.15, q = A3.at(rel, off), sf = A3.surface(rel, off), back = ((g % 2) + 2) % 2 === 0; let id = 0; while (RF.CarShapes.kindOf('show' + i + ':' + id) !== i) id++; list.push({ id: 'show' + i + ':' + id, x: q.p[0], y: q.p[1], z: A3.height(rel, off), yaw: Math.atan2(q.t[1], q.t[0]), face: back ? 1 : -1, grade: sf.grade, normal: sf.normal, stop: Math.floor(st.t / 2) % 2 === 1, blink: st.t % .8 < .4 }); } }
    draw.cabin = cabin3;
    // SHARP REFLECTORS: only when the canvas is finer than the picture, and not with the bloom (it reads the picture, which no longer holds the discs)
    V.p.canvas = V.three && (o.sharpReflectors === 'on' || V.sharpAuto) && V.gl.cw > V.p.w * ss && !(draw.glare > 0 && (!draw.gm || draw.gm.bloom)) ? [V.gl.cw, V.gl.ch] : null; if (V.p.canvas) draw.sharp = () => V.three.sharpTexture();
    { const v = st.game ? st.game.v : st.camera && typeof st.camera.v === 'number' ? st.camera.v : kmhOf() / 3.6, rain = V.three && RF.Rain ? RF.Rain.state(o, st.dist, st.t, v) : null; V.p.rain = rain; draw.rain = rain && rain.screen !== 'off' && rain.glass > 0 ? rain : null; }   // RAIN
    V.p.time = st.t; if (V.three) { const world = V.src.tiles ? placed : { A: (V.p.touge ? RF.Touge.elevate(Object.assign({}, V.p.A), st.dist, V.p.lane, false) : V.p.A), objects: placed, ...(V.src.cross ? fixedIntersection(V.src, st.dist) : {}) }; draw.groundGPU = (target, objTarget) => { V.three.render(V.p, world, st.dist, target, objTarget, ss); if (gated && (gated === 'drive' ? V.three.gate.held() : V.three.gate.skipped())) throw PREPARING; }; if (V.src.tiles || (o.wet && o.wetSheen)) draw.tex = 0; }   // elevatedView: flat scenes enter the GPU world through elevate() (height 0)
    const tlB = TL.cur ? tlBefore() : null;
    // GST (option gpuStages, GPU renderer only): every STAGE_EVERY-th frame is a probe frame; off, no probe exists and nothing here touches GL.
    if (V.forceProbe && V.three && V.three.setProbe) { draw.probe = V.gl.stageProbe(); V.three.setProbe(draw.probe); }   // GST2: every render of a timeFrame() run is a probe
    else if (!V.noProbe && !PREP.pending && o.gpuStages && o.debugTimings && V.three && V.three.setProbe) { V.stageN = (V.stageN || 0) + 1; const now = performance.now(), due = V.stageN % STAGE_EVERY === 0 && !(S(V.ui).playing && now - (V.stageAt || -1e9) < STAGE_GAP); if (due) V.stageAt = now; draw.probe = due ? V.gl.stageProbe() : null; V.three.setProbe(draw.probe); }
    gated = gated && bgOn() ? gated : false; if (gated) V.three.gate.begin();
    try { V.gl.draw(draw); } catch (e) { if (V.three && V.three.setProbe) V.three.setProbe(null); if (e === PREPARING) return PREPARING; if (!V.three) throw e; gpuFallback(e.message || e); prepare(layout()); frame(); return; } finally { if (gated && V.three) V.three.gate.end(); }
    if (draw.probe) { V.three.setProbe(null); const rec = { ms: draw.probe.ms, order: draw.probe.order, total: draw.probe.total() };
      if (V.forceProbe) V.lastProbe = rec; else { const live = !!S(V.ui).playing; if (V.stageLive !== live) { V.stageLive = live; V.stageRing = []; } (V.stageRing || (V.stageRing = [])).push(rec); while (V.stageRing.length > (live ? STAGE_KEEP_LIVE : STAGE_KEEP)) V.stageRing.shift(); } }
    if (!V.firstFrames) V.firstFrames = { any: null, gpu: null };   // v9 bench startup record: page time (ms since the page started loading) of the first drive frame and the first GPU-renderer frame, with the GPU programs built by then (drive-three.js SL_COMPILE)
    if (!V.firstFrames.any || (V.three && !V.firstFrames.gpu)) { const now = performance.now(), C = globalThis.SL_COMPILE, f = { at: Math.round(now), frameMs: Math.round((now - t0) * 10) / 10, programs: C ? C.programs : null, compileMs: C ? Math.round(C.ms) : null }; if (!V.firstFrames.any) V.firstFrames.any = Object.assign({ mode: V.three ? 'three' : 'cpu' }, f); if (V.three && !V.firstFrames.gpu) V.firstFrames.gpu = f; }
    if (tlB) tlAfter(tlB);
    tableStrip();   // after the draw: a version that completes on this frame clears the strip now, not on the next frame
    if (!contextReady()) return; if (st.game) V.gameRender = { placed, ss, draw };
    const t3 = performance.now(), c = V.cpu; c.obj += t1 - t0; c.up += t2 - t1; c.gl += t3 - t2; c.n++; V.frames++; (V.ring || (V.ring = [])).push(t1 - t0); if (V.ring.length > 600) V.ring.shift();
    flashLabel(st.dist, st.t); if (detailsOn()) detailsSample(); const detectorStart = performance.now(); if (st.game) { if (V.three) { const masks = V.three.masks(V.p, ss); V.gameMask = masks.mask; V.gameBodyMask = masks.body; } gameFrame(st.game); } const detectorMs = performance.now() - detectorStart; ui.dvAnimFrames = V.frames;
    recordFrame(t0 - trafficMs, { trafficMs, placementMs: tPlaced - t0, uploadMs: t2 - t1, sourcesMs: sourceEnd - t2, glMs: t3 - sourceEnd, ...(glProfile || {}), detectorMs, workerRoundTripMs: 0, workerCpuMs: 0, assemblyMs: 0 }, traceProfile, traceProfile, false);
  }

  // ---------------------------------------------------------------- the object trace on worker threads
  /* The trace is the whole cost of a frame (the GPU passes and the upload are < 1 ms), and every pixel is independent: n workers (js/drive-worker.js) each trace the tile rows ty % n === i of the same frame and send them
   * back as one packed Float32Array (transferred, and returned to them with the next request, so nothing is allocated per frame). The page assembles the rows, uploads the touched band and draws with the dist the frame
   * was traced at, so the objects, the dashes and the grain are always the same instant. One frame in flight at a time. Off (the "threads" switch), no Worker (file://), or a worker that fails: the page traces itself, as before.  */
  const Wk = { list: [], cfgKey: '', lut: null, cfgId: 0, seq: 0, busy: null, failed: '', pool: [], forced: 0, afterFrame: null, jobs: new Map(), restarts: 0, maxRestarts: 2, deadlineMs: 3000 };
  const nWorkers = () => Wk.forced || Math.max(1, Math.min(6, ((root.navigator && root.navigator.hardwareConcurrency) || 4) - 2));
  function killWorkers() { for (const j of Wk.jobs.values()) clearTimeout(j.timer); Wk.jobs.clear(); for (const w of Wk.list) w.terminate(); Wk.list = []; Wk.cfgKey = ''; Wk.lut = null; Wk.busy = null; Wk.pool = []; if (Wk.afterFrame) { const done = Wk.afterFrame; Wk.afterFrame = null; done(false); } }
  function failWorkers(why) { killWorkers(); Wk.failed = String(why || 'worker error'); say('worker threads unavailable (' + Wk.failed.split('\n')[0].slice(0, 120) + '): the page traces the objects itself'); if (V.ui) { V.last = 0; if (V.info && V.bar) labels(V.ui); go(); } }
  function spawnWorker(i) {
    const w = new Worker('js/drive-worker.js'); Wk.list[i] = w;
    w.onmessage = (e) => { if (Wk.list[i] !== w) return; const d = e.data, j = Wk.jobs.get(i); if (j && d && (d.type === 'err' || (d.seq === j.msg.seq && d.cfg === j.cfg && d.c === j.msg.c))) { clearTimeout(j.timer); Wk.jobs.delete(i); } onWorker(d); };
    w.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); if (Wk.list[i] === w) failWorkers(e && e.message); };
    return w;
  }
  // true when this frame is traced on workers (they are started, or stopped, to match the switch)
  function mt() {
    const want = !V.three && !(V.info && (V.info.o.mountainPass || V.info.o.trafficBeams || shufOn(V.info.o) || V.info.o.surfaceSheen || V.info.o.lampPitch || V.info.o.afs || V.info.o.corneringLamps)) && !S(V.ui || {}).game && !Wk.failed && typeof Worker !== 'undefined' && !!V.info && V.info.o.mt !== false && Wk.forced !== -1, n = nWorkers();
    if (!want) { if (Wk.list.length) killWorkers(); return false; }
    if (Wk.list.length !== n) {
      killWorkers();
      try { for (let i = 0; i < n; i++) spawnWorker(i); }
      catch (e) { failWorkers(e && e.message); return false; }
    }
    return true;
  }
  // tell the workers what the picture is made of (when that changes): the scenery's recipe, the camera, the beam
  function workerCfg() {
    const I = info(), p = V.p, key = JSON.stringify([V.skey, p.w, p.h, p.hfov, p.eye, p.lane, p.conv, p.lamps, p.look, p.detailedModels, p.deerBehaviour, I.A && [I.A.R, I.A.dir], p.lampRGB]);
    if (key === Wk.cfgKey && Wk.lut === p.lut) return;
    Wk.cfgKey = key; Wk.lut = p.lut; Wk.cfgId++; Wk.busy = null;           // a frame in flight belongs to the old picture: dropped when it arrives
    const m = { type: 'cfg', id: Wk.cfgId, p: { w: p.w, h: p.h, hfov: p.hfov, eye: p.eye, lamps: p.lamps, lut: p.lut, lowLut: p.lowLut, conv: p.conv, lampRGB: p.lampRGB, lane: p.lane, look: p.look, detailedModels: p.detailedModels, deerBehaviour:p.deerBehaviour }, arc: I.A ? { R: I.A.R, dir: I.A.dir } : null, src: V.srcArgs };
    Wk.config = m;
    for (const w of Wk.list) w.postMessage(m);
  }
  // the frame is cut into K jobs (tile rows ty % K === c); every worker gets one, and a worker that finishes gets the next: threads that run slower (efficiency cores, a busy machine) just do fewer
  function sendFrame() {
    const started = performance.now(); resolutionPrepare(); shedPrepare();
    const trafficMs = V.cameraMs || 0; V.cameraMs = 0;
    const st = S(V.ui), n = Wk.list.length, ss = ssNow(), th = Math.ceil(V.p.h / 16), K = n > 1 ? Math.min(th, 4 * n) : 1; Wk.seq++;
    V.src.traffic.speed = kmhOf(); pruneAct(V.act, st.dist); activate(V.src, st.dist, st.t, V.act);
    const b = Wk.busy = { seq: Wk.seq, started: started - trafficMs, trafficMs, dist: st.dist, t: st.t, sent: performance.now(), done: 0, next: 0, K, ss, speed: V.src.traffic.speed, traffic: V.src.traffic.logic ? trafficCars(V.src, st.dist, st.t) : null, act: [...V.act], parts: [] };
    b.sent = performance.now(); b.placementMs = b.sent - started; b.dispatchMs = 0;
    for (let i = 0; i < n && b.next < K && Wk.busy === b; i++) sendJob(i, b);
    b.dispatchMs += performance.now() - b.sent;
  }
  function sendJob(i, b) { postJob(i, { type: 'job', seq: b.seq, dist: b.dist, t: b.t, speed: b.speed, traffic: b.traffic, ss: b.ss, profile: profileOn(), act: b.act, c: b.next++, K: b.K, wid: i }); }
  function postJob(i, msg) {
    const old = Wk.jobs.get(i); if (old) clearTimeout(old.timer);
    const j = { msg, cfg: Wk.cfgId, timer: 0 }; Wk.jobs.set(i, j);
    if (recovery()) j.timer = setTimeout(() => {
      if (Wk.jobs.get(i) !== j) return;
      Wk.jobs.delete(i); if (!recovery()) return;
      if (Wk.restarts >= Wk.maxRestarts) { failWorkers('job deadline exceeded; replacement limit reached'); return; }
      Wk.restarts++; Wk.list[i].terminate();
      try {
        const w = spawnWorker(i); w.postMessage(Wk.config);
        say('Drive worker missed its deadline; replaced (' + Wk.restarts + '/' + Wk.maxRestarts + ').');
        if (Wk.busy && Wk.busy.seq === msg.seq && j.cfg === Wk.cfgId) postJob(i, msg);
      } catch (e) { failWorkers(e.message); }
    }, Wk.deadlineMs);
    const ret = Wk.pool.pop();
    try { Wk.list[i].postMessage(Object.assign({}, msg, { ret }), ret ? [ret] : []); } catch (e) { failWorkers(e.message); }
  }
  function onWorker(d) {
    if (!d) return;
    if (d.type === 'err') { failWorkers(d.message); return; }
    if (d.type !== 'rows') return;
    const b = Wk.busy; if (!b || d.seq !== b.seq || d.cfg !== Wk.cfgId) { Wk.pool.push(d.buf); return; }       // an old picture
    const dispatchStart = performance.now(); b.parts.push(d); b.done++;
    if (b.next < b.K) sendJob(d.wid, b);
    b.dispatchMs += performance.now() - dispatchStart;
    if (b.done === b.K) finishFrame(b);
  }
  // all the rows are in: assemble, upload what was touched, draw at the dist they were traced at
  function finishFrame(b) {
    Wk.busy = null; if (!contextReady() || !V.canvas || !V.rgba || !V.ui) { for (const d of b.parts) Wk.pool.push(d.buf); return; }
    const I = info(), o = I.o, W = V.p.w, H = V.p.h, TS = 16, t1 = performance.now(), pb = V.band, had = pb[1] > pb[0]; let y0 = H, y1 = 0;
    if (had) V.rgba.fill(0, pb[0] * W * 4, pb[1] * W * 4);                       // last frame's rows go back to zero, then this frame's are copied in
    for (const d of b.parts) {
      const f = new Float32Array(d.buf, 0, d.len); let off = 0;
      for (const ty of d.trows) { const a = ty * TS, e = Math.min(H, a + TS), n = (e - a) * W * 4; V.rgba.set(f.subarray(off, off + n), a * W * 4); off += n; if (a < y0) y0 = a; if (e > y1) y1 = e; }
      Wk.pool.push(d.buf);
    }
    if (y1 <= y0) { y0 = 0; y1 = 0; }
    const assembled = performance.now();
    V.gl.setObjects(V.rgba, had ? Math.min(pb[0], y0) : y0, had ? Math.max(pb[1], y1) : y1); V.band = [y0, y1];
    const t2 = performance.now();
    const sources = frameSources(b.dist, b.t), sourceEnd = performance.now(), glProfile = profileOn() ? {} : null;
    V.gl.draw({ profile: glProfile, hfov: V.p.hfov, eye: eyeOf(V.p), pats: patArgs(V.g, b.dist), A: I.A, k: exposureLabel(displayK(exposure(sources), b.t, b.dist)), glare: D.glareStrength(D.capGlare(o.glare)), kGlare: V.kGlare, veil: D.veilStrength(D.capGlare(o.glare)) * D.ageGlare(o) * glareRatio(), sources, gm: glareGm(o), hdr: hdrSink(o), flip: I.mirrored, tex: o.tex && !o.tiles ? TEX_AMP * (o.wet ? 0.5 : 1) : 0, texDist: b.dist % TEX_WRAP, lane: V.p.lane });
    if (!contextReady()) return;
    const t3 = performance.now(), c = V.cpu, rt = t1 - b.sent;
    c.obj += rt; c.up += t2 - t1; c.gl += t3 - t2; c.n++; V.frames++; (V.ring || (V.ring = [])).push(rt); if (V.ring.length > 600) V.ring.shift();
    adaptSS(rt); flashLabel(b.dist, b.t); V.frameGlare = sources; if (detailsOn()) detailsSample(); V.ui.dvAnimFrames = V.frames;      // scene details: pointers and a peak sample, as frame() does
    const trace = {};
    for (const d of b.parts) if (d.profile) for (const k of ['traceMs', 'objectMs', 'groundMs', 'wetMs', 'sampledRays', 'cacheHits', 'cacheMisses']) trace[k] = (trace[k] || 0) + (d.profile[k] || 0);
    recordFrame(b.started, { dispatchMs: b.dispatchMs, trafficMs: b.trafficMs, placementMs: b.placementMs, assemblyMs: assembled - t1, uploadMs: t2 - assembled, sourcesMs: sourceEnd - t2, glMs: t3 - sourceEnd, ...(glProfile || {}), detectorMs: 0, workerRoundTripMs: rt, workerCpuMs: b.parts.reduce((sum, d) => sum + d.ms, 0) }, trace, trace, true);
    if (Wk.afterFrame) Wk.afterFrame(); else pump(t3, 14);
  }
  // advance the drive to `now` and ask for the next frame, unless one is out (called by the display's frame callback, and by a finished frame when the display has already waited `minGap` ms)
  function pump(now, minGap) {
    const ui = V.ui, st = S(ui); if (!V.raf || Wk.busy || !st.playing || now - (Wk.sentAt || 0) < minGap) return;
    const dt = V.last ? (V.fixedDt > 0 ? fixedStep() : Math.min(0.1, (now - V.last) / 1000)) : 0; V.last = now; Wk.sentAt = now;   // TD (timedemo): a fixed step per frame when set
    advanceCamera(st, dt); sendFrame();
  }
  // TD: one fixed step while V.fixedSteps lasts, then 0 (the drive holds still), so a device that draws a few frames past the count ends at the same place
  function fixedStep() { if (!(V.fixedSteps > 0)) return 0; V.fixedSteps--; return V.fixedDt; }
  const suspOn = (o) => !!(o.mountainPass && V.three && RF.Suspension && RF.Suspension.MODES[o.suspension]);
  function advanceCamera(st, dt) {
    const start = performance.now(), speed = kmhOf() / 3.6, oldV = st.game ? st.game.v : st.camera ? st.camera.v : V.src.traffic.logic ? Math.min(speed, speedLimit(V.src, st.dist)) : speed;
    advanceCameraInner(st, dt);
    const newV = st.game ? st.game.v : st.camera ? st.camera.v : kmhOf() / 3.6;
    // Game mode: a stall (dt is not clamped for the game clock) must not snap the lamps, so lighting and pitch see at most 0.25 s.
    const ldt = st.game ? Math.min(dt, 0.25) : dt;
    st.lighting = lightingSubsteps(st.lighting, V.src, st.dist, newV, ldt, !!info().o.afs, !!info().o.corneringLamps);
    if (info().o.lampPitch && dt > 0) { st.acceleration = (newV - oldV) / dt; st.pitch = pitchStep(st.pitch, st.acceleration, ldt); }
    else { st.pitch = null; st.acceleration = 0; }
    if (suspOn(info().o)) { const road = RF.Touge.bodyRoad(V.p.lane), prev = st.body && st.body.plan === RF.Touge.plan ? st.body : null; st.body = RF.Suspension.step(prev, road, info().o.suspension, st.dist, newV, dt); st.body.plan = RF.Touge.plan; } else st.body = null;   // our car on its springs
    V.cameraMs = (V.cameraMs || 0) + performance.now() - start;
    if (st.playing && dt > 0) trailNote(st);
  }
  /* THE TRAIL (option driveScrub; 12-27, Anya: "make the time scrubber work correctly"): while driving, a copy of the moment every TRAIL.gap seconds for the last TRAIL.keep:
     where we are, how fast, our car on its springs, every other car, the animals set off, and how far the eye has adapted. Going back to time v restores the last copy at or
     before v and drives the rest of the way with the normal steps, so the picture is the one that was there, not a new traffic draw at today's spot. A jump along the road, another
     scene or a loaded state starts the trail afresh; driving on from a point in the past drops what came after it. */
  const TRAIL = { gap: 0.25, keep: 60 };
  function trailNote(st) {
    const o = info().o; if (!o.driveScrub || st.game || V.trailHold || V.noProbe || V.forceProbe || V.fixedDt > 0) { if (!o.driveScrub) V.trail = null; return; }
    let T = V.trail; const key = V.akey;
    if (T && T.key === key) while (T.list.length && T.list[T.list.length - 1].t > st.t + 1e-9) T.list.pop();
    let last = T && T.list[T.list.length - 1];
    if (!T || T.key !== key || (last && (Math.abs(st.dist - last.dist) > 5 + 60 * (st.t - last.t) || st.t - last.t > 2))) { T = V.trail = { key, list: [] }; last = null; }
    if (last && st.t - last.t < TRAIL.gap) { T.end = st.t; return; }
    const tr = V.src.traffic; T.list.push({ t: st.t, dist: st.dist, total: st.total, camera: st.camera && { ...st.camera }, lighting: st.lighting && { ...st.lighting }, pitch: st.pitch && { ...st.pitch }, acceleration: st.acceleration, body: st.body && { ...st.body }, cars: copyTraffic(tr.state), act: new Map(V.act), adapt: V.adapt });
    while (T.list.length > 1 && T.list[1].t <= st.t - TRAIL.keep) T.list.shift();
    T.end = st.t; if (V.trailShow) V.trailShow();
  }
  // our moment becomes the one at time v (clamped to the trail); false when there is no trail
  function trailTo(st, v) {
    const T = V.trail; if (!T || !T.list.length) return false;
    v = Math.min(T.end, Math.max(T.list[0].t, v)); let q = T.list[0]; for (const p of T.list) if (p.t <= v + 1e-9) q = p;
    Object.assign(st, { t: q.t, dist: q.dist, total: q.total, camera: q.camera && { ...q.camera }, lighting: q.lighting && { ...q.lighting }, pitch: q.pitch && { ...q.pitch }, acceleration: q.acceleration, body: q.body && { ...q.body } });
    V.src.traffic.state = copyTraffic(q.cars); V.src.traffic.frame = null; V.act.clear(); for (const [k, x] of q.act) V.act.set(k, x); V.adapt = q.adapt; V.flash = flashState(); V.driftT = undefined;
    V.trailHold = true; try { while (v - st.t > 1e-6) advanceCamera(st, Math.min(1 / 30, v - st.t)); } finally { V.trailHold = false; }
    return true;
  }
  function advanceCameraInner(st, dt) {
    if (st.game) {
      RF.DriveGame.step(st.game, dt, V.p.lane, V.p); st.total += st.game.x - st.dist; st.dist = st.game.x; st.t = st.game.t; st.camera = { x: st.dist, v: st.game.v };
      if (st.game.done) st.playing = false; return;
    }
    const speed = kmhOf() / 3.6;
    if (!V.src.traffic.logic && !(V.src.tiles && V.src.tiles.mountain)) { st.total += speed * dt; st.dist += speed * dt; st.t += dt; st.camera = null; return; }
    V.src.traffic.speed = speed * 3.6;
    let left = dt;
    while (left > 1e-9) {
      const h = Math.min(IDM.dt, left), old = st.camera;
      const camera = old && Math.abs(old.x - st.dist) < 1e-7 ? old : { x: st.dist, v: Math.min(speed, approachSpeed(V.src, { x: st.dist, kind: 'preceding', v: speed })) };
      st.camera = cameraStep(V.src, camera, h, st.t); st.total += st.camera.x - st.dist; st.dist = st.camera.x; st.t += h; left -= h;
    }
  }
  // n frames back to back on the workers (no display pacing), waiting for each: → a promise of { msPerFrame (fresh frames), ... stats }
  function benchMT(n) {
    return new Promise((resolve) => {
      const ui = V.ui, st = S(ui), d0 = st.dist, t0s = st.t, was = st.playing, flashes = V.flash, traffic = V.src.traffic.state; if (!mt()) { resolve(null); return; }
      V.src.traffic.state = copyTraffic(traffic);
      st.playing = false; V.flash = flashState(); stop(); workerCfg(); resetStats(); const t0 = performance.now(); let i = 0, mid = 0;
      const step = (drawn) => {
        if (drawn === false) { Wk.afterFrame = null; st.dist = d0; st.t = t0s; st.playing = was; V.flash = flashes; V.src.traffic.state = traffic; flashText(); resolve(null); return; }
        if (i === Math.floor(n / 5)) { resetStats(); mid = performance.now(); }       // the first fifth is warm-up (worker start, JIT)
        if (i++ >= n) { V.gl.sync(); const ms = (performance.now() - mid) / (n - Math.floor(n / 5)); Wk.afterFrame = null; st.dist = d0; st.t = t0s; st.playing = was; V.flash = flashes; V.src.traffic.state = traffic; flashText(); resolve(Object.assign({ n, msPerFrame: ms, workers: Wk.list.length }, stats())); return; }
        st.dist += 0.5; st.t += 0.5 / (Math.max(5, kmhOf()) / 3.6); sendFrame();
      };
      Wk.afterFrame = step; step(); void t0;
    });
  }
  // one frame on the workers at a given dist (tests): → a promise, true when it was drawn
  function frameMT(dist, t) { return new Promise((res) => { if (!mt()) { res(false); return; } workerCfg(); const st = S(V.ui); st.dist = dist; if (t !== undefined) st.t = t; Wk.afterFrame = (drawn) => { Wk.afterFrame = null; res(drawn !== false); }; sendFrame(); }); }
  function layout() {
    const sz = size(), cs = V.canvas.style, cw = Math.round(sz.cssW * sz.dpr), ch = Math.round(sz.cssH * sz.dpr);
    if (V.canvas.width !== cw || V.canvas.height !== ch) { V.canvas.width = cw; V.canvas.height = ch; }
    cs.left = sz.left + 'px'; cs.top = sz.top + 'px'; cs.width = sz.cssW + 'px'; cs.height = sz.cssH + 'px'; return sz;
  }
  // the large view belongs to the Spec Result → Drive view: leave the mode or the display and it goes
  const popValid = (ui) => ui.store && ui.store.scene.mode === 'D' && ui.display === 'drive';
  /* RESTING (option restWhenStill, 12-27, Anya: parked at a hairpin the same picture was redrawn 60 times a second). Parked, with nothing moving, the
     drive draws REST.ms apart instead of every frame. It compares each drawn frame with the one before: our own pose, the eye's exposure, and where every
     object stands. An oncoming car that has passed us does not count, anything else that moves does. A resting draw is a full one, so a change is seen
     at most REST.ms late, and full speed is back on the next frame; a setting change draws at once (prepare() drops the memory). */
  const REST = { ms: 200, after: 12, kRate: 0.02 };
  const restMix = (h, v) => Math.imul(h ^ Math.round(v * 1000), 16777619);   // to the millimetre: the springs' last wobble reaches every object's height
  const passedBy = (ob, mirrors) => !mirrors && typeof ob.modelId === 'string' && ob.modelId.startsWith('oncoming') && ob.x < -5;
  function restSign(objs, st, p, mirrors) {
    let h = 7;
    for (const v of [st.dist, (p.yaw || 0) * 10, (p.pitch || 0) * 10, ...(st.body ? [st.body.x[0], st.body.x[1] * 10, st.body.x[2] * 10] : [])]) h = restMix(h, v);   // angles to a tenth of a milliradian
    for (const ob of objs) { if (passedBy(ob, mirrors)) continue;
      h = restMix(h, ob.x); h = restMix(h, ob.y); if (ob.z !== undefined) h = restMix(h, ob.z); if (ob.z0 !== undefined) h = restMix(h, ob.z0); if (ob.yaw !== undefined) h = restMix(h, ob.yaw); if (ob.gait !== undefined && typeof ob.gait === 'number') h = restMix(h, ob.gait); }
    return h;
  }
  // called for every drawn frame while the option is on; counts the drawn frames in a row that showed nothing moving
  function restNote(st, o, now) {
    const w = V.framePlaced, sd = globalThis.SD_SCATTER, v = st.camera && typeof st.camera.v === 'number' ? st.camera.v : kmhOf() / 3.6, plan = V.p.touge && RF.Touge.plan, k0 = Math.floor(st.dist / TILE_LEN), water = !!(plan && plan.tile) && [k0, k0 + 1].some((k) => (plan.tile(k).water || 'none') !== 'none');   // rippling water in view
    const busy = !(Math.abs(v) < 0.01) || !w || V.airHold || (tableOn() && sd && sd.pending > 0) || !!V.p.rain || !!(V.p.lineupAt && V.p.lineupAt.length) || water;
    if (busy) { V.rest = null; return; }
    const r = V.rest, s = restSign(w.objects || w, st, V.p, !!o.cabinView), k = V.adapt ? V.adapt.k : 0, g = V.kGlare || 0, dt = r ? Math.max(1e-3, st.t - r.t) : 1, same = (a, b) => Math.abs(a - b) <= REST.kRate * dt * Math.abs(b);
    V.rest = { sign: s, k, g, t: st.t, at: now, n: r && r.sign === s && same(k, r.k) && same(g, r.g) ? r.n + 1 : 0 };
  }
  const restOn = (st) => !!(V.info && V.info.o.restWhenStill === 'on' && V.three && !st.game && !V.noProbe && !V.forceProbe && !(V.fixedDt > 0));
  // true: leave the last picture up for this animation frame
  function resting(st, now) {
    const r = V.rest; if (!r || r.n < REST.after || PREP.pending || now - r.at >= REST.ms || !(Math.abs(st.camera && typeof st.camera.v === 'number' ? st.camera.v : kmhOf() / 3.6) < 0.01)) return false;
    V.completedAt = 0; V.lastDrawn = 0; V.rests = (V.rests || 0) + 1; return true;   // the wait is not a slow frame: the fps meter, dynamic resolution and the governor must not count it
  }
  function tick(t) {
    V.raf = 0; const ui = V.ui, st = S(ui);
    if (!contextReady()) return;
    if (st.popout && !popValid(ui)) { closePop(ui); return; }
    if (!visible() || !st.playing || !(st.view === 'anim' || st.popout)) {
      if (st.game && !st.game.done) { if (st.game.pauseAt === undefined) st.game.pauseAt = performance.now(); st.game.brake = false; if (st.game.inputs) st.game.inputs.clear(); st.playing = false; }
      V.suspended = true; return;
    }
    photosafeNotice();
    if (mt()) { workerCfg(); V.raf = requestAnimationFrame(tick); pump(t, 0); return; }
    if (PREP.hold) { if (V.three && !V.lost && (PREP.pending || V.three.gate.waiting())) { V.last = 0; V.raf = requestAnimationFrame(tick); return; } PREP.hold = false; if (V.three) V.three.gate.flush(); prepNote(''); }
    if (capWait(t)) { V.raf = requestAnimationFrame(tick); return; }
    const dt = V.last ? (st.game ? Math.max(0, (t - V.last) / 1000) : V.fixedDt > 0 ? fixedStep() : Math.min(0.1, (t - V.last) / 1000)) : 0; V.last = t;   // TD (timedemo): a fixed step per frame when set (never in the game)
    advanceCamera(st, dt);
    const rest = restOn(st); if (rest && resting(st, t)) { V.raf = requestAnimationFrame(tick); return; }
    if (frame('drive') !== PREPARING) { PREP.missed = 0; if (rest) restNote(st, V.info.o, t); else V.rest = null; } else if (!PREP.pending || ++PREP.missed > 3) { PREP.hold = true; PREP.missed = 0; prepNote(PREP_MSG); holdPoll(); }   // right after going back to the old settings a frame or two may still want an in-between shader
    if (st.playing) V.raf = requestAnimationFrame(tick);
  }
  function stop() { if (V.raf) { cancelAnimationFrame(V.raf); V.raf = 0; } V.last = 0; V.completedAt = 0; if (RF.Eurobeat) RF.Eurobeat.stop(); }
  function go() { if (!V.lost && !V.glFailed && !V.raf && V.gl && visible() && S(V.ui).playing) { V.last = 0; V.raf = requestAnimationFrame(tick); } }

  // ---------------------------------------------------------------- the controls
  const E = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const k in attrs || {}) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
  // ---- BA2 beam library: saved beams for our own low and high beam. Full-resolution tables live in IndexedDB (js/beam-store.js),
  // one record per beam. LIB.items is the synchronous in-memory copy every picker reads; a write lands in memory at once and
  // its status line is set when the store settles. A missing or throwing store makes the library session-only, and the status says so.
  const BEAM_KEY = 'flux/beamLibrary';   // the old localStorage library (coarse copies): moved into IndexedDB once, then removed
  const LIB = { items: [], msg: '', ver: 0, seq: 0, storeOk: null, hydrated: false };
  const libEntry = (parsed, id, persisted) => ({ id, name: parsed.name, beamKind: parsed.beamKind, conv: parsed.conv, lut: RF.Beams.toLut(parsed), colour: parsed.colour || null, persisted: !!persisted, coarse: !!parsed.coarse });
  // BB3: the name in the picker, with the colour temperature when the beam has one; BI1: coarse beams say so
  const ownBeamReadout = (o) => {
    const own = ownBeams(o), hi = !!V.high, id = hi ? o.ownHigh : o.ownLow, e = hi ? libFind(id, 'high') : libFind(id, 'low');
    if (e && e.name) return e.name;
    if (!id || id === 'design' || id === 'generic') return hi ? 'generic' : 'our design';
    if (String(id).startsWith('builtin:')) { const b = String(id).split(':'); return (b[1] || 'built-in').replace(/\.json$/, '') + ' #' + (b[2] || ''); }
    return String(id);
  };
  const beamLabel = (e) => e.name + (e.colour && Number.isFinite(e.colour.cct) ? ' (' + Math.round(e.colour.cct) + ' K)' : '') + (e.coarse ? ' (coarse 0.25 deg)' : '') + (e.builtin ? ' (built-in)' : (e.persisted ? '' : ' (session)'));
  // BB3: the colour a saved design carries: the lamp tint in use (rgb), plus the source's kelvin when it has one
  const sourceColour = (I) => { const c = { rgb: I.lampRGB.slice() }; if (Number.isFinite(I.lampCct) && I.lampCct >= 1000 && I.lampCct <= 20000) c.cct = I.lampCct; return c; };
  // the default name: the design's name, plus the source's kelvin when it has one (e.g. "Headlamp sketch 4300K")
  const beamDefaultName = (I) => { const base = (I && I.designName) || 'our design'; return I && Number.isFinite(I.lampCct) ? base + ' ' + Math.round(I.lampCct) + 'K' : base; };
  const libNewId = () => 'b' + Date.now().toString(36) + (++LIB.seq).toString(36);   // counter, not a random source
  const libLoad = () => LIB.items;
  const libSay = (msg) => { LIB.msg = msg; if (V.beamMsg) V.beamMsg.textContent = msg; };
  const libRec = (e) => ({ id: e.id, name: e.name, beamKind: e.beamKind, conv: e.conv, colour: e.colour || null, coarse: !!e.coarse,
    grid: { h0: e.lut.h0, v0: e.lut.v0, step: e.lut.step, nh: e.lut.nh, nv: e.lut.nv }, values: e.lut.data });
  // writes one entry; resolves true when the store kept it. Sets e.persisted either way.
  async function libWrite(e) {
    try { await RF.BeamStore.put(libRec(e)); e.persisted = true; return true; }
    catch (err) { e.persisted = false; return false; }
  }
  // BI3: built-in samples. The bundles listed in samples/beams/index.json are fetched the first time the library manager or an own-beam
  // select is opened. They are read-only and kept apart from LIB.items (never saved, renamed, deleted or cleared); 'copy to my
  // library' makes a full-resolution copy. The shipped table is used as it is (no resampling).
  LIB.builtins = []; LIB.biState = 'idle'; LIB.bi = null;
  const BI_DIR = 'samples/beams/';
  const libAll = () => [...LIB.items, ...LIB.builtins, ...(LIB.loaded || [])], poolItems = (o) => o && RF.Era.isEra(o.trafficShuffle) ? RF.Era.beamsOf(o.trafficShuffle, V.statePool || LIB.items) : V.statePool ? [...V.statePool, ...LIB.builtins.filter((e) => (V.stateBundled || []).includes(e.id))] : trafficItems();   // loaded: beams that came with a saved state, for this session only
  // 12-24, Anya: the bundled samples drive in the shuffle too (untick them under 'use in traffic'); before, someone with no saved beams got every car in our colour.
  // They step aside when they would push the pool past what the GPU can hold.
  function trafficItems() {
    const low = (l) => l.filter((e) => e.beamKind === 'low').length;
    return low(LIB.items) + low(LIB.builtins) > RF.BeamAtlas.MAX_BEAMS ? LIB.items : [...LIB.items, ...LIB.builtins];
  }
  async function fetchJSON(url) { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }
  function ensureBuiltins() {
    if (LIB.bi) return LIB.bi;
    LIB.biState = 'loading';
    LIB.bi = (async () => {
      try {
        const idx = await fetchJSON(BI_DIR + 'index.json'), out = [];
        for (const f of (idx && idx.bundles) || []) {
          for (const [i, b] of RF.Beams.readFile(await fetchJSON(BI_DIR + f)).entries()) { const e = libEntry(b, 'builtin:' + f + ':' + i, false); e.builtin = true; out.push(e); }
        }
        LIB.builtins = out; LIB.biState = 'ok';
      } catch (e) { LIB.builtins = []; LIB.biState = 'unavailable'; }
      LIB.ver++;
      if (V.fillOwn) V.fillOwn();
      if (V.p) prepare(layout());   // a built-in beam that arrives late changes the resolved LUT: rebuild the picture (the cache key now carries the resolved id)
    })();
    return LIB.bi;
  }
  // Startup: read the store into memory, then move the old localStorage library in. Runs once; the view is refreshed after.
  async function libHydrate() {
    try {
      LIB.storeOk = !!RF.BeamStore && await RF.BeamStore.available();
      if (LIB.storeOk) {
        LIB.durable = await RF.BeamStore.persist();   // asked once per page load; the browser decides
        try { for (const r of await RF.BeamStore.getAll()) { try { LIB.items.push(libEntry(r, String(r.id), true)); } catch (e) { /* skip a damaged record */ } } }
        catch (e) { LIB.storeOk = false; }
      }
      await libMigrate();
      LIB.hydrated = true; LIB.ver++;
      if (V.fillOwn) V.fillOwn();
      if (V.p) prepare(layout());   // the picture may have been built before the saved beam was known: rebuild it
    } catch (e) { LIB.storeOk = false; libSay('Browser storage could not be read: the library is for this session only.'); }
  }
  // One-time move of the old localStorage library. Each beam keeps its id (saved selections still resolve) and is marked coarse.
  // The old key goes only when every beam is in the store; a damaged old entry or a refused write keeps it for the next load.
  // With no store, the old beams are loaded for this session and the key is left alone.
  async function libMigrate() {
    let old = null;
    try { const raw = localStorage.getItem(BEAM_KEY); old = raw ? JSON.parse(raw) : null; } catch (e) { old = null; }
    if (!Array.isArray(old) || !old.length) return;
    let complete = true; const fresh = [];
    for (const r of old) { try { const e = libEntry(RF.Beams.parse(r.beam), String(r.id), false); e.coarse = true; fresh.push(e); } catch (err) { complete = false; } }
    const moved = [];
    for (const e of fresh) { if (!LIB.items.some(x => x.id === e.id)) { LIB.items.push(e); moved.push(e); } }   // already in the store: an earlier run moved it
    LIB.ver++;
    if (!LIB.storeOk) { libSay('Browser storage is unavailable: the older beams are kept for this session only.'); return; }
    let allStored = complete;
    for (const e of moved) { if (!(await libWrite(e))) allStored = false; }
    if (allStored) { try { localStorage.removeItem(BEAM_KEY); } catch (e) { /* the copy stays; the next load sees it already moved */ } }
    libSay(allStored ? 'Moved ' + fresh.length + ' older beam' + (fresh.length === 1 ? '' : 's') + ' into browser storage. They are coarse (0.25 deg): import the full-resolution files to replace them.'
      : 'Some older beams could not be moved into browser storage; they stay for this session, and the older copy stays in this browser.');
  }
  // Adds parsed beams. They show at once; each is written, and the status line says what stuck.
  function libAdd(parsedList) {
    const items = libLoad(), added = [];
    for (const parsed of parsedList) { const e = libEntry(parsed, libNewId(), false); items.push(e); added.push(e); }
    LIB.ver++; libSay('Saving ' + added.length + ' beam' + (added.length === 1 ? '' : 's') + '...');
    if (V.fillOwn) V.fillOwn();
    (async () => {
      const dropped = [];
      for (const e of added) { if (!(await libWrite(e))) dropped.push(e.name); }
      libSay(dropped.length === 0 ? (added.length === 1 ? 'Saved "' + added[0].name + '" to the library.' : 'Added ' + added.length + ' beams.')
        : 'Kept for this session only (browser storage refused): ' + dropped.join(', ') + '. Export them to keep them.');
      if (V.fillOwn) V.fillOwn();
    })();
    return added;
  }
  // a changed entry (rename, colour): written, then the status line says what happened
  function libUpdate(e, msg) {
    LIB.ver++; libSay(msg);
    return libWrite(e).then((stored) => { libSay(stored ? msg : msg + ' Browser storage refused the update, so it may not survive a reload.'); if (V.fillOwn) V.fillOwn(); return stored; });
  }
  // BI2: a table on a coarser grid when the chosen step is coarser than the table's own; never finer, never resampled up
  const gridTo = (lut, step) => (Number.isFinite(step) && step > lut.step + 1e-9 ? RF.Beams.coarsen(lut, step) : lut);
  // BI2: the storage line in the library manager: used of quota (navigator.storage.estimate, when the browser gives it) and whether
  // the browser agreed to keep the data
  async function libStorageText() {
    if (!LIB.storeOk) return 'storage: unavailable, the library is for this session only';
    const est = await RF.BeamStore.estimate(), persistent = LIB.durable ? 'yes' : 'no';
    if (!est) return 'storage: size unknown, persistent: ' + persistent;
    return 'storage: used ' + (est.usage / 1e6).toFixed(1) + ' of ' + (est.quota / 1e6).toFixed(0) + ' MB, persistent: ' + persistent;
  }
  // removes one stored beam, or every stored beam (id omitted); resolves true when the store accepted it
  const libDrop = (id) => (id ? RF.BeamStore.delete(id) : RF.BeamStore.clear()).then(() => true, () => false);
  const libFind = (id, kind) => { const e = libAll().find(x => x.id === id); return e && (!kind || e.beamKind === kind) ? e : null; };
  libHydrate();   // startup: reads the store (async); the pickers refresh when it lands
  // BT: the shuffle pool: the saved LOW beams not ticked out of 'use in traffic' (all by default), sorted by id so the same beam set
  // always gives the same picks. The bundled samples are in it too (12-24); they load when the shuffle is first on, so cars can change beam once at that moment. The GPU renderer
  // never gets a pool (its atlas comes later), so it keeps the built-in beam for every car. null = no pool (built-in only).
  const SHUFFLE_TIP = 'Each car gets one low beam from the library (yours and the bundled samples), with its own colour and intensity. Symmetric and high-then-dip traffic.';
  const SHUFFLE_MANY_TIP = 'More than ' + 16 + ' saved beams in traffic: the GPU renderer keeps the built-in beam for every car. Untick some under "use in traffic".';
  const shuffleTip = (o) => { const pool = poolOfBeams(poolItems(o), o, false, beamRGB); return V.three && pool && pool.entries.length > RF.BeamAtlas.MAX_BEAMS ? SHUFFLE_MANY_TIP : SHUFFLE_TIP; };
  const shufOn = (o) => o.trafficShuffle === 'library' || !!RF.Era && RF.Era.isEra(o.trafficShuffle);   // ERAS: 'sealed', 'halogen', 'modern' draw from js/era-kit.js
  // a beam with no saved colour is neutral (not our lamp's tint: the owner's rule is that a car's beam sets its colour)
  function poolOfBeams(items, o, gpu, rgbOf) {
    if (!shufOn(o)) return null;
    const out = new Set(Array.isArray(o.trafficOutIds) ? o.trafficOutIds : []);
    const entries = items.filter(e => e.beamKind === 'low' && !out.has(e.id)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map(e => ({ id: e.id, lut: e.lut, conv: e.conv || 'A', tint: e.colour ? D.unitTint(rgbOf(e.colour)) : [1, 1, 1] }));
    if (!entries.length) return null;
    if (gpu && entries.length > RF.BeamAtlas.MAX_BEAMS) return null;   // BA5: the atlas holds MAX_BEAMS beams; a longer pool stays built-in on the GPU
    return { entries, weights: null, key: JSON.stringify(entries.map(e => [e.id, e.tint])) };
  }
  const beamRGB = (c) => RF.Beams.lampFor(c, [1, 1, 1], RF.CCT && RF.CCT.cctToRGB).rgb;
  const trafficPoolOf = (o) => { if (o.trafficShuffle === 'library' && (!V.statePool || (V.stateBundled || []).length)) ensureBuiltins(); return poolOfBeams(poolItems(o), o, V.three, beamRGB); };
  // The beams the options pick: null = built-in (our design for low, generic for high)
  function ownBeams(o) {
    const lo = o.ownLow && o.ownLow !== 'design' ? libFind(o.ownLow, 'low') : null, hi = o.ownHigh && o.ownHigh !== 'generic' ? libFind(o.ownHigh, 'high') : null;
    return { low: lo ? lo.lut : null, high: hi ? hi.lut : null, lowId: lo ? lo.id : null, highId: hi ? hi.id : null, lowColour: lo ? lo.colour : null, highColour: hi ? hi.colour : null };
  }
  // BB3: the lamp tint the picture uses. While the high switch is on, a saved high beam's colour wins if it has one; otherwise the
  // saved low beam's colour; a beam with no colour (old or imported file) lights with the current source's tint (fromSource).
  function lampTintOf(I, own) {
    const pick = (V.high && own.high ? own.highColour : null) || (own.low ? own.lowColour : null);
    return RF.Beams.lampFor(pick, I.lampRGB, RF.CCT && RF.CCT.cctToRGB);
  }
  // saved high replaces the generic high: low + saved high, cached per (low table, saved high) so the picture keeps its identity
  const combineMemo = new WeakMap();
  function combineCached(low, high) {
    let m = combineMemo.get(low); if (!m) { m = new Map(); combineMemo.set(low, m); }
    let c = m.get(high); if (!c) { c = RF.Beams.combine(low, high); m.set(high, c); }
    return c;
  }
  function fileToText(file) { return new Promise((res, rej) => { if (file.text) file.text().then(res, rej); else { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsText(file); } }); }
  function downloadBeams(obj, name) {
    const blob = new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function bars(ui, setDV) {
    if (V.bar) return V.bar;
    const st = S(ui), bar = E('div', { class: 'drive-anim-tools', 'data-anim': 'bar' }), primary = ui.driveExtras, btn = (k, title, fn, txt) => { const b = E('button', { type: 'button', class: 'toggle', 'data-anim': k, title }, txt || ''); b.addEventListener('click', fn); bar.append(b); return b; };
    btn('play', 'Drive / pause: Pause freezes distance and time', () => { const current = S(ui); current.playing = !current.playing; if (current.playing && V.gpuFailure && V.gpuNote) say(V.gpuNote); setDV(ui, 'playing', current.playing); });   // drops the "Paused:" half of the GPU notice once driving again
    // le-chonk (backlog 6-L, option driveScrub): trailing-60 s time slider, hidden while the option is off. Dragging pauses and goes back along the recorded trail (trailTo above).
    const scrub = E('input', { type: 'range', 'data-anim': 'scrub', min: '0', max: '100', step: '0.05', value: '0', hidden: '', 'aria-label': 'Scrub time', title: 'Go back over the last 60 s of this drive: pauses, and shows where you were, how fast, and the cars that were there. Press Drive to carry on from that point.' });
    const scrubLab = E('output', { class: 'anim-speed', 'data-anim': 'scrub-lab', 'aria-live': 'off' });   // 6-L: the value the thumb sits at, since the slider itself carries no numbers
    const scrubLabel = () => { const off = +scrub.max - +scrub.value; scrubLab.textContent = off > 0.05 ? '-' + off.toFixed(1) + ' s' : 'now'; };   // behind the newest frame in the window
    // the slider spans the recorded trail; before anything is recorded it cannot move
    const scrubWindow = (st) => { const T = V.trail, l = T && T.list; scrub.min = String(l && l.length ? l[0].t : st.t); scrub.max = String(l && l.length ? T.end : st.t); scrub.value = String(st.t); scrub.disabled = !(l && l.length > 1); scrubLabel(); };
    V.trailShow = () => { if (!scrub._drag && !scrub.hidden) scrubWindow(S(ui)); };
    scrub.addEventListener('pointerdown', () => { scrubWindow(S(ui)); scrub._drag = true; });
    const scrubEnd = () => { scrub._drag = false; };
    scrub.addEventListener('pointerup', scrubEnd); scrub.addEventListener('pointercancel', scrubEnd);
    scrub.addEventListener('input', () => {
      if (!info().o.driveScrub) return;
      const st = S(ui); scrub._to = +scrub.value; scrubLabel();
      if (st.playing) { const to = scrub._to, was = scrub._drag; scrub._drag = true; st.playing = false; setDV(ui, 'playing', false); scrub._drag = was; scrub._to = to; }   // pause first: the redraw would put the thumb back at the present
      if (!scrub._raf) scrub._raf = requestAnimationFrame(() => { scrub._raf = 0; const st = S(ui); if (st.playing || st.game || !trailTo(st, scrub._to)) return; if (ui.redrawSpec) ui.redrawSpec(); if (!scrub._drag) scrubWindow(st); });   // one move per frame, however many the finger sends
    });
    bar.append(scrub, scrubLab);
    // High beam (H key or this button): session state on V, not saved prefs, so it is off on every reload
    btn('high-beam', 'High beam (H) cycles Off, On, Auto. Auto dips for oncoming headlamps, preceding tail lamps, urban tiles and under 30 km/h, then returns to high after 2 s clear. Off by default; not saved across reloads.', () => cycleHigh(ui), 'high beam');
    document.addEventListener('keydown', (e) => { if (/^h$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && V.bar && !V.ui.driveBar.hasAttribute('data-noanim') && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) { e.preventDefault(); cycleHigh(ui); } });
    btn('animate-ui', 'Animate the panels, the bottom sheet and tab switches (about 200 ms). The picture previews during a move and re-renders once at the end. Off by default; your system\'s reduce-motion setting always wins.', () => setDV(ui, 'animateUI', !info().o.animateUI), 'animate UI');
    btn('large-card', 'Open the large Drive view when a game scorecard ends in the inline pane. Off keeps the inline card.', () => setDV(ui, 'largeCard', info().o.largeCard === false), 'large scorecard');
    // UI step C: how the panels share the host (js/drive-layout.js modeOf). auto: push on a big host, overlay on a small one.
    const pm = E('select', { 'data-anim': 'panel-mode', 'aria-label': 'Panels', title: 'How the controls share the drive view. Push: beside the picture (the canvas shrinks). Overlay: floating over a full-size picture, collapsed until a grab bar opens them. Auto: push when the view is at least 940 x 420, overlay when smaller. Phones always stack.' });
    for (const [value, label] of [['auto', 'panels: auto'], ['push', 'panels: push'], ['overlay', 'panels: overlay']]) pm.append(E('option', { value }, label));
    pm.addEventListener('change', () => setDV(ui, 'panelMode', pm.value)); bar.append(pm);
    // CANVAS SHAPE (owner 10-29): wide, 3:4 or square, in every layout. Portrait shapes keep the wide vertical field of view and crop the sides.
    const cs = E('select', { 'data-anim': 'canvas-shape', 'aria-label': 'Canvas shape', title: 'Shape of the drive picture. Wide: 16:9, letterboxed. 3:4 and square keep the wide view\'s vertical angle and crop the sides (a narrower view; the view angle setting still applies). On a phone with the controls open, 3:4 shows as square.' });
    for (const [value, label] of [['wide', 'canvas: wide'], ['3:4', 'canvas: 3:4'], ['square', 'canvas: square']]) cs.append(E('option', { value }, label));
    cs.addEventListener('change', () => setDV(ui, 'canvasShape', cs.value)); bar.append(cs);
    const sp = E('input', { type: 'range', min: 0, max: 130, step: 1, 'data-anim': 'speed', 'aria-label': 'Speed (km/h)', title: 'Target speed, 0 = stopped (traffic keeps moving). Mountain pass always slows for bends; traffic logic adds road limits and queues' }); sp.addEventListener('input', () => { setDV(ui, 'speed', +sp.value, true); speedLabel(ui); });
    const lab = E('span', { class: 'anim-speed', 'data-anim': 'speedlab' }); bar.append(sp, lab);
    const speedBox = E('span', { class: 'drive-speed' }); speedBox.append(sp, lab);
    primary.append(speedBox);   // UI step C: staged; the layout puts it in the strip
    primary.append(bar.querySelector('[data-anim=play]'));
    btn('traffic-logic', 'IDM car following and red/yellow stops. Cars turn at junctions and yield to oncoming traffic. Speed targets the lower of slider and road limit; actual speed appears when different. Off uses scripted traffic; Mountain pass curve speeds remain active.', () => { st.camera = null; setDV(ui, 'trafficLogic', !info().o.trafficLogic); }, 'traffic logic');
    btn('gap', 'Remove a preceding car at max(25 m, 2 seconds of our current speed); the seeded stream supplies the next car ahead. Off = original traffic without a gap guard.', () => setDV(ui, 'safeGap', info().o.safeGap === false), 'gap guard');
    for (const [name, key, label, title] of [
      ['traffic-beams', 'trafficBeams', 'oncoming headlamps', 'Nearest cars (8 by default, see traffic light range and nearest cars) cast low beams onto road and objects, fading out toward the range. CPU uses full-frame tracing.'],
      ['surface-sheen', 'surfaceSheen', 'lit surface sheen', 'Up to eight lit sign/bright faces add wet streaks from integrated returned luminance and area.'],
      ['afs', 'afs', 'AFS', 'Adaptive front-lighting: low beam swivels into tiled bends, up to 15 degrees.'],
      ['cornering-lamps', 'corneringLamps', 'cornering lamps', 'Wide separate lamps fade into tight bends below 40 km/h. Generic study, not measured lamp photometry.'],
      ['lamp-pitch', 'lampPitch', 'lamp pitch', 'Drive only: suspension pitch follows acceleration and braking. Tuning: 0.12 degrees per m/s², 1.5 Hz.']
    ]) btn(name, title, () => { if (key === 'afs' || key === 'corneringLamps') st.lighting = null; if (key === 'lampPitch') { st.pitch = null; st.acceleration = 0; } setDV(ui, key, !info().o[key]); }, label);
    btn('deer-behaviour', 'Deer graze, turn toward the lamps, freeze and bolt. Defaults on with detailed models; you can enable it for primitive deer too. Timing and eye acceptance are tuning. Off restores the original movement and eyes.', () => setDV(ui, 'deerBehaviour', !D.Models.deerEnabled(info().o)), 'deer behaviour');
    btn('detailed-models', 'Detailed deer, people and sphere-cluster trees on CPU/GPU. Mesh cars, far tree cards and facade styles are GPU-only; CPU keeps primitive cars and facades. Play scores follow the visible models.', () => setDV(ui, 'detailedModels', !info().o.detailedModels), 'detailed models');
    btn('leafy-foliage', 'Prototype leaf detail and low verge bushes. Uses trees/vegetation and scenery density. GPU adds leaf cutouts; CPU keeps solid bushes.', () => setDV(ui, 'leafyFoliage', !info().o.leafyFoliage), 'Leafy foliage');
    btn('tree-style', 'Natural trees: broadleaf and conifer with tapered trunks, leaf holes only at the outline and crown-shaped lighting; own far cards. Needs the GPU renderer and detailed models or leafy foliage; the CPU picture keeps the classic trees.', () => setDV(ui, 'treeStyle', info().o.treeStyle === 'natural' ? 'classic' : 'natural'), 'natural trees');   // trees-road 11-28
    btn('tree-wedges', 'Natural trees: split each conifer needle layer into wedges with gaps, so you see through to the trunk and the layers behind.', () => setDV(ui, 'treeWedges', !info().o.treeWedges), 'conifer wedges');
    btn('tree-see-through', 'Natural trees: gaps between leaves, more toward the crown edge, showing branches and sky through the crown.', () => setDV(ui, 'treeSeeThrough', !info().o.treeSeeThrough), 'see-through leaves');
    btn('tree-translucency', 'Natural trees: leaves glow when a lamp is behind them.', () => setDV(ui, 'treeTranslucency', !info().o.treeTranslucency), 'leaf translucency');
    btn('undergrowth', 'Bushes as small leafy crowns; with leafy foliage, the verge plants become a mix of bushes, ferns and grass tufts. GPU only.', () => setDV(ui, 'undergrowth', !info().o.undergrowth), 'natural undergrowth');
    btn('mesh-trees', 'PROTOTYPE: near trees as one triangle-mesh broadleaf (same shape for every tree, solid leaves), so the GPU skips hidden pixels. Needs the GPU renderer and detailed models or leafy foliage.', () => setDV(ui, 'meshTrees', !info().o.meshTrees), 'mesh trees');
    btn('shade-once', 'Shade once: objects are traced for depth first, then each pixel is lit only for the nearest object (same picture; a speed test, GPU renderer, flat roads).', () => setDV(ui, 'shadeOnce', !info().o.shadeOnce), 'shade once');
    btn('undergrowth-spread', 'Natural undergrowth: plants also spread past the verge into the forest, in a band that widens with distance (like the view cone).', () => setDV(ui, 'undergrowthSpread', !info().o.undergrowthSpread), 'undergrowth spread');
    btn('ground-grass', 'Grass on the ground past the verge: a ragged strip fading into the forest floor (all of it where the floor is grass). GPU flat ground only.', () => setDV(ui, 'groundGrass', !info().o.groundGrass), 'ground grass');
    btn('gpu-renderer', 'Render the animated road on the GPU; HTTP required. Off keeps the CPU reference.', () => { if (V.gpuFailure && info().o.gpuRenderer) { V.gpuFailure = ''; V.gpuTries = 0; say(''); labels(ui); ui.redrawSpec(); } else setDV(ui, 'gpuRenderer', !info().o.gpuRenderer); }, 'GPU drive renderer');      // failed while ON: a click retries the GPU
    btn('eye-meter', 'A bar on the picture that empties as glare makes the eye adapt: each segment lost is one stop, half the light. Needs exposure on adapt.', () => setDV(ui, 'eyeMeter', !info().o.eyeMeter), 'dimming meter');
    btn('fps-counter', 'Small frame-rate badge; no sampled trace profiling.', () => setDV(ui, 'fpsCounter', !info().o.fpsCounter), 'FPS');
    // STATE DUMP (owner 10-29): save this spot as a JSON file; load one back (paused there). Performance > Debug.
    const stateMsg = E('span', { class: 'anim-speed', 'data-anim': 'state-msg', role: 'status' });
    const stateIn = E('input', { type: 'file', accept: '.json,application/json', 'data-anim': 'state-file', 'aria-label': 'Load a state file', hidden: '' });
    stateIn.addEventListener('change', () => { const f = stateIn.files && stateIn.files[0]; stateIn.value = ''; if (!f) return; fileToText(f).then((txt) => { let d; try { d = JSON.parse(txt); } catch (e) { stateMsg.textContent = 'Not JSON: ' + e.message; return; } stateMsg.textContent = loadState(ui, d, setDV); }, (e) => { stateMsg.textContent = 'Could not read the file: ' + e; }); });
    btn('save-state', 'Download everything needed to come back to this spot: every option, position and time, where on the road, the Details readouts, the nearest cars, renderer and screen. For bug reports and repros.', () => { const d = stateDump(ui, true), w = d.where || {}; downloadBeams(d, 'flux-state-' + String(w.tileKind || w.road || 'road').replace(/[^\w-]+/g, '') + '-' + Math.round(w.dist || 0) + 'm.json'); stateMsg.textContent = 'Saved.'; }, 'save state');
    btn('load-state', 'Load a saved state file: every option and the position, paused there. It replaces your current settings. Traffic logic cars restart from the seed at that spot, so they come back close, not exact.', () => stateIn.click(), 'load state');
    bar.append(stateIn, stateMsg);
    btn('imperial-units', 'Imperial units (opt-in): speed readouts show mph instead of km/h. Display-only; stored speeds stay km/h. Rarely changed, so it lives here in Performance, not the top bar.', () => setDV(ui, 'imperialUnits', !info().o.imperialUnits), 'mph');
    btn('endless-details', 'Endless-road live numbers: settlement, road class, tile position, traffic params, beam, relief, cover, water, renderer. Refreshes about 4 times a second; off costs nothing.', () => setDV(ui, 'endlessDetails', !info().o.endlessDetails), 'Endless details');
    btn('debug-timings', 'Full CPU timing breakdown with sampled trace profiling. GPU execution requires the tester bench.', () => setDV(ui, 'debugTimings', !info().o.debugTimings), 'Debug timings');
    btn('gpu-stages', 'GPU stage timings (with Debug timings on, GPU renderer): one frame every 3 seconds while driving waits for the GPU after each render stage (air table, crest map, halo, scene, cones, objects, compose, glare, final) and the readout shows each stage\'s median ms. Probe frames run slower; off costs nothing.', () => setDV(ui, 'gpuStages', !info().o.gpuStages), 'GPU stages');
    btn('time-frame', 'Time this frame (with GPU stages on, GPU renderer): pauses, renders this exact frame 80 times with every stage timed (first 16 dropped as warm-up) and shows each stage as mean [min-max]; first it plays 80 real frames from this pose (traffic moving, no probes) for the real per-frame cost. Stage syncs slow the stages down, so read them as shares of the real frame. The pose and traffic are put back exactly. Load the same state on two devices to compare them.', () => { timeFrame(); }, 'Time this frame');
    // BEN: the benchmark (js/drive-bench.js): three saved scenes, settings changes one at a time, real frames + stage breakdown, then a results file.
    btn('phone-bench', 'Phone benchmark (about 3 minutes, GPU renderer): two fixed spots on the endless road with fog, a wet surface, traffic and moonlight. Times the full picture, then switches one thing off at a time to show what each costs, and checks whether the phone itself has slowed down from heat. Run it cool and again hot. Your own settings come back afterwards.', () => { if (RF.DriveBench) RF.DriveBench.phone().then((r) => { if (r.error) stateMsg.textContent = r.error; }); }, 'Phone benchmark');
    btn('size-bench', 'Picture size benchmark (about 2 minutes, GPU renderer): one foggy drive with traffic, the same frames drawn at 360, 480, 640 and 960 wide, with and without sharp reflectors, and with finer fog tables. Every second row is the 640 picture again, so heat cancels out. Your own settings come back afterwards.', () => { if (RF.DriveBench) RF.DriveBench.sizes().then((r) => { if (r.error) stateMsg.textContent = r.error; }); }, 'Picture size benchmark');
    btn('object-bench', 'Objects benchmark (about 2 minutes, GPU renderer): the foggy drive and a forest road, with one kind of object left out at a time (trees and plants, cars, buildings, signs and rails, people), so you can see what each costs on this device. The full picture is timed again after every second step, so heat cancels out. Your own settings come back afterwards.', () => { if (RF.DriveBench) RF.DriveBench.objects().then((r) => { if (r.error) stateMsg.textContent = r.error; }); }, 'Objects benchmark');
    btn('fog-bench', 'Oncoming fog benchmark (about 3 minutes, GPU renderer): the foggy drive with one setup for other cars’ beams in the fog, then one of its settings changed at a time (table size, bins, refinement, moment, averaging, blurs, cone pass, quick), so you can see what each costs on this device. Every second row is the starting setup again, so heat cancels out. Your own settings come back afterwards.', () => { if (RF.DriveBench) RF.DriveBench.fog().then((r) => { if (r.error) stateMsg.textContent = r.error; }); }, 'Oncoming fog benchmark');
    V.phoneOut = E('pre', { class: 'drive-bench-out', 'data-anim': 'phone-bench-out', role: 'status', hidden: '' }); bar.append(V.phoneOut);
    btn('benchmark', 'Benchmark (with GPU stages on, GPU renderer): about 1-2 minutes. Loads three saved scenes (forest, city, mountain) with one fixed medium profile, times real frames and the GPU stages, then one setting at a time (trees, leafy foliage, density, oncoming headlamps, models, haze, scatter beams, wet road with streaks and bounce), and repeats the first scene at the end to show heat throttling. Your settings and spot are put back afterwards. Then tap "save benchmark" to share or download the results file.', () => { if (RF.DriveBench) RF.DriveBench.run(); }, 'Benchmark');
    btn('timedemo', 'Timedemo (about 2 minutes, GPU renderer): the benchmark with a fixed time step. Every frame moves the drive by 1/30 s however long it took to draw, from the same start, at 50 km/h, so every run on every device draws exactly the same frames (traffic included) and only the time differs; each row records a fingerprint of the path so two files can be checked. Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.run({ timedemo: true }); }, 'Timedemo');
    btn('soak', 'Soak test (about 3 minutes, GPU renderer): plays with YOUR settings and records the frame rate every 5 s for 2 minutes, then 20 s with the trees-road options off (natural trees, undergrowth, spread, ground grass) and 20 s back on, so a slowdown shows as heat/leak (still slow when off) or load (fast when off). Your settings are put back. Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.soak(); }, 'soak test');
    btn('mesh-ab', 'PROTOTYPE mesh trees A/B (timedemo, GPU renderer, roughly 4-15 minutes): forest with traffic, haze, glare, wet, people and undergrowth off; forest tree density 1/2/4/8x by 3D trees within 140/60/30 m; each cell traced, mesh, mesh, traced so phone heat cancels. Your settings are put back. Then tap "save benchmark" and read it with tools/mesh-ab-read.js.', () => { if (RF.DriveBench) RF.DriveBench.meshAB(); }, 'mesh trees A/B');
    btn('far-ab', 'PROTOTYPE far trees A/B (timedemo, GPU renderer, roughly 5-8 minutes): like mesh trees A/B, at density 4 and 8x, 3D trees within 140 and 30 m; far trees as traced cards, quad cards or low-detail meshes (near trees mesh). Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.meshAB(RF.DriveBench.FAR_AB); }, 'far trees A/B');
    btn('holes-ab', 'PROTOTYPE leaf holes A/B (timedemo, GPU renderer, roughly 4-6 minutes): mesh trees + quad far cards at density 4 and 8x, 3D trees within 140 and 30 m; leaf holes off, holes with depth drawn first, holes by discard only. Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.meshAB(RF.DriveBench.HOLES_AB); }, 'leaf holes A/B');
    btn('detail-ab', 'PROTOTYPE detailed trees A/B (timedemo, GPU renderer, roughly 4-6 minutes, loads ~1.7 MB of tree data once): today\'s mesh trees vs ez-tree oaks and pines (full detail within 20 m, or everywhere), density 1 and 4x, 3D trees within 140 and 60 m. Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.meshAB(RF.DriveBench.DETAIL_AB); }, 'detailed trees A/B');
    btn('under-ab', 'PROTOTYPE undergrowth A/B (timedemo, GPU renderer, roughly 2-4 minutes): undergrowth and spread on, detailed trees underneath; undergrowth traced vs as meshes (real blades, fronds, leaf-card bushes), density 1 and 4x, 3D trees within 60 m. Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.meshAB(RF.DriveBench.UNDER_AB); }, 'undergrowth A/B');
    btn('lamp-ab', 'PROTOTYPE lamp shadows A/B (timedemo, GPU renderer, roughly 2-4 minutes): street lamp shadow maps off, 2 and 4 nearest, with detailed trees and mesh undergrowth on (they cast), density 1 and 4x, 3D trees within 60 m. Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.meshAB(RF.DriveBench.LAMP_AB); }, 'lamp shadows A/B');
    btn('all-ab', 'PROTOTYPE everything A/B (timedemo, GPU renderer, roughly 5-10 minutes): today\'s traced scene vs plain mesh trees vs every prototype on (flat far cards, leaf holes, detailed trees, mesh undergrowth, 4 lamp shadow maps), undergrowth and spread on, density 1, 4 and 8x, 3D trees within 140 and 60 m. Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.meshAB(RF.DriveBench.COMBINED_AB); }, 'everything A/B');
    btn('pass-ab', 'PROTOTYPE mountain pass A/B (timedemo, GPU renderer, roughly 3-5 minutes): the pass today vs plain mesh trees vs every prototype on (detailed trees, mesh undergrowth, 4 lamp shadow maps, mesh trees and plants in the oncoming-car shadow maps). Oncoming traffic, car shadows, traffic halo and fog on throughout; 3D trees within 140 and 60 m. Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.meshAB(RF.DriveBench.PASS_AB); }, 'pass A/B');
    btn('recv-ab', 'PROTOTYPE car shadows on trees A/B (timedemo, GPU renderer, roughly 2-3 minutes): everything on, clear air, mountain pass from 12000 m; trees, plants and other objects receiving the oncoming-car shadow maps, off vs on. Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.meshAB(RF.DriveBench.RECV_AB); }, 'recv A/B');
    btn('rail-ab', 'PROTOTYPE guardrail A/B (timedemo, GPU renderer, roughly 3 minutes): everything on, clear air, mountain pass from 12000 m; the traced guardrail vs the mesh guardrail (W-beam, spacer blocks, posts, bolts). Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.meshAB(RF.DriveBench.RAIL_AB); }, 'guardrail A/B');
    btn('kit-ab', 'PROTOTYPE mesh furniture A/B (timedemo, GPU renderer, roughly 3 minutes): everything on, clear air, mountain pass from 12000 m, warning signs on; guardrail, lamp poles and signs traced vs all three as meshes. Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.meshAB(RF.DriveBench.KIT_AB); }, 'mesh furniture A/B');
    btn('furn-ab', 'PROTOTYPE pass furniture A/B (timedemo, GPU renderer, roughly 3 minutes): everything on, clear air, mountain pass from 12000 m; all furniture vs the guardrail and lamp poles hidden vs the lane studs hidden, to see what the traced pieces cost. Then tap "save benchmark".', () => { if (RF.DriveBench) RF.DriveBench.meshAB(RF.DriveBench.FURN_AB); }, 'furniture A/B');
    btn('bench-save', 'Share or download the last benchmark results (JSON with the timings and three small screenshots). AirDrop it to the Mac and read it with tools/bench-read.js.', async () => { if (RF.DriveBench) { const m = await RF.DriveBench.save(); stateMsg.textContent = m; } }, 'save benchmark');
    // BEN: a device name for the results file (Safari hides the phone model). Remembered per browser; empty = not recorded.
    const benchDev = E('input', { type: 'text', 'data-anim': 'bench-device', 'aria-label': 'Device name for benchmark files', placeholder: 'device name', title: 'Device name written into benchmark files (Safari does not reveal the phone model). Remembered on this device.', size: '14', maxlength: '40' });
    try { benchDev.value = localStorage.getItem('flux/benchDevice') || ''; } catch (e) { /* no storage */ }
    benchDev.addEventListener('change', () => { try { localStorage.setItem('flux/benchDevice', benchDev.value.trim()); } catch (e) { /* no storage */ } });
    bar.append(benchDev);
    btn('scene-details', 'Live numbers about the scene in a small panel: own car, oncoming traffic, glare, hazards, range and lamp. Refreshes about 4 times a second; off costs nothing.', () => setDV(ui, 'sceneDetails', !info().o.sceneDetails), 'Scene details');
    btn('dynamic-resolution', 'Reduce trace/render dimensions when frames exceed the target; restore slowly with headroom. Off restores full resolution. pinSS freezes scale.', () => setDV(ui, 'dynamicResolution', !info().o.dynamicResolution), 'dynamic resolution');
    // the resolution ceiling: the sim width every scene and mode may use (the canvas stays css x dpr). Dynamic resolution steps down from it.
    const resSel = E('select', { 'data-anim': 'resolution', 'aria-label': 'Resolution ceiling', title: 'Simulated image width ceiling, the same for every scene and mode: Tiny 360, Small 480, Low 640, Medium 960, High 1600, Ultra 2560, Native up to the canvas width (3840 max). Dynamic resolution steps down from this.' });
    for (const [value, label] of [['tiny', 'Tiny 360'], ['small', 'Small 480'], ['low', 'Low 640'], ['medium', 'Medium 960'], ['high', 'High 1600'], ['ultra', 'Ultra 2560'], ['native', 'Native (canvas, max 3840)']]) resSel.append(E('option', { value }, label));
    resSel.addEventListener('change', () => setDV(ui, 'simCeiling', resSel.value)); bar.append(resSel);
    const minFps = E('select', { 'data-anim': 'min-fps', 'aria-label': 'Minimum frame rate for dynamic resolution', title: 'Dynamic resolution: step the scale down to hold this many frames per second, back up with headroom' });
    for (const fps of MIN_FPS) minFps.append(E('option', { value: String(fps) }, 'min ' + fps + ' fps'));
    minFps.addEventListener('change', () => { const f = fpsSettings({ minFps: +minFps.value }); setDV(ui, 'frameTargetMs', f.frameTargetMs); setDV(ui, 'minFps', f.minFps); }); bar.append(minFps);
    const qg = E('select', { 'data-anim': 'quality-governor', 'aria-label': 'Quality governor', title: 'Quality governor (3-P): when frames run slower than the min-fps target, shed the most expensive per-frame features step by step (near-lamp sub-passes, supersampling, cone pass, shadow softening and count, blurs, sheen, shadow-map size), restoring them with headroom as frames recover. The shed values are applied per frame and restored afterwards; your own settings are untouched. Off (default) changes nothing.' });
    for (const [value, label] of [['off', 'quality governor: off'], ['on', 'quality governor: on']]) qg.append(E('option', { value }, label));
    qg.addEventListener('change', () => setDV(ui, 'qualityGovernor', qg.value)); bar.append(qg);
    const fc = E('select', { 'data-anim': 'fps-cap', 'aria-label': 'Frame rate cap', title: 'Draw only every 2nd, 3rd or 4th screen refresh, or as near 60 or 30 fps as this screen can do evenly, to save battery and heat. With dynamic resolution on, the picture shrinks to hold the cap (never under about 360 wide) and far reflectors and lane lines turn sharp. Benchmarks ignore it.' }, E('option', { value: 'off' }, 'no frame cap'), ...FPS_CAPS.map((c) => E('option', { value: c }, capText(c, 0))));
    fc.addEventListener('change', () => setDV(ui, 'fpsCap', fc.value)); fc._names = () => { const r = refreshOf(V.gaps || []); for (const q of fc.options) if (q.value !== 'off') { const t = capText(q.value, r); if (q.textContent !== t) q.textContent = t; } }; fc.addEventListener('pointerdown', fc._names); fc.addEventListener('focus', fc._names); bar.append(fc);
    const rs = E('select', { 'data-anim': 'rest-when-still', 'aria-label': 'Redraw when nothing moves', title: 'Parked with nothing moving, draw 5 times a second instead of every frame, to save battery and heat. Full speed is back as soon as something moves. An oncoming car that has already passed does not count. Rain, water beside the road, the car line-up and the game always draw every frame. GPU renderer only.' });
    for (const [value, label] of [['off', 'when nothing moves: keep redrawing'], ['on', 'when nothing moves: rest']]) rs.append(E('option', { value }, label));
    rs.addEventListener('change', () => setDV(ui, 'restWhenStill', rs.value)); bar.append(rs);
    const ld = E('select', { 'data-anim': 'distance-lod', 'aria-label': 'Distance LOD', title: 'Distance LOD (3-LOD): cap the distance-detail knobs (halo range, air-scatter range, traffic range, scatter culling) to a fixed profile — low/medium/high. Your own lower settings always win; off (default) changes nothing.' });
    for (const [value, label] of [['off', 'distance LOD: off'], ['low', 'distance LOD: low'], ['medium', 'distance LOD: medium'], ['high', 'distance LOD: high']]) ld.append(E('option', { value }, label));
    ld.addEventListener('change', () => { V.lodOver = null; setDV(ui, 'distanceLod', ld.value); }); bar.append(ld);   // B1+B8: a new LOD level lowers all the knobs again
    const hs = E('select', { 'data-anim': 'heat-shimmer', 'aria-label': 'Heat shimmer', title: 'Heat shimmer (GPU only): grazing-angle wobble of the far road, scrolling with time. low/high = amplitude. Night scenes are dark up there, so expect little; dusk/dawn shows it. Off (default) = shipped shader, byte-identical.' });
    for (const [value, label] of [['off', 'heat shimmer: off'], ['low', 'heat shimmer: low'], ['high', 'heat shimmer: high']]) hs.append(E('option', { value }, label));
    hs.addEventListener('change', () => setDV(ui, 'heatShimmer', hs.value)); bar.append(hs);
    V.fpsLab = E('output', { class: 'drive-fps', 'data-anim': 'fps-readout', 'aria-live': 'off', hidden: '' });
    V.dimLab = E('div', { class: 'drive-dim', 'data-anim': 'eye-meter-view', role: 'img', hidden: '' }, E('span', { class: 'drive-dim-bar' }, E('i')), E('b')); 
    V.perfLab = E('output', { class: 'drive-perf', 'data-anim': 'perf-readout', 'aria-live': 'off', hidden: '' });
    btn('tile-cache', 'Reuse beam-lit ground samples across route tiles. Moving markings, grain and street lights still update each frame. Animation with tiles only.', () => setDV(ui, 'tileCache', !info().o.tileCache), 'cache ground');
    const lamps = E('select', { 'data-anim': 'street-lamps', 'aria-label': 'Street lamps on urban tiles', title: 'Downward point lights, diffuse illumination without shadows; approximate sodium / LED colour, not measured fixture photometry' });
    for (const [value, label] of [['off', 'street lamps off'], ['sodium', 'sodium ~2000 K'], ['led', 'LED ~4000 K'], ['mercury', 'mercury, blue-green']]) lamps.append(E('option', { value }, label));
    lamps.addEventListener('change', () => setDV(ui, 'streetLamps', lamps.value)); bar.append(lamps);
    // PED-CLOTHING-MODES: the pedestrian clothing mode (none | mix | small | vest), applied in RF.Drive.kit's person(); the option lives in the More panel.
    const refl = E('select', { 'data-anim': 'reflective-clothing', 'aria-label': 'Reflective clothing on pedestrians', title: 'Pedestrian clothing. None: no vests, no strips. Mix: the scene\'s own vests, plus tape strips and shoe reflectors on a seeded half of the others. Small strips: no vests, every walker has strips and shoe reflectors. Full vest: every walker wears the vest. Clothing colours are shuffled in every mode.' });
    for (const [value, label] of [['none', 'clothing: none'], ['mix', 'clothing: mix'], ['small', 'clothing: small strips'], ['vest', 'clothing: full vest']]) refl.append(E('option', { value }, label));
    refl.addEventListener('change', () => setDV(ui, 'reflectiveClothing', refl.value));
    V.reflSel = refl; (ui.driveExtras || bar).append(refl);   // in the More panel: a control in the toolbar changed the picture (measured, see the report)
    // ambient light: moved here from the sidebar's Road section (drive only; the Spec view never reads it). Light from the sky on diffuse surfaces, besides the lamps; None judges the beam alone
    const ambient = E('select', { 'data-anim': 'ambient', 'aria-label': 'Ambient light', title: 'Light on diffuse surfaces from the sky, besides the lamps. None judges the beam alone.' });
    for (const [value, label] of [['0', 'ambient: none (headlamp only)'], ['0.2', 'ambient: full moon 0.2 lx'], ['5', 'ambient: dusk 5 lx'], ['10000', 'ambient: noon 10 klx (testing)']]) ambient.append(E('option', { value }, label));
    ambient.addEventListener('change', () => setDV(ui, 'ambient', +ambient.value)); bar.append(ambient);
    // trees-road (11-29): how far trees stay 3D before they cross-fade to cards (140 = as shipped)
    const treeDist = E('select', { 'data-anim': 'tree-dist', 'aria-label': '3D trees within', title: 'Trees nearer than this are 3D, further ones flat cards (an 8 m cross-fade). Nearer = cheaper. GPU renderer with detailed models or leafy foliage.' });
    for (const v of [140, 90, 60, 45, 30, 20, 1]) treeDist.append(E('option', { value: String(v) }, v === 1 ? '3D trees: none' : '3D trees: ' + v + ' m'));
    treeDist.addEventListener('change', () => setDV(ui, 'treeDist', +treeDist.value)); bar.append(treeDist);
    const treeVerge = E('select', { 'data-anim': 'tree-verge', 'aria-label': '3D trees beside the road', title: '3D roads only (mountain pass, endless 3D road). Only trees this close to the shoulder are 3D; the ones set back are flat cards of the same tree at any distance. Cheaper in a forest. Cards cast no shadows.' });
    for (const v of [0, 3, 5, 10, 20]) treeVerge.append(E('option', { value: String(v) }, v ? '3D trees: within ' + v + ' m of the shoulder' : '3D trees: any distance from the road'));
    treeVerge.addEventListener('change', () => setDV(ui, 'treeVerge', +treeVerge.value)); bar.append(treeVerge);
    const cardBlend = E('button', { type: 'button', class: 'toggle', 'data-anim': 'card-blend', 'aria-pressed': 'false', title: 'With mesh trees and card far trees: a flat tree turns smoothly towards you and changes gradually from one of its 8 pictures to the next, instead of jumping.' }, 'smooth tree cards');
    cardBlend.addEventListener('click', () => setDV(ui, 'cardBlend', ui.dvOpts.cardBlend === 'on' ? 'off' : 'on')); bar.append(cardBlend);
    const underCards = E('select', { 'data-anim': 'under-cards', 'aria-label': 'Plant cards past', title: 'Natural undergrowth: plants behind the front row (spread) are always flat cards, front-row plants past this distance too (a 4 m cross-fade). Off = all 3D.' });
    for (const v of [0, 90, 60, 45, 30, 20, 1]) underCards.append(E('option', { value: String(v) }, v === 1 ? 'plant cards: all' : v ? 'plant cards: past ' + v + ' m' : 'plant cards: off'));
    underCards.addEventListener('change', () => setDV(ui, 'underCards', +underCards.value)); bar.append(underCards);
    V.tileLab = E('span', { class: 'anim-speed', 'data-anim': 'tile-status', 'aria-live': 'off' }); bar.append(V.tileLab);
    for (const [k, txt, title] of CLASSES) btn('c-' + k, title, () => setDV(ui, k, !info().o[k]), txt);
    // UI (10-29): one click turns on every scene-content feature (crates excepted: an obstacle, not scenery). Read off the owner's list; one save, one redraw.
    const ENABLE_ALL = { detailedModels: true, trafficLogic: true, trafficBeams: true, surfaceSheen: true, lampPitch: true, deerBehaviour: true, leafyFoliage: true, tiles: true, posts: true, signs: true, animals: true, rpm: true, powerlines: 'on' };
    btn('enable-all', 'Turn on every scene feature: detailed models, traffic logic, traffic beams, lit surface sheen, lamp pitch, deer behaviour, leafy foliage, tiles, posts, signs, deer, road studs and power lines. Crates stay as they are.', () => {
      const o = info().o; if (!o.trafficLogic) st.camera = null; if (!o.lampPitch) { st.pitch = null; st.acceleration = 0; }
      RF.SpecUI.setDVMany(ui, Object.assign({}, ENABLE_ALL));
    }, 'enable all');
    // POWERLINES (opt-in): wires between roadside poles, lit only where a beam reaches them. Off = the scene is unchanged.
    const pl = E('select', { 'data-anim': 'powerlines', 'aria-label': 'Power lines along the road', title: 'Dark wires between roadside poles. Visible only where a headlamp beam (ours or oncoming) lights them. Off: scene unchanged.' });
    for (const [value, label] of [['off', 'power lines off'], ['on', 'power lines on']]) pl.append(E('option', { value }, label));
    pl.addEventListener('change', () => setDV(ui, 'powerlines', pl.value)); bar.append(pl);
    // LBL: a slider with its name and live value, one unit (the name, slider and readout never wrap apart). fmt formats the option's value; toReal turns the slider position
    // into it (a log slider: 10^v). Returns the slider; slider._box is the unit (append, hide that), slider._show(value) refreshes the readout after a programmatic set and should be
    // given the stored value, since a log slider's position snaps to its step (0.05 sits at 10^-1.25 = 0.056) and the readout must say what is in use.
    const labelled = (input, name, fmt, toReal = (v) => v) => {
      const out = E('output', { class: 'anim-speed', 'data-anim': input.getAttribute('data-anim') + '-value', 'aria-live': 'off' });
      input._show = (real) => { out.textContent = fmt(real === undefined ? toReal(+input.value) : +real); };
      input.addEventListener('input', () => input._show());
      input._box = E('span', { class: 'drive-slider' },E('span', { class: 'anim-speed' }, name), input, out);
      return input;
    };
    const sig2 = (x) => String(+x.toPrecision(2));   // 2 significant figures, no trailing zeros (0.0001, 0.056, 18)
    // POWERLINES: wire albedo, a tuning value (see registry powerlineReflectance). Shown with the power lines control; the registry hides it while power lines are off.
    const pr = labelled(E('input', { type: 'range', min: 0.02, max: 0.6, step: 0.01, 'data-anim': 'powerline-reflectance', 'aria-label': 'Wire reflectance', title: 'Wire reflectance (tuning, not measured): how much light a power wire scatters. Only with power lines on.' }), 'wire reflectance', (v) => v.toFixed(2));
    pr.addEventListener('change', () => setDV(ui, 'powerlineReflectance', +pr.value)); bar.append(pr._box);
    // PROTOTYPE meshTrees: forest tree count multiplier (traced or mesh, so the two can be compared)
    const mtr = labelled(E('input', { type: 'range', min: 1, max: 8, step: 0.5, 'data-anim': 'mesh-tree-rate', 'aria-label': 'Tree density', title: 'Multiplies how many trees stand along the road: forest scene, mountain pass and the endless 3D road (1 = unchanged). Trees past the near-tree limit (128) become far cards.' }), 'tree density', (v) => v + '×'); mtr.addEventListener('change', () => setDV(ui, 'meshTreeRate', +mtr.value)); bar.append(mtr._box);
    // PROTOTYPE controls (12-02): presets and one cycling button per prototype option (Prototype trees group, Scene tab)
    { const PRE = { today: { meshTrees: false, meshFar: 'traced', meshHoles: 'off', meshDetail: 'off', meshUnder: false, lampShadows: 'off' },
        mesh: { meshTrees: true, meshFar: 'traced', meshHoles: 'off', meshDetail: 'off', meshUnder: false, lampShadows: 'off' },
        everything: { meshTrees: true, meshFar: 'card', meshHoles: 'prepass', meshDetail: 'lod', meshUnder: true, lampShadows: '4' } };
      // mesh and everything need natural trees with leafy foliage (the mesh trees replace those); they switch them on
      const preset = (k) => () => { const o = info().o; if (k !== 'today') { if (!o.leafyFoliage && !o.detailedModels) setDV(ui, 'leafyFoliage', true); if (o.treeStyle !== 'natural') setDV(ui, 'treeStyle', 'natural'); } for (const [key, v] of Object.entries(PRE[k])) setDV(ui, key, v); };
      btn('proto-today', 'PROTOTYPE preset: today\'s traced trees and undergrowth (every prototype off).', preset('today'), 'trees: today');
      btn('proto-mesh', 'PROTOTYPE preset: near trees as plain mesh trees, everything else as today. Turns on natural trees and leafy foliage if off.', preset('mesh'), 'trees: mesh');
      btn('proto-everything', 'PROTOTYPE preset: mesh trees + flat far cards + leaf holes (depth first) + detailed oaks and pines (full detail within the radius) + mesh undergrowth + 4 street lamp shadow maps. Turns on natural trees and leafy foliage if off; undergrowth itself stays your setting.', preset('everything'), 'trees: everything');
      const cyc = (name, key, values, label, title) => btn(name, 'PROTOTYPE: ' + title + ' Tap to cycle: ' + values.join(' / ') + '.', () => { const v = info().o[key], i = values.indexOf(v === undefined ? values[0] : v); setDV(ui, key, values[(i + 1) % values.length]); }, label);
      cyc('proto-far', 'meshFar', ['traced', 'card', 'lowmesh'], 'far trees', 'how trees past the 3D distance draw (needs mesh trees).');
      cyc('proto-holes', 'meshHoles', ['off', 'prepass', 'discard'], 'leaf holes', 'cut-outs in the leaves of mesh trees and far cards; prepass = depth drawn first (needs mesh trees).');
      cyc('proto-detail', 'meshDetail', ['off', 'lod', 'full'], 'detailed trees', 'ez-tree oaks and pines; lod = full detail within the radius slider (needs mesh trees).');
      cyc('proto-under', 'meshUnder', [false, true], 'mesh undergrowth', 'grass blades, ferns, leaf-card bushes as meshes (needs mesh trees and undergrowth on).');
      cyc('proto-lamps', 'lampShadows', ['off', '2', '4', '8'], 'lamp shadows', 'shadow maps for the nearest street lamps; mesh trees and plants cast (needs mesh trees).');
      cyc('proto-rail', 'meshRail', [false, true], 'mesh guardrail', 'the mountain pass guardrail as a mesh (W-beam, spacers, posts, bolts, the odd dent; US or EU style with the US / ECE flag); casts into car and lamp shadow maps.');
      cyc('proto-lampmesh', 'meshLamps', [false, true], 'mesh lamp poles', 'street-lamp poles as meshes (tapered pole, curved arm, cobra-head housing); the lens stays traced.');
      cyc('proto-signmesh', 'meshSigns', [false, true], 'mesh signs', 'the mountain pass warning signs as meshes (US diamond / EU triangle, curve arrow for the next bend).');
      cyc('proto-delinmesh', 'meshDelineators', [false, true], 'mesh delineators', 'the mountain pass delineators as meshes, spaced by the MUTCD (US) or German defaults (EU); with the mesh guardrail, its reflectors move onto brackets above the beam.');
      cyc('proto-plmesh', 'meshPowerlines', [false, true], 'mesh power lines', 'power lines as meshes: utility poles, three conductors drawn with phone-wire anti-aliasing (needs power lines on).');
      cyc('proto-actormesh', 'meshActors', [false, true], 'mesh deer and people', 'deer and people as smooth meshes over the same moving skeleton; the deer\'s eyes stay traced.');
      cyc('proto-terrain', 'terrainDetail', [false, true], 'terrain detail', 'the mountain pass hillsides: slopes and benches that vary along the road, rock on the steep parts, grass, shrubs and trees on the flatter ones, wide verges and overlooks.'); }
    // PROTOTYPE meshDetail: how far out near trees draw at full detail (lod mode)
    const mdn = labelled(E('input', { type: 'range', min: 0, max: 140, step: 5, 'data-anim': 'mesh-detail-near', 'aria-label': 'Full-detail tree radius', title: 'PROTOTYPE: with detailed trees in lod mode, trees nearer than this draw at full detail, the rest at middle detail (half the leaf cards).' }), 'full-detail trees within', (v) => v + ' m'); mdn.addEventListener('change', () => setDV(ui, 'meshDetailNear', +mdn.value)); bar.append(mdn._box);
    // random scenery: the seed (same seed = same road), how dense, and the US centre line (double solid yellow, or the broken line of a passing zone)
    const sd = E('input', { type: 'number', min: 0, max: 99999, step: 1, 'data-anim': 'seed', 'aria-label': 'Scenery seed', title: 'Seed of the random scenery: the same number gives the same road', class: 'anim-seed' }); sd.addEventListener('change', () => setDV(ui, 'seed', Math.max(0, Math.min(99999, Math.round(+sd.value || 0)))));
    const dice = btn('dice', 'A new random seed', () => setDV(ui, 'seed', (Date.now() * 2654435761 >>> 0) % 100000), '⚄');
    const dn = labelled(E('input', { type: 'range', min: 0.5, max: 6, step: 0.5, 'data-anim': 'density', 'aria-label': 'Scenery density', title: 'How much roadside scenery (1 = about the fixed scenery)' }), 'scenery density', (v) => v + '×'); dn.addEventListener('change', () => setDV(ui, 'density', +dn.value));
    btn('cline', 'US roads: centre line double solid yellow (no passing) or one broken yellow line (passing zone: 3 m line, 9 m gap)', () => setDV(ui, 'cline', info().o.cline === 'broken' ? 'solid' : 'broken'), 'centre');
    bar.append(sd, dice, dn._box);
    const td = labelled(E('input', { type: 'range', min: 0, max: 3, step: 0.5, 'data-anim': 'traffic-density', 'aria-label': 'Traffic density', title: 'Cars per 300 m in each enabled lane. Traffic logic off: oncoming 50 km/h, preceding 40 km/h. On: IDM speeds and signals.' }), 'traffic density', (v) => v + ' cars / 300 m'); td.addEventListener('change', () => setDV(ui, 'trafficDensity', +td.value));
    const susp = E('select', { 'data-anim': 'suspension', 'aria-label': 'Suspension', title: 'Our car on springs, 3D road only: the body rises and settles over bumps, leans in bends, dips under braking, and steering builds up instead of starting at once. The headlamps move with the body. Off = the car is fixed to the road.' });
    for (const [value, label] of [['off', 'suspension: off'], ['soft', 'suspension: soft'], ['firm', 'suspension: firm']]) susp.append(E('option', { value }, label));
    susp.addEventListener('change', () => setDV(ui, 'suspension', susp.value)); bar.append(susp);
    V.flashLab = E('span', { class: 'anim-speed', 'data-anim': 'flashes' });
    // traffic range: how far away traffic cars are drawn. Pop-in happens at this edge. Lamps, scenery and pedestrians keep CULL (230 m).
    const trRange = E('select', { 'data-anim': 'traffic-range', 'aria-label': 'Traffic range', title: 'How far away traffic cars are drawn. Cars pop in at the edge of this range. Street lamps, scenery and pedestrians keep their own 230 m range.' });
    for (const m of TRAFFIC_RANGES) trRange.append(E('option', { value: m }, m + ' m'));
    trRange.addEventListener('change', () => setDV(ui, 'trafficRange', +trRange.value)); bar.append(trRange);
    // TL2: how far the road light from other cars reaches (it fades out toward this range, so nothing pops), and how many nearest cars cast it.
    const lrRange = E('select', { 'data-anim': 'traffic-light-range', 'aria-label': 'Traffic light range', title: 'How far the road light from other cars reaches. It fades out smoothly toward the edge, so nothing pops. Larger costs more frame time. As far as cars spawn = the traffic range above.' });
    for (const [v, t] of [['150', 'light 150 m'], ['160', 'light 160 m'], ['250', 'light 250 m'], ['400', 'light 400 m'], ['cars', 'light as far as cars spawn']]) lrRange.append(E('option', { value: v }, t));
    lrRange.addEventListener('change', () => setDV(ui, 'trafficLightRange', lrRange.value)); bar.append(lrRange);
    const lrCars = E('select', { 'data-anim': 'traffic-nearest', 'aria-label': 'Nearest cars with traffic light', title: 'How many of the nearest cars cast road light. Each car has two lamps. 16 and 32 cost more frame time.' });
    for (const n of ['8', '16', '32']) lrCars.append(E('option', { value: n }, 'nearest ' + n + ' cars'));
    lrCars.addEventListener('change', () => setDV(ui, 'trafficNearest', lrCars.value)); bar.append(lrCars);
    // BT: the traffic beam shuffle, and a checklist of the saved low beams that may be used in traffic (all ticked by default)
    V.shuf = E('select', { 'data-anim': 'traffic-shuffle', 'aria-label': 'Traffic beams', title: SHUFFLE_TIP });
    V.shuf.append(E('option', { value: 'off' }, 'traffic beams: built-in'), E('option', { value: 'library' }, 'traffic beams: library shuffle'), ...[['sealed', 'sealed beam'], ['halogen', 'halogen and early HID'], ['modern', 'modern']].map(([v, n]) => E('option', { value: v }, 'traffic beams: ' + n + ' era')));
    V.shuf.addEventListener('change', () => setDV(ui, 'trafficShuffle', V.shuf.value));
    V.trafficList = E('details', { class: 'beam-manager', 'data-anim': 'traffic-beam-list' }, E('summary', {}, 'use in traffic'));
    V.trafficList.addEventListener('change', () => setDV(ui, 'trafficOutIds', [...V.trafficList.querySelectorAll('input[type=checkbox]')].filter(c => !c.checked).map(c => c.dataset.id)));
    bar.append(V.shuf, V.trafficList);
    // SF2 gain: log-scale slider (2^v, 0.25 to 4). Table lookup only; never rebuilds the table.
    const gs = labelled(E('input', { type: 'range', min: -2, max: 2, step: 0.25, 'data-anim': 'scatter-gain', 'aria-label': 'Air beam gain (table mode)', title: 'Multiplies the table lookup (air beam table mode only). 1 = as computed; log scale, 0.25 to 4. Does not rebuild the table.' }), 'air beam gain', (g) => '×' + sig2(g), (v) => Math.pow(2, v));
    gs.addEventListener('change', () => setDV(ui, 'scatterGain', Math.pow(2, +gs.value)));
    bar.append(td._box, V.flashLab);
    (ui.airAdvBody || bar).append(gs._box); V.scatGainEl = gs;   // OHQ (10-29): the air beam gain sits in the advanced air beam group (was the advanced halo group, HDX7) (same element, same id-less data-anim)
    // SC fast culling threshold: log-scale slider (10^v, 1e-4 to 100). Read only in fast mode; the frame uses it every build, nothing to rebuild.
    const ce = labelled(E('input', { type: 'range', min: -4, max: 2, step: 0.25, 'data-anim': 'scatter-cull-eps', 'aria-label': 'Oncoming in-scatter culling threshold (fast mode)', title: 'Fast culling only: a lamp stops lighting air where its best case in-scatter per metre of ray is under this. Log scale, 1e-4 to 100; higher culls more and changes the picture more.' }), 'fast cull threshold', sig2, (v) => Math.pow(10, v));
    ce.addEventListener('change', () => setDV(ui, 'scatterCullEps', Math.pow(10, +ce.value)));
    (ui.haloAdvBody || bar).append(ce._box); V.cullEpsEl = ce;
    // SR scatter range: linear slider, 50 to 400 m, in the advanced air beam group. Our own air beam reads it; the oncoming scatter has its own range (haloRange, 0 = follow this).
    const rg = labelled(E('input', { type: 'range', min: 50, max: 400, step: 5, 'data-anim': 'scatter-range', 'aria-label': 'Air beam range (m)', title: 'How far our own air beam glows, in metres: its in-scatter sums, table and the sky. The oncoming headlamp scatter follows it only when its own range is set to same as air beam. 120 is the old fixed value.' }), 'air beam range', (v) => v + ' m');
    rg.addEventListener('change', () => setDV(ui, 'scatterRange', +rg.value));
    (ui.airAdvBody || bar).append(rg._box); V.rangeEl = rg;
    // IL: the noise of halo sampling 'jittered' (0 = plain interleaved offsets, 1 = the whole quarter-step); shown only in jittered mode.
    const ja = labelled(E('input', { type: 'range', min: 0, max: 1, step: 0.05, 'data-anim': 'halo-jitter-amount', 'aria-label': 'Scatter jitter amount', title: 'How much random offset jittered scatter sampling adds inside each sample slot: 0 is the plain interleaved pattern, 1 the whole slot. More breaks up beads into finer grain.' }), 'jitter amount', (v) => (+v).toFixed(2));
    ja.addEventListener('change', () => setDV(ui, 'haloJitterAmount', +ja.value));
    (ui.haloOldBody || bar).append(ja._box); V.jitAmtEl = ja;
    // CP: the angle above which an oncoming lamp moves from the halo table to the cone pass (deg between its beam axis and the line to our eye; 0 = always). Shown with the cone pass on.
    const ca = labelled(E('input', { type: 'range', min: 0, max: 90, step: 1, 'data-anim': 'halo-cone-angle', 'aria-label': 'Cone pass angle (deg)', title: 'An oncoming lamp whose beam we see at more than this angle off its axis is drawn by the cone pass instead of the scatter table (faded in over 15 degrees). 0: the nearest lamps always use the cone pass.' }), 'cone pass angle', (v) => v + '°');
    ca.addEventListener('change', () => setDV(ui, 'haloConeAngle', +ca.value));
    (ui.haloAdvBody || bar).append(ca._box); V.coneAngEl = ca;
    // FS: the distance past which far lamp stagger takes a car (m). Shown with the stagger on.
    const ff = labelled(E('input', { type: 'range', min: 20, max: 150, step: 5, 'data-anim': 'halo-far-from', 'aria-label': 'Far lamp stagger from (m)', title: 'Oncoming cars farther than this are drawn in staggered groups (one group a frame); nearer cars are drawn every frame. Lower = more cars staggered, cheaper, more lag visible.' }), 'far stagger from', (v) => v + ' m');
    ff.addEventListener('change', () => setDV(ui, 'haloFarFrom', +ff.value));
    (ui.haloOldBody || bar).append(ff._box); V.farFromEl = ff;
    // GLARE MODEL (hdr-spike port, 11-27): one select (current / perceptual / cie146 / custom) and every knob of RF.Options.GLARE_PARAMS,
    // built from that table, in one box (.drive-gm) that the layout puts in Lighting > Glare. A preset writes its bundle; moving a knob makes the model custom.
    {
      const Opt = RF.Options, box = E('div', { class: 'drive-gm' });
      const gsel = E('select', { 'data-anim': 'glareModel', 'aria-label': 'Glare model', title: 'current: the drive\'s glare as before. perceptual: small core, fixed-size starburst, Moffat scatter tail, no glowing veil disc (Anya\'s spike tune). cie146: the CIE 146 general veil with age and eye pigment. custom: your knobs. Needs glare on. Drawn by the WebGL compositor (with either ground renderer); the no-WebGL2 fallback and the CPU still ignore it.' },
        ...['current', 'perceptual', 'cie146', 'custom'].map((v) => E('option', { value: v }, v)));
      gsel.addEventListener('change', () => { const v = gsel.value; setDV(ui, 'glareModel', v); for (const [k, x] of Object.entries(Opt.GLARE_MODELS[v] || {})) setDV(ui, k, x); });
      V.gmNote = E('span', { class: 'anim-speed', 'data-anim': 'glareModel-note' });
      box.append(E('span', { class: 'drive-slider' }, E('span', { class: 'anim-speed' }, 'glare model'), gsel), V.gmNote);
      const knobs = E('div', { class: 'drive-gm-knobs' }), touched = (id) => { if (!/^hdr/.test(id) && Opt.glareModelOf(ui.dvOpts || {}) !== 'custom') setDV(ui, 'glareModel', 'custom'); };   // the HDR knobs are display, not model: they keep the preset
      V.gmEls = [];
      for (const pm of Opt.GLARE_PARAMS) {
        let el;
        if (pm.type === 'bool') {
          el = E('button', { type: 'button', class: 'toggle', 'data-anim': pm.id, 'aria-pressed': 'false', title: pm.title }, pm.label);
          el.addEventListener('click', () => { const cur = Opt.glareParamsOf(ui.dvOpts || {})[pm.id]; touched(pm.id); setDV(ui, pm.id, !cur); });
          el._box = el;
        } else if (pm.type === 'enum') {
          el = E('select', { 'data-anim': pm.id, 'aria-label': pm.label, title: pm.title }, ...pm.values.map((v) => E('option', { value: v }, v)));
          el.addEventListener('change', () => { touched(pm.id); setDV(ui, pm.id, el.value); });
          el._box = E('span', { class: 'drive-slider' }, E('span', { class: 'anim-speed' }, pm.label), el);
        } else {
          const lg = !!pm.log, toReal = (v) => (lg ? Math.pow(10, v) : v), fmt = (v) => String(+(+v).toPrecision(3)) + (pm.unit || '');
          el = labelled(E('input', { type: 'range', min: lg ? Math.log10(pm.min) : pm.min, max: lg ? Math.log10(pm.max) : pm.max, step: lg ? 0.01 : pm.step, 'data-anim': pm.id, 'aria-label': pm.label, title: pm.title }), pm.label, fmt, toReal);
          el.addEventListener('change', () => { touched(pm.id); setDV(ui, pm.id, lg ? +toReal(+el.value).toPrecision(3) : +el.value); });
          el._toSlider = (v) => String(lg ? Math.log10(v) : v);
        }
        el._pm = pm; V.gmEls.push(el); knobs.append(el._box);
      }
      box.append(knobs); V.gmKnobs = knobs; V.gmSel = gsel; bar.append(box);
    }
    btn('reset-flashes', 'Start the count again (each driver counts once above 1 lx at their eye)', () => { V.flash = flashState(); V.flashLab.textContent = 'oncoming drivers above 1 lx: 0'; }, 'reset count');
    // BA2 own beams: the low beam (our design, or a saved low beam; a saved LOW beam also changes symmetric-mode traffic) and
    // the high beam (generic, or a saved high beam that replaces the generic one when the high switch is on).
    const ownLow = E('select', { 'data-anim': 'own-low', 'aria-label': 'Own low beam', title: 'Our low beam: our design, or a saved low beam from the library. A saved LOW beam also changes symmetric-mode traffic, since oncoming cars carry our low table.' });
    const ownHigh = E('select', { 'data-anim': 'own-high', 'aria-label': 'Own high beam', title: 'Our high beam when the high switch is on: the generic high beam, or a saved high beam from the library (it is added to our low beam).' });
    const renderTrafficList = () => {
      const o = info() ? info().o : ui.dvOpts || {}, out = Array.isArray(o.trafficOutIds) ? o.trafficOutIds : [];   // the list can be built before the first picture
      V.trafficList.replaceChildren(E('summary', {}, 'use in traffic'), ...trafficItems().filter(e => e.beamKind === 'low').map(e => E('label', {}, E('input', { type: 'checkbox', ...(out.includes(e.id) ? {} : { checked: '' }), 'data-id': e.id }), ' ' + beamLabel(e))));
    };
    const fillOwn = () => {
      const keep = { l: info() && info().o.ownLow, h: info() && info().o.ownHigh }, lo = libFind(keep.l, 'low'), hi = libFind(keep.h, 'high');
      const pendingLow = !lo && keep.l && keep.l !== 'design', pendingHigh = !hi && keep.h && keep.h !== 'generic';
      ownLow.replaceChildren(E('option', { value: 'design' }, 'our design'), ...libAll().filter(e => e.beamKind === 'low').map(e => E('option', { value: e.id }, beamLabel(e))));
      ownHigh.replaceChildren(E('option', { value: 'generic' }, 'generic high'), ...libAll().filter(e => e.beamKind === 'high').map(e => E('option', { value: e.id }, beamLabel(e))));
      const biLabel = (id) => String(id).startsWith('builtin:') ? (LIB.biState === 'unavailable' ? 'built-in beam (unavailable)' : 'built-in beam (loading...)') : 'unavailable beam: ' + id;
      if (pendingLow) ownLow.append(E('option', { value: keep.l }, biLabel(keep.l)));
      if (pendingHigh) ownHigh.append(E('option', { value: keep.h }, biLabel(keep.h)));
      if (String(keep.l || '').startsWith('builtin:') || String(keep.h || '').startsWith('builtin:')) ensureBuiltins();
      ownLow.value = lo ? keep.l : pendingLow ? keep.l : 'design';
      ownHigh.value = hi ? keep.h : pendingHigh ? keep.h : 'generic';
      if (V.beamMsg) {
        if (pendingLow || pendingHigh) V.beamMsg.textContent = 'Beam reference' + (pendingLow && pendingHigh ? 's' : '') + ' not resolved' + (pendingLow ? ': low ' + keep.l : '') + (pendingLow && pendingHigh ? '; ' : '') + (pendingHigh ? 'high ' + keep.h : '') + '.';
        else if (/^Beam reference/.test(V.beamMsg.textContent)) V.beamMsg.textContent = 'Beam reference resolved.';
      }
      renderTrafficList();
      renderManager();
    };
    ownLow.addEventListener('change', () => setDV(ui, 'ownLow', ownLow.value)); ownHigh.addEventListener('change', () => setDV(ui, 'ownHigh', ownHigh.value));
    for (const sel of [ownLow, ownHigh]) { sel.addEventListener('mousedown', ensureBuiltins); sel.addEventListener('focus', ensureBuiltins); }
    const fileIn = E('input', { type: 'file', accept: '.json,application/json', 'data-anim': 'beam-file', 'aria-label': 'Import beam file (single beam or bundle)', hidden: '' });
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files && fileIn.files[0]; fileIn.value = ''; if (!f) return;
      try { libAdd(RF.Beams.readFile(JSON.parse(await fileToText(f))).map(gridBeam)); fillOwn(); }
      catch (e) { LIB.msg = 'Import failed: ' + (e && e.message ? e.message : e); }
      V.beamMsg.textContent = LIB.msg;
    });
    V.beamMsg = E('span', { class: 'anim-speed', 'data-anim': 'beam-status', 'aria-live': 'polite' });
    // BB1: the name is typed here (empty = the default shown as the placeholder); a name already taken gets a counter
    const nameIn = E('input', { type: 'text', maxlength: '80', 'data-anim': 'beam-name', 'aria-label': 'Name for the beam to save', title: 'Name for the beam you save. Empty uses the default shown. A name already in the library gets a number added.', placeholder: 'our design' });
    V.nameIn = nameIn; bar.append(nameIn);
    // BI2: the grid a saved design is stored on. 0.25 deg is the default (flux within 0.0 %, peak within 1.6 %, test points about 1 %
    // of the solved table); imported files keep their own grid unless this select is changed by hand
    const gridSel = E('select', { 'data-anim': 'save-grid', 'aria-label': 'Grid of the beam to save', title: 'Grid of a saved design. As solved keeps the full table. 0.25 deg is the default. Imported files keep their own grid unless you change this.' },
      E('option', { value: 'solved' }, 'as solved'), E('option', { value: '0.25' }, '0.25 deg'), E('option', { value: '0.5' }, '0.5 deg'));
    gridSel.value = '0.25';
    gridSel.addEventListener('change', () => { gridSel.dataset.touched = '1'; });
    bar.append(gridSel);
    // an imported beam takes the grid picked here only once the select has been changed by hand
    const gridBeam = (b) => (gridSel.dataset.touched === '1' ? RF.Beams.fromLut(gridTo(RF.Beams.toLut(b), +gridSel.value), { name: b.name, beamKind: b.beamKind, conv: b.conv, colour: b.colour }) : b);
    btn('save-design', 'Save our design as a beam in the library (a low beam, with the design\'s convention)', () => {
      const I = info(), name = RF.Beams.uniqueName(nameIn.value || beamDefaultName(I), libLoad().map(e => e.name));
      libAdd([RF.Beams.fromLut(gridTo(I.lut(), +gridSel.value), { name, beamKind: 'low', conv: I.conv || 'A', colour: sourceColour(I) })]); nameIn.value = ''; fillOwn(); V.beamMsg.textContent = LIB.msg;
    }, 'save design');
    btn('import-beam', 'Import a beam file: one beam, or a bundle of several. Beams join the library.', () => fileIn.click(), 'import');
    btn('export-beams', 'Download the library as a beam file: one beam, or a bundle when there are several', () => {
      const items = libLoad(); if (!items.length) { V.beamMsg.textContent = 'The library is empty: save a design or import a file first.'; return; }
      const parsed = items.map(e => RF.Beams.fromLut(e.lut, { name: e.name, beamKind: e.beamKind, conv: e.conv, colour: e.colour || undefined }));
      const obj = parsed.length === 1 ? RF.Beams.serialise(parsed[0]) : RF.Beams.bundle(parsed, { name: 'beam library' });
      downloadBeams(obj, parsed.length === 1 ? 'beam.json' : 'beams.json'); V.beamMsg.textContent = 'Downloaded ' + parsed.length + ' beam' + (parsed.length === 1 ? '' : 's') + '.';
    }, 'export');
    V.fillOwn = () => { fillOwn(); V.libVer = LIB.ver; }; V.fillOwn();
    bar.append(E('span', { class: 'anim-speed', 'data-dl': 'beam-label' }, 'beam'), ownLow, ownHigh, fileIn, V.beamMsg);
    // BB2 library manager: one row per saved beam (rename, delete), and clear all (two clicks)
    V.setOwn = (k, v) => setDV(ui, k, v);
    V.mgr = E('details', { class: 'beam-manager', 'data-anim': 'beam-manager', style: 'flex-basis:100%' }, E('summary', {}, 'library'));
    V.mgr.addEventListener('toggle', () => { if (V.mgr.open) ensureBuiltins(); });
    bar.append(V.mgr); renderManager();
    for (const e of bar.children) e.classList.add('dl-anim');   // UI step C: the controls the anim gating hides (play and speed sit in the strip, never hidden)
    V.bar = bar; return bar;
  }
  // BB2: the library rows. Rename and delete change the library in memory first and then the stored copy; a failed store says so.
  function renderManager() {
    const box = V.mgr; if (!box) return;
    const items = libLoad(), o = info() ? info().o : {};
    const rows = items.map((e) => {
      const nm = E('input', { type: 'text', maxlength: '80', 'data-anim': 'beam-row-name', 'aria-label': 'Name of this beam', value: e.name });
      const ren = E('button', { type: 'button', class: 'toggle', 'data-anim': 'beam-rename', title: 'Rename this beam' }, 'rename');
      ren.addEventListener('click', () => {
        const others = items.filter(x => x.id !== e.id).map(x => x.name);
        try { RF.Beams.renameIn(items, e.id, nm.value); e.name = RF.Beams.uniqueName(e.name, others); libUpdate(e, 'Renamed to "' + e.name + '".'); }
        catch (err) { LIB.msg = 'Rename failed: ' + err.message; }
        V.fillOwn(); V.beamMsg.textContent = LIB.msg;
      });
      const del = E('button', { type: 'button', class: 'toggle', 'data-anim': 'beam-delete', title: 'Remove this beam from the library' }, 'delete');
      del.addEventListener('click', () => {
        const wasLow = o.ownLow === e.id, wasHigh = o.ownHigh === e.id;
        LIB.items = RF.Beams.removeIn(items, e.id); LIB.ver++;
        if (wasLow) V.setOwn('ownLow', 'design'); if (wasHigh) V.setOwn('ownHigh', 'generic');
        const gone = 'Deleted "' + e.name + '".' + (wasLow ? ' It was the low beam in use: our design is selected now.' : '') + (wasHigh ? ' It was the high beam in use: generic high is selected now.' : '');
        libSay(gone); V.fillOwn();
        libDrop(e.id).then((stored) => { libSay(gone + (stored ? '' : ' Browser storage refused the update, so it may come back on reload.')); V.fillOwn(); });
      });
      const size = 'grid ' + e.lut.step + ' deg, ' + (e.lut.nh * e.lut.step).toFixed(0) + ' x ' + (e.lut.nv * e.lut.step).toFixed(0) + ' deg, ' + (e.lut.data.byteLength / 1e6).toFixed(2) + ' MB';
      const cl = RF.Beams.colourLabel(e.colour);
      const colourCell = E('span', { class: 'anim-speed', 'data-anim': 'beam-colour' }, cl || 'colour: from current source');
      const cells = [nm, E('span', { class: 'anim-speed' }, e.beamKind), E('span', { class: 'anim-speed' }, size), colourCell, E('span', { class: 'anim-speed' }, e.persisted ? (e.coarse ? 'saved, coarse' : 'saved') : 'session'), ren, del];
      if (!(e.colour && Number.isFinite(e.colour.cct))) {   // no kelvin (none, or rgb only): a kelvin can be set here, and the tint then travels with the beam
        const kIn = E('input', { type: 'number', min: '1000', max: '20000', step: '100', placeholder: 'K', 'data-anim': 'beam-row-cct', 'aria-label': 'Colour temperature for this beam, kelvin' });
        const kBtn = E('button', { type: 'button', class: 'toggle', 'data-anim': 'beam-set-cct', title: 'Give this beam a colour temperature (1000 to 20000 K)' }, 'set K');
        kBtn.addEventListener('click', () => {
          const v = +kIn.value;
          if (!(v >= 1000 && v <= 20000)) { LIB.msg = 'Colour needs a temperature from 1000 to 20000 K.'; V.beamMsg.textContent = LIB.msg; return; }
          e.colour = { cct: v, rgb: RF.CCT.cctToRGB(v) }; LIB.ver++;
          // a beam in use is picked again, so the picture is rebuilt with its new tint (the same path a select takes)
          const cur = info() ? info().o : {};
          if (cur.ownLow === e.id) V.setOwn('ownLow', e.id);
          if (cur.ownHigh === e.id) V.setOwn('ownHigh', e.id);
          libUpdate(e, 'Set "' + e.name + '" to ' + Math.round(v) + ' K.');
          V.fillOwn(); V.beamMsg.textContent = LIB.msg;
        });
        cells.push(kIn, kBtn);
      }
      return E('div', { class: 'beam-row', 'data-id': e.id }, ...cells);
    });
    const clr = E('button', { type: 'button', class: 'toggle', 'data-anim': 'beam-clear-all', title: 'Remove every beam from the library (asks twice)' }, items.length ? (V.clearArmed ? 'confirm: remove all ' + items.length : 'clear all') : 'library empty');
    clr.disabled = !items.length;
    clr.addEventListener('click', () => {
      if (!V.clearArmed) { V.clearArmed = true; renderManager(); return; }
      V.clearArmed = false; const n = items.length; LIB.items = []; LIB.ver++;
      V.setOwn('ownLow', 'design'); V.setOwn('ownHigh', 'generic');
      const gone = 'Removed ' + n + ' beam' + (n === 1 ? '' : 's') + ' from the library; our design and generic high are selected.';
      libSay(gone); V.fillOwn();
      libDrop().then((stored) => { libSay(gone + (stored ? '' : ' Browser storage refused the update, so they may come back on reload.')); V.fillOwn(); });
    });
    const bstate = LIB.biState === 'loading' ? 'built-in samples: loading...' : LIB.biState === 'unavailable' ? 'built-in samples unavailable' : '';
    const bRows = LIB.builtins.map((e) => {
      const cp = E('button', { type: 'button', class: 'toggle', 'data-anim': 'beam-copy', title: 'Copy this built-in beam into your library (a full-resolution copy you can rename or delete)' }, 'copy to my library');
      cp.addEventListener('click', () => { libAdd([RF.Beams.fromLut(e.lut, { name: RF.Beams.uniqueName(e.name, libLoad().map(x => x.name)), beamKind: e.beamKind, conv: e.conv, colour: e.colour || undefined })]); });
      return E('div', { class: 'beam-row builtin-row', 'data-builtin': e.id },
        E('span', { class: 'anim-speed' }, e.name), E('span', { class: 'anim-speed' }, 'built-in ' + e.beamKind),
        E('span', { class: 'anim-speed' }, 'grid ' + e.lut.step + ' deg, ' + (e.lut.nh * e.lut.step).toFixed(0) + ' x ' + (e.lut.nv * e.lut.step).toFixed(0) + ' deg'),
        E('span', { class: 'anim-speed' }, RF.Beams.colourLabel(e.colour) || 'colour: from current source'), cp);
    });
    box.replaceChildren(E('summary', {}, 'library (' + items.length + ')'), ...bRows, ...(bstate ? [E('span', { class: 'anim-speed', 'data-anim': 'builtin-status' }, bstate)] : []), ...(rows.length ? rows : [E('span', { class: 'anim-speed' }, 'No saved beams yet. Save a design, or import a file.')]), E('div', { class: 'beam-row' }, clr));
    const sto = E('span', { class: 'anim-speed', 'data-anim': 'beam-storage', title: 'Clearing this site\'s data deletes the library. Export to a file is the backup.' }, 'storage: checking...');
    box.append(sto); libStorageText().then((t) => { sto.textContent = t; }, () => { sto.textContent = 'storage: unknown'; });
  }
  function flashText() { if (V.flashLab) V.flashLab.textContent = 'oncoming drivers above 1 lx: ' + (V.flash ? V.flash.n : 0); }
  function flashLabel(dist, t) {
    if (!V.flash) V.flash = flashState();
    countFlashes(V.flash, V.p, dist, t); flashText();
    speedLabel(V.ui);
    if (V.tileLab && V.src.tiles) { const tile = V.src.tiles.mountain ? RF.Touge.tile(0,Math.floor(dist/TILE_LEN)) : tileOf(V.src, Math.floor(dist / TILE_LEN)); V.tileLab.textContent = RF.Touge.plan ? RF.RoadUI.label(dist) : (V.src.tiles.mountain ? 'Mountain pass · ' + (100*RF.Touge.profile(dist).grade).toFixed(1) + '% · ' : '') + tile.kind + (['intersection', 't-junction'].includes(tile.kind) ? ' · ' + signalState(tile, t).lit : ''); }   // B5: readout uses the rendered tile V.tileLab.textContent = RF.Touge.plan ? RF.RoadUI.label(dist) : (V.src.tiles.mountain ? 'Mountain pass · ' + (100*RF.Touge.profile(dist).grade).toFixed(1) + '% · ' : '') + tile.kind + (['intersection', 't-junction'].includes(tile.kind) ? ' · ' + signalState(tile, t).lit : ''); }
  }
  function topButtons(ui, tb, setDV) {
    if (tb.querySelector('[data-game="toggle"]')) return;
    const tiles = E('button', { type: 'button', class: 'toggle', 'data-anim': 'tiles', title: 'Seeded route: straights, bends, intersections, T-junctions and lit urban sections. Off = the original constant road. Animation only; traces at 640 × 360.' }, 'tiles');
    tiles.addEventListener('click', () => setDV(ui, 'tiles', !info().o.tiles));
    const endless = E('button', { type: 'button', class: 'toggle', 'data-anim': 'endlessRoad', 'aria-pressed': 'false', title: 'Endless biome road (prototype) — ON: route tiles come from a seeded biome walk (open / forest / city / mountain, one biome per 3.2 km) with sensible chaining (no loops, switchbacks in the mountains) and per-biome lamps, traffic density, speed, deer and signs. The status line names the current biome. Needs route tiles (ON by default). OFF: the uniform tile pick, exactly as before.' }, 'endless road');
    endless.addEventListener('click', () => setDV(ui, 'endlessRoad', !info().o.endlessRoad));
    const game = E('button', { type: 'button', class: 'toggle', 'data-game': 'toggle', 'aria-pressed': 'false', title: 'Reach > uniformity: five hazards, hold Space or Brake. Game scoring, not legal advice.' }, 'Game');
    game.addEventListener('click', () => toggleGame(ui));
    ui.driveExtras.append(game);   // UI step C: the layout puts it in the top bar
    ui.driveExtras.append(tiles);
    ui.driveExtras.append(endless);   // §2-endless prototype toggle, next to tiles
    const elev = E('button', { type: 'button', class: 'toggle', 'data-anim': 'elevatedView', 'aria-pressed': 'false', title: '3D route pipeline for every scene (prototype): scenes and tile roads render through the touge route (flat scenes get height 0, so they look the same). GPU only; the CPU renderer keeps the legacy flat path. Off: legacy 2D route.' }, '3D route');
    elev.addEventListener('click', () => setDV(ui, 'elevatedView', !info().o.elevatedView));
    ui.driveExtras.append(elev);   // elevatedView toggle
    const preset = E('select', { 'data-anim': 'endlessPreset', title: 'Endless road preset (prototype) — needs route tiles + endless road + 3D route. off: the seeded biome walk as shipped. rolling-hills: gentler grades. forested-pass: pass-grade mountain blocks with guardrails and a dense forest verge.' });
    for (const v of ['off', 'rolling-hills', 'forested-pass', 'open-loop', 'forest-loop', 'city-loop', 'mountain-loop', 'switchbacks', 'highway-loop', 'gantry-loop', 'tunnel-loop', 'crossing-loop', 'layby-loop', 'fuel-loop', 'viewpoint-loop', 'sos-loop', 'picnic-loop', 'wildlife-loop', 'chainup-loop', 'culvert-loop', 'works-loop', 'toll-loop', 'vms-loop', 'custom']) preset.append(E('option', { value: v }, v));
    const pCust = E('input', { type: 'text', 'data-anim': 'endlessPresetCustom', size: 18, spellcheck: 'false', placeholder: 'custom JSON', title: 'Custom endless preset (used when the preset is "custom"): {"biome":"city"} or {"mix":{"open":0.7,"mountain":0.3},"weights":{"straight":5},"grade":[0.01,0.04],"tunnel":0.2}. Saved with the state dump like every option.' });
    pCust.addEventListener('change', () => setDV(ui, 'endlessPresetCustom', pCust.value));
    ui.driveExtras.append(pCust);   // endlessPresetCustom input
    // endless-road-v2 (harbert, part 2): the axis settings UI — each of the five axes edits as a lo/hi pair of selects
    // ('auto' + the ladder rungs: both auto = auto, lo===hi = fixed, lo<hi = auto-within; mapping in RF.EndlessAxes
    // axisPair/axisFromPair so the node test checks it) plus a curviness input. Any change serializes the whole group
    // into the endlessAxes option (JSON string; '' = all auto = the seeded walk, byte-identical OFF).
    const axWrap = E('span', { 'data-anim': 'endlessAxes', title: 'Endless road axis settings: per axis auto, a fixed rung, or an auto-within range (lo/hi), plus how strongly the walk favours curves. Empty = all auto.' });
    const AX = RF.EndlessAxes.AXES, axPairs = {};
    const axCommit = () => { const pairs = {}; for (const a of AX) pairs[a] = { lo: axPairs[a].lo.value, hi: axPairs[a].hi.value }; setDV(ui, 'endlessAxes', RF.EndlessAxes.fromUi(pairs, curv.value)); };   // curv declared below (hoisted use inside the closure is fine: change fires after build)
    for (const axis of AX) {
      axPairs[axis] = { lo: null, hi: null };
      const mk = (end) => { const s = E('select', { 'data-anim': 'endlessAxes_' + axis + end, 'aria-label': 'endless ' + axis + ' ' + end, title: 'Endless road ' + axis + ' axis, ' + (end === 'lo' ? 'lower' : 'upper') + ' bound: auto, or a rung of ' + RF.EndlessAxes.LADDERS[axis].join('/') }, E('option', { value: 'auto' }, 'auto'), ...RF.EndlessAxes.LADDERS[axis].map((r) => E('option', { value: r }, r)));
        s.addEventListener('change', axCommit); axPairs[axis][end] = s; axWrap.append(s); return s; };
      mk('lo'); mk('hi');
    }
    var curv = E('input', { type: 'number', 'data-anim': 'endlessCurviness', 'aria-label': 'endless road curviness', min: '0.25', max: '4', step: '0.05', title: 'Endless road curviness: how strongly the walk favours (>) or avoids (<) curved tiles, 0.25..4, 1 = neutral' });
    curv.addEventListener('change', axCommit);
    axWrap.append(curv);
    V.roadUI = RF.RoadUI.build(E, (k, v) => setDV(ui, k, v), () => info().o, E('div', { 'data-anim': 'free-road', class: 'look-groups' }), jumpTo); ui.driveExtras.append(V.roadUI.box);   // the endless 3D road's panel (js/drive-road-ui.js)
    ui.driveExtras.append(axWrap);   // endlessAxes axis-settings group (placed by drive-layout into the scene pane)
    preset.addEventListener('change', () => setDV(ui, 'endlessPreset', preset.value));
    ui.driveExtras.append(preset);   // endlessPreset select
    const terr = E('button', { type: 'button', class: 'toggle', 'data-anim': 'tileTerrain', 'aria-pressed': 'false', title: 'Terrain skirts on endless tile roads (opt-in, pricy): with endless road + 3D route on, the ground beyond the carriageway undulates (falloff + coarse noise). Off: the verge follows the plain grade walk.' }, 'terrain');
    terr.addEventListener('click', () => setDV(ui, 'tileTerrain', !info().o.tileTerrain));
    ui.driveExtras.append(terr);   // tileTerrain toggle
    const ml = E('button', { type: 'button', class: 'toggle', 'data-anim': 'multilaneRoad', 'aria-pressed': 'false', title: '2+2 highway on tile roads (phase 0, drive view only — the solver keeps the two-lane road): asphalt extension + median barrier + lane lines, oncoming traffic across the median, preceding traffic in the right lane. Requires tiles.' }, '2+2');
    ml.addEventListener('click', () => setDV(ui, 'multilaneRoad', !info().o.multilaneRoad));
    ui.driveExtras.append(ml);   // multilaneRoad toggle
    const tn = E('button', { type: 'button', class: 'toggle', 'data-anim': 'endlessTunnel', 'aria-pressed': 'false', title: 'Tunnel tiles on endless forest/mountain blocks (opt-in): seeded straight tiles get a dark bore with concrete portals; no street lamps inside. Requires endless road + wild.' }, 'tunnels');
    tn.addEventListener('click', () => setDV(ui, 'endlessTunnel', !info().o.endlessTunnel));
    ui.driveExtras.append(tn);   // endlessTunnel toggle
    const xg = E('button', { type: 'button', class: 'toggle', 'data-anim': 'endlessCrossing', 'aria-pressed': 'false', title: 'Level crossings on endless open-road tiles (opt-in): ballast strip, two rails, ties and crossbucks across the road. Requires endless road + wild; crossbucks behind signs.' }, 'rail x-ing');
    xg.addEventListener('click', () => setDV(ui, 'endlessCrossing', !info().o.endlessCrossing));
    ui.driveExtras.append(xg);   // endlessCrossing toggle
    const cb = E('button', { type: 'button', class: 'toggle', 'data-anim': 'cabinView', 'aria-pressed': 'false', title: 'In-cabin view (opt-in): dashboard + windshield frame over the drive render. The plain camera stays the default.' }, 'cabin');
    cb.addEventListener('click', () => setDV(ui, 'cabinView', !info().o.cabinView));
    ui.driveExtras.append(cb);   // cabinView toggle
    const dc = E('button', { type: 'button', class: 'toggle', 'data-anim': 'driftCabin', 'aria-pressed': 'false', title: 'Drift cabin (needs drift mode and the cabin view): rotate the cockpit overlay to match the car yaw, as if looking out the side window' });
    dc.addEventListener('click', () => setDV(ui, 'driftCabin', !info().o.driftCabin));
    ui.driveExtras.append(dc);   // driftCabin toggle
    const da = E('button', { type: 'button', class: 'toggle', 'data-anim': 'driftAfs', 'aria-pressed': 'false', title: 'Drift AFS (needs drift mode): aim the beam along the road instead of the nose - in a slide the beam is what tells you where you are going' });
    da.addEventListener('click', () => setDV(ui, 'driftAfs', !info().o.driftAfs));
    ui.driveExtras.append(da);   // driftAfs toggle
    const dd = E('button', { type: 'button', class: 'toggle', 'data-anim': 'driftDynamics', 'aria-pressed': 'false', title: 'Drift dynamics (needs drift mode): the opposite-lock angle ramps in over ~0.3 s instead of snapping, and is capped at 8 degrees' });
    dd.addEventListener('click', () => setDV(ui, 'driftDynamics', !info().o.driftDynamics));
    ui.driveExtras.append(dd);   // driftDynamics toggle
    const dm = E('button', { type: 'button', class: 'toggle', 'data-anim': 'driftMode', 'aria-pressed': 'false', title: 'Drift mode (easter egg, opt-in): opposite-lock yaw on bends, scaling with speed. Render-level only; the plain drive stays the default.' }, 'drift');
    dm.addEventListener('click', () => setDV(ui, 'driftMode', !info().o.driftMode));
    ui.driveExtras.append(dm);   // driftMode toggle
    const cst = E('select', { 'data-anim': 'cabinStyle', title: 'Cabin dashboard style (cabin view): modern round gauges, NA Miata tombstone, or 80s digital' }, ...['modern', 'miata', 'digital80s', '3d'].map((v) => E('option', { value: v }, v === '3d' ? '3D (lit by the street)' : v)));
    cst.addEventListener('change', () => setDV(ui, 'cabinStyle', cst.value));
    ui.driveExtras.append(cst);   // cabinStyle select
    const cl = E('button', { type: 'button', class: 'toggle', 'data-anim': 'cabinLight', 'aria-pressed': 'false', title: 'Cabin light (opt-in): dome light + stray-light veil over the windshield, and the road render is dimmed ~18% — demonstrates how cabin light reduces road visibility.' }, 'cabin light');
    cl.addEventListener('click', () => setDV(ui, 'cabinLight', !info().o.cabinLight));
    ui.driveExtras.append(cl);   // cabinLight toggle
    const cff = E('button', { type: 'button', class: 'toggle', 'data-anim': 'cabinFovFrame', 'aria-pressed': 'false', title: 'Cabin frame tracks FOV (opt-in, needs cabin view): the windshield A-pillars narrow at wide view-angle and widen at telephoto, matching what the camera sees. Off: fixed fractions as before.' }, 'fov frame');
    cff.addEventListener('click', () => setDV(ui, 'cabinFovFrame', !info().o.cabinFovFrame));
    ui.driveExtras.append(cff);   // cabinFovFrame toggle (ayrton 11-04)
    const cdr = E('button', { type: 'button', class: 'toggle', 'data-anim': 'cabinDigitalRedesign', 'aria-pressed': 'false', title: '80s digital redesign (opt-in, needs cabin view + digital80s style): replaces the round-gauge silhouette with a flat 300ZX-style LCD panel — boxed speed numerals, bar-graph tach, vertical fuel bar, monochrome green. Only affects the digital80s style.' }, '80s redesign');
    cdr.addEventListener('click', () => setDV(ui, 'cabinDigitalRedesign', !info().o.cabinDigitalRedesign));
    ui.driveExtras.append(cdr);   // cabinDigitalRedesign toggle (ayrton 11-04)
    const cws = E('button', { type: 'button', class: 'toggle', 'data-anim': 'cabinWetnessSlider', 'aria-pressed': 'false', title: 'Wetness slider (opt-in): replaces the dry/damp/wet/standing cycle button with a continuous 0-1 slider with damp (0.3), wet (0.6) and standing-water (1.0) marks. Same wetness option; finer control for tuning reflectance.' }, 'wetness slider');
    cws.addEventListener('click', () => setDV(ui, 'cabinWetnessSlider', !info().o.cabinWetnessSlider));
    ui.driveExtras.append(cws);   // cabinWetnessSlider toggle (ayrton 11-04)
    const cmr = E('button', { type: 'button', class: 'toggle', 'data-anim': 'cabinMirror', 'aria-pressed': 'false', title: 'Rear-view mirrors (opt-in, needs cabin view): headlamp glow of following cars shown in the cabin A-pillar mirrors, plus a veil contribution from the reflected light. Gated on traffic (oncoming || preceding).' }, 'rear mirrors');
    cmr.addEventListener('click', () => setDV(ui, 'cabinMirror', !info().o.cabinMirror));
    ui.driveExtras.append(cmr);   // cabinMirror toggle (ayrton 11-04)
    const cgl = E('select', { 'data-anim': 'cabinGaugeLight', title: 'Gauge backlight (opt-in, needs the cabin view with the miata style): self-lit gauge markings and needles, plus a faint radio LCD and hazard-button glow. Off: the gauges are lit only by the cabin light level.' }, ...['off', 'dim', 'normal', 'bright'].map((v) => E('option', { value: v }, 'gauge light: ' + v)));
    cgl.addEventListener('change', () => setDV(ui, 'cabinGaugeLight', cgl.value));
    ui.driveExtras.append(cgl);   // cabinGaugeLight select (Anya 11-08, miata photo cabin)
    const czr = E('input', { type: 'range', min: 0.5, max: 2, step: 0.05, value: 1, 'data-anim': 'cabinZoom', 'aria-label': 'Cabin zoom' }), czo = E('output', { class: 'anim-speed', 'data-anim': 'cabinZoom-value' }, '1.00×');
    czr.addEventListener('input', () => { czo.textContent = (+czr.value).toFixed(2) + '×'; });
    czr.addEventListener('change', () => setDV(ui, 'cabinZoom', +czr.value));
    // cabinOffsetX/Y (Anya 11-08): move the photo cabin by hand. Unlock lets the overlay take the mouse (otherwise pointer-events stay none);
    // a drag previews live (V.cabinDrag, redrawn when paused) and writes both options on release; -/+ nudge by 0.002 of the canvas; reset = 0
    const eff = (i, k) => { const F = RF.CabinMiata && RF.CabinMiata.last && RF.CabinMiata.last.frame; return F ? F.offset[i] : +info().o[k] || 0; };   // the offset the picture shows (after the edge clamp)
    const putOff = (k, v) => setDV(ui, k, Math.max(-0.5, Math.min(0.5, Math.round(v * 1000) / 1000)));
    const offOf = (k) => +info().o[k] || 0, offTxt = () => 'x ' + offOf('cabinOffsetX').toFixed(3) + ' · y ' + offOf('cabinOffsetY').toFixed(3);
    const cdl = E('button', { type: 'button', class: 'toggle', 'data-anim': 'cabinDragUnlock', 'aria-pressed': 'false', title: 'Unlock the photo cabin to drag it with the mouse (fine placement; saved as cabinOffsetX/Y). Lock again to click through it.' }, 'move cabin');
    const nudge = (k, d, lab) => { const b = E('button', { type: 'button', class: 'icon', 'data-anim': k === 'cabinOffsetX' ? (d < 0 ? 'cabinOffsetX' : 'cabinOffsetX-plus') : (d < 0 ? 'cabinOffsetY' : 'cabinOffsetY-plus'), title: 'Nudge the photo cabin ' + lab + ' by 0.002 of the canvas' }, lab); b.addEventListener('click', () => putOff(k, eff(k === 'cabinOffsetX' ? 0 : 1, k) + d)); return b; };
    const cor = E('button', { type: 'button', class: 'icon', 'data-anim': 'cabinOffsetReset', title: 'Reset the photo cabin offset to 0, 0' }, 'reset'), cov = E('output', { class: 'anim-speed', 'data-anim': 'cabinOffset-value' }, offTxt());
    cor.addEventListener('click', () => { setDV(ui, 'cabinOffsetX', 0); setDV(ui, 'cabinOffsetY', 0); });
    cdl.addEventListener('click', () => { dragOn(); V.cabinUnlocked = !V.cabinUnlocked; cdl.setAttribute('aria-pressed', String(V.cabinUnlocked)); if (V.cabin) { V.cabin.style.pointerEvents = V.cabinUnlocked ? 'auto' : ''; V.cabin.style.cursor = V.cabinUnlocked ? 'move' : ''; } });
    const dragOn = () => {   // the drag handlers, attached to the overlay the first time it is unlocked
      if (!V.cabin || V.cabin._drag) return; V.cabin._drag = true; const cv = V.cabin;
      const redraw = () => { if (V.dragRaf) return; V.dragRaf = requestAnimationFrame(() => { V.dragRaf = 0; if (!S(ui).playing) frame(); }); };
      cv.addEventListener('pointerdown', (e) => { if (!V.cabinUnlocked) return; const r = V.canvas.getBoundingClientRect(); V.cabinDrag = { x0: e.clientX, y0: e.clientY, w: r.width || 1, h: r.height || 1, dx: 0, dy: 0 }; cv.setPointerCapture(e.pointerId); e.preventDefault(); });
      cv.addEventListener('pointermove', (e) => { const d = V.cabinDrag; if (!d) return; d.dx = (e.clientX - d.x0) / d.w; d.dy = (e.clientY - d.y0) / d.h; redraw(); });
      const end = () => { const d = V.cabinDrag; if (!d) return; frame(); V.cabinDrag = null; putOff('cabinOffsetX', eff(0, 'cabinOffsetX')); putOff('cabinOffsetY', eff(1, 'cabinOffsetY')); };   // draw once with the drag, then keep what it showed
      cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    };
    ui.driveExtras.append(E('span', { class: 'cabin-offset', title: 'Photo cabin placement (cabinOffsetX/Y, fractions of the canvas size): copy the values into the image descriptor once tuned' }, cdl, ' x', nudge('cabinOffsetX', -0.002, '−'), nudge('cabinOffsetX', 0.002, '+'), ' y', nudge('cabinOffsetY', -0.002, '−'), nudge('cabinOffsetY', 0.002, '+'), cor, ' ', cov));   // cabinOffsetX/Y controls (Anya 11-08)
    ui.driveExtras.append(E('label', { class: 'cabin-zoom', title: 'Cabin zoom (debug, needs the cabin view with the miata style): multiplies the view-angle zoom of the photo cabin; 1 = the zoom the view angle gives. The image edge never shows, so zooming out stops where the photo runs out.' }, 'cabin zoom ', czr, czo));   // cabinZoom range (Anya 11-08, debug)
    const ys = E('button', { type: 'button', class: 'toggle', 'data-anim': 'yawSmooth', 'aria-pressed': 'false', title: 'Smooth camera yaw on curved tiles (opt-in): lookahead-averaged tangent eases the yaw snap at corner entry/exit. Render-only; default off keeps the shipped view.' }, 'yaw smooth');
    ys.addEventListener('click', () => setDV(ui, 'yawSmooth', !info().o.yawSmooth));
    ui.driveExtras.append(ys);   // yawSmooth toggle
    const jg = E('button', { type: 'button', class: 'toggle', 'data-anim': 'junctionGantries', 'aria-pressed': 'false', title: 'Overhead sign gantries at junction tiles (opt-in): two columns, beam and two green panels across junction tiles. Needs route tiles; behind the signs+wild flags. Off: byte-identical.' }, 'gantries');
    jg.addEventListener('click', () => setDV(ui, 'junctionGantries', !info().o.junctionGantries));
    ui.driveExtras.append(jg);   // junctionGantries toggle (glm5.2 11-01: gated le-chonk\'s brainstorm gantry behind default-OFF option to restore rule 3)
  }
  function speedLabel(ui) {
    if (!ui.driveBar) return;
    const st = S(ui), o = info().o, lab = ui.driveBar.querySelector('[data-anim=speedlab]');
    if (!lab) return;
    const actual = st.camera && (o.trafficLogic || o.mountainPass) && st.view === 'anim' ? st.camera.v * 3.6 : o.speed;
    lab.textContent = fmtSpeed(o.speed) + (Math.abs(actual - o.speed) >= 1 ? ' · actual ' + fmtSpeed(actual) : '');   // whole units (owner 10-29: one decimal was noise and made the label jump)
  }
  // the high-beam switch: V.high is the live state; the minigame's game object follows it so a hazard resolves with the switch as it is then
  // The high-beam switch cycles Off, On, Auto. V.high is always the beam as lit now (the LUT and the minigame read it);
  // V.highMode is the driver's choice. In Auto, autoTick flips V.high once per frame from the camera sensor.
  const HIGH_MODES = ['off', 'on', 'auto'];
  function cycleHigh(ui) { setHighMode(ui, HIGH_MODES[(HIGH_MODES.indexOf(V.highMode || 'off') + 1) % HIGH_MODES.length]); }
  function setHighMode(ui, mode) {
    V.highMode = mode; V.high = mode !== 'off'; V.autoT = undefined; V.autoSt = { high: V.high, timer: 0, reason: 'clear' }; V.autoShown = null;
    const g = S(ui).game; if (g) g.highBeam = V.high;
    labels(ui); ui.redrawSpec();
  }
  // Camera-sensor inputs for Auto: the same objects frameSources traces glare from, so the sensor sees what the frame shows.
  function autoSense(p, dist, t) {
    if (p.src.tiles) p = Object.assign({}, p, { A: p.src.tiles.mountain ? RF.Touge.route(dist,p.lane,!!p.touge,!!(p.touge&&p.terrainDetail)) : tileA(p, dist) });   // glm5.3flash (le-chonk handoff): same caller-side route setup frameSources uses — without it world() saw the raw base route
    else if (p.touge) p = Object.assign({}, p, { A: RF.Touge.elevate(Object.assign({}, p.A), dist, p.lane, false) });   // elevatedView, flat scene (copy: I.A is shared)
    if (p.touge) { const w = RF.Touge.world(p, dist, t), E = eyeOf(p); return D.autoHighSense(w.objects, E, { occluders: w.objects, lane: p.lane, blocked: (pos) => RF.Touge.blocked(w.A, E, pos) }); }
    const tauOf = tauFor(V.act, t), occ = p.src.tiles ? tileWorld(p, dist, t, tauOf).objects : placedObjects(p, dist, t, tauOf);
    let A = p.src.tiles ? (p.src.tiles.mountain ? RF.Touge.route(dist, p.lane, false, !!(p.touge&&p.terrainDetail)) : tileA(p, dist)) : p.A;
  if (p.touge && !p.src.tiles) A = RF.Touge.elevate(Object.assign({}, A), dist, p.lane, false);   // elevatedView, flat scene (copy: I.A is shared)
    return D.autoHighSense(trafficObjects(p.src, trafficCars(p.src, dist, t), A, Object.assign({}, p, { A })), eyeOf(p), { occluders: occ, lane: p.lane });
  }
  // the sensor's road input: the current tile is an urban tile (junctions do not count). The mountain pass has no
  // urban tiles, and its seed would otherwise be read through the default road generator, so the pass is excluded.
  function tileOf(src, k) { return src.tiles.endless ? endlessTile(src.tiles.seed, k, src.tiles.preset, src.tiles.custom, src.tiles.axes) : roadTile(src.tiles.seed, k); }   // B5: the tile the renderer sees at k (endless preset/custom included) — signals, peds, density, speed limits must read the same tile or they act on phantom junctions
  function autoUrban(src, dist) { const t = (src && src.tiles) ? src : { tiles: { seed: src } };   // B5: src or bare seed (tests/ahb-fix calls it with a seed)
    return tileOf(t, Math.floor(dist / TILE_LEN)).kind === 'urban'; }
  function autoUrbanInput(src, dist) { return !!(src && src.tiles && !src.tiles.mountain && autoUrban(src, dist)); }
  // the sensor's speed: the actual car speed when the camera runs (traffic logic, pass); the slider is only the fallback
  function autoSpeedKmh(st, slider) { return st.camera ? st.camera.v * 3.6 : Number.isFinite(+slider) ? +slider : 50; }
  // One Auto step per frame, on the sim clock (st.t). Flips the beam only on a change; the readout is refreshed only then.
  function autoTick(ui, st) {
    const A = V.autoSt || (V.autoSt = { high: true, timer: 0, reason: 'clear' }), o = info().o, p = V.p;
    const dt = V.autoT === undefined ? 0 : Math.min(1, Math.max(0, st.t - V.autoT)); V.autoT = st.t;
    const sense = autoSense(p, st.dist, st.t);
    D.autoHighStep(A, { oncoming: sense.oncoming, preceding: sense.preceding, urban: autoUrbanInput(p.src, st.dist), speedKmh: autoSpeedKmh(st, o.speed) }, dt, { hold: D.AUTO.hold });
    const flipped = A.high !== V.high;
    if (flipped) { V.high = A.high; if (st.game) st.game.highBeam = V.high; prepare(layout()); }
    if (flipped || A.reason !== V.autoShown) { V.autoShown = A.reason; labels(ui); }
  }
  function labels(ui) {
    const st = S(ui), I = info(), o = I.o, sup = supported(o), q = (s) => document.querySelectorAll(s);
    for (const b of q('[data-anim="popout"]')) { const label = st.popout ? 'Close large view' : 'Large view'; b.setAttribute('aria-pressed', String(st.popout)); b.setAttribute('aria-label', label); b.title = label; b.disabled = !sup; b.textContent = st.popout ? '⤡' : '⤢'; }
    for (const l of q('[data-dl="beam-label"]')) l.textContent = 'beam: ' + ownBeamReadout(o);
    for (const b of q('[data-anim="tiles"]')) b.setAttribute('aria-pressed', String(!!o.tiles));
    for (const b of q('[data-anim="endlessRoad"]')) { b.setAttribute('aria-pressed', String(!!o.endlessRoad)); b.disabled = !o.tiles; }
    for (const b of q('[data-anim="cabinView"]')) b.setAttribute('aria-pressed', String(!!o.cabinView));
    for (const b of q('[data-anim="driftMode"]')) b.setAttribute('aria-pressed', String(!!o.driftMode));
    for (const b of q('[data-anim="driftDynamics"]')) b.setAttribute('aria-pressed', String(!!o.driftDynamics));
    for (const b of q('[data-anim="driftAfs"]')) b.setAttribute('aria-pressed', String(!!o.driftAfs));
    for (const b of q('[data-anim="driftCabin"]')) b.setAttribute('aria-pressed', String(!!o.driftCabin));
    for (const b of q('[data-anim="yawSmooth"]')) b.setAttribute('aria-pressed', String(!!o.yawSmooth));
    for (const b of q('[data-anim="cabinLight"]')) b.setAttribute('aria-pressed', String(!!o.cabinLight));
    for (const b of q('[data-anim="cabinFovFrame"]')) { b.setAttribute('aria-pressed', String(!!o.cabinFovFrame)); b.disabled = !o.cabinView; }   // ayrton 11-04: cabinFovFrame needs cabinView
    for (const b of q('[data-anim="cabinDigitalRedesign"]')) { b.setAttribute('aria-pressed', String(!!o.cabinDigitalRedesign)); b.disabled = !o.cabinView; }   // ayrton 11-04: cabinDigitalRedesign needs cabinView
    for (const b of q('[data-anim="cabinWetnessSlider"]')) b.setAttribute('aria-pressed', String(!!o.cabinWetnessSlider));   // ayrton 11-04: cabinWetnessSlider sync
    for (const b of q('[data-anim="cabinMirror"]')) { b.setAttribute('aria-pressed', String(!!o.cabinMirror)); b.disabled = !o.cabinView; }   // ayrton 11-04: cabinMirror sync (needs cabinView)
    for (const b of q('[data-anim="imperial-units"]')) b.setAttribute('aria-pressed', String(!!o.imperialUnits));
    for (const s2 of q('[data-anim="endlessPresetCustom"]')) s2.value = o.endlessPresetCustom || '';
    {   // endless-road-v2 (harbert): sync the axis-settings group from the option (parse fail-soft, so a hand-edited bad JSON still shows something sane). Looks the selects up by data-anim — axPairs lives inside driveTools' scope, not here (the SB1 page-test class: labels() runs before/without driveTools).
      if (V.roadUI) V.roadUI.sync(o);
      const cfg = RF.EndlessAxes.parse(o.endlessAxes || '');
      for (const axis of RF.EndlessAxes.AXES) { const pr = RF.EndlessAxes.axisPair(cfg, axis); for (const s2 of q('[data-anim="endlessAxes_' + axis + 'lo"]')) s2.value = pr.lo; for (const s2 of q('[data-anim="endlessAxes_' + axis + 'hi"]')) s2.value = pr.hi; }
      for (const s2 of q('[data-anim="endlessCurviness"]')) s2.value = String(cfg.userCurviness);
    }
    for (const s2 of q('[data-anim="endlessPreset"]')) s2.value = o.endlessPreset || 'off';
    for (const s2 of q('[data-anim="cabinStyle"]')) s2.value = o.cabinStyle || 'modern';
    if (V.cabinUnlocked && (!o.cabinView || o.cabinStyle !== 'miata')) { V.cabinUnlocked = false; V.cabinDrag = null; if (V.cabin) { V.cabin.style.pointerEvents = ''; V.cabin.style.cursor = ''; } for (const b of q('[data-anim="cabinDragUnlock"]')) b.setAttribute('aria-pressed', 'false'); }   // relock: only the photo cabin moves
    for (const b of q('[data-anim="cabinOffsetX"], [data-anim="cabinOffsetX-plus"], [data-anim="cabinOffsetY"], [data-anim="cabinOffsetY-plus"], [data-anim="cabinOffsetReset"], [data-anim="cabinOffset-value"], [data-anim="cabinDragUnlock"]')) { if (b.tagName === 'OUTPUT') b.textContent = 'x ' + (+o.cabinOffsetX || 0).toFixed(3) + ' · y ' + (+o.cabinOffsetY || 0).toFixed(3); else b.disabled = !o.cabinView || o.cabinStyle !== 'miata'; }   // cabinOffsetX/Y: readout + only the miata photo cabin moves
    for (const r of q('[data-anim="cabinZoom"]')) { r.value = +o.cabinZoom || 1; r.disabled = !o.cabinView || o.cabinStyle !== 'miata'; const out = r.parentElement && r.parentElement.querySelector('[data-anim="cabinZoom-value"]'); if (out) out.textContent = (+r.value).toFixed(2) + '×'; }   // cabinZoom: only the miata photo cabin zooms
    for (const s2 of q('[data-anim="cabinGaugeLight"]')) { s2.value = o.cabinGaugeLight || 'off'; s2.disabled = !o.cabinView || o.cabinStyle !== 'miata'; }   // cabinGaugeLight: only the miata photo cabin has backlit gauges
    for (const b of q('[data-anim="junctionGantries"]')) { b.setAttribute('aria-pressed', String(!!o.junctionGantries)); b.disabled = !o.tiles; }   // glm5.2 11-01: sync the gantry toggle (le-chonk's driveExtras toggles don't have sync lines, but this one needs one so the pressed state shows)
    for (const b of q('[data-anim="tileTerrain"]')) b.setAttribute('aria-pressed', String(!!o.tileTerrain));   // barbicane 11-11: missing sync line (same class as junctionGantries)
    for (const b of q('[data-anim="multilaneRoad"]')) b.setAttribute('aria-pressed', String(!!o.multilaneRoad));
    for (const b of q('[data-anim="endlessTunnel"]')) b.setAttribute('aria-pressed', String(!!o.endlessTunnel));
    for (const b of q('[data-anim="endlessCrossing"]')) b.setAttribute('aria-pressed', String(!!o.endlessCrossing));
    for (const b of q('[data-anim="elevatedView"]')) b.setAttribute('aria-pressed', String(!!o.elevatedView));
    if (!V.bar) return;
    V.ui.driveBar.querySelector('[data-anim=deer-behaviour]').setAttribute('aria-pressed', String(D.Models.deerEnabled(o)));
    const hb = V.ui.driveBar.querySelector('[data-anim="high-beam"]'), mode = V.highMode || 'off';
    hb.setAttribute('aria-pressed', String(!!V.high)); hb.dataset.state = mode;
    hb.textContent = mode === 'auto' ? 'high beam: auto (' + (V.autoSt ? V.autoSt.reason : 'clear') + ')' : 'high beam: ' + mode;
    for (const [name, key] of [['eye-meter', 'eyeMeter'], ['leafy-foliage', 'leafyFoliage'],['detailed-models', 'detailedModels'], ['traffic-beams', 'trafficBeams'], ['surface-sheen', 'surfaceSheen'], ['lamp-pitch', 'lampPitch'], ['afs', 'afs'], ['cornering-lamps', 'corneringLamps'], ['gpu-renderer', 'gpuRenderer'], ['fps-counter', 'fpsCounter'], ['debug-timings', 'debugTimings'], ['gpu-stages', 'gpuStages'], ['scene-details', 'sceneDetails'], ['dynamic-resolution', 'dynamicResolution'], ['endless-details', 'endlessDetails'], ['tree-wedges', 'treeWedges'], ['tree-see-through', 'treeSeeThrough'], ['tree-translucency', 'treeTranslucency'], ['undergrowth', 'undergrowth'], ['undergrowth-spread', 'undergrowthSpread'], ['ground-grass', 'groundGrass'], ['shade-once', 'shadeOnce'], ['mesh-trees', 'meshTrees']]) V.ui.driveBar.querySelector('[data-anim="' + name + '"]').setAttribute('aria-pressed', String(!!o[key] && !(key === 'gpuRenderer' && V.gpuFailure)));      // ON but failed shows as off: the CPU is drawing
    { const sk = V.ui.driveBar.querySelector('[data-anim="soak"]'); if (sk) sk.hidden = !o.gpuRenderer; }
    { const ma = V.ui.driveBar.querySelector('[data-anim="mesh-ab"]'); if (ma) ma.hidden = !o.gpuRenderer; }
    { const fa = V.ui.driveBar.querySelector('[data-anim="far-ab"]'); if (fa) fa.hidden = !o.gpuRenderer; } { const ha = V.ui.driveBar.querySelector('[data-anim="holes-ab"]'); if (ha) ha.hidden = !o.gpuRenderer; } { const da = V.ui.driveBar.querySelector('[data-anim="detail-ab"]'); if (da) da.hidden = !o.gpuRenderer; } { const ua = V.ui.driveBar.querySelector('[data-anim="under-ab"]'); if (ua) ua.hidden = !o.gpuRenderer; } { const la = V.ui.driveBar.querySelector('[data-anim="lamp-ab"]'); if (la) la.hidden = !o.gpuRenderer; } { const xa = V.ui.driveBar.querySelector('[data-anim="all-ab"]'); if (xa) xa.hidden = !o.gpuRenderer; { const pa = V.ui.driveBar.querySelector('[data-anim="pass-ab"]'); if (pa) pa.hidden = !o.gpuRenderer; } { const ra = V.ui.driveBar.querySelector('[data-anim="recv-ab"]'); if (ra) ra.hidden = !o.gpuRenderer; } { const fb = V.ui.driveBar.querySelector('[data-anim="furn-ab"]'); if (fb) fb.hidden = !o.gpuRenderer; } { const rb = V.ui.driveBar.querySelector('[data-anim="rail-ab"]'); if (rb) rb.hidden = !o.gpuRenderer; } { const kb = V.ui.driveBar.querySelector('[data-anim="kit-ab"]'); if (kb) kb.hidden = !o.gpuRenderer; } }   // PROTOTYPE meshTrees A/B   // trees-road soak: needs only the GPU renderer
    for (const id of ['time-frame', 'benchmark', 'bench-device']) { const tf = V.ui.driveBar.querySelector('[data-anim="' + id + '"]'); if (tf) tf.hidden = !(o.gpuStages && o.debugTimings && o.gpuRenderer); }   // GST2, BEN: only where it can run
    { const ts = V.ui.driveBar.querySelector('[data-anim="tree-style"]'); if (ts) ts.setAttribute('aria-pressed', String(o.treeStyle === 'natural')); }   // treeStyle is an enum, not a bool
    { const bs = V.ui.driveBar.querySelector('[data-anim="bench-save"]'); if (bs) bs.hidden = !(RF.DriveBench && RF.DriveBench.last); }
    V.ui.driveBar.querySelector('[data-anim="gpu-renderer"]').toggleAttribute('data-failed', !!(o.gpuRenderer && V.gpuFailure));
    V.ui.driveBar.querySelector('[data-anim="resolution"]').value = o.simCeiling in SIM_CEILINGS ? o.simCeiling : 'high';
    V.ui.driveBar.querySelector('[data-anim="min-fps"]').value = String(fpsSettings(o).minFps);
    { const c = V.ui.driveBar.querySelector('[data-anim="fps-cap"]'), m = V.ui.driveBar.querySelector('[data-anim="min-fps"]'); c.value = capOf(o) || 'off'; c._names(); c.hidden = !o.gpuRenderer; m.disabled = !!(capOf(o) && o.gpuRenderer && o.qualityGovernor !== 'on'); }   // the cap is what dynamic resolution aims for
    V.ui.driveBar.querySelector('[data-anim="rest-when-still"]').value = o.restWhenStill === 'on' ? 'on' : 'off';
    V.ui.driveBar.querySelector('[data-anim="quality-governor"]').value = o.qualityGovernor === 'on' ? 'on' : 'off';   // 3-P
    { const ldEl = V.ui.driveBar.querySelector('[data-anim="distance-lod"]'); ldEl.value = ['off', 'low', 'medium', 'high'].includes(o.distanceLod) ? o.distanceLod : 'off';   // 3-LOD
      if (!ldEl._t0) ldEl._t0 = ldEl.title; const ov = V.lodOver ? Object.keys(V.lodOver) : [];   // B1+B8: the LOD tooltip names what the user overrode
      ldEl.title = ldEl._t0 + (ov.length ? ' — overridden by you: ' + ov.map((k) => LOD_LABEL[k] || k).join(', ') : ''); }
    V.ui.driveBar.querySelector('[data-anim="heat-shimmer"]').value = ['off', 'low', 'high'].includes(o.heatShimmer) ? o.heatShimmer : 'off';   // heatShimmer
    if (V.perfLab) { V.perfLab.hidden = !o.debugTimings || !(st.view === 'anim' || st.popout); V.fpsLab.hidden = !o.fpsCounter || !(st.view === 'anim' || st.popout); perfLabel(); }
    V.ui.driveBar.querySelector('[data-anim="canvas-shape"]').value = ['3:4', 'square'].includes(o.canvasShape) ? o.canvasShape : 'wide';
    V.ui.driveBar.querySelector('[data-anim="panel-mode"]').value = ['push', 'overlay'].includes(o.panelMode) ? o.panelMode : 'auto';
    for (const [name, key] of [['large-card', 'largeCard'], ['animate-ui', 'animateUI']]) V.ui.driveBar.querySelector('[data-anim="' + name + '"]').setAttribute('aria-pressed', String(key === 'animateUI' ? !!o[key] : o[key] !== false));   // animateUI is off by default
    ui.driveBar.toggleAttribute('data-noanim', !(sup && (st.view === 'anim' || st.popout)));   // UI step C: hides the .dl-anim controls (they left V.bar for the tabs)
    const run = st.playing && (st.view === 'anim' || st.popout), pb = ui.driveBar.querySelector('[data-anim="play"]'); pb.textContent = run ? '⏸ Pause' : '▶ Drive'; pb.setAttribute('aria-pressed', String(run));
    { const sc = ui.driveBar.querySelector('[data-anim="scrub"]'), sl = ui.driveBar.querySelector('[data-anim="scrub-lab"]'); if (sc) { sc.hidden = !o.driveScrub; if (sl) sl.hidden = !o.driveScrub;   // 6-L scrubber: trailing 60 s window
        if (o.driveScrub && V.trailShow) V.trailShow(); else if (!o.driveScrub) V.trail = null; } }   // 6-L: labels() refreshes it too (same window), so a fresh Drive starts at 'now'
    ui.driveBar.querySelector('[data-anim="speed"]').value = o.speed; speedLabel(ui);
    for (const [k] of CLASSES) { const b = V.ui.driveBar.querySelector('[data-anim="c-' + k + '"]'); b.setAttribute('aria-pressed', String(!!o[k])); }
    { const sel = V.ui.driveBar.querySelector('[data-anim="powerlines"]'); if (sel) sel.value = o.powerlines === 'on' ? 'on' : 'off'; }
    { const sl = V.ui.driveBar.querySelector('[data-anim="mesh-tree-rate"]'); if (sl) { sl.value = String(+o.meshTreeRate || 1); sl._show(); } } { const sl = V.ui.driveBar.querySelector('[data-anim="mesh-detail-near"]'); if (sl) { sl.value = String(o.meshDetailNear === undefined ? 20 : +o.meshDetailNear); sl._show(); } }
    { // PROTOTYPE controls: labels name the current setting; hidden without the GPU renderer; the add-ons grey out while mesh trees are off
      const q = (n) => V.ui.driveBar.querySelector('[data-anim="' + n + '"]'), name = { traced: 'traced', card: 'card', lowmesh: 'low mesh', off: 'off', prepass: 'depth first', discard: 'discard', lod: 'lod', full: 'full', true: 'on', false: 'off' };
      for (const [n, key, label] of [['proto-far', 'meshFar', 'far trees'], ['proto-holes', 'meshHoles', 'leaf holes'], ['proto-detail', 'meshDetail', 'detailed trees'], ['proto-under', 'meshUnder', 'mesh undergrowth'], ['proto-lamps', 'lampShadows', 'lamp shadows']]) {
        const b = q(n); if (!b) continue; const v = o[key] === undefined ? '' : String(o[key]); b.textContent = label + ': ' + (name[v] || v); b.setAttribute('aria-pressed', String(!!o[key] && o[key] !== 'off' && o[key] !== 'traced')); b.disabled = !o.meshTrees; b.hidden = !o.gpuRenderer; }
      const on = (k) => o.meshTrees === k.meshTrees && o.meshFar === k.meshFar && o.meshHoles === k.meshHoles && o.meshDetail === k.meshDetail && !!o.meshUnder === k.meshUnder && o.lampShadows === k.lampShadows;
      for (const [n, k] of [['proto-today', { meshTrees: false, meshFar: 'traced', meshHoles: 'off', meshDetail: 'off', meshUnder: false, lampShadows: 'off' }], ['proto-mesh', { meshTrees: true, meshFar: 'traced', meshHoles: 'off', meshDetail: 'off', meshUnder: false, lampShadows: 'off' }], ['proto-everything', { meshTrees: true, meshFar: 'card', meshHoles: 'prepass', meshDetail: 'lod', meshUnder: true, lampShadows: '4' }]]) {
        const b = q(n); if (!b) continue; b.setAttribute('aria-pressed', String(on(k))); b.hidden = !o.gpuRenderer; }
      for (const n of ['mesh-trees']) { const b = q(n); if (b) b.hidden = !o.gpuRenderer; }   // PROTOTYPE meshTrees
      { const b = q('proto-rail'); if (b) { b.textContent = 'mesh guardrail: ' + (o.meshRail ? 'on' : 'off'); b.setAttribute('aria-pressed', String(!!o.meshRail)); b.hidden = !o.gpuRenderer || !o.mountainPass; } }
      for (const [n, k, t] of [['proto-lampmesh', 'meshLamps', 'mesh lamp poles'], ['proto-signmesh', 'meshSigns', 'mesh signs'], ['proto-delinmesh', 'meshDelineators', 'mesh delineators'], ['proto-plmesh', 'meshPowerlines', 'mesh power lines'], ['proto-actormesh', 'meshActors', 'mesh deer and people'], ['proto-terrain', 'terrainDetail', 'terrain detail']]) { const b = q(n); if (b) { b.textContent = t + ': ' + (o[k] ? 'on' : 'off'); b.setAttribute('aria-pressed', String(!!o[k])); b.hidden = !o.gpuRenderer || (k === 'terrainDetail' && !o.mountainPass); } } }   /* PROTOTYPE meshRail: independent of mesh trees; the guardrail and the terrain are pass only, hidden where they do nothing; the rest also work in the flat scenes, drive-furnish.js (12-23) */
    { const pv = Math.min(0.60, Math.max(0.02, o.powerlineReflectance === undefined ? 0.22 : +o.powerlineReflectance)), sl = V.ui.driveBar.querySelector('[data-anim="powerline-reflectance"]'); if (sl) { sl.value = String(pv); sl._show(); } }
    { const t = V.ui.driveBar.querySelector('[data-anim="suspension"]'); if (t) { t.value = RF.Suspension.MODES[o.suspension] ? o.suspension : 'off'; t.hidden = !o.gpuRenderer || !o.mountainPass; } }
    { const t = V.ui.driveBar.querySelector('[data-anim="traffic-density"]'); t.value = o.trafficDensity === undefined ? 1 : o.trafficDensity; t._show(); }
    { const g = Math.min(4, Math.max(0.25, +o.scatterGain || 1)); V.scatGainEl.value = Math.log2(g); V.scatGainEl._show(g); }
    { const e = Math.min(100, Math.max(1e-4, +o.scatterCullEps || 0.05)); V.cullEpsEl.value = Math.log10(e); V.cullEpsEl._show(e); }
    V.cullEpsEl.hidden = V.cullEpsEl._box.hidden = o.scatterCull !== 'fast' || o.visibility == null;   // LBL: the unit hides with the slider, so no orphan name
    V.rangeEl.value = String(Math.min(400, Math.max(50, +o.scatterRange || 120))); V.rangeEl._show(); V.rangeEl.hidden = V.rangeEl._box.hidden = o.visibility == null;
    if (!V.rangeEl._t0) V.rangeEl._t0 = V.rangeEl.title;   // B1+B8: say a binding cap in the tooltip (LOD off / overridden: title unchanged)
    V.rangeEl.title = V.rangeEl._t0 + (V.lodBase && !V.lodOver?.scatterRange && V.lodBase.scatterRange > +o.scatterRange ? ' — capped to ' + Math.round(+o.scatterRange) + ' m by distanceLod ' + o.distanceLod : '');
    V.jitAmtEl.value = String(o.haloJitterAmount === undefined ? 1 : +o.haloJitterAmount); V.jitAmtEl._show(); V.jitAmtEl.hidden = V.jitAmtEl._box.hidden = o.visibility == null || o.haloJitter !== 'jittered';
    V.farFromEl.value = String(Math.min(150, Math.max(20, o.haloFarFrom === undefined ? 45 : +o.haloFarFrom))); V.farFromEl._show(); V.farFromEl.hidden = V.farFromEl._box.hidden = o.visibility == null || !['2', '3', '4', '6', '8', 't50', 't100', 't200'].includes(String(o.haloFarStagger));
    // glare model controls (registry rule glareModelOn): the knobs are disabled, and their box hidden, while the model is current
    if (V.gmSel) {
      const Opt = RF.Options, gmName = Opt.glareModelOf(o), gmOn = gmName !== 'current', gp = Opt.glareParamsOf(o);
      V.gmSel.value = gmName; V.gmKnobs.hidden = !gmOn;
      const hdrMsg = !gmOn || !gp.hdrOut ? '' : V.hdr && V.hdr.fail ? 'HDR unavailable: ' + V.hdr.fail : root.matchMedia && !root.matchMedia('(dynamic-range: high)').matches ? 'HDR on, but this display reports no HDR' : '';
      V.gmNote.textContent = [!gmOn ? '' : !V.gl ? 'no WebGL2 compositor: the CPU fallback ignores the glare model' : D.glareStrength(D.capGlare(o.glare)) > 0 ? '' : 'glare is off: the model draws nothing', hdrMsg].filter(Boolean).join(' · ');
      for (const el of V.gmEls) {
        const pm = el._pm, v = gp[pm.id];
        if (pm.type === 'bool') el.setAttribute('aria-pressed', String(!!v)); else if (pm.type === 'enum') el.value = v; else { el.value = el._toSlider(v); el._show(v); }
        el.disabled = !gmOn;
      }
    }
    V.coneAngEl.value = String(Math.min(90, Math.max(0, o.haloConeAngle === undefined ? 30 : +o.haloConeAngle))); V.coneAngEl._show(); V.coneAngEl.hidden = V.coneAngEl._box.hidden = o.visibility == null || !['1', '2'].includes(String(o.haloConePass));
    { const tr = V.ui.driveBar.querySelector('[data-anim="traffic-range"]'); tr.value = String(trafficCullOf(o.trafficRange)); if (!tr._t0) tr._t0 = tr.title; tr.title = tr._t0 + (V.lodBase && !V.lodOver?.trafficRange && V.lodBase.trafficRange > trafficCullOf(o.trafficRange) ? ' — capped to ' + trafficCullOf(o.trafficRange) + ' m by distanceLod ' + o.distanceLod : ''); }   // B1+B8
    V.ui.driveBar.querySelector('[data-anim="traffic-light-range"]').value = LIGHT_RANGES.includes(String(o.trafficLightRange)) ? String(o.trafficLightRange) : '150';
    V.ui.driveBar.querySelector('[data-anim="traffic-nearest"]').value = String(lightCarsOf(o));
    if (V.fillOwn && V.libVer !== LIB.ver) V.fillOwn();
    if (V.shuf) { V.shuf.value = shufOn(o) ? o.trafficShuffle : 'off'; V.shuf.title = shuffleTip(o); }
    if (V.trafficList) for (const c of V.trafficList.querySelectorAll('input[type=checkbox]')) c.checked = !(Array.isArray(o.trafficOutIds) && o.trafficOutIds.includes(c.dataset.id));
    if (V.nameIn) V.nameIn.placeholder = beamDefaultName(info());
    if (V.fillOwn) { const loS = V.ui.driveBar.querySelector('[data-anim="own-low"]'), hiS = V.ui.driveBar.querySelector('[data-anim="own-high"]'); loS.value = o.ownLow && [...loS.options].some(x => x.value === o.ownLow) ? o.ownLow : 'design'; hiS.value = o.ownHigh && [...hiS.options].some(x => x.value === o.ownHigh) ? o.ownHigh : 'generic'; }
    if (V.flashLab) V.flashLab.textContent = 'oncoming drivers above 1 lx: ' + (V.flash ? V.flash.n : 0);
    const trafficOn = o.oncoming || o.preceding;
    if (V.flashLab) V.flashLab.hidden = !trafficOn;
    V.ui.driveBar.querySelector('[data-anim="reset-flashes"]').hidden = !trafficOn;
    V.ui.driveBar.querySelector('[data-anim="traffic-logic"]').setAttribute('aria-pressed', String(!!o.trafficLogic));
    V.ui.driveBar.querySelector('[data-anim="gap"]').setAttribute('aria-pressed', String(o.safeGap !== false)); V.ui.driveBar.querySelector('[data-anim="gap"]').disabled = !!o.trafficLogic;
    V.ui.driveBar.querySelector('[data-anim="tile-cache"]').setAttribute('aria-pressed', String(!!o.tileCache)); V.ui.driveBar.querySelector('[data-anim="tile-cache"]').disabled = !o.tiles;
    V.ui.driveBar.querySelector('[data-anim="street-lamps"]').value = o.streetLamps || 'sodium'; V.ui.driveBar.querySelector('[data-anim="street-lamps"]').disabled = !(o.tiles || o.mountainPass);
    if (V.reflSel) V.reflSel.value = RF.Drive.pedMode(o.reflectiveClothing);
    V.ui.driveBar.querySelector('[data-anim="ambient"]').value = String(o.ambient || 0);
    { const td = V.ui.driveBar.querySelector('[data-anim="tree-dist"]'); if (td) td.value = String(o.treeDist || 140); const tv = V.ui.driveBar.querySelector('[data-anim="tree-verge"]'); if (tv) { tv.value = String(o.treeVerge || 0); tv.hidden = !o.mountainPass; } const cb = V.ui.driveBar.querySelector('[data-anim="card-blend"]'); if (cb) { cb.setAttribute('aria-pressed', String(o.cardBlend === 'on')); cb.classList.toggle('on', o.cardBlend === 'on'); cb.disabled = !(o.meshTrees && o.meshFar === 'card'); } }
    { const uc = V.ui.driveBar.querySelector('[data-anim="under-cards"]'); if (uc) uc.value = String(o.underCards || 0); }
    V.tileLab.hidden = !o.tiles;
    const wd = o.wild && o.scene === 'road';        // forest and city keep their existing scenery
    V.ui.driveBar.querySelector('[data-anim="seed"]').value = o.seed; V.ui.driveBar.querySelector('[data-anim="seed"]').disabled = !(wd || trafficOn || o.tiles || (o.leafyFoliage && (o.scene === 'road' || o.scene === 'forest'))); V.ui.driveBar.querySelector('[data-anim="dice"]').disabled = !(wd || trafficOn || o.tiles || (o.leafyFoliage && (o.scene === 'road' || o.scene === 'forest')));
    V.ui.driveBar.querySelector('[data-anim="density"]').value = o.density; V.ui.driveBar.querySelector('[data-anim="density"]')._show(); V.ui.driveBar.querySelector('[data-anim="density"]').disabled = !(wd || (o.leafyFoliage && (o.scene === 'forest' || o.scene === 'road')));
    const cl = V.ui.driveBar.querySelector('[data-anim="cline"]'); cl.disabled = !I.us; cl.textContent = o.cline === 'broken' && I.us ? 'centre: broken' : 'centre: solid'; cl.setAttribute('aria-pressed', String(o.cline === 'broken' && I.us));
    cl.title = I.us ? 'US roads: centre line double solid yellow (no passing) or one broken yellow line (passing zone: 3 m line, 9 m gap)' : 'Only on the US presets (the EU presets already have a dashed centre line)';
    for (const k of ['rpm']) V.ui.driveBar.querySelector('[data-anim="c-' + k + '"]').disabled = false;   // SB1: studs on every scene, the pass included
    const mb = V.ui.driveBar.querySelector('[data-anim="c-mt"]'); mb.disabled = typeof Worker === 'undefined' || !!Wk.failed; if (Wk.failed) mb.title = V.why;
  }

  // ---------------------------------------------------------------- Reach > uniformity (all state is local to this view)
  // Eurobeat plays only while a run is live, in Mountain pass, with the box ticked. Called from mount() and gameText().
  function musicSync(ui) {
    const m = V.gameMusic; if (!m || !RF.Eurobeat) return;
    const st = S(ui), mountain = !!info().o.mountainPass;
    m.closest('[data-game="music-wrap"]').hidden = !mountain;
    if (st.gameMode && st.game && !st.game.done && st.playing && m.checked && mountain && visible()) RF.Eurobeat.start(); else RF.Eurobeat.stop();
  }
  function toggleGame(ui) {
    const st = S(ui);
    if (st.gameMode) {
      if (V.cardPop && st.popout) closePop(ui);
      stop(); killWorkers(); restoreOptions(info().o, st.gameSaved.options); ui.dvBase = null; Object.assign(st, st.gameSaved.state);
      st.gameLoad = null; st.gameLamp = null; st.game = null; st.gameMode = false; st.gameOptions = null; V.p.hazardMask = null; V.last = 0; ui.redrawSpec(); V.flash = st.gameSaved.flash; V.src.traffic.state = st.gameSaved.traffic; V.act = st.gameSaved.act; flashText(); if (!st.playing && visible() && st.view === 'anim') frame(); return;
    }
    st.gameSaved = { options: Object.assign({}, info().o), state: { view: st.view, playing: st.playing, dist: st.dist, total: st.total, t: st.t, camera: st.camera }, flash: V.flash, traffic: V.src && V.src.traffic.state, act: new Map(V.act) };
    ui.dvBase = st.gameSaved.options;   // spec-ui setDV writes this base (not the game overlay) to the saved profile while a game runs
    st.gameMode = true; st.playing = false; st.view = 'anim'; ui.redrawSpec();
  }
  // Exit: delete every key the game added, then put back the base values. JSON of the options is then exactly what it was before the game.
  function restoreOptions(live, base) {
    for (const k of Object.keys(live)) if (!(k in base)) delete live[k];
    Object.assign(live, base);
  }
  async function startGame(ui) {
    const st = S(ui), box = V.gameBar, speed = +box.querySelector('[data-game="speed"]').value, wet = box.querySelector('[data-game="wet"]').value === 'wet', seedEl = box.querySelector('[data-game="seed"]'), reseedEl = box.querySelector('[data-game=reseed]');
    if (reseedEl && reseedEl.checked) seedEl.value = (Date.now() * 2654435761 >>> 0) % 100000;
    const seed = +seedEl.value;
    if (!(speed >= 5 && speed <= 130) || !Number.isInteger(seed) || seed < 0 || seed > 99999) { V.gameStatus.textContent = 'Choose 5–130 km/h and a whole seed from 0–99999.'; return; }
    const lampName = box.querySelector('[data-game=lamp]').value;
    if (lampName !== 'your') {
      const token = st.gameLoad = {}; V.gameStatus.textContent = 'Tracing starter lamp…'; box.querySelector('[data-game=start]').disabled = true;
      try { const lamp = await RF.StarterLamps.photometry(lampName); if (!st.gameMode || st.gameLoad !== token) return; st.gameLamp = lamp; }
      catch (e) { V.gameStatus.textContent = e.message; return; }
      finally { box.querySelector('[data-game=start]').disabled = false; }
      ui.redrawSpec();
    } else { st.gameLamp = null; ui.redrawSpec(); }
    if (!st.gameLamp && (!ui.spec || !ui.spec.full || !ui.spec.ev || ui.spec.ctx !== (ui.run && ui.run.ctx))) { V.gameStatus.textContent = 'Finish the lamp’s Spec trace before starting.'; return; }
    stop(); killWorkers();
    const lamp = st.gameLamp || ui.spec, lampScene = st.gameLamp ? st.gameLamp.scene : ui.store.scene;
    st.game = RF.DriveGame.create({ seed, speed, wet, acceleration: box.querySelector('[data-game=acceleration]').value, verdict: lamp.ev.verdict, rules: box.querySelector('[data-game=rules]').value, clearLane: box.querySelector('[data-game=clear-lane]').checked, highBeam: !!V.high }); st.game.ctx = lamp.ctx; st.game.judge = lamp.ev; st.game.road = info().rd;
    st.gameOptions = { mountainPass: !!info().o.mountainPass, scene: 'road', tiles: true, wild: true, seed, speed, wet, wetness: wet ? 1 : 0, people: false, animals: false, obstacle: false, trafficLogic: false, oncoming: true, preceding: false };
    // MG2-test: 'symmetric' oncoming lamps carry the PLAYER's design, so a high-reach lamp blinds itself (real GPU, 130 km/h wet: 7in-high first seen 48 m vs default 65 m; with a fixed generic dipped oncoming lamp: 114 m vs 63 m). The lesson needs the lamp under test to be the only variable. Original rules keep the old behaviour.
    if (st.game.rules !== 'legacy') st.gameOptions.onMode = 'generic';
    st.dist = st.total = st.t = 0; st.camera = { x: 0, v: speed / 3.6 }; st.view = 'anim'; st.playing = true;
    V.act.clear(); V.flash = flashState(); V.fkey = ''; V.last = 0; ui.redrawSpec();
  }
  function gameObjects(g, world, lane) {
    const A = world.A, K = D.kit({ Lw: lane || V.p.lane, A: null, rand: () => 0.5, reflectiveClothing: ((info() && info().o) || {}).reflectiveClothing, foliageSeed: PED_SEED(((info() && info().o) || {}).seed) });
    for (const h of g.hazards) if (g.rules !== 'legacy' || !h.resolved) {
      const ps = RF.DriveGame.pose(g, h, g.t, D.Models.deerEnabled(V.p)), first = K.O.length, rel = ps.s - g.x;
      if (h.kind === 'deer') K.deer(rel, ps.off, { face: h.side > 0 ? 1 : -1, gait: ps.gait, motion:ps.motion, attention:ps.attention, id: 'hazard:' + h.id });
      else K.person(rel, ps.off, h.noHiViz ? 'dark' : 'hivis', { dir: [h.ds, h.doff], gait: ps.gait, motion:ps.motion, id: 'hazard:' + h.id });
      const moved = K.O.slice(first).map(ob => { ob.gameHazard = h.id; return move(Object.assign({}, ob), ob, ob.x, A); });
      world.objects.push(...(A && A.touge ? D.Models.actors(moved,true).map(ob=>RF.Touge.lift(ob,A)) : moved));
    }
    if(V.p && V.p.detailedModels && !(A && A.touge))world.objects=D.Models.actors(world.objects,true);
  }
  // Counterfactual frame at the exact same pose, samples, exposure, glare and canvas size.
  // Retrace only tile rows touched by this hazard. Restore the displayed frame before returning.
  function gameBackground(id) {
    const st = S(V.ui), { placed, ss } = V.gameRender, draw = Object.assign({}, V.gameRender.draw, { profile: null }), bit = 1 << (id - 1), tileRows = new Set();
    for (let q = 0; q < V.gameMask.length; q++) if (V.gameMask[q] & bit) tileRows.add(Math.floor(q / V.p.w / 16));
    if (!tileRows.size) return null;
    const y0 = Math.min(...tileRows) * 16, y1 = Math.min(V.p.h, (Math.max(...tileRows) + 1) * 16), rgba = new Float32Array(V.rgba);
    const world = Object.assign({}, placed, { objects: placed.objects.filter((ob) => ob.gameHazard !== id) });
    if (V.three) {
      try { V.gl.draw(Object.assign({}, draw, { groundGPU: (target, objTarget) => V.three.render(V.p, world, st.dist, target, objTarget, ss) })); return V.gl.readCanvas(); }
      finally { V.gl.draw(draw); }
    }
    try {
      objects(Object.assign({}, V.p, { profile: null, hazardMask: null, hazardBodyMask: null }), st.dist, rgba, ss, null, (ty) => tileRows.has(ty), world, st.t);
      V.gl.setObjects(rgba, y0, y1); V.gl.draw(draw); return V.gl.readCanvas();
    } finally { V.gl.setObjects(V.rgba, y0, y1); V.gl.draw(draw); }
  }
  function gameFrame(g) {
    const now = performance.now(), st = S(V.ui);
    if (g.pauseAt !== undefined && st.playing) { for (const h of g.hazards) if (h.lit !== null) h.lit += now - Math.max(g.pauseAt, h.lit); delete g.pauseAt; }
    if (!st.playing && !g.done && g.pauseAt === undefined) g.pauseAt = now;
    const unseen = g.hazards.filter((h) => !h.resolved && h.lit === null);
    const bits = unseen.reduce((b, h) => b | (1 << (h.id - 1)), 0);
    if (unseen.length && !g.done && V.gameMask.some((v) => v & bits)) {
      const rgba = V.gl.readCanvas(), rect = V.canvas.getBoundingClientRect(), exclude = [];
      V.gameBackgrounds = {};
      for (const el of [V.gameBar, V.perfLab, V.fpsLab, V.ui.driveExtras, ...info().toolbar.querySelectorAll('button,select')]) if (el && !el.hidden && el.getClientRects().length) {
        const r = el.getBoundingClientRect(); exclude.push([(r.left - rect.left) / rect.width * V.gl.cw, (r.top - rect.top) / rect.height * V.gl.ch, (r.right - rect.left) / rect.width * V.gl.cw, (r.bottom - rect.top) / rect.height * V.gl.ch]);
      }
      for (const h of unseen) {
        const legacy = g.rules === 'legacy', background = legacy ? null : gameBackground(h.id);
        V.gameBackgrounds[h.id] = background;
        const pixel = RF.DriveGame.firstLit({ rgba, background, legacy, cssW: rect.width, cssH: rect.height, exclude, mask: legacy ? V.gameMask : V.gameBodyMask, id: h.id, w: V.gl.cw, h: V.gl.ch, mw: V.p.w, mh: V.p.h, flip: info().mirrored });
        if (pixel) { h.lit = performance.now(); h.litAt = g.t; h.firstRange = RF.DriveGame.pose(g, h, g.t).s - g.x; h.firstPixel = pixel; g.seen++; }
      }
    }
    g.flashes = V.flash.n; gameText(g);
  }
  function gameText(g) {
    if (!V.gameStatus) return;
    const hits = g.results.filter((r) => r.hit).length, passes = g.results.length - hits, mean = g.reactions.length ? (g.reactions.reduce((a, b) => a + b, 0) / g.reactions.length).toFixed(2) + ' s' : 'not measured';
    const ticket = RF.DriveGame.score({ verdict: g.verdict, flashes: g.flashes }).tickets, last = g.results[g.results.length - 1];
    V.gameStatus.textContent = (g.done ? 'Run ended' : g.resume !== null ? g.clearLane && g.rules !== 'legacy' ? 'Waiting for clear lane · release Brake to resume' : 'Release Brake · cruise resumes after 2 s' : g.brake ? 'BRAKING' : g.acceleration === 'gentle' && g.v < g.speed / 3.6 - .01 ? 'Accelerating gently' : 'Hold Space or Brake') + ' · ' + (g.v * (mphOn() ? 2.236936 : 3.6)).toFixed(1) + (mphOn() ? ' mph' : ' km/h') + ' · ' + g.results.length + '/5 resolved';
    V.gameCard.hidden = !g.done;
    if (g.done) {
      V.gameBar.classList.remove('running'); musicSync(V.ui);
      if (info().o.largeCard !== false && !S(V.ui).popout && V.largeCardRun !== g) { V.largeCardRun = g; requestAnimationFrame(() => { if (S(V.ui).game === g && g.done && S(V.ui).gameMode) { V.cardPop = true; openPop(V.ui); } }); }
      V.gameBar.querySelector('[data-game="brake"]').hidden = true; V.gameBar.querySelector('[data-game="pause"]').hidden = true;
      for (const e of V.gameBar.querySelectorAll('input,select')) e.disabled = false;
      const repair = g.results.reduce((sum, r) => sum + r.repair, 0);
      V.gameCard.textContent = 'GAME SCORECARD — ' + (g.reason || (g.results.some((r) => r.conscience) ? 'Person hit: run lost · conscience cost 100' : last && last.lost ? last.tier : 'Run complete')) + '\nHazards seen: ' + g.seen + ' / ' + g.spawned + ' · mean reaction: ' + mean + ' (' + g.reactions.length + ' measured presses)\nHits: ' + hits + ' · passes: ' + passes + ' · flashed ' + g.flashes + ' cops: $' + ticket + '\nLamp Spec verdict: ' + g.verdict.toUpperCase() + (g.verdict === 'unsure' || g.verdict === 'empty' ? ' (compliance not established)' : '') + ' · repair bands total: $' + repair + '\n' + g.results.map((r) => '#' + r.id + ' ' + r.kind + ': ' + (r.hit ? r.speed.toFixed(1) + (mphOn() ? ' mph' : ' km/h') + ' impact · ' + r.damage + ' $' + r.repair + ' · liability ' + r.liability.toFixed(1) + ' (' + Math.round(r.mitigation * 100) + '% mitigation) · ' + r.tier : 'pass')).join('\n') + '\nAbsolute reach beats foreground width. Earlier light buys braking distance.\nGame flavour, not legal advice. 1500 kg energy proxy; costs and liability are invented game bands.';
      const restart = V.gameBar.querySelector('[data-game="start"]'); restart.hidden = false; restart.textContent = 'Run again'; V.gameBar.querySelector('[data-game="exit"]').hidden = false;
    }
  }
  function gameControls(ui) {
    const st = S(ui);
    if (!V.gameBar) {
      const box = V.gameBar = E('div', { class: 'drive-game', 'data-game': 'panel', hidden: '' });
      const speed = E('input', { 'data-game': 'speed', type: 'number', min: 5, max: 130, step: 5, 'aria-label': 'Game speed km/h' }), wet = E('select', { 'data-game': 'wet', 'aria-label': 'Game road condition' }), seed = E('input', { 'data-game': 'seed', type: 'number', min: 0, max: 99999, step: 1, 'aria-label': 'Game seed' });
      const reseed = E('input', { 'data-game': 'reseed', type: 'checkbox', checked: '', title: 'Pick a new random seed every run; untick to replay the same seed' });
      wet.append(E('option', { value: 'dry' }, 'dry'), E('option', { value: 'wet' }, 'wet'));
      const rules = E('select', { 'data-game': 'rules', 'aria-label': 'Hazard rules' });
      rules.append(E('option', { value: 'visible' }, 'Visible hazard'), E('option', { value: 'legacy' }, 'Original rules'));
      const lamp = E('select', { 'data-game': 'lamp', 'aria-label': 'Game lamp' });
      lamp.append(E('option', { value: 'your' }, 'your lamp'), E('option', { value: 'starter-low' }, 'starter low'), E('option', { value: 'starter-high' }, 'starter high'));
      const acceleration = E('select', { 'data-game': 'acceleration', 'aria-label': 'Acceleration after braking' });
      acceleration.append(E('option', { value: 'original' }, 'Recovery · original'), E('option', { value: 'gentle' }, 'Gentle acceleration'));
      const clearLane = E('input', { 'data-game': 'clear-lane', type: 'checkbox', checked: '' });
      const music = E('input', { 'data-game': 'music', type: 'checkbox', 'aria-label': 'Eurobeat music' }), musicWrap = E('span', { 'data-game': 'music-wrap' }, E('label', {}, music, ' ♪ Eurobeat'));
      try { music.checked = root.localStorage.getItem('flux.eurobeat') === '1'; } catch (e) { /* storage blocked: stays off */ }
      music.addEventListener('change', () => { try { root.localStorage.setItem('flux.eurobeat', music.checked ? '1' : '0'); } catch (e) { /* storage blocked: not remembered */ } if (music.checked && RF.Eurobeat) RF.Eurobeat.unlock(); musicSync(ui); });
      V.gameMusic = music;
      const pause = E('button', { type: 'button', 'data-game': 'pause' }, 'Pause');
      pause.addEventListener('click', () => { st.playing = !st.playing; ui.redrawSpec(); });
      const start = E('button', { type: 'button', 'data-game': 'start' }, 'Start run'), brake = E('button', { type: 'button', 'data-game': 'brake', 'aria-label': 'Hold to brake', 'aria-pressed': 'false' }, 'Hold: BRAKE');
      start.addEventListener('click', () => { if (music.checked && RF.Eurobeat) RF.Eurobeat.unlock(); startGame(ui); });
      // The lobby and scorecard also carry their own exit control.
      const exit = E('button', { type: 'button', 'data-game': 'exit' }, 'Exit game'); exit.addEventListener('click', () => toggleGame(ui));
      const active = () => st.game && !st.game.done && st.playing && visible();
      const hold = (held, source) => { if (!st.game) return; const now = performance.now();
        // Integrate the interval BEFORE this input with the previous brake state; never brake retroactively over a slow frame.
        if (active() && V.last) { advanceCamera(st, Math.max(0, (now - V.last) / 1000)); V.last = now; }
        const inputs = st.game.inputs || (st.game.inputs = new Set()); source = source || 'pointer'; if (!active() || source === 'all') inputs.clear(); else if (held) inputs.add(source); else inputs.delete(source); RF.DriveGame.press(st.game, inputs.size > 0, now); brake.setAttribute('aria-pressed', String(st.game.brake)); gameText(st.game); };
      brake.addEventListener('pointerdown', (e) => { e.preventDefault(); brake.setPointerCapture(e.pointerId); hold(true); });
      for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) brake.addEventListener(event, () => hold(false));
      // Non-passive touch listeners suppress iOS selection/callout without losing hold-to-brake.
      brake.addEventListener('touchstart', (e) => { e.preventDefault(); hold(true, 'touch'); }, { passive: false });
      for (const event of ['touchend', 'touchcancel']) brake.addEventListener(event, (e) => { e.preventDefault(); hold(false, 'touch'); }, { passive: false });
      box.addEventListener('contextmenu', (e) => e.preventDefault());
      document.addEventListener('keydown', (e) => { if (e.code === 'Space' && active() && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) { e.preventDefault(); if (!e.repeat) hold(true, 'keyboard'); } });
      document.addEventListener('keyup', (e) => { if (e.code === 'Space' && st.game) { e.preventDefault(); hold(false, 'keyboard'); } });
      const suspend = () => { if (st.game && !st.game.done) { hold(false, 'all'); if (st.game.pauseAt === undefined) st.game.pauseAt = performance.now(); st.playing = false; stop(); ui.redrawSpec(); } };
      root.addEventListener('blur', suspend); document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); });
      V.gameStatus = E('div', { 'data-game': 'status', role: 'status' }); V.gameCard = E('div', { 'data-game': 'card', class: 'game-card', hidden: '' });
      box.append(E('strong', {}, 'REACH > UNIFORMITY · game'), E('div', { class: 'game-setup' }, E('label', {}, 'km/h ', speed), wet, E('label', {}, 'seed ', seed), E('label', {}, reseed, ' new each run'), lamp, acceleration, rules, E('label', {}, clearLane, ' Wait for clear lane'), musicWrap, start, exit, pause, brake), V.gameStatus, V.gameCard, E('small', {}, 'Five hazards. Hold to brake; release to recover with the chosen acceleration. After a stop, hazards leave the road before recovery (at least 2 s). Gentle acceleration returns to speed at 2.5 m/s². Uncheck Wait for clear lane or choose Original rules for the previous resume. Game flavour, not legal advice.'));
      V.cv.parentElement.append(box); speed.value = Math.max(5, kmhOf()); seed.value = info().o.seed; wet.value = D.wetnessOf(info().o) > 0 ? 'wet' : 'dry';
    }
    if (V.notice) V.notice.hidden = !V.why || (st.gameMode && !V.lost);
    V.gameBar.hidden = !st.gameMode; V.gameBar.classList.toggle('running', !!st.game && !st.game.done); mount(ui);
    if (st.gameMode) ui.driveBar.setAttribute('data-noanim', '');
    musicSync(ui);
    const toggle = info().toolbar.querySelector('[data-game="toggle"]'); if (toggle) { toggle.setAttribute('aria-pressed', String(!!st.gameMode)); toggle.textContent = st.gameMode ? 'Exit game' : 'Game'; }
    // Freeze run inputs and the underlying toolbar; exit restores the owner's preferences in memory.
    for (const bar of [V.bar, ui.driveBar, ui.driveExtras]) if (bar) for (const e of bar.querySelectorAll('button,input,select')) {
      if (e.matches('[data-game="toggle"],[data-anim="popout"],[data-anim="play"]')) continue;
      if (st.gameMode) { if (e.dataset.gameWasDisabled === undefined) e.dataset.gameWasDisabled = String(e.disabled); e.disabled = true; }
      else if (e.dataset.gameWasDisabled !== undefined) { e.disabled = e.dataset.gameWasDisabled === 'true'; delete e.dataset.gameWasDisabled; }
    }
    for (const e of V.gameBar.querySelectorAll('input:not([data-game=music]),select')) e.disabled = !!st.game && !st.game.done;
    V.gameBar.querySelector('[data-game="brake"]').hidden = !st.game || st.game.done;
    V.gameBar.querySelector('[data-game="pause"]').hidden = !st.game || st.game.done;
    V.gameBar.querySelector('[data-game="pause"]').textContent = st.playing ? 'Pause' : 'Resume';
    V.gameBar.querySelector('[data-game="start"]').hidden = !!st.game && !st.game.done;
    V.gameBar.querySelector('[data-game="exit"]').hidden = !!st.game && !st.game.done;
    if (st.game) {
      if (!st.playing && !st.game.done && st.game.pauseAt === undefined) { st.game.pauseAt = performance.now(); if (st.game.inputs) st.game.inputs.clear(); RF.DriveGame.press(st.game, false, performance.now()); }
      if (st.game.ctx !== (st.gameLamp ? st.gameLamp.ctx : ui.run && ui.run.ctx) || st.game.judge !== (st.gameLamp ? st.gameLamp.ev : ui.spec && ui.spec.ev) || st.game.road !== info().rd) { st.game.done = true; st.game.reason = 'Lamp changed; start a new run'; st.playing = false; }
      gameText(st.game);
    } else { V.gameStatus.textContent = 'Choose speed, surface and seed before the run. Earlier light buys braking distance.'; V.gameCard.hidden = true; }
  }

  // ---------------------------------------------------------------- popout
  function openPop(ui) {
    const st = S(ui); if (st.popout) return;
    const pop = E('div', { class: 'drive-popout', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Drive view, large' }), head = E('div', { class: 'dp-head' }, E('strong', {}, 'Drive view')), stage = E('div', { class: 'dp-stage' });
    const close = E('button', { type: 'button', class: 'dp-close', title: 'Close (Esc)' }, '✕ Close'); close.addEventListener('click', () => closePop(ui)); head.append(E('span', { class: 'dp-hint' }, 'Esc closes'), close);
    V.popScroll = { x: root.scrollX, y: root.scrollY, focus: document.activeElement, style: document.body.getAttribute('style') };
    pop.append(head, stage); document.body.append(pop); V.pop = pop; V.popStage = stage;
    Object.assign(document.body.style, { position: 'fixed', top: -V.popScroll.y + 'px', left: -V.popScroll.x + 'px', width: '100%', overflow: 'hidden' });
    if (RF.DriveTips) RF.DriveTips.large(ui);
    st.popout = true;          // opening/closing preserves the current playback state
    V.onKey = (e) => {
      if (e.key === 'Escape' && S(ui).popout) { e.preventDefault(); e.stopPropagation(); closePop(ui); }
      if (e.key === 'Tab' && S(ui).popout) {
        const items = [...pop.querySelectorAll('button,input,select,summary,[tabindex]')].filter(b => !b.disabled && b.checkVisibility() && b.tabIndex >= 0), i = items.indexOf(document.activeElement);
        if (e.shiftKey ? i <= 0 : i < 0 || i === items.length - 1) { e.preventDefault(); items[e.shiftKey ? items.length - 1 : 0].focus(); }
      }
    };
    document.addEventListener('keydown', V.onKey, true);
    if (root.ResizeObserver) { V.ro = new ResizeObserver(() => { if (S(ui).popout) { ui.redrawSpec(); } }); V.ro.observe(stage); }
    mount(ui); (pop.querySelector('[data-anim=popout]') || close).focus(); ui.redrawSpec();   // UI step C: the header is hidden; focus lands on the large-view button (top right), which closes it
  }
  function closePop(ui) {
    const st = S(ui); if (!st.popout) return; st.popout = false; V.cardPop = false;
    document.removeEventListener('keydown', V.onKey, true); if (V.ro) { V.ro.disconnect(); V.ro = null; }
    if (RF.DriveTips) RF.DriveTips.stop();
    const pop = V.pop, saved = V.popScroll; V.pop = null; V.popStage = null;
    mount(ui); if (pop) pop.remove();
    if (saved) { if (saved.style === null) document.body.removeAttribute('style'); else document.body.setAttribute('style', saved.style); }
    ui.redrawSpec();
    const b = saved && saved.focus && saved.focus.isConnected && saved.focus !== document.body ? saved.focus : document.querySelector('[data-anim="popout"]'); if (b) b.focus({ preventScroll: true });
    if (saved) root.scrollTo({ left: saved.x, top: saved.y, behavior: 'instant' }); V.popScroll = null;
  }
  // UI step C: the layout shell (js/drive-layout.js) owns placement. layoutControls puts the readouts in their tabs, keeps the game bar
  // under the host, and lets the shell pick wide or tall from the host's size.
  function layoutControls(ui) {
    const st = S(ui), host = st.popout && V.popStage ? V.popStage : V.cv && V.cv.parentElement, L = ui.driveLayout;
    if (!host || !L) return;
    if (!V.below) V.below = E('div', { class: 'drive-below' });
    if (host.nextElementSibling !== V.below) host.after(V.below);
    V.below.hidden = !st.popout && ui.display !== 'drive';
    if (V.gameBar && V.gameBar.parentElement !== V.below) V.below.prepend(V.gameBar);
    if (V.perfLab && V.perfLab.parentElement !== L.panes.timings) L.panes.timings.append(V.perfLab);
    if (V.fpsLab && V.fpsLab.parentElement !== L.stage) L.stage.append(V.fpsLab);
    if (V.dimLab && V.dimLab.parentElement !== L.stage) L.stage.append(V.dimLab);
    RF.DriveLayout.place(ui);
  }
  function mount(ui) {
    const st = S(ui), host = st.popout && V.popStage ? V.popStage : (V.cv ? V.cv.parentElement : null); if (!host) return;
    for (const e of [ui.driveBar, document.querySelector('[data-reset=heat]')]) if (e && e.parentElement !== host) host.append(e);
    const L = ui.driveLayout;
    if (L) for (const e of [V.canvas, V.notice, host.querySelector('.drive-readout')]) if (e && e.parentElement !== L.stage) L.stage.append(e);
    if (!V.controlsRO && root.ResizeObserver) {
      // the host decides wide or tall; the stage's size is the canvas size, so a change refits the picture
      let last = '';
      V.controlsRO = new ResizeObserver(() => { const s = L.stage, k = s.clientWidth + 'x' + s.clientHeight; if (L.dragging || L.hold) { previewFit(); return; } layoutControls(ui); if (k !== last) { last = k; if (V.ui) ui.redrawSpec(); } });   // a sheet drag previews; its release re-renders
      V.controlsRO.observe(L.stage); V.controlsRO.observe(ui.driveBar);
    }
    if (L) L.onDrag = previewFit;
    layoutControls(ui);
  }
  // While the stage changes size under a finger (sheet drag) or in an animation (animateUI, L.hold) nothing re-renders; the last frame is
  // re-placed. Tall push: scaled to the stage height and centred; every shape keeps the wide view's vertical angle, so this IS the new framing
  // (sides cropped, or missing when it widens) at the old resolution. Elsewhere (a side panel opening): scaled to fit, the shape unchanged.
  // The release, or the end of the animation, re-renders.
  function previewFit() {
    const c = V.canvas, L = V.ui && V.ui.driveLayout; if (!c || !L || c.parentElement !== L.stage) return;
    const cs = c.style, w0 = parseFloat(cs.width), h0 = parseFloat(cs.height); if (!(w0 > 0 && h0 > 0)) return;
    const bw = L.stage.clientWidth, bh = L.stage.clientHeight; if (!(bw > 0 && bh > 0)) return;
    let h; if (L.tall && L.sheetMode === 'push') h = Math.max(1, Math.min(bh, bw * 4 / 3)); else if (L.tall) return; else h = Math.min(bh, bw * h0 / w0);
    const w = h * w0 / h0, top = L.tall ? (bh - h) / 2 : (bh - h) / 2;
    cs.width = w + 'px'; cs.height = h + 'px'; cs.left = (bw - w) / 2 + 'px'; cs.top = top + 'px';
  }

  // The optional ES module is loaded only on HTTP; the classic CPU app still opens from file://.
  let threeModule, threeLoading;
  const GW_MSG = 'Starting the 3D renderer…';
  function gpuFallback(why) {
    tableStripClear(); if (V.three) { V.three.dispose(); V.three = null; }
    // CPU-FALLBACK-PAUSE: a failure while the owner wanted the GPU and the sim was driving stops the sim, so the slower CPU never animates unasked. Deliberate CPU (gpuRenderer off) never reaches here.
    const st = V.ui && S(V.ui), pause = !!(st && st.playing) && !!(V.info && info().o.gpuRenderer);
    V.gkey = ''; V.gpuFailure = String(why);
    if (pause) { st.playing = false; stop(); const game = st.game; if (game && !game.done) { game.pauseAt = performance.now(); if (game.inputs) game.inputs.clear(); RF.DriveGame.press(game, false, performance.now()); } }
    V.gpuNote = 'GPU drive unavailable (' + V.gpuFailure.split('\n')[0].slice(0, 160) + '); using CPU renderer.';
    say(V.gpuNote + (pause ? ' Paused: press Drive to continue on the slower CPU renderer.' : ''));
    if (V.bar) labels(V.ui);
  }
  function gpuCreate() {                                      // first build, and the rebuild after a context restore: a few tries, then the visible CPU fallback
    try { V.three = threeModule.create(V.canvas, V.gl.gl, () => { if(V.three && V.three.modelState().error)say('Detailed car assets unavailable; using primitive cars.'); if (V.ui) V.ui.redrawSpec(); }); V.gkey = ''; V.gpuTries = 0; killWorkers(); tlMark('three renderer created'); }
    catch (e) {
      if ((V.gpuTries = (V.gpuTries || 0) + 1) >= 3) { V.gpuTries = 0; gpuFallback(e.message || e); return; }
      clearTimeout(V.gpuRetry); V.gpuRetry = setTimeout(() => { V.gpuRetry = 0; if (V.ui && V.info && info().o.gpuRenderer && !V.three && !V.lost) V.ui.redrawSpec(); }, 250 * V.gpuTries);
    }
  }
  function gpuRenderer() {
    if (!info().o.gpuRenderer) { if (V.three) { V.three.dispose(); V.three = null; V.gkey = ''; } if (V.gpuFailure) { V.gpuFailure = ''; say(''); if (V.bar) labels(V.ui); } return; }
    if (V.three || V.gpuFailure) return;
    if (root.location && root.location.protocol === 'file:') { gpuFallback('ES modules need HTTP'); return; }
    if (threeModule) { if (!V.gpuRetry) gpuCreate(); return; }
    threeImport();
  }
  // GW (claude 11-29, halo-perf): the 3D module (drive-three.js and ~15 modules under it, ~1.1 MB) used to start downloading only when Drive
  // opened, and the drive drew CPU frames until it arrived; with heavy settings one CPU frame took minutes and froze the page (old phone ~1 min,
  // Mac > 90 s: experiments/halo-perf/NOTES.md). Now the download starts once the page has loaded (unless the saved settings turn the GPU
  // renderer off), and sync() draws nothing while it is pending (Anya 11-29: the CPU renderer is compatibility only).
  function threeImport() {
    if (threeModule || threeLoading) return;
    threeLoading = import('./drive-three.js').then(m => { threeModule = m; threeLoading = null; if (V.ui) V.ui.redrawSpec(); }).catch(e => { threeLoading = null; if (V.info && info().o.gpuRenderer) gpuFallback(e.message || e); });
  }
  if (root.addEventListener && root.location && root.location.protocol !== 'file:') root.addEventListener('load', () => {
    let o = {}; try { o = JSON.parse(root.localStorage.getItem('flux/driveView') || '{}'); } catch (e) { /* storage blocked: the default, GPU renderer on */ }
    if (o.gpuRenderer !== false) setTimeout(threeImport, 0);
  });

  // ---------------------------------------------------------------- hook from drawDrive
  /* I: { rd, o (dvOpts), A (arc|null), mirrored, us, conv, lut () → the beam lookup, tm (the still picture's tone map), groundKey, setDV, toolbar } */
  // PREPARING (12-26, Anya: changing a setting froze the drive while its shaders were built). A setting that needs new shaders is tried on one frame that is never shown (drive-three.js GATE): that starts the builds.
  // Until they are ready the drive goes on with the settings of the last complete picture, or, when the scene itself changed or nothing was drawn yet, holds still; then the newest settings are drawn.
  // A shader first needed in mid-drive (a new define) holds the picture the same way. The page never waits for the driver. Direct frame() calls (benchmarks, tests) still wait, and so does everything under a test
  // driver (navigator.webdriver) unless globalThis.SL_BG_SHADERS is true: a test that sets an option and reads the picture must read that option.
  const PREP = { pending: false, hold: false, timer: 0, args: null, shown: null, told: false, tries: 0, missed: 0, rounds: 0 }, PREPARING = new Error('shaders are being prepared');
  const PREP_MSG = 'Applying: preparing the graphics…', PREP_FIRST = 'Preparing the graphics. The first time can take a minute…';
  const bgAsked = () => root.SL_BG_SHADERS === undefined ? !(root.navigator && root.navigator.webdriver) : !!root.SL_BG_SHADERS;
  const bgOn = () => !!(V.three && V.three.gate && bgAsked() && V.three.gate.can());
  const prepNote = (m) => { if (m ? V.why !== m : V.why === PREP_MSG || V.why === PREP_FIRST) say(m); };
  function prepClear() { clearTimeout(PREP.timer); PREP.pending = PREP.hold = false; PREP.shown = null; }
  function prepPoll() {
    clearTimeout(PREP.timer); PREP.timer = setTimeout(() => {
      if (!PREP.pending) return; if (!V.three || V.lost || V.glFailed) { prepClear(); return; }
      if (V.three.gate.waiting()) { prepPoll(); return; }
      PREP.pending = PREP.hold = false; PREP.rounds++; V.three.gate.flush(); sync(...PREP.args);
    }, 100);
  }
  // a hold set by the drive loop is let go by the loop; if the drive is paused or hidden before that, this does it and draws the still picture (12-26: the benchmark pauses between steps and waited for ever)
  function holdPoll() {
    clearTimeout(PREP.holdTimer); PREP.holdTimer = setTimeout(() => {
      if (!PREP.hold || PREP.pending) return; if (V.three && !V.lost && !V.glFailed && V.three.gate.waiting()) { holdPoll(); return; }
      if (V.raf && S(V.ui).playing) { holdPoll(); return; }   // the loop is running: its next frame lets go
      PREP.hold = false; prepNote(''); if (V.three && !V.lost && !V.glFailed) { V.three.gate.flush(); sync(...PREP.args); }
    }, 100);
  }
  const prepared = async () => { while (PREP.pending || PREP.hold) await new Promise((r) => setTimeout(r, 50)); };
  // the frame after a settings change; before = the scene source as it was, to tell a new scene from a new look
  function drawChanged(I, before) {
    if (!bgOn()) { frame(); prepNote(''); return; }
    if (PREP.rounds > 8) { clearTimeout(PREP.timer); PREP.pending = PREP.hold = false; PREP.rounds = 0; V.three.gate.flush(); frame(); prepNote(''); return; }   // everything asked for was built, eight times over, and something is still missing: draw the old way, waiting for the driver
    if (frame(true) !== PREPARING) { PREP.rounds = 0; V.three.gate.trim(); clearTimeout(PREP.timer); PREP.pending = PREP.hold = false; PREP.shown = Object.assign({}, I, { o: Object.assign({}, I.o) }); prepNote(''); return; }
    PREP.pending = true; const old = PREP.shown; prepNote(old ? PREP_MSG : PREP_FIRST);
    if (old && V.src === before && !S(V.ui).game) { V.info = old; prepare(layout()); V.three.gate.flush(); PREP.hold = false; if (!S(V.ui).playing && frame(true) === PREPARING) PREP.hold = true; }
    else PREP.hold = true;
    prepPoll();
  }
  function sync(ui, cv, I) {
    PREP.args = [ui, cv, I];
    V.ui = ui; V.cv = cv; V.info = I; const st = S(ui);
    if (st.game) Object.assign(I.o, st.gameOptions);
    if (st.popout && !popValid(ui)) closePop(ui);
    topButtons(ui, I.toolbar, I.setDV); bars(ui, I.setDV);
    if (!V.bar.parentElement) ui.driveExtras.append(V.bar);
    if (!st.popout) mount(ui);
    if (!supported(I.o)) { if (st.popout) closePop(ui); st.playing = false; }
    labels(ui); gameControls(ui);
    const want = supported(I.o) && (st.view === 'anim' || st.popout);
    detailsSync(want);
    endlessDetailsSync(want);
    if (!want) { stop(); killWorkers(); if (V.canvas) V.canvas.hidden = true; return; }
    if (V.lost && !V.glFailed) { stop(); return; }
    if (!ensureCanvas()) { st.playing = false; if (V.canvas) V.canvas.hidden = true; if (st.popout) closePop(ui); labels(ui); return; }
    V.canvas.hidden = false; mount(ui);
    if (!visible()) { stop(); return; }
    try {
      gpuRenderer();
      // GW: the GPU renderer is on but not up yet (its module is downloading, or create() is retrying): draw nothing, no CPU frame.
      // The import's redrawSpec (or the retry timer) runs sync() again when it is ready; a pressed Drive resumes then (st.playing is kept).
      if (I.o.gpuRenderer && !V.three && !V.gpuFailure) { stop(); if (V.why !== GW_MSG) say(GW_MSG); return; }
      if (V.why === GW_MSG) say('');
      if (V.three && bgAsked() && !V.three.gate.can() && !PREP.told) { PREP.told = true; stop(); say(PREP_FIRST); setTimeout(() => sync(...PREP.args), 60); return; }   // no background building here (Firefox): say so before the page stands still
      const sz = layout(), srcWas = V.src;
      if (I.o.expMode === 'auto' && I.tm) { const ak = I.groundKey + '|' + I.o.ev; if (!V.kAuto || V.autoKey !== ak) { V.kAuto = I.tm.k; V.autoKey = ak; } } else V.kAuto = null;      // auto exposure would flicker as the scene moves: frozen at the still picture's
      prepare(sz);
      if (I.o.mountainPass && !V.three && !V.gpuFailure) say('Mountain pass: CPU fallback stays flat; enable GPU drive renderer for elevation.');
      else if (I.o.mountainPass && V.three && !V.gpuFailure) { if (V.why && V.why.startsWith('Mountain pass')) say(''); protoNote(true); }   // clears a stale CPU-fallback line from before the GPU came up
      else { protoNote(false); if (V.why && V.why.startsWith('Mountain pass')) say(''); }
      if (st.playing && mt()) workerCfg();      // playing on the workers: the loop draws the next frame
      else drawChanged(I, srcWas);
      if (st.playing) go(); else stop();
    } catch (e) {
      if (!recovery()) throw e;
      if (V.gl.gl.isContextLost()) contextLost({ preventDefault() {} });
      else contextFallback('Drive graphics failed: ' + (e.message || e));
    }
  }
  // ---------------------------------------------------------------- scene details (the overlay; the registry is js/scene-details.js)
  // Off costs nothing: no timer, no DOM. On: a panel refreshed about 4 times a second from a snapshot. The snapshot only READS the drive
  // state (no traffic advance, no scenery activation, no draw), so turning the panel on cannot change the next frame.
  const DETAIL_MS = 250, DEG = Math.PI / 180;
  const detailsOn = () => !!(V.info && V.info.o.sceneDetails);
  // the direction from our lamps (their mean position) to the driver's eye at car, eye 1.1 m up as eyeLux has it
  function driverDir(p, car) {
    const q = p.A ? p.A.at(car.rel, car.off) : { p: [car.rel, car.off] }; let x = 0, y = 0, z = 0;
    for (const L of p.lamps) { x += L[0]; y += L[1]; z += L[2]; }
    const n = p.lamps.length || 1;
    return [q.p[0] - x / n, q.p[1] - y / n, 1.1 - z / n];
  }
  // Peaks: one lux per oncoming car per drawn frame while the overlay is on (cheap), and at each tick. A new scene or a seek back
  // more than 50 m starts them again. Reads V.flash (set by countFlashes this frame), so it draws nothing and advances nothing.
  function detailsSample() {
    const f = V.flash; if (!f || !f.cars || !f.p) return;
    const dist = S(V.ui).dist;
    if (!V.peaks || V.peaksSrc !== V.src || (V.peaksDist !== undefined && dist < V.peaksDist - 50)) V.peaks = new Map();
    V.peaksSrc = V.src; V.peaksDist = dist;
    RF.SceneDetails.samplePeaks(V.peaks, f.cars.filter((c) => c.kind === 'oncoming'), (c) => eyeLux(f.p, c));
  }
  function detailState() {
    const I = info(), o = I.o, st = S(V.ui), src = V.src, p = V.p, dist = st.dist, M = RF.SceneDetails;
    const pass = !!(p && p.mountainPass), kHere = curvatureAt(src, dist);   // elevatedView runs the 3D pipeline flat; only the pass is 'mountain pass'
    let tight = 0; for (let x = dist; x <= dist + 100; x += 10) tight = Math.max(tight, Math.abs(curvatureAt(src, x)));
    const f = V.flash, cp = f && f.p ? f.p : p, cars = f && f.cars ? f.cars.filter((c) => c.kind === 'oncoming') : [];
    const oncoming = o.oncoming && cp ? M.oncomingRows(cars, 5, (c) => eyeLux(cp, c), (c) => M.angleDeg([Math.cos(cp.yaw || 0), Math.sin(cp.yaw || 0), 0], driverDir(cp, c)), V.peaks || new Map()) : [];
    const glare = D.glareStrength(D.capGlare(o.glare)) > 0, sources = V.frameGlare || [];
    // hazards: the frame's placed people and deer (not traffic), seen from the driver's eye; occlusion and lit tests use the frame's objects and our beam
    const beamAt = (dx, dy, dz, side) => D.ownBeamAt(p, dx, dy, dz, side), placed = V.framePlaced, objs = placed ? (Array.isArray(placed) ? placed : placed.objects || []) : [];
    const people = !!o.people, animals = !!o.animals, eye = eyeOf(p);
    const hazardList = objs.filter((ob) => !ob.traffic && ((ob.cls === 'person' && people) || (ob.cls === 'deer' && animals)));
    // one actor is several parts (a pedestrian ~4, a deer ~9) sharing a modelId; cylinders carry z0/z1, not z
    const actors = new Map();
    for (const ob of hazardList) { const k = String(ob.modelId ?? ob.id); if (!actors.has(k)) actors.set(k, []); actors.get(k).push({ x: ob.x, y: ob.y, z: ob.z !== undefined ? ob.z : ((ob.z0 || 0) + (ob.z1 || 0)) / 2 }); }
    const hazards = (people || animals) && p ? M.hazardCounts([...actors.values()], { eye, hfov: p.hfov, occludedAt: (P) => D.occluded(P, eye, objs), luxAt: (P) => M.faceLux(p.lamps, beamAt, P, [-1, 0, 0]) }) : null;
    // beam reach: the far edge of the lit stretch on our own lane centre (lateral offset 0: the lamps sit at +-0.7 m, the oncoming lane at lane), where our road illuminance falls below 1 lx (walk to 300 m)
    const reach = p && p.lamps ? M.litEdge((d) => { const q = p.A ? p.A.at(d, 0).p : [d, 0]; return M.roadLux(p.lamps, beamAt, q[0], q[1]) >= 1; }, 1, 300, 1) : null;
    return {
      speedKmh: autoSpeedKmh(st, o.speed), mph: mphOn(),
      highMode: V.highMode || 'off', autoReason: V.autoSt ? V.autoSt.reason : 'clear',
      afs: !!o.afs, afsYawDeg: st.lighting ? st.lighting.yaw / DEG : 0,
      radius: kHere ? 1 / Math.abs(kHere) : Infinity, radius100: tight ? 1 / tight : Infinity,
      pass, gradePct: pass ? 100 * RF.Touge.profile(dist).grade : null, bankPct: pass ? 100 * RF.Touge.bank(dist) : null,
      oncomingOn: !!o.oncoming, oncoming,
      glareOn: glare, glareName: D.glareLevel(D.capGlare(o.glare)), veil: D.veilAt([1, 0, 0], sources), veilTop: M.topSource([1, 0, 0], sources),
      ev: o.ev, white: V.white === undefined ? null : V.white,
      hazardsOn: people || animals, hazards, reach, lamp: 'built-in',
      road: o.freeRoad && RF.Touge.plan && RF.RoadUI ? RF.RoadUI.details(o, dist) : null, look: { nightSky: o.nightSky, moonShadows: o.moonShadows, fogLight: o.fogLight, bounceLight: o.bounceLight, suspension: o.suspension, carModels: o.carModels, rainFall: o.rainFall, windscreen: o.windscreen, roadWear: o.roadWear, carBeamLimit: o.carBeamLimit, streakLimit: o.streakLimit, roadFilm: o.roadFilm, drySoft: o.drySoft, eyeModel: o.eyeModel, driverAge: o.driverAge, wetness: D.wetnessOf(o) },
      cars: src && src.traffic && p ? ((all) => ({ ahead: all.filter((c) => c.kind === 'preceding' && c.rel > 0).map((c) => c.rel), behind: all.filter((c) => c.kind === 'preceding' && c.rel <= 0).map((c) => -c.rel), oncoming: all.filter((c) => c.kind === 'oncoming').length }))(trafficCars(src, dist, st.t)) : null,
    };
  }
  // frenchie (dryStreaks): the wet-sheen path gate — wetness > 0, or the dry-pavement streak floor when dryStreaks is on
  const sheenOn = (o) => (D.wetnessOf(o) > 0 || o.dryStreaks === true) && !!o.wetSheen;
  // STATE DUMP (owner 10-29): Performance > Debug saves what is needed to come back to this spot (options, pose, where, readouts) as a
  // JSON file, and loads one back. Loading sets the exact saved values, with no migrateProfile default swap: a repro must not drift.
  // Keys this build does not know are dropped and listed; keys the file lacks take the current default and are listed. Traffic logic
  // (IDM) cars depend on their history, so a load starts a fresh seeded stream at the saved spot: scripted traffic comes back exactly,
  // IDM traffic only approximately. `where`, `readouts`, `cars` and `env` are for reading; a load uses only `options` and `pose`.
  const STATE_KIND = 'flux-state', STATE_VERSION = 1;
  const plain = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));
  function whereAt(o, dist) {
    const k = Math.floor(dist / TILE_LEN), w = { dist, tileIndex: k, tileLen: TILE_LEN, seed: (+o.seed || 0) | 0 };   // one seed drives scenery, tiles and traffic
    if (o.mountainPass) { const pr = RF.Touge.profile(dist); Object.assign(w, { road: 'mountain pass', tileKind: RF.Touge.tile(0, k).kind, gradePct: 100 * pr.grade, bankPct: 100 * RF.Touge.bank(dist) }); }
    else if (o.tiles) { const ps = o.endlessPreset || 'off', cp = ps === 'custom' ? parseCustomPreset(o.endlessPresetCustom) : null;   // the readout must see the same preset/custom as the render (was 2-of-4 args)
      const et = o.endlessRoad ? endlessTile(w.seed, k, ps, cp, o.endlessAxes || '') : null; Object.assign(w, { road: 'tiles', tileKind: et ? et.kind + ' · ' + et.biome : roadTile(w.seed, k).kind });   // §2-endless: the readout names the biome too
      if (o.endlessRoad && o.elevatedView) { const h = endlessElev(w.seed, ps, !!o.tileTerrain, cp, o.endlessAxes || ''); w.gradePct = +(100 * (h(dist + 50) - h(dist - 50)) / 100).toFixed(1); } }
    else Object.assign(w, { road: o.scene || 'road', lapLen: PERIOD, lap: Math.floor(dist / PERIOD), inLap: dist - PERIOD * Math.floor(dist / PERIOD) });
    return w;
  }
  // 12-24 (Anya): what the options and the position do not say. live: the simulated cars, the high-beam switch, the eye's adaptation and the endless road's
  // re-plans (kind of road changed mid-drive). beams: the beam tables in use that another browser would not have (our design, saved library beams).
  function liveState(ui, o, st) {
    const tr = V.src && V.src.traffic, s = tr && tr.state, plan = RF.Touge.plan;
    return { highMode: V.highMode || 'off', high: !!V.high, adapt: V.adapt ? plain(V.adapt) : null, road: plan ? { seed: plan.seed, log: plain(plan.log || []) } : null,
      traffic: s ? plain({ ...s, prevX: s.prevX ? [...s.prevX] : null, seen: [...s.seen] }) : null };
  }
  function stateBeams(o) {
    const I = info(), pack = (id, e) => ({ id, beam: RF.Beams.serialise(RF.Beams.fromLut(e.lut, { name: e.name, beamKind: e.beamKind, conv: e.conv, colour: e.colour || undefined })) }), own = (id, kind) => { const e = id && !String(id).startsWith('builtin:') ? libFind(id, kind) : null; return e ? pack(id, e) : null; };
    const pool = shufOn(o) ? poolOfBeams(poolItems(o), o, false, beamRGB) : null, ids = pool ? pool.entries.map((e) => e.id) : [];
    return { low: o.ownLow && o.ownLow !== 'design' ? own(o.ownLow, 'low') : pack('state:design', { lut: I.lut(), name: 'design in the saved state', beamKind: 'low', conv: I.conv || 'A', colour: sourceColour(I) }), high: own(o.ownHigh, 'high'), pool: pool ? poolItems(o).filter((e) => !e.builtin && ids.includes(e.id)).map((e) => pack(e.id, e)) : null, poolBundled: ids.filter((id) => id.startsWith('builtin:')) };   // the bundled samples ship with the app: names only
  }
  // Puts the beams a file carries into this session (never into the library) and returns the option changes they need.
  function takeBeams(b, opts) {
    LIB.loaded = []; V.statePool = null; V.stateBundled = null; if (!b || b.error) return {};
    const unpack = (q) => { const m = RF.Beams.parse(q.beam); return { id: q.id, name: m.name, beamKind: m.beamKind, conv: m.conv, colour: m.colour || null, lut: RF.Beams.toLut(m), persisted: false }; }, out = {};
    for (const q of [b.low, b.high]) if (q && (q.id === 'state:design' || !libFind(q.id))) LIB.loaded.push(unpack(q));
    if (b.low && b.low.id === 'state:design' && (!opts.ownLow || opts.ownLow === 'design')) out.ownLow = 'state:design';
    if (b.pool) { V.statePool = b.pool.map(unpack); V.stateBundled = b.poolBundled || []; }
    return out;
  }
  function stateDump(ui, full) {   // full: with the beam tables, for the saved file (the benches call this often)
    const o = ui.dvOpts || {}, st = S(ui), safe = (f) => { try { return f(); } catch (e) { return { error: String(e && e.message || e) }; } };
    return {
      kind: STATE_KIND, version: STATE_VERSION, saved: new Date().toISOString(), defaultsVersion: RF.Options.DEFAULTS_VERSION,
      options: plain(o),
      changed: safe(() => { const d = RF.Options.defaults(), c = {}; for (const k of Object.keys(o)) if (JSON.stringify(o[k]) !== JSON.stringify(d[k])) c[k] = plain(o[k]); return c; }),
      pose: plain({ dist: st.dist, t: st.t, total: st.total, playing: !!st.playing, camera: st.camera || null }),
      where: safe(() => whereAt(o, st.dist || 0)),
      live: safe(() => liveState(ui, o, st)), ...(full ? { beams: safe(() => stateBeams(o)) } : {}),
      readouts: safe(() => detailsSnapshot().rows.filter((r) => !r.na).map((r) => ({ id: r.id, label: r.label, shown: r.shown }))),
      cars: safe(() => ((V.flash && V.flash.cars) || []).map((c) => ({ kind: c.kind, x: c.x, y: c.y, v: c.v, dx: c.x - st.dist })).sort((a, b) => Math.abs(a.dx) - Math.abs(b.dx)).slice(0, 8)),
      env: safe(() => { const z = size(), L = ui.driveLayout || {}; return { renderer: stats().renderer, sim: [z.W, z.H], css: [Math.round(z.cssW), Math.round(z.cssH)], dpr: z.dpr, scale: z.scale, layout: L.mode || null, stacked: !!L.tall, userAgent: typeof navigator === 'object' ? navigator.userAgent : '' }; }),
    };
  }
  // Pure: a parsed dump -> { opts, pose, ignored, missing } or { error }. opts is the whole option set (defaults under the saved values).
  function readState(dump) {
    if (!dump || typeof dump !== 'object' || dump.kind !== STATE_KIND) return { error: 'Not a Flux state file (no "kind": "' + STATE_KIND + '").' };
    if (!(dump.version <= STATE_VERSION)) return { error: 'State file version ' + dump.version + ' is newer than this build reads (' + STATE_VERSION + ').' };
    const saved = dump.options && typeof dump.options === 'object' ? dump.options : {}, d = RF.Options.defaults(), opts = Object.assign({}, d), ignored = [], missing = [];
    const known = (k) => { const e = RF.Options.byId[k]; return !RF.Options.RETIRED_KEYS.includes(k) && (k in d || !!(e && e.kind === 'extra')); };   // 'extra' options (ownLow, wetness, ...) have no default but are saved: keep them
    for (const k of Object.keys(saved)) { if (k === 'defaultsVersion') continue; if (known(k)) opts[k] = plain(saved[k]); else ignored.push(k); }
    for (const k of Object.keys(d)) if (!(k in saved)) missing.push(k);
    const live = dump.live && !dump.live.error ? dump.live : null, p = dump.pose || {}, num = (v) => (Number.isFinite(+v) ? +v : 0);
    return { opts, pose: { dist: num(p.dist), t: num(p.t), total: num(p.total), camera: p.camera && typeof p.camera === 'object' ? plain(p.camera) : null }, ignored, missing, live, beams: dump.beams || null };
  }
  // Applies a parsed dump, paused at the saved spot. Returns the message for the Debug row.
  function loadState(ui, dump, setDV) {
    if (ui.dvBase) return 'Leave the game before loading a state.';
    const r = readState(dump); if (r.error) return r.error;
    let beamNote = ''; try { Object.assign(r.opts, takeBeams(r.beams, r.opts)); } catch (e) { console.warn('saved state: beams not read', e); beamNote = ' The beams in the file could not be read (' + (e.message || e) + ').'; }
    for (const k of Object.keys(ui.dvOpts)) if (!(k in r.opts) && RF.Options.byId[k]) delete ui.dvOpts[k];   // a setting the file does not have goes back to unset; it used to keep whatever was on before (wetness, glare model: 12-24)
    Object.assign(ui.dvOpts, r.opts);
    const st = S(ui), live = r.live || {};
    if (HIGH_MODES.includes(live.highMode)) { V.highMode = live.highMode; V.high = !!live.high; V.autoT = undefined; V.autoSt = { high: V.high, timer: 0, reason: 'clear' }; V.autoShown = null; }
    V.stateTraffic = live.traffic ? { ...plain(live.traffic), seen: new Set(live.traffic.seen || []), prevX: live.traffic.prevX ? new Map(live.traffic.prevX) : undefined } : null;
    V.stateRoad = live.road || null; Object.assign(st, { dist: r.pose.dist, t: r.pose.t, total: r.pose.total, camera: r.pose.camera, lighting: null, pitch: null, acceleration: 0 });
    if (V.src && V.src.traffic) V.src.traffic.state = null;   // a fresh seeded stream at the saved spot
    V.peaks = null; V.adapt = live.adapt || null;
    setDV(ui, 'playing', false);   // one save of the whole set, then the redraw
    if (V.fillOwn) V.fillOwn();   // a saved library / built-in beam must be fetched and shown, not left as the design fallback
    const w = dump.where || {}, list = (a) => a.slice(0, 6).join(', ') + (a.length > 6 ? ' +' + (a.length - 6) : '');
    // BA2/glm5.2: name the beam fallback the silent drop causes, so a photometric repro does not silently measure the design lamp.
    // ownLow is our low beam (and, in onMode 'symmetric', the oncoming cars' beam); ownHigh is our high beam. Both are kind 'extra',
    // so a workspace predating the readState 'extra'-keep fix (main 6541ccf) drops them and falls back to 'design' / 'generic'.
    const beamFall = [], beamPending = [];
    if (r.ignored.includes('ownLow')) beamFall.push('low beam fell back to our design' + (r.opts.onMode === 'symmetric' ? ' (oncoming traffic too)' : ''));
    if (r.ignored.includes('ownHigh')) beamFall.push('high beam fell back to generic');
    if (r.opts.ownLow && r.opts.ownLow !== 'design' && !libFind(r.opts.ownLow, 'low')) beamPending.push('low ' + r.opts.ownLow + (String(r.opts.ownLow).startsWith('builtin:') ? ' (loading)' : ' (unresolved)'));
    if (r.opts.ownHigh && r.opts.ownHigh !== 'generic' && !libFind(r.opts.ownHigh, 'high')) beamPending.push('high ' + r.opts.ownHigh + (String(r.opts.ownHigh).startsWith('builtin:') ? ' (loading)' : ' (unresolved)'));
    return 'Loaded: ' + [w.road, w.tileKind, Math.round(r.pose.dist) + ' m'].filter(Boolean).join(' · ') + '. Paused.' + beamNote
      + (r.ignored.length ? ' Not in this build (dropped): ' + list(r.ignored) + '.' : '') + (beamFall.length ? ' ' + beamFall.join('; ') + '.' : '') + (beamPending.length ? ' Beam reference loading: ' + beamPending.join('; ') + '.' : '') + (r.missing.length ? ' Not in the file (default): ' + list(r.missing) + '.' : '');
  }
  function detailsSnapshot() {
    const s = detailState(), M = RF.SceneDetails;
    return { t: performance.now(), rows: M.METRICS.map((m0) => { const m = typeof m0.unit === 'function' ? Object.assign({}, m0, { unit: m0.unit(s) }) : m0, na = m.applies(s), value = na ? null : m.read(s); return { id: m.id, group: m.group, label: m.label, unit: m.unit, na, value, shown: M.display(m, value, na) }; }) };
  }
  function detailsRender(snap) {
    const M = RF.SceneDetails;
    if (!V.detailsEl) {
      const el = E('section', { class: 'drive-details', 'data-anim': 'scene-details-panel', 'aria-label': 'Scene details' });
      let g = null;
      for (const m of M.METRICS) {
        if (!g || g.getAttribute('data-group') !== m.group) { g = E('div', { class: 'dd-group', 'data-group': m.group }, E('div', { class: 'dd-head' }, M.GROUPS[m.group])); el.append(g); }
        g.append(E('div', { class: 'dd-row', 'data-metric': m.id }, E('span', { class: 'dd-label' }, m.label), E('output', { class: 'dd-value' })));
      }
      V.detailsEl = el;
    }
    for (const r of snap.rows) {
      const row = V.detailsEl.querySelector('[data-metric="' + r.id + '"]'); if (!row) continue;
      row.classList.toggle('na', !!r.na); row.title = r.na ? 'Not applicable here: ' + r.na : '';
      row.querySelector('.dd-value').textContent = Array.isArray(r.shown) ? r.shown.join('\n') : r.shown;
    }
  }
  function detailsPause() { if (V.detailsTimer) { clearInterval(V.detailsTimer); V.detailsTimer = 0; } }
  function detailsTick() {
    if (!detailsOn()) { detailsSync(false); return; }
    detailsSample();
    const snap = V.detailsSnap = detailsSnapshot();
    const L = V.ui.driveLayout, host = L ? L.panes.details : null;   // UI step C: the Details tab
    if (!host) return;
    detailsRender(snap);
    if (V.detailsEl.parentElement !== host) host.append(V.detailsEl);
  }
  // run = the drive view is shown. The timer runs only while the overlay is on AND shown; otherwise it is cleared and the panel removed.
  function detailsSync(run) {
    if (run && detailsOn()) { if (!V.detailsTimer) { V.detailsTimer = setInterval(detailsTick, DETAIL_MS); V.peaks = new Map(); } detailsTick(); return; }
    detailsPause();
    if (V.detailsEl) { V.detailsEl.remove(); V.detailsEl = null; }
    V.detailsSnap = null;
  }
  // the same numbers the panel shows, from the last tick (a copy, so a caller cannot change the snapshot)
  const detailsStats = () => V.detailsSnap ? { t: V.detailsSnap.t, rows: V.detailsSnap.rows.map((r) => Object.assign({}, r)) } : null;

  // a hidden tab stops the loop; showing it again redraws (which restarts it)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (V.ui) { if (document.visibilityState === 'hidden') { stop(); detailsPause(); endlessDetailsPause(); } else if (V.info) { if (S(V.ui).popout && !popValid(V.ui)) closePop(V.ui); else V.ui.redrawSpec(); } } });

  // ---------------------------------------------------------------- endless road details (like scene details, for endless-road data only)
  const endlessDetailsOn = () => !!(V.info && V.info.o.endlessDetails);
  // Data we can collect without advancing traffic, activating scenery or drawing anything.
  function endlessDetailState() {
    const I = info(), o = I.o, st = S(V.ui), p = V.p, dist = st.dist || 0;
    const seed = (+o.seed || 0) | 0, TILE_LEN = 200, k = Math.floor(dist / TILE_LEN);
    const settings = o.endlessAxes || '';
    const onTiles = !!(o.tiles && o.endlessRoad);

    // (1) roadClass + settlement
    let settlement = 'n/a', roadClass = 'n/a', speedLimit = null;
    if (onTiles && RF.EndlessSettlementRoad) {
      const sr = RF.EndlessSettlementRoad.settlementRoadAt(seed, k, settings);
      if (sr) { settlement = sr.settlement; roadClass = sr.roadClass; speedLimit = sr.speedLimit; }
    }

    // (2) tile position
    const tilePos = { seed, k, dist };

    // (3) traffic params
    let traffic = null;
    if (onTiles && RF.EndlessTraffic) {
      traffic = RF.EndlessTraffic.trafficAt(seed, k, settings);
    }

    // (4) beam: yaw, pitch, wetness, scatter gain, high beam, own beam name
    const beam = {
      yaw: p ? p.yaw || 0 : 0,
      pitch: p ? p.pitch || 0 : 0,
      wetness: D.wetnessOf(o),
      scatterGain: o.scatterGain,
      highMode: V.highMode || 'off',
      ownLow: o.ownLow || 'design',
      ownHigh: o.ownHigh || 'generic',
    };

    // (5) cover + water
    let coverWater = null;
    if (onTiles && RF.EndlessCoverWater) {
      coverWater = RF.EndlessCoverWater.coverWaterAt(seed, k, settings);
    }

    // (6) renderer + FPS
    const s = stats();

    return { onTiles, settlement, roadClass, speedLimit, tilePos, traffic, beam, coverWater, renderer: s.renderer, fps: s.fps };
  }

  function endlessDetailsRender(d) {
    if (!V.endlessDetailsEl) {
      const el = E('section', { class: 'drive-details', 'data-anim': 'endless-details-panel', 'aria-label': 'Endless road details' });
      // section 1: road
      const s1 = E('details', { class: 'dd-group' }, E('summary', {}, 'Road'),
        E('div', { 'data-metric': 'ed-settlement' }, E('span', { class: 'dd-label' }, 'Settlement'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-roadclass' }, E('span', { class: 'dd-label' }, 'Road class'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-speedlimit' }, E('span', { class: 'dd-label' }, 'Speed limit'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-tilepos' }, E('span', { class: 'dd-label' }, 'Tile'), E('output', { class: 'dd-value' })));
      el.append(s1);
      // section 2: traffic
      const s2 = E('details', { class: 'dd-group' }, E('summary', {}, 'Traffic'),
        E('div', { 'data-metric': 'ed-onmode' }, E('span', { class: 'dd-label' }, 'On mode'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-safegap' }, E('span', { class: 'dd-label' }, 'Safe gap ×'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-truck' }, E('span', { class: 'dd-label' }, 'Truck frac'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-onkcd' }, E('span', { class: 'dd-label' }, 'On Kcd ms'), E('output', { class: 'dd-value' })));
      el.append(s2);
      // section 3: beam
      const s3 = E('details', { class: 'dd-group' }, E('summary', {}, 'Beam'),
        E('div', { 'data-metric': 'ed-ownlow' }, E('span', { class: 'dd-label' }, 'Own low'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-ownhigh' }, E('span', { class: 'dd-label' }, 'Own high'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-highmode' }, E('span', { class: 'dd-label' }, 'High mode'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-yaw' }, E('span', { class: 'dd-label' }, 'Yaw'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-pitch' }, E('span', { class: 'dd-label' }, 'Pitch'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-wetness' }, E('span', { class: 'dd-label' }, 'Wetness'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-scatter' }, E('span', { class: 'dd-label' }, 'Scatter gain'), E('output', { class: 'dd-value' })));
      el.append(s3);
      // section 4: cover + water
      const s4 = E('details', { class: 'dd-group' }, E('summary', {}, 'Cover + water'),
        E('div', { 'data-metric': 'ed-cover' }, E('span', { class: 'dd-label' }, 'Cover'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-water' }, E('span', { class: 'dd-label' }, 'Water'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-trees' }, E('span', { class: 'dd-label' }, 'Trees'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-bushes' }, E('span', { class: 'dd-label' }, 'Bushes'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-deer' }, E('span', { class: 'dd-label' }, 'Deer'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-fence' }, E('span', { class: 'dd-label' }, 'Fence'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-foliage' }, E('span', { class: 'dd-label' }, 'Foliage'), E('output', { class: 'dd-value' })));
      el.append(s4);
      // section 5: renderer
      const s5 = E('details', { class: 'dd-group' }, E('summary', {}, 'Renderer'),
        E('div', { 'data-metric': 'ed-renderer' }, E('span', { class: 'dd-label' }, 'Renderer'), E('output', { class: 'dd-value' })),
        E('div', { 'data-metric': 'ed-fps' }, E('span', { class: 'dd-label' }, 'FPS'), E('output', { class: 'dd-value' })));
      el.append(s5);
      V.endlessDetailsEl = el;
    }
    const el = V.endlessDetailsEl;
    const set = (id, v) => { const r = el.querySelector('[data-metric="' + id + '"]'); if (r) r.querySelector('.dd-value').textContent = v; };
    const s = d.onTiles ? '' : ' (not on an endless road)';
    set('ed-settlement', d.settlement + s);
    set('ed-roadclass', d.roadClass + s);
    set('ed-speedlimit', d.speedLimit !== null && d.speedLimit !== undefined ? String(d.speedLimit) + ' km/h' : s || 'n/a');
    set('ed-tilepos', 'seed ' + d.tilePos.seed + ' k ' + d.tilePos.k + ' dist ' + Math.round(d.tilePos.dist) + ' m');
    if (d.traffic) {
      set('ed-onmode', d.traffic.onMode);
      set('ed-safegap', d.traffic.safeGapMul.toFixed(2));
      set('ed-truck', d.traffic.truckFraction.toFixed(3));
      set('ed-onkcd', d.traffic.onKcdMs + ' ms');
    } else { set('ed-onmode', s || 'n/a'); set('ed-safegap', s || 'n/a'); set('ed-truck', s || 'n/a'); set('ed-onkcd', s || 'n/a'); }
    set('ed-ownlow', d.beam.ownLow);
    set('ed-ownhigh', d.beam.ownHigh);
    set('ed-highmode', d.beam.highMode);
    set('ed-yaw', d.beam.yaw.toFixed(2) + ' rad');
    set('ed-pitch', d.beam.pitch.toFixed(2) + ' rad');
    set('ed-wetness', d.beam.wetness.toFixed(2));
    set('ed-scatter', d.beam.scatterGain);
    if (d.coverWater) {
      set('ed-cover', d.coverWater.cover);
      set('ed-water', d.coverWater.water);
      set('ed-trees', String(d.coverWater.trees));
      set('ed-bushes', String(d.coverWater.bushes));
      set('ed-deer', d.coverWater.deer.toFixed(2));
      set('ed-fence', String(d.coverWater.fence));
      set('ed-foliage', d.coverWater.foliageDensity.toFixed(2));
    } else { for (const id of ['ed-cover','ed-water','ed-trees','ed-bushes','ed-deer','ed-fence','ed-foliage']) set(id, s || 'n/a'); }
    set('ed-renderer', d.renderer);
    set('ed-fps', d.fps.toFixed(1) + ' fps');
  }

  function endlessDetailsPause() { if (V.endlessDetailsTimer) { clearInterval(V.endlessDetailsTimer); V.endlessDetailsTimer = 0; } }
  function endlessDetailsTick() {
    if (!endlessDetailsOn()) { endlessDetailsSync(false); return; }
    const d = endlessDetailState();
    const L = V.ui.driveLayout, host = L ? L.panes.details : null;
    if (!host) return;
    endlessDetailsRender(d);
    if (V.endlessDetailsEl.parentElement !== host) host.append(V.endlessDetailsEl);
  }
  function endlessDetailsSync(run) {
    if (run && endlessDetailsOn()) { if (!V.endlessDetailsTimer) V.endlessDetailsTimer = setInterval(endlessDetailsTick, DETAIL_MS); endlessDetailsTick(); return; }
    endlessDetailsPause();
    if (V.endlessDetailsEl) { V.endlessDetailsEl.remove(); V.endlessDetailsEl = null; }
  }

  // ---------------------------------------------------------------- numbers for tests and the report
  const pct = (a, q) => { if (!a || !a.length) return 0; const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * q))]; };
  function stats() {
    const t = V.times, iv = []; for (let i = 1; i < t.length; i++) iv.push(t[i] - t[i - 1]); iv.sort((a, b) => a - b);
    const med = iv.length ? iv[iv.length >> 1] : 0, c = V.cpu;
    const all = V.profiles || [], recent = all.filter((r) => r.at >= (all.length ? all[all.length - 1].at : 0) - 1000);
    return { swivel: V.p && V.p.yaw || 0, cornering: V.p ? [V.p.cornerLeft || 0, V.p.cornerRight || 0] : [0,0], renderer: V.three ? 'three' : 'cpu', mountain: V.p && V.p.touge ? RF.Touge.attitude(S(V.ui).dist, !!(V.p && V.p.mountainPass)) : null, pitch: V.p && V.p.pitch || 0, acceleration: V.ui && S(V.ui).acceleration || 0, gpuFailure: V.gpuFailure || '', profiling: profileOn(), renderScale: V.renderScale || 1, resolution: V.resolution || resolutionState(), simCeiling: simCeiling(V.info && V.info.o), minFps: V.info && V.info.o.minFps || 30, frameTargetMs: V.info && V.info.o.frameTargetMs || 33, breakdown: breakdown(recent), breakdownMean: breakdown(all), lastFrame: all.length ? all[all.length - 1] : null, white: V.white, frames: V.frames, running: !!V.raf, rafMedianMs: med, fps: med ? 1000 / med : 0, p95Ms: iv.length ? iv[Math.floor(iv.length * 0.95)] : 0, cpuObjMs: c.n ? c.obj / c.n : 0, cpuUploadMs: c.n ? c.up / c.n : 0, cpuGlMs: c.n ? c.gl / c.n : 0, sim: V.p && [V.p.w, V.p.h], canvasPx: V.gl && [V.gl.cw, V.gl.ch], groundMs: V.g && V.g.ms, objP95Ms: pct(V.ring, 0.95), objMaxMs: pct(V.ring, 1), workers: Wk.list.length, mtFail: Wk.failed, workerRestarts: Wk.restarts, contextLost: !!V.lost, contextFailed: !!V.glFailed, ss: V.pinSS || ssRule(V.p ? V.p.w : 0) };
  }
  function breakdown(samples) {
    const rows = samples || [], n = rows.length, mean = (key) => n ? rows.reduce((s, r) => s + (r[key] || 0), 0) / n : 0, frameMs = mean('frameMs'), components = {};
    for (const key of ['objectMs', 'groundMs', 'wetMs', 'workerOtherMs', 'pacingMs', 'dispatchMs', 'trafficMs', 'placementMs', 'assemblyMs', 'uploadMs', 'sourcesMs', 'composeMs', 'glareMs', 'finalVeilMs', 'detectorMs', 'workerRoundTripMs']) {
      components[key] = { ms: mean(key), pct: frameMs ? mean(key) / frameMs * 100 : 0,
        basis: ['objectMs', 'groundMs', 'wetMs'].includes(key) ? 'sampled estimate' : 'measured elapsed', scope: key === 'workerOtherMs' ? 'summed worker CPU setup/packing (overlaps round-trip)' : key === 'dispatchMs' ? 'main CPU inside worker round-trip' : rows.some((r) => r.worker) && ['objectMs', 'groundMs', 'wetMs'].includes(key) ? 'trace CPU; worker sums overlap round-trip' : 'frame wall time' };
    }
    const other = n ? rows.reduce((sum, r) => {
      const accounted = ['trafficMs', 'placementMs', 'assemblyMs', 'uploadMs', 'sourcesMs', 'glMs', 'detectorMs', 'workerRoundTripMs', 'pacingMs'].reduce((s, k) => s + (r[k] || 0), 0) + (r.worker ? 0 : r.traceCpuMs || 0);
      return sum + Math.max(0, r.frameMs - accounted);
    }, 0) / n : 0;
    components.otherMs = { ms: other, pct: frameMs ? other / frameMs * 100 : 0, basis: 'measured residual', scope: 'frame wall time' };
    return { frames: n, frameMs, workMs: mean('workMs'), mainMs: mean('mainMs'), workerCpuMs: mean('workerCpuMs'), traceCpuMs: mean('traceCpuMs'), components,
      cache: { hits: rows.reduce((s, r) => s + (r.cacheHits || 0), 0), misses: rows.reduce((s, r) => s + (r.cacheMisses || 0), 0) }, sampledRays: rows.reduce((s, r) => s + (r.sampledRays || 0), 0), gpuMs: null,
      notes: 'GL stages time CPU submission, not GPU execution. Final pass includes veil and tone map. Trace components partition trace CPU; worker sums and main dispatch overlap round-trip. Wet measures lobe evaluation only. Static ground setup is groundMs at stats root.' };
  }
  // FG: mean and 95th-percentile (worst-5%) frame interval in ms over the last 120 drawn frames. Pure, so tests/fog.js checks it in Node.
  const FRAME_MS_WINDOW = 120, FRAME_GAP_CAP_MS = 1000;   // UX3: an interval above the cap is a pause or a stall, not a frame
  function frameMsSummary(ms) {
    const xs = ms.slice(-FRAME_MS_WINDOW).filter((x) => Number.isFinite(x) && x >= 0);
    if (!xs.length) return { n: 0, mean: 0, p95: 0 };
    const sorted = xs.slice().sort((a, b) => a - b), mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    return { n: xs.length, mean, p95: sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)] };
  }
  // SE1: air-beam table progress in the header strip (ui.progress / ui.setStatus, the strip solver jobs use). drive-three publishes its
  // state on globalThis.SD_SCATTER; this owns the strip. It yields to a solve (ui.solving) and never runs for drag previews (ui.previewRun).
  function tableOn() { return !!(V.info && V.info.o.scatterMode === 'table' && globalThis.SD_SCATTER && globalThis.SD_SCATTER.cache !== undefined); }
  function tableStripClear() {
    const ui = V.ui; if (!V.tableStripOn) return; V.tableStripOn = false;
    if (ui && ui.progress && !ui.solving) { ui.progress('done'); if (V.tableStatusPrev !== undefined) ui.setStatus(V.tableStatusPrev); }
    V.tableStatusPrev = undefined;
  }
  // SN: first-open air deferral. A Drive with the air on (GPU renderer; table mode or traffic halo) draws its first AIR_HOLD_FRAMES frames with
  // the air off, so the first frame paints before the air shaders compile. The last hold frame sets the status; the next frame, which comes
  // after a paint, draws with the air and carries the compile. Off: V.airSeq stays null and V.airHold false, and nothing else changes.
  const AIR_HOLD_FRAMES = 2;
  function airTick() {
    const o = V.info ? V.info.o : {};
    // TOUGE-ELEV B2: a touge frame's halo alone does not arm the air hold (table mode still does)
    if (!(V.three && (o.scatterMode === 'table' || (o.trafficHalo && !(V.p && V.p.touge))))) { V.airSeq = null; V.airHold = false; return; }
    const n = V.airSeq ? V.airSeq.n + 1 : 1;
    V.airSeq = { n }; V.airHold = n <= AIR_HOLD_FRAMES;
    V.airStatus = n === AIR_HOLD_FRAMES ? 'compiling air-beam shaders…' : 'preparing air beam…';
    if (TL.cur && n <= AIR_HOLD_FRAMES + 1) tlMark(n <= AIR_HOLD_FRAMES ? 'air deferred frame ' + n : 'air beam on');
    // paused: no tick draws the next frame, so the hold continues on its own frame request (one per hold frame, a paint in between)
    if (V.airHold && !S(V.ui).playing) requestAnimationFrame(() => { if (!V.three) return; if (bgOn() && PREP.args) { if (!PREP.pending) sync(...PREP.args); } else frame(); });
  }
  function tableStrip() {
    const ui = V.ui, st = globalThis.SD_SCATTER;
    if (!ui || !ui.progress) return;
    if (ui.solving || ui.previewRun) { V.tableStripOn = false; return; }
    if (V.airHold && V.three) {
      if (!V.tableStripOn) V.tableStatusPrev = document.getElementById('progress-text') ? document.getElementById('progress-text').textContent : '';
      V.tableStripOn = true; ui.progress('solve'); ui.setStatus(V.airStatus); return;
    }
    if (!(tableOn() && V.three && st)) { tableStripClear(); return; }
    if (!V.tableStripOn) V.tableStatusPrev = document.getElementById('progress-text') ? document.getElementById('progress-text').textContent : '';
    if (st.frames === 0) {
      // first table frame on this GPU renderer: the shaders compile inside this frame, so show an indeterminate strip now
      V.tableStripOn = true; ui.progress('solve'); ui.setStatus('compiling air-beam shaders\u2026'); return;
    }
    if (st.cache && st.pending > 0) {
      V.tableStripOn = true; ui.setStatus(st.status); ui.progress('trace', st.fraction);
    } else tableStripClear();
  }
  // ---------------------------------------------------------------- first-open timeline (TL)
  // Marks are performance.now() offsets from t0: the click that opens Drive, or the prepare() rebuild that has no open event. One console.info JSON line per
  // closed event; with debugTimings on, the last 5 events also show in the perf label. Off: one click listener, a few marks, one boolean per frame.
  const TL = { events: [], cur: null, first: null };   // first: the page's first open/load event, kept for the benchmark's startup record (v9), never evicted
  const TL_MAX_MARKS = 40, TL_OPEN_TIMEOUT_MS = 60000, TL_GRACE_MS = 1500;   // the open waits up to a minute: the GPU renderer can take 10-16 s on a real GPU
  function tlOpen(kind) {
    if (TL.cur) tlClose('superseded');
    const t0 = performance.now();
    TL.cur = { kind, t0, marks: [], frames: [], synced: false, syncedAt: -1, timer: setTimeout(() => tlClose('timeout'), TL_OPEN_TIMEOUT_MS) };
    tlMark('t0 ' + kind);
  }
  function tlMark(name, extra) {
    const c = TL.cur; if (!c || c.marks.length >= TL_MAX_MARKS) return;
    const m = { m: name, ms: Math.round((performance.now() - c.t0) * 10) / 10 }; if (extra) Object.assign(m, extra); c.marks.push(m);
  }
  // programs and beam-table recomputes before a draw, so the delta after it can name what this frame built
  function tlBefore() { return { pc: V.three ? V.three.programCount() : -1, rc: tableOn() ? globalThis.SD_SCATTER.recomputes : -1 }; }
  function tlAfter(b) {
    const c = TL.cur; if (!c) return;
    const mode = V.three ? 'three' : 'cpu', pc = V.three ? V.three.programCount() : -1;
    if (b.pc >= 0 && pc > b.pc) tlMark('programs compiled', { n: pc - b.pc, total: pc, mode });
    if (b.rc >= 0 && globalThis.SD_SCATTER.recomputes > b.rc) tlMark('beam table recomputed', { mode });
    const prev = c.frames.length ? c.frames[c.frames.length - 1] : null; c.frames.push(mode); const n = c.frames.length;
    // every frame is counted in frames; a frame is marked only when it is the first, changes mode, syncs, or closes the event (CPU frames can run for seconds)
    const reads = c.kind === 'open' || c.kind === 'load';
    const syncNow = reads && !c.synced && (V.three || !V.info.o.gpuRenderer || V.gpuFailure);
    const closes = (c.synced && n > c.syncedAt) || (!reads && n >= 2);
    if (n === 1 || mode !== prev || closes || syncNow) tlMark('frame ' + n + ' submitted', { mode });
    // only the open and load events read the GPU back, once; a rebuild never stalls the page. With the GPU renderer on, wait for its first frame.
    if (syncNow) { c.synced = true; c.syncedAt = n; V.gl.sync(); tlMark('frame ' + n + ' GPU done'); }
    if (c.synced) { if (n > c.syncedAt) return tlClose('ok'); tlGrace(c); }      // the next frame ends it, or 1.5 s without one
    else if (!reads) { if (n >= 2) return tlClose('ok'); tlGrace(c); }
  }
  function tlGrace(c) { clearTimeout(c.timer); c.timer = setTimeout(() => tlClose('grace'), TL_GRACE_MS); }
  function tlClose(reason) {
    const c = TL.cur; if (!c) return; TL.cur = null; clearTimeout(c.timer);
    const o = V.info ? V.info.o : {};
    const rec = { kind: 'drive-timeline', event: c.kind, reason, canvasPx: V.gl && [V.gl.cw, V.gl.ch], sim: V.p && [V.p.w, V.p.h], renderer: V.three ? 'three' : 'cpu',
      options: { scatterMode: o.scatterMode, scatterRes: o.scatterRes, scatterBlur: o.scatterBlur, scatterTableSteps: o.scatterTableSteps, trafficHalo: o.trafficHalo, detailedModels: !!o.detailedModels, leafyFoliage: !!o.leafyFoliage, gpuRenderer: !!o.gpuRenderer },
      marks: c.marks, frames: c.frames };
    TL.events.push(rec); if (TL.events.length > 5) TL.events.shift();
    if (!TL.first && (c.kind === 'open' || c.kind === 'load')) TL.first = Object.assign({ at: Math.round(c.t0) }, rec);   // at: ms since the page started loading
    console.info(JSON.stringify(rec));
    perfLabel();
  }
  // one line: the newest event of any kind, under a constant prefix (a multi-line readout broke the UX2 mobile popout check)
  function tlText() {
    const e = TL.events[TL.events.length - 1];
    return e ? 'first-open timeline [' + e.event + ']: ' + e.marks.filter((m) => !/^ground/.test(m.m)).slice(0, 8).map((m) => m.m + ' ' + m.ms).join(' · ') : '';
  }
  // the click that opens Drive: capture phase, so t0 is taken before ui.js's own handler runs; a click while Drive already shows is not an open
  if (root.document) root.document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('#heat-display button[data-disp="drive"]') : null;
    if (b && !(RF.UI && RF.UI.display === 'drive')) tlOpen('open');
  }, true);
  /* EYE METER (option eyeMeter, 12-28, Anya: show how far the adaptive exposure has dimmed the picture). Full = the eye adapted to this scene with no glare; each segment gone is one stop,
     half the light. Reads the same exposure the picture is drawn with, against what it would be with no haze and no lit fog. Adapt mode only. */
  const DIM = { stops: 6 };
  const dimStops = () => { const o = V.info && V.info.o; if (!o || o.expMode !== 'adapt' || !V.adapt || !(V.adapt.k > 0)) return null; return Math.max(0, Math.log2(Math.pow(2, o.ev) / D.L_REF / V.adapt.k)); };
  function dimMeter() {
    const el = V.dimLab; if (!el) return; const o = V.info && V.info.o, st = S(V.ui), n = o && o.eyeMeter ? dimStops() : null; el.hidden = n === null || !(st.view === 'anim' || st.popout); if (el.hidden) return;
    const v = Math.round(n * 20) / 20; if (el._v === v) return; el._v = v; const part = Math.pow(2, v), text = part < 1.05 ? 'no glare' : 'scene 1/' + (part < 10 ? part.toFixed(1).replace(/\.0$/, '') : Math.round(part));
    el.firstChild.firstChild.style.height = (100 * Math.max(0, 1 - v / DIM.stops)).toFixed(1) + '%'; el.lastChild.textContent = text; el.setAttribute('aria-label', 'Dimmed by glare: ' + v.toFixed(1) + ' stops');
  }
  function perfLabel() {
    if (V.fpsLab && V.info && V.info.o.fpsCounter) { const f = frameMsSummary(V.frameMs || []); V.fpsLab.textContent = V.pausedSeen ? 'paused' : V.rest && V.rest.n > REST.after ? 'resting · nothing is moving' : Math.round(stats().fps) + ' fps · ' + (f.n ? f.mean.toFixed(1) + ' ms mean · ' + f.p95.toFixed(1) + ' ms p95' : '– ms'); const tr = !V.pausedSeen && V.three && V.three.triangles ? V.three.triangles() : 0; if (tr) V.fpsLab.textContent += ' · ' + (tr >= 1e6 ? (tr / 1e6).toFixed(2) + 'M' : Math.round(tr / 1e3) + 'k') + ' ▲'; }
    if (V.fpsLab && V.info && V.info.o.fpsCounter && V.p) V.fpsLab.textContent += (!V.pausedSeen && V.jsMean > 0 ? ' · JS ' + V.jsMean.toFixed(0) + ' ms' : '') + ' · ' + V.p.w + '×' + V.p.h;   // 12-28 (Anya): what limits the frame and how big it is, in place of the air beam table's state (that stays under Debug timings)
    if (!V.perfLab || !profileOn()) return;
    const s = stats(), b = s.breakdown, c = b.components, ms = (k) => c[k].ms.toFixed(1), scope = s.workers ? 'worker CPU sum' : 'CPU';
    V.perfLab.textContent = s.fps.toFixed(1) + ' fps · p95 ' + s.p95Ms.toFixed(1) + ' ms · ceiling ' + s.simCeiling + ' · scale ' + (s.resolution ? s.resolution.scale : 1).toFixed(2) + ' · sim ' + (s.sim ? s.sim.join('×') : '–') + ' · min ' + s.minFps + ' fps · SS ' + s.ss + '\n' +
      'frame ' + b.frameMs.toFixed(1) + ' · main ' + b.mainMs.toFixed(1) + ' · worker RT ' + ms('workerRoundTripMs') + ' ms\n' +
      scope + ' ≈ object/rays ' + ms('objectMs') + ' · ground ' + ms('groundMs') + ' · wet ' + ms('wetMs') + ' · worker setup/pack ' + ms('workerOtherMs') + ' ms\n' +
      'cache ' + b.cache.hits + ' hit / ' + b.cache.misses + ' miss · upload ' + ms('uploadMs') + ' ms\n' +
      'GL submit: compose ' + ms('composeMs') + ' · glare ' + ms('glareMs') + ' · final/veil ' + ms('finalVeilMs') + ' ms\n' +
      'AFS ' + ((V.p && V.p.yaw || 0) * 180 / Math.PI).toFixed(1) + '° · ' + 'traffic ' + ms('trafficMs') + ' · placement ' + ms('placementMs') + ' · dispatch ' + ms('dispatchMs') + ' · detector ' + ms('detectorMs') + ' · pacing ' + ms('pacingMs') + ' · other ' + ms('otherMs') + ' ms';
    if (tableOn()) V.perfLab.textContent += '\n' + (globalThis.SD_SCATTER.badge || 'air beam: not running') + ' · gain ' + (Math.min(4, Math.max(0.25, +V.info.o.scatterGain || 1))).toFixed(2) + ' · beam table: ' + (globalThis.SD_SCATTER.cache ? 'cache on, ' + (globalThis.SD_SCATTER.cycle || 1) + ' version(s), ' + globalThis.SD_SCATTER.valid + ' valid' : 'cache off') + ' · recomputes ' + globalThis.SD_SCATTER.recomputes + ' · skips ' + globalThis.SD_SCATTER.skips;
    // NE3: the 12 slice counts the table pass got (SD_SCATTER.binN), with debug timings on.
    if (tableOn() && V.info.o.debugTimings && globalThis.SD_SCATTER.binN) { const bn = globalThis.SD_SCATTER.binN; V.perfLab.textContent += '\nslices ' + bn.join(',') + ' = ' + bn.reduce((a, b) => a + b, 0); }
    if (V.info.o.gpuStages) { V.perfLab.textContent += '\n' + stageText(); const tt = timeText(); if (tt) V.perfLab.textContent += '\n' + tt; const bt = RF.DriveBench ? RF.DriveBench.text() : ''; if (bt) V.perfLab.textContent += '\n' + bt; }   // GST, GST2, BEN
    const tl = tlText(); if (tl) V.perfLab.textContent += '\n' + tl;
  }
  // GST: one line per probe ring: each stage's MEAN ms over the kept probes, in frame order; halo sub-stages nest under "halo".
  // Mean, not median: performance.now() is coarsened (0.1 ms in Chromium, likely 1 ms in Safari), and a mean of rounded laps averages
  // the rounding out where a median stays on the grid. "sum" adds the stage means; "probe" is the mean probe-frame total. A big gap = untimed work.
  function stageText() {
    if (!V.three) return 'GPU stages: GPU renderer only';
    const ring = V.stageRing || [];
    if (!ring.length) return 'GPU stages: waiting for a probe frame (every ' + STAGE_EVERY + ')';
    return 'GPU stages (' + (S(V.ui).playing ? 'one frame every ' + STAGE_GAP / 1000 + ' s' : '1/' + STAGE_EVERY + ' frames') + ', synced, mean of ' + ring.length + '): ' + ringText(ring, false);
  }
  // GST2: the last "Time this frame" run: same stages, mean with [min-max] over the kept renders of one paused pose.
  function timeText() {
    const T = V.timeRun; if (!T) return '';
    if (T.running) return 'Frame timing: ' + (T.phase || 'running') + '...';
    if (!T.ring.length) return 'Frame timing: no probe recorded (GPU renderer only)';
    const synced = T.ring.reduce((s, r) => s + r.total, 0) / T.ring.length, f = (v) => v.toFixed(1);
    return 'Frame timing (' + T.ring.length + ' renders of one pose at ' + Math.round(T.dist) + ' m, ' + T.warm + ' warm-up dropped, synced per stage): ' + ringText(T.ring, true)
      + (T.real ? '\nReal frames (' + T.real.n + ' played from this pose, no probes): ' + f(T.real.ms) + ' ms mean, p95 ' + f(T.real.p95) + ' [' + f(T.real.min) + '-' + f(T.real.max) + '] → stage timings run ' + (synced / T.real.ms).toFixed(1) + 'x slow; read them as shares of the real frame' : '\nReal frames: none recorded (the drive did not play)');
  }
  function ringText(ring, spread) {
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const names = []; for (const r of ring) for (const n of r.order) if (!names.includes(n)) names.push(n);
    const col = (n) => ring.map((r) => r.ms[n] || 0), f = (v) => v.toFixed(1);
    const show = (n, label) => { const a = col(n); return label + ' ' + f(mean(a)) + (spread ? ' [' + f(Math.min(...a)) + '-' + f(Math.max(...a)) + ']' : ''); };
    const sub = names.filter((n) => n.startsWith('halo ')), top = names.filter((n) => !n.startsWith('halo '));
    const haloSum = sub.reduce((s, n) => s + mean(col(n)), 0), sum = names.reduce((s, n) => s + mean(col(n)), 0);
    const parts = top.map((n) => show(n, n));
    if (sub.length) { const at = top.indexOf('crest map') + 1 || top.indexOf('air table') + 1 || 1; parts.splice(at, 0, 'halo ' + f(haloSum) + ' (' + sub.map((n) => show(n, n.slice(5))).join(' · ') + ')'); }
    return parts.join(' · ') + ' · sum ' + f(sum) + ' / probe ' + f(mean(ring.map((r) => r.total))) + ' ms';
  }
  // GST2 "Time this frame", in two parts, both from the pose the drive is at:
  //  1. Real frames: the drive PLAYS normally (traffic moving, our car at its own speed, display pacing, no probes) for TIME_REAL_WARM +
  //     TIME_REAL drawn frames, and the drawn-frame intervals (V.frameMs, the fps badge's own numbers) give the real per-frame cost.
  //     A frozen-pose replay can't stand in for this: it keeps every cache warm and read 2.6-3.3x too fast on both phones (Anya, 11-28).
  //  2. Stage breakdown: the pose, clock and a fresh copy of the traffic are put back and the same frame is rendered n times, every
  //     render a probe (synced per stage), the first `warm` dropped. Synced stages run slow, so they are read as proportions of part 1.
  // Afterwards the pose, clock, flash state and traffic are put back exactly, the drive is paused, and the fps / frame stats are cleared
  // so the timing renders don't show up as fps (they did: 125 and 333 fps, Anya 11-28).
  // opt (BEN benchmark): { real: kept real frames (default TIME_REAL), realWarm (TIME_REAL_WARM) }; n = 0 skips the stage breakdown.
  async function timeFrame(n = TIME_N, warm = TIME_WARM, opt = {}) {
    const nReal = opt.real || TIME_REAL, realWarm = opt.realWarm === undefined ? TIME_REAL_WARM : opt.realWarm;
    if (!V.three || !V.three.setProbe || (V.timeRun && V.timeRun.running)) return;
    const ui = V.ui, st = S(ui), play = (on) => { st.playing = on; V.setOwn('playing', on); };   // as the Drive button: the anim state, then the option
    if (st.playing) play(false);
    stop();
    const d0 = st.dist, t0s = st.t, total0 = st.total, cam0 = st.camera ? JSON.parse(JSON.stringify(st.camera)) : st.camera, flashes = V.flash, traffic0 = copyTraffic(V.src.traffic.state), ring = [];
    V.timeRun = { running: true, n, warm, dist: d0, ring, real: null, phase: 'real frames' }; perfLabel();
    const reset = () => { st.dist = d0; st.t = t0s; st.total = total0; st.camera = cam0 ? JSON.parse(JSON.stringify(cam0)) : cam0; V.src.traffic.state = copyTraffic(traffic0); V.flash = flashState(); };
    try {
      V.noProbe = true; V.frameMs = []; V.lastDrawn = 0;
      // TD (timedemo, 11-30): opt.fixedDt = seconds of drive per frame, whatever the frame took, so every run (any device, any frame rate)
      // plays the same frames from the same start (pose and traffic are reset above); track = a fingerprint of where it ended, to check that.
      if (opt.fixedDt > 0) { V.fixedDt = opt.fixedDt; V.fixedSteps = realWarm + nReal - 1; }   // the first frame has dt 0
      try {
        play(true);
        const need = realWarm + nReal, t0 = performance.now();
        while (((V.frameMs || []).length < need || V.fixedSteps > 0) && performance.now() - t0 < TIME_REAL_MAX_MS) await new Promise((r) => setTimeout(r, 50));   // TD: and every fixed step taken (a frame drawn without a step, e.g. the first, must not end the run early)
        const ms = (V.frameMs || []).slice(realWarm, need);
        if (ms.length) { const sorted = ms.slice().sort((a, b) => a - b); V.timeRun.real = { n: ms.length, ms: ms.reduce((a, b) => a + b, 0) / ms.length, p95: sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))], min: sorted[0], max: sorted[sorted.length - 1] }; const wk = (V.profiles || []).slice(-nReal).map((q) => q.workMs).filter(Number.isFinite); if (wk.length) V.timeRun.real.work = wk.reduce((a, b) => a + b, 0) / wk.length; }   // work: main-thread ms per frame (phone benchmark)
        if (opt.fixedDt > 0) { const j = JSON.stringify([st.dist, st.t, V.src.traffic.state]); let h = 0x811c9dc5; for (let i = 0; i < j.length; i++) { h ^= j.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } V.timeRun.track = { hash: h.toString(16).padStart(8, '0'), driven: Math.round((st.dist - d0) * 100) / 100, simS: Math.round((st.t - t0s) * 1000) / 1000 }; }
      } finally { play(false); stop(); V.noProbe = false; V.fixedDt = 0; V.fixedSteps = 0; }
      // opt.alone (12-25): the same work with the GPU finished before every frame. `work` above also holds the time a GL call waits for a busy GPU, so it grows with the picture; this does not.
      if (opt.alone > 0 && V.timeRun.real) { reset(); V.noProbe = true; const step = opt.fixedDt || 1 / 30, v = kmhOf() / 3.6, a = []; try { for (let i = 0; i < opt.alone + 3; i++) { st.dist += v * step; st.t += step; V.gl.sync(); const q = performance.now(); frame(); if (i >= 3) a.push(performance.now() - q); if (i % 6 === 5) await new Promise((r) => setTimeout(r, 0)); } } finally { V.noProbe = false; } a.sort((x, y) => x - y); V.timeRun.real.alone = a[a.length >> 1]; }
      V.timeRun.phase = 'stage breakdown'; perfLabel();
      for (let i = 0; i < n; i++) {
        reset();
        V.forceProbe = true; try { frame(); } finally { V.forceProbe = false; }
        if (V.lastProbe && i >= warm) ring.push(V.lastProbe); V.lastProbe = null;
        await new Promise((r) => setTimeout(r, 0));   // let the page breathe between renders
      }
    } finally { reset(); V.flash = flashes; flashText(); V.timeRun.running = false; }
    frame(); resetStats(); V.frameMs = []; V.lastDrawn = 0; perfLabel();
    return ring;
  }

  function resetStats() { V.profiles = []; V.completedAt = 0; V.cameraMs = 0; V.times = []; V.ring = []; V.cpu = { obj: 0, up: 0, gl: 0, n: 0 }; }
  // render n frames back to back (no vsync), waiting for the GPU at the end: ms per frame
  function bench(n) {
    const ui = V.ui, st = S(ui), d0 = st.dist, t0s = st.t, flashes = V.flash, traffic = V.src.traffic.state; V.src.traffic.state = copyTraffic(traffic); V.flash = flashState(); resetStats(); const t0 = performance.now();
    for (let i = 0; i < n; i++) { st.dist += 0.5; st.t += 0.5 / (Math.max(5, kmhOf()) / 3.6); frame(); }
    V.gl.sync(); const ms = (performance.now() - t0) / n; st.dist = d0; st.t = t0s; V.flash = flashes; V.src.traffic.state = traffic; flashText(); return Object.assign({ n, msPerFrame: ms }, stats());
  }
  RF.DriveAnim = { capOf, capGap, capText, refreshOf, parseCustomPreset, endlessBiome, timeline: () => TL.events, timelineFirst: () => TL.first, firstFrames: () => V.firstFrames || null, stateDump, readState, relaxDrift, loadState, STATE_KIND, frameMsSummary, simCeiling, simSize, hfovFor, fpsSettings, nearestMinFps, SIM_CEILINGS, MIN_FPS, laneDistance, laneAdvance, AFS_MAX, AFS_RATE, AFS_RETURN, steeringSignal, afsTarget, lightingStep, lightingSubsteps, curveSections, curveSpeed, curvatureAt, curveEnvelope, autoUrban, autoUrbanInput, autoSpeedKmh, renderedGlare: () => V.info && V.info.o ? D.glareLevel(D.capGlare(V.info.o.glare)) : null, actorPose, crossingPose, pedCrossing, pedCrossingPose, pedestrianStop, stopFor, PED, pitchStep,layoutControls, resolutionState, resolutionStep, shedState, shedStep, shedPatch, lodPatch, LOD_LEVELS, breakdown, TRAFFIC_BRAKE, TURN_SPEED, TURN_PROBABILITY, TURN_GAP, approachSpeed, approachAcceleration, signalStop, junctionPlan, turnPose, turnClear, cameraStep, IDM, idmAcceleration, idmStep, speedLimit, trafficSignal, advanceTraffic, TILE_LEN, TILE_KINDS, roadTile, tileRoute, endlessTile, endlessBiome, endlessElev, endlessSurface, endlessGrade, endlessVerge, whereAt, mlLanes, signalState, tileWorld, tileFrame, TRAFFIC_SPEED, trafficCars, mirrorCars, trafficObjects, eyeLux, flashState, countFlashes, placedObjects, PERIOD, EYE, ANIM_SCENES, CLASSES, source, place, dimFoliage, actorPose, ground, objects, composeCPU, makeGL, tracer, activate, sync, stats, resetStats, details: detailsStats, bench, benchMT, closePop, openPop,
    // test hooks
    _: { prepared, PREP, beamReady: () => { const k = V.info && V.info.o.ownLow; return !k || k === 'design' || !!libFind(k, 'low'); }, perfLabel, stageText, timeFrame, V, S, poolOfBeams, trafficCars, trafficObjects, eyeOf, source, fixedIntersection, Wk, postJob, killWorkers, contextLost, contextRestored, toggleGame, gameFrame, gameBackground, gameObjects, advanceCamera, frame, frameMT, mt, size, prepare, exposure, frameSources, readHdr: () => V.gl.gl && V.gl.readHdr(), readCanvas: () => V.gl.readCanvas(), setDist: (d) => { S(V.ui).dist = d; frame(); } } };
})(typeof globalThis !== 'undefined' ? globalThis : this);
