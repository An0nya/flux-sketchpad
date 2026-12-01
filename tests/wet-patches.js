// WETPATCH (option wetPatches, 11-30): node tests/wet-patches.js — exits 1 on any failure. GPU side: tests/regress/WPAT-wet-patches.js.
//  1. off (absent or false) and on with a dry road: CPU frames byte-identical to absent.
//  2. the field (lane 3.5 m, 2 km of road, road wetness 1): puddle cover (film roughness scale < 0.68, i.e. past the puddle midpoint) 20-30 %;
//     local wetness stays in 0..1; the wheel paths are wetter than the lane centres; the crown (centre line) is drier than the road edges.
//  3. local wetness scales with road wetness: at 0.3 the mean is lower than at 1, and no point is wetter than ... the puddle law allows (<= 1).
//  5. js/drive-three.js and js/drive-three-shaders.js parse as ES modules.
//  4. CPU frame, wet road, one street lamp straight ahead: on changes the frame; the streak (sheen on minus off) is broken up along its length:
//     its row-to-row variation (sum |row_j - row_j+1| / sum) is larger with patches than without.
const RF = require('./load.js').load(), D = RF.Drive;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
const Lw = 3.5, eye = [0, 0, 1.2], L = { x: 40, y: 0, z: 8, cd: 900, rgb: [1, 1, 1] };
const frame = (look, w, h) => D.render({ w: w || 96, h: h || 54, hfov: 50, lamps: [], lut: D.lutFrom(() => 0), conv: 'A', lane: Lw, eye, scene: { objects: [], markings: [], verge: ['gravel', 1.5, 'grass'] }, pointLights: [L],
  look: Object.assign({ RL: 0.2, ambient: 0.5, wetModel: 'ggx' }, look) }).rgb;
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const wet = { wet: true, wetness: 0.8, wetSheen: true };
ok('off (false) = absent, wet frame, bytes', same(frame(wet), frame(Object.assign({ wetPatches: false }, wet))));
ok('on with a dry road = absent, bytes', same(frame({}), frame({ wetPatches: true })));
// 2. the field
{ let n = 0, pud = 0, lo = Infinity, hi = -Infinity, rut = 0, nr = 0, mid = 0, nm = 0, crown = 0, nc = 0, edge = 0, ne = 0;
  for (let i = 0; i < 20000; i++) { const s = i * 0.1 + 7;
    for (let j = 0; j < 36; j++) { const off = -Lw / 2 + (j + 0.5) / 36 * 2 * Lw, [wl, a] = D.wetPatchAt(s, off, Lw, 1); n++; if (a < 0.68) pud++; lo = Math.min(lo, wl); hi = Math.max(hi, wl); }
    for (const c of [0.85, -0.85]) { rut += D.wetPatchAt(s, c, Lw, 1)[0]; nr++; } mid += D.wetPatchAt(s, 0, Lw, 1)[0]; nm++;
    crown += D.wetPatchAt(s, Lw / 2, Lw, 1)[0]; nc++; edge += D.wetPatchAt(s, -Lw / 2 + 0.05, Lw, 1)[0] + D.wetPatchAt(s, 1.5 * Lw - 0.05, Lw, 1)[0]; ne += 2; }
  ok('puddle cover 20-30 % of the road', pud / n > 0.2 && pud / n < 0.3, { cover: +(pud / n).toFixed(3) });
  ok('local wetness within 0..1', lo >= 0 && hi <= 1, { lo: +lo.toFixed(3), hi: +hi.toFixed(3) });
  ok('wheel paths wetter than the lane centre', rut / nr > mid / nm, { ruts: +(rut / nr).toFixed(3), centre: +(mid / nm).toFixed(3) });
  ok('crown drier than the edges', crown / nc < edge / ne, { crown: +(crown / nc).toFixed(3), edges: +(edge / ne).toFixed(3) }); }
{ let m1 = 0, m3 = 0, hi = 0; for (let i = 0; i < 5000; i++) { const s = i * 0.37, off = (i % 29) / 29 * 2 * Lw - Lw / 2, a = D.wetPatchAt(s, off, Lw, 1)[0], b = D.wetPatchAt(s, off, Lw, 0.3)[0]; m1 += a; m3 += b; hi = Math.max(hi, b); }
  ok('road wetness 0.3: lower mean, never above 1', m3 < m1 && hi <= 1, { mean1: +(m1 / 5000).toFixed(3), mean03: +(m3 / 5000).toFixed(3) }); }
// 4. the streak breaks up
{ const W = 160, H = 320, streak = (p) => { const a = frame(Object.assign({}, wet, { wetSheen: false, wetPatches: p }), W, H), b = frame(Object.assign({}, wet, { wetPatches: p }), W, H), rows = [];
    for (let j = H / 2; j < H; j++) { let r = 0; for (let i = W / 2 - 6; i < W / 2 + 6; i++) { const k = (j * W + i) * 3; r += b[k + 1] - a[k + 1]; } rows.push(r); } return rows; };
  const rough = (rows) => { let d = 0, t = 0; for (let j = 0; j + 1 < rows.length; j++) { d += Math.abs(rows[j] - rows[j + 1]); t += Math.abs(rows[j]); } return d / t; };
  const r0 = streak(false), r1 = streak(true);
  ok('on changes the wet frame', !same(frame(wet), frame(Object.assign({ wetPatches: true }, wet))));
  ok('the streak is broken up along its length (row-to-row variation up)', rough(r1) > rough(r0) * 1.5, { off: +rough(r0).toFixed(4), on: +rough(r1).toFixed(4) }); }
// 5. the GPU modules parse (node --check as an ES module): a // comment pasted into a one-line statement cut its tail twice (11-30, VEILSTREAK and here),
//    which only showed as the GPU renderer silently falling back to the CPU picture.
{ const cp = require('child_process'), fs = require('fs'), path = require('path'), bad = [];
  for (const f of ['drive-three.js', 'drive-three-shaders.js']) { try { cp.execFileSync(process.execPath, ['--check', '--input-type=module'], { input: fs.readFileSync(path.join(__dirname, '..', 'js', f)), stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { bad.push(f + ': ' + String(e.stderr).split('\n').find((l) => /Error/.test(l))); } }
  ok('the GPU modules parse', !bad.length, bad); }
console.log(fails ? 'wet-patches: ' + fails + ' FAILED' : 'all wet-patches checks passed');
process.exit(fails ? 1 : 0);
