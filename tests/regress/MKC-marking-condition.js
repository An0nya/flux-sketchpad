// MKC page checks: the marking condition (options markingCondition / markingWet, MARKCOND), GPU renderer, wet road (0.6), GGX streaks, sodium street lamps,
// no traffic, exposure fixed. Off must be the shipped picture: the MARKFADE define is absent and the material table unchanged.
//  1. both unset equal both set to their defaults ('new', 'off'), byte for byte.
//  2. worn darkens and never brightens; faded darkens more than worn and never brightens (bare patches are asphalt, darker than paint).
//  3. wet markings 'standard' darkens and never brightens (wet road); 'reflective' darkens less than 'standard'.
//  4. back to the defaults equals the first frame, bytes (the define comes off again).
//  5. (env HEAD_PORT) the default frame equals the same frame served from a HEAD copy without this change, bytes.
//  6. no page errors.
// Run: python3 tests/serve.py <port> ; PLAYWRIGHT=... [HEAD_PORT=<port of a HEAD copy>] node tests/regress/MKC-marking-condition.js <port>   (env SHOTS=<dir> saves the frames)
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
      for (const k of ['markingCondition', 'markingWet']) delete u.dvOpts[k];
      const tile = Array.from({ length: 200 }, (_, k) => D.roadTile(7, k)).find((t) => t.kind === 'straight' || t.kind === 'road');
      Object.assign(u.dvAnim, { view: 'anim', dist: (tile ? tile.s0 : 400) + 20, t: 2, playing: false });
      u.redrawSpec();
    });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' || RF.DriveAnim.stats().gpuFailure, null, { timeout: 120000 }).catch(() => {});
    await sleep(2500);
    }
    ok('MKC GPU renderer is on', (await page.evaluate(() => RF.DriveAnim.stats().renderer)) === 'three');
    const frame = async (name) => {
      let prev = null, b = null;
      for (let i = 0; i < 14; i++) {
        await sleep(1200);
        const dims = await page.evaluate(() => { const V = RF.DriveAnim._.V, c = [...document.querySelectorAll('canvas')].find((x) => x !== V.canvas && x.width === V.canvas.width && x.height === V.canvas.height && getComputedStyle(x).visibility !== 'hidden') || V.canvas; Object.assign(c.style, { position: 'fixed', left: '0px', top: '0px', margin: '0px', zIndex: '99999' }); return [c.clientWidth, c.clientHeight]; });
        b = await page.screenshot({ clip: { x: 0, y: 0, width: dims[0], height: dims[1] } });
        const h = sha(b); if (h === prev) break; prev = h;
      }
      if (SHOTS && name) fs.writeFileSync(path.join(SHOTS, 'MKC-' + name + '.png'), b);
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
    await set('markingCondition', 'new'); await set('markingWet', 'off');
    const def = await frame('defaults-set');
    ok('MKC unset equals the defaults set (bytes)', sha(dflt) === sha(def), sha(dflt).slice(0, 12) + ' vs ' + sha(def).slice(0, 12));
    await set('markingCondition', 'worn'); const wn = await frame('worn'); const cw = await cmpX(wn, def);
    ok('MKC worn darkens, never brightens', cw.gain > 0 && cw.dark === 0, JSON.stringify(cw));
    await set('markingCondition', 'faded'); const fd = await frame('faded'); const cf = await cmpX(fd, def);
    ok('MKC faded darkens more than worn, never brightens', cf.gain > cw.gain && cf.dark === 0, JSON.stringify(cf));
    await set('markingCondition', 'new');
    await set('markingWet', 'standard'); const ws = await frame('wet-standard'); const cs = await cmpX(ws, def);
    ok('MKC wet markings standard darkens, never brightens', cs.gain > 0 && cs.dark === 0, JSON.stringify(cs));
    await set('markingWet', 'reflective'); const wr = await frame('wet-reflective'); const cr = await cmpX(wr, def);
    ok('MKC wet-reflective darkens less than standard', cr.gain < cs.gain && cr.dark === 0, JSON.stringify(cr));
    await set('markingWet', 'off'); const back = await frame('back');
    ok('MKC back to the defaults equals the first frame (bytes)', sha(back) === sha(dflt), sha(back).slice(0, 12) + ' vs ' + sha(dflt).slice(0, 12));
    console.log('DATA ' + JSON.stringify({ worn: cw, faded: cf, wetStandard: cs, wetReflective: cr }));
    if (process.env.HEAD_PORT) {
      const p2 = await (await browser.newContext({ viewport: { width: 1920, height: 1400 } })).newPage(); const keep = page; page = p2;   // the same setup on the HEAD copy
      await setup(process.env.HEAD_PORT); const head = await frame('head');
      ok('MKC default frame equals the HEAD copy (bytes)', sha(head) === sha(dflt), sha(head).slice(0, 12) + ' vs ' + sha(dflt).slice(0, 12)); page = keep;
    }
    ok('MKC no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) { console.log('[FAIL] MKC exception: ' + (e && e.stack || e)); fails++; }
  if (browser) await browser.close().catch(() => {});
  console.log(fails ? 'MKC FAILED ' + fails : 'MKC all asserted checks passed');
  process.exit(fails ? 1 : 0);
})();
