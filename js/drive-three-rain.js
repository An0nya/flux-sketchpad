/* FALLING RAIN (option rainFall, 12-25): streaks in the air ahead of the car on the 3D road, lit by the drive's own lights.
   Each drop has a fixed place in a box of air that repeats along the road; the car drives through it and the drops fall. A drop is drawn as the line it covers in one camera
   exposure, seen from the moving car: standing still they are short and upright, at speed they stretch out from the point the car is heading for.
   Never thinner than a pixel, dimmed by as much instead (as drive-three-wiremesh.js). A drop throws light back at the lamp and, more strongly, onwards, so it is lit from both sides:
   that is what makes it glitter under a street lamp or in front of oncoming headlamps. Real drops are fainter than this; brightness is a TUNING value (look). None fall in a tunnel. */
import * as T from '../vendor/three/three.module.min.js';
import { ground } from './drive-three-shaders.js';
import { MAT } from './drive-three-kitmesh.js';
const lighting = ground.slice(0, ground.indexOf('vec4 roadFrame'));
export const BOX = [36, 18, 9], FALL = 7.5, EXPOSURE = .018, COUNT = { light: 500, steady: 1300, heavy: 2800 };   // metres (ahead, across, up), m/s, s, drops
const vertex = `invariant gl_Position;uniform vec3 eye;uniform float tanH;uniform vec2 size;uniform mat3 carFromWorld;uniform vec3 rShift,rVel;uniform vec2 rRoof;
attribute vec2 aQ;attribute vec4 iP;varying vec3 worldPoint;varying float vAlpha;
void main(){
 vec3 box=vec3(${BOX.map((v) => v.toFixed(1)).join()}),p=fract(iP.xyz+rShift)*box;p=vec3(eye.x+p.x-1.0,eye.y+p.y-.5*box.y,eye.z+p.z-3.0);   /* z: the ground hides what is below it */
 vec3 q=p+rVel*${EXPOSURE.toFixed(3)}*aQ.x,tg=normalize(rVel),v=normalize(eye-q),sd=cross(tg,v);float sl=length(sd);sd=sl>1e-4?sd/sl:vec3(0,0,1);
 float depth=max((carFromWorld*(q-eye)).x,.05),px=depth*2.0*tanH/size.x,r=.0011*(.7+.9*iP.w),w=max(r,.55*px);
 vAlpha=r/w*smoothstep(.6,1.6,depth)*(1.0-smoothstep(box.x-9.0,box.x-1.0,p.x-eye.x));if(p.x>rRoof.x&&p.x<rRoof.y)vAlpha=0.0;
 vec3 P=q+sd*aQ.y*w;worldPoint=P;vec3 c=carFromWorld*(P-eye);if(vAlpha<=0.0||c.x<.3){gl_Position=vec4(0,0,2,1);return;}
 gl_Position=vec4(-c.y/tanH,c.z/(tanH*size.y/size.x),(2.0*min(.99999,length(P-eye)/5000.0)-1.0)*c.x,c.x);}
`;
const OCC = 'if(ray.z<0.0 && t>=-eye.z/ray.z)discard;', OCC_DECL = 'uniform float samples;';
const fragment = lighting + `
uniform int maskMode;uniform float rGain;varying vec3 worldPoint;varying float vAlpha;${OCC_DECL}
void main(){
 vec3 p=worldPoint,ray=normalize(p-eye);float t=length(p-eye);${OCC}
 if(maskMode>0)discard;
 vec3 c=shade(p,-ray,-ray,${MAT('wire')})+1.6*shade(p,normalize(ray+vec3(0,0,.5)),-ray,${MAT('wire')});
 gl_FragColor=vec4(c*rGain,vAlpha);
}`;
function rng(a) { return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// where the box of air has moved to: whole boxes drop out, so the numbers stay small on a long drive
export function shiftOf(dist, t) { const m = (v) => v - Math.floor(v); return [m(-dist / BOX[0]), m(.6 * t / BOX[1]), m(-FALL * t / BOX[2])]; }
export function rainMeshes(scene, uniforms) {
  const own = { samples: { value: 1 }, maskMode: { value: 0 }, rGain: { value: 5 }, rShift: { value: new T.Vector3() }, rVel: { value: new T.Vector3(0, 0, -1) }, rRoof: { value: new T.Vector2(1e6, 1e6) } }, state = { drops: 0, triangles: 0 }; let mesh = null, geo = null, material = null;
  const ensure = () => {
    if (mesh) return; const n = COUNT.heavy, R = rng(1225), P = new Float32Array(4 * n); for (let i = 0; i < 4 * n; i++) P[i] = R();
    geo = new T.InstancedBufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(12), 3)); geo.setAttribute('aQ', new T.Float32BufferAttribute([-.5, -1, -.5, 1, .5, -1, .5, 1], 2)); geo.setIndex([0, 2, 3, 0, 3, 1]); geo.setAttribute('iP', new T.InstancedBufferAttribute(P, 4));
    material = new T.ShaderMaterial({ uniforms: { ...uniforms, ...own }, vertexShader: vertex, fragmentShader: fragment, transparent: true, depthTest: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.SrcAlphaFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor });
    mesh = new T.Mesh(geo, material); mesh.frustumCulled = false; mesh.renderOrder = 11; scene.add(mesh);
  };
  return {
    state, samples(ss) { own.samples.value = ss; },
    update(r) {   // r: RF.Rain.state() or null
      if (!r) { if (geo) geo.instanceCount = 0; if (mesh) mesh.visible = false; state.drops = state.triangles = 0; return; }
      ensure(); mesh.visible = true; own.rShift.value.set(...shiftOf(r.dist, r.t)); own.rVel.value.set(-Math.min(60, r.v), .6, -FALL); own.rRoof.value.set(...(r.roof || [1e6, 1e6])); geo.instanceCount = state.drops = COUNT[r.kind]; state.triangles = 2 * state.drops;
    },
    mask(on) { own.maskMode.value = on; },
    dispose() { if (mesh) { scene.remove(mesh); geo.dispose(); material.dispose(); } mesh = null; },
  };
}
