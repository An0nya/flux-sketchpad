// WETRIPPLE (12-01, option wetRipple; Anya: horizontal ripples to simulate unevenly wet roads): node tests/wet-ripple.js — exits 1 on any failure. GPU side: tests/regress/WRIP-wet-ripple.js.
//  1. off (absent or 0) = absent, CPU wet frame bytes; on with the wet sheen off = absent (bytes).
//  2. the field: weight mean over 20 km x the lane is 1 within 2 % (a 2 km window drifts up to ~4 %: ~500 coarse cells) (the light moves between bands, the total stays); weight in [1 - A, 1 + A];
//     bands run across the road: the weight varies far more along s than across off (mean |dk| per 0.5 m along > 2 x across);
//     a footprint longer than the coarse cells (hl 5 m) gives weight 1 and roughness 1 exactly (no shimmer far away).
//  3. CPU frame, wet road, one street lamp ahead: on changes the frame; the streak's row-to-row variation (sum |row_j - row_j+1| / sum) is larger with ripple.
//  4. js/drive-three.js and js/drive-three-shaders.js parse as ES modules (checked by the shader tests; here: the GLSL twin names exist).
const RF = require('./load.js').load(), D = RF.Drive, fs = require('fs');
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
const Lw = 3.5, eye = [0, 0, 1.2], L = { x: 40, y: 0, z: 8, cd: 900, rgb: [1, 1, 1] }, W = 96, H = 72;
const frame = (look) => D.render({ w: W, h: H, hfov: 50, lamps: [], lut: D.lutFrom(() => 0), conv: 'A', lane: Lw, eye, scene: { objects: [], markings: [], verge: ['gravel', 1.5, 'grass'] }, pointLights: [L],
  look: Object.assign({ RL: 0.2, ambient: 0.5, wetModel: 'ggx', wetAlong: 0.06, wetAcross: 0.05 }, look) }).rgb;
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const wet = { wet: true, wetness: 0.8, wetSheen: true };
// 1
ok('off (0) = absent, wet frame, bytes', same(frame(wet), frame(Object.assign({ wetRipple: 0 }, wet))));
ok('on with the sheen off = absent, bytes', same(frame({ wet: true, wetness: 0.8 }), frame({ wet: true, wetness: 0.8, wetRipple: 1 })));
// 2
{ const A = 1; let n = 0, sum = 0, lo = Infinity, hi = -Infinity, dS = 0, dO = 0;
  for (let s = 0; s < 20000; s += 0.37) for (let off = -Lw / 2; off < 1.5 * Lw; off += 0.5) {
    const k = D.rippleAt(s, off, 0.05, A)[0]; n++; sum += k; lo = Math.min(lo, k); hi = Math.max(hi, k);
    dS += Math.abs(D.rippleAt(s + 0.5, off, 0.05, A)[0] - k); dO += Math.abs(D.rippleAt(s, off + 0.5, 0.05, A)[0] - k); }
  ok('weight mean = 1 within 2 %', Math.abs(sum / n - 1) < 0.02, { mean: +(sum / n).toFixed(4) });
  ok('weight in [1 - A, 1 + A]', lo >= 1 - A - 1e-12 && hi <= 1 + A + 1e-12, { lo: +lo.toFixed(3), hi: +hi.toFixed(3) });
  ok('bands run across the road (varies along s > 2x across)', dS > 2 * dO, { along: +(dS / n).toFixed(4), across: +(dO / n).toFixed(4) });
  const far = D.rippleAt(123.4, 1.1, 5, A); ok('footprint 5 m: weight 1, roughness 1', far[0] === 1 && far[1] === 1, far); }
// 3
{ const streak = (look) => { const on = frame(look), off = frame(Object.assign({}, look, { wetSheen: false })), rows = new Float64Array(H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 3 * (y * W + x); rows[y] += Math.max(0, on[i] - off[i] + on[i + 1] - off[i + 1] + on[i + 2] - off[i + 2]); } return rows; };
  const tv = (r) => { let d = 0, s = 0; for (let j = 0; j < r.length; j++) { s += r[j]; if (j) d += Math.abs(r[j] - r[j - 1]); } return d / (s || 1); };
  const a = streak(wet), b = streak(Object.assign({ wetRipple: 1 }, wet));
  ok('CPU: on changes the frame', !same(frame(wet), frame(Object.assign({ wetRipple: 1 }, wet))));
  ok('CPU: the streak is broken up along its length (row variation up)', tv(b) > tv(a), { off: +tv(a).toFixed(3), on: +tv(b).toFixed(3) }); }
// 5. RIPSIZE / WOBBLE (12-01): size 4 m = the first version exactly; a finer size varies faster along the road; wobble tilt bounded by 0.03 A, mean ~0, zero far away;
//    CPU frame: wobble moves the streak's centre sideways from row to row (mean |centroid_j - centroid_j+1| up); wetWobble 0 = absent (bytes).
{ let same4 = true, d4 = 0, d06 = 0, n = 0, wl = Infinity, wh = -Infinity, ws = 0;
  for (let s = 0; s < 2000; s += 0.37) { const a = D.rippleAt(s, 1, 0.01, 1), b = D.rippleAt(s, 1, 0.01, 1, 1, 0); if (a[0] !== b[0] || a[1] !== b[1]) same4 = false;
    d4 += Math.abs(D.rippleAt(s + 0.2, 1, 0.01, 1, 1)[0] - a[0]); d06 += Math.abs(D.rippleAt(s + 0.2, 1, 0.01, 1, 0.15)[0] - D.rippleAt(s, 1, 0.01, 1, 0.15)[0]);
    const w = D.rippleAt(s, 1, 0.01, 0, 1, 1)[2]; wl = Math.min(wl, w); wh = Math.max(wh, w); ws += w; n++; }
  ok('size 4 m (S 1) = the first version exactly', same4);
  ok('size 0.6 m varies faster along the road than 4 m', d06 > 2 * d4, { d4: +(d4 / n).toFixed(4), d06: +(d06 / n).toFixed(4) });
  ok('wobble tilt within +-0.03, mean ~0', wl >= -0.03 - 1e-12 && wh <= 0.03 + 1e-12 && Math.abs(ws / n) < 0.004, { lo: +wl.toFixed(4), hi: +wh.toFixed(4), mean: +(ws / n).toFixed(5) });
  ok('wobble: footprint 5 m gives no tilt', D.rippleAt(50, 1, 5, 0, 1, 1)[2] === 0);
  ok('wetWobble 0 = absent (bytes)', same(frame(wet), frame(Object.assign({ wetWobble: 0, wetRippleSize: 4 }, wet))));
  const cent = (look) => { const on = frame(look), off = frame(Object.assign({}, look, { wetSheen: false })), c = []; for (let y = 0; y < H; y++) { let sw = 0, sx = 0; for (let x = 0; x < W; x++) { const i = 3 * (y * W + x), e = Math.max(0, on[i] - off[i] + on[i + 1] - off[i + 1] + on[i + 2] - off[i + 2]); sw += e; sx += e * x; } if (sw > 30) c.push(sx / sw); } let d = 0; for (let j = 1; j < c.length; j++) d += Math.abs(c[j] - c[j - 1]); return c.length > 1 ? d / (c.length - 1) : 0; };
  const c0 = cent(wet), c1 = cent(Object.assign({ wetWobble: 1 }, wet));
  ok('CPU: wobble moves the streak sideways row to row', c1 > c0, { off: +c0.toFixed(3), on: +c1.toFixed(3) }); }
// 4
{ const g = fs.readFileSync(__dirname + '/../js/drive-three-shaders.js', 'utf8'), t = fs.readFileSync(__dirname + '/../js/drive-three.js', 'utf8');
  ok('GLSL twin and define wiring present', /void wrSet\(/.test(g) && /#ifdef WETRIPPLE/.test(g) && /defines\.WETRIPPLE = 1/.test(t)); }
console.log(fails ? fails + ' FAILED' : 'all wet-ripple checks passed');
process.exit(fails ? 1 : 0);
