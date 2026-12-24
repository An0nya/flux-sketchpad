// The photon simulation behind js/drive-three-foglight.js. node tests/tools/fog-mc.js [gFwd gBack wFwd]   (about 7 s)
// Photons from a lamp 8 m up over a road that reflects 10%, in uniform fog that absorbs nothing. Tally the light passing each point (fluence) that has scattered TWICE OR MORE before the point's own scatter is counted:
// order 1+ = light already scattered at least once when it passes. Compare with Phi*sigma*a/(r+b).
const rnd = require('../load.js').load().Drive.rng(20261223);   // seeded, so a rerun gives the same numbers
const PH={gF:+process.argv[2]||.8,gB:+process.argv[3]||-.1,w:+process.argv[4]||.9};
const hg=(g)=>{if(Math.abs(g)<1e-3)return 2*rnd()-1;const q=(1-g*g)/(1-g+2*g*rnd());return(1+g*g-q*q)/(2*g)};
const dirc=(d,c)=>{const s=Math.sqrt(Math.max(0,1-c*c)),p=2*Math.PI*rnd(),[x,y,z]=d,t=Math.sqrt(Math.max(1e-12,1-z*z));if(t<1e-5)return[s*Math.cos(p),s*Math.sin(p),c*Math.sign(z)];return[s*(x*z*Math.cos(p)-y*Math.sin(p))/t+x*c,s*(y*z*Math.cos(p)+x*Math.sin(p))/t+y*c,-s*Math.cos(p)*t+z*c]};
const R=[2,4,8,16,32,64,128],H=8;
function run(sig,N,down){ // tally track length in shells round the lamp, z between 0 and 16 m
 const nb=R.length-1,dir=new Float64Array(nb),sca=new Float64Array(nb),vol=new Float64Array(nb);
 for(let i=0;i<4e6;i++){const r=128*Math.cbrt(rnd()),c=2*rnd()-1,z=H+r*c;if(z<0||z>16)continue;const k=Math.floor(Math.log2(r))-1;if(k>=0&&k<nb)vol[k]+=4/3*Math.PI*128**3/4e6}
 for(let n=0;n<N;n++){let c=2*rnd()-1;if(down)c=-Math.abs(c);const p=2*Math.PI*rnd(),s=Math.sqrt(1-c*c);let d=[s*Math.cos(p),s*Math.sin(p),c],P=[0,0,H],w=1,o=0;
  for(let e=0;e<60;e++){let L=-Math.log(rnd())/sig,g=false;if(d[2]<0){const t=-P[2]/d[2];if(t<L){L=t;g=true}}L=Math.min(L,600);
   const m=Math.max(1,Math.ceil(L/1.5)),dl=L/m;for(let j=0;j<m;j++){const u=(j+rnd())*dl,x=P[0]+u*d[0],y=P[1]+u*d[1],z=P[2]+u*d[2];if(z>16)continue;const r=Math.hypot(x,y,z-H),k=Math.floor(Math.log2(r))-1;if(k>=0&&k<nb)(o?sca:dir)[k]+=w*dl}
   P=[P[0]+L*d[0],P[1]+L*d[1],P[2]+L*d[2]];if(Math.hypot(...P)>900||P[2]>500)break;
   if(g){P[2]=1e-6;w*=.1;if(w<.02)break;const c=Math.sqrt(rnd()),s=Math.sqrt(1-c*c),q=2*Math.PI*rnd();d=[s*Math.cos(q),s*Math.sin(q),c];/* road bounce is not fog */}
   else{d=dirc(d,hg(rnd()<PH.w?PH.gF:PH.gB));o=1}}}
 return R.slice(0,-1).map((r,k)=>({r:Math.sqrt(R[k]*R[k+1]),direct:dir[k]/vol[k]/N,scattered:sca[k]/vol[k]/N}));}
for(const V of[60,200,1000])for(const down of[1]){const sig=3.912/V;const o=run(sig,3e5,down);console.log('V',V,'sigma',sig.toFixed(4));for(const q of o)console.log('  r',q.r.toFixed(1),'direct',q.direct.toExponential(2),'scattered',q.scattered.toExponential(2),'ratio',(q.scattered/q.direct).toFixed(3),'| scattered*r/sigma',(q.scattered*q.r/sig).toFixed(4),'sig*r',(sig*q.r).toFixed(3))}
