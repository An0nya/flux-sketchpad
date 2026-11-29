// TS: option tightBounds (trees-road step 3, 11-29): each object's screen rect is its own box's corners, clipped to the bounding-sphere rect.
// Checks:
//  1. off is untouched: no shader text depends on the option (the same fragment shaders run on and off), and off keeps no area stats.
//  2. the box rect holds the shape: for every kind, points sampled on the surface (and a card's / plane's quad) project inside boxRect,
//     and a shape that crosses the eye's near limit falls back (null).
//  3. same picture, smaller rects: road (default night, sodium lamps), forest classic (leafy + detailed models), forest natural + undergrowth +
//     spread + plant cards, city, and the forest with shade-once on as well: on gives the identical object buffer and a smaller total rect
//     area than the sphere rects; off gives the same picture back. Any changed pixel = a rect cut off part of an object.
//  4. the "tight bounds" button toggles the option and shows its state.
// Run: python3 tests/serve.py <port>, then node tests/regress/TS-tight-bounds.js <port>
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +(process.argv[2] || 8806);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [], ok = (name, pass, detail) => { checks.push(!!pass); console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail !== undefined ? ' ' + JSON.stringify(detail).slice(0, 900) : '')); };
const errors = [];
setTimeout(() => { console.log('[FAIL] watchdog: no result after 8 min (checks so far: ' + checks.length + ')'); process.exit(1); }, 8 * 60 * 1000).unref();
(async () => {
  const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1200, height: 860 } })).newPage();
    await page.addInitScript(() => localStorage.clear());
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF && RF.UI && RF.UI.loadScene && RF.DriveAnim, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);

    // 2. CPU: the box rect holds sampled surface points of each kind
    const geo = await page.evaluate(async () => {
      const o = await import('/js/drive-three-objects.js'), eye = [-2, .37, 1.2], tanH = Math.tan(45 * Math.PI / 180), tanV = tanH * 860 / 1200, W = 1200, H = 860;
      let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, U = () => rnd() * 2 - 1;
      const norm = (v) => { const L = Math.hypot(...v); return v.map((x) => x / L); };
      const perp = (a) => { const t = Math.abs(a[2]) < .9 ? [0, 0, 1] : [1, 0, 0]; const u = norm([a[1] * t[2] - a[2] * t[1], a[2] * t[0] - a[0] * t[2], a[0] * t[1] - a[1] * t[0]]); return [u, [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]]]; };
      const make = (k) => {
        const x = 6 + rnd() * 60, y = U() * 25, z = rnd() * 6;
        if (k === 'box') { const z0 = z, z1 = z + .2 + rnd() * 8; return { k, x, y, z0, z1, hx: .1 + rnd() * 6, hy: .1 + rnd() * 6, yaw: U() * 3 }; }
        if (k === 'ell') return { k, x, y, z, rx: .1 + rnd() * 4, ry: .1 + rnd() * 4, rz: .1 + rnd() * 4 };
        if (k === 'cyl') return { k, x, y, z0: z, z1: z + .2 + rnd() * 9, r: .03 + rnd() * .6 };
        if (k === 'cyl-axis') { const axis = norm([U(), U(), U()]); return { k: 'cyl', x, y, z0: z - 1, z1: z + 1 + rnd() * 3, r: .05 + rnd() * .5, axis }; }
        if (k === 'cone') return { k, x, y, z, ra: .1 + rnd() * 3, rb: rnd() * 2, hl: .2 + rnd() * 4, axis: norm([U() * .5, U() * .5, 1]) };
        if (k === 'impostor') { const a = U() * 3; return { k, x, y, z, rx: .5 + rnd() * 4, rz: .5 + rnd() * 6, nx: Math.cos(a), ny: Math.sin(a), nz: 0 }; }
        const n = norm([U(), U(), U() * .5]); return { k: 'rect', x, y, z, rx: .2 + rnd() * 3, rz: .2 + rnd() * 3, nx: n[0], ny: n[1], nz: n[2] };
      };
      const surface = (ob) => {   // a point on the shape (or its quad)
        const k = ob.k;
        if (k === 'box') { const c = Math.cos(ob.yaw), s = Math.sin(ob.yaw), f = [U(), U(), U()], i = Math.floor(rnd() * 3); f[i] = Math.sign(f[i]) || 1; const lx = f[0] * ob.hx, ly = f[1] * ob.hy; return [ob.x + c * lx - s * ly, ob.y + s * lx + c * ly, (ob.z0 + ob.z1) / 2 + f[2] * (ob.z1 - ob.z0) / 2]; }
        if (k === 'ell') { const d = norm([U(), U(), U()]); return [ob.x + d[0] * ob.rx, ob.y + d[1] * ob.ry, ob.z + d[2] * ob.rz]; }
        if (k === 'cyl' && !ob.axis) { const a = rnd() * 6.283; return [ob.x + Math.cos(a) * ob.r, ob.y + Math.sin(a) * ob.r, ob.z0 + rnd() * (ob.z1 - ob.z0)]; }
        if (k === 'cyl' || k === 'cone') { const A = ob.axis, [u, w] = perp(A), h = k === 'cone' ? ob.hl : (ob.z1 - ob.z0) / 2, s = U(), r = k === 'cone' ? ob.ra + (ob.rb - ob.ra) * (s + 1) / 2 : ob.r, a = rnd() * 6.283, zc = k === 'cone' ? ob.z : (ob.z0 + ob.z1) / 2;
          return [0, 1, 2].map((i) => [ob.x, ob.y, zc][i] + A[i] * h * s + (u[i] * Math.cos(a) + w[i] * Math.sin(a)) * r); }
        if (k === 'impostor') { const a = U() * ob.rx, b = U() * ob.rz; return [ob.x - ob.ny * a, ob.y + ob.nx * a, ob.z + b]; }
        const n = [ob.nx, ob.ny, ob.nz], L = Math.hypot(n[0], n[1]), t = [-n[1] / L, n[0] / L, 0], up = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]], a = U() * ob.rx, b = U() * ob.rz;
        return [0, 1, 2].map((i) => [ob.x, ob.y, ob.z][i] + t[i] * a + up[i] * b);
      };
      const out = {}; let bad = 0, nulls = 0;
      for (const kind of ['box', 'ell', 'cyl', 'cyl-axis', 'cone', 'impostor', 'rect']) {
        let n = 0;
        for (let j = 0; j < 300; j++) {
          const ob = make(kind), r = o.boxRect(ob, eye, tanH, tanV, W, H); if (!r) { nulls++; continue; }
          for (let m = 0; m < 60; m++) { const q = surface(ob), dx = q[0] - eye[0]; if (dx <= .05) continue; const sx = -(q[1] - eye[1]) / dx / tanH, sy = (q[2] - eye[2]) / dx / tanV; n++;
            if (sx < r[0] + 4 / W - 1e-9 || sx > r[1] - 4 / W + 1e-9 || sy < r[2] + 4 / H - 1e-9 || sy > r[3] - 4 / H + 1e-9) bad++; }
        }
        out[kind] = n;
      }
      const behind = o.boxRect({ k: 'box', x: -1.5, y: 0, z0: 0, z1: 2, hx: 1, hy: 1, yaw: 0 }, eye, tanH, tanV, W, H), sdf = o.boxRect({ k: 'sdf', x: 9, y: 0, z: 1, r: 1 }, eye, tanH, tanV, W, H);
      return { samples: out, bad, nulls, behind, sdf };
    });
    ok('2. the box rect holds sampled surface points of every kind; a shape across the near limit and sdf models fall back', geo.bad === 0 && Object.values(geo.samples).every((n) => n > 5000) && geo.behind === null && geo.sdf === null, geo);

    const set = (o) => page.evaluate((o) => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries(o)) V.setOwn(k, v); }, o);
    await set({ gpuRenderer: true, playing: false });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await sleep(1500);
    const state = () => page.evaluate(async () => {
      const A = RF.DriveAnim._; A.frame(); const b = A.V.three.objectBuffers(), T = await import('/vendor/three/three.module.min.js'); let sum = 0, px = 0;
      for (let i = 0; i < b.rgba.length; i += 4) { if (b.rgba[i + 3] !== 0 || b.rgba[i] !== 0) px++; sum += b.rgba[i] * ((i % 13) + 1) + b.rgba[i + 1] * ((i % 7) + 1); }
      const frags = new Set(), keep = T.Object3D.prototype.onBeforeRender;
      T.Object3D.prototype.onBeforeRender = function () { if (this.isInstancedMesh && this.material && this.material.fragmentShader && this.count) frags.add(this.material.fragmentShader.length + ':' + this.material.fragmentShader.slice(-200)); };
      try { A.frame(); } finally { T.Object3D.prototype.onBeforeRender = keep; }
      const ba = A.V.three.boundArea ? A.V.three.boundArea() : undefined; let sphere = 0, tight = 0, n = 0;
      if (ba) for (const v of Object.values(ba)) { sphere += v[0]; tight += v[1]; n += v[2]; }
      return { sum, px, frags: [...frags].sort().join('|').length, fragKey: [...frags].sort().join('|'), area: ba ? { sphere: +sphere.toFixed(2), tight: +tight.toFixed(2), n, kinds: Object.fromEntries(Object.entries(ba).map(([k, v]) => [k, [+v[0].toFixed(2), +v[1].toFixed(2), v[2]]])) } : ba };
    });
    const trial = async (label, opts, wait) => {
      await set(opts); await sleep(wait || 2500);
      await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' && RF.DriveAnim._.V.three, null, { timeout: 120000 }); await sleep(800);
      const s0 = await state(); await set({ tightBounds: true }); await sleep(1200); const s1 = await state(); await set({ tightBounds: false }); await sleep(1000); const s2 = await state();
      return { label, s0, s1, s2, same: s1.sum === s0.sum && s2.sum === s0.sum, shaders: s1.fragKey === s0.fragKey && s2.fragKey === s0.fragKey, smaller: !!(s1.area && s1.area.tight < s1.area.sphere), offStats: s0.area === null && s2.area === null };
    };
    const rows = [];
    rows.push(await trial('road', { scene: 'road', samples: '1' }));
    rows.push(await trial('forest classic', { scene: 'forest', leafyFoliage: true, detailedModels: true, samples: '1', treeNear: 128, treeStyle: 'classic' }));
    rows.push(await trial('forest natural', { treeStyle: 'natural', undergrowth: true, undergrowthSpread: true, underCards: 30 }));
    rows.push(await trial('forest natural + shade once', { shadeOnce: true }));
    rows.push(await trial('city', { scene: 'city', shadeOnce: false, treeStyle: 'classic', undergrowth: false, undergrowthSpread: false, underCards: 0 }));
    const brief = rows.map((r) => ({ label: r.label, px: r.s0.px, same: r.same, shaders: r.shaders, smaller: r.smaller, offStats: r.offStats, area: r.s1.area && { sphere: r.s1.area.sphere, tight: r.s1.area.tight, n: r.s1.area.n } }));
    ok('1. off untouched: the same fragment shaders run with the option on and off, and off keeps no area stats', rows.every((r) => r.shaders && r.offStats), brief.map((r) => [r.label, r.shaders, r.offStats]));
    ok('3. same picture with tight bounds on (road, forest classic, forest natural, + shade once, city), smaller total rect area, off gives it back',
      rows.every((r) => r.same && r.smaller && r.s0.px > 1000) && rows[1].s0.sum !== rows[2].s0.sum, brief);
    console.log('area by kind (sphere, tight, count; fraction of the screen summed):'); for (const r of rows) console.log('  ' + r.label.padEnd(28) + JSON.stringify(r.s1.area && r.s1.area.kinds));
    await set({ scene: 'road' }); await sleep(800);
    const click = () => page.evaluate(async () => { const b = RF.UI.driveBar.querySelector('[data-anim="tight-bounds"]'); b.click(); await new Promise((r) => setTimeout(r, 600)); return { on: RF.DriveAnim._.V.ui.dvOpts.tightBounds, pressed: b.getAttribute('aria-pressed') }; });
    const k1 = await click(), k2 = await click();
    ok('4. the "tight bounds" button toggles the option and shows its state', k1.on === true && k1.pressed === 'true' && !k2.on && k2.pressed === 'false', { k1, k2 });
  } catch (e) { ok('no exception', false, String(e && e.stack || e)); }
  finally {
    if (errors.length) ok('no page errors', false, errors.slice(0, 5));
    await browser.close();
    const pass = checks.every(Boolean); console.log((pass ? 'PASS' : 'FAIL') + ' TS-tight-bounds ' + checks.filter(Boolean).length + '/' + checks.length); process.exit(pass ? 0 : 1);
  }
})();
