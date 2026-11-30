// APSF (option apsfGlow): the table in js/apsf.js. node tests/apsf.mjs — exits 1 on any failure.
//  1. every row's net outward flux (2 pi int tab mu dmu over the full sphere, from the series) is 1, for each weather q and T.
//  2. shape follows the paper: wider with T (share within 20 deg falls), narrower with q (share within 20 deg rises).
//  3. the multiple-scatter weight: 0 at T = 0, rising, ~0.26 at T = 1, ~0.91 at T = 4.
//  4. no negative values in the tables.
import { apsfSeries, apsfNetFlux, apsfTable, apsfWeight, APSF_NU, APSF_NV } from '../js/apsf.js';
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!c) fails++; };
const qs = [0.7, 0.75, 0.8, 0.9, 0.95];
for (const q of qs) for (const T of [1.1, 2, 5, 15]) {
  const n = 6000; let net = 0; for (let i = 0; i < n; i++) { const mu = -1 + (i + 0.5) * 2 / n; net += 2 * Math.PI * apsfSeries(q, T, mu) * mu * 2 / n; }
  ok(`q ${q} T ${T}: net flux / closed form = 1`, Math.abs(net / apsfNetFlux(q, T) - 1) < 5e-3, (net / apsfNetFlux(q, T)).toFixed(4));
}
const share20 = (q, T) => { const n = 4000; let a = 0, b = 0; for (let i = 0; i < n; i++) { const th = (i + 0.5) / n * Math.PI, w = Math.max(0, apsfSeries(q, T, Math.cos(th))) * Math.sin(th); a += w; if (th < 20 * Math.PI / 180) b += w; } return b / a; };
ok('wider with T (q 0.9: share within 20 deg at T 1.2 > T 4)', share20(0.9, 1.2) > share20(0.9, 4), share20(0.9, 1.2).toFixed(3) + ' > ' + share20(0.9, 4).toFixed(3));
ok('narrower with q (T 1.5: share within 20 deg at q 0.95 > q 0.7)', share20(0.95, 1.5) > share20(0.7, 1.5), share20(0.95, 1.5).toFixed(3) + ' > ' + share20(0.7, 1.5).toFixed(3));
ok('weight: 0 at T 0, 0.264 at T 1, 0.908 at T 4, rising', apsfWeight(0) === 0 && Math.abs(apsfWeight(1) - 0.2642) < 1e-3 && Math.abs(apsfWeight(4) - 0.9084) < 1e-3 && apsfWeight(2) > apsfWeight(1.5));
for (const q of qs) { const t = apsfTable(q); let neg = 0, nan = 0; for (let i = 0; i < t.data.length; i += 4) { if (t.data[i] < 0) neg++; if (!Number.isFinite(t.data[i])) nan++; } ok(`table q ${q}: ${APSF_NU}x${APSF_NV}, no negative or non-finite values`, neg === 0 && nan === 0 && t.data.length === APSF_NU * APSF_NV * 4, `neg ${neg} nan ${nan}`); }
const t9 = apsfTable(0.9); console.log('DATA q 0.9 rows T=1.05 / ~2 / 20, angles 0 / 10 / 30 / 60 / 90 deg: ' + [0, 13, APSF_NV - 1].map((v) => [0, 7, 21, 42, 63].map((u) => t9.data[4 * (v * APSF_NU + u)].toFixed(3)).join(' ')).join(' | '));
console.log(fails ? 'apsf: ' + fails + ' FAILED' : 'all apsf checks passed');
process.exit(fails ? 1 : 0);
