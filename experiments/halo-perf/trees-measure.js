// Trees: count vs pixels. Forest bench save + bench PROFILE, headless Metal, uncapped real frames.
// node trees-measure.js <port> <outdir>   env CW/CH (default 1600x900)
// Per variant: real frame ms, objects-stage share, tree counts, and object overdraw (proxy layers = pixels that ran a trace,
// hit layers = fragments that ran the full lighting; counted with depth test off, so it is every shade() call).
const fs = require('fs'), path = require('path'), pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +(process.argv[2] || 8991), OUT = process.argv[3] || '.', CW = +(process.env.CW || 1600), CH = +(process.env.CH || 900);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VARIANTS = process.env.VARIANTS ? JSON.parse(process.env.VARIANTS) : [   // env VARIANTS = [[name, optionChanges, nearTreeCount|null], ...]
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
        if (this.isInstancedMesh && this.material && this.material.uniforms && this.material.uniforms.maskMode && this.material.uniforms.treeCard !== undefined && /screen=mix\(aBounds/.test(this.material.vertexShader) && /if\(maskMode>0\)\{/.test(this.material.fragmentShader) && /shade\(/.test(this.material.fragmentShader)) { if (window.__objScene && window.__objScene !== scene) window.__multi = (window.__multi || 0) + 1; window.__objScene = scene; window.__objCam = camera; window.__renderer = renderer; }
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
    for (const [name, ch, treeCount] of VARIANTS) {
      const row = await page.evaluate(async ([ch, treeCount]) => {
        const A = RF.DriveAnim._, V = A.V, D = RF.Drive, undo = Object.fromEntries(Object.keys(ch).map((k) => [k, V.ui.dvOpts[k]]));
        const tc0 = D.Models.TREE_COUNT;
        for (const [k, v] of Object.entries(ch)) V.setOwn(k, v); if (treeCount !== null) D.Models.TREE_COUNT = treeCount;
        await new Promise((r) => setTimeout(r, 1500)); A.frame();
        try {
          const ring = await A.timeFrame(28, 4, { real: 60, realWarm: 12 });
          const st = {}; if (ring && ring.length) for (const q of ring) for (const n of q.order) st[n] = (st[n] || 0) + q.ms[n] / ring.length;
          A.frame();
          const ms = V.three.modelState(), sc = window.__objScene, R = window.__renderer, T = window.__T;
          let instances = 0, meshes = 0; for (const c of sc.children) if (c.isInstancedMesh && c.count) { instances += c.count; meshes++; }
          // overdraw: two counts, additive, depth test off
          const W = V.canvas.width, H = V.canvas.height, rt = new T.WebGLRenderTarget(W, H), prev = R.getRenderTarget(), saved = [];
          const count = (mode) => {
            for (const c of sc.children) if (c.isInstancedMesh && c.count) {
              const m0 = c.material, m = m0.clone();
              m.fragmentShader = mode === 'proxy' ? m0.fragmentShader.replace(/void main\(\)\s*\{/, 'void main(){gl_FragColor=vec4(1.0/255.0,0,0,1);return;') : m0.fragmentShader.replace('if(maskMode>0){', 'if(maskMode>0){gl_FragColor=vec4(1.0/255.0,0,0,1);return;');
              if (mode === 'hit') m.uniforms.maskMode.value = 1;
              m.depthTest = false; m.depthWrite = false; m.transparent = true; m.blending = T.CustomBlending; m.blendEquation = T.AddEquation; m.blendSrc = T.OneFactor; m.blendDst = T.OneFactor;
              m.needsUpdate = true; saved.push([c, m0, m]); c.material = m;
            }
            const cc = new T.Color(), ca = R.getClearAlpha(); R.getClearColor(cc);
            R.setRenderTarget(rt); R.setClearColor(0, 0); R.clear(); R.render(sc, window.__objCam);
            const px = new Uint8Array(W * H * 4); R.readRenderTargetPixels(rt, 0, 0, W, H, px); R.setRenderTarget(prev); R.setClearColor(cc, ca);
            for (const [c, m0, m] of saved.splice(0)) { c.material = m0; m.dispose(); }
            const hist = new Array(9).fill(0); let cov = 0, sum = 0, max = 0;
            for (let i = 0; i < W * H; i++) { const v = px[i * 4]; if (!v) continue; cov++; sum += v; if (v > max) max = v; hist[Math.min(v, 8)]++; }
            return { covered: +(cov / (W * H)).toFixed(4), layersPerScreenPixel: +(sum / (W * H)).toFixed(3), meanWhereCovered: cov ? +(sum / cov).toFixed(2) : 0, max, hist };
          };
          const proxy = count('proxy'), hit = count('hit'); rt.dispose();
          const T2 = V.timeRun || {};
          return { real: T2.real && { ms: +T2.real.ms.toFixed(2), p95: +T2.real.p95.toFixed(2) }, stages: Object.fromEntries(Object.entries(st).map(([k, v]) => [k, +v.toFixed(2)])), probe: +(Object.values(st).reduce((a, b) => a + b, 0)).toFixed(2),
            trees: { near: ms.nearTrees, far: ms.farTrees, leafPrims: ms.leafPrimitives, actors: ms.actors }, instances, meshes, proxy, hit, W, H };
        } finally { D.Models.TREE_COUNT = tc0; for (const [k, v] of Object.entries(undo)) V.setOwn(k, v); }
      }, [ch, treeCount]);
      row.variant = name; row.at = new Date().toISOString();
      log.write(JSON.stringify(row) + '\n');
      console.log(name.padEnd(28), 'real', row.real && row.real.ms, 'objects', row.stages.objects, 'near/far', row.trees.near + '/' + row.trees.far, 'inst', row.instances,
        'proxy L/px', row.proxy.layersPerScreenPixel, 'hit L/px', row.hit.layersPerScreenPixel, 'hit cov', row.hit.covered);
      // screenshot of the variant (set again, render, grab)
      await page.evaluate(async ([ch, treeCount]) => { const A = RF.DriveAnim._, V = A.V; for (const [k, v] of Object.entries(ch)) V.setOwn(k, v); if (treeCount !== null) RF.Drive.Models.TREE_COUNT = treeCount; await new Promise((r) => setTimeout(r, 1200)); }, [ch, treeCount]);
      const url = await page.evaluate(() => { const A = RF.DriveAnim._; A.frame(); const c = A.V.canvas, o = document.createElement('canvas'); o.width = c.width; o.height = c.height; o.getContext('2d').drawImage(c, 0, 0); return o.toDataURL('image/png'); });
      fs.writeFileSync(path.join(OUT, name.replace(/[^\w]+/g, '-') + '.png'), Buffer.from(url.split(',')[1], 'base64'));
      await page.evaluate(async ([ch]) => { const V = RF.DriveAnim._.V; RF.Drive.Models.TREE_COUNT = 128; const d = await (await fetch('/samples/bench/forest.json')).json(); d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE); for (const k of Object.keys(ch)) V.setOwn(k, d.options[k]); }, [ch]);
    }
    if (errs.length) console.log('page errors:', errs.slice(0, 3).join(' | '));
  } finally { log.end(); await b.close(); }
})();
