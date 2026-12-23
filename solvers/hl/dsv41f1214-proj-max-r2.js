/* Flux headlamp bench: dsv41f1214-proj-max-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41f1214-proj-max-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
(function(){
'use strict';
const D2R=Math.PI/180, R2D=180/Math.PI;
// lens normalized params (M=0.75 full-field design)
const LP=[0.40127454801513457, 1.4871506236416938, 2.7582836740949173, 0.0005000010609722145, 24.986831975920644, -19.43593709855905, -2.185832447738806, -0.6716566160335967, 6.712101508481661, 5.810566943296202, -2.484744133650352, -1.6648421442243464];
// radial mapping table phi(r) deg, dr=0.02
const PHI=[0.0142097, 0.515847, 1.02206, 1.5285, 2.03523, 2.54232, 3.04984, 3.55787, 4.06648, 4.57575, 5.08576, 5.59658, 6.10829, 6.62098, 7.13472, 7.64958, 8.16565, 8.68301, 9.20173, 9.72189, 10.2436, 10.7669, 11.2919, 11.8186, 12.3472, 12.8778, 13.4103, 13.945, 14.4818, 15.0209, 15.5624, 16.1063, 16.6527, 17.2017, 17.7534, 18.3078, 18.8651, 19.4254, 19.9886, 20.555, 21.1245, 21.6973, 22.2734, 22.853, 23.4361, 24.0227, 24.613, 25.2071, 25.8049, 26.4066, 27.0123, 27.6221, 28.2359, 28.854, 29.4764, 30.1032, 30.7345, 31.3705, 32.0114, 32.6573, 33.3086, 33.9656, 34.6288, 35.2991, 35.9773, 36.6651, 37.3648, 38.0803, 38.8186, 39.5952, 40.4634];
function phiAt(r){ const x=r/0.02, i=Math.floor(x); if(i<0) return 0; if(i>=PHI.length-1) return PHI[PHI.length-1]; const f=x-i; return PHI[i]*(1-f)+PHI[i+1]*f; }
function invPhi(deg){ if(!(deg>0)) return 0; let lo=0,hi=1.4; for(let k=0;k<36;k++){const m=(lo+hi)/2; if(phiAt(m)<deg) lo=m; else hi=m;} return (lo+hi)/2; }
function invMap(H,V){
  const d=RF.FarField.dirOf(H,V,'A');
  const sinp=Math.hypot(d[1],d[2]);
  const phi=Math.acos(Math.max(-1,Math.min(1,d[0])))*R2D;
  const r=invPhi(phi);
  if(sinp<1e-12) return [0,0];
  return [r*(-d[1])/sinp, r*(-d[2])/sinp];
}
function buildBase(input,cfg){
  const S=input.source.pos, p=cfg.p, x2=cfg.x2, rmax=cfg.rmax, f=cfg.f, A=cfg.A; const bx2=cfg.bowlX2!==undefined?cfg.bowlX2:x2;
  const alpha=(cfg.alpha||0)*D2R, beta=(cfg.beta||0)*D2R;
  const W=RF.V.norm([Math.cos(alpha)*Math.cos(beta), -Math.sin(beta), Math.sin(alpha)]);
  const q=p+bx2, e=(q-p)/(q+p), Rc=p*(1+e), k=-e*e;
  const vx=S[0]-p*W[0], vy=S[1]-p*W[1], vz=S[2]-p*W[2];
  const refl={type:'rev',id:'reflector',group:'A',O:[vx,vy,vz],W,ref:[0,0,1],
    seg:{kind:'conic',zv:0,R:Rc,k,r0:0,r1:rmax},front:-1,
    optics:{interaction:'reflect',reflectivity:((input.limits&&input.limits.reflectivity!==undefined)?input.limits.reflectivity:0.9),twoSided:false}};
  let idx=0; const x0=LP[idx++]; const NE=2; const thick=[LP[idx++],LP[idx++]], gap=LP[idx++];
  const R=[],K=[]; for(let i=0;i<4;i++){R.push(LP[idx++]);K.push(LP[idx++]);}
  const GL={interaction:'refract',reflectivity:0.9,ior:1.59,fresnelT:0.96,twoSided:false};
  const surfs=[refl]; let x=S[0]+x2+x0*f;
  for(let el=0;el<NE;el++){
    const R1=R[2*el],K1=K[2*el],R2=R[2*el+1],K2=K[2*el+1];
    const front1=R1>=0?1:-1, front2=R2>=0?-1:1;
    surfs.push({type:'rev',id:'lens'+el+'f',group:'L',O:[x,S[1],S[2]],W:[1,0,0],ref:[0,0,1],
      seg:{kind:'conic',zv:0,R:R1*f,k:K1,r0:0,r1:A*f},front:front1,optics:GL});
    x+=thick[el]*f;
    surfs.push({type:'rev',id:'lens'+el+'b',group:'L',O:[x,S[1],S[2]],W:[1,0,0],ref:[0,0,1],
      seg:{kind:'conic',zv:0,R:R2*f,k:K2,r0:0,r1:A*f},front:front2,optics:GL});
    if(el<NE-1) x+=gap*f;
  }
  // auxiliary curved facets to boost bench 2D12 points (image source to shield spots)
  if(cfg.aux!==false){
    const size=cfg.auxSize||3.5, dxP=cfg.auxDx!==undefined?cfg.auxDx:-4, off=cfg.auxOff||3;
    for(const Hsign of [-1,1]){
      const H=12*Hsign, Vv=-2;
      const d=RF.FarField.dirOf(H,Vv,'A'); const sinp=Math.hypot(d[1],d[2]); const phi=Math.acos(Math.max(-1,Math.min(1,d[0])))*R2D;
      const r=invPhi(phi);
      const qy=f*r*(-d[1])/sinp, qz=f*r*(-d[2])/sinp;
      const Q=[S[0]+x2, S[1]+qy, S[2]+qz];
      const xP=S[0]+x2+dxP; const tr=Math.hypot(qy,qz); const ty=qy/tr, tz=qz/tr;
      const P=[xP, S[1]+qy+off*ty, S[2]+qz+off*tz];
      const di=Math.hypot(Q[0]-P[0],Q[1]-P[1],Q[2]-P[2]);
      surfs.push({type:'facet',id:'aux'+(Hsign>0?'L':'R'),group:'A',P,S0:S.slice(),Z:Q,flat:false,di,clip:{kind:'rect',hx:size/2,hy:size/2},optics:{interaction:'reflect',reflectivity:((input.limits&&input.limits.reflectivity!==undefined)?input.limits.reflectivity:0.9),twoSided:false}});
    }
  }
  return {refl,lens:surfs.slice(1),surfs,S,p,x2,rmax,f,A};
}
function openGrid(input,base,rays){
  const scene={source:input.source,emitters:input.emitters||[],envelope:input.envelope,target:input.target,
    sim:{bounces:6,seed:input.seed|0,floor:0.01,res:10,autoRes:false,rays:rays},mode:'D'};
  const all=base.surfs.concat(input.fixed||[]);
  const P=RF.Engine.prepare(scene,all);
  const win=input.spec.window.slice();
  const opts={win,step:0.1,conv:input.spec.conv||'A',distance:Infinity,centre:input.source.pos.slice()};
  P.ffStreams=[opts];
  const N=rays|0; const ctx=RF.Engine.newCtx(P,N,0); RF.Engine.traceRange(ctx,0,N); ctx.next=N; ctx.done=true;
  return RF.FarField.build(ctx,opts);
}

function boxRect(H0,H1,V0,V1,f){
  let y0=1e9,y1=-1e9,z0=1e9,z1=-1e9;
  for(const H of [H0,0.5*(H0+H1),H1]) for(const V of [V0,0.5*(V0+V1),V1]){
    const q=invMap(H,V); const y=q[0]*f,z=q[1]*f;
    y0=Math.min(y0,y); y1=Math.max(y1,y); z0=Math.min(z0,z); z1=Math.max(z1,z);
  }
  return {y0,y1,z0,z1};
}
const PATCH_DEFS=[
  {id:'p4L', H:[-5.5,-2.8], V:[-0.15,0.75], target:300},
  {id:'p8L', H:[-9.8,-6.2], V:[-0.15,0.75], target:180},
  {id:'p05R',H:[0.5,3.6],   V:[0.05,0.95],  target:1100},
  {id:'p15R',H:[0.5,3.6],   V:[1.05,1.95],  target:500},
  {id:'p2L', H:[-6.0,-2.5], V:[1.35,2.65],  target:350},
  {id:'p4UL',H:[-10.2,-5.8],V:[3.2,4.8],    target:180},
  {id:'p4UR',H:[5.8,10.2],  V:[3.2,4.8],    target:180},
];
function buildMask(input,base,cfg,openG){
  const S=base.S, f=base.f, x2=base.x2, env=input.envelope;
  const R_env=Math.min(env.half[1], Math.abs(env.half[2]!==undefined?env.half[2]:env.half[1]));
  const xm=S[0]+x2;
  const oi=(H,V,k)=>{ const r=RF.FarField.intensityAt(openG,H,V,k||0.8,k||0.8); return Math.max(1,r.cd); };
  const Vcut=cfg.Vcut!==undefined?cfg.Vcut:-0.25;
  const Vmain=cfg.Vmain!==undefined?cfg.Vmain:-1.78;
  const V2lo=cfg.V2lo!==undefined?cfg.V2lo:-2.45;   // more negative
  const V2hi=cfg.V2hi!==undefined?cfg.V2hi:-1.74;   // less negative
  const H2a=cfg.H2a!==undefined?cfg.H2a:7.5, H2b=cfg.H2b!==undefined?cfg.H2b:17.0;
  const VfgTop=cfg.VfgTop!==undefined?cfg.VfgTop:-2.0;
  const VfgBot=cfg.VfgBot!==undefined?cfg.VfgBot:-4.4;
  const Hmax=cfg.Hmax!==undefined?cfg.Hmax:25.0;
  const Hwing=cfg.Hwing!==undefined?cfg.Hwing:11.0;
  const VwingBot=cfg.VwingBot!==undefined?cfg.VwingBot:-4.2;
  const zcut=invMap(0,Vcut)[1]*f;
  const zMain=invMap(0,Vmain)[1]*f;
  // y half-width covering all angular needs
  let yEdge=0;
  for(const H of [-Hmax,-H2b,-H2a,0,H2a,H2b,Hmax]) for(const V of [Vcut,Vmain,V2hi,V2lo,VfgTop,VfgBot]) yEdge=Math.max(yEdge,Math.abs(invMap(H,V)[0]*f));
  yEdge*=1.01;
  const s=Math.min(R_env*0.97/Math.SQRT2, Math.max(yEdge+2,0.66*R_env));
  const Rmax=R_env*0.97;
  // 2D full-open side boxes
  const r2L=boxRect(-H2b,-H2a,V2lo,V2hi,f);
  const r2R=boxRect(H2a,H2b,V2lo,V2hi,f);
  // columns partition [-yEdge,yEdge]
  const cols=[];
  const addCol=(y0,y1,type,Hc,H0,H1)=>{ if(y1-y0>1e-4) cols.push({y0,y1,type,Hc,H0,H1}); };
  const yw=invMap(Hwing,-2)[0]*f;
  addCol(-yEdge, -yw, 'wing', -0.5*(Hmax+Hwing), -Hmax,-Hwing);
  addCol(-yw, r2L.y1, 'two', -0.5*(Hwing+H2a), -Hwing,-H2a);
  addCol(r2L.y1, r2R.y0, 'center', 0, -H2a,H2a);
  addCol(r2R.y0, yw, 'two', 0.5*(Hwing+H2a), H2a,Hwing);
  addCol(yw, yEdge, 'wing', 0.5*(Hmax+Hwing), Hwing,Hmax);
  const surfaces=[];
  const ABS={interaction:'absorb',reflectivity:0,ior:1,fresnelT:1,twoSided:true};
  let rid=0;
  const addRect=(y0,y1,z0,z1,tag)=>{
    if(y1-y0<1e-5||z1-z0<1e-5) return;
    const yy0=S[1]+y0, yy1=S[1]+y1, zz0=S[2]+z0, zz1=S[2]+z1;
    surfaces.push({type:'plane',id:'mask'+(rid++),group:'M',P:[xm,yy0,zz0],n:[1,0,0],
      clip:{kind:'poly',pts3:[[xm,yy0,zz0],[xm,yy1,zz0],[xm,yy1,zz1],[xm,yy0,zz1]]},optics:ABS});
  };
  // 1) outside yEdge left/right full height
  addRect(-s,-yEdge,-s,s,'sideL');
  addRect(yEdge,s,-s,s,'sideR');
  // 2) top band z[-s,zcut] minus sign patch holes (scanline)
  const holes=[];
  const dutyInfo=[];
  for(const pd of PATCH_DEFS){
    let r=boxRect(pd.H[0],pd.H[1],pd.V[0],pd.V[1],f);
    // clip to top band z<=zcut
    r.z1=Math.min(r.z1,zcut-0.001);
    if(r.z1<=r.z0+1e-4||r.y1<=r.y0+1e-4){ continue; }
    const Hc=0.5*(pd.H[0]+pd.H[1]), Vc=0.5*(pd.V[0]+pd.V[1]);
    const op=oi(Hc,Vc,0.8);
    let duty=Math.min(0.95,Math.max(0.002,pd.target/op));
    dutyInfo.push({id:pd.id,Hc,Vc,openI:op,target:pd.target,duty});
    const Vspan=pd.V[1]-pd.V[0];
    const K=Math.max(4,Math.min(16,Math.round(Vspan/0.18)));
    const pz=(r.z1-r.z0)/K;
    for(let k=0;k<K;k++){
      const za=r.z0+k*pz+0.5*(1-duty)*pz;
      const zb=za+duty*pz;
      if(zb>za+1e-6) holes.push({y0:r.y0,y1:r.y1,z0:za,z1:zb});
    }
  }
  // scanline top band
  const zset=new Set([-s,zcut]);
  for(const h of holes){ if(h.z0>-s&&h.z0<zcut) zset.add(h.z0); if(h.z1>-s&&h.z1<zcut) zset.add(h.z1); }
  const zs=Array.from(zset).filter(z=>z>=-s&&z<=zcut).sort((a,b)=>a-b);
  const bands=[];
  for(let i=0;i+1<zs.length;i++){
    const za=zs[i],zb=zs[i+1]; if(zb-za<1e-7) continue;
    const zm=0.5*(za+zb);
    const open=[];
    for(const h of holes) if(h.z0<zm&&zm<h.z1) open.push([Math.max(-yEdge,h.y0),Math.min(yEdge,h.y1)]);
    open.sort((a,b)=>a[0]-b[0]);
    const blocked=[]; let cur=-yEdge;
    for(const [a,b] of open){ if(a>cur+1e-7) blocked.push([cur,Math.min(yEdge,a)]); cur=Math.max(cur,b); }
    if(cur<yEdge-1e-7) blocked.push([cur,yEdge]);
    const key=JSON.stringify(blocked.map(q=>[+q[0].toFixed(4),+q[1].toFixed(4)]));
    if(bands.length && bands[bands.length-1].key===key && Math.abs(bands[bands.length-1].zb-za)<1e-8){ bands[bands.length-1].zb=zb; }
    else bands.push({blocked,key,za,zb});
  }
  for(const b of bands) for(const q of b.blocked) addRect(q[0],q[1],b.za,b.zb,'top');
  // 2b) main-beam patches for max-limited rows (e.g. 0.86D 3.5L <= 12000 cd)
  const capPatches=cfg.capPatches||[{id:'cap86L',H:[-5.2,-2.2],V:[-1.25,-0.45],target:cfg.cap86!==undefined?cfg.cap86:9000}];
  for(const pd of capPatches){
    const r=boxRect(pd.H[0],pd.H[1],pd.V[0],pd.V[1],f);
    let z0=Math.max(r.z0,zcut), z1=Math.min(r.z1,zMain);
    if(z1<=z0+1e-4) continue;
    const Hc=0.5*(pd.H[0]+pd.H[1]), Vc=0.5*(pd.V[0]+pd.V[1]);
    const op=oi(Hc,Vc,0.8);
    const duty=Math.min(1,Math.max(0.002,pd.target/op));
    dutyInfo.push({id:pd.id,Hc,Vc,openI:op,target:pd.target,duty});
    if(duty<0.999){
      const K=Math.max(3,Math.min(10,Math.round(Math.abs(pd.V[1]-pd.V[0])/0.2)));
      const pz=(z1-z0)/K, bw=(1-duty)*pz;
      if(bw>1e-6) for(let k=0;k<K;k++) addRect(r.y0,r.y1,z0+k*pz,z0+k*pz+bw,'beamcap');
    }
  }
  // 3) below main band, per column
  for(const c of cols){
    if(c.type==='wing'){
      const zbot=invMap(c.Hc,VwingBot)[1]*f;
      if(s>zbot+1e-5) addRect(c.y0,c.y1,zbot,s,'botWing');
      continue;
    }
    let ztopFg, zbotFg;
    if(c.type==='two'){
      // 2D full-open box z from r2L/r2R z0..z1; ensure connected with main band
      const rr=(c.Hc<0?r2L:r2R);
      const z2t=rr.z0, z2b=rr.z1;
      if(z2t>zMain+1e-5) addRect(c.y0,c.y1,zMain,z2t,'gap2d');
      ztopFg=z2b;
      zbotFg=invMap(c.Hc,VfgBot)[1]*f;
    } else {
      ztopFg=invMap(c.Hc,VfgTop)[1]*f;
      zbotFg=invMap(c.Hc,VfgBot)[1]*f;
      if(ztopFg>zMain+1e-5) addRect(c.y0,c.y1,zMain,ztopFg,'gapMain');
      if(c.type==='center' && cfg.fgCenterUp>0){
        const z2b=invMap(0,V2lo)[1]*f;
        if(z2b>ztopFg+1e-4){
          const upT=cfg.fgCenterUp, opU=oi(c.Hc,0.5*(V2lo+VfgTop),0.8);
          const dU=Math.min(0.95,Math.max(0.002,upT/opU));
          dutyInfo.push({id:'fg_centerUp',Hc:c.Hc,openI:opU,target:upT,duty:dU});
          const Ku=3, pzu=(z2b-ztopFg)/Ku, bw=(1-dU)*pzu;
          if(bw>1e-6) for(let k=0;k<Ku;k++) addRect(c.y0,c.y1,ztopFg+k*pzu,ztopFg+k*pzu+bw,'fgU');
          ztopFg=z2b;
        }
      }
    }
    if(zbotFg<ztopFg+1e-4) zbotFg=ztopFg+0.1;
    // foreground slit band target
    const target=c.type==='center'?(cfg.fgCenter!==undefined?cfg.fgCenter:450):(cfg.fgTwo!==undefined?cfg.fgTwo:450);
    const op=oi(c.Hc,-3.2,0.8);
    let duty=Math.min(0.95,Math.max(0.002,target/op));
    dutyInfo.push({id:'fg_'+c.type+c.Hc,Hc:c.Hc,openI:op,target,duty});
    const spanZ=zbotFg-ztopFg;
    const Vspan=Math.abs(VfgBot-(c.type==='two'?V2lo:(cfg.fgCenterUp>0?V2lo:VfgTop)));
    const K=Math.max(6,Math.min(18,Math.round(Vspan/0.2)));
    const pz=spanZ/K;
    const bgW=(1-duty)*pz;
    if(bgW>1e-6) for(let k=0;k<K;k++) addRect(c.y0,c.y1,ztopFg+k*pz,ztopFg+k*pz+bgW,'fg');
    // bottom blocker
    if(s>zbotFg+1e-5) addRect(c.y0,c.y1,zbotFg,s,'bot');
  }
  // 4) outer annulus ring
  if(Rmax>s+0.2){
    surfaces.push({type:'rev',id:'maskRing',group:'M',O:[xm,S[1],S[2]],W:[1,0,0],ref:[0,0,1],
      seg:{kind:'line',z0:0,r0:s*0.999,z1:0,r1:Rmax},front:1,optics:ABS});
  }
  return {surfaces,dutyInfo,yEdge,zcut,zMain,r2L,r2R,cols};
}
RF.Solvers.register({id:'projector-low',name:'Projector low beam',version:'1.0',modes:['paint'],
 settings:[{key:'minDistance',label:'Min facet distance (mm)',type:'number',min:0,step:0.5,default:0}],
 solve(input,settings,tools){
  const fixed=(input.fixed||[]);
  const capped=!!(input.source && input.source.obscuration) || fixed.some(s=>s && (s.id==='Mcap'||(s.optics && s.optics.interaction==='absorb')));
  const auxPick=capped?{auxDx:-12,auxOff:8,auxSize:8.0}:{auxDx:-14,auxOff:9,auxSize:10.5};
  const maxR=(input.limits && input.limits.maxFacets)||10;
  const cfg0=Object.assign({p:24,x2:99,bowlX2:97.5,rmax:53.9,f:12,A:2.0,alpha:0.35,beta:0,
    Hmax:25,fgCenter:550,fgTwo:800,fgCenterUp:0,cap86:9000},auxPick);
  if(maxR<3) cfg0.aux=false;
  const env=input.envelope, S=input.source.pos;
  const ex0=env.center[0]-env.half[0], ex1=env.center[0]+env.half[0];
  const xback=S[0]-ex0, xfront=ex1-S[0];
  const R_env=Math.min(env.half[1], env.half[2]!==undefined?env.half[2]:env.half[1]);
  const k=cfg0.k!==undefined?cfg0.k:Math.max(0.35,Math.min(R_env/60, xfront/208.5, (xback-1.0)/24));
  const cfg=Object.assign({},cfg0,{
    p:cfg0.p*k, x2:cfg0.x2*k, bowlX2:cfg0.bowlX2*k, rmax:Math.min(cfg0.rmax*k, R_env*0.92),
    f:cfg0.f, auxDx:cfg0.auxDx*k, auxOff:cfg0.auxOff*k, auxSize:cfg0.auxSize*k, k
  });
  let base; try { base=buildBase(input,cfg); } catch(e){ cfg.rmax*=0.98; base=buildBase(input,cfg); }
  const openG=openGrid(input,base,cfg.openRays||400000);
  const mask=buildMask(input,base,cfg,openG);
  return {surfaces:base.surfs.concat(mask.surfaces),intent:[],notes:[],needs:{bounces:6}};
 }
});
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
