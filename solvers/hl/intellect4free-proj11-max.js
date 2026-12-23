/* Flux headlamp bench: intellect4free-proj11-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-intellect4free-proj11-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
RF.Solvers.register({ id: 'flux-proj-lb2v', name: 'flux projector low beam', version: '0.1', modes: ['paint'],
  solve(input, settings, tools) {
    const S=[];
    const D2R=Math.PI/180;
    const src=input.source||{pos:[0,0,0],axis:[1,0,0],radius:0.7,length:5.1,power:1860};
    const env=input.envelope||{center:[88.5,0,0],half:[120,60,60],keepOut:5};
    const O0=src.pos||[0,0,0];
    const hx=env.half[0], hy=env.half[1], hz=env.half[2];
    const cx=env.center[0];
    const xmin=cx-hx, xmax=cx+hx;
    const depth=xmax-xmin;
    const hr=Math.min(hy,hz);
    const f2=Math.min(0.333*depth, xmax-O0[0]-60);
    const e=0.6;const c=f2/2,xc=f2/2,A=c/e,B=Math.sqrt(A*A-c*c);
    const r1=Math.min(0.87*hr, B*0.97, 52);
    S.push({type:'rev',id:'bowl',O:O0,W:[1,0,0],ref:[0,1,0],seg:{kind:'conic',zv:xc-A,R:B*B/A,k:-(c*c)/(A*A),r0:8,r1:r1},front:-1,optics:{interaction:'reflect',reflectivity:0.9}});
    const ze=0.714*(src.radius||0.7);
    const rad=Math.min(48,0.8*hr);
    const pts=[];
    for (let ang=190;ang<360;ang+=40){const y=rad*Math.cos(ang*D2R),z=rad*Math.sin(ang*D2R);pts.push([O0[0]+f2,y.toFixed(2)*1,(z.toFixed(2)*1)]);}
    pts.push([O0[0]+f2,rad,ze]);pts.push([O0[0]+f2,-rad,ze]);
    S.push({type:'plane',id:'shA',P:[O0[0]+f2,0,0],n:[1,0,0],clip:{kind:'poly',pts3:pts},optics:{interaction:'absorb'}});
    const fL=50,xL=O0[0]+f2+fL,aL=Math.min(40,0.66*hr);
    const n=1.49,Rl=(n-1)*fL,kl=-n*n;
    S.push({type:'lens',id:'lens1',O:[xL,0,0],W:[1,0,0],r:aL,front:{z:0,R:Rl,k:kl},back:{z:RF.Geo.conicSag(Rl,kl,aL)+2},ior:n});
    const aims=[[-15,-2],[15,-2],[-20,-4],[20,-4],[8,4],[2,0.5],[-25,-5],[25,-5]];
    const rr=Math.min(45,0.75*hr);
    for (let i=0;i<8;i++){ if(i===5) continue;
      const a=i*45+22.5;
      const y=rr*Math.cos(a*D2R), z=rr*Math.sin(a*D2R);
      const P=[O0[0]+25,y,z];
      const [H,V]=aims[i%aims.length];
      const d=[Math.cos(V*D2R)*Math.cos(H*D2R), -Math.cos(V*D2R)*Math.sin(H*D2R), Math.sin(V*D2R)];
      const Z=[P[0]+d[0]*1e6,P[1]+d[1]*1e6,P[2]+d[2]*1e6];
      S.push({type:'facet',id:'fx'+i,P,S0:[0,0,0],Z,di:1e6,clip:{kind:'disc',r:Math.min(12,0.2*hr)},optics:{interaction:'reflect',reflectivity:0.9}});
    }
    {
      const P=[O0[0]+95,30,10];
      const H=-8,V=4;
      const d=[Math.cos(V*D2R)*Math.cos(H*D2R), -Math.cos(V*D2R)*Math.sin(H*D2R), Math.sin(V*D2R)];
      const Z=[P[0]+d[0]*1e6,P[1]+d[1]*1e6,P[2]+d[2]*1e6];
      S.push({type:'facet',id:'gl',P,S0:[0,0,0],Z,di:1e6,clip:{kind:'disc',r:Math.min(6,0.1*hr)},optics:{interaction:'reflect',reflectivity:0.9}});
    }
    return { surfaces: S, intent: [], notes: [], needs: { bounces: 3 } };
  } });

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
