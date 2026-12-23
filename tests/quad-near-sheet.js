// Quad near sheet: a quad patch is hit only on the sheet the renderer draws (localSag: the height nearest its plane).
// node tests/quad-near-sheet.js — exits 1 on failure.
// The case: an ellipsoid bowl cut almost to its widest point, as two half-disc quads, against the same bowl as one rev
// conic.  Cut that deep, the far sheet of the ellipsoid lies inside the quad's depth slab (2 x corner depth), so before
// the near-sheet test rays struck a mirror that was never drawn (+14 % hits from the source, split-bowl probe 2026-12-16).
const RF = require('./load.js').load(), G = RF.Geo;
let fails = 0; const ok = (name, cond, detail) => { console.log((cond ? '[PASS] ' : '[FAIL] ') + name + (detail ? '  — ' + detail : '')); if (!cond) fails++; };

const zv = -15, R = 25.90909090909091, k = -0.5289256198347108;     // prolate ellipsoid, vertex 15 mm behind the source
const widest = R / Math.sqrt(1 + k), r1 = 0.999 * widest;
const optics = { interaction: 'reflect', reflectivity: 0.9 };
const rev = [{ type: 'rev', id: 'refl', O: [0, 0, 0], W: [1, 0, 0], ref: [0, 1, 0], seg: { kind: 'conic', zv, R, k, r0: 0.001, r1 }, front: -1, optics }];
function half(top, n = 128) {
  const s = G.conicSag(R, k, r1), pts = [];
  for (let i = 0; i <= n; i++) { const a = (top ? 0 : Math.PI) + Math.PI * i / n; pts.push([zv + s, r1 * Math.cos(a), r1 * Math.sin(a)]); }
  return { type: 'quad', id: top ? 'top' : 'bot', P: [zv, 0, 0], n: [1, 0, 0], ref: [0, 1, 0], quadric: { A: [1, 1, 1 + k, 0, 0, 0], b: [0, 0, -2 * R] }, clip: { kind: 'poly', pts3: pts }, front: 1, optics };
}
const A = G.compile(rev), B = G.compile([half(true), half(false)]);
function nearest(C, o, d) {
  let best = Infinity, who = -1;
  for (let i = 0; i < C.n; i++) { const t = G.intersect(C.D, C.poly, i, o[0], o[1], o[2], d[0], d[1], d[2], 1e-9, Infinity); if (t > 0 && t < best) { best = t; who = i; } }
  return { t: best, who };
}
let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const dir = () => { const z = 2 * rnd() - 1, a = 2 * Math.PI * rnd(), s = Math.sqrt(1 - z * z); return [z, s * Math.cos(a), s * Math.sin(a)]; };

// Control: the scene must actually put the far sheet inside the slab, or this test proves nothing.
{
  const o = 0, slab = B.D[o + 27], depth = G.conicSag(R, k, r1);
  // on the axis the quadric's heights are 0 (vertex) and 2R/(1+k); in the slab means the far one is in play near the rim
  let inSlab = 0;
  for (let i = 0; i < 2000; i++) {
    const rr = r1 * Math.sqrt(rnd()), a = Math.PI * rnd(), x = rr * Math.cos(a), y = rr * Math.sin(a);
    const roots = RF.U.quadRoots(1 + k, -2 * R, x * x + y * y);      // z heights of the ellipsoid above (x, y)
    if (roots.length === 2 && Math.max(...roots.map(Math.abs)) <= slab) inSlab++;
  }
  ok('control: the deep cut puts the far sheet inside the depth slab', inSlab > 0, 'cut depth ' + depth.toFixed(1) + ' mm, slab ' + slab.toFixed(1) + ' mm, far sheet in slab at ' + inSlab + ' / 2000 sample points');
}

// Every quad hit lies on the near sheet: its height is the root localSag would pick.
for (const [label, origin] of [['from the source', () => [0, 0, 0]], ['from anywhere in a 120 mm box', () => [120 * rnd() - 60, 120 * rnd() - 60, 120 * rnd() - 60]]]) {
  let hitsA = 0, hitsB = 0, extra = 0, lost = 0, far = 0, worst = 0; const N = 100000;
  for (let i = 0; i < N; i++) {
    const o = origin(), d = dir(), a = nearest(A, o, d), b = nearest(B, o, d);
    if (a.who >= 0) hitsA++;
    if (b.who >= 0) {
      hitsB++;
      if (a.who < 0) extra++; else worst = Math.max(worst, Math.abs(a.t - b.t));
      const p = [o[0] + b.t * d[0], o[1] + b.t * d[1], o[2] + b.t * d[2]];   // local frame: P = (zv,0,0), n = x, ref = y
      const X = p[1], Y = p[2], Z = p[0] - zv;
      const roots = RF.U.quadRoots(1 + k, -2 * R, X * X + Y * Y);
      const near = roots.reduce((m, t) => (Math.abs(t) < Math.abs(m) ? t : m), Infinity);
      if (Math.abs(Z - near) > 1e-6) far++;
    } else if (a.who >= 0) lost++;
  }
  ok('quads match the rev bowl ' + label + ': no far-sheet hits, no phantom extras',
    far === 0 && extra === 0 && lost <= N * 5e-4,
    'rev ' + hitsA + ', quads ' + hitsB + ', extra ' + extra + ', far-sheet ' + far + ', lost at the seam ' + lost + ' (≤ ' + N * 5e-4 + ')');
}

// A shallow cut never had the problem: same answer, so the near-sheet test changes nothing there.
{
  const C = G.compile([Object.assign(half(true), { clip: { kind: 'disc', r: 20 } })]);
  let n = 0, t0 = 0;
  for (let i = 0; i < 20000; i++) { const d = dir(), h = nearest(C, [0, 0, 0], d); if (h.who >= 0) { n++; t0 += h.t; } }
  ok('shallow disc cut still hit', n > 0, n + ' hits, mean t ' + (t0 / Math.max(1, n)).toFixed(3) + ' mm');
}

console.log(fails ? fails + ' FAILED' : 'all quad near-sheet checks passed');
process.exit(fails ? 1 : 0);
