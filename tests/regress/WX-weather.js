// WX page checks: the weather option (drive.js WEATHER) on the GPU drive renderer, urban tile at night, sodium street lamps, lamp cone on,
// own air beam off for the byte checks (its table builds over a few frames, so a frame can be caught mid-build); checked on its own at the end.
//  1. weather unset equals 'legacy' byte for byte (visibility 200 in both).
//  2. each weather type draws a different frame from legacy (it reaches the picture), with no page errors.
//  3. no stale cache: mist after fog equals mist after legacy (the scatter table and cone are keyed on the weather), and legacy after the
//     weather types equals the first legacy frame.
//  4. the knobs still reach the picture: cone gain 2 brightens; the own-beam uniforms follow the weather and the ones set after them are set.
//  5. UI: the weather select exists; with a weather type set the air visibility select is hidden.
//  DATA: mean brightness of the top half (sky and lamps) and bottom half (road) per type.
// Run: python3 tests/serve.py <port> ; PLAYWRIGHT=... node tests/regress/WX-weather.js <port>   (env SHOTS=<dir> saves the frames)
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
      const u = RF.UI, D = RF.DriveAnim;
      Object.assign(u.dvOpts, { scene: 'road', gpuRenderer: true, detailedModels: true, deerBehaviour: false, animals: false, people: false, trafficLogic: false, oncoming: false, preceding: false,
        lampCone: 'on', glare: 'off', wet: false, wetSheen: false, streetLamps: 'sodium', visibility: 200, scatter: 0, scatterMode: 'table', scatterCache: 'on', scatterCycle: 1, haloTaa: 'off', haloFarStagger: 'off', expMode: 'fixed', ev: 1 });
      delete u.dvOpts.weather;
      const tile = Array.from({ length: 160 }, (_, k) => D.roadTile(7, k)).find((t) => t.kind === 'urban');
      Object.assign(u.dvAnim, { view: 'anim', dist: tile.s0 + 55, t: 2, playing: false });
      u.redrawSpec();
    });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' || RF.DriveAnim.stats().gpuFailure, null, { timeout: 120000 }).catch(() => {});
    await sleep(2500);
    ok('WX GPU renderer is on', (await page.evaluate(() => RF.DriveAnim.stats().renderer)) === 'three');
    const frame = async (name) => {
      let prev = null, b = null;
      for (let i = 0; i < 14; i++) {
        await sleep(1200);
        const dims = await page.evaluate(() => { const V = RF.DriveAnim._.V, c = [...document.querySelectorAll('canvas')].find((x) => x !== V.canvas && x.width === V.canvas.width && x.height === V.canvas.height && getComputedStyle(x).visibility !== 'hidden') || V.canvas; Object.assign(c.style, { position: 'fixed', left: '0px', top: '0px', margin: '0px', zIndex: '99999' }); return [c.clientWidth, c.clientHeight]; });
        b = await page.screenshot({ clip: { x: 0, y: 0, width: dims[0], height: dims[1] } });
        const h = sha(b); if (h === prev) break; prev = h;
      }
      if (SHOTS && name) fs.writeFileSync(path.join(SHOTS, 'WX-' + name + '.png'), b);
      return b;
    };
    const setW = (v) => page.evaluate((v) => RF.DriveAnim._.V.setOwn('weather', v), v).then(() => sleep(800));
    const halves = (b) => page.evaluate(async (s) => { const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], { type: 'image/png' })); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let t = 0, bt = 0; const half = c.width * Math.floor(c.height / 2) * 4; for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; if (i < half) t += v; else bt += v; } const n = c.width * c.height / 2; return { top: +(t / n).toFixed(2), bottom: +(bt / n).toFixed(2) }; }, b.toString('base64'));
    const dflt = await frame('default');
    await setW('legacy'); const legacy = await frame('legacy');
    ok('WX default (unset) equals legacy (bytes)', sha(dflt) === sha(legacy), sha(dflt).slice(0, 12) + ' vs ' + sha(legacy).slice(0, 12));
    console.log('DATA legacy (visibility 200): ' + JSON.stringify(await halves(legacy)));
    const got = {};
    for (const w of ['haze', 'light-mist', 'mist', 'fog', 'dense-fog', 'rain']) {
      await setW(w); const b = await frame(w); got[w] = b;
      ok('WX ' + w + ': the frame differs from legacy', sha(b) !== sha(legacy));
      console.log('DATA ' + w + ': ' + JSON.stringify(await halves(b)));
    }
    // the knobs still reach the picture (a mid-line comment once silenced every uniform after the phase): cone gain and the air beam
    await setW('fog'); const fog1 = await frame();
    await page.evaluate(() => RF.DriveAnim._.V.setOwn('lampConeGain', 2)); await sleep(800); const fogG2 = await frame('fog-cone-gain2');
    await page.evaluate(() => RF.DriveAnim._.V.setOwn('lampConeGain', 1)); await sleep(800);
    ok('WX fog: cone gain 2 brightens the frame', (await halves(fogG2)).top > (await halves(fog1)).top + 1, JSON.stringify([await halves(fog1), await halves(fogG2)]));
    await setW('fog'); await frame(); await setW('mist'); const mistAfterFog = await frame('mist-after-fog');
    await setW('legacy'); const legacy2 = await frame('legacy-again');
    await setW('mist'); const mistAfterLegacy = await frame('mist-after-legacy');
    ok('WX no stale cache: mist after fog equals mist after legacy (bytes)', sha(mistAfterFog) === sha(mistAfterLegacy), sha(mistAfterFog).slice(0, 12) + ' vs ' + sha(mistAfterLegacy).slice(0, 12));
    ok('WX legacy after the weather types equals the first legacy frame (bytes)', sha(legacy2) === sha(legacy), sha(legacy2).slice(0, 12) + ' vs ' + sha(legacy).slice(0, 12));
    const ui = await page.evaluate(() => { const w = document.querySelector('[data-dv="weather"]'), v = document.querySelector('[data-dv="visibility"]'); return { weather: !!w, value: w && w.value, visHidden: v ? v.hidden : null }; });
    ok('WX UI: the weather select shows mist and the visibility select is hidden', ui.weather && ui.value === 'mist' && ui.visHidden === true, JSON.stringify(ui));
    // the own air beam's uniforms follow the weather, and the ones set after the phase on the same line are still set (the mid-line comment bug)
    const su = () => page.evaluate(() => RF.DriveAnim._.V.three.scatUniformsForTest());
    await setW('fog'); const uf = await su(); await setW('legacy'); const ul = await su();
    ok('WX fog: own-beam phase uniforms are the weather type\'s (g 0.9, back -0.6)', Math.abs(uf.gFwd - 0.9) < 1e-6 && Math.abs(uf.gBack + 0.6) < 1e-6 && uf.wFwd > 0.85 && uf.wFwd < 1, JSON.stringify(uf));
    ok('WX legacy: own-beam phase uniforms are SCAT (0.7, -0.4, 0.7)', Math.abs(ul.gFwd - 0.7) < 1e-6 && Math.abs(ul.gBack + 0.4) < 1e-6 && Math.abs(ul.wFwd - 0.7) < 1e-6, JSON.stringify(ul));
    ok('WX: the uniforms after the phase are set (range, near size, wet model)', uf.sMax > 0 && uf.rMin > 0 && uf.wetModel !== undefined && ul.sMax > 0, JSON.stringify({ sMax: uf.sMax, rMin: uf.rMin, wetModel: uf.wetModel }));
    await setW('legacy');
    const ui2 = await page.evaluate(() => { const v = document.querySelector('[data-dv="visibility"]'); return v ? v.hidden : null; });
    ok('WX UI: legacy shows the visibility select again', ui2 === false, String(ui2));
    ok('WX no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) { console.log('[FAIL] WX exception: ' + (e && e.stack || e)); fails++; }
  if (browser) await browser.close().catch(() => {});
  console.log(fails ? 'WX FAILED ' + fails : 'WX all asserted checks passed');
  process.exit(fails ? 1 : 0);
})();
