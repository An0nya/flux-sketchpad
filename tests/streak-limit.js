// STREAKLIMIT (option streakLimit, 12-26): which lights may throw a road streak, and that the skipped ones are the faint ones. The shader's own skips are checked on pictures.
'use strict';
const RF = require('./load.js').load(), D = RF.Drive, eye = [-2, .37, 1.2]; let bad = 0; const ok = (n, c, d) => { console.log((c ? '[ok] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!c) bad++; };
const src = (x, cd) => ({ x, y: 3, z: 6, cd, rgb: [1, .8, .5] }), list = Array.from({ length: 50 }, (_, i) => src(20 + 7 * i, 4000)), E = (q) => q.cd / ((q.x - eye[0]) ** 2 + (q.y - eye[1]) ** 2 + (q.z - eye[2]) ** 2);
ok('off leaves the list alone', D.streakPick(list, eye, D.streakLimitOf({ streakLimit: 'off' })) === list && D.streakLimitOf({}) === null);
ok('skip faint keeps every light', D.streakPick(list, eye, D.streakLimitOf({ streakLimit: 'faint' })) === list);
for (const [k, n] of [['fewer', 24], ['fewest', 12]]) { const r = D.streakPick(list, eye, D.streakLimitOf({ streakLimit: k })); ok(k + ' keeps at most ' + n + ', the nearest of equal lamps', r.length <= n && r.length > n * .7 && r.every((q, i) => q.x === list[i].x), r.length); ok(k + ' never brightens one', r.every((q, i) => q.cd <= list[i].cd)); }
{ // driving past: a lamp's strength never jumps
  let worst = 0; const lim = D.streakLimitOf({ streakLimit: 'fewest' }); let was = null; for (let d = 0; d < 60; d += .25) { const now = new Map(D.streakPick(list.map((q, i) => ({ ...q, x: q.x - d, i })).filter((q) => q.x > 0), eye, lim).map((q) => [q.i, E(q)])); if (was) for (const [i, e] of now) if (list[i].x - d > 12) worst = Math.max(worst, Math.abs(e - (was.get(i) || 0)) / E(src(12, 4000))); was = now; } ok('lamps fade in and out, none pops', worst < .03, (100 * worst).toFixed(1) + ' % of the nearest lamp per 25 cm'); }
{ // glare off the road: fewer points, the same light, direct lamps untouched
  const L = Array.from({ length: 30 }, (_, i) => [1, 0, -.1, 1 / (i + 1), 1, 1, 1, .02]).concat([[1, 0, 0, 3, 1, 1, 1]]), S = (l) => l.reduce((s, q) => s + q[3], 0), r = D.glarePick(L.map((q) => q.slice()), D.streakLimitOf({ streakLimit: 'fewest' }));
  ok('road glare keeps its 5 strongest points and all its light', r.filter((q) => q[7]).length <= 5 && Math.abs(S(r) - S(L)) < 1e-9 && r.some((q) => !q[7] && q[3] === 3), r.length); ok('off: the same list', D.glarePick(L, null) === L); }
{ const T = require('fs').readFileSync(require('path').join(__dirname, '../js/drive-three-shaders.js'), 'utf8'), { offProgram, OPTION_DEFINES } = require('./esm.js'); ok('with the option off the shader text has none of it', !/scCut|scC\b/.test(offProgram(T, OPTION_DEFINES)) && /scCut/.test(T)); }
console.log(bad ? bad + ' FAILED' : 'all streak-limit checks passed'); process.exit(bad ? 1 : 0);
