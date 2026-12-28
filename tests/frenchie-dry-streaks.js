// frenchie / Anya 10-31 IRL note "even dry pavement can be reflective": registry + behaviour test for `dryStreaks`.
// Node: node tests/frenchie-dry-streaks.js — exits 1 on any failure.
const fs = require('fs'), path = require('path');
const { load, ROOT } = require('./load.js');
let fails = 0, n = 0;
const ok = (name, cond, detail) => { n++; console.log((cond ? '[PASS] ' : '[FAIL] ') + name + (detail === undefined ? '' : '  - ' + JSON.stringify(detail))); if (!cond) fails++; };
load();
const Opt = require(path.join(ROOT, 'js', 'options-registry.js'));
const drv = fs.readFileSync(path.join(ROOT, 'js', 'drive.js'), 'utf8');
const anim = fs.readFileSync(path.join(ROOT, 'js', 'drive-anim.js'), 'utf8');
const three = fs.readFileSync(path.join(ROOT, 'js', 'drive-three.js'), 'utf8');
const shaders = fs.readFileSync(path.join(ROOT, 'js', 'drive-three-shaders.js'), 'utf8');
const ui = fs.readFileSync(path.join(ROOT, 'js', 'spec-ui.js'), 'utf8');
const lay = fs.readFileSync(path.join(ROOT, 'js', 'drive-layout.js'), 'utf8');
const ckFile = path.join(ROOT, 'js', 'cache-keys.js');
const ck = fs.existsSync(ckFile) ? fs.readFileSync(ckFile, 'utf8') : '';
const e = Opt.OPTIONS.find((x) => x.id === 'dryStreaks');

// 1. registry
ok('registry: dryStreaks declared once, profile bool, default false, control, group surface', Opt.OPTIONS.filter((x) => x.id === 'dryStreaks').length === 1 && !!e && e.kind === 'profile' && e.type === 'bool' && e.default === false && e.control === '[data-dv="dryStreaks"]' && e.group === 'surface');
ok('registry: default false in DV_DEF', Opt.defaults().dryStreaks === false);
ok('registry: tests entry', JSON.stringify(e.tests) === '["node:frenchie-dry-streaks","node:dry-graze"]');

// 2. OFF = byte-identical: with dryStreaks off/absent the floor is 0, so wetEff === wetness exactly
// RETIRED 12-01 (DRYGRAZE: the floor became a separate grazing lobe; tests/dry-graze.js pins the new law): ok('[KEEP: text — wetEff is inline frame arithmetic over the exported wetnessOf/dryStreakFloorOf; the executed checks in section 4 pin the law and the CPU frame renders in frenchie-road-surfaces/wet-bounce cover the pixels] CPU: wetEff floor is 0 unless dryStreaks is on (OFF: wetEff === wetW)', drv.includes('wetEff = Math.max(wetW, look.dryStreaks === true ? dryStreakFloorOf(look) : 0)'));
// RETIRED 12-01 (DRYGRAZE: the floor became a separate grazing lobe; tests/dry-graze.js pins the new law): ok('[KEEP: text — wetEff is inline frame arithmetic over the exported wetnessOf/dryStreakFloorOf; the executed checks in section 4 pin the law and the CPU frame renders in frenchie-road-surfaces/wet-bounce cover the pixels] CPU: the three streak sites use wetEff, general wetW untouched elsewhere', (drv.match(/\* wetS\b/g) || []).length === 3 && drv.includes('wetS = wetEff * wetGainOf(look)') && drv.includes('sheen = wetEff > 0 && look.wetSheen'));
// RETIRED 12-01 (DRYGRAZE: the floor became a separate grazing lobe; tests/dry-graze.js pins the new law): ok('[KEEP: text — wetEff is inline frame arithmetic over the exported wetnessOf/dryStreakFloorOf; the executed checks in section 4 pin the law and the CPU frame renders in frenchie-road-surfaces/wet-bounce cover the pixels] CPU: wetVeil gate + mirror weight use the dry floor too', drv.includes('Math.max(+opts.wetness || 0, opts.dryStreaks ? dryStreakFloorOf(opts) : 0) > 0') && (drv.match(/Math\.max\(\+opts\.wetness \|\| 0, opts\.dryStreaks \? dryStreakFloorOf\(opts\) : 0\)/g) || []).length === 3);   // 3 since VEILSTREAK (11-30): the streak glare weight takes the same floor   // the veil takes the road's floor (dryStreakFloorOf: 0.25 stock, 0.10*s with road surfaces), not a fixed 0.25
// RETIRED 12-01 (DRYGRAZE: the floor became a separate grazing lobe; tests/dry-graze.js pins the new law): ok('[KEEP: text — GPU lane, no headless GL seam in this VM; host GPU queue measures the shader path] GPU: wetness uniform = max(true wetness, floor) and sheen gate follows wetEff', three.includes('const wetEff = Math.max(D.wetnessOf(look), look.dryStreaks === true ? D.dryStreakFloorOf(look) : 0); set(\'wetness\', wetEff * D.wetGainOf(look)); set(\'sheen\', wetEff > 0 && look.wetSheen ? 1 : 0);'));
// RETIRED 12-01 (DRYGRAZE: the floor became a separate grazing lobe; tests/dry-graze.js pins the new law): ok('[KEEP: text — GPU lane, no headless GL seam in this VM; host GPU queue measures the shader path] GPU: the wetness uniform feeds ONLY the two streak terms in the ground shader (grain keeps true wetness)', (shaders.match(/export const ground = `([\s\S]*?)`;/)[1].match(/\bwetness\b/g) || []).length === 3 && (shaders.match(/export const ground = `([\s\S]*?)`;/)[1].match(/\bWETK\b/g) || []).length === 4 && three.includes('D.wetnessOf(look) > 0 ? 0.5 : 1'));   // decl + the two WETK macro bodies (WETPATCH 11-30: the two streak terms read WETK, = wetness when off); WETK: 2 defines + 2 uses
ok('[KEEP: text — look literal / glareOpts are frame-internal (af06 measured); option-plumbing carries the same declared KEEP] GPU-path gates (drive-anim 875/1369) go through sheenOn, which includes the dry floor', (anim.match(/sheenOn\(/g) || []).length === 2 && anim.includes('const sheenOn = (o) => (D.wetnessOf(o) > 0 || o.dryStreaks === true) && !!o.wetSheen;'));
ok('[KEEP: text — look literal / glareOpts are frame-internal (af06 measured); option-plumbing carries the same declared KEEP] glareOpts carries dryStreaks (and the road surface its floor depends on) to the CPU veil', anim.includes('dryStreaks: o.dryStreaks === true, roadSurfaces: o.roadSurfaces === true, roadSurface: o.roadSurface, '));   // merge: frenchie's crest work added A/wetBouncePlane between wetSheen and dryStreaks, so match from dryStreaks onward
ok('[KEEP: text — look literal / glareOpts are frame-internal (af06 measured); option-plumbing carries the same declared KEEP] the touge pass veil carries dryStreaks + road surface too', require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'drive-touge.js'), 'utf8').includes('dryStreaks:opts.dryStreaks,drySoft:opts.drySoft,roadFilm:opts.roadFilm,roadSurfaces:opts.roadSurfaces,roadSurface:opts.roadSurface'));

// 3. wiring: look key, cache keys, layout
ok('[KEEP: text — look literal / glareOpts are frame-internal (af06 measured); option-plumbing carries the same declared KEEP] look projection carries dryStreaks', anim.includes("distanceLod: o.distanceLod || 'off', dryStreaks: o.dryStreaks === true,"));   // was matched only by glareOpts' text
const omDS = require(path.join(ROOT, 'js/cache-keys.js')).optionMap();
ok('both picture-cache recipes (stillFrame + ground) carry dryStreaks (asked of the cache-keys module)', omDS.stillFrame.includes('dryStreaks') && omDS.ground.includes('dryStreaks'), { still: omDS.stillFrame.includes('dryStreaks'), ground: omDS.ground.includes('dryStreaks') });
require(path.join(ROOT, 'js', 'drive-layout.js'));
const layRowsDS = globalThis.RF.DriveLayout.LAYOUT;
const wetRowDS = layRowsDS.find((r) => r[2] === 'Wet road');
ok('drive-layout Wet road row lists the control (asked of the layout module)', !!wetRowDS && wetRowDS[3].includes('[data-dv="dryStreaks"]'), wetRowDS && wetRowDS[3]);

// 4. behaviour, executed: the CPU wetEff maths with the real helpers
const D = globalThis.RF.Drive;
const wetEffOf = (look) => Math.max(D.wetnessOf(look), look.dryStreaks === true ? D.dryStreakFloorOf(look) : 0);
ok('executed: dry (wetness 0) + dryStreaks on -> wetEff 0.25; off -> 0 (byte-identical)', wetEffOf({ wetness: 0, dryStreaks: true }) === 0.25 && wetEffOf({ wetness: 0 }) === 0 && wetEffOf({ wetness: 0, dryStreaks: false }) === 0);
ok('executed: wet road never lowered by the floor (max, not override)', wetEffOf({ wetness: 0.8, dryStreaks: true }) === 0.8);

console.log(n + ' checks, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
