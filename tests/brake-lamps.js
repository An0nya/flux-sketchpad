// Brake lamps and the high centre stop lamp (CHMSL) on the endless road (js/drive-anim.js brakeStep, chmslOf), and what the traffic shuffle draws from.
'use strict';
const RF = require('./load.js').load(), T = RF.Touge, D = RF.DriveAnim, _ = D._; let bad = 0; const ok = (n, c, d) => { console.log((c ? '[ok] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!c) bad++; };
const lane = 3.5, dt = 0.05, src = { lane, tiles: { mountain: true, flags: {}, density: 1.5 }, traffic: { seed: 7, density: 3, oncoming: true, preceding: true, logic: true, speed: 50, models: {} } };
let cam = { x: 300, v: 11 }, braking = 0, seen = 0, hard = 0, hardDark = 0, gas = 0, gasLit = 0, shortest = 1e9; const was = new Map();
for (let i = 0; i < 12000; i++) { const t = i * dt; T.usePlan({ seed: 7, settings: '{"settlement":"city"}', dist: cam.x, lane }); cam = D.cameraStep(src, cam, dt, t); D.trafficCars(src, cam.x, t + dt);
  for (const c of src.traffic.state.cars) { seen++; if (c.brake) braking++; if (c.a < -0.7) { hard++; if (!c.brake) hardDark++; } if (c.a > 0.2 && c.v > 1) { gas++; gasLit += c.brake && c.brakeT > 0.5 ? 1 : 0; }
    const w = was.get(c.id); if (!w || w.on !== !!c.brake) { if (w && w.on && w.whole) shortest = Math.min(shortest, t - w.t); was.set(c.id, { on: !!c.brake, t, whole: !!w }); } } }
ok('a car slowing harder than 0.7 m/s2 always shows its brake lamps', hard > 100 && hardDark === 0, hard + ' samples, dark ' + hardDark);
ok('no brake lamps while a car pulls away', gas > 100 && gasLit === 0, gas + ' samples');
ok('cars brake some of the time, not most of it', braking / seen > 0.01 && braking / seen < 0.4, (100 * braking / seen).toFixed(1) + '%');
ok('no press shorter than 0.4 s, so nothing flickers', shortest > 0.39 && shortest < 1e9, shortest.toFixed(2) + ' s');
const area = (o) => Math.PI * o.r * o.r, cd = (o) => o.emit[0] * area(o), tail = (y) => ({ k: 'disc', taillamp: true, x: -2, y, z: 0.7, r: 0.06, n: [-1, 0, 0], emit: [100, 2, 1] });
src.traffic.models.preceding = [tail(-0.6), tail(0.6)];
const lamps = (brake) => _.trafficObjects(src, [{ id: 'preceding:1', kind: 'preceding', rel: 30, off: 0, yaw: 0, v: 5, brake }], null, null).filter((o) => o.taillamp || o.chmsl);
const off = lamps(false), on = lamps(true), sum = (l, f) => l.filter(f).reduce((a, o) => a + cd(o), 0);
ok('braking adds one centre lamp and makes the outer two ten times brighter', off.length === 2 && on.length === 3 && on.filter((o) => o.chmsl).length === 1 && Math.abs(sum(on, (o) => !o.chmsl) / sum(off, () => true) - 10) < 1e-6, off.length + ' to ' + on.length + ' lamps');
T.usePlan(null); const flat = _.trafficObjects(src, [{ id: 'preceding:1', kind: 'preceding', rel: 30, off: 0, yaw: 0, v: 5, brake: true }], null, null);
ok('off the endless road nothing changes', flat.length === 2 && flat.every((o) => o.emit[0] === 100));
ok('every car model has a place for the centre lamp, facing back', RF.Drive.Models.MESH_MOUNTS.every((m) => m['-1:chmsl:0'] && m['-1:chmsl:0'].n[0] < -0.5 && m['-1:chmsl:0'].p[2] > 1));
console.log(bad ? bad + ' FAILED' : 'all brake-lamps checks passed'); process.exit(bad ? 1 : 0);
