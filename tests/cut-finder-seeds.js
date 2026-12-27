// The cut-off finder's aim must not hop with the ray stream (12-27, the headlamp bench v1.5 re-aim): the spec fixture 'box'
// solved by 'auto' (ECE R112 B, cut-off aim on 0.57 D) traced with a guided 2 M spec trace at 6 seeds. Under the 12-12 finder the
// inflection landed anywhere from 0.02 D to 0.58 U (0.6 deg); the 'hump' finder keeps it within 0.2 deg. node tests/cut-finder-seeds.js
const RF = require('./load.js').load(['solvers-builtin', 'spec']);
(async () => {
  const sc = RF.State.defaultScene(); sc.mode = 'D';
  RF.Spec.applyPreset(sc.modeD, 'ece-r112-b'); RF.Spec.applyFixture(sc, 'box');
  for (const g of ['A', 'B', 'C']) sc.groups[g].enabled = g === 'A';
  RF.SourcePresets.apply(sc.source, 'generic');
  sc.target.distance = 25000; sc.target.size = Math.round(RF.Spec.fitTargetSize(sc)); sc.modeA.paint = RF.Spec.seedPaint(sc);
  sc.solve = { id: 'auto' }; sc.solverSettings = { auto: {} };
  const r = await RF.Solvers.runAsync(sc), input = RF.Solvers.inputOf(sc);
  const problem = Object.assign(RF.U.deepCopy({ source: sc.source, envelope: sc.envelope, sim: sc.sim, modeD: sc.modeD, mode: 'D' }), { target: input.target, modeA: { paint: input.paint.cells } });
  const vs = [];
  for (const seed of [1, 2, 3, 4, 5, 6]) { const a = RF.Solvers.trace(problem, r.output.surfaces, { rays: 2e6, spec: true, seed }); const m = /inflection at ([0-9.]+)° ([UD])/.exec(a.spec.aim || ''); if (m) vs.push(+m[1] * (m[2] === 'U' ? 1 : -1)); }
  const spread = Math.max(...vs) - Math.min(...vs), ok = vs.length === 6 && spread <= 0.2;
  console.log((ok ? '[PASS] ' : '[FAIL] ') + 'cut-off aim across 6 seeds: ' + vs.map((v) => v.toFixed(2)).join(', ') + ' (spread ' + spread.toFixed(2) + '°, limit 0.2)');
  if (!ok) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
