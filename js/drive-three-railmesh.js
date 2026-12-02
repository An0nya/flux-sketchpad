/* PROTOTYPE (option meshRail, branch proto/mesh-trees, 12-02): the pass guardrail as instanced triangle meshes instead of traced boxes.
   US style: a W-beam (two ridges, 31 cm deep) on wooden spacer blocks on steel I-beam posts, one post every 2 m. One piece = one post span:
   post, spacer, 2.05 m of beam (5 cm overlap onto the next piece, so a bend opens no gap) and the post bolt. Three variants, picked per piece:
   plain, lap joint (8 splice bolts, every other piece, as real 4 m panels) and dented (a dip pressed into the upper ridge).
   Piece frame (metres): x along the road from this post to the next, y toward the road, z up from the ground at the beam line. The beam centre
   sits on the old traced rail's line (y = 0); spacer and post stand behind it. Each piece's matrix (drive-touge.js builds the record) follows
   the grade and the bank. Lighting is the drive's shade(), so street lamps, headlights, lamp shadows and car shadows all reach it. */
import * as T from '../vendor/three/three.module.min.js';
import { ground } from './drive-three-shaders.js';
const D = globalThis.RF.Drive;
const lighting = ground.slice(0, ground.indexOf('vec4 roadFrame'));
const STEEL = D.MAT_KEYS.indexOf('sign-back'), WOOD = D.MAT_KEYS.indexOf('bark'), POST = D.MAT_KEYS.indexOf('pole');
export const RAIL_SPAN = 2, RAIL_TOP = 0.9;
const ZC = 0.745, HALF = 0.156, RIDGE = 0.0415, LAP = 0.025;   // beam centre height, half depth, ridge height (y = -RIDGE cos(2 pi dz / 0.156))

// ---------- geometry ----------
function build(variant) {
  const pos = [], mat = [], idx = [];
  const v = (x, y, z, m) => { pos.push(x, y, z); mat.push(m); return mat.length - 1; };
  const quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);
  // axis-aligned box, its own vertices per face (flat normals)
  const box = (x0, x1, y0, y1, z0, z1, m) => {
    const P = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    for (const f of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7]]) { const b = mat.length; for (const k of f) v(...P[k], m); quad(b, b + 1, b + 2, b + 3); }
  };
  // W-beam: profile rows across the height, columns along x (more columns on the dented variant)
  const NZ = 17, NX = variant === 2 ? 21 : 2, x0 = -LAP, x1 = RAIL_SPAN + LAP;
  const dent = (x, dz) => variant === 2 ? 0.05 * Math.exp(-((x - 1.1) ** 2) / 0.12 - ((dz - 0.078) ** 2) / 0.004) : 0;
  const yOf = (dz) => -RIDGE * Math.cos(2 * Math.PI * dz / 0.156);
  const base = mat.length;
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) { const x = x0 + (x1 - x0) * i / (NX - 1), dz = -HALF + 2 * HALF * j / (NZ - 1); v(x, yOf(dz) - dent(x, dz), ZC + dz, STEEL); }
  if (!globalThis.SL_RAIL_ONLY || globalThis.SL_RAIL_ONLY === 'beam') for (let i = 0; i + 1 < NX; i++) for (let j = 0; j + 1 < NZ; j++) { const a = base + i * NZ + j; quad(a, a + NZ, a + NZ + 1, a + 1); }
  // spacer block (wood) behind the centre valley, post (I-beam: two flanges and a web) behind the block, set 30 cm into the ground
  const yb = -RIDGE - 0.004, ys = yb - 0.2, yp = ys - 0.152;
  const only = globalThis.SL_RAIL_ONLY;   /* debug: 'beam' | 'block' | 'post' draws one part */
  if (!only || only === 'block') box(-0.075, 0.075, ys, yb, 0.55, 0.91, WOOD);
  if (!only || only === 'post') { box(-0.051, 0.051, ys - 0.006, ys, -0.3, 0.86, POST); box(-0.051, 0.051, yp, yp + 0.006, -0.3, 0.86, POST); box(-0.002, 0.002, yp, ys, -0.3, 0.86, POST); }
  // bolts: hex-ish heads (boxes) on the road face; the post bolt in the centre valley, splice bolts on the lap variant
  const bolt = (x, dz) => { const y = yOf(dz); box(x - 0.014, x + 0.014, y, y + 0.012, ZC + dz - 0.014, ZC + dz + 0.014, POST); };
  bolt(0, 0);
  if (variant === 1) for (const x of [-0.11, 0.11]) for (const dz of [-0.12, -0.04, 0.04, 0.12]) bolt(x, dz);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('aMat', new T.Float32BufferAttribute(mat, 1)); g.setIndex(idx);
  g.computeVertexNormals();   // boxes have their own vertices per face, so only the beam is smoothed
  return { geometry: g, triangles: idx.length / 3 };
}

// ---------- shaders (as drive-three-undermesh.js; the material comes per vertex) ----------
const vertex = `invariant gl_Position;uniform vec3 eye;uniform float tanH;uniform vec2 size;uniform mat3 carFromWorld;
attribute float aMat;varying vec3 worldPoint,worldNormal;varying float vMat;
void main(){vec4 p=instanceMatrix*vec4(position,1);vMat=aMat;worldPoint=p.xyz;worldNormal=mat3(instanceMatrix)*normal;
 vec3 q=carFromWorld*(p.xyz-eye);gl_Position=vec4(-q.y/tanH,q.z/(tanH*size.y/size.x),(2.0*min(.99999,length(p.xyz-eye)/5000.0)-1.0)*q.x,q.x);}
`;
// pass: the flat-ground test the traced objects carry; passShader swaps it for the terrain-depth test (same as the plant meshes)
const OCC = 'if(ray.z<0.0 && t>=-eye.z/ray.z)discard;', OCC_DECL = 'uniform float samples;';
const fragment = lighting + `
uniform int maskMode;varying vec3 worldPoint,worldNormal;varying float vMat;${OCC_DECL}
void main(){
 vec3 p=worldPoint,n=normalize(worldNormal),ray=normalize(p-eye);float t=length(p-eye);${OCC}
 if(dot(n,ray)>0.0)n=-n;
 int id=int(vMat+.5);
 if(maskMode==2){gl_FragColor=vec4(float(id),0,p.z,0);return;}
 if(maskMode>0){gl_FragColor=vec4(0,0,0,1);return;}
 vec3 color=shade(p,n,-ray,id);
 if(sigma>0.0){float T=exp(-sigma*t); color=color*T+vec3(ambient*0.012*(1.0+0.8*max(0.0,1.0-abs(ray.z)*8.0))*(1.0-T));}
 if(scatterSteps>0) color+=inScatter(ray,t,scatterJitter());
 if(haloOn>0) color+=haloScatter(t);
 gl_FragColor=vec4(color,1);
}`;

export function railMeshes(scene, uniforms) {
  const samplesU = { value: 1 }; let pools = null;
  const state = { pieces: 0, triangles: 0 };
  function pool(built) {
    const local = { ...uniforms, samples: samplesU, maskMode: { value: 0 } }; let mesh = null, cap = 0;
    const ensure = (n) => { if (mesh && cap >= n) return; cap = Math.max(64, n * 2); if (mesh) { scene.remove(mesh); mesh.material.dispose(); }
      mesh = new T.InstancedMesh(built.geometry, new T.ShaderMaterial({ uniforms: local, vertexShader: vertex, fragmentShader: fragment, depthTest: true, depthWrite: true, side: T.DoubleSide }), cap); mesh.frustumCulled = false; scene.add(mesh); };
    const m4 = new T.Matrix4();
    return {
      triangles: built.triangles,
      update(list) { if (!list.length) { if (mesh) mesh.count = 0; return; } ensure(list.length);
        list.forEach((q, i) => { m4.set(q.x[0], q.y[0], q.z[0], q.o[0], q.x[1], q.y[1], q.z[1], q.o[1], q.x[2], q.y[2], q.z[2], q.o[2], 0, 0, 0, 1); mesh.setMatrixAt(i, m4); });
        mesh.count = list.length; mesh.instanceMatrix.needsUpdate = true; },
      mask(on) { local.maskMode.value = on; },
      part() { return mesh && mesh.count ? { geometry: built.geometry, matrix: mesh.instanceMatrix, count: mesh.count } : null; },
      dispose() { if (mesh) { scene.remove(mesh); mesh.material.dispose(); } built.geometry.dispose(); mesh = null; },
    };
  }
  return {
    state,
    samples(ss) { samplesU.value = ss; },
    // pieces: [{o: origin, x, y, z: unit axes (world), variant 0 | 1 | 2}] (drive-touge.js world().rail)
    update(pieces) {
      if (pieces.length && !pools) pools = [0, 1, 2].map((k) => pool(build(k)));
      if (!pools) { state.pieces = state.triangles = 0; return; }
      const lists = [[], [], []]; for (const q of pieces) lists[q.variant].push(q);
      let tris = 0; pools.forEach((pl, k) => { pl.update(lists[k]); tris += lists[k].length * pl.triangles; });
      state.pieces = pieces.length; state.triangles = tris;
    },
    mask(on) { if (pools) for (const pl of pools) pl.mask(on); },
    // casters for the car shadow maps and the street-lamp maps (solid: nothing cut out)
    casters() { const out = []; if (pools) pools.forEach((pl, k) => { const q = pl.part(); if (q) out.push({ key: 'rail-' + k, geometry: q.geometry, matrix: q.matrix, count: q.count, pic: null, cut: 0 }); }); return out; },
    dispose() { if (pools) for (const pl of pools) pl.dispose(); pools = null; },
  };
}
