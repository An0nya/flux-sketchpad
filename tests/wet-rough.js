// WETROUGH (12-01, option wetRoughDry; Anya: drier roads reflect less and give a wider, taller streak): node tests/wet-rough.js — exits 1 on any failure.
//  1. wetTuneOf: absent / 1 = the old result (null at the shipped values); D 3 at wetness 1 = null; at wetness 0.3 both roughnesses x(1 + 2 x 0.7) = x2.4;
//     at wetness 0 (dryStreaks floor) x3; capped at 1.
//  2. CPU frame (GGX, one street lamp ahead): D 1 = absent (bytes); D 3 at full wetness = absent (bytes); D 3 at wetness 0.5 changes the frame and the streak
//     gets wider (more columns above 10 % of its peak) and its peak dimmer.
//  3. the wet glare ellipse follows it (glareOpts path): at wetness 0.5 the ellipse is taller with D 3 than without.
const RF = require('./load.js').load(), D = RF.Drive, T = RF.Touge;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
const near = (a, b) => Math.abs(a - b) < 1e-12;
// 1
ok('absent / 1 = shipped (null)', D.wetTuneOf({ wetness: 0.3 }) === null && D.wetTuneOf({ wetness: 0.3, wetRoughDry: 1 }) === null);
ok('D 3 at wetness 1 = null', D.wetTuneOf({ wetness: 1, wetRoughDry: 3 }) === null);
{ const t = D.wetTuneOf({ wetness: 0.3, wetRoughDry: 3, wetAlong: 0.06, wetAcross: 0.05 }); ok('D 3 at wetness 0.3: x2.4 both ways', t && near(t.a, 0.06 * 2.4) && near(t.b, 0.05 * 2.4), t); }
{ const t = D.wetTuneOf({ wetness: 0, dryStreaks: true, wetRoughDry: 3 }); ok('wetness 0 (dry floor): x3', t && near(t.a, 0.75) && near(t.b, 0.15), t); }
{ const t = D.wetTuneOf({ wetness: 0, wetRoughDry: 4, wetAlong: 0.25 }); ok('capped at 1', t && t.a === 1, t); }
// 2
const Lw = 3.5, eye = [0, 0, 1.2], L = { x: 40, y: 0, z: 8, cd: 900, rgb: [1, 1, 1] }, W = 96, H = 54;
const frame = (look) => D.render({ w: W, h: H, hfov: 50, lamps: [], lut: D.lutFrom(() => 0), conv: 'A', lane: Lw, eye, scene: { objects: [], markings: [], verge: ['gravel', 1.5, 'grass'] }, pointLights: [L],
  look: Object.assign({ RL: 0.2, ambient: 0.5, wetModel: 'ggx', wetSheen: true, wetAlong: 0.06, wetAcross: 0.05 }, look) }).rgb;
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
ok('CPU: D 1 = absent (bytes)', same(frame({ wet: true, wetness: 0.5 }), frame({ wet: true, wetness: 0.5, wetRoughDry: 1 })));
ok('CPU: D 3 at full wetness = absent (bytes)', same(frame({ wet: true, wetness: 1 }), frame({ wet: true, wetness: 1, wetRoughDry: 3 })));
{ const streak = (look) => { const on = frame(look), off = frame(Object.assign({}, look, { wetSheen: false })), d = new Float64Array(W * H); for (let i = 0; i < W * H; i++) d[i] = Math.max(0, on[3 * i] - off[3 * i] + on[3 * i + 1] - off[3 * i + 1] + on[3 * i + 2] - off[3 * i + 2]); return d; };
  const stat = (d) => { let pk = 0; for (const v of d) pk = Math.max(pk, v); let n = 0; for (const v of d) if (v > 0.1 * pk) n++; return { peak: pk, area: n }; };
  const a = stat(streak({ wet: true, wetness: 0.5 })), b = stat(streak({ wet: true, wetness: 0.5, wetRoughDry: 3 }));
  ok('CPU: D 3 at wetness 0.5 spreads the streak (larger, dimmer peak)', b.area > a.area && b.peak < a.peak, { off: a, on: b }); }
// 3
{ const flat = T.route(900, Lw, false), q = flat.surface(60, 1.75), Ls = [{ x: q.p[0], y: q.p[1], z: q.p[2] + 0.7, cd: 1000, rgb: [1, 1, 1] }];
  const ev = (x) => { const r = T.glareSources([], 900, flat, Object.assign({ lights: Ls, wetVeil: true, wetness: 0.5, wetSheen: true, wetModel: 'ggx', wetGlareEllipse: true, wetAlong: 0.06, wetAcross: 0.05 }, x)).find((r) => r[8] !== undefined); return r ? r[9] : NaN; };
  const e0 = ev({}), e3 = ev({ wetRoughDry: 3 });
  ok('glare ellipse: taller with D 3 at wetness 0.5', e3 > e0, { off: +(e0 * 180 / Math.PI).toFixed(3), on: +(e3 * 180 / Math.PI).toFixed(3) }); }
console.log(fails ? fails + ' FAILED' : 'all wet-rough checks passed');
process.exit(fails ? 1 : 0);
