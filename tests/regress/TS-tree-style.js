// TS: option treeStyle (trees-road 11-28). 'classic' = the shipped trees, byte-identical; 'natural' = broadleaf + conifer trees from
// D.Models.SPECIES, drawn by a shader copy (naturalFragment) only their bucket compiles, with their own far cards.
// Checks:
//  1. classic is untouched: objectFragment, leafyFragment and the classic card atlas hash to the values of the base commit eed5ae7
//     (pinned 11-28 by hashing both checkouts in the same page code).
//  2. recipes: broadleaf 14 pieces, conifer 7; one piece per tree carries detail, every piece its treeId; the mix is ~35 % conifer, birches broadleaf.
//  3. CPU cone (D.hitObj kind 'cone'): side, caps and a miss against hand-worked answers (the card bake uses it).
//  4. natural card bake: every variant fills its frame and nothing touches the frame edge (a clipped crown would).
//  5. forest, leafy + detailed models: natural swaps the pieces (NT-tree bucket, compiled from naturalFragment, cone pieces packed as
//     kind 8, not the disc fallback), keeps the near/far tree counts, and changes the object pass; classic again gives the first picture back.
//  6. natural + treeNear 0: every tree a natural card, no near pieces.
//  8. treeWedges / treeSeeThrough / treeTranslucency each change natural trees; off restores the natural picture.
//  9. treeDist (3D trees within N m): 30 m -> fewer near trees, more cards; 140 = the default picture.
//  7. the "natural trees" button (Scene > Objects) toggles classic <-> natural and its pressed state follows.
// Run: python3 tests/serve.py <port>, then PLAYWRIGHT=... node tests/regress/TS-tree-style.js <port>
const pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const port = +(process.argv[2] || 8806);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [], ok = (name, pass, detail) => { checks.push(!!pass); console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail !== undefined ? ' ' + JSON.stringify(detail).slice(0, 600) : '')); };
const errors = [];
const BASE = { obj: 3979485818, leafy: 3847265253, card: 65891468.957, cardLen: 786432 };   // re-pinned 12-27 (halo moment 'on' keeps each bin's exact totals; moment off draws the same); before that (traffic pitch four to a slot, street sides two to a slot; pictures with the lamp pattern off identical); 12-24: the shared lighting code changed on purpose (lamp shadows, tunnel lamps, headlamp tint, traffic tint, halo polar removal); 12-26: + #ifdef ROADCHAR blocks (roadWear) and STREAKCUT (streakLimit), + HALO_QUICK (carBeamLimit), offProgram text identical before and after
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
      const o = await import('/js/drive-three-objects.js'), m = await import('/js/drive-three-models.js');
      const h = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619) >>> 0; return x; };
      const tex = m.bakeTree(), d = tex.image.data; let sum = 0; for (let i = 0; i < d.length; i++) sum += d[i] * ((i % 251) + 1); tex.dispose();
      return { obj: h(o.objectFragment), leafy: h(o.leafyFragment), card: +sum.toFixed(3), cardLen: d.length, natHasCone: o.naturalFragment().includes('kind==8'), objHasCone: o.objectFragment.includes('kind==8') };
    });
    ok('1. classic shader text and card atlas equal the base commit', pins.obj === BASE.obj && pins.leafy === BASE.leafy && pins.card === BASE.card && pins.cardLen === BASE.cardLen && pins.natHasCone && !pins.objHasCone, pins);

    const rec = await page.evaluate(() => {
      const M = RF.Drive.Models, sp = (n) => M.SPECIES.find((s) => s.name === n), counts = {};
      for (const s of M.SPECIES) for (let v = 0; v < s.variants; v++) { const t = M.naturalTree({ h: 9, id: 'x' }, { species: s, variant: v, cardRow: s.row + v }); counts[s.name + v] = { n: t.length, detail: t.filter((p) => p.detail).length, ids: t.every((p) => p.treeId === 'x' && p.detailPart === 'analytic-tree' && p.natural) }; }
      let con = 0, birchCon = 0; for (let i = 0; i < 2000; i++) { if (M.naturalKind({ id: 'r' + i }).species.name === 'conifer') con++; if (M.naturalKind({ id: 'r' + i, birch: true }).species.name === 'conifer') birchCon++; }
      return { counts, share: con / 2000, birchCon, rows: M.NATURAL_ROWS, broad: sp('broadleaf').variants, conifer: sp('conifer').variants };
    });
    const c = Object.entries(rec.counts);
    ok('2. broadleaf 14 pieces, conifer 7, one detail piece, ids tagged; ~35 % conifer, birches broadleaf',
      c.every(([k, v]) => v.n === (k.startsWith('conifer') ? 7 : 14) && v.detail === 1 && v.ids) && rec.share > 0.3 && rec.share < 0.4 && rec.birchCon === 0 && rec.rows === rec.broad + rec.conifer, rec);

    const cone = await page.evaluate(() => {
      const D = RF.Drive, c = { k: 'cone', x: 0, y: 0, z: 1, axis: [0, 0, 1], hl: 1, ra: 1, rb: 0.5 }, r = (a) => a.map((v) => +v.toFixed(3));
      const side = D.hitObj(c, -5, 0, 1, 1, 0, 0, 100, 0), sn = r(D.hit().n), top = D.hitObj(c, 0.2, 0, 5, 0, 0, -1, 100, 0), tn = r(D.hit().n), bot = D.hitObj(c, 0.8, 0, -3, 0, 0, 1, 100, 0), bn = r(D.hit().n), miss = D.hitObj(c, -5, 0, 3, 1, 0, 0, 100, 0);
      D.boundOf(c); return { side, sn, top, tn, bot, bn, miss, bs: c.bs };
    });
    // side: radius 0.75 at z = 1, so x = -0.75, t = 4.25; slope 0.5 over 2 m gives normal (-1, 0, 0.25) normalised
    ok('3. CPU cone: side, caps, miss and bound', Math.abs(cone.side - 4.25) < 1e-6 && cone.sn[0] === -0.97 && cone.sn[2] === 0.243 && cone.top === 3 && cone.tn[2] === 1 && cone.bot === 3 && cone.bn[2] === -1 && cone.miss === Infinity && Math.abs(cone.bs[3] - Math.SQRT2) < 1e-9, cone);

    const bake = await page.evaluate(() => {
      const M = RF.Drive.Models, w = 32, h = 64, d = M.bakeNaturalCards(w, h), per = [];
      let edge = 0; for (let r = 0; r < M.NATURAL_ROWS * 8; r++) { let hit = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const on = d[4 * ((r * h + y) * w + x) + 3] >= 0.5; if (on) { hit++; if (x === 0 || x === w - 1 || y === h - 1) edge++; } } per.push(hit / (w * h)); }
      return { min: Math.min(...per), max: Math.max(...per), edge };
    });
    ok('4. natural cards: every view filled, none clipped at the frame edge', bake.min > 0.05 && bake.edge === 0, bake);

    const set = (o) => page.evaluate((o) => { const V = RF.DriveAnim._.V; for (const [k, v] of Object.entries(o)) V.setOwn(k, v); }, o);
    await set({ gpuRenderer: true, playing: false });
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three', null, { timeout: 120000 });
    await set({ scene: 'forest', leafyFoliage: true, detailedModels: true, samples: '1', treeNear: 128, treeStyle: 'classic' }); await sleep(2500);
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' && RF.DriveAnim._.V.three, null, { timeout: 120000 }); await sleep(1000);
    const state = () => page.evaluate(async () => {
      const A = RF.DriveAnim._; A.frame(); const m = A.V.three.modelState(), b = A.V.three.objectBuffers();
      let sum = 0; for (let i = 0; i < b.rgba.length; i += 7) sum += b.rgba[i] * ((i % 13) + 1);
      return { near: m.nearTrees, far: m.farTrees, natural: m.naturalPieces, sum };
    });
    const nt = () => page.evaluate(async () => {
      // the NT-tree group: its fragment is naturalFragment and its cone instances carry kind 8 (aShape.w)
      const o = await import('/js/drive-three-objects.js'), T = await import('/vendor/three/three.module.min.js'), src = o.naturalFragment(); let found = null;
      const keep = T.Object3D.prototype.onBeforeRender;
      T.Object3D.prototype.onBeforeRender = function () { if (this.isInstancedMesh && this.material && this.material.fragmentShader === src && this.count) found = this; };
      try { RF.DriveAnim._.frame(); } finally { T.Object3D.prototype.onBeforeRender = keep; }
      if (!found) return { found: false };
      const w = found.geometry.getAttribute('aShape').array, kinds = {}; for (let i = 0; i < found.count; i++) { const k = Math.round(w[i * 4 + 3]); kinds[k] = (kinds[k] || 0) + 1; }
      return { found: true, count: found.count, kinds };
    });
    const s0 = await state(); await set({ treeStyle: 'natural' }); await sleep(1500); const s1 = await state(), g1 = await nt();
    await set({ treeStyle: 'classic' }); await sleep(1000); const s2 = await state();
    ok('5. natural swaps the pieces (kind 8 cones in the natural bucket), keeps the tree counts, changes the picture; classic again restores it',
      s0.natural === 0 && s1.natural > s1.near * 6 && s1.near === s0.near && s1.far === s0.far && s1.sum !== s0.sum && s2.sum === s0.sum && s2.natural === 0
      && g1.found && g1.kinds[8] > 0 && g1.kinds[0] > 0 && !g1.kinds[3], { s0, s1, s2, g1 });

    await set({ treeStyle: 'natural', treeNear: 0 }); await sleep(1200); const s3 = await state(), g3 = await nt();
    // naturalPieces counts what is drawn (cards off screen are culled), so compare kinds, not far
    ok('6. natural + treeNear 0: every tree a card', s3.near === 0 && s3.far >= s0.far + s0.near * 0.9 && g3.found && Object.keys(g3.kinds).join() === '5' && g3.count === s3.natural, { s3, g3 });
    await set({ treeStyle: 'classic', treeNear: 128 });
    // 8. each sub-toggle (natural trees only) moves the object pass, and turning it off gives the natural picture back
    await set({ treeStyle: 'natural' }); await sleep(1200); const base = await state(), moved = {};
    for (const k of ['treeWedges', 'treeSeeThrough', 'treeTranslucency']) { await set({ [k]: true }); await sleep(1500); const on = await state(); await set({ [k]: false }); await sleep(800); const off = await state(); moved[k] = { on: on.sum !== base.sum, back: off.sum === base.sum }; }
    ok('8. wedges, see-through and translucency each change natural trees and leave no trace when off', Object.values(moved).every((m) => m.on && m.back), moved);
    await set({ treeStyle: 'classic' }); await sleep(800);
    // 9. treeDist: 30 m keeps fewer trees 3D (more cards), same total; 140 (default) gives the first picture back
    await set({ treeStyle: 'classic', treeNear: 128 }); await sleep(800); const d0 = await state(); await set({ treeDist: 30 }); await sleep(1200); const d1 = await state(); await set({ treeDist: 140 }); await sleep(1000); const d2 = await state();
    ok('9. 3D trees within 30 m: fewer near trees, more cards; 140 restores', d1.near < d0.near && d1.far > d0.far && d2.sum === d0.sum && d2.near === d0.near, { d0, d1, d2 });
    const click = () => page.evaluate(async () => { const b = RF.UI.driveBar.querySelector('[data-anim="tree-style"]'); b.click(); await new Promise((r) => setTimeout(r, 600)); return { style: RF.DriveAnim._.V.ui.dvOpts.treeStyle, pressed: b.getAttribute('aria-pressed') }; });
    const k1 = await click(), k2 = await click();
    ok('7. the "natural trees" button toggles treeStyle and shows its state', k1.style === 'natural' && k1.pressed === 'true' && k2.style === 'classic' && k2.pressed === 'false', { k1, k2 });
  } catch (e) { ok('no exception', false, String(e && e.stack || e)); }
  finally {
    if (errors.length) ok('no page errors', false, errors.slice(0, 5));
    await browser.close();
    const pass = checks.every(Boolean); console.log((pass ? 'PASS' : 'FAIL') + ' TS-tree-style ' + checks.filter(Boolean).length + '/' + checks.length); process.exit(pass ? 0 : 1);
  }
})();
