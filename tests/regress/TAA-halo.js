// TAA (options haloTaa off|2|3|4, haloTaaJitter; js/drive-three-halo.js taaStore, the #ifdef HALO_TAA lookup in drive-three-shaders.js): the screen table is
// built each frame with a new grid offset and bin-edge scale, copied into one row of a history atlas, and the lookup averages the last N rows.
// Checks (same scene as FS-far-stagger / BJ2, mountain-pass dip and flat):
//   (a) off: haloState().taa is null; off after an on run gives the byte-identical table and HDR image;
//   (b) on, still pose: the history fills to N, the slots carry N different jitters, the image is finite and differs from off;
//   (c) control: with SL_TAA_NOJIT (every slot the same table) the TAA image equals off (the atlas rows, slot offsets and average are read right);
//   (d) haloTaaJitter edges = no grid offset, grid = no edge scale;
//   (e) a scrub (pose jump) drops the history (reset, valid 1);
//   (f) moment2 ignores TAA; far stagger is ignored while TAA is on;
//   (g) Anya's straight at 2033 m, 12 bins / refine 8 (the bin lottery): the TAA 4 image is clearly nearer the reference than off (taa3: 64 % -> 37 %).
// Run: python3 tests/serve.py <port>, then node tests/regress/TAA-halo.js <port>    (real GPU: ANGLE Metal, STANDARDS 2.3)
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const port = +(process.argv[2] || 8806);
const scene = fs.readFileSync(path.join(__dirname, '../fixtures/MG2-default-lamp.json'), 'utf8');
const straight = JSON.parse(fs.readFileSync(path.join(__dirname, '../../experiments/halo-perf/state-straight-2033m.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [], ok = (name, pass, detail) => { checks.push(!!pass); console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
const sha = (b64) => crypto.createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex').slice(0, 16);
const f32 = (b64) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
const rel = (A, B, O) => { let e = 0, h = 0; for (let i = 0; i < A.length; i++) { e += Math.abs(A[i] - B[i]); h += Math.abs(B[i] - O[i]); } return h ? e / h : e; };   // sum |A - B| as a fraction of B's halo light (B - O)
const errors = [];
(async () => {
  const browser = await pw.chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: 912, height: 760 } });
    await page.addInitScript(() => localStorage.clear());
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF && RF.UI && RF.UI.loadScene);
    await page.evaluate((s) => RF.UI.loadScene(RF.State.deserialize(s), 'TAA-halo'), scene);
    await page.addScriptTag({ url: '/tests/drive-three-page.js' }); await page.addScriptTag({ url: '/tests/touge-page.js' });
    await page.evaluate(() => TGPage.ready()); await sleep(1500);
    const set = (o) => page.evaluate((o) => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries(o)) V.setOwn(k, v); }, o);
    await set({ trafficBeams: true, oncoming: true, preceding: false, seed: 1, visibility: 60, trafficHalo: 16, samples: '1', lampCone: 'off', haloPolar: 'off', haloFarStagger: 'off', haloTaa: 'off', haloTaaJitter: 'both', haloMoment: 'on' });
    const pose = (d) => page.evaluate(async (dd) => { RF.UI.dvAnim.dist = dd; RF.UI.redrawSpec(); await new Promise((r) => setTimeout(r, 1200)); }, d);
    // n builds, then the table, the state and the HDR sim image (luminance, as base64 Float32)
    const build = (n = 1) => page.evaluate((n) => {
      const A = RF.DriveAnim._; for (let i = 0; i < n; i++) A.frame();
      const T = A.V.three, c = T.haloTableBytes('cum'), s = T.haloState(), hdr = A.readHdr(), L = new Float32Array(hdr.length / 4); let bad = 0;
      for (let i = 0; i < L.length; i++) { L[i] = 0.2126 * hdr[4 * i] + 0.7152 * hdr[4 * i + 1] + 0.0722 * hdr[4 * i + 2]; if (!Number.isFinite(L[i])) bad++; }
      const u8 = new Uint8Array(L.buffer); let b = ''; for (let i = 0; i < u8.length; i += 8192) b += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
      return { cum: c && c.b64, on: s.on, taa: s.taa, far: s.far, drawn: s.drawn, img: btoa(b), bad };
    }, n);
    for (const [name, d] of [['pass_dip_1332', 1332], ['flat_60', 60]]) {
      if (name === 'flat_60') await set({ mountainPass: false });
      await set({ haloTaa: 'off' }); await pose(d);
      const off1 = await build(2);
      await set({ trafficHalo: 0 }); await sleep(300); const dark = await build(2); await set({ trafficHalo: 16 }); await sleep(300);
      const O = f32(dark.img), L0 = f32(off1.img);
      ok(name + ': off: halo on, no TAA state', off1.on === 1 && off1.taa === null && !!off1.cum, { on: off1.on, taa: off1.taa, drawn: off1.drawn });
      for (const N of [2, 3, 4]) {
        await set({ haloTaa: String(N) }); await sleep(300);
        const r = await build(N + 2), t = r.taa;
        const offs = t ? new Set(t.slots.map((s) => s.off.join() + '|' + s.r.toFixed(6))) : new Set();
        ok(name + ': TAA ' + N + ': the history is full (valid ' + (t && t.valid) + ') and holds ' + N + ' different jitters', !!t && t.n === N && t.valid === N && offs.size === N && t.slots[0].r === 1, t && { valid: t.valid, slots: t.slots, stat: t.stat });
        const dv = rel(f32(r.img), L0, O);
        ok(name + ': TAA ' + N + ': the image is finite and moved (sum |TAA - off| = ' + (100 * dv).toFixed(2) + ' % of the halo light)', r.bad === 0 && dv > 1e-4, { bad: r.bad, dv });
      }
      await page.evaluate(() => { globalThis.SL_TAA_NOJIT = 1; }); await set({ haloTaa: '3' }); await sleep(300);
      { const r = await build(5), dv = rel(f32(r.img), L0, O);
        ok(name + ': control (no jitter): the TAA 3 image equals off (' + (100 * dv).toFixed(4) + ' %; valid ' + (r.taa && r.taa.valid) + ')', !!r.taa && r.taa.valid === 3 && dv < 2e-3, { dv, taa: r.taa && r.taa.slots }); }
      await page.evaluate(() => { delete globalThis.SL_TAA_NOJIT; });
      await set({ haloTaaJitter: 'edges' }); await sleep(300); const je = await build(2);
      await set({ haloTaaJitter: 'grid' }); await sleep(300); const jg = await build(2);
      ok(name + ': jitter edges: no grid offset, an edge scale; grid: no edge scale, a grid offset', je.taa && je.taa.off.join() === '0,0' && jg.taa && jg.taa.sc === 1 && jg.taa.slots.some((s) => s.off.join() !== '0,0'), { edges: je.taa && [je.taa.sc, je.taa.off], grid: jg.taa && [jg.taa.sc, jg.taa.off] });
      await set({ haloTaaJitter: 'both' }); await sleep(300); const rb = await build(4);
      await pose(d + 25); const rj = await build(1);   // the page redraws while the pose settles, so the history may have refilled by now: count the resets instead
      const jb = rb.taa ? rb.taa.stat.jump + rb.taa.stat.gap : 0, ja = rj.taa ? rj.taa.stat.jump + rj.taa.stat.gap : 0;
      ok(name + ': a scrub drops the history (jump + gap resets ' + jb + ' -> ' + ja + ')', !!rj.taa && ja > jb, rj.taa && { before: rb.taa && rb.taa.stat, after: rj.taa.stat });
      await set({ haloTaa: 'off' }); await pose(d);
      const off2 = await build(2);
      ok(name + ': off after on: the table (' + sha(off1.cum) + ') and the image are byte-identical to the first off', off2.cum === off1.cum && off2.img === off1.img && off2.taa === null, { table: off2.cum === off1.cum, image: off2.img === off1.img });
    }
    await set({ haloTaa: '3', haloMoment: 'moment2' }); await sleep(300);
    { const r = await build(2); ok('moment2: TAA is ignored', r.taa === null, r.taa); }
    await set({ haloMoment: 'on', haloPolar: 'merged' }); await sleep(300);
    { const r = await page.evaluate(() => { RF.DriveAnim._.frame(); RF.DriveAnim._.frame(); const s = RF.DriveAnim._.V.three.haloState(); return { polar: s.polar, polars: (s.polars || []).length, taa: !!s.taa }; }); ok('polar is ignored while TAA is on', r.polar === null && r.polars === 0 && r.taa, r); }
    await set({ haloPolar: 'off', haloFarStagger: '2' }); await sleep(300);
    { const r = await build(3); ok('far stagger is ignored while TAA is on', r.far === null && !!r.taa, { far: r.far, taa: !!r.taa }); }
    await set({ haloTaa: 'off', haloFarStagger: 'off' });
    // (g) the bin lottery: Anya's straight, the bench profile, 12 bins / refine 8, against the reference (cells 1.4, 32 bins, refine 256)
    await page.evaluate(async (st) => { const V = RF.DriveAnim._.V, d = JSON.parse(JSON.stringify(st)); d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE, { haloFarStagger: 'off', haloTaa: 'off', playing: false }); return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v)); }, straight);
    await sleep(5000); await build(10); await sleep(2000);
    await set({ trafficHalo: 0 }); await sleep(300); const So = f32((await build(2)).img);
    const pr = await page.evaluate(() => RF.DriveBench.PROFILE);
    await set({ trafficHalo: pr.trafficHalo, haloDiv: 1.4, haloBins: 32, haloCrossingRefine: 256 }); await sleep(300); const St = f32((await build(2)).img);
    await set({ haloDiv: 2.8, haloBins: 12, haloCrossingRefine: 8 }); await sleep(300); const e1 = rel(f32((await build(2)).img), St, So);
    await set({ haloTaa: '4' }); await sleep(300); const r4 = await build(6), e4 = rel(f32(r4.img), St, So);
    ok('straight 2033 m, 12 bins / r8: TAA 4 is clearly nearer the reference (off ' + (100 * e1).toFixed(1) + ' % -> TAA 4 ' + (100 * e4).toFixed(1) + ' %; taa3 had 64 -> 37)', e4 < 0.8 * e1 && r4.taa && r4.taa.valid === 4, { e1, e4, valid: r4.taa && r4.taa.valid });
    await set({ haloTaa: 'off' });
    ok('no page errors', errors.length === 0, errors.slice(0, 3));
    await page.close();
  } catch (e) { ok('run completed', false, String(e)); }
  finally { await browser.close(); }
  const fails = checks.filter((c) => !c).length; console.log(fails ? 'FAILED ' + fails : 'ALL PASS ' + checks.length); process.exit(fails ? 1 : 0);
})();
