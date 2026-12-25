// SHARP REFLECTORS (option sharpReflectors): node tests/drive-sharp.js. The two shader copies: the same size limit on both sides, so no disc is drawn twice or lost.
'use strict';
const fs = require('fs'), path = require('path'), src = fs.readFileSync(path.join(__dirname, '../js/drive-three-objects.js'), 'utf8');
let bad = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : '[FAIL] ') + n + (c || x === undefined ? '' : ' ' + x)); if (!c) bad++; };
const out = /PI\*shape\.x\*shape\.x<([\d.]+)\*footprint\*footprint\)discard/.exec(src), inn = /PI\*shape\.x\*shape\.x>=([\d.]+)\*t\*t\*simPx\*simPx\)discard/.exec(src);
ok('both copies carry a size limit', !!out && !!inn); ok('the limits are the same', out && inn && out[1] === inn[1], out && inn && out[1] + ' / ' + inn[1]);
ok('the picture keeps its own shader while the option is off', /frag=sharp\?sharpOut\(plain\):plain;/.test(src));
ok('maps are drawn from the untouched text', /mapText\(g\.base \|\| g\.frag\)/.test(src));
console.log(bad ? 'FAILED ' + bad : 'all sharp reflector checks passed'); process.exit(bad ? 1 : 0);
