/* PROTOTYPE (branch proto/mesh-trees, 12-02): the shared part of the road-furniture meshes (guardrail, lamp poles, signs), lifted out of
   drive-three-railmesh.js so each kind only writes its geometry.
   A kit = named geometries, built on first use: build(key) -> { geometry, triangles }. Each frame the caller hands a list of records
   { key, o, x, y, z }: o = origin (world), x, y, z = the frame's columns (world; need not be unit or square, a lamp's y axis is sheared so its head
   lands on the ground under the traced lens). One InstancedMesh per key. Keys come in sets (sets: [[k, ...], ...]); the first record of any key
   builds its whole set, in set order, so the draw order (which breaks depth ties, e.g. the overlapping beam ends) stays fixed.
   Material comes per vertex (aMat, a MAT_KEYS index); lighting is the drive's shade(), so street lamps, headlights, lamp shadows and car
   shadows all reach it. */
import * as T from '../vendor/three/three.module.min.js';
import { ground } from './drive-three-shaders.js';
const D = globalThis.RF.Drive;
const lighting = ground.slice(0, ground.indexOf('vec4 roadFrame'));

// ---------- geometry helper: positions + per-vertex material + index ----------
export function shapeBuilder() {
  const pos = [], mat = [], idx = [];
  const v = (x, y, z, m) => { pos.push(x, y, z); mat.push(m); return mat.length - 1; };
  const quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);
  const tri = (a, b, c) => idx.push(a, b, c);
  // axis-aligned box, its own vertices per face (flat normals)
  const box = (x0, x1, y0, y1, z0, z1, m) => {
    const P = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    for (const f of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7]]) { const b = mat.length; for (const k of f) v(...P[k], m); quad(b, b + 1, b + 2, b + 3); }
  };
  // a tube along a polyline of centre points c[i] with radius r[i] (n sides); the ring at each point is square to the mean of its two segments
  const tube = (c, r, n, m) => {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unit = (a) => { const L = Math.hypot(...a) || 1; return a.map((u) => u / L); };
    const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], base = mat.length;
    let prevU = null;
    for (let i = 0; i < c.length; i++) {
      const t = unit(sub(c[Math.min(i + 1, c.length - 1)], c[Math.max(i - 1, 0)]));
      let u = prevU ? unit(cr(cr(t, prevU), t)) : unit(cr(t, Math.abs(t[2]) < .9 ? [0, 0, 1] : [1, 0, 0]));   // parallel transport: no twist round the bend
      if (prevU && !Number.isFinite(u[0])) u = prevU;
      const w = cr(t, u); prevU = u;
      for (let k = 0; k < n; k++) { const a = 2 * Math.PI * k / n, ca = Math.cos(a) * r[i], sa = Math.sin(a) * r[i]; v(c[i][0] + ca * u[0] + sa * w[0], c[i][1] + ca * u[1] + sa * w[1], c[i][2] + ca * u[2] + sa * w[2], m); }
    }
    for (let i = 0; i + 1 < c.length; i++) for (let k = 0; k < n; k++) { const a = base + i * n + k, b = base + i * n + (k + 1) % n; quad(a, b, b + n, a + n); }
  };
  // a flat polygon (convex or a fan from its first point) in the y-z plane at x, facing -x
  const fan = (x, pts, m) => { const b = mat.length; for (const [y, z] of pts) v(x, y, z, m); for (let i = 1; i + 1 < pts.length; i++) tri(b, b + i + 1, b + i); };
  // a flat strip between two polylines (same length) in the y-z plane at x
  const strip = (x, A, B, m) => { const b = mat.length; for (let i = 0; i < A.length; i++) { v(x, A[i][0], A[i][1], m); v(x, B[i][0], B[i][1], m); } for (let i = 0; i + 1 < A.length; i++) quad(b + 2 * i, b + 2 * i + 2, b + 2 * i + 3, b + 2 * i + 1); };
  const finish = () => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('aMat', new T.Float32BufferAttribute(mat, 1)); g.setIndex(idx);
    g.computeVertexNormals();   // boxes and flat pieces have their own vertices, so only shared-vertex surfaces (beam, tubes) are smoothed
    return { geometry: g, triangles: idx.length / 3 };
  };
  return { v, quad, tri, box, tube, fan, strip, finish, get count() { return mat.length; } };
}
export const MAT = (k) => D.MAT_KEYS.indexOf(k);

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
 gl_FragDepth=min(.99999,t/5000.0);   /* the exact depth per pixel, as the traced objects write it. The vertex depth (t at each corner, blended across the triangle) runs a few mm
                                         deep in the middle of a big board seen at an angle, and a sign's layers are 3 to 5 mm apart: the bracket behind showed through (Anya's phone, 12-02) */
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

export const kitShaders = { vertex, fragment };   // the skinned actors draw with the same pair (drive-three-actormesh.js)
// build(key) -> { geometry, triangles }; sets: [[key, ...], ...]; prefix: caster key prefix (caster key = prefix + key)
export function kitMeshes(scene, uniforms, build, sets, prefix, casts = () => true, shaders = kitShaders, side = T.DoubleSide) {   // casts(key): does this piece go into the shadow maps
  const samplesU = { value: 1 }, pools = new Map(), order = [];
  const state = { pieces: 0, triangles: 0 };
  function pool(built) {
    const local = { ...uniforms, samples: samplesU, maskMode: { value: 0 } }; let mesh = null, cap = 0;
    const ensure = (n) => { if (mesh && cap >= n) return; cap = Math.max(64, n * 2); if (mesh) { scene.remove(mesh); mesh.material.dispose(); }
      mesh = new T.InstancedMesh(built.geometry, new T.ShaderMaterial({ uniforms: local, vertexShader: shaders.vertex, fragmentShader: shaders.fragment, depthTest: true, depthWrite: true, side }), cap); mesh.frustumCulled = false; scene.add(mesh); };
    const m4 = new T.Matrix4();
    return {
      triangles: built.triangles,
      update(list) { if (!list.length) { if (mesh) mesh.count = 0; return; } ensure(list.length);
        list.forEach((q, i) => { m4.set(q.x[0], q.y[0], q.z[0], q.o[0], q.x[1], q.y[1], q.z[1], q.o[1], q.x[2], q.y[2], q.z[2], q.o[2], 0, 0, 0, 1); mesh.setMatrixAt(i, m4); });
        mesh.count = list.length; mesh.instanceMatrix.needsUpdate = true; },
      mask(on) { local.maskMode.value = on; },
      mesh() { return mesh && mesh.count ? mesh : null; },
      part() { return mesh && mesh.count ? { geometry: built.geometry, matrix: mesh.instanceMatrix, count: mesh.count } : null; },
      dispose() { if (mesh) { scene.remove(mesh); mesh.material.dispose(); } built.geometry.dispose(); mesh = null; },
    };
  }
  const need = (key) => { if (pools.has(key)) return; const set = sets.find((s) => s.includes(key)) || [key]; for (const k of set) if (!pools.has(k)) { pools.set(k, pool(build(k))); order.push(k); } };
  return {
    state,
    samples(ss) { samplesU.value = ss; },
    // records: [{ key, o, x, y, z }]
    update(records) {
      for (const q of records) need(q.key);
      if (!order.length) { state.pieces = state.triangles = 0; return; }
      const lists = new Map(order.map((k) => [k, []])); for (const q of records) lists.get(q.key).push(q);
      let tris = 0; for (const k of order) { const pl = pools.get(k), l = lists.get(k); pl.update(l); tris += l.length * pl.triangles; }
      state.pieces = records.length; state.triangles = tris;
    },
    mask(on) { for (const pl of pools.values()) pl.mask(on); },
    meshes() { return order.map((k) => pools.get(k).mesh()).filter(Boolean); },   // what is drawn now
    // casters for the car shadow maps and the street-lamp maps (solid: nothing cut out)
    casters() { const out = []; for (const k of order) { const q = casts(k) && pools.get(k).part(); if (q) out.push({ key: prefix + k, geometry: q.geometry, matrix: q.matrix, count: q.count, pic: null, cut: 0 }); } return out; },
    dispose() { for (const pl of pools.values()) pl.dispose(); pools.clear(); order.length = 0; },
  };
}
