/* BUILDINGS on the endless road (12-25, Anya: "building realism and variety"). Meshes through the shared kit (drive-three-kitmesh.js), one geometry per design,
   key 'bld-<c|s|r|f>-<n>-<hx>-<hy>-<z1>' (c city, s suburb, r countryside; sizes in cm: the same box RF.RoadWorld keeps for the CPU's sight tests).
   Local frame: x along the road, front = -y (towards the road), z = 0 at the building's own ground; walls run 3 m down as a footing on slopes.
   Triangles carry the outline (roofs, cornices, balconies, shop awnings, chimneys, porches). Windows, brick courses, boards and panel joints are worked out per pixel
   from (u, z) on the wall: a window is set 14 cm back, and a lit one shows a room behind it (one ray against the room's box), so it shifts as you drive by.
   Everything fades to its average once a cell is smaller than a pixel. Sizes, colours and brightness are TUNING values (look), not measured:
   at the night exposure white is about 5 cd/m2, so a real lit window (tens of cd/m2) is flat white; these are kept near white so the rooms stay readable. */
import * as T from '../vendor/three/three.module.min.js';
import { kitMeshes, kitShaders, MAT } from './drive-three-kitmesh.js';

// surface kinds (aB.x)
const WALL = 0, TRIM = 1, ROOF = 2, METAL = 3, SHOP = 4, AWNING = 5, DOOR = 6, PLAIN = 7, GARAGE = 8, LAMP = 9, SIGN = 10;
// wall finish (aB.y): 0 brick, 1 smooth render, 2 boards, 3 concrete panels, 4 metal and glass
// pieces whose back can be seen (trim, roofs, metalwork, awnings) carry both windings, everything else is drawn from outside only: with both sides on, half the lit wall
// pixels were back walls hidden behind the front (12-27: 4.1 -> 2.2 ms for the buildings of a city view on the Mac, same picture). tests/regress/BM-building-backs.js holds it
const BOTH = new Set([TRIM, ROOF, METAL, AWNING]);
const FOOT = -3;
const hash = (...v) => { let q = 0x811c9dc5; for (const x of v) { q = Math.imul(q ^ (x | 0), 0x01000193); q ^= q >>> 15; q = Math.imul(q, 0x85ebca6b); q ^= q >>> 13; } return (q >>> 0) / 4294967296; };

function builder(seed) {
  const pos = [], nor = [], aB = [], aF = [], aW = [], idx = [];
  // a flat polygon (convex, counter-clockwise from outside). st: { k kind, fin finish, pal, bay, st storey height, z0 first storey's floor, win window style }
  const poly = (pts, s, uv) => {
    const [a, b, c] = pts, e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], L = Math.hypot(...n) || 1, m = n.map((v) => v / L), base = pos.length / 3;
    const tl = Math.hypot(m[0], m[1]) || 1, tan = [-m[1] / tl, m[0] / tl];   // u runs along cross(up, normal), as the shader rebuilds it
    pts.forEach((q, i) => { pos.push(...q); nor.push(...m); aB.push(s.k, s.fin || 0, s.pal || 0, seed); const t = uv ? uv[i] : [q[0] * tan[0] + q[1] * tan[1], q[2]]; aF.push(t[0], t[1], s.bay || 0, s.st || 0); aW.push(s.z0 || 0, s.win || 0, s.lit === undefined ? .3 : s.lit, s.top === undefined ? 99 : s.top); });
    for (let i = 1; i + 1 < pts.length; i++) { const p = pts[i], q = pts[i + 1], g = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], k = [q[0] - a[0], q[1] - a[1], q[2] - a[2]]; if (Math.hypot(g[1] * k[2] - g[2] * k[1], g[2] * k[0] - g[0] * k[2], g[0] * k[1] - g[1] * k[0]) > 1e-6) { idx.push(base, base + i, base + i + 1); if (s.two || BOTH.has(s.k)) idx.push(base, base + i + 1, base + i); } }
  };
  const box = (x0, x1, y0, y1, z0, z1, s, skip = '') => {
    const P = (x, y, z) => [x, y, z];
    if (!skip.includes('f')) poly([P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], s);
    if (!skip.includes('b')) poly([P(x1, y1, z0), P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1)], s);
    if (!skip.includes('l')) poly([P(x0, y1, z0), P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1)], s);
    if (!skip.includes('r')) poly([P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], s);
    if (!skip.includes('t')) poly([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], s.cap || s);
    if (!skip.includes('u')) poly([P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0), P(x0, y0, z0)], s.cap || s);
  };
  const finish = () => { const g = new T.BufferGeometry(), F = (n, a, k) => g.setAttribute(n, new T.Float32BufferAttribute(a, k)); F('position', pos, 3); F('normal', nor, 3); F('aB', aB, 4); F('aF', aF, 4); F('aW', aW, 4); g.setIndex(idx); return { geometry: g, triangles: idx.length / 3 }; };
  return { poly, box, finish };
}
const trim = (pal = 0) => ({ k: TRIM, pal }), roofS = (pal = 0) => ({ k: ROOF, pal }), metal = { k: METAL };

// ---------- city ----------
function city(n, hx, hy, H) {
  const B = builder(n), u = (j) => hash(4242, n, j, 31), kind = n % 5;
  B.box(-hx - .4, hx + .4, -hy - 2.6, -hy + 1, FOOT, .03, { k: PLAIN, fin: 3, pal: 5, two: 1 }, 'bu');   // paving out to the pavement
  // the ground floor: shop windows between piers on the front, plain wall elsewhere
  const shops = (zt, pal, fin, lit) => {
    const bays = Math.max(2, Math.round(2 * hx / 5)), w = 2 * hx / bays, wall = { k: PLAIN, fin, pal };
    B.box(-hx, hx, -hy, hy, FOOT, zt, wall, 'ftu'); B.box(-hx, hx, -hy, -hy + .3, FOOT, .45, wall, 'blrtu'); B.poly([[-hx, -hy, .45], [hx, -hy, .45], [hx, -hy + .3, .45], [-hx, -hy + .3, .45]], trim(1));
    for (let i = 0; i <= bays; i++) { const x = Math.max(-hx, Math.min(hx - .5, -hx + i * w - .25)); B.box(x, x + .5, -hy, -hy + .3, .45, zt, wall, 'btu'); }
    B.box(-hx, hx, -hy, -hy + .3, zt - .55, zt, { k: TRIM, pal: 2 + (n % 3) }, 'blrt');   // the sign band over the windows
    for (let i = 0; i < bays; i++) { const x0 = -hx + i * w + .2, x1 = x0 + w - .4, on = hash(n, i, 6) < lit, door = hash(n, i, 7) < .45;
      B.poly([[x0, -hy + .3, .45], [x1, -hy + .3, .45], [x1, -hy + .3, zt - .55], [x0, -hy + .3, zt - .55]], { k: SHOP, lit: on ? .55 + .45 * hash(n, i, 8) : 0, bay: w - .4, pal: Math.floor(4 * hash(n, i, 9)), win: door ? 1 : 0, top: zt - .55, z0: .45 }, [[0, .45], [x1 - x0, .45], [x1 - x0, zt - .55], [0, zt - .55]]);
      if (hash(n, i, 10) < .45) { const s = { k: AWNING, pal: Math.floor(4 * hash(n, i, 11)) }, z = zt - .5; B.poly([[x0, -hy - 1.1, z - .55], [x1, -hy - 1.1, z - .55], [x1, -hy, z], [x0, -hy, z]], s); B.poly([[x0, -hy - 1.1, z - .75], [x1, -hy - 1.1, z - .75], [x1, -hy - 1.1, z - .55], [x0, -hy - 1.1, z - .55]], s); } }
  };
  const plant = (z, x1, y1) => { for (let i = 0; i < 2 + 2 * u(40); i++) { const x = (hash(n, i, 41) * 2 - 1) * (x1 - 1.6), y = (hash(n, i, 42) * 2 - 1) * (y1 - 1.4), a = .6 + .7 * hash(n, i, 43); B.box(x - a, x + a, y - .7, y + .7, z, z + .8 + .9 * hash(n, i, 44), metal, 'u'); } };
  const parapet = (z, x1, y1, s, h = .7) => { B.box(-x1, x1, -y1, -y1 + .25, z, z + h, s, 'u'); B.box(-x1, x1, y1 - .25, y1, z, z + h, s, 'u'); B.box(-x1, -x1 + .25, -y1 + .25, y1 - .25, z, z + h, s, 'ufb'); B.box(x1 - .25, x1, -y1 + .25, y1 - .25, z, z + h, s, 'ufb'); };
  if (kind === 0) {   // brick walk-up over shops, with a cornice
    const pal = Math.floor(4 * u(1)), g = 3.7, floors = Math.max(2, Math.floor((H - g - .7) / 3.1)), st = (H - g - .7) / floors, top = H - .7, wall = { k: WALL, fin: 0, pal, bay: 2 * hx / Math.round(2 * hx / 2.3), st, z0: g, win: 1, top };
    shops(g, pal, 0, .7); B.box(-hx, hx, -hy, hy, g, top, { ...wall, cap: roofS(3) }, 'u'); B.box(-hx - .06, hx + .06, -hy - .1, -hy, g - .05, g + .2, trim(1), 'b');
    for (const [d, a, b] of [[.18, .0, .22], [.36, .22, .42], [.55, .42, .7]]) B.box(-hx - .05, hx + .05, -hy - d, -hy + .3, top + a, top + b, trim(u(3) < .5 ? 1 : 5));
    const c = Math.round(2 * hx / 1.4); for (let i = 0; i < c; i++) { const x = -hx + (i + .5) * 2 * hx / c; B.box(x - .1, x + .1, -hy - .34, -hy, top - .35, top, trim(u(3) < .5 ? 1 : 5), 'bt'); }
    if (u(4) < .5) { const x = (u(5) - .5) * hx, L = 1.5; for (let i = 1; i < floors; i++) { const z = g + i * st + .1; B.box(x - L, x + L, -hy - 1.05, -hy, z, z + .06, metal); B.box(x - L, x + L, -hy - 1.05, -hy - 1.02, z + .5, z + .54, metal, 'lr'); B.box(x - L, x + L, -hy - 1.05, -hy - 1.02, z + .95, z + 1, metal, 'lr'); for (let q = 0; q < 7; q++) { const v = x - L + q * L / 3; B.box(v - .015, v + .015, -hy - 1.05, -hy - 1.02, z, z + 1, metal, 'tu'); }
      if (i > 1) { const s = i % 2 ? 1 : -1; for (const y of [-.8, -.35]) B.poly([[x - s * L * .7, -hy + y, z - st + .1], [x + s * L * .7, -hy + y, z], [x + s * L * .7, -hy + y, z + .14], [x - s * L * .7, -hy + y, z - st + .24]], metal); } } }   // a fire escape
    plant(top, hx, hy);
  } else if (kind === 1) {   // glass and metal offices with a lit lobby
    const g = 4.2, floors = Math.max(2, Math.round((H - g - .5) / 3.6)), st = (H - g - .5) / floors, wall = { k: WALL, fin: 4, pal: Math.floor(3 * u(1)), bay: 1.5, st, z0: g, win: 2, lit: .38, top: H - .5, cap: roofS(3) };
    const L = { k: SHOP, lit: .15 + .3 * u(11), bay: 3, pal: 3, win: 2, top: g, z0: 0 }; B.box(-hx + .8, hx - .8, -hy + .9, hy - .5, 0, g, L, 'tu'); B.box(-hx, hx, -hy, hy, FOOT, 0, { k: PLAIN, fin: 3, pal: 5 }, 'u');
    const c = Math.max(2, Math.round(hx / 3)); for (let i = 0; i <= c; i++) { const x = -hx + .3 + i * (2 * hx - .6) / c; B.box(x - .28, x + .28, -hy + .05, -hy + .6, 0, g, trim(5), 'tu'); }
    B.box(-hx, hx, -hy, hy, g, H - .5, wall); parapet(H - .5, hx, hy, metal, .5);
    if (u(2) < .6) { const m = Math.round(2 * hx / 3); for (let i = 0; i <= m; i++) { const x = -hx + i * 2 * hx / m; B.box(x - .05, x + .05, -hy - .28, -hy, g, H, metal, 'bu'); } }   // fins
    B.box(-hx * .45, hx * .3, -hy * .4, hy * .5, H - .5, H + 2.1, { k: PLAIN, fin: 3, pal: 5, cap: roofS(3) }, 'u'); plant(H - .5, hx, hy);
  } else if (kind === 2) {   // concrete flats with balconies
    const floors = Math.max(3, Math.round((H - .6) / 3)), st = (H - .6) / floors, bays = Math.max(3, Math.round(2 * hx / 3.4)), bay = 2 * hx / bays, pal = 4 + Math.floor(3 * u(1)), wall = { k: WALL, fin: u(6) < .5 ? 3 : 1, pal, bay, st, z0: 0, win: 3, lit: .36, top: H - .6, cap: roofS(3) };
    B.box(-hx, hx, -hy, hy, 0, H - .6, wall, 'u'); B.box(-hx, hx, -hy, hy, FOOT, 0, { k: PLAIN, fin: 3, pal }, 'tu'); parapet(H - .6, hx, hy, { k: PLAIN, fin: 3, pal }, .6); plant(H - .6, hx, hy);
    const alt = u(7) < .4, rail = u(8) < .5 ? { k: TRIM, pal: 2 + Math.floor(3 * u(9)) } : { k: PLAIN, fin: 1, pal };
    for (let f = 1; f < floors; f++) for (let b = 0; b < bays; b++) { if (alt ? (b + f) % 2 : b % 3 === 1) continue; const x0 = -hx + b * bay + .15, x1 = x0 + bay - .3, z = f * st; B.box(x0, x1, -hy - 1.25, -hy, z - .16, z, trim(5), 'b'); B.box(x0, x1, -hy - 1.25, -hy - 1.17, z + .08, z + 1, rail, 'u'); B.box(x0, x0 + .06, -hy - 1.17, -hy, z + .08, z + 1, rail, 'fbu'); B.box(x1 - .06, x1, -hy - 1.17, -hy, z + .08, z + 1, rail, 'fbu'); }
    B.box(-1.6, 1.6, -hy - 1.6, -hy, 2.7, 2.9, trim(5), 'b'); B.poly([[-1, -hy - .02, 0], [1, -hy - .02, 0], [1, -hy - .02, 2.5], [-1, -hy - .02, 2.5]], { k: SHOP, lit: .5, bay: 2, pal: 0, win: 1, top: 2.5, z0: 0 }, [[0, 0], [2, 0], [2, 2.5], [0, 2.5]]);
  } else if (kind === 3) {   // rendered townhouse block under a mansard roof with dormers
    const g = 3.8, R = 2.7, top = H - R, floors = Math.max(1, Math.round((top - g) / 3.2)), st = (top - g) / floors, pal = 4 + Math.floor(4 * u(1)), bays = Math.max(3, Math.round(2 * hx / 2.5)), bay = 2 * hx / bays, a = 1.05;
    shops(g, pal, 1, .6); B.box(-hx, hx, -hy, hy, g, top, { k: WALL, fin: 1, pal, bay, st, z0: g, win: 4, top }, 'tu');
    B.box(-hx - .12, hx + .12, -hy - .35, hy + .12, top - .12, top + .18, trim(1)); B.box(-hx - .05, hx + .05, -hy - .12, -hy, g - .1, g + .14, trim(1), 'b');
    const t0 = top + .18, x1 = hx - a, y1 = hy - a, s = roofS(u(5) < .5 ? 0 : 2);
    B.poly([[-hx, -hy, t0], [hx, -hy, t0], [x1, -y1, H], [-x1, -y1, H]], s); B.poly([[hx, hy, t0], [-hx, hy, t0], [-x1, y1, H], [x1, y1, H]], s); B.poly([[-hx, hy, t0], [-hx, -hy, t0], [-x1, -y1, H], [-x1, y1, H]], s); B.poly([[hx, -hy, t0], [hx, hy, t0], [x1, y1, H], [x1, -y1, H]], s); B.poly([[-x1, -y1, H], [x1, -y1, H], [x1, y1, H], [-x1, y1, H]], roofS(3));
    for (let b = 0; b < bays; b++) { const x = -hx + (b + .5) * bay; B.box(x - .62, x + .62, -hy + .12, -hy + 1.2, t0 + .25, t0 + 1.75, trim(1), 'btu'); B.poly([[x - .42, -hy + .1, t0 + .4], [x + .42, -hy + .1, t0 + .4], [x + .42, -hy + .1, t0 + 1.6], [x - .42, -hy + .1, t0 + 1.6]], { k: WALL, fin: 1, pal, bay: .84, st: 1.2, z0: 0, win: 5, top: 99 }, [[b * .84, 0], [b * .84 + .84, 0], [b * .84 + .84, 1.2], [b * .84, 1.2]]); B.box(x - .75, x + .75, -hy, -hy + 1.3, t0 + 1.75, t0 + 1.9, s, 'b'); }
    for (const x of [-hx + .5, hx - 1.3]) B.box(x, x + .8, -.3, .5, t0 + 1, H + 1.5, { k: PLAIN, fin: 0, pal: 0, cap: trim(5) }, 'u');
  } else {   // stepped tower with piers
    const g = 4.6, pal = [3, 4, 5, 1][Math.floor(4 * u(1))], fin = u(2) < .5 ? 0 : 3, st = 3.3, z1 = g + st * Math.max(1, Math.round((H * .62 - g) / st)), bay = 2 * hx / Math.round(2 * hx / 2.1), w = { k: WALL, fin, pal, bay, st, z0: g, win: 6, lit: .34, cap: roofS(3) };
    shops(g, pal, fin, .75); B.box(-hx, hx, -hy, hy, g, z1, { ...w, top: z1 }, 'u'); parapet(z1, hx, hy, trim(1), .5);
    const x2 = hx - bay, y2 = hy - 1.3, z2 = Math.max(z1 + st, H - 2); B.box(-x2, x2, -y2, y2, z1, z2, { ...w, top: z2 }, 'u'); parapet(z2, x2, y2, trim(1), .5); B.box(-x2 * .5, x2 * .5, -y2 * .6, y2 * .6, z2, H + 1.2, { k: PLAIN, fin, pal, cap: roofS(3) }, 'u');
    for (let i = 0; i <= Math.round(2 * hx / bay); i++) { const x = -hx + i * bay; B.box(x - .14, x + .14, -hy - .16, -hy, g, z1 + .7, trim(pal === 3 ? 1 : 5), 'bu'); }
    for (let i = 0; i <= Math.round(2 * x2 / bay); i++) { const x = -x2 + i * bay; B.box(x - .14, x + .14, -y2 - .16, -y2, z1, z2 + .7, trim(pal === 3 ? 1 : 5), 'bu'); }
  }
  return B.finish();
}

// ---------- houses, barns ----------
// a pitched roof over x0..x1, y0..y1 with its ridge along x ('x') or y; ov = overhang. Gable walls close the ends
function gable(B, x0, x1, y0, y1, z, rise, along, s, wall, ov = .45) {
  const th = .16, slab = (P) => { B.poly(P, s); B.poly(P.map((q) => [q[0], q[1], q[2] - th]).reverse(), trim(1)); };
  if (along === 'x') { const m = (y0 + y1) / 2, h = (y1 - y0) / 2, d = ov * rise / h, r = z + rise, a = x0 - ov, b = x1 + ov;
    slab([[a, y0 - ov, z - d], [b, y0 - ov, z - d], [b, m, r], [a, m, r]]); slab([[b, y1 + ov, z - d], [a, y1 + ov, z - d], [a, m, r], [b, m, r]]);
    B.poly([[x0, y1, z], [x0, y0, z], [x0, m, r - .1]], wall); B.poly([[x1, y0, z], [x1, y1, z], [x1, m, r - .1]], wall);
    for (const [x, f] of [[a, 1], [b, -1]]) for (const [y, g] of [[y0 - ov, 1], [y1 + ov, -1]]) { const P = [[x, y, z - d], [x, m, r], [x, m, r - th], [x, y, z - d - th]]; B.poly(f * g > 0 ? P : P.reverse(), trim(1)); }
    B.poly([[a, y0 - ov, z - d - th], [b, y0 - ov, z - d - th], [b, y0 - ov, z - d], [a, y0 - ov, z - d]], trim(1));
  } else { const m = (x0 + x1) / 2, h = (x1 - x0) / 2, d = ov * rise / h, r = z + rise, a = y0 - ov, b = y1 + ov;
    slab([[x0 - ov, b, z - d], [x0 - ov, a, z - d], [m, a, r], [m, b, r]]); slab([[x1 + ov, a, z - d], [x1 + ov, b, z - d], [m, b, r], [m, a, r]]);
    B.poly([[x0, y0, z], [x1, y0, z], [m, y0, r - .1]], wall); B.poly([[x1, y1, z], [x0, y1, z], [m, y1, r - .1]], wall);
    for (const [x, g] of [[x0 - ov, 1], [x1 + ov, -1]]) { const P = [[x, a, z - d - th], [m, a, r - th], [m, a, r], [x, a, z - d]]; B.poly(g > 0 ? P : P.reverse(), trim(1)); } }
}
function hip(B, x1, y1, z, rise, s, ov = .5) { const a = x1 + ov, b = y1 + ov, r = Math.max(0, a - b), top = z + rise; B.poly([[-a, -b, z], [a, -b, z], [r, 0, top], [-r, 0, top]], s); B.poly([[a, b, z], [-a, b, z], [-r, 0, top], [r, 0, top]], s); B.poly([[-a, b, z], [-a, -b, z], [-r, 0, top]], s); B.poly([[a, -b, z], [a, b, z], [r, 0, top]], s); B.box(-a, a, -b, b, z - .2, z, trim(1), 't'); }
function house(n, hx, hy, H, rural) {
  const B = builder(n), u = (j) => hash(777, n, j, 32);
  if (rural && n % 4 === 0) {   // a barn: tall doors, boards, a metal roof
    const pal = [8, 9, 7][Math.floor(3 * u(1))], w = { k: PLAIN, fin: 2, pal }, e = 3.6; B.box(-hx, hx, -hy, hy, FOOT, e, w, 'tu'); gable(B, -hx, hx, -hy, hy, e, Math.min(hy * .75, H - e + .6), 'x', { k: ROOF, pal: 4 }, w, .35);
    B.poly([[-1.9, -hy - .06, 0], [1.9, -hy - .06, 0], [1.9, -hy - .06, 3.1], [-1.9, -hy - .06, 3.1]], { k: GARAGE, pal: 1 }, [[0, 0], [3.8, 0], [3.8, 3.1], [0, 3.1]]); B.box(-2.1, 2.1, -hy - .12, -hy, 3.1, 3.25, trim(1), 'b'); if (u(4) < .6) B.box(-.12, .12, -hy - .5, -hy - .2, 3.5, 3.65, { k: LAMP, lit: 1 }); return B.finish();
  }
  const floors = H > 8 ? 2 : 1, st = 2.75, e = .35 + floors * st, fin = [2, 2, 0, 1][Math.floor(4 * u(1))], pal = fin === 0 ? Math.floor(4 * u(2)) : 4 + Math.floor(6 * u(2)), rs = roofS(Math.floor(3 * u(3))), rise = Math.min(hy * (.55 + .3 * u(4)), 3.8), kind = n % 5, garage = kind === 1 || kind === 3 ? 3.1 : 0;
  const W = (len) => ({ k: WALL, fin, pal, bay: len / Math.max(2, Math.round(len / 2.9)), st, z0: .35, win: 7, lit: .42, top: e }), solid = { k: PLAIN, fin, pal }, xm = hx - garage;
  const walls = (x0, x1, y0, y1, z) => { B.poly([[x0, y0, .35], [x1, y0, .35], [x1, y0, z], [x0, y0, z]], W(x1 - x0), [[0, .35], [x1 - x0, .35], [x1 - x0, z], [0, z]]); B.poly([[x1, y1, .35], [x0, y1, .35], [x0, y1, z], [x1, y1, z]], W(x1 - x0), [[60, .35], [60 + x1 - x0, .35], [60 + x1 - x0, z], [60, z]]); B.poly([[x0, y1, .35], [x0, y0, .35], [x0, y0, z], [x0, y1, z]], W(y1 - y0), [[120, .35], [120 + y1 - y0, .35], [120 + y1 - y0, z], [120, z]]); B.poly([[x1, y0, .35], [x1, y1, .35], [x1, y1, z], [x1, y0, z]], W(y1 - y0), [[180, .35], [180 + y1 - y0, .35], [180 + y1 - y0, z], [180, z]]); B.box(x0 - .04, x1 + .04, y0 - .04, y1 + .04, FOOT, .35, { k: PLAIN, fin: 3, pal: 5 }, 'u'); };
  walls(-hx, xm, -hy, hy, e);
  if (kind === 4 || kind === 2 && floors === 1) hip(B, hx, hy, e, rise * .8, rs); else if (kind === 0 && hx < 5.6) gable(B, -hx, xm, -hy, hy, e, Math.min(hx * .8, 3.9), 'y', rs, solid); else gable(B, -hx, xm, -hy, hy, e, rise, 'x', rs, solid);
  if (garage) { const x0 = xm, x1 = hx, y0 = -hy - .6; B.box(x0, x1, y0, hy * .3, FOOT, 2.7, solid, 'tu'); gable(B, x0, x1, y0, hy * .3, 2.7, 1.1, 'y', rs, solid, .3); B.poly([[x0 + .35, y0 - .03, .02], [x1 - .3, y0 - .03, .02], [x1 - .3, y0 - .03, 2.2], [x0 + .35, y0 - .03, 2.2]], { k: GARAGE, pal: 0 }, [[0, 0], [garage - .65, 0], [garage - .65, 2.2], [0, 2.2]]); if (u(8) < .5) B.box(x0 + .1, x0 + .24, y0 - .15, y0, 1.8, 2.05, { k: LAMP, lit: 1 }); }
  // the front door, its step, a porch roof and a porch light
  const dx = -hx + (xm + hx) * (.35 + .3 * u(6)), f = -hy; B.box(dx - .62, dx + .62, f - .1, f, .35, 2.6, trim(1), 'b'); B.poly([[dx - .46, f - .115, .38], [dx + .46, f - .115, .38], [dx + .46, f - .115, 2.42], [dx - .46, f - .115, 2.42]], { k: DOOR, pal: Math.floor(4 * u(7)) }, [[0, 0], [.92, 0], [.92, 2.04], [0, 2.04]]);
  if (u(9) < .55) { const a = dx - 1.7, b = dx + 1.7, y = f - 1.6; B.box(a, b, y, f, FOOT, .3, { k: PLAIN, fin: 3, pal: 5 }, 'bu'); for (const x of [a + .1, b - .22]) B.box(x, x + .12, y + .1, y + .22, .3, 2.75, trim(1), 'tu'); B.poly([[a - .2, y - .2, 2.72], [b + .2, y - .2, 2.72], [b + .2, f, 3.15], [a - .2, f, 3.15]], rs); B.box(a - .2, b + .2, y - .2, f, 2.6, 2.72, trim(1), 'b'); } else B.box(dx - .9, dx + .9, f - 1, f, FOOT, .3, { k: PLAIN, fin: 3, pal: 5 }, 'bu');
  if (u(10) < .6) B.box(dx + .72, dx + .86, f - .16, f, 1.95, 2.2, { k: LAMP, lit: 1 }, 'b');
  if (u(11) < .6) { const x = -hx * .55, y = hy * .35; B.box(x, x + .7, y, y + .6, e, e + rise + .9, { k: PLAIN, fin: 0, pal: 0, cap: trim(5) }, 'u'); }
  return B.finish();
}
// ---------- fuel stop (12-26): canopy on four columns, two pumps, a small shop and a price sign by the road. Its frame's middle is the forecourt's middle
function fuelStop(n) {
  const B = builder(900 + n), pole = { k: PLAIN, fin: 1, pal: 9 }, y0 = -6.5, y1 = 3.5;
  B.box(-9, 9, y0, y1, 4.72, 5.6, { k: SIGN, pal: n % 4, win: 0, cap: { k: PLAIN, fin: 1, pal: 9 } });
  for (const x of [-7, 7]) for (const y of [-4.6, 1.6]) B.box(x - .16, x + .16, y - .16, y + .16, 0, 4.72, pole, 'tu');
  for (const x of [-5, 0, 5]) for (const y of [-4, 1]) B.box(x - .45, x + .45, y - .3, y + .3, 4.68, 4.71, { k: LAMP, lit: .5 }, 't');
  for (const x of [-4.5, 4.5]) { B.box(x - 1.6, x + 1.6, -2, -1, 0, .16, { k: PLAIN, fin: 3, pal: 5 }, 'u'); B.box(x - .42, x + .42, -1.78, -1.22, .16, 1.75, { k: SIGN, pal: n % 4, win: 1, z0: .16 }, 'u'); }
  B.box(-7, 11, 8.1, 14.9, FOOT, 3.7, { k: PLAIN, fin: 1, pal: 9, cap: roofS(3) }, 'fu'); B.box(-7, 11, 8, 8.1, 2.9, 3.7, { k: SIGN, pal: n % 4, win: 0 }, 'b'); B.box(-7, 11, 8.05, 8.12, FOOT, .35, { k: PLAIN, fin: 1, pal: 5 }, 'btu');
  B.poly([[-7, 8.1, .35], [11, 8.1, .35], [11, 8.1, 2.9], [-7, 8.1, 2.9]], { k: SHOP, lit: .95, bay: 4.5, pal: 3, win: 1, top: 2.9, z0: .35 }, [[0, .35], [18, .35], [18, 2.9], [0, 2.9]]);
  B.box(9.85, 10.15, -13.6, -11.4, 0, 6, { k: SIGN, pal: n % 4, win: 2 }, 'u');   // price sign on the grass between the two ways in
  return B.finish();
}
export function buildingGeometry(key) { const [, z, n, a, b, c] = key.split('-'), q = [+n, a / 100, b / 100, c / 100]; return z === 'f' ? fuelStop(+n) : z === 'c' ? city(...q) : house(...q, z === 'r'); }

// ---------- shaders: the kit's own, with the wall worked out per pixel ----------
const swap = (s, a, b) => { if (s.split(a).length !== 2) throw Error('building shader: anchor not found once: ' + a.slice(0, 50)); return s.replace(a, () => b); };
const vertex = swap(swap(kitShaders.vertex, 'attribute float aMat;', 'attribute vec4 aB,aF,aW;varying vec4 vB,vF,vW;'), 'varying float vMat;', '').replace('vMat=aMat;', 'vB=aB;vF=aF;vW=aW;');
const facade = `
vec3 bRho,bEmit;vec2 bGloss;
uniform int maskMode;varying vec3 worldPoint,worldNormal;varying vec4 vB,vF,vW;uniform float samples;
float bh(vec3 q){q=fract(q*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
// how much of a pixel of width w lies inside a..b
float span(float x,float a,float b,float w){w=max(w,1e-4);return clamp((min(x+.5*w,b)-max(x-.5*w,a))/w,0.0,1.0);}
vec3 wallPaint(int i){
 return i==0?vec3(.20,.085,.06):i==1?vec3(.15,.095,.07):i==2?vec3(.30,.21,.13):i==3?vec3(.12,.06,.05):i==4?vec3(.46,.42,.33):i==5?vec3(.33,.33,.32):i==6?vec3(.50,.36,.25):i==7?vec3(.25,.30,.25):i==8?vec3(.22,.05,.04):vec3(.58,.57,.54);}
vec3 trimPaint(int i){return i==0?vec3(.30):i==1?vec3(.55,.54,.50):i==2?vec3(.06,.10,.09):i==3?vec3(.16,.05,.05):i==4?vec3(.05,.07,.13):vec3(.30,.30,.29);}
// brick courses, boards or panel joints on the bare wall; fades to its average by distance
vec3 finishOf(int fin,int pal,vec2 q,vec2 fw){
 vec3 c=wallPaint(pal);
 if(fin==0){float r=floor(q.y/.075),x=q.x/.225+.5*mod(r,2.0),f=1.0-smoothstep(.03,.075,fw.y);if(f>0.0){float j=max(1.0-span(fract(q.y/.075),.13,1.0,fw.y/.075),1.0-span(fract(x),.045,1.0,fw.x/.225));vec3 b=c*(.78+.5*bh(vec3(floor(x),r,7.0)));c=mix(c,mix(b,vec3(.30,.28,.25),j),f);}}
 else if(fin==2){float y=fract(q.y/.16),f=1.0-smoothstep(.06,.16,fw.y);c*=1.0-f*(.30*(1.0-smoothstep(0.0,.16,y))-.05*y);}
 else if(fin==3){vec2 g=vec2(q.x/2.4,q.y/1.6),a=fract(g);float f=1.0-smoothstep(.1,.5,max(fw.x,fw.y));c*=.92+.14*bh(vec3(floor(g),3.0));float j=max(1.0-span(a.x,.008,.992,fw.x/2.4),1.0-span(a.y,.012,.988,fw.y/1.6));c*=1.0-.5*f*j;}
 return c;
}
// a room seen through glass at (x,y) of a w x h opening: one ray against the room's box
vec3 room(vec2 q,vec2 size,vec3 d,float id,vec3 tint){
 float depth=2.6+1.6*bh(vec3(id,1.0,5.0));vec3 r=vec3(d.x,d.y,max(d.z,.05)),tt=vec3(((r.x>0.0?size.x:0.0)-q.x)/(abs(r.x)<1e-3?1e-3:r.x),((r.y>0.0?size.y:0.0)-q.y)/(abs(r.y)<1e-3?1e-3:r.y),depth/r.z);
 tt=mix(tt,vec3(1e3),lessThan(tt,vec3(0)));
 float t=min(tt.x,min(tt.y,tt.z));vec3 h=vec3(q,0)+r*t;
 vec3 c=t==tt.z?vec3(.62)*(h.y<.9?.45+.4*bh(vec3(id,floor(h.x*1.6),2.0)):1.0):t==tt.y?(r.y>0.0?vec3(1.0):vec3(.28)):vec3(.48);
 return tint*c*(1.25-.5*h.z/depth);
}
void surfaceAt(vec3 n,vec3 ray,float t,inout vec3 sn){
 int kind=int(vB.x+.5),fin=int(vB.y+.5),pal=int(vB.z+.5);float seed=floor(vB.w+.5);vec2 q=vF.xy,fw=max(fwidth(q),vec2(1e-4));
 bEmit=vec3(0);bGloss=vec2(0);
 if(kind==1){bRho=trimPaint(pal);return;}
 if(kind==2){vec3 c=pal==0?vec3(.06,.06,.065):pal==1?vec3(.17,.075,.05):pal==2?vec3(.10,.085,.07):pal==3?vec3(.12):vec3(.20,.21,.21);
  if(pal<3){vec2 g=vec2(q.x/.3,worldPoint.z/.14);float f=1.0-smoothstep(.05,.14,fwidth(worldPoint.z)),r=floor(g.y);c*=mix(1.0,(.75+.5*bh(vec3(floor(g.x+.5*mod(r,2.0)),r,seed)))*(1.0-.35*(1.0-smoothstep(0.0,.2,fract(g.y)))),f);}
  else if(pal==4){float f=1.0-smoothstep(.08,.3,fw.x);c*=1.0-.4*f*(1.0-span(fract(q.x/.4),.08,1.0,fw.x/.4));bGloss=vec2(.35,.3);}
  bRho=c;return;}
 if(kind==3){bRho=vec3(.10);bGloss=vec2(.35,.25);return;}
 if(kind==5){float s=step(.5,fract(q.x/.5));s=mix(s,.5,smoothstep(.15,.4,fw.x));vec3 a=pal==0?vec3(.22,.03,.03):pal==1?vec3(.03,.10,.06):pal==2?vec3(.04,.06,.16):vec3(.10);bRho=mix(a,pal==3?a:vec3(.5),s);return;}
 if(kind==6){vec3 a=pal==0?vec3(.20,.04,.03):pal==1?vec3(.04,.08,.06):pal==2?vec3(.05,.07,.14):vec3(.16,.09,.05);vec2 g=vec2(fract(q.x/.46),fract(q.y/.68));bRho=a*(g.x>.16&&g.x<.84&&g.y>.12&&g.y<.88?1.0:.8);bGloss=vec2(.3,.04);if(q.y>1.62&&q.y<1.9&&q.x>.14&&q.x<.78){bRho=vec3(.03);bEmit=vec3(2.0,1.4,.7);}return;}
 if(kind==8){bRho=(pal==1?vec3(.24,.22,.20):vec3(.48,.47,.45))*(1.0-.35*(1.0-smoothstep(.05,.2,fw.y))*(1.0-span(fract(q.y/.54),.04,1.0,fw.y/.54)));if(pal==1)bRho*=1.0-.5*(1.0-span(abs(q.x-1.9),.03,9.0,fw.x));return;}
 if(kind==9){bRho=vec3(.4);bEmit=vec3(60,43,22)*vW.z;return;}
 if(kind==10){   // a lit company sign: win 0 a band with a bright stripe, 1 a pump, 2 the price sign
  vec3 c=pal==0?vec3(.75,.06,.05):pal==1?vec3(.05,.22,.75):pal==2?vec3(.04,.42,.16):vec3(.85,.45,.03);int w=int(vW.y+.5);bRho=mix(vec3(.45),c,.5)*.6;
  if(abs(n.z)>.5){bRho=vec3(.4);bEmit=w==0&&n.z<0.0?vec3(1.0):vec3(0);return;}
  if(w==0){float h=fract((q.y-4.72)/.88);if(q.y<4.0)h=(q.y-2.9)/.8;bEmit=mix(vec3(2.6),c*3.4,span(h,.32,.86,fw.y/.88));return;}
  if(w==1){float s=span(q.y,1.15,1.55,fw.y);bRho=mix(c*.6,vec3(.5),step(q.y,1.0));bEmit=vec3(2.2,2.4,2.6)*s+c*1.2*span(q.y,1.6,1.75,fw.y);return;}
  float d=fract(q.y/.95),row=floor(q.y/.95),xx=fract(abs(q.x)*2.2);vec3 e=q.y>4.3?mix(c*3.2,vec3(3.0),span(q.y,4.9,5.3,fw.y)):vec3(.05);
  if(q.y<4.3&&row>0.0)e+=vec3(2.6,2.2,1.4)*span(d,.25,.75,fw.y/.95)*mix(step(.25,xx)*step(.3,bh(vec3(floor(abs(q.x)*8.8),floor(d*6.0),row))),.45,smoothstep(.05,.2,fw.x));
  bEmit=e;return;}
 if(kind==7){bRho=finishOf(fin,pal,q,fw);return;}
 vec3 tg=vec3(-n.y,n.x,0);float nd=max(.04,-dot(ray,n));vec3 into=vec3(dot(ray,tg),ray.z,nd);
 if(kind==4){   // shop or lobby window
  float bay=vF.z,door=vW.y;vec2 a=vec2(mod(q.x,bay),q.y-vW.x);float h=vW.w-vW.x,cell=door>1.5?1.5:bay/3.0,fr=1.0-span(fract(a.x/cell),.035,.965,fw.x/cell);if(door<1.5)fr=max(fr,span(a.y,h-.70,h-.64,fw.y));
  vec3 tint=pal==0?vec3(1,.80,.52):pal==1?vec3(.86,.94,1):pal==2?vec3(1,.70,.40):vec3(1,.92,.80);
  bRho=mix(vec3(.03),vec3(.06),fr);bGloss=vec2(.12,.05);
  if(vW.z>0.0){vec3 L=room(a,vec2(bay,h),into,seed+17.0*floor(q.x/bay),tint*5.5*vW.z);float shelf=door<1.5?step(.5,bh(vec3(floor(a.x*2.5),floor(a.y*2.2),seed)))*step(a.y,1.5):0.0;L*=1.0-.55*shelf*(1.0-smoothstep(.2,.6,fw.x));bEmit=L*(1.0-fr);}
  else bEmit=tint*.12*(1.0-fr);
  return;}
 // a wall with its grid of windows
 vec3 wall=finishOf(fin,pal,q,fw);bRho=wall*(.82+.18*smoothstep(0.0,2.5,q.y));
 float bay=vF.z,st=vF.w,z=q.y-vW.x;int win=int(vW.y+.5);if(z<0.0||q.y>vW.w)return;
 vec4 o=win==1?vec4(.27,.73,.24,.80):win==2?vec4(.04,.96,.10,.90):win==3?vec4(.16,.84,.10,.82):win==4?vec4(.28,.72,.14,.82):win==5?vec4(.04,.96,.04,.96):win==6?vec4(.18,.82,.20,.84):vec4(.27,.73,.34,.82);   // the opening, in parts of a cell: left, right, sill, head
 vec2 cs=vec2(bay,st),c=q/cs-vec2(0,vW.x/st),id=floor(vec2(c.x,c.y)),f=c-id,w=fw/cs;float s1=bh(vec3(id,seed)),s2=bh(vec3(id.yx,seed+9.0));
 if(win==7&&s2<.16)return;   // houses leave some bays blank
 float far=smoothstep(.45,1.1,max(w.x,w.y)),area=(o.y-o.x)*(o.w-o.z);
 float in0=span(f.x,o.x,o.y,w.x)*span(f.y,o.z,o.w,w.y);
 // sills, lintels and frames round the opening
 float px=.07/bay,pz=.10/st;if(win!=2&&win!=5){float ring=span(f.x,o.x-px,o.y+px,w.x)*span(f.y,o.z-pz,o.w+(win==1||win==4?1.8:1.0)*pz,w.y)-in0;vec3 tr=win==3?vec3(.2):fin==0?vec3(.42,.40,.36):vec3(.55,.54,.51);bRho=mix(bRho,tr,clamp(ring,0.0,1.0)*(win==6?.35:1.0));}
 else if(win==2)bRho=mix(pal==0?vec3(.09,.10,.11):pal==1?vec3(.30,.30,.29):vec3(.07,.06,.05),bRho,0.0);
 if(in0<=0.0&&far<=0.0)return;
 // the glass sits .14 m back: where the eye's ray lands on it, or on the side of the opening
 float back=win==2?.04:.14;vec2 g=f+into.xy/into.z*back/cs;bool side=(g.x<o.x||g.x>o.y||g.y<o.z||g.y>o.w)&&far<.5;
 vec2 gl=(clamp(g,o.xz,o.yw)-o.xz)/(o.yw-o.xz),size=(o.yw-o.xz)*cs;
 bool lit=s1<vW.z;
 vec3 glass=vec3(.022,.026,.03),em=vec3(0);
 float bars=0.0;vec2 gw=w/(o.yw-o.xz);
 if(win==1||win==4||win==7||win==5){bars=max(1.0-span(gl.y,0.0,.485,gw.y)-span(gl.y,.515,1.0,gw.y),1.0-span(gl.x,.05,.95,gw.x));if(win!=1)bars=max(bars,1.0-span(gl.x,0.0,.48,gw.x)-span(gl.x,.52,1.0,gw.x));}
 else if(win==3)bars=max(1.0-span(gl.x,.02,.49,gw.x)-span(gl.x,.51,.98,gw.x),0.0);else if(win==6)bars=max(1.0-span(gl.x,.03,.32,gw.x)-span(gl.x,.35,.65,gw.x)-span(gl.x,.68,.97,gw.x),0.0);
 vec3 tint=win==2?vec3(.90,.97,1):s2<.16?vec3(.80,.90,1):s2<.55?vec3(1,.78,.50):vec3(1,.68,.36);float level=(win==2?4.2:5.0)*(.35+.9*s2);
 if(lit){float cur=bh(vec3(id+3.0,seed));em=room(gl*size,size,into,seed+7.0*id.x+31.0*id.y,tint*level);
  if(win!=2&&cur<.38)em=tint*level*.34*(.85+.15*sin(gl.x*size.x*38.0)*(1.0-smoothstep(.02,.08,fw.x)));            // drawn curtains glow
  else if(win!=2&&cur<.7){float e=abs(gl.x-.5);if(e>.30)em=tint*level*.30;}                                       // open curtains
  else if(win==2&&gl.y>1.0-.6*cur)em*=.45;}                                                                       // blinds part way down
 else if(win!=2&&s2>.955)em=vec3(.15,.19,.27)*(.5+.8*s1)*(.45+.55*gl.y);                                            // a television lighting the ceiling: about one dark window in twenty
 vec3 rho=mix(glass,win==2?vec3(.06):vec3(.42),bars);em*=1.0-bars;
 if(side){rho=wall*.6;em=lit?tint*level*.05:vec3(0);}
 vec3 mean=vec3(1,.80,.55)*(win==2?4.2:5.0)*.42*vW.z*area;
 bRho=mix(mix(bRho,rho,in0),mix(wall,glass,area),far);bEmit=mix(em*in0,mean,far);if(!side)bGloss=vec2(.12,.05*in0*(1.0-bars)*(1.0-far));
}
`;
let frag = kitShaders.fragment;
frag = swap(frag, 'vec4 gloss=texelFetch(materials,ivec2(id,2),0);', 'vec4 gloss=texelFetch(materials,ivec2(id,2),0);if(id==200){rho=bRho;retro=vec3(0);gloss=vec4(bGloss,0,0);}');
frag = swap(frag, 'uniform int maskMode;varying vec3 worldPoint,worldNormal;varying float vMat;uniform float samples;', '/*BUILDING*/');
frag = swap(frag, 'int id=int(vMat+.5);', 'int id=200;');
frag = swap(frag, 'if(maskMode==2){gl_FragColor=vec4(float(id),0,p.z,0);return;}', `if(maskMode==2){gl_FragColor=vec4(${MAT('wall').toFixed(1)},0,p.z,0);return;}`);
frag = swap(frag, 'vec3 color=shade(p,n,-ray,id);', 'surfaceAt(n,ray,t,n);vec3 color=shade(p,n,-ray,id)+bEmit;');
{ // the surface code reads nothing of the lighting, but the lighting reads its results: it goes in front of the first function
  const at = frag.indexOf('vec3 shade(vec3 p,vec3 n,vec3 v,int id) {'); if (at < 0) throw Error('building shader: no shade()'); frag = frag.slice(0, at) + facade + frag.slice(at).replace('/*BUILDING*/', ''); }
export const buildingShaders = { vertex, fragment: frag };
export function buildMeshes(scene, uniforms) { return kitMeshes(scene, uniforms, buildingGeometry, [], 'bld-', () => true, buildingShaders, T.FrontSide); }
