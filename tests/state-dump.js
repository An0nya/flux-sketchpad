// STATE DUMP (owner 10-29), headless: node tests/state-dump.js — exits 1 on failure.
// Save writes every option, the pose and readable context; load sets the exact saved values (no default swap), drops keys this
// build does not know, gives keys the file lacks the current default, and pauses at the saved spot (RF.DriveAnim.readState/loadState).
const { load } = require('./load.js'); const RF = load(); const A = RF.DriveAnim, O = RF.Options;
let fails = 0; const ok = (name, cond, detail) => { console.log((cond ? '[PASS] ' : '[FAIL] ') + name + (detail !== undefined ? '  — ' + JSON.stringify(detail) : '')); if (!cond) fails++; };
const d = O.defaults(), keys = Object.keys(d), pick = keys.find((k) => typeof d[k] === 'boolean' && k !== 'playing' && k !== 'mountainPass');
const ui = { dvOpts: Object.assign({}, d, { [pick]: !d[pick], mountainPass: true, scene: 'road' }), dvAnim: { view: 'anim', playing: true, dist: 395, t: 12.5, total: 395 } };
const dump = JSON.parse(JSON.stringify(A.stateDump(ui)));
ok('SD dump is a flux-state with every option', dump.kind === A.STATE_KIND && keys.every((k) => k in dump.options));
ok('SD changed lists what differs from the defaults', pick in dump.changed && 'mountainPass' in dump.changed || d.mountainPass === true, Object.keys(dump.changed));
ok('SD pose saved', dump.pose.dist === 395 && dump.pose.t === 12.5 && dump.pose.playing === true, dump.pose);
ok('SD where: mountain pass tile and grade at 395 m', dump.where.road === 'mountain pass' && dump.where.tileIndex === Math.floor(395 / A.TILE_LEN) && Math.abs(dump.where.gradePct + 8) < 0.5, dump.where);
ok('SD headless context fails soft (readouts/env carry an error, the dump still saves)', !!dump.readouts && !!dump.env);
// a value that would be a superseded default under migrateProfile must survive a load as saved
const stale = O.OPTIONS.find((e) => e.kind === 'profile' && e.defaultHistory && e.defaultHistory.length);
const file = JSON.parse(JSON.stringify(dump)); file.options.notARealKey = 1; delete file.options[keys[keys.length - 1]];
if (stale) file.options[stale.id] = JSON.parse(JSON.stringify(stale.defaultHistory[0].value));
const r = A.readState(file);
ok('SD unknown key dropped and listed', r.ignored.includes('notARealKey') && !('notARealKey' in r.opts), r.ignored);
ok('SD missing key takes the default and is listed', r.missing.includes(keys[keys.length - 1]) && JSON.stringify(r.opts[keys[keys.length - 1]]) === JSON.stringify(d[keys[keys.length - 1]]), r.missing);
if (stale) ok('SD exact values: an old default is NOT swapped for the new one (' + stale.id + ')', JSON.stringify(r.opts[stale.id]) === JSON.stringify(stale.defaultHistory[0].value), r.opts[stale.id]);
// 'extra' options are not in defaults() but are part of the state: a saved own beam must survive the load (10-30: ownLow,
// wetness and deerBehaviour were dropped as "ignored", so a loaded pose silently used the scene's lamp)
const extra = { ownLow: 'builtin:sqm-samples.json:4', wetness: 0.4, deerBehaviour: true };
const fx = JSON.parse(JSON.stringify(dump)); Object.assign(fx.options, extra); const rx = A.readState(fx);
ok('SD extra options kept (ownLow, wetness, deerBehaviour)', Object.keys(extra).every((k) => rx.opts[k] === extra[k] && !rx.ignored.includes(k)), { ignored: rx.ignored });
ok('SD extra options absent from the file are not listed as missing', !rx.missing.some((k) => O.byId[k] && O.byId[k].kind === 'extra'), rx.missing);
ok('SD derived/game/session keys still dropped', O.OPTIONS.filter((e) => ['derived', 'game', 'session'].includes(e.kind)).every((e) => { const f = JSON.parse(JSON.stringify(dump)); f.options[e.id] = 1; const q = A.readState(f); return !(e.id in q.opts) || e.id in d; }));
ok('SD wrong kind is refused', !!A.readState({ kind: 'beam' }).error && !!A.readState(null).error);
ok('SD newer version is refused', !!A.readState({ kind: A.STATE_KIND, version: 99 }).error);
// load: options replaced, pose restored, paused, one setDV call
const ui2 = { dvOpts: Object.assign({}, d), dvAnim: { view: 'anim', playing: true, dist: 0, t: 0, total: 0 } }; let calls = [];
const msg = A.loadState(ui2, dump, (u, k, v) => { calls.push([k, v]); u.dvOpts[k] = v; u.dvAnim.playing = v; });
ok('SD load sets the saved options', ui2.dvOpts[pick] === !d[pick] && ui2.dvOpts.mountainPass === true);
ok('SD load restores the pose, paused', ui2.dvAnim.dist === 395 && ui2.dvAnim.t === 12.5 && calls.length === 1 && calls[0][0] === 'playing' && calls[0][1] === false, { st: ui2.dvAnim, calls });
ok('SD load message names the spot', /395 m/.test(msg) && /Paused/.test(msg), msg);
ok('SD load refused during a game', /game/.test(A.loadState({ dvOpts: {}, dvBase: {}, dvAnim: {} }, dump, () => {})));
// 12-24: what the options do not say: high beam, the road's re-plans, the beams in use
{ RF.Beams = RF.Beams || require('../js/beams.js'); const g = JSON.parse(JSON.stringify(dump)); g.live = { highMode: 'auto', high: true, adapt: null, road: { seed: 1, log: [['', 0]] }, traffic: null };
  ok('SD live part is read back, and an old file without it still loads', A.readState(g).live.highMode === 'auto' && A.readState(dump) && !A.readState({ ...dump, live: undefined }).error);
  const lut = { h0: -10, v0: -5, step: 1, nh: 20, nv: 10, data: Float32Array.from({ length: 200 }, (_, i) => i) }; g.options.ownLow = 'design';
  g.beams = { low: { id: 'state:design', beam: RF.Beams.serialise(RF.Beams.fromLut(lut, { name: 'x', beamKind: 'low', conv: 'A' })) }, high: null, pool: null };
  const u = { dvOpts: Object.assign({}, d), dvAnim: { view: 'anim', playing: true, dist: 0, t: 0, total: 0 } }, m = A.loadState(u, g, (q, k, v) => { q.dvOpts[k] = v; });
  ok('SD the design beam travels in the file and becomes our low beam', u.dvOpts.ownLow === 'state:design' && !/could not be read/.test(m), m);
  g.beams.low.beam.checksum = 'bad'; const m2 = A.loadState(u, g, (q, k, v) => { q.dvOpts[k] = v; }); ok('SD a damaged beam is reported, and the rest still loads', /could not be read/.test(m2) && /Paused/.test(m2)); }
console.log(fails ? fails + ' FAILED' : 'all state-dump checks passed'); process.exit(fails ? 1 : 0);
