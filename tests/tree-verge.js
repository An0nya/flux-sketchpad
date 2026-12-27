// TREEVERGE (option treeVerge, 12-27): metres past the shoulder, on a plain pass and on every road type of the endless road, both sides.
'use strict';
const RF = require('./load.js').load(), T = RF.Touge; let bad = 0; const ok = (n, c, d) => { console.log((c ? '[ok] ' : '[FAIL] ') + n + (d === undefined ? '' : ' ' + JSON.stringify(d))); if (!c) bad++; };
const near = (a, b) => Math.abs(a - b) < 1e-9, plain = { lane: 3.6, dist: 0 };
ok('plain pass, right: lane edge 1.8 m, shoulder 1.2 m', near(T.pastShoulder(plain, 10, -8), 5), T.pastShoulder(plain, 10, -8));
ok('plain pass, left: past the other lane', near(T.pastShoulder(plain, 10, 11.6), 5), T.pastShoulder(plain, 10, 11.6));
ok('on the road is negative', T.pastShoulder(plain, 0, 0) < 0);
for (const sec of [{ right: -1.8, left: 5.4, shoulder: .4 }, { right: -5.4, left: 23, shoulder: 3 }]) {
  const seen = [], A = { lane: 3.6, dist: 1000, ground: { row: (S) => { seen.push(S); return { sec }; } } };
  ok('planned road, shoulder ' + sec.shoulder, near(T.pastShoulder(A, 25, sec.right - sec.shoulder - 4), 4) && near(T.pastShoulder(A, 25, sec.left + sec.shoulder + 4), 4) && seen.every((S) => S === 1025)); }
console.log(bad ? bad + ' FAILED' : 'all tree-verge checks passed'); process.exitCode = bad ? 1 : 0;
