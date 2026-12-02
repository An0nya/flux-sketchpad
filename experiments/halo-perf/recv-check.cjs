// Usage: python3 tests/serve.py 8817 & then: node experiments/halo-perf/recv-check.cjs 8817 12000,12572   (env GRAZE=1: faces nearly edge-on to the lamp; GLOBALS={"SL_SM_NOOBJCAST":true}: terrain-only casters, expect 0 extra; {"SL_SM_CLEAR":true}: control, expect missed = blocked)
// SM4 receive check: GPU objects' car-map test vs a CPU ray cast against the actual caster ribbon (terrain only).
// Strict: ribbon blocks the lamp -> GPU must say shadowed (MISSED otherwise). Informational: ribbon clear but GPU shadowed (EXTRA: an object caster or a false shadow).
const pw = (() => { try { return require('playwright'); } catch (e) { return require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright'); } })(); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [port, distsArg] = process.argv.slice(2); const DISTS = distsArg.split(',').map(Number);
(async () => {
  const b = await pw.chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const errors = []; const page = await (await b.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  await page.addInitScript((g) => { localStorage.clear(); Object.assign(globalThis, g); }, JSON.parse(process.env.GLOBALS || '{}'));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('http://127.0.0.1:' + port + '/index.html'); await page.waitForFunction(() => window.RF?.UI?.loadScene, null, { timeout: 60000 });
  await page.addScriptTag({ url: '/tests/regress/UX2-drive-ux.js' }); await page.evaluate(() => UX2Page.ready()); await sleep(1500);
  const tot = { lamps: 0, pts: 0, blocked: 0, missed: 0, clear: 0, extra: 0, amb: 0, outside: 0 }, ex = [];
  for (const DIST of DISTS) {
    await page.evaluate(async (DIST) => { const V = RF.DriveAnim._.V, B = RF.DriveBench; V.setOwn('gpuRenderer', true);
      const d = await (await fetch('samples/bench/mountain.json')).json(); d.pose = Object.assign({}, d.pose, { dist: DIST, total: DIST }); if (d.where) d.where.dist = DIST;
      const opts = Object.assign({}, B.PROFILE, B.MESH_AB_FIX, B.PASS_AB.fix, B.MESH_ARMS.everything, { speed: 50, playing: false, meshTreeRate: 1, treeDist: 60, visibility: null });
      d.options = Object.assign({}, d.options, opts); RF.DriveAnim.loadState(V.ui, d, (u, k, v) => V.setOwn(k, v)); for (const [k, v] of Object.entries(opts)) V.setOwn(k, v); }, DIST);
    await page.waitForFunction(() => RF.DriveAnim.stats().renderer === 'three' || RF.DriveAnim.stats().gpuFailure, null, { timeout: 120000 }); await sleep(2500);
    const r = await page.evaluate((GRAZE) => {
      const A = RF.DriveAnim._, V = A.V; A.frame(); A.frame();
      const sm = V.three.smState(), Arc = V.framePlaced && V.framePlaced.A, dist = A.S(V.ui).dist, of = sm.smOf.flat();
      const first = V.three.smProbe([{ p: [0, 0, 0], n: [0, 0, 1] }]); if (!first) return { none: true };
      const e = first.cfw, cfw = (v) => [e[0] * v[0] + e[3] * v[1] + e[6] * v[2], e[1] * v[0] + e[4] * v[1] + e[7] * v[2], e[2] * v[0] + e[5] * v[1] + e[8] * v[2]], wfc = (v) => [e[0] * v[0] + e[1] * v[1] + e[2] * v[2], e[3] * v[0] + e[4] * v[1] + e[5] * v[2], e[6] * v[0] + e[7] * v[1] + e[8] * v[2]];
      const sub = (a, c) => [a[0] - c[0], a[1] - c[1], a[2] - c[2]], dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2], cross = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]], len = (a) => Math.hypot(...a), nrm = (a) => { const l = len(a) || 1; return a.map((x) => x / l); };
      const pos = first.ribbon.pos, idx = first.ribbon.index, P = (i) => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]];
      const tris = []; for (let k = 0; k < idx.length; k += 3) tris.push([P(idx[k]), P(idx[k + 1]), P(idx[k + 2])]);
      // segment lamp -> point against every ribbon triangle (Moller-Trumbore); hits within 0.4 m of either end ignored (the point may sit on the ribbon)
      const blocked = (o, q) => { const dv = sub(q, o), D = len(dv), dir = dv.map((x) => x / D);
        for (const [a, b2, c] of tris) { const e1 = sub(b2, a), e2 = sub(c, a), h = cross(dir, e2), det = dot(e1, h); if (Math.abs(det) < 1e-9) continue; const f = 1 / det, s = sub(o, a), uu = f * dot(s, h); if (uu < 0 || uu > 1) continue; const qq = cross(s, e1), vv = f * dot(dir, qq); if (vv < 0 || uu + vv > 1) continue; const t = f * dot(e2, qq); if (t > 0.4 && t < D - 0.4) return true; }
        return false; };
      const lamps = []; for (let i = 0; i < of.length; i++) if (of[i] > 0) { const m = sm.maps[of[i] - 1]; lamps.push({ i, m: of[i] - 1, map: m, w: wfc(m.e) }); }
      const pts = [], meta = [];
      for (const L of lamps) for (let s = 0; s <= 220; s += 6) for (const off of [-16, -10, -7, -5.5, 9, 11, 14, 20]) for (const h of [0.3, 2.5, 6]) {
        const q = Arc.at(s, off), z = Arc.height(s, off) + h, p = [q.p[0], q.p[1], z], dl = nrm(sub(L.w, p)), side = nrm(cross(dl, [0, 0, 1])), n = GRAZE ? nrm([side[0] + 0.1 * dl[0], side[1] + 0.1 * dl[1], side[2] + 0.1 * dl[2]]) : dl;   // GRAZE: a face nearly edge-on to the lamp (cos ~0.1)
        // inside this lamp's map? (same projection as the shader; GPU returns 0 outside)
        const v = sub(cfw(p), L.map.e), x = dot(v, L.map.f); const uv = x > 0.05 ? [-dot(v, L.map.l) / (x * L.map.p[0]), dot(v, L.map.u) / (x * L.map.p[1])] : null;
        const inside = uv && Math.abs(uv[0]) < 0.95 && Math.abs(uv[1]) < 0.95 && len(v) < 99;
        const bl = blocked(L.w, p), up = blocked(L.w, [p[0], p[1], p[2] + 0.4]), dn = blocked(L.w, [p[0], p[1], p[2] - 0.4]);
        meta.push({ lamp: L.i, s, off, h, inside, truth: bl === up && bl === dn ? (bl ? 'blocked' : 'clear') : 'amb' }); pts.push({ p, n });
      }
      const g = V.three.smProbe(pts);
      return { dist: Math.round(dist), lamps: lamps.length, rows: meta.map((m, k) => ({ ...m, gpu: +g.v[m.lamp][k].toFixed(3) })) };
    }, !!process.env.GRAZE);
    if (r.none) { console.log(DIST, 'no car maps'); continue; }
    const c = { pts: 0, blocked: 0, missed: 0, clear: 0, extra: 0, amb: 0, outside: 0 };
    for (const q of r.rows) { if (!q.inside) { c.outside++; continue; } c.pts++; if (q.truth === 'amb') { c.amb++; continue; } if (q.truth === 'blocked') { c.blocked++; if (q.gpu < 0.5) { c.missed++; ex.push({ dist: r.dist, kind: 'MISSED', ...q }); } } else { c.clear++; if (q.gpu >= 0.5) { c.extra++; ex.push({ dist: r.dist, kind: 'extra', ...q }); } } }
    console.log(r.dist, 'lamps', r.lamps, JSON.stringify(c)); tot.lamps += r.lamps; for (const k in c) tot[k] += c[k];
  }
  console.log('TOTAL', JSON.stringify(tot));
  for (const q of ex.filter((q) => q.kind === 'MISSED').slice(0, 8)) console.log(JSON.stringify(q));
  for (const q of ex.filter((q) => q.kind === 'extra').slice(0, 8)) console.log(JSON.stringify(q));
  console.log('errors', errors.slice(0, 4)); await b.close();
})();
