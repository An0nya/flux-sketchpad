/* BM: buildings draw outward faces only (12-27: half of every building's lit pixels were back walls hidden behind its front). A piece whose back can be
   seen (awnings, porch roofs, stairs) must carry both windings. Every design is drawn from street and hillside height all round, once with both sides on and once with
   fronts only: the nearest surface must sit at the same distance in every pixel. Control: with the two-sided pieces stripped of their second winding, it must not.
   node tests/regress/BM-building-backs.js <port> */
const pw = require(process.env.PLAYWRIGHT || 'playwright'), port = process.argv[2] || 8746;
(async () => {
  const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] }), p = await b.newPage();
  await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF && RF.Drive && RF.Drive.MAT_KEYS, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    const T = await import('./js/../vendor/three/three.module.min.js'), M = await import('./js/drive-three-buildmesh.js');
    const N = 220, R = new T.WebGLRenderer({ antialias: false }), rt = new T.WebGLRenderTarget(N, N, { minFilter: T.NearestFilter, magFilter: T.NearestFilter, type: T.FloatType }), two = new Float32Array(N * N * 4), one = new Float32Array(N * N * 4);
    const mat = new T.ShaderMaterial({ side: T.DoubleSide, vertexShader: 'attribute vec4 aB;varying float k,d;void main(){k=aB.x;vec4 q=viewMatrix*vec4(position,1);d=-q.z;gl_Position=projectionMatrix*q;}', fragmentShader: 'varying float k,d;void main(){gl_FragColor=vec4(d,floor(k+.5),1,1);}' });
    const keys = []; for (let n = 0; n < 20; n++) for (const [z, hx, hy, h] of [['c', 900, 700, 1500], ['c', 1400, 900, 2600], ['s', 560, 420, 720], ['s', 700, 480, 900], ['r', 600, 450, 900]]) keys.push(['bld', z, n, hx, hy, h].join('-')); for (let n = 0; n < 4; n++) keys.push('bld-f-' + n + '-2700-1500-560');
    const bad = {}; let views = 0, seen = 0, control = 0;
    const shot = (s, c, side, buf) => { mat.side = side; R.setRenderTarget(rt); R.setClearColor(0, 0); R.clear(); R.render(s, c); R.readRenderTargetPixels(rt, 0, 0, N, N, buf); };
    for (const key of keys) {
      const g = M.buildingGeometry(key).geometry, q = key.split('-'), rad = Math.hypot(q[3], q[4]) / 100, H = q[5] / 100, s = new T.Scene(), m = new T.Mesh(g, mat); m.frustumCulled = false; s.add(m);
      const full = g.index, ix = Array.from(full.array), had = new Set(), keep = []; for (let i = 0; i < ix.length; i += 3) { const id = ix.slice(i, i + 3).sort((x, y) => x - y).join(); if (!had.has(id)) { had.add(id); keep.push(ix[i], ix[i + 1], ix[i + 2]); } } const single = new T.BufferAttribute(new Uint32Array(keep), 1);
      for (const [far, z] of [[1.35, 1.2], [3, 1.2], [1.6, 4], [2.5, H + 6]]) for (let a = 0; a < 12; a++) {
        const c = new T.PerspectiveCamera(70, 1, .3, 500), th = (a + .37) * Math.PI / 6; c.up.set(0, 0, 1); c.position.set(rad * far * Math.cos(th), rad * far * Math.sin(th), z); c.lookAt(0, 0, Math.min(H * .4, z + 3)); c.updateMatrixWorld();
        shot(s, c, T.DoubleSide, two); shot(s, c, T.FrontSide, one); views++; const off = (i) => !one[i + 2] || Math.abs(one[i] - two[i]) > .02;
        for (let i = 0; i < 4 * N * N; i += 4) if (two[i + 2]) { seen++; if (off(i)) { const id = q[1] + (+q[2] % 5) + ' kind ' + two[i + 1]; bad[id] = (bad[id] || 0) + 1; } }
        if (a === 0) { g.setIndex(single); shot(s, c, T.FrontSide, one); g.setIndex(full); for (let i = 0; i < 4 * N * N; i += 4) if (two[i + 2] && off(i)) control++; }
      }
      g.dispose();
    }
    return { designs: keys.length, views, seen, control, bad, back: Object.values(bad).reduce((x, y) => x + y, 0) };
  });
  const ok = r.seen > 1e6 && r.back < r.seen * 1e-5 && r.control > 1000;   // a handful of pixels on shared edges is rounding
  console.log((ok ? '[PASS]' : '[FAIL]') + ' no building shows the back of a one-sided face ' + JSON.stringify(r)); await b.close(); process.exit(ok ? 0 : 1);
})().catch((e) => { console.log('[FAIL] ' + e.message.slice(0, 400)); process.exit(1); });
