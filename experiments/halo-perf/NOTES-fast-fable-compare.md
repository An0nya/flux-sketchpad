# Fast & Fable vs flux drive view: render tricks compared (11-30, exploring mode)

Source: compo.tv/w/fast-fable v10 (single 747 KB HTML, LZMA-packed; read decoded from the page's DOM, nothing run locally).
No license seen on the page: borrow ideas, not code. Everything here is OBSERVED in source unless marked; no timings taken.

## What they do
- **Meshes, rasterised.** A Web Worker builds every model (trees, signs, lamps, buildings, bridges) as triangle buffers
  (pos/nrm/col/mat/uv/idx) and transfers them. World streams in chunks around the car (keep/drop windows ~450-1400 m).
- **Surface detail is procedural in the fragment shader**, not textures: value noise at 3 scales, the finest faded out by
  distance (`lod=smoothstep(110,12,dist)`). One texture atlas for signs; one sky panorama.
- **Wet = material tweak**: `wet = rain * (.35 + .65 * facingUp)`, lowers roughness, darkens albedo. Rain beads/rings are hashed
  cells in-shader, close range only.
- **Reflections**: screen-space reflections (SSR, re-uses what's already on screen) + the sky panorama sampled at a mip level
  set by roughness. Not a per-light reflection loop.
- **Lamps: at most 8 per pixel**, 120 m cutoff (`d2>14400 continue`), chosen on the CPU per frame. Lamps are line segments,
  with an analytic hood cutoff (no lamp shadow maps). Shadow maps are sun/moon only (2 cascades).
- **Lamp mist = instanced sprites** lit by the same 8 lamps, not full-screen volumes.
- **Tunnels are fake**: shader box test + `cos(u*pi/3)` light pattern every 6 m. No real lights.
- **Skid marks baked live** into a persistent texture (instanced splats, MAX blend, regenerate mipmaps): a working on-the-fly
  bake on WebGL2.
- **Fog** = exp by distance, coloured from the sky panorama. 4 quality presets (shadow size, AO, SSR steps, TAA, motion blur,
  bloom levels, rain count). MRT outputs colour + material + velocity for TAA/motion blur.

## Ours, same questions (halo-perf @ 11-30)
- Ground is a full-screen per-pixel pass. Per ground pixel: up to 64 street lights (`drive-three-shaders.js:320`, no distance
  cutoff, a distribution-table lookup + fog per light), plus up to 64 reflection sources (:326, sheen on), plus up to 64
  traffic lamps (:459/:465).
- Objects (trees etc.) are analytic shapes ray-traced per pixel inside instanced boxes (`drive-three-objects.js`), with
  8-view baked tree cards (impostors) already in place for distance. So handoff item 6 (billboards) partly exists.
- No env map / sky-mip reflections; sheen reflects the point-source list only.

## Candidates (THEORY, unmeasured)
1. Nearest-N lamps + distance cutoff on the ground loop (option, default off). Cheapest test of the lamp-loop hypothesis;
   check photometric error vs full 64 at road points 50-150 m out.
2. Same cap for the reflection loop; or sky/env mip lookup for rough-wet reflection.
3. Procedural road micro-detail with distance fade: unlit albedo/roughness only, does not touch lighting cost.
4. Fake tunnel/backdrop lighting is fine for scenery that isn't the measured beam.
5. Their live skid-mark bake = proof of the lightmap pattern (handoff item 1).
Open: is our cost the light loops or the per-pixel object tracing? Needs phone gpuStages.

## Meshes vs traced objects (11-30, INFERRED)
- Lighting is unaffected: shade() takes point + normal + material; car glTF meshes already use it.
- Traced objects (and the car meshes) write gl_FragDepth, which disables early depth rejection: every overlapping
  object in the forest shades in full even where hidden. Meshes with vertex depth get early-z (precedent: pass `depthZ`).
- Costs: faceted silhouettes and highlights up close; per-kind mesh generators; LOD (tree cards already cover far).
- Shadows: traffic shadow maps already rasterise proxies, so meshes slot in.
- Test first: object-stage vs ground-stage growth on the phone at the t-junction state.

## Tree Mesh Bench results (11-30, OBSERVED on Mac M4 via headless Chromium/ANGLE Metal; phone not run yet)
Bench: https://claude.ai/artifact/5wkpL6RL3uqqVvjAzs6G3p (lighting = port of drive shade(): lampRoadF, fogT, wetGGX,
headlamp intensity() + GGX; lamp table and beam LUT values invented, same sizes). 50 today-recipe trees, 12 lamps, 1920x1080.
Two runs, agree within ~3 %. "Trees" = frame minus ground-only frame.
| version | trees, lamps on | frame, lamps off |
| traced (today) | 3.96 / 4.05 ms | 1.07 ms |
| traced, skip lighting behind front | 4.37 / 4.34 ms | 1.55 ms |
| mesh, solid leaves (118k tris) | 0.29 / 0.32 ms | 0.16 ms |
| mesh, leaf holes via discard | 2.13 / 2.09 ms | 0.55 ms |
| mesh, holes, depth pre-pass | 0.34 / 0.30 ms | 0.40 ms |
- Debug render confirms the traced skip fires on most crown pixels (hidden layers), yet saves nothing. INFERRED: lockstep
  pixel groups (branch divergence); speckled holes put a front pixel in nearly every group.
- Discard (leaf holes) costs meshes ~7x: it stops the chip rejecting hidden pixels early. A depth pre-pass gets it back.

### Why the drive used traced shapes (from git history, 11-30; the motive is INFERRED, the dates are OBSERVED)
- 10-07 `e323553`: the Drive starts as a pure-JS CPU renderer (`drive.js`, per-pixel, energy-exact, analytic anti-aliasing).
  A CPU renderer has no rasteriser, so objects are shapes it can intersect with a formula.
- 10-15 `54d4249`: the GPU renderer ports "our photometry in GLSL with CPU fallback"; `09b3b9e` detailed models must work
  "on CPU+GPU" (SDF people/deer, SDF near tree). Cars became GPU-only glTF meshes. STANDARDS rule: every object has two bodies.
- 11-29: CPU renderer demoted to a static compatibility image; tests compare GPU pixels to refs. The parity constraint
  that forced shapes is gone.

### Phone runs (11-30, OBSERVED, Anya's iPhone 18 Pro Max, mostly cold; browser reports only "Apple GPU")
2532x1170, 200 trees, 32 lamps. Rows repeated across both runs agree within ~1.5 %.
| version | trees only, 2,368 tris/tree (474k) | trees only, 35,968 tris/tree (7.2M) |
| traced (today) | 42.98 ms | 42.38 ms |
| traced, skip behind front | 19.68 ms | 19.57 ms |
| mesh, solid | 2.06 ms | 16.95 ms |
| mesh, holes (discard) | 14.24 ms | 38.58 ms |
| mesh, holes, depth first | 1.61 ms | 14.57 ms |
- Phone: meshes at sane detail ~27x cheaper than traced. Lighting is 88-89 % of the traced cost.
- Unlike the Mac, the traced skip-behind-front halves the cost on the phone, so the lockstep explanation is device-dependent.
- 15x more triangles made solid meshes ~8x slower, and lamps-on cost grew too (1.8 -> 11.7 ms). INFERRED: sub-pixel
  triangles; the GPU shades 2x2 pixel blocks, so tiny triangles light many pixels for nothing. Needs distance LOD.

### iPhone 12 Pro Max (11-30, OBSERVED, same settings: 2532x1170, 200 trees, 32 lamps)
| version | trees only, 474k tris | trees only, 7.2M tris |
| ground-only frame | 4.44 ms | 4.00 ms |
| traced (today) | 209.6 ms | 191.5 ms |
| traced, skip behind front | 87.2 ms | 87.0 ms |
| mesh, solid | 12.1 ms | 79.0 ms |
| mesh, holes (discard) | 68.9 ms | 156.0 ms |
| mesh, holes, depth first | 9.2 ms | 60.3 ms |
- Run-to-run spread on repeated rows up to ~9 % here (traced 210 vs 192), not the ~5 % the page claims.
- ~5x slower than the 18 Pro Max across the board; the mesh/traced ratio holds (~23x at sane detail).
- Geometry alone (lamps off, solid mesh): 1.55 ms at 0.47M tris, 14 ms at 7.2M, ~2 ms per million triangles plus
  extra lighting from tiny triangles. INFERRED budget: well under 1M triangles on screen for the 12 Pro Max, with LOD.

### In-app prototype (11-30): branch `proto/mesh-trees` @ 0d645d1, worktree ~/Projects/flux-mesh-trees (not pushed)
- Options `meshTrees` (bool) + `meshTreeRate` (forest tree multiplier 1-8, traced or mesh). New `js/drive-three-treemesh.js`;
  hook after `obs=detailed` in drive-three-objects.js. Off = pixel-identical on the forest t-junction state (OBSERVED, 0 px).
- Mac, headless Chromium, real M4 GPU, BUT the drive canvas was only 367x367 (OBSERVED), timeFrame 20 renders, objects stage:
  with undergrowth: traced 13.4 / mesh 13.8 ms (1x); 19.1 / 21.4 (4x). Undergrowth off: 9.5 / 8.5 (1x); 17.6 / 13.8 (4x).
  At this tiny size per-object work dominates, not pixel shading, so this under-tests the mesh win. INFERRED. Phone runs pending.
- Fairness: with meshTrees on, trees stop casting traffic shadows (casters come from traced groups). Still-pose timing keeps
  maps cached, so it doesn't skew timeFrame; it would skew played frames with traffic.
- The forest state already has `shadeOnce: true` (traced objects get a depth pre-pass in-app).
- Not yet tested: traced + deferred lighting (trace to a G-buffer, light once full-screen); triangle-count scaling (detail
  select); the phone.
