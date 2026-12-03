// MULTIMIRROR check (12-01): node experiments/halo-perf/multimirror-check.js
// A synthetic valley (z = c (s - 60)^2 - 3600 c, so z(0) = 0), a lamp low over the far side; the sum of the code's reflections (each cd x Fresnel x g x cos to
// the view axis) vs a brute-force sum of the same law over the road band with a near-mirror surface (isotropic GGX alpha 0.002 by default; env AL, DS, DOF):
// as the roughness goes to 0 the brute sum tends to the sum over the exact reflections. Also: zero-height route = flat law.
const RF = require('/Users/anya/Projects/flux-hdr-spike/tests/load.js').load(), D = RF.Drive, T = RF.Touge;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const Lw = 3.5, dist = 500;
for (const [c, sL, off, h] of [[0, 60, 1.75, 0.7], [0.002, 150, 1.75, 0.7], [0.004, 120, 1.75, 0.7], [0.002, 110, -3.25, 7]]) {
  const A = T.elevate(T.route(dist, Lw, true), dist, Lw, true, (s) => c * ((s - dist - 60) ** 2 - 3600)), a = T.attitude(dist, true, A), axes = [a.forward, a.left, a.up];
  const toCar = (p) => axes.map((v) => dot(p, v)), eyeW = [0, 1, 2].map((k) => axes[0][k] * -2 + axes[1][k] * 0.37 + axes[2][k] * 1.2);
  const q = A.surface(sL, off), S = [q.p[0], q.p[1], q.p[2] + h], Sc = toCar(S), rg = T.ribbonGlare(A, axes, eyeW, [-2, 0.37, 1.2]), ms = rg.mirrors(...Sc);
  let Ecode = 0; const imgs = [];
  for (const m of ms) { const u = nrm(sub(m.p, [-2, 0.37, 1.2])), cs = -dot(u, m.n), F = 0.02 + 0.98 * Math.pow(1 - cs, 5), e = 1000 * u[0] * m.g * F; Ecode += e; imgs.push({ s: +m.s.toFixed(1), off: +m.off.toFixed(2), elev: +(Math.asin(u[2]) * 57.3).toFixed(2), E: +e.toExponential(3), gOverFlat: 0 }); }
  let Eb = 0; const ds = +(process.env.DS || 0.02), dof = +(process.env.DOF || 0.02), al = +(process.env.AL || 0.002);
  for (let s = -1.5 + ds / 2; s <= sL + 3; s += ds) for (let o = -Lw / 2 + dof / 2; o < 1.5 * Lw; o += dof) {
    const f = A.surface(s, o), p = f.p, n = f.normal, v = sub(eyeW, p), r = Math.hypot(...v), vu = v.map((x) => x / r), cv = dot(vu, n); if (!(cv > 0)) continue;
    const l = sub(S, p), lu = nrm(l), hh = nrm(lu.map((x, i) => x + vu[i])); if (dot(hh, n) < 1 - 50 * al * al) continue;   // far outside the lobe (10 alpha): skip (speed)
    const e1 = nrm([1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]), e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
    const Lr = D.wetGGX(dot(l, e1), dot(l, e2), dot(l, n), dot(vu, e1), dot(vu, e2), dot(vu, n), al, al, false); if (!(Lr > 0)) continue;
    const rc = toCar(vu.map((x) => -x)); if (!(rc[0] > 0)) continue;
    if (T.blocked(A, eyeW, p.map((x, i) => x + 0.05 * n[i])) || T.blocked(A, p.map((x, i) => x + 0.05 * n[i]), S)) continue;
    Eb += 1000 * Lr * rc[0] * ds * dof * Math.hypot(1, f.grade, f.bank) * cv / (r * r); }
  console.log(JSON.stringify({ valley: c, lamp: [sL, off, h], images: imgs, code: +Ecode.toExponential(3), brute: +Eb.toExponential(3), ratio: +(Ecode / Eb).toFixed(3) }));
}
