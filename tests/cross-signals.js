// XSIG (option crossSignals, 11-30): node tests/cross-signals.js — exits 1 on any failure. GPU side: tests/regress/XSIG-cross-signals.js.
//  1. off (default): a junction tile's objects are the same as without the flag (no extra heads).
//  2. on, intersection: two extra signal heads (one per side road), each facing across our road (face normal at ~90 deg to ours),
//     the left one on its own pole; a T-junction gets one.
//  3. the cycle: ours red (phase 5) -> cross green; phase 22 -> cross amber; ours green (phase 30) -> cross red. One lit lamp per head.
const RF = require('./load.js').load(), DA = RF.DriveAnim;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
const colour = (e) => (!e ? null : e[1] > e[0] ? 'green' : e[1] > 0.2 * e[0] ? 'amber' : 'red');
const world = (kind, flags, phase) => {
  let k = 0, tile = null; for (; k < 400; k++) { tile = DA.roadTile(7, k); if (tile.kind === kind) break; }
  const src = DA.source('road', 3.5, false, Object.assign({ signs: true, posts: true, people: false, animals: false }, flags), { seed: 7, tiles: true });
  const p = { w: 96, h: 54, hfov: 60, lamps: [], lut: RF.Drive.lutFrom(() => 30000), conv: 'A', lane: 3.5, look: { RL: 0.2 }, A: null, src };
  const t = ((phase - tile.phase) % 50 + 50) % 50;
  return { objs: DA.tileWorld(p, tile.s0 + 40, t).objects.filter((o) => o.tile === tile.k), tile };
};
const discs = (objs) => objs.filter((o) => o.k === 'disc' && o.mat === 'pole' && o.emit !== undefined);
for (const kind of ['intersection', 't-junction']) {
  const off = world(kind, {}, 5), off2 = world(kind, { crossSignals: false }, 5), on = world(kind, { crossSignals: true }, 5);
  ok(kind + ': off adds nothing (same object count and signal discs as the flag absent)', off.objs.length === off2.objs.length && discs(off.objs).length === discs(off2.objs).length, [off.objs.length, off2.objs.length]);
  const cross = on.objs.filter((o) => o.crossSignal), heads = cross.filter((o) => o.k === 'box' && o.hx === 0.17), xd = cross.filter((o) => o.k === 'disc');
  const want = kind === 'intersection' ? 2 : 1;
  ok(kind + ': ' + want + ' cross head(s), 3 lamps each', heads.length === want && xd.length === 3 * want, { heads: heads.length, discs: xd.length });
  const ours = discs(on.objs).filter((o) => !o.crossSignal);
  const perp = xd.every((d) => ours.every((o) => Math.abs(d.nx * o.nx + d.ny * o.ny) < 1e-6));
  ok(kind + ': cross heads face across our road (normals at 90 deg to ours)', perp && ours.length > 0);
  for (const [ph, oursC, crossC] of [[5, 'red', 'green'], [22, 'red', 'amber'], [30, 'green', 'red']]) {
    const w = world(kind, { crossSignals: true }, ph), lit = (arr) => arr.filter((o) => o.emit).map((o) => colour(o.emit));
    const oc = lit(discs(w.objs).filter((o) => !o.crossSignal)), xc = lit(w.objs.filter((o) => o.crossSignal && o.k === 'disc'));
    ok(kind + ' phase ' + ph + ': ours ' + oursC + ', cross ' + crossC + ' (one lit lamp per head)', oc.every((c) => c === oursC) && xc.length === want && xc.every((c) => c === crossC), { ours: oc, cross: xc });
  }
}
console.log(fails ? 'cross-signals: ' + fails + ' FAILED' : 'all cross-signals checks passed');
process.exit(fails ? 1 : 0);
