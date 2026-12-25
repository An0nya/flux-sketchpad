// STREAKHOLD (option glareReuse, 12-25): node tests/streak-hold.js. Streaks kept for up to three frames, against streaks worked out on every frame, over the same drive.
const R = require('./load.js').load(); globalThis.RF = R; let bad = 0; const T = R.Touge, D = R.Drive;
const ok = (n, v, d) => { console.log((v ? '[ok] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!v) bad++; };
const O = { wetVeil: true, wetVeilStreak: true, wetness: 1, wetSheen: true, wetModel: 'ggx' }, sum = (g) => g.filter((q) => q[2] < 0).reduce((s, q) => s + q[3], 0);
// road glare: street lamps every 35 m, 15 m/s at 30 frames a second
{ const run = (reuse) => { T.usePlan({ seed: 404, settings: '{"settlement":"city","road":"multi-lane"}', dist: 0, lane: 3.5 }); T.resetGlareWarm(); const out = [];
    for (let k = 0; k < 90; k++) { const dist = 600 + k * .5, A = T.route(dist, 3.5), lights = []; for (let i = 19; i < 24; i++) for (const o of [-5, 9]) { const p = A.surface(i * 35 - dist, o).p; if (p[0] > 8) lights.push({ x: p[0], y: p[1], z: p[2] + 8, cd: 1000, eyeCd: 1000, rgb: [1, 1, 1] }); }
      out.push(sum(T.glareSources([], dist, A, reuse ? { ...O, lights, glareReuse: 'on' } : { ...O, lights }))); } return out; };
  const a = run(false), b = run(true), W = T.glareWarm, total = (v) => v.reduce((s, x) => s + x, 0), jump = (v) => v.slice(1).reduce((s, x, i) => s + Math.abs(x - v[i]), 0) / total(v), off = a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / total(a);
  ok('road glare: more than a third of the streaks are kept', W.held > 90 * 8 / 3, W.held + ' kept'); ok('road glare: within 10 % of working it out every frame', off < .1, (100 * off).toFixed(1) + ' %'); ok('road glare: no jumpier', jump(b) < 1.15 * jump(a), (100 * jump(b)).toFixed(1) + ' % a frame against ' + (100 * jump(a)).toFixed(1)); T.usePlan(null); }
// signs and reflectors: a row of them passing by
{ const lut = D.lutFrom((h, v) => 20000 * Math.exp(-((h / 20) ** 2) - ((v / 5) ** 2))), base = { eye: [-2, .37, 1.2], lut, conv: 'A', lamps: [[0, -.6, .65], [0, .6, .65]], look: { wet: true, wetSheen: true, RL: .2, ambient: .1, streakOcclusion: true }, lane: 3.5 };
  const scene = (k) => { const L = []; for (let i = 0; i < 12; i++) { const x = 20 + i * 22 - k * .5; if (x < 5) continue; L.push({ k: 'box', x, y: -4, z0: 1.3, z1: 1.76, hx: .02, hy: .23, yaw: 0, mat: 'sign-yellow', cls: 'sign' }); } return L; };
  const run = (hold) => { D.resetStreakHold(); const out = []; for (let k = 0; k < 90; k++) out.push(D.surfaceSources(scene(k), hold ? { ...base, holdAt: 100 + k * .5 } : base)); return out; }, a = run(false), b = run(true), cd = (l) => l.reduce((s, q) => s + q.cd, 0), H = D.streakHold;
  let place = 0, light = 0, all = 0; a.forEach((l, i) => { place = Math.max(place, ...b[i].map((q) => Math.min(...l.map((r) => Math.hypot(r.x - q.x, r.y - q.y))))); light += Math.abs(cd(l) - cd(b[i])); all += cd(l); });
  ok('signs: most sums are kept', H.kept > H.summed, H.kept + ' kept, ' + H.summed + ' summed'); ok('signs: always where they are this frame', place < 1e-9, place); ok('signs: the light within 3 %', all > 0 && light / all < .03, (100 * light / all).toFixed(2) + ' %');
  ok('signs: what stands in the way is looked up afresh', b[5].every((q) => !q.span || Array.isArray(q.near)));
  const n = H.ids; D.surfaceSources(scene(0), { ...base, holdAt: 5000 }); ok('a jump along the road starts afresh', D.streakHold !== H && D.streakHold.kept === 0, n + ' before'); D.resetStreakHold(); D.surfaceSources(scene(0), base); ok('off: nothing is remembered', D.streakHold === null); }
console.log(bad ? bad + ' FAILED' : 'all streak-hold checks passed'); process.exit(bad ? 1 : 0);
