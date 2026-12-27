// HALO LOOK LAB (12-27): judges the oncoming beam fog (the "halo" settings) against a heavy reference, one number per failure Anya named. Nothing here ships in the app.
//   python3 tests/serve.py 8798 &   then, through the GPU lock:   node experiments/halo-perf/look/lab.js <port> <outdir> <jobs.json>
// jobs: { poses: [names], base: {options}, rows: [[name, {options}]], motion: true, shots: [row names to save as pictures] }
// Cars stand where the pose puts them (drive-anim.js is patched in flight: globalThis.__cars), the camera is still, exposure is fixed. H = picture with the fog beams - picture without.
// Measures compare whole pictures in stops (log2 of luminance over a floor of 5% of the bright tenth), so an error under a brightly lit road does not count. Printed x100. 0 = the reference.
//   err     mean |difference|                                          the whole miss
//   peak    the worst frame's err
//   slabs   second difference 8 px apart, smoothed 24 px along the band    wide bands: too few depth bins
//   steps   the same 2 px apart, smoothed 12                           fine bands: shadow copies, cell stairs
//   grain   error outside the range of the 4 neighbour pixels          speckle
//   leak    extra light in the 30 rows above the beam's top edge       fog above the cutoff
//   soft    pixels that edge is wider than the reference's (median)    a blurred cutoff
//   still   per-pixel spread over 12 frames of a frozen scene          flicker with nothing moving
//   crawl   mean |change of the error per frame| while the car closes in   sliding, waves, popping
//   bad     pixels that are NaN, infinite or negative
// The reference is the cone pass at 512 steps for every lamp: per pixel, no bins, no table. Against a direct sum along the rays (tilt and roll included, shadow maps off) it was within
// 2-4 % on surfaces and 1.00 past the range (12-27). The table with haloMoment 'on' is NOT a reference: it lit nearby surfaces up to 1.7x too much.
const fs = require('fs'), path = require('path'), pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const [port, OUT, JOBS] = process.argv.slice(2), J = JSON.parse(fs.readFileSync(JOBS, 'utf8'));
const REF = { haloDiv: 1.4, haloBins: 32, haloCrossingRefine: 256, haloRefineNeighbour: 'on', haloWidthStep: '0.25', haloMoment: 'off', haloTaa: 'off', haloJitter: 'off', haloBlur: 'off', haloDepthBlur: 'off', haloFarFine: 'off', haloFarStagger: 'off', haloConeEqui: 'off', haloLampWin: 'off', haloNearSub: 4, haloConePass: '2', haloConeAngle: 0, scatterCull: 'exact', shadowRes: '2048x1024', carBeamLimit: 'off' };
const FIX = { playing: false, expMode: 'fixed', fogLight: 'off', bounceLight: 'off', scatter: 0, wetness: 0, dryStreaks: 'off', glare: 'off', dynamicResolution: false, qualityGovernor: 'off', distanceLod: 'off', simCeiling: 'low', trafficHalo: 16, trafficShuffle: 'off', haloGain: 1, visibility: 1000, weather: 'custom', ownLow: 'builtin:sqm-samples.json:4', trafficSubTick: 'on', cabin: 'off' };
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await pw.chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(); p.on('pageerror', (e) => console.log('PAGE ERROR', String(e).slice(0, 300)));
  await p.route('**/js/drive-anim.js*', async (r) => { const q = await r.fetch(); let t = await q.text(); const a = "function logicCars(src, dist, t) {"; if (t.split(a).length !== 2) throw Error('anchor'); t = t.replace(a, a + ' if (globalThis.__cars) return globalThis.__cars(src, dist);'); await r.fulfill({ response: q, body: t }); });
  // the reference: every lamp marched per pixel by the cone pass, 512 steps, no bins and no table (checked against a direct sum along the rays: README below)
  const swap = async (file, prs) => p.route('**/js/' + file + '*', async (r) => { const q = await r.fetch(); let t = await q.text(); for (const [a, c] of prs) { if (t.split(a).length !== 2) throw Error(file + ': anchor ' + a.slice(0, 60)); t = t.replace(a, () => c); } await r.fulfill({ response: q, body: t }); });
  await swap('drive-three-beamcone.js', [['CP_MAX = 2,', 'CP_MAX = 8,'], ["const m = MARCH.replace('      //HOOK\\n', hook);", "const m = MARCH.replace('      //HOOK\\n', hook).replace('(tb - ta) / 16.0', () => '(tb - ta) / ' + (globalThis.__cpSteps || 16) + '.0').replace('k < 16;', () => 'k < ' + (globalThis.__cpSteps || 16) + ';');"], ['const k = [kind, atlas, sm, !!occ].join();', 'const k = [kind, atlas, sm, !!occ, globalThis.__cpSteps || 0].join();']]);
  await swap('drive-three-halo.js', [["String(look.haloConePass) === '2' ? 2 :", "String(look.haloConePass) === '2' ? (globalThis.__cpSteps ? 8 : 2) :"]]);
  if (process.env.LAB_SWAP) for (const [file, prs] of Object.entries(JSON.parse(fs.readFileSync(process.env.LAB_SWAP, 'utf8')))) await swap(file, prs);   // try a shader change without touching the app
  await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF?.UI?.store && RF.DriveAnim, null, { timeout: 60000 });
  await p.evaluate(async ({ FIX, REF }) => {
    const s = (ms) => new Promise((q) => setTimeout(q, ms)), u = RF.UI, A = RF.DriveAnim._, V = A.V;
    for (let i = 0; i < 300 && (RF.SolverHost.loading() || u.solving); i++) await s(100); u.setMode('D');
    for (let i = 0; i < 600 && !(u.spec && u.spec.ev && u.spec.full && !u.solving && u.run && u.run.ctx.done); i++) await s(100);
    u.setDisplay('drive'); for (let i = 0; i < 300 && !V.three; i++) await s(100);
    const el = V.canvas.parentElement; for (const e of [el, el.closest('.canvas-wrap, .dp-stage')].filter(Boolean)) { e.style.width = '640px'; e.style.height = '360px'; e.style.flex = 'none'; } dispatchEvent(new Event('resize')); await s(500);
    const POSES = { // oncoming [metres ahead], cars ahead of us in our lane; step = metres the oncoming cars close per frame
      valley: { dist: 350, on: [190], ahead: [], step: .8 }, shadow: { dist: 350, on: [62], ahead: [34], step: .4 }, side: { dist: 1290, on: [70], ahead: [], step: .4 },
      // silhouettes: a car between us and the lamp, close to the lamp / halfway / close to us (the doubled outlines Anya calls the infinity mirror)
      silA: { dist: 350, on: [46], ahead: [34], step: .4 }, silB: { dist: 350, on: [44], ahead: [22], step: .4 }, silC: { dist: 350, on: [40], ahead: [12], step: .4 },
      multi: { dist: 350, on: [40, 85, 135, 200], ahead: [], step: .8 }, bend: { dist: 850, on: [95], ahead: [], step: .5 },
      // long approaches: the car passes through several depth bins (averaging over frames is not judged here, the steps are far too big for it)
      approach: { dist: 350, on: [110], ahead: [], step: 5 }, sag: { dist: 350, on: [240], ahead: [], step: 8 }, crest: { dist: 640, on: [200], ahead: [], step: 7 } };
    const car = (id, kind, rel, src) => ({ id, kind, rel, off: kind === 'oncoming' ? src.lane : 0, yaw: 0, v: 14, turning: false, brake: false });
    let P = null, k = 0; globalThis.__cars = (src) => P.on.map((x, i) => car('oncoming:' + i, 'oncoming', x - k * P.step, src)).concat(P.ahead.map((x, i) => car('preceding:' + i, 'preceding', x, src)));
    const L = globalThis.LAB = { W: 0, H: 0, POSES, hist: {} }, d0 = {};
    const frame = () => { const st = A.S(u); st.playing = false; st.dist = st.total = P.dist; st.t = 100 + k / 60; A.frame(); };
    const set = async (o) => { let n = 0; for (const [q, v] of Object.entries(o)) if (u.dvOpts[q] !== v) { V.setOwn(q, v); n++; } if (n) { frame(); await s(60); frame(); await s(60); } };
    L.load = async (name) => { P = POSES[name]; k = 0; const d = await (await fetch('samples/bench/mountain.json')).json(); d.options = Object.assign({}, d.options, FIX); RF.DriveAnim.loadState(u, d, (q, a, v) => V.setOwn(a, v)); await s(3500); await set(FIX); for (let i = 0; i < 8; i++) { frame(); await s(40); } const st = V.three.haloState(); return { lamps: st.lamps.length, beam: u.dvOpts.ownLow }; };
    const rgb = () => { const a = A.readHdr(), n = a.length / 4; if (!L.W) { const g = V.gl; L.W = g.W || g.simW || Math.round(Math.sqrt(n * 16 / 9)); L.H = n / L.W; if (n % L.W) throw Error('size ' + n + ' ' + L.W); } return a; };
    const lum = (a) => { const n = a.length / 4, o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = .2126 * a[4 * i] + .7152 * a[4 * i + 1] + .0722 * a[4 * i + 2]; return o; };
    const OFF = {}, RF_ = {}; L.OFF = OFF;
    const offOf = (quick) => OFF[quick] || (OFF[quick] = []);
    L.prepare = async (steps, quicks, ref) => { RF_.r = []; for (const q of Object.keys(OFF)) delete OFF[q];
      for (const q of quicks) { await set(Object.assign({}, REF, { trafficHalo: 0, haloConePass: 'off', carBeamLimit: q })); for (k = 0; k < steps; k++) { frame(); offOf(q).push(lum(rgb())); } }
      k = 0; globalThis.__cpSteps = 512; await set(Object.assign({}, REF, ref || {}, { trafficHalo: 16 })); frame(); L.refState = JSON.parse(JSON.stringify(V.three.haloState())); for (k = 0; k < steps; k++) { frame(); const a = lum(rgb()), o = OFF.off[k]; for (let i = 0; i < a.length; i++) a[i] -= o[i]; RF_.r.push(a); } k = 0; L.cone = V.three.coneState().lamps.map((q) => +q.share.toFixed(2)); globalThis.__cpSteps = ref && ref.keep ? 512 : 0;
      { const o = OFF.off[0], a = Float32Array.from(RF_.r[0], (v, i) => v + o[i]).sort(); L.floor = .05 * a[Math.floor(a.length * .9)]; }
      let t = 0, m = 0; for (const v of RF_.r[0]) { t += v; m = Math.max(m, v); } return { W: L.W, H: L.H, mean: t / RF_.r[0].length, max: m, lamps: L.cone, inTable: (L.refState.lamps || []).length }; };
    const slim = (h) => ({ div: +(+h.div).toFixed(2), tab: h.tab, clamp: h.tabClamp || undefined, bins: h.bins, cross: h.cross, nb: h.nb, ce: h.ce, lw: h.lw, width: h.width, moment: h.moment, jit: h.jit, blur: h.blur, dblur: h.dblur, taa: h.taa ? h.taa.valid + '/' + h.taa.n : 0, fine: h.fine && (h.fine.n || 1), far: h.far && h.far.k, lamps: (h.lamps || []).length });
    const lg = (H, O) => { const n = H.length, a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = Math.log2(Math.max(0, H[i] + O[i]) + L.floor); return a; };
    const measure = (H, R) => { const W = L.W, HH = L.H, N = H.length, E = new Float32Array(N); let sr = 0, se = 0, bad = 0; for (let i = 0; i < N; i++) { const v = H[i]; if (!isFinite(v)) bad++; E[i] = isFinite(v) ? v - R[i] : 0; se += Math.abs(E[i]); } sr = N;
      // speckle: how far a pixel's error stands outside the range of its four neighbours. steps: bands, smoothed 12 px along the band, both directions
      let steps = 0, grain = 0, slabs = 0; const B = 12, sm = new Float32Array(N), sv = new Float32Array(N);
      for (let y = 0; y < HH; y++) { let t = 0; for (let x = 0; x < W; x++) { t += E[y * W + x]; if (x >= B) t -= E[y * W + x - B]; sm[y * W + x] = t / Math.min(B, x + 1); } }
      for (let x = 0; x < W; x++) { let t = 0; for (let y = 0; y < HH; y++) { t += E[y * W + x]; if (y >= B) t -= E[(y - B) * W + x]; sv[y * W + x] = t / Math.min(B, y + 1); } }
      for (let y = B; y < HH - 2; y++) for (let x = B; x < W - 2; x++) { const i = y * W + x, e = E[i], u1 = E[i - W], d1 = E[i + W], l1 = E[i - 1], r1 = E[i + 1]; steps += Math.abs(sm[i - 2 * W] - 2 * sm[i] + sm[i + 2 * W]) + Math.abs(sv[i - 2] - 2 * sv[i] + sv[i + 2]); grain += Math.max(0, e - Math.max(u1, d1, l1, r1)) + Math.max(0, Math.min(u1, d1, l1, r1) - e); }
      { const q = 24, h = 8, a = new Float32Array(N), b2 = new Float32Array(N); for (let y = 0; y < HH; y++) { let t = 0; for (let x = 0; x < W; x++) { t += E[y * W + x]; if (x >= q) t -= E[y * W + x - q]; a[y * W + x] = t / Math.min(q, x + 1); } } for (let x = 0; x < W; x++) { let t = 0; for (let y = 0; y < HH; y++) { t += E[y * W + x]; if (y >= q) t -= E[(y - q) * W + x]; b2[y * W + x] = t / Math.min(q, y + 1); } }
        for (let y = q; y < HH - h; y++) for (let x = q; x < W - h; x++) { const i = y * W + x; slabs += Math.abs(a[i - h * W] - 2 * a[i] + a[i + h * W]) + Math.abs(b2[i - h] - 2 * b2[i] + b2[i + h]); } }
      // the cutoff: per column, the reference's steepest fall going up the picture (row 0 = top). leak = extra light in the 3..30 rows above it; soft = how many pixels wider the fall is
      let lk = 0, lr = 0; const wd = [], w = 14; for (let x = 0; x < W; x += 2) { let g = 0, y0 = -1; for (let y = w + 2; y < HH - w - 2; y++) { const d = R[(y + 1) * W + x] - R[(y - 1) * W + x]; if (d > g) { g = d; y0 = y; } } if (y0 < 0) continue;
        const wid = (Q) => { let mx = -1e9, mn = 1e9, m = 1e-12; for (let y = y0 - w; y <= y0 + w; y++) { const v = Q[y * W + x]; if (v > mx) mx = v; if (v < mn) mn = v; m = Math.max(m, Q[(y + 1) * W + x] - Q[(y - 1) * W + x]); } return [(mx - mn) / (m / 2), mx, mn]; };
        const a = wid(R); if (a[1] - a[2] < .5 || a[0] > 12) continue; wd.push(wid(H)[0] - a[0]); for (let y = Math.max(0, y0 - 30); y < y0 - 2; y++) { lk += Math.max(0, H[y * W + x] - R[y * W + x]); lr++; } }
      wd.sort((a, b) => a - b); return { err: se / sr, slabs: slabs / sr, steps: steps / sr, grain: grain / sr, leak: lr ? lk / lr : 0, soft: (wd[wd.length >> 1] || 0) / 100, cols: wd.length, bad, E, sr }; };
    L.row = async (o, steps, wantStill) => { const q = o.carBeamLimit === 'quick' ? 'quick' : 'off', offs = OFF[q]; k = 0; await set(Object.assign({ trafficHalo: 16 }, o)); for (let i = 0; i < 6; i++) frame(); const st = slim(V.three.haloState());
      const get = () => { const a = lum(rgb()), z = offs[k]; for (let i = 0; i < a.length; i++) a[i] -= z[i]; return a; };
      let still = null; const first = get(); L.last = first; if (wantStill) { const n = first.length, m = new Float64Array(n), v = new Float64Array(n); for (let f = 0; f < 12; f++) { frame(); const a = get(); for (let i = 0; i < n; i++) { const z = Math.log2(Math.max(0, a[i] + OFF.off[0][i]) + L.floor); m[i] += z; v[i] += z * z; } } let t = 0; for (let i = 0; i < n; i++) t += Math.sqrt(Math.max(0, v[i] / 12 - (m[i] / 12) ** 2)); still = t / n; }
      const acc = { err: 0, slabs: 0, steps: 0, grain: 0, leak: 0, soft: 0, cols: 0, bad: 0 }; let crawl = 0, cn = 0, prev = null, peak = 0; const kym = new Float32Array(steps * L.H), kr = new Float32Array(steps * L.H), col = L.col || (L.W >> 1);
      for (k = 0; k < steps; k++) { frame(); const Q = get(), R = RF_.r[k], H = lg(Q, OFF.off[k]), M = measure(H, lg(R, OFF.off[k])); for (const z of Object.keys(acc)) acc[z] += M[z] / (z === 'bad' ? 1 : steps); peak = Math.max(peak, M.err); if (prev) { let t = 0; for (let i = 0; i < H.length; i++) t += Math.abs(M.E[i] - prev[i]); crawl += t / M.sr; cn++; } prev = M.E; for (let y = 0; y < L.H; y++) { kym[k * L.H + y] = Q[y * L.W + col]; kr[k * L.H + y] = R[y * L.W + col]; } }
      L.kym = { steps, h: L.H, m: kym, r: kr }; k = 0; return { state: st, ...acc, peak, still, crawl: cn ? crawl / cn : null }; };
    L.shot = async (o, at, full, ref) => { globalThis.__cpSteps = ref ? 512 : 0; k = 0; await set(Object.assign({ trafficHalo: 16 }, o)); k = Math.max(0, at - 6); for (let i = 0; i < 6; i++) { frame(); if (k < at) k++; } k = at; frame(); const a = rgb(), W = L.W, H = L.H, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), im = g.createImageData(W, H), z = L.OFF[!full && o.carBeamLimit === 'quick' ? 'quick' : 'off'][at], q = lum(a), ex = L.ex || 1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, j = 4 * (y * W + x); for (let e = 0; e < 3; e++) { const v = Math.max(0, full ? a[4 * i + e] : q[i] - z[i]) * ex; im.data[j + e] = 255 * Math.pow(v / (1 + v), 1 / 2.2); } im.data[j + 3] = 255; } g.putImageData(im, 0, 0); k = 0; globalThis.__cpSteps = 0; return c.toDataURL('image/png').split(',')[1]; };
    L.kymo = (ref) => { const K = L.kym, w = 6, c = document.createElement('canvas'); c.width = K.steps * w; c.height = K.h; const g = c.getContext('2d'), im = g.createImageData(c.width, c.height), D = ref ? K.r : K.m; for (let y = 0; y < K.h; y++) for (let x = 0; x < c.width; x++) { const v = Math.max(0, D[Math.floor(x / w) * K.h + y]) * (L.ex || 1), j = 4 * (y * c.width + x); im.data[j] = im.data[j + 1] = im.data[j + 2] = 255 * Math.pow(v / (1 + v), 1 / 2.2); im.data[j + 3] = 255; } g.putImageData(im, 0, 0); return c.toDataURL('image/png').split(',')[1]; };
    L.setEx = (e) => { L.ex = e; };
  }, { FIX, REF });
  const T0 = Date.now(), steps = J.steps || 24, log = (r) => fs.appendFileSync(path.join(OUT, 'rows.jsonl'), JSON.stringify(r) + '\n');
  for (const pose of J.poses) {
    const l = await p.evaluate((n) => LAB.load(n), pose), rr = J.base ? [J.base] : [], quick = [...new Set(['off', ...J.rows.map((r) => (Object.assign({}, J.base, r[1]).carBeamLimit) || 'off')])];
    const pr = await p.evaluate(([n, q, ref]) => LAB.prepare(n, q, ref), [steps, quick, J.ref]); console.log(pose, JSON.stringify(l), JSON.stringify(pr)); log({ pose, name: 'REFERENCE', ...pr });
    await p.evaluate((e) => LAB.setEx(e), 0.5 / Math.max(1e-9, pr.mean) * .35);
    const save = async (n, o) => { for (const full of J.full ? [false, true] : [false]) fs.writeFileSync(path.join(OUT, [pose, n.replace(/[^\w.-]+/g, '_')].join('--') + (full ? '-full' : '') + '.png'), Buffer.from(await p.evaluate(([o, at, f, r]) => LAB.shot(o, at, f, r), [o, J.at || 0, full, n === 'reference']), 'base64')); };
    if (J.shots) await save('reference', REF);
    for (const [name, ch] of J.rows) { const o = Object.assign({}, REF, { haloConeAngle: 30 }, J.base, ch), r = await p.evaluate(([o, n, s]) => LAB.row(o, n, s), [o, steps, J.still !== false]); log({ pose, name, ch, ...r }); if (J.time) { const file = (n) => path.join(OUT, [pose, n.replace(/[^\w.-]+/g, '_')].join('--') + '-time.png'); fs.writeFileSync(file(name), Buffer.from(await p.evaluate(() => LAB.kymo()), 'base64')); if (!fs.existsSync(file('reference'))) fs.writeFileSync(file('reference'), Buffer.from(await p.evaluate(() => LAB.kymo(true)), 'base64')); }
      console.log(pose.padEnd(7), name.padEnd(34), ['err', 'peak', 'slabs', 'steps', 'grain', 'leak', 'soft', 'still', 'crawl'].map((z) => z + ' ' + (r[z] == null ? '-' : (100 * r[z]).toFixed(z === 'grain' ? 3 : 2)).padStart(6)).join('  '), r.bad ? 'BAD ' + r.bad : '', JSON.stringify(r.state).replace(/"/g, ''));
      if (J.shots && (J.shots === 'all' || J.shots.includes(name))) await save(name, o); }
  }
  console.log('seconds', ((Date.now() - T0) / 1000).toFixed(0)); await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 600)); process.exit(1); });
