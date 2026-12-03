// STREAKOCC / STREAKPAT (options streakOcclusion / streakLampPattern, 11-30): node tests/streak-occlusion.js — exits 1 on any failure.
// GPU side (the lamp pattern is GPU only): tests/regress/STRK-streak-pattern.js.
//  1. streakBlocked, lamp 8 m up 40 m ahead: nothing in the way = not blocked; a wall across the lamp-to-mirror-point path = blocked;
//     the same wall moved off that path (to the side) = not blocked; a box within 1.5 m of the lamp (its own head) = not blocked.
//  2. CPU frame, wet road, one street lamp: option on with nothing in the way = byte-identical to off.
//  3. the same frame with a wall blocking the lamp's light path to the road: on removes the streak (darker, never brighter); off keeps it.
const RF = require('./load.js').load(), D = RF.Drive;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
const eye = [0, 0, 1.2], L = { x: 40, y: 0, z: 8, cd: 900, rgb: [1, 0.8, 0.5] };
// the mirror point: k = 1.2 / 9.2, x = 40k = 5.22 m. A wall 1 m thick at x 20 standing 3-6 m up crosses the lamp -> (5.22, 0, 0) path (height 4.5 m there) but not the eye's view of the road below it.
const box = (x, y, z0, z1, hx, hy) => ({ k: 'box', x, y, z0, z1, hx, hy, yaw: 0, mat: 'wall' });
const wall = box(20, 0, 3, 6, 0.5, 3), side = box(20, 8, 3, 6, 0.5, 3), head = box(39.5, 0, 7.6, 8.4, 0.6, 0.3);
ok('nothing in the way: not blocked', D.streakBlocked(L, eye, []) === false);
ok('wall across the light path: blocked', D.streakBlocked(L, eye, [wall]) === true);
ok('the same wall 8 m to the side: not blocked', D.streakBlocked(L, eye, [side]) === false);
ok('a box within 1.5 m of the lamp (its own head): not blocked', D.streakBlocked(L, eye, [head]) === false);
// 2 + 3. CPU frames
const scene = (objects) => ({ objects, markings: [], verge: ['gravel', 1.5, 'grass'] });
const frame = (objects, occ) => D.render({ w: 96, h: 54, hfov: 50, lamps: [], lut: D.lutFrom(() => 0), conv: 'A', lane: 3.5, eye, scene: scene(objects), pointLights: [L],
  look: { wet: true, wetness: 0.8, wetSheen: true, wetModel: 'ggx', RL: 0.2, ambient: 0, streakOcclusion: occ } });
const rgb = (r) => Array.from(r.rgb), same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const f0 = rgb(frame([], false)), f1 = rgb(frame([], true));
ok('CPU: on with nothing in the way = off, byte for byte', same(f0, f1));
const w0 = rgb(frame([wall], false)), w1 = rgb(frame([wall], true));
let darker = 0, brighter = 0; for (let i = 0; i < w0.length; i++) { if (w1[i] < w0[i]) darker += w0[i] - w1[i]; if (w1[i] > w0[i]) brighter++; }
ok('CPU: wall blocking the light path, on removes the streak (darker, never brighter)', darker > 0 && brighter === 0, { darker, brighter });
// 4. REFLOCC (12-01): a reflector disc inside a guardrail box (as the pass builds them) streaks with blocked streaks off, not with it on; one in the open streaks either way
{ const lut = D.lutFrom(() => 20000), base = { eye: [-2, 0.37, 1.2], lamps: [[0, -0.7, 0.65], [0, 0.7, 0.65]], lut, lane: 3.5 };
  const rail = { k: 'box', x: 20, y: -3, z0: 0.62, z1: 0.9, hx: 4.05, hy: 0.065, yaw: 0, mat: 'sign-back', cls: 'rail' }, inRail = { k: 'disc', x: 19.92, y: -3, z: 0.86, r: 0.065, nx: -1, ny: 0, nz: 0, mat: 'reflector-white', cls: 'post' };
  const open = { k: 'disc', x: 30, y: 3, z: 0.86, r: 0.065, nx: -1, ny: 0, nz: 0, mat: 'reflector-white', cls: 'post' };
  const n = (on) => D.surfaceSources([rail, inRail, open], Object.assign({}, base, { look: { wet: true, wetSheen: true, RL: 0.2, ambient: 0, streakOcclusion: on } })).length;
  ok('reflector inside the guardrail: streaks with blocked streaks off, not with it on; the open one stays', n(false) === 2 && n(true) === 1, { off: n(false), on: n(true) }); }
console.log(fails ? 'streak-occlusion: ' + fails + ' FAILED' : 'all streak-occlusion checks passed');
process.exit(fails ? 1 : 0);
