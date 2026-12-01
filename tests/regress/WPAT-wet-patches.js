// WPAT page checks: the patchy wet road (option wetPatches, WETPATCH), GPU renderer, wet road (0.6), GGX streaks, sodium street lamps, no traffic, exposure fixed.
// Off must be the shipped picture: the WETPATCH define is absent.
//  1. unset equals false set, byte for byte.
//  2. on changes the frame, both ways (puddles brighten streaks and darken drained spots); a dry road with it on equals the dry road off (no define).
//  3. back to off equals the first frame, bytes (the define comes off again).
//  4. (env HEAD_PORT) the default frame equals the same frame served from a HEAD copy without this change, bytes.
//  5. no page errors.
// Run: python3 tests/serve.py <port> ; PLAYWRIGHT=... [HEAD_PORT=<port of a HEAD copy>] node tests/regress/WPAT-wet-patches.js <port>   (env SHOTS=<dir> saves the frames)
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const errors = [], sha = (b) => crypto.createHash('sha256').update(b).digest('hex'), SHOTS = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (name, cond, detail) => { console.log((cond ? '[PASS] ' : '[FAIL] ') + name + (detail === undefined ? '' : '  - ' + detail)); if (!cond) fails++; };
const port = process.argv[2];
(async () => {
  let browser = null, page = null;
  try {
    browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
    page = await (await browser.newContext({ viewport: { width: 1920, height: 1400 } })).newPage();
    await setup(port);
    async function setup(pt) {
    await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));
    page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('http://127.0.0.1:' + pt + '/index.html'); await page.waitForFunction(() => window.RF?.UI?.loadScene, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => {
      const u = RF.UI, D = RF.DriveAnim;
      Object.assign(u.dvOpts, { scene: 'road', tiles: true, seed: 7, gpuRenderer: true, detailedModels: true, deerBehaviour: false, animals: false, people: false, trafficLogic: false, oncoming: false, preceding: false,
        signalConesOn: false, lampCone: 'off', glare: 'off', wet: true, wetSheen: true, wetness: 0.6, wetModel: 'ggx', streetLamps: 'sodium', visibility: 3000, weather: 'legacy', scatter: 0, haloTaa: 'off', haloFarStagger: 'off', expMode: 'fixed', ev: 1 });
      delete u.dvOpts.wetPatches;
      const tile = Array.from({ length: 200 }, (_, k) => D.roadTile(7, k)).find((t) => t.kind === 'straight' || t.kind === 'road');
      Object.assign(u.dvAnim, { view: 'anim', dist: (tile ? tile.s0 : 400) + 20, t: 2, playing: false });
      u.redrawSpec();
    });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' || RF.DriveAnim.stats().gpuFailure, null, { timeout: 120000 }).catch(() => {});
    await sleep(2500);
    }
    ok('WPAT GPU renderer is on', (await page.evaluate(() => RF.DriveAnim.stats().renderer)) === 'three');
    const frame = async (name) => {
      let prev = null, b = null;
      for (let i = 0; i < 14; i++) {
        await sleep(1200);
        const dims = await page.evaluate(() => { const V = RF.DriveAnim._.V, c = [...document.querySelectorAll('canvas')].find((x) => x !== V.canvas && x.width === V.canvas.width && x.height === V.canvas.height && getComputedStyle(x).visibility !== 'hidden') || V.canvas; Object.assign(c.style, { position: 'fixed', left: '0px', top: '0px', margin: '0px', zIndex: '99999' }); return [c.clientWidth, c.clientHeight]; });
        b = await page.screenshot({ clip: { x: 0, y: 0, width: dims[0], height: dims[1] } });
        const h = sha(b); if (h === prev) break; prev = h;
      }
      if (SHOTS && name) fs.writeFileSync(path.join(SHOTS, 'WPAT-' + name + '.png'), b);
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
    const cmp = async (a, b) => { const c = await cmpX(a, b); const d = await cmpX(b, a); return { up: c.gain, down: d.gain, upPx: c.dark === 0 ? 0 : -1, lit: c.lit, darkCh: c.dark, brightCh: d.dark }; };
    const dflt = await frame('default');
    await set('wetPatches', false); const def = await frame('false-set');
    ok('WPAT unset equals false set (bytes)', sha(dflt) === sha(def), sha(dflt).slice(0, 12) + ' vs ' + sha(def).slice(0, 12));
    await set('wetPatches', true); const on = await frame('on'); const up = await cmpX(def, on), down = await cmpX(on, def);
    ok('WPAT on changes the frame both ways (puddles brighter, drained spots darker)', up.gain > 0 && down.gain > 0, JSON.stringify({ up, down }));
    await set('wetness', 0); const dryOn = await frame('dry-on'); await set('wetPatches', false); const dryOff = await frame('dry-off');
    ok('WPAT dry road: on equals off (bytes)', sha(dryOn) === sha(dryOff), sha(dryOn).slice(0, 12) + ' vs ' + sha(dryOff).slice(0, 12));
    await set('wetness', 0.6); const back = await frame('back');
    ok('WPAT back to off equals the first frame (bytes)', sha(back) === sha(dflt), sha(back).slice(0, 12) + ' vs ' + sha(dflt).slice(0, 12));
    console.log('DATA ' + JSON.stringify({ up, down }));
    if (process.env.HEAD_PORT) {
      const p2 = await (await browser.newContext({ viewport: { width: 1920, height: 1400 } })).newPage(); const keep = page; page = p2;   // the same setup on the HEAD copy
      await setup(process.env.HEAD_PORT); const head = await frame('head');
      ok('WPAT default frame equals the HEAD copy (bytes)', sha(head) === sha(dflt), sha(head).slice(0, 12) + ' vs ' + sha(dflt).slice(0, 12)); page = keep;
    }
    ok('WPAT no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) { console.log('[FAIL] WPAT exception: ' + (e && e.stack || e)); fails++; }
  if (browser) await browser.close().catch(() => {});
  console.log(fails ? 'WPAT FAILED ' + fails : 'WPAT all asserted checks passed');
  process.exit(fails ? 1 : 0);
})();
