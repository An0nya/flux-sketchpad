# Handoff: older game render tech for flux drive view (11-30)

Written for a fresh session. Repo An0nya/flux-sketchpad, branch `halo-perf`, worktree `~/Projects/flux-hdr-spike`.
Everything below is THEORY unless marked: none of it is built or measured. Start by measuring, not building.

## The goal and the constraint
- Targets: iPhone 12 Pro Max at a steady 20 fps; iPhone 18 Pro Max toward 120 fps.
- Worst case Anya reported: the **forest scene, foliage at max, 4-8 street lamps in view** (state file: `~/.claude/uploads/05f54b6f-3c23-4e0a-bb8d-b18a0bc166d0/f858cbff-flux-state-t-junction-8696m.json`).
  On the phone, lamp cones on drop it from ~90 to ~30 fps. The Mac (M4) runs the same state at 12-14 ms with or without cones, so it
  does NOT reproduce the phone's drop (OBSERVED, three rounds, NOTES.md "Mac timing"). Phone stage numbers (gpuStages) are still owed.
- Timings on the phone are jumpy. One known cause (OBSERVED in `js/drive-bench.js`): the bench plays wall-clock frames, so a 30 fps run and a
  60 fps run simulate different traffic and draw different frames. A fixed-step "timedemo" bench mode is being built in the main session
  (11-30); use it once it lands.

## How the renderer lights things now (read these first)
- Surface lighting: one list of up to 64 point lights (`world.lights`, uniforms `light[]`, `lightRGB[]`, `lightStreet[]`), looped by **every
  ground pixel** (`js/drive-three-shaders.js` ~line 315, `for(int i=0;i<64;i++)`), scaled by the street-lamp distribution table when
  `lampRoad` = table. Objects have their own lighting path (`js/drive-three-objects.js`).
- Air light: lamp cones (`js/drive-three-lampcone.js`, legacy full-screen or LCR low-res per-lamp meshes), the own-beam air table, the
  traffic halo table (`js/drive-three-halo.js`, already has TAA: options haloTaa / haloTaaJitter / haloFarFine), APSF glow (`js/apsf.js`).
- Already amortised: far-lamp stagger (haloFarStagger), shadow-map skip when inputs unchanged (`drive-touge-three.js` shKey), ribbon cache,
  dynamic resolution, quality governor, distanceLod (check what it does before proposing tree billboards).

## Candidate techniques, ranked by likely payoff for the forest-with-lamps case
1. **Lightmaps (Quake, Half-Life 2).** Street lamps never move. Bake their light on the road into a per-tile texture once (on tile load, or
   in a worker), then the road pixel reads one texture instead of looping up to 64 lights. Fits the exact bottleneck. Questions: how the
   wet sheen / specular part is kept (bake only the diffuse part, keep specular live?); tile seams; memory per tile; the pass ribbon.
2. **Tiled (or clustered) light culling (Battlefield 3, Forward+).** Split the screen into tiles (e.g. 16x16 px), list which lights reach
   each tile (a CPU pass is fine for <=64 lights), and each pixel loops only its tile's list. Also makes extra light sources (lit signals,
   being added 11-30) nearly free. WebGL2 has no compute shaders: the list goes in a small texture.
3. **Checkerboard / interleaved rendering (Killzone Shadow Fall, PS4 Pro).** Shade half the pixels each frame, fill the rest by reprojecting
   last frame. The whole-frame version of the halo TAA. Biggest single lever for the old phone, also the riskiest (ghosting on fast
   headlights, needs motion vectors or depth reprojection).
4. **Ambient cube (Half-Life 2).** Six colours, one per axis direction, for sky/moon ambient. Anya's moon question: in light mist the cube
   leans toward the moon (directional), in thick fog it evens out (multiple scattering erases direction). Cheap. Ambient is 0 today.
5. **Spreading work across frames (Halo 3 era: update half the shadow cascades per frame).** Candidates: APSF glow (very smooth: every
   2-4 frames is likely invisible), town lights, the lamp-cone low-res image.
6. **Billboards / impostors for far trees (SpeedTree, GTA).** Check `distanceLod` first; may already exist in part.

## TAA beyond the halo
- Good fits (noisy or undersampled, slow on screen): low-res lamp cones (temporal upsampling instead of a bilinear stretch), APSF glow,
  soft shadow edges (PCF with jitter).
- Poor fits: direct headlight light and glare (fast on screen, smears without correct motion vectors).

## Suggested first moves
1. Get Anya's phone gpuStages numbers at the t-junction state (cones off / legacy / quarter): which stage actually grows on the phone?
2. If it's the ground lighting loop: prototype tiled culling (smaller change) before lightmaps.
3. Measure with the timedemo bench mode, same frames every run.

## House rules (from CLAUDE.md / memory; read them in full there)
- New features are options, default off; append new options at the END of `js/options-registry.js` and add them to `FROZEN_OLD_DV_DEF` in
  `tests/options-registry.js`. Off frames must stay byte-identical (compare against a HEAD copy served on another port).
- GPU work goes through `node tools/gpu-lock.js run "<label>" -- <cmd>` with `GPU_LOCK_WHO` set. Playwright: `PLAYWRIGHT=/Users/anya/Projects/agent-qa/node_modules/playwright`.
- Paused-frame test harness gotcha (11-30): set ONE option per step; setting two at once rendered with the old value of one of them.
- Never `commit -a`; check the branch first. Never commit the JPEGs in `experiments/halo-perf`. Never bare `git stash`.
- Label OBSERVED / INFERRED / THEORY; never fabricate numbers.
