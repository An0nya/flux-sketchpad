/* Flux headlamp bench: kimik31pro-hl-v12-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-kimik31pro-hl-v12-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Deterministic, traced faceted-reflector solver for single-filament halogen low beams.
 * Only RF's documented solver environment is used. No scene names, clocks, or random numbers. */
(function () {
  'use strict';
  const V = RF.V;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const AIMS = [
    [-20, -2.5], [-15, -2], [-12, -2], [-9, -2], [-5, -1.1],
    [-3.5, -0.9], [-2, -1.0], [0, -0.9], [1.3, -0.7], [2, -1.5],
    [3, -1.3], [4, -1.3], [5, -1.0], [7, -1.1], [9, -2],
    [12, -2], [15, -2], [20, -2.5], [8, 0], [-4, 0],
  ];
  const PRESETS = [
    { sh: [-3,-2,-1,-.5,-.5], left: -1.5, right: -.75, drop: 1 },
    { sh: [-3,-2,-1,0,0], left: -1, right: 0, drop: 1 },
    { sh: [-2,-1,-.5,0,0], left: -1, right: -.5, drop: 1 },
    { sh: [-2,-1,0,0,0], left: -1, right: -.5, drop: 1 },
    { sh: [-1,-.5,0,0,0], left: -.5, right: -.5, drop: 1 },
    { sh: [-3,-2,-1,-1,-1], left: -1.5, right: -1, drop: 1 },
    { sh: [-3,-2,-1,-.5,-.5], left: -1.5, right: -.75, drop: 0 },
    { sh: [-3,-2,-1,-.5,-.5], left: -1.5, right: -.75, drop: 2 },
    { sh: [-2,-1,-.5,-.5,-.5], left: -1, right: -.5, drop: 2, wideSh: .25, wideV: -2.5, lowBand: 1 },
    { sh: [0,0,0,0,0], left: 0, right: 0, drop: 1 },
    { sh: [-1,-1,-1,-.5,-.5], left: -1.5, right: -1.5, drop: 1 },
    { sh: [-4,-3,-2,-1,-1], left: -1, right: -1, drop: 1 },
    { sh: [-3,-2,-1,-.5,-.5], left: -1.5, right: -.75, drop: 3 },
    { sh: [-2,-1,-.5,0,0], left: -1, right: -.5, drop: 3 },
    { sh: [-3,-2,-1,-1,-1], left: -1.5, right: -1, drop: 2 },
    { sh: [-3,-2,-1,0,0], left: -.5, right: 0, drop: 3, wideSh: .25, wideV: -2.5 },
    { sh: [-3,-2,-1,0,0], left: -1, right: -.5, drop: 3, wideSh: .25, wideV: -2.5 },
    { sh: [-2,-1,0,0,0], left: -.5, right: 0, drop: 3, wideSh: .25, wideV: -2.5 },
    { sh: [-3,-2,-1,0,0], left: -1, right: -.5, drop: 4, wideSh: .25, wideV: -2.5 },
  ];

  function design(input, p) {
    const S = input.source.pos, env = input.envelope, refl = input.limits.reflectivity;
    const nr = 5, ns = 20, surfaces = [];
    let lo = 0, hi = Math.max(...env.half) * 2;
    for (let k = 0; k < 40; k++) {
      const m = (lo + hi) / 2;
      if (RF.Geo.envInside(env, [S[0] - m, S[1], S[2]])) lo = m; else hi = m;
    }
    const f = Math.max(6, lo - 0.8), xv = S[0] - f;
    const point = (rho, ph) => [xv + rho * rho / (4 * f), S[1] + rho * Math.cos(ph), S[2] + rho * Math.sin(ph)];
    function rmax(ph) {
      let a = 0, b = Math.hypot(env.half[1], env.half[2]) * 1.5;
      for (let k = 0; k < 36; k++) {
        const m = (a + b) / 2;
        if (RF.Geo.envInside(env, point(m, ph))) a = m; else b = m;
      }
      return a * 0.93;
    }
    for (let j = 0; j < ns; j++) {
      const ph0 = 2 * Math.PI * j / ns, ph1 = 2 * Math.PI * (j + 1) / ns, phc = (ph0 + ph1) / 2;
      const R = rmax(phc), R0 = rmax(ph0), R1 = rmax(ph1);
      for (let i = 0; i < nr; i++) {
        const a = AIMS[j], baseV = Math.abs(a[0]) > 15 ? (p.wideV === undefined ? -4 : p.wideV) : a[1];
        let h = a[0], v = baseV + (Math.abs(a[0]) <= 7 ? p.sh[i] + (h < 0 ? p.left : p.right) : (p.wideSh === undefined ? 1 : p.wideSh) * p.sh[i]), patchScale = 1;
        let special = false;
        if (i === 2 && j === 18) { h = p.bandH || 2; v = 0.8; patchScale = 0.45 * (p.band || 1); special = true; }
        if (i === 1 && j === 18 && p.lowBand > 0) { h = p.bandH || 1; v = p.lowV === undefined ? -.25 : p.lowV; patchScale = 0.45 * p.lowBand; special = true; }
        if (i === 2 && j === 19) { h = 8; v = 4; patchScale = 0.30 * (p.sign || 1); special = true; }
        if (i === 1 && j === 19) { h = -8; v = 4; patchScale = 0.30 * (p.sign || 1); special = true; }
        if (i === 0 && j === 19) { h = -4; v = 2; patchScale = 0.60 * (p.leftGlow || 1); special = true; }
        if (i === 0 && j === 18) { h = -8; v = 0; patchScale = 0.60 * (p.leftGlow || 1); special = true; }
        if (!special && p.colV) v += p.colV[j] || 0;
        if (!special && i < p.drop && Math.abs(a[0]) <= 7) continue;
        if (!special && i < (p.dropWide || 0) && Math.abs(a[0]) > 7) continue;
        const t0 = 0.07 + 0.93 * i / nr, t1 = 0.07 + 0.93 * (i + 1) / nr;
        const rc = R * (t0 + t1) / 2, P = point(rc, phc), d = RF.FarField.dirOf(h, v, input.spec.conv);
        let corners = [point(R0 * t0, ph0), point(R1 * t0, ph1), point(R1 * t1, ph1), point(R0 * t1, ph0)];
        if (patchScale !== 1) corners = corners.map((q) => add(P, mul(V.sub(q, P), patchScale)));
        const facet = { type: 'facet', id: 'F' + i + '_' + j, P, S0: S.slice(), Z: add(P, mul(d, input.target.distance)),
          di: Infinity, clip: { kind: 'poly', pts3: corners }, optics: { interaction: 'reflect', reflectivity: refl } };
        for (let shrink = 0; shrink < 14; shrink++) {
          const G = RF.Geo.compile([facet]), rim = RF.Geo.outline(G, 0)[0];
          if (rim.every((q) => RF.Geo.envInside(env, q))) break;
          facet.clip.pts3 = facet.clip.pts3.map((q) => add(P, mul(V.sub(q, P), 0.84)));
        }
        surfaces.push(facet);
      }
    }
    return surfaces.slice(0, input.limits.maxFacets);
  }

  // The same guided streaming recipe as tools.trace, but retain the grids so all six roads
  // (not merely the two straight roads exposed by tools.trace) can rank a candidate.
  function traceGrid(scene, fixed, surfaces, N) {
    const P = RF.Engine.prepare(scene, surfaces.concat(fixed || []));
    P.ffStreams = [RF.Spec.gridOpts(scene), RF.Spec.wideOpts(scene), RF.Spec.gridOpts(scene, 0), RF.Spec.wideOpts(scene, 0)];
    const guided = N >= 200000;
    let c;
    if (!guided) c = RF.Engine.runSync(P, N, 0);
    else {
      P.guideLearn = true;
      const n0 = Math.max(100000, Math.floor(N / 4));
      c = RF.Engine.newCtx(P, n0, 0); RF.Engine.traceRange(c, 0, n0); c.next = n0; c.done = true;
      while (c.N < N) { const n1 = c.N, g = RF.Engine.buildGuide(c); c = RF.Engine.extend(c, Math.min(N, 2 * n1), g); RF.Engine.traceRange(c, n1, c.N); c.next = c.N; c.done = true; }
    }
    return { c, P };
  }

  const REACH = { straightR: [50,70,140,.20], straightL: [40,50,70,.20], c250R: [40,50,70,.15], c250L: [40,50,70,.15], c150R: [40,45,60,.15], c150L: [40,45,60,.15] };
  function reachF(d, q) { if (!(d > 0)) return .6; if (d < q[0]) return .6 + .15*d/q[0]; if (d < q[1]) return .75 + .25*(d-q[0])/(q[1]-q[0]); if (d < q[2]) return 1 + .5*(d-q[1])/(q[2]-q[1]); return 1.5; }
  function adapt(st, target, dt) { if (!st || !(target > 0)) return { k: target }; const tau = target < st.k ? .4 : 3, a = 1 - Math.exp(-dt/tau); return { k: Math.pow(2, Math.log2(st.k) + (Math.log2(target)-Math.log2(st.k))*a) }; }
  function glareDose(I, conv) {
    const Vv = 50/3.6, dt = 1/60, base = 5; let st = null, dose = 0;
    for (let t = 0; t <= 500/(2*Vv) + 8; t += dt) {
      const gap = 500 - 2*Vv*t; let veil = 0;
      for (const b of [-.62,.62]) {
        const L = [gap,3.6+b,.68], dx = -2-L[0], dy = .37-L[1], dz = 1.2-L[2];
        if (!(dx > 0)) continue;
        const hv = RF.FarField.hvOf([-dx,-dy,dz],conv), cd = I(hv[0],hv[1]); if (!(cd > 0)) continue;
        const rr = Math.hypot(dx,dy,dz), ex = -dx, ey = -dy, ez = -dz; if (ex <= 0) continue;
        const ux = ex/rr, uy = ey/rr, uz = ez/rr, E = cd*ux/(rr*rr);
        const theta = Math.max(1,Math.acos(Math.max(-1,Math.min(1,ux)))/ (Math.PI/180));
        veil += 10*E/(theta*theta);
      }
      st = adapt(st,1/(base+veil),st?dt:NaN); dose += Math.log2((1/st.k)/base)*dt;
    }
    return dose;
  }

  function measure(input, tools, surfaces, N) {
    const scene = tools.scene, md = scene.modeD, tr = traceGrid(scene,input.fixed,surfaces,N), c = tr.c;
    const G = RF.FarField.build(c,tr.P.ffStreams[0]), W = RF.FarField.build(c,tr.P.ffStreams[1]);
    const ev = RF.Spec.evaluate(G,md), src = RF.Spec.roadSource(c,scene,ev,G,W);
    const road = RF.Road.resolve(md.road,md.preset), rd = RF.Road.analyse(src,md,road,{quality:true});
    const cv = rd.mdl.curves(), ds = {straightR:rd.iihs.right,straightL:rd.iihs.left,c250R:cv[0].d,c250L:cv[1].d,c150R:cv[2].d,c150L:cv[3].d};
    let reach = 0; for (const k in REACH) reach += REACH[k][3]*reachF(ds[k],REACH[k]);
    const ys = Array.from({length:19},(_,i)=>-1.8+3.6*i/18), E=[];
    for(let x=10;x<=100;x+=5) E.push(ys.reduce((a,y)=>a+rd.mdl.lux([x,y,0],'up'),0)/ys.length);
    const mx=Math.max(...E),mn=Math.max(Math.min(...E),.001),L=mx<.01?5:Math.log10(mx/mn),uni=Math.max(-.1,Math.min(.25,.25*(2.5-L)/2.5));
    const share=rd.quality&&!rd.quality.empty?rd.quality.foreground.lmShare:NaN;
    const b4=!Number.isFinite(share)?0:share<=.05?.1:share<=.15?.1*(.15-share)/.1:-.25*(share-.15)/.85;
    const M=RF.FarField.map(G,md.kernel||.15);let peak=0;for(const x of M.cd)if(x>peak)peak=x;
    const pk=Math.max(0,Math.min(.05,.05*(peak-30000)/30000)),otf=.7+(2/3)*(G.lmWindow/scene.source.power);
    const suppNames=new Set(input.spec.items.filter(x=>String(x.id).indexOf('sup-')===0).map(x=>x.name));
    const reg=ev.rows.filter(r=>!suppNames.has(r.name)),sup=ev.rows.filter(r=>suppNames.has(r.name));
    const fails=reg.filter(r=>r.verdict==='fail').length,sf=sup.filter(r=>r.verdict==='fail').length;
    const exp=reg.filter(r=>r.verdict==='unsure'&&(r.kind==='gradient'||r.kind==='linearity')).reduce((a,r)=>a+(Number.isFinite(r.failFrac)?r.failFrac:.5),0);
    const comp=Math.max(0,1-.2*(fails+exp)),sp=Math.max(0,1-.1*sf);
    let uns=1;for(const r of ev.rows.filter(r=>r.verdict==='unsure'&&r.kind!=='gradient'&&r.kind!=='linearity')){const w=4*r.sd/Math.abs(r.bound);uns-=(suppNames.has(r.name)?.5:1)*.05*Math.min(1,Number.isFinite(w)?w/.2:1);}uns=Math.max(0,uns);
    const I=rd.mkI(.2,.2,1),dose=glareDose(I,G.conv||md.conv||'A'),gl=Math.min(1,Math.max(0,(dose-1)/31)**1.35);
    const raw=Math.max(0,reach*(1+uni+b4+pk)*otf*comp*sp*uns*(1-gl));
    const rank=raw>0?raw:1e-5*reach*(1+uni+b4+pk)*otf*Math.max(.02,1-.2*(fails+exp))*sp*uns*(1-gl);
    return {rank,score:raw,fails,exp,supp:sf,reach,peak,lm:G.lmWindow,b4:share,dose,uni,ds};
  }

  function optimise(input,tools) {
    let n=0,best=null,bestP=null,bestM=null;
    const screened=[],high=[];
    function screen(p) { const s=design(input,p),m=measure(input,tools,s,300000);n++;const q={s,p:Object.assign({},p),m};screened.push(q);return q; }
    function trial(p) { const s=design(input,p),m=measure(input,tools,s,1000000);n++;const q={s,p:Object.assign({},p),m};high.push(q);if(!bestM||m.rank>bestM.rank){best=s;bestP=q.p;bestM=m;}return q; }
    for(const q of PRESETS) screen(Object.assign({sign:1,band:1,leftGlow:1,bandH:1},q));
    screened.sort((a,b)=>b.m.rank-a.m.rank);
    const mains=[screened.find(q=>q.p.drop===PRESETS[0].drop&&q.p.left===PRESETS[0].left&&q.p.right===PRESETS[0].right&&q.p.sh.every((x,i)=>x===PRESETS[0].sh[i]))];
    for(const q of screened) if(!mains.includes(q)&&mains.length<2)mains.push(q);
    // The useful band position is nominal 1R (its extended-filament image peaks near 2.6R).
    for(let k=0;k<mains.length;k++) mains[k]=Object.assign({},mains[k],{p:Object.assign({},mains[k].p,{bandH:1})});
    // These maxima/minima are exactly where a 300k trace is optimistic. Evaluate the full
    // aperture grid at 1M for every retained main geometry, including cross-combinations.
    for(const main of mains) for(const band of [.35,.55,.8,1.1]) for(const leftGlow of [.4,.65,.75,1])
      trial(Object.assign({},main.p,{band,leftGlow,sign:1}));
    for(const sign of [.45,.7,1.4,2]) trial(Object.assign({},bestP,{sign}));
    for(const lowBand of [.35,.6,1.4]) trial(Object.assign({},bestP,{lowBand}));
    // Always retain the conservative calibrated aperture combination as a finalist.
    trial(Object.assign({},mains[0].p,{band:.8,leftGlow:.75,sign:2}));
    // Level the three inclination scans independently through the parent aim columns.
    for(let pass=0;pass<2;pass++) for(const col of [5,6,7]) for(const dv of [-.35,.35])
      trial((()=>{const p=Object.assign({},bestP,{colV:Object.assign({},bestP.colV)});p.colV[col]=(p.colV[col]||0)+dv;return p;})());
    // The last word belongs to a less noisy trace, not to the 1M screening order.
    high.sort((a,b)=>b.m.rank-a.m.rank);const finalists=[];
    for(const q of high){if(finalists.some(f=>JSON.stringify(f.p)===JSON.stringify(q.p)))continue;finalists.push(q);if(finalists.length>=5)break;}
    bestM=null;
    for(const q of finalists){const m=measure(input,tools,q.s,2000000);n++;if(!bestM||m.rank>bestM.rank){best=q.s;bestP=q.p;bestM=m;}}
    return {surfaces:best,params:bestP,measured:bestM,traces:n};
  }

  RF.Solvers.register({
    id:'halogen-lb-freeform',name:'Halogen low beam (traced faceted reflector)',version:'0.4-validated-mosaic',modes:['paint'],
    settings:[{key:'minDistance',label:'Min facet distance (mm)',type:'number',min:0,step:.5,default:0}],
    solve(input,settings,tools){
      const out=optimise(input,tools),m=out.measured;tools.progress(1);
      return {surfaces:out.surfaces,notes:[`traced ${out.traces} candidates at 300k/1M/2M rays; 2M internal score ${m.score.toFixed(3)}, fails ${m.fails}, reach ${m.reach.toFixed(3)}, peak ${Math.round(m.peak)} cd`,`parameters ${JSON.stringify(out.params)}`]};
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
