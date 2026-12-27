// SHARP REFLECTORS (option sharpReflectors): node tests/drive-sharp.js. The two shader copies: the same size limit on both sides, so no disc is drawn twice or lost.
'use strict';
const fs = require('fs'), path = require('path'), src = fs.readFileSync(path.join(__dirname, '../js/drive-three-objects.js'), 'utf8');
let bad = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : '[FAIL] ') + n + (c || x === undefined ? '' : ' ' + x)); if (!c) bad++; };
const out = /PI\*shape\.x\*shape\.x<([\d.]+)\*footprint\*footprint\)discard/.exec(src), inn = /PI\*shape\.x\*shape\.x>=([\d.]+)\*t\*t\*simPx\*simPx\)discard/.exec(src);
ok('both copies carry a size limit', !!out && !!inn); ok('the limits are the same', out && inn && out[1] === inn[1], out && inn && out[1] + ' / ' + inn[1]);
ok('the picture keeps its own shader while the option is off', /frag=sharp\?sharpOut\(plain\):plain;/.test(src));
ok('maps are drawn from the untouched text', /mapText\(g\.base \|\| g\.frag\)/.test(src));
// SHARP LINES (12-25): the endless road's paint is left out of the picture (mode 1) and drawn alone at canvas size (mode 2); at mode 0 the text computes what it always did
const road = fs.readFileSync(path.join(__dirname, '../js/drive-touge-three.js'), 'utf8'), three = fs.readFileSync(path.join(__dirname, '../js/drive-three.js'), 'utf8');
ok('lines: the picture drops the paint only in mode 1, the layer drops the rest only in mode 2', /if\(paintMode>1\.5\) \{ if\(white\+yellow<\.004\) discard;.*\} else if\(paintMode>\.5\) \{ white=0\.0; yellow=0\.0; \}/.test(road));
ok('lines: the layer holds paint minus asphalt, and no air', /if\(paintMode>1\.5\) \{ LW\[2\]=vec3\(-\(white\+yellow\)\*tone\); LI\[2\]=roadId; \}/.test(road) && /if\(paintMode>1\.5\)\{gl_FragColor=vec4\(c\*exp\(-sigma\*t\),1\)/.test(road));
ok('lines: paint leaves the picture only when the layer will be drawn', /const lines = !!\(p\.touge && objectDestination && p\.canvas && pass\.material\.userData\.rd\)/.test(three) && /if \(lines\) pass\.paintDraw/.test(three));
ok('lines: no texture added to the road shader', !/uniform float paintMode;[^`]*sampler2D/.test(road.slice(road.indexOf('uniform float paintMode'), road.indexOf('float planDash'))));
console.log(bad ? 'FAILED ' + bad : 'all sharp reflector checks passed'); process.exit(bad ? 1 : 0);
