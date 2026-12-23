/* graded-beam.js — a beam somebody already traced, carried in an open-scene link (#scene=…&beam=…).
 * The headlamp contact sheet grades lamps at 20 M rays; this browser's quick trace is far coarser, so the same lamp could read differently here.
 * The link therefore brings the graded far-field map and its rows, and Spec mode shows those until the lamp or the spec is changed
 * (or the user asks for a re-trace).  The ordinary trace still runs: it draws the 3D rays and the target picture.
 *   payload: one line of JSON, a newline, then the map bytes (fine grid, then wide), the whole of it deflate-raw + base64url in the link
 *   JSON: { v: 1, rays, shift: [h, v], kernel, conv, fine: grid, wide: grid | null, items: [{ id, rows: [{ verdict, value, bound, isMin }] }], grade? }
 *   grid: { h0, v0, step, nh, nv }, one byte per cell stored as its difference from the mean of its left and lower neighbours; q = 1 + 50·log10(cd), 0 = under 1 cd: readings already averaged over ±kernel°, in ~5 % steps.
 *   grade: { score, pass, fail, unsure, held } — the grader's own summary (held-out scenes are graded at slightly shifted test points). */
(function (root) {
  'use strict';
  const RF = root.RF, MAXBINS = 1e6;
  // the byte predictor (encode here, in the contact sheet and in the tests; decode below): mean of the left and lower neighbour, 0 outside
  const pred = (q, i, n) => ((i % n ? q[i - 1] : 0) + (i >= n ? q[i - n] : 0)) >> 1;
  function pack(q, nh) { const o = new Uint8Array(q.length); for (let i = 0; i < q.length; i++) o[i] = (q[i] - pred(q, i, nh)) & 255; return o; }
  function unpack(d, nh) { const q = new Uint8Array(d.length); for (let i = 0; i < d.length; i++) q[i] = (d[i] + pred(q, i, nh)) & 255; return q; }
  const num = (x) => typeof x === 'number' && isFinite(x);
  function grid(g, bytes, kernel, conv, rays) {
    if (!g || ![g.h0, g.v0, g.step].every(num) || !(g.step > 0) || !Number.isInteger(g.nh) || !Number.isInteger(g.nv) || !(g.nh > 1 && g.nv > 1 && g.nh * g.nv <= MAXBINS)) throw new Error('bad beam grid');
    if (bytes.length !== g.nh * g.nv) throw new Error('beam grid cut short');
    const q = unpack(bytes, g.nh);
    return RF.FarField.fromCd({ h0: g.h0, v0: g.v0, step: g.step, nh: g.nh, nv: g.nv, conv, kernel, rays, cd: Float64Array.from(q, (x) => (x ? Math.pow(10, (x - 1) / 50) : 0)) });
  }
  function parse(buf) {
    const nl = buf.indexOf(10); if (nl < 0) throw new Error('not a graded beam');
    const p = JSON.parse(new TextDecoder().decode(buf.subarray(0, nl))), body = buf.subarray(nl + 1);
    if (!p || p.v !== 1 || !num(p.rays) || !(p.rays > 0) || !num(p.kernel) || !(p.kernel > 0) || !Array.isArray(p.shift) || !p.shift.slice(0, 2).every(num) || p.shift.length < 2 || !Array.isArray(p.items) || RF.FarField.CONVS.indexOf(p.conv) < 0) throw new Error('not a graded beam');
    const s = p.grade, grade = s && [s.score, s.pass, s.fail, s.unsure].every(num) ? { score: s.score, pass: s.pass, fail: s.fail, unsure: s.unsure, held: !!s.held } : null;
    const nF = p.fine ? p.fine.nh * p.fine.nv : 0;
    return { rays: p.rays, shift: [p.shift[0], p.shift[1]], G: grid(p.fine, body.subarray(0, nF), p.kernel, p.conv, p.rays), W: p.wide ? grid(p.wide, body.subarray(nF), p.kernel, p.conv, p.rays) : null, items: p.items, grade };
  }
  // the report: positions and names from this app's judge on the map, values and verdicts from the 20 M trace's own rows (the map is too coarse to re-judge a close call)
  function evaluate(b, md) {
    const note = 'the graded aim', ev = RF.Spec.evaluate(b.G, md, { frozen: { base: b.shift, reaim: [0, 0], note } }), left = new Map();
    for (const it of b.items) if (it && Array.isArray(it.rows)) left.set(it.id, it.rows.slice());
    ev.rows = ev.rows.map((r) => {
      const L = left.get(r.id), i = L ? L.findIndex((x) => !!x.isMin === !!r.isMin) : -1; if (i < 0) return r;
      const x = L.splice(i, 1)[0]; if (!num(x.value) || !num(x.bound) || ['pass', 'fail', 'unsure'].indexOf(x.verdict) < 0) return r;
      const m = !(x.bound > 0) ? 0 : x.value > 0 ? Math.log10(x.isMin ? x.value / x.bound : x.bound / x.value) : x.isMin ? -3 : 3;
      return Object.assign({}, r, { value: x.value, bound: x.bound, verdict: x.verdict, margin: m, sd: 0 });
    });
    ev.n = { pass: 0, fail: 0, unsure: 0 }; let w = 0, s = 0;
    for (const r of ev.rows) { ev.n[r.verdict]++; const k = r.w > 0 ? r.w : 1; w += k; s += k * Math.max(0, Math.min(1, 1 + r.margin / Math.LOG10E / Math.LN2)); }
    ev.score = w ? s / w : ev.score; ev.verdict = !ev.rows.length ? 'empty' : ev.n.fail ? 'fail' : ev.n.unsure ? 'unsure' : 'pass';
    ev.aim = Object.assign({}, ev.aim, { note }); ev.moreRays = 1; ev.rays = b.rays;
    return ev;
  }
  // what the beam belongs to: every part, the bulb and the measuring rules, but not the ray count
  const signature = (sc) => { const sim = Object.assign({}, sc.sim); delete sim.rays; return JSON.stringify([RF.State.allSurfaces(sc), sc.source, sim, sc.target, RF.SpecUI ? RF.SpecUI.evalKey(sc.modeD, sc.target) : sc.modeD.items]); };
  function attach(ui, b) { ui.graded = Object.assign({}, b, { sig: signature(ui.store.scene), at: -1, run: null, store: ui.store }); ui.spec = null; }
  // the graded beam while the scene is still the graded lamp; dropped for good (with a notice) at the first change that matters
  function current(ui) {
    const b = ui.graded; if (!b) return null;
    if (b.store === ui.store) {
      if (b.at === ui.store.version && b.run === ui.run) return b;                 // every edit starts a new run, so the full comparison is needed once per run
      if (signature(ui.store.scene) === b.sig) { b.at = ui.store.version; b.run = ui.run; return b; }
      ui.store.notice('You changed the lamp or the spec, so the graded beam was put away: the numbers now come from this browser’s own trace.');
      if (RF.Panels && RF.Panels.renderNotices && root.document) RF.Panels.renderNotices(ui);   // this runs inside the trace loop, after the panels were drawn
    }
    ui.graded = null; return null;
  }
  RF.GradedBeam = { pack, parse, evaluate, attach, current, signature };
})(typeof globalThis !== 'undefined' ? globalThis : this);
