/* CB: tree cards that turn smoothly (option cardBlend, 12-28). Forest road, every tree a card, 3 m in 5 cm steps: with it on, no large part of a tree pops between two frames, no shader fails, and off gives back the first picture (exactly so on a saved spot without fog and traffic, 12-28).
   node tests/regress/CB-card-blend.js <port> [state.json] [picture folder] */
const pw = require(process.env.PLAYWRIGHT || 'playwright'), fs = require('fs'), port = process.argv[2] || 8746, state = process.argv[3], dir = process.argv[4];
let bad = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + ' ' + JSON.stringify(d === undefined ? '' : d)); if (!c) bad++; };
(async () => {
  const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] }), p = await (await b.newContext({ viewport: { width: 1900, height: 1300 } })).newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 300))); p.on('console', (m) => { if (m.type() === 'error' && !/404|ERR_/.test(m.text())) errs.push(m.text().slice(0, 600)); });
  await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF && RF.UI && RF.UI.store && RF.DriveAnim, null, { timeout: 60000 });
  const r = await p.evaluate(async ([D, want]) => {
    const s = (ms) => new Promise((q) => setTimeout(q, ms)), u = RF.UI, A = RF.DriveAnim._, V = A.V; for (let i = 0; i < 600 && (RF.SolverHost.loading() || u.solving); i++) await s(100); u.setMode('D'); for (let i = 0; i < 600 && !(u.spec && u.spec.ev && u.spec.full && !u.solving && u.run && u.run.ctx.done); i++) await s(100); u.setDisplay('drive'); for (let i = 0; i < 300 && !V.three; i++) await s(100);
    RF.DriveAnim.loadState(u, D || await (await fetch('samples/bench/phone-hills.json')).json(), (q, k, v) => V.setOwn(k, v)); await s(1500);
    for (const [k, v] of Object.entries({ meshTrees: true, meshFar: 'card', meshDetail: 'lod', treeDist: 1, restWhenStill: 'off', haloTaa: 'off', wetness: 0, wet: false, ev: 5, hdrOut: false, fogLight: 'off', trafficBeams: false, oncoming: false, preceding: false, following: false, traffic: false, people: false, animals: false, glareReuse: 'off', glareModel: 'none', glare: 'off', visibility: null, expMode: 'fixed', eyeModel: 'off', ownLow: 'builtin:sqm-samples.json:4', trafficShuffle: 'off' })) if (k in u.dvOpts) V.setOwn(k, v);
    let firstOff = null; const st = A.S(u), d0 = st.dist, out = {}, c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); st.playing = false;
    const grab = () => { A.frame(); c.width = V.canvas.width; c.height = V.canvas.height; g.drawImage(V.canvas, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
    const blocks = (d) => { const W = c.width, H = Math.floor(c.height * .5), B = 16, o = []; for (let y = 0; y + B <= H; y += B) for (let x = 0; x + B <= W; x += B) { let t = 0; for (let v = 0; v < B; v++) for (let h = 0; h < B; h++) t += d[((y + v) * W + x + h) * 4 + 1]; o.push(t / B / B); } return o; };   // mean green of 16 px blocks above the road: pixel sparkle averages out, a tree that changes its picture does not
    for (const [name, on] of [['settle', 'off'], ['off', 'off'], ['on', 'on'], ['off again', 'off']]) {
      V.setOwn('cardBlend', on); st.dist = st.total = d0; u.redrawSpec(); await s(3500); for (let i = 0; i < 6; i++) { A.frame(); await s(60); }
      { const sumOf = (d) => { let t = 0; for (const v of d) t = (t * 31 + v) >>> 0; return t; }; let same = 0, was = -1; for (let i = 0; i < 80 && same < 6; i++) { const t = sumOf(grab()); same = t === was ? same + 1 : 0; was = t; await s(100); } }   // until late pictures and beams have arrived
      const first = grab(), jumps = [], pics = []; let last = first, lastB = blocks(first), sum = 0; for (const v of first) sum = (sum * 31 + v) >>> 0;
      if (name === 'off' || name === 'on') for (let i = 1; i <= 60; i++) { st.dist = st.total = d0 + i * .05; const now = grab(); const n = blocks(now); jumps.push(n.map((v, k) => Math.abs(v - lastB[k]))); lastB = n; last = now; if (want && i % 5 === 0) pics.push(c.toDataURL('image/png')); if (i % 10 === 0) await s(5); }
      let far = 0; if (name === 'off') firstOff = first; else if (firstOff) for (let k = 0; k < first.length; k++) if (Math.abs(first[k] - firstOff[k]) > 8) far++;
      out[name] = { far, sum, jumps, pics, w: c.width, h: c.height, dist: st.dist };
    }
    // a pop: a block that changes in one step far more than in the step before and the step after (ordinary motion changes it in all three)
    for (const o of Object.values(out)) { const J = o.jumps, P = []; for (let i = 1; i + 1 < J.length; i++) P.push(J[i].filter((v, k) => v - Math.max(J[i - 1][k], J[i + 1][k]) > 6).length); o.jumps = P; }
    return out; }, [state ? JSON.parse(fs.readFileSync(state)) : null, !!dir]);
  if (dir) { fs.mkdirSync(dir, { recursive: true }); for (const n of ['off', 'on']) r[n].pics.forEach((q, i) => fs.writeFileSync(dir + '/' + n + String(i).padStart(2, '0') + '.png', Buffer.from(q.split(',')[1], 'base64'))); }
  const worst = (n) => Math.max(...r[n].jumps);
  ok('the worst pop between two frames is less than half as big', worst('off') >= 10 && worst('on') < worst('off') / 2, { off: r.off.jumps.join(' '), on: r.on.jumps.join(' '), size: [r.on.w, r.on.h], firstPicture: r.off.sum });
  ok('on changes the picture', r.on.far > 1000, r.on.far); ok('off again is the first picture (a tenth of the difference that on makes, or less: the sample scene never repeats exactly)', r['off again'].far <= r.on.far / 10, r['off again'].far); ok('no page or shader errors', !errs.length, errs.slice(0, 3));
  await b.close(); console.log(bad ? bad + ' failed' : 'CB: all checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('[FAIL] ' + e.message.slice(0, 400)); process.exit(1); });
