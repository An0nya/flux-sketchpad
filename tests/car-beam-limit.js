// CARBEAMLIMIT (option carBeamLimit, 12-26): the far pair merge keeps the light and never jumps; the shader edit is there, in the right order, and refuses text it does not know.
'use strict';
const RF = require('./load.js').load(), D = RF.Drive, { esm } = require('./esm.js'); let bad = 0; const ok = (n, c, d) => { console.log((c ? '[ok] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!c) bad++; };
const eye = [0, 0, 1.2], car = (x) => [{ x, y: .6, z: .7, nx: -1, ny: 0, w: 1, car: 'a', idx: 2 }, { x, y: -.6, z: .7, nx: -1, ny: 0, w: 1, car: 'a', idx: 2 }], W = (l) => l.reduce((s, q) => s + q.w, 0);
ok('near: two lamps, untouched', D.mergeFarPairs(car(20), eye).length === 2 && D.mergeFarPairs(car(20), eye)[0].y === .6);
{ const f = D.mergeFarPairs(car(60), eye); ok('far: one lamp in the middle with the light of both', f.length === 1 && f[0].w === 2 && f[0].y === 0 && f[0].car === 'a' && f[0].idx === 2); }
{ let worst = 0, was = null; for (let x = 60; x > 25; x -= .1) { const l = D.mergeFarPairs(car(x), eye), y = Math.max(...l.map((q) => q.y)); if (W(l) !== 2) worst = 9; if (was !== null) worst = Math.max(worst, Math.abs(y - was)); was = y; } ok('driving past: the lamps slide, no jump', worst < .01, worst); }
ok('one lamp, or two different beams, stay as they are', D.mergeFarPairs([car(60)[0]], eye).length === 1 && D.mergeFarPairs([car(60)[0], { ...car(60)[1], idx: 3 }], eye).length === 2);
(async () => {
  const X = esm('drive-three-shaders.js', {}, ['withLighting', 'ground', 'carBeamText']);
  for (const atlas of [false, true]) { const t = X.withLighting(X.ground, atlas), q = X.carBeamText(t); ok('atlas ' + atlas + ': the cut comes before the beam lookup', q !== t && q.indexOf('carPeak[i>>2]') < q.indexOf('float cbI=otherIntensity(local)') && !/\*otherIntensity\(local\)/.test(q)); }
  { const T = require('fs').readFileSync(require('path').join(__dirname, '../js/drive-three-shaders.js'), 'utf8'), { offProgram, OPTION_DEFINES } = require('./esm.js'); ok('with the option off the fog lookup is untouched', !/pq\b/.test(offProgram(T, OPTION_DEFINES)) && /HALO_QUICK/.test(T)); }
  ok('text without other cars is left alone', X.carBeamText(X.ground) === X.ground);
  let threw = false; try { X.carBeamText('trafficLamp[i].xyz'); } catch (e) { threw = true; /* wanted */ } ok('unknown text is refused', threw);
  console.log(bad ? bad + ' FAILED' : 'all car-beam-limit checks passed'); process.exit(bad ? 1 : 0);
})();
