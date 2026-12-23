/* Flux headlamp bench: musespark12c-lit-hl-v13-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-musespark12c-lit-hl-v13-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Halogen low-beam solver — flat facets on plane behind source.
 * Aims are sampled from a hand-tuned distribution shaped to LB2V, not from
 * workingPaint (which spreads too much light above cutoff).
 */
(function(root){
  'use strict';
  const RF = root.RF;
  RF.Solvers.register({
    id: 'hl-lowbeam-v1',
    name: 'Halogen Low Beam v1',
    version: '1.2',
    modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }
    ],
    solve(input, settings, tools){
      const V = RF.V;
      const env = input.envelope;
      const S0 = input.source.pos.slice();
      const keep = Math.max(env.keepOut || 0, 5);
      const maxFacets = Math.min(input.limits.maxFacets || 100, 100);
      const refl = input.limits.reflectivity || 0.9;
      const target = input.target;
      const L = target.distance || 25000;
      const conv = (input.spec&&input.spec.conv)||'A';

      // --- plane x0 behind source ---
      let x0=null;
      for(let d=keep+6; d<=keep+40; d+=2){
        const p=[S0[0]-d, S0[1], S0[2]];
        if(RF.Geo.envInside(env,p,1e-9) && V.dist(p,S0)>=keep-1e-9){ x0=p[0]; break; }
      }
      if(x0===null){
        for(let d=keep+6; d<=keep+30; d+=4){
          const p=[S0[0]+d*0.3, S0[1], S0[2]];
          if(RF.Geo.envInside(env,p,1e-9) && V.dist(p,S0)>=keep-1e-9){ x0=p[0]; break; }
        }
      }
      if(x0===null) x0=S0[0]-keep-8;

      function insideAt(y,z){
        const p=[x0,y,z];
        return RF.Geo.envInside(env,p,1e-9) && V.dist(p,S0)>=keep-1e-9;
      }
      const maxY=(env.half[1]||50)*0.95, maxZ=(env.half[2]||50)*0.95;
      let hy=0,hz=0;
      for(let y=maxY;y>=2;y-=2){
        if(insideAt(S0[1]+y,S0[2]) && insideAt(S0[1]-y,S0[2])){ hy=y*0.85; break; }
      }
      if(!hy) hy=Math.min(40,maxY*0.5);
      for(let z=maxZ;z>=2;z-=2){
        if(insideAt(S0[1],S0[2]+z) && insideAt(S0[1],S0[2]-z)){ hz=z*0.85; break; }
      }
      if(!hz) hz=Math.min(30,maxZ*0.5);
      hy=Math.max(15,hy); hz=Math.max(12,hz);

      // --- build aims: hand-tuned LB2V distribution ---
      // Hotspot below cutoff gets most flux; controlled spill above cutoff for overhead signs;
      // wide spread for 20L/20R; cutoff region for gradient.
      // Weights tuned so hotspot reaches 15000 cd (needs concentration) while overhead minima pass.
      const pools=[
        // hotspot cluster: 1.5D 2R, 0.6D 1.3R, 0.86D V, 1.3D 3R/4R
        {h:2.0, v:-1.5, w:18},{h:1.3, v:-0.6, w:12},{h:0, v:-0.86, w:8},{h:3.0, v:-1.3, w:8},{h:4.0, v:-1.3, w:6},
        // wide below: 2D 9L/9R, 2D 15L/15R, 2D 12L/12R, 4D 20L/20R
        {h:9, v:-2, w:5},{h:-9, v:-2, w:5},{h:15, v:-2, w:3},{h:-15, v:-2, w:3},{h:12, v:-2, w:3},{h:-12, v:-2, w:3},{h:20, v:-4, w:2},{h:-20, v:-4, w:2},{h:4, v:-4, w:2},
        // near shoulder: 0.86D 3.5L
        {h:-3.5, v:-0.86, w:4},
        // overhead signs (small, must not blow max): 4U 8L/R, 2U 4L, H 4L/8L, 1.5U 1-3R
        {h:-8, v:4, w:1.2},{h:8, v:4, w:1.2},{h:-4, v:2, w:1.2},{h:-4, v:0, w:1},{h:-8, v:0, w:1},{h:2, v:1.5, w:1.5},
        // cutoff region: just below -0.4 for gradient
        {h:-2.5, v:-0.6, w:3},{h:-1.5, v:-0.6, w:2},{h:-3.5, v:-0.6, w:2},{h:0, v:-0.3, w:2}
      ];
      let totW=0; for(const p of pools) totW+=p.w;
      // Expand to maxFacets by repeating proportionally
      const aims=[];
      // Deterministic: round-robin weighted
      const counts=pools.map(p=> Math.round(p.w/totW*maxFacets));
      let sCounts=counts.reduce((a,b)=>a+b,0);
      // Adjust to exactly maxFacets
      while(sCounts < maxFacets){ let mi=0; for(let i=1;i<pools.length;i++) if(pools[i].w/totW - counts[i]/maxFacets > pools[mi].w/totW - counts[mi]/maxFacets) mi=i; counts[mi]++; sCounts++; }
      while(sCounts > maxFacets){ let mi=0; for(let i=1;i<pools.length;i++) if(counts[i]/maxFacets - pools[i].w/totW > counts[mi]/maxFacets - pools[mi].w/totW) mi=i; if(counts[mi]>0) counts[mi]--; sCounts--; if(counts[mi]<0) counts[mi]=0; }

      // Add small jitter so facets don't all aim identically (reduces peak but widens)
      let state=(input.seed|0) ^ 0x9e3779b9;
      function rnd(){ state=(state+0x6D2B79F5)|0; let t=Math.imul(state^(state>>>15),1|state); t=(t+Math.imul(t^(t>>>7),61|t))^t; return ((t^(t>>>14))>>>0)/4294967296; }

      for(let i=0;i<pools.length;i++){
        for(let k=0;k<counts[i];k++){
          const jx=(rnd()-0.5)*0.6, jy=(rnd()-0.5)*0.6;
          // keep hotspot tight, wide points wider jitter
          const isHot = pools[i].v < -0.4 && Math.abs(pools[i].h) < 6;
          const scale = isHot ? 0.4 : 0.8;
          aims.push({h: pools[i].h + jx*scale, v: pools[i].v + jy*scale});
        }
      }
      // Shuffle deterministically so grid order doesn't correlate with aim
      for(let i=aims.length-1;i>0;i--){ const j=Math.floor(rnd()*(i+1)); const tmp=aims[i]; aims[i]=aims[j]; aims[j]=tmp; }

      const nFacets=aims.length;
      const cols=Math.ceil(Math.sqrt(nFacets*(hy/hz)));
      const rows=Math.ceil(nFacets/cols);
      const stepY=(2*hy)/cols, stepZ=(2*hz)/rows;
      const hx=Math.min(7, stepY*0.42), hy2=Math.min(7, stepZ*0.42);

      const surfaces=[];
      let idx=0;
      for(let r=0;r<rows && idx<nFacets;r++){
        for(let c=0;c<cols && idx<nFacets;c++){
          const y=S0[1]-hy+(c+0.5)*stepY;
          const z=S0[2]-hz+(r+0.5)*stepZ;
          let P=[x0,y,z];
          if(!RF.Geo.envInside(env,P,1e-9) || V.dist(P,S0)<keep-1e-9){
            let found=false;
            for(const dy of [0,-stepY*0.25,stepY*0.25]){
              for(const dz of [0,-stepZ*0.25,stepZ*0.25]){
                const pp=[x0,y+dy,z+dz];
                if(RF.Geo.envInside(env,pp,1e-9) && V.dist(pp,S0)>=keep-1e-9){ P=pp; found=true; break; }
              }
              if(found) break;
            }
            if(!found) continue;
          }
          const aim=aims[idx];
          const dir=RF.FarField.dirOf(aim.h,aim.v,conv);
          const Z=[P[0]+dir[0]*L,P[1]+dir[1]*L,P[2]+dir[2]*L];
          const n=V.norm(V.add(V.norm(V.sub(S0,P)),dir));
          const ex=V.inPlane(n,null), ey=V.cross(n,ex);
          const pts3=[
            V.add(P,V.add(V.mul(ex,-hx),V.mul(ey,-hy2))),
            V.add(P,V.add(V.mul(ex,hx),V.mul(ey,-hy2))),
            V.add(P,V.add(V.mul(ex,hx),V.mul(ey,hy2))),
            V.add(P,V.add(V.mul(ex,-hx),V.mul(ey,hy2)))
          ];
          let ok=true;
          for(const pt of pts3) if(!RF.Geo.envInside(env,pt,1e-9)){ ok=false; break; }
          if(!ok){
            const sx=hx*0.6, sy=hy2*0.6;
            const pts3s=[
              V.add(P,V.add(V.mul(ex,-sx),V.mul(ey,-sy))),
              V.add(P,V.add(V.mul(ex,sx),V.mul(ey,-sy))),
              V.add(P,V.add(V.mul(ex,sx),V.mul(ey,sy))),
              V.add(P,V.add(V.mul(ex,-sx),V.mul(ey,sy)))
            ];
            let ok2=true;
            for(const pt of pts3s) if(!RF.Geo.envInside(env,pt,1e-9)) ok2=false;
            if(!ok2) continue;
            surfaces.push({type:'facet', id:'F'+idx, group:'A', P, S0:S0.slice(), Z, flat:true, di:V.dist(Z,P), clip:{kind:'poly', pts3:pts3s}, optics:{interaction:'reflect', reflectivity:refl}});
          } else {
            surfaces.push({type:'facet', id:'F'+idx, group:'A', P, S0:S0.slice(), Z, flat:true, di:V.dist(Z,P), clip:{kind:'poly', pts3}, optics:{interaction:'reflect', reflectivity:refl}});
          }
          idx++;
        }
      }
      surfaces.sort((a,b)=> a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      return { surfaces, notes:['hl-lowbeam-v1.2 flat LB2V x0='+x0.toFixed(1)+' facets='+surfaces.length] };
    }
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
