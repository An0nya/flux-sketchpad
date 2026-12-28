/* PROTOTYPE (option meshTrees, branch proto/mesh-trees, 11-30): near trees as one instanced triangle mesh instead of traced pieces.
   The mesh is the natural broadleaf (variant 0) tessellated once: cones -> tapered tubes, ellipsoids -> stretched spheres. Every near tree,
   conifers included, draws this one shape. Lighting is the same shade() the ground and the mesh cars use.
   The point of the prototype is the depth: the vertex shader writes the project's depth (distance / 5000, as the pass ribbon's depthZ does)
   and the fragment shader never writes gl_FragDepth or discards, so the GPU can reject hidden pixels before shading them.
   meshHoles (12-02): leaf holes fixed on the leaf (3D noise in the tree's own coordinates). 'prepass' = a depth-only draw with the cut-outs
   first, then the colour draw with depth EQUAL and no discard, so lighting runs once per visible pixel; 'discard' = one pass with discard (the slow
   way, kept to measure what the pre-pass buys). Holes show the inside of the leaf clumps and whatever is behind.
   Not done (prototype): crown shading, translucency, species and variants, the 8 m card cross-fade, traffic shadows. */
import * as T from '../vendor/three/three.module.min.js';
import { ground } from './drive-three-shaders.js';
const D=globalThis.RF.Drive;
const lighting=ground.slice(0,ground.indexOf('vec4 roadFrame'));
const vertex=`invariant gl_Position;uniform vec3 eye;uniform float tanH;uniform vec2 size;uniform mat3 carFromWorld;
attribute float surfaceId;varying float modelId;varying vec3 worldPoint,worldNormal,holeP;
void main(){vec4 p=instanceMatrix*vec4(position,1);holeP=position+vec3(fract(instanceMatrix[3].xy*.1234)*64.0,0);modelId=surfaceId;worldPoint=p.xyz;worldNormal=mat3(instanceMatrix)*normal;
 vec3 q=carFromWorld*(p.xyz-eye);gl_Position=vec4(-q.y/tanH,q.z/(tanH*size.y/size.x),(2.0*min(.99999,length(p.xyz-eye)/5000.0)-1.0)*q.x,q.x);}
`;
const LEAF=D.MAT_KEYS.indexOf('foliage');
// Leaf holes: two octaves of 3D value noise, cut where low. q is in metres in the tree's (or card's) own frame, so holes stay on the leaf.
const holeGlsl=`float hh3(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
float hvn(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.0-2.0*f);
 return mix(mix(mix(hh3(i),hh3(i+vec3(1,0,0)),f.x),mix(hh3(i+vec3(0,1,0)),hh3(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hh3(i+vec3(0,0,1)),hh3(i+vec3(1,0,1)),f.x),mix(hh3(i+vec3(0,1,1)),hh3(i+vec3(1,1,1)),f.x),f.y),f.z);}
bool leafHole(vec3 q){return hvn(q*2.6)*.65+hvn(q*6.7+17.0)*.35<HOLE_CUT;}
`;
const HOLE_CUT='0.40';
// pass (12-02): the flat-ground test the traced objects carry. On flat frames it drops anything below z = 0; on pass frames passShader swaps
// this exact line for the terrain-depth test, so mesh trees hide behind crests. samples (the supersampling factor) is set by update's caller.
const OCC='if(ray.z<0.0 && t>=-eye.z/ray.z)discard;',OCC_DECL='uniform float samples;\n',occAt=(p)=>`{vec3 ray=normalize(${p}-eye);float t=length(${p}-eye);${OCC}}`;
// holes: 'off' | 'prepass' (colour draw: no discard, depth EQUAL) | 'discard' (colour draw cuts its own holes)
const fragmentFor=(holes)=>lighting+'#define HOLE_CUT '+HOLE_CUT+'\n'+holeGlsl+`
varying float modelId;varying vec3 worldPoint,worldNormal,holeP;uniform int maskMode;
`+OCC_DECL+`void main(){vec3 p=worldPoint,n=normalize(worldNormal),ray=normalize(p-eye);float t=length(p-eye);
 `+OCC+`if(dot(n,ray)>0.0)n=-n;int id=int(modelId+.5);${holes==='discard'?'if(id=='+LEAF+'&&leafHole(holeP))discard;':''}
 if(maskMode==2){gl_FragColor=vec4(float(id),0,p.z,0);return;}
 if(maskMode>0){gl_FragColor=vec4(0,0,0,1);return;}
 vec3 color=shade(p,n,-ray,id);
 if(sigma>0.0){float T=exp(-sigma*t); color=color*T+vec3(ambient*0.012*(1.0+0.8*max(0.0,1.0-abs(ray.z)*8.0))*(1.0-T));}
 if(scatterSteps>0) color+=inScatter(ray,t,scatterJitter());
 if(haloOn>0) color+=haloScatter(t);
 gl_FragColor=vec4(color,1);
}`;
// depth-only fragments carry the lighting prefix unused: drive-three.js shading() patches every scene ShaderMaterial and checks for it
const depthFragment=lighting+'#define HOLE_CUT '+HOLE_CUT+'\n'+holeGlsl+`varying float modelId;varying vec3 worldPoint,worldNormal,holeP;
`+OCC_DECL+`void main(){`+occAt('worldPoint')+`if(int(modelId+.5)==${LEAF}&&leafHole(holeP))discard;gl_FragColor=vec4(0);}`;

// meshFar 'card' (12-01): a far tree as a 2-triangle quad facing one of the 8 baked views, with the traced card's own texels
// (xy = normal offsets, w = material + 1 with AO in the fraction; the depth offset z is ignored). Alpha cut by discard.
const cardVertex=`invariant gl_Position;uniform vec3 eye;uniform float tanH;uniform vec2 size;uniform mat3 carFromWorld;
attribute vec4 aC;attribute vec4 aD;attribute vec3 aT;varying vec2 vUv;varying vec3 worldPoint,cardN,tint,holeP;varying float row;
void main(){vec3 nn=vec3(aD.y,aD.z,0.0),tg=vec3(-nn.y,nn.x,0.0);vec3 p=aC.xyz+tg*position.x*aC.w+vec3(0,0,position.y*aD.x);
 holeP=vec3(position.x*aC.w,0,position.y*aD.x)+vec3(fract(aC.xy*.1234)*64.0,0);
 vUv=position.xy*.5+.5;worldPoint=p;cardN=nn;row=aD.w;tint=aT;
 vec3 q=carFromWorld*(p-eye);gl_Position=vec4(-q.y/tanH,q.z/(tanH*size.y/size.x),(2.0*min(.99999,length(p-eye)/5000.0)-1.0)*q.x,q.x);}
`;
const cardFragment=(holes='off')=>lighting+'#define HOLE_CUT '+HOLE_CUT+'\n'+holeGlsl+`
uniform sampler2D treeCard;uniform float cardRows;uniform int maskMode;varying vec2 vUv;varying vec3 worldPoint,cardN,tint,holeP;varying float row;
`+OCC_DECL+`void main(){vec4 card=texture(treeCard,vec2(vUv.x,(vUv.y+row)/cardRows));${holes==='prepass'?'':'if(card.w<.5)discard;'}
 int id=int(floor(card.w)-1.0+.5);${holes==='discard'?'if(id=='+LEAF+'&&leafHole(holeP))discard;':''}float ao=fract(card.w)/0.9;vec3 tg=vec3(-cardN.y,cardN.x,0.0);
 vec3 n=normalize(cardN*sqrt(max(0.0,1.0-dot(card.xy,card.xy)))+tg*card.x+vec3(0,0,card.y));
 vec3 p=worldPoint,ray=normalize(p-eye);float t=length(p-eye);`+OCC+`if(dot(n,ray)>0.0)n=-n;
 if(maskMode==2){gl_FragColor=vec4(float(id),0,p.z,0);return;}
 if(maskMode>0){gl_FragColor=vec4(0,0,0,1);return;}
 vec3 color=shade(p,n,-ray,id)*ao*(id==${D.MAT_KEYS.indexOf('foliage')}?tint:vec3(1));
 if(sigma>0.0){float T=exp(-sigma*t); color=color*T+vec3(ambient*0.012*(1.0+0.8*max(0.0,1.0-abs(ray.z)*8.0))*(1.0-T));}
 if(scatterSteps>0) color+=inScatter(ray,t,scatterJitter());
 if(haloOn>0) color+=haloScatter(t);
 gl_FragColor=vec4(color,1);
}`;
const cardDepthFragment=lighting+'#define HOLE_CUT '+HOLE_CUT+'\n'+holeGlsl+`uniform sampler2D treeCard;uniform float cardRows;varying vec2 vUv;varying vec3 worldPoint,cardN,tint,holeP;varying float row;
`+OCC_DECL+`void main(){`+occAt('worldPoint')+`vec4 card=texture(treeCard,vec2(vUv.x,(vUv.y+row)/cardRows));if(card.w<.5)discard;
 if(int(floor(card.w)-1.0+.5)==${LEAF}&&leafHole(holeP))discard;gl_FragColor=vec4(0);}`;
// cardBlend (12-28): a card has 8 pictures, and changing from one to the next (with the quad's 45 degree turn) was a visible jump. 'on': the quad always faces
// the eye, and near the middle between two views the outline changes one leaf clump at a time and the shading where both pictures have the tree is mixed, over about 18 degrees. No second quad, nothing see-through,
// so the depth test works as before. aB = share of the next view, direction of the first view. The normals stay with the view they were baked for.
const BLEND_VARY='varying float cardMix,cardTurn;uniform vec2 cardTexels;\n';
const blendVertex=cardVertex.replace('void main(){','attribute vec2 aB;varying float cardMix,cardTurn;\nvoid main(){cardMix=aB.x;cardTurn=aB.y;');
const blendPick=(s)=>s.replace('void main(){',()=>`float cellNoise(vec2 c){return fract(sin(dot(c,vec2(12.9898,78.233)))*43758.5453);}
float clump(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.0-2.0*f);float v=mix(mix(cellNoise(i),cellNoise(i+vec2(1,0)),f.x),mix(cellNoise(i+vec2(0,1)),cellNoise(i+vec2(1,1)),f.x),f.y);return clamp((v-.5)*1.25+.5,.01,.99);}
void main(){`).replace('uniform sampler2D treeCard;',()=>BLEND_VARY+'uniform sampler2D treeCard;').replace('vec4 card=texture(treeCard,vec2(vUv.x,(vUv.y+row)/cardRows));',
 ()=>`float set8=floor(row/8.0+.01)*8.0,view0=floor(row+.5)-set8,share=cardMix;bool second=clump(vUv*cardTexels/9.0)<share;
 vec4 cA=texture(treeCard,vec2(vUv.x,(vUv.y+set8+view0)/cardRows)),cB=cA;if(share>0.0)cB=texture(treeCard,vec2(vUv.x,(vUv.y+set8+mod(view0+1.0,8.0))/cardRows));
 vec4 card=second?cB:cA;`).replace(/vec3 tg=vec3\(-cardN\.y,cardN\.x,0\.0\);\s*vec3 n=[^;]*;/,
 ()=>`vec3 nA=cardNormal(cA,cardTurn),nB=cardNormal(cB,cardTurn+.78539816),n=second?nB:nA;
 if(share>0.0&&cA.w>=.5&&cB.w>=.5&&floor(cA.w)==floor(cB.w)){n=normalize(mix(nA,nB,share)+vec3(0,0,1e-4));ao=mix(fract(cA.w),fract(cB.w),share)/0.9;}`)
 .replace('float cellNoise(',()=>`vec3 cardNormal(vec4 c,float a){vec3 v=vec3(cos(a),sin(a),0.0);return normalize(v*sqrt(max(0.0,1.0-dot(c.xy,c.xy)))+vec3(-v.y,v.x,0.0)*c.x+vec3(0,0,c.y));}
float cellNoise(`);
// where a card stands between its views: { v: first view, mix: share of the next, turn: direction of the first view }. to = direction to the eye, yaw = the tree's own turn.
export const CARD_BAND=.2;   // half width of the change, as a share of the 45 degrees between two views
export function cardViews(to,yaw){
  const q=(to-yaw)*4/Math.PI,k=Math.floor(q),u=Math.min(1,Math.max(0,(q-k-.5+CARD_BAND)/(2*CARD_BAND)));
  return {v:((k%8)+8)%8,mix:u*u*(3-2*u),turn:k*Math.PI/4+yaw};
}
const eyeAngle=(q)=>Math.atan2(.37-q.y,-2-q.x);
const blended=(q,yaw,set)=>{const to=eyeAngle(q),c=cardViews(to,yaw);return {...q,nx:Math.cos(to),ny:Math.sin(to),row:set*8+c.v,mix:c.mix,turn:c.turn};};
// Colour + optional depth-only materials for a holes mode.
function materials(local,vs,fs,dfs,holes){
  const pre=holes==='prepass';
  const colour=new T.ShaderMaterial({uniforms:local,vertexShader:vs,fragmentShader:fs,depthTest:true,depthWrite:!pre,depthFunc:pre?T.EqualDepth:T.LessDepth,side:T.DoubleSide});
  const depth=pre?new T.ShaderMaterial({uniforms:local,vertexShader:vs,fragmentShader:dfs,depthTest:true,depthWrite:true,depthFunc:T.LessDepth,colorWrite:false,side:T.DoubleSide}):null;
  return {colour,depth};
}
// One broadleaf at the origin, 9 m tall, yaw 0, as triangles. sphereLevel 2 = 320 triangles per leaf cluster.
function buildGeometry(sphereLevel,sides=10){
  const pieces=D.Models.naturalTree({x:0,y:0,h:9,id:'mesh-tree'},{species:D.Models.SPECIES[0],variant:0,cardRow:0},0);
  const bark=D.MAT_KEYS.indexOf('bark'),leaf=D.MAT_KEYS.indexOf('foliage');
  const pos=[],nrm=[],ids=[],idx=[];
  const vert=(p,n,id)=>{pos.push(...p);nrm.push(...n);ids.push(id);return ids.length-1;};
  // icosphere
  const t=(1+Math.sqrt(5))/2;let V=[[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(v=>{const l=Math.hypot(...v);return v.map(x=>x/l);});
  let F=[[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
  for(let s=0;s<sphereLevel;s++){const cache=new Map(),mid=(a,b)=>{const k=a<b?a+'_'+b:b+'_'+a;if(cache.has(k))return cache.get(k);const m=V[a].map((x,i)=>x+V[b][i]),l=Math.hypot(...m);V.push(m.map(x=>x/l));cache.set(k,V.length-1);return V.length-1;};
    const nf=[];for(const [a,b,c] of F){const ab=mid(a,b),bc=mid(b,c),ca=mid(c,a);nf.push([a,ab,ca],[b,bc,ab],[c,ca,bc],[ab,bc,ca]);}F=nf;}
  for(const pc of pieces){
    if(pc.k==='ell'){const r=[pc.rx,pc.ry,pc.rz],base=ids.length;
      for(const v of V){const n=[v[0]/r[0],v[1]/r[1],v[2]/r[2]],l=Math.hypot(...n);vert([pc.x+v[0]*r[0],pc.y+v[1]*r[1],pc.z+v[2]*r[2]],n.map(x=>x/l),leaf);}
      for(const f of F)idx.push(base+f[0],base+f[1],base+f[2]);
    } else if(pc.k==='cone'){const w=pc.axis,c=[pc.x,pc.y,pc.z],a=c.map((x,i)=>x-w[i]*pc.hl),b=c.map((x,i)=>x+w[i]*pc.hl),tmp=Math.abs(w[2])<.9?[0,0,1]:[1,0,0];
      let u=[w[1]*tmp[2]-w[2]*tmp[1],w[2]*tmp[0]-w[0]*tmp[2],w[0]*tmp[1]-w[1]*tmp[0]];const ul=Math.hypot(...u);u=u.map(x=>x/ul);
      const v=[w[1]*u[2]-w[2]*u[1],w[2]*u[0]-w[0]*u[2],w[0]*u[1]-w[1]*u[0]],S=sides,base=ids.length,slope=(pc.ra-pc.rb)/(2*pc.hl);
      for(let i=0;i<S;i++){const ang=i/S*2*Math.PI,rd=[0,1,2].map(j=>Math.cos(ang)*u[j]+Math.sin(ang)*v[j]),n=rd.map((x,j)=>x+w[j]*slope),nl=Math.hypot(...n),nn=n.map(x=>x/nl);
        vert(a.map((x,j)=>x+rd[j]*pc.ra),nn,bark);vert(b.map((x,j)=>x+rd[j]*pc.rb),nn,bark);}
      for(let i=0;i<S;i++){const a0=base+2*i,a1=base+2*((i+1)%S);idx.push(a0,a1,a0+1,a1,a1+1,a0+1);}
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('normal',new T.Float32BufferAttribute(nrm,3));g.setAttribute('surfaceId',new T.Float32BufferAttribute(ids,1));g.setIndex(idx);
  return {geometry:g,triangles:idx.length/3};
}
// An instanced pool of one geometry (near trees, or the low-detail far trees).
function treePool(scene,uniforms,geometry){
  let mesh=null,depth=null,local=null,mode='off';const matrix=new T.Matrix4(),rotation=new T.Quaternion(),scale=new T.Vector3(),position=new T.Vector3(),zAxis=new T.Vector3(0,0,1);
  function drop(){if(mesh){scene.remove(mesh);mesh.dispose();mesh.material.dispose();}if(depth){scene.remove(depth);depth.material.dispose();}mesh=depth=null;}
  function ensure(n,holes){
    if(mesh && mesh.instanceMatrix.count>=n && holes===mode)return;
    const cap=Math.max(64,n*2);drop();mode=holes;
    local={...uniforms,maskMode:{value:local?local.maskMode.value:0}};
    const m=materials(local,vertex,fragmentFor(holes),depthFragment,holes);
    mesh=new T.InstancedMesh(geometry,m.colour,cap);mesh.frustumCulled=false;scene.add(mesh);
    // depth-only twin drawn first (renderOrder -1), sharing the instance matrices
    if(m.depth){depth=new T.InstancedMesh(geometry,m.depth,1);depth.instanceMatrix=mesh.instanceMatrix;depth.frustumCulled=false;depth.renderOrder=-1;scene.add(depth);}
  }
  return {
    update(trees,holes='off'){
      if(!trees.length){if(mesh)mesh.count=0;if(depth)depth.count=0;return;}
      ensure(trees.length,holes);
      trees.forEach((tr,i)=>{const k=(tr.h||9)/9;position.set(tr.x,tr.y,tr.z||0);rotation.setFromAxisAngle(zAxis,tr.yaw||0);scale.set(k,k,k);matrix.compose(position,rotation,scale);mesh.setMatrixAt(i,matrix);});
      mesh.count=trees.length;mesh.instanceMatrix.needsUpdate=true;if(depth)depth.count=trees.length;
    },
    mask(on){if(local)local.maskMode.value=on;},
    part(){return mesh?{geometry,matrix:mesh.instanceMatrix,count:mesh.count}:null;},   // lampShadows casters
    dispose(){drop();},
  };
}
// meshFar 'card': one quad per far tree; per-instance centre + half width, half height + facing + atlas row, tint.
function cardPool(scene,uniforms,rows=D.Models.NATURAL_ROWS*8){
  let mesh=null,depth=null,geo=null,local=null,cap=0,aC,aD,aT,aB=null,mode='off',mixing=false;
  function drop(){if(mesh){scene.remove(mesh);geo.dispose();mesh.material.dispose();}if(depth){scene.remove(depth);depth.material.dispose();}mesh=depth=null;}
  function ensure(n,holes,blend){
    if(mesh && cap>=n && holes===mode && blend===mixing)return;
    cap=Math.max(256,n*2);drop();mode=holes;mixing=blend;
    geo=new T.InstancedBufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3));geo.setIndex([0,1,2,0,2,3]);
    aC=new T.InstancedBufferAttribute(new Float32Array(cap*4),4);aD=new T.InstancedBufferAttribute(new Float32Array(cap*4),4);aT=new T.InstancedBufferAttribute(new Float32Array(cap*3),3);
    geo.setAttribute('aC',aC);geo.setAttribute('aD',aD);geo.setAttribute('aT',aT);aB=blend?new T.InstancedBufferAttribute(new Float32Array(cap*2),2):null;if(aB)geo.setAttribute('aB',aB);
    local={...uniforms,maskMode:{value:local?local.maskMode.value:0},treeCard:{value:null},cardRows:{value:rows},...(blend?{cardTexels:{value:new T.Vector2(1,1)}}:{})};
    const m=blend?materials(local,blendVertex,blendPick(cardFragment(holes)),blendPick(cardDepthFragment),holes):materials(local,cardVertex,cardFragment(holes),cardDepthFragment,holes);
    mesh=new T.Mesh(geo,m.colour);mesh.frustumCulled=false;scene.add(mesh);
    if(m.depth){depth=new T.Mesh(geo,m.depth);depth.frustumCulled=false;depth.renderOrder=-1;scene.add(depth);}
  }
  return {
    update(cards,texture,holes='off',blend=false){
      if(!cards.length||!texture){if(geo)geo.instanceCount=0;return;}
      ensure(cards.length,holes,blend);local.treeCard.value=texture;if(blend)local.cardTexels.value.set(texture.image.width,texture.image.height/rows);
      const c=aC.array,d=aD.array,t=aT.array;
      cards.forEach((q,i)=>{c.set([q.x,q.y,q.zc,q.rx],i*4);d.set([q.rz,q.nx,q.ny,q.row],i*4);t.set([q.tint[0],q.tint[1],q.tint[2]],i*3);});
      if(blend){const b=aB.array;cards.forEach((q,i)=>{b[i*2]=q.mix;b[i*2+1]=q.turn;});aB.needsUpdate=true;}
      aC.needsUpdate=aD.needsUpdate=aT.needsUpdate=true;geo.instanceCount=cards.length;
    },
    mask(on){if(local)local.maskMode.value=on;},
    dispose(){drop();},
  };
}
// meshDetail (12-02): detailed trees baked from ez-tree (tools/bake-eztree.js -> js/drive-tree-data.js, loaded on first use).
// Bark and leaves are separate instanced meshes sharing the instance matrices. Bark: shade() times its picture over the picture's average,
// so the material's own albedo stays the drive's. Leaves: the leaf picture's alpha cuts them out, depth drawn first (the meshHoles path);
// their normals are bent outward from the crown centre at bake time, so the shader never flips them toward the eye.
const detailVertex=`invariant gl_Position;uniform vec3 eye;uniform float tanH;uniform vec2 size;uniform mat3 carFromWorld;
varying vec2 vUv;varying vec3 worldPoint,worldNormal;   // uv: declared by three for ShaderMaterial
void main(){vec4 p=instanceMatrix*vec4(position,1);vUv=uv;worldPoint=p.xyz;worldNormal=mat3(instanceMatrix)*normal;
 vec3 q=carFromWorld*(p.xyz-eye);gl_Position=vec4(-q.y/tanH,q.z/(tanH*size.y/size.x),(2.0*min(.99999,length(p.xyz-eye)/5000.0)-1.0)*q.x,q.x);}
`;
const detailFragment=(leaf,cut)=>lighting+`
uniform sampler2D pic;uniform vec3 picAvg;uniform int maskMode;varying vec2 vUv;varying vec3 worldPoint,worldNormal;
`+OCC_DECL+`void main(){vec4 tx=texture(pic,vUv);${cut?'if(tx.a<.5)discard;':''}
 vec3 p=worldPoint,n=normalize(worldNormal),ray=normalize(p-eye);float t=length(p-eye);`+OCC+`
 ${leaf?'':'if(dot(n,ray)>0.0)n=-n;'}int id=${leaf?LEAF:D.MAT_KEYS.indexOf('bark')};
 if(maskMode==2){gl_FragColor=vec4(float(id),0,p.z,0);return;}
 if(maskMode>0){gl_FragColor=vec4(0,0,0,1);return;}
 vec3 color=shade(p,n,-ray,id)*clamp(tx.rgb/picAvg,0.0,3.0);
 if(sigma>0.0){float T=exp(-sigma*t); color=color*T+vec3(ambient*0.012*(1.0+0.8*max(0.0,1.0-abs(ray.z)*8.0))*(1.0-T));}
 if(scatterSteps>0) color+=inScatter(ray,t,scatterJitter());
 if(haloOn>0) color+=haloScatter(t);
 gl_FragColor=vec4(color,1);
}`;
const detailDepth=lighting+`uniform sampler2D pic;varying vec2 vUv;varying vec3 worldPoint,worldNormal;`+OCC_DECL+`void main(){`+occAt('worldPoint')+`if(texture(pic,vUv).a<.5)discard;gl_FragColor=vec4(0);}`;
const unb64=(s,T)=>{const bin=atob(s),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return new T(u.buffer);};
function detailGeometry(part){
  const pos=unb64(part.pos,Int16Array),nrm=unb64(part.nrm,Int8Array),uv=unb64(part.uv,Int16Array),q=12/32767;
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(Float32Array.from(pos,v=>v*q),3));
  g.setAttribute('normal',new T.Int8BufferAttribute(nrm,3,true));
  g.setAttribute('uv',new T.Float32BufferAttribute(Float32Array.from(uv,v=>v/1024),2));
  g.setIndex(new T.BufferAttribute(part.idx32?unb64(part.idx,Uint32Array):unb64(part.idx,Uint16Array),1));
  return g;
}
// OFF SCREEN (12-27): a full-detail tree is about 30,000 triangles with its leaves drawn twice, and up to all of the nearest ones stood beside or behind the eye.
// view = { eye, m (carFromWorld elements), th, tv (half-angle tangents) }; bs = [height of the ball's middle, radius] for a tree of scale 1, any turn about its trunk.
export function treeOnScreen(view,x,y,z,k,bs){
  const e=view.eye,m=view.m,a=x-e[0],b=y-e[1],c=z+bs[0]*k-e[2],R=bs[1]*k*1.02+.1,X=m[0]*a+m[3]*b+m[6]*c,Y=m[1]*a+m[4]*b+m[7]*c,Z=m[2]*a+m[5]*b+m[8]*c;
  return X>-R&&Math.abs(Y)-X*view.th<R*Math.hypot(1,view.th)&&Math.abs(Z)-X*view.tv<R*Math.hypot(1,view.tv);
}
// One species at one level: bark mesh + leaf mesh (+ leaf depth twin), sharing one instance-matrix buffer.
function detailPool(scene,uniforms,tree,pictures){
  const barkG=detailGeometry(tree.bark),leafG=detailGeometry(tree.leaves),perTree=tree.bark.triangles+tree.leaves.triangles;
  const tex=(name,repeat)=>{const p=pictures[name],t=new T.TextureLoader().load(p.uri);t.wrapS=t.wrapT=repeat?T.RepeatWrapping:T.ClampToEdgeWrapping;t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;return {t,avg:new T.Vector3(...p.avg)};};
  const bt=tex(tree.bark.picture,true),lt=tex(tree.leaves.picture,false);
  let bark=null,leaf=null,depth=null,cap=0,locals=[],total=0;
  const ball=[barkG,leafG].map(g=>{g.computeBoundingSphere();return g.boundingSphere;}),mid=ball.reduce((s,b)=>s+b.center.z,0)/2,bs=[mid,Math.max(...ball.map(b=>Math.hypot(b.center.x,b.center.y,b.center.z-mid)+b.radius))];
  function drop(){for(const m of [bark,leaf,depth])if(m){scene.remove(m);m.material.dispose();}bark=leaf=depth=null;}
  function ensure(n){
    if(bark&&cap>=n)return;cap=Math.max(32,n*2);drop();
    const mk=(fs,pic,extra)=>{const local={...uniforms,maskMode:{value:0},pic:{value:pic.t},picAvg:{value:pic.avg}};locals.push(local);return new T.ShaderMaterial({uniforms:local,vertexShader:detailVertex,fragmentShader:fs,depthTest:true,side:T.DoubleSide,...extra});};
    locals=[];
    bark=new T.InstancedMesh(barkG,mk(detailFragment(false,false),bt,{depthWrite:true,depthFunc:T.LessDepth}),cap);
    leaf=new T.InstancedMesh(leafG,mk(detailFragment(true,false),lt,{depthWrite:false,depthFunc:T.EqualDepth}),cap);leaf.instanceMatrix=bark.instanceMatrix;
    depth=new T.InstancedMesh(leafG,mk(detailDepth,lt,{depthWrite:true,depthFunc:T.LessDepth,colorWrite:false}),cap);depth.instanceMatrix=bark.instanceMatrix;depth.renderOrder=-1;
    for(const m of [bark,leaf,depth]){m.frustumCulled=false;scene.add(m);}
  }
  const matrix=new T.Matrix4(),rotation=new T.Quaternion(),scale=new T.Vector3(),position=new T.Vector3(),zAxis=new T.Vector3(0,0,1);
  return {perTree,
    // the trees on screen come first and are drawn; the rest follow in the same buffer for the shadow maps (part)
    update(trees,view){
      total=trees.length;let shown=total;
      if(view&&total&&!globalThis.SL_NO_TREECULL){const on=[],off=[];for(const tr of trees)(treeOnScreen(view,tr.x,tr.y,tr.z||0,(tr.h||9)/9,bs)?on:off).push(tr);shown=on.length;trees=off.length?on.concat(off):trees;}
      if(!trees.length){for(const m of [bark,leaf,depth])if(m)m.count=0;return;}
      ensure(trees.length);
      // each tree turned by a fixed amount from its id, so neighbours aren't clones (12-02 fix: seeding from x, y spun every tree every frame, because the world moves under the eye)
      trees.forEach((tr,i)=>{const k=(tr.h||9)/9,spin=DSPIN(tr.seed);position.set(tr.x,tr.y,tr.z||0);rotation.setFromAxisAngle(zAxis,(tr.yaw||0)+spin);scale.set(k,k,k);matrix.compose(position,rotation,scale);bark.setMatrixAt(i,matrix);});
      for(const m of [bark,leaf,depth])m.count=shown;bark.instanceMatrix.needsUpdate=true;return shown;
    },
    mask(on){for(const l of locals)l.maskMode.value=on;},
    part(){return {barkG,leafG,pic:lt.t,barkPic:bt.t,barkAvg:bt.avg,leafAvg:lt.avg,matrix:bark?bark.instanceMatrix:null,count:bark?total:0};},   // lampShadows casters
    dispose(){drop();barkG.dispose();leafG.dispose();bt.t.dispose();lt.t.dispose();},
  };
}
// 12-24 (Anya): far cards of the detailed trees. With meshDetail on, the far cards were still pictures of the classic round-clump trees, so a tree changed shape at the 3D limit.
// Here each species' middle-detail mesh is drawn once from 8 sides into the same card format (xy = normal, w = material + 1 with the picture's brightness in the fraction).
const cardKeep=new WeakMap(),DCARD={w:240,h:320,views:8,kinds:['broadleaf','conifer']};
function bakeDetailCards(renderer,detail){
  const parts=DCARD.kinds.map(k=>detail[k+'-mid'].part());
  if(!parts.every(q=>[q.pic,q.barkPic].every(t=>t.image&&(t.image.complete===undefined||t.image.complete)&&t.image.width>0)))return null;   // pictures still loading: try again next frame
  const rt=new T.WebGLRenderTarget(DCARD.w,DCARD.h*DCARD.views*parts.length,{type:T.HalfFloatType,format:T.RGBAFormat,minFilter:T.NearestFilter,magFilter:T.NearestFilter,depthBuffer:true,generateMipmaps:false});
  const vs=`uniform vec3 vn;varying vec2 vUv;varying vec3 nn;void main(){vec3 tg=vec3(-vn.y,vn.x,0.0);vUv=uv;nn=normal;gl_Position=vec4(dot(position,tg)/${(D.Models.CARD_W/2).toFixed(2)},position.z/${(D.Models.CARD_H/2).toFixed(2)}-1.0,-dot(position,vn)/12.0,1.0);}`;
  const fs=`uniform vec3 vn,picAvg;uniform sampler2D pic;uniform float id,leaf;varying vec2 vUv;varying vec3 nn;void main(){vec4 tx=texture(pic,vUv);if(leaf>.5&&tx.a<.3)discard;vec3 n=normalize(nn);if(dot(n,vn)<0.0)n=-n;
 float l=dot(tx.rgb,vec3(.2126,.7152,.0722))/dot(picAvg,vec3(.2126,.7152,.0722));gl_FragColor=vec4(dot(n,vec3(-vn.y,vn.x,0.0)),n.z,0.0,id+1.0+.9*clamp(l,.05,1.05));}`;
  const scene=new T.Scene(),cam=new T.Camera(),was={rt:renderer.getRenderTarget(),auto:renderer.autoClear,col:new T.Color(),a:renderer.getClearAlpha(),info:renderer.info.autoReset};renderer.getClearColor(was.col);
  const mat=(pic,avg,id,leaf)=>new T.ShaderMaterial({uniforms:{vn:{value:new T.Vector3()},picAvg:{value:avg},pic:{value:pic},id:{value:id},leaf:{value:leaf}},vertexShader:vs,fragmentShader:fs,side:T.DoubleSide,blending:T.NoBlending});
  // GATE (drive-three.js): the pictures are made once, so no draw may be skipped; start the shader, and come back when it is built (the frame is given up meanwhile)
  const gate=renderer.__gate,gated=!!gate&&gate.on;let keep=cardKeep.get(renderer);
  if(gated){if(!keep){const q=parts[0];keep=new T.Mesh(q.barkG,mat(q.barkPic,q.barkAvg,0,0));cardKeep.set(renderer,keep);}
    const props=renderer.properties.get(keep.material);if(!props.currentProgram)renderer.compile(keep,cam,keep);const pr=props.currentProgram;if(pr&&!gate.late.has(pr)&&!pr.isReady()){if(!gate.wait.has(pr))gate.wait.set(pr,performance.now());gate.held++;rt.dispose();return'building';}gate.on=false;}
  const mk=(g,pic,avg,id,leaf)=>{const m=new T.Mesh(g,mat(pic,avg,id,leaf));m.frustumCulled=false;return m;};
  renderer.info.autoReset=false;renderer.autoClear=false;renderer.setClearColor(0,0);renderer.setRenderTarget(rt);renderer.clear(true,true,false);rt.scissorTest=true;
  parts.forEach((q,k)=>{const ms=[mk(q.barkG,q.barkPic,q.barkAvg,D.MAT_KEYS.indexOf('bark'),0),mk(q.leafG,q.pic,q.leafAvg,LEAF,1)];scene.add(...ms);
    for(let v=0;v<DCARD.views;v++){const a=v*Math.PI/4,y=(k*DCARD.views+v)*DCARD.h;rt.viewport.set(0,y,DCARD.w,DCARD.h);rt.scissor.set(0,y,DCARD.w,DCARD.h);renderer.setRenderTarget(rt);for(const m of ms)m.material.uniforms.vn.value.set(Math.cos(a),Math.sin(a),0);renderer.render(scene,cam);}
    for(const m of ms){scene.remove(m);m.material.dispose();}});
  renderer.setRenderTarget(was.rt);renderer.autoClear=was.auto;renderer.setClearColor(was.col,was.a);renderer.info.autoReset=was.info;if(gated)gate.on=true;if(keep){keep.material.dispose();cardKeep.delete(renderer);}return rt;
}
const DSPIN=(seed)=>((seed||0)%997)/997*6.2832,DETAIL_NEAR=20;   // m: default for meshDetailNear (meshDetail 'lod' draws full detail inside it, middle detail beyond)
export function treeMeshes(scene,uniforms,renderer){
  const samplesU={value:1},U=()=>({...uniforms,samples:samplesU});   // samples: the terrain test in the fragments (pass frames)
  let near=null,low=null,cards=null,dcards=null,dcardRT=null,geoNear=null,geoLow=null,detail=null,detailLoading=null,detailError=null;
  const state={trees:0,triangles:0,perTree:0,far:0,farTriangles:0,perFarTree:0,farMode:'traced',detailReady:false,detailFull:0,detailError:null};
  function loadDetail(){
    if(detail||detailLoading||detailError)return;
    detailLoading=import('./drive-tree-data.js').then(m=>{const d=m.default;detail={};for(const [k,tr] of Object.entries(d.trees))detail[k]=detailPool(scene,U(),tr,d.pictures);state.detailReady=true;detailLoading=null;})
      .catch(e=>{detailError=String(e&&e.message||e);state.detailError=detailError;detailLoading=null;});
  }
  return {
    state,
    samples(ss){samplesU.value=ss;},
    // trees: [{x, y, h, yaw}] near; far: {mode, trees: [{x, y, h, yaw, zc, rx, rz, nx, ny, row, tint}], texture}; holes: meshHoles
    update(trees,on,far,holes='off',detailMode='off',detailNear=DETAIL_NEAR,view=null,blend=false){
      if(!on){trees=[];far=null;}
      // meshDetail: near trees go to the baked ez-tree pools (broadleaf -> oak, conifer -> pine); until the data has loaded they draw as before
      let tris=null;
      if(detailMode!=='off'&&trees.length)loadDetail();
      if(detail){const b={};for(const k in detail)b[k]=[];
        if(detailMode!=='off')for(const tr of trees){const sp=tr.species==='conifer'?'conifer':'broadleaf',lv=detailMode==='full'||tr.dist<detailNear?'full':'mid';b[sp+'-'+lv].push(tr);}
        tris=0;let full=0;state.shown=0;for(const k in detail){state.shown+=detail[k].update(b[k],view)||0;tris+=b[k].length*detail[k].perTree;if(k.endsWith('-full'))full+=b[k].length;}state.detailFull=full;
        if(detailMode!=='off'){state.trees=trees.length;state.triangles=tris;trees=[];}}
      if(trees.length&&!near){geoNear=buildGeometry(2);state.perTree=geoNear.triangles;near=treePool(scene,U(),geoNear.geometry);}
      if(near)near.update(trees,holes);state.holes=holes;
      if(!(detail&&detailMode!=='off')){state.trees=trees.length;state.triangles=trees.length*state.perTree;}
      const mode=far&&far.trees.length?far.mode:'traced';state.farMode=mode;
      if(mode==='lowmesh'&&!low){geoLow=buildGeometry(0,6);state.perFarTree=geoLow.triangles;low=treePool(scene,U(),geoLow.geometry);}
      if(mode==='card'&&!cards)cards=cardPool(scene,U());
      if(low)low.update(mode==='lowmesh'?far.trees:[]);
      // the detailed trees' own far cards, once their data and pictures have loaded; the same turn per tree as its near mesh, so the change at the limit is small
      if(mode==='card'&&detailMode!=='off'&&!detail)loadDetail();
      const own=mode==='card'&&detailMode!=='off'&&!!detail&&(dcardRT||(dcardRT=bakeDetailCards(renderer,detail)));if(own==='building')dcardRT=null;state.farCards=own?'detail':'classic';
      if(own&&own!=='building'&&!dcards)dcards=cardPool(scene,U(),DCARD.views*DCARD.kinds.length);
      if(dcards)dcards.update(own?far.trees.map(q=>{const yaw=(q.yaw||0)+DSPIN(q.seed);if(blend)return {...blended(q,yaw,q.row>=8*D.Models.SPECIES[1].row?1:0),tint:[1,1,1]};const v=((Math.round((Math.atan2(.37-q.y,-2-q.x)-yaw)*4/Math.PI)%8)+8)%8,a=v*Math.PI/4+yaw;return {...q,nx:Math.cos(a),ny:Math.sin(a),row:(q.row>=8*D.Models.SPECIES[1].row?8:0)+v,tint:[1,1,1]};}):[],own&&own.texture,'off',blend);
      if(cards)cards.update(mode==='card'&&!own?(blend?far.trees.map(q=>blended(q,q.yaw||0,Math.floor(q.row/8))):far.trees):[],far&&far.texture,holes,blend);
      state.far=mode==='traced'?0:far.trees.length;state.farTriangles=mode==='lowmesh'?state.far*state.perFarTree:mode==='card'?state.far*2:0;
    },
    mask(on){const m=typeof on==='number'?on:on?1:0;for(const x of [near,low,cards,dcards,...(detail?Object.values(detail):[])])if(x)x.mask(m);},
    // lampShadows casters: near mesh trees as drawn; detailed trees with their species' middle-detail geometry (bark solid, leaves cut by the picture)
    casters(){const out=[];const q=near&&near.part();if(q&&q.count)out.push({key:'tree-near',geometry:q.geometry,matrix:q.matrix,count:q.count,cut:0});
      if(detail)for(const k in detail){const d=detail[k].part();if(!d.matrix||!d.count)continue;const mid=detail[k.replace('-full','-mid')].part();
        out.push({key:'tree-'+k+'-bark',geometry:mid.barkG,matrix:d.matrix,count:d.count,cut:0},{key:'tree-'+k+'-leaf',geometry:mid.leafG,matrix:d.matrix,count:d.count,pic:mid.pic,cut:1});}
      return out;},
    dispose(){for(const x of [near,low,cards,dcards,...(detail?Object.values(detail):[])])if(x)x.dispose();if(dcardRT)dcardRT.dispose();dcards=dcardRT=null;detail=null;for(const g of [geoNear,geoLow])if(g)g.geometry.dispose();near=low=cards=geoNear=geoLow=null;},
  };
}
