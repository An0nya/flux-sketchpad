// SB: no draw is refused by the graphics driver in the foggy phone drive (samples/bench/phone-drive.json: fog light, moon shadows, traffic scatter table).
// 12-26: object materials that copied the shared uniform list early missed msmTex and fogTex; those samplers kept a slot a texture array used, and WebGL refused the draw.
// Run: python3 tests/serve.py <port> &  PLAYWRIGHT=... node tests/regress/SB-sampler-slots.js <port>
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright'), port = +(process.argv[2] || 8746);
let fails = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d ? ' — ' + d : '')); if (!c) fails++; };
(async () => {
  const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] }), refused = [], errs = [];
  try {
    const p = await (await b.newContext({ viewport: { width: 1300, height: 800 } })).newPage();
    p.on('console', (m) => { if (/GL_INVALID|INVALID_OPERATION/.test(m.text())) refused.push(m.text().slice(0, 200)); }); p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF?.UI?.store && RF.DriveAnim, null, { timeout: 60000 });
    const n = await p.evaluate(async () => {
      const s = (ms) => new Promise((r) => setTimeout(r, ms)), u = RF.UI, V = RF.DriveAnim._.V; for (let i = 0; i < 300 && (RF.SolverHost.loading() || u.solving); i++) await s(100);
      u.setMode('D'); for (let i = 0; i < 600 && !(u.spec && u.spec.ev && u.spec.full && !u.solving && u.run && u.run.ctx.done); i++) await s(100); u.setDisplay('drive'); for (let i = 0; i < 300 && !V.three; i++) await s(100);
      const d = await (await fetch('samples/bench/phone-drive.json')).json(), msg = RF.DriveAnim.loadState(u, d, (q, k, v) => V.setOwn(k, v)); await s(6000); return { msg, tris: V.three ? V.three.triangles() : 0 };
    });
    ok('SB the foggy drive drew with the GPU renderer', n.tris > 10000, JSON.stringify(n));
    ok('SB no draw was refused', refused.length === 0, refused.length + ' ' + (refused[0] || '')); ok('SB no page errors', !errs.length, errs.join(' | '));
  } finally { await b.close(); }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('[FAIL] SB ' + e.message); process.exit(1); });
