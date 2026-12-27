# Oncoming halo performance, before any WebGPU port (2026-11-27)

Exploring mode. Untracked: not committed to any branch yet.

Question: where does the drive's time go when the oncoming air beam (traffic halo) is on, and would a WebGPU
compute port of the table build help? Handoff item 3 in `experiments/hdr-headlamp/README.md`.

## How it was measured

`halo-ablate.js`: Playwright, headless Chromium, ANGLE Metal on the Mac M4. It loads a `flux-state` save, pauses,
and changes one option per variant. For each frame it does a 1 px readback sync, calls `RF.DriveAnim._.frame()`,
then syncs again, and keeps the median of 20–30 frames. The halo build time is the existing `SL_HALO_TIMING` hook (`halo.ms`).
Single runs, no repeats: treat differences under ~1 ms as noise. Mac numbers only; nothing here was measured on a phone.

```
CW=856 CH=482 NF=20 node halo-ablate.js <port> save-crawl.json out.jsonl   # VARS='[["name",{opt:val}],...]' to pick variants
```

Saves: `save-low.json` = Anya's "(1)" (looks good, 75 fps on the Mac per Anya), `save-crawl.json` = her "(2)"
(crawls even on the Mac), `save-full.json` = her full-quality one (not timed yet).

## Results (OBSERVED, Mac, 856×482 unless noted)

Crawl save (16 lamps, 32 bins, haloDiv 1.4, table 512×345, cull off):

| variant | frame ms | halo build ms | passes |
|---|---|---|---|
| baseline | 91.5 / 93.6 (two runs) | 74.7 / 75.9 | 16 |
| halo off | 16.6 | — | 0 |
| cull fast | 35.5 | 18.0 | 10 |
| cull exact | 94.9 | 76.5 | 16 |
| haloDiv 2 (428×241) | 64.1 | 46.6 | 16 |
| haloDiv 4 (214×121) | 32.4 | 15.6 | 16 |
| 12 bins | 48.2 | 31.2 | 16 |
| 2 cars (4 lamps) | 36.2 | 19.6 | 4 |
| haloDiv 4 + cull fast | 29.0 | 8.5 | 10 |
| crest occlusion off | 69.0 | 53.5 | 16 |
| the 11 other feature toggles | 89.8–94.4 | 73–77.5 | 16 |

Save (1) (4 lamps, 12 bins, table 214×121):

| variant | frame ms | halo build ms |
|---|---|---|
| baseline | 22.1 | 4.9 |
| halo off | 12.3 | — |
| the 4 newer features off (moment, crossing refine, refine neighbour, cone-equi) | 19.8 | 2.4 |
| shadows off | 19.6 | 5.2 |
| crest occlusion off | 23.1 | 5.0 |

(An earlier save (1) sweep ran on a 564×317 canvas by accident: `low.jsonl`. Same pattern.)

## What it shows

- OBSERVED: the crawl save's halo build scales close to linearly with cells, with bins, and with lamps.
  It is fragment-bound arithmetic, not draw-call overhead:
  boxes × lamps × steps ≈ 512·345·32 · 16 · 6 ≈ 540M integrand evaluations per frame.
- OBSERVED: `scatterCull: fast` cuts the crawl build 76 → 18 ms; `exact` cuts nothing here. Skipping work is the lever.
- OBSERVED: the swarm's four newer features cost ~2.5 ms of build on save (1) and are noise on the crawl save.
- OBSERVED: on save (1) the halo is ~10 ms of frame but only ~5 ms of build. INFERRED: the rest is outside
  the build (the table lookup in every scene shader, or the polar table). Not yet split.
- Polar: `msPolar` ≈ `halo.ms` in every crawl row, yet turning polar off saves nothing. INFERRED: the polar
  timer's readback waits for all the queued screen-table work. Don't trust that split.
- The screen table is width-clamped: 512 × 32 bins = 16384 = MAX_TEXTURE_SIZE, so haloDiv 1.4 at 32 bins gets
  fewer cells than it asks for. A WebGPU 3D texture or storage buffer removes that wall.
- Shadows cost ~2.5–3 ms on save (1). Anya: 512×512 maps look nearly the same, so low settings could drop resolution further (backlog).

## Build vs read split (OBSERVED, Mac, 856×482)

`halo-ablate.js` serves a patched `js/drive-three.js` to the test browser only (page.route). Two switches:
SL_HALO_FREEZE = build once, then keep reading without rebuilding. SL_HALO_NOREAD = rebuild every frame, lookup off.

| save | on | freeze (no build) | noread (no read) | off |
|---|---|---|---|---|
| (1) | 21.5 / 21.4 | 16.7 | 20.6 | 12.3 |
| crawl | 88.6 / 88.7 | 20.7 | 87.9 | 16.3 |

Solving on − off = build + read + X, freeze = off + read + X, noread = off + build + X:

| save | build | read | X (on whenever the halo is on, in neither) |
|---|---|---|---|
| (1) | 4.8 | 0.9 | 3.5 |
| crawl | 67.9 | 0.7 | 3.7 |

- The **read is cheap** (< 1 ms). This retracts Claude's earlier theory that the scene shaders reading the table were the other half.
- The build is the only part that scales with settings.
- X ≈ 3.6 ms is a fixed cost that comes with the halo being on.
  Follow-up on save (1), table frozen (`split-x-low.jsonl`): freeze 16.0, + cone pass off 16.0, + shadows off 14.5, + polar off 16.3,
  + crest off 16.8, halo off 12.1. So ~1.5 ms is traffic shadows; cone, polar and crest move nothing on their own.
  INFERRED: crest off alone may not stop the crest height map, because shadows on also builds it (SMF fallback, `drive-three.js` ~l.444).
  The other ~2.4 ms is still unattributed; a per-stage readout should find it.

## Old phone (OBSERVED by Anya, 2026-11-27, fps counter)

- Scatter beam (halo) off: stable 25 fps. With heavy traffic: 20. Heavy traffic with lit surface sheen off: 26.
- Everything off (trees, oncoming traffic and their beams): 35 fps max.
- Save (1) with the halo on: ~15 fps (her earlier estimate). INFERRED: halo ≈ 66 − 40 ≈ 26 ms per frame on the old phone.
- Goal (Anya): 20 fps stable on the old phone with the halo on. Full 30 fps would need a whole-app WebGPU port, if that.

## New phone (OBSERVED by Anya, 2026-11-27)

- Low traffic halo + heavy traffic (3 cars / 300 m): 50–60 fps.
- Scatter beam quality high: 30 fps. xhigh: 13 fps.
- Wet road on (streaks + bounce) and our air beam at max: 10 fps. Everything on except supersampling: 7 fps.

- Reference look (OBSERVED by Anya, new phone, 2026-11-27 9:31): "looks excellent" on the mountain pass where the bins
  don't line up with the elevation (bins are most visible there). 24 fps, 40.9 ms mean, 52 ms p95, phone warm.
  Settings: range 400 m, 12 bins, table 1/2.8, near quality x1, cone-clipped equiangular on, crossing refine 32,
  neighbour bin refined, moment on, polar off, crest on, jittered, blur medium, depth blur off, cone pass 2,
  traffic shadows all cars 1024×512, road + object shadows on, edge 2x2, interpolated motion, cull fast, gain x4, glare dry-low.
  Correction (Anya, 9:41): it sits around 50 fps; the 24 was a dip at the moment of the screenshot.
- Polar comparison, same pose (Anya's screenshots 9:38–9:39): per-lamp polar shows fine radial streaks in the beam and a dark
  shaft behind the utility pole. Auto 64×16 is smooth and soft. Off shows blockier screen-table cells. Anya: crossing refine and
  polar are pricy, and polar is "arguably wrong unless the polar table is crazy big".
  The pole shaft: the pole occludes the oncoming beam in the fog (traffic shadows with object casters on). OBSERVED in the
  screenshots; the mechanism (shadow maps sampled in the halo march) is INFERRED from `useSm` in the build.

- Polar grid visibility (Anya's screenshots 9:50/9:52, 4 bins, blur off): auto 64×16 shows radial spokes around the lamp;
  auto 512×64 shows chevron/stair bands across the road. Anya: polar "really chops up the beam" even when finer, and needs blur + more bins.
  INFERRED: any fixed grid (screen cells or polar cells) prints its own shape when the glow has detail finer than the grid.
  The fixes are more cells (cost), blur (softness) or jitter (noise).
  Candidate pattern for the port: temporal accumulation (jittered sample positions per frame, blended with previous frames and
  reprojected), as Wronski 2014 / Frostbite 2015 do for froxel fog. That gives fine effective resolution from a coarse, cheap table.
  The air-beam table's 8-version cycle (scatterCycle) is a non-reprojected cousin of this already in the repo.
  OBSERVED in code: the halo's `haloJitter` is spatial only. 'interleaved' gives neighbouring cells different step offsets
  (2×2/3×3/4×4 pattern) and the blur averages them. 'jittered' adds a fixed hash of cell/slice/step, so it does not change per frame.
  Temporal accumulation would vary the offsets per frame and average over frames instead of over neighbours.
  It can be prototyped in WebGL first (a history texture + a blend pass); it does not need the port.

## First phone readings of the GPU stage readout (OBSERVED by Anya, 2026-11-27 11:13 pm, halo-perf 6ad4815, same paused pass pose)

| stage (ms, mean of 10 probes) | new phone 880×494 | old phone 856×482 |
|---|---|---|
| crest map (all work since frame start, incl. CPU update/shading) | 5.5 | 9.7 |
| halo total | 4.6 | 5.6 |
| · shadow maps / screen / polar | 1.3 / 3.3 / 0.0 | 1.3 / 4.1 / 0.1 |
| scene | 3.8 | 19.7 |
| objects | 2.6 | 16.7 |
| compose / final | 0.4 / 0.3 | 1.7 / 1.0 |
| sum = probe | 17.2 | 54.5 |
| app readout: fps, frame, main | 62.5 fps, 16.4, 9.2 | 17.2 fps, 59.2, 23.8 |

INFERRED: on the old phone at this pose, the halo is ~10% of the frame. Scene + objects ≈ 36 ms are the cost.
This retracts Claude's earlier "halo ≈ 26 ms on the old phone", which came from fps differences between runs with
different settings. 20 fps = 50 ms, so ~4.5 ms has to go, and scene/objects is where it is.
The "crest map" lap also holds the frame's CPU-side update and shading (there's no separate 'prep' lap unless the air table is on),
so it needs splitting before it can be read as the crest pass.
Settings of this run: not recorded yet (ask Anya).

Second reading (11:17 pm). Save: `flux-state-straight-0m.json` = pass, straight tile at 0 m, objects off (people/animals/signs/
posts/veg/powerlines), foliage density 0.5, traffic density 1, 4 halo cars, 12 bins, div 2.8, polar off, refine 32, moment on,
cull fast, traffic shadows all 512², road + object shadows on, glare off. Nearest oncoming car at 16 m, 12° off.

| stage (ms) | new phone 880×494 | old phone 856×482 | old/new |
|---|---|---|---|
| crest map (+ frame CPU) | 2.2 | 6.7 | 3.0× |
| halo total | 5.3 | 15.4 | 2.9× |
| · shadow maps / screen | 0.6 / 4.6 | 1.3 / 13.8 | |
| scene | 3.3 | 18.5 | 5.6× |
| objects | 0.5 | 3.2 | |
| compose / final | 0.3 / 0.4 | 1.2 / 1.0 | |
| sum = probe | 12.0 | 46.1 | |
| app: fps, frame, main, p95 | 90.9, 11.2, 5.3, 21 | 20.4, 47.4, 17.7, **1902** | |

- Anya: the halo climbs quickly with more cars. INFERRED: halo screen ∝ lamps × cells in their footprint. A car at 16 m covers a big part of the screen.
- With objects off, the old phone's two big stages are scene (18.5) and halo screen (13.8). Scene is 5.6× slower than on the new phone while the halo is 2.9×.
  INFERRED, untested: the ground shader loops over every traffic lamp with shadow-map lookups, and the old GPU suffers more there
  (register pressure from the big uniform arrays is one theory). The scene pass is one draw, so splitting it means toggling options, not adding laps.
- p95 1902 ms on the old phone: a ~2 s hitch somewhere in the window. Anya: probably her pausing and unpausing to match the scene.

Toggle round (11:24–11:29 pm, same save, one toggle at a time; car positions differ run to run because the scene can't be frozen).
Correction (Anya): all 5 runs had crossing refinement at 128, not the 32 in the save file, so the halo numbers are inflated by that.
Anya: a loaded state starts paused and has to run a while for the readout to collect and settle, so it isn't a frozen scene for timing.

| old phone (ms) | crest | halo (screen) | scene | objects | sum | fps |
|---|---|---|---|---|---|---|
| rerun, clean pause | 7.9 | 25.6 (24.3) | 19.3 | 3.1 | 58.3 | 16.9 |
| surface sheen off | 7.6 | 21.3 (19.9) | 17.2 | 2.7 | 51.4 | 19.2 |
| lamp pitch off | 7.5 | 25.1 (23.9) | 17.3 | 3.3 | 55.5 | 16.7 |
| 11:28 pair, toggle unknown (ask) | 7.4 | 23.9 (22.5) | 16.5 | 3.3 | 53.3 | 17.9 |
| traffic beams off (playing) | 0.4 | 0.1 | 22.0 | 5.2 | 30.9 | 29.4 |

New phone across the same runs: crest 2.2–2.4, halo 5.5–5.9, scene 2.7–3.0, sum ~12. With traffic beams off: scene 4.8, sum 7.6, 125 fps.

- Scene stays ~17–22 ms on the old phone even with traffic beams off. So it is NOT the traffic-lamp loop; that theory is dropped.
  Sheen and pitch move it by ~2 ms at most, inside run-to-run noise.
- "crest map" falls to 0.4 with traffic beams off. So ~7.5 ms on the old phone is the crest height map plus shadow setup that only
  runs with a halo (crest occlusion on; shadows on also builds it), not frame CPU.
- Halo screen on the old phone varies 14–24 ms run to run (car positions).
- INFERRED: old-phone budget at this save ≈ crest 7.5 + halo 20–25 + scene 17–22 + objects 3 + compose/final 2.5.
- Reproducibility fix: save a state once and load that file on both phones (Performance > Debug > Load state).
  Loading re-seeds traffic deterministically at the saved spot, so both phones see the same cars.

## "Time this frame" resolution sweep (OBSERVED by Anya, 2026-11-27 11:43–11:45 pm, halo-perf 011729d)

Pose: the straight-0m save loaded, nearest oncoming car ~16 m. Anya: crossing refine 32, and the scatter table set to 1/1.8
(haloDiv 1.8, ≈2.4× the cells of the save's 1/2.8). So the halo here is the fine-table case.
Anya: "Time this frame" reads about 1.5–3× slower than a real run. INFERRED causes: the per-stage syncs stop CPU and GPU from
overlapping and add a flush per lap, and an iPhone GPU probably drops its clocks while it idles between the synced bursts.
Use the stage numbers as proportions, not as absolute frame cost.
Each cell: mean over 64 renders of one pose. Old phone in **bold**.

| ceiling (sim) | crest | halo screen | scene | objects | compose+final | sum |
|---|---|---|---|---|---|---|
| 1600 (old 856×482 / new 880×494) | **14.3** / 3.8 | **69.6** [57–77] / 9.0 | **28.9** / 3.9 | **3.8** / 0.5 | **3.1** / 0.7 | **120.8** / 18.1 |
| 960 (same sims: ceiling above both) | **14.5** / 7.4 | **68.1** / 11.0 | **27.6** / 6.5 | **3.8** / 1.0 | **3.1** / 1.1 | **118.0** / 27.2 |
| 640 (640×360) | **12.1** / 4.3 | **50.8** [41–56] / 8.7 | **22.2** / 4.4 | **2.8** / 0.6 | **2.4** / 0.9 | **91.2** / 19.1 |
| 640 + SS2 | **13.1** / 5.0 | **51.7** / 9.0 | **23.1** / 4.9 | **6.0** / 1.1 | **2.8** / 0.9 | **97.4** / 21.1 |

- Old phone is repeatable: 1600 vs 960 is identical work (same sim) and gives 120.8 vs 118.0.
  New phone is NOT: 18.1 vs 27.2 for the same work. INFERRED: thermal/power state. Take new-phone numbers as best-of-several, or cool it first.
- Pixels ×0.56 (856×482 → 640×360) gives old-phone halo screen ×0.73, scene ×0.77, crest ×0.85. So the old phone is only partly per-pixel
  bound. Lowering resolution helps but won't reach 50 ms alone.
- At this pose the old phone spends ~58% of the frame in halo screen (51–70 ms) vs 9 ms on the new phone (7.7× slower; scene 7.4×).
- SS2 only doubles objects (the supersampled pass); everything else is unchanged.

## Table size and the real-speed line (OBSERVED by Anya, 2026-11-27 11:51–11:55 pm, 640×360, SS2, refine 32)

**CORRECTION (Anya, same night): the 8 screenshots are 4 pairs: (1) real run, old app; (2) timed, old app; (3) real run, new app;
(4) timed, new app. The "1/1.8 vs 1/2.8" reading below is RETRACTED.** The Frame-timing line in pair 1 was left over from the
11:45 640+SS2 tap (old phone sum 97.4 is that run exactly), not a table-size comparison. Corrected reading:

| | new phone | old phone |
|---|---|---|
| real run, app frame ms (old app / new app) | 11.4 / 11.5 | 48.0 / 55.9 |
| timed, synced stage sum (old app / new app) | 27.3 / 26.4 | 72.2 / 69.9 |
| synced ÷ real | 2.4× / 2.3× | 1.5× / 1.25× |
| new app "real speed" line | 3.5 ms (3.3× too fast) | 21.4 ms (2.6× too fast) |

- The real-speed line is broken on both phones: it reads 2.6–3.3× faster than the real frame. Candidate causes, not separated:
  the frozen traffic keeps every cache warm (shadow maps 0.1–0.2 timed vs 1.1–1.6 playing), and/or the single canvas-pixel read
  doesn't wait for the GPU on Safari. Replace it with real frames: time the app's own animation loop for a fixed window.


(RETRACTED, see the correction above) Old phone, Frame timing (synced): table 1/1.8 → halo screen 51.7, scene 23.1, crest 13.0, sum 97.4. Table 1/2.8 → halo screen 25.5,
scene 24.6, crest 11.3, sum 72.2. So halo screen ∝ cells, about 2.0× for 2.4× the cells.
New commit, old phone: synced sum 69.9, real speed 21.4 [21.1–21.7] ms ("3.3x slow"). But the same pose PLAYING ran at frame 55.9 ms (18.9 fps).
And the fps counter jumped to 125/333 fps after a timing run (Anya: "outrageously inflated").
- INFERRED: timing renders feed the fps / frame stats; they should be reset after a run (bug, mine).
- INFERRED: real speed < playing because a frozen pose hits every cache. In the synced run shadow maps read 0.1–0.2 vs 1.1–1.6 while
  playing (BJ1 shadow cache), and the crest map, air table and tiles are cached too. Driving pays those misses every frame.
  So "real speed" is the cached floor, not the driving cost. Fix idea: advance the pose slightly per render (as bench() does).
- Objects (OBSERVED in code, js/drive-three-objects.js): objects are ray-traced in the fragment shader. Each draws a proxy box, every pixel
  intersects the shape, writes gl_FragDepth and discards misses. Writing depth per pixel and discarding switch off early depth rejection
  (and Apple's hidden-surface removal), so every covered pixel of every overlapping object runs the full lit shader.
  Candidates: a depth-only prepass (the cheap trace already exists as maskMode) then shading only where depth matches;
  tighter proxies; front-to-back order; objects not supersampled on weak devices (SS2 doubles objects: 2.8 → 6.0 ms, old phone).

## Open

- Backlog (Anya, 2026-11-27): a "crysis" preset for fun: crossing refine 2048, shadow maps 2048×1024, polar 1024×256,
  more than 32 bins, everything maxed. INFERRED walls in WebGL: HALO_MAX = 32 (shader arrays), and the screen table packs bins
  side by side, so 32 bins × 512 cells = 16384 = MAX_TEXTURE_SIZE. A 1024-wide polar table at 32 bins would be 32768 wide.
  Past 32 bins or 1024 polar needs array layers or a 3D texture, which the WebGPU port gives for free.
- CDF artifacts (`haloMoment: 'moment2'`, UI label "moment: CDF"). OBSERVED by Anya: weird artifacts, 2026-11-27 phone screenshot.
  INFERRED cause (Claude, from the code, untested): the second table stores the raw, prefix-summed Σw·s² in half floats
  (`m2bin`/`m2cum` are HalfFloatType), and the lookup gets the variance as E[s²] − E[s]² after differencing two prefix sums
  (drive-three-shaders.js ~l.164–173). At 100 m, s² ≈ 10⁴ while half floats carry ~3 significant digits (rounding step ≈ 4–8 at that size),
  so the variance of a ~30 m-wide bin (≈ 75 m²) sits near the rounding noise. That's cancellation in half precision.
  The value also overflows when w·s² > 65504 (s = 400 m range: s² = 1.6·10⁵).
  Fix directions: store central moments per bin, not prefix sums (Σw·(s − bin centre)², small numbers), or a 32-bit float target.
  To confirm: read back m2cum at an artifact pixel and compare against the CPU twin.
- Found in passing: `haloMoment: 'moment2'` does an unconditional `readRenderTargetPixels` every frame (`halo.m2dbg`,
  drive-three-halo.js), a pipeline stall that looks like leftover debug code. Not fixed.

- Where save (1)'s other ~5 ms goes (lookup vs polar). Needs GPU timer queries per pass on the Mac.
- Phone numbers: none yet. Mac-to-phone scaling is unknown.

## Stage sweep on the Mac, 856×482 (old-phone size), 2026-11-28 — `stage-sweep.js`, rows in `sweep-856.jsonl`

Exploring-mode readings, M4 / ANGLE Metal, headless. Each row = GST2 "Time this frame" (64 kept synced renders of one pose), one
option changed from the save. ms are synced stage means (inflated by the waits). "Real frames" is useless here: headless rAF caps it
at 60 Hz and it swung 11–20 ms between identical baselines, so only the stage columns count. Run-to-run noise (baseline vs
"baseline again"): ~±0.5 ms per stage, ~1.5 ms on the probe total.

| save | variant | crest | halo | scene | objects | probe sum |
|---|---|---|---|---|---|---|
| full | baseline | 5.6 | 21.5 | 5.5 | 3.0 | 38.0 |
| full | halo off | 1.3 | 0.2 | 5.5 | 4.3 | 13.8 |
| full | traffic beams off | 0.8 | 0.2 | 3.8 | 4.1 | 11.3 |
| full | crest+shadows off | 1.4 | 20.3 | 4.8 | 4.8 | 33.7 |
| full | signs off | 5.2 | 21.5 | 5.3 | 1.9 | 36.2 |
| full | SS2 | 5.5 | 21.2 | 5.3 | 4.3 | 38.6 |
| low | baseline | 5.2 | 6.1 | 6.9 | 3.9 | 24.7 |
| low | halo off | 1.1 | 0.2 | 5.2 | 4.4 | 13.4 |
| low | crest+shadows off | 1.1 | 5.0 | 5.9 | 5.2 | 19.6 |
| straight-0m | baseline | 2.7 | 7.3 | 4.7 | 1.1 | 17.1 |
| straight-0m | halo off | 0.3 | 0.2 | 4.0 | 1.2 | 6.9 |
| straight-0m | crest+shadows off | 0.3 | 6.3 | 5.1 | 1.6 | 14.8 |

sheen off, lampPitch off, leafy off, models off: every stage within noise (≤0.5 ms) on all three saves.

**OBSERVED:**
- On the Mac the halo is the frame: halo + the crest map it drags in = 27 of 38 ms on the full save, 11 of 25 on low, 10 of 17 lean.
- Crest occlusion + traffic shadows off removes the crest map (5.6 → 1.4, 5.2 → 1.1, 2.7 → 0.3; the ~1 ms left is in the same lap
  whatever the halo does) and barely moves halo screen (−1 ms). Saves ~4–5 ms per frame on the Mac. Look change: not checked yet.
- Traffic beams off cuts scene 5.5 → 3.8 and 6.9 → 3.9 on the Mac (the traffic-lamp loop in the road shader is ~30–45 % of scene
  here). This contradicts the phone reading "scene stays the same with traffic beams off": so either the old GPU's scene cost is
  something else, or that phone reading had another change in it. Needs a phone A/B with "Time this frame" on one loaded state.
- Objects are small on the Mac (1–4 ms). Signs are the biggest single object item (−1.1 / −1.4 ms). SS2 adds 1.3–1.6 ms to objects
  and nothing elsewhere. Halo off made objects *rise* 1.3 ms on the full save (reproduced in 3 of 3 halo/beams-off rows): INFERRED
  the halo's GPU work was overlapping or hiding part of the objects lap; untested.
- `objectWork()` returned 0/0 on every row. It is not broken: its trace-work output (`maskMode 3`) only exists in the SDF-model
  branch (`kind==4`, `drive-three-objects.js:38`); every other kind goes down the mask path and counts nothing. So it measures
  detailed models only, and none of those was in view. The object handoff overstated it; corrected there.

**So for the phones:** the Mac ranks the halo first by far. The old phone's extra pain (scene 5–7×, objects 6× vs the new phone) is
a GPU-specific disproportion the Mac can't show. The next phone A/B worth doing is traffic beams on/off with "Time this frame".

## Foliage + real frames on the Mac, 2026-11-28 — `sweep-trees-856.jsonl`, `sweep-trees-1600.jsonl`

`stage-sweep.js` with `UNCAP=1` (`--disable-gpu-vsync --disable-frame-rate-limit`): headless real frames are no longer capped at
60 Hz, so the "real" column is now usable. (A first attempt wrote junk at a 16×9 canvas: zsh doesn't word-split `$sz`, so CH was
empty. The script now refuses to run when the canvas doesn't match CW/CH.)

| save, size | variant | halo+crest | scene | objects | real ms (p95) |
|---|---|---|---|---|---|
| straight, 856 | bare (trees off, d0.5) | 10.5 | 4.8 | 1.2 | 5.6 (6.0) |
| straight, 856 | trees d3 + leafy | 10.3 | 4.7 | 1.6 | 5.5 (5.9) |
| straight, 856 | + detailed models | 11.4 | 5.0 | 2.5 | 6.9 (7.4) |
| straight, 856 | trees d3 leafy, oncoming headlamps off | 0.5 | 3.7 | 2.2 | 3.2 (3.6) |
| full, 856 | save (d3) | 26.8 | 5.4 | 3.0 | 25.8 (27.0) |
| full, 856 | trees off | 26.0 | 5.3 | 2.4 | 24.9 (26.3) |
| straight, 1600 | bare | 18.3 | 7.7 | 2.2 | 11.2 (16.6) |
| straight, 1600 | oncoming headlamps off (trees d3 leafy) | 0.5 | 5.4 | 3.8 | 3.7 (4.4) |
| full, 1600 | save (d3) | 39.1 | 10.4 | 4.6 | 49.8 (58.4) |
| full, 1600 | trees off | 38.6 | 10.4 | 3.5 | 48.5 (57.1) |

**OBSERVED (Mac):**
- Trees are cheap on the Mac: density 0.5 → 3, leafy on/off, or trees off all move the real frame ≤ 1.3 ms. Detailed models
  cost ~1.4 ms real at 856. This disagrees with Anya's informal phone finding ("trees and foliage really ate frames"): either the
  phone GPU is disproportionately bad at the object shader (it was 6× slower than the new phone there), or the phone test had
  other changes in it. Needs a phone A/B on one loaded state.
- On a flat road, oncoming headlamps (`trafficBeams`, the strip button) are 40–65 % of the real frame (5.6 → 3.2 ms at 856,
  11.2 → 3.7 at 1600). Off removes halo + crest map entirely and cuts scene by 1–2 ms.
- Synced stage sums overstate the real frame by 1.15× (full, 1600) to 3.2× (straight, 856): the sync costs about the same per
  stage, so light frames inflate most. Shares, not milliseconds.
- Anya's phone readout of 11-28 (new phone, straight, SS2) still shows the old "Real speed (64 renders back to back)" line, so the
  githack link predates `94cb263` (real frames). Its "GPU stages" line with headlamps off still showed halo 5.0: the every-8th
  ring keeps probes from before the toggle (INFERRED: not cleared on option change; minor fix).

## RETRACTION + forest scene, 2026-11-28 — `sweep-forest-*.jsonl`, `save-forest.json`

**Retracted:** "trees are cheap on the Mac" (section above). `save-full.json` loads the *mountain pass* road (mountainPass on), and at
its pose trees off removes 36 of 123 objects; screenshots with trees on/off look the same. That sweep measured a view with almost no
trees. `save-forest.json` = save-full with mountainPass and endlessRoad off, i.e. the forest scene: 1143 objects with trees, 88 without.

Forest, 1600×900, uncapped real frames (stable: baseline 63.5 ms vs "forest again" 63.8):

| variant | crest | halo | scene | objects | real ms (p95) |
|---|---|---|---|---|---|
| forest d3 (save) | 7.0 | 35.4 | 9.6 | 17.6 | 63.5 (72.6) |
| trees off | 4.3 | 35.3 | 9.9 | 3.8 | 50.5 (59.5) |
| density 1.5 | 7.3 | 35.5 | 9.8 | 17.5 | 63.7 |
| leafy off | 7.1 | 35.6 | 9.7 | 17.1 | 63.6 |
| detailed models off | 5.3 | 35.2 | 9.6 | 10.7 | 55.8 |
| oncoming headlamps off | 1.0 | 0.2 | 5.2 | 13.1 | 12.7 (14.2) |
| headlamps off + trees off | 1.0 | 0.1 | 6.4 | 4.2 | 6.5 (7.6) |

The 856×482 run of the same list is **not usable**: its first rows had compose/glare/final at 3–4 ms that fell to 0.6 later, and
baseline vs "again" differ by 14 ms (44.8 vs 30.9). Something was still loading or warming. Rows kept in the file, flagged here.

**OBSERVED (Mac, 1600):**
- Trees cost ~13 ms of a 63.5 ms frame (−20 %), matching Anya's Mac reading (30 → 50–55 fps). Most of it is the objects stage
  (17.6 → 3.8), plus ~2.7 ms of crest map: trees cast traffic shadows (the crest/shadow stage also drops).
- Detailed models cost ~8 ms here (objects 17.6 → 10.7).
- density 1.5 vs 3 and leafy off change nothing in this view. INFERRED: the forest scene's tree count isn't driven by `density`
  near the road, or the visible trees are capped; not checked.
- Oncoming headlamps are ~80 % of the forest frame (63.5 → 12.7). With them off, trees are still half of what's left (12.7 → 6.5).

## Glare flicker through trees (read on origin/glare-model, not measured)

`D.glareSources()` (`js/drive.js:899` on glare-model) drops a lamp from the glare list when one ray from the eye to the lamp centre is
blocked (`occluded(...) continue`). The veil, scatter tail and starburst are all per source, so each one switches fully on or off in
a single frame. There is no ramp and no partial visibility: a lamp behind a trunk is a binary strobe.

## Benchmark mode (BEN), 2026-11-28

Built: `js/drive-bench.js` (buttons **Benchmark** and **save benchmark** in Performance > Timings, shown with GPU stages + Debug
timings + GPU renderer), scenes in `samples/bench/` (Anya's saves: forest = t-junction 11397 m, city = intersection 11092 m,
mountain = 40R 12549 m), `tools/bench-run.js` (same run headless on the Mac, uncapped), `tools/bench-read.js` (table + screenshots,
several files side by side), test `tests/regress/BEN-benchmark.js` (5/5), gate-mapped. `timeFrame()` takes `{ real, realWarm }`
and n = 0 skips the stage breakdown (GST still 17/17). The bench PROFILE is Anya's medium look with SS off.

First Mac run (856×482, `flux-bench-mac-856.json`, 36 s): frames are 6–12 ms there and the real-frame mean swings ±20 % between
identical rows (forest baseline 6.7 vs again 8.5; quick run "trees off" −57 % vs −16 % here). At this size the Mac is too fast for
the benchmark to resolve small changes: use the phones (50–80 ms frames) or run the Mac at CW=1600 CH=900.
**OBSERVED:** forest and city have **no halo** in the bench: those saves have clear air (visibility null), so the oncoming scatter
has nothing to light. Only mountain (visibility 3000 m) exercises the halo: haze off and scatter off each cut ~40 %.
- Profile v2 (11-28, Anya): haze (visibility 3000) in every scene, so forest and city exercise the halo; a "wet road" step in city
  and mountain (wetness 0.6, sheen with ggx streaks, bounce, bounce plane). Quick Mac check: all 13 steps record; city headlamps
  off −47 %, wet road +38 %.
- **Bug found by the benchmark (OBSERVED, not fixed):** wetness + wetSheen + wetVeil + wetBouncePlane on a tiles road crashes the GPU
  renderer: `drive.js:888` (`glareSources` mirror) calls `opts.A.surface(...)`, and the tiles world's A has no `surface`. The drive
  falls back to the CPU picture until a reload. Same line on origin/glare-model; from e15bad0 (11-05). The bench leaves wetVeil off
  and now aborts with an error if `V.glFailed` is set mid-run.

## First phone benchmark: new phone (iPhone 18 Pro Max per Anya), 2026-11-28, 52f82f1, 51 s, sim 880×494, dpr 2

Real frames, ms (Safari's timer is 1 ms coarse; drift first → last 14.8 → 15.5, ×1.05, so no throttling within the run):

| scene | baseline | steps |
|---|---|---|
| forest | 14.8 (68 fps) | trees off 9.3 (−37 %) · leafy off 13.8 (−7 %) · density 1 13.9 (−6 %) |
| city | 21.8 (46 fps) | headlamps off 12.2 (−44 %) · models off 20.6 (−5 %) · wet road 32.4 (+49 %) |
| mountain | 14.7 (68 fps) | haze off 10.3 (−30 %) · scatter beams off 10.4 (−29 %) · wet road 17.1 (+16 %) |

Stage shares of the synced baseline (probe ms in brackets): forest [18.6] objects 41 %, cones 17 %, halo screen 17 %, scene 10 %;
city [24.3] halo screen 27 %, crest map 23 %, objects 20 %, cones 12 %; mountain [26.4] halo screen 35 %, scene 28 %, crest 23 %.
**OBSERVED:** trees are the forest's biggest cost on the phone (objects stage; trees off −37 %), which confirms Anya's informal
reading. Oncoming headlamps are ~44 % of the city frame. The "cones" stage (lamp cone pass) is 2.9–3.2 ms synced in forest and
city and 0 on the mountain pass: not looked at before, worth a look. The "crest map" lap in city (5.6 ms, crest occlusion off) is
the traffic shadow maps (trafficShadows all).

## Old phone benchmark, 2026-11-28, 52f82f1, 136 s, sim 856×482, dpr 2 — `flux-bench-oldphone-2026-11-28.json`

Real ms, old vs new phone (ratio): forest 64.9 vs 14.8 (4.4×) · city 90.8 vs 21.8 (4.2×) · mountain 59.8 vs 14.7 (4.1×). No throttling
(drift 0.98). Old-phone steps: forest trees off 44.6 (−31 %, 22 fps), leafy off / density 1 within noise; city headlamps off 62.1 (−32 %),
models off −3 %, wet road 127.8 (+41 %); mountain haze off 51.2 (−14 %), scatter off 52.3 (−13 %), wet road 74.0 (+24 %).
Synced probe vs real on the old phone: 150/65, 164/91, 122/60 (1.9–2.3× inflation).

Old-phone stage shares of the synced baseline:
- forest [150]: objects 37 %, cones 19 %, scene 15 %, halo screen 15 %, crest 9 %
- city [164]: halo screen 32 %, objects 25 %, scene 15 %, crest 12 %, cones 11 %
- mountain [122]: halo screen 37 %, scene 35 %, crest 15 %, objects 6 %

**OBSERVED:**
- The old phone is ~4.2× slower overall, but not evenly: synced scene is 6–12× the new phone's, cones 6–9×, objects 7–8×, halo screen
  5–8×, crest map 3–9×. Per-pixel lit shaders (scene, objects, cones) suffer most, as the earlier GST readings suggested.
- Only the forest with trees off clears 20 fps (44.6 ms). Mountain gets to 51 ms with haze or scatter off. The city is far off (62 ms
  even with headlamps off).
- On the old phone the halo is a smaller share in the mountain (haze off −14 % vs −30 % on the new phone): there the scene stage
  (road/terrain shader, 35 %) is as big as the halo.
- **"cones" is a real cost:** 19 % of the forest frame and 11 % of the city on the old phone, 0 on the mountain pass. INFERRED: the
  street-lamp light cones in air (lampCone 'auto', sodium street lamps exist in forest/city tiles, not on the pass). Untested: a
  "lamp cones off" step would confirm it.

## Mountain "scene" stage, 2026-11-28 — `sweep-mountain-1600.jsonl` (Mac, 1600×900, bench mountain save with SS1)

Anya: the mountain's scene cost seems excessive for a 3D road on a featureless mountainside. Read the code first:
- The pass is **rasterized** (ribbon road + terrain meshes, `drive-touge-three.js`), not ray-marched. Each pixel then runs the flat
  road's full `shade()` plus pass-only extras added by `passShader()`: per own lamp a lookup in a 2048×1024 shadow map with a ray
  rebuild; per traffic lamp a `cos`/`sin` of `trafficPitch[i]` (frame-constant, recomputed per pixel); a per-pixel frame rotation
  for the wet lobe.
- The "scene" lap on pass frames also covers `pass.update()` (ribbon) and `pass.shadows()` (two 2048×1024 depth renders from our
  lamps). Those renders are **cached** while our lamps and the ribbon don't move. The bench mountain save has our car parked
  (speed 0): 0 shadow re-renders in ~500 played frames on the Mac. So in the benchmark the mountain "scene" is the lit draw itself.
  When driving, the maps re-render every frame; a GST lap "pass shadows" now splits them out (`drive-three.js:458`).
- "Time this frame" re-renders one frozen pose, so it always hits that cache: its breakdown never includes the shadow maps.

Mac sweep (real ms; synced scene in brackets): save 20.8 [9.8] · lamp pitch off 21.3 [8.9] · traffic shadows off 17.4 [7.5] ·
sheen off 21.4 [9.1] · headlamps off 5.7 [6.2] · haze off 6.3 [9.7] · models off 21.5 [8.8] · again 21.2 [8.8].
**OBSERVED:** on the Mac the mountain frame is the halo (haze off: 20.8 → 6.3), and the scene stage is about the forest's. On the
phones it isn't: synced scene mountain vs forest is 7.3 vs 1.8 (new) and 42.9 vs 22.2 (old), and haze off saves only 14 % on the
old phone. INFERRED: something in the pass draw is disproportionately expensive on phone GPUs (candidates: the per-lamp shadow-map
lookups, the per-lamp trig, more screen covered by lit terrain). Untested; needs per-feature switches that run on the phone.

## Mountain pass: overdraw + per-feature test switches (11-28, exploring)

**Why the ribbon can't skip hidden pixels.** The ribbon's vertex shader puts every vertex at depth 0 (`gl_Position=vec4(...,0,q.x)`) and the
real depth is written per pixel at the end of the lit shader (`gl_FragDepth`). A shader that writes its own depth turns off the GPU's
"reject hidden fragments before shading" (early depth test; Apple's tile GPUs lean on it hard), so every ribbon layer covering a pixel runs
the full flat-road lighting and only then loses the depth test. The flat road is one full-screen ray cast: one shade per pixel, no layers.
The sky quad (halo + air beam) is also drawn under the whole screen first, then 52-62% of it is painted over.

**OBSERVED, overdraw** (`experiments/halo-perf/overdraw.js`, hook `V.three.passOverdraw()`, bench mountain spot and 60/150/300/600 m on, 640x360 internal):
ribbon covers 52-62% of the screen; covered pixels average **1.49-1.79 layers** (hist at the bench spot: 92k pixels x1, 16k x2, 34k x3, a few
hundred 4+, max 16-18 on single spots). So roughly 35-45% of the ribbon's lighting work is thrown away. Real, but on its own not the 4x
(new phone) the scene stage shows vs the forest. INFERRED, not measured.

**Test switches** (`globalThis.SL_PASS_TEST`, read by `passShader()` + `shading()`; unset = shader text unchanged, pass materials recompile on change):
- `ownShadow: 'skip'` drops the own-lamp shadow-map block (2048x1024 lookup + normalize + matrix per own lamp per pixel).
- `pitch: 'skip'` drops the per-pixel cos/sin of each traffic lamp's pitch.
- `depthZ: 'on'` gives the ribbon a real vertex depth (t/5000 per vertex) and drops its `gl_FragDepth`. **Test only, not the fix:** depth is
  linear per vertex, so inside a long triangle it differs from the per-pixel distance the objects' `passDepth` occlusion compares against.
  A real fix needs perspective-correct depth and an object test that reads it (design TBD).
- OBSERVED, 1600x900 Mac, bench mountain spot (`experiments/halo-perf/passtest.js`): all compile; text swaps verified via `passMaterialText()`;
  pixels changed vs no switch: ownShadow 0.2 %, pitch 19 % (expected: lamps lose their tilt), depthZ 0 % past a 6/765 threshold (a few pixels up to 226).
  Mac real ms didn't move for any (19.4-20.1 ms, the Mac mountain is halo-bound). The phone is the instrument.

**Benchmark v3:** mountain gains 'traffic shadows off' (traffic road shadows exist only on the pass), 'own-lamp shadows skipped',
'lamp pitch math skipped', 'ribbon real depth'. Rows record `ch: {passTest: ...}` for the switch steps. Baselines compare with v2 files; mountain variant rows don't.
- OBSERVED, full v3 bench on the Mac at 1600x900 (`flux-bench-mac-1600-v3.json`, heat drift x1.02): mountain baseline 21.9 ms; haze off 6.9, scatter beams off 6.9,
  traffic shadows off 18.0 (-18 %), own-lamp shadows skipped 21.9, pitch skipped 21.8, real depth 21.6, wet 28.6. Mac = halo-bound, as before; waiting on a new-phone v3 run.
- TOUGE-SKY-VEIL fails 5 pixel-hash pins on HEAD 44a3fef too, with the exact same hashes as the working tree with switches unset: the pins are stale (pre-existing),
  and the switches change nothing when off. Not re-pinned.

### New phone, bench v3, first run (`flux-bench-newphone-v3-pip-2026-11-28.json`: a YouTube picture-in-picture was running, Anya 11-28; superseded by the clean run below)
OBSERVED, mountain rows (baseline 18.3 ms): haze off 14.6 (-20 %), scatter beams off 15.5 (-15 %), traffic shadows off 15.3 (-16 %),
**own-lamp shadows skipped 24.2 (+32 %)**, pitch skipped 18.8 (+3 %), ribbon real depth 18.4 (+1 %), wet 20.8 (+14 %).
- All three baselines are slower than the v2 run 7 h earlier (forest 14.8 -> 17.6, city 21.8 -> 29.7, mountain 14.7 -> 18.3). Same phone, flat drift inside each run:
  conditions differ between runs. CAUSE: the PiP video (the clean rerun's baselines match v2).
- Pitch math and overdraw: ruled out as costs on this phone (INFERRED: either early rejection buys nothing here or Safari didn't use it; either way the fix isn't worth it).
- Own-lamp shadows skipped = slower. Unexplained. THEORY: the shadow test's `continue` is a cheap early-out that skips the rest of the per-lamp lighting for shadowed
  pixels, many of which are shadowed but contribute ~nothing visible anyway (the Mac picture changed 0.2 %). Unchecked: count the shadowed fraction.
- **The stage split moved the story.** 'crest map' is not the crest map: it is every lap-free thing from frame start to the halo build (uniforms, shading(), and on the
  pass: `pass.update()` twice + the height-map render + its `readRenderTargetPixels`, + objectView.update). Mountain 9.0 vs forest 2.7.
  'pass shadows' = 1.5 ms with the shadow maps cached (0 re-renders on a parked car), so that lap is ~all one `pass.update()`: CPU, 191x11 `A.surface()` + `A.at()` calls.
  OBSERVED in code: `pass.update(world.A, dist)` runs up to 3x per pass frame (crest map / traffic shadow maps / pass draw), same dist each time.
  INFERRED: ~4.5 ms of main-thread JS per frame on the phone, plus a forced GPU sync (the height-map readback) every frame while traffic shadows are on.
  At a 120 fps target (8.3 ms) that is most of the budget even where the GPU keeps up. The road/terrain draw itself is 4.4 ms synced (forest 1.95): ~2.3x, not 4x.

### New phone, bench v3, clean run (`flux-bench-newphone-v3-2026-11-28.json`, on the charger, no PiP, drift x0.94)
OBSERVED baselines 15.1 / 22.0 / 15.6 ms (v2 this morning: 14.8 / 21.8 / 14.7, so v2 and v3 baselines compare). Mountain rows:
haze off 14.3 (-9 %), scatter beams off 11.0 (-30 %), **traffic shadows off 11.3 (-28 %)**, **own-lamp shadows skipped 20.3 (+30 %, reproduces)**,
pitch skipped 15.1 (-3 %), real depth 14.8 (-5 %), wet 17.3 (+11 %). Synced stages: 'crest map' 7.3 (forest 3.2), 'pass shadows' 1.9, scene 5.35 (forest 3.0).
- Haze off is the odd row: -9 % here, -20 % in the PiP run, -30 % in v2, while scatter beams off is a steady -15..-30 %. Not understood; haze off may switch something else on.
- Traffic shadows off (-4.3 ms) is the biggest mountain-only lever. It removes the per-car shadow maps, the height-map readback, two of the three `pass.update()` calls, and the road's per-lamp shadow lookups (smr) in one go.
- Pitch and overdraw: small at most (-3 / -5 %), within row noise. Own-shadow skip slower: real (twice), still unexplained (theory above).

### Old phone, bench v3 (`flux-bench-oldphone-v3-2026-11-28.json`, 12 Pro Max, a664d67, drift x1.03; probably its last run)
OBSERVED baselines 65.5 / 91.8 / 67.2 ms (v2: 64.9 / 90.8 / 59.8). Mountain: haze off 57.7 (-14 %), scatter beams off 56.9 (-15 %), traffic shadows off 59.7 (-11 %),
**own-lamp shadows skipped 87.4 (+30 %, third run, both phones)**, pitch 67.6 (+1 %), real depth 67.2 (0 %), wet 80.8 (+20 %).
Synced stages: 'pass shadows' (~one `pass.update()`) 4.6 ms; 'crest map' 25.4 (forest 14.4); scene 35.3 (forest 21.8, 1.6x).
- Mountain baseline is up v2 -> v3 on both phones (old +12 %, new +6 %) while forest and city match. The real-frame code path is the same (44a3fef only adds a probe lap;
  checked the diff: no extra rebuild). Unexplained; THEORY: the oncoming cars sit in different places per run (they may move during the settle), which moves the halo cost.
- Rebuild-once (INFERRED from the laps): saves 2 of 3 `pass.update()`s = ~9 ms/frame synced on the old phone, ~3.8 on the new.

## RB1: ribbon rebuilt once per frame (11-28) — `drive-three.js` render(), `ribbon()` replaces the 3 `pass.update()` calls
- Pixel-identical: TOUGE-SKY-VEIL's 5 frame hashes match HEAD exactly (its pins are stale, see above); 12 other pass/halo/bench tests pass.
- OBSERVED Mac 1600, bench mountain (`flux-bench-mac-1600-v3-rb1.json` vs `-v3.json`): 'pass shadows' 1.62 -> 0.19 ms, 'crest map' 5.6 -> 4.98, real 21.9 -> 21.8
  (the Mac is GPU-bound, so the CPU saving hides under the GPU time). Phone run pending; expected (INFERRED) ~3.8 ms synced off on the new phone, ~9 on the old.
- Handoffs for parallel sessions written: `HANDOFF-temporal-halo.md`, `HANDOFF-trees-road.md`.

### RB1 on the phones (eed5ae7, `flux-bench-{newphone,oldphone}-rb1-2026-11-28.json`)
OBSERVED, mountain baseline real ms, v3 -> rb1: **old phone 67.2 -> 54.3 (-19 %)**; 'crest map' 25.4 -> 16.7, 'pass shadows' 4.6 -> 0.05. New phone 15.6 -> 15.4 (-1 %),
'crest map' 7.3 -> 7.3, 'pass shadows' 1.9 -> 0.05. Forest and city unchanged on both (as they should be: no ribbon).
- INFERRED: the old phone was waiting on that JS (CPU-bound on the pass), the new one wasn't (GPU-bound, the CPU work overlapped). The old phone's mountain is now
  ~18 fps, a bit under the 20 fps target.
- New phone run is warm: drift x1.19 (forest 14.6 -> 17.4 at the end), so its variant rows are soft. Its 'traffic shadows off' fell from -28 % to -4 %; old phone -21 % -> -14 %.
  Part of that saving was the duplicate rebuilds (INFERRED).
- Own-lamp shadows skipped is still slower on both (+35 % new, +17 % old). Fourth and fifth runs.
- Anya's spec note: 18 Pro Max GPU ~2.96 TFLOPS fp32 / 115 GB/s vs 12 Pro Max ~0.75 / 34 GB/s (4.0x compute, 3.4x bandwidth). Real-frame ratios
  old/new: forest 4.5x, city 4.1x, mountain 3.5x. INFERRED: GPU-bound, compute more than bandwidth (the ratios track FLOPS); why the mountain sits lower (3.5x) is not known. Not tested.
- Anya's CPU note: the new phone is +125 % single-core (2.25x), +142 % multi-core, +60 % clock. One ribbon rebuild was 4.6 ms (old) vs 1.9 ms (new) = 2.4x,
  which tracks single-core speed (JS on the main thread is single-threaded). The GPU-side ratios (3.5-4.5x) track GPU compute. Consistent, not proof.

## Resume point (11-28 evening, written before a compaction)
State: halo-perf at eed5ae7 (pushed) + uncommitted: the two rb1 phone runs and the NOTES lines since. Rebuild-once (RB1) done and phone-verified.
Parallel sessions (Anya started them herself): temporal halo (HANDOFF-temporal-halo.md, running Mac timings now: don't run Mac benches/GPU tests while it is,
they'd skew each other), trees + road surface (HANDOFF-trees-road.md).
Next thread for this session (Anya 11-28: "a good next thread for you to explore"; which of the two goes first is not yet decided):
1. **Driving rebuild.** The bench parks the car, so after RB1 it no longer sees the ribbon rebuild; while driving it is still one full rebuild per frame
   (~1.9 ms new / ~4.6 ms old phone, from the 'pass shadows' lap before RB1). Every point is car-relative (`elevate()` in `drive-touge.js`: the route is rebuilt at
   the car's dist each frame, heights minus z0), so all 2101 values change each frame while moving. Per point: `A.at` + 5 `A.height` (4 only for the normal's finite
   differences). Plan: add a driving step to the bench first; then a sliding window of rows in a fixed world frame + a car transform uniform (floating origin /
   ring buffer): ~0.5 new rows per frame at 100 km/h instead of 191. Workers: possible (points are independent) but the route lives on the main thread, a frame
   of latency and message overhead; not the first choice.
2. **Settings-toggle lag, slow drive-mode load, crash with many settings on (old phone).** INFERRED: shader text changes -> synchronous Safari recompiles of several big
   programs (ground, pass, sky, objects, halo table); the crash may be iOS killing the tab for memory. Measure first: program count + first-frame time after each
   toggle (test hook), Safari Web Inspector over a cable for memory/console. Known fixes: KHR_parallel_shader_compile / three `renderer.compileAsync` (keep the old
   program until the new one is ready), uniform branches instead of text variants (the halo already does this), precompile at load.

## Settings lag / load / crash thread + ribbon cache (11-28 evening, claude)

GPU lock (`tools/gpu-lock.js`, the lock directory pattern): `bench-run.js` and `ribbon-cache.js` take it; other sessions call it by full path.
`node tools/gpu-lock.js status` shows the holder. The halo-temporal session picked it up the same evening.

**Correction (OBSERVED in vendor/three r180):** I told Anya that three throws a program away when a material's text changes, so toggling
back recompiles. Wrong: each material keeps a `programs` Map keyed by the program's cache key and only releases them on `dispose()`. So
toggling back to a text a material has already had costs no compile. "Keep programs" (fix 1) dropped.
Also OBSERVED: `compileAsync` without `KHR_parallel_shader_compile` waits 10 ms then resolves; the next render still blocks on the link.
So background compiling only pays where the browser has the extension. Not built until a phone says it does.

What's built (none of it changes pixels with options at their defaults):
- **SC compile counter** (`drive-three.js countCompiles`): wraps the GL compile/link/status/log calls, `globalThis.SL_COMPILE`
  {programs, ms, parallel, log}. The first status read is where the browser waits for a compile.
- **Benchmark v4**: every step records `switch` and `back` (programs built, compile ms, longest animation-frame gap = the hitch,
  the setting call's own ms); the file gets `startup` (compiles since page load, biggest five, parallel yes/no). bench-read prints them.
  Open question it answers: is the toggle hitch shader compiles, or the CPU scene regenerate (49 options are `scene-regenerate`)?
- **Driving step: already there.** The benchmark's real frames play the car forward (`timeFrame` play(true)); only the stage
  breakdown holds still. So a mountain 'ribbon cache' step measures the driving rebuild directly.
- **RC ribbonCache** (option, default off, no control, `drive-touge-three.js cachedRows`): rows built once in an anchor frame (the
  car's frame at dA), moved to the car per frame (2D rotate + shift, z shift); only rows scrolling in are built (~1 per 2 m). Canary: the
  row at the car + one in rotation are rebuilt fresh each frame, > 1 cm (or normal 1e-3) drops the cache. Re-anchors every 100 m.
  Why it's valid (INFERRED from code): `tileRoute` is exact arcs moved into the car frame; `A.height` = terrain(station) − terrain(car).
  The canary is the check that this holds in every scene, not the argument. `experiments/halo-perf/ribbon-cache.js` measures it.

### v4 phone runs (c734753, 11-28 ~20:08; files flux-bench-{newphone,oldphone}-v4-2026-11-28.json) — OBSERVED
- **The settings hitch is not shader compiles.** The setting call itself (`callMs`, the synchronous work inside `setOwn`) is nearly the whole gap:
  - wet road: old 4100 ms call / 101 ms compiling (back: 2990 ms, 0 compiles); new 1902 / 52.
  - mountain haze off, scatter beams off, traffic shadows off: old ~480-520 ms call with 0-1 programs; back the same, 0 programs.
  - Scene load: old 1173 ms (forest) / 944 (city) / 616 (mountain), of which compiling 165 / 154 / 95.
- **Both phones have `KHR_parallel_shader_compile`.** Startup: new 12 programs / 92 ms, old 7 / 106 ms. Biggest single program 13 / 26 ms.
- So background compiling (compileAsync) would save at most ~0.1 s per switch. Not worth building now. The target is whatever runs
  synchronously inside the setting call (INFERRED: scene regenerate / table rebuilds; not profiled yet).
- Toggling back: 0-1 programs in every row, confirming three keeps programs per material.
- **Ribbon cache (driving, real frames):** new 15.7 → 14.4 ms (−8 %), old 54.4 → 52.8 (−3 %). One run each, noise not known. The picture
  match is NOT verified yet (the Mac check is queued behind the GPU lock; the canary counters aren't in the bench file).
- Unexplained: mountain "scatter beams off" was −30 % (new, v3 clean) and is −6 % now; traffic shadows off −28 % → −3 %. Same profile.
  Own-lamp shadows skipped is still slower (+35 % new, +20 % old).

### What a setting call does (Mac CPU profile, `experiments/halo-perf/setting-profile.js`, 11-28) — OBSERVED
| switch | call | CPU still (`cpuStill`, drive.js CPU render) | shader wait (`getProgramInfoLog`, under three getUniforms) |
|---|---|---|---|
| city wet road | 4323 ms | 2454 ms | 1546 ms |
| mountain wet road | 3842 ms | (cached) | 2325 ms |
| mountain haze off | 320 ms | 296 ms | 0 |
| mountain scatter beams off | 316 ms | 295 ms | 0 |
- **Every setting change re-renders the CPU still picture**, even with the GPU view showing: `skipStill` only skips it under fixed
  exposure, and the benchmark profile (Anya's look) uses `expMode: 'adapt'`. The code comment says adapt reads the still's glare sources.
- **Wet road builds one very slow program** (wet bounce, 1.5-2.3 s on Mac ANGLE/Metal), all of it inside `getProgramInfoLog`.
- **Correction to the v4 phone reading above:** the compile counter only wrapped compile/link/status/log. Chrome waits in the info log
  (counted); Safari evidently waits somewhere else (uncounted), so the phones' wet-road "101 ms compiling" is an undercount and the
  wet-road hitch on the phones is probably a big share shader. The haze/scatter toggles (0 programs built) stand: those are the CPU still.
  Counter now also wraps getActiveUniform/Attrib and get{Uniform,Attrib}Location (uncommitted, not pushed).
- So background compiling is back on the table for the wet program specifically (both phones have the parallel extension).

### Ribbon cache check (Mac 1600x900, `ribbon-cache.js`, 11-28) — OBSERVED
- **Correction:** the mountain bench save is parked (`speed: 0`, traffic moves), so v4's "ribbon cache" step measured a stopped car,
  and my "real frames drive the car" was wrong for that scene. The first check drove 0 m (vacuous). Bench now has 'driving 50 km/h' and
  'driving + ribbon cache' steps (uncommitted, v4 still).
- At 50 km/h: drove 112 m, rows built 248 (191 + 57 scrolled in, vs 191 per frame before), 1 re-anchor, 0 canary resets, canary max error
  1.4e-11 m; cached vs fresh ribbon after float32 rounding: position, normal, uv all identical (max diff 0).
- Real ms, alternated off/on x3: 15.67/16.36/16.10 vs 16.03/16.17/16.01. No difference on the Mac (GPU-bound; INFERRED). Phones decide.

### LAZYCPU2: skip the CPU still under adapt exposure too (spec-ui.js skipStill, 11-28) — OBSERVED on the Mac
- Pixel check (`lazycpu-adapt.js`, all three bench scenes, adapt): forced-still vs skipped GPU frame: 0 pixels differ (control forced vs
  forced: 0 too); white level and EV label identical; CPU stills rendered: forced 4, skipped 0. LC-lazy-cpu: 7/7 pass.
- Setting call, before → after: city wet road 4323 → 272 ms, mountain wet road 3842 → 223, haze off 320 → 14, scatter beams off 316 → 14.
- INFERRED, not checked: the wet program's 1.5-2.3 s compile is no longer inside the setting call because the call no longer draws a frame
  synchronously; it probably lands on the next animation frame instead. So the wet-road hitch is shorter, not gone. The phone bench's
  `maxGapMs` (switch window) will show it. Background compile of that one program is the follow-up.

### v4b phone runs (5f91087, 11-28 ~21:31; flux-bench-{newphone,oldphone}-v4b-2026-11-28.json) — OBSERVED
- **LAZYCPU2 did not show up on the phones.** Setting call, haze off: old 447 ms (was 482), new 201 (was 225); wet road old 4090 / new 2650.
  On the Mac the same switch went 320 → 14 ms. The skip has one more condition: not while the large drive view (popout) is open.
  THEORY: the phone runs were in the large view (asked Anya). Code read: the popout covers the page (fixed, inset 0, z 100) and
  closePop() calls redrawSpec(), so the still drawn under it is never seen. The bench doesn't record popout or the CPU still count: add.
- The widened compile counter now sees Safari's waits: startup new 22 programs / 2551 ms (biggest 553 ms), old 15 / 1473 (biggest 500).
  New phone wet road: 1594 ms of its 2650 ms call is compiling. Old phone wet road still shows only 96 ms compiling (unexplained).
- Driving (mountain, 50 km/h): new 17.5 → 16.6 ms with the ribbon cache (−5 %); old 77.5 (p95 66: one long frame skews the mean) → 56.6
  (p95 62). Parked baseline old 59.9. INFERRED: the cache takes the driving cost to below the parked cost on the old phone.
- Old phone forest baseline 101.4 ms (was 64.5) and the heat drift is x0.66: the first scene ran slow (unknown cause); forest rows unreliable.
- **Confirmed (Anya 11-28):** her v4b runs were in the expanded view, where the skip was still off. In the normal view on 5f91087 she
  recorded wet sheen toggling while driving: "ridiculously fast by comparison" (her phone, screen recording, not timed).
- LAZYCPU2b (uncommitted): popout exclusion dropped. Pixel check in the expanded view (POP=1) and the normal view: 0 pixels differ, white and
  EV identical, 0 CPU stills when skipped, all three scenes. LC-lazy-cpu 7/7. Bench now records `view.expanded` and `cpuStills` per switch.
- Anya 11-28: wet road toggled in the same recording "took a little bit more, but still fast enough to feel snappy". So the wet program's
  compile (1.6 s on the new phone's bench) is not a felt problem there; background compile of it drops down the list. Old phone not tried.

### v4c phone runs (d39f110, expanded view, 11-28 ~21:54; flux-bench-{newphone,oldphone}-v4c-2026-11-28.json) — OBSERVED
- CPU stills per switch: 0 everywhere, both phones. LAZYCPU2b works in the expanded view.
- Setting call, old phone, v4b → v4c: city wet road 4090 → 696 ms, mountain wet road 2112 → 529, haze off 447 → 38, scatter beams off
  547 → (not in the excerpt; see file). New phone: city wet road 2650 → 228, haze off 201 → 22.
- Startup compiles (since page load, before the bench): old phone 27 programs / 4783 ms, biggest 1195, 845, 753 ms; new 2 / 22 ms.
  The number depends on what the page compiled before the bench (her own state at load), so it isn't comparable run to run.
- Ribbon cache, driving 50 km/h: new 13.8 → 12.5 ms (−9 %), old 53.8 → 51.9 (−4 %). Old phone driving (53.8) = parked (53.7) now.

## Resume point (11-28 late, before compaction) — what is NOT nailed down
Done and pushed through d39f110: GPU lock, RB1, ribbon cache (option `ribbonCache`, default off), compile counter, bench v4 switch costs,
CPU still skipped under adapt + expanded view. Uncommitted: the v4c files and this block.
1. **Benchmark waits** (Anya: "slowed down by scripted waits more than settings loads"). settleLoad 2500 / settleToggle 1500 / settleBack
   800 ms are fixed sleeps sized for the old 0.5-4 s switches. Next: wait until frames flow again (N frames under 2x the median) with a cap.
2. **Wet bounce first toggle ~2 s on the old phone** (Anya, normal view; quick once cached; wet sheen quick). Shader or CPU: NOT known.
   Next: Mac CPU profile of `wetBounce` alone (setting-profile.js, add the case). If shader: compileAsync that variant (both phones have
   KHR_parallel_shader_compile) or precompile at load.
3. **Slow drive-mode load**: old phone 4.8 s building 27 programs at startup (biggest 1.2 s). Candidate: compileAsync at load. Not measured
   in a controlled way (depends on the saved state at load). A clean "load drive mode" measurement is the first step.
4. **Crashes with many settings on**: no data. THEORIES: the long synchronous setting calls (mostly gone now) or the compile burst at load.
   Safari Web Inspector over a cable would show memory and the console up to the crash.
5. Ribbon cache default: on or off? Small gain (4-9 % driving), exact picture, canary costs 2 rows/frame. Anya's call; needs no UI.
6. Old phone wet-road compile ms looked undercounted on v4/v4b (96-101 ms) before the counter was widened; v4c shows 190-197. Probably the
   widening; not proven.
7. Unexplained, carried: own-lamp shadows skipped is slower (+20-35 %); mountain scatter/traffic-shadow deltas swing between runs (−30 % → −6 %);
   haze-off instability; old phone v4b forest first scene slow (101 ms).
8. Carried backlog (each needs an OK): async height-map readback, TOUGE-SKY-VEIL stale pins, wetVeil/tiles `A.surface` crash, glare flicker
   (glare-model branch), 'auto' exposure still renders the CPU still by design (only auto reads the still's tone map).

---

*(merged 11-28 from halo-temporal: its sections from the same stretch follow)*

## Per-lamp cost split (halo-temporal, 11-28) — `lamp-split.js`, rows in `lamp-split-1600.jsonl`, read with `lamp-split-read.js`
Mac, 1600×900, bench PROFILE, table 572×322 × 16 bins. 150 playing frames per scene from each save's start (a few seconds of
driving, so a narrow slice of each scene), plus 3 paused poses where the table build is timed (SL_HALO_TIMING, synced) with only one
distance band of lamps kept (test-only patch of drive-three-halo.js served to the browser). `lamp-split-1600-frozen.jsonl` is a first
run where play never started (one pose per scene); superseded.

OBSERVED, share of the table cells drawn per frame (after `scatterCull: fast`), by the lamp's distance from the eye:

| scene | lamps/frame | cells/frame (× full table) | < 45 m | 45–120 m | ≥ 120 m |
|---|---|---|---|---|---|
| forest | 2.0 | 1.14 | 31 % | 69 % | 0.2 % |
| city | 11.5 | 5.39 | 8 % | 17 % | 75 % |
| mountain | 4.0 | 3.31 | 13 % | 30 % | 56 % |

- OBSERVED: a lamp covers 0.4–0.9 of the full table at every distance up to 250 m (≥ 250 m: 0.26 city, ~0 forest). The cull does not
  shrink a far lamp's draw much: its beam points at us, so the bound (cone + fast ball) spans the air from the lamp to our car.
- OBSERVED, timed bands agree: city all lamps 17.4–19.1 ms, the ≥ 120 m lamps alone 10.5–13.8 ms; mountain all 10.9–12.8 ms, the far
  pair alone 9.1–9.8 ms. Bands don't add up exactly (fixed cost: clear, blur, prefix).
- INFERRED: the cost is close to "per lamp", and most lamps are far, so the far lamps carry most of the build in city and mountain.
  Refreshing far lamps every k-th frame (round-robin groups) would cut the build by roughly far share × (1 − 1/k).
- Not tested: phones; later parts of each scene; the crossing-bin 32 steps (not in the cell count; the timings include them).

## Far-lamp stagger (FS), first phone benchmark, 2026-11-28 20:23 — bench v4, 79a51c4 — `flux-bench-{new,old}phone-v4-fs-2026-11-28.json`
OBSERVED (Anya's runs, real ms, one run each; the old phone's forest baseline is an outlier, drift ×0.65: first forest 103.7, again at the end 67.4):

| | new phone (18 Pro Max) | old phone (12 Pro Max) |
|---|---|---|
| city baseline | 23.5 | 104.5 |
| city far stagger 2 | 19.3 (−18 %) | 83.2 (−20 %) |
| city far stagger 3 | 18.7 (−21 %) | 77.7 (−26 %) |
| mountain baseline | 12.0 | 54.3 |
| mountain far stagger 2 | 11.1 (−7 %) | 58.1 (+7 %) |
| mountain far stagger 3 | 10.7 (−11 %) | 58.8 (+8 %) |

- City (≈ 10 far lamps): a large win on both phones, close to the "headlamps off" share on the new phone (−38 %).
- Mountain (4 lamps, ≈ 1 far car): small win on the new phone, a LOSS on the old one. On the old phone "scatter beams off" is only −7 % here.
- INFERRED (not measured): fixed per-frame overhead of the stagger beats the saving when few lamps are far. Per frame it adds a far-table clear,
  render-target switches (rt → far table → back to rt, so the GPU reloads rt from memory: expensive on tile-based phone GPUs) and K full-table add passes.
  Candidate fixes: draw the far group first and bind rt once (no reload); one add pass reading K textures; skip the stagger when few lamps are far.
- Look: not judged yet.

### FS second build (243397e: far tables first, one sum pass, idle below 4 far lamps) — new phone, `flux-bench-newphone-v4-fs2-2026-11-28.json`
Phone warm from Anya playing with the stagger (drift ×1.21). Old phone run pending.
- city: stagger 2 = 18.9 ms, stagger 3 = 17.7 ms (first build: 19.3 / 18.7). The city baseline in this run (30.5) is an outlier:
  "models off" 20.9 and "headlamps off" 12.4 sit far below it, so don't read the % against it. INFERRED: against the first build's
  baseline (23.5) stagger 3 is about −25 %.
- mountain: stagger 2 / 3 = 15.6 / 15.5 vs baseline 15.6: the stagger idles (fewer than 4 far lamps), as designed. The first build's
  old-phone +7 % should be gone; the old-phone run will show it.
- Look (Anya, by eye, 11-28): "every 3 frames is barely noticeable, only the distant hairpin starts to look a little choppier, and even
  then it's comparable to fps drop." Accepted.
- Old phone on 243397e (`flux-bench-oldphone-v4-fs2-2026-11-28.json`, drift ×0.68): city baseline 105.5, stagger 2 = 79.5 (−25 %),
  stagger 3 = 77.1 (−27 %); the first build gave 83.2 / 77.7, so stagger 3 reproduces. Mountain: 60.2 / 58.6 vs baseline 59.5:
  the +7 % is gone (the stagger idles there).
- OBSERVED, both old-phone runs: the FIRST forest baseline is ~98–104 ms and the closing forest re-run ~67 ms. It's the same in the
  run without AirDrop, so it's a benchmark warm-up problem (first scene, probably shader compiles or caches), not heat. The forest
  baseline and the drift ratio are unreliable on the old phone until the bench warms up before its first scene.

## Moving stale far tables: error measurement (halo-temporal, 11-28) — `reproj-error.js`, rows in `reproj-error-856.jsonl`
Mac, 856×482, bench PROFILE (cone pass, polar, stagger off), one far car's lamps only per sequence, sim stepped 1/20 s per frame.
The table from k frames ago vs a fresh one: C = unchanged (today's stagger), A = shifted by the car's screen motion,
B = A + scaled about the car + depth knots shifted by the distance change + fog correction. Relative L1 error of the running-total table
(luminance): all depths / whole ray (last knot). k = 0 control: 0.0 % for every method in every sequence (the comparison code is exact).

OBSERVED:
| | k = 3 | k = 6 | k = 10 |
|---|---|---|---|
| city, 4 oncoming cars 105–166 m: C (whole ray) | 3.0–4.4 % | 5.9–8.8 % | 9.0–15.1 % |
| same, A | 2.8–4.1 % | 5.8–8.2 % | 8.5–15.3 % |
| same, B (all depths) | 8.5–10.6 % | 18–24 % | 33–43 % |
| city, 2 preceding cars (distance constant) C | 1.4–2.0 % | 2.5–4.3 % | 5.0–7.6 % |
| mountain, 1 oncoming car on a bend, 187 m: C / A / B (whole ray) | 20 / 18 / 17 % | 36 / 34 / 29 % | 70 / 37 / 29 % |

- City: far oncoming cars barely move on screen (0.1–1.2 cells in 10 frames); they come straight at us. The error is the glow itself
  changing as the car closes, and no move of the old table can fix that: shifting (A) gains almost nothing.
- B's depth shift makes the city WORSE (all depths 2-3x C). INFERRED: a far beam aimed at us lights air all the way to our car, so the
  running total is not a blob that travels with the lamp; moving its depth knots with the lamp is the wrong model. Drop the depth part.
- Mountain bend: here motion matters, and moving the table helps at k = 10 (70 % → 37 % shift, 29 % with B). ONE car: 5 of 6 tries found
  no far car on the pass save. Weak sample.
- Preceding cars drift 1.4–2 % per 3 frames at constant distance. Not explained (our own lamp pitch? traffic sub-ticks?). Not chased.
- INFERRED: stagger K shows tables 0..K-1 frames old. Stagger 3 = at most 2 frames old ≈ 2–3 % on the city's oncoming cars, which Anya
  rated "barely noticeable". Every extra frame of age costs ≈ 1.2–1.5 % there, and reprojection doesn't buy it back on straight roads.

## FS third build (593b735): look verdict and bench v5 (2026-11-28)

**Anya's look verdict (OBSERVED, by eye on the phones):**
- every 6th frame and every 200 ms: "choppy as hell". Not usable.
- every 4th frame and every 100 ms: the highest acceptable.
- every 50 ms: indistinguishable from off.
- (earlier) every 3rd frame: "barely noticeable"; the distant hairpin is a little choppier.

**Bench v5, frame ms (OBSERVED; files `flux-bench-{new,old}phone-v5-fs3-2026-11-28.json`):**

| step | new phone (18 Pro Max) | old phone (12 Pro Max) |
|---|---|---|
| city baseline | 21.2 | 89.7 |
| city stagger 2 | 19.2 | 80.1 |
| city stagger 3 | 18.6 | 77.6 |
| city stagger 6 | 18.1 | 73.6 |
| city 100 ms | 18.2 | 90.0 |
| mountain baseline | 13.4 | 54.2 |
| mountain stagger 2 / 3 / 6 / 100 ms | 13.5 / 13.1 / 13.8 / 12.7 | 51.9 / 49.1 / 50.4 / 49.3 |

**Reading (INFERRED):**
- Old phone, city 100 ms = baseline: at ~90 ms frames, time mode picks K = round(100/90) = 1 and idles. Expected; it means time mode gives the old phone nothing at 100 ms. For the old phone the useful setting is a frames mode (3 or 4).
- City gains flatten past 3: 2→3→6 saves 9.6 → 12.1 → 16.1 ms on the old phone, but 6 is rejected by eye, so 3–4 is the working range.
- Mountain moves within a few ms on both; single runs, so not separable from noise. The stagger mostly idles there (few far lamps).
- Old phone forest first baseline again ~100 ms vs 66 at the end: the warm-up issue is still there.
- Next lever for "drop settings and clean up" is TAA on a coarser table (not started).

## TAA measurement, first try: invalid as a TAA test, one useful side result (2026-11-28)

`taa-coarse.js` (per-frame jitter seed patched into the served shader, N-frame averages of the cum table, compared on a common screen grid).
**Invalid for TAA (OBSERVED):** the bench PROFILE (and Anya's phone settings) have `haloConeEqui: on`. Cone-clipped equiangular replaces the ladder, and the
jitter ("scatter sampling"), the crossing refinement and the lamp window are forced off while it is on (comment at drive-three-halo.js ~387). Seed 0 vs 1
changed the table by 0.05 %, and averaging 1..16 frames changed nothing. Stopped after city.
**Side result, city, still pose, CE on (OBSERVED, one pose):** today vs a fine truth (div 1.4, 32 bins, refine 256) 3.6 %. Bins 16 -> 8: 4.4 % vs truth.
Cells 2.8 -> 4: 6.4-6.5 % vs truth (4.4-4.6 % vs today). Refine 64 -> 32: +0.2 pts (nearly inert, as expected under CE).
**Design point (INFERRED):** the existing jitter moves the depth steps along each ray. Averaging it can stand in for fewer depth samples (bins, steps),
but not for coarser cells: that needs the table grid itself shifted by a sub-cell offset each frame and accumulated in screen space (game-style TAA).
Also: with CE on, any temporal jitter has to go into the equiangular sample positions, not the ladder.

## Bench v7 (11-28 late, after the halo-temporal merge 4a89ef0): settle waits, settings fingerprint, ?bench

- **SW settle waits** replace the fixed sleeps (0.8 / 1.5 / 2.5 s). Finding while building it (OBSERVED in drive-anim.js): the bench keeps the drive paused, and a paused drive draws nothing on its own (tick only reschedules while playing; the air hold schedules its own frames). So "wait until frames flow again" had nothing to watch: the old sleeps were mostly idle time. The bench now draws one frame per animation frame until 3 in a row build no new GPU program, >= 3 frames, and `V.airHold` is off; caps 4 s (switch / back), 6 s (scene load). Rows record `settleMs`, `frames`, `capped`.
- **OH fingerprint:** every row has `optHash` (FNV-1a of the full option set, sorted keys); `out.effective[scene]` = the baseline's full set. `bench-read` with 2+ files prints a per-scene "same in every file" or the keys that differ.
- **BL ?bench:** `index.html?bench` writes forest.json options + PROFILE (all else default) to `flux/driveView` before spec-ui reads it (drive-bench.js loads first; sync XHR, page load only). `out.startup.clean` records it; bench-read prints "startup state: clean / NOT clean". tools/bench-run.js now always loads `?bench`. Phones: use `.../index.html?bench`.
- Mac 856x482 v7 run (`flux-bench-mac-856-v7-2026-11-28.json`, OBSERVED): whole bench 25.4 s (27 steps); 4.3 s of settle over 49 switches, longest 276 ms, none capped. Clean startup: 8 programs, 78 ms. BEN 7/7 (new checks 6: settle + hashes, 7: ?bench).
- Not yet known: whether Safari settles the same way (its compile wait sits in a different GL call; a switch that settles early would show as a slow first real frame, one that never settles as "HIT THE CAP"). Next phone run answers it and gives the clean startup baseline for the slow-load item.

## v8 phone runs (e15aa79, expanded view, 11-28 ~19:00 local) — halo lever costs for the TAA plan

Files: `flux-bench-{newphone,oldphone}-v8-2026-11-28.json`. Settings fingerprint: forest / city / mountain identical in both files (OBSERVED: the forcing works).
**Not a clean startup:** both recorded `index.html` without `?bench` (startup clean: false), so the startup compile numbers are not the baseline yet.

Real ms vs the scene's baseline (OBSERVED, one run each):

| step | new city | old city | new mountain | old mountain |
|---|---|---|---|---|
| baseline | 23.2 | 103.0 | 13.2 | 60.1 |
| bins 12 | -14 % | -16 % | +3 % | +2 % |
| bins 8 | -17 % | -20 % | +2 % | -10 % |
| cells 4 | -22 % | -25 % | -1 % | -13 % |
| CE off (refine 32) | -10 % | -10 % | -1 % | +2 % |
| CE off, refine 0 | -18 % | -18 % | -0 % | -6 % |

- INFERRED: in city, cone equiangular costs ~10 % over the ladder with refine 32, and refine 32 itself ~8 points. On the new phone the mountain is not halo-bound (all levers ~0).
- CAVEAT (OBSERVED pattern, cause THEORY): every city variant except wet road is below the city baseline, and the old phone's first-scene baseline is inflated again (forest 113.5 -> 77.0 ms "baseline again", x0.68; v5-fs3 had 99.8 -> 65.9; halo-temporal noted the first-scene warm-up). The old phone also ran ~10-17 % slower than v4c overall (forest again 77 vs 66, mountain 60 vs 54): heat or background state. A baseline taken once at scene start can flatter every delta. Fix proposed: a second baseline at the end of each scene, deltas against the mean, plus a throwaway warm-up of the first scene.
- Settle waits on Safari: none hit the cap. New phone 6.6 s over 69 switches (longest 333 ms), whole run 48.4 s for 37 steps (v4c: 71 s for 27). Old phone 27.6 s (longest 1408 ms: forest load), whole run 210.8 s (v4c: 150 s for 27 steps).
- Switch cost: "CE off, refine 0" is the one lever that builds a program: 583 ms on the old phone (city), 363 ms (mountain).

## v9 phone runs (fcd8f39, expanded view, 11-29 ~00:37 local)

Files: `flux-bench-{newphone,oldphone}-v9-2026-11-29.json`. Settings fingerprint identical to v8 in every scene (OBSERVED). Again **no `?bench` in the recorded URL** (startup clean: false) although Anya opened the ?bench link; my built-in browser kept the query through githack's "Open the page" notice, so the phone path that drops it is unknown.

- **The end baseline earned its keep (OBSERVED):** the new phone slowed ~2.3x partway through city and stayed slow: city 24.0 -> 53.9 ms end, mountain 30.9 (v8: 13.2), forest again 40.6 (x2.62). Its mountain start and end agree (30.9 / 30.7), so it was a steady slow state, cause unknown (THEORY: thermal or Low Power Mode). New-phone city deltas are void; its mountain deltas are internally consistent but in the slow state.
- **Old phone was steady by scene ends** (forest -1 %, city +14 %, mountain +3 %), but the city drift is inside the scene: steps run in order and city slowed as it went, so the late steps (bins, cells, CE) read worse than the early ones (stagger). v8's city savings for bins 8 (-20 %) / cells 4 (-25 %) now read +1 % / -6 % against the mean. INFERRED: city lever costs on the old phone are not settled by either run; drift within a scene is as big as the effects. Fix: interleave (A B A B: a baseline right before each step, or measure after each switch back) instead of start/end only.
- Old phone mountain (stable): bins 12 -3 %, bins 8 -11 %, cells 4 -13 %, CE off (refine 32) +1 %, CE off refine 0 -5 % — matches v8 (-10 / -13 %) within a couple of points.
- **Load (OBSERVED, both phones, not a clean state):** Drive open -> first CPU frame ~0.45 s -> "three renderer created" at +2.4 s (new) / +3.1 s (old) -> first GPU frame done right after (2 programs, 22 / 41 ms compiling). So in this state the wait before the GPU picture is not shader compiling. INFERRED: it is the dynamic `import('./drive-three.js')` on open (drive-anim.js ~3222), which pulls ~15 ES modules (three.module.min 339 KB + three.core.min 381 KB + ~370 KB own) from githack as a discovered-one-by-one waterfall. Not yet measured: per-file Resource Timing would confirm it. Established fixes: start the import at page load / idle when the GPU renderer is on, and/or `<link rel="modulepreload">` for the graph. The 4.8 s of compiling in v4c happened in a different saved state; the later compiles (after the air hold) are not in the first-GPU-frame number.

## The drive-open freeze (11-29 ~01:00 local) — the slow load, found

Anya (v9 run): with the ?bench settings saved, opening Drive froze the old phone for ~1 min; she cleared the drive settings to get in (so the
run's URL lost ?bench). My Mac harness froze identically from 04:10 UTC on (16e47aa too), and a normal browser tab froze too (OBSERVED).
`experiments/halo-perf/bench-freeze-profile.js` (GL-call log + CDP profile, takes the lock):
- OBSERVED: page init builds the 2D drive pipeline's 5 small programs (146-char vertex, 319-1030-char fragment) in ~5 ms, uploads the ground
  (texSubImage2D 640x360 float x2), then makes no more GL calls and stops answering for 40 s+; CDP Profiler.stop does not return either.
- My first read ("stuck in getProgramParameter") was wrong: that was only the last call my logger tracked; the GL log shows calls after it.
- INFERRED (structure in drive-anim.js gpuRenderer(), ~3222): while `import('./drive-three.js')` is pending, the drive draws with the CPU
  renderer. With the bench profile (forest, 16 halo lamps, haze, shadows, res 640, samples 1, mt on) one CPU frame takes minutes; it blocks
  the main thread, so the import cannot even finish. The phone timelines fit: first drive frame is CPU (~390 ms in Anya's lighter state),
  then the 3D renderer arrives 2.4-3.1 s after open.
- Not proven: which CPU stage is slow (the profiler could not stop while frozen).
Proposed fix (not built): while the GPU renderer is on and its module is loading, do not draw CPU frames (show a loading status); start the
module download at page load (modulepreload / early import) so it is usually ready before Drive opens.

## GW fix (1a8a226): no CPU frames while the 3D module loads; preload at page load

- Mac (OBSERVED): the ?bench bench run that froze now completes (35.6 s, clean startup). First drive frame is a GPU frame; "three renderer created" 15 ms after the drive load began (module already preloaded); first GPU frame done at +332 ms (5 programs, 61 ms building them).
- Regression tests, now vs 7ebd554 (before): TL-first-open, LC-lazy-cpu, UX2-drive-ux, BEN-benchmark, GR-gpu-robust, CPU-FALLBACK-PAUSE, RB-drive-robustness pass on both. F2-drive-anim fails the same checks on both (speed slider 30/90, view switch, popout size/focus/resize): stale before this change, left for the phase 3 test pass.
- Tests GR, CPU-FALLBACK-PAUSE, F2, RB resolve Playwright from `npm root -g`, which has none on this Mac: they only run with PLAYWRIGHT=/Users/anya/Projects/agent-qa/node_modules/playwright set.
- Phases 2-3 (CPU renderer never animates; tests repinned to GPU references with a margin), Anya 11-29: own branch, after TAA's next merge.

## GW phone runs (1a8a226, 11-29 ~02:25 local) — the load fix confirmed

Files: `flux-bench-{newphone,oldphone}-gw-2026-11-29.json`. Anya: "the drive mode load doesn't freeze anymore". Adaptive Power now off on the new phone.
- **Drive open -> first GPU frame done (OBSERVED, startup timeline):** old phone 3189 ms (v9) -> **194 ms**; new phone 2463 ms (v9) -> **403 ms**. The 3D renderer is created 66-71 ms after the tap (module preloaded), against 2.4-3.1 s before.
- New phone startup is clean (?bench); old phone again recorded no ?bench (reused tab, likely). New phone "startup compiles: 122 programs, 925 ms" covers everything from page load to the bench start (Drive opened 45 s after load), not just the first open.
- Throttling (Anya's pause/unpause test, 11-29): pausing restores the fps, and it sinks again within seconds, faster each time = power/thermal budget, not accumulation. Per-stage breakdown at 43 vs 16 fps (TAA build, mountain): every GPU stage and the CPU main thread slowed 1.8-3.1x together. Anya: new phone sustained is ~1/3 of its peak, still above the old phone's peak.
- New phone again dropped mid-city (22.6 -> 54.4 ms) and stayed there; its mountain (33.3 -> 31.0, steady throttled state): bins 12 -11 %, bins 8 -19 %, cells 4 -24 %, CE off (refine 32) -7 %, CE off refine 0 -14 %, far stagger 6 -34 %.
- Old phone (city +12 % drift inside the scene, deltas vs the mean): bins 12 -11 %, bins 8 -15 %, cells 4 -20 %, CE off (r32) -5 %, CE off r0 -14 %. Mountain (stable): bins 8 -13 %, cells 4 -17 %: third run agreeing (v8 -10 / -13, v9 -11 / -13).
- INFERRED for the targets: the old phone's 20 fps and the new phone's numbers have to be read as **sustained** (warm) numbers; the first scene of a cold run is burst speed. Bench v10 should warm-soak before measuring, or report a burst and a sustained figure.

## Resume point (11-29 ~02:50 local, before compaction) — the merge

Anya: TAA is done and ready to merge; merging is the priority (usage runs out before ~18:00 11-29). Also wants "the HDR starbursts" in.
Standing permission: commit and push whatever is needed. Branch `halo-perf` at 96312fc (all pushed). GPU lock: tools/gpu-lock.js.

Merge into halo-perf, in this order (smallest overlap with halo-perf first is the TAA one, which already holds halo-perf up to 4a89ef0):
1. **halo-taa** @ 79af341 (worktree flux-sketchpad/.claude/worktrees/halo-temporal, branch halo-taa; NOT the stale `halo-temporal` branch at 606d001). 20 commits ahead; halo-perf is 9 ahead of it (bench v7-v9, GW load fix, notes). Read its handoff commit "halo-taa: handoff: FF built" first.
2. **trees-road** @ e17652d (Anya: stable commit; the session is still working, merge that commit, not the moving tip). Base eed5ae7, 29 commits ahead.
3. **HDR starbursts** = most likely `glare-model` @ ae10855 (5 commits ahead; 5b7e50f "Glare model (hdr-spike port): perceptual eye glare in the WebGL final pass, opt-in"; handoff ae10855). UNCONFIRMED that this is what Anya means by starbursts: ask her first. Known open item from before: glare flicker on that branch.
Expected conflicts: js/drive-anim.js (GW sync() change vs TAA), js/drive-bench.js (v9 vs TAA steps), js/options-registry.js + tests/options-registry.js (options appended at the END: keep all, in merge order), docs/inventory/OPTIONS.md (regenerate: node docs/inventory/scripts/gen-options-docs.js), NOTES.md (keep both).
After each merge: node tests (npm run -s test:node; jsdom suite cannot run, known), audits (catch-ignore-audit, cache-key-coverage), and under the GPU lock with PLAYWRIGHT=/Users/anya/Projects/agent-qa/node_modules/playwright: TL-first-open, LC-lazy-cpu, UX2-drive-ux, BEN-benchmark, GR-gpu-robust, CPU-FALLBACK-PAUSE, RB-drive-robustness, plus each branch's own new regress tests. F2-drive-anim fails the same checks before and after GW (stale).
Then push and give Anya a phone link (new tab, ?bench).

Not nailed down (carried):
- Bench v10 (Anya: "more interesting than the cpu renderer"): warm-soak ~60 s before measuring (sustained numbers), interleaved baselines (A B A B), a "clean reload" button (old phone keeps losing ?bench). Per-file download timings dropped: load fixed.
- Phase 2/3 CPU renderer (decided 11-29, memory feedback_flux_cpu_renderer): never animates; no WebGL2 or GPU off = one CPU still, Drive/Game disabled; auto exposure -> adapt; ~38 tests touch the CPU path (18 set gpuRenderer false): retire CPU-animation tests, repin reference tests to GPU images within a margin. Own branch, after the merges.
- Mac bench-run hang: fixed by GW (the freeze was CPU frames); watchdog + heartbeat now in tools/bench-run.js.
- Older list: see "Resume point (11-28 late)" above (wet bounce 2 s first toggle, crashes with many settings, ribbon cache default, unexplained items, backlog).

## CORRECTION to "TAA measurement, first try" (2026-11-28)

I had the precedence backwards. drive-three-halo.js:828: `ceN = refineN ? 0 : (haloConeEqui on ? CE_STEPS : 0)`. The crossing refinement WINS: with
refine 64 set, cone-clipped equiangular is ignored, and the jitter ("scatter sampling") and refinement are both live, as Anya sees them.
So the first run was a valid test after all, and its result stands as a finding (OBSERVED, city, one still pose):
averaging the existing step jitter over 1..16 frames changed the table by at most 0.1 pt. The error from fewer bins (8: 4.4 % vs truth) and coarser cells
(4: 6.4 %) did not move with averaging at all. INFERRED: those errors are bias (the wrong shape, from interpolating coarse knots or cells), not noise, and
TAA only removes noise. To buy back coarse cells or bins, the bias has to be turned into noise first, by moving the grid or knots each frame. That is what
`taa2.js` tests (grid offsets for cells; fewer steps / refine with per-frame step jitter).

## TAA measurement 2 (`taa2.js`, `taa2-856.jsonl`), 2026-11-28

Mac, headless ANGLE Metal, 856x482, bench city + mountain still poses, PROFILE with stagger off. Error = relative L1 vs truth (cells 1.4, 32 bins,
refine 256, 16 frames). GPU ms = median table draw time per build. Controls passed: repeat 0; a half-cell grid offset, undone in the reader, 2.2 % vs 6.9 % not
undone (city), 13.1 % vs 24.2 % (mountain), so the offset reaches the shader.

**OBSERVED**
- today vs truth: city 3.9 %, mountain 19.9 % (whole ray 20.1 %; 41.5 % at 40 m). Today 12.1 / 8.4 ms, truth 95.6 / 64.8 ms.
- B, grid offsets averaged over N frames, vs truth (N1 -> N16): d2.8 city 3.9 -> 3.7, mountain 19.9 -> 16.1. d4 city 6.5 -> 6.2, mountain 26.0 -> 26.4.
  d5.6 city 9.7 -> 8.9, mountain 39.8 -> 39.0. d4 b8 noisy (mountain 31-41). Averaging recovers almost nothing at cells 4 and 5.6.
- A, fewer steps / lower refine, per-frame step jitter (N1 -> N16): city 3.8-4.2 % everywhere, mountain 17.7-20.9 %. Steps 6 -> 2 adds at most ~1 pt at
  N1, and averaging takes most of it back. Refine 16 scores no worse than 64 (mountain 18.0 vs 19.9).
- Cost: refine 64 -> 16: city 13.0 -> 7.9 ms, mountain 9.1 -> 6.9. Steps 3 + refine 16: city 6.4. d4: city 6.8, mountain 5.3.

**INFERRED / caveats (data-quality check on my own tool)**
- The reader ignores the first moment: the PROFILE has haloMoment on, so the real lookup places light inside a bin by the glow-weighted mean depth. The
  per-depth numbers (and the 41.5 % at 40 m) are partly my reader's error. The whole-ray column does not depend on it.
- Refine's visible effect (Anya: front/back weighting across bin boundaries, valley case) is exactly the in-bin placement the reader does not model,
  and neither pose is the valley case. "Refine 16 is as good" is NOT established; it needs her eye.
- The grid result tests naive TAA (upscale each frame bilinearly, then average). Averaging shifted bilinear reconstructions converges to the scene blurred by a
  tent one coarse cell wide, so it cannot recover detail by design. Upsampling TAA (FSR2 / TAAU style) instead accumulates each frame's samples into a
  fine history, weighted by distance to the sample position. Not tested yet: needs the raw tables saved and an offline accumulation.
- Where cost goes: the crossing refinement is ~40 % of the table on Mac, and the step count matters less than the refinement.

## Bins x crossing refinement on the final image (`refine-bins-image.js`, `refine-bins-image.jsonl`), 2026-11-29

Mac, headless ANGLE Metal, 856x482. Error = sum |L - L_truth| / sum |L_truth - L_off| on the HDR sim image (luminance), i.e. the miss as a fraction of the halo's
own light; truth = cells 1.4, 32 bins, refine 256. Cells 2.8, refine neighbour on (bench PROFILE). Table ms = median of 5 builds (noisy, about +-1 ms).
Controls: truth repeat 0; halo light > 0. A rerun that loads each pose once and only switches the halo options gave identical errors, with 0.00 % drift
(truth and off shot again at the end), so the first run's reload-per-shot did not contaminate it.

**OBSERVED** (err % / table ms)
| | refine 8 | 16 | 32 | 64 |
|---|---|---|---|---|
| city bins 8 | 15.2 / 1.8 | 15.7 / 2.9 | 15.3 / 3.3 | 15.2 / 5.0 |
| city bins 12 | 12.0 / 3.2 | 11.9 / 3.8 | 11.7 / 5.6 | 11.7 / 7.4 |
| city bins 16 | 10.2 / 3.5 | 9.9 / 3.9 | 9.9 / 5.2 | 9.8 / 6.7 |
| city bins 24 | 7.2 / 5.4 | 7.0 / 5.9 | 7.0 / 6.7 | 6.9 / 10.7 |
| mountain bins 8 | 24.2 / 2.4 | 17.2 / 2.6 | 16.2 / 3.6 | 15.6 / 5.2 |
| mountain bins 12 | 31.1 / 3.3 | 16.8 / 2.5 | 15.9 / 5.6 | 15.7 / 5.7 |
| mountain bins 16 | 16.6 / 4.2 | 15.7 / 4.6 | 15.2 / 5.1 | 15.1 / 6.6 |
| mountain bins 24 | 15.9 / 6.3 | 15.0 / 4.9 | 14.9 / 7.1 | 14.9 / 6.5 |
| straight-2033 bins 8 | 29.5 / 1.5 | 17.9 / 1.9 | 22.2 / 2.7 | 15.3 / 4.6 |
| straight-2033 bins 12 | **64.3** / 2.2 | **62.5** / 2.5 | 17.7 / 3.5 | 16.1 / 5.0 |
| straight-2033 bins 16 | 17.3 / 3.1 | 21.1 / 3.2 | 14.5 / 4.1 | 15.2 / 4.8 |
| straight-2033 bins 24 | **63.0** / 5.3 | 18.2 / 5.1 | 16.8 / 5.9 | 15.5 / 6.4 |

Looked at the raw images (crops `rbi-straight2033-b12-r8-crop.png`, `-b16-r32-crop.png`: config / truth / |diff| x4, tone-mapped luminance):
at bins 12 refine 8 the glow of the oncoming car on the crest is spread toward us: the car's silhouette is washed out, and the beam's apex is a flat blob.
Refine 32 restores most of the apex.

**INFERRED**
- City: bins buy the look, refine buys nothing measurable (<= 0.4 pt). There, adding bins is the cheaper path to quality.
- Mountain / straight: below refine 32, error jumps around with the bin count (the 64 % cases). That looks like a lottery on where the car sits inside its
  crossing bin. At refine >= 32, every bin count lands at 14.5-17.7 %. That fits Anya's "refine 32 makes up for a low bin count".
- That lottery changes as a car moves through the bin edges, so on the road it is flicker, not a fixed error. That is temporal noise, which TAA can
  average away *if* the bin edges are jittered per frame. Candidate for step 3 alongside the grid jitter.
- Refine 64 buys at most ~1 pt anywhere, for +1.5-4 ms on Mac.
- The ~15 % floor on the mountain poses does not move with bins or refine: it is the cells (2.8 vs truth 1.4) or something else. Untested.

## TAA step 3 on the final image (`taa3.js`, `taa3.jsonl`), 2026-11-29

Each frame: table grid shifted by a Halton sub-cell offset (table and lookup both follow), bin edges moved by a Halton fraction of the log gap. Combined
over N frames as a plain mean and as a TAAU-style weighted mean (weight by distance to that frame's nearest cell centre, sigma 0.35 cell). Still poses.
Controls passed on all three poses: repeat 0; half-cell offset with the lookup following 3.4 / 10.8 / 9.5 % vs table only 8.8 / 20.3 / 23.3 %; edge
jitter changes the image (4-10 %).

**OBSERVED** (err %, plain / weighted are identical to 0.1-1 pt, so one number; N1 -> N2 -> N3 -> N8)
- Bench (2.8, 16, r32): city 9.9 -> 9.5 -> 9.5 -> 9.3; mountain 15.2 -> 14.9 -> 14.9 -> 14.8; straight 14.5 -> 14.7 -> 14.9 -> 14.4. Nothing to gain.
- Coarser cells do not come back: city 4/16/r32 13.6 -> 13.0 (N8); mountain 27.6 -> 25.7; straight 25.1 -> 25.4; 5.6 cells flat too.
- The bin lottery averages out, slowly: straight 2.8/12/r8 64.3 -> 32.6 -> 41.5 -> 22.2; mountain 31.1 -> 22.2 -> 20.6 -> 16.5;
  mountain 4/12/r8 52.4 -> 38.4 -> 31.4 -> 25.4. At 2-3 frames (Anya's limit) it is still 20-40 %, worse than refine 32 at N1.
- Edge jitter sometimes hurts at small N (straight 2.8/8/r16: 17.9 -> 32.7 at N3).
- Table ms, Mac: bench 3.1-4.9; 2.8/16/r8 3.2-4.2; 4/16/r16 1.9-2.3; 4/12/r8 1.1-1.7.

**INFERRED**
- The weighted mean equals the plain mean, and sub-cell offsets do not recover coarse cells. The cell error is not sampling aliasing that jitter
  can reach. Most likely it is the table's own low-pass: the light blur pass (1 cell, on whenever jitter is on) plus bilinear reads both scale with cell
  size, and a blur is bias that no amount of averaging removes. Untested: grid jitter with haloBlur off (the blur exists to hide the noise TAA would
  average instead).
- For the bin lottery, refine 32 is the cheaper fix than TAA within 2-3 frames: it costs ~0.8 ms over r8 at 16 bins on Mac and is right on frame 1.
- Still poses only. On the road the lottery is flicker, and a 2-3 frame history might hide flicker better than this error number suggests. That needs
  a motion test or Anya's eye.

## TAA app build vs taa3 (11-29, `taa-app.js`, `taa-app.jsonl`, build 5fc1a96)
Same harness and metric as taa3 (final image, error vs cells 1.4 / 32 bins / r256, Mac headless ANGLE Metal, bench PROFILE). Error % at TAA off / 2 / 3 / 4, after N+2 frames on a still pose.

| pose | config | off | 2 | 3 | 4 | taa3 (N1/2/3/4) |
|---|---|---|---|---|---|---|
| city | 12, r8 | 12.0 | 12.2 | 12.0 | 11.3 | 12.0 / 12.1 / 11.9 / 11.4 |
| city | 16, r32 | 9.9 | 9.7 | 9.3 | 9.4 | 9.9 / 9.5 / 9.5 / 9.4 |
| mountain | 12, r8 | 31.1 | 17.6 | 25.4 | 15.5 | 31.1 / 22.2 / 20.6 / 19.3 |
| mountain | 16, r8 | 16.6 | 22.5 | 17.1 | 14.8 | 16.6 / 16.2 / 15.9 / 14.8 |
| straight 2033 | 12, r8 | 64.3 | 23.1 | 24.3 | 18.1 | 64.3 / 32.6 / 41.5 / 37.0 |
| straight 2033 | 16, r8 | 17.3 | 19.8 | 25.8 | 16.8 | 17.3 / 19.1 / 17.7 / 15.9 |
| straight 2033 | 16, r32 | 14.5 | 18.0 | 15.7 | 22.9 | 14.5 / 14.7 / 14.9 / 14.6 |

- OBSERVED: off reproduces taa3's N1 to the decimal (the off path is unchanged).
- OBSERVED: the no-jitter control (`SL_TAA_NOJIT`, TAA 3, every slot the same table) is 0.001-0.09 % from off. So the atlas rows, the slot offsets and the average read right. History valid counts are 2 / 3 / 4 as asked.
- OBSERVED: the lottery case (straight 12/r8) improves 64 -> 18-24 %, better than taa3's own numbers.
- OBSERVED: some cases come out worse than off: straight 16/r32 N4 22.9 vs 14.5; straight 16/r8 N3 25.8; mountain 16/r8 N2 22.5.
- INFERRED: which Halton frames sit in the window differs from taa3 (the app's index runs on through the settle frames). With 2-4 samples of a lottery, an unlucky set can lose to the one fixed draw that off happens to get. A still pose only shows one window; on the road the window rolls every frame, so it is the average over windows that counts. Not measured.
- Table ms is unchanged: the history copy is cheap. The lookup's N x reads are NOT in these ms, and their cost is unmeasured (phones especially).

## Anya's look verdict on TAA (11-29, new phone, 5c36b4d, mountain pass, paused pose)
- "TAA is amazing": at 6 bins, cells 1/2.8, refine 8, TAA 4 the glow looks close to the 32 bins / 1/1.4 / r64 reference, with no noticeable ghosting. With TAA off the same settings show hard banded slabs.
- Performance not judged: the phone was warm and frame rate varied with traffic density.
- Her next ask (idea, not built): a mixed-resolution table, with the furthest 1-2 bins (the ones nearest the source lamps, where 1/4 blobs up) at 1/2 and the rest at 1/4, as a low setting. Auto today drops the whole table.
- Screenshot 4 had cone-equiangular on together with refine 16: CE is ignored there (refine wins), so that shot is just refine 16.

## Far bins fine (haloFarFine, 11-29, `ff-app.js`, `ff-app-r32.jsonl`, `ff-app.jsonl`)
Built: the last 1 or 2 bins at 2x the table resolution (half the divisor), in one texture after the coarse tiles. Same final-image metric (truth: cells 1.4 / 32 bins / r256).
- **Plumbing control (OBSERVED):** with `SL_FF_SCALE=1` (fine tiles at the coarse size), FF reproduces off to within 0.003-0.007 %, with every blur and jitter combination. It is also a regress check (FF-far-fine). Any FF difference is resolution, not a bug.
- **Refine 32 (no lottery), table 1/4 vs 1/4+FF2 vs 1/2:**

| pose | bins | TAA | 1/4 | 1/4+FF2 | 1/2 | ms 1/4 / FF2 / 1/2 |
|---|---|---|---|---|---|---|
| mountain | 6 | off | 27.8 | 13.0 | 12.1 | 1.6 / 3.7 / 5.9 |
| mountain | 8 | off | 25.7 | 19.5 | 9.5 | 1.6 / 3.1 / 6.3 |
| straight | 6 | 4 | 29.4 | 16.9 | 21.7 | 1.2 / 2.3 / 3.7 |
| straight | 8 | 4 | 26.0 | 17.9 | 9.6 | 1.3 / 2.1 / 4.5 |
| straight | 12 | 4 | 25.3 | 21.9 | 8.0 | 1.3 / 1.9 / 5.2 |
| city | 8 | 4 | 18.1 | 17.2 | 13.4 | 1.6 / 3.8 / 5.9 |

- OBSERVED: FF2 always lands between all-1/4 and all-1/2. It is near 1/2 at 6 bins, where the last two bins are wide and hold the far cars; the gain shrinks as bins go up (the last 2 of 12 cover less depth). FF1 rarely helps. City gains little: its error is near cars, not far ones.
- Cost: FF2 table is about 1.5-2.5x all-1/4, against 3-4x for all-1/2 (Mac).
- At refine 8 the lottery swamps it: single-pose numbers are not monotone even for all-1/2 vs all-1/4, and FF1 / FF2 sometimes lose (`ff-app.jsonl`; the first run, `ff-app-v1-basebug.jsonl`, used a bilinear coarse base under the fine knots; the fix changed the numbers by <1 pt).
- INFERRED low tier to try: 6 bins + FF2 + TAA, refine 16-32.

## The merge (11-29 ~03:20 local)
- Merged into halo-perf, in order: halo-taa 79af341 (cbddf91), trees-road a06fff9 (37309bd; tree session said a06fff9 over e17652d: adds the working shade-once, off by default), glare-model ae10855 (6a93e55: glare model + HDR output via the WebGPU presenter, both opt-in).
- Conflicts: drive-anim look projection (union of both option lists), drive-bench (forest gets the trees v4 steps, city/mountain keep ours, exports union; BENCH_VERSION 10), BEN-benchmark (trees' checks renumbered 8, 9), gate.js (token-level 3-way merge), GST 'final' lap moved after the HDR hand-off. Both sides' v4 phone runs kept (trees' copy as *-trees.json). Docs regenerated.
- Node: all green but t3-ui-jsdom (missing jsdom, known). glare-model 21/21, halo-taa 26/26, options-registry 39/39, both audits pass.
- GPU regress set: running at push time; results go below.
- GPU regress after the merge (OBSERVED): 13/16 pass (TL, LC, UX2, BEN 9/9, GR, CPU-FALLBACK-PAUSE, RB, GST 17, TAA-halo 27, FF 29, FS 39, GM 12, GM2 7). TS-shade-once 2/3, TS-tree-style 8/9, TS-undergrowth 8/9 all fail only check 1: the object/leafy shader text hash vs the pin from eed5ae7. INFERRED: pin drift from halo-perf/TAA shader changes after eed5ae7 (TAA hit the same thing and moved its pins to HALO_TAA-stripped text, d0f389e); not checked. Fix: repin, or hash the stripped text like TAA did.
- NEXT (resume here): (1) TS-* check 1 pins (above); (2) the planned bench changes (60 s warm soak, A B A B baselines, clean-reload button) ship as **v11**: the merge already took v10; (3) CPU renderer phases 2-3 on their own branch.

## Cache-key "camera position" claim: retracted (11-29 evening)
An outside review said farDraw and taaStore reset every frame while driving because their keys include `eye.join()`.
OBSERVED: the eye is a constant (`drive.js` `eyeFor = () => EYE.slice()`, set once on the config, `drive-anim.js:1927`);
the world moves around a fixed camera, and touge lamps are mapped into the car frame. So `eye.join()` never changes
while driving and the keys are fine. Car motion is what the jump tests already handle. No change made.
Real finds from the same review pass: GPU-stage probe stalls every 8th frame (debug only), and the lamp cones
(8 lamps x 8 steps every pixel, twice, object pass at 2x res) = 90-120 -> 30-40 fps on the 18 Pro Max (Anya, phone).
Next: cone meshes (back faces), low-res target + depth-aware composite, then APSF multiple-scatter glow (Narasimhan & Nayar 2003).

## LCR: low-res lamp cone (option lampConeRes, 11-29 evening)
Built: one 16-sided cylinder mesh per street lamp (up to 24; radius 4 x head height, lamp head down to the road), drawn back faces only
into a low-res glow image after the objects; each pixel marches only its own lamp, only inside the cylinder, stopped at a low-res depth
(nearer of object and ground). Then added to the ground layer and the object layer with depth-aware upsampling (5 % depth gap = weight e^-1).
Values: legacy (default, the old two full-screen passes, byte-identical) / half / quarter / eighth (per axis). Signal cones stay legacy.
OBSERVED (LCR test, Mac GPU, urban tile, vis 200, 3 lamps): brightening vs legacy 0.998 / 1.000 / 0.996 (half/quarter/eighth), never darker;
per-pixel diff p99 2/255, max 68-82/255 at lamp heads and pole/tree edges (63 px over 20/255 at quarter).
NOT a speed result: Mac real-frame mean legacy 9.6 ms vs quarter 10.8 ms (p95 11.8 vs 17.3), noisy, 3 lamps, and the Mac is not cone-bound.
The phone is the test that matters. Pass-frame pose in the test had no visible lamps: the pass path ran but is visually unchecked.
Decisions (Anya, 11-29): quarter res; weather rework next (types haze 5 km/0.7, light mist 2 km/0.8, mist 1 km/0.8, fog 300 m/0.9,
dense fog 100 m/0.9, rain 2-5 km/0.95; snow later), one forward-scatter value feeding own beam, halos and cones; then surface-bounce floor;
then APSF glow (street lamps and signals first, oncoming later). Own-beam target (Anya's driving): faint below medium mist, often only on
high beam, visible only 10-30 m ahead. Found in passing, INFERRED from reading the code (not run): signal cones add nothing on flat frames
(cFloor = the lamp's own height, so the slab has zero thickness), but still cost a full-screen pass, and in low-res mode the signal draw
is still that legacy full-screen pass, so with signalConesOn the cost remains.
LCR checks (11-29): LCR 9/9 incl. a lit pass pose (d 980, 3 heads: ratio 1.018, never darker, max 147/255 at a few edge pixels).
GST, TOUGE-AIR, TOUGE-AIR-RIBBON pass. PRE-EXISTING (same failures and same hash aeb3f881 on 4e2ec23, before LCR): CD-lampcone-depth and
E2-pass-lamp-cone flat-frame pin 88770bcd (pin drift from earlier merges), LCM1 object check (canvas 918x516 vs object target 1836x1032: samples 2).
NEXT (resume here, 11-29 late): Anya phone-tests cone res legacy vs quarter (forest + lamps + haze, gpuStages off, total fps); if quarter wins,
flip the default (defaultHistory entry + frozen copy in tests/options-registry.js + defaults version bump). Then step 2: weather-type rework
(table above), step 3: surface-bounce floor, step 4: APSF glow (paper: Narasimhan & Nayar CVPR 2003, series valid for T > 1).
Still queued from before: TS-* shader-hash pins, bench v11, CPU renderer phases 2-3.

11-29 (after compact) signal cones, read from code (drive-three-lampcone.js ~109 and ~468; not run): on flat frames the signal's height band is set to run from the lamp's height to the lamp's height, so every ray is rejected and the signal cone adds nothing, while still costing a full-screen pass. On mountain-pass frames the band runs from the road up to the lamp, so only the lower half of the beam can show. Signal heads (drive-scenes.js signal()) only face the oncoming lane; no cross-street heads exist. Anya's phone A/B: quarter is usable; eighth (about 80x45 px at sim 640x360) breaks up into visible blocks; her timings are too jumpy to call a speed winner yet.

11-29 Mac timing of Anya's t-junction state (forest, max foliage, sodium lamps, visibility 200, cone gain 2, quarter; loaded with loadState; Mac M4 via ANGLE Metal, sim 944x531 vs her 880x880). OBSERVED, 3 alternating rounds, first round is warm-up:
  played frames (frame-to-frame ms): off 14.4/13.4, legacy 14.4/13.2, quarter 13.8/12.9, street lamps off 13.9/12.6
  GPU-synced back-to-back (RF.DriveAnim.bench(40)): off 13.0/12.6, legacy 12.2/12.4, quarter 12.3/12.2, street lamps off 11.8/12.0
So on the M4 the cones cost under about 0.4 ms in this scene, within noise; even street lamps off saves under 0.5 ms. The Mac cannot reproduce the phone's 90->30 fps drop. THEORY (untested): the phone cost is not plain fill rate (the M4 is only about 5x faster, which would put the phone at a few ms, not the 20+ ms seen); candidates are how iOS Safari compiles the 8-lamp x 8-step unrolled loop (register pressure), or per-frame CPU work tied to lamps. Settling it needs phone stage numbers (gpuStages on, same pose, off / legacy / quarter).

11-29 reference photo (Anya, phone with variable aperture, parking lot, clear night, through the windscreen): LED lamp heads light the tree canopy under them brightly from above (the expensive case in the sim: many leaves lit by several lamps), but no cone is visible in the air at all. Clear air should show no lamp cones; keep that as the floor for the weather rework. Also in frame: the camera's aperture-blade starbursts (crisp, not the eye's), a long windscreen streak at right angles to the wiper arcs, and lens ghost dots across the frame centre from the lamp.

11-29 SIGFIX (signal cones), OBSERVED on the Mac with Anya's t-junction state, 40 m back so the signals are 41 and 50 m ahead, street lamps off:
  two bugs, not one. (1) the height band on flat frames was head to head (zero thick), so nothing drew. (2) even with the band fixed, the signal
  came out at 0.3 cd on axis (signal table peak 0.026 x emit/1000 = 12); a gain-200 render showed a faint 8/255 glow, which is how this was found.
  Fix: band from the road to 10 m above the head, table mirrored above the head, on-axis peak 600 cd (ASSUMPTION, ITE minimum ~400 cd red).
  Signals draw with their own shader variant (FRAG_SIG). Editing the shared shader moved one street-lamp pixel by 1/255 (the GPU compiles changed
  text slightly differently), so the street shader text is now untouched: CD flat frame back to aeb3f881 (same as before), LCR passes,
  frenchie-signal-cones / lampcone-signal-restore / barbicane pass. Result: a green glow around the lit head in 200 m fog, up to 118/255 brighter, trees in front block it.
  Not fixed: the signal draw ignores depth (it is drawn into the ground layer, so objects cover it but it doesn't stop at a wall behind the signal);
  signals stay on the legacy full-screen pass in low-res cone mode. Seen in passing: her own-beam air scatter (scatter 16, table, high beam) draws as a hard white V-shaped wedge.

11-29 WX (option weather, default legacy). A weather type sets visibility and the scatter phase together (drive.js WEATHER):
  type        vis     forward g   lidar ratio S   back-lobe weight (g -0.6)   phase at 0 / 20 / 90 / 180 deg
  haze        5 km    0.7         50 sr           0.015                       1.48 / 0.55 / 0.023 / 0.020
  light mist  2 km    0.8         30 sr           0.036                       3.45 / 0.55 / 0.014 / 0.033
  mist        1 km    0.8         25 sr           0.044                       3.42 / 0.54 / 0.015 / 0.040
  fog         300 m   0.9         18 sr           0.067                       14.1 / 0.35 / 0.008 / 0.056
  dense fog   100 m   0.9         18 sr           0.067                       14.1 / 0.35 / 0.008 / 0.056
  rain        3 km    0.95        20 sr           0.062                       58.2 / 0.18 / 0.005 / 0.050
  legacy SCAT (0.7 x g0.7 + 0.3 x g-0.4):                                     1.06 / 0.40 / 0.032 / 0.099
  The lidar ratio S (extinction / backscatter) pins the phase at 180 deg (= 1/S), which is what our own beam is seen at. ASSUMPTION, from
  memory of typical lidar values, to verify: water droplets ~18 sr, continental haze ~50 sr; mist and rain values are my interpolation.
  INFERRED: legacy backscatter (0.099) is 2-5x the lidar-based values (0.02-0.056), and Anya's saved states run scatterGain 0.25, which lands
  legacy at ~0.025: she had already tuned the own beam into the physical range by eye.
  Reaches: fog/extinction, own air beam (CPU + GPU, direct + table), lamp cones (two-lobe phase behind #ifdef WX, so the legacy shader text is
  unchanged), signal cones. The oncoming halo keeps the legacy phase on purpose until the APSF glow lands (its forward peak would be counted twice).
  Tests: tests/weather.js (node, all pass: phase integrates to 1, 180-deg value = 1/S, legacy untouched), tests/regress/WX-weather.js (GPU, all pass:
  unset == legacy bytes, every type changes the frame, mist after fog == mist after legacy (no stale cache), legacy again == first legacy, UI hides
  the visibility select while a type is set). LCR passes. Mean brightness top/bottom half: legacy-200 66/30, haze 12/15, light mist 21/16, mist 32/18,
  fog 43/17, dense fog 53/17, rain 9/13. Gains (scatterGain, haloGain, lampConeGain) untouched: retune by eye with Anya.
  WX follow-ups (same day): the air rule in the registry now reads "a visibility OR a weather type" (cond any). BUG I MADE AND CAUGHT: two
  `// WX:` comments landed mid-line in long one-line statements (drive-three.js uniform line, lampcone build line) and commented out the
  rest of each line: the own air beam's range/ambient/wetness/sheen uniforms and the lamp cone gain were never set. WX-weather passed anyway;
  SD/SF caught it (beam frame == beam-off frame). Fixed (/* */), and WX now also checks cone gain 2 brightens and the air beam adds light.
  After the fix SC, SD, SF, FG fail exactly as on the pre-change copy (old baseline pins: SC/FG clear c9392f6a, SD direct 2a0e811b) and pass otherwise.
  The own-beam table builds over a few frames, so a "stable" frame can be caught before it lands: the WX byte checks now run with the air beam off.

11-29 APSF (option apsfGlow: off / 0.5 / 1 / 2, default off; js/apsf.js, drawn in the low-res cone pass).
  Paper re-read (pdftotext of the CVPR03 PDF): eq. (5)-(6) as coded; "does not converge for T <= 1"; "fog produces narrower glows than haze";
  wide glows need < 10 terms, narrow (T near 1) many. Coded with 400 terms; node test: net outward flux of every row matches the closed form
  (4 pi / 3)(g1 + g2) to 4 decimals, wider with T, narrower with q, no negative values.
  The glow is BROAD at T > 1: share of the glow within 20 deg of the lamp is ~15 % at T 1.2 (q 0.9), ~6 % at T 4. The sharp core round a lamp
  is the direct light, the eye glare and the single-scatter cone, not this.
  ASSUMPTIONS (ours, the paper gives I0 only as an integration constant): row scale = net outward flux 1, times the twice-or-more scattered share
  1 - e^-T (1 + T) of I0 / R^2 (the cone already draws once-scattered light: 0.26 at T 1, 0.59 at T 2, 0.91 at T 4, fades below 1, no pop);
  sources isotropic, I0 = lumens / 4 pi (sodium 9000 lm ~716 cd; a 600 cd signal with a 15 deg beam ~21 cd, so signal glows are ~35x weaker);
  occlusion smoothstep(0.5 R, R, depth). q: the weather type's g, else 0.75 / 0.8 / 0.9 by legacy visibility (paper fig. 5).
  Needs the lamp cone on and cone res half / quarter / eighth (the control hides otherwise, rule coneLow). Up to 16 sources (street + lit signals),
  one full-screen low-res pass (the glow spans tens of degrees, so per-lamp sprites would cover the screen anyway). Oncoming headlamps later.
  APSF results (Mac, urban tile, weather fog 300 m, quarter cone res, exposure fixed): all asserted checks pass (unset == off bytes; glow draws,
  3 sources; never darkens; 2x > 1x; off again == first off; haze adds under 10 % of fog's). Mean frame brightness 30.2 -> 36.0 (1x) -> 40.9 (2x).
  Auto exposure DATA came out identical to fixed (30.2 -> 36.0): I don't think adapt actually ran on the paused test page, so the
  "glow pulls exposure down" question is NOT answered. Legacy untouched: CD flat aeb3f881, LCR pass, SD/SF/SC/FG match the pre-change copy.
  Seen while testing: the own air beam (table mode) in legacy 200 m air with high beam draws as a hard, noisy white V wedge on the road
  (screens in scratch); that is likely the "own beam looks wrong" Anya mentioned. Not touched yet.

11-30 Anya's phone screens (A20 Pro / iPhone): APSF "amazing but lacking outside heavy fog"; the signal glow lights only the sky and leaves
  crisp tree silhouettes; oncoming cars deserve APSF; the pass cliff is a void. Anya on the V wedge: arguably CORRECT (the hottest part of the
  beam just ahead backscatters most, as a hard edge); only wrong part is the apex, which the bonnet would hide. High beam in fog = a blob over
  everything, which is the point. So the "V wedge artifact" is retracted as a bug; a bonnet cut-off is the open item.
  Her idea (not started, discuss first): fixed benchmark scenes (static object count, fixed oncoming traffic) because the shuffled scenes and
  phone throttling make timings jumpy.
SIGOBJ (signal glow on objects): CAUSE: the signal glow drew into the ground layer only and the object layer (trees, posts, cars) was pasted
  over it, so the glow showed only where the sky/road was visible and every tree stayed a black silhouette. Street lamps already had an object
  pass (cone up to each object's own distance); signals never got one. FIX: FRAG_SIG_OBJ (the signal shader + the object-pass replacements),
  drawn after the street-lamp object pass when a signal is lit (both legacy and low-res cone res). OBSERVED: trunks and foliage beside the road
  now pick up green; an overhead canopy nearer than the signal and above its beam stays dark (INFERRED correct: the lit air is behind it).
  Frames with no lit signal: unchanged (t-junction sig-off frame identical to HEAD apart from the fps text).
APSF-CARS: oncoming and preceding lamps (D.trafficSources) join the APSF sources. ASSUMPTIONS: ~1000 lm per headlamp (isotropic ~80 cd);
  because a headlamp is aimed and fog scatters forward, the strength blends from the cd aimed at us to the isotropic value with
  m = exp(-(1 - q) T) (similarity relation: direction is forgotten after ~1 / (1 - q) scattering lengths). Isotropic-only first try: max +5
  levels in fog, too weak to see. Off frames == HEAD (mean 18.39 both).
  HARNESS LESSON: setting two options in one step (weather + apsfGlow) on a paused frame rendered with the OLD apsfGlow; one option per step
  is reliable. Several "off vs on identical" readings earlier today were this, not the renderer.
TOWN (option distantLights off/on, pass only, js/drive-three-town.js + RF.Touge.absPose): ~1200 fixed lights (4 towns + farms) 4.6-17 km from
  the route origin, 350 m below the pass start, in ABSOLUTE route coordinates (absPose walks the tile arcs from station 0; matches the route
  frame to 1e-12 m). The road stays within 2.4 km of the origin over 20 km. 2x2 px points behind the ribbon; L = cd / d^2 x exp(-sigma d) /
  (4 px solid angle), sigma floored at clear air 40 km. OBSERVED at 2946 m (40R): a band of orange/white specks past the guard rail in clear
  air; gone in haze (5 km vis at ~9 km: e^-7) and mist. No sky glow over the towns yet (at white 5 cd/m^2 a real dome is < 0.1 %).
LIGHT-MIST JUNCTION (t-junction state, 4 sodium lamps, BACK 60 m, light mist 2 km, glare off): OBSERVED the cones alone already give a soft orange
  ball round each lamp head fading down the cone, the lit stretch reading as the only bright place; APSF 1x on top adds little (T < 1 for these
  lamps, as predicted). Mist (1 km) is a clear step brighter. So Anya's roundabout memory is mostly single scatter near the heads, which we draw.
APSF-CARS readout (pass 40R, fog 300 m): the replayed oncoming car was at 67 m (traffic had moved from the saved 289 m): T 0.88, toEye 140 cd,
  m 0.92. Glow small: +4 levels max in fog, +7 in dense fog (mean 11.2 -> 13.2). By the model this is right: under T ~1 little light is scattered
  twice, and the twice-scattered light is spread over tens of degrees. The "lit fog volume round the car" Anya means is the beam's SINGLE
  scatter (the traffic halo table), which falls off as e^-sigma d toward us; that is the place to look next, not APSF.

11-30 (later) Anya: signals should light their surroundings; add cross-street signals; a fixed-track benchmark. Render-tech ideas went to
  HANDOFF-render-tech.md for a separate session.
XSIG (option crossSignals, default off): one head per side road at each junction, facing down it, opposite cycle (green while ours is red,
  amber its last 3 s). Node test tests/cross-signals.js: intersection 2 heads, T 1, normals at 90 deg to ours, colours by phase all as designed.
  OBSERVED at the t-junction (40 m back, fog): the side-on head shows as a faint red glow off to the right by the sign.
SIGLIGHT (option signalLight, default off): the nearest 8 lit heads within 200 m light ground and objects in the shared shade() (behind the
  SIGLIGHT define), 600 cd, Gaussian sigma 15 deg. The wet-road streak was ALREADY there (surfaceSources puts a lit signal disc in the
  reflection list, ~190 cd at the eye, with surfaceSheen on); a second entry I added double counted it and was removed.
  OBSERVED + INFERRED: at 41 m dry, almost nothing shows (600 cd at 41 m = ~0.36 lux on the road, ~0.008 cd/m^2 vs display white 5): right by
  the numbers; the visible effect is close up and on wet roads.
  BUG I MADE AND CAUGHT: a wet-sheen line inside the SIGLIGHT loop repeated the material-gate text that withMaterialIds rewrites (it demands
  exactly one copy), so the GPU renderer refused to start ("sheen/streak id gates changed") even with the option off. Removed it (the streak
  turned out to exist already, above). frenchie-signal-cones' call-site count 2 -> 3 (the cross head).
TD timedemo (bench v11, Timedemo button, RF.DriveBench.run({ timedemo: true })): real-frame runs drove by the wall clock (OBSERVED in
  drive-anim pump/tick), so devices at different frame rates drew different frames. Now a fixed 1/30 s per frame from the reset start pose and
  traffic, a capped step count (a device that overshoots the frame count holds still), 50 km/h, 30 warm + 90 timed frames; each row records a
  track hash (end pose + traffic state). Plain run() unchanged.

## STREAK-TOP (11-30): where a wet streak's bright part sits (OBSERVED, experiments/halo-perf/streak-profile.js, CPU wetGGX/wetLobe, flat-cd lamp straight ahead, eye 1.2 m)
- Ideal mirror: the image of a lamp h m up at D m sits atan((h+1.2)/D) below the horizon; the pole base atan(1.2/D). Anya's expectation: dark road between them.
- Lamp 8 m up at 40 m: base 1.72 deg, mirror image 12.95 deg. GGX peaks at 3.61 deg, still 10% of peak at 1.96 deg, ~2% at the base. Legacy lobe peaks at 2.37 deg, ~7% at the base.
  At 20 m: image 24.7 deg, GGX peak 11.3 deg. At 100 m: image 5.26 deg, GGX peak 0.90 deg.
- So the brightest part sits near the pole base, not at the mirror image, and the top edge reaches the base. INFERRED cause: the along roughness (0.25) is broad enough that
  the 1/r^2 from the lamp (road points near the pole are much closer to it) and Fresnel at grazing pull the peak up toward the pole. A smoother film moves it down to the image.
- INFERRED knock-on: the wet veil mirrors each lamp at z -> -z (the ideal image), so the glare sits where the streak should be, not where it is drawn.

## WETTUNE (11-30): streak gain, length, width, tail (options wetGain / wetAlong / wetAcross / wetTail, all default = shipped)
- wetGain multiplies the streak-only weight (GPU `wetness` uniform, CPU wetS at the three streak sites). Road darkening, wet bounce and the veil are untouched.
- wetAlong / wetAcross replace WET_GGX's 0.25 / 0.05; wetTail beckmann swaps GGX's power-law tail for anisotropic Beckmann (+ its Smith term, Walter 2007 fit).
  GPU: behind the WETTUNE define, set only while a value differs from the shipped ones.
- OBSERVED (tests/wet-tune.js): both distributions integrate to 1 (GGX 0.9997 in a finite slope window, Beckmann 1.0000). Lamp 8 m up at 40 m:
  wetAlong 0.06 moves the brightest point from 3.60 to 11.69 deg below the horizon (mirror image 12.95). At the pole base, relative to peak: GGX 2e-2, Beckmann 7e-6.
- Pins updated in tests/frenchie-dry-streaks.js (the sites now read wetS = wetEff x gain).

## STREAKPAT + STREAKOCC (11-30): options streakLampPattern / streakOcclusion, default off
- STREAKPAT: street-lamp entries in the reflection list carry their street side (reflStreet[64]); under the STREAKPAT define the sheen loop multiplies by
  lampRoadF (the road-light table). Needs lampRoad = table; GPU only. Sheen gate text unchanged (withMaterialIds): the factor is the SPAT() macro, 1.0 when undefined.
- STREAKOCC: D.streakBlocked(source, eye, objects) = one ray from the source to its ideal road mirror point (eye -> image line at z = 0), hits within 1.5 m of the
  source ignored. Blocked sources are dropped from the reflection list (CPU and GPU). Cost OBSERVED (node, Mac): 0.06 ms/frame road tile (90 objects), 0.14 ms forest (730).
- OBSERVED (STRK, forest t-junction state, wet 0.6, scatter 0): default = HEAD bytes. Pattern on: mostly the far sodium lamp's streak dims (brighter sum 11978, darker 31792
  over the frame: the table is above 1 in some directions). Blocked streaks: one roadside post reflection dropped, nothing brightened. Small effects in this view.
- Harness lesson: with scatter on, the own-beam air table fills its cache over several seconds AFTER the frame looks settled (two equal screenshots). The first STRK run
  compared a pre-cache frame with a post-cache one and "failed" 4 checks. Tests that compare frames turn scatter off or wait for the cache.

## VEILSTREAK (11-30): option wetVeilStreak, default off (needs wetVeil)
- D.streakGlare: per source, a 48 x 15 grid of eye rays over the road (depression angle from the source's foot to 1 m ahead; across, the row's streak width
  3 x b x (sin view + sin light elevation)), the shading's streak law, summed into 6 glare points with q[7] = angular size (half the band height).
- OBSERVED (tests/veil-streak.js): the glare total equals the CPU frame's drawn streak integrated over the frame: 0.990 shipped, 0.979 length 0.06, 1.000 + Beckmann.
  First version (fixed +-4b width, 11 across) over-counted by 18-42 %: the across samples straddled a streak far narrower than the grid near the horizon.
  Smooth film (0.03 / 0.02): total 0.96 of the old single mirror point, centred 12.31 deg vs the image at 12.95. Shipped roughness: brightest glare 5.6 deg (pole side).
- Glare shaders (drive-anim.js, both the simple veil and the glare-model pass) take uSrcSize[32]: the veil and tail are flat inside a source's size, and sized
  sources get no spikes. CPU veilAt the same. Size 0 (every other source) = the old maths, byte-identical (VSTR: default = HEAD).
- OBSERVED (VSTR picture): the SHIPPED wetVeil mirror point draws as a stray bright dot on the road (with the glare model's core + spikes) - likely what Anya
  saw as "glare miscalculated". With wetVeilStreak on the dot is gone and the wet glare spreads along the streaks. The shipped wetVeil path is unchanged (option off).
- Harness: VSTR uses expMode fixed: Anya's state is adapt, which re-settled by <=2 levels after a veil change and broke "off again == off".
- My slip: a `//` comment appended to the one-line veilAt function commented out its tail; drive.js failed to load (caught by the GPU run, fixed with /* */).

## MARKCOND (11-30): options markingCondition (new / worn / faded) and markingWet (off / standard / reflective), defaults = shipped
- Sources (11-30 lookup). OBSERVED in the SIST EN 1436:2018 sample (Tables 1-2): white on asphalt Qd Q2..Q5 >= 100..200 mcd/m2/lx; beta B2..B5 >= 0.30..0.60;
  yellow beta B1..B3 >= 0.20..0.40. From search extracts only (not the official text): dry R_L R2..R5 >= 100/150/200/300; wet RW1..4 25/35/50/75 (RW5 100, RW6 150 in
  some editions); in rain RR1..3 25/35/50. FHWA (search snippets, pages 403'd): 100 a common "acceptable" level (90 % of drivers); proposed minimums 50, 100 at >= 70 mph.
- Model (the levels are a choice, Anya approved 11-30): the paint's daylight contrast over dry asphalt kept x0.71 worn (white 0.35) / x0.43 faded (white 0.25),
  yellow the same share. R_L x0.5 worn (200 -> 100). Faded: area-mean R_L x0.2 (200 -> 40) with the paint gone in patches: markCover = 2-octave value noise
  (0.5 x 0.08 m, 0.15 x 0.03 m cells), paint above ~0.45, mean coverage 0.61 (MARK_FADE_MEAN), so the paint itself keeps 0.2 / 0.61. A footprint longer than ~0.3 m
  sees the mean (no shimmer far away). CPU and GPU (GPU behind the MARKFADE define; mask on world s = s + distance).
- markingWet: R_L x (1 - (1 - keep) x wetness), keep 0.2 standard (dry R4 -> about RW2), 0.6 wet-reflective. Daylight reflectance unchanged: no source found.
  It rides on materials(), so both renderers get it with no shader change.
- OBSERVED (tests/marking-condition.js, CPU frame under the low beam, dry): total light new 149776, worn 117049, faded 94981. Wet 1.0, sheen off: off 121919,
  standard 72032 - the markings carry most of a dark road's lit area.

## WETPATCH (11-30): option wetPatches (patchy wet road), default off
- Recipe: Lagarde 2013 "physically based wet surfaces" (wetness map; pooled water darkens and smooths toward a mirror, drained spots return toward dry).
- Field D.wetPatchAt(s, off, Lw, W) -> [local wetness, film roughness scale]: puddles = 2-octave value noise (cells 3 x 1.6 m, 1 x 0.6 m) + 0.12 rut + 0.08 drain,
  threshold 0.675 (OBSERVED cover 23.7 % past midpoint, target 25 %, Anya's pick 11-30). Ruts: lane centre +-0.85 m, 0.3 m wide. Crown: drier at the centre line.
  Damp (non-puddle) wetness = W x (0.75 + 0.15 drain + 0.15 rut), capped 1; puddles fill toward 1 and scale the film roughness to 0.35.
- Local wetness drives the asphalt rho/gloss (the shipped wetMaterial blend), and the streak weight (x local / road wetness); roughness scale on both GGX alphas.
  Markings keep the road wetness. Stock asphalt only. Wet glare (wetVeil / wetVeilStreak) ignores the patches (Anya: fine for now).
- CPU: the ground cache is off while on (per-point material). GPU: WETPATCH define; streak weights via the WETK macro (gate texts unchanged).
- OBSERVED (tests/wet-patches.js, W = 1): local wetness 0.754..1, ruts 0.979 vs lane centre 0.859, crown 0.786 vs edges 0.924.
  Streak row-to-row variation (lamp 40 m ahead, 8 m up): 0.051 off, 0.193 on - the streak breaks into pieces.

## RIBBON AUDIT (11-30, step 6): wet bounce, bounce plane and wet glare on the pass ribbon. Diagnosis only, nothing changed.
- Probe: experiments/halo-perf/ribbon-mirror-probe.js. Pass route (T.route, lane 3.5), car every 37 m over one lap (44 poses); a lamp 8 m over the left verge
  at 25 / 50 / 90 m ahead. "Truth" = the road point (road band + 1.5 m verges) with the best specular alignment (half vector vs the ribbon normal), grid
  0.25 m then refined to 2 mm. Errors are angles between the glare direction the code emits and eye -> that point. 132 cases.
- OBSERVED: an exact mirror point (alignment < 0.2 deg) exists on the road band in only 47 of 132 cases; the rest best-align at 0.2-15 deg (curvature /
  bank put the ideal reflection off the band). The veil emits its mirror point regardless (no existence or visibility check).
- OBSERVED, the 47 exact cases: shipped flat mirror (the car's own road plane) median 0.24 deg, p90 1.24, max 1.5. CPU plane branch (wetBouncePlane, glare
  path) median 1.11, p90 21.1, max 30.9. The GPU's plane law (mirror about the road plane under the LAMP) median 1.78, p90 4.06, max 8.1.
- INFERRED (why): for an elevated lamp the reflection happens near the viewer (flat road: at eyeH / (eyeH + lampH) of the way, 5 m for a lamp 40 m out),
  so the car's own plane is the right plane and the plane under the lamp is the wrong one. Ladder A mirrors about the wrong plane for the veil.
- OBSERVED in code (drive.js mirrorOf, plane branch): the plane distance is d = z * n_z, i.e. the road under the lamp is assumed at height 0 in the car
  frame; on the pass it is not (heights change by metres within 100 m). n is built as [-grade, -bank, 1] in x/y, not along the road tangent (the GPU uses
  A.surface().normal and A.height, correctly for its law). INFERRED: this height error is the 21-31 deg tail.
- Wet bounce (own lamps), by code reading only: one mirror image per lamp in one plane (z = 0 = the car's plane, or with wetBouncePlane the plane under
  the lamp = under the car, nearly the same). The beam's road hit points that feed the bounce are 10-60 m ahead, on other planes over a crest or valley,
  so neither mirror is right there - matching Anya's "doesn't quite succeed on complex geometry". Also no same-side check: a surface below the mirror plane
  (road beyond a crest) can take light from the image lamp, which no real reflection supplies. Not measured.
- Wet glare follows the streak (step 3, streakGlare): casts its eye rays onto the plane z = 0 of the car frame, so on the pass it is the flat-road streak.
- Established patterns for a fix: the image-source method (acoustics / radio propagation): one mirror image per planar facet, each validated (the reflection
  point must lie inside its facet and be visible). For the veil: solve for the true mirror point on the ribbon (Newton on (s, off) from the flat guess),
  keep it only if on the road and visible; or make streakGlare march its eye rays onto the ribbon surface with the local normal (then it matches the drawn streak).

## HANDOFF (11-30, before compaction): next = rework wet glare AND wet bounce on the ribbon (Anya: "I don't trust the implementation of either, you can rework it")
- Plan steps 1-5 done and pushed (3570e7b WETTUNE .. ed2bbc7 WETPATCH); step 6 audit d52d650 (section above). Branch halo-perf, worktree ~/Projects/flux-hdr-spike.
- Rework scope (ask Anya before building each, as always; she approves fast):
  a) wet glare: true mirror point on the ribbon (Newton on (s, off) from the flat guess; keep only if on the road band and visible from the eye,
     Fresnel at the real incidence), and/or streakGlare marching its eye rays onto the ribbon height field with the local normal. Check against
     ribbon-mirror-probe.js (truth) and the step-3 "glare total = drawn streak" check, now on the pass.
  b) wet bounce: image-source method - the road ahead split into a few planar facets, one image per lamp per facet, light accepted only where the
     reflection point falls inside that facet (and on the lamp's side of it). Shader + CPU twins; withWetBounce / withBouncePlane are the current text.
  New behaviour behind new options (default off, END of registry, frozen list), or replace wetBouncePlane? Ask Anya: she said rework is fine.
- Harness: servers 8983 = $SP/snap (rsync worktree), 8982 = $SP/head (git archive HEAD); GPU tests via tools/gpu-lock.js, scatter 0, expMode fixed.
  The wet-patches test parses drive-three*.js as ES modules: a // comment pasted mid-line broke the GPU twice (steps 3 and 5) - use /* */.
- Known failing at HEAD, not ours: beam-atlas, frenchie-touge-anchors (shader hash pins), t3-ui-jsdom (jsdom missing).

## RIBBONGLARE (11-30, step 6a): the wet glare on the pass, reworked. Option wetGlareFlat (default off) = the old flat glare as a fallback (Anya: "change the default, leave the old ones as a fallback").
- Code: drive-touge.js ribbonGlare (world frame: mirror(), line()), handed to D.glareSources as opts.ribbon only on an elevated route with wetVeil on and wetGlareFlat off;
  drive.js mirrorOf ribbon branch + streakGlareRibbon. Flat scenes never get opts.ribbon: unchanged (bytes, node test 1).
- Mirror point: Newton on (s, off) from the flat mirror; residual = the half vector's two tangent-plane components; kept if < 0.2 deg, on the road band, terrain hides
  neither leg. Weight: cd x cos(view axis) / (unfolded path)^2 x Fresnel at the real incidence x wetness. Curvature focusing ignored (THEORY: small, road radii >> distances).
- Streak: per row (48), one road point under the source's azimuth read off the ribbon (height, normal, offset, lateral direction); rows hidden behind nearer road dropped
  (horizon test on depression); row re-centred on its best-aligned azimuth (bank / curve); eye rays meet that point's tangent plane, per-ray road-band test; law in the plane's frame.
- AUDIT CORRECTION (OBSERVED): the step-6 probe's "truth" grid (0.25 m) was too coarse near the car (alignment changes ~3 deg per 0.5 m there). With a 4 cm grid,
  120 of 132 cases have an exact mirror point, not 47. The audit's error table for the exact cases is therefore on the wrong subset; the corrected numbers are below.
- OBSERVED (ribbon-glare-check.js, 132 cases, fine reference): new mirror direction error median 0.053 deg, p90 0.12, max 0.32 (old flat: 0.18 / 0.96 / 1.40).
  Emitted where no real reflection exists: new 0, old 8. "Missed" 2: both converge 6-7 cm onto the verge (the reference was clamped to the band edge): correct to drop.
- OBSERVED, streak vs brute-force surface integral (converged: 5 cm = 1 cm grids; must start behind the car origin, s = -1, to match the streak's ray range):
  first build was 8-13 % low (an s > 0 cut, whole-row band decisions); after per-ray band test: 25 m -1 %, 90 m -5 % at the default 48 x 15 grid, -1 % at 192 x 61
  (so the 5 % is the default grid's resolution, shared with the shipped flat streak). Node test cases on the pass: 0.996 / 1.007 / 0.997.
  The old flat streak sits 3-13 % ABOVE the brute force (INFERRED: it counts the verge under the lamp, where nothing glistens).
- Cost (OBSERVED, node, M4): ribbon streak ~0.3-0.4 ms per lamp; mirror point a few tens of us.
- Tests: tests/ribbon-glare.js (node, in all.js + gate NODE), tests/regress/RGL-ribbon-glare.js (GPU: fallback = HEAD bytes, ribbon differs, veil off = HEAD).
- Lesson repeated a third time: a // comment pasted mid-line cut a statement (in the check script this time). Use /* */ inside one-liners.
- Later fixes, found on the real pass scenery (in-page scan, state-pass.json): (1) sources below the car's plane were refused (a lamp 200 m down the mountain);
  the start guess now uses the source's height over its OWN road. (2) mirror points between the eye (s = -2) and the car origin were refused by an s > 0.5 cut
  (the same mistake as the streak's s > 0 cut); now s > -1.5. (3) a second Newton start on the source's own stretch of road (switchbacks below).
  OBSERVED after: lamps 10-90 m ahead all find their point; the far switchback lamps (dist 844/858) still get none, and a brute search of the whole road band
  (s -1.5..320, 0.1 m) agrees: best alignment 5.5-8.9 deg, all at the band edge, i.e. no road reflection exists; the old flat mirror emitted spurious glare for them.
- Limit: streakGlareRibbon still refuses sources below the car's plane (z <= 0) and places its rows by the flat-road depression law; a far downhill lamp gets no streak glare.
- GPU check (RGL-ribbon-glare.js, 11-30, done): state-pass.json's own street lamps give no glare ahead in view at any pose I tried (the in-page scan that
  picked dist 886 used a different lamp class; with the state's settings that pose has no sources at all), so the test injects three lamps (25 / 50 / 90 m
  ahead, over the left verge, 8 m up, as the node test) at dist 920 (node scan: ribbon vs flat veil differ most there, 14 % over the screen), full-viewport popout
  (1200 x 675; the docked view is 472 x 266). OBSERVED: fallback (wetGlareFlat) = HEAD bytes; veil off = HEAD bytes; the veil shows (ribbon vs off brighter
  2.24M summed levels); ribbon vs flat: darker only (point 3.48M, streak 0.64M), never brighter. The dropped mirror is the 90 m lamp's: its true reflection
  lands at off -2.02, 0.27 m onto the verge (the flat mirror said -1.67, on the road). The 25 / 50 m lamps keep theirs, moved by up to 0.3 m.
  Picture: experiments/halo-perf/send-ribbon-glare.png (old / new / veil off / old minus new x8).

## Anya's phone check (11-30/12-01, githack 74c4755, her state experiments/halo-perf/state-anya-pass-1954.json) and what came of it
- WETREFL (fixed, default path; wetGlareFlat keeps the old rule): a street lamp's wet glare took the lamp's candela toward the EYE and was dropped whenever
  the direct glare was (cut-off optics, lamp head hidden). Now: candela toward the reflection point (lamp-dist table at that gamma), the reflection's own path
  test (lamp -> road point -> eye; objects, plus terrain on the pass). OBSERVED (tests/wet-reflection.js): an LED class III lamp 40 m ahead is dark toward the
  eye (81.7 deg) and its reflection glares (78 deg); a lamp hidden by an object high on the sight line keeps its reflection; plain visible lamp: new = old bytes.
  Headlamps (objects) still use the old rule (not changed).
- #1 "wet glare follows streak removes the glare" (OBSERVED in the shader, drive-anim.js perceptual glare pass): streak-mode sources carry a size >= 1 deg; the
  perceptual model draws no spikes for them and holds the tail law at th >= size. Her state: tail alpha 0.15 deg, beta 1.5, veil term off. INFERRED: ~300x
  dimmer core than a point source, so it reads as gone. Design fix pending (streak-shaped glare: Anya's IRL memory of a stretched glare spot along the streak).
- #6 posts behind the guardrail streak (OBSERVED in code): surfaceSources (retroreflective objects as streak sources) has no occlusion test (own beam -> reflector,
  reflector -> eye), and streakOcclusion ignores hits within 1.5 m of the source (meant for a lamp's own head / arm), which exempts the rail in front of a post.
- #5 oncoming headlamps across the dip (OBSERVED, her pose 1954 m, car 215 m ahead, 15 m up): TWO exact reflections exist (brute search, both < 0.1 deg):
  near, on the downslope 14 m ahead (elevation -4.2 deg, where the old flat mirror put it) and far, in the dip ~109 m (elevation +0.4 deg, where the new
  code puts it). Each version finds one. Fix pending: collect every distinct reflection (several Newton starts), and weight each by the curved-mirror
  spreading (the flat law cd / R^2 is only right for a plane).
- MULTIMIRROR (12-01, done): ribbonGlare.mirrors() returns every distinct reflection (Newton from the car-plane split, the own-road split, the lamp-foot frame
  and three points on the eye -> source line; duplicates merge, a solve heading for a found one stops, one leaving the band stops), each with g = the reflected
  bundle's spreading (source solid angle / bundle area at the eye, finite differences 0.1 m; plane: exactly 1/R^2; capped at 10x the flat law at a caustic).
  D.glareSources emits one glare point per reflection (street lamps: each with its own candela toward that point and path test).
  OBSERVED: Anya's pose 1954 m: each oncoming headlamp gets both reflections (s 14.2 m at -4.24 deg, s 111.8 m at +0.48 deg). Synthetic valleys
  (multimirror-local.js): per reflection, code vs a fine brute-force sum of a near-mirror law (GGX alpha 0.002, 2 mm and 1 mm grids agree): 0.9-3.6 %;
  g over the flat law 1.00-1.13 (the valleys focus a little). Flat grazing case 11 % against the local 4 m window but 1.9 % against the whole-road sum
  (INFERRED: the window truncates the long grazing lobe). A coarse alignment scan (5 cm) misses near-car reflections that the fine sums confirm are real.
  Cost (M4, node, noisy): mirrors() 134-194 us per lamp after pruning (284 before); the terrain tests were not the main cost (a cheaper sampler changed nothing).
  GPU RGL rerun passed (fallback = HEAD bytes) on the pre-pruning build; the pruning changes no node result.

## REFLOCC (12-01, Anya #6: guardrail post reflectors behind the rail still throw strong wet streaks)
- Under the existing option streakOcclusion ("blocked streaks", default off, so default frames unchanged). In surfaceSources, a retroreflector's streak now needs its face
  seen from the eye and lit by each of our lamps (tested from the face, 5 cm ignore radius instead of the 1.5 m lamp-pole radius); streakBlocked also tests the road -> eye leg for these.
- OBSERVED: the pass builds its post reflectors (drive-touge.js, the rail loop) 8 cm along the road from the post, at z .86, i.e. INSIDE the rail box (z .62-.9). occluded() cannot
  see a ray that starts inside a box (hitObj's slab test finds no entry face, returns Infinity), so a new inBox() containment test drops them. Net: with blocked streaks on,
  every pass rail reflector loses its streak, consistent with them being drawn inside the rail (invisible).
- OPEN (Anya's call): move the pass reflectors onto the rail's road-facing side or top so they are visible and streak honestly. That changes default frames on the pass.
- tests/streak-occlusion.js check 4 (rail box + sunk reflector + open reflector: off 2, on 1).
- 12-01 Anya: rework the pass guardrail + roadside posts "another time" (moving the reflectors changes default pass frames and needs GPU refs repinned, so not trivial). Next: #2 ellipse glare.

## GLAREELL (12-01, step 6 #2; Anya: wet glare as an upright ellipse inside the streak, proportional to streak length but not full height; realistic spikes; per-lamp merging; keep old options)
- Option wetGlareEllipse (default off, end of registry). CPU (drive.js ellipseOf/mergeEllipses): each reflection keeps pushImage's energy (validated MULTIMIRROR); a 32 x 9 column of eye
  rays through it meets the road's tangent plane, weighted by the shading law; glare centre -> weighted median, half-axes ELL_K (0.25) x middle-50 % span. Same-lamp overlapping ellipses merge.
  Source tuple q[8], q[9] = half-axes across, up (rad); shader array uSrcSize -> vec3 uSrcShape (perceptual shader only).
- Shader: tail = the point Moffat summed along an Epanechnikov-tapered upright segment (half-length = up half-axis), exact via s = sqrt(C) tan p + 8-pt Gauss-Legendre (0.1 % vs 4000 taps,
  same total light). Spikes start at the ellipse edge, blurred sideways by the ellipse width as seen from the pixel. Veil: distances shrunk inside the ellipse.
- BAD DECISION, cost one GPU run: first tail widened the Moffat core to the ellipse (A = a^2 + ev^2). With beta 1.5 that scales the heavy tail too -> a 12 deg pillar above the horizon
  (OBSERVED, pose 920 test lamps). Convolving with a segment keeps the point's falloff beyond the ends.
- OBSERVED numbers: flat lamp 60 m, 0.7 m up: up half-axis (at ELL_K 0.5) 0.92 / 1.93 / 2.24 deg for wetAlong 0.1 / 0.25 / 0.5; across ~0.04 deg. Pose 920 lamps 25 / 50 m, 8 m up: 6.1 / 5.3 deg (ELL_K 0.5).
  Cost ~30 us per lamp (M4 node, noisy). GEL GPU test: off = HEAD bytes; on differs.
- Caveats (INFERRED): tangent plane is approximate far from the mirror point on curved roads (valley near-car reflection centre moved ~11 deg); streak lamp pattern not in the column; the physical (non-perceptual) glare shader ignores the ellipse.
- 12-01 Anya's phone check (githack cd84983, pass, oncoming car, streak length 0.06, gain x2, lamp pattern + blocked streaks + ellipse on): "Genuinely incredible... wildly great looking, particularly in motion." Settings still to tune (ELL_K as a slider is a candidate).

## GLAREGAIN (12-01, Anya: the reflection glare ignores streak gain and far outstrips the streak unless the road is glassy, worse drier) - finding, nothing committed in code
- OBSERVED (straight flat road, car frame, wetness 1, gain 1, GGX long tail, width 0.05; brute = the streak law over z = 0, 2 cm grid near the mirror line, window sized from the geometry):
  mirror glare (pushImage / flat mirror: Fresnel x wetness, perfect mirror) over the drawn streak's light = 3.6 / 26 (headlamp 0.7 m, 60 m; length 0.06 / 0.25), 9.5 / 71 (150 m), 1.0 / 2.2 (8 m lamp, 30 m), 1.4 / 6.3 (80 m).
  The glare never sees wetGain either. At her length 0.06 the 60 m headlamp's 3.6x matches her "gain 4 is what blends them".
- A first probe (curved route, mixed frames, fixed brute window) gave up to 216x: probe error, corrected above.
- Estimators vs brute: the VEILSTREAK integrator 0.40-1.02 (worst on far low lamps); the GLAREELL column (32 x 9) 0.32-1.47; column 128 x 41 0.98-1.13 (too costly);
  with log-spaced across samples, 64 x 15: 0.68-1.11 except far low lamps at length 0.25. Far low headlamps (mirror ~0.45 deg below the horizon) are the hard case.
- Side effect, uncommitted: weighting the column by solid angle and the viewing-axis cosine (needed for energy) shrinks the ellipses ~25-50 % (flat 60 m: 0.71 / 1.33 / 1.47 deg tall vs 0.92 / 1.93 / 2.24).
- 12-01 Anya: "Absolutely we should have it based on total energy, the glare is what needs scaling down, not the streak." -> plan: ellipse mode E = mirror E (pushImage, keeps the
  ribbon spreading g) x wetGain x (column streak light / perfect-mirror light on the same tangent plane). NOT WIRED YET.
- Column energy estimator (ellipseOf Ecd: radiance x solid angle (tangent Jacobian) x view-axis cos; per-row across width; rows trimmed at the horizon; vertical log scale c0 = max(0.02 deg, ELL_C aA sv)).
  OBSERVED vs brute (straight flat road): 8 m lamps 0.86-1.13 and smooth (2 m distance sweep, 100-200 m: max step jump 0.01-0.19). LOW HEADLAMPS (0.7 m) UNUSABLE: 2 m sweep
  vs a 512 x 31 column: range 0.46-8.5, step jumps 0.15-2.9 (would flicker). More samples barely help (96 x 15: jumps 0.16-1.7, ~350 us). Grazing view + grazing light
  compresses the specular peak into a sliver near the horizon in screen space.
- NEXT TRY (theory): integrate on the road plane instead (the brute's domain is smooth there: long along the road, narrow across), log-spaced along the eye-lamp line around the
  mirror point, across width per row. Or a 2D table of (streak / mirror) over (view elevation, light elevation) per roughness setting: on a plane with the view-aligned GGX frame the
  ratio is scale and rotation invariant (INFERRED), so it depends only on those two angles + the settings. Needs a good integrator to build either way.
- Probe scripts (scratchpad, will be lost on reboot): ell-brute2.js (straight-road brute reference), ell-sweep.js (smoothness), ell-probe.js, ell-pose920.js.
- 12-01 ROAD SUM (fixes the flicker): ellipseOf now sums the streak law on the road's tangent plane (rows along the eye-foot -> source-foot line, log-spaced segments packed at
  the mirror point and at the source's foot; across cells log-spaced to ELL_W x the across lobe width per row); shape from the same cells. OBSERVED, straight flat road:
  vs brute 0.82-0.97 at the default 32 x 9 (converges to 0.96-1.01 at 96 x 15); 1 m distance sweep 100-200 m vs a 128 x 21 reference: step jumps <= 0.002 (was up to 2.9),
  range 0.75-1.07 (low headlamp, length 0.25 lowest). Cost ~160 us per reflection (M4, node) - phone will be several times that; caching for still frames is a candidate.
- GLAREGAIN wired (ellipse mode only): E = mirror E x wetGain x Ecd / (F u0 / R^2). Flat road: = cd x wetness x gain x Ecd exactly. Headlamp 60 m, length 0.06: glare 0.057 vs
  brute streak 0.061 vs old mirror 0.223.
- BACKLOG (Anya 12-01): heavier ripple on the streak, to look like real roads.

## WETROUGH (12-01, option wetRoughDry; Anya: drier roads reflect less, wider and taller streak)
- Both streak roughnesses scale by k = 1 + (D - 1)(1 - W), W = road wetness (not the dryStreaks floor), capped at 1. Inside `wetTuneOf`, so CPU, GPU (WETTUNE define) and the glare ellipse all follow. Values 1 / 1.5 / 2 / 3 / 4, default 1 = off. GGX only.
- OBSERVED (tests/wet-rough.js, CPU 96x54, lamp 40 m, wetness 0.5, D 3): streak peak 34.8 -> 12.1, area above 10 % of peak 118 -> 228 px. Ellipse height at 60 m: 0.41 -> 0.74 deg.
- OBSERVED (WTUNE GPU): D 3 changes the frame; back to 1 and the default frame = HEAD, bytes.
- Not done: local wetness under WETPATCH doesn't feed k (puddles keep their own x0.35 smoothing on top of the road-level k).

## WETRIPPLE (12-01, option wetRipple; Anya: horizontal ripples to simulate unevenly wet roads)
- Reading (mine, unconfirmed by Anya): bands across the road whose water depth varies along it, so a streak breaks into horizontal dashes. Alternative reading not built: streak edges wobbling sideways.
- Field: value noise, two octaves (4 m along x 12 m across, 1.2 m x 5 m), c in -1..1, anchored to world arc length (s + distance). Weight 1 + A c (mean 1), roughness x exp(-0.7 A c) (deeper = smoother). Each octave fades to the mean once the along-road footprint passes its cell length. Applied at the ground point, so markings and crossings get it too (no seam at lane lines). Amounts 0 / 0.25 / 0.5 / 1.
- OBSERVED (node): weight mean over 20 km 1.004 (a 2 km window drifted to 1.041: only ~500 coarse cells); along-road variation 2x+ the across-road; CPU streak row-to-row variation 0.095 -> 0.186 at A 1.
- OBSERVED (WRIP GPU): off = HEAD bytes; on changes the frame. On the flat test pose (own beams only, no street-lamp streaks) A 1 made the frame darker overall (13241 summed levels down vs 21 up). INFERRED: the roughness modulation is not mean-preserving for the streak tail seen off the mirror direction; the weight alone is. Not measured.
- OBSERVED (pass, pose 920, 3 injected lamps, length 0.06, width 0.05, gain 4): at A 1 the near streak splits into a bright upper part and a dim lower part, about 2 bands per streak. Subtler than real roads, which show many short dashes. Candidate next step: a finer, sharper octave (0.4-0.6 m) with a contrast curve; risk is shimmer in motion.
- Ellipse glare ignores the ripple (uses the mean law).

## RIPSIZE + WOBBLE (12-01, options wetRippleSize, wetWobble)
- Anya: make the ripple size variable; edge wobble sideways as its own option. Size scales every ripple and wobble cell (4 m = the first version, bytes; 2 m, 0.6 m). Finer bands fade nearer (footprint rule).
- Wobble: the film's normal tilts across the road by up to 0.03 rad x A, one octave 3 m x size along, 40 m across (a whole streak shifts together). GGX only. CPU: tiltLobe rotates l and v about the along axis; GPU: n += tan(theta) x across in wetGGX.
- OBSERVED (CPU test frame): streak centroid row-to-row shift 0.009 -> 0.158 px with wobble 1.

## ELLCD (12-01; Anya asked: is the ellipse's light the headlamp's light toward us, or what it throws onto the road?)
- Answer before the fix: one candela for the whole streak: the eye-direction candela for car headlamps on flat roads (and pass objects), the candela toward the single mirror point for street lamps.
- Fix: ellipseOf weighs each road patch by the source's own candela toward it (HL_CD WeakMap for headlamps, flat and pass; lampEyeCd for street lamps). Point lights unchanged.
- OBSERVED (tests/glare-ellcd.js): generic low beam 60 m out, eye-cd 265: glare 0.0148 -> 0.475 (x32), brute force 0.507. The old ellipse undercounted oncoming low beams by ~30x.

## DRYGRAZE (12-01, option dryStreaks reworked; Anya: dry streaks only at glancing angles from distant sources, scaled by road surface, nearly invisible on most)
- The 0.25 wetness floor is gone. Dry road = own isotropic GGX lobe on the other lights' streaks: a = max(0.1, aD sqrt(mean cos)) (Rayleigh-style: bumps count by height x cos theta), weight kb (1 - W) gain. DRY_SURF [aD, kb]: stock 0.5/0.12, fresh 0.3/0.35, old 0.6/0.06, concrete 0.5/0.08, tar-snake 0.2/0.6 (guesses, tune by eye).
- Own headlamps: no dry lobe (materials' dry gloss already covers them; they lost the old floor streak). Glare: wetness + kb(1-W); the ellipse integrates both lobes. VEILSTREAK keeps the old floor.
- First GPU look (her 11553 m scene): a near sodium lamp made a round orange spot on stock, bright on fresh/tar: the eye always grazes, so the mean cosine still let steep light through.
  Fix: also weight by exp(-(sin light elevation / s0)^2), s0 per surface (third DRY_SURF column: stock 0.06, fresh 0.12, old 0.04, concrete 0.05, tar 0.2).
- OBSERVED (tests/dry-graze.js, after the gate): dry/wet lobe at the mirror point, lamp 8 m up: ~1e-22 at 20 m, 0.54 at 150 m. CPU frame (lamp 60 m): tar 642, stock 0.16, old 4e-5. Stock lamp 150 m keeps 15 % of its wet streak, 15 m keeps 1e-8.
- Harness gotchas (12-01): V.setOwn('wetness', ...) after loadState froze the canvas (HEAD too): load a state file with the value instead. The first ~10 s after loading her state the oncoming car runs on the generic beam (the sqm reference loads late): its road light is a big grey patch. Wait 20 s.

## RETROCONE (12-01, option retroStreakCone 0 / 0.33 / 1 / 2 deg, default 0)
- Anya: cat's-eye streaks still show on a dry road. Cause (OBSERVED in code): surfaceSources measures a reflector's light toward the eye, then the streak treats it as an isotropic lamp; a 2 cm stud's light grazes at ~0 deg, so the dry grazing gate passes it fully.
- Fix: sources carry retro = own-lamp retro light / total. That share is weighted by exp(-(angle/cone)^2), angle between source -> road point and source -> our lamp, OR via our lamp's mirror image in the water (lamp z -> -z) x true wetness x Fresnel there (lamp -> water -> stud -> water -> eye is a real wet-road image). GPU: wraps SPAT, so both streak loops. Glare unchanged.
- OBSERVED (tests/retro-cone.js, studs 10-40 m, low beams): stud streak light 113 -> 7.9 at 1 deg (wet 0.8); wet keeps 7 %, dry (dryStreaks) keeps 0.35 %.
- Not covered: traffic or street light on reflectors keeps no cone (counted as non-retro share).

## PACK (12-01): iPhone "FRAGMENT shader uniforms count exceeds MAX_FRAGMENT_UNIFORM_VECTORS(1024)" -> CPU fallback
- Anya's phone on 652ec7e (forest road legacy, dry streaks + ellipse + patchy on). Mac limits are higher, so no Mac test caught it.
- Count (all active uniforms of the busiest program, rows per getActiveUniform type x size; scratchpad vis-rows.js), her 11553 state with every new option on:
  22799cc 940 · 652ec7e 1011 (reflRetro[64] floats = 64 rows, + ~7 scalars) · packed 958. Frames before/after packing: identical bytes.
- Packed: reflRetro -> vec4 reflRetro4[16]; wrAmt/wrS/wwAmt -> wrP; dryK/dryA/dryS -> dryP; retroCone/retroW -> retroP (#defines keep the old names in GLSL).
- Headroom is thin by design of the baseline: ~940 before today. The per-source arrays (light/reflection/traffic x 64 rows each) are the bulk; a data texture would free hundreds. Not done.

## ELLSMOOTH (12-01; Anya on phone, 3b47157: "the glare ellipses jump around vertically as a car approaches")
- OBSERVED (sweep, generic low beam 150 -> 8 m, flat, her streak settings): half-height leapt 3-4x between neighbouring distances (0.37 -> 1.29 deg at 115 m, 3.96 -> 1.18 at 30 m), centre stepped too. The pre-ELLCD version jumped as well, at other distances.
- Cause (INFERRED): the streak's light sits in two clusters (mirror point, road under the source) with a gap; median and 25/75 % quantiles leap across the gap when a cluster's share crosses them.
- Fix: across = light-weighted mean + MAD (x0.37); up-down = geometric mean of the depression below the horizon + dc x sinh(log-MAD) (x0.37). Plain mean was smooth but dragged the centre to -5.1 deg at 60 m (near-road tail); log space keeps it at -3.4 (quantile -2.9, mirror image ~-1.7; the oncoming low beam lights the near road, so part of the light really is low).
- At her streak length (0.1) heights match the old (0.75 vs 0.74 deg); at 0.25+ the new ellipse is much shorter (0.92 vs 2.44) and saturates (0.5: 0.84). Old version kept as ellStat 'quantile' (test hook).
- Test: approach sweep, no 2 m step > 2.5x its neighbours + 2 % range; control: the quantile version fails it (13.8x).
- Not covered: merging (left/right lamps, multiple pass mirrors) switches at an overlap threshold and could still pop; untested in motion.

## Backlog (headroom): per-source uniform arrays -> data texture
- Ground shader sits at ~958 of iPhone's 1024 fragment uniform slots (packed). light/reflection/traffic/crossing/lampDist arrays are ~900 of it. Move them to an RGBA32F texture read with texelFetch (same pattern as the marks texture). Anya: headroom work, later. Walk her through it (infrastructure).

## ELLPIN + ELLSIDE (12-01; Anya: ellipses don't sit where the glare spots sit with ellipses off; a pop as a car passes just off screen; on a vertically curved road there isn't just one ellipse)
- OBSERVED: the light-weighted centre sat 1.3-1.8 deg below the mirror image (60 m: -3.06 vs -1.71): the oncoming low beam lights the near road, pulling the light's centre down.
- ELLPIN: each reflection's ellipse is centred on its own mirror image; size and energy unchanged (ellCentre 'light' = the moment centre, test hook). Multiple mirrors (crests, dips, grades) give one ellipse each, merged only where they overlap. GPU on her 11553 m scene (-8 % grade, two reflections per lamp): the ellipses sit on the same two spots as ellipses-off.
- ELLSIDE: reflection glare (ellipse mode) fades with smoothstep over cos 0.5 -> 0 of its direction's forward component: before, it held ~10x its 40 m value until level with us, then vanished in one frame. Flat two-lamp pass-by sweep: smooth, 0 beside us.
- Not covered: point mode (ellipses off) still has the hard cut; mirror points appearing / vanishing on the pass between frames.
- Bigger glare blob near the oncoming car with ellipses on (her 11553 m scene). Anya's theory (THEORY, unverified): the wet road sends us high-intensity light from the beam that isn't aimed at us (ELLCD counts the beam toward each road patch), so the reflection near the car really is brighter.

## 2026-12-27: oncoming fog settings compared (look + cost)
Harness: `experiments/halo-perf/look/lab.js` (reference = per-pixel cone pass, 512 steps, no bins). Bench: Timings > Oncoming fog benchmark. Error in stops x100.
**Look (OBSERVED):** too few bins = slabs (6 bins 7.0/14.2/4.3 vs 16 bins 3.4/5.6/1.6 in shadow/multi/bend). Jitter makes the dot pattern; refinement off + cone equi switches it off. Depth blur makes Anya's setup less accurate (2.2/4.6/4.3, off 1.9/3.1/4.3). Best at the same table: refinement off + cone equi + depth blur off (1.6/3.0/4.3). Leak above the cutoff grows with coarser tables and is worst with table blur. TAA hides bands but lags on moving cars (peak error 7.2 vs 2.4). CDF accurate but speckled.
No visible effect found: far stagger, far fine (small gain with several cars), jitter amount, cull fast vs exact, near sub 4, refine neighbour, lamp window.
**Cost, frame ms added vs Anya's setup (phone 480 px / Mac 480 / Mac 682):** table 1/2.8 +2.7/+1.2/+3.2; 1/1.8 +6.2/+4.9/+13.6; refinement 256 +7.2/+5.2/+11.1; CDF +4.9/+7.6/+5.0 (before the fix below); no oncoming fog -2.8/-0.6/-2.9. Everything else within noise (phone 3.7, Mac 1.0-1.2). Phone TAA off read -6.8 in one repeat only: unconfirmed, its GPU time barely moved.
**CDF readback:** `halo.m2dbg` read the GPU back on every frame (JS +3.7 phone, +9 Mac). Now test-only (`SL_HALO_M2DBG`). One noisy Mac repeat: JS -0.5.
**P520: no numbers.** Chromium 161 (1260, replaced 1234) crashes with --use-gl=angle --use-angle=gl; default flags start but shader builds ran >10 min. Firefox stalled at start-up with the desktop session locked (LockedHint=yes; cause INFERRED). Scripts: scratchpad fogff.js / fogff.sh.
**Not done:** P520 runs, full test run on this work, Anya's decision on which settings to cut.

### 12-27, later: Anya's corrections checked (corrects the block above)
- **Refinement and refine neighbour are needed.** The earlier "no effect" for the neighbour was wrong: the cone pass, jitter and averaging in the base hid it. New poses silA/silB/silC (a car between us and the lamp) with those off, 1/1.8 table: refinement off = repeated ghost fans beside the lamps; 32 without the neighbour still has them; 32 + neighbour is clean, 128 no better. OBSERVED in pictures; the whole-picture numbers barely move (3.07 vs 3.02), so do not judge this one by err.
- Cone equi and spacing 0.25 also remove the ghosts. Cone equi with the cone pass off sometimes draws a thin wavy line in the sky; cause not found, so not recommended.
- **Culling is not a crest thing:** it bounds every lamp's lit air. exact = same table as off; fast also drops air fainter than the threshold.
- **TAA costs nothing measurable on the Mac** (4 readings, frame -0.5..-0.1 ms with it off). The phone's -6.8 is a single reading; the bench now measures it twice.
- **Keep refinement 32 + neighbour, jitter off, depth blur off:** err silB 2.96 -> 2.14, multi 5.26 -> 3.53, no dot pattern. Adding spacing 0.25: slabs 5.3 -> 4.0, +2.5 ms (Mac 480) / +5.5 (682).
- **CDF after the readback fix:** Mac JS -0.3, frame -0.3/-1.2 (was +8.7..9 JS, +5..7.6 frame).
- Cut candidates now: far stagger, lamp window (Anya agrees neither is great), jitter amount.

## Fog light: hills and the light behind a car (2026-12-27)
Anya: fog glows through the hill inside a bend; the fog glow lights things behind the car.
- OBSERVED, fog light: a beam's sources were laid along a straight line with no test against the ground. Now a beam's line ends at the hill, and each source is dimmed at boxes the ground hides (ribbon height map, 5 points). Measured effect is SMALL: at most 0.4 % of the picture over 296 spots on the pass and a steep endless road (visibility 1000 m, car 40 or 70 m ahead), median 0.
- OBSERVED, light on surfaces: a surface read one value for its whole layer of the grid (14-19 m thick at 60 m). Against the exact sum 3 m behind a car: 4.8x (visibility 100 m), 3.1x (1000 m). Now interpolated in log between layer middles: 1.5x and 1.4x. In front of a car it still reads up to 2x too dark.
- OBSERVED, beam fog: not the leak. Car shadow maps against the real ground: 0 of 190 hidden air samples lit (2 bends). Depth bins: at most 2 % of the beam fog lands where the per-pixel reference has almost none (142 spots, moment on, 16 bins).
- Cost on the Mac: no difference (3.8 vs 3.9 ms, 2.5 vs 2.5 ms per frame).
- With fog light on, haloMoment CDF runs as 'on' (texture limit), so the two look the same there.

## The hill leak and the red/green cells: halo moment 'on' (2026-12-27)
Anya's saved state (mountain pass 9378 m, 40R, one car 190 m ahead behind the hill).
- OBSERVED: the glow on the hill goes with trafficHalo 0, with moment off and with 32 bins; not with fog light, cone pass, or a finer table. So it was the depth lookup, not missing terrain blocking.
- Cause: moment 'on' drew its curve from one bin's mean depth to the next, so light wholly in the bin BEHIND the hill was already partly counted in front of it (46 % of a bin's light at its near edge, tests/halo-moment.js).
- Fix: exact running totals at both edges of a bin; the mean only shapes the rise inside it (t^p, p = m/(1-m)). Leak gone at that spot.
- Red/green cells (her screenshot, phone): NOT reproduced on the Mac (0 % of pixels off-colour at 6 spots). INFERRED cause: per-colour slopes from 16-bit totals. The new curve uses one share for all colours, so it cannot tint (test: < 0.3 % at every depth). Needs her phone to confirm.
- Price: error against the per-pixel reference on open road 1-2 points higher (20.1 -> 22.2 %, 11.9 -> 13.0 %); 24 bins wins it back (21.1, 12.3). Tried and dropped: a half blend with the edge curve, and a cubic using the neighbour bins (both no better).
- 'blend' still has the old mean-to-mean curve and its leak.

## Phone fog bench, build 54e5cb9 (2026-12-27), ms per frame against Anya's setup
TAA off +0.7 / -0.2 (free), 24 bins +0.5, CDF +0.2, depth blur off 0, neighbour ~1, table 1/2.8 +1.7, not quick +2.4, spacing 0.25 +2.9, cleaner mix +3.2, refinement 256 +4.8, table 1/1.8 +5.7. The phone slowed from ~13 to ~18 ms at ~40 s; 'moment off' landed on it and is unreliable.

## Bands across the road with moment 'on': the mean depth ignored the lamp colour (2026-12-27, later)
Anya's phone on 276c4d6: broad bands on the pass, 20 m. State file: 16 bins, table 1/4, blur off, warm lamps.
- Two causes, both OBSERVED by swapping one at a time against the 512-step reference at her spot:
  1. OLD bug (moment on and CDF): the table summed depth x light without the tint, the lookup divided by the tinted luminance. A warm lamp's mean depth was off by the tint's luminance and ended on a bin edge.
  2. My t^p curve of this morning (276c4d6) followed that wrong mean; the old mean-to-mean curve hid it on open road (but leaked at the hill and could tint).
- Error in the road band, 16 bins: 276c4d6 33.8 %, before it 7.6 %, now 4.6 %. Bands: 8.7 -> 2.7 % (before this morning 4.4 %).
- Curve now: exact totals at the bin edges, an even stretch of light between them whose middle is the mean. Compared with t^p, half-cosine, neighbour cubic and the old curve, all with the fixed mean.
- The hill at 9378 m stays clean. Open-road spots with near-neutral lamps: 21.9 / 11.8 % (old curve 20.1 / 11.9).
- Lesson: my earlier check used near-neutral lamps, so it could not see this. Check fog changes with a warm lamp and Anya's own states.

## Deprecated oncoming-scatter settings (Anya, 2026-12-27)
Far stagger (and its distance), scatter spacing, lamp window, jitter amount and near quality sit in a closed 'deprecated' section at the end of the advanced oncoming scatter group; its title counts the ones a saved state still has on (jitter amount not counted). Hidden, not removed: off, each is compiled out or a skipped branch, so removal would free no texture slot and no frame time, only code.

## Resting when nothing moves (option restWhenStill, 2026-12-27, default off)
- OBSERVED, her 9378 m hairpin, parked, picture sampled every ~0.8 s: between cars the largest step is 4-7 of 255 on under 1 % of pixels; the glow of an oncoming car starts changing the picture ~240 m out, long before the car shows. With no traffic the only change is our own air beam table refining itself (1-2 of 255); with that beam off, successive frames are identical.
- Rule: 12 drawn frames alike (own pose, exposure, every object to 1 mm, passed oncoming cars left out), then 5 draws a second. Any car coming nearer inside the traffic range ends it.
- OBSERVED, same spot with traffic: resting 21 of 50 s (40 -> 5 draws a second), full speed otherwise. Busy scenes will hardly rest.
- First version never settled for seconds after stopping: the suspension's last wobble (down to 1e-12 m) reaches every object's height. Hence the millimetre.

## Time scrubber replays the drive (option driveScrub, 2026-12-27)
Was: dragging changed only the clock and drew new traffic at today's spot. Now a copy of the moment (place, speed, springs, traffic, animals, eye adaptation) every 0.25 s for 60 s; going back restores the last copy and drives the rest with the normal steps. OBSERVED (tests/regress/SCR-scrub.js, pass and city, 8 moments): cars at the same place to the digit, us within 1e-4 m, picture 0.2-4.6 % off the one drawn then (the pass; our own air beam table and the held streaks carry a memory that is not recorded). A jump, another scene or a loaded state starts it afresh.
