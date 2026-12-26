/* MINIMAP (12-24, Anya): the road around the car as a small line drawing over the picture (option minimap: off, or how many metres ahead it shows). Our heading is up.
   It reads the same curvature the car steers by (RF.DriveAnim curvatureAt), so it works on every road: the endless roads, the mountain pass and the flat scenes.
   The pass repeats every 1600 m but does not close: a lap ends about 550 m away from its start and turned by 33 degrees. So the map is a stretch of road, never a loop.
   Nothing on it is told apart by colour alone: tunnel = dashed, bridge = side lines, crossing = bars, junction = a side road, bump = a dot, roadworks = a triangle;
   same way = filled dot, oncoming = ring. */
(function (root) {
  'use strict';
  const RF = root.RF, STEP = 5, LAP = 1600;
  // the road from `back` m behind to `ahead` m in front, in metres: x = right, y = forward, a = heading (left +). Middle of the first point = the car.
  function path(curv, dist, back, ahead) {
    const out = [], go = (n, dir) => { let x = 0, y = 0, a = 0; for (let i = 1; i <= n; i++) { const c = curv(dist + dir * (i - .5) * STEP), m = a + dir * c * STEP / 2; x -= dir * Math.sin(m) * STEP; y += dir * Math.cos(m) * STEP; a += dir * c * STEP; out.push({ s: dir * i * STEP, x, y, a }); } };
    go(Math.round(back / STEP), -1); out.reverse(); out.push({ s: 0, x: 0, y: 0, a: 0 }); go(Math.round(ahead / STEP), 1); return out;
  }
  // a point `s` m along the path and `off` m to its left
  function at(P, s, off = 0) { const u = Math.max(0, Math.min(P.length - 1.0001, (s - P[0].s) / STEP)), i = Math.floor(u), f = u - i, p = P[i], q = P[i + 1], a = p.a + (q.a - p.a) * f; return { x: p.x + (q.x - p.x) * f - Math.cos(a) * off, y: p.y + (q.y - p.y) * f - Math.sin(a) * off, a }; }
  // what stands on that stretch: { type, a, b } in metres from the car. plan = the endless road's, lap = the pass.
  function marks(plan, lap, dist, back, ahead) {
    const out = [], add = (type, a, b = a, more) => { if (b >= dist - back && a <= dist + ahead) out.push({ type, a: a - dist, b: b - dist, ...more }); };
    if (plan) { const T = RF.RoadPlan.TILE; for (let k = Math.max(0, Math.floor((dist - back) / T)); k <= Math.floor((dist + ahead) / T); k++) { const t = plan.tile(k), e = t.event; if (e) add(e.type === 'tunnel' ? 'tunnel' : 'bridge', t.s0 + e.a, t.s0 + e.b); if (t.junction) { const j = RF.Junction && RF.Junction.at(plan, k); add('junction', t.s0 + 100, t.s0 + 100, { sides: j ? j.sides : [-1, 1] }); } if (t.bump) add('bump', t.bump.s); if (t.turn) add('turn', t.turn.a, t.turn.b, { kind: t.turn.kind }); if (['crossing', 'works', 'layby', 'fuel'].includes(t.piece)) add(t.piece, t.s0 + 100, t.s0 + 100, t.at ? { side: t.at } : {}); } }
    else if (lap) for (let s = Math.ceil((dist - back) / LAP) * LAP; s <= dist + ahead; s += LAP) if (s >= 0) add('lap', s);
    return out;
  }
  // the view that holds the whole stretch: centre (metres) and pixels per metre. `was` = the last view: it eases over, so a bend coming up does not make the map jump.
  function fit(P, W, H, was, ease = 1) {
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const p of P) { a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.y); d = Math.max(d, p.y); }
    const pad = H * .09, to = { x: (a + b) / 2, y: (c + d) / 2, k: Math.min((W - 2 * pad) / Math.max(1, b - a), (H - 2 * pad) / Math.max(1, d - c)) }; if (!was) return to;
    const k = was.k * Math.pow(to.k / was.k, ease); return { x: was.x + (to.x - was.x) * ease, y: was.y + (to.y - was.y) * ease, k };
  }
  function draw(g, W, H, P, M, cars, ahead, view) {
    const k = view.k, X = (p) => W / 2 + (p.x - view.x) * k, Y = (p) => H / 2 - (p.y - view.y) * k, unit = H / 130;
    const line = (a, b, off = 0) => { g.beginPath(); for (let s = a; s <= b + .01; s += STEP) { const p = at(P, s, off); s === a ? g.moveTo(X(p), Y(p)) : g.lineTo(X(p), Y(p)); } g.stroke(); };
    const bar = (s, half, L = 1, R = 1) => { const l = at(P, s, L * half / k), r = at(P, s, -R * half / k); g.beginPath(); g.moveTo(X(l), Y(l)); g.lineTo(X(r), Y(r)); g.stroke(); };
    g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(5,10,18,.66)'; g.fillRect(0, 0, W, H); g.lineCap = 'butt'; g.lineJoin = 'round';
    g.strokeStyle = '#7f93ad'; g.lineWidth = 2.4 * unit; line(P[0].s, 0); g.strokeStyle = '#e8eef8'; g.lineWidth = 3.2 * unit; line(0, ahead);
    for (const m of M) {
      const a = Math.max(m.a, P[0].s), b = Math.min(m.b, ahead);
      if (m.type === 'tunnel') { g.strokeStyle = '#101a2a'; g.lineWidth = 3.4 * unit; g.setLineDash([2.5 * unit, 2.5 * unit]); line(a, b); g.setLineDash([]); }
      else if (m.type === 'bridge') { g.strokeStyle = '#9fc4ff'; g.lineWidth = 1.2 * unit; line(a, b, 4 * unit / k); line(a, b, -4 * unit / k); }
      else if (m.type === 'junction') { g.strokeStyle = '#e8eef8'; g.lineWidth = 2 * unit; bar(a, 7 * unit, m.sides.includes(1) ? 1 : 0, m.sides.includes(-1) ? 1 : 0); }
      else if (m.type === 'crossing') { g.strokeStyle = '#ffd24a'; g.lineWidth = 1.2 * unit; for (const d of [-2, 0, 2]) bar(Math.max(P[0].s, Math.min(ahead, a + d * unit / k)), 4 * unit); }
      else if (m.type === 'turn') { g.strokeStyle = '#7f93ad'; g.lineWidth = 2 * unit; for (const [s, way, on] of [[m.a, 1, m.kind !== 'end'], [m.b, -1, m.kind !== 'ahead']]) { if (!on || s < P[0].s || s > ahead) continue; const p = at(P, s), x = X(p), y = Y(p), n = 12 * unit; g.beginPath(); g.moveTo(x, y); g.lineTo(x - way * n * Math.sin(p.a), y - way * n * Math.cos(p.a)); g.stroke(); } }
      else if (m.type === 'lap') { g.strokeStyle = '#ffd24a'; g.lineWidth = 2 * unit; bar(a, 5 * unit); }
      else { const p = at(P, a, (m.side || 1) * 6 * unit / k), x = X(p), y = Y(p); g.fillStyle = '#ffd24a'; g.beginPath(); if (m.type === 'works') { g.moveTo(x, y - 3 * unit); g.lineTo(x + 3 * unit, y + 2.4 * unit); g.lineTo(x - 3 * unit, y + 2.4 * unit); g.closePath(); } else if (m.type === 'fuel' || m.type === 'layby') { g.font = 'bold ' + Math.round(9 * unit) + 'px sans-serif'; g.textAlign = 'center'; g.fillText(m.type === 'fuel' ? 'F' : 'P', x, y + 3 * unit); g.textAlign = 'start'; } else g.arc(x, y, 1.6 * unit, 0, 7); g.fill(); }
    }
    for (const c of cars) if (c.rel > P[0].s && c.rel < ahead) { const on = c.kind === 'oncoming', p = at(P, c.rel, (on ? 1 : -1) * 2.2 * unit / k); g.beginPath(); g.arc(X(p), Y(p), 2.1 * unit, 0, 7); if (on) { g.fillStyle = '#101a2a'; g.fill(); g.strokeStyle = '#ffd24a'; g.lineWidth = 1.3 * unit; g.stroke(); } else { g.fillStyle = '#6fa8ff'; g.fill(); } }
    const x = X({ x: 0 }), y = Y({ y: 0 }); g.fillStyle = '#fff'; g.strokeStyle = '#101a2a'; g.lineWidth = unit; g.beginPath(); g.moveTo(x, y - 6 * unit); g.lineTo(x + 4 * unit, y + 4 * unit); g.lineTo(x, y + 2 * unit); g.lineTo(x - 4 * unit, y + 4 * unit); g.closePath(); g.fill(); g.stroke();
    const bl = [500, 200, 100, 50].find((m) => m * k < H * .3) || 50; g.strokeStyle = g.fillStyle = '#c9d6ea'; g.lineWidth = unit; g.beginPath(); g.moveTo(4 * unit, H - 4 * unit - bl * k); g.lineTo(4 * unit, H - 4 * unit); g.stroke(); g.font = Math.round(9 * unit) + 'px sans-serif'; g.fillText(bl + ' m', 7 * unit, H - 4 * unit);
  }
  let el = null, last = 0, view = null, key = '', was = 0;
  // once per drawn frame; redraws at most ten times a second
  function frame(V, st, o, now) {
    const ahead = +o.minimap || 0, show = ahead > 0 && (st.view === 'anim' || st.popout) && V.src && V.cv;
    if (!show) { if (el) el.hidden = true; return; }
    if (!el) { el = document.createElement('canvas'); el.className = 'drive-minimap'; el.setAttribute('data-anim', 'minimap-view'); el.setAttribute('role', 'img'); el.setAttribute('aria-label', 'Map of the road ahead'); }
    const host = V.popStage || V.cv.parentElement; if (el.parentElement !== host) host.append(el); if (el.hidden) { el.hidden = false; last = 0; }
    if (now - last < 100 && now >= last && st.playing) return; last = now;
    const dpr = Math.min(3, root.devicePixelRatio || 1), W = Math.round(el.clientWidth * dpr), H = Math.round(el.clientHeight * dpr); if (!W || !H) return; if (el.width !== W || el.height !== H) { el.width = W; el.height = H; }
    const A = RF.DriveAnim, dist = st.dist || 0, back = ahead / 5, pass = !!(V.src.tiles && V.src.tiles.mountain), plan = pass ? RF.Touge.plan : null, T = V.src.traffic;
    const P = path((s) => A.curvatureAt(V.src, s), dist, back, ahead), sig = [W, H, ahead, o.scene, pass, !!plan].join(); if (sig !== key || Math.abs(dist - was) > 60) view = null; key = sig; was = dist; view = fit(P, W, H, view, .3);
    draw(el.getContext('2d'), W, H, P, marks(plan, pass && !plan, dist, back, ahead), T ? A._.trafficCars(V.src, dist, st.t) : [], ahead, view);
  }
  RF.Minimap = { path, at, marks, fit, draw, frame, STEP };
  if (typeof module === 'object' && module && module.exports) module.exports = RF.Minimap;
})(typeof globalThis !== 'undefined' ? globalThis : this);
