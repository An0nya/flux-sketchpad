/* Flux headlamp bench: dsv41f1214-hl-v15-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41f1214-hl-v15-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js — faceted low-beam reflector for single-filament halogen bulbs.
 * Self-contained RF.Solvers registration; uses only RF modules available in js/solver-env.js.
 */
(function () {
'use strict';
const V = RF.V, Geo = RF.Geo, D2R = Math.PI / 180;
function fitSurfacePoints(fq,P,n,pts,flat){
 const V0=RF.V, Geo0=RF.Geo; const ex=V0.inPlane(n,[0,1,0]).slice(); if(!(Math.hypot(ex[0],ex[1],ex[2])>1e-9)) return [];
 const ey=V0.cross(n,ex);
 const lpts=pts.map(q=>{const d=V0.sub(q,P); return [V0.dot(d,ex),V0.dot(d,ey)];});
 let cx=0,cy=0; for(const q of lpts){cx+=q[0];cy+=q[1];} cx/=lpts.length; cy/=lpts.length;
 const x0=Math.min(...lpts.map(q=>q[0])), x1=Math.max(...lpts.map(q=>q[0])), y0=Math.min(...lpts.map(q=>q[1])), y1=Math.max(...lpts.map(q=>q[1]));
 const inside=(x,y)=>{let sg=0; for(let i=0;i<lpts.length;i++){const a=lpts[i],b=lpts[(i+1)%lpts.length]; const cr=(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]); if(Math.abs(cr)<1e-12)continue; const s=cr>0?1:-1; if(!sg)sg=s; else if(s!==sg) return false;} return true;};
 const loc=[[cx,cy]]; for(const q of lpts) loc.push(q); for(let i=0;i<lpts.length;i++){const a=lpts[i],b=lpts[(i+1)%lpts.length]; loc.push([(a[0]+b[0])/2,(a[1]+b[1])/2]);}
 for(let i=0;i<3;i++)for(let j=0;j<3;j++){const x=x0+(i+0.5)/3*(x1-x0),y=y0+(j+0.5)/3*(y1-y0); if(inside(x,y))loc.push([x,y]);}
 const out=[]; for(const [lx,ly] of loc){ const base=[P[0]+ex[0]*lx+ey[0]*ly,P[1]+ex[1]*lx+ey[1]*ly,P[2]+ex[2]*lx+ey[2]*ly]; if(flat){out.push(base);continue;} const roots=Geo0.quadricRay(fq.A,fq.b,P,base,n).filter(t=>isFinite(t)); if(!roots.length) continue; const z=roots.reduce((m,t)=>Math.abs(t)<Math.abs(m)?t:m,roots[0]); out.push(V0.madd(base,n,z)); } return out;
}
function fitInside(env,S0,keep,fq,P,n,pts,flat){ const xs=fitSurfacePoints(fq,P,n,pts,flat); if(xs.length<pts.length) return false; for(const q of xs){ if(!Geo.envInside(env,q,-0.0015)) return false; if(V.dist(q,S0)<keep+0.08) return false; } return true; }

// ---- source sample points (skin) for footprint estimation
function sourceDirPts(src){ const fr=RF.Source.frame(src), pts=[]; const R=src.radius,L=src.length,N=10,M=12;
 for(let i=0;i<N;i++) for(let j=0;j<M;j++){ const a=2*Math.PI*(i+0.5)/N, h=(j/(M-1)-0.5)*L; const n=[Math.cos(a)*fr.u[0]+Math.sin(a)*fr.v[0],Math.cos(a)*fr.u[1]+Math.sin(a)*fr.v[1],Math.cos(a)*fr.u[2]+Math.sin(a)*fr.v[2]];
   pts.push(V.add(src.pos,V.add(V.mul(n,R),V.mul(fr.a,h)))); }
 for(const sg of [-1,1]) for(let i=0;i<16;i++){const a=2*Math.PI*i/16; for(const rr of [0.5,1]){ const cu=R*rr*Math.cos(a),cv=R*rr*Math.sin(a); pts.push(V.add(src.pos,V.add(V.mul(fr.a,sg*L/2),V.add(V.mul(fr.u,cu),V.mul(fr.v,cv)))));}}
 return pts;
}
function footprint(src,srcPts,S0,P,n,conv){ // returns hv bounds and also per-H top approx by sampling
 let vmin=1e9,vmax=-1e9,hmin=1e9,hmax=-1e9; const arr=[];
 for(const q of srcPts){ let d=V.norm(V.sub(P,q)); const c=V.dot(d,n); d=V.sub(d,V.mul(n,2*c)); const hv=RF.FarField.hvOf(d,conv); if(isFinite(hv[0])){arr.push(hv); if(hv[1]<vmin)vmin=hv[1]; if(hv[1]>vmax)vmax=hv[1]; if(hv[0]<hmin)hmin=hv[0]; if(hv[0]>hmax)hmax=hv[0];} }
 return {vmin,vmax,hmin,hmax,arr};
}
function makeCells(sc,N,opt={}){
 const S0=sc.source.pos.slice(), env=sc.envelope, keep=(env.keepOut||5), conv=sc.modeD.conv||'A';
 const thMin=(opt.thMin||92)*D2R, thMax=(opt.thMax||176)*D2R;
 // equal solid angle bands in cos(theta): cos uniform from cos thMin to cos thMax (note thMax near176)
 const c0=Math.cos(thMin), c1=Math.cos(thMax); // c1<c0
 // choose bands counts adaptively: total N; band area proportional |dc|, but φ count ~ sqrt? allocate by sqrt area? simply fill grid bands=ceil(sqrt(N/2))
 const nb=opt.nb||8; const bands=[];
 let areaTotal=c0-c1; // positive
 // choose nb bands equal cos interval
 for(let i=0;i<nb;i++){
  const ca=c0+(c1-c0)*i/nb, cb=c0+(c1-c0)*(i+1)/nb; // ca>cb
  const th0=Math.acos(ca), th1=Math.acos(cb); // th0<th1
  const thc=(th0+th1)/2; const sinm=Math.sin(thc);
  bands.push({i,th0,th1,thc,ca,cb,sinm});
 }
 // allocate number of phi cells proportional to band area * sin? area = (c0-c1)/nb constant; but cell shape: want roughly square: arc θ width ~ (th1-th0), φ width ~ sinθ * dφ; equal -> nφ ∝ sinθ / dθ.
 let totalW=0; for(const b of bands){ b.dth=b.th1-b.th0; b.w=Math.max(0.2, b.sinm / Math.max(0.05,b.dth)); totalW+=b.w; }
 let counts=bands.map(b=>Math.max(1, Math.round(N*b.w/totalW)));
 // adjust to N
 let sum=counts.reduce((a,b)=>a+b,0); let guard=0;
 while(sum<N && guard++<1000){ let best=0,bs=-1; for(let i=0;i<counts.length;i++){ const sc=(bands[i].sinm/(counts[i]+1))/(bands[i].dth||1); if(sc>bs){bs=sc;best=i;} } counts[best]++; sum++; }
 while(sum>N && guard++<2000){ let best=-1,bs=1e9; for(let i=0;i<counts.length;i++){ if(counts[i]>1){ const val=bands[i].sinm/counts[i]; if(val<bs){bs=val;best=i;} } } if(best<0)break; counts[best]--; sum--; }
 if(opt.phiAlign && N%2===0){
  // make every band count even (>=2), then adjust in pairs
  for(let i=0;i<counts.length;i++){ counts[i]=Math.max(2, counts[i] - (counts[i]%2)); }
  let sm=counts.reduce((a,b)=>a+b,0); let guard2=0;
  while(sm<N && guard2++<1000){ let best=0,bs=-1; for(let i=0;i<counts.length;i++){ const sc=bands[i].sinm/(counts[i]+2)/(bands[i].dth||1); if(sc>bs){bs=sc;best=i;} } counts[best]+=2; sm+=2; }
  while(sm>N && guard2++<2000){ let best=-1,bs=1e9; for(let i=0;i<counts.length;i++) if(counts[i]>2){ const val=bands[i].sinm/counts[i]; if(val<bs){bs=val;best=i;} } if(best<0)break; counts[best]-=2; sm-=2; }
 }
 const cells=[];
 for(const [bi,b] of bands.entries()){
  const nP=counts[bi]; const poff=opt.phiAlign ? -Math.PI/nP : 0;
  for(let ip=0;ip<nP;ip++){
   const ph0=poff+2*Math.PI*ip/nP, ph1=ph0+2*Math.PI/nP, phc=(ph0+ph1)/2;
   const dirTP=(th,ph)=>[Math.cos(th),Math.sin(th)*Math.cos(ph),Math.sin(th)*Math.sin(ph)];
   const dC=dirTP(b.thc,phc);
   cells.push({bi,ip,nP,th0:b.th0,th1:b.th1,ph0,ph1,thc:b.thc,phc,dC,corners:[[b.th0,ph0],[b.th1,ph0],[b.th1,ph1],[b.th0,ph1]].map(([t,p])=>dirTP(t,p))});
  }
 }
 return cells;
}
function fitCell(sc,cell,aim,opt={}){
 const S0=sc.source.pos.slice(), env=sc.envelope, keep=(env.keepOut||5), margin=opt.margin!==undefined?opt.margin:0.5, conv=sc.modeD.conv||'A';
 const dAim=RF.FarField.dirOf(aim[0],aim[1],conv);
 let tmax=Geo.envInterval(env,S0,cell.dC)[1];
 let t=Math.min(tmax*0.88*(opt.tMul||1), tmax-margin*2, opt.tCap||Infinity); if(!(t>keep+1)) t=tmax*0.8*(opt.tMul||1);
 for(let tries=0;tries<40 && t>keep+0.5;tries++,t*=0.93){
  const P=V.add(S0,V.mul(cell.dC,t));
  if(!Geo.envInside(env,P,margin*0.4) || V.dist(P,S0)<keep+0.2) continue;
  const Z=V.add(P,V.mul(dAim,25000)); const fq=Geo.facetQuadric(P,S0,Z,1e300); const n=fq.n;
  // check flat corner intersections inside env with margin
  let ok=true; const pts=[];
  for(const dc of cell.corners){
   const den=V.dot(n,dc), tf=den!==0?V.dot(n,V.sub(P,S0))/den:NaN;
   if(!(den<0) || !(tf>0) || !(tf<1e5)){ok=false;break;}
   // curved facet intersection root near tf
   const roots=Geo.quadricRay(fq.A,fq.b,P,S0,dc).filter(r=>r>0&&isFinite(r));
   if(!roots.length){ok=false;break;}
   const r=roots.reduce((m,x)=>Math.abs(x-tf)<Math.abs(m-tf)?x:m,roots[0]);
   const q=V.madd(S0,dc,r);
   if(!Geo.envInside(env,q,0) || V.dist(q,S0)<keep || Geo.envExcess(env,q)>0){ok=false;break;}
   pts.push(q);
  }
  if(ok && pts.every(q=>Geo.envInside(env,q,-1e-6)) && fitInside(env,S0,keep,fq,P,n,pts,false)) return {P,n,Z,pts,t,fq};
 }
 return null;
}
function fitFlat(sc,cell,aim,opt={}){
 const S0=sc.source.pos.slice(), env=sc.envelope, keep=(env.keepOut||5), margin=opt.margin!==undefined?opt.margin:0.5, conv=sc.modeD.conv||'A';
 const dAim=RF.FarField.dirOf(aim[0],aim[1],conv);
 let tmax=Geo.envInterval(env,S0,cell.dC)[1];
 let t=Math.min(tmax*0.85*(opt.tMul||1), tmax-margin*2, opt.tCap||Infinity); if(!(t>keep+1)) t=tmax*0.75*(opt.tMul||1);
 for(let tries=0;tries<40 && t>keep+0.5;tries++,t*=0.93){
  const P=V.add(S0,V.mul(cell.dC,t));
  if(!Geo.envInside(env,P,0) || V.dist(P,S0)<keep+0.2) continue;
  const Z=V.add(P,V.mul(dAim,25000)); const fq=Geo.facetQuadric(P,S0,Z,null); const n=fq.n;
  let ok=true; const pts=[];
  for(const dc of cell.corners){
   const den=V.dot(n,dc); const tf=den<0?V.dot(n,V.sub(P,S0))/den:NaN;
   if(!(den<0) || !(tf>0) || !(tf<1e6)){ok=false;break;}
   const q=V.madd(S0,dc,tf);
   if(!Geo.envInside(env,q,0) || V.dist(q,S0)<keep) {ok=false;break;}
   pts.push(q);
  }
  if(ok && fitInside(env,S0,keep,fq,P,n,pts,true)) return {P,n,Z,pts,t,flat:true,fq};
 }
 return null;
}
function fitToric(sc,cell,aimSpec,opt={}){
 const S0=sc.source.pos.slice(), env=sc.envelope, keep=(env.keepOut||5), margin=opt.margin!==undefined?opt.margin:0.5, conv=sc.modeD.conv||'A';
 const dAim=RF.FarField.dirOf(aimSpec.h,aimSpec.v,conv);
 const vg=aimSpec.vg||[0,0], ax=aimSpec.ax||[0,1,0];
 let tmax=Geo.envInterval(env,S0,cell.dC)[1];
 let t=Math.min(tmax*0.85*(opt.tMul||1), tmax-margin*2, opt.tCap||Infinity); if(!(t>keep+1)) t=tmax*0.75*(opt.tMul||1);
 for(let tries=0;tries<40 && t>keep+0.5;tries++,t*=0.93){
  const P=V.add(S0,V.mul(cell.dC,t));
  if(!Geo.envInside(env,P,0) || V.dist(P,S0)<keep+0.2) continue;
  const Z=V.add(P,V.mul(dAim,25000)); const fq=Geo.facetQuadric2(P,S0,Z,vg,ax); const n=fq.n;
  let ok=true; const pts=[];
  for(const dc of cell.corners){
   const den=V.dot(n,dc); const tf=den<0?V.dot(n,V.sub(P,S0))/den:NaN;
   if(!(den<0) || !(tf>0) || !(tf<1e6)){ok=false;break;}
   const roots=Geo.quadricRay(fq.A,fq.b,P,S0,dc).filter(r=>r>0&&isFinite(r));
   if(!roots.length){ok=false;break;}
   const r=roots.reduce((m,x)=>Math.abs(x-tf)<Math.abs(m-tf)?x:m,roots[0]);
   const q=V.madd(S0,dc,r);
   if(!Geo.envInside(env,q,0) || V.dist(q,S0)<keep) {ok=false;break;}
   pts.push(q);
  }
  if(ok && fitInside(env,S0,keep,fq,P,n,pts,false)) return {P,n,Z,pts,t,vg,ax,fq};
 }
 return null;
}
function topOffFor(sc,srcPts,S0,P,n,aim,conv,opt={}){
 // footprint relative to aim; upper envelope max V (optionally within horizontal window around Htarget)
 const fp=footprint(sc.source,srcPts,S0,P,n,conv);
 let vmax=fp.vmax;
 if(opt.winH){ const hs=opt.winH; let vv=-1e9; for(const [h,v] of fp.arr) if(Math.abs(h-aim[0])<=hs) vv=Math.max(vv,v); if(vv>-1e8) vmax=vv; }
 return {topOff:vmax-aim[1], botOff:fp.vmin-aim[1], hmin:fp.hmin-aim[0], hmax:fp.hmax-aim[0], w:fp.hmax-fp.hmin, h:fp.vmax-fp.vmin, fp};
}
function exactFootprint(sc,srcPts,S0,fit,conv){
 const {P,n,fq,pts}=fit; const V=RF.V, Geo=RF.Geo;
 const ex=RF.V.inPlane(n,[0,1,0]).slice(); const ey=V.cross(n,ex);
 // local polygon coords
 const lpts=pts.map(q=>{const d=V.sub(q,P);return [V.dot(d,ex),V.dot(d,ey)];});
 let cx=0,cy=0; for(const q of lpts){cx+=q[0];cy+=q[1];} cx/=lpts.length;cy/=lpts.length;
 const samples=[[cx,cy]];
 for(let i=0;i<lpts.length;i++){ const a=lpts[i], b=lpts[(i+1)%lpts.length]; samples.push(a,[(a[0]+b[0])/2,(a[1]+b[1])/2], [cx+(a[0]-cx)*0.5,cy+(a[1]-cy)*0.5]); }
 const Xs=[];
 for(const [lx,ly] of samples){
  const base=[P[0]+ex[0]*lx+ey[0]*ly,P[1]+ex[1]*lx+ey[1]*ly,P[2]+ex[2]*lx+ey[2]*ly];
  if(fit.flat){ Xs.push({X:base,n}); continue; }
  const roots=Geo.quadricRay(fq.A,fq.b,P,base,n).filter(t=>isFinite(t));
  if(!roots.length) continue;
  const z=roots.reduce((m,t)=>Math.abs(t)<Math.abs(m)?t:m,roots[0]);
  const X=V.madd(base,n,z);
  let g=V.add(V.mul([fq.A[0]* (X[0]-P[0])+fq.A[1]*(X[1]-P[1])+fq.A[2]*(X[2]-P[2]), fq.A[3]*(X[0]-P[0])+fq.A[4]*(X[1]-P[1])+fq.A[5]*(X[2]-P[2]), fq.A[6]*(X[0]-P[0])+fq.A[7]*(X[1]-P[1])+fq.A[8]*(X[2]-P[2])],2),fq.b);
  const gl=Math.hypot(...g); if(!(gl>0)) continue; g=g.map(x=>x/gl);
  if(V.dot(g,V.sub(S0,X))<0) g=g.map(x=>-x);
  Xs.push({X,n:g});
 }
 let vmin=1e9,vmax=-1e9,hmin=1e9,hmax=-1e9; const arr=[];
 for(const {X,n:nr} of Xs) for(const q of srcPts){
  let d=V.norm(V.sub(X,q)); const c=V.dot(d,nr); if(c>=0) continue; d=V.sub(d,V.mul(nr,2*c)); const hv=RF.FarField.hvOf(d,conv); if(isFinite(hv[0])){ arr.push(hv); if(hv[1]<vmin)vmin=hv[1]; if(hv[1]>vmax)vmax=hv[1]; if(hv[0]<hmin)hmin=hv[0]; if(hv[0]>hmax)hmax=hv[0]; } }
 return {vmin,vmax,hmin,hmax,arr};
}
function sourceEmitSamples(src){
 const fr=RF.Source.frame(src), R=src.radius||0.7, L=src.length||4.5, pos=src.pos;
 const opaque=src.kind==='volume'&&src.emission==='surface';
 const pSide=(opaque&&src.shape==='cylinder')?L/(L+R):0.5;
 const out=[];
 if(src.shape==='cylinder'){
  const Na=32,Nh=18; for(let i=0;i<Na;i++) for(let j=0;j<Nh;j++){
   const a=2*Math.PI*(i+0.5)/Na, h=(j/(Nh-1)-0.5)*L, c=Math.cos(a), sn=Math.sin(a);
   const n=[c*fr.u[0]+sn*fr.v[0],c*fr.u[1]+sn*fr.v[1],c*fr.u[2]+sn*fr.v[2]];
   const q=V.add(pos,V.add(V.mul(n,R),V.mul(fr.a,h)));
   out.push({q,n,w:pSide/(Na*Nh)});
  }
  const Na2=24,Nr=8; const wcap=(1-pSide)/(2*Na2*Nr);
  for(const sg of [-1,1]) for(let i=0;i<Na2;i++) for(let j=0;j<Nr;j++){
   const a=2*Math.PI*(i+0.5)/Na2, rr=R*Math.sqrt((j+0.5)/Nr), cu=rr*Math.cos(a), cv=rr*Math.sin(a);
   const q=V.add(pos,V.add(V.mul(fr.a,sg*L/2),V.add(V.mul(fr.u,cu),V.mul(fr.v,cv))));
   const n=V.mul(fr.a,sg);
   out.push({q,n,w:wcap});
  }
 } else {
  // fallback isotropic sample sphere
  const N=200; for(let i=0;i<N;i++){ const ct=1-2*(i+0.5)/N, st=Math.sqrt(Math.max(0,1-ct*ct)); const n=[st*Math.cos(i*2.399),st*Math.sin(i*2.399),ct]; out.push({q:V.add(pos,V.mul(n,R)),n,w:1/N}); }
 }
 return out;
}
function weightedFootprint(sc,fit,conv='A',samples,opt={}){
 const {P,n,fq,pts}=fit, V0=RF.V, Geo=RF.Geo; const S0=fit.S0||sc.source.pos;
 const ex=V0.inPlane(n,[0,1,0]).slice(), ey=V0.cross(n,ex);
 const lpts=pts.map(q=>{const d=V0.sub(q,P);return [V0.dot(d,ex),V0.dot(d,ey)];});
 let cx=0,cy=0; for(const q of lpts){cx+=q[0];cy+=q[1];} cx/=lpts.length; cy/=lpts.length;
 const x0=Math.min(...lpts.map(q=>q[0])), x1=Math.max(...lpts.map(q=>q[0])), y0=Math.min(...lpts.map(q=>q[1])), y1=Math.max(...lpts.map(q=>q[1]));
 const GS=opt.apertureGrid||7; const ap=[];
 const insidePoly=(x,y)=>{ let sg=0; for(let i=0;i<lpts.length;i++){ const a=lpts[i], b=lpts[(i+1)%lpts.length]; const cr=(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]); if(Math.abs(cr)<1e-12) continue; const s=cr>0?1:-1; if(sg===0) sg=s; else if(s!==sg) return false; } return true; };
 for(let i=0;i<GS;i++) for(let j=0;j<GS;j++){ const x=x0+(i+0.5)/GS*(x1-x0), y=y0+(j+0.5)/GS*(y1-y0); if(insidePoly(x,y)) ap.push([x,y]); }
 if(!ap.length) ap.push([cx,cy]);
 const Xs=[];
 for(const [lx,ly] of ap){
  const base=[P[0]+ex[0]*lx+ey[0]*ly,P[1]+ex[1]*lx+ey[1]*ly,P[2]+ex[2]*lx+ey[2]*ly];
  if(fit.flat){ Xs.push({X:base,n}); continue; }
  const roots=Geo.quadricRay(fq.A,fq.b,P,base,n).filter(t=>isFinite(t)); if(!roots.length) continue;
  const z=roots.reduce((m,t)=>Math.abs(t)<Math.abs(m)?t:m,roots[0]); const X=V0.madd(base,n,z);
  let g=V0.add(V0.mul([fq.A[0]*(X[0]-P[0])+fq.A[1]*(X[1]-P[1])+fq.A[2]*(X[2]-P[2]), fq.A[3]*(X[0]-P[0])+fq.A[4]*(X[1]-P[1])+fq.A[5]*(X[2]-P[2]), fq.A[6]*(X[0]-P[0])+fq.A[7]*(X[1]-P[1])+fq.A[8]*(X[2]-P[2])],2),fq.b);
  const gl=Math.hypot(...g); if(!(gl>0)) continue; g=g.map(x=>x/gl);
  if(V0.dot(g,V0.sub(S0,X))<0) g=g.map(x=>-x);
  Xs.push({X,n:g});
 }
 const src=sc.source; const ss=samples||sourceEmitSamples(src); const arr=[];
 for(const S of ss) for(const {X,n:nx} of Xs){
  const d0=V0.sub(X,S.q); const r=Math.hypot(...d0); if(!(r>1e-9)) continue; const d=V0.mul(d0,1/r);
  const cs=V0.dot(S.n,d); if(!(cs>0)) continue; const ca=Math.abs(V0.dot(nx,d)); if(!(ca>1e-9)) continue;
  const w=S.w*cs*ca/(r*r); if(!(w>0)) continue;
  const dout=V0.sub(d,V0.mul(nx,2*V0.dot(d,nx))); const hv=RF.FarField.hvOf(dout,conv); if(!isFinite(hv[0])) continue;
  arr.push([hv[0],hv[1],w]);
 }
 return arr;
}
function edgeFromWeighted(arr,aimH,winH=1.2,bin=0.05,sigma=0.08,dv=0.1){
 const sel=arr.filter(q=>Math.abs(q[0]-aimH)<=winH); if(sel.length<5) return null;
 let vmin=1e9,vmax=-1e9; for(const q of sel){ if(q[1]<vmin)vmin=q[1]; if(q[1]>vmax)vmax=q[1]; }
 const lo=vmin-0.5, hi=vmax+0.5, nb=Math.ceil((hi-lo)/bin); const prof=new Float64Array(nb);
 for(const q of sel){ const i=Math.floor((q[1]-lo)/bin); if(i>=0&&i<nb) prof[i]+=q[2]; }
 // smooth gaussian sigma
 const rad=Math.ceil(3*sigma/bin); const ker=[]; let ks=0; for(let j=-rad;j<=rad;j++){ const w=Math.exp(-0.5*(j*bin/sigma)**2); ker.push(w); ks+=w; }
 const sm=new Float64Array(nb); for(let i=0;i<nb;i++){ let a=0; for(let j=-rad;j<=rad;j++){ const k=i+j; if(k>=0&&k<nb) a+=prof[k]*ker[j+rad];} sm[i]=a/ks; }
 const step=Math.max(1,Math.round(dv/bin)); let bestV=null,bestG=-1e9;
 for(let i=0;i+step<nb;i++){ const a=sm[i], b=sm[i+step]; if(a>0&&b>0){ const gr=Math.log(a)-Math.log(b); if(gr>bestG){bestG=gr; bestV=lo+(i+step/2+0.5)*bin;} } }
 return {v:bestV,g:bestG,lo,hi,prof:sm};
}
function weightedTopOff(sc,fit,aim,conv,opt={}){
 const samples=opt.samples||sourceEmitSamples(sc.source);
 const arr=weightedFootprint(sc,fit,conv,samples);
 if(opt.edgeDetect){ const ed=edgeFromWeighted(arr,aim[0],opt.winH||1.2); if(!ed) return null; return {topOff:ed.v-aim[1],edge:ed,arr}; }
 // high percentile V within H window
 const winH=opt.winH||1.2; let vs=[]; for(const q of arr) if(Math.abs(q[0]-aim[0])<=winH) vs.push(q);
 if(!vs.length) return null; vs.sort((a,b)=>a[1]-b[1]); let tot=0; for(const q of vs) tot+=q[2]; let acc=0,target=tot*(opt.q!==undefined?opt.q:0.98); let v=vs[vs.length-1][1]; for(const q of vs){acc+=q[2]; if(acc>=target){v=q[1];break;}}
 return {topOff:v-aim[1],arr};
}
function topOffExact(sc,srcPts,S0,fit,aim,conv,opt={}){
 const fp=exactFootprint(sc,srcPts,S0,fit,conv);
 let vmax=fp.vmax; if(opt.winH){let vv=-1e9; for(const [h,v] of fp.arr) if(Math.abs(h-aim[0])<=opt.winH) vv=Math.max(vv,v); if(vv>-1e8)vmax=vv;}
 return {topOff:vmax-aim[1],botOff:fp.vmin-aim[1],hmin:fp.hmin-aim[0],hmax:fp.hmax-aim[0],w:fp.hmax-fp.hmin,h:fp.vmax-fp.vmin,fp};
}
// target sampling helpers
function makeTargetSampler(Tfn,Hr=[-20,20],Vr=[-4.4,-0.42],Ngrid=[81,41]){
 const [h0,h1]=Hr,[v0,v1]=Vr; const nh=Ngrid[0],nv=Ngrid[1]; const cp=new Float64Array(nh*nv); let sum=0;
 const margH=new Float64Array(nh); const condV=[]; // per h column cdf over v
 for(let i=0;i<nh;i++){ const h=h0+(i+0.5)*(h1-h0)/nh; let colSum=0; for(let j=0;j<nv;j++){ const v=v0+(j+0.5)*(v1-v0)/nv; const w=Math.max(0,Tfn(h,v))*Math.cos(v*D2R); cp[j*nh+i]=w; colSum+=w; } margH[i]=colSum; sum+=colSum; }
 // cumulative H
 const cdfH=new Float64Array(nh+1); for(let i=0;i<nh;i++) cdfH[i+1]=cdfH[i]+margH[i]/sum;
 // conditional V cdf per h column (store cumulative raw)
 const condCDF=[]; for(let i=0;i<nh;i++){ const c=new Float64Array(nv+1); for(let j=0;j<nv;j++) c[j+1]=c[j]+cp[j*nh+i]; const tot=c[nv]||1; for(let j=0;j<=nv;j++) c[j]/=tot; condCDF.push(c); }
 function sample(uH,uV){
  let i=0; while(i<nh-1 && cdfH[i+1]<=uH) i++;
  // interpolate within H bin? use bin center plus offset from uH fraction
  const frac=(uH-cdfH[i])/Math.max(1e-12,cdfH[i+1]-cdfH[i]);
  const h=h0+(i+Math.min(1,Math.max(0,frac)))*(h1-h0)/nh;
  const c=condCDF[i]; let j=0; while(j<nv-1 && c[j+1]<=uV) j++;
  const fv=(uV-c[j])/Math.max(1e-12,c[j+1]-c[j]); const v=v0+(j+Math.min(1,Math.max(0,fv)))*(v1-v0)/nv;
  return [h,v];
 }
 return {sample};
}
function halton(i,base){ let f=1,r=0; while(i>0){ f/=base; r+=f*(i%base); i=Math.floor(i/base);} return r; }
function buildDesign(sc,opt={}){
 const S0=sc.source.pos.slice(), env=sc.envelope, keep=(env.keepOut||5), conv=sc.modeD.conv||'A', refl=sc.modeA.reflectivity||0.9;
 const srcPts=sourceDirPts(sc.source);
 const edgeSamples=opt.edgeWeighted?sourceEmitSamples(sc.source):null;
 const N=opt.N||98; const nHaloPre=opt.nHalo||0; const cells=makeCells(sc,Math.max(1,N),opt);
 const VcutFn=opt.VcutFn||(h=>-0.4);
 const edgeGuard=opt.edgeGuard!==undefined?opt.edgeGuard:0.12;
 // classify cells: side azimuth for edge facets; choose Kedge by sorting |sin(phc)| ascending and enough radius
 const sideScore=c=>Math.abs(Math.sin(c.phc)); // 0 for φ=0,π (y sides)
 const cellInfo=cells.map(c=>({c,side:sideScore(c),tmax:Geo.envInterval(env,S0,c.dC)[1]}));
 // reserve halo cells: opt.nHalo e.g. 4 cells with largest theta (back) or smallest? choose dedicated
 const nHalo=opt.nHalo||0;
 let used=new Set(); const haloPlan=[];
 if(nHalo>0){
   const tmaxAll=cellInfo.reduce((m,x)=>Math.max(m,x.tmax),0);
   const haloAims=opt.haloAims||[{h:-4,v:2},{h:5,v:2},{h:-8,v:2.5},{h:8,v:2.5},{h:-1,v:3},{h:2,v:3.2}];
   const pool=[...cellInfo].filter(ci=>ci.tmax>0.85*tmaxAll);
   const chosen=new Set();
   for(let i=0;i<nHalo && pool.length;i++){
     const a=haloAims[i%haloAims.length]; const aim=Array.isArray(a)?{h:a[0],v:a[1]}:a;
     const ah=aim.h||0;
     let best=null,bs=-1e9;
     for(const ci of pool){
       if(chosen.has(ci.c)) continue;
       const hv=RF.FarField.hvOf(ci.c.dC,conv);
       const match = Math.abs(ah)<0.5 ? 1 : (Math.sign(hv[0])===Math.sign(ah) ? 1.5 : 0.45);
       const sep = chosen.size ? (chosen.size*0) : 0;
       const sc=ci.tmax*ci.tmax*match;
       if(sc>bs){bs=sc;best=ci;}
     }
     if(!best) break;
     chosen.add(best.c); used.add(best.c); haloPlan.push({cell:best.c,aim});
   }
 }
 // Edge facets selection: among remaining, choose Kedge with smallest side score (closest to y side) and decent radius
 let edgeCand=[...cellInfo].filter(ci=>!used.has(ci.c));
 if(opt.edgeSideOnly) edgeCand=edgeCand.filter(ci=>ci.side<1e-7 && (ci.c.nP||99)>=4);
 edgeCand.sort((a,b)=> a.side-b.side || b.tmax-a.tmax);
 const Kedge=Math.min(opt.Kedge||30, edgeCand.length);
 const edgeCells=edgeCand.slice(0,Kedge);
 const edgeSet=new Set(edgeCells.map(ci=>ci.c));
 // Edge target H marginal from Tfn near cutoff; use sampler restricted V range? create 1D marginal sampler
 const Tfn=opt.Tfn||((h,v)=>1);
 const Hrange=opt.Hrange||[-20,20];
 const samplerEdge=opt.samplerEdge||makeTargetSampler((h,v)=> opt.edgeUniform?1:Tfn(h,VcutFn(h)-0.45), opt.Hedge||Hrange,[-1,-0.99], [121,1]);
 // main target sampler over allowed interior [vmin, vmax] but will clamp
 const samplerMain=opt.samplerMain||makeTargetSampler(Tfn,Hrange,[opt.Vmin||-4.3, -0.42], [121,51]);
 let edgeHMap=null, mainAimMap=null;
 if(opt.pairH){
  const ecs=[...edgeCells].sort((a,b)=>(-a.c.dC[1])-(-b.c.dC[1]) || a.c.bi-b.c.bi || a.c.ip-b.c.ip);
  edgeHMap=new Map(); const HR=opt.Hedge||Hrange;
  for(let j=0;j<ecs.length;j++){ const u=(j+0.5)/ecs.length; const H=opt.edgeUniform?(HR[0]+u*(HR[1]-HR[0])):samplerEdge.sample(u,0.5)[0]; edgeHMap.set(ecs[j].c,H); }
  const mcs=cellInfo.filter(ci=>!used.has(ci.c)&&!edgeSet.has(ci.c));
  mcs.sort((a,b)=>(-a.c.dC[1])-(-b.c.dC[1]) || a.c.bi-b.c.bi || a.c.ip-b.c.ip);
  mainAimMap=new Map();
  for(let j=0;j<mcs.length;j++){ const u1=(j+0.5)/mcs.length, u2=halton(j+1,2); mainAimMap.set(mcs[j].c, samplerMain.sample(u1,u2)); }
 }
 // facets
 const facets=[]; let edgeIdx=0, mainIdx=0, haloIdx=0;
 // deterministic object order: process cells in natural order; but assign edge vs main via sets
 const cellList=cells.slice();
 // To make Halton indices associated with chosen edge/main subsets, we map separately by count
 let aimH=0, aimV=0;
 for(const cell of cellList){
   if(used.has(cell)) continue;
   const isEdge=edgeSet.has(cell);
   let aim, built=null, info=null;
   if(isEdge){
     const u1=halton(edgeIdx+1,2);
     let H = edgeHMap ? edgeHMap.get(cell) : samplerEdge.sample(u1,0.5)[0];
     let aV=VcutFn(H)-0.8;
     const ecs=opt.edgeClipScale&&opt.edgeClipScale<1?opt.edgeClipScale:1;
     const scalePts=(fit)=>ecs===1?fit:Object.assign({},fit,{pts:fit.pts.map(q=>V.add(fit.P,V.mul(V.sub(q,fit.P),ecs)))});
     for(let it=0;it<4;it++){
       let fit=fitCell(sc,cell,[H,aV],opt); if(!fit){built=null;break;}
       fit=scalePts(fit);
       const to=(opt.edgeWeighted||opt.weightedTop)?weightedTopOff(sc,fit,[H,aV],conv,{edgeDetect:true,winH:opt.edgeWinH||1.2,samples:edgeSamples||undefined}):(opt.exactTop?topOffExact(sc,srcPts,S0,fit,[H,aV],conv,{winH:opt.edgeWinH||1.5}):topOffFor(sc,srcPts,S0,fit.P,fit.n,[H,aV],conv,{winH:opt.edgeWinH||1.5}));
       const newV=VcutFn(H)-to.topOff - (opt.edgeOff||0);
       if(Math.abs(newV-aV)<0.01){ aV=newV; built=fit; info=to; break; }
       aV=newV; built=fit; info=to;
     }
     if(built){ const fit2=fitCell(sc,cell,[H,aV],opt); if(fit2)built=scalePts(fit2); }
     if(built){ built.Z=V.add(built.P,V.mul(RF.FarField.dirOf(H,aV,conv),25000)); built.fq=Geo.facetQuadric(built.P,S0,built.Z,1e300); built.n=built.fq.n; }
     aimH=H; aimV=aV; edgeIdx++;
   } else {
     const u1=halton(mainIdx+1,2), u2=halton(mainIdx+1,3);
     let hvPair = mainAimMap ? mainAimMap.get(cell) : samplerMain.sample(u1,u2);
     const H=hvPair[0], V0=hvPair[1];
     let H2=H, aV=V0;
     for(let it=0;it<4;it++){
       const fit=fitCell(sc,cell,[H2,aV],opt); if(!fit){built=null;break;}
       const to=opt.weightedTop?weightedTopOff(sc,fit,[H2,aV],conv,{q:opt.nonedgeQ!==undefined?opt.nonedgeQ:0.98,winH:1.0}):(opt.exactTop?topOffExact(sc,srcPts,S0,fit,[H2,aV],conv,{winH:opt.mainWinH}):topOffFor(sc,srcPts,S0,fit.P,fit.n,[H2,aV],conv,{}));
       const capV=VcutFn(H2)-to.topOff-edgeGuard;
       const newV=Math.min(V0,capV);
       if(Math.abs(newV-aV)<0.01){ aV=newV; built=fit; info=to; break; }
       aV=newV; built=fit; info=to;
     }
     if(built){ const fit2=fitCell(sc,cell,[H2,aV],opt); if(fit2) built=fit2; }
     if(built){ const dAim=RF.FarField.dirOf(H2,aV,conv); built.Z=V.add(built.P,V.mul(dAim,25000)); built.fq=Geo.facetQuadric(built.P,S0,built.Z,1e300); built.n=built.fq.n; }
     aimH=H2; aimV=aV; mainIdx++;
   }
   if(!built) continue;
   const {P,n,Z,pts}=built;
   // polygon shrink tiny if needed? fit ensured corners inside; keep pts
   const fsrf={type:'facet',id:'F'+facets.length,group:'A',P:P.slice(),S0:S0.slice(),Z:Z.slice(),flat:false,di:1e300,clip:{kind:'poly',pts3:pts},optics:{interaction:'reflect',reflectivity:refl,twoSided:false}}; if(opt.debugMeta) fsrf._m={h:info&&info.h,botOff:info&&info.botOff,aim:[aimH,aimV],edge:isEdge}; facets.push(fsrf);
 }
 for(const hp of haloPlan){
   const isTor=hp.aim.vg&&Array.isArray(hp.aim.vg);
   const isCurved=!!hp.aim.curved;
   const outer=!!hp.aim.outer||!!opt.haloOuter; const hop=Object.assign({},opt,{tMul:hp.aim.tMul!==undefined?hp.aim.tMul:(outer?(opt.haloOuterTMul||1.05):(opt.haloTMul!==undefined?opt.haloTMul:1.0)),tCap:outer?(opt.tCap?opt.tCap*(opt.haloOuterFactor||1.08):Infinity):opt.tCap});
   let fit;
   if(isCurved) fit=fitCell(sc,hp.cell,[hp.aim.h,hp.aim.v],hop);
   else if(isTor) fit=fitToric(sc,hp.cell,hp.aim,hop);
   else fit=fitFlat(sc,hp.cell,[hp.aim.h,hp.aim.v],hop);
   if(!fit) continue;
   let pts=fit.pts;
   const cs=hp.aim.clipScale!==undefined?hp.aim.clipScale:(opt.haloClipScale!==undefined?opt.haloClipScale:1);
   if(cs && cs!==1){ pts=pts.map(q=>V.add(fit.P,V.mul(V.sub(q,fit.P),cs))); }
   const base={type:'facet',id:'H'+facets.length,group:'A',P:fit.P.slice(),S0:S0.slice(),Z:fit.Z.slice(),clip:{kind:'poly',pts3:pts},optics:{interaction:'reflect',reflectivity:refl,twoSided:false}};
   if(isTor) Object.assign(base,{flat:false,vg:hp.aim.vg,ax:hp.aim.ax||[0,1,0]});
   else if(isCurved) Object.assign(base,{flat:false,di:1e300});
   else Object.assign(base,{flat:true,di:null});
   facets.push(base);
 }
 return {facets,cells};
}
function mainTarget(cfg) {
  const g = (x, s = 1) => Math.exp(-0.5 * (x / s) * (x / s));
  const P = cfg.P;
  return (h, v) =>
    P.hot * g((h - 1.8) / 2.6, 1) * g((v + 1.65) / 0.45, 1) +
    P.left * g((h + 8) / 5, 1) * g((v + 1.7) / 0.55, 1) +
    P.right * g((h - 8) / 5, 1) * g((v + 1.8) / 0.55, 1) +
    P.wash * g(h / 12, 1) * g((v + 2.2) / 0.7, 1) +
    P.band * g(h / 15, 1) * g((v + 3.4) / (P.sBandV || 0.35), 1) +
    P.wide * g((Math.abs(h) - (P.hWide || 18.5)) / (P.sWide || 2.8), 1) * g((v - (P.vWide !== undefined ? P.vWide : -4)) / (P.sWideV || 0.45), 1) +
    P.s15 * (g((h + 15) / 2.5, 1) + g((h - 15) / 2.5, 1)) * g((v + 2.0) / 0.5, 1) + 10;
}

const BASE_P = { hot: 24000, wash: 4500, left: 6000, right: 4500, band: 1000, sBandV: 0.35, wide: 10000, hWide: 18.5, vWide: -4.0, sWide: 2.8, sWideV: 0.45, s15: 5000 };
const BASE_HALO = [
  { h: -4.2, v: 1.25, vg: [-0.010, -0.006], clipScale: 0.5, outer: true },
  { h: -8.6, v: 3.2, curved: true, clipScale: 0.16 },
  { h: 8.6, v: 3.2, curved: true, clipScale: 0.18 },
  { h: -8.4, v: -0.5, curved: true, clipScale: 0.18 },
  { h: 2.0, v: 0.05, vg: [-0.006, -0.002], clipScale: 0.45 },
  { h: 2.0, v: 1.1, vg: [-0.006, -0.002], clipScale: 0.32 },
];

function cloneCfg(c) {
  return {
    tCap: c.tCap, N: c.N, Kedge: c.Kedge, vr: c.vr, mainWinH: c.mainWinH,
    edgeGuard: c.edgeGuard, edgeOff: c.edgeOff, pairH: true, edgeUniform: c.edgeUniform !== false,
    Hedge: (c.Hedge || [-15, 15]).slice(), Hrange: (c.Hrange || [-23, 23]).slice(),
    halo: (c.halo || BASE_HALO).map((x) => Object.assign({}, x, x.vg ? { vg: x.vg.slice() } : {})),
    P: Object.assign({}, BASE_P, c.P || {}),
  };
}

function makeSurfaces(sc, cfg) {
  const Tmain = mainTarget(cfg);
  const built = buildDesign(sc, {
    N: cfg.N, nHalo: cfg.halo.length, Kedge: cfg.Kedge,
    edgeGuard: cfg.edgeGuard, edgeOff: cfg.edgeOff, exactTop: true, edgeWeighted: true,
    VcutFn: (h) => h <= -0.5 ? -0.4 : h >= 0.75 ? cfg.vr : -0.4 + (cfg.vr + 0.4) * (h + 0.5) / 1.25,
    thMin: 52, Tfn: Tmain, haloAims: cfg.halo,
    edgeUniform: cfg.edgeUniform, Hedge: cfg.Hedge, edgeWinH: 1.5,
    Hrange: cfg.Hrange, pairH: cfg.pairH, mainWinH: cfg.mainWinH,
    tCap: cfg.tCap,
  });
  return built.facets;
}

RF.Solvers.register({
  id: 'facet-lowbeam-v1',
  name: 'Faceted low-beam reflector',
  version: '1.0',
  modes: ['paint', 'stamps'],
  settings: [],
  solve(input, settings, tools) {
    const refl = input.limits && input.limits.reflectivity ? input.limits.reflectivity : 0.9;
    const spec = input.spec || {};
    const conv = spec.conv || 'A';
    const maxF = Math.max(1, Math.min(100, (input.limits && input.limits.maxFacets) || 100));
    const sc = { source: input.source, envelope: input.envelope, modeD: { conv }, modeA: { reflectivity: refl } };
    const cfg = cloneCfg({
      tCap: 78, N: maxF, Kedge: 34, vr: 0.0, mainWinH: 1.5,
      edgeGuard: 1.0, edgeOff: -0.1, P: BASE_P, halo: BASE_HALO,
    });
    let sf = makeSurfaces(sc, cfg);
    if (sf.length > maxF) sf = sf.slice(0, maxF);
    return { surfaces: sf, notes: ['faceted reflector: ' + sf.length + ' facets'] };
  },
});
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
