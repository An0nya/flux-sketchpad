/* PROTOTYPE (options meshLamps, meshSigns; branch proto/mesh-trees, 12-02): pass street-lamp poles and warning signs as instanced meshes, on the
   shared furniture kit (drive-three-kitmesh.js). drive-touge.js world() builds the records (world().furn); the traced pole, arm and sign board
   stay in the world marked meshed, for the CPU glare / auto-high-beam users, and leave the GPU draw.

   Lamp ('lamp'): frame x along the road, y from the pole base to the ground under the head (sheared: |y| spans the 0.8 m arm, its z part the
   ground rise, so the housing lands over the traced lens on any bank), z up. Tapered pole, base plate, a curved arm, and a cobra-head housing
   whose lowest point (6.92 m) stays above the light (6.85 m): the street-lamp map looks straight down from the light and clips everything
   above it, so the lamp never shadows its own road. The glowing lens is still the traced 'lamp-head' ellipsoid (glare, AHB and the lamp
   light read it).

   Signs (12-02, placed by drive-touge.js signPlan; the rules are in experiments/halo-perf/sign-rules.md). Frame x along the road (direction of
   travel), y to the left, z up; every board faces back down the road (-x), toward the approaching car. Keys, each -L or -R:
     US (MUTCD): w-turn W1-1, w-curve W1-2, w-rturn W1-3, w-rcurve W1-4, w-winding W1-5, w-hairpin W1-11 (30 in diamonds), w-chev W1-8 chevron,
                 w-plate-NN the W13-1P advisory speed plaque (hangs on the sign's post, no post of its own).
     DE (StVO):  de-103 Kurve, de-105 Doppelkurve (900 mm triangles), de-625 Richtungstafel (the chevron board), de-274-NN the speed limit disc.
   Symbols, borders and digits are flat pieces just in front of the sheeting (3 to 6 mm), so no texture. The sheeting is the msign-* /
   sign-red materials, which scale with the marking R_L. */
import { shapeBuilder, kitMeshes, MAT } from './drive-three-kitmesh.js';
const POLE = MAT('pole'), BACK = MAT('sign-back'), DARK = MAT('cloth-dark'), YEL = MAT('msign-yellow'), WHITE = MAT('msign-white'), RED = MAT('sign-red');   // sheeting on the marking R_L (drive.js)

function lamp() {
  const B = shapeBuilder();
  B.box(-0.14, 0.14, -0.14, 0.14, -0.05, 0.025, POLE);                                         // base plate
  B.tube([[0, 0, -0.3], [0, 0, 3.3], [0, 0, 6.6]], [0.085, 0.07, 0.055], 8, POLE);              // tapered pole
  const arm = [], ar = [];
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI / 2; arm.push([0, 0.3 - 0.3 * Math.cos(a), 6.6 + 0.3 * Math.sin(a)]); ar.push(0.045 - 0.006 * i / 6); }
  arm.push([0, 0.46, 6.93], [0, 0.62, 6.955]); ar.push(0.036, 0.032);                           // curve up and out, then a slight rise to the head
  B.tube(arm, ar, 8, POLE);
  // cobra-head housing: the upper half of an ellipsoid round the lens (semi-axes 0.32 across, 0.40 along the arm, 0.10 up), open underneath
  const cy = 0.8, z0 = 6.92, NL = 5, NA = 16, base = B.count;
  for (let j = 0; j <= NL; j++) { const t = (j / NL) * Math.PI / 2, rr = Math.cos(t), zz = z0 + 0.1 * Math.sin(t);
    for (let k = 0; k < NA; k++) { const a = 2 * Math.PI * k / NA; B.v(0.32 * rr * Math.cos(a), cy + 0.40 * rr * Math.sin(a), zz, POLE); } }
  for (let j = 0; j < NL; j++) for (let k = 0; k < NA; k++) { const a = base + j * NA + k, b = base + j * NA + (k + 1) % NA; B.quad(a, b, b + NA, a + NA); }
  return B.finish();
}

// ---------- signs. Board coordinates (u, z): u to the viewer's right, z up; the board faces -x (the approaching car), u is -y in the record frame.
const XB = -0.05, XF = XB - 0.003, XE = XB - 0.0045, XS = XB - 0.006;   // back plate, sheeting, border, symbol (toward the car)
const flip = (pts) => pts.map(([u, z]) => [-u, z]);
const fanU = (B, x, pts, m) => B.fan(x, flip(pts), m);
const loop = (B, x, o, n, m) => B.strip(x, flip([...o, o[0]]), flip([...n, n[0]]), m);   // a band between two closed outlines
const ngon = (k, r, zc, a0 = Math.PI / 2) => Array.from({ length: k }, (_, i) => { const a = a0 + i * 2 * Math.PI / k; return [r * Math.cos(a), zc + r * Math.sin(a)]; });
const rect = (w, h, zc) => [[-w / 2, zc + h / 2], [w / 2, zc + h / 2], [w / 2, zc - h / 2], [-w / 2, zc - h / 2]];
// a stroke of half width w along a polyline (board coordinates), as a strip at depth x. Joints are mitred on the bisector of the two segments
// (capped at 2x, so a hairpin reversal does not spike); a polyline whose last point repeats its first is closed (the join wraps).
function stroke(B, x, P, w, m) {
  const closed = P.length > 2 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1e-9, n = P.length, A = [], C = [];
  const dirn = (a, b) => { const du = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(du, dz) || 1; return [du / L, dz / L]; };
  for (let i = 0; i < n; i++) {
    const prev = i > 0 ? P[i - 1] : closed ? P[n - 2] : null, next = i < n - 1 ? P[i + 1] : closed ? P[1] : null;
    const d1 = prev ? dirn(prev, P[i]) : null, d2 = next ? dirn(P[i], next) : null;
    let tu = (d1 ? d1[0] : 0) + (d2 ? d2[0] : 0), tz = (d1 ? d1[1] : 0) + (d2 ? d2[1] : 0); const L = Math.hypot(tu, tz) || 1; tu /= L; tz /= L;
    const k = d1 && d2 ? 1 / Math.max(.5, d1[0] * tu + d1[1] * tz) : 1, nu = -tz, nz = tu;
    A.push([P[i][0] + w * k * nu, P[i][1] + w * k * nz]); C.push([P[i][0] - w * k * nu, P[i][1] - w * k * nz]);
  }
  B.strip(x, flip(A), flip(C), m);
}
const head = (B, x, tip, du, dz, s, m) => fanU(B, x, [tip, [tip[0] - s * du + .8 * s * dz, tip[1] - s * dz - .8 * s * du], [tip[0] - s * du - .8 * s * dz, tip[1] - s * dz + .8 * s * du]], m);
const arcPts = (cu, cz, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cu + r * Math.cos(a), cz + r * Math.sin(a)]; });
const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
// symbols for a RIGHT-hand sign in a box about +-0.32 round (0, 0); left = mirrored. Returns [polyline, head tip, head direction] or a list of polylines (no head).
const SYM = {
  turn: () => [[[-.1, -.32], [-.1, .06], [.17, .06]], [.31, .06], [1, 0]],                                                   // W1-1
  curve: () => [[[-.13, -.32], [-.13, 0], ...arcPts(.04, 0, .17, Math.PI, Math.PI / 2, 6).slice(1), [.15, .17]], [.3, .17], [1, 0]],   // W1-2
  hairpin: () => [[[-.15, -.32], [-.15, .04], ...arcPts(0, .04, .15, Math.PI, 0, 10).slice(1), [.15, -.1]], [.15, -.26], [0, -1]],       // W1-11
  rturn: () => [[[-.15, -.34], [-.15, -.1], [.14, -.1], [.14, .16]], [.14, .31], [0, 1]],                                     // W1-3
  rcurve: () => [Array.from({ length: 13 }, (_, i) => { const z = -.34 + .52 * i / 12; return [-.14 + .28 * smooth((z + .26) / .36), z]; }), [.14, .32], [0, 1]],   // W1-4
  winding: () => [[...Array.from({ length: 25 }, (_, i) => { const z = -.34 + .44 * i / 24; return [.12 * Math.sin(3 * Math.PI * i / 24), z]; }), [0, .17]], [0, .32], [0, 1]],   // W1-5: right, left, right
  kurve: () => [[[-.05, -.2], [-.05, -.04], ...arcPts(.13, -.04, .18, Math.PI, Math.PI * .6, 6).slice(1)]],                    // Zeichen 103: a bent band, no head
  doppel: () => [Array.from({ length: 15 }, (_, i) => { const z = -.2 + .38 * i / 14; return [.09 * Math.sin(2 * Math.PI * i / 14) , z]; })],   // Zeichen 105: right then left
};
function symbol(B, name, dir, zc, s, w) {
  const [P, tip, d] = SYM[name](), pt = ([u, z]) => [dir * u * s, zc + z * s];
  stroke(B, XS, P.map(pt), w * s, DARK);
  if (tip) head(B, XS, pt(tip), dir * d[0], d[1], .15 * s, DARK);
}
// a small stroke font for the plates (digits and M P H): polylines in a 1 wide x 2 tall cell, rounded like a highway face; a repeated first point closes a loop
const arc = (cu, cz, r, a0, a1, k = 10) => arcPts(cu, cz, r, a0, a1, k), PI = Math.PI;
const GLYPH = {
  0: [[...arc(.5, 1.5, .5, 0, PI), ...arc(.5, .5, .5, PI, 2 * PI), [1, 1.5]]],
  1: [[[.2, 1.65], [.6, 2], [.6, 0]]],
  2: [[...arc(.5, 1.5, .5, PI * .95, -PI * .25), [0, 0], [1, 0]]],
  3: [[...arc(.5, 1.52, .48, PI * .85, -PI / 2, 8), ...arc(.5, .5, .5, PI / 2, -PI * .85, 8).slice(1)]],
  4: [[[.78, 0], [.78, 2], [0, .62], [1, .62]]],
  5: [[[.92, 2], [.12, 2], [.06, 1.08], ...arc(.5, .62, .5, PI * .72, -PI * .8, 10)]],
  6: [[[.85, 1.95], ...arc(1.05, .55, 1.05, PI * .62, PI, 6).slice(1), ...arc(.5, .55, .5, PI, 3 * PI, 14).slice(1)]],
  7: [[[0, 2], [1, 2], [.32, 0]]],
  8: [[...arc(.5, 1.5, .44, -PI / 2, 1.5 * PI, 14)], [...arc(.5, .52, .5, PI / 2, 2.5 * PI, 14)]],
  9: [[[.15, .05], ...arc(-.05, 1.45, 1.05, -PI * .38, 0, 6).slice(1), ...arc(.5, 1.45, .5, 0, 2 * PI, 14).slice(1)]],
  S: [[[.92, 1.75], ...arc(.5, 1.5, .5, PI * .3, PI * 1.35, 8), ...arc(.5, .5, .5, PI * .35, -PI * .8, 8)]], E: [[[1, 2], [0, 2], [0, 0], [1, 0]], [[0, 1], [.8, 1]]], D: [[[0, 0], [0, 2], [.4, 2], ...arc(.4, 1.4, .6, PI / 2, 0, 5), ...arc(.4, .6, .6, 0, -PI / 2, 5), [0, 0]]],
  L: [[[0, 2], [0, 0], [.95, 0]]], I: [[[.5, 0], [.5, 2]]], T: [[[0, 2], [1, 2]], [[.5, 2], [.5, 0]]],
  M: [[[0, 0], [0, 2], [.5, .9], [1, 2], [1, 0]]], P: [[[0, 0], [0, 2], [.55, 2], ...arc(.55, 1.5, .5, PI / 2, -PI / 2, 8).slice(1), [0, 1]]], H: [[[0, 0], [0, 2]], [[1, 0], [1, 2]], [[0, 1], [1, 1]]],
};
function text(B, str, zc, h, m) {
  const cw = .5 * h, gap = .28 * h, W = str.length * cw + (str.length - 1) * gap, sw = .085 * h;
  [...str].forEach((ch, i) => { const u0 = -W / 2 + i * (cw + gap); for (const P of GLYPH[ch]) stroke(B, XS, P.map(([u, z]) => [u0 + u * cw, zc - h / 2 + z * h / 2]), sw, m); });
}
const post = (B, top, mz0, mz1) => { B.tube([[0, 0, -0.3], [0, 0, top]], [0.035, 0.035], 8, BACK); B.box(-0.045, XB, -0.05, 0.05, mz0, mz1, BACK); };
// heights (sign-rules.md): US rural sign bottom at least 5 ft, a plaque below it 1 ft less (2A.15); chevron bottom at least 4 ft (2C.08). DE: bottom 2 m (VwV zu 39-43, 13a).
const US_PLATE = 1.22 + .2286, US_SIGN = 1.73 + .539, CHEV = 1.22 + .305, DE_274 = 2.0 + .3, DE_TRI = 2.65 + .26;
function sign(key) {
  const B = shapeBuilder(), [, kind, ...rest] = key.split('-'), dir = key.endsWith('-R') ? 1 : -1;
  if (key.startsWith('w-plate-')) {   // W13-1P, 18 x 18 in, no post (it hangs on the sign's post)
    const s = .457, o = rect(s, s, US_PLATE), n = rect(s - .03, s - .03, US_PLATE);
    B.box(-0.045, XB, -0.05, 0.05, US_PLATE - .15, US_PLATE + .15, BACK); fanU(B, XB, o, BACK); fanU(B, XF, o, YEL); loop(B, XE, rect(s - .012, s - .012, US_PLATE), n, DARK);
    text(B, rest[0], US_PLATE + .055, .17, DARK); text(B, 'MPH', US_PLATE - .135, .075, DARK);
  } else if (key.startsWith('r-limit-')) {   // R2-1, 24 x 30 in: white, black border and letters
    const w = .61, h = .762, zc = 1.73 + h / 2; post(B, zc + .3, zc - .3, zc + .3); fanU(B, XB, rect(w, h, zc), BACK); fanU(B, XF, rect(w, h, zc), WHITE); loop(B, XE, rect(w - .03, h - .03, zc), rect(w - .06, h - .06, zc), DARK);
    text(B, 'SPEED', zc + .245, .1, DARK); text(B, 'LIMIT', zc + .105, .1, DARK); text(B, rest[1] || rest[0], zc - .15, .27, DARK);
  } else if (key.startsWith('de-274-') || key.startsWith('de-limit-')) {   // Zeichen 274, 600 mm: white, red ring, black number
    const o = ngon(40, .3, DE_274), n = ngon(40, .245, DE_274); if (key.startsWith('de-limit-')) post(B, DE_274 + .2, DE_274 - .2, DE_274 + .2);
    B.box(-0.045, XB, -0.05, 0.05, DE_274 - .15, DE_274 + .15, BACK); fanU(B, XB, o, BACK); fanU(B, XF, o, WHITE); loop(B, XE, o, n, RED);
    text(B, rest[0], DE_274, .2, DARK);
  } else if (kind === 'chev' || kind === '625') {   // W1-8 (18 x 24 in, black on yellow, no border) / Zeichen 625 (red on white; size: the US one, a default)
    const o = rect(.457, .61, CHEV), eu = kind === '625';
    post(B, CHEV + .2, CHEV - .25, CHEV + .25); fanU(B, XB, o, BACK); fanU(B, XF, o, eu ? WHITE : YEL);
    stroke(B, XS, [[-.09 * dir, CHEV + .19], [.08 * dir, CHEV], [-.09 * dir, CHEV - .19]], .065, eu ? RED : DARK);
  } else if (key.startsWith('w-')) {   // W1 series diamond, 30 x 30 in
    const h = .539, D = (r) => [[0, US_SIGN + r], [r, US_SIGN], [0, US_SIGN - r], [-r, US_SIGN]];
    post(B, US_SIGN + .3, US_SIGN - .35, US_SIGN + .35);
    if (globalThis.SL_SIGN_DEBUG !== 'noback') fanU(B, XB, D(h), BACK);
    fanU(B, XF, D(h), YEL); loop(B, XE, D(h - .012), D(h - .035), DARK);   // black border just inside the edge
    symbol(B, { turn: 'turn', curve: 'curve', hairpin: 'hairpin', rturn: 'rturn', rcurve: 'rcurve', winding: 'winding' }[kind], dir, US_SIGN - .01, .95, .05);
  } else {   // de-103 / de-105: 900 mm triangle, white with a red border
    const a = .9, R = a / Math.sqrt(3), k = (a / (2 * Math.sqrt(3)) - .085) / (a / (2 * Math.sqrt(3)));
    post(B, DE_TRI + .2, DE_TRI - .25, DE_TRI + .2);
    const o = ngon(3, R, DE_TRI), n = ngon(3, R * k, DE_TRI);
    fanU(B, XB, o, BACK); fanU(B, XF, o, WHITE); loop(B, XE, o, n, RED);
    symbol(B, kind === '103' ? 'kurve' : 'doppel', dir, DE_TRI - .05, .85, .045);
  }
  return B.finish();
}

// ---------- delineators (meshDelineators, 12-02): the posts and rail brackets only. The reflectors are traced sub-pixel discs placed on these faces by
// drive-touge.js world() (a 4 to 8 cm element is under a pixel at most distances and the mesh rasteriser drops it). Frame: x along the road (faces at -x
// toward the approach and +x the other way: two-way road), y to the left, z up; origin on the ground at the post. Rules: sign-rules.md "Delineators".
const PLAST = MAT('wall-light'), BAND = MAT('tyre');
function delineator(key) {
  const B = shapeBuilder();
  if (key === 'delin-us') B.box(-0.03, 0.03, -0.04, 0.04, -0.3, 1.45, PLAST);   // MUTCD 3G.04: reflector bottom about 4 ft up; plastic post, 30 cm in the ground
  else if (key === 'delin-de') {   // Leitpfosten (from memory, unverified): white post about 1 m, a black band near the top carrying the reflectors
    B.box(-0.05, 0.05, -0.06, 0.06, -0.3, 0.75, PLAST); B.box(-0.05, 0.05, -0.06, 0.06, 0.75, 0.97, BAND); B.box(-0.05, 0.05, -0.06, 0.06, 0.97, 1.0, PLAST);
  } else {   // drail-us / drail-eu: a bracket on top of the rail's spacer (the rail record's frame: y toward the road), reaching above the beam top
    const eu = key === 'drail-eu', yc = eu ? -0.105 : -0.145;
    if (eu) { B.box(-0.04, 0.04, yc - 0.035, yc + 0.035, 0.72, 0.8, PLAST); B.box(-0.04, 0.04, yc - 0.035, yc + 0.035, 0.8, 1.0, BAND); }   // a short Leitpfosten-style cap
    else B.box(-0.006, 0.006, yc - 0.04, yc + 0.04, 0.91, 1.17, BACK);   // a flat steel bracket
  }
  return B.finish();
}
// ---------- utility poles (meshPowerlines, 12-03): rural distribution, three conductors (from memory: wooden pole about 11 m above ground, 1.8 m set in,
// a 2.4 m crossarm with a pin insulator at each end and one on the pole top). EU: a tapered concrete pole with the same top (German rural lines are
// often underground; a default). Frame: x along the road, y to the left (toward the road: the poles stand on the right), z up.
// The conductor attachment points (insulator tops) are duplicated in drive-touge.js world() as POLE_ATT: keep the two in step.
const WOOD = MAT('wall'), PORC = MAT('wall-light'), CONC = MAT('concrete'), STEELP = MAT('pole');
function upole(key) {
  const B = shapeBuilder(), eu = key.startsWith('upole-eu');
  B.tube([[0, 0, -1.8], [0, 0, 11]], eu ? [0.16, 0.09] : [0.15, 0.10], eu ? 8 : 10, eu ? CONC : WOOD);
  B.box(-0.045, 0.045, -1.2, 1.2, 10.25, 10.36, eu ? STEELP : WOOD);   // crossarm across the road
  for (const y of [-1.05, 1.05]) B.tube([[0, y, 10.36], [0, y, 10.54]], [0.045, 0.035], 8, PORC);
  B.tube([[0, 0, 11], [0, 0, 11.18]], [0.045, 0.035], 8, PORC);
  if (key.endsWith('-tel')) {   // 12-26: the phone and data bundles' clamps (RF.Touge.POLE_TEL: [y, z, radius, sag]) and a splice case hanging on the lowest one
    const TEL = globalThis.RF.Touge.POLE_TEL; for (const [y, z] of TEL) B.box(-.05, .05, .08, y + .03, z - .03, z + .05, STEELP);
    const [y, z] = TEL[0]; B.tube([[.7, y, z - .13], [1.3, y, z - .15]], [.075, .075], 8, DARK);
  }
  return B.finish();
}
// ---------- flat scenes (12-23, drive-furnish.js): the scene kit's plain boards and the traffic signals, same sizes and sheeting as the traced ones.
// 'board-<green|yellow|white>-<w>-<h>-<z0>' (cm). Frame as the signs; origin at the post's foot.
const SG = { green: MAT('sign-green'), yellow: MAT('sign-yellow'), white: MAT('sign-white') };
function board(key) {
  const B = shapeBuilder(), [, face, ...cm] = key.split('-'), [w, h, z0] = cm.map((v) => v / 100), zc = z0 + h / 2, o = rect(w, h, zc), n = rect(w - .14, h - .14, zc), WH = SG.white;
  const bar = (u0, u1, a, b, m) => fanU(B, XS, [[u0, b], [u1, b], [u1, a], [u0, a]], m);
  post(B, z0 + h, zc - .3 * h, zc + .3 * h); fanU(B, XB, o, BACK); fanU(B, XF, o, SG[face]); loop(B, XE, o, n, face === 'green' ? WH : DARK);
  if (face === 'green') { bar(-.3 * w, .3 * w, zc + .14, zc + .26, WH); bar(-.38 * w, .38 * w, zc - .16, zc - .04, WH); }
  else if (face === 'yellow') { bar(-.07, .07, z0 + .2, z0 + h - .25, DARK); bar(-.07, .07, z0 + .1, z0 + .18, DARK); }
  else bar(-.25, .25, zc - .12, zc + .12, DARK);
  return B.finish();
}
// traffic signal. 'sighead': origin at the head's centre, face toward -x; the lit lenses stay the traced discs (0.18 m in front). 'sigpole': 5.8 m tall, stretched
// by the record. 'sigarm': runs y -1..1, stretched by the record.
function signal(key) {
  const B = shapeBuilder();
  if (key === 'sigpole') { B.box(-.16, .16, -.16, .16, -.05, .03, POLE); B.tube([[0, 0, -.3], [0, 0, 5.8]], [.09, .065], 10, POLE); return B.finish(); }
  if (key === 'sigarm') { B.tube([[0, -1, 0], [0, 1, 0]], [.05, .05], 8, POLE); return B.finish(); }
  B.box(-.17, .13, -.17, .17, -.52, .52, DARK); B.box(-.02, .0, -.3, .3, -.66, .66, DARK);   // housing and backplate
  for (const z of [.34, 0, -.34]) for (let i = 0, n = 9; i < n; i++) {   // hoods: the upper 220 degrees of a tube round each lens, open at the front
    const a = (j) => (-20 + 220 * j / n) * PI / 180, r = .125, b = B.count, e = (t) => -.17 - .22 * Math.max(.35, Math.sin(Math.max(0, t)));
    for (const t of [a(i), a(i + 1)]) { B.v(-.17, r * Math.cos(t), z + r * Math.sin(t), DARK); B.v(e(t), r * Math.cos(t), z + r * Math.sin(t), DARK); }
    B.quad(b, b + 1, b + 3, b + 2);
  }
  return B.finish();
}
// tunnel: one piece of the bore, only the faces a driver sees (two walls and the ceiling), so nothing overlaps down its length. x 0..1 and y -1..1 are stretched by
// the record to the piece's length and the bore's half width; z is metres above the road.
function tunnel() {
  const B = shapeBuilder(), C = MAT('concrete'), face = (...P) => { const b = B.count; for (const q of P) B.v(...q, C); B.quad(b, b + 1, b + 2, b + 3); };
  for (const y of [-1, 1]) face([0, y, -.8], [1, y, -.8], [1, y, 5.6], [0, y, 5.6]);
  face([0, -1, 5.6], [1, -1, 5.6], [1, 1, 5.6], [0, 1, 5.6]); return B.finish();
}
const build = (key) => key === 'tunnel' ? tunnel() : key === 'lamp' ? lamp() : key.startsWith('board-') ? board(key) : key.startsWith('sig') ? signal(key) : key.startsWith('upole-') ? upole(key) : key.startsWith('delin-') || key.startsWith('drail-') ? delineator(key) : sign(key);
export const furnGeometry = build;   // test hook: the geometry of one key
// records: [{ key, o, x, y, z }] (drive-touge.js world().furn); caster keys furn-lamp, furn-sign-...
export function furnMeshes(scene, uniforms) { return kitMeshes(scene, uniforms, build, [['lamp']], 'furn-', (key) => key !== 'tunnel');   /* the bore casts nothing: its lamps hang inside it */ }
