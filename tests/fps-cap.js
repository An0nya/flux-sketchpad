// FRAME CAP (option fpsCap, 12-28): which screen refreshes are drawn, and how the picture size follows the cap. Node tests/fps-cap.js
const D = require('./load.js').load().DriveAnim; let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? '[PASS] ' : '[FAIL] ') + n + (x === undefined ? '' : '  - ' + x)); };
ok('off, unset and nonsense: no cap', [undefined, 'off', 0, 'x', 25].every((v) => D.capOf({ fpsCap: v }) === 0) && D.capOf({ fpsCap: '30' }) === 30);
const fps = (cap, hz) => Math.round(1000 / D.capGap(cap, 1000 / hz));
ok('even on common screens, never more than an eighth over the cap', [[60, 120, 60], [40, 120, 40], [30, 120, 30], [60, 60, 60], [40, 60, 30], [30, 60, 30], [60, 90, 45], [60, 144, 48], [30, 100, 33]].every(([c, h, f]) => fps(c, h) === f), [[40, 60], [60, 90], [60, 144]].map((q) => q.join(' on ') + ' Hz = ' + fps(...q)).join(', '));
ok('the refresh is read from the short gaps, not the heavy frames', Math.abs(D.refreshOf([8.3, 8.4, 25, 8.3, 8.3, 16.7, 8.4, 8.3, 25, 8.3]) - 8.3) < .1 && D.refreshOf([8.3]) === 0);
// a device: ms(scale) = what a frame takes; drawn on the cap's beat or late
const run = (ms, secs, s, opt) => { const T = 1000 / 30; let t = 0, seen = []; while (t < secs * 1000) { const f = Math.max(T, ms(s ? s.scale : 1)); s = D.resolutionStep(s, f, Object.assign({ enabled: true, capped: true, target: T, work: 8, floor: 340 / 640 }, opt)); t += f; if (seen[seen.length - 1] !== s.scale) seen.push(s.scale); } return { s, seen }; };
{ const r = run((k) => 60 * k * k, 20); ok('too slow for the cap: shrinks until it holds', r.s.scale === .7, r.seen.join(' > ')); }
{ const r = run((k) => 400 * k * k, 30); ok('never under about 360 wide', r.s.scale * 640 >= 340, r.seen.join(' > ')); }
{ const r = run(() => 50, 50); ok('shrinking that brings no speed is undone and left alone', r.s.scale === 1 && r.seen.length <= 3, r.seen.join(' > ')); }
{ const a = run((k) => 60 * k * k, 20), b = run(() => 20, 60, a.s); ok('when the load goes, the size comes back', b.s.scale === 1, b.seen.join(' > ')); }
{ const a = run((k) => 60 * k * k, 300); let n = 0; for (let i = 1; i < a.seen.length; i++) if (a.seen[i] > a.seen[i - 1]) n++; ok('a load that stays: tries to grow stay rare', n <= 6, n + ' in 5 minutes'); }
ok('without a cap nothing changes: at 0.8 of the target it never grows back', (() => { let s = D.resolutionState(); for (let i = 0; i < 60; i++) s = D.resolutionStep(s, 60, { enabled: true, target: 33 }); const k = s.scale; for (let i = 0; i < 3000; i++) s = D.resolutionStep(s, 27, { enabled: true, target: 33 }); return k < 1 && s.scale === k; })());
console.log(bad ? bad + ' failed' : 'all pass'); process.exit(bad ? 1 : 0);
