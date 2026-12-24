/* BOUNCED LIGHT (option bounceLight, 12-23, Anya: a localized ambient glow). 3D road only. Two parts, both added in shade() as light on the surface:
   1. Our own beam's bounce. A small picture (RSM.w x RSM.h) is drawn from between our headlamps: per texel the distance to what the beam hits, its normal, and the light it
      throws back (beam candela x solid angle x albedo). Every lit texel then counts as a faint lamp (a reflective shadow map, Dachsbacher and Stamminger 2005), and a grid
      over the view (GRID.x x y x z boxes, thin near and thick far: froxels) sums them: S = the light arriving at the box from everywhere, V = the same weighted by
      direction. A surface reads the grid smoothly between neighbouring boxes and gets the light for its own normal (the non-linear L1 fit of Geomerics / Enlighten).
      One bounce, no shadowing between the lit spot and the receiver, so it can leak through a thin wall.
   2. A tunnel's lamps. The bore is a long box, so the light exchanged between floor, walls and ceiling has an exact answer (radiosity with the view factors of an infinite
      duct): solved once per tunnel width in ductBounce, all bounces included, and applied inside the tunnel only. No grid, nothing leaks. */
import * as T from '../vendor/three/three.module.min.js';
import { tunnelBox } from './drive-three-sky.js';
export const GRID = { x: 20, y: 12, z: 12, cols: 4, near: 2, far: 110 }, RSM = { w: 48, h: 32, tanH: 1.2, mid: -.1, half: .3 };   // RSM: tangents of the picture's reach to each side, of its middle and half height (about 22 deg down to 11 deg up)
const rows = GRID.z / GRID.cols, f1 = (v) => (Number.isInteger(v) ? v + '.0' : String(v));

export const BOUNCE_DECL = `
uniform sampler2D bncTex; uniform vec4 bncT0, bncT1; uniform vec3 bncRGB, bncFloor, bncWall, bncCeil; uniform float bncOn;   // bncRGB: our lamps' colour; bncT0, bncT1: the tunnel's box, as skyT0 and skyT1; bncFloor.. : lux of bounced light on each surface
vec3 bounceE(vec3 p,vec3 n) { vec3 E=vec3(0.0);
  if(bncT0.w>0.0) { vec2 d=p.xy-bncT0.xy; float s=dot(d,bncT1.xy),l=abs(d.y*bncT1.x-d.x*bncT1.y);
    if(s>0.0&&s<bncT0.w&&l<bncT1.z&&p.z<bncT0.z+bncT1.w*s+6.6) { float e=min(s,bncT0.w-s)/3.5,k=n.z*n.z; E+=(1.0-.5/(1.0+e*e))*mix(bncWall,n.z>0.0?bncFloor:bncCeil,k); } }
  if(bncOn>0.0) { vec3 c=carFromWorld*(p-eye); if(c.x>.5) {
    vec2 uv=clamp(vec2(-c.y,c.z*size.x/size.y)/(c.x*tanH)*.5+.5,0.0,1.0)*vec2(${GRID.x}.0,${GRID.y}.0); uv=clamp(uv,vec2(.5),vec2(${f1(GRID.x - .5)},${f1(GRID.y - .5)}));
    float t=clamp(log(c.x/${f1(GRID.near)})/${f1(Math.log(GRID.far / GRID.near))}*${GRID.z}.0-.5,0.0,${GRID.z - 1}.0),a=floor(t),b=min(a+1.0,${GRID.z - 1}.0);
    vec2 at=vec2(${GRID.x}.0,${GRID.y}.0),tx=1.0/vec2(${GRID.x * GRID.cols}.0,${GRID.y * rows}.0);
    vec4 g=mix(texture2D(bncTex,(vec2(mod(a,${GRID.cols}.0),floor(a/${GRID.cols}.0))*at+uv)*tx),texture2D(bncTex,(vec2(mod(b,${GRID.cols}.0),floor(b/${GRID.cols}.0))*at+uv)*tx),t-a);
    float L=length(g.yzw); if(g.x>1e-7&&L>1e-9) { float k=min(L/g.x,1.0),q=.5+.5*dot(n,g.yzw)/L,f=(1.0-k)/(1.0+k),w=1.0+2.0*k; E+=bncRGB*(g.x*.25*(f+(1.0-f)*(w+1.0)*pow(max(q,0.0),w))*smoothstep(130.0,90.0,c.x)); } } }
  return E; }
`;
const FN = 'vec3 shade(vec3 p,vec3 n,vec3 v,int id) {', AT = '  float NoV=dot(n,v);\n  for(int i=0;i<64;i++) { if(i>=nLight) break;';
// The grid needs a texture, and an iPhone allows 16 per shader, which everything-on already uses. So level 1 (tunnels) reads no texture, and level 2 (full) takes the slot of the
// polar halo table, whose option is then off (bounceLevel): its two calls go, and the compiler drops the unused texture.
export const bounceLevel = (look) => (!look || !(look.bounceLight === 'tunnels' || look.bounceLight === 'full') ? 0 : look.bounceLight === 'full' && (!look.haloPolar || look.haloPolar === 'off') ? 2 : 1);
const GRID_PART = /\n  if\(bncOn>0\.0\) \{[\s\S]*?\n  return E; \}/, POLAR = [/\n  if\(haloPolarOn!=0\) r \+= haloPolar\(d\);/, /\n  if\(haloPolarOn2!=0 && haloOn!=0 && d>0\.5\) r \+= haloPolarT\(d, 1, haloPolarF2, haloPolarRange2\);/];
export function bounceText(s, level = 2) { if (s.split(FN).length !== 2 || s.split(AT).length !== 2) throw Error('bounceLight: the shade() text changed'); const decl = level === 2 ? BOUNCE_DECL : BOUNCE_DECL.replace(GRID_PART, '\n  return E; }').replace('uniform sampler2D bncTex; ', '');
  if (level === 2 && s.includes('haloPolarOn!=0) r +=')) for (const re of POLAR) { if (!re.test(s)) throw Error('bounceLight: the polar halo text changed'); s = s.replace(re, ''); }
  return s.replace(FN, () => decl + FN).replace(AT, () => '  r+=rho*bounceE(p,n)/PI;\n' + AT); }

// Light bounced about in a long rectangular tunnel w wide and h high, with a pair of lamps every `gap` metres, `inset` from the walls and `drop` under the ceiling, each cd candela
// into the lower half space. rho: reflectances. Returns the lux (white) arriving on floor, wall and ceiling by way of another surface, and the direct averages.
export function ductBounce(w, h, cd, gap, inset, drop, rho) {
  const lamps = []; for (let i = -8; i <= 8; i++) for (const y of [inset, w - inset]) lamps.push([i * gap, y, h - drop]);
  const mean = (point, n) => { let E = 0; const A = 128, B = 128;   /* the hot spots by the lamps are small: 8 x 16 missed 9% of the light */ for (let a = 0; a < A; a++) for (let b = 0; b < B; b++) { const p = point((a + .5) / A * gap, (b + .5) / B); for (const l of lamps) { const d = [l[0] - p[0], l[1] - p[1], l[2] - p[2]], r2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]; if (d[2] > 0) E += cd * Math.max(0, d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / (r2 * Math.sqrt(r2)); } } return E / (A * B); };
  const direct = [mean((x, u) => [x, u * w, 0], [0, 0, 1]), mean((x, u) => [x, 0, u * h], [0, 1, 0]), 0];
  const fc = Math.sqrt(1 + (h / w) ** 2) - h / w, ww = Math.sqrt(1 + (w / h) ** 2) - w / h, F = [[0, 1 - fc, fc], [(1 - ww) / 2, ww, (1 - ww) / 2], [fc, 1 - fc, 0]];   // floor, both walls together, ceiling
  let B = direct.map((e, i) => rho[i] * e), E = [0, 0, 0]; for (let k = 0; k < 30; k++) { E = F.map((f) => f[0] * B[0] + f[1] * B[1] + f[2] * B[2]); B = E.map((e, i) => rho[i] * (direct[i] + e)); }
  return { floor: E[0], wall: E[1], ceil: E[2], direct };
}

const RHO = [.1, .3, .3];   // dry asphalt, concrete walls and ceiling
// must run before any material is made: the object materials copy the list of uniforms when they are created
export function bounceUniforms(set) {
  set('bncTex', null); set('bncOn', 0); for (const k of ['bncT0', 'bncT1']) set(k, new T.Vector4()); for (const k of ['bncRGB', 'bncFloor', 'bncWall', 'bncCeil']) set(k, new T.Vector3());
}
export function bounceLight(renderer, u, skyFragment) {
  const lampC = { value: new T.Vector3() }, prefix = skyFragment.slice(0, skyFragment.indexOf('void main()')), state = { boxes: 0, runs: 0 }, ducts = new Map(); let rsm = null, grid = null, ground = null, boxes = null;
  // 1a. what the beam hits, seen from between the lamps
  const rsmMat = new T.ShaderMaterial({ uniforms: Object.assign(u, { bncL: lampC }), side: T.DoubleSide, vertexShader: `uniform mat3 carFromWorld; uniform vec3 bncL; varying vec3 wp; varying float alb;
void main(){ vec4 q=vec4(position,1.0); alb=.1;
#ifdef USE_INSTANCING
  q=instanceMatrix*q; alb=.3;
#endif
  wp=q.xyz; vec3 d=carFromWorld*(wp-bncL); gl_Position=vec4(-d.y/${f1(RSM.tanH)},(d.z-(${f1(RSM.mid)})*d.x)/${f1(RSM.half)},d.x-.6,d.x); }`,
  fragmentShader: prefix + `uniform vec3 bncL; varying vec3 wp; varying float alb;
void main(){ vec3 d=wp-bncL,n=normalize(cross(dFdx(wp),dFdy(wp))),c=carFromWorld*d; if(dot(n,d)>0.0) n=-n; float I=0.0; for(int i=0;i<2;i++) { if(i>=nLamp) break; I+=beamI(wp-lamp[i],lamp[i]); }
  vec2 t=c.yz/c.x; float w=${f1(4 * RSM.tanH * RSM.half / (RSM.w * RSM.h))}/pow(1.0+dot(t,t),1.5);
  gl_FragColor=vec4(length(d),n.x,n.y,I*w*alb*(n.z<0.0?-1.0:1.0)); }` });
  const scene = new T.Scene(), camera = new T.Camera();
  // 1b. the grid
  const sum = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { rsm: { value: null }, bncL: lampC, worldFromCar: u.worldFromCar, eye: u.eye, tanH: u.tanH, size: u.size }, vertexShader: 'void main(){gl_Position=vec4(position.xy,0.0,1.0);}',
    fragmentShader: `uniform sampler2D rsm; uniform mat3 worldFromCar; uniform vec3 bncL,eye; uniform float tanH; uniform vec2 size;
void main(){ ivec2 q=ivec2(gl_FragCoord.xy),g=ivec2(${GRID.x},${GRID.y}),tile=q/g,c=q-tile*g; float x=${f1(GRID.near)}*exp(${f1(Math.log(GRID.far / GRID.near))}*(float(tile.y*${GRID.cols}+tile.x)+.5)/${GRID.z}.0);
  vec2 s=(vec2(c)+.5)/vec2(g)*2.0-1.0; vec3 P=eye+worldFromCar*(x*vec3(1.0,-s.x*tanH,s.y*tanH*size.y/size.x)); vec4 a=vec4(0.0); float soft=.3+.0025*x*x;
  for(int j=0;j<${RSM.h};j++) for(int i=0;i<${RSM.w};i++) { vec4 t=texelFetch(rsm,ivec2(i,j),0); float f=abs(t.w); if(f<=1e-6) continue;
    vec3 hit=bncL+worldFromCar*(t.x*normalize(vec3(1.0,-((float(i)+.5)/${RSM.w}.0*2.0-1.0)*${f1(RSM.tanH)},${f1(RSM.mid)}+((float(j)+.5)/${RSM.h}.0*2.0-1.0)*${f1(RSM.half)}))),d=hit-P,n=vec3(t.yz,sign(t.w)*sqrt(max(0.0,1.0-dot(t.yz,t.yz))));
    float r2=dot(d,d),r=sqrt(r2),k=-dot(n,d)/max(r,1e-3); if(k<=0.0) continue; a+=f*k*.318310/(r2+soft)*vec4(1.0,d/max(r,1e-3)); }
  gl_FragColor=a; }` })); sum.frustumCulled = false; const sumScene = new T.Scene(); sumScene.add(sum);
  const inBeam = (o) => o.k === 'box' && !o.headlamp && !o.taillamp && o.z1 - o.z0 > .4 && Math.max(o.hx, o.hy) > .3 && Math.hypot(o.x, o.y) < 130;
  return {
    state, material: rsmMat,
    // the tunnel we are in or nearest to: its box and the light on its surfaces
    tunnel(p, dist, A, lights) {
      const t = tunnelBox(p, dist, A, u.bncT0.value, u.bncT1.value), l = t && lights.find((q) => q.dry); if (!l) { u.bncT0.value.w = 0; return; }
      const w = 2 * (t.half + 1.75), key = w.toFixed(1) + '|' + l.cd; let d = ducts.get(key); if (!d) ducts.set(key, d = ductBounce(w, 5.6, l.cd, 16, .95, .2, RHO));   // the sizes drive-road-world.js builds: ceiling at 5.6 m, a pair of lamps every 16 m
      for (const [k, v] of [['bncFloor', d.floor], ['bncWall', d.wall], ['bncCeil', d.ceil]]) u[k].value.set(...l.rgb.map((c) => c * v));
    },
    beam(lamps, rgb, geometry, objects) {
      if (!rsm) { const o = { type: T.FloatType, minFilter: T.NearestFilter, magFilter: T.NearestFilter }; rsm = new T.WebGLRenderTarget(RSM.w, RSM.h, { ...o, depthBuffer: true }); grid = new T.WebGLRenderTarget(GRID.x * GRID.cols, GRID.y * rows, { type: T.HalfFloatType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter }); }
      if (!ground || ground.geometry !== geometry) { if (ground) scene.remove(ground); ground = new T.Mesh(geometry, rsmMat); ground.frustumCulled = false; scene.add(ground); }
      const list = objects.filter(inBeam); if (!boxes || boxes.instanceMatrix.count < list.length) { if (boxes) { scene.remove(boxes); boxes.geometry.dispose(); boxes.dispose(); } boxes = new T.InstancedMesh(new T.BoxGeometry(2, 2, 1), rsmMat, Math.max(64, 2 * list.length)); boxes.frustumCulled = false; scene.add(boxes); }
      const a = boxes.instanceMatrix.array; list.forEach((o, i) => { const c = Math.cos(o.yaw || 0), s = Math.sin(o.yaw || 0); a.set([c * o.hx, s * o.hx, 0, 0, -s * o.hy, c * o.hy, 0, 0, 0, 0, o.z1 - o.z0, 0, o.x, o.y, (o.z0 + o.z1) / 2, 1], i * 16); }); boxes.count = state.boxes = list.length; boxes.visible = list.length > 0; boxes.instanceMatrix.needsUpdate = true;
      lampC.value.set(0, 0, 0); for (const l of lamps) lampC.value.addScaledVector(l, 1 / lamps.length); u.bncRGB.value.fromArray(rgb); u.bncTex.value = null;
      const keep = new T.Color(), alpha = renderer.getClearAlpha(); renderer.getClearColor(keep); renderer.setClearColor(0, 0); renderer.setRenderTarget(rsm); renderer.clear(true, true, false); renderer.render(scene, camera);
      sum.material.uniforms.rsm.value = rsm.texture; renderer.setRenderTarget(grid); renderer.render(sumScene, camera); renderer.setClearColor(keep, alpha); renderer.setRenderTarget(null); u.bncTex.value = grid.texture; u.bncOn.value = 1; state.runs++;
    },
    off() { u.bncOn.value = 0; u.bncT0.value.w = 0; },
    probe() { if (!rsm) return null; const a = new Float32Array(RSM.w * RSM.h * 4); renderer.readRenderTargetPixels(rsm, 0, 0, RSM.w, RSM.h, a); let flux = 0, lit = 0, far = 0; for (let i = 0; i < a.length; i += 4) { const f = Math.abs(a[i + 3]); flux += f; if (f > 1e-6) lit++; far = Math.max(far, a[i]); } // one box of the grid, against the same sum done here in double precision
      const G = new Float32Array(GRID.x * GRID.cols * GRID.y * rows * 4), H = new Uint16Array(G.length); renderer.readRenderTargetPixels(grid, 0, 0, GRID.x * GRID.cols, GRID.y * rows, H); H.forEach((v, i) => { G[i] = T.DataUtils.fromHalfFloat(v); });
      const cell = (cx, cy, cz) => { const x = GRID.near * Math.exp(Math.log(GRID.far / GRID.near) * (cz + .5) / GRID.z), tan = u.tanH.value, P = new T.Vector3(1, -((cx + .5) / GRID.x * 2 - 1) * tan, ((cy + .5) / GRID.y * 2 - 1) * tan * u.size.value.y / u.size.value.x).multiplyScalar(x).applyMatrix3(u.worldFromCar.value).add(u.eye.value); let sum = 0;
        for (let j = 0; j < RSM.h; j++) for (let i = 0; i < RSM.w; i++) { const k = 4 * (j * RSM.w + i), f = Math.abs(a[k + 3]); if (f <= 1e-6) continue; const h = new T.Vector3(1, -((i + .5) / RSM.w * 2 - 1) * RSM.tanH, RSM.mid + ((j + .5) / RSM.h * 2 - 1) * RSM.half).normalize().multiplyScalar(a[k]).applyMatrix3(u.worldFromCar.value).add(lampC.value).sub(P), n = new T.Vector3(a[k + 1], a[k + 2], Math.sign(a[k + 3]) * Math.sqrt(Math.max(0, 1 - a[k + 1] ** 2 - a[k + 2] ** 2))), r = h.length(); sum += f * Math.max(0, -n.dot(h) / r) / Math.PI / (r * r + .3 + .0025 * x * x); }
        return { at: x, gpu: G[4 * (((Math.floor(cz / GRID.cols) * GRID.y + cy) * GRID.x * GRID.cols) + (cz % GRID.cols) * GRID.x + cx)], cpu: sum }; };
      return { cells: [cell(10, 6, 4), cell(10, 7, 6), cell(3, 6, 5)], flux, lit, far, ...state, floor: u.bncFloor.value.toArray(), ceil: u.bncCeil.value.toArray(), inTunnel: u.bncT0.value.w }; },   // debugging only: slow
    dispose() { if (rsm) { rsm.dispose(); grid.dispose(); } if (boxes) boxes.geometry.dispose(); rsmMat.dispose(); sum.material.dispose(); sum.geometry.dispose(); },
  };
}
