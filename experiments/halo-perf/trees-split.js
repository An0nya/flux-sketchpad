// Trees: count vs pixels. Forest bench save + bench PROFILE, headless Metal, uncapped real frames.
// node trees-measure.js <port> <outdir>   env CW/CH (default 1600x900)
// Per variant: real frame ms, objects-stage share, tree counts, and object overdraw (proxy layers = pixels that ran a trace,
// hit layers = fragments that ran the full lighting; counted with depth test off, so it is every shade() call).
const fs = require('fs'), path = require('path'), pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +(process.argv[2] || 8991), OUT = process.argv[3] || '.', CW = +(process.env.CW || 1600), CH = +(process.env.CH || 900);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VARIANTS = [
  ['baseline', {}, null],
  ['trees off', { veg: false }, null],
  ['near trees 64', {}, 64],
  ['near trees 32', {}, 32],
  ['near trees 0 (all cards)', {}, 0],
  ['leafy off', { leafyFoliage: false }, null],
  ['models off (lollipop body)', { detailedModels: false }, null],
  ['headlamps off', { trafficBeams: false }, null],
  ['headlamps off + trees off', { trafficBeams: false, veg: false }, null],
  ['baseline again', {}, null],
];
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  const log = fs.createWriteStream(path.join(OUT, 'rows.jsonl'), { flags: 'a' });
  try {
    const page = await (await b.newContext({ viewport: { width: 1900, height: 1100 } })).newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.UI?.loadScene && window.RF?.DriveAnim && window.RF?.DriveBench, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries({ gpuRenderer: true, debugTimings: true, gpuStages: true })) V.setOwn(k, v); });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await page.evaluate(([w, h]) => { const p = RF.DriveAnim._.V.canvas.parentElement; for (const el of [p, p.closest('.canvas-wrap, .dp-stage')].filter(Boolean)) { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.flex = 'none'; } dispatchEvent(new Event('resize')); }, [CW, CH]);
    await sleep(2000);
    // capture the object scene: same module URL = same three.js instance as the renderer
    await page.evaluate(async () => {
      const T = await import('/vendor/three/three.module.min.js'); window.__T = T;
      // three.js defines render() per instance, so hook Object3D.onBeforeRender (called with renderer, scene, camera)
      T.Object3D.prototype.onBeforeRender = function (renderer, scene, camera) {
        if (this.isInstancedMesh && this.material && this.material.uniforms && this.material.uniforms.maskMode && this.material.uniforms.treeCard !== undefined && /if\(maskMode>0\)\{/.test(this.material.fragmentShader) && /shade\(/.test(this.material.fragmentShader)) { if (window.__objScene && window.__objScene !== scene) window.__multi = (window.__multi || 0) + 1; window.__objScene = scene; window.__objCam = camera; window.__renderer = renderer; }
      };
    });
    const load = await page.evaluate(async () => {
      const r = await fetch('/samples/bench/forest.json', { cache: 'no-cache' }), d = await r.json(), V = RF.DriveAnim._.V;
      d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE);
      return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v));
    });
    console.log('load:', load); await sleep(4000);
    const size = await page.evaluate(() => [RF.DriveAnim._.V.canvas.width, RF.DriveAnim._.V.canvas.height]);
    console.log('canvas', size, 'objScene', await page.evaluate(() => !!window.__objScene), 'multi', await page.evaluate(() => window.__multi || 0));

    const SPLIT = [['baseline', {}, null], ['trees off', { veg: false }, null], ['near trees 0 (all cards)', {}, 0], ['leafy off', { leafyFoliage: false }, null], ['baseline again', {}, null]];
    for (const [name, ch, treeCount] of SPLIT) {
      const row = await page.evaluate(async ([ch, treeCount]) => {
        const A = RF.DriveAnim._, V = A.V, D = RF.Drive, undo = Object.fromEntries(Object.keys(ch).map((k) => [k, V.ui.dvOpts[k]])), tc0 = D.Models.TREE_COUNT;
        for (const [k, v] of Object.entries(ch)) V.setOwn(k, v); if (treeCount !== null) D.Models.TREE_COUNT = treeCount;
        await new Promise((r) => setTimeout(r, 1500)); A.frame(); A.frame();
        const sc = window.__objScene, cam = window.__objCam, R = window.__renderer, T = window.__T, gl = R.getContext();
        const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
        const W = V.canvas.width, H = V.canvas.height, rt = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType, depthBuffer: true }), prev = R.getRenderTarget();
        const meshes = sc.children.filter((c) => c.isInstancedMesh && c.count), saved = [];
        const setMode = (mode) => {
          for (const [c, m0, m] of saved.splice(0)) { c.material = m0; m.dispose(); }
          for (const c of meshes) c.material.uniforms.maskMode.value = mode === 'hit' ? 1 : 0;
          if (mode === 'entry') for (const c of meshes) { const m0 = c.material, m = m0.clone(); m.fragmentShader = m0.fragmentShader.replace(/void main\(\)\s*\{/, 'void main(){gl_FragColor=vec4(1.0/255.0,0,0,1);return;'); m.needsUpdate = true; saved.push([c, m0, m]); c.material = m; }
        };
        const timeIt = async (reps) => {
          R.setRenderTarget(rt); R.clear(); R.render(sc, cam); gl.finish();   // compile + warm
          if (ext) {
            const q = gl.createQuery(); R.setRenderTarget(rt); gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
            for (let i = 0; i < reps; i++) { R.clear(); R.render(sc, cam); } gl.endQuery(ext.TIME_ELAPSED_EXT); gl.flush();
            for (let i = 0; i < 400; i++) { await new Promise((r) => setTimeout(r, 10)); if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) { const dis = gl.getParameter(ext.GPU_DISJOINT_EXT), v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 / reps; gl.deleteQuery(q); return dis ? null : v; } }
            return null;
          }
          const px = new Uint8Array(4), t0 = performance.now(); R.setRenderTarget(rt);
          for (let i = 0; i < reps; i++) { R.clear(); R.render(sc, cam); } gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - t0) / reps;
        };
        const out = { timer: !!ext, ms: {} };
        try {
          for (let round = 0; round < 3; round++) for (const mode of ['full', 'hit', 'entry']) { setMode(mode); const v = await timeIt(20); (out.ms[mode] = out.ms[mode] || []).push(v); }
        } finally { setMode('full'); for (const c of meshes) c.material.uniforms.maskMode.value = 0; R.setRenderTarget(prev); rt.dispose(); D.Models.TREE_COUNT = tc0; for (const [k, v] of Object.entries(undo)) V.setOwn(k, v); }
        for (const k of Object.keys(out.ms)) { const a = out.ms[k].filter((x) => x !== null).sort((x, y) => x - y); out.ms[k] = { med: a.length ? +a[Math.floor(a.length / 2)].toFixed(3) : null, all: out.ms[k].map((x) => x === null ? null : +x.toFixed(3)) }; }
        out.meshes = meshes.length; out.instances = meshes.reduce((n, c) => n + c.count, 0); return out;
      }, [ch, treeCount]);
      row.variant = name; log.write(JSON.stringify({ kind: 'split', ...row }) + '\n');
      console.log(name.padEnd(26), 'timer', row.timer, 'full', row.ms.full.med, 'stop-after-hit', row.ms.hit.med, 'stop-at-entry', row.ms.entry.med, '| all', JSON.stringify(row.ms), 'inst', row.instances);
      await page.evaluate(async ([ch]) => { const V = RF.DriveAnim._.V; RF.Drive.Models.TREE_COUNT = 128; const d = await (await fetch('/samples/bench/forest.json')).json(); d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE); for (const k of Object.keys(ch)) V.setOwn(k, d.options[k]); await new Promise((r) => setTimeout(r, 800)); }, [ch]);
    }
    if (errs.length) console.log('page errors:', errs.slice(0, 3).join(' | '));
  } finally { log.end(); await b.close(); }
})();
