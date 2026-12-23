/* Our car on springs (option suspension, 12-23; Anya: bumps and steering should not feel instantaneous). 3D road only (mountain pass, endless road).
   The body has three springs: height, pitch and roll. The four wheels follow the road; the body follows the wheels late and a little too far, and leans on its own
   from cornering (outward), pulling away (nose up) and braking (nose down). Steering: the car's heading is the road's heading averaged over a stretch either side of
   it, so the turn into a bend builds up instead of starting at once. That part depends on the place only, not on time.
   The result is a pose for RF.Touge.useBody: camera, headlamps, their shadows and the glare all read it there, so the beam moves with the body.
   All numbers are TUNING values in the range of ordinary cars, not one car's data. */
(function (root) {
  'use strict';
  const RF = root.RF = root.RF || {}, G = 9.81, WB = 2.7, TRACK = 1.55, MID = -2.25;   // wheelbase, track, middle of the car behind the route point (which is at the headlamps), metres
  // hz = [height, pitch, roll] natural frequency, z = damping ratio; lean = degrees of roll per g of cornering, dive = degrees of pitch per g; travel = metres to the stops
  const MODES = {
    soft: { hz: [1.15, 1.3, 1.25], z: .32, lean: 5, dive: 2.2, travel: .11, steer: .45 },
    firm: { hz: [1.7, 1.9, 1.9], z: .45, lean: 2.8, dive: 1.2, travel: .07, steer: .3 },
  };
  const STEP = 1 / 120, TYRE = .02, DEG = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // road = { height(S, off), sections(S0, S1) -> [[start, length, curvature], ...] }. What the four wheels say: [mean height, pitch, roll] (roll + = left side up)
  function wheels(road, S) {
    const f = S + MID + WB / 2, r = S + MID - WB / 2, h = TRACK / 2, a = road.height(f, h), b = road.height(f, -h), c = road.height(r, h), d = road.height(r, -h);
    return [(a + b + c + d) / 4, Math.atan((a + b - c - d) / 2 / WB), Math.atan((a + c - b - d) / 2 / TRACK)];
  }
  // [curvature averaged over S +- W, heading averaged over the same stretch minus the heading at S], exact for a road made of arcs
  function steer(road, S, W) {
    let k = 0, yaw = 0;
    for (const [s, len, c] of road.sections(S - W, S + W)) {
      if (!c) continue; const a = clamp(s - S, -W, W), b = clamp(s + len - S, -W, W); if (b <= a) continue; k += c * (b - a);
      const part = (u) => (u >= 0 ? W * u - u * u / 2 : -(W * u + u * u / 2)); yaw += c * (part(b) - part(a));   // the integral of (W - |u|) sign(u)
    }
    return [k / (2 * W), yaw / (2 * W)];
  }
  const reach = (m, v) => Math.max(3, m.steer * v);
  // where the body wants to be: the wheels' plane plus the lean and dive
  const goal = (m, w, ay, ax) => [w[0], w[1] + m.dive * DEG * clamp(ax, -8, 5) / G, w[2] + m.lean * DEG * clamp(ay + G * w[2], -8, 8) / G];
  function settle(road, mode, S, v) {   // at rest on the springs at S, steady speed: the start, and any jump along the road
    const m = MODES[mode], w = wheels(road, S), [k] = steer(road, S, reach(m, v)); return { mode, dist: S, v, ax: 0, w, f: w, x: goal(m, w, v * v * k, 0), r: [0, 0, 0] };
  }
  function step(st, road, mode, S, v, dt) {   // on to station S, reached after dt seconds at speed v
    const m = MODES[mode]; if (!(dt > 0)) return st && st.mode === mode && st.dist === S ? st : settle(road, mode, S, v);
    if (!st || st.mode !== mode || S < st.dist - .01 || S - st.dist > 2 + 1.5 * dt * Math.max(v, st.v)) return settle(road, mode, S, v);
    const n = Math.max(1, Math.ceil(Math.min(dt, .5) / STEP)), h = Math.min(dt, .5) / n, x = st.x.slice(), r = st.r.slice(); let w = st.w, f = st.f, ax = st.ax;   // w = the wheels; f = the same with the tyres' give, whose speed drives the dampers
    const want = clamp((v - st.v) / dt, -8, 5);
    for (let i = 1; i <= n; i++) {
      const s = st.dist + (S - st.dist) * i / n, raw = wheels(road, s), g = 1 - Math.exp(-h / TYRE), was = w, fwas = f; w = raw; f = raw.map((q, j) => fwas[j] + (q - fwas[j]) * g); ax += (want - ax) * (1 - Math.exp(-h / .12));
      const [k] = steer(road, s, reach(m, v)), to = goal(m, w, v * v * k, ax);
      for (let j = 0; j < 3; j++) { const o = 2 * Math.PI * m.hz[j]; r[j] += h * (o * o * (to[j] - x[j] - h * r[j]) + 2 * m.z * o * ((f[j] - fwas[j]) / h - r[j])); x[j] += h * r[j]; }
      const over = x[0] - w[0]; if (Math.abs(over) > m.travel) { x[0] = w[0] + Math.sign(over) * m.travel; const road = (w[0] - was[0]) / h; if ((r[0] - road) * over > 0) r[0] = road; }   // on the stops
    }
    return { mode, dist: S, v, ax, w, f, x, r };
  }
  // the pose RF.Touge.useBody takes. lift = how far the body's zero height is above the road at the route point
  function pose(st, road) {
    const [z, pitch, roll] = st.x, [, yaw] = steer(road, st.dist, reach(MODES[st.mode], st.v)), cp = Math.cos(pitch), sp = Math.sin(pitch), a = Math.cos(roll), b = Math.sin(roll), c = Math.cos(yaw), s = Math.sin(yaw), turn = (v) => [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]];
    return { dist: st.dist, lift: z - MID * Math.tan(pitch) - road.height(st.dist, 0), pitch, roll, yaw, forward: turn([cp, 0, sp]), left: turn([-sp * b, a, cp * b]), up: turn([-sp * a, -b, cp * a]) };
  }
  RF.Suspension = { MODES, wheels, steer, settle, step, pose };
})(typeof globalThis !== 'undefined' ? globalThis : this);
