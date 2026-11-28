# Handoff: make the oncoming halo cheaper across frames (2026-11-28)

Written by Claude (Opus) at the end of the halo-perf measuring stretch, for a fresh session in its own worktree.
Labels: **OBSERVED** = measured or read in the code; **INFERRED** = reasoning, not tested; **THEORY** = a guess worth testing.

## Where you work

- Repo `An0nya/flux-sketchpad`. Make your own worktree and branch off `halo-perf` at the commit this file landed in. Don't work in
  `~/Projects/flux-hdr-spike`: another session is on `halo-perf` there, editing `js/drive-three.js` (render path, ribbon rebuild,
  height-map readback) and `js/drive-touge-three.js`.
- Your files are mostly `js/drive-three-halo.js` (the halo table build, 920 lines) and the lookup `haloScatter()` in
  `js/drive-three-shaders.js`. If you have to touch `drive-three.js`'s `render()`, keep it to the halo build call (near the
  `probe.lap('halo …')` lines) and say so in your notes. Merges come back to `halo-perf`.
- Read first: `~/.claude/CLAUDE.md` (how Anya works: ask before building, plan-lite, restate where we are each turn), the auto-memory
  index, `docs/STANDARDS.md` §1–2, `experiments/halo-perf/NOTES.md` (all the measurements), and the header comment of
  `drive-three-halo.js`. Parts of that header are out of date: it says six fixed bins with no jitter, but the bins are now
  log-uniform and configurable, and jitter is an option. Trust the code.

## Why the halo

The goal: Anya's old iPhone (12 Pro Max, 856×482 sim) at a steady 20 fps (50 ms) with the oncoming beam scatter on, and the new one
(18 Pro Max, 880×494) toward 120 fps. The benchmark (see below) says the halo is the biggest single stage in every scene on both phones.

OBSERVED, benchmark v3, 11-28. Stage times are synced and inflated, so read them as shares of the real frame:

| | new phone real ms | new halo screen | old phone real ms | old halo screen |
|---|---|---|---|---|
| forest | 15.1 | 5.0 | 65.5 | 23.2 |
| city | 22.0 | 6.6 | 91.8 | 54.9 |
| mountain | 15.6 | 9.3 | 67.2 | 42.8 |

- Turning scatter beams off (`trafficHalo: 0`) on the mountain: new −30 %, old −15 %. City headlamps off: −30 % new, −32 % old.
- Mac 1600×900, forest: headlamps off = 63.5 → 12.7 ms. On the Mac the halo is ~80 % of the frame.
- The traffic-shadow and crest-map work feeds the halo too; on the mountain traffic shadows off = −28 % new, −11 % old.

## What the halo is (OBSERVED in code, check it)

A screen-space table at a fraction of the view (`haloDiv`, benchmark profile 2.8), `haloBins` log-spaced distance bins (profile 16).
Each cell holds the single-scatter integral of the nearest N traffic lamps over that bin. Every lit shader reads the table at its own
depth (`haloScatter(t)`). It's rebuilt from scratch every frame. Knobs already exist: jitter (`haloJitter`, `haloJitterAmount`),
blur, crossing refine, a polar table for near lamps, auto range, cone pass. The benchmark profile in `js/drive-bench.js` PROFILE is
Anya's chosen "medium look": keep it as the reference.

## Ideas (Anya's and the previous session's, none started)

1. **Temporal accumulation / reprojection.** Reuse last frame's table: reproject by our own car's motion, blend with a fresh partial
   update (checkerboard, interleaved bins, or a jittered sub-set each frame). The table is already jittered, so blending frames
   is the TAA-style next step. Watch for oncoming cars moving ~14 m/s toward us (ghost trails), and cuts/teleports
   (loadState, scrub), which must reset history. Pattern names: temporal reprojection, TAA, amortized/interleaved updates.
2. **Closed-form glow for distant lamps.** Single scattering from a point light in uniform fog has a known analytic solution.
   Look it up before deriving one: Sun, Ramamoorthi, Narasimhan & Nayar 2005, "A Practical Analytic Single Scattering Model for
   Real Time Rendering". Far lamps could skip the marched bins. Check it against the CPU reference (`drive.js trafficHalo`).
3. **Fewer cells where nothing changes**: skip tiles no lamp's beam reaches (there is culling already, `drive-three-halo-cull.js`;
   see what it covers first).

Look for a premade solution first, and name the pattern to Anya. She's learning, and wants to be inside anything reusable.

## The measuring tools (use these, don't build new ones)

- **Benchmark**: Timings tab → "Benchmark" (needs GPU renderer + Debug timings + GPU stages). It runs three saved scenes from
  `samples/bench/` with a fixed PROFILE and saves a JSON file. `node tools/bench-read.js <file> [file2 …]` prints and compares runs.
  Headless Mac run: `python3 tests/serve.py 8979`, then `CW=1600 CH=900 node tools/bench-run.js 8979 out.json`. The Mac at 856 is too noisy
  (±20 %), so use 1600×900. The Mac is halo-bound, so it's a fair halo test bench, but **the phones decide**.
- Anya runs the phones through a githack link pinned to a pushed commit
  (`https://raw.githack.com/An0nya/flux-sketchpad/<sha>/index.html`). **Ask before pushing.** Her phone time is the bottleneck,
  and two sessions may be asking for it, so batch what you need from a phone run.
- Add your new option as a benchmark step (variants in `SCENES`, `js/drive-bench.js`) and bump `BENCH_VERSION`.
- Tests: `tests/regress/BJ2-halo-table-pin.js` (pins), `GST-gpu-stages.js`, `BEN-benchmark.js`, and the halo tests mapped in `tests/gate.js`.
  `node tests/gate.js --touched --base halo-perf` runs the mapped set. TOUGE-SKY-VEIL fails 5 pixel-hash pins on `halo-perf` already
  (stale pins, same hashes on HEAD; don't chase that).

## Constraints

- New behaviour = an option, default off, byte-identical when off (STANDARDS §1.1). Registry entry in `js/options-registry.js`.
- A flickering or ghosting glow is a worse look, not a speed win: show Anya screenshots or a short capture of motion before calling it done.
- Never fabricate a number; a phone reading Anya hasn't sent doesn't exist. Label OBSERVED / INFERRED.
- Anya: she/her, mild protanope (nothing load-bearing in red vs green), GUI-native, learning git/CLI. Show her the exact commands.

## First move

Read the halo build and present Anya with: how the table is built per frame today (in plain words), which of the ideas fits it,
the pattern name, and pseudocode. Then ask. Don't build until she says go.
