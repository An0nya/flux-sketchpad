// FF (option haloFarFine off|1|2; js/drive-three-halo.js ensure/drawBoundL/prefixL/blurBinsL, the FF head of the table pass, the mixed-layout lookup in the
// #ifdef HALO_TAA block of drive-three-shaders.js): the last 1 or 2 depth bins are tiles at twice the table resolution, packed after the coarse tiles.
// Checks (the FS / TAA scene, mountain-pass dip and flat):
//   (a) off: haloState().fine is null; off after an FF run gives the byte-identical table and image;
//   (b) FF 1 / 2: the layout is (N - F) coarse tiles + F fine tiles (2x each axis), the image is finite and differs from off;
//   (c) exact culling draws the same FF table as no culling (the per-bin rectangles are scaled right for the fine tiles);
//   (d) composes with TAA (history fills, layout kept) and far stagger; polar is ignored; moment2 ignores FF;
//   (b2) control: with SL_FF_SCALE = 1 (fine tiles at the coarse size) FF equals off, so any FF difference is resolution, not plumbing;
//   (e) Anya's straight at 2033 m, 6 bins / refine 32, table 1/4: reported (all 1/4, 1/4 + FF2, all 1/2); FF2 must not be worse than the worse of the two.
// Run: python3 tests/serve.py <port>, then node tests/regress/FF-far-fine.js <port>    (real GPU: ANGLE Metal, STANDARDS 2.3)
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const fs = require('fs'), path = require('path');
const port = +(process.argv[2] || 8806);
const scene = fs.readFileSync(path.join(__dirname, '../fixtures/MG2-default-lamp.json'), 'utf8');
const straight = JSON.parse(fs.readFileSync(path.join(__dirname, '../../experiments/halo-perf/state-straight-2033m.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [], ok = (name, pass, detail) => { checks.push(!!pass); console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
const f32 = (b64) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
const half = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15); };
const tableRel = (a, b) => { const A = Buffer.from(a, 'base64'), B = Buffer.from(b, 'base64'); if (A.length !== B.length) return Infinity; const ua = new Uint16Array(A.buffer, A.byteOffset, A.length / 2), ub = new Uint16Array(B.buffer, B.byteOffset, B.length / 2); let mx = 0, d = 0; for (let i = 0; i < ua.length; i++) { if (i % 4 === 3) continue; const x = half(ua[i]), y = half(ub[i]); mx = Math.max(mx, Math.abs(x)); d = Math.max(d, Math.abs(x - y)); } return mx ? d / mx : d; };
const rel = (A, B, O) => { let e = 0, h = 0; for (let i = 0; i < A.length; i++) { e += Math.abs(A[i] - B[i]); h += Math.abs(B[i] - O[i]); } return h ? e / h : e; };
const errors = [];
(async () => {
  const browser = await pw.chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: 912, height: 760 } });
    await page.addInitScript(() => localStorage.clear());
    await page.addInitScript(() => { globalThis.SL_FS_MIN = 1; });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF && RF.UI && RF.UI.loadScene);
    await page.evaluate((s) => RF.UI.loadScene(RF.State.deserialize(s), 'FF-far-fine'), scene);
    await page.addScriptTag({ url: '/tests/drive-three-page.js' }); await page.addScriptTag({ url: '/tests/touge-page.js' });
    await page.evaluate(() => TGPage.ready()); await sleep(1500);
    const set = (o) => page.evaluate((o) => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries(o)) V.setOwn(k, v); }, o);
    await set({ trafficBeams: true, oncoming: true, preceding: false, seed: 1, visibility: 60, trafficHalo: 16, samples: '1', lampCone: 'off', haloPolar: 'off', haloFarStagger: 'off', haloTaa: 'off', haloFarFine: 'off', haloFarFrom: 20, haloMoment: 'on', haloBins: 12 });
    const pose = (d) => page.evaluate(async (dd) => { RF.UI.dvAnim.dist = dd; RF.UI.redrawSpec(); await new Promise((r) => setTimeout(r, 1200)); }, d);
    const build = (n = 1) => page.evaluate((n) => {
      const A = RF.DriveAnim._; for (let i = 0; i < n; i++) A.frame();
      const T = A.V.three, c = T.haloTableBytes('cum'), s = T.haloState(), hdr = A.readHdr(), L = new Float32Array(hdr.length / 4); let bad = 0;
      for (let i = 0; i < L.length; i++) { L[i] = 0.2126 * hdr[4 * i] + 0.7152 * hdr[4 * i + 1] + 0.0722 * hdr[4 * i + 2]; if (!Number.isFinite(L[i])) bad++; }
      const u8 = new Uint8Array(L.buffer); let b = ''; for (let i = 0; i < u8.length; i += 8192) b += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
      return { cum: c && c.b64, on: s.on, fine: s.fine, taa: s.taa, far: s.far, polar: s.polar, polars: s.polars, bins: s.bins || null, img: btoa(b), bad };
    }, n);
    for (const [name, d] of [['pass_dip_1332', 1332], ['flat_60', 60]]) {
      if (name === 'flat_60') await set({ mountainPass: false });
      await set({ haloFarFine: 'off', scatterCull: 'off' }); await pose(d);
      const off1 = await build(2);
      await set({ trafficHalo: 0 }); await sleep(300); const dark = await build(2); await set({ trafficHalo: 16 }); await sleep(300);
      const O = f32(dark.img), L0 = f32(off1.img);
      ok(name + ': off: no fine state', off1.on === 1 && off1.fine === null, { fine: off1.fine });
      for (const F of [1, 2]) {
        await set({ haloFarFine: String(F) }); await sleep(300);
        const r = await build(2), f = r.fine;
        ok(name + ': FF ' + F + ': layout (12 - ' + F + ') coarse + ' + F + ' fine tiles at 2x', !!f && f.n === F && f.fine[0] === 2 * f.tab[0] && f.fine[1] === 2 * f.tab[1] && f.size[0] === (12 - F) * f.tab[0] + F * f.fine[0] && f.size[1] === f.fine[1], f);
        const dv = rel(f32(r.img), L0, O);
        ok(name + ': FF ' + F + ': the image is finite' + (name === 'pass_dip_1332' ? ' and moved' : '') + ' (' + (100 * dv).toFixed(2) + ' % of the halo light; the flat pose has no car in the far bins)', r.bad === 0 && (name !== 'pass_dip_1332' || dv > 1e-4), { bad: r.bad, dv });
        await page.evaluate(() => { globalThis.SL_FF_SCALE = 1; }); await sleep(300); const rs = await build(2); await page.evaluate(() => { delete globalThis.SL_FF_SCALE; }); await sleep(300);
        const ds = rel(f32(rs.img), L0, O);
        ok(name + ': FF ' + F + ' control (fine tiles at the coarse size): the image equals off (' + (100 * ds).toFixed(4) + ' %): layout, running totals and lookup are exact', ds < 1e-3, { ds });
        await set({ scatterCull: 'exact' }); await sleep(300); const rc = await build(2); await set({ scatterCull: 'off' }); await sleep(300);
        const tr = tableRel(r.cum, rc.cum);
        ok(name + ': FF ' + F + ': exact culling draws the same table as no culling (rgb rel ' + tr.toExponential(2) + ')', tr < 4e-3, { tr });
      }
      await set({ haloFarFine: '2', haloTaa: '3' }); await sleep(300);
      { const r = await build(5); ok(name + ': FF + TAA 3: history full, layout kept, image finite', !!r.taa && r.taa.valid === 3 && !!r.fine && r.fine.n === 2 && r.bad === 0, { taa: r.taa && r.taa.valid, fine: r.fine, bad: r.bad }); }
      await set({ haloTaa: 'off', haloFarStagger: '2' }); await sleep(300);
      { const r = await build(3); ok(name + ': FF + far stagger: both run, image finite', !!r.fine && !!r.far && r.bad === 0, { far: r.far && { active: r.far.active, far: r.far.far }, fine: !!r.fine }); }
      await set({ haloFarStagger: 'off', haloPolar: 'merged' }); await sleep(300);
      { const r = await build(2); ok(name + ': polar is ignored while FF is on', r.polar === null && r.polars === 0 && !!r.fine, { polar: r.polar, polars: r.polars }); }
      await set({ haloPolar: 'off', haloFarFine: 'off' }); await pose(d);
      const off2 = await build(2);
      ok(name + ': off after on: the table and the image are byte-identical to the first off', off2.cum === off1.cum && off2.img === off1.img && off2.fine === null, { table: off2.cum === off1.cum, image: off2.img === off1.img });
    }
    await set({ haloFarFine: '2', haloMoment: 'moment2' }); await sleep(300);
    { const r = await build(2); ok('moment2: FF is ignored', r.fine === null, r.fine); }
    await set({ haloFarFine: 'off', haloMoment: 'on' });
    // (e) Anya's straight, bench profile, 6 bins / refine 8: all 1/4 vs 1/4 + FF2 (and all 1/2 for scale), against cells 1.4 / 32 bins / r256
    await page.evaluate(async (st) => { const V = RF.DriveAnim._.V, d = JSON.parse(JSON.stringify(st)); d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE, { haloFarStagger: 'off', haloTaa: 'off', haloFarFine: 'off', playing: false }); return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v)); }, straight);
    await sleep(5000); await build(10); await sleep(2000);
    await set({ trafficHalo: 0 }); await sleep(300); const So = f32((await build(2)).img);
    const pr = await page.evaluate(() => RF.DriveBench.PROFILE);
    await set({ trafficHalo: pr.trafficHalo, haloDiv: 1.4, haloBins: 32, haloCrossingRefine: 256 }); await sleep(300); const St = f32((await build(2)).img);
    await set({ haloDiv: 4, haloBins: 6, haloCrossingRefine: 32 }); await sleep(300); const e4 = rel(f32((await build(2)).img), St, So);
    await set({ haloDiv: 2 }); await sleep(300); const e2 = rel(f32((await build(2)).img), St, So);
    await set({ haloDiv: 4, haloFarFine: '2' }); await sleep(300); const ef = rel(f32((await build(2)).img), St, So);
    ok('straight 2033 m, 6 bins / r32: 1/4 + FF2 is not worse than the worse of all 1/4 and all 1/2 (1/4 ' + (100 * e4).toFixed(1) + ' %, 1/4+FF2 ' + (100 * ef).toFixed(1) + ' %, 1/2 ' + (100 * e2).toFixed(1) + ' %)', ef <= Math.max(e4, e2) * 1.05, { e4, ef, e2 });
    await set({ haloFarFine: 'off' });
    ok('no page errors', errors.length === 0, errors.slice(0, 3));
    await page.close();
  } catch (e) { ok('run completed', false, String(e)); }
  finally { await browser.close(); }
  const fails = checks.filter((c) => !c).length; console.log(fails ? 'FAILED ' + fails : 'ALL PASS ' + checks.length); process.exit(fails ? 1 : 0);
})();
