// Flat-scene mesh furniture (js/drive-furnish.js): traced shapes swapped one for one, the caller's list untouched, nothing done when every option is off.
'use strict';
const RF = require('./load.js').load(), D = RF.Drive, F = RF.DriveFurnish; let bad = 0;
const ok = (n, c, d) => { console.log((c ? '[ok] ' : '[FAIL] ') + n + (d ? '  - ' + d : '')); if (!c) bad++; };
const on = { meshLamps: true, meshSigns: true, meshDelineators: true, meshPowerlines: true, us: true };
ok('off: not wanted', !F.wants({}) && !F.wants({ ...on, mountainPass: true }) && F.wants(on));
const K = D.kit({ Lw: 3.6, A: null, rand: () => 0.5 });
K.post(20, -2.7); K.sign(40, 7, 'green', { w: 1.8, h: 1 }); K.sign(60, -4, 'yellow', { w: 0.7 }); K.signal(100, 0, 5.25, 'red', true);
K.add({ k: 'cyl', x: 101, y: -3, r: 0.07, z0: 0, z1: 5.8, mat: 'pole', cls: 'signal' });
for (const [side, x] of [[-1, 25], [1, 75]]) { const b = side < 0 ? -2.8 : 6.4, h = b - side * 0.8;
  K.O.push({ k: 'cyl', x, y: b, r: 0.065, z0: 0, z1: 7, mat: 'pole', cls: 'street-lamp' }, { k: 'box', x, y: (b + h) / 2, hx: 0.08, hy: 0.5, z0: 6.9, z1: 7, mat: 'pole', cls: 'street-lamp' }, { k: 'ell', x, y: h, z: 6.9, rx: 0.3, ry: 0.18, rz: 0.05, mat: 'lamp-head', emit: [1, 1, 1], cls: 'street-lamp', street: [0, -side] }); }
for (const x of [20, 80, 140]) K.O.push({ k: 'cyl', x, y: -9, r: 0.13, z0: 0, z1: 9, mat: 'pole', cls: 'powerline' });
K.O.push({ k: 'cyl', x: 50, y: -9, z0: 8, z1: 9, r: 0.03, axis: [1, 0, 0], mat: 'wire', cls: 'powerline' });
const before = K.O.length, q = F.flat(K.O, on), n = (k) => q.furn.filter((r) => r.key.startsWith(k)).length;
ok('the caller keeps its list', K.O.length === before);
ok('one mesh per piece', n('lamp') === 2 && n('delin-us') === 1 && n('board-') === 2 && n('sighead') === 1 && n('sigpole') === 1 && n('upole-us') === 3, JSON.stringify(q.furn.map((r) => r.key)));
ok('board size in the key', q.furn.some((r) => r.key === 'board-green-180-100-200') && q.furn.some((r) => r.key === 'board-yellow-70-90-200'));
ok('three wires per span', q.wires.length === 6);
ok('left: only lit or reflecting parts', q.objects.every((o) => o.k === 'ell' || o.k === 'disc'), q.objects.map((o) => o.k + ':' + o.cls).join(' '));
const L = q.furn.find((r) => r.key === 'lamp'); ok('the lamp arm reaches its head', Math.abs(L.o[1] + 0.8 * L.y[1] - (-2.0)) < 1e-6);
ok('right-handed frames', q.furn.every((r) => { const c = [r.x[1] * r.y[2] - r.x[2] * r.y[1], r.x[2] * r.y[0] - r.x[0] * r.y[2], r.x[0] * r.y[1] - r.x[1] * r.y[0]]; return c[0] * r.z[0] + c[1] * r.z[1] + c[2] * r.z[2] > 0; }));
console.log(bad ? bad + ' FAILED' : 'all drive-furnish checks passed'); process.exit(bad ? 1 : 0);
