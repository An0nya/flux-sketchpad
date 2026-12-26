/* MODERN CARS (option carModels 'modern'): draws js/car-shapes.js. Paint, glass, panel gaps, wheels and lamps are worked out per pixel from the place on the body, so they stay sharp close up.
   Each body wears another kind of lamp, as a first look at what the sim's own tail lamps could become: saloon = light guide behind a smooth cover, hatchback = LEDs you see one by one,
   SUV = edge-lit guides, fastback = square LED cells, van = bulbs in reflectors. The light they throw is still the drive's own lamp model; brightness here is a TUNING value (look). */
import * as T from '../vendor/three/three.module.min.js';
import { ground } from './drive-three-shaders.js';
const RF = globalThis.RF, D = RF.Drive, id = (k) => D.MAT_KEYS.indexOf(k);
export const NEAR = 45, FINE = 40;   // metres: nearer than NEAR the lamp patterns replace the round lamp dots; nearer than FINE the full mesh
const KEY = 'vec4 gloss=texelFetch(materials,ivec2(id,2),0);', base = ground.slice(0, ground.indexOf('vec4 roadFrame')); if (base.split(KEY).length !== 2) throw new Error('drive-three-cars: the lighting text changed');
const lighting = base.replace('vec3 shade(vec3 p,vec3 n,vec3 v,int id) {', 'vec3 cRho=vec3(.1);vec4 cGloss=vec4(0);\nvec3 shade(vec3 p,vec3 n,vec3 v,int id) {').replace(KEY, KEY + 'if(id==30){rho=cRho;gloss=cGloss;}');
const vertex = `uniform vec3 eye;uniform float tanH;uniform vec2 size;uniform mat3 carFromWorld;
attribute float aPart;attribute vec3 iPaint,iHead;attribute vec4 iLamp;varying vec3 worldPoint,worldNormal,L,Ln,vPaint,vHead;varying vec4 vLamp;varying float vPart;
void main(){vec4 p=instanceMatrix*vec4(position,1);L=position;Ln=normal;vPart=aPart;vPaint=iPaint;vHead=iHead;vLamp=iLamp;worldPoint=p.xyz;worldNormal=mat3(instanceMatrix)*normal;
 vec3 q=carFromWorld*(p.xyz-eye);gl_Position=vec4(-q.y/tanH,q.z/(tanH*size.y/size.x),0,q.x);}
`;
// the flat-ground cut-off, letter for letter as in drive-three-kitmesh.js: on the 3D road drive-touge-three.js finds this text and swaps in the real ground (12-26: spelled differently here, so cars below the level of our own spot were cut away)
const OCC = 'if(ray.z<0.0 && t>=-eye.z/ray.z)discard;';
const fragment = lighting + `
varying vec3 worldPoint,worldNormal,L,Ln,vPaint,vHead;varying vec4 vLamp;varying float vPart;
uniform int maskMode,kind,face;uniform vec2 cHead;uniform float samples;uniform vec4 cWheel,cGlass,cDoors,cEnds;   /* cWheel: axles, radius, half-width  cGlass: belt, roof, windscreen foot, rear glass foot  cDoors: three gaps, underside  cEnds: front, rear, roof front, roof rear */
float px;   /* metres a pixel covers here */
float bx(vec2 q,vec2 c,vec2 h,float r){vec2 d=abs(q-c)-h+r;return 1.0-smoothstep(-.5*px,.5*px,length(max(d,0.0))+min(max(d.x,d.y),0.0)-r);}
float ln(float v,float w){return (1.0-smoothstep(w,w+px,abs(v)))*min(1.0,2.5*w/px);}
float ds(vec2 q,float r){return 1.0-smoothstep(r-.5*px,r+.5*px,length(q));}
/* front lamps: x = lens, y = lit. q: (|y|, z) */
vec2 frontLamp(vec2 q){
 /* ERAS (option carLamps): face 1 = sealed beams, two rectangles or one 7-inch round; 2 = moulded halogen, a hazed lens on the hatchback, an early projector on the fastback; 3 = as modelled, with LEDs on the van too */
 vec2 e=q-cHead;float er=length(e);
 if(face==1){if(kind==1||kind==2){float c=ds(e,.089);return vec2(c,c*(.16+.12*cos(q.x*260.0)+.72*exp(-dot(e*vec2(.8,1.0),e*vec2(.8,1.0))/1.7e-3))*(1.0-.6*smoothstep(.080,.086,er)));}
  vec2 g=vec2(abs(e.x)-.088,e.y);float c=bx(g,vec2(0),vec2(.080,.048),.012);return vec2(c,c*(.14+.10*cos(q.x*260.0)+.76*exp(-dot(g*vec2(.7,1.0),g*vec2(.7,1.0))/9e-4)));}
 if(face==2){vec2 g=vec2(e.x,e.y-.10*e.x);float c=bx(g,vec2(0),vec2(.165,.060),.03);
  if(kind==1)return vec2(c,c*(.34+.34*exp(-dot(e,e)/6e-3)));
  if(kind==3){vec2 d=e+vec2(.045,0);return vec2(c,c*max(ds(d,.034),.05+.10*ds(e-vec2(.075,0),.036)));}
  vec2 d=e+vec2(.05,0);return vec2(c,c*(.06+.12*step(.5,fract(q.x*22.0))*exp(-dot(e,e)/1.2e-2)+.85*exp(-dot(d,d)/9e-4)));}
 if(face==3&&kind==4){float c=bx(e,vec2(0),vec2(.125,.125),.04);vec2 g=vec2((fract((e.x+.10)/.0667)-.5)*.0667,e.y);return vec2(c,c*max(bx(e,vec2(0.0,.095),vec2(.11,.008),.006),ds(g,.022)*step(abs(e.x),.10)));}
 if(kind==0){float c=bx(q,vec2(.63,.665),vec2(.185,.055),.02);return vec2(c,c*max(bx(q,vec2(.63,.708),vec2(.175,.006),.004),max(bx(q,vec2(.800,.670),vec2(.006,.040),.004),max(ds(q-vec2(.56,.655),.026),ds(q-vec2(.69,.655),.026)))));}
 if(kind==1){vec2 d=q-vec2(.60,.70);float r=length(d),c=ds(d,.092),a=atan(d.y,d.x);return vec2(c,c*max((1.0-smoothstep(.006,.006+px,abs(r-.076)))*step(.35,abs(a+1.57)),ds(d,.034)));}
 if(kind==2){float t=bx(q,vec2(.62,.945),vec2(.215,.014),.01),c=bx(q,vec2(.68,.74),vec2(.095,.085),.02);vec2 g=(fract((q-vec2(.585,.655))/vec2(.095,.085))-.5)*vec2(.095,.085);return vec2(max(t,c),max(t,c*(.10+.9*exp(-dot(g,g)/3.5e-4))));}
 if(kind==3){float t=bx(q,vec2(0.0,.665),vec2(.84,.007),.005),c=bx(q,vec2(.66,.600),vec2(.125,.030),.015);vec2 g=vec2((fract((q.x-.535)/.0833)-.5)*.0833,q.y-.600);return vec2(max(t,c),max(t,c*ds(g,.019)));}
 float c=bx(q,vec2(.72,.80),vec2(.125,.125),.04);vec2 d=q-vec2(.72,.80);float r=length(d);return vec2(c,c*(.9*exp(-r*r/9e-4)+.22*(.55+.45*cos(q.x*230.0))*exp(-r*r/9e-3)));}
/* rear lamps: x = cover, y = tail pattern, z = stop pattern, w = signal pattern */
vec4 rearLamp(vec2 q){
 if(kind==0){float t=bx(q,vec2(0.0,.84),vec2(.82,.022),.012),c=bx(q,vec2(.64,.84),vec2(.18,.052),.02),g=max(bx(q,vec2(0.0,.84),vec2(.80,.010),.008),bx(q,vec2(.64,.870),vec2(.165,.008),.006));return vec4(max(t,c),g,c*bx(q,vec2(.64,.825),vec2(.165,.020),.01),c*bx(q,vec2(.64,.800),vec2(.165,.009),.006));}
 if(kind==1){float c=bx(q,vec2(.67,.86),vec2(.135,.10),.03);vec2 g=(fract((q-vec2(.67,.86))/.030+.5)-.5)*.030;float d=mix(.35,ds(g,.0075),smoothstep(.030,.008,px)),lo=step(q.y,.800);return vec4(c,c*d*(1.0-lo),c*d*(1.0-lo),c*d*lo);}
 if(kind==2){float c=bx(q,vec2(.76,.90),vec2(.105,.175),.03);float a=bx(q,vec2(.835,.90),vec2(.009,.160),.006),b=bx(q,vec2(.70,1.055),vec2(.05,.009),.006),e=bx(q,vec2(.70,.745),vec2(.05,.009),.006);return vec4(c,max(a,max(b,e)),c*bx(q,vec2(.785,.93),vec2(.020,.10),.01),c*bx(q,vec2(.735,.90),vec2(.010,.13),.006));}
 if(kind==3){float c=bx(q,vec2(0.0,.80),vec2(.84,.040),.012);vec2 g=abs((fract(vec2(q.x/.052,(q.y-.774)/.052+.5))-.5)*.052);float s=1.0-smoothstep(.0195-.5*px,.0195+.5*px,max(g.x,g.y));s=mix(.5,s,smoothstep(.05,.012,px));return vec4(c,c*s,c*s*step(.45,q.x),c*s*step(.70,q.x)*step(q.y,.80));}
 float c=bx(q,vec2(.80,.95),vec2(.070,.225),.02);vec2 a=q-vec2(.80,1.07),b=q-vec2(.80,.93);return vec4(c,c*step(1.0,q.y)*(.15+.85*exp(-dot(a,a)/1.6e-3)),c*step(1.0,q.y)*(.3+.7*exp(-dot(a,a)/4e-3)),c*step(q.y,1.0)*step(.86,q.y)*(.2+.8*exp(-dot(b,b)/2.5e-3)));}
void main(){
 vec3 p=worldPoint,n=normalize(worldNormal),ray=normalize(p-eye);float t=length(p-eye);if(t<.0001||t>5000.0)discard;${OCC}
 int part=int(vPart+.5);vec2 w0=vec2(L.x-(L.x>0.0?cWheel.x:cWheel.y),L.z-cWheel.z);float rw=length(w0);if((part==0||(part==5&&abs(Ln.z)>.9&&L.z<cDoors.w+.06))&&abs(L.y)>.60*cWheel.w&&rw<cWheel.z+.050)discard;
 if(dot(n,ray)>0.0)n=-n;gl_FragDepth=min(.99999,t/5000.0);
 if(maskMode==2){gl_FragColor=vec4(30.0,0,p.z,0);return;}if(maskMode>0){gl_FragColor=vec4(0,0,0,1);return;}
 px=max(t*2.0*tanH/size.x,1e-4);vec3 l=normalize(Ln),glow=vec3(0);vec2 q=vec2(abs(L.y),L.z);float y=q.x,left=L.y>0.0?1.0:0.0,sideways=smoothstep(.5,.8,abs(l.y));
 cRho=vPaint;cGloss=vec4(.10,.05,0,0);float dark=0.0,glass=0.0,metal=0.0;
 if(part==0){
  float gap=0.0;if(sideways>0.0){float doorZ=step(cDoors.w+.13,L.z);gap=max(max(ln(L.x-cDoors.x,.0030),ln(L.x-cDoors.y,.0030)),ln(L.x-(cDoors.z+.10*(L.z-.6)),.0030))*doorZ;gap=max(gap,ln(L.z-cDoors.w-.13,.0030)*step(cDoors.z,L.x)*step(L.x,cDoors.x));
   for(int i=0;i<2;i++){vec2 h=vec2(L.x-(i==0?cDoors.y+.13:cDoors.z+.17),L.z-(cGlass.x-.125));float b=bx(h,vec2(0),vec2(.085,.012),.01);metal=max(metal,b*(kind==4&&i==1?0.0:1.0));gap=max(gap,.6*bx(h,vec2(0.0,-.014),vec2(.075,.010),.008)*(1.0-b));}
   dark=max(dark,1.0-smoothstep(cDoors.w+.05,cDoors.w+.05+px,L.z));if(kind==2||kind==4)dark=max(dark,max(1.0-smoothstep(.095,.095+px,rw-cWheel.z),1.0-smoothstep(cDoors.w+.13,cDoors.w+.13+px,L.z)));gap*=sideways;}
  if(l.z>.6&&L.x>cGlass.z){gap=max(gap,ln(y-(cWheel.w*.80-.10*(L.x-cGlass.z)),.0028));gap=max(gap,ln(L.x-(cEnds.x-.17),.0028)*step(y,.70));}
  if(L.x>0.0&&l.x>.25){vec2 a=frontLamp(q);float hoodZ=kind==2?.90:kind==4?.90:kind==1?.79:.74;
   float gr=kind==3?bx(q,vec2(0.0,.335),vec2(.52,.050),.02):kind==1?bx(q,vec2(0.0,.42),vec2(.50,.085),.04):kind==2?bx(q,vec2(0.0,.76),vec2(.50,.10),.03):kind==4?bx(q,vec2(0.0,.72),vec2(.48,.055),.02):bx(q,vec2(0.0,.545),vec2(.36,.115),.05);
   float bar=kind==2?step(.4,fract(L.y*17.0)):step(.45,fract(L.z*36.0));dark=max(dark,gr);cRho=mix(cRho,vec3(.05),0.0);if(gr>.5)cRho=vec3(.03)*(.4+bar);
   dark=max(dark,bx(q,vec2(0.0,cDoors.w+.085),vec2(.66,.045),.02));gap=max(gap,ln(L.z-hoodZ,.0028)*step(y,.70)*(1.0-a.x));
   if(a.x>0.0){glass=max(glass,a.x);dark=0.0;glow+=vHead*a.y;}if(vLamp.z+vLamp.w>0.0){float s=mix(vLamp.w,vLamp.z,left);glow+=s*vec3(1.0,.36,.01)*bx(q,vec2(kind==4?.72:.70,kind==2?.945:kind==4?.69:kind==3?.665:kind==1?.60:.708),vec2(kind==1?.03:.11,.010),.006);}}
  if(L.x<0.0&&l.x<-.25){vec4 a=rearLamp(q);dark=max(dark,bx(q,vec2(0.0,cDoors.w+.10),vec2(.70,.075),.03));float lid=kind==0||kind==3?.66:cDoors.w+.24;gap=max(gap,ln(L.z-lid,.0030)*step(y,.72)*(1.0-a.x));gap=max(gap,ln(y-.72,.0030)*step(lid,L.z)*(1.0-a.x));if(kind==4)gap=max(gap,ln(L.y,.0030)*step(lid,L.z));
   if(a.x>0.0){glass=max(glass,a.x);dark=0.0;glow+=vec3(1.0,.030,.012)*(vLamp.x*a.y+vLamp.y*a.z)+vec3(1.0,.36,.01)*mix(vLamp.w,vLamp.z,left)*a.w;glow+=a.x*vec3(.35,.004,.002)*vLamp.x*.02;cRho=vec3(.10,.004,.004);}}
  if(gap>0.0&&glass<.5){cRho*=1.0-.88*gap;cGloss.y*=1.0-gap;}
 } else if(part==1){float in_=smoothstep(cGlass.x+.022,cGlass.x+.022+px,L.z)*(1.0-smoothstep(-.5*px,.5*px,L.z-(cGlass.y-.085)));float pil=max(smoothstep(.030,.030-px,abs(L.x-cDoors.y)),kind==4?1.0-smoothstep(cDoors.y-px,cDoors.y,L.x):0.0);
   float slope=l.x;in_*=1.0-smoothstep(.0,.02,abs(l.x)-.55);if(kind!=4)in_*=1.0-smoothstep(-.5*px,.5*px,(cDoors.z-.42)-L.x-.35*(cGlass.y-L.z)*0.0);
   glass=in_*(1.0-pil);if(in_>.5&&pil>.0&&kind!=4)dark=max(dark,pil);if(kind==4&&L.x<cDoors.y){glass=0.0;}metal=max(metal,ln(L.z-cGlass.x-.014,.007)*(kind==4?0.0:1.0));
 } else if(part==2){float front=smoothstep(cEnds.z+.02,cEnds.z+.02+px,L.x),back=smoothstep(-cEnds.w+.05,-cEnds.w+.05+px,-L.x),edge=1.0-smoothstep(-.5*px,.5*px,y-(cWheel.w*mix(.80,.60,clamp((L.z-cGlass.x)/(cGlass.y-cGlass.x),0.0,1.0))));
   glass=max(front,back*step(cGlass.x+.07,L.z))*edge;dark=max(dark,max(front,back)*(1.0-edge)*step(cGlass.x,L.z)*.0);if(kind==3&&front+back<.5)glass=edge;   /* the fastback has a glass roof */
   if(vLamp.y>0.0&&L.x<cEnds.w)glow+=vec3(1.0,.030,.012)*vLamp.y*bx(vec2(y,L.z),vec2(0.0,cGlass.y-.07),vec2(.16,.010),.006);
 } else if(part==3){dark=1.0;cRho=vec3(.028);cGloss=vec4(0);}
 else if(part==4){float a=atan(w0.y,w0.x),r=rw/cWheel.z,sp=kind==4?0.0:cos(a*5.0),spoke=kind==4?step(.5,fract(a*1.9099))*step(.42,r)*step(r,.56):kind==3?smoothstep(.25,.10,abs(fract(a*.7957+r*.6)-.5))*step(.2,r):smoothstep(.05,-.15,.72-abs(sp)-.10*r)*step(.18,r);float hub=max(step(r,.16),step(.62,r));
   float m=kind==4?1.0-spoke:kind==3?max(1.0-spoke,hub):max(spoke,hub);if(r>.655&&r<.675)m=.2;metal=m;if(m<.5){dark=1.0;cRho=vec3(.018);cGloss=vec4(0);}}
 else if(part==5){dark=1.0;cRho=vec3(.02);cGloss=vec4(0);}
 else if(part==6){if(l.x<-.7)glass=1.0;}
 if(glass>.5&&part>0){cRho=vec3(.012,.014,.016);cGloss=vec4(.03,.06,0,0);}else if(glass>.5){if(L.x>0.0)cRho=vec3(.05,.055,.06);cGloss=vec4(.04,.06,0,0);}
 else if(metal>.5){cRho=vec3(.10);cGloss=vec4(.16,.55,0,0);}
 else if(dark>.5){if(part==0){cRho=min(cRho,vec3(.035));cGloss=vec4(.35,.04,0,0);}else if(part<3)cRho=vec3(.02);}
 vec3 color=shade(p,n,-ray,30)+glow;
 if(sigma>0.0){float T=exp(-sigma*t); color=color*T+vec3(ambient*0.012*(1.0+0.8*max(0.0,1.0-abs(ray.z)*8.0))*(1.0-T));}
 if(scatterSteps>0) color+=inScatter(ray,t,scatterJitter());
 if(haloOn>0) color+=haloScatter(t);
 gl_FragColor=vec4(color,1);
}
`;
const LUM = { head: 900, tail: 60, stop: 420, signal: 420 };   // cd/m2 of the lit pattern
export function modernCars(scene, uniforms) {
  const groups = new Map(), lamps = new Map(), matrix = new T.Matrix4(), rot = new T.Quaternion(), one = new T.Vector3(1, 1, 1), at = new T.Vector3(), state = { cars: 0, triangles: 0 }; let face = 0;
  const group = (k, fine, n) => {
    const key = k + ':' + fine; let g = groups.get(key); if (g && g.mesh.instanceMatrix.count >= n) return g; if (g) { scene.remove(g.mesh); g.mesh.geometry.dispose(); g.mesh.dispose(); g.mesh.material.dispose(); }
    const S = RF.CarShapes.shape(k, fine), K = RF.CarShapes.KINDS[k], cap = Math.max(8, 2 * n), geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(S.pos, 3)); geo.setAttribute('normal', new T.BufferAttribute(S.nrm, 3)); geo.setAttribute('aPart', new T.BufferAttribute(S.part, 1)); for (const [a, w] of [['iPaint', 3], ['iHead', 3], ['iLamp', 4]]) geo.setAttribute(a, new T.InstancedBufferAttribute(new Float32Array(w * cap), w));
    const H = Math.max(...K.gh.map((p) => p[1])), local = { ...uniforms, maskMode: { value: 0 }, samples: { value: 1 }, kind: { value: k }, face: { value: 0 }, cHead: { value: new T.Vector2(...K.head) }, cWheel: { value: new T.Vector4(...K.wx, K.R, K.W) }, cGlass: { value: new T.Vector4(K.belt, H, K.gh[0][0], K.gh[3][0]) }, cDoors: { value: new T.Vector4(...K.doors, K.lo) }, cEnds: { value: new T.Vector4(K.f, K.r, K.gh[1][0], K.gh[2][0]) } };
    const mesh = new T.InstancedMesh(geo, new T.ShaderMaterial({ uniforms: local, vertexShader: vertex, fragmentShader: fragment, depthTest: true, depthWrite: true, depthFunc: T.LessDepth, side: T.DoubleSide }), cap); mesh.frustumCulled = false; scene.add(mesh); g = { mesh, local, tris: S.triangles }; groups.set(key, g); return g;
  };
  return { state,
    face(v) { face = Math.max(0, ['body', 'sealed', 'halogen', 'modern'].indexOf(v)); },
    begin() { lamps.clear(); },
    // one lamp disc of car `cid`: remembers what is lit; true = the pattern on the body shows it, so the round dot is not drawn
    lamp(cid, ob, type, dist) { let q = lamps.get(cid); if (!q) lamps.set(cid, q = { on: 0, stop: 0, left: 0, right: 0, tint: null }); if (type === 'head' && ob.emit) { q.on = 1; const m = Math.max(...ob.emit) || 1; q.tint = ob.beamTint || ob.emit.map((v) => v / m); } else if (type === 'chmsl') q.stop = 1; else if (type === 'tail') q.on = 1; else if (ob.ind) { if (ob.emit) q[ob.ind > 0 ? 'left' : 'right'] = 1; } else return false; return type !== 'head' && dist < NEAR; },
    update(cars, eye, ss) {
      state.cars = cars.length; state.triangles = 0; const lists = new Map(); for (const g of groups.values()) { g.mesh.count = 0; g.local.samples.value = ss; g.local.face.value = face; }
      for (const ob of cars) { const m = ob.detail, key = RF.CarShapes.kindOf(m.id) + ':' + (Math.hypot(m.x - eye[0], m.y - eye[1]) < FINE); (lists.get(key) || lists.set(key, []).get(key)).push(m); }
      for (const [key, list] of lists) { const [k, f] = key.split(':'), g = group(+k, f === 'true', list.length), A = g.mesh.geometry.attributes; g.mesh.count = list.length; g.local.face.value = face;
        list.forEach((m, i) => { at.set(m.x, m.y, m.z || 0); if (m.normal) { const B = D.Models.carBasis(m); rot.setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(...B.X), new T.Vector3(...B.Y), new T.Vector3(...B.U))); } else rot.setFromAxisAngle(new T.Vector3(0, 0, 1), m.yaw + (m.face === -1 ? Math.PI : 0)); matrix.compose(at, rot, one); g.mesh.setMatrixAt(i, matrix);
          const q = lamps.get(m.id) || {}, c = q.tint || [1, 1, 1]; A.iPaint.setXYZ(i, ...RF.CarShapes.paintOf(m.id)); A.iHead.setXYZ(i, ...(q.on ? c.map((v) => v * LUM.head) : [0, 0, 0])); A.iLamp.setXYZW(i, q.on ? LUM.tail : 0, q.stop ? LUM.stop : 0, q.left ? LUM.signal : 0, q.right ? LUM.signal : 0); });
        g.mesh.instanceMatrix.needsUpdate = A.iPaint.needsUpdate = A.iHead.needsUpdate = A.iLamp.needsUpdate = true; state.triangles += g.tris * list.length; }
    },
    mask(v) { for (const g of groups.values()) g.local.maskMode.value = v; },
    dispose() { for (const g of groups.values()) { scene.remove(g.mesh); g.mesh.geometry.dispose(); g.mesh.dispose(); g.mesh.material.dispose(); } groups.clear(); },
  };
}
