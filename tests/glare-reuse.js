// GLAREREUSE (option glareReuse): node tests/glare-reuse.js. Drives a wet road twice, hunting afresh every frame and starting from the last frame's reflections, and compares.
// On a bumpy road a lamp has many mirror points and neither search finds them all (12-23: the full hunt about half), so the two are not compared point by point: every point
// must be a true mirror point, the light found must be close, and reuse must be the steadier of the two from frame to frame.
const R = require('./load.js').load(); globalThis.RF = R; let bad = 0; const T = R.Touge;
const ok = (n, v, d) => { console.log((v ? '[ok] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!v) bad++; };
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], unit = (a) => { const L = Math.hypot(...a); return a.map((v) => v / L); }, C = [-2, .37, 1.2];
const light = [0, 0], change = [0, 0], points = [0, 0]; let worst = 0;
for (const [seed, settings, from] of [[7, '{"settlement":"wild","road":"two-lane","relief":{"min":"mountain","max":"steep-pass"}}', 300], [404, '{"settlement":"city","road":"multi-lane"}', 600]]) {
  T.usePlan({ seed, settings, dist: 0, lane: 3.5 }); T.resetGlareWarm(); const last = [null, null];
  for (let k = 0; k < 60; k++) { const dist = from + k * .37, A = T.route(dist, 3.5), lamps = [], a = T.attitude(dist, true, A), axes = [a.forward, a.left, a.up], eye = [0, 1, 2].map((j) => C.reduce((s, v, i) => s + v * axes[i][j], 0));
    for (let i = Math.ceil(from / 35) + 1; i < Math.ceil(from / 35) + 5; i++) for (const o of [-5, 9]) { const p = A.surface(i * 35 - dist, o).p; lamps.push([p[0], p[1], p[2] + 8]); }
    [false, true].forEach((reuse, m) => { const rg = T.ribbonGlare(A, axes, eye, C, reuse), g = lamps.map((L) => { const q = axes.map((v) => dot(L, v)), list = rg.mirrors(...q);
      for (const r of list) { const d = r.p.map((v, i) => v), e = unit(C.map((v, i) => v - d[i])), l = unit(q.map((v, i) => v - d[i])), h = unit(e.map((v, i) => v + l[i])); worst = Math.max(worst, Math.acos(Math.min(1, dot(h, r.n))) * 180 / Math.PI); }
      points[m] += list.length; return list.reduce((s, r) => s + r.g * dot(L, L), 0); });
      g.forEach((v, i) => { light[m] += v; if (last[m]) change[m] += Math.abs(v - last[m][i]); }); last[m] = g; }); }
  const w = T.glareWarm; ok('most searches start from the last frame (seed ' + seed + ')', w.warm > 3 * w.hunts, w.warm + ' warm, ' + w.hunts + ' full'); }
ok('every reflection obeys the mirror law', worst < .21, 'worst ' + worst.toFixed(3) + ' deg'); ok('close to the same light', light[1] > .8 * light[0] && light[1] < 1.2 * light[0], (100 * light[1] / light[0]).toFixed(0) + '% (' + points[1] + ' points against ' + points[0] + ')');
ok('steadier from frame to frame than hunting afresh', change[1] / light[1] < change[0] / light[0], (100 * change[1] / light[1]).toFixed(0) + '% against ' + (100 * change[0] / light[0]).toFixed(0) + '%');
const O = { wetVeil: true, wetness: 1, wetSheen: true, wetModel: 'ggx', lights: [] }, at = (d) => { T.glareSources([], d, T.route(d, 3.5), { ...O, glareReuse: 'on' }); return T.glareWarm.ids + ':' + T.glareWarm.n; };
T.resetGlareWarm(); at(900); ok('small steps carry on, a jump along the road starts afresh', at(900.4) === '0:2' && at(2000) === '0:1');
T.resetGlareWarm(); T.glareSources([], 900, T.route(900, 3.5), O); ok('off: nothing is remembered', T.glareWarm === null); T.usePlan(null);
console.log(bad ? bad + ' FAILED' : 'all glare-reuse checks passed'); process.exit(bad ? 1 : 0);
