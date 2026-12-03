# Handoff: mesh trees (11-30)

Branch `proto/mesh-trees` (pushed), worktree `~/Projects/flux-mesh-trees`, off `halo-perf` @ 5986371. Prototype commit 0d645d1.
Mode: **exploring**. Labels: OBSERVED = measured or seen, INFERRED = reasoned from data, THEORY = untested.

## Where we are
- Step 1 (evidence) DONE: a standalone bench says triangle meshes beat traced shapes by ~23x on both phones.
- Step 2 (in-app prototype) BUILT, Mac-checked, **waiting on Anya's phone runs**.
- Step 3 (decide + plan the real conversion) NOT STARTED. It is infrastructure: walk Anya through it, plan-lite, pseudocode first.

## Links
- Prototype, pinned to the commit: https://raw.githack.com/An0nya/flux-sketchpad/0d645d1a4852caaada4d90c34efa1842914a7f8a/index.html
- Prototype, branch tip (githack may cache): https://raw.githack.com/An0nya/flux-sketchpad/proto/mesh-trees/index.html
- Tree Mesh Bench artifact: https://claude.ai/artifact/5wkpL6RL3uqqVvjAzs6G3p (source copy: `tree-mesh-bench.html` here)
- Tree Cost Lab (earlier, look prototyping): https://claude.ai/artifact/KCoB4SfGXGSeTWBuBiDEWZ
- Fast & Fable (the demo that started this): https://compo.tv/w/fast-fable
- Full notes with every table: `NOTES-fast-fable-compare.md` here (a copy; the original is untracked in `~/Projects/flux-hdr-spike`).

## Why the drive used traced shapes (OBSERVED from git; motive INFERRED)
The Drive began 10-07 as a pure-JS CPU renderer (`drive.js`); CPUs have no rasteriser, so objects were formula shapes. The GPU port
(10-15) mirrored it and the standards required every object on CPU+GPU. On 11-29 Anya demoted the CPU path to a static image, so
that constraint is gone. "Meshes are harder to light" was not true: lighting is per pixel and identical either way.

## Bench results (OBSERVED; 200 trees, 32 lamps, 2532x1170, ports the drive's shade())
| trees only, ms | 18 Pro Max | 12 Pro Max |
|---|---|---|
| traced (today) | 43 | 210 |
| traced, skip lighting behind front | 20 | 87 |
| mesh solid, 474k tris | 2.1 | 12.1 |
| mesh with leaf holes (discard) | 14.2 | 68.9 |
| mesh with holes, depth drawn first | 1.6 | 9.2 |
| mesh solid, 7.2M tris | 17 | 79 |
Lessons: traced cost is lighting hidden layers (88-89 % lamp share). Shader `discard` (leaf holes) kills early hidden-pixel
rejection; a depth pre-pass fixes it. Triangles have a budget on the 12 Pro Max (~2 ms per million plus extra shading from sub-pixel
triangles; INFERRED budget well under 1M on screen, needs distance LOD). Mac M4 numbers are in the notes.

## The prototype (what 0d645d1 does)
- `meshTrees` (bool, default off): near trees (fade < .5) draw as one instanced mesh, `js/drive-three-treemesh.js`. The mesh is the natural
  broadleaf variant 0 tessellated (cones -> 10-sided tubes, ellipsoids -> 320-triangle spheres), ~3k triangles. Vertex shader writes depth =
  distance/5000 (the pass ribbon's depthZ pattern); fragment shader has no gl_FragDepth and no discard. Lit by the same `shade()`.
- Hook: after `obs=detailed` in `drive-three-objects.js` (drops traced 'analytic-tree' pieces, collects roots, hard-cuts tree cards at fade .5).
- `meshTreeRate` (1-8, default 1): multiplies the forest roadside tree count (`SCENERY.forest.roadside.treeRate`), traced or mesh. The
  "scenery density" slider does NOT add forest trees (only verge plants above 3), which is why this exists.
- Registry (end), frozen-defaults test, cache-key recipe (`drv: meshTreeRate` in animScene) and coverage test updated; both node tests pass.
- Off = pixel-identical on `tests/states/state-forest-tjunction.json` (OBSERVED: 0 changed pixels).
- Limits: one shape for every tree (conifers too), solid leaves, no crown shading / translucency, no traffic-shadow casters (casters come
  from traced groups; CORRECTION 12-01: traffic shadow maps exist only on the mountain pass (drive-three.js smOn: p.touge), so forest trees cast none
  today either; matters only when trees on the pass go mesh), not on the pass, near trees capped by `treeNear` (128).

## Mac in-app timing (OBSERVED, but under-tests the mesh: drive canvas was 367x367 headless)
Objects stage, traced -> mesh: with undergrowth 13.4 -> 13.8 (1x), 19.1 -> 21.4 (4x); undergrowth off 9.5 -> 8.5 (1x), 17.6 -> 13.8 (4x).
INFERRED why small: at 367 px per-object work dominates, not pixel shading; far cards (553 at 4x) are still traced; the state has
`shadeOnce: true`. Scripts: scratchpad `meshtree-check.cjs` / `meshtree-time.cjs` (timeFrame(24, 4, {real: 0}), read `V.timeRun.ring`).

## Mesh A/B benchmark (12-01, commit 6194f30)
Button "mesh trees A/B" (Timings panel; `RF.DriveBench.meshAB`, js/drive-bench.js). Forest save + bench PROFILE (sim 640 wide) + MESH_AB_FIX:
traffic off entirely (Anya: no oncoming headlamps), haze/scatter/glare/wet/people/animals/signs/posts/undergrowth/grass off, traffic shadows off
(mesh casts none), natural trees, shadeOnce on, treeNear lifted (9999, off-enum) so treeDist decides. Timedemo; grid density 1/2/4/8 x
treeDist 140/60/30; per cell traced, mesh, mesh, traced; traced cells slower than 400 ms/frame skipped; heat check at the end.
Read: `node tools/mesh-ab-read.js <file>`.
Mac M4 run (OBSERVED, headless, canvas 652x367, 94 s): flat ~11 ms up to 4x (something else is the floor); 4x/140 m mesh -14 %;
8x/140 m 23.4 -> 15.4 ms (-34 %, objects stage 27.5 -> 17.0, 654 near trees, 1.9M mesh triangles); at 30 m mesh is a wash (+-4 %).
1.9M triangles is past the INFERRED 12 Pro Max budget: watch for mesh losing at 8x/140 m there.

iPhone 18 Pro Max run (OBSERVED, 12-01, sim 880x494 -- NOT the Mac's 652x367; 201 s; files in bench/):
| density | traced ms (140/60/30 m) | mesh ms (140/60/30 m) | mesh vs traced |
|---|---|---|---|
| 1x | 11.6 / 11.8 / 11.9 | 10.5 / 11.9 / 11.5 | -10..+1 % (floor ~11 ms) |
| 2x | 13.8 / 13.2 / 22.4* | 12.8 / 12.8 / 19.9 | -3..-11 % |
| 4x | 50.8 / 47.9 / 49.2 | 28.5 / 27.1 / 28.4 | -42..-44 % |
| 8x | 90.6 / 89.8 / 85.8 | 38.3 / 41.7 / 47.4 | -45..-58 % |
*2x/30 m: the phone throttled mid-cell (traced 16.6 then 28.2); heat drift over the run x1.65. Other ABBA pairs agree within ~1 %.
- 1.93M mesh triangles (8x/140 m) is fine on the 18 Pro Max.
- INFERRED: far tree cards are now the cost. At 8x, mesh gets SLOWER as the 3D distance shrinks (38 -> 47 ms) because trees move from
  mesh to cards (647 mesh + 693 cards vs 95 mesh + 1247 cards). Traced barely changes with distance either: a card costs about what a traced
  tree does. The cards are traced impostors; they are the next conversion candidate.
- INFERRED: the real-frame saving is bigger than the objects-stage saving (4x/140 m: -22 ms real, -8 ms objects stage). Likely CPU-side
  per-piece work (each traced tree is ~a dozen pieces to build and upload each frame); not measured.

## Step 3 plan, agreed with Anya 12-01 (build in this order, each a new option default off, each an A/B axis)
1. Far trees: option `meshFar` 'traced' (today) | 'card' (2-triangle quad, baked 8-view picture, alpha cut) | 'lowmesh' (~300-tri broadleaf).
   A/B at density 4x and 8x.
2. Leaf holes (Anya wants them) on near mesh trees and flat cards: hashed cut-outs in leaf clumps + depth drawn first (depth-only pass, then
   colour with depth EQUAL). A/B holes off/on.
3. Undergrowth as meshes (Anya 12-01): bushes / ferns / grass tufts (D.Models.undergrowth) as instanced meshes, like the trees.
4. Shadow maps for street lamps (nearest N, start 4, downward spot maps) AND oncoming headlamps (mainly the pass: mesh trees must draw into the
   existing traffic maps, drive-three-shadowmaps.js SM1b casters). NOT our own lamps (Anya: doesn't matter). Read by road AND trees, so trees
   shadow each other (Anya: "interesting for sure"); replaces the faked crown shading when on.
5. One 18 Pro Max run of everything (12 Pro Max is out of Anya's hands for now).
Skipped for now: species/variety meshes (all trees draw the one broadleaf).
Grid too long for one run: split into (far x holes) and (shadows).

### Step 3.1 far trees: BUILT (a0b29d2), Mac-checked, waiting on the 18 Pro Max "far trees A/B" run
- `meshFar` card = quad per natural far tree (cardPool in drive-three-treemesh.js, the traced card's texels, tint + AO); lowmesh = the broadleaf at
  sphere level 0, 6-sided limbs (240 tris). Hook: natural impostors past fade .5 go to meshFarList (drive-three-objects.js); impostor gains treeYaw.
- Look (OBSERVED, screenshots): card ~ identical to traced; lowmesh all broadleaf, crowns dark away from lamps, trunks brighter (no crown shading).
- Mac far A/B (OBSERVED, 652x367): real frames floor-bound; objects stage at 30 m: 4x traced 12.5 / mesh 12.6 / card 6.5 / lowmesh 9.2;
  8x 21.0 / 17.8 / 10.3 / 11.7. File bench/flux-far-ab-mac-m4-2026-12-01.json.
- 18 Pro Max far A/B (OBSERVED, 12-02, sim 880x494, 112 s, bench/flux-far-ab-18promax-2026-12-02.json), real frame ms:
  | cell | traced | mesh | mesh + card | mesh + lowmesh |
  |---|---|---|---|---|
  | 4x/140 | 19.0 | 12.2 | 12.2 | 12.0 |
  | 4x/30 | 16.9 | 11.7 | 11.1 | 11.3 |
  | 8x/140 (cool half only*) | 34.3 | 16.8 | 15.5 | 15.0 |
  | 8x/30 (hot, stable pairs) | 86.5 | 48.3 | **18.0** | 21.3 |
  *the phone stepped into throttle at ~45 s mid-cell (traced 34 -> 91); second-half runs are not comparable. Reader now flags runs >15 % apart.
- Card wins: at 8x/30 far cards take mesh from 48 to 18 ms (-63 %), lowmesh 21; elsewhere at the ~11-12 ms floor. Card also looks right; lowmesh doesn't.
  DECISION candidate: far trees = card; drop lowmesh.
- OBSERVED: the phone has two speeds about 2.5x apart (first traced 19.6, final heat check 48.3). The 12-01 mesh A/B ran mostly hot (its 4x traced ~50
  = this run's hot 48): percentages in it are valid within-cell, absolutes are the hot state.

### Step 3.2 leaf holes: BUILT (12-02), Mac-checked, waiting on the 18 Pro Max "leaf holes A/B" run
- Option `meshHoles` 'off' | 'prepass' | 'discard' (drive-three-treemesh.js). Holes fixed on the leaf (Anya's pick): 2-octave 3D value noise in the tree's
  own frame (cards: the card's own metres), cut where < 0.40, leaves only. prepass = depth-only twin mesh (renderOrder -1, colorWrite off, cut-outs) then
  the colour mesh with depth EQUAL, no discard (cards also drop their alpha discard). discard = colour pass cuts its own holes (the slow way, for comparison).
- `invariant gl_Position` in both vertex shaders so EQUAL matches. Depth-only fragments carry the unused lighting prefix: drive-three.js shading() patches
  every scene ShaderMaterial and throws 'P2 shared shading prefix changed' otherwise (that fallback bit once).
- OBSERVED: prepass and discard give identical pixels (EQUAL is exact). Look (daylight shot): branches show through crowns; holes reveal the bright inside
  faces of the leaf clumps. At night the crowns are near black, so holes barely show (0.25 % pixels changed at the default exposure).
- Mac holes A/B (OBSERVED, 652x367, floor-bound): all three within ~1 ms of each other in every cell. File bench/flux-holes-ab-mac-m4-2026-12-02.json.
  Button "leaf holes A/B" (`RF.DriveBench.HOLES_AB`): mesh + card vs holes depth-first vs holes discard, density 4/8 x 140/30 m.
- 18 Pro Max holes A/B (OBSERVED, 12-02, 49 s, no stepped runs, bench/flux-holes-ab-18promax-2026-12-02.json), real ms none / depth first / discard:
  4x/140 12.0 / 11.8 / 12.2 · 4x/30 11.4 / 10.9 / 11.9 · 8x/140 15.2 / 15.4 / 15.4 · 8x/30 15.0 / 14.6 / 15.1.
  Holes are free on this phone. Depth-first cuts the objects stage at 30 m (4x 8.5 -> 5.7, 8x 10.4 -> 8.3) but frames sit on a floor (~11 ms at 4x,
  ~15 at 8x) that tree pixels don't set. INFERRED: the floor is per-tree CPU/upload work or other stages; not measured. DECISION candidate: holes = prepass.
- Next: step 3.3 undergrowth as meshes (after detailed trees, below).

### Plan change 12-02 (Anya): detailed trees inserted before undergrowth
Samples page (artifact https://claude.ai/artifact/7Ydq2cJ5RBooontCKZ9F1C, source in the session scratchpad only): real-blade grass tuft (105 tris),
fern with real leaflets (448), single-leaf-card bush (620), cluster-card bush + dark core (338; Anya: good distance bushes), ez-tree presets.
Anya likes the high-detail ones; trees should be branches + leaf cards with an LOD chain (full near, middle + core, flat card far). Undergrowth
real fronds still wanted (Anya picked real fronds over carved funnels).

### Step 3.2b detailed trees: BUILT (12-02), Mac-checked, waiting on the 18 Pro Max "detailed trees A/B" run
- `tools/bake-eztree.js` (rerun to change species / levels; needs network once): ez-tree 1.1.0 (MIT) in headless Chromium -> `js/drive-tree-data.js`
  (1.7 MB, generated, imported only when meshDetail is on). Oak Medium (broadleaf) and Pine Medium (conifer), full + mid (half the leaf cards,
  single not crossed, half the branch sides/segments). Full oak 13.8k tris, mid 4.9k; full pine 19.9k, mid 4.8k. z up, 9 m, leaf normals bent from the crown centre.
- Option `meshDetail` 'off' | 'lod' (full within 20 m, mid beyond) | 'full'. drive-three-treemesh.js detailPool: bark + leaf InstancedMeshes sharing
  matrices, leaf depth twin (cut-out by the leaf picture's alpha, depth first, EQUAL). Colour = shade() x picture / picture average. Each tree turned by a
  hash of its position. Gotcha: three already declares `uv` in ShaderMaterial vertex shaders (redeclaring kills the GPU renderer).
- Look (OBSERVED, 2x density screenshots): real oaks with branches and leaf cards; at night the lamp picks out individual crowns. Pines not checked closely.
- Mac A/B (OBSERVED, 652x367, floor-bound ~11 ms): objects stage today / lod / full: 1x/140 5.2 / 6.2 / 9.4 · 4x/140 9.7 / 12.7 / 17.4 (4.9M tris full)
  · 4x/60 7.8 / 9.7 / 13.2. File bench/flux-detail-ab-mac-m4-2026-12-02.json. Button "detailed trees A/B" (DETAIL_AB: density 1/4 x 140/60 m).
- 18 Pro Max detailed A/B (OBSERVED, 12-02, 42 s, no stepped runs, bench/flux-detail-ab-18promax-2026-12-02.json), real ms today / lod / full:
  1x/140 9.4 / 9.7 / 9.6 · 1x/60 8.9 / 9.0 / 9.2 · 4x/140 11.5 / 11.4 / **22.3** (4.9M tris) · 4x/60 11.0 / 11.5 / 11.8 (1.7M tris).
  lod is free on this phone (1.7M tris at 4x/140, floor-bound). Full detail is free up to ~1.7M tris; 4.9M costs +11 ms. INFERRED: roughly 3-4 ms per
  million triangles past ~2M; the 20 m full-detail radius could grow. Not tested: 12 Pro Max (expected to hit the budget much sooner).
- Option `meshDetailNear` (bb76b6c, Anya: "parametrize it"): full-detail radius slider 0-140 m, default 20. Also sets the bush split for meshUnder.
- Not done: wind sway (ez-tree's own shader), ash/aspen variety, conifer tint, a dark core for the mid level, middle detail for far.

## Next (STALE: early 12-02, superseded by the Backlog at the end)
1. Anya: on each phone, load the t-junction state, Debug timings + GPU stages on, "Time this frame" with mesh trees off/on at forest tree
   density 1x and 4x (optionally undergrowth off). Compare the **objects** stage.
2. If objects stays flat on the phone: profile what the objects stage spends on besides near trees (far cards, undergrowth, SDF actors,
   mask passes, shadeOnce pre-pass) before blaming meshes.
3. If it drops: plan the real conversion. Open decisions for Anya: scope (trees first, then undergrowth; people/deer need skinning),
   leaves (depth pre-pass + holes vs solid clumps), mesh source (generated in code vs CC0 assets), per-species meshes, distance LOD,
   shadow casters, card cross-fade.
4. Not tested: traced + deferred lighting (trace to a G-buffer, light once full-screen) as the alternative to meshes.

## House rules that bit or matter here
- New options at the END of `js/options-registry.js` and in `tests/options-registry.js` FROZEN list; off byte-identical.
- GPU work through `GPU_LOCK_WHO=... node tools/gpu-lock.js run "<label>" -- <cmd>`. Serve: `python3 tests/serve.py <port>`.
- Another session works in `~/Projects/flux-hdr-spike` (halo-perf): don't edit or commit there. Never `commit -a`.
- The Browser pane is not signed in to claude.ai (can't open artifacts there); headless Chromium with `--use-angle=metal` gets the real M4.

### Step 3.3 undergrowth as meshes: BUILT (12-02), Mac-checked, waiting on the 18 Pro Max "undergrowth A/B" run
- Option `meshUnder` (bool, needs meshTrees + undergrowth). js/drive-three-undermesh.js: geometry generated once from the samples page code, 3 variants per
  kind: grass tuft (15 blades, 105 tris), fern (7 fronds, real leaflets, 448), bush single-leaf cards (280 cards on twigs, ~620) within meshDetailNear,
  cluster bush (104 twig cards + dark core, ~338) beyond (Anya's default). Leaf pictures drawn on a canvas at startup; leaf cards depth first.
- Hook: in the meshTrees loop, pieces with ob.under (not cards) are dropped; the first piece of each plant (ob.plant) gives kind, size, place, yaw, tint.
  Undergrowth cards (underCards) stay traced; with underCards on, the cross-fade band may double-draw (not handled).
- Look (OBSERVED, 1x/60 m screenshots): 932 plants (410 tufts, 205 ferns, 317 bushes, 308 of them cored) replace 1430 traced pieces, 245k tris.
  Mesh bushes read looser and leafier than the traced round blobs; tufts show real blades. At night lamp-lit plants look leafy.
- Mac A/B (OBSERVED, floor-bound): real ms traced / mesh 1x 11.3 / 10.9 · 4x 11.6 / 11.4; objects stage 7.1 / 6.2 · 11.4 / 11.8. File bench/flux-under-ab-mac-m4-2026-12-02.json.
  Button "undergrowth A/B" (UNDER_AB; meshAB now takes cfg.fix to override MESH_AB_FIX: undergrowth + spread on).
- 18 Pro Max undergrowth A/B (OBSERVED, 12-02, 19 s, bench/flux-under-ab-18promax-2026-12-02.json), real ms traced / mesh: 1x 13.5 / 12.9 · 4x 15.3 / 14.6
  (mesh ~5 % faster while drawing 245k triangles of real blades and leaves). Objects stage about equal.
- OBSERVED, unexplained: the 'crest map' stage is 3.4-4.3 ms in this run (both arms) vs ~0.5-1.3 ms in every earlier run. The difference is undergrowth +
  spread on. Not investigated; may be CPU-side undergrowth building landing in that timer.

### Step 3.4 street lamp shadow maps: BUILT (12-02), Mac-checked, waiting on the 18 Pro Max "lamp shadows A/B" run
Agreed with Anya 12-02: casters = mesh trees + mesh plants only (traced things receive, don't cast); pass headlamps deferred (needs mesh trees on the pass);
middle-detail trees in the maps; 512 maps (she rarely uses 2048).
- Option `lampShadows` 'off' | '2' | '4' | '8' (flat frames, meshTrees on). js/drive-three-lampsm.js: one 512^2 map per lamp (nearest to a point 15 m ahead,
  heads above 3 m), looking straight down, half angle 70 deg; maps stacked in one R32F target, colour = distance / 100 m, depth keeps nearest. Casters: pools'
  own instance matrices with middle-detail geometry (treemesh casters(), undermesh casters(): ferns + bushes, not grass), leaf cards cut by picture;
  instances beyond lamp height x tan + 6 m dropped in the vertex shader.
- Receivers: LAMPSM #ifdef block in drive-three-shaders.js before shade(): lsmLit(i, p, n), 2x2 bilinear PCF, normal offset 0.06 + 1.2 % r, bias
  0.12 + 1.2 % r; multiplies `fl` in the one street-lamp loop. drive-three.js: uniforms lsmTex/lsmOf/lsmL/lsmRes, define synced in shading() (lampSmD),
  maps drawn after an early objectView.update and before the road. Off: define unset, shader text identical after the preprocessor.
- GOTCHA (cost an hour-ish): renderer.autoClear clears the WHOLE target on every render(), so map N wiped maps 0..N-1. Off while drawing maps.
- Look (OBSERVED, night, 1x/60 m): works but subtle in this view: 0.5 % of pixels change. Lamps stand at the roadside with trees behind them, so shadows
  fall on trunks behind trunks, branches and the verge; the road barely changes. Debug read-back: lampState(true).probe.
- Mac A/B (OBSERVED, floor-bound real ~11-12 ms): stage sum off / 2 / 4: 1x 11.1 / 11.7 / 12.3 · 4x 16.6 / 18.5 / 19.7. The objects stage DROPS with maps
  on only because the object update moves into the new 'lamp shadows' timer (bookkeeping, not a saving). File bench/flux-lamp-ab-mac-m4-2026-12-02.json.
- 18 Pro Max lamp shadows A/B (OBSERVED, 12-02, 27 s, bench/flux-lamp-ab-18promax-2026-12-02.json), real ms off / 2 / 4 maps:
  1x 9.6 / 10.2 / 9.9 · 4x 11.9 / 12.2 / 12.3. Shadow maps are near free on this phone (+0.3-0.6 ms, about the run-to-run spread).

### Step 3.5 combined run: preset COMBINED_AB, button "everything A/B" (12-02)
Arms: traced (today) / mesh (step 2: plain mesh trees, traced far cards) / everything (mesh trees + flat far cards + holes depth first + detailed lod +
mesh undergrowth + 4 lamp shadow maps). Undergrowth + spread on for all. Density 1 / 4 / 8 x 3D trees within 140 / 60 m. Heat check at the end.
- Mac combined A/B (OBSERVED, 83 s, drift x1.04, bench/flux-all-ab-mac-m4-2026-12-02.json), real ms traced / mesh / everything:
  1x/140 10.8 / 11.2 / 12.0 · 1x/60 11.4 / 11.2 / 11.4 · 4x/140 14.5 / 11.9 / 11.4 · 4x/60 13.2 / 11.8 / 11.8 · 8x/140 26.3 / 17.7 / 16.8 · 8x/60 21.2 / 17.7 / 15.7.
  Everything on is never slower than plain mesh trees past 1x, while drawing detailed trees, real undergrowth and 4 shadow maps. Waiting on the 18 Pro Max run.
- 18 Pro Max combined A/B (OBSERVED, 12-02, 162 s, drift x1.37, phone on a gel pack; bench/flux-all-ab-18promax-2026-12-02.json), real ms traced / mesh / everything:
  1x/140 13.2 / 12.8 / 12.8 · 1x/60 12.3 / 12.5 / 11.8 · 4x/140 20.8 / 15.3 / 17.9 · 4x/60 33.7* / 28.7 / 27.9 · 8x/140 92.4 / 39.1 / **71.3** · 8x/60 92.9 / 44.1 / 41.7.
  *4x/60: the phone stepped into its hot state mid-cell (traced 19.1 then 48.3); mesh/everything there ran hot (~28 ms) and agree with each other.
  FINDING: everything ties or beats mesh except where many near trees meet the lamp maps: 8x/140 'lamp shadows' stage 35.6 ms (4x/140: 10.4).
  INFERRED cause: every map draws EVERY near tree's caster geometry (634 trees x ~5k tris x 4 maps ~ 12M triangles of vertex work); the per-lamp cull
  in the vertex shader only stops rasterising. Fix: per-map CPU instance lists (only trees within the lamp's footprint, ~20-40 per map).
STEP 3 DONE (6/6). Next candidates: per-lamp caster culling (follows from the finding); then the real-conversion decisions (see Next).

### Lamp-map caster culling (12-02)
- drive-three-lampsm.js: each caster mesh owns its instance buffer; per map the CPU copies in only instances within the lamp footprint + 6 m.
  OBSERVED: pixel-identical shadows (0 px vs before), triangles per map 324k -> 47k (1x/60 m view). Mac 8x/140 lamp stage 8.9 -> 10.1 ms (the Mac was
  never vertex-bound here; the stage is mostly the early object update): the 18 Pro Max must confirm (re-run "everything A/B").
- Anya 12-02: the 12 Pro Max is gone for good; phone budgets are set on the 18 Pro Max. She won't run max detail most of the time.

### Controls (12-02, Anya asked: "no way to set the leafy mesh trees and drive them?")
- Scene tab > Prototype trees group (drive-layout.js row): presets 'trees: today' / 'trees: mesh' / 'trees: everything' (mesh and everything switch on
  natural trees + leafy foliage if off; undergrowth itself stays the user's), the old 'mesh trees' toggle (it existed since 0d645d1 but no layout row
  named it, so it sat in Performance > other), cycling buttons far trees / leaf holes / detailed trees / mesh undergrowth / lamp shadows (labels show the
  value, grey out while mesh trees are off, hidden without the GPU renderer), and the two sliders. Registry controls point at them.
  OBSERVED in headless Chromium: presets set all six options, labels and pressed states follow, nothing unplaced, no console errors.
- 18 Pro Max combined A/B after culling (OBSERVED, 12-02, 147 s, drift x1.62, bench/flux-all-ab-18promax-culled-2026-12-02.json; built at df8e62a),
  real ms traced / mesh / everything: 1x/140 10.9 / 10.2 / 10.5 · 1x/60 10.2 / 10.3 / 9.9 · 4x/140 19.6 / 12.8 / 13.4 · 4x/60 33.4* / 21.5* / 24.7 ·
  8x/140 92.4 / 38.9 / 56.7 · 8x/60 94.5 / 44.1 / 35.3. *heat step inside the cell (traced 18.3 -> 48.4, mesh 14.3 -> 28.6).
  Culling: 8x/140 everything 71.3 -> 56.7 ms, lamp stage 35.6 -> 18.1 ms. Still +18 ms over plain mesh there: at 8x many trees sit under each lamp.
  Next lever if wanted (THEORY): a cheaper shadow-only tree (~1k tris) for the maps, or fewer maps at high density. Anya: max detail is not her usual setting.

### Bug fix 12-02: detailed trees spun while driving (Anya: "spin like possessed demons")
- detailPool turned each tree by a hash of its x, y. The drive moves the world under a fixed eye, so x, y change every frame -> a new random turn every
  frame. drive-models.js line ~113 already warns ("never from its position"). Fix: objects hook passes seed = hash of the tree id (m.id / ob.treeId),
  treemesh spins by seed. Undergrowth was already seeded by plant id. OBSERVED: three daylight frames while driving show the trees steady.
- Also bit: an inline // comment inside a one-line forEach swallowed the rest of the line -> 'missing ) after argument list' -> GPU renderer fell back.

## RESUME HERE (12-02, before compaction)
State: step 3 DONE. Branch proto/mesh-trees @ 792ab98 pushed. Anya: "this looks amazing". Controls: Scene > Prototype trees (presets today/mesh/everything).
Mode: exploring. Phone = 18 Pro Max only (12 Pro Max gone for good).
NEXT (Anya 12-02): migrate mesh trees + undergrowth to the MOUNTAIN PASS scene. Not started; ask before building. Known facts to check first:
- Every prototype is off on the pass: objects hook `tmesh.update(..., !!p.meshTrees && !p.touge, ...)`, lamp shadows `!p.touge`; the pass draws its own
  world (pass.scene, ribbon, town) and its trees are traced proxies that ALSO cast into the oncoming-car traffic maps (drive-three-shadowmaps.js SM1b,
  objectView.casters). Mesh trees must draw into those maps (the deferred 'oncoming headlamp shadows' item).
- Instances are placed at z = 0 (treePool/detailPool/plantPool position.set(x, y, 0)); the pass has terrain height, so trees/plants need their ground z
  (where does the pass store it? ob.z of the root piece, or the ribbon's height map).
- Pass frames use passShader(source) on object materials and a world/car frame swap (p.touge: carFromWorld etc.); check the mesh shaders' world frame there.
Open questions for Anya: same 'everything' set or trees first; pass tree species (conifer-heavy?); traffic-map casters in this step or after.

## Pass migration (12-02, Anya approved)
Order: 1 trees on the pass (classic -> natural -> mesh, holes/detail/far; car-frame vertex, passShader fragments, terrain-depth occlusion, ground z),
look-and-tell; 2 undergrowth on the pass (generator walks the pass route, ground z); 3 mesh trees + plants cast into the oncoming-car traffic maps (SM1b,
pass-only today); 4 lamp shadows on the pass, then phone A/B pass everything vs today.
Decisions: keep the pass's sparse tree layout for now (forest = separate change). Species mix = our own per-scene setting (pass pine-heavy ~70 %), shaped
so the endless cover axis can drive it later. Anya: the endless road (swarm-built) is WIP and quite broken; its goals are right, its implementation is not;
do not build on its code. Note p.touge also covers elevated endless tiles, so pass work lights those up too (not a target to test against).
Step 1 DONE (40f94a9): mesh trees on the pass. Gate: p.touge && p.meshTrees runs the tree chain in drive-three-objects.js (passTrees, gzOf, lz).
Gotcha found: on pass frames passShader tilts every traced object by a basis from ties.x/ties.y (the pass slope in aTie); natural pieces keep their
tint in ties, so pass cards/pieces leaned 35-45 deg. Fix: passShader gives the natural copy (declares treeFx) zero slope. Verified: 0 px off path /
pass today / flat everything vs 11adc1a; all 8 mesh fragment programs carry passDepth on the pass and the flat ground test on flat (shaderSource hook).
Not yet looked at: a frame with trees actually behind a crest (the test is verified by source, not by a picture).
Anya 12-02 on step 1: "these look great"; the pass slopes are probably too steep to support trees like this (later detail, backlog). Step 2 go.
Step 2 DONE: undergrowth on the pass. drive-touge.js builds verge foliage (RF.Drive.vergeFoliage) per 300 m stretch of absolute route distance, seeded by
the stretch index, ids 'side:c<n>_i:lobe', only with meshTrees + undergrowth on. The hook runs D.Models.undergrowth on the pass with opt.groundZ (A.frame ->
A.height); each piece rises to the terrain at its own spot and keeps gz (mesh list z, far undergrowth cards). Undermesh: z placement, flat-ground anchor +
samples (passShader -> terrain test). Verified vs 964c0ed: flat off 0 px, pass today (undergrowth setting on) 0 px, flat everything+mesh undergrowth 4 px
(the ground test clips grass bases at z = 0, expected); 10/10 mesh programs carry passDepth on the pass, the flat test on flat. Pass mesh arm: 476 plants, 118k tris.
Not checked: plants staying put while driving (ids are stretch-seeded, not x/y, so they should).
FPS badge (b83217c, Anya asked): '· 129k tris' = every triangle drawn last frame (three's info counters run for the whole frame: maps, ground, objects, passes).
Step 3 DONE: mesh trees + mesh undergrowth cast into the oncoming-car traffic maps (SM1b). drive-three-objects.js meshMaps(): one InstancedMesh per
caster (tmesh/umesh.casters(), the lamp-map list: mid-detail trees, ferns, bushes) in mapScene, sharing the pool's instance matrices; vertex projects with
omEye/omF/omL/omU/omTan through carFromWorld, drops instances whose base is > 15 m behind the map eye; leaf cut as the lamp maps. Test control
SL_SM_NOMESH leaves them out. GOTCHA: traffic maps are cached by a key (eye, axes, objs.ver, test controls) - a toggle that isn't in the key reuses the old
map; the test nudges SL_SM_OFFMAX to force a redraw. Verified: same paused moment with/without mesh casters differs 2130 px (0.9 %), bush shadows on the
lit verge; pass today with traffic shadows vs 603efcc 0 px. Cost not measured yet (step 4 phone A/B).
Finding (12-02, Anya asked): the oncoming-car shadow maps (road AND objects) are built inside halo.build (drive-three-halo.js ~845) from the halo's chosen
lamps, and drive-three.js only calls the map path when D.haloN(p) > 0 = trafficBeams + traffic halo > 0 + finite visibility (fog). So no fog / halo off =
no car shadows at all, though the beams still light the scene. Coupling by construction (the halo is where cars and beam axes are picked), not physics.
Decoupling = open question for Anya (step 4 or later).
Anya 12-02: decouple car shadow maps from the halo RIGHT AFTER step 4 (she missed it because the pass was bare).
Step 4 (part 1) DONE: lamp shadows on the pass (drive-three.js lsN no longer !p.touge; lampsm render(..., pass) picks lamps by lampStreet on the pass, the
3 m head test on flat). Pass 12300 m: 2 maps, 3393 caster texels, a slope tree's branch shadows in the lamp light. PASS_AB preset + 'pass A/B' button:
mountain.json (meshAB cfg.sample), density 1, 140/60 m, traced/mesh/everything palindrome, traffic + car shadows + halo + fog 800 on (the car maps need the
halo). Mac smoke run (12 frames, not a measurement) completes: bench/pass-ab-mac-smoke-2026-12-02.json. lampMaps reads 0 in rows (pass lamps are two
120 m stretches per 1.6 km lap; counts are one moment), so the A/B mostly times stretches without lamps. Rows don't record car shadow map count.
NEXT: Anya runs pass A/B on the phone; then decouple car shadow maps from the halo.
Pass A/B phone (18 Pro Max, bench/pass-ab-18promax-2026-12-02T19-07.json): heat step at ~30 s (x2.04), last 3 rows in the slow state. Cool rows:
140 m traced 14.1 (15.3, 12.9) / mesh 15.4 / everything 14.9 ms; 60 m first leg traced 12.9 / mesh 14.2 / everything 13.9 (both everything runs).
So everything on the pass ~ +1 ms over today at this spot (observed, single cool leg at 60 m). WEAK test: the timedemo drives only 34.6 m (one spot, no
lamps: lampMaps 0, so the 'lamp shadows' stage is the objects update, see below); 'halo shadow maps' stage ~0-0.06 ms in every arm, car-map activity unknown
(rows don't record map count).
Inference (stage labels): 'crest map' reads 0 exactly when a 'lamp shadows' lap exists, and lamp shadows ~= the old crest map ms. Each lap bills everything
since the previous lap; objectView.update runs early (SM1b / lamp maps) before those laps, so 'crest map' (and now 'lamp shadows') = mostly the objects
update CPU (undergrowth generation etc.). Likely explains the earlier unexplained 'crest map higher with undergrowth'. Not verified by a split lap.

## Car shadows decoupled from the halo (12-02, step 1 of 2: decouple, then trees receive)
- `halo.carMaps(p, world, sm)` (drive-three-halo.js) now makes the traffic shadow maps, lifted out of `build()`; drive-three.js calls it before the halo, gated on `smOn(p) && !airHold` only (no `haloN`). `build()` takes the result (`smPre`). Halo on: same sources, ranking and cap, so the same maps. Halo off: nearest HALO_MAXL (16) lamps.
- Known cost: with the halo on, trafficSources + toCarFrame run twice per frame (CPU). Not measured on its own; `car shadow maps` stage is ~0.2 ms on the Mac smoke.
- Receivers unchanged: the road (SM3) and the halo only. Trees, guardrails and cars don't check the car maps yet (grep of the object/tree shaders, not tested visually). Step 2 adds that.
- Verified (Mac, mountain.json at its pose, fixed frames, baseline = f0b8ca2 worktree): halo on 0 px; shadows off 0 px; halo off with fog and clear air: base 0 car maps, new 3; 1200 / 1721 px change, all darker (0 brighter): verge plants shadow the oncoming car's light on the verge behind them.
- Bench: rows carry `carMaps`; new stages `objects` (the early objectView.update) and `car shadow maps` (the old `halo shadow maps` lap is gone); `startDist` config, PASS_AB starts at 12250 m (3 lamp maps, 2 car maps).
- Stage-label inference CONFIRMED on the Mac (shortened run, 4 stage frames, noise-level timing): `objects` 2.6–6 ms, `lamp shadows` itself 0.33–0.4, `crest map` ~2.4 steady across arms. The old "crest map higher with undergrowth" was the objects update.
- Pass A/B still runs in fog (visibility 800, halo on); it doesn't measure the clear-air case.

## Objects receive car shadows (12-02, step 2 of 2, IN PROGRESS, uncommitted)
- Change: the object traverse in drive-three.js passes `smr = smOn(p) && trafficShadowObjects !== 'off'` to shading(), so object programs get the road's SM3 rewrite (smRoadF per traffic lamp). Test hooks: `smState().objRecv` {lit, flag, took}; `globalThis.SL_SM_NOOBJCAST` (object casters left out of the car maps, objects still receive).
- GOTCHA (cost a 69 % broken frame): these render lines are one long JS statement; a trailing `//` comment inserted mid-line silently comments out the rest (here: the object draw). `node --check` passes. Mid-line comments must be `/* */`. Hit 3 times this session.
- Verified (Mac, mountain.json, fixed 60-step drive to 12572 m, deterministic: repeat = 0 px): shadows off 0 px and trafficShadowObjects off 0 px vs a205342; 50/50 lit object programs took the rewrite; on: 206–268 px change, all darker.
- PROBLEM, likely false shadow: a delineator post's upper face loses its oncoming-car light (box mean 3.87 → 3.10). 3x bias (0.15→0.45 m, SM_NO 1.5→4.5, reverted) restores it (3.83). Reading: self-shadow / grazing-angle failure of the receiver-plane test (smTap intersects the texel ray with the point's tangent plane; unstable when the light is nearly edge-on). The car light is nearly edge-on to that face.
- UNEXPLAINED: the SL_SM_NOOBJCAST run changed 15 % of the frame both ways, including the road far from any object caster. Removing casters should only brighten. Don't trust that switch until understood (maybe the map's depth range or cache key depends on the caster set).
- Not done yet: the positive control (a crest blocking a car's light: tree base vs the verge next to it); cost (receive = up to 4 map reads per oncoming lamp per object fragment; the pass A/B has trafficShadowObjects on in every arm, so it can't see this cost).
- Slope-scaled bias (objects only: smRoadText(s, obj) prepends `#define SM_SLOPE`; road keeps the fixed 0.15 m): bias = 0.15 + K * receiver texel size * tan(light-normal angle, cap 10). Post box mean (step 1 = 3.87, receive K=0 3.10): K=1 3.34, K=3 3.85, K=10 3.87. Chose K=3 (SM_SLOPE_K). Off paths still 0 px; on = darker only (159 px at 12572 m).
- `globalThis.SL_SM_NORECV` (test): objects stop receiving, casters unchanged. Receive-only scan (fixed pose, no drive), darker px / max diff: 11800 143, 12000 637 (max 225), 12150 42, 12450 2, 12700 142, 12900 1517 (max 10), 13100 7. Never brighter.
- 12000 m: a hillside tree's leaf highlights vanish with receive on; the ground band at its base stays lit. Light there is from a farther oncoming car (the near car's beam faces us); the near car's proxy body casts, so it may be real. Could also be leaf-card self-shadow. UNRESOLVED; positive control still missing.
- RECEIVE CHECK (12-02, `experiments/halo-perf/recv-check.cjs`, hook `V.three.smProbe(pts)`): the objects' exact GPU test (smRoadF + SM_SLOPE) at sampled verge/hillside points (s 0..220 m, off -16..20, h 0.3/2.5/6), vs a CPU segment cast lamp -> point against the actual ribbon triangles (the terrain caster); ±0.4 m height jitter that changes the answer = ambiguous, skipped. Points outside the map skipped.
  - 12000 + 12572 m, 14 lamps, 1952 confident points: terrain-blocked 1008, GPU missed 0. Clear 944, GPU shadowed 38 (all ~6 m up near the left edge 186-216 m ahead).
  - SL_SM_NOOBJCAST (terrain-only casters): missed 0, extra 0, so the 38 are object casters. Grazing faces (GRAZE=1, cos ~0.1), terrain-only: 0 / 0. SL_SM_CLEAR control: missed 1008/1008 (the check can fail).
  - So the lookup is right for objects at any angle against terrain; the post's false shadow was object self-shadow (now handled by the slope bias). Not covered: correctness of object-on-object shadows (no CPU truth for mesh trees).
  - The SL_SM_NOOBJCAST frame oddity (15 % both ways) is still unexplained, but the switch behaves in this check (extras vanish, nothing else moves).
- RECV_AB (button "recv A/B", `RF.DriveBench.RECV_AB`): everything on, clear air, from 12000 m, 60 m trees; arms `receive off/on` via SL_SM_NORECV (bench arms may now carry `SL_*` test globals; cleared in finally). Rows carry `recv` (object programs rewritten).
- RECV_AB on the Mac (full length, `bench/recv-ab-mac-2026-12-02.json`): receive off 11.31 / 11.67 / 11.02 ms, on 11.16 / 10.06 / 11.13 (means 11.33 vs 10.78). No measurable cost on the Mac; run-to-run noise ~±0.8 ms. The switch took (recv 0 vs 57 programs). Phone run pending (link pinned to 5de87da).
- RECV_AB on the 18 Pro Max (`bench/recv-ab-18promax-2026-12-02T21-19.json`, 26 s, no heat step: all rows 12.9-13.6 ms; same track hash every row): receive off 13.62 / 13.32 / 12.85 (mean 13.26), on 13.28 / 13.20 / 13.43 (mean 13.30). Cost +0.04 ms, i.e. none measurable. `scene` stage off 6.38/6.63/6.81 vs on 6.75/6.81/6.94 (maybe +0.2 ms, inside noise). Switch took (recv 0 vs 57). Scope: clear air, 4 car maps, 4 near mesh trees, 502 mesh plants, 1 lamp map. Step 2 DONE.

## Furniture A/B (12-02, commit e3b8cd6), Mac
Bench FURN_AB: RECV_AB scene, test switch SL_HIDE_FURN (drive-touge.js). 'furniture' hides 82 objects (guardrail beams/posts/reflectors + lamp poles/arms), 'studs' hides 51 lane studs. Same track hash every row.
- real ms: on 12.24 / 11.27 (11.76), furniture off 11.96 / 10.95 (11.46), studs off 10.62 / 10.92 (10.77).
- `objects` stage: on 5.01 / 4.81, furniture off 4.53 / 4.42 (about -0.4 ms, both pairs agree), studs off 5.02 / 5.39 (no change).
- Studs' -1 ms shows up in `crest map` (1.9 / 2.0 vs 2.7-3.0), a stage the studs have nothing to do with, and the studs rows are the two middle rows of the run -> treat as position/noise, not a stud cost (inference).
- Reading: traced furniture costs ~0.3-0.4 ms on the Mac, mostly in the `objects` stage. Phone run pending.
- Phone (18 Pro Max, 15 s run, same track hash every row): on 16.40 / 13.75, furniture off 15.47 / 13.52, studs off 14.25 / 12.95. Rows in run order: 16.40, 15.47, 14.25, 12.95, 13.52, 13.75 -> falls then rises; the first row looks like warm-up (min 14 vs 11-13 later).
  `objects` stage: on 3.63 / 4.31, furniture off 3.13 / 4.06 (about -0.4 ms, same as the Mac).
- Both devices: the middle rows are the fastest (Mac 10.62 / 10.92, phone 14.25 / 12.95), and the middle rows are the studs arm in this order. The stud "saving" is confounded with position in both runs; it needs a reordered run (studs at the ends) to say anything.
- Reading: guardrail + lamp poles ~0.3-0.4 ms on both devices (objects stage; the total-ms pairs are too drift-heavy to read finer). Converting them to mesh is for looks / detail / shadows, not frame time.

## Mesh guardrail (option meshRail, 12-02, commit 06b1439)
- Correction to an earlier claim: traced objects DO cast into the car shadow maps (SM1b, drive-three-objects.js ~258); only the street-lamp maps are mesh-only.
- js/drive-three-railmesh.js: US style, one piece per 2 m post span: W-beam (cos profile, 31 cm, z .59-.90, 5 cm lap), wood spacer block, I-beam post (2 flanges + web, 30 cm into the ground), post bolt; variants plain / lap (8 splice bolts, every other piece) / dented (~1 in 17). ~168 tris per piece.
- drive-touge.js world(): with p.touge && p.meshRail, pieces every 2 m at absolute route positions (frame: x to next post, z = surface normal from the off+1 point -> grade + bank), returned as world.rail. Traced beams/posts stay in world.objects with meshed:true (CPU glare / auto-high occlusion unchanged) and are filtered out of the draw in objects update(). Post reflectors stay traced, raised to z .98 (they sat inside the new beam).
- Checks (Mac, pass at 12000 m): off = 0 px vs before. On: 159 pieces, 26,788 tris; car-map casters include rail-0/1/2 (75/76/8); lamp map casters 256 -> 415, map 0 caster texels 1,878 -> 5,379.
- Look: beam alone is as bright as the traced rail (pixel-checked); bolt heads show. The bright bars under the beam are post webs facing along the road, catching our headlights; down a bend, 15 cm of post depth against foreshortened 2 m spacing fills ~40 % of the gap. Geometrically right; whether it LOOKS right is Anya's call.
- Debug switch SL_RAIL_ONLY = 'beam' | 'block' | 'post' (read when the pools are first built, i.e. set before load).
- Bench: RAIL_AB (button "guardrail A/B"), two arms, balanced order.
- RAIL_AB, Mac (same track hash every row): traced 11.53 / 11.66 / 11.77 (11.65), mesh 10.77 / 11.67 / 11.49 (11.31) ms. `scene` 4.01 / 3.98 / 4.05 vs 4.03 / 4.01 / 3.91; `objects` 4.96 / 4.78 / 4.92 vs 4.97 / 4.92 / 4.32. Mesh rail (159 pieces, 26.8k tris) costs nothing measurable on the Mac; the -0.3 ms is inside the noise. Phone run pending.
- RAIL_AB, phone (18 Pro Max, 18 s, same track hash every row): traced 18.43 / 16.18 / 16.25 (16.95), mesh 18.40 / 17.42 / 16.47 (17.43) ms, +0.5 ms but the pairs disagree (0.0, +1.2, +0.2). `scene` 7.00 / 5.88 / 6.19 vs 6.00 / 6.56 / 7.44 (+0.3), `objects` 3.69 / 3.50 / 3.88 vs 3.38 / 3.94 / 4.19 (+0.15).
  The phone was in a slower state than on earlier runs: `crest map` 5.0-6.1 ms throughout (1.1-3.0 on the furniture and recv runs), totals 16-18 vs 13-16. Reading: mesh rail costs somewhere between 0 and ~0.5 ms on the phone; a cooler rerun would narrow it.

## Backlog (12-02 late, before compaction). Nothing here is approved; ask Anya first.
Where we are: pass meshes = trees, undergrowth, guardrail (meshRail) all built, benched Mac + phone. Car shadows decoupled from the halo; objects receive them.
Open from the guardrail:
- Anya to judge the look on the phone, esp. the bright post-web bars under the beam (fix options: darker galvanized post material, narrower posts).
- Optional: a cool-phone RAIL_AB rerun (the 23:07 run was in a slow state, crest map 5-6 ms).
- European-style rail variant (C/sigma post, rail almost straight on); the pass reads European.
Next mesh candidates (Anya: frame time + detail; mesh where possible, traced only for sub-pixel things):
- Lamp poles + arms as meshes (traced today; cheap but no lamp-map shadows).
- New detail that only makes sense as mesh: rock outcrops, cliff faces on the uphill side, retaining walls.
- Stay traced: lane studs, post reflectors, lamp lenses (sub-pixel coverage path, drive-three-objects.js:78).
Bench hygiene:
- FURN_AB's 3-arm order puts 'studs off' in the middle on both devices -> confounded; rerun with studs at the ends if anyone cares (they stay traced anyway).
Older items:
- Rename the "objects cast traffic shadows" label (it now covers receiving too; check frozen tests).
- Explain the SL_SM_NOOBJCAST full-frame 15 % change (inside the receive check the switch behaves).
- Maybe promote experiments/halo-perf/recv-check.cjs into the test suite.
- Pass slopes too steep for trees; a pass forest; a cheaper shadow-only tree; wind sway; ash and aspen species.

## EU rail, mesh lamp poles, mesh signs (12-02 late; Anya: "build all three"; commits ed172f9, 6052457)
Defaults Claude took because the questions went unanswered (Anya can overrule any of them):
- Rail style follows the drive's US / ECE flag (`p.us`, from the beam design's regulation preset, not a road setting). The bench mountain scene is ECE, so **meshRail on there now shows the EU rail**; the US rail shows under FMVSS designs. Test override: `globalThis.SL_RAIL_STYLE = 'us' | 'eu'` (also picks the sign style).
- Sign arrow = the sharpest bend in the next 200 m (L / R); a straight stretch shows R. No chevron boards.
- Bench: one 2-arm A/B (KIT_AB, button "mesh furniture A/B"): rail + lamps + signs all traced vs all mesh, signs turned on in both arms (the profile has `signs: false`).
What was built:
- `js/drive-three-kitmesh.js`: the instancing / shader / caster code lifted out of the rail module; records `{key, o, x, y, z}`, one pool per key, keys built in sets so draw order stays fixed. US rail pixels identical after the move (0 px, two poses).
- EU rail: same two-ridge profile, centre 0.6 m (top 0.75), short steel spacer, C-section post (55 x 100 mm, open at the back). Reflector discs at 0.83 m on the EU rail.
- `meshLamps` (registry end): tapered octagonal pole, base plate, curved arm, cobra-head housing (lowest point 6.92 m, light at 6.85 m, so the lamp map clips it). Lens stays traced. Frame y is sheared so the housing lands over the traced lens on a bank. 332 tris per lamp.
- `meshSigns` (registry end): US 0.9 m yellow diamond with black edge, EU 0.9 m white triangle with red border (new material `sign-red`, appended after tar-snake; retro 55/7/7, a tuning value), black curve arrow as geometry 3-6 mm in front of the sheeting. Board in front of the post (the traced board sat behind its pole). ~53 tris per sign.
- Traced parts stay in the world marked `meshed` (CPU glare / AHB); GPU object pass drops them.
- Test change: `tests/le-chonk-surfaces.js` assumed the road surfaces were the last 4 materials; now pins them after marker-red (id 47).
Checks (Mac):
- Off path 0 px at two poses (12548 and 12200). Note: the first capture of the session (b0-off) differed by up to 26 levels from every later capture, old code included; cold start, not code (inference).
- Sign arrow direction checked against route geometry: curvature < 0 = the road goes right (sign at 12265 -> R, 40 m radius right-hander 190 m on).
- Sign geometry drawn flat at high resolution (scratchpad geomdraw.cjs): correct. In the bench frame (652 px wide) the sign is ~17 px and the 10 cm arrow stroke ~1.3 px, so it aliases into a doubled-looking bar; post and back plate ruled out by removing each (no change).
- Lamp maps: mesh poles now cast (traced poles never did). Map 0 caster texels 1,821 -> 6,441, nearest caster 0.80 m from the light = the upper pole. On screen: a thin pole shadow line across the lamp-lit hillside behind the pole (414 px changed incl. the pole outline). Real lamps throw that shadow; kept, for Anya's look check.
- The arm and housing are at or above the light, so they read as dark silhouettes at night (the traced pole was lit to the top).
For Anya's look check: EU rail, lamp silhouettes + pole shadow line on the hill, sign size / arrow legibility at phone resolution.
- KIT_AB, Mac (bench/kit-ab-mac-2026-12-02.json; mesh arm: EU rail 159 pieces / 30,604 tris, furniture 3 pieces / 438 tris = 1 lamp + 2 signs in view):
  totals traced 13.25 / 10.90 / 10.58 (11.58), mesh 12.06 / 10.22 / 11.71 (11.33) ms; pairs -1.2, -0.7, +1.1 -> no total difference measurable.
  `objects` stage traced 6.23 / 6.66 / 6.07 (6.32), mesh 5.46 / 4.73 / 4.94 (5.04): -1.3 ms, every pair the same way (CPU: fewer traced objects to bucket).
- RAIL_AB rerun, phone (18 Pro Max, 12-03 00:10, commit d0d7bc1; Anya ran "guardrail A/B", not the new KIT_AB). Phone in a normal state this time (`crest map` 2.75-2.94 ms vs 5-6 on the 23:07 run).
  Same track hash every row. Totals traced 14.02 / 13.12 / 12.93 (13.36), mesh 13.48 / 12.70 / 12.78 (12.99) ms; pairs -0.5, -0.4, -0.2, all the same way. `objects` traced 4.19 / 3.81 / 4.06, mesh 4.13 / 3.88 / 4.13 (no change).
  Reading: the mesh guardrail costs nothing on the phone; the earlier +0.5 was the slow state. railTris 26,788 = the US rail, so the phone's beam design is not an ECE preset (the Mac bench scene is).
- FURN_AB rerun, phone (12-03 00:15, normal state). Totals: furniture on 14.05 / 12.82 (13.44), off 13.40 / 13.12 (13.26), studs off 12.27 / 12.50 (12.39) ms.
  `objects`: on 4.00 / 4.06, furniture off 3.44 / 3.81 (about -0.4, as before), studs off 3.94 / 4.38 (no change). The studs rows are again the fastest in total, but the
  saving is in `crest map` (2.06 / 2.00 vs 2.56-3.13 elsewhere), a stage the studs don't touch: the middle-row confound again, same as both 12-02 runs. Studs: no measurable cost.
- KIT_AB, phone (18 Pro Max, 12-03 00:57, d0d7bc1, normal state; mesh arm: US rail 159 / 26,788 tris, furniture 3 pieces / 446 tris = 1 lamp + 2 US signs). Same track hash every row.
  Totals traced 13.95 / 13.67 / 13.95 (13.86), mesh 12.77 / 12.77 / 12.77 (12.77) ms; pairs -1.2, -0.9, -1.2, all the same way. p95 15 vs 14.
  `objects` traced 4.94 / 4.81 / 4.81 (4.85), mesh 3.75 / 3.81 / 3.75 (3.77): -1.1 ms, which is the whole total difference. `scene` (GPU draw) no change.
  Reading: on the phone, rail + lamps + signs as meshes save about 1 ms per frame, all of it CPU time in the traced-object update. Matches the Mac objects stage (-1.3).

## Backlog (12-03 early, before compaction). Supersedes the 12-02 late list. Nothing here is approved; ask Anya first.
Where we are: pass meshes = trees, undergrowth, guardrail (US + EU), lamp poles, warning signs. Phone KIT_AB: meshes save ~1.1 ms/frame (CPU objects stage); rail alone costs nothing on a normal-state phone.
Done since the 12-02 list: EU rail; lamp poles; signs; cool-phone RAIL_AB rerun; FURN_AB rerun (studs = run-order confound again, no measurable cost).
Open, from this stretch:
- Anya's look check on the phone: the EU rail (needs an ECE beam design; her phone runs a US one), lamp arm/housing as dark silhouettes, pole shadow line on the lit hillside, sign arrow legibility (~17 px at bench res).
- Defaults Claude chose, Anya to confirm or change: rail/sign style follows the beam design's US/ECE flag; arrow = sharpest bend in 200 m (straight -> R); no chevrons.
- Possible: a road-region option separate from the beam regulation, if pairing them annoys.
Next mesh candidates (Anya: frame time + detail; mesh wherever not sub-pixel):
- Powerline poles (traced cylinders today; wires are thin, probably stay traced or become lines).
- Rock outcrops, cliff faces on the uphill side, retaining walls (new detail).
- Chevron boards on tight bends; delineator posts as meshes (their reflectors stay traced).
- Stay traced: lane studs, post reflectors, lamp lenses.
Older items:
- Rename the "objects cast traffic shadows" label (it covers receiving too; check frozen tests).
- Explain the SL_SM_NOOBJCAST full-frame 15 % change.
- Maybe promote experiments/halo-perf/recv-check.cjs into the test suite.
- Pass slopes too steep for trees; a pass forest; a cheaper shadow-only tree; wind sway; ash and aspen.

## Rule-based curve signs (12-02 late, b16f859)
- Anya: "the signs make no sense". The traced signs sat every 200 m on the far side, and the mesh arrow pointed at the sharpest bend within 200 m, so signs stood mid-bend or pointed the wrong way.
- Replaced (meshSigns only) by `signPlan(postedMph, region)` in drive-touge.js. The rules and sources are in [sign-rules.md](sign-rules.md).
- Anya's calls:
  - 45 mph posted (Germany: 70 km/h).
  - The sim may break the limits; drive-anim speedLimit is untouched.
  - Germany for EU; chevrons and plates included.
  - Mesh only.
  - Sheeting fades with the marking R_L slider.
- The pass: hairpin signs with 20 MPH plaques 100 ft before the 30 m and 40 m bends, 9 chevrons each on the outside. Germany: Kurve + 30 limit 150 m before, plus Richtungstafeln.
- New geometry: W1-1/2/3/4/5/11, W1-8, W13-1P digits, Zeichen 103/105/625/274. The contact sheet was checked flat, and Mac pass captures look right.
- Off path: 0 px against the committed code. One old-code capture was an 8 % outlier, the harness flake again; the other old capture matched exactly.
- Open:
  - Anya's phone look check. Digit legibility at distance is expected to alias.
  - The German defaults (sign-rules.md) to revisit.
  - KIT_AB "kit mesh" now draws the planned signs (fewer than the old every-200 m set), so the earlier KIT_AB numbers are not comparable for signs.
- 12-03: Anya's phone showed the sign bracket and post through the board as a dark bar.
  - Cause: the kit shader's vertex depth (t/5000 at the corners, blended across the triangle). It runs deep on big boards seen at an angle, about 6 mm at 23 m, and the sign layers are 3–5 mm apart.
  - Reproduced on the Mac at the same 23.5 m; at 32 m it didn't show.
  - Fixed with gl_FragDepth = min(.99999, t/5000) in drive-three-kitmesh.js, the traced objects' own convention. The rail and lamps get it too.

## 12-02: GPU fallback when starting with wetBounce on (8bd6012)
- Symptom (Anya's phone): "GPU drive unavailable (inScatter/surface markers changed (wetBounce))" when a saved state with wetBounce on loads.
- Cause: update() spliced wetBounce into the ground quad before shading() saved its "clean" base, so shading() spliced it a second time and the marker guard threw. Pre-existing since the 11-02 VM import.
- Fix: update() hands its composed variant to shading() as the base; shading() skips the wet splice when the base has it. A mid-drive flip produces the same shader text as before; shimmer and grass now survive a shading() rebuild.
- Suite: the same failures as 3b4a024 (option-plumbing, control-map, beam-atlas/touge pins, jsdom, registry-controls), none new. Phone-confirmed 12-02, along with the sign depth fix and digit legibility.

## 12-02: test cleanup (c584686, plus the gating commit after it)
- The suite is green on this branch (tests/all.js: 0 failed) for the first time since 11-30.
- The fixes, and why each one held: see the two commit messages. In short: control scanners read cyc(); six node tests registered; shader pins taken on tests/esm.js offProgram() (every option #ifdef off) instead of a HALO_TAA regex; jsdom 31.0.1 added; the stub options carry .value; three wet buttons gated.
- The same failures are still on halo-perf: these fixes reach it only through a merge.
- ⚠️ Playwright landmine: package.json has always declared @playwright/test 1.63.0, but it was never installed here. `npm install` (needed for jsdom) installs it, and then `require('playwright')` picks 1.63 (it wants chromium-1243, which is not downloaded) instead of falling back to agent-qa's 1.62.1 (chromium-1234). tools/flux.js shot broke with it. Worked around by deleting node_modules/{playwright,playwright-core,@playwright} after the install. A later `npm install` brings them back: delete them again, or decide on a version (pin 1.62.1, or download chromium-1243 and accept a possible pixel shift).

## 12-03: meshDelineators (df4038a)
- Rules and choices: sign-rules.md, "Delineators" and "What meshDelineators does". Planner: `delineatorPlan` in drive-touge.js, next to `signPlan`.
- The deferred halo-perf item (12-01, "rework the pass guardrail + roadside posts") is done for the mesh rail: with meshRail and meshDelineators both on, the reflectors sit on brackets above the beam. Default frames are unchanged (option off, A/B 0 px), so nothing was repinned.
- Finding: mesh reflector faces vanish below about a pixel. The kit has no sub-pixel handling, so small retroreflective parts must be traced `sub: true` discs, the way the lane studs already are. The same will apply to any future small mesh light or reflector.
- Open: German post and cap shapes are from memory (check against a photo). The EU curve spacing is the unverified Swiss table. Not phone-checked yet.

## 12-03: meshPowerlines
- Poles in the furniture kit (`upole-us` / `upole-eu`). Conductors in a new module, drive-three-wiremesh.js: instanced spans, phone-wire AA (Persson 2012), minimum width 1.5 px, alpha-blended.
- This is the first transparent mesh in the object pass. It blends colour only; the target's alpha is left as it was.
- The poles moved 2 m behind the rail; the traced version stood on the rail line. The traced path is unchanged with the option off (A/B 0 px).
- Pole shapes are from memory. The EU concrete pole is a default; German rural distribution lines are often underground. Not phone-checked.

## 12-03: step 4 of 4: terrain detail, Anya's asks (built as terrainDetail, see the entry below)
- Uphill side (left): variable slopes instead of one smooth incline, with trees growing from the flatter sections.
- Some stretches, on either side, where the flat roadside area extends past the guardrail instead of dropping off right away.
- Also on the table: rock outcrops or cut faces, retaining walls where the road cuts in, and variation in the ground surface.
- Bridge / skyway: Anya says that is an endless-road thing, not for now.
- Where the shape lives now: drive-touge.js `terrain(s, off, lane)`. Flat to right = -lane/2 - 2.2 and left = 1.5*lane + 2.2; then slope 3 down on the right (capped at -32) and 0.9 up on the left (capped at +32). Pass trees: world() places them at fixed offsets (left 1.5*lane + 6 + 3 sin s; right drop -lane/2 - 15). The new delineators (left posts) and the pole line (-lane/2 - 3.2) sit on that flat strip and must stay on ground.
- Keep the off path byte-identical (an option, at the end of the registry), as with the other prototypes.

## 12-03: terrainDetail (step 4 of 4; Anya: "go cook on all of these")
Her answers to the plan:
- Uphill: rocky with shrubs for the most part, grass and trees where flatter, rock face where steeper.
- Downhill: shallower portions as well as the wide verges; greenery on them, because the plain downhill trees sit well below grade.
- Wide verges: stop the rail, or bump it out into a shoulder or overlook. Built as the overlook.

What was built (option `terrainDetail`, proto-terrain, last in the registry; mountain pass, GPU only):
- **Shape.** drive-touge.js `terrainDetail` / `tdProfile`: each side past the flat strip is a piecewise-linear profile with 5 inner knots that drift along the road.
  - The drift is seeded noise, periodic in the 1600 m lap, so there is no seam step.
  - Uphill: lower face, bench, upper face, bench, top slope. Faces run 22° to about 70°, with ~20 m roughness on the faces.
  - Downhill: a near slope (steep, or a shallow shelf of up to ~22 m on some stretches), the drop with a ledge partway, then the floor at -30 to -38 m.
  - The flag goes through `route(..., detail)` / `elevate(..., detail)` and sets `A.terrainDetail`. Every route caller passes it (drive-anim, drive-game, world()).
- **Ribbon.** drive-touge-three.js `updateDetail`: 29 columns per row instead of 11, from `tdColumns(station)`, with a crease pair 12 cm apart round every knot.
  - So the drawn ground is the function, and trees and posts stand on what is drawn. Measured: within 10 cm inside a row; between rows within 45 cm, and over 25 cm at only 6 of 200k points.
  - Always goes through the row cache (cachedRows, now taking a per-station column function), because 29 fresh columns cost ~4 ms of JS. No canary resets seen in the browser.
  - Buffers are rebuilt when the column count changes (toggling the option at run time).
- **Wide verges.** `TD_WIDE`, on the straights only: uphill 40-175 and 1020-1100 (extra 10 m and 7 m); downhill overlooks 425-570 and 1090-1185 (extra 9 m and 6 m), with 35 m ramps.
  - At the overlooks the rail (traced and mesh), the rail delineator brackets and the pole line all move out by the same amount. The rail flares along the ramps.
- **Shading.** `tdBody` in drive-touge-three.js; drive-three.js swaps the ribbon's base text on `A.terrainDetail`, and shading() recomposes from it as before.
  - Past the gravel verge, by slope: rock (material 20 grey, blotches, a bump-tilted normal so the lamps pick out facets, sparse cracks down steep faces), dark shrub patches on middle slopes, grass where flatter than about 25-38°, and gravel on the overlooks.
  - Grass is darker and hatched compared with the rock: they differ in lightness, not only hue.
- **Plants.** `tdPlants`, replacing the two plain tree lines when on:
  - Trees on flat pieces (slope under 0.45: benches, shallow shelves, the uphill wide verge), checked against the root's own slope.
  - Shrubs as lobe pairs on middle slopes (0.45 to 1.3), needing mesh trees + undergrowth.
  - Every choice is a hash of the station, so plants do not move as the window slides.
  - At 900 m: 45 trees (plain 27) and 71 shrubs.

Checks:
- tests/drive-touge.js TD block, 10 checks: columns, road unchanged, seam, drawn vs function, wide verges, trees on flat ground, shrubs stable, overlook rail out 9 m.
- Off-path A/B at 60, 430, 440 and 880 m, plain and with all the furniture on: 0 px every time.
- Mac frame time (40 frames x 3, driving, all furniture on): about 9 ms off, about 12.2 ms on. Before the plants were thinned it was 18.5 ms: 127 trees and 242 shrubs was too many.
- Run-time toggle off -> on -> off in one page at 880 m: the last frame matches the first, 0 px.
- With the full wet set on (wetness 0.6, wetSheen, wetBounce, wetBouncePlane, wetVeil, the three streak options) plus terrainDetail: compiles and renders, no fallback, no page errors. tdBody removes the only text the flat-ground grass splice anchors on, but that splice never runs on the ribbon.
- Not phone-checked. The look was judged only on pale daylight captures (ambient 150) and night captures. The night view lights only the toe of the slope.

Browser gate: HB-high-dip-gpu is NOT CLEAN (3 fails), and it fails the same with this work stashed (f47440e), so it predates terrainDetail. Not investigated. The rest of the browser gate was not rerun cleanly: the first run overlapped GPU captures and edits and was stopped.
Seen and not fixed (observed; also in the plain terrain): a grey-green sheet floats in the sky ahead around 440 m, which looks like the far leg's uphill slab at the hairpin. Not investigated.
Tuning values throughout (slopes, bench widths, odds, colours), none of them survey data.

## 12-03: halo-perf merged into proto/mesh-trees (3a5ce4c, tests 17a9b68)
- Direction: halo-perf INTO this branch (this worktree), so halo-perf can fast-forward with nothing to resolve. That last step is
  Anya's, in ~/Projects/flux-hdr-spike (`git fetch && git merge --ff-only origin/proto/mesh-trees`).
- 8 conflicts, all both-sides additions, resolved as unions. One silent interaction: c584686's strict offProgram (tests/esm.js) did
  not know halo-perf's new defines or its `#if/#elif defined()`; fixed and re-pinned (see 17a9b68).
- OBSERVED, Mac, mountain.json, fixed 30-step drive: merged vs halo-perf 0 px at 60 and 880 m, plain and wet, with
  trafficShadowObjects off. With it on (default) the merged frame differs from halo-perf by 0.25-0.78 % px (max 19/255): bisected
  to 622b2a4 (objects receive car shadows, 12-02, recorded above), not the merge. merged == pre-merge branch: 0 px.
- Gate --full on the merge: 21 of 259 not clean. 19 fail on halo-perf alone too (pinned frame hashes, options-docs out of date,
  halo-taa registry order, B4b layout, HB-high-dip-gpu). The other 2 were sampler text counts seeing lsmTex inside #ifdef LAMPSM;
  the counters now skip that block (max 13).
- OPEN (found, not fixed): lampShadows is documented as flat-scene only, but lsN in drive-three.js does not check the scene. With
  meshTrees + lampShadows on the pass, the pass object programs (lit+table, lit+atlas+table) link 14 samplers: under the 16
  hardware limit, 1 over the 13 budget.
- OPEN: phone check of the merged ground shader against the iPhone uniform limit (PACK 3b47157 fit it under; terrainDetail adds no
  uniforms, lamp shadows add lsmOf[16]+lsmL[8]+lsmRes inside #ifdef LAMPSM). Anya is checking.
