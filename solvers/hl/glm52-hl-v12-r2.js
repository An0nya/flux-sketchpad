/* Flux headlamp bench: glm52-hl-v12-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-hl-v12-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// solver.js — halogen low-beam solver (FMVSS LB2V)
// ModeA with custom paint (hot spot below cut-off). Curved facets focus the filament
// image (sharper cut-off, higher peak). Absorbing shield above source blocks direct
// upward spill (10U-90U). For small envelopes, reduces target distance so r0 fits.
RF.Solvers.register({
  id: 'hl-v1', name: 'Halogen low beam v1', version: '3.3', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'feedback', label: 'Feedback pass', type: 'checkbox', default: true },
  ],
  solve(input, s, tools) {
    const { V, Geo, Source, ModeA, Engine } = RF;
    const env = input.envelope, S = input.source.pos.slice();
    const srcR = Source.boundingRadius(input.source);
    const keep = Math.max(env.keepOut || 0, 6, srcR * 2.5);
    const tol = 1e-6 * Math.max(...env.half);
    const inside = (p) => Geo.envInside(env, p, tol) && V.dist(p, S) >= keep * (1 - 1e-9);

    // ---- custom paint: hot spot at V=-1°, zero above cut-off (V=-0.4°)
    const res = input.paint.res;
    const T = Engine.designFrame(input.target);
    const D = V.dist(T.C, S);
    const half = T.half;
    const paint = new Float32Array(res * res);
    const addGauss = (hC, vC, sigmaH, sigmaV, amp) => {
      for (let row = 0; row < res; row++) {
        const v = Math.atan((row / (res - 1) - 0.5) * 2 * half / D) * 180 / Math.PI;
        for (let col = 0; col < res; col++) {
          const h = Math.atan((col / (res - 1) - 0.5) * 2 * half / D) * 180 / Math.PI;
          const dh = (h - hC) / sigmaH, dv = (v - vC) / sigmaV;
          paint[row * res + col] += amp * Math.exp(-0.5 * (dh * dh + dv * dv));
        }
      }
    };
    // Hot beam: 1.5D 2R (2,-1.5) needs 15000, 0.6D 1.3R (1.3,-0.6) needs 10000
    // Hot beam: filament image ~3° tall. Aim low so image top stays below cut-off.
    // Dual hot spots for symmetric cut-off (inclination at h=-1.5,-2.5,-3.5)
    // Ellipsoid envelopes (h7) have less flux: boost hot spot, reduce left spot.
    const isEllipsoid = env.shape === 'ellipsoid';
    const hotAmp = isEllipsoid ? 1.4 : 1.0;
    const leftAmp = isEllipsoid ? 0.15 : 0.3;
    const hotSigV = isEllipsoid ? 0.9 : 1.0;
    addGauss(1.5, -2.5, 2.5, hotSigV, hotAmp);
    addGauss(-2.5, -2.5, 2.0, 1.0, leftAmp);
    // 0.86D V (0,-0.86) needs 4500
    addGauss(0, -2.0, 2.0, 0.8, 0.4);
    // 1.5D 2R (2,-1.5) needs 15000 — boost for ellipsoid where it fails
    if (isEllipsoid) addGauss(2, -1.5, 1.5, 0.8, 0.5);
    // Foreground: 2D 9L/R (±9,-2) >= 1250, 2D 15L/R (±15,-2) >= 1000
    // Use targeted gaussians instead of wide center gaussian to control 4D 20L/R
    addGauss(-9, -2.5, 3.0, 1.0, 0.25);
    addGauss(9, -2.5, 3.0, 1.0, 0.25);
    addGauss(-15, -3.0, 3.0, 1.0, 0.15);
    addGauss(15, -3.0, 3.0, 1.0, 0.15);
    addGauss(0, -4.0, 10.0, 2.0, 0.1);
    // 4D 20L/R (±20,-4) need >= 300 — only for ellipsoid where they fail
    if (isEllipsoid) {
      addGauss(-20, -4.0, 3.0, 1.0, 0.05);
      addGauss(20, -4.0, 3.0, 1.0, 0.05);
    }
    // 4U 8L/R need >= 64 cd (tiny spill above cut-off at sides)
    const u4amp = isEllipsoid ? 0.03 : 0.05;
    addGauss(-8, 4, 2.0, 1.0, u4amp);
    addGauss(8, 4, 2.0, 1.0, u4amp);
    // 1.5U 1R-3R (2,1.5) needs >= 200 — small spill above cut-off on right
    if (isEllipsoid) addGauss(2, 1.5, 1.5, 0.5, 0.02);
    // Zero above cut-off except small regions near 4U 8L/R
    for (let row = 0; row < res; row++) {
      const v = Math.atan((row / (res - 1) - 0.5) * 2 * half / D) * 180 / Math.PI;
      // Dead zone just below cut-off: no facets aim at V=-0.7 to V=-0.3
      if (v > -0.7 && v < -0.3) { for (let col = 0; col < res; col++) paint[row * res + col] = 0; continue; }
      if (v > -0.4) for (let col = 0; col < res; col++) {
        const h = Math.atan((col / (res - 1) - 0.5) * 2 * half / D) * 180 / Math.PI;
        const dL = Math.hypot(h + 8, v - 4), dR = Math.hypot(h - 8, v - 4);
        // 1.5U 1R-3R zone: allow small spill near (2, 1.5) for ellipsoid
        const d15 = isEllipsoid ? Math.hypot(h - 2, v - 1.5) : 99;
        if (Math.min(dL, dR) > 3 && d15 > 2) paint[row * res + col] = 0;
      }
    }

    // ---- backward reach and target distance reduction
    const reach = (dir) => {
      const iv = Geo.envInterval(env, S, dir);
      if (iv && iv[1] > iv[0] && iv[1] > 0) return iv[1];
      let lo = 0, hi = 200;
      for (let k = 0; k < 50; k++) { const mid = 0.5 * (lo + hi); if (Geo.envInside(env, V.madd(S, dir, mid), 0)) lo = mid; else hi = mid; }
      return lo;
    };
    const backReach = reach([-1, 0.001, 0]);
    let rEnv = 0;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1])
      rEnv = Math.max(rEnv, V.dist(S, [env.center[0]+sx*env.half[0], env.center[1]+sy*env.half[1], env.center[2]+sz*env.half[2]]));
    const rMinOrig = Math.max(env.keepOut || 0, Math.min(2e-3 * input.target.distance, 0.25 * rEnv));
    let targetDist = input.target.distance, targetSize = input.target.size;
    if (rMinOrig > backReach * 0.85) {
      const factor = Math.max(0.02, Math.min(1, (backReach * 400) / input.target.distance));
      targetDist = input.target.distance * factor;
      targetSize = input.target.size * factor;
    }

    const scene = {
      source: input.source,
      target: Object.assign({}, input.target, { distance: targetDist, size: targetSize }),
      envelope: env,
      modeA: { paint: Array.from(paint), budget: input.limits.maxFacets, facetType: 'curved', reflectivity: input.limits.reflectivity, minDistance: s.minDistance },
    };
    const g = ModeA.generate(scene);
    let surfaces = g.surfaces || [], intent = g.intent || [], notes = [];
    if (g.report && g.report.warnings) notes.push(...g.report.warnings.slice(0, 3));

    const Zc = Engine.targetUVtoWorld(T, 0.5, 0.5);
    const w0 = V.norm(V.sub(S, Zc));

    // Filter: envelope violations + backward facets (theta < 65°)
    const good = new Set();
    for (const f of surfaces) {
      if (!inside(f.P) || !f.clip.pts3.every(inside)) continue;
      const dir = V.norm(V.sub(f.P, S));
      const theta = Math.acos(Math.max(-1, Math.min(1, V.dot(dir, w0)))) * 180 / Math.PI;
      if (theta < 65) continue;
      good.add(f.id);
    }
    notes.push('ModeA: ' + surfaces.length + ' -> ' + good.size + ' facets (backReach ' + backReach.toFixed(1) + ')');
    surfaces = surfaces.filter((f) => good.has(f.id));
    intent = intent.map((it) => (it.facet && !good.has(it.facet) ? { facet: null, cells: it.cells } : it));

    // ---- absorbing shield above source (free surface, not counted in budget)
    // Blocks direct light going above the cut-off. Uses a poly clip that follows the
    // envelope cross-section at z=shieldZ, so it fits inside ellipsoid envelopes.
    const shieldZ = keep + 3.5;
    const xMaxEnv = env.center[0] + env.half[0] - 1;
    const xMin = S[0] + keep + 0.5;
    // For each x, compute max y from the envelope equation at z=shieldZ
    const yAtX = (x) => {
      if (env.shape === 'cylinder') {
        // cylinder along x: (y/hy)^2 + (z/hz)^2 <= 1
        const zh = shieldZ / env.half[2];
        return Math.sqrt(Math.max(0, 1 - zh * zh)) * env.half[1] - 1;
      }
      if (env.shape === 'ellipsoid') {
        const dx = (x - env.center[0]) / env.half[0], dz = shieldZ / env.half[2];
        const rem = 1 - dx * dx - dz * dz;
        return rem > 0 ? Math.sqrt(rem) * env.half[1] - 1 : 0;
      }
      return env.half[1] - 1;
    };
    // Build poly points: sample x from xMin to xMaxEnv, top edge then bottom edge
    const polyPts = [];
    const nSamp = 20;
    let xMaxUse = xMin;
    for (let i = 0; i <= nSamp; i++) {
      const x = xMin + (xMaxEnv - xMin) * i / nSamp;
      const y = yAtX(x);
      if (y > 2) xMaxUse = x;  // only extend where there's room
    }
    for (let i = 0; i <= nSamp; i++) {
      const x = xMin + (xMaxUse - xMin) * i / nSamp;
      const y = yAtX(x);
      if (y > 2) polyPts.push([x, y, shieldZ]);
    }
    for (let i = polyPts.length - 1; i >= 0; i--) {
      const [x, y] = polyPts[i];
      polyPts.push([x, -y, shieldZ]);
    }
    if (polyPts.length >= 6) {
      const shieldCx = 0.5 * (xMin + xMaxUse);
      const corners = polyPts.slice(0, 4).concat([polyPts[0]]);  // quick check
      if (polyPts.every(inside)) {
        surfaces.push({
          type: 'plane', id: 'shield', group: 'A',
          P: [shieldCx, 0, shieldZ], n: [0, 0, -1],
          clip: { kind: 'poly', pts3: polyPts, ref: [1, 0, 0] },
          optics: { interaction: 'absorb' },
        });
        notes.push('shield z=' + shieldZ.toFixed(1) + ' x=' + xMin.toFixed(0) + '-' + xMaxUse.toFixed(0) + ' pts=' + polyPts.length);
      }
    }

    // ---- (cutoff shield removed: envelope issues on ellipsoid, minimal effect)

    if (s.feedback && surfaces.length) {
      const t = tools.trace(surfaces, { rays: 50000, attribution: true });
      const perRay = input.source.power / 50000, caught = {};
      for (const f of surfaces) caught[f.id] = (f.info && f.info.flux || 0) * input.source.power * input.limits.reflectivity;
      const keepF = new Set(surfaces.filter((f) => !(caught[f.id] > 5 * perRay) || (t.perFacet[f.id] || 0) >= 0.15 * caught[f.id]).map((f) => f.id));
      notes.push('feedback: dropped ' + (surfaces.length - keepF.size));
      surfaces = surfaces.filter((f) => keepF.has(f.id));
      intent = intent.map((it) => (it.facet && !keepF.has(it.facet) ? { facet: null, cells: it.cells } : it));
    }
    return { surfaces, intent, notes };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
