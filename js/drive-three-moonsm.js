/* MOON SHADOWS (option moonShadows, 12-23, Anya): one shadow map for the night sky's moon, on the 3D road.
   The moon's rays are parallel, so every point is slid along its ray down to height 0: q = p.xy - p.z * cot(elevation) * (moon's compass direction). Everything on one ray
   lands on the same q. The map keeps the HIGHEST z that landed on each spot; a point is in shadow when something clearly higher landed where it does. Comparing heights
   rather than distances along the ray keeps a flat road free of speckles even with the moon 14 degrees up.
   The map's axes are the moon's compass direction and its perpendicular, fixed in the world, and its corner snaps to whole texels in absolute route coordinates, so
   shadow edges do not crawl as we drive. Casters: the drawn ground (hills), mesh trees, bushes, rails, poles, signs, people and deer, and the traced boxes (buildings, cars).
   Traced trees do not cast (as lampShadows). The penumbra widens with the caster's height above the ground it lands on, by the moon's own radius. */
import * as T from '../vendor/three/three.module.min.js';
export const MSM = { size: 200, res: 1024, ahead: 60, none: -1e4 };   // metres across, texels, metres ahead of the car at its centre

export const MSM_DECL = `
uniform sampler2D msmTex; uniform vec4 msmA; uniform vec3 msmC;   // msmA: the moon's compass direction (xy), cot(elevation), texels across; msmC: the map's centre (car frame), metres across (0 = no map)
float msmTap(vec2 t,float z){ vec2 f=t*msmA.w-.5,w=fract(f); ivec2 c=ivec2(floor(f)),m=ivec2(int(msmA.w)-1);
  vec4 h=vec4(texelFetch(msmTex,clamp(c,ivec2(0),m),0).r,texelFetch(msmTex,clamp(c+ivec2(1,0),ivec2(0),m),0).r,texelFetch(msmTex,clamp(c+ivec2(0,1),ivec2(0),m),0).r,texelFetch(msmTex,clamp(c+ivec2(1,1),ivec2(0),m),0).r);
  vec4 s=step(h,vec4(z)); return mix(mix(s.x,s.y,w.x),mix(s.z,s.w,w.x),w.y); }
float moonLit(vec3 p,vec3 n){ if(msmC.z<=0.0) return 1.0; p+=n*(.12+.45*(1.0-clamp(dot(n,skyMoon.xyz),0.0,1.0))*(1.0-abs(n.z)));   /* walls the light only grazes step further out, or one texel covers metres of them */ vec2 e=msmA.xy,q=vec2(dot(p.xy,e)-p.z*msmA.z,dot(p.xy,vec2(-e.y,e.x))),t=(q-msmC.xy)/msmC.z+.5; vec2 a=abs(t-.5); float edge=smoothstep(.49,.42,max(a.x,a.y)); if(edge<=0.0) return 1.0;
  float z=p.z+.15,hi=-1e4; for(int i=0;i<5;i++) { vec2 o=i==0?vec2(0.0):(i<3?vec2(i==1?1.0:-1.0,0.0)*2.4:vec2(0.0,i==3?1.0:-1.0)*.7); hi=max(hi,texelFetch(msmTex,ivec2(clamp(t+o/msmC.z,0.0,.9999)*msmA.w),0).r); }
  if(hi<=z) return 1.0;   /* nothing higher near this ray: lit, five fetches */
  float r=clamp((hi-z)*skyP.w*sqrt(1.0+msmA.z*msmA.z),.1,1.5),k=min(sqrt(1.0+msmA.z*msmA.z),4.5); vec2 s=vec2(r*k,r)/msmC.z*.6;   /* the moon's half width at that height, stretched along the ray's ground track */
  float lit=0.0; for(int i=0;i<12;i++) { float g=float(i)*2.39996,d=sqrt((float(i)+.5)/12.0); lit+=msmTap(t+s*1.5*d*vec2(cos(g),sin(g)),z); } lit/=12.0;   /* 12 points spread evenly over the moon's disc: fewer show as steps on walls */ return mix(1.0,lit,edge); }
`;
const proj = 'uniform vec4 msmA;uniform vec3 msmC;vec4 place(vec3 p){vec2 q=vec2(dot(p.xy,msmA.xy)-p.z*msmA.z,dot(p.xy,vec2(-msmA.y,msmA.x)));return vec4((q-msmC.xy)/msmC.z*2.0,-clamp(p.z/500.0,-.999,.999),1.0);}\n';
const vMesh = proj + 'attribute float aSurf;varying vec2 vUv;varying float vSurf,vZ;void main(){vec4 p=instanceMatrix*vec4(position,1);vUv=uv;vSurf=aSurf;vZ=p.z;gl_Position=place(p.xyz);}';
const vPlain = proj + 'varying vec2 vUv;varying float vSurf,vZ;void main(){vUv=vec2(0);vSurf=0.0;vZ=position.z;gl_Position=place(position);}';
const frag = 'uniform sampler2D pic;uniform int cut;varying vec2 vUv;varying float vSurf,vZ;void main(){if(cut==1&&texture(pic,vUv).a<.5)discard;if(cut==2&&int(vSurf+.5)==1&&texture(pic,vUv).a<.5)discard;gl_FragColor=vec4(vZ,0,0,1);}';

// the traced boxes that can throw a visible shadow: buildings, car bodies, walls. Pieces drawn as meshes cast on their own.
export const boxCasts = (o) => o.k === 'box' && !o.meshed && !o.headlamp && !o.taillamp && o.z1 - o.z0 > .4 && Math.max(o.hx, o.hy) > .3;

export function moonShadows(renderer, set, u) {
  set('msmTex', null); set('msmA', new T.Vector4()); set('msmC', new T.Vector3());
  const scene = new T.Scene(), camera = new T.Camera(), meshes = new Map(), state = { casters: 0, boxes: 0, runs: 0 }; let target = null, ground = null, boxes = null;
  const mat = (c, plain) => new T.ShaderMaterial({ uniforms: { msmA: u.msmA, msmC: u.msmC, pic: { value: c.pic || null }, cut: { value: c.cut || 0 } }, vertexShader: plain ? vPlain : vMesh, fragmentShader: frag, side: T.DoubleSide, depthTest: true, depthWrite: true });
  const add = (m) => { m.frustumCulled = false; scene.add(m); return m; }, drop = (m) => { scene.remove(m); m.material.dispose(); };
  function sync(casters, geometry, objects) {
    if (!ground || ground.geometry !== geometry) { if (ground) drop(ground); ground = add(new T.Mesh(geometry, mat({}, true))); }
    const seen = new Set(); state.casters = 0;
    for (const c of casters) { seen.add(c.key); let m = meshes.get(c.key);
      if (!m || m.geometry !== c.geometry) { if (m) drop(m); m = add(new T.InstancedMesh(c.geometry, mat(c), 1)); meshes.set(c.key, m); }
      m.instanceMatrix = c.matrix; m.count = c.count; state.casters += c.count; }
    for (const [k, m] of meshes) if (!seen.has(k)) { drop(m); meshes.delete(k); }
    const list = objects.filter(boxCasts); if (!boxes || boxes.instanceMatrix.count < list.length) { if (boxes) { drop(boxes); boxes.geometry.dispose(); } boxes = add(new T.InstancedMesh(new T.BoxGeometry(2, 2, 1), mat({}), Math.max(64, list.length * 2))); }
    const a = boxes.instanceMatrix.array; list.forEach((o, i) => { const c = Math.cos(o.yaw || 0), s = Math.sin(o.yaw || 0); a.set([c * o.hx, s * o.hx, 0, 0, -s * o.hy, c * o.hy, 0, 0, 0, 0, o.z1 - o.z0, 0, o.x, o.y, (o.z0 + o.z1) / 2, 1], i * 16); });
    boxes.count = state.boxes = list.length; boxes.visible = list.length > 0; boxes.instanceMatrix.needsUpdate = true;
  }
  return {
    state,
    // where the map lies: the moon's direction, the route and the car's absolute pose { x, y } and height; returns the centre in the car's frame
    place(moon, A, abs, zAbs) {
      const L = Math.hypot(moon.x, moon.y), ex = moon.x / L, ey = moon.y / L, cot = L / moon.z, t = MSM.size / MSM.res, P = A.surface(MSM.ahead, 0).p;
      const q = (x, y, z) => [x * ex + y * ey - z * cot, y * ex - x * ey], c = q(...P), o = [abs.x * abs.ex + abs.y * abs.ey - zAbs * cot, abs.y * abs.ex - abs.x * abs.ey];   // o: the car, on the same axes in absolute coordinates
      u.msmA.value.set(ex, ey, cot, MSM.res); u.msmC.value.set(Math.round((c[0] + o[0]) / t) * t - o[0], Math.round((c[1] + o[1]) / t) * t - o[1], MSM.size); return u.msmC.value;
    },
    render(casters, geometry, objects) {
      if (!target) target = new T.WebGLRenderTarget(MSM.res, MSM.res, { type: T.FloatType, format: T.RedFormat, depthBuffer: true, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
      sync(casters, geometry, objects); u.msmTex.value = null; const keep = new T.Color(), alpha = renderer.getClearAlpha(), auto = renderer.autoClear; renderer.getClearColor(keep); renderer.autoClear = false;
      renderer.setRenderTarget(target); const gl = renderer.getContext(); renderer.clearDepth(); gl.colorMask(true, true, true, true); gl.clearBufferfv(gl.COLOR, 0, [MSM.none, 0, 0, 1]);
      renderer.render(scene, camera); renderer.autoClear = auto; renderer.setClearColor(keep, alpha); renderer.setRenderTarget(null); u.msmTex.value = target.texture; state.runs++;
    },
    off() { u.msmC.value.z = 0; },
    probe() { if (!target) return null; const a = new Float32Array(MSM.res * MSM.res); renderer.readRenderTargetPixels(target, 0, 0, MSM.res, MSM.res, a); let n = 0, hi = MSM.none; for (const v of a) if (v > MSM.none + 1) { n++; hi = Math.max(hi, v); } return { covered: n / a.length, highest: hi, ...state }; },   // debugging only: slow
    dispose() { for (const m of meshes.values()) drop(m); meshes.clear(); if (ground) drop(ground); if (boxes) { drop(boxes); boxes.geometry.dispose(); } if (target) target.dispose(); ground = boxes = target = null; },
  };
}
