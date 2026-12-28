/* Instanced proxy meshes: rasterization bounds the work, analytic hits retain the CPU primitives and subpixel lamps. */
import * as T from '../vendor/three/three.module.min.js';
import { sdf } from './drive-models-glsl.js';
import { modelMeshes, bakeTree, bakeNaturalTrees, bakeUnderCards } from './drive-three-models.js';
import { treeMeshes } from './drive-three-treemesh.js';   // PROTOTYPE meshTrees (proto/mesh-trees)
import { underMeshes } from './drive-three-undermesh.js';
import { railMeshes } from './drive-three-railmesh.js';   // PROTOTYPE meshLamps / meshSigns (proto/mesh-trees 12-02)
import { furnMeshes } from './drive-three-furnmesh.js';
import { buildMeshes } from './drive-three-buildmesh.js';
import { actorMeshes, levelOf } from './drive-three-actormesh.js';   // option meshActors (12-23)
import { rainMeshes } from './drive-three-rain.js';
import { wireMeshes } from './drive-three-wiremesh.js';   // PROTOTYPE meshPowerlines (proto/mesh-trees 12-03)   // PROTOTYPE meshRail (proto/mesh-trees)   // PROTOTYPE meshUnder (proto/mesh-trees)
import { ground } from './drive-three-shaders.js';
import { passShader } from './drive-touge-three.js';
const D = globalThis.RF.Drive;
const objectVertex = `
attribute vec3 aCenter; attribute vec4 aShape, aPose, aBounds, aEmit, aPlane, aTie; attribute vec3 aMat; attribute vec4 aFlags;
flat varying vec3 center; flat varying vec4 shape, pose, emission, planes, ties; flat varying vec3 matInfo; flat varying vec2 flags,lod; flat varying float order;
varying vec2 screen;
void main() { center=aCenter; shape=aShape; pose=aPose; emission=aEmit; planes=aPlane; ties=aTie; matInfo=aMat; flags=aFlags.xy;lod=aFlags.zw; order=aMat.z;
 screen=mix(aBounds.xz,aBounds.yw,position.xy+0.5); gl_Position=vec4(screen,0,1); }
`;
// SHARP REFLECTORS (option sharpReflectors, 12-24, Anya: far reflectors look wrong with a 640-wide picture). A disc smaller than a picture pixel is drawn as a
// pixel-sized spot (and one a few pixels wide as a block) many times brighter than display white, so stretching the picture to the screen turns it into a white square. On, discs under about 4.5 pixels across leave the picture
// (sharpOut) and are drawn into a layer at canvas resolution (sharpIn), which the display step adds before it clips to white. Their light is unchanged.
const SUB = 'if(flags.x>0.0 && PI*shape.x*shape.x<footprint*footprint){';
const swapOnce = (s, a, b) => { if (s.split(a).length !== 2) throw Error('sharpReflectors: object text changed near ' + a.slice(0, 40)); return s.replace(a, () => b); };
export const sharpOut = (s) => swapOnce(s, SUB, 'if((maskMode==0||maskMode==4)&&flags.x>0.0&&PI*shape.x*shape.x<16.0*footprint*footprint)discard;\n   ' + SUB);
export function sharpIn(s) {
  s = swapOnce(s, 'uniform int mapped, maskMode, signKind;', 'uniform int mapped, maskMode, signKind;\nuniform sampler2D sharpDepth; uniform float simPx;');
  s = swapOnce(s, SUB, 'if(PI*shape.x*shape.x>=16.0*t*t*simPx*simPx)discard;\n   ' + SUB);
  s = swapOnce(s, 'if(!(t>1e-4 && t<5000.0))discard;vec3 p=eye+t*ray;', 'if(!(t>1e-4 && t<5000.0))discard;vec3 p=eye+t*ray;\n if(t-0.3-0.01*t>5000.0*texture2D(sharpDepth,gl_FragCoord.xy/(size*samples)).r)discard;');   // hidden by an object; the slack covers a pixel of a surface seen edge on
  s = swapOnce(s, ' if(sigma>0.0){float T=exp(-sigma*t);', ' vec3 lit=sigma>0.0?color*exp(-sigma*t):color;\n if(sigma>0.0){float T=exp(-sigma*t);');
  return swapOnce(s, ' gl_FragColor=vec4(color,flags.y>0.0?0.0:1.0);', ' gl_FragColor=vec4(min(lit,vec3(65000.0)),1.0);');   // the disc's own light only: the fog in front of it is already in the picture
}
const sharpVertex = swapOnce(objectVertex, 'gl_Position=vec4(screen,0,1); }', 'gl_Position=vec4(screen,0,1); if(aFlags.x<=0.0||aShape.w!=3.0)gl_Position=vec4(2,2,2,1); }');
export const objectFragment = ground.slice(0, ground.indexOf('vec4 roadFrame')).replace('retro*Ep;', 'retro*Ep*retroScale*pow(NoL,eyeFalloff);').replace('vec3 shade(', 'float retroScale=1.0,eyeFalloff=0.0;\nvec3 shade(') + `
flat varying vec3 center; flat varying vec4 shape, pose, emission, planes, ties; flat varying vec3 matInfo; flat varying vec2 flags,lod; flat varying float order;
uniform sampler2DArray materialMap;
uniform vec3 mapExtent;
uniform int mapped, maskMode, signKind;
uniform float samples,wallBase;
uniform bool detailed;
float nearT, farT; int face;
bool slab(float o,float d,float lo,float hi,int f) {
 if(abs(d)<1e-12) return o>=lo && o<=hi;
 float a=(lo-o)/d,b=(hi-o)/d;int fa=f*2,fb=f*2+1;
 if(a>b){float z=a;a=b;b=z;int k=fa;fa=fb;fb=k;}
 if(a>nearT){nearT=a;face=fa;}farT=min(farT,b);return nearT<=farT;
}
${sdf}
void main() {
 if(lod.y!=0.0){float threshold=fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*43758.5453);if(lod.y>0.0?threshold<lod.x:threshold>=lod.x)discard;}
 vec2 pixelScreen=gl_FragCoord.xy/(size*samples)*2.0-1.0;
 vec3 ray=normalize(vec3(1,-pixelScreen.x*tanH,pixelScreen.y*tanH*size.y/size.x)), n=vec3(0,0,1), v=-ray;
 float t=1e20, coord=0.0, scale=1.0, modelId=-1.0, work=0.0; int hf=0, kind=int(shape.w+0.5);
 vec3 o=eye-center; float ca=cos(pose.x),sn=sin(pose.x);
 if(kind==4) {
   bool hit=modelTrace(o,ray,t,n,modelId,work);
   if(maskMode==3){gl_FragDepth=hit?min(.99999,t/5000.0):.999999;gl_FragColor=vec4(work,hit?1.0:0.0,1,1);return;}
   if(!hit)discard;
 } else if(kind==5) {
   vec3 normal=pose.yzw,tangent=vec3(-normal.y,normal.x,0);float den=dot(ray,normal);if(abs(den)<1e-9)discard;
   t=-dot(o,normal)/den;vec3 q=o+t*ray;vec2 uv=vec2(dot(q,tangent)/(shape.x*2.0)+.5,q.z/(shape.z*2.0)+.5);
   if(any(lessThan(uv,vec2(0)))||any(greaterThan(uv,vec2(1))))discard;
   vec4 card=texture(treeCard,vec2(uv.x,(uv.y+planes.z)/24.0));if(card.w<.5)discard;modelId=floor(card.w+.5)-1.0;if(modelId==7.0&&pose.x>.5)modelId=9.0;
   n=normalize(normal*sqrt(max(0.0,1.0-dot(card.xy,card.xy)))+tangent*card.x+vec3(0,0,card.y));
   t+=-card.z*(shape.z*2.0)/den;
 } else if(kind==0) {
   vec3 q=o/shape.xyz, d=ray/shape.xyz; float a=dot(d,d),b=2.0*dot(q,d),c=dot(q,q)-1.0,disc=b*b-4.0*a*c;
   if(disc<0.0) discard; t=(-b-sqrt(disc))/(2.0*a); n=normalize((o+t*ray)/(shape.xyz*shape.xyz)); coord=atan(n.y,n.x)*shape.x;
 } else if(kind==1) {
   vec3 q=vec3(ca*o.x+sn*o.y,-sn*o.x+ca*o.y,o.z),d=vec3(ca*ray.x+sn*ray.y,-sn*ray.x+ca*ray.y,ray.z);
   nearT=1e-4;farT=1e20;face=-1;
   bool hit;
   if(abs(pose.x)<1e-8) hit=slab(eye.x,ray.x,planes.x,planes.y,0)&&slab(eye.y,ray.y,planes.z,planes.w,1)&&slab(q.z,d.z,-shape.z,shape.z,2);
   else hit=slab(q.x,d.x,-shape.x,shape.x,0)&&slab(q.y,d.y,-shape.y,shape.y,1)&&slab(q.z,d.z,-shape.z,shape.z,2);
   if(!hit||face<0)discard;
   t=nearT;hf=face;vec3 h=q+t*d,nn=vec3(0);
   if(face<2){nn.x=face==0?-1.0:1.0;coord=h.y;}else if(face<4){nn.y=face==2?-1.0:1.0;coord=h.x;}else{nn.z=face==4?-1.0:1.0;coord=h.x;}
   n=vec3(ca*nn.x-sn*nn.y,sn*nn.x+ca*nn.y,nn.z);
 } else if(kind==2) {
   // Cross-product distance avoids subtracting nearly equal squared ranges for distant thin posts.
   float a=dot(ray.xy,ray.xy),b=dot(o.xy,ray.xy),crossD=o.x*ray.y-o.y*ray.x,disc=a*shape.x*shape.x-crossD*crossD;
   if(a>1e-12 && disc>=0.0) for(int k=0;k<2;k++){float h=(-b+(k==0?-1.0:1.0)*sqrt(disc))/a,z=o.z+h*ray.z;if(h>1e-4 && z>=-shape.z && z<=shape.z){t=h;n=vec3((o.xy+h*ray.xy)/shape.x,0);coord=atan(n.y,n.x)*shape.x;break;}}
   if(ray.z<0.0 && o.z>shape.z){float h=(shape.z-o.z)/ray.z;vec2 q=o.xy+h*ray.xy;if(h>1e-4 && h<t && dot(q,q)<=shape.x*shape.x){t=h;n=vec3(0,0,1);coord=q.x;hf=4;}}
 } else if(kind==7) {
   vec3 axis=pose.yzw;float pa=dot(o,axis),da=dot(ray,axis);vec3 q=o-axis*pa,d=ray-axis*da;
   float a=dot(d,d),b=2.0*dot(q,d),c=dot(q,q)-shape.x*shape.x,disc=b*b-4.0*a*c;
   if(a>1e-12&&disc>=0.0)for(int k=0;k<2;k++){float h=(-b+(k==0?-1.0:1.0)*sqrt(disc))/(2.0*a);if(h>1e-4&&h<t&&abs(pa+h*da)<=shape.z){t=h;n=(q+h*d)/shape.x;}}
   if(abs(da)>1e-12)for(int k=0;k<2;k++){float sign=k==0?-1.0:1.0,h=(sign*shape.z-pa)/da;if(h>1e-4&&h<t&&dot(q+h*d,q+h*d)<=shape.x*shape.x){t=h;n=sign*axis;}}
 } else if(kind==6) {
   n=pose.yzw;float den=dot(ray,n);if(abs(den)<1e-9)discard;t=-dot(o,n)/den;vec3 q=o+t*ray,tangent=normalize(vec3(-n.y,n.x,0)),up=cross(n,tangent);
   if(abs(dot(q,tangent))>shape.x||abs(dot(q,up))>shape.z)discard;
 } else {
   n=pose.yzw;float den=dot(ray,n);if(lod.x<0.0&&den>=0.0)discard;if(abs(den)<1e-9)discard;t=-dot(o,n)/den;vec3 q=o+t*ray;
   float footprint=t*2.0*tanH/(size.x*samples);
   if(flags.x>0.0 && PI*shape.x*shape.x<footprint*footprint){vec2 a=abs(q.yz/footprint);if(any(greaterThanEqual(a,vec2(1))))discard;scale=PI*shape.x*shape.x/(footprint*footprint)*(1.0-a.x)*(1.0-a.y);}
   else {if(dot(q,q)>shape.x*shape.x)discard;coord=length(q);}
 }
 if(!(t>1e-4 && t<5000.0))discard;vec3 p=eye+t*ray;
 if(ray.z<0.0 && t>=-eye.z/ray.z)discard;
 if(dot(n,ray)>0.0)n=-n;
 int id=modelId>=0.0?int(modelId+.5):int(matInfo.x+0.5);
 if(kind==4 && id==15 && ((p.z>1.0 && p.z<1.06)||(p.z>1.26 && p.z<1.32)))id=16;
 float wz=wallBase>0.0?p.z-(center.z-shape.z)-wallBase:p.z;   // endless road: storeys count from the building's own ground (wallBase = how deep its footing goes)
 if(mapped==2) {
   float gx=floor((coord+400.0)/2.6),gz=floor(wz/3.2),cell=fract((coord+400.0)/2.6),cz=fract(wz/3.2);
   if(wz<(wallBase>0.0?0.0:3.0) || cell<0.2 || cell>0.8 || cz<0.25 || cz>0.8) id=hf==0?26:25;   // P1/C4 (harbert root cause): this case has always meant wall-light:wall (25/26 pre-marker-insert); the 10-30 marker insert renumbered 25/26 to road paint; M1's restore makes the ORIGINAL 26:25 correct again — do not shift this constant with the ids >=23.
   else id=int(texelFetch(materialMap,ivec3(int(gx-mapExtent.x),int(gz),0),0).r*255.0+0.5);
 } else if(mapped==3) {
   id=signKind;
   if(hf!=0)id=20;
   else {float zc=(mapExtent.y+mapExtent.z)/2.0;bool edge=abs(coord)>mapExtent.x-0.07 || p.z<mapExtent.y+0.07 || p.z>mapExtent.z-0.07;
     if(signKind==18)id=edge||(abs(p.z-zc-0.2)<0.06 && abs(coord)<mapExtent.x*0.6)||(abs(p.z-zc+0.1)<0.06 && abs(coord)<mapExtent.x*0.76)?17:18;
     else if(signKind==19)id=(abs(coord)<0.07 && p.z>mapExtent.y+0.2 && p.z<mapExtent.z-0.25)||(abs(coord)<0.07 && p.z>mapExtent.y+0.1 && p.z<mapExtent.y+0.18)||edge?12:19;
     else id=edge||(abs(p.z-zc)<0.12 && abs(coord)<0.25)?12:17;
   }
 } else if(mapped==4) id=((p.z>1.0 && p.z<1.06)||(p.z>1.26 && p.z<1.32))?16:15;
 else if(mapped==5) id=hf==5?30:27;
 else if(mapped==1) {float z=(p.z-mapExtent.y)/max(1e-6,mapExtent.z-mapExtent.y);id=int(texture(materialMap,vec3(clamp(coord/mapExtent.x*0.5+0.5,0.0,1.0),clamp(z,0.0,1.0),float(hf))).r*255.0+0.5);}
 gl_FragDepth=min(0.99999,t/5000.0+(kind==1 && hf<4 ? ties[hf]*1e-8 : 0.0)+order*1e-10);
 if(detailed && mapped==2 && hf<4) {
   float style=lod.x;
   vec2 uv=vec2((coord+400.0)/2.6,wz/3.2),f=fract(uv),aa=max(fwidth(uv),vec2(.001));
   if(style==1.0){f.x=fract(uv.x*2.0);aa.x*=2.0;}
   if(style==2.0 && id==25)id=26;
   float panel=1.0-smoothstep(.008,.008+aa.x,min(f.x,1.0-f.x));
   float rail=1.0-smoothstep(.012,.012+aa.y,min(f.y,1.0-f.y));
   if((id==28||id==29||id==27) && (abs(f.x-.5)<.014 || (style!=2.0 && abs(f.y-.52)<.012)))id=20;
   if(panel>.5 || rail>.5)id=20;
 }
 if(maskMode==2){gl_FragColor=vec4(float(id),coord,p.z,order);return;}
 if(maskMode>0){float bit=matInfo.y>0.0?exp2(matInfo.y-1.0):0.0;gl_FragColor=vec4(bit,id==11?bit:0.0,0,1);return;}
 // Negative lod.x carries only the behavioural eye acceptance exponent.
 retroScale=scale;eyeFalloff=lod.x<0.0?-lod.x:0.0;vec3 color=shade(p,n,v,id);float NoV=dot(n,v);
 if(NoV>0.0){vec3 emit=emission.w<0.0?texelFetch(materials,ivec2(id,3),0).rgb:emission.rgb;color+=emit*scale*(emission.w>1.0?pow(NoV,emission.w):NoV)*lampRGB;}
 if(sigma>0.0){float T=exp(-sigma*t); color=color*T+vec3(flags.y>0.0?0.0:ambient*0.012*(1.0+0.8*max(0.0,1.0-abs(ray.z)*8.0))*(1.0-T));}
 if(scatterSteps>0 && flags.y<=0.0) color+=inScatter(ray,t,scatterJitter());
 if(haloOn>0 && flags.y<=0.0) color+=haloScatter(t);
 gl_FragColor=vec4(color,flags.y>0.0?0.0:1.0);
}
`;
// Only leaf buckets compile this source. The off shader above remains byte-identical to M2.
// Object-local metres anchor the pattern through camera motion, bends and repeated chunks.
export const leafyFragment = objectFragment.replace(
  'coord=atan(n.y,n.x)*shape.x;', `coord=atan(n.y,n.x)*shape.x;
   vec3 leafQ=(o+t*ray)*(shape.z<.65?9.0:5.0);
   vec3 axis=abs(n);vec2 leafUV=axis.z>max(axis.x,axis.y)?leafQ.xy:axis.x>axis.y?leafQ.yz:leafQ.xz;
   vec2 cell=floor(leafUV),f=fract(leafUV)-.5;
   float hash=fract(dot(fract(vec3(cell.x,cell.y,cell.x)*.1031),vec3(17.1,31.7,13.3)));
   if(hash>.5)f=f.yx;
   // Elliptical leaf tips erode the outer contour most; subpixel detail closes smoothly.
   float footprint=max(length(dFdx(leafUV)),length(dFdy(leafUV)));
   float tip=dot(f*vec2(1.25,2.0),f*vec2(1.25,2.0));
   float edge=1.0-abs(dot(n,ray)),filterLeaf=1.0-smoothstep(.35,1.0,footprint);
   if(tip>mix(2.0,mix(1.05,.65,edge),filterLeaf))discard;
  `);

// trees-road step 3 (11-29), option shadeOnce: shade each object pixel once (a depth pre-pass; the cheap form of deferred shading).
// Pass A (maskMode 4) runs every object's trace and cut-outs only and writes its depth into a separate float target (nearest wins by the
// depth test); glow instances don't occlude there. Pass B is the normal draw, but a fragment deeper than pass A's nearest quits before the
// material, lights and scatter. Same depth expression both passes, so the nearest fragment matches exactly. Applied per material source
// (any base: objectFragment, leafyFragment, naturalFragment); the bases are untouched. Mesh cars stay out of pass A (their own shader).
const shadeOnceSources=new Map();
export function shadeOnceFragment(base){
  if(shadeOnceSources.has(base))return shadeOnceSources.get(base);
  const swaps=[['uniform int mapped, maskMode, signKind;','uniform int mapped, maskMode, signKind;\nuniform sampler2D preDepth;'],
    ['gl_FragDepth=min(0.99999,t/5000.0+(kind==1 && hf<4 ? ties[hf]*1e-8 : 0.0)+order*1e-10);', 'gl_FragDepth=min(0.99999,t/5000.0+(kind==1 && hf<4 ? ties[hf]*1e-8 : 0.0)+order*1e-10);\n float soD=min(0.99999,t/5000.0+(kind==1 && hf<4 ? ties[hf]*1e-8 : 0.0)+order*1e-10);\n if(maskMode==4){if(flags.y>0.0)discard;gl_FragColor=vec4(soD,0,0,1);return;}\n if(maskMode==0&&soD>texelFetch(preDepth,ivec2(gl_FragCoord.xy),0).r)discard;']];
  let src=base;for(const [a,b] of swaps){if(src.split(a).length!==2)throw Error('shadeOnce: object text changed near '+a.slice(0,40));src=src.replace(a,b);}
  shadeOnceSources.set(base,src);return src;
}

// trees-road (11-28), option treeStyle 'natural': the shader copy only the natural tree pieces compile (bucket 'NT-tree'); objectFragment and
// leafyFragment above are untouched. Adds kind 8 (tapered cylinder, Inigo Quilez's capped cone; CPU twin D.Models.cone), the natural card atlas
// (NATURAL_ROWS x 8 rows, shade baked into the id channel), and per piece: planes = [crown centre, role], ties = [foliage tint, k = h/9].
// Role 1 broadleaf leaves / 3 needles: leaf holes only near the silhouette, normal bent 45% away from the crown centre, darker toward
// the middle. Role 2 bark: stripes, darker under the crown. Every swap throws if the base text moved.
let naturalSource=null;
export function naturalFragment() {
  if (naturalSource) return naturalSource;
  const FOL = D.MAT_KEYS.indexOf('foliage'), rows = D.Models.NATURAL_ROWS * 8;
  const swaps = [
    ['void main() {\n if(lod.y', 'float treeAO=1.0;bool inner=false;float tFar=-1.0;vec3 nFar=vec3(0);\nvoid main() {\n if(lod.y'],
    // treeFx = [conifer wedges, see-through leaves, translucency] (options treeWedges, treeSeeThrough, treeTranslucency). GLSL twins of
    // D.Models wedgeGap / seeOpen (drive-models.js): same constants, so the baked cards match.
    ['float retroScale=1.0,eyeFalloff=0.0;\nvec3 shade(', `uniform vec3 treeFx;uniform sampler2D underCard;float treeTr=0.0,treeEdge=1.0;
// Translucency (11-29 v2): light through a leaf (L = surface -> light, unnormalised like the loop's dot(d,n)) mostly glows when you look
// toward the light through it (forward lobe, 15 % floor), comes out yellow-green (leaf-filtered), and only in the crown's outer layer (treeEdge).
vec3 treeTrV(vec3 L,vec3 v,vec3 n){if(treeTr<=0.0)return vec3(0);float look=pow(max(0.0,-dot(normalize(L),v)),3.0);
 return treeTr*treeEdge*(.15+.85*look)*max(0.0,-dot(L,n))*vec3(1.2,1.1,.45);}
bool wedgeGap(vec2 l,float sd){float N=4.0+mod(sd,2.0),u=atan(l.y,l.x)/6.2831853*N+fract(sd*.6180339),wi=floor(u);return fract(u)>.5+.3*fract(sin(wi*12.9898+sd*.731)*437.5);}
float seeOpen(float radial){return clamp((radial-.35)/.65,0.0,1.0)*.6;}
// world -> the piece's road-aligned axes (pose.x = road direction at the plant, natural copy only: ellipsoids and kind 8 ignore it otherwise)
vec3 yawL(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(c*v.x+s*v.y,-s*v.x+c*v.y,v.z);}
// undergrowth: ferns (role 5) and grass tufts (role 6) are one open funnel each; keep only fronds / blades, by angle round the axis and height up it
float underY(vec3 q,vec3 ax,float hl){return clamp((dot(q,ax)+hl)/(2.0*hl),0.0,1.0);}
bool underCut(vec3 q,vec3 ax,float hl,float role,float sd,float rot){
 float y=underY(q,ax,hl),a=(atan(q.y,q.x)-rot)/6.2831853;
 if(role==5.0){float u=a*7.0+sd*7.0,wi=floor(u),f=abs(fract(u)-.5);
   float w=.34*pow(sin(3.14159*min(1.0,y*1.05+.02)),.6);              // frond: thin stem at the base, widest half-way, pointed tip
   w*=1.0-.45*smoothstep(.55,.95,fract(y*11.0+(fract(u)>.5?.5:0.0)));  // leaflets: alternating notches either side of the midrib
   return f>w||y>.9+.1*fract(sin(wi*7.13+sd*31.0)*43758.5);}
 float u=a*17.0+sd*17.0,wi=floor(u),f=abs(fract(u)-.5),top=.55+.45*fract(sin(wi*12.9898+sd*78.233)*43758.5);
 return f>.46*pow(max(0.0,1.0-y/top),.7)||y>top;                         // blades: joined at the base, pointed, each its own height
}
vec4 leafCell(vec3 q,vec3 n,float kk,out float filterLeaf){
 vec3 lq=q*8.0/kk,axn=abs(n);vec2 leafUV=axn.z>max(axn.x,axn.y)?lq.xy:axn.x>axn.y?lq.yz:lq.xz;
 leafUV.x+=.5*mod(floor(leafUV.y),2.0);   // staggered rows: square cells in a grid read as tiles
 vec2 cell=floor(leafUV),f=fract(leafUV)-.5;
 float h1=fract(dot(fract(vec3(cell.x,cell.y,cell.x)*.1031),vec3(17.1,31.7,13.3))),h2=fract(dot(fract(vec3(cell.y,cell.x,cell.y)*.1173),vec3(13.7,23.9,31.1))),h3=fract(h1*7.31+h2*3.17);
 if(h1>.5)f=f.yx;
 filterLeaf=1.0-smoothstep(.35,1.0,max(length(dFdx(leafUV)),length(dFdy(leafUV))));
 return vec4(h1,h2,h3,dot(f*vec2(1.25,2.0),f*vec2(1.25,2.0)));
}
float retroScale=1.0,eyeFalloff=0.0;
vec3 shade(`],
    // translucency: a lamp behind a leaf lights it through at treeTr (0.4 when on, foliage only); no extra light loops
    ['max(0.0,dot(d,n))/(PI*r2*sqrt(r2))', '(vec3(max(0.0,dot(d,n)))+treeTrV(d,v,n))/(PI*r2*sqrt(r2))', 2],   // the street lamp loop and the tunnel lamp loop
    // headlamps sit at the eye, so a leaf is never lit from behind by them as seen: only the faint floor of the lobe below
    ['NoL=-dot(d,n)/rr; if(NoL<=0.0) continue;', 'NoL=-dot(d,n)/rr; if(NoL<=0.0){if(treeTr<=0.0) continue; NoL=-NoL*treeTr*treeEdge*.15;}'],
    ['t=(-b-sqrt(disc))/(2.0*a);', 't=(-b-sqrt(disc))/(2.0*a);tFar=(-b+sqrt(disc))/(2.0*a);nFar=normalize((o+tFar*ray)/(shape.xyz*shape.xyz));'],
    ['vec4 card=texture(treeCard,vec2(uv.x,(uv.y+planes.z)/24.0));if(card.w<.5)discard;modelId=floor(card.w+.5)-1.0;',
     // planes.w 7: an undergrowth card (option underCards), its own atlas
     'vec4 card=planes.w==7.0?texture(underCard,vec2(uv.x,(uv.y+planes.z)/' + D.Models.UNDER_ROWS * 8 + '.0)):texture(treeCard,vec2(uv.x,(uv.y+planes.z)/' + rows + '.0));if(card.w<.5)discard;modelId=floor(card.w)-1.0;treeAO=fract(card.w)/0.9;'],
    ['} else if(kind==6) {', `} else if(kind==8) {
   vec3 ax=pose.yzw,pa=-ax*shape.z,ba=2.0*ax*shape.z,oa=o-pa,ob=oa-ba;float ra=shape.x,rb=shape.y;
   float m0=dot(ba,ba),m1=dot(oa,ba),m2=dot(ray,ba),m3=dot(ray,oa),m5=dot(oa,oa),m9=dot(ob,ba);bool capHit=false,funnel=planes.w==5.0||planes.w==6.0,open=planes.w==3.0||funnel;inner=false;
   if(m1<0.0&&!open){vec3 w=oa*m2-ray*m1;if(dot(w,w)<ra*ra*m2*m2){t=-m1/m2;n=-ba*inversesqrt(m0);capHit=true;}}
   else if(m9>0.0&&!funnel){float h=-m9/m2;vec3 w=ob+ray*h;if(dot(w,w)<rb*rb){t=h;n=ba*inversesqrt(m0);capHit=true;}}
   if(!capHit){float rr=ra-rb,hy=m0+rr*rr,k2=m0*m0-m2*m2*hy,k1=m0*m0*m3-m1*m2*hy+m0*ra*(rr*m2),k0=m0*m0*m5-m1*m1*hy+m0*ra*(rr*m1*2.0-m0*ra),h=k1*k1-k2*k0;
     if(h<0.0)discard;float tt=(-k1-sqrt(h))/k2,y=m1+tt*m2;
     // Needle layers (role 3) have no floor: a ray up through the open base meets the layer's inside (the far root).
     if(open&&(y<0.0||y>m0||tt<1e-4)){tt=(-k1+sqrt(h))/k2;y=m1+tt*m2;inner=true;}
     if(y<0.0||y>m0||tt<1e-4)discard;t=tt;n=normalize(m0*(m0*(oa+tt*ray)+rr*ba*ra)-ba*hy*y);}
   if(open&&!inner){float rr=ra-rb,hy=m0+rr*rr,k2=m0*m0-m2*m2*hy,k1=m0*m0*m3-m1*m2*hy+m0*ra*(rr*m2),k0=m0*m0*m5-m1*m1*hy+m0*ra*(rr*m1*2.0-m0*ra),h=k1*k1-k2*k0;
     if(h>=0.0){float tf=(-k1+sqrt(h))/k2,yf=m1+tf*m2;if(tf>t+1e-5&&yf>=0.0&&yf<=m0){tFar=tf;nFar=normalize(m0*(m0*(oa+tf*ray)+rr*ba*ra)-ba*hy*yf);}}}
   // conifer wedges (treeFx.x): a near point in a gap shows the layer's far side, a far point in a gap shows what is behind
   if(planes.w==3.0&&treeFx.x>0.0){float sd=floor((center.z-planes.z)/max(ties.w,.05)*10.0+100.0);vec3 lp=yawL(o+t*ray,pose.x);
     if(wedgeGap(lp.xy,sd)){if(tFar>0.0&&!inner){vec3 lf=yawL(o+tFar*ray,pose.x);if(wedgeGap(lf.xy,sd))discard;t=tFar;n=nFar;inner=true;tFar=-1.0;}else discard;}}
 } else if(kind==6) {`],
    ['if(dot(n,ray)>0.0)n=-n;', `if(dot(n,ray)>0.0)n=-n;
 float role=kind==5?0.0:planes.w;
 if(role>0.0){vec3 q=p-center,cr=p-planes.xyz;float kk=max(ties.w,.05);
   if(role==5.0||role==6.0){vec3 ax=pose.yzw;float hl=shape.z;
     // a ray through a gap between fronds or blades meets the funnel's far side, then whatever is behind
     if(underCut(q,ax,hl,role,ties.w,pose.x)){if(tFar>0.0&&!inner){t=tFar;n=nFar;if(dot(n,ray)>0.0)n=-n;p=eye+t*ray;q=p-center;inner=true;if(underCut(q,ax,hl,role,ties.w,pose.x))discard;}else discard;}
     n=normalize(mix(n,vec3(0,0,1),.5));   // fronds and blades face the sky more than the funnel wall does
     treeAO=(.45+.55*underY(q,ax,hl))*(inner?.8:1.0);
   } else if(role!=2.0){
     // Leaf cells (tree-cost-lab "better" leaves, leafCell above): each cell its own brightness and a jittered normal, fading out under ~1 pixel.
     // bushes (role 4): kk is the bush radius, so the crown shading fits it; leaves keep a fixed size (9 cm cells)
     vec3 rad=role==4.0?vec3(1.0,1.0,.8)*kk:(role==3.0?vec3(2.0,2.0,4.5):vec3(2.7,2.7,2.0))*kk;float lk=role==4.0?.75:kk,fl;vec4 c=leafCell(yawL(q,pose.x),yawL(n,pose.x),lk,fl);
     // see-through (treeFx.y): cells open more often toward the crown's edge; through a hole you see the piece's far side, then what is behind
     // faces pointing down open a third as often: from below a whole underside is in view, and dense holes there read as netting
     float under=n.z<-.25?.35:1.0;
     if(treeFx.y>0.0&&fl>.5&&c.z<seeOpen(length(cr/rad))*under&&c.w>.25){
       if(tFar>0.0&&!inner){t=tFar;n=nFar;if(dot(n,ray)>0.0)n=-n;p=eye+t*ray;q=p-center;cr=p-planes.xyz;inner=true;c=leafCell(yawL(q,pose.x),yawL(n,pose.x),lk,fl);
         if(fl>.5&&c.z<seeOpen(length(cr/rad))*(n.z<-.25?.35:1.0)&&c.w>.25)discard;}
       else discard;
     }
     float edge=1.0-abs(dot(n,ray));
     // Holes only on the outline seen from the side: none on an inside or on faces that point down (from below a whole underside is
     // "grazing", and holes there read as netting). Irregular: a third of cells never open, the rest by their own size.
     bool open=!inner&&n.z>-.25;
     if(open&&fl>0.0&&edge>.55&&c.y>.33&&c.w>mix(1.0,.25,(edge-.55)/.45)*(.6+.8*c.z)/fl)discard;
     n=normalize(mix(n,normalize(cr),.45));
     n=normalize(n+.3*fl*yawL(c.xyz-.5,-pose.x));   // the jitter is per leaf, so it turns with the plant
     treeEdge=clamp((length(cr/rad)-.5)/.5,0.0,1.0);   // translucency only in the outer half of the crown
     treeAO=clamp(.3+.7*length(cr/rad),.3,1.0)*mix(1.0,clamp(.8+.45*c.x-.55*c.w,.35,1.3),fl);   // dark rim per leaf: rounded leaves, not squares
   } else {float ang=atan(q.y,q.x)-pose.x;treeAO=(.8+.25*sin(ang*15.0+q.z/kk*1.7)*sin(ang*6.0-q.z/kk*.9))*(cr.z>-2.2*kk?.6:1.0);}
 }`],
    ['vec3 color=shade(p,n,v,id);', 'treeTr=id==' + FOL + '?.4*treeFx.z:0.0;vec3 color=shade(p,n,v,id)*treeAO*(id==' + FOL + '?ties.rgb:vec3(1));'],
  ];
  let src = objectFragment;
  for (const [a, b, times = 1] of swaps) { if (src.split(a).length !== times + 1) throw Error('treeStyle: object text changed near ' + a.slice(0, 40)); src = src.split(a).join(b); }
  // trees and plants are never skeleton shapes (deer and people, kind 4), so their march and its texture stay out: with every option on, this copy asked for 17 textures and a phone has 16 (12-27, UB-uniform-budget)
  if (src.split(sdf).length !== 2) throw Error('treeStyle: the skeleton text moved');
  src = src.replace(sdf, () => '\nuniform sampler2D treeCard;\nbool modelTrace(vec3 o,vec3 ray,out float t,out vec3 n,out float id,out float work) { t=0.0;n=vec3(0);id=0.0;work=0.0;return false; }\n');
  return naturalSource = src;
}

// SM1b (option trafficShadowObjects): the proxies cast into the traffic shadow maps. Same instances, a second mesh per group with a map program:
// the vertex bounds each instance in the map's view (exact sphere tangents per axis), the fragment is the pass object text with the camera ray swapped for the map's
// pixel ray, and it writes distance / 5000 and returns before any shading. Emissive and glow instances (lamp lenses) do not cast. Built and compiled only when drawn.
const mapVertex = `
attribute vec3 aCenter; attribute vec4 aShape, aPose, aBounds, aEmit, aPlane, aTie; attribute vec3 aMat; attribute vec4 aFlags;
uniform mat3 carFromWorld; uniform vec3 omEye, omF, omL, omU; uniform vec2 omTan, omRes;
flat varying vec3 center; flat varying vec4 shape, pose, emission, planes, ties; flat varying vec3 matInfo; flat varying vec2 flags,lod; flat varying float order;
vec2 ext(float x, float y, float R) { float d = length(vec2(x, y)); if (d <= R) return vec2(-1e3, 1e3); float c = atan(y, x), a = asin(R / d); return vec2(c - a < -1.55 ? -1e3 : tan(c - a), c + a > 1.55 ? 1e3 : tan(c + a)); }
void main() { center=aCenter; shape=aShape; pose=aPose; emission=aEmit; planes=aPlane; ties=aTie; matInfo=aMat; flags=aFlags.xy;lod=aFlags.zw; order=aMat.z;
 vec3 v = carFromWorld * aCenter - omEye; float R = length(aShape.xyz) * 1.02 + 0.05, x = dot(v, omF);
 if (x + R <= 0.5 || aFlags.y > 0.0 || aEmit.w >= 0.0) { gl_Position = vec4(2, 2, 2, 1); return; }
 vec2 ex = ext(x, dot(v, omL), R), ey = ext(x, dot(v, omU), R), px = 4.0 / omRes;
 vec4 b = clamp(vec4(-ex.y / omTan.x - px.x, -ex.x / omTan.x + px.x, ey.x / omTan.y - px.y, ey.y / omTan.y + px.y), -1.01, 1.01);
 if (b.x >= 1.0 || b.y <= -1.0 || b.z >= 1.0 || b.w <= -1.0) { gl_Position = vec4(2, 2, 2, 1); return; }
 gl_Position = vec4(mix(b.xz, b.yw, position.xy + 0.5), 0, 1); }
`;
function mapText(source) {
  let s = passShader(source);
  const swaps = [
    ['void main() {\n if(lod.y', 'uniform vec3 omEyeW, omF, omL, omU; uniform vec2 omTan, omRes; uniform float omRow;\n#define eye omEyeW\nvoid main() {\n if(lod.y'],
    ['vec2 pixelScreen=gl_FragCoord.xy/(size*samples)*2.0-1.0;\n vec3 ray=normalize(vec3(1,-pixelScreen.x*tanH,pixelScreen.y*tanH*size.y/size.x)),', 'vec2 pixelScreen=(gl_FragCoord.xy-vec2(0.0,omRow))/omRes*2.0-1.0;\n vec3 ray=normalize(omF-pixelScreen.x*omTan.x*omL+pixelScreen.y*omTan.y*omU),'],
    ['if(t/5000.0>texture2D(passDepth,gl_FragCoord.xy/(size*samples)).r+0.000002)discard;', 'if(t<0.5)discard;{float dm=min(.99999,t/5000.0);gl_FragDepth=dm;gl_FragColor=vec4(dm,0.0,0.0,1.0);return;}'],
  ];
  for (const [a, b] of swaps) { if (!s.includes(a)) throw Error('SM1b: object text changed near ' + a.slice(0, 40)); s = s.replace(a, b); }
  return s;
}
// Pass step 3 (12-02): mesh trees and mesh undergrowth cast into the traffic shadow maps too. Same caster list as the street-lamp maps (middle-detail trees,
// ferns and bushes; leaves cut by their picture). The vertex projects into the map's view (eye and axes in the car frame, as the traced map rays above);
// a tree whose base is well behind the map's eye is dropped. Writes distance / 5000 to colour and depth, as the traced casters do.
const meshMapVertex = `uniform mat3 carFromWorld; uniform vec3 omEye, omF, omL, omU; uniform vec2 omTan; attribute float aSurf; varying vec2 vUv; varying float vSurf, vD;
void main() { vec4 p = instanceMatrix * vec4(position, 1); vec3 v = carFromWorld * p.xyz - omEye, c = carFromWorld * (instanceMatrix * vec4(0, 0, 0, 1)).xyz - omEye;
 vUv = uv; vSurf = aSurf; vD = length(v) / 5000.0; float x = dot(v, omF);
 if (dot(c, omF) < -15.0) { gl_Position = vec4(2, 2, 2, 1); return; }
 gl_Position = vec4(-dot(v, omL) / omTan.x, dot(v, omU) / omTan.y, (2.0 * min(.99999, vD) - 1.0) * x, x); }`;
const meshMapFragment = `uniform sampler2D pic; uniform int cut; varying vec2 vUv; varying float vSurf, vD;
void main() { if (cut == 1 && texture2D(pic, vUv).a < .5) discard; if (cut == 2 && int(vSurf + .5) == 1 && texture2D(pic, vUv).a < .5) discard; gl_FragColor = vec4(min(.99999, vD), 0, 0, 1); }`;
// OUR OWN CAR as a shadow caster (12-24, Anya): a plain saloon round the driver's eye, drawn into the traffic shadow maps only, never into the picture, so a car coming up
// behind throws our shadow on the road ahead. Endless road only: nothing comes from behind elsewhere. In our own frame: x = 0 at the lamps, the eye at (-2, .37, 1.2).
const treeSeed = (id) => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
export function ownCarGeometry() {
  const rings = [[[-4.4, .2], [0, .2], [0, .72], [-1.1, .92], [-3.9, .98], [-4.4, .9]], [[-3.9, .97], [-1.1, .91], [-1.9, 1.42], [-3.2, 1.42]]], half = [.9, .72], pos = [];   // side views of the body and the cabin
  rings.forEach((r, k) => { const w = half[k], n = r.length, v = (i, s) => [r[i % n][0], s * w, r[i % n][1]]; for (let i = 0; i < n; i++) pos.push(...v(i, -1), ...v(i + 1, -1), ...v(i + 1, 1), ...v(i, -1), ...v(i + 1, 1), ...v(i, 1)); for (let i = 1; i + 1 < n; i++) for (const s of [-1, 1]) pos.push(...v(0, s), ...v(i, s), ...v(i + 1, s)); });
  for (const x of [-.85, -3.5]) for (const y of [-.78, .78]) for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, b = a + Math.PI / 5, q = (t, w) => [x + .32 * Math.cos(t), y + w, .32 + .32 * Math.sin(t)]; pos.push(...q(a, -.1), ...q(b, -.1), ...q(b, .1), ...q(a, -.1), ...q(b, .1), ...q(a, .1)); for (const w of [-.1, .1]) pos.push(x, y + w, .32, ...q(a, w), ...q(b, w)); }   // wheels: light still passes under the body between them
  const g = new T.BufferGeometry(), n = pos.length / 3; g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(2 * n), 2)); g.setAttribute('aSurf', new T.Float32BufferAttribute(new Float32Array(n), 1)); return g;
}
export function objects(renderer, uniforms, onModelsReady) {
  const scene = new T.Scene(), camera = new T.Camera(), groups = new Map(), maps = new Map();
  const mapScene = new T.Scene(), omU = { omEye: { value: new T.Vector3() }, omEyeW: { value: new T.Vector3() }, omF: { value: new T.Vector3() }, omL: { value: new T.Vector3() }, omU: { value: new T.Vector3() }, omTan: { value: new T.Vector2(1, 1) }, omRes: { value: new T.Vector2(1, 1) }, omRow: { value: 0 } }; let ver = 0, lastHash = -1;   // SM1b
  let bPre=null,bCopy=null;   // BUILDING DEPTH
  const models=modelMeshes(scene,uniforms,onModelsReady),tmesh=treeMeshes(scene,uniforms,renderer),umesh=underMeshes(scene,uniforms),rmesh=railMeshes(scene,uniforms),fmesh=furnMeshes(scene,uniforms),bmesh=buildMeshes(scene,uniforms),wmesh=wireMeshes(scene,uniforms),nmesh=rainMeshes(scene,uniforms),amesh=actorMeshes(scene,uniforms);
  let own = null; const ownM = new T.Matrix4();
  function ownCar(cfw) {   // the body sits rigidly round the eye, so it rides on the suspension too
    const on = !!globalThis.RF.Touge.plan && !globalThis.SL_SM_NOOWN; if (!on) { if (own) own.visible = false; return; }
    if (!own) { own = new T.InstancedMesh(ownCarGeometry(), new T.ShaderMaterial({ uniforms: { ...omU, carFromWorld: uniforms.carFromWorld, pic: { value: null }, cut: { value: 0 } }, vertexShader: meshMapVertex, fragmentShader: meshMapFragment, depthTest: true, depthWrite: true, depthFunc: T.LessDepth, side: T.DoubleSide }), 1); own.frustumCulled = false; mapScene.add(own); }
    ownM.setFromMatrix3(cfw.clone().transpose()).setPosition(uniforms.eye.value); own.setMatrixAt(0, ownM.multiply(new T.Matrix4().makeTranslation(2, -.37, -1.2))); own.instanceMatrix.needsUpdate = true; own.visible = true;
  }
  const meshMap=new Map();   // pass step 3: caster key -> instanced mesh in mapScene sharing the pool's instance matrices
  function meshMaps(){const seen=new Set();for(const c of [...tmesh.casters(),...umesh.casters(),...rmesh.casters(),...fmesh.casters(),...bmesh.casters(),...amesh.casters()]){seen.add(c.key);let m=meshMap.get(c.key);
      if(!m||m.geometry!==c.geometry){if(m){mapScene.remove(m);m.material.dispose();}
        m=new T.InstancedMesh(c.geometry,new T.ShaderMaterial({uniforms:{...omU,carFromWorld:uniforms.carFromWorld,pic:{value:c.pic||null},cut:{value:c.cut||0}},vertexShader:meshMapVertex,fragmentShader:meshMapFragment,depthTest:true,depthWrite:true,depthFunc:T.LessDepth,side:T.DoubleSide}),1);
        m.frustumCulled=false;mapScene.add(m);meshMap.set(c.key,m);}
      m.instanceMatrix=c.matrix;m.count=c.count;m.visible=c.count>0;}
    for(const [k,m] of meshMap)if(!seen.has(k))m.visible=false;}let nodeTexture=null,nodeData=null,card=null,naturalCard=null,underCardTex=null;const naturalCards=new Map();const prototype={actors:0,nearTrees:0,farTrees:0,leafPrimitives:0,naturalPieces:0,underPieces:0,underCards:0,proxyPrimitives:0,proxyTriangles:0};
  const zero = new T.DataArrayTexture(new Uint8Array(6), 1, 1, 6); zero.format=T.RedFormat;zero.needsUpdate=true;
  const fields={aCenter:3,aShape:4,aPose:4,aBounds:4,aEmit:4,aPlane:4,aTie:4,aMat:3,aFlags:4};
  function materialMap(ob) {
    if (typeof ob.mat !== 'function') return null;
    const source=String(ob.mat),cacheKey=source.includes('hivis-tape')?'vest':source.includes('face === 5')?'cabin':ob.mat;
    let cached=maps.get(cacheKey);if(cached)return cached;
    const extent=Math.max(ob.hx||ob.r||1,ob.hy||1),lo=ob.z0||0,hi=ob.wallBase?ob.z1-ob.z0-ob.wallBase:ob.z1||2;
    let w=256,h=256,mode=1,mapExtent=new T.Vector3(extent,lo,hi),signKind=0;
    if(source.includes('win(h, seed)')) {mode=2;const gx0=Math.floor((400-extent)/2.6);w=Math.floor((400+extent)/2.6)-gx0+1;h=Math.ceil(hi/3.2);mapExtent=new T.Vector3(gx0,0,0);}
    else if(source.includes('const zc')) {mode=3;mapExtent=new T.Vector3(ob.hy,lo,hi);for(const u of [0,ob.hy*0.6,-ob.hy*0.6])for(const z of [lo+(hi-lo)*0.3,lo+(hi-lo)*0.7]){const key=ob.mat({u,z,face:0});if(key.startsWith('sign-')&&key!=='sign-back')signKind=D.MAT_KEYS.indexOf(key);}}
    else if(source.includes('hivis-tape'))mode=4;
    else if(source.includes("face === 5"))mode=5;
    if(mode>=3){w=h=1;}
    const data=new Uint8Array(w*h*6);
    for(let face=0;face<6;face++)for(let y=0;y<h;y++)for(let x=0;x<w;x++) {const u=mode===2?(x+mapExtent.x+0.5)*2.6-400:((x+.5)/w*2-1)*extent,z=mode===2?(y+0.5)*3.2:lo+(y+.5)/h*(hi-lo);data[(face*h+y)*w+x]=Math.max(0,D.MAT_KEYS.indexOf(ob.mat({u,z,face,x:ob.x,y:ob.y})));}
    const tex=new T.DataArrayTexture(data,w,h,6);tex.format=T.RedFormat;tex.needsUpdate=true;
    cached={tex,extent:mapExtent,mode,signKind};maps.set(cacheKey,cached);return cached;
  }
  function drop(g){if(g.sharpMesh){sharpScene.remove(g.sharpMesh);g.sharpMesh.dispose();g.sharpMesh.material.dispose();}scene.remove(g.mesh);g.mesh.geometry.dispose();g.mesh.dispose();g.mesh.material.dispose();if(g.mapMesh){mapScene.remove(g.mapMesh);g.mapMesh.dispose();g.mapMesh.material.dispose();}}
  const sharpScene=new T.Scene();   // SHARP REFLECTORS
  function group(key, count, map, leafy, once, sharp) {
    const base=key==='NT-tree'?naturalFragment():leafy?leafyFragment:objectFragment,plain=once?shadeOnceFragment(base):base,frag=sharp?sharpOut(plain):plain;
    let g=groups.get(key);if(g && g.capacity>=count && g.frag===frag)return g;
    if(g)drop(g);
    const capacity=Math.max(16,2**Math.ceil(Math.log2(count))),geometry=new T.PlaneGeometry(1,1),attrs={};
    for(const [name,n]of Object.entries(fields)){attrs[name]=new T.InstancedBufferAttribute(new Float32Array(n*capacity),n).setUsage(T.DynamicDrawUsage);geometry.setAttribute(name,attrs[name]);}
    const local={...uniforms,materialMap:{value:map?map.tex:zero},mapExtent:{value:map?map.extent:new T.Vector3(1,0,1)},mapped:{value:map?map.mode:0},wallBase:{value:0},signKind:{value:map?map.signKind:0},maskMode:{value:0},samples:{value:1},detailed:{value:false},sdfNodes:{value:null},treeCard:{value:null},underCard:{value:null},treeFx:{value:new T.Vector3()},preDepth:{value:null}};
    const material=new T.ShaderMaterial({uniforms:local,vertexShader:objectVertex,fragmentShader:frag,depthTest:true,depthWrite:true,depthFunc:T.LessDepth});
    const mesh=new T.InstancedMesh(geometry,material,capacity);mesh.frustumCulled=false;scene.add(mesh);g={mesh,attrs,capacity,uniforms:local,leafy,frag,base,mapMesh:null};groups.set(key,g);return g;
  }
  return {
    scene,camera,
    update(p,obs,ss,arc,rail,furn,wires) {
      const meshTreeList=[],meshFarList=[],meshUnderList=[];
      // PROTOTYPE meshRail (12-02): the traced beams and posts the mesh rail replaces leave the draw (they stay in the world for the CPU users)
      if(RF.DriveFurnish&&RF.DriveFurnish.wants(p)){const q=RF.DriveFurnish.flat(obs,p);obs=q.objects;furn=q.furn;wires=q.wires;}   /* flat scenes (12-23): traced furniture out, mesh records in; the world's own list is untouched */
      const flatFurn=!p.mountainPass&&!!furn;
      const railOn=!!(p.touge&&p.meshRail&&rail),furnOn=!!((p.touge||flatFurn)&&(p.meshLamps||p.meshSigns||p.meshDelineators||p.meshPowerlines)&&furn),wireOn=!!((p.touge||flatFurn)&&p.meshPowerlines&&wires);if(railOn||furnOn||wireOn)obs=obs.filter(ob=>!ob.meshed);   /* furnOn: lamp poles / signs (meshLamps, meshSigns) */
      prototype.actors=prototype.nearTrees=prototype.farTrees=prototype.leafPrimitives=prototype.naturalPieces=prototype.underPieces=prototype.underCards=0;
      // Pass: only the car swap runs (the pass world already built its deer and trees; leafy foliage stays off on the pass).
      if(p.touge && p.detailedModels){models.load();obs=models.adapt(obs,p);}
      // pass (12-02): with mesh trees on, the pass trees take the same chain (natural trees, LOD, mesh / far cards). Each tree record carries its ground
      // height in detail.z (drive-touge.js lift); pieces built here from a record start at z = 0 and are raised by it (lz). Undergrowth stays off on the pass (step 2).
      const passTrees=!!(p.touge&&p.meshTrees),gzOf=m=>passTrees?(m.z||0):0,lz=(pcs,gz)=>{if(gz)for(const pc of pcs){if(pc.z!==undefined)pc.z+=gz;if(pc.z0!==undefined){pc.z0+=gz;pc.z1+=gz;}if(pc.ntPlane)pc.ntPlane=[pc.ntPlane[0],pc.ntPlane[1],pc.ntPlane[2]+gz,pc.ntPlane[3]];}return pcs;};
      if((p.detailedModels || p.leafyFoliage) && (!p.touge || passTrees)){
        if(p.detailedModels){if(!p.touge){models.load();obs=models.adapt(D.Models.actors(obs,true),p);}}   // pass: the world already built and lifted its actors, and the car swap ran above
        else obs=obs.flatMap(ob=>ob.detailPart==='tree'?(ob.detail?(passTrees?lz(D.Models.tree(ob.detail),gzOf(ob.detail)):D.Models.tree(ob.detail)):[]):[ob]);
        if(!card)card=bakeTree();
        // treeStyle 'natural': each classic tree becomes a natural one at its root's spot (same id, height, birch).
        const natural=p.treeStyle==='natural';
        if(natural){const fx={wedges:!!p.treeWedges,see:!!p.treeSeeThrough},fk=+fx.wedges+2*fx.see;if(!naturalCards.has(fk))naturalCards.set(fk,bakeNaturalTrees(fx));naturalCard=naturalCards.get(fk);obs=obs.flatMap(ob=>ob.detailPart!=='analytic-tree'?[ob]:ob.detail?((x,y)=>passTrees?lz(D.Models.naturalTree({...ob.detail,x,y},undefined,D.Models.roadYaw(arc,x,y)),gzOf(ob.detail)):D.Models.naturalTree({...ob.detail,x,y},undefined,D.Models.roadYaw(arc,x,y)))(ob.detail.x===undefined?ob.x:ob.detail.x,ob.detail.y===undefined?ob.y:ob.detail.y):[]);}
        // undergrowth: bushes become mini natural crowns, verge plants a bush / fern / grass mix (D.Models.undergrowth); never tree roots
        if(p.undergrowth&&(!p.touge||passTrees)){const cards=+p.underCards||0;if(cards&&!underCardTex)underCardTex=bakeUnderCards();obs=D.Models.undergrowth(obs,p.eye,arc,{spread:!!p.undergrowthSpread,tanH:Math.tan((p.hfov||90)*Math.PI/360),cards,...(passTrees?{groundZ:(x,y)=>{const f=arc.frame(x,y);return arc.height(f.s,f.off);}}:{})});}   // pass: plants stand on the terrain (step 2)
        const roots=obs.filter(ob=>ob.detailPart==='analytic-tree'&&ob.detail),ranges=roots.map(ob=>Math.hypot(ob.x+2,ob.y-.37)).sort((a,b)=>a-b),cutoff=Math.min(D.Models.TREE_DISTANCE,+p.treeDist||Infinity,ranges[p.treeNear===undefined?D.Models.TREE_COUNT:+p.treeNear]||Infinity),detailed=[];
        const fades=new Map(roots.map(ob=>[ob.treeId,Math.max(0,Math.min(1,(Math.hypot(ob.x+2,ob.y-.37)-(cutoff-8))/8))]));
        // treeVerge (12-27, Anya: only trees right by the road gain from 3D, the ones set back look the same as cards): a tree further than this from the shoulder is a card at any range.
        // A tree keeps its distance from the road, so the rule itself never makes one switch while driving; treeDist still says how far ahead the 3D ones start.
        const vergeM=p.touge&&arc&&arc.frame&&arc.lane?+p.treeVerge||0:0;if(vergeM)for(const ob of roots){const f=arc.frame(ob.x,ob.y);if(RF.Touge.pastShoulder(arc,f.s,f.off)>vergeM)fades.set(ob.treeId,1);}
        for(const ob of obs){
          if(ob.detailPart==='analytic-tree'){
            const fade=fades.get(ob.treeId);if(fade<1)detailed.push({...ob,lod:[fade,1]});
            if(ob.detail){const m=ob.detail,h=m.h||9;
              if(fade<1)prototype.nearTrees++;
              if(fade>0){const gz=gzOf(m),angle=Math.atan2(.37-m.y,-2-m.x)-(m.yaw||0),view=((Math.round(angle*8/(2*Math.PI))%8)+8)%8,a=view*Math.PI/4+(m.yaw||0);if(m.cardRow!==undefined){const zc=h*D.Models.CARD_H/18,rx=h*D.Models.CARD_W/18;detailed.push({k:'impostor',natural:true,x:m.x,y:m.y,z:zc+gz,rx,rz:zc,r:Math.hypot(rx,zc),...(gz?{gz}:{}),nx:Math.cos(a),ny:Math.sin(a),nz:0,cardIndex:m.cardRow*8+view,birch:m.birch,lod:[fade,-1],mat:'foliage',ntTie:[...m.tint,h/9],treeYaw:m.yaw||0,treeId:m.id===undefined?ob.treeId:m.id,bs:[m.x,m.y,zc+gz,Math.hypot(rx,zc)]});prototype.farTrees++;}else{detailed.push({k:'impostor',x:m.x,y:m.y,z:h*.5+gz,rx:h*.4,rz:h*.5,r:h*.75,nx:Math.cos(a),ny:Math.sin(a),nz:0,cardIndex:m.variant*8+view,birch:m.birch,lod:[fade,-1],mat:'foliage',bs:[m.x,m.y,h*.5+gz,h*.75]});prototype.farTrees++;}}
            }continue;
          }
          if(ob.k==='sdf' && ob.cls!=='veg')prototype.actors++;detailed.push(ob);
        }
        // PROTOTYPE meshTrees: near trees (fade < .5) become one instanced mesh; their traced pieces are dropped. Cards: hard cut at
        // fade .5 instead of the 8 m dithered cross-fade (a card shows in full or not at all). Undergrowth cards are untouched.
        if(p.meshTrees){obs=[];for(const ob of detailed){
            // meshUnder (12-02): undergrowth plants leave the traced pass; the first piece of each plant carries its record (ob.plant). Cards stay traced.
            if(p.meshUnder&&ob.under&&!ob.underCard){if(ob.plant){const pl=ob.plant,x=ob.ntPlane[0],y=ob.ntPlane[1];let h=0;for(const ch of String(pl.id))h=(h*31+ch.charCodeAt(0))>>>0;
              meshUnderList.push({kind:pl.kind,x,y,z:ob.gz||0,r:pl.r,H:pl.H,s:pl.s,yaw:ob.yaw||0,tint:ob.ntTie.slice(0,3),id:h,dist:Math.hypot(x+2,y-.37)});}continue;}
            if(ob.detailPart==='analytic-tree'){if(ob.detail&&ob.lod&&ob.lod[0]<.5){const m=ob.detail;{const tx=m.x===undefined?ob.x:m.x,ty=m.y===undefined?ob.y:m.y;const sid=treeSeed(m.id===undefined?ob.treeId:m.id);   // stable per tree: the world moves under the eye, so never seed from x, y
              meshTreeList.push({x:tx,y:ty,z:gzOf(m),h:m.h||9,yaw:m.yaw||0,species:m.species,dist:Math.hypot(tx+2,ty-.37),seed:sid});}}continue;}
            if(ob.k==='impostor'&&!ob.underCard&&ob.lod){if(ob.lod[0]<.5)continue;
              // meshFar (12-01): natural far cards leave the traced pass for a quad card or the low-detail mesh
              if(ob.natural&&(p.meshFar==='card'||p.meshFar==='lowmesh')){meshFarList.push({x:ob.x,y:ob.y,z:ob.gz||0,h:ob.ntTie[3]*9,yaw:ob.treeYaw,zc:ob.z,rx:ob.rx,rz:ob.rz,nx:ob.nx,ny:ob.ny,row:ob.cardIndex,tint:ob.ntTie,seed:p.meshDetail&&p.meshDetail!=='off'?treeSeed(ob.treeId):0});continue;}
              obs.push({...ob,lod:[1,-1]});continue;}
            obs.push(ob);}}
        else obs=detailed;
      }
      // meshActors: the posed deer and people leave the traced draw; their joints get a skin (nearest first). The eyes stay traced discs.
      const meshActorList=[];if(p.meshActors){if(!p.detailedModels)obs=D.Models.actors(obs,'mesh');const taken=obs.filter(ob=>ob.k==='sdf'&&ob.pose);if(taken.length){obs=obs.filter(ob=>!(ob.k==='sdf'&&ob.pose));
        taken.sort((a,b)=>Math.hypot(a.x,a.y)-Math.hypot(b.x,b.y));for(const ob of taken){const P=ob.pose,f=P.point,gz=ob.z-P.zc,level=globalThis.SL_ACTOR_FULL?0:levelOf(p.w/(2*Math.tan((p.hfov||60)*Math.PI/360)*Math.max(1,Math.hypot(ob.x+2,ob.y-.37))));meshActorList.push({...P,level,point:q=>{const w=f(q);return [w[0]+ob.x,w[1]+ob.y,w[2]+gz];}});}}}
      const cars=globalThis.SL_NO_CARS?[]:obs.filter(ob=>ob.k==='mesh-car'),bare=!!globalThis.SL_NO_FURN;   /* SL_NO_*: objects benchmark, one kind left out of the draw */
      models.update(p,cars,ss,p.detailedModels);tmesh.samples(ss);tmesh.update(meshTreeList,!!p.meshTrees,{mode:p.meshFar,trees:meshFarList,texture:naturalCard},p.meshHoles||'off',p.meshDetail||'off',p.meshDetailNear===undefined?20:+p.meshDetailNear,p.touge?{eye:uniforms.eye.value.toArray(),m:uniforms.carFromWorld.value.elements,th:Math.tan(p.hfov*Math.PI/360),tv:Math.tan(p.hfov*Math.PI/360)*p.h/p.w}:null,p.cardBlend==='on');rmesh.samples(ss);rmesh.update(railOn&&!bare?rail:[]);fmesh.samples(ss);fmesh.update(furnOn&&!bare?furn.filter(q=>!q.building):[]);bmesh.samples(ss);bmesh.update(furnOn&&!globalThis.SL_NO_BOXES?furn.filter(q=>q.building):[]);prototype.buildings=bmesh.state.pieces;prototype.buildTris=bmesh.state.triangles;nmesh.samples(ss);nmesh.update(p.rain||null);prototype.rainDrops=nmesh.state.drops;wmesh.samples(ss);wmesh.update(wireOn&&!bare?wires:[]);amesh.samples(ss);amesh.update(globalThis.SL_NO_ACTORS?[]:meshActorList);prototype.meshActors=amesh.state.actors;prototype.actorTris=amesh.state.triangles;umesh.samples(ss);umesh.update(meshUnderList,!!p.meshUnder&&!!p.meshTrees,p.meshDetailNear===undefined?20:+p.meshDetailNear);prototype.meshUnder=umesh.state.plants;prototype.meshUnderTriangles=umesh.state.triangles;prototype.meshUnderKinds=umesh.state.byKind;prototype.meshDetailReady=tmesh.state.detailReady;prototype.meshDetailFull=tmesh.state.detailFull;prototype.meshDetailError=tmesh.state.detailError;prototype.meshTrees=tmesh.state.trees;prototype.meshTreeTriangles=tmesh.state.triangles;prototype.meshFar=tmesh.state.far;prototype.meshFarTriangles=tmesh.state.farTriangles;obs=obs.filter(ob=>ob.k!=='mesh-car');
      const sdfs=obs.filter(ob=>ob.k==='sdf');
      if(!nodeData || nodeData.length<D.Models.MAX_NODES*12*Math.max(1,sdfs.length)){
        if(nodeTexture)nodeTexture.dispose();const capacity=Math.max(1,sdfs.length*2);nodeData=new Float32Array(D.Models.MAX_NODES*12*capacity);
        nodeTexture=new T.DataTexture(nodeData,D.Models.MAX_NODES*3,capacity,T.RGBAFormat,T.FloatType);
      }
      sdfs.forEach((ob,i)=>{nodeData.set(ob.nodes,i*D.Models.MAX_NODES*12);ob.sdfRow=i;});if(sdfs.length)nodeTexture.needsUpdate=true;

      const tieRanks=new Map(),planes=new Map();
      // CPU subtraction retains tiny offsets between otherwise coincident city facades.
      // Preserve that order before converting geometry to float; only axis-aligned box faces share these groups.
      for(const ob of obs)if(ob.k==='box' && Math.abs(ob.yaw||0)<1e-8){const ranks=[0,0,0,0];tieRanks.set(ob,ranks);for(let face=0;face<4;face++){const center=face<2?ob.x:ob.y,half=face<2?ob.hx:ob.hy,eye=face<2?(p.eye||[-2,.37,1.2])[0]:(p.eye||[-2,.37,1.2])[1],bound=face%2?half:-half,world=center+bound,key=face+':'+Math.round(world*1e7);if(!planes.has(key))planes.set(key,[]);planes.get(key).push({ob,face,d:Math.abs(bound-(eye-center))});}}
      for(const values of planes.values())if(values.length>1){values.sort((a,b)=>a.d-b.d);values.forEach((v,i)=>tieRanks.get(v.ob)[v.face]=i);}
      const buckets=new Map(),tanH=Math.tan(p.hfov*Math.PI/360),tanV=tanH*p.h/p.w,eye=p.eye||[-2,.37,1.2];let count=0;
      obs.forEach((ob,index)=>{
        if(globalThis.SL_NO_BOXES&&ob.k==='box')return;
        if(!ob.bs){if(ob.k==='rect')ob.bs=[ob.x,ob.y,ob.z,ob.r];else D.boundOf(ob);}const [x,y,z]=ob.bs,R=ob.strip?ob.strip[0]:ob.bs[3]; let dx=x-eye[0],dy=y-eye[1],dz=z-eye[2];
        if(p.touge){const q=new T.Vector3(x,y,z).sub(uniforms.eye.value).applyMatrix3(uniforms.carFromWorld.value);dx=q.x;dy=q.y;dz=q.z;}
        const d=Math.hypot(dx,dy,dz);
        if(dx+R<=.05)return;
        let bounds=[-1,1,-1,1];
        if(d>R*1.001 && dx>.05){const cx=-dy/dx/tanH,cy=dz/dx/tanV,rp=Math.tan(Math.asin(Math.min(1,R/d)))*1.15;bounds=[cx-rp/tanH-4/p.w,cx+rp/tanH+4/p.w,cy-rp/tanV-4/p.h,cy+rp/tanV+4/p.h];if(bounds[0]>1||bounds[1]<-1||bounds[2]>1||bounds[3]<-1)return;}
        const leafy=!ob.natural&&!!(p.leafyFoliage&&!p.touge&&ob.k==='ell'&&ob.mat==='foliage'&&(ob.foliage||ob.detailPart==='analytic-tree'));
        const source=typeof ob.mat==='function'?String(ob.mat):'',key=ob.natural?'NT-tree':leafy?'FO-leaves':source.includes('hivis-tape')?'vest':source.includes('face === 5')?'cabin':source?ob.mat:'constant';if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push({ob,index,bounds,leafy});count++;if(leafy)prototype.leafPrimitives++;if(ob.natural)prototype.naturalPieces++;if(ob.under)prototype.underPieces++;if(ob.underCard)prototype.underCards++;
      });
      for(const g of groups.values())g.mesh.count=0;
      for(const [key,items]of buckets){const g=group(key,items.length,materialMap(items[0].ob),items[0].leafy,!!p.shadeOnce&&!p.touge,!!p.canvas);g.sharp=!!p.canvas&&items.some(q=>q.ob.sub&&!q.ob.natural);g.mesh.count=items.length;g.mesh.renderOrder=items[0].index;g.uniforms.samples.value=ss;g.uniforms.wallBase.value=items[0].ob.wallBase||0;g.uniforms.detailed.value=!!p.detailedModels;g.uniforms.sdfNodes.value=nodeTexture;g.uniforms.treeCard.value=key==='NT-tree'?naturalCard||card:card;if(key==='NT-tree'){g.uniforms.underCard.value=underCardTex;}if(key==='NT-tree')g.uniforms.treeFx.value.set(p.treeWedges?1:0,p.treeSeeThrough?1:0,p.treeTranslucency?1:0);
        items.forEach(({ob,index,bounds},i)=>{const k=ob.k,kind=k==='cone'?8:k==='sdf'?4:k==='impostor'?5:k==='rect'?6:k==='ell'?0:k==='box'?1:k==='cyl'?(ob.axis?7:2):3,zc=k==='box'||k==='cyl'?(ob.z0+ob.z1)/2:ob.z;
          const values={aCenter:[ob.x,ob.y,zc],aShape:k==='cone'?[ob.ra,ob.rb,ob.hl,kind]:k==='sdf'?[ob.r,ob.r,ob.r,kind]:k==='impostor'||k==='rect'?[ob.rx,ob.rx,ob.rz,kind]:k==='ell'?[ob.rx,ob.ry,ob.rz,kind]:k==='box'?[ob.hx,ob.hy,(ob.z1-ob.z0)/2,kind]:[ob.r,ob.strip?ob.strip[0]:ob.r,k==='cyl'?(ob.z1-ob.z0)/2:ob.strip?ob.strip[1]:ob.r,kind],aPose:[k==='impostor'?(ob.birch?1:0):(ob.yaw||0),...(ob.axis||[ob.nx||0,ob.ny||0,ob.nz||0])],aBounds:bounds,aTie:ob.ntTie||(p.touge ? (ob.passSlope||[0,0,0,0]) : tieRanks.get(ob)||[0,0,0,0]),aPlane:ob.ntPlane||(k==='sdf'?[ob.sdfRow,ob.nodeCount,0,0]:k==='impostor'?[0,0,ob.cardIndex,0]:[ob.x-(ob.hx||0),ob.x+(ob.hx||0),ob.y-(ob.hy||0),ob.y+(ob.hy||0)]),aEmit:[...(ob.emit||[0,0,0]),ob.emit?(ob.emitPow||1):-1],aMat:[Math.max(0,D.MAT_KEYS.indexOf(ob.mat)),ob.gameHazard||0,index],aFlags:[ob.sub?1:0,ob.glow?1:0,...(ob.lod||[ob.eyeFalloff?-ob.eyeFalloff:ob.facadeStyle||0,0])]};
          for(const [name,v]of Object.entries(values))g.attrs[name].array.set(v,i*fields[name]);
        });for(const a of Object.values(g.attrs))a.needsUpdate=true;
      }
      for(const [key,g] of groups) if(!g.mesh.count){drop(g);groups.delete(key);const map=maps.get(key);if(map){map.tex.dispose();maps.delete(key);}}
      // SM1b: the casters' version moves only when the instance data (or the SDF nodes) changed, so a still frame keeps its maps (the map key holds this).
      let h = 2166136261; const mix = (arr, n) => { const u32 = new Uint32Array(arr.buffer, arr.byteOffset, n); for (let i = 0; i < n; i++) h = Math.imul(h ^ u32[i], 16777619); };
      for (const g of groups.values()) { h = Math.imul(h ^ g.mesh.count, 16777619); for (const [name, n] of Object.entries(fields)) mix(g.attrs[name].array, g.mesh.count * n); }
      if (sdfs.length) mix(nodeData, sdfs.length * D.Models.MAX_NODES * 12);
      if (h !== lastHash) { lastHash = h; ver++; }
      prototype.proxyPrimitives=count;prototype.proxyTriangles=count*2;
      return count;
    },
    prototype,models,rail:rmesh.state,furn:fmesh.state,wires:wmesh.state,
    mapCasters(){return [...meshMap].filter(([,m])=>m.visible).map(([k,m])=>k+':'+m.count);},   // test hook: mesh casters in the last car-map render
    // SM1b: the casters for one map. view: eye and axes in the car frame (cfw: carFromWorld), row: the map's first row in the stacked target.
    casters: {
      get ver() { return ver; },
      scene: mapScene,
      view(m, row, W, H, cfw) {
        omU.omEye.value.fromArray(m.eye); omU.omEyeW.value.fromArray(m.eye).applyMatrix3(cfw.clone().transpose()); omU.omF.value.fromArray(m.f); omU.omL.value.fromArray(m.l); omU.omU.value.fromArray(m.u);
        omU.omTan.value.set(m.tanH, m.tanV); omU.omRes.value.set(W, H); omU.omRow.value = row;
        for (const g of groups.values()) {
          if (!g.mapMesh) { const mat = new T.ShaderMaterial({ uniforms: { ...g.uniforms, ...omU, maskMode: { value: 0 } }, vertexShader: mapVertex, fragmentShader: mapText(g.base || g.frag), depthTest: true, depthWrite: true, depthFunc: T.LessDepth, side: T.DoubleSide });
            g.mapMesh = new T.InstancedMesh(g.mesh.geometry, mat, g.capacity); g.mapMesh.frustumCulled = false; mapScene.add(g.mapMesh); }
          g.mapMesh.count = g.mesh.count;
        }
        ownCar(cfw);
        if(globalThis.SL_SM_NOMESH){for(const m of meshMap.values())m.visible=false;}else meshMaps();   // SL_SM_NOMESH: test control, mesh casters left out of the maps
      },
    },
    // SHARP REFLECTORS: list() makes the meshes (the caller patches their shaders like the others), draw() renders them at the canvas size.
    sharpList(){const out=[];for(const g of groups.values()){if(g.sharp&&!g.sharpMesh){const mat=new T.ShaderMaterial({uniforms:{...g.uniforms,samples:{value:1},maskMode:{value:0},sharpDepth:{value:null},simPx:{value:0}},vertexShader:sharpVertex,fragmentShader:sharpIn(g.base),depthTest:false,depthWrite:false,transparent:true,blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor});g.sharpMesh=new T.InstancedMesh(g.mesh.geometry,mat,g.capacity);g.sharpMesh.frustumCulled=false;sharpScene.add(g.sharpMesh);}if(g.sharpMesh){g.sharpMesh.visible=!!g.sharp;g.sharpMesh.count=g.mesh.count;if(g.sharp)out.push(g.sharpMesh.material);}}return out;},
    sharpDraw(renderer,out,depth,simPx){for(const m of sharpScene.children)if(m.visible){m.material.uniforms.sharpDepth.value=depth;m.material.uniforms.simPx.value=simPx;}renderer.setRenderTarget(out);renderer.setClearColor(0x000000,0);renderer.clear(true,false,false);renderer.render(sharpScene,this.camera);renderer.setClearColor(0x000000,1);},
    casterList(){return [...tmesh.casters(),...umesh.casters(),...rmesh.casters(),...fmesh.casters(),...bmesh.casters(),...amesh.casters()];},   // PROTOTYPE lampShadows
    mask(on){models.mask(on);tmesh.mask(on);umesh.mask(typeof on==='number'?on:on?1:0);rmesh.mask(typeof on==='number'?on:on?1:0);fmesh.mask(typeof on==='number'?on:on?1:0);bmesh.mask(typeof on==='number'?on:on?1:0);wmesh.mask(typeof on==='number'?on:on?1:0);nmesh.mask(typeof on==='number'?on:on?1:0);amesh.mask(typeof on==='number'?on:on?1:0);for(const g of groups.values())g.uniforms.maskMode.value=typeof on==='number'?on:on?1:0;},
    // shadeOnce pass A: depth of the nearest object per pixel into pre (cleared to 1 = nothing); mesh cars hidden meanwhile. Then pass B reads it.
    prepass(renderer,pre){
      const keep=[],mine=new Set([...groups.values()].map(g=>g.mesh));
      for(const ob of scene.children)if(ob.visible&&!mine.has(ob)){keep.push(ob);ob.visible=false;}
      for(const g of groups.values()){g.uniforms.maskMode.value=4;g.uniforms.preDepth.value=null;}   // never sample pre while drawing into it (WebGL drops the draw: feedback loop)
      renderer.setRenderTarget(pre);renderer.setClearColor(0xffffff,1);renderer.clear(true,true,false);renderer.render(scene,this.camera);
      for(const g of groups.values()){g.uniforms.maskMode.value=0;g.uniforms.preDepth.value=pre.texture;}
      for(const ob of keep)ob.visible=true;
    },
    // BUILDING DEPTH (12-27): the buildings write an exact depth per pixel, so no graphics chip can skip a wall hidden behind another before lighting it (about 2.7
    // walls were lit per visible pixel). First their depth alone (maskMode 1 stops before the lighting) on a copy of the terrain's, then the lit draw reads that
    // instead of the terrain's: the same test, the same shader, and only the nearest wall passes. Returns the depth texture, or null with fewer than two building meshes.
    buildingDepth(renderer,terrain,W,H){
      if(globalThis.SL_NO_BDEPTH)return null;const own=bmesh.meshes();
      if(!bCopy){const m=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({uniforms:{d:{value:null},s:{value:new T.Vector2()}},vertexShader:'void main(){gl_Position=vec4(position.xy,0,1);}',fragmentShader:'uniform sampler2D d;uniform vec2 s;void main(){gl_FragDepth=texture2D(d,gl_FragCoord.xy/s).r;gl_FragColor=vec4(0);}',depthTest:true,depthWrite:true,depthFunc:T.AlwaysDepth}));m.frustumCulled=false;bCopy=new T.Scene();bCopy.add(m);bCopy.userData.u=m.material.uniforms;renderer.compile(bCopy,this.camera);}   // built with the first picture of the road: first needed on the way into a town, it would hold the picture there
      if(own.length<2)return null;
      if(!bPre||bPre.width!==W||bPre.height!==H){if(bPre){bPre.depthTexture.dispose();bPre.dispose();}bPre=new T.WebGLRenderTarget(W,H,{depthTexture:new T.DepthTexture(W,H,T.FloatType),depthBuffer:true,minFilter:T.NearestFilter,magFilter:T.NearestFilter});}
      bCopy.userData.u.d.value=terrain;bCopy.userData.u.s.value.set(W,H);
      const mine=new Set(own),keep=[];for(const ob of scene.children)if(ob.visible&&!mine.has(ob)){keep.push(ob);ob.visible=false;}
      renderer.setRenderTarget(bPre);renderer.setClearColor(0,0);renderer.clear();renderer.render(bCopy,this.camera);
      const auto=renderer.autoClear;renderer.autoClear=false;bmesh.mask(1);renderer.render(scene,this.camera);bmesh.mask(0);renderer.autoClear=auto;
      for(const ob of keep)ob.visible=true;
      return bPre.depthTexture;
    },
    dispose(){if(bPre){bPre.depthTexture.dispose();bPre.dispose();bPre=null;}if(bCopy){bCopy.children[0].geometry.dispose();bCopy.children[0].material.dispose();bCopy=null;}for(const m of meshMap.values()){mapScene.remove(m);m.material.dispose();}meshMap.clear();models.dispose();tmesh.dispose();umesh.dispose();rmesh.dispose();fmesh.dispose();bmesh.dispose();wmesh.dispose();nmesh.dispose();amesh.dispose();if(nodeTexture)nodeTexture.dispose();if(card)card.dispose();if(underCardTex)underCardTex.dispose();for(const c of naturalCards.values())c.dispose();naturalCards.clear();for(const g of groups.values())drop(g);for(const m of maps.values())m.tex.dispose();zero.dispose();groups.clear();maps.clear();},
  };
}
