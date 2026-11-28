# Handoff: better trees (and maybe a better road surface) without paying more frame time (2026-11-28)

Written by Claude (Opus) at the end of the halo-perf measuring stretch, for a fresh session in its own worktree.
Labels: **OBSERVED** = measured or read in the code; **INFERRED** = reasoning, not tested; **THEORY** = a guess worth testing.

## Where you work

- Repo `An0nya/flux-sketchpad`. Make your own worktree and branch off `halo-perf` at the commit this file landed in. Don't work in
  `~/Projects/flux-hdr-spike`: another session is there (`drive-three.js` render path, `drive-touge-three.js`), and a third may be on
  the halo (`drive-three-halo.js`, `haloScatter` in `drive-three-shaders.js`).
- Your files: `js/drive-three-objects.js` (object pass), `js/drive-three-models.js` (detailed SDF models), tree placement wherever
  it lives (find it). For the road surface, the ground shader in `js/drive-three-shaders.js` is shared with everyone. Note that
  `js/drive-touge-three.js` patches that ground text by exact anchors (`rep()` throws if an anchor moves), so changing ground
  text can break the mountain pass. Run the TOUGE tests.
- Read first: `~/.claude/CLAUDE.md` (how Anya works: ask before building, plan-lite, restate where we are each turn), the auto-memory
  index, `docs/STANDARDS.md` §1–2, **`experiments/halo-perf/HANDOFF-object-shader.md`** (how objects are drawn and why that's
  expensive; it's the base of this work), and `experiments/halo-perf/NOTES.md` (the forest sections and the benchmark sections).

## What Anya wants (her words, 11-28)

"If the bottleneck is the quantity of objects, then I wouldn't mind upping the detail of the models instead of the lollipop design."
She wants the trees to look better than today's lollipop (trunk plus ball canopy), taking inspiration from a racing demo she likes:
**github.com/viktorkav/uno-com-escada** (a Fiat Uno on a procedural hill-climb track). Maybe the road surface too.

**License: PolyForm Noncommercial.** Learn the techniques, write our own code, and copy no code or assets.

What the previous session read in that repo (re-read it yourself; this is a summary):
- Trees: real meshes within ~100 m, an 8-azimuth impostor atlas beyond that, and a hard switch at 90–112 m.
  An impostor is a pre-rendered picture of the tree from a few angles, drawn on a flat card.
- Road: a 512² baked noise texture plus layered shader math (asphalt grain, wear, patches).
- Track: hand-placed segments, a solved closure and Gaussian smoothing (not your task). Rendering: TAA, deferred shading,
  three cascaded shadow maps plus one static 4096² map, one sun.
- Their trees sit in daylight under one sun. Ours are lit by our own headlamps, up to 16 oncoming traffic lamps, street lamps and
  haze scatter, so their lighting doesn't carry over. Their geometry and LOD ideas might.

## Is quantity the bottleneck? Not established. Settle that first.

OBSERVED (benchmark v3, forest scene, 11-28):

| | new phone | old phone |
|---|---|---|
| baseline real ms | 15.1 | 65.5 |
| trees off | 9.1 (−40 %) | 42.9 (−35 %) |
| leafy foliage off | 13.9 (−8 %) | 66.3 (+1 %) |
| density 3 → 1 | 14.0 (−7 %) | 66.6 (+2 %) |
| objects stage (synced) | 13.0 | 58.6 |

- Trees off removes 35–40 % of the frame (in a similar Mac forest save, `save-forest.json`, trees were 1055 of 1143 objects). **But `density` 3 → 1 barely moves it.** Either
  density doesn't change how many trees are near the road or in view (INFERRED, unchecked), or the cost isn't the count.
- How objects are drawn (OBSERVED, see HANDOFF-object-shader.md):
  - Each object is a screen-space rectangle, and every pixel inside it ray-traces the shape.
  - Every pixel writes `gl_FragDepth`, so the GPU can't skip hidden pixels before shading them.
  - Every hit pixel runs the full lighting (own lamps, traffic lamps, shadow maps, both scatter lookups).
- So THEORY: tree cost ≈ screen pixels covered × overlap × lighting cost, not tree count. If so, **better-looking trees and cheaper
  trees can be the same change**, because shading once per pixel (a depth/visibility pre-pass, or deferred shading) makes detail cost
  pixels, not layers. That's the "candidate fix 2" in HANDOFF-object-shader.md.
- Measure before choosing:
  - visible tree count vs `density`;
  - `objectWork()` (`js/drive-three.js`), after adding the debug work output for tree kinds (it counts SDF models only today; see the caveat in the object handoff);
  - layers per pixel for trees, the way `passOverdraw()` does it for the mountain ribbon (`js/drive-touge-three.js` `overdraw()`).

## Road surface

Check what exists before building: options `roadSurfaces` / `roadSurface` (registry `js/options-registry.js` ~l.1883; one is a
physics "smoothness" gate, so find out what's visual), `tex`, `marks`, `dryStreaks`, wet sheen. Then compare with the demo's
technique and bring Anya a side-by-side proposal. The road is drawn as one full-screen ray cast per pixel on flat roads and as a
mesh on the mountain pass (`surface()` in `drive-touge-three.js`), and any surface change has to work in both.

## The measuring tools (use these, don't build new ones)

- **Benchmark**: Timings tab → "Benchmark" (needs GPU renderer + Debug timings + GPU stages). The forest scene has trees off /
  leafy off / density 1 steps. `node tools/bench-read.js <file> [file2 …]` compares runs. Headless Mac run:
  `python3 tests/serve.py 8979`, then `CW=1600 CH=900 node tools/bench-run.js 8979 out.json` (use 1600×900: the 856 Mac run is ±20 % noise).
  Add your option as a benchmark step and bump `BENCH_VERSION` in `js/drive-bench.js`.
- **The phones decide.** On the old phone objects are 6–8× slower than on the new one. Anya runs the phones through
  `https://raw.githack.com/An0nya/flux-sketchpad/<sha>/index.html`. **Ask before pushing.** Her phone time is shared with other
  sessions, so batch your asks. She has the old phone until about Monday 2026-11-30.
- Tests: the object/model page tests mapped in `tests/gate.js`, `GST-gpu-stages.js`, `BEN-benchmark.js`, the TOUGE tests if ground
  text changes. `node tests/gate.js --touched --base halo-perf`.

## Constraints

- New behaviour = an option, default off, byte-identical when off (STANDARDS §1.1), registry entry.
- Glare flicker through trees is a known separate issue (on `glare-model`, `D.glareSources` uses one occlusion ray per lamp).
  Denser canopies will make it worse, so mention that to Anya; don't fix it here.
- Never fabricate a number. Label OBSERVED / INFERRED. Screenshots for every look change.
- Anya: she/her, mild protanope (nothing load-bearing in red vs green), GUI-native, learning git/CLI. Show her the exact commands.

## First move

Measure whether count or pixels drive the tree cost (an hour, Mac plus one phone run). Then bring Anya: the answer, two or three
tree approaches (e.g. traced detailed SDF trees + shade-once pre-pass; rasterized instanced meshes near + impostors far; better
cards), what each costs and looks like, and what the demo does. Then ask which outcome she's after. Don't build until she says go.
