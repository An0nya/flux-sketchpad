// WX (option weather, 11-29): the weather table in drive.js. Node, no browser: node tests/weather.js — exits 1 on any failure.
//  1. legacy (absent, 'legacy', unknown) changes nothing: sigmaOf reads look.visibility, phaseOf is the old SCAT mix.
//  2. each type: sigma = 3.912 / vis, overriding look.visibility; the phase integrates to 1 over the sphere; its value at 180 deg is 1 / S
//     (the lidar ratio the back lobe was solved for); the forward lobe is the type's g.
//  3. the lamp cone's auto rule follows the weather: auto + street lamps + a weather type, no visibility = on.
//  The GPU side (the frames, the caches, the UI) is tests/regress/WX-weather.js.
const RF = require('./load.js').load(), D = RF.Drive;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!c) fails++; };
const hg = (g, c) => (1 - g * g) / (4 * Math.PI * Math.pow(1 + g * g - 2 * g * c, 1.5));
const ph = (P, c) => P.wFwd * hg(P.gFwd, c) + (1 - P.wFwd) * hg(P.gBack, c);

// 1. legacy
for (const w of [undefined, 'legacy', 'snow-later']) {
  const look = { visibility: 200, weather: w };
  ok('legacy (' + w + '): sigma from visibility', Math.abs(D.sigmaOf(look) - 3.912 / 200) < 1e-12, D.sigmaOf(look));
  ok('legacy (' + w + '): phase is SCAT', D.phaseOf(look) === D.SCAT);
}
ok('legacy clear air: sigma 0', D.sigmaOf({ visibility: null, weather: 'legacy' }) === 0);

// 2. each type
const types = Object.keys(D.WEATHER);
ok('six types (haze, light mist, mist, fog, dense fog, rain)', types.join() === 'haze,light-mist,mist,fog,dense-fog,rain', types.join());
for (const k of types) {
  const W = D.WEATHER[k], look = { visibility: 60, weather: k }, P = D.phaseOf(look);
  ok(k + ': sigma = 3.912 / ' + W.vis + ' (overrides visibility 60)', Math.abs(D.sigmaOf(look) - 3.912 / W.vis) < 1e-12);
  let integ = 0; const n = 20000; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n * Math.PI; integ += ph(P, Math.cos(t)) * 2 * Math.PI * Math.sin(t) * Math.PI / n; }
  ok(k + ': phase integrates to 1', Math.abs(integ - 1) < 2e-3, integ.toFixed(5));
  ok(k + ': phase at 180 deg = 1 / S (S = ' + W.S + ' sr)', Math.abs(ph(P, -1) - 1 / W.S) < 1e-9, ph(P, -1).toFixed(5) + ' vs ' + (1 / W.S).toFixed(5));
  ok(k + ': forward lobe g = ' + W.g + ', back lobe weight under 0.15', P.gFwd === W.g && 1 - P.wFwd > 0 && 1 - P.wFwd < 0.15, (1 - P.wFwd).toFixed(4));
  console.log('DATA ' + k + ': phase 0/5/20/90/180 deg = ' + [0, 5, 20, 90, 180].map((d) => ph(P, Math.cos(d * Math.PI / 180)).toFixed(4)).join(' / '));
}
console.log('DATA legacy SCAT: phase 0/5/20/90/180 deg = ' + [0, 5, 20, 90, 180].map((d) => ph(D.SCAT, Math.cos(d * Math.PI / 180)).toFixed(4)).join(' / '));

// 3. lamp cone auto rule
ok('lamp cone auto: weather fog + sodium lamps, no visibility = on', D.lampConeOn({ lampCone: 'auto', streetLamps: 'sodium', visibility: null, weather: 'fog' }) === true);
ok('lamp cone auto: legacy, no visibility = off', D.lampConeOn({ lampCone: 'auto', streetLamps: 'sodium', visibility: null, weather: 'legacy' }) === false);
ok('visOf: weather wins, legacy reads visibility', D.visOf({ visibility: 200, weather: 'mist' }) === 1000 && D.visOf({ visibility: 200 }) === 200);

console.log(fails ? 'weather: ' + fails + ' FAILED' : 'all weather checks passed');
process.exit(fails ? 1 : 0);
