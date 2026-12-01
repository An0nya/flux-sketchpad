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
// One broadleaf at the origin, 9 m tall, yaw 0, as triangles. sphereLevel 2 = 320 triangles per leaf cluster.
function buildGeometry(sphereLevel){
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
      const v=[w[1]*u[2]-w[2]*u[1],w[2]*u[0]-w[0]*u[2],w[0]*u[1]-w[1]*u[0]],S=10,base=ids.length,slope=(pc.ra-pc.rb)/(2*pc.hl);
      for(let i=0;i<S;i++){const ang=i/S*2*Math.PI,rd=[0,1,2].map(j=>Math.cos(ang)*u[j]+Math.sin(ang)*v[j]),n=rd.map((x,j)=>x+w[j]*slope),nl=Math.hypot(...n),nn=n.map(x=>x/nl);
        vert(a.map((x,j)=>x+rd[j]*pc.ra),nn,bark);vert(b.map((x,j)=>x+rd[j]*pc.rb),nn,bark);}
      for(let i=0;i<S;i++){const a0=base+2*i,a1=base+2*((i+1)%S);idx.push(a0,a1,a0+1,a1,a1+1,a0+1);}
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('normal',new T.Float32BufferAttribute(nrm,3));g.setAttribute('surfaceId',new T.Float32BufferAttribute(ids,1));g.setIndex(idx);
  return {geometry:g,triangles:idx.length/3};
}
export function treeMeshes(scene,uniforms){
  let geo=null,mesh=null,local=null;const matrix=new T.Matrix4(),rotation=new T.Quaternion(),scale=new T.Vector3(),position=new T.Vector3(),zAxis=new T.Vector3(0,0,1);
  const state={trees:0,triangles:0,perTree:0};
  function ensure(n){
    if(!geo){geo=buildGeometry(2);state.perTree=geo.triangles;}
    if(mesh && mesh.instanceMatrix.count>=n)return;
    const cap=Math.max(64,n*2);
    if(mesh){scene.remove(mesh);mesh.dispose();mesh.material.dispose();}
    local={...uniforms,maskMode:{value:local?local.maskMode.value:0}};
    const material=new T.ShaderMaterial({uniforms:local,vertexShader:vertex,fragmentShader:fragment,depthTest:true,depthWrite:true,depthFunc:T.LessDepth,side:T.DoubleSide});
    mesh=new T.InstancedMesh(geo.geometry,material,cap);mesh.frustumCulled=false;scene.add(mesh);
  }
  return {
    state,
    // trees: [{x, y, h, yaw}] in this frame's axes
    update(trees,on){
      if(!on||!trees.length){if(mesh)mesh.count=0;state.trees=state.triangles=0;return;}
      ensure(trees.length);
      trees.forEach((tr,i)=>{const k=(tr.h||9)/9;position.set(tr.x,tr.y,0);rotation.setFromAxisAngle(zAxis,tr.yaw||0);scale.set(k,k,k);matrix.compose(position,rotation,scale);mesh.setMatrixAt(i,matrix);});
      mesh.count=trees.length;mesh.instanceMatrix.needsUpdate=true;state.trees=trees.length;state.triangles=trees.length*state.perTree;
    },
    mask(on){if(local)local.maskMode.value=typeof on==='number'?on:on?1:0;},
    dispose(){if(mesh){scene.remove(mesh);mesh.dispose();mesh.material.dispose();}if(geo)geo.geometry.dispose();mesh=null;geo=null;},
  };
}
