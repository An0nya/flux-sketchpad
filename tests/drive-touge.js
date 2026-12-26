// TG: continuity, road placement, terrain line of sight and grade physics; no browser mocks.
function run(RF, ok) {
  const P=RF.Touge,A=RF.DriveAnim,D=RF.Drive,G=RF.DriveGame,near=(a,b,e=1e-5)=>Math.abs(a-b)<e;
  let continuous=true,maxGrade=0;
  for(const s of [-1600,0,80,240,400,560,880,1080,1280,1480,1600,3200]){
    const a=P.profile(s-1e-6),b=P.profile(s+1e-6);continuous&&=near(a.z,b.z)&&near(a.grade,b.grade);
  }
  for(let s=-1600;s<3200;s++)maxGrade=Math.max(maxGrade,Math.abs(P.profile(s).grade));
  ok('TG height and grade continuous across curves and repeating route',continuous && maxGrade<=.10000001);
  ok('TG true crest and sag, grades change sign',near(P.profile(160).grade,0)&&P.profile(130).grade>0&&P.profile(190).grade<0&&near(P.profile(480).grade,0)&&P.profile(450).grade<0&&P.profile(510).grade>0);
  let joins=true;
  for(let s=0;s<=1800;s+=50){const r=P.route(s,3.5),a=r.surface(-.000001,1),b=r.surface(.000001,1);joins&&=a.p.every((v,i)=>near(v,b.p[i]))&&a.t.every((v,i)=>near(v,b.t[i]));}
  ok('TG horizontal/vertical joins share position and tangent',joins);
  ok('TG recipe includes 30/40 m hairpins and 150/250 m bends', ['30L','40R','150R','250L'].every(k=>P.kinds.includes(k)));
  const bank=P.route(700,3.5),left=bank.surface(0,3),right=bank.surface(0,0);
  ok('TG bank changes cross-road height and normal',Math.abs(left.p[2]-right.p[2])>.1&&Math.abs(left.normal[1])>0);
  const pose=P.attitude(700),axes=[pose.forward,pose.left,pose.up];
  ok('TG camera/lamp axes orthonormal and banked',axes.every(a=>near(Math.hypot(...a),1))&&near(axes[0].reduce((s,v,i)=>s+v*axes[1][i],0),0)&&Math.abs(pose.roll)>.01);
  const r=P.route(125,3.5),q=r.at(40,0),ob=P.lift({k:'box',x:q.p[0],y:q.p[1],z0:0,z1:1,hx:1,hy:1},r);
  ok('TG object base uses surface API, lift is idempotent',near(ob.z0,r.surface(40).p[2])&&P.lift(ob,r)===ob);
  const flat=P.route(125,3.5,false);
  ok('TG CPU fallback surface stays flat',flat.surface(40,2).p[2]===0&&!flat.touge);
  const lut=D.lutFrom(()=>1000,{win:[-90,90,-90,90],step:1});
  const p={A:P.route(80,3.5),touge:true,lamps:[[0,0,.7]],lut,conv:'A'};
  ok('TG crest blocks actual beam sampler, sag has line of sight',P.eyeLux(p,{rel:200,off:0})===0&&P.eyeLux({...p,A:P.route(435,3.5)},{rel:40,off:0})>0);
  const up=G.stoppingDistance(75,1,false,.08),level=G.stoppingDistance(75,1,false),down=G.stoppingDistance(75,1,false,-.08);
  ok('TG downhill braking longer, uphill shorter',up<level&&down>level);
  const v=20,dt=.25,m=G.motion(v,dt,true,false,.08),a=G.G*(.8+.08)/Math.sqrt(1+.08*.08);
  ok('TG grade braking matches gravity plus tyre friction',near(m.v,v-a*dt)&&near(m.dx,v*dt-a*dt*dt/2));
  const src=A.source('road',3.5,false,{},{}),pass=A.source('road',3.5,false,{}, {mountainPass:true});
  ok('TG old source has no pass/tile state; pass explicitly selected',!src.tiles&&pass.tiles.mountain===true);
  // SP (meshSigns, 12-02): the sign plan pinned to the hand-worked table in experiments/halo-perf/sign-rules.md
  const us=P.signPlan(45,'us'),eu=P.signPlan(45,'eu'),signs=(pl)=>pl.items.filter(i=>i.kind==='sign').map(i=>[+i.s.toFixed(1),i.key,i.plate].join(' '));
  ok('SP advisory speeds: 20/40/20/none mph, 30/60/30/none km/h at 70',JSON.stringify(us.bends.map(b=>b.adv))==='[20,40,20,null]'&&eu.posted===70&&JSON.stringify(eu.bends.map(b=>b.adv))==='[30,60,30,null]');
  ok('SP US: hairpin signs 100 ft before the two tight bends, 20 MPH plaques, nothing for the 150 m and 250 m bends',JSON.stringify(signs(us))===JSON.stringify(['619.5 w-hairpin-L w-plate-20','1219.5 w-hairpin-R w-plate-20']));
  ok('SP DE: Kurve 150 m before, with a 30 limit',JSON.stringify(signs(eu))===JSON.stringify(['500 de-103-L de-274-30','1100 de-103-R de-274-30']));
  const chev=us.items.filter(i=>i.kind==='chevron');
  ok('SP chevrons: 9 per tight bend at 40 ft from the start of the curve, on the outside',chev.length===18&&near(chev[1].s-chev[0].s,40*.3048)&&chev.every(i=>i.key===(i.dir>0?'w-chev-L':'w-chev-R')));
  // the selection rules at another speed: at 60 mph the 150 m bend (40 mph) is a 20 mph gap, and it is 100 m after the 30 m hairpin: one Reverse Turn
  // sign (2C.07 para 3, opposite bends under 600 ft apart) with the lower advisory speed, chevrons in both bends, no sign of its own
  const fast=P.signPlan(60,'us'),fs=fast.items.filter(i=>i.kind==='sign');
  ok('SP 60 mph: hairpin + 150 m bend share one Reverse Turn sign (20 MPH), chevrons in both',fs.some(i=>i.key==='w-rturn-L'&&i.plate==='w-plate-20'&&i.bend===0)&&!fs.some(i=>i.bend===1)&&fast.items.some(i=>i.kind==='chevron'&&i.bend===1));
  // DL (meshDelineators, 12-02): the delineator plan against MUTCD 3G.04 / Table 3G-1 (sign-rules.md "Delineators"); EU = the documented defaults
  { const FT=.3048,gaps=(pl)=>pl.stations.map((x,i)=>((pl.stations[(i+1)%pl.stations.length].s-x.s)%1600+1600)%1600);
    const us=P.delineatorPlan('us'),eu=P.delineatorPlan('eu'),g=gaps(us),ge=gaps(eu);
    const Sus=(R)=>Math.max(20,3*Math.sqrt(R/FT-50))*FT;
    const inBend=(pl,G)=>pl.bends.every(b=>pl.stations.every((x,i)=>x.bend!==b.i||x.s>=b.s1-1e-6||Math.abs(G[i]-b.S)/b.S<.05));
    ok('DL US bend spacing S = 3 sqrt(R - 50) ft within 5% (6.3 / 19.2 / 8.2 / 25.4 m), 20 ft minimum',us.bends.every(b=>near(b.S,Sus(b.R),1e-9))&&inBend(us,g)&&near(us.bends[0].S,6.36,.01));
    ok('DL leaving a bend: the first two gaps are 2S and 3S, capped at the straight spacing (all four bends)',us.bends.every(b=>{const i=us.stations.findIndex(x=>near(x.s,b.s1,1e-6));return Math.abs(g[i]-2*b.S)<1e-6&&Math.abs(g[(i+1)%g.length]-Math.min(us.tangent,3*b.S))<1e-6;}));   // capped at the straight spacing
    ok('DL approaching a bend: the last gap before it is 2S, even where the next bend is close',us.bends.every(b=>{const i=us.stations.findIndex(x=>near(x.s,b.s0,1e-6));const j=(i-1+us.stations.length)%us.stations.length;return Math.abs(g[j]-2*b.S)<1e-6;}));
    ok('DL straights: no gap over 200 ft (US) / 50 m (EU), stations at both ends of every bend',Math.max(...g)<=200*FT+1e-6&&Math.max(...ge)<=50+1e-6&&[us,eu].every(pl=>pl.bends.every(b=>pl.stations.some(x=>near(x.s,b.s0,1e-6))&&pl.stations.some(x=>near(x.s,b.s1,1e-6)))));
    ok('DL EU defaults: Swiss table in bends (30 m -> 3.4 m, 150 m -> 12.5 m), inside 5%',near(eu.bends[0].S,3.4,1e-9)&&near(eu.bends[1].S,12.5,1e-9)&&inBend(eu,ge));
    // the world: on, the left posts (none in the 40 m right bend, whose chevrons stand on the left) and, with the mesh rail, the rail reflectors move onto the plan
    const src=A.source('road',3.5,true,{people:false,animals:false,signs:true,posts:true,veg:false,obstacle:false,rpm:false},{mountainPass:true,streetLamps:'sodium',seed:7}),lut={data:new Float32Array(4)};
    const base={src,lane:3.5,touge:true,mountainPass:true,us:true,lut,lowLut:lut},W=(o,d)=>P.world({...base,...o},d,0);
    const off=W({meshRail:true},1200),on=W({meshRail:true,meshDelineators:true},1200),onNoRail=W({meshDelineators:true},1200),plain=W({},1200);
    const nOf=(w,f)=>w.objects.filter(f).length,traced=(ob)=>ob.mat==='reflector-white'&&ob.cls==='post',mrefl=(ob)=>ob.mat==='mreflector-white';
    ok('DL off: no delineator pieces, the traced rail reflectors as before',!(off.furn||[]).some(q=>/^d(elin|rail)-/.test(q.key))&&nOf(off,mrefl)===0&&nOf(off,traced)===nOf(plain,traced)&&nOf(plain,traced)>0);
    ok('DL on + mesh rail: rail reflectors on brackets above the beam (the old behind-the-beam discs gone), left posts; reflectors are traced sub-pixel discs on the marking R_L',on.furn.some(q=>q.key==='drail-us')&&on.furn.some(q=>q.key==='delin-us')&&nOf(on,traced)===0&&nOf(on,mrefl)>0);
    ok('DL on without the mesh rail: the traced rail discs stay, no brackets',nOf(onNoRail,traced)===nOf(plain,traced)&&!onNoRail.furn.some(q=>q.key==='drail-us')&&onNoRail.furn.some(q=>q.key==='delin-us'));
    const hp=W({meshRail:true,meshDelineators:true},1240),lp=hp.furn.filter(q=>q.key==='delin-us').length,rp=hp.furn.filter(q=>q.key==='drail-us').length;
    ok('DL no left posts inside the 40 m right bend (chevrons on the left), rail reflectors still there',(()=>{const A2=P.route(1240,3.5,true);return hp.furn.filter(q=>q.key==='delin-us').every(q=>{let best=1e9,sb=0;for(let s=-10;s<=300;s+=.5){const a=A2.at(s,1.5*3.5+.9);const d=Math.hypot(a.p[0]-q.o[0],a.p[1]-q.o[1]);if(d<best){best=d;sb=s+1240;}}return !(sb>1250+.5&&sb<1350-.5);})&&rp>lp;})(),{left:lp,rail:rp});
  }
  // PLM (meshPowerlines, 12-03): poles behind the rail as furniture, three conductors per span as wire records; off = the traced power lines as before
  { const src=A.source('road',3.5,true,{people:false,animals:false,signs:false,posts:false,veg:false,obstacle:false,rpm:false,powerlines:'on'},{mountainPass:true,streetLamps:'sodium',seed:7,powerlines:'on'}),lut={data:new Float32Array(4)};
    const W=(o)=>P.world({src,lane:3.5,touge:true,mountainPass:true,us:true,lut,lowLut:lut,...o},300,0),off=W({}),on=W({meshPowerlines:true}),pl=(w)=>w.objects.filter(ob=>ob.cls==='powerline');
    const poles=(on.furn||[]).filter(q=>q.key==='upole-us-tel'),power=(on.wires||[]).filter(w=>w.r===.0075),tel=(on.wires||[]).filter(w=>w.r!==.0075);
    ok('PLM off: no pole meshes or wires, traced power lines present',!off.wires&&!(off.furn||[]).some(q=>q.key.startsWith('upole'))&&pl(off).length>0&&!pl(off).some(ob=>ob.meshed),{traced:pl(off).length});
    ok('PLM on: a pole every 60 m, three conductors per span, 15 mm, sagging 0.8 m, and two thicker phone bundles below',poles.length>=5&&power.length===3*(poles.length-1)&&tel.length===2*(poles.length-1)&&tel.every(w=>w.r>.015)&&power.every(w=>w.sag===.8)&&poles.every((q,i)=>i===0||near(Math.hypot(q.o[0]-poles[i-1].o[0],q.o[1]-poles[i-1].o[1]),60,1.5)),{poles:poles.length,wires:on.wires.length});
    const r=P.route(300,3.5,true),toLine=(q,o2)=>{let b=1e9;for(let ss=-12;ss<=305;ss+=.25){const a=r.at(ss,o2);b=Math.min(b,Math.hypot(a.p[0]-q.o[0],a.p[1]-q.o[1]));}return b;};
    ok('PLM poles stand 2 m behind the rail line, on the road\'s far side from it, the wires end on their insulators',poles.filter(q=>q.o[0]>0&&q.o[0]<290).every(q=>near(toLine(q,-3.5/2-1.2),2,.05)&&toLine(q,0)>4.9)&&power.every(w=>[w.a,w.b].every(e=>poles.some(q=>Math.hypot(e[0]-q.o[0],e[1]-q.o[1])<1.1&&[10.54,11.18].some(h=>near(e[2]-q.o[2],h,1e-6))))),poles.map(q=>+toLine(q,-3.5/2-1.2).toFixed(3)));   // poles inside the sampled stretch; each wire end on an insulator top
    ok('PLM on: the traced poles and wires are stand-ins (meshed), none left drawn',pl(on).length>0&&pl(on).every(ob=>ob.meshed));
  }
  // TD (terrainDetail, 12-03): station-varying hillside profiles; the ribbon's columns carry every knot; the road and the flat strip are the plain terrain's
  { const L=3.5,on=P.route(1000,L,true,true),off=P.route(1000,L,true,false);
    let mono=true,count=true;for(let S=0;S<1600;S+=1){const c=P.tdColumns(S,L);count&&=c.length===29;const lo=-P.tdReach(S,-1),hi=P.tdReach(S,1);for(let j=1;j<c.length;j++)mono&&=c[j]>c[j-1]||(c[j]===c[j-1]&&(c[j]===lo||c[j]===hi));mono&&=c[0]===Math.max(-75,lo)&&c[28]===Math.min(75,hi);}   // columns past a cut bank (tdReach) stack on its edge
    ok('TD columns: 29 per row, strictly increasing at every station of the lap',mono&&count);
    let road=true;for(let s=-30;s<300;s+=7)for(const o of [-L/2-2.2,-1,0,2,1.5*L,1.5*L+2.2])road&&=near(on.height(s,o),off.height(s,o),1e-9);
    ok('TD the road and the plain flat strip keep the plain height',road&&!off.terrainDetail&&on.terrainDetail);
    let seam=0;for(const o of [-60,-20,-6,10,30,60])seam=Math.max(seam,Math.abs((P.terrainDetail(1600-1e-4,o,L)-P.terrainDetail(1600-1e-4,0,L))-(P.terrainDetail(1600+1e-4,o,L)-P.terrainDetail(1600+1e-4,0,L))));
    ok('TD lap seam: no step in the hillside at 1600 m',seam<1e-2,{seam});
    // the drawn ground: rows every 2 m, linear between columns. Between two rows, compare the function with the blend of the two rows' linear profiles.
    const rowAt=(S,o)=>{const c=P.tdColumns(S,L);if(o<=c[0])return P.terrainDetail(S,c[0],L);for(let j=1;j<c.length;j++)if(o<=c[j]){const a=P.terrainDetail(S,c[j-1],L),b=P.terrainDetail(S,c[j],L);return a+(b-a)*(o-c[j-1])/(c[j]-c[j-1]);}return P.terrainDetail(S,c[c.length-1],L);};
    let inRow=0;for(let S=0;S<1600;S+=6)for(let o=-74;o<74;o+=.73)if(o>-P.tdReach(S,-1)&&o<P.tdReach(S,1))inRow=Math.max(inRow,Math.abs(rowAt(S,o)-P.terrainDetail(S,o,L)));
    ok('TD within a row the drawn ground is the function but for the 12 cm crease pairs (a column each side of every knot; the corner cut there is under 10 cm)',inRow<.1,{inRow});
    // between rows the drawn surface follows the columns (knot j of one row joins knot j of the next), so compare the function at the drawn point (bilinear in the cell)
    let drawn=0,over=0,cells=0;for(let S=0;S<1600;S+=2){const c0=P.tdColumns(S,L),c1=P.tdColumns(S+2,L),h0=c0.map(o=>P.terrainDetail(S,o,L)),h1=c1.map(o=>P.terrainDetail(S+2,o,L));for(let j=0;j+1<c0.length;j++)for(const f of [.25,.5,.75])for(const g of [.25,.5,.75]){
      const o=(c0[j]*(1-g)+c0[j+1]*g)*(1-f)+(c1[j]*(1-g)+c1[j+1]*g)*f,h=(h0[j]*(1-g)+h0[j+1]*g)*(1-f)+(h1[j]*(1-g)+h1[j+1]*g)*f;const e=Math.abs(h-P.terrainDetail(S+2*f,o,L));drawn=Math.max(drawn,e);cells++;if(e>.25)over++;}}
    ok('TD between rows the function stays within 45 cm of the drawn ground (what trees and posts stand on), and over 25 cm at under 1 in 1000 points',drawn<.45&&over<cells/1000,{drawn,over,cells});
    const wd=(S,side)=>P.tdWide(S,side);
    ok('TD wide verges: on the straights only, both sides, up to 10 m',[0,1,2,5].some(k=>wd(k*200+100,1)>5)&&wd(500,-1)>8&&[3,4,6,7].every(k=>{for(let u=0;u<200;u+=5)if(wd(k*200+u,1)>0||wd(k*200+u,-1)>0)return false;return true;}));
    // world(): plants, the overlook rail, the pole line
    const src=A.source('road',3.5,true,{people:false,animals:false,signs:false,posts:true,veg:true,obstacle:false,rpm:false,powerlines:'on'},{mountainPass:true,streetLamps:'sodium',seed:7,powerlines:'on'}),lut={data:new Float32Array(4)};
    const W=(d,o)=>P.world({src,lane:L,touge:true,mountainPass:true,us:true,lut,lowLut:lut,...o},d,0);
    const trees=(w)=>w.objects.filter(ob=>ob.cls==='veg'&&ob.k==='cyl'),tdW=W(880,{terrainDetail:true}),plain=W(880,{});
    const roots=(w,d)=>{const r=P.route(d,L,true,true);return trees(w).map(ob=>{const f=r.frame(ob.x,ob.y);return {s:f.s+d,off:f.off};});};
    const slope=(S,o)=>Math.hypot((P.terrainDetail(S,o+.3,L)-P.terrainDetail(S,o-.3,L))/.6,0);
    ok('TD trees: none of the plain lines, some on the hillsides, every root on ground flatter than 0.5',(()=>{const rs=roots(tdW,880).filter(q=>q.s>860&&q.s<1190);return rs.length>3&&rs.every(q=>slope(q.s,q.off)<.5);})(),{n:trees(tdW).length});   // roots matched to this leg only (the hairpin's other leg passes close by)
    ok('TD off: the plain tree lines as before',trees(plain).length>0&&trees(W(880,{terrainDetail:false})).length===trees(plain).length);
    const a=W(400,{terrainDetail:true,meshTrees:true,undergrowth:true}),b=W(412,{terrainDetail:true,meshTrees:true,undergrowth:true}),idOf=(w)=>new Map(w.objects.filter(ob=>ob.foliageId&&/:td/.test(ob.foliageId)).map(ob=>[ob.foliageId,ob]));
    const ia=idOf(a),ib=idOf(b);let shared=0,same=true;for(const [k,ob] of ia)if(ib.has(k)){shared++;const o2=ib.get(k);same&&=near(ob.rx,o2.rx)&&near(ob.rz,o2.rz);}
    ok('TD shrubs: lobe pairs on the slopes, the same plants as the window slides 12 m',ia.size>10&&shared>ia.size/2&&same,{n:ia.size,shared});
    // 12-23 (the sheet in the sky at 440 m, and shrubs hanging in the air): banks stop halfway to the other leg, plants stop where the drawn ground does
    {   // 12-26: where two legs' hillsides meet, both must have the same height there (they were up to 62 m apart: a striped curtain at 560 m)
      const N=800,X=[0],Y=[0],H=[0];for(let i=1;i<N*3;i++){const k=P.curvature((i*2-1)%1600),h=H[i-1]+k;X[i]=X[i-1]+2*Math.cos(h);Y[i]=Y[i-1]+2*Math.sin(h);H[i]=H[i-1]+2*k;}
      let sum=0,n=0,steep=0;for(const sd of [1,-1])for(let S=0;S<1600;S+=4){const r=P.tdReach(S,sd);steep=Math.max(steep,sd>0?Math.abs(P.terrainDetail(S+4,P.tdReach(S+4,sd),L)-P.terrainDetail(S,r,L)):0);if(r>=75)continue;const i=S/2+N,x=X[i]-Math.sin(H[i])*r*sd,y=Y[i]+Math.cos(H[i])*r*sd;let b=1e9,j2=0;for(let j=i-300;j<=i+300;j++){if(Math.abs(j-i)<20)continue;const d=Math.hypot(X[j]-x,Y[j]-y);if(d<b){b=d;j2=j;}}
        if(b>r+1.5)continue;const S2=(j2-N)*2,s2=Math.sign((x-X[j2])*-Math.sin(H[j2])+(y-Y[j2])*Math.cos(H[j2]));sum+=Math.abs(P.terrainDetail(S,sd*r,L)-P.terrainDetail(S2,s2*Math.min(b,P.tdReach(S2,s2)),L));n++;}
      ok('TD the two legs\' hillsides meet: '+(sum/n).toFixed(2)+' m apart on average over '+n+' places, and their edge has no cliff along the road ('+steep.toFixed(1)+' m per 4 m)',n>200&&sum/n<1.5&&steep<8);}
    {let over=0,cut=0;for(let S=0;S<1600;S+=10){const A2=P.route(S,L,true,true);for(const sd of [1,-1]){const o=P.tdReach(S,sd);if(o<75)cut++;const q=A2.at(0,sd*o).p;for(let s2=-150;s2<=340;s2+=2){const c=A2.at(s2,0).p;if(Math.hypot(c[0]-q[0],c[1]-q[1])<o-2.5)over++;}}}
      ok('TD a bank never reaches past the ground nearest another part of the road; the hairpins are cut',!over&&cut>20,{over,cut});
      let n=0,air=0;for(let d0=0;d0<1600;d0+=80){const A2=P.route(d0,L,true,true),pts=[];for(let s2=-60;s2<=600;s2+=2)pts.push([s2,...A2.at(s2,0).p]);
        for(const ob of W(d0,{terrainDetail:true,meshTrees:true,undergrowth:true}).objects)if(ob.cls==='veg'&&/:c\d/.test(ob.foliageId||'')){n++;let b=1e9,at=0;for(const q of pts){const h=Math.hypot(q[1]-ob.x,q[2]-ob.y);if(h<b){b=h;at=q[0];}}if(b<8&&at>344)air++;}}
      ok('TD no verge plant stands beyond the drawn ground',n>500&&!air,{n,air});}
    // 12-23 (Anya: trees in the road before the 30 m hairpin): the road folds back, so a plant placed up one leg's hillside could stand on the other leg
    {let n=0;const bad=[];for(let d0=0;d0<1600;d0+=100){const A2=P.route(d0,L,true,true),pts=[];for(let s2=-150;s2<=420;s2+=.5)pts.push(A2.at(s2,1.75).p);
      for(const ob of W(d0,{terrainDetail:true,meshTrees:true,undergrowth:true}).objects){if(ob.cls!=='veg')continue;n++;let b=1e9;for(const q of pts)b=Math.min(b,Math.hypot(q[0]-ob.x,q[1]-ob.y));if(b-(ob.foliageId?ob.rx:0)<3.5)bad.push(ob.foliageId||'tree');}}
      ok('TD no plant stands on the paved road of any leg, round the whole lap',n>500&&!bad.length,{n,bad:bad.slice(0,6)});}
    const railAt=(w)=>w.rail;const wr=W(500,{terrainDetail:true,meshRail:true}),wp=W(500,{meshRail:true});
    ok('TD overlook (500 m): the mesh rail runs ~9 m further out than the plain rail, the same count',(()=>{const r=P.route(500,L,true,true),f=(q)=>r.frame(q.o[0],q.o[1]).off;const mid=(arr)=>arr.filter(q=>{const s=r.frame(q.o[0],q.o[1]).s;return s>-20&&s<40;});const A2=mid(wr.rail),B2=mid(wp.rail);return A2.length>5&&A2.length===B2.length&&A2.every((q,i)=>near(f(q)-f(B2[i]),-9,.3));})());
  }
}
module.exports={run};
if(require.main===module){let fails=0;run(require('./load.js').load(),(n,c)=>{console.log((c?'[PASS] ':'[FAIL] ')+n);if(!c)fails++;});console.log(fails?fails+' FAILED':'all TG Node checks passed');process.exitCode=fails?1:0;}
