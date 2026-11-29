// FS (options haloFarStagger, haloFarFrom; js/drive-three-halo.js farDraw): far oncoming lamps are drawn into K round-robin group tables, one group a frame,
// and added to the fresh near-lamp table. Checks (same scene and options as BJ2-halo-table-pin, plus haloFarFrom 20 so the pose has far cars):
//   (a) off: the halo tables hash the same before and after a stagger run (off after on = first off), and haloState().far is null;
//   (b) on, still pose: after K builds every group has been drawn once, so the table equals off up to half-float rounding (the sum order differs);
//       this is the check that no lamp is lost or counted twice by the grouping;
//   (c) on, still pose: later builds redraw only the group whose turn it is (no forced redraws when nothing moves);
//   (d) a jump in the pose (scrub) forces a redraw, and the table again equals off at that pose;
//   (e) haloMoment moment2: the stagger is ignored (far null).
// Run: python3 tests/serve.py <port>, then node tests/regress/FS-far-stagger.js <port>    (real GPU: ANGLE Metal, STANDARDS 2.3)
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const port = +(process.argv[2] || 8806);
const scene = fs.readFileSync(path.join(__dirname, '../fixtures/MG2-default-lamp.json'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [], ok = (name, pass, detail) => { checks.push(!!pass); console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
const half = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15); };
const decode = (b64) => { const b = Buffer.from(b64, 'base64'), u = new Uint16Array(b.buffer, b.byteOffset, b.length / 2), f = new Float64Array(u.length); for (let i = 0; i < u.length; i++) f[i] = half(u[i]); return f; };
// largest difference in the light channels (rgb), relative to the table's largest value; alpha (the first moment) is reported separately
const diff = (a, b) => { let mx = 0, d = 0, mxA = 0, dA = 0; for (let i = 0; i < a.length; i++) { if (i % 4 === 3) { mxA = Math.max(mxA, Math.abs(a[i])); dA = Math.max(dA, Math.abs(a[i] - b[i])); } else { mx = Math.max(mx, Math.abs(a[i])); d = Math.max(d, Math.abs(a[i] - b[i])); } } return { rel: mx ? d / mx : d, relA: mxA ? dA / mxA : dA, max: mx }; };
const TOL = 4e-3;   // half floats carry ~3 decimal digits; adding K + 1 partial tables instead of one running sum moves the last digit
const errors = [];
(async () => {
  const browser = await pw.chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: 912, height: 760 } });
    await page.addInitScript(() => localStorage.clear());
    await page.addInitScript(() => { globalThis.SL_FS_MIN = 1; });   // the fixture has few far cars: let the stagger run with one far lamp (the default minimum is 4, checked at the end)
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF && RF.UI && RF.UI.loadScene);
    await page.evaluate((s) => RF.UI.loadScene(RF.State.deserialize(s), 'FS-far-stagger'), scene);
    await page.addScriptTag({ url: '/tests/drive-three-page.js' }); await page.addScriptTag({ url: '/tests/touge-page.js' });
    await page.evaluate(() => TGPage.ready()); await sleep(1500);
    await page.evaluate(() => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries({ trafficBeams: true, oncoming: true, preceding: false, seed: 1, visibility: 60, trafficHalo: 16, samples: '1', lampCone: 'off', haloPolar: 'off', haloFarStagger: 'off', haloFarFrom: 20, haloMoment: 'on' })) V.setOwn(k, v); });
    const set = (o) => page.evaluate((o) => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries(o)) V.setOwn(k, v); }, o);
    const pose = (d) => page.evaluate(async (dd) => { RF.UI.dvAnim.dist = dd; RF.UI.redrawSpec(); await new Promise((r) => setTimeout(r, 1200)); }, d);
    const build = () => page.evaluate(() => { RF.DriveAnim._.frame(); const T = RF.DriveAnim._.V.three, c = T.haloTableBytes('cum'), s = T.haloState(); return { cum: c && c.b64, on: s.on, far: s.far, drawn: s.drawn }; });
    for (const [name, d] of [['pass_dip_1332', 1332], ['flat_60', 60]]) {
      if (name === 'flat_60') await set({ mountainPass: false });
      await set({ haloFarStagger: 'off' }); await pose(d);
      const off1 = await build();
      ok(name + ': off: halo on, no far state', off1.on === 1 && off1.far === null && !!off1.cum, { on: off1.on, far: off1.far, drawn: off1.drawn });
      for (const K of [2, 3, 8]) {
        await set({ haloFarStagger: String(K) }); await sleep(300);
        let r = null; for (let i = 0; i < K; i++) r = await build();   // the settle redraws may have run builds already; K more cover every group either way
        const dd = diff(decode(off1.cum), decode(r.cum));
        ok(name + ': stagger ' + K + ': has far lamps in groups', r.far && r.far.far > 0 && r.far.groups.length === K, r.far);
        ok(name + ': stagger ' + K + ': after K builds the table equals off (rgb rel ' + dd.rel.toExponential(2) + ', moment rel ' + dd.relA.toExponential(2) + ')', dd.rel < TOL && dd.relA < TOL, dd);
        const st0 = r.far.stat, r2 = await build(), st1 = r2.far.stat;
        ok(name + ': stagger ' + K + ': a still pose redraws only the turn group', r2.far.redo.length === 1 && /:turn$/.test(r2.far.redo[0]) && st1.member === st0.member && st1.jump === st0.jump, { redo: r2.far.redo, before: st0, after: st1 });
        const stJ0 = r2.far.stat;
        await pose(d + 25);   // a scrub with the stagger on: the history crosses it, so the jump (or the changed car set) must force the redraws
        let rj = null; for (let i = 0; i < K; i++) rj = await build();
        const stJ1 = rj.far.stat;
        await set({ haloFarStagger: 'off' }); await sleep(300);
        const offJ = await build(), dj = diff(decode(offJ.cum), decode(rj.cum));
        ok(name + ': stagger ' + K + ': a scrub forces redraws (jump / member / reset), or the new pose has no far lamp and the stagger idles', stJ1.jump + stJ1.member + stJ1.reset > stJ0.jump + stJ0.member + stJ0.reset || (rj.far.active === false && stJ1.idle > stJ0.idle), { before: stJ0, after: stJ1, active: rj.far.active });
        ok(name + ': stagger ' + K + ': after a scrub the table equals off at the new pose (rgb rel ' + dj.rel.toExponential(2) + ')', dj.rel < TOL && dj.relA < TOL, dj);
        await set({ haloFarStagger: 'off' }); await pose(d);
      }
      { await set({ haloFarStagger: 't100' }); await sleep(300); let rt = null; for (let i = 0; i < 10; i++) rt = await build();   // time mode: K from the frame time (1..8); 10 builds cover every group
        const dt = diff(decode(off1.cum), decode(rt.cum));
        ok(name + ': stagger 100 ms: K in 1..8, the table equals off after 10 builds (K ' + (rt.far && rt.far.k) + ', frame ' + (rt.far && rt.far.dtEma && rt.far.dtEma.toFixed(1)) + ' ms)', rt.far && rt.far.mode === '100 ms' && rt.far.k >= 1 && rt.far.k <= 8 && dt.rel < TOL && dt.relA < TOL, { far: rt.far, dt });
        await set({ haloFarStagger: 'off' }); await pose(d); }
      const off2 = await build();
      ok(name + ': off after on: the table is byte-identical to the first off (' + sha(Buffer.from(off1.cum, 'base64')) + ')', off2.cum === off1.cum && off2.far === null, { first: sha(Buffer.from(off1.cum, 'base64')), again: off2.cum && sha(Buffer.from(off2.cum, 'base64')) });
    }
    await page.evaluate(() => { globalThis.SL_FS_MIN = 0; }); await set({ haloFarStagger: '2' }); await sleep(300);
    const idle = await build();   // the default minimum (4 far lamps on, 2 off): this pose has fewer, so the stagger idles and the table is the off table
    ok('below the minimum far-lamp count the stagger idles and the table equals off', idle.far && idle.far.active === false && (idle.far.nFar < 4) && idle.cum === (await (async () => { await set({ haloFarStagger: 'off' }); await sleep(300); return build(); })()).cum, idle.far);
    await page.evaluate(() => { globalThis.SL_FS_MIN = 1; });
    await set({ haloFarStagger: '2', haloMoment: 'moment2' }); await sleep(300);
    const m2 = await build();
    ok('moment2: the stagger is ignored', m2.far === null, m2.far);
    await set({ haloFarStagger: 'off', haloMoment: 'on' });
    ok('no page errors', errors.length === 0, errors.slice(0, 3));
    await page.close();
  } catch (e) { ok('run completed', false, String(e)); }
  finally { await browser.close(); }
  const fails = checks.filter((c) => !c).length; console.log(fails ? 'FAILED ' + fails : 'ALL PASS ' + checks.length); process.exit(fails ? 1 : 0);
})();
