// MODERN CARS (js/car-shapes.js, option carModels): the five bodies are sound, and every lamp sits on its body.
// Run: node tests/car-shapes.js
const RF = require('./load.js').load(), C = RF.CarShapes, M = RF.Drive.Models; let bad = 0;
const ok = (n, v, x = '') => { console.log((v ? '[PASS] ' : '[FAIL] ') + n + (x ? '  ' + x : '')); if (!v) bad++; };
const box = (s) => { const b = [9, -9, 9, -9, 9, -9]; for (let i = 0; i < s.pos.length; i++) { const q = i % 3; b[2 * q] = Math.min(b[2 * q], s.pos[i]); b[2 * q + 1] = Math.max(b[2 * q + 1], s.pos[i]); } return b; };
C.KINDS.forEach((K, k) => {
  const a = C.shape(k, true), b = C.shape(k, false), A = box(a), B = box(b);
  ok(K.name + ': numbers are finite, normals have length 1', a.pos.every(Number.isFinite) && a.nrm.every((_, i) => i % 3 || Math.abs(Math.hypot(a.nrm[i], a.nrm[i + 1], a.nrm[i + 2]) - 1) < 1e-3));
  ok(K.name + ': stands on the road, car sized', Math.abs(A[4]) < .02 && A[1] - A[0] > 3.9 && A[1] - A[0] < 5 && A[5] > 1.3 && A[5] < 2.1, A.map((v) => v.toFixed(2)).join(' '));
  ok(K.name + ': the far version has under half the triangles and the same size', b.triangles < a.triangles / 2 && A.every((v, i) => Math.abs(v - B[i]) < .04), a.triangles + ' / ' + b.triangles);
  const m = C.mounts()[k], want = Object.keys(M.MESH_MOUNTS[0]);
  ok(K.name + ': has every lamp place the current cars have', want.every((q) => m[q]), want.filter((q) => !m[q]).join(' '));
  ok(K.name + ': head lamps ahead, tail lamps behind, left and right mirrored', m['1:head:1'].p[0] > 1.8 && m['-1:tail:1'].p[0] < -1.8 && m['1:head:1'].p[1] === -m['1:head:-1'].p[1] && Math.abs(m['-1:tail:1'].p[0] - m['-1:tail:-1'].p[0]) < .01);
  ok(K.name + ': every place faces outwards', Object.entries(m).every(([q, v]) => v.n[0] * +q.split(':')[0] > 0 && Math.abs(Math.hypot(...v.n) - 1) < 1e-6));
});
const ids = Array.from({ length: 500 }, (_, i) => 'oncoming:' + i), seen = new Set(ids.map(C.kindOf));
ok('all five kinds and several paints turn up in traffic', seen.size === 5 && new Set(ids.map(C.paintOf)).size > 6);
const old = M.meshMount(ids[0], 1, 'head', 1); M.carSet('modern'); const now = M.meshMount(ids[0], 1, 'head', 1); M.carSet('classic');
ok('the lamp table follows the setting and goes back', now === C.mounts()[C.kindOf(ids[0])]['1:head:1'] && M.meshMount(ids[0], 1, 'head', 1) === old);
// other settings (fog light, night sky) patch these lines by their exact text, so the cars must spell them like the other meshes do
{ const fs = require('fs'), rd = (n) => fs.readFileSync(__dirname + '/../js/' + n, 'utf8'), cars = rd('drive-three-cars.js'), kit = rd('drive-three-kitmesh.js').split('\n');
  for (const k of ['if(sigma>0.0)', 'if(scatterSteps>0', 'if(haloOn>0']) ok('fog line spelled as in the other meshes: ' + k, cars.includes(kit.find((l) => l.includes(k)).trim())); }
process.exit(bad ? 1 : 0);
