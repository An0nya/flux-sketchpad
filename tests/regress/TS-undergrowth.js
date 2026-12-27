// TS: option undergrowth (trees-road 11-29). Off = the shipped bushes and verge blobs, byte-identical; on = D.Models.undergrowth rebuilds them
// each frame in the GPU object pass: bushes as 2-4 leafy clusters (role 4), verge plants as a bush / fern / grass-tuft mix (roles 5, 6: open
// funnels, cut in naturalFragment).
// Checks:
//  1. off is untouched: objectFragment and leafyFragment hash to the base commit eed5ae7 (same pins as TS-tree-style).
//  2. recipe, straight road: every verge plant (two lobes) becomes one plant (one underId), no lobe survives, nothing is a tree piece,
//     every piece clears the edge line by >= .3 m (vergeFoliage's promise), and a kit.bush becomes 2-4 role-4 clusters inside its footprint.
//  3. recipe is stable under a shift of the world (ids never come from position): shifted input -> the same pieces, shifted.
//  4. forest, leafy + detailed models: on puts undergrowth pieces in the natural bucket (ellipsoids and kind 8 funnels), keeps the tree
//     counts, removes the leafy verge lobes and changes the picture; off gives the first picture back. Also with natural trees.
//  6. undergrowthSpread: plants past the verge, never toward the road, inside a band that widens with distance (narrow beside the car),
//     none outside the view; spread off = exactly the plain undergrowth; on the GPU it adds pieces and off restores the picture.
//  7. groundGrass: shared ground text untouched, on changes the picture, off restores it (canvas screenshot hashes).
//  8. the soak test (shortened): three phases sampled, the car drives (distance grows), settings put back, file kind flux-soak.
//  9. underCards (plant cards past N m): 0 = exactly the 3D recipe; on, every spread plant is one card and none stays 3D, front-row plants
//     are 3D within N m and cards past N - 4 m (cross-fade between); the baked atlas has every view filled and nothing clipped at its
//     sides or top; on the GPU it draws cards, fewer 3D pieces, a changed picture, and 0 gives the picture back.
//  5. the "natural undergrowth" button toggles the option and its pressed state follows.
// Run: python3 tests/serve.py <port>, then PLAYWRIGHT=... node tests/regress/TS-undergrowth.js <port>
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +(process.argv[2] || 8806);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [], ok = (name, pass, detail) => { checks.push(!!pass); console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail !== undefined ? ' ' + JSON.stringify(detail).slice(0, 600) : '')); };
const errors = [];
const BASE = { obj: 3979485818, leafy: 3847265253 };   // re-pinned 12-27 (halo moment 'on' keeps each bin's exact totals; moment off draws the same); before that (traffic pitch four to a slot, street sides two to a slot; pictures with the lamp pattern off identical); 12-24: the shared lighting code changed on purpose (lamp shadows, tunnel lamps, headlamp tint, traffic tint, halo polar removal); 12-26: + #ifdef ROADCHAR blocks (roadWear) and STREAKCUT (streakLimit), + HALO_QUICK (carBeamLimit), offProgram text identical before and after
setTimeout(() => { console.log('[FAIL] watchdog: no result after 6 min (checks so far: ' + checks.length + ')'); process.exit(1); }, 6 * 60 * 1000).unref();
(async () => {
  const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1200, height: 860 } })).newPage();
    await page.addInitScript(() => localStorage.clear());
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.RF && RF.UI && RF.UI.loadScene && RF.DriveAnim, null, { timeout: 60000 });
    await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);

    const pins = await page.evaluate(async () => {
      const o = await import('/js/drive-three-objects.js');
      const h = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619) >>> 0; return x; };
      return { obj: h(o.objectFragment), leafy: h(o.leafyFragment), natFunnel: o.naturalFragment().includes('underCut') };
    });
    ok('1. off: classic shader text equals the base commit', pins.obj === BASE.obj && pins.leafy === BASE.leafy && pins.natFunnel, pins);

    const rec = await page.evaluate(() => {
      const D = RF.Drive, M = D.Models, Lw = 3.5, lobes = D.vergeFoliage({ seed: 7, density: 1.5, Lw }, { leafyFoliage: true });
      const plants = new Set(lobes.map((l) => l.foliageId.replace(/:-?1$/, ''))), out = M.undergrowth(lobes, [-2, 0.37]);
      const radius = (p) => p.k === 'cone' ? Math.max(p.ra, p.rb) : Math.max(p.rx, p.ry);
      let clear = Infinity; for (const p of out) clear = Math.min(clear, p.y > 0 ? p.y - radius(p) - 1.5 * Lw : -Lw / 2 - (p.y + radius(p)));
      const kinds = {}; for (const p of out) kinds[p.under] = (kinds[p.under] || 0) + 1;
      const bush = M.undergrowth([{ k: 'ell', cls: 'veg', mat: 'foliage', x: 10, y: 8, z: 0.55 * 0.9, rx: 0.9, ry: 0.9, rz: 0.54 }]);
      const inside = bush.every((p) => Math.hypot(p.x - 10, p.y - 8) + Math.max(p.rx, p.ry) <= 0.9 + 1e-9 && p.ntPlane[3] === 4 && p.natural);
      return { plants: plants.size, under: new Set(out.map((p) => p.underId)).size, lobesLeft: out.filter((p) => p.foliage).length, treeParts: out.filter((p) => p.detailPart || p.treeId).length,
        clear: +clear.toFixed(4), kinds, bushN: bush.length, inside, roles: [...new Set(out.map((p) => p.ntPlane[3]))].sort().join() };
    });
    ok('2. one plant per verge plant, no lobes or tree parts left, edge line cleared by >= .3 m; a bush is 2-4 clusters inside its footprint',
      rec.plants > 50 && rec.under === rec.plants && rec.lobesLeft === 0 && rec.treeParts === 0 && rec.clear >= 0.3 - 1e-9 && rec.kinds.bush && rec.kinds.fern && rec.kinds.grass
      && rec.bushN >= 2 && rec.bushN <= 4 && rec.inside && rec.roles === '4,5,6', rec);

    const shift = await page.evaluate(() => {
      const D = RF.Drive, M = D.Models, lobes = D.vergeFoliage({ seed: 7, density: 1.5, Lw: 3.5 }, { leafyFoliage: true }).filter((l) => l.x < 40);
      const bush = { k: 'ell', cls: 'veg', mat: 'foliage', x: 12, y: -4, z: 0.4, rx: 0.7, ry: 0.7, rz: 0.42 }, dx = 13.7, dy = -5.1;
      const sig = (list, ox, oy) => list.map((p) => [p.k, p.under, (p.x - ox).toFixed(5), (p.y - oy).toFixed(5), p.z.toFixed(5), p.k === 'cone' ? p.rb.toFixed(5) : p.rx.toFixed(5)].join()).sort().join('|');
      const eye = [-2, 0.37], a = M.undergrowth([...lobes, bush], eye), b = M.undergrowth([...lobes, bush].map((o) => ({ ...o, x: o.x + dx, y: o.y + dy })), [eye[0] + dx, eye[1] + dy]);
      return { same: sig(a, 0, 0) === sig(b, dx, dy), n: a.length };
    });
    ok('3. the same pieces after shifting the world (ids from sizes, not position)', shift.same && shift.n > 10, shift);

    const spr = await page.evaluate(() => {
      const D = RF.Drive, M = D.Models, Lw = 3.5, lobes = D.vergeFoliage({ seed: 7, density: 3, Lw }, { leafyFoliage: true }), eye = [-2, 0.37], tanH = Math.tan(45 * Math.PI / 180);
      const plain = M.undergrowth(lobes, eye), off = M.undergrowth(lobes, eye, null, { spread: false, tanH }), on = M.undergrowth(lobes, eye, null, { spread: true, tanH });
      const sig = (l) => l.map((p) => [p.k, p.x.toFixed(4), p.y.toFixed(4), p.z.toFixed(4)].join()).join('|'), sp = on.filter((p) => p.spread);
      const beyond = (p) => p.y > 0 ? p.y - 1.5 * Lw : -Lw / 2 - p.y, near = sp.filter((p) => p.x - eye[0] < 8), far = sp.filter((p) => p.x - eye[0] > 40);
      return { same: sig(plain) === sig(off), n: sp.length, minBeyond: +Math.min(...sp.map(beyond)).toFixed(3), nearMax: +Math.max(0, ...near.map(beyond)).toFixed(2), farMax: +Math.max(...far.map(beyond)).toFixed(2),
        outOfView: sp.filter((p) => Math.abs(p.y - eye[1]) > (p.x - eye[0]) * tanH * 1.2 + 3).length, behind: sp.filter((p) => p.x - eye[0] < -2.5).length };
    });
    const set = (o) => page.evaluate((o) => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries(o)) V.setOwn(k, v); }, o);
    await set({ gpuRenderer: true, playing: false });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await set({ scene: 'forest', leafyFoliage: true, detailedModels: true, samples: '1', treeNear: 128, treeStyle: 'classic', undergrowth: false }); await sleep(2500);
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' && RF.DriveAnim._.V.three, null, { timeout: 120000 }); await sleep(1000);
    const state = () => page.evaluate(async () => {
      const A = RF.DriveAnim._; A.frame(); const m = A.V.three.modelState(), b = A.V.three.objectBuffers();
      let sum = 0; for (let i = 0; i < b.rgba.length; i += 7) sum += b.rgba[i] * ((i % 13) + 1);
      return { near: m.nearTrees, far: m.farTrees, leaf: m.leafPrimitives, under: m.underPieces, cards: m.underCards, sum };
    });
    const nt = () => page.evaluate(async () => {
      const o = await import('/js/drive-three-objects.js'), T = await import('/vendor/three/three.module.min.js'), src = o.naturalFragment(); let found = null;
      const keep = T.Object3D.prototype.onBeforeRender;
      T.Object3D.prototype.onBeforeRender = function () { if (this.isInstancedMesh && this.material && this.material.fragmentShader === src && this.count) found = this; };
      try { RF.DriveAnim._.frame(); } finally { T.Object3D.prototype.onBeforeRender = keep; }
      if (!found) return { found: false };
      const w = found.geometry.getAttribute('aShape').array, kinds = {}; for (let i = 0; i < found.count; i++) { const k = Math.round(w[i * 4 + 3]); kinds[k] = (kinds[k] || 0) + 1; }
      return { found: true, count: found.count, kinds };
    });
    const s0 = await state(); await set({ undergrowth: true }); await sleep(1500); const s1 = await state(), g1 = await nt();
    await set({ undergrowth: false }); await sleep(1000); const s2 = await state();
    await set({ treeStyle: 'natural' }); await sleep(1500); const n0 = await state(); await set({ undergrowth: true }); await sleep(1500); const n1 = await state();
    await set({ undergrowth: false }); await sleep(1000); const n2 = await state(); await set({ treeStyle: 'classic' }); await sleep(800);
    ok('4. on: undergrowth in the natural bucket (ellipsoids + kind 8), tree counts kept, verge lobes gone, picture changed; off restores it (classic and natural trees)',
      s0.under === 0 && s1.under > 50 && s1.near === s0.near && s1.far === s0.far && s1.leaf < s0.leaf && s1.sum !== s0.sum && s2.sum === s0.sum
      && g1.found && g1.kinds[0] > 0 && g1.kinds[8] > 0 && n1.under > 50 && n1.sum !== n0.sum && n2.sum === n0.sum, { s0, s1, s2, g1, n0, n1, n2 });

    await set({ undergrowth: true }); await sleep(1200); const u0 = await state(); await set({ undergrowthSpread: true }); await sleep(1200); const u1 = await state();
    await set({ undergrowthSpread: false }); await sleep(1000); const u2 = await state(); await set({ undergrowth: false }); await sleep(800);
    ok('6. spread: past the verge only, band narrow beside the car and wide ahead, nothing out of view; off = plain undergrowth; GPU adds pieces, off restores',
      spr.same && spr.n > 100 && spr.minBeyond > 0.3 && spr.nearMax < 5.6 && spr.farMax > 8 && spr.outOfView === 0 && spr.behind === 0 && u1.under > u0.under && u1.sum !== u0.sum && u2.sum === u0.sum, { spr, u0, u1, u2 });
    // 9. underCards
    const crd = await page.evaluate(() => {
      const D = RF.Drive, M = D.Models, lobes = D.vergeFoliage({ seed: 7, density: 3, Lw: 3.5 }, { leafyFoliage: true }), eye = [-2, 0.37], tanH = 1, N = 30;
      const sig = (l) => l.map((p) => [p.k, p.x.toFixed(4), p.y.toFixed(4), p.z.toFixed(4)].join()).join('|');
      const on = M.undergrowth(lobes, eye, null, { spread: true, tanH }), zero = M.undergrowth(lobes, eye, null, { spread: true, tanH, cards: 0 }), c = M.undergrowth(lobes, eye, null, { spread: true, tanH, cards: N });
      const units = (l, f) => l.filter((p) => p.plant && f(p)).length;
      const at = (p) => Math.hypot((p.underCard ? p.x : p.ntPlane[0]) - eye[0], (p.underCard ? p.y : p.ntPlane[1]) - eye[1]);
      const cards = c.filter((p) => p.underCard), solid = c.filter((p) => !p.underCard);
      const w = 64, h = 64, data = M.bakeUnderCards(w, h), views = M.UNDER_ROWS * 8; let edge = 0, empty = 0;
      for (let v = 0; v < views; v++) { let filled = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = data[4 * ((v * h + y) * w + x) + 3]; if (a > 0.5) { filled++; if (x === 0 || x === w - 1 || y === h - 1) edge++; } } if (filled < 20) empty++; }
      return { same: sig(zero) === sig(on), spreadUnits: units(on, (p) => p.spread), spreadCards: cards.filter((p) => p.spread).length, spreadSolid: solid.filter((p) => p.spread).length,
        frontCards: cards.filter((p) => !p.spread).length, nearestCard: +Math.min(...cards.filter((p) => !p.spread).map(at)).toFixed(2), farthestSolid: +Math.max(...solid.filter((p) => p.under).map(at)).toFixed(2),
        faded: solid.filter((p) => p.lod).length, rows: M.UNDER_ROWS, views, edge, empty };
    });
    await set({ undergrowth: true, undergrowthSpread: true }); await sleep(1200); const c0 = await state(); await set({ underCards: 30 }); await sleep(2500); const c1 = await state();
    await set({ underCards: 0 }); await sleep(1200); const c2 = await state(); await set({ undergrowth: false, undergrowthSpread: false }); await sleep(800);
    ok('9. plant cards: 0 = the 3D recipe; spread plants all cards, front row 3D within N m and cards past N - 4 m; atlas filled, unclipped; GPU draws cards, 0 restores',
      crd.same && crd.spreadUnits > 50 && crd.spreadCards === crd.spreadUnits && crd.spreadSolid === 0 && crd.frontCards > 0 && crd.nearestCard >= 26 - 1e-6 && crd.farthestSolid <= 30 + 1e-6 && crd.faded > 0
      && crd.edge === 0 && crd.empty === 0 && c0.cards === 0 && c1.cards > 50 && c1.under - c1.cards < c0.under && c1.sum !== c0.sum && c2.sum === c0.sum, { crd, c0, c1, c2 });
    // 7. groundGrass: the shared ground text is untouched (the splice is applied per material), on changes the picture, off gives it back
    const gtext = await page.evaluate(async () => { const m = await import('/js/drive-three-shaders.js'); return { clean: !m.ground.includes('grassOn'), spliced: m.withGroundGrass(m.ground).includes('grassOn(shade(') }; });
    const shot = async () => { await page.evaluate(() => RF.DriveAnim._.frame()); await sleep(300); const buf = await (await page.evaluateHandle(() => RF.DriveAnim._.V.canvas)).screenshot(); let h = 2166136261; for (const x of buf) h = Math.imul(h ^ x, 16777619) >>> 0; return h; };
    const gg0 = await shot(); await set({ groundGrass: true }); await sleep(1500); const gg1 = await shot(); await set({ groundGrass: false }); await sleep(1500); const gg2 = await shot();
    ok('7. ground grass: ground text untouched, on changes the picture, off restores it', gtext.clean && gtext.spliced && gg1 !== gg0 && gg2 === gg0, { gtext, gg0, gg1, gg2 });
    // 8. the soak test (RF.DriveBench.soak, shortened): samples in all three phases, the options off during 'trees-road off', and your state back after
    await set({ undergrowth: true, groundGrass: true });
    const sk = await page.evaluate(async () => { const o = await RF.DriveBench.soak({ secs: 3, step: 1, offSecs: 2 }), V = RF.DriveAnim._.V;
      return { err: o.error || null, kind: o.kind, phases: [...new Set(o.rows.map((r) => r.phase))].join(), n: o.rows.length, fps: o.rows.every((r) => r.frames > 0), summary: o.summary, back: { u: V.ui.dvOpts.undergrowth, g: V.ui.dvOpts.groundGrass }, name: RF.DriveBench.fileName(o).slice(0, 9) }; });
    await set({ undergrowth: false, groundGrass: false, playing: false });
    ok('8. soak test: three phases sampled, settings put back, saved as flux-soak', !sk.err && sk.kind === 'flux-soak' && sk.phases === 'as set,trees-road off,back on' && sk.n === 7 && sk.fps && sk.summary.drivenM > 5 && sk.back.u === true && sk.back.g === true && sk.name === 'flux-soak', sk);
    const click = () => page.evaluate(async () => { const b = RF.UI.driveBar.querySelector('[data-anim="undergrowth"]'); b.click(); await new Promise((r) => setTimeout(r, 600)); return { on: RF.DriveAnim._.V.ui.dvOpts.undergrowth, pressed: b.getAttribute('aria-pressed') }; });
    const k1 = await click(), k2 = await click();
    ok('5. the "natural undergrowth" button toggles undergrowth and shows its state', k1.on === true && k1.pressed === 'true' && !k2.on && k2.pressed === 'false', { k1, k2 });
  } catch (e) { ok('no exception', false, String(e && e.stack || e)); }
  finally {
    if (errors.length) ok('no page errors', false, errors.slice(0, 5));
    await browser.close();
    const pass = checks.every(Boolean); console.log((pass ? 'PASS' : 'FAIL') + ' TS-undergrowth ' + checks.filter(Boolean).length + '/' + checks.length); process.exit(pass ? 0 : 1);
  }
})();
