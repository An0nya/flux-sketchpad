/* Opt-in articulated actors and analytic tree clusters. Poses are built once; CPU and GPU consume the same float32 nodes.
 * Ellipsoids use a conservative distance bound, capsules an exact distance, polynomial smooth union. */
(function(root){
  'use strict';
  const D=root.RF.Drive, MAX_NODES=32, STEPS=96, EPS=.002, BLEND=.045;
  const clamp=x=>Math.max(0,Math.min(1,x)),fract=x=>x-Math.floor(x);
  const GAITS={stand:{stride:1,duty:1,lift:0},walk:{stride:1.05,duty:.68,lift:.12},trot:{stride:1.65,duty:.52,lift:.19},bound:{stride:2.5,duty:.32,lift:.28}};
  // Pure state machine: start and stop through walk; the caller can request a named gait.
  function locomotion(kind,distance,speed,moving,requested) {
    const target=GAITS[requested]?requested:kind==='person'?'walk':speed<1.7?'walk':speed<3.2?'trot':'bound';
    const state=!moving?'stand':distance<.45?'walk':distance<.9&&target==='bound'?'trot':target;
    return {state,distance,stride:GAITS[state].stride};
  }
  // A walker's legs follow the ground it has covered, never the clock: one leg cycle is PERSON_STRIDE metres (two steps of ~0.7 m; a tuning value).
  // BLEND_T: seconds for a stopped walker's legs to settle into a stand. LEG_SWING: primitive leg splay (m), as drive-scenes.js draws it.
  const PERSON_STRIDE=1.45,BLEND_T=.3,LEG_SWING=.11;
  function foot(state,phase,offset,stride,blend=1) {
    const g=GAITS[state]||GAITS.walk,q=fract(phase+offset),stance=q<g.duty,s=stride||g.stride;
    if(state==='stand')return {x:0,z:.045,stance:true};
    const t=(q-g.duty)/(1-g.duty),ease=t*t*(3-2*t),z=.045+(stance?0:g.lift*Math.sin(Math.PI*t));
    const x=stance?s*(g.duty/2-q):s*g.duty*(ease-.5);
    return {x:x*blend,z:.045+(z-.045)*blend,stance};
  }
  // A pedestrian's gait from the distance it has walked (m). stoppedFor: seconds since it stopped, or null while it walks (or before it starts).
  // Returns the motion for build() and the primitive leg splay: the cycle freezes where the walker stopped and the legs settle over BLEND_T.
  function pedestrian(distance,stoppedFor) {
    if(!(distance>0))return {motion:{state:'stand',distance:0,stride:GAITS.stand.stride,blend:0},gait:0};
    const blend=stoppedFor==null?1:clamp(1-stoppedFor/BLEND_T);
    return {motion:{state:blend>0?'walk':'stand',distance,stride:PERSON_STRIDE,blend},gait:LEG_SWING*blend*Math.sin(2*Math.PI*distance/PERSON_STRIDE)};
  }
  // Two-link inverse kinematics in the limb plane; bend chooses the knee/hock side.
  function knee(a,b,l1,l2,bend) {
    const dx=b[0]-a[0],dz=b[2]-a[2],d=Math.max(.001,Math.hypot(dx,dz)),r=Math.min(d,l1+l2-.0001),along=(l1*l1-l2*l2+r*r)/(2*r),h=Math.sqrt(Math.max(0,l1*l1-along*along));
    return [a[0]+dx/d*along+bend*(-dz/d)*h,a[1],a[2]+dz/d*along+bend*(dx/d)*h];
  }
  function stableId(value){let h=2166136261;for(const c of String(value)){h=Math.imul(h^c.charCodeAt(0),16777619);}return h>>>0;}
  // All timings, probabilities and angular acceptance below are gameplay tuning, not measured deer responses.
  const deerEnabled=p=>!!p&&(p.deerBehaviour===undefined?!!p.detailedModels:!!p.deerBehaviour);
  function deerProfile(id){
    const u=n=>D.rng(stableId(String(id)+':deer:'+n))();
    return {trigger:60+140*u(0),turn:.5+.5*u(1),freeze:1.2+3*u(2),never:u(3)<.15,early:u(4)<.2};
  }
  function deerAttention(id,elapsed){
    const p=deerProfile(id),t=Math.max(0,elapsed),turn=p.never?0:clamp(t/p.turn),bolt=p.early?.18:p.turn+p.freeze;
    return {state:elapsed<0?'grazing':t>=bolt?'bolt':p.never?'grazing':t<p.turn?'turning':'freeze',up:elapsed<0?0:turn,turn:elapsed<0?0:turn,bolt,elapsed,profile:p};
  }
  function tree(o){
    const h=o.h||9,v=stableId(o.id||'tree')%3,out=[],x=o.x||0,y=o.y||0,tag={detailPart:'analytic-tree',treeId:o.id};
    out.push({...tag,k:'cyl',x,y,r:h*.018,z0:0,z1:h*.65,mat:o.birch?'trunk-birch':'bark',cls:'veg',detail:{...o,variant:v}});
    for(let i=0;i<6+v;i++){
      const a=i*2.399+v*.7,r=h*(.125+.017*(i%3)),spread=h*(v===1?.13:.16),xx=x+Math.cos(a)*spread,yy=y+Math.sin(a)*spread,z=h*(.48+.045*i);
      const dz=z-h*.37,L=Math.hypot(xx-x,yy-y,dz),cz=(z+h*.37)/2;out.push({...tag,k:'cyl',x:(x+xx)/2,y:(y+yy)/2,r:h*.007,z0:cz-L/2,z1:cz+L/2,axis:[(xx-x)/L,(yy-y)/L,dz/L],mat:o.birch?'trunk-birch':'bark',cls:'veg'});
      out.push({...tag,k:'ell',x:xx,y:yy,z,rx:r,ry:r,rz:r,mat:'foliage',cls:'veg'});
    }
    return out;
  }
  // trees-road (11-28), option treeStyle 'natural' (GPU only; the classic tree() above is untouched).
  // One row per species. A new variety is one more row: its build, how many shape variants, its share of the mix and a foliage tint
  // (multiplies the shaded foliage colour). Card rows follow the table order; the bake and the shader read NATURAL_ROWS.
  // Shapes are in metres for a 9 m tree (k = h / 9 scales them), z up; ported from experiments/halo-perf/tree-cost-lab.html.
  // Every piece carries ntPlane = [crown centre x, y, z, role] (role 1 broadleaf leaves, 2 bark, 3 needles) and ntTie = [tint r, g, b, k].
  const SPECIES=[
    {name:'broadleaf',variants:3,share:65,tint:[1,1,1],build:broadleafPieces},
    {name:'conifer',variants:2,share:35,tint:[.7,.85,1.4],build:coniferPieces},
  ];
  SPECIES.reduce((row,s)=>{s.row=row;return row+s.variants;},0);
  const NATURAL_ROWS=SPECIES.reduce((n,s)=>n+s.variants,0);
  // Tapered cylinder with flat caps between a = centre - axis*hl and b = centre + axis*hl, radius ra at a and rb at b.
  function cone(a,b,ra,rb,extra){const d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],L=Math.hypot(...d);return {k:'cone',x:(a[0]+b[0])/2,y:(a[1]+b[1])/2,z:(a[2]+b[2])/2,axis:d.map(v=>v/L),hl:L/2,ra,rb,cls:'veg',natural:true,...extra};}
  function broadleafPieces(o,v,k,put){
    const spread=[1,.82,1.12][v],lift=[1,1.08,.94][v],turn=v*.9,rnd=D.rng(7001+v),bark=o.birch?'trunk-birch':'bark',C=[0,0,6.2*lift];
    put(cone([0,0,0],[0,0,.7],.4,.24,{mat:bark}),2,C);
    put(cone([0,0,.6],[0,0,4.3],.24,.17,{mat:bark}),2,C);
    for(let i=0;i<3;i++){const a=i*2.1+.4+turn;put(cone([0,0,4.1],[Math.cos(a)*1.5*spread,Math.sin(a)*1.5*spread,6.4*lift],.14,.06,{mat:bark}),2,C);}
    for(let i=0;i<8;i++){const a=i*2.39996+turn,e=.55+.75*(i%3)/2,s=.85+.3*rnd();
      put({k:'ell',x:Math.cos(a)*Math.sin(e)*2.2*spread,y:Math.sin(a)*Math.sin(e)*2.2*spread,z:C[2]+Math.cos(e)*1.5-.3,rx:1.45*s*spread,ry:1.45*s*spread,rz:s,mat:'foliage',cls:'veg',natural:true},1,C);}
    put({k:'ell',x:.2,y:-.1,z:C[2]+1.7,rx:1.3,ry:1.3,rz:.95,mat:'foliage',cls:'veg',natural:true},1,C);
  }
  function coniferPieces(o,v,k,put){
    const tall=[1,1.1][v],wide=[1,.85][v],C=[0,0,5.2*tall];
    put(cone([0,0,0],[0,0,9.6*tall],.22,.04,{mat:o.birch?'trunk-birch':'bark'}),2,C);
    // Layers overlap (2.5 m tall, 1.3 m apart), each tilted up to ~4 degrees and sized +-10 % so the stack doesn't read as a pagoda.
    // They are open underneath (role 3: the shader skips the floor), so from below you look up into the branches.
    const rnd=D.rng(7101+v);
    for(let i=0;i<6;i++){const z=(1.5+i*1.3)*tall,a=rnd()*6.283,lean=.07*rnd(),top=z+2.5*tall;put(cone([0,0,z],[Math.cos(a)*lean*2.5,Math.sin(a)*lean*2.5,top],2.4*wide*(1-i/6.6)*(.9+.2*rnd()),.15,{mat:'foliage'}),3,C);}
  }
  // Which species and shape variant a tree id gets. Birches stay broadleaf.
  function naturalKind(o){
    const id=String(o.id||'tree'),roll=stableId(id+':species')%100;let acc=0,sp=SPECIES[0];
    // o.conifer (12-02, optional): the scene's conifer share in percent (the pass asks for 70); unset keeps the table's shares
    if(typeof o.conifer==='number')sp=roll<o.conifer?SPECIES[1]:SPECIES[0];
    else for(const s of SPECIES){acc+=s.share;if(roll<acc){sp=s;break;}}
    if(o.birch)sp=SPECIES[0];
    const v=stableId(id)%sp.variants;return {species:sp,variant:v,cardRow:sp.row+v};
  }
  // The pieces of one natural tree at o.x, o.y (height o.h). Same tagging as tree(): only the first piece carries detail (the LOD code
  // in drive-three-objects.js finds trees by it), every piece carries treeId. Pass pick = {species, variant, cardRow} to build a given variant (the card bake does).
  // yaw (optional): the road's direction at the tree in this frame's axes. The recipe turns with it, so limbs, leans and leaf cells stay put
  // relative to the road when the world turns about the car on a bend (the card view is picked relative to it too).
  function naturalTree(o,pick,yaw){
    const h=o.h||9,k=h/9,x=o.x||0,y=o.y||0,{species,variant,cardRow}=pick||naturalKind(o),out=[],w=yaw||0,c=Math.cos(w),s=Math.sin(w),R2=(u,v)=>[u*c-v*s,u*s+v*c];
    const put=(ob,role,C)=>{
      const [ox,oy]=R2(ob.x,ob.y),[cx,cy]=R2(C[0],C[1]);
      if(ob.k==='cone'){ob.x=x+ox*k;ob.y=y+oy*k;ob.z*=k;ob.hl*=k;ob.ra*=k;ob.rb*=k;const [ax,ay]=R2(ob.axis[0],ob.axis[1]);ob.axis=[ax,ay,ob.axis[2]];}
      else{ob.x=x+ox*k;ob.y=y+oy*k;ob.z*=k;ob.rx*=k;ob.ry*=k;ob.rz*=k;}
      ob.detailPart='analytic-tree';ob.treeId=o.id;ob.ntPlane=[x+cx*k,y+cy*k,C[2]*k,role];ob.ntTie=[...species.tint,k];ob.yaw=w;
      if(!out.length)ob.detail={...o,species:species.name,variant,cardRow,tint:species.tint,yaw:w};
      out.push(ob);
    };
    species.build(o,variant,k,put);return out;
  }
  // Undergrowth (option undergrowth, trees-road 11-29): low plants for the natural shader copy, built per frame in the GPU path (never on the CPU).
  // ntPlane[3] role: 4 bush leaves (ntTie[3] = bush radius, for crown-relative shading), 5 fern, 6 grass tuft (ntTie[3] = a seed in 0..1).
  // A fern or a grass tuft is one open funnel (kind 8 cone, narrow at the ground); the shader cuts its fronds or blades out by angle and height.
  // Ids come from each plant's own sizes or foliageId, never from its position (the world moves under a fixed eye every frame).
  const UNDER_TINT={bush:[.92,1.05,.85],fern:[.75,1.12,.62],grass:[1.1,1.06,.55]},UNDER_NEAR=60,SPREAD_N=3,SPREAD_MAX=10;
  const roadYaw=(A,x,y)=>{if(!A||!A.frame)return 0;const f=A.frame(x,y);return f&&f.t?Math.atan2(f.t[1],f.t[0]):0;};
  const isBush=ob=>ob.k==='ell'&&ob.mat==='foliage'&&ob.cls==='veg'&&!ob.detailPart&&!ob.foliage&&!ob.natural;
  // 2-4 flattened clusters inside the footprint radius r of the blob they replace (so verge clearance holds), height H.
  function bushPieces(x,y,r,H,id,yaw){
    const R=D.rng(stableId(id+':bush')),n=r<.45?2:r<.8?3:4,out=[],tone=.88+.22*R(),tint=UNDER_TINT.bush.map(c=>c*tone),turn=R()*6.283+(yaw||0);
    for(let i=0;i<n;i++){
      const cr=r*(i?.55+.15*R():.68),d=i?(r-cr)*(.75+.25*R()):0,a=turn+i*2.39996,rz=H*(i?.32+.1*R():.42);
      R();out.push({k:'ell',x:x+Math.cos(a)*d,y:y+Math.sin(a)*d,z:i?rz*1.05:H-rz,rx:cr,ry:cr,rz,yaw:yaw||0,mat:'foliage',cls:'veg',natural:true,under:'bush',underId:id,ntPlane:[x,y,H*.5,4],ntTie:[...tint,r]});
    }
    out[0].plant={kind:'bush',r,H,id};return out;
  }
  function fernPiece(x,y,s,id,yaw){const R=D.rng(stableId(id+':fern')),h=.35+.35*R(),a=R()*6.283+(yaw||0),lean=.06*R(),tone=.9+.2*R();
    return cone([x,y,0],[x+Math.cos(a)*lean,y+Math.sin(a)*lean,h],.05,Math.max(.15,s-.06),{mat:'foliage',under:'fern',underId:id,ntPlane:[x,y,0,5],ntTie:[...UNDER_TINT.fern.map(c=>c*tone),R()],yaw:yaw||0,plant:{kind:'fern',s,id}});}
  function grassPiece(x,y,s,id,yaw){const R=D.rng(stableId(id+':grass')),h=.28+.3*R(),tone=.85+.3*R();
    return cone([x,y,0],[x,y,h],.035,s*(.8+.4*R()),{mat:'foliage',under:'grass',underId:id,ntPlane:[x,y,0,6],ntTie:[...UNDER_TINT.grass.map(c=>c*tone),R()],yaw:yaw||0,plant:{kind:'grass',s,id}});}
  // obs -> obs with every bush (kit.bush) a mini crown and every verge plant (vergeFoliage's two lobes) a bush (45 %), a fern and a tuft
  // (30 %) or three tufts (25 %); plants within UNDER_NEAR m of the eye get two more tufts along the verge, offset away from the road only.
  // A (optional): this frame's road arc; a bush's layout is turned to the road direction at it (A.frame), like natural trees.
  // opt.spread (option undergrowthSpread): each verge plant also scatters SPREAD_N plants past the verge, inside a band that widens with
  // distance from the eye (1.5 m beside the car, SPREAD_MAX m from ~28 m on: a cone, like the view); a plant near the band's edge is drawn
  // smaller so the edge doesn't pop as the car moves. Plants outside the view (opt.tanH = tan of half the horizontal fov) aren't built.
  // opt.cards (option underCards, m; 0 / absent = off): plants become flat cards (underCard below). Spread plants (behind the front row)
  // always; front-row plants past opt.cards m, with a 4 m dithered cross-fade (lod, like the trees' handover).
  function undergrowth(obs,eye,A,opt){
    const plants=new Map(),out=[],e=eye||[-2,.37],spread=!!(opt&&opt.spread),tanH=opt&&opt.tanH||1,cards=+(opt&&opt.cards)||0;
    const gzAt=opt&&opt.groundZ;   // pass (12-02, optional): ground height at x, y; each piece rises to the terrain at its own spot and keeps it in gz
    const add=(ps,behind)=>{
      if(gzAt)for(const pc of ps){const g=gzAt(pc.ntPlane[0],pc.ntPlane[1]);pc.z+=g;pc.ntPlane=[pc.ntPlane[0],pc.ntPlane[1],pc.ntPlane[2]+g,pc.ntPlane[3]];pc.gz=g;}
      if(!cards){out.push(...ps);return;}
      for(let i=0;i<ps.length;){let j=i+1;while(j<ps.length&&!ps[j].plant)j++;const unit=ps.slice(i,j);i=j;
        const f=behind?1:Math.max(0,Math.min(1,(Math.hypot(unit[0].ntPlane[0]-e[0],unit[0].ntPlane[1]-e[1])-(cards-4))/4));
        if(f<1)for(const pc of unit)out.push(f>0?{...pc,lod:[f,1]}:pc);
        if(f>0)out.push(underCard(unit,e,behind?null:[f,-1]));}
    };
    for(const ob of obs){
      if(ob.foliage&&ob.foliageId&&ob.k==='ell'){const lobe=ob.foliageId.endsWith(':-1')?'a':'b',key=ob.foliageId.replace(/:-?1$/,'');if(!plants.has(key))plants.set(key,{});plants.get(key)[lobe]=ob;continue;}
      if(isBush(ob)){add(bushPieces(ob.x,ob.y,ob.rx,ob.z+ob.rz,'b:'+ob.rx.toFixed(4)+':'+ob.rz.toFixed(4),roadYaw(A,ob.x,ob.y)));continue;}
      out.push(ob);
    }
    for(const [key,{a,b}] of plants){
      if(!a||!b){if(a)out.push(a);if(b)out.push(b);continue;}
      const x=(a.x+b.x)/2,y=(a.y+b.y)/2,rad=a.rx/.78,H=a.rz*2,id='v'+key,R=D.rng(stableId(id+':place'));
      // the lobes sit .84 r along the road and .24 r out from each other (vergeFoliage), so the road tangent is that line turned back
      let ux=b.x-a.x,uy=b.y-a.y;const L=Math.hypot(ux,uy)||1,q=-Math.atan2(.12,.42),c=Math.cos(q),sn=Math.sin(q);ux/=L;uy/=L;
      const tx=ux*c-uy*sn,ty=ux*sn+uy*c,side=key.startsWith('-')?-1:1,nx=-ty*side,ny=tx*side,yw=Math.atan2(ty,tx);   // n: away from the road; yw: road direction
      const at=(al,out_)=>[x+tx*al+nx*out_,y+ty*al+ny*out_],roll=stableId(id+':under')%100,tuft=(al,o,j)=>{const [px,py]=at(al,o),g=grassPiece(px,py,.12+.1*R(),id+':'+j,yw);g.underId=id;return g;};   // seeded per tuft, tagged with its plant
      if(roll<45)add(bushPieces(x,y,rad,H,id,yw));
      else if(roll<75)add([fernPiece(x,y,rad,id,yw),tuft(rad*.7,rad*.4,0)]);
      else add([tuft(-rad*.5,.05,0),tuft(0,rad*.3,1),tuft(rad*.5,.1,2)]);
      if(Math.hypot(x-e[0],y-e[1])<UNDER_NEAR)add([tuft(-(1.3+R()),.5*R(),3),tuft(1.3+R(),.5*R(),4)]);
      if(spread)for(let j=0;j<SPREAD_N;j++){
        const Q=D.rng(stableId(id+':spread'+j)),al=(Q()-.5)*5,off=rad+.4+(SPREAD_MAX-.4)*Math.pow(Q(),.8),kind=Q(),size=Q(),[px,py]=at(al,off);
        const dx=px-e[0],dy=py-e[1],w=Math.min(SPREAD_MAX,1.5+.3*Math.max(0,dx)),grow=Math.max(0,Math.min(1,w-off+rad));
        if(grow<=.05||dx<-2||Math.abs(dy)>dx*tanH*1.2+2)continue;
        const sid=id+':s'+j,k=.4+.6*grow;
        const ps=kind<.4?bushPieces(px,py,(.3+.5*size)*k,(.4+.7*size)*k,sid,yw):[kind<.75?fernPiece(px,py,(.3+.3*size)*k+.06,sid,yw):grassPiece(px,py,(.12+.12*size)*k,sid,yw)];
        for(const pc of ps){pc.underId=id;pc.spread=true;}add(ps,true);
      }
    }
    return out;
  }
  // Undergrowth cards (option underCards): UNDER_CARD kinds x variants rows x 8 views. Each kind is baked at a reference size (ref = bush
  // radius / fern or tuft top radius, refH = bush height) in its own fw x fh m frame; a card is that frame scaled by the plant's size.
  // The card's view is picked relative to the plant's road yaw, like the trees'. Texels as bakeNaturalCards; the shader reads them from
  // underCard when planes.w is 7.
  const UNDER_CARD=[{kind:'bush',variants:3,fw:1.5,fh:1,ref:.6,refH:.8},{kind:'fern',variants:2,fw:1.2,fh:.85,ref:.45},{kind:'grass',variants:2,fw:.6,fh:.7,ref:.17}];
  UNDER_CARD.reduce((row,c)=>{c.row=row;return row+c.variants;},0);
  const UNDER_ROWS=UNDER_CARD.reduce((n,c)=>n+c.variants,0);
  function underCard(unit,e,lod){
    const pl=unit[0].plant,c=UNDER_CARD.find(u=>u.kind===pl.kind),x=unit[0].ntPlane[0],y=unit[0].ntPlane[1],yaw=unit[0].yaw||0;
    const sx=(pl.kind==='bush'?pl.r:pl.s)/c.ref,sz=pl.kind==='bush'?pl.H/c.refH:sx,rx=c.fw*sx/2,rz=c.fh*sz/2;
    const row=c.row+stableId(pl.id+':card')%c.variants,ang=Math.atan2(e[1]-y,e[0]-x)-yaw,view=((Math.round(ang*4/Math.PI)%8)+8)%8,a=view*Math.PI/4+yaw;
    const ob={k:'impostor',natural:true,under:pl.kind,underCard:true,underId:unit[0].underId,x,y,z:rz,rx,rz,r:Math.hypot(rx,rz),nx:Math.cos(a),ny:Math.sin(a),nz:0,
      cardIndex:row*8+view,ntPlane:[0,0,row*8+view,7],ntTie:[...unit[0].ntTie.slice(0,3),1],mat:'foliage',bs:[x,y,rz,Math.hypot(rx,rz)]};
    if(unit[0].gz){ob.z+=unit[0].gz;ob.bs[2]+=unit[0].gz;}   // pass: the plant's ground height (undergrowth opt.groundZ)
    if(unit[0].spread)ob.spread=true;if(lod)ob.lod=lod;return ob;
  }
  // JS twin of naturalFragment's underCut (same constants): true where a fern's or a tuft's funnel is cut away (between fronds / blades).
  const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
  function underY(q,ax,hl){return Math.max(0,Math.min(1,((q[0]*ax[0]+q[1]*ax[1]+q[2]*ax[2])+hl)/(2*hl)));}
  function underCut(q,ax,hl,role,sd,rot){
    const y=underY(q,ax,hl),a=(Math.atan2(q[1],q[0])-rot)/(2*Math.PI);
    if(role===5){const u=a*7+sd*7,wi=Math.floor(u),f=Math.abs(fr(u)-.5);let w=.34*Math.pow(Math.sin(Math.PI*Math.min(1,y*1.05+.02)),.6);
      w*=1-.45*smooth(.55,.95,fr(y*11+(fr(u)>.5?.5:0)));return f>w||y>.9+.1*fr(Math.sin(wi*7.13+sd*31)*43758.5);}
    const u=a*17+sd*17,wi=Math.floor(u),f=Math.abs(fr(u)-.5),top=.55+.45*fr(Math.sin(wi*12.9898+sd*78.233)*43758.5);
    return f>.46*Math.pow(Math.max(0,1-y/top),.7)||y>top;
  }
  // Bake: horizontal rays toward the plant; bush clusters shaded like the near shader without leaf cells (crown bend + inner darkening),
  // funnels cut by underCut (near wall, else far wall, else nothing) and shaded as the near shader does (sky-bent normal, darker low down).
  function bakeUnderCards(w,h){
    const views=8,data=new Float32Array(w*h*views*UNDER_ROWS*4),FOLI=D.MAT_KEYS.indexOf('foliage');
    for(const c of UNDER_CARD)for(let v=0;v<c.variants;v++){
      const row=c.row+v,id='card-'+c.kind+v,ps=c.kind==='bush'?bushPieces(0,0,c.ref,c.refH,id,0):[c.kind==='fern'?fernPiece(0,0,c.ref,id,0):grassPiece(0,0,c.ref,id,0)];
      for(let view=0;view<views;view++){
        const angle=view*Math.PI/4,n=[Math.cos(angle),Math.sin(angle)],t=[-n[1],n[0]],dx=-n[0],dy=-n[1],O=4;
        for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++){
          const u=((xx+.5)/w-.5)*c.fw,zz=(yy+.5)/h*c.fh,ox=n[0]*O+t[0]*u,oy=n[1]*O+t[1]*u;let best=Infinity,normal=null,shade=1;
          for(const ob of ps){
            const role=ob.ntPlane[3];
            if(role===4){const s0=surfaces(ob,ox,oy,zz,dx,dy,0)[0];if(!s0||s0.t>=best)continue;
              const P=[ox+dx*s0.t,oy+dy*s0.t,zz],C=ob.ntPlane,r=ob.ntTie[3],cv=[P[0]-C[0],P[1]-C[1],P[2]-C[2]],L=Math.hypot(...cv)||1;let nn=s0.n.slice();if(nn[0]*dx+nn[1]*dy>0)nn=nn.map(q=>-q);
              nn=nn.map((q,i)=>q*.55+cv[i]/L*.45);const M=Math.hypot(...nn)||1;best=s0.t;normal=nn.map(q=>q/M);shade=Math.max(.3,Math.min(1,.3+.7*Math.hypot(cv[0]/r,cv[1]/r,cv[2]/(.8*r))));continue;}
            for(const [far,hit] of [[false,coneHit(ob,ox,oy,zz,dx,dy,0,1e9,false,true)],[true,coneHit(ob,ox,oy,zz,dx,dy,0,1e9,true)]]){
              if(!hit.n||hit.t>=best)continue;const P=[ox+dx*hit.t,oy+dy*hit.t,zz],q=[P[0]-ob.x,P[1]-ob.y,P[2]-ob.z];
              if(underCut(q,ob.axis,ob.hl,role,ob.ntTie[3],ob.yaw||0))continue;
              let nn=hit.n.slice();if(nn[0]*dx+nn[1]*dy>0)nn=nn.map(k=>-k);nn=[nn[0]*.5,nn[1]*.5,nn[2]*.5+.5];const M=Math.hypot(...nn)||1;
              best=hit.t;normal=nn.map(k=>k/M);shade=(.45+.55*underY(q,ob.axis,ob.hl))*(far?.8:1);break;
            }
          }
          if(!normal)continue;
          data.set([normal[0]*t[0]+normal[1]*t[1],normal[2],-(O-best)/c.fh,FOLI+1+.9*shade],4*(((row*views+view)*h+yy)*w+xx));
        }
      }
    }
    return data;
  }
  // The natural trees' far cards: see the comment above bakeNaturalCards.
  const CARD_W=9,CARD_H=12;
  // Shared with naturalFragment (GLSL twins, same constants): a needle layer's wedges. Seed from the layer's height in its tree, 4 or 5
  // sectors, each filled 50-80 % (36-72 degree wedges), the rest a gap.
  const fr=x=>x-Math.floor(x);
  function wedgeSeed(ob){return Math.floor((ob.z-ob.ntPlane[2])/ob.ntTie[3]*10+100);}
  function wedgeGap(lx,ly,sd){const N=4+sd%2,u=Math.atan2(ly,lx)/(2*Math.PI)*N+fr(sd*.6180339),wi=Math.floor(u);return fr(u)>.5+.3*fr(Math.sin(wi*12.9898+sd*.731)*437.5);}
  // See-through: the chance a leaf cell is open grows from 0 at 35 % of the crown radius to 60 % at its edge.
  function seeOpen(radial){return Math.max(0,Math.min(1,(radial-.35)/.65))*.6;}
  // One piece's surfaces along a ray, near first: [{t, n}]. Ellipsoid: both roots. Cone: near hit, then the far side of the body.
  function surfaces(ob,ox,oy,oz,dx,dy,dz){
    if(ob.k==='cone'){const a=coneHit(ob,ox,oy,oz,dx,dy,dz,1e9),out=[];if(a.n)out.push({t:a.t,n:a.n});if(ob.ntPlane[3]!==2){const b=coneHit(ob,ox,oy,oz,dx,dy,dz,1e9,true);if(b.n&&(!a.n||b.t>a.t+1e-6))out.push({t:b.t,n:b.n,inner:true});}return out;}
    const ix=1/ob.rx,iy=1/ob.ry,iz=1/ob.rz,px=(ox-ob.x)*ix,py=(oy-ob.y)*iy,pz=(oz-ob.z)*iz,qx=dx*ix,qy=dy*iy,qz=dz*iz;
    const A=qx*qx+qy*qy+qz*qz,B=2*(px*qx+py*qy+pz*qz),Cc=px*px+py*py+pz*pz-1,q=B*B-4*A*Cc;if(q<0)return [];
    return [-1,1].map((sg,i)=>{const t=(-B+sg*Math.sqrt(q))/(2*A),hx=(ox+t*dx-ob.x)*ix*ix,hy=(oy+t*dy-ob.y)*iy*iy,hz=(oz+t*dz-ob.z)*iz*iz,L=Math.hypot(hx,hy,hz)||1;return {t,n:[hx/L,hy/L,hz/L],inner:i===1};}).filter(c=>c.t>1e-4);
  }
  // The natural trees' far cards: NATURAL_ROWS shape variants x 8 views, w x h texels each, a frame 9 m wide and 12 m tall (the classic
  // bake's 7.2 x 9 clips the wider dome and the taller spruce). Texel = [normal across, normal up, depth, material id + 1 + 0.9 * shade]:
  // the near shader's leaf bend and inner darkening (shade) are baked in, so the card matches the near tree at the handover.
  // Read unfiltered (nearest): the last channel is both the cut-out and the material number, a blended texel would invent both.
  // fx = {wedges, see}: the same gaps as the near shader (wedges exactly, see-through as the same open chance per texel).
  function bakeNaturalCards(w,h,fx){
    fx=fx||{};const views=8,data=new Float32Array(w*h*views*NATURAL_ROWS*4);
    for(const sp of SPECIES)for(let v=0;v<sp.variants;v++){
      const row=sp.row+v,tree=naturalTree({h:9,id:'card'},{species:sp,variant:v,cardRow:row});
      for(let view=0;view<views;view++){
        const angle=view*Math.PI*2/views,n=[Math.cos(angle),Math.sin(angle)],t=[-n[1],n[0]],dx=-n[0],dy=-n[1];
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const yy=((x+.5)/w-.5)*CARD_W,zz=(y+.5)/h*CARD_H,ox=n[0]*12+t[0]*yy,oy=n[1]*12+t[1]*yy;let best=30,normal=null,hitOb=null;
          tree.forEach((ob,pi)=>{
            if(!fx.wedges&&!fx.see){const d=D.hitObj(ob,ox,oy,zz,dx,dy,0,best,0);if(d<best){best=d;normal=D.hit().n.slice();hitOb=ob;}return;}
            for(const [si,c] of surfaces(ob,ox,oy,zz,dx,dy,0).entries()){
              if(c.t>=best)break;
              const P=[ox+dx*c.t,oy+dy*c.t,zz],role=ob.ntPlane[3];
              if(role===3&&fx.wedges&&wedgeGap(P[0]-ob.x,P[1]-ob.y,wedgeSeed(ob)))continue;
              if(role!==2&&fx.see){const C=ob.ntPlane,rad=role===3?[2,2,4.5]:[2.7,2.7,2],radial=Math.hypot((P[0]-C[0])/rad[0],(P[1]-C[1])/rad[1],(P[2]-C[2])/rad[2]);
                if(fr(Math.sin((x*7.13+y*3.71+pi*17.3+si*5.9+view*1.3)*12.9898)*43758.5453)<seeOpen(radial)*.69)continue;}
              best=c.t;normal=c.n.slice();if(normal[0]*dx+normal[1]*dy>0)normal=normal.map(q=>-q);hitOb=ob;break;
            }
          });
          if(!normal)continue;
          const P=[ox-n[0]*best,oy-n[1]*best,zz],C=hitOb.ntPlane,role=C[3],c=[P[0]-C[0],P[1]-C[1],P[2]-C[2]];let shade=1;
          if(role===2)shade=c[2]>-2.2?.6:1;
          else{const L=Math.hypot(...c)||1,rad=role===3?[2,2,4.5]:[2.7,2.7,2];normal=normal.map((q,i)=>q*.55+c[i]/L*.45);const M=Math.hypot(...normal)||1;normal=normal.map(q=>q/M);
            shade=Math.max(.3,Math.min(1,.3+.7*Math.hypot(c[0]/rad[0],c[1]/rad[1],c[2]/rad[2])));}
          data.set([normal[0]*t[0]+normal[1]*t[1],normal[2],-(12-best)/CARD_H,D.MAT_KEYS.indexOf(hitOb.mat)+1+.9*shade],4*(((row*views+view)*h+y)*w+x));
        }
      }
    }
    return data;
  }
  // CPU hit for a cone piece (Inigo Quilez's capped-cone formula; the GPU twin is kind 8 in drive-three-objects.js naturalFragment).
  function coneHit(ob,ox,oy,oz,dx,dy,dz,tmax,far,nocap){   // far: the body's far root, no caps (the far side of a needle layer); nocap: near root, no caps (open funnels)
    const A=ob.axis,h=ob.hl,ra=ob.ra,rb=ob.rb;
    const bax=2*h*A[0],bay=2*h*A[1],baz=2*h*A[2],oax=ox-(ob.x-A[0]*h),oay=oy-(ob.y-A[1]*h),oaz=oz-(ob.z-A[2]*h),obx=oax-bax,oby=oay-bay,obz=oaz-baz;
    const m0=bax*bax+bay*bay+baz*baz,m1=oax*bax+oay*bay+oaz*baz,m2=dx*bax+dy*bay+dz*baz,m3=dx*oax+dy*oay+dz*oaz,m5=oax*oax+oay*oay+oaz*oaz,m9=obx*bax+oby*bay+obz*baz,s=1/Math.sqrt(m0);
    let t=Infinity,n=null;
    if(far||nocap){}
    else if(m1<0){const wx=oax*m2-dx*m1,wy=oay*m2-dy*m1,wz=oaz*m2-dz*m1;if(wx*wx+wy*wy+wz*wz<ra*ra*m2*m2){t=-m1/m2;n=[-bax*s,-bay*s,-baz*s];}}
    else if(m9>0){const q=-m9/m2,wx=obx+dx*q,wy=oby+dy*q,wz=obz+dz*q;if(wx*wx+wy*wy+wz*wz<rb*rb){t=q;n=[bax*s,bay*s,baz*s];}}
    if(!n){const rr=ra-rb,hy=m0+rr*rr,k2=m0*m0-m2*m2*hy,k1=m0*m0*m3-m1*m2*hy+m0*ra*(rr*m2),k0=m0*m0*m5-m1*m1*hy+m0*ra*(rr*m1*2-m0*ra),disc=k1*k1-k2*k0;
      if(disc<0)return {t:Infinity};const q=(-k1+(far?1:-1)*Math.sqrt(disc))/k2,yy=m1+q*m2;if(yy<0||yy>m0)return {t:Infinity};
      const nx=m0*(m0*(oax+q*dx)+rr*bax*ra)-bax*hy*yy,ny=m0*(m0*(oay+q*dy)+rr*bay*ra)-bay*hy*yy,nz=m0*(m0*(oaz+q*dz)+rr*baz*ra)-baz*hy*yy,L=Math.hypot(nx,ny,nz)||1;t=q;n=[nx/L,ny/L,nz/L];}
    return t>1e-4&&t<tmax?{t,n}:{t:Infinity};
  }
  function build(kind, o) {
    o=o||{};const nodes=[],eyes=[],yaw=(o.yaw||0)+(kind==='person'?Math.atan2((o.dir||[1,0])[1],(o.dir||[1,0])[0]):0),c=Math.cos(yaw),s=Math.sin(yaw),F=o.face||1;
    const yawPoint=p=>[c*p[0]-s*p[1],s*p[0]+c*p[1],p[2]];
    // Terrain tilt (the deer on the pass, o.normal = unit surface normal in the route frame): rotate the whole body about the anchor so its up axis becomes the normal
    // (Rodrigues, axis z x n). The ellipsoids keep yaw-only axes (the node format has no pitch), so only the node positions tilt: an approximation, fine for pass slopes.
    let tilt=null;if(kind==='deer'&&o.normal){const n=o.normal,ax=[-n[1],n[0],0],sn=Math.hypot(ax[0],ax[1]),cs=n[2];if(sn>1e-6){const k=[ax[0]/sn,ax[1]/sn,0];tilt=v=>{const d=k[0]*v[0]+k[1]*v[1],cr=[k[1]*v[2],-k[0]*v[2],k[0]*v[1]-k[1]*v[0]];return[v[0]*cs+cr[0]*sn+k[0]*d*(1-cs),v[1]*cs+cr[1]*sn+k[1]*d*(1-cs),v[2]*cs+cr[2]*sn];};}}
    const point=tilt?p=>tilt(yawPoint(p)):yawPoint, id=k=>D.MAT_KEYS.indexOf(k);
    const ell=(p,r,m,angle=0)=>{p=point(p);nodes.push([...p,0,...r,1,0,0,angle,id(m)]);};
    const cap=(a,b,r,m)=>{a=point(a);b=point(b);nodes.push([...a,r,...b,0,0,0,0,id(m)]);};
    const attention=o.attention;let eyeNormal=null,pose=null;   // pose: the joints, for the skinned mesh (drive-three-actormesh.js, option meshActors)
    const look=()=>stableId(o.id===undefined||o.id===null?(o.modelId===undefined?kind:o.modelId):o.id);
    const legacy=(o.gait||0)/(kind==='deer'?.14:.11),state=o.motion?.state||(o.bound?'bound':Math.abs(legacy)>0?'walk':'stand'),settings=GAITS[state]||GAITS.walk;
    const phase=o.motion?o.motion.distance/(o.motion.stride||settings.stride):fract(legacy*.25),blend=o.motion?.blend??1,feet=[];
    if(kind==='person') {
      const pm=o.pedMats||{},torso=pm.torso||(o.ptype==='light'?'cloth-light':o.ptype==='hivis'?'hivis':'cloth-dark'),legsM=pm.legs||'cloth-dark';
      // pm.strips (mix and small clothing modes, drive-scenes.js): reflective tape, 'hivis-tape'. Two torso bands 5 cm tall (flattened ellipsoids just outside the
      // torso at z 1.02 and 1.28, the torso's width at each height plus about 1.2 cm), a cuff on each forearm, a band on each shin above the ankle, and a patch
      // on each shoe. Each band is a few nodes; the whole body stays under MAX_NODES (15 nodes without tape, 23 with).
      pose={kind,point,look:look(),mats:{torso,legs:legsM,vest:o.ptype==='hivis'||!!pm.vest,strips:!!pm.strips},legs:[],arms:[]};
      const tape=!!pm.strips, along=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
      ell([0,0,1.19],[.16,.21,.31],torso);cap([0,0,1.43],[0,0,1.55],.06,'skin');ell([.015,0,1.66],[.1,.095,.13],'skin');
      if(tape){ell([0,0,1.02],[.145,.195,.025],'hivis-tape');ell([0,0,1.28],[.165,.213,.025],'hivis-tape');}
      for(const side of [-1,1]) {
        const f=foot(state,phase,side===1?0:.5,o.motion?.stride,blend),hip=[0,side*.11,.89],ankle=[f.x,side*.11,f.z+.035],k=knee(hip,ankle,.43,.43,1);
        cap(hip,k,.075,legsM);cap(k,ankle,.052,legsM);cap([f.x-.04,side*.11,f.z],[f.x+.12,side*.11,f.z],.045,legsM);feet.push({...f,p:point([f.x,side*.11,f.z])});pose.legs.push({hip,knee:k,ankle,foot:[f.x,side*.11,f.z]});
        if(tape){cap(along(k,ankle,.8),along(k,ankle,.95),.06,'hivis-tape');cap([f.x+.04,side*.11,f.z],[f.x+.12,side*.11,f.z],.047,'hivis-tape');}
        const swing=state==='stand'?0:Math.sin(2*Math.PI*(phase+(side===1?0:.5)))*.32*blend,shoulder=[0,side*.23,1.4],elbow=[-swing*.55,side*.24,1.13],hand=[-.04-swing,side*.24,.9];
        pose.arms.push({shoulder,elbow,hand});cap(shoulder,elbow,.06,torso);cap(elbow,hand,.045,torso);ell(hand,[.05,.045,.06],'skin');
        if(tape)cap(along(elbow,hand,.6),along(elbow,hand,.8),.052,'hivis-tape');
      }
    } else if(kind==='deer') {
      const bound=state==='bound',cycle=fract(phase),air=bound?Math.max(0,Math.sin((cycle-.3)/.7*Math.PI))*.20:0,flex=bound?Math.sin(cycle*2*Math.PI)*.07:0,z=air;
      ell([0,F*.05,1.02+z],[.22,.53,.27],'fur');ell([0,-F*.36,1.02+z],[.205,.26,.34],'fur');ell([0,F*.37,1.01+z+flex],[.20,.26,.28],'fur');
      const up=attention?attention.up:1,turn=attention?attention.turn:1;
      const target=Math.atan2(-(o.y||0),-(o.x||1))-yaw,delta=Math.atan2(Math.sin(target-Math.PI),Math.cos(target-Math.PI)),angle=attention?F*Math.PI/2*(1-turn)+delta*turn:0;
      if(attention)eyeNormal=[-Math.cos(yaw+angle),-Math.sin(yaw+angle),0];
      const hc=[-.03,-F*(1.02-.25*up),.36+1.06*up+z],co=Math.cos(angle),si=Math.sin(angle),head=p=>[hc[0]+co*p[0]-si*p[1],hc[1]+si*p[0]+co*p[1],hc[2]+p[2]];
      pose={kind,point,look:look(),F,lift:z,flex,up,dir:[0,-F,0],head,body:p=>[p[1],-F*p[0],p[2]],legs:[]};
      cap([0,-F*.42,1.13+z],attention?head([0,F*.12,-.03]):[-.025,-F*.65,1.39+z],.115,'fur');ell(hc,[.095,.20,.115],'fur',angle);
      cap(head([-.04,-F*.07,-.02]),head([-.16,-F*.10,-.05]),.065,'fur');
      for(const side of [-1,1]) {
        ell(attention?head([side*.10,F*(.08-side*.055),.185]):[side*.10,-F*(.69+side*.055),1.605+z],[.038,.063,.125],'fur',angle);
        for(const end of [-1,1]) {
          const offset=bound?(end===-1?0:.16):state==='trot'?(side*end===1?0:.5):(side===1?0:.5)+(end===1?.25:0),f=foot(state,phase,offset),hip=[0,side*.13,.90+z+(end===1?flex:0)],ankle=[f.x,side*.13,f.z];
          const hock=[f.x-(end===1?.11:.025),side*.13,f.z+.25],k=knee(hip,hock,.34,.34,end===1?-1:1),map=p=>[p[1],F*(end*.40-p[0]),p[2]];
          pose.legs.push({hind:end===1,hip:map(hip),knee:map(k),hock:map(hock),ankle:map(ankle)});cap(map(hip),map(k),end===1?.07:.055,'fur');cap(map(k),map(hock),.035,'fur');cap(map(hock),map(ankle),.021,'fur');ell(map(ankle),[.035,.05,.045],'tyre');feet.push({...f,p:point(map(ankle))});
        }
        if(!attention)eyes.push(point([-.145,-F*.81+side*.065,1.475+z]));else if(up>.15)eyes.push(point(head([-.115,-F*.04+side*.065,.055])));
      }
      cap([0,F*.53,1.08+z],[0,F*.67,1.12+z],.045,'fur');cap([0,F*.57,1.065+z],[0,F*.66,1.095+z],.027,'cloth-light');
    } else {
      const h=o.h||9;
      cap([0,0,0],[0,0,h*.72],.14,'bark');
      for(let i=0;i<7;i++) {
        const a=i*2.399,r=h*(.12+.025*(i%3)),z=h*(.46+.06*i),x=Math.cos(a)*r*.72,y=Math.sin(a)*r*.72;
        cap([0,0,h*.40],[x,y,z],.065,'bark');ell([x,y,z],[r,r*.85,r*1.13],'foliage');
      }
    }
    if(nodes.length>MAX_NODES)throw Error('model node limit');
    // Rotated ellipsoids retain their local axes. Texel 3 stores cosine/sine once per pose.
    for(const n of nodes){n[8]=Math.cos(yaw+n[10]);n[9]=Math.sin(yaw+n[10]);}
    let lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(const n of nodes){const r=n[7]===1?Math.max(n[4],n[5],n[6]):n[3];for(let j=0;j<3;j++){lo[j]=Math.min(lo[j],n[j]-r,n[7]===0?n[4+j]-r:Infinity);hi[j]=Math.max(hi[j],n[j]+r,n[7]===0?n[4+j]+r:-Infinity);}}
    const z=(lo[2]+hi[2])/2,r=Math.hypot(Math.max(Math.abs(lo[0]),Math.abs(hi[0])),Math.max(Math.abs(lo[1]),Math.abs(hi[1])),(hi[2]-lo[2])/2)+BLEND*nodes.length/4;
    const data=new Float32Array(nodes.flat());for(let i=0;i<nodes.length;i++){data[i*12+2]-=z;if(data[i*12+7]===0)data[i*12+6]-=z;}
    if(pose)pose.zc=z;
    return {k:'sdf',x:o.x||0,y:o.y||0,z,r,pose,nodes:data,nodeCount:nodes.length,mat:kind==='deer'?'fur':kind==='tree'?'foliage':'cloth-dark',cls:kind==='tree'?'veg':kind,ptype:o.ptype,state,phase,feet,eyes:eyes.map(p=>[p[0]+(o.x||0),p[1]+(o.y||0),p[2]]),gameHazard:o.gameHazard||0,attention,eyeNormal};
  }
  function cylinder(ob,ox,oy,oz,dx,dy,dz,tmax){
    const A=ob.axis,p=[ox-ob.x,oy-ob.y,oz-(ob.z0+ob.z1)/2],d=[dx,dy,dz],half=(ob.z1-ob.z0)/2,pa=p.reduce((s,v,i)=>s+v*A[i],0),da=d.reduce((s,v,i)=>s+v*A[i],0),q=p.map((v,i)=>v-A[i]*pa),v=d.map((v,i)=>v-A[i]*da),a=v.reduce((s,n)=>s+n*n,0),b=q.reduce((s,n,i)=>s+2*n*v[i],0),c=q.reduce((s,n)=>s+n*n,0)-ob.r*ob.r;
    let t=tmax,n=null;const disc=b*b-4*a*c;
    if(a>1e-12&&disc>=0)for(const sign of [-1,1]){const h=(-b+sign*Math.sqrt(disc))/(2*a);if(h>1e-4&&h<t&&Math.abs(pa+h*da)<=half){t=h;n=q.map((x,i)=>(x+h*v[i])/ob.r);}}
    if(Math.abs(da)>1e-12)for(const sign of [-1,1]){const h=(sign*half-pa)/da;if(h>1e-4&&h<t&&q.reduce((s,x,i)=>s+(x+h*v[i])**2,0)<=ob.r*ob.r){t=h;n=A.map(x=>sign*x);}}
    return n?{t,n}:{t:Infinity};
  }
  let material=0;
  function distance(ob,x,y,z) {
    const a=ob.nodes;let best=1e20,bid=0;
    for(let i=0;i<ob.nodeCount;i++) {
      const k=i*12;let d;
      if(a[k+7]===1){const px=x-a[k],py=y-a[k+1],pz=z-a[k+2],c=a[k+8],s=a[k+9];d=(Math.hypot((c*px+s*py)/a[k+4],(-s*px+c*py)/a[k+5],pz/a[k+6])-1)*Math.min(a[k+4],a[k+5],a[k+6]);}
      else {const px=x-a[k],py=y-a[k+1],pz=z-a[k+2],bx=a[k+4]-a[k],by=a[k+5]-a[k+1],bz=a[k+6]-a[k+2],h=clamp((px*bx+py*by+pz*bz)/Math.max(1e-12,bx*bx+by*by+bz*bz));d=Math.hypot(px-bx*h,py-by*h,pz-bz*h)-a[k+3];}
      if(d<best)bid=a[k+11];const h=Math.max(BLEND-Math.abs(best-d),0)/BLEND;best=Math.min(best,d)-h*h*BLEND*.25;
    }
    material=bid;return best;
  }
  function trace(ob,ox,oy,oz,dx,dy,dz,tmax) {
    ox-=ob.x;oy-=ob.y;oz-=ob.z;const b=ox*dx+oy*dy+oz*dz,c=ox*ox+oy*oy+oz*oz-ob.r*ob.r,disc=b*b-c;
    if(disc<0)return {t:Infinity,steps:0};let t=Math.max(.0001,-b-Math.sqrt(disc)),end=Math.min(tmax,-b+Math.sqrt(disc)),steps=0;
    for(;steps<STEPS && t<end;steps++) {const d=distance(ob,ox+t*dx,oy+t*dy,oz+t*dz);if(d<EPS){const id=material,x=ox+t*dx,y=oy+t*dy,z=oz+t*dz,e=.001,n=[distance(ob,x+e,y,z)-distance(ob,x-e,y,z),distance(ob,x,y+e,z)-distance(ob,x,y-e,z),distance(ob,x,y,z+e)-distance(ob,x,y,z-e)],L=Math.hypot(...n)||1;return {t,n:n.map(v=>v/L),id,steps:steps+1};}t+=Math.max(d*.8,.0005);}
    return {t:Infinity,steps};
  }
  // on = 'mesh' (option meshActors without detailed models): only deer and people are built, trees are left alone
  function actors(obs,on) {
    if(!on)return obs;const out=[],only=on==='mesh';
    for(const ob of obs) {
      if(ob.detailPart==='tree'&&!only){if(ob.detail)out.push(...tree(ob.detail));continue;}
      if(ob.detailPart!=='person' && ob.detailPart!=='deer'){out.push(ob);continue;}
      if(!ob.detail)continue;const m=build(ob.detail.kind,{...ob.detail,x:ob.detail.x,y:ob.detail.y,gameHazard:ob.gameHazard}),lz=only&&ob.detail.z||0;m.z+=lz;for(const e of m.eyes)e[2]+=lz;out.push(m);
      // Behavioural pupil: tuned 13 mm diameter; legacy keeps its 13 mm radius.
      // cos^8 incidence acceptance is tuning (half power ~23.5 degrees), not calibrated biology.
      for(const e of m.eyes)out.push({k:'disc',x:e[0],y:e[1],z:e[2],r:m.attention?.0065:.013,nx:m.eyeNormal?m.eyeNormal[0]:-Math.cos(ob.detail.yaw),ny:m.eyeNormal?m.eyeNormal[1]:-Math.sin(ob.detail.yaw),nz:0,eyeFalloff:m.attention?8:0,sub:true,mat:'eyeshine',cls:'deer',gameHazard:ob.gameHazard,surfaceAnchor:[ob.detail.x,ob.detail.y]});   // pass: lift the eye with the deer's body, not with the terrain under the eye (touge lift)
    }
    return out;
  }
  // CR2: the GLB mounts the GPU mesh car is drawn with, per variant (MESH_NAMES order = drive-three-models.js names). Measured in the page
  // (CR2 probe, state.mounts from drive-three-models.js adapt): p = mount point, n = normal, both in the mesh's own frame (x front, y left, z up).
  // Keys are end:type:side exactly as adapt() builds them. Only the keys the kit uses are listed; the page test checks every one.
  const MESH_NAMES=['sedan','suv','hatchback-sports'];
  const MESH_MOUNTS=[
    {'1:head:-1':{p:[2.01,-.62,.68],n:[1,0,0]},'1:head:1':{p:[2.01,.62,.68],n:[1,0,0]},'1:plate:0':{p:[2.0975,0,.43],n:[1,0,0]},
     '-1:tail:-1':{p:[-2.0955,-.58,.72],n:[-1,0,0]},'-1:tail:1':{p:[-2.0955,.58,.72],n:[-1,0,0]},'-1:reflector:-1':{p:[-2.0955,-.58,.58],n:[-1,0,0]},'-1:reflector:1':{p:[-2.0955,.58,.58],n:[-1,0,0]},'-1:plate:0':{p:[-2.0975,0,.43],n:[-1,0,0]},'-1:chmsl:0':{p:[-.9366,0,1.3405],n:[-.8442,0,.5361]}},
    {'1:head:-1':{p:[2.0195,-.47,.7],n:[1,0,0]},'1:head:1':{p:[2.0195,.47,.7],n:[1,0,0]},'1:plate:0':{p:[2.1023,0,.43],n:[1,0,0]},
     '-1:tail:-1':{p:[-1.858,-.54,.8],n:[-1,0,0]},'-1:tail:1':{p:[-1.858,.54,.8],n:[-1,0,0]},'-1:reflector:-1':{p:[-1.858,-.54,.66],n:[-1,0,0]},'-1:reflector:1':{p:[-1.858,.54,.66],n:[-1,0,0]},'-1:plate:0':{p:[-1.86,.61,.4993],n:[-1,0,0]},'-1:chmsl:0':{p:[-1.5709,0,1.3405],n:[-.8576,0,.5144]}},
    {'1:head:-1':{p:[2.0254,-.62,.6296],n:[.9283,0,-.3719]},'1:head:1':{p:[2.0254,.62,.6296],n:[.9283,0,-.3719]},'1:plate:0':{p:[2.1065,0,.4],n:[1,0,0]},
     '-1:tail:-1':{p:[-1.9515,-.7,.77],n:[-1,0,0]},'-1:tail:1':{p:[-1.9515,.7,.77],n:[-1,0,0]},'-1:reflector:-1':{p:[-1.954,-.7,.6304],n:[-.9283,0,.3719]},'-1:reflector:1':{p:[-1.954,.7,.6304],n:[-.9283,0,.3719]},'-1:plate:0':{p:[-2.1065,0,.46],n:[-1,0,0]},'-1:chmsl:0':{p:[-1.3896,0,1.34],n:[-1,0,0]}},
  ];
  // Mount for one car part: the car's variant is stableId(id) mod 3, as adapt() picks it. null = no mount for that key.
  let SET='classic';const carSet=(v)=>{SET=v==='modern'||v==='lineup'?'modern':'classic';return SET;};   // which bodies the traffic wears (option carModels): the lamps sit where that body has them
  function meshMount(id,end,type,side){if(SET==='modern'){const C=globalThis.RF.CarShapes;return C.mounts()[C.kindOf(id)][end+':'+type+':'+side]||null;}const v=MESH_MOUNTS[stableId(id)%MESH_NAMES.length];return v[end+':'+type+':'+side]||null;}
  // The pass car's rigid basis: X = heading (with the face flip F) projected on the road normal, Y = U x X, U = normal. Used by the GPU mesh (drive-three-models.js adapt, update) and the CPU lamps (drive-touge.js).
  function carBasis(m){const F=m.face===-1?-1:1,n=m.normal,t=[Math.cos(m.yaw)*F,Math.sin(m.yaw)*F,(m.grade||0)*F],k=t[0]*n[0]+t[1]*n[1]+t[2]*n[2],X=[t[0]-k*n[0],t[1]-k*n[1],t[2]-k*n[2]],L=Math.hypot(...X),x=X.map(v=>v/L),Y=[n[1]*x[2]-n[2]*x[1],n[2]*x[0]-n[0]*x[2],n[0]*x[1]-n[1]*x[0]];return{X:x,Y,U:n};}
  D.Models={SPECIES,NATURAL_ROWS,UNDER_CARD,UNDER_ROWS,bakeUnderCards,underCut,undergrowth,UNDER_NEAR,roadYaw,CARD_W,CARD_H,bakeNaturalCards,naturalTree,naturalKind,cone:coneHit,TREE_COUNT:128,carBasis,carSet,get carSetNow(){return SET;},meshMount,MESH_MOUNTS,TREE_DISTANCE:140,deerEnabled,deerProfile,deerAttention,build,distance,trace,cylinder,actors,tree,stableId,locomotion,foot,pedestrian,PERSON_STRIDE,BLEND_T,LEG_SWING,GAITS,MAX_NODES,STEPS,EPS,BLEND,material:()=>material};
})(typeof self!=='undefined'?self:globalThis);
