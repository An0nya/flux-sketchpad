// FV: the first time somebody opens Drive by its button they get the starter look and the tips; a saved profile and a share-style open are left alone; the toolbar folds in the small view.
// node tests/regress/FV-first-visit.js [port] [folder for pictures]
const pw = require(process.env.PLAYWRIGHT || (require('child_process').execSync('npm root -g').toString().trim() + '/playwright')), port = +(process.argv[2] || 8746), shots = process.argv[3];
let fails = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d === undefined ? '' : ' ' + JSON.stringify(d))); if (!c) fails++; };
(async () => {
  const b = await pw.chromium.launch({ channel: 'chromium' }), errs = [];
  const open = async (vp, saved, touch) => {
    const c = await b.newContext({ viewport: vp, hasTouch: !!touch, isMobile: !!touch }), p = await c.newPage(); p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    if (saved) await p.addInitScript((s) => { if (!localStorage.getItem('flux/driveView')) localStorage.setItem('flux/driveView', s); }, saved);
    await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF && RF.UI && RF.UI.store && RF.DriveAnim, null, { timeout: 60000 });
    await p.evaluate(async () => { const s = (ms) => new Promise((q) => setTimeout(q, ms)), u = RF.UI; for (let i = 0; i < 600 && (RF.SolverHost.loading() || u.solving); i++) await s(100); u.setMode('D'); u.setPane('result', 'activate'); for (let i = 0; i < 600 && !(u.spec && u.spec.ev && u.spec.full && !u.solving && u.run && u.run.ctx.done); i++) await s(100); });
    p.shot = async (n) => { if (shots) await p.screenshot({ path: shots + '/' + n + '.png' }); }; return p;
  };
  const drawn = (p) => p.evaluate(async () => { const s = (ms) => new Promise((q) => setTimeout(q, ms)), V = RF.DriveAnim._.V, t = performance.now(); for (let i = 0; i < 900 && !(V.three && V.p && V.canvas && !V.canvas.hidden); i++) await s(50); return Math.round(performance.now() - t); });
  const look = (p) => p.evaluate(() => { const o = RF.UI.dvOpts, L = RF.UI.driveLayout, g = RF.DriveAnim._.V, r = L.stage.getBoundingClientRect(), t = document.querySelector('.drive-tip'), a = L.top.getBoundingClientRect(), st = L.strip.getBoundingClientRect(); return { free: !!(o.freeRoad && o.mountainPass), glare: o.glare, dyn: !!o.dynamicResolution, compact: !!L.compact, tall: !!L.tall, bars: Math.round(a.height + (L.tall ? 0 : st.height)), stage: [r.width, r.height].map(Math.round), tip: t && !t.hidden ? t.querySelector('p').textContent : '', fail: g.glFailed || null }; });
  const tap = (p, sel) => p.click(sel + ' >> visible=true', { timeout: 15000 });
  for (const [name, vp, touch] of [['1400x900', { width: 1400, height: 900 }], ['1280x720', { width: 1280, height: 720 }], ['phone', { width: 402, height: 780 }, true]]) {
    const p = await open(vp, null, touch), pre = await p.evaluate(() => localStorage.getItem('flux/driveView')); ok(name + ': nothing is saved before Drive is opened', pre === null);
    await tap(p, '#heat-display button[data-disp="drive"]'); const ms = await drawn(p); await p.waitForTimeout(2500); let q = await look(p); await p.shot(name + '-small');
    ok(name + ': the starter look, eye glare off', q.free && q.glare === 'off' && q.dyn && !q.fail, Object.assign({ ms }, q)); ok(name + ': first tip points at Drive', /Press Drive/.test(q.tip));
    if (!q.tall) ok(name + ': the bars leave most of the picture free', q.compact ? q.bars < 60 && q.bars < 0.4 * q.stage[1] : true, [q.bars, q.stage]);
    if (q.compact) { await tap(p, '[data-dl-more]'); await p.waitForTimeout(200); const w = await look(p); ok(name + ': Controls brings the rest back', w.bars > q.bars); await tap(p, '[data-dl-more]'); }
    await tap(p, '.drive-tip button'); q = await look(p); ok(name + ': second tip points at the large view', /large view/.test(q.tip), q.tip); await p.shot(name + '-tip2');
    await tap(p, '[data-anim="popout"]'); await p.waitForTimeout(1800); q = await look(p); ok(name + ': the large view has its own tips', /Look tab/.test(q.tip), q.tip); await p.shot(name + '-large');
    await tap(p, '.drive-tip button'); await p.waitForTimeout(200); q = await look(p); ok(name + ': then the road menu', /another road/.test(q.tip), q.tip); await p.shot(name + '-large2'); await tap(p, '.drive-tip button');
    await tap(p, '[data-anim="popout"]'); await p.waitForTimeout(500); await tap(p, '[data-anim="popout"]'); await p.waitForTimeout(900); q = await look(p); ok(name + ': once is enough', !q.tip);
    if (name === '1400x900') { await tap(p, '[data-anim="popout"]'); await tap(p, '[data-game=toggle]'); await p.waitForTimeout(2500); const g1 = await p.evaluate(() => !!RF.DriveAnim._.S(RF.UI).gameMode); await p.evaluate(() => { const B = [...document.querySelectorAll('[data-game=toggle]')].find((e) => e.checkVisibility()); B.click(); }); await p.waitForTimeout(1200); q = await look(p); ok('Game starts from the starter and gives it back', g1 && q.free && q.glare === 'off', [g1, q.free, q.glare]); }
    await p.context().close();
  }
  { const p = await open({ width: 1400, height: 900 }, '{"speed":70}'); await tap(p, '#heat-display button[data-disp="drive"]'); await drawn(p); await p.waitForTimeout(1200); const q = await look(p), sp = await p.evaluate(() => RF.UI.dvOpts.speed); ok('a saved profile keeps its look and gets no tips', !q.free && !q.dyn && sp === 70 && !q.tip, q);
    await p.evaluate(() => { document.getElementById('first-guide').hidden = false; }); await tap(p, '#guide-drive'); await p.waitForTimeout(900); const w = await look(p); ok('the ? card shows the tips again, look untouched', /Press Drive/.test(w.tip) && !w.free, w.tip); await p.context().close(); }
  { const p = await open({ width: 1400, height: 900 }); await p.evaluate(() => RF.UI.setDisplay('drive')); await drawn(p); await tap(p, '#heat-display button[data-disp="ff"]'); await p.waitForTimeout(300); await tap(p, '#heat-display button[data-disp="drive"]'); await p.waitForTimeout(1200); const q = await look(p); ok('opened by the page itself (a share link), then by hand: left alone', !q.free && !q.tip, q); await p.context().close(); }
  ok('no page errors', !errs.length, errs); console.log(fails ? 'FV: ' + fails + ' failed' : 'FV: all checks passed'); await b.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('[FAIL] ' + e.message.slice(0, 400)); process.exit(1); });
