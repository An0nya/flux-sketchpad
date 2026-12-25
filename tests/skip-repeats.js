// skipRepeats (js/drive-three.js): an array uniform is left out only when the program already holds exactly those values. A fake GL that keeps every program's values the way WebGL does is
// driven with and without the skipping; what each draw would read must be the same.
'use strict';
const path = require('path'); globalThis.RF = globalThis.RF || require('./load.js').load(); let bad = 0;
const ok = (n, c, d) => { console.log((c ? '[ok] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) bad++; };
(async () => {
  const { skipRepeats } = await import('file://' + path.join(__dirname, '..', 'js', 'drive-three.js'));
  const fake = () => { let cur = null; const G = { calls: 0, createProgram: () => ({ v: {}, gen: 0 }), linkProgram(p) { p.v = {}; p.gen++; }, useProgram(p) { cur = p; }, getUniformLocation: (p, name) => (name === 'absent' ? null : { p, name, gen: p.gen }), read: (p) => JSON.stringify(p.v) };
    for (const k of ['uniform1fv', 'uniform2fv', 'uniform3fv', 'uniform4fv']) G[k] = (loc, data, off = 0, len = 0) => { G.calls++; if (!loc || loc.p !== cur || loc.gen !== cur.gen) return; const a = Array.from(data).slice(off, len ? off + len : undefined), h = cur.v[loc.name] = cur.v[loc.name] || []; a.forEach((x, i) => { h[i] = x; }); }; return G; };   // a shorter array leaves the rest as it was
  const R = RF.Drive.rng(5), A = fake(), B = fake(); skipRepeats(B); const pa = [0, 1, 2].map(() => A.createProgram()), pb = [0, 1, 2].map(() => B.createProgram()); let same = true, draws = 0;
  const pools = [0, 1, 2, 3].map(() => new Float32Array(16)); pools[3] = new Float32Array(8);
  for (let i = 0; i < 6000; i++) {
    const k = Math.floor(R() * 3), name = ['a', 'b', 'absent'][Math.floor(R() * 2.2)], src = pools[R() < .85 ? (k + (name === 'b' ? 1 : 0)) % 4 : Math.floor(R() * 4)], what = R(); if (R() < .15) src[Math.floor(R() * src.length)] = Math.floor(R() * 3); if (R() < .01) src[0] = NaN;
    for (const [G, P] of [[A, pa], [B, pb]]) { G.useProgram(P[k]); if (what < .01) G.linkProgram(P[k]); const loc = G.getUniformLocation(P[k], name); if (what > .97) G.uniform4fv(loc, src, 4, 4); else if (what > .9) G.uniform4fv(loc, Array.from(src)); else G.uniform4fv(loc, src); }
    draws++; if (A.read(pa[k]) !== B.read(pb[k])) { same = false; break; }
  }
  ok('every draw reads the same values as without skipping (relinks, other lengths, NaN, new location objects)', same, { draws }); ok('repeats really are left out', B.calls < .75 * A.calls, { sent: B.calls, of: A.calls });
  { const G = fake(); skipRepeats(G); const p = G.createProgram(); G.useProgram(p); const l = G.getUniformLocation(p, 'a'), v = new Float32Array(16); G.uniform4fv(l, v); G.uniform4fv(l, v); const n = G.calls; globalThis.SL_RESEND = true; G.uniform4fv(l, v); delete globalThis.SL_RESEND; ok('SL_RESEND sends everything', n === 1 && G.calls === 2); v[3] = 1; G.uniform4fv(l, v); ok('a change inside the same array is sent (the copy is ours)', G.calls === 3 && p.v.a[3] === 1); G.uniform4fv(l, v.subarray(0, 4)); G.uniform4fv(l, v); ok('short arrays always go through', G.calls === 5); }
  console.log(bad ? bad + ' FAILED' : 'all skip-repeats checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
