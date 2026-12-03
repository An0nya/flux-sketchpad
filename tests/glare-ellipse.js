// GLAREELL (12-01, option wetGlareEllipse; Anya: the wet glare as an upright ellipse inside the streak, stretched with the streak length but shorter): node tests/glare-ellipse.js
// exits 1 on any failure.
//  1. off (unset) = false, sources identical; on with the wet veil off, or under wet glare follows streak (wetVeilStreak), = off (the option does nothing there).
//  2. GLAREGAIN: on a flat road the ellipse glare = cd x wetness x gain x the road sum (gain and wetness scale it); a headlamp 60 m out matches a brute-force sum of the
//     streak law over the road within 15 % (the old perfect-mirror glare was ~3.6x).
//  3. a lamp 60 m ahead on a flat road: the ellipse is upright (taller than wide) and grows with the streak length (wetAlong 0.1 < 0.25 < 0.5).
//  4. merging: two overlapping ellipses become one (light adds, centre between them); two far apart stay two; left and right headlamps 1.4 m apart stay two (per lamp only).
//  5. the shader's tail law for an ellipse (as written in drive-anim.js, mirrored here): matches the point law summed along the segment (2 %), and the same total light.
const RF = require('./load.js').load(), D = RF.Drive, T = RF.Touge;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
const Lw = 3.5, deg = (r) => +(r * 180 / Math.PI).toFixed(3), base = { wetVeil: true, wetness: 1, wetSheen: true, wetModel: 'ggx' };
const lamp = (A, s, off, h) => { const q = A.surface(s, off); return { x: q.p[0], y: q.p[1], z: q.p[2] + h, cd: 1000, rgb: [1, 1, 1] }; };
const gs = (A, dist, Ls, o) => T.glareSources([], dist, A, Object.assign({ lights: Ls }, base, o));
const refl = (g) => g.filter((r) => r[8] !== undefined || r[2] < -0.0085);   // reflections: ellipse rows, or below the direct lamps (-0.46 deg) in these scenes
const flat = T.route(900, Lw, false), valley = T.elevate(T.route(500, Lw, true), 500, Lw, true, (s) => 0.004 * ((s - 560) ** 2 - 3600));
// 1
{ const L = [lamp(flat, 60, 1.75, 0.7)], J = JSON.stringify;
  ok('unset = off, identical sources', J(gs(flat, 900, L, {})) === J(gs(flat, 900, L, { wetGlareEllipse: false })));
  ok('on with the wet veil off = off', J(gs(flat, 900, L, { wetVeil: false })) === J(gs(flat, 900, L, { wetVeil: false, wetGlareEllipse: true })));
  ok('on under wet glare follows streak = off', J(gs(flat, 900, L, { wetVeilStreak: true })) === J(gs(flat, 900, L, { wetVeilStreak: true, wetGlareEllipse: true })));
  ok('on changes the sources (the option does something)', J(gs(flat, 900, L, {})) !== J(gs(flat, 900, L, { wetGlareEllipse: true }))); }
// 2
{ const eye = [-2, 0.37, 1.2], L = { x: 60, y: 1.75, z: 0.7, cd: 1000, rgb: [1, 1, 1] }, o = Object.assign({ lights: [L], wetAlong: 0.06, wetAcross: 0.05, wetTail: 'ggx' }, base);
  const row = (x) => D.glareSources([], eye, [], Object.assign({ wetGlareEllipse: true }, o, x)).find((r) => r[8] !== undefined);
  const nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); }, um = nrm([L.x - eye[0], L.y - eye[1], -L.z - eye[2]]), t = -eye[2] / um[2], P = [eye[0] + t * um[0], eye[1] + t * um[1], 0];
  const Ecd = D.ellipseOf(um, P, [0, 0, 1], [L.x, L.y, L.z], eye, o).Ecd, r1 = row({}), r2 = row({ wetGain: 2 }), r3 = row({ wetness: 0.5 });
  ok('flat road: the glare carries the drawn streak\'s light (cd x wetness x gain x the road sum)', Math.abs(r1[3] / (L.cd * Ecd) - 1) < 1e-9, { E: r1[3], streak: L.cd * Ecd });
  ok('streak gain 2 doubles the glare; wetness 0.5 halves it', Math.abs(r2[3] / r1[3] - 2) < 1e-9 && Math.abs(r3[3] / r1[3] - 0.5) < 1e-9, { gain2: r2[3] / r1[3], wet05: r3[3] / r1[3] });
  // brute force: the same law over the road plane, 2 cm grid within 20 m of the mirror point, 5 cm elsewhere
  let Eb = 0; for (let x = eye[0] + 0.3; x < L.x + 5;) { const g = Math.abs(x - P[0]) < 20 ? 0.02 : 0.05; for (let y = -15; y < 17; y += 0.02) { const vx = eye[0] - x, vy = eye[1] - y, vz = eye[2], r = Math.hypot(vx, vy, vz);
      const f = D.wetGGX(L.x - x, L.y - y, L.z, vx / r, vy / r, vz / r, 0.06, 0.05, false); if (f > 0) Eb += L.cd * f * g * 0.02 * (vz / r) / (r * r) * (-vx / r); } x += g; }
  const mirrorE = D.glareSources([], eye, [], o).reduce((b, r) => (r[0] * um[0] + r[1] * um[1] + r[2] * um[2] > b[0] * um[0] + b[1] * um[1] + b[2] * um[2] ? r : b))[3];
  ok('headlamp 60 m: glare = brute-force streak light within 15 % (the mirror glare was ~3.6x)', Math.abs(r1[3] / Eb - 1) < 0.15, { ellipse: +r1[3].toPrecision(3), brute: +Eb.toPrecision(3), mirror: +mirrorE.toPrecision(3) }); }
// 3
{ const L = [lamp(flat, 60, 1.75, 0.7)], rows = [0.1, 0.25, 0.5].map((a) => { const r = gs(flat, 900, L, { wetGlareEllipse: true, wetAlong: a }).find((q) => q[8] !== undefined); return r ? { along: a, eh: deg(r[8]), ev: deg(r[9]) } : null; });
  ok('flat 60 m: upright, taller with longer streaks up to 0.25, then saturating (ELLSMOOTH 12-01: 0.5 within 15 % of 0.25; the quantile version was flat there too)', rows.every((r) => r && r.ev > 5 * r.eh) && rows[0].ev < rows[1].ev && rows[2].ev > 0.85 * rows[1].ev, rows); }
// 4
{ const u = (el, az) => [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)], d = Math.PI / 180;
  const m1 = D.mergeEllipses([{ u: u(-2 * d, 0), E: 1, rgb: [1, 1, 1], eh: 0.1 * d, ev: 1 * d }, { u: u(-3 * d, 0), E: 3, rgb: [1, 1, 1], eh: 0.1 * d, ev: 1 * d }]);
  const m2 = D.mergeEllipses([{ u: u(-2 * d, 0), E: 1, rgb: [1, 1, 1], eh: 0.1 * d, ev: 0.3 * d }, { u: u(-6 * d, 0), E: 3, rgb: [1, 1, 1], eh: 0.1 * d, ev: 0.3 * d }]);
  const el1 = m1.length === 1 ? Math.asin(m1[0].u[2]) / d : null;
  ok('overlapping ellipses merge: light adds, centre between (light-weighted), taller than either', m1.length === 1 && m1[0].E === 4 && el1 < -2.7 && el1 > -2.8 && m1[0].ev > d, { n: m1.length, el: el1 && +el1.toFixed(3), ev: m1[0] && deg(m1[0].ev) });
  ok('far-apart ellipses stay separate', m2.length === 2);
  const L2 = [lamp(flat, 60, 1.05, 0.7), lamp(flat, 60, 2.45, 0.7)], g = gs(flat, 900, L2, { wetGlareEllipse: true }).filter((q) => q[8] !== undefined);
  ok('left and right headlamps keep a glare ellipse each', g.length === 2, { n: g.length }); }
// 5
{ const a = 0.15 * Math.PI / 180, b = 1.5, a2 = a * a, tailPt = (x, y) => (b - 1) / Math.PI * Math.pow(a2, b - 1) * Math.pow(a2 + x * x + y * y, -b);
  const GLX = [-0.9602898565, -0.7966664774, -0.5255324099, -0.1834346425, 0.1834346425, 0.5255324099, 0.7966664774, 0.9602898565], GLW = [0.1012285363, 0.2223810345, 0.3137066459, 0.3626837834, 0.3626837834, 0.3137066459, 0.2223810345, 0.1012285363];
  const tailEl = (x, y, eh, H) => { const A = a2 + eh * eh, C = a2 * (1 + x * x / A), sC = Math.sqrt(C), p0 = Math.atan((y - H) / sC), p1 = Math.atan((y + H) / sC), hm = (p1 - p0) / 2, mid = (p1 + p0) / 2; let acc = 0;
    for (let k = 0; k < 8; k++) { const pk = mid + hm * GLX[k], tk = (y - sC * Math.tan(pk)) / H; acc += GLW[k] * Math.max(0, 1 - tk * tk) * Math.pow(Math.cos(pk), 2 * b - 2); }
    return (b - 1) / (Math.PI * Math.sqrt(A * a2)) * Math.pow(a2 / C, b) * sC * acc * hm * 0.75 / H; };
  // reference: the point law summed over the same segment with 4000 taps
  const ref = (x, y, eh, H) => { const A = a2 + eh * eh, n = 4000; let s = 0; for (let i = 0; i < n; i++) { const t = -H + (i + 0.5) * 2 * H / n, w = 0.75 / H * (1 - (t / H) ** 2) * 2 * H / n; s += w * (b - 1) / (Math.PI * Math.sqrt(A * a2)) * Math.pow(1 + x * x / A + (y - t) ** 2 / a2, -b); } return s; };
  const d = Math.PI / 180, pts = [[0, 0], [0, 1 * d], [0, 1.4 * d], [0, 1.6 * d], [0.3 * d, 0.5 * d], [2 * d, 0], [0, 5 * d], [3 * d, 4 * d]], errs = pts.map(([x, y]) => +(tailEl(x, y, 0.05 * d, 1.5 * d) / ref(x, y, 0.05 * d, 1.5 * d) - 1).toFixed(4));
  ok('shader tail (8-point quadrature) = the point law summed along the segment, within 2 %', errs.every((e) => Math.abs(e) < 0.02), errs);
  const integ = (f, R, n) => { let s = 0; const h = 2 * R / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const x = -R + (i + 0.5) * h, y = -R + (j + 0.5) * h; s += f(x, y) * h * h; } return s; };
  const R = 60 * d, P = integ(tailPt, R, 2400), E = integ((x, y) => tailEl(x, y, 0.05 * d, 1.5 * d), R, 2400);
  ok('ellipse tail = point tail in total light (same window, 2 %)', Math.abs(E / P - 1) < 0.02, { point: +P.toFixed(4), ellipse: +E.toFixed(4) }); }
// 6. ELLSMOOTH (12-01; Anya: the ellipses jump up and down as a car approaches): an oncoming generic low beam swept 150 -> 8 m: the centre and half-height change smoothly
//    (no 2 m step over 2.5x its larger neighbour + 2 % of the range); the old quantile version (ellStat 'quantile') does jump (control: the check can fail).
{ const eye = [-2, 0.37, 1.2], o = { wetVeil: true, wetness: 0.3, wetSheen: true, wetModel: 'ggx', wetAlong: 0.1, wetAcross: 0.05, wetGlareEllipse: true };
  const sweep = (x) => { const el = [], ev = []; for (let d = 150; d >= 8; d -= 2) { const ob = { x: d, y: 1.75, z: 0.65, nx: -1, ny: 0, r: 0.09, headlamp: true }; D.Headlamp.apply([ob], { mode: 'generic', eye });
    const r = D.glareSources([ob], eye, [], Object.assign({}, o, x)).find((q) => q[8] !== undefined); el.push(Math.asin(r[2])); ev.push(r[9]); } return [el, ev]; };
  const jumpy = (a) => { const d = a.slice(1).map((v, i) => Math.abs(v - a[i])), eps = 0.02 * (Math.max(...a) - Math.min(...a)); let w = 0; for (let i = 1; i < d.length - 1; i++) w = Math.max(w, d[i] / (Math.max(d[i - 1], d[i + 1]) + eps)); return w; };   // a step against its larger neighbour (+2 % of the range)
  const [e1, v1] = sweep({}), [e0, v0] = sweep({ ellStat: 'quantile' });
  ok('approach sweep: smooth centre and height (no step > 2.5x its neighbours)', jumpy(e1) <= 2.5 && jumpy(v1) <= 2.5, { el: +jumpy(e1).toFixed(2), ev: +jumpy(v1).toFixed(2) });
  ok('control: the quantile version jumps (a step > 2.5x its neighbours)', jumpy(e0) > 2.5 || jumpy(v0) > 2.5, { el: +jumpy(e0).toFixed(2), ev: +jumpy(v0).toFixed(2) }); }
// 7. ELLPIN / ELLSIDE (12-01): each ellipse sits on its reflection's mirror image (the point-glare direction with ellipses off, within 0.01 deg);
//    a two-lamp car passing at 1.05 / 2.45 m: the reflection glare falls smoothly to 0 by the time it is beside us (no step > 2.5x its neighbours, last value 0).
{ const eye = [-2, 0.37, 1.2], o = { wetVeil: true, wetness: 0.3, wetSheen: true, wetModel: 'ggx', wetAlong: 0.1, wetAcross: 0.05, wetGlareEllipse: true };
  const ob = { x: 60, y: 1.75, z: 0.65, nx: -1, ny: 0, r: 0.09, headlamp: true }; D.Headlamp.apply([ob], { mode: 'generic', eye });
  const e = D.glareSources([ob], eye, [], o).find((r) => r[8] !== undefined), pt = D.glareSources([ob], eye, [], Object.assign({}, o, { wetGlareEllipse: false })).filter((r) => r[2] < -0.02).sort((a, b) => a[2] - b[2])[0];
  const ang = Math.acos(Math.min(1, e[0] * pt[0] + e[1] * pt[1] + e[2] * pt[2])) * 180 / Math.PI;
  ok('ellipse centre = the point glare (mirror image), 60 m', ang < 0.01, { deg: +ang.toFixed(4) });
  const Es = []; for (let x = 30; x >= -3; x -= 0.5) { const obs = [1.05, 2.45].map((y) => ({ x, y, z: 0.65, nx: -1, ny: 0, r: 0.09, headlamp: true })); D.Headlamp.apply(obs, { mode: 'generic', eye });
    Es.push(D.glareSources(obs, eye, [], o).filter((r) => r[8] !== undefined).reduce((s, r) => s + r[3], 0)); }
  const d = Es.slice(1).map((v, i) => Math.abs(v - Es[i])), eps = 0.02 * Math.max(...Es); let w = 0; for (let i = 1; i < d.length - 1; i++) w = Math.max(w, d[i] / (Math.max(d[i - 1], d[i + 1]) + eps));
  ok('passing car: reflection glare fades smoothly to 0 beside us', w <= 2.5 && Es[Es.length - 1] === 0, { worst: +w.toFixed(2), last: Es[Es.length - 1], peak: +Math.max(...Es).toPrecision(2) }); }
console.log(fails ? 'glare-ellipse: ' + fails + ' FAILED' : 'all glare-ellipse checks passed');
process.exit(fails ? 1 : 0);
