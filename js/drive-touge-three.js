/* TG GPU-only ribbon terrain. Existing shaders are retained byte-for-byte outside the pass. */
import * as T from '../vendor/three/three.module.min.js';
import { ground } from './drive-three-shaders.js';
// trafficPitch: four lamps to a slot. A graphics driver counts every array element as a whole slot and a phone (and WebGL on the Mac) has 1024: with every option on, the objects' shader stood at 1037 and the
// pass fell back to the CPU picture (Anya's phone, 12-27; tests/regress/UB-uniform-budget.js).
const uniforms = `uniform mat3 worldFromCar, carFromWorld; uniform sampler2D passDepth, passShadow0, passShadow1; uniform vec4 trafficPitch[16];\n`;
// frenchie (open pool 4): guarded shader-anchor replace — a REQUIRED anchor that moved throws instead of
// silently no-oping (the failure mode behind qwen's 16-anchor break and nemotron's wetLobe patch). Anchors
// that legitimately exist in only some composed sources (ground-only functions on object shaders) pass
// optional=true and keep today's exact passthrough when absent.
export const repHits = { n: 0 };
export function rep(s, anchor, repl, optional) { const n = anchor instanceof RegExp ? (s.match(new RegExp(anchor.source, (anchor.flags || '').includes('g') ? anchor.flags : (anchor.flags || '') + 'g')) || []).length : s.split(anchor).length - 1; if (n === 0 && optional) return s; if (n !== 1) throw new Error('touge shader anchor moved (' + n + 'x): ' + String(anchor).slice(0, 48)); repHits.n++; return s.replace(anchor, repl); }

// PT test switches (inert unless globalThis.SL_PASS_TEST is set; the benchmark sets it for one step): ownShadow 'skip' = no own-lamp shadow-map test per pixel,
// pitch 'skip' = no per-pixel traffic-lamp pitch trig, depthZ 'on' = the ribbon gets a real vertex depth and its lit pass stops writing gl_FragDepth (so the GPU can reject
// hidden layers before shading them). Skipped anchors are still matched (replaced by themselves), so the anchor guards are unchanged. depthZ's vertex depth is linear
// per vertex, not exact per pixel: a timing test, not the fix (objects' passDepth occlusion can be off by centimetres to metres inside a long triangle).
export function passTestKey() { const t = globalThis.SL_PASS_TEST; return t ? [t.ownShadow || '', t.pitch || '', t.depthZ || ''].join(',') : ''; }
export function passShader(source, vertex = false) {
  if (vertex) return source;
  repHits.n = 0;
  const PT = globalThis.SL_PASS_TEST || {}, keep = (on, repl) => (on ? (m) => m : repl);
  let s = uniforms + source;
  s = rep(s, 'float cornerIntensity(vec3 d,vec3 origin) {', 'float cornerIntensity(vec3 d,vec3 origin) { d=carFromWorld*d; origin=carFromWorld*origin;', true);
  s = rep(s, 'float intensity(vec3 d) {', 'float intensity(vec3 d) { d=carFromWorld*d;', true);
  s = rep(s, 'float I=intensity(d)', keep(PT.ownShadow === 'skip', `vec3 sd=carFromWorld*d; float st=length(d); vec2 suv=vec2(-sd.y/1.2,sd.z/.6)/sd.x*.5+.5;
    if(sd.x>0.0 && all(greaterThanEqual(suv,vec2(0))) && all(lessThanEqual(suv,vec2(1)))) {
      float depth=i==0 ? texture2D(passShadow0,suv).r : texture2D(passShadow1,suv).r;
      vec2 cell=(floor(suv*vec2(2048,1024))+.5)/vec2(2048,1024);
      vec3 sr=worldFromCar*normalize(vec3(1,-(cell.x*2.0-1.0)*1.2,(cell.y*2.0-1.0)*.6));
      float den=dot(sr,n), expected=dot(d,n)/den;   // B6: n is shade()'s parameter; dFdx/dFdy here sat in non-uniform flow (undefined)
      if(abs(den)>.000001 && expected>0.0 && expected/5000.0>depth+0.00003)continue;
    }
    float I=intensity(d)`), true);
  // BA5: the traffic loop has two spellings: the legacy one-table text and the atlas text (per-lamp tint 'otint'). Both get the pitch.
  const loopCall = /r\+=rho\*(vec3\(1,1,0\.93\)|otint)\*otherIntensity\(local\)/;
  if (!loopCall.test(s) && s.includes('otherIntensity(local)')) throw Error('BA5 touge pass: traffic loop text changed');   // no traffic loop (the plain pass material) is fine
  s = rep(s, loopCall, PT.pitch === 'skip' ? (m) => m : (m, tint) => `float tp=trafficPitch[i>>2][i&3],cp=cos(tp),sp=sin(tp);local=vec3(cp*local.x+sp*local.z,local.y,cp*local.z-sp*local.x);
    r+=rho*${tint}*otherIntensity(local)`, true);
  s = rep(rep(rep(s, 'float wetLobe(vec3 d,vec3 v) {', `float wetLobe(vec3 d,vec3 v,vec3 normal) {
    vec3 x=normalize(vec3(normal.z,0,-normal.x)), y=cross(normal,x);
    d=vec3(dot(d,x),dot(d,y),dot(d,normal));v=vec3(dot(v,x),dot(v,y),dot(v,normal));`, true),
    'wetLobe(reflection[i].xyz-p,v)', 'wetLobe(reflection[i].xyz-p,v,n)', true), 'wetLobe(-d,v)', 'wetLobe(-d,v,n)', true);
  s = rep(s, 'wetLobe(d,v)', 'wetLobe(d,v,n)', true);   // STREAKCUT's loop
  // Analytic proxies retain their actual-world rays; only the camera projection changes.
  s = rep(s, 'n=vec3(0,0,1), v=-ray;', 'n=vec3(0,0,1), v=-ray; ray=worldFromCar*ray; v=-ray;', true);
  s = rep(s, 'if(ray.z<0.0 && t>=-eye.z/ray.z)discard;', 'if(t/5000.0>texture2D(passDepth,gl_FragCoord.xy/(size*samples)).r+0.000002)discard;', true);
  // In pass mode aTie carries surface gradients for rigid car/rail primitives (old tie ranks are unused).
  // 12-02: the natural tree copy (it declares treeFx) keeps its foliage tint in ties, not a slope; trees stand vertical on a grade, so its basis gets zero slope.
  // Every other program keeps this text exactly.
  const tie = s.includes('uniform vec3 treeFx;') ? ['0.0', '0.0'] : ['ties.x', 'ties.y'];
  s = rep(s, 'vec3 o=eye-center; float ca=', `vec3 o=eye-center;
 vec3 bx=normalize(vec3(1,0,${tie[0]})), by=normalize(vec3(-${tie[0]}*${tie[1]},1,${tie[1]})), bz=normalize(cross(bx,by)); by=cross(bz,bx);
 mat3 basis=mat3(bx,by,bz); vec3 originalRay=ray;
 o=vec3(dot(o,bx),dot(o,by),dot(o,bz)); ray=vec3(dot(ray,bx),dot(ray,by),dot(ray,bz));
 float ca=`, true);
  s = rep(s, 'if(abs(pose.x)<1e-8) hit=', 'if(false) hit=', true);
  s = rep(s, 'if(!(t>1e-4 && t<5000.0))discard;vec3 p=eye+t*ray;', 'n=basis*n; ray=originalRay; v=-ray; if(!(t>1e-4 && t<5000.0))discard;vec3 p=eye+t*ray;', true);
  // a reflector with a strip shape (US studs, drive-road-world.js): once it is over a pixel in size it is drawn as that rectangle, edges averaged over the pixel
  s = rep(s, 'else {if(dot(q,q)>shape.x*shape.x)discard;coord=length(q);}', 'else if(flags.x>0.0&&shape.y>shape.x*1.01){vec3 sx=normalize(vec3(-n.y,n.x,0.0)),sy=cross(n,sx);vec2 a=(shape.yz+.5*footprint-abs(vec2(dot(q,sx),dot(q,sy))))/footprint;a=clamp(a,vec2(0),min(vec2(1),2.0*shape.yz/footprint));scale=a.x*a.y;if(scale<=0.0)discard;} else {if(dot(q,q)>shape.x*shape.x)discard;coord=length(q);}', true);
  if (PT.depthZ === 'on') s = rep(s, 'gl_FragColor=vec4(c,1);\n gl_FragDepth=min(.99999,t/5000.0); }', 'gl_FragColor=vec4(c,1); }', true);   // PT: the ribbon's lit main only
  if (s.includes('vec3 geoN;')) s = rep(s, 'float den=dot(sr,n), expected=dot(d,n)/den;', 'float den=dot(sr,geoN), expected=dot(d,geoN)/den;');   // the endless road: the lamp-shadow test compares against the drawn surface, not the textured normal (which striped the beam)
  if (repHits.n < 4) throw new Error('touge pass: only ' + repHits.n + ' shader anchors matched — source family changed');
  return s;
}
// E2: the height map's red channel holds z - zmin + 1 (so a cleared texel, 0, means no ribbon); its depth is |off| / CREST_OFF_MAX, so the nearest leg wins (read by drive-three-halo.js crestOcc).
// PROTOTYPE terrainDetail (12-03): the outer ground (past the gravel verge) shaded by its slope, one lighting call per pixel. Rock: material 20 (rho 0.2 grey, the plain
// uphill's), lighter and darker blotches, finer grain where a texel is several pixels, dark cracks running down steep faces; texture runs along the road (S) and
// across the face (off over the normal's z, roughly the distance along the face, so a steep face is not squashed into streaks). Grass where flatter than about
// 35-45 degrees (ragged edge): the lit rock times grass rho over rock rho, clumped (as the flat grass strip). Dark shrub patches on middle slopes. The two downhill
// overlooks (RF.Touge.TD_WIDE, side -1) are gravel out to their edge. Grass, rock and gravel differ in lightness and texture, not only hue. TUNING values throughout.
function tdBody(body, flatWide) {   // flatWide: the endless road has no fixed overlooks
  const wide = flatWide ? [] : ((globalThis.RF && globalThis.RF.Touge && globalThis.RF.Touge.TD_WIDE) || []).filter((w) => w[0] < 0);
  const f = (x) => (+x).toFixed(1), R = wide.length ? wide.map(([, a, b, w]) => `${f(w)}*min(tdSm((u-${f(a)})/35.0),tdSm((${f(b)}-u)/35.0))`).reduce((x, y) => `max(${x},${y})`) : '0.0';
  const fn = `float tdSm(float x){x=clamp(x,0.0,1.0);return x*x*(3.0-2.0*x);}
float tdWideR(float u){return ${R};}
uniform float waterT;
/* RIPPLES (12-24, Anya: "the water is like glass"): four sizes of wave, 5 m to 0.3 m, each drifting its own way, with a light breeze's steepness in all (0.09 per axis; Cox and Munk's
   sea at about 2 m/s). A wave smaller than a pixel is not drawn: its steepness goes into the roughness wa instead, so the moon's glint widens with distance and nothing sparkles. */
vec2 waterSlope(vec2 q,float r,float up,out float wa);
float tdVN(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.0-2.0*f);
  float a=surfH(i.x*57.3+i.y*13.7),b=surfH((i.x+1.0)*57.3+i.y*13.7),c=surfH(i.x*57.3+(i.y+1.0)*13.7),d=surfH((i.x+1.0)*57.3+(i.y+1.0)*13.7);
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
vec2 waterSlope(vec2 q,float r,float up,out float wa){ vec2 s=vec2(0.0); float lost=0.0,px=r*.0018/sqrt(up),L=5.0; vec2 d=vec2(.8,.6);
  for(int i=0;i<4;i++){ float k=1.0-smoothstep(.12,.45,px/L); vec2 a=(q+d*waterT*sqrt(1.56*L)*.5)/L*2.0+float(i)*17.3; if(k>0.0)s+=k*.225*(vec2(tdVN(a),tdVN(a.yx+31.7))-.5); lost+=.002*(1.0-k*k); d=vec2(d.x*.28-d.y*.96,d.x*.96+d.y*.28); L*=.4; }
  wa=sqrt(.0009+2.0*lost); return s; }
vec3 tdOuter(vec3 p,vec3 n,vec3 v,float s,float off,float e0,float hl){
  float S=mod(s+distance,1600.0),nz=clamp(n.z,0.0,1.0),c=tdVN(vec2(S*1.3,off*1.3)),c2=tdVN(vec2(S*4.1+7.0,off*4.1));
  if(off<e0 && off>e0-2.25-tdWideR(S)) return shade(p,n,v,int(verge.x))*(.88+.24*c2);   /* overlook pull-off: gravel */
  /* rock (12-23, replacing soft blotches that read as camouflage): sharp-crested noise in four sizes, each dropped where a pixel covers it, over tilted layers with ledges */
  float fa=off/max(nz,.25),big=tdVN(vec2(S*.11,fa*.13)); vec2 q=vec2(S*.3,fa*.42)+1.7*big; float r1=1.0-abs(2.0*tdVN(q)-1.0),r2=1.0-abs(2.0*tdVN(q*2.3+vec2(5.2,1.3)+.6*r1)-1.0);
  vec2 qf=vec2(mod(S,50.0)*.3,fa*.42)+1.7*big;   /* the fine sizes repeat every 50 m: the hash goes flat at large inputs */
  float f3=1.0-smoothstep(.12,.45,hl),f4=1.0-smoothstep(.03,.14,hl),r3=mix(.5,1.0-abs(2.0*tdVN(q*6.1+9.7)-1.0),f3),r4=mix(.5,1.0-abs(2.0*tdVN(qf*17.0+3.3+.8*r3)-1.0),f4),r5=mix(.5,tdVN(qf*61.0+1.7),1.0-smoothstep(.01,.045,hl));
  float ly=fa*.24+S*.03+1.5*big+.7*r1+.25*r3,lf=fract(ly),ledge=smoothstep(0.0,.12+hl,lf)*(1.0-smoothstep(.75,1.0,lf)),steep=smoothstep(.85,.6,nz),lone=surfH(floor(ly)*3.7+1.0);   /* layers: each its own tone, dark under its lip */
  vec3 nb=normalize(n+(1.0-nz)*vec3(.9*(r2-.5)+.55*(r3-.5)+.4*(r4-.5),.9*(r1-.5)+.45*(r3-.5)+.3*(r5-.5),.35*(ledge-.5)*steep));   /* the face's normal tilted by the crests, so the lamps pick out facets (the lighting call stays one) */
  vec3 lit=shade(p,nb,v,20);
  float tone=.12+.24*r1*r1+.22*r2+.28*r3+.26*r4+.2*r5; tone*=mix(1.0,(.84+.16*ledge)*(.9+.2*lone),steep*(1.0-smoothstep(.1,.5,hl)));
  vec3 rock=lit*tone*mix(vec3(1.0),vec3(1.06,.99,.9),lone*steep);   /* warm and cool layers */
  float g=smoothstep(.78,.93,nz+.22*(r1-.5)+.16*(r3-.5));
  vec3 grass=lit*vec3(.25,.45,.15)*vec3(.8+.35*c,.85+.3*c,.75+.2*(1.0-c))*(.85+.3*c2);
  float sh=smoothstep(.62,.78,.5*(1.0-r1)+.3*(1.0-r2)+.3*c2+.25*big)*smoothstep(.35,.6,nz)*(1.0-g);   /* moss and low growth sits in the hollows */
  rock=mix(rock,lit*vec3(.2,.27,.13)*(.6+.6*c2),sh*.7);
  return mix(rock,grass,g);
}
`;
  const out = rep(rep(body, 'vec3 surface(vec3 p,vec3 v,float t,float sinB) {', fn + 'vec3 surface(vec3 p,vec3 v,float t,float sinB) {'), 'shade(p,n,v,int(verge.y))', 'tdOuter(p,n,v,s,off,e0,hl)');
  // the shared road grain is three sine waves multiplied together and reads as knitting: smooth noise instead, the same strength (terrain detail only, 12-23)
  return rep(out, 'sin((s+distance)/scale*2.7+sin(off/scale*3.1))*sin(off/scale*2.3+0.7)', '(2.0*tdVN(vec2(mod(s+distance,i==2?1600.0:48.0),off)*1.4/scale+float(i)*7.3)-1.0)*.8');
}
// The endless road (12-23, option freeRoad): the same ribbon, with the road's edges carried on its points instead of fixed at two lanes. roadA = [right edge, our side's
// left edge, their side's right edge, left edge]; roadB = [line style (+10 = European lines), paved shoulder, water beside or under, metres past the nearest speed bump];
// roadC = how uneven this class is (metres). Lines, reserve, shoulders, water, cracks, patches and ripples are all drawn here from those. TUNING values throughout.
function planBody(body) {
  const b = tdBody(body, true), i = b.indexOf('float e0=-lane/2.0, e1=1.5*lane;'), j = b.indexOf('if(grain>0.0'), m = b.indexOf('for(int i=0;i<128;i++) { if(i>=nMark)');
  if (m < 0 || i < m || j < i) throw new Error('endless road: surface() text moved');
  const st = globalThis.RF.RoadGround.SITE, F = (v) => v.toFixed(2);
  const head = `uniform float paintMode;
uniform vec4 turnA,turnB,turnEA,turnEB,turnSh; uniform float turnK;   /* a street corner (12-26): its two roads as straight strips. point + direction, edges, [shoulder, line style] of each; turnK 0 none, 1 the old road carries straight on, 2 it ends here, 3 both carry on */
float turnDash(float u,float h,float period,float on){float a=mod(u,period);return coverage(a,h,0.0,on)+coverage(a,h,period,period+on);}
void turnLines(float u,float o,float hu,float ho,vec4 e,float code,vec2 keep,inout float white,inout float yellow){   /* keep: 0 = leave out the right / left edge line here */
  bool eu=mod(floor(code/10.0),2.0)>.5; int style=int(floor(mod(code,10.0)+.5)); float W=.06; if(style==0) return;
  white+=keep.x*coverage(o,ho,e.x+.2-W,e.x+.2+W)+keep.y*coverage(o,ho,e.w-.2-W,e.w-.2+W);
  if(style==1||style==3) { if(eu) white+=coverage(o,ho,e.y-W,e.y+W)*(style==3?1.0:turnDash(u,hu,12.0,4.0)); else yellow+=coverage(o,ho,e.y-.16,e.y-.05)+coverage(o,ho,e.y+.05,e.y+.16); }
  if(style==2) yellow+=coverage(o,ho,e.y-.16,e.y-.05)+coverage(o,ho,e.z+.05,e.z+.16); }
float planTex(float S,float off,float hl,float rough,out vec2 tilt){   /* brightness of the asphalt, and its small slopes (along, across) */
  float near=1.0-smoothstep(.02,.2,hl),mid=1.0-smoothstep(.15,1.2,hl),k=clamp(rough/.035,0.0,1.6);
  float F=mod(S,64.0),stone=1.0-smoothstep(.002,.02,hl),a=tdVN(vec2(F*7.0,off*7.0)),g1=tdVN(vec2(F*55.0,off*55.0)),g2=tdVN(vec2(F*55.0+17.0,off*55.0+5.0)),big=tdVN(vec2(S*.12,off*.45));
  float w=1.7,e=.12,h0=tdVN(vec2(S*w,off*w*.6)),hs=tdVN(vec2((S+e)*w,off*w*.6)),ho=tdVN(vec2(S*w,(off+e)*w*.6));
  tilt=vec2(hs-h0,ho-h0)/e*(.003+.008*k)*mid+vec2(g1-.5,g2-.5)*(.05+.05*k)*stone;
  float tone=.88+.24*big+(.05*a-.025)*near+(.4*g1-.2)*stone+(.1*tdVN(vec2(F*1.9,off*1.9)+9.0)-.05)*mid;
  { vec2 q=vec2(S/7.0,off/1.75+.5),c=floor(q),g=abs(fract(q)-.5)*vec2(7.0,1.75),ed=vec2(3.1,.8)-g; float in_=min(ed.x,ed.y),has=step(.93-.1*k,tdVN(c+vec2(3.0,40.0)));   /* repairs: squared-off, newer and a little darker, with a sealed edge */
    tone*=1.0-has*step(.05,k)*(.13*smoothstep(0.0,.05+hl,in_)+.2*near*smoothstep(.06,.0,abs(in_))); }
  float ck=off*.8+1.6*tdVN(vec2(S*.35,off*.5)),cr=abs(fract(ck)-.5); tone*=1.0-.55*near*smoothstep(.035,.0,cr)*smoothstep(.45,.62,tdVN(vec2(S*.09,floor(ck)*3.1)))*min(1.0,k*1.6);   /* wandering cracks */
  return tone; }
float planDash(float s,float hl,float period,float on){return longitudinal(s,hl,vec4(-60.0-mod(distance,period),1e5,period,on));}
`;
  const road = `float e0=roadA.x,eO=roadA.y,eT=roadA.z,e1=roadA.w,S0=s+distance; bool town=roadB.x>19.0,eu=mod(floor(roadB.x/10.0),2.0)>.5; int style=int(floor(mod(roadB.x,10.0)+.5)); float sh=roadB.y,mid=.5*(eO+eT);
  geoN=n; vec2 tilt=vec2(0.0),T=f.zw; float tone=1.0;
#ifdef ROADCHAR
  { bool ours=off<eO,on_=off>e0&&off<e1&&(ours||off>eT); if(off>e0-sh&&off<e1+sh) rcSet(mod(S0,3200.0),(fract((off-(ours?e0:eT))/lane)-.5)*lane,on_?1.0:0.0,ho,roadD,roadE); }
#endif
   if(paintMode<1.5) tone=planTex(mod(S0,1600.0),off,hl,roadC.x,tilt);
  float white=0.0,yellow=0.0,W=.06;
  if(style>0) white+=coverage(off,ho,e0+.2-W,e0+.2+W)+coverage(off,ho,e1-.2-W,e1-.2+W);
  if(style==1||style==3) { if(eu) white+=coverage(off,ho,eO-W,eO+W)*(style==3?1.0:planDash(s,hl,12.0,4.0)); else yellow+=coverage(off,ho,eO-.16,eO-.05)+coverage(off,ho,eO+.05,eO+.16); }
  if(style==2) { float d=planDash(s,hl,12.0,3.0); yellow+=coverage(off,ho,eO-.16,eO-.05)+coverage(off,ho,eT+.05,eT+.16)+d*(coverage(off,ho,eO+.05,eO+.16)+coverage(off,ho,eT-.16,eT-.05)); }
  if(style==4) { float c=coverage(off,ho,eO-.2-W,eO-.2+W)+coverage(off,ho,eT+.2-W,eT+.2+W); if(eu)white+=c; else yellow+=c; }
  if(style>2) { float d=eu?planDash(s,hl,18.0,6.0):planDash(s,hl,12.0,3.0); for(int i=1;i<3;i++) { float a=e0+float(i)*lane,b=e1-float(i)*lane; if(a<eO-1.5)white+=d*coverage(off,ho,a-W,a+W); if(b>eT+1.5)white+=d*coverage(off,ho,b-W,b+W); } }
  float bp=roadB.w; if(abs(bp)<1.9 && off>e0 && off<e1) { float q=fract((off-e0)/1.2),tri=1.0-abs(q-.5)*2.0; white=max(white,.85*step(abs(bp)/1.9,tri)*smoothstep(0.0,.3,tri)); }   /* painted teeth on a speed bump */
  if(bp>500.0) { float zb=coverage(bp,hl,998.2,1001.0); if(zb>0.0) { float cz=0.0; for(int i=-1;i<2;i++) { float c=floor(off)+float(i)+.25; cz+=coverage(off,ho,c,c+.5); } white=mix(white,cz*step(e0+.1,off)*step(off,e1-.1),zb); yellow*=1.0-zb; } }   /* zebra crossing: bp is 1000 at its middle line */
  float arm=0.0;   /* a side road (12-24): drive-road-ground.js junctionCode in bp */
  if(bp>2500.0) { bool sg=bp>5500.0; float b=sg?bp-6000.0:bp-3000.0,mm=floor(b/1000.0+.5),d=b-1000.0*mm,midR=.5*(e0+e1),xo=off<midR?e0-sh-off:off-e1-sh; bool mine=off<midR?mm<1.5:(mm<.5||mm>1.5);
    float in_=coverage(d,hl,-lane-3.6,lane+3.6); if(mine||xo<-.5) { white*=1.0-in_; yellow*=1.0-in_; }
    if(xo>0.0&&mine) { float g=max(0.0,5.0-xo),w=lane+5.0-sqrt(25.0-g*g),q=off<midR?d:-d; arm=coverage(d,hl,-w,w);
      white+=coverage(xo,ho,1.6,2.0)*step(.15,q)*step(q,lane-.2)*(sg?1.0:step(.45,fract(q*1.4)));
      if(xo>2.2) { if(eu) white+=coverage(d,hl,-.06,.06)*step(.5,fract(xo/6.0)); else yellow+=coverage(d,hl,-.16,-.05)+coverage(d,hl,.05,.16); } }
    if(sg&&off>e0+.1&&off<e1-.1) { white+=coverage(d,hl,-lane-4.7,-lane-4.3)*step(off,eO-.1)+coverage(d,hl,lane+4.3,lane+4.7)*step(eT+.1,off);
      float zb=coverage(abs(d),hl,lane+1.0,lane+3.4); if(zb>0.0) { float cz=0.0; for(int i=-1;i<2;i++) { float c=floor(off)+float(i)+.25; cz+=coverage(off,ho,c,c+.5); } white=mix(white,cz,zb); yellow*=1.0-zb; } } }
  float lb=roadC.w,ld=roadC.z;   /* a layby or fuel stop: ld = metres from its middle, along; lb = 1 layby, 2 fuel stop, minus = on the right */
  if(abs(lb)>.5) { bool left=lb>0.0; float xo=left?off-e1-sh:e0-sh-off;
    if(abs(lb)<1.5) { float w=LB_DEEP*clamp((LB_HALF+LB_TAPER-ld)/LB_TAPER,0.0,1.0); if(w>0.0) { arm=max(arm,coverage(xo,ho,-1.0,w));
        float el=left?coverage(off,ho,e1-.2-W,e1-.2+W):coverage(off,ho,e0+.2-W,e0+.2+W); white-=el*(1.0-planDash(s,hl,3.0,1.5)); white+=coverage(xo,ho,w-.32,w-.2)*step(.5,w); } }
    else { float fl=.9*max(0.0,3.0-xo),door=coverage(abs(ld-FU_DOOR),hl,-1.0,FU_W+fl)*coverage(xo,ho,-1.0,FU_NEAR+.1),lot=coverage(xo,ho,FU_NEAR,FU_DEEP)*coverage(ld,hl,-1.0,FU_HALF); arm=max(arm,max(door,lot));
        float el=left?coverage(off,ho,e1-.2-W,e1-.2+W):coverage(off,ho,e0+.2-W,e0+.2+W); white-=el*coverage(abs(ld-FU_DOOR),hl,-1.0,FU_W+2.0); } }
  if(turnK>.5) { vec2 ra=p.xy-turnA.xy,rb=p.xy-turnB.xy; float ua=dot(ra,turnA.zw),oa=dot(ra,vec2(-turnA.w,turnA.z)),ub=dot(rb,turnB.zw),ob=dot(rb,vec2(-turnB.w,turnB.z)),R=TURN_R;
    if(ua>-30.0&&ub<30.0) {
      float ca=abs(dot(turnA.zw,T)),sa=sqrt(max(0.0,1.0-ca*ca)),hau=ca*hl+sa*ho+1e-4,hao=sa*hl+ca*ho+1e-4,cb=abs(dot(turnB.zw,T)),sb=sqrt(max(0.0,1.0-cb*cb)),hbu=cb*hl+sb*ho+1e-4,hbo=sb*hl+cb*ho+1e-4;
      bool endA=turnK>1.5&&turnK<2.5,endB=turnK<1.5;
      float pa=coverage(oa,hao,turnEA.x-turnSh.x,turnEA.w+turnSh.x)*(endA?step(ua,R):1.0),pb=coverage(ob,hbo,turnEB.x-turnSh.z,turnEB.w+turnSh.z)*(endB?step(-R,ub):1.0);
      arm=max(arm,max(pa,pb)); white=0.0; yellow=0.0;
      /* how far outside each road's own width this point is (negative = on it) */
      float xa=max(turnEA.x-turnSh.x-oa,oa-turnEA.w-turnSh.x),xb=max(turnEB.x-turnSh.z-ob,ob-turnEB.w-turnSh.z); bool mainB=endA; float w1=0.0,y1=0.0;
      if(!mainB) {   /* the old road is the through road: its lines run on, broken only at the mouths; the new road's stop at a give-way line */
        vec2 k=vec2(1.0); if(xb<1.0) { if(!endB) k=vec2(0.0); else if(turnB.w*turnA.z-turnB.z*turnA.w>0.0) k.y=0.0; else k.x=0.0; }
        if(pa>0.0) { turnLines(ua,oa,hau,hao,turnEA,turnSh.y,k,w1,y1); w1*=pa; y1*=pa; }
        if(xa>.3&&pb>0.0) { turnLines(ub,ob,hbu,hbo,turnEB,turnSh.w,vec2(1.0),w1,y1); bool far=(ub+R)>0.0; float gl=coverage(xa,hbu,.6,1.0)*step(.45,fract(ob*1.4)); w1+=gl*(far?step(turnEB.z,ob)*step(ob,turnEB.w-.3):step(turnEB.x+.3,ob)*step(ob,turnEB.y)); }
      } else {
        vec2 k=vec2(1.0); if(xa<1.0) { if(turnB.z*turnA.w-turnB.w*turnA.z>0.0) k.x=0.0; else k.y=0.0; }
        if(pb>0.0) { turnLines(ub,ob,hbu,hbo,turnEB,turnSh.w,k,w1,y1); w1*=pb; y1*=pb; }
        if(xb>.3&&pa>0.0) { turnLines(ua,oa,hau,hao,turnEA,turnSh.y,vec2(1.0),w1,y1); w1+=coverage(xb,hau,.6,1.0)*step(.45,fract(oa*1.4))*step(turnEA.x+.3,oa)*step(oa,turnEA.y); }
      }
      white=w1; yellow=y1; } }
  white=clamp(white,0.0,1.0); yellow=clamp(yellow,0.0,1.0-white);
  if(roadC.y>.02&&white+yellow>0.0) { float F=mod(S0,96.0),k=mix(-.08,.47,roadC.y),q=.65*tdVN(vec2(F/.5,off/.08))+.35*tdVN(vec2(F/.15+17.0,off/.03+17.0)),wc=mix(smoothstep(k-.07,k+.07,q),1.0-smoothstep(.2,.8,k),smoothstep(.15,.6,hl))*(1.0-.3*roadC.y); white*=wc; yellow*=wc; }   /* how worn this stretch's paint is (RF.RoadPlan.upkeep). F stays short: the noise's hash runs out of digits past a few hundred metres */
#ifdef MARKFADE
  { float mc=markCover(S0,off,hl); white*=mc; yellow*=mc; }
#endif
  if(paintMode>1.5) { if(white+yellow<.004) discard; tone=planTex(mod(S0,1600.0),off,hl,roadC.x,tilt); } else if(paintMode>.5) { white=0.0; yellow=0.0; }   /* SHARP LINES: 1 = the picture without its paint, 2 = only the paint, as the difference from the asphalt under it */
  vec3 nr=normalize(n-vec3(T*tilt.x+vec2(-T.y,T.x)*tilt.y,0.0));
  /* LAYERS (12-26): each surface under this pixel is noted here (weight, normal, material) and all are lit by the one shade() call at the end. shade() is copied in at every place it is written: at 11 places an Nvidia driver took 22 s to build this shader, at one place 8 s. */
  vec3 LW[6],LN[6]; int LI[6]; for(int i=0;i<6;i++) { LW[i]=vec3(0.0); LN[i]=nr; LI[i]=-1; }
  if(white>0.0) { LW[0]=vec3(white); LI[0]=5; } if(yellow>0.0) { LW[1]=vec3(yellow); LI[1]=6; } rest-=white+yellow;
  if(paintMode>1.5) { LW[2]=vec3(-(white+yellow)*tone); LI[2]=roadId; }
  else if(rest>0.0) {
    bool res=style==4; float paved=res?coverage(off,ho,e0-sh,eO+.4)+coverage(off,ho,eT-.4,e1+sh):coverage(off,ho,e0-sh,e1+sh); paved=max(paved,arm);
    if(paved>0.0) { LW[2]=vec3(rest*paved*tone); LI[2]=roadId; }
    if(res) { float m=coverage(off,ho,eO+.4,eT-.4); if(m>0.0) { LW[3]=vec3(rest*m*(.7+.6*tdVN(vec2(mod(S0,8000.0)*2.1,off*2.1)))); LN[3]=n; LI[3]=int(verge.y); } }
    float vR=town?sh+2.6:max(sh+.3,vergeWidth),ga=coverage(off,ho,e0-vR,e0-sh)+coverage(off,ho,e1+sh,e1+vR); ga*=1.0-arm; if(ga>0.0) { LN[4]=n; LI[4]=town?4:int(verge.x); LW[4]=vec3(rest*ga*(town?1.0-.35*max(coverage(off,ho,e0-sh-.14,e0-sh-.10)+coverage(off,ho,e1+sh+.10,e1+sh+.14),planDash(s,hl,1.5,.03)):.8+.4*tdVN(vec2(mod(S0,8000.0)*5.0,off*5.0)))); }   /* in town a paved walk with a kerb line and slab joints */
    float ou=coverage(off,ho,-1e9,e0-vR)+coverage(off,ho,e1+vR,1e9); ou*=1.0-arm;
    if(ou>0.0) { float d=max(e0-off,off-e1)-2.2,k=abs(roadB.z),sd=sign(roadB.z)*sign(off-lane*.5),from=k<1.5?5.5:10.5,to=k<1.5?11.0:1e3;
      bool water=k>3.5?d>2.6:(k>.5&&sd>0.0&&d>from+.8*sin(S0*.21)&&d<to+.8*sin(S0*.17));
      if(water) { float wa; vec2 wv=waterSlope(vec2(S0,off),length(p-eye),max(v.z,.02),wa); vec3 wn=normalize(vec3(-wv.x*T.x+wv.y*T.y,-wv.x*T.y-wv.y*T.x,1.0)); float up=max(dot(wn,v),0.0),fr=.02+.98*pow(1.0-up,5.0);   /* still water: a dim body colour, and the sky mirrored by the Fresnel law (12-23; before, flat bright blue) */
        LW[5]=vec3(rest*ou*.6*(1.0-fr)); LN[5]=wn; LI[5]=WATER_ID; r+=rest*ou*(fr*vec3(ambient*0.012*(1.0+0.8*max(0.0,1.0-up*8.0)))*vec3(.94,.98,1.05)); }
      else { LW[5]=rest*ou*tdOuter(p,n,v,s,off,-1e6,hl,LN[5]); LI[5]=20; } }
  }
  for(int i=0;i<6;i++) { if(LI[i]<0) continue;
#ifdef WETPATCH
    if(i==2) wpSet(S0,off);
#endif
    vec3 q=shade(p,LN[i],v,LI[i]); if(LI[i]==WATER_ID) q=mix(vec3(dot(q,vec3(.2126,.7152,.0722))),q,.45); r+=LW[i]*q;
#ifdef WETPATCH
    if(i==2) { wpOn=false; wpK=1.0; wpA=1.0; }
#endif
  }
  if(paintMode>1.5) return r;
  `.split('LB_DEEP').join(F(st.layby.deep)).split('LB_HALF').join(F(st.layby.half)).split('LB_TAPER').join(F(st.layby.taper)).split('FU_DOOR').join(F(st.fuel.door)).split('FU_W').join(F(st.fuel.width)).split('FU_NEAR').join(F(st.fuel.near)).split('FU_DEEP').join(F(st.fuel.deep)).split('FU_HALF').join(F(st.fuel.half)).split('TURN_R').join(F(globalThis.RF.RoadPlan.TURN.R)).split('WATER_ID').join(String(globalThis.RF.Drive.MAT_KEYS.indexOf('water'))).split('iWater').join('0.0');
  let t = b.slice(0, m) + road + rep(b.slice(j), 'if(grain>0.0 && off>', 'if(false && off>')   /* the shared grain (three sine waves) reads as knitting; this road has its own */;
  // LAYERS: here tdOuter gives the ground's tint and the normal to light it with; surface() lights it. This road has no overlook pull-offs (e0 = -1e6) and no marks table (drive-touge.js sends none).
  t = rep(t, 'vec3 tdOuter(vec3 p,vec3 n,vec3 v,float s,float off,float e0,float hl){', 'vec3 tdOuter(vec3 p,vec3 n,vec3 v,float s,float off,float e0,float hl,out vec3 nb){');
  t = rep(t, 'return shade(p,n,v,int(verge.x))*(.88+.24*c2);', '{ nb=n; return vec3(0.0); }'); t = rep(t, 'vec3 nb=normalize(n+', 'nb=normalize(n+'); t = rep(t, 'vec3 lit=shade(p,nb,v,20);', 'vec3 lit=vec3(1.0);');
  t = rep(t, 'vec3 surface(vec3 p,vec3 v,float t,float sinB) {', head + 'vec3 surface(vec3 p,vec3 v,float t,float sinB) {');
  return t;
}
const rcVec = (kind, i) => 'vec4(' + globalThis.RF.RoadGround.SURFACE[kind].slice(i, i + 4).map((v) => v.toFixed(3)).join(',') + ')';
export const CREST_OFF_MAX = 80, CREST_SIZE = 1024;
// The detailed pass ground past its 191 rows at 2 m (12-26: the hill's cut end at 560 m, a car on the upper leg past the end of the ground): FAR_ROWS more at FAR_STEP m, on fixed stations, to ~700 m ahead.
const NEAR_ROWS = 191, FAR_ROWS = 45, FAR_STEP = 8;
export const farStation = (start, i) => i < NEAR_ROWS ? start + i * 2 : (Math.floor((start + (NEAR_ROWS - 1) * 2) / FAR_STEP) + 1 + i - NEAR_ROWS) * FAR_STEP;
const TD_COLS = 29;   // PROTOTYPE terrainDetail: the ribbon's columns per row (RF.Touge.tdColumns: 2 x (5 knot pairs + edge pair) + far ends + 3 road columns)
export function surface(u) {
  for (const k of ['turnA', 'turnB', 'turnEA', 'turnEB', 'turnSh']) if (!u[k]) u[k] = { value: new T.Vector4() }; if (!u.turnK) u.turnK = { value: 0 };   // the endless road's corner (planBody)
  const geometry = new T.BufferGeometry(), scene = new T.Scene(), camera = new T.Camera();
  const prefix = ground.slice(0, ground.indexOf('vec4 roadFrame'));
  let body = ground.slice(ground.indexOf('uniform sampler2D marks;'), ground.indexOf('void main()'));   // B14: starts at the `marks` declaration (just before surface())
  body = rep(rep(body, 'vec4 f=roadFrame(p.xy);', 'vec4 f=roadUV;', true), 'n=vec3(0,0,1);', 'n=normalize(roadNormal);', true);
  // ROADCHAR on the mountain pass: worn asphalt, two lanes (the endless road gets its values on its points, planBody)
  const passChar = (b) => rep(b, 'for(int i=0;i<128;i++) { if(i>=nMark)', '\n#ifdef ROADCHAR\n  if(off>-lane*.5-.4 && off<1.5*lane+.4) rcSet(mod(s+distance,3200.0),(fract(off/lane+.5)-.5)*lane,1.0,ho,RC_WORN_A,RC_WORN_B);\n#endif\n  for(int i=0;i<128;i++) { if(i>=nMark)')
    .split('RC_WORN_A').join(rcVec('worn', 0)).split('RC_WORN_B').join(rcVec('worn', 4));
  const bodyTD = passChar(tdBody(body));   // PROTOTYPE terrainDetail (12-03): the outer ground's material by slope; built from the text before the plain variant's next edit
  body = rep(body, 'int(verge.y)', 'off>1.5*lane+2.2 ? 20 : int(verge.y)', true); body = passChar(body);
  const tail = `
void main() { vec3 v=normalize(eye-worldPoint); float t=length(eye-worldPoint);
 vec3 c=surface(worldPoint,v,t,max(.003,dot(v,normalize(roadNormal))));
 if(sigma>0.0){float T=exp(-sigma*t); c=c*T+ambient*0.012*(1.0+0.8*max(0.0,1.0-abs(v.z)*8.0))*(1.0-T);}
 if(scatterSteps>0) c+=inScatter(-v,t<5000.0?t:1e20,scatterJitter());   // TOUGE-AIR-RIBBON: the air beam on the road, direct or table lookup at the surface distance t, as the flat ground main (the pass beam pattern is patched by passShader)
 if(haloOn>0) c+=haloScatter(t<5000.0?t:1e20);   // TOUGE-ELEV B2: the traffic halo, read at the ribbon's surface distance (as the ground does)
 gl_FragColor=vec4(c,1);
 gl_FragDepth=min(.99999,t/5000.0); }
`;
  const fragment = prefix + 'varying vec3 worldPoint, roadNormal; varying vec4 roadUV;\n' + body + tail;
  const vertex = `uniform vec3 eye; uniform float tanH; uniform vec2 size; uniform mat3 carFromWorld;
 attribute vec4 routeUV; varying vec3 worldPoint, roadNormal; varying vec4 roadUV;
 void main(){worldPoint=position;roadNormal=normal;roadUV=routeUV;vec3 q=carFromWorld*(position-eye);
 gl_Position=vec4(-q.y/tanH,q.z/(tanH*size.y/size.x),0,q.x);}`;
  const material = new T.ShaderMaterial({ uniforms: u, vertexShader: vertex, fragmentShader: fragment, side: T.DoubleSide, depthTest: true, depthWrite: true });
  material.userData.fragPlain = fragment; material.userData.fragDetail = prefix + 'varying vec3 worldPoint, roadNormal; varying vec4 roadUV;\n' + bodyTD + tail;   // drive-three.js swaps the base text on the route's terrainDetail flag
  const PV = 'varying vec4 roadA, roadB, roadC;\n#ifdef ROADCHAR\nvarying vec4 roadD, roadE;\n#endif\n';
  material.userData.fragRoad = () => 'vec3 geoN;\n' + prefix + 'varying vec3 worldPoint, roadNormal; varying vec4 roadUV;\n' + PV + planBody(rep(rep(ground.slice(ground.indexOf('uniform sampler2D marks;'), ground.indexOf('void main()')), 'vec4 f=roadFrame(p.xy);', 'vec4 f=roadUV;', true), 'n=vec3(0,0,1);', 'n=normalize(roadNormal);', true)) + rep(tail, ' if(sigma>0.0){float T=exp(-sigma*t); c=c*T', ' if(paintMode>1.5){gl_FragColor=vec4(c*exp(-sigma*t),1);gl_FragDepth=min(.99999,t/5000.0)-1e-5;return;}   // SHARP LINES: no air here, the picture already has it\n if(sigma>0.0){float T=exp(-sigma*t); c=c*T');   // the endless road, built only when it is first used
  material.userData.vertexRoad = 'attribute vec4 secA, secB, secC;\n#ifdef ROADCHAR\nattribute vec4 secD, secE;\n#endif\n' + PV + rep(vertex, 'void main(){', 'void main(){roadA=secA;roadB=secB;roadC=secC;\n#ifdef ROADCHAR\nroadD=secD;roadE=secE;\n#endif\n');
  // PT depthZ: the lit material's vertex text with a real depth (t/5000 at each vertex, as gl_FragDepth wrote per pixel); drive-three.js shading() swaps it in
  material.userData.vertexBase = vertex; material.userData.vertexZ = rep(vertex, 'gl_Position=vec4(-q.y/tanH,q.z/(tanH*size.y/size.x),0,q.x);', 'gl_Position=vec4(-q.y/tanH,q.z/(tanH*size.y/size.x),(2.0*min(.99999,length(position-eye)/5000.0)-1.0)*q.x,q.x);');
  const shadowMaterial = new T.ShaderMaterial({uniforms:u,vertexShader:vertex,fragmentShader:'uniform vec3 eye;varying vec3 worldPoint;void main(){gl_FragDepth=min(.99999,length(worldPoint-eye)/5000.0);gl_FragColor=vec4(0);}',side:T.DoubleSide});
  const shadowScene = new T.Scene(), shadowMesh = new T.Mesh(geometry,shadowMaterial);shadowMesh.frustumCulled=false;shadowScene.add(shadowMesh);
  const shadows = Array.from({length:2},()=>new T.WebGLRenderTarget(2048,1024,{depthTexture:new T.DepthTexture(1024,512,T.FloatType),depthBuffer:true}));
  const mesh = new T.Mesh(geometry, material); mesh.frustumCulled = false; scene.add(mesh);
  // TOUGE-SKY-VEIL: the sky gets the same halo veil as the far ground. haloScatter(1e20) saturates at 120 m and reads only gl_FragCoord, so no view ray is needed.
  // The sky fragment reuses the ground prefix (ambient, tanH, size, screen and the halo tables are declared there); halo off = the old ambient-only colour.
  // REVIEW B4: the sky also gets our own air beam (direct or table lookup, saturating at S_MAX like the flat sky), or lit cliffs and trees stand out against a black sky in haze.
  // worldFromCar is declared by passShader, which drive-three.js applies to this material (shading(..., mountain = true)) along with the table text.
  const skyFragment = prefix + 'void main(){vec3 ray=worldFromCar*normalize(vec3(1,-screen.x*tanH,screen.y*tanH*size.y/size.x));vec3 c=vec3(ambient*.012*(1.0+.8*max(0.0,1.0-abs(ray.z)*8.0)));if(scatterSteps>0) c+=inScatter(ray,1e20,scatterJitter());if(haloOn>0) c+=haloScatter(1e20);gl_FragColor=vec4(c,1);}';
  const skyMaterial = new T.ShaderMaterial({ uniforms: u, vertexShader: 'varying vec2 screen;void main(){screen=position.xy;gl_Position=vec4(position.xy,.999999,1);}', fragmentShader: skyFragment, depthTest: false, depthWrite: false });
  const sky = new T.Mesh(new T.PlaneGeometry(2,2), skyMaterial); sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);
  const skyLast = (on) => { if (skyMaterial.depthTest !== on) { skyMaterial.depthTest = on; sky.renderOrder = on ? 1 : -1; } };   // NIGHT SKY: drawn after the road and only where nothing covers it (the detailed sky costs more per pixel)
  const stat={ms:0,runs:0,skips:0};   // BRIEF J: shadow-pass counters (timing hook + skip count), read by shadowStats()
  // E2 crest occlusion: a top-down orthographic height map of the ribbon (world xy -> z of the NEAREST leg), a float red target. Rendered only when asked (option crestOcclusion on), and only when the ribbon's
  // stored values moved since the last render (geomVer, as the lamp shadow maps). The depth test keeps the surface whose own centre line is nearest (|off| is written as depth), the rule A.frame uses on the CPU
  // (drive-touge.js blocked()), so at a hairpin each leg's 25-70 m terrain band no longer stamps its height over the other leg's road (it held 41-45 m over a 0-2 m road, 10-28 probe).
  const crest={tq:[],rt:null,scene:null,mat:null,ver:-1,box:new T.Vector4(),z:new T.Vector2(),runs:0,skips:0,ms:0};
  // RC (ribbonCache, default off): the old loop rebuilds all 191x11 ribbon points every frame, because each is measured from the car and the
  // car moves. The route is exact arcs and the height is terrain minus the car's height, so a row built at one car position is the same row,
  // moved and turned, at any other. So: keep each row (by station) in an "anchor" frame = the car's frame at distance dA, build only the rows
  // that scroll in (about one per 2 m driven), and move every row into the car's frame per frame (a 2D rotate + shift, z shift; no route calls).
  // Canary: each frame two rows (the one at the car, and one more in rotation) are rebuilt fresh and compared; any mismatch over 1 cm (or a
  // normal off by 1e-3) throws the cache away, so a scene, lane or route change can't leave stale rows. Re-anchors every 100 m.
  // Counters: globalThis.SL_RIBBON {built, resets, reanchors, maxErr}.
  let rc=null; const RC=globalThis.SL_RIBBON={built:0,resets:0,reanchors:0,maxErr:0,frames:0};
  function rowFresh(A,dist,station,cols,offsets){   // the old loop's math for one row, in the car's frame
    if(typeof offsets==='function')offsets=offsets(station);   // PROTOTYPE terrainDetail: columns per station
    const s=station-dist,tile=globalThis.RF.Touge.tile(0,Math.floor(station/200)),u=station-tile.s0,t=A.at(s).t,p=new Float64Array(cols*3),n=new Float64Array(cols*3),off=new Float64Array(cols);
    const fade=Math.max(0,Math.min(1,(u-15)/35,(185-u)/35)),limit=tile.turn?1e9:tile.curvature ? 70*(1-fade)+.7/Math.abs(tile.curvature)*fade : 75;
    for(let j=0;j<cols;j++){const o=tile.curvature>0?Math.min(offsets[j],limit):tile.curvature<0?Math.max(offsets[j],-limit):offsets[j],q=A.surface(s,o);p.set(q.p,j*3);n.set(q.normal,j*3);off[j]=o;}
    if(A.terrainDetail&&!A.ground)for(const [sd,j] of [[-1,0],[1,cols-1]])if(globalThis.RF.Touge.tdReach(station,sd)<75)p[j*3+2]-=14;   // a bank cut short where another leg's begins: its outermost column hangs down, closing the seam
    return {p,n,t:[t[0],t[1]],off};
  }
  // frame maps: F = the anchor origin seen from the car (o = position, c/sn = its heading, z = its height). anchor->car and back.
  const toCar=(F,r)=>{const P=r.p,N=r.n,p=new Float64Array(P.length),n=new Float64Array(N.length);
    for(let k=0;k<P.length;k+=3){const x=P[k],y=P[k+1];p[k]=F.o[0]+x*F.c-y*F.sn;p[k+1]=F.o[1]+x*F.sn+y*F.c;p[k+2]=P[k+2]+F.z;const a=N[k],b=N[k+1];n[k]=a*F.c-b*F.sn;n[k+1]=a*F.sn+b*F.c;n[k+2]=N[k+2];}
    return {p,n,t:[r.t[0]*F.c-r.t[1]*F.sn,r.t[0]*F.sn+r.t[1]*F.c],off:r.off};};
  const toAnchor=(F,r)=>{const P=r.p,N=r.n,p=new Float64Array(P.length),n=new Float64Array(N.length);
    for(let k=0;k<P.length;k+=3){const x=P[k]-F.o[0],y=P[k+1]-F.o[1];p[k]=x*F.c+y*F.sn;p[k+1]=-x*F.sn+y*F.c;p[k+2]=P[k+2]-F.z;const a=N[k],b=N[k+1];n[k]=a*F.c+b*F.sn;n[k+1]=-a*F.sn+b*F.c;n[k+2]=N[k+2];}
    return {p,n,t:[r.t[0]*F.c+r.t[1]*F.sn,-r.t[0]*F.sn+r.t[1]*F.c],off:r.off};};
  const rowErr=(a,b)=>{let e=0;for(let k=0;k<a.p.length;k++)e=Math.max(e,Math.abs(a.p[k]-b.p[k]),100*Math.abs(a.n[k]-b.n[k]));return e;};   // metres; a normal error of 1e-3 counts as 0.1 m
  function cachedRows(A,dist,start,rows,cols,offsets,pos,normals,uv,put,tag=''){
    const stationOf=(i)=>farStation(start,i),want=rows>NEAR_ROWS?new Set(Array.from({length:rows},(_,i)=>stationOf(i))):null;
    RC.frames++;
    const key=A.lane+'|'+(typeof offsets==='function'?'terrainDetail':offsets.join(','))+'|'+!!A.touge+'|'+!!A.heightFn+tag;
    if(rc&&(rc.key!==key||Math.abs(dist-rc.dA)>150)){rc=null;RC.resets++;}
    const frameOf=()=>{const q=A.at(rc.dA-dist);return {o:q.p,c:q.t[0],sn:q.t[1],z:A.height(rc.dA-dist,0)};};
    if(!rc)rc={key,dA:dist,rows:new Map(),turn:0};
    let F=frameOf();
    if(Math.abs(dist-rc.dA)>100){const m=new Map();for(const [st,r] of rc.rows)m.set(st,toCar(F,r));rc.rows=m;rc.dA=dist;F=frameOf();if(F.z)for(const [st,r] of m)m.set(st,toAnchor(F,r));RC.reanchors++;}   // re-anchor: rows into today's frame (F.z: the suspension's lift, which is not part of a stored row)
    for(const st of rc.rows.keys())if(want?!want.has(st):st<start||st>start+2*(rows-1))rc.rows.delete(st);
    const check=(st)=>{const r=rc.rows.get(st);if(!r)return true;const e=rowErr(toCar(F,r),rowFresh(A,dist,st,cols,offsets));RC.maxErr=Math.max(RC.maxErr,e);return e<=.01;};
    const near=start+2*Math.round((dist-start)/2),other=stationOf(rc.turn++%rows);
    if(!check(near)||!check(other)){rc={key,dA:dist,rows:new Map(),turn:0};RC.resets++;F=frameOf();}
    for(let i=0;i<rows;i++){
      const st=stationOf(i);let r=rc.rows.get(st),car;
      if(!r){car=rowFresh(A,dist,st,cols,offsets);rc.rows.set(st,toAnchor(F,car));RC.built++;}else car=toCar(F,r);
      const s=st-dist;
      for(let j=0;j<cols;j++){const k=i*cols+j;put(pos,k*3,car.p.subarray(j*3,j*3+3),3);put(normals,k*3,car.n.subarray(j*3,j*3+3),3);put(uv,k*4,[s,car.off[j],car.t[0],car.t[1]],4);}
    }
  }
  // PROTOTYPE terrainDetail: the rows as the plain loop, but each row takes its columns from RF.Touge.tdColumns at its own station (a crease pair round every
  // knot of the hillside profiles, which drift along the road), with the same inside-of-curve clamp. Always through the row cache (cachedRows, with its canary): 29 columns built fresh every frame cost ~4 ms of JS on the Mac.
  function updateDetail(A,dist){
    const lane=A.lane,start=Math.floor((dist-35)/2)*2,rows=NEAR_ROWS+FAR_ROWS,cols=TD_COLS,count=rows*cols;
    if(!geometry.attributes.position){
      geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage));
      geometry.setAttribute('normal',new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage));
      geometry.setAttribute('routeUV',new T.BufferAttribute(new Float32Array(count*4),4).setUsage(T.DynamicDrawUsage));
      const idx=[];for(let i=0;i<rows-1;i++)for(let j=0;j<cols-1;j++){const a=i*cols+j,b=a+cols;idx.push(a,b,a+1,a+1,b,b+1);}geometry.setIndex(idx);
    }
    const pos=geometry.attributes.position.array,normals=geometry.attributes.normal.array,uv=geometry.attributes.routeUV.array;let changed=false;
    const put=(arr,at,src,n)=>{for(let c=0;c<n;c++){const v=Math.fround(src[c]);if(arr[at+c]!==v){arr[at+c]=v;changed=true;}}};
    cachedRows(A,dist,start,rows,cols,(station)=>globalThis.RF.Touge.tdColumns(station,lane),pos,normals,uv,put);
    if(changed){geomVer++;for(const key of ['position','normal','routeUV'])geometry.attributes[key].needsUpdate=true;}
  }
  // The endless road: rows as above, each with its own columns (drive-road-ground.js) and the road's shape at that station on every point. Always through the row cache.
  function updateRoad(A,dist){
    const RG=globalThis.RF.RoadGround,cr=RG.corner(A.ground.plan,A,dist,A.lane),LN=globalThis.RF.RoadGround.LINES,eu0=A.euLines?10:0; u.turnK.value=cr?{ahead:1,end:2,cross:3}[cr.kind]:0;
    if(cr){for(const [q,P,E] of [[cr.a,u.turnA,u.turnEA],[cr.b,u.turnB,u.turnEB]]){P.value.set(q.p[0],q.p[1],q.t[0],q.t[1]);E.value.set(q.e.right,q.e.oursL,q.e.theirsR,q.e.left);}u.turnSh.value.set(cr.a.e.shoulder,LN[cr.a.e.lines]+eu0,cr.b.e.shoulder,LN[cr.b.e.lines]+eu0);}
    const G=A.ground,start=Math.floor((dist-35)/2)*2,rows=191,cols=G.cols,count=rows*cols;
    if(!geometry.attributes.position){
      for(const [k,n] of [['position',3],['normal',3],['routeUV',4],['secA',4],['secB',4],['secC',4],['secD',4],['secE',4]])geometry.setAttribute(k,new T.BufferAttribute(new Float32Array(count*n),n).setUsage(T.DynamicDrawUsage));
      const idx=[];for(let i=0;i<rows-1;i++)for(let j=0;j<cols-1;j++){const a=i*cols+j,b=a+cols;idx.push(a,b,a+1,a+1,b,b+1);}geometry.setIndex(idx);
    }
    const at=geometry.attributes,pos=at.position.array,normals=at.normal.array,uv=at.routeUV.array;let changed=false;
    const put=(arr,i,src,n)=>{for(let c=0;c<n;c++){const v=Math.fround(src[c]);if(arr[i+c]!==v){arr[i+c]=v;changed=true;}}};
    cachedRows(A,dist,start,rows,cols,G.columns,pos,normals,uv,put,'road'+G.plan.seed);
    const a=at.secA.array,b=at.secB.array,c=at.secC.array;
    for(let i=0;i<rows;i++){const S=start+i*2,[x,y]=G.attrs(S),eu=(A.euLines?10:0)+(G.town(S)?20:0),q=[y[0]+eu,y[1],y[2],y[3]],ro=[G.row(S).sec.rough,globalThis.RF.RoadPlan.upkeep(G.plan,S,!!A.euLines).wear,...G.site(S)];for(let j=0;j<cols;j++){const k=i*cols+j;put(a,k*4,x,4);put(b,k*4,q,4);put(c,k*4,ro,4);}}
    if(charOn){const d=at.secD.array,e=at.secE.array;for(let i=0;i<rows;i++){const q=G.surfaceAt(start+i*2),A4=q.slice(0,4),B4=q.slice(4);for(let j=0;j<cols;j++){const k=i*cols+j;put(d,k*4,A4,4);put(e,k*4,B4,4);}}}   // ROADCHAR
    if(changed){geomVer++;for(const k in at)at[k].needsUpdate=true;}
  }
  let charOn=false;
  let geomVer=0, shKey=null;   // BRIEF J: geomVer moves when update() changes a stored ribbon value; shKey = the inputs of the last shadow render
  // SHARP LINES (option sharpReflectors, 12-25, Anya: lane markings should stay clean in a 480 or 360 picture). The endless road's paint leaves the picture (paintMode 1) and
  // is added at canvas resolution (2) as its difference from the asphalt under it, so the fog and lamp glow already in the picture count once. Depth: the objects' from the
  // picture (30 cm + 1% slack), then the road's own at canvas resolution; no extra texture in the road shader (iPhones allow 16).
  let paint=null;
  const paintDraw=(renderer,out,objDepth)=>{
    if(!paint){const scene=new T.Scene(),mat=new T.ShaderMaterial({uniforms:{d:{value:null}},vertexShader:'varying vec2 q;void main(){q=position.xy*.5+.5;gl_Position=vec4(position.xy,0,1);}',fragmentShader:'uniform sampler2D d;varying vec2 q;void main(){float z=texture2D(d,q).r;gl_FragDepth=min(1.0,z*1.01+.00006);gl_FragColor=vec4(0);}',depthFunc:T.AlwaysDepth,colorWrite:false}),m=new T.Mesh(new T.PlaneGeometry(2,2),mat);m.frustumCulled=false;scene.add(m);
      const lines=new T.Scene(),l=new T.Mesh(geometry,material);l.frustumCulled=false;lines.add(l);paint={scene,mat,m,lines};}
    paint.mat.uniforms.d.value=objDepth;const ac=renderer.autoClear;renderer.autoClear=false;renderer.setRenderTarget(out);renderer.clear(false,true,false);renderer.render(paint.scene,camera);
    shadowMaterial.colorWrite=false;renderer.render(shadowScene,camera);shadowMaterial.colorWrite=true;
    const k={transparent:material.transparent,blending:material.blending,blendSrc:material.blendSrc,blendDst:material.blendDst};
    Object.assign(material,{transparent:true,blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor});u.paintMode.value=2;
    try{renderer.render(paint.lines,camera);}finally{Object.assign(material,k);u.paintMode.value=0;renderer.autoClear=ac;}
  };
  return { forget(){shKey=null;crest.ver=-1;},   // GATE (drive-three.js): draw the shadow maps and the height map again
    scene, camera, material, skyMaterial, skyLast, geometry, paintDraw, get geomVer(){return geomVer;}, set roadChar(on){charOn=!!on;}, shadowStats(){return {...stat};},   // SM: the ribbon and its version (drive-three-shadowmaps.js renders it per car)
    shadows(renderer){
      // BRIEF J: the depth maps read only the lamp eyes (u.lamp, nLamp), carFromWorld and the ribbon position (eye, tanH, size are set here).
      // Same inputs as the last render = the maps already hold that depth, so the two renders are skipped. The texture assignments stay unconditional.
      const L=u.lamp.value, cfw=u.carFromWorld.value.elements, key=[geomVer,u.nLamp.value,...L.flatMap(q=>[q.x,q.y,q.z]),...cfw].join(',');
      if(key===shKey){stat.skips++;u.passShadow0.value=shadows[0].depthTexture;u.passShadow1.value=shadows[1].depthTexture;return;}
      // BRIEF J (timing hook, test only): SL_SHADOW_TIMING makes the call wall-timed (finish-synced); off = no cost. stat.ms/runs read by shadowStats().
      const timing=!!globalThis.SL_SHADOW_TIMING; if(timing) renderer.getContext().finish(); const t0=timing?performance.now():0;
      const eye=u.eye.value.clone(),size=u.size.value.clone(),tan=u.tanH.value;
      u.size.value.set(2048,1024);u.tanH.value=1.2;
      for(let i=0;i<2;i++){u.eye.value.copy(u.lamp.value[Math.min(i,u.nLamp.value-1)]);renderer.setRenderTarget(shadows[i]);renderer.render(shadowScene,camera);}
      u.eye.value.copy(eye);u.size.value.copy(size);u.tanH.value=tan;
      u.passShadow0.value=shadows[0].depthTexture;u.passShadow1.value=shadows[1].depthTexture;
      shKey=key; stat.runs++; if(timing){renderer.getContext().finish(); stat.ms+=performance.now()-t0;}
    },
    heightMap(renderer){
      if(!geometry.attributes.position)return null;
      if(!crest.rt){
        crest.rt=new T.WebGLRenderTarget(CREST_SIZE,CREST_SIZE,{type:T.FloatType,format:T.RedFormat,depthBuffer:true,minFilter:T.NearestFilter,magFilter:T.NearestFilter});
        crest.mat=new T.ShaderMaterial({uniforms:{cBox:{value:crest.box},cZ:{value:crest.z}},side:T.DoubleSide,depthTest:true,depthWrite:true,
          vertexShader:'attribute vec4 routeUV; uniform vec4 cBox; varying float vZ, vOff; void main(){ vZ=position.z; vOff=routeUV.y; gl_Position=vec4((position.xy-cBox.xy)*cBox.zw*2.0-1.0,0.0,1.0); }',
          fragmentShader:`uniform vec2 cZ; varying float vZ, vOff; void main(){ gl_FragDepth=min(abs(vOff)/${CREST_OFF_MAX.toFixed(1)},0.999); gl_FragColor=vec4(vZ-cZ.x+1.0,0.0,0.0,1.0); }`});
        crest.scene=new T.Scene();const m=new T.Mesh(geometry,crest.mat);m.frustumCulled=false;crest.scene.add(m);
      }
      if(crest.ver!==geomVer){
        const timing=!!globalThis.SL_HALO_TIMING; if(timing)renderer.getContext().finish(); const t0=timing?performance.now():0;
        const a=geometry.attributes.position.array; let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity,z0=Infinity,z1=-Infinity;
        const near=a.length===(NEAR_ROWS+FAR_ROWS)*TD_COLS*3?NEAR_ROWS*TD_COLS*3:a.length;   // the far rows stay out of the box: they would halve the map's detail
        for(let i=0;i<near;i+=3){const x=a[i],y=a[i+1],z=a[i+2];if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;if(z<z0)z0=z;if(z>z1)z1=z;}
        x0-=.5;y0-=.5;x1+=.5;y1+=.5;
        crest.box.set(x0,y0,1/(x1-x0),1/(y1-y0)); crest.z.set(z0,Math.max(z1-z0,1e-3));
        const tqx=globalThis.SL_HALO_TQ?renderer.getContext().getExtension('EXT_disjoint_timer_query_webgl2'):null,g=tqx?renderer.getContext():null; let tq=null;   // test hook: GPU timer query around the height-map render (tqPoll)
        if(tqx&&!g.getQuery(tqx.TIME_ELAPSED_EXT,g.CURRENT_QUERY)){tq=g.createQuery();g.beginQuery(tqx.TIME_ELAPSED_EXT,tq);}
        const cc=renderer.getClearColor(new T.Color()),ca=renderer.getClearAlpha(); renderer.setClearColor(0x000000,0);   // cleared red 0 = no ribbon
        renderer.setRenderTarget(crest.rt); renderer.render(crest.scene,camera); renderer.setRenderTarget(null); renderer.setClearColor(cc,ca);
        if(tq){g.endQuery(tqx.TIME_ELAPSED_EXT);crest.tq.push(tq);}
        crest.ver=geomVer; crest.runs++; if(timing){renderer.readRenderTargetPixels(crest.rt,0,0,1,1,new Uint8Array(4)); crest.ms+=performance.now()-t0;}
      } else crest.skips++;
      return {texture:crest.rt.texture,box:crest.box,z:crest.z};
    },
    // Test hook (inert in production): the height map's z at up to 64 world xy points (null where the map is empty or outside its box), read back through a tiny float render.
    crestProbe(renderer,pts){
      if(!crest.rt||crest.ver<0)return null; const n=Math.min(pts.length,64);
      if(!crest.probe){
        crest.probe={rt:new T.WebGLRenderTarget(64,1,{type:T.FloatType,depthBuffer:false,minFilter:T.NearestFilter,magFilter:T.NearestFilter}),scene:new T.Scene(),cam:new T.Camera(),
          mat:new T.ShaderMaterial({uniforms:{h:{value:null},cBox:{value:crest.box},cZ:{value:crest.z},pp:{value:Array.from({length:64},()=>new T.Vector2())}},depthTest:false,depthWrite:false,vertexShader:'void main(){gl_Position=vec4(position.xy,0.0,1.0);}',
            fragmentShader:`uniform sampler2D h; uniform vec4 cBox; uniform vec2 cZ; uniform vec2 pp[64]; void main(){ vec2 uv=(pp[int(gl_FragCoord.x)]-cBox.xy)*cBox.zw; float z=-1e9;
              if(uv.x>=0.0&&uv.y>=0.0&&uv.x<=1.0&&uv.y<=1.0){float r=texture2D(h,uv).r; if(r>0.5)z=cZ.x+r-1.0;} gl_FragColor=vec4(z,0.0,0.0,1.0); }`})};
        crest.probe.scene.add(new T.Mesh(new T.PlaneGeometry(2,2),crest.probe.mat));
      }
      const P=crest.probe; P.mat.uniforms.h.value=crest.rt.texture; for(let i=0;i<n;i++)P.mat.uniforms.pp.value[i].set(pts[i][0],pts[i][1]);
      renderer.setRenderTarget(P.rt); renderer.render(P.scene,P.cam); const out=new Float32Array(64*4); renderer.readRenderTargetPixels(P.rt,0,0,64,1,out); renderer.setRenderTarget(null);
      return Array.from({length:n},(_,i)=>out[i*4]<-1e8?null:out[i*4]);
    },
    crestTqPoll(renderer){const g=renderer.getContext(),x=g.getExtension('EXT_disjoint_timer_query_webgl2'),out=[];if(!x)return out;const keep=[],dis=g.getParameter(x.GPU_DISJOINT_EXT);for(const q of crest.tq){if(g.getQueryParameter(q,g.QUERY_RESULT_AVAILABLE)){if(!dis)out.push(g.getQueryParameter(q,g.QUERY_RESULT)/1e6);g.deleteQuery(q);}else keep.push(q);}crest.tq=keep;return out;},   // test hook: finished GPU ms of the height-map renders
    // OVD test hook (inert: nothing calls it outside tests/experiments): how many ribbon layers cover each pixel of the last view. The lit pass writes gl_FragDepth and its
    // vertex z is 0, so the GPU cannot reject hidden fragments before shading them: every layer runs the full lighting. Counts with depth test off, +1 per layer (8-bit, max 255).
    overdraw(renderer){
      const w=Math.round(u.size.value.x),h=Math.round(u.size.value.y),rt=new T.WebGLRenderTarget(w,h),prev=renderer.getRenderTarget(),cc=new T.Color(),ca=renderer.getClearAlpha();renderer.getClearColor(cc);
      const m=new T.ShaderMaterial({uniforms:u,vertexShader:vertex,fragmentShader:'void main(){gl_FragColor=vec4(1.0/255.0,0,0,1);}',side:T.DoubleSide,depthTest:false,depthWrite:false,transparent:true,blending:T.CustomBlending,blendEquation:T.AddEquation,blendSrc:T.OneFactor,blendDst:T.OneFactor});
      const sc=new T.Scene(),me=new T.Mesh(geometry,m);me.frustumCulled=false;sc.add(me);
      renderer.setRenderTarget(rt);renderer.setClearColor(0,0);renderer.clear();renderer.render(sc,camera);
      const px=new Uint8Array(w*h*4);renderer.readRenderTargetPixels(rt,0,0,w,h,px);renderer.setRenderTarget(prev);renderer.setClearColor(cc,ca);rt.dispose();m.dispose();
      const hist=new Array(9).fill(0);let cov=0,sum=0,max=0;for(let i=0;i<w*h;i++){const c=px[i*4];if(!c)continue;cov++;sum+=c;if(c>max)max=c;hist[Math.min(c,8)]++;}
      return {w,h,covered:cov/(w*h),meanCovered:cov?sum/cov:0,max,hist};   // hist[k] = pixels with k layers (8 = 8 or more)
    },
    crestStats(){return {runs:crest.runs,skips:crest.skips,ms:crest.ms,box:crest.box.toArray(),z:crest.z.toArray(),size:CREST_SIZE};},
    update(A, dist, cache = false) {
      // PROTOTYPE terrainDetail (12-03): its own column count (TD_COLS), so the buffers are rebuilt whenever the count changes (the option toggled at run time)
      const tdOn=!!A.terrainDetail&&!A.heightFn,want=A.ground?191*A.ground.cols:tdOn?(NEAR_ROWS+FAR_ROWS)*TD_COLS:191*11;
      if(geometry.attributes.position&&geometry.attributes.position.count!==want){geometry.dispose();for(const key of Object.keys(geometry.attributes))geometry.deleteAttribute(key);geometry.setIndex(null);rc=null;geomVer++;}
      if(A.ground)return updateRoad(A,dist);
      if(tdOn)return updateDetail(A,dist);
      const lane=A.lane, offsets=[-75,-18,-lane/2-2.3,-lane/2-2.2,-lane/2,0,1.5*lane,1.5*lane+2.2,1.5*lane+2.3,25,70];
      const start=Math.floor((dist-35)/2)*2, rows=191, cols=offsets.length, count=rows*cols;
      if(!geometry.attributes.position){
        geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage));
        geometry.setAttribute('normal',new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage));
        geometry.setAttribute('routeUV',new T.BufferAttribute(new Float32Array(count*4),4).setUsage(T.DynamicDrawUsage));
        const idx=[];for(let i=0;i<rows-1;i++)for(let j=0;j<cols-1;j++){const a=i*cols+j,b=a+cols;idx.push(a,b,a+1,a+1,b,b+1);}geometry.setIndex(idx);
      }
      const pos=geometry.attributes.position.array,normals=geometry.attributes.normal.array,uv=geometry.attributes.routeUV.array;
      // BRIEF J: the ribbon is rewritten every frame, but its version only moves when a stored value does (exact compare after float32 rounding).
      // shadows() keys its skip on this version, so a still frame reuses the depth maps. Unchanged data = no GPU upload either (same bytes).
      let changed=false;
      const put=(arr,at,src,n)=>{for(let c=0;c<n;c++){const v=Math.fround(src[c]);if(arr[at+c]!==v){arr[at+c]=v;changed=true;}}};
      if(cache){cachedRows(A,dist,start,rows,cols,offsets,pos,normals,uv,put);if(changed){geomVer++;for(const key of ['position','normal','routeUV'])geometry.attributes[key].needsUpdate=true;}return;}   // RC (ribbonCache): see cachedRows
      rc=null;
      for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
        const s=start+i*2-dist,station=s+dist,tile=globalThis.RF.Touge.tile(0,Math.floor(station/200)),u=station-tile.s0;
        const fade=Math.max(0,Math.min(1,(u-15)/35,(185-u)/35)),limit=tile.curvature ? 70*(1-fade)+.7/Math.abs(tile.curvature)*fade : 75;
        const off=tile.curvature>0?Math.min(offsets[j],limit):tile.curvature<0?Math.max(offsets[j],-limit):offsets[j],q=A.surface(s,off),k=i*cols+j,t=A.at(s).t;
        put(pos,k*3,q.p,3);put(normals,k*3,q.normal,3);put(uv,k*4,[s,off,...t],4);
      }
      if(changed){geomVer++;for(const key of ['position','normal','routeUV'])geometry.attributes[key].needsUpdate=true;}
    },
    dispose(){if(paint){paint.mat.dispose();paint.m.geometry.dispose();}if(crest.rt){crest.rt.dispose();crest.mat.dispose();}geometry.dispose();material.dispose();shadowMaterial.dispose();shadows.forEach(q=>q.dispose());sky.geometry.dispose();skyMaterial.dispose();}
  };
}
