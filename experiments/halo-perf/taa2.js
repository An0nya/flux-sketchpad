// Throwaway (halo-taa, 11-28): TAA measurement, second try. Does averaging N frames buy back
//   B (grid): coarser cells, when the whole table grid is shifted by a different sub-cell offset each frame (supersampling over time), or
//   A (steps): fewer depth steps per bin (6 -> 3 -> 2) and a lower crossing refinement (64 -> 16 -> 8), when the step jitter changes every frame?
// Still poses (bench city + mountain), so the average of N frames is what an ideal TAA would show (no motion, no reprojection error).
// The served js/drive-three-halo.js is patched for this browser only (file on disk unchanged):
//   haloOffJ (vec2 uniform, = globalThis.SL_OFF, cells): added to the table cell centre before the eye ray is made; [0, 0] = unpatched;
//   haloSeedJ (= globalThis.SL_SEED): added to the jitter hash; 0 = unpatched;
//   HALO_BIN_STEPS = globalThis.SL_STEPS || 6 (read at module load: a page per step count); crossing refinement also accepts 4 / 8 / 16.
// Each frame's table is read the way the lookup reads it (bilinear in cells, linear in log depth between knots) at a common 160 x 90 grid of screen points
// x depths 15 / 40 / 100 / 250 m + the whole ray, with that frame's offset undone, then averaged over frames. Error = relative L1 (luminance).
// Reference "truth": cells 1.4, 32 bins, refine 256, 16 frames of grid offsets + step jitter. "today": cells 2.8, 16 bins, refine 64, jitter 0.25, one frame.
// python3 tests/serve.py <port>, then: node experiments/halo-perf/taa2.js <port> <out.jsonl>   (take the GPU lock first)
const fs = require('fs'), pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +process.argv[2], OUT = process.argv[3], CW = 856, CH = 482, GX = 160, GY = 90, DEPTHS = [15, 40, 100, 250, Infinity], NMAX = 16, NS = [1, 2, 3, 4, 8, 16];
const SCENES = (process.env.SCENES || 'city,mountain').split(',');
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
// sample one table on the common grid; off = the grid offset this table was drawn with (cell (cx) holds screen u = (cx + 0.5 + off) / tw)
function sample(T, off) {
  const o = new Float64Array(GX * GY * DEPTHS.length); let i = 0;
  for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) { const fx = (gx + 0.5) / GX * T.tw - 0.5 - off[0], fy = (gy + 0.5) / GY * T.th - 0.5 - off[1]; for (const d of DEPTHS) o[i++] = cumAt(T, fx, fy, d); }
  return o;
}
const mean = (Ss, n) => { const o = new Float64Array(Ss[0].length); for (let k = 0; k < n; k++) for (let i = 0; i < o.length; i++) o[i] += Ss[k][i] / n; return o; };
function err(a, b) {   // overall, whole ray, and per depth
  const D = DEPTHS.length, e = new Float64Array(D), f = new Float64Array(D);
  for (let i = 0; i < a.length; i++) { e[i % D] += Math.abs(a[i] - b[i]); f[i % D] += Math.abs(b[i]); }
  const E = e.reduce((x, y) => x + y), F = f.reduce((x, y) => x + y);
  return { all: F ? E / F : null, total: f[D - 1] ? e[D - 1] / f[D - 1] : null, byDepth: Array.from(e, (v, k) => (f[k] ? v / f[k] : null)) };
}
// low-discrepancy offsets in cells, [-0.5, 0.5): Halton bases 2 and 3 (the usual TAA jitter sequence); frame 0 = no offset
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const OFFS = Array.from({ length: NMAX }, (_, i) => (i === 0 ? [0, 0] : [halton(i, 2) - 0.5, halton(i, 3) - 0.5]));
const ZERO = Array.from({ length: NMAX }, () => [0, 0]);
const pc = (x) => (x === null ? '-' : (100 * x).toFixed(1));
(async () => {
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const errs = [];
  // a fresh page per step count (HALO_BIN_STEPS is read once at module load)
  const openPage = async (steps) => {
    const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
    page.on('pageerror', (e) => errs.push(String(e)));
    const R = [
      ["uint(m) * 31337u) * 1274126177u", "uint(m) * 31337u + uint(haloSeedJ) * 2654435761u) * 1274126177u", 1],
      ["return 'uniform float haloJitAmt;\\n' + t;", "return 'uniform float haloJitAmt;\\nuniform float haloSeedJ;\\n' + t;", 1],
      ['const occU = (mm) => {', 'const occU = (mm) => { mm.uniforms.haloOffJ = { value: globalThis.SL_OFF || [0, 0] }; mm.uniforms.haloSeedJ = { value: globalThis.SL_SEED || 0 };', 1],
      ['const TMAIN = `float hgP', 'const TMAIN = `uniform vec2 haloOffJ;\nfloat hgP', 1],
      ['vec2 uv = (vec2(float(cx), float(px.y)) + 0.5) / haloTab, screen = uv * 2.0 - 1.0;', 'vec2 uv = (vec2(float(cx), float(px.y)) + 0.5 + haloOffJ) / haloTab, screen = uv * 2.0 - 1.0;', 2],   // TMAIN and the polar pass's anchor copy of it
      ['HALO_BIN_STEPS = 6', 'HALO_BIN_STEPS = (globalThis.SL_STEPS || 6)', 1],
      ['[32, 64, 128, 256, 512, 2048].includes(+look.haloCrossingRefine)', '[4, 8, 16, 32, 64, 128, 256, 512, 2048].includes(+look.haloCrossingRefine)', 1],
    ];
    await page.route('**/js/drive-three-halo.js', async (route) => {
      const res = await route.fetch(); let src = await res.text();
      for (const [a, z, n] of R) { if (src.split(a).length !== n + 1) throw Error(`patch anchor found ${src.split(a).length - 1}x, want ${n}: ${a}`); src = src.split(a).join(z); }
      await route.fulfill({ response: res, body: src, headers: { ...res.headers(), 'content-type': 'text/javascript' } });
    });
    await page.addInitScript((s) => { globalThis.SL_STEPS = s; }, steps);
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.UI?.loadScene && window.RF?.DriveAnim && window.RF?.DriveBench, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => RF.DriveAnim._.V.setOwn('gpuRenderer', true));
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await page.evaluate(([w, h]) => { const p = RF.DriveAnim._.V.canvas.parentElement; for (const el of [p, p.closest('.canvas-wrap, .dp-stage')].filter(Boolean)) { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.flex = 'none'; } dispatchEvent(new Event('resize')); }, [CW, CH]);
    await sleep(2000);
    return page;
  };
  // n frames of config c at scene sc: frame k uses offset offs[k] and seed k + 1 (seed 0 = the unpatched jitter, used when c.seed0)
  const run = async (page, sc, c, offs, n) => {
    await page.evaluate(async ([sc, c]) => {
      const V = RF.DriveAnim._.V, d = await (await fetch('samples/bench/' + sc + '.json', { cache: 'no-cache' })).json();
      d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE, { haloFarStagger: 'off', playing: false, haloConeEqui: 'off', haloJitter: 'jittered', haloJitterAmount: c.amt, haloDiv: c.div, haloBins: c.bins, haloCrossingRefine: c.cr });
      return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v));
    }, [sc, c]);
    await sleep(1500);
    const S = [], S0 = [], gpu = []; let info = null;
    for (let k = 0; k < n; k++) {
      const r = await page.evaluate(([off, seed]) => {
        const A = RF.DriveAnim._, V = A.V; globalThis.SL_OFF = off; globalThis.SL_SEED = seed; globalThis.SL_HALO_TQ = 1; V.three.haloTqPoll();
        A.frame(); A.frame();
        const hs = V.three.haloState(), t = V.three.haloTableBytes('cum');
        return { hs: { div: hs.div, bins: hs.bins, edges: hs.edges, tab: hs.tab, jit: hs.jit, cross: hs.cross, ce: hs.ce, drawn: hs.drawn }, t: { b64: t.b64, w: t.w, h: t.h, type: t.type } };
      }, [offs[k], c.seed0 ? 0 : k + 1]);
      await sleep(40);
      const q = await page.evaluate(() => RF.DriveAnim._.V.three.haloTqPoll()); if (q && q.length) gpu.push(q.reduce((x, y) => x + y, 0) / 2);
      info = r.hs; const T = decode({ ...r.t, bins: r.hs.bins, edges: r.hs.edges }); S.push(sample(T, offs[k])); if (k === 0) S0.push(sample(T, [0, 0]));
    }
    const ms = gpu.length ? gpu.slice().sort((x, y) => x - y)[gpu.length >> 1] : null;
    return { S, S0, info, ms };
  };
  try {
    let page = await openPage(6);
    const refs = {};
    for (const sc of SCENES) {
      // controls: offset [0,0] + seed 0 twice = identical; a half-cell offset must move the raw table (it reaches the shader); the step count took
      const c0 = await run(page, sc, { div: 2.8, bins: 16, cr: 64, amt: 0.25, seed0: true }, ZERO, 2);
      const c1 = await run(page, sc, { div: 2.8, bins: 16, cr: 64, amt: 0.25, seed0: true }, [[0.5, 0.5]], 1);
      const ctl = { kind: 'control', scene: sc, repeat: err(c0.S[1], c0.S[0]).all, offsetUndone: err(c1.S[0], c0.S[0]).all, offsetIgnored: err(c1.S0[0], c0.S[0]).all, info: c0.info, ms: c0.ms }; out(ctl);
      console.log(sc, 'control: repeat', ctl.repeat, '(want 0) · half-cell offset, undone:', pc(ctl.offsetUndone) + '% vs not undone', pc(ctl.offsetIgnored) + '% (undone must be clearly smaller) · div', c0.info.div, 'bins', c0.info.bins, 'cross', c0.info.cross, 'ce', c0.info.ce, 'jit', c0.info.jit, 'gpu ms', c0.ms && c0.ms.toFixed(2));
      const tr = await run(page, sc, { div: 1.4, bins: 32, cr: 256, amt: 1 }, OFFS, NMAX);
      const truth = mean(tr.S, NMAX), today = c0.S[0];
      const tE = err(today, truth); refs[sc] = { truth, today };
      out({ kind: 'today-vs-truth', scene: sc, err: tE, truthInfo: tr.info, truthMs: tr.ms });
      console.log(sc, 'today vs truth', pc(tE.all) + '% · whole ray', pc(tE.total) + '% · by depth', tE.byDepth.map(pc).join('/'), '· gpu ms today', c0.ms && c0.ms.toFixed(2), 'truth', tr.ms && tr.ms.toFixed(2));
      // B: grid offsets (step jitter fixed at seed 0 so only the grid moves), coarse cells
      for (const c of [{ div: 2.8, bins: 16, cr: 64 }, { div: 4, bins: 16, cr: 64 }, { div: 5.6, bins: 16, cr: 64 }, { div: 4, bins: 8, cr: 64 }, { div: 4, bins: 12, cr: 32 }]) {
        const cc = { ...c, amt: 0.25, seed0: true }, r = await run(page, sc, cc, OFFS, NMAX), rows = NS.map((n) => { const M = mean(r.S, n); return { n, vsToday: err(M, today), vsTruth: err(M, truth) }; });
        out({ kind: 'grid', scene: sc, cfg: cc, info: r.info, ms: r.ms, rows });
        console.log(sc, 'B grid', `d${c.div} b${c.bins} r${c.cr}`.padEnd(14), 'tab', JSON.stringify(r.info.tab), 'gpu', r.ms && r.ms.toFixed(2), '|', rows.map((x) => `N${x.n} ${pc(x.vsTruth.all)}`).join(' '), '| far 250m+ray N1/N3:', pc(rows[0].vsTruth.byDepth[3]) + '/' + pc(rows[2].vsTruth.byDepth[3]));
      }
    }
    // A: fewer steps and lower refinement, step jitter per frame (amount 1), no grid offset
    for (const steps of [6, 3, 2]) {
      if (steps !== 6) { await page.context().close(); page = await openPage(steps); }
      for (const sc of SCENES) for (const cr of [64, 16, 8]) {
        const cc = { div: 2.8, bins: 16, cr, amt: 1, steps }, r = await run(page, sc, cc, ZERO, NMAX), { truth, today } = refs[sc];
        const rows = NS.map((n) => { const M = mean(r.S, n); return { n, vsToday: err(M, today), vsTruth: err(M, truth) }; });
        out({ kind: 'steps', scene: sc, cfg: cc, info: r.info, ms: r.ms, rows });
        console.log(sc, 'A steps', String(steps), 'refine', String(r.info.cross).padEnd(3), 'gpu', r.ms && r.ms.toFixed(2), '|', rows.map((x) => `N${x.n} ${pc(x.vsTruth.all)}`).join(' '));
      }
    }
    if (errs.length) { console.log('page errors:', errs.slice(0, 5)); out({ kind: 'errors', errs: errs.slice(0, 5) }); }
  } finally { await b.close(); }
})();
