# Overnight build, 2026-12-23 to 24. Anya asleep; resume here

## What Anya decided (12-23, her words condensed)
- Drive merge goes to main with new options off by default. Presets and everything below stay on this branch until she has seen them.
- Tackle the backlog; stop only for a decision that would mean a major rebuild if she leans the other way. Show her tomorrow.
- **Endless road base = the mountain pass ribbon road.** Not the swarm's flat tiles.
- **Disregard how the swarm implemented the settings.** Build from the recorded goals: procedural, linked biomes
  (`agent-qa/HARNESS-HANDOFF-2026-11-09-endless.md`, rounds 1 to 6: five axes settlement / road class / relief / cover / water,
  fixed | auto | range per axis, bridges and tunnels as events, seeded, live reroll past the view, curviness multiplier, saveable presets).
- **Multi-lane roads are high value.**
- The forest scene's foliage is excellent; it is just a density setting, usable on any scene.
- Also wanted: road texture and bumps, uneven road, rippling, speed bumps, small backroads that follow the natural terrain, crowning.
- Deer, pedestrians and tiny reflective things become meshes (sub-pixel tricks for the reflectors).
- Preset groups "roughly right"; she has no Balanced state of her own and will tweak from ours.

## Confirmed by Anya before bed
- Deer and people are modelled in code with simple skeletons (no downloaded models).
- Only the tested merge goes live on main. Everything else is built on a branch.

## Order
1 land the merge · 2 presets on screen · 3 pass meshes in the flat scenes · 4 deer, people, reflectors · 5 endless road (multi-lane early) + road surface · 6 smaller items
(rock faces, bark, sheet in the sky at 440 m, Spec map collapse at 1280x720, shimmer)

## Log
- Landed: main fast-forwarded f4d40b4 -> 0e45b55, Pages built that commit, live page opens with the GPU renderer and no errors, new options off. Full gate: 18 not clean, the same 18 with the same counts as before the merge. The gate was stopped during its solo re-runs; the 8 timing tests it had not reached were run separately on the final tree with 8 interface tests, 16 of 16 clean.
- Step 1, presets: `3b8e0c1`, `26fabd4`. Checked on screen, phone and desktop size (OBSERVED). Not timed on a phone.
- Step 2, flat-scene furniture: `js/drive-furnish.js` swaps traced lamps, signs, signals, posts and power lines for meshes in every flat scene, at the GPU draw only. Same four options as the pass (meshLamps, meshSigns, meshDelineators, meshPowerlines). Compared by eye in city, forest, open road and a junction. The guardrail is still pass only. The traced signs' posts used to run in front of their boards; the mesh ones do not.
- Tool lesson: `V.dist` does nothing. The car's position is `RF.DriveAnim._.S(V.ui).dist`.
- Step 3, deer and people: `js/drive-three-actormesh.js`, option `meshActors` (off by default, on in the Mesh roadside group). `D.Models.build()` now also returns `pose` (its joints); the skin is lofted tubes through those joints, rebuilt each frame into one fixed buffer, up to 3,400 triangles each. Moving deer now carry a stable id, so antlers do not flicker. Checked by eye up close and in the city; not timed.
- Step 4, endless road: `js/drive-road-plan.js` (new, pure data) plans the road to the 11-09 spec; `tests/drive-road-plan.js` holds the spec as checks. It replaces the swarm's scheduler rather than extending it: theirs took the highest weight almost every time, and cover and water shared a random seed. Added rung: `backroad`. The heading stays within 85 degrees of the road's overall direction, so the road cannot cross itself. Next: `drive-touge.js` draws from the plan (tile, height, terrain, lanes), then road surface, then events.

## Endless road 3D: drawn, drivable, with traffic (step 4)
Scene picker: "Endless road 3D (new)". Panel on the Look tab (`js/drive-road-ui.js`): kind of road (11 presets), five from/to pairs, curviness, bumps, New road, save by name.
Files: `drive-road-plan.js` (what comes next), `drive-road-ground.js` (heights, camber, bumps, hillsides), `drive-road-world.js` (scenery), shader in `drive-touge-three.js` (`planBody`).

OBSERVED (Mac, 1300x800, 1x, real driving, mesh scenery on)
- 10 to 11 ms a frame without traffic in mixed, motorway and city roads; about 15 ms with traffic and their beams. The pass is 7 ms. **Not timed on the phone.**
- Town was 370 ms a frame at first: each building got a new wall function every frame, so its window texture was repainted every frame. Now 180 fixed building designs. A test guards it.
- The road cache was thrown away every few metres: `row(S)` was keyed to the nearest millimetre, so the answer depended on who asked first. Exact key now, no resets.
- The headlamp patch had black stripes twice: once from the lamp-shadow test using the textured normal (now the drawn surface, `geoN`), once from ripple slopes too steep for real asphalt (cut to about a third).

Traffic: cars keep to a lane, follow only that lane, merge 120 m before a lane ends, faster ones pass from behind, our car follows the one ahead. Picking the scene turns oncoming and preceding on.
Tests: `drive-road-plan`, `drive-road-ground`, `drive-road-world` (60 km of scenery with nothing on the road; 90 s of traffic; presets).

Still open: junctions and side roads, fuel, layby, works, toll, gantries; grass and water look flat in daylight; live reroll seen only in tests; phone timing.

### Later the same night
- Lane studs and roadside posts on the endless road. FOUND: small reflectors already never drop under a pixel and dim to their true size (`sub: true` discs, `drive-three-objects.js`), so no mesh version was built; the old plan note was out of date.
- Set pieces, chosen by the planner on straight tiles: zebra crossings (painted by the road shader), sign gantries, roadworks. Traffic does not stop for the crossings yet.
- Asphalt: the shared grain is three sine waves multiplied together and reads as knitting. The endless road has its own grain, repairs and cracks. The other scenes still use the old one.
- Spec map at 1280x720 collapsed to nothing because the A/B compare rows filled the pane: hidden on small windows unless the pane is expanded.
- First full test run on `b295b4f` found six stale lists and one real rule break (New road used Math.random; now the same dice as the seed button).
- CORRECTION to the 1280x720 line above: the first fix only covered the unexpanded pane. The expanded drive picture was also 0 px tall (live site too). It now has a minimum height and the pane scrolls. B4b-layout passes in the runner. OBSERVED: still cramped at that size.
- `FS-far-stagger` fails in the runner and passes run directly (3 of 3 on main, 3 of 3 here). `drive-three-halo.js` is unchanged on this branch. When a jump lands on a group whose turn it already is, the redraw is counted as "turn", not "jump" (line 742), and the check only counts jump/member/reset. The table still matched after the jump. The test needs to step to a different turn first; not changed.
- Sheet in the sky at 440 m (pass): the inside bank of the road above the 30L hairpin reached 75 m out and hung over the lower leg. With terrain detail on, banks now stop halfway to the other leg (`tdReach`). Classic still has the sheet: its geometry is untouched on purpose.
- Dark flecks in the sky at 420-460 m: verge shrubs up to 460 m ahead, past the end of the drawn ground (345 m). Dropped.
- STILL OPEN there: a car on the upper leg can show past the end of the ground, and at 560 m the cut end of the hill is visible. Both need the ground drawn further.
- Live reroll seen on screen: rural to city mid-drive, tiles up to 338 m ahead identical, the first changed tile 538 m ahead, no errors.
- Rock on the pass (terrain detail on): sharp-crested noise in five sizes over tilted layers, replacing soft blotches that read as camouflage. The road there uses smooth noise instead of the knitted sine grain. FOUND: `surfH` goes flat at large inputs, so fine detail must wrap its distance (50 m here).
- Full test run on `b295b4f`: 265 tests, 27 not clean. 17 are old failures; B4b-layout was old too and is now fixed. The 9 others: 8 were stale lists or the Math.random slip, fixed and rerun; `option-rebuild` was the missing `freeRoad` rebuild key, also fixed. The FINAL code has not had a full run yet.
- Mac timings, ms a frame (real driving, dry road at night, 1300x800, traffic on, one run each; NOT the phone):

| | Pass | Endless city | Endless motorway |
|---|---|---|---|
| Classic | 6.6 | 7.1 | 8.8 |
| Balanced | 9.2 | 9.7 | 10.3 |
| Full | 19.8 | 12.1 | 21.5 |
- Tree density (`meshTreeRate`, 1 to 8) now works on the mountain pass and the endless road as well as the forest scene. Trees already there stay put. The flat city and open-road scenes still ignore it. Not timed.
- Mesh rails in flat scenes: NOTHING TO DO. The city, forest and open-road scenes have no guardrails; the only traced ones are in the old swarm tiles, which the endless road replaces.
- Water on the endless road mirrors the sky (Fresnel) over a dim body colour; it was flat bright blue.
- Full test run on `4f55aa5` (before tree density and water): 265 tests, 17 not clean, all old failures; no new ones.
- CHECKED: do default scenes still match main? Four old failing tests (WT, FG, SC, SD) gave different pictures from main. Cause: they photograph the canvas with the toolbar over it, and the speed slider there was restyled on this branch (`.dl-strip .drive-speed`). With only that line put back, WT and SD give main's exact pictures on the newest code (FG and SC matched with all of main's css, on `4f55aa5`). So the drawing is unchanged with the options off. The three TS shader-text pins differ because the building-storey lines (`wallBase`) are in the default shader text; they do nothing when it is 0.
- The small-window layout fix now applies only to windows 800 px tall or less (it also hit narrow tall ones, for no reason).
- OBSERVED, not explained: the solved headlamp varies between page loads, on main too (three different beams in 9 loads of main, one with 1.7x the total). Screenshots from separate loads are only comparable when the beam matches. Worth a look by whoever owns the solver.
- FINAL full test run on `8e5f128`: 265 tests, the same 17 old failures, nothing new.

## Anya's phone notes, 12-23 morning
- FIXED, rear lamps: the sedan's and SUV's lamp ray missed the rear panel and landed on the front wings (x +0.59 / +0.68 m, i.e. ahead of the car's middle). Now on the rear panel; the hatchback was right.
- FIXED, cut between left and right bends (endless road): banking was worked out per 200 m tile and dropped to the next tile's value at the join: 223 of 745 joins stepped, up to 6 % (3.4 deg). It now sums the neighbours' run-in. Same test found surface steps up to 15 cm where one crown becomes two (divided roads) and 5 cm at back roads; both eased.
- FIXED, late beams from behind (endless road): cars were dropped beyond 6 m behind us, lamps included. Cars going our way are now kept to 95 m behind.
- There are no brake or turn signal lamps on traffic at all yet, only tail lamps, reflectors and side markers.
- OPEN: car models feel lacking (three low-poly Kenney bodies); basic suspension for our car (bumps and steering); wet road + traffic cost on the phone (Anya is testing).
- Not rerun since these fixes: the full test run. Related tests pass (road, touge, CR2, M2, TR, TOUGE-ELEV-B, BT).
- BUILT, suspension (option `suspension`: off / soft / firm, default off; Look tab, Our car; `js/drive-suspension.js`, `tests/drive-suspension.js`): height, pitch and roll springs from the four wheels, lean in bends, dive under braking, heading eased into bends. The pose goes through `RF.Touge.attitude` and `elevate`, so camera, headlamps, shadows and glare share it. Frame time on the Mac unchanged within run-to-run noise. The road's row cache counted the lift twice at each 100 m re-anchor; fixed, its self-check is back to 0.
- CORRECTION: the pale wings beside the headlamp beam in some stills are the air beam (Anya spotted it), which fills in over several frames. Same beam table, gone with `scatter: 0`. The note above about the headlamp differing between page loads rests on the beam fingerprints only, not on those wings.
- NEXT, Anya: car models wait for her input (she wants to design marker, signal and brake lamps in the app, with modern cars to show them on). Tunnels are too slow.
- FIXED, slow tunnels (Anya, phone): on Full with a wet road a tunnel doubled the frame. Cause, measured on the Mac by removing parts: the wet streaks of its 16 lamps (dry road 10.7 ms, wet about 25). A tunnel road is dry, so its lamps carry `dry: true` and are left out of the wet streaks and wet glare (kept when `dryStreaks` is on). Alternating old/new, four pairs, Full, wet, traffic: 22.9-27.5 -> 12.3-16.6 ms per frame. Balanced inside a tunnel is still 1-2 ms over open road (each pixel sums all 16 lamps). Not timed on the phone.
- OPEN: tunnel walls and ceiling look almost black in stills although the lamps light the road; cause not looked into.
- TUNNELS AGAIN (Anya: still a 2-5x fps drop on a DRY road, no traffic). NOT REPRODUCED on the Mac: tunnel vs open road is about +25 % on all three presets, at 714x402 and 1188x668, and also with dry streaks, 8 lamp shadows, lamp table, lamp cones, haze or suspension on.
  CORRECTION to the method: the Mac's ms per frame is limited by JS (the profile shows no idle time), so those numbers, including the per-part tunnel timings above, say little about GPU cost. Use Debug timings + GPU stages for that.
  Built anyway: each point adds only its two nearest lamp pairs x 1.08 instead of all 16 lamps (`TUNLAMP` define, `RF.RoadWorld.lampPairs`; on for the whole endless road so a tunnel entry compiles nothing). Synced GPU time inside, all lamps -> pairs, one run each: classic 8.3 -> 8.0, balanced 11.0 -> 10.7, full 14.8 -> 14.0 ms. Repeats on full: pairs 14.9 / 14.0, all 14.5 / 14.4, so NO measurable gain on the Mac; kept only for the phone comparison (405e04a = all lamps), remove it if the phone shows none. Removing the lamps completely saves about 1 ms, so baking could not save more than that here.
  NEXT: Anya's GPU stage readout on the phone, open road vs tunnel.
- WITHDRAWN: "tunnel walls look almost black". They are lit; that still was too dark to judge.
- CARS, Anya: build tail lamps in the sim, put them on the cars. Light = candela map x distance; drawn as the outer shape. Types: clear "altezza", tinted cover lens, diffused cover lens, LED direct-view clusters, LED reflector, light guide with diffuser.
- TUNNELS, SOLVED WITH ANYA'S PHONE READINGS (18 Pro Max, 880x494, dry, no traffic, her saved state, seed 7). Synced stage sums: dry streaks ON open 15.0-17.2, inside 29.2-30.1 ms; dry streaks OFF open 9.7, inside 19.8-21.4 ms. So dry streaks cost ~6-7 ms on open road and ~9-10 inside.
  Reproduced on the Mac only by rendering big (2460x1384), where the GPU dominates. Sums, two runs: open 23.5 / 28.0; inside, all 16 lamps 45.8 / 43.8; nearest pairs 32.8 / 32.9; pairs, no tunnel-lamp streaks 29.7 / 29.5; pairs, no wall boxes 26.5 / 26.3. This REPLACES the "no measurable gain" verdict on the nearest-pairs change: it is the biggest win of the three with her settings (lamp table on).
  Built: tunnel lamps never throw streaks (dry streaks included); walls + ceiling are one mesh from portal to portal (furn key `tunnel`, with any mesh furniture on), which also closes the ceiling and portal gaps. After: inside 27.2 / 27.1, open 23.5 / 26.8. Not timed on the phone yet.
  "crest map" in the stage readout is the first lap: CPU preparation plus any wait for the previous frame's GPU work, not only the crest map.
  OPEN: the ceiling is unlit (the lamps hang below it, no bounced light). Dry streaks on open road are still dear.
- Fixed: Advanced drew over the Timings tab on phones; "undefined" in the fps and timing readouts when the air beam is not running.
- NIGHT SKY (option `nightSky`: off / real / moonlit; Look > Weather and traffic; 3D road only; default off). js/drive-three-sky.js rewrites the finished shader text only while on, so off is unchanged text. Moon, ~3400 stars, thin cloud, town glow in absolute directions; sky light from above + directional moonlight replace the flat ambient (0 / 0.2 lx) and fade out in tunnels; still water and wet asphalt mirror it; fog hides it. No moon shadows.
  Cost on the Mac at 2460x1384 (Anya's settings, two runs): scene stage +0.6 to +1.6 ms, sum +0.3 to +2.6 ms. Not timed on the phone.
- TEST BEAM (Anya): never judge the drive view with the built-in fallback low beam. Use `ownLow: 'builtin:sqm-samples.json:4'` (7-inch round, D2S). The bundled beams load only once the own-low picker gets focus: fire focus on `[data-anim="own-low"]` and wait for a `builtin:` option, or the option silently falls back.
- LAMPTINT, FIXED on this branch (Anya's OK 12-23): shade() ended in `return r*lampRGB`, so our headlamp's colour tinted every light. tintText() (js/drive-three-shaders.js) sets the other lights aside before our own lamps' loop, only when the lamp is not white; white-beam frames keep their text. The CPU renderer (drive.js, `lc`) still has the fault.
- PHONE LINKS: raw.githack.com rate-limits (429) this app's ~140 files; use rawcdn.githack.com with the full commit hash.
- "undefined" and ceiling bars in Anya's 5:00 pm screenshots came from the older build, not 7afd0f2. Tunnels at 7afd0f2 still need a phone reading.

## Render dig (12-23, exploring; Mac M4, one run per row unless said)
Method: the app's own `timeFrame` (real frames, then synced stages) + a 5 s CPU profile. A readback of an untouched target does not wait for the GPU: a first version of the script read 3.7 ms for a ~19 ms frame.
OBSERVED, at phone size (880x494) the frame is mostly JavaScript: quiet pass 6.6 of 8.2 ms, city dry 12.0 of 14.6, city wet 21.3 of 24.6.
FIXED, same output: (1) RoadGround.row() built both hillsides for every station, though points on the road need neither: now built when asked for (77,904 heights + rows hash the same). (2) the wet-streak source list was built on a dry road: skipped when sheen = 0.
 After: JS 4.1 / 7.8 / 18.2 ms, wall 5.7 / 11.7 / 22.1. White-beam pictures: same pixels outside the fps badge (4 poses).
TRIED, no measurable gain on the Mac: shadeOnce on the 3D road (city objects stage 16.8 -> 20.8, worse), half-float object target, real vertex depth for the ribbon (early depth rejection). Not tried on the phone.
LEFT, biggest first (city wet, phone size, ms of JS): glareSources 7.1 (mirror search 4.2), surfaceSources 3.4, people re-skinned every frame 2.6, tileWorld 1.6, garbage collection 2.0. GPU at 2460x1384, city wet: objects 17 (lighting them ~6), scene 11-12 (about half of it wet streaks).
HDR readback (hdrOut): 34 -> 27 ms a frame at 2460x1384 with it off; ~0.4-2.3 ms at phone size. Chrome only; Safari not measured.
MOONLIGHT: real = 0.2 lx facing the moon, 14 deg up, so ~0.05 lx on flat ground + ~0.03 from the sky (the old flat ambient setting: 0.2). moonlit = 3.5 lx, ~0.85 + 0.14 on flat ground.

## Moon shadows, warm start, people (12-23, after the dig; exploring, Mac, one or two runs per row)
- MOON SHADOWS (`moonShadows`, off by default, Look > Weather and traffic): js/drive-three-moonsm.js. One 1024 map, 200 m across, centred 60 m ahead, parallel rays, texel-snapped in world coordinates (test: 0.0000 texels of slip). Stores the highest z per ray. Drawing the map 0.3 ms; whole frame (stage sum) +0.6 ms quiet pass / +1.5 ms city at 880x494, +2 ms city at 2460x1384. Not timed on the phone. Redrawn every frame (reuse not needed at 0.3 ms).
  Limits: hard to see at normal exposure even with the moonlit sky (1 lx); traced (non-mesh) trees and anything beyond the map do not cast; nothing shades the moonlit haze.
- GLARE REUSE (`glareReuse`, off by default; the Wet road > Full step turns it on): warm start for the ribbon's mirror search (js/drive-touge.js warmMirrors). City wet, phone size: mirrors 4.1 -> 1.9 ms, wall 19.9 -> 17.5 ms.
  FOUND on the way: on a bumpy road the existing full search finds about HALF the mirror points a dense search finds (1135 of 2233, 56% of the light) and picks different ones from frame to frame: 89 one-frame blinks in 120 frames x 8 lamps, 52 with reuse. Frame-to-frame change in light 40% -> 25%. Neither is the true sum. A proper fix would smooth the road's cm bumps for this search (a rough road has no single mirror point) or integrate the streak; not done.
- PEOPLE AND DEER (js/drive-three-actormesh.js): same skin, rebuilt without per-point objects, straight into the mesh's buffers. 80 poses, 143,296 points: same layout, within 2e-6 m. 24 actors 5.6 -> 0.9 ms in node; in the city 2.6 -> ~0.85 ms. Always on (no option: output is the same). Not GPU skinning: not needed at this cost.
- City wet at phone size today: 24.6 -> 22.1 (hillsides) -> 19.9 (people) -> 17.5 ms (reuse).
- Next: ambient froxels (bounced light), then fog in the same grid. Remaining JS in city wet: surfaceSources ~3.4, blocked/occluded ~2.5.

## Bounced light, first use of the view grid (12-23; `bounceLight` off / tunnels / full, off by default, Look > Weather and traffic)
- js/drive-three-bounce.js. TUNNELS: closed-form radiosity of a long box, solved once per width: about 1.6 lx (white) on the ceiling, 1.1 walls, 1.4 floor for a 14.5 m bore with the 260 cd lamps. The black ceiling is gone. ~0.2 ms of stage time, no change seen in real frame time.
- FULL adds our beam's first bounce: reflective shadow map 48 x 32 -> 20 x 12 x 12 boxes (S + direction, one RGBA16F atlas), read with smooth interpolation. Stage 0.3 ms; frame about +0.5 to 1.5 ms (Mac, 880x494 to 2460x1384). Not timed on the phone.
- OBSERVED: the beam's bounce is nearly invisible on open road (bend at 2300 m: at most 1 of 255 levels; pines at 300 m: 285 pixels above 5 levels). Not a bug: three grid boxes in three scenes match a separate double-precision sum to 0.1 %. The beam throws back only ~80 to 480 lm (asphalt .10, concrete .30).
- Texture limit (iPhone: 16 per shader): everything-on already used 16, and one more dropped the whole view to the CPU renderer. So `tunnels` reads no texture and `full` takes the polar halo table's slot; with polar halos on, `full` acts as `tunnels`. There is no spare slot left for anything new.
- Gotcha: object materials copy the uniform list when created, so new uniforms must be set up front (bounceUniforms), or meshes silently read zeros.
- Limits: bounced light is not shadowed (can leak through a thin wall); ground counts as asphalt whatever it is; street lamps' and traffic's bounce outside tunnels is not included.
- Next: fog light in the same grid (all lamps, beams, moon), APSF kept for the tight glow round each lamp.

## Halo polar tables removed (12-23, Anya: "a candidate for the chopping block", then "Agreed")

- Gone: options `haloPolar`, `haloPolarBand`, `haloPolarLamps`, the polar pass, its band/split table variants and its texture. The three keys are in `RETIRED_KEYS`, so old saves and share links load and drop them (tested).
- Proof it is only a removal: 9,216 table-pass texts equal the old ones minus the one unused uniform line; the ground texts lost only polar lines; four traffic-in-fog frames (polar off, before vs after) are pixel-identical outside the fps badge.
- **Look change where it was on:** fog levels *high*, *xhigh*, *max*, and so the *Full* preset, set `haloPolar: 'auto'`. OBSERVED with traffic at 400 m visibility: 0.18-3.45% of pixels differ by more than 3 levels, slightly rougher beam edge in the city at 900 m. Frame time about the same (38.4 vs 38.2 ms city, 6.6 vs 6.3 ms pass).
- Textures in the biggest shader with everything on: 15 (16 with `bounceLight: full`). The iPhone limit is 16.
- **Bigger find:** with oncoming cars in fog in the city, the main halo table takes about 30 of 38 ms (Mac, phone size, one run); about 10 ms on the pass. INFERRED: a large part of Anya's "traffic density is an fps killer". Earlier "city" timings in this file had no oncoming cars (`oncoming: false`), so they missed it.

## Fog light (option fogLight, off by default)
- js/drive-three-foglight.js. 40 x 24 x 20 view grid of light that scattered more than once: street and tunnel lamps, our beam, the 9 nearest cars. Replaces nothing: air beam, traffic halo, and lamp cones stay (APSF: see the 12-24 note). 3D road only, needs visibility set. Takes the texture slot halo polar had, so bounceLight full acts as tunnels while it is on. The moon is not a source (the night sky already lights the haze).
- Strength fitted to photon simulations: tests/tools/fog-mc.js (light passing a point) and fog-eye-mc.js (what the eye gets). In most 10 x 6 degree windows within a factor 2 of the photons at 60 and 200 m visibility. At 1000 m the photons were too few to judge direction by direction. No shadowing: light passes through buildings.
- The first photo run showed no fog at all: fogLight was missing from V.p.look in drive-anim.js. tests/drive-foglight.js now checks that line.
- Exposure (adapt mode): white point += the fog's mean brightness (fogLevel, five rays, last frame's value). Without it thick fog clipped to white.
- GPU against double-precision sums, three rays at four spots: within about 0.2%. 16 textures with everything on. Cost 0.3 ms (Mac, 880 x 494, two runs, oncoming traffic). Not timed on a phone. Overlap with apsfGlow close to a lamp not looked at in a picture (apsfGlow was off in all of them).
- Photos of the city taken before the air beam table is ready lack our own beam's haze; it can appear in a later shot of the same run. Not a fog light effect.

## Traffic halo cost (measured, nothing changed yet)
City 1500 m, visibility 200, oncoming traffic, fog level high, 880 x 494, two runs each, whole frame ms: haloDiv 1.8 (now) 37-39, 2.8 = 21, 4 = 15; 12 bins 25; no car shadows 29; no crossing refine 70 (slower).
Still pictures, div 2.8 against 1.8: 0.6% of pixels differ by more than 3 levels (city 900 m and haze 1500 m); div 4: 1.3-1.4%. Shimmer in motion not checked.

## Full suite on 98c85ad (halo polar removed)
268 tests, the same 17 failing as at 8e5f128. Fog light came after it: only the node tests were run on that.

## Backlog batch after the fog light
- Fog level *high*: haloDiv 1.8 -> 2.8 (the traffic halo table was ~28 of ~38 ms in foggy city traffic, now ~12; whole frame 37-39 -> 21 ms, Mac 880 x 494). Ten consecutive frames, city and pass, visibility 200, against 1.8: under 0.1% of pixels change their difference by more than 8 levels from one frame to the next, along the beam edges. This changes shipped look slightly wherever *high* is used. xhigh and max are untouched.
- Zebra crossings on the endless 3D road: the person walks over and back every 50 s; traffic and our own car treat it as a red light from 4 s before they step out (drive-road-world.js crosser, drive-anim.js crossingSignal). Two simulated hours in town: 41 walks, 0 contacts; with waiting switched off, 10. No waiting when people are off.
- Road panel: "Go to the next" tunnel, bridge, viaduct, crossing, gantry, roadworks, bump, junction (drive-road-ui.js next). Stops 130 m before it; says so if there is none within 60 km.
- surfaceSources: lamps behind a sign's face are skipped before the 64-point sum. Same output to the last bit in 60 scenes; about a third less time in node (2.0 -> 1.3 ms). Not timed in the browser.
- Full suite on 27dfd1c (fog light and this batch): 269 tests, the same 17 old failures plus node:all, which rejected Math.random in the two fog simulation tools. They now use the seeded generator; node:all passes when run alone.

## 12-24, from Anya's phone
- White sky in fog with fog light on: the APSF glow (Anya found it). It is the same light as the fog light (scattered twice or more, same street lamps and cars), so both together counted it twice, and it is masked off on anything nearer than the lamp, so the sky got all of it. The fog light now replaces it (drive-three-lampcone.js apsfOn; control hidden). OBSERVED at her saved spot, open sky 0-255: both off 8, fog light 19, APSF alone 39, both 46. Her near-white sky was NOT reproduced (traffic is not saved with a state), so the size of the effect on her phone is unexplained. APSF with the fog light off is unchanged and may still do it.
- OPEN: oncoming cars copy our beam's shape (onMode symmetric) but not its colour. Only cars from the beam library carry a tint (trafficBeamFields, applyTrafficHeadlamps, halo tint from the atlas); every other car is [1, 1, 1].
- Speed bumps: nobody slowed for them before. curveEnvelope (drive-anim.js) now caps every car, ours included, at 25 km/h over a bump, with the comfortable braking used for bends. Simulated (6 roads, 10 min each): median speed at the bump 39.5 -> 25 km/h.
- Our own car casts a shadow: ownCarGeometry (drive-three-objects.js), a plain saloon round the eye, in the traffic shadow maps only, endless road only. Needs car shadows on (Shadows: Cars or more). SEEN against a control without it (SL_SM_NOOWN): a car-shaped shadow on the building beside us with a passing car 10 m back; barely visible at 24 m, because that beam is mostly in its own lane. Nothing ever follows us in our own lane: cars only come up in the lanes beside ours. Street lamps, the moon and our own lamps do not see the body.
- BACKLOG (Anya, 12-24): working brake lamps, a CHMSL (the high centre brake lamp) and turn signals on traffic, lit when they should be. She had raised lamp positions and designing her own lamps before, not this behaviour. Already there to drive it: each simulated car carries its acceleration (idmStep `a`) and its turns (`turn`). Brake + CHMSL: on under real braking, held while stopped (red lights, crossings, speed bumps, queues). Signals: before a turn, a lane that ends, pulling past. Per-type parts (separate or combined red signal, sequential) should fit the tail lamp designs she wants to make in the app.
- TODO (Anya, 12-24): cars going our way (ahead and behind) scatter light like oncoming ones; their beams point away from or past us, so they should look and cost more like OUR air beam. She drives with our air beam on baseline quality, half resolution, strong blur (state file "straight-5280m") because it looks more like real mist: make that the look the Fog presets use. With fog and more than one car she gets about 10 fps on the phone.
- 12-24 batch 2 (all Anya's asks):
  - Beam colour: p.trafficTint = our low beam's colour, for every car (oncoming, ahead, behind) without a library beam; library beams keep theirs. Road light, halo, fog light, glare, lamp faces, streaks. GPU renderer only. null when our lamp is neutral, so shipped scenes with a colourless lamp keep their exact shader text; scenes with a coloured lamp DO change.
  - Tailgaters: a lane that ends puts faster cars behind us in our lane, and nothing told them we were there: they drove through us. They now follow (nearest 24 m in simulation, was inside us). RETRACTED: "nothing ever follows us in our own lane".
  - Our shadow car has wheels; light passes under the body (20 cm).
  - Far trees: "far trees: card" with detailed trees now uses pictures of the detailed trees (baked on the GPU at first use, bakeDetailCards). Before, they were pictures of the round-clump trees. "lowmesh" is still round clumps.
  - Water: four sizes of travelling ripple; waves smaller than a pixel become roughness. TUNING: light breeze, 0.09 slope per axis.
  - Save file: adds the simulated cars, high beam, eye adaptation, the road's mid-drive re-plans, and beam tables another browser would not have. SEEN: save, reload page, load = every car in the same place.
  - Details tab: road plan (kind picked, allowed mix, here, lanes, limit, coming up), night and weather, cars ahead / behind / oncoming.

- BACKLOG (Anya, 12-24): sturdier working intersections on the endless road (cross traffic, turns, signals and give-way), to go with the brake and turn signal lamps.
- The phone link host (rawcdn.githack.com) now shows an "External Content Notice" first; tap "Open the page". My automated link check stops at that notice: check the files' status codes and load the same commit locally instead.
- 12-24 fog speed (Anya's phone recording, 42 to 12 fps in 32 s):
  - OBSERVED on the phone: nearly every stage, JavaScript and GPU, took about twice as long by the end; objects 3.5 to 22 ms as triangles went 0.46M to 1.7M (her state draws every tree in 140 m at full detail).
  - OBSERVED on the Mac: the same stretch is no slower after 60 s of driving (25.5, then 22.7 ms), so no leak. INFERRED: the phone throttles.
  - FIXED: trafficBeam and two others scanned the beam table for a first lit sample on every call; a designed low beam starts with thousands of zeros (the placeholder low does not, so earlier timings hid it). D.hasLight remembers it.
  - Same-way cars: the two lamps are one fog source at our own beam's strength (D.mergeSameWay), endless road only.
  - Mac, her state with traffic: 24.2 to 16.3 ms; same-way cars only 18.7 to 11.3; no traffic 12.3 to 10.4.
  - Fog presets: our own beam is the baseline level at every step (her taste).
- 12-24 brake lamps + CHMSL (endless road only): on below -0.6 m/s2 or standing, off above -0.25, 0.4 s minimum (brakeStep, drive-anim.js). Candela: tail 15 (was 80), stop 150, CHMSL 60, picked inside the FMVSS 108 ranges. SEEN on all three car models. Simulated: cars brake about 6% of the time.
- 12-24 library shuffle: it drew only from beams the user had saved, so with none saved every car took our lamp's colour. The bundled samples (3000 to 5000 K and a neutral one) are in the pool now; untick them under "use in traffic". SEEN: empty library, five cars, five colours, same with a warm or a cool lamp of our own. INFERRED that this was Anya's case. State files name bundled samples instead of carrying them.
- Her state file does hold the gains (scatterGain 0.5, lampConeGain 0.5, haloGain 1), and the Mac timings used them.
- Second phone recording (95 s, build from before dd7a785): GPU stage sum 24.9 ms at 320k triangles near the start, 73.7 ms at 985k, 37.4 ms at 356k at the end. So heat is about 1.5x at a similar scene, and geometry is most of the rest.
- 12-24 minimap (option minimap, off by default, every scene): js/drive-minimap.js, drawn from curvatureAt. Matches the drawn road to 0.1 m over 1 km. The pass lap does NOT close (ends about 550 m from its start, turned 33 degrees), so it shows a stretch, not a loop.
- 12-24 phone benchmark (Timings tab, js/drive-bench.js phone()): two fixed spots with cars (samples/bench/phone-*.json), one thing off at a time over identical frames, all-on frame repeated every third step to cancel heat drift, and a fixed CPU and GPU job before every row to see throttling (Safari exposes no temperature or load). File kind flux-phone. Older benchmarks are folded away.
  - Mac, phone-size picture (640 wide), noise about 4 ms GPU: city 19 ms (JS 17.6): wet road off saves 9 to 10 ms of JS; other cars' headlamps about 15 ms of GPU. Forest hills 13.4 ms, which is the display's refresh limit.
  - People are about 118k of the city spot's 163k triangles. BACKLOG: simpler people at a distance.
- 12-24 FIXED: loading a state left any setting the file did not mention at its old value (wetness, glare model, ...), so a loaded repro could differ from the original.
- The bundled beams in the shuffle: the "use in traffic" list could show an unticked beam as ticked after a reload; fixed.
- 12-24 suite on d220992: 272 tests, the 17 known old failures, nothing new.
- 12-24 junctions (endless road, js/drive-junction.js). The planner always chose them; nothing drew or drove them until now. Paved side roads one or both sides, stop lines, crosswalks and signals (60 s cycle) or give-way signs; hillside, posts, trees and buildings keep clear. Cars wait, cross, join and turn off, with amber turn signals. Our car stays on the main road and obeys the lights.
  - Rules: the main road goes first; a car reserves the middle before entering; after 20 s without a gap the main road's cars let it in; a queue behind a waiting car counts as waiting.
  - Simulated, 36 drives of 700 to 900 s, 221 km, 1889 side cars, dense traffic: 0 contacts, longest wait for us 54 s. Test: tests/drive-junction.js.
  - Also fixed: where a lane ended, new cars kept merging in front of a standing queue (up to 7 minutes stuck, on d220992 too); a car creeping off as the light went amber ran the red (endless road only).
  - The sideways-jump check in tests/drive-road-world.js now skips turning cars; only those tripped it.
  - Not done: turning off ourselves, side-road street lamps, cars beyond the 68 m of side road.
  - Cost on the Mac at phone size, same benchmark spots: city 18.9 to 19.4 ms per frame against 18.7 to 19.2 on d220992; forest hills 13.3 on both. No real difference.
  - Caught before pushing: a mistake in the minimap's junction mark stopped the renderer whenever a junction was on the map. tests/drive-minimap.js now draws every kind of mark.
- 12-24 night, FIXED: "GPU drive unavailable (treeStyle: object text changed near ...)" on Anya's phone. The 12-23 tunnel lamp change (99f5200) wrote the point-light line a second time, and the traced natural trees' shader patch wanted it exactly once, so the renderer stopped whenever that shader was needed. Reproduced with her state file, gone after the fix.
  - The suite HAD caught it: TS-tree-style, TS-undergrowth and TS-shade-once stopped there from then on. I reported them as "the same old failures" because each already had one stale pin and the count did not change. The pins are refreshed (all three fully pass) and gate.js now prints failing checks by name.
  - By name, against the live merge: the only other new one is SD "blur mid vs off" (5.2% against 5%); blur adds the same 1.9 as before, the frame is darker since the headlamp tint fix.
- Her phone benchmark (hot, 202a36d): city 31.7 ms, forest hills 22.9. Other cars' beams in fog 11 ms (GPU), wet road 10 ms (6 of it JS), 880 to 640 wide 7 ms. She says the phone cannot hold cold speed beyond 30 to 60 s, so hot numbers are the ones to design for.
- Reflectors at low picture width: far ones are drawn at least one picture pixel wide and are far brighter than display white, so a bigger pixel is a bigger white square. Seen at her 30L spot. Idea: draw far reflectors at screen resolution after the upscale.
- 12-24 night, SHARP REFLECTORS (option sharpReflectors, off by default, on in the Battery resolution step; Resolution group under Advanced): discs under about 4.5 picture pixels leave the picture and are drawn at canvas resolution, added before clipping to white. Cause of the squares: a pixel many times brighter than white was stretched to the screen before it was clipped. At her 30L spot 640 wide now looks like 880. Off = same canvas bytes. No measurable cost on the Mac. Off with the bloom glare and when the canvas is no finer than the picture.
- 12-24 night, OTHER CARS' BEAMS: fog steps Low / Medium / High now use scatter table 1/4 (was 1/2, 1/2.8, 1/2.8). Mac, foggy city at 640 wide, one spot: 1/1.4 54 ms, 1/2.8 29.5, 1/4 25.3, 1/6 25.5, no car beams 19.8. 1/4 against 1/1.4: 1% of pixels differ by more than 8 of 255, flicker 0.04%. At the second spot (6100 m) nothing changed the time: about 30 ms whatever the beams did.
- 12-25, WET ROAD JS: road lookups (js/drive-road-ground.js row) are about twice as fast (55 -> 23 ms per 60k in Node): each record used to build its own set of functions. Same values (136,776 heights and edges compared; 96 frames of glare sources, reuse on and off, streak veil on and off, byte-identical to 7a83764). Mac foggy wet city: glare sources 5.0 -> 4.0 to 4.7 ms, garbage collection 1.55 -> 0.6 to 0.75, whole frame about 1 ms shorter. Left: the streak sum itself about 1.5, posing reflections about 1.
- 12-25, SMALL PICTURES (Anya: sharp reflectors make low res easy to use; wants 480 or 360 with clean lane lines). simCeiling tiny 360 / small 480; sharpReflectors now also draws the endless road's paint at canvas size (paintMode in drive-touge-three.js: 1 = picture without paint, 2 = paint minus asphalt, added in the display pass; objects' and road's depth hide it; no extra texture). Endless road only. Below 640 the scatter table keeps its 640 size (p.tableK). Look > Resolution > Smallest = 480 + sharp. Mac: no measurable cost or gain at phone size (frame is JavaScript-bound, 16 to 18 ms everywhere); not timed on the phone. Known at 360: distant street lamp heads and window edges are blocky.
- 12-25, CUTOFF AT 1/4 (Anya: 1/4 puts fog above the lamp and loses the wedge). OBSERVED: the table blur (haloBlur) is in table cells, so medium at 1/4 smears the cutoff. Pixels off by more than 8/255 from a 1/1.4, 32-bin, unblurred table, her city at three spots (percent, 640 wide on a square canvas = 480 px): 1/1.8 medium 1.5 / 0.6 / 1.3; 1/2.8 medium 1.8 / 1.0 / 2.7; 1/4 medium 2.4 / 1.4 / 3.3; 1/4 off 1.5 / 0.6 / 1.1. Six-frame flicker no worse with the blur off. Fog steps now set haloBlur off. My 12-24 note that 1/4 looks the same as 1/1.4 was wrong for this.
- Glare tail left a hole one PICTURE pixel wide around each lamp; with sharp lamps that showed as a dark ring. Now one canvas pixel when the sharp layer is on.
- 12-25, PICTURE SIZE BENCHMARK (Anya: "I can't seem to get clean readings on my own"). Timings tab, second button: her foggy drive with traffic (samples/bench/phone-drive.json, from her 12-25 state; her own beam design and browser details removed, bundled D2S instead), 360/480/640/960 wide, sharp layer off, tables 1/2.8 and 1/1.8; a 640 row after every step, results as whole frames with the drift taken out. File flux-sizes-*.json. Mac, 390 px window: 45 s, repeat rows within 1.8 ms, no size difference above noise (JavaScript 21 of 23 ms). Not run on a phone yet.
- 12-25, PICTURE SIZE BENCHMARK, first phone run (iPhone, hot, 6fb66f7, 54 s; OBSERVED): 640 = 23.1-23.6 ms before the hiccup, 360 = 23.0, 480 = 23.4, JavaScript 21-22 of it. Table 1/2.8 = same as 1/4 within noise; 1/1.8 about 4 ms dearer (halo screen 2.5 -> 6.8). GPU probe 22 -> 66 ms for the 960 row and the 640 row after it, then back to 22: those two rows and "not sharp" (compared with one of them) are void.
  Where the JavaScript goes (Mac profile of the same scene, 22.6 ms): glare sources 7.2 (wet/dry streak glare 3.3), sign and reflector streaks 3.2, scene world 2.5, nearest-road lookup 1.8, garbage 1.8. Dry streaks are on in this scene.
  Tried and reverted: climbing instead of scanning in streakGlareRibbon (glare identical in 120 of 120 frames, 3.3 -> 2.6 ms in the profile, no gain in the whole frame) and a limit from the last part in frame() (identical, slower).
- 12-25, STREAKHOLD (Anya: "Please"), part of glareReuse: a source's veil streak rows and a sign's or reflector's 64-point sum are kept for up to 3 frames, spread by id; moved with the source; worked out at once when new, 4 % nearer or 2 degrees round. Off = unchanged code path. Mac, her benchmark scene at 640, old and new builds in turn, two runs each: frame 24.6 / 23.6 -> 20.6 / 20.4 ms, JavaScript 22.1 / 21.2 -> 16.0 / 15.6. tests/streak-hold.js: road glare within 1.7 % of working it out every frame, frame-to-frame steps equal; signs 1 %. Screenshots in motion could not separate it from run-to-run differences (old off vs old on differ as much), so nothing is claimed from pixels. Not timed on a phone.
- 12-25, black dots on wet road (from a18f6bf, sharp lines): paint minus asphalt could take more than the 640 picture held. The display step now keeps at least 30 % of the picture there.

## 12-25, objects: what they cost
- 6a40134: full run 276 tests, the same 25 old failing checks by name. regress-node hit its 600 s limit there because a second copy was running; alone it passes (985 checks, 498 s).
- OBSERVED, her phone (hot, 6a40134, size benchmark): 640 wide 20.7 ms per frame (23.1-24.5 before the streak hold), 480 18.6, 360 17.5, 960 29.3. The objects stage took ~8 ms at 360, 480 and 640 alike.
- CORRECTION: "her foggy drive is JavaScript-bound" was partly wrong. The benchmark's JS column is main-thread time, which includes waiting for a busy GPU (the uniform calls stall: 3-8 ms back to back,
  0.4 ms with idle gaps, on the Mac). Rows now also carry `alone`: the same frames with the GPU finished first. Mac, foggy drive: ~13 ms alone of ~19.
- skipRepeats (js/drive-three.js): 88 % of the array uniforms three sends repeat what the program holds (1260 of 1625 calls, 130 000 of 148 000 floats a frame). Those are skipped. Checked by reading values back from
  the GPU at 5954 random skips: 0 wrong. No gain measurable on the Mac; whether it helps on the phone is a GUESS until the objects benchmark runs there.
- People and deer: ~3300 triangles each at any distance, rebuilt every frame. Now by size in the picture (levels 0/1/2, js/drive-three-actormesh.js): 36k -> 14k triangles for 11 figures; outline within 1 cm.
- New: Objects benchmark (Timings tab), leaves out one kind at a time (SL_NO_* switches, not options).
- Tried, not kept: trees sorted near to far (no gain); a depth-only pass for bark (Mac: -7 % of the object draw in woods, but it draws the bark twice, and the phone looks bound by draws and data, not pixels).
- Mac, object draw alone: detailed trees are up to about two thirds of it in wooded places (43 trees, 8.5 ms); traced boxes (buildings) 2-3 ms in the city.
- FOUND, not fixed: the endless road never plants undergrowth (0 plants at every spot checked, with the option on): undergrowth() turns verge plants into bushes, and that road has no verge plants.
- 71fb4c1: full run 277 tests, the same 25 old failing checks plus one, BT-traffic-beams "still unticked after a reload". Not from 71fb4c1: 6a40134 fails it 3 of 3, 71fb4c1 2 of 3. Cause: the box was built with
  checked="false", which HTML reads as ticked; a later refresh usually hid it. Fixed (the attribute is left out), 6 of 6 runs pass. d220992 had claimed this fixed; it was only fixed in timing.
- 12-25 (Anya: undergrowth, buildings, car models, cabin view, rain preset; she is out, branch only). ORDER: undergrowth, buildings, rain, cabin, cars.
- Undergrowth on the endless road: plants stood 0.6-1.6 m from the edge and the filter dropped everything within 1.6 m, so none ever survived. They now start outside the shoulder strip: about 160 in view on the hills road, none in town. Test in drive-road-world.js.
- Buildings (js/drive-three-buildmesh.js): meshes with mesh furniture on, boxes otherwise (the boxes stay for sight tests). City: brick walk-up, glass office, balcony flats, mansard, stepped tower. Elsewhere: houses, bungalows, garages, barns in the country. Windows, bricks and rooms are per pixel. 45 + 45 designs (was 90 + 90). At most 1230 triangles, average about 200. Window light is TUNING: real windows are flat white at this exposure. Light from windows does NOT reach the street.
- RAIN (12-25, built, local): options `rainFall` (off/light/steady/heavy) and `windscreen` (off/drops/wipers), default off, 3D road on the GPU only. Falling streaks: `js/drive-three-rain.js`; drops and wipers in the final pass, roof and timing: `js/drive-rain.js`. Look tab has a Weather row (clear, mist, fog, rain, downpour), separate from the whole-look levels. No rain in tunnels; the glass dries there. OBSERVED: photos at three places read well, no page errors, `tests/drive-rain.js` passes. NOT done: timing on the Mac or phone, full run, a look at it in motion. Drop brightness, counts and wiper speeds are look values.
- 3D CABIN (12-25, built, local): `cabinStyle: '3d'` (with `cabinView`; both now under Look > Our car). `js/drive-cabin3d.js`: dash, wheel that turns with the bend, live instruments, map screen, pillars, door, two mirrors; own small GL pass at up to 1440 wide with four samples, laid over the picture in the final pass, in front of the wet glass. Lit through the window openings by street lamps, oncoming headlamps and cars behind. Lamps hidden by pillar, dash or mirror leave the glare list. Drawn at least 87 degrees wide whatever the view angle. OBSERVED: lamp patches move over the dash across six places in a row; no page errors; `tests/drive-cabin3d.js` passes. NOT seen yet: a follower's headlamps in the mirrors in the page (only checked in the node test). Mirrors show headlamps only, no road. Follower strength 1500 cd is INFERRED. Not timed.
- MODERN CARS (12-25): option `carModels` classic / modern / lineup (default classic). Five bodies in code (`js/car-shapes.js`, 4,626 triangles near, 1,574 beyond 40 m), painted per pixel (`js/drive-three-cars.js`), each with another lamp type: saloon light guide, hatchback single LEDs, SUV edge-lit guides, fastback LED cells, van bulbs in reflectors. Lamp places from `RF.CarShapes.mounts()`; CPU and GPU share them through `D.Models.carSet`. `lineup` also parks one of each by the 3D road every 400 m. Lamp pattern brightness is a look value, not photometry; the light thrown is still the drive's own lamp model. Prototypes for Anya to judge. The fog light option patches shader lines by exact text: cars must spell them like the kit meshes (tested).
- Full run on 231180b (12-25): the same 25 old failing checks, nothing new. After it: cars behind us had no headlamps in the 3D cabin's mirrors, because cars going our way are built with tail lamps only; `RF.Cabin3D.lights` now works the headlamps out from the tail lamps. A car placed 18 m behind shows in both mirrors (OBSERVED, screenshot).
- Mac timings (OBSERVED, 480 px wide, frames forced to finish on the graphics chip, 3 repeats, run-to-run spread up to about 1 ms): 3D cabin +1.5 to 5 ms, mostly JavaScript. Undergrowth, modern cars, rain and wipers: no difference beyond the spread. New buildings: about +1 to 1.5 ms in a city (old build 6806542 against 231180b), mostly JavaScript.

## 12-26: the pass's hill end, and Anya's notes on streaks
- DONE, the cut hill (560 m) and the car past the end of the ground (440 m). Not only the drawn range: the two hairpin legs' banks ended at different heights where they meet (mean 15 m, worst 62 m), and tdReach looked only 400 m along the road (460 and 900 m are 440 m apart), so one bank crossed the other road. Now `tdSeam` gives both legs one height there (from the place alone), `tdMeet` turns the knots to it (mean gap 0.9 m), and the detailed ground runs on to ~700 m with 45 rows 8 m apart (`farStation`). Terrain detail only; Classic untouched. Setup once: ~0.39 s, was 0.24 s (node, Mac). A small bare curtain is still visible left of the hill from ~920 m. The car itself was not re-photographed with traffic.
- ANYA 12-26: the new cars look nice, good canvases for lamps. She builds the signal/brake lamp herself in another session: do not start it here.
- ANYA 12-26, streaks (not built, plan put to her): dry streaks are key to realism if selective about surface roughness and incidence angle; angle may fix the wet ones too; ripple size should depend on distance (she uses 0.6 m, could grow closer to the car); tune GGX per road surface; ruts / dark deposits / polish in the wheel tracks, by surface.
  Read in the code: dry lobe has angle (dryA x sqrt(mean cosine)) and a surface table DRY_SURF, but the endless road never picks a surface, all classes use 'stock'. Wet lobe: fixed along / across roughness at every angle. Wheel tracks exist only in wetPatches (wpSet), at two lanes only, so outer lanes of wide roads have none.
- BUILT 12-26 (Anya: "Please"): option `roadWear` 'by-type' (Look > Weather and traffic > Road surface), off by default, 3D road only, GPU define ROADCHAR. Table `RF.RoadGround.SURFACE` (all TUNING values): motorway fresh asphalt, remote highway concrete, town street old asphalt, back road chip seal, the rest and the pass worn asphalt. Sets dry streak roughness and weight, wet film roughness, brightness, and polish / rubber / oil / water in the wheel tracks of every lane. Wet roughness x (mean cosine / 0.06)^0.35, clamped 0.6 to 1.9. Ripples 3.5 x as large within 8 m, faded out by 32 m (two fixed patterns cross-faded, so nothing slides).
  Mac, 480 px: no measurable cost. Not timed on a phone. The dry part needs dry streaks on, which have their own cost. The glare off the road worked out in JavaScript (veil, streak picking) still uses plain asphalt. Mirrors and streak widths not compared with photos: tune by eye.
  LESSON: the first pictures showed no change because the material key `rcd` was already RETROCONE's; tests/road-wear.js now checks those keys are unique.

## 12-26 phone feedback on 6f27284 (Anya, verbatim intent; state file flux-state-straight-31398m.json, 9 fps hot at 880x494)
Road surfaces: happy with the result. KEEP OPEN: she wants to dig into how they work later.
- [ ] BUG cars passing us on 2+ lane roads/highways jerk forwards and back several times as they pass
- [ ] BUG (minor) cars that turn onto our road from an intersection vanish after completing the turn
- [ ] BUG minimap fills the whole canvas until the drive view is maximized
- [ ] BUG car bodies modern + line-up on a road with elevation: cars clip out at an invisible plane
- [ ] BUG cabin 3d: a passing car's 60-90 deg off-axis light floods the whole interior in one go
- [ ] LOOK cateyes: real ones are often short wide strips, not one orb
- [ ] LOOK why is part of the windows lit blue?
- [ ] DEFAULT foliage: flat card trees + undergrowth by default (pop-in distracts more than flatness; 3D matters mainly under moon/street lamps)
- [ ] FEATURE bundles of phone lines on the power poles (check whether discussed before)
- [ ] FEATURE procedural logic for where reflector posts, cateyes, faded vs new markings appear
- [ ] QUESTION does the GPU "objects" counter cover more than triangles; is anything still not drawn as triangles?

### 12-26 evening: what was done about that list
- Jerk: OBSERVED cause = `logicCars` used the new step's pose when a frame fell exactly on a 20 Hz step (`frac > 0` test), so every car hopped one step ahead for a frame. Whole-millisecond clocks (Safari) hit that about once a second: 397 backward hops in 45 simulated minutes, 0 after. Also `idmStep` `soft` (endless road): a car that finds another too close ahead after a merge falls back instead of freezing. Test: `tests/traffic-subtick.js` (it had pinned the bug).
- Not touched: a passing car can still drop back when it brakes first for a limit or bend (16 reversals in 37 passing cars, simulation).
- Clipping: `js/drive-three-cars.js` spelled the flat-ground test without spaces, so the 3D road never swapped it for the depth test. Pictures at 5288 / 2890 / 6090 m. Cars vanishing after turning in: INFERRED to be the same bug, not reproduced as such.
- Minimap: css specificity. Cateyes: `ob.strip` (13 x 3 cm, same area). Windows: the blue ones were televisions, 1 in 5 dark windows; now 1 in 20 and greyer.
- Cabin: car lamps level off at 6 lux, bounced share cut to 0.4 % beside us. Her exact flash was not reproduced; the size of the cut is worked out from the shader, not seen.
- Upkeep rules: `RF.RoadPlan.upkeep` (table `KEEP`, TUNING): paint wear, posts, cateyes per stretch of up to 800 m of one road class.
- Poles with phone bundles: `drive-road-world.js` + `RF.Touge.POLE_TEL`, also on the pass. No earlier note about phone lines was found.
- Trees: new step "Flat cards", used by Balanced and when the endless road is first picked. `treeDist` / `underCards` value 1 = cards only.
- Noise trap: `tdVN` returns near-constant values for coordinates past ~100k (paint vanished at 1000 m into each 1600 m); keep its input short.

### 12-26 night: laybys, fuel stops, turning off (Anya: "go ahead with the laybys, fuel stops and side roads")
- Plan (`drive-road-plan.js`): `piece` 'layby' / 'fuel' + `at` (side); `turn` = a 12 m corner in the middle of a tile, kinds ahead / end / cross, new road class after it. Settings `turns` 0..1 (off by default) and `ask: {dir, from}` (one request, one turn; part of the road's settings, so it is logged and saved). Heading base resets to 0 after a corner; corners at least 5 tiles apart, bends 2 tiles clear.
- Ground: `RoadGround.SITE`, `corner()` (the two roads as straight strips in the car's frame), `onArm()`, `onSite()`. Inner columns stop at the corner's centre. Paint: `turnLines` in `drive-touge-three.js`, uniforms turnA..turnK; secC is now 4 wide (rough, wear, site distance, site code).
- Fuel stop mesh: `drive-three-buildmesh.js` fuelStop, key `bld-f-<n>`. Test: `tests/drive-road-sites.js`.
- LIMITS: the arm we do not take has no traffic and runs out at about 195 m; no signals at a corner; our car has no turn signal yet.
- Car shadow settings (trafficShadows, shadowRes) are no longer hidden in clear air: the maps have worked there since 12-02.

### 12-26 night: streak limit (Anya: skip streaks that would not show; an option for fewer in the city)
- Option `streakLimit` off / faint / fewer / fewest (`RF.Drive.STREAK_LIMIT`). Shader define STREAKCUT: per road pixel, a source whose streak there is under the floor (3e-4 of display white for faint) stops before the costly half; dry streaks also stop when the light is higher than 2.6 x dryS. fewer / fewest: 24 / 12 strongest sources, faded at the cut. `glarePick`: glare points off the road under 1/500 of the total go, their light shared among the rest; 32 / 10 / 5 kept.
- OBSERVED (Mac, stage probe, 2552 x 1436, two city spots, 19-21 sources): dry streaks 7 ms of the road stage -> 3 (faint) -> 2 (fewest); wet 8.5 -> 6.5 -> 4.5; last stage up to 5.8 -> 3. Largest picture change: faint 4 of 255; fewest 78 in 0.04 % of wet pixels. JS side: streaks 1-4 ms in the city, not the five-fold; the phone's GPU is INFERRED as the cause. Not timed on the phone.
- A trap: replaying a pass to time it gives nonsense (early depth rejects everything). Use `gpuStages` + `V.gl.stageProbe`.
- Wet road presets Simple and up use faint. Reuse reflections is no longer greyed out on a dry road with dry streaks (13.8 -> 11.2 ms JS in the city).

## 12-26: eye, dry softness, mph, eras (all opt-in; the endless road is US by default now)
- EYE (`eyeModel`): glare has its own exposure (`kGlare`): it holds (`glareHold`) while the scene dims and is only partly cancelled (`glareComp`). Scene adaptation is partial (`eyeShare`) with a fast and a slow recovery part. Display correction, not physiology; every timing is a GUESS. `driverAge` = CIE 146 age term at 5 deg, relative to 25; slower recovery with age is NOT modelled.
- `drySoft`: dry streak lobe and its floor. At 3 the light spreads so thin that streaks nearly vanish; Streak gain brings them back.
- `roadCountry` auto/us/eu: auto = US on the endless road, elsewhere the lamp design's rules as before. US limits by settlement and road type (round numbers), R2-1 signs where the limit changes, mph readouts.
- ERAS (`js/era-kit.js`, Era row on the Look tab): `trafficShuffle` sealed/halogen/modern, `carLamps`, `signSheeting`, `streetLamps` + mercury, `signalLamps`. Stand-in beams come from formulas; a saved low beam with #sealed, #halogen or #modern in its name replaces that era's stand-ins.
  - Sourced: ITE 2005 LED minimums 365 / 910 / 475 cd (red / yellow / green; Wisconsin DOT product lists); beads, then encapsulated beads in the 70s, prisms in the 80s (FHWA); mercury from the 50s, sodium from the 70s (LA street lighting history).
  - Guessed: bulb signals at half the LED figures, fade 0.09 s, sheeting x0.28 / x3, mercury 7600 lm and its colour, all beam shapes and candela.
- Raw shader pins TS-undergrowth / tree-style / shade-once moved: the dry-streak block gained `aMin`, which is the old constant 0.1 unless DRYSOFT is on.

## P520 (Quadro RTX 4000, Xeon W-2133, Firefox 154) against the Mac (M4, headless Chrome 151), 12-26
Same foggy drive (samples/bench/phone-drive.json), DriveBench.sizes, one run each. OBSERVED, ms per frame:
| picture | P520 frame / JS | Mac frame / JS |
|---|---|---|
| 640x360 | 67-70 / 49-53 | 22 / 15 |
| 1534x862 | 85-86 / 51-55 | 52-65 / 17-19 |
| 1534x862 supersampled | 109 / 49 | 106 / 26 |
Raw probes (heatProbe, best of a few): GPU shader loop 9 ms Quadro at full clock, 21 ms M4; one-thread JS sum 37 ms Xeon, 29 ms M4.
Quadro sat at <=37% busy at small sizes, <=62% in the ladder. JS is ~3.4x slower there but the raw loop only ~1.3x: the rest is unexplained (Firefox is the suspect; UNTESTED).
Not checked: a screenshot of the P520's picture (my capture failed twice). WebGL needs a logged-in desktop session; over ssh alone it is refused.
Chromium on the P520 (Chrome for Testing 151.0.7922.34, same version as the Mac run; in ~/.cache/ms-playwright/chromium-1234), one run, ms frame / JS: 640x360 47 / 40-45 (Mac repeat 22 / 15); 1534x862 48-51 / 49-53 (Mac 62-64 / 15-18); supersampled 66 / 55 (Mac 115 / 24).
So Firefox was part of it, but JS is still ~3x slower than on the Mac with the raw loop only ~1.45x slower: unexplained, not profiled. Picture checked by eye in Chromium: right.
- BUG (OBSERVED): first load in Chromium on the P520 ended in "Drive graphics failed", black picture. Chrome log: "GPU process exited unexpectedly: exit_code=512". It works with --disable-gpu-watchdog; the renderer took over a minute to start on the first load. INFERRED: the watchdog kills the GPU process while the driver compiles our shaders. Launched with --use-angle=gl; Chrome's own defaults not tried.
- Also seen there: "GL_INVALID_OPERATION: glDrawElementsInstanced: Two textures of different types use the same sampler location" (a few per load). Source not found yet.
## 12-26 evening: shaders built in the background (approved: "all yours")
- WHAT: a settings change or a new scene used to freeze the page until the driver had built every new shader (Mac 4.5-6 s; P520/Quadro 132 s cold, long enough for Chrome to kill its graphics process = black picture). Now `js/drive-three.js` GATE skips draws whose shader is not ready, `js/drive-anim.js` PREPARING gives the frame up, keeps driving with the old settings and an "Applying" note, and redraws when all are ready. Switching back builds nothing. Needs KHR_parallel_shader_compile (Chrome, Safari, Edge); Firefox has none: it shows a message first, then still freezes.
- OFF under navigator.webdriver unless `SL_BG_SHADERS = true` (tests want blocking frames). Test: tests/regress/BG-shader-wait.js fakes a slow driver.
- The endless road's body lights once per pixel instead of up to 11 calls: its shader built in 4-8 s instead of 22-26 s on the P520; pictures equal within 1/255 on 2 pixels.
- LESSONS (all OBSERVED on the P520 by tracing): while shaders are being built EVERY question to the graphics process waits for them, not only shader ones: getImageData on a normal canvas (12 s, use willReadFrequently), 1-pixel timing reads (syncGpu, stageProbe), the info-log reads three makes at a finished shader's first draw. Small shaders stand in line behind big ones.
- P520 cold start of the foggy drive: 132 s blocked before, now about 46-51 s with our own code never blocking over 2.5 s. Chrome's graphics process still pauses the picture for up to ~17 s: the Nvidia driver, not ours.
- PHONE Objects benchmark (12-27 02:44 UTC, build d895b3d, cool phone, no throttling): foggy city 21 ms/frame, JS alone 10-12; forest 14 ms, JS alone 5. The graphics chip is the phone's limit, not JS (the older "17 of 20.7 ms is JS" counted waiting). Costs, foggy city: buildings ~2.7 ms, trees ~2; forest: trees ~3.5, 3D trees past 50 m ~1, undergrowth ~0.5. Cars, people, signs and skipped uploads: noise.
- WebGPU on the P520: Chromium offers the Quadro by default; Firefox needs dom.webgpu.enabled = true.
- WHERE BUILDING LIGHTING GOES (Mac, phone-drive scene, 480 px, objects draw on the GPU timer; repeats of the same case 5.0-6.8 ms): no buildings 2.4, other cars' beams off 2.6, car shadows off 4.7, 512x256 instead of 2048x1024 4.8. So it is mostly walls x other cars' beams; the shadow maps cost under 1 ms and their size makes no clear difference. Making the maps: 0.3 ms. Next: skip beams that cannot reach a wall before the table lookup. shadeOnce: no gain.

## 12-26 late: what buildings really cost (option carBeamLimit, "Other cars' light and fog: quick")
- CORRECTION (observed, Mac, 480 x 480): "other cars' beams light the walls" was the wrong cause. Turning traffic beams off also turned off their fog glow. Split: skipping every car lamp on every surface saved about nothing; turning only the cars' fog glow off saved ~2 of 5-7 ms of the objects draw.
- Why: with haloTaa 4 each surface pixel read the fog table 4 past tables x 4 bins x 4 reads = 64 times. HALO_QUICK reads once per bin and table (16).
- quick = that + faint car lamps skipped + far headlamp pairs merged past 45 m. Off: shader text identical to before (checked by cutting the block).
- Mac gain is near the noise: whole frame 25.4 -> 23.2, 23.0 -> 21.9, 25.7 -> 25.5 ms at three spots. Pictures match by eye; differences are of the size of two runs of the same setting except at the first spot (8 % of pixels over 3/255, also seen with merge alone). The phone's Objects benchmark now has three rows for it (quick / no fog glow / no light and fog).
- Test trap: this scene draws to the HDR output, so V.canvas and readCanvas() are stale; compare V.gl.readHdr().
- Next if the phone agrees: read the glow once per screen pixel after the picture is drawn (needs only depth), instead of on every surface.
- 12-26 P520 JS profile (phone-drive.json, Chromium both, per frame, 202 vs 358 frames in 8 s): frame() 30.3 vs 19.1 ms. Plain JS 1.2-1.9x slower; graphics calls 3-5x (three.js draw/uniform path 5.3 vs 1.7 ms, 20k uniform uploads 10 vs 2 ms). GPU stage timings (gpuStages + debugTimings, on in Anya's states) cost 4.1 vs 3.2 ms per frame on average = one ~25-33 ms wait every 8th frame. HDR readback ~1.7 vs 0.8. Next: thin the stage probe while driving; fewer uniform uploads per draw.
- 12-26 23:15, phone: the Objects benchmark stood still at step 16 ("Applying", paused). A shader first needed in mid-drive set PREP.hold, which only the drive loop let go; the benchmark pauses the drive after each step. Now holdPoll() ends it when the loop is not running, and a shader the driver never reports ready is drawn anyway after 120 s (gate.late). BG-shader-wait 2b and 2c reproduce both; it reads readHdr() now (the canvas is stale with HDR output on). Benchmarks under a test driver run with background building OFF: use SL_BG_SHADERS = true to test what a phone does.
- 12-27, phone still stood at step 16 after the fix above: the real cause was the switch to step 17 (sharpReflectors off). It swaps instanced groups to new materials and disposes the old ones; three then deletes the shader AND its text (so its cache key changes). While shaders are built the new look and the old one are drawn by turns, so each deleted what the other had just built, for ever (54-64 links in 12-15 s, reproduced with an emulated phone, 3x density, slow fake driver). Now a material the gate has seen is set aside on dispose (one per shader, 32 at most, gate.keep/trim), and after 8 rounds the frame is drawn the old way (PREP.rounds). BG-shader-wait step 0 fails on 1276375. The phone layout needs the Result tab open before the 3D renderer starts. Scripts: .claude/drive-scratch-20261226/probe.js (each switch), probe3.js (all 38 steps), safserve.py (run a page in the Mac's Safari and log its state).
