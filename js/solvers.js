/* solvers.js — the solver interface (DESIGN.md § "Solver interface — spec").
 *
 * A solver is one self-contained file that calls RF.Solvers.register({...}).  It receives the problem as
 * plain data and returns geometry.  Everything that could be gamed — what was placed, whether it fits the
 * envelope, how good the light is — is computed HERE (and in engine/photometry), never taken from the
 * solver's own report.
 *
 *   register({ id, name, version, modes: ['paint'|'stamps'], settings: [field…], solve(input, settings, tools) })
 *     field  = { key, label, type: 'number'|'range'|'select'|'checkbox', min, max, step, options, default, help }
 *     input  = { source, envelope, target, paint: { res, cells }, stamps, seed, limits: { maxFacets, reflectivity } }
 *              (deep copy; mutate freely).  limits are the USER's: a solver reads them, never declares them.
 *     tools  = { trace(surfaces, { rays, seed, attribution }), traceAsync(…) (same, may run on the GPU), progress(pct), budget: { rays, ms }, preview(surfaces, info?) }
 *              preview = display only (the page draws what the solver is trying; SOLVER_API.md § "Watching a solve"): a no-op
 *              here and in the headless hosts, throttled in the worker; it never changes the result.
 *     output = { surfaces, intent?: [{ facet: id|null, cells: [[paintCell, weight]…] }], notes?: [..], extras?,
 *                needs?: { bounces } }
 *   intent is optional, per facet, overlap allowed; facet: null = an intent the solver couldn't place.
 *   Multi-part optics: surfaces may refract (lenses, TIR bodies) or absorb (shields) as well as reflect.  The facet
 *   budget counts REFLECTING surfaces only (the units a reflector solver places); lens and shield parts are free but
 *   still verified against the envelope and the LED clearance.  needs.bounces = the interactions a ray needs to get
 *   through the optic (reflector + 2 lens faces = 3); the app raises its bounce cap to it, visibly.
 *   Multi-emitter scenes: input.sources = every emitter (input.source = the first, unchanged for older solvers).
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  const { V } = RF;
  const reg = new Map();
  const DEFAULT_ID = 'spoke';
  const TYPES = ['number', 'range', 'select', 'checkbox'];

  function register(def) {
    const bad = (m) => { throw new Error('RF.Solvers.register(' + (def && def.id) + '): ' + m); };
    if (!def || typeof def.id !== 'string' || !def.id) bad('needs a string id');
    if (typeof def.solve !== 'function') bad('needs solve(input, settings, tools)');
    // 'spec' (what a Spec-mode solver naturally writes) = 'paint': Spec mode solves through the paint path (its working paint)
    if (Array.isArray(def.modes)) def.modes = Array.from(new Set(def.modes.map((m) => (m === 'spec' ? 'paint' : m))));
    if (!Array.isArray(def.modes) || !def.modes.length || def.modes.some((m) => m !== 'paint' && m !== 'stamps')) bad("modes must list 'paint' and/or 'stamps' ('spec' counts as 'paint')");
    for (const f of def.settings || []) if (!f.key || !TYPES.includes(f.type) || f.default === undefined) bad('setting ' + (f.key || '?') + ' needs key, a type in ' + TYPES.join('/') + ' and a default');
    // declaring a limit as a setting is recorded, not refused (older solvers did it): the app never shows those
    // keys and always fills them from input.limits; the runner and the scorer report it
    const declaresLimits = LIMIT_KEYS.filter((k) => (def.settings || []).some((f) => f.key === k));
    reg.set(def.id, Object.assign({ name: def.id, version: '0', settings: [] }, def, { declaresLimits }));
    return def.id;
  }
  const get = (id) => reg.get(id) || null;
  // Optional scene-editing hook: RF.SolverHooks[id].prepareScene(scene, settings, setKeys) edits the HOST scene (e.g. scene.source) from settings before a solve.
  // It lives in a js/ file (not the solver file) because the page runs solvers in a worker; returns true when a hook ran.
  function prepareScene(id, scene, settings, setKeys) {
    const h = RF.SolverHooks && RF.SolverHooks[id];
    if (!h || typeof h.prepareScene !== 'function') return false;
    h.prepareScene(scene, settings, setKeys || []); return true;
  }
  const unregister = (id) => { if (id !== DEFAULT_ID) reg.delete(id); };
  const list = () => [...reg.values()];
  function defaults(def) { const o = {}; for (const f of def.settings) o[f.key] = f.default; return o; }
  // clamp / coerce a settings object to the schema (unknown keys dropped, missing → default)
  function sanitize(def, s) {
    const o = {};
    for (const f of def.settings) {
      let v = s && s[f.key] !== undefined ? s[f.key] : f.default;
      if (f.type === 'number' || f.type === 'range') { v = +v; if (!isFinite(v)) v = f.default; if (f.min !== undefined) v = Math.max(f.min, v); if (f.max !== undefined) v = Math.min(f.max, v); }
      else if (f.type === 'checkbox') v = !!v;
      else if (f.type === 'select' && f.options && !f.options.some((op) => (op.value !== undefined ? op.value : op) === v)) v = f.default;
      o[f.key] = v;
    }
    return o;
  }

  // Which solver a scene uses, and its settings.  The default solver's settings live in scene.modeA
  // (its sidebar controls predate the registry); any other solver's in scene.solverSettings[id].
  // PREFERRED_ID = the app's default choice (a worker solver, loaded at boot); DEFAULT_ID = the built-in fallback that
  // is always there (tests, a failed load, the moment before the bundled solvers arrive).  A scene saved with a
  // solver keeps it.
  const PREFERRED_ID = 'auto';                    // Auto picks the solver for the painting (Anya, 09-30); it was Fill & fix
  const wanted = (scene) => (scene.solve && scene.solve.id) || PREFERRED_ID;
  function current(scene) { const id = wanted(scene); return get(id) ? id : DEFAULT_ID; }
  // LIMITS are the user's, not the solver's: the facet budget and the mirror's reflectivity arrive in
  // input.limits and the host verifies the budget.  A solver can't declare them as settings (register
  // refuses), so no solver can grow its own facet-count control.  Legacy solvers (before 09-25 late) that
  // declared 'budget' / 'reflectivity' still load: those keys are filled from the limits and never shown.
  // SHARED settings are solver settings that default from the Paint controls, so switching solvers compares
  // like with like (minDistance: a preference a tuner may vary).  Other settings: scene.solverSettings[id].
  const LIMIT_KEYS = ['budget', 'reflectivity'];
  const SHARED = ['budget', 'minDistance', 'reflectivity', 'facetType'];
  const REQUIRED = ['minDistance'];
  const sharedOf = (scene) => ({ budget: scene.modeA.budget, minDistance: scene.modeA.minDistance || 0, reflectivity: scene.modeA.reflectivity, facetType: scene.modeA.facetType });
  function settingsOf(scene, id) {
    const def = get(id), own = (scene.solverSettings && scene.solverSettings[id]) || {}, sh = sharedOf(scene), o = Object.assign({}, own);
    for (const k of SHARED) if (def.settings.some((f) => f.key === k)) o[k] = sh[k];   // limits too, for solvers that (wrongly) declare them
    return sanitize(def, o);
  }
  // the painting a solver is asked for: the paint itself, or in Spec mode the spec's working target (js/spec.js)
  const specOn = (scene) => scene.mode === 'D' && RF.Spec && scene.modeD;
  // Spec mode solves on its own plane (RF.Spec.solveScene: md.solveAt, default 25 m), not the user's target plane
  const solveSceneOf = (scene) => (specOn(scene) ? RF.Spec.solveScene(scene) : scene);
  const paintOf = (scene) => (specOn(scene) ? RF.Spec.workingPaint(solveSceneOf(scene)) : scene.modeA.paint);
  // the problem half of the scene: all a solver may see
  // a domed LED is handed over as the flat emitter it looks like from outside (RF.Source.apparent); traces keep the dome
  // Spec mode adds input.spec (RF.Spec.solverSpec): the constraints in degrees, for solvers that can use them.
  // Max bounces as the user set it: an automatic raise (controller ensureBounces) is not counted, or every Rebuild of a lens design would raise it again
  function baseBounces(scene) { const s = scene.sim || {}, a = s.autoBounces; return (a && a.to === s.bounces ? a.from : s.bounces) | 0; }
  function inputOf(scene) {
    const ss = solveSceneOf(scene);
    return RF.U.deepCopy(Object.assign({
      source: RF.Source.apparent(scene.source), sources: RF.Source.all(scene).map(RF.Source.apparent), envelope: scene.envelope, target: ss.target,
      paint: { res: scene.target.res, cells: paintOf(scene) }, stamps: (scene.modeB && scene.modeB.stamps) || [], seed: scene.sim.seed | 0,
      limits: { maxFacets: Math.max(1, scene.modeA.budget | 0), reflectivity: scene.modeA.reflectivity, bounces: baseBounces(scene) },
    }, specOn(scene) ? { spec: RF.Spec.solverSpec(scene) } : {}, fixedOf(scene)));
  }
  // Spec mode: the lamp's own fixed parts (group M: a bulb's black tip or mount), so a solver can count them in its own test traces (the headlamp bench does)
  const fixedOf = (scene) => { const m = specOn(scene) && scene.groups && scene.groups.M; return m && m.enabled !== false && m.surfaces && m.surfaces.length ? { fixed: m.surfaces } : {}; };

  /* `lens` element (projector bench v1.1): a CLOSED glass body built by the host, so a solver states the optics and the
   * host completes the assembly (a non-sequential tracer needs solids: a lone refracting face is glass that never ends).
   *   { type: 'lens', id, O: [x,y,z] (a point on the lens axis), W: [axis; light goes toward +W], ref?: [local x hint],
   *     r: aperture radius (mm), front: face, back: face, ior (default 1.49), fresnelT (default 0.96) | fresnel: 'exact' }
   *   face = { z: vertex position along W from O (mm), and at most one shape:
   *            (none) flat · R (+ k): conic of revolution, vertex radius R (+ = centre of curvature toward +W), k conic constant
   *            (0 sphere, −1 paraboloid, < −1 hyperbola) · curv: [cx, cy, cxy] toric / anamorphic sag ½(cx x² + 2cxy xy + cy y²) }
   * Built from: the front face (air toward −W), the back face (air toward +W), each a quad clipped to the disc r, and an
   * absorbing ground edge (a cylinder of radius r between the rims, like js/lenses.js).  Thin is fine; faces that CROSS
   * inside the disc are an error that says where and by how much.  Returns { surfaces, lenses: [{ id, minThickness,
   * edge }], errors }.  Non-lens surfaces pass through untouched (same objects).                                     */
  // media (sim.media scenes only): glass indices are held to real optical materials, IOR_RANGE: indices outside it are
  // clamped.  A refracting sheet with air on both sides (ior 1, iorFront 1) is NOT glass but a filter (it transmits
  // fresnelT, e.g. a partly transmitting shield: kimik31pro-proj): kept as is, it never changes the medium.  An index of
  // exactly 1 on one side is air, never clamped.
  // Both are reported in `warnings`, never errors (projector v1.1, Anya 12-17: help solvers, don't fail them).
  const IOR_RANGE = [1.30, 2.00];
  function glassRules(surfaces, warnings) {
    const out = [];
    const cl = (x) => Math.min(IOR_RANGE[1], Math.max(IOR_RANGE[0], x));
    for (const s of surfaces) {
      const op = s && s.optics;
      if (!op || op.interaction !== 'refract') { out.push(s); continue; }
      const ior = typeof op.ior === 'number' ? op.ior : RF.Geo.DEFAULT_OPTICS.ior, iorF = typeof op.iorFront === 'number' && op.iorFront > 0 ? op.iorFront : 1;
      if (ior === 1 && iorF === 1) { out.push(s); continue; }   // a filter sheet, not glass
      const ior2 = ior === 1 ? 1 : cl(ior), iorF2 = iorF === 1 ? 1 : cl(iorF);
      if (ior2 === ior && iorF2 === iorF) { out.push(s); continue; }
      warnings.push(s.id + ': index ' + (ior2 !== ior ? 'ior ' + ior + ' -> ' + ior2 : '') + (iorF2 !== iorF ? (ior2 !== ior ? ', ' : '') + 'iorFront ' + iorF + ' -> ' + iorF2 : '') + ' (glass is held to ' + IOR_RANGE.join('-') + ')');
      out.push(Object.assign({}, s, { optics: Object.assign({}, op, { ior: ior2 }, op.iorFront !== undefined ? { iorFront: iorF2 } : {}) }));
    }
    return out;
  }
  /* `solid` element: a closed glass body of revolution built by the host from a profile (TIR collimators, domes, stepped
   * lenses, light pipes), so the body is closed by construction.
   *   { type: 'solid', id, O, W, ref?, profile: [[r, z], …] (closed outline in the (r, z) half-plane, r ≥ 0, ≥ 3 points; the
   *     last point joins the first), edges?: [{ kind: 'line' | 'arc' | 'conic', zv?, R?, k?, optics? }, …] (edge i runs from
   *     point i to point i + 1; default line), ior, fresnelT | fresnel }
   *   line = straight in (r, z) (cylinder / cone / disc / annulus); arc = sphere zone, centre on the axis, through both
   *   endpoints; conic = { zv, R, k }: both endpoints must lie on it.  Edges along the axis (r = 0 both ends) are skipped.
   *   edges[i].optics overrides that face (e.g. { interaction: 'absorb' } for a flange, 'reflect' for a mirrored back).
   * The glass side of each face is found by shooting a ray from inside the outline at it, not from sign conventions.
   * Errors: open / self-crossing outline (says where), r < 0, arc or conic endpoints off their curve (says by how much). */
  function expandSolid(s, out, solids, errors) {
    const fin = (x) => typeof x === 'number' && Number.isFinite(x);
    const id = typeof s.id === 'string' ? s.id : '?', bad = (m) => { errors.push('solid ' + id + ': ' + m); return false; };
    const op = Object.assign({}, s.optics || {});
    const ior = fin(s.ior) ? s.ior : fin(op.ior) ? op.ior : 1.49;
    if (!Array.isArray(s.O) || s.O.length !== 3 || !s.O.every(fin)) return bad('O must be [x, y, z]');
    if (!Array.isArray(s.W) || s.W.length !== 3 || !s.W.every(fin) || V.len(s.W) < 1e-12) return bad('W must be a non-zero [x, y, z] axis');
    const P = s.profile;
    if (!Array.isArray(P) || P.length < 3 || !P.every((q) => Array.isArray(q) && q.length === 2 && fin(q[0]) && fin(q[1]))) return bad('profile must be at least 3 [r, z] points');
    const neg = P.findIndex((q) => q[0] < 0); if (neg >= 0) return bad('profile point ' + neg + ' has r = ' + P[neg][0] + ' < 0 (r is the distance from the axis)');
    const E = P.map((_, i) => Object.assign({ kind: 'line' }, (Array.isArray(s.edges) && s.edges[i]) || {}));
    const W = V.norm(s.W), O = s.O;
    let ref = Array.isArray(s.ref) && s.ref.length === 3 && s.ref.every(fin) ? V.sub(s.ref, V.mul(W, V.dot(s.ref, W))) : null;
    if (!ref || V.len(ref) < 1e-9) ref = Math.abs(W[2]) < 0.9 ? V.sub([0, 0, 1], V.mul(W, W[2])) : V.sub([1, 0, 0], V.mul(W, W[0]));
    ref = V.norm(ref);
    const span = Math.max(...P.map((q) => Math.abs(q[0]))) + Math.max(...P.map((q) => q[1])) - Math.min(...P.map((q) => q[1])) + 1, tol = 1e-6 * span;
    // each edge as a curve in (r, z): sample points (for the outline checks) and its rev segment
    const curves = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], e = E[i], nm = 'edge ' + i + ' (point ' + i + ' -> ' + ((i + 1) % P.length) + ')';
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < tol) return bad(nm + ' has zero length (repeated point)');
      let seg, pts;
      if (e.kind === 'line') {
        seg = { kind: 'line', r0: a[0], z0: a[1], r1: b[0], z1: b[1] };
        pts = [a, b];
      } else if (e.kind === 'arc') {
        if (Math.abs(b[1] - a[1]) < tol) return bad(nm + ': an arc (a sphere centred on the axis) cannot join two points at the same z; use a line');
        const zc = (b[0] * b[0] - a[0] * a[0] + b[1] * b[1] - a[1] * a[1]) / (2 * (b[1] - a[1])), R = Math.hypot(a[0], a[1] - zc);
        seg = { kind: 'arc', zc, R, z0: a[1], z1: b[1], rmax: Math.max(a[0], b[0]) + tol };
        // the zone between the two z: r follows the sphere; if it crosses the equator the zone bulges out to R
        seg.rmax = (zc - Math.min(a[1], b[1])) * (zc - Math.max(a[1], b[1])) < 0 ? R + tol : seg.rmax;
        pts = []; for (let j = 0; j <= 24; j++) { const z = a[1] + (b[1] - a[1]) * j / 24; pts.push([Math.sqrt(Math.max(0, R * R - (z - zc) * (z - zc))), z]); }
      } else if (e.kind === 'conic') {
        if (!fin(e.zv) || !fin(e.R) || e.R === 0) return bad(nm + ': a conic edge needs zv and a non-zero R (k optional)');
        const k = fin(e.k) ? e.k : 0, z = (r) => e.zv + RF.Geo.conicSag(e.R, k, r);
        for (const q of [a, b]) { const dz = Math.abs(z(q[0]) - q[1]); if (!(dz <= Math.max(tol, 1e-6 * Math.abs(q[1])))) return bad(nm + ': point [' + q.join(', ') + '] is ' + (Number.isFinite(dz) ? dz.toFixed(4) + ' mm off the conic' : 'beyond where the conic is defined') + ' (zv ' + e.zv + ', R ' + e.R + ', k ' + k + ')'); }
        if (Math.abs(a[0] - b[0]) < tol) return bad(nm + ': a conic edge must change r');
        seg = { kind: 'conic', zv: e.zv, R: e.R, k, r0: Math.min(a[0], b[0]), r1: Math.max(a[0], b[0]) };
        pts = []; for (let j = 0; j <= 24; j++) { const r = a[0] + (b[0] - a[0]) * j / 24; pts.push([r, z(r)]); }
      } else return bad(nm + ': kind must be line, arc or conic');
      curves.push({ i, seg, pts, onAxis: a[0] < tol && b[0] < tol, optics: e.optics });
    }
    // the outline as one polyline: closed by construction; check it does not cross itself
    const poly = []; for (const c of curves) for (let j = 0; j < c.pts.length - 1; j++) poly.push([c.pts[j], c.pts[j + 1], c.i]);
    const cross = (p1, p2, p3, p4) => {
      const d = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
      return ((d1 > tol * tol && d2 < -tol * tol) || (d1 < -tol * tol && d2 > tol * tol)) && ((d3 > tol * tol && d4 < -tol * tol) || (d3 < -tol * tol && d4 > tol * tol));
    };
    for (let u = 0; u < poly.length; u++) for (let v = u + 2; v < poly.length; v++) {
      if (u === 0 && v === poly.length - 1) continue;
      if (cross(poly[u][0], poly[u][1], poly[v][0], poly[v][1])) return bad('the profile crosses itself: edge ' + poly[u][2] + ' near [' + poly[u][0].map((x) => x.toFixed(2)).join(', ') + '] and edge ' + poly[v][2] + ' near [' + poly[v][0].map((x) => x.toFixed(2)).join(', ') + ']');
    }
    const inside = (q) => { let c = false; for (const [p1, p2] of poly) if ((p1[1] > q[1]) !== (p2[1] > q[1]) && q[0] < p1[0] + (q[1] - p1[1]) * (p2[0] - p1[0]) / (p2[1] - p1[1])) c = !c; return c; };
    // mirror the outline about the axis for the inside test too: a point at small r next to the axis edge is inside the revolved body
    const glass = { interaction: 'refract', reflectivity: 0, ior, iorFront: 1, fresnelT: fin(op.fresnelT) ? op.fresnelT : fin(s.fresnelT) ? s.fresnelT : 0.96, twoSided: false };
    if (op.fresnel === 'exact' || s.fresnel === 'exact') glass.fresnel = 'exact';
    const w3 = (r, z) => V.add(O, V.add(V.mul(W, z), V.mul(ref, r)));
    let made = 0;
    for (const c of curves) {
      if (c.onAxis) continue;
      const optics = c.optics ? Object.assign({}, glass, c.optics, c.optics.interaction === 'absorb' ? { twoSided: true } : {}) : Object.assign({}, glass);
      const surf = { type: 'rev', id: id + '/e' + c.i, O, W, ref, seg: c.seg, front: 1, optics, body: id };
      // glass side: from a point just inside the outline, shoot at the edge's middle; the ray must meet the face's BACK
      const m = c.pts[Math.floor(c.pts.length / 2) - (c.pts.length === 2 ? 1 : 0)], m2 = c.pts.length === 2 ? [(c.pts[0][0] + c.pts[1][0]) / 2, (c.pts[0][1] + c.pts[1][1]) / 2] : m;
      const nxt = c.pts.length === 2 ? c.pts[1] : c.pts[Math.min(c.pts.length - 1, c.pts.indexOf(m) + 1)], prv = c.pts.length === 2 ? c.pts[0] : c.pts[Math.max(0, c.pts.indexOf(m) - 1)];
      const t = [nxt[0] - prv[0], nxt[1] - prv[1]], tl = Math.hypot(t[0], t[1]), nrm = [-t[1] / tl, t[0] / tl], h = 1e-4 * span;
      let pin = [m2[0] + h * nrm[0], m2[1] + h * nrm[1]];
      if (!inside(pin)) pin = [m2[0] - h * nrm[0], m2[1] - h * nrm[1]];
      if (!inside(pin)) return bad('edge ' + c.i + ': could not tell which side is glass (is the outline degenerate there?)');
      let G; try { G = RF.Geo.compile([surf]); } catch (e2) { return bad('edge ' + c.i + ' does not compile: ' + e2.message); }
      const A3 = w3(pin[0], pin[1]), B3 = w3(m2[0], m2[1]), dir = V.norm(V.sub(B3, A3));
      const tt = RF.Geo.intersect(G.D, G.poly, 0, A3[0], A3[1], A3[2], dir[0], dir[1], dir[2], 0, Infinity);
      if (!(tt >= 0 && Number.isFinite(tt))) return bad('edge ' + c.i + ': the face is not where the profile says (internal check)');
      const nn = new Float64Array(3); RF.Geo.frontNormal(G.D, 0, RF.Geo.HIT[0], RF.Geo.HIT[1], RF.Geo.HIT[2], nn);
      if (dir[0] * nn[0] + dir[1] * nn[1] + dir[2] * nn[2] < 0) surf.front = -1;   // from inside we hit its front: the front faces the glass, flip
      out.push(surf); made++;
    }
    solids.push({ id, faces: made, ior });
    return true;
  }

  function expandLenses(surfaces, opts) {
    const out = [], lenses = [], errors = [], warnings = [];
    const media = !!(opts && opts.media);
    const solids = [];
    if (!surfaces.some((s) => s && (s.type === 'lens' || s.type === 'solid'))) return { surfaces: media ? glassRules(surfaces, warnings) : surfaces, lenses, solids, errors, warnings };
    const fin = (x) => typeof x === 'number' && Number.isFinite(x);
    for (const s of surfaces) {
      if (s && s.type === 'solid') { expandSolid(s, out, solids, errors); continue; }
      if (!s || s.type !== 'lens') { out.push(s); continue; }
      const id = typeof s.id === 'string' ? s.id : '?', bad = (m) => errors.push('lens ' + id + ': ' + m);
      const op = Object.assign({}, s.optics || {});
      const ior = fin(s.ior) ? s.ior : fin(op.ior) ? op.ior : 1.49;
      if (!Array.isArray(s.O) || s.O.length !== 3 || !s.O.every(fin)) { bad('O must be [x, y, z]'); continue; }
      if (!Array.isArray(s.W) || s.W.length !== 3 || !s.W.every(fin) || V.len(s.W) < 1e-12) { bad('W must be a non-zero [x, y, z] axis'); continue; }
      if (!fin(s.r) || s.r <= 0) { bad('r (aperture radius, mm) must be > 0'); continue; }
      const faceOk = (f, name) => {
        if (!f || typeof f !== 'object' || !fin(f.z)) { bad(name + '.z (vertex position along W, mm) is required'); return false; }
        if (f.R !== undefined && (!fin(f.R) || f.R === 0)) { bad(name + '.R must be a non-zero number (omit it for a flat face)'); return false; }
        if (f.k !== undefined && !fin(f.k)) { bad(name + '.k must be a number'); return false; }
        if (f.curv !== undefined && (!Array.isArray(f.curv) || !f.curv.every(fin))) { bad(name + '.curv must be [cx, cy, cxy]'); return false; }
        if (f.R !== undefined && f.curv !== undefined) { bad(name + ': give R (+ k) or curv, not both'); return false; }
        const k = fin(f.k) ? f.k : 0;
        if (f.R !== undefined && k > -1 && s.r >= Math.abs(f.R) / Math.sqrt(1 + k)) { bad('the ' + name + ' face (R ' + f.R + ', k ' + k + ') is only defined out to r = |R| / √(1 + k) = ' + (Math.abs(f.R) / Math.sqrt(1 + k)).toFixed(3) + ' mm, less than the aperture r = ' + s.r + ' mm'); return false; }
        return true;
      };
      if (!faceOk(s.front, 'front') || !faceOk(s.back, 'back')) continue;
      const W = V.norm(s.W), O = s.O, r = s.r;
      let ref = Array.isArray(s.ref) && s.ref.length === 3 && s.ref.every(fin) ? V.sub(s.ref, V.mul(W, V.dot(s.ref, W))) : null;
      if (!ref || V.len(ref) < 1e-9) ref = Math.abs(W[2]) < 0.9 ? V.sub([0, 0, 1], V.mul(W, W[2])) : V.sub([1, 0, 0], V.mul(W, W[0]));
      ref = V.norm(ref);
      const glass = { interaction: 'refract', reflectivity: 0, ior, iorFront: 1, fresnelT: fin(op.fresnelT) ? op.fresnelT : fin(s.fresnelT) ? s.fresnelT : 0.96, twoSided: false };
      if (op.fresnel === 'exact' || s.fresnel === 'exact') glass.fresnel = 'exact';
      const face = (f, name, front) => {
        const q = { type: 'quad', id: id + '/' + name, P: V.add(O, V.mul(W, f.z)), n: W, ref, clip: { kind: 'disc', r }, front, optics: Object.assign({}, glass), lens: id };
        if (f.R !== undefined) { const k = fin(f.k) ? f.k : 0; q.quadric = { A: [1, 1, 1 + k, 0, 0, 0], b: [0, 0, -2 * f.R] }; }
        else q.curv = f.curv ? [f.curv[0], f.curv[1], f.curv[2] || 0, 0] : [0, 0, 0, 0];
        return q;
      };
      const F = face(s.front, 'front', -1), B = face(s.back, 'back', 1);   // front: +n (= +W) side is the front; glass between the faces
      // each face's height above its vertex plane along W, by the exact intersection (rays parallel to the axis)
      let GF, GB;
      try { GF = RF.Geo.compile([F]); GB = RF.Geo.compile([B]); } catch (e) { bad('faces do not compile: ' + e.message); continue; }
      const e1 = ref, e2 = V.cross(W, ref), far = 10 * (r + Math.abs(s.front.z) + Math.abs(s.back.z) + 1);
      const zAt = (Gc, x, y) => {
        const p = V.add(V.add(O, V.mul(e1, x)), V.add(V.mul(e2, y), V.mul(W, -far)));
        const t = RF.Geo.intersect(Gc.D, Gc.poly, 0, p[0], p[1], p[2], W[0], W[1], W[2], 0, Infinity);
        return t >= 0 && Number.isFinite(t) ? t - far : NaN;
      };
      let minT = Infinity, worst = null, undef = null, zLo = Infinity, zHi = -Infinity;
      const NR = 16, NA = 48;
      for (let i = 0; i <= NR && !undef; i++) {
        const rr = r * (i === NR ? 1 - 1e-9 : i / NR);
        for (let j = 0; j < (i ? NA : 1); j++) {
          const a = 2 * Math.PI * j / NA, x = rr * Math.cos(a), y = rr * Math.sin(a), zf = zAt(GF, x, y), zb = zAt(GB, x, y);
          if (!Number.isFinite(zf) || !Number.isFinite(zb)) { undef = { face: Number.isFinite(zf) ? 'back' : 'front', r: rr }; break; }
          const th = zb - zf;
          if (th < minT) { minT = th; worst = { x, y, r: rr }; }
          if (i === NR) { zLo = Math.min(zLo, zf); zHi = Math.max(zHi, zb); }
        }
      }
      if (undef) {
        bad('the ' + undef.face + ' face has no point at r = ' + undef.r.toFixed(3) + ' mm inside the aperture r = ' + r + ' mm');
        continue;
      }
      const tol = 1e-9 * far;
      if (minT < -tol) {
        bad('the front and back faces cross: at r = ' + worst.r.toFixed(2) + ' mm (local x ' + worst.x.toFixed(2) + ', y ' + worst.y.toFixed(2) + ') the back face is ' + (-minT).toFixed(3) + ' mm in FRONT of the front face. Thin is fine (any thickness ≥ 0); move back.z up by at least that much, or shrink r');
        continue;
      }
      out.push(F, B);
      if (zHi - zLo > tol) out.push({ type: 'rev', id: id + '/edge', O, W, ref, seg: { kind: 'line', z0: zLo, r0: r, z1: zHi, r1: r }, front: 1, optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true }, lens: id });
      lenses.push({ id, minThickness: minT, edge: [zLo, zHi], ior });
    }
    return { surfaces: media ? glassRules(out, warnings) : out, lenses, solids, errors, warnings };
  }

  // Host-owned facts about a solver's output.  errors = the output is unusable; violations = usable but
  // breaks a constraint (reported, never hidden).
  function verify(scene, out) {
    const facts = { errors: [], violations: { envelope: [], keepOut: [], budget: null }, intentErrors: [], placed: 0, parts: 0, dropped: null, needsBounces: 0 };
    if (!out || !Array.isArray(out.surfaces)) { facts.errors.push('output.surfaces is not an array'); return facts; }
    // `lens` elements become closed glass bodies here (expandLenses); facts.surfaces = what the host traces and draws
    const X = expandLenses(out.surfaces, { media: !!(scene.sim && scene.sim.media) }), surfaces = X.surfaces;
    facts.surfaces = surfaces; facts.lenses = X.lenses; facts.solids = X.solids; facts.warnings = X.warnings;
    for (const e of X.errors) facts.errors.push(e);
    if (facts.errors.length) return facts;
    const ids = new Set();
    for (const s of surfaces) {
      if (!s || !['facet', 'plane', 'rev', 'quad', 'parab'].includes(s.type)) { facts.errors.push('surface of unknown type ' + (s && s.type)); continue; }
      if (typeof s.id !== 'string' || ids.has(s.id)) facts.errors.push('surface id missing or repeated: ' + (s && s.id));
      ids.add(s.id);
    }
    if (facts.errors.length) return facts;
    let G;
    try { G = RF.Geo.compile(surfaces); } catch (e) { facts.errors.push('surfaces do not compile: ' + e.message); return facts; }
    // the budget counts reflecting surfaces (facets / patches); refracting and absorbing parts (lenses, shields) are free
    for (const s of surfaces) if (((s.optics && s.optics.interaction) || 'reflect') === 'reflect') facts.placed++; else facts.parts++;
    if (out.needs && out.needs.bounces > 0) facts.needsBounces = Math.min(16, Math.round(out.needs.bounces));
    // each lens element adds its two faces to the interactions a ray needs, on top of what the solver declared (or the scene's cap)
    // and each solid 3 (entry, a TIR bounce, exit)
    if (X.lenses.length || X.solids.length) facts.needsBounces = Math.min(16, Math.max(facts.needsBounces, baseBounces(scene)) + 2 * X.lenses.length + 3 * X.solids.length);
    const budget = scene.modeA && scene.modeA.budget;          // the user's facet budget: a limit, never the solver's to change
    if (budget > 0 && facts.placed > budget) facts.violations.budget = { placed: facts.placed, budget };
    const env = scene.envelope, SS = RF.Source.all(scene).map((x) => x.pos), keep = env.keepOut || 0;
    for (let k = 0; k < G.n; k++) {
      let outE = false, outK = false, exE = 0, atE = null, inK = 0, atK = null;   // worst excess (mm) and where, for the message
      for (const poly of RF.Geo.outline(G, k)) {
        for (const p of poly) if (!RF.Geo.envInside(env, p, 1e-6 * Math.max(...env.half))) { outE = true; const x = RF.Geo.envExcess(env, p); if (x >= exE) { exE = x; atE = p; } }   // box is convex: corners suffice for flat patches
        // the keep-out sphere is NOT convex from outside: a patch can dip into it between its edges, so test
        // interior points too.  Sample a fan of triangles from the centroid, then measure on the REAL surface:
        // a ray from the LED through the sample hits the patch at exactly the distance that matters.  A ray
        // that MISSES has no mirror in that direction, so it is not a violation — the flat chord point itself
        // is not part of the mirror (counting it raised false alarms by ~0.01 mm on curved facets; found by
        // benchmark trial 1).  The outline points lie on the surface and are tested directly.
        if (keep > 0) for (const S of SS) {               // every emitter has its clearance
          for (const p of poly) if (V.dist(p, S) < keep * (1 - 1e-6)) { outK = true; if (keep - V.dist(p, S) >= inK) { inK = keep - V.dist(p, S); atK = p; } }
          const c = V.mul(poly.reduce((a, q) => V.add(a, q), [0, 0, 0]), 1 / poly.length), M = 4;
          for (let i = 0; i < poly.length && !outK; i++) {
            const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
            for (let a = 0; a <= M && !outK; a++) for (let b = 0; a + b <= M; b++) {
              const q = V.add(c, V.add(V.mul(V.sub(p1, c), a / M), V.mul(V.sub(p2, c), b / M))), dq = V.norm(V.sub(q, S));
              const t = RF.Geo.intersect(G.D, G.poly, k, S[0], S[1], S[2], dq[0], dq[1], dq[2], 1e-9, Infinity);
              if (t >= 0 && t < keep * (1 - 1e-6)) { outK = true; if (keep - t >= inK) { inK = keep - t; atK = V.add(S, V.mul(dq, t)); } break; }
            }
          }
        }
      }
      const f3 = (p) => '[' + p.map((x) => x.toFixed(2)).join(', ') + ']';
      if (outE) { facts.violations.envelope.push(G.metas[k].id); (facts.violations.envelopeDetail = facts.violations.envelopeDetail || []).push(G.metas[k].id + ' is ' + exE.toFixed(3) + ' mm outside the envelope at ' + f3(atE)); }
      if (outK) { facts.violations.keepOut.push(G.metas[k].id); (facts.violations.keepOutDetail = facts.violations.keepOutDetail || []).push(G.metas[k].id + ' comes ' + inK.toFixed(3) + ' mm (at least) inside the ' + keep + ' mm bulb clearance at ' + f3(atK)); }
    }
    if (out.intent !== undefined) {
      const n = scene.target.res * scene.target.res;
      if (!Array.isArray(out.intent)) facts.intentErrors.push('intent is not an array');
      else {
        let dropped = 0;
        out.intent.forEach((it, i) => {
          if (!it || !(it.facet === null || ids.has(it.facet))) facts.intentErrors.push('intent ' + i + ': facet ' + (it && it.facet) + ' is not a placed surface (use null for unplaced)');
          if (it && it.facet === null) dropped++;
          if (!it || !Array.isArray(it.cells) || it.cells.some((c) => !Array.isArray(c) || !(c[0] >= 0 && c[0] < n && (c[0] | 0) === c[0]) || !(c[1] >= 0 && isFinite(c[1])))) facts.intentErrors.push('intent ' + i + ': cells must be [paintCell, weight ≥ 0] pairs');
        });
        facts.dropped = dropped;
      }
    }
    return facts;
  }

  // Cells → intents lookup for the inspector (overlap-capable): byCell[cell] = [intent index…]
  function intentIndex(intent, res) {
    const byCell = new Map();
    (intent || []).forEach((it, i) => { for (const [c, w] of it.cells) if (w > 0) { let a = byCell.get(c); if (!a) byCell.set(c, (a = [])); a.push(i); } });
    return { byCell, res };
  }

  // Synchronous run (headless tests, and solvers cheap enough for the main thread).  The UI's worker host
  // calls the same pieces.  Returns the scene-ready result; never mutates the scene.
  // the problem scene a solver's trace() runs against (plain data: crosses into a worker)
  const problemOf = (scene) => RF.U.deepCopy(Object.assign({ source: scene.source, emitters: scene.emitters || [], target: solveSceneOf(scene).target, envelope: scene.envelope, sim: scene.sim, modeA: { paint: paintOf(scene) } }, specOn(scene) ? { modeD: scene.modeD, mode: 'D' } : {}));
  function prepareRun(scene, id) {
    id = id || current(scene);
    const def = get(id); if (!def) throw new Error('no solver ' + id);
    const settings = settingsOf(scene, id), input = inputOf(scene), problem = problemOf(scene);
    const tools = { progress() {}, preview: NO_PREVIEW, budget: { rays: Infinity, ms: Infinity }, scene: problem, trace: (surfaces, o) => trace(problem, surfaces, o), traceAsync: (surfaces, o) => traceAsync(problem, surfaces, o) };
    return { def, id, settings, input, tools, meta: metaOf(scene, id) };
  }
  // what a result records about its solve (scene.solve): also used for a candidate applied from a stopped solve's preview
  function metaOf(scene, id) { id = id || current(scene); const def = get(id); return { id, version: def.version, settings: settingsOf(scene, id), seed: scene.sim.seed | 0 }; }
  const NO_PREVIEW = Object.assign(() => {}, { none: true });   // built-in / headless: previews go nowhere (the worker proxy sends none for it)
  // Synchronous run (built-in solvers, headless tests).  Never mutates the scene.
  function runSync(scene, id) {
    const r = prepareRun(scene, id), t0 = RF.U.now(), out = r.def.solve(r.input, r.settings, r.tools);
    if (out && typeof out.then === 'function') throw new Error(r.id + ' is asynchronous: use runAsync');
    return { output: out, facts: verify(scene, out), meta: r.meta, ms: RF.U.now() - t0 };
  }
  // Asynchronous run (loaded solvers: their solve() goes to the worker).  onProgress(pct), onPreview(msg) optional.
  async function runAsync(scene, id, onProgress, onPreview) {
    const r = prepareRun(scene, id), t0 = RF.U.now();
    if (onProgress) r.tools.progress = onProgress;
    if (onPreview) r.tools.preview = onPreview;
    const run = () => r.def.solve(r.input, r.settings, r.tools);
    const cached = RF.SolveCache ? await RF.SolveCache.solve(r, run) : { output: await run(), fromCache: false }, out = cached.output;
    return { output: out, facts: verify(scene, out), meta: r.meta, ms: RF.U.now() - t0, fromCache: cached.fromCache };
  }

  // tools.trace for solvers: the real engine at a chosen ray count, no paths; same seed ⇒ common random numbers.
  //   → { grid, res, energy, raysPerCell, noise, blocked, peakCd, peakNoise, ofCeiling, ofEnvelope, throwM, lmOnTarget,
  //       perFacet? (attribution), shadowed? (occlusion: one extra pass) }   — the same definitions the app scores with
  function trace(scene, surfaces, o) {
    const t = traceSetup(scene, surfaces, o);
    let c;
    if (!t.guided) c = RF.Engine.runSync(t.P, t.N, 0);
    else {
      const n0 = Math.max(100000, Math.floor(t.N / 4)); c = RF.Engine.newCtx(t.P, n0, 0); RF.Engine.traceRange(c, 0, n0); c.next = n0; c.done = true;
      while (c.N < t.N) { const n1 = c.N, g = RF.Engine.buildGuide(c); c = RF.Engine.extend(c, Math.min(t.N, 2 * n1), g); RF.Engine.traceRange(c, n1, c.N); c.next = c.N; c.done = true; }
    }
    return traceFinish(t, c);
  }
  /* tools.traceAsync: the same trace and the same result (same rays, same scoring), but the rays may run on the GPU
   * (RF.GpuTrace, when the host has started it and the trace needs nothing GPU-less, e.g. exit lists) — statistically
   * the same answer, not bit-identical (f32): res.gpu says which ran.  o.gpu: false = CPU always.  Without a GPU it is
   * trace() in a promise.                                                                                          */
  async function traceAsync(scene, surfaces, o) {
    const t = traceSetup(scene, surfaces, o), GT = RF.GpuTrace;
    const gpu = !!(GT && (!o || o.gpu !== false) && GT.on() && GT.ready() && GT.supports(t.P) === true);
    const run = async (c, i0, i1) => { if (gpu) await GT.traceRange(c, i0, i1); else RF.Engine.traceRange(c, i0, i1); c.next = i1; c.done = i1 >= c.N; };
    let c;
    if (!t.guided) { c = RF.Engine.newCtx(t.P, t.N, 0); await run(c, 0, t.N); }
    else {
      const n0 = Math.max(100000, Math.floor(t.N / 4)); c = RF.Engine.newCtx(t.P, n0, 0); await run(c, 0, n0);
      while (c.N < t.N) { const n1 = c.N, g = RF.Engine.buildGuide(c); c = RF.Engine.extend(c, Math.min(t.N, 2 * n1), g); await run(c, n1, c.N); }
    }
    const res = traceFinish(t, c); res.gpu = gpu; return res;
  }
  function traceSetup(scene, surfaces, o) {
    o = o || {};
    // o.bounces: a multi-part optic traces with the cap it needs (reflector + lens = 3), as the app will once it declares needs.bounces
    const sc = Object.assign({}, scene, { sim: Object.assign({}, scene.sim, { seed: o.seed !== undefined ? o.seed : scene.sim.seed }, o.bounces > 0 ? { bounces: Math.max(scene.sim.bounces | 0, Math.min(16, Math.round(o.bounces))) } : {}) });
    const X = expandLenses(surfaces || [], { media: !!sc.sim.media });                   // tools.trace builds lens elements exactly as the host's verify does
    const P = RF.Engine.prepare(sc, X.surfaces); P.recordHits = !!(o.attribution || o.occlusion); P.lensErrors = X.errors; P.glassWarnings = X.warnings;
    const wantSpec = !!(o.spec && scene.modeD && RF.Spec && RF.FarField);
    if (wantSpec) P.ffStreams = [RF.Spec.gridOpts(scene)];        // the far field the host judges, at the spec's measuring distance
    const wantRoad = wantSpec && o.road && RF.Road;
    if (wantRoad) P.ffStreams.push(RF.Spec.wideOpts(scene));      // the road's near shoulder sits outside the spec window
    if (wantRoad && RF.Spec.measureAt(scene) > 0) P.ffStreams.push(RF.Spec.gridOpts(scene, 0), RF.Spec.wideOpts(scene, 0));   // the road-side numbers read the far field (∞), whatever Measure at is (RF.Spec.roadSource)
    const N = Math.max(1, Math.min(2e6, o.rays | 0 || 20000));
    // spec traces are guided by default (as the app's Refine): a quarter of the rays as a pilot, then rounds that send more
    // rays where the window is dim (sign points, zone III), weighted so nothing is biased.  o.guided: false = plain.
    const guided = wantSpec && o.guided !== false && N >= 200000;
    if (guided) P.guideLearn = true;
    return { scene, sc, o, P, N, guided, wantSpec, wantRoad };
  }
  function traceFinish(t, c) {
    const { scene, sc, o, P, guided, wantSpec, wantRoad } = t;
    const grid = RF.Engine.gridTotal(c), st = RF.Engine.evaluate(c);
    const res = { grid: Array.from(grid), res: P.res, energy: Object.assign({}, c.E), raysPerCell: st.raysPerCell, noise: st.raysPerCell > 0 ? 1 / Math.sqrt(st.raysPerCell) : 1,
      blocked: c.occ.out1 > 0 ? c.occ.blocked / c.occ.out1 : 0 };
    if (P.lensErrors && P.lensErrors.length) res.lensErrors = P.lensErrors.slice();
    if (P.glassWarnings && P.glassWarnings.length) res.glassWarnings = P.glassWarnings.slice();   // the lens elements that were dropped (verify would reject them)
    if (RF.Photometry) {
      const ph = RF.Photometry.fixture(sc, P, c);
      Object.assign(res, { peakCd: ph.peakCd, peakNoise: ph.peakNoise, ofCeiling: ph.ofDesign, ofEnvelope: ph.ofEnvelope, throwM: ph.throwM, lmOnTarget: ph.lmOnTarget });
    }
    // paint fidelity (the headline score): against the problem's paint, or o.paint (e.g. a solver's own working target)
    const paint = o.paint || (scene.modeA && scene.modeA.paint);
    if (paint && RF.Photometry && RF.Photometry.fidelity) {
      const f = RF.Photometry.fidelity(Object.assign({}, sc, { modeA: { paint } }), P, c);
      if (f) res.fidelity = { fidelity: f.fidelity, gapsDark: f.gapsDark, gapCells: f.gapCells, fidelityNoiseCeiling: f.fidelityNoiseCeiling, within: f.within, withinRaw: f.withinRaw, under: f.under, over: f.over, noiseCeiling: f.noiseCeiling, ratio: f.ratio, kernelCells: f.kernel.cells,
        onPaint: f.onPaint, spill: f.spill, spillNear: f.spillNear, verdict: Array.from(f.verdict), ratioAt: Array.from(f.ratioAt) };
    }
    if (o.occlusion) res.shadowed = RF.Engine.occlusion(P, c).shadowed;
    if (o.attribution) {
      const per = {}; for (let h = 0; h < c.nHits; h++) { const k = c.hitK[h]; if (!k) continue; const id = P.G.metas[k - 1].id; per[id] = (per[id] || 0) + c.hits[3 * h + 2]; }
      res.perFacet = per;
    }
    if (wantSpec) {                                            // the host's own judge, so a solver can score itself exactly as the report will
      const G = RF.FarField.build(c, P.ffStreams[0]), ev = RF.Spec.evaluate(G, scene.modeD, o.frozen ? { frozen: o.frozen } : undefined);      // o.frozen: judge at a given aim (res.spec.frozen of an earlier trace)
      res.spec = { guided, verdict: ev.verdict, n: ev.n, expFails: ev.expFails, lmWindow: G.lmWindow, score: ev.score, worst: ev.worst, aim: ev.aim.note, shift: ev.shift, frozen: { base: ev.aim.base.slice(), reaim: (ev.reaim || [0, 0]).slice(), note: ev.aim.note, cutV: ev.aim.cutV },
        rows: ev.rows.map((r) => ({ name: r.name, kind: r.kind, value: r.value, sd: r.sd, bound: r.bound, isMin: r.isMin, verdict: r.verdict, margin: r.margin, at: r.at })) };
      // o.probe: [[h, v, box?], …] — intensity at each spec-frame point AT THE JUDGED AIM (kernel-smoothed, as the judge reads it), and the peak within ±box° of it
      if (Array.isArray(o.probe)) {
        const k = scene.modeD && scene.modeD.kernel > 0 ? scene.modeD.kernel : 0.15, sf = ev.shift || [0, 0], at = (h, v) => RF.FarField.intensityAt(G, h + sf[0], v + sf[1], k);
        res.spec.probe = o.probe.map(([h, v, box]) => { const r = at(h, v); let peak = r.cd; if (box > 0) for (let dh = -box; dh <= box + 1e-9; dh += 0.1) for (let dv = -box; dv <= box + 1e-9; dv += 0.1) { const q = at(h + dh, v + dv).cd; if (q > peak) peak = q; } return { cd: r.cd, sd: r.sd, peak }; });
      }
      // o.road: the IIHS straightaway on the judged beam, as Spec mode's Road view reads it (the scene's road settings):
      //   right / left = 5 lx reach from the near limit (IIHS), farRight / farLeft = the farthest point with ≥ 5 lx; + o.quality
      if (wantRoad) {
        const md = scene.modeD, road = md.road || RF.Road.defaults(), W = RF.FarField.build(c, P.ffStreams[1]);
        // the same far-field source and the same arithmetic as Spec mode's page (RF.Spec.roadSource, RF.Road.analyse), so the numbers match what the page shows;
        // (a screen Measure at: the far field is judged afresh at its own aim, not at o.frozen, which was found on the screen's grid)
        const src = RF.Spec.roadSource(c, scene, ev, G, W), a = RF.Road.analyse(src, md, road, { quality: o.quality || o.ideal, ideal: o.ideal }), r = a.iihs;
        res.road = { right: r.right, left: r.left, farRight: r.farRight, farLeft: r.farLeft, glareMax: r.glareMax, source: src.fallback ? 'measure-at (no far-field stream)' : 'far field' };   // source: which grid the road numbers came from (they should be 'far field')
        // o.quality: the beam-quality report too (js/beam-quality.js; report only, ~0.1 s): core size, lobes, foreground share;
        // o.ideal: the ideal-beam goals (js/ideal-beam.js, md.ideal or its defaults) → res.road.ideal { goals, met, n }
        if (a.quality) res.road.quality = a.quality;
        if (a.ideal) res.road.ideal = a.ideal;
      }
    }
    return res;
  }

  RF.Solvers = { baseBounces, paintOf, metaOf, NO_PREVIEW, PREFERRED_ID, wanted, register, unregister, prepareScene, get, list, defaults, sanitize, current, settingsOf, inputOf, verify, expandLenses, IOR_RANGE, intentIndex, runSync, runAsync, trace, traceAsync, DEFAULT_ID, SHARED, LIMIT_KEYS, REQUIRED };
})(typeof globalThis !== 'undefined' ? globalThis : this);
