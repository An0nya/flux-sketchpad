// Throwaway (halo-temporal, 11-28): can a coarser halo table, jittered differently every frame and averaged over N frames (ideal TAA on a still pose),
// match today's table or a fine "truth" table?
// Today the jitter is fixed per cell (no frame index). This script serves a patched js/drive-three-halo.js (file on disk unchanged) whose jitter hash adds
// a per-frame seed (uniform haloSeedJ = globalThis.SL_SEED). Seed 0 adds nothing, so seed 0 is the unpatched table (checked as a control).
// Averaging N tables of the same size is exactly what an ideal still-pose TAA would show, because the lookup is linear in the table.
// Comparison is in screen space: every table is read the way the lookup reads it (bilinear in cells, linear in log depth between knots) at a common
// 160 x 90 grid of screen points and depths 15 / 40 / 100 / 250 m + the whole ray, so tables of different sizes and bin counts compare directly.
// Error = sum |a - b| / sum |b| over grid and depths (relative L1, luminance).
// python3 tests/serve.py <port>, then: node experiments/halo-perf/taa-coarse.js <port> <out.jsonl>   (take the GPU lock first)
const fs = require('fs'), pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +process.argv[2], OUT = process.argv[3], CW = 856, CH = 482, GX = 160, GY = 90, DEPTHS = [15, 40, 100, 250, Infinity];
const NS = [1, 2, 3, 4, 8, 16];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (row) => fs.appendFileSync(OUT, JSON.stringify(row) + '\n');
const half = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15); };
function decode(t) {
  const b = Buffer.from(t.b64, 'base64'), n = t.bins, L = new Float64Array(t.w * t.h);
  if (t.type === 'float') { const f = new Float32Array(b.buffer, b.byteOffset, b.length / 4); for (let i = 0; i < L.length; i++) L[i] = 0.2126 * f[4 * i] + 0.7152 * f[4 * i + 1] + 0.0722 * f[4 * i + 2]; }
  else { const u = new Uint16Array(b.buffer, b.byteOffset, b.length / 2); for (let i = 0; i < L.length; i++) L[i] = 0.2126 * half(u[4 * i]) + 0.7152 * half(u[4 * i + 1]) + 0.0722 * half(u[4 * i + 2]); }
  return { tw: t.w / n, th: t.h, n, L, edges: t.edges };
}
const at = (T, k, x, y) => T.L[y * T.tw * T.n + k * T.tw + x];
function bil(T, k, fx, fy) {
  const x0 = Math.max(0, Math.min(T.tw - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(T.th - 1, Math.floor(fy))), x1 = Math.min(T.tw - 1, x0 + 1), y1 = Math.min(T.th - 1, y0 + 1);
  const ax = Math.max(0, Math.min(1, fx - x0)), ay = Math.max(0, Math.min(1, fy - y0));
  return (1 - ay) * ((1 - ax) * at(T, k, x0, y0) + ax * at(T, k, x1, y0)) + ay * ((1 - ax) * at(T, k, x0, y1) + ax * at(T, k, x1, y1));
}
function cumAt(T, fx, fy, s) {
  const e = T.edges; if (s === Infinity || s >= e[T.n - 1]) return bil(T, T.n - 1, fx, fy); if (s <= 0.5) return 0;
  if (s <= e[0]) return bil(T, 0, fx, fy) * Math.log(s / 0.5) / Math.log(e[0] / 0.5);
  for (let j = 1; j < T.n; j++) if (s <= e[j]) { const t = Math.log(s / e[j - 1]) / Math.log(e[j] / e[j - 1]); return (1 - t) * bil(T, j - 1, fx, fy) + t * bil(T, j, fx, fy); }
  return bil(T, T.n - 1, fx, fy);
}
function sample(T) {   // -> Float64Array of GX * GY * depths
  const o = new Float64Array(GX * GY * DEPTHS.length); let i = 0;
  for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) { const fx = (gx + 0.5) / GX * T.tw - 0.5, fy = (gy + 0.5) / GY * T.th - 0.5; for (const d of DEPTHS) o[i++] = cumAt(T, fx, fy, d); }
  return o;
}
function err(a, b) { let e = 0, f = 0, eT = 0, fT = 0; const D = DEPTHS.length; for (let i = 0; i < a.length; i++) { e += Math.abs(a[i] - b[i]); f += Math.abs(b[i]); if (i % D === D - 1) { eT += Math.abs(a[i] - b[i]); fT += Math.abs(b[i]); } } return { all: f ? e / f : null, total: fT ? eT / fT : null }; }
const avg = (Ts) => { const T = { ...Ts[0], L: new Float64Array(Ts[0].L.length) }; for (const t of Ts) for (let i = 0; i < T.L.length; i++) T.L[i] += t.L[i] / Ts.length; return T; };
// configs: today's look (ref), the fine truth, and coarse candidates. amt = jitter amount; seeds = per-frame seeds on.
const TODAY = { name: 'today', haloDiv: 2.8, haloBins: 16, haloCrossingRefine: 64, amt: 0.25 };
const TRUTH = { name: 'truth', haloDiv: 1.4, haloBins: 32, haloCrossingRefine: 256, amt: 1 };
const CAND = [];
for (const div of [2.8, 4, 5.6]) for (const bins of [16, 8]) for (const cr of [64, 32]) CAND.push({ name: `d${div} b${bins} r${cr}`, haloDiv: div, haloBins: bins, haloCrossingRefine: cr, amt: 1 });
(async () => {
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    const P1 = "uint(m) * 31337u) * 1274126177u", P2 = "return 'uniform float haloJitAmt;\\n' + t;", P3 = 'if (jit) mm.uniforms.haloJitAmt = { value: jitAmt };';
    await page.route('**/js/drive-three-halo.js', async (route) => {
      const res = await route.fetch(); let src = await res.text();
      for (const a of [P1, P2, P3]) if (src.split(a).length !== 2) throw Error('patch anchor not found exactly once: ' + a);
      src = src.replace(P1, "uint(m) * 31337u + uint(haloSeedJ) * 2654435761u) * 1274126177u")
        .replace(P2, "return 'uniform float haloJitAmt;\\nuniform float haloSeedJ;\\n' + t;")
        .replace(P3, 'if (jit) { mm.uniforms.haloJitAmt = { value: jitAmt }; mm.uniforms.haloSeedJ = { value: globalThis.SL_SEED || 0 }; }');
      await route.fulfill({ response: res, body: src, headers: { ...res.headers(), 'content-type': 'text/javascript' } });
    });
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.UI?.loadScene && window.RF?.DriveAnim && window.RF?.DriveBench, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => RF.DriveAnim._.V.setOwn('gpuRenderer', true));
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await page.evaluate(([w, h]) => { const p = RF.DriveAnim._.V.canvas.parentElement; for (const el of [p, p.closest('.canvas-wrap, .dp-stage')].filter(Boolean)) { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.flex = 'none'; } dispatchEvent(new Event('resize')); }, [CW, CH]);
    await sleep(2000);
    for (const sc of ['city', 'mountain']) {
      // build n tables with seeds s0..s0+n-1 under config c; returns decoded tables + GPU ms of the table draws per build
      const run = async (c, seeds) => {
        await page.evaluate(async ([sc, c]) => {
          const V = RF.DriveAnim._.V, d = await (await fetch('samples/bench/' + sc + '.json', { cache: 'no-cache' })).json();
          d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE, { haloFarStagger: 'off', playing: false, haloJitter: 'jittered', haloJitterAmount: c.amt, haloDiv: c.haloDiv, haloBins: c.haloBins, haloCrossingRefine: c.haloCrossingRefine });
          return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v));
        }, [sc, c]);
        await sleep(1500);
        const tabs = [], ms = []; let info = null;
        for (const s of seeds) {
          const r = await page.evaluate((s) => {
            const A = RF.DriveAnim._, V = A.V; globalThis.SL_SEED = s; globalThis.SL_HALO_TQ = 1; V.three.haloTqPoll();
            A.frame(); A.frame();   // second frame: the first after a seed change may still be compiling or reading the old uniform
            const hs = V.three.haloState(), t = V.three.haloTableBytes('cum');
            return { hs: { div: hs.div, bins: hs.bins, edges: hs.edges, tab: hs.tab, jit: hs.jit, cross: hs.cross, drawn: hs.drawn, on: hs.on }, t: { b64: t.b64, w: t.w, h: t.h, type: t.type } };
          }, s);
          await sleep(30);
          const q = await page.evaluate(() => RF.DriveAnim._.V.three.haloTqPoll()); if (q && q.length) ms.push(q);
          info = r.hs; tabs.push(decode({ ...r.t, bins: r.hs.bins, edges: r.hs.edges }));
        }
        return { tabs, info, ms };
      };
      // control: patched seed 0 twice must be identical (deterministic), and seed 0 vs 1 must differ (the seed reaches the shader)
      const ctl = await run(TODAY, [0, 0, 1]);
      const s0 = sample(ctl.tabs[0]), s0b = sample(ctl.tabs[1]), s1 = sample(ctl.tabs[2]);
      const c = { kind: 'control', scene: sc, repeat: err(s0b, s0), seed: err(s1, s0), info: ctl.info }; out(c);
      console.log(sc, 'control: repeat', c.repeat.all, '(want 0) · seed 0 vs 1', c.seed.all, '(want > 0) · div', ctl.info.div, 'bins', ctl.info.bins, 'tab', ctl.info.tab, 'drawn', ctl.info.drawn);
      const todayS = s0;
      const tr = await run(TRUTH, Array.from({ length: 16 }, (_, i) => i + 1));
      const truthS = sample(avg(tr.tabs));
      const tE = err(todayS, truthS); out({ kind: 'today-vs-truth', scene: sc, err: tE, truthInfo: tr.info });
      console.log(sc, 'today vs truth', (100 * tE.all).toFixed(1) + '% (whole ray ' + (100 * tE.total).toFixed(1) + '%) · truth div', tr.info.div, 'bins', tr.info.bins, 'cross', tr.info.cross);
      for (const cd of CAND) {
        const r = await run(cd, Array.from({ length: NS[NS.length - 1] }, (_, i) => i + 1));
        const rows = NS.map((n) => { const S = sample(avg(r.tabs.slice(0, n))); return { n, vsToday: err(S, todayS), vsTruth: err(S, truthS) }; });
        const row = { kind: 'cand', scene: sc, cfg: cd, info: r.info, rows, ms: r.ms.slice(0, 4) }; out(row);
        console.log(sc, cd.name.padEnd(16), 'div', r.info.div, 'tab', JSON.stringify(r.info.tab), '|', rows.map((x) => `N${x.n} ${(100 * x.vsToday.all).toFixed(1)}/${(100 * x.vsTruth.all).toFixed(1)}`).join('  '));
      }
    }
    if (errs.length) { console.log('page errors:', errs.slice(0, 5)); out({ kind: 'errors', errs: errs.slice(0, 5) }); }
  } finally { await b.close(); }
})();
