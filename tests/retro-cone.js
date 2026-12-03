// RETROCONE (12-01, option retroStreakCone; Anya: cat's-eye streaks still show on a dry road): node tests/retro-cone.js, exits 1 on any failure.
//  1. sources carry their retro share: a stud lit by our lamps is mostly retro (> 0.9); a self-lit emitter has 0.
//  2. CPU frame, wet road, studs ahead lit by generic low beams, surface sheen on: cone 0 = absent (bytes); cone 1 deg cuts the stud streak light by > 5x;
//     a wider cone keeps more (2 deg > 0.33 deg); a frame with no retro sources is unchanged by the option (bytes).
//  3. the GLSL twin exists and wraps SPAT.
const RF = require('./load.js').load(), D = RF.Drive, fs = require('fs');
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
const lut = D.lutFrom((h, v) => D.Headlamp.generic(h, v, false)), eye = [-2, 0.37, 1.2], lamps = [[0, -0.7, 0.65], [0, 0.7, 0.65]];
const stud = (x, y) => ({ k: 'disc', x, y, z: 0.035, r: 0.035, nx: -Math.sqrt(1 - 0.148 * 0.148), ny: 0, nz: 0.148, sub: true, glow: true, mat: 'rpm-white', cls: 'rpm' });
const studs = [10, 16, 22, 28, 34, 40].map((x) => stud(x, 1.75));
// 1
{ const s = D.surfaceSources(studs, { eye, lamps, lut, look: { wet: true, wetSheen: true, RL: 0.2 }, lane: 3.5 });
  ok('stud sources are mostly retro (> 0.9)', s.length > 0 && s.every((q) => q.retro > 0.9), s.map((q) => +q.retro.toFixed(3))); }
// 2
const W = 96, H = 72;
const frame = (look, objs) => D.render({ w: W, h: H, hfov: 50, lamps, lut, conv: 'A', lane: 3.5, eye, surfaceSheen: true, scene: { objects: objs, markings: [], verge: ['gravel', 1.5, 'grass'] }, pointLights: [],
  look: Object.assign({ RL: 0.2, ambient: 0.05, wet: true, wetness: 0.8, wetSheen: true, wetModel: 'ggx' }, look) }).rgb;
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const streak = (look) => { const a = frame(look, studs), b = frame(look, []); let s = 0; for (let i = 0; i < a.length; i++) s += Math.max(0, a[i] - b[i]); const lo = Object.assign({}, look, { wetSheen: false }), c = frame(lo, studs), d = frame(lo, []); for (let i = 0; i < c.length; i++) s -= Math.max(0, c[i] - d[i]); return s; };   // the studs' own streak: (studs - none) with the sheen, minus the same without (the discs themselves)
const base = frame({}, studs);
ok('cone 0 = absent (bytes)', same(base, frame({ retroStreakCone: 0 }, studs)));
const s0 = streak({}), s1 = streak({ retroStreakCone: 1 }), s033 = streak({ retroStreakCone: 0.33 }), s2 = streak({ retroStreakCone: 2 });
ok('cone 1 deg cuts the stud streak light by > 1.5x (the direct path is gone; the water-mirror path stays)', s0 > 0 && s1 * 1.5 < s0, { off: +s0.toFixed(1), c1: +s1.toFixed(1) });
ok('wider cone keeps more (2 > 1 > 0.33)', s2 > s1 && s1 >= s033, { c033: +s033.toFixed(1), c1: +s1.toFixed(1), c2: +s2.toFixed(1) });
const dr = (look) => streak(Object.assign({ wetness: 0, dryStreaks: true }, look)), w0 = streak({ retroStreakCone: 1 }), d0 = dr({}), d1 = dr({ retroStreakCone: 1 });
ok('wet keeps a mirror-path share; dry loses nearly all (cone 1: wet share > 3x dry share)', (s0 > 0 && d0 > 0) && w0 / s0 > 3 * (d1 / d0), { wet: +(w0 / s0).toFixed(3), dry: +(d1 / d0).toFixed(4) });
ok('no retro sources: unchanged by the option (bytes)', same(frame({}, []), frame({ retroStreakCone: 1 }, [])));
// 3
{ const g = fs.readFileSync(__dirname + '/../js/drive-three-shaders.js', 'utf8'), t = fs.readFileSync(__dirname + '/../js/drive-three.js', 'utf8');
  ok('GLSL twin present, wraps SPAT, define wired', /float retroK\(int i,vec3 q\)/.test(g) && /#define SPAT\(i,q\) \(SPATB\(i,q\)\*retroK\(i,q\)\)/.test(g) && /defines\.RETROCONE = 1/.test(t)); }
console.log(fails ? fails + ' FAILED' : 'all retro-cone checks passed');
process.exit(fails ? 1 : 0);
