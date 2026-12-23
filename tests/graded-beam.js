// The graded beam an open-scene link can carry (js/graded-beam.js): node tests/graded-beam.js
// A traced lamp's far field goes through the link's format (kernel-smoothed, ~5 % byte steps, 0.1° cells) and back: the peak, the road reach and the
// row values must survive; official rows win over the map's own reading; damaged input is refused; a changed lamp no longer matches.
const RF = require('./load.js').load(['graded-beam']);
let fails = 0; const ok = (name, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + name + (d ? '  — ' + d : '')); if (!c) fails++; };
const sc = RF.State.defaultScene(); sc.mode = 'D'; RF.Spec.applyPreset(sc.modeD, 'ece-r112-b'); RF.Spec.applyFixture(sc, 'box'); RF.SourcePresets.apply(sc.source, 'generic');
sc.modeD.aimBox = null; sc.modeD.aimTol = 0; sc.target.distance = 25000; sc.target.size = Math.round(RF.Spec.fitTargetSize(sc)); sc.modeA.paint = RF.Spec.seedPaint(sc);
const st = RF.Controller.createStore(sc); RF.Controller.regenerateA(st);
const fine = RF.Spec.gridOpts(sc, 0), wide = RF.Spec.wideOpts(sc, 0), P = RF.Engine.prepare(sc, RF.State.allSurfaces(sc)); P.ffStreams = [fine, wide];
const c = RF.Engine.runSync(P, 1000000, 0), G = RF.FarField.build(c, fine), W = RF.FarField.build(c, wide), ev = RF.Spec.evaluate(G, sc.modeD), k = Math.max(sc.modeD.kernel || 0.15, 0.15);
const enc = (g, step) => { const nh = Math.round((g.h1 - g.h0) / step), nv = Math.round((g.v1 - g.v0) / step), q = new Uint8Array(nh * nv); for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) { const x = RF.FarField.intensityAt(g, g.h0 + (i + 0.5) * step, g.v0 + (j + 0.5) * step, k).cd; q[j * nh + i] = x >= 1 ? Math.min(255, 1 + Math.round(50 * Math.log10(x))) : 0; } return { d: { h0: g.h0, v0: g.v0, step, nh, nv }, q }; };
const F = enc(G, 0.1), Q = enc(W, W.step), items = RF.Spec.itemsOf(sc.modeD).map((it) => ({ id: it.id, rows: ev.rows.filter((r) => r.id === it.id).map((r) => ({ verdict: r.verdict, value: r.value, bound: r.bound, isMin: !!r.isMin })) }));
const build = (over) => { const head = Buffer.from(JSON.stringify(Object.assign({ v: 1, rays: 1000000, shift: ev.shift, kernel: k, conv: G.conv, fine: F.d, wide: Q.d, items, grade: { score: 1.5, pass: 1, fail: 0, unsure: 0 } }, over)) + '\n'); return new Uint8Array(Buffer.concat([head, Buffer.from(RF.GradedBeam.pack(F.q, F.d.nh)), Buffer.from(RF.GradedBeam.pack(Q.q, Q.d.nh))])); };
const b = RF.GradedBeam.parse(build()), e2 = RF.GradedBeam.evaluate(b, sc.modeD), peak = (g) => RF.FarField.map(g, k).cd.reduce((m, x) => (x > m ? x : m), 0);
ok('peak survives the link', Math.abs(peak(b.G) / peak(G) - 1) < 0.06, Math.round(peak(G)) + ' → ' + Math.round(peak(b.G)) + ' cd');
ok('lumens survive the link', Math.abs(b.G.lmWindow / G.lmWindow - 1) < 0.03, G.lmWindow.toFixed(1) + ' → ' + b.G.lmWindow.toFixed(1));
const road = (g, w, e) => { const r = RF.Road.analyse({ G: g, W: w, ev: e }, sc.modeD, RF.Road.resolve(sc.modeD.road, sc.modeD.preset), {}).iihs; return [r.farRight, r.farLeft]; }, r1 = road(G, W, ev), r2 = road(b.G, b.W, e2);
ok('road reach within 8 %', r1.every((x, i) => Math.abs(r2[i] - x) <= Math.max(2, 0.08 * x)), r1.join(' / ') + ' → ' + r2.join(' / ') + ' m');
ok('rows are the official ones', e2.rows.length === ev.rows.length && e2.rows.every((r, i) => r.value === ev.rows[i].value && r.verdict === ev.rows[i].verdict) && e2.n.pass === ev.n.pass && e2.n.fail === ev.n.fail, JSON.stringify(e2.n));
const flip = items.map((it, i) => (i ? it : { id: it.id, rows: it.rows.map((r) => Object.assign({}, r, { verdict: r.verdict === 'fail' ? 'pass' : 'fail' })) }));
ok('an official verdict wins over the map’s own reading', RF.GradedBeam.evaluate(RF.GradedBeam.parse(build({ items: flip })), sc.modeD).rows[0].verdict === flip[0].rows[0].verdict);
const refuses = (f) => { try { f(); return false; } catch (e) { return true; } };
ok('damaged input is refused', refuses(() => RF.GradedBeam.parse(build().subarray(0, 90000))) && refuses(() => RF.GradedBeam.parse(build({ v: 2 }))) && refuses(() => RF.GradedBeam.parse(build({ fine: { h0: 0, v0: 0, step: 0.1, nh: 1e6, nv: 1e6 } }))) && refuses(() => RF.GradedBeam.parse(new Uint8Array(0))));
const ui = { store: { scene: sc, version: 1, notice(m) { this.said = m; } }, run: {} }; RF.GradedBeam.attach(ui, b);
ok('kept while the lamp is the same, also at another ray count', !!RF.GradedBeam.current(ui) && (sc.sim.rays *= 2, ui.store.version++, ui.run = {}, !!RF.GradedBeam.current(ui)) && !ui.store.said);
sc.source.power *= 1.1; ui.store.version++; ui.run = {};
ok('dropped, with a notice, once the lamp changes', RF.GradedBeam.current(ui) === null && ui.graded === null && /put away/.test(ui.store.said || ''));
if (fails) process.exitCode = 1;
