// RIBBONGLARE check (11-30, plan step 6a): node experiments/halo-perf/ribbon-glare-check.js
// 1. mirror point: same 132 cases as ribbon-mirror-probe.js; truth = best specular alignment on the road band (grid 4 cm near the car, 20 cm past 12 m, refined to 2 mm).
//    Reports the direction error where an exact mirror point exists (< 0.2 deg) and how often a point is emitted where none exists.
// 2. streak: the ribbon streak's total illuminance vs a brute-force surface integral of the same law over the road band
//    (E = sum of L x cos(view axis) x dA cos(theta_v) / r^2, road visible from the eye).
const RF = require('/Users/anya/Projects/flux-hdr-spike/tests/load.js').load(), D = RF.Drive, T = RF.Touge;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(nrm(a), nrm(b))))) * 180 / Math.PI;
const Lw = 3.5, rows = [], streakRows = [];
const onlyStreak = process.argv[2] === 'streak', N = +process.argv[3] || 999;
for (let dist = 200, c = 0; dist < 200 + T.PERIOD && c < N; dist += 37, c++) {
  const A = T.route(dist, Lw, true), a = T.attitude(dist, true, A), axes = [a.forward, a.left, a.up];
  const toCar = (p) => axes.map((v) => dot(p, v)), eyeW = [0, 1, 2].map((k) => axes[0][k] * -2 + axes[1][k] * 0.37 + axes[2][k] * 1.2), eyeC = [-2, 0.37, 1.2];
  for (const sL of [25, 50, 90]) {
    const q = A.surface(sL, -Lw / 2 - 1.5), S = [q.p[0], q.p[1], q.p[2] + 8], light = { x: S[0], y: S[1], z: S[2], cd: 1000, rgb: [1, 1, 1] };
    const run = (o) => T.glareSources([], dist, A, Object.assign({ lights: [light], wetVeil: true, wetness: 1, wetSheen: true, wetModel: 'ggx' }, o));
    if (!onlyStreak) {
      let best = -2, P = null, Pn = null;
      const cOf = (s, off) => { const f = A.surface(s, off), p = f.p, h = nrm(nrm(sub(S, p)).map((v, i) => v + nrm(sub(eyeW, p))[i])); return [dot(h, f.normal), p]; };
      for (let s = 0.5; s <= sL + 5; s += s < 12 ? 0.04 : 0.2) for (let off = -Lw / 2; off <= 1.5 * Lw; off += 0.04) {   /* fine near the car: the alignment changes ~3 deg per 0.5 m there (the audit probe's 0.25 m grid missed it) */ const r = cOf(s, off); if (r[0] > best) { best = r[0]; P = r[1]; Pn = [s, off]; } }
      for (const st of [0.05, 0.01, 0.002]) { const [s0, o0] = Pn; for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) { const r = cOf(s0 + i * st, o0 + j * st); if (r[0] > best) { best = r[0]; P = r[1]; Pn = [s0 + i * st, o0 + j * st]; } } }
      const align = Math.acos(Math.min(1, best)) * 180 / Math.PI, exact = align < 0.2 && !T.blocked(A, eyeW, P.map((v, i) => v + 0.05 * A.surface(...Pn).normal[i])) && !T.blocked(A, P.map((v, i) => v + 0.05 * A.surface(...Pn).normal[i]), S);
      const tru = toCar(sub(P, eyeW)), below = (g) => g.filter((r) => r[2] < -0.0 && Math.abs(r[3] - 1000 * r[0] / dot(sub(toCar(S), eyeC), sub(toCar(S), eyeC))) > 0).reduce((m, r) => (!m || r[2] < m[2] ? r : m), null);
      const mir = (g) => g.find((r, i) => i > 0) || null;   // [0] is the direct lamp (brighter), [1] the mirror if any
      const nw = run({}), old = run({ wetGlareFlat: true });
      const mN = nw.length > 1 ? nw[1] : null, mO = old.length > 1 ? old[1] : null;
      rows.push({ dist, sL, align: +align.toFixed(2), exact, eNew: mN ? +ang(mN.slice(0, 3), tru).toFixed(3) : null, eOld: mO ? +ang(mO.slice(0, 3), tru).toFixed(3) : null, wNew: mN ? mN[3] : 0, wOld: mO ? mO[3] : 0 });
    }
    // 2. streak vs brute force (a subset: every 4th pose)
    if (c % 4 === 0) {
      const t0 = process.hrtime.bigint(), g = run({ wetVeilStreak: true }), ms = Number(process.hrtime.bigint() - t0) / 1e6;
      const direct = g.filter((r) => r.length < 8), stk = g.filter((r) => r.length >= 8), Es = stk.reduce((s, r) => s + r[3], 0);
      const wt = D.wetTuneOf({ wetModel: 'ggx' }), w = 1 * D.wetGainOf({});
      let Eb = 0; const ds = 0.05, dof = 0.05;
      for (let s = 0.5; s <= sL + 3; s += ds) for (let off = -Lw / 2 + dof / 2; off < 1.5 * Lw; off += dof) {
        const f = A.surface(s, off), p = f.p, n = f.normal, v = sub(eyeW, p), r = Math.hypot(...v), vu = v.map((x) => x / r), cv = dot(vu, n); if (!(cv > 0)) continue;
        let e1 = [1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]; e1 = nrm(e1); const e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
        const l = sub(S, p), Lr = wt ? D.wetGGX(dot(l, e1), dot(l, e2), dot(l, n), dot(vu, e1), dot(vu, e2), dot(vu, n), wt.a, wt.b, wt.beck) : D.wetGGX(dot(l, e1), dot(l, e2), dot(l, n), dot(vu, e1), dot(vu, e2), dot(vu, n));
        if (!(Lr > 0)) continue;
        const rc = toCar(vu.map((x) => -x)); if (!(rc[0] > 0)) continue;
        const dA = ds * dof * Math.hypot(1, f.grade, f.bank);   // area element on the surface (approx.)
        const val = 1000 * Lr * w * rc[0] * dA * cv / (r * r); if (val < 1e-9 * 1000) continue;
        if (T.blocked(A, eyeW, p.map((x, i) => x + 0.05 * n[i]))) continue;
        Eb += val;
      }
      streakRows.push({ dist, sL, ribbon: +Es.toExponential(3), brute: +Eb.toExponential(3), ratio: Eb > 0 ? +(Es / Eb).toFixed(3) : null, ms: +ms.toFixed(2) });
    }
  }
}
if (rows.length) {
  const ex = rows.filter((r) => r.exact), nonex = rows.filter((r) => !r.exact);
  const st = (v) => { v = v.filter((x) => x !== null).sort((a, b) => a - b); return v.length ? { med: v[v.length >> 1], p90: v[Math.floor(v.length * 0.9)], max: v[v.length - 1], n: v.length } : { n: 0 }; };
  console.log('MIRROR', JSON.stringify({ cases: rows.length, exact: ex.length, newErr: st(ex.map((r) => r.eNew)), oldErr: st(ex.map((r) => r.eOld)), newMissedExact: ex.filter((r) => r.eNew === null).length,
    newEmitsWithoutExact: nonex.filter((r) => r.eNew !== null).length, oldEmitsWithoutExact: nonex.filter((r) => r.eOld !== null).length }));
  const bad = rows.filter((r) => (r.exact && (r.eNew === null || r.eNew > 0.2)) || (!r.exact && r.eNew !== null)); if (bad.length) console.log('MISMATCH', bad.slice(0, 12).map((r) => JSON.stringify(r)).join('\n'));
}
if (streakRows.length) { console.log(streakRows.map((r) => JSON.stringify(r)).join('\n')); }
