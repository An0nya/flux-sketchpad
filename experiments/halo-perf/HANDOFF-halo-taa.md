# Handoff: halo TAA (app build), 2026-11-29

**Status:** design agreed, Anya said build it ("doesn't have to be perfect"). Nothing of the app build is written yet.
**Where:** worktree `~/Projects/flux-sketchpad/.claude/worktrees/halo-temporal` (folder name is old), branch **`halo-taa`**,
pushed at bd9f510. Branched from `halo-perf` 4a89ef0, which has far stagger merged. Don't work in `~/Projects/flux-hdr-spike`;
the halo-perf session lives there and owns `js/drive-bench.js`.
**Rules carried over:**
- New behaviour is an option, default off, byte-identical when off (STANDARDS §1.1), with a registry entry.
- Ask before pushing (Anya will want it pushed for the phones when done).
- Never fabricate numbers; label OBSERVED / INFERRED.
- Take the GPU lock: `node ~/Projects/flux-hdr-spike/tools/gpu-lock.js run "<label>" -- <cmd>`.
- Test server: `python3 tests/serve.py 8937`; check the port first and curl-grep a new symbol so you know it's this worktree. It may still be running.
- Gate: use `node tests/gate.js --only ...`. `--touched` expands to ~17+ min when spec-ui / drive-anim / registry are touched.
- Kill by PID. Stage files by path. Check the branch before committing.

## What the measurements said (details in NOTES.md, last 5 sections)
- Crossing refinement WINS over cone-clipped equiangular (`drive-three-halo.js:828`). With refine > 0, CE is ignored and jitter is live.
- Final-image metric (`refine-bins-image.js`): city: bins buy the look, refine doesn't. Mountain / Anya's straight: below refine 32 there is a
  "bin lottery" (12 bins + r8 = 64 % on the straight). Refine >= 32 removes it. Refine 64 buys <= 1 pt.
- `taa3.js` (still poses, final image, grid offset + bin-edge jitter, plain and TAAU-weighted means, identical results):
  - coarse cells do NOT come back (cells 4 flat at ~13 % city / ~26 % mountain);
  - the lottery averages out only slowly (straight 12/r8: 64 -> 33 (N2) -> 42 (N3) -> 22 (N8));
  - the bench settings gain nothing.
  - INFERRED: the light blur (on whenever jitter is on) + bilinear reads widen with cell size; a blur is bias that averaging can't remove.
    Untested: grid jitter with blur off.
- Why build anyway: on the road the lottery is flicker. Anya wants to judge by eye whether a 2-4 frame history hides it, and try blur off with TAA.
- Anya's limits:
  - 2-3 frames of staleness before it shows (far stagger 3 "barely noticeable", 4 / 100 ms max, 6 choppy);
  - bins < 6 changes the scene;
  - refine 32 makes up for low bins; at refine 8 she needs ~16 bins.

## Design v1 (agreed)
**Options** (registry entries appended at the END, frozen copy in `tests/options-registry.js`, spec-ui dvSelect + refresh line, `p.look` projection
in drive-anim.js, cache-keys both recipes, docs regen; follow how `haloFarStagger` was added, commits 919946e..593b735):
- `haloTaa`: `off | 2 | 3 | 4` (frames in the history), default off, ignoredWhen haloMoment = moment2.
- `haloTaaJitter`: `edges | grid | both`, default both, requires haloTaa on.
- Leave haloBlur alone (Anya can set it off herself).

**Per frame, JS (`drive-three-halo.js` build):**
- Frame counter f. Halton: grid offset `off = (h2(f) - .5, h3(f) - .5)` cells; edge scale `s = (2R)^((h5(f) - .5) / n)`. Edges are geometric:
  `haloEdgesOf`: e_k = 0.5 (2R)^(k/n), last = R. So scaling ALL edges (the last too) by s is a pure log shift, and the lookup undoes it by
  reading at d / s.
- Apply: edgesV *= s (after `haloEdgesFor(...)`, ~line 818); table pass cell centre `+ haloOffJ` (TMAIN uv line, which appears twice: TMAIN
  and the polarOf anchor; patch both, or polarOf's hrep throws). Uniform set in `occU`. Patterns proven in `taa2.js` / `taa3.js` PATCH tables.
- After the prefix pass into cumRt: copy cumRt into slot `f % N` of ONE history atlas texture (width N * cumRt.width; a texelFetch copy pass,
  NoBlending, like TADD). Per slot keep {s, off}.
- **Why one atlas:** the lookup programs are at 13 static samplers (the budget, see the HALO_M2 note at `drive-three-shaders.js:147`); phones
  allow 16. When on, `u.haloTex` = the atlas, so there's no new sampler.
- History reset (valid = 1) on: table size, bins, range, option flip, jump/scrub (reuse FS's key idea: farSt key + seq gap), haloOn off.
  Average over valid slots.

**Shader (`drive-three-shaders.js` haloScatterScr ~line 183), behind `#ifdef HALO_TAA`:**
- Loop k < haloTaaN (uniform int valid):
  - `p = gl_FragCoord.xy*haloUV*haloTab - 0.5 - haloTaaOff[k]`;
  - `dd = min(d / haloTaaS[k], haloSMax)`;
  - the reads add the slot's x offset (k * tab.x * bins);
  - the moment (alpha = glow-weighted depth sum, metres) is divided by haloTaaS[k];
  - acc += the same curve; return acc / valid.
- The define plumbing must reach EVERY program that embeds the lookup (ground, objects, touge pass/ribbon, table pre-pass). Copy the HALO_M2
  plumbing at `drive-three.js:92-117, 343-344`.
- OFF: no define, so the shader text is unchanged (test: byte-identical, like the HALO_M2 tests).

**Not in v1 (say so to Anya):**
- no reprojection: old slots are read at the current pixel, so near-car glow smears 1-3 frames;
- no anti-ghost clamp;
- moment2 ignored;
- polar / band tables single-frame.

Far stagger keeps working (TAA copies the finished cumRt).

**Tests:**
- registry / options / cabin-miata order pins, as with FS;
- `halo-look-projection`;
- a jsdom/node check that the shader text is byte-identical off;
- a GPU regress `tests/regress/TAA-halo.js`, modelled on `FS-far-stagger.js`:
  - off identical before and after on;
  - on, still pose: history fills to N, and the error vs a truth frame drops on the straight-2033m pose with 12 bins / r8;
  - reset on scrub;
  - moment2 ignored.
- Add it to the `tests/gate.js` MAP + solo list.
- Run BJ2 for the off path.

**Then:** push (ask), give Anya `https://raw.githack.com/An0nya/flux-sketchpad/<sha>/index.html`, and say what to look at:
- near-car smear;
- flicker of the lottery while driving at 12 bins / r8 with TAA 2-3;
- blur off + TAA.

## Other open items (parked, need Anya)
- Quality tiers: far stagger and refine (32 not 64; bins over refine in the city) feed them; Anya tunes all levels together later.
- Phone bench steps for refine 16/64 and bins 12/24: hand to the halo-perf session (`drive-bench.js` is theirs, bench v6).
- Blur-off grid-jitter rerun on the Mac (`taa3.js` + haloBlur 'off'): decides whether TAA can buy coarse cells.
- Older parked items:
  - cull-eps far-lamp option;
  - ambient fog glow (multiple scattering as a wide blur);
  - shift-only reprojection for bends;
  - old-phone bench warm-up fix (the halo-perf session's).
