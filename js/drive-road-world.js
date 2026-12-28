/* RW (12-23): what stands beside the endless road, from the plan (drive-road-plan.js) and its ground (drive-road-ground.js). Called by RF.Touge.world when a plan is set.
   Every choice is a hash of (seed, absolute place), never a running random stream, so nothing shifts as the car drives. Counts and sizes are TUNING values.
   build(p, A, G, dist, t, tauOf) -> { obs, furn, rail, wires, lights } in the pass world's own formats; the caller lifts obs onto the ground. */
(function (root) {
  'use strict';
  const RF = root.RF, D = RF.Drive, TILE = 200;
  const h = (...v) => { let q = 0x811c9dc5; for (const x of v) { q = Math.imul(q ^ (x | 0), 0x01000193); q ^= q >>> 15; q = Math.imul(q, 0x85ebca6b); q ^= q >>> 13; } return (q >>> 0) / 4294967296; };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unit = (a) => { const L = Math.hypot(...a) || 1; return a.map((v) => v / L); }, cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const AHEAD = 320, COVER = { bare: .05, grass: .16, park: .5, forest: 1 };
  // ---- zebra crossings: one person per crossing walks over and back, once every CROSS.cycle seconds. The cars get CROSS.lead seconds' notice (as if the person had stepped up to the
  // kerb) and wait until the road is clear again: drive-anim.js trafficSignal() treats `stop` as a red light. A pure function of (seed, tile, time), so a rerun is the same.
  const CROSS = { cycle: 50, lead: 4, speed: 1.35, kerb: .9, line: 4 };
  const crosses = (plan, k) => { const q = plan.tile(k); return q.piece === 'crossing' && h(plan.seed, k, 31, 91) < .3 + .6 * q.people; };
  function crosser(plan, k, t, lane) {
    const T = t + CROSS.cycle * h(plan.seed, k, 33, 91), n = Math.floor(T / CROSS.cycle), u = T - n * CROSS.cycle - CROSS.lead, e = plan.section(plan.tile(k).s0 + 100, lane), a = e.right - CROSS.kerb, w = e.left + CROSS.kerb - a;
    const dir = (h(plan.seed, k, 32, 91) < .5 ? 1 : -1) * (n % 2 ? -1 : 1), d = Math.min(w, Math.max(0, u) * CROSS.speed), m = RF.Drive.Models.pedestrian(d, d >= w ? u - w / CROSS.speed : null), done = d >= w && u - w / CROSS.speed > 2;
    return { off: dir > 0 ? a + d : a + w - d, dir: done ? -dir : dir, gait: m.gait, motion: m.motion, walking: u > 0 && d < w, stop: u < w / CROSS.speed + .5 };
  }
  function build(p, A, G, dist, t, tauOf) {
    const plan = G.plan, seed = plan.seed, lane = p.lane, flags = p.src.tiles.flags, eu = !p.us, K = D.kit({ Lw: lane, A, rand: D.rng(701), seed, reflectiveClothing: p.src.tiles.pedMode }), obs = [], furn = [], rail = [], wires = [], lights = [];
    const lo = dist - 12, hi = dist + AHEAD, tileAt = (S) => plan.tile(Math.floor(S / TILE)), sec = (S) => plan.section(S, lane), meshRail = !!p.meshRail, meshLamps = !!p.meshLamps, meshSigns = !!p.meshSigns;
    const bendAt = RF.RoadGround.corner(plan, A, dist, lane);   // a street corner in view: its other arms stay clear
    const inside = (S, type, pad = 0) => { const q = tileAt(S), e = q.event; return e && (!type || type.includes(e.type)) && S > q.s0 + e.a - pad && S < q.s0 + e.b + pad ? e : null; };
    // clear of every stretch of road, not only the one it was measured from (the road folds back at a hairpin)
    const clear = (rel, off, pad) => { const q = A.at(rel, off).p, f = A.frame(q[0], q[1]), s = sec(f.s + dist); return (f.off > s.left + 2.2 + pad || f.off < s.right - 2.2 - pad) && !RF.RoadGround.onArm(bendAt, q[0], q[1], Math.max(.4, .8 + pad)); };
    const arm = (S, sd, pad, out) => RF.Junction.beside(plan, lane, S, sd, pad) || RF.RoadGround.onSite(plan, S, sd, pad, out);   // or a layby or fuel stop (out: metres past the shoulder): is there a side road here on this side?
    const side = (S, sd, d) => { const s = sec(S); return sd > 0 ? s.left + d : s.right - d; };
    const each = (step, from, to, f) => { for (let i = Math.floor(from / step); i * step <= to; i++) f(i * step, i); };
    // ---- rail: beside a drop, on structures, and down the reserve of a motorway
    const needs = (S, sd) => { const r = G.row(S), q = sd > 0 ? r.L : r.R; return inside(S, ['bridge', 'viaduct'], 14) || (!inside(S, ['tunnel'], 4) && (q.h[2] < -2.6 || q.h[3] < -4.5)); };
    const railAt = (S, offOf, inward) => {
      const P = (s, o) => { const q = A.at(s - dist, o); return [q.p[0], q.p[1], A.height(s - dist, o)]; }, dir = inward > 0 ? 1 : -1, o = P(S, offOf(S)), a = P(S + 2 * dir, offOf(S + 2 * dir)), b = P(S, offOf(S) + inward), x = unit(sub(a, o)), z = unit(cr(x, sub(b, o)));
      const n = Math.round(S / 2), k = Math.floor(h(seed, n, 3) * 17); rail.push({ o, x, y: cr(z, x), z, key: (eu ? 'eu-' : '') + (k === 0 ? 2 : n % 2 === 0 ? 1 : 0) });
    };
    const lines = [[(S) => side(S, -1, Math.max(1.2, sec(S).shoulder + .5)), 1, (S) => needs(S, -1)], [(S) => side(S, 1, Math.max(1.2, sec(S).shoulder + .5)), -1, (S) => needs(S, 1)],
      [(S) => sec(S).oursL + 1, -1, (S) => sec(S).theirsR - sec(S).oursL > 4], [(S) => sec(S).theirsR - 1, 1, (S) => sec(S).theirsR - sec(S).oursL > 4]];
    for (const [offOf, inward, want] of lines) {
      if (meshRail) each(2, lo, hi, (S) => { if (want(S) && want(S + 2)) railAt(inward > 0 ? S : S + 2, offOf, inward); });
      each(8, lo, hi, (S) => { if (!want(S)) return; const q = K.at(S - dist, offOf(S)); obs.push({ k: 'box', x: q.x, y: q.y, z0: .62, z1: .9, hx: 4.05, hy: .065, yaw: q.yaw, mat: 'sign-back', cls: 'rail', ...(meshRail ? { meshed: true } : {}) });
        if (flags.posts !== false) obs.push({ k: 'disc', x: q.x - .08 * Math.cos(q.yaw), y: q.y - .08 * Math.sin(q.yaw), z: .98, r: .05, nx: -Math.cos(q.yaw), ny: -Math.sin(q.yaw), nz: 0, mat: 'reflector-white', sub: true, cls: 'post' }); });
    }
    // a worn or dirty reflector: its clear part shrinks, so the light it returns falls by the same share, near or far. The road's own upkeep and wetness say how much (RF.RoadPlan.reflectorK)
    const wetNow = D.wetnessOf(p.look || {}), shine = (wear, n, kind) => Math.sqrt(RF.RoadPlan.reflectorK(wear, h(seed, n, 5, 63), h(seed, n, 6, 63), wetNow, kind));
    // ---- lane studs: in the gaps of the dashes on every lane line, every 24 m along the edges. None on a road without paint.
    if (flags.rpm !== false) each(12, lo, hi, (S0, i) => { const S = S0 + 7.5, s = sec(S), rel = S - dist, half = s.lines === 'motorway' ? .2 : 0, keep = RF.RoadPlan.upkeep(plan, S, eu); if (s.lines === 'none' || !keep.studs || bendAt && S > bendAt.a.S - 8 && S < bendAt.b.S + 8) return; let nth = 0;
      const stud = (r, off, yellow) => { if (h(seed, i, nth++, 57) < keep.studLoss) return; K.rpm(r, off, yellow); const o = K.O[K.O.length - 1], z = shine(keep.wear, i * 8 + nth, 'stud'); o.r *= z; o.strip = [.065 * z, .0148 * z]; };   // short wide strips (half width, half height), the same area as the round ones; a few are missing on worn roads
      if (s.lines === 'motorway') { if (i % 2) { stud(rel, s.oursL - half, p.us); } } else { stud(rel, s.oursL, p.us); if (s.lines === 'turn') stud(rel, s.theirsR, p.us); }
      for (let j = 1; j < 3; j++) { if (s.right + j * lane < s.oursL - 1.5) stud(rel, s.right + j * lane); }
      if (i % 2) stud(rel, s.right + .2); });
    // ---- roadside posts out of town, where no rail stands: every 50 m, every 20 m in bends, a reflector facing each way
    if (flags.posts !== false) { const mesh = !!p.meshDelineators, faces = eu ? [[-1, .87, .042], [1, .86, .048]] : [[-1, 1.32, .07], [1, 1.32, .07]];
      each(10, lo, hi, (S, i) => { const q = tileAt(S); if (i % (q.curvature ? 2 : 5) || G.town(S) || inside(S, null, 16)) return; const up = RF.RoadPlan.upkeep(plan, S, eu), kp = up.posts; if (!kp || kp === 'bends' && !q.curvature) return;
        for (const sd of [-1, 1]) { if (arm(S, sd, 4) || needs(S, sd) || needs(S + 4, sd) || needs(S - 4, sd)) continue; const rel = S - dist, off = side(S, sd, Math.max(1, sec(S).shoulder + .6)), c = K.at(rel, off), g = A.height(rel, off), fx = Math.cos(c.yaw), fy = Math.sin(c.yaw), tk = eu ? .052 : .032; if (!clear(rel, off, -1.4)) continue;
          if (mesh) furn.push({ key: eu ? 'delin-de' : 'delin-us', o: [c.x, c.y, g], x: [fx, fy, 0], y: [-fy, fx, 0], z: [0, 0, 1] });
          obs.push({ k: 'cyl', x: c.x, y: c.y, r: .05, z0: 0, z1: eu ? 1 : 1.45, mat: 'sign-back', cls: 'post', ...(mesh ? { meshed: true } : {}) });
          for (const [f, z, r] of faces) obs.push({ k: 'disc', x: c.x + f * tk * fx, y: c.y + f * tk * fy, z, r: r * shine(up.wear, i * 8 + (sd > 0 ? 2 : 0) + (f > 0 ? 1 : 0) + 4e6, 'post'), nx: f * fx, ny: f * fy, nz: 0, sub: true, mat: 'mreflector-white', cls: 'post' }); } }); }
    // ---- power poles along one side, out of the city: three conductors on top and phone / data bundles lower down (12-26, Anya). Absolute places every 50 m; a line runs on for 2 km at a time
    const poleAt = (S) => { const g = Math.floor(S / 2000), q = tileAt(S), odds = q.road === 'dense-highway' ? 0 : { city: 0, suburb: .85, rural: .75, wild: .35 }[q.settlement] * (q.road === 'remote-highway' ? .4 : 1); return S > 0 && h(seed, g, 1, 58) < odds ? (h(seed, g, 2, 58) < .5 ? -1 : 1) : 0; };
    const poleOff = (S, sd) => side(S, sd, sec(S).shoulder + 3.6);
    if (p.meshPowerlines && flags.powerlines === 'on') { let prev = null; const ATT = RF.Touge.POLE_ATT, TEL = RF.Touge.POLE_TEL;
      each(50, lo - 60, hi + 60, (S) => { const sd = poleAt(S); if (!sd || inside(S, null, 12) || arm(S, sd, 7)) return; const off = poleOff(S, sd), rel = S - dist; if ((sd > 0 ? G.row(S).L : G.row(S).R).wet > .1 || !clear(rel, off, .5)) return;
        const c = K.at(rel, off), g = A.height(rel, off), fx = Math.cos(c.yaw), fy = Math.sin(c.yaw), P = { S, sd, o: [c.x, c.y, g], y: [-fy, fx], n: { suburb: 3, rural: 1 + Math.floor(h(seed, Math.floor(S / 2000), 3, 58) * 2), wild: 1 }[tileAt(S).settlement] || 1 };
        furn.push({ key: eu ? 'upole-eu-tel' : 'upole-us-tel', o: P.o, x: [fx * -sd, fy * -sd, 0], y: [P.y[0] * -sd, P.y[1] * -sd, 0], z: [0, 0, 1] });   // the frame's y points to the road
        obs.push({ k: 'cyl', x: c.x, y: c.y, r: .13, z0: g, z1: g + 11, mat: 'pole', cls: 'powerline', tougePlaced: true, meshed: true });
        const at = (Q, y, z) => [Q.o[0] - Q.sd * y * Q.y[0], Q.o[1] - Q.sd * y * Q.y[1], Q.o[2] + z];
        if (prev && S - prev.S <= 100) { const L = (S - prev.S) / 50, flip = prev.sd === P.sd ? 1 : -1; for (const [y, z] of ATT) wires.push({ a: at(prev, y * flip, z), b: at(P, y, z), sag: .6 * L * L, r: .0075 });
          for (const [y, z, r, sag] of TEL.slice(0, Math.max(prev.n, P.n))) wires.push({ a: at(prev, y, z), b: at(P, y, z), sag: sag * L * L, r }); }
        prev = P; }); }
    // ---- structures: bridge and viaduct edges, tunnels. bore: with mesh furniture on, a tunnel's walls and ceiling are one mesh from portal to portal; the boxes stay for the CPU's sight tests
    const bore = !!(p.touge && (meshLamps || meshSigns || p.meshDelineators || p.meshPowerlines));
    const box = (S, off, hx, hy, z0, z1, mat, extra) => { const q = K.at(S - dist, off), g = A.height(S - dist, 0); obs.push({ k: 'box', x: q.x, y: q.y, hx, hy, z0: z0 + g, z1: z1 + g, yaw: q.yaw, mat, cls: 'structure', tougePlaced: true, ...extra }); };   // structures stand at the road's height, not on the hillside
    each(8, lo, hi, (S0) => {
      const S = S0 + 4;
      if (inside(S, ['bridge', 'viaduct'])) for (const sd of [-1, 1]) { const o = side(S, sd, 2.05); box(S, o, 4.02, .16, -1.3, .45, 'concrete'); }
      if (inside(S, ['tunnel'])) {
        const a = side(S, -1, 2), b = side(S, 1, 2), m = (a + b) / 2, w = (b - a) / 2; const mm = bore ? { meshed: true } : {}; for (const o of [a, b]) box(S, o, 4.02, .25, -.8, 5.6, 'concrete', mm); box(S, m, 4.02, w + .4, 5.6, 6.4, 'concrete', mm);
        if (Math.round(S0 / 8) % 2 === 0) for (const o of [a + 1.2, b - 1.2]) { const q = K.at(S - dist, o); obs.push({ k: 'ell', x: q.x, y: q.y, z: 5.5 + A.height(S - dist, 0), tougePlaced: true, rx: .6, ry: .12, rz: .05, mat: 'lamp-head', emit: [3200, 2700, 1900], cls: 'street-lamp' }); lights.push({ x: q.x, y: q.y, z: 5.4 + A.height(S - dist, o), cd: 260, rgb: [1, .85, .6], lampStreet: [0, 0], dry: true }); }
      }
    });
    for (let k = Math.floor(lo / TILE); k <= Math.floor(hi / TILE); k++) { const q = plan.tile(k); if (!q.event || q.event.type !== 'tunnel') continue;
      if (bore) { const A0 = q.s0 + q.event.a, n = Math.ceil((q.event.b - q.event.a) / 8), L = (q.event.b - q.event.a) / n, end = (S) => { const a = side(S, -1, 2), b = side(S, 1, 2), c = K.at(S - dist, (a + b) / 2); return { p: [c.x, c.y, A.height(S - dist, 0)], yaw: c.yaw, w: (b - a) / 2 - .25 }; };
        for (let i = 0; i < n; i++) { const S = A0 + i * L; if (S + L < lo - 10 || S > hi) continue; const e = end(S), f = end(S + L); furn.push({ key: 'tunnel', o: e.p, x: [f.p[0] - e.p[0], f.p[1] - e.p[1], f.p[2] - e.p[2]], y: [-Math.sin(e.yaw) * e.w, Math.cos(e.yaw) * e.w, 0], z: [0, 0, 1] }); } }
      for (const S of [q.s0 + q.event.a, q.s0 + q.event.b]) { if (S < lo - 10 || S > hi) continue; const a = side(S, -1, 2), b = side(S, 1, 2), m = (a + b) / 2, w = (b - a) / 2; for (const [o, sd] of [[a, -1], [b, 1]]) box(S, o + sd * 4.5, .5, 4.6, -1, 9, 'concrete'); box(S, m, .5, w + .3, 5.6, 9, 'concrete'); } }
    // ---- set pieces (the plan says where): zebra crossings, sign gantries, roadworks
    for (let k = Math.max(0, Math.floor(lo / TILE)); k <= Math.floor(hi / TILE); k++) { const q = plan.tile(k), S = q.s0 + 100, e = sec(S), rel = S - dist; if (!q.piece || S < lo - 60 || S > hi) continue;
      const post = (s, off, top, r = .05) => { const c = K.at(s - dist, off); obs.push({ k: 'cyl', x: c.x, y: c.y, r, z0: 0, z1: top, mat: 'pole', cls: 'set-piece' }); }, board = (s, off, hy, z0, z1, mat, front = 0) => { const c = K.at(s - dist, off); obs.push({ k: 'box', x: c.x - front * Math.cos(c.yaw), y: c.y - front * Math.sin(c.yaw), hx: .03, hy, z0, z1, yaw: c.yaw, mat, cls: 'set-piece' }); };
      if (q.piece === 'layby' || q.piece === 'fuel') { const z = RF.RoadGround.siteAt(q), sd = z.side, u = (j) => h(seed, k, j, 61), out = (d, s = S) => side(s, sd, sec(s).shoulder + d);
        const parked = (s, off, face, id) => K.car(s - dist, off, { face, id, lamps: false });
        if (q.piece === 'layby') {
          if (u(1) < .55) parked(S + 24 * u(2) - 14, out(1.75), sd < 0 ? 1 : -1, 'layby:' + k);
          const b = K.at(rel + 26, out(z.deep + .7)); obs.push({ k: 'cyl', x: b.x, y: b.y, r: .26, z0: 0, z1: .95, mat: 'cloth-dark', cls: 'set-piece' });
          if (flags.signs !== false) { const o = out(.9, S + sd * 46); post(S + sd * 46, o, 2.5); const f = sd < 0 ? 1 : -1, bit = (y, hy, z0, z1) => board(S + sd * 46, o + f * y, hy, z0, z1, 'sign-white', f * .11); board(S + sd * 46, o, .32, 1.75, 2.45, 'win-dark', f * .07); bit(.1, .035, 1.84, 2.36); bit(-.02, .09, 2.29, 2.36); bit(-.02, .09, 2.05, 2.12); bit(-.11, .035, 2.1, 2.31); }   // a P
        } else {
          const mid = (z.near + z.deep) / 2, c = K.at(rel, out(mid)), cs = sd * Math.cos(c.yaw), sn = sd * Math.sin(c.yaw), g = A.height(rel, out(mid)), P = (x, y) => [c.x + cs * x - sn * y, c.y + sn * x + cs * y], m = bore ? { meshed: true } : {};   // the station's own frame: x along the road, y away from it
          if (bore) furn.push({ building: true, key: 'bld-f-' + Math.floor(u(1) * 4) + '-2700-1500-560', o: [c.x, c.y, g], x: [cs, sn, 0], y: [-sn, cs, 0], z: [0, 0, 1] });
          for (const [x, y, hx, hy, z0, z1, mat] of [[2, 11.5, 9, 3.4, -1, 3.7, 'concrete'], [0, -1.5, 9, 5, 4.7, 5.6, 'sign-white'], [-4.5, -1.5, .35, .3, 0, 1.75, 'sign-white'], [4.5, -1.5, .35, .3, 0, 1.75, 'sign-white']]) { const q2 = P(x, y); obs.push({ k: 'box', x: q2[0], y: q2[1], hx, hy, z0: z0 + g, z1: z1 + g, yaw: c.yaw, mat, cls: 'set-piece', tougePlaced: true, ...m }); }
          if (p.src.tiles.lamps !== 'off') for (const [x, y] of [[-5, -1.5], [5, -1.5]]) { const q2 = P(x, y); lights.push({ x: q2[0], y: q2[1], z: 4.6 + g, cd: 1100, rgb: [.92, .97, 1], lampStreet: [0, 0] }); }
          if (u(3) < .7) { const q2 = P(u(4) < .5 ? -4.5 : 4.5, -3.6), f = A.frame(q2[0], q2[1]); parked(f.s + dist, f.off, u(5) < .5 ? 1 : -1, 'fuel:' + k); }
        }
      } else if (q.piece === 'crossing') {
        if (flags.signs !== false) for (const [sd, s] of [[-1, S - 3], [1, S + 3]]) { const o = side(s, sd, .7); post(s, o, 2.9); board(s, o, .34, 2.15, 2.83, 'sign-yellow', .07); }
        if (flags.people !== false && crosses(plan, k)) { const w = crosser(plan, k, t, lane); K.person(rel, w.off, 'seeded', { id: 'road-wait:' + k, dir: [0, w.dir], gait: w.gait, motion: w.motion }); }
      } else if (q.piece === 'gantry' && flags.signs !== false) {
        const a = side(S, -1, e.shoulder + 1.4), b = e.theirsR - e.oursL > 2 ? e.oursL + 1 : side(S, 1, e.shoulder + 1.4), m = (a + b) / 2, w = (b - a) / 2, n = Math.max(1, Math.round((e.oursL - e.right) / lane)); for (const o of [a, b]) box(S, o, .14, .14, -.3, 7, 'pole'); for (const z of [5.9, 6.8]) box(S, m, .1, w, z, z + .16, 'pole');
        for (let i = 0; i < Math.min(2, n); i++) { const o = e.right + lane * (n === 1 ? .5 : i ? n - .5 : .6), wide = 1.5; box(S - .25, o, .04, wide, 5.6, 7.5, 'sign-green'); for (const [z, u, l] of [[6.85, .1, .8], [6.35, -.15, .55], [5.85, .05, .7]]) box(S - .31, o + u, .012, wide * l * (.8 + .2 * h(seed, k, i, z * 100)), z, z + .24, 'sign-white'); }
      } else if (q.piece === 'works') {
        const at = (u) => side(S + u, -1, .15 + Math.max(0, (Math.abs(u) - 26) / 14) * .9);
        for (let u = -40; u <= 40; u += 5) { const c = K.at(rel + u, at(u)); obs.push({ k: 'cyl', x: c.x, y: c.y, r: .2, z0: 0, z1: .05, mat: 'tyre', cls: 'set-piece' }, { k: 'cyl', x: c.x, y: c.y, r: .13, z0: .05, z1: .3, mat: 'hivis', cls: 'set-piece' }, { k: 'cyl', x: c.x, y: c.y, r: .1, z0: .3, z1: .48, mat: 'hivis-tape', cls: 'set-piece' }, { k: 'cyl', x: c.x, y: c.y, r: .065, z0: .48, z1: .75, mat: 'hivis', cls: 'set-piece' });
          if (Math.abs(u) % 10 === 0 && Math.floor(t * 1.2 + (u + 40) / 80) % 2 === 0) obs.push({ k: 'ell', x: c.x, y: c.y, z: .84, rx: .07, ry: .07, rz: .09, mat: 'marker-amber', emit: [900, 420, 20], cls: 'set-piece' }); }
        if (flags.signs !== false) for (const u of [-120, -60]) if (!inside(S + u, null, 8)) { const o = side(S + u, -1, Math.max(1.1, sec(S + u).shoulder + .7)); post(S + u, o, 2.5); board(S + u, o, .42, 1.6, 2.44, 'sign-yellow', .07); }
        for (const u of [-14, 14]) { const c = K.at(rel + u, side(S + u, -1, 1.5)); for (const z of [.35, .8]) obs.push({ k: 'box', x: c.x, y: c.y, hx: 1.2, hy: .03, z0: z, z1: z + .22, yaw: c.yaw + .5, mat: z < .5 ? 'hivis' : 'hivis-tape', cls: 'set-piece' }); }
      } }
    // ---- junctions: signals over each direction and for the side roads, or a give-way sign on the side road
    for (let k = Math.max(0, Math.floor(lo / TILE)); k <= Math.floor(hi / TILE); k++) { const j = RF.Junction.at(plan, k); if (!j || j.s < lo - 30 || j.s > hi) continue; const rel = j.s - dist, e = sec(j.s), L = RF.Junction.signal(j, t), was = RF.Era && RF.Era.look === 'bulb' ? (q) => { for (let a = .02; a < .4; a += .02) { const w = RF.Junction.signal(j, t - a)[q]; if (w !== L[q]) return { lit: w, age: a - .01 }; } return undefined; } : () => undefined, far = lane + 3.2;
      const pole = (d, off, top) => { const c = K.at(rel + d, off); obs.push({ k: 'cyl', x: c.x, y: c.y, r: .08, z0: 0, z1: top, mat: 'pole', cls: 'signal' }); };
      const head = (d, off, z, q, turn) => { const lit = L[q]; const n = K.O.length, c = K.at(rel + d, off), cs = Math.cos(turn), sn = Math.sin(turn); K.signal(rel + d, off, z, lit, false, was(q)); for (let i = n; turn && i < K.O.length; i++) { const ob = K.O[i], x = ob.x - c.x, y = ob.y - c.y; ob.x = c.x + x * cs - y * sn; ob.y = c.y + x * sn + y * cs; if (ob.k === 'box') ob.yaw = (ob.yaw || 0) + turn; if (ob.k === 'disc') { if (Math.abs(sn) > .5) ob.emitPow = 12;   /* visors: a side road's lights are not for us */ const nx = ob.nx, ny = ob.ny; ob.nx = nx * cs - ny * sn; ob.ny = nx * sn + ny * cs; } } };
      if (j.signal) {
        for (const [d, sd, n, first, turn] of [[far, -1, Math.round((e.oursL - e.right) / lane), 0, 0], [-far, 1, Math.round((e.left - e.theirsR) / lane), e.theirsR + lane / 2, Math.PI]]) { const o = side(j.s, sd, e.shoulder + .9), tip = sd < 0 ? first : first + (n - 1) * lane, end = sd < 0 ? (n - 1) * lane : first; pole(d, o, 6.1); box(j.s + d, (o + end) / 2, .05, Math.abs(end - o) / 2, 5.95, 6.07, 'pole', { cls: 'signal' }); for (let i = 0; i < Math.min(2, n); i++) head(d, first + (n === 1 ? 0 : i * (n - 1) * lane), 5.3, 'main', turn); head(d, o, 3.2, 'main', turn); void tip; }
        for (const sd of j.sides) { const o = side(j.s, -sd, e.shoulder + 1.3); pole(-sd * (lane + 1), o, 3.9); head(-sd * (lane + 1), o, 3.2, 'side', sd < 0 ? Math.PI / 2 : -Math.PI / 2); }
      } else if (flags.signs !== false) for (const sd of j.sides) { const o = side(j.s, sd, e.shoulder + 2.2), d = -sd * (lane + 1.1), c = K.at(rel + d, o); obs.push({ k: 'cyl', x: c.x, y: c.y, r: .035, z0: 0, z1: 2.6, mat: 'pole', cls: 'set-piece' }, { k: 'box', x: c.x, y: c.y, hx: .38, hy: .02, z0: 1.9, z1: 2.55, yaw: c.yaw, mat: 'sign-back', cls: 'set-piece' }); }
    }
    // ---- street lamps
    if (p.src.tiles.lamps !== 'off') { const rgb = RF.Era.lampRGB(p.src.tiles.lamps); each(36, lo, hi, (S, i) => {
      const q = tileAt(S); if (!q.lamps || inside(S, ['tunnel'], 6)) return; const wide = sec(S).left - sec(S).right > 12;
      for (const sd of wide ? [1, -1] : [i % 2 ? 1 : -1]) { const rel = S - dist, b = side(S, sd, 1.6), out = 1.8, head = b - sd * out, pole = K.at(rel, b), hd = K.at(rel, head), mid = K.at(rel, (b + head) / 2), g0 = A.height(rel, b), g1 = A.height(rel, head), m = meshLamps ? { meshed: true } : {}; if (arm(S, sd, 4) || !clear(rel, b, -1.4)) continue;
        obs.push({ k: 'cyl', x: pole.x, y: pole.y, r: .065, z0: 0, z1: 7, mat: 'pole', cls: 'street-lamp', ...m }, { k: 'box', x: mid.x, y: mid.y, hx: .08, hy: out / 2, z0: 6.9, z1: 7, yaw: mid.yaw, mat: 'pole', cls: 'street-lamp', ...m });
        if (meshLamps) { const y = [(hd.x - pole.x) / .8, (hd.y - pole.y) / .8, (g1 - g0) / .8], L = Math.hypot(y[0], y[1]); furn.push({ key: 'lamp', o: [pole.x, pole.y, g0], x: [y[1] / L, -y[0] / L, 0], y, z: [0, 0, 1] }); }
        const street = [sd * Math.sin(hd.yaw), -sd * Math.cos(hd.yaw)]; obs.push({ k: 'ell', x: hd.x, y: hd.y, z: 6.9, rx: .3, ry: .18, rz: .05, mat: 'lamp-head', emit: rgb.map((v) => 9000 * v), cls: 'street-lamp', street }); lights.push({ x: hd.x, y: hd.y, z: 6.85 + g1, cd: 900, rgb, lampStreet: street }); } }); }
    // ---- plants: a tree may stand every 7 m on each side in four bands going out; odds by cover, thinner by buildings, none on steep faces or water
    const dens = Math.max(.3, Math.min(3, p.src.tiles.density || 1.5)) / 1.5, rate = Math.max(1, Math.min(8, p.src.tiles.treeRate || 1));
    if (flags.veg !== false) {
      each(7, lo, hi, (S, i) => { const q = tileAt(S), odds = COVER[q.cover] * dens * (1 - .75 * q.buildings); if (inside(S, null, 6)) return;
        for (let c = 0; c < rate; c++) for (const sd of [-1, 1]) for (let b = 0; b < 4; b++) { const u = (j) => h(seed, i, sd * 7 + b, j + c * 20); if (u(1) > odds * Math.min(1, rate - c) * [.62, .75, .6, .45][b]) continue;   // c: extra passes for the tree density setting
          const d = [2.5, 8, 17, 29][b] + [5, 8, 11, 16][b] * u(2), S2 = S + 6 * u(3), off = side(S2, sd, 2.2 + d), rel = S2 - dist, r = G.row(S2), sd0 = sd > 0 ? r.L : r.R; if (sd0.wet > .1 && d > 3 || arm(S2, sd, 5, d + 1.4)) continue;
          const slope = Math.abs(A.height(rel, off + .4) - A.height(rel, off - .4)) / .8; if (slope > .75 || !clear(rel, off, 1.5)) continue; if (p.meshPowerlines && flags.powerlines === 'on' && poleAt(S2) === sd && Math.abs(off - poleOff(S2, sd)) < 2.4) continue;   // kept clear under the wires
          const high = ['mountain', 'pass', 'steep-pass'].includes(q.relief); K.tree(rel, off, { h: (q.cover === 'park' ? 8 : 7) + (high ? 7 : 6) * u(4), id: 'road-tree:' + i + ':' + sd + ':' + b + (c ? '+' + c : ''), conifer: high ? 75 : q.cover === 'forest' ? 45 : 10 }); } });
      const paved = (S, s) => G.town(S) ? s.shoulder + 3.4 : Math.max(1.6, s.shoulder + .9);   // no plants this close to the road's edge; the verge plants start just outside it
      if (p.meshTrees && p.undergrowth && D.vergeFoliage) for (let c = Math.floor(lo / 300); c * 300 < hi; c++) {
        const vf = D.vergeFoliage({ Lw: lane, density: p.src.tiles.density || 1.5, foliageSeed: (0x5a17 + seed + c * 2654435761) >>> 0, A: { at: (along, off) => { const S = c * 300 + along, s = sec(S), out = paved(S, s) - .25, o = off > lane / 2 ? off - 1.5 * lane + s.left + out : off + lane / 2 + s.right - out, q = K.at(S - dist, o); return { p: [q.x, q.y], S, o }; } } }, { leafyFoliage: true });
        const keep = new Map(); for (const ob of vf) { const id = ob.foliageId.replace(/:-?1$/, ''), was = keep.get(id); if (was === false) continue; if (was) { ob.foliageId = ob.foliageId.replace(/^(-?1):/, '$1:c' + c + '_'); obs.push(ob); continue; } keep.set(id, false);   /* a plant is two lobes: both or neither */
          const f = A.frame(ob.x, ob.y), S = f.s + dist, s = sec(S), q = tileAt(S), r = G.row(S), pave = paved(S, s); if (needs(S, f.off > 0 ? 1 : -1) && Math.min(Math.abs(f.off - s.right), Math.abs(f.off - s.left)) < pave + 1.2) continue; if (S < lo || S > hi || arm(S, f.off > 0 ? 1 : -1, 3.5, (f.off > 0 ? f.off - s.left : s.right - f.off) - s.shoulder) || RF.RoadGround.onArm(bendAt, ob.x, ob.y, 1.4) || inside(S, null, 4) || (f.off > s.right - pave && f.off < s.left + pave) || q.buildings > .5 || (f.off > 0 ? r.L : r.R).wet > .1) continue; const u = h(seed, Math.floor(S / 9), f.off > 0 ? 1 : 2, 77); if (u > { bare: .2, grass: .7, park: .35, forest: 1 }[q.cover]) continue; keep.set(id, true);
          ob.foliageId = ob.foliageId.replace(/^(-?1):/, '$1:c' + c + '_'); obs.push(ob); } }
    }
    // ---- buildings, parked cars, people
    each(26, lo - 20, hi, (S, i) => { const q = tileAt(S); if (inside(S, null, 20)) return;
      for (const sd of [-1, 1]) { const u = (j) => h(seed, i, sd + 5, j + 20); if (u(1) > q.buildings) continue; const city = q.settlement === 'city', { hx, hy, z1, n, mat } = design(city, Math.floor(u(6) * 45)), back = city ? 4.5 : 9 + 7 * u(5), off = side(S + 13, sd, back + hy), rel = S + 13 - dist; if (arm(S + 13, sd, hx + 4, back - 6) || bendAt && [-1, 0, 1].some((i) => { const c = A.at(rel + i * hx, off).p; return RF.RoadGround.onArm(bendAt, c[0], c[1], hy + 2); }) || bendAt && Math.abs(S + 13 - bendAt.s) < 14 + hx + (bendAt.dir === sd ? 14 : 0) || (sd > 0 ? G.row(S + 13).L : G.row(S + 13).R).wet > .1 || !clear(rel, off, hy * .8) || !clear(rel, side(S + 13, sd, back), .5)) continue;
        const f = K.at(rel, off); K.add({ k: 'box', x: f.x, y: f.y, z0: -3, z1, wallBase: 3, hx, hy, yaw: f.yaw, facadeStyle: n % 3, mat, cls: 'building', ...(bore ? { meshed: true } : {}) });
        // with mesh furniture on, the building itself is a mesh (drive-three-buildmesh.js), front to the road; the box stays for the CPU's sight tests
        if (bore) { const c = sd * Math.cos(f.yaw), s = sd * Math.sin(f.yaw); furn.push({ building: true, key: ['bld', city ? 'c' : q.settlement === 'suburb' ? 's' : 'r', n, Math.round(hx * 100), Math.round(hy * 100), Math.round(z1 * 100)].join('-'), o: [f.x, f.y, A.height(rel, off)], x: [c, s, 0], y: [-s, c, 0], z: [0, 0, 1] }); } } });
    if (flags.people !== false) each(17, lo, hi, (S, i) => { const q = tileAt(S); if (h(seed, i, 5, 90) > q.people * .55 || inside(S)) return; const sd = h(seed, i, 6, 90) < .5 ? -1 : 1; if (arm(S, sd, 22)) return; const dir = h(seed, i, 7, 90) < .5 ? 1 : -1, v = 1.1 + .5 * h(seed, i, 8, 90), w = dir * ((t * v + 40 * h(seed, i, 9, 90)) % 40 - 20), m = D.Models.pedestrian(Math.abs(w)), po = side(S + w, sd, 1.5 + 1.2 * h(seed, i, 10, 90)); if (bendAt) { const c = A.at(S + w - dist, po).p; if (RF.RoadGround.onArm(bendAt, c[0], c[1], .3)) return; } K.person(S + w - dist, po, 'seeded', { id: 'road-ped:' + i, dir: [dir, 0], gait: m.gait, motion: m.motion }); });
    // ---- signs: a warning before each sharp bend, chevrons round its outside, the limit where it changes
    const plate = (S, off, key, extra) => { const rel = S - dist; if (rel < -10 || rel > 300) return; const q = K.at(rel, off), g = A.height(rel, off); let fx = Math.cos(q.yaw), fy = Math.sin(q.yaw); if (extra) { const b = K.at(rel - 25, 0), n = Math.hypot(q.x - b.x, q.y - b.y); fx = (q.x - b.x) / n; fy = (q.y - b.y) / n; }
      if (meshSigns) furn.push({ key, o: [q.x, q.y, g], x: [fx, fy, 0], y: [-fy, fx, 0], z: [0, 0, 1] }); const m = meshSigns ? { meshed: true } : {}; K.add({ k: 'cyl', x: q.x, y: q.y, r: .035, z0: 0, z1: extra ? 1.7 : 2.5, mat: 'sign-back', ...m }); K.add({ k: 'box', x: q.x - .07 * fx, y: q.y - .07 * fy, z0: extra ? 1.3 : 1.8, z1: extra ? 1.76 : 2.8, hx: .02, hy: extra ? .23 : .5, yaw: Math.atan2(fy, fx), mat: eu && !extra || key.includes('-limit-') ? 'sign-white' : 'sign-yellow', ...m }); };
    if (flags.signs !== false) for (let k = Math.floor(lo / TILE); k <= Math.floor(hi / TILE) + 1; k++) { const q = plan.tile(k), prev = plan.tile(k - 1), c = Math.abs(q.curvature); if (k > 0 && RF.RoadPlan.limitNumber(plan, q) !== RF.RoadPlan.limitNumber(plan, prev) && !q.turn && !inside(q.s0 + 8)) plate(q.s0 + 8, side(q.s0 + 8, -1, 1.9), (eu ? 'de-limit-' : 'r-limit-') + RF.RoadPlan.limitNumber(plan, q)); if (!c) continue;
      if (q.turn) { if (bendAt && q.turn.kind === 'end') for (const o of [-2.4, 0, 2.4]) { const g = bendAt.a, e = bendAt.b.e, far = RF.RoadPlan.TURN.R + (q.turn.dir > 0 ? -(e.right - e.shoulder) : e.left + e.shoulder) + 1.6, y0 = lane / 2 + o, x = g.p[0] + g.t[0] * far - g.t[1] * y0, y = g.p[1] + g.t[1] * far + g.t[0] * y0, f = A.frame(x, y), z = A.height(f.s, f.off), key = (eu ? 'de-625-' : 'w-chev-') + (q.turn.dir > 0 ? 'L' : 'R');   // the road stops here: a row of chevrons across its end
          if (meshSigns) furn.push({ key, o: [x, y, z], x: [g.t[0], g.t[1], 0], y: [-g.t[1], g.t[0], 0], z: [0, 0, 1] }); const m = meshSigns ? { meshed: true } : {}; K.add({ k: 'cyl', x, y, r: .035, z0: 0, z1: 1.7, mat: 'sign-back', ...m }); K.add({ k: 'box', x: x - .07 * g.t[0], y: y - .07 * g.t[1], z0: 1.3, z1: 1.76, hx: .02, hy: .23, yaw: Math.atan2(g.t[1], g.t[0]), mat: 'sign-yellow', ...m }); }
        continue; } const v = Math.sqrt(2.2 / c) * 3.6; if (v > q.kmh - 12) continue; const LR = q.curvature > 0 ? 'L' : 'R', turn = c * q.sections[1][1] * 180 / Math.PI, a = q.sections[1][0];
      if (!inside(a - 90)) plate(a - 90, side(a - 90, -1, 1.9), eu ? 'de-103-' + LR : (turn > 120 ? 'w-hairpin-' : v < 48 ? 'w-turn-' : 'w-curve-') + LR); if (v < q.kmh - 25 || c > 1 / 80) for (let S = a; S <= a + q.sections[1][1]; S += Math.max(10, 14 + (1 / c - 40) * .12)) plate(S, side(S, q.curvature > 0 ? -1 : 1, 1.9), (eu ? 'de-625-' : 'w-chev-') + LR, true); void prev; }
    // ---- deer: grazing by the road where it is wild or wooded, with the flat scenes' own attention and bolt
    if (flags.animals !== false) for (const c of deer(plan, dist)) { const on = D.Models.deerEnabled(p), s0 = p.src.traffic ? p.src.traffic.seed : 0, att = on ? D.Models.deerAttention(s0 + ':' + c.id, tauOf ? tauOf('@' + c.id) : -1) : null, bolt = !!att && att.state === 'bolt', d = bolt ? Math.max(0, att.elapsed - att.bolt) * 3.8 : 0, off = side(c.S, c.side, 2.4 + d);
      K.deer(c.rel, off, on ? { id: c.id, attention: att, normal: A.surface(c.rel, off).normal, face: bolt ? -c.side : c.side, motion: D.Models.locomotion('deer', d, 3.8, bolt, 'bound') } : { id: c.id }); }
    lights.sort((a, b) => !!a.dry - !!b.dry);   // tunnel lamps last (lampPairs)
    return { K, obs, furn, rail, wires, lights };
  }
  // 45 building designs for the city and 45 for elsewhere. Each keeps ONE wall function for good: the renderer paints a window texture per function, so a new
  // function every frame meant repainting every building every frame (370 ms a frame in town).
  const DESIGNS = new Map();
  function design(city, n) {
    const id = (city ? 1000 : 0) + n; let d = DESIGNS.get(id);
    if (!d) { const u = (j) => h(4242, id, j, 9), win = (w, s) => D.cityWindow(w.z < 3 ? { ...w, z: w.z + 28.8 } : w, s), seed = n;   /* these have windows at street level too */ d = { n, hx: city ? 9 + 3.6 * u(2) : 4.5 + 3 * u(2), hy: city ? 6 + 4 * u(3) : 4 + 2 * u(3), z1: city ? 9.8 + 19.2 * u(4) : 3.4 + 3.2 * Math.floor(1 + 1.6 * u(4)), mat: (h) => win(h, seed) }; DESIGNS.set(id, d); }
    return d;
  }
  function deer(plan, dist) { const out = []; for (let k = Math.floor((dist - 10) / TILE); k <= Math.floor((dist + 300) / TILE); k++) { const q = plan.tile(k); if (k < 1 || q.event || !(q.settlement === 'wild' || q.settlement === 'rural') || h(plan.seed, k, 1, 500) > (q.cover === 'forest' ? .3 : .12)) continue; const S = q.s0 + 30 + 140 * h(plan.seed, k, 2, 500), rel = S - dist; if (rel > -10 && rel < 300) out.push({ S, rel, id: 'road-deer:' + k, side: h(plan.seed, k, 3, 500) < .5 ? -1 : 1 }); } return out; }
  // The tunnel lamps at the end of the light list, when they stand in pairs at one spacing along one line: { first, pairs, o: [x, y of the first pair's middle, direction / spacing] }.
  // Otherwise null, and the renderer adds up every lamp (two tunnels in view, or a single pair).
  function lampPairs(lights) {
    const first = lights.findIndex((l) => l.dry), n = lights.length - first; if (first < 0 || n < 4 || n % 2) return null;
    const m = []; for (let i = first; i < lights.length; i += 2) { const a = lights[i], b = lights[i + 1]; if (!a.dry || !b.dry) return null; m.push([(a.x + b.x) / 2, (a.y + b.y) / 2]); }
    const dx = m[1][0] - m[0][0], dy = m[1][1] - m[0][1], q = dx * dx + dy * dy; if (!(q > 1) || m.some(([x, y], i) => Math.hypot(x - m[0][0] - i * dx, y - m[0][1] - i * dy) > .2)) return null;
    return { first, pairs: m.length, o: [m[0][0], m[0][1], dx / q, dy / q] };
  }
  RF.RoadWorld = { crosses, crosser, CROSS, lampPairs, build, deer };
})(typeof globalThis !== 'undefined' ? globalThis : this);
