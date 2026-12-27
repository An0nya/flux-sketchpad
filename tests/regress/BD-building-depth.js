/* BD: the buildings' own depth is drawn first so hidden walls are not lit (12-27, objects.buildingDepth). In one frozen frame of the foggy city:
   1. the pass is used, 2. the picture is identical to the draw without it, 3. it really leaves only the nearest wall: control, a depth pass
   pulled 1 m nearer must change the picture (so the comparison can see a wrong depth).
   node tests/regress/BD-building-depth.js <port> */
const pw = require(process.env.PLAYWRIGHT || 'playwright'), port = process.argv[2] || 8746;
let bad = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + ' ' + JSON.stringify(d)); if (!c) bad++; };
(async () => {
  const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] }), p = await (await b.newContext({ viewport: { width: 1300, height: 800 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.route('**/js/drive-three.js*', async (r) => { const q = await r.fetch(); let t = await q.text(); const a = 'sharpOn = !!(objectDestination && p.canvas);'; if (t.split(a).length !== 2) throw Error('anchor'); t = t.replace(a, 'if(objectDestination)globalThis.__bd={renderer,gl,view:objectView,out:objectTarget,terrain:target};' + a); await r.fulfill({ response: q, body: t }); });
  await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF && RF.UI && RF.UI.store && RF.DriveAnim, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    const s = (ms) => new Promise((q) => setTimeout(q, ms)), u = RF.UI, A = RF.DriveAnim._, V = A.V; for (let i = 0; i < 600 && (RF.SolverHost.loading() || u.solving); i++) await s(100); u.setMode('D'); for (let i = 0; i < 600 && !(u.spec && u.spec.ev && u.spec.full && !u.solving && u.run && u.run.ctx.done); i++) await s(100); u.setDisplay('drive'); for (let i = 0; i < 300 && !V.three; i++) await s(50);
    RF.DriveAnim.loadState(u, await (await fetch('samples/bench/phone-drive.json')).json(), (q, k, v) => V.setOwn(k, v)); await s(2500); V.setOwn('playing', false); V.setOwn('res', 640); const st = A.S(u), d0 = st.dist, out = [];
    for (const [add, fine] of [[0, '1'], [400, '1'], [900, '1'], [400, '2']]) { V.setOwn('samples', fine);
      st.dist = st.total = d0 + add; for (let i = 0; i < 20; i++) { A.frame(); await s(15); }
      const { renderer, gl, view, out: T, terrain } = globalThis.__bd, W = T.width, H = T.height, pd = view.scene.children.find((o) => o.material && o.material.uniforms && o.material.uniforms.passDepth).material.uniforms.passDepth;
      const draw = (mode) => { renderer.resetState(); pd.value = terrain.depthTexture; let used = null; if (mode) used = view.buildingDepth(renderer, terrain.depthTexture, W, H); if (used) pd.value = used;
        const moved = []; if (mode === 2) for (const o of view.scene.children) if (o.geometry && o.geometry.attributes.aW && o.material.fragmentShader.includes('+0.000002)discard')) { const m = o.material, c = m.clone(); c.uniforms = m.uniforms; c.fragmentShader = m.fragmentShader.replace('+0.000002)discard', '-0.0002)discard'); o.material = c; moved.push([o, m]); }
        renderer.setRenderTarget(T); renderer.setClearColor(0, 0); renderer.render(view.scene, view.camera); pd.value = terrain.depthTexture; for (const [o, m] of moved) { o.material.dispose(); o.material = m; } const px = new Float32Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, px); return [px, !!used]; };
      draw(0); const [x] = draw(0), [y, used] = draw(1), [z] = draw(2); const diff = (a, c) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== c[i] || a[i + 1] !== c[i + 1] || a[i + 2] !== c[i + 2] || a[i + 3] !== c[i + 3]) n++; return n; };
      let lit = 0; for (let i = 3; i < x.length; i += 4) if (x[i] > 0) lit++; out.push({ add, fine, size: W, used, objectPixels: lit, different: diff(x, y), control: diff(x, z) }); renderer.resetState();
    } return out; });
  ok('buildings are drawn and the pass is used', r.every((q) => q.used && q.objectPixels > 1000), r); ok('same picture, pixel for pixel', r.every((q) => q.different === 0), r.map((q) => q.different)); ok('control: a depth 1 m off changes it', r.every((q) => q.control > 500), r.map((q) => q.control)); ok('one of them supersampled', new Set(r.map((q) => q.size)).size === 2, r.map((q) => q.size)); ok('no page errors', !errs.length, errs);
  await b.close(); console.log(bad ? bad + ' failed' : 'BD: all checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('[FAIL] ' + e.message.slice(0, 400)); process.exit(1); });
