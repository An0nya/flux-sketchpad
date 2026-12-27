/* TC: detailed trees that are off screen are not drawn (12-27, treeOnScreen in js/drive-three-treemesh.js). Forest road, frozen frames, looking ahead and turned aside:
   the picture must be identical with the skip off and on, the shadow maps must still get every tree, and it must actually skip some.
   node tests/regress/TC-tree-cull.js <port> */
const pw = require(process.env.PLAYWRIGHT || 'playwright'), port = process.argv[2] || 8746;
let bad = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + ' ' + JSON.stringify(d)); if (!c) bad++; };
(async () => {
  const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] }), p = await (await b.newContext({ viewport: { width: 1300, height: 800 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.route('**/js/drive-three.js*', async (r) => { const q = await r.fetch(); let t = await q.text(); const a = 'sharpOn = !!(objectDestination && p.canvas);'; if (t.split(a).length !== 2) throw Error('anchor'); t = t.replace(a, 'if(objectDestination)globalThis.__bd={renderer,gl,view:objectView,out:objectTarget,world,p,ss};' + a); await r.fulfill({ response: q, body: t }); });
  await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF && RF.UI && RF.UI.store && RF.DriveAnim, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    const s = (ms) => new Promise((q) => setTimeout(q, ms)), u = RF.UI, A = RF.DriveAnim._, V = A.V; for (let i = 0; i < 600 && (RF.SolverHost.loading() || u.solving); i++) await s(100); u.setMode('D'); for (let i = 0; i < 600 && !(u.spec && u.spec.ev && u.spec.full && !u.solving && u.run && u.run.ctx.done); i++) await s(100); u.setDisplay('drive'); for (let i = 0; i < 300 && !V.three; i++) await s(50);
    RF.DriveAnim.loadState(u, await (await fetch('samples/bench/phone-hills.json')).json(), (q, k, v) => V.setOwn(k, v)); await s(2500); V.setOwn('playing', false); V.setOwn('meshDetail', 'lod'); V.setOwn('treeDist', 140); const st = A.S(u), d0 = st.dist, out = [];
    for (let i = 0; i < 200 && !(V.three && globalThis.__bd && globalThis.__bd.view.casterList().some((c) => /^tree-.*-full-/.test(c.key))); i++) { A.frame(); await s(50); }
    for (const [add, fov] of [[0, 60], [300, 60], [700, 30], [1500, 60], [2200, 90]]) {
      V.setOwn('fov', fov); st.dist = st.total = d0 + add; for (let i = 0; i < 20; i++) { A.frame(); await s(15); }
      const { renderer, gl, view, out: T, world, p, ss } = globalThis.__bd, W = T.width, H = T.height;
      const one = (off) => { globalThis.SL_NO_TREECULL = off; view.update(p, world.objects, ss, world.A || p.A, world.rail, world.furn, world.wires); view.mask(false); renderer.resetState(); renderer.setRenderTarget(T); renderer.setClearColor(0, 0); renderer.render(view.scene, view.camera); const px = new Float32Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, px); renderer.resetState();
        return { px, cast: view.casterList().filter((c) => c.key.startsWith('tree-')).reduce((n, c) => n + c.count, 0), drawn: view.scene.children.filter((o) => o.visible && o.count && o.material.colorWrite === false && /texture\(pic/.test(o.material.fragmentShader)).reduce((n, o) => n + o.count, 0) }; };
      one(true); const a = one(true), c = one(false); let different = 0, lit = 0; for (let i = 0; i < a.px.length; i++) { if (a.px[i] !== c.px[i]) different++; if (a.px[i] > 0) lit++; } out.push({ add, fov, different, lit, shadowTrees: [a.cast, c.cast], drawn: [a.drawn, c.drawn] });
    } globalThis.SL_NO_TREECULL = undefined; return out; });
  ok('same picture, value for value', r.every((q) => q.different === 0 && q.lit > 1000), r); ok('every tree still casts', r.every((q) => q.shadowTrees[0] === q.shadowTrees[1] && q.shadowTrees[0] > 0), r.map((q) => q.shadowTrees)); ok('some trees are skipped', r.reduce((n, q) => n + q.drawn[0] - q.drawn[1], 0) >= 4, r.map((q) => q.drawn)); ok('no page errors', !errs.length, errs);
  await b.close(); console.log(bad ? bad + ' failed' : 'TC: all checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('[FAIL] ' + e.message.slice(0, 400)); process.exit(1); });
