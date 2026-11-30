// WETTUNE (options wetGain / wetAlong / wetAcross / wetTail, 11-30): node tests/wet-tune.js — exits 1 on any failure. GPU side: tests/regress/WTUNE-wet-tune.js.
//  1. defaults: wetTuneOf is null (the shipped constants), and wetGGX with the shipped values passed explicitly equals the shipped call bit for bit.
//  2. both distributions are normalised: the projected-area integral of D(h) (h.n) over the hemisphere is 1, for GGX and Beckmann, several roughnesses.
//  3. a smoother film (wetAlong 0.06) moves the streak's brightest point down from near the pole base toward the lamp mirror image
//     (lamp 8 m up, 40 m ahead: mirror image 12.95 deg below the horizon, pole base 1.72 deg; NOTES STREAK-TOP).
//  4. Beckmann's tail is shorter: relative to its own peak, it is dimmer than GGX at the pole base (same roughness).
//  5. the gain multiplies the CPU streak: a wet frame's road brightness above the dry part scales with wetGain.
const RF = require('./load.js').load(), D = RF.Drive;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
ok('defaults: wetTuneOf null', D.wetTuneOf({}) === null && D.wetTuneOf({ wetAlong: 0.25, wetAcross: 0.05, wetTail: 'ggx' }) === null && D.wetTuneOf({ wetAlong: 0.1 }) !== null);
{ let same = true; for (let i = 0; i < 200; i++) { const a = [Math.sin(i) * 30, Math.cos(i * 1.3) * 5, 2 + (i % 7), -3 - (i % 11), Math.sin(i * 0.7), 1.2]; if (D.wetGGX(...a) !== D.wetGGX(...a, 0.25, 0.05, false)) same = false; }
  ok('shipped values passed explicitly = the shipped call, bit for bit', same); }
// 2. normalisation: integrate D(h) * hn over the hemisphere of h. D is reached through wetGGX? No: rebuild D from the same formulas as the code.
const Dof = (beck, a, b, hx, hy, hz) => beck ? Math.exp(-((hx / a) ** 2 + (hy / b) ** 2) / (hz * hz)) / (Math.PI * a * b * hz ** 4) : 1 / (Math.PI * a * b * ((hx / a) ** 2 + (hy / b) ** 2 + hz * hz) ** 2);
for (const beck of [false, true]) for (const [a, b] of [[0.25, 0.05], [0.06, 0.05], [0.1, 0.02]]) {
  // integrate over the slope plane: h = (-sx, -sy, 1)/|.|, dw * hn = ds / (1 + s^2)^2 ... use slopes: integral D(h) hn dw = integral D * hn^4 dsx dsy
  let sum = 0; const N = 2000, L = 40 * Math.max(a, b);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const sx = -L + (i + 0.5) * 2 * L / N, sy = -L + (j + 0.5) * 2 * L / N, k = Math.hypot(sx, sy, 1), hz = 1 / k; sum += Dof(beck, a, b, sx / k, sy / k, hz) * hz ** 4 * (2 * L / N) ** 2; }
  ok((beck ? 'Beckmann' : 'GGX') + ' D normalised (a ' + a + ', b ' + b + ')', Math.abs(sum - 1) < (beck ? 0.01 : 0.05), sum.toFixed(4));   // GGX's power-law tail is cut off by the finite slope window
}
// the code's D is the one tested: check wetGGX against Dof * F * G / (4 NoV r^2) would duplicate it; instead check one point's ratio Beckmann/GGX matches Dof's ratio times the G ratio being near 1 at a mild angle
{ const args = [20, 0.3, 8, -10, 0.2, 1.2], ratio = D.wetGGX(...args, 0.25, 0.05, true) / D.wetGGX(...args, 0.25, 0.05, false);
  ok('Beckmann and GGX agree within a factor 3 near the peak (same roughness)', ratio > 1 / 3 && ratio < 3, ratio.toFixed(3)); }
// 3 + 4. the profile along the road, lamp straight ahead
const profile = (a, beck) => { const e = 1.2, Dl = 40, h = 8, rows = []; for (let x = 2; x <= Dl - 0.5; x += 0.1) rows.push({ dep: Math.atan2(e, x) * 180 / Math.PI, g: D.wetGGX(Dl - x, 0, h, -x, 0, e, a, 0.05, beck) }); const m = Math.max(...rows.map((r) => r.g)); return { peak: rows.find((r) => r.g === m).dep, base: rows[rows.length - 1].g / m }; };
const p25 = profile(0.25, false), p06 = profile(0.06, false), b25 = profile(0.25, true);
ok('wetAlong 0.06 moves the brightest point down toward the mirror image (12.95 deg)', p06.peak > p25.peak + 3, { shipped: p25.peak.toFixed(2), along006: p06.peak.toFixed(2) });
ok('Beckmann is dimmer at the pole base relative to its peak (shorter tail)', b25.base < p25.base, { ggx: p25.base.toExponential(2), beckmann: b25.base.toExponential(2) });
// 5. gain on the CPU render: the streak part (wet sheen on minus off) doubles with wetGain 2
{ const RFp = RF, DA = RFp.DriveAnim, src = DA.source('road', 3.5, false, {}, { seed: 7 });
  const frame = (look) => D.render({ w: 64, h: 36, hfov: 60, lamps: [[0, 0.7, 0.65], [0, -0.7, 0.65]], lut: D.lutFrom(() => 20000), conv: 'A', lane: 3.5, eye: D.eyeFor(), scene: src, look: Object.assign({ wet: true, wetness: 0.8, RL: 0.2, ambient: 0, wetModel: 'ggx' }, look) });
  const sum = (r) => { let s = 0; for (const v of r.rgb) s += v; return s; };
  const off = frame({ wetSheen: false }), g1 = frame({ wetSheen: true }), g2 = frame({ wetSheen: true, wetGain: 2 });
  const s0 = sum(off), s1 = sum(g1) - s0, s2 = sum(g2) - s0;
  ok('CPU frame has a luminance buffer to compare', s0 > 0 || s1 > 0, Object.keys(off).slice(0, 8));
  ok('wetGain 2 doubles the streak part of the CPU frame', s1 > 0 && Math.abs(s2 / s1 - 2) < 1e-6, { s1, s2 }); }
console.log(fails ? 'wet-tune: ' + fails + ' FAILED' : 'all wet-tune checks passed');
process.exit(fails ? 1 : 0);
