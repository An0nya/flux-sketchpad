// Throwaway (halo-taa, 11-29): the APP build of halo TAA (haloTaa 2/3/4) on the final image, against taa3.js (the experiment it was built from).
// Same harness as refine-bins-image.js (load once, options set in place, readHdr luminance, error = sum |L - L_truth| / sum |L_truth - L_off|).
// Per pose: truth (cells 1.4, 32 bins, refine 256, TAA off), then per config: TAA off, TAA 2 / 3 / 4 after enough frames on the still pose to fill the
// history; plus the control TAA 3 with SL_TAA_NOJIT (every slot the same table: must equal TAA off). taa3 expectation (straight 12/r8): 64 / 33 (N2) / 42 (N3) / 37 (N4).
// python3 tests/serve.py <port>, then: node experiments/halo-perf/taa-app.js <port> <out.jsonl>   (take the GPU lock first)
const fs = require('fs'), path = require('path'), pw = require('/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +process.argv[2], OUT = process.argv[3], CW = 856, CH = 482;
const CFGS = [[12, 8], [16, 8], [16, 32]], NS = ['off', '2', '3', '4'];
const DUMP = process.env.DUMP ? process.env.DUMP.split(',').map((x) => x.split('x').map(Number)) : null, ONLY = process.env.POSE || '';   // DUMP=12x8,12x32 -> PNGs for those (bins x refine)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (row) => fs.appendFileSync(OUT, JSON.stringify(row) + '\n');
const ANYA = JSON.parse(fs.readFileSync(path.join(__dirname, 'state-straight-2033m.json'), 'utf8'));
const lum = (b64) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
function err(L, T, O) { let e = 0, h = 0; for (let i = 0; i < L.length; i++) { e += Math.abs(L[i] - T[i]); h += Math.abs(T[i] - O[i]); } return { rel: h ? e / h : null, halo: h / L.length }; }
async function dump(page, name, L, T, n) {
  let w = Math.round(Math.sqrt(n * CW / CH)); for (let d = 0; d < 40 && n % w; d++) w = Math.round(Math.sqrt(n * CW / CH)) + (d % 2 ? -1 : 1) * Math.ceil(d / 2);   // the sim image keeps the canvas aspect: nearest exact divisor
  if (n % w) throw Error('no width found for ' + n);
  const h = n / w; console.log('dump', name, w + 'x' + h);
  const png = await page.evaluate(([La, Ta, w, h]) => {
    const L = new Float32Array(La), T = new Float32Array(Ta), c = document.createElement('canvas'); c.width = 3 * w; c.height = h; const g = c.getContext('2d'), im = g.createImageData(3 * w, h);
    const tm = (v) => 255 * Math.pow(Math.max(0, v) / (1 + Math.max(0, v)), 1 / 2.2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, v = [tm(L[i] * 4), tm(T[i] * 4), tm(Math.abs(L[i] - T[i]) * 16)]; for (let p = 0; p < 3; p++) { const k = 4 * (y * 3 * w + p * w + x); im.data[k] = im.data[k + 1] = im.data[k + 2] = v[p]; im.data[k + 3] = 255; } }
    g.putImageData(im, 0, 0); return c.toDataURL('image/png').split(',')[1];
  }, [Array.from(L), Array.from(T), w, h]);
  fs.writeFileSync(path.join(path.dirname(OUT), 'rbi-' + name + '.png'), Buffer.from(png, 'base64'));
}
(async () => {
  const b = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF?.UI?.loadScene && window.RF?.DriveAnim && window.RF?.DriveBench, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
    await page.evaluate(() => RF.DriveAnim._.V.setOwn('gpuRenderer', true));
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await page.evaluate(([w, h]) => { const p = RF.DriveAnim._.V.canvas.parentElement; for (const el of [p, p.closest('.canvas-wrap, .dp-stage')].filter(Boolean)) { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.flex = 'none'; } dispatchEvent(new Event('resize')); }, [CW, CH]);
    await sleep(2000);
    // load the pose ONCE (async tiles/objects settle), then each shot only sets the halo options in place: the scene must not change between shots
    const load = async (pose) => {
      await page.evaluate(async (pose) => {
        const V = RF.DriveAnim._.V, d = pose.anya ? JSON.parse(JSON.stringify(pose.anya)) : await (await fetch('samples/bench/' + pose.sc + '.json', { cache: 'no-cache' })).json();
        d.options = Object.assign({}, d.options, RF.DriveBench.PROFILE, { haloFarStagger: 'off', playing: false });
        return RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v));
      }, pose);
      await sleep(5000); await page.evaluate(() => { for (let i = 0; i < 10; i++) RF.DriveAnim._.frame(); }); await sleep(2000);
    };
    const BASE = { trafficHalo: null, haloDiv: null, haloBins: null, haloCrossingRefine: null, haloTaa: 'off' };
    const shot = async (pose, extra, nf = 0) => {
      await page.evaluate(([base, extra]) => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries(Object.assign({}, base, extra))) V.setOwn(k, v); }, [BASE, extra]);
      await sleep(300);
      return page.evaluate(async (nf) => {
        const A = RF.DriveAnim._, V = A.V; globalThis.SL_HALO_TQ = 1; V.three.haloTqPoll();
        A.frame(); A.frame(); for (let k = 0; k < nf; k++) A.frame(); const hdr = A.readHdr(), n = hdr.length / 4, L = new Float32Array(n);
        for (let i = 0; i < n; i++) L[i] = 0.2126 * hdr[4 * i] + 0.7152 * hdr[4 * i + 1] + 0.0722 * hdr[4 * i + 2];
        const hs = V.three.haloState(), u8 = new Uint8Array(L.buffer); let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
        V.three.haloTqPoll(); const ms = [];
        for (let k = 0; k < 5; k++) { A.frame(); await new Promise((r) => setTimeout(r, 40)); const q = V.three.haloTqPoll(); if (q.length) ms.push(q.reduce((x, y) => x + y, 0)); }
        ms.sort((x, y) => x - y);
        return { b64: btoa(s), n, info: { div: hs.div, bins: hs.bins, cross: hs.cross, nb: hs.nb, ce: hs.ce, drawn: hs.drawn, tab: hs.tab, on: hs.on, taa: hs.taa && { valid: hs.taa.valid, n: hs.taa.n, mode: hs.taa.mode, reset: hs.taa.reset, stat: hs.taa.stat } }, ms: ms.length ? ms[ms.length >> 1] : null, nms: ms.length };
      }, nf);
    };
    const POSES = [{ name: 'city', sc: 'city' }, { name: 'mountain', sc: 'mountain' }, { name: 'anya-straight-2033m', anya: ANYA }];
    for (const pose of POSES.filter((p) => !ONLY || p.name === ONLY)) {
      await load(pose);
      const pr = await page.evaluate(() => RF.DriveBench.PROFILE); Object.assign(BASE, { trafficHalo: pr.trafficHalo, haloDiv: pr.haloDiv, haloBins: pr.haloBins, haloCrossingRefine: pr.haloCrossingRefine });
      const off = await shot(pose, { trafficHalo: 0 }), O = lum(off.b64);
      const tr = await shot(pose, { haloDiv: 1.4, haloBins: 32, haloCrossingRefine: 256 }), T = lum(tr.b64);
      const rep = await shot(pose, { haloDiv: 1.4, haloBins: 32, haloCrossingRefine: 256 }), R = lum(rep.b64);
      const ctl = { kind: 'control', pose: pose.name, repeat: err(R, T, O).rel, haloLight: err(T, T, O).halo, offOn: off.info.on, truth: tr.info, truthMs: tr.ms }; out(ctl);
      console.log(pose.name, 'control: truth repeat', ctl.repeat, '(want 0) · mean halo light', ctl.haloLight.toExponential(2), '(want > 0) · truth', JSON.stringify(tr.info), tr.ms && tr.ms.toFixed(1) + ' ms');
      for (const [bins, cr] of CFGS) {
        const row = { kind: 'cfg', pose: pose.name, bins, refine: cr, err: {}, ms: {}, taa: {} };
        let offL = null;
        for (const N of NS) {
          const r = await shot(pose, { haloDiv: 2.8, haloBins: bins, haloCrossingRefine: cr, haloTaa: N }, N === 'off' ? 0 : +N + 2), L = lum(r.b64);
          if (N === 'off') offL = L;
          row.err[N] = err(L, T, O).rel; row.ms[N] = r.ms; row.taa[N] = r.info.taa;
        }
        await page.evaluate(() => { globalThis.SL_TAA_NOJIT = 1; });
        const c = await shot(pose, { haloDiv: 2.8, haloBins: bins, haloCrossingRefine: cr, haloTaa: '3' }, 5);
        await page.evaluate(() => { delete globalThis.SL_TAA_NOJIT; });
        row.nojit = err(lum(c.b64), offL, O).rel; row.nojitTaa = c.info.taa;
        out(row);
        console.log(pose.name.padEnd(20), `bins ${String(bins).padStart(2)} r${String(cr).padStart(2)}`, '| err', NS.map((N) => N + ' ' + (100 * row.err[N]).toFixed(1).padStart(5) + '%').join('  '), '| ms', NS.map((N) => row.ms[N] === null ? '-' : row.ms[N].toFixed(2)).join(' '), '| nojit vs off', (100 * row.nojit).toFixed(3) + '% valid', c.info.taa && c.info.taa.valid, '| valid', NS.slice(1).map((N) => row.taa[N] && row.taa[N].valid).join('/'));
      }
      const t2 = await shot(pose, { haloDiv: 1.4, haloBins: 32, haloCrossingRefine: 256 }), o2 = await shot(pose, { trafficHalo: 0 });
      const drift = { kind: 'drift', pose: pose.name, truthEndVsStart: err(lum(t2.b64), T, O).rel, offEndVsStart: err(lum(o2.b64), O, T).rel }; out(drift);
      console.log(pose.name, 'drift: truth end vs start', (100 * drift.truthEndVsStart).toFixed(2) + '%', '· off end vs start', (100 * drift.offEndVsStart).toFixed(2) + '% (both want ~0)');
    }
    if (errs.length) { console.log('page errors:', errs.slice(0, 5)); out({ kind: 'errors', errs: errs.slice(0, 5) }); }
  } finally { await b.close(); }
})();
