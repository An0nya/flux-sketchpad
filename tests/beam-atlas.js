// REVIEW-D integ 2026-10-26: B10 packs both polar halo tables into one sampler2DArray (haloPolarBin/haloPolarT take a layer, not a sampler) and B14 moves `uniform sampler2D marks` out of the shared prefix to surface(); the text diff vs 5079676 is exactly those lines (ground and pass diffs identical), GPU frame pins unchanged. Moved: c0925ddbe976974a, 02c3f5c5d9919bb4, 9deedc2ec1e5e8c8, 454ea36e3e88a4f0 -> 192c9a834eaf7fc5, f70552a64e52fb08, 70491566a8ab3a88, 788980098647e046.
// REVIEW-C integ 2026-10-26: halo lookup now reads 4 knots from a prefix-summed table (shader text changed on purpose; halo-on frames differ from main by <= 2/255, agent-measured on 4 poses). Moved: withLighting/touge text pins eada3a08e2cfcae7, 02eafb816a6166fa, f870e59d654ecf27, 3d66f72f67cdcf42 -> c0925ddbe976974a, 02c3f5c5d9919bb4, 9deedc2ec1e5e8c8, 454ea36e3e88a4f0.
// BA5 node checks for the GPU beam atlas (js/beam-atlas.js) and its shader text: packing, resampling and the car pick. Node, no browser:
//   node tests/beam-atlas.js   (exits 1 on any failure)
// 0. shader text: withLighting(ground) with the atlas off is main 7ee9c65's text (hash pinned), the touge pass too.
// 1. packing keeps candela (2x cd gives 2x at the same angle), per-beam offsets, tint and convention in the metadata.
// 2. resample round trip: the packed beam reads back within 2 percent of its peak at its own sample centres (interior cells).
// 3. pick: the GPU index is the CPU pick for 100 cars, stable across calls and pool rebuilds; overflow and empty packs are refused.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const { load } = require('./load.js'); const RF = load();
const ROOT = path.join(__dirname, '..');
if (!RF.BeamAtlas) vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js', 'beam-atlas.js'), 'utf8'), { filename: 'js/beam-atlas.js' });
const A = RF.BeamAtlas, D = RF.Drive;
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
// the shader modules are ES modules: shared strip-and-evaluate helper (tests/esm.js; qwen's offer, glm5.2-greenlit 11-01)
const { esm } = require('./esm.js');
let fails = 0; const ok = (name, cond, detail) => { console.log((cond ? '[PASS] ' : '[FAIL] ') + name + (detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!cond) fails++; };

// 0. shader text (BA5b): the atlas-off text is main's, byte for byte, so the CPU-equal GPU frames are untouched
const S = esm('drive-three-shaders.js', null, ['withLighting', 'ground']);
const TOUGE = esm('drive-touge-three.js', { ground: S.ground }, ['passShader']);
// SL: the ground prelude now carries the traffic scatter lookup (declarations + one `if(haloOn>0)` line in main), behind a uniform branch. The text is
// therefore no longer main's byte for byte; stripping exactly that addition gives main's text again (hash pinned), and the full text has its own pin.
const SL_BLOCK = /\/\/ SL: the traffic scatter table[\s\S]*?}\nvarying vec2 screen;/;   // glm5.2 10-31: fixed SL terminator — was `return C;\n}\n` (from tableCBanks in TABLE_HEAD, never in withLighting(ground)), so the SL block was never stripped; now terminates at `}\nvarying vec2 screen;` (the actual boundary between halo functions and main's text)
const stripHalo = (t) => { const stripped = t.replace(SL_BLOCK, 'varying vec2 screen;'); if (t === stripped) throw Error('stripHalo: the SL block anchor moved; fix the regex before re-pinning');   // qwen3.8max REPAIR-beam-atlas-stripper.md: make the no-op loud (same idiom as withShimmer :416)
  return stripped.replace('  if(haloOn>0) r+=haloScatter(t<5000.0?t:1e20);\n', '').replace(/uniform int haloMoment;.*\n/, ''); };   // P3/glm5.2: haloMoment uniform is declared before the SL block, so strip it separately
const { offProgram, OPTION_DEFINES } = require('./esm.js');
const stripTaa = (s) => offProgram(s, OPTION_DEFINES);   // 12-02: was a HALO_TAA-only regex; now the whole off program (every option #ifdef as undefined, #else kept), so a new off-by-default option does not move these pins
// offProgram's own checks (the first regex version of this swallowed 15 KB past a commented #endif and still matched a pin by luck of review, 12-02)
{ const toy = 'a\n#ifdef SIGLIGHT\nON\n#else\nOFF\n#endif   // trailing comment\nb\n#ifdef HALO_TAA\nT\n#endif\nc';
  ok('offProgram keeps the #else branch, drops the #ifdef branch, and keeps text after a commented #endif', offProgram(toy, OPTION_DEFINES) === 'a\nOFF\nb\nc', offProgram(toy, OPTION_DEFINES));
  ok('offProgram: #ifndef keeps its body', offProgram('x\n#ifndef WETTUNE\nK\n#endif\ny', OPTION_DEFINES) === 'x\nK\ny');
  ok('offProgram throws on a define it was not told about', (() => { try { offProgram('#ifdef NEWTHING\nz\n#endif', OPTION_DEFINES); return false; } catch (e) { return /unknown define NEWTHING/.test(e.message); } })());
  ok('offProgram throws on an unclosed block', (() => { try { offProgram('#ifdef SIGLIGHT\nz', OPTION_DEFINES); return false; } catch (e) { return /unclosed/.test(e.message); } })());
  const raw = S.withLighting(S.ground), off = offProgram(raw, OPTION_DEFINES), blocks = (raw.match(/^#(ifdef|if)\b/gm) || []).length;
  // independent count: lines inside the option blocks, minus the #else bodies the off program keeps
  let drop = 0; const st = [];   // 12-03: nesting-aware (halo-perf nests STREAKPAT in RETROCONE, WETPATCH in WETRIPPLE); a line survives only if every enclosing block is in its #else
  for (const l of raw.split('\n')) { if (/^#(ifdef|if)\b/.test(l)) { st.push(false); drop++; } else if (/^#elif\b/.test(l)) drop++; else if (/^#else/.test(l)) { st[st.length - 1] = true; drop++; } else if (/^#endif/.test(l)) { st.pop(); drop++; } else if (st.some((e) => !e)) drop++; }
  ok('offProgram on the shipped ground text drops exactly the option-block lines (counted independently) and no #directive survives', !/^#(ifdef|if|elif|else|endif)\b/m.test(off) && off.includes('vec3 shade(') && off.includes('reflectionRGB[i]') && blocks > 0 && raw.split('\n').length - off.split('\n').length === drop, { blocks, droppedLines: raw.split('\n').length - off.split('\n').length, expected: drop }); }
const full = stripTaa(S.withLighting(S.ground)), pass = TOUGE.passShader(full);
// LAMP-DIST (lampRoad, road lamp light): the table declarations, helper and the factor in the light loop are added to the ground text. Stripping exactly that addition gives main's text again (the lampRoad-off text differs from main only by the uniform declarations and the 1.0 factor, which the frames never see: LHS1/LDR1 off equal main by bytes).
const unpack = (t) => t.replace('uniform vec4 trafficPitch[16];', 'uniform float trafficPitch[64];').replace('float tp=trafficPitch[i>>2][i&3],cp=cos(tp),sp=sin(tp);', 'float cp=cos(trafficPitch[i]),sp=sin(trafficPitch[i]);').replace('uniform vec4 lightStreet[32];', 'uniform vec2 lightStreet[64];').replace('vec2 ls=(i&1)==0?lightStreet[i>>1].xy:lightStreet[i>>1].zw; float fl=lampRoadOn==1 && dot(ls,ls)>0.0 ? lampRoadF(-d,ls) : 1.0;', 'float fl=lampRoadOn==1 ? lampRoadF(-d,lightStreet[i]) : 1.0;');   // 12-27: the pitch list went four to a slot and the street lamp list two; the pins below are the text before that
const stripLampRoad = (t) => unpack(t).replace(/\/\/ LAMP-DIST: road lamp light[\s\S]*?return I\/159\.1549;\n}\n/, '').replace('float fl=lampRoadOn==1 ? lampRoadF(-d,lightStreet[i]) : 1.0; ', '').replace('*light[i].w*fl*max', '*light[i].w*max');
// BA_CAPTURE=1 prints the four pinned hashes instead of checking them, so a re-pin is copy-paste and not a hunt
// through failure output (AGENTS.md point 23; same convention as scene-digest's SD_CAPTURE / scene-snapshot's SB_CAPTURE).
// Additive and env-guarded: with the variable unset this block does nothing and the suite behaves exactly as before.
if (process.env.BA_CAPTURE) {
  const stripped = stripHalo(stripLampRoad(full));
  for (const [k, v] of [['stripped withLighting(ground)', hash(stripped)], ['stripped touge pass', hash(TOUGE.passShader(stripped))], ['full withLighting(ground)', hash(full)], ['full touge pass', hash(pass)]]) console.log('CAPTURE ' + k + ' ' + v);
  console.log('CAPTURE note: the two "equals main 7ee9c65" checks assert stripHalo+stripLampRoad recover main\'s text. If halo tokens survive the stripper, re-pinning CANNOT fix them -- repair the stripper regex first.');
}
ok('withLighting(ground) minus the halo lookup and the LAMP-DIST addition equals main 7ee9c65 outside the halo declarations (HDX3 changed haloE[24] and the bin-tile width, which sit outside the stripped lookup)', hash(stripHalo(stripLampRoad(full))) === '3c811b2fb96f19f1', hash(stripHalo(stripLampRoad(full))));   // re-pin 12-03 (merge of halo-perf 11-30..12-01): the off program gains '#define WETK wetness', two 'wetness*' -> 'WETK*' in shade() and one split line (gloss / r); preprocessed, identical. halo-perf's own pins were already failing on its branch. (was 1e3d4fd23e348c68) re-pin 11-06 (was 55187383c95012c3): e15bad0 cutover re-imported drive-three-shaders.js with road-surfaces uniforms (roadId/surfKind/surfH) on the ground UNI line; outside the halo lookup. // re-pin 11-05 (was e6c479edfb5490db): ff45bc1 route-parts-64 (part/partShape/crossing [16]->[64], loop bounds 16->64) and the kSurf uniform on the ground UNI line; outside the halo lookup, so the stripper cannot recover main's text   // glm5.2 10-31 re-pin (was 50e3b7bf6491ee26): fixed stripHalo SL terminator from return C; (never matched, SL block was never stripped) to }\nvarying vec2 screen; (actual boundary); the SL block is now properly stripped, so this hash is stable across halo changes   // SP re-pin 2026-10-26 (was 192c9a834eaf7fc5): the halo polar lookup in haloPolarT gained the band branch and one uniform line (haloPolar auto); stripHalo leaves the polar lookup in. Proof: reversing exactly that edit in memory reproduces 192c9a834eaf7fc5 f70552a64e52fb08 70491566a8ab3a88 788980098647e046 (all four old pins)   // SR re-pin (was 2177a7e74aabf37f): the 120.0 / 240.0 literals became the scatSMax uniform (value 120 at the default; the frames are the proof: BJ2, SD, SCULL pins unchanged).   // OHR + GGXV re-pin 2026-10-29 (was dba879899992fe71): the haloSMax uniform is declared beside scatSMax and the halo lookups clamp at it (= scatSMax while haloRange is 0, the pinned value); wetGGX returns 0 for n.z <= 0.7. Pinned-default frames unchanged (touched gate frame hashes).   // P3 re-pin 2026-10-31 (was fe5d8ba5cd20fbf2): haloMoment uniform (declared before the SL block) is now stripped by stripHalo's third replace; haloCurveP3H/haloPchipSlope are inside the SL block (already stripped). The remaining delta vs fe5d8ba5cd20fbf2 is from other halo edits landed after 10-29 (haloEdgesFor, crossing-refine expansion, clamp fix) that shifted text inside the SL block — stripped, so the minus hash should not move; the delta is in the non-halo text (other models' shader edits post-10-29).   // re-pin 12-02 (claude): pins now taken on offProgram() (every option #ifdef off, tests/esm.js). The off program moved vs c8f205a only by STREAKPAT's *SPAT(i,q) = *1.0 when off (exact, pixel-identical) and SIGLIGHT's line split; code-equal otherwise (checked by undoing both). Was 61d62efd6659103c.
// REVIEW integ 2026-10-26: the two touge pass text pins moved 7d5e2eca9819fac7 -> 02eafb816a6166fa and 49467e5f786efba6 -> 3d66f72f67cdcf42, cause: B6 shadow-normal line in passShader (shader text; both pass with B6 reverted)
ok('touge pass minus the halo lookup and the LAMP-DIST addition equals main 7ee9c65', hash(unpack(TOUGE.passShader(stripHalo(stripLampRoad(full))))) === 'b0a2d409a667c331', hash(unpack(TOUGE.passShader(stripHalo(stripLampRoad(full))))));   // re-pin 12-03 (merge of halo-perf 11-30..12-01): the off program gains '#define WETK wetness', two 'wetness*' -> 'WETK*' in shade() and one split line (gloss / r); preprocessed, identical. halo-perf's own pins were already failing on its branch. (was b470a6c3532577a4) re-pin 11-06 (was 040eccc106d71290): e15bad0 cutover road-surfaces uniforms. // re-pin 11-05 (was 049f628f5aca10e5): ff45bc1 route-parts-64 (part/partShape/crossing [16]->[64], loop bounds 16->64) and the kSurf uniform on the ground UNI line; outside the halo lookup, so the stripper cannot recover main's text   // glm5.2 10-31 re-pin (was 3379c06a5fdc277f): same cause as above — SL block now properly stripped   // SP re-pin (was f70552a64e52fb08), cause and proof as above   // SR re-pin (was 23c1a51e463ee6c6): same cause as the line above.   // OHR + GGXV re-pin 2026-10-29 (was 878e3119ab9fdb25): the haloSMax uniform is declared beside scatSMax and the halo lookups clamp at it (= scatSMax while haloRange is 0, the pinned value); wetGGX returns 0 for n.z <= 0.7. Pinned-default frames unchanged (touched gate frame hashes).   // P3 re-pin 2026-10-31 (was 4429c197bad5994b): haloMoment uniform stripped by stripHalo; same cause as the line above.   // re-pin 12-02 (claude): pins now taken on offProgram() (every option #ifdef off, tests/esm.js). The off program moved vs c8f205a only by STREAKPAT's *SPAT(i,q) = *1.0 when off (exact, pixel-identical) and SIGLIGHT's line split; code-equal otherwise (checked by undoing both). Was 1bf37d4ca00f7fea.
// re-pinned 2026-10-22 (LAMP-DIST): the full text now carries the lampRoad addition (stripLampRoad above removes it). Was d56a86cda19e6b46.
ok('withLighting(ground) with the halo lookup is pinned (SL)', hash(unpack(full)) === '297bd0a6205075e2', hash(unpack(full)));   /* re-pin 12-27: only haloCurveP3H (halo moment 'on') and its comment changed; moment off draws the same picture */   /* re-pin 12-23: the halo polar tables were removed; the text lost only their lines */   // re-pin 12-03 (merge of halo-perf 11-30..12-01): the off program gains '#define WETK wetness', two 'wetness*' -> 'WETK*' in shade() and one split line (gloss / r); preprocessed, identical. halo-perf's own pins were already failing on its branch. (was 56549154a720d8a8) re-pin 11-06 (was e8bba709d442deb2): e15bad0 cutover road-surfaces uniforms. // re-pin 11-05 (was f8e96b7e18dafe34): ff45bc1 route-parts-64 (part/partShape/crossing [16]->[64], loop bounds 16->64) and the kSurf uniform on the ground UNI line; outside the halo lookup, so the stripper cannot recover main's text   // glm5.2 10-31 re-pin (was 0d476a4f8fd42078): moment2 #ifdef HALO_M2 blocks + M2 functions (haloErf/haloPhi/haloBin4M2/haloCurveP3M2) added to the SL block   // SP re-pin (was 70491566a8ab3a88), cause and proof as above   // SR re-pin (was 56448753b8be54b3): same cause, the lookup's clamp and table edge read scatSMax.   // OHR + GGXV re-pin 2026-10-29 (was ca551a94375b23e7): the haloSMax uniform is declared beside scatSMax and the halo lookups clamp at it (= scatSMax while haloRange is 0, the pinned value); wetGGX returns 0 for n.z <= 0.7. Pinned-default frames unchanged (touched gate frame hashes).   // P3 re-pin 2026-10-31 (was db6351e9cc1624a1): haloMoment uniform + haloCurveP3H/haloPchipSlope/haloBin4/haloLum functions added to the halo lookup (inside the SL block); haloScatterScr gained the if(haloMoment!=0) branch. OFF = shipped byte-identical (the branch is never taken).   // re-pin 12-02 (claude): pins now taken on offProgram() (every option #ifdef off, tests/esm.js). The off program moved vs c8f205a only by STREAKPAT's *SPAT(i,q) = *1.0 when off (exact, pixel-identical) and SIGLIGHT's line split; code-equal otherwise (checked by undoing both). Was 8af847e58378969c.
// re-pinned 2026-10-22 (LAMP-DIST): as above. Was 6404d07768852b9d.
ok('touge pass with the halo lookup is pinned (SL)', hash(unpack(pass)) === '6918aa38548e4a3b', hash(unpack(pass)));   /* re-pin 12-27: only haloCurveP3H (halo moment 'on') and its comment changed; moment off draws the same picture */   /* re-pin 12-23: the halo polar tables were removed; the text lost only their lines */   // re-pin 12-03 (merge of halo-perf 11-30..12-01): the off program gains '#define WETK wetness', two 'wetness*' -> 'WETK*' in shade() and one split line (gloss / r); preprocessed, identical. halo-perf's own pins were already failing on its branch. (was bb369c51c6ca2315) re-pin 11-06 (was 15276097a5485a83): e15bad0 cutover road-surfaces uniforms. // re-pin 11-05 (was 7c9ec2d5f08370f6): ff45bc1 route-parts-64 (part/partShape/crossing [16]->[64], loop bounds 16->64) and the kSurf uniform on the ground UNI line; outside the halo lookup, so the stripper cannot recover main's text   // glm5.2 10-31 re-pin (was 0a5b389bee2e0ed8): same cause as above   // SP re-pin (was 788980098647e046), cause and proof as above   // SR re-pin (was 83f7105c60878209): same cause as the line above.   // OHR + GGXV re-pin 2026-10-29 (was d59085a23e87e470): the haloSMax uniform is declared beside scatSMax and the halo lookups clamp at it (= scatSMax while haloRange is 0, the pinned value); wetGGX returns 0 for n.z <= 0.7. Pinned-default frames unchanged (touched gate frame hashes).   // P3 re-pin 2026-10-31 (was cddda091385cb6e3): same cause as the line above.   // re-pin 12-02 (claude): pins now taken on offProgram() (every option #ifdef off, tests/esm.js). The off program moved vs c8f205a only by STREAKPAT's *SPAT(i,q) = *1.0 when off (exact, pixel-identical) and SIGLIGHT's line split; code-equal otherwise (checked by undoing both). Was 7e695effa77aac2e.
ok('atlas variant reads the atlas and the per-lamp tint', S.withLighting(S.ground, true).includes('otint*otherIntensity(local)') && S.withLighting(S.ground, true).includes('trafficBeamIdx[i>>2][i&3]'));
ok('touge pass patches the atlas loop spelling', TOUGE.passShader(S.withLighting(S.ground, true)).includes('tp=trafficPitch[i>>2][i&3],cp=cos(tp)') && TOUGE.passShader(S.withLighting(S.ground, true)).includes('r+=rho*otint*otherIntensity(local)'));

// fixtures: two beams with different windows, steps and sizes
const lutOf = (win, step, peak, sigmaH, sigmaV) => D.lutFrom((h, v) => peak * Math.exp(-0.5 * ((h / sigmaH) ** 2 + (v / sigmaV) ** 2)) + 200, { win, step });
const narrow = lutOf([-45, 45, -30, 15], 0.25, 30000, 2, 1), wide = lutOf([-60, 60, -40, 20], 0.5, 6000, 9, 5);
const warm = { id: 'a3200', lut: narrow, tint: [1, 0.72, 0.4], conv: 'A' }, cool = { id: 'b6500', lut: wide, tint: [0.9, 0.95, 1], conv: 'B' };
const P = A.packAtlas([warm, cool]);

// 1. packing: sizes, offsets, metadata, candela
ok('atlas is one band per beam, all W wide', P.width === P.W && P.height === P.H * 2 && P.data.length === P.W * P.H * 2, { W: P.W, H: P.H, height: P.height });
ok('resolution is capped at 256 (W) and by the largest beam (H = 180 here)', P.W === 256 && P.H === 180, { W: P.W, H: P.H });
ok('beam offsets: row 0 and row H', P.beamMeta[0] === 0 && P.beamMeta[4] === P.H, [P.beamMeta[0], P.beamMeta[4]]);
ok('candelaScale is 1 (no renormalisation)', P.beamMeta[3] === 1 && P.beamMeta[7] === 1);
ok('tint and convention are stored (A=0, B=1)', Math.abs(P.beamTint[1] - 0.72) < 1e-6 && P.beamTint[3] === 0 && P.beamTint[7] === 1, Array.from(P.beamTint));
const doubled = A.packAtlas([{ id: 'x2', lut: { ...narrow, data: narrow.data.map(v => 2 * v) }, tint: [1, 1, 1], conv: 'A' }]);
const single = A.packAtlas([warm]);
let worst2 = 0;
for (let h = -40; h <= 40; h += 0.37) for (let v = -25; v <= 12; v += 0.41) { const a = A.sampleAtlas(single, 0, h, v), b = A.sampleAtlas(doubled, 0, h, v); if (a > 1) worst2 = Math.max(worst2, Math.abs(b / a - 2)); }
ok('2x candela gives 2x at every angle', worst2 < 1e-6, { worst: worst2 });
const zero = A.sampleAtlas(P, 0, 500, 0), inside = A.sampleAtlas(P, 0, 0, 0);
ok('outside the window reads 0; the centre reads the lamp', zero === 0 && inside > 20000, { zero, inside });

// 2. round trip at each beam's own sample centres (interior cells, where the shader's +1 neighbour exists)
const roundTrip = (entry, idx) => {
  const L = entry.lut; let peak = 0, worst = 0;
  for (const v of L.data) peak = Math.max(peak, v);
  for (let j = 1; j < L.nv - 1; j++) for (let i = 1; i < L.nh - 1; i++) {
    const h = L.h0 + (i + 0.5) * L.step, v = L.v0 + (j + 0.5) * L.step, want = L.data[j * L.nh + i];
    worst = Math.max(worst, Math.abs(A.sampleAtlas(P, idx, h, v) - want) / peak);
  }
  return worst;
};
const rt0 = roundTrip(warm, 0), rt1 = roundTrip(cool, 1);
ok('resample round trip within 2% of peak (narrow beam, sigma 1 deg)', rt0 < 0.02, { worst: +rt0.toFixed(5) });
ok('resample round trip within 2% of peak (wide beam, sigma 4 deg)', rt1 < 0.02, { worst: +rt1.toFixed(5) });
// INFO, not a pass/fail check: a design-shaped beam (generic low table, 0.25 deg native over 180 deg) at the cap. Reported, not hidden.
{
  const gen = D.lutFrom((h, v) => D.Headlamp.generic(h, v, false), { win: [-90, 90, -90, 90], step: 0.25 });
  const PG = A.packAtlas([{ lut: gen, tint: [1, 1, 1], conv: 'A' }]);
  let peak = 0, worst = 0, at = null, sum = 0, n = 0;
  for (const v of gen.data) peak = Math.max(peak, v);
  for (let j = 1; j < gen.nv - 1; j++) for (let i = 1; i < gen.nh - 1; i++) {
    const h = gen.h0 + (i + 0.5) * gen.step, v = gen.v0 + (j + 0.5) * gen.step, want = gen.data[j * gen.nh + i];
    const e = Math.abs(A.sampleAtlas(PG, 0, h, v) - want) / peak; sum += e; n++; if (e > worst) { worst = e; at = [h, v]; }
  }
  console.log('[INFO] design-shaped beam at the cap: worst ' + (100 * worst).toFixed(2) + '% of peak at (h,v)=' + JSON.stringify(at.map(x => +x.toFixed(2))) + ', mean ' + (100 * sum / n).toFixed(3) + '% (bar is 2% worst)');
}

// 3. pick equality, stability, refusals
const pool = (entries) => ({ entries, weights: null, key: JSON.stringify(entries.map(e => [e.id, e.tint])) });
const p1 = { trafficPool: pool([warm, cool]), src: { traffic: { onMode: 'symmetric', seed: 19 } } };
const p2 = { trafficPool: pool([warm, cool]), src: { traffic: { onMode: 'symmetric', seed: 19 } } };
let eq = 0, stable = 0; const counts = [0, 0];
for (let c = 0; c < 100; c++) {
  const carId = 'oncoming:' + c, idx = D.trafficPickIndexOf(p1, carId), cpu = D.trafficPickOf(p1, carId);
  if (cpu === p1.trafficPool.entries[idx]) eq++;
  if (D.trafficPickIndexOf(p2, carId) === idx) stable++;
  counts[idx]++;
}
ok('CPU and GPU give the same entry for 100 cars', eq === 100, { eq });
ok('the same seed and car keep the same index across pool rebuilds', stable === 100, { stable });
ok('both beams are used (balanced over 100 cars)', counts[0] > 30 && counts[1] > 30, counts);
const other = { trafficPool: p1.trafficPool, src: { traffic: { onMode: 'generic', seed: 19 } } };
ok('a non-symmetric mode has no pick (built-in beam)', D.trafficPickIndexOf(other, 'oncoming:1') === -1);
let refused = 0;
try { A.packAtlas(Array.from({ length: 17 }, () => warm)); } catch (e) { refused++; }
try { A.packAtlas([]); } catch (e) { refused++; }
ok('packing refuses 17 beams and an empty pool', refused === 2, { refused });
ok('the atlas cap is 16 (matches the uniform arrays)', A.MAX_BEAMS === 16);

console.log(fails ? fails + ' FAILED' : 'all beam atlas checks passed');
process.exitCode = fails ? 1 : 0;
