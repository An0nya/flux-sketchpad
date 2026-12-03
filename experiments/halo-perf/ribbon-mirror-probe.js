const RF = require('/Users/anya/Projects/flux-hdr-spike/tests/load.js').load(), D = RF.Drive, T = RF.Touge;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(nrm(a), nrm(b))))) * 180 / Math.PI;
const Lw = 3.5, rows = [];
for (let dist = 200; dist < 200 + T.PERIOD; dist += 37) {
  const A = T.route(dist, Lw, true), a = T.attitude(dist, true, A), axes = [a.forward, a.left, a.up];
  const toCar = (p) => axes.map((v) => dot(p, v)), eyeW = [0, 1, 2].map((k) => axes[0][k] * -2 + axes[1][k] * 0.37 + axes[2][k] * 1.2);
  for (const sL of [25, 50, 90]) {
    const q = A.surface(sL, -Lw / 2 - 1.5), S = [q.p[0] + 0, q.p[1], q.p[2] + 8];   // lamp 8 m over the left verge
    // true mirror point: best specular alignment over the road band from the car to the lamp
    let best = -2, P = null, Pn = null;
    for (let s = 0.5; s <= sL + 5; s += 0.25) for (let off = -Lw / 2 - 1.5; off <= 1.5 * Lw + 1.5; off += 0.25) {
      const f = A.surface(s, off), p = f.p, h = nrm(nrm(sub(S, p)).map((v, i) => v + nrm(sub(eyeW, p))[i])), c = dot(h, f.normal); if (c > best) { best = c; P = p; Pn = [s, off]; } }
    const cOf = (s, off) => { const f = A.surface(s, off), p = f.p, h = nrm(nrm(sub(S, p)).map((v, i) => v + nrm(sub(eyeW, p))[i])); return [dot(h, f.normal), p]; };
    for (const st of [0.05, 0.01, 0.002]) { const [s0, o0] = Pn; for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) { const r = cOf(s0 + i * st, o0 + j * st); if (r[0] > best) { best = r[0]; P = r[1]; Pn = [s0 + i * st, o0 + j * st]; } } }
    const tru = toCar(sub(P, eyeW));
    const Sc = toCar(S), run = (plane) => D.glareSources([], [-2, 0.37, 1.2], [], { lights: [{ x: Sc[0], y: Sc[1], z: Sc[2], eyeCd: 1000, rgb: [1, 1, 1] }], wetVeil: true, wetness: 1, wetSheen: true, A, wetBouncePlane: plane }).reduce((m, r) => (!m || r[2] < m[2] ? r : m), null);
    const flat = run(false), cpuPl = run(true);
    // the GPU law (plane at the lamp's road contact, world frame): mirror S about that plane
    const f = A.frame(S[0], S[1]), sf = A.surface(f.s, f.off), C = [S[0], S[1], A.height(f.s, f.off)], dd = dot(sub(S, C), sf.normal), M = S.map((v, i) => v - 2 * dd * sf.normal[i]);
    const gpu = toCar(sub(M, eyeW));
    rows.push({ dist, sL, align: +(Math.acos(Math.min(1, best)) * 180 / Math.PI).toFixed(2), at: Pn, eFlat: flat ? +ang(flat.slice(0, 3), tru).toFixed(2) : null, eCpuPlane: cpuPl ? +ang(cpuPl.slice(0, 3), tru).toFixed(2) : null, eGpuLaw: +ang(gpu, tru).toFixed(2), lampH: +(q.p[2]).toFixed(1) });
  }
}
console.log(rows.map((r) => JSON.stringify(r)).join('\n'));
const st = (k) => { const v = rows.map((r) => r[k]).filter((x) => x !== null).sort((a, b) => a - b); return { med: v[v.length >> 1], p90: v[Math.floor(v.length * 0.9)], max: v[v.length - 1], n: v.length }; };
console.log('SUMMARY', JSON.stringify({ align: st('align'), flat: st('eFlat'), cpuPlane: st('eCpuPlane'), gpuLaw: st('eGpuLaw') }));
