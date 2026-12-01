/* PROTOTYPE (option meshTrees, branch proto/mesh-trees, 11-30): near trees as one instanced triangle mesh instead of traced pieces.
   The mesh is the natural broadleaf (variant 0) tessellated once: cones -> tapered tubes, ellipsoids -> stretched spheres. Every near tree,
   conifers included, draws this one shape. Lighting is the same shade() the ground and the mesh cars use.
   The point of the prototype is the depth: the vertex shader writes the project's depth (distance / 5000, as the pass ribbon's depthZ does)
   and the fragment shader never writes gl_FragDepth or discards, so the GPU can reject hidden pixels before shading them.
   Not done (prototype): leaf holes, crown shading, translucency, species and variants, the 8 m card cross-fade, traffic shadows. */
import * as T from '../vendor/three/three.module.min.js';
import { ground } from './drive-three-shaders.js';
const D=globalThis.RF.Drive;
const lighting=ground.slice(0,ground.indexOf('vec4 roadFrame'));
const vertex=`uniform vec3 eye;uniform float tanH;uniform vec2 size;uniform mat3 carFromWorld;
attribute float surfaceId;varying float modelId;varying vec3 worldPoint,worldNormal;
void main(){vec4 p=instanceMatrix*vec4(position,1);modelId=surfaceId;worldPoint=p.xyz;worldNormal=mat3(instanceMatrix)*normal;
 vec3 q=carFromWorld*(p.xyz-eye);gl_Position=vec4(-q.y/tanH,q.z/(tanH*size.y/size.x),(2.0*min(.99999,length(p.xyz-eye)/5000.0)-1.0)*q.x,q.x);}
`;
const fragment=lighting+`
varying float modelId;varying vec3 worldPoint,worldNormal;uniform int maskMode;
void main(){vec3 p=worldPoint,n=normalize(worldNormal),ray=normalize(p-eye);float t=length(p-eye);
 if(dot(n,ray)>0.0)n=-n;int id=int(modelId+.5);
 if(maskMode==2){gl_FragColor=vec4(float(id),0,p.z,0);return;}
 if(maskMode>0){gl_FragColor=vec4(0,0,0,1);return;}
 vec3 color=shade(p,n,-ray,id);
 if(sigma>0.0){float T=exp(-sigma*t); color=color*T+vec3(ambient*0.012*(1.0+0.8*max(0.0,1.0-abs(ray.z)*8.0))*(1.0-T));}
 if(scatterSteps>0) color+=inScatter(ray,t,scatterJitter());
 if(haloOn>0) color+=haloScatter(t);
 gl_FragColor=vec4(color,1);
}`;

// meshFar 'card' (12-01): a far tree as a 2-triangle quad facing one of the 8 baked views, with the traced card's own texels
// (xy = normal offsets, w = material + 1 with AO in the fraction; the depth offset z is ignored). Alpha cut by discard.
const cardVertex=`uniform vec3 eye;uniform float tanH;uniform vec2 size;uniform mat3 carFromWorld;
attribute vec4 aC;attribute vec4 aD;attribute vec3 aT;varying vec2 vUv;varying vec3 worldPoint,cardN,tint;varying float row;
void main(){vec3 nn=vec3(aD.y,aD.z,0.0),tg=vec3(-nn.y,nn.x,0.0);vec3 p=aC.xyz+tg*position.x*aC.w+vec3(0,0,position.y*aD.x);
 vUv=position.xy*.5+.5;worldPoint=p;cardN=nn;row=aD.w;tint=aT;
 vec3 q=carFromWorld*(p-eye);gl_Position=vec4(-q.y/tanH,q.z/(tanH*size.y/size.x),(2.0*min(.99999,length(p-eye)/5000.0)-1.0)*q.x,q.x);}
`;
const cardFragment=()=>lighting+`
uniform sampler2D treeCard;uniform float cardRows;uniform int maskMode;varying vec2 vUv;varying vec3 worldPoint,cardN,tint;varying float row;
void main(){vec4 card=texture(treeCard,vec2(vUv.x,(vUv.y+row)/cardRows));if(card.w<.5)discard;
 int id=int(floor(card.w)-1.0+.5);float ao=fract(card.w)/0.9;vec3 tg=vec3(-cardN.y,cardN.x,0.0);
 vec3 n=normalize(cardN*sqrt(max(0.0,1.0-dot(card.xy,card.xy)))+tg*card.x+vec3(0,0,card.y));
 vec3 p=worldPoint,ray=normalize(p-eye);float t=length(p-eye);if(dot(n,ray)>0.0)n=-n;
 if(maskMode==2){gl_FragColor=vec4(float(id),0,p.z,0);return;}
 if(maskMode>0){gl_FragColor=vec4(0,0,0,1);return;}
 vec3 color=shade(p,n,-ray,id)*ao*(id==${D.MAT_KEYS.indexOf('foliage')}?tint:vec3(1));
 if(sigma>0.0){float T=exp(-sigma*t); color=color*T+vec3(ambient*0.012*(1.0+0.8*max(0.0,1.0-abs(ray.z)*8.0))*(1.0-T));}
 if(scatterSteps>0) color+=inScatter(ray,t,scatterJitter());
 if(haloOn>0) color+=haloScatter(t);
 gl_FragColor=vec4(color,1);
}`;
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
  let mesh=null,local=null;const matrix=new T.Matrix4(),rotation=new T.Quaternion(),scale=new T.Vector3(),position=new T.Vector3(),zAxis=new T.Vector3(0,0,1);
  function ensure(n){
    if(mesh && mesh.instanceMatrix.count>=n)return;
    const cap=Math.max(64,n*2);
    if(mesh){scene.remove(mesh);mesh.dispose();mesh.material.dispose();}
    local={...uniforms,maskMode:{value:local?local.maskMode.value:0}};
    const material=new T.ShaderMaterial({uniforms:local,vertexShader:vertex,fragmentShader:fragment,depthTest:true,depthWrite:true,depthFunc:T.LessDepth,side:T.DoubleSide});
    mesh=new T.InstancedMesh(geometry,material,cap);mesh.frustumCulled=false;scene.add(mesh);
  }
  return {
    update(trees){
      if(!trees.length){if(mesh)mesh.count=0;return;}
      ensure(trees.length);
      trees.forEach((tr,i)=>{const k=(tr.h||9)/9;position.set(tr.x,tr.y,0);rotation.setFromAxisAngle(zAxis,tr.yaw||0);scale.set(k,k,k);matrix.compose(position,rotation,scale);mesh.setMatrixAt(i,matrix);});
      mesh.count=trees.length;mesh.instanceMatrix.needsUpdate=true;
    },
    mask(on){if(local)local.maskMode.value=on;},
    dispose(){if(mesh){scene.remove(mesh);mesh.dispose();mesh.material.dispose();}mesh=null;},
  };
}
// meshFar 'card': one quad per far tree; per-instance centre + half width, half height + facing + atlas row, tint.
function cardPool(scene,uniforms){
  let mesh=null,geo=null,local=null,cap=0,aC,aD,aT;
  function ensure(n){
    if(mesh && cap>=n)return;
    cap=Math.max(256,n*2);
    if(mesh){scene.remove(mesh);geo.dispose();mesh.material.dispose();}
    geo=new T.InstancedBufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3));geo.setIndex([0,1,2,0,2,3]);
    aC=new T.InstancedBufferAttribute(new Float32Array(cap*4),4);aD=new T.InstancedBufferAttribute(new Float32Array(cap*4),4);aT=new T.InstancedBufferAttribute(new Float32Array(cap*3),3);
    geo.setAttribute('aC',aC);geo.setAttribute('aD',aD);geo.setAttribute('aT',aT);
    local={...uniforms,maskMode:{value:local?local.maskMode.value:0},treeCard:{value:null},cardRows:{value:D.Models.NATURAL_ROWS*8}};
    const material=new T.ShaderMaterial({uniforms:local,vertexShader:cardVertex,fragmentShader:cardFragment(),depthTest:true,depthWrite:true,depthFunc:T.LessDepth,side:T.DoubleSide});
    mesh=new T.Mesh(geo,material);mesh.frustumCulled=false;scene.add(mesh);
  }
  return {
    update(cards,texture){
      if(!cards.length||!texture){if(geo)geo.instanceCount=0;return;}
      ensure(cards.length);local.treeCard.value=texture;
      const c=aC.array,d=aD.array,t=aT.array;
      cards.forEach((q,i)=>{c.set([q.x,q.y,q.zc,q.rx],i*4);d.set([q.rz,q.nx,q.ny,q.row],i*4);t.set([q.tint[0],q.tint[1],q.tint[2]],i*3);});
      aC.needsUpdate=aD.needsUpdate=aT.needsUpdate=true;geo.instanceCount=cards.length;
    },
    mask(on){if(local)local.maskMode.value=on;},
    dispose(){if(mesh){scene.remove(mesh);geo.dispose();mesh.material.dispose();}mesh=null;},
  };
}
export function treeMeshes(scene,uniforms){
  let near=null,low=null,cards=null,geoNear=null,geoLow=null;
  const state={trees:0,triangles:0,perTree:0,far:0,farTriangles:0,perFarTree:0,farMode:'traced'};
  return {
    state,
    // trees: [{x, y, h, yaw}] near; far: {mode, trees: [{x, y, h, yaw, zc, rx, rz, nx, ny, row, tint}], texture}
    update(trees,on,far){
      if(!on){trees=[];far=null;}
      if(trees.length&&!near){geoNear=buildGeometry(2);state.perTree=geoNear.triangles;near=treePool(scene,uniforms,geoNear.geometry);}
      if(near)near.update(trees);
      state.trees=trees.length;state.triangles=trees.length*state.perTree;
      const mode=far&&far.trees.length?far.mode:'traced';state.farMode=mode;
      if(mode==='lowmesh'&&!low){geoLow=buildGeometry(0,6);state.perFarTree=geoLow.triangles;low=treePool(scene,uniforms,geoLow.geometry);}
      if(mode==='card'&&!cards)cards=cardPool(scene,uniforms);
      if(low)low.update(mode==='lowmesh'?far.trees:[]);
      if(cards)cards.update(mode==='card'?far.trees:[],far&&far.texture);
      state.far=mode==='traced'?0:far.trees.length;state.farTriangles=mode==='lowmesh'?state.far*state.perFarTree:mode==='card'?state.far*2:0;
    },
    mask(on){const m=typeof on==='number'?on:on?1:0;for(const x of [near,low,cards])if(x)x.mask(m);},
    dispose(){for(const x of [near,low,cards])if(x)x.dispose();for(const g of [geoNear,geoLow])if(g)g.geometry.dispose();near=low=cards=geoNear=geoLow=null;},
  };
}
