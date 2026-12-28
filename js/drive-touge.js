/* TG prototype: road distance s is horizontal station (metres), off is left of our lane. No optical-scene fields. */
(function (root) {
  'use strict';
  const RF = root.RF, D = RF.Drive, PERIOD = 1600;
  // Deliberate tuning, NOT an AASHTO design: parabolic curves L=160/200 m, K=L/grade-change-in-percent.
  const curves = [[80, 240, .08, -.08], [400, 560, -.08, .08], [880, 1080, .08, -.10], [1280, 1480, -.10, .08]];
  function localProfile(s) {
    let x = 0, z = 0, g = .08;
    for (const [a, b, g0, g1] of curves) {
      if (s < a) return { z: z + g * (s - x), grade: g };
      z += g * (a - x);
      const u = Math.min(s, b) - a, rate = (g1 - g0) / (b - a);
      if (s <= b) return { z: z + g0 * u + rate * u * u / 2, grade: g0 + rate * u };
      z += (g0 + g1) * (b - a) / 2; x = b; g = g1;
    }
    return { z: z + g * (s - x), grade: g };
  }
  // The endless road (12-23, option freeRoad): with a plan set, the pass pipeline draws that road instead of the 1.6 km lap. null = the pass, unchanged.
  let PLAN = null, GROUND = null;
  function usePlan(want) {   // want: null | { seed, settings, dist, lane, us }; called before each frame's route. New settings re-plan only what is past the view.
    if (!want) { PLAN = GROUND = null; return null; } const key = String(want.settings || ''), us = !!want.us;
    if (!PLAN || PLAN.seed !== (want.seed | 0) || PLAN.us !== us || want.log && JSON.stringify(PLAN.log) !== JSON.stringify(want.log)) { const log = want.log && want.log.length ? want.log : [[key, 0]]; PLAN = RF.RoadPlan.make(want.seed, log[0][0], us); for (const [q, from] of log.slice(1)) PLAN.reroll(q, from); PLAN.log = log.slice(); PLAN.key = log[log.length - 1][0]; GROUND = null; } if (PLAN.key !== key) { const from = RF.RoadPlan.rerollFrom(want.dist || 0); PLAN.reroll(key, from); PLAN.log.push([key, from]); PLAN.key = key; if (GROUND) GROUND.clear(); }
    if (!GROUND || GROUND.lane !== want.lane) GROUND = RF.RoadGround.make(PLAN, want.lane); return PLAN;
  }
  // Our car's body on its springs (option suspension, js/drive-suspension.js): null = the car is fixed to the road, as before. Only used at the exact station it was made for.
  let BODY = null; const useBody = (b) => { BODY = b || null; }, bodyAt = (dist, A) => (BODY && BODY.dist === dist && (!A || !A.heightFn || A.ground) ? BODY : null);
  const bodyRoad = (lane) => ({ height: (S, off) => (PLAN ? GROUND.height(S, off) : terrain(S, off, lane)), sections: (a, b) => { const out = []; for (let k = Math.floor(a / 200); k <= Math.floor(b / 200); k++) out.push(...RF.DriveAnim.curveSections(tile(0, k))); return out; } });
  function profile(s) { if (PLAN) return { z: PLAN.z(s), grade: PLAN.grade(s) }; const lap = Math.floor(s / PERIOD), q = localProfile(s - lap * PERIOD); return { z: q.z + lap * localProfile(PERIOD).z, grade: q.grade }; }
  const kinds = ['straight', 'straight', 'straight', '30L', '150R', 'straight', '40R', '250L'];
  function tile(seed, k) {
    if (PLAN) return PLAN.tile(k);
    const kind = kinds[((k % kinds.length) + kinds.length) % kinds.length];
    return { k, s0: k * 200, kind, curvature: /[RL]$/.test(kind) ? (kind.endsWith('L') ? 1 : -1) / parseInt(kind, 10) : 0, side: -1, phase: 0 };
  }
  function bank(s) {
    if (PLAN) return GROUND.bank(s);
    const k = Math.floor(s / 200), q = tile(0, k), u = s - k * 200;
    // Superelevation runs in/out before/after the circular portion; positive = left edge raised.
    const fade = Math.max(0, Math.min(1, (u - 15) / 35, (185 - u) / 35));
    return -Math.sign(q.curvature) * .06 * fade * fade * (3 - 2 * fade);
  }
  // ---------- curve warning sign planner (meshSigns, 12-02). The rules and where each number comes from: experiments/halo-perf/sign-rules.md.
  // signPlan(postedMph, region) -> { posted, unit, bends, items } over one PERIOD in station s (the bends of tiles 0..7), direction of travel only;
  //   item: { s, side: 'right' | 'outside', kind: 'sign' | 'chevron', key, plate, dir, bend }   (dir 1 = left bend, -1 = right)
  // US = MUTCD 11th ed: Table 2C-4 (devices by speed differential), 2C.07 (which sign), 2C-3 (advance distance), 2C-5 (chevron spacing),
  // 2C-6 (plaque); advisory speed by the 2C.59 ball-bank criteria through TTI 0-5439-1's ball-bank / friction relation.
  // EU = Germany: StVO 40 (150 to 250 m before), VwV zu Zeichen 103/105 and zu Richtungstafeln (boards first, the sign only on top of them).
  // The VwV gives no numbers, so the km/h gaps below are DEFAULTS (Anya 12-02: fill in, revisit later).
  // The sim's own speed (drive-anim speedLimit) is NOT tied to any of this: the car can and does break these limits.
  const MPH = 0.44704, FT = 0.3048, GRAV = 9.81, BANK = .06;
  const fDemand = (mph) => mph <= 20 ? .258 : mph <= 30 ? .226 : .194;   // 16 / 14 / 12 deg ball-bank as side friction demand (sign-rules.md)
  // largest speed (a multiple of step, mph or km/h) at or below posted that the bend allows; null = no reduction needed
  function advisory(R, posted, step, toMph) {
    for (let v = Math.floor(posted / step) * step; v >= step; v -= step) if (v * toMph * MPH <= Math.sqrt(GRAV * R * (BANK + fDemand(v * toMph)))) return v >= posted ? null : v;
    return step;
  }
  // MUTCD Table 2C-3 Condition B (ft): rows by posted mph, columns advisory 0, 10, 20 ...; 0 = N/A (footnote 5: up to 100 ft before the bend; we use 100)
  const ADVANCE = { 20: [115, 0], 25: [155, 0, 0], 30: [200, 0, 0], 35: [250, 0, 0, 0], 40: [305, 100, 100, 0], 45: [360, 125, 100, 100, 0], 50: [425, 200, 175, 125, 100],
    55: [495, 275, 225, 200, 125, 0], 60: [570, 350, 325, 275, 200, 100], 65: [645, 450, 400, 350, 275, 200, 100], 70: [730, 525, 500, 450, 375, 275, 150],
    75: [820, 625, 600, 550, 475, 375, 250, 100], 80: [910, 725, 700, 625, 550, 450, 350, 200], 85: [1010, 825, 800, 750, 675, 575, 450, 300, 150] };
  function advanceFt(posted, adv) { const rows = Object.keys(ADVANCE).map(Number).filter((r) => r <= posted), row = ADVANCE[rows.length ? Math.max(...rows) : 20]; return row[Math.min(row.length - 1, Math.floor(adv / 10))] || 100; }
  const chevronFt = (Rft) => Rft < 200 ? 40 : Rft <= 400 ? 80 : Rft <= 700 ? 120 : Rft <= 1250 ? 160 : 200;   // Table 2C-5, by radius
  const REVERSE_M = 600 * FT;   // 2C.07: bends less than 600 ft apart share one sign (also the EU Doppelkurve default)
  function bendsOf() {
    const out = [];
    for (let k = 0; k < PERIOD / 200; k++) { const q = tile(0, k); if (q.curvature) out.push({ s0: k * 200 + 50, s1: k * 200 + 150, dir: Math.sign(q.curvature), R: 1 / Math.abs(q.curvature), turn: 100 * Math.abs(q.curvature) * 180 / Math.PI }); }
    return out;
  }
  // signed bends grouped into runs: consecutive (wrapping round the period) bends less than REVERSE_M apart
  function runs(list) {
    if (!list.length) return [];
    const gap = (a, b) => ((b.s0 - a.s1) % PERIOD + PERIOD) % PERIOD, out = [];
    const start = list.findIndex((b, i) => gap(list[(i - 1 + list.length) % list.length], b) >= REVERSE_M); if (start < 0) return [list];
    let cur = [];
    for (let n = 0; n < list.length; n++) { const b = list[(start + n) % list.length]; if (cur.length && gap(cur[cur.length - 1], b) >= REVERSE_M) { out.push(cur); cur = []; } cur.push(b); }
    out.push(cur); return out;
  }
  const planCache = new Map();
  function signPlan(postedMph = 45, region = 'us') {
    const id = postedMph + region; if (planCache.has(id)) return planCache.get(id);
    const eu = region === 'eu', posted = eu ? Math.floor(postedMph * 1.609344 / 10) * 10 : postedMph, step = eu ? 10 : 5, toMph = eu ? 1 / 1.609344 : 1, items = [];
    const bends = bendsOf().map((b, i) => { const adv = advisory(b.R, posted, step, toMph); return { ...b, i, adv, diff: adv === null ? 0 : posted - adv }; });
    const LRof = (b) => b.dir > 0 ? 'L' : 'R';
    for (const b of bends) {   // chevrons: US Table 2C-4 at 20 mph or more (2C.07 para 9: also with a hairpin sign); EU default 30 km/h or more. Outside of the bend, from its start.
      if (!(eu ? b.diff >= 30 : b.diff >= 20 || b.turn >= 135 && b.diff >= 10)) continue;
      const sp = chevronFt(b.R / FT) * FT;
      for (let s = b.s0; s <= b.s1 + 1e-6; s += sp) items.push({ s, side: 'outside', kind: 'chevron', key: (eu ? 'de-625-' : 'w-chev-') + LRof(b), plate: null, dir: b.dir, bend: b.i });
    }
    const sign = (b, key, adv) => {
      const lead = eu ? 150 : advanceFt(posted, adv) * FT;   // StVO 40: 150 to 250 m (we use 150); MUTCD Table 2C-3
      const plate = eu ? 'de-274-' + adv : (posted - adv >= 10 ? 'w-plate-' + adv : null);   // Table 2C-6: recommended at 10, required at 15; EU: a binding 274 limit (default)
      items.push({ s: ((b.s0 - lead) % PERIOD + PERIOD) % PERIOD, side: 'right', kind: 'sign', key, plate, dir: b.dir, bend: b.i });
    };
    const single = (b) => eu ? 'de-103-' + LRof(b) : b.turn >= 135 ? 'w-hairpin-' + LRof(b) : (b.adv <= 30 ? 'w-turn-' : 'w-curve-') + LRof(b);   // 2C.07: turn at 30 mph or less; hairpin at 135 deg or more
    // advance signs: US differential 10 mph or more (5 mph: the pass has markings, Chart B); EU default 40 km/h or more (the sign only where the boards are not enough)
    for (const run of runs(bends.filter((b) => eu ? b.diff >= 40 : b.diff >= 10))) {
      const b = run[0], adv = Math.min(...run.map((q) => q.adv));
      if (run.length === 1) sign(b, single(b), b.adv);
      else if (eu) sign(b, 'de-105-' + LRof(b), adv);   // VwV: two or more dangerous bends: Doppelkurve (more than two: + a length plate, not drawn)
      else if (run.length >= 3) sign(b, 'w-winding-' + LRof(b), adv);   // 2C.07 para 5
      else if (run[1].dir !== b.dir) sign(b, (adv <= 30 ? 'w-rturn-' : 'w-rcurve-') + LRof(b), adv);   // 2C.07 para 3
      else for (const q of run) sign(q, single(q), q.adv);   // two the same way: each its own sign
    }
    const out = { posted, unit: eu ? 'km/h' : 'mph', bends, items: items.sort((a, b) => a.s - b.s) };
    planCache.set(id, out); return out;
  }
  // ---------- delineator planner (meshDelineators, 12-02). Rules and sources: experiments/halo-perf/sign-rules.md, "Delineators".
  // delineatorPlan(region) -> { region, tangent, bends, stations } over one PERIOD; station { s, bend } (bend = index into bends while inside one, else null).
  // The same stations serve both sides (left posts, and the reflectors on the guardrail). US = MUTCD 3G.04 + Table 3G-1: in a bend S = 3 sqrt(R - 50) ft
  // (20 to 300 ft); leaving and approaching a bend the gaps are 2S, 3S, 6S; straights 200 ft (the dense end of 200-530 ft, 3G.04 para 7 allows closer with
  // continuous delineation). EU = DEFAULTS, not German sources: 50 m on straights (Swiss VSS practice, Thurgau 241.402), bends from the Swiss radius table
  // (second-hand, unverified), the same 2S / 3S / 6S lead.
  const SWISS_DELIN = [[25, 3], [50, 5], [75, 7], [100, 10], [200, 15], [300, 20], [400, 30], [500, 40], [600, 50]];   // radius m -> spacing m (DEFAULT, unverified)
  function curveSpacing(R, eu) {
    if (!eu) return Math.min(300, Math.max(20, 3 * Math.sqrt(Math.max(0, R / FT - 50)))) * FT;
    const T = SWISS_DELIN, i = T.findIndex(([r]) => r >= R); if (i < 0) return T[T.length - 1][1]; if (i === 0) return T[0][1];
    const [r0, a] = T[i - 1], [r1, b] = T[i]; return a + (b - a) * (R - r0) / (r1 - r0);
  }
  const delinCache = new Map();
  function delineatorPlan(region = 'us') {
    if (delinCache.has(region)) return delinCache.get(region);
    const eu = region === 'eu', T = eu ? 50 : 200 * FT, LEAD = [2, 3, 6];
    const bends = bendsOf().map((b, i) => ({ ...b, i, S: Math.min(T, curveSpacing(b.R, eu)) })), st = [];
    for (const b of bends) { const n = Math.max(1, Math.round((b.s1 - b.s0) / b.S)); for (let k = 0; k <= n; k++) st.push({ s: b.s0 + (b.s1 - b.s0) * k / n, bend: b.i }); }
    // each gap between a bend's end and the next bend's start (wrapping): the lead-out of one and the lead-in of the other meet at the middle, then the straight is filled
    for (let j = 0; j < bends.length; j++) {
      const A = bends[j], B = bends[(j + 1) % bends.length], a = A.s1, b = B.s0 + (B.s0 <= A.s1 ? PERIOD : 0), mid = (a + b) / 2, seq = [a];
      // each bend keeps its first lead station (2S) whatever the gap, so it is always announced from both directions; the later ones split at the middle
      let s = a; LEAD.forEach((m, k) => { s += Math.min(T, m * A.S); if (s < mid || k === 0 && s < b - Math.min(T, 2 * B.S)) seq.push(s); });
      const ins = []; s = b; LEAD.forEach((m, k) => { s -= Math.min(T, m * B.S); if (s >= mid || k === 0 && s > a + Math.min(T, 2 * A.S)) ins.push(s); });
      seq.push(...ins.reverse(), b);
      for (let k = 0; k + 1 < seq.length; k++) { const g = seq[k + 1] - seq[k], n = Math.ceil(g / T - 1e-9); for (let q = 1; q < n; q++) st.push({ s: (seq[k] + g * q / n) % PERIOD, bend: null }); if (k > 0) st.push({ s: seq[k] % PERIOD, bend: null }); }
    }
    const out = { region, tangent: T, bends, stations: st.sort((x, y) => x.s - y.s) };
    delinCache.set(region, out); return out;
  }
  function terrain(s, off, lane) {
    const z = profile(s).z + bank(s) * off, right = -lane / 2 - 2.2, left = 1.5 * lane + 2.2;
    return z + (off < right ? Math.max(-32, (off - right) * 3) : off > left ? Math.min(32, (off - left) * .9) : 0);
  }
  // ---------- PROTOTYPE terrainDetail (proto/mesh-trees, 12-03; Anya: rocky uphill with shrubs, grass and trees where flatter, rock face where steeper;
  // shallower stretches downhill that can hold greenery; stretches where the flat roadside runs on past the rail, the downhill ones as overlooks with the rail
  // bumped out). Off: terrain() above, untouched. Each side beyond the flat strip is a piecewise-linear profile (distance out -> height) with 5 inner knots
  // whose places and heights drift along the road (smooth seeded noise, periodic in the 1600 m lap, so the lap seam has no step). Linear between knots on
  // purpose: the ribbon (drive-touge-three.js) puts a column on each side of every knot, so the drawn ground is the function itself, and trees, posts and
  // poles that read A.height sit on what is drawn. All shape numbers are TUNING values (look), not survey data.
  const TD_LOOK = 300;   // how far along the road (x 2 m) to look for another leg beside this one: the legs at 460 and 900 m are 440 m apart
  const TD_FAR = 75, TD_N = 5, TD_EDGE = 2.2;   // the ribbon's outer column (as the plain terrain); inner knots per side; flat strip past the lane edge (as terrain())
  // wide verges: [side (1 = uphill, left; -1 = downhill, right), start, end (lap metres), extra width]. Straight tiles only (0-600, 1000-1200): clear of the
  // inside-of-curve clamp and the bends' chevrons. Ramps in and out over TD_RAMP (the downhill rail flares out along the same curve).
  const TD_WIDE = [[1, 40, 175, 10], [-1, 425, 570, 9], [1, 1020, 1100, 7], [-1, 1090, 1185, 6]], TD_RAMP = 35;
  const tdHash = (i, salt) => { let h = Math.imul((i | 0) ^ Math.imul(salt | 0, 0x9e3779b1), 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  const tdMod = (S) => ((S % PERIOD) + PERIOD) % PERIOD;
  function tdNoise1(S, cell, salt) { const n = Math.max(1, Math.round(PERIOD / cell)), x = tdMod(S) * n / PERIOD, i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return tdHash(i % n, salt) * (1 - u) + tdHash((i + 1) % n, salt) * u; }
  const tdN = (S, salt) => .65 * tdNoise1(S, 140, salt) + .35 * tdNoise1(S, 45, salt + 101);   // [0, 1], features ~50-150 m long (rows are 2 m apart)
  const tdSmooth = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  function tdWide(S, side) { const u = tdMod(S); let w = 0; for (const [sd, a, b, W] of TD_WIDE) if (sd === side) w = Math.max(w, W * Math.min(tdSmooth((u - a) / TD_RAMP), tdSmooth((b - u) / TD_RAMP))); return w; }
  function tdAt(d, h, x) { if (x <= d[0]) return h[0]; for (let i = 1; i < d.length; i++) if (x <= d[i]) return h[i - 1] + (h[i] - h[i - 1]) * (x - d[i - 1]) / (d[i] - d[i - 1]); const n = d.length - 1; return h[n] + (h[n] - h[n - 1]) / (d[n] - d[n - 1]) * (x - d[n]); }
  // one side's knots: d (metres out past the flat strip's edge), h (metres up from the road plane; downhill side negative). d[0] = 0, then TD_N inner knots, then
  // the outer end at room (the ribbon's last column).
  function tdSide(S, side, room) {
    const N = (k) => tdN(S, (side > 0 ? 10 : 40) + k), d = [0], h = [0];
    const push = (dd, hh) => { d.push(d[d.length - 1] + Math.max(.5, dd)); h.push(hh); };
    if (side > 0) {   // uphill: lower face, bench, upper face, bench, top slope (a gentle rise to the end after it)
      const j1 = tdNoise1(S, 22, 61) - .5, j2 = tdNoise1(S, 19, 67) - .5;   // jag: ~20 m roughness on the rock faces (shorter broke the 2 m rows: the drawn ground strayed 2 m from the function)
      const m1 = Math.max(.4, .45 + 2.5 * Math.pow(N(1), 1.3) + .8 * j1), H1 = 2.5 + 7 * N(2) + j2, w1 = 1 + 11 * N(3) * N(3), m2 = Math.max(.35, .35 + 2.2 * N(4) + .8 * j2), H2 = 5 + 13 * N(5) + 1.5 * j1, w2 = 2 + 10 * Math.pow(N(6), 1.5), m3 = .3 + .7 * N(7), L3 = 8 + 10 * N(8);
      push(H1 / m1, H1); push(w1, H1 + .08 * w1); const a = h[2]; push(H2 / m2, a + H2); push(w2, a + H2 + .12 * w2); push(L3, h[4] + m3 * L3);
    } else {   // downhill: a near slope (steep, or a shallow shelf on the shallow stretches) in two pieces, the drop with a ledge partway, then the floor
      const sh = tdSmooth((N(1) - .42) / .3), m1 = 2.8 + (.3 - 2.8) * sh, L1 = 1.5 + (6 + 16 * N(2)) * sh, lip = .35 + .3 * N(3), m2 = 2.2 + 1.2 * N(4), Hd = 30 + 8 * N(5), led = .5 + 3.5 * N(6) * N(6);
      push(L1 * lip, -m1 * L1 * lip * (.8 + .4 * N(7))); push(L1 * (1 - lip), -m1 * L1); const top = -h[2], half = top + (Hd - top) * (.35 + .3 * N(8));
      push((half - top) / m2, -half); push(led, -half - .3 * led); push((Hd - half - .3 * led) / m2, -Hd);
    }
    const last = d[TD_N], end = Math.max(last + .5, room);
    d.push(end); h.push(h[TD_N] + (side > 0 ? .15 : -.08) * (end - last));
    if (d[TD_N] > room - .5) for (let i = 1; i <= TD_N; i++) { const cap = room - .5 - (TD_N - i) * .3; if (d[i] > cap) { h[i] = tdAt(d, h, cap); d[i] = cap; } }   // a wide verge or a curve pushes the knots past the end: pack them under it (still increasing)
    if (d[TD_N + 1] <= d[TD_N]) d[TD_N + 1] = d[TD_N] + .3;
    return { d, h };
  }
  // the profile at station S (absolute), both sides; edge = the offset where the flat strip ends. Memo: A.surface asks for the same few stations many times a row.
  const tdMemo = new Array(16).fill(null); let tdNext = 0;   // a ring of the last 16 stations (a row asks for 3: s and s +- 5 cm)
  function tdProfile(S, lane) {
    for (let i = 0; i < 16; i++) { const q = tdMemo[i]; if (q && q.S === S && q.lane === lane) return q; }
    const eL = 1.5 * lane + TD_EDGE + tdWide(S, 1), eR = -lane / 2 - TD_EDGE - tdWide(S, -1);
    const rL = tdReach(S, 1), rR = tdReach(S, -1), bk = bank(S);
    const out = { S, lane, L: { edge: eL, ...tdMeet(tdTrim(tdSide(S, 1, rL - eL), rL - eL), S, 1, bk * rL) }, R: { edge: eR, ...tdMeet(tdTrim(tdSide(S, -1, rR + eR), rR + eR), S, -1, -bk * rR) } };
    tdMemo[tdNext] = out; tdNext = (tdNext + 1) % 16; return out;
  }
  function terrainDetail(s, off, lane) {
    const z = profile(s).z + bank(s) * off, P = tdProfile(s, lane);
    return z + (off > P.L.edge ? tdAt(P.L.d, P.L.h, off - P.L.edge) : off < P.R.edge ? tdAt(P.R.d, P.R.h, P.R.edge - off) : 0);
  }
  // the ribbon's columns at station S (increasing offset; always the same count): a crease pair round each knot, 12 cm apart (so each face's own slope reaches
  // its vertices, as the plain ribbon's edge pair does), the edge pair, and the plain ribbon's road columns.
  // tdReach (12-23, the grey-green sheet in the sky at 440 m): how far a bank may reach from station S on one side before the ground belongs to another part of the
  // road. At a hairpin the legs are closer than TD_FAR, so the upper leg's bank hung over the lower one. Worked out once per 2 m of the lap from the plan view.
  let tdReachMemo = null, tdSeamMemo = null;
  // tdSeam (12-26, the striped curtain at 560 m: the two legs' banks met up to 36 m apart in height): the ground's height where the bank from S ends against another
  // part of the road, over the road at S, as [height, weight, how much of the bank's own shape is kept]. It is worked out from the PLACE alone (the stretches of road
  // nearest to it, weighted by nearness), so both legs get the same height there. Legs at one level keep their hill or hollow between them; far apart in height, the ground runs from one to the other.
  const tdTrim = (P, room) => { const n = TD_N + 1; if (P.d[n] > room) { P.h[n] = tdAt(P.d, P.h, room); P.d[n] = room; } return P; };   // tdSide packs its knots under the end, its last one can still lie past it
  function tdSeam(S, side) {
    if (!tdSeamMemo) {
      tdReach(S, side); const { X, Y, H } = tdReachMemo.plan, N = PERIOD / 2; tdSeamMemo = {};
      const own = {}; for (const sd of [1, -1]) own[sd] = Float64Array.from({ length: N }, (_, q) => { const room = tdReach(q * 2, sd) - (sd > 0 ? 7.45 : 3.95) - tdWide(q * 2, sd); return tdTrim(tdSide(q * 2, sd, room), room).h[TD_N + 1]; });   // the bank's own end height, at a 3.5 m lane
      for (const sd of [1, -1]) { const M = tdSeamMemo[sd] = new Array(N);
        for (let q = 0; q < N; q++) { const o = tdReach(q * 2, sd);
          const i = q + N, x = X[i] - Math.sin(H[i]) * o * sd, y = Y[i] + Math.cos(H[i]) * o * sd, z0 = profile(i * 2).z; let best = Infinity, other = Infinity;
          for (let j = i - TD_LOOK; j <= i + TD_LOOK; j++) { const d = Math.hypot(X[j] - x, Y[j] - y); if (d < best) best = d; if (Math.abs(j - i) > 8 && d < other) other = d; }
          let w = 0, z = 0, z2 = 0, b = 0;
          for (let j = i - TD_LOOK; j <= i + TD_LOOK; j++) { const d = Math.hypot(X[j] - x, Y[j] - y) - best; if (d > 9) continue; const g = Math.exp(-(d / 3) * (d / 3)), h = profile(j * 2).z - z0; w += g; z += g * h; z2 += g * h * h; b += g * own[sd][j % N]; }
          z /= w; b /= w; const gap = 2 * Math.sqrt(Math.max(0, z2 / w - z * z)), level = sd > 0 ? 1 - tdSmooth(gap / 15) : 1;
          M[q] = [z + b * level, 1 - tdSmooth((other - o) / 25), .35 + .65 * level]; }
        if (sd > 0) for (let r = 0; r < 2; r++) for (const dir of [1, -1]) for (let n = 0; n < N; n++) { const q = dir > 0 ? n : N - 1 - n, p = M[(q + N - dir) % N], m = M[q]; m[0] = Math.min(m[0], p[0] + 1.2); m[2] = Math.min(m[2], p[2] + .03); } }   // where the legs part the hill comes back at 31 degrees along the road, not as a cliff
    }
    const u = tdMod(S) / 2, a = Math.floor(u), M = tdSeamMemo[side], N = M.length, p = M[a % N], n = M[(a + 1) % N], f = u - a, w = p[1] + (n[1] - p[1]) * f;
    if (!(w > 0)) return null; if (!p[1]) return [n[0], w, n[2]]; if (!n[1]) return [p[0], w, p[2]];
    return [p[0] + (n[0] - p[0]) * f, w, p[2] + (n[2] - p[2]) * f];
  }
  // a side's knots turned to end at the seam's height: the straight line to it plus the profile's own shape about its own straight line (the knots stay where they are)
  function tdMeet(P, S, side, tilt) {
    const q = tdSeam(S, side); if (!q) return P;
    const n = TD_N + 1, D = P.d[n], end = P.h[n]; return { d: P.d, h: P.h.map((h, i) => { const u = P.d[i] / D; return h + (((q[0] - tilt) * u + q[2] * (h - end * u)) - h) * q[1]; }) };
  }
  function tdReach(S, side) {
    if (!tdReachMemo) {
      const N = PERIOD / 2, n = N * 3, X = new Float64Array(n), Y = new Float64Array(n), H = new Float64Array(n);
      for (let i = 1; i < n; i++) { const k = RF.Touge.curvature((i * 2 - 1) % PERIOD), h = H[i - 1] + k; X[i] = X[i - 1] + 2 * Math.cos(h); Y[i] = Y[i - 1] + 2 * Math.sin(h); H[i] = H[i - 1] + 2 * k; }
      tdReachMemo = { 1: new Float64Array(N), '-1': new Float64Array(N), plan: { X, Y, H } };
      for (const sd of [1, -1]) for (let q = 0; q < N; q++) { const i = q + N; let lim = TD_FAR;
        const taken = (o) => { const x = X[i] - Math.sin(H[i]) * o * sd, y = Y[i] + Math.cos(H[i]) * o * sd; for (let j = i - TD_LOOK; j <= i + TD_LOOK; j++) if (Math.hypot(X[j] - x, Y[j] - y) < o - .1) return true; return false; };
        for (let o = 12; o < TD_FAR; o += 1) if (taken(o)) { let a = o - 1, b = o; for (let n = 0; n < 5; n++) { const m = (a + b) / 2; if (taken(m)) b = m; else a = m; } lim = a; break; }   // to the exact middle: both legs' banks end at the same line
        tdReachMemo[sd][q] = lim; }
      for (const sd of [1, -1]) { const M = tdReachMemo[sd]; for (let r = 0; r < 2; r++) { for (let q = 0; q < N; q++) M[q] = Math.min(M[q], M[(q + N - 1) % N] + 3); for (let q = N - 1; q >= 0; q--) M[q] = Math.min(M[q], M[(q + 1) % N] + 3); } }   // widen gradually: 1.5 m out per metre along
    }
    const u = tdMod(S) / 2, a = Math.floor(u), M = tdReachMemo[side], N = M.length; return M[a % N] + (M[(a + 1) % N] - M[a % N]) * (u - a);
  }
  function tdColumns(S, lane) {
    const P = tdProfile(S, lane), R = [], L = [];
    for (let i = TD_N; i >= 1; i--) R.push(P.R.edge - P.R.d[i] - .06, P.R.edge - P.R.d[i] + .06);
    for (let i = 1; i <= TD_N; i++) L.push(P.L.edge + P.L.d[i] - .06, P.L.edge + P.L.d[i] + .06);
    const r = -tdReach(S, -1), l = tdReach(S, 1);
    return [-TD_FAR, ...R, P.R.edge - .1, P.R.edge, -lane / 2, 0, 1.5 * lane, P.L.edge, P.L.edge + .1, ...L, TD_FAR].map((o) => Math.max(r, Math.min(l, o)));
  }
  // what grows where: the pieces of one side's profile flatter than maxSlope (rise over run) and at least minLen long, as [d0, d1, slope]
  function tdFlats(S, lane, side, maxSlope = .45, minLen = 1.5) {
    const P = tdProfile(S, lane)[side > 0 ? 'L' : 'R'], out = [];
    for (let i = 1; i < P.d.length; i++) { const len = P.d[i] - P.d[i - 1], m = (P.h[i] - P.h[i - 1]) / len; if (len >= minLen && Math.abs(m) < maxSlope) out.push([P.d[i - 1], P.d[i], m]); }
    return { edge: P.edge, wide: tdWide(S, side), pieces: out, P };
  }
  // elevate(A, ...): attach the 3D surface (height/grade/bank/normals) to ANY route A — the pass's own tile route,
  // a tile road (endless biomes), or a flat scene's arc. elevated=false gives height 0 everywhere (flat scenes through
  // the same pipeline, per Anya 10-30: the touge route pipeline for all scenes, legacy flat fallback when off/CPU).
  function elevate(A, dist, lane, elevated, heightFn, detail) {   // detail: PROTOTYPE terrainDetail (the pass terrain only; a preset's heightFn wins)
    const body = elevated && (!heightFn || GROUND && heightFn === GROUND.height) ? bodyAt(dist) : null, z0 = (heightFn ? heightFn(dist, 0) : profile(dist).z) + (body ? body.lift : 0), ground = detail && !heightFn ? terrainDetail : terrain;
    A.touge = !!elevated; A.dist = dist; A.zAbs = z0;   /* the height all of this frame's heights are measured from */ A.lane = lane; A.heightFn = heightFn || null; A.terrainDetail = !!(elevated && detail && !heightFn);
    A.height = (s, off = 0) => !elevated ? 0 : heightFn ? heightFn(s + dist, off) - z0 : ground(s + dist, off, lane) - z0;   // heightFn: a scene/tile preset's own elevation (rolling hills, forested pass)
    A.surface = (s, off = 0, height = 0) => {
      const q = A.at(s, off), z = A.height(s, off), eps = .05;
      const g = (A.height(s + eps, off) - A.height(s - eps, off)) / (2 * eps), b = (A.height(s, off + eps) - A.height(s, off - eps)) / (2 * eps);
      const n = [-g * q.t[0] + b * q.t[1], -g * q.t[1] - b * q.t[0], 1], L = Math.hypot(...n);
      return { p: [q.p[0], q.p[1], z + height], t: [q.t[0], q.t[1], g], normal: n.map(v => v / L), grade: g, bank: b };
    };
    return A;
  }
  // metres past the outer edge of the shoulder at route point (s, off) (negative = on the road). A plain pass has two lanes and no planned section: lane edges and a 1.2 m shoulder.
  function pastShoulder(A, s, off) {
    const e = A.ground ? A.ground.row(A.dist + s).sec : { right: -A.lane / 2, left: 1.5 * A.lane, shoulder: 1.2 };
    return Math.max(off - e.left, e.right - off) - e.shoulder;
  }
  function route(dist, lane, elevated = true, detail = false) {
    if (PLAN) { const A = elevate(RF.DriveAnim.tileRoute(0, dist, false, tile), dist, lane, elevated, GROUND.height, false); A.ground = GROUND; return A; }
    return elevate(RF.DriveAnim.tileRoute(0, dist, false, tile), dist, lane, elevated, undefined, detail);
  }
  // Spatial smoothing across a 2.8 m wheelbase: deterministic when seeking and identical at any frame rate.
  function attitude(dist, elevated = true, A = null) {
    if (!elevated) return { pitch: 0, roll: 0, forward: [1, 0, 0], left: [0, 1, 0], up: [0, 0, 1] };   // flat road through the 3D pipeline: no pitch/roll
    const body = bodyAt(dist, A); if (body) return body;
    if (A && A.heightFn) {   // a preset route with its own elevation: pitch/roll from that height, not the pass profile
      const h = (u) => A.heightFn(dist + u, 0) - A.heightFn(dist, 0) + A.height(u, 0);
      const pitch = Math.atan((A.height(1.4, 0) - A.height(-1.4, 0)) / 2.8), roll = Math.atan((A.height(0, 1.4) - A.height(0, -1.4)) / 2.8);
      const c = Math.cos(pitch), sn = Math.sin(pitch), a = Math.cos(roll), b = Math.sin(roll);
      return { pitch, roll, forward: [c, 0, sn], left: [-sn * b, a, c * b], up: [-sn * a, -b, c * a] };
    }
    const pitch = Math.atan((profile(dist + 1.4).z - profile(dist - 1.4).z) / 2.8), roll = Math.atan((bank(dist - 1.4) + 2 * bank(dist) + bank(dist + 1.4)) / 4);
    const c = Math.cos(pitch), s = Math.sin(pitch), a = Math.cos(roll), b = Math.sin(roll);
    return { pitch, roll, forward: [c, 0, s], left: [-s * b, a, c * b], up: [-s * a, -b, c * a] };
  }
  // CR2: a lamp disc of a mesh car (drawn by the GPU mesh, see drive-three-models.js adapt) sits on the mesh mount, through the same carBasis the
  // mesh is tilted by, so glare and AHB see the lamp where the body draws it. root = the car's detail (x, y, yaw, face, id). Null when no mount.
  function meshLamp(ob, root, A) {
    const f = A.frame(root.x, root.y), z = A.height(f.s, f.off), surf = A.surface(f.s, f.off);
    const m = { id: root.id, x: root.x, y: root.y, z, yaw: root.yaw, face: root.face, grade: surf.grade, normal: surf.normal };
    const B = D.Models.carBasis(m), F = m.face === -1 ? -1 : 1, yaw = m.yaw + (F === -1 ? Math.PI : 0), c = Math.cos(yaw), s = Math.sin(yaw);
    const end = ((ob.x - m.x) * Math.cos(m.yaw) + (ob.y - m.y) * Math.sin(m.yaw)) * F > 0 ? 1 : -1;
    const type = ob.mat === 'plate' ? 'plate' : ob.mat === 'reflector-red' ? 'reflector' : ob.mat === 'marker-amber' || ob.mat === 'marker-red' ? 'marker' : ob.headlamp ? 'head' : ob.chmsl ? 'chmsl' : 'tail';   // §5-M
    const side = type === 'plate' || type === 'chmsl' ? 0 : Math.sign(-(ob.x - m.x) * s + (ob.y - m.y) * c);
    const mt = D.Models.meshMount(m.id, end, type, side);
    if (!mt) return null;
    const P = mt.p, N = mt.n, at = (k) => B.X[k] * P[0] + B.Y[k] * P[1] + B.U[k] * P[2], nt = (k) => B.X[k] * N[0] + B.Y[k] * N[1] + B.U[k] * N[2];
    // meshKey: the kit classification (end:type:side), read by adapt() so a moved lamp keeps the mount it was classified with.
    return { x: m.x + at(0), y: m.y + at(1), z: z + at(2), nx: nt(0), ny: nt(1), nz: nt(2), meshKey: end + ':' + type + ':' + side };
  }
  function lift(ob, A, root) {
    if (!A.touge || ob.tougePlaced) return ob;
    const f = A.frame(ob.surfaceAnchor ? ob.surfaceAnchor[0] : ob.x, ob.surfaceAnchor ? ob.surfaceAnchor[1] : ob.y), z = A.height(f.s, f.off), n = { ...ob, bs: undefined, tougePlaced: true };
    if (n.z !== undefined) n.z += z;
    if (n.z0 !== undefined) { n.z0 += z; n.z1 += z; }
    // M2 sphere-cluster trees and SDF actors stay upright; all roots use the same surface.
    let surf = null;
    if (ob.traffic || ob.cls === 'rail' || ob.cls === 'rpm') { const q = A.surface(f.s,f.off), t = A.at(f.s).t; surf = q; n.passSlope = [q.grade*t[0]-q.bank*t[1],q.grade*t[1]+q.bank*t[0],0,0]; }   // rpm = lane studs: tilt with the grade like cars and rails (frenchie's open elevated item: cateyes/studs on grades)
    // Cars on the pass carry the road normal and grade, so the GPU mesh car can sit on the surface (drive-three-models.js update).
    if (n.detail) n.detail = { ...n.detail, z: (n.detail.z || 0) + z, ...(surf && ob.traffic ? { normal: surf.normal, grade: surf.grade } : {}) };
    if (root && ob.k === 'disc' && ob.detailPart === 'car') { const L = meshLamp(ob, root, A); if (L) return { ...n, ...L }; }
    return n;
  }
  const seedOf = p => (p.src.traffic && p.src.traffic.seed) || 0;
  // Crest deer for the lap of `dist` and the next one (so a lap's first deer is built before the lap changes). Two per lap, as before.
  function crestDeer(dist) {
    const lap = Math.floor(dist / PERIOD), out = [];
    for (let L = lap; L <= lap + 1; L++) for (const c of [160, 969]) { const rel = L * PERIOD + c - dist; if (rel > -10 && rel < 300) out.push({ rel, id: L + ':crest:' + c, side: 1 }); }
    return out;
  }
  // Bolt clocks for the crest deer, started when the car comes within the deer's own trigger distance (the same rule as the flat scenes, drive-anim.js activate).
  function activate(src, dist, t, act) {
    if (PLAN) { const sd = (src.traffic && src.traffic.seed) || 0; for (const c of RF.RoadWorld.deer(PLAN, dist)) if (!act.has('@' + c.id) && c.rel <= D.Models.deerProfile(sd + ':' + c.id).trigger) act.set('@' + c.id, t); return; }
    const seed = (src.traffic && src.traffic.seed) || 0, lap = Math.floor(dist / PERIOD);
    for (const c of [160, 969]) for (let L = lap; L <= lap + 1; L++) {
      const id = L + ':crest:' + c, rel = L * PERIOD + c - dist;
      if (!act.has('@' + id) && rel <= D.Models.deerProfile(seed + ':' + id).trigger) act.set('@' + id, t);
    }
  }
  // Sparse street lamps: two 120 m stretches per lap, positions seeded by the traffic seed, clear of the crest deer (160 m, 969 m). Lamps alternate sides.
  function lampSpots(dist, seed) {
    const r = D.rng(9100 + (seed | 0)), lap = Math.floor(dist / PERIOD), starts = [300 + Math.floor(60 * r()), 1040 + Math.floor(40 * r())], out = [];
    let n = 0;
    for (let L = lap; L <= lap + 1; L++) for (const st of starts) for (let u = 20; u < 120; u += 40, n++) {
      const rel = L * PERIOD + st + u - dist;
      if (rel > -10 && rel < 300) out.push({ rel, side: n % 2 ? 1 : -1 });
    }
    return out;
  }
  // PROTOTYPE terrainDetail (12-03): what grows on the detailed hillsides. Every 8 m of absolute route and each side, each flat piece of the profile (slope under
  // 0.45, at least 1.5 m across: benches, the downhill shelves, an uphill wide verge) may hold a tree, with odds by its width; each middle-slope piece (0.45 to 1.3)
  // may hold shrubs (lobe pairs in the vergeFoliage format, so the undergrowth hook makes them plants on the terrain; mesh trees + undergrowth only). Steeper is bare
  // rock. Every draw is a hash of the station, side and piece, never the kit's random stream, so nothing shifts as the window slides. TUNING values.
  // tdClear (12-23, Anya: trees in the road before the 30 m hairpin): offsets reach 75 m, and the road folds back at the hairpins, so a spot beside one leg can lie on the
  // other. Keep it only if it is off the paved strip (+ pad) of whichever leg is nearest.
  function tdClear(A, along, off, lane, pad) { if (Math.abs(off) + pad > tdReach(A.dist + along, off > 0 ? 1 : -1)) return false; const q = A.at(along, off).p, f = A.frame(q[0], q[1]); return f.off > 1.5 * lane + TD_EDGE + pad || f.off < -lane / 2 - TD_EDGE - pad; }
  function tdPlants(p, A, K, obs, dist, hi, conifer) {
    const TS = 8, dens = Math.max(.5, Math.min(3, p.src.tiles.density || 1.5)) / 1.5, rate = Math.max(1, Math.min(8, p.src.tiles.treeRate || 1)), lane = p.lane, shrubs = !!(p.meshTrees && p.undergrowth);
    for (let S = Math.floor((dist - 10) / TS) * TS; S < hi; S += TS) for (const side of [1, -1]) {
      const F = tdFlats(S, lane, side, 1.3, 1), salt = side > 0 ? 7 : 19, out = (d) => side > 0 ? F.edge + d : F.edge - d;
      const pieces = F.pieces.map(([d0, d1, m]) => ({ d0, d1, m: Math.abs(m) }));
      if (F.wide > 3 && side > 0) pieces.push({ d0: -(F.wide - 3), d1: 0, m: 0 });   // the uphill wide verge's flat (from 3 m past the plain strip); the downhill one is a gravel overlook
      pieces.forEach((pc, i) => {
        const len = pc.d1 - pc.d0, H = (k) => tdHash(Math.round(S) * 31 + i * 7 + k, salt);
        const nearOK = (d) => side > 0 || d > 2.5;   // downhill: clear of the rail and the pole line
        for (let c = 0; c < rate; c++) { const H = (k) => tdHash(Math.round(S) * 31 + i * 7 + k + c * 1009, salt); if (!(pc.m < .45 && len >= 1.5 && H(0) < Math.min(1, rate - c) * Math.min(pc.d0 > 25 ? .2 : .45, len / 20 * dens))) continue;   // far pieces (the downhill floor, the uphill top) thinner: few are seen, each costs a tree
          const d = pc.d0 + .6 + (len - 1.2) * H(1), S2 = S + (H(2) - .5) * 2, o = out(d), m = (terrainDetail(S2, o + .3, lane) - terrainDetail(S2, o - .3, lane)) / .6;   // the root's own slope (the profile drifts along the road)
          if (nearOK(d) && Math.abs(m) < .45 && tdClear(A, S2 - dist, o, lane, 1)) K.tree(S2 - dist, o, { h: 7 + 6 * H(3), id: 'pass-tree-td:' + S + ':' + side + ':' + i + (c ? '+' + c : ''), conifer });
        }
        if (shrubs && pc.m >= .45 && H(4) < Math.min(.5, len / 14 * dens)) {
          const n = 1 + Math.floor(H(5) * 1.6);
          for (let j = 0; j < n; j++) {
            const Q = (k) => tdHash(Math.round(S) * 53 + i * 11 + j * 5 + k, salt + 3), radius = .3 + .45 * Q(0), h = .4 + .8 * Q(1), along = S - dist + (Q(2) - .5) * TS, d = pc.d0 + .4 + (len - .8) * Q(3);
            if (!nearOK(d) || !tdClear(A, along, out(d), lane, radius)) continue;
            for (const lobe of [-1, 1]) {
              const q = A.at(along + lobe * radius * .42, out(d) + side * lobe * radius * .12);
              obs.push({ k: 'ell', x: q.p[0], y: q.p[1], z: h * .5, rx: radius * .78, ry: radius * .78, rz: h * .5, mat: 'foliage', cls: 'veg', foliage: true, foliageId: side + ':td' + S + '_' + i + '_' + j + ':' + lobe });
            }
          }
        }
      });
    }
  }
  function world(p, dist, t, tauOf) {
    // glm5.3flash (le-chonk handoff): honour a caller-supplied 3D route — frameSources/countFlashes build one
    // (route/tileA/elevate, always with .height); the old code rebuilt a FLAT route and discarded it, so glare
    // sources and autoSense saw flat terrain while the picture showed hills (qwen3.8max's flag). A raw I.A arc
    // has no .height, so it still takes the fallback — hand-built test p's are unchanged.
    const A = (p.A && p.A.height) ? p.A : route(dist, p.lane, !!p.mountainPass, !!(p.touge && p.terrainDetail)), K = D.kit({ Lw: p.lane, A, rand: D.rng(701) }), obs = [], flags = p.src.tiles.flags, pass = !!p.mountainPass;   // pass=false (elevatedView on a flat/tile road): no pass furniture; the route itself is the caller's when supplied
    if (PLAN && A.ground) {   // the endless road: its own scenery, then the pass's own placing and lighting
      A.euLines = !p.us; const W = RF.RoadWorld.build(p, A, GROUND, dist, t, tauOf), all = [...W.obs, ...D.Models.actors(W.K.O, !!p.detailedModels), ...RF.DriveAnim.trafficObjects(p.src, RF.DriveAnim.trafficCars(p.src, dist, t), A, p)];
      const at = new Map(all.filter(ob => ob.treeId && ob.detail).map(ob => [ob.treeId, [ob.x, ob.y]])), cars = p.touge && p.detailedModels ? new Map(all.filter(ob => ob.detailPart === 'car' && ob.detail).map(ob => [ob.modelId, ob.detail])) : null;
      const objects = all.map(ob => lift(ob.treeId ? { ...ob, surfaceAnchor: at.get(ob.treeId) } : ob, A, cars && ob.detailPart === 'car' ? cars.get(ob.modelId) : undefined)); if (A.touge) trafficLight(objects, A, p);
      return { A, objects, markings: [], crossings: [], lights: W.lights, furn: W.furn, wires: W.wires, ...(p.meshRail ? { rail: W.rail } : {}) };
    }
    const lo = Math.floor((dist - 10) / 8) * 8, hi = dist + 300;
    const meshDelin = pass && !!p.touge && !!p.meshDelineators;   // PROTOTYPE meshDelineators (12-02): planner delineators; with meshRail too, the rail's reflectors move onto the planner and onto the mesh
    const meshRail = pass && !!p.touge && !!p.meshRail, rail = [], styleEu = globalThis.SL_RAIL_STYLE ? globalThis.SL_RAIL_STYLE === 'eu' : !p.us, railEu = meshRail && styleEu;   /* styleEu: European rail (lower beam) and signs, from the drive's US / ECE flag; SL_RAIL_STYLE 'us' | 'eu': test override */   // PROTOTYPE meshRail: GPU renderer only (p.touge); off: nothing below changes
    // PROTOTYPE terrainDetail (12-03): the downhill overlooks bump the rail (and the power line behind it) out to their edge; wR = how far, 0 elsewhere and when off
    const tdOn = !!A.terrainDetail, wR = (S) => tdOn ? tdWide(S, -1) : 0;
    for (let s = lo; pass && s <= hi; s += 8) {   // pass furniture only on the pass (elevatedView reuses the pipeline flat)
      const rel = s - dist, off = -p.lane / 2 - 1.2 - wR(s), k = tdOn ? -(wR(s + 1) - wR(s - 1)) / 2 : 0;   // k: the overlook flare, metres out per metre along (0 off)
      // Short W-beam proxies follow the tangent; reflector plates face both approaches.
      const q = A.at(rel, off), yaw = Math.atan2(q.t[1] + k * q.t[0], q.t[0] - k * q.t[1]);
      obs.push({ k: 'box', x: q.p[0], y: q.p[1], z0: .62, z1: .9, hx: 4.05, hy: .065, yaw, mat: 'sign-back', cls: 'rail', ...(meshRail ? { meshed: true } : {}) });   // meshed: drawn as the mesh rail, kept for the CPU glare / occlusion users
      obs.push({ k: 'cyl', x: q.p[0], y: q.p[1], z0: 0, z1: .83, r: .06, mat: 'sign-back', cls: 'rail', ...(meshRail ? { meshed: true } : {}) });
      if (flags.posts !== false && !(meshRail && meshDelin)) for (const face of [-1, 1]) obs.push({ k: 'disc', x: q.p[0] + face * .08 * q.t[0], y: q.p[1] + face * .08 * q.t[1], z: .86, r: .065, nx: face * q.t[0], ny: face * q.t[1], nz: 0, mat: 'reflector-white', sub: true, cls: 'post', ...(meshRail ? { z: railEu ? .83 : .98 } : {}) });   // mesh rail: the reflectors sit on top of the beam (US top .9, EU top .75)
    }
    // PROTOTYPE meshRail (12-02): the mesh guardrail's pieces, one per 2 m post span at absolute route positions (they stay put as the car drives).
    // Each record is the piece's frame on the pass: origin on the ground at the beam line, x toward the next post (grade), z the surface normal (bank).
    if (meshRail) for (let S = Math.floor((dist - 12) / 2) * 2; S <= hi + 4; S += 2) {
      const r = S - dist, off = -p.lane / 2 - 1.2 - wR(S), P = (rr, oo) => { const q = A.at(rr, oo); return [q.p[0], q.p[1], A.height(rr, oo)]; };
      const o = P(r, off), xa = P(r + 2, -p.lane / 2 - 1.2 - wR(S + 2)), ya = P(r, off + 1), sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unit = (a) => { const L = Math.hypot(...a); return a.map((v) => v / L); };
      const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], x = unit(sub(xa, o)), z = unit(cr(x, sub(ya, o))), y = cr(z, x);
      const n = Math.round(S / 2), h = Math.imul(n ^ 0x9e3779b9, 2654435761) >>> 0;
      rail.push({ o, x, y, z, key: (railEu ? 'eu-' : '') + (h % 17 === 0 ? 2 : n % 2 === 0 ? 1 : 0) });   // key: style + variant (plain / lap / dented)
    }
    // POWERLINES on the pass (opt-in, default off: nothing below runs). Poles sit at absolute route positions every 60 m (same pattern as the
    // open road), on the reflector side of the road. Each pole and each wire end takes the road height at its own position, so the wires follow
    // the grade and the bank. Wires are built from those lifted 3D ends and tougePlaced, so lift() does not add the height a second time.
    // PROTOTYPE meshPowerlines (12-03): utility poles as meshes (furn 'upole-us' / 'upole-eu') behind the rail, three conductors as phone-wire AA ribbons
    // (drive-three-wiremesh.js, out.wires). Traced stand-ins at the same places, meshed (CPU users). Off: the block below it runs unchanged.
    const furn = [];   // furniture mesh records (meshLamps / meshSigns / meshDelineators / meshPowerlines)
    const meshPL = pass && !!p.touge && !!p.meshPowerlines && flags.powerlines === 'on', wires = [];
    if (meshPL) {
      const OFF = -p.lane / 2 - 3.2, SAG = 0.8, R = 0.0075;   // behind the rail at the top of the drop; conductor 15 mm; POLE_ATT = drive-three-furnmesh.js upole() insulator tops [y, z]
      const pole = (S) => { const r = S - dist, o2 = OFF - wR(S), q = A.at(r, o2), g = A.height(r, o2), fx = q.t[0], fy = q.t[1]; return { r, o: [q.p[0], q.p[1], g], x: [fx, fy, 0], y: [-fy, fx, 0] }; };
      const att = (P, k) => [P.o[0] + POLE_ATT[k][0] * P.y[0], P.o[1] + POLE_ATT[k][0] * P.y[1], P.o[2] + POLE_ATT[k][1]];
      let prev = null;
      for (let S = Math.floor((dist - 80) / 60) * 60 + 20; S <= hi + 60; S += 60) {
        const P = pole(S);
        furn.push({ key: styleEu ? 'upole-eu-tel' : 'upole-us-tel', o: P.o, x: P.x, y: P.y, z: [0, 0, 1] });
        obs.push({ k: 'cyl', x: P.o[0], y: P.o[1], r: .13, z0: P.o[2], z1: P.o[2] + 11, mat: 'pole', cls: 'powerline', tougePlaced: true, meshed: true });
        if (prev) for (let k = 0; k < 3; k++) {
          const a = att(prev, k), b = att(P, k); wires.push({ a, b, sag: SAG, r: R });
          for (let j = 0; j < 4; j++) {   // traced stand-in: 4 straight pieces along the same parabola (CPU glare / occlusion users only)
            const f = (u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u - 4 * SAG * u * (1 - u)], u0 = f(j / 4), u1 = f((j + 1) / 4);
            const d = [u1[0] - u0[0], u1[1] - u0[1], u1[2] - u0[2]], L = Math.hypot(...d), c = [(u0[0] + u1[0]) / 2, (u0[1] + u1[1]) / 2, (u0[2] + u1[2]) / 2];
            obs.push({ k: 'cyl', x: c[0], y: c[1], z0: c[2] - L / 2, z1: c[2] + L / 2, r: R, axis: d.map((v) => v / L), mat: 'wire', cls: 'powerline', tougePlaced: true, meshed: true });
          }
        }
        if (prev) for (const [y, z, r, sag] of POLE_TEL.slice(0, 2)) wires.push({ a: [prev.o[0] + y * prev.y[0], prev.o[1] + y * prev.y[1], prev.o[2] + z], b: [P.o[0] + y * P.y[0], P.o[1] + y * P.y[1], P.o[2] + z], sag: sag * 1.44, r });   // phone and data bundles
        prev = P;
      }
    } else if (pass && flags.powerlines === 'on') {   // pass furniture only on the pass
      const POLE = 9, ATT = 8.6, SAG = 0.6, N = 8, WIRE_R = 0.03, OFF = -p.lane / 2 - 1.2;   // ATT, SAG, WIRE_R: tuning values
      for (let S = Math.floor((dist - 80) / 60) * 60 + 20; S <= hi + 60; S += 60) {
        const r = S - dist, o2 = OFF - wR(S), q = A.at(r, o2);
        obs.push({ k: 'cyl', x: q.p[0], y: q.p[1], r: .13, z0: A.height(r, o2), z1: A.height(r, o2) + POLE, mat: 'pole', cls: 'powerline', tougePlaced: true });
      }
      for (let S = Math.floor((dist - 80) / 60) * 60 + 20; S <= hi; S += 60) for (const dy of [-.35, .35]) {
        const r0 = S - dist, off = OFF + dy, zA = A.height(r0, off - wR(S)) + ATT, zB = A.height(r0 + 60, off - wR(S + 60)) + ATT;
        const P = (t) => { const q = A.at(r0 + 60 * t, off - wR(S + 60 * t)); return [q.p[0], q.p[1], zA * (1 - t) + zB * t - 4 * SAG * t * (1 - t)]; };
        for (let j = 0; j < N; j++) {
          const a = P(j / N), b = P((j + 1) / N), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(d[0], d[1], d[2]);
          const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
          obs.push({ k: 'cyl', x: c[0], y: c[1], z0: c[2] - L / 2, z1: c[2] + L / 2, r: WIRE_R, axis: d.map((v) => v / L), mat: 'wire', cls: 'powerline', tougePlaced: true });
        }
      }
    }
    const PASS_CONIFER = 70;   // natural / mesh trees on the pass: conifer share in percent (12-02, Anya: more pines up here); the classic tree ignores it
    const treeStep=18/Math.max(.5,Math.min(3,p.src.tiles.density || 1.5)/1.5)/Math.max(1,Math.min(8,p.src.tiles.treeRate||1));
    if (flags.veg !== false && tdOn) tdPlants(p, A, K, obs, dist, hi, PASS_CONIFER);   // PROTOTYPE terrainDetail: trees on the benches and shelves, shrubs on middle slopes (instead of the two lines below)
    else if (flags.veg !== false) for (let s = Math.floor((dist - 10) / treeStep) * treeStep; s < hi; s += treeStep) {
      K.tree(s - dist, 1.5 * p.lane + 6 + 3 * Math.sin(s), { h: 9 + 2 * Math.cos(s), id: 'pass-tree:' + s, conifer: PASS_CONIFER });
      if (s % 36 === 0) K.tree(s - dist, -p.lane / 2 - 15, { h: 11, id: 'pass-tree-drop:' + s, conifer: PASS_CONIFER });
    }
    // Pass undergrowth (12-02, step 2): verge foliage in 300 m stretches of absolute route distance, each seeded by its index, so plants stay put as the car
    // drives. Only with mesh trees + undergrowth on (the objects hook turns these lobes into plants on the terrain); otherwise nothing is built and no numbers drawn.
    if (flags.veg !== false && p.meshTrees && p.undergrowth && D.vergeFoliage) for (let c = Math.floor((dist - 10) / 300); c * 300 < hi; c++) {
      const vf = D.vergeFoliage({ Lw: p.lane, density: p.src.tiles.density || 1.5, foliageSeed: (0x5a17 + c * 2654435761) >>> 0, A: { at: (along, off) => { const q = K.at(c * 300 + along - dist, off); return { p: [q.x, q.y] }; } } }, { leafyFoliage: true });
      const past = (c + 1) * 300 > dist + 340;   // the drawn ground ends ~345 m ahead: plants of this stretch beyond it hung in the sky (12-23)
      for (const ob of vf) { if (past && A.frame(ob.x, ob.y).s > 340) continue; ob.foliageId = ob.foliageId.replace(/^(-?1):/, '$1:c' + c + '_'); obs.push(ob); }   // the side stays first (undergrowth reads it)
    }
    const deerOn = D.Models.deerEnabled(p), lampRGB = RF.Era.lampRGB(p.src.tiles.lamps), lights = [];
    if (flags.animals !== false) for (const c of crestDeer(dist)) {
      // Behaviour on: the flat scenes' deer model, attention and bolt (tauOf is the activate clock; -1 = still grazing). Off: the original standing deer.
      const att = deerOn ? D.Models.deerAttention(seedOf(p) + ':' + c.id, tauOf ? tauOf('@' + c.id) : -1) : null, bolting = !!att && att.state === 'bolt', d = bolting ? Math.max(0, att.elapsed - att.bolt) * 3.8 : 0;
      K.deer(c.rel, .35 + c.side * d, deerOn ? { id: c.id, attention: att, normal: A.touge ? A.surface(c.rel, .35 + c.side * d).normal : undefined, face: bolting ? -1 : 1, motion: D.Models.locomotion('deer', d, 3.8, bolting, 'bound') } : { id: c.id });
    }
    // PROTOTYPE meshLamps / meshSigns (12-02): pole + arm and the warning signs as meshes (drive-three-furnmesh.js). The traced parts they replace stay
    // here marked meshed (the CPU glare / AHB users read them); the GPU object pass drops them. Off: no records, nothing marked.
    const meshLamps = pass && !!p.touge && !!p.meshLamps, meshSigns = pass && !!p.touge && !!p.meshSigns, lampMeshed = meshLamps ? { meshed: true } : {};
    if (p.src.tiles.lamps !== 'off') for (const c of lampSpots(dist, seedOf(p))) {
      const b = c.side < 0 ? -p.lane / 2 - 1 : 1.5 * p.lane + 1, head = b - c.side * .8, pole = K.at(c.rel, b), hd = K.at(c.rel, head), mid = K.at(c.rel, (b + head) / 2);
      obs.push({ k: 'cyl', x: pole.x, y: pole.y, r: .065, z0: 0, z1: 7, mat: 'pole', cls: 'street-lamp', ...lampMeshed });
      obs.push({ k: 'box', x: mid.x, y: mid.y, hx: .08, hy: Math.abs(b - head) / 2, z0: 6.9, z1: 7, yaw: mid.yaw, mat: 'pole', cls: 'street-lamp', ...lampMeshed });
      if (meshLamps) { const g0 = A.height(c.rel, b), g1 = A.height(c.rel, head), y = [(hd.x - pole.x) / .8, (hd.y - pole.y) / .8, (g1 - g0) / .8], L = Math.hypot(y[0], y[1]);
        furn.push({ key: 'lamp', o: [pole.x, pole.y, g0], x: [y[1] / L, -y[0] / L, 0], y, z: [0, 0, 1] }); }   // y: pole base to the ground under the head (sheared), x = y cross z
      // E2 part 2: the head OBJECT carries its street side (world, horizontal: the arm direction, as the flat heads get from roadSide in drive-anim.js move()), so the lamp cone
      // can draw (lampsOf needs ob.street). It stays off the `lights` entry below, which keeps lampStreet: setting `street` there would switch on the pass lampRoad path.
      const street = [c.side * Math.sin(hd.yaw), -c.side * Math.cos(hd.yaw)];
      obs.push({ k: 'ell', x: hd.x, y: hd.y, z: 6.9, rx: .3, ry: .18, rz: .05, mat: 'lamp-head', emit: lampRGB.map(v => 9000 * v), cls: 'street-lamp', street });
      lights.push({ x: hd.x, y: hd.y, z: 6.85 + A.height(c.rel, head), cd: 900, rgb: lampRGB, lampStreet: street });
    }
    for(let k=Math.floor((dist-80)/200);k<=Math.floor((dist+240)/200);k++){
      const rel=k*200+65-dist;if(rel< -10 || rel>300)continue;
      if(flags.obstacle)K.obstacle(rel+5,-.4);
      if(flags.signs!==false && !meshSigns)K.sign(rel,1.5*p.lane+1,'yellow');   // traced signs: every 200 m on the far side, as always (meshSigns off: unchanged)
    }
    // meshSigns (12-02): the curve signs from signPlan (MUTCD at 45 mph, or Germany at 70 km/h, by the drive's US / ECE flag), on the right
    // 1.9 m off the lane edge; chevrons on the outside of the bend. Each mesh piece keeps a traced stand-in (post + board, meshed: CPU glare
    // and auto-high-beam only) at the same spot, so those see signs where they are drawn. The old every-200 m signs are not placed.
    if(meshSigns && flags.signs!==false){
      const plan=signPlan(45,styleEu?'eu':'us'),lap=Math.floor(dist/PERIOD),right=-p.lane/2-1.9,left=1.5*p.lane+1;
      for(let L=lap-1;L<=lap+1;L++)for(const it of plan.items){
        const rel=L*PERIOD+it.s-dist;if(rel< -10 || rel>300)continue;
        const off=it.side==='right'||it.dir>0?right:left,q=K.at(rel,off),g=A.height(rel,off);
        let fx=Math.cos(q.yaw),fy=Math.sin(q.yaw);   /* frame x: the board faces -x */
        if(it.kind==='chevron'){const b=K.at(rel-25,0),dx=q.x-b.x,dy=q.y-b.y,n=Math.hypot(dx,dy);fx=dx/n;fy=dy/n;}   /* square to a driver 25 m back (2C.08: about a right angle to approaching traffic) */
        const fr={o:[q.x,q.y,g],x:[fx,fy,0],y:[-fy,fx,0],z:[0,0,1]};
        furn.push({key:it.key,...fr});if(it.plate)furn.push({key:it.plate,...fr});
        const eu=it.key.startsWith('de-'),zc=it.kind==='chevron'?1.53:eu?2.91:2.27,hw=it.kind==='chevron'?.23:eu?.45:.54,yaw=Math.atan2(fy,fx);
        K.add({k:'cyl',x:q.x,y:q.y,r:.035,z0:0,z1:zc+.2,mat:'sign-back',meshed:true});
        K.add({k:'box',x:q.x-.07*fx,y:q.y-.07*fy,z0:zc-hw,z1:zc+hw,hx:.02,hy:hw,yaw,mat:eu?'sign-white':'sign-yellow',meshed:true});
      }
    }
    // meshDelineators (12-02): delineatorPlan stations (MUTCD 3G at 45 mph, or the German defaults, by the US / ECE flag). Left side: a post at each station,
    // except in a bend whose chevrons stand on the left (3G.03 para 5: chevrons instead of delineators). Rail side, only with the mesh rail: a bracket on top of
    // the rail at the post nearest each station, its reflector above the beam, so nothing in front of it hides it (the old traced discs sat behind the beam and
    // lit the wet road anyway: halo-perf NOTES 11-30 #6). Posts and brackets are meshes; the REFLECTORS are traced sub-pixel discs on their faces (sub: true,
    // as the lane studs): a 4 to 8 cm element is under a pixel at most distances, and the mesh rasteriser drops it (12-02: mesh reflectors lit 21 pixels
    // in a frame with 47 of them, boosted 1000x). Disc radius = the element's area. Material mreflector-white: on the marking R_L.
    if(meshDelin && flags.posts!==false){
      const eu=styleEu,plan=delineatorPlan(eu?'eu':'us'),sp=signPlan(45,eu?'eu':'us'),chevLeft=new Set(sp.items.filter(it=>it.kind==='chevron'&&it.dir<0).map(it=>it.bend));
      const lap=Math.floor(dist/PERIOD),left=1.5*p.lane+(eu?.6:.9),railOff=-p.lane/2-1.2,seen=new Set();
      // reflector faces [face (-1 toward the approach, +1 the other way), height, radius]; the face plane is t m from the piece's centre line
      const POST=eu?[[-1,.82,.03],[-1,.92,.03],[1,.86,.048]]:[[-1,1.32,.07],[1,1.32,.07]],RAIL=railEu?[[-1,.9,.045],[1,.86,.028],[1,.94,.028]]:[[-1,1.08,.06],[1,1.08,.06]];
      const refl=(x,y,fx,fy,t,faces,z0=0)=>{for(const [f,z,r] of faces)K.add({k:'disc',x:x+f*t*fx,y:y+f*t*fy,z:z0+z,r,nx:f*fx,ny:f*fy,nz:0,sub:true,mat:'mreflector-white',cls:'post'});};
      for(let L=lap-1;L<=lap+1;L++)for(const st of plan.stations){
        const rel=L*PERIOD+st.s-dist;if(rel< -10 || rel>300)continue;
        if(!(st.bend!==null && chevLeft.has(st.bend))){
          const q=K.at(rel,left),g=A.height(rel,left),fx=Math.cos(q.yaw),fy=Math.sin(q.yaw);
          furn.push({key:eu?'delin-de':'delin-us',o:[q.x,q.y,g],x:[fx,fy,0],y:[-fy,fx,0],z:[0,0,1]});
          K.add({k:'cyl',x:q.x,y:q.y,r:.05,z0:0,z1:eu?1:1.45,mat:'sign-back',cls:'post',meshed:true});refl(q.x,q.y,fx,fy,eu?.052:.032,POST);
        }
        if(meshRail){
          const S=Math.round((L*PERIOD+st.s)/2)*2;if(seen.has(S))continue;seen.add(S);
          const r=S-dist,P=(rr,oo)=>{const q=A.at(rr,oo);return [q.p[0],q.p[1],A.height(rr,oo)];},o=P(r,railOff-wR(S)),xa=P(r+2,railOff-wR(S+2)),ya=P(r,railOff-wR(S)+1);
          const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],unit=(a)=>{const n=Math.hypot(...a);return a.map(v=>v/n);},cr=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
          const x=unit(sub(xa,o)),z=unit(cr(x,sub(ya,o))),y=cr(z,x);   /* the rail record's own frame (x along, y toward the road, z the surface normal) */
          furn.push({key:railEu?'drail-eu':'drail-us',o,x,y,z});
          const yc=railEu?-.105:-.145,hx=Math.hypot(x[0],x[1]);
          refl(o[0]+yc*y[0],o[1]+yc*y[1],x[0]/hx,x[1]/hx,railEu?.042:.008,RAIL);
        }
      }
    }
    // SB1: lane studs on the pass, on the same centre and edge lines as the flat scenes. Absolute route positions (the pattern does not shift with the car);
    // they go through lift() with the other pass objects, so they follow the grade and the bank like the posts do.
    if (D.resolveFeatures({ preset: 'pass', overrides: { studs: flags.rpm } }).studs) D.laneStuds(K, D.laneMarkings(p.lane, { us: p.us, broken: !!p.src.tiles.broken }), p.lane, p.us, dist - 10, dist + 300, dist);
    obs.push(...D.Models.actors(K.O, !!p.detailedModels));
    obs.push(...RF.DriveAnim.trafficObjects(p.src, RF.DriveAnim.trafficCars(p.src, dist, t), A, p));
    // Test control (bench FURN_AB, 12-02), not a setting: globalThis.SL_HIDE_FURN 'furniture' drops the traced guardrail (beams, posts, their reflectors)
    // and the street lamp poles and arms (the heads and their light stay); 'studs' drops the lane studs. Unset: nothing here runs.
    if (globalThis.SL_HIDE_FURN) { const h = globalThis.SL_HIDE_FURN, n0 = obs.length, keep = obs.filter((ob) => h === 'studs' ? !(ob.mat === 'rpm-white' || ob.mat === 'rpm-yellow') : !(ob.cls === 'rail' || ob.cls === 'post' || (ob.cls === 'street-lamp' && !ob.emit))); obs.length = 0; obs.push(...keep); globalThis.SL_HIDE_N = n0 - obs.length; }
    const roots = new Map(obs.filter(ob => ob.treeId && ob.detail).map(ob => [ob.treeId,[ob.x,ob.y]]));
    // CR2: lamps of a car drawn as the GPU mesh follow its mount. Same gate as drive-three-objects.js (pass + detailed models; p.touge is set only with the GPU renderer).
    const carRoots = p.touge && p.detailedModels ? new Map(obs.filter(ob => ob.detailPart === 'car' && ob.detail).map(ob => [ob.modelId, ob.detail])) : null;
    const placed=obs.map(ob => lift(ob.treeId ? {...ob,surfaceAnchor:roots.get(ob.treeId)} : ob, A, carRoots && ob.detailPart === 'car' ? carRoots.get(ob.modelId) : undefined));
    if(A.touge)trafficLight(placed,A,p);
    // Edge lines and the centre line, as the flat scenes draw them (US: double solid or broken yellow; EU: dashed). Pattern positions follow the car like the flat markings do.
    const marks = D.laneMarkings(p.lane, { us: p.us, broken: !!p.src.tiles.broken });
    const out = { A, objects: placed, markings: marks.map(m => m.pat ? { ...m, pat: { ...m.pat, s0: m.pat.s0 - dist, s1: m.pat.s1 - dist } } : m), crossings: [], lights };
    if (meshRail) out.rail = rail;
    if (meshLamps || meshSigns || meshDelin || meshPL) out.furn = furn;
    if (meshPL) out.wires = wires;
    return out;
  }
  const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit=a=>{const L=Math.hypot(...a);return a.map(v=>v/L);};
  const apply=(axes,p)=>[0,1,2].map(j=>axes.reduce((sum,v,i)=>sum+p[i]*v[j],0));
  function blocked(A,start,end){
    for(let k=1;k<64;k++){const t=k/64,q=start.map((x,i)=>x+(end[i]-x)*t),f=A.frame(q[0],q[1]);if(A.height(f.s,f.off)>q[2]+.02)return true;}
    return false;
  }
  function trafficLight(obs,A,p){
    const a=attitude(A.dist, A.touge, A),eye=apply([a.forward,a.left,a.up],[-2,.37,1.2]),tr=p.src.traffic,hasDesign=D.hasLight(p.lut);
    for(const ob of obs)if(ob.headlamp){
      const pk=D.trafficPickOf(p,ob.traffic), own=p.trafficTint||[1,1,1], tint=pk&&pk.tint?pk.tint:own;   // BT: this car's own beam and colour, when the shuffle gives it one
      const f=A.frame(ob.x,ob.y),q=A.surface(f.s,f.off),dir=ob.nx*f.t[0]+ob.ny*f.t[1],forward=unit([ob.nx,ob.ny,q.grade*dir]),left=unit(cross(q.normal,forward)),d=eye.map((v,i)=>v-[ob.x,ob.y,ob.z][i]),local=[dot(d,forward),dot(d,left),dot(d,q.normal)];
      const cosine=Math.max(1e-6,local[0]/Math.hypot(...d));let cd=0,hiCd=0;
      if(local[0]>0 && !blocked(A,eye,[ob.x,ob.y,ob.z])){
        if(tr.onMode==='manual')cd=Math.max(0,tr.onKcd)*500*cosine**8;
        else if(tr.onMode==='symmetric' && hasDesign)cd=pk?D.beamAt(pk.lut,pk.conv,...local):D.beamAt(p.lowLut||p.lut,p.conv||'A',...local);
        else if(tr.onMode==='high-dip'){   // HB: the pass had no dip at all here (it fell to the generic low); same split as Headlamp.dipParts, in the surface frame
          const f=D.dipFraction(tr.seed,ob.traffic,Math.hypot(...d));D.hvFast(...local,'A');const [h,v]=D.hv();
          hiCd=f*D.Headlamp.generic(h,v,true);cd=hiCd+(1-f)*(pk?D.beamAt(pk.lut,pk.conv,...local):D.Headlamp.generic(h,v,false));
        }
        else{D.hvFast(...local,'A');const [h,v]=D.hv();cd=D.Headlamp.generic(h,v,tr.onMode==='high');}
      }
      const L=cd/(Math.PI*ob.r*ob.r*cosine),tm=tr.onMode==='high-dip'&&cd>0?tint.map((t,i)=>((cd-hiCd)*t+hiCd*own[i])/cd):tint;if(pk||p.trafficTint)ob.beamTint=tint;   // HB: the car's colour tints the low half only
      ob.eyeCd=cd;ob.emit=[L*tm[0],L*tm[1],.93*L*tm[2]];ob.emitPow=1;
      ob.beamCdAt=((E)=>{const e=E.map((v,i)=>v-[ob.x,ob.y,ob.z][i]),lc=[dot(e,forward),dot(e,left),dot(e,q.normal)];if(!(lc[0]>0))return 0;   // ELLCD: the same beam toward any world point (no terrain test: the reflection path has its own)
        if(tr.onMode==='manual')return Math.max(0,tr.onKcd)*500*Math.max(1e-6,lc[0]/Math.hypot(...e))**8;
        if(tr.onMode==='symmetric'&&hasDesign)return pk?D.beamAt(pk.lut,pk.conv,...lc):D.beamAt(p.lowLut||p.lut,p.conv||'A',...lc);
        D.hvFast(...lc,'A');const [h,v]=D.hv();
        if(tr.onMode==='high-dip'){const fr=D.dipFraction(tr.seed,ob.traffic,Math.hypot(...d)),hi=fr*D.Headlamp.generic(h,v,true);return hi+(1-fr)*(pk?D.beamAt(pk.lut,pk.conv,...lc):D.Headlamp.generic(h,v,false));}
        return D.Headlamp.generic(h,v,tr.onMode==='high');});
    }
  }
  // Same function as the flat scenes (D.glareSources, opts as there: lights, lampClass, lampKind; every glare source, Brief U). Visibility and cd are decided
  // here in the world frame (terrain, occluders, lamp-dist gamma from world z-up); D.glareSources then sees car-frame copies.
  // RIBBONGLARE (11-30, plan step 6a; Anya: rework the wet glare on the pass, keep the old one as a fallback, option wetGlareFlat): the wet-road glare
  // on the ribbon, for D.glareSources (which stays in the car frame). Works in the world frame (origin at the car, heights from A.height), returns car-frame
  // points and normals.
  //  mirror(x, y, z): the true mirror point of a source at car-frame (x, y, z): the road point whose normal bisects the directions to the eye and to the
  //    source. Newton on (s, off) from the flat-road mirror point; the residual is the half vector's two components in the surface's tangent plane,
  //    Jacobian by finite differences. Kept only if it converged (within 0.2 deg), lies on the road band (-lane/2 .. 1.5 lane: the sheen lives on
  //    asphalt and paint) and the terrain hides neither leg. Null otherwise: no reflection, no wet glare.
  //  line(x, y, z, depressions): road points under the source's azimuth, one per depression angle (taken where the flat road would put it, then
  //    read off the ribbon: true height, local normal, its offset and the road's lateral direction, so each eye ray can be tested against the road band). D.streakGlare builds each row of its streak on that point's tangent plane.
  // GLAREREUSE (option glareReuse, 12-23): warm start for the mirror search. A source's reflections slide a few cm between frames, so each source starts from its own
  // reflections of the frame before (moved on by their last step) instead of hunting from six places. The full hunt still runs every WARM_EVERY frames per source
  // (spread over the frames), and at once when a reflection is lost, the source is new, or the view jumps. So a reflection's place is exact on every frame; only a NEW
  // one can come up to WARM_EVERY - 1 frames late. Sources are matched by their place in the world, nearest first within 2.5 m.
  const WARM_EVERY=6;let WARM=null;
  const warmFrame=(A)=>{const id=[PLAN,A.heightFn,A.lane,A.terrainDetail,A.touge];
    if(!WARM||id.some((v,i)=>v!==WARM.id[i])||!(Math.abs(A.dist-WARM.dist)<4))WARM={id,prev:[],next:[],n:0,ids:0,hunts:0,warm:0};
    WARM.prev=WARM.next;WARM.next=[];WARM.n++;WARM.dist=A.dist;return WARM;};
  function ribbonGlare(A,axes,eyeW,eyeC,reuse){
    const W=reuse?warmFrame(A):null;
    const toCar=p=>axes.map(v=>dot(p,v)),toW=q=>apply(axes,q),sub=(u,w)=>[u[0]-w[0],u[1]-w[1],u[2]-w[2]],Lw=A.lane,onBand=off=>off>=-Lw/2&&off<=1.5*Lw;
    const resid=(s,off,S)=>{const f=A.surface(s,off),p=f.p,n=f.normal,h=unit(unit(sub(S,p)).map((v,i)=>v+unit(sub(eyeW,p))[i]));let e1=f.t.map((v,i)=>v-dot(f.t,n)*n[i]);e1=unit(e1);const e2=cross(n,e1);return {r:[dot(h,e1),dot(h,e2)],c:dot(h,n),f};};
    // start point: the flat-road mirror split, using the source's height over ITS OWN road (a lamp far down the pass sits below the car's plane but still
    // reflects there); on a flat road that height is z and this is the flat mirror point
    const flatFoot=(x,y,z)=>{const W=toW([x,y,z]),f=A.frame(W[0],W[1]);if(!f)return null;const hL=W[2]-A.height(f.s,f.off);if(!(hL>0))return null;const k=eyeC[2]/(eyeC[2]+hL);return A.frame(...toW([eyeC[0]+k*(x-eyeC[0]),eyeC[1]+k*(y-eyeC[1]),0]).slice(0,2));};
    const newton=(s,off,S,seen)=>{const e=.02;let R=resid(s,off,S);
      for(let it=0;it<12&&Math.hypot(...R.r)>1e-5;it++){
        if(seen&&it>1&&seen.some(r=>Math.abs(r.s-s)<.3&&Math.abs(r.off-off)<.3))return {s,off,R,deg:90,dup:true};   // MULTIMIRROR: heading for a reflection already found
        if(it>2&&(off<-Lw*1.5||off>Lw*2.5||s<-4))break;   // wandered well off the road band: it cannot end on it
        const Rs=resid(s+e,off,S),Ro=resid(s,off+e,S),a=(Rs.r[0]-R.r[0])/e,b=(Ro.r[0]-R.r[0])/e,c=(Rs.r[1]-R.r[1])/e,d=(Ro.r[1]-R.r[1])/e,det=a*d-b*c;
        if(!(Math.abs(det)>1e-12))break;
        let ds=-(d*R.r[0]-b*R.r[1])/det,dof=-(-c*R.r[0]+a*R.r[1])/det;const m=Math.hypot(ds,dof);if(m>8){ds*=8/m;dof*=8/m;}
        s+=ds;off+=dof;R=resid(s,off,S);
      }
      return {s,off,R,deg:Math.asin(Math.min(1,Math.hypot(...R.r)))*180/Math.PI};};
    const good=(q)=>q.R.c>0&&q.deg<=.2&&q.s>-1.5&&onBand(q.off);   // the eye is at s = -2
    // second start, for a source on another stretch of road (a switchback below): the same split taken over the road under the SOURCE (its height, its
    // tangent), placed in that road's (s, off) by its local frame
    const lampFoot=(S)=>{const f=A.frame(S[0],S[1]);if(!f)return null;const zr=A.height(f.s,f.off),hL=S[2]-zr,he=eyeW[2]-zr;if(!(hL>0)||!(he>0))return null;
      const k=he/(he+hL),P=[eyeW[0]+k*(S[0]-eyeW[0]),eyeW[1]+k*(S[1]-eyeW[1])],F=A.at(f.s,f.off).p,dx=P[0]-F[0],dy=P[1]-F[1];
      return {s:f.s+dx*f.t[0]+dy*f.t[1],off:f.off-dx*f.t[1]+dy*f.t[0]};};
    // MULTIMIRROR (12-01, Anya's pose 1954 m: an oncoming car across a dip has two exact reflections, one on the near downslope and one in the dip): every
    // distinct reflection. Newton from several starts (the car-plane mirror split, the split over the source's own road, the lamp-foot frame, and
    // on the line from the eye to the source's foot: three points; starts within 1 m of an earlier one are skipped, and a solve heading for a reflection
    // already found stops); each converged point is kept if good and seen by both the eye and the source; duplicates (< 0.3 m) merge.
    // Each gets g = the reflected bundle's spreading: the source's solid angle over the bundle's area at the eye (finite differences of the reflected rays,
    // step 0.1 m). On a plane g = 1 / (unfolded path)^2, the flat law; a hollow focuses (g larger), a crest spreads (g smaller). Capped at 10 x the flat law
    // (a caustic: a point source focused exactly on the eye is infinite).
    // terrain test for a reflection's two legs: a sample every ~1.5 m (8..64; blocked() always takes 64, and dominated the cost)
    const blockedR=(a,b)=>{const L=Math.hypot(...sub(b,a)),N=Math.max(8,Math.min(64,Math.ceil(L/1.5)));for(let k=1;k<N;k++){const t=k/N,q=a.map((x,i)=>x+(b[i]-x)*t),f=A.frame(q[0],q[1]);if(f&&A.height(f.s,f.off)>q[2]+.02)return true;}return false;};
    const spread=(s,off,S)=>{const h=.1,E=eyeW,P0=A.surface(s,off),d0=unit(sub(E,P0.p));
      const ray=(ss,oo)=>{const f=A.surface(ss,oo),u=unit(sub(f.p,S)),un=dot(u,f.normal),d=u.map((v,i)=>v-2*un*f.normal[i]),t=dot(sub(E,f.p),d0)/dot(d,d0);return {u,X:f.p.map((v,i)=>v+t*d[i])};};
      const a=ray(s+h,off),b=ray(s-h,off),c=ray(s,off+h),e=ray(s,off-h);
      const us=sub(a.u,b.u),uo=sub(c.u,e.u),Xs=sub(a.X,b.X),Xo=sub(c.X,e.X),jL=Math.hypot(...cross(us,uo)),jX=Math.hypot(...cross(Xs,Xo));
      const R=Math.hypot(...sub(E,P0.p))+Math.hypot(...sub(S,P0.p)),flat=1/(R*R);
      return jX>0?Math.min(10*flat,jL/jX):10*flat;};
    function mirrors(x,y,z,dbg){
      const S=toW([x,y,z]),starts=[],F=A.frame(S[0],S[1]);
      if(W&&F&&!dbg)return warmMirrors(x,y,z,S,F);
      if(z>0){const k=eyeC[2]/(eyeC[2]+z),g=A.frame(...toW([eyeC[0]+k*(x-eyeC[0]),eyeC[1]+k*(y-eyeC[1]),0]).slice(0,2));if(g)starts.push(g);}
      const g1=flatFoot(x,y,z);if(g1)starts.push(g1);const g2=lampFoot(S);if(g2)starts.push(g2);
      if(F)for(const t of [.15,.4,.7])starts.push({s:-2+t*(F.s+2),off:eyeC[1]+t*(F.off-eyeC[1])});
      const found=[];let best=null;
      const tried=[];
      for(const g of starts){if(tried.some(t=>Math.abs(t.s-g.s)<1&&Math.abs(t.off-g.off)<1))continue;tried.push(g);const q=newton(g.s,g.off,S,found);if(q.dup)continue;if(!best||q.deg<best.deg)best=q;if(!good(q)||found.some(r=>Math.abs(r.s-q.s)<.3&&Math.abs(r.off-q.off)<.3))continue;
        const p=q.R.f.p,n=q.R.f.normal,lift=p.map((v,i)=>v+.05*n[i]);if(blockedR(eyeW,lift)||blockedR(lift,S)){if(dbg)dbg.hidden=(dbg.hidden||0)+1;continue;}
        found.push({s:q.s,off:q.off,p,n});}
      if(dbg)Object.assign(dbg,{starts:starts.length,images:found.length},best?{s:best.s,off:best.off,deg:best.deg}:{}),found.length||(dbg.why=starts.length?'no reflection on the road band':'source not above its road');
      return found.map(r=>({p:toCar(r.p),n:toCar(r.n),g:spread(r.s,r.off,S),s:r.s,off:r.off}));
    }
    // STREAKHOLD (12-25): the finished streak of a source, kept with its reflections. hold() hands it back turned to where the source is now, or null when it is due
    // (every third frame, by the source's id), new, or has come more than 4 % nearer or 2 degrees round since. cd: the source's strength toward the eye (0: not known).
    const HOLD_EVERY=3,srcKey=S=>{const F=A.frame(S[0],S[1]);return F?[A.dist+F.s,F.off,S[2]+(A.zAbs||0)]:null;};
    const matchOf=(list,key,free)=>{let hit=null,bd=2.5;for(const e of list){if(free&&e.used)continue;const d=Math.hypot(e.key[0]-key[0],e.key[1]-key[1],e.key[2]-key[2]);if(d<bd){bd=d;hit=e;}}return hit;};
    function hold(x,y,z,cd){
      const key=srcKey(toW([x,y,z])),e=key&&matchOf(W.prev,key,true);if(!e||!e.streak||(W.n+e.id)%HOLD_EVERY===0)return null;
      const k=e.streak,r=Math.hypot(x-eyeC[0],y-eyeC[1]),az=Math.atan2(y-eyeC[1],x-eyeC[0]),da=az-k.az;if(!(Math.abs(r/k.r-1)<.04)||!(Math.abs(da)<.035)||(cd>0)!==(k.cd>0))return null;
      e.used=true;W.next.push({id:e.id,key,roots:e.roots,streak:k});W.held=(W.held||0)+1;
      const c=Math.cos(da),s=Math.sin(da),g=cd>0?cd/k.cd:1;return k.rows.map(q=>{const o=q.slice();o[0]=q[0]*c-q[1]*s;o[1]=q[0]*s+q[1]*c;o[3]=q[3]*g;return o;});}
    function keep(x,y,z,cd,rows){const key=srcKey(toW([x,y,z])),e=key&&matchOf(W.next.slice(-1),key,false);if(e)e.streak={rows,cd,r:Math.hypot(x-eyeC[0],y-eyeC[1]),az:Math.atan2(y-eyeC[1],x-eyeC[0])};}
    function warmMirrors(x,y,z,S,F){
      const key=[A.dist+F.s,F.off,S[2]+(A.zAbs||0)];let old=null,bd=2.5;
      for(const e of W.prev){if(e.used)continue;const d=Math.hypot(e.key[0]-key[0],e.key[1]-key[1],e.key[2]-key[2]);if(d<bd){bd=d;old=e;}}
      if(old)old.used=true;const id=old?old.id:W.ids++;let roots=null;
      if(old&&(W.n+id)%WARM_EVERY){roots=[];W.warm++;
        for(const r of old.roots){const q=newton(r.S+r.dS-A.dist,r.off+r.dO,S,roots);if(q.dup||!good(q)){roots=null;break;}roots.push({s:q.s,off:q.off,R:q.R,was:r});}}
      if(!roots){roots=[];W.hunts++;const starts=[],tried=[];
        if(z>0){const k=eyeC[2]/(eyeC[2]+z),g=A.frame(...toW([eyeC[0]+k*(x-eyeC[0]),eyeC[1]+k*(y-eyeC[1]),0]).slice(0,2));if(g)starts.push(g);}
        const g1=flatFoot(x,y,z);if(g1)starts.push(g1);const g2=lampFoot(S);if(g2)starts.push(g2);
        for(const t of [.15,.4,.7])starts.push({s:-2+t*(F.s+2),off:eyeC[1]+t*(F.off-eyeC[1])});
        for(const g of starts){if(tried.some(t=>Math.abs(t.s-g.s)<1&&Math.abs(t.off-g.off)<1))continue;tried.push(g);const q=newton(g.s,g.off,S,roots);
          if(!q.dup&&good(q)&&!roots.some(r=>Math.abs(r.s-q.s)<.3&&Math.abs(r.off-q.off)<.3))roots.push({s:q.s,off:q.off,R:q.R});}
        if(old)for(const r of roots)r.was=old.roots.find(o=>Math.hypot(o.S+o.dS-A.dist-r.s,o.off+o.dO-r.off)<1);}
      W.next.push({id,key,roots:roots.map(r=>({S:A.dist+r.s,off:r.off,dS:r.was?A.dist+r.s-r.was.S:0,dO:r.was?r.off-r.was.off:0}))});
      const out=[];
      for(const r of roots){const p=r.R.f.p,n=r.R.f.normal,lift=p.map((v,i)=>v+.05*n[i]);if(blockedR(eyeW,lift)||blockedR(lift,S))continue;out.push({p:toCar(p),n:toCar(n),g:spread(r.s,r.off,S),s:r.s,off:r.off});}
      return out;
    }
    function mirror(x,y,z,dbg){const m=mirrors(x,y,z,dbg);return m.length?m[0]:null;}   // the first reflection (diagnostics, the streak's occlusion test)
    function line(x,y,z,deps){
      const hx=x-eyeC[0],hy=y-eyeC[1],d=Math.hypot(hx,hy),ux=hx/d,uy=hy/d;
      return deps.map(dl=>{const u=eyeC[2]/Math.tan(dl),w=toW([eyeC[0]+u*ux,eyeC[1]+u*uy,0]),f=A.frame(w[0],w[1]);if(!f)return null;const q=A.surface(f.s,f.off);return {p:toCar(q.p),n:toCar(q.normal),off:f.off,lat:toCar([-f.t[1],f.t[0],0]),lo:-Lw/2,hi:1.5*Lw};});
    }
    return W?{mirror,mirrors,line,hold,keep}:{mirror,mirrors,line};
  }
  function glareSources(obs,dist,A,opts){
    opts=opts||{};
    const a=attitude(dist, A.touge, A),axes=[a.forward,a.left,a.up],eye=apply(axes,[-2,.37,1.2]),sources=[];   // eye and obs are both world frame here
    const ribbon=opts.wetVeil&&opts.wetGlareFlat!==true&&A.touge?ribbonGlare(A,axes,eye,[-2,.37,1.2],opts.glareReuse==='on'):undefined;   // RIBBONGLARE (wetGlareFlat: the old flat mirror)
    for(const ob of obs)if(D.glareEmitter(ob) && !blocked(A,eye,[ob.x,ob.y,ob.z]) && !D.occluded([ob.x,ob.y,ob.z],eye,obs)){
      const p=[ob.x,ob.y,ob.z],q=axes.map(v=>dot(p,v)),n=axes.map(v=>dot([ob.nx,ob.ny,ob.nz||0],v)),hc=opts.wetGlareEllipse===true&&ob.beamCdAt;sources.push(hc?{...ob,x:q[0],y:q[1],z:q[2],nx:n[0],ny:n[1],nz:n[2],cdAt:(P)=>hc(apply(axes,P))}:{...ob,x:q[0],y:q[1],z:q[2],nx:n[0],ny:n[1],nz:n[2]});   // ELLCD: the beam toward a car-frame point
    }
    const lights=[];
    for(const L of opts.lights||[]){
      const hidden=blocked(A,eye,[L.x,L.y,L.z])||!D.lightVisible(L,eye,obs);
      if(hidden&&!ribbon)continue;   // WETREFL: with the ribbon glare a hidden lamp still goes through, for its reflection only
      const q=axes.map(v=>dot([L.x,L.y,L.z],v));lights.push(ribbon?{...L,x:q[0],y:q[1],z:q[2],eyeCd:D.lampEyeCd(L,eye,opts),hidden,cdAt:(P)=>D.lampEyeCd(L,apply(axes,P),opts)}:{...L,x:q[0],y:q[1],z:q[2],eyeCd:D.lampEyeCd(L,eye,opts)});
    }
    // WETREFL: the reflection path (lamp -> road point -> eye) against the world's objects, in the world frame (terrain is ribbon.mirror's job)
    const reflBlocked=ribbon?(Lc,Pc)=>{const Lw=apply(axes,Lc),Pw=apply(axes,Pc),Pu=[Pw[0],Pw[1],Pw[2]+.05];return D.occluded(Lw,Pw,obs,1.5)||D.occluded(Pu,eye,obs);}:undefined;
    return D.glareSources(sources,[-2,.37,1.2],undefined,{lights,streakLimit:opts.streakLimit,lampClass:opts.lampClass,lampKind:opts.lampKind,wetVeil:opts.wetVeil,wetness:opts.wetness,wetSheen:opts.wetSheen,wetBouncePlane:opts.wetBouncePlane,dryStreaks:opts.dryStreaks,drySoft:opts.drySoft,roadFilm:opts.roadFilm,roadSurfaces:opts.roadSurfaces,roadSurface:opts.roadSurface,wetModel:opts.wetModel,wetGain:opts.wetGain,wetAlong:opts.wetAlong,wetAcross:opts.wetAcross,wetTail:opts.wetTail,wetRoughDry:opts.wetRoughDry,wetVeilStreak:opts.wetVeilStreak,streakOcclusion:opts.streakOcclusion,A,ribbon,reflBlocked,wetGlareFlat:opts.wetGlareFlat,wetGlareEllipse:opts.wetGlareEllipse});   // wetVeil (4-N) passes through, as in the flat scenes; so do the dry-streak floor and road surface (they were dropped on the pass)
  }
  function eyeLux(p, car) {
    const A=p.A, q=A.surface(car.rel,car.off,1.1), a=attitude(A.dist, A.touge, A), axis=[a.forward,a.left,a.up], dot=(v,w)=>v.reduce((s,x,i)=>s+x*w[i],0);
    let E=0;
    for(const lamp of p.lamps){const L=[0,0,0];for(let j=0;j<3;j++)for(let i=0;i<3;i++)L[j]+=lamp[i]*axis[i][j];
      const d=q.p.map((x,i)=>x-L[i]), r2=dot(d,d), local=axis.map(v=>dot(d,v)), incidence=(d[0]*q.t[0]+d[1]*q.t[1]+d[2]*q.t[2])/Math.sqrt(r2*(1+q.grade*q.grade));
      if(incidence<=0 || local[0]<=0)continue;
      let blocked=false;
      for(let k=1;k<32;k++){const t=k/32,x=L[0]+d[0]*t,y=L[1]+d[1]*t,f=A.frame(x,y);if(A.height(f.s,f.off)>L[2]+d[2]*t+.02){blocked=true;break;}}
      if(!blocked)E+=D.ownBeamAt(p,...local,lamp[1])*incidence/r2;
    }return E;
  }
  // TOWN (option distantLights, 11-30): the car's pose in ABSOLUTE route coordinates (tile 0 starts at the origin heading +x), for scenery
  // fixed in the world beyond the ribbon. tileRoute's frame is the car's own (origin and heading reset each frame), so this walks the same
  // arcs (curveSections) from station 0. Returns { x, y, a } (metres, radians). O(dist / 200) arcs; ~70 at 14 km.
  function absPose(dist) {
    const secs = RF.DriveAnim.curveSections; let x = 0, y = 0, a = 0;
    for (let k = 0; k <= Math.floor(dist / 200); k++) for (const [s, len, c] of secs(tile(0, k))) {
      const u = Math.max(0, Math.min(len, dist - s)); if (!(u > 0)) return { x, y, a };
      if (c) { x += (Math.sin(a + c * u) - Math.sin(a)) / c; y += (Math.cos(a) - Math.cos(a + c * u)) / c; } else { x += u * Math.cos(a); y += u * Math.sin(a); }
      a += c * u; if (u < len) return { x, y, a };
    }
    return { x, y, a };
  }
  // utility poles (drive-three-furnmesh.js upole()): the three conductors' insulator tops [y, z], and the phone / data bundles below them [y, z, radius, sag at 50 m]; y points to the road
  const POLE_ATT = [[-1.05, 10.54], [0, 11.18], [1.05, 10.54]], POLE_TEL = [[.17, 5.9, .026, .9], [.17, 6.25, .018, .8], [.17, 6.65, .022, .75]];
  RF.Touge = { pastShoulder, POLE_ATT, POLE_TEL, get glareWarm() { return WARM; }, resetGlareWarm() { WARM = null; }, useBody, bodyRoad, get body() { return BODY; }, usePlan, get plan() { return PLAN; }, get ground() { return GROUND; }, signPlan, delineatorPlan, TD_WIDE, terrainDetail, tdProfile, tdColumns, tdReach, tdSeam, tdFlats, tdWide, ribbonGlare, elevate, absPose, curvature: s => RF.DriveAnim.curvatureAt({ tiles: { mountain: true } }, s), glareSources, blocked, eyeLux, PERIOD, curves, kinds, tile, profile, bank, terrain, route, attitude, lift, world, activate, crestDeer, lampSpots };
})(typeof self !== 'undefined' ? self : globalThis);
