// MULTIMIRROR per-reflection check (12-01): node experiments/halo-perf/multimirror-local.js [grid m]
// For each reflection the code finds, a brute-force sum of the near-mirror law (isotropic GGX alpha 0.002) over a window around it (+-4 m along, +-0.4 m
// across), fine grid (default 2 mm), vs that reflection's cd x Fresnel x g x cos(view axis). Plus an alignment scan of the road band (0.05 m) counting
// separate places where the road mirrors the lamp to the eye within 0.1 deg (the code's count should match).
const RF = require('/Users/anya/Projects/flux-hdr-spike/tests/load.js').load(), D = RF.Drive, T = RF.Touge;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const Lw = 3.5, dist = 500, G = +process.argv[2] || 0.002, al = 0.002;
for (const [c, sL, off, h] of [[0, 60, 1.75, 0.7], [0.002, 150, 1.75, 0.7], [0.004, 120, 1.75, 0.7], [0.002, 110, -3.25, 7]]) {
  const A = T.elevate(T.route(dist, Lw, true), dist, Lw, true, (s) => c * ((s - dist - 60) ** 2 - 3600)), a = T.attitude(dist, true, A), axes = [a.forward, a.left, a.up];
  const toCar = (p) => axes.map((v) => dot(p, v)), eyeW = [0, 1, 2].map((k) => axes[0][k] * -2 + axes[1][k] * 0.37 + axes[2][k] * 1.2);
  const q = A.surface(sL, off), S = [q.p[0], q.p[1], q.p[2] + h], rg = T.ribbonGlare(A, axes, eyeW, [-2, 0.37, 1.2]), ms = rg.mirrors(...toCar(S)), rows = [];
  for (const m of ms) {
    const u = nrm(sub(m.p, [-2, 0.37, 1.2])), cs = -dot(u, m.n), F = 0.02 + 0.98 * Math.pow(1 - cs, 5), e = 1000 * u[0] * m.g * F; let Eb = 0;
    for (let s = m.s - 4; s <= m.s + 4; s += G) for (let o = m.off - 0.4; o <= m.off + 0.4; o += G) {
      const f = A.surface(s, o), p = f.p, n = f.normal, v = sub(eyeW, p), r = Math.hypot(...v), vu = v.map((x) => x / r), cv = dot(vu, n); if (!(cv > 0)) continue;
      const l = sub(S, p), hh = nrm(nrm(l).map((x, i) => x + vu[i])); if (dot(hh, n) < 1 - 50 * al * al) continue;
      const e1 = nrm([1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]), e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
      const Lr = D.wetGGX(dot(l, e1), dot(l, e2), dot(l, n), dot(vu, e1), dot(vu, e2), dot(vu, n), al, al, false); if (!(Lr > 0)) continue;
      const rc = toCar(vu.map((x) => -x)); if (rc[0] > 0) Eb += 1000 * Lr * rc[0] * G * G * Math.hypot(1, f.grade, f.bank) * cv / (r * r); }
    const R = Math.hypot(...sub(eyeW, A.surface(m.s, m.off).p)) + Math.hypot(...sub(S, A.surface(m.s, m.off).p));
    rows.push({ s: +m.s.toFixed(1), elev: +(Math.asin(u[2]) * 57.3).toFixed(2), gOverFlat: +(m.g * R * R).toFixed(3), code: +e.toExponential(3), brute: +Eb.toExponential(3), ratio: +(e / Eb).toFixed(3) }); }
  // alignment scan: local minima of misalignment under 0.1 deg (cells 0.05 m), merged within 1 m
  const hits = [];
  for (let s = -1.5; s <= sL + 3; s += 0.05) for (let o = -Lw / 2; o <= 1.5 * Lw; o += 0.05) { const f = A.surface(s, o), p = f.p, hh = nrm(nrm(sub(S, p)).map((x, i) => x + nrm(sub(eyeW, p))[i])), d = Math.acos(Math.min(1, dot(hh, f.normal))) * 57.3;
    if (d < 0.1 && !hits.some((x) => Math.abs(x[0] - s) < 1 && Math.abs(x[1] - o) < 1)) { const lift = p.map((x, i) => x + 0.05 * f.normal[i]); if (!T.blocked(A, eyeW, lift) && !T.blocked(A, lift, S)) hits.push([s, o]); } }
  console.log(JSON.stringify({ valley: c, lamp: [sL, off, h], codeImages: ms.length, scanImages: hits.map((x) => +x[0].toFixed(1)), rows }));
}
