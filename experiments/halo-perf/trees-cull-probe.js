// Trees step 3 probe (11-29): of the traced object fragments, how many could front-to-back batching skip, and how many are misses
// that only tighter bounds could remove? Forest bench save + PROFILE, headless Metal, shadeOnce on (its pre-pass gives the nearest
// object depth per pixel). Per traced fragment, skip = the object's nearest possible point (centre distance - length(shape.xyz), a
// conservative bound for every kind) is behind the nearest surface there. Additive counts, depth test off, float target:
// R traced, G traced & skippable, B hit (reached lighting), A hit & skippable.  node trees-cull-probe.js <port> <outdir>
const fs = require('fs'), path = require('path'), pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +(process.argv[2] || 8991), OUT = process.argv[3] || '.', CW = +(process.env.CW || 1600), CH = +(process.env.CH || 900);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VARIANTS = process.env.VARIANTS ? JSON.parse(process.env.VARIANTS) : [
  ['classic', {}, null],
  ['full look', { treeStyle: 'natural', undergrowth: true, undergrowthSpread: true }, null],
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
    for (const [name, ch] of VARIANTS) {
      const row = await page.evaluate(async (ch) => {
        const A = RF.DriveAnim._, V = A.V, undo = Object.fromEntries(Object.keys({ ...ch, shadeOnce: 1 }).map((k) => [k, V.ui.dvOpts[k]]));
        for (const [k, v] of Object.entries({ ...ch, shadeOnce: true })) V.setOwn(k, v);
        await new Promise((r) => setTimeout(r, 2000)); A.frame(); A.frame();
        try {
          const sc = window.__objScene, R = window.__renderer, T = window.__T, meshes = sc.children.filter((c) => c.isInstancedMesh && c.count && c.material.uniforms && c.material.uniforms.preDepth);
          const pre = meshes[0].material.uniforms.preDepth.value, W = pre.image.width, H = pre.image.height;
          const rt = new T.WebGLRenderTarget(W, H, { type: T.FloatType }), prev = R.getRenderTarget(), saved = [];
          const SKIP = 'float soSkip=(length(eye-center)-length(shape.xyz))/5000.0>texelFetch(preDepth,ivec2(gl_FragCoord.xy),0).r?1.0:0.0;';
          const run = (mode) => {
            for (const c of meshes) {
              const m0 = c.material, m = m0.clone();
              m.fragmentShader = mode !== 'hit' ? (mode === 'dbg' ? m0.fragmentShader.replace(/void main\(\)\s*\{/, 'void main(){gl_FragColor=vec4(1.0,texelFetch(preDepth,ivec2(gl_FragCoord.xy),0).r,(length(eye-center)-length(shape.xyz))/5000.0,texelFetch(preDepth,ivec2(gl_FragCoord.xy),0).r<0.5?1.0:0.0);return;') : m0.fragmentShader.replace(/void main\(\)\s*\{/, 'void main(){' + SKIP + 'gl_FragColor=vec4(1.0,soSkip,0,0);return;'))
                : m0.fragmentShader.replace(/void main\(\)\s*\{/, 'void main(){' + SKIP).replace('if(maskMode>0){', 'if(maskMode>0){gl_FragColor=vec4(0,0,1.0,soSkip);return;');
              m.uniforms.maskMode.value = mode === 'hit' ? 1 : 0; m.uniforms.preDepth.value = pre;
              m.depthTest = false; m.depthWrite = false; m.transparent = true; m.blending = T.CustomBlending; m.blendEquation = T.AddEquation; m.blendSrc = T.OneFactor; m.blendDst = T.OneFactor;
              m.blendEquationAlpha = T.AddEquation; m.blendSrcAlpha = T.OneFactor; m.blendDstAlpha = T.OneFactor; m.needsUpdate = true; saved.push([c, m0, m]); c.material = m;
            }
            const hide = sc.children.filter((c) => c.visible && !meshes.includes(c)); for (const c of hide) c.visible = false;
            const cc = new T.Color(), ca = R.getClearAlpha(); R.getClearColor(cc);
            R.setRenderTarget(rt); R.setClearColor(0, 0); R.clear(); R.render(sc, window.__objCam);
            const px = new Float32Array(W * H * 4); R.readRenderTargetPixels(rt, 0, 0, W, H, px); R.setRenderTarget(prev); R.setClearColor(cc, ca);
            for (const c of hide) c.visible = true; for (const [c, m0, m] of saved.splice(0)) { c.material = m0; m.dispose(); }
            const s = [0, 0, 0, 0]; for (let i = 0; i < px.length; i += 4) for (let j = 0; j < 4; j++) s[j] += px[i + j]; return s;
          };
          const cpu = meshes.map((c) => { const a = c.geometry.getAttribute('aCenter').array, sh = c.geometry.getAttribute('aShape').array, e = c.material.uniforms.eye.value, ds = [];
            for (let i = 0; i < c.count; i++) ds.push(Math.hypot(e.x - a[3 * i], e.y - a[3 * i + 1], e.z - a[3 * i + 2]) - Math.hypot(sh[4 * i], sh[4 * i + 1], sh[4 * i + 2]));
            ds.sort((x, y) => x - y); return { n: c.count, eye: [e.x, e.y, e.z].map((v) => +v.toFixed(2)), c0: [a[0], a[1], a[2]].map((v) => +v.toFixed(1)), front: [ds[0], ds[ds.length >> 1], ds[ds.length - 1]].map((v) => +v.toFixed(1)), frag: c.material.fragmentShader.split('void main').length - 1 }; });
          console.log('CPU ' + JSON.stringify(cpu));
          const p = run('proxy'), h = run('hit'), dg = run('dbg'); rt.dispose();
          const N = W * H, traced = p[0], skip = p[1], hits = h[2], hitSkip = h[3], miss = traced - hits, missSkip = skip - hitSkip;
          const r3 = (x) => +x.toFixed(3), dbg = { meanPre: dg[1] / dg[0], meanFront: dg[2] / dg[0], fracPreNear: dg[3] / dg[0] };
          return { cpu, dbg, W, H, meshes: meshes.length, perPx: { traced: r3(traced / N), hits: r3(hits / N), misses: r3(miss / N), skippable: r3(skip / N) },
            share: { batchingCouldSkip: r3(skip / traced), ofWhichHits: r3(hitSkip / traced), ofWhichMisses: r3(missSkip / traced), missesNothingInFront: r3((miss - missSkip) / traced), hitsNotSkippable: r3((hits - hitSkip) / traced) } };
        } finally { for (const [k, v] of Object.entries(undo)) V.setOwn(k, v); }
      }, ch);
      row.variant = name; log.write(JSON.stringify(row) + '\n'); console.log(name.padEnd(12), JSON.stringify(row.cpu), JSON.stringify(row.dbg), JSON.stringify(row.perPx), JSON.stringify(row.share));
    }
    if (errs.length) console.log('page errors:', errs.slice(0, 3).join(' | '));
  } finally { log.end(); await b.close(); }
})();
