// TS: option traceBands (trees-road step 3, 11-29): the object pass in distance bands, nearest first; later bands quit before the trace behind
// what is already drawn (a depth copy between bands).
// Checks:
//  1. off is untouched: with traceBands 0 no group runs the band copy, and the band copy of each base (object, leafy, natural, and the
//     shade-once copy) only adds its two lines.
//  2. same picture: road, forest classic, forest natural + undergrowth + spread + cards, + shade once + tight bounds, city; bands 2 and 4:
//     the identical object buffer, the groups really split into bands and run the band copy, the depth copy really holds surfaces
//     (11-29 lesson: shade-once's first pre-pass drew nothing and its check passed anyway); off gives the plain materials back.
//  3. the "trace bands" select sets the option and shows it.
// Run: python3 tests/serve.py <port>, then node tests/regress/TS-trace-bands.js <port>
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

    const pins = await page.evaluate(async () => {
      const o = await import('/js/drive-three-objects.js');
      const grow = (b) => { const s = o.bandFragment(b); return s.length > b.length && s.replace('\nuniform sampler2D bandDepth;\nuniform int bandOn;', '').replace(/\n if\(bandOn>0[^\n]*/, '') === b; };
      return [o.objectFragment, o.leafyFragment, o.naturalFragment(), o.shadeOnceFragment(o.objectFragment), o.shadeOnceFragment(o.naturalFragment())].map(grow);
    });
    const set = (o) => page.evaluate((o) => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries(o)) V.setOwn(k, v); }, o);
    await set({ gpuRenderer: true, playing: false });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await sleep(1500);
    const state = () => page.evaluate(async () => {
      const A = RF.DriveAnim._; A.frame(); const b = A.V.three.objectBuffers(), T = await import('/vendor/three/three.module.min.js'); let sum = 0, px = 0;
      for (let i = 0; i < b.rgba.length; i += 4) { if (b.rgba[i + 3] !== 0 || b.rgba[i] !== 0) px++; sum += b.rgba[i] * ((i % 13) + 1) + b.rgba[i + 1] * ((i % 7) + 1); }
      let mats = 0, banded = 0; const keep = T.Object3D.prototype.onBeforeRender;
      T.Object3D.prototype.onBeforeRender = function () { if (this.isInstancedMesh && this.material && this.material.fragmentShader && this.count && this.material.uniforms && this.material.uniforms.bandOn) { mats++; if (this.material.fragmentShader.includes('bandDepth')) banded++; } };
      try { A.frame(); } finally { T.Object3D.prototype.onBeforeRender = keep; }
      return { sum, px, mats, banded, bands: A.V.three.objectBands ? A.V.three.objectBands() : undefined, copy: A.V.three.bandStats() };
    });
    const trial = async (label, opts, wait) => {
      await set(opts); await sleep(wait || 2500);
      await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' && RF.DriveAnim._.V.three, null, { timeout: 120000 }); await sleep(800);
      const s0 = await state(); await set({ traceBands: 2 }); await sleep(1200); const s2 = await state(); await set({ traceBands: 4 }); await sleep(1200); const s4 = await state(); await set({ traceBands: 0 }); await sleep(1000); const s5 = await state();
      return { label, s0, s2, s4, s5, same: s2.sum === s0.sum && s4.sum === s0.sum && s5.sum === s0.sum, split: s2.bands === 2 && s4.bands === 4 && s2.banded > 0 && s2.banded === s2.mats && s4.banded === s4.mats && s4.mats > s0.mats, copy: !!(s2.copy && s2.copy.covered > 0.05 && s4.copy && s4.copy.covered > 0.05), off: s0.banded === 0 && s5.banded === 0 && s0.bands === 0 && s5.bands === 0 };
    };
    const rows = [];
    rows.push(await trial('road', { scene: 'road', samples: '1' }));
    rows.push(await trial('forest classic', { scene: 'forest', leafyFoliage: true, detailedModels: true, samples: '1', treeNear: 128, treeStyle: 'classic' }));
    rows.push(await trial('forest natural', { treeStyle: 'natural', undergrowth: true, undergrowthSpread: true, underCards: 30 }));
    rows.push(await trial('forest natural + shade once + tight', { shadeOnce: true, tightBounds: true }));
    rows.push(await trial('city (detailed models + leafy carried over: mesh cars, sub-pixel tail lamps)', { scene: 'city', shadeOnce: false, tightBounds: false, treeStyle: 'classic', undergrowth: false, undergrowthSpread: false, underCards: 0 }, 6000));
    const brief = rows.map((r) => ({ label: r.label, px: r.s0.px, same: r.same, split: r.split, copy: r.copy, off: r.off, mats: [r.s0.mats, r.s2.mats, r.s4.mats], cov: [r.s2.copy && +r.s2.copy.covered.toFixed(3), r.s4.copy && +r.s4.copy.covered.toFixed(3)], sums: [r.s0.sum, r.s2.sum, r.s4.sum, r.s5.sum] }));
    console.log('sums [off, 2, 4, off]:', JSON.stringify(brief.map((r) => [r.label, r.sums])));
    ok('1. off untouched: no band copy runs with traceBands 0; the band copy of each base only adds its two lines', pins.every(Boolean) && rows.every((r) => r.off), { pins, off: brief.map((r) => [r.label, r.off]) });
    ok('2. same picture in 2 and 4 bands (road, forest classic, forest natural, + shade once + tight bounds, city); groups split and run the band copy; the depth copy holds surfaces; off gives it back',
      rows.every((r) => r.same && r.split && r.copy && r.s0.px > 1000) && rows[1].s0.sum !== rows[2].s0.sum, brief);
    await set({ scene: 'road' }); await sleep(800);
    const pick = (v) => page.evaluate(async (v) => { const s = RF.UI.driveBar.querySelector('[data-anim="trace-bands"]'); s.value = String(v); s.dispatchEvent(new Event('change')); await new Promise((r) => setTimeout(r, 600)); return { opt: RF.DriveAnim._.V.ui.dvOpts.traceBands, shown: s.value }; }, v);
    const k1 = await pick(3), k2 = await pick(0);
    ok('3. the "trace bands" select sets the option and shows it', k1.opt === 3 && k1.shown === '3' && !k2.opt && k2.shown === '0', { k1, k2 });
  } catch (e) { ok('no exception', false, String(e && e.stack || e)); }
  finally {
    if (errors.length) ok('no page errors', false, errors.slice(0, 5));
    await browser.close();
    const pass = checks.every(Boolean); console.log((pass ? 'PASS' : 'FAIL') + ' TS-trace-bands ' + checks.filter(Boolean).length + '/' + checks.length); process.exit(pass ? 0 : 1);
  }
})();
