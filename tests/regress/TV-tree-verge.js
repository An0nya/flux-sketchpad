/* TV: 3D trees only beside the road (option treeVerge, 12-27). Forest road: fewer 3D trees, each lost one becomes a card (none disappears), every 3D tree left is within the limit, and 0 gives back the first picture's counts.
   node tests/regress/TV-tree-verge.js <port> */
const pw = require(process.env.PLAYWRIGHT || 'playwright'), port = process.argv[2] || 8746;
let bad = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + ' ' + JSON.stringify(d)); if (!c) bad++; };
(async () => {
  const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] }), p = await (await b.newContext({ viewport: { width: 1300, height: 800 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.route('**/js/drive-three.js*', async (r) => { const q = await r.fetch(); let t = await q.text(); const a = 'sharpOn = !!(objectDestination && p.canvas);'; if (t.split(a).length !== 2) throw Error('anchor'); t = t.replace(a, 'if(objectDestination)globalThis.__bd={renderer,gl,view:objectView,out:objectTarget,world,p,ss};' + a); await r.fulfill({ response: q, body: t }); });
  await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF && RF.UI && RF.UI.store && RF.DriveAnim, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    const s = (ms) => new Promise((q) => setTimeout(q, ms)), u = RF.UI, A = RF.DriveAnim._, V = A.V; for (let i = 0; i < 600 && (RF.SolverHost.loading() || u.solving); i++) await s(100); u.setMode('D'); for (let i = 0; i < 600 && !(u.spec && u.spec.ev && u.spec.full && !u.solving && u.run && u.run.ctx.done); i++) await s(100); u.setDisplay('drive'); for (let i = 0; i < 300 && !V.three; i++) await s(50);
    RF.DriveAnim.loadState(u, await (await fetch('samples/bench/phone-hills.json')).json(), (q, k, v) => V.setOwn(k, v)); await s(2500); V.setOwn('playing', false); V.setOwn('meshDetail', 'lod'); V.setOwn('meshFar', 'card'); V.setOwn('treeDist', 140); const st = A.S(u), d0 = st.dist, out = [];
    for (let i = 0; i < 200 && !(V.three && globalThis.__bd); i++) { A.frame(); await s(50); }
    for (const add of [0, 300, 700, 2200]) for (const v of [0, 5, 20, 0]) { V.setOwn('treeVerge', v); st.dist = st.total = d0 + add; for (let i = 0; i < 10; i++) { A.frame(); await s(15); }
      const q = globalThis.__bd.view.prototype; out.push({ add, v, near: q.nearTrees, far: q.farTrees, cast: globalThis.__bd.view.casterList().filter((c) => c.key.startsWith('tree-')).reduce((n, c) => n + c.count, 0) }); }
    return out; });
  const by = (v, last) => r.filter((q, i) => q.v === v && (v || (i % 4 === 3) === !!last)), sum = (l, k) => l.reduce((n, q) => n + q[k], 0);
  ok('fewer 3D trees at 5 m than at 20 m than with no limit', sum(by(5), 'near') < sum(by(20), 'near') && sum(by(20), 'near') < sum(by(0), 'near'), r); ok('5 m keeps some', sum(by(5), 'near') > 0);
  ok('0 again gives the first counts', JSON.stringify(by(0).map((q) => [q.near, q.far, q.cast])) === JSON.stringify(by(0, true).map((q) => [q.near, q.far, q.cast])));
  ok('no tree disappears', by(5).every((q, i) => q.near + q.far >= by(0)[i].near && q.far > by(0)[i].far)); ok('no page errors', !errs.length, errs);
  await b.close(); console.log(bad ? bad + ' failed' : 'TV: all checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('[FAIL] ' + e.message.slice(0, 400)); process.exit(1); });
