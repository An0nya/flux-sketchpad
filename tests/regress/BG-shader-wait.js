// BG: shaders are built in the background (js/drive-anim.js PREPARING, js/drive-three.js GATE). The graphics driver is made slow here: every shader of the 3D scene reports "not ready" for SLOW ms after its link.
// While it waits the page must not ask that shader anything (that is what freezes a real slow driver), the old picture must keep moving, and the settled picture must be the one a blocking frame draws.
// Run: python3 tests/serve.py <port> &  PLAYWRIGHT=... node tests/regress/BG-shader-wait.js <port>
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright'), port = +(process.argv[2] || 8746), SLOW = 2500;
let fails = 0; const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? ' — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); if (!c) fails++; };
(async () => {
  const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] }), errs = [], gl = [];
  try {
    const p = await (await b.newContext({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 2 /* finer than the picture, so the sharp layer works */ })).newPage();
    p.on('pageerror', (e) => errs.push(String(e).slice(0, 200))); p.on('console', (m) => { if (/GL_INVALID|INVALID_OPERATION/.test(m.text())) gl.push(m.text().slice(0, 160)); });
    await p.addInitScript((SLOW) => {
      window.SL_BG_SHADERS = true; const G = WebGL2RenderingContext.prototype, src = new WeakMap(), big = new WeakSet(), at = new WeakMap(), T = window.__bg = { asked: [], links: 0, slow: SLOW };
      const wrap = (n, f) => { const g = G[n]; G[n] = function (...a) { return f.call(this, g, a); }; }, waiting = (q) => at.has(q) && performance.now() - at.get(q) < T.slow;
      wrap('shaderSource', function (g, a) { src.set(a[0], /#define varying in/.test(a[1]) ? 1 : 0); return g.apply(this, a); });
      wrap('attachShader', function (g, a) { if (src.get(a[1])) big.add(a[0]); return g.apply(this, a); });
      wrap('linkProgram', function (g, a) { if (big.has(a[0])) { at.set(a[0], performance.now()); T.links++; } return g.apply(this, a); });
      wrap('getProgramParameter', function (g, a) { if (a[1] === 0x91B1) return waiting(a[0]) ? false : g.apply(this, a); if (waiting(a[0])) T.asked.push('getProgramParameter ' + a[1]); return g.apply(this, a); });
      for (const n of ['getProgramInfoLog', 'getUniformLocation', 'getActiveUniform', 'getActiveAttrib', 'useProgram']) wrap(n, function (g, a) { if (a[0] && waiting(a[0])) T.asked.push(n); return g.apply(this, a); });
    }, SLOW);
    await p.goto('http://127.0.0.1:' + port + '/index.html'); await p.waitForFunction(() => window.RF?.UI?.store && RF.DriveAnim, null, { timeout: 60000 });
    const r = await p.evaluate(async () => {
      const s = (ms) => new Promise((q) => setTimeout(q, ms)), u = RF.UI, _ = RF.DriveAnim._, V = _.V, T = window.__bg, out = {};
      for (let i = 0; i < 300 && (RF.SolverHost.loading() || u.solving); i++) await s(100);
      u.setMode('D'); for (let i = 0; i < 600 && !(u.spec && u.spec.ev && u.spec.full && !u.solving && u.run && u.run.ctx.done); i++) await s(100); u.setDisplay('drive'); for (let i = 0; i < 300 && !V.three; i++) await s(100);
      out.parallel = SL_COMPILE.parallel; out.first = { pending: _.PREP.pending, why: V.why };
      const d = await (await fetch('samples/bench/phone-drive.json')).json(); RF.DriveAnim.loadState(u, d, (q, k, v) => V.setOwn(k, v)); await s(500); await _.prepared(); await s(1500); await _.prepared();
      const settled = () => ({ pending: _.PREP.pending, hold: _.PREP.hold, note: V.why });
      out.loaded = Object.assign(settled(), { asked: T.asked.length, links: T.links });
      const settle = async (ms) => { const t = performance.now(); let done = false; _.prepared().then(() => { done = true; }); while (!done && performance.now() - t < ms) await s(50); return { done, ms: Math.round(performance.now() - t), hold: _.PREP.hold, pending: _.PREP.pending, note: V.why }; };
      // 0. a setting that swaps objects to another material: the new look and the old one must not delete each other's shaders (phone, 12-26: never ended). Sharp reflectors, with a canvas finer than the picture.
      { const o = u.dvOpts, was = { simCeiling: o.simCeiling, sharpReflectors: o.sharpReflectors, glare: o.glare }; T.slow = 1000;
        const swap = async (v) => { const all = SL_COMPILE.programs; V.setOwn('sharpReflectors', v); const q = await settle(12000); return Object.assign(q, { links: SL_COMPILE.programs - all, sharp: !!V.three.sharpTexture() }); };
        V.setOwn('glare', 0); V.setOwn('simCeiling', 'small'); await swap('on'); out.swapOff = await swap('off'); out.swapBack = await swap('on'); out.kept = V.three.gate.kept ? V.three.gate.kept() : null;
        for (const k in was) V.setOwn(k, was[k]); await settle(12000); T.slow = 2500; }
      const px = () => Uint8Array.from(V.gl.readHdr(), (x) => Math.min(255, Math.max(0, x) * 45)) /* the light itself: with the HDR output on, the ordinary canvas stays as it was */, copy = (q) => (q.data || q).slice(), diff = (a, c) => { let n = 0, m = 0, t = 0; for (let i = 0; i < a.length; i++) { const e = Math.abs(a[i] - c[i]); if (e) n++; if (e > m) m = e; t += e; } return { n, m, mean: +(t / a.length).toFixed(4), of: a.length }; };
      // 1. a change while driving: the old settings go on, the page stays live
      V.setOwn('playing', true); _.S(u).playing = true; u.redrawSpec(); await s(800);
      const change = async (list) => {
        const l0 = T.links, f0 = V.frames, d0 = _.S(u).dist; let gap = 0, last = performance.now(), on = true, during = 0, oldSeen = 0; const tick = (t) => { if (!on) return; gap = Math.max(gap, t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
        const call = performance.now(); for (const [k, v] of list) { V.setOwn(k, v); await s(120); } const wait = performance.now(), pend = _.PREP.pending, note = V.why;
        while (_.PREP.pending || _.PREP.hold) { during++; if (V.info.o[list[0][0]] !== list[0][1]) oldSeen++; await s(50); }
        on = false; return { links: T.links - l0, waited: Math.round(performance.now() - call), pend, note, frames: V.frames - f0, moved: Math.round((_.S(u).dist - d0) * 10) / 10, during, oldSeen, now: V.info.o[list[0][0]], gap: Math.round(gap) };
      };
      out.off = await change([['dryStreaks', !u.dvOpts.dryStreaks]]); out.back = await change([['dryStreaks', !u.dvOpts.dryStreaks]]);
      out.many = await change([['nightSky', 'off'], ['streakLimit', 'off'], ['lampShadows', 'off']]);
      // 2. paused: the settled picture is what a blocking frame draws
      V.setOwn('playing', false); _.S(u).playing = false; u.redrawSpec(); await s(300); V.setOwn('nightSky', 'moonlit'); out.pausedPending = _.PREP.pending; await _.prepared(); await s(200);
      const a = copy(px()); V.three.gate.flush(); _.frame(); const c = copy(px()); _.frame(); out.same = diff(a, c); out.noise = diff(c, copy(px()));
      // 2b. a shader first needed in mid-drive holds the picture; the drive is paused before it is ready, as the benchmark does between steps. Nothing may wait for ever (phone, 12-26).
      const heldThenPaused = async (own) => { V.setOwn('playing', true); _.S(u).playing = true; u.redrawSpec(); await s(500); V.p.look = Object.assign({}, V.p.look, own); for (let i = 0; i < 60 && !_.PREP.hold; i++) await s(16); const held = _.PREP.hold && !_.PREP.pending; _.S(u).playing = false; cancelAnimationFrame(V.raf); V.raf = 0; return held; };
      out.midHeld = await heldThenPaused({ dryStreaks: !u.dvOpts.dryStreaks, roadWear: 'by-type', signalLight: true, drySoft: 2 }); out.mid = await settle(9000);
      // 2c. a driver that never reports a shader as ready: after the time limit it is built the old way
      window.SL_BG_LIMIT = 4000; T.slow = 1e9; V.setOwn('drySoft', 1.7); out.neverPending = _.PREP.pending; out.never = await settle(15000); out.neverSet = V.info.o.drySoft; T.slow = 0; window.SL_BG_LIMIT = undefined; T.asked.length = 0; await s(300); T.slow = 2500;
      // 3. the context is lost while shaders are pending
      V.setOwn('fogLight', 'off'); out.lostPending = _.PREP.pending; const ext = V.gl.gl.getExtension('WEBGL_lose_context'); ext.loseContext(); await s(300); ext.restoreContext(); for (let i = 0; i < 200 && (V.lost || !V.three || _.PREP.pending || _.PREP.hold); i++) await s(100);
      out.restored = Object.assign(settled(), { lost: V.lost, failed: !!V.glFailed, three: !!V.three }); out.asked = T.asked.slice(0, 5); return out;
    });
    console.log(JSON.stringify(r));
    ok('BG this browser builds in the background', r.parallel === true);
    ok('BG the first picture settles and the note goes', !r.loaded.pending && !r.loaded.hold && !r.loaded.note, r.loaded);
    ok('BG a change while driving starts builds and says so', r.off.links > 5 && r.off.pend && /preparing/.test(r.off.note), r.off);
    ok('BG the old settings keep driving until then', r.off.oldSeen > 10 && r.off.frames > 10 && r.off.moved > 5, r.off);
    ok('BG the new settings arrive', r.off.now === false || r.off.now === true ? r.off.now !== r.back.now : false);
    ok('BG switching back builds nothing', r.back.links === 0, r.back);
    ok('BG three quick changes settle together', r.many.waited < 3 * SLOW + 3000 && r.many.links > 5, r.many); ok('BG the drive goes on through several changes', r.many.frames > 40, r.many.frames);
    ok('BG a paused change waits too', r.pausedPending === true);
    ok('BG the settled picture is the blocking one', r.same.mean <= r.noise.mean * 1.3 + .05 /* the fog tables are offset anew every frame, so two frames of one setting differ too */, { same: r.same, noise: r.noise });
    ok('BG a hold in mid-drive ends although the drive was paused', r.midHeld && r.mid.done && !r.mid.hold && !r.mid.note, [r.midHeld, r.mid]);
    ok('BG a change that swaps materials settles', r.swapOff.done && !r.swapOff.sharp && r.swapOff.links < 12, r.swapOff);
    ok('BG swapping back builds nothing', r.swapBack.done && r.swapBack.sharp && r.swapBack.links === 0, [r.swapBack, r.kept]);
    ok('BG a shader that never reports ready does not hold for ever', r.neverPending && r.never.done && r.neverSet === 1.7 && !r.never.note, [r.neverPending, r.never, r.neverSet]);
    ok('BG no question was put to a shader still being built', r.asked.length === 0, r.asked);
    ok('BG a context lost while waiting comes back', r.lostPending && r.restored.three && !r.restored.lost && !r.restored.failed && !r.restored.pending, r.restored);
    ok('BG no refused draws or page errors', !gl.length && !errs.length, [gl[0], errs[0]]);
  } finally { await b.close(); }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('[FAIL] BG ' + e.message.slice(0, 600)); process.exit(1); });
