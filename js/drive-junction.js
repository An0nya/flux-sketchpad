/* JN (12-24, Anya: "more robust working intersections"): side roads on the endless road. The planner (drive-road-plan.js) marks a tile `junction`; this file decides what stands
   there and runs the cars that use it. Pure data, no drawing: the ground, paint, signals and lamps are drawn by drive-road-ground.js, drive-touge-three.js, drive-road-world.js.
   Local frame of a junction: d = metres along our road past its middle, off = metres to the left of our lane's centre (the road's own offsets).
   A car on the main road is an ordinary traffic car until the moment it turns off; then it is a MOVER: a point on a fixed path (straight, quarter circle, straight).
   A mover that turns onto the main road becomes an ordinary traffic car again at the end of its quarter circle.
   Nobody enters the middle without reserving it: go() asks whether the path is free of other movers and of main-road cars that would arrive too soon. TUNING numbers throughout. */
(function (root) {
  'use strict';
  const RF = root.RF || (root.RF = {}), TILE = 200, ARM = 68, LEN = 4.4, R_RIGHT = 6, R_LEFT = 7.5, V_TURN = 5, V_ARM = 10;
  const h = (...v) => { let q = 0x811c9dc5; for (const x of v) { q = Math.imul(q ^ (x | 0), 0x01000193); q ^= q >>> 15; q = Math.imul(q, 0x85ebca6b); q ^= q >>> 13; } return (q >>> 0) / 4294967296; };
  const memo = new WeakMap();
  // what stands at tile k: null, or { k, s (station of the middle), sides: [-1 right, 1 left], signal, phase }
  function at(plan, k) {
    if (k < 0) return null; const t = plan.tile(k); if (!t.junction) return null; let j = memo.get(t); if (j) return j;
    const town = t.settlement === 'city' ? 2 : t.settlement === 'suburb' ? 1 : 0, tee = h(plan.seed, k, 41) < [.7, .5, .3][town];
    j = { k, s: t.s0 + TILE / 2, sides: tee ? [t.side] : [-1, 1], signal: town === 2 ? h(plan.seed, k, 42) < .8 : town === 1 && t.road !== 'street' && h(plan.seed, k, 42) < .6, phase: h(plan.seed, k, 43) * CYCLE, seed: Math.floor(h(plan.seed, k, 44) * 1e9), busy: t.traffic }; memo.set(t, j); return j;
  }
  // is station S beside an arm on side sd (within pad metres of its kerb)?
  const beside = (plan, lane, S, sd, pad) => { const j = at(plan, Math.floor(S / TILE)); return !!j && j.sides.includes(sd) && Math.abs(S - j.s) < lane + pad; };
  const CYCLE = 60;
  function signal(j, t) { const u = (((t + j.phase) % CYCLE) + CYCLE) % CYCLE; return { main: u < 32 ? 'green' : u < 35 ? 'amber' : 'red', side: u < 37 ? 'red' : u < 54 ? 'green' : u < 57 ? 'amber' : 'red' }; }
  const lineOf = (lane) => lane + 4.8;   // the main road's stop line, metres before the middle
  // ---- paths. from / to: 'R' and 'L' = the right and left arm, 'ours' = our direction, 'theirs' = against us. e = plan.section at the middle.
  const HEAD = { in: { R: [0, 1], L: [0, -1], ours: [1, 0], theirs: [-1, 0] }, out: { R: [0, -1], L: [0, 1], ours: [1, 0], theirs: [-1, 0] } };
  const lanesOf = (e, lane) => ({ ours: Math.max(1, Math.round((e.oursL - e.right) / lane)), theirs: Math.max(1, Math.round((e.left - e.theirsR) / lane)) });
  function turnOf(from, to) { const a = HEAD.in[from], b = HEAD.out[to], c = a[0] * b[1] - a[1] * b[0]; return c > .5 ? 'left' : c < -.5 ? 'right' : 'straight'; }
  // which lane of the main road a turn uses: right turns keep to the outside, left turns to the middle. Lane numbers as in drive-anim.js roadLane.
  function laneFor(dir, turn, n) { return dir === 'ours' ? (turn === 'right' ? 0 : n.ours - 1) : (turn === 'right' ? n.theirs - 1 : 0); }
  const laneOffset = (dir, ln, e, lane) => (dir === 'ours' ? ln * lane : e.theirsR + lane * (ln + .5));
  function path(from, to, e, lane) {
    const a = HEAD.in[from], b = HEAD.out[to], turn = turnOf(from, to), n = lanesOf(e, lane), half = lane / 2, eR = e.right - e.shoulder, eL = e.left + e.shoulder;
    const lineAt = (name, way) => (name === 'R' ? (way === 'in' ? half : -half) : name === 'L' ? (way === 'in' ? -half : half) : laneOffset(name, laneFor(name, turn, n), e, lane));   // the coordinate that stays fixed on that leg
    const A = lineAt(from, 'in'), B = lineAt(to, 'out'), arm = from === 'R' || from === 'L', R = turn === 'right' ? R_RIGHT : R_LEFT;
    const start0 = from === 'R' ? [A, eR - ARM] : from === 'L' ? [A, eL + ARM] : null, stop = arm ? ARM - 2 - LEN / 2 - .3 : 0;   // stop: where a waiting car's middle stands
    if (turn === 'straight') { const L0 = ARM + (eL - eR) + ARM; return { from, to, turn, p: start0, a, b, L0, R: 0, sg: 0, end: L0, stop, clear: ARM + (eL - eR) + LEN / 2 + 1, ln: 0 }; }
    const C = a[0] ? [B, A] : [A, B], p1 = [C[0] - a[0] * R, C[1] - a[1] * R], p = start0 || p1, L0 = Math.abs((p1[0] - p[0]) * a[0] + (p1[1] - p[1]) * a[1]), arc = R * Math.PI / 2, out = to === 'R' ? p1[1] - (eR - ARM) : to === 'L' ? eL + ARM - p1[1] : 0;
    return { from, to, turn, p, a, b, L0, R, sg: turn === 'left' ? 1 : -1, end: L0 + arc + (to === 'R' || to === 'L' ? Math.max(0, Math.abs(out) - R) : 0), stop, clear: L0 + arc + (to === 'R' || to === 'L' ? LEN / 2 + 1 : 0), ln: laneFor(to === 'R' || to === 'L' ? from : to, turn, n) };
  }
  function pose(q, s) {   // { d, off, yaw }: yaw 0 = our direction of travel, + = to the left
    const y0 = Math.atan2(q.a[1], q.a[0]); if (s <= q.L0 || !q.R) return { d: q.p[0] + q.a[0] * s, off: q.p[1] + q.a[1] * s, yaw: y0 };
    const arc = q.R * Math.PI / 2, g = Math.min(Math.PI / 2, (s - q.L0) / q.R), more = Math.max(0, s - q.L0 - arc), x = q.R * Math.sin(g), y = q.R * (1 - Math.cos(g)), px = q.p[0] + q.a[0] * q.L0, py = q.p[1] + q.a[1] * q.L0;
    return { d: px + q.a[0] * x + q.b[0] * (y + more), off: py + q.a[1] * x + q.b[1] * (y + more), yaw: y0 + q.sg * g };
  }
  const place = (m) => { const q = pose(m.path, m.s); return { x: m.at + q.d, off: q.off, yaw: q.yaw }; };
  const enter = (q) => Math.min(q.L0, q.stop || 0);   // where a path starts to be in anyone's way
  function crosses(a, sa, b, sb) { for (let i = Math.max(sa, enter(a)); i <= a.clear; i += 1.2) { const p = pose(a, i); for (let j = Math.max(sb, enter(b)); j <= b.clear + 1; j += 1.2) { const q = pose(b, j); if ((p.d - q.d) ** 2 + (p.off - q.off) ** 2 < 11.5) return true; } } return false; }
  const reachTime = (s, v, a, top) => { const t1 = Math.max(0, (top - v) / a), s1 = v * t1 + a * t1 * t1 / 2; return s <= s1 ? (Math.sqrt(v * v + 2 * a * s) - v) / a : t1 + (s - s1) / top; };
  // May this path be driven now? m: { path, s, v, id }, main: the main road's cars [{ id, dir (1 ours, -1 theirs), x, v, off, held }], movers: every mover at this junction.
  function go(j, m, main, movers, light) {
    const q = m.path, own = q.from === 'ours' ? 1 : q.from === 'theirs' ? -1 : 0;
    for (const o of movers) {
      if (o.id === m.id || o.path.from === q.from && !own) continue;
      if (o.go && o.s < o.path.clear + 1 && crosses(q, m.s, o.path, o.s)) return false;
      if (!o.go && !own && q.turn === 'left' && o.path.turn !== 'left' && o.path.stop - o.s < 22 && (!j.signal || light.side === 'green') && (o.v > 1 || o.path.stop - o.s < 3) && crosses(q, m.s, o.path, o.path.stop)) return false;   // turning left gives way to a car coming straight across
    }
    for (const c of main) {
      if (c.id === m.id || c.dir === own) continue;
      if (c.v < 2 && Math.abs(c.x - j.s) < 16) { for (let s = m.s; s <= q.clear + 2; s += .8) { const p = pose(q, s); if ((p.d - (c.x - j.s)) ** 2 + (p.off - c.off) ** 2 < 8) return false; } }   // whatever it waits for, its body is in the way
      if (c.held) continue;
      if (c.path && c.enter) { if (crosses(q, m.s, c.path, 0)) return false; continue; }   // it has reserved its turn
      if (c.path && c.v < 1.5 && Math.abs(c.start - c.x) < 2) continue;   // standing in the middle, waiting to turn: only its body is in the way
      let first = null, last = null;
      for (let s = m.s; s <= q.clear; s += .8) { const p = pose(q, s); if (Math.abs(p.off - c.off) < 2.9) { if (first === null) first = s; last = s; } } if (first === null) continue;
      const p0 = pose(q, first), p1 = pose(q, last), gap = Math.min(c.dir * (j.s + p0.d - c.x), c.dir * (j.s + p1.d - c.x)), past = Math.max(c.dir * (j.s + p0.d - c.x), c.dir * (j.s + p1.d - c.x)); if (past < -LEN - 1) continue; if (gap < LEN + 1) return false;
      const merge = q.to === (c.dir > 0 ? 'ours' : 'theirs'), need = reachTime(last - m.s + LEN / 2, m.v, 1.5, q.turn === 'straight' ? V_ARM : V_TURN) + (merge ? 1.5 + c.v * .22 : 1.2), t = (gap - LEN) / Math.max(2.5, c.v + .6); if (t < need) return false;
    }
    return true;
  }
  // The nearest mover standing in or crossing a main-road lane ahead of x: { x, v } or null. dir 1 = ours.
  function blocker(list, x, dir, off) {   // looks 7.5 m further along each mover's path too, so a driver brakes for a car about to cross and not only for one already across the lane
    let best = null; for (const m of list || []) { if (!m.go && m.path.stop) continue; if (Math.abs(m.at - x) > 130) continue;
      for (let u = 0; u <= 7.5; u += 1.5) { const p = pose(m.path, m.s + u), px = m.at + p.d, gap = dir * (px - x); if (gap <= 0 || gap > 90 || Math.abs(p.off - off) > 1.9 + 1.35 * Math.abs(Math.sin(p.yaw))) continue;
        const v = Math.max(0, m.v * Math.cos(p.yaw) * dir); if (!best || dir * px < dir * best.x) best = { x: px, v }; if (!u) break; } }
    return best;
  }
  const blink = (id, t) => ((t * 1.5 + RF.RoadPlan.hash(id) % 97 / 97) % 1 + 1) % 1 < .55;   // 90 flashes a minute
  RF.Junction = { at, beside, signal, lineOf, path, pose, place, go, crosses, blocker, blink, turnOf, laneFor, laneOffset, lanesOf, ARM, LEN, V_TURN, V_ARM, CYCLE, hash: h };
  if (typeof module === 'object' && module && module.exports) module.exports = RF.Junction;
})(typeof globalThis !== 'undefined' ? globalThis : this);
