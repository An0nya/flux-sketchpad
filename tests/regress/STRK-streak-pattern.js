// STRK page checks: wet streaks that follow the street lamp light pattern (option streakLampPattern, STREAKPAT) and blocked streaks
// (option streakOcclusion, STREAKOCC), GPU renderer, Anya's forest t-junction state (tests/states/state-forest-tjunction.json: sodium lamps,
// road lamp light = table, lamp class III) made wet (wetness 0.6, wet sheen, GGX), TAA, far stagger and the own-beam air (scatter) off.
//  1. both unset equal both off, byte for byte.
//  2. streakLampPattern on changes the frame; off again equals off (the define comes off).
//  3. with road lamp light = flat (not the table) streakLampPattern on is byte-identical to off: the pattern needs the table.
//  4. streakOcclusion on never brightens a pixel (it only removes streaks); off again equals off. The number of reflection sources it drops is DATA.
//  5. (env HEAD_PORT) the default frame equals the same frame served from a HEAD copy without this change, bytes.
//  6. no page errors.
// Run: python3 tests/serve.py <port> ; PLAYWRIGHT=... [HEAD_PORT=<port>] node tests/regress/STRK-streak-pattern.js <port>   (env SHOTS=<dir> saves the frames)
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const errors = [], sha = (b) => crypto.createHash('sha256').update(b).digest('hex'), SHOTS = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STATE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'states', 'state-forest-tjunction.json'), 'utf8'));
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
      const d = JSON.parse(JSON.stringify(STATE)); Object.assign(d.options, { haloTaa: 'off', haloFarStagger: 'off', wet: true, wetness: 0.6, wetSheen: true, wetModel: 'ggx', playing: false, scatter: 0 });   // scatter 0: the own-beam air table builds over several frames (its cache), which a settled-frame check cannot see
      delete d.options.streakLampPattern; delete d.options.streakOcclusion;
      await page.evaluate((d) => { const V = RF.DriveAnim._.V; return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v)); }, d);
      await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' || RF.DriveAnim.stats().gpuFailure, null, { timeout: 120000 }).catch(() => {});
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
      if (SHOTS && name) fs.writeFileSync(path.join(SHOTS, 'STRK-' + name + '.png'), b);
      return b;
    };
    const page = await open(port);
    ok('STRK GPU renderer is on', (await page.evaluate(() => RF.DriveAnim.stats().renderer)) === 'three');
    const set = (k, v) => page.evaluate(([k, v]) => RF.DriveAnim._.V.setOwn(k, v), [k, v]).then(() => sleep(800));
    const cmpX = (base, x) => page.evaluate(async ({ a, b }) => {
      const load = async (s) => { const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], { type: 'image/png' })); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
      const A = await load(a), B = await load(b); let gain = 0, dark = 0, drop = 0;
      const cut = Math.floor(A.length / 4 * 0.86);   // the bottom ~14 % is the stats line (its text changes frame to frame)
      for (let i = 0; i < cut * 4; i += 4) for (let c = 0; c < 3; c++) { const d = B[i + c] - A[i + c]; if (d > 0) { gain += d; } else if (d < 0) { dark++; drop -= d; } }
      return { brighterSum: gain, darkerCh: dark, darkerSum: drop };
    }, { a: base.toString('base64'), b: x.toString('base64') });
    const dflt = await frame(page, 'default');
    await set('streakLampPattern', false); await set('streakOcclusion', false); const off = await frame(page, 'off');
    ok('STRK both unset equal both off (bytes)', sha(dflt) === sha(off), sha(dflt).slice(0, 12) + ' vs ' + sha(off).slice(0, 12));
    await set('streakLampPattern', true); const pat = await frame(page, 'pattern'); const cp = await cmpX(off, pat);
    ok('STRK streakLampPattern on changes the frame', sha(pat) !== sha(off), JSON.stringify(cp));
    await set('streakLampPattern', false); const off2 = await frame(page, 'off2');
    ok('STRK pattern off again equals off (bytes)', sha(off2) === sha(off));
    await set('lampRoad', 'off'); const flatOff = await frame(page, 'flat-off'); await set('streakLampPattern', true); const flatOn = await frame(page, 'flat-on');
    ok('STRK road lamp light off: pattern on = off (bytes; needs the table)', sha(flatOn) === sha(flatOff));
    await set('streakLampPattern', false); await set('lampRoad', 'table');
    await set('streakOcclusion', true); const occ = await frame(page, 'occlusion'); const co = await cmpX(off, occ);
    ok('STRK streakOcclusion on never brightens a pixel', co.brighterSum === 0, JSON.stringify(co));
    await set('streakOcclusion', false); const off3 = await frame(page, 'off3');
    ok('STRK occlusion off again equals off (bytes)', sha(off3) === sha(off));
    console.log('DATA ' + JSON.stringify({ pattern: cp, occlusion: co, occlusionChanged: sha(occ) !== sha(off) }));
    if (process.env.HEAD_PORT) { const hp = await open(process.env.HEAD_PORT); const head = await frame(hp, 'head');
      ok('STRK default frame equals the HEAD copy (bytes)', sha(head) === sha(dflt), sha(head).slice(0, 12) + ' vs ' + sha(dflt).slice(0, 12)); }
    ok('STRK no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) { console.log('[FAIL] STRK exception: ' + (e && e.stack || e)); fails++; }
  if (browser) await browser.close().catch(() => {});
  console.log(fails ? 'STRK FAILED ' + fails : 'STRK all asserted checks passed');
  process.exit(fails ? 1 : 0);
})();
