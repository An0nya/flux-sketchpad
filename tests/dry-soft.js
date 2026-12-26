// DRYSOFT (option drySoft, 12-26): softer dry streaks. Node tests/dry-soft.js
const { load } = require('./load.js'); const D = load().Drive; let bad = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d === undefined ? '' : '  — ' + d)); if (!c) bad++; };
ok('1 or unset = as before', [undefined, 1, 0, 'x'].every((v) => D.drySoftOf({ drySoft: v }) === 1) && D.dryFloor(.5, 1) === .1 && D.dryFloor(.2, 1) === .1);
ok('the floor follows the surface', D.dryFloor(.6, 2) > D.dryFloor(.3, 2) && D.dryFloor(.3, 2) > D.dryFloor(.2, 1), [.2, .3, .5, .6].map((a) => D.dryFloor(a, 2).toFixed(2)).join(' '));
ok('softer = higher floor, never under the old one', [1.5, 2, 3].every((s, i, L) => D.dryFloor(.5, s) >= .1 && (!i || D.dryFloor(.5, s) > D.dryFloor(.5, L[i - 1]))));
process.exit(bad ? 1 : 0);
