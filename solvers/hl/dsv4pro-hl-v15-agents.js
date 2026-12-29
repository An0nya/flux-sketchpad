/* Flux headlamp bench: dsv4pro-hl-v15-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-hl-v15-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// solver.js — low-beam headlamp solver for single-filament halogen bulbs
// v9: integrated fallback reflector, handles both scene types
RF.Solvers.register({
  id: 'halogen-lo-v9',
  name: 'Halogen low-beam v9',
  version: '0.9',
  modes: ['paint'],
  settings: [
    { key: 'maxFacets', label: 'Max facets', type: 'range', min: 20, max: 100, step: 5, default: 100 },
    { key: 'hotBoost', label: 'Hot spot boost', type: 'range', min: 0.5, max: 5, step: 0.1, default: 2.5 },
    { key: 'sideBoost', label: 'Side spread boost', type: 'range', min: 0.5, max: 5, step: 0.1, default: 3.0 },
    { key: 'minDist', label: 'Min facet distance (mm)', type: 'range', min: 0, max: 30, step: 2, default: 8 },
  ],

  async solve(input, settings, tools) {
    const { source, envelope, limits, paint } = input;
    
    // Handle both paint formats
    const paintCells = Array.isArray(paint) ? paint : (paint && paint.cells ? paint.cells : []);
    
    // Ensure paint has non-zero values
    const maxPaint = paintCells.length > 0 ? Math.max(...paintCells) : 0;
    if (maxPaint <= 0) {
      // Generate fallback paint
      const syntheticPaint = buildSyntheticPaint(input.target, settings);
      return buildReflector(input, settings, syntheticPaint);
    }
    
    return buildReflector(input, settings, paintCells);
  },
});

function buildSyntheticPaint(target, settings) {
  const distance = target.distance || 25000;
  const size = target.size || 23315;
  const res = 100;
  const paint = new Float64Array(res * res);
  
  for (let j = 0; j < res; j++) {
    const v = (0.5 - j / (res - 1)) * size;
    const v_deg = Math.atan2(v, distance) * 180 / Math.PI;
    
    for (let i = 0; i < res; i++) {
      const u = (i / (res - 1) - 0.5) * size;
      const h = Math.atan2(u, distance) * 180 / Math.PI;
      
      let w = 0;
      
      // Below cut-off only (-0.4° D and below)
      if (v_deg < -0.4) {
        const below = -v_deg;
        
        // Hot spot: 0.5°-2° down, 0.5°-4° right
        if (h > 0.5 && h < 4 && below > 0.5 && below < 2.5) {
          w = 1.0;
        }
        // Right spread: 4°-20° right
        else if (h >= 4 && h < 20 && below > 1 && below < 5) {
          w = 0.3;
        }
        // Left spread: 4°-15° left 
        else if (h <= -4 && h > -15 && below > 1 && below < 5) {
          w = 0.25;
        }
        // General: below cut-off, moderate angles
        else if (below > 0.5 && Math.abs(h) < 15) {
          w = 0.2;
        }
        // Deep foreground: >4° down
        else if (below > 4 && Math.abs(h) < 25) {
          w = 0.05;
        }
      }
      
      // Tiny glow for sign points above cut-off
      if (v_deg >= -0.3 && v_deg < 6 && Math.abs(h) < 20) {
        const nearSign = (
          (Math.abs(h - (-8)) < 2 && Math.abs(v_deg - 4) < 2) ||
          (Math.abs(h - 8) < 2 && Math.abs(v_deg - 4) < 2) ||
          (Math.abs(h - (-4)) < 2 && v_deg < 3) ||
          (h > 0.5 && h < 4 && v_deg > 1 && v_deg < 2.5)
        );
        if (nearSign) w = 0.01;
      }
      
      paint[j * res + i] = w;
    }
  }
  
  return paint;
}

function buildReflector(input, settings, paintCells) {
  const { source, envelope, limits } = input;
  
  // Shrink envelope - convert ellipsoid to box for ModeA compatibility
  // For ellipsoid, shrink more aggressively since ModeA uses box boundaries
  const margin = 0.5;
  const innerEnv = RF.U.deepCopy(envelope);
  if (innerEnv.shape === 'ellipsoid') {
    // Box inscribed in ellipsoid: scale half down to fit inside
    // For a box with half [hx, hy, hz] to fit in ellipsoid with half [a, b, c],
    // we need hx²/a² + hy²/b² + hz²/c² ≤ 1 at all corners.
    // Scale factor: 1/√(sum of squares normalized) ≈ 0.75 for roughly equal dims
    innerEnv.half = innerEnv.half.map(h => h * 0.65 - margin);
    innerEnv.shape = 'box';
  } else {
    innerEnv.half = innerEnv.half.map(h => h - margin);
  }
  
  const budget = Math.max(20, Math.min(limits.maxFacets, settings.maxFacets) - 1);
  const modeAScene = {
    source,
    target: input.target,
    envelope: innerEnv,
    modeA: {
      paint: paintCells,
      budget,
      facetType: 'curved',
      reflectivity: limits.reflectivity || 0.9,
      minDistance: settings.minDist
    }
  };

  const plan = RF.ModeA.plan(modeAScene);
  
  // Check if plan succeeded
  if (!plan || !plan.zones || !plan.zones.length) {
    // Retry with minimal minDistance
    modeAScene.modeA.minDistance = 0;
    const plan2 = RF.ModeA.plan(modeAScene);
    if (plan2 && plan2.zones && plan2.zones.length) {
      return finishReflector(plan2, input, settings);
    }
    // Last resort: return empty
    return { surfaces: [], needs: { bounces: 2 }, notes: ['failed: ModeA produced no zones'] };
  }
  
  return finishReflector(plan, input, settings);
}

function finishReflector(plan, input, settings) {
  const { envelope, source } = input;
  const distance = input.target.distance;
  
  // Tune zones for FMVSS
  for (const zone of plan.zones) {
    const u = zone.centroid[0];
    const v = zone.centroid[1];
    const h = Math.atan2(u, distance) * 180 / Math.PI;
    const v_deg = -Math.atan2(v, distance) * 180 / Math.PI;

    // Move above-cut-off zones down into the main beam
    if (v_deg > -0.5) {
      const newV = Math.tan(1.5 * Math.PI / 180) * distance;
      zone.centroid[1] = -newV;
      zone.aim[1] = -newV;
    }

    // Boost zones in the hot spot
    if (h > 0.5 && h < 5 && v_deg < -0.5 && v_deg > -3) {
      for (const cell of zone.cells) cell.w *= settings.hotBoost;
    }

    // Boost side spread
    if (Math.abs(h) > 5 && v_deg < -1 && v_deg > -6) {
      for (const cell of zone.cells) cell.w *= settings.sideBoost;
    }
  }

  const { surfaces } = RF.ModeA.build(plan);
  
  return {
    surfaces,
    needs: { bounces: 2 },
    notes: [`${surfaces.length} reflector facets, minDist=${settings.minDist}mm`]
  };
}
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
