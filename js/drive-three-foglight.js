/* FOG LIGHT (option fogLight, 12-23, Anya: the fog lit by everything, in binned sections of the view that overlap and blend). 3D road only.
   Every other fog term here follows light that scatters ONCE on its way to the eye. In real fog much of it scatters again, and that part was a flat grey. This adds it.
   How strong, by photon simulation (fog that absorbs nothing, road reflecting 10%):
   - tests/tools/fog-mc.js: the already scattered light passing a point r metres from a street lamp of F lumens is  F * .1 * sigma / r * exp(-.45 sigma r) / (1 + r / 140).
   - A headlamp is a line of sources: the light its beam loses to the fog in each stretch starts again from there, mostly onward (minus the share that has hit the road by then).
   - tests/tools/fog-eye-mc.js: what reaches the eye. Direction matters most: fog throws light forward, so a beam coming at us glows far more than our own. LAMP, BEAM, KB below are fitted
     there. In a 10 x 6 degree window the model is typically within a factor 1.5 of the photons at 60 and 200 m visibility; it is not a precise solution.
   The grid: FOG.x x y x z boxes over the view, thin near and thick far (froxels). Pass 1 sums all sources per box, pass 2 adds the boxes up along each ray, so a pixel reads
   "all fog light in front of me" with one smooth look-up (cubic, so neighbouring boxes blend). Alpha carries the light passing by from all sides; the difference of two layers of it is the soft fill fog gives a surface.
   Terrain (12-27, Anya: the glow came through the hill inside a bend): a beam's line of sources stops where the beam meets the ground (fogSources), and each source is dimmed at a box the ground hides it
   from (BLOCK, the ribbon's height map; soft, since scattered light comes over a hill's top too). Buildings and cars do not block it. Inside a tunnel only what is inside lights the air. */
import * as T from '../vendor/three/three.module.min.js';
import { tunnelBox } from './drive-three-sky.js';
export const FOG = { x: 40, y: 24, z: 20, cols: 5, near: 1.5, max: 128, law: .1, fade: .45, reach: 140, eye: 1.8, beam: .63, kb: 3.5 };   // law: see above; eye: the eye gets this much more than an even spread; beam, kb: how forward and how strong a beam's further scattering is
const rows = FOG.z / FOG.cols, f1 = (v) => (Number.isInteger(v) ? v + '.0' : String(v));
export const FOG_SEG = [0, 2, 5, 12, 25, 45, 80];   // m: the stretches of a beam

export const FOG_DECL = `
uniform sampler2D fogTex; uniform float fogOn, fogFar;   // fogOn: 0 = off, else the fog's extinction per metre
vec4 fogTile(float k,vec2 uv) { vec2 g=vec2(${FOG.x}.0,${FOG.y}.0),q=uv*g-.5,b=floor(q),f=q-b,f2=f*f,f3=f2*f,w0=(1.0-f)*(1.0-f)*(1.0-f)/6.0,w1=(3.0*f3-6.0*f2+4.0)/6.0,w3=f3/6.0,w2=1.0-w0-w1-w3,g0=w0+w1,g1=w2+w3;
  vec2 lo=clamp(b-.5+w1/g0,vec2(.5),g-.5),hi=clamp(b+1.5+w3/g1,vec2(.5),g-.5),o=vec2(mod(k,${FOG.cols}.0),floor(k/${FOG.cols}.0))*g,s=1.0/vec2(${FOG.x * FOG.cols}.0,${FOG.y * rows}.0);
  return g0.y*(g0.x*texture2D(fogTex,(o+lo)*s)+g1.x*texture2D(fogTex,(o+vec2(hi.x,lo.y))*s))+g1.y*(g0.x*texture2D(fogTex,(o+vec2(lo.x,hi.y))*s)+g1.x*texture2D(fogTex,(o+hi)*s)); }
float fogEdge(float k) { return k<0.0?0.0:${f1(FOG.near)}*pow(fogFar/${f1(FOG.near)},k/${FOG.z - 1}.0); }
float fogSlice(float d) { return d<=${f1(FOG.near)}?0.0:min(1.0+floor(log(d/${f1(FOG.near)})/log(fogFar/${f1(FOG.near)})*${FOG.z - 1}.0),${FOG.z - 1}.0); }   // the layer d falls in
vec3 fogAir(float d) { d=min(d,fogFar); vec2 uv=gl_FragCoord.xy*haloUV; float k=fogSlice(d),a=fogEdge(k-1.0),b=fogEdge(k),t=clamp((d-a)/(b-a),0.0,1.0); vec3 A=k<.5?vec3(0.0):fogTile(k-1.0,uv).rgb; return max(vec3(0.0),mix(A,fogTile(k,uv).rgb,t)); }
float fogPer(float a,float b) { return 1.0/((b-a)*fogOn*exp(-fogOn*.5*(a+b))); }
vec3 fogFill(vec3 p) { float d=length(p-eye); if(d>=fogFar) return vec3(0.0); vec2 uv=gl_FragCoord.xy*haloUV; float k=fogSlice(d),a=fogEdge(k-1.0),b=fogEdge(k),m=.5*(a+b); vec4 S0=k<.5?vec4(0.0):fogTile(k-1.0,uv),S1=fogTile(k,uv),A=max(vec4(0.0),S1-S0); float f=A.a*fogPer(a,b),j=d>m?k+1.0:k-1.0;
  if(j>=0.0&&j<${FOG.z}.0) { float a2=fogEdge(j-1.0),b2=fogEdge(j),n=.5*(a2+b2),g=max(0.0,d>m?fogTile(j,uv).a-S1.a:S0.a-(j<.5?0.0:fogTile(j-1.0,uv).a))*fogPer(a2,b2); f=exp(mix(log(max(f,1e-9)),log(max(g,1e-9)),clamp((d-m)/(n-m),0.0,1.0))); }   /* between the middles of two layers: one value per layer lit things just behind a car as if they stood in its beam */
  return A.rgb*f/max(dot(A.rgb,vec3(.2126,.7152,.0722)),1e-9); }   // the scattered light passing p, over 4 pi: what a white surface there sends back
`;
const FN = 'vec3 shade(vec3 p,vec3 n,vec3 v,int id) {', AT = '  float NoV=dot(n,v);\n  for(int i=0;i<64;i++) { if(i>=nLight) break;', AIR = /if\(haloOn>0([^)]*)\) (\w+)\+=haloScatter\(([^;]*)\);/g;
export const fogLightOn = (p) => !!(p && p.touge && p.look && p.look.fogLight === 'on' && globalThis.RF.Drive.sigmaOf(p.look) > 0);
export function fogText(s) {
  const n = (s.match(AIR) || []).length; if (s.split(FN).length !== 2 || s.split(AT).length !== 2 || n > 1 || n !== s.split('+=haloScatter(').length - 1) throw Error('fogLight: the shader text changed (' + n + ')');
  return s.replace(AIR, (m, c, v, d) => `${m}\n if(fogOn>0.0${c}) ${v}+=fogAir(${d});`).replace(FN, () => FOG_DECL + FN).replace(AT, () => '  if(fogOn>0.0) r+=rho*fogFill(p);\n' + AT);
}
// must run before any material is made: the object materials copy the list of uniforms when they are created
export function fogUniforms(set) { set('fogTex', null); set('fogOn', 0); set('fogFar', 120); }

// Lumens of a beam table (candela on a degree grid), and the share of them still in the air at the end of each stretch when the lamp is z metres over a flat road.
const fluxes = new WeakMap();
export function beamFlux(L, z = .7) {
  let r = L && L.data && fluxes.get(L.data); if (r) return r; if (!L || !L.data) return { lm: 800, left: FOG_SEG.map((x) => 1 / (1 + x / 15)) };
  const R = Math.PI / 180, dw = (L.step * R) ** 2, left = FOG_SEG.map(() => 0); let lm = 0;
  for (let j = 0; j < L.nv; j++) { const v = (L.v0 + (j + .5) * L.step) * R, hit = v < 0 ? z / Math.tan(-v) : Infinity; let I = 0; for (let i = 0; i < L.nh; i++) I += L.data[j * L.nh + i]; const f = I * Math.cos(v) * dw; lm += f; FOG_SEG.forEach((x, k) => { if (hit > x) left[k] += f; }); }
  r = { lm, left: left.map((q) => (lm > 0 ? q / lm : 0)) }; fluxes.set(L.data, r); return r;
}
// The sources: place, softness b, colour c, share a of light on its first new start, direction (beams). beams: { x, y, z, dir, rgb, w, flux }. lamps: world lights (cd each way below the horizon).
// ground(x, y): the terrain's height, or null = nothing in the way. A beam ends where the ground stands more than 1 m over its middle (its lower edge has met the road long before: flux.left).
export function fogSources(sigma, lamps, beams, inside = () => false, ground = null) {
  const out = [], B = FOG.law * sigma, A = 1 / (4 * Math.PI * B);
  for (const l of lamps) out.push({ p: [l.x, l.y, l.z], b: .75, c: l.rgb.map((q) => q * B * 2 * Math.PI * l.cd), a: 0, dir: [0, 0, 0], dry: !!l.dry });
  for (const q of beams) for (let k = 0, dry = inside(q); k + 1 < FOG_SEG.length; k++) {
    const x0 = FOG_SEG[k], x1 = FOG_SEG[k + 1], x = (x0 + x1) / 2; if (ground && !dry && k && [(x0 + x) / 2, x].some((v) => ground(q.x + v * q.dir[0], q.y + v * q.dir[1]) > q.z + v * q.dir[2] + 1)) break;
    const lost = (q.flux.left[k] + q.flux.left[k + 1]) / 2 * (Math.exp(-sigma * x0) - Math.exp(-sigma * x1)), F = q.flux.lm * q.w * lost, p = [q.x + x * q.dir[0], q.y + x * q.dir[1], q.z + x * q.dir[2]];
    if (F > 0) out.push({ p, b: .25 + .1 * x, c: q.rgb.map((v) => v * B * F), a: A, dir: q.dir, dry });
  }
  return out;
}
// One source at P: [toward the eye r, g, b (even spread = the light passing by), light passing by]. toEye: unit vector. ph: the fog's phase function { gFwd, gBack, wFwd }.
export const HG = (g, c) => (1 - g * g) / Math.pow(1 + g * g - 2 * g * c, 1.5);   // 1 = even
export function fogAt(s, sigma, P, soft = 0, toEye = [0, 0, 0], ph = { gFwd: .8, gBack: -.1, wFwd: .9 }) {
  const d = P.map((v, i) => v - s.p[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], q = dot(d, d) + s.b * s.b + soft, w = Math.sqrt(q), g = ph.wFwd * ph.gFwd + (1 - ph.wFwd) * ph.gBack, cE = dot(d, toEye) / w, cS = dot(d, s.dir) / w, p = (c) => ph.wFwd * HG(ph.gFwd, c) + (1 - ph.wFwd) * HG(ph.gBack, c);
  const m = Math.exp(-FOG.fade * sigma * w) / (w * (1 + w / FOG.reach)); let e, all;
  if (s.a) { const one = s.a / q * Math.exp(-sigma * w) * p(cS), more = FOG.kb * m * HG(FOG.beam * g, cS); all = one + more; e = one * p(cE) + more * HG(FOG.beam * g, cE); } else { all = m; e = FOG.eye * m * HG(g, cE); }
  return [...s.c.map((c) => c * e), dot(s.c, [.2126, .7152, .0722]) * all];
}

// How bright this fog looks on average, cd/m2: five rays across the view, summed without the grid. The eye adapts to it (drive-anim.js exposure()).
export function fogLevel(list, sigma, eye, turn, ph, inside = () => false) {
  let sum = 0; for (const [y, z] of [[0, 0], [.36, 0], [-.36, 0], [0, .16], [0, -.1]]) {
    const v = turn([1, y, z]), l = Math.hypot(v[0], v[1], v[2]), d = v.map((q) => q / l), back = d.map((q) => -q), end = Math.min(4 / sigma, 400, d[2] < 0 ? eye[2] / -d[2] : 1e9);
    for (let i = 0, a = 1.5; i < 10 && a < end; i++) { const b = Math.min(end, a * 1.75), s = (a + b) / 2, P = eye.map((q, j) => q + s * d[j]), dry = inside(P), w = sigma * Math.exp(-sigma * s) * (b - a) / (4 * Math.PI); for (const q of list) if (!!q.dry === dry) { const e = fogAt(q, sigma, P, (.15 * (b - a)) ** 2, back, ph); sum += w * (.2126 * e[0] + .7152 * e[1] + .0722 * e[2]); } a = b; }
  } return sum / 5;
}
const BLOCK = `uniform sampler2D crestH; uniform vec4 crestBox; uniform vec2 crestZ; uniform float hOn;
float gz(vec2 q) { vec2 t=(q-crestBox.xy)*crestBox.zw; if(t.x<0.0||t.y<0.0||t.x>1.0||t.y>1.0) return -1e4; float r=texture2D(crestH,t).r; return r<.5?-1e4:crestZ.x+r-1.0; }
float open(vec3 a,vec3 b) { float e=0.0; for(int k=1;k<6;k++) { vec3 q=mix(a,b,float(k)/6.0); e=max(e,gz(q.xy)-q.z); } return 1.0-.95*smoothstep(.3,2.5,e); }`;   // how much of a source at a reaches b past the ground between them
export function fogLight(renderer, u) {
  const srcA = Array.from({ length: FOG.max }, () => new T.Vector4()), srcB = Array.from({ length: FOG.max }, () => new T.Vector4()), srcC = Array.from({ length: FOG.max }, () => new T.Vector3()), box0 = new T.Vector4(), box1 = new T.Vector4(), state = { sources: 0, dropped: 0, runs: 0, level: 0 }, seen = new T.Vector3(1e9, 0, 0), dirV = new T.Vector3();
  const opt = { type: T.HalfFloatType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter }; let cells = null, sums = null, list = [];
  const W = FOG.x * FOG.cols, H = FOG.y * rows, quad = (uniforms, fragmentShader) => { const m = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms, vertexShader: 'void main(){gl_Position=vec4(position.xy,0.0,1.0);}', fragmentShader })), s = new T.Scene(); m.frustumCulled = false; s.add(m); return { m, s }; };
  const crestH = { value: null }, crestBox = { value: new T.Vector4() }, crestZ = { value: new T.Vector2() }, hOn = { value: 0 };
  const nSrc = { value: 0 }, EDGE = FOG_DECL.match(/float fogEdge[^\n]*/)[0];
  const one = quad({ crestH, crestBox, crestZ, hOn, srcA: { value: srcA }, srcB: { value: srcB }, srcC: { value: srcC }, gF: u.scatGFwd, gB: u.scatGBack, wF: u.scatWFwd, nSrc, box0: { value: box0 }, box1: { value: box1 }, worldFromCar: u.worldFromCar, eye: u.eye, tanH: u.tanH, size: u.size, fogOn: u.fogOn, fogFar: u.fogFar }, `uniform vec4 srcA[${FOG.max}],srcB[${FOG.max}],box0,box1; uniform vec3 srcC[${FOG.max}]; uniform float gF,gB,wF; uniform int nSrc; uniform mat3 worldFromCar; uniform vec3 eye; uniform float tanH,fogOn,fogFar; uniform vec2 size;
${EDGE}
${BLOCK}
float H(float g,float c) { return (1.0-g*g)/pow(1.0+g*g-2.0*g*c,1.5); } float ph(float c) { return wF*H(gF,c)+(1.0-wF)*H(gB,c); }
void main(){ ivec2 q=ivec2(gl_FragCoord.xy),g=ivec2(${FOG.x},${FOG.y}),tile=q/g,c=q-tile*g; float k=float(tile.y*${FOG.cols}+tile.x),a=fogEdge(k-1.0),b=fogEdge(k),s=.5*(a+b),soft=pow(.6*s*tanH/${FOG.x}.0,2.0)+pow(.15*(b-a),2.0);
  vec2 uv=(vec2(c)+.5)/vec2(g)*2.0-1.0; vec3 ray=worldFromCar*normalize(vec3(1.0,-uv.x*tanH,uv.y*tanH*size.y/size.x)),P=eye+s*ray; vec4 r=vec4(0.0); bool in0=false; float g1=wF*gF+(1.0-wF)*gB,g2=${f1(FOG.beam)}*g1;
  if(box0.w>0.0) { vec2 d=P.xy-box0.xy; float l=dot(d,box1.xy); in0=l>0.0&&l<box0.w&&abs(d.y*box1.x-d.x*box1.y)<box1.z&&P.z<box0.z+box1.w*l+6.6; }
  vec3 Q=P; if(hOn>0.0) Q.z=max(P.z,gz(P.xy)+.5);   /* a box whose middle is just under a slope still lights that slope */
  for(int i=0;i<${FOG.max};i++) { if(i>=nSrc) break; vec4 A=srcA[i],B=srcB[i]; if((A.w<0.0)!=in0) continue; vec3 d=P-A.xyz; float z=dot(d,d)+A.w*A.w+soft,w=sqrt(z),cE=-dot(d,ray)/w,m=exp(-${f1(FOG.fade)}*fogOn*w)/(w*(1.0+w/${f1(FOG.reach)})),e,all;
    if(B.w>0.0) { float cS=dot(d,srcC[i])/w,one=B.w/z*exp(-fogOn*w)*ph(cS),more=${f1(FOG.kb)}*m*H(g2,cS); all=one+more; e=one*ph(cE)+more*H(g2,cE); } else { all=m; e=${f1(FOG.eye)}*m*H(g1,cE); }
    float o=1.0; if(hOn>0.0&&!in0) { vec3 a0=A.xyz; a0.z=max(a0.z,gz(a0.xy)+.5); o=open(a0,Q); }
    r+=o*vec4(B.rgb*e,dot(B.rgb,vec3(.2126,.7152,.0722))*all); }
  gl_FragColor=r*fogOn*exp(-fogOn*s)*(b-a)/12.5663706; }`);
  const two = quad({ cells: { value: null } }, `uniform sampler2D cells;
void main(){ ivec2 q=ivec2(gl_FragCoord.xy),g=ivec2(${FOG.x},${FOG.y}),tile=q/g,c=q-tile*g; int k=tile.y*${FOG.cols}+tile.x; vec4 a=vec4(0.0); for(int i=0;i<${FOG.z};i++) { if(i>k) break; a+=texelFetch(cells,c+g*ivec2(i%${FOG.cols},i/${FOG.cols}),0); } gl_FragColor=a; }`);
  const camera = new T.Camera(), inBox = (q) => { if (!(box0.w > 0)) return false; const x = q.x - box0.x, y = q.y - box0.y, l = x * box1.x + y * box1.y; return l > 0 && l < box0.w && Math.abs(y * box1.x - x * box1.y) < box1.z && q.z < box0.z + box1.w * l + 6.6; };
  return {
    state,
    // own: { lamps, dir, rgb, lut }; traffic: this frame's oncoming lamps { x, y, z, w, nx, ny, car, pitch, tint, lut }
    // hill: the ribbon's height map { texture, box, z } (drive-touge-three.js heightMap), null = nothing blocks
    render(p, dist, A, sigma, lights, own, traffic, hill = null) {
      if (!cells) { cells = new T.WebGLRenderTarget(W, H, opt); sums = new T.WebGLRenderTarget(W, H, opt); }
      box0.w = 0; if (globalThis.RF.Touge.plan) tunnelBox(p, dist, A, box0, box1);
      const eye = u.eye.value, n = own.lamps.length, mid = (k) => own.lamps.reduce((a, l) => a + l[k] / n, 0), beams = n ? [{ x: mid('x'), y: mid('y'), z: mid('z'), dir: own.dir, rgb: own.rgb, w: n, flux: beamFlux(own.lut) }] : [];
      const cars = new Map(); for (const q of traffic) { const o = cars.get(q.car); if (!o || o.lut !== q.lut) { cars.set(o ? {} : q.car, { ...q }); continue; } const w = o.w + q.w || 1; for (const k of ['x', 'y', 'z']) o[k] = (o[k] * o.w + q[k] * q.w) / w; o.w = w; }   // a pair of lamps counts as one
      const near = [...cars.values()].map((q) => ({ q, d: Math.hypot(q.x - eye.x, q.y - eye.y) })).filter((o) => o.d < 160).sort((a, b) => a.d - b.d).slice(0, 9);   // fades out by 160 m, so a car never pops in
      for (const { q, d } of near) { const c = Math.cos(q.pitch), t = Math.min(1, (160 - d) / 60); beams.push({ x: q.x, y: q.y, z: q.z, dir: [q.nx * c, q.ny * c, Math.sin(q.pitch)], rgb: q.tint, w: q.w * t * t * (3 - 2 * t), flux: beamFlux(q.lut) }); }
      const ground = hill && !globalThis.SL_FOG_NOHILL ? (x, y) => { const f = A.frame(x, y); return f && Math.abs(f.off) < 75 ? A.height(f.s, f.off) : -1e4; } : null; hOn.value = ground ? 1 : 0; if (ground) { crestH.value = hill.texture; crestBox.value.copy(hill.box); crestZ.value.copy(hill.z); }   // SL_FOG_NOHILL: test control
      list = fogSources(sigma, lights, beams, inBox, ground); state.dropped = Math.max(0, list.length - FOG.max); if (state.dropped) { list.sort((a, b) => Math.hypot(a.p[0] - eye.x, a.p[1] - eye.y) - Math.hypot(b.p[0] - eye.x, b.p[1] - eye.y)); list.length = FOG.max; }
      list.forEach((s, i) => { srcA[i].set(s.p[0], s.p[1], s.p[2], s.dry ? -s.b : s.b); srcB[i].set(s.c[0], s.c[1], s.c[2], s.a); srcC[i].fromArray(s.dir); }); nSrc.value = state.sources = list.length;
      if (state.runs % 6 === 0 || seen.distanceToSquared(eye) > 9) { seen.copy(eye); state.level = fogLevel(list, sigma, eye.toArray(), (v) => dirV.fromArray(v).applyMatrix3(u.worldFromCar.value).toArray(), { gFwd: u.scatGFwd.value, gBack: u.scatGBack.value, wFwd: u.scatWFwd.value }, (P) => inBox({ x: P[0], y: P[1], z: P[2] })); }
      u.fogOn.value = sigma; u.fogFar.value = Math.min(400, Math.max(60, 4 / sigma)); u.fogTex.value = null;
      renderer.setRenderTarget(cells); renderer.render(one.s, camera); two.m.material.uniforms.cells.value = cells.texture; renderer.setRenderTarget(sums); renderer.render(two.s, camera); renderer.setRenderTarget(null); u.fogTex.value = sums.texture; state.runs++;
    },
    off() { u.fogOn.value = 0; state.level = 0; seen.x = 1e9; },
    // debugging only: three rays through the grid, against the same sum done here in double precision
    probe() { if (!cells) return null; const h0 = hOn.value; hOn.value = 0; renderer.setRenderTarget(cells); renderer.render(one.s, camera); renderer.setRenderTarget(sums); renderer.render(two.s, camera); renderer.setRenderTarget(null); hOn.value = h0;   /* the sum here knows no hills */ const G = new Uint16Array(W * H * 4), at = (x, y, k) => { const i = 4 * (((Math.floor(k / FOG.cols) * FOG.y + y) * W) + (k % FOG.cols) * FOG.x + x); return [0, 1, 2, 3].map((c) => T.DataUtils.fromHalfFloat(G[i + c])); }; renderer.readRenderTargetPixels(sums, 0, 0, W, H, G);
      const sg = u.fogOn.value, far = u.fogFar.value, E = (k) => (k < 0 ? 0 : FOG.near * (far / FOG.near) ** (k / (FOG.z - 1)));
      const ray = (x, y) => { const tan = u.tanH.value, D = new T.Vector3(1, -((x + .5) / FOG.x * 2 - 1) * tan, ((y + .5) / FOG.y * 2 - 1) * tan * u.size.value.y / u.size.value.x).normalize().applyMatrix3(u.worldFromCar.value); const sum = [0, 0, 0, 0], ph = { gFwd: u.scatGFwd.value, gBack: u.scatGBack.value, wFwd: u.scatWFwd.value }, back = D.clone().negate().toArray(); for (let k = 0; k < FOG.z; k++) { const a = E(k - 1), b = E(k), s = (a + b) / 2, P = D.clone().multiplyScalar(s).add(u.eye.value), soft = (.6 * s * tan / FOG.x) ** 2 + (.15 * (b - a)) ** 2, inside = inBox(P); for (const q of list) if (!!q.dry === inside) fogAt(q, sg, P.toArray(), soft, back, ph).forEach((v, c) => { sum[c] += v * sg * Math.exp(-sg * s) * (b - a) / (4 * Math.PI); }); } return { gpu: at(x, y, FOG.z - 1), cpu: sum }; };
      return { ...state, sigma: sg, far, rays: [ray(20, 12), ray(10, 14), ray(30, 18)], inTunnel: box0.w }; },
    dispose() { if (cells) { cells.dispose(); sums.dispose(); } for (const q of [one, two]) { q.m.geometry.dispose(); q.m.material.dispose(); } },
  };
}
