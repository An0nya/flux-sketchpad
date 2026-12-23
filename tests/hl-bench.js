// The headlamp bench dropdowns' data: every listed file loads and registers its id; only public scenes are shipped; two fast solvers give a usable lamp;
// and an automatic bounce raise neither grows on a second solve nor shows up in undo.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), root = path.join(__dirname, '..');
const RF = require('./load.js').load(), I = JSON.parse(fs.readFileSync(path.join(root, 'solvers/hl-index.json'), 'utf8')); let bad = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d ? '  — ' + d : '')); if (!c) bad++; };
(async () => {
  const all = Object.values(I.benches).flatMap((b) => b.seats), miss = [];
  for (const e of all) { try { vm.runInThisContext(fs.readFileSync(path.join(root, 'solvers', e.file), 'utf8'), { filename: e.file }); if (!RF.Solvers.get(e.id)) miss.push(e.seat); } catch (x) { miss.push(e.seat + ': ' + x.message); } }
  ok('every bench solver loads under its own id', !miss.length && new Set(all.map((e) => e.id)).size === all.length, all.length + ' solvers ' + miss.join(', '));
  const ships = fs.readdirSync(path.join(root, 'solvers/hl/scenes')).sort(), listed = Object.values(I.benches).flatMap((b) => b.scenes.map((s) => path.basename(s.file))).sort();
  ok('only the listed public scenes ship', JSON.stringify(ships) === JSON.stringify(listed), ships.join(', '));
  for (const [key, seat] of [['refl', 'gemini4helium-app-hl-v14-r2'], ['proj', 'nemochonk-p520-proj11-max']]) {
    const b = I.benches[key], e = b.seats.find((x) => x.seat === seat), sc = RF.State.deserialize(fs.readFileSync(path.join(root, 'solvers', b.scenes[0].file), 'utf8')); sc.solve = { id: e.id };
    const st = RF.Controller.createStore(sc), base = sc.sim.bounces, h0 = RF.History.key(RF.History.intent(sc)), n = [];
    for (let k = 0; k < 2; k++) { const r = await RF.Solvers.runAsync(sc, e.id); if (k === 0) ok(seat + ' gives a usable lamp', !r.facts.errors.length && !r.facts.violations.envelope.length, r.facts.placed + ' placed'); if (r.facts.needsBounces > sc.sim.bounces) { st.notice = () => {}; sc.sim.autoBounces = { from: RF.Solvers.baseBounces(sc), to: r.facts.needsBounces }; sc.sim.bounces = r.facts.needsBounces; } n.push(sc.sim.bounces); }
    ok('bounces settle after one solve, and undo does not see the raise', n[0] === n[1] && RF.History.key(RF.History.intent(sc)) === h0, base + ' → ' + n.join(' → '));
  }
  process.exit(bad ? 1 : 0);
})();
