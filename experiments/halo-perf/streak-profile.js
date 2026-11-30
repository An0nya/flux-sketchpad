const RF = require('../../tests/load.js').load(), D = RF.Drive, e = 1.2;
for (const [Dl, h] of [[20, 8], [40, 8], [100, 8], [40, 3]]) {
  const xm = Dl * e / (h + e), rows = [];
  for (let x = 2; x <= Dl + 5; x += 0.25) {
    const g = D.wetGGX(Dl - x, 0, h, -x, 0, e), l = D.wetLobe(Dl - x, 0, h, -x / Math.hypot(x, e), 0, e / Math.hypot(x, e));
    rows.push({ x, dep: Math.atan2(e, x) * 180 / Math.PI, g, l });
  }
  const gm = Math.max(...rows.map(r => r.g)), lm = Math.max(...rows.map(r => r.l));
  const peak = (k, m) => rows.find(r => r[k] === m);
  const top = (k, m, f) => rows.filter(r => r[k] >= f * m).reduce((a, r) => r.x > a.x ? r : a);   // farthest point (nearest the horizon) still above f of peak
  const base = Math.atan2(e, Dl) * 180 / Math.PI, img = Math.atan2(h + e, Dl) * 180 / Math.PI;
  console.log(`lamp ${h} m up at ${Dl} m: pole base ${base.toFixed(2)} deg below horizon, mirror image ${img.toFixed(2)} deg (road point ${xm.toFixed(1)} m)`);
  for (const [k, m, n] of [['g', gm, 'GGX   '], ['l', lm, 'legacy']]) {
    const p = peak(k, m), t10 = top(k, m, 0.1), t01 = top(k, m, 0.01), at = (x) => rows.reduce((a, r) => Math.abs(r.x - x) < Math.abs(a.x - x) ? r : a);
    console.log(`  ${n} peak at ${p.dep.toFixed(2)} deg; top edge (10% of peak) ${t10.dep.toFixed(2)} deg, (1%) ${t01.dep.toFixed(2)} deg; at pole base ${(at(Dl - 0.5)[k] / m * 100).toFixed(2)}% of peak`);
  }
}
