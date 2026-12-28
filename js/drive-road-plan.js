/* RP (12-23): the endless road's planner. Anya's spec (11-09, 12-23): five independent axes, each an ordered ladder, each fixed / auto / auto within a range;
   linked stretches whose length follows the speed limit; bridges and tunnels as events; same seed + same settings = the same road; changing a setting re-plans
   only what is past the view. Pure data: no DOM, no drawing. The ribbon road (drive-touge.js) draws what this plans.
   make(seed, settings) -> plan; plan.tile(k) -> one 200 m tile (below); plan.reroll(settings, fromK) keeps every tile before fromK;
   plan.z(s) / grade(s): the road's own height; plan.section(s): the lanes and edges across the road at s.
   Numbers marked TUNING are chosen for the look, not taken from a road design manual. */
(function (root) {
  'use strict';
  const RF = root.RF || (root.RF = {}), TILE = 200, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const LADDERS = {
    settlement: ['city', 'suburb', 'rural', 'wild'],
    road: ['dense-highway', 'remote-highway', 'surface-2+2', 'suburban-1+1', 'two-lane', 'street', 'backroad'],
    relief: ['flat', 'rolling', 'hilly', 'mountain', 'pass', 'steep-pass'],
    cover: ['bare', 'grass', 'park', 'forest'],
    water: ['none', 'creek', 'river', 'large'],
  };
  const AXES = Object.keys(LADDERS);
  // cross-sections: ours = lanes our way, theirs = lanes the other way, turn = shared centre turn lane, median = metres of reserve between the directions (0 = paint).
  // crown = cross fall from the middle, rough = height of the unevenness in metres (TUNING), kmh = the class's own limit, minR = tightest curve it is built with.
  const ROAD = {
    'dense-highway':  { ours: 3, theirs: 3, turn: false, median: 5, shoulder: 3.0, kmh: 110, minR: 450, crown: .020, rough: .004, lines: 'motorway' },
    'remote-highway': { ours: 2, theirs: 2, turn: false, median: 9, shoulder: 2.6, kmh: 100, minR: 350, crown: .020, rough: .008, lines: 'motorway' },
    'surface-2+2':    { ours: 2, theirs: 2, turn: false, median: 0, shoulder: 1.2, kmh: 70, minR: 160, crown: .022, rough: .010, lines: 'divided' },
    'suburban-1+1':   { ours: 1, theirs: 1, turn: true,  median: 0, shoulder: 1.2, kmh: 60, minR: 120, crown: .022, rough: .010, lines: 'turn' },
    'two-lane':       { ours: 1, theirs: 1, turn: false, median: 0, shoulder: 1.2, kmh: 80, minR: 90, crown: .022, rough: .014, lines: 'two' },
    'street':         { ours: 1, theirs: 1, turn: false, median: 0, shoulder: .6, kmh: 40, minR: 60, crown: .025, rough: .012, lines: 'two' },
    'backroad':       { ours: 1, theirs: 1, turn: false, median: 0, shoulder: .4, kmh: 50, minR: 45, crown: .035, rough: .035, lines: 'none' },
  };
  // US limits in mph (12-26, Anya: the road is built to US design): typical posted numbers, not one state's law. Motorways go by the country round them, other roads by the lower of road and settlement.
  const MPH = 1.609344, US = { motorway: { city: 55, suburb: 65, rural: 70, wild: 70 }, settle: { city: 35, suburb: 45, rural: 55, wild: 55 }, road: { 'surface-2+2': 45, 'suburban-1+1': 35, 'two-lane': 55, street: 25, backroad: 35 } };
  const usMph = (settlement, road) => (ROAD[road].lines === 'motorway' ? US.motorway[settlement] : Math.min(US.road[road], US.settle[settlement]));
  const SETTLE = {   // densities 0..1; lamps = street lamps wanted
    city: { kmh: 50, buildings: .95, junctions: .7, people: .9, traffic: .9, lamps: true }, suburb: { kmh: 60, buildings: .6, junctions: .45, people: .45, traffic: .6, lamps: true },
    rural: { kmh: 90, buildings: .12, junctions: .15, people: .05, traffic: .3, lamps: false }, wild: { kmh: 110, buildings: 0, junctions: .03, people: 0, traffic: .15, lamps: false },
  };
  // relief: grade range, chance that a tile bends, tightest radius the ground asks for, side = height of the hillside beside the road (metres), flip = chance the climb turns over
  const RELIEF = {
    flat: { g: [0, .004], bend: .25, R: 600, side: .6, flip: .5 }, rolling: { g: [.008, .025], bend: .35, R: 350, side: 3, flip: .65 }, hilly: { g: [.02, .05], bend: .5, R: 200, side: 9, flip: .55 },
    mountain: { g: [.035, .07], bend: .65, R: 100, side: 22, flip: .3 }, pass: { g: [.05, .09], bend: .75, R: 50, side: 34, flip: .22 }, 'steep-pass': { g: [.08, .12], bend: .85, R: 28, side: 42, flip: .15 },
  };
  // TURNS (12-26, Anya: side roads you can turn onto). At a turn the route itself goes round a street corner onto another road: a 90 degree bend of TURN.R metres in the middle of
  // the tile, the road's class changing in it, level ground around. kind: 'ahead' = our old road carries straight on without us, 'end' = it stops at the other road, 'cross' = both roads carry on.
  // A turn comes from the turns setting (0 never .. 1 often) or from ask = { dir: 1 left | -1 right, from: tile }: the road gets ready from that tile on and turns as soon as it can.
  const TURN = { R: 12, len: 12 * Math.PI / 2, roads: ['suburban-1+1', 'two-lane', 'street', 'backroad'] };
  // how well two values go together: 1 = fine, 0 = never (unless both are pinned). Unlisted pairs are 1.
  const PAIRS = [
    ['settlement', 'city', 'relief', { mountain: .15, pass: .02, 'steep-pass': 0 }], ['settlement', 'suburb', 'relief', { mountain: .4, pass: .08, 'steep-pass': .02 }],
    ['settlement', 'city', 'road', { 'remote-highway': .05, 'two-lane': .15, backroad: 0, 'suburban-1+1': .5, street: 1.4, 'surface-2+2': 1.4 }], ['settlement', 'suburb', 'road', { 'remote-highway': .2, backroad: .05, 'suburban-1+1': 2, 'two-lane': .5 }],
    ['settlement', 'rural', 'road', { 'dense-highway': .3, 'surface-2+2': .3, 'suburban-1+1': .15, street: .05, 'two-lane': 2, backroad: 1.2 }], ['settlement', 'wild', 'road', { 'dense-highway': .08, 'surface-2+2': .08, 'suburban-1+1': .02, street: 0, 'two-lane': 2, backroad: 1.6 }],
    ['road', 'dense-highway', 'relief', { mountain: .4, pass: .05, 'steep-pass': 0 }], ['road', 'remote-highway', 'relief', { pass: .3, 'steep-pass': .03 }], ['road', 'surface-2+2', 'relief', { mountain: .3, pass: .05, 'steep-pass': 0 }],
    ['road', 'suburban-1+1', 'relief', { mountain: .3, pass: .05, 'steep-pass': 0 }], ['road', 'street', 'relief', { pass: .1, 'steep-pass': .03 }],
    ['cover', 'forest', 'settlement', { city: .02, suburb: .3 }], ['cover', 'park', 'settlement', { rural: .25, wild: .03 }], ['cover', 'bare', 'settlement', { suburb: .3 }],
    ['water', 'large', 'relief', { pass: .3, 'steep-pass': .1 }], ['water', 'river', 'settlement', { city: .5 }], ['water', 'creek', 'settlement', { city: .15 }],
  ];
  const PAIR = {}; for (const [a, v, b, m] of PAIRS) for (const w in m) { PAIR[a + v + b + w] = m[w]; PAIR[b + w + a + v] = m[w]; }
  const pair = (a, v, b, w) => { const q = PAIR[a + v + b + w]; return q === undefined ? 1 : q; };
  const BASE = { settlement: [1, 1.1, 1.2, 1.1], road: [.8, 1, .9, .8, 1.3, .8, 1], relief: [.8, 1, 1.1, 1.1, 1, .7], cover: [.6, 1, .6, 1.4], water: [2.2, .8, .8, .5] };   // TUNING
  const SECONDS = { settlement: 110, road: 120, relief: 70, cover: 70, water: 45 };   // a stretch's design length as driving time at its limit; seeded spread .7 to 1.45
  const SHARP = new Set(['city>wild', 'wild>city', 'city>rural', 'rural>city']);   // settlement changes that cut; its neighbours blend (city > suburb)
  const h32 = (...v) => { let h = 0x811c9dc5; for (const x of v) { h ^= x | 0; h = Math.imul(h, 0x01000193); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; } return (h >>> 0) / 4294967296; };
  const SALT = { settlement: 11, road: 23, relief: 37, cover: 53, water: 71 };
  // settings: per axis 'auto' | a rung | { min, max } (rung names); curviness .25 to 4; bumps 0 to 3 (unevenness multiplier)
  function parse(o) {
    if (typeof o === 'string') { try { o = o ? JSON.parse(o) : {}; } catch (e) { o = {}; } } if (!o || typeof o !== 'object') o = {};
    const out = {};
    for (const a of AXES) { const L = LADDERS[a], v = o[a]; let lo = 0, hi = L.length - 1; if (L.includes(v)) lo = hi = L.indexOf(v); else if (v && typeof v === 'object') { const x = L.indexOf(v.min), y = L.indexOf(v.max); if (x >= 0) lo = x; if (y >= 0) hi = y; if (lo > hi) [lo, hi] = [hi, lo]; } out[a] = [lo, hi]; }
    const num = (v, d, a, b) => (v === undefined || v === null || v === '' || !Number.isFinite(+v) ? d : clamp(+v, a, b));
    out.curviness = num(o.curviness, 1, .25, 4); out.bumps = num(o.bumps, 1, 0, 3); out.wear = num(o.wear, 1, 0, 2.5); out.turns = num(o.turns, 0, 0, 1);
    out.ask = o.ask && typeof o.ask === 'object' && Number.isInteger(o.ask.from) && (o.ask.dir === 1 || o.ask.dir === -1) ? { dir: o.ask.dir, from: o.ask.from } : null; return out;
  }
  function make(seed, settings, us) {
    let cfg = parse(settings); const tiles = [], runs = Object.fromEntries(AXES.map((a) => [a, []])); seed |= 0;
    const last = (a) => runs[a][runs[a].length - 1], value = (a) => { const r = last(a); return r ? r.value : null; };
    const limit = () => Math.min(SETTLE[value('settlement') || 'rural'].kmh, ROAD[value('road') || 'two-lane'].kmh);
    const corners = () => { const L = LADDERS.road, [lo, hi] = cfg.road; return TURN.roads.filter((r) => L.indexOf(r) >= lo && L.indexOf(r) <= hi); };   // the kinds of road a turn may join, within the settings
    const asking = (k) => !!cfg.ask && k >= cfg.ask.from && corners().length > 0 && cfg.water[0] === 0 && !tiles.slice(cfg.ask.from).some((t) => t.turn);
    const joined = (k) => { const L = corners(), old = value('road'), st = value('settlement'), re = value('relief'), w = L.map((r) => (r === old ? .5 : 1) * pair('road', r, 'settlement', st) * pair('road', r, 'relief', re)); let r = h32(seed, 23, k, 7) * w.reduce((a, b) => a + b, 0); for (let i = 0; i < L.length; i++) { r -= w[i]; if (r < 0) return L[i]; } return L[0]; };
    const force = (a, v, k, n) => { const r = last(a); if (r && r.value === v && !(r.end <= k)) return; if (r && r.value === v) { r.end = k + n; return; } if (r) r.end = k; runs[a].push({ value: v, from: r ? r.value : null, start: k, end: k + n, style: 'gradual', forced: true }); };
    function pick(a, k) {
      const L = LADDERS[a], [lo, hi] = cfg[a], prev = last(a), i0 = prev ? L.indexOf(prev.value) : -1, n = runs[a].length; if (lo === hi && (a !== 'relief' || i0 < 0 || Math.abs(i0 - lo) <= 1)) return lo;
      if (a === 'relief' && i0 >= 0 && (i0 < lo || i0 > hi)) return i0 + Math.sign(lo - i0 || hi - i0);   // walk to the wanted range one rung at a time
      const w = []; let sum = 0;
      for (let i = lo; i <= hi; i++) {
        let q = BASE[a][i]; if (i === i0) q = lo === hi ? 1 : 0; if (a === 'relief' && i0 >= 0 && Math.abs(i - i0) > 1) q = 0; if (a !== 'relief' && i0 >= 0) q *= Math.abs(i - i0) === 1 ? 1.3 : 1;
        for (const b of AXES) if (b !== a) { const v = value(b) || (cfg[b][0] === cfg[b][1] ? LADDERS[b][cfg[b][0]] : null); if (v) q *= pair(a, L[i], b, v); }
        w.push(q); sum += q;
      }
      if (!(sum > 0)) return i0 >= lo && i0 <= hi ? i0 : lo;
      let r = h32(seed, SALT[a], n, 1) * sum; for (let i = lo; i <= hi; i++) { r -= w[i - lo]; if (r < 0) return i; } return hi;
    }
    function step(k) {   // decide every axis for tile k: a run that has ended, left the settings, or stopped fitting its neighbours is replaced
      const was = tiles[k - 1]; if (was && was.turn) force('road', was.turn.road, k, 8);
      if (k > 0 && asking(k)) { if (!corners().includes(value('road'))) force('road', joined(k), k, 6); if (value('water') !== 'none') force('water', 'none', k, 6); for (const a of ['road', 'water']) last(a).end = Math.max(last(a).end, k + 3); }   // on the way to a turn: a road that has corners, and dry ground
      for (const a of AXES) {
        if (last(a) && last(a).forced && k < last(a).start + 3) continue;
        const r = last(a), L = LADDERS[a], i = r ? L.indexOf(r.value) : -1, out = r && (i < cfg[a][0] || i > cfg[a][1]);
        const clash = r && a !== 'settlement' && cfg[a][0] !== cfg[a][1] && AXES.some((b) => b !== a && AXES.indexOf(b) < AXES.indexOf(a) && last(b).start === k && pair(a, r.value, b, value(b)) < .1);
        if (r && k < r.end && !out && !clash) continue;
        const from = r ? r.value : null, v = L[pick(a, k)]; if (r) r.end = k;
        if (v === from && !out) { r.end = k + 2; continue; }
        const next = { value: v, from, start: k, end: k }; runs[a].push(next);
        const walking = a === 'relief' && (L.indexOf(v) < cfg[a][0] || L.indexOf(v) > cfg[a][1]);
        next.end = k + (walking ? 2 : Math.max(2, Math.round(limit() / 3.6 * SECONDS[a] * (.7 + .75 * h32(seed, SALT[a], runs[a].length, 2)) / TILE)));
        next.style = a === 'settlement' ? (SHARP.has(from + '>' + v) ? 'sharp' : 'gradual') : a === 'cover' && value('settlement') === 'city' ? 'sharp' : 'gradual';
      }
    }
    function build(k) {
      step(k); const v = Object.fromEntries(AXES.map((a) => [a, value(a)])), p = tiles[k - 1], R = (i) => h32(seed, 101, k, i), rd = ROAD[v.road], re = RELIEF[v.relief], se = SETTLE[v.settlement];
      const mix = (key) => { const r = last('settlement'), u = r.from && r.style === 'gradual' ? clamp((k - r.start + 1) / 4, 0, 1) : 1; return u < 1 ? SETTLE[r.from][key] * (1 - u) + se[key] * u : se[key]; };   // densities blend over 4 tiles
      const t = { k, s0: k * TILE, ...v, kmh: us ? usMph(v.settlement, v.road) * MPH : Math.min(se.kmh, rd.kmh), lamps: se.lamps || v.road === 'dense-highway', buildings: mix('buildings'), people: mix('people'), traffic: mix('traffic'), side: R(1) < .5 ? -1 : 1, phase: R(2) * 50, curvature: 0, kind: 'straight', event: null, bump: null, junction: false };
      // grade: up and down with the relief; the further from the start height, the likelier the climb turns over. A change is spread over the 200 m between tile centres.
      const g0 = p ? p.grade : 0, dir0 = p ? p.dir : R(3) < .5 ? -1 : 1, z = p ? p.zc : 0, turn = re.flip + clamp(z * dir0 / 600, -.2, .5); t.dir = R(4) < turn ? -dir0 : dir0;
      const cap = v.road === 'dense-highway' ? .05 : v.road === 'remote-highway' ? .065 : .12; t.grade = clamp(t.dir * (re.g[0] + (re.g[1] - re.g[0]) * R(5)), g0 - .15, g0 + .15); t.grade = clamp(t.grade, -cap, cap);
      // events: over water a bridge, in the high ground a tunnel or viaduct. Kept straight, never next to each other, never on the first two tiles.
      const wr = last('water'), high = ['mountain', 'pass', 'steep-pass'].indexOf(v.relief), near = (n) => tiles.slice(Math.max(0, k - n)).some((q) => q.turn), quiet = asking(k) || near(2), free = k > 1 && !(p && p.event) && v.road !== 'street' && !quiet;
      if (free && v.water !== 'none') { const chance = (v.water === 'creek' ? .3 : v.water === 'river' ? .22 : .1) * (wr.start === k ? 2 : 1); if (R(6) < chance) t.event = { type: v.water === 'creek' ? 'culvert' : 'bridge', a: v.water === 'creek' ? 92 : v.water === 'river' ? 55 : 25, b: v.water === 'creek' ? 108 : v.water === 'river' ? 145 : 175, over: v.water }; }
      if (free && !t.event && high >= 0) { const q = R(7), tun = [.07, .13, .2][high], via = [.05, .08, .1][high]; if (q < tun) t.event = { type: 'tunnel', a: 30, b: 170 }; else if (q < tun + via) t.event = { type: 'viaduct', a: 35, b: 165 }; }
      // bend: tighter with the ground and the class, never past what the class is built for unless the ground forces it. The heading stays within 85 degrees of the
      // road's overall direction, so the road always makes progress one way and can never cross itself (a hairpin turns from one side to the other).
      const H = p ? p.heading1 : 0, LIM = 85 * Math.PI / 180, steep = v.relief === 'pass' || v.relief === 'steep-pass', bend = clamp(re.bend * cfg.curviness * (rd.minR > 300 ? 1.1 : 1), 0, .95); t.heading0 = H; let ang = 0, len = 0;
      const mayTurn = k > 3 && !t.event && !p.event && v.water === 'none' && TURN.roads.includes(v.road) && corners().length > 0 && p.road === v.road && !p.bump && !near(4) && [1, 2].every((i) => Math.abs((tiles[k - i].curvature || 0) * 180) < .4);
      if (mayTurn && (asking(k) || R(16) < cfg.turns)) {
        const dir = asking(k) ? cfg.ask.dir : R(17) < .5 ? -1 : 1, q = R(18), m = (TILE - TURN.len) / 2; t.turn = { dir, kind: q < .5 ? 'ahead' : q < .8 ? 'end' : 'cross', road: joined(k), s: t.s0 + TILE / 2, a: t.s0 + m, b: t.s0 + m + TURN.len };
        t.curvature = dir / TURN.R; t.sections = [[t.s0, m, 0], [t.s0 + m, TURN.len, t.curvature], [t.s0 + m + TURN.len, m, 0]]; t.kind = 'turn ' + (dir > 0 ? 'left' : 'right'); t.grade = clamp(t.grade, -.02, .02);
      }
      if (k > 0 && !t.turn && !quiet && !(t.event && t.event.type !== 'culvert') && R(8) < bend) {
        const tight = clamp(Math.max(re.R, rd.minR * (v.relief === 'steep-pass' && rd.minR <= 90 ? .3 : steep ? .55 : 1)) / Math.sqrt(cfg.curviness), 24, 2000), radius = tight * (1 + 2.2 * R(9) * R(9)); len = radius > 140 ? 180 : 110; ang = Math.min(len / radius, 160 * Math.PI / 180);
        let sg = R(10) < .5 + .45 * H / LIM ? -1 : 1; const room = (g) => LIM - g * H; if (room(sg) < Math.min(ang, .15)) sg = -sg; ang = Math.min(ang, room(sg)); if (ang < .03) ang = 0; ang *= sg;
        if (ang) { const c = ang / len, m = (TILE - len) / 2; t.curvature = c; t.sections = [[t.s0, m, 0], [t.s0 + m, len, c], [t.s0 + m + len, m, 0]]; t.kind = Math.round(1 / Math.abs(c)) + (c > 0 ? 'L' : 'R'); }
      }
      t.heading1 = t.turn ? 0 : H + ang;   // after a turn the new road sets the direction. Bends stay two tiles clear of it, so the stretch in view never meets itself
      t.junction = k > 1 && !quiet && !t.turn && !t.event && !ang && rd.median === 0 && v.road !== 'backroad' && !(p && p.junction) && R(11) < mix('junctions');
      if ((v.road === 'street' || (v.settlement === 'suburb' && v.road === 'suburban-1+1')) && !t.junction && !t.event && !t.turn && !quiet && R(12) < .4) t.bump = { s: t.s0 + 60 + 2 * Math.round(40 * R(13)), h: .09, len: 3.7, table: R(14) < .35 };   // speed bump: 9 cm high, 3.7 m long; some are flat-topped tables
      // set pieces, on straight tiles with nothing else on them: zebra crossings in town, sign gantries over divided roads, roadworks on the edge of open ones
      if (k > 1 && !ang && !t.event && !t.bump && !t.junction && !t.turn && !quiet) { const q = R(15), big = rd.minR > 300, townish = v.settlement === 'city' || v.settlement === 'suburb'; if (townish && !big && q < (v.settlement === 'city' ? .5 : .25)) t.piece = 'crossing'; else if (big && q < .22) t.piece = 'gantry'; else if (!townish && v.road !== 'street' && q > .92) t.piece = 'works';
        // 12-26: laybys out of town, fuel stops anywhere but the city's middle and the mountains (TUNING). side: where it stands, never on the water's side; with a reserve only on ours
        if (!t.piece && !(p && (p.piece === 'fuel' || p.piece === 'layby'))) { const sd = rd.median ? -1 : v.water !== 'none' ? -t.side : R(19) < .5 ? -1 : 1, dry = v.water === 'none' || t.side !== sd;
          if (dry && ['two-lane', 'suburban-1+1', 'surface-2+2', 'remote-highway'].includes(v.road) && v.settlement !== 'wild' && high < 0 && Math.abs(t.grade) < .035 && R(20) < .09) { t.piece = 'fuel'; t.at = sd; }
          else if (dry && !townish && ['two-lane', 'remote-highway'].includes(v.road) && high < 1 && R(21) < .14) { t.piece = 'layby'; t.at = sd; } } }
      t.zc = p ? p.zc + (p.grade + t.grade) / 2 * TILE : 0; return t;
    }
    const first = () => tiles[0];
    function tile(k) { if (k < 0) { const a = tile(0); return { ...a, k, s0: k * TILE, curvature: 0, kind: 'straight', sections: undefined, event: null, bump: null, junction: false, zc: a.zc + k * TILE * a.grade }; } while (tiles.length <= k) tiles.push(build(tiles.length)); return tiles[k]; }
    // height: the grade runs straight from one tile centre to the next, so the road is a chain of parabolas with no kink
    const span = (s) => { const x = s / TILE - .5, k = Math.floor(x); return [tile(k), tile(k + 1), (x - k) * TILE]; };
    const z = (s) => { const [a, b, u] = span(s); return a.zc + a.grade * u + (b.grade - a.grade) * u * u / (2 * TILE); }, grade = (s) => { const [a, b, u] = span(s); return a.grade + (b.grade - a.grade) * u / TILE; };
    // the road across: offsets in metres, + = left, our lane centred on 0 (we keep right). A change of class tapers over the first 80 m of the new tile.
    const edges = (rd, lane) => { const oursL = (rd.ours - .5) * lane, mid = rd.median ? rd.median : rd.turn ? lane : 0; return { right: -lane / 2, oursL, theirsR: oursL + mid, left: oursL + mid + rd.theirs * lane, shoulder: rd.shoulder }; };
    // past its first 80 m a tile's cross-section is constant: kept per tile (12-25). Readers never write into it.
    let flat = new WeakMap();
    function section(s, lane) {
      const t0 = tile(Math.floor(s / TILE)), kept = (s - t0.s0) / 80 < 1 || t0.turn ? null : flat.get(t0); if (kept && kept.lane === lane) return kept.out;
      const out = sectionAt(s, lane); if (!((s - t0.s0) / 80 < 1) && !t0.turn) flat.set(t0, { lane, out }); return out;
    }
    function sectionAt(s, lane) {
      // from class q to class b, u = 0..1 of the way: over the first 80 m of a tile, or round the corner of a turn
      const t = tile(Math.floor(s / TILE)), T = t.turn, corner = !!T && s > T.a, p = tile(t.k - 1), b = ROAD[corner ? T.road : t.road], q = ROAD[corner ? t.road : p.turn ? p.turn.road : p.road], u = corner ? (s - T.a) / TURN.len : (s - t.s0) / 80, e = edges(b, lane), look = corner && s < T.s ? q : b;
      let out = { ...e, crown: b.crown, rough: b.rough, split: b.median ? 1 : 0, back: b === ROAD.backroad ? 1 : 0 };   // split: 1 = each direction has its own crown; back: 1 = a back road's extra unevenness
      if (u < 1 && q !== b) { const f = edges(q, lane), w = smooth(u); for (const key in f) out[key] = f[key] + (e[key] - f[key]) * w; out.crown = q.crown + (b.crown - q.crown) * w; out.rough = q.rough + (b.rough - q.rough) * w; out.split = (q.median ? 1 : 0) * (1 - w) + (b.median ? 1 : 0) * w; out.back = (q === ROAD.backroad ? 1 : 0) * (1 - w) + (b === ROAD.backroad ? 1 : 0) * w; }
      out.rough *= cfg.bumps; out.road = corner && look === b ? T.road : t.road; out.lines = look.lines; out.ours = look.ours; out.theirs = look.theirs; out.turn = look.turn; out.median = look.median; return out;
    }
    function reroll(next, fromK) {   // new settings from tile fromK on; everything before it (behind the car and in view) stays exactly as it is
      flat = new WeakMap(); cfg = parse(next); fromK = Math.max(0, fromK | 0); tile(Math.max(0, fromK - 1)); tiles.length = Math.min(tiles.length, fromK);
      for (const a of AXES) { const keep = runs[a].filter((r) => r.start < fromK); runs[a].length = 0; runs[a].push(...keep); const r = last(a); if (r) r.end = Math.min(r.end, fromK); }
      plan.version++; plan.from = fromK; return plan;
    }
    const plan = { seed, us: !!us, version: 0, from: 0, tile, z, grade, section, reroll, runs, settings: () => cfg, get wear() { return cfg.wear; } }; return plan;
  }
  // the first tile a live change may touch: past the drawn ribbon (347 m ahead of the car) plus the 100 m its height needs
  const rerollFrom = (dist) => Math.ceil((dist + 347 + 100) / TILE);
  const hash = (id) => { let h = 2166136261; for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); return (h ^ (h >>> 15)) >>> 0; };
  // UPKEEP (12-26, Anya: rules for where posts, cateyes and fresh or faded paint appear). One answer per stretch of up to 800 m of one road class; TUNING, not measured.
  // wear 0 = fresh paint .. 1 = mostly gone; posts = 'all', 'bends' or null; studs = true / false; studLoss = share of studs missing. pass country gets few studs (snow ploughs)
  const KEEP = { 'dense-highway': [.15, 1, .95], 'remote-highway': [.35, 1, .7], 'surface-2+2': [.35, .35, .6], 'suburban-1+1': [.45, .1, .4], 'two-lane': [.5, .6, .45], street: [.6, 0, 0], backroad: [.8, .12, 0] };
  function upkeep(plan, S, eu) {
    const k = Math.max(0, Math.floor(S / TILE)), q = plan.tile(k), memo = plan.keepMemo || (plan.keepMemo = new Map()), key = k + (eu ? 'e' : 'u'), was = memo.get(key); if (was && was.q === q) return was.v;
    const g = Math.floor(k / 4), u = (n) => hash([plan.seed, g, q.road, n].join(':')) % 1000 / 1000, [age, post, stud] = KEEP[q.road] || KEEP['two-lane'], high = ['mountain', 'pass', 'steep-pass'].includes(q.relief);
    const wear = u('new') < .14 ? 0 : Math.max(0, Math.min(1, (age + .7 * (u('wear') - .5)) * (plan.wear === undefined ? 1 : plan.wear))), chance = Math.min(1, post * (eu ? 1.7 : 1) + (high ? .3 : 0)), r = u('post');
    const v = { wear, posts: r < chance ? 'all' : r < chance + .4 ? 'bends' : null, studs: u('stud') < stud * (eu ? .65 : 1) * (high ? .3 : 1), studLoss: .3 * wear };
    if (memo.size > 4000) memo.clear(); memo.set(key, { q, v }); return v;
  }
  // How much light a reflector still sends back, 0.02 to 1 of a new one (12-28, Anya's night drive: her cateyes were dimmer than the lane lines except close in, and rain should wash them).
  // wear = the stretch's (0..1), r1 and r2 = this reflector's own luck (0..1), W = road wetness. Scratches stay; dirt goes in the wet. kind 'post' stands clear of the tyres. TUNING values.
  function reflectorK(wear, r1, r2, W, kind) { const post = kind === 'post', lens = Math.exp(-(post ? 1.6 : 4.5) * wear * wear * (.5 + r1)), dirt = 1 - Math.min(.9, (post ? .7 : 1.5) * wear) * (.4 + .6 * r2), x = Math.min(1, Math.max(0, W / .6)), wash = x * x * (3 - 2 * x); return Math.max(.02, lens * (dirt + (1 - dirt) * .95 * wash)); }
  // Sign faces: up high and away from the tyres, so age only takes part of their light (a third left at the worst; TUNING). Eased over the 200 m ahead, so nothing jumps where one stretch meets the next.
  const signAge = (plan, dist) => { const u = Math.max(0, dist) / TILE, k = Math.floor(u), q = (j) => 1 - .67 * Math.pow(upkeep(plan, j * TILE, false).wear, 1.5); return q(k) + (q(k + 1) - q(k)) * (u - k); };
  const limitNumber = (plan, t) => (plan.us ? Math.round(t.kmh / MPH / 5) * 5 : t.kmh), limitText = (plan, t) => limitNumber(plan, t) + (plan.us ? ' mph' : ' km/h');   // what the sign says
  RF.RoadPlan = { signAge, reflectorK, usMph, limitNumber, limitText, TURN, upkeep, hash, LADDERS, AXES, ROAD, SETTLE, RELIEF, TILE, parse, make, rerollFrom, pair };
  if (typeof module === 'object' && module && module.exports) module.exports = RF.RoadPlan;
})(typeof globalThis !== 'undefined' ? globalThis : this);
