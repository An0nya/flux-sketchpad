/* PROTOTYPE (option meshUnder, branch proto/mesh-trees, 12-02): undergrowth as instanced triangle meshes instead of traced pieces.
   Grass tufts: real tapered blades. Ferns: arching fronds with real leaflets. Bushes: single-leaf cards on twigs within meshDetailNear,
   cluster cards (a twig of leaves per card) around a dark core beyond it. Geometry is generated here once (ported from the foliage samples
   page, 12-02), three variants per kind; each plant picks a variant from its id, and is placed, turned, sized and tinted per instance.
   Lighting is the drive's shade(). Leaf cards are cut out by a leaf picture made at startup, depth drawn first (the meshHoles path);
   bush leaf normals point out from the crown centre (crown shading), so the shader never flips them. */
import * as T from '../vendor/three/three.module.min.js';
import { ground } from './drive-three-shaders.js';
const D = globalThis.RF.Drive;
const lighting = ground.slice(0, ground.indexOf('vec4 roadFrame'));
const LEAF = D.MAT_KEYS.indexOf('foliage'), BARK = D.MAT_KEYS.indexOf('bark');
const SURF = { bark: 0, leaf: 1, blade: 2, core: 3 };   // aSurf: what a vertex belongs to (cut-outs only on 'leaf'; 'core' is shaded dark)

// ---------- geometry (built y up as on the samples page, turned to z up at the end) ----------
function rng(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
function builder() {
  const pos = [], nrm = [], uv = [], surf = [], shade = [], idx = [];
  return {
    vert(p, n, u, v, sf, sh) { pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); uv.push(u, v); surf.push(sf); shade.push(sh); return surf.length - 1; },
    tri(a, b, c) { idx.push(a, b, c); },
    done() {
      const n = surf.length, P = new Float32Array(n * 3), N = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { P[i * 3] = pos[i * 3]; P[i * 3 + 1] = -pos[i * 3 + 2]; P[i * 3 + 2] = pos[i * 3 + 1]; N[i * 3] = nrm[i * 3]; N[i * 3 + 1] = -nrm[i * 3 + 2]; N[i * 3 + 2] = nrm[i * 3 + 1]; }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      g.setAttribute('aSurf', new T.Float32BufferAttribute(surf, 1)); g.setAttribute('aShade', new T.Float32BufferAttribute(shade, 1)); g.setIndex(idx);
      return { geometry: g, triangles: idx.length / 3 };
    },
  };
}
const V3 = (x, y, z) => new T.Vector3(x, y, z);
// face normal of a flat strip/quad from its points (for blades and leaflets; double-sided, the shader flips toward the eye)
const faceN = (a, b, c) => new T.Vector3().subVectors(b, a).cross(new T.Vector3().subVectors(c, a)).normalize();

// grass tuft, top radius ~0.17 m, height 0.28-0.58 m: 15 blades, 4 segments, darker at the base
function grassTuft(seed) {
  const R = rng(seed), B = builder(), N = 15, S = 4;
  for (let b = 0; b < N; b++) {
    const a = R() * Math.PI * 2, r = R() * .06, h = .28 + .3 * R(), lean = .18 + .45 * R(), w = .011 + .006 * R(), turn = a + (R() - .5) * .8;
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r, dx = Math.cos(a), dz = Math.sin(a), sx = -Math.sin(turn), sz = Math.cos(turn), pts = [];
    for (let s = 0; s <= S; s++) { const t = s / S, out = lean * h * t * t, y = h * t * (1 - .25 * t * lean), ww = w * (1 - t); pts.push({ c: V3(bx + dx * out, y, bz + dz * out), w: s < S ? ww : 0, t }); }
    const n = faceN(pts[0].c.clone().addScaledVector(V3(sx, 0, sz), -1), pts[0].c.clone().addScaledVector(V3(sx, 0, sz), 1), pts[1].c);
    const ids = pts.map((q) => q.w > 0 ? [B.vert(q.c.clone().addScaledVector(V3(sx, 0, sz), -q.w), n, 0, q.t, SURF.blade, .35 + .65 * q.t), B.vert(q.c.clone().addScaledVector(V3(sx, 0, sz), q.w), n, 1, q.t, SURF.blade, .35 + .65 * q.t)] : [B.vert(q.c, n, .5, 1, SURF.blade, 1)]);
    for (let s = 0; s < S - 1; s++) { const [a0, a1] = ids[s], [b0, b1] = ids[s + 1]; B.tri(a0, a1, b0); B.tri(a1, b1, b0); }
    const [l0, l1] = ids[S - 1]; B.tri(l0, l1, ids[S][0]);
  }
  return B.done();
}
// fern, reach ~0.55 m: 7 arching fronds, a thin spine strip and 24 leaflets each
function fern(seed) {
  const R = rng(seed), B = builder(), F = 7, P = 12, SEG = 8;
  const quad = (a, b, c, d, sf, sh) => { const n = faceN(a, b, c), i = [a, b, c, d].map((p) => B.vert(p, n, 0, 0, sf, sh)); B.tri(i[0], i[1], i[2]); B.tri(i[0], i[2], i[3]); };
  for (let f = 0; f < F; f++) {
    const az = f / F * Math.PI * 2 + R() * .5, L = .5 + .2 * R(), rise = .9 + .25 * R(), dir = V3(Math.cos(az), 0, Math.sin(az)), side = V3(-Math.sin(az), 0, Math.cos(az));
    const spine = (t) => dir.clone().multiplyScalar(L * t).add(V3(0, L * (rise * t - 1.05 * t * t), 0));
    const tangent = (t) => spine(Math.min(1, t + .01)).sub(spine(Math.max(0, t - .01))).normalize();
    const tone = .85 + .3 * R();
    for (let s = 0; s < SEG; s++) { const t0 = s / SEG, t1 = (s + 1) / SEG, w0 = .006 * (1 - t0), w1 = .006 * (1 - t1), p0 = spine(t0), p1 = spine(t1);
      quad(p0.clone().addScaledVector(side, -w0), p0.clone().addScaledVector(side, w0), p1.clone().addScaledVector(side, w1), p1.clone().addScaledVector(side, -w1), SURF.bark, .8); }
    for (let p = 0; p < P; p++) {
      const t = .12 + .85 * p / P, at = spine(t), tg = tangent(t), len = .11 * Math.sin(Math.PI * Math.min(1, (t - .05) * 1.15)) + .015, wid = len * .28, up = new T.Vector3().crossVectors(side, tg).normalize();
      for (const sg of [-1, 1]) {
        const o = side.clone().multiplyScalar(sg).addScaledVector(tg, .45).normalize().add(up.clone().multiplyScalar(-.18)).normalize(), wv = new T.Vector3().crossVectors(o, up).normalize();
        const m = at.clone().addScaledVector(o, len * .4);
        quad(at.clone(), m.clone().addScaledVector(wv, wid), at.clone().addScaledVector(o, len), m.clone().addScaledVector(wv, -wid), SURF.blade, tone * (.75 + .35 * (1 - t)));
      }
    }
  }
  return B.done();
}
// bush, footprint radius 0.55 m, height ~0.92 m. cluster false: 280 single-leaf cards; true: 104 twig cards round a dark core.
function bush(seed, cluster) {
  const R = rng(seed), B = builder(), C = V3(0, .5, 0), RAD = V3(.55, .42, .55);
  // twigs: 5-sided open tubes from the base
  for (let i = 0; i < (cluster ? 5 : 6); i++) {
    const a = R() * Math.PI * 2, e = V3(Math.cos(a) * .35 * (.5 + .5 * R()), .35 + .45 * R(), Math.sin(a) * .35 * (.5 + .5 * R())), w = e.clone().normalize();
    const u = new T.Vector3().crossVectors(Math.abs(w.y) < .9 ? V3(0, 1, 0) : V3(1, 0, 0), w).normalize(), v = new T.Vector3().crossVectors(w, u), base = [];
    for (let k = 0; k < 5; k++) { const an = k / 5 * Math.PI * 2, rd = u.clone().multiplyScalar(Math.cos(an)).addScaledVector(v, Math.sin(an)); base.push([B.vert(rd.clone().multiplyScalar(.02), rd, 0, 0, SURF.bark, .8), B.vert(e.clone().addScaledVector(rd, .008), rd, 0, 1, SURF.bark, 1)]); }
    for (let k = 0; k < 5; k++) { const [a0, a1] = base[k], [b0, b1] = base[(k + 1) % 5]; B.tri(a0, b0, a1); B.tri(b0, b1, a1); }
  }
  if (cluster) {   // core: icosphere level 1 at 60 % of the crown, normals straight out
    const t = (1 + Math.sqrt(5)) / 2; let Vs = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((q) => V3(...q).normalize());
    let Fs = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const cache = new Map(), mid = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (!cache.has(k)) { Vs.push(Vs[a].clone().add(Vs[b]).normalize()); cache.set(k, Vs.length - 1); } return cache.get(k); };
    const nf = []; for (const [a, b, c] of Fs) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); } Fs = nf;
    const ids = Vs.map((d) => { const k = .88 + .24 * Math.sin(d.x * 5.1 + 1.3) * Math.sin(d.y * 4.3 + .7) * Math.sin(d.z * 4.7 + 2.1); return B.vert(C.clone().add(d.clone().multiply(RAD).multiplyScalar(.6 * k)), d, 0, 0, SURF.core, 1); });
    for (const [a, b, c] of Fs) B.tri(ids[a], ids[b], ids[c]);
  }
  const N = cluster ? 104 : 280, sw = cluster ? .13 : .038, sh = cluster ? .13 : .062;
  for (let i = 0; i < N; i++) {
    let d; do { d = V3(R() * 2 - 1, R() * 2 - 1, R() * 2 - 1); } while (d.lengthSq() > 1 || d.lengthSq() < .01);
    d.normalize(); const rr = cluster ? .55 + .45 * Math.sqrt(R()) : .45 + .55 * Math.sqrt(R()), p = C.clone().add(d.clone().multiply(RAD).multiplyScalar(rr)); if (p.y < .1) p.y = .1 + R() * .1;
    const face = d.clone().add(V3(R() - .5, R() - .5, R() - .5).multiplyScalar(cluster ? 1.1 : 1.4)).normalize();
    let u, v;
    if (cluster) { v = d.clone().addScaledVector(face, -d.dot(face)); if (v.lengthSq() < 1e-4) v.set(0, 1, 0); v.normalize(); u = new T.Vector3().crossVectors(v, face).normalize(); }
    else { u = new T.Vector3().crossVectors(Math.abs(face.y) < .9 ? V3(0, 1, 0) : V3(1, 0, 0), face).normalize(); v = new T.Vector3().crossVectors(face, u).normalize(); }
    const bent = p.clone().sub(C).divide(RAD).normalize(), depth = cluster ? .45 + .55 * Math.min(1, (rr - .55) / .45) : 1, tone = (.8 + .4 * R()) * depth, off = cluster ? -sh * .6 : 0;
    const q = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]].map(([a, b, tu, tv]) => B.vert(p.clone().addScaledVector(u, a * sw).addScaledVector(v, b * sh + off), bent, tu, tv, SURF.leaf, tone));
    B.tri(q[0], q[1], q[2]); B.tri(q[0], q[2], q[3]);
  }
  return B.done();
}
// leaf pictures (white, alpha cut-out; the shader tints them): one leaf, or a twig of ~13 leaves
function leafPicture(cluster) {
  const c = document.createElement('canvas'); c.width = cluster ? 192 : 64; c.height = cluster ? 192 : 128; const x = c.getContext('2d');
  const leaf = (cx, cy, ang, len, g) => { x.save(); x.translate(cx, cy); x.rotate(ang); const w = len * .42; x.fillStyle = `rgb(${g},${g},${g})`; x.beginPath(); x.moveTo(0, 0);
    x.bezierCurveTo(w, -len * .25, w * .8, -len * .8, 0, -len); x.bezierCurveTo(-w * .8, -len * .8, -w, -len * .25, 0, 0); x.fill(); x.strokeStyle = 'rgba(0,0,0,.3)'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(0, -2); x.lineTo(0, -len * .92); x.stroke(); x.restore(); };
  if (!cluster) leaf(32, 124, 0, 120, 255);
  else { const R = rng(3); x.strokeStyle = '#3a2a1c'; x.lineWidth = 3; x.beginPath(); x.moveTo(96, 190); x.quadraticCurveTo(80, 110, 104, 30); x.stroke();
    const at = (t) => { const u = 1 - t; return [u * u * 96 + 2 * u * t * 80 + t * t * 104, u * u * 190 + 2 * u * t * 110 + t * t * 30]; };
    for (let i = 0; i < 10; i++) { const t = .18 + .08 * i, [px, py] = at(t), side = i % 2 ? 1 : -1; leaf(px, py, side * (.75 + .35 * R()) - .1, 40 + 18 * R() - i * 1.2, 170 + Math.floor(85 * R())); }
    leaf(...at(1), .05, 44, 235); leaf(...at(.97), -.5, 38, 205); leaf(...at(.97), .6, 38, 215); }
  const t = new T.CanvasTexture(c); t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; return t;
}

// ---------- shaders ----------
const vertex = `invariant gl_Position;uniform vec3 eye;uniform float tanH;uniform vec2 size;uniform mat3 carFromWorld;
attribute float aSurf,aShade;attribute vec3 aTint;varying vec2 vUv;varying vec3 worldPoint,worldNormal,vTint;varying float vSurf,vShade;
void main(){vec4 p=instanceMatrix*vec4(position,1);vUv=uv;vSurf=aSurf;vShade=aShade;vTint=aTint;worldPoint=p.xyz;worldNormal=mat3(instanceMatrix)*normal;
 vec3 q=carFromWorld*(p.xyz-eye);gl_Position=vec4(-q.y/tanH,q.z/(tanH*size.y/size.x),(2.0*min(.99999,length(p.xyz-eye)/5000.0)-1.0)*q.x,q.x);}
`;
// pass (12-02): the flat-ground test the traced objects carry; passShader swaps it for the terrain-depth test on pass frames (same as drive-three-treemesh.js)
const OCC = 'if(ray.z<0.0 && t>=-eye.z/ray.z)discard;', OCC_DECL = 'uniform float samples;';
const varyings = 'varying vec2 vUv;varying vec3 worldPoint,worldNormal,vTint;varying float vSurf,vShade;';
const fragment = lighting + `
uniform sampler2D pic;uniform int maskMode;${varyings}${OCC_DECL}
void main(){int s=int(vSurf+.5);
 vec3 p=worldPoint,n=normalize(worldNormal),ray=normalize(p-eye);float t=length(p-eye);${OCC}
 if(s!=${SURF.leaf}&&dot(n,ray)>0.0)n=-n;
 int id=s==${SURF.bark}?${BARK}:${LEAF};
 if(maskMode==2){gl_FragColor=vec4(float(id),0,p.z,0);return;}
 if(maskMode>0){gl_FragColor=vec4(0,0,0,1);return;}
 vec3 color=shade(p,n,-ray,id)*vShade*(s==${SURF.bark}?vec3(1):vTint);
 if(s==${SURF.leaf})color*=texture(pic,vUv).r;
 if(s==${SURF.core})color*=.22;
 if(sigma>0.0){float T=exp(-sigma*t); color=color*T+vec3(ambient*0.012*(1.0+0.8*max(0.0,1.0-abs(ray.z)*8.0))*(1.0-T));}
 if(scatterSteps>0) color+=inScatter(ray,t,scatterJitter());
 if(haloOn>0) color+=haloScatter(t);
 gl_FragColor=vec4(color,1);
}`;
// depth-only twin for textured plants: cut the leaf cards by the picture's alpha
const depthFragment = lighting + `uniform sampler2D pic;${varyings}${OCC_DECL}void main(){{vec3 ray=normalize(worldPoint-eye);float t=length(worldPoint-eye);${OCC}}if(int(vSurf+.5)==${SURF.leaf}&&texture(pic,vUv).a<.5)discard;gl_FragColor=vec4(0);}`;

// One kind + variant: instanced mesh (+ depth twin when it has leaf cards). Per instance: matrix and tint (aTint).
function plantPool(scene, uniforms, built, picture) {
  const g = built.geometry; let mesh = null, depth = null, cap = 0, tint = null, locals = [];
  const drop = () => { for (const m of [mesh, depth]) if (m) { scene.remove(m); m.material.dispose(); } mesh = depth = null; };
  function ensure(n) {
    if (mesh && cap >= n) return; cap = Math.max(64, n * 2); drop();
    tint = new T.InstancedBufferAttribute(new Float32Array(cap * 3), 3); g.setAttribute('aTint', tint);
    const mk = (fs, extra) => { const local = { ...uniforms, maskMode: { value: 0 }, pic: { value: picture } }; locals.push(local); return new T.ShaderMaterial({ uniforms: local, vertexShader: vertex, fragmentShader: fs, depthTest: true, side: T.DoubleSide, ...extra }); };
    locals = [];
    mesh = new T.InstancedMesh(g, mk(fragment, picture ? { depthWrite: false, depthFunc: T.EqualDepth } : { depthWrite: true, depthFunc: T.LessDepth }), cap);
    if (picture) { depth = new T.InstancedMesh(g, mk(depthFragment, { depthWrite: true, depthFunc: T.LessDepth, colorWrite: false }), cap); depth.instanceMatrix = mesh.instanceMatrix; depth.renderOrder = -1; }
    for (const m of [mesh, depth]) if (m) { m.frustumCulled = false; scene.add(m); }
  }
  const matrix = new T.Matrix4(), rotation = new T.Quaternion(), scale = new T.Vector3(), position = new T.Vector3(), zAxis = new T.Vector3(0, 0, 1);
  return {
    triangles: built.triangles,
    update(list) {
      if (!list.length) { for (const m of [mesh, depth]) if (m) m.count = 0; return; }
      ensure(list.length);
      list.forEach((q, i) => { position.set(q.x, q.y, q.z || 0); rotation.setFromAxisAngle(zAxis, q.yaw); scale.set(q.sx, q.sx, q.sz); matrix.compose(position, rotation, scale); mesh.setMatrixAt(i, matrix); tint.setXYZ(i, q.tint[0], q.tint[1], q.tint[2]); });
      for (const m of [mesh, depth]) if (m) m.count = list.length; mesh.instanceMatrix.needsUpdate = true; tint.needsUpdate = true;
    },
    mask(on) { for (const l of locals) l.maskMode.value = on; },
    part() { return mesh ? { geometry: g, matrix: mesh.instanceMatrix, count: mesh.count, pic: picture } : null; },   // lampShadows casters
    dispose() { drop(); g.dispose(); },
  };
}

const VARIANTS = 3, REF = { grass: .17, fern: .55, bushR: .55, bushH: .92 };
export function underMeshes(scene, uniforms) {
  const samplesU = { value: 1 }, U = () => ({ ...uniforms, samples: samplesU });   // samples: the terrain test (pass frames)
  let pools = null, pics = null;
  const state = { plants: 0, triangles: 0, byKind: {} };
  function build() {
    pics = { leaf: leafPicture(false), cluster: leafPicture(true) }; pools = {};
    for (let v = 0; v < VARIANTS; v++) {
      pools['grass' + v] = plantPool(scene, U(), grassTuft(101 + v * 17), null);
      pools['fern' + v] = plantPool(scene, U(), fern(211 + v * 23), null);
      pools['bush' + v] = plantPool(scene, U(), bush(307 + v * 29, false), pics.leaf);
      pools['bushcore' + v] = plantPool(scene, U(), bush(401 + v * 31, true), pics.cluster);
    }
  }
  return {
    state,
    samples(ss) { samplesU.value = ss; },
    // plants: [{kind 'bush'|'fern'|'grass', x, y, r (bush footprint) | s (fern/tuft top radius), H (bush height), yaw, tint, id, dist}]; near: m
    update(plants, on, near) {
      if (!on) plants = [];
      if (plants.length && !pools) build();
      if (!pools) { state.plants = state.triangles = 0; return; }
      const lists = {}; for (const k in pools) lists[k] = [];
      for (const pl of plants) {
        const v = pl.id % VARIANTS;
        if (pl.kind === 'bush') lists[(pl.dist < near ? 'bush' : 'bushcore') + v].push({ x: pl.x, y: pl.y, z: pl.z, yaw: pl.yaw, sx: pl.r / REF.bushR, sz: pl.H / REF.bushH, tint: pl.tint });
        else { const k = pl.s / (pl.kind === 'fern' ? REF.fern : REF.grass); lists[pl.kind + v].push({ x: pl.x, y: pl.y, z: pl.z, yaw: pl.yaw, sx: k, sz: k, tint: pl.tint }); }
      }
      let tris = 0; state.byKind = {};
      for (const k in pools) { pools[k].update(lists[k]); tris += lists[k].length * pools[k].triangles; const kind = k.replace(/\d$/, ''); state.byKind[kind] = (state.byKind[kind] || 0) + lists[k].length; }
      state.plants = plants.length; state.triangles = tris;
    },
    mask(on) { if (pools) for (const k in pools) pools[k].mask(on); },
    // lampShadows casters: ferns and bushes (grass tufts are too small to matter); bush leaf cards cut by their picture (aSurf 1 only)
    casters() { const out = []; if (pools) for (const k in pools) { if (k.startsWith('grass')) continue; const q = pools[k].part(); if (q && q.count) out.push({ key: 'under-' + k, geometry: q.geometry, matrix: q.matrix, count: q.count, pic: q.pic, cut: q.pic ? 2 : 0 }); } return out; },
    dispose() { if (pools) for (const k in pools) pools[k].dispose(); if (pics) { pics.leaf.dispose(); pics.cluster.dispose(); } pools = pics = null; },
  };
}
