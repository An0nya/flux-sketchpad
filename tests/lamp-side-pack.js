// LSP (12-27): the street lamps' street sides go two to a slot (UB-uniform-budget). A light without one must read (0, 0): a new Vector4 starts with w = 1, which gave odd ones a false side and changed 1-2% of a street-lit picture.
'use strict';
const fs = require('fs'), path = require('path'), src = fs.readFileSync(path.join(__dirname, '..', 'js/drive-three.js'), 'utf8'); let bad = 0; const ok = (n, c) => { console.log((c ? '[ok] ' : '[FAIL] ') + n); if (!c) bad++; };
const line = src.split('\n').find((l) => l.startsWith('const street = ')).replace(/   \/\/.*$/, ''), list = Array.from({ length: 2 }, () => ({ x: 0, y: 0, z: 0, w: 1 }));
const street = new Function(line + '\nreturn street;')(), read = (i) => (i & 1 ? [list[i >> 1].z, list[i >> 1].w] : [list[i >> 1].x, list[i >> 1].y]);
[[1, 0], null, [0, -1], [.6, .8]].forEach((q, i) => street(list, i, q || [0, 0]));
ok('each lamp reads back its own side, none reads (0, 0)', JSON.stringify([0, 1, 2, 3].map(read)) === '[[1,0],[0,0],[0,-1],[0.6,0.8]]');
{ const sh = fs.readFileSync(path.join(__dirname, '..', 'js/drive-three-shaders.js'), 'utf8'); ok('a light with no side skips the pattern', sh.includes('dot(ls,ls)>0.0 ? lampRoadF(-d,ls) : 1.0')); }
ok('both lists write every light every frame', src.includes('street(u.lightStreet.value, i, q.street || q.lampStreet || [0, 0])') && src.includes('street(u.reflStreet.value, i, q.street || [0, 0])'));
console.log(bad ? bad + ' FAILED' : 'all lamp-side-pack checks passed'); process.exitCode = bad ? 1 : 0;
