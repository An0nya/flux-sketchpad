/* Flux headlamp bench: particle1-hl-v14g4-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-particle1-hl-v14g4-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// dev segmented reflector v7: structured edge band + sampled mid beam + dedicated flat facets
(function(){
  const D2R=Math.PI/180;
  const norm=v=>{const l=Math.hypot(v[0],v[1],v[2]);return [v[0]/l,v[1]/l,v[2]/l];};
  const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
  const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
  const mul=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const HN=[[-24,.25],[-20,.6],[-16,.9],[-14,2.5],[-13,2.8],[-12,3.2],[-11,2.8],[-9,1.8],[-6,1.5],[-4,2.0],[-2,2.5],[0,3.0],[1,4.0],[1.3,5.0],[2,7.0],[2.4,8.0],[3,7.0],[4,5.5],[6,4.0],[9,2.5],[11,2.8],[12,3.2],[13,2.8],[14,2.5],[16,1.5],[20,.8],[24,.25]];
  function intp(tab,x){ if(x<=tab[0][0]) return tab[0][1]; for(let i=1;i<tab.length;i++) if(x<=tab[i][0]){const a=tab[i-1],b=tab[i]; return a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]);} return tab[tab.length-1][1]; }
  const VT=[[-8,.015],[-6,.035],[-5,.06],[-4,.09],[-3,.18],[-2,.45],[-1.5,.95],[-1.0,1.05],[-.86,1.0],[-.6,1.05],[-.45,.75],[-.3,.35],[-.15,.10],[0,.04],[.3,.004]];
  const VSHIFT=0.9;
  function targetI(H,V){ return intp(HN,H)*1000*intp(VT,V+VSHIFT); }
  // sample N points from density targetI*cosV over domain by fine CDF (row-major)
  function sampleTarget(N,Hlim,Vlim){
    const dH=0.5,dV=0.25, rows=[], nh=Math.round((Hlim[1]-Hlim[0])/dH), nv=Math.round((Vlim[1]-Vlim[0])/dV);
    let tot=0;
    for(let j=0;j<nv;j++) for(let i=0;i<nh;i++){
      const h=Hlim[0]+(i+0.5)*dH, v=Vlim[0]+(j+0.5)*dV;
      const w=Math.max(0,targetI(h,v))*Math.cos(v*D2R)*dH*dV; tot+=w; rows.push(w);
    }
    const pts=[]; let q=0, acc=0;
    for(let k=0;k<N;k++){
      const want=(k+0.5)/N*tot;
      while(q<rows.length-1 && acc+rows[q]<want){acc+=rows[q];q++;}
      const i=q%nh, j=Math.floor(q/nh);
      let frac=rows[q]>0?(want-acc)/rows[q]:0.5; frac=Math.max(0,Math.min(1,frac));
      pts.push({h:Hlim[0]+(i+frac)*dH, v:Vlim[0]+(j+0.5)*dV});
    }
    return pts;
  }
  function build(input,settings,tools){
    const src=input.source,S=src.pos.slice(),env=input.envelope,conv=(input.spec&&input.spec.conv)||'A';
    const a=norm(src.axis||[1,0,0]);
    let u=[0,1,0]; if(Math.abs(dot(u,a))>0.9) u=[0,0,1]; u=norm(sub(u,mul(a,dot(u,a))));
    const v=cross(a,u);
    const maxF=Math.min(100,input.limits.maxFacets);
    const Nphi=18,Nth=5,Nmain=Math.min(90,maxF);
    const dirCell=(th,ph)=>{const st=Math.sin(th),ct=Math.cos(th); return norm(add(mul(a,-ct),add(mul(u,st*Math.cos(ph)),mul(v,st*Math.sin(ph)))));};
    const envT=d=>{const iv=RF.Geo.envInterval(env,S,d); return iv[1];};
    const maxhalf=Math.max(...env.half), margin=Math.max(0.6,0.012*maxhalf), keep=env.keepOut||0;
    const Rcap=1.15*Math.min(env.half[1]||env.half[0],env.half[2]||env.half[0]);
    // source intensity weighting
    const r=src.radius||0.7,L=src.length||4.5;
    const inten=t=>2*r*L*Math.sin(t)+Math.PI*r*r*Math.abs(Math.cos(t));
    const thMin=10*D2R,thMax=122*D2R, Ng=2000;
    const Gth=new Float64Array(Ng+1); let acc=0;
    for(let i=1;i<=Ng;i++){const t0=thMin+(thMax-thMin)*(i-1)/Ng,t1=thMin+(thMax-thMin)*i/Ng; acc+=0.5*(inten(t0)*Math.sin(t0)+inten(t1)*Math.sin(t1))*(t1-t0); Gth[i]=acc;}
    const bounds=[thMin];
    for(let i=1;i<Nth;i++){const want=acc*i/Nth; let lo=0,hi=Ng; while(hi-lo>1){const m=(lo+hi)>>1; if(Gth[m]<want) lo=m; else hi=m;} bounds.push(thMin+(thMax-thMin)*(lo+0.5)/Ng);}
    bounds.push(thMax);
    // cell descriptors + vertical sigma for +axis output
    const cells=[]; const sa2=(L*L)/12, st2=(r*r)/4;
    function sigmaV(dc,rad,g){
      const n=norm(add(mul(dc,-1),g));
      const ez=[0,0,1]; const t=sub(ez,mul(n,2*dot(ez,n))); const w=sub(t,mul(dc,dot(t,dc)));
      const mm=Math.hypot(w[0],w[1],w[2])/Math.max(rad,1e-6); const wa=dot(w,a);
      const vv=(sa2*wa*wa+st2*(dot(w,w)-wa*wa))*mm*mm; return Math.sqrt(Math.max(0,vv))*180/Math.PI;
    }
    for(let ir=0;ir<Nth;ir++) for(let j=0;j<Nphi;j++){
      const ph0=2*Math.PI*j/Nphi,ph1=2*Math.PI*(j+1)/Nphi,tha=bounds[ir],thb=bounds[ir+1];
      const thc=0.5*(tha+thb),phc=0.5*(ph0+ph1),dc=dirCell(thc,phc);
      const rad=Math.max(keep*1.15,Math.min(Rcap,envT(dc)-margin));
      cells.push({ir,j,ph0,ph1,tha,thb,thc,phc,dc,rad,sig0:sigmaV(dc,rad,a)});
    }
    cells.sort((x,y)=>x.sig0-y.sig0);
    const Ntop=Math.min(22,cells.length);
    const topCells=cells.slice(0,Ntop), midCells=cells.slice(Ntop,Nmain);
    // build aims: top band across H, edge anchored using actual sigmaV with aim
    const aims=[];
    const Vcut=-0.35;
    for(let i=0;i<topCells.length;i++){
      const c=topCells[i];
      const H=-21 + 42*i/Math.max(1,topCells.length-1);
      let V=-1.3;
      for(let it=0;it<3;it++){
        const g=RF.FarField.dirOf(H,V,conv);
        const sv=sigmaV(c.dc,c.rad,g);
        V=Vcut-1.9*sv;
      }
      if(Math.abs(H)>7) V -= 0.85*Math.min(1,(Math.abs(H)-7)/8);
      aims.push({cell:c,h:H,v:V,kind:'top'});
    }
    const midAims=sampleTarget(midCells.length,[-24,24],[-7.5,-1.35]);
    midAims.sort((p,q)=>q.v-p.v);
    for(let i=0;i<midCells.length;i++) aims.push({cell:midCells[i],h:midAims[i].h,v:midAims[i].v,kind:'mid'});
    const surfaces=[]; let sid=0;
    function makeCurved(c,P0,H,V,id){
      const aim=RF.FarField.dirOf(H,V,conv);
      let shrink=1.0;
      for(let att=0;att<14;att++){
        const rad=Math.min(c.rad,Math.max(keep*1.15,Math.min(Rcap,envT(c.dc)-margin)))*shrink;
        const P=P0||add(S,mul(c.dc,rad));
        const Z=add(P,mul(aim,1e6));
        const fq=RF.Geo.facetQuadric(P,S,Z,Infinity);
        const dirs=[[c.tha,c.ph0],[c.thb,c.ph0],[c.thb,c.ph1],[c.tha,c.ph1]].map(q=>dirCell(q[0],q[1]));
        const pts=[]; let bad=false;
        for(const d of dirs){
          const roots=RF.Geo.quadricRay(fq.A,fq.b,P,S,d).filter(t=>t>keep*0.5);
          if(!roots.length){bad=true;break;}
          let t=roots[0]; for(const rr of roots) if(Math.abs(rr-rad)<Math.abs(t-rad)) t=rr;
          const q=add(S,mul(d,t));
          if(!RF.Geo.envInside(env,q,-1e-6)||Math.hypot(q[0]-S[0],q[1]-S[1],q[2]-S[2])<keep*1.02){bad=true;break;}
          pts.push(q);
        }
        if(!bad){
          const cand={type:'facet',id:id,group:'A',P,S0:S.slice(),Z,flat:false,di:1e308,
            clip:{kind:'poly',pts3:pts},optics:{interaction:'reflect',reflectivity:input.limits.reflectivity,twoSided:false},
            info:{flux:0,kind:'x'}};
          try{const C=RF.Geo.compile([cand]); for(const poly of RF.Geo.outline(C,0)) for(const q of poly) if(!RF.Geo.envInside(env,q,-5e-6)){bad=true;break;}}catch(e){bad=true;}
          if(!bad) return cand;
        }
        if(P0) return null;
        shrink*=0.95;
      }
      return null;
    }
    const topEntries=[], midEntries=[];
    for(const A of aims){
      const id='F'+(sid+1);
      const surf=makeCurved(A.cell,null,A.h,A.v,id);
      if(surf){ surf.info.kind=A.kind; surfaces.push(surf); sid++; if(A.kind==='top') topEntries.push({surf,cell:A.cell,h:A.h,v:A.v,id}); else if(A.kind==='mid') midEntries.push({surf,cell:A.cell,h:A.h,v:A.v,id}); }
    }
    // calibrate top-band facet top edges so the cut-off is flat: measure each facet alone
    if(topEntries.length){
      const calScene={source:input.source,emitters:[],target:input.target,envelope:input.envelope,sim:{seed:input.seed|0,bounces:3,floor:0.01},modeA:{paint:[]}};
      const fixed=(input.fixed||[]);
      const Ncal=120000, kEdge=0.12, Vtarget=-0.35;
      for(const e of topEntries){
        const s0=e.surf, P=s0.P, hv=RF.FarField.hvOf([s0.Z[0]-P[0],s0.Z[1]-P[1],s0.Z[2]-P[2]],conv);
        const opts={win:[hv[0]-6,hv[0]+6,-3.5,0.5],step:0.05,conv};
        let surf=s0;
        for(let it=0;it<2;it++){
          try{
            const Pc=RF.Engine.prepare(calScene,[surf].concat(fixed));
            Pc.ffStreams=[opts];
            const c=RF.Engine.newCtx(Pc,Ncal,0); RF.Engine.traceRange(c,0,Ncal); c.next=Ncal; c.done=true;
            const G=RF.FarField.build(c,opts);
            const I=(v)=>RF.FarField.intensityAt(G,hv[0],v,kEdge).cd;
            let best=-1,edge=null;
            for(let v=-2.8;v<=0.2;v+=0.05){
              const a=I(v), b=I(v+0.1); if(!(a>0&&b>0)) continue;
              const gg=Math.log(a)-Math.log(b);
              if(gg>best){ best=gg; edge=v; }
            }
            if(edge===null) continue;
            let dV=Vtarget-edge; dV=Math.max(-0.6,Math.min(0.6,dV));
            const nv=e.v+dV; const ns=makeCurved(e.cell,P,hv[0],nv,e.id);
            if(ns){ ns.info.kind='top'; e.surf=ns; e.v=nv; surf=ns; }
          }catch(err){}
        }
        const old=s0; const idx=surfaces.indexOf(old); if(idx>=0 && e.surf!==old) surfaces[idx]=e.surf;
      }
    }
    // Cap the top edge of every mid facet so blurry facets do not leak above the cut-off.
    try{
      const calScene={source:input.source,emitters:[],target:input.target,envelope:input.envelope,sim:{seed:input.seed|0,bounces:3,floor:0.01},modeA:{paint:[]}};
      const fixed=(input.fixed||[]); const Nm=30000, kM=0.22;
      for(const e of midEntries){
        const s0=e.surf, P=s0.P, hv=RF.FarField.hvOf([s0.Z[0]-P[0],s0.Z[1]-P[1],s0.Z[2]-P[2]],conv);
        const opts={win:[hv[0]-6,hv[0]+6,-5,1],step:0.05,conv};
        try{
          const Pc=RF.Engine.prepare(calScene,[s0].concat(fixed)); Pc.ffStreams=[opts];
          const c=RF.Engine.newCtx(Pc,Nm,0); RF.Engine.traceRange(c,0,Nm); c.next=Nm; c.done=true;
          const G=RF.FarField.build(c,opts); let mx=0;
          for(let v=-4.5;v<=0.5;v+=0.05){const cd=RF.FarField.intensityAt(G,hv[0],v,kM).cd; if(cd>mx) mx=cd;}
          if(!(mx>0)) continue;
          let edge=-5; for(let v=0.5;v>=-4.5;v-=0.05){ if(RF.FarField.intensityAt(G,hv[0],v,kM).cd>0.25*mx){ edge=v; break; } }
          if(edge> -0.65){
            const nv=e.v-(edge+0.65);
            const ns=makeCurved(e.cell,P,e.h,nv,e.id);
            if(ns){ ns.info.kind='mid'; const idx=surfaces.indexOf(e.surf); if(idx>=0) surfaces[idx]=ns; e.surf=ns; e.v=nv; }
          }
        }catch(err){}
      }
    }catch(err){}
    // dedicated small curved facets for upper minima / bands
    const patches=[
      {h:2.0,v:0.85,area:58,th:90,ph:0.10,rf:0.45},   // upper right band
      {h:-4.0,v:1.00,area:30,th:90,ph:0.45,rf:0.45},  // 2U 4L (and H4L)
      {h:-8.0,v:0.15,area:14,th:90,ph:0.70,rf:0.45},  // H8L
      {h:-8.0,v:3.70,area:10,th:85,ph:0.85,rf:0.45},  // 4U 8L
      {h:8.0,v:3.70,area:10,th:85,ph:-1.15,rf:0.45},  // 4U 8R
      {h:-20.0,v:-4.0,area:70,th:90,ph:1.80,rf:0.55}, // 4D 20L
      {h:20.0,v:-4.0,area:70,th:90,ph:-1.80,rf:0.55}, // 4D 20R
    ];
    for(const F of patches){
      if(surfaces.length+1>maxF) break;
      const th=F.th*D2R, ph=F.ph;
      const dc=dirCell(th,ph);
      const rad=Math.max(keep*1.5,Math.min(Rcap,envT(dc)-margin)*F.rf);
      const P=add(S,mul(dc,rad)); const aim=RF.FarField.dirOf(F.h,F.v,conv);
      const Z=add(P,mul(aim,1e6));
      const rr=Math.sqrt(F.area/Math.PI);
      const cand={type:'facet',id:'U'+(sid+1),group:'A',P,S0:S.slice(),Z,flat:false,di:1e308,
        clip:{kind:'disc',r:rr},
        optics:{interaction:'reflect',reflectivity:input.limits.reflectivity,twoSided:false},info:{kind:'patch',aim:[F.h,F.v]}};
      let bad=false;
      try{const C=RF.Geo.compile([cand]); for(const poly of RF.Geo.outline(C,0)) for(const q of poly){ if(!RF.Geo.envInside(env,q,-1e-6)) bad=true; if(Math.hypot(q[0]-S[0],q[1]-S[1],q[2]-S[2])<keep*1.02) bad=true; }}catch(e){bad=true;}
      if(!bad){ surfaces.push(cand); sid++; }
    }
    // Direct feedback: equalise the measured cut-off edge at the three inclination scans.
    try{
      const calScene2={source:input.source,emitters:[],target:input.target,envelope:input.envelope,sim:{seed:input.seed|0,bounces:3,floor:0.01},modeA:{paint:[]}};
      const lin=input.spec&&input.spec.items&&input.spec.items.find(it=>it.kind==='linearity');
      const hs=lin&&lin.hs?(lin.hs.slice().sort((a,b)=>a-b)):[-3.5,-2.5,-1.5];
      const v0=lin&&lin.v0!==undefined?lin.v0:-1.9, v1=lin&&lin.v1!==undefined?lin.v1:1.1, scan=lin&&lin.scan||0.05, dvd=lin&&lin.dv||0.1;
      const opts={win:[-12,12,-5,2],step:0.05,conv};
      const Ncal2=3000000;
      for(let pass=0;pass<3;pass++){
        const Pc=RF.Engine.prepare(calScene2,surfaces.concat(input.fixed||[]));
        Pc.ffStreams=[opts];
        const c=RF.Engine.newCtx(Pc,Ncal2,0); RF.Engine.traceRange(c,0,Ncal2); c.next=Ncal2; c.done=true;
        const G=RF.FarField.build(c,opts);
        const edges=hs.map(h=>{ const r=RF.Spec.scanCut(G,h,v0,v1,scan,dvd,0.25,0,0,[-0.4,0]); return r&&Number.isFinite(r.v)?r.v:null; });
        const okEdges=edges.filter(x=>x!==null); if(!okEdges.length) break;
        const mean=okEdges.reduce((a,b)=>a+b,0)/okEdges.length;
        let changed=false;
        for(const e of topEntries){
          // weight by proximity to the scans
          let wsum=0, corr=0;
          for(let i=0;i<hs.length;i++){ const ev=edges[i]; if(ev===null) continue; const w=Math.exp(-0.5*((e.h-hs[i])/1.6)**2); wsum+=w; corr+=w*(mean-ev); }
          if(wsum<1e-4) continue;
          let dV=corr/wsum; if(Math.abs(dV)<0.005) continue;
          dV=Math.max(-0.25,Math.min(0.25,dV));
          const ns=makeCurved(e.cell,e.surf.P,e.h,e.v+dV,e.id);
          if(ns){ ns.info.kind='top'; const idx=surfaces.indexOf(e.surf); if(idx>=0) surfaces[idx]=ns; e.surf=ns; e.v+=dV; changed=true; }
        }
        if(!changed) break;
      }
    }catch(err){}
    try{
      const ang=(src.obscuration&&src.obscuration.angle)||30;
      const xb=4.25/Math.tan(ang*D2R)+(src.length||4.5)/2+0.05;
      const sb=add(S,mul(a,xb));
      const rb=Math.min(xb*Math.tan(40*D2R),0.45*Math.min(env.half[1]||env.half[0],env.half[2]||env.half[0]));
      const cand={type:'plane',id:'Baffle',group:'M',P:sb,n:mul(a,-1),clip:{kind:'disc',r:rb},optics:{interaction:'absorb'}};
      let bad=false; try{const C=RF.Geo.compile([cand]); for(const poly of RF.Geo.outline(C,0)) for(const q of poly) if(!RF.Geo.envInside(env,q,-1e-6)) bad=true;}catch(e){bad=true;}
      if(!bad) surfaces.push(cand);
    }catch(e){}
    return {surfaces,notes:['v43 '+surfaces.length]};
  }
  RF.Solvers.register({id:'halogen-lowbeam-segmented',name:'Segmented halogen low beam',version:'1.0',modes:['paint'],settings:[],solve:build});
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
