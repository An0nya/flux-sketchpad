/* RG (12-23): the ground of the endless road: the height of any point (station S, offset off) for a plan from drive-road-plan.js, and the columns the ribbon draws.
   Road: camber (crown), banking in bends, unevenness by road class, ripples, speed bumps, bridge joints. Beside it: a flat verge, then hillsides by relief, a bank down
   to water, a drop under bridges and viaducts. Beyond the verge the height is straight between fixed knots, and the ribbon puts a column on every knot,
   so what is drawn is what trees and posts stand on. Pure data, no drawing. Heights are TUNING (look), in metres. */
(function (root) {
  'use strict';
  const RF = root.RF || (root.RF = {}), RP = RF.RoadPlan, TILE = 200, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const OUT = [0, 3, 7, 12, 19, 28, 40, 55, 75], VERGE = 2.2;   // knots: metres out from the flat verge's edge
  const h32 = (a, b, c) => { let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b) ^ Math.imul(c | 0, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
  const noise = (seed, salt, x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return h32(seed, salt, i) * (1 - u) + h32(seed, salt, i + 1) * u; };   // 0..1
  // SITES (12-26): a layby is a paved strip outside the shoulder; a fuel stop is a forecourt behind a strip of grass, with two ways in. Metres: half length, depth from the shoulder, how far the ground is levelled
  const SITE = { layby: { half: 32, taper: 14, deep: 3.4, flat: 7 }, fuel: { half: 27, near: 5, deep: 27, flat: 28, door: 18, width: 4.5 } };
  const siteAt = (t) => (t.piece === 'layby' || t.piece === 'fuel' ? { type: t.piece, side: t.at, s: t.s0 + TILE / 2, ...SITE[t.piece] } : null);
  // is station S, `out` metres past the shoulder on side sd, taken by a layby or fuel stop (within pad)?
  function onSite(plan, S, sd, pad, out = 0) { const t = plan.tile(Math.floor(S / TILE)), q = siteAt(t); if (!q || q.side !== sd) return false; const d = Math.abs(S - q.s); return q.type === 'layby' ? d < q.half + q.taper + pad && out < q.deep + 1 + pad : d < q.half + pad && out < q.deep + 6 + pad; }
  // how far out from our lane's centre the ground belongs to this station: at a turn, the inside of the corner ends on the line that halves it. Infinity elsewhere
  function reach(plan, S, sd) { const T = plan.tile(Math.floor(S / TILE)).turn; if (!T || T.dir !== sd) return Infinity; const u = Math.max(0, T.a - S, S - T.b); return RP.TURN.R + u - .4; }
  // past a corner's outside the ground runs on further, so a road that carries straight on is not cut short: the outer knots are this much further out
  function stretch(plan, S, sd) { const T = plan.tile(Math.floor(S / TILE)).turn; return !T || T.dir === sd ? 1 : 1 + 1.6 * smooth((16 - Math.max(0, T.a - S, S - T.b)) / 14); }
  // the turn in view as two straight roads, in the car's frame: a = where the old road's straight ends, b = where the new one's begins (p point, t direction, e edges as plan.section), dir, kind. null = none
  function corner(plan, A, dist, lane) {
    for (let k = Math.max(0, Math.floor((dist - 60) / TILE)); k <= Math.floor((dist + 347) / TILE); k++) { const T = plan.tile(k).turn; if (!T) continue; const leg = (S, at) => { const q = A.at(S - dist); return { S, p: q.p, t: q.t, e: plan.section(at, lane) }; }; return { ...T, a: leg(T.a, T.a - 1), b: leg(T.b, T.b + 1) }; } return null;
  }
  // is a point (car's frame) on the part of either road that the route does not follow, or in the crossing itself? pad = metres past its shoulder
  function onArm(c, x, y, pad) {
    if (!c) return false; const R = RP.TURN.R, f = (q) => { const dx = x - q.p[0], dy = y - q.p[1], u = dx * q.t[0] + dy * q.t[1], o = dy * q.t[0] - dx * q.t[1]; return { u, in_: o > q.e.right - q.e.shoulder - pad && o < q.e.left + q.e.shoulder + pad }; }, a = f(c.a), b = f(c.b);
    return a.in_ && a.u > -2 && (c.kind !== 'end' || a.u < R + 8) || b.in_ && b.u < 2 && (c.kind !== 'ahead' || b.u > -R - 8);
  }
  const LINES = { none: 0, two: 1, turn: 2, divided: 3, motorway: 4 };   // line styles, as the paint shader numbers them
  const knot = (i, m) => (i < 4 ? OUT[i] : OUT[3] + (OUT[i] - OUT[3]) * m);
  const WATER_DROP = { creek: 2.2, river: 5, large: 6 };
  // ROADCHAR (option roadWear, 12-26, Anya: tune the reflection per road surface; polish, ruts and deposits in the wheel tracks): what each kind of surface is like. TUNING values.
  // [dry roughness, dry streak weight, wet roughness scale, brightness against plain asphalt | polish in the wheel tracks, brightness change there, along the lane's middle (oil), water held there]
  const SURFACE = {
    fresh: [.32, .32, .85, .8, .15, .08, 0, .1],          // new asphalt: black binder still on the stones, worn off first where tyres run
    worn: [.5, .12, 1, 1, .6, -.06, -.05, .8],            // years of traffic: polished stones and shallow ruts
    old: [.6, .06, 1.25, 1.25, .5, -.1, -.12, 1],         // town streets: grey, rough, oil under waiting cars
    concrete: [.5, .08, 1.1, 2.4, .35, -.16, -.2, .1],    // hardly ruts; rubber darkens the tracks, oil the middle
    chip: [.75, .04, 1.5, 1.1, 1, -.35, 0, .5],           // stones pressed into tar: rough, with the tar risen dark and smooth in the tracks
  };
  const SURFACE_OF = { 'dense-highway': 'fresh', 'remote-highway': 'concrete', 'surface-2+2': 'worn', 'suburban-1+1': 'worn', 'two-lane': 'worn', street: 'old', backroad: 'chip' };
  // The surface goes with the age of everything on it (12-28, Anya: cracked roads have old lines, reflectors and signs; new ones only turn up on fresh paving). One number per stretch, RF.RoadPlan.upkeep's wear:
  // just resurfaced = new asphalt whatever the road; after that asphalt goes from fresh to worn to old, while concrete and chip seal stay what they are.
  function surfaceKind(plan, k) { const base = SURFACE_OF[plan.tile(k).road] || 'worn', w = RP.upkeep(plan, k * TILE, false).wear; return w < .06 ? 'fresh' : base === 'concrete' || base === 'chip' ? base : w < .2 ? 'fresh' : w < .65 ? 'worn' : 'old'; }
  function make(plan, lane) {
    const seed = plan.seed, cache = new Array(8192).fill(null);   // 12-25: a fixed table, one record per slot; a clash only means working that station out again
    // values that belong to a tile, blended over the 80 m each side of a tile edge
    const blend = (S, f) => { const k = Math.floor(S / TILE), u = S - k * TILE, a = f(plan.tile(k)); if (u < 80) return f(plan.tile(k - 1)) * (.5 - .5 * smooth(u / 80)) * (1) + a * (.5 + .5 * smooth(u / 80)); if (u > 120) { const w = .5 * smooth((u - 120) / 80); return a * (1 - w) + f(plan.tile(k + 1)) * w; } return a; };
    const event = (S) => { const t = plan.tile(Math.floor(S / TILE)); return t.event ? { ...t.event, u: S - t.s0, t } : null; };
    const open = (S, soft) => { const e = event(S); return e ? Math.min(smooth((e.u - e.a + soft) / soft), smooth((e.b + soft - e.u) / soft)) : 0; };   // 1 inside a structure, easing to 0 over soft metres outside it
    // 12-25: a record per station is made thousands of times a frame, so its functions are shared (made per record, they cost more than the sums)
    const lean = (q, v) => { if (!q.curvature || q.turn) return 0; const cl = q.sections[1][1], m = (TILE - cl) / 2; return -clamp(q.curvature * q.kmh * q.kmh / 127 * .4, -.06, .06) * smooth(Math.min((v - m + 30) / 40, (m + cl + 30 - v) / 40)); };   // banking runs in from 30 m before the bend
    class Row {
      constructor(S, sec, bank, crown, bump, event, t, k) { this.S = S; this.sec = sec; this.bank = bank; this.crown = crown; this.bump = bump; this.eR = sec.right - VERGE; this.eL = sec.left + VERGE; this.z = plan.z(S); this.event = event; this.t = t; this.k = k; this.sR = null; this.sL = null; }
      get R() { return this.sR || (this.sR = side(this, -1)); }
      get L() { return this.sL || (this.sL = side(this, 1)); }
    }
    function side(r, sd) {   // heights at the knots, relative to the road's height. Worked out only when asked for (12-23): a point on the road itself needs neither hillside, and the wet-road mirror search asks for thousands of those a frame
        const { S, t, k, event: e } = r;
        const n = (salt, cell) => noise(seed, salt + (sd > 0 ? 100 : 0), S / cell), amp = blend(S, (q) => RP.RELIEF[q.relief].side), steep = smooth((amp - 6) / 25);
        const lean = clamp((noise(seed, 7, S / 700) - .5) * 5, -1, 1) * sd, own = (n(3, 170) - .5) * 1.6, dirn = lean * (.45 + .55 * steep) + own * (1 - .6 * steep);   // in high ground one side climbs and the other falls; in low ground each side does its own thing
        const structure = open(S, 14), type = e && e.type, tunnel = type === 'tunnel' ? open(S, 22) : 0, drop = structure > 0 && !tunnel ? (type === 'viaduct' ? 24 : WATER_DROP[e.over] || 4) : 0;
        const wet = blend(S, (q) => (q.water !== 'none' && q.side === sd && !q.event ? 1 : 0)), wd = WATER_DROP[t.water] || 3;
        const out = OUT.map((d, i) => {
          const f = d / 75, face = Math.pow(f, .55 + .5 * n(20, 90)), ledge = (n(30 + i, 38) - .5) * amp * .22 * Math.min(1, d / 12), rough = (n(50 + i, 9) - .5) * Math.min(1.6, amp * .06) * Math.min(1, d / 7); let h = dirn * amp * face + ledge + rough; if (d === 0) h = 0;
          const cap = (.18 + 1.9 * steep) * d; h = clamp(h, -cap, cap);   // no wall beside a gentle road
          if (wet > 0) h = h * (1 - wet) + wet * (d <= 3 ? -.25 * d : -Math.min(wd, .75 + (d - 3) * .55));   // a bank down to the water, flat beyond
          if (drop) h = h * (1 - structure) - drop * structure * (d === 0 ? .02 : Math.min(1, d / 3)); if (tunnel) h = h * (1 - tunnel) + tunnel * (8 + 14 * Math.min(1, d / 19) + ledge) * (d === 0 ? 0 : 1);
          return h;
        });
        const j = RF.Junction && RF.Junction.at(plan, k), arm = j && j.sides.includes(sd) ? smooth((lane + 22 - Math.abs(S - j.s)) / 16) : 0; if (arm > 0) return { h: out.map((q) => q * (1 - arm)), wet: wet * (1 - arm), drop: 0 };   // a side road runs out level, the hillside eases down to it
        const q = siteAt(t); if (q && q.side === sd) { const w = smooth((q.half + (q.taper || 0) + 16 - Math.abs(S - q.s)) / 14); if (w > 0) return { h: out.map((v, i) => v * (1 - w * (1 - smooth((OUT[i] - q.flat) / 14)))), wet: 0, drop: 0 }; }
        if (t.turn) {   // level ground round the corner, at the corner's own height, so that both roads and all their sides meet
          const T = t.turn, u = Math.max(0, T.a - S, S - T.b), inner = T.dir === sd, w = inner ? smooth((88 - u) / 20) : smooth((40 - u) / 18), to = plan.z(T.s) - r.z;
          if (w > 0) return { h: out.map((v, i) => v * (1 - w) + w * to * Math.min(1, OUT[i] / 12)), wet: wet * (1 - w), drop: 0 };
        }
        return { h: out, wet, drop: drop * structure };
      }
    function row(S) {   // everything about station S that does not depend on the offset
      S = Math.round(S * 1e6) / 1e6; const slot = Math.floor(S * 1009) & 8191; let r = cache[slot]; if (r !== null && r.S === S) return r;   // keyed by the exact station: a coarser key made the answer depend on who asked first
      const t = plan.tile(Math.floor(S / TILE)), sec = plan.section(S, lane), u = S - t.s0, e = event(S);
      const k = Math.floor(S / TILE), bank = clamp(lean(plan.tile(k - 1), u + TILE) + lean(t, u) + lean(plan.tile(k + 1), u - TILE), -.06, .06),   // neighbours too: a bend near a tile's end banks past it, so left into right rolls over smoothly
        crown = sec.crown * (1 - Math.abs(bank) / .06);
      let bump = 0; if (t.bump) { const x = Math.abs(S - t.bump.s), L = t.bump.len / 2; bump = t.bump.table ? t.bump.h * smooth((L + 1.8 - x) / 1.8) : x < L ? t.bump.h * (1 - (x / L) * (x / L)) : 0; }
      r = new Row(S, sec, bank, crown, bump, e, t, k);
      cache[slot] = r; return r;
    }
    // the carriageway itself: camber falls away from the middle of each carriageway (one middle without a reserve, two with), unevenness in three lengths
    const strips = (o, x) => { const a = clamp(o, -9, 30) / 1.6, i = Math.floor(a), u = smooth(a - i); return noise(seed, 220 + i, x) * (1 - u) + noise(seed, 221 + i, x) * u; };   // each 1.6 m strip has its own ripple, eased into the next
    function road(r, off) {
      const s = r.sec, o = clamp(off, r.eR, r.eL), fall = (mid) => Math.abs(o - mid) - Math.abs(mid), one = s.split < 1 ? fall((s.right + s.left) / 2) : 0, two = s.split > 0 ? fall(off < (s.oursL + s.theirsR) / 2 ? (s.right + s.oursL) / 2 : (s.theirsR + s.left) / 2) : 0;   // one crown eases into two where the road divides
      let h = r.bank * o - r.crown * (one * (1 - s.split) + two * s.split); const S = r.S, q = s.rough;
      if (q) h += q * ((noise(seed, 201, S / 11 + 40 * noise(seed, 207, o / 9)) - .5) * 2 + (strips(o, S / 4.5) - .5) * .8) + s.back * .06 * (noise(seed, 205, S / 28) - .5) * o / 2;
      return h + r.bump * smooth((s.left + .3 - o) / .6) * smooth((o - s.right + .3) / .6);
    }
    function height(S, off) {
      const r = row(S), base = r.z + road(r, off), d = off > r.eL ? off - r.eL : off < r.eR ? r.eR - off : 0; if (!d) return base;
      const h = (off > 0 ? r.L : r.R).h; let i = 1; if (r.t.turn) { const m = stretch(plan, r.S, off > 0 ? 1 : -1); while (i < OUT.length - 1 && d > knot(i, m)) i++; const a = knot(i - 1, m); return base + h[i - 1] + (h[i] - h[i - 1]) * Math.min(1, (d - a) / (knot(i, m) - a)); }
      while (i < OUT.length - 1 && d > OUT[i]) i++; return base + h[i - 1] + (h[i] - h[i - 1]) * (d - OUT[i - 1]) / (OUT[i] - OUT[i - 1]);
    }
    // the ribbon's columns: hillside knots, verge, the road's own edges and middles (always the same count)
    function columns(S) { const r = row(S), s = r.sec, out = []; for (let i = OUT.length - 1; i >= 0; i--) out.push(r.eR - OUT[i]); out.push(s.right, 0, s.oursL, (s.oursL + s.theirsR) / 2, Math.max(s.theirsR, s.oursL), (s.theirsR + s.left) / 2, s.left); for (const d of OUT) out.push(r.eL + d);
      if (r.t.turn) { const n = OUT.length, a = stretch(plan, r.S, -1), b = stretch(plan, r.S, 1), lo = -reach(plan, r.S, -1), hi = reach(plan, r.S, 1); for (let i = 0; i < n; i++) { out[n - 1 - i] = r.eR - knot(i, a); out[out.length - n + i] = r.eL + knot(i, b); } for (let i = 0; i < out.length; i++) out[i] = Math.max(lo, Math.min(hi, out[i])); }
      return out; }
    // what the road shader needs at S: [right, oursL, theirsR, left], [line style, shoulder, water side (-1, 0, 1), metres to the nearest speed bump (99 = none)]
    function attrs(S) { const r = row(S), s = r.sec, t = plan.tile(Math.floor(S / TILE)); return [[s.right, s.oursL, s.theirsR, s.left], [LINES[s.lines], s.shoulder, r.event && r.event.over && r.L.drop > 1 ? 4 : (r.L.wet > .5 ? 1 : r.R.wet > .5 ? -1 : 0) * ({ creek: 1, river: 2, large: 3 }[t.water] || 0), t.junction && RF.Junction ? junctionCode(t, S) : t.piece === 'crossing' ? 1000 - Math.min(99, Math.abs(S - t.s0 - 100)) : t.bump ? clamp(S - t.bump.s, -99, 99) : 99]]; }
    // the junction for the shader, in the speed-bump channel: 3000 both arms, 4000 right only, 5000 left only, +3000 with signals; plus metres past the middle
    function junctionCode(t, S) { const j = RF.Junction.at(plan, t.k); return 3000 + (j.sides.length > 1 ? 0 : j.sides[0] < 0 ? 1000 : 2000) + (j.signal ? 3000 : 0) + clamp(S - j.s, -99, 99); }
    // the surface at S: its class's own, eased over the first 12 m of a tile where the class changes
    function surfaceAt(S) { const k = Math.floor(S / TILE), b = SURFACE[surfaceKind(plan, k)], a = SURFACE[surfaceKind(plan, Math.max(0, k - 1))], u = (S - k * TILE) / 12; if (a === b || u >= 1) return b; const w = smooth(u); return a.map((v, i) => v + (b[i] - v) * w); }
    // for the shader: metres past the middle of a layby or fuel stop, and which: 1 layby, 2 fuel stop, + = on the left. 0 = none
    function site(S) { const q = siteAt(plan.tile(Math.floor(S / TILE))); return q ? [Math.min(99, Math.abs(S - q.s)), (q.type === 'fuel' ? 2 : 1) * q.side] : [99, 0]; }
    const town = (S) => { const q = plan.tile(Math.floor(S / TILE)).settlement; return q === 'city' || q === 'suburb'; };
    return { site, reach: (S, sd) => reach(plan, S, sd), town, plan, lane, height, columns, attrs, surfaceAt, row, cols: OUT.length * 2 + 7, bank: (S) => row(S).bank, clear: () => cache.fill(null) };
  }
  RF.RoadGround = { LINES, corner, onArm, SITE, siteAt, onSite, make, SURFACE, SURFACE_OF, surfaceKind, OUT, VERGE };
  if (typeof module === 'object' && module && module.exports) module.exports = RF.RoadGround;
})(typeof globalThis !== 'undefined' ? globalThis : this);
