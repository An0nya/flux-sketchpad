# Writing a solver for Flux

A solver turns a lighting problem (LED, envelope, target, painted intent) into reflector geometry.
It is **one self-contained JavaScript file** that calls `RF.Solvers.register({...})`. No other file
needs to change. The app runs loaded solvers in a Web Worker (no page access); everything that could be
gamed — what was placed, whether it fits, how good the light is — is computed by the app, not the solver.

<!-- builtin -->
Start from `examples/solver-example.js`. Develop and score headless:
<!-- /builtin -->
<!-- workspace-only:
Start from `examples/solver-starter.js` (a sealed box of mirrors: valid output that scores 0). Develop and score headless:
-->

```bash
node tools/run-solver.js path/to/my-solver.js --scaling          # --budget N sets the facet cap (default 100)
```

In the app: sidebar → Reference & debug → Solver → **Load solver file…**

## The contract

```js
RF.Solvers.register({
  id: 'my-solver', name: 'My solver', version: '0.1',
  modes: ['paint'],                 // 'paint' (a painted target) and/or 'stamps' (explicit per-facet requests)
  settings: [                       // YOUR knobs, rendered in the sidebar; types: number | range | select | checkbox
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },  // required
    { key: 'passes', label: 'Refinement passes', type: 'range', min: 0, max: 8, step: 1, default: 3 },       // e.g.
  ],
  solve(input, settings, tools) {   // may be async; deterministic for (input, settings, seed)
    return { surfaces, intent, notes };
  },
});
```

**limits are the user's, not yours:** `input.limits = { maxFacets, reflectivity }` — never place more than
`maxFacets` (fewer is fine), apply `reflectivity` to every facet. Do **not** declare `budget` or
`reflectivity` as settings: the app ignores such settings, fills them from the limits, and the runner warns.

**input** (a deep copy — mutate freely): `limits`, `source` (pos, axis, kind, shape, w/h/radius, dist, power in lm),
`sources` (every emitter, `source` first; see *Multi-part optics and multiple emitters*),
`envelope` (box `center`, `half`; `keepOut` = the **LED clearance**, a hard limit), `target` (distance,
size, res, tilt; see `RF.Engine.targetFrame`), `paint: { res, cells }` (res² relative weights, row-major,
v up), `stamps`, `seed`.

**tools**: `trace(surfaces, { rays, seed, attribution, occlusion, paint })` → the real engine, scored with **the
app's own definitions**:
`{ fidelity, grid, res, energy, raysPerCell, noise, blocked, peakCd, peakNoise, ofCeiling, ofEnvelope, throwM,
lmOnTarget, perFacet?, shadowed? }`. **`fidelity`** is the headline score: `{ fidelity, within, gapsDark, gapCells,
under, over, noiseCeiling, fidelityNoiseCeiling, ratio: {p5, p25, p50, p75, p95}, onPaint, spill, spillNear,
kernelCells, verdict, ratioAt }`.  **`fidelity` = F1 of `within` and `gapsDark`** (their harmonic mean, 2ab/(a+b): near 0 if either is).  `within` = share of painted cells
within ×/÷1.25 of the paint at the best overall brightness (edge cells may match the paint blurred by the smallest
LED image, `kernelCells` wide).  `gapsDark` = share of the unpainted cells near the paint (the gaps between strokes;
within kernel + 2 cells) that stay under 10% of a typical painted cell (or the blurred paint's halo), with partial credit that
reaches 0 at 30% of a painted cell above that: a flood fails it, and a dark design fails `within`.  `verdict[cell]` 0 within · 1 too dim · 2 too bright · 3 lit gap · −1 other, at paint resolution; `noiseCeiling` = what a perfect design would score at this ray
count. It uses the user's paint, or `paint` if you pass one (e.g. your own working target). Same seed ⇒ common random numbers (candidates differ by geometry, not
dice); `noise` ≈ relative error per cell, `peakNoise` the error on `peakCd`. `perFacet` (landed energy per
facet id) needs `attribution: true`; `shadowed` needs `occlusion: true` (one extra pass). `grid` is at the
sim resolution `res`, which can differ from `paint.res` — convert with `RF.Engine.toPaintGrid(grid, res,
paint.res)`. `progress(0…1)`. `budget: { rays, ms }` — exceeding either stops the solver.

**output**
- `surfaces`: facets `{ type: 'facet', id, P, S0, Z, flat, di, clip: { kind: 'poly', pts3 }, optics }`
  (see `js/geometry.js` header), or `plane` / `rev` surfaces. Unique string ids.
- `intent` (optional): `[{ facet: id | null, cells: [[paintCell, weight], …] }]` — what each facet is
  meant to light. **Overlap is allowed.** `facet: null` = an intent you couldn't place.
- `notes` (optional): free-text diagnostics.

<!-- builtin -->
**What your solver can use** — exactly the files in `js/solver-env.js`, loaded the same way in the app's
worker, the runner and the scorer: `RF.V` (vectors), `RF.Geo`, `RF.Source`, `RF.Engine`, `RF.Solver`
(tile model, flux helpers), `RF.Photometry` (peak, ceilings, throw), `RF.Solvers` (incl. the default
solver: `RF.Solvers.get('spoke')`), and **`RF.ModeA`**, the default solver's core, in two halves so you
can change the middle:

```js
const plan = RF.ModeA.plan(scene);   // spokes, equal-flux direction cells (plan.items), zones (plan.zones), intent
// …edit plan.items / plan.zones (e.g. zone aims, weights)…
const { surfaces, intent, report } = RF.ModeA.build(plan);   // build(plan(scene)) ≡ generate(scene)
```

`scene` here is `{ source, target, envelope, modeA: { paint, budget: input.limits.maxFacets, facetType, reflectivity: input.limits.reflectivity, minDistance } }`.
<!-- /builtin -->
<!-- workspace-only:
**What your solver can use**: exactly the files in `js/solver-env.js`, loaded the same way in the app's worker,
the runner and the scorer: `RF.V` (vectors), `RF.Geo` (surfaces, envelope tests: `envInside`, `envInterval`),
`RF.Source` (the LED: `frame`, sampling), `RF.Engine` (target frame and cells: `targetFrame`, `designFrame`,
`cellCenter`, `toPaintGrid`), `RF.Photometry` (fidelity, peak, ceilings) and `RF.Solvers`. In this task
**`solve()` may not trace rays**: `tools.trace` and the engine's tracing functions throw inside `solve()` (a
solver id ending in `-auto`, the optional tuner, is exempt). Trace from the runner while you develop.
-->
Anything else in `js/` is the app and is not available to a solver.

## Spec mode (beam specifications)

In Spec mode (mode D: SPEC-MODE.md), the user's goal is a regulation-style beam spec (UN R112, FMVSS 108, or their own),
judged on the traced **far field**: intensity by direction in cd, at points, zones and cut-off scans in (H, V)
degrees. Paint solvers still work there; they get a rasterised **working paint** (floors at minimums, holes at
maximums, the user's painting in between). A solver that reads the spec directly gets more:

- **`input.spec`** (only in Spec mode; absent otherwise): `{ preset, items, conv, kernel, step, window: [h0, h1, v0, v1],
  traffic, measure: { distance }, aim: { mode, line, scan, box, itemReaim }, centre }`.
  - `items`: the enabled constraints, traffic side resolved (H > 0 = right, V > 0 = up, degrees), each
    `{ kind, name, min?, max?, minRel?, maxRel?, w }`. Kinds:
    - `point`: `h, v`.
    - `zone`: `poly` [[h, v], …]; the dimmest point must meet `min`, the brightest `max`.
    - `sum`: `pts`; the sum of the points.
    - `gradient`: a cut-off scan at `h` over `v0…v1`, G = log E(v) − log E(v + `dv`), its maximum within
      [`min`, `max`].
    - `linearity`: the inflection height at each of `hs` within `max` degrees; `ref: 'centre'` measures each against
      the middle one.
    - `imax`: the beam maximum.
  - `minRel` / `maxRel`: `{ ref, factor }`, a bound relative to another item's measured value.
  - `aim`: how the report aims the lamp before judging. `'cutoff'`: the steepest step of a scan at the
    gradient item's `h` is moved onto `line` (vertical only). `'peak'`: the maximum onto HV. `'design'`: as built.
    Then `box` (whole-lamp re-aim limits, R112) or `itemReaim` (every point / zone read up to that far off, FMVSS ¼°).
    The vertical position of your cut-off is therefore normalised by the judge; its shape, sharpness and the
    horizontal placement are yours.
- **`input.target`** in Spec mode is a far plane at the user's "Solve at" distance (default 25 m), square, untilted,
  sized to the spec window. Aim facets in **degrees**: `d = RF.FarField.dirOf(h, v, spec.conv)` is a world
  direction (x = throw, y = left, z = up), and a facet's aim point is `Z = P + d × L` for any large L (use
  `input.target.distance` or more). `input.paint` is the working paint on that plane.
- **`tools.trace(surfaces, { rays, spec: true })`** adds `spec: { verdict, n: { pass, fail, unsure }, score, worst, aim,
  shift, guided, rows: [{ name, kind, value, sd, bound, isMin, verdict, margin, at }] }`. This is the report's own
  judge (`RF.Spec.evaluate`) on the far field at the spec's measuring distance. `rays` ≤ 2 M per call (~2–4 s in
  Node). Spec traces are **guided** by default: a quarter of the rays as a pilot, then rounds that send more rays where
  the window is dim, each weighted so nothing is biased. That cuts the error on dim rows (sign points, B50L, zone III)
  2–8×. `guided: false` = plain. `verdict` per row: `'pass'` / `'fail'` = decided at ±2σ, `'unsure'` = noise decides.
- Available in the solver environment as well: `RF.FarField` (directions, solid angles, grids) and `RF.Spec`
  (`evaluate`, `itemsOf`, `windowOf`, `FIXTURES`, …).
- **Bench:** `node tests/bench-spec.js --load path/to/solver.js --solvers my-id --fixtures box,slim,module,sealed7
  --preset ece-r112-b|fmvss-lb2v [--rays 8e6]` (minutes per row; prints a table, `--json` keeps every row).

## Multi-part optics and multiple emitters

A solver isn't limited to reflector facets. Its `surfaces` may also **refract** (lenses, TIR bodies:
`optics: { interaction: 'refract', ior, fresnelT }`, front = the air side) or **absorb** (shields, flanges:
`interaction: 'absorb'`). The pieces you can build from (all exact quadrics, see `js/geometry.js`):

- `facet`: an ellipsoid with foci `S0` and `P + di·unit(Z − P)`: images the LED onto any 3D point (a projector
  reflector segment aims its image into a lens's focal plane this way).
- `rev` with `seg.kind`: `line` (cone / cylinder / annulus), `arc` (sphere zone), and **`conic`**:
  `{ kind: 'conic', zv, R, k, r0, r1 }`, a zone of a conic of revolution (`k` = 0 sphere, −1 paraboloid,
  (−1, 0) ellipsoid, < −1 hyperboloid). A hyperbolic face with `k = −n²`, `R = (n − 1) f` collimates a point at
  distance `f` exactly (the app's **Aspheric** lens preset; `RF.Geo.conicSag(R, k, r)` gives the sag).
- `plane`: a flat patch with a polygon clip (a shield edge).
- **`quad`**: a general quadric patch for ANY interaction: curved lenslets, toric / cylindrical exit faces, curved
  shields, free reflector patches. `{ type: 'quad', id, P, n, ref?, clip: { kind: 'poly', pts3 } | rect | disc, front?,
  optics }` plus either `curv: [cx, cy, cxy, cz?]` (curvatures at P in 1/mm along local x = `ref` projected, local y;
  sag form ½(cx x² + 2cxy xy + cy y² + cz z²) − z = 0; cz = 0 is the osculating paraboloid, cx = cy = cz = 1/R a sphere)
  or `quadric: { A: [xx, yy, zz, xy, xz, yz], b: [bx, by, bz] }` (x·Ax + b·x = 0 in the local frame, bz ≠ 0).
  `front: 1` (default) = the +n side is the front, −1 = the −n side. A cylindrical lenslet of focal length f in glass
  n: `curv: [1/((n−1)f), 0]` facing the light (`tests/optics-parts.js` #7).

Optics fields (every surface):
- `ior` = the index on the **back** side; **`iorFront`** = the index on the front side (default 1, air). Two glasses in
  contact (a cemented doublet, a TIR body partitioned into pieces of different material, an index-matched seam)
  are one surface with both indices. Same glass on both sides = an invisible seam (no surface needed at all).
- `fresnelT` (default 0.96): a fixed transmitted share, the rest is lost. **`fresnel: 'exact'`**: each refraction
  reflects the unpolarised Fresnel share R(θ) of the rays (traced on, deterministic per ray) and transmits the
  rest at full energy. More bounces needed; ghost and stray light become visible.
- Bounce cap: **16** (was 8).

**Lens elements and medium tracking.** A `{ type: 'lens', id, O, W, r, front, back, ior, ref?, fresnelT? | fresnel? }`
entry in `surfaces` is built by the host (`RF.Solvers.expandLenses`, in verify, `tools.trace` and the app) into a
closed glass body: two `quad` faces clipped to the disc `r` (front: air toward −W; back: air toward +W) and an
absorbing ground edge between the rims. A face is `{ z }` (vertex along W from O) plus nothing (flat), `R` and `k`
(conic of revolution; R > 0 = centre of curvature toward +W) or `curv: [cx, cy, cxy]` (toric). Thin is fine; faces
that cross inside the aperture, or a conic that ends before `r`, are verify errors that say where and by how much.
Each lens adds 2 to `needsBounces`. Scenes with **`sim.media: true`** (off by default) make each ray carry the index
it is in: a refracting face whose declared sides disagree with the ray stops it (`energy.mediumMismatch`), a ray that
reaches the target or leaves while still in glass is not counted (`energy.trappedInGlass`), and overlapping bodies of
the same glass are one body (their internal faces pass light straight through, no loss). `tests/lens-media.js`.

**Solid elements.** `{ type: 'solid', id, O, W, ref?, profile: [[r, z], …], edges?: [{ kind: 'line' | 'arc' | 'conic',
zv?, R?, k?, optics? }, …], ior, fresnelT? | fresnel? }` is a closed glass body of revolution (TIR collimators, domes,
stepped lenses, light pipes): the profile is a closed outline in the (r, z) half-plane (r ≥ 0; the last point joins the
first), each edge revolved about W into a `rev` face. `line` = cone / cylinder / disc; `arc` = a sphere centred on the
axis through both endpoints; `conic` = `{ zv, R, k }` with both endpoints on it. Edges along the axis are skipped.
`edges[i].optics` overrides one face (`{ interaction: 'absorb' }` for a flange, `'reflect'` for a mirrored back). The host
finds each face's glass side itself. A self-crossing outline, r < 0, or an endpoint off its arc / conic is a verify error
that says where. Each solid adds 3 to `needsBounces`.

**Polygon clips must be convex.** `clip: { kind: 'poly' }` tests a hit against every edge's inner side, so a
non-convex outline (an L-shaped shield, a notch, a window) silently lets light through its concave parts. Split
non-convex shapes into convex pieces (projector-v2 builds its shield as one strip per edge segment).

Rules for parts:
- **The facet budget counts reflecting surfaces only.** Lens and shield parts are free, but are checked against the
  envelope and the LED clearance like everything else.
- **Declare the interactions a ray needs**: `output.needs = { bounces: 3 }` (reflector + lens entry + exit). The app
  raises its bounce cap to that (with a notice; max 16). `input.limits.bounces` is the current cap. Trace your own
  candidates with `tools.trace(surfaces, { bounces: 3, … })`, or the lens light is cut off at the first interaction.

**Multiple emitters.** A scene can hold several LEDs (`scene.emitters`: extra full source objects with `id`,
`enabled`; the sidebar's *More emitters*). **`input.sources`** lists them all (apparent, domes flattened), first =
`input.source`, which older solvers keep reading. Every emitter has its own LED clearance (the host checks each).
Traces draw each ray's emitter in proportion to power, so every ray carries the same energy.

## Tracing on the GPU (`tools.traceAsync`, optional)

**`await tools.traceAsync(surfaces, o)`**: the same options and the same result as `tools.trace`, plus `res.gpu` (true when
the rays ran on WebGPU). It runs on the GPU when Simulation → Advanced → *GPU trace* is on (**the default wherever the browser
gives WebGPU an adapter**; unticking it stays off) and the trace needs nothing the GPU path lacks (exit-ray lists); otherwise it is
`tools.trace` in a promise (Node, the benches, no adapter). The solve worker starts the device at its first `traceAsync`, so a solve
that never calls it never wakes the GPU. The GPU traces the **same rays** in 32-bit floats: results match the CPU trace within noise,
not to the last digit (`GPU.md` has the numbers). Use it from an `async solve` where you trace in a loop; keep `tools.trace` where you
need bit-identical reruns. Older hosts may lack it: `(tools.traceAsync || tools.trace)(surfaces, o)` works in both (await the result).

Which solvers use it by default (their own setting; a scene that saved the setting keeps what it saved): `dish-fit-auto` (`traceGpu`),
`sealed-beam-v1` / `sealed-beam-v2` (`tuneGpu`). `opus-mosaic-auto` (`traceGpu`) stays opt-in: its traces are 22 % of the run, so the GPU
gives 1.17x there (2.6x together with solver threads). A solver that has a pool too should look at `res.gpu` of its first GPU batch and go
back to the pool path when it is false (no GPU here), as `dish-fit-auto` and `opus-mosaic-auto` do: otherwise the traces would run one
after the other on the solve worker.

## Tuning loops: hold the aim (`o.frozen`)

A tuner that judges a candidate with `tools.trace(…, { spec: true })` pays for **two** things per trace: the rays and the judge's cut-off
aim scan. At a tuner's small ray counts the scan is the bigger part (sealed-beam-v1, 60 k rays: 349 of 462 ms), and re-aiming per
candidate also chases a moving target: two designs are compared at two different aims. The rule (decided by the owner): **hold the aim
inside the loop, run the full aim procedure once for the verdict.**

```js
const r0 = tools.trace(surfaces, { rays: 60000, spec: true });            // full scan; r0.spec.frozen = { base, reaim, note, cutV }
const rq = tools.trace(child,    { rays: 60000, spec: true, frozen: r0.spec.frozen });   // judged at exactly that aim: no scan (3 ms)
// ... keep the better child; re-find the aim only when you accept one (sealed-beam-v1) or never inside the loop (sealed-beam-v2)
const final = tools.trace(best, { rays: 60000, spec: true });             // the verdict: full aim procedure, once
```

Both sealed-beam tuners do this by default (`tuneAim: 'frozen'`; `'scan'` is the old behaviour) and report the final full-aim verdict in their notes.
It only pays when the rays are few: at 1-2 M rays per trace (projector-v2, tir-array-v2 calibration, spec-hl-v3's three candidate checks,
projector-v3 / projector-liou's finalist checks) the ray loop is 90 %+ of a trace and the aim scan is noise, so those keep one full-aim trace
per candidate (each candidate, a different design, is judged at its own aim: that *is* the verdict). projector-liou already passes `frozen`
in its perforated-window and edge-shift loops.

## Scene-editing settings (`RF.SolverHooks`, optional)

A solver whose settings edit the *host scene* (for example `scene.source`) cannot do it in `solve`: that only returns surfaces. Register a hook instead:
**`RF.SolverHooks[id] = { prepareScene(scene, settings, setKeys) {…} }`**. The host calls it through **`RF.Solvers.prepareScene(id, scene, settings, setKeys)`**
(returns false when there is no hook) before a solve: `flux.js solve` does so with the keys given by `--set`, and the page does so
(`C.actions.prepareSolverScene`) when a setting changes. The hook must live in a `js/` file that `index.html`, `tests/load.js` and `js/solver-env.js` load, NOT in the solver file:
the page runs solvers in a worker and only holds a proxy for them on the main thread. Throw to refuse a combination. Solvers without a hook are unaffected.
Bundled example: `js/sealed-beam-source.js` for `sealed-beam-v2`.

## Parallel tasks (`tools.pool`, optional)

A solver whose work contains **independent trials** (a tuner's candidates for one knob, the finalists of a search) can let the host run them on
several worker threads. Declare the trial as a pure function next to `solve`, and ask for a batch:

```js
RF.Solvers.register({ id: 'my-auto', ...,
  tasks: { candidate(input, arg, ctx) { const out = design(input, arg.over); return { out, tr: ctx.trace(out.surfaces, { rays: arg.rays, seed: arg.seed }) }; } },
  async solve(input, settings, tools) {
    const run = tools.pool ? (args) => tools.pool.map('candidate', args)                       // results in the order of args
                           : async (args) => args.map((a) => this.tasks.candidate(input, a, { trace: tools.trace }));
    const results = await run(overs.map((over) => ({ over, rays: 400000, seed: input.seed })));
```

- `tools.pool` exists when *Simulation → Advanced → Solver threads* is above 0 (and the solver declares `tasks`); `tools.pool.size` says how many. **Default: the smaller of 4 and (cores − 2)** when the user never chose (0 when that is under 2); an explicit *off* stays off. Measured gain: spec-hl-v3 2.9x, mosaic 2x, dish-fit 1.5x, flat past 4 threads (`tests/bench/solver-par.js --pool N` in Node; the CLI's `--threads N` is opt-in, default 0, so scripts stay serial unless asked).
  Without it the solver runs the same tasks itself, so one code path serves both. A task gets a **copy** of `input`, the argument, and `ctx.trace` (the host's
  `tools.trace`); it must return plain data (structured-cloneable) and may not depend on anything but those, or on the clock.
- **Same answer for any number of threads**: `map` returns the results in argument order, whichever worker finished first, and a task sees the same input and
  argument everywhere. The solver must pick its batch before running it (not from the results of the same batch). Tested for dish-fit-auto, opus-mosaic-auto and
  spec-hl-v3 with 0, 1, 2, 3, 4 workers (identical output: `tests/solver-rollout.js`, `tests/regress/W3c-solver-rollout.js`).
- Solvers that declare `tasks` today: dish-fit-auto, opus-mosaic-auto, spec-hl-v3. Looked at and left serial: sealed-beam-v1/v2 (a (1+1) search: each candidate depends on the
  last accepted one), sqm-hl* (the polish is Gauss-Seidel over units, each trial microseconds; the shaping candidates and shell ranking are independent but clock-governed and share
  one mutable problem object), projector-v2/v3, projector-liou, tir-array-v2 (a few long sequential calibration rounds or 2-3 finalist traces), lab-auto and the benchmark-group
  solvers (kept as submitted).
- Not for time-governed searches: a solver that stops by the clock (`Date.now()`) is not deterministic anyway; parallelism only moves where it stops.
- The ray budget counts the rays of pooled tasks. Workers start on the first `map` and end with the solve (or when it is stopped).
- Previews: call `tools.preview` yourself from the results (workers cannot).
- In Node (`tools/pool-worker-node.js`) the harnesses `tests/bench/solver-par.js --pool N` and the CLI offer the same pool.

## Watching a solve (`tools.preview`, optional)

An iterating solver can let the user watch it work: call **`tools.preview(surfaces, info)`** whenever it has a
candidate worth seeing (each candidate a tuner tries, each calibration / balance round, the result of a search phase).
The app draws it in the Scene and Optics views (tinted, badged `PREVIEW · <label>`) and, if you pass a grid, on the
Result map, until your real result arrives and replaces it. If the solve never finishes (the time limit — 2 min by default, the user can raise it — a crash,
an error, the user's Stop), the last preview stays on screen marked *not applied*, with a **Use last candidate**
button that runs it through the same checks as a result (envelope, LED clearance, facet budget, `needs.bounces`).

- `surfaces`: the candidate's geometry, as you would return it. It is copied when sent, not at the call (a dropped
  call costs nothing), so if you mutate those same objects in place afterwards the preview may show the newer state.
- `info` (all optional): `label` ('round 3/4', 'candidate 5/12'; ≤ 60 chars), `note` (one line), `needs: { bounces }`
  (as in the output: honoured if the candidate is applied), and either `trace` (a `tools.trace` result: the app takes
  its `grid`/`res` and a summary of `fidelity` / `spec` counts, e.g. "2 fails · 5 unsure") or `grid` + `res` yourself.
- **Display only.** It returns nothing, never throws, and must not change what you compute: a solver that calls it
  and one that doesn't return identical output. Don't trace *for* a preview: pass what you already have (geometry
  alone is fine). **The app traces geometry-only previews itself** (200k rays, in its own worker, outside your budget;
  the user can turn it off), so the Result map and Spec mode's far field show them too. Pass `trace` when you already
  have one: the app then uses yours and traces nothing.
- **Throttled by the host** (≤ 4 per second; intermediate calls are dropped, the latest is always delivered before your
  result), so calling it per iteration is fine. The cost: one structured copy of the surfaces (+ one grid) per preview actually sent.
- Headless hosts (`tools/run-solver.js`, the benches) and the built-in synchronous path make it a no-op. Older
  hosts may lack it: call it as `if (tools.preview) tools.preview(…)`.

## What the app checks and scores (not you)

Placed / unplaced counts, every surface inside the envelope and outside the LED clearance (measured on
the real surface), well-formed intent. Then a trace: delivered light, beam coverage, uniformity U₀,
delivered ÷ intended, peak cd ± noise, % of the brightness ceiling (design and envelope), throw, blocked
and shadowed light. Runtime scaling vs facet budget (`--scaling`, a log-log slope; < 2 = sub-quadratic).

Two layers: a **solver** never changes its own settings; a **tuner** (separate) picks settings for a goal.
