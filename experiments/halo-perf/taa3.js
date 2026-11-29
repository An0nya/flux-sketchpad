// Throwaway (halo-taa, 11-29): TAA step 3, on the FINAL image. Each frame, the halo table's grid is shifted by a sub-cell offset AND its bin edges are moved
// by a fraction of a bin (both the table and the lookup follow, so every single frame is a consistent, correct-looking frame). Then N frames are combined two ways:
//   naive: plain mean of the frames (what "blend the new frame into the history" converges to on a still pose; tends to blur by one cell);
//   taau:  per-pixel weighted mean, weight exp(-d^2 / (2 * 0.35^2)), d = distance (cells) from the pixel to the nearest table cell centre THAT frame, the
//          FSR2 / TAAU idea: each frame counts most where its samples actually landed, so the history converges to the fine signal, not a blurred one.
// Bin edges: the depth dimension is read pointwise at the pixel's depth, so the plain mean is already the right combination there.
// Still poses only (an ideal history: no motion, no reprojection). Motion is a later pass.
// Served-file patches (this browser only, files on disk unchanged):
//   drive-three.js: a shared uniform haloOffJ (vec2). drive-three-shaders.js: the lookup subtracts haloOffJ from the cell coordinate.
//   drive-three-halo.js: the table pass adds haloOffJ to the cell centre; haloOffJ = globalThis.SL_OFF (lookup side: unless SL_LOOKOFF === false, a control);
//   bin edges: each in-use edge except the last is moved toward its neighbour by |SL_EJ| of the log gap (SL_EJ in [-0.5, 0.5), sign = direction).
// Error = sum |L - L_truth| / sum |L_truth - L_off| (luminance of the HDR sim image). Truth = cells 1.4, 32 bins, refine 256, one unjittered frame.
// python3 tests/serve.py <port>, then: node experiments/halo-perf/taa3.js <port> <out.jsonl>   (take the GPU lock first)
const fs = require('fs'), path = require('path'), pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +process.argv[2], OUT = process.argv[3], CW = 856, CH = 482, NMAX = 8, NS = [1, 2, 3, 4, 8], SIG = 0.35;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (row) => fs.appendFileSync(OUT, JSON.stringify(row) + '\n');
const ANYA = JSON.parse(fs.readFileSync(path.join(__dirname, 'state-straight-2033m.json'), 'utf8'));
const lum = (b64) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
function err(L, T, O) { let e = 0, h = 0; for (let i = 0; i < L.length; i++) { e += Math.abs(L[i] - T[i]); h += Math.abs(T[i] - O[i]); } return h ? e / h : null; }
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const JIT = Array.from({ length: NMAX }, (_, i) => (i === 0 ? { off: [0, 0], ej: 0 } : { off: [halton(i, 2) - 0.5, halton(i, 3) - 0.5], ej: halton(i, 5) - 0.5 }));
const CFG = [
  { name: 'bench (2.8, 16, r32)', div: 2.8, bins: 16, cr: 32 },
  { name: '2.8, 16, r8', div: 2.8, bins: 16, cr: 8 },
  { name: '2.8, 12, r8', div: 2.8, bins: 12, cr: 8 },
  { name: '2.8, 8, r16', div: 2.8, bins: 8, cr: 16 },
  { name: '4, 16, r32', div: 4, bins: 16, cr: 32 },
  { name: '4, 16, r16', div: 4, bins: 16, cr: 16 },
  { name: '4, 12, r8', div: 4, bins: 12, cr: 8 },
  { name: '5.6, 16, r16', div: 5.6, bins: 16, cr: 16 },
];
(async () => {
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    const PATCH = {
      'drive-three.js': [['haloTab: new T.Vector2(48,', 'haloOffJ: new T.Vector2(0, 0), haloTab: new T.Vector2(48,', 1]],
      'drive-three-shaders.js': [['uniform vec2 haloUV, haloTab;', 'uniform vec2 haloUV, haloTab, haloOffJ;', 1], ['vec2 p=gl_FragCoord.xy*haloUV*haloTab-0.5, pc=floor(p), f=p-pc;', 'vec2 p=gl_FragCoord.xy*haloUV*haloTab-0.5-haloOffJ, pc=floor(p), f=p-pc;', 1]],
      'drive-three-halo.js': [
        ['const occU = (mm) => {', 'const occU = (mm) => { mm.uniforms.haloOffJ = { value: globalThis.SL_OFF || [0, 0] };', 1],
        ['const TMAIN = `float hgP', 'const TMAIN = `uniform vec2 haloOffJ;\nfloat hgP', 1],
        ['vec2 uv = (vec2(float(cx), float(px.y)) + 0.5) / haloTab, screen = uv * 2.0 - 1.0;', 'vec2 uv = (vec2(float(cx), float(px.y)) + 0.5 + haloOffJ) / haloTab, screen = uv * 2.0 - 1.0;', 2],
        ['u.haloTab.value.set(tab[0], tab[1]);', 'u.haloTab.value.set(tab[0], tab[1]); { const o = globalThis.SL_LOOKOFF === false ? [0, 0] : (globalThis.SL_OFF || [0, 0]); u.haloOffJ.value.set(o[0], o[1]); }', 1],
        ['haloEdgesFor(Math.hypot(used[0].L.x - eye[0], used[0].L.y - eye[1], used[0].L.z - eye[2]), edgesV);',
          'haloEdgesFor(Math.hypot(used[0].L.x - eye[0], used[0].L.y - eye[1], used[0].L.z - eye[2]), edgesV); { const ej = globalThis.SL_EJ || 0; if (ej) { const n = HALO_BINS, e0 = edgesV.slice(0, n); for (let i = 0; i < n - 1; i++) { const nb = ej > 0 ? e0[i + 1] : (i ? e0[i - 1] : 0.5); edgesV[i] = e0[i] * Math.pow(nb / e0[i], Math.abs(ej)); } } }', 1],
      ],
    };
    for (const [file, reps] of Object.entries(PATCH)) await page.route('**/js/' + file, async (route) => {
      const res = await route.fetch(); let src = await res.text();
      for (const [a, z, n] of reps) { const c = src.split(a).length - 1; if (c !== n) throw Error(`${file}: anchor found ${c}x, want ${n}: ${a.slice(0, 60)}`); src = src.split(a).join(z); }
      await route.fulfill({ response: res, body: src, headers: { ...res.headers(), 'content-type': 'text/javascript' } });
    });
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.UI?.loadScene && window.RF?.DriveAnim && window.RF?.DriveBench, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => RF.DriveAnim._.V.setOwn('gpuRenderer', true));
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await page.evaluate(([w, h]) => { const p = RF.DriveAnim._.V.canvas.parentElement; for (const el of [p, p.closest('.canvas-wrap, .dp-stage')].filter(Boolean)) { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.flex = 'none'; } dispatchEvent(new Event('resize')); }, [CW, CH]);
    await sleep(2000);
    const load = async (pose) => {
      await page.evaluate(async (pose) => {
        const V = RF.DriveAnim._.V, d = pose.anya ? JSON.parse(JSON.stringify(pose.anya)) : await (await fetch('samples/bench/' + pose.sc + '.json', { cache: 'no-cache' })).json();
        d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE, { haloFarStagger: 'off', playing: false });
        return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v));
      }, pose);
      await sleep(5000); await page.evaluate(() => { for (let i = 0; i < 10; i++) RF.DriveAnim._.frame(); }); await sleep(2000);
    };
    const BASE = {};
    const setOpts = (extra) => page.evaluate(([base, extra]) => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries(Object.assign({}, base, extra))) V.setOwn(k, v); }, [BASE, extra]);
    // one frame with jitter j: HDR luminance, the table size, and (optionally) table GPU ms (median of 5)
    const frame = (j, timeIt, lookOff = true) => page.evaluate(async ([j, timeIt, lookOff]) => {
      const A = RF.DriveAnim._, V = A.V; globalThis.SL_OFF = j.off; globalThis.SL_EJ = j.ej; globalThis.SL_LOOKOFF = lookOff; globalThis.SL_HALO_TQ = 1;
      A.frame(); A.frame(); const hdr = A.readHdr(), n = hdr.length / 4, L = new Float32Array(n);
      for (let i = 0; i < n; i++) L[i] = 0.2126 * hdr[4 * i] + 0.7152 * hdr[4 * i + 1] + 0.0722 * hdr[4 * i + 2];
      const hs = V.three.haloState(), u8 = new Uint8Array(L.buffer); let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
      let ms = null;
      if (timeIt) { V.three.haloTqPoll(); const a = []; for (let k = 0; k < 5; k++) { A.frame(); await new Promise((r) => setTimeout(r, 40)); const q = V.three.haloTqPoll(); if (q.length) a.push(q.reduce((x, y) => x + y, 0)); } a.sort((x, y) => x - y); ms = a.length ? a[a.length >> 1] : null; }
      globalThis.SL_OFF = [0, 0]; globalThis.SL_EJ = 0; globalThis.SL_LOOKOFF = true;
      return { b64: btoa(s), n, tab: hs.tab, edges: hs.edges, info: { div: hs.div, bins: hs.bins, cross: hs.cross, nb: hs.nb, drawn: hs.drawn }, ms };
    }, [j, timeIt, lookOff]);
    const POSES = [{ name: 'city', sc: 'city' }, { name: 'mountain', sc: 'mountain' }, { name: 'anya-straight-2033m', anya: ANYA }];
    for (const pose of POSES) {
      await load(pose);
      const pr = await page.evaluate(() => RF.DriveBench.PROFILE); Object.assign(BASE, { trafficHalo: pr.trafficHalo, haloDiv: pr.haloDiv, haloBins: pr.haloBins, haloCrossingRefine: pr.haloCrossingRefine });
      await setOpts({ trafficHalo: 0 }); const O = lum((await frame(JIT[0], false)).b64);
      await setOpts({ haloDiv: 1.4, haloBins: 32, haloCrossingRefine: 256 }); const tr = await frame(JIT[0], true), T = lum(tr.b64);
      const W = Math.round(Math.sqrt(tr.n * CW / CH)), H = tr.n / W; if (!Number.isInteger(H)) throw Error('sim size');
      // controls (bench config): repeat = 0; a half-cell offset applied to table AND lookup changes the image a little, to the table only (lookup not following) much more;
      // an edge jitter of 0.5 changes the image (the edges reach the shader)
      await setOpts({ haloDiv: 2.8, haloBins: 16, haloCrossingRefine: 32 });
      const c0 = lum((await frame(JIT[0], false)).b64), c0b = lum((await frame(JIT[0], false)).b64);
      const cBoth = lum((await frame({ off: [0.5, 0.5], ej: 0 }, false)).b64), cTab = lum((await frame({ off: [0.5, 0.5], ej: 0 }, false, false)).b64);
      const fe = await frame({ off: [0, 0], ej: 0.45 }, false), cEdge = lum(fe.b64);
      const ctl = { kind: 'control', pose: pose.name, repeat: err(c0b, c0, O), offBoth: err(cBoth, c0, O), offTableOnly: err(cTab, c0, O), edge: err(cEdge, c0, O), edgesJittered: fe.edges.slice(0, 4) };
      out(ctl);
      console.log(pose.name, `control: repeat ${ctl.repeat} (want 0) · half-cell offset, table+lookup ${(100 * ctl.offBoth).toFixed(1)}% vs table only ${(100 * ctl.offTableOnly).toFixed(1)}% (first must be clearly smaller) · edge jitter ${(100 * ctl.edge).toFixed(1)}% (want > 0), first edges ${fe.edges.slice(0, 4).map((x) => x.toFixed(2)).join(' ')}`);
      for (const c of CFG) {
        await setOpts({ haloDiv: c.div, haloBins: c.bins, haloCrossingRefine: c.cr });
        const fr = []; let tab = null, ms = null, info = null;
        for (let k = 0; k < NMAX; k++) { const r = await frame(JIT[k], k === 0); if (k === 0) { tab = r.tab; ms = r.ms; info = r.info; } fr.push(lum(r.b64)); }
        const [tw, th] = tab, n = fr[0].length;
        // per-frame per-pixel TAAU weight: distance from the pixel to that frame's nearest cell centre (cells), row 0 of the image = top
        const wOf = (k) => { const w = new Float32Array(n), o = JIT[k].off; for (let y = 0; y < H; y++) { const fy = (H - 1 - y + 0.5) / H * th - 0.5 - o[1], dy = fy - Math.round(fy); for (let x = 0; x < W; x++) { const fx = (x + 0.5) / W * tw - 0.5 - o[0], dx = fx - Math.round(fx); w[y * W + x] = Math.exp(-(dx * dx + dy * dy) / (2 * SIG * SIG)); } } return w; };
        const Wk = fr.map((_, k) => wOf(k));
        const rows = NS.map((N) => {
          const nv = new Float32Array(n), tv = new Float32Array(n);
          for (let i = 0; i < n; i++) { let s = 0, sw = 0, swv = 0; for (let k = 0; k < N; k++) { s += fr[k][i]; sw += Wk[k][i]; swv += Wk[k][i] * fr[k][i]; } nv[i] = s / N; tv[i] = sw > 1e-6 ? swv / sw : s / N; }
          return { N, naive: err(nv, T, O), taau: err(tv, T, O) };
        });
        out({ kind: 'cfg', pose: pose.name, cfg: c, tab, ms, info, rows });
        const pc = (x) => (100 * x).toFixed(1).padStart(5);
        console.log(pose.name.padEnd(20), c.name.padEnd(20), 'table', ms === null ? '  -  ' : ms.toFixed(2).padStart(5), 'ms |', rows.map((r) => `N${r.N} ${pc(r.naive)}/${pc(r.taau)}`).join(' '));
      }
    }
    if (errs.length) { console.log('page errors:', errs.slice(0, 5)); out({ kind: 'errors', errs: errs.slice(0, 5) }); }
  } finally { await b.close(); }
})();
