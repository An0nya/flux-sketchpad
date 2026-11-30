// TOWN page checks: the distant valley lights below the mountain pass (option distantLights, js/drive-three-town.js), GPU renderer,
// pass at 2946 m (the 40R hairpin, valley to the right), night, clear air, no street lamps, no traffic, exposure fixed.
//  1. distantLights unset equals 'off' byte for byte, and off again after on equals the first off frame (no stale state).
//  2. clear air: on lights pixels (some channel up by 8+ levels somewhere) and never darkens a channel.
//  3. mist (1 km): the air hides them: under 5 percent of the clear-air brightening.
//  4. no page errors.
// Run: python3 tests/serve.py <port> ; PLAYWRIGHT=... node tests/regress/TOWN-lights.js <port>   (env SHOTS=<dir> saves the frames)
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const errors = [], sha = (b) => crypto.createHash('sha256').update(b).digest('hex'), SHOTS = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (name, cond, detail) => { console.log((cond ? '[PASS] ' : '[FAIL] ') + name + (detail === undefined ? '' : '  - ' + detail)); if (!cond) fails++; };
const port = process.argv[2];
(async () => {
  let browser = null;
  try {
    browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
    const page = await (await browser.newContext({ viewport: { width: 1920, height: 1400 } })).newPage();
    await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));
    page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('http://127.0.0.1:' + port + '/index.html'); await page.waitForFunction(() => window.RF?.UI?.loadScene, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => {
      const u = RF.UI;
      Object.assign(u.dvOpts, { mountainPass: true, scene: 'road', gpuRenderer: true, detailedModels: true, deerBehaviour: false, animals: false, people: false, trafficLogic: false, oncoming: false, preceding: false,
        lampCone: 'off', glare: 'off', wet: false, wetSheen: false, streetLamps: 'off', visibility: null, weather: 'legacy', scatter: 0, haloTaa: 'off', haloFarStagger: 'off', expMode: 'fixed', ev: 1 });
      delete u.dvOpts.distantLights;
      Object.assign(u.dvAnim, { view: 'anim', dist: 2946, t: 2, playing: false });
      u.redrawSpec();
    });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' || RF.DriveAnim.stats().gpuFailure, null, { timeout: 120000 }).catch(() => {});
    await sleep(2500);
    ok('TOWN GPU renderer is on', (await page.evaluate(() => RF.DriveAnim.stats().renderer)) === 'three');
    const frame = async (name) => {
      let prev = null, b = null;
      for (let i = 0; i < 14; i++) {
        await sleep(1200);
        const dims = await page.evaluate(() => { const V = RF.DriveAnim._.V, c = [...document.querySelectorAll('canvas')].find((x) => x !== V.canvas && x.width === V.canvas.width && x.height === V.canvas.height && getComputedStyle(x).visibility !== 'hidden') || V.canvas; Object.assign(c.style, { position: 'fixed', left: '0px', top: '0px', margin: '0px', zIndex: '99999' }); return [c.clientWidth, c.clientHeight]; });
        b = await page.screenshot({ clip: { x: 0, y: 0, width: dims[0], height: dims[1] } });
        const h = sha(b); if (h === prev) break; prev = h;
      }
      if (SHOTS && name) fs.writeFileSync(path.join(SHOTS, 'TOWN-' + name + '.png'), b);
      return b;
    };
    const set = (k, v) => page.evaluate(([k, v]) => RF.DriveAnim._.V.setOwn(k, v), [k, v]).then(() => sleep(800));
    const stat = () => page.evaluate(() => RF.DriveAnim._.V.three.lampConeLowStat());
    const cmpX = (base, x) => page.evaluate(async ({ a, b }) => {
      const load = async (s) => { const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], { type: 'image/png' })); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
      const A = await load(a), B = await load(b); let gain = 0, dark = 0, lit = 0;
      const cut = Math.floor(A.length / 4 * 0.86);   // pixels above the bottom ~14 %: that band is the stats line (its fps text changes frame to frame)
      for (let i = 0; i < cut * 4; i += 4) { let up = 0; for (let c = 0; c < 3; c++) { const d = B[i + c] - A[i + c]; if (d < 0) dark++; else gain += d; up = Math.max(up, d); } if (up >= 8) lit++; }
      return { gain, dark, lit };
    }, { a: base.toString('base64'), b: x.toString('base64') });
    const dflt = await frame('clear-default');
    await set('distantLights', 'off'); const off = await frame('clear-off');
    ok('TOWN default (unset) equals off (bytes)', sha(dflt) === sha(off), sha(dflt).slice(0, 12) + ' vs ' + sha(off).slice(0, 12));
    await set('distantLights', 'on'); const on = await frame('clear-on');
    const c = await cmpX(off, on);
    ok('TOWN clear air: lights drawn (pixels up 8+ levels) and nothing darkened', c.lit > 0 && c.dark === 0, JSON.stringify(c));
    await set('distantLights', 'off'); const off2 = await frame('clear-off-again');
    ok('TOWN off after on equals the first off frame (bytes)', sha(off2) === sha(off), sha(off2).slice(0, 12) + ' vs ' + sha(off).slice(0, 12));
    await set('weather', 'mist'); const mOff = await frame('mist-off'); await set('distantLights', 'on'); const mOn = await frame('mist-on');
    const cm = await cmpX(mOff, mOn);
    ok('TOWN mist: the air hides them (under 5 percent of the clear-air brightening)', cm.gain < 0.05 * c.gain, JSON.stringify({ mist: cm.gain, clear: c.gain }));
    console.log('DATA ' + JSON.stringify({ clear: c, mist: cm }));
    ok('TOWN no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) { console.log('[FAIL] TOWN exception: ' + (e && e.stack || e)); fails++; }
  if (browser) await browser.close().catch(() => {});
  console.log(fails ? 'TOWN FAILED ' + fails : 'TOWN all asserted checks passed');
  process.exit(fails ? 1 : 0);
})();
