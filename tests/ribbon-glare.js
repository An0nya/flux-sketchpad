// RIBBONGLARE (11-30, plan step 6a; option wetGlareFlat = the old flat glare as a fallback): node tests/ribbon-glare.js — exits 1 on any failure.
//  1. flat scenes (route not elevated): wetGlareFlat on = off, the glare sources identical (the ribbon is never handed in).
//  2. a zero-height elevated route: the ribbon mirror point gives the flat mirror's direction and weight (1e-4: Newton's residual, the spreading's differences).
//  8. MULTIMIRROR: a valley (z = 0.004 (s - 60)^2 - 14.4), a low lamp 120 m ahead on the far side: two reflections (near the car and in the valley), each within
//     5 % of a brute-force sum of a near-mirror law (GGX alpha 0.002, 4 mm grid) around it; the valley focuses (g over the flat law >= 1).
//  3. on the pass (6 poses x 2 lamps): where a mirror point exists well inside the road band (reference: best specular alignment on a 4 cm grid,
//     refined to 2 mm, < 0.05 deg, >= 0.1 m inside the band), the new point is within 0.35 deg of it; the old flat point's error is reported.
//  4. a reflection that would land on the verge: no wet glare point (the old flat mirror emits one).
//  5. a crest: the road falls away 4 m ahead (grade -0.3); a lamp beyond it: no mirror point (the old flat one ignores the crest).
//  6. the streak (wetVeilStreak) on the pass vs a brute-force integral of the same law over the visible road band (5 cm grid): within 8 % at the
//     default 48 x 15 grid (the flat streak's own discretisation; it converges to ~1 % at 192 x 61, see experiments/halo-perf/NOTES.md).
//  7. wetGlareFlat on the pass changes the glare (the option does something).
const RF = require('./load.js').load(), D = RF.Drive, T = RF.Touge;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(nrm(a), nrm(b))))) * 180 / Math.PI;
const Lw = 3.5, base = { wetVeil: true, wetness: 1, wetSheen: true, wetModel: 'ggx' };
const lamp = (A, s, off, h) => { const q = A.surface(s, off); return { x: q.p[0], y: q.p[1], z: q.p[2] + h, cd: 1000, rgb: [1, 1, 1] }; };
const gs = (A, dist, L, o) => T.glareSources([], dist, A, Object.assign({ lights: [L] }, base, o));
const mirrorRow = (g) => g.find((r) => r[2] < 0 && r.length < 8) || null;   // the direct lamp is above the eye in these cases; the mirror below
const frameOf = (dist, A) => { const a = T.attitude(dist, true, A), axes = [a.forward, a.left, a.up]; return { axes, toCar: (p) => axes.map((v) => dot(p, v)), eyeW: [0, 1, 2].map((k) => axes[0][k] * -2 + axes[1][k] * 0.37 + axes[2][k] * 1.2) }; };
// 1
{ const A = T.route(900, Lw, false), L = lamp(A, 40, -3.25, 8);
  for (const vs of [false, true]) ok('flat scene: wetGlareFlat on = off' + (vs ? ' (streak)' : ''), JSON.stringify(gs(A, 900, L, { wetVeilStreak: vs })) === JSON.stringify(gs(A, 900, L, { wetVeilStreak: vs, wetGlareFlat: true }))); }
// 2
{ const A = T.elevate(T.route(500, Lw, true), 500, Lw, true, () => 0); let worst = 0;
  for (const [s, off, h] of [[25, -3.25, 8], [50, 6, 8], [90, -3, 10]]) { const L = lamp(A, s, off, h), a = mirrorRow(gs(A, 500, L, {})), b = mirrorRow(gs(A, 500, L, { wetGlareFlat: true }));
    if (!a || !b) { worst = Infinity; continue; } worst = Math.max(worst, ang(a.slice(0, 3), b.slice(0, 3)), Math.abs(a[3] / b[3] - 1)); }
  ok('zero-height ribbon: mirror point = the flat mirror (direction, weight; Newton 1e-5, spreading by finite differences)', worst < 1e-4, { worst }); }
// 3
{ const errN = [], errO = []; let missing = 0;
  for (const dist of [237, 459, 755, 1051, 1347, 1643]) { const A = T.route(dist, Lw, true), F = frameOf(dist, A);
    for (const sL of [25, 50]) { const L = lamp(A, sL, -Lw / 2 - 1.5, 8), S = [L.x, L.y, L.z];
      const cOf = (s, off) => { const f = A.surface(s, off), p = f.p, h = nrm(nrm(sub(S, p)).map((v, i) => v + nrm(sub(F.eyeW, p))[i])); return [dot(h, f.normal), p, s, off]; };
      let best = [-2];
      for (let s = 0.5; s <= sL + 5; s += s < 12 ? 0.04 : 0.2) for (let off = -Lw / 2; off <= 1.5 * Lw; off += 0.04) { const r = cOf(s, off); if (r[0] > best[0]) best = r; }
      for (const st of [0.01, 0.002]) { const [, , s0, o0] = best; for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) { const r = cOf(s0 + i * st, o0 + j * st); if (r[0] > best[0]) best = r; } }
      if (Math.acos(Math.min(1, best[0])) * 180 / Math.PI > 0.05 || best[3] < -Lw / 2 + 0.1 || best[3] > 1.5 * Lw - 0.1) continue;
      const n = A.surface(best[2], best[3]).normal, lift = best[1].map((v, i) => v + 0.05 * n[i]); if (T.blocked(A, F.eyeW, lift) || T.blocked(A, lift, S)) continue;
      const tru = F.toCar(sub(best[1], F.eyeW)), a = mirrorRow(gs(A, dist, L, {})), b = mirrorRow(gs(A, dist, L, { wetGlareFlat: true }));
      if (!a) { missing++; continue; } errN.push(ang(a.slice(0, 3), tru)); if (b) errO.push(ang(b.slice(0, 3), tru)); } }
  const mx = (v) => +Math.max(...v).toFixed(3);
  ok('pass: mirror point within 0.35 deg of the reference, none missing', errN.length >= 8 && !missing && Math.max(...errN) < 0.35, { cases: errN.length, missing, newMax: mx(errN), oldMax: mx(errO) }); }
// 4
{ const A = T.elevate(T.route(459, Lw, true), 459, Lw, true, () => 0), L = lamp(A, 14, -14, 3), a = mirrorRow(gs(A, 459, L, {})), b = mirrorRow(gs(A, 459, L, { wetGlareFlat: true }));   // flat mirror at off ~ -3.8: the verge
  ok('reflection on the verge: no wet glare point (the old flat mirror emits one)', !a && !!b); }
// 5
{ const A = T.elevate(T.route(500, Lw, true), 500, Lw, true, (s) => -0.3 * Math.max(0, s - 500 - 4)), L = lamp(A, 40, -3.25, 15);   // flat mirror ~7 m ahead, on the hidden slope; the lamp itself stays in view
  const a = mirrorRow(gs(A, 500, L, {})), b = mirrorRow(gs(A, 500, L, { wetGlareFlat: true }));
  ok('crest: the road falls away 4 m ahead, lamp beyond it: no mirror point (the old flat one ignores the crest)', !a && !!b, { lampZ: +L.z.toFixed(2) }); }
// 6
{ const rows = [];
  for (const [dist, sL] of [[348, 25], [348, 90], [1088, 50]]) { const A = T.route(dist, Lw, true), F = frameOf(dist, A), L = lamp(A, sL, -Lw / 2 - 1.5, 8), S = [L.x, L.y, L.z];
    const Es = gs(A, dist, L, { wetVeilStreak: true }).filter((r) => r.length >= 8).reduce((s, r) => s + r[3], 0);
    const wt = D.wetTuneOf({ wetModel: 'ggx' }), w = D.wetGainOf({}), ds = 0.05, dof = 0.05; let Eb = 0;
    for (let s = -1 + ds / 2; s <= sL + 3; s += ds) for (let off = -Lw / 2 + dof / 2; off < 1.5 * Lw; off += dof) {
      const f = A.surface(s, off), p = f.p, n = f.normal, v = sub(F.eyeW, p), r = Math.hypot(...v), vu = v.map((x) => x / r), cv = dot(vu, n); if (!(cv > 0)) continue;
      const e1 = nrm([1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]), e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]], l = sub(S, p);
      const Lr = wt ? D.wetGGX(dot(l, e1), dot(l, e2), dot(l, n), dot(vu, e1), dot(vu, e2), dot(vu, n), wt.a, wt.b, wt.beck) : D.wetGGX(dot(l, e1), dot(l, e2), dot(l, n), dot(vu, e1), dot(vu, e2), dot(vu, n));
      if (!(Lr > 0)) continue; const rc = F.toCar(vu.map((x) => -x)); if (!(rc[0] > 0)) continue;
      const val = 1000 * Lr * w * rc[0] * ds * dof * Math.hypot(1, f.grade, f.bank) * cv / (r * r); if (val < 1e-7) continue;
      if (T.blocked(A, F.eyeW, p.map((x, i) => x + 0.05 * n[i]))) continue; Eb += val; }
    rows.push({ dist, sL, ratio: +(Es / Eb).toFixed(3) }); }
  ok('streak on the pass = brute-force integral within 8 %', rows.every((r) => Math.abs(r.ratio - 1) < 0.08), rows); }
// 7
{ const A = T.route(755, Lw, true), L = lamp(A, 50, -3.25, 8);
  ok('pass: wetGlareFlat changes the glare', JSON.stringify(gs(A, 755, L, {})) !== JSON.stringify(gs(A, 755, L, { wetGlareFlat: true })) && JSON.stringify(gs(A, 755, L, { wetVeilStreak: true })) !== JSON.stringify(gs(A, 755, L, { wetVeilStreak: true, wetGlareFlat: true }))); }
// 8
{ const A = T.elevate(T.route(500, Lw, true), 500, Lw, true, (s) => 0.004 * ((s - 560) ** 2 - 3600)), F = frameOf(500, A), q = A.surface(120, 1.75), S = [q.p[0], q.p[1], q.p[2] + 0.7];
  const rg = T.ribbonGlare(A, F.axes, F.eyeW, [-2, 0.37, 1.2]), ms = rg.mirrors(...F.toCar(S)), rows = [], G = 0.004, al = 0.002;
  for (const m of ms) { const u = nrm(sub(m.p, [-2, 0.37, 1.2])), F0 = 0.02 + 0.98 * Math.pow(1 + dot(u, m.n), 5), e = 1000 * u[0] * m.g * F0; let Eb = 0;
    for (let s = m.s - 3; s <= m.s + 3; s += G) for (let o = m.off - 0.3; o <= m.off + 0.3; o += G) { const f = A.surface(s, o), p = f.p, n = f.normal, v = sub(F.eyeW, p), r = Math.hypot(...v), vu = v.map((x) => x / r), cv = dot(vu, n); if (!(cv > 0)) continue;
      const l = sub(S, p), hh = nrm(nrm(l).map((x, i) => x + vu[i])); if (dot(hh, n) < 1 - 50 * al * al) continue;
      const e1 = nrm([1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]), e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]], Lr = D.wetGGX(dot(l, e1), dot(l, e2), dot(l, n), dot(vu, e1), dot(vu, e2), dot(vu, n), al, al, false);
      const rc = F.toCar(vu.map((x) => -x)); if (Lr > 0 && rc[0] > 0) Eb += 1000 * Lr * rc[0] * G * G * Math.hypot(1, f.grade, f.bank) * cv / (r * r); }
    const P = A.surface(m.s, m.off).p, R = Math.hypot(...sub(F.eyeW, P)) + Math.hypot(...sub(S, P)); rows.push({ s: +m.s.toFixed(1), gOverFlat: +(m.g * R * R).toFixed(3), ratio: +(e / Eb).toFixed(3) }); }
  ok('valley: two reflections, each = brute force within 5 %, focused (g >= flat law)', rows.length === 2 && rows.every((r) => Math.abs(r.ratio - 1) < 0.05 && r.gOverFlat >= 0.999), rows); }
console.log(fails ? 'ribbon-glare: ' + fails + ' FAILED' : 'all ribbon-glare checks passed');
process.exit(fails ? 1 : 0);
