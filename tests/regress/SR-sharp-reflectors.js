// SR: option sharpReflectors (12-24). Far reflectors and lamps drawn at the canvas resolution when the picture is smaller than the canvas.
// Checks: 1. on, the layer exists, holds light, and the picture gives those discs up; 2. off again, the canvas is the same bytes as before;
//         3. a picture as fine as the canvas makes no layer; 4. no page errors and still on the GPU renderer.
// Run: python3 tests/serve.py <port>, then node tests/regress/SR-sharp-reflectors.js <port>
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +(process.argv[2] || 8806), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [], ok = (name, pass, detail) => { checks.push(!!pass); console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail !== undefined ? ' ' + JSON.stringify(detail).slice(0, 500) : '')); };
const errors = [];
setTimeout(() => { console.log('[FAIL] watchdog: no result after 5 min'); process.exit(1); }, 5 * 60 * 1000).unref();
(async () => {
  const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1900, height: 1200 }, deviceScaleFactor: 2 })).newPage();
    await page.addInitScript(() => localStorage.clear()); page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF && RF.UI && RF.UI.loadScene && RF.DriveAnim, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    const set = (o) => page.evaluate((o) => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries(o)) V.setOwn(k, v); }, o);
    await set({ gpuRenderer: true, playing: false, samples: '1', simCeiling: 'low', glareModel: 'perceptual', gmBloom: false });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' && RF.DriveAnim._.V.three, null, { timeout: 120000 }); await page.evaluate(() => document.querySelector('[data-anim="popout"]').click()); await sleep(2500);
    const shot = () => page.evaluate(() => {
      const A = RF.DriveAnim._, V = A.V; A.frame(); const px = V.gl.readCanvas(), hdr = V.gl.readHdr(); let h = 2166136261, sum = 0, canvas = 0;
      for (let i = 0; i < px.length; i++) h = Math.imul(h ^ px[i], 16777619) >>> 0; for (let i = 0; i < hdr.length; i += 4) sum += hdr[i]; for (let i = 0; i < px.length; i += 4) if (px[i] > 250) canvas++;
      return { h, sum, white: canvas, layer: !!(V.three && V.three.sharpTexture()), canvas: V.p.canvas, sim: [V.p.w, V.p.h], renderer: RF.DriveAnim.stats().renderer };
    });
    const off = await shot(); await set({ sharpReflectors: 'on' }); await sleep(1500); const on = await shot();
    ok('1. on: a canvas-size layer, the picture gives the discs up, less white on the screen', on.layer && !off.layer && on.canvas[0] > on.sim[0] && on.sum < off.sum && on.white > 0 && on.white < off.white, { off, on });
    await set({ sharpReflectors: 'off' }); await sleep(1500); const back = await shot(); ok('2. off again: the same bytes', back.h === off.h && !back.layer, { off: off.h, back: back.h });
    await page.setViewportSize({ width: 1200, height: 860 }); await set({ sharpReflectors: 'on', simCeiling: 'ultra' }); await sleep(2000); const fine = await shot(); ok('3. a picture as fine as the canvas makes no layer', !fine.layer && fine.renderer === 'three', fine);
    // SHARP LINES (12-25): on the endless road a small picture with the option on must match a big one along the lane lines better than the small picture alone
    await page.setViewportSize({ width: 1900, height: 1200 }); await set({ freeRoad: true, mountainPass: true, trafficDensity: 0, glare: 'off', simCeiling: 'native', sharpReflectors: 'off' }); await sleep(5000);
    const px = () => page.evaluate(() => { const A = RF.DriveAnim._, V = A.V; A.frame(); const a = V.gl.readCanvas(), W = V.gl.cw, H = V.gl.ch, o = []; for (let y = Math.round(H * .1); y < H * .4; y += 2) for (let x = 0; x < W; x += 2) o.push(a[4 * (y * W + x) + 1]); return { o, road: !!(RF.Touge && RF.Touge.plan), canvas: V.p.canvas, fail: String(V.gpuFailure || '') }; });
    const big = await px(); await set({ simCeiling: 'tiny' }); await sleep(3000); const small = await px(); await set({ sharpReflectors: 'on' }); await sleep(3000); const lines = await px();
    const far = (q) => q.o.reduce((n, v, i) => n + (Math.abs(v - big.o[i]) > 12 ? 1 : 0), 0) / q.o.length;
    ok('5. lane lines: 360 wide with the layer is closer to the full picture than without', big.road && lines.canvas && !lines.fail && far(lines) < far(small) * 0.7, { small: far(small), lines: far(lines), road: big.road, canvas: lines.canvas, fail: lines.fail });
    ok('4. no page errors, GPU renderer throughout', !errors.length && [off, on, back, fine].every((q) => q.renderer === 'three'), errors);
  } finally { await browser.close(); }
  const bad = checks.filter((x) => !x).length; console.log(bad ? 'FAILED ' + bad : 'all ' + checks.length + ' SR checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('[FAIL] ' + (e.stack || e)); process.exit(1); });
