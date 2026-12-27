// TS: option shadeOnce (trees-road step 3, 11-29): a depth pre-pass so each object pixel is lit once. Off = the shipped object pass, untouched.
// Checks:
//  1. off is untouched: objectFragment and leafyFragment hash to the base commit eed5ae7; the shade-once copy builds from all three bases
//     (object, leafy, natural) and only adds the pre-pass lines.
//  2. same picture: forest (leafy + detailed models, so mesh cars too), classic trees, then natural trees + undergrowth + spread + plant
//     cards: on gives the identical object buffer, the groups really run the pre-pass copy, the pre-pass depth really holds surfaces
//     (11-29: it was empty, a WebGL feedback loop dropped every pre-pass draw, and the old check passed anyway), off gives the plain materials back.
//  3. the "shade once" button toggles the option and shows its state.
// Run: python3 tests/serve.py <port>, then node tests/regress/TS-shade-once.js <port>
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +(process.argv[2] || 8806);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [], ok = (name, pass, detail) => { checks.push(!!pass); console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail !== undefined ? ' ' + JSON.stringify(detail).slice(0, 700) : '')); };
const errors = [];
const BASE = { obj: 3979485818, leafy: 3847265253 };   // re-pinned 12-27 (halo moment 'on' keeps each bin's exact totals; moment off draws the same); before that (traffic pitch four to a slot, street sides two to a slot; pictures with the lamp pattern off identical); 12-24: the shared lighting code changed on purpose (lamp shadows, tunnel lamps, headlamp tint, traffic tint, halo polar removal); 12-26: + #ifdef ROADCHAR blocks (roadWear) and STREAKCUT (streakLimit), + HALO_QUICK (carBeamLimit), offProgram text identical before and after
setTimeout(() => { console.log('[FAIL] watchdog: no result after 6 min (checks so far: ' + checks.length + ')'); process.exit(1); }, 6 * 60 * 1000).unref();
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
      const h = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619) >>> 0; return x; };
      const grow = (b) => { const s = o.shadeOnceFragment(b); return s.length - b.length > 0 && s.includes('preDepth') && s.replace(/\nuniform sampler2D preDepth;/, '').replace(/\n float soD=[^\n]*\n if\(maskMode==4\)[^\n]*\n if\(maskMode==0&&soD>[^\n]*/, '') === b; };
      return { obj: h(o.objectFragment), leafy: h(o.leafyFragment), copies: [o.objectFragment, o.leafyFragment, o.naturalFragment()].map(grow) };
    });
    ok('1. off untouched; the shade-once copy builds from object, leafy and natural bases and only adds the pre-pass lines', pins.obj === BASE.obj && pins.leafy === BASE.leafy && pins.copies.every(Boolean), pins);

    const set = (o) => page.evaluate((o) => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries(o)) V.setOwn(k, v); }, o);
    await set({ gpuRenderer: true, playing: false });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await set({ scene: 'forest', leafyFoliage: true, detailedModels: true, samples: '1', treeNear: 128, treeStyle: 'classic' }); await sleep(2500);
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' && RF.DriveAnim._.V.three, null, { timeout: 120000 }); await sleep(1000);
    const state = () => page.evaluate(async () => {
      const A = RF.DriveAnim._; A.frame(); const b = A.V.three.objectBuffers(), T = await import('/vendor/three/three.module.min.js'); let sum = 0, px = 0;
      for (let i = 0; i < b.rgba.length; i += 4) { if (b.rgba[i + 3] !== 0 || b.rgba[i] !== 0) px++; sum += b.rgba[i] * ((i % 13) + 1) + b.rgba[i + 1] * ((i % 7) + 1); }
      let pre = 0, mats = 0; const keep = T.Object3D.prototype.onBeforeRender;
      T.Object3D.prototype.onBeforeRender = function () { if (this.isInstancedMesh && this.material && this.material.fragmentShader && this.count) { mats++; if (this.material.fragmentShader.includes('preDepth')) pre++; } };
      try { A.frame(); } finally { T.Object3D.prototype.onBeforeRender = keep; }
      return { sum, px, mats, pre, depth: A.V.three.preDepthStats() };
    });
    const a0 = await state(); await set({ shadeOnce: true }); await sleep(1500); const a1 = await state(); await set({ shadeOnce: false }); await sleep(1200); const a2 = await state();
    await set({ treeStyle: 'natural', undergrowth: true, undergrowthSpread: true, underCards: 30 }); await sleep(2500);
    const b0 = await state(); await set({ shadeOnce: true }); await sleep(1500); const b1 = await state(); await set({ shadeOnce: false }); await sleep(1200); const b2 = await state();
    await set({ treeStyle: 'classic', undergrowth: false, undergrowthSpread: false, underCards: 0 }); await sleep(800);
    ok('2. same picture with the pre-pass (classic; natural + undergrowth + cards); groups run the pre-pass copy; off gives the plain materials back',
      a0.px > 1000 && a1.sum === a0.sum && a1.pre > 0 && a1.depth && a1.depth.covered > 0.2 && b1.depth && b1.depth.covered > 0.2 && a0.pre === 0 && a2.sum === a0.sum && a2.pre === 0 && b1.sum === b0.sum && b1.pre > 0 && b2.sum === b0.sum && b0.sum !== a0.sum, { a0, a1, a2, b0, b1, b2 });
    const click = () => page.evaluate(async () => { const b = RF.UI.driveBar.querySelector('[data-anim="shade-once"]'); b.click(); await new Promise((r) => setTimeout(r, 600)); return { on: RF.DriveAnim._.V.ui.dvOpts.shadeOnce, pressed: b.getAttribute('aria-pressed') }; });
    const k1 = await click(), k2 = await click();
    ok('3. the "shade once" button toggles the option and shows its state', k1.on === true && k1.pressed === 'true' && !k2.on && k2.pressed === 'false', { k1, k2 });
  } catch (e) { ok('no exception', false, String(e && e.stack || e)); }
  finally {
    if (errors.length) ok('no page errors', false, errors.slice(0, 5));
    await browser.close();
    const pass = checks.every(Boolean); console.log((pass ? 'PASS' : 'FAIL') + ' TS-shade-once ' + checks.filter(Boolean).length + '/' + checks.length); process.exit(pass ? 0 : 1);
  }
})();
