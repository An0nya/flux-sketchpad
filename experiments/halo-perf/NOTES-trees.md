# Trees: what's drawn and what `density` does (trees-road session, 2026-11-28, exploring)

## ▶▶▶ RESUME HERE (11-29 afternoon, trees-cuts). Read this block first.
Worktree `.claude/worktrees/trees-cuts`, branch `trees-cuts`, off `origin/halo-perf` 799900b (= the merge c8f205a + 2 notes commits). Not pushed.
Step 3 of 3 (object-pass cost). Both cuts built, opt-in, off byte-identical, full apparatus:
- **tightBounds** (09b95e3): each instance's screen rect = its own box's corners, clipped to the sphere rect. TS-tight-bounds 4/4 (5 scenes
  pixel-identical; 18k surface samples per kind inside the rect). OBSERVED (Mac 1600x900 forest, cull5): traced layers/px 10.31 -> 4.82
  classic, 10.36 -> 6.00 full look; hits/px unchanged to the digit. Rect area forest 10.0 -> 4.3 screens, city 7.6 -> 2.2.
  OBSERVED GPU (timeObjects, trees-time1/2): 8.8 -> 8.2 ms classic, 8.9 -> 8.3 full look (-7 %). Trace-only (mask 1): 3.7 -> 3.25 ms.
  So of 8.8 ms object pass ~5 ms is lighting, ~3.7 tracing; misses were cheap. INFERRED: on phones the share may differ; untested.
- **traceBands** 0/2/3/4: bands by (centre distance - radius), nearest first, depth copy between bands, a fragment that cannot beat the
  copy quits before its trace (cards and lamp discs always trace: a sub-pixel tail lamp went dark in the city at 4 bands, fixed).
  TS-trace-bands 3/3. **RETRACTED (wall clock, below): the GPU timer reading 3 bands 8.9 -> 33.7 ms (4x slower) was the timer counting
  idle gaps across the pass breaks, guess (b) confirmed.** The timer numbers that follow are kept only as the record of what misled. Decomposed (trees-time3/4): band order alone free (8.94);
  copies with empty bands after them (allFirst, 2 copies) +12 ms; 1 copy with real draws after it (2 bands) +14 ms; a colour copy costs the
  same as a depth copy -> it is not the depth read, and draws after resuming the float object target get slower too. Early quit itself
  saves ~3.5 ms (noQuit 37.2 vs 33.7). Two untested guesses: (a) resuming the float target after a pass break is the cost; (b) the GPU
  timer counts idle gaps across the break. NOT "sampling a texture drawn this frame": shade-once pass B does that with no cliff.
  **Wall clock (wallObjects: 16 renders, GPU finished by a 1-px read; trees-wall1, OBSERVED, 2 rounds):** classic 7.39/7.35 ms, tight
  6.76/6.74 (-8.5 %), b3 7.51/7.51, b3 noCopy 7.88/8.04, b3 noQuit 8.48/8.36. So: copies ~0.5-1 ms, early quit ~0.9 ms, 3 bands about
  break-even on the Mac. Wall clock includes three.js CPU per render() call (b3 = 3 calls + 2 copies), so the GPU share is smaller still.
  timeObjects is fine for single-pass variants (tight bounds agreed: -7 % vs -8.5 %), wrong across pass breaks.
  `TB_TEST` (inert unless set) = benchmark switches noCopy / noQuit / allFirst / copyColor. Timer: `experiments/halo-perf/trees-time.js`
  (`timeObjects(repeats, mask)`; MASK=1 = no lighting).
- **Combined, wall clock (trees-wall2, 2 rounds):** classic 7.42/7.61, tight 7.01/6.69, tight b2 6.76/6.75, tight b3 6.81/6.79; full
  7.54/7.45, full tight 7.11/7.12, full tight b3 6.96/6.96 ms. Both cuts together ~8-10 % on the Mac. Phones untested.
- Gate (--touched vs 799900b): 212 tests, 13 not clean; the same 11 page tests fail identically on 799900b (gate-base run), the other
  2 are node suites skipped for a missing jsdom. No regression from this branch.
- Ideas not built: one band split only (fewest breaks); NOT MRT (reading an attachment of the bound framebuffer is the same feedback loop
  that dropped shade-once's first pre-pass; escaping it needs a framebuffer switch, i.e. the pass break again); exact ellipse rects for crowns (iq's ellipsoid bbox) since crowns now hold most rect area (ell 2.59 of 4.27).

## ▶ STATUS / RESUME HERE (2026-11-28 evening; read this block first)

Worktree `~/Projects/flux-sketchpad/.claude/worktrees/trees-road`, branch `trees-road` (pushed, last 9fec2ec), off `halo-perf` eed5ae7.
GPU runs go through the lock: `node ~/Projects/flux-hdr-spike/tools/gpu-lock.js run "<label>" -- <cmd>`. Other sessions: halo
(`flux-hdr-spike`), TAA (`.claude/worktrees/halo-temporal`). Don't touch their processes; their gates show up in `pgrep`.

**Done:** measured tree cost (sections below), bench v4 (`treeNear` option, `objLight` test switch, phones run), tests (BEN 7/7;
gate pre-existing failures listed below), demo `tree-cost-lab.html` = https://claude.ai/artifact/KCoB4SfGXGSeTWBuBiDEWZ.

**Anya's decision (11-28, "super happy with this plan … build"):** build in this order, each behind an opt-in option, OFF byte-identical.
1. **Cheap tier, near trees:** replace the near analytic tree (`D.Models.tree`, `drive-models.js` l.47) with the demo's
   *better broadleaf* (tapered trunk + root flare, 3 leaders, ~9 flattened clusters on a dome, holes only at the outline,
   crown-bent normals, inner darkening, bark striation) and a *conifer* (thin tapered trunk + 6 needle skirts), a species mix.
   Needs a capped-cone kind in the object shader (today: cyl kinds 2/7, no taper). Re-bake the card atlas (`bakeTree()`,
   `drive-three-models.js` l.127) from the new trees at higher res with linear filtering (today 64×128 nearest = blocky).
   Both bodies (STANDARDS §1.4): the CPU path (`drive.js`) needs the new shapes or a notice.
   Leaf-cutout change lives in `leafyFragment` (`drive-three-objects.js` l.122); today's whole-surface holes stay when the option is off.
   Leaf translucency (backlight) is a cheap add-on in shading; Anya liked it in the demo.
2. **Undergrowth:** bushes as mini better-crowns (2–4 clusters) replacing the verge blobs (`vergeFoliage`, `drive-scenes.js` l.16,
   and `kit.bush`); then ferns/grass clumps as small cards in a strip within headlamp range; lawn grass later in the ground
   shader (shared with the pass: `drive-touge-three.js` patches it by exact anchors; run TOUGE tests).
3. **Shade-once spike** (HANDOFF-object-shader.md candidate 2), measured first; then heavy crowns (~75 small clusters) with a
   gradual handover near → fewer clusters → card. The old phone pays for tracing pieces, so the handover matters there.
Fallback Anya approved: cards (`treeNear 0`) look fine at night and save 11 of 12.7 ms on the old phone.
Not started: the road-surface half of HANDOFF-trees-road.md. Known side issue: glare flicker through trees (glare-model branch).
Old phone goes back ~Mon 11-30: batch any phone asks.

**▶▶ RESUME HERE (11-29, before compaction). Pushed a06fff9 (githack a06fff9). Anya: the other session merges a06fff9 into the overhaul;
then, if usage is left, build BOTH object-trace cuts, my order: (1) tighter bounds (HANDOFF-object-shader candidate 3: proxies are
screen rectangles; 41-50 % of traced fragments are misses with nothing in front, trees-cull4), measure with trees-cull-probe.js and
trees-measure.js before/after; (2) front-to-back batching (distance bands, copy depth between bands, each fragment first compares its
object's nearest bound with the copy: up to 44-53 % skippable). Each opt-in, off byte-identical, registry/FROZEN/EXEMPT/docs/gate/tests.
Anya is testing shade-once (now working) on her phones; Mac shows no gain. Step 3 = these; heavy crowns only if they free room.

**▶ 11-29 ~07:30 UTC: undergrowth cards built (option `underCards`, select "plant cards: past N m", 0 = off). Spread plants always cards,
front row past N m (4 m dither fade); atlas D.Models.bakeUnderCards (3 bush / 2 fern / 2 tuft x 8 views, 64², own texture `underCard`,
shader picks it on planes.w 7). Also fixed: natural tree cards faced the road-relative view angle, not world (off by the road yaw on bends).
**Mac soak (trees-soak-1.json/log, OBSERVED):** 180 s, forest save + trees-road options on: frame 11.8-12.6 ms flat, heap 168 -> 132 MB
(one GC) then flat, geometries 16 / textures 17 constant: no slowdown, no leak. BUT dist stayed 11397 the whole run although playing
was true: the car never moved, so this is a parked soak and does not reproduce Anya's drive (new tiles, traffic). Needs a moving rerun.
**Soak fix (11-29):** RF.DriveBench.soak set only the `playing` option, which is just stored; the drive starts on S(ui).playing (as the Drive
button does). Fixed in drive-bench.js (+ summary.drivenM, TS-undergrowth check 8 requires the car to move) and trees-soak.js. Phone soaks
started while paused were parked: check the dist column. **Moving Mac soak (trees-soak-2, OBSERVED):** 2059 m in 180 s, frame 12.4-15.3 ms
with no downward trend, heap a sawtooth 156-318 MB (no growth), textures 17-20 flat, geometries 17 -> 31 in three steps (25 s, 95 s,
140 s) then flat: something adds meshes as it drives (new car variants or tiles? INFERRED, unchecked), not an obvious runaway.
So no slowdown on the Mac; the phone's 40 -> 10 fps is not reproduced here (heat or phone memory pressure? untested guesses).
**11-29 false alarm, retracted:** I suspected trees-measure counted the traffic shadow-map scene (cull probe showed ~1400 m object
distances vs 3-283 m on the CPU). Wrong: the probe's 'dbg' mode fell through to the lit shader, so those were colours, not distances.
With the hook restricted to the object vertex (kept, harmless) the counts are bit-identical (trees-run6 = run5): 10.3 traced / ~1.7 lit
layers per pixel stand.
**▶ 11-29 SHADE-ONCE WAS A NO-OP (OBSERVED, fixed uncommitted then):** the pre-pass drew with preDepth still bound to the texture
it was rendering into; WebGL logs "Feedback loop formed between Framebuffer and active Texture" and drops every pre-pass draw, so the
depth target stayed 1 (empty, preDepthStats covered 0) and pass B never discarded. TS-shade-once passed vacuously (same picture
because nothing changed); the trees-run5 "no saving" bench timed a failed extra pass, not the idea. Fix: preDepth = null during pass A.
Test now also requires the pre-pass depth to hold surfaces (covered > 20 %). Rerun: pre-check2, tso2, trees-run7, trees-cull4.
Merge point given to Anya for the other session: e17652d (shade-once off by default = harmless).
**After the fix (OBSERVED):** pre-pass holds surfaces (40 % of pixels, mean 34 m), no GL errors, TS-shade-once 3/3 with the real check.
Mac bench trees-run7: still no gain (classic 30.01/30.62 off vs 30.54/30.48 on; full look 29.34/29.74 vs 30.01/30.06). So on the Mac,
lighting ~4 -> 1 per covered pixel buys nothing measurable; phones untested. **Cull probe trees-cull4 (upper bounds, perfect order):**
of traced fragments, front-to-back could skip 53 % (classic) / 44 % (full look); misses with nothing in front (only tighter bounds
help) 41 % / 50 %; visible hits ~6 %. Both routes have a large target; batching gets only part of its 53 % with a few bands.
**▶ STEP 3, shade once (11-29, 389cc60): built, same picture (TS-shade-once 3/3), and NO SAVING on the Mac (OBSERVED, trees-run5,
1600x900 forest save, interleaved twice): classic 29.72/30.34 ms off vs 30.68/30.66 on; full look (natural + undergrowth + spread)
29.18/29.68 off vs 30.37/30.37 on: +0.6 to +1 ms, about the drift size, so at best no gain. Why (OBSERVED in the same rows): lighting
was not the overdraw. Traced layers are ~10.3 per screen pixel but lit layers only ~1.7-1.8 per pixel (~4 where objects are): the
discards (misses, leaf holes) happen before lighting already, so most of the 10 never lit. Shade-once saves the ~4 -> 1 lighting and
pays a second full trace (the 10x part). I told Anya "about 10 layers per pixel, each one pays for lighting": WRONG, I conflated
traced with lit layers (this file already said 10 traced vs 1.7 lit). Corrected to her 11-29.
Consequence for the plan: the expensive part is tracing pieces, so "heavy crowns" (~75 clusters) would multiply the real cost; the
handover idea needs a different enabler (fewer traced layers: tighter proxies = HANDOFF-object-shader candidate 3, cards sooner).
**Road, Anya's direction (11-29):** the road should be random tiles that vary, elevation included, so the mountain pass model
(`drive-touge-three.js`, a mesh) is the basis. The swarm tried this as "endless road" and couldn't do it (see project_swarm memory /
agent-qa swarm handoffs for what they left). The surface texture (demo: 512² noise + shader layers) sits on top of that. Not started.

**▶ RESUME HERE (11-29 ~06:30 UTC). Pushed through b30f5a1. Since ground grass:**
- aa82f51 translucency v2 (forward view lobe, yellow-green tint, outer crown only; headlamps keep a 15 % floor). Anya leaves it off;
  she'll try v2. Not yet looked at by me.
- fcbf026 **soak test** button (Timings tab, GPU renderer only): 2 min as set + 20 s trees-road options off + 20 s back on, sample per 5 s,
  restores state, saves flux-soak-*.json via "save benchmark". Anya's phone: ~40 fps for ~30 s then 10 fps; she's investigating herself.
  My Mac soak (`trees-soak.js`, out trees-soak-1.json/log) was queued on the GPU lock behind other sessions.
- b30f5a1 option `treeDist` (select "3D trees: N m", 140 default = unchanged, 90/60/45/30/20). TS-tree-style 9/9.
- Anya on lamps inside crowns: "trees grow and dgaf about where humans put lamps" -> leave it.
- **NEXT = undergrowth cards** (Anya 11-29: "any low lying plants hidden behind the first row of plants on the side of the road
  cutouts", distance configurable, 30 m maybe too short). Plan: bake an undergrowth card atlas (bush variants, fern, tuft; CPU bake like
  bakeNaturalCards, via surfaces() + a JS twin of underCut for funnels + leafCell-free shade), cards as kind 5 in the NT-tree bucket
  (own rows after the tree rows, or a second texture); swap in D.Models.undergrowth: spread plants (behind the front row) always cards,
  front-row plants cards beyond option `underDist` (m, configurable). Cross-fade with lod like trees. Tests: off-identical, counts,
  bake edges. Then bench with treeDist + underDist on the phones.

**▶ 11-29 ~05:30 UTC: ground grass 42be470 pushed (githack 42be470). OBSERVED look (`trees-look/grass-noon-night.png`, software GL):
noon = a flat lime band, too bright and too uniform, ragged edge visible; night = barely visible under the headlamps. Proposed tune
(waiting on Anya's phone look): darker, less saturated grassTint, stronger clump contrast. Density 6 / spread / grass not benched.

**▶ LATEST (11-29 ~04:40 UTC, usage limit hit): committed, NOT pushed: bf099e7 density max 6 (verge plants only; wild/pass capped at 3;
scene digest + foliage + density tests pass), 095a25b option `undergrowthSpread` (3 plants per verge plant past the verge, band 1.5 m
beside the car -> 10 m from ~28 m ahead, by forward distance; TS-undergrowth 6/6). Anya chose cone option (a) and asked for ground grass.
NEXT: ground grass in the ground shader (verge material set at `drive-three.js` l.333 `u.verge`; find where the ground fragment shades
the verge band; touge patches it by exact anchors -> run TOUGE tests). Pending: bench `trees-run4` (queued on the GPU lock, background),
software look of density 6 + spread in scratchpad `spread-sw/` (not yet viewed), grass colour/bush size tune (proposed, unanswered).

- OBSERVED bench `trees-run4/` (Mac 1600x900, forest save; spread/density 6 not in it): frame ms classic 29.72/30.27, undergrowth
  30.25/30.24, natural 29.69, natural+under 29.65, +see+wedges 29.13; objects stage 17.69/14.87 vs 16.03/16.14 (classic drifts 2.8 ms);
  traced layers/px 10.31 -> 11.38 with undergrowth (+230 instances). Undergrowth, see-through and wedges: no cost above drift on the Mac.

**▶ STEP 2 (11-29 ~04:00 UTC): undergrowth built, committed bf0f590 (not pushed); Anya said build without a pseudocode check-in.**
- Option `undergrowth` ("natural undergrowth", Scene > Objects after leaf translucency): GPU-only, per-frame, cache-exempt, default off.
  `D.Models.undergrowth(obs, eye)` (`drive-models.js`) runs in the GPU object pass right after the natural-tree swap:
  kit.bush blob -> 2-4 leafy clusters (role 4, inside the blob's footprint); each vergeFoliage plant (two lobes, grouped by foliageId)
  -> bush 45 % / fern + tuft 30 % / three tufts 25 %, plus two tufts along the verge within 60 m (offsets only away from the road;
  road direction recovered from the lobe pair). Ids from sizes/foliageId, never position (world moves under the eye).
- Shader (natural copy only): role 4 = bush leaves (kk = bush radius for crown shading, fixed 9 cm leaf cells); roles 5 fern / 6 grass =
  one open funnel (kind 8, no caps), `underCut()` keeps 7 fronds with leaflet notches / 17 pointed blades of random height; through a
  gap you see the funnel's far side. Tree sub-toggles (see-through, translucency) apply to bushes too.
- Placement option (world-grid scatter) NOT built: waiting on Anya's "back to back curves" answer.
- OBSERVED: TS-undergrowth 5/5 (off pins, recipe + edge clearance >= .3 m, shift-invariance, GPU swap restores, button); TS-tree-style 8/8.
  Forest bench pose: 352 undergrowth pieces replace 174 verge lobes + bushes.
- Not yet: look shots (`trees-look/under1`, KEY=undergrowth VALS='[false,true]'), bench cost.
- OBSERVED + FIXED (9546982): the tile world turns about the car on bends (a plant's lobe line turned 16.8 deg over 280 m), so layouts
  in frame axes rotated (limbs, leans, clusters, leaf cells swimming). Now each natural tree / bush takes the road direction at it
  (`D.Models.roadYaw(arc,x,y)` via A.frame, or the verge lobe line) as pose.x; card view picked relative to it. After: road-relative
  cluster angle spread 0; A.frame vs lobe line agree within 0.7 deg. Probe: scratchpad rot-probe2.js (tiles + endlessRoad, swiftshader).
- Placement: Anya's goal (11-29) = trees still there when you yaw away and come back. Already true (still road built once; tiles seeded
  per tile key). World-grid scatter not needed for it; parked.

**▶ RESUME (11-29 ~03:00 UTC): step 1 DONE and pushed (fb0e7f5); next = step 2 undergrowth, plan first (pseudocode to Anya before building).**
- Anya's verdict on step 1: "this is good". Phone (18 Pro Max): 100 fps / 11.2 ms with natural trees on (her screenshot, 11-29).
- Options built (all GPU-only, per-frame, default off, buttons in Scene > Objects after "leafy foliage"): `treeStyle` classic|natural
  ("natural trees"), `treeWedges`, `treeSeeThrough`, `treeTranslucency` (sub-toggles, natural only). Plus ambient value 10000
  ("noon 10 klx (testing)"; use exposure mode auto, adapt starts blown out).
- Look fixes after Anya's phone review: ported the demo's per-leaf shading + normal jitter (first port missed them: "smooth from
  outside"); no leaf holes on downward faces / conifer insides ("mesh from below"); staggered rounded leaf cells (squares read as
  tiles at noon); see-through opens a third as often on downward faces.
- Shader: everything lives in `naturalFragment()` (`drive-three-objects.js`), uniform `treeFx` = [wedges, see, translucency].
  GLSL twins of `wedgeGap`/`seeOpen` are in `drive-models.js` (same constants) so the baked cards match; cards baked per
  wedges/see combination (`naturalCards` map). Translucency = text patches inside shade()'s two light loops (natural copy only).
- Not measured: cost of wedges/see-through (they reveal surfaces behind gaps). Bench before calling them cheap.
- Open look items: see-through holes from below read slightly ring-like; translucency not yet seen working (no lamp behind
  trees in my shots); conifers could still use droop/variety.
- Anya's placement question (11-29, answered, not built): trees are placed along the road (`drive-scenes.js` l.257, two rows,
  nothing behind them; seeded so they already "remember"). Proposed: hashed world-grid scatter (cells keyed by world
  coordinates, hash decides tree/species/height, generated only inside the view cone, distance check against ALL nearby road
  sections so back-to-back curves don't put trees on the road). Own option, design pass with step 2. Her sentence "so if we go
  through back to back curves" was cut off: ask what she wants to avoid.
- Tests: TS-tree-style 8/8 (classic pinned to eed5ae7 hashes, recipes, CPU cone, bake edges, swap, cards, button, sub-toggles).
  Gate map: drive-models.js and drive-three(-objects|-models).js -> TS-tree-style. Known pre-existing failures: cache-key gpuStages,
  catch-ignore drive-bench, t3-ui-jsdom, node:all.
- Tools: `trees-look.js <port> <out> "dist:t,..."` (env EXTRA = options from load, SESSION = after) shoots classic vs natural;
  `trees-measure.js` (env VARIANTS). Server: `python3 tests/serve.py 8992` from the worktree. Comparison sheets via
  `~/.venvs/gguf-tools/bin/python3` (has Pillow).

**Step 1 progress (11-28 late, uncommitted until noted):** option `treeStyle` classic|natural built (GPU-only, per-frame).
- Where: `D.Models.SPECIES` / `naturalTree` / `coneHit` / `bakeNaturalCards` (`drive-models.js`, after classic `tree()`);
  `naturalFragment()` + bucket `NT-tree` + kind 8 cone (`drive-three-objects.js`); `bakeNaturalTrees` (`drive-three-models.js`);
  CPU cone in `hitObj`/`boundOf` (`drive.js`, needed by the bake). Test `TS-tree-style` 6/6; gate map: drive-models.js and
  drive-three(-objects|-models).js.
- Plan changes Anya was told about: cards stay unfiltered (the alpha channel is also the material id; blending invents both),
  at 128×256 instead of 64×128; card frame 9 × 12 m (classic 7.2 × 9 clipped the new crowns). Shade (leaf bend + inner
  darkening) is baked into the card's id channel (id + 1 + 0.9·shade), so cards match near trees at the handover.
- Added after the first look: conifer needle layers are open underneath (role 3: the shader skips the floor and takes the
  inside, with holes everywhere) and each layer leans ≤4° and varies ±10 % in size; first version read as a pagoda.
- OBSERVED: classic objectFragment, leafyFragment and the classic card atlas hash identical to eed5ae7 (same page code, both checkouts).
- OBSERVED (Mac 1600×900, forest bench save, `trees-run3/`): frame 29.75/30.42 ms classic vs 29.28/29.37 natural; object stage
  14.9/16.0 vs 14.0/14.3; lit layers/px 1.78 vs 1.64; traced layers/px 10.3 vs 9.1. Natural costs no more; "cheaper" is inside
  classic's own drift (0.7 ms). The "all cards" rows in that run are void (the script's TREE_COUNT hack is overridden by treeNear).
- Natural bake: ~0.5 s once on the Mac (node), the first time natural turns on. INFERRED: a few × on phones; worker if it stutters.
- Screenshots: `trees-look/` (lit3 = latest). Known look issue: right under a verge conifer you see up into dark stacked layers.
- Not done in step 1 yet: leaf translucency (backlight), a UI control, phone run.


## `density` never changed the forest's tree count (OBSERVED in code)

- Forest scene trees come from `SCENERY.forest.roadside` in `js/drive-scenes.js` (~l.214, l.258–270): a sweep every
  3.2–7.2 m on both sides, 60 % chance of a second row, thinned/extended only by `treeRate` (1 by default).
- `density` feeds `vergeFoliage()` (l.16–33: the leafy low verge bushes, `30 × density` per side) and `wildChunk` (road scene with
  `wild`). The registry rule `densityUsed` (`options-registry.js` l.115) says the same.
- `samples/bench/forest.json`: scene forest, tiles on, endlessRoad off. The tile-world tree loop (`drive-anim.js` l.864) needs
  biome props (`bp`), which are null with endlessRoad off. So the bench forest's trees are the roadside sweep.
- So the bench row "density 3 → 1" changed only the verge bushes. It says nothing about whether tree count drives cost.
  **Retracts the inference in HANDOFF-trees-road.md** ("density 3 → 1 barely moves it, so maybe the cost isn't the count").

## There are two tree bodies, and the detailed one already does the demo's LOD (OBSERVED in code)

- Primitive body (`kit.tree`, `drive-scenes.js` l.87): one trunk cylinder + three foliage ellipsoids. The "lollipop".
- Detailed body (`detailedModels` or `leafyFoliage` on, not on the pass; `drive-three-objects.js` l.201–214):
  - near: `D.Models.tree()` (`drive-models.js` l.47) = trunk + 6–8 branch cylinders + 6–8 foliage ellipsoids (13–17 objects per tree),
    for the nearest `TREE_COUNT` 128 trees within `TREE_DISTANCE` 140 m;
  - far: an impostor card (`kind 5`), picked from an 8-azimuth × 3-variant relightable atlas baked once (`bakeTree()`,
    `drive-three-models.js` l.127; 64×128 per view, stores normal + depth offset + material);
  - an 8 m cross-fade where both are drawn.
- That is the same near-mesh / far-impostor scheme as uno-com-escada at the LOD level. What differs is the tree itself (see the uno-com-escada section below).
- The bench forest has `detailedModels` and `leafyFoliage` on, so the measured tree cost is the detailed body.
- `objectWork()` counts neither: near trees are kinds 0/2/7, cards are kind 5; the `maskMode 3` output exists only in kind 4.

## Next (superseded by run 1 below)

- Headless count at the bench pose: `prototype.nearTrees` / `farTrees`, objects per kind, with and without trees.
- Layers per pixel for trees, and the pixel/count split.

## What uno-com-escada does for vegetation (read 11-28; PolyForm Noncommercial: techniques only, no code copied)

The repo holds three versions (Fable 5.2, Opus 5.5, GPT-6.2 Astra), each one WebGPU page. Read: Fable's `33_veg_*.js` + `veg_*.wgsl`.
All rasterized triangle meshes, lit by one sun; nothing ray-traced per pixel like ours.
- Trees: 6 archetypes (large, round, tall, palm, small understory tree, big shrub). Trunk = a tube whose cross-section has lobes
  that twist slowly with height (irregular silhouette, not a cylinder), flared roots. Branches = thinner tubes.
- Canopy = many small leaf-spray cards (2 segments, drooping) at the branch ends, normals bent outward from the canopy centre
  (so the crown shades like one soft volume), per-vertex ambient occlusion (darker inside), tint varied per branch.
  Inner leaves aren't generated.
- Very close: one quad per individual leaf, leaf shape and veins computed in the shader. Leaves sorted by a random phase so
  far blocks just draw a shorter prefix of the buffer (density fades with distance at no cost).
- Leaf textures: an atlas drawn at startup with canvas 2D paths (leaf sprays, palm frond, fern, grass strip), with mipmaps
  that preserve alpha coverage (cut-out foliage doesn't thin away at a distance).
- Understory near the track only: shrubs, ferns, grass clumps. Grass = rings of instances round the camera (fine blades
  ~180/m² up close, sparser blades to ~30 m, tuft cards beyond), culled per block on the CPU.
- Far: impostors, drawn front to back.

INFERRED: their speed comes from rasterizing (each triangle covers only its own pixels; the depth test rejects hidden ones before
shading), plus a strong desktop GPU (target M4 Max at 2560×1440). In our renderer each extra card or blob is another
screen rectangle that ray-traces and fully lights every covered pixel, so their leaf-card count would be expensive here as is.

## Run 1: count vs layers (Mac, 1600×900, forest bench save + bench PROFILE, 11-28) — `trees-measure.js`, `trees-run1/rows.jsonl`

Scratch script, no repo code changed. Real = 60 uncapped frames. "Rects/px" = object rectangles that ran a trace, per screen pixel;
"lit/px" = fragments that hit and ran the full lighting, per screen pixel (both counted additively with depth test off, so every
shader run counts). Objects = synced stage ms (a share, not a real cost). Objects-stage noise: baseline 14.3 vs "again" 16.6.

| variant | real ms | objects | near/far trees | instances | rects/px | lit/px | covered |
|---|---|---|---|---|---|---|---|
| baseline (near 128 cap → 80 in range) | 29.9 | 14.3 | 80/89 | 1552 | 10.3 | 1.78 | 44 % |
| trees off | 21.5 | 4.6 | 0/0 | 108 | 0.16 | 0.005 | 0.4 % |
| near trees 64 | 30.2 | 14.2 | 64/106 | 1329 | 10.5 | 1.73 | 44 % |
| near trees 32 | 29.5 | 14.1 | 32/138 | 914 | 11.2 | 1.58 | 44 % |
| near trees 0 (all cards) | 26.9 | 11.0 | 0/165 | 645 | 13.2 | 1.01 | 43 % |
| leafy off | 29.2 | 14.4 | 80/89 | 1205 | 9.1 | 1.83 | 41 % |
| models off | 29.8 | 14.5 | 80/89 | 1564 | 10.3 | 1.78 | 44 % |
| headlamps off | 21.5 | 13.7 | 80/89 | 1552 | 10.3 | 1.78 | 44 % |
| headlamps off + trees off | 14.1 | 4.4 | 0/0 | 108 | 0.16 | 0.005 | 0.4 % |
| baseline again | 30.5 | 16.6 | | | | | |

OBSERVED:
- Trees cost 8.4 ms of a 29.9 ms frame here (−28 %), almost all in the objects stage.
- Halving the detailed trees (80 → 32) changes nothing (29.5 ms, within noise). Only all-cards moves it (−3 ms).
- The 165 cards alone cost ~5.4 ms (all cards 26.9 vs trees off 21.5).
- Rectangles stack ~10 deep per screen pixel; ~1.8 lit hits per pixel, i.e. ~4 lit layers wherever objects cover.
- "models off" doesn't change the trees: with `leafyFoliage` on, `update()` still swaps in the analytic trees
  (`drive-three-objects.js` l.201, `detailedModels || leafyFoliage`). The lollipop only shows with both off.
- Screenshots: at this night pose all-cards looks almost the same as baseline; card edges are blocky (64×128 nearest filter).

INFERRED (a 2-number fit on 4 rows, Mac only, check before quoting): tree objects ms ≈ 0.13 × rects/px + 4.8 × lit/px.
It predicts leafy off (9.8 vs 9.8 measured) and near-32 (8.9 vs 9.6). So **the cost is lit layers, i.e. overlap, not tree count
and not the traced misses**: ~85–90 % of the tree cost is fragments that hit and run the full lighting, mostly hidden behind
other blobs. Shade-once would cap lit layers at coverage (0.44/px instead of 1.78), a ~4× cut of the dominant term.

## Run 2: where the object pass's time goes (Mac, same save/pose, GPU timer query, 20 renders × 3 rounds, median) — `trees-split.js`, `trees-run2/rows.jsonl`

The captured object scene rendered alone into a 1600×900 target three ways: **full** (as shipped), **stop after hit** (`maskMode 1`:
trace + depth write, then return before lighting; ≈ the first pass of shade-once), **stop at entry** (return at the top of main:
rasterizing the rectangles only).

| variant | full ms | stop after hit | stop at entry | lighting (full − hit) | trace (hit − entry) |
|---|---|---|---|---|---|
| baseline | 7.24 | 2.04 | 0.09 | **5.2** | 1.95 |
| baseline again | 7.24 / 7.31 | 2.02 | 0.09 | 5.2 | 1.93 |
| all cards (near 0) | 4.20 | 1.84 | 0.10 | 2.4 | 1.74 |
| leafy off | 6.6 | 1.66 | 0.07 | 4.9 | 1.59 |
| trees off | 1.2–1.5 | 1.2–1.5 | 0.02 | ~0 | ~1.3 |

OBSERVED: ~72 % of the object pass is the lighting that runs after a hit; ~27 % is the trace itself; rasterizing the rectangles
is ~1 %. The leafy cutout costs ~0.4 ms of trace here. First round of each mode is a slow outlier (dropped by the median).
Unexplained: instance counts read 751 for both "trees off" and "leafy off" in this script (run 1 read 108 / 1205) even after a
30-frame settle; the timings look consistent with the right scene (trees off: entry 0.02 ms), but the count is not trusted.

INFERRED (estimate, not built): shade-once ≈ first pass 2.0 + lighting 5.2 × (0.44 / 1.78 lit layers) ≈ 1.3 → ~3.3 ms vs 7.2,
before the cost of writing and reading the extra per-pixel buffer. Roughly a 2× cut of the object pass on the Mac. Lighting
not being the traffic-lamp loop (headlamps off barely moves objects) means it's own lamps / shadow maps / scatter per hit.

## GPU lock (from the halo session, 11-28)
Every headless GPU timing run from this worktree goes through the shared lock (lives in /tmp; the script is uncommitted on the
halo worktree, so call it by full path): `node ~/Projects/flux-hdr-spike/tools/gpu-lock.js run "<label>" -- <command>`.
`... gpu-lock.js status` shows the holder. Runs 1–2 above predate the lock (the GPU was handed over by Anya).

## Phones, bench v4 (12a122e, 11-28 ~20:18 UTC) — `flux-bench-oldphone-v4-2026-11-28.json` (12 Pro Max, 856×482), `flux-bench-newphone-v4-2026-11-28.json` (18 Pro Max, 880×494)

Forest, real ms (Δ vs baseline):

| step | old phone | new phone |
|---|---|---|
| baseline | 66.8 | 15.8 |
| trees off | 54.1 (−12.7) | 9.6 (−6.2) |
| all tree cards (treeNear 0) | 55.7 (−11.1) | 12.3 (−3.5) |
| object lighting skipped | 57.2 (−9.6) | 12.0 (−3.8) |
| leafy off | 66.4 (−0.4) | 13.7 (−2.1) |
| density 1 | 66.0 (−0.8) | 14.0 (−1.8) |
| baseline again | 66.7 | 15.4 |

OBSERVED:
- Old phone: all-cards gets 87 % of the trees-off saving (11.1 of 12.7 ms). The 165 cards cost ~1.6 ms there; the ~80 near
  detailed trees cost ~11 ms. On the Mac it was the other way round (cards 5.4 of 8.4 ms). The old phone is bad at the detailed trees.
- Old phone: skipping object lighting saves 9.6 ms; skipping the near detailed trees saves 11.1. So on the old phone the near trees
  cost more than lighting alone: their trace cost matters there too (INFERRED: ~15 primitives × overlapping rectangles per tree).
- New phone: trees 6.2 ms, cards ~2.7, lighting ~3.8. Leafy off / density 1 at −12/−13 % are bigger than v2/v3 (−6/−7 %); the new
  phone is noisy (drift ×0.97), treat as within noise until repeated.
- Aside, not trees: city "models off" is −19 % on the old phone but +17 % on the new phone (v2/v3: −3 % / −5 %). Unexplained.

INFERRED for Anya's tiers: on the old phone today, `treeNear 0` (or a small number) is a nearly free tree tier that she judged
visually close at night. Shade-once would save at most the lighting share (9.6 ms upper bound, all objects), and less than that
in practice; on the old phone the bigger lever is fewer detailed near primitives.

## Gate on 12a122e + tree-cost-lab (11-28)
- `gate --touched --base halo-perf` (under the GPU lock): 203 tests, 4 not clean. Mine: `cache-key-coverage` (treeNear needed an
  exemption like detailedModels: read from V.p every frame) → fixed in TR2. Pre-existing on eed5ae7 (checked in a base worktree):
  `catch-ignore-audit` and `node:all` (two unexempted catches in drive-bench.js; same lines, shifted +2 by the v4 comment),
  `t3-ui-jsdom` (jsdom not installed), `cache-key-coverage` also flags `gpuStages` on the base. BEN-benchmark 7/7 incl. the new checks.
- `tree-cost-lab.html`: a standalone mock for Anya (look vs cost of six tree builds, drawn the drive's way: rectangle per piece,
  trace, light). Its cost line is a rough weighting (28 % trace / 72 % lighting from run 2), not a measurement of the drive.
