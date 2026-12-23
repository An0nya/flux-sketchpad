/* Flux headlamp bench: intellect4free-hl-v13-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-intellect4free-hl-v13-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
RF.Solvers.register({id:'hl-paint',name:'HL paint',version:'0.1',modes:['paint'],settings:[],solve(input,s,tools){
 const res=100;const D=25000,half=input.target.size/2;
 const cells=new Array(res*res).fill(0);
 function set(h,v,w){const u=D*Math.tan(h*Math.PI/180),vv=D*Math.tan(v*Math.PI/180);const i=Math.floor((u+half)/(2*half/res)),j=Math.floor((vv+half)/(2*half/res));if(i>=0&&i<res&&j>=0&&j<res)cells[j*res+i]=w;}
 for(let h=-20;h<=20;h+=0.5)for(let v=-6;v<=-1.5;v+=0.25)set(h,v,1);
 for(let h=-6;h<=6;h+=0.25)for(let v=-3;v<=-1.5;v+=0.1)set(h,v,3);
 set(2,-2,2);
 for(let a=-2;a<=2;a+=0.5)for(let b=-2;b<=2;b+=0.5){set(-4+a,2+b,0.0008);set(-8+a,4+b,0.0004);set(-4+a,0+b,0.0008);set(-8+a,0+b,0.0004);set(8+a,4+b,0.0004);set(4+a,2+b,0.0006);}
 for(let a=-0.6;a<=0.6;a+=0.3)for(let b=-0.3;b<=0.3;b+=0.15){set(2+a,0.5+b,0.02);set(2+a,1.5+b,0.01);}
 const env=JSON.parse(JSON.stringify(input.envelope));const ins=Math.max(0.5,Math.min(3,0.01*Math.min(...env.half)));
 for(let i=0;i<3;i++)env.half[i]=Math.max(0.1,env.half[i]-ins);
 const dist=Math.min(input.target.distance,9000);const sc=dist/input.target.distance;
 const T=JSON.parse(JSON.stringify(input.target));T.distance=dist;T.size=input.target.size*sc;
 const scene={source:input.source,target:T,envelope:env,modeA:{paint:cells,budget:input.limits.maxFacets,facetType:'curved',reflectivity:input.limits.reflectivity,minDistance:0}};
 const g=RF.ModeA.generate(scene);
 return {surfaces:g.surfaces,intent:g.intent,notes:(g.report.warnings||[]).slice(0,3)};
}});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
