/* THE 3D CABIN (cabinStyle '3d'; 12-25, Anya: "try building the cabin view"). A modelled dashboard, wheel, pillars, door and mirrors drawn in front of the picture (and of the wet
   windscreen), in light units, so the exposure treats it like everything else. Street lamps and other cars' headlamps light it, and only where their light comes in through a window:
   the patches sweep over the dash as we pass a lamp. The mirrors show the headlamps of cars behind us and nothing else of the road.
   Drawn at least 87 degrees wide whatever the view angle, as games do with a cockpit: at 60 degrees the instruments would be below the picture. Shapes, albedos and screen brightness are TUNING values (look).
   Axes as the car's: x ahead, y left, z up, metres, the driver's eye at the origin (left-hand drive; a mirrored picture makes it right-hand drive). */
(function (root) {
  'use strict';
  const RF = root.RF, MID = -.37, LEFT = .35, RIGHT = -1.09, WIDE = .95, MAXL = 8, MAXB = 6;
  const M = { dash: 0, face: 1, cluster: 2, screen: 3, wheel: 4, mirror: 5, cloth: 6, satin: 7, strip: 8, vent: 9 };
  const WHEEL = { c: [.445, 0, -.300], tilt: .42, R: .182, r: .0155 }, GLASS = { base: [.98, -.20], top: [.25, .20] };
  const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
  let GEO = null;
  // { data: x y z nx ny nz u v mat (9 floats a vertex, three a triangle), n: vertices, block: triangles that can hide a lamp }
  function geometry() {
    if (GEO) return GEO; const out = [], block = [];
    const tri = (P, N, U, m, hide) => { for (let i = 0; i < 3; i++) out.push(...P[i], ...N[i], ...(U ? U[i] : [0, 0]), m); if (hide) block.push(P); };
    const quad = (P, N, m, hide, U) => { tri([P[0], P[1], P[2]], [N[0], N[1], N[2]], U && [U[0], U[1], U[2]], m, hide); tri([P[0], P[2], P[3]], [N[0], N[2], N[3]], U && [U[0], U[2], U[3]], m, hide); };
    const face = (P, m, hide, U) => { let n = unit(cross(sub(P[1], P[0]), sub(P[2], P[0]))); if (dot(n, P[0]) > 0) n = n.map((v) => -v); quad(P, [n, n, n, n], m, hide, U); };   // every face looks at the driver
    // a profile (x, z) drawn out along y; normals smoothed along it; bow(y): how far the middle stands forward of the ends
    const extrude = (prof, y0, y1, steps, m, hide, shape = (x, y, z) => [x, y, z]) => {
      const nrm = prof.map((p, i) => { const a = prof[Math.max(0, i - 1)], b = prof[Math.min(prof.length - 1, i + 1)], n = unit([b[1] - a[1], 0, a[0] - b[0]]); return n[2] < -.2 || (Math.abs(n[2]) <= .2 && n[0] > 0) ? n.map((v) => -v) : n; });
      for (let j = 0; j < steps; j++) { const a = y0 + (y1 - y0) * j / steps, b = y0 + (y1 - y0) * (j + 1) / steps;
        for (let i = 0; i + 1 < prof.length; i++) quad([shape(prof[i][0], a, prof[i][1]), shape(prof[i + 1][0], a, prof[i + 1][1]), shape(prof[i + 1][0], b, prof[i + 1][1]), shape(prof[i][0], b, prof[i][1])], [nrm[i], nrm[i + 1], nrm[i + 1], nrm[i]], m, hide); }
    };
    const tube = (pts, r, seg, m, ref) => { const ring = pts.map((p, i) => { const t = unit(sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)])), a = unit(cross(t, ref || [0, 0, 1])), b = cross(t, a); return Array.from({ length: seg + 1 }, (_, k) => { const h = 2 * Math.PI * k / seg, n = a.map((v, q) => v * Math.cos(h) + b[q] * Math.sin(h)), rr = Array.isArray(r) ? r[i] : r; return [p.map((v, q) => v + rr * n[q]), n]; }); });
      for (let i = 0; i + 1 < ring.length; i++) for (let k = 0; k < seg; k++) { const a = ring[i][k], b = ring[i][k + 1], c = ring[i + 1][k + 1], d = ring[i + 1][k]; quad([a[0], b[0], c[0], d[0]], [a[1], b[1], c[1], d[1]], m, false); } };
    const bow = (x, y, z) => { const e = Math.max(0, Math.abs(y - MID) - .45) / .3; return [x - .05 * e * e * (x > .9 ? 3 : .4), y, z - .012 * e * e]; };
    // dash: pad from the glass to a rolled lip, then the face and knee roll
    extrude([[1.02, -.215], [.90, -.200], [.78, -.200], [.70, -.206], [.655, -.216], [.635, -.230], [.632, -.246]], LEFT, RIGHT, 18, M.dash, true, bow);
    extrude([[.632, -.246], [.650, -.252], [.655, -.262]], LEFT, RIGHT, 18, M.satin, true, bow); extrude([[.655, -.262], [.640, -.330], [.600, -.350], [.590, -.60]], LEFT, RIGHT, 18, M.face, true, bow);
    // a thin line of ambient light under the lip, passenger side
    face([[.6315, -.60, -.2475], [.6315, -1.05, -.2475], [.633, -1.05, -.2515], [.633, -.60, -.2515]], M.strip, false);
    // instrument hood and the screen under it
    { const hood = []; for (let i = 0; i <= 12; i++) { const a = Math.PI * i / 12; hood.push([.205 * Math.cos(a), -.205 + .032 * Math.pow(Math.sin(a), .45)]); }
      for (let i = 0; i < 12; i++) { const [y0, z0] = hood[i], [y1, z1] = hood[i + 1], n = unit([0, -(z1 - z0) * Math.sign(y1 - y0), Math.abs(y1 - y0)]), a = [.79, y0, Math.min(z0, -.200)], b = [.79, y1, Math.min(z1, -.200)], c = [.560, y1, z1], d = [.560, y0, z0]; quad([a, b, c, d], [n, n, n, n], M.dash, true); face([[.560, y0, z0], [.560, y1, z1], [.562, y1, z1 - .010], [.562, y0, z0 - .010]], M.satin, true); }
      face([[.615, .195, -.186], [.615, -.195, -.186], [.600, -.195, -.350], [.600, .195, -.350]], M.face, true);
      face([[.608, .180, -.192], [.608, -.180, -.192], [.594, -.180, -.322], [.594, .180, -.322]], M.cluster, false, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      face([[.560, .205, -.205], [.70, .205, -.205], [.600, .205, -.36], [.570, .205, -.36]], M.dash, true); face([[.560, -.205, -.205], [.70, -.205, -.205], [.600, -.205, -.36], [.570, -.205, -.36]], M.dash, true); }
    // the centre screen, turned a little to the driver
    { const c = [.625, MID - .01, -.232], hw = .135, hh = .076, turn = .14, tip = .16, X = [Math.sin(turn), Math.cos(turn), 0], Zv = [Math.sin(tip), 0, Math.cos(tip)], at = (u, v, back = 0) => [c[0] + X[0] * u + Zv[0] * v + back, c[1] + X[1] * u, c[2] + Zv[2] * v]; const e = .007;
      face([at(hw + e, hh + e, .004), at(-hw - e, hh + e, .004), at(-hw - e, -hh - e, .004), at(hw + e, -hh - e, .004)], M.satin, true); face([at(hw, hh), at(-hw, hh), at(-hw, -hh), at(hw, -hh)], M.screen, false, [[0, 0], [1, 0], [1, 1], [0, 1]]); }
    // air vents
    for (const [y, w] of [[.285, .05], [-.62, .08], [-.98, .06]]) { const e = Math.max(0, Math.abs(y - MID) - .45) / .3, dx = .05 * e * e * .4; face([[.628 - dx, y + w, -.262], [.628 - dx, y - w, -.262], [.618 - dx, y - w, -.318], [.618 - dx, y + w, -.318]], M.vent, false, [[0, 0], [1, 0], [1, 1], [0, 1]]); }
    // windscreen pillars, header rail, door top and window frame
    for (const sd of [1, -1]) { const y = sd > 0 ? LEFT : RIGHT, i = -sd, base = [1.0, y + .03 * sd, -.215], top = [.22, y - .09 * sd, .235];
      const w = .045, A = [base[0], base[1] + i * w, base[2]], B = [top[0], top[1] + i * w * .8, top[2]], C = [base[0] - .12, y + .02 * sd, base[2]], E2 = [top[0] - .12, top[1] - i * .01, top[2]], n0 = unit([-.55, i, .1]), n1 = unit([-.1, i, .1]);
      quad([A, B, E2, C], [n0, n0, n1, n1], M.cloth, true); face([A, B, [B[0] + .05, B[1] - i * .02, B[2]], [A[0] + .05, A[1] - i * .02, A[2]]], M.face, true);
      extrude([[y + .02 * sd, -.200], [y - .035 * sd, -.196], [y - .055 * sd, -.215], [y - .05 * sd, -.30], [y - .02 * sd, -.60]].map((p) => p), 0, 1, 1, M.face, false, (yy, t, z) => [.90 - 1.4 * t, yy, z]);
      for (const [a, b, z0, z1] of [[y + .02 * sd, y - .035 * sd, -.200, -.196], [y - .035 * sd, y - .055 * sd, -.196, -.215], [y - .055 * sd, y - .02 * sd, -.215, -.60]]) face([[.90, a, z0], [.90, b, z1], [-.5, b, z1], [-.5, a, z0]], z0 > -.21 ? M.dash : M.face, true); }
    face([[.25, LEFT, .20], [.25, RIGHT, .20], [.10, RIGHT, .25], [.10, LEFT, .25]], M.cloth, true);
    // mirrors: each glass is turned so the driver sees straight back in its middle
    const mirror = (c, hw, hh, out_, round, m) => { const v = unit(c), n = unit(sub([-1, out_, -.02], v)), X = unit(cross([0, 0, 1], n)), Z = cross(n, X), ring = (s, back) => Array.from({ length: 33 }, (_, k) => { const a = 2 * Math.PI * k / 32, p = (q) => Math.sign(q) * Math.pow(Math.abs(q), round), u = hw * s[0] * p(Math.cos(a)), w = hh * s[1] * p(Math.sin(a)); return c.map((q, i) => q + X[i] * u + Z[i] * w - n[i] * back); });
      const g = ring([1, 1], 0), f = ring([1 + .008 / hw, 1 + .008 / hh], 0), b = ring([.8, .8], .035); for (let k = 0; k < 32; k++) { tri([c, g[k], g[k + 1]], [n, n, n], null, M.mirror, false); quad([g[k], f[k], f[k + 1], g[k + 1]], [n, n, n, n], M.face, false); const s = unit(sub(f[k], c)); quad([f[k], b[k], b[k + 1], f[k + 1]], [s, s, s, s], M.face, false); block.push([c, f[k], f[k + 1]]); } return n; };
    const nIn = mirror([.56, MID, .118], .115, .030, .02, .55, 0), nDoor = mirror([.80, .60, -.150], .085, .058, .10, .6, 1); tube([[.60, MID, .135], [.52, MID, .185]], .009, 8, M.face, [0, 1, 0]); tube([[.83, .55, -.20], [.84, .42, -.225]], [.022, .016], 8, M.face, [0, 0, 1]);
    // wheel: modelled flat (x = depth), turned and tilted in the vertex shader. mat + 100 marks it
    const at = out.length; { const { R, r } = WHEEL, rim = Array.from({ length: 65 }, (_, k) => { const a = 2 * Math.PI * k / 64; return [0, R * Math.sin(a), R * Math.cos(a) * (Math.cos(a) < -.80 ? .80 / -Math.cos(a) : 1)]; }); tube(rim, r, 12, M.wheel, [1, 0, 0]);
      for (const s of [1, -1]) { face([[-.004, s * (R - .008), .022], [.014, s * .06, .030], [.014, s * .06, -.030], [-.004, s * (R - .012), -.012]], M.wheel, false); face([[-.008, s * (R - .035), .015], [.008, s * .075, .020], [.008, s * .075, -.018], [-.008, s * (R - .035), -.007]], M.satin, false); }
      face([[.014, .022, -.04], [.014, -.022, -.04], [-.002, -.018, -R * .8 + .008], [-.002, .018, -R * .8 + .008]], M.satin, false);
      const hub = Array.from({ length: 33 }, (_, k) => { const a = 2 * Math.PI * k / 32, p = (q) => Math.sign(q) * Math.pow(Math.abs(q), .7); return [.012, .075 * p(Math.sin(a)), .052 * p(Math.cos(a)) - .006]; }); for (let k = 0; k < 32; k++) tri([[-.012, 0, -.004], hub[k], hub[k + 1]], [[-1, 0, 0], unit([-.6, hub[k][1] * 9, hub[k][2] * 12]), unit([-.6, hub[k + 1][1] * 9, hub[k + 1][2] * 12])], null, M.wheel, false); }
    for (let i = at + 8; i < out.length; i += 9) out[i] += 100;
    return GEO = { data: new Float32Array(out), n: out.length / 9, block, mirrors: { inside: nIn, door: nDoor } };
  }
  const span = (tanH, tanV) => { const s = Math.max(1, WIDE / tanH, .5 / tanV); return [tanH * s, tanV * s]; };
  // how much of a lamp in direction d (car axes) the cabin lets through to the eye, 0..1: five rays a little apart, so a lamp slides behind a pillar instead of switching off
  function clear(d, tanH, tanV) {
    if (!(d[0] > 0)) return 1; const [cH, cV] = span(tanH, tanV), B = geometry().block; let open = 0;
    for (const [a, b] of [[0, 0], [.012, 0], [-.012, 0], [0, .012], [0, -.012]]) { const v = [1, (d[1] / d[0] + a) * cH / tanH, (d[2] / d[0] + b) * cV / tanV]; let hit = false;
      for (const [p, q, r] of B) { const e1 = sub(q, p), e2 = sub(r, p), h = cross(v, e2), k = dot(e1, h); if (Math.abs(k) < 1e-9) continue; const s = [-p[0], -p[1], -p[2]], u = dot(s, h) / k; if (u < 0 || u > 1) continue; const g = cross(s, e1), w = dot(v, g) / k; if (w < 0 || u + w > 1) continue; if (dot(e2, g) / k > .05) { hit = true; break; } }
      if (!hit) open++; }
    return open / 5;
  }
  const steerAngle = (curvature) => Math.max(-7, Math.min(7, 15 * Math.atan(2.7 * (curvature || 0))));   // wheelbase 2.7 m, 15:1 steering
  const VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aU; layout(location=3) in float aM; uniform vec4 uT; uniform vec3 uWc; out vec3 p, n; out vec2 u; flat out int m;
void main() { p = aP; n = aN; u = aU; float k = aM; if (k > 99.0) { k -= 100.0; float c = cos(uT.z), s = sin(uT.z), a = cos(uT.w), b = sin(uT.w); mat3 turn = mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c), tip = mat3(a, 0.0, -b, 0.0, 1.0, 0.0, b, 0.0, a); p = tip * (turn * p) + uWc; n = tip * (turn * n); }
  m = int(k + 0.5); gl_Position = vec4(-p.y / uT.x, p.z / uT.y, (p.x * 5.05 - 0.5) / 4.95, p.x); }`;
  const FS = `#version 300 es
precision highp float; precision highp int; in vec3 p, n; in vec2 u; flat in int m; out vec4 o;
uniform sampler2D uScr; uniform vec4 uL[${MAXL}]; uniform vec3 uLc[${MAXL}]; uniform vec4 uB[${MAXB}]; uniform vec3 uBc[${MAXB}]; uniform int uNL, uNB; uniform float uAmb, uDome, uLit;
float hash(vec2 q) { vec3 a = fract(vec3(q.xyx) * .1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
float noise(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
float in1(float v, float a, float b, float s) { return smoothstep(a - s, a + s, v) * (1.0 - smoothstep(b - s, b + s, v)); }
/* does light from direction d reach q through a window? The edge blurs with the way from it, as from a lamp a few tens of centimetres across */
float window(vec3 q, vec3 d) {
  vec3 g = vec3(${(GLASS.top[1] - GLASS.base[1]).toFixed(3)}, 0.0, ${(GLASS.base[0] - GLASS.top[0]).toFixed(3)}); float v = 0.0, k = dot(g, d), t;
  if (k > 1e-3) { t = (dot(g, vec3(${GLASS.base[0].toFixed(3)}, 0.0, ${GLASS.base[1].toFixed(3)})) - dot(g, q)) / k; if (t > -.02) { vec3 h = q + d * t; float s = .006 + .02 * max(t, 0.0), e = .09 * (h.z + .2) / .4; v = in1(h.z, ${(GLASS.base[1] - .02).toFixed(3)}, ${(GLASS.top[1] - .02).toFixed(3)}, s) * in1(h.y, ${RIGHT.toFixed(3)} + e, ${LEFT.toFixed(3)} - e, s); } }
  for (int i = 0; i < 2; i++) { float y = i == 0 ? ${LEFT.toFixed(3)} : ${RIGHT.toFixed(3)}; if (d.y * (i == 0 ? 1.0 : -1.0) > 1e-3) { t = (y - q.y) / d.y; if (t > 0.0) { vec3 h = q + d * t; float s = .006 + .02 * t; v = max(v, in1(h.z, -.19, .20, s) * in1(h.x, -.65, .80 - 1.8 * (h.z + .2), s)); } } }
  if (d.x < -.2) { t = (-1.6 - q.x) / d.x; vec3 h = q + d * t; v = max(v, .6 * in1(h.z, -.10, .16, .03) * in1(h.y, -.92, .18, .03)); }
  return v; }
void main() {
  vec3 N = normalize(n), V = normalize(-p); if (dot(N, V) < 0.0) N = -N; vec3 c = vec3(0.0), alb = vec3(.11, .11, .115); float gloss = .10, pw = 14.0;
  if (m == ${M.mirror}) { vec3 r = reflect(-V, N); c = vec3(.35, .42, .55) * uAmb * .12 * smoothstep(-.12, .10, r.z) + vec3(.012);
    for (int i = 0; i < ${MAXB}; i++) { if (i >= uNB) break; float a = acos(clamp(dot(r, uB[i].xyz), -1.0, 1.0)); c += .45 * uBc[i] * uB[i].w * (min(4000.0 * exp(-a * a / 5e-5), 900.0) + 4e-4 / (a * a + 4e-5)); } o = vec4(c, 1.0); return; }
  if (m == ${M.dash}) { float g = noise(vec2(p.x * 900.0, p.y * 900.0)); alb = vec3(.12, .12, .125) * (.82 + .36 * g); float st = abs(p.x - .690); if (st < .0016 && abs(p.y) > .215) alb = mix(vec3(.30, .26, .20), alb, step(.55, fract(p.y * 130.0))); gloss = .05; pw = 6.0; }
  else if (m == ${M.face}) { alb = vec3(.085, .085, .09); gloss = .06; pw = 10.0; }
  else if (m == ${M.cloth}) { alb = vec3(.13, .13, .135) * (.9 + .2 * noise(p.yz * 1400.0 + p.x * 700.0)); gloss = 0.0; }
  else if (m == ${M.satin}) { alb = vec3(.10); gloss = .9; pw = 40.0; }
  else if (m == ${M.wheel}) { alb = vec3(.075) * (.85 + .3 * noise(p.yz * 1100.0)); gloss = .22; pw = 22.0; }
  else if (m == ${M.vent}) { float s = abs(fract(u.y * 5.0) - .5), e = max(abs(u.x - .5) - .485, abs(u.y - .5) - .46); alb = e > 0.0 ? vec3(.12) : vec3(.09) * smoothstep(.12, .42, s); gloss = e > 0.0 ? .8 : .15; }
  else if (m == ${M.cluster} || m == ${M.screen}) { alb = vec3(.006); gloss = .35; pw = 220.0; vec2 q = vec2(u.x, m == ${M.cluster} ? u.y * .361 : .361 + u.y * .562); vec3 t = texture(uScr, q).rgb; c += uLit * pow(t, vec3(2.2)); }
  else if (m == ${M.strip}) c += uLit * vec3(.10, .32, .55);
  float up = .55 + .45 * N.z, fill = uAmb * .22; for (int i = 0; i < ${MAXL}; i++) { if (i >= uNL) break; vec3 d = uL[i].xyz; float E = uL[i].w, w = window(p, d), nl = max(dot(N, d), 0.0), sp = pow(max(dot(N, normalize(d + V)), 0.0), pw) * (pw + 2.0) / 8.0; c += uLc[i] * E * (w * (nl * alb + gloss * .25 * nl * sp) + (d.z > .05 ? .035 : mix(.004, .014, smoothstep(.25, .85, d.x))) * alb) / 3.14159; }   /* the last term is light bounced round the cabin: a car's lamp beside us sits below the window sill, so little of it gets in */
  for (int i = 0; i < ${MAXB}; i++) { if (i >= uNB) break; float w = window(p, uB[i].xyz); c += uBc[i] * uB[i].w * w * max(dot(N, uB[i].xyz), 0.0) * alb / 3.14159; }
  c += alb / 3.14159 * (fill * vec3(.85, .93, 1.1) * up + uDome * vec3(1.0, .9, .72) * up);
  /* the screens light what is near them */
  vec3 s1 = vec3(.655, 0.0, -.26) - p, s2 = vec3(.62, ${MID.toFixed(2)}, -.23) - p; if (m != ${M.cluster} && m != ${M.screen}) c += alb * uLit * (vec3(.6, .75, 1.0) * .0040 * max(dot(N, normalize(s1)), 0.0) / (dot(s1, s1) + .01) + vec3(.6, .75, 1.0) * .0022 * max(dot(N, normalize(s2)), 0.0) / (dot(s2, s2) + .01));
  o = vec4(c, 1.0); }`;
  // the last pass with the cabin in front: it hides the picture, not the glare in the eye. Applied after RF.Rain.withRain and the sharp layer
  function withCabin(s) {
    const a = 'uniform sampler2D uHdr,', b = 'if (uFlip > 0.5) uv.x = 1.0 - uv.x;', c = /vec3 lin = (gWipe \* )?\(/; if (s.split(a).length !== 2 || s.split(b).length !== 2 || !c.test(s)) throw new Error('cabin: the final pass text changed');
    return s.replace(a, 'uniform sampler2D uCabin; ' + a).replace(b, () => b + ' vec4 cab = texture(uCabin, vec2(uv.x, 1.0 - uv.y));').replace(c, (_, w) => 'vec3 lin = (cab.rgb + (1.0 - cab.a) * ' + (w || ''));
  }
  // ---- the screens: a 1024 x 945 picture, instruments above, map below; redrawn at most eight times a second
  let cv = null, stamp = 0, sig = '';
  function screens(s, now) {
    if (!cv) { cv = document.createElement('canvas'); cv.width = 1024; cv.height = 1024; }
    const key = [Math.round(s.speed), s.unit, s.limit, s.left, s.right, s.high, s.flip].join(); if (key === sig && now - stamp < 500 || now - stamp < 125 && now >= stamp && sig) return null; stamp = now; sig = key;
    const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#05070b'; g.fillRect(0, 0, 1024, 1024); const each = (x, w, f) => { g.save(); if (s.flip) { g.translate(2 * x + w, 0); g.scale(-1, 1); } f(); g.restore(); };   // a mirrored picture reads the right way round
    each(0, 1024, () => {
      const dial = (x, r, f, big, small, n) => { g.lineCap = 'butt'; g.lineWidth = 10; g.strokeStyle = '#1d2836'; g.beginPath(); g.arc(x, 200, r, .75 * Math.PI, 2.25 * Math.PI); g.stroke(); g.strokeStyle = '#8fc7ff'; g.beginPath(); g.arc(x, 200, r, .75 * Math.PI, (.75 + 1.5 * Math.max(0, Math.min(1, f))) * Math.PI); g.stroke();
        g.strokeStyle = '#9fb0c4'; g.lineWidth = 3; for (let i = 0; i <= n; i++) { const a = (.75 + 1.5 * i / n) * Math.PI; g.beginPath(); g.moveTo(x + Math.cos(a) * (r - 14), 200 + Math.sin(a) * (r - 14)); g.lineTo(x + Math.cos(a) * (r - 26), 200 + Math.sin(a) * (r - 26)); g.stroke(); }
        g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 92px sans-serif'; g.fillText(big, x, 200); g.fillStyle = '#9fb0c4'; g.font = '30px sans-serif'; g.fillText(small, x, 268); };
      dial(215, 150, s.speed / (s.unit === 'mph' ? 160 : 240), String(Math.round(s.speed)), s.unit, s.unit === 'mph' ? 8 : 12); dial(809, 150, s.power, 'D', 'power', 8);
      if (s.limit) { g.strokeStyle = '#ff5a4d'; g.lineWidth = 9; g.fillStyle = '#fff'; g.beginPath(); g.arc(512, 180, 44, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#111'; g.font = '700 42px sans-serif'; g.fillText(String(s.limit), 512, 183); }
      g.fillStyle = '#5fe39a'; for (const [on, d] of [[s.left, -1], [s.right, 1]]) if (on) { g.beginPath(); g.moveTo(512 + d * 118, 70); g.lineTo(512 + d * 78, 44); g.lineTo(512 + d * 78, 96); g.fill(); } if (s.high) { g.fillStyle = '#58a6ff'; g.font = '700 30px sans-serif'; g.fillText('HIGH', 512, 72); }
    });
    if (s.map) each(0, 1024, () => { g.save(); g.translate(0, 370); g.beginPath(); g.rect(0, 0, 1024, 575); g.clip(); const M_ = RF.Minimap, P = M_.path(s.map.curv, s.map.dist, 80, 420), q = g.clearRect; g.clearRect = () => {}; try { M_.draw(g, 1024, 575, P, M_.marks(s.map.plan, s.map.lap, s.map.dist, 80, 420), [], 420, M_.fit(P, 1024, 575, null)); } finally { g.clearRect = q; } g.restore(); });
    return cv;
  }
  // ---- WebGL: one buffer, one program, one four-sample target at canvas size (resolved into a texture)
  function renderer(gl) {
    let pr = null, vao = null, tex = null, fb = null, rb = null, db = null, rf = null, out = null, W = 0, H = 0; const u = {};
    const init = () => {
      const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error('cabin shader: ' + gl.getShaderInfoLog(x)); gl.attachShader(p, x); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('cabin link: ' + gl.getProgramInfoLog(p));
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace('[0]', '')] = gl.getUniformLocation(p, a.name); } pr = p;
      const G = geometry(); vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, G.data, gl.STATIC_DRAW); for (const [i, n, o] of [[0, 3, 0], [1, 3, 12], [2, 2, 24], [3, 1, 32]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 36, o); }
      tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    };
    const target = (w, h) => {
      if (w === W && h === H) return; for (const x of [rb, db]) if (x) gl.deleteRenderbuffer(x); for (const x of [fb, rf]) if (x) gl.deleteFramebuffer(x); if (out) gl.deleteTexture(out); W = w; H = h;
      const n = Math.min(4, Math.max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) || [0]))); rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.RGBA16F, w, h); db = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, db); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT24, w, h);
      fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, db); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('cabin framebuffer unavailable');
      out = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, out); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); rf = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, rf); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
    };
    // c: { steer, lamps [[x, y, z, lux, r, g, b]] (directions, brightest first), behind (the same), ambient, dome, lit, info } ; leaves the caller's vertex array bound
    return { draw(c, w, h, tanH, tanV, back) {
      if (!pr) init(); const cap = Math.min(1, 1440 / w); w = Math.round(w * cap); h = Math.round(h * cap); target(w, h);   /* a phone's full canvas with four samples would take over 100 MB */ const pic = screens(c.info, performance.now()); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); if (pic) { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, pic); gl.generateMipmap(gl.TEXTURE_2D); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h); gl.colorMask(true, true, true, true); gl.depthMask(true); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.useProgram(pr); gl.bindVertexArray(vao);
      const [cH, cV] = span(tanH, tanV), put = (list, max, a, b) => { const A = new Float32Array(4 * max), B = new Float32Array(3 * max); list.slice(0, max).forEach((q, i) => { A.set(q.slice(0, 4), 4 * i); B.set(q.length > 4 ? q.slice(4, 7) : [1, 1, 1], 3 * i); }); gl.uniform4fv(u[a], A); gl.uniform3fv(u[b], B); return Math.min(max, list.length); };
      gl.uniform1i(u.uNL, put(c.lamps, MAXL, 'uL', 'uLc')); gl.uniform1i(u.uNB, put(c.behind, MAXB, 'uB', 'uBc')); gl.uniform4f(u.uT, cH, cV, c.steer, WHEEL.tilt); gl.uniform3fv(u.uWc, WHEEL.c); gl.uniform1i(u.uScr, 0); gl.uniform1f(u.uAmb, c.ambient); gl.uniform1f(u.uDome, c.dome); gl.uniform1f(u.uLit, c.lit); gl.drawArrays(gl.TRIANGLES, 0, geometry().n);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, rf); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(back); return out; } };
  }
  // street lamps within reach and the headlamps behind us, seen from the driver's seat. axes: the car's forward, left and up in the world the objects are placed in (null: already the car's)
  function lights(placed, objects, axes, eye, lampCd, tint) {
    const dirOf = (o) => { const d = axes ? axes.map((a) => dot(a, [o.x, o.y, o.z])) : [o.x, o.y, o.z], v = sub(d, eye), r = Math.hypot(...v); return [v[0] / r, v[1] / r, v[2] / r, r]; }, lamps = [], behind = [];
    for (const L of placed || []) { const d = dirOf(L); if (d[3] > 60) continue; lamps.push([d[0], d[1], d[2], lampCd(L) / (d[3] * d[3]), ...(RF.Drive.sourceRGB ? RF.Drive.sourceRGB(L.rgb) : L.rgb || [1, 1, 1])]); }
    // cars going our way are built with tail lamps only: their headlamps sit a car's length ahead of those, facing the other way. 1500 cd: a low beam above its cut-off, INFERRED, not a measurement
    for (const o of objects || []) { if (!o.headlamp && !(o.taillamp && !o.chmsl && o.traffic !== undefined)) continue; const h = o.headlamp ? o : { x: o.x - 4.35 * o.nx, y: o.y - 4.35 * o.ny, z: o.z - 4.35 * (o.nz || 0) }, d = dirOf(h);
      if (d[0] < -.3 && d[3] > 5 && d[3] < 160) { const c = (tint && tint(o)) || [1, .95, .88]; behind.push([d[0], d[1], d[2], 1500 / (d[3] * d[3]), c[0], c[1], c[2]]); } }
    const top = (a) => a.filter((q) => q[3] > 1e-4).sort((a_, b) => b[3] - a_[3]); return { lamps: top(lamps), behind: top(behind) };
  }
  RF.Cabin3D = { geometry, clear, steerAngle, withCabin, renderer, lights, span, WHEEL, GLASS, MAXL, MAXB };
})(typeof window !== 'undefined' ? window : globalThis);
