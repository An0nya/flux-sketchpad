// ROADCHAR (option roadWear, 12-26): the surface table of the endless road, how it changes along the road, and its shader switch.
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..');
function run(RF, ok) {
  const G = RF.RoadGround, P = RF.RoadPlan, read = (f) => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
  ok('every road class has a surface, every surface has 8 values in range', Object.keys(P.ROAD).every((k) => G.SURFACE[G.SURFACE_OF[k]]) && Object.values(G.SURFACE).every((q) => q.length === 8 && q.every(Number.isFinite) && q[0] >= .1 && q[0] <= 1 && q[1] >= 0 && q[2] > 0 && q[3] > 0 && q[4] >= 0 && q[4] <= 1 && q[5] > -1 && q[6] > -1));
  const plan = P.make(7, ''), g = G.make(plan, 3.5), kinds = Object.values(G.SURFACE).map(String); let jump = 0, mixed = 0, changes = 0;
  for (let S = 200; S < 24000; S += 1) { const a = g.surfaceAt(S - 1), b = g.surfaceAt(S); jump = Math.max(jump, Math.abs(a[3] - b[3])); if (!kinds.includes(String(b))) mixed++; if (S % 200 === 0 && G.surfaceKind(plan, S / 200) !== G.surfaceKind(plan, S / 200 - 1)) changes++; }
  ok('the surface eases over 12 m where the class changes and is one table row elsewhere (' + changes + ' changes)', changes > 2 && jump < .3 && mixed <= changes * 12);
  { const by = {}; for (let k = 0; k < 4000; k++) { const w = P.upkeep(plan, k * P.TILE, false).wear; (by[G.surfaceKind(plan, k)] = by[G.surfaceKind(plan, k)] || []).push(w); } const m = (q) => (by[q] || []).reduce((a, b) => a + b, 0) / (by[q] || []).length;
    ok('lines, reflectors and signs are new only on fresh paving, and oldest on the oldest asphalt', Math.max(...by.fresh) < .2 && m('fresh') < m('worn') && m('worn') < m('old') && [...by.worn, ...by.old, ...(by.chip || []), ...(by.concrete || [])].every((w) => w >= .06), Object.keys(by).map((q) => q + ' ' + by[q].length + 'x ' + m(q).toFixed(2)).join(', '));
    let step = 0; for (let S = 0; S < 20000; S += 5) step = Math.max(step, Math.abs(P.signAge(plan, S + 5) - P.signAge(plan, S))); ok('sign brightness never jumps', step < .02, step); }
  // the option's shader switch once shared its material key with the sign streaks' switch, and each frame one undid the other
  const keys = [...read('drive-three.js').matchAll(/if \(!!material\.userData\.(\w+) !== \w+\) \{ material\.defines/g)].map((m) => m[1]);
  ok('every shader switch keeps its state under its own name', keys.length > 8 && new Set(keys).size === keys.length && keys.includes('roadChar'));
}
module.exports = { run };
if (require.main === module) { let bad = 0; run(require('./load.js').load(), (n, c, x) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (x === undefined ? '' : '  - ' + x)); if (!c) bad++; }); console.log(bad ? bad + ' FAILED' : 'all road-wear checks passed'); process.exitCode = bad ? 1 : 0; }
