/* drive.js — the driver's-eye view of a beam on the road (Spec mode → Result → Drive). Pure: no DOM, no tracing.
 *
 * What it computes: the LUMINANCE (cd/m²) the driver sees at every pixel, as a Float32 RGB image, from the beam's intensity
 * lookup I(H, V) (cd, from the judged far field) and a road scene. Tone mapping to a display is a separate step (tonemap).
 *
 * Model (single bounce, which is all a headlamp at night has):  for each lamp, a surface point P at distance r gets
 *   E⊥ = I(direction lamp→P) / r²        lux on a plane square to the beam
 *   E  = E⊥ · cosθi                      lux on the surface (θi from its normal)
 * and the driver sees
 *   diffuse   L = ρ/π · E
 *   glossy    L = E⊥ · D·F·G₁(NoL)·G₁(NoV) / (4·NoV)           GGX microfacet; the 1/NoL of the BRDF cancels E's cosθi
 *   retro     L = R · E⊥                                      R in cd/m²/lx: road markings (EN 1436 R_L), sign sheeting
 *                                                              and reflectors (R_A, the same units), eyeshine
 * Retroreflectors are NOT given an observation-angle falloff: R is taken as the value at the standard driver-and-headlamp
 * geometry, which is the geometry here. Material numbers are typical published values, not measurements of any road.
 * Optional ambient light (moon, dusk) lights diffuse surfaces only.
 *
 * Road frame (metres), as road.js: x ahead of the lamps, y LEFT of the own-lane centre, z up. The driver's eye is behind the
 * lamps, a little left of centre (right-hand traffic); left-hand traffic is this same picture mirrored (the caller flips it,
 * since the beam lookup is already mirrored).
 *
 * Thin features are anti-aliased analytically on the ground (a lane line far away is narrower than a pixel: its coverage of the
 * pixel's footprint is computed, laterally and — for dashes — along the road) and by 2×2 samples where objects are.            */
(function (root) {
  'use strict';
  const RF = root.RF || (root.RF = {});
  const D2R = Math.PI / 180, PI = Math.PI;

  // ---------------------------------------------------------------- materials
  // rho: diffuse reflectance (linear RGB) · gloss {a: GGX roughness α, F0} · retro: [r,g,b] in cd/m²/lx, or {rl: scale} = scale × the
  // markings' R_L the user set · emit: cd/m² (lit windows, lamp heads)
  // PAINT_WET_GLOSS: wet paint is rougher than wet asphalt (a binder with pigment, not a polished surface), so its sheen is lower and broader: GGX alpha 0.25 against asphalt's 0.09.
  const PAINT_WET_GLOSS = { a: 0.25, F0: 0.02 };
  // wet: the wet look of a material, applied by materials() at road wetness W (see wetMaterial). Its presence is what makes a material take the wet sheen (SHEEN_IDS).
  // streak: the material also takes the streak from our own beam and the street lamps (OWN_STREAK_IDS). Concrete has the reflection sheen only, as before.
  // POWERLINES: wire diffuse reflectance is a TUNING value, not measured. Owner idea: a smooth coated wire reflects more (the slider powerlineReflectance is the live value; this constant is the fallback, equal to its default 0.22).
  const POWERLINE_WIRE_RHO = 0.22;
  // MARKCOND (options markingCondition / markingWet, 11-30, Anya: a realistic marking model, worn and faded too). EN 1436 classes: white on asphalt beta (daylight
  // reflectance) B2..B5 = 0.30..0.60, dry R_L R2..R5 = 100..300 mcd/m2/lx; wet R_L (RW) 25..75. FHWA: 100 is the usual "still fine" level, 50 a proposed minimum.
  // rho: the paint's daylight contrast over dry asphalt kept (white 0.45 -> 0.35 worn, 0.25 faded); rl: the area-mean R_L kept (x0.5 = 100 worn, x0.2 = 40 faded
  // at the default 200). faded also loses paint in patches (markCover, mean MARK_FADE_MEAN); its paint keeps rl / mean so the area mean stays x0.2.
  // markingWet: R_L at full wetness kept: standard paint 0.2 (dry R4 200 -> about RW2 35-50), wet-reflective 0.6. Absent / 'off' = wetness leaves R_L alone (shipped).
  const MARK_COND = { worn: { rho: 0.25 / 0.35, rl: 0.5, fade: false }, faded: { rho: 0.15 / 0.35, rl: 0.2, fade: true } }, MARK_WET_KEEP = { standard: 0.2, reflective: 0.6 }, MARK_FADE_MEAN = 0.61;
  function markingTuneOf(look) { const c = MARK_COND[look && look.markingCondition], wk = MARK_WET_KEEP[look && look.markingWet]; if (!c && wk === undefined) return null; return { rho: c ? c.rho : 1, rl: c ? (c.fade ? c.rl / MARK_FADE_MEAN : c.rl) : 1, fade: !!(c && c.fade), wetKeep: wk === undefined ? 1 : wk }; }
  // the faded paint's coverage at road point (s along, off across): two octaves of value noise (cells 0.5 x 0.08 m and 0.15 x 0.03 m), paint where it is above ~0.45;
  // a pixel footprint longer than ~0.3 m (hl = its half-length) sees the mean instead. GLSL twin: markCover in drive-three-shaders.js (MARKFADE).
  const mfFr = (x) => x - Math.floor(x), mfH = (x, y) => { x = ((x % 1024) + 1024) % 1024; y = ((y % 1024) + 1024) % 1024; return mfFr(Math.sin(x * 127.1 + y * 311.7) * 43758.5453); };
  function mfN(x, y) { const i = Math.floor(x), j = Math.floor(y); let fx = x - i, fy = y - j; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const a = mfH(i, j), b = mfH(i + 1, j), c = mfH(i, j + 1), d = mfH(i + 1, j + 1), lo = a + (b - a) * fx; return lo + (c + (d - c) * fx - lo) * fy; }
  const mfSS = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  function markCover(s, off, hl) { const n = 0.65 * mfN(s / 0.5, off / 0.08) + 0.35 * mfN(s / 0.15 + 17, off / 0.03 + 17); return mfSS(0.38, 0.52, n) + (MARK_FADE_MEAN - mfSS(0.38, 0.52, n)) * mfSS(0.15, 0.6, hl); }
  // WETPATCH (option wetPatches, 11-30, Anya: a road with irregular reflectance). The water film is patchy (the Lagarde 2013 wet-surface recipe: a wetness map;
  // pooled water darkens the surface and smooths it toward a mirror, drained spots go back toward dry). At road point (s along, off across, lane width Lw):
  //   puddles: value noise (cells 3 x 1.6 m and 1 x 0.6 m) biased up in the wheel paths and toward the edges, above 0.675 = about 25 % of the road (my pick, Anya ok 11-30);
  //   ruts: two wheel paths per lane (lane centre +-0.85 m, 0.3 m wide) a little wetter; crown: drier at the centre line, wetter toward the edges.
  // Returns [local wetness Wl (0..1) at road wetness W, film roughness scale A (1 = as set, puddles 0.35)]. GLSL twin: wpField in drive-three-shaders.js.
  const WP_T = 0.675;
  const wetPatchMat = () => ({ dry: { rho: MAT_DEF.asphalt.rho, gloss: MAT_DEF.asphalt.gloss }, wet: { rho: MAT_DEF.asphalt.wet.rho, gloss: MAT_DEF.asphalt.wet.gloss } });   // the GPU's dry / wet asphalt ends
  function wetPatchAt(s, off, Lw, W, film) {
    const drain = Math.min(1, Math.abs(off - Lw / 2) / Lw); let d = 9; for (const c of [-0.85, 0.85, Lw - 0.85, Lw + 0.85]) d = Math.min(d, Math.abs(off - c)); const rut = Math.exp(-((d / 0.3) * (d / 0.3)));
    const q = 0.7 * mfN(s / 3, off / 1.6) + 0.3 * mfN(s + 31, off / 0.6 + 31) + 0.12 * rut + 0.08 * drain, P = film ? mfSS(film.t, film.t + 0.11, q) : mfSS(WP_T, WP_T + 0.06, q) * W;
    const damp = Math.min(1, W * (0.75 + 0.15 * drain + 0.15 * rut)); if (film) return [damp + (1 - damp) * P, 1 + (film.p - 1) * P, damp / W + (film.s / (W * film.k) - damp / W) * P];   // DAMPFILM: a puddle is standing water however damp the road; third value = its streak weight
    return [damp + (1 - damp) * P, 1 - 0.65 * P];
  }
  // WETRIPPLE (12-01, option wetRipple; Anya: horizontal ripples, an unevenly wet road). The film's depth varies along the road in bands that run across it
  // (value noise, cells RP_L long x 12 m and 5 m across, plus a finer octave), so a streak breaks into horizontal dashes that stay put on the road as it moves.
  // Returns [streak weight k, roughness scale r] at road point (s along, off across) with along-road pixel footprint hl and amount A (0..1):
  //   c in -1..1 (deeper +), each octave faded out once the footprint is longer than its cells (the mean, so no shimmer); k = 1 + A c (mean 1: the light
  //   moves between bands, the total stays), r = exp(-0.7 A c) (deeper water is smoother: shorter, sharper dashes). GLSL twin: wrSet in drive-three-shaders.js.
  // RIPSIZE (12-01, option wetRippleSize; Anya: make the size variable): S scales every cell (4 m = S 1, the first version). Finer bands fade out nearer (the footprint rule).
  // WOBBLE (12-01, option wetWobble; Anya: streak edges wobbling sideways): the film's surface tilts across the road by up to RW_T rad x B, varying along the road over RW_L x S m
  // (one octave, ~40 m across so a whole streak shifts together), so a streak's edges wander left and right. Returned as the tilt angle w (third value); GGX streaks only.
  const RP_L = [4, 1.2], RW_L = 3, RW_T = 0.03;
  function rippleAt(s, off, hl, A, S, B) {
    S = S || 1; const L0 = RP_L[0] * S, L1 = RP_L[1] * S, f0 = 1 - mfSS(0.3 * L0, L0, hl), f1 = 1 - mfSS(0.3 * L1, L1, hl);
    const c = Math.max(-1, Math.min(1, 3.3 * (0.6 * f0 * (mfN(s / L0 + 13, off / (12 * S) + 13) - 0.5) + 0.4 * f1 * (mfN(s / L1 + 71, off / (5 * S) + 71) - 0.5))));
    let w = 0; if (B > 0) { const W0 = RW_L * S, g = 1 - mfSS(0.3 * W0, W0, hl); w = B * RW_T * Math.max(-1, Math.min(1, 3.3 * g * (mfN(s / W0 + 37, off / 40 + 37) - 0.5))); }
    return [1 + (A || 0) * c, Math.exp(-0.7 * (A || 0) * c), w];
  }
  // WOBBLE: a wet lobe on a film tilted by w across the road (across = (ax, ay)): turn the light and view vectors so the tilted normal is +z.
  const tiltLobe = (fn, w, ax, ay) => (dx, dy, dz, vx, vy, vz) => { if (!w) return fn(dx, dy, dz, vx, vy, vz);
    const sn = Math.sin(w), cs = Math.cos(w), cd = dx * ax + dy * ay, cv = vx * ax + vy * ay, cd2 = cd * cs - dz * sn, cv2 = cv * cs - vz * sn;
    return fn(dx + (cd2 - cd) * ax, dy + (cd2 - cd) * ay, cd * sn + dz * cs, vx + (cv2 - cv) * ax, vy + (cv2 - cv) * ay, cv * sn + vz * cs); };
  const MAT_DEF = {
    'asphalt': { name: 'asphalt', rho: [0.10, 0.10, 0.10], gloss: { a: 0.5, F0: 0.04 }, wet: { rho: [0.05, 0.05, 0.05], gloss: { a: 0.09, F0: 0.02 } }, streak: true },
    'gravel': { name: 'gravel shoulder', rho: [0.22, 0.21, 0.19] },
    'grass': { name: 'grass', rho: [0.05, 0.09, 0.03] },
    'leaves': { name: 'forest floor', rho: [0.06, 0.05, 0.035] },
    'concrete': { name: 'pavement', rho: [0.30, 0.30, 0.29], gloss: { a: 0.6, F0: 0.04 }, wet: { rho: [0.2, 0.2, 0.19], gloss: { a: 0.15, F0: 0.02 } } },
    'white-paint': { name: 'white marking', rho: [0.45, 0.45, 0.45], retro: { rl: 1 }, wet: { gloss: PAINT_WET_GLOSS }, streak: true },
    'yellow-paint': { name: 'yellow marking', rho: [0.50, 0.38, 0.08], retro: { rl: 0.6, rgb: [1, 0.75, 0.1] }, wet: { gloss: PAINT_WET_GLOSS }, streak: true },
    'bark': { name: 'bark', rho: [0.08, 0.06, 0.045] },
    'foliage': { name: 'foliage', rho: [0.035, 0.065, 0.02] },
    'trunk-birch': { name: 'birch bark', rho: [0.45, 0.43, 0.38] },
    'fur': { name: 'deer fur', rho: [0.13, 0.095, 0.06] },
    'eyeshine': { name: 'eyeshine (retroreflecting eye)', rho: [0, 0, 0], retro: [900, 1500, 600] },
    'cloth-dark': { name: 'dark clothing', rho: [0.04, 0.04, 0.05] },
    'cloth-light': { name: 'light clothing', rho: [0.50, 0.50, 0.46] },
    'skin': { name: 'skin', rho: [0.30, 0.20, 0.15] },
    'hivis': { name: 'hi-vis fabric', rho: [0.55, 0.65, 0.05] },
    'hivis-tape': { name: 'retroreflective tape', rho: [0.5, 0.5, 0.5], retro: [330, 330, 330] },
    'sign-white': { name: 'sign (white sheeting)', rho: [0.5, 0.5, 0.5], retro: [250, 250, 250] },
    'sign-green': { name: 'sign (green sheeting)', rho: [0.05, 0.2, 0.1], retro: [20, 45, 30] },
    'sign-yellow': { name: 'sign (yellow sheeting)', rho: [0.5, 0.4, 0.05], retro: [170, 125, 8] },
    'sign-back': { name: 'sign back / post', rho: [0.2, 0.2, 0.2] },
    'reflector-white': { name: 'post reflector', rho: [0.4, 0.4, 0.4], retro: [600, 600, 600] },
    'reflector-red': { name: 'red reflector', rho: [0.1, 0.01, 0.01], retro: [200, 6, 6] },
    'rpm-white': { name: 'pavement marker (white)', rho: [0.4, 0.4, 0.4], retro: [80, 80, 80] },
    'rpm-yellow': { name: 'pavement marker (yellow)', rho: [0.5, 0.38, 0.08], retro: [70, 52, 3] },
    'wall': { name: 'building wall', rho: [0.22, 0.19, 0.16] },
    'wall-light': { name: 'light wall', rho: [0.45, 0.43, 0.40] },
    'win-dark': { name: 'dark window', rho: [0.03, 0.04, 0.05], gloss: { a: 0.08, F0: 0.04 } },
    'win-warm': { name: 'lit window', rho: [0.03, 0.04, 0.05], emit: [60, 42, 20] },
    'win-cool': { name: 'lit window (cool)', rho: [0.03, 0.04, 0.05], emit: [34, 42, 52] },
    'car-paint': { name: 'car body', rho: [0.06, 0.07, 0.09], gloss: { a: 0.12, F0: 0.05 } },
    'tyre': { name: 'tyre', rho: [0.03, 0.03, 0.03] },
    'plate': { name: 'number plate', rho: [0.5, 0.5, 0.45], retro: [90, 90, 80] },
    'lamp-head': { name: 'street lamp', rho: [0, 0, 0], emit: [9000, 6500, 3200] },
    'pole': { name: 'pole', rho: [0.12, 0.12, 0.12] },
    'sky': { name: 'sky', rho: [0, 0, 0] },
    // PED-CLOTHING-MODES palette (appended, so the ids of the materials above do not move). Linear-RGB rho: tuning values, not measured fabric.
    'cp-0': { name: 'clothing: charcoal', rho: [0.035, 0.035, 0.04] },
    'cp-1': { name: 'clothing: navy', rho: [0.012, 0.02, 0.06] },
    'cp-2': { name: 'clothing: olive', rho: [0.05, 0.06, 0.015] },
    'cp-3': { name: 'clothing: brown', rho: [0.06, 0.03, 0.014] },
    'cp-4': { name: 'clothing: grey', rho: [0.2, 0.2, 0.2] },
    'cp-5': { name: 'clothing: beige', rho: [0.5, 0.45, 0.33] },
    'cp-6': { name: 'clothing: brick red', rho: [0.2, 0.03, 0.03] },
    'cp-7': { name: 'clothing: sky blue', rho: [0.2, 0.3, 0.45] },
    // POWERLINES (opt-in): dark wire, diffuse reflectance is a TUNING value, not measured. Appended last so existing material ids do not move.
    'wire': { name: 'power wire', rho: [POWERLINE_WIRE_RHO, POWERLINE_WIRE_RHO, POWERLINE_WIRE_RHO] },
     // CREAK: appended, ids above do not move. Calm water: dark, low-rho, tight gloss (F0 0.06); wet = same (a creek is always wet).
    'water': { name: 'creek water', rho: [0.015, 0.04, 0.075], gloss: { a: 0.04, F0: 0.06 }, wet: { rho: [0.012, 0.03, 0.06], gloss: { a: 0.03, F0: 0.06 } } },
    // M1: appended last so the ids of every material above do not move (drive.js:91-92 keys ids off Object.keys order).
    'marker-amber': { name: 'amber side marker', rho: [0.5, 0.3, 0.02], retro: [40, 22, 2] },
    'marker-red': { name: 'red side marker', rho: [0.2, 0.01, 0.01], retro: [120, 5, 3] },
    // ROAD-SURFACES (Anya item 4, nemo/ROAD-SURFACES.md §7 RESOLVED set; appended so the ids above never move). Each carries s (surface smoothness, §2); absent s = today's implicit behaviour, so roadSurfaces OFF stays byte-identical.
    'asphalt-fresh': { name: 'fresh asphalt', rho: [0.09, 0.09, 0.09], gloss: { a: 0.50, F0: 0.02 }, wet: { rho: [0.045, 0.045, 0.045], gloss: { a: 0.09, F0: 0.02 } }, streak: true, s: 0.35 },
    'asphalt-old': { name: 'old asphalt', rho: [0.13, 0.13, 0.13], gloss: { a: 0.55, F0: 0.02 }, wet: { rho: [0.07, 0.07, 0.07], gloss: { a: 0.12, F0: 0.02 } }, streak: true, s: 0.22 },
    'concrete-road': { name: 'concrete road', rho: [0.27, 0.27, 0.26], gloss: { a: 0.60, F0: 0.02 }, wet: { rho: [0.19, 0.19, 0.18], gloss: { a: 0.15, F0: 0.02 } }, streak: true, s: 0.30 },
    'tar-snake': { name: 'tar crack seal', rho: [0.05, 0.05, 0.05], gloss: { a: 0.30, F0: 0.02 }, wet: { rho: [0.03, 0.03, 0.03], gloss: { a: 0.06, F0: 0.02 } }, streak: true, s: 0.50 },
    // PROTOTYPE meshSigns (12-02): red sign sheeting for the EU warning-triangle border (mesh signs only). Appended so no id above moves. Tuning: about a fifth of white, as red sheeting runs in the tables.
    'sign-red': { name: 'sign (red sheeting)', rho: [0.30, 0.03, 0.03], retro: { rl: 275, rgb: [1, 0.1273, 0.1273] } },   // = [55, 7, 7] at the default R_L 200; scales with the marking R_L (Anya 12-02: signs fade with the markings)
    // meshSigns (12-02): the mesh signs' own yellow and white sheeting, on the marking R_L (Anya 12-02). At the default R_L 200 they equal
    // sign-yellow [170, 125, 8] and sign-white [250, 250, 250]; the traced signs keep those fixed rows, so the off path never moves. Appended.
    'msign-yellow': { name: 'mesh sign (yellow sheeting)', rho: [0.5, 0.4, 0.05], retro: { rl: 850, rgb: [1, 0.7353, 0.0471] } },
    'msign-white': { name: 'mesh sign (white sheeting)', rho: [0.5, 0.5, 0.5], retro: { rl: 1250, rgb: [1, 1, 1] } },
    // PROTOTYPE meshDelineators (12-02): delineator reflectors on the marking R_L, like the mesh signs. At the default R_L 200 this is reflector-white's fixed [600, 600, 600]. Appended.
    'mreflector-white': { name: 'mesh delineator reflector', rho: [0.4, 0.4, 0.4], retro: { rl: 3000, rgb: [1, 1, 1] } },
  };
  const MAT_KEYS = Object.keys(MAT_DEF), MAT_ID = {};
  MAT_KEYS.forEach((k, i) => { MAT_ID[k] = i; });
  // SB2: which materials take the wet sheen. Asphalt and concrete as before; the painted lines now too (their ids are 5 and 6; drive-three-shaders.js tests them by number).
  // SB2: which materials take the wet sheen (those with a wet look: asphalt, concrete, the painted lines), and which of them also take our own beam's streak.
  const SHEEN_IDS = MAT_KEYS.filter((k) => MAT_DEF[k].wet).map((k) => MAT_ID[k]);
  const OWN_STREAK_IDS = MAT_KEYS.filter((k) => MAT_DEF[k].streak).map((k) => MAT_ID[k]);
  // DAMPFILM (option roadFilm 'matte', 12-28, Anya: a damp road still reads as quite wet; away from puddles its reflections should be diffuse and the mirrored beam barely there).
  // A thin film follows the stones, so it scatters: below full wetness the road's own streaks are weaker (k) and rougher (r), and the mirror a light needs is only in the puddles.
  // t = how high the water noise must reach for a puddle (fewer on a damp road), p = a puddle's roughness over the film's, s = how much of a full mirror it is (a damp road's puddles are shallow, with stones showing through). TUNING values. null = off, dry or standing water: as before.
  function filmOf(look) { if (!look || look.roadFilm !== 'matte') return null; const W = wetnessOf(look), thin = 1 - mfSS(0.5, 1, W); if (!(W > 0) || !(thin > 0)) return null; const r = 1 + thin, dry = Math.min(1, (1 - W) / 0.7); return { k: 1 - 0.75 * thin, r, t: WP_T + 0.11 * dry, p: 0.6 / (r * wetRoughK(look)), s: 1 - 0.55 * dry }; }
  const filmK = (look) => { const f = filmOf(look); return f ? f.k : 1; }, wetSeen = (o) => (+o.wetness || 0) * filmK(o);
  // the wetness the mirrored beam goes by (its weight is the square): W^2 on a matte road, so W^4: 0.8 % damp, 13 % wet, all of it on standing water
  const bounceWetOf = (look) => { const W = wetnessOf(look); return filmOf(look) ? W * W : W; };
  // Road wetness W in 0..1: look.wetness when given, else the legacy boolean look.wet (true = 1, the old wet road).
  // Fog: look.visibility in metres; off = Infinity, null or 0. Koschmieder: extinction sigma = 3.912 / V per metre.
// §road-surfaces s2 CPU twin of the GLSL surfTex (same laws, JS hash); stock asphalt / no roadMat returns 1 (shipped weight)
const surfTexCPU = (s, off, mat) => {
  if (!mat || mat === 'asphalt') return 1;
  const h = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
  let f = 0.9 + 0.2 * h(Math.floor(s * 2.4) * 57.3 + Math.floor(off * 2.4) * 13.7);
  if (mat === 'concrete-road') { const j = (s / 5) % 1, d = Math.min(j, 1 - j) * 5; f *= 1 - 0.35 * (d < 0.05 ? 1 : d < 0.15 ? (0.15 - d) / 0.1 : 0); }   // concrete joints ~5 m
  if (mat === 'tar-snake') { const seed = h(Math.floor(s / 150) * 31.7), d = Math.abs(Math.sin(s * 0.021 + seed * 6.2831 + off * 0.045)); f *= 1 - 0.5 * (d < 0.05 ? 1 : d < 0.12 ? (0.12 - d) / 0.07 : 0); }   // tar snakes, per-tile seed
  if (mat === 'asphalt-old') { const n2 = h(Math.floor(s * 0.31) * 91.7 + Math.floor(off * 0.31) * 41.3); f *= 1 - 0.4 * Math.max(0, Math.min(1, (n2 - 0.72) / 0.18)); }   // old-asphalt cracks
  return f;
};
  // WX (option weather, 11-29): a weather type sets the air's extinction and its scattering phase together, replacing the bare
  // visibility list for every scatter path that reads sigmaOf / phaseOf (fog, own air beam, lamp cones; the oncoming halo keeps the legacy
  // phase until the APSF glow lands, so its forward peak is not counted twice). 'legacy' (default) = today: look.visibility and SCAT.
  // vis: metres (Koschmieder sigma = 3.912 / vis). g: forward lobe (Henyey-Greenstein). S: lidar ratio (sr) = extinction / backscatter;
  // the weak back lobe's weight is solved so the phase at 180 deg is 1 / S. ASSUMPTION (typical lidar values, to verify): water droplets
  // (fog, cloud) ~18 sr, continental haze ~50 sr; mist and rain sit between. Snow later.
  const WX_GBACK = -0.6;
  const WEATHER = {
    haze: { vis: 5000, g: 0.7, S: 50, label: 'haze' },
    'light-mist': { vis: 2000, g: 0.8, S: 30, label: 'light mist' },
    mist: { vis: 1000, g: 0.8, S: 25, label: 'mist' },
    fog: { vis: 300, g: 0.9, S: 18, label: 'fog' },
    'dense-fog': { vis: 100, g: 0.9, S: 18, label: 'dense fog' },
    rain: { vis: 3000, g: 0.95, S: 20, label: 'rain' },
  };
  for (const w of Object.values(WEATHER)) {
    const hb = (g) => (1 - g * g) / (4 * Math.PI * Math.pow(1 + g, 3));   // HG at 180 deg: 1 + g^2 + 2g = (1 + g)^2
    const fb = hb(w.g), bb = hb(WX_GBACK), wb = Math.min(0.5, Math.max(0, (1 / w.S - fb) / (bb - fb)));
    w.phase = { gFwd: w.g, gBack: WX_GBACK, wFwd: 1 - wb };
  }
  function weatherOf(look) { const k = look && look.weather; return k && k !== 'legacy' && WEATHER[k] ? WEATHER[k] : null; }
  function visOf(look) { const w = weatherOf(look); return w ? w.vis : look ? +look.visibility : NaN; }
  function sigmaOf(look) { const v = visOf(look); return v > 0 && v < Infinity ? 3.912 / v : 0; }
  // road-surfaces (Anya item 4, ROAD-SURFACES.md): per-surface smoothness s (spec §2); undefined s = today's implicit asphalt
  const SURF_S = { fresh: 0.35, old: 0.22, concrete: 0.30, 'tar-snake': 0.50 };
  function surfSOf(look) { return look && look.roadSurfaces === true && look.roadSurface ? SURF_S[look.roadSurface] : undefined; }
  function surfKOf(look) { const s = surfSOf(look); return s === undefined ? 1 : 0.4 + 0.6 * s; }   // k(s) = 0.4+0.6s (spec §1)
  function dryStreakFloorOf(look) { const s = surfSOf(look); return s === undefined ? 0.25 : 0.10 * s; }   // d0*s, d0=0.10 (spec §1, §7.2)
  // DRYGRAZE (12-01; Anya: dry streaks appear only at glancing angles from more distant sources, if the road is relatively new and smooth; they should scale with
  // the road surface, nearly invisible on most). Replaces the dryStreaks floor (wetness max 0.25 through the wet lobe). The dry road is its own lobe on the
  // OTHER lights' streaks (own headlamps already have the materials' dry gloss): isotropic GGX whose roughness falls with grazing, a = aD x sqrt(c), c = the
  // mean of the light and view cosines to the normal (bumps matter in proportion to height x cos theta: the Rayleigh criterion; masking hides the valleys at grazing,
  // so a rough road reads smooth only near the horizon). Weight kb x (1 - wetness) x the streak gain. Surface table [aD, kb]: smoother and more binder = lower aD, higher kb.
  // roadSurfaces off = 'stock'. dryLobeOf: null when off (dryStreaks unset / false, sheen off, or wetness 1).
  const DRY_AMIN = 0.1;   // a dry road never reads smoother than a wet film's along-road roughness (her setting 0.1): grazing smooths the bumps, it does not make a mirror
  // Third column s0: the light must graze too (weight exp(-(sin elevation / s0)^2) on the light's angle above the road): the eye always looks along the road, so
  // without this a high near lamp made a round spot. Only light arriving at a few degrees skims the polished tops of the aggregate past the bumps' shadows (INFERRED, tune by eye).
  const DRY_SURF = { stock: [0.5, 0.12, 0.06], fresh: [0.3, 0.35, 0.12], old: [0.6, 0.06, 0.04], concrete: [0.5, 0.08, 0.05], 'tar-snake': [0.2, 0.6, 0.2] };
  // DRYSOFT (option drySoft, 12-26, Anya: dry streaks should be more diffuse): the roughness times S, and a floor that follows the surface (0.4 x its own roughness x S, never under DRY_AMIN)
  // instead of one floor for all, which every far streak sat on. S = 1: as before.
  const drySoftOf = (look) => { const s = look ? +look.drySoft : 1; return s > 1 ? Math.min(s, 4) : 1; };
  const dryFloor = (aD, S) => (S > 1 ? Math.max(DRY_AMIN, 0.4 * aD * S) : DRY_AMIN);
  function dryLobeOf(look) {
    if (!look || look.dryStreaks !== true || !look.wetSheen) return null;
    const q = DRY_SURF[look.roadSurfaces === true && DRY_SURF[look.roadSurface] ? look.roadSurface : 'stock'], W = wetnessOf(look), S = drySoftOf(look);
    return W < 1 ? { a: q[0] * S, amin: dryFloor(q[0], S), kb: q[1], s0: q[2], W, k: q[1] * (1 - W) } : null;
  }
  function dryGGX(dx, dy, dz, vx, vy, vz, aD, s0, amin) {
    const rr = Math.hypot(dx, dy, dz), vr = Math.hypot(vx, vy, vz) || 1, c = 0.5 * (dz / rr + vz / vr); if (!(c > 0)) return 0;
    const a = Math.min(1, Math.max(amin || DRY_AMIN, aD * Math.sqrt(c))), q = (dz / rr) / (s0 || 0.06), g = Math.exp(-q * q); return g * wetGGX(dx, dy, dz, vx, vy, vz, a, a, false);
  }
  function wetnessOf(look) { if (look.wetness !== undefined) { const w = +look.wetness; return w > 0 ? Math.min(w, 1) : 0; } return look.wet ? 1 : 0; }
  const wetnessLevels = { dry: 0, damp: 0.3, wet: 0.6, standing: 1.0 };     // the four levels the road button cycles through; slider detents match (spec-ui, Anya §7: c=W² gives 0.09/0.36/1.0)
  // One material at road wetness W. W = 1 assigns the wet values exactly (the old wet look, byte for byte). 0 < W < 1 blends: rho linearly,
  // gloss alpha in log space, F0 linearly. A material with no dry gloss (paint) takes its wet gloss only at W = 1 with the sheen on; below that
  // its wetness shows only as the sheen weight (W, applied in render).
  function wetMaterial(dry, wd, W, sheen) {
    const out = Object.assign({}, dry);
    if (W >= 1) { if (wd.rho) out.rho = wd.rho; if (wd.gloss && (dry.gloss || sheen)) out.gloss = wd.gloss; return out; }
    if (wd.rho) out.rho = dry.rho.map((v, i) => v + (wd.rho[i] - v) * W);
    if (dry.gloss && wd.gloss) out.gloss = { a: Math.exp(Math.log(dry.gloss.a) + (Math.log(wd.gloss.a) - Math.log(dry.gloss.a)) * W), F0: dry.gloss.F0 + (wd.gloss.F0 - dry.gloss.F0) * W };
    return out;
  }
  // the table for one render: wet materials blend to their wet look at road wetness W; retro scales take the user's R_L
  function materials(look) {
    const W = wetnessOf(look), out = {};
    for (const k of MAT_KEYS) {
      const m = MAT_DEF[k], r = { rho: m.rho, gloss: m.gloss || null, emit: m.emit || null, retro: null, id: MAT_ID[k] };
      if (m.retro) { const rl = m.retro.rl !== undefined ? m.retro.rl * look.RL : 0, c = m.retro.rgb || [1, 1, 1]; r.retro = Array.isArray(m.retro) ? m.retro : [rl * c[0], rl * c[1], rl * c[2]]; }
      out[k] = r;
    }
    if (W > 0) for (const k of MAT_KEYS) if (MAT_DEF[k].wet) out[k] = wetMaterial(out[k], MAT_DEF[k].wet, W, !!look.wetSheen);
    { const mt = markingTuneOf(look); if (mt) for (const k of ['white-paint', 'yellow-paint']) { const a = MAT_DEF.asphalt.rho, q = mt.rl * (1 - (1 - mt.wetKeep) * W); out[k] = { ...out[k], rho: out[k].rho.map((v, i) => a[i] + (v - a[i]) * mt.rho), retro: out[k].retro.map((v) => v * q) }; } }   // MARKCOND
    if (RF.Era && look.signSheeting && look.signSheeting !== 'sheeting') { const q = RF.Era.SHEET[look.signSheeting] || 1; for (const k of RF.Era.SIGNS) out[k] = { ...out[k], retro: out[k].retro.map((v) => v * q) }; }   // ERAS
    if (RF.Era && look.signAge > 0 && look.signAge < 1) for (const k of RF.Era.SIGNS) out[k] = { ...out[k], retro: out[k].retro.map((v) => v * look.signAge) };   // the endless road's signs age with the road (RF.RoadPlan.signAge)
    // POWERLINES: the wire albedo is the option powerlineReflectance (registry). The constant is only the fallback for a look without it.
    if (out.wire) { const R = typeof look.powerlineReflectance === 'number' ? Math.min(0.60, Math.max(0.02, look.powerlineReflectance)) : POWERLINE_WIRE_RHO; out.wire = { ...out.wire, rho: [R, R, R] }; }   // frenchie 11-02 (qwen T10-F1 completion): clamp at consumption — state files bypass the slider display clamp (drive-anim.js:2614); registry range 0.02..0.60
    return out;
  }

  // ---------------------------------------------------------------- the beam as a lookup table
  // I(h, v) in degrees → cd, resampled once on a regular grid (bilinear lookups are ~100× cheaper than the kernel average)
  function lutFrom(I, o) {
    o = o || {}; const win = o.win || [-45, 45, -30, 15], step = o.step || 0.1, nh = Math.round((win[1] - win[0]) / step), nv = Math.round((win[3] - win[2]) / step), data = new Float32Array(nh * nv);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) { const c = I(win[0] + (i + 0.5) * step, win[2] + (j + 0.5) * step); data[j * nh + i] = c > 0 ? c : 0; }
    return { h0: win[0], v0: win[2], step, nh, nv, data };
  }
  function lutAt(L, h, v) {
    const fx = (h - L.h0) / L.step - 0.5, fy = (v - L.v0) / L.step - 0.5, i = Math.floor(fx), j = Math.floor(fy);
    if (i < 0 || j < 0 || i + 1 >= L.nh || j + 1 >= L.nv) return 0;
    const tx = fx - i, ty = fy - j, d = L.data, k = j * L.nh + i;
    return (d[k] * (1 - tx) + d[k + 1] * tx) * (1 - ty) + (d[k + L.nh] * (1 - tx) + d[k + L.nh + 1] * tx) * ty;
  }
  // High beam switch: our table + the generic high beam (Headlamp.generic(h, v, true)) sampled on the SAME grid. lutAt is linear
  // between grid points, so the sum equals own + high everywhere, not only at the nodes. Off returns the table itself (identity).
  // Generic high is a gaussian about the axis (0,0) in the table's own H/V coordinates; for conventions B and S that is an
  // approximation of the off-axis shape (the axis itself maps to (0,0) in all three). Cached per low table object.
  const highCache = new WeakMap();
  function withHigh(low, on) {
    if (!on || !low || !low.data) return low;
    let c = highCache.get(low); if (c) return c;
    const nh = low.nh, data = new Float32Array(low.data.length);
    for (let j = 0; j < low.nv; j++) for (let i = 0; i < nh; i++) { const k = j * nh + i; data[k] = low.data[k] + Headlamp.generic(low.h0 + (i + 0.5) * low.step, low.v0 + (j + 0.5) * low.step, true); }
    c = Object.assign({}, low, { data }); highCache.set(low, c); return c;
  }
  // direction (road frame, x ahead, y left) → [H, V] in a convention; the same as FarField.hvOf (tests/drive.js checks it)
  let HV0 = 0, HV1 = 0;
  function hvFast(dx, dy, dz, conv) {
    const L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, a = dx / L, b = -dy / L, c = dz / L;
    if (conv === 'B') { HV0 = Math.asin(Math.max(-1, Math.min(1, b))) / D2R; HV1 = Math.atan2(c, a) / D2R; }
    else if (conv === 'S') { if (a > 0) { HV0 = Math.atan(b / a) / D2R; HV1 = Math.atan(c / a) / D2R; } else { HV0 = HV1 = NaN; } }
    else { HV0 = Math.atan2(b, a) / D2R; HV1 = Math.asin(Math.max(-1, Math.min(1, c))) / D2R; }
  }

  // ---------------------------------------------------------------- road geometry on the ground
  // 1-D coverage of the interval [a - h, a + h] by [o0, o1] (the share of a pixel's footprint a stripe covers)
  const covLat = (a, h, o0, o1) => { const lo = Math.max(a - h, o0), hi = Math.min(a + h, o1); return hi > lo ? (hi - lo) / (2 * h) : 0; };
  // coverage of [s - h, s + h] by a periodic pattern (on for `on` of every `period`, from s0 to s1)
  function covLon(s, h, p) {
    if (!p) return 1;
    const a = Math.max(s - h, p.s0), b = Math.min(s + h, p.s1); if (!(b > a)) return 0;
    const F = (x) => { const u = x - p.s0, n = Math.floor(u / p.period); return n * p.on + Math.min(u - n * p.period, p.on); };
    return (F(b) - F(a)) / (2 * h);
  }
  // the usual lane markings for a road of lane width Lw (centre-line yellow in the US, white in the EU)
  function laneMarkings(Lw, o) {
    o = o || {}; const w = o.us ? 0.15 : 0.12, edge = o.us ? 0.1 : 0.15;
    const m = [
      { o0: -Lw / 2 - edge / 2 + 0.2, o1: -Lw / 2 + edge / 2 + 0.2, mat: 'white-paint', pat: null },            // right edge line, just inside the lane
      { o0: 1.5 * Lw - edge / 2 - 0.2, o1: 1.5 * Lw + edge / 2 - 0.2, mat: 'white-paint', pat: null },          // left edge line
    ];
    if (o.us && o.broken) m.push({ o0: Lw / 2 - 0.075, o1: Lw / 2 + 0.075, mat: 'yellow-paint', pat: { s0: -18, s1: 1e5, period: 12, on: 3 } });             // a passing zone: one broken yellow line (3 m line, 9 m gap; MUTCD's 10 ft / 30 ft)
    else if (o.us) m.push({ o0: Lw / 2 - 0.15, o1: Lw / 2 - 0.05, mat: 'yellow-paint', pat: null }, { o0: Lw / 2 + 0.05, o1: Lw / 2 + 0.15, mat: 'yellow-paint', pat: null });   // double solid yellow
    else m.push({ o0: Lw / 2 - w / 2, o1: Lw / 2 + w / 2, mat: 'white-paint', pat: { s0: -20, s1: 1e5, period: 12, on: 4 } });                                           // 4 m dash, 8 m gap
    return m;
  }

  // ---------------------------------------------------------------- primitives (vertical-axis shapes; everything stands on the ground)
  //   cyl  {x, y, r, z0, z1}                 vertical cylinder with a top cap
  //   ell  {x, y, z, rx, ry, rz}             ellipsoid
  //   box  {x, y, z0, z1, hx, hy, yaw}       box, rotated about the vertical axis
  //   disc {x, y, z, r, nx, ny, nz}          flat disc (sign face, reflector, eye); sub: true keeps it visible when smaller than a pixel
  // mat: a material key, or a function of the hit ({x, y, z, u, face}) returning one. u = distance along the face / around the shape.
  let NX = 0, NY = 0, NZ = 1, HU = 0, HF = 0, HSCALE = 1;
  function boundOf(ob) {
    if (ob.k === 'sdf') ob.bs = [ob.x, ob.y, ob.z, ob.r];
    else if (ob.k === 'cyl') { const hz = (ob.z1 - ob.z0) / 2; ob.bs = [ob.x, ob.y, (ob.z0 + ob.z1) / 2, Math.hypot(ob.r, hz)]; }
    else if (ob.k === 'ell') ob.bs = [ob.x, ob.y, ob.z, Math.max(ob.rx, ob.ry, ob.rz)];
    else if (ob.k === 'box') ob.bs = [ob.x, ob.y, (ob.z0 + ob.z1) / 2, Math.hypot(ob.hx, ob.hy, (ob.z1 - ob.z0) / 2)];
    else if (ob.k === 'disc') ob.bs = [ob.x, ob.y, ob.z, ob.r];
    else if (ob.k === 'cone') ob.bs = [ob.x, ob.y, ob.z, Math.hypot(Math.max(ob.ra, ob.rb), ob.hl)];
    if (ob.k === 'box') { ob.cy = Math.cos(ob.yaw || 0); ob.sy = Math.sin(ob.yaw || 0); }
    return ob;
  }
  // one slab of a box test (module state instead of a closure per call: this runs for every ray × object)
  let ST0 = 0, ST1 = 0, SFACE = -1;
  function slab(o, d, lo, hi, f) {
    if (Math.abs(d) < 1e-12) return o >= lo && o <= hi;
    let a = (lo - o) / d, b = (hi - o) / d, fa = f * 2, fb = f * 2 + 1; if (a > b) { const tt = a; a = b; b = tt; const tf = fa; fa = fb; fb = tf; }
    if (a > ST0) { ST0 = a; SFACE = fa; } if (b < ST1) ST1 = b; return ST0 <= ST1;
  }
  // nearest hit of a ray (o + t·d, d unit) with a primitive in (1e-4, tmax); sets NX/NY/NZ, HU, HF, HSCALE
  function hitObj(ob, ox, oy, oz, dx, dy, dz, tmax, delta) {
    HSCALE = 1; HF = 0;
    if (ob.k === 'sdf') { const h=RF.Drive.Models.trace(ob,ox,oy,oz,dx,dy,dz,tmax); if(Number.isFinite(h.t)){[NX,NY,NZ]=h.n;HU=h.id;}return h.t; }
    if (ob.k === 'cone') { const h=RF.Drive.Models.cone(ob,ox,oy,oz,dx,dy,dz,tmax);if(h.n)[NX,NY,NZ]=h.n;return h.t; }   // trees-road: natural trees (treeStyle)
    if (ob.k === 'cyl' && ob.axis) { const h=RF.Drive.Models.cylinder(ob,ox,oy,oz,dx,dy,dz,tmax);if(h.n)[NX,NY,NZ]=h.n;return h.t; }
    if (ob.k === 'cyl') {
      const px = ox - ob.x, py = oy - ob.y, a = dx * dx + dy * dy; let best = Infinity;
      if (a > 1e-12) {
        const b = 2 * (px * dx + py * dy), c = px * px + py * py - ob.r * ob.r, q = b * b - 4 * a * c;
        if (q >= 0) { const sq = Math.sqrt(q); for (let e = 0; e < 2; e++) { const t = e ? (-b + sq) / (2 * a) : (-b - sq) / (2 * a); if (t > 1e-4 && t < tmax) { const z = oz + t * dz; if (z >= ob.z0 && z <= ob.z1) { best = t; NX = (px + t * dx) / ob.r; NY = (py + t * dy) / ob.r; NZ = 0; HU = Math.atan2(NY, NX) * ob.r; break; } } } }
      }
      if (dz < 0 && oz > ob.z1) { const t = (ob.z1 - oz) / dz; if (t > 1e-4 && t < best && t < tmax) { const qx = px + t * dx, qy = py + t * dy; if (qx * qx + qy * qy <= ob.r * ob.r) { best = t; NX = 0; NY = 0; NZ = 1; HU = qx; HF = 4; } } }
      return best;
    }
    if (ob.k === 'ell') {
      const ix = 1 / ob.rx, iy = 1 / ob.ry, iz = 1 / ob.rz, px = (ox - ob.x) * ix, py = (oy - ob.y) * iy, pz = (oz - ob.z) * iz, qx = dx * ix, qy = dy * iy, qz = dz * iz;
      const a = qx * qx + qy * qy + qz * qz, b = 2 * (px * qx + py * qy + pz * qz), c = px * px + py * py + pz * pz - 1, q = b * b - 4 * a * c;
      if (q < 0) return Infinity;
      const t = (-b - Math.sqrt(q)) / (2 * a); if (!(t > 1e-4 && t < tmax)) return Infinity;
      const hx = (ox + t * dx - ob.x) * ix * ix, hy = (oy + t * dy - ob.y) * iy * iy, hz = (oz + t * dz - ob.z) * iz * iz, L = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
      NX = hx / L; NY = hy / L; NZ = hz / L; HU = Math.atan2(NY, NX) * ob.rx; return t;
    }
    if (ob.k === 'box') {
      const c = ob.cy, s = ob.sy, rx = ox - ob.x, ry = oy - ob.y, lx = c * rx + s * ry, ly = -s * rx + c * ry, ldx = c * dx + s * dy, ldy = -s * dx + c * dy;
      ST0 = 1e-4; ST1 = tmax; SFACE = -1;
      if (!slab(lx, ldx, -ob.hx, ob.hx, 0) || !slab(ly, ldy, -ob.hy, ob.hy, 1) || !slab(oz, dz, ob.z0, ob.z1, 2)) return Infinity;
      const t0 = ST0, face = SFACE;
      if (face < 0 || t0 >= tmax) return Infinity;
      let nx = 0, ny = 0, nz = 0, u = 0; const px = lx + t0 * ldx, py = ly + t0 * ldy;
      if (face === 0) { nx = -1; u = py; } else if (face === 1) { nx = 1; u = py; } else if (face === 2) { ny = -1; u = px; } else if (face === 3) { ny = 1; u = px; } else if (face === 4) { nz = -1; u = px; } else { nz = 1; u = px; }
      NX = c * nx - s * ny; NY = s * nx + c * ny; NZ = nz; HU = u; HF = face; return t0;
    }
    // disc
    const den = dx * ob.nx + dy * ob.ny + dz * ob.nz; if(ob.eyeFalloff && den>=0)return Infinity; if (Math.abs(den) < 1e-9) return Infinity;
    const t = ((ob.x - ox) * ob.nx + (ob.y - oy) * ob.ny + (ob.z - oz) * ob.nz) / den; if (!(t > 1e-4 && t < tmax)) return Infinity;
    const qx = ox + t * dx - ob.x, qy = oy + t * dy - ob.y, qz = oz + t * dz - ob.z, d2 = qx * qx + qy * qy + qz * qz;
    if (ob.sub) {
      // smaller than one sample's footprint p: spread its luminance over the nearby samples with a separable tent weight (the
      // weights over any lattice sum to 1), so the picture holds the same energy wherever the disc falls between pixels
      const p = t * delta;
      if (PI * ob.r * ob.r < p * p) {
        const ax = Math.abs(qy / p), az = Math.abs(qz / p); if (ax >= 1 || az >= 1) return Infinity;
        HSCALE = PI * ob.r * ob.r / (p * p) * (1 - ax) * (1 - az); NX = ob.nx; NY = ob.ny; NZ = ob.nz; HU = 0; return t;
      }
    }
    if (d2 > ob.r * ob.r) return Infinity;
    NX = ob.nx; NY = ob.ny; NZ = ob.nz; HU = Math.sqrt(d2); return t;
  }

  // ---------------------------------------------------------------- render
  /* o: { w, h, hfov (deg), eye [x,y,z], lamps [[x,y,z]…], lut, conv, lampRGB, arc (RF.Road.arc or null), lane (m), scene, look:
   *      { wet, RL (cd/m²/lx of white paint), ambient (lx) }, ss (samples per side where there are objects, default 2) }
   * → { w, h, rgb: Float32Array (cd/m², linear RGB), depth (m, Infinity = sky), mat (index into keys), keys }
   * layer: 'objects' (the animated view, drive-anim.js): trace only the pixels objects can touch, and no ground or sky. Each pixel is
   * then (r, g, b = the objects' luminance already weighted by their coverage, a = the share of the pixel they cover), so that
   * final = rgb + (1 − a) · ground. Pass rgba (Float32Array 4·w·h) to have them written there (only the touched tiles; the caller
   * clears) and get rows [y0, y1) back; without it the result has rgb + cov. Not set: the whole picture, as always.
   * tight: tile each object by the projected corners of its box, not its bounding sphere (fewer pixels traced; the picture is the same wherever an object is).
   * layer: 'frame' writes complete opaque RGBA rows for moving route tiles; tileRow also splits the ground/sky work.
   * pointLights [{x,y,z,cd,rgb}]: downward diffuse-only street lights; crossings [{s0,s1,o0,o1}]: side-road ground openings;
   * hazardMask: optional Uint8Array(w*h), nearest-hit gameHazard ID bits (any covered subsample); no RGB changes.
   * hazardBodyMask: same bits, excluding pixels with ANY eyeshine sample (body detection, not eye dots).
   * sampleTiles: optional Uint8Array(ceil(w/16)*ceil(h/16)); records/retains supersampled tiles for paired renders.
   * groundCache: optional persistent {}; caches static ground shading in bounded camera-distance bands (24 MiB).
   * Replace the lut/data object when changing its values (as the page does); camera/look changes invalidate automatically.
   * grain(s,off,halfFootprint): ground-only brightness factor. These are render options, not saved scene fields. */
  function render(o) {
    // Optional CPU attribution: hash pixels to avoid always sampling the same roadside columns.
    const prof = o.profile, started = prof ? performance.now() : 0;
    let timed = false, rays = 0, sampled = 0, groundTime = 0, wetTime = 0;
    const wt = wetTuneOf(o.look || {}), wetFn0 = o.look && o.look.wetModel === 'ggx' ? (wt ? (dx, dy, dz, vx, vy, vz) => wetGGX(dx, dy, dz, vx, vy, vz, wt.a, wt.b, wt.beck) : wetGGX) : wetLobe;
    // WETPATCH: wpK (local / road wetness) and wpA (film roughness scale) are set only while the road band is shaded; the streak law reads them through wetFn
    const film = filmOf(o.look), wpOn = !!(o.look && (o.look.wetPatches === true || film) && wetnessOf(o.look) > 0); let wpK = 1, wpA = 1;
    const wrAmt = o.look && +o.look.wetRipple > 0 && o.look.wetSheen ? Math.min(1, +o.look.wetRipple) : 0; let wrK = 1, wrA = 1;   // WETRIPPLE: set per ground point in ground()
    const wwAmt = o.look && +o.look.wetWobble > 0 && o.look.wetSheen && o.look.wetModel === 'ggx' ? Math.min(1, +o.look.wetWobble) : 0, wrS = o.look && +o.look.wetRippleSize > 0 ? +o.look.wetRippleSize / RP_L[0] : 1, wrOn = wrAmt > 0 || wwAmt > 0; let wwT = 0, wwX = 0, wwY = 1;   // RIPSIZE / WOBBLE
    const wetFn = wrOn ? (o.look.wetModel === 'ggx' ? (dx, dy, dz, vx, vy, vz) => wpK * wrK * tiltLobe((a1, a2, a3, a4, a5, a6) => wetGGX(a1, a2, a3, a4, a5, a6, (wt ? wt.a : 0.25) * wpA * wrA, (wt ? wt.b : 0.05) * wpA * wrA, wt ? wt.beck : false), wwT, wwX, wwY)(dx, dy, dz, vx, vy, vz) : (dx, dy, dz, vx, vy, vz) => wpK * wrK * wetLobe(dx, dy, dz, vx, vy, vz)) : !wpOn ? wetFn0 : o.look.wetModel === 'ggx' ? (dx, dy, dz, vx, vy, vz) => wpK * wetGGX(dx, dy, dz, vx, vy, vz, (wt ? wt.a : 0.25) * wpA, (wt ? wt.b : 0.05) * wpA, wt ? wt.beck : false) : (dx, dy, dz, vx, vy, vz) => wpK * wetLobe(dx, dy, dz, vx, vy, vz);   // look.wetModel: 'legacy' (default) or 'ggx'; WETTUNE: the tuned roughness / tail when set
    const lobe = prof ? (...args) => { if (!timed) return wetFn(...args); const t = performance.now(), v = wetFn(...args); wetTime += performance.now() - t; return v; } : wetFn;
    const w = o.w, h = o.h, tanH = Math.tan(o.hfov * D2R / 2), tanV = tanH * h / w, eye = o.eye, ex = eye[0], ey = eye[1], ez = eye[2];
    // RETROCONE (12-01, option retroStreakCone; Anya: cat's-eye streaks still show on a dry road): a retroreflector returns light in a narrow cone back toward the lamp
    // that lit it; its streak needs light sent down to the road point that mirrors it into the eye, ~2 deg off that cone at 50 m. The retro share of a source's light
    // (L.retro) is weighted by exp(-(angle / cone)^2), the angle between source -> road point and source -> our nearest-in-angle headlamp. Off = factor 1 (bytes).
    const rtCone = o.look && +o.look.retroStreakCone > 0 ? +o.look.retroStreakCone * Math.PI / 180 : 0, rtOn = rtCone > 0, rtW = o.look ? wetnessOf(o.look) : 0;
    const retroK = (L, px, py, pz) => { const qx = px - L.x, qy = py - L.y, qz = pz - L.z, ql = Math.hypot(qx, qy, qz) || 1; let best = 0;
      for (const Lp of o.lamps) for (let mi = 0; mi < 2; mi++) {   // mi 1: our lamp's mirror image in the water (z -> -z): lamp -> water -> reflector, then back the same way. Weight wetness x Fresnel there.
        const lz = mi ? -Lp[2] : Lp[2], ax = Lp[0] - L.x, ay = Lp[1] - L.y, az = lz - L.z, al = Math.hypot(ax, ay, az) || 1, an = Math.acos(Math.max(-1, Math.min(1, (ax * qx + ay * qy + az * qz) / (al * ql)))) / rtCone;
        const w = mi ? rtW * (0.02 + 0.98 * Math.pow(1 - Math.min(1, -az / al), 5)) : 1; best = Math.max(best, w * Math.exp(-an * an)); }
      return 1 - L.retro + L.retro * best; };
    const lamps = o.lamps, nl = lamps.length, lut = o.lut, conv = o.conv || 'A', lc = o.lampRGB || [1, 1, 1], A = o.arc || null, Lw = o.lane;
    const look = Object.assign({ wet: false, RL: 0.2, ambient: 0 }, o.look), M = Object.assign(materials(look), o.mats || {}), scene = o.scene || { objects: [], markings: [], verge: ['gravel', 1.5, 'grass'] };
    const markFade = !!(markingTuneOf(look) || {}).fade;   // MARKCOND faded: paint coverage mask on the markings
    const WP_DRY = { rho: MAT_DEF.asphalt.rho, gloss: MAT_DEF.asphalt.gloss, emit: null, retro: null, id: MAT_ID.asphalt };   // WETPATCH: dry asphalt, blended per point to its local wetness
    const objs = scene.objects || [], cross = scene.cross || null, marks = scene.markings || [], vg = scene.verge || ['gravel', 1.5, 'grass'], ssN = o.ss || 2;
    const fullLayer = o.layer === 'frame', objOnly = o.layer === 'objects', rgba = (objOnly || fullLayer) && o.rgba ? o.rgba : null, cov = objOnly && !rgba ? new Float32Array(w * h) : null;
    const rgb = rgba ? null : new Float32Array(w * h * 3), depth = objOnly ? null : new Float32Array(w * h).fill(Infinity), matBuf = objOnly ? null : new Uint8Array(w * h);
    const amb = look.ambient > 0 ? look.ambient : 0, skyL = amb * 0.012;
    const sig = sigmaOf(look), fogD = (dx, dy, dz) => (sig ? Math.exp(-sig * Math.sqrt(dx * dx + dy * dy + dz * dz)) : 1);   // illumination path: transmittance over a light-to-surface distance (1 when off)
    // in-scatter (look.scatter = steps; needs finite visibility): added after each view-path veil, weighted by the sample's k. Off = not called, nothing added.
    const scatN = sig && look.scatter > 0 ? Math.round(look.scatter) : 0;
    // SL1: the traffic halo (look.trafficHalo) is added at the same sample points, with the same jitter; haloK = 0 leaves the frame as it was.
    const haloK = haloN(o);
    const addScatter = (dx, dy, dz, sEnd, k, fx, fy) => { const jit = scatterJitter(Math.floor(fx), Math.floor(fy)), c = scatN ? inScatter(o, [dx, dy, dz], sEnd, jit, scatN) : [0, 0, 0], h = haloK ? trafficHalo([dx, dy, dz], sEnd, traffic, haloK, o, jit) : [0, 0, 0]; LR += k * (c[0] + h[0]); LG += k * (c[1] + h[1]); LB += k * (c[2] + h[2]); };
    // view path: the samples' radiance gathered since r0..b0 is seen through T = exp(-sig t); airlight fills the rest with the sky value at that direction (glow: T only)
    const veil = (t, rayDz, k, r0, g0, b0, glow) => { const T = Math.exp(-sig * t), A = glow ? 0 : skyL * (1 + 0.8 * Math.max(0, 1 - Math.abs(rayDz) * 8)) * (1 - T) * k; LR = r0 + T * (LR - r0) + A; LG = g0 + T * (LG - g0) + A; LB = b0 + T * (LB - b0) + A; };       // ambient lx on diffuse surfaces; a faint sky, ~0.01 cd/m² per lx
    const traffic = o.trafficBeams ? trafficSources(objs, eye, o) : [], otherBeam = traffic.length ? trafficBeam(o) : null, pitch = o.pitch || 0;
    const pointLights = o.pointLights || [], crossings = o.crossings || [], wetW = wetnessOf(look), wetEff = wetW, dryL = dryLobeOf(look), dryK = dryL ? dryL.k * wetGainOf(look) : 0, wetS = wetEff * wetGainOf(look) * filmK(look), sheen = (wetEff > 0 || !!dryL) && look.wetSheen,   /* DRYGRAZE: no floor; the dry lobe adds */ reflections = !sheen ? [] : look.streakOcclusion === true ? streakVisible(reflectionSources(objs, o).concat(pointLights), eye, objs) : reflectionSources(objs, o).concat(pointLights);   // STREAKOCC
    // LAMP-DIST (option lampRoad 'table'): the street-lamp pool is the shared distribution table, relative to its lower-hemisphere mean. Off: lampRoadOn is false and nothing below changes.
    const lampRoadOn = o.lampRoad === 'table' && !!(globalThis.RF && RF.LampDist), lampRoadF = (L, vx, vy, vz) => { const rr = Math.hypot(vx, vy, vz), g = Math.acos(Math.max(-1, Math.min(1, -vz / rr))) * 180 / PI; return RF.LampDist.roadFactorAt(o.lampClass || 'III', RF.LampDist.kindOfLamp(o.lampKind), g, RF.LampDist.phiOf(L.street, [vx, vy])); };
    const delta0 = 2 * tanH / w;                                              // radians per pixel
    // tiles of 16 px: which objects can touch them (by the bounding sphere's projection)
    const TS = 16, tw = Math.ceil(w / TS), th = Math.ceil(h / TS), tiles = new Array(tw * th).fill(null);
    // Camera-distance bands (16-pixel tiles): static beam-lit ground, independent of the route's moving materials.
    // Float64 retains the shader arithmetic; never cache grain, coverage, street lights or emitter reflections.
    const gc = traffic.length || pitch || o.yaw || o.cornerLeft || o.cornerRight ? null : o.groundCache;
    const cacheMats = gc && new Map(Object.keys(M).map((key, i) => [M[key], i]));
    if (gc) {
      const key = JSON.stringify([w, h, o.hfov, eye, lamps, conv, lc, look, o.mats, lut.h0, lut.v0, lut.step, lut.nh, lut.nv]);
      if (gc.key !== key || gc.lut !== lut || gc.data !== lut.data) { gc.key = key; gc.lut = lut; gc.data = lut.data; gc.bands = []; gc.bytes = 0; gc.builds = (gc.builds || 0) + 1; gc.hits = gc.misses = 0; }
    }
    const cacheHits = gc && gc.hits || 0, cacheMisses = gc && gc.misses || 0;
    let groundBand = null, groundSlot = 0, groundSlots = 0, groundShading = false;
    // front to back: near[i] = a lower bound of any hit distance on object i (its bounding sphere; 0 for the sub-pixel discs, whose tent spread can reach past the sphere). A tile lists its objects by near,
    // and a ray stops testing at the first one whose near is not below the best hit so far: the same nearest hit, fewer tests (o.sort === false: the original order, every object tested)
    const near = new Float32Array(objs.length), ord = new Int32Array(objs.length); objs.forEach((ob, idx) => { ord[idx] = idx; if (!ob.bs) boundOf(ob); });
    if (o.sort !== false) {
      objs.forEach((ob, idx) => {
        if (ob.k === 'disc' && ob.sub) return;
        let d;
        if (ob.k === 'box') { const rx = ex - ob.x, ry = ey - ob.y, lx = ob.cy * rx + ob.sy * ry, ly = -ob.sy * rx + ob.cy * ry; d = Math.hypot(Math.max(Math.abs(lx) - ob.hx, 0), Math.max(Math.abs(ly) - ob.hy, 0), Math.max(ob.z0 - ez, ez - ob.z1, 0)); }   // the distance from the eye to the box itself, not its bounding sphere (a long building has a huge sphere)
        else if (ob.k === 'cyl' && !ob.axis) d = Math.hypot(Math.max(Math.hypot(ex - ob.x, ey - ob.y) - ob.r, 0), Math.max(ob.z0 - ez, ez - ob.z1, 0));
        else d = Math.max(0, Math.hypot(ob.bs[0] - ex, ob.bs[1] - ey, ob.bs[2] - ez) - ob.bs[3]);
        near[idx] = Math.max(0, d * 0.999 - 1e-3);
      });
      ord.sort((a, b) => near[a] - near[b] || a - b);
    }
    for (let oi = 0; oi < ord.length; oi++) {
      const idx = ord[oi], ob = objs[idx];
      const qx = ob.bs[0] - ex, qy = ob.bs[1] - ey, qz = ob.bs[2] - ez, R = ob.bs[3], d = Math.hypot(qx, qy, qz);
      if (qx + R <= 0.05) continue;
      let x0 = 0, x1 = tw - 1, y0 = 0, y1 = th - 1;
      if (d > R * 1.001 && qx > 0.05) {
        const ux = (w / 2) * (1 + (-qy / qx) / tanH), vy = (h / 2) * (1 - (qz / qx) / tanV), rp = Math.tan(Math.asin(Math.min(1, R / d))) / tanH * w / 2 * 1.15 + 2;   // centre and a generous radius, px
        x0 = Math.max(0, Math.floor((ux - rp) / TS)); x1 = Math.min(tw - 1, Math.floor((ux + rp) / TS)); y0 = Math.max(0, Math.floor((vy - rp) / TS)); y1 = Math.min(th - 1, Math.floor((vy + rp) / TS));
      }
      if (o.tight) {        // the box around the object instead of its bounding sphere (a post close by is thin, its sphere fills the picture): the projected corners
        const b = ob.axis ? [ob.x-R,ob.x+R,ob.y-R,ob.y+R,ob.bs[2]-R,ob.bs[2]+R] : ob.k === 'cyl' ? [ob.x - ob.r, ob.x + ob.r, ob.y - ob.r, ob.y + ob.r, ob.z0, ob.z1] : ob.k === 'ell' ? [ob.x - ob.rx, ob.x + ob.rx, ob.y - ob.ry, ob.y + ob.ry, ob.z - ob.rz, ob.z + ob.rz]
          : ob.k === 'box' ? (() => { const R = Math.hypot(ob.hx, ob.hy); return [ob.x - R, ob.x + R, ob.y - R, ob.y + R, ob.z0, ob.z1]; })() : [ob.x - ob.r, ob.x + ob.r, ob.y - ob.r, ob.y + ob.r, ob.z - ob.r, ob.z + ob.r];
        let ux0 = Infinity, ux1 = -Infinity, vy0 = Infinity, vy1 = -Infinity, ok = true;
        for (let c = 0; c < 8 && ok; c++) {
          const cx = (c & 1 ? b[1] : b[0]) - ex, cy = (c & 2 ? b[3] : b[2]) - ey, cz = (c & 4 ? b[5] : b[4]) - ez; if (cx <= 0.05) { ok = false; break; }
          const ux = (w / 2) * (1 + (-cy / cx) / tanH), vy = (h / 2) * (1 - (cz / cx) / tanV); if (ux < ux0) ux0 = ux; if (ux > ux1) ux1 = ux; if (vy < vy0) vy0 = vy; if (vy > vy1) vy1 = vy;
        }
        if (ok) { x0 = Math.max(x0, Math.floor((ux0 - 2) / TS)); x1 = Math.min(x1, Math.floor((ux1 + 2) / TS)); y0 = Math.max(y0, Math.floor((vy0 - 2) / TS)); y1 = Math.min(y1, Math.floor((vy1 + 2) / TS)); }
      }
      for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) (tiles[ty * tw + tx] || (tiles[ty * tw + tx] = [])).push(idx);
    }
    // ---- shading
    let LR = 0, LG = 0, LB = 0;
    // a direction outside the beam table's window has I = 0 (lutAt): with the table's window in hand (A convention) most of a scene is rejected without the two trig calls of hvFast. Never rejects inside the window.
    const lw = [lut.h0, lut.h0 + lut.nh * lut.step, lut.v0, lut.v0 + lut.nv * lut.step], preA = !pitch && !o.yaw && !o.cornerLeft && !o.cornerRight && conv === 'A' && lw[0] > -89 && lw[1] < 89 && lw[2] > -89 && lw[3] < 89;
    const sv0 = Math.sin(lw[2] * D2R) - 1e-9, sv1 = Math.sin(lw[3] * D2R) + 1e-9, th0 = Math.tan(lw[0] * D2R) * (1 + 1e-9) - 1e-12, th1 = Math.tan(lw[1] * D2R) * (1 + 1e-9) + 1e-12;
    // add a surface point's luminance, weighted: P = hit, n = unit normal (facing the eye), m = material, k = weight, v = unit vector to the eye
    function shade(px, py, pz, nx, ny, nz, m, k, vx, vy, vz, rscale, staticBuild, eyeFalloff) {
      if (groundBand && groundShading && !staticBuild) {
        const mi = cacheMats.get(m);
        let a = groundBand.get(mi);
        // Bounded per renderer/worker, even when dynamic job scheduling eventually visits every tile.
        if (!a && gc.bytes + 32 * groundSlots <= 24 * 1024 * 1024) { a = new Float64Array(4 * groundSlots); groundBand.set(mi, a); gc.bytes += a.byteLength; }
        if (a) {
          const q = 4 * groundSlot;
          if (!a[q + 3]) {
            const r0 = LR, g0 = LG, b0 = LB; LR = LG = LB = 0;
            shade(px, py, pz, nx, ny, nz, m, 1, vx, vy, vz, rscale, true);
            a[q] = LR; a[q + 1] = LG; a[q + 2] = LB; a[q + 3] = 1;
            LR = r0; LG = g0; LB = b0; gc.misses++;
          } else gc.hits++;
          let r = 0, g = 0, b = 0;
          for (const L of pointLights) {
            const dx = L.x - px, dy = L.y - py, dz = L.z - pz, r2 = dx * dx + dy * dy + dz * dz;
            if (dz <= 0 || r2 < 0.01) continue;
            const e0 = L.cd * Math.max(0, dx * nx + dy * ny + dz * nz) / (PI * r2 * Math.sqrt(r2)) * fogD(dx, dy, dz);
            const e = lampRoadOn && L.street ? e0 * lampRoadF(L, -dx, -dy, -dz) : e0;   // LAMP-DIST: the cached ground path (the road itself)
            r += m.rho[0] * L.rgb[0] * e; g += m.rho[1] * L.rgb[1] * e; b += m.rho[2] * L.rgb[2] * e;
          }
          if (sheen && SHEEN_IDS.includes(m.id)) for (const L of reflections) {
            const v = (dryL ? L.cd * (lobe(L.x - px, L.y - py, L.z - pz, vx, vy, vz) * wetS + dryK * dryGGX(L.x - px, L.y - py, L.z - pz, vx, vy, vz, dryL.a, dryL.s0, dryL.amin)) : L.cd * lobe(L.x - px, L.y - py, L.z - pz, vx, vy, vz) * wetS) * fogD(L.x - px, L.y - py, L.z - pz) * (rtOn && L.retro > 0 ? retroK(L, px, py, pz) : 1);   /* DRYGRAZE, RETROCONE */ r += v * L.rgb[0]; g += v * L.rgb[1]; b += v * L.rgb[2];
          }
          LR += k * (a[q] + r * lc[0]); LG += k * (a[q + 1] + g * lc[1]); LB += k * (a[q + 2] + b * lc[2]); return;
        }
      }
      let r = 0, g = 0, b = 0;
      const rho = m.rho, NoV = nx * vx + ny * vy + nz * vz;
      if (m.emit && NoV > 0) { const es = (rscale === undefined ? 1 : rscale) * (m.emitPow > 1 ? Math.pow(NoV, m.emitPow) : NoV); r += m.emit[0] * es; g += m.emit[1] * es; b += m.emit[2] * es; }   // a flat emitter is Lambertian, L·cosθ; lamps are directional: cos^n
      if (amb > 0 && nz > -0.9) { const e = amb * (0.5 + 0.5 * nz) / PI; r += rho[0] * e; g += rho[1] * e; b += rho[2] * e; }
      // Optional street lights: downward point sources, diffuse only, no shadows. Emitters alone do not light other surfaces.
      if (!staticBuild) for (const L of pointLights) {
        const dx = L.x - px, dy = L.y - py, dz = L.z - pz, r2 = dx * dx + dy * dy + dz * dz;
        if (dz <= 0 || r2 < 0.01) continue;
        const e0 = L.cd * Math.max(0, dx * nx + dy * ny + dz * nz) / (PI * r2 * Math.sqrt(r2)) * fogD(dx, dy, dz);
        const e = lampRoadOn && L.street ? e0 * lampRoadF(L, -dx, -dy, -dz) : e0;
        r += rho[0] * L.rgb[0] * e; g += rho[1] * L.rgb[1] * e; b += rho[2] * L.rgb[2] * e;
      }
      if (!staticBuild && sheen && nz === 1 && SHEEN_IDS.includes(m.id)) for (const L of reflections) {
        const a = (dryL ? L.cd * (lobe(L.x - px, L.y - py, L.z - pz, vx, vy, vz) * wetS + dryK * dryGGX(L.x - px, L.y - py, L.z - pz, vx, vy, vz, dryL.a, dryL.s0, dryL.amin)) : L.cd * lobe(L.x - px, L.y - py, L.z - pz, vx, vy, vz) * wetS) * fogD(L.x - px, L.y - py, L.z - pz) * (rtOn && L.retro > 0 ? retroK(L, px, py, pz) : 1);   /* DRYGRAZE, RETROCONE */ r += a * L.rgb[0]; g += a * L.rgb[1]; b += a * L.rgb[2];
      }
      for (const L of traffic) {
        const dx = px - L.x, dy = py - L.y, dz = pz - L.z, r2 = dx * dx + dy * dy + dz * dz;
        if (r2 < 0.01) continue; const noL = Math.max(0, -(dx * nx + dy * ny + dz * nz) / Math.sqrt(r2)); if (!noL) continue;
        const e = trafficAt(L, otherBeam, px, py, pz) / r2 * noL / PI * fogD(dx, dy, dz);
        const t = L.tint; r += rho[0] * e * (t ? t[0] : 1); g += rho[1] * e * (t ? t[1] : 1); b += rho[2] * e * 0.93 * (t ? t[2] : 1);
      }
      for (let i = 0; i < nl; i++) {
        const L = lamps[i], dx = px - L[0], dy = py - L[1], dz = pz - L[2], r2 = dx * dx + dy * dy + dz * dz, rr = Math.sqrt(r2), NoL = -(dx * nx + dy * ny + dz * nz) / rr;
        if (!(NoL > 0)) continue;
        if (preA) { const a = dx / rr, b = -dy / rr, c = dz / rr; if (c < sv0 || c > sv1 || a <= 0 || b > a * th1 || b < a * th0) continue; }
        const I = ownBeamAt(o, dx, dy, dz, L[1]) * fogD(dx, dy, dz); if (!(I > 0)) continue;
        if (sheen && nz === 1 && OWN_STREAK_IDS.includes(m.id)) { const a = I * lobe(-dx, -dy, -dz, vx, vy, vz) * wetS; r += a; g += a; b += a; }
        const Ep = I / r2;                                                    // E⊥, lux square to the beam
        const d = Ep * NoL / PI; r += rho[0] * d; g += rho[1] * d; b += rho[2] * d;
        if (m.gloss && NoV > 0) {
          const lx = -dx / rr, ly = -dy / rr, lz = -dz / rr; let hx = lx + vx, hy = ly + vy, hz = lz + vz; const hl = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1; hx /= hl; hy /= hl; hz /= hl;
          const NoH = nx * hx + ny * hy + nz * hz, VoH = vx * hx + vy * hy + vz * hz, a2 = m.gloss.a * m.gloss.a, den = NoH * NoH * (a2 - 1) + 1, D = a2 / (PI * den * den);
          const F = m.gloss.F0 + (1 - m.gloss.F0) * Math.pow(1 - Math.max(0, VoH), 5), kk = m.gloss.a / 2, G1 = (x) => x / (x * (1 - kk) + kk);
          const s = D * F * G1(NoL) * G1(NoV) / (4 * NoV) * Ep; r += s; g += s; b += s;
        }
        if (m.retro) { const q = Ep * (rscale === undefined ? 1 : rscale) * (eyeFalloff ? Math.pow(NoL,eyeFalloff) : 1); r += m.retro[0] * q; g += m.retro[1] * q; b += m.retro[2] * q; }
      }
      // frenchie (wetBounce, 4-O ext B): the own lamps mirrored in the road plane also paint surfaces (the road itself is skipped by NoL<=0 — the mirror is under it)
      const wb = o.look && o.look.wetBounce ? wetnessOf(o.look) : 0, wbp2 = wbPlanesOf(o);   // wetnessOf (review): reads wetness consistently with dryStreaks; frenchie (crest Ladder A): wbp2 for the plane-mirror variant
      if (wb > 0) for (let i = 0; i < nl; i++) {
        const L = lamps[i], M = wbp2 ? wbp2[i].m : [L[0], L[1], -L[2]], dx = px - M[0], dy = py - M[1], dz = pz - M[2], r2 = dx * dx + dy * dy + dz * dz; if (!(r2 > 0)) continue;
        const rr = Math.sqrt(r2), NoL = -(dx * nx + dy * ny + dz * nz) / rr;
        if (!(NoL > 0)) continue;
        const n2 = wbp2 ? wbp2[i].n : null, bz2 = n2 ? dx * n2[0] + dy * n2[1] + dz * n2[2] : dz, wf = wetBounceW(bz2, rr, wb, o.look); if (!(wf > 0)) continue;
        const b2 = n2 ? [dx - 2 * bz2 * n2[0], dy - 2 * bz2 * n2[1], dz - 2 * bz2 * n2[2]] : [dx, dy, -dz], I = ownBeamAt(o, b2[0], b2[1], b2[2], L[1]) * fogD(dx, dy, dz) * wf; if (!(I > 0)) continue;
        const d = I / r2 * NoL / PI; r += rho[0] * d; g += rho[1] * d; b += rho[2] * d;
      }
      LR += k * r * lc[0]; LG += k * g * lc[1]; LB += k * b * lc[2];
    }
    // the ground at P (distance t along the ray): road / verge, and the markings by coverage of the pixel's footprint
    let GM = 0;                                         // the material with the largest share of the last ground footprint (for the probe)
    function ground(px, py, t, sinB, vx, vy, vz, delta, kw) {
      let s = px, off = py, nx = 0, ny = 1; if (A) { const f = A.frame(px, py); s = f.s; off = f.off; nx = -f.t[1]; ny = f.t[0]; }
      const hw = Math.max(0.5 * t * delta, 1e-4), hl = hw / Math.max(sinB, 0.003);
      if (o.grain && off > -0.5 * Lw - vg[1] && off < 1.5 * Lw + vg[1]) kw *= o.grain(s, off, hl);
      if (wrOn) { const q = rippleAt(s, off, hl, wrAmt, wrS, wwAmt); wrK = q[0]; wrA = q[1]; wwT = q[2]; wwX = nx; wwY = ny; }   // WETRIPPLE: every wet surface at this ground point (road, markings, crossings)
      // the pixel's footprint on the ground is hw wide across the ray and hl long along it: its half-extent in the offset direction (a bend's far lines run across the view, where hl counts)
      const hh = Math.hypot(vx, vy) || 1, ho = Math.hypot(hw * (nx * -vy + ny * vx) / hh, hl * (nx * vx + ny * vy) / hh);
      let rest = 1, bestW = 0; const RM = M[o.roadMat] || M.asphalt, RID = MAT_ID[o.roadMat] || MAT_ID.asphalt; GM = RID;   // §road-surfaces: the road band's material comes from look.roadMat (default asphalt)
      for (let i = 0; i < marks.length; i++) {
        const mk = marks[i], c = covLat(off, ho, mk.o0, mk.o1); if (c <= 0) continue;
        if (mk.skip) { let cut = false; for (let q = 0; q < mk.skip.length; q++) if (s > mk.skip[q][0] && s < mk.skip[q][1]) { cut = true; break; } if (cut) continue; }
        let cl = c * covLon(s, hl, mk.pat); if (cl <= 0) continue;
        if (markFade && (mk.mat === 'white-paint' || mk.mat === 'yellow-paint')) { cl *= markCover(s, off, hl); if (cl <= 0) continue; }   // MARKCOND faded: bare asphalt where the paint is gone
        shade(px, py, 0, 0, 0, 1, M[mk.mat], cl * kw, vx, vy, vz); rest -= cl; if (cl > bestW) { bestW = cl; GM = M[mk.mat].id; }
      }
      if (rest <= 0) return;
      if (cross && s >= cross.s0 && s <= cross.s1) { shade(px, py, 0, 0, 0, 1, RM, rest * kw, vx, vy, vz); if (rest > bestW) GM = RID; return; }   // a cross street: pavement across every offset
      for (const c of crossings) {
        const cl = covLon(s, hl, { s0: c.s0, s1: c.s1, period: 1e9, on: c.s1 - c.s0 }) * covLat(off, ho, c.o0, c.o1);
        if (cl > 0) { shade(px, py, 0, 0, 0, 1, RM, cl * rest * kw, vx, vy, vz); rest *= 1 - cl; if (cl > bestW) { bestW = cl; GM = M.asphalt.id; } }
      }
      // the road, the two verge strips and what lies beyond them, each weighted by the share of the footprint it covers (no stair-steps along a long diagonal edge)
      const vw = vg[1] || 1.5, far = vg[2] || vg[0], INF = 1e9, e0 = -Lw / 2, e1 = 1.5 * Lw;
      const bands = [[(o.roadMat || 'asphalt'), e0, e1], [vg[0], e0 - vw, e0], [vg[0], e1, e1 + vw], [far, -INF, e0 - vw], [far, e1 + vw, INF]];   // §road-surfaces: the road band takes look.roadMat (default asphalt)
      let tot = 0; for (let i = 0; i < 5; i++) tot += covLat(off, ho, bands[i][1], bands[i][2]);
      for (let i = 0; i < 5; i++) { const c = covLat(off, ho, bands[i][1], bands[i][2]) / (tot || 1); if (c <= 0) continue; let w = c * rest * kw; if (i === 0 && o.roadMat && o.roadMat !== 'asphalt') w *= surfTexCPU(s, off, o.roadMat);   // §road-surfaces s2 CPU twin of the GLSL surfTex; stock asphalt keeps the shipped weight
        if (wpOn && i === 0 && !(o.roadMat && o.roadMat !== 'asphalt')) { const W = wetnessOf(look), q = wetPatchAt(s, off, Lw, W, film); wpK = film ? q[2] : q[0] / W; wpA = q[1]; shade(px, py, 0, 0, 0, 1, wetMaterial(WP_DRY, MAT_DEF.asphalt.wet, q[0], !!look.wetSheen), w, vx, vy, vz); wpK = 1; wpA = 1; } else   // WETPATCH
        shade(px, py, 0, 0, 0, 1, M[bands[i][0]], w, vx, vy, vz); if (c * rest > bestW) { bestW = c * rest; GM = M[bands[i][0]].id; } }
    }
    let sampleDepth = Infinity, sampleMat = MAT_ID.sky, covAcc = 0, hazardAcc = 0, eyeAcc = 0;
    // one ray through (fx, fy) in pixel units; adds weight k to the accumulators
    function sample(fx, fy, k, tileObjs, delta) {
      if (prof) { rays++; if (timed) sampled++; }
      const u = fx / w * 2 - 1, v = 1 - fy / h * 2; let dx = 1, dy = -u * tanH, dz = v * tanV; const il = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz); dx *= il; dy *= il; dz *= il;
      let tg = Infinity; if (dz < -1e-6) tg = -ez / dz;
      let tbest = tg, hit = -1, hnx = 0, hny = 0, hnz = 1, hu = 0, hf = 0, hs = 1;
      if (tileObjs) for (let q = 0; q < tileObjs.length; q++) {
        const oi = tileObjs[q]; if (near[oi] >= tbest) break;
        const ob = objs[oi], t = hitObj(ob, ex, ey, ez, dx, dy, dz, tbest * (1 + 1e-12), delta);             // (a hair past tbest: an exact tie with an earlier-listed object, e.g. a plate and its reflectors on one plane, goes to the earlier one, as in the original order)
        if (t < tbest || (t === tbest && oi < hit)) { tbest = t; hit = oi; hnx = NX; hny = NY; hnz = NZ; hu = HU; hf = HF; hs = HSCALE; }
      }
      if (hit >= 0) {
        const ob = objs[hit], px = ex + tbest * dx, py = ey + tbest * dy, pz = ez + tbest * dz;
        if ((o.hazardMask || o.hazardBodyMask) && ob.gameHazard) hazardAcc |= 1 << (ob.gameHazard - 1);
        if (hnx * dx + hny * dy + hnz * dz > 0) { hnx = -hnx; hny = -hny; hnz = -hnz; }
        const sdfKey=ob.k==='sdf'?MAT_KEYS[Math.round(hu)]:null;
        const key = sdfKey ? (sdfKey==='hivis' && ((pz>1 && pz<1.06)||(pz>1.26 && pz<1.32))?'hivis-tape':sdfKey) : typeof ob.mat === 'function' ? ob.mat({ x: px, y: py, z: pz, u: hu, face: hf }) : ob.mat;
        if (ob.gameHazard && key === 'eyeshine') eyeAcc |= 1 << (ob.gameHazard - 1);
        let m = M[key] || M.wall; if (ob.emit) m = ob.emitM && ob.emitBase === m ? ob.emitM : (ob.emitBase = m, ob.emitM = Object.assign({}, m, { emit: ob.emit, emitPow: ob.emitPow }));   // this object glows (a lamp: its own luminance); emitPow > 1 makes it directional (cos^n)
        const r0 = LR, g0 = LG, b0 = LB; shade(px, py, pz, hnx, hny, hnz, m, k, -dx, -dy, -dz, hs, false, ob.eyeFalloff); if (sig) veil(tbest, dz, k, r0, g0, b0, !!ob.glow); if ((scatN || haloK) && !ob.glow) addScatter(dx, dy, dz, tbest, k, fx, fy); if (!ob.glow) covAcc += k;                        // glow (a pavement marker): adds its light, does not hide the ground under it
        if (sampleDepth === Infinity) { sampleDepth = tbest; sampleMat = m.id; }
      } else if (objOnly) { /* the ground and the sky are the other layer's */ } else if (tg < Infinity && tg < 5000) {
        const tGround = timed ? performance.now() : 0;
        const r0 = LR, g0 = LG, b0 = LB;
        groundShading = true;
        ground(ex + tg * dx, ey + tg * dy, tg, -dz, -dx, -dy, -dz, delta, k);
        groundShading = false;
        if (sig) veil(tg, dz, k, r0, g0, b0, false);
        if (scatN || haloK) addScatter(dx, dy, dz, tg, k, fx, fy);
        if (timed) groundTime += performance.now() - tGround;
        if (sampleDepth === Infinity) { sampleDepth = tg; sampleMat = GM; }
      } else { const sl = skyL * (1 + 0.8 * Math.max(0, 1 - Math.abs(dz) * 8)); LR += k * sl; LG += k * sl; LB += k * sl; if (scatN || haloK) addScatter(dx, dy, dz, Infinity, k, fx, fy); }
    }
    const pixel = (x, y, tl) => {
      if (prof) { const q = y * w + x; timed = ((Math.imul(q ^ (q >>> 16), 0x45d9f3b) >>> 16) & 63) === 0; }
      const ti = Math.floor(y / TS) * tw + Math.floor(x / TS);
      if (o.sampleTiles && tl) o.sampleTiles[ti] = 1;
      const n = tl || (o.sampleTiles && o.sampleTiles[ti]) ? ssN : 1, k = 1 / (n * n), delta = delta0 / n;
      // Materials are rebuilt each render; key cached planes by their position in the material table.
      groundBand = null;
      if (gc && y >= h / 2 && !wpOn && !wrOn) {   // WETPATCH / WETRIPPLE: the per-point road material defeats the ground cache
        const bands = gc.bands[n] || (gc.bands[n] = []);
        groundBand = bands[ti] || (bands[ti] = new Map()); groundSlots = TS * TS * n * n;
        groundSlot = ((y % TS) * TS + x % TS) * n * n;
      }
      LR = LG = LB = 0; sampleDepth = Infinity; sampleMat = MAT_ID.sky; covAcc = 0; hazardAcc = 0; eyeAcc = 0;
      const slot0 = groundSlot;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { groundSlot = slot0 + j * n + i; sample(x + (i + 0.5) / n, y + (j + 0.5) / n, k, tl, delta); }
      const q = y * w + x;
      if (o.hazardMask) o.hazardMask[q] = hazardAcc;
      if (o.hazardBodyMask) o.hazardBodyMask[q] = hazardAcc & ~eyeAcc;
      if (rgba) { rgba[4 * q] = LR; rgba[4 * q + 1] = LG; rgba[4 * q + 2] = LB; rgba[4 * q + 3] = fullLayer ? 1 : covAcc; }
      else { rgb[3 * q] = LR; rgb[3 * q + 1] = LG; rgb[3 * q + 2] = LB; if (cov) cov[q] = covAcc; else { depth[q] = sampleDepth; matBuf[q] = sampleMat; } }
    };
    if (objOnly) { for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) { const tl = tiles[ty * tw + tx]; if (!tl || (o.tileRow && !o.tileRow(ty))) continue; for (let y = ty * TS, ye = Math.min(h, y + TS); y < ye; y++) for (let x = tx * TS, xe = Math.min(w, x + TS); x < xe; x++) pixel(x, y, tl); } }   // only the tiles an object can touch (o.tileRow(ty): only these tile rows, the workers' share)
    else for (let y = 0; y < h; y++) { if (o.tileRow && !o.tileRow((y / TS) | 0)) continue; for (let x = 0; x < w; x++) pixel(x, y, tiles[((y / TS) | 0) * tw + ((x / TS) | 0)]); }
    if (prof) {
      const total = performance.now() - started, factor = sampled ? rays / sampled : 0, ground = Math.min(total, groundTime * factor), wet = Math.min(ground, wetTime * factor);
      Object.assign(prof, { traceMs: total, objectMs: total - ground, groundMs: ground - wet, wetMs: wet, rays, sampledRays: sampled, cacheHits: gc ? gc.hits - cacheHits : 0, cacheMisses: gc ? gc.misses - cacheMisses : 0, attribution: 'sampled estimate; object includes ray/setup/residual; wet is lobe evaluation only' });
    }
    if (objOnly || fullLayer) { let y0 = th, y1 = -1; const trows = []; for (let ty = 0; ty < th; ty++) { let any = fullLayer; if (!o.tileRow || o.tileRow(ty)) { for (let tx = 0; !any && tx < tw; tx++) if (tiles[ty * tw + tx]) { any = true; break; } } else any = false; if (any) { trows.push(ty); if (ty < y0) y0 = ty; if (ty > y1) y1 = ty; } } return { w, h, rgb, cov, rgba, rows: y1 < 0 ? [0, 0] : [y0 * TS, Math.min(h, (y1 + 1) * TS)], trows, TS, hfov: o.hfov }; }
    return { w, h, rgb, depth, mat: matBuf, keys: MAT_KEYS, names: MAT_KEYS.map((k) => MAT_DEF[k].name), hfov: o.hfov };
  }
  const lumaOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // the pixel under (x, y): luminance (cd/m²), distance, material
  function probe(res, x, y) {
    x = Math.max(0, Math.min(res.w - 1, Math.floor(x))); y = Math.max(0, Math.min(res.h - 1, Math.floor(y)));
    const q = y * res.w + x, r = res.rgb[3 * q], g = res.rgb[3 * q + 1], b = res.rgb[3 * q + 2];
    return { L: lumaOf(r, g, b), rgb: [r, g, b], depth: res.depth[q], mat: res.names[res.mat[q]] };
  }

  // Reusable other-driver beam, independent of the scene/animation. Analytic sketch, NOT a certified lamp.
  // R112 class B, B50L (0.57U/3.43L) <=350 cd is a constraint, not an entire far field.
  // The right-side shoulder/hotspot and left-horizon spill are deliberately approximate (cd per lamp).
  // Seeded driving behaviour, not survey data: 5% forget, others dip at 150–400 m over 8 m of travel.
  function dipState(seed, id, distance) {
    let h = (seed | 0) ^ 0x6d2b79f5; for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    const R = RF.Drive.rng(h >>> 0), forgetful = R() < 0.05, at = 150 + 250 * R();
    const u = Math.max(0, Math.min(1, (distance - at) / 8 + 0.5));
    return { forgetful, at, high: forgetful ? 1 : u * u * (3 - 2 * u) };
  }
  // HB: the one place a car's high-beam fraction f is asked: eye glare, pass glare, road light and the halo all call this with the lamp-to-eye distance (m).
  const dipFraction = (seed, carId, dist) => dipState(seed === undefined ? 7 : seed, carId === undefined ? 'still' : carId, dist).high;
  // Auto high beam (AH). Camera-sensor style: what the sensor sees in the frame decides, a hold timer brings the high beam back.
  // Tuning values (not survey data): 400 m / 20 deg for oncoming headlamps, 200 m for preceding tail lamps in our lane or the next,
  // 30 km/h, 2 s hold before returning to high. The sensor and the step are pure, so the node test drives them directly.
  const AUTO = { onRange: 160, onCone: 20, preRange: 100, slowKmh: 30, hold: 1 };
  // Camera eye: always the fixed eye. The view angle changes the lens, not the position.
  const EYE = [-2.0, 0.37, 1.2];
  const eyeFor = () => EYE.slice();
  // What the camera sees. objects: the frame's opaque objects and lamps; eye: camera position; opts.occluders defaults to objects; opts.lane = lane width (m).
  // An oncoming car counts when a headlamp faces us within onRange and onCone of our heading, and is not hidden (occluded).
  // A preceding car counts when a tail lamp is within preRange, within the same cone, and within 1.5 lanes of our centreline, and is not hidden.
  function autoHighSense(objects, eye, opts) {
    const o = opts || {}, E = eye || [-2, 0.37, 1.2], occ = o.occluders || objects, lane = o.lane || 3.5;
    const sinCone = Math.sin((o.cone === undefined ? AUTO.onCone : o.cone) * Math.PI / 180), onRange = o.onRange || AUTO.onRange, preRange = o.preRange || AUTO.preRange;
    let oncoming = false, preceding = false;
    for (const ob of objects) {
      if (!(ob.headlamp || ob.taillamp) || (ob.headlamp ? oncoming : preceding)) continue;
      const dx = ob.x - E[0], dy = ob.y - E[1], dz = ob.z - E[2], d = Math.hypot(dx, dy, dz);
      if (!(dx > 0) || !(d > 0) || Math.hypot(dy, dz) > d * sinCone) continue;
      if (ob.headlamp) {
        if (d > onRange || !(-(dx * ob.nx + dy * ob.ny) > 0)) continue;     // a headlamp only shines at us when its face points our way
      } else {
        if (d > preRange || Math.abs(ob.y) > 1.5 * lane) continue;
      }
      if (occluded([ob.x, ob.y, ob.z], E, occ)) continue;
      if (o.blocked && o.blocked([ob.x, ob.y, ob.z])) continue;     // terrain between eye and lamp (pass only; flat scenes pass no hook)
      if (ob.headlamp) oncoming = true; else preceding = true;
    }
    return { oncoming, preceding };
  }
  // One sensor step. state = { high, timer, reason } (mutated and returned). inputs = { oncoming, preceding, urban, speedKmh }.
  // Any trigger dips at once. Back to high only after opts.hold seconds with no trigger (hold 0 = no hysteresis, the positive control).
  function autoHighStep(state, inputs, dt, opts) {
    const hold = opts && opts.hold !== undefined ? opts.hold : AUTO.hold, s = state, n = inputs || {};
    const why = n.oncoming ? 'oncoming' : n.preceding ? 'preceding' : n.urban ? 'urban' : n.speedKmh !== undefined && n.speedKmh < AUTO.slowKmh ? 'slow' : null;
    if (why) { s.high = false; s.timer = 0; s.reason = why; return s; }
    if (s.high) { s.reason = 'clear'; return s; }
    s.timer += Math.max(0, dt || 0);
    if (s.timer >= hold) { s.high = true; s.timer = 0; s.reason = 'clear'; } else s.reason = 'hold';
    return s;
  }
  // ELLCD (12-01; Anya: is the ellipse's light the beam toward us, or the light it throws down the road?): each headlamp's candela toward any point,
  // so the wet glare ellipse can weigh every road patch of the streak by the beam's own candela toward it (a low beam's cutoff sends far more onto the road than at the eye).
  const Headlamp = {
    generic(h, v, high) {
      if (high) return 30000 * Math.exp(-0.5 * ((h / 9) ** 2 + (v / 4) ** 2)) + 300;
      const cut = -0.35 + Math.min(1.4, Math.max(0, h) * 0.15), below = 1 / (1 + Math.exp(Math.max(-60, Math.min(60, (v - cut) / 0.12))));
      return 120 + 750 * Math.exp(-Math.max(0, v) / 0.3) + below * (1800 + 10000 * Math.exp(-0.5 * (((h - 3) / 7) ** 2 + ((v + 1) / 2.5) ** 2)));
    },
    cd(ob, o) {
      const eye = o.eye || [-2, 0.37, 1.2], dx = eye[0] - ob.x, dy = eye[1] - ob.y, dz = eye[2] - ob.z;
      const forward = dx * ob.nx + dy * ob.ny, left = -dx * ob.ny + dy * ob.nx;
      if (!(forward > 0)) return 0;
      hvFast(forward, left, dz, o.mode === 'symmetric' && o.lut && o.hasDesign !== false ? o.conv || 'A' : 'A'); const h = HV0, v = HV1;
      if (o.mode === 'manual') return Math.max(0, o.kcd === undefined ? 30 : o.kcd) * 500 * Math.pow(forward / Math.hypot(dx, dy, dz), 8);
      if (o.mode === 'high') return Headlamp.generic(h, v, true);
      if (o.mode === 'high-dip') { const P = Headlamp.dipParts(ob, o); return P.low + P.high; }
      return o.mode !== 'generic' && o.lut && o.lut.data && o.hasDesign !== false ? lutAt(o.lut, h, v) : Headlamp.generic(h, v, false);
    },
    // HB: the two halves of a high-then-dip lamp toward the eye: the car's low beam (its library pick when o.pickLow, else the generic low) times
    // (1 - f), and the generic high times f, f = dipFraction at the lamp-to-eye distance.
    dipParts(ob, o) {
      const eye = o.eye || [-2, 0.37, 1.2], dx = eye[0] - ob.x, dy = eye[1] - ob.y, dz = eye[2] - ob.z, forward = dx * ob.nx + dy * ob.ny, left = -dx * ob.ny + dy * ob.nx;
      if (!(forward > 0)) return { f: 0, low: 0, high: 0 };
      const f = dipFraction(o.seed, ob.traffic, Math.hypot(dx, dy, dz));
      hvFast(forward, left, dz, 'A'); const high = f * Headlamp.generic(HV0, HV1, true);
      if (!o.pickLow) return { f, low: (1 - f) * Headlamp.generic(HV0, HV1, false), high };
      hvFast(forward, left, dz, o.conv || 'A');
      return { f, low: (1 - f) * lutAt(o.lut, HV0, HV1), high };
    },
    apply(objects, o) {
      // Test table availability once per frame, never scan it per lamp.
      o = Object.assign({}, o); if (o.lut && !o.lut.data) o.lut = null; o.hasDesign = hasLight(o.lut);
      for (const ob of objects) if (ob.headlamp) {
        const cd = Headlamp.cd(ob, o), e = o.eye || [-2, 0.37, 1.2], dx = e[0] - ob.x, dy = e[1] - ob.y, dz = e[2] - ob.z;
        const cos = Math.max(1e-6, (dx * ob.nx + dy * ob.ny) / Math.hypot(dx, dy, dz));
        // Renderer applies one cosine to emitter luminance. Cancel it: cd is already toward the eye.
        let L = cd / (Math.PI * ob.r * ob.r * cos); ob.emit = [L, L, 0.93 * L]; ob.emitPow = 1; ob.eyeCd = cd;
        ob.beamCdAt = (P) => Headlamp.cd(ob, Object.assign({}, o, { eye: P }));   // ELLCD: a property, so copies of the car keep it (a WeakMap on the object did not survive the pass's copies)
        if (o.mode === 'high-dip' && o.tint && cd > 0) {   // HB: the car's colour tints its low half only, as the road-light split does
          const P = Headlamp.dipParts(ob, o);
          ob.emit = ob.emit.map((v, i) => v * (P.low * o.tint[i] + P.high * (o.highTint ? o.highTint[i] : 1)) / cd);
        }
      }
      return objects;
    }
  };
  // P2 budgets: eight nearest cars (two lamps each) within 150 m; bounded per-fragment work.
  const TRAFFIC_CARS = 8, TRAFFIC_RANGE = 150, SURFACE_SOURCES = 8, STUD_SOURCES = 8;
  // TL1 taper: a car's road light fades from full at 65% of the range to zero at the range (smoothstep), and
  // the nearest-N cap fades the same way: each car is weighted by how far it is inside the first excluded car's
  // distance dCut (smoothstep over TAPER_BAND m). Weights depend only on distances, and order statistics are
  // continuous, so swapping the Nth and (N+1)th car changes nothing. Excluded cars have weight exactly 0.
  const TAPER_START = 0.65, TAPER_BAND = 2;
  const smooth01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // p.lightRange (m) and p.lightCars (nearest cars) come from the drive options; defaults are the original 150 m / 8 cars.
  function trafficLimits(p) { return { range: p && p.lightRange > 0 ? p.lightRange : TRAFFIC_RANGE, cars: p && p.lightCars > 0 ? p.lightCars : TRAFFIC_CARS }; }
  let genericLow;
  // Does a beam table hold any light? Asked many times a frame (every car, lamp and reflector), and a designed low beam starts with thousands of zeros, so a scan from
  // the start cost 5 ms a frame with traffic (12-24). Remember where the light was found; look again only if that sample went dark or the table changed.
  const litAt = new WeakMap();
  function hasLight(lut) {
    const d = lut && lut.data; if (!d) return false;
    const i = litAt.get(d); if (i !== undefined && d[i] > 0) return true;
    for (let k = 0; k < d.length; k++) if (d[k] > 0) { if (typeof d === 'object') litAt.set(d, k); return true; }
    return false;
  }
  function trafficBeam(p) {
    const mode = p.src && p.src.traffic && p.src.traffic.onMode;
    // oncoming cars use OUR LOW table (p.lowLut), never the high-switched one: the high switch is ours alone
    const low = p.lowLut || p.lut;
    if (mode === 'symmetric' && hasLight(low)) return { lut: low, conv: p.conv || 'A' };
    if (!genericLow) genericLow = lutFrom((h, v) => Headlamp.generic(h, v, false), { win: [-90, 90, -90, 90], step: 0.25 });
    return { lut: genericLow, conv: 'A' };
  }
  // BT: one car's pick from a weighted pool, a pure function of (seed, car id), so a car keeps its beam for the whole run.
  // Ids ending in an ordinal ('oncoming:12') step a golden-ratio (Weyl) sequence: equal weights come out evenly spread over a
  // stream of cars, where independent hashes miss +-10% over 300 cars about half the time. Other ids use an FNV-1a hash.
  // Returns the pool index, or -1 when nothing can be picked (empty pool, or no positive weight).
  function weightedPick(seed, carId, pool, weights) {
    const n = pool ? pool.length : 0; if (!n) return -1;
    const wt = (i) => { const x = weights ? weights[i] : 1; return Number.isFinite(x) && x > 0 ? x : 0; };
    let total = 0; for (let i = 0; i < n; i++) total += wt(i); if (!(total > 0)) return -1;
    const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; };
    const id = String(carId), ord = /(\d+)$/.exec(id), off = fnv(String(seed)) / 4294967296;
    const u = ord ? (off + Number(ord[1]) * 0.6180339887498949) % 1 : fnv(String(seed) + ':' + id) / 4294967296;
    // each seed also deals the intervals to the pool in its own order: a seed that only shifts the phase would move few cars
    const deal = [...Array(n).keys()].map(i => [fnv(String(seed) + ':' + (pool[i] && pool[i].id !== undefined ? pool[i].id : i)), i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(e => e[1]);
    const target = u * total; let acc = 0;
    for (const i of deal) { acc += wt(i); if (target < acc && wt(i) > 0) return i; }
    for (let i = n - 1; i >= 0; i--) if (wt(i) > 0) return i;
    return -1;
  }
  // BT: a beam's colour as a tint with its peak channel at 1: chromaticity only, so the intensity stays in the beam's own table
  const unitTint = (rgb) => { const m = Math.max(...rgb); return m > 0 ? rgb.map(v => v / m) : [1, 1, 1]; };
  // BT: the library beam a car uses (its pool entry), or null for the built-in beam. Only symmetric traffic takes a pick:
  // the other modes light cars with the generic lamp, so the shuffle has nothing to change there.
  // BA5: the pool index of a car's beam (-1 for built-in). The GPU atlas uses this same index, so CPU and GPU agree on every car.
  function trafficPickIndexOf(p, carId) {
    const mode = p && p.src && p.src.traffic && p.src.traffic.onMode, pool = mode === 'high-dip' ? dipPoolOf(p) : p && p.trafficPool;   // HB: high-dip shuffles its low beams exactly as symmetric does
    if (!pool || (mode !== 'symmetric' && mode !== 'high-dip') || !pool.entries.length) return -1;
    return weightedPick(p.src.traffic.seed, carId, pool.entries, pool.weights);
  }
  // HB: oncoming high beams. In high-dip a car's lamp is its low beam (library pick, else the built-in low) blended with the built-in high by f (dipFraction).
  // Road light and the halo are linear in the beam and every source carries a weight, so the blend is two sources: the low half at w(1-f) and the high half at w f
  // (a half with weight 0 is dropped, so a car fully on one beam keeps one source). The two built-in tables are made on the atlas grid (256 cells over 180 degrees,
  // so the atlas resample is exact) and the CPU reads these same tables, so CPU and GPU see one beam. The atlas holds 16 beams: with more than 14 in the pool,
  // high-dip drops the shuffle and uses the built-in low (the same on CPU and GPU).
  const DIP_POOL_MAX = 14, DIP_STEP = 180 / 256;
  let dipTabs;
  function dipTables() {
    if (!dipTabs) { const mk = (high) => lutFrom((h, v) => Headlamp.generic(h, v, high), { win: [-90, 90, -90, 90], step: DIP_STEP }); dipTabs = { low: mk(false), high: mk(true) }; }
    return dipTabs;
  }
  const highDipOn = (p) => !!(p && p.src && p.src.traffic && p.src.traffic.onMode === 'high-dip');
  const dipPoolOf = (p) => { const pool = p && p.trafficPool; return pool && pool.entries && pool.entries.length && pool.entries.length <= DIP_POOL_MAX ? pool : null; };
  // The beams the GPU atlas packs for high-dip: the pool, then the built-in low (cars with no pick) and the built-in high. Slot numbers are the atlas indices.
  let dipAtlasMemo = null;
  function dipAtlasPool(p) {
    const pool = dipPoolOf(p), T = dipTables(), n = pool ? pool.entries.length : 0, tt = (p && p.trafficTint) || [1, 1, 1];
    if (dipAtlasMemo && dipAtlasMemo.src === pool && dipAtlasMemo.tt === String(tt) && dipAtlasMemo.pool.entries[n] && dipAtlasMemo.pool.entries[n].lut === T.low) return dipAtlasMemo.pool;
    const out = { entries: (pool ? pool.entries : []).concat([{ id: 'dip-low', lut: T.low, conv: 'A', tint: tt }, { id: 'dip-high', lut: T.high, conv: 'A', tint: tt }]),
      weights: null, key: JSON.stringify(['dip', pool ? pool.key : null, pool ? pool.weights || null : null].concat(p && p.trafficTint ? [tt] : [])), lowSlot: n, highSlot: n + 1 };
    dipAtlasMemo = { src: pool, tt: String(tt), pool: out }; return out;
  }
  // The pool the GPU packs into its atlas for this frame, or null for the single table. symmetric: the shuffle pool when some car has a pick (as before); high-dip: always.
  function trafficAtlasPool(p, traffic) {
    if (highDipOn(p)) return traffic.length ? dipAtlasPool(p) : null;
    const pool = traffic.length ? p.trafficPool : null; return pool && pool.entries.length && traffic.some(q => q.beam) ? pool : null;
  }
  function dipSplit(q, w, isHead, p, eye) {
    const pk = trafficPickOf(p, q.car), T = dipTables(), A = dipAtlasPool(p), out = [], tt = p.trafficTint ? { tint: p.trafficTint } : {};
    const f = isHead ? dipFraction(p.src.traffic.seed, q.car, Math.hypot(q.x - eye[0], q.y - eye[1], q.z - eye[2])) : 0;
    if (f > 0) out.push(Object.assign({}, q, { w: w * f, beam: { lut: T.high, conv: 'A' }, idx: A.highSlot }, tt));   // the high half: no pick tint (cloned before the low half is written onto q)
    if (f < 1) out.unshift(Object.assign(q, { w: w * (1 - f), beam: pk ? { lut: pk.lut, conv: pk.conv } : { lut: T.low, conv: 'A' }, idx: pk ? trafficPickIndexOf(p, q.car) : A.lowSlot }, pk ? { tint: pk.tint } : tt));
    return out;
  }
  function trafficPickOf(p, carId) {
    const i = trafficPickIndexOf(p, carId);
    return i < 0 ? null : p.trafficPool.entries[i];
  }
  // extra fields on a traffic source: its own beam and colour tint. Empty for the built-in beam, so those sources are unchanged.
  const trafficBeamFields = (p, carId) => { const pk = trafficPickOf(p, carId); return pk ? { beam: { lut: pk.lut, conv: pk.conv }, tint: pk.tint } : p && p.trafficTint ? { tint: p.trafficTint } : {}; };   // 12-24, Anya: no beam of its own = our lamp's colour
  function trafficSources(objects, eye, p, A) {
    eye = eye || [-2, 0.37, 1.2]; const groups = new Map(), lim = trafficLimits(p);
    for (const ob of objects) if (ob.traffic !== undefined) { if (!groups.has(ob.traffic)) groups.set(ob.traffic, []); groups.get(ob.traffic).push(ob); }
    const cars = [];
    for (const [id, obs] of groups) {
      const heads = obs.filter(ob => ob.headlamp), tails = obs.filter(ob => ob.taillamp), lamps = heads.length ? heads : tails;
      if (!lamps.length) continue;
      const d = Math.hypot(lamps[0].x - eye[0], lamps[0].y - eye[1]); if (d >= lim.range) continue;
      const sources = lamps.slice(0, 2).map(ob => {
        if (heads.length) return { x: ob.x, y: ob.y, z: ob.z, nx: ob.nx, ny: ob.ny, car: id };
        // Preceding models have tails only. Infer front plane from the body's actual oriented boxes.
        const nx = -ob.nx, ny = -ob.ny; let front = ob.x * nx + ob.y * ny;
        for (const b of obs) if (b.k === 'box') { const c = Math.cos(b.yaw || 0), sn = Math.sin(b.yaw || 0); front = Math.max(front, b.x * nx + b.y * ny + b.hx * Math.abs(c * nx + sn * ny) + b.hy * Math.abs(-sn * nx + c * ny)); }
        const shift = front - ob.x * nx - ob.y * ny + 0.01;
        // TOUGE-ELEV A: on the pass the tail source takes the road height under it, as the heads do through lift(). Done here so the
        // halo and the direct beam (drive-three.js) read the same z. Flat road (no p.touge): 0.68, unchanged.
        const x = ob.x + nx * shift, y = ob.y + ny * shift, rf = p && p.touge && A ? A.frame(x, y) : null;
        return { x, y, z: rf ? 0.68 + A.height(rf.s, rf.off) : 0.68, nx, ny, car: id };
      });
      cars.push({ d, sources, head: heads.length > 0 });
    }
    cars.sort((a, b) => a.d - b.d);
    const R = lim.range, dCut = cars.length > lim.cars ? cars[lim.cars].d : R;
    const hd = highDipOn(p);
    return cars.slice(0, lim.cars).flatMap(c => {
      const w = (1 - smooth01(TAPER_START * R, R, c.d)) * smooth01(0, TAPER_BAND, dCut - c.d);
      if (!(w > 0)) return [];
      return hd ? c.sources.flatMap(q => dipSplit(q, w, c.head, p, eye)) : c.sources.map(q => Object.assign(q, { w }, trafficBeamFields(p, q.car)));
    });
  }
  // Generic static lamps at the existing mounting points: 400 cd on the selected side, 55° outboard.
  // Angular Gaussian, 22° horizontal / 7° vertical sigma, aimed 6° down; no LUT allocation.
  function cornerAt(dx,dy,dz,left,right) {
    if ((!left && !right) || dx <= 0 || dz >= 0) return 0;
    const h = Math.atan2(dy,dx), v = Math.atan2(dz,Math.hypot(dx,dy)), rad = Math.PI/180;
    const vertical = Math.exp(-.5 * Math.pow((v+6*rad)/(7*rad),2));
    return 200 * vertical * ((left || 0)*Math.exp(-.5*Math.pow((h-55*rad)/(22*rad),2)) + (right || 0)*Math.exp(-.5*Math.pow((h+55*rad)/(22*rad),2)));
  }
  function ownBeamAt(p,dx,dy,dz,side) {
    const left = side === undefined ? p.cornerLeft : side >= 0 ? 2 * (p.cornerLeft || 0) : 0;
    const right = side === undefined ? p.cornerRight : side < 0 ? 2 * (p.cornerRight || 0) : 0;
    return beamAt(p.lut,p.conv || 'A',dx,dy,dz,p.pitch || 0,p.yaw || 0) + cornerAt(dx,dy,dz,left,right);
  }
  function beamAt(lut, conv, dx, dy, dz, pitch, yaw) {
    if (yaw) { const c = Math.cos(yaw), s = Math.sin(yaw), x = dx; dx = c * x + s * dy; dy = c * dy - s * x; }
    if (pitch) { const c = Math.cos(pitch), s = Math.sin(pitch), x = dx; dx = c * x + s * dz; dz = c * dz - s * x; }
    hvFast(dx, dy, dz, conv); return lutAt(lut, HV0, HV1);
  }
  function trafficAt(L, beam, px, py, pz) {
    const dx = px - L.x, dy = py - L.y, dz = pz - L.z, forward = dx * L.nx + dy * L.ny;
    const bm = L.beam || beam;   // BT: a car with its own beam uses it; otherwise the shared built-in beam
    return forward > 0 ? (L.w === undefined ? 1 : L.w) * beamAt(bm.lut, bm.conv, forward, -dx * L.ny + dy * L.nx, dz, 0) : 0;
  }
  // Integrate actual returned RGB luminance over face area (8x8 midpoint quadrature, an estimate).
  // cd = integral L(cd/m²) * cos(view) * dA(m²). Uses the same diffuse/retro/emit law as shade.
  // Reusing the eye-direction return in the wet lobe is approximate: no angular retro BRDF or occlusion.
  // STREAKHOLD (option glareReuse, 12-25): a sign's or reflector's returned light is summed over 64 points; with reuse on that sum is kept for up to 3 frames (spread over the frames),
  // its place is always this frame's, and its strength follows the distance in between. Close ones (the distance changed over 4 %) and new ones are summed at once.
  // Matched by shape and place: the scene is rebuilt every frame around the car, so a fixed sign has moved by the car's own step.
  const HOLD_EVERY = 3, HOLD_STEP = 0.04; let HOLD = null;
  function holdFrame(dist) {
    if (!HOLD || !(Math.abs(dist - HOLD.dist) < 4)) HOLD = { n: 0, ids: 0, next: new Map(), dist, kept: 0, summed: 0 };
    HOLD.prev = HOLD.next; HOLD.next = new Map(); HOLD.n++; HOLD.dist = dist; return HOLD;
  }
  function holdFind(H, ob, z, range) {
    const key = ob.cls + '|' + (typeof ob.mat === 'string' ? ob.mat : '') + '|' + z.toFixed(1) + '|' + (ob.k === 'box' ? ob.hy : ob.r); let old = null, bd = 2.5;
    for (const e of H.prev.get(key) || []) { if (e.used) continue; const d = Math.hypot(e.x - ob.x, e.y - ob.y); if (d < bd) { bd = d; old = e; } }
    if (old) old.used = true; const id = old ? old.id : H.ids++, hold = !!old && (H.n + id) % HOLD_EVERY !== 0 && Math.abs(range / old.range - 1) < HOLD_STEP;
    const e = { id, x: ob.x, y: ob.y, range: hold ? old.range : range, src: hold ? old.src : null, hold }; if (hold) H.kept++; else H.summed++;
    const list = H.next.get(key); if (list) list.push(e); else H.next.set(key, [e]); return e;
  }
  function surfaceSources(objects, p) {
    const H = p.holdAt === undefined ? null : holdFrame(p.holdAt);
    const sg = sigmaOf(p.look || {}), fg = (dx, dy, dz) => (sg ? Math.exp(-sg * Math.sqrt(dx * dx + dy * dy + dz * dz)) : 1);   // fog on the lamp-to-object path, as in render
    const eye = p.eye || [-2, 0.37, 1.2], M = materials(p.look || {}), sources = [], traffic = p.trafficBeams ? trafficSources(objects, eye, p) : [], beam = traffic.length ? trafficBeam(p) : null;
    for (const ob of objects) {
      // SB2: lane studs are tilted discs (8.5 degrees up, nz 0.148) and are admitted by their kind (cls 'rpm'), not by loosening the flatness test, so no other tilted disc gets in
      const stud = ob.cls === 'rpm';
      if (ob.headlamp || ob.taillamp || !['box', 'disc'].includes(ob.k) || (ob.k === 'disc' && Math.abs(ob.nz || 0) > 1e-6 && !stud)) continue;
      const z = ob.k === 'box' ? (ob.z0 + ob.z1) / 2 : ob.z, range = Math.hypot(ob.x - eye[0], ob.y - eye[1], z - eye[2]);
      const lr = trafficLimits(p).range; if (range >= lr || range < 0.1) continue; const fade = 1 - smooth01(TAPER_START * lr, lr, range);   // TL1: object range taper, same as the lamps
      const yaw = ob.yaw || 0, nx = ob.k === 'box' ? -Math.cos(yaw) : ob.nx, ny = ob.k === 'box' ? -Math.sin(yaw) : ob.ny, nz = ob.k === 'box' ? 0 : ob.nz;
      const view = Math.max(0, ((eye[0] - ob.x) * nx + (eye[1] - ob.y) * ny + (eye[2] - z) * nz) / range); if (!view) continue;
      const keyAt = (u, zz) => typeof ob.mat === 'function' ? ob.mat({ u, z: zz, face: 0 }) : ob.mat;
      if (![keyAt(0, z), keyAt(0, z + (ob.z1 - ob.z0 || 0) * 0.3)].some(k => M[k] && (M[k].retro || M[k].emit)) && !ob.emit) continue;
      const rgb = [0, 0, 0], rrgb = [0, 0, 0], box = ob.k === 'box', area = box ? 2 * ob.hy * (ob.z1 - ob.z0) : PI * ob.r * ob.r;   // RETROCONE: rrgb = the part our lamps' retroreflection returns
      // REFLOCC (12-01, Anya: delineator posts behind the guardrail still throw strong wet streaks): with blocked streaks on, a retroreflector's streak needs
      // the reflector seen from the eye and lit by our lamps, each tested from its face (5 cm ignore radius, not the 1.5 m that skips a lamp's own pole);
      // lamps whose path to the face is blocked add nothing. Street and traffic light on it are not tested (unchanged).
      const occOn = !!(p.look && p.look.streakOcclusion === true), face = [ob.x + (box ? nx * ob.hx : 0), ob.y + (box ? ny * ob.hx : 0), z];
      const held = H && holdFind(H, ob, z, range);   // STREAKHOLD
      if (held && held.hold) { const q = held.src; if (q) { const k = (held.range / range) ** 2; sources.push({ ...q, x: ob.x, y: ob.y, z, cd: q.cd * k, rank: q.rank * k * k, ...(q.face ? { face } : {}), ...(q.span ? { near: null } : {}) }); } continue; }
      if (occOn && (inBox(face, objects, ob) || (!box && occluded(face, eye, objects, 0.05)))) continue;   // inBox: a face sunk inside a box (the pass sets its post reflectors inside the rail) is hidden; occluded() sees no entry face from inside
      const lampLit = occOn && !box ? p.lamps.map((L) => !occluded(face, [L[0], L[1], L[2]], objects, 0.05)) : null;
      // SIGNSHARE (12-23, Anya: the chevrons' wet streaks flickered): a sign face is tested on a 4 x 4 grid, not one ray, so a bush or a rail post crossing it takes
      // the hidden part of its light, not all of it. Only the objects near the sign's rays are tested. Small round reflectors keep the one ray.
      const span = occOn && box ? { nx, ny, hy: ob.hy, hz: (ob.z1 - ob.z0) / 2 } : null, cells = span && spanCells(face, span);
      const near = cells && nearPath(face, eye, objects, Math.hypot(span.hy, span.hz) + 2.5);   // one search per sign: our lamps and the road mirror points are all within 2.5 m of the sign-to-eye line
      const seen = cells && cellsClear(cells, eye, near), lit = cells && p.lamps.map((L) => cellsClear(cells, [L[0], L[1], L[2]], near)); let full = 0;   // full: the light with nothing in the way, for the ranking only
      // lamps clearly behind the face's plane add exactly nothing to any of the 64 points: left out here once (1 mm margin for rounding). The sums below are unchanged.
      const fx = ob.x + (box ? nx * ob.hx : 0), fy = ob.y + (box ? ny * ob.hx : 0), front = (x, y, zz) => (x - fx) * nx + (y - fy) * ny + (zz - z) * nz > -1e-3, zLow = z - (box ? (ob.z1 - ob.z0) / 2 : ob.r);
      const points = (p.pointLights || []).filter(L => L.z > zLow && front(L.x, L.y, L.z)), cars = traffic.filter(L => front(L.x, L.y, L.z) && (fx - L.x) * L.nx + (fy - L.y) * L.ny > -(box ? ob.hy : ob.r) - 1e-3), lum = [0, 0, 0], hid = [0, 0, 0];
      for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
        const u = ((i + 0.5) / 8 * 2 - 1) * (box ? ob.hy : ob.r), v = ((j + 0.5) / 8 * 2 - 1) * (box ? (ob.z1 - ob.z0) / 2 : ob.r);
        if (!box && u * u + v * v > ob.r * ob.r) continue;
        const px = ob.x + (box ? nx * ob.hx : 0) - ny * u, py = ob.y + (box ? ny * ob.hx : 0) + nx * u, pz = z + v, m = M[keyAt(u, pz)] || M.wall;
        const em = ob.emit || m.emit; if (em) { const q = Math.pow(view, ob.emitPow || 1); for (let c = 0; c < 3; c++) lum[c] = em[c] * q; } else lum[0] = lum[1] = lum[2] = 0;
        hid[0] = hid[1] = hid[2] = 0;
        const diffuse = Math.max(0, p.look && p.look.ambient || 0) * (0.5 + 0.5 * nz) / PI;
        for (const L of points) { const dx = L.x - px, dy = L.y - py, dz = L.z - pz, r2 = dx * dx + dy * dy + dz * dz; if (dz > 0 && r2 > 0.01) { const cs = dx * nx + dy * ny + dz * nz; if (!(cs > 0)) continue; const e = L.cd * cs / (PI * r2 * Math.sqrt(r2)) * fg(dx, dy, dz); for (let c = 0; c < 3; c++) lum[c] += m.rho[c] * e * L.rgb[c]; } }
        for (const L of cars) { const dx = px - L.x, dy = py - L.y, dz = pz - L.z, r2 = dx * dx + dy * dy + dz * dz; if (r2 > 0.01) { const cs = -(dx * nx + dy * ny + dz * nz); if (!(cs > 0)) continue; const e = fade * trafficAt(L, beam, px, py, pz) * cs / (PI * r2 * Math.sqrt(r2)) * fg(dx, dy, dz); for (let c = 0; c < 3; c++) lum[c] += m.rho[c] * e * (c === 2 ? 0.93 : 1) * (L.tint ? L.tint[c] : 1); } }
        for (let c = 0; c < 3; c++) lum[c] += m.rho[c] * diffuse;
        for (let li = 0; li < p.lamps.length; li++) {
          const L = p.lamps[li]; if (lampLit && !lampLit[li]) continue;   // REFLOCC
          const dx = px - L[0], dy = py - L[1], dz = pz - L[2], r2 = dx * dx + dy * dy + dz * dz, noL = Math.max(0, -(dx * nx + dy * ny + dz * nz) / Math.sqrt(r2));
          if (!noL || r2 < 0.01) continue; const E = ownBeamAt(p, dx, dy, dz, L[1]) / r2 * fg(dx, dy, dz);
          if (lit && !lit[li][(j >> 1) * 4 + (i >> 1)]) { for (let c = 0; c < 3; c++) hid[c] += E * (m.rho[c] * noL / PI + (m.retro ? m.retro[c] : 0)); continue; }   // SIGNSHARE
          for (let c = 0; c < 3; c++) lum[c] += E * (m.rho[c] * noL / PI + (m.retro ? m.retro[c] : 0));
          if (m.retro && (!seen || seen[(j >> 1) * 4 + (i >> 1)])) for (let c = 0; c < 3; c++) rrgb[c] += E * m.retro[c] * view * ((box ? area : 4 * ob.r * ob.r) / 64);   // RETROCONE
        }
        const dA = (box ? area : 4 * ob.r * ob.r) / 64;
        if (seen) { full += (0.2126 * (lum[0] + hid[0]) + 0.7152 * (lum[1] + hid[1]) + 0.0722 * (lum[2] + hid[2])) * view * dA; if (!seen[(j >> 1) * 4 + (i >> 1)]) continue; }   // SIGNSHARE
        for (let c = 0; c < 3; c++) rgb[c] += lum[c] * view * dA;
      }
      const cd = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]; if (!(cd > 0) && !full) continue;
      sources.push(Object.assign({ x: ob.x, y: ob.y, z, cd, rgb: rgb.map(v => cd > 0 ? v / cd : 0), area, returnedLuminance: cd / (area * view), rank: (seen ? full : cd) / (range * range), stud, retro: cd > 0 ? Math.min(1, (0.2126 * rrgb[0] + 0.7152 * rrgb[1] + 0.0722 * rrgb[2]) / cd) : 0 }, occOn ? { face, minT: 0.05, ...(span ? { span, near } : {}) } : {}));   // REFLOCC: face + ignore radius for streakBlocked
      if (held) held.src = { ...sources[sources.length - 1] };
    }
    // The cap: the nearest SURFACE_SOURCES non-stud sources as before, plus the nearest STUD_SOURCES studs (studs are dense along the centre line, so they get their own budget and
    // cannot push the signs and reflectors out of the top 8). Both lists are by rank (cd / range^2). reflectionSources keeps the total under the 64-entry GPU array.
    const byRank = (a, b) => b.rank - a.rank;
    if (p.look && p.look.streakOcclusion === true) {   // SIGNSHARE: near the cut a streak fades to nothing (at the first dropped source's rank), so two signs trading the last place do not blink
      const all = sources.filter(q => !q.stud).sort(byRank), cut = all.length > SURFACE_SOURCES ? all[SURFACE_SOURCES].rank : 0, keep = all.slice(0, SURFACE_SOURCES);
      if (cut > 0) for (const q of keep) q.cd *= smooth01(cut, 2 * cut, q.rank);
      if (H) for (const q of keep) if (q.span && !q.near) q.near = nearPath(q.face, eye, objects, Math.hypot(q.span.hy, q.span.hz) + 2.5);   // STREAKHOLD: what may stand in the way is this frame's
      return keep.filter(q => q.cd > 0).concat(sources.filter(q => q.stud).sort(byRank).slice(0, STUD_SOURCES));
    }
    return sources.filter(q => !q.stud).sort(byRank).slice(0, SURFACE_SOURCES).concat(sources.filter(q => q.stud).sort(byRank).slice(0, STUD_SOURCES));
  }
  const GLARE = { off: 0, 'dry-low': 0.035, dry: 0.1, rain: 0.3 };
  function glareLevel(v) { if (v in GLARE) return v; return v == null || v === false || v === 0 || v === 'off' ? 'off' : 'rain'; }
  const glareStrength = (v) => typeof v === 'number' ? Math.max(0, v) : v === true ? 1 : GLARE[glareLevel(v)];
  // The OS Reduce Motion setting caps the level that is RENDERED at dry-low. The saved setting is untouched.
  const reducedMotion = () => { try { return !!(globalThis.matchMedia && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } };
  const capGlare = (v) => reducedMotion() && (glareLevel(v) === 'dry' || glareLevel(v) === 'rain') ? 'dry-low' : v;
  const brightCap = (v) => { const x = Math.max(0, v - 1); return 64 * x / (64 + x); };
  // CIE 146:2002, CIE equations for disability glare; Stiles–Holladay 10 E / theta².
  // 1 degree floor: the formula is not a model of the lamp core. No age/ocular-pigmentation correction or occlusion tracing.
  // Is the segment from P (a glare source's centre) to the eye blocked by an opaque object? Only hits at least minT metres from P count:
  // a lamp sits on its own car's face, so that body is hit within a few cm and is ignored. Emitters (headlamp/taillamp) and flat discs
  // (sign faces, eyes, reflectors) do not block. Hard test: a lamp is either fully visible or fully hidden (no partial coverage).
  // REFLOCC: is point P inside an opaque box (lamps and discs excluded, as in occluded)? A ray that starts inside a box has no entry face, so occluded() cannot see it.
  function inBox(P, occluders, self) {   // self: the sign's own box (its face lies exactly on it, so rounding put it in or out from frame to frame: the chevron streak flicker, 12-23)
    for (const ob of occluders) {
      if (ob === self || ob.k !== 'box' || ob.headlamp || ob.taillamp) continue;
      if (!ob.bs) boundOf(ob);
      const rx = P[0] - ob.x, ry = P[1] - ob.y, lx = ob.cy * rx + ob.sy * ry, ly = -ob.sy * rx + ob.cy * ry;
      if (Math.abs(lx) < ob.hx && Math.abs(ly) < ob.hy && P[2] > ob.z0 && P[2] < ob.z1) return true;
    }
    return false;
  }
  function occluded(P, eye, occluders, minT) {
    const lo = minT === undefined ? 0.3 : minT, ex0 = eye[0] - P[0], ey0 = eye[1] - P[1], ez0 = eye[2] - P[2], L = Math.hypot(ex0, ey0, ez0);
    if (!(L > lo)) return false;
    const dx = ex0 / L, dy = ey0 / L, dz = ez0 / L;
    for (const ob of occluders) {
      if (ob.headlamp || ob.taillamp || ob.k === 'disc') continue;
      if (!ob.bs) boundOf(ob);
      const [cx, cy, cz, R] = ob.bs, ux = cx - P[0], uy = cy - P[1], uz = cz - P[2];
      const s = Math.min(L, Math.max(0, ux * dx + uy * dy + uz * dz)), px = ux - s * dx, py = uy - s * dy, pz = uz - s * dz;
      if (px * px + py * py + pz * pz > R * R) continue;      // bounding sphere misses the segment
      const t = hitObj(ob, P[0], P[1], P[2], dx, dy, dz, L, 0);
      if (t >= lo && t < L) return true;
    }
    return false;
  }
  // occluders: the opaque objects of the same frame (default: objects themselves). A lamp hidden from the eye contributes nothing.
  // GLARE (Brief U: one path): every lamp that can glare goes through glareSources: headlamps, preceding cars' tail lamps, lit signal heads (emit set), and opts.lights
  // (street lamps, see lampEyeCd). Each is sized by its own candela toward the eye (E = cd cos / r^2) and carries its colour (sourceRGB).
  // Signal and tail emitters take their candela from the brightest emit channel (the channel that carries the intensity in the scene builders:
  // red for a tail, the lit colour's channel for a signal). That is a choice, not a photometric measurement. Headlamps keep emit[0].
  // Cap 32, brightest (by eye illuminance) first. (The former glareSources option, 'oncoming' = headlamps only, is gone.)
  function glareEmitter(ob) { return !!ob.headlamp || !!ob.taillamp || !!ob.markerLamp || (ob.cls === 'signal' && !!ob.emit); }   // §5-M: side markers join the veil (glareSources), not the halo table (heads/tails only)
  // Candela toward the eye from one street lamp: its cd, times the lamp-dist road factor I(gamma, phi) when the lamp has a street direction
  // (same factor as lampRoadF in drive-three-shaders.js and drive.js lampRoadF). gamma is measured from straight down, in the frame the lamp and eye share.
  function lampEyeCd(L, eye, opts) {
    const st = L.street || L.lampStreet;      // lampStreet: the pass's copy (drive-touge.js), kept off `street` so the pass renderer's lampRoad path is unchanged
    if (!st) return L.cd;
    const LD = globalThis.RF && RF.LampDist;
    if (!LD) throw new Error('lampEyeCd: RF.LampDist is not loaded');
    const vx = eye[0] - L.x, vy = eye[1] - L.y, vz = eye[2] - L.z, rr = Math.hypot(vx, vy, vz);
    const g = Math.acos(Math.max(-1, Math.min(1, -vz / rr))) * 180 / Math.PI;
    return L.cd * LD.roadFactorAt((opts && opts.lampClass) || 'III', LD.kindOfLamp(opts && opts.lampKind), g, LD.phiOf(st, [vx, vy]));
  }
  // A street lamp is visible from the eye unless an opaque object between them hides it (same test as a headlamp).
  // STREAKOCC (option streakOcclusion, 11-30): is the light path from a reflection source to its ideal mirror point on the road blocked? The mirror point is where
  // the line from the eye to the source's road-plane image (z -> -z) meets z = 0. Hits within 1.5 m of the source (its own lamp head, arm or car body) are ignored.
  // One ray per source, so a streak is kept or dropped whole. Flat ground only (on the pass ribbon the plane is approximate).
  function streakBlocked(L, eye, occ) {
    if (!(L.z > 0) || !(eye[2] > 0)) return false;
    const k = eye[2] / (eye[2] + L.z), P = [eye[0] + k * (L.x - eye[0]), eye[1] + k * (L.y - eye[1]), 0.02];
    return L.face ? occluded(L.face, P, occ, L.minT) || occluded(P, eye, occ) : occluded([L.x, L.y, L.z], P, occ, 1.5);   // REFLOCC: a retroreflector tests from its face, small radius, and the road -> eye leg too
  }
  // SIGNSHARE: the 4 x 4 cell centres of a sign face (row by row from the bottom), and which of them a point sees past the objects
  function spanCells(f, s) { const out = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const u = ((i + 0.5) / 2 - 1) * s.hy, v = ((j + 0.5) / 2 - 1) * s.hz; out.push([f[0] - s.ny * u, f[1] + s.nx * u, f[2] + v]); } return out; }
  const THIN_POST = 0.08;   // a post thinner than a headlamp (or a sign) cannot hide it: skipped in the sign tests, where one point per lamp would call it all or nothing
  function nearPath(a, b, occ, pad) {   // the objects whose bounding sphere comes within pad of the segment a -> b
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L2 = dx * dx + dy * dy + dz * dz || 1;
    return occ.filter((ob) => { if (ob.headlamp || ob.taillamp || ob.k === 'disc' || (ob.k === 'cyl' && ob.r < THIN_POST)) return false; if (!ob.bs) boundOf(ob); const [x, y, z, R] = ob.bs, ux = x - a[0], uy = y - a[1], uz = z - a[2], t = Math.min(1, Math.max(0, (ux * dx + uy * dy + uz * dz) / L2)), r = R + pad; return (ux - t * dx) ** 2 + (uy - t * dy) ** 2 + (uz - t * dz) ** 2 <= r * r; });
  }
  const cellsClear = (cells, to, near) => cells.map((q) => !near.length || !occluded(q, to, near, 0.05));
  // The share of a source's light that reaches its streak: 0 or 1 for a lamp or a small reflector (streakBlocked), in 16ths for a sign face, each cell with its own mirror point.
  function streakShare(L, eye, occ) {
    if (!L.span || !(L.z > 0) || !(eye[2] > 0)) return streakBlocked(L, eye, occ) ? 0 : 1;
    if (!L.near.length) return 1;
    const mir = (q) => { const k = eye[2] / (eye[2] + Math.max(0.05, q[2])); return [eye[0] + k * (q[0] - eye[0]), eye[1] + k * (q[1] - eye[1]), 0.02]; };
    let n = 0; for (const q of spanCells(L.face, L.span)) { const m = mir(q); if (!occluded(q, m, L.near, L.minT) && !occluded(m, eye, L.near)) n++; }
    return n / 16;
  }
  // the reflection sources with blocked streaks on: hidden ones dropped, partly hidden ones dimmed, the rest the same objects
  // STREAKLIMIT (option streakLimit, 12-26, Anya: streaks slow a busy city down): floor = the faintest streak drawn, as a share of display white; keep = how many sources may
  // throw one, strongest at the eye first. A source fades out as it nears the cut (full from 1.5 x the first one left out), so none pops. TUNING values.
  // CARBEAMLIMIT (option carBeamLimit, 12-26, Anya: light the buildings on a coarser scale or with levels of detail): floor = the faintest light from one car lamp worth adding to a
  // surface, as a share of display white (a dark pixel's first visible step is 3e-4); near..far = metres over which a car's two headlamps slide together into one (halves the work there).
  const CAR_BEAM = { floor: 1e-4, near: 35, far: 45 };
  function mergeFarPairs(list, eye) {
    const out = [], by = new Map();
    for (const q of list) { const k = q.car + ':' + (q.idx === undefined ? '' : q.idx); if (!by.has(k)) by.set(k, []); by.get(k).push(q); }
    for (const g of by.values()) {
      const m = (k) => g.reduce((s, q) => s + q[k], 0) / g.length, c = [m('x'), m('y'), m('z')], d = Math.hypot(c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]), t = Math.min(1, Math.max(0, (d - CAR_BEAM.near) / (CAR_BEAM.far - CAR_BEAM.near)));
      if (g.length !== 2 || t === 0) out.push(...g);
      else if (t === 1) out.push({ ...g[0], x: c[0], y: c[1], z: c[2], w: g[0].w + g[1].w });
      else for (const q of g) out.push({ ...q, x: q.x + t * (c[0] - q.x), y: q.y + t * (c[1] - q.y), z: q.z + t * (c[2] - q.z) });
    }
    return out;
  }
  const STREAK_LIMIT = { faint: { floor: 3e-4, keep: 64, glare: 32 }, fewer: { floor: 1e-3, keep: 24, glare: 10 }, fewest: { floor: 2e-3, keep: 12, glare: 5 } };
  const streakLimitOf = (look) => (look && STREAK_LIMIT[look.streakLimit]) || null;
  function streakPick(list, eye, lim) {
    if (!lim || list.length <= lim.keep) return list;
    const s = list.map((q, i) => ({ q, i, e: q.cd * Math.max(q.rgb[0], q.rgb[1], q.rgb[2]) / Math.max(1, (q.x - eye[0]) ** 2 + (q.y - eye[1]) ** 2 + (q.z - eye[2]) ** 2) })).sort((a, b) => b.e - a.e || a.i - b.i), cut = s[lim.keep].e;
    return s.slice(0, lim.keep).map(({ q, e }) => { const w = cut > 0 ? Math.min(1, 2 * (e / cut - 1)) : 1; return w === 1 ? q : w > 0 ? { ...q, cd: q.cd * w } : null; }).filter(Boolean);
  }
  // The glare off the road (wetVeilStreak) is a list of points, each drawn over the whole picture. Points under 1/500 of all the glare go, then the weakest beyond lim.glare, with the
  // same fade; the light of those left out is shared among those kept, so the eye adapts as before. Lamps seen directly are never touched.
  function glarePick(out, lim) {
    if (!lim) return out; const sum = (l) => l.reduce((s, q) => s + q[3], 0), road = out.filter((q) => q[7] > 0), least = sum(out) / 500, r = road.filter((q) => q[3] > least).sort((a, b) => b[3] - a[3]); if (!r.length) return out;
    const cut = r.length > lim.glare ? r[lim.glare][3] : 0, kept = r.slice(0, lim.glare).map((q) => { const w = cut > 0 ? Math.min(1, 2 * (q[3] / cut - 1)) : 1; const c = q.slice(); c[3] *= w; return c; }).filter((q) => q[3] > 0); if (!kept.length) return out;
    const k = sum(road) / sum(kept); for (const q of kept) q[3] *= k; return out.filter((q) => !(q[7] > 0)).concat(kept);
  }
  const streakVisible = (list, eye, occ) => list.map((q) => { const w = streakShare(q, eye, occ); return w === 1 ? q : w > 0 ? { ...q, cd: q.cd * w } : null; }).filter(Boolean);
  function lightVisible(L, eye, occ) { return !occluded([L.x, L.y, L.z], eye, occ); }
  // BRIEF-U colour: a source's emission colour, scaled so its brightest channel is 1 (the same convention that takes a source's candela from its brightest
  // channel, above). veil = E * rgb: a white source is [1, 1, 1] and gives exactly the old achromatic veil. Missing or all-zero emit: white.
  function sourceRGB(c) {
    if (!c || c.length < 3) return [1, 1, 1];
    const m = Math.max(+c[0] || 0, +c[1] || 0, +c[2] || 0);
    return m > 0 ? [Math.max(0, +c[0] || 0) / m, Math.max(0, +c[1] || 0) / m, Math.max(0, +c[2] || 0) / m] : [1, 1, 1];
  }
  // VEILSTREAK (option wetVeilStreak, 11-30, Anya: the wet glare sits in the wrong place and does not widen with brighter streaks): the wet-road glare
  // of one source, from the streak as drawn instead of one point at the ideal mirror image. A grid of eye rays (48 along the depression angle, from just
  // above the source's foot to 1 m ahead; 15 across, over the row's streak width: 3 x the across roughness x (sin view + sin light elevation)) meets z = 0; each
  // road point's streak radiance uses the shading's law (cd x wetGGX/wetLobe x wetness x gain, tuned roughness and tail; no fog, flat cd as the
  // shading without the lamp table). Radiance x solid angle x the cosine to the viewing axis = illuminance at the eye, summed into 6 glare points
  // (bands of depression angle) at their illuminance-weighted directions. Flat road plane (the pass ribbon is approximate, plan step 6).
  function streakGlare(x, y, z, cd, rgb, eye, opts, w, out) {
    const ez = eye[2], hx = x - eye[0], hy = y - eye[1], d = Math.hypot(hx, hy);
    if (!(d > 0) || !(z > 0) || !(ez > 0) || !(w > 0)) return;
    const ux = hx / d, uy = hy / d, ggx = opts.wetModel === 'ggx', wt = ggx ? wetTuneOf(opts) : null, b = wt ? wt.b : WET_GGX.acrossAlpha;
    const fn = !ggx ? wetLobe : wt ? (a1, a2, a3, a4, a5, a6) => wetGGX(a1, a2, a3, a4, a5, a6, wt.a, wt.b, wt.beck) : wetGGX;
    const NA = +opts.veilNA || 48, NB = +opts.veilNB || 15, BANDS = 6, d0 = Math.atan2(ez, d) * 0.98, d1 = Math.atan2(ez, 1), dd = (d1 - d0) / NA;
    if (!(d1 > d0)) return;
    const acc = Array.from({ length: BANDS }, () => [0, 0, 0, 0]);
    for (let i = 0; i < NA; i++) {
      const dl = d0 + (i + 0.5) * dd, cl = Math.cos(dl), sl = Math.sin(dl), t = ez / sl, band = acc[Math.min(BANDS - 1, Math.floor(i * BANDS / NA))];
      // the streak's half-width here: a normal tilted b across turns the reflected ray sideways by about 2b x (sin of the view's + the light's elevation), so 3 x that
      const tl = Math.max(1e-3, d - t * cl), W = Math.max(0.05 * D2R, 3 * b * (sl + z / Math.hypot(tl, z))), dp = 2 * W / NB;
      for (let j = 0; j < NB; j++) {
        const ph = -W + (j + 0.5) * dp, c = Math.cos(ph), s = Math.sin(ph), rx = (ux * c - uy * s) * cl, ry = (uy * c + ux * s) * cl, rz = -sl;
        if (!(rx > 0)) continue;
        const px = eye[0] + t * rx, py = eye[1] + t * ry, E = cd * fn(x - px, y - py, z, -rx, -ry, -rz) * w * cl * dd * dp * rx;
        if (E > 0) { band[0] += E; band[1] += E * rx; band[2] += E * ry; band[3] += E * rz; }
      }
    }
    // q[7] = the point's angular size: half its band's height (the glare shaders keep the veil flat inside it and draw no spikes: a stretch of streak has no core)
    const size = Math.max(D2R, 0.5 * (d1 - d0) / BANDS);
    for (const a of acc) if (a[0] > 0) { const n = Math.hypot(a[1], a[2], a[3]); out.push([a[1] / n, a[2] / n, a[3] / n, a[0], ...rgb, size]); }
  }
  // RIBBONGLARE (11-30, plan step 6a): streakGlare on the pass ribbon. ribbon.line gives, per depression angle of the flat law, the real road point under the
  // source's azimuth, its normal, offset and the road's lateral direction (car frame). A row is dropped when hidden behind nearer road (its depression is
  // below a nearer row's: a crest); an eye ray is dropped when it lands off the road band. Each kept row spans half-way to its kept neighbours in depression, is re-centred in azimuth on its best-aligned column
  // (bank and curve move the streak sideways), and its eye rays meet that point's tangent plane; the shading's law is evaluated in the plane's own frame
  // (normal = z). Integrand as streakGlare: radiance x solid angle x the cosine to the viewing axis.
  function streakGlareRibbon(x, y, z, cd, rgb, eye, opts, w, out, ribbon) {
    const ez = eye[2], hx = x - eye[0], hy = y - eye[1], d = Math.hypot(hx, hy);
    if (!(d > 0) || !(z > 0) || !(ez > 0) || !(w > 0)) return;
    const ggx = opts.wetModel === 'ggx', wt = ggx ? wetTuneOf(opts) : null, b = wt ? wt.b : WET_GGX.acrossAlpha;
    const fn = !ggx ? wetLobe : wt ? (a1, a2, a3, a4, a5, a6) => wetGGX(a1, a2, a3, a4, a5, a6, wt.a, wt.b, wt.beck) : wetGGX;
    const NA = +opts.veilNA || 48, NB = +opts.veilNB || 15, BANDS = 6, d0 = Math.atan2(ez, d) * 0.98, d1 = Math.atan2(ez, 1), dd0 = (d1 - d0) / NA;
    if (!(d1 > d0)) return;
    const deps = []; for (let i = 0; i < NA; i++) deps.push(d0 + (i + 0.5) * dd0);
    const pts = ribbon.line(x, y, z, deps), rows = [];
    let minDep = Infinity;
    for (let i = NA - 1; i >= 0; i--) {   // near (large depression) to far: a row is visible while its depression stays at or under every nearer row's
      const q = pts[i]; if (!q) continue;
      const vx = q.p[0] - eye[0], vy = q.p[1] - eye[1], vz = q.p[2] - eye[2], hd = Math.hypot(vx, vy), dep = Math.atan2(-vz, hd);
      if (!(vx > 0) || !(dep > 0)) continue;
      const vis = dep <= minDep; minDep = Math.min(minDep, dep);
      if (vis) rows.push({ i, q, dep, az: Math.atan2(vy, vx) });
    }
    if (!rows.length) return;
    const acc = Array.from({ length: BANDS }, () => [0, 0, 0, 0]), L = [x, y, z];
    const dotv = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
    for (let k = 0; k < rows.length; k++) {
      const { q, dep, az, i } = rows[k], prev = k > 0 ? rows[k - 1].dep : dep + (dep - (k + 1 < rows.length ? rows[k + 1].dep : dep - dd0)), next = k + 1 < rows.length ? rows[k + 1].dep : dep - (prev - dep);
      const dd = Math.max(0, (prev - next) / 2); if (!(dd > 0)) continue;
      const n = q.n; let e1 = [1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]; const l1 = Math.hypot(...e1); e1 = e1.map((v) => v / l1); const e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
      const cl = Math.cos(dep), sl = Math.sin(dep), band = acc[Math.min(BANDS - 1, Math.floor(i * BANDS / NA))];
      const hit = (ph) => { const rx = Math.cos(az + ph) * cl, ry = Math.sin(az + ph) * cl, rz = -sl, dn = rx * n[0] + ry * n[1] + rz * n[2]; if (!(dn < 0)) return null;
        const t = ((q.p[0] - eye[0]) * n[0] + (q.p[1] - eye[1]) * n[1] + (q.p[2] - eye[2]) * n[2]) / dn; if (!(t > 0)) return null;
        const P = [eye[0] + t * rx, eye[1] + t * ry, eye[2] + t * rz], l = [L[0] - P[0], L[1] - P[1], L[2] - P[2]], v = [-rx, -ry, -rz];
        const off = q.off + (P[0] - q.p[0]) * q.lat[0] + (P[1] - q.p[1]) * q.lat[1] + (P[2] - q.p[2]) * q.lat[2]; return { rx, P, l, v, road: off >= q.lo && off <= q.hi }; };   // road band per eye ray: the sheen lives on asphalt and paint
      const n0 = n[0], n1 = n[1], n2 = n[2], num = (q.p[0] - eye[0]) * n[0] + (q.p[1] - eye[1]) * n[1] + (q.p[2] - eye[2]) * n[2];
      const align = (ph) => {   // the same sums as hit(), without its lists (12-25): this runs about 1300 times per lamp and frame
        const rx = Math.cos(az + ph) * cl, ry = Math.sin(az + ph) * cl, rz = -sl, dn = rx * n0 + ry * n1 + rz * n2; if (!(dn < 0)) return -2;
        const t = num / dn; if (!(t > 0)) return -2;
        const lx = L[0] - (eye[0] + t * rx), ly = L[1] - (eye[1] + t * ry), lz = L[2] - (eye[2] + t * rz), ll = Math.hypot(lx, ly, lz), h0 = lx / ll + -rx, h1 = ly / ll + -ry, h2 = lz / ll + -rz;
        return (h0 * n0 + h1 * n1 + h2 * n2) / Math.hypot(h0, h1, h2); };
      let best = 0, bv = align(0);   // re-centre: coarse scan of +-6 deg, then one parabola step
      for (let j = -12; j <= 12; j++) { const ph = j * 0.5 * D2R, a = align(ph); if (a > bv) { bv = a; best = ph; } }
      { const h = 0.5 * D2R, am = align(best - h), ap = align(best + h), den = am - 2 * bv + ap; if (den < 0) best += 0.5 * h * (am - ap) / den; }
      const H0 = hit(best); if (!H0) continue;
      const sv = -dotv([Math.cos(az + best) * cl, Math.sin(az + best) * cl, -sl], n), sL = dotv(H0.l, n) / Math.hypot(...H0.l);
      const W = Math.max(0.05 * D2R, 3 * b * (Math.max(0, sv) + Math.max(0, sL))), dp = 2 * W / NB;
      for (let j = 0; j < NB; j++) {
        const H = hit(best - W + (j + 0.5) * dp); if (!H || !(H.rx > 0) || !H.road) continue;
        const E = cd * fn(dotv(H.l, e1), dotv(H.l, e2), dotv(H.l, n), dotv(H.v, e1), dotv(H.v, e2), dotv(H.v, n)) * w * cl * dd * dp * H.rx;
        if (E > 0) { const r = [-H.v[0], -H.v[1], -H.v[2]]; band[0] += E; band[1] += E * r[0]; band[2] += E * r[1]; band[3] += E * r[2]; }
      }
    }
    const size = Math.max(D2R, 0.5 * (d1 - d0) / BANDS);
    for (const a of acc) if (a[0] > 0) { const n = Math.hypot(a[1], a[2], a[3]); out.push([a[1] / n, a[2] / n, a[3] / n, a[0], ...rgb, size]); }
  }
  // GLAREELL (12-01, option wetGlareEllipse; Anya: the wet glare should be an upright ellipse inside the streak, stretched in proportion to the streak length but
  // not its full height; its light should be the drawn streak's, not a perfect mirror's). One reflection's streak, summed ON THE ROAD (the road's tangent plane at the
  // mirror point P, normal n): along the line from the eye's foot to the source's foot, rows log-spaced in segments packed at P and at the source's foot (to the eye's foot and 20 % past the source's);
  // across each row, cells log-spaced out to ELL_W x the across lobe width there. Each cell: the shading's streak law (flat cd) x area x cos at the road / distance^2 x the
  // viewing-axis cosine = illuminance at the eye per candela (Ecd). In screen space the same streak of a low far lamp is a sliver at the horizon that a grid catches or misses
  // (GLAREGAIN notes); on the road it is a long smooth stripe. The shape comes from the same cells: each cell's direction in the shader's frame (e1 = u x up, e2 = e1 x u),
  // weighted median -> the glare centre, ELL_K x the middle-50 % span each way -> the half-axes.
  const ELL_KM = +(globalThis.__ELL_KM || 0.37);
  const ELL_KL = 0.37;   // ELLSMOOTH: log-MAD x centre depression -> half-height   // ELLSMOOTH: MAD -> half-axis (0.25 x IQR = 0.25 x 1.48 MAD for a normal)
  const ELL_K = 0.25, ELL_NX = 32, ELL_NY = 9, ELL_W = 10, ELL_S = 0.02;
  function ellipseOf(u, P, n, L, eye, opts, cdFn) {   /* ELLCD: cdFn(Q) = the source's candela toward road point Q (absent: flat, 1) */
    const ggx = opts.wetModel === 'ggx', wt = ggx ? wetTuneOf(opts) : null, bA = wt ? wt.b : WET_GGX.acrossAlpha;
    const fn0 = !ggx ? wetLobe : wt ? (a1, a2, a3, a4, a5, a6) => wetGGX(a1, a2, a3, a4, a5, a6, wt.a, wt.b, wt.beck) : wetGGX, dl = opts.wetVeilStreak !== true ? dryLobeOf(opts) : null;
    const fn = dl ? (a1, a2, a3, a4, a5, a6) => (dl.W * fn0(a1, a2, a3, a4, a5, a6) + dl.k * dryGGX(a1, a2, a3, a4, a5, a6, dl.a, dl.s0, dl.amin)) / (dl.W + dl.k) : fn0;   // DRYGRAZE: the wet and dry lobes by weight (the glare carries W + k)
    const cr = (x, y) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2], nrm = (x) => { const l = Math.hypot(...x); return x.map((c) => c / l); };
    const e1 = nrm(cr(u, [0, 0, 1])), e2 = cr(e1, u);
    let t1 = [1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]; t1 = nrm(t1); const t2 = cr(n, t1);
    const NX = +opts.ellNX || ELL_NX, NY = +opts.ellNY || ELL_NY, Wk = +opts.ellW || ELL_W;   /* ellNX / ellNY / ellW: test hooks (tests/glare-ellipse.js) */
    // the plane's frame: feet of the eye and the source, the line between them (d), across it (c)
    const he = dot([eye[0] - P[0], eye[1] - P[1], eye[2] - P[2]], n), hl = dot([L[0] - P[0], L[1] - P[1], L[2] - P[2]], n); if (!(he > 0) || !(hl > 0)) return null;
    const E0 = [eye[0] - he * n[0], eye[1] - he * n[1], eye[2] - he * n[2]], L0 = [L[0] - hl * n[0], L[1] - hl * n[1], L[2] - hl * n[2]], dv = [L0[0] - E0[0], L0[1] - E0[1], L0[2] - E0[2]], Dd = Math.hypot(...dv);
    if (!(Dd > 0)) return null;
    const d = dv.map((x) => x / Dd), c = cr(n, d), xP = Dd * he / (he + hl), xLo = Math.min(0.3, 0.5 * xP), xHi = 1.2 * Dd;
    // rows: log-spaced segments packed at the mirror point (the specular peak) and at the source's foot (a low lamp lights the road under it brightly over ~its height)
    const sS = (+opts.ellS || ELL_S), xM = 0.5 * (xP + Dd), edges = [];
    const seg = (a, b, n, atA, sc) => { const len = b - a; if (!(len > 0) || n < 1) return; sc = Math.min(len, Math.max(1e-4, sc)); const k = Math.log(1 + len / sc);
      for (let i = 0; i < n; i++) { const q0 = i / n, q1 = (i + 1) / n, m = (q) => sc * (Math.exp(k * q) - 1); edges.push(atA ? [a + m(q0), a + m(q1)] : [b - m(q1), b - m(q0)]); } };
    const nN = Math.round(NX * 0.35), nF1 = Math.round(NX * 0.25), nF2 = Math.round(NX * 0.25), nB = Math.max(1, NX - nN - nF1 - nF2), sP = sS * xP, sL = Math.max(0.02, 0.5 * hl);
    seg(xLo, xP, nN, false, sP); seg(xP, xM, nF1, true, sP); seg(xM, Dd, nF2, false, sL); seg(Dd, xHi, nB, true, sL);
    const cells = []; let tot = 0;
    for (const [xa, xb] of edges) {
      const x = 0.5 * (xa + xb), dx = xb - xa;
      // across lobe width here: a normal tilted across by bA moves the reflection sideways by bA (he / re + hl / rl) / (1 / re + 1 / rl)
      const re = Math.hypot(x, he), rl = Math.hypot(Dd - x, hl), Y = Math.max(0.01, Wk * bA * (he / re + hl / rl) / (1 / re + 1 / rl)), yc = Y / 100, ky = Math.log(1 + Y / yc), yMap = (q) => Math.sign(q) * yc * (Math.exp(ky * Math.abs(q)) - 1);
      for (let j = 0; j < NY; j++) {
        const ya = yMap(-1 + 2 * j / NY), yb = yMap(-1 + 2 * (j + 1) / NY), y = 0.5 * (ya + yb), dy = yb - ya;
        const Q = [E0[0] + x * d[0] + y * c[0], E0[1] + x * d[1] + y * c[1], E0[2] + x * d[2] + y * c[2]], ve = [eye[0] - Q[0], eye[1] - Q[1], eye[2] - Q[2]], r = Math.hypot(...ve), v = ve.map((k) => k / r);
        const rx = -v[0], cv = dot(v, n); if (!(rx > 0) || !(cv > 0)) continue;
        const l = [L[0] - Q[0], L[1] - Q[1], L[2] - Q[2]]; let f = fn(dot(l, t1), dot(l, t2), dot(l, n), dot(v, t1), dot(v, t2), dot(v, n)) * dx * dy * cv / (r * r) * rx;
        if (!(f > 0)) continue;
        if (cdFn) { f *= cdFn(Q); if (!(f > 0)) continue; }   // ELLCD
        const w = [-v[0], -v[1], -v[2]], wu = dot(w, u); if (!(wu > 0)) continue;
        cells.push([dot(w, e1) / wu, dot(w, e2) / wu, f, Math.max(1e-5, -Math.asin(Math.max(-1, Math.min(1, w[2]))))]); tot += f;   /* [3]: depression below the horizon (ELLSMOOTH) */
      }
    }
    if (!(tot > 0)) return cdFn ? { u, eh: 0, ev: 0, Ecd: 0 } : null;   // ELLCD: the beam lights none of the streak's road
    const quant = (k, q) => { const s2 = cells.slice().sort((A, B) => A[k] - B[k]); let acc = 0; for (const C of s2) { acc += C[2]; if (acc >= q * tot) return C[k]; } return s2[s2.length - 1][k]; };   // cells are small: nearest-cell quantile
    let am, bm, eh, ev;
    if (opts.ellStat === 'quantile') { am = quant(0, 0.5); bm = quant(1, 0.5); eh = ELL_K * (quant(0, 0.75) - quant(0, 0.25)); ev = ELL_K * (quant(1, 0.75) - quant(1, 0.25)); }   // the first version (test hook): leaps when a cluster's share crosses 25 / 75 %
    else {   // ELLSMOOTH (12-01; Anya: the glare ellipses jump up and down as a car approaches)
      // The streak's light sits in two clusters (mirror point, road under the source) with a gap; quantiles jumped across it. Light-weighted, smooth in the light:
      // across = mean and mean absolute deviation; up-down = geometric mean and log-MAD of the depression below the horizon (the near-road tail spans decades).
      let sa = 0, sl = 0; for (const C of cells) { sa += C[2] * C[0]; sl += C[2] * Math.log(C[3]); } am = sa / tot; const lc = sl / tot, dc = Math.exp(lc), du = -Math.asin(Math.max(-1, Math.min(1, u[2])));
      let da = 0, dl = 0; for (const C of cells) { da += C[2] * Math.abs(C[0] - am); dl += C[2] * Math.abs(Math.log(C[3]) - lc); } eh = ELL_KM * da / tot; bm = du - dc; ev = ELL_KL * dc * Math.sinh(dl / tot);
      if (opts.ellCentre !== 'light') { am = 0; bm = 0; }   // ELLPIN (12-01; Anya: the ellipses don't sit where the glare spots sit with ellipses off): centred on this reflection's mirror image (the streak's brightest spot); the light-weighted centre sat 1.3-1.8 deg lower. 'light': test hook   /* half the gap between dc x e^s and dc / e^s, s = the log-MAD */
    }
    return { u: nrm([u[0] + am * e1[0] + bm * e2[0], u[1] + am * e1[1] + bm * e2[1], u[2] + am * e1[2] + bm * e2[2]]), eh: Math.max(0, eh), ev: Math.max(0, ev), Ecd: tot };   // Ecd: the streak's illuminance at the eye per candela (law only: no wetness, gain)
  }
  // GLAREELL: merge one lamp's reflections whose ellipses overlap (normalised centre distance < 1). Light adds; the centre is the light-weighted mean direction;
  // each axis takes the light-weighted spread of the parts about it (sqrt of sum w (half-axis^2 + offset^2)). Repeats until nothing overlaps.
  function mergeEllipses(list) {
    const ang = (p, q) => { const e1 = (() => { const c = [p.u[1], -p.u[0], 0], l = Math.hypot(...c) || 1; return c.map((v) => v / l); })(), e2 = [e1[1] * p.u[2] - e1[2] * p.u[1], e1[2] * p.u[0] - e1[0] * p.u[2], e1[0] * p.u[1] - e1[1] * p.u[0]];
      return [q.u[0] * e1[0] + q.u[1] * e1[1] + q.u[2] * e1[2], q.u[0] * e2[0] + q.u[1] * e2[1] + q.u[2] * e2[2]]; };
    for (let merged = true; merged && list.length > 1;) {
      merged = false;
      for (let i = 0; i < list.length && !merged; i++) for (let j = i + 1; j < list.length && !merged; j++) {
        const A = list[i], B = list[j], [dh, dv] = ang(A, B), sh = A.eh + B.eh, sv = A.ev + B.ev;
        if (!((sh > 0 ? (dh / sh) ** 2 : dh ? Infinity : 0) + (sv > 0 ? (dv / sv) ** 2 : dv ? Infinity : 0) < 1)) continue;
        const E = A.E + B.E, uu = [0, 1, 2].map((k) => A.E * A.u[k] + B.E * B.u[k]), l = Math.hypot(...uu), C = { u: uu.map((v) => v / l) };
        let h2 = 0, v2 = 0; for (const X of [A, B]) { const [oh, ov] = ang(C, X); h2 += X.E * (X.eh * X.eh + oh * oh); v2 += X.E * (X.ev * X.ev + ov * ov); }
        list.splice(j, 1); list[i] = { u: C.u, E, rgb: A.rgb, eh: Math.sqrt(h2 / E), ev: Math.sqrt(v2 / E) }; merged = true;
      }
    }
    return list;
  }
  function glareSources(objects, eye, occluders, opts) {
    eye = eye || [-2, 0.37, 1.2]; const out = [], occ = occluders || objects;
    // le-chonk (backlog 4-N, option wetVeil): also emit each lamp mirrored in the road plane (z -> -z), weighted by wetness x Fresnel at grazing,
    // so the glare veil gains the wet-road streak below the horizon. Mirrors are not occlusion-tested (v1: the streak can peek past a crest).
    const dryG = opts && opts.wetVeilStreak !== true ? dryLobeOf(opts) : null, wetG = dryG ? dryG.W * filmK(opts) + dryG.k : 0;   // DRYGRAZE: the glare's road reflectance = wetness + the dry lobe's weight (the old floor stays under VEILSTREAK)
    const wetVeil = !!(opts && opts.wetVeil && (dryG ? wetG : Math.max(wetSeen(opts), opts.dryStreaks ? dryStreakFloorOf(opts) : 0)) > 0 && opts.wetSheen);   // frenchie (dryStreaks): dry floor
    const veilStreak = wetVeil && opts.wetVeilStreak === true, wetVS = veilStreak ? Math.max(wetSeen(opts), opts.dryStreaks ? dryStreakFloorOf(opts) : 0) * wetGainOf(opts) : 0;   // VEILSTREAK
    const ell = wetVeil && !veilStreak && opts.wetGlareEllipse === true, ellMeta = ell ? new WeakMap() : null;   // GLAREELL: each reflection's road point, normal and source, for ellipseOf
    const ribbon = wetVeil && opts.ribbon;   // RIBBONGLARE: the pass hands in its ribbon (drive-touge.js ribbonGlare); flat scenes and wetGlareFlat never do
    let ellCd = null;   // ELLCD: the current source's candela-toward-a-point function, for ellipseOf (set around mirrorOf / pushImage calls)
    // one reflection's glare point: Fresnel at the real incidence; g = the bundle's spreading (MULTIMIRROR; 1 / unfolded path^2 on a plane)
    const pushImage = (m, x, y, z, cd, rgb) => {
      const v = [m.p[0] - eye[0], m.p[1] - eye[1], m.p[2] - eye[2]], r1 = Math.hypot(...v), u = v.map((c) => c / r1), R = r1 + Math.hypot(x - m.p[0], y - m.p[1], z - m.p[2]);
      if (!(u[0] > 0)) return;
      const cs = Math.max(0, -(u[0] * m.n[0] + u[1] * m.n[1] + u[2] * m.n[2])), f = (0.02 + 0.98 * Math.pow(1 - Math.min(1, cs), 5)) * (dryG ? wetG : Math.max(wetSeen(opts), opts.dryStreaks ? dryStreakFloorOf(opts) : 0));
      out.push([u[0], u[1], u[2], cd * u[0] * (m.g !== undefined ? m.g : 1 / (R * R)) * f, ...rgb]);
      if (ell) ellMeta.set(out[out.length - 1], { P: m.p, n: m.n, L: [x, y, z], cd, cdFn: ellCd });
    };
    // GLAREELL: one source's reflections (pushed by one outer mirrorOf / mirrorLamp call) become ellipses, merged where they overlap. Off: the calls run unwrapped.
    let ellDepth = 0;
    const withEll = (fn) => !ell ? fn : (...args) => {
      const start = out.length; ellDepth++; try { fn(...args); } finally { ellDepth--; }
      if (ellDepth || out.length === start) return;
      const list = [];
      // GLAREGAIN (Anya: the glare should carry the drawn streak's light): E = the mirror glare (keeps the pass's spreading g) x the streak gain x (the streak's light /
      // a perfect mirror's, both on the tangent plane at P: Ecd / (F u0 / R^2), R the unfolded path). On a plane that is cd x wetness x gain x Ecd, the streak as drawn.
      const gain = wetGainOf(opts);
      // ELLSIDE (12-01; Anya: a jump as a car passes just off screen): the reflection's glare fades out over the last 30 deg before it is beside us (cos 0.5 -> 0), instead of
      // holding ~10x its 40 m value and then vanishing the frame the mirror point goes behind the eye plane.
      const ellSide = (w) => { const c = Math.max(0, Math.min(1, w[0] / 0.5)); return c * c * (3 - 2 * c); };
      for (const q of out.splice(start)) { const m = ellMeta.get(q), e = m && ellipseOf(q.slice(0, 3), m.P, m.n, m.L, eye, opts, m.cdFn);
        if (!e) { list.push({ u: q.slice(0, 3), E: q[3] * ellSide(q), rgb: q.slice(4, 7), eh: 0, ev: 0 }); continue; }
        const u0 = q.slice(0, 3), cs = Math.max(0, -(u0[0] * m.n[0] + u0[1] * m.n[1] + u0[2] * m.n[2])), F = 0.02 + 0.98 * Math.pow(1 - Math.min(1, cs), 5);
        const R = Math.hypot(m.P[0] - eye[0], m.P[1] - eye[1], m.P[2] - eye[2]) + Math.hypot(m.L[0] - m.P[0], m.L[1] - m.P[1], m.L[2] - m.P[2]), mirror = F * u0[0] / (R * R);
        list.push({ u: e.u, E: q[3] * gain * (mirror > 0 ? e.Ecd / mirror : 0) / (m.cdFn ? m.cd : 1) * ellSide(u0), rgb: q.slice(4, 7), eh: e.eh, ev: e.ev }); }
      for (const e of mergeEllipses(list)) out.push([e.u[0], e.u[1], e.u[2], e.E, ...e.rgb, 0, e.eh, e.ev]);   // q[7] = 0 (not a VEILSTREAK stretch), q[8], q[9] = half-axes across, up (rad)
    };
    const mirrorOf = withEll((x, y, z, cd, rgb, pre) => {
      if (ribbon) {
        const ms = pre !== undefined ? pre : ribbon.mirrors(x, y, z), m = ms[0];
        if (veilStreak) { if (opts.streakOcclusion === true && (m ? occluded([x, y, z], m.p, occ, 1.5) : streakBlocked({ x, y, z }, eye, occ))) return; streakGlareRibbon(x, y, z, cd, rgb, eye, opts, wetVS, out, ribbon); return; }
        for (const mi of ms) pushImage(mi, x, y, z, cd, rgb);   // every reflection of this source on the road (none: no wet glare)
        return;
      }
      if (veilStreak) { if (opts.streakOcclusion === true && streakBlocked({ x, y, z }, eye, occ)) return; streakGlare(x, y, z, cd, rgb, eye, opts, wetVS, out); return; }   // VEILSTREAK (+ STREAKOCC)
      let mx = x - eye[0], my = y - eye[1], mz = -z - eye[2];
      if (opts.wetBouncePlane && opts.A) {   // frenchie (crest Ladder A): mirror in the source's local road plane, not z=0
        const f = opts.A.frame(x, y), sf = opts.A.surface(f.s, f.off), g = +sf.grade || 0, b = +sf.bank || 0, il = 1 / Math.hypot(g, b, 1), n = [-g * il, -b * il, il], d = z * n[2], L = [x - 2 * d * n[0], y - 2 * d * n[1], z - 2 * d * n[2]];
        mx = L[0] - eye[0]; my = L[1] - eye[1]; mz = L[2] - eye[2];
      }
      const rr = Math.hypot(mx, my, mz);
      if (mx <= 0 || !(rr > 0)) return;
      const dz = mz / rr, f = (0.02 + 0.98 * Math.pow(1 - Math.min(1, Math.abs(dz)), 5)) * (dryG ? wetG : Math.max(wetSeen(opts), opts.dryStreaks ? dryStreakFloorOf(opts) : 0));   // frenchie (dryStreaks): dry floor
      out.push([mx / rr, my / rr, mz / rr, cd * mx / rr / (rr * rr) * f, ...rgb]);
      if (ell && mz < 0) { const t = -eye[2] / (mz / rr); ellMeta.set(out[out.length - 1], { P: [eye[0] + t * mx / rr, eye[1] + t * my / rr, 0], n: [0, 0, 1], L: [x, y, z], cd, cdFn: ellCd }); }   // GLAREELL: the flat road plane
    });
    // STREAKHOLD: a source's streak rows are kept for up to 3 frames when the ribbon remembers them (option glareReuse); otherwise worked out now
    const held = (x, y, z, cd, fn) => { const h = veilStreak && ribbon && ribbon.hold && ribbon.hold(x, y, z, cd); if (h) { for (const q of h) out.push(q); return; } const n = out.length; fn(); if (veilStreak && ribbon && ribbon.keep) ribbon.keep(x, y, z, cd, out.slice(n)); };
    for (const ob of objects) if (glareEmitter(ob)) {
      const dx = ob.x - eye[0], dy = ob.y - eye[1], dz = ob.z - eye[2], rr = Math.hypot(dx, dy, dz);
      if (dx <= 0 || !(rr > 0)) continue;
      if (occluded([ob.x, ob.y, ob.z], eye, occ)) continue;
      const cos = Math.max(0, -(dx * ob.nx + dy * ob.ny) / rr);
      const cd = ob.eyeCd === undefined ? (ob.headlamp ? ob.emit[0] : Math.max(...ob.emit)) * Math.PI * ob.r * ob.r * Math.pow(cos, ob.emitPow || 1) : ob.eyeCd;
      if (!(cd > 0)) continue;
      const rgb = sourceRGB(ob.emit);
      out.push([dx / rr, dy / rr, dz / rr, cd * dx / rr / (rr * rr), ...rgb]);
      if (wetVeil) { ellCd = ell ? ob.cdAt || ob.beamCdAt || null : null; held(ob.x, ob.y, ob.z, cd, () => mirrorOf(ob.x, ob.y, ob.z, cd, rgb)); ellCd = null; }   // ELLCD
    }
    // WETREFL (11-30, Anya: a street lamp whose direct light misses the eye, or that is hidden, still glares off wet pavement): the wet glare of a street lamp
    // takes the lamp's candela toward its reflection point (not toward the eye) and its own path test (lamp -> road point -> eye), so a cut-off or hidden
    // lamp keeps its reflection. Option wetGlareFlat (the old wet glare) keeps the old rule: no direct glare, no reflection.
    const reflNew = wetVeil && opts.wetGlareFlat !== true;
    const reflBlocked = (opts && opts.reflBlocked) || ((Lp, P) => occluded(Lp, P, occ, 1.5) || occluded([P[0], P[1], P[2] + 0.05], eye, occ));
    const mirrorLamp = withEll((L, rgb) => {
      if (L.dry) return;   // a tunnel lamp: the road under it is dry
      ellCd = ell ? L.cdAt || (L.street || L.lampStreet ? (Q) => lampEyeCd(L, Q, opts) : null) : null;   // ELLCD (a plain point light: flat, its cd)
      if (ribbon && !veilStreak) {   // MULTIMIRROR: each reflection with its own candela and path test
        for (const m of ribbon.mirrors(L.x, L.y, L.z)) { const cd = L.cdAt ? L.cdAt(m.p) : L.eyeCd === undefined || L.street || L.lampStreet ? lampEyeCd(L, m.p, opts) : L.eyeCd; if (cd > 0 && !reflBlocked([L.x, L.y, L.z], m.p)) pushImage(m, L.x, L.y, L.z, cd, rgb); }
        return;
      }
      const ms = ribbon ? ribbon.mirrors(L.x, L.y, L.z) : undefined, m = ms ? ms[0] || null : undefined;
      let P = m ? m.p : null;
      if (!ribbon) { if (!(L.z > 0) || !(eye[2] > 0)) return; const k = eye[2] / (eye[2] + L.z); P = [eye[0] + k * (L.x - eye[0]), eye[1] + k * (L.y - eye[1]), 0]; }
      if (!P && !veilStreak) return;   // no reflection on the road
      const Q = P || (() => { const k = eye[2] / (eye[2] + Math.max(0.1, L.z)); return [eye[0] + k * (L.x - eye[0]), eye[1] + k * (L.y - eye[1]), 0]; })();   // streak mode with no exact point: the flat one, for the candela only
      const cd = L.cdAt ? L.cdAt(Q) : L.eyeCd === undefined || L.street || L.lampStreet ? lampEyeCd(L, Q, opts) : L.eyeCd;
      if (!(cd > 0)) return;
      if (P && reflBlocked([L.x, L.y, L.z], P)) return;
      mirrorOf(L.x, L.y, L.z, cd, rgb, ms);
    });
    for (const L of (opts && opts.lights) || []) {
      const dx = L.x - eye[0], dy = L.y - eye[1], dz = L.z - eye[2], rr = Math.hypot(dx, dy, dz);
      if (dx <= 0 || !(rr > 0)) continue;
      if (reflNew) {   // WETREFL
        const rgb = sourceRGB(L.rgb), cd = L.hidden ? 0 : L.eyeCd === undefined ? lampEyeCd(L, eye, opts) : L.eyeCd;
        if (cd > 0 && lightVisible(L, eye, occ)) out.push([dx / rr, dy / rr, dz / rr, cd * dx / rr / (rr * rr), ...rgb]);
        if (L.dry) continue; held(L.x, L.y, L.z, 0, () => mirrorLamp(L, rgb)); continue;
      }
      const cd = L.eyeCd === undefined ? lampEyeCd(L, eye, opts) : L.eyeCd;
      if (!(cd > 0) || !lightVisible(L, eye, occ)) continue;
      const rgb = sourceRGB(L.rgb);   // L.rgb: the lamp kind's tint (sodium / LED), set where the lights are made
      out.push([dx / rr, dy / rr, dz / rr, cd * dx / rr / (rr * rr), ...rgb]);
      if (wetVeil) mirrorOf(L.x, L.y, L.z, cd, rgb);
    }
    return glarePick(out, streakLimitOf(opts)).sort((a, b) => b[3] - a[3]).slice(0, 32);
  }
  function veilAt(dir, sources) {
    let L = 0; for (const q of sources || []) { const theta = Math.max(1, Math.acos(Math.max(-1, Math.min(1, dir[0] * q[0] + dir[1] * q[1] + dir[2] * q[2]))) / D2R, (q[7] || 0) / D2R); /* VEILSTREAK: q[7] = an extended source's size */ L += 10 * q[3] / (theta * theta); } return L;
  }
  // Brief U (D): is the lamp cone on for these options? lampCone is 'auto' (the default; also an unset value), 'off' or 'on'. 'auto' = on whenever street lamps are on and the air
  // has a visibility; an explicit 'off' or 'on' is the user's choice and wins. The one place that decides it (drive-anim.js V.p, spec-ui.js); the cone itself still draws nothing in clear air.
  function lampConeOn(o) {
    if (!o) return false;
    if (o.lampCone === 'on') return true;
    if (o.lampCone === 'off') return false;
    const v = visOf(o);   // WX: the weather type's visibility when one is set
    return !!o.streetLamps && o.streetLamps !== 'off' && v > 0 && v < Infinity;
  }
  // Per-channel veil: the same sum as veilAt, each source weighted by its rgb (q[4..6]; a source without them is white). veilAt stays the scalar (E only): adaptation and the readouts use it.
  function veilRGBAt(dir, sources) {
    let r = 0, g = 0, b = 0; for (const q of sources || []) { const theta = Math.max(1, Math.acos(Math.max(-1, Math.min(1, dir[0] * q[0] + dir[1] * q[1] + dir[2] * q[2]))) / D2R), w = 10 * q[3] / (theta * theta); r += w * (q[4] === undefined ? 1 : q[4]); g += w * (q[5] === undefined ? 1 : q[5]); b += w * (q[6] === undefined ? 1 : q[6]); } return [r, g, b];
  }
  // Visible beam in fog: single in-scatter off the own lamps (SC1). Opt-in: look.scatter = steps (0 or absent = off), and only with a finite look.visibility.
  // Along the eye ray (unit dir, from the eye) out to sEnd (capped at S_MAX): sum over steps of sigma · p(θ) · E(P) · T_light · T_view · ds, with
  // E(P) = I(lamp→P) / r² from the same ownBeamAt as the surface lighting (yaw, pitch, cornering, high beam), T_light = exp(−sigma r), T_view = exp(−sigma s), per lamp in its lampRGB.
  // p(θ) = wFwd · HG(gFwd, cos) + (1 − wFwd) · HG(gBack, cos), cos = dot(u, v): u = unit lamp→P (the light's travel), v = unit P→eye (= −dir). Forward scatter = 1.
  // The own beam seen from the driver has θ ≈ 180° (cos ≈ −1), so the BACK lobe carries it: that is backscatter, the glare of one's own beam in fog.
  // Steps: stratified log spacing from s0 = min(1 m, S/4) to S: cell k = [a_k, b_k] with a_k = s0·q^k, q = (S/s0)^(1/N); the sample sits at a_k·(b_k/a_k)^jitter,
  // weight = b_k − a_k. Measured (scratch, SC1): log beats s² spacing on the beam's peaked integrand, and the jitter-mean is unbiased to ~6 % at 8 steps,
  // but ONE jitter value scatters ±35 to 95 % per pixel at 8 steps (16 steps: ±15 to 30 %). So 8 steps is a noisy, cheap setting, not a converged one.
  const SCAT = { S_MAX: 120, gFwd: 0.7, gBack: -0.4, wFwd: 0.7, rMin: 0.3 };   // tunables, one table (rMin: m, the lamp's own size; the point model is not valid inside it)
  // SR (look.scatterRange, m): the far limit of every scatter integral and lookup. Absent or invalid = SCAT.S_MAX (120), so old scenes trace the same. Clamped to 50..400.
  const SCAT_RANGE = { min: 50, max: 400 };
  function scatRangeOf(look) { const r = +(look && look.scatterRange); return r > 0 ? Math.min(SCAT_RANGE.max, Math.max(SCAT_RANGE.min, r)) : SCAT.S_MAX; }
  // OHR (10-29): the oncoming scatter's own range (look.haloRange, m), split from our own air beam's scatterRange. 0 or absent = follow scatRangeOf (the old shared range).
  function haloRangeOf(look) { const r = +(look && look.haloRange); return r > 0 ? Math.min(SCAT_RANGE.max, Math.max(SCAT_RANGE.min, r)) : scatRangeOf(look); }
  const hgPhase = (g, c) => (1 - g * g) / (4 * Math.PI * Math.pow(1 + g * g - 2 * g * c, 1.5));
  function scatterPhase(c, ph = SCAT) { return ph.wFwd * hgPhase(ph.gFwd, c) + (1 - ph.wFwd) * hgPhase(ph.gBack, c); }
  // WX: the own beam's phase (and the lamp cone's): the weather type's, else the legacy SCAT mix
  function phaseOf(look) { const w = weatherOf(look); return w ? w.phase : SCAT; }
  // frenchie (wetBounce, 4-O): grazing-Fresnel weight of a road-mirrored own lamp at a march point, same law as the wetVeil mirrorOf
  // (drive.js ~:856): Schlick with cos = |dz|/r, times wetness. dz/r -> 1 (head-on) gives 0.02*wet, grazing (dz=0) gives wet.
  function wetBounceW(dz, r, wet, look) { const c = Math.min(1, Math.abs(dz) / r); return (0.02 + 0.98 * Math.pow(1 - c, 5)) * wet * wet * (filmOf(look) ? wet * wet : 1) * surfKOf(look); }   // B3 c(W)=W^2 x k(s) (road-surfaces): k=1 when roadSurfaces OFF/stock
  // per-pixel jitter in [0, 1): a hash of the integer pixel coordinates only (no time term), so frames are repeatable and banding is broken up
  function scatterJitter(x, y) { let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  // Returns [r, g, b] in cd/m² (the caller weights by the sample's k). LUT zero outside its window, so lamp-behind rays get nothing.
  function wbPlanesOf(o) {   // frenchie (crest Ladder A): per-own-lamp road plane {n, m} in the CPU road frame (n = [-grade,-bank,1]/L at the lamp's (s,off), m = the mirrored lamp), cached on the frame object; null when the option is OFF
    if (!o || !o.A || !o.lamps) return null;
    if (o._wbPlanes && o._wbPlanes.A === o.A && o._wbPlanes.lamps === o.lamps) return o._wbPlanes.v;
    const v = o.look && o.look.wetBouncePlane === true ? o.lamps.map((L) => { const f = o.A.frame(L[0], L[1]), sf = o.A.surface(f.s, f.off), g = +sf.grade || 0, b = +sf.bank || 0, il = 1 / Math.hypot(g, b, 1), n = [-g * il, -b * il, il], d = L[2] * n[2]; return { n, m: [L[0] - 2 * d * n[0], L[1] - 2 * d * n[1], L[2] - 2 * d * n[2]] }; }) : null;
    o._wbPlanes = { A: o.A, lamps: o.lamps, v }; return v;
  }
  function inScatter(o, dir, sEnd, jit, steps) {
    const out = [0, 0, 0], sig = sigmaOf(o.look || {}), N = steps | 0, s1 = Math.min(sEnd, scatRangeOf(o.look)), wbp = wbPlanesOf(o), ph = phaseOf(o.look);   // WX: ph   // frenchie (crest Ladder A)
    if (!(sig > 0) || !(N > 0) || !(s1 > 0)) return out;
    const eye = o.eye, lamps = o.lamps || [], lc = o.lampRGB || [1, 1, 1], dx = dir[0], dy = dir[1], dz = dir[2];
    const s0 = Math.min(1, s1 / 4), q = Math.pow(s1 / s0, 1 / N);
    for (let k = 0; k < N; k++) {
      const a = s0 * Math.pow(q, k), b = a * q, s = a * Math.pow(q, jit), ds = b - a, Tv = Math.exp(-sig * s);
      const px = eye[0] + s * dx, py = eye[1] + s * dy, pz = eye[2] + s * dz;
      for (let i = 0; i < lamps.length; i++) {
        const L = lamps[i], qx = px - L[0], qy = py - L[1], qz = pz - L[2], r2 = qx * qx + qy * qy + qz * qz;
        if (!(r2 > 0)) continue;
        const r = Math.sqrt(r2), I = ownBeamAt(o, qx, qy, qz, L[1]);
        if (!(I > 0)) continue;
        const cos = -(qx * dx + qy * dy + qz * dz) / r, E = I / Math.max(r2, SCAT.rMin * SCAT.rMin);   // point-lamp 1/r² is capped inside rMin (a ray through the lamp itself would diverge)
        const v = sig * scatterPhase(cos, ph) * E * Math.exp(-sig * r) * Tv * ds;
        if (!Number.isFinite(v)) continue;
        out[0] += v * lc[0]; out[1] += v * lc[1]; out[2] += v * lc[2];
      }
      // frenchie (wetBounce): the own lamps mirrored in the road plane (z -> -z), weighted per point by wetBounceW; the beam is read
      // toward the reflected direction (-qz), so the mirror cannot disagree with the direct beam about where the light goes.
      const wb = o.look && o.look.wetBounce ? wetnessOf(o.look) : 0;
      if (wb > 0) for (let i = 0; i < lamps.length; i++) {
        const L = lamps[i], M = wbp ? wbp[i].m : [L[0], L[1], -L[2]], qx = px - M[0], qy = py - M[1], qz = pz - M[2], r2 = qx * qx + qy * qy + qz * qz;
        if (!(r2 > 0)) continue;
        const r = Math.sqrt(r2), n = wbp ? wbp[i].n : null, bz = n ? qx * n[0] + qy * n[1] + qz * n[2] : qz, w = wetBounceW(bz, r, wb, o.look), b = n ? [qx - 2 * bz * n[0], qy - 2 * bz * n[1], qz - 2 * bz * n[2]] : [qx, qy, -qz], I = ownBeamAt(o, b[0], b[1], b[2], L[1]);
        if (!(I > 0) || !(w > 0)) continue;
        const cos = -(qx * dx + qy * dy + qz * dz) / r, E = I * w / Math.max(r2, SCAT.rMin * SCAT.rMin);
        const v = sig * scatterPhase(cos, ph) * E * Math.exp(-sig * r) * Tv * ds;
        if (!Number.isFinite(v)) continue;
        out[0] += v * lc[0]; out[1] += v * lc[1]; out[2] += v * lc[2];
      }
    }
    return out;
  }
  // SL1 traffic halo: single scatter of ONCOMING lamps (the traffic sources, both lamps of each car) along the eye ray. Opt-in: look.trafficHalo = N
  // (4, 8 or 16 nearest lamps; 0 or absent = off), finite visibility, and o.trafficBeams. Same phase, beam (trafficAt: a shuffled or atlas beam is
  // honoured) and transmittance as inScatter, per lamp: sigma · p(θ) · I/max(r², rMin²) · exp(−sigma r) · exp(−sigma s), integrated over s in [s0, min(sEnd, S_MAX)].
  // Samples: the same stratified log spacing as inScatter, from s0 = min(1 m, S/4) to S = min(sEnd, S_MAX). Tried first: equiangular spacing around the ray's
  // closest approach to the lamp (it cancels a 1/r² peak). It does NOT suit a narrow beam: the lit part of the ray is ~5–40 m in front of the lamp, far from that
  // peak, so 8 equiangular cells landed on the unlit side and the per-jitter value swung by 10^7 (measured, SL1). Log spacing swings ~6x per jitter, the same
  // kind of noise as inScatter (SC1). Samples beyond the lamp are kept: a lamp aimed away still lights the air past it.
  const HALO = { steps: 8 };
  // Cars going our way (12-24, Anya), endless road only: we see their beams from behind, like our own, so the pair of lamps is one source halfway between them (half the
  // work) at our own beam's strength (look.scatterGain). Runs after the nearest-N cut, so the freed places are a saving, not more cars. A high/low split beam is left alone.
  const mergeSameWay = (ranked, p) => {
    const TG = RF.Touge; if (!(p.touge && TG && TG.plan)) return ranked;
    const by = new Map(); for (const r of ranked) if (String(r.L.car).startsWith('preceding')) by.set(r.L.car, (by.get(r.L.car) || []).concat(r));
    const g = p.look && p.look.scatterGain != null ? +p.look.scatterGain : 0.5;
    return ranked.flatMap((r) => {
      const c = by.get(r.L.car); if (!c || c.length !== 2 || c[0].L.idx !== c[1].L.idx || Math.hypot(c[0].L.x - c[1].L.x, c[0].L.y - c[1].L.y) < 0.2) return [r];
      if (r !== c[0]) return [];
      const a = c[0].L, b = c[1].L, w = (L) => (L.w === undefined ? 1 : L.w);
      return [{ ...r, L: { ...a, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, w: (w(a) + w(b)) * g } }];
    });
  };
  // OHC (10-29): look.haloCars = how many cars scatter (2 lamps each), capped at 16 lamps. trafficHalo is the on/off (on = 16); an old 4 or 8 still caps the lamps.
  // haloCars absent (old looks, Node tests) = no car cap, so trafficHalo alone sets the count as before.
  function haloN(o) {
    const look = (o && o.look) || {}, n = +look.trafficHalo, cars = +look.haloCars;
    if (!(o && o.trafficBeams && sigmaOf(look) > 0 && n > 0)) return 0;
    return Math.min(16, Math.round(n), cars > 0 ? 2 * Math.round(cars) : 16);
  }
  // CE (option haloConeEqui, B6) CPU twin: the beam cone's circumscribed half-angle from the LUT's non-zero extent (memoised on the lut
  // object), and the chord of the eye ray with that cone. cos(angle from the beam axis) = cos(h)*cos(v), so the cone
  // dot(d, axis) >= r * cos(hMax) * cos(vMax) contains every direction the LUT can return non-zero for (a safe superset: it may keep a
  // little unlit air, it never cuts lit air). ceChord returns [sA, sB], or null when the ray never enters the cone.
  const CE_STEPS = 16;
  function ceConeOf(lut, conv) {
    if (!lut || !lut.data) return null;
    if (lut._ceCone && lut._ceCone.conv === conv) return lut._ceCone;
    let i0 = 1e9, i1 = -1, j0 = 1e9, j1 = -1;
    for (let y = 0; y < lut.nv; y++) for (let x = 0; x < lut.nh; x++) { const v = lut.data[y * lut.nh + x]; if (v !== 0 && v === v) { if (x < i0) i0 = x; if (x > i1) i1 = x; if (y < j0) j0 = y; if (y > j1) j1 = y; } }
    if (i1 < 0) return (lut._ceCone = { conv, c: 0 });
    const sH = lut.step, sV = lut.step, eH = 0.02 * sH + 1e-3, eV = 0.02 * sV + 1e-3;
    const hLo = lut.h0 + Math.max(i0 - 1, 0) * sH - eH, hHi = lut.h0 + Math.min(i1 + 1, lut.nh - 1) * sH + eH;
    const vLo = lut.v0 + Math.max(j0 - 1, 0) * sV - eV, vHi = lut.v0 + Math.min(j1 + 1, lut.nv - 1) * sV + eV;
    const hM = Math.max(Math.abs(hLo), Math.abs(hHi)) * D2R, vM = Math.max(Math.abs(vLo), Math.abs(vHi)) * D2R;
    return (lut._ceCone = { conv, c: Math.cos(hM) * Math.cos(vM) });   // cos of the circumscribed cone's half-angle
  }
  function ceChord(eye, ray, L, c) {   // the s-interval where eye + s*ray is inside the FORWARD cone about the beam axis (L.nx, L.ny, 0):
    // dot(d, axis) >= c * |d| with d = point - lamp (the squared form is the double cone; the forward half-line dot(d,axis) >= 0
    // cuts it to one interval, since the forward nappe is convex). Returns [sA, sB] or null.
    const ax = L.nx, ay = L.ny, Dx = L.x - eye[0], Dy = L.y - eye[1], Dz = L.z - eye[2];
    const wa = ray[0] * ax + ray[1] * ay, Da = Dx * ax + Dy * ay, wD = ray[0] * Dx + ray[1] * Dy + ray[2] * Dz, DD = Dx * Dx + Dy * Dy + Dz * Dz;
    const A = wa * wa - c * c, B = -2 * wa * Da + 2 * c * c * wD, C = Da * Da - c * c * DD;
    const f = (t) => A * t * t + B * t + C, g = (t) => wa * t - Da;
    const segs = [];
    if (Math.abs(A) > 1e-12) {
      const disc = B * B - 4 * A * C;
      if (disc < 0) { if (f(0) >= 0) segs.push([-1e9, 1e9]); }
      else { const r = Math.sqrt(disc), lo = (-B - r) / (2 * A), hi = (-B + r) / (2 * A);
        if (A > 0) segs.push([-1e9, Math.min(lo, hi)], [Math.max(lo, hi), 1e9]); else segs.push([Math.min(lo, hi), Math.max(lo, hi)]); }
    } else if (Math.abs(B) > 1e-12) { const t = -C / B; segs.push(B > 0 ? [t, 1e9] : [-1e9, t]); }
    else if (f(0) >= 0) segs.push([-1e9, 1e9]);
    for (const [a, b] of segs) {
      let lo = Math.max(a, 0), hi = b;
      if (Math.abs(wa) > 1e-12) { const sF = Da / wa; if (wa > 0) lo = Math.max(lo, sF); else hi = Math.min(hi, sF); }
      else if (Da > 0) continue;   // the ray runs parallel to the forward plane, on the lit side only when Da <= 0
      if (hi > lo) { const m = (lo + hi) / 2; if (f(m) >= -1e-9 && g(m) >= -1e-9) return [lo, hi]; }
    }
    return null;
  }

  function trafficHalo(ray, sEnd, sources, N, p, jit) {
    const out = [0, 0, 0], n = N | 0, sig = sigmaOf((p && p.look) || {}), eye = (p && p.eye) || [-2, 0.37, 1.2];
    if (!(sig > 0) || !(n > 0) || !(sEnd > 0) || !sources || !sources.length) return out;
    const rx = ray[0], ry = ray[1], rz = ray[2], cap = Math.min(sEnd, haloRangeOf(p && p.look)), J = jit == null ? 0.5 : jit;
    const near = sources.map((L, i) => ({ L, i, d: Math.hypot(L.x - eye[0], L.y - eye[1], L.z - eye[2]) })).sort((a, b) => a.d - b.d || a.i - b.i).slice(0, n);
    const beam = p && p.src && near.some(q => !q.L.beam) ? trafficBeam(p) : null;
    for (const { L } of near) {
      if (!L.beam && !beam) continue;
      const s1 = cap, s0 = Math.min(1, s1 / 4); if (!(s1 > s0)) continue;
      const tint = L.tint || [1, 1, 1];
      const ceOn = !!(p && p.look && p.look.haloConeEqui === 'on') && !([8, 16, 32, 64, 128, 256, 512, 2048].includes(+p.look.haloCrossingRefine) && +p.look.haloCrossingRefine > 0);   // CE (B6): cone-clipped equiangular march, CPU twin of the GPU table variant; ignoredWhen crossingRefineOn (registry) — the refinement wins
      if (ceOn) {
        const bm0 = L.beam || beam, cone = bm0 && bm0.lut ? ceConeOf(bm0.lut, bm0.conv || 'A') : null;
        if (!cone || !(cone.c > 0)) continue;
        const chord = ceChord(eye, ray, L, cone.c); if (!chord) continue;
        const ca = Math.max(s0, chord[0]), cb = Math.min(s1, chord[1]); if (!(cb > ca)) continue;
        const Dx = L.x - eye[0], Dy = L.y - eye[1], Dz = L.z - eye[2];
        const t0 = Dx * rx + Dy * ry + Dz * rz, hh = Math.max(Math.sqrt(Math.max(Dx * Dx + Dy * Dy + Dz * Dz - t0 * t0, 0)), SCAT.rMin);
        const ta = Math.atan((ca - t0) / hh), tb = Math.atan((cb - t0) / hh), dth = (tb - ta) / CE_STEPS;
        for (let k = 0; k < CE_STEPS; k++) {
          const th = ta + (k + 0.5) * dth, ct = Math.cos(th), s = t0 + hh * Math.tan(th), w = hh / (ct * ct) * dth, Tv = Math.exp(-sig * s);
          if (!(s > 0)) continue;
          const Px = eye[0] + s * rx, Py = eye[1] + s * ry, Pz = eye[2] + s * rz;
          const I = trafficAt(L, beam, Px, Py, Pz); if (!(I > 0)) continue;
          const dx = Px - L.x, dy = Py - L.y, dz = Pz - L.z, r2 = dx * dx + dy * dy + dz * dz; if (!(r2 > 0)) continue;
          const r = Math.sqrt(r2), cos = -(dx * rx + dy * ry + dz * rz) / r, E = I / Math.max(r2, SCAT.rMin * SCAT.rMin);
          const v = sig * scatterPhase(cos) * E * Math.exp(-sig * r) * Tv * w;
          if (!Number.isFinite(v)) continue;
          out[0] += v * tint[0]; out[1] += v * tint[1]; out[2] += v * tint[2];
          // frenchie (wetBounce, 4-O ext A): the oncoming lamp mirrored in the road plane, same as the ladder's loop below
          const wb = p && p.look && p.look.wetBounce ? +p.look.wetness || 0 : 0;
          if (wb > 0) {
            const Im = trafficAt(L, beam, Px, Py, -Pz); if (!(Im > 0)) continue;
            const qz = Pz + L.z, q2 = dx * dx + dy * dy + qz * qz; if (!(q2 > 0)) continue;
            const qr = Math.sqrt(q2), wf = wetBounceW(qz, qr, wb, p.look);
            if (!(wf > 0)) continue;
            const cq = -(dx * rx + dy * ry + qz * rz) / qr, Eq = Im * wf / Math.max(q2, SCAT.rMin * SCAT.rMin);
            const vv = sig * scatterPhase(cq) * Eq * Math.exp(-sig * qr) * Tv * w;
            if (Number.isFinite(vv)) { out[0] += vv * tint[0]; out[1] += vv * tint[1]; out[2] += vv * tint[2]; }
          }
        }
        continue;
      }
      const N = HALO.steps, q = Math.pow(s1 / s0, 1 / N);
      for (let k = 0; k < N; k++) {
        const a = s0 * Math.pow(q, k), s = a * Math.pow(q, J), w = a * q - a, Tv = Math.exp(-sig * s);
        const Px = eye[0] + s * rx, Py = eye[1] + s * ry, Pz = eye[2] + s * rz;
        const I = trafficAt(L, beam, Px, Py, Pz), dx = Px - L.x, dy = Py - L.y, dz = Pz - L.z, r2 = dx * dx + dy * dy + dz * dz;
        if (I > 0 && r2 > 0) {   // the direct term gates only itself: the mirror below is lit where the direct beam is not (above an oncoming low beam's cut-off)
          const r = Math.sqrt(r2), cos = -(dx * rx + dy * ry + dz * rz) / r, E = I / Math.max(r2, SCAT.rMin * SCAT.rMin);
          const v = sig * scatterPhase(cos) * E * Math.exp(-sig * r) * Tv * w;
          if (Number.isFinite(v)) { out[0] += v * tint[0]; out[1] += v * tint[1]; out[2] += v * tint[2]; }
        }
        // frenchie (wetBounce, 4-O ext A): the oncoming lamp mirrored in the road plane — beam read toward the reflected point, march/r/phase at the mirror, Fresnel weight
        const wb = p && p.look && p.look.wetBounce ? wetnessOf(p.look) : 0;
        if (wb > 0) {
          const Im = trafficAt(L, beam, Px, Py, -Pz); if (!(Im > 0)) continue;
          const qz = Pz + L.z, q2 = dx * dx + dy * dy + qz * qz; if (!(q2 > 0)) continue;
          const qr = Math.sqrt(q2), wf = wetBounceW(qz, qr, wb, p.look);
          if (!(wf > 0)) continue;
          const cq = -(dx * rx + dy * ry + qz * rz) / qr, Eq = Im * wf / Math.max(q2, SCAT.rMin * SCAT.rMin);
          const vv = sig * scatterPhase(cq) * Eq * Math.exp(-sig * qr) * Tv * w;
          if (Number.isFinite(vv)) { out[0] += vv * tint[0]; out[1] += vv * tint[1]; out[2] += vv * tint[2]; }
        }
      }
    }
    return out;
  }
  // SD1 table (look.scatterMode 'table'): the CPU twin of the GPU table pass, for tests only. The ground, sky and object shaders read it
  // in place of inScatter. Scalar per bin (lampRGB multiplies after the lookup). Bins are K segments of the eye ray, edges log-spaced
  // from 0.5 m to S_MAX; segment 0 is [0, 0.5 m] (linear), the rest log-spaced. Unlike inScatter (which starts at s0 = min(1, S/4)), the
  // table integrates from 0, so near-eye scatter is included. The per-bin sample count is round(steps / K), at least 1.
  const TABLE = { K: 12, near: 0.5 };
  const tableEdge = (k, S = SCAT.S_MAX) => TABLE.near * Math.pow(S / TABLE.near, k / (TABLE.K - 1));   // k = 0..K-1; edge K-1 = S (the range; SCAT.S_MAX unless look.scatterRange)
  // SE3 near-eye fade (look.scatterNearFade, default 'on' in table mode): the integrand is weighted by smoothstep(1 m, 10 m, s).
  // Classic script, so the constants are copies of SCAT_FADE_S0 / SCAT_FADE_S1 in js/table-pace.js (the shader reads that file).
  // SF2 fade range (look.scatterNearFadeRange): copies of FADE_RANGES in js/table-pace.js. Saved scatterNearFade: on = medium, off = none.
  const NEAR_FADE_RANGES = { off: null, short: [0.5, 3], medium: [1.0, 10.0], long: [2.0, 20.0] };
  function nearFadeRangeOf(look) {
    const r = look && look.scatterNearFadeRange;
    if (typeof r === 'string' && Object.prototype.hasOwnProperty.call(NEAR_FADE_RANGES, r)) return NEAR_FADE_RANGES[r];
    return look && look.scatterNearFade === 'off' ? null : NEAR_FADE_RANGES.medium;
  }
  const nearFadeW = (s, S0, S1) => { const t = Math.min(1, Math.max(0, (s - S0) / (S1 - S0))); return t * t * (3 - 2 * t); };
  // NE near-eye bias (look.scatterNearBias, table mode): samples per bin. Off: round(steps / K) in every bin, at least 1 (the old count).
  // On (NE3, same total K * n): bins 0-1 and 9-11 get 1 sample, bins 2-3 (the grain at ~1.4-2.2 m) get 2, and bins 4-8 (2-26 m,
  // the road-view noise) share the rest, (12n - 9) / 5 each. Leftovers go to bins 5, 6, 7 first, then 4, 8.
  // When the budget is too small for that (n = 1, 16 steps: 12 - 9 < 5), every bin stays 1.
  function tableBinSteps(steps, bias) {
    const n = Math.max(1, Math.round((steps | 0) / TABLE.K)), out = new Array(TABLE.K).fill(n);
    if (!(Number(bias) > 0)) return out;
    const band = [4, 5, 6, 7, 8], rest = n * TABLE.K - 9;
    if (rest < band.length) return new Array(TABLE.K).fill(1);
    for (const k of [0, 1, 9, 10, 11]) out[k] = 1;
    out[2] = 2; out[3] = 2;
    const q = Math.floor(rest / band.length);
    let r = rest - q * band.length;
    for (const k of band) out[k] = q;
    for (const k of [5, 6, 7, 4, 8]) { if (r > 0) { out[k]++; r--; } }
    return out;
  }
  // NE3 slice override (look.scatterBinCounts, debug): exactly 12 comma-separated numbers, one per slice, each clamped to 0..64
  // (the shader loop bound, NE4). Returns the counts, or null for an empty or invalid string (then the next rule applies).
  const BIN_MAX = 64;
  function parseBinCounts(s) {
    if (typeof s !== 'string' || !s.trim()) return null;
    const parts = s.trim().split(',').map((p) => p.trim());
    if (parts.length !== TABLE.K || parts.some((p) => !/^-?\d+(\.\d+)?$/.test(p))) return null;
    return parts.map((p) => Math.min(BIN_MAX, Math.max(0, Math.floor(Number(p)))));
  }
  // NE4 quality presets (look.scatterQuality): the owner's hand-tuned slice counts, slice 0 first. Counts only; res and blur are untouched.
  // 'steps' (or anything unknown) is no preset: the global steps and near sampling decide.
  const QUALITY = {
    baseline: [1, 1, 1, 2, 2, 1, 1, 1, 1, 1, 1, 1],
    low: [1, 1, 1, 4, 4, 2, 2, 2, 1, 1, 1, 1],
    medium: [1, 1, 1, 8, 8, 8, 4, 4, 2, 2, 1, 1],
    high: [1, 1, 1, 32, 16, 8, 4, 4, 2, 2, 2, 1],
    max: [1, 1, 1, 64, 32, 16, 8, 8, 4, 4, 2, 2]
  };
  function qualityCounts(name) { return Object.prototype.hasOwnProperty.call(QUALITY, name) ? QUALITY[name].slice() : null; }
  // NE5 air beam levels (the top dropdown): each bundle sets these options together. The counts are the QUALITY preset of the same name.
  // scatter 16 is the on switch (the air beam also needs a finite visibility: the levels leave visibility alone). Bundles also clear
  // the debug slice text and near sampling, so the level's counts are the ones applied.
  const AIR_LEVELS = {
    baseline: { scatter: 16, scatterMode: 'table', scatterQuality: 'baseline', scatterRes: 'half', scatterBlur: 'strong', scatterCache: 'on', scatterCycle: 8, scatterCycleFade: 'on', scatterBinCounts: '', scatterNearBias: 0 },
    low: { scatter: 16, scatterMode: 'table', scatterQuality: 'low', scatterRes: 'half', scatterBlur: 'strong', scatterCache: 'on', scatterCycle: 8, scatterCycleFade: 'on', scatterBinCounts: '', scatterNearBias: 0 },
    medium: { scatter: 16, scatterMode: 'table', scatterQuality: 'medium', scatterRes: 'half', scatterBlur: 'mid', scatterCache: 'on', scatterCycle: 8, scatterCycleFade: 'on', scatterBinCounts: '', scatterNearBias: 0 },
    high: { scatter: 16, scatterMode: 'table', scatterQuality: 'high', scatterRes: 'full', scatterBlur: 'mid', scatterCache: 'on', scatterCycle: 8, scatterCycleFade: 'on', scatterBinCounts: '', scatterNearBias: 0 },
    max: { scatter: 16, scatterMode: 'table', scatterQuality: 'max', scatterRes: 'full', scatterBlur: 'off', scatterCache: 'on', scatterCycle: 8, scatterCycleFade: 'on', scatterBinCounts: '', scatterNearBias: 0 }
  };
  function airLevelBundle(name) { return Object.prototype.hasOwnProperty.call(AIR_LEVELS, name) ? Object.assign({}, AIR_LEVELS[name]) : null; }
  // Derived, never stored: scatter 0 is 'off'; options equal to one level's bundle are that level; anything else is 'custom'.
  function airLevelOf(o) {
    if (!(Number(o && o.scatter) > 0)) return 'off';
    for (const name of Object.keys(AIR_LEVELS)) {
      const b = AIR_LEVELS[name];
      if (Object.keys(b).every((k) => (typeof b[k] === 'number' ? (Number(o[k]) || 0) === b[k] : String(o[k] == null ? '' : o[k]) === b[k]))) return name;
    }
    return 'custom';
  }
  // OHQ (owner, 10-29): the oncoming headlamp scatter quality presets, low..max. Derived like airLevelOf: options equal to one level's bundle are that level, else 'custom'.
  // A level never sets trafficHalo (the on/off) or haloGain. The range keys (spawn, light, scatter range) are written by a level but not compared: the range row
  // is its own knob, so moving it does not turn the level 'custom'. Every level: jittered sampling, a shadow map per car (road + objects), cone pass 2, crest off.
  const HALO_EVERY = { haloJitter: 'jittered', trafficShadows: 'all', trafficShadowRoad: 'on', trafficShadowObjects: 'on', haloConePass: '2', haloConeAngle: 30, haloNearSub: 1, crestOcclusion: 'off' };
  const HALO_RANGE_KEYS = ['haloRange', 'trafficRange', 'trafficLightRange'];
  const lvl = (o) => Object.assign({}, HALO_EVERY, o);
  const HALO_LEVELS_B = {
    low: lvl({ haloCars: 2, haloBins: 6, haloDiv: 2, haloJitterAmount: 0.25, haloBlur: 'light', haloDepthBlur: 'light', scatterCull: 'fast', scatterCullEps: 0.01, shadowRes: '512x512', trafficShadowSoft: 'off', haloRange: 160, trafficRange: 160, trafficLightRange: '160' }),
    medium: lvl({ haloCars: 4, haloBins: 12, haloDiv: 2.8, haloJitterAmount: 0.25, haloBlur: 'light', haloDepthBlur: 'light', scatterCull: 'fast', scatterCullEps: 0.001, shadowRes: '512x512', trafficShadowSoft: 'off', haloRange: 250, trafficRange: 250, trafficLightRange: '250' }),
    high: lvl({ haloCars: 8, haloBins: 24, haloDiv: 2.8, haloJitterAmount: 0.25, haloBlur: 'light', haloDepthBlur: 'light', scatterCull: 'fast', scatterCullEps: 0.001, shadowRes: '512x512', trafficShadowSoft: '2x2', haloRange: 400, trafficRange: 400, trafficLightRange: '400' }),
    xhigh: lvl({ haloCars: 8, haloBins: 32, haloDiv: 1.4, haloJitterAmount: 1, haloBlur: 'light', haloDepthBlur: 'light', scatterCull: 'exact', shadowRes: '1024x1024', trafficShadowSoft: '3x3', haloRange: 400, trafficRange: 800, trafficLightRange: 'cars' }),
    max: lvl({ haloCars: 8, haloBins: 32, haloDiv: 1.4, haloJitterAmount: 0.25, haloBlur: 'off', haloDepthBlur: 'light', scatterCull: 'exact', shadowRes: '2048x1024', trafficShadowSoft: '3x3', haloRange: 400, trafficRange: 800, trafficLightRange: 'cars' }),
  };
  // A key a look does not set reads as its registry default (RF.Options, loaded first; the pin applies in tests). Fallback table for a bare Node load.
  const HALO_DEFAULTS = { haloBins: 24, haloDiv: 0, haloCars: 8, haloJitter: 'off', haloJitterAmount: 1, haloBlur: 'auto', haloDepthBlur: 'off', haloNearSub: 4, haloConePass: 'off', haloConeAngle: 30, trafficShadows: 'off', shadowRes: '1024x512', trafficShadowRoad: 'on', trafficShadowObjects: 'on', trafficShadowSoft: '2x2', scatterCull: 'exact', scatterCullEps: 0.05, crestOcclusion: 'off' };
  function haloLevelBundle(name) { return Object.prototype.hasOwnProperty.call(HALO_LEVELS_B, name) ? Object.assign({}, HALO_LEVELS_B[name]) : null; }
  function haloLevelOf(o) {
    const d = RF.Options && RF.Options.defaults ? RF.Options.defaults() : {}, v = (k) => (o && o[k] != null ? o[k] : k in d ? d[k] : HALO_DEFAULTS[k]);
    for (const name of Object.keys(HALO_LEVELS_B)) {
      const b = HALO_LEVELS_B[name];
      if (Object.keys(b).every((k) => HALO_RANGE_KEYS.includes(k) || (typeof b[k] === 'number' ? Number(v(k)) === b[k] : String(v(k)) === b[k]))) return name;
    }
    return 'custom';
  }
  // The counts the table pass uses (CPU twin and GPU). Precedence: valid debug text > quality preset > near sampling / global steps.
  function binCountsFor(steps, bias, s, quality) { return parseBinCounts(s) || qualityCounts(quality) || tableBinSteps(steps, bias); }
  function scatterTableBins(o, dir, jit, steps) {
    const lk = o.look || {}, ph = phaseOf(lk), sig = sigmaOf(lk), counts = binCountsFor(steps, lk.scatterNearBias, lk.scatterBinCounts, lk.scatterQuality), bins = new Float64Array(TABLE.K), S = scatRangeOf(lk);
    if (!(sig > 0)) return bins;
    const fr = nearFadeRangeOf(o.look || {});
    const eye = o.eye, lamps = o.lamps || [], dx = dir[0], dy = dir[1], dz = dir[2];
    const integrand = (s) => {
      const px = eye[0] + s * dx, py = eye[1] + s * dy, pz = eye[2] + s * dz; let f = 0;
      for (let i = 0; i < lamps.length; i++) {
        const L = lamps[i], qx = px - L[0], qy = py - L[1], qz = pz - L[2], r2 = qx * qx + qy * qy + qz * qz;
        if (!(r2 > 0)) continue;
        const r = Math.sqrt(r2), I = ownBeamAt(o, qx, qy, qz, L[1]);
        if (!(I > 0)) continue;
        const cos = -(qx * dx + qy * dy + qz * dz) / r, E = I / Math.max(r2, SCAT.rMin * SCAT.rMin);
        f += sig * scatterPhase(cos, ph) * E * Math.exp(-sig * r) * Math.exp(-sig * s) * (fr ? nearFadeW(s, fr[0], fr[1]) : 1);
      }
      // frenchie (wetBounce): road-plane mirrors of the own lamps, same per-point Fresnel weight as inScatter above
      const wb = lk.wetBounce ? wetnessOf(lk) : 0;
      if (wb > 0) for (let i = 0; i < lamps.length; i++) {
        const L = lamps[i], qx = px - L[0], qy = py - L[1], qz = pz + L[2], r2 = qx * qx + qy * qy + qz * qz;
        if (!(r2 > 0)) continue;
        const r = Math.sqrt(r2), w = wetBounceW(qz, r, wb, lk), I = ownBeamAt(o, qx, qy, -qz, L[1]);
        if (!(I > 0) || !(w > 0)) continue;
        const cos = -(qx * dx + qy * dy + qz * dz) / r, E = I * w / Math.max(r2, SCAT.rMin * SCAT.rMin);
        const v = sig * scatterPhase(cos, ph) * E * Math.exp(-sig * r) * Math.exp(-sig * s) * (fr ? nearFadeW(s, fr[0], fr[1]) : 1);
        if (Number.isFinite(v)) f += v;
      }
      return Number.isFinite(f) ? f : 0;
    };
    for (let k = 0; k < TABLE.K; k++) {
      const hi = tableEdge(k, S), lo = k === 0 ? 0 : tableEdge(k - 1, S), nk = counts[k];
      let acc = 0;
      for (let m = 0; m < nk; m++) {
        if (k === 0) { const ds = hi / nk, s = (m + jit) * ds; acc += integrand(s) * ds; }
        else { const a = lo * Math.pow(hi / lo, m / nk), b = lo * Math.pow(hi / lo, (m + 1) / nk), s = a * Math.pow(b / a, jit); acc += integrand(s) * (b - a); }
      }
      bins[k] = acc;
    }
    return bins;
  }
  // Cumulative value at distance d: linear from 0 to C_0 at the first edge, then linear in log d between edges; clamped beyond S_MAX.
  // gain (SF2, look.scatterGain via scatterGainOf) multiplies the lookup only; default 1.
  function scatterTableAt(bins, d, gain = 1, S = SCAT.S_MAX) {
    if (!(d > 0)) return 0;
    let C = 0, prevE = 0, prevC = 0;
    for (let k = 0; k < TABLE.K; k++) {
      C += bins[k]; const e = tableEdge(k, S);
      if (d <= e) return gain * (k === 0 ? C * d / e : prevC + (C - prevC) * Math.log(d / prevE) / Math.log(e / prevE));
      prevE = e; prevC = C;
    }
    return gain * C;
  }
  const veilStrength = (v) => glareStrength(v) > 0 ?(glareLevel(v) === 'dry-low' ? 0.5 : 1) : 0;
  function reflectionSources(objects, p) {
    const lamps = objects.filter((o) => o.headlamp || o.taillamp).map((o) => ({ x: o.x, y: o.y, z: o.z, cd: o.eyeCd === undefined ? o.emit[0] * Math.PI * o.r * o.r : o.eyeCd, rgb: o.taillamp ? [1, 0.03, 0.015] : o.beamTint ? [o.beamTint[0], o.beamTint[1], 0.93 * o.beamTint[2]] : [1, 1, 0.93] }));
    return p && p.surfaceSheen ? lamps.concat(surfaceSources(objects, p).slice(0, Math.max(0, 64 - lamps.length - (p.pointLights || []).length))) : lamps;
  }
  // Broadening the mirror image mostly along the viewing direction makes a road streak.
  // Cheap anisotropic mirror-lobe approximation, not a measured wet-pavement BRDF or ray-traced reflection.
  function wetLobe(dx, dy, dz, vx, vy, vz) {
    const rr = Math.hypot(dx, dy, dz), lx = dx / rr, ly = dy / rr, lz = dz / rr;
    let hx = lx + vx, hy = ly + vy, hz = lz + vz; const hl = Math.hypot(hx, hy, hz) || 1; hx /= hl; hy /= hl; hz /= hl;
    const vl = Math.hypot(vx, vy) || 1, along = (hx * vx + hy * vy) / vl, across = (-hx * vy + hy * vx) / vl;
    const F = 0.02 + 0.98 * (1 - Math.max(0, vz)) ** 5;
    return F * Math.exp(-0.5 * ((along / 0.23) ** 2 + (across / 0.025) ** 2)) * Math.max(0, hz) * 4 / (rr * rr);
  }
  // Wet-road sheen, physically based option (look.wetModel === 'ggx'). A real BRDF: anisotropic GGX (Trowbridge-Reitz)
  // distribution, Smith-GGX shadowing (anisotropic Lambda), Schlick Fresnel with F0 = 0.02 (water), on the road plane n = +z.
  // Returns f_r(l, v) * cos(theta_i) / r^2 per candela: the caller multiplies by the lamp's cd toward the road point,
  // so the result is radiance per cd exactly like wetLobe. d = point -> lamp (unnormalised), v = point -> eye.
  // Roughness is the named tunables below: alongAlpha across the view direction's streak (along the road), acrossAlpha across it.
  const WET_GGX = { alongAlpha: 0.25, acrossAlpha: 0.05, F0: 0.02 };
  // WETTUNE (11-30, Anya: the GGX tail falls off too slowly, the streak's bright part reaches the pole base): options wetAlong / wetAcross
  // (the two roughnesses) and wetTail ('ggx' | 'beckmann': Beckmann has a Gaussian-like tail, GGX a power-law one). null = the shipped values.
  // WETROUGH (12-01, option wetRoughDry; Anya: drier roads reflect less and give a wider, taller streak): both roughnesses scale by
  // k = 1 + (D - 1) x (1 - W), W the road wetness (not the dryStreaks floor): 1 at full wetness, D on a dry road. Capped at 1. Absent / 1 = the old values.
  const wetRoughK = (look) => { const D = +look.wetRoughDry; return D > 1 ? 1 + (D - 1) * (1 - wetnessOf(look)) : 1; };
  function wetTuneOf(look) {
    const fm = filmOf(look), k = wetRoughK(look) * (fm ? fm.r : 1), a = Math.min(1, (+look.wetAlong || WET_GGX.alongAlpha) * k), b = Math.min(1, (+look.wetAcross || WET_GGX.acrossAlpha) * k), beck = look.wetTail === 'beckmann';
    return a === WET_GGX.alongAlpha && b === WET_GGX.acrossAlpha && !beck ? null : { a, b, beck };
  }
  // WETTUNE: the streak gain (option wetGain) multiplies only the streak weight, like the wetness it rides on
  const wetGainOf = (look) => +look.wetGain > 0 ? +look.wetGain : 1;
  // Beckmann Smith Lambda (Walter et al. 2007 rational fit); s = alpha_projected * tan(theta)
  const lamBeck = (s) => { const c = 1 / Math.max(s, 1e-9); return c < 1.6 ? (1 - 1.259 * c + 0.396 * c * c) / (3.535 * c + 2.181 * c * c) : 0; };
  function wetGGX(dx, dy, dz, vx, vy, vz, aT, bT, beck) {
    const rr = Math.hypot(dx, dy, dz), lz = dz / rr, vr = Math.hypot(vx, vy, vz) || 1, ux = vx / vr, uy = vy / vr, uz = vz / vr;
    if (!(lz > 0) || !(uz > 0)) return 0;
    const lx = dx / rr, ly = dy / rr;
    // tangent frame: T along the horizontal part of the view direction (as wetLobe's 'along'), B = n x T, N = +z
    const hl0 = Math.hypot(ux, uy) || 1e-12, tx = ux / hl0, ty = uy / hl0, bx = -ty, by = tx;
    let hx = lx + ux, hy = ly + uy, hz = lz + uz; const hn = Math.hypot(hx, hy, hz) || 1; hx /= hn; hy /= hn; hz /= hn;
    const a = aT || WET_GGX.alongAlpha, b = bT || WET_GGX.acrossAlpha, ht = hx * tx + hy * ty, hb = hx * bx + hy * by;
    const e = (ht / a) ** 2 + (hb / b) ** 2 + hz * hz, D = beck ? (hz > 0 ? Math.exp(-((ht / a) ** 2 + (hb / b) ** 2) / (hz * hz)) / (Math.PI * a * b * hz ** 4) : 0) : 1 / (Math.PI * a * b * e * e);
    const lam = beck ? (wt, wb, wz) => lamBeck(Math.sqrt(a * a * wt * wt + b * b * wb * wb) / wz) : (wt, wb, wz) => (Math.sqrt(1 + (a * a * wt * wt + b * b * wb * wb) / (wz * wz)) - 1) / 2;
    const G = 1 / (1 + lam(hl0, 0, uz) + lam(lx * tx + ly * ty, lx * bx + ly * by, lz));   // Smith height-correlated approx. of G2 (Heitz form: 1/(1+Lv+Ll))
    const VoH = ux * hx + uy * hy + uz * hz, F = WET_GGX.F0 + (1 - WET_GGX.F0) * (1 - Math.max(0, VoH)) ** 5;
    // f = D F G / (4 NoL NoV); times NoL (irradiance cos term) / r^2 (inverse square) gives D F G / (4 NoV r^2)
    return D * F * G / (4 * uz * rr * rr);
  }
  // ---------------------------------------------------------------- exposure and tone mapping
  /* Scene-referred luminance → a display. Exposure modes:
   *   fixed — an absolute EV: EV 0 puts 10 cd/m² at display white, each stop doubles it. The same EV on two designs makes their
   *           brightness comparable (this is the mode for comparing).
   *   auto  — the geometric mean of the lit pixels goes to 18 % grey (+ the EV offset): every picture looks "exposed", so
   *           brightness differences between designs are hidden (this is the mode for looking).
   *   adapt — fixed reference white plus the central disability veil, recomputed as lamps approach.
   * Then an ACES-style filmic curve (Narkowicz fit) and the sRGB transfer. glare: capped bright pixels spread through a
   * Gaussian mixture (appearance); the separate Stiles–Holladay veil reduces contrast before mapping.                                           */
  const L_REF = 10;
  function exposureOf(res, opt) {
    const ev = opt.ev || 0;
    if (opt.mode === 'fixed' || opt.mode === 'adapt') return { k: Math.pow(2, ev) / L_REF, white: L_REF / Math.pow(2, ev) };
    let sum = 0, n = 0; const d = res.rgb;
    for (let q = 0; q < res.w * res.h; q++) { const y = lumaOf(d[3 * q], d[3 * q + 1], d[3 * q + 2]); if (y > 1e-4) { sum += Math.log(y); n++; } }
    const key = n ? Math.exp(sum / n) : 1, k = 0.18 * Math.pow(2, ev) / key;
    return { k, white: 1 / k, key };
  }
  // Eye adaptation, adapt mode only: the gain eases toward its target in stops (log2 of k). Glare arriving (k falls) takes
  // ADAPT_DOWN_S; glare leaving (k rises) takes ADAPT_UP_S. alpha = 1 - exp(-dt/tau), so the result does not depend on frame rate.
  // state = { k } from the last drawn frame, or null. dt = sim seconds since then. No state, dt < 0, or a seek (dt > ADAPT_SEEK_S)
  // snaps to target; dt = 0 (paused, or the same frame again) holds the state.
  const ADAPT_DOWN_S = 0.4, ADAPT_UP_S = 3, ADAPT_SEEK_S = 0.5;
  function adaptStep(state, target, dt, taus) {   // taus: { down, up } seconds (the glare model's knobs); absent = ADAPT_DOWN_S / ADAPT_UP_S
    if (!state || !(state.k > 0) || !(target > 0) || !(dt >= 0) || dt > ADAPT_SEEK_S) return { k: target };
    if (dt === 0) return { k: state.k };
    const tau = target < state.k ? (taus ? taus.down : ADAPT_DOWN_S) : (taus ? taus.up : ADAPT_UP_S), a = 1 - Math.exp(-dt / tau), l0 = Math.log2(state.k);
    return { k: Math.pow(2, l0 + (Math.log2(target) - l0) * a) };
  }
  // EYE (option eyeModel, 12-26, Anya: heavy glare must not hide itself, recovery is slower and not one curve). Everything in stops (log2) below the glare-free gain.
  // The scene: the eye makes up for only `share` of the veil. That loss sits in two parts, a quick one and a slow one that fills slowly, so a short flash leaves little of it
  // and a long one a tail. TUNING values, not measured. The glare: its own gain. It ends at `comp` of the scene's loss and gets there over `hold` seconds, so a stronger
  // lamp always shows a bigger haze. That is a display correction: in a real eye the two dim together, but a screen cannot dazzle.
  // fog = light the eye adapts to in full, as before. state = { b, f, s, g } or null (settled at once). Returns { b, f, s, g, k, kg }.
  const EYE_LOSS = { fast: { part: 0.6, down: 0.4, up: 2 }, slow: { part: 0.4, down: 4, up: 12 }, glareUp: 2 };
  function eyeStep(state, white0, veil, fog, opt, dt) {
    const W = white0 + Math.max(0, fog || 0), v = opt.share * Math.log2((W + Math.max(0, veil)) / W), to = { b: Math.log2(W / white0), f: EYE_LOSS.fast.part * v, s: EYE_LOSS.slow.part * v, g: opt.comp * v };
    const snap = !state || !(dt >= 0) || dt > ADAPT_SEEK_S, go = (k, down, up) => (snap ? to[k] : to[k] + (state[k] - to[k]) * Math.exp(-dt / (to[k] > state[k] ? down : up)));
    const b = go('b', ADAPT_DOWN_S, ADAPT_UP_S), f = go('f', EYE_LOSS.fast.down, EYE_LOSS.fast.up), s = go('s', EYE_LOSS.slow.down, EYE_LOSS.slow.up), g = Math.min(go('g', Math.max(0.05, opt.hold), EYE_LOSS.glareUp), f + s);
    return { b, f, s, g, k: Math.pow(2, -(b + f + s)) / white0, kg: Math.pow(2, -(b + g)) / white0 };
  }
  const eyeOptOf = (o) => (o && o.eyeModel === 'on' ? { share: Number.isFinite(+o.eyeShare) ? +o.eyeShare : 0.6, comp: Number.isFinite(+o.glareComp) ? +o.glareComp : 0.5, hold: +o.glareHold > 0 ? +o.glareHold : 4 } : null);
  // DRIVER AGE (option driverAge, 12-26): how much more light the eye scatters than at 25, from CIE 146 at 5 degrees (1.27 at 50, 1.81 at 65, 3.4 at 85). 0 = not set.
  const psi146 = (t, age, p) => 10 / (t * t * t) + (5 / (t * t) + 0.1 * p / t) * (1 + Math.pow(age / 62.5, 4)) + 2.5e-3 * p;
  const ageGlare = (o) => (o && +o.driverAge > 0 ? psi146(5, +o.driverAge, 0.5) / psi146(5, 25, 0.5) : 1);
  // ---- glare model (hdr-spike port, 11-27). The knobs and presets live in the registry (RF.Options.GLARE_PARAMS / GLARE_MODELS).
  // glareModelGPU(o) is what the WebGL final pass reads: null = no model (the drive as before). tonemap below (the no-WebGL2 fallback and the CPU still) ignores the model.
  // Veil psi(θ) per lux, θ in degrees: Stiles–Holladay 10/θ², or CIE 146:2002 general (Bará & Bao-Varela 2023, arXiv 2212.09103, eq. 2):
  //   10/θ³ + (5/θ² + 0.1p/θ)·[1 + (A/62.5)⁴] + 2.5e-3·p, valid 0.1° to 100°.
  const gmAgeF = (age) => 1 + Math.pow(age / 62.5, 4);
  function veilPsi(thDeg, gp) {
    const t = Math.max(gp.gmVeilFloor, thDeg);
    if (gp.gmVeilLaw !== 'cie146') return 10 / (t * t);
    return 10 / (t * t * t) + (5 / (t * t) + 0.1 * gp.gmPigment / t) * gmAgeF(gp.gmAge) + 2.5e-3 * gp.gmPigment;
  }
  // the scalar veil (E only) straight ahead under the model's formula: adapt exposure reads it with a model on (veilAt otherwise)
  function veilModelAt(dir, sources, gp) {
    let L = 0; for (const q of sources || []) { const th = Math.acos(Math.max(-1, Math.min(1, dir[0] * q[0] + dir[1] * q[1] + dir[2] * q[2]))) / D2R; L += veilPsi(th, gp) * q[3]; } return gp.ageK ? L * gp.ageK : L;
  }
  const GM_BINS = 4096;
  const mulberry32 = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  // Starburst table (the spike's spikeTable): per polar-angle bin (running sum of amplitude, length factor), so the shader can average over any arc.
  function spokeTable(gp) {
    const rnd = mulberry32(Math.round(gp.gmSpikeSeed) * 2654435761), n = Math.round(gp.gmSpikeCount), w = gp.gmSpikeWidth * D2R;
    const spokes = Array.from({ length: n }, () => ({ phi: rnd() * 2 * Math.PI, a: 0.3 + 0.7 * rnd() * rnd(), l: 1 - gp.gmSpikeLenJit * rnd() }));
    const t = new Float32Array(2 * GM_BINS), baseLen = 0.35;
    for (let b = 0; b < GM_BINS; b++) {
      const phi = (b + 0.5) / GM_BINS * 2 * Math.PI; let amp = gp.gmSpikeBase, lw = gp.gmSpikeBase * baseLen;
      for (const sp of spokes) { let d = phi - sp.phi; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); const g = sp.a * Math.exp(-(d / w) * (d / w)); amp += g; lw += g * sp.l; }
      t[2 * b] = amp; t[2 * b + 1] = amp > 0 ? lw / amp : 1;
    }
    for (let b = 1; b < GM_BINS; b++) t[2 * b] += t[2 * (b - 1)];
    return t;
  }
  const spokeKey = (gp) => [gp.gmSpikeSeed, gp.gmSpikeCount, gp.gmSpikeWidth, gp.gmSpikeLenJit, gp.gmSpikeBase].join('|');
  // The resolved model for one frame, or null. reduced: reduced motion is on (tail and starburst off: the safe choice, Anya 11-27).
  function glareModelGPU(o, reduced) {
    const Opt = RF.Options; if (!Opt || !Opt.glareModelOf || Opt.glareModelOf(o) === 'current') return null;
    const gp = Opt.glareParamsOf(o);
    if (+o.driverAge > 0) { if (gp.gmVeilLaw === 'cie146') gp.gmAge = +o.driverAge; else { gp.ageK = ageGlare(o); gp.gmVeilStr *= gp.ageK; gp.gmTailGain *= gp.ageK; } }   // the CIE formula has its own age term; the others are scaled
    return { gp, veil: { off: 0, physical: 1, perceptual: 2 }[gp.gmVeil] || 0, tail: gp.gmTail && !reduced, spike: gp.gmSpike && !reduced, bloom: !!gp.gmBloom,
      taus: { down: gp.gmAdaptDown, up: gp.gmAdaptUp }, spokeKey: spokeKey(gp) };
  }
  const aces =(x) => { x = x < 0 ? 0 : x; const y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14); return y > 1 ? 1 : y; };
  const srgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  // Four equal-energy Gaussian bands at logarithmically spaced angular scales: their
  // normalized 2D peaks scale as 1/sigma², approximating the CIE 146 theta^-2 tail.
  // This is a visual approximation, not a fitted/calibrated CIE PSF; rain is an artistic level.
  const GLARE_BANDS = [1, 2, 4, 8], GLARE_WEIGHT = 0.0075;
  const glareSigma = (w, fov) => Math.max(0.35, 1.5 * w / 640 * Math.tan(Math.PI / 6) / Math.tan((fov || 60) * D2R / 2));
  function resample(src, w, h, W, H) {
    const out = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const xx = (x + 0.5) * w / W - 0.5, yy = (y + 0.5) * h / H - 0.5, ix = Math.floor(xx), iy = Math.floor(yy), fx = xx - ix, fy = yy - iy;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) for (let c = 0; c < 3; c++) out[3 * (y * W + x) + c] += src[3 * (Math.max(0, Math.min(h - 1, iy + j)) * w + Math.max(0, Math.min(w - 1, ix + i))) + c] * (i ? fx : 1 - fx) * (j ? fy : 1 - fy);
    } return out;
  }
  function reduce(src, w, h, W, H) {
    const out = new Float32Array(W * H * 3), nx = Math.ceil(w / W), ny = Math.ceil(h / H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) for (let c = 0; c < 3; c++) out[3 * (y * W + x) + c] += src[3 * (Math.min(h - 1, y * ny + j) * w + Math.min(w - 1, x * nx + i)) + c] / (nx * ny);
    return out;
  }
  function gaussian(src, w, h, sigma) {
    const rad = Math.ceil(3 * sigma), tmp = new Float32Array(src.length), out = new Float32Array(src.length), weights = Array.from({ length: 2 * rad + 1 }, (_, i) => Math.exp(-0.5 * ((i - rad) / sigma) ** 2)), norm = weights.reduce((a, b) => a + b, 0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let i = -rad; i <= rad; i++) for (let c = 0; c < 3; c++) tmp[3 * (y * w + x) + c] += src[3 * (y * w + Math.max(0, Math.min(w - 1, x + i))) + c] * weights[i + rad] / norm;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let i = -rad; i <= rad; i++) for (let c = 0; c < 3; c++) out[3 * (y * w + x) + c] += tmp[3 * (Math.max(0, Math.min(h - 1, y + i)) * w + x) + c] * weights[i + rad] / norm;
    return out;
  }
  function tonemap(res, opt) {
    opt = opt || {}; const ex = exposureOf(res, opt), w = res.w, h = res.h, n = w * h, lin = new Float32Array(3 * n);
    const vs = veilStrength(opt.glare), sources = opt.sources || [], tanH = Math.tan((res.hfov || 60) * D2R / 2), tanV = tanH * h / w;
    if (opt.mode === 'adapt') { const white = L_REF / Math.pow(2, opt.ev || 0) + vs * veilAt([1, 0, 0], sources); ex.k = 1 / white; ex.white = white; }
    for (let q = 0; q < n; q++) {
      let veil = [0, 0, 0];
      if (vs && sources.length) { const dy = -(2 * (q % w + 0.5) / w - 1) * tanH, dz = (1 - 2 * (Math.floor(q / w) + 0.5) / h) * tanV, rr = Math.hypot(1, dy, dz), v = veilRGBAt([1 / rr, dy / rr, dz / rr], sources); veil = [vs * v[0], vs * v[1], vs * v[2]]; }
      for (let c = 0; c < 3; c++) lin[3 * q + c] = (res.rgb[3 * q + c] + veil[c]) * ex.k;
    }
    const gl = glareStrength(opt.glare);
    if (gl > 0) {
      let src = new Float32Array(3 * n), W = w, H = h;
      for (let q = 0; q < 3 * n; q++) src[q] = brightCap(res.rgb[q] * ex.k);
      for (const factor of GLARE_BANDS) {
        const bw = Math.max(1, Math.ceil(w / (2 * factor))), bh = Math.max(1, Math.ceil(h / (2 * factor)));
        src = reduce(src, W, H, bw, bh); W = bw; H = bh;
        const b = resample(gaussian(src, W, H, glareSigma(w, res.hfov)), W, H, w, h); for (let q = 0; q < 3 * n; q++) lin[q] += gl * GLARE_WEIGHT * b[q];
      }
    }
    const px = new Uint8ClampedArray(4 * n);
    for (let q = 0; q < n; q++) { px[4 * q] = Math.round(255 * srgb(aces(lin[3 * q]))); px[4 * q + 1] = Math.round(255 * srgb(aces(lin[3 * q + 1]))); px[4 * q + 2] = Math.round(255 * srgb(aces(lin[3 * q + 2]))); px[4 * q + 3] = 255; }
    return { px, k: ex.k, white: ex.white, key: ex.key };
  }

  RF.Drive = { filmOf, filmK, bounceWetOf, drySoftOf, dryFloor, EYE_LOSS, eyeStep, eyeOptOf, ageGlare, CAR_BEAM, mergeFarPairs, STREAK_LIMIT, streakLimitOf, streakPick, glarePick, get streakHold() { return HOLD; }, resetStreakHold() { HOLD = null; }, hasLight, mergeSameWay, ellipseOf, mergeEllipses, ELL_K, WEATHER, weatherOf, visOf, phaseOf, veilPsi, veilModelAt, spokeTable, spokeKey, GM_BINS, glareModelGPU, reducedMotion, SHEEN_IDS, OWN_STREAK_IDS, wetBounceW, surfSOf, surfKOf, dryStreakFloorOf, inScatter, scatterTableBins, scatRangeOf, haloRangeOf, SCAT_RANGE, glareEmitter, sourceRGB, veilRGBAt, lampConeOn, lampEyeCd, lightVisible, haloLevelOf, haloLevelBundle, HALO_LEVELS_B, HALO_DEFAULTS, HALO_RANGE_KEYS, wetnessOf, sigmaOf, wetnessLevels, cornerAt,ownBeamAt, occluded, dipState, AUTO, eyeFor, autoHighSense, autoHighStep,TRAFFIC_CARS, TRAFFIC_RANGE, SURFACE_SOURCES, trafficBeam, trafficSources, trafficAt, trafficPickOf, trafficPickIndexOf, trafficAtlasPool, dipFraction, dipTables, weightedPick, trafficBeamFields, unitTint, beamAt, surfaceSources, Headlamp, GLARE, GLARE_BANDS, GLARE_WEIGHT, glareSigma, glareLevel, capGlare, glareStrength, brightCap, glareSources, veilAt, inScatter, trafficHalo, haloN, HALO, scatterPhase, scatterJitter, SCAT, scatterTableBins, tableBinSteps, parseBinCounts, binCountsFor, qualityCounts, airLevelBundle, airLevelOf, scatterTableAt, TABLE,veilStrength, reflectionSources, wetLobe, wetGGX, WET_GGX, wetTuneOf, wetRoughK, wetGainOf, markingTuneOf, markCover, MARK_FADE_MEAN, wetPatchAt, wetPatchMat, dryLobeOf, dryGGX, DRY_SURF, rippleAt, RP_L, RW_L, RW_T, tiltLobe, streakBlocked, streakShare, streakVisible, streakGlare, MAT_DEF, MAT_KEYS, materials, lutFrom, lutAt, withHigh, hvFast, hv: () => [HV0, HV1], covLat, covLon, laneMarkings, boundOf, hitObj, hit: () => ({ n: [NX, NY, NZ], u: HU, face: HF, scale: HSCALE }), render, probe, lumaOf, exposureOf, adaptStep, ADAPT_DOWN_S, ADAPT_UP_S, ADAPT_SEEK_S, tonemap, L_REF };
})(typeof globalThis !== 'undefined' ? globalThis : this);
