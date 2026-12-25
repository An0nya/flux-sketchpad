// Junctions on the endless road (js/drive-junction.js): simulated drives through real plans, our own car included.
// node tests/drive-junction.js
'use strict';
const RF = require('./load.js').load(), T = RF.Touge, D = RF.DriveAnim, J = RF.Junction, lane = 3.5, dt = .05; let bad = 0;
const ok = (n, c, d) => { if (!c) bad++; console.log((c ? '[ok] ' : '[FAIL] ') + n + (d === undefined ? '' : '  - ' + d)); };
const box = (c, h = 2.2, w = .9) => { const a = c.yaw + (c.kind === 'oncoming' ? Math.PI : 0), x = Math.cos(a), y = Math.sin(a); return { x: c.rel, y: c.off, u: [x, y], v: [-y, x], h, w }; };
const apart = (a, b) => { for (const n of [a.u, a.v, b.u, b.v]) { const d = Math.abs((a.x - b.x) * n[0] + (a.y - b.y) * n[1]), r = (q) => q.h * Math.abs(q.u[0] * n[0] + q.u[1] * n[1]) + q.w * Math.abs(q.v[0] * n[0] + q.v[1] * n[1]); if (d > r(a) + r(b)) return true; } return false; };
{ const p = apart(box({ kind: 'preceding', yaw: 0, rel: 0, off: 0 }), box({ kind: 'preceding', yaw: Math.PI / 2, rel: 1, off: 1 })), q = apart(box({ kind: 'preceding', yaw: 0, rel: 0, off: 0 }), box({ kind: 'preceding', yaw: 0, rel: 0, off: 3.5 })); ok('control: the contact check sees a contact, and passes two cars in neighbouring lanes', !p && q); }
function drive(seed, settings, secs) {
  T.usePlan(null); const src = { lane, tiles: { mountain: true, flags: {}, density: 1.5 }, traffic: { seed, density: 3, oncoming: true, preceding: true, logic: true, speed: 50, models: {} } };
  let cam = { x: 300, v: 11 }, still = 0; const seen = new Map(), r = { hits: new Set(), side: new Set(), left: new Set(), joined: new Set(), stop: 0, sideRed: 0, mainRed: 0, sideGo: 0, blinked: new Set(), log: [] }, was = new Map(), xs = new Map();
  for (let i = 0; i < secs / dt; i++) { const t = i * dt; T.usePlan({ seed, settings, dist: cam.x, lane }); cam = D.cameraStep(src, cam, dt, t); const cars = D.trafficCars(src, cam.x, t + dt), st = src.traffic.state;
    still = cam.v < .3 ? still + dt : 0; r.stop = Math.max(r.stop, still);
    for (const c of cars) { if (c.ind) r.blinked.add(c.id); if (!seen.has(c.id)) seen.set(c.id, !!c.side); if (c.side) { r.side.add(c.id); if (!c.id.startsWith('cross') && !seen.get(c.id)) r.left.add(c.id); } else if (c.id.startsWith('cross')) r.joined.add(c.id); }
    const near = cars.filter((c) => c.rel < 200).concat({ rel: -.6, off: 0, yaw: 0, kind: 'preceding', id: 'own' });
    for (let a = 0; a < near.length; a++) for (let b = a + 1; b < near.length; b++) if ((near[a].side || near[b].side) && Math.hypot(near[a].rel - near[b].rel, near[a].off - near[b].off) < 5 && !apart(box(near[a]), box(near[b]))) r.hits.add(near[a].id + '|' + near[b].id);
    for (const m of st.cross || []) { const o = was.get(m.id); was.set(m.id, m.s); if (!m.path.stop || o === undefined || o > m.path.stop + 1 || m.s <= m.path.stop + 1) continue; r.sideGo++; const j = J.at(T.plan, m.k); if (j && j.signal && J.signal(j, t).side === 'red' && J.signal(j, t - 4).side === 'red') r.sideRed++; }
    for (const c of [...st.cars, { id: 'own', dir: 1, x: cam.x }]) { const h = xs.get(c.id), o = h && h.x; xs.set(c.id, { x: c.x, n: h && Math.abs(h.x - c.x) < 5 ? h.n + 1 : 0 }); if (!h || xs.get(c.id).n < 60) continue;   // three seconds of driving first: a car that just appeared has not passed a light
      const j = J.at(T.plan, Math.floor(c.x / 200)); if (!j || !j.signal || (o - j.s) * (c.x - j.s) > 0) continue; if (J.signal(j, t).main === 'red' && J.signal(j, t - 4).main === 'red' && !(c.jr && c.jr.path)) r.mainRed++; }
    if (i % 200 === 0) r.log.push(cars.map((c) => c.id + c.rel.toFixed(2) + c.off.toFixed(2)).join()); }
  return Object.assign(r, { km: (cam.x - 300) / 1000 }); }
const runs = [[7, '{"settlement":"city"}'], [3, '{"settlement":"suburb"}'], [5, '{}']].map(([s, q]) => drive(s, q, 600)), sum = (f) => runs.reduce((a, r) => a + f(r), 0), km = sum((r) => r.km).toFixed(1) + ' km';
ok('nobody touches a turning or crossing car, us included', sum((r) => r.hits.size) === 0, sum((r) => r.hits.size) + ' in ' + km + ', ' + sum((r) => r.side.size) + ' cars on side roads');
ok('cars come out of side roads, join, and turn off', sum((r) => r.side.size) > 60 && sum((r) => r.joined.size) > 15 && sum((r) => r.left.size) > 8, JSON.stringify([sum((r) => r.side.size), sum((r) => r.joined.size), sum((r) => r.left.size)]));
ok('nothing jams: our car never stands longer than 70 s, and still gets somewhere', Math.max(...runs.map((r) => r.stop)) < 70 && runs.every((r) => r.km > 3), 'longest ' + Math.max(...runs.map((r) => r.stop)).toFixed(0) + ' s');
ok('nobody sets off on a red', sum((r) => r.sideRed) === 0 && sum((r) => r.mainRed) === 0 && sum((r) => r.sideGo) > 40, JSON.stringify([sum((r) => r.sideRed), sum((r) => r.mainRed)]) + ' of ' + sum((r) => r.sideGo) + ' side cars');
ok('every car that turned off had its turn signal on', runs.every((r) => [...r.left].every((id) => r.blinked.has(id))));
{ const a = drive(7, '{"settlement":"city"}', 120), b = drive(7, '{"settlement":"city"}', 120); ok('same seed, same junction traffic', a.log.join('|') === b.log.join('|') && a.log.length > 5); }
{ let both = 0, clash = 0; T.usePlan(null); T.usePlan({ seed: 7, settings: '{"settlement":"city"}', dist: 300, lane }); for (let k = 2; k < 60; k++) { const j = J.at(T.plan, k); if (!j || !j.signal) continue; for (let t = 0; t < 120; t += .5) { const s = J.signal(j, t); both++; if (s.main !== 'red' && s.side !== 'red') clash++; } } ok('the two roads never have a go at the same time', both > 0 && !clash, clash + ' of ' + both); }
console.log(bad ? bad + ' FAILED' : 'all ok'); process.exit(bad ? 1 : 0);
