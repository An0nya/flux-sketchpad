// DRIVE PRESETS (js/drive-presets.js): node tests/drive-presets.js — exits 1 on any failure.
const { load } = require('./load.js'); const RF = load(), P = RF.DrivePresets, Opt = RF.Options;
let fails = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d === undefined ? '' : '  - ' + JSON.stringify(d))); if (!c) fails++; };
const def = () => Opt.defaults(), apply = (o, p) => Object.assign({}, o, p), ids = new Set(Opt.OPTIONS.map((o) => o.id));

ok('1. the shipped defaults read as Classic, group by group', P.levelOf(def()) === 'classic', P.GROUPS.map((g) => g.id + ' ' + P.stepOf(def(), g.id)));
ok('1. an empty profile reads as Classic', P.levelOf({}) === 'classic');

const bad = [], owner = {}, shared = [];
for (const g of P.GROUPS) for (const [id] of g.steps) for (const [k, v] of Object.entries(P.stepPatch(def(), g.id, id))) {
  const e = Opt.OPTIONS.find((o) => o.id === k); if (!e) { bad.push(g.id + '/' + id + ': no option ' + k); continue; }
  if (Array.isArray(e.values) && !e.values.some((x) => String(x) === String(v))) bad.push(g.id + '/' + id + ': ' + k + ' = ' + v);
  if (owner[k] && owner[k] !== g.id && !shared.includes(k)) shared.push(k); owner[k] = owner[k] || g.id;
}
ok('2. every option a step writes exists and takes that value', !bad.length, bad);
ok('2. no option belongs to two groups', !shared.length, shared);

const wrong = [], leak = [];
for (const base of [def(), apply(def(), P.levelPatch(def(), 'full'))]) for (const g of P.GROUPS) for (const [id] of g.steps) {
  const before = apply(base, { mountainPass: true }), o = apply(before, P.stepPatch(before, g.id, id));
  if (P.stepOf(o, g.id) !== id) wrong.push(g.id + '/' + id + ' reads ' + P.stepOf(o, g.id));
  for (const h of P.GROUPS) if (h.id !== g.id && P.stepOf(o, h.id) !== P.stepOf(before, h.id)) leak.push(g.id + '/' + id + ' moved ' + h.id);
}
ok('3. picking a step reads back as that step, from Classic and from Full', !wrong.length, wrong);
ok('3. picking a step never moves another group', !leak.length, leak);

for (const from of P.LEVELS) for (const to of P.LEVELS) {
  const a = apply(def(), Object.assign({ mountainPass: true }, P.levelPatch(def(), from[0]))), b = apply(a, P.levelPatch(a, to[0]));
  ok('4. ' + from[0] + ' to ' + to[0] + ' reads as ' + to[0], P.levelOf(b) === to[0], P.levelOf(b));
}
{ const o = apply(def(), P.levelPatch(def(), 'balanced'));
  ok('5. one hand-made change turns its group and the look to Custom', P.stepOf(apply(o, { treeDist: 45 }), 'trees') === 'custom' && P.levelOf(apply(o, { treeDist: 45 })) === 'custom');
  ok('5. terrain counts only on the pass, where it shows', P.levelOf(apply(o, { terrainDetail: false })) === 'balanced' && P.levelOf(apply(o, { terrainDetail: false, mountainPass: true })) === 'custom'); }
ok('6. a beam step in clear air starts the light haze; chosen weather stays', P.stepPatch(def(), 'fog', 'low').visibility === 3000 && !('visibility' in P.stepPatch(apply(def(), { visibility: 200 }), 'fog', 'low')) && !('visibility' in P.stepPatch(apply(def(), { weather: 'fog' }), 'fog', 'low')));
ok('6. a chosen glare strength stays', !('glare' in P.stepPatch(apply(def(), { glare: 'rain' }), 'glare', 'perceptual')));
{ const touched = new Set(P.LEVELS.flatMap((l) => Object.keys(P.levelPatch(def(), l[0])))), keep = ['scene', 'mountainPass', 'wetness', 'wet', 'weather', 'trafficDensity', 'trafficBeams', 'speed', 'seed', 'streetLamps', 'gpuRenderer', 'minFps'];
  ok('7. a look never touches the scene, weather, traffic or speed', keep.every((k) => !touched.has(k)), keep.filter((k) => touched.has(k))); }
{ const s = P.starterPatch(def()), o = apply(def(), s); ok('8. the first-visit look: endless road with traffic, eye glare off, no HDR, a picture that adapts', s.freeRoad && s.mountainPass && s.oncoming && s.glare === 'off' && s.dynamicResolution === true && !('hdrOut' in s) && ['trees', 'roadside', 'terrain', 'wet', 'shadows', 'fog', 'glare'].every((g) => P.stepOf(o, g) === P.STARTER[g])); }
console.log(fails ? fails + ' FAILED' : 'all drive-presets checks passed'); process.exitCode = fails ? 1 : 0;
