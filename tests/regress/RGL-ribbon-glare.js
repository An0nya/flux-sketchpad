// RGL page checks: the wet glare on the pass ribbon (RIBBONGLARE; option wetGlareFlat = the old flat glare as a fallback), GPU renderer, the saved pass state
// state (tests/states/state-pass.json: the mountain pass, sodium street lamps) made wet (0.6, wet sheen, GGX), glare rain, wet-road reflections in the veil on, scatter off, exposure fixed.
//  Pose: dist 920 on the pass with three injected test lamps (25 / 50 / 90 m ahead over the left verge, 8 m up); the full-viewport popout.
//  1. unset equals wetGlareFlat false, byte for byte.
//  2. the ribbon glare differs from the flat fallback (single point and streak), reported as brighter / darker sums.
//  3. (env HEAD_PORT) the fallback frame (wetGlareFlat on) equals HEAD's frame with the same options (the old code), bytes; wet veil off equals HEAD, bytes.
//  4. no page errors.
// Run: python3 tests/serve.py <port> ; PLAYWRIGHT=... [HEAD_PORT=<port>] node tests/regress/RGL-ribbon-glare.js <port>   (env SHOTS=<dir> saves the frames)
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const errors = [], sha = (b) => crypto.createHash('sha256').update(b).digest('hex'), SHOTS = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STATE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'states', 'state-pass.json'), 'utf8'));
let fails = 0;
const ok = (name, cond, detail) => { console.log((cond ? '[PASS] ' : '[FAIL] ') + name + (detail === undefined ? '' : '  - ' + detail)); if (!cond) fails++; };
const port = process.argv[2];
(async () => {
  let browser = null;
  try {
    browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
    const open = async (pt) => {
      const page = await (await browser.newContext({ viewport: { width: 1200, height: 1400 } })).newPage();
      await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));
      page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto('http://127.0.0.1:' + pt + '/index.html'); await page.waitForFunction(() => window.RF?.UI?.loadScene, null, { timeout: 60000 });
      await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
      const d = JSON.parse(JSON.stringify(STATE)); Object.assign(d.options, { haloTaa: 'off', haloFarStagger: 'off', wet: true, wetness: 0.6, wetSheen: true, wetModel: 'ggx', playing: false, scatter: 0, glare: 'rain', wetVeil: true, expMode: 'fixed' });   // fixed exposure: adapt re-settles slowly after a veil change (off-again differed by <=2 levels)   // scatter 0: the own-beam air table builds over several frames (its cache), which a settled-frame check cannot see
      delete d.options.wetVeilStreak; delete d.options.wetGlareFlat;
      await page.evaluate((d) => { const V = RF.DriveAnim._.V; return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v)); }, d);
      await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' || RF.DriveAnim.stats().gpuFailure, null, { timeout: 120000 }).catch(() => {});
      await page.evaluate(() => {   // three test street lamps over the left verge, 25 / 50 / 90 m ahead, 8 m up (as tests/ribbon-glare.js); the saved pass has none ahead in view
        const T = RF.Touge, orig = T.world; T.world = (p, d, t) => { const w = orig(p, d, t); w.lights = (w.lights || []).concat([25, 50, 90].map((s) => { const q = w.A.surface(s, -3.25); return { x: q.p[0], y: q.p[1], z: q.p[2] + 8, cd: 1000, rgb: [1, 0.8, 0.5] }; })); return w; };
        RF.UI.dvAnim.dist = 920; RF.UI.redrawSpec(); RF.DriveAnim._.V.setOwn('wetVeil', true); });   // pose: node scan 11-30, ribbon vs flat veil differ most here (14 % over the screen); one option set first: the fresh-load frame differs from later ones, HEAD too
      await page.click('[data-anim=popout]').catch(() => {});
      await sleep(3000); return page;
    };
    const frame = async (page, name) => {
      let prev = null, b = null;
      for (let i = 0; i < 14; i++) {
        await sleep(1200);
        const dims = await page.evaluate(() => { const V = RF.DriveAnim._.V, c = [...document.querySelectorAll('canvas')].find((x) => x !== V.canvas && x.width === V.canvas.width && x.height === V.canvas.height && getComputedStyle(x).visibility !== 'hidden') || V.canvas; Object.assign(c.style, { position: 'fixed', left: '0px', top: '0px', margin: '0px', zIndex: '99999' }); return [c.clientWidth, c.clientHeight]; });
        b = await page.screenshot({ clip: { x: 0, y: 0, width: dims[0], height: dims[1] } });
        const h = sha(b); if (h === prev) break; prev = h;
      }
      if (SHOTS && name) fs.writeFileSync(path.join(SHOTS, 'RGL-' + name + '.png'), b);
      return b;
    };
    const page = await open(port);
    ok('RGL GPU renderer is on', (await page.evaluate(() => RF.DriveAnim.stats().renderer)) === 'three');
    const set = (k, v) => page.evaluate(([k, v]) => RF.DriveAnim._.V.setOwn(k, v), [k, v]).then(() => sleep(800));
    const cmpX = (base, x) => page.evaluate(async ({ a, b }) => {
      const load = async (s) => { const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], { type: 'image/png' })); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
      const A = await load(a), B = await load(b); let gain = 0, dark = 0, drop = 0;
      const cut = Math.floor(A.length / 4 * 0.86);   // the bottom ~14 % is the stats line (its text changes frame to frame)
      for (let i = 0; i < cut * 4; i += 4) for (let c = 0; c < 3; c++) { const d = B[i + c] - A[i + c]; if (d > 0) { gain += d; } else if (d < 0) { dark++; drop -= d; } }
      return { brighterSum: gain, darkerCh: dark, darkerSum: drop };
    }, { a: base.toString('base64'), b: x.toString('base64') });
    const dflt = await frame(page, 'default');
    await set('wetGlareFlat', false); const nw = await frame(page, 'ribbon');
    ok('RGL unset equals wetGlareFlat false (bytes)', sha(dflt) === sha(nw), sha(dflt).slice(0, 12) + ' vs ' + sha(nw).slice(0, 12));
    await set('wetGlareFlat', true); const fl = await frame(page, 'flat');
    const c1 = await cmpX(fl, nw); ok('RGL ribbon glare differs from the flat fallback (single point)', sha(fl) !== sha(nw), JSON.stringify(c1));
    await set('wetVeilStreak', true); const fls = await frame(page, 'flat-streak'); await set('wetGlareFlat', false); const nws = await frame(page, 'ribbon-streak');
    const c2 = await cmpX(fls, nws); ok('RGL ribbon streak glare differs from the flat fallback', sha(fls) !== sha(nws), JSON.stringify(c2));
    await set('wetVeilStreak', false); await set('wetVeil', false); const voff = await frame(page, 'veil-off');
    ok('RGL the wet veil shows at this pose (ribbon on vs veil off)', sha(voff) !== sha(nw), JSON.stringify(await cmpX(voff, nw)));
    console.log('DATA ' + JSON.stringify({ point: c1, streak: c2 }));
    if (process.env.HEAD_PORT) { const hp = await open(process.env.HEAD_PORT); const head = await frame(hp, 'head');
      ok('RGL fallback (wetGlareFlat on) equals the HEAD frame (bytes)', sha(head) === sha(fl), sha(head).slice(0, 12) + ' vs ' + sha(fl).slice(0, 12));
      await hp.evaluate(() => RF.DriveAnim._.V.setOwn('wetVeil', false)); await sleep(800); const hoff = await frame(hp, 'head-veil-off');
      ok('RGL wet veil off equals the HEAD copy (bytes)', sha(hoff) === sha(voff), sha(hoff).slice(0, 12) + ' vs ' + sha(voff).slice(0, 12)); }
    ok('RGL no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) { console.log('[FAIL] RGL exception: ' + (e && e.stack || e)); fails++; }
  if (browser) await browser.close().catch(() => {});
  console.log(fails ? 'RGL FAILED ' + fails : 'RGL all asserted checks passed');
  process.exit(fails ? 1 : 0);
})();
