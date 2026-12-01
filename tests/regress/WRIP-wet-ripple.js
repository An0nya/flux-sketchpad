// WRIP page checks: the streak ripple (option wetRipple, WETRIPPLE), GPU renderer, wet road (0.6), GGX streaks (length 0.06, width 0.05),
// sodium street lamps, no traffic, exposure fixed. Off must be the shipped picture: the WETRIPPLE define is absent.
//  1. unset equals wetRipple 0, byte for byte.
//  2. wetRipple 1 changes the frame; frames 2 m further on (SHOTS) let you check by eye that the bands move with the road.
//  3. back to 0 equals the first frame, bytes (the define comes off again).
//  4. (env HEAD_PORT) the default frame equals the same frame served from a HEAD copy without this change, bytes.
//  5. no page errors.
// Run: python3 tests/serve.py <port> ; PLAYWRIGHT=... [HEAD_PORT=<port of a HEAD copy>] node tests/regress/WRIP-wet-tune.js <port>   (env SHOTS=<dir> saves the frames)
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
      for (const k of ['wetGain', 'wetTail', 'wetRoughDry', 'wetRipple', 'wetRippleSize', 'wetWobble']) delete u.dvOpts[k]; Object.assign(u.dvOpts, { wetAlong: 0.06, wetAcross: 0.05 });
      const tile = Array.from({ length: 200 }, (_, k) => D.roadTile(7, k)).find((t) => t.kind === 'straight' || t.kind === 'road');
      Object.assign(u.dvAnim, { view: 'anim', dist: (tile ? tile.s0 : 400) + 20, t: 2, playing: false });
      u.redrawSpec();
    });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' || RF.DriveAnim.stats().gpuFailure, null, { timeout: 120000 }).catch(() => {});
    await sleep(2500);
    }
    ok('WRIP GPU renderer is on', (await page.evaluate(() => RF.DriveAnim.stats().renderer)) === 'three');
    const frame = async (name) => {
      let prev = null, b = null;
      for (let i = 0; i < 14; i++) {
        await sleep(1200);
        const dims = await page.evaluate(() => { const V = RF.DriveAnim._.V, c = [...document.querySelectorAll('canvas')].find((x) => x !== V.canvas && x.width === V.canvas.width && x.height === V.canvas.height && getComputedStyle(x).visibility !== 'hidden') || V.canvas; Object.assign(c.style, { position: 'fixed', left: '0px', top: '0px', margin: '0px', zIndex: '99999' }); return [c.clientWidth, c.clientHeight]; });
        b = await page.screenshot({ clip: { x: 0, y: 0, width: dims[0], height: dims[1] } });
        const h = sha(b); if (h === prev) break; prev = h;
      }
      if (SHOTS && name) fs.writeFileSync(path.join(SHOTS, 'WRIP-' + name + '.png'), b);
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
    await set('wetRipple', 0); const z = await frame('zero');
    ok('WRIP unset equals wetRipple 0 (bytes)', sha(dflt) === sha(z), sha(dflt).slice(0, 12) + ' vs ' + sha(z).slice(0, 12));
    await set('wetRipple', 1); const on = await frame('on');
    ok('WRIP wetRipple 1 changes the frame', sha(on) !== sha(dflt));
    const c = await cmp(dflt, on); console.log('DATA ' + JSON.stringify(c));
    await page.evaluate(() => { RF.UI.dvAnim.dist += 2; RF.UI.redrawSpec(); }); await frame('on-plus2m');
    await set('wetRipple', 0); await frame('off-plus2m');
    await page.evaluate(() => { RF.UI.dvAnim.dist -= 2; RF.UI.redrawSpec(); });
    const back = await frame('back');
    ok('WRIP back to 0 equals the first frame (bytes)', sha(back) === sha(dflt), sha(back).slice(0, 12) + ' vs ' + sha(dflt).slice(0, 12));
    // RIPSIZE / WOBBLE (12-01)
    await set('wetRipple', 1); await set('wetRippleSize', 4); const s4 = await frame('size4');
    ok('WRIP size 4 equals ripple on (bytes)', sha(s4) === sha(on), sha(s4).slice(0, 12) + ' vs ' + sha(on).slice(0, 12));
    await set('wetRippleSize', 0.6); const s06 = await frame('size06'); ok('WRIP size 0.6 changes the frame', sha(s06) !== sha(on));
    await set('wetRippleSize', 4); await set('wetRipple', 0); await set('wetWobble', 1); const wb = await frame('wobble'); ok('WRIP wetWobble 1 changes the frame', sha(wb) !== sha(dflt));
    await set('wetWobble', 0); const back2 = await frame('back2'); ok('WRIP wobble back to 0 equals the first frame (bytes)', sha(back2) === sha(dflt));
    if (process.env.HEAD_PORT) {
      const p2 = await (await browser.newContext({ viewport: { width: 1920, height: 1400 } })).newPage(); const keep = page; page = p2;   // the same setup on the HEAD copy
      await setup(process.env.HEAD_PORT); const head = await frame('head');
      ok('WRIP default frame equals the HEAD copy (bytes)', sha(head) === sha(dflt), sha(head).slice(0, 12) + ' vs ' + sha(dflt).slice(0, 12)); page = keep;
    }
    ok('WRIP no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) { console.log('[FAIL] WRIP exception: ' + (e && e.stack || e)); fails++; }
  if (browser) await browser.close().catch(() => {});
  console.log(fails ? 'WRIP FAILED ' + fails : 'WRIP all asserted checks passed');
  process.exit(fails ? 1 : 0);
})();
