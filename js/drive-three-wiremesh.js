/* PROTOTYPE (option meshPowerlines; branch proto/mesh-trees, 12-03): pass power-line conductors as instanced, camera-facing ribbons.
   One instance per span: the two attachment points (world), the sag at mid-span and the conductor radius. The vertex shader bends the span into a
   parabola (a 60 m span at under 1 m of sag is a catenary to well under a centimetre) and turns each point into a ribbon across the line of sight.
   Phone-wire AA (Emil Persson, "Phone-wire AA", Humus, 2012): a 1.5 cm conductor is under a pixel past about 20 m, and a plain mesh tube then breaks
   into dashes or vanishes. So the ribbon is never narrower than wireMinPx pixels (1.5: see wireMeshes), and its opacity is the true width over the drawn width: the
   same light reaches the screen, without shimmer. The ribbons are alpha-blended over everything drawn before them (three draws transparent
   materials after the opaque ones); the target's alpha is kept as it was. Lighting is the drive's shade(), as the furniture kit. */
import * as T from '../vendor/three/three.module.min.js';
import { ground } from './drive-three-shaders.js';
import { MAT } from './drive-three-kitmesh.js';
const lighting = ground.slice(0, ground.indexOf('vec4 roadFrame'));
const SEG = 32;   // segments per span
const vertex = `invariant gl_Position;uniform vec3 eye;uniform float tanH;uniform vec2 size;uniform mat3 carFromWorld;uniform float wireMinPx;
attribute float aT,aS;attribute vec3 iA,iB;attribute vec2 iSR;varying vec3 worldPoint,worldNormal;varying float vAlpha;
vec3 at(float t){return mix(iA,iB,t)-vec3(0,0,4.0*iSR.x*t*(1.0-t));}
void main(){
 vec3 p=at(aT),tg=normalize(at(min(aT+.01,1.0))-at(max(aT-.01,0.0))),v=normalize(eye-p),sd=cross(tg,v);float sl=length(sd);sd=sl>1e-5?sd/sl:vec3(0,0,1);
 float depth=max((carFromWorld*(p-eye)).x,.05),px=depth*2.0*tanH/size.x,r=iSR.y,w=max(r,.5*wireMinPx*px);   /* px: one pixel, in metres, at this depth */
 vAlpha=r/w;
 vec3 nv=normalize(v-tg*dot(v,tg));worldNormal=nv*.6+sd*aS*.8;   /* a round conductor: the normal turns from the viewer toward each edge */
 vec3 P=p+sd*aS*w;worldPoint=P;
 vec3 q=carFromWorld*(P-eye);gl_Position=vec4(-q.y/tanH,q.z/(tanH*size.y/size.x),(2.0*min(.99999,length(P-eye)/5000.0)-1.0)*q.x,q.x);}
`;
// the flat-ground test the traced objects carry (as drive-three-kitmesh.js)
const OCC = 'if(ray.z<0.0 && t>=-eye.z/ray.z)discard;', OCC_DECL = 'uniform float samples;';
const fragment = lighting + `
uniform int maskMode;varying vec3 worldPoint,worldNormal;varying float vAlpha;${OCC_DECL}
void main(){
 vec3 p=worldPoint,n=normalize(worldNormal),ray=normalize(p-eye);float t=length(p-eye);${OCC}
 if(maskMode>0)discard;   /* the mask passes (receivers, ids) see no wires */
 if(dot(n,ray)>0.0)n=-n;
 vec3 color=shade(p,n,-ray,${MAT('wire')});
 if(sigma>0.0){float T=exp(-sigma*t); color=color*T+vec3(ambient*0.012*(1.0+0.8*max(0.0,1.0-abs(ray.z)*8.0))*(1.0-T));}
 if(scatterSteps>0) color+=inScatter(ray,t,scatterJitter());
 if(haloOn>0) color+=haloScatter(t);
 gl_FragColor=vec4(color,vAlpha);
}`;

// spans: [{ a: [x, y, z], b: [x, y, z], sag, r }] in world coordinates (z = the pass height, as the furniture records)
export function wireMeshes(scene, uniforms, minPx = 1.5) {   // 1.5 px: a 1 px ribbon misses pixel centres along a diagonal (no MSAA here) and reads as a dotted line (12-03)
  const local = { ...uniforms, samples: { value: 1 }, maskMode: { value: 0 }, wireMinPx: { value: minPx } };
  const material = new T.ShaderMaterial({ uniforms: local, vertexShader: vertex, fragmentShader: fragment, transparent: true, depthTest: true, depthWrite: false, side: T.DoubleSide,
    blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor });
  const base = { t: [], s: [], idx: [] };
  for (let i = 0; i <= SEG; i++) for (const s of [-1, 1]) { base.t.push(i / SEG); base.s.push(s); }
  for (let i = 0; i < SEG; i++) { const a = 2 * i; base.idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  let mesh = null, geo = null, cap = 0, A, B, SR;
  const state = { spans: 0, triangles: 0 };
  const ensure = (n) => {
    if (mesh && cap >= n) return; cap = Math.max(32, n * 2);
    if (mesh) { scene.remove(mesh); geo.dispose(); }
    geo = new T.InstancedBufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(base.t.length * 3), 3));   // unused (the shader builds positions), three needs it for the count
    geo.setAttribute('aT', new T.Float32BufferAttribute(base.t, 1)); geo.setAttribute('aS', new T.Float32BufferAttribute(base.s, 1)); geo.setIndex(base.idx);
    A = new T.InstancedBufferAttribute(new Float32Array(cap * 3), 3); B = new T.InstancedBufferAttribute(new Float32Array(cap * 3), 3); SR = new T.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    geo.setAttribute('iA', A); geo.setAttribute('iB', B); geo.setAttribute('iSR', SR);
    mesh = new T.Mesh(geo, material); mesh.frustumCulled = false; mesh.renderOrder = 10; scene.add(mesh);
  };
  return {
    state,
    samples(ss) { local.samples.value = ss; },
    update(spans) {
      if (!spans.length) { if (geo) geo.instanceCount = 0; state.spans = state.triangles = 0; return; }
      ensure(spans.length);
      spans.forEach((w, i) => { A.array.set(w.a, i * 3); B.array.set(w.b, i * 3); SR.array.set([w.sag, w.r], i * 2); });
      A.needsUpdate = B.needsUpdate = SR.needsUpdate = true; geo.instanceCount = spans.length;
      state.spans = spans.length; state.triangles = spans.length * SEG * 2;
    },
    mask(on) { local.maskMode.value = on; },
    dispose() { if (mesh) { scene.remove(mesh); geo.dispose(); } material.dispose(); mesh = null; },
  };
}
