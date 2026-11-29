// Throwaway (halo-temporal, 11-28): where does the oncoming table's build cost sit, near lamps or far ones?
// Per bench scene (samples/bench/ + RF.DriveBench.PROFILE):
//   A. play ~N frames, log every drawn lamp's distance and its culled cell count (halo cull stats) -> kind 'cells'
//   B. at 3 paused poses, time the table build (SL_HALO_TIMING, synced wall ms) with only one distance band of lamps kept -> kind 'time'
// The band filter is a test-only patch of js/drive-three-halo.js served to this browser (the file on disk is unchanged), as halo-ablate.js does.
// python3 tests/serve.py <port>, then: CW=1600 CH=900 node experiments/halo-perf/lamp-split.js <port> <out.jsonl>
const fs = require('fs'), pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +process.argv[2], OUT = process.argv[3], CW = +(process.env.CW || 1600), CH = +(process.env.CH || 900);
const NPLAY = +(process.env.NPLAY || 150), NT = +(process.env.NT || 15);
const BANDS = [['all', 0, 1e9], ['<45 m', 0, 45], ['45-120 m', 45, 120], ['>=120 m', 120, 1e9], ['none', 0, 0]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (row) => { fs.appendFileSync(OUT, JSON.stringify(row) + '\n'); };
(async () => {
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  try {
    const page = await (await b.newContext({ viewport: { width: 1800, height: 1100 } })).newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.addInitScript('globalThis.SL_HALO_TIMING = 1;');
    const A1 = 'if (!used.length) return 0;', A2 = 'halo.drawn = used.length; halo.lamps =';
    await page.route('**/js/drive-three-halo.js', async (route) => {
      const res = await route.fetch(); let src = await res.text();
      if (src.split(A1).length !== 2 || src.split(A2).length !== 2) throw Error('patch anchor not found exactly once');
      src = src.replace(A1, `{ const dm = globalThis.SL_LS_DMIN, dx = globalThis.SL_LS_DMAX; if (dm !== undefined) for (let k = used.length - 1; k >= 0; k--) { const q = used[k], dd = Math.hypot(q.L.x - eye[0], q.L.y - eye[1], q.L.z - eye[2]); if (dd < dm || dd >= dx) used.splice(k, 1); } }\n      ` + A1);
      src = src.replace(A2, `globalThis.SL_LS_LAST = { tab: tab.slice(), bins: HALO_N, passes: halo.passes, cone: cone.length, lamps: used.map((q) => ({ d: Math.hypot(q.L.x - eye[0], q.L.y - eye[1], q.L.z - eye[2]), car: q.L.car, cull: cstat.get(q) || null, polar: polarSet.has(q) })) };\n      ` + A2);
      await route.fulfill({ response: res, body: src, headers: { ...res.headers(), 'content-type': 'text/javascript' } });
    });
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.UI?.loadScene && window.RF?.DriveAnim && window.RF?.DriveBench, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries({ gpuRenderer: true, debugTimings: true, gpuStages: true })) V.setOwn(k, v); });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await page.evaluate(([w, h]) => { const p = RF.DriveAnim._.V.canvas.parentElement; for (const el of [p, p.closest('.canvas-wrap, .dp-stage')].filter(Boolean)) { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.flex = 'none'; } dispatchEvent(new Event('resize')); }, [CW, CH]);
    await sleep(2000);
    for (const sc of ['forest', 'city', 'mountain']) {
      const msg = await page.evaluate(async (sc) => {
        const V = RF.DriveAnim._.V, d = await (await fetch('samples/bench/' + sc + '.json', { cache: 'no-cache' })).json();
        d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE);
        return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v));
      }, sc);
      await sleep(2500);
      const canvas = await page.evaluate(() => [RF.DriveAnim._.V.canvas.width, RF.DriveAnim._.V.canvas.height]);
      out({ kind: 'scene', scene: sc, load: msg, canvas });
      console.log(sc, msg, canvas);
      // A. playing: per-frame lamp distances and cells
      const frames = await page.evaluate(async (N) => {
        const A = RF.DriveAnim._, V = A.V, st = A.S(V.ui); st.playing = true; V.setOwn('playing', true); const got = []; let last = null;
        const t0 = performance.now();
        while (got.length < N && performance.now() - t0 < 60000) { await new Promise((r) => requestAnimationFrame(r)); const s = globalThis.SL_LS_LAST; if (s && s !== last) { got.push(s); last = s; } }
        st.playing = false; V.setOwn('playing', false); return got;
      }, NPLAY);
      frames.forEach((f, i) => out({ kind: 'cells', scene: sc, i, ...f }));
      console.log(sc, 'cells frames', frames.length);
      // B. three paused poses, a band at a time
      for (let pose = 0; pose < 3; pose++) {
        if (pose) { await page.evaluate(() => { const A = RF.DriveAnim._; A.S(A.V.ui).playing = true; A.V.setOwn('playing', true); }); await sleep(2000); await page.evaluate(() => { const A = RF.DriveAnim._; A.S(A.V.ui).playing = false; A.V.setOwn('playing', false); }); await sleep(500); }
        for (const [band, lo, hi] of BANDS) {
          const r = await page.evaluate(async ([lo, hi, NT]) => {
            const A = RF.DriveAnim._, V = A.V; globalThis.SL_LS_DMIN = lo; globalThis.SL_LS_DMAX = hi;
            const ms = [], fr = []; let s = null;
            const gl = V.canvas.getContext('webgl2'), px = new Uint8Array(4), sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
            for (let i = 0; i < NT + 4; i++) { sync(); globalThis.SL_LS_LAST = null; const t0 = performance.now(); A.frame(); sync(); const f = performance.now() - t0; const hs = V.three.haloState(); s = globalThis.SL_LS_LAST; if (i >= 4) { ms.push(hs.on ? hs.ms : 0); fr.push(f); } await new Promise((r) => setTimeout(r, 0)); }
            delete globalThis.SL_LS_DMIN; delete globalThis.SL_LS_DMAX;
            const med = (a) => { const q = a.slice().sort((x, y) => x - y); return q[Math.floor(q.length / 2)]; };
            return { haloMs: med(ms), frameMs: med(fr), lamps: s ? s.lamps.length : 0, cells: s ? s.lamps.reduce((a, l) => a + (l.cull ? l.cull.cells : 0), 0) : 0 };
          }, [lo, hi, NT]);
          const row = { kind: 'time', scene: sc, pose, band, ...r }; out(row); console.log(JSON.stringify(row));
        }
      }
    }
    if (errs.length) { console.log('page errors:', errs.slice(0, 5)); out({ kind: 'errors', errs: errs.slice(0, 5) }); }
  } finally { await b.close(); }
})();
