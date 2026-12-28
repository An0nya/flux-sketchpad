// DAMPFILM (option roadFilm, 12-28) and reflector wear (RF.RoadPlan.reflectorK). Node tests/road-film.js
const RF = require('./load.js').load(), D = RF.Drive, P = RF.RoadPlan; let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? '[PASS] ' : '[FAIL] ') + n + (x === undefined ? '' : '  - ' + x)); };
const L = (W, x) => Object.assign({ wetness: W, wetSheen: true, wetModel: 'ggx', roadFilm: 'matte' }, x);
ok('glossy, unset, dry and standing water: no film, as before', [L(.3, { roadFilm: 'glossy' }), L(.3, { roadFilm: undefined }), L(0), L(1)].every((o) => D.filmOf(o) === null && D.filmK(o) === 1));
const f = [.3, .6, .9].map((W) => D.filmOf(L(W)));
ok('the wetter the road, the stronger and crisper its own streaks', f[0].k < f[1].k && f[1].k < f[2].k && f[2].k < 1 && f[0].r > f[1].r && f[1].r > f[2].r && f[2].r > 1, f.map((q) => q.k.toFixed(2) + '/' + q.r.toFixed(2)).join(' '));
ok('puddles are rarer on a damp road', f[0].t > f[2].t);
ok('the mirrored beam: under 1 % damp, all of it on standing water', Math.pow(D.bounceWetOf(L(.3)), 2) < .01 && D.bounceWetOf(L(1)) === 1 && D.bounceWetOf(L(.3, { roadFilm: 'glossy' })) === .3);
// wear: new = untouched; rain washes dirt off but does not mend a worn lens
const K = P.reflectorK, mean = (w, W, kind) => { let s = 0, n = 0; for (let a = .05; a < 1; a += .1) for (let b = .05; b < 1; b += .1) { s += K(w, a, b, W, kind); n++; } return s / n; };
ok('a new reflector keeps all its light, wet or dry', mean(0, 0) === 1 && mean(0, 1) === 1);
ok('more wear, less light', mean(.2, 0) > mean(.5, 0) && mean(.5, 0) > mean(.8, 0) && mean(.8, 0) > mean(1, 0), [.2, .5, .8, 1].map((w) => mean(w, 0).toFixed(3)).join(' '));
ok('rain brings back a dirty one', mean(.4, 1) > 1.5 * mean(.4, 0), mean(.4, 0).toFixed(3) + ' -> ' + mean(.4, 1).toFixed(3));
ok('rain does not bring back a worn one', mean(1, 1) < .1, mean(1, 1).toFixed(3));
ok('posts stand clear of the tyres and stay brighter', mean(.6, 0, 'post') > mean(.6, 0));
{ const a = P.make(5, { wear: 0 }), b = P.make(5, {}), c = P.make(5, { wear: 2.5 }), w = (p) => { let s = 0; for (let k = 0; k < 200; k++) s += P.upkeep(p, k * P.TILE + 1, false).wear; return s / 200; }; ok('the Wear slider: 0 = all new, higher = worse', w(a) === 0 && w(b) > .2 && w(c) > w(b), [a, b, c].map((p) => w(p).toFixed(2)).join(' ')); }
console.log(bad ? bad + ' failed' : 'all pass'); process.exit(bad ? 1 : 0);
