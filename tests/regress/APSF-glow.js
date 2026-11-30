// APSF page checks: the multiple-scatter glow (option apsfGlow, js/apsf.js) on the GPU drive renderer, urban tile at night, sodium lamps,
// lamp cone on at quarter res, exposure fixed.
//  1. apsfGlow unset equals 'off' byte for byte, and off again after the glow equals the first off frame (no stale state).
//  2. fog (weather fog, 300 m): the glow draws (sources listed), never darkens a pixel, brightens the frame, and 2x brightens more than 1x.
//  3. haze (5 km): T stays under ~1 out to 1.3 km, so the glow adds almost nothing: under 10 percent of fog's brightening.
//  4. no page errors.
//  DATA: mean brightness off / on with exposure fixed AND with auto exposure (expMode adapt): a screen-wide glow can pull exposure down.
// Run: python3 tests/serve.py <port> ; PLAYWRIGHT=... node tests/regress/APSF-glow.js <port>   (env SHOTS=<dir> saves the frames)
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
        lampCone: 'on', lampConeRes: 'quarter', glare: 'off', wet: false, wetSheen: false, streetLamps: 'sodium', visibility: 200, weather: 'fog', scatter: 0, haloTaa: 'off', haloFarStagger: 'off', expMode: 'fixed', ev: 1 });
      delete u.dvOpts.apsfGlow;
      const tile = Array.from({ length: 160 }, (_, k) => D.roadTile(7, k)).find((t) => t.kind === 'urban');
      Object.assign(u.dvAnim, { view: 'anim', dist: tile.s0 + 55, t: 2, playing: false });
      u.redrawSpec();
    });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' || RF.DriveAnim.stats().gpuFailure, null, { timeout: 120000 }).catch(() => {});
    await sleep(2500);
    ok('APSF GPU renderer is on', (await page.evaluate(() => RF.DriveAnim.stats().renderer)) === 'three');
    const frame = async (name) => {
      let prev = null, b = null;
      for (let i = 0; i < 14; i++) {
        await sleep(1200);
        const dims = await page.evaluate(() => { const V = RF.DriveAnim._.V, c = [...document.querySelectorAll('canvas')].find((x) => x !== V.canvas && x.width === V.canvas.width && x.height === V.canvas.height && getComputedStyle(x).visibility !== 'hidden') || V.canvas; Object.assign(c.style, { position: 'fixed', left: '0px', top: '0px', margin: '0px', zIndex: '99999' }); return [c.clientWidth, c.clientHeight]; });
        b = await page.screenshot({ clip: { x: 0, y: 0, width: dims[0], height: dims[1] } });
        const h = sha(b); if (h === prev) break; prev = h;
      }
      if (SHOTS && name) fs.writeFileSync(path.join(SHOTS, 'APSF-' + name + '.png'), b);
      return b;
    };
    const set = (k, v) => page.evaluate(([k, v]) => RF.DriveAnim._.V.setOwn(k, v), [k, v]).then(() => sleep(800));
    const stat = () => page.evaluate(() => RF.DriveAnim._.V.three.lampConeLowStat());
    // brightening of x over base: sum, darkened channels, mean brightness of each
    const cmp = (base, x) => page.evaluate(async ({ a, b }) => {
      const load = async (s) => { const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], { type: 'image/png' })); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
      const A = await load(a), B = await load(b); let gain = 0, dark = 0, ma = 0, mb = 0;
      for (let i = 0; i < A.length; i += 4) for (let c = 0; c < 3; c++) { const d = B[i + c] - A[i + c]; if (d < 0) dark++; else gain += d; ma += A[i + c]; mb += B[i + c]; }
      const n = A.length / 4 * 3; return { gain, dark, meanOff: +(ma / n).toFixed(2), meanOn: +(mb / n).toFixed(2) };
    }, { a: base.toString('base64'), b: x.toString('base64') });
    const dflt = await frame('fog-default');
    await set('apsfGlow', 'off'); const off = await frame('fog-off');
    ok('APSF default (unset) equals off (bytes)', sha(dflt) === sha(off), sha(dflt).slice(0, 12) + ' vs ' + sha(off).slice(0, 12));
    await set('apsfGlow', '1'); const on1 = await frame('fog-on'); const s1 = await stat();
    await set('apsfGlow', '2'); const on2 = await frame('fog-2x');
    const c1 = await cmp(off, on1), c2 = await cmp(off, on2);
    ok('APSF fog: the glow drew (sources listed)', s1.apsf >= 1, JSON.stringify(s1));
    ok('APSF fog: never darkens a channel, and brightens the frame', c1.dark === 0 && c1.gain > 0, JSON.stringify(c1));
    ok('APSF fog: 2x brightens more than 1x', c2.gain > c1.gain, c1.gain + ' < ' + c2.gain);
    console.log('DATA fog, exposure fixed: ' + JSON.stringify({ x1: c1, x2: c2, sources: s1.apsf }));
    await set('apsfGlow', 'off'); const off2 = await frame('fog-off-again');
    ok('APSF off after the glow equals the first off frame (bytes)', sha(off2) === sha(off), sha(off2).slice(0, 12) + ' vs ' + sha(off).slice(0, 12));
    await set('weather', 'haze'); const hOff = await frame('haze-off'); await set('apsfGlow', '1'); const hOn = await frame('haze-on'); const sh = await stat();
    const ch = await cmp(hOff, hOn);
    ok('APSF haze: under 10 percent of fog\'s brightening (T < 1 for lamps nearer than ~1.3 km)', ch.gain < 0.1 * c1.gain, JSON.stringify({ haze: ch.gain, fog: c1.gain, sources: sh.apsf }));
    await set('weather', 'fog'); await set('expMode', 'adapt'); await set('apsfGlow', 'off'); const aOff = await frame('fog-adapt-off'); await set('apsfGlow', '1'); const aOn = await frame('fog-adapt-on');
    const ca = await cmp(aOff, aOn);
    console.log('DATA fog, auto exposure: ' + JSON.stringify({ meanOff: ca.meanOff, meanOn: ca.meanOn, darkenedChannels: ca.dark }));
    ok('APSF no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) { console.log('[FAIL] APSF exception: ' + (e && e.stack || e)); fails++; }
  if (browser) await browser.close().catch(() => {});
  console.log(fails ? 'APSF FAILED ' + fails : 'APSF all asserted checks passed');
  process.exit(fails ? 1 : 0);
})();
