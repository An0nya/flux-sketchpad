/* PROTOTYPE (option meshRail, branch proto/mesh-trees, 12-02): the pass guardrail as instanced triangle meshes instead of traced boxes.
   Two styles, following the drive's US / ECE flag (p.us; globalThis.SL_RAIL_STYLE 'us' | 'eu' overrides it for tests):
   US: a W-beam (two ridges, 31 cm deep, top at 0.9 m) on wooden spacer blocks on steel I-beam posts.
   EU (German / Alpine single guardrail): the same two-ridge profile lower (top at 0.75 m), on a short steel spacer, on open C-section ("Sigma") posts.
   Posts every 2 m either way. One piece = one post span: post, spacer, 2.05 m of beam (5 cm overlap onto the next piece, so a bend opens no gap)
   and the post bolt. Three variants per style, picked per piece: plain, lap joint (8 splice bolts, every other piece, as real 4 m panels) and
   dented (a dip pressed into the upper ridge).
   Piece frame (metres): x along the road from this post to the next, y toward the road, z up from the ground at the beam line. The beam centre
   sits on the old traced rail's line (y = 0); spacer and post stand behind it. Each piece's matrix (drive-touge.js builds the record) follows
   the grade and the bank. The instancing, shaders and caster plumbing are the shared kit (drive-three-kitmesh.js). */
import { shapeBuilder, kitMeshes, MAT } from './drive-three-kitmesh.js';
const STEEL = MAT('sign-back'), WOOD = MAT('bark'), POST = MAT('pole');
export const RAIL_SPAN = 2, RAIL_TOP = 0.9;
const HALF = 0.156, RIDGE = 0.0415, LAP = 0.025;   // half depth, ridge height (y = -RIDGE cos(2 pi dz / 0.156))

// ---------- geometry ----------
// key: '0' | '1' | '2' (US plain / lap / dented), 'eu-0' | 'eu-1' | 'eu-2'
function build(key) {
  const eu = key.startsWith('eu-'), variant = +key.slice(-1), ZC = eu ? 0.6 : 0.745;   // beam centre height
  const B = shapeBuilder(), { v, quad, box } = B;
  // W-beam: profile rows across the height, columns along x (more columns on the dented variant)
  const NZ = 17, NX = variant === 2 ? 21 : 2, x0 = -LAP, x1 = RAIL_SPAN + LAP;
  const dent = (x, dz) => variant === 2 ? 0.05 * Math.exp(-((x - 1.1) ** 2) / 0.12 - ((dz - 0.078) ** 2) / 0.004) : 0;
  const yOf = (dz) => -RIDGE * Math.cos(2 * Math.PI * dz / 0.156);
  const base = B.count;
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) { const x = x0 + (x1 - x0) * i / (NX - 1), dz = -HALF + 2 * HALF * j / (NZ - 1); v(x, yOf(dz) - dent(x, dz), ZC + dz, STEEL); }
  const only = globalThis.SL_RAIL_ONLY;   /* debug: 'beam' | 'block' | 'post' draws one part */
  if (!only || only === 'beam') for (let i = 0; i + 1 < NX; i++) for (let j = 0; j + 1 < NZ; j++) { const a = base + i * NZ + j; quad(a, a + NZ, a + NZ + 1, a + 1); }
  const yb = -RIDGE - 0.004;
  if (!eu) {
    // spacer block (wood) behind the centre valley, post (I-beam: two flanges and a web) behind the block, set 30 cm into the ground
    const ys = yb - 0.2, yp = ys - 0.152;
    if (!only || only === 'block') box(-0.075, 0.075, ys, yb, 0.55, 0.91, WOOD);
    if (!only || only === 'post') { box(-0.051, 0.051, ys - 0.006, ys, -0.3, 0.86, POST); box(-0.051, 0.051, yp, yp + 0.006, -0.3, 0.86, POST); box(-0.002, 0.002, yp, ys, -0.3, 0.86, POST); }
  } else {
    // short steel spacer, then a C-section post: a 55 mm face toward the road and two 100 mm flanges, open at the back, 30 cm into the ground
    const ys = yb - 0.12, yp = ys - 0.1;
    if (!only || only === 'block') box(-0.035, 0.035, ys, yb, 0.47, 0.72, STEEL);
    if (!only || only === 'post') { box(-0.0275, 0.0275, ys - 0.004, ys, -0.3, 0.7, POST); for (const s of [-1, 1]) { box(s > 0 ? 0.0235 : -0.0275, s > 0 ? 0.0275 : -0.0235, yp, ys, -0.3, 0.7, POST); box(s > 0 ? 0.008 : -0.0275, s > 0 ? 0.0275 : -0.008, yp, yp + 0.004, -0.3, 0.7, POST); } }
  }
  // bolts: hex-ish heads (boxes) on the road face; the post bolt in the centre valley, splice bolts on the lap variant
  const bolt = (x, dz) => { const y = yOf(dz); box(x - 0.014, x + 0.014, y, y + 0.012, ZC + dz - 0.014, ZC + dz + 0.014, POST); };
  bolt(0, 0);
  if (variant === 1) for (const x of [-0.11, 0.11]) for (const dz of [-0.12, -0.04, 0.04, 0.12]) bolt(x, dz);
  return B.finish();
}

// pieces: [{ key, o: origin, x, y, z: unit axes (world) }] (drive-touge.js world().rail); caster keys rail-0..2 (US), rail-eu-0..2
export function railMeshes(scene, uniforms) { return kitMeshes(scene, uniforms, build, [['0', '1', '2'], ['eu-0', 'eu-1', 'eu-2']], 'rail-'); }
