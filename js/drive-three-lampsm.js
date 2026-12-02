/* PROTOTYPE (option lampShadows, branch proto/mesh-trees, 12-02): shadow maps for the nearest street lamps, flat (non-pass) frames.
   One map per shadowed lamp, looking straight down from the lamp head, wide angle (half angle LSM_HALF, tan in lsmL[m].w). Maps are stacked in ONE
   float red target (map m = rows m*res .. (m+1)*res-1), colour = distance from the lamp / LSM_DEPTH, cleared to 1 = nothing in the way; the depth
   buffer keeps the nearest caster. Casters: the instanced mesh trees and mesh undergrowth only (traced objects receive but don't cast), drawn with
   their own instance matrices and cheaper geometry (middle-detail trees); leaf cards cut by their picture. Instances farther than the lamp's ground
   footprint + 6 m from it are left out of that map (CPU, per map, 12-02; the vertex shader keeps the test as a backstop). Receivers: everything that calls shade() (road, traced objects, meshes) through the
   LAMPSM block in drive-three-shaders.js, which multiplies a lamp's light by lsmLit(i, p, n). Off: nothing here is built, and the LAMPSM define is unset
   (the shader text is the old one after the preprocessor). */
import * as T from '../vendor/three/three.module.min.js';
export const LSM_MAX = 8, LSM_DEPTH = 100, LSM_HALF = 70 * Math.PI / 180;

const vertex = `uniform vec4 lsmLamp;uniform float lsmCull;attribute float aSurf;varying vec2 vUv;varying float vSurf,vR;
void main(){vec4 c=instanceMatrix*vec4(0,0,0,1);vec4 p=instanceMatrix*vec4(position,1);vec3 v=p.xyz-lsmLamp.xyz;float d=-v.z;vUv=uv;vSurf=aSurf;vR=length(v);
 if(length(c.xy-lsmLamp.xy)>lsmCull){gl_Position=vec4(2,2,2,1);return;}
 gl_Position=vec4(v.x/lsmLamp.w,v.y/lsmLamp.w,(2.0*min(.99999,vR/${LSM_DEPTH.toFixed(1)})-1.0)*d,d);}
`;
// cut: 0 solid, 1 the whole mesh is leaf cards (detailed tree leaves), 2 only vertices marked leaf (aSurf 1: undergrowth bushes)
const fragment = `uniform sampler2D pic;uniform int cut;varying vec2 vUv;varying float vSurf,vR;
void main(){if(cut==1&&texture(pic,vUv).a<.5)discard;if(cut==2&&int(vSurf+.5)==1&&texture(pic,vUv).a<.5)discard;gl_FragColor=vec4(vR/${LSM_DEPTH.toFixed(1)},0,0,1);}`;

export function lampShadows(renderer) {
  const scene = new T.Scene(), camera = new T.Camera(), lampU = { value: new T.Vector4() }, cullU = { value: 30 }, meshes = new Map();
  let target = null, res = 512, maps = 0;
  const state = { maps: 0, casters: 0, triangles: 0 };
  // casters: [{key, geometry, matrix (the pool's instanceMatrix attribute), count, pic, cut}]
  function sync(casters) {
    const seen = new Set(); let tris = 0, n = 0;
    for (const c of casters) {
      seen.add(c.key); let m = meshes.get(c.key);
      if (!m || m.geometry !== c.geometry) {
        if (m) { scene.remove(m); m.material.dispose(); }
        const mat = new T.ShaderMaterial({ uniforms: { lsmLamp: lampU, lsmCull: cullU, pic: { value: c.pic || null }, cut: { value: c.cut || 0 } }, vertexShader: vertex, fragmentShader: fragment, side: T.DoubleSide, depthTest: true, depthWrite: true });
        m = new T.InstancedMesh(c.geometry, mat, 64); m.frustumCulled = false; scene.add(m); meshes.set(c.key, m);
      }
      // per-map culling (12-02): each map gets its own copy of only the instances under its lamp (see render); the pool's matrices are the source
      m.userData.src = c.matrix; m.userData.srcCount = c.count; m.userData.perTri = c.geometry.index ? c.geometry.index.count / 3 : 0;
      if (m.instanceMatrix.count < c.count) { m.instanceMatrix = new T.InstancedBufferAttribute(new Float32Array(Math.max(64, c.count * 2) * 16), 16); }
      n += c.count;
    }
    for (const [k, m] of meshes) if (!seen.has(k)) { scene.remove(m); m.material.dispose(); meshes.delete(k); }
    state.casters = n;
  }
  return {
    state,
    // lights: world.lights (the uniform order); eye: [x, y, z]; count: how many lamps; u: the shared uniforms. Returns true when any map was drawn.
    // pass (12-02): heads sit at terrain height, so the pass picks its street lamps by their lampStreet marker instead of the 3 m test (flat frames keep the test)
    render(lights, eye, count, casters, u, pass = false) {
      // the nearest street lamps (heads above 3 m) to a point 15 m ahead of the eye: the road in view, not the lamp just passed
      const ax = eye[0] + 15, ay = eye[1];
      const pick = lights.map((q, i) => ({ q, i, r: Math.hypot(q.x - ax, q.y - ay) })).filter((o) => (pass ? !!o.q.lampStreet : o.q.z > 3)).sort((a, b) => a.r - b.r).slice(0, Math.min(count, LSM_MAX));
      for (let i = 0; i < 16; i++) u.lsmOf.value[i].set(0, 0, 0, 0);
      maps = pick.length; state.maps = maps; if (!maps) return false;
      if (!target || target.height !== res * maps) { if (target) target.dispose(); target = new T.WebGLRenderTarget(res, res * maps, { type: T.FloatType, format: T.RedFormat, depthBuffer: true, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); }
      sync(casters);
      const tan = Math.tan(LSM_HALF), keepColor = new T.Color(), keepAlpha = renderer.getClearAlpha(); renderer.getClearColor(keepColor);
      const keepAuto = renderer.autoClear; renderer.autoClear = false;   // render() would otherwise clear the whole target per map
      renderer.setRenderTarget(target); renderer.setClearColor(0xffffff, 1); renderer.clear(true, true, false);
      let drawn = 0;
      pick.forEach(({ q, i }, m) => {
        lampU.value.set(q.x, q.y, q.z, tan); cullU.value = q.z * tan + 6;
        // copy in only the instances whose base is within the lamp's footprint + 6 m (the vertex shader keeps the same test as a backstop)
        const r2 = cullU.value * cullU.value;
        for (const mesh of meshes.values()) {
          const src = mesh.userData.src.array, dst = mesh.instanceMatrix.array; let k = 0;
          for (let j = 0; j < mesh.userData.srcCount; j++) { const dx = src[j * 16 + 12] - q.x, dy = src[j * 16 + 13] - q.y; if (dx * dx + dy * dy <= r2) { for (let e = 0; e < 16; e++) dst[k * 16 + e] = src[j * 16 + e]; k++; } }
          mesh.count = k; mesh.visible = k > 0; mesh.instanceMatrix.needsUpdate = true; drawn += k * mesh.userData.perTri;
        }
        target.viewport.set(0, m * res, res, res); renderer.setRenderTarget(target); renderer.render(scene, camera);
        u.lsmL.value[m].set(q.x, q.y, q.z, tan); u.lsmOf.value[i >> 2].setComponent(i & 3, m + 1);
      });
      state.trianglesPerMap = Math.round(drawn / maps);
      target.viewport.set(0, 0, res, res * maps);
      renderer.autoClear = keepAuto; renderer.setClearColor(keepColor, keepAlpha); renderer.setRenderTarget(null);
      u.lsmTex.value = target.texture; u.lsmRes.value = res;
      return true;
    },
    // debug: read map m back; how many texels hold a caster (value < 1), and the nearest
    probe(m = 0) { if (!target || m >= maps) return null; const px = new Float32Array(res * res); renderer.setRenderTarget(target); renderer.readRenderTargetPixels(target, 0, m * res, res, res, px); renderer.setRenderTarget(null);
      let hit = 0, min = 1; for (let i = 0; i < res * res; i++) { const v = px[i]; if (v < 1) { hit++; if (v < min) min = v; } } return { hit, min: min * 100 }; },
    clear(u) { for (let i = 0; i < 16; i++) u.lsmOf.value[i].set(0, 0, 0, 0); state.maps = 0; },
    dispose() { for (const m of meshes.values()) { scene.remove(m); m.material.dispose(); } meshes.clear(); if (target) target.dispose(); target = null; },
  };
}
