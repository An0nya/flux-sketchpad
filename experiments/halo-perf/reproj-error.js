// Throwaway (halo-temporal, 11-28): how wrong is a k-frame-old far-car halo table, kept as is (today's stagger) or moved by that car's own motion?
// Per sequence: pick one far car (60-250 m), build the table with ONLY that car's lamps at frame 0, step the sim k = 3 / 6 / 10 frames of 1/20 s
// (the old phone's pace), build again, and compare the fresh table F_k with the frame-0 table R moved three ways:
//   C (stale): unchanged, what far stagger shows today;
//   A (shift): shifted on screen by the car's screen motion;
//   B (shift + scale + depth + fog): screen offsets about the car scaled by d1/d0, depth knots shifted by the car's distance change, times exp(sigma (d0 - d1)).
// k = 0 is the control: every method must be exact there (it checks the sampling code).
// Tables are the cumulative (running total) table the lookup reads, luminance, 856x482 canvas, bench PROFILE with cone pass / polar / stagger off.
// The single-car filter is a test-only patch of js/drive-three-halo.js served to this browser (the file on disk is unchanged).
// python3 tests/serve.py <port>, then: node experiments/halo-perf/reproj-error.js <port> <out.jsonl>   (take the GPU lock first)
const fs = require('fs'), pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +process.argv[2], OUT = process.argv[3], CW = 856, CH = 482, DT = 1 / 20, KS = [0, 3, 6, 10], NSEQ = +(process.env.NSEQ || 6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (row) => fs.appendFileSync(OUT, JSON.stringify(row) + '\n');
const half = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15); };
function decode(t) {   // -> { tw, th, n, L: Float64Array luminance per (k, x, y) }
  const b = Buffer.from(t.b64, 'base64'), u = new Uint16Array(b.buffer, b.byteOffset, b.length / 2), n = t.bins, tw = t.w / n, th = t.h, L = new Float64Array(t.w * t.h);
  for (let i = 0; i < L.length; i++) L[i] = 0.2126 * half(u[4 * i]) + 0.7152 * half(u[4 * i + 1]) + 0.0722 * half(u[4 * i + 2]);
  return { tw, th, n, L, edges: t.edges };
}
const at = (T, k, x, y) => T.L[y * T.tw * T.n + k * T.tw + x];
function bil(T, k, fx, fy) {   // bilinear in cells (cell centres at integers), clamped
  const x0 = Math.max(0, Math.min(T.tw - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(T.th - 1, Math.floor(fy))), x1 = Math.min(T.tw - 1, x0 + 1), y1 = Math.min(T.th - 1, y0 + 1);
  if (fx < -0.5 || fy < -0.5 || fx > T.tw - 0.5 || fy > T.th - 0.5) return 0;
  const ax = Math.max(0, Math.min(1, fx - x0)), ay = Math.max(0, Math.min(1, fy - y0));
  return (1 - ay) * ((1 - ax) * at(T, k, x0, y0) + ax * at(T, k, x1, y0)) + ay * ((1 - ax) * at(T, k, x0, y1) + ax * at(T, k, x1, y1));
}
function cumAt(T, fx, fy, s) {   // running total at depth s: linear in log s between the knots (edge j holds the total up to edge j); 0 at 0.5 m
  const e = T.edges; if (s <= 0.5) return 0;
  if (s <= e[0]) return bil(T, 0, fx, fy) * Math.log(s / 0.5) / Math.log(e[0] / 0.5);
  for (let j = 1; j < T.n; j++) if (s <= e[j]) { const t = Math.log(s / e[j - 1]) / Math.log(e[j] / e[j - 1]); return (1 - t) * bil(T, j - 1, fx, fy) + t * bil(T, j, fx, fy); }
  return bil(T, T.n - 1, fx, fy);
}
// car-frame point -> cell coordinates (the inverse of the table shader's eye ray), and its distance from the eye
function cellOf(P, g) { const d = [P[0] - g.eye[0], P[1] - g.eye[1], P[2] - g.eye[2]]; if (d[0] <= 0.1) return null; const sx = -d[1] / (d[0] * g.tanH), sy = d[2] / (d[0] * g.tanH * g.h / g.w); return [(sx + 1) / 2 * g.tw - 0.5, (sy + 1) / 2 * g.th - 0.5, Math.hypot(...d)]; }
function compare(R, F, g0, g1, sigma) {   // relative L1 error over every (cell, knot), and over the last knot only (the whole ray: sky and far surfaces)
  const c0 = cellOf(g0.c, g0), c1 = cellOf(g1.c, g1); if (!c0 || !c1) return null;
  const res = {}, sc = c1[2] / c0[2], dd = c0[2] - c1[2], att = Math.exp(sigma * dd);
  for (const M of ['C', 'A', 'B']) {
    let e = 0, f = 0, eT = 0, fT = 0;
    for (let y = 0; y < F.th; y++) for (let x = 0; x < F.tw; x++) {
      const px = M === 'C' ? x : M === 'A' ? x + (c0[0] - c1[0]) : c0[0] + (x - c1[0]) * sc, py = M === 'C' ? y : M === 'A' ? y + (c0[1] - c1[1]) : c0[1] + (y - c1[1]) * sc;
      for (let j = 0; j < F.n; j++) {
        const fv = at(F, j, x, y), rv = M === 'B' ? att * cumAt(R, px, py, Math.max(0.5, F.edges[j] + dd)) : bil(R, j, px, py);
        e += Math.abs(rv - fv); f += Math.abs(fv); if (j === F.n - 1) { eT += Math.abs(rv - fv); fT += Math.abs(fv); }
      }
    }
    res[M] = { all: f ? e / f : null, total: fT ? eT / fT : null };
  }
  return { res, motionPx: Math.hypot(c1[0] - c0[0], c1[1] - c0[1]), d0: c0[2], d1: c1[2] };
}
(async () => {
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    const A1 = 'if (!used.length) return 0;', A2 = 'halo.drawn = used.length; halo.lamps =';
    await page.route('**/js/drive-three-halo.js', async (route) => {
      const res = await route.fetch(); let src = await res.text();
      if (src.split(A1).length !== 2 || src.split(A2).length !== 2) throw Error('patch anchor not found exactly once');
      src = src.replace(A1, `{ const oc = globalThis.SL_ONLY_CAR; if (oc !== undefined) for (let k = used.length - 1; k >= 0; k--) if (used[k].L.car !== oc) used.splice(k, 1); }\n      ` + A1);
      src = src.replace(A2, `globalThis.SL_RP_LAST = { eye: eye.slice(), tanH, w: p.w, h: p.h, tw: tab[0], th: tab[1], sigma: sig, lamps: used.map((q) => ({ car: q.L.car, P: [q.L.x, q.L.y, q.L.z] })) };\n      ` + A2);
      await route.fulfill({ response: res, body: src, headers: { ...res.headers(), 'content-type': 'text/javascript' } });
    });
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.UI?.loadScene && window.RF?.DriveAnim && window.RF?.DriveBench, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries({ gpuRenderer: true })) V.setOwn(k, v); });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await page.evaluate(([w, h]) => { const p = RF.DriveAnim._.V.canvas.parentElement; for (const el of [p, p.closest('.canvas-wrap, .dp-stage')].filter(Boolean)) { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.flex = 'none'; } dispatchEvent(new Event('resize')); }, [CW, CH]);
    await sleep(2000);
    for (const sc of ['city', 'mountain']) {
      const msg = await page.evaluate(async (sc) => {
        const V = RF.DriveAnim._.V, d = await (await fetch('samples/bench/' + sc + '.json', { cache: 'no-cache' })).json();
        d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE, { haloConePass: 'off', haloPolar: 'off', haloFarStagger: 'off', playing: false });
        return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v));
      }, sc);
      await sleep(2500); console.log(sc, msg);
      const used = new Set();
      for (let q = 0; q < NSEQ; q++) {
        // drive 1.5 s (unfiltered), then pick the far car nearest 120 m not measured yet
        const pick = await page.evaluate(async ([DT, used]) => {
          const A = RF.DriveAnim._, V = A.V, st = A.S(V.ui), v = (+V.ui.dvOpts.speed || 50) / 3.6; delete globalThis.SL_ONLY_CAR;
          for (let i = 0; i < 30; i++) { st.dist += v * DT; st.t += DT; A.frame(); }
          const s = globalThis.SL_RP_LAST; if (!s) return null;
          const cars = new Map(); for (const l of s.lamps) if (l.car !== undefined) { const c = cars.get(l.car) || []; c.push(l.P); cars.set(l.car, c); }
          let best = null;
          for (const [id, P] of cars) { if (used.includes(id)) continue; const c = [0, 1, 2].map((i) => P.reduce((a, p) => a + p[i], 0) / P.length), d = Math.hypot(c[0] - s.eye[0], c[1] - s.eye[1], c[2] - s.eye[2]); if (d >= 60 && d <= 250 && (!best || Math.abs(d - 120) < Math.abs(best.d - 120))) best = { id, d, n: P.length }; }
          return best;
        }, [DT, [...used]]);
        if (!pick) { console.log(sc, 'seq', q, 'no far car'); out({ kind: 'skip', scene: sc, q }); continue; }
        used.add(pick.id);
        const tabs = [], geos = [];
        for (let i = 0; i <= KS[KS.length - 1]; i++) {
          const r = await page.evaluate(async ([DT, id, step, read]) => {
            const A = RF.DriveAnim._, V = A.V, st = A.S(V.ui), v = (+V.ui.dvOpts.speed || 50) / 3.6; globalThis.SL_ONLY_CAR = id;
            if (step) { st.dist += v * DT; st.t += DT; }
            A.frame(); const s = globalThis.SL_RP_LAST, hs = V.three.haloState();
            const mine = s.lamps.filter((l) => l.car === id); if (!mine.length || !hs.on) return { gone: true };
            const c = [0, 1, 2].map((k) => mine.reduce((a, l) => a + l.P[k], 0) / mine.length);
            const g = { eye: s.eye, tanH: s.tanH, w: s.w, h: s.h, tw: s.tw, th: s.th, sigma: s.sigma, c };
            if (!read) return { g };
            const t = V.three.haloTableBytes('cum'); return { g, t: { b64: t.b64, w: t.w, h: t.h, bins: hs.bins, edges: hs.edges } };
          }, [DT, pick.id, i > 0, KS.includes(i)]);
          if (r.gone) { tabs.length = 0; break; }
          if (KS.includes(i)) { tabs.push([i, decode(r.t)]); geos.push(r.g); }
        }
        if (!tabs.length) { console.log(sc, 'seq', q, 'car', pick.id, 'left the table'); out({ kind: 'skip', scene: sc, q, car: pick.id, why: 'gone' }); continue; }
        const R = tabs[0][1], g0 = geos[0];
        for (let i = 0; i < tabs.length; i++) {
          const [k, F] = tabs[i], cmp = compare(R, F, g0, geos[i], g0.sigma);
          const row = { kind: 'err', scene: sc, q, car: pick.id, k, ...cmp }; out(row);
          console.log(sc, 'car', pick.id, 'k', k, cmp ? `d ${cmp.d0.toFixed(0)}->${cmp.d1.toFixed(0)} m, ${cmp.motionPx.toFixed(1)} cells · C ${f(cmp.res.C)} · A ${f(cmp.res.A)} · B ${f(cmp.res.B)}` : 'behind');
        }
      }
    }
    delete globalThis.SL_ONLY_CAR;
    if (errs.length) { console.log('page errors:', errs.slice(0, 5)); out({ kind: 'errors', errs: errs.slice(0, 5) }); }
  } finally { await b.close(); }
})();
function f(m) { return m.all === null ? '-' : (100 * m.all).toFixed(1) + '% / ' + (100 * m.total).toFixed(1) + '%'; }
