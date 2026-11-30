// LCR page checks: the low-res lamp cone (option lampConeRes) on the GPU drive renderer, urban tile at night, sodium street lamps, mist (visibility 200).
//  1. the default (lampConeRes unset) equals 'legacy' byte for byte, and legacy after the low-res modes equals the first legacy frame (no stale state).
//  2. each low-res mode (half, quarter, eighth): draws (low-res stats move, lamps listed), never darkens a pixel against the mist alone, and the
//     cone's brightening summed over the frame is within [0.7, 1.3] of legacy's. Split by screen half (top = sky and lamps, bottom = road) as DATA.
//  3. DATA (not asserted): per-pixel difference against legacy (p99, max), and real-frame ms per mode (timeFrame, this machine's GPU, not the phone).
//  4. mountain pass (pass frame: car-frame projection, ribbon depth copy) at E2's lit curve pose (d = 980, three heads 109-189 m ahead), visibility 1000:
//     quarter draws, never darkens, and its brightening is within [0.7, 1.3] of legacy's.
// Run: python3 tests/serve.py <port> ; PLAYWRIGHT=... node tests/regress/LCR-lamp-cone-res.js <port>   (env SHOTS=<dir> saves the frames)
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const errors = [];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const SHOTS = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (name, cond, detail) => { console.log((cond ? '[PASS] ' : '[FAIL] ') + name + (detail === undefined ? '' : '  - ' + detail)); if (!cond) fails++; };
const port = process.argv[2];
async function open(p) {
  const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 1400 } })).newPage();
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://127.0.0.1:' + p + '/index.html'); await page.waitForFunction(() => window.RF?.UI?.loadScene, null, { timeout: 60000 });
  await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
  await page.setViewportSize({ width: 1920, height: 1400 }); await sleep(1500);
  await page.evaluate(() => {
    const u = RF.UI, D = RF.DriveAnim;
    Object.assign(u.dvOpts, { scene: 'road', gpuRenderer: true, detailedModels: true, deerBehaviour: false, animals: false, people: false, trafficLogic: false, oncoming: false, preceding: false, lampCone: 'off', glare: 'off', wet: false, wetSheen: false, streetLamps: 'sodium', visibility: 200 });
    delete u.dvOpts.lampConeRes;
    const tile = Array.from({ length: 160 }, (_, k) => D.roadTile(7, k)).find((t) => t.kind === 'urban');
    Object.assign(u.dvAnim, { view: 'anim', dist: tile.s0 + 55, t: 2, playing: false });
    u.redrawSpec();
  });
  await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' || RF.DriveAnim.stats().gpuFailure, null, { timeout: 120000 }).catch(() => {});
  await sleep(2500);
  return { browser, page };
}
async function frame(page, name) {   // a frame once it has stopped changing
  let prev = null, b = null;
  for (let i = 0; i < 12; i++) {
    await sleep(1200);
    const dims = await page.evaluate(() => { const c = RF.DriveAnim._.V.canvas; Object.assign(c.style, { position: 'fixed', left: '0px', top: '0px', margin: '0px', zIndex: '99999' }); return [c.width, c.height]; });
    b = await page.screenshot({ clip: { x: 0, y: 0, width: dims[0], height: dims[1] } });
    const h = sha(b); if (h === prev) break; prev = h;
  }
  if (SHOTS && name) fs.writeFileSync(path.join(SHOTS, name + '.png'), b);
  return b;
}
const setO = (page, k, v) => page.evaluate(([k, v]) => RF.DriveAnim._.V.setOwn(k, v), [k, v]).then(() => sleep(600));
// compare: base = mist alone, ref = legacy cone, x = the mode under test. Sums of the brightening (x - base) per screen half, darkened channels, |x - ref| p99/max.
const compare = (page, base, ref, x) => page.evaluate(async ({ a, r, b }) => {
  const load = async (buf) => { const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(buf), (c) => c.charCodeAt(0))], { type: 'image/png' })); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); return { w: c.width, h: c.height, d: g.getImageData(0, 0, c.width, c.height).data }; };
  const A = await load(a), R = await load(r), B = await load(b);
  const s = { refTop: 0, refBot: 0, xTop: 0, xBot: 0, dark: 0 }, diffs = [];
  for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) {
    const k = 4 * (y * A.w + x), top = y < A.h / 2; let dr = 0, dx = 0, dd = 0;
    for (let c = 0; c < 3; c++) { dr += R.d[k + c] - A.d[k + c]; dx += B.d[k + c] - A.d[k + c]; if (B.d[k + c] < A.d[k + c]) s.dark++; dd = Math.max(dd, Math.abs(B.d[k + c] - R.d[k + c])); }
    if (top) { s.refTop += dr; s.xTop += dx; } else { s.refBot += dr; s.xBot += dx; }
    diffs.push(dd);
  }
  diffs.sort((p, q) => p - q);
  const rt = (x, y) => (y > 0 ? +(x / y).toFixed(3) : null);
  return { ratio: rt(s.xTop + s.xBot, s.refTop + s.refBot), ratioTop: rt(s.xTop, s.refTop), ratioBot: rt(s.xBot, s.refBot), dark: s.dark, p99: diffs[Math.floor(0.99 * diffs.length)], max: diffs[diffs.length - 1] };
}, { a: base.toString('base64'), r: ref.toString('base64'), b: x.toString('base64') });
const realMs = (page) => page.evaluate(async () => { await RF.DriveAnim._.timeFrame(8, 2, { real: 40, realWarm: 10 }); const r = RF.DriveAnim._.V.timeRun && RF.DriveAnim._.V.timeRun.real; return r ? { ms: +r.ms.toFixed(2), p95: +r.p95.toFixed(2) } : null; });

(async () => {
  let A = null;
  try {
    A = await open(port);
    const { page } = A;
    const renderer = await page.evaluate(() => RF.DriveAnim.stats().renderer);
    ok('LCR GPU renderer is on', renderer === 'three', renderer);
    const stat = () => page.evaluate(() => RF.DriveAnim._.V.three.lampConeLowStat());
    const base = await frame(page, 'mist-cone-off');
    await setO(page, 'lampCone', 'on');
    const dflt = await frame(page, 'cone-default');
    await setO(page, 'lampConeRes', 'legacy');
    const legacy = await frame(page, 'cone-legacy');
    ok('LCR default (unset) equals legacy (bytes)', sha(dflt) === sha(legacy), sha(dflt).slice(0, 12) + ' vs ' + sha(legacy).slice(0, 12));
    const msLegacy = await realMs(page);
    for (const res of ['half', 'quarter', 'eighth']) {
      const s0 = await stat();
      await setO(page, 'lampConeRes', res);
      const x = await frame(page, 'cone-' + res), s1 = await stat();
      ok('LCR ' + res + ': the low-res path drew (draws moved, lamps listed)', s1.draws > s0.draws && s1.lamps >= 1, JSON.stringify(s1));
      const c = await compare(page, base, legacy, x);
      ok('LCR ' + res + ': never darkens a pixel against the mist alone', c.dark === 0, 'darkened channels ' + c.dark);
      ok('LCR ' + res + ': brightening within [0.7, 1.3] of legacy (whole frame)', c.ratio !== null && c.ratio >= 0.7 && c.ratio <= 1.3, JSON.stringify(c));
      console.log('DATA ' + res + ': ' + JSON.stringify(c) + ', real frames ' + JSON.stringify(await realMs(page)) + ' (legacy ' + JSON.stringify(msLegacy) + ')');
    }
    await setO(page, 'lampConeRes', 'legacy');
    const legacy2 = await frame(page, 'cone-legacy-again');
    ok('LCR legacy after the low-res modes equals the first legacy frame (bytes)', sha(legacy2) === sha(legacy), sha(legacy2).slice(0, 12) + ' vs ' + sha(legacy).slice(0, 12));
    // 4. mountain pass: the pass frame (ribbon depth copy)
    await setO(page, 'mountainPass', true); await setO(page, 'visibility', 1000); await setO(page, 'lampCone', 'off');
    await page.evaluate(() => { RF.UI.dvAnim.dist = 980; RF.UI.redrawSpec(); });
    const pBase = await frame(page, 'pass-mist');
    await setO(page, 'lampCone', 'on'); const pLeg = await frame(page, 'pass-legacy');
    const ps0 = await stat(); await setO(page, 'lampConeRes', 'quarter'); const pQ = await frame(page, 'pass-quarter'); const ps1 = await stat();
    ok('LCR pass frame: quarter runs (draws moved or no lamps in view)', ps1.draws > ps0.draws || ps1.lamps === 0, JSON.stringify(ps1));
    const pc = await compare(page, pBase, pLeg, pQ);
    ok('LCR pass frame: quarter never darkens, brightening within [0.7, 1.3] of legacy', ps1.lamps >= 1 && pc.dark === 0 && pc.ratio !== null && pc.ratio >= 0.7 && pc.ratio <= 1.3, JSON.stringify({ lamps: ps1.lamps, ...pc }));
    ok('LCR no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await A.browser.close();
  } catch (e) {
    console.log('[FAIL] LCR exception: ' + (e && e.stack || e)); fails++;
    if (A) await A.browser.close().catch(() => {});
  }
  console.log(fails ? 'LCR FAILED ' + fails : 'LCR all asserted checks passed');
  process.exit(fails ? 1 : 0);
})();
