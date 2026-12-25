/* RAIN (options rainFall, windscreen; 12-25, Anya: "maybe we'll try the rainy weather preset too"). This file: how hard it rains here and now, and the drops and wipers on
   the windscreen, drawn in the last pass over the picture. The falling drops are js/drive-three-rain.js. All of it runs on the drive's own clock, so a paused drive stands still.
   Rates, sizes and drop counts are TUNING values (look). */
(function (root) {
  'use strict';
  const RF = root.RF, TILE = 200;
  // fill: seconds until the glass is as wet as it gets; wipe: seconds from one wipe to the next; sweep: seconds for the blade to go one way
  const RAIN = { light: { amount: .3, fill: 9, wipe: 5.5, sweep: .8 }, steady: { amount: .62, fill: 4, wipe: 2.4, sweep: .7 }, heavy: { amount: 1, fill: 1.6, wipe: 1.15, sweep: .5 } };
  // the stretch of road under a roof near the car: metres ahead of the car [from, to], or null
  function roof(dist) {
    const plan = RF.Touge && RF.Touge.plan; if (!plan) return null;
    for (let k = Math.floor((dist - 20) / TILE); k <= Math.floor((dist + 60) / TILE); k++) { const q = k < 0 ? null : plan.tile(k), e = q && q.event; if (e && e.type === 'tunnel') return [q.s0 + e.a - dist, q.s0 + e.b - dist]; }
    return null;
  }
  // { kind, amount, dist, t, v, roof, glass, cycle, wipe, sweep } or null. glass: how wet the windscreen can get here (dries off in a tunnel); cycle: seconds since the wipers last started
  function state(o, dist, t, v) {
    const r = o && o.gpuRenderer && o.mountainPass && RAIN[o.rainFall]; if (!r) return null;
    const rf = roof(dist), under = rf && rf[0] < 0 && rf[1] > 0, sp = Math.max(3, v || 0), inside = under ? -rf[0] / sp : 0;
    return { kind: o.rainFall, amount: r.amount, fill: r.fill, wipe: r.wipe, sweep: r.sweep, dist, t, v: v || 0, roof: rf, screen: o.windscreen === 'drops' || o.windscreen === 'wipers' ? o.windscreen : 'off', glass: under ? Math.max(0, 1 - inside / 4) : 1, cycle: ((t % r.wipe) + r.wipe) % r.wipe };
  }
  // seconds since the blade last passed a point at `a` of its sweep (0 = parked, 1 = far end). The blade goes out and back once per cycle
  function sinceWipe(a, cycle, wipe, sweep) { const out = a * sweep, back = (2 - a) * sweep; return cycle >= back ? cycle - back : cycle >= out ? cycle - out : cycle + wipe - back; }
  const GLSL = `
uniform vec4 uRainA, uRainB;   /* A: amount x glass, fill s, time s, picture width over height   B: wipers on, cycle s, wipe s, sweep s */
float gWipe = 1.0;
vec3 rh(vec2 q) { vec3 p = fract(vec3(q.xyx) * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yzz) * p.zyx); }
float since(float a) { float o1 = a * uRainB.w, b1 = (2.0 - a) * uRainB.w; return uRainB.y >= b1 ? uRainB.y - b1 : uRainB.y >= o1 ? uRainB.y - o1 : uRainB.y + uRainB.z - b1; }
/* q: x 0..aspect, y 0..1 downwards. Two blades side by side, parked flat at the foot of the glass */
float wiper(vec2 q, out float edge) {
  float best = 1e3; edge = 1.0; float asp = uRainA.w;
  for (int i = 0; i < 2; i++) { vec2 piv = vec2(asp * (i == 0 ? .16 : .60), 1.10), d = q - piv; float L = max(.62 * asp, .8), r = length(d), a = atan(-d.y, d.x) / 2.2;   /* 0 = lying to the right, 1 = 126 degrees round */
    if (r < .12 || r > L || a < 0.0 || a > 1.0) continue;
    best = min(best, since(a));
    float ph = uRainB.y / uRainB.w, at = ph < 1.0 ? ph : ph < 2.0 ? 2.0 - ph : -1.0; if (at >= 0.0) edge = min(edge, smoothstep(.0, .030, abs(a - at) * 2.2 * r)); }
  return best;
}
/* one layer of round drops: each cell may hold one, born at its own moment after the glass was last wiped; returns the shift of the view through it */
vec2 beads(vec2 q, float cell, float age, float share, float seed) {
  vec2 id = floor(q / cell); float cyc = 0.0; vec3 h = rh(id + seed);
  float life = age / uRainA.y; if (h.z > share || h.x * 1.0 > life) return vec2(0);
  float R = cell * (.16 + .26 * h.y) * smoothstep(0.0, .25, life - h.x + .12); vec2 c = (id + .5 + (rh(id + seed + 31.0).xy - .5) * .5) * cell, d = (q - c) * vec2(1.0, .86); float r = length(d) / R; if (r >= 1.0) return vec2(0);
  float k = 1.0 - smoothstep(.72, 1.0, r); return -d * k * (1.4 + 5.0 * r * r);   /* a drop turns the view upside down: the further out, the further across it looks */
}
/* a drop that runs down the glass in jerks, leaving small beads */
vec2 runs(vec2 q, float share) {
  float w = .11, col = floor(q.x / w); vec3 h = rh(vec2(col, 7.0)); float T = uRainA.z * (.05 + .10 * h.y) + h.x * 9.0, n = floor(T), y = fract(T); y += .035 * sin(y * 40.0 + h.z * 6.0); h = rh(vec2(col, n)); if (h.z > share) return vec2(0);
  float x = (col + .5 + .3 * (h.x - .5) + .10 * sin(q.y * 17.0 + h.y * 6.3)) * w; vec2 d = vec2(q.x - x, (q.y - (y * 1.25 - .1)) * .7); float R = .011 + .007 * h.y, r = length(d) / R; vec2 s = vec2(0);
  if (r < 1.0) s = -d * (1.0 - smoothstep(.7, 1.0, r)) * (1.4 + 5.0 * r * r);
  else if (d.y < 0.0 && abs(d.x) < R * .7) { float tr = fract(q.y * 46.0) - .5; vec2 b = vec2(d.x, tr / 46.0); float rb = length(b) / (R * .5); if (rb < 1.0) s = -b * 3.0 * (1.0 - rb) * smoothstep(-.35, 0.0, d.y); }
  return s;
}
vec2 rainLens(vec2 uv) {
  if (uRainA.x <= 0.0) return uv;
  vec2 q = vec2(uv.x * uRainA.w, uv.y); float age = 1e3, edge = 1.0; if (uRainB.x > .5) age = wiper(q, edge);
  float share = uRainA.x; vec2 s = beads(q, .021, age, .75 * share, 3.0); if (s == vec2(0)) s = beads(q + 7.3, .055, age * .8, .5 * share, 11.0); if (s == vec2(0) && age > 1.0) s = runs(q, .55 * share);
  gWipe = mix(.22, 1.0, edge);
  return clamp(uv + s * vec2(1.0 / uRainA.w, 1.0), vec2(.001), vec2(.999));
}
`;
  // the final passes with the glass in front (drive-anim.js): the view bends before anything is looked up, so lamps and their glare bend with it
  function withRain(src) {
    const a = 'void main() {', b = 'if (uFlip > 0.5) uv.x = 1.0 - uv.x;'; if (src.split(a).length !== 2 || src.split(b).length !== 2 || !src.includes('texture(uHdr, uv).rgb')) throw new Error('windscreen: the final pass text changed');
    return src.replace(a, () => GLSL + a).replace(b, () => b + ' uv = rainLens(uv);').replace('vec3 lin = (', 'vec3 lin = gWipe * (');
  }
  const uniforms = (r, w, h) => ({ uRainA: [r.amount * r.glass, r.fill, r.t % 3600, w / h], uRainB: [r.screen === 'wipers' ? 1 : 0, r.cycle, r.wipe, r.sweep] });
  RF.Rain = { RAIN, state, roof, sinceWipe, withRain, uniforms };
})(typeof window !== 'undefined' ? window : globalThis);
