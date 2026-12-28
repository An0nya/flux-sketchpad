/* RU (12-23): the endless road's panel: a kind of road, five from/to pairs, curviness, bumps, a new-road button and saved roads. It only reads and writes two options
   (freeRoadSettings, seed). Picking a kind pins some axes and leaves the rest automatic; changing anything by hand shows "Custom". */
(function (root) {
  'use strict';
  const RF = root.RF, KEY = 'flux/roadPresets', P = () => RF.RoadPlan;
  const NAMES = { settlement: 'Surroundings', road: 'Road', relief: 'Hills', cover: 'Greenery', water: 'Water' };
  const RUNG = { 'dense-highway': 'motorway, 3 lanes', 'remote-highway': 'highway, 2 lanes', 'surface-2+2': 'main street, 2 lanes', 'suburban-1+1': 'with turn lane', 'two-lane': 'two-lane', street: 'street', backroad: 'back road', 'steep-pass': 'steep pass', large: 'lake or sea', none: 'none' };
  const PRESETS = [
    ['Anything goes', {}], ['City', { settlement: 'city', relief: { min: 'flat', max: 'rolling' } }], ['Suburbs', { settlement: 'suburb', relief: { min: 'flat', max: 'rolling' }, cover: { min: 'grass', max: 'park' } }],
    ['Motorway', { road: 'dense-highway', settlement: { min: 'suburb', max: 'rural' }, relief: { min: 'flat', max: 'hilly' } }], ['Remote highway', { road: 'remote-highway', settlement: { min: 'rural', max: 'wild' }, relief: { min: 'flat', max: 'mountain' } }],
    ['Open country', { road: 'two-lane', settlement: { min: 'rural', max: 'wild' }, relief: { min: 'flat', max: 'hilly' }, cover: { min: 'bare', max: 'grass' } }], ['Hilly forest', { road: { min: 'two-lane', max: 'backroad' }, settlement: 'wild', relief: { min: 'rolling', max: 'hilly' }, cover: 'forest' }],
    ['Back roads', { road: 'backroad', settlement: { min: 'rural', max: 'wild' }, relief: { min: 'rolling', max: 'mountain' }, bumps: 1.4 }], ['Riverside', { water: { min: 'creek', max: 'river' }, road: { min: 'two-lane', max: 'backroad' }, settlement: { min: 'rural', max: 'wild' } }],
    ['Mountain pass', { road: 'two-lane', settlement: 'wild', relief: { min: 'mountain', max: 'pass' } }], ['Steep pass', { road: 'two-lane', settlement: 'wild', relief: 'steep-pass', curviness: 1.3 }],
  ];
  const text = (o) => { const out = {}; for (const a of P().AXES) if (o[a] && o[a] !== 'auto') out[a] = o[a]; for (const k of ['curviness', 'bumps', 'wear']) if (o[k] !== undefined && +o[k] !== 1) out[k] = +o[k]; if (+o.turns > 0) out.turns = +o.turns; if (o.ask) out.ask = o.ask; return Object.keys(out).length ? JSON.stringify(out) : ''; };
  const saved = () => { try { return JSON.parse(root.localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } };
  const canon = (s) => JSON.stringify({ ...P().parse(s || ''), ask: null, turns: 0 });   // turning off is not part of the kind of road
  function which(s) { const c = canon(s), i = PRESETS.findIndex(([, o]) => canon(text(o)) === c); if (i >= 0) return 'p' + i; const m = saved(); for (const n in m) if (canon(m[n]) === c) return 's' + n; return 'custom'; }
  // the next place of a kind past `dist`: where to put the car so it is just ahead. null = none within 60 km (or not on this kind of road)
  const PLACES = { tunnel: 'tunnel', bridge: 'bridge', viaduct: 'viaduct', crossing: 'zebra crossing', gantry: 'sign gantry', works: 'roadworks', bump: 'speed bump', junction: 'junction', layby: 'layby', fuel: 'fuel stop', turn: 'turning' };
  function next(kind, dist, plan) { const T = P().TILE; for (let k = Math.max(0, Math.floor((dist + 160) / T)); k < dist / T + 300; k++) { const q = plan.tile(k), s = q.event && q.event.type === kind ? q.s0 + q.event.a : q.piece === kind || kind === 'junction' && q.junction ? q.s0 + 100 : kind === 'bump' && q.bump ? q.bump.s : kind === 'turn' && q.turn ? q.turn.a : null; if (s !== null && s - 130 > dist + 20) return s - 130; } return null; }
  function build(E, set, get, box, jump) {
    const sel = E('select', { 'data-road': 'kind', 'aria-label': 'Kind of road' }), rows = {};
    const row = (name, ...kids) => { const r = E('div', { class: 'look-row' }, E('span', {}, name)); const w = E('span', { class: 'road-pair' }); w.append(...kids); r.append(w); box.append(r); return r; };
    const state = () => { const c = {}; for (const a of P().AXES) { const L = P().LADDERS[a], x = rows[a][0].value, y = rows[a][1].value; let i = x === '' ? 0 : L.indexOf(x), j = y === '' ? L.length - 1 : L.indexOf(y); if (i > j) [i, j] = [j, i]; if (i === j) c[a] = L[i]; else if (i > 0 || j < L.length - 1) c[a] = { min: L[i], max: L[j] }; } c.curviness = Math.round(100 * Math.pow(2, +curv.value)) / 100; c.bumps = +bumps.value; c.wear = +wear.value; c.turns = +turns.value; return c; };
    const commit = () => set('freeRoadSettings', text(state()));
    row('Kind of road', sel); sel.addEventListener('change', () => { const v = sel.value; const tn = +turns.value; if (v[0] === 'p') set('freeRoadSettings', text({ ...PRESETS[+v.slice(1)][1], turns: tn })); else if (v[0] === 's') { let q = {}; try { q = JSON.parse(saved()[v.slice(1)] || '{}'); } catch (e) { /* a damaged saved road counts as automatic */ } set('freeRoadSettings', text({ ...q, turns: tn })); } });
    const land = E('select', { 'data-road': 'country', 'aria-label': 'Country', title: 'Signs, markings, speed limits and the speed unit.' }, ...[['auto', 'automatic (US)'], ['us', 'US'], ['eu', 'Europe']].map(([v, n]) => E('option', { value: v }, n))); land.addEventListener('change', () => set('roadCountry', land.value)); row('Country', land);
    for (const a of P().AXES) { rows[a] = ['from', 'to'].map((end) => { const s = E('select', { 'data-road': a + '-' + end, 'aria-label': NAMES[a] + ' ' + end }, E('option', { value: '' }, end + ': any'), ...P().LADDERS[a].map((r) => E('option', { value: r }, RUNG[r] || r))); s.addEventListener('change', () => { if (end === 'from' && rows[a][1].value === '' && s.value !== '') rows[a][1].value = s.value; commit(); }); return s; }); row(NAMES[a], ...rows[a]); }
    const range = (name, min, max, step) => { const s = E('input', { type: 'range', min, max, step, 'data-road': name, 'aria-label': name }); s.addEventListener('change', commit); return s; };
    const curv = range('curviness', -2, 2, .25), bumps = range('bumps', 0, 3, .25), wear = range('wear', 0, 2.5, .25); wear.title = 'How worn the paint, cateyes and post reflectors are. In the middle each kind of road has its own; left = all new, right = badly neglected. Rain washes the dirt off, not the wear.'; row('Curviness', curv); row('Bumps', bumps); row('Wear', wear);
    // turning off (12-26): the next corner past the view goes that way. The request is part of the road's settings, so a saved drive keeps it
    const turns = E('select', { 'data-road': 'turns', 'aria-label': 'The road turns off by itself' }, ...[['0', 'never'], ['.4', 'sometimes'], ['1', 'often']].map(([v, n]) => E('option', { value: v }, n))), turnNote = E('small', { 'data-road': 'turn-note', role: 'status' });
    const ask = (dir) => { const plan = RF.Touge.plan, st = RF.DriveAnim._.S(RF.UI); if (!plan) return; let q = {}; try { q = JSON.parse(get().freeRoadSettings || '{}'); } catch (e) { /* unreadable settings count as automatic */ }
      const from = P().rerollFrom(st.dist || 0); set('freeRoadSettings', text({ ...q, ask: { dir, from } })); const trial = P().make(plan.seed, plan.log[0][0], plan.us); for (const [s, k] of plan.log.slice(1)) trial.reroll(s, k); trial.reroll(text({ ...q, ask: { dir, from } }), from);
      let k = from; while (k < from + 12 && !trial.tile(k).turn) k++; const t = k < from + 12 ? trial.tile(k) : null; turnNote.textContent = t ? 'Turning ' + (dir > 0 ? 'left' : 'right') + ' in ' + ((t.turn.a - (st.dist || 0)) / 1000).toFixed(1) + ' km.' : 'No side roads on this kind of road. Pick one that can be a two-lane road, a street or a back road, without fixed water.'; };
    const tl = E('button', { type: 'button', class: 'toggle', 'data-road': 'turn-left' }, 'Left'), tr = E('button', { type: 'button', class: 'toggle', 'data-road': 'turn-right' }, 'Right'); tl.addEventListener('click', () => ask(1)); tr.addEventListener('click', () => ask(-1));
    row('Take the next turning', tl, tr); box.append(turnNote); turns.addEventListener('change', commit); row('Turns off by itself', turns);
    const fresh = E('button', { type: 'button', class: 'toggle', 'data-road': 'new' }, 'New road'), save = E('button', { type: 'button', class: 'toggle', 'data-road': 'save' }, 'Save this road type'), name = E('input', { type: 'text', 'data-road': 'name', 'aria-label': 'Name for this road type', placeholder: 'name', size: 10, maxlength: 24 });
    fresh.addEventListener('click', () => set('seed', 1 + (Date.now() * 2654435761 >>> 0) % 99999)); save.addEventListener('click', () => { const n = name.value.trim(); if (!n) { name.focus(); return; } const m = saved(); m[n] = text(state()); try { root.localStorage.setItem(KEY, JSON.stringify(m)); } catch (e) { return; } name.value = ''; sync(get()); });
    const place = E('select', { 'data-road': 'place', 'aria-label': 'Go to the next' }, ...Object.entries(PLACES).map(([v, n]) => E('option', { value: v }, n))), go = E('button', { type: 'button', class: 'toggle', 'data-road': 'go' }, 'Go'), said = E('small', { 'data-road': 'go-note', role: 'status' });
    go.addEventListener('click', () => { const plan = RF.Touge.plan, st = RF.DriveAnim._.S(RF.UI), d = plan ? next(place.value, st.dist || 0, plan) : null; said.textContent = d === null ? 'No ' + PLACES[place.value] + ' in the next 60 km of this road. Try another kind of road.' : ''; if (d !== null) jump(d); });
    if (jump) { row('Go to the next', place, go); box.append(said); }
    row('', fresh); row(name, save); box.append(E('small', {}, 'Changes start just past what you can see, so the road under you never jumps.'));
    function sync(o) {
      box.hidden = !(o.freeRoad && o.mountainPass); if (box.hidden) return; const s = o.freeRoadSettings || '', c = P().parse(s), v = which(s), opts = [...PRESETS.map(([n], i) => ['p' + i, n]), ...Object.keys(saved()).map((n) => ['s' + n, n]), ...(v === 'custom' ? [['custom', 'Custom']] : [])], sig = JSON.stringify(opts);
      if (sel._sig !== sig) { sel._sig = sig; sel.replaceChildren(...opts.map(([a, b]) => E('option', { value: a }, b))); } sel.value = v; land.value = o.roadCountry || 'auto';
      for (const a of P().AXES) { const L = P().LADDERS[a], [i, j] = c[a], any = i === 0 && j === L.length - 1; rows[a][0].value = any ? '' : L[i]; rows[a][1].value = any ? '' : L[j]; } curv.value = Math.log2(c.curviness); bumps.value = c.bumps; wear.value = c.wear; turns.value = c.turns > .7 ? '1' : c.turns > 0 ? '.4' : '0';
    }
    return { box, sync };
  }
  // one line for the tile readout: where we are
  const label = (dist) => { const t = RF.Touge.plan.tile(Math.floor(dist / P().TILE)), n = (v) => RUNG[v] || v; return (dist / 1000).toFixed(1) + ' km · ' + t.settlement + ' · ' + n(t.road) + ' · ' + n(t.relief) + ' ' + (100 * RF.Touge.plan.grade(dist)).toFixed(0) + '% · ' + t.cover + (t.water !== 'none' ? ' · ' + (t.water === 'large' ? 'waterside' : t.water) : '') + (t.event ? ' · ' + t.event.type : '') + ' · ' + P().limitText(RF.Touge.plan, t); };
  // the Details tab: what was asked for, and what the road is here
  function details(o, dist) {
    const plan = RF.Touge.plan, T = P().TILE, t = plan.tile(Math.floor(dist / T)), n = (v) => RUNG[v] || v, c = P().parse(o.freeRoadSettings || ''), v = which(o.freeRoadSettings || '');
    const mix = P().AXES.map((a) => { const L = P().LADDERS[a], [i, j] = c[a]; return NAMES[a] + ': ' + (i === 0 && j === L.length - 1 ? 'any' : i === j ? n(L[i]) : n(L[i]) + ' to ' + n(L[j])); });
    if (c.curviness !== 1) mix.push('Curviness ×' + c.curviness); if (c.bumps !== 1) mix.push('Bumps ×' + c.bumps); if (c.wear !== 1) mix.push('Wear ×' + c.wear);
    const lane = 3.5, e = plan.section(dist, lane), up = Object.entries(PLACES).map(([k, name]) => [next(k, dist - 150, plan), name]).filter(([s]) => s !== null && s + 130 - dist < 2000).map(([s, name]) => [s + 130 - dist, name]).sort((a, b) => a[0] - b[0]).slice(0, 3);
    return { kind: v[0] === 'p' ? PRESETS[+v.slice(1)][0] : v === 'custom' ? 'Custom' : v.slice(1), mix, here: [NAMES.settlement + ': ' + t.settlement, 'Road: ' + n(t.road), 'Hills: ' + n(t.relief), 'Greenery: ' + t.cover, 'Water: ' + n(t.water)].concat(t.event ? ['In: ' + t.event.type] : []),
      lanes: Math.max(1, Math.round((e.oursL - e.right) / lane)) + ' / ' + Math.max(1, Math.round((e.left - e.theirsR) / lane)), limit: P().limitText(plan, t), next: up.length ? up.map(([d, name]) => name + ' in ' + d.toFixed(0) + ' m') : 'nothing within 2 km' };
  }
  RF.RoadUI = { build, details, next, PLACES, label, PRESETS, text, which, saved };
})(typeof globalThis !== 'undefined' ? globalThis : this);
