// VEILSTREAK (option wetVeilStreak, 11-30): node tests/veil-streak.js — exits 1 on any failure. GPU side: tests/regress/VSTR-veil-streak.js.
// One street lamp 8 m up, 40 m ahead (eyeCd 900), eye 1.2 m up, wet road 0.8, wet sheen, wet-road reflections in the veil on.
//  1. option off (false or absent): the glare source list is identical to before (one mirror point at the ideal image).
//  2. a smooth film (GGX, length 0.03, width 0.02): the streak glare's total illuminance matches the single mirror point's within 30 %
//     (as the film smooths, the integrated streak becomes the mirror image), and its direction is within 2 deg of the mirror image.
//  3. the shipped roughness: the brightest glare point sits above the mirror image (nearer the pole base), as the drawn streak does (NOTES STREAK-TOP). DATA: totals.
//  4. gain x2 doubles the streak glare.
//  5. blocked streaks: a wall across the lamp's light path to the road removes the streak glare; the direct lamp stays.
//  6. the glare total equals the streak as the CPU renderer draws it (integrated over the frame), within 5 %.
const RF = require('./load.js').load(), D = RF.Drive;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
const eye = [0, 0, 1.2], L = { x: 40, y: 0, z: 8, eyeCd: 900, rgb: [1, 0.8, 0.5] };
const base = { lights: [L], wetVeil: true, wetness: 0.8, wetSheen: true, wetModel: 'ggx' };
const run = (o, objs) => D.glareSources(objs || [], eye, objs || [], Object.assign({}, base, o));
const dep = (q) => -Math.asin(q[2]) / Math.PI * 180;   // degrees below the horizon
const below = (list) => list.filter((q) => q[2] < -0.02);   // the wet-road entries (the direct lamp is above the horizon)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const off0 = run({}), offF = run({ wetVeilStreak: false });
ok('off (absent or false): identical list, one mirror point', same(off0, offF) && below(off0).length === 1, below(off0).length);
const mirror = below(off0)[0], mirrorDep = dep(mirror);
const smooth = below(run({ wetVeilStreak: true, wetAlong: 0.03, wetAcross: 0.02 }));
const sumE = (l) => l.reduce((e, q) => e + q[3], 0), cen = (l) => { const e = sumE(l); return -Math.asin(l.reduce((z, q) => z + q[2] * q[3], 0) / e) / Math.PI * 180; };
ok('smooth film: total within 30 % of the mirror point', Math.abs(sumE(smooth) / mirror[3] - 1) < 0.3, { ratio: +(sumE(smooth) / mirror[3]).toFixed(3) });
ok('smooth film: centred within 2 deg of the mirror image', Math.abs(cen(smooth) - mirrorDep) < 2, { centre: +cen(smooth).toFixed(2), mirror: +mirrorDep.toFixed(2) });
const ship = below(run({ wetVeilStreak: true })), top = ship.reduce((a, q) => (q[3] > a[3] ? q : a));
ok('shipped roughness: brightest glare point above the mirror image (nearer the pole base)', dep(top) < mirrorDep - 3, { brightest: +dep(top).toFixed(2), mirror: +mirrorDep.toFixed(2) });
console.log('DATA ' + JSON.stringify({ mirrorE: mirror[3], smoothE: sumE(smooth), shippedE: sumE(ship), shippedPoints: ship.map((q) => [+dep(q).toFixed(2), +q[3].toExponential(2)]) }));
const g2 = below(run({ wetVeilStreak: true, wetGain: 2 }));
ok('gain x2 doubles the streak glare', Math.abs(sumE(g2) / sumE(ship) - 2) < 1e-9);
const wall = { k: 'box', x: 20, y: 0, z0: 2.5, z1: 4, hx: 0.5, hy: 3, yaw: 0, mat: 'wall' };   // at x 20 the lamp -> mirror point path is 3.4 m up (blocked), the eye -> lamp line 4.6 m (clear)
const blk = run({ wetVeilStreak: true, streakOcclusion: true }, [wall]);
ok('blocked streaks: wall removes the streak glare, the direct lamp stays', below(blk).length === 0 && blk.length === 1, blk.length);
// 6. the glare carries what is drawn: integrate the CPU frame's streak (sheen on minus off) radiance x pixel solid angle x cosine to the viewing axis and
//    compare with the streak glare's total, shipped and tuned settings: within 5 % (OBSERVED 11-30: 0.990, 0.979, 1.000).
for (const t of [{}, { wetAlong: 0.06 }, { wetAlong: 0.06, wetTail: 'beckmann' }]) {
  const L1 = { x: 40, y: 0, z: 8, cd: 900, eyeCd: 900, rgb: [1, 1, 1] }, Wd = 240, Hd = 480, hfov = 70;
  const fr = (sh) => D.render({ w: Wd, h: Hd, hfov, lamps: [], lut: D.lutFrom(() => 0), conv: 'A', lane: 3.5, eye, scene: { objects: [], markings: [], verge: ['gravel', 1.5, 'grass'] }, pointLights: [L1], look: Object.assign({ wet: true, wetness: 0.8, wetSheen: sh, wetModel: 'ggx', RL: 0.2, ambient: 0 }, t) }).rgb;
  const a = fr(false), b = fr(true), tH = Math.tan(hfov * Math.PI / 360), tV = tH * Hd / Wd; let E = 0;
  for (let j = 0; j < Hd; j++) for (let i = 0; i < Wd; i++) { const k = (j * Wd + i) * 3, Lr = 0.2126 * (b[k] - a[k]) + 0.7152 * (b[k + 1] - a[k + 1]) + 0.0722 * (b[k + 2] - a[k + 2]); if (!(Lr > 0)) continue;
    const x = (2 * (i + 0.5) / Wd - 1) * tH, y = (1 - 2 * (j + 0.5) / Hd) * tV, q = 1 + x * x + y * y; E += Lr * (2 * tH / Wd) * (2 * tV / Hd) / Math.pow(q, 2); }
  const g = sumE(below(D.glareSources([], eye, [], Object.assign({ lights: [L1], wetVeil: true, wetness: 0.8, wetSheen: true, wetModel: 'ggx', wetVeilStreak: true }, t))));
  ok('glare total = the drawn streak (CPU frame) within 5 %: ' + JSON.stringify(t), Math.abs(g / E - 1) < 0.05, { ratio: +(g / E).toFixed(3) });
}
console.log(fails ? 'veil-streak: ' + fails + ' FAILED' : 'all veil-streak checks passed');
process.exit(fails ? 1 : 0);
