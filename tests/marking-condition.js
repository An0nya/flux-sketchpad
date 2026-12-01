// MARKCOND (options markingCondition / markingWet, 11-30): node tests/marking-condition.js — exits 1 on any failure. GPU side: tests/regress/MKC-marking-condition.js.
//  1. defaults (absent, or 'new' + 'off'): markingTuneOf is null, the material table and a CPU frame are byte-identical to absent.
//  2. worn / faded paint: white daylight reflectance 0.35 / 0.25 (contrast over dry asphalt kept x0.71 / x0.43, yellow likewise), R_L x0.5 for worn;
//     faded's paint R_L is x0.2 / MARK_FADE_MEAN so that the AREA mean (paint x coverage, sampled over a marking) is x0.2 within 3 %.
//  3. markCover: near (small footprint) it is both bare (< 0.05) and full (> 0.95) somewhere along a marking; far (footprint 1 m) it is the mean.
//  4. wet markings: standard keeps R_L x0.2 at full wetness and x0.6 at half (linear), wet-reflective x0.6 at full; a dry road is unchanged; off leaves it alone.
//  5. CPU frames under our low beam, dry: new > worn > faded in total light; wet road with standard wet markings is darker than 'off' (the paint's return only).
const RF = require('./load.js').load(), D = RF.Drive;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), near = (a, b, tol) => Math.abs(a / b - 1) < tol;
const base = { RL: 0.2, wet: false, ambient: 0 };
ok('defaults: markingTuneOf null (absent, new + off)', D.markingTuneOf({}) === null && D.markingTuneOf({ markingCondition: 'new', markingWet: 'off' }) === null && D.markingTuneOf({ markingCondition: 'worn' }) !== null);
ok('defaults: material table identical to absent', same(D.materials(base), D.materials(Object.assign({ markingCondition: 'new', markingWet: 'off' }, base))));
const mat = (o) => D.materials(Object.assign({}, base, o));
const nw = mat({}), wn = mat({ markingCondition: 'worn' }), fd = mat({ markingCondition: 'faded' });
ok('worn white: reflectance 0.35, R_L x0.5', near(wn['white-paint'].rho[0], 0.35, 1e-9) && near(wn['white-paint'].retro[0], 0.5 * nw['white-paint'].retro[0], 1e-9), [wn['white-paint'].rho[0], wn['white-paint'].retro[0]]);
ok('faded white: reflectance 0.25', near(fd['white-paint'].rho[0], 0.25, 1e-9), fd['white-paint'].rho[0]);
{ const a = 0.1, k = (m) => (m['yellow-paint'].rho[1] - a) / (nw['yellow-paint'].rho[1] - a);
  ok('yellow keeps the same contrast share (x0.71 worn, x0.43 faded)', near(k(wn), 0.25 / 0.35, 1e-9) && near(k(fd), 0.15 / 0.35, 1e-9)); }
// area mean of the faded paint's coverage along a 0.15 m wide marking, 400 m of road
{ let s = 0, n = 0; for (let i = 0; i < 20000; i++) for (let j = 0; j < 8; j++) { s += D.markCover(i * 0.0203 + 11, 1.7 + j * 0.019, 0.01); n++; }
  const mean = s / n, areaRL = fd['white-paint'].retro[0] * mean / nw['white-paint'].retro[0];
  ok('faded: area-mean R_L = x0.2 within 3 % (paint x coverage)', near(areaRL, 0.2, 0.03), { coverage: +mean.toFixed(4), areaRL: +areaRL.toFixed(4) }); }
{ const v = []; for (let i = 0; i < 2000; i++) v.push(D.markCover(i * 0.05, 1.75, 0.01));
  ok('markCover near: both bare (< 0.05) and full (> 0.95) along a marking', v.some((x) => x < 0.05) && v.some((x) => x > 0.95), { min: Math.min(...v).toFixed(3), max: Math.max(...v).toFixed(3) });
  ok('markCover far (footprint 1 m): the mean', [0, 3.3, 71.9].every((s) => Math.abs(D.markCover(s, 1.75, 1) - D.MARK_FADE_MEAN) < 1e-12)); }
const wetR = (mw, W) => D.materials({ RL: 0.2, wet: W > 0, wetness: W, ambient: 0, markingWet: mw })['white-paint'].retro[0];
const r0 = nw['white-paint'].retro[0];
ok('wet standard: x0.2 at full wetness, x0.6 at half', near(wetR('standard', 1), 0.2 * r0, 1e-9) && near(wetR('standard', 0.5), 0.6 * r0, 1e-9), [wetR('standard', 1), wetR('standard', 0.5)]);
ok('wet-reflective: x0.6 at full wetness', near(wetR('reflective', 1), 0.6 * r0, 1e-9));
ok('dry road: wet markings change nothing; off: wetness leaves R_L alone', wetR('standard', 0) === r0 && wetR('off', 1) === r0);
// 5. CPU frames
{ const DA = RF.DriveAnim, src = DA.source('road', 3.5, false, {}, { seed: 7 });
  const frame = (look) => D.render({ w: 96, h: 54, hfov: 50, lamps: [[0, 0.7, 0.65], [0, -0.7, 0.65]], lut: D.lutFrom(() => 20000), conv: 'A', lane: 3.5, eye: D.eyeFor(), scene: src, look: Object.assign({ RL: 0.2, ambient: 0 }, look) }).rgb;
  const sum = (r) => { let s = 0; for (const v of r) s += v; return s; };
  const f0 = frame({}), fN = frame({ markingCondition: 'new', markingWet: 'off' });
  ok('CPU frame: new + off = absent, byte for byte', f0.length === fN.length && f0.every((v, i) => v === fN[i]));
  const sN = sum(f0), sW = sum(frame({ markingCondition: 'worn' })), sF = sum(frame({ markingCondition: 'faded' }));
  ok('CPU dry frame: new > worn > faded', sN > sW && sW > sF, { new: +sN.toFixed(2), worn: +sW.toFixed(2), faded: +sF.toFixed(2) });
  const wet = { wet: true, wetness: 1, wetSheen: false };
  const wOff = sum(frame(wet)), wStd = sum(frame(Object.assign({ markingWet: 'standard' }, wet)));
  ok('CPU wet frame: standard wet markings darker than off', wStd < wOff, { off: +wOff.toFixed(2), standard: +wStd.toFixed(2) }); }
console.log(fails ? 'marking-condition: ' + fails + ' FAILED' : 'all marking-condition checks passed');
process.exit(fails ? 1 : 0);
