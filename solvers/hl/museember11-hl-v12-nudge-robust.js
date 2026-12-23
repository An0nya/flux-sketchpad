/* Flux headlamp bench: museember11-hl-v12-nudge-robust's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-museember11-hl-v12-nudge-robust--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* hl-solver v2: custom paraboloid-shell faceted reflector for an axial filament, FMVSS LB2V.
 * Shell: paraboloid (focus=source centre, axis=beam centre), f as large as back-of-housing allows,
 * rim clipped per-azimuth by the (shrunk) envelope. Facets tile source-direction cells (rho,phi).
 * Assignment: RF.Solver.partitionZones transport of a hand-shaped absolute-cd paint; then
 *  - coverage repair for spec min-points with no facet aim nearby (steals redundant blurry facets),
 *  - dedicated glow facets for the upper points (4U 8L/R, 2U 4L),
 *  - global patch shrink so captured lumens match the painted total (regulation maxima are absolute),
 *  - edge anchoring: any below-cut facet whose tile top would cross the cut-off is shifted down
 *    (or dropped if it is very blurry and not in the wings).
 * Tiles: ellipsoid facets (solveVergence to the judge-distance plane); edge facets collimated (di~inf).
 */
(function(){
'use strict';
const RF = globalThis.RF;
const V = RF.V, D2R = Math.PI/180, R2D = 180/Math.PI;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function cutLine(h){
  if (h <= 0) return -0.4;
  if (h < 2) return -0.4 + 0.175*h;
  if (h <= 3.5) return -0.05;
  if (h < 8) return -0.05 - (h-3.5)/4.5*0.35;
  return -0.4;
}
// log-linear interpolation over knots [[x,y],...]
function knots(k,x){
  if(x<=k[0][0]) return k[0][1];
  for(let i=1;i<k.length;i++){ if(x<=k[i][0]){ const [x0,y0]=k[i-1],[x1,y1]=k[i]; const t=(x-x0)/Math.max(1e-9,x1-x0);
    return Math.exp(Math.log(y0)+(Math.log(y1)-Math.log(y0))*t); } }
  return k[k.length-1][1];
}
const HPROF=[[-26,400],[-20,1400],[-15,3400],[-12,5600],[-9,7600],[-6,9800],[-3.5,9000],[0,15000],[2,25000],[4,19500],[6,13500],[9,8800],[12,6600],[15,4600],[20,2100],[26,800]];
const VPROF=[[-6,0.006],[-5,0.022],[-4,0.085],[-3.2,0.22],[-2.4,0.45],[-1.8,0.72],[-1.35,1.0],[-1.0,0.88],[-0.7,0.58],[-0.5,0.38],[-0.35,0.26],[-0.2,0.16],[-0.05,0.10],[0.15,0.06]];
function gauss(h,v,ch,cv,sh,sv){ const a=(h-ch)/sh,b=(v-cv)/sv; return Math.exp(-(a*a+b*b)); }
function desiredAbs(h,v){
  const cut=cutLine(h);
  if (v <= cut){
    return (knots(HPROF,h)*knots(VPROF,v))*(1+1.9*gauss(h,v,2.0,-1.4,3.5,1.0))
         + 1100*gauss(h,v,0,-3.3,19,1.7);
  }
  let G=0;
  G=Math.max(G,900*gauss(h,v, 2.0,0.9, 3.0,1.0));    // right shoulder (0.5U/1.5U 1R-3R) - dim
  G=Math.max(G, 70*gauss(h,v,-3.0,0.2, 5.0,0.8));    // left near-horizon: spill covers H points
  if (v>6) G*=Math.exp(-(((v-6)/1.5)**2));
  return G;
}
function solidTri(a,b,c){
  const num=Math.abs(V.dot(a,V.cross(b,c)));
  const den=1+V.dot(a,b)+V.dot(b,c)+V.dot(c,a);
  return 2*Math.atan2(num,Math.max(1e-12,den));
}
function envShrunk(env,f){ return Object.assign({},env,{half:env.half.map(x=>x*f)}); }

function buildFacetsGrid(input, budget){
  const env=input.envelope, S=input.source.pos.slice();
  const conv=(input.spec&&input.spec.conv)||'A';
  const d0=RF.FarField.dirOf(1.0,-1.2,conv);
  let eUp=V.sub([0,0,1],V.mul(d0,d0[2])); eUp=V.norm(eUp);
  let eRight=V.cross(eUp,d0); eRight=V.norm(eRight);
  if (V.dot(eRight,[0,-1,0])<0) eRight=V.neg(eRight);
  const backInt=RF.Geo.envInterval(env,S,V.neg(d0));
  let backDepth=(backInt&&isFinite(backInt[1]))?backInt[1]:40;
  let f=clamp(0.90*backDepth,6,80);
  const shrunk=envShrunk(env,0.982);
  const ptAt=(rho,phi,ff)=>{ const r=V.add(V.mul(eRight,Math.sin(phi)),V.mul(eUp,Math.cos(phi)));
    return V.add(S,V.add(V.mul(d0,-ff+rho*rho/(4*ff)),V.mul(r,rho))); };
  for(let it=0;it<24&&!RF.Geo.envInside(shrunk,ptAt(0,0,f),0);it++) f*=0.92;
  // direction-space grid: theta = angle of (P-S) from -d0, phi azimuth about d0.
  // Facet cells are ~equal solid-angle cells as seen from the source (small facets near the bulb,
  // where aberrations would otherwise blow up the source image).
  function shellPoint(theta,phi){
    const rdir=V.add(V.mul(eRight,Math.sin(phi)),V.mul(eUp,Math.cos(phi)));
    const u=V.add(V.mul(d0,-Math.cos(theta)),V.mul(rdir,Math.sin(theta)));
    const tP=2*f/Math.max(0.03,(1-V.dot(u,d0)));
    const iv=RF.Geo.envInterval(shrunk,S,u);
    const tout=(iv&&isFinite(iv[1]))?iv[1]:tP;
    const tt=clamp(tP,0.55*tout,0.92*tout);
    return {P:V.add(S,V.mul(u,tt)),u,t:tP,tout};
  }
  function thetaMaxAt(phi){
    let th=0;
    while(th<150*Math.PI/180){ const th2=th+2*D2R; const sp=shellPoint(th2,phi);
      if(sp.t>1.12*sp.tout) return th2; th=th2; }
    return th;
  }
  let best=null;
  for(const nPhi of [14,16,18,20,22,24,26,28]){
    const tmaxA=[]; for(let a=0;a<nPhi;a++) tmaxA.push(thetaMaxAt((a+0.5)/nPhi*2*Math.PI));
    const sumTh=tmaxA.reduce((s,x)=>s+x,0);
    const dth0=sumTh/Math.max(1,budget);
    for(let scale=0.82;scale<=1.35;scale+=0.04){
      const dth=dth0*scale; let count=0;
      for(let a=0;a<nPhi;a++) count+=Math.max(1,Math.round(tmaxA[a]/dth));
      const score=count>budget?(count-budget)*3:Math.abs(count-budget);
      if(!best||score<best.score) best={nPhi,dth,count,score,tmaxA};
    }
  }
  const {nPhi,tmaxA}=best; let dth=best.dth;
  const countFor=(dd)=>tmaxA.reduce((s,rm)=>s+Math.max(1,Math.round(rm/dd)),0);
  while(countFor(dth)>budget) dth*=1.04;
  const src=input.source, scaleI=(src.power||1000)/Math.max(1e-9,RF.Source.totalIntegral(src));
  const fr=RF.Source.frame(src);
  const facets=[];
  const uAt=(theta,phi)=>{ const rdir=V.add(V.mul(eRight,Math.sin(phi)),V.mul(eUp,Math.cos(phi)));
    return V.add(V.mul(d0,-Math.cos(theta)),V.mul(rdir,Math.sin(theta))); };
  for(let a=0;a<nPhi;a++){
    const pa=a/nPhi*2*Math.PI, pb=(a+1)/nPhi*2*Math.PI, pc=0.5*(pa+pb);
    const thMax=tmaxA[a];
    const nR=Math.max(1,Math.round(thMax/dth));
    const dthA=thMax/nR;
    for(let rI=0;rI<nR;rI++){
      const ta=rI*dthA, tb=(rI+1)*dthA, tc=0.5*(ta+tb);
      const sp=shellPoint(tc,pc);
      const cornerDirs=[[ta,pa],[tb,pa],[tb,pb],[ta,pb]].map(([th,ph])=>uAt(th,ph));
      let solid;
      if(rI===0){ solid=solidTri(cornerDirs[0],cornerDirs[1],cornerDirs[2]); }
      else { solid=solidTri(cornerDirs[0],cornerDirs[1],cornerDirs[2])+solidTri(cornerDirs[0],cornerDirs[2],cornerDirs[3]); }
      const uc=sp.u;
      const th=Math.acos(clamp(V.dot(uc,fr.a),-1,1));
      const flux=RF.Source.intensity(src,th)*scaleI*solid;
      facets.push({P:sp.P,uc,cornerDirs,tri:(rI===0),flux,rho:0,phi:pc,rhoMax:1,ringFrac:nR>1?tc/thMax:0.5});
    }
  }
  let Rav=0; { const tv=[];
    for(let a=0;a<24;a++){ const phi=a/24*2*Math.PI;
      const u=V.add(V.mul(eRight,Math.sin(phi)),V.mul(eUp,Math.cos(phi)));
      const iv=RF.Geo.envInterval(shrunk,S,u); if(iv&&isFinite(iv[1])) tv.push(iv[1]); }
    tv.sort((x,y)=>x-y); Rav=tv.length?tv[Math.floor(tv.length/2)]:60; }
  return {facets,f,d0,backDepth,Rav};
}

function solveIt(input, s, P){
  P=P||{}; const gScale=P.gScale||1, cutExtra=P.cutExtra||0;
  const HC=P.hCorr||{}; const HCx=[-3.5,-2.5,-1.5,2];
  function hCorrAt(h){ const vals=HCx.map(x=>HC[x]||0);
    if(h<=HCx[0]) return vals[0]; if(h>=HCx[3]) return vals[3];
    for(let i=1;i<4;i++) if(h<=HCx[i]){ const t2=(h-HCx[i-1])/(HCx[i]-HCx[i-1]); return vals[i-1]+(vals[i]-vals[i-1])*t2; }
    return 0; }
  const budget=Math.max(1,input.limits.maxFacets|0);
  const refl=input.limits.reflectivity;
  const env=input.envelope, S=input.source.pos.slice();
  const conv=(input.spec&&input.spec.conv)||'A';
  const keep=Math.max(env.keepOut||0, s.minDistance||0);
  const Dd=(input.spec&&input.spec.measure&&input.spec.measure.distance)||25000;
  const grid=buildFacetsGrid(input,budget);
  const facets=grid.facets;
  const res=100;
  const targetObj={distance:Dd,size:Math.round(2*Dd*Math.tan(28*D2R)),res,linked:true,tiltX:0,tiltY:0,aim:[Dd,0,0]};
  const T=RF.Engine.designFrame(targetObj);
  const aimPoint=(h,v)=>{ const d=RF.FarField.dirOf(h,v,conv); const t=(Dd-S[0])/Math.max(0.05,d[0]); return V.add(S,V.mul(d,t)); };
  // total desired lumens (fine grid) -> global patch shrink
  let Ldes=0;
  for(let h=-26;h<=26;h+=0.5)for(let v=-7;v<=7;v+=0.25) Ldes+=desiredAbs(h,v)*Math.cos(v*D2R)*(0.5*D2R)*(0.25*D2R);
  const capFlux=facets.reduce((a,x)=>a+x.flux,0)*refl;
  const gShrink2=clamp(520/Math.max(1,capFlux),0.42,0.92);
  const gShrink=clamp(Math.sqrt(gShrink2)*gScale,0.2,0.98);
  // per-facet collimated tile sigmas at the beam-centre aim (assignment costs)
  facets.forEach(fc=>{
    const terr=RF.Solver.tileModel(T,input.source,{P:fc.P,S0:S,Z:aimPoint(1,-1.35),flat:false,di:1e7,apCov:[0,0,0]});
    fc.sigV0=terr&&terr.ok?Math.sqrt(Math.max(0.01,terr.cov[2]))/Dd*R2D:1.2;
    fc.sigH0=terr&&terr.ok?Math.sqrt(Math.max(0.01,terr.cov[0]))/Dd*R2D:1.2;
    fc.sigMin0=terr&&terr.ok?terr.sigma/Dd*R2D:1.2;
  });
  // ---- greedy facet->aim assignment: preference from facet (theta,phi) on the shell,
  // quota from the desired shape; sharp facets first (they claim edge-band cells).
  const cells=[]; let lumSum=0;
  for(let h=-25;h<=25;h+=1)for(let v=-6;v<=5.51;v+=0.5){
    const I=desiredAbs(h,v), om=Math.cos(v*D2R)*(1*D2R)*(0.5*D2R);
    cells.push({h,v,I,om,R:0,Is:0}); lumSum+=I*om;
  }
  const deliver=facets.reduce((a,x)=>a+x.flux,0)*gShrink2*refl;
  const Sscale=deliver/Math.max(1,lumSum);
  cells.forEach(c=>{ c.Is=c.I*Sscale; c.R=c.Is*c.om; });
  const aims=new Array(facets.length).fill(null);
  // Reserve the highest peak-contribution facets for the hotspot cells: centre facets alone
  // (low flux, blurry) cannot reach the hotspot minima in shallow housings.
  const hotCells=(grid.Rav>68&&budget>=85&&2*env.half[0]<115)?cells.filter(c=>c.h>=-1&&c.h<=5&&c.v>=-2.6&&c.v<=-0.4):[];
  const hotQuota=hotCells.reduce((s,c)=>s+c.R,0);
  const reserved=new Set();
  {
    const cand=facets.map((fc,i)=>({i,score:(fc.flux*gShrink2*refl)/Math.max(0.05,fc.sigH0*fc.sigV0),tt:fc.ringFrac}))
      .filter(x=>x.tt<0.72).sort((a,b)=>b.score-a.score);
    let acc=0;
    for(const {i} of cand){
      if(acc>=0.85*hotQuota) break;
      const fc=facets[i], fl=fc.flux*gShrink2*refl;
      const sp=Math.sin(fc.phi), cp=Math.cos(fc.phi), tt=fc.ringFrac;
      const prefH=clamp(1+tt*sp*(sp>0?23:25),-25,25), prefV=clamp(-1.35+tt*cp*(cp>0?1.15:4.2),-6,5.5);
      let best=null,bd=1e18;
      for(const c of hotCells){ if(c.R<0.25*fl) continue; const d=(c.h-prefH)**2+(c.v-prefV)**2; if(d<bd){bd=d;best=c;} }
      if(!best) continue;
      best.R-=fl; acc+=fl; reserved.add(i);
      const sigEq=clamp(Math.sqrt(fl/(2*Math.PI*Math.max(60,best.Is)))/D2R,0.35,3.0);
      aims[i]={h:best.h,v:best.v,sigZone:sigEq,sigV:null,sigH:null,extra:1,role:'main',zone:{cells:[],empty:false}};
    }
  }
  const order=facets.map((fc,i)=>i).sort((x,y)=>(facets[x].sigV0-facets[y].sigV0)||(facets[y].flux-facets[x].flux));
  for(const idx of order){
    if(aims[idx]) continue;
    const fc=facets[idx];
    const fl=fc.flux*gShrink2*refl;
    const sp=Math.sin(fc.phi), cp=Math.cos(fc.phi), tt=fc.ringFrac;
    const prefH=clamp(1+tt*sp*(sp>0?23:25),-25,25);
    const prefV=clamp(-1.35+tt*cp*(cp>0?1.15:4.2),-6,5.5);
    const cand=cells.map(c=>({c,d2:(c.h-prefH)*(c.h-prefH)+(c.v-prefV)*(c.v-prefV)})).sort((a,b)=>a.d2-b.d2);
    let best=null,bestCost=1e18;
    const nCand=Math.min(260,cand.length);
    for(let k=0;k<nCand;k++){
      const c=cand[k].c; if(c.R<0.3*fl) continue;
      const cutc=cutLine(c.h);
      let cost=cand[k].d2;
      if(c.v<=cutc&&c.v>cutc-1.6) cost+=30*fc.sigV0*fc.sigV0;
      if(c.v>cutc) cost+=30*((0.55/Math.max(0.25,fc.sigV0))**2);
      if(cost<bestCost){bestCost=cost;best=c;}
    }
    if(!best) best=cand[0].c;
    best.R-=fl;
    const sigEq=clamp(Math.sqrt(fl/(2*Math.PI*Math.max(60,best.Is)))/D2R,0.35,3.0);
    aims[idx]={h:best.h,v:best.v,sigZone:sigEq,sigV:null,sigH:null,extra:1,role:'main',zone:{cells:[],empty:false}};
  }
  function measureTile(idx){
    const a=aims[idx]; if(!a) return null;
    const fc=facets[idx], Z=aimPoint(a.h,a.v);
    const terr=RF.Solver.tileModel(T,input.source,{P:fc.P,S0:S,Z,flat:false,di:1e7,apCov:[0,0,0]});
    if(!terr||!terr.ok) return null;
    a.sigH=Math.sqrt(Math.max(0,terr.cov[0]))/Dd*R2D;
    a.sigV=Math.sqrt(Math.max(0,terr.cov[2]))/Dd*R2D;
    a.sigMin=terr.sigma/Dd*R2D;
    return a;
  }
  aims.forEach((a,i)=>{ if(a) measureTile(i); });
  // sampled (exact-reflection) tile measurement for edge-band facets: includes aberrations the
  // first-order tile model misses. Returns top-edge (92nd pct of landing V) and sigmaV in degrees.
  function measureSampled(idx){
    const a=aims[idx]; if(!a) return null;
    const fc=facets[idx], src=input.source;
    if(src.kind!=='volume'||src.shape!=='cylinder') return null;
    const Z=aimPoint(a.h,a.v);
    const fq=RF.Geo.facetQuadric(fc.P,S,Z,1e7);
    const fq0=RF.Geo.facetQuadric(fc.P,S,Z,null);
    const shrink=gShrink*(a.extra||1);
    const cornerDirs=fc.cornerDirs.map(cd=>V.norm(V.add(fc.uc,V.mul(V.sub(cd,fc.uc),shrink))));
    const k0=V.dot(fq0.n,V.sub(fc.P,S));
    const flat3=cornerDirs.map(d=>{ const den=V.dot(fq0.n,d); return den<0?V.add(S,V.mul(d,k0/den)):null; });
    if(flat3.some(q=>!q)) return null;
    const {ex,ey}=RF.Solver.facetFrame(fq,null);
    const poly=(fc.tri?[flat3[0],flat3[1],flat3[2]]:flat3).map(q=>{ const d=V.sub(q,fc.P); return [V.dot(d,ex),V.dot(d,ey)]; });
    const xs=poly.map(q=>q[0]), ys=poly.map(q=>q[1]);
    const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
    let pArea=0; for(let e=0;e<poly.length;e++){ const [ax,ay]=poly[e],[bx,by]=poly[(e+1)%poly.length]; pArea+=ax*by-bx*ay; }
    const pSign=pArea>=0?1:-1;
    const inside2=(x,y)=>{ for(let e=0;e<poly.length;e++){ const [ax,ay]=poly[e],[bx,by]=poly[(e+1)%poly.length];
      if(pSign*((bx-ax)*(y-ay)-(by-ay)*(x-ax))<-1e-9) return false; } return true; };
    const surfPts=[];
    for(let i=0;i<6;i++)for(let j=0;j<6;j++){
      const x=x0+(x1-x0)*(i+0.5)/6, y=y0+(y1-y0)*(j+0.5)/6;
      if(!inside2(x,y)) continue;
      const sp=RF.Solver.surfPoint(fq,fc.P,ex,ey,x,y); if(sp) surfPts.push(sp);
    }
    if(surfPts.length<3) return null;
    const fr=RF.Source.frame(src), L=src.length||4, Rr=src.radius||0.7;
    const srcPts=[];
    for(const tt of [-0.48,-0.24,0,0.24,0.48]) for(let q=0;q<8;q++){ const th=q/8*2*Math.PI;
      srcPts.push(V.add(S,V.add(V.mul(fr.a,tt*L),V.add(V.mul(fr.u,Math.cos(th)*Rr),V.mul(fr.v,Math.sin(th)*Rr))))); }
    for(const tt of [-0.5,0.5]){ srcPts.push(V.add(S,V.mul(fr.a,tt*L)));
      for(let q=0;q<4;q++){ const th=q/4*2*Math.PI+0.4;
        srcPts.push(V.add(S,V.add(V.mul(fr.a,tt*L),V.add(V.mul(fr.u,Math.cos(th)*Rr*0.55),V.mul(fr.v,Math.sin(th)*Rr*0.55))))); } }
    const vs=[], hs=[];
    for(const sp of surfPts) for(const Sp of srcPts){
      const d=V.norm(V.sub(sp.X,Sp)); const rd=V.reflect(d,sp.n);
      if(!(rd[0]>0.15)) continue;
      const tt=(Dd-sp.X[0])/rd[0]; if(!(tt>0)) continue;
      const Lp=V.add(sp.X,V.mul(rd,tt));
      const hv=RF.FarField.hvOf(V.sub(Lp,S),conv);
      if(isFinite(hv[1])){ vs.push(hv[1]); hs.push(hv[0]); }
    }
    if(vs.length<30) return null;
    vs.sort((x,y)=>x-y);
    const mean=vs.reduce((s,x)=>s+x,0)/vs.length;
    const sd=Math.sqrt(vs.reduce((s,x)=>s+(x-mean)*(x-mean),0)/vs.length);
    const nearVs=vs.filter((x,i)=>Math.abs(hs[i]-a.h)<0.85);
    const useVs=nearVs.length>=10?nearVs.slice().sort((x,y)=>x-y):vs;
    a.topEdge=useVs[Math.floor(0.95*(useVs.length-1))];
    a.sigVs=sd; a.meanV=mean;
    return a;
  }
  let sampledN=0; aims.forEach((a,i)=>{ if(a&&a.v<=cutLine(a.h)+0.05&&a.v>cutLine(a.h)-2.6){ if(measureSampled(i)) sampledN++; } });
  aims.forEach(a=>{ if(a&&a.sigVs>2.2&&a.v<=cutLine(a.h)+0.05&&a.v>cutLine(a.h)-2.6) a.extra*=clamp(1.85/a.sigVs,0.45,0.85); });
  aims.forEach(a=>{ if(a&&a.role==='main'&&a.sigVs>2.2&&a.topEdge!==null&&a.topEdge!==undefined){
    const topTgt0=cutLine(a.h)-(a.h<0?0.35:0.10+0.05*clamp((a.h-0.5)/1.5,0,1));
    if(a.topEdge-topTgt0>2.6&&a.sigVs>2.8) a.extra*=0.5; } });
  const dist2=(a,h,v)=>(a.h-h)*(a.h-h)+(a.v-v)*(a.v-v);
  // ---- inclination repair: swap blurry edge facets at the scan heights with sharp deep facets
  {
    const badIdx=[];
    aims.forEach((a,i)=>{ if(a&&!a.drop&&a.role==='main'&&a.h>=-4.5&&a.h<=-0.5&&a.v<=cutLine(a.h)+0.05&&a.v>cutLine(a.h)-1.6&&(a.sigVs||a.sigV||0)>1.6) badIdx.push(i); });
    badIdx.sort((x,y)=>(aims[y].sigVs||aims[y].sigV)-(aims[x].sigVs||aims[x].sigV));
    const swapped=new Set();
    for(const bi of badIdx){
      if(swapped.has(bi)) continue;
      const b=aims[bi];
      let bestI=-1,bestScore=1e18;
      aims.forEach((a,i)=>{ if(!a||a.drop||a.role!=='main'||i===bi||swapped.has(i))return;
        const sv=a.sigVs||a.sigV||9; if(sv>1.0) return;
        if(!(a.v<=cutLine(a.h)-0.1&&a.v>cutLine(a.h)-3.8)) return;
        if(Math.abs(a.h-b.h)>2.5) return;
        const score=Math.hypot(a.h-b.h,a.v-b.v)+3*sv;
        if(score<bestScore){bestScore=score;bestI=i;}
      });
      if(bestI<0) continue;
      const d=aims[bestI];
      const th=b.h,tv=b.v,ts=b.sigZone;
      b.h=d.h;b.v=d.v;b.sigZone=d.sigZone;b.topEdge=null;
      d.h=th;d.v=tv;d.sigZone=ts;d.topEdge=null;
      swapped.add(bi); swapped.add(bestI);
      measureTile(bi); measureTile(bestI);
      if(b.v<=cutLine(b.h)+0.05&&b.v>cutLine(b.h)-2.6) measureSampled(bi);
      if(d.v<=cutLine(d.h)+0.05&&d.v>cutLine(d.h)-2.6) measureSampled(bestI);
    }
  }
  // ---- dedicated glow facets for upper min points
  const glowPts=[[-8,4,64],[8,4,64],[-4,2,135]];
  const used=new Set();
  for(const [gh,gv,gmin] of glowPts){
    let bestI=-1,bestScore=1e18;
    aims.forEach((a,i)=>{ if(!a||a.drop||used.has(i))return;
      const above=a.v>cutLine(a.h);
      const score=dist2(a,gh,gv)+(above?0:60)-Math.min(30,(a.sigV||1)*4)+(a.v<-3?0:25);
      if(score<bestScore){bestScore=score;bestI=i;}
    });
    if(bestI<0) continue;
    const a=aims[bestI]; used.add(bestI);
    const sigD=1.45, peakT=clamp(2.3*gmin,180,620);
    const fluxN=facets[bestI].flux*gShrink2;
    a.extra=clamp(Math.sqrt(peakT*2*Math.PI*(sigD*D2R)**2/Math.max(0.05,fluxN)),0.32,1);
    a.h=gh;a.v=gv;a.role='glow';a.sigZone=sigD; a.topEdge=null; measureTile(bestI);
  }
  // ---- coverage repair for spec min points/zones
  const specPts=[];
  if(input.spec&&input.spec.items) for(const it of input.spec.items){
    if(it.kind==='point'&&it.min>0) specPts.push([it.h,it.v,it.min,it.name]);
    else if(it.kind==='zone'&&it.min>0&&it.poly){ const cx=it.poly.reduce((s,p)=>s+p[0],0)/it.poly.length, cy=it.poly.reduce((s,p)=>s+p[1],0)/it.poly.length; specPts.push([cx,cy,it.min,it.name]); }
  }
  function predIntensity(ph,pv){
    let s=0;
    aims.forEach((a,i)=>{ if(!a||a.drop)return;
      const sV=a.sigVs||a.sigV||a.sigZone, sH=a.sigH||a.sigZone;
      const sVc=clamp(sV,0.22,3.4), sHc=clamp(sH,0.22,3.4);
      const fl=facets[i].flux*Math.pow(gShrink*(a.extra||1),2)*refl;
      const dh=Math.abs(ph-a.h), dv=Math.abs(pv-a.v);
      const kh=1.73*sHc, kv=1.73*sVc;
      const fh=0.5*(1+Math.tanh((kh-dh)/(0.42*sHc))), fv=0.5*(1+Math.tanh((kv-dv)/(0.42*sVc)));
      const area=(2*kh*D2R)*(2*kv*D2R);
      s+=fl/Math.max(1e-9,area)*fh*fv;
    });
    return s;
  }
  function pickDonor(ph,pv){
    let bestI=-1,bestScore=1e18;
    aims.forEach((a,i)=>{ if(!a||a.drop||used.has(i)||a.role==='glow'||a.role.startsWith('repair'))return;
      const inHot=(a.h>-2&&a.h<6&&a.v>-2.4&&a.v<-0.6), ptHot=(ph>-2&&ph<6&&pv>-2.4&&pv<-0.6);
      if(inHot&&!ptHot) return;
      let red=0; aims.forEach((b,j)=>{ if(b&&j!==i&&dist2(b,a.h,a.v)<1.8*1.8) red++; });
      const inBand=(a.v<=cutLine(a.h)&&a.v>cutLine(a.h)-2.6);
      const nearPt=Math.abs(a.h-ph)<3&&Math.abs(a.v-pv)<1.5;
      const score=Math.sqrt(dist2(a,ph,pv))-2.2*Math.min(3,red)+(pv>cutLine(ph)?2.0:2.0)*(a.sigMin||1)-Math.min(3,facets[i].flux/6)+(inBand&&!nearPt?40:0)-(a.v>cutLine(a.h)?18:0);
      if(score<bestScore){bestScore=score;bestI=i;}
    });
    return bestI;
  }
  function stealTo(bestI,ph,pv,pmin,role,sigD,peakT){
    const a=aims[bestI]; used.add(bestI);
    a.h=ph;a.v=pv;a.role=role; a.topEdge=null;
    measureTile(bestI);
    if(pv>cutLine(ph)){
      const sigEff=Math.max(sigD,a.sigMin||0);
      const fluxN=facets[bestI].flux*gShrink2;
      a.extra=clamp(Math.sqrt(peakT*2*Math.PI*(sigEff*D2R)**2/Math.max(0.05,fluxN)),0.35,1.35);
      a.sigZone=sigEff;
    } else {
      a.extra=1; a.sigZone=Math.max(0.35,a.sigMin||sigD);
      if(pv<=cutLine(ph)+0.05&&pv>cutLine(ph)-2.6) measureSampled(bestI);
    }
  }
  for(const [ph,pv,pmin,pname] of specPts){
    let near=1e9; aims.forEach(a=>{ if(a&&!a.drop) near=Math.min(near,Math.sqrt(dist2(a,ph,pv))); });
    const abovePt=pv>cutLine(ph);
    const thrNear=(abovePt&&pv>0.4)?1.0:2.1;
    const needRepair=near>thrNear||(pmin>=300&&pmin<=3000&&near>0.6&&predIntensity(ph,pv)<0.85*pmin)||(abovePt&&pv>0.4&&!(near<=0.5&&predIntensity(ph,pv)>=1.5*pmin));
    if(!needRepair) continue;
    if(used.size>=10) continue;
    const bestI=pickDonor(ph,pv); if(bestI<0) continue;
    stealTo(bestI,ph,pv,pmin,'repair:'+pname,abovePt?1.35:1.7,clamp(2.4*pmin,250,4000));
  }
  // wing hole fill: predicted intensity far below the painted shape in the wing corridor
  for(let hh=-20;hh<=20;hh+=2)for(let vv=-3;vv<=-0.5;vv+=0.5){
    const des=desiredAbs(hh,vv); if(des<2500) continue;
    if(predIntensity(hh,vv)>=0.5*des) continue;
    if(used.size>=9) break;
    const bestI=pickDonor(hh,vv); if(bestI<0) continue;
    stealTo(bestI,hh,vv,des,'fill',1.8,clamp(1.15*des,300,9000));
  }
  // ---- build facets
  const shrunk=envShrunk(env,0.995);
  const surfaces=[]; const intent=[];
  let droppedBlur=0, shifted=0; const failNotes=[];
  facets.forEach((fc,idx)=>{
    const a=aims[idx]; if(!a||a.drop){ if(a&&a.drop) droppedBlur++; return; }
    const z=a.zone;
    let hAim=a.h, vAim=a.v;
    const cut=cutLine(hAim);
    const sigV0=a.sigV||a.sigZone;
    const isAbove=vAim>cut||a.role==='glow'||a.role.startsWith('repair');
    let built=null, failWhy='?';
    const baseShrink=gShrink*(a.extra||1)*((vAim>cut&&a.role==='main')?(hAim<0?0.35:0.75):1);
    let vAimNow=vAim, deepShrink=1;
    if(!isAbove&&a.topEdge!==undefined&&a.topEdge!==null){
      const topTgt=cut-(hAim<0?0.35:0.10+0.05*clamp((hAim-0.5)/1.5,0,1))-(hAim>0?cutExtra:0);
      const need=a.topEdge-topTgt;
      if(need>0){ vAimNow=vAim-Math.min(2.6,need); shifted++; }
    } else if(!isAbove&&sigV0){
      const need=(vAim+1.9*sigV0)-(cut-(hAim<0?0.35:0.10+0.05*clamp((hAim-0.5)/1.5,0,1))-(hAim>0?cutExtra:0));
      if(need>0){
        if(vAim>cut-2.2){ vAimNow=vAim-Math.min(2.0,need); }
        else { vAimNow=vAim-Math.min(1.0,need); if(need>1.0) deepShrink=0.62; }
        shifted++;
      }
    }
    if(!isAbove&&a.role==='main') vAimNow-=hCorrAt(hAim);
    if(!isAbove&&vAimNow<-3.4&&(a.sigVs||sigV0)>2.0) deepShrink*=0.8;
    for(let shrinkF=1;shrinkF>=0.18&&!built;shrinkF=(shrinkF===1?0.85:shrinkF-0.13)){
      const shrink=baseShrink*shrinkF*deepShrink;
      const cornerDirs=fc.cornerDirs.map(cd=>V.norm(V.add(fc.uc,V.mul(V.sub(cd,fc.uc),shrink))));
      const Z=aimPoint(hAim,vAimNow);
      const fq0=RF.Geo.facetQuadric(fc.P,S,Z,null);
      const k0=V.dot(fq0.n,V.sub(fc.P,S));
      const flat3=cornerDirs.map(d=>{ const den=Vv0(fq0,d); return den<0?V.add(S,V.mul(d,k0/den)):null; });
      if(flat3.some(p=>!p)){failWhy='flatnull';continue;}
      const fr2=RF.Solver.facetFrame(fq0,null);
      const apCov=RF.Solver.apertureCov({kind:'poly',pts3:flat3},fc.P,fr2.ex,fr2.ey);
      const isEdge=(!isAbove&&vAim>cut-2.2);
      let sigmaDes=a.sigZone;
      if(isEdge&&a.sigMin) sigmaDes=Math.max(0.3,a.sigMin*1.08);
      else if(isAbove&&!a.role.startsWith('repair')) sigmaDes=Math.max(a.sigZone,1.35);
      if(!isEdge&&a.sigMin) sigmaDes=clamp(sigmaDes,0.35,Math.max(0.5,a.sigMin*1.8));
      const sv=RF.Solver.solveVergence(T,input.source,{P:fc.P,S0:S,Z,apCov},sigmaDes*Dd/R2D);
      let di=1e7;
      if(sv&&sv.ok&&isFinite(sv.di)) di=clamp(sv.di,20,1e7);
      if(isEdge||a.role==='glow') di=sv&&sv.ok&&a.role==='glow'&&isFinite(sv.di)?clamp(sv.di,20,1e7):(isEdge?1e7:di);
      const cq=RF.Geo.facetQuadric(fc.P,S,Z,di);
      const pts3=cornerDirs.map((d,ci)=>{
        const roots=RF.Geo.quadricRay(cq.A,cq.b,fc.P,S,d).filter(t=>t>0);
        if(!roots.length) return null;
        const want=V.dist(S,flat3[ci]);
        const t=roots.reduce((m,x)=>Math.abs(x-want)<Math.abs(m-want)?x:m,Infinity);
        return V.add(S,V.mul(d,t));
      });
      if(pts3.some(p=>!p)){failWhy='ptsnull';continue;}
      if(!pts3.every(p=>RF.Geo.envInside(shrunk,p,0)&&V.dist(p,S)>=keep+0.3)){failWhy='env/keep '+pts3.map(p=>RF.Geo.envInside(shrunk,p,0)?'in':'OUT:'+p.map(x=>x.toFixed(0)).join(',')+'/'+V.dist(p,S).toFixed(1)).join(' ');continue;}
      if(!RF.Geo.envInside(shrunk,fc.P,0)){failWhy='Pout '+fc.P.map(x=>x.toFixed(0)).join(',');continue;}
      built={pts3,di,Z,vAimNow,shrink};
    }
    if(!built){ if(failNotes.length<14) failNotes.push(idx+':'+a.role+':'+failWhy.slice(0,60)); return; }
    const id='F'+idx;
    const clipPts=fc.tri?[built.pts3[0],built.pts3[1],built.pts3[2]]:built.pts3;
    surfaces.push({type:'facet',id,group:'A',P:fc.P.slice(),S0:S.slice(),Z:built.Z,flat:false,di:built.di,
      clip:{kind:'poly',pts3:clipPts},optics:{interaction:'reflect',reflectivity:refl,twoSided:false},
      info:{flux:fc.flux,role:a.role,sigV:a.sigV,aimHV:[hAim,built.vAimNow],shrink:built.shrink}});
    intent[idx]={facet:id,cells:(z.cells||[]).map(c=>[c.idx,c.w])};
  });
  function Vv0(fq,d){ return V.dot(fq.n,d); }
  // ---- outline envelope filter
  let surf=surfaces; const droppedIds=[];
  for(let round=0;round<4&&surf.length;round++){
    let G; try{G=RF.Geo.compile(surf);}catch(e){break;}
    const bad=new Set(); const shrunk2=envShrunk(env,0.999);
    for(let k=0;k<G.n;k++){
      for(const poly of RF.Geo.outline(G,k)){
        for(const p of poly){ if(!RF.Geo.envInside(shrunk2,p,0)||V.dist(p,S)<keep){bad.add(G.metas[k].id);break;} }
        if(bad.has(G.metas[k].id))break;
      }
    }
    if(!bad.size) break;
    if(round===3){ droppedIds.push(...[...bad]); surf=surf.filter(x=>!bad.has(x.id)); break; }
    surf=surf.map(x=>{ if(!bad.has(x.id))return x;
      const P=x.P; return Object.assign({},x,{clip:{kind:'poly',pts3:x.clip.pts3.map(p=>V.add(P,V.mul(V.sub(p,P),0.88)))}}); });
  }
  const kept=new Set(surf.map(x=>x.id));
  const intentOut=intent.map(it=>it&&kept.has(it.facet)?it:{facet:null,cells:(it&&it.cells)||[]}).filter(it=>it.cells&&it.cells.length);
  return {surfaces:surf,intent:intentOut,notes:[
    'hl-v2 f='+grid.f.toFixed(1)+' back='+grid.backDepth.toFixed(1)+' grid='+facets.length+' placed='+surf.length+' gShrink='+gShrink.toFixed(2)+' Ldes='+Math.round(Ldes)+' capFlux='+Math.round(capFlux)+' droppedBlur='+droppedBlur+' shifted='+shifted,
    'sampled='+sampledN+' roles: '+aims.map((a,i)=>a&&a.role!=='main'?i+':'+a.role:'').filter(Boolean).join(' '), 'failNotes: '+failNotes.join(' | ')+' dropped: '+droppedIds.join(' ')+' noSurface: '+aims.map((a,i)=>a&&!surfaces.find(s=>s.id==='F'+i)?i:'').filter(Boolean).join(' ')
  ]};
}
RF.Solvers.register({
  id:'hl-v2', name:'HL v2 (shell + repairs)', version:'2.0', modes:['paint'],
  settings:[
    {key:'minDistance',label:'Min facet distance (mm)',type:'number',min:0,step:0.5,default:0},
    {key:'facetType',label:'Facets',type:'select',options:[{value:'curved',label:'curved'},{value:'flat',label:'flat'}],default:'curved'},
  ],
  solve(input,s,tools){
    s=s||{};
    let P={gScale:1,cutExtra:0,hCorr:{}};
    const trace=tools&&tools.trace;
    let r=solveIt(input,s,P);
    if(trace&&r.surfaces.length){
      try{
        const tr=trace(r.surfaces,{rays:1200000,spec:true,road:true});
        const rows=tr&&tr.spec&&tr.spec.rows;
        if(rows){
          let minR=1e9,maxR=1e9;
          for(const row of rows){
            if(row.name&&row.name.includes('gradient'))continue;
            if(row.name&&row.name.includes('inclination'))continue;
            const bnd=Math.abs(row.bound), val=row.value;
            if(!(bnd>0)||!isFinite(val))continue;
            const ratio=row.isMin?val/bnd:bnd/Math.max(1,val);
            if(row.isMin) minR=Math.min(minR,ratio); else maxR=Math.min(maxR,ratio);
          }
          // scale intensity up/down by (gScale)^2 if both sides have room / need
          let gs=1;
          if(minR<1.12&&maxR>1.15) gs=1.10;
          else if(minR<1.12&&maxR>0.98) gs=1.05;
          if(maxR<0.85&&minR>1.35) gs=0.94;
          if(gs!==1){ P.gScale=gs; const r2=solveIt(input,s,P); if(r2.surfaces.length) r=r2; }
          r.notes=(r.notes||[]).concat(['scaleFB minR='+minR.toFixed(2)+' maxR='+maxR.toFixed(2)+' gs='+gs]);
        }
      }catch(e){}
    }
    if(tools&&tools.progress)tools.progress(1);
    return r;
  }
});
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
