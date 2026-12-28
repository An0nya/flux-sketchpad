/* Opt-in Drive ground renderer. CPU objects and the established display passes share its WebGL context. */
import * as T from '../vendor/three/three.module.min.js';
import { vertex, ground, withLighting, carBeamText, withShimmer, withGroundGrass, withWetBounce, withBouncePlane, tableSource, tablePassSource, tableBlurSource, withMaterialIds, tintText, trafficTintText } from './drive-three-shaders.js';
// frenchie 11-10 (Anya defect via cyrus 75a8): rewrite the shade() sheen/streak id gates from the live
// MAT_DEF lists, so the appended road-surface materials (48-51) keep the wet sheen on the GPU like on the CPU.
// Stock ids are unchanged and first in the lists, so the OFF picture is untouched.
const GROUND = (globalThis.RF && RF.Drive && RF.Drive.SHEEN_IDS) ? withMaterialIds(ground, RF.Drive.SHEEN_IDS, RF.Drive.OWN_STREAK_IDS) : ground;
import { passShader, passTestKey, surface } from './drive-touge-three.js';
import { objects } from './drive-three-objects.js';
import { haloPass, haloLookup, HALO_EDGES, scatRangeGpu } from './drive-three-halo.js';
import { createLampCone, signalConeLamps, sigCd } from './drive-three-lampcone.js';
import { createSky, skyMode, skyText, MOON_DIR } from './drive-three-sky.js'; import { moonShadows } from './drive-three-moonsm.js'; import { bounceLight, bounceUniforms, bounceText, bounceLevel } from './drive-three-bounce.js'; import { fogLight, fogUniforms, fogText, fogLightOn } from './drive-three-foglight.js';   // NIGHT SKY (option nightSky)
import { createTown } from './drive-three-town.js';   // TOWN (option distantLights): valley lights below the pass
import { createBeamCone } from './drive-three-beamcone.js';   // CP: side-on oncoming lamps marched per pixel (option haloConePass)
import { smUniforms, createTrafficMaps, SM_DECL, SM_ROAD } from './drive-three-shadowmaps.js';   // SM: one depth map per oncoming car (options trafficShadows, shadowRes, trafficShadowRoad)
import { LAMP_DIST, kindOfLamp } from './lamp-dist.js';   // LAMP-DIST: the shared lamp distribution (also registers RF.LampDist for the CPU renderer)
import { TABLE_BUDGET_MS, bandRows, smoothMsPerRow, tableStatus, fillFraction, tableBadge, fadeRangeName, fadeRangeOf, scatterGainOf, cyclePhase } from './table-pace.js';
import { lampShadows } from './drive-three-lampsm.js';   // PROTOTYPE lampShadows (proto/mesh-trees)
const D = globalThis.RF.Drive;
const texture = (data, w, h, format = T.RGBAFormat) => { const t = new T.DataTexture(data, w, h, format, T.FloatType); t.needsUpdate = true; return t; };
const array = (n, type) => Array.from({ length: n }, () => new type());
const street = (list, i, q) => { const v = list[i >> 1]; if (i & 1) { v.z = q[0]; v.w = q[1]; } else { v.x = q[0]; v.y = q[1]; } };   // a street lamp's street side, two lamps to a slot
// One three renderer per GL context: renderer.dispose() leaves its 1x1 placeholder textures and blit framebuffers
// behind (4 + 3 per renderer), so toggling would leak them. Reusing it keeps the count flat; a lost context drops it.
// SC (claude 11-28, halo-perf): how much main-thread time goes to building GPU programs. Wraps the GL calls three makes when it builds one
// (compile, link, the status and log reads; the first status read is where the browser waits for the compile to finish) and adds up the
// time. Pixels are untouched. globalThis.SL_COMPILE = { programs (links), ms, parallel (KHR_parallel_shader_compile present), log: last 40 }.
function countCompiles(gl) {
  if (gl.__slCompile) return; gl.__slCompile = true;
  const C = globalThis.SL_COMPILE = globalThis.SL_COMPILE || { programs: 0, ms: 0, parallel: null, log: [] };
  try { C.parallel = !!gl.getExtension('KHR_parallel_shader_compile'); } catch (e) { C.parallel = null; }
  for (const name of ['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getActiveUniform', 'getActiveAttrib', 'getUniformLocation', 'getAttribLocation']) {   // the browser waits at the first call that needs the finished program; Chrome: the info log, Safari: unknown, so every call three makes on a fresh program is counted
    const f = gl[name]; if (typeof f !== 'function') continue;
    gl[name] = function (...a) { const t0 = performance.now(); try { return f.apply(gl, a); } finally { const dt = performance.now() - t0; C.ms += dt; if (name === 'linkProgram') { C.programs++; C.log.push({ at: Math.round(t0), ms: 0 }); if (C.log.length > 40) C.log.shift(); } if (C.log.length) C.log[C.log.length - 1].ms += dt; } };
  }
}
// REPEATS (12-25): three sends every array uniform again for every material, although a program keeps its values from draw to draw and frame to frame. In a foggy city that is
// about 1600 arrays (150 000 floats) a frame, 88% of them exactly what the program already holds. An array of 8 or more floats that repeats the last one sent to the same location is
// skipped, so no pixel can change. Safari passes every GL call to another process. One location object per program and name, so two holders of a location cannot disagree about what was sent last.
// globalThis.SL_RESEND = true sends everything again (tests, objects benchmark). globalThis.SL_SENT = { sent, skipped } counts.
export function skipRepeats(gl) {
  if (gl.__slRepeats) return; gl.__slRepeats = true;
  const C = globalThis.SL_SENT = { sent: 0, skipped: 0 }, held = new WeakMap(); let byProgram = new WeakMap();
  const find = gl.getUniformLocation, link = gl.linkProgram;
  gl.getUniformLocation = function (program, name) { let m = byProgram.get(program); if (!m) byProgram.set(program, m = new Map()); if (!m.has(name)) { const loc = find.call(gl, program, name); if (!loc) return loc; m.set(name, loc); } return m.get(name); };
  gl.linkProgram = function (program) { byProgram.delete(program); return link.call(gl, program); };   // a new link resets every value and makes new locations
  for (const name of ['uniform1fv', 'uniform2fv', 'uniform3fv', 'uniform4fv']) {
    const f = gl[name];
    gl[name] = function (loc, data, ...rest) {
      if (!loc || !data || rest.length || data.length < 8) { if (loc) held.delete(loc); return f.call(gl, loc, data, ...rest); }
      const n = data.length, was = held.get(loc);
      if (was && was.length === n && !globalThis.SL_RESEND) { let i = 0; while (i < n && was[i] === data[i]) i++; if (i === n) { C.skipped++; return; } }
      if (was && was.length === n) was.set(data); else held.set(loc, Float32Array.from(data));
      C.sent++; f.call(gl, loc, data);
    };
  }
}
// GATE (12-26): building one of the big lit shaders can take a graphics driver seconds (22 s for one on a Quadro under Linux: experiments/HANDOFF-overnight-2026-12-23.md), and three waits for it at the first
// draw, which freezes the page and can make Chrome kill its graphics process. While the gate is on, a draw whose shader is still being built is skipped and noted instead; the caller must not show such a frame
// (drive-anim.js PREPARING). Small shaders wait too: one asked for while the big ones are built stands in line behind them (8.6 s for the lamp glow). A pass that keeps its picture for later frames registers
// an undo, run when draws were skipped, so it draws again; one that throws its shader away after use switches the gate off around itself (bakeDetailCards).
// Needs KHR_parallel_shader_compile (Chrome, Edge, Safari); without it (Firefox) the gate never holds anything.
// KEPT (12-26): three deletes a shader, and forgets its text, with the last material that uses it. Some settings swap objects to a new material (sharp reflectors), and while shaders are built the new look and the
// old one are drawn by turns: each deleted what the other had just built, for ever (the phone's objects benchmark, step 17). So a material the gate has drawn or held is not thrown away at once: one per shader is
// set aside, and trim() throws away the oldest between complete pictures.
const KEPT = 32;
const HEAVY = 20000;   // characters: a shader this big that has not been drawn yet is a new kind of object (fresh); smaller ones are screen passes and shadow maps, without which the picture is wrong (held)
function installGate(renderer) {
  const gate = renderer.__gate = { on: false, held: 0, fresh: 0, base: new Set(), wait: new Map() /* program -> since when */, late: new WeakSet(), undo: new Set(), kept: new Map() /* material set aside -> its shader */ }, own = new WeakSet(), seen = new WeakSet(), used = new WeakSet(), draw = renderer.renderBufferDirect;
  renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    if (!gate.on || material.fragmentShader === undefined) return draw.call(this, camera, scene, geometry, material, object, group);
    const props = renderer.properties.get(material);
    if (!props.currentProgram || props.__version !== material.version) renderer.compile(object, camera, scene && scene.isScene ? scene : object);   // starts the build and returns at once
    const program = props.currentProgram; gate.keep(material);
    if (program && !gate.late.has(program) && (!program.isReady() || (gate.wait.size && !used.has(program)))) {   // a finished shader asks the driver a few questions at its first draw, and the answers stand in line behind the builds (11 s): that waits too
      if (!gate.wait.has(program)) gate.wait.set(program, performance.now()); if (seen.has(material) || gate.base.has(material) || material.fragmentShader.length < HEAVY) gate.held++; else gate.fresh++; return; }
    seen.add(material); if (program) used.add(program); return draw.call(this, camera, scene, geometry, material, object, group);
  };
  gate.keep = (material) => {
    if (own.has(material)) return; const real = material.dispose; own.add(material);
    material.dispose = function () {
      const program = renderer.properties.get(material).currentProgram; material.dispose = real; own.delete(material);
      if (!program || !program.program || [...gate.kept.values()].includes(program)) real.call(material); else gate.kept.set(material, program);
    };
  };
  gate.trim = () => { for (const material of gate.kept.keys()) { if (gate.kept.size <= KEPT) break; gate.kept.delete(material); material.dispose(); } };   // a Map keeps its order: oldest first
}
const renderers = new WeakMap();
function shared(canvas, gl) {
  let renderer = renderers.get(gl);
  if (renderer && gl.isContextLost()) { renderers.delete(gl); renderer.dispose(); renderer = null; }
  if (renderer) return renderer;
  countCompiles(gl);   // SC: compile counter (globalThis.SL_COMPILE)
  skipRepeats(gl);   // REPEATS
  renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: false }); renderers.set(gl, renderer); installGate(renderer);
  canvas.addEventListener('webglcontextlost', () => { if (renderers.get(gl) === renderer) renderers.delete(gl); renderer.dispose(); });   // the old GL objects died with the context; the restored one gets a fresh renderer
  return renderer;
}
export function create(canvas, gl, onModelsReady) {
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw Error('WebGL2 float targets unavailable');
  const renderer = shared(canvas, gl);
  renderer.setClearColor(0x000000, 1); renderer.setRenderTarget(null); renderer.resetState();
  renderer.outputColorSpace = T.LinearSRGBColorSpace; renderer.toneMapping = T.NoToneMapping;
  let failure = '', target, objectTarget, preTarget, beamRef, beamTexture, otherRef, otherTexture;
  let frameTris = 0;   // FPS badge: triangles drawn last frame (render())
  // Test readback: a render target's depth texture as ray distance in metres (depth * 5000), RGBA Float32 (.x holds it).
  function readDepthMetres(rt) {
    const W = rt.width, H = rt.height;
      if (!depthCopy) {
        depthCopy = { scene: new T.Scene(), camera: new T.Camera(), mesh: null };
        depthCopy.mesh = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms: { tDepth: { value: null } },
          vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
          fragmentShader: 'uniform sampler2D tDepth; void main(){ gl_FragColor = vec4(texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r * 5000.0, 0.0, 0.0, 1.0); }', depthTest: false, depthWrite: false }));
        depthCopy.scene.add(depthCopy.mesh);
      }
      const dt = new T.WebGLRenderTarget(W, H, { type: T.FloatType, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
      depthCopy.mesh.material.uniforms.tDepth.value = rt.depthTexture;
      renderer.setRenderTarget(dt); renderer.render(depthCopy.scene, depthCopy.camera); renderer.setRenderTarget(null); renderer.resetState();
      const t = new Float32Array(W * H * 4); renderer.readRenderTargetPixels(dt, 0, 0, W, H, t); dt.dispose();
    return t;
  }
  let depthCopy = null;   // LAMP-CONE-OBJECTS test readback helper (objectBuffers), created on first use
  // BA5: the per-car beam atlas. atlasOn picks the shader variant (shading and tableShading read it); the atlas is repacked only when the pool changes.
  let atlasOn = false, atlasTexture = null, atlasPacked = null, atlasKey = null, atlasLuts = null;
  const smOn = (p) => !!(p.touge && p.trafficBeams && p.look && p.look.trafficShadows && p.look.trafficShadows !== 'off');   // SM: maps only on pass frames (the ribbon is the caster)
  const litCars = [];   // BA5 test hook: the car id behind each traffic source this frame
  renderer.debug.onShaderError = (g, program, vs, fs) => { failure = [g.getProgramInfoLog(program), g.getShaderInfoLog(vs), g.getShaderInfoLog(fs)].filter(Boolean).join(' '); console.error('GPU drive shader: ' + failure); };
  const u = {}, set = (k, v) => { if (u[k]) u[k].value = v; else u[k] = { value: v }; };
  for (const [k, v] of Object.entries({ sigL: array(8, T.Vector4), sigN: array(8, T.Vector3), sigRGB: array(8, T.Vector3), nSig: 0, scCut: 0, carCut: 0, carPeak: array(16, T.Vector4), drySoft: 1, paintMode: 0, lightStreet: array(32, T.Vector4), lampRoadOn: 0, lampDistTab4: new Float32Array(480), otherBeam: null, beamMeta: array(16, T.Vector4), beamGrid: array(16, T.Vector4), beamTint: array(16, T.Vector4), trafficBeamIdx: array(16, T.Vector4), otherLutInfo: new T.Vector4(), otherLutSize: new T.Vector2(), trafficDir: array(64, T.Vector2), trafficLamp: array(64, T.Vector4), nTraffic: 0, otherConvention: 0, pitch: 0, yaw: 0, sigma: 0, scatterSteps: 0, scatMode: 0, scatUV: new T.Vector2(1, 1), haloOn: 0, haloE: [8, 14, 22, 34, 60, 120], haloNu: 24, haloH: 0.22836, haloGain: 1, haloSMax: 120, haloMoment: 0,   /* P3/glm5.2: mean-placement (0 = shipped edges) */ haloTex: null, haloM2Tex: null, haloTaaN: 0, haloTaaRows: 1, haloTaaR: [1, 1, 1, 1], haloTaaSlot: [0, 0, 0, 0], haloTaaOff: array(4, T.Vector2), haloNF: 0, haloTabF: new T.Vector2(1, 1),   /* TAA (haloTaa): the history slots the lookup averages (declared only under #ifdef HALO_TAA) */   /* P3-M2/glm5.2: the second-moment table (Σw·s² per bin, for the log-normal CDF lookup) */ haloUV: new T.Vector2(1, 1), haloTab: new T.Vector2(48, 27), scatBanks: null, tableBank: 0, tableSteps: 48, tableH: 1, tableSeed: 0, tableFade: 1, tableFadeS0: 1, tableFadeS1: 10, tableBias: 0, tableBinN: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],scatGain: 1, scatGFwd: 0, scatGBack: 0, scatWFwd: 0, scatRMin: 0, scatSMax: 0, cornering: new T.Vector2(), beam: null, materials: null, marks: null, lutInfo: new T.Vector4(), lutSize: new T.Vector2(), size: new T.Vector2(), eye: new T.Vector3(-2, 0.37, 1.2), lamp: array(2, T.Vector3), lampM: array(2, T.Vector3), lampN: array(2, T.Vector3), lampRGB: new T.Vector3(1, 1, 1), nLamp: 0, nLampM: 0, wetU: 0, kSurf: 1, convention: 0, nMark: 0, nPart: 0, nLight: 0, nReflection: 0, nSkip: 0, nCross: 0, part: array(64, T.Vector4), partShape: array(64, T.Vector4), light: array(64, T.Vector4), reflection: array(64, T.Vector4), lightRGB: array(64, T.Vector3), reflectionRGB: array(64, T.Vector3), skip: array(16, T.Vector2), crossing: array(64, T.Vector4), tanH: 1, lane: 3.5, vergeWidth: 1.5, ambient: 0, sheen: 0, wetModel: 0, grain: 0, wetness: 0, distance: 0, verge: new T.Vector2(), arc: new T.Vector2(), shimmerAmp: 0, shimmerT: 0, wetAB: new T.Vector2(0.25, 0.05), wetBeck: 0, markFadeMean: D.MARK_FADE_MEAN, wrP: new T.Vector4(0, 1, 0, 0), dryP: new T.Vector4(0, 0.5, 0.06, 0), reflRetro4: array(16, T.Vector4), retroP: new T.Vector4(0.01, 0, 0, 0),   /* PACK (iPhone uniform limit) */ wpW: 1, dmpF: new T.Vector4(1, 0.35, 0.675, 1), wpRho0: new T.Vector3(), wpRho1: new T.Vector3(), wpG0: new T.Vector2(0.5, 0.04), wpG1: new T.Vector2(0.09, 0.02), reflStreet: array(32, T.Vector4) })) set(k, v);   // heatShimmer uniforms (declared only in the withShimmer variant)
  set('lsmTex', null); set('lsmOf', array(16, T.Vector4)); set('lsmL', array(8, T.Vector4)); set('lsmRes', 512);   // PROTOTYPE lampShadows (LAMPSM block)
  set('worldFromCar', new T.Matrix3()); set('carFromWorld', new T.Matrix3()); set('passDepth', null); set('passShadow0',null); set('passShadow1',null); set('trafficPitch',new Float32Array(64));
  const materialData = new Float32Array(D.MAT_KEYS.length * 4 * 4), markData = new Float32Array(128 * 4 * 2);
  const materialTexture = texture(materialData, D.MAT_KEYS.length, 4), markTexture = texture(markData, 128, 2);
  set('materials', materialTexture); set('marks', markTexture);
  const mat = new T.ShaderMaterial({ uniforms: u, vertexShader: vertex, fragmentShader: GROUND, depthTest: false, depthWrite: false });
  const scene = new T.Scene(), mesh = new T.Mesh(new T.PlaneGeometry(2, 2), mat); mesh.frustumCulled = false; scene.add(mesh);
  Object.assign(u, smUniforms());   // SM: shared by the halo table, the cone pass and the ribbon (programs that do not declare them ignore them)
  const pass = surface(u);
  const town = createTown(pass.scene, u);   // TOWN: nothing is built until the option is on
  const camera = new T.Camera(), objectView = objects(renderer, u, onModelsReady); const lamps = lampShadows(renderer);   // PROTOTYPE lampShadows
  let probe = null;   // GST (option gpuStages): the stage probe on a probe frame (set by drive-anim per frame), else null; off it is never set
  const halo = haloPass(renderer, u);   // SL: the traffic scatter table (built only when look.trafficHalo is on)
  const lampCone = createLampCone(renderer);   // LAMP-CONE-MIST: lit cone of mist under each street lamp (option lampCone; off or clear air = no change)
  const beamCone = createBeamCone(renderer, u, { smTex: u.smTex, smE: u.smE, smF: u.smF, smL: u.smL, smU: u.smU, smP: u.smP, smRes: u.smRes });   // CP
  const trafficMaps = createTrafficMaps(renderer, u);   // SM
  // blend: false leaves the table's cycle-blend bank set out of the program. B10: nothing passes false now; the banks are packed into two array samplers, so the pass blends too (RENDER.md section 4).
  // SM3 (smr): the ribbon's traffic loop skips a lamp whose car map says it cannot see this point (drive-three-shadowmaps.js smRoad). Pass + lighting only; otherwise the text is unchanged.
  const SM_LOOP = 'if(NoL<=0.0) continue;\n    vec3 local=vec3(forward';
  const smRoadText = (s, obj = false) => { if (s.split(SM_LOOP).length !== 2) return s; const nl = s.indexOf('\n') + 1; const ACC = 'otherIntensity(local)*NoL/(PI*r2)*trafficLamp[i].w'; if (s.split(ACC).length !== 2) throw Error('SM3: traffic accumulation text changed');
    return (s.slice(0, nl) + (obj ? '#define SM_SLOPE\n' : '') + SM_DECL + SM_ROAD + s.slice(nl)).replace(SM_LOOP, 'if(NoL<=0.0) continue; float smVis=1.0-smRoadF(i,p,n); if(smVis<=0.0) continue;\n    vec3 local=vec3(forward').replace(ACC, ACC + '*smVis'); };   // smVis: the lit fraction (PCF)
  let streakPatD = false;   // STREAKPAT (option streakLampPattern): the define, on only while the option is on and the road lamp light is the table
  let sharpOn = false, sharpTarget = null;   // SHARP REFLECTORS
  let retroConeD = false;   // RETROCONE (option retroStreakCone): the define
  let dryStreakD = false;   // DRYGRAZE (option dryStreaks): the DRYSTREAK define
  let drySoftD = false;   // DRYSOFT (option drySoft)
  let streakCutD = false;   // STREAKCUT (option streakLimit)
  let carCutD = false; const lutPeak = new WeakMap(), peakOf = (L) => { if (!lutPeak.has(L)) { let m = 0; for (const v of L.data) if (v > m) m = v; lutPeak.set(L, m); } return lutPeak.get(L); };   // CARBEAMLIMIT (option carBeamLimit)
  let roadCharD = false;   // ROADCHAR (option roadWear): the define, 3D road only
  let wetRippleD = false;   // WETRIPPLE (option wetRipple): the define, on only while the amount is > 0 and the wet sheen is on
  let dampFilmD = false;   // DAMPFILM (option roadFilm): the define, on only while the road is damp or wet and the film matte
  let wetPatchD = false;   // WETPATCH (option wetPatches): the define, on only while the option is on and the road is wet
  let markFadeD = false;   // MARKCOND (option markingCondition faded): the MARKFADE define, the paint coverage mask on the ground and ribbon markings
  let wetTuneD = false;   // WETTUNE (options wetAlong / wetAcross / wetTail): the define, on only while a tuned value differs from the shipped constants (GGX model)
  let tunLampD = false; set('tunO', new T.Vector4()); set('tunN', new T.Vector2());   // TUNLAMP: the define stays on for the whole endless 3D road, so entering a tunnel compiles nothing
  let skyD = false; const nightSky = createSky(set, u); let moonD = false, bounceD = 0, bounce = null, fogD = false, fog = null; bounceUniforms(set); fogUniforms(set); const moon = moonShadows(renderer, set, u);   // MOON SHADOWS: moonD = this frame has a moon map
    // NIGHT SKY: on = shading() rewrites the pass programs' sky, fog and ambient terms (skyText)
  let sigLightD = false, sigStat = 0;   // SIGLIGHT (option signalLight): the SIGLIGHT define, on only while the option is on and a signal is lit
  let haloQuickD = false;   // HALO_QUICK (option carBeamLimit): only with two or more averaged tables
  let haloTaaD = false;   // TAA (haloTaa): like HALO_M2, the HALO_TAA define must reach every program that embeds the scatter lookup
  set('waterT', 0);   // seconds, for the ripples on water
  let otherD = false; set('otherRGB', new T.Vector3(1, 1, 1));   // 12-24: traffic lit in our lamp's colour
  let tintD = false;   // LAMPTINT: our lamps are not white this frame
  let lampSmD = false;   // PROTOTYPE lampShadows: the LAMPSM define, on only while lamp shadow maps were drawn this frame (every shade() user reads them)
  let haloM2 = false;   // glm5.3flash review fix: the HALO_M2 define must reach EVERY program that embeds the scatter lookup (objects, pass, table pre-pass), not just the GROUND quad
  function shading(material, enabled, mountain = false, table = false, blend = true, smr = false) {
    if (!material.userData.baseFragment) material.userData.baseFragment = material.fragmentShader;
    const atlas = atlasOn && enabled, bl = table ? blend : true, sr = !!(smr && mountain && enabled);   // blend only changes the text when the table is on
    if (!!material.userData.spd !== streakPatD) { material.defines = material.defines || {}; if (streakPatD) material.defines.STREAKPAT = 1; else delete material.defines.STREAKPAT; material.userData.spd = streakPatD; material.needsUpdate = true; }   // STREAKPAT
    if (!!material.userData.rcd !== retroConeD) { material.defines = material.defines || {}; if (retroConeD) material.defines.RETROCONE = 1; else delete material.defines.RETROCONE; material.userData.rcd = retroConeD; material.needsUpdate = true; }   // RETROCONE
    if (!!material.userData.dsd !== dryStreakD) { material.defines = material.defines || {}; if (dryStreakD) material.defines.DRYSTREAK = 1; else delete material.defines.DRYSTREAK; material.userData.dsd = dryStreakD; material.needsUpdate = true; }   // DRYGRAZE
    if (!!material.userData.streakCut !== streakCutD) { material.defines = material.defines || {}; if (streakCutD) material.defines.STREAKCUT = 1; else delete material.defines.STREAKCUT; material.userData.streakCut = streakCutD; material.needsUpdate = true; }   // STREAKCUT
    if (!!material.userData.drySoft !== drySoftD) { material.defines = material.defines || {}; if (drySoftD) material.defines.DRYSOFT = 1; else delete material.defines.DRYSOFT; material.userData.drySoft = drySoftD; material.needsUpdate = true; }   // DRYSOFT
    if (!!material.userData.roadChar !== roadCharD) { material.defines = material.defines || {}; if (roadCharD) material.defines.ROADCHAR = 1; else delete material.defines.ROADCHAR; material.userData.roadChar = roadCharD; material.needsUpdate = true; }   // ROADCHAR
    if (!!material.userData.wrd !== wetRippleD) { material.defines = material.defines || {}; if (wetRippleD) material.defines.WETRIPPLE = 1; else delete material.defines.WETRIPPLE; material.userData.wrd = wetRippleD; material.needsUpdate = true; }   // WETRIPPLE
    if (!!material.userData.dfd !== dampFilmD) { material.defines = material.defines || {}; if (dampFilmD) material.defines.DAMPFILM = 1; else delete material.defines.DAMPFILM; material.userData.dfd = dampFilmD; material.needsUpdate = true; }   // DAMPFILM
    if (!!material.userData.wpd !== wetPatchD) { material.defines = material.defines || {}; if (wetPatchD) material.defines.WETPATCH = 1; else delete material.defines.WETPATCH; material.userData.wpd = wetPatchD; material.needsUpdate = true; }   // WETPATCH
    if (!!material.userData.mfd !== markFadeD) { material.defines = material.defines || {}; if (markFadeD) material.defines.MARKFADE = 1; else delete material.defines.MARKFADE; material.userData.mfd = markFadeD; material.needsUpdate = true; }   // MARKCOND
    if (!!material.userData.wtd !== wetTuneD) { material.defines = material.defines || {}; if (wetTuneD) material.defines.WETTUNE = 1; else delete material.defines.WETTUNE; material.userData.wtd = wetTuneD; material.needsUpdate = true; }   // WETTUNE
    if (!!material.userData.sigd !== sigLightD) { material.defines = material.defines || {}; if (sigLightD) material.defines.SIGLIGHT = 1; else delete material.defines.SIGLIGHT; material.userData.sigd = sigLightD; material.needsUpdate = true; }   // SIGLIGHT
    if (!!material.userData.taad !== haloTaaD) { material.defines = material.defines || {}; if (haloTaaD) material.defines.HALO_TAA = 1; else delete material.defines.HALO_TAA; material.userData.taad = haloTaaD; material.needsUpdate = true; }   // TAA: the history loop is #ifdef'd into every scatter-embedding program
    if (!!material.userData.hqd !== haloQuickD) { material.defines = material.defines || {}; if (haloQuickD) material.defines.HALO_QUICK = 1; else delete material.defines.HALO_QUICK; material.userData.hqd = haloQuickD; material.needsUpdate = true; }   // HALO_QUICK
    if (!!material.userData.tund !== tunLampD) { material.defines = material.defines || {}; if (tunLampD) material.defines.TUNLAMP = 1; else delete material.defines.TUNLAMP; material.userData.tund = tunLampD; material.needsUpdate = true; }   // TUNLAMP
    if (!!material.userData.lsmd !== lampSmD) { material.defines = material.defines || {}; if (lampSmD) material.defines.LAMPSM = 1; else delete material.defines.LAMPSM; material.userData.lsmd = lampSmD; material.needsUpdate = true; }   // PROTOTYPE lampShadows
    if (!!material.userData.m2d !== haloM2) { material.defines = material.defines || {}; if (haloM2) material.defines.HALO_M2 = 1; else delete material.defines.HALO_M2; material.userData.m2d = haloM2; material.needsUpdate = true; }   // glm5.3flash review fix: the M2 lookup is #ifdef'd into every scatter-embedding program
    if (material.defines && material.userData.defV !== material.version) { const d = material.defines, k = Object.keys(d), q = k.slice().sort(); if (k.some((x, i) => x !== q[i])) material.defines = Object.fromEntries(q.map((x) => [x, d[x]])); material.userData.defV = material.version; }   // three keeps every shader a material has used, but takes the same switches in another order for a new one: switching an option off and on built it all again (12-26)
    const wbNow = !!(lastLook && lastLook.wetBounce && D.wetnessOf(lastLook) > 0);   // frenchie (wetBounce): ext B also paints objects, so every world material carries the mirror loop
    if (material.userData.p2 === enabled && material.userData.tg === mountain && material.userData.tbl === table && material.userData.at === atlas && material.userData.bl === bl && !!material.userData.smr === sr && !!material.userData.cbl === (carCutD && enabled) && !!material.userData.wb === wbNow && (material.userData.sky || 0) === (skyD && mountain ? 1 + moonD : 0) && !!material.userData.tint === tintD && !!material.userData.otint === otherD && (material.userData.bnc || 0) === (mountain ? bounceD : 0) && !!material.userData.fog === (mountain && fogD) && (material.userData.pt || '') === (mountain ? passTestKey() : '')) return;   // PT: pass test switches recompile the pass materials
    let source = enabled ? withLighting(material.userData.baseFragment, atlas) : material.userData.baseFragment;
    if (wbNow && !source.includes('uniform vec3 lampM[2];')) source = withWetBounce(source);   // the ground quad's base may already carry it: update() composes wet/plane/shimmer/grass into its base (startup with wetBounce on spliced it twice, 12-02)   // frenchie (wetBounce): surface mirror loop (the road skips it by NoL<=0, objects take it)
    if (table) source = tableSource(source, blend);
    material.fragmentShader = mountain ? passShader(source) : source; material.userData.tg = mountain; material.userData.tbl = table; material.userData.bl = bl;
    if (sr) material.fragmentShader = smRoadText(material.fragmentShader, material !== pass.material); material.userData.smr = sr;
    if (carCutD && enabled) material.fragmentShader = carBeamText(material.fragmentShader); material.userData.cbl = carCutD && enabled;   // CARBEAMLIMIT, after the shadow text
    if (skyD && mountain) material.fragmentShader = skyText(material.fragmentShader, moonD); material.userData.sky = skyD && mountain ? 1 + moonD : 0;   // NIGHT SKY
    if (bounceD && mountain) material.fragmentShader = bounceText(material.fragmentShader, bounceD); material.userData.bnc = mountain ? bounceD : 0;   // BOUNCED LIGHT
    if (fogD && mountain) material.fragmentShader = fogText(material.fragmentShader); material.userData.fog = mountain && fogD;   // FOG LIGHT
    if (tintD) material.fragmentShader = tintText(material.fragmentShader); material.userData.tint = tintD;   // LAMPTINT
    if (otherD) material.fragmentShader = trafficTintText(material.fragmentShader); material.userData.otint = otherD;
    if (material.userData.vertexZ) material.vertexShader = mountain && (globalThis.SL_PASS_TEST || {}).depthZ === 'on' ? material.userData.vertexZ : material.userData.vertexBase;   // PT depthZ (the ribbon only)
    for (const k in u) if (!(k in material.uniforms)) material.uniforms[k] = u[k];   // some object materials copy the list when they are made and miss what is added later (moon shadow map, fog light): their samplers then sat on a slot another texture used and the driver refused the draw (12-26)
    material.userData.p2 = enabled; material.userData.at = atlas; material.userData.wb = wbNow; material.userData.pt = mountain ? passTestKey() : ''; material.needsUpdate = true;
  }
  // SD1 table pre-pass (look.scatterMode 'table'): three banks of four bins at the table's resolution, optional separable blur, then the lit passes read them.
  let lastLook = null;   // frenchie (wetBounce)
  const tabMesh = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms: u, vertexShader: vertex, fragmentShader: tablePassSource(GROUND), depthTest: false, depthWrite: false }));
  const tabScene = new T.Scene(); tabMesh.frustumCulled = false; tabScene.add(tabMesh);
  const blurU = { src: { value: null }, texel: { value: new T.Vector2(1, 1) }, dirTexel: { value: new T.Vector2(1, 0) }, sig: { value: 0 }, srcLayer: { value: 0 } };
  const blurMesh = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms: blurU, vertexShader: vertex, fragmentShader: tableBlurSource, depthTest: false, depthWrite: false }));
  const blurScene = new T.Scene(); blurMesh.frustumCulled = false; blurScene.add(blurMesh);
  function tableShading(extras) {
    const wbOn = !!(lastLook && lastLook.wetBounce && D.wetnessOf(lastLook) > 0);   // frenchie (wetBounce): the table pass marches the mirrors too; key suffix makes the flip rebuild the program
    const key = (extras ? 'lit' : 'plain') + (extras && atlasOn ? '-atlas' : '') + (wbOn ? '-wb' : '');
    if (!!tabMesh.material.userData.taad !== haloTaaD) { tabMesh.material.defines = tabMesh.material.defines || {}; if (haloTaaD) tabMesh.material.defines.HALO_TAA = 1; else delete tabMesh.material.defines.HALO_TAA; tabMesh.material.userData.taad = haloTaaD; tabMesh.material.needsUpdate = true; }   // TAA: the pre-pass decodes the table too
    if (!!tabMesh.material.userData.hqd !== haloQuickD) { tabMesh.material.defines = tabMesh.material.defines || {}; if (haloQuickD) tabMesh.material.defines.HALO_QUICK = 1; else delete tabMesh.material.defines.HALO_QUICK; tabMesh.material.userData.hqd = haloQuickD; tabMesh.material.needsUpdate = true; }   // HALO_QUICK
    if (!!tabMesh.material.userData.m2d !== haloM2) { tabMesh.material.defines = tabMesh.material.defines || {}; if (haloM2) tabMesh.material.defines.HALO_M2 = 1; else delete tabMesh.material.defines.HALO_M2; tabMesh.material.userData.m2d = haloM2; tabMesh.material.needsUpdate = true; }   // glm5.3flash review fix: the pre-pass decodes the table for every lit pass — it must take the same curve
    if (tabMesh.material.userData.lit === key) return false;
    tabMesh.material.fragmentShader = tablePassSource(wbOn ? withWetBounce(extras ? withLighting(GROUND, atlasOn) : GROUND) : (extras ? withLighting(GROUND, atlasOn) : GROUND)); tabMesh.material.userData.lit = key; tabMesh.material.needsUpdate = true; return true;
  }
  // SD2 cache (look.scatterCache 'on'): the table is redrawn only when its key changes (the lamp pose quantised to 0.05 degrees and
  // 1e-4 m, the beam LUT identity, lamp colour, visibility, fov, size, eye, steps, res, blur, lit, near fade). Cycle 8 keeps eight versions
  // with jitter seeds 0..7 (tableSeed) and shows the valid ones in rotation. Counters: globalThis.SD_SCATTER.
  // SE2 pacing and swap: with the cache on, a version is filled in horizontal bands (scissor rows) into one SPARE bank over frames, paced by
  // TABLE_BUDGET_MS. When the spare is complete (blur applied) it swaps into its slot. The slot's previous contents stay shown until then
  // (the previous valid version). A slot never filled shows nothing: scatter term 0 (no stall). A key change restarts the fill at slot 0; the old slots
  // stay shown until a slot of the new generation finishes (then only the newest generation is shown, see AC below); a size change drops everything.
  const TAB_VERSIONS = 8, tabStats = globalThis.SD_SCATTER = { recomputes: 0, skips: 0, valid: 0, cycle: 0, cache: false, shown: 0, fills: 0, pending: 0, wanted: 1, rowsDone: 0, rowsTotal: 0, lastMs: NaN, meanMs: NaN, msPerRow: 0, budgetMs: TABLE_BUDGET_MS, compileMs: NaN, compiles: 0, frames: 0, showingZero: true, gen: 0, shownGen: 0, slotGen: [], syncs: 0, dropped: 0, kept: 0 };
  let slots = [], slotValid = [], spare = null, tabTmp = null, tabSize = '', tabKey = null, prevCache = null, fillIdx = 0, tabFrame = 0, fill = null, compilePending = false;
  // GEN (AC): gen = the key generation (+1 per key change); slotGen[i] = the generation slot i was built for; lastDrawn = the bank last written (sync target); staleDrops = fills dropped in a row.
  let gen = 0, slotGen = [], lastDrawn = null, staleDrops = 0, drawn = 0;
  const PROBE_EVERY = 8, STALE_DROPS = 2;   // B8: a readback every 8th drawn frame; GEN: after 2 drops in a row the next fill is never dropped (bounded lag under a swivel)
  // SM: the cycle phase in [0, 8) advances with the distance travelled (cyclePhase), once per displayed frame; t and dist are the last frame's.
  const cyc = { phase: 0, t: NaN, dist: NaN };
  const advanceCycle = (dist) => {
    const now = performance.now();
    const dtS = Number.isFinite(cyc.t) ? Math.min(0.1, Math.max(0, (now - cyc.t) / 1000)) : 0;
    const dM = Number.isFinite(cyc.dist) && Number.isFinite(dist) ? dist - cyc.dist : 0;
    cyc.phase = cyclePhase(cyc.phase, dM, dtS, TAB_VERSIONS); cyc.t = now; cyc.dist = dist;
    return cyc.phase;
  };
  // SM: the version at slot k, or the nearest valid one (k first, then k +/- 1, ...); -1 when no version is valid.
  const nearestValid = (k, ok) => {
    for (let d = 0; d < TAB_VERSIONS; d++) for (const i of [(k + d) % TAB_VERSIONS, (k - d + TAB_VERSIONS) % TAB_VERSIONS]) if (ok(i)) return i;
    return -1;
  };
  const probePx = new Uint16Array(4);
  // GEN: a copy of every uniform value (textures stay shared), so a fill that outlives a key change keeps drawing with the pose it started with.
  const snapV = (v) => v && v.isTexture ? v : v && v.clone ? v.clone() : ArrayBuffer.isView(v) ? v.slice() : Array.isArray(v) ? v.map(snapV) : v;
  const snapU = () => { const o = {}; for (const k in u) o[k] = snapV(u[k].value); return o; };
  const withU = (snap, fn) => { const live = {}; for (const k in snap) if (u[k]) { live[k] = u[k].value; u[k].value = snap[k]; } try { fn(); } finally { for (const k in live) u[k].value = live[k]; } };
  // B8: wait for the GPU to finish what was drawn (one texel read of the last bank written); only the probe frames pay this.
  // B10: a bank is one 3-layer array target, so the read-back must first point the target at the layer it reads (setRenderTarget(bank, layer)).
  const readLayer = (bank, layer, x, y, w, h, out) => { renderer.setRenderTarget(bank, layer); renderer.readRenderTargetPixels(bank, x, y, w, h, out); };
  const syncGpu = (bank) => { if (bank) { readLayer(bank, 2, 0, 0, 1, 1, probePx); tabStats.syncs++; } };
  // A sampler2DArray needs an array texture even when empty (a 2D texture on its unit makes WebGL reject the draw): 1x1x3 zeros.
  const zeroTex = new T.DataArrayTexture(new Float32Array(12), 1, 1, 3); zeroTex.format = T.RGBAFormat; zeroTex.type = T.FloatType; zeroTex.magFilter = zeroTex.minFilter = T.NearestFilter; zeroTex.needsUpdate = true;
  // REVIEW (vanishing objects): object groups copy `u` when they are created ({...uniforms} in drive-three-objects.js / drive-three-models.js), so a key first set()
  // later is missing from them: the cycle-blend samplers then sit on texture unit 0 next to a different texture type and WebGL rejects the whole instanced draw.
  // Declare every late uniform here, before any group exists.
  set('scatBanks', zeroTex); set('scatBanksB', zeroTex); set('scatFade', 0); set('scatFract', 0);
  // Test hooks (tests/regress/SE-table-pacing.js): texels of a slot bank (half-float Uint16 words, GL row order, bottom row first), and a
  // scissor check on the spare: rows below the fill's row must hold texels, rows at or above it must be empty.
  tabStats.readVersion = (v, b) => { const t = slots[v], out = new Uint16Array(t.width * t.height * 4); readLayer(t, b, 0, 0, t.width, t.height, out); return out; };
  tabStats.readSpare = (b) => { if (!spare) return null; const t = spare, out = new Uint16Array(t.width * t.height * 4); readLayer(t, b, 0, 0, t.width, t.height, out); return { data: out, width: t.width, height: t.height, rowsDone: fill ? fill.row : 0 }; };
  tabStats.scissorCheck = () => {
    if (!spare) return null;
    const t = spare, W = t.width, H = t.height, out = new Uint16Array(W * H * 4); readLayer(t, 0, 0, 0, W, H, out);
    const rd = fill ? fill.row : 0; let below = 0, above = 0;
    for (let y = 0; y < H; y++) { let nz = false; for (let x = 0; x < W * 4 && !nz; x++) if (out[y * W * 4 + x] !== 0) nz = true; if (y < rd) { if (!nz) below++; } else if (nz) above++; }
    return { rowsDone: rd, rowsTotal: H, emptyBelow: below, filledAbove: above };
  };
  const lutIds = new WeakMap(); let lutSeq = 0;
  const lutId = (l) => { if (!l) return 0; if (!lutIds.has(l)) lutIds.set(l, ++lutSeq); return lutIds.get(l); };
  const quant = (x, step) => Math.round((x || 0) / step), DEG05 = 0.05 * Math.PI / 180;
  // The table is built in the car frame (TOUGE-AIR-RIBBON: car-frame eye, lamps and ray), so our grade and roll on the pass never enter it and are not in the key.
  function tableKey(p, extras, look, tw, th, sig) {
    return JSON.stringify([(p.lamps || []).map((l) => l.map((v) => quant(v, 1e-4))), quant(p.yaw, DEG05), quant(p.pitch, DEG05), quant(p.cornerLeft, DEG05), quant(p.cornerRight, DEG05),
      !!p.afs, !!p.lampPitch, !!p.corneringLamps, lutId(p.lut), (p.lampRGB || [1, 1, 1]).map((v) => quant(v, 1e-4)), look.visibility, look.weather || 'legacy', quant(p.hfov, DEG05), p.w, p.h,
      (p.eye || []).map((v) => quant(v, 1e-4)), p.conv, !!look.wetBounce, look.wetBounce ? quant(D.bounceWetOf(look), 1e-4) : 0, look.wetBounce ? quant(D.surfKOf(look), 1e-4) : 0, look.scatter, look.scatterTableSteps, look.scatterRes, look.scatterBlur, !!extras, tw, th, sig, fadeRangeName(look), +look.scatterNearBias > 0 ? 1 : 0, look.scatterBinCounts || '', look.scatterQuality || 'steps']);
  }
  // B10 (pseudocode; the code is below and in runTable):
  //   a bank = ONE array render target (w x h x 3 layers, half float, Linear like the old 2D targets): layer b holds table bank b
  //   draw bank b:   renderer.setRenderTarget(bank, b)          (three: the second argument is the layer for array targets)
  //   blur layer b:  bank layer b -> tabTmp (1-layer array) -> bank layer b      (the blur shader samples a sampler2DArray, srcLayer picks the layer)
  //   show:          scatBanks = shown.texture, scatBanksB = blend.texture, nothing -> zeroTex (1x1x3 zeros)    (the lookup reads layer 0/1/2)
  //   read back:     setRenderTarget(bank, layer) first (readLayer), then readRenderTargetPixels
  //   unchanged: slots, spare, generations (AC), cycle choice and the blend index; only the storage of a bank and the sampler count changed.
  const newBank = () => { const rt = new T.WebGLArrayRenderTarget(tabSize.w, tabSize.h, 3, { type: T.HalfFloatType, depthBuffer: false }); rt.texture.minFilter = rt.texture.magFilter = T.LinearFilter; rt.texture.generateMipmaps = false; return rt; };
  function dropAll() {
    const dispose = (b) => b && b.dispose();
    slots.forEach(dispose); dispose(spare); if (tabTmp) tabTmp.dispose();
    slots = []; slotValid = []; slotGen = []; spare = null; tabTmp = null; tabKey = null; fillIdx = 0; fill = null; lastDrawn = null; staleDrops = 0;
  }
  // Rows [y0, y0 + rows) of the three banks for one seed (whole = the full target, no scissor, as before SE2).
  function drawRows(bank, seed, y0, rows, tw, whole) {
    set('tableSeed', seed); lastDrawn = bank;
    for (let b = 0; b < 3; b++) {
      set('tableBank', b); renderer.setRenderTarget(bank, b);
      if (whole) renderer.setScissorTest(false); else { renderer.setScissorTest(true); renderer.setScissor(0, y0, tw, rows); }
      renderer.render(tabScene, camera);
    }
    renderer.setScissorTest(false);
  }
  function blurBank(bank, tw, th, sig) {
    if (!(sig > 0)) return;
    for (let b = 0; b < 3; b++) {
      blurU.texel.value.set(1 / tw, 1 / th); blurU.sig.value = sig;
      blurU.src.value = bank.texture; blurU.srcLayer.value = b; blurU.dirTexel.value.set(1, 0); renderer.setRenderTarget(tabTmp, 0); renderer.render(blurScene, camera);
      blurU.src.value = tabTmp.texture; blurU.srcLayer.value = 0; blurU.dirTexel.value.set(0, 1); renderer.setRenderTarget(bank, b); renderer.render(blurScene, camera);
    }
  }
  // AC generations (pseudocode; the code is in runTable):
  //   gen = counter, +1 on every key change; slotGen[i] = the gen slot i was built for; fill = { slot, seed, gen, key, snap (uniform copy), row, ... }
  //   on key change: gen++, fillIdx = 0;
  //     if a fill is running and (fill.row >= th/2, or 2 fills were dropped in a row, or SD_GEN_OFF is off) keep it: it finishes under fill.key / fill.gen
  //       (its bands are drawn with fill.snap, the uniforms of its start frame, so the finished version is one pose, not a mix)
  //     else drop it. The next fill always starts from the newest key.
  //   on finish: slots[fill.slot] = bank, slotGen[fill.slot] = fill.gen, fillIdx++ only if fill.gen == gen (a stale finish does not count for the new key)
  //   show: shownGen = max slotGen over valid slots; shown and blend slots both come from shownGen only (steady pose: all 8 carry gen, so = before)
  //   B8 timing: GPU wait (1 texel read) only on probe frames = every 8th drawn frame, the last band of a version, a compile, or while msPerRow is unknown; msPerRow updates on those only.
  function runTable(p, extras, dist) {
    const look = p.look, f = look.scatterRes === 'full' ? 1 : look.scatterRes === 'quarter' ? 0.25 : 0.5, tw = Math.max(1, Math.round(p.w * f)), th = Math.max(1, Math.round(p.h * f));
    const sig = look.scatterBlur === 'mid' ? 1.5 : look.scatterBlur === 'strong' ? 3 : 0;
    const cache = look.scatterCache === 'on', cycle = cache && look.scatterCycle === 8 ? TAB_VERSIONS : 1, wanted = cycle;
    if (prevCache !== null && prevCache !== cache) { if (!cache) { dropAll(); tabSize = ''; } }
    prevCache = cache;
    if (tabSize === '' || tabSize.key !== tw + 'x' + th) {
      dropAll(); tabSize = { w: tw, h: th, key: tw + 'x' + th }; tabTmp = new T.WebGLArrayRenderTarget(tw, th, 1, { type: T.HalfFloatType, depthBuffer: false }); tabTmp.texture.minFilter = tabTmp.texture.magFilter = T.LinearFilter; tabTmp.texture.generateMipmaps = false;
    }
    if (tableShading(extras)) compilePending = true;
    const GEN = !globalThis.SD_GEN_OFF, litKey = tabMesh.material.userData.lit;   // SD_GEN_OFF: test switch, restores main's drop and slot choice
    const compiling = compilePending; compilePending = false;
    const key = tableKey(p, extras, look, tw, th, sig);
    // SD_TABLE_STEPS_BREAK (spilett, SB-scatter-table-steps, 11-12): the negative-control lever for
    // tests/regress/SB-scatter-table-steps.js. Drops `look.scatterTableSteps ||` from the chain, the
    // exact mutation the suite exists to catch, so arm (a) inverts and the check is known to see it.
    // Follows the established test-switch pattern (SD_GEN_OFF :217, SD_TABLE_BUDGET_MS :226) and is
    // inert unless the env var is set, so OFF is byte-identical behaviour.
    const tblSteps = globalThis.SD_TABLE_STEPS_BREAK ? Math.max(1, Math.round(look.scatter || 48))
      : Math.max(1, Math.round(look.scatterTableSteps || look.scatter || 48)), tblBinN = D.binCountsFor(tblSteps, look.scatterNearBias, look.scatterBinCounts, look.scatterQuality);
    // NE3: a valid slice override or near sampling on turns on the per-slice counts (tableBias); empty or invalid with it off is the old path.
    const tblPer = !!D.parseBinCounts(look.scatterBinCounts) || !!D.qualityCounts(look.scatterQuality) || +look.scatterNearBias > 0;
    // NE: tabStats.binN/bias are the values sent to the table pass (debug readback for the page test).
    set('tableH', th); set('tableSteps', tblSteps); set('tableBias', tblPer ? 1 : 0); set('tableBinN', tblBinN); tabStats.binN = tblBinN.slice(); tabStats.bias = tblPer ? 1 : 0; tabStats.override = !!D.parseBinCounts(look.scatterBinCounts); tabStats.quality = look.scatterQuality || 'steps'; tabStats.size = [tw, th];
    { const fr = fadeRangeOf(look); set('tableFade', fr ? 1 : 0); set('tableFadeS0', fr ? fr[0] : 1); set('tableFadeS1', fr ? fr[1] : 10); }
    const budget = Number.isFinite(globalThis.SD_TABLE_BUDGET_MS) ? globalThis.SD_TABLE_BUDGET_MS : TABLE_BUDGET_MS; tabStats.budgetMs = budget;
    let t0 = performance.now(), probe = false; const building = renderer.__gate.on && renderer.__gate.wait.size > 0;   // GATE: no timing while shaders are built, the wait would last until they are done
    let bank = null, rows = 0, finished = false;
    if (!cache) {
      // Cache off: the single version is rendered whole every frame, as before SE2.
      tabKey = key; if (!slots[0]) slots[0] = newBank();
      bank = slots[0]; probe = !building && (compiling || drawn++ % PROBE_EVERY === 0 || !(tabStats.msPerRow > 0)); if (probe) { syncGpu(lastDrawn); t0 = performance.now(); }
      drawRows(bank, 0, 0, th, tw, true); blurBank(bank, tw, th, sig);
      slotValid[0] = true; slotGen[0] = gen; fillIdx = 1; rows = th; tabStats.recomputes++;
    } else {
      if (!tabKey || key !== tabKey) {
        tabKey = key; gen++; fillIdx = 0;
        // a fill past half its rows (or the third in a row, so a steady swivel still finishes one) finishes with its own pose and generation; otherwise it is dropped
        if (fill && GEN && (fill.row >= th / 2 || staleDrops >= STALE_DROPS) && fill.lit === litKey) tabStats.kept++;
        else { if (fill) { staleDrops++; tabStats.dropped++; } fill = null; }
      }
      if (fillIdx < wanted || fill) {
        if (!spare) spare = newBank();
        if (!fill) fill = { row: 0, ms: 0, seed: fillIdx, slot: fillIdx, gen, key, lit: litKey, sig, snap: snapU() };
        bank = spare;
        rows = bandRows(budget, tabStats.msPerRow, th - fill.row);
        finished = fill.row + rows >= th;
        probe = !building && (drawn++ % PROBE_EVERY === 0 || compiling || finished || !(tabStats.msPerRow > 0));
        if (probe) { syncGpu(lastDrawn); t0 = performance.now(); }
        if (fill.key !== key) withU(fill.snap, () => drawRows(bank, fill.seed, fill.row, rows, tw, false)); else drawRows(bank, fill.seed, fill.row, rows, tw, false);
        fill.row += rows;
        if (finished) blurBank(bank, tw, th, fill.sig);
      } else tabStats.skips++;
    }
    // B8: sync (one texel read) only on probe frames, so the timer covers the GPU work; the other frames skip the CPU-GPU wait and cost msPerRow * rows.
    let ms = NaN;
    if (rows > 0 && probe) { syncGpu(bank); ms = performance.now() - t0; }
    if (compiling && rows > 0) { tabStats.compileMs = ms; tabStats.compiles++; }
    else if (probe && rows > 0 && !finished) tabStats.msPerRow = smoothMsPerRow(tabStats.msPerRow, ms, rows);
    if (cache && fill) fill.ms += probe ? ms : rows * tabStats.msPerRow;
    if (!cache && rows > 0 && probe) tabStats.lastMs = ms;
    if (cache && finished) {
      // the finished spare swaps into its slot (the slot it was started for); the slot's old bank becomes the next spare
      const verMs = fill.ms, old = slots[fill.slot];
      slots[fill.slot] = spare; spare = old || null; slotValid[fill.slot] = true; slotGen[fill.slot] = fill.gen; if (fill.gen === gen) fillIdx++; fill = null; staleDrops = 0;
      tabStats.recomputes++; tabStats.fills++; tabStats.lastMs = verMs;
      tabStats.meanMs = tabStats.fills === 1 ? verMs : tabStats.meanMs + (verMs - tabStats.meanMs) / tabStats.fills;
    } else if (!cache) tabStats.fills = tabStats.recomputes;
    // Show: no valid slot yet = zero scatter term. Cycle off: the valid slots in rotation per frame (as before SM), or slot 0.
    // SM cycle 8: the version at the distance phase (nearest valid), and with cycle blend on the next version too, mixed by the phase's fraction.
    // GEN: only the newest generation that has a finished slot is shown (never a mix of poses); GEN off = every valid slot, as on main.
    let shownGen = -1; for (let i = 0; i < wanted; i++) if (slotValid[i] && slots[i] && slotGen[i] > shownGen) shownGen = slotGen[i];
    const okSlot = (i) => !!(slotValid[i] && slots[i] && (!GEN || slotGen[i] === shownGen));
    const valid = []; for (let i = 0; i < wanted; i++) if (okSlot(i)) valid.push(i);
    let shownIndex = -1, blendIndex = -1, fract = 0;
    if (cycle === 1) { cyc.t = cyc.dist = NaN; shownIndex = valid.length ? valid[tabFrame % valid.length] : -1; }
    else {
      const ph = advanceCycle(dist), i0 = Math.floor(ph) % TAB_VERSIONS; fract = ph - Math.floor(ph);
      shownIndex = nearestValid(i0, okSlot);
      if (look.scatterCycleFade === 'on' && valid.length >= 2) { const j = nearestValid((i0 + 1) % TAB_VERSIONS, okSlot); if (j >= 0 && j !== shownIndex) blendIndex = j; }
    }
    tabFrame++;
    const shown = shownIndex < 0 ? null : slots[shownIndex], blend = blendIndex < 0 ? null : slots[blendIndex];
    set('scatBanks', shown ? shown.texture : zeroTex); set('scatBanksB', blend ? blend.texture : zeroTex);
    set('scatFade', blend ? 1 : 0); set('scatFract', fract);
    tabStats.frames++;
    const doneN = cache ? fillIdx : 1;
    Object.assign(tabStats, { gen, shownGen, slotGen: slotGen.slice(), showingZero: shownIndex < 0, shown: shownIndex, blend: blendIndex, phase: cycle === 1 ? NaN : cyc.phase, fract: blend ? fract : NaN, cache, cycle: cycle === 1 ? 0 : cycle, wanted, valid: doneN, pending: Math.max(0, wanted - doneN),
      rowsDone: fill ? fill.row : (cache ? 0 : th), rowsTotal: th, status: cache ? tableStatus(fillIdx, wanted) : null,
      fraction: fillFraction(fillIdx, wanted, fill ? fill.row : 0, th), badge: tableBadge(cache, fillIdx, wanted, tabStats.lastMs) + (cycle === 1 ? '' : ' · phase ' + cyc.phase.toFixed(2) + (blend ? ' · blend ' + fract.toFixed(2) : '')) });
  }
  // BA5: pack the pool into the atlas. Cached: the same LUT objects, ids, tints, conventions and weights give the same texture.
  function atlasFor(pool) {
    const luts = pool.entries.map(e => e.lut), key = JSON.stringify([pool.key, pool.weights || null, pool.entries.map(e => e.conv)]);
    if (atlasPacked && key === atlasKey && luts.length === atlasLuts.length && luts.every((L, i) => L === atlasLuts[i])) return atlasPacked;
    const P = RF.BeamAtlas.packAtlas(pool.entries);
    if (atlasTexture) atlasTexture.dispose();
    atlasTexture = texture(P.data, P.width, P.height, T.RedFormat);
    for (let i = 0; i < P.count; i++) { u.beamMeta.value[i].fromArray(P.beamMeta, 4 * i); u.beamGrid.value[i].fromArray(P.beamGrid, 4 * i); u.beamTint.value[i].fromArray(P.beamTint, 4 * i); }
    atlasPacked = P; atlasKey = key; atlasLuts = luts; return P;
  }
  function update(p, world, dist) {
    const lut = p.lut, look = p.look, A = world.A || p.A;
    lastLook = look;   // frenchie (wetBounce): tableShading reads the wet-bounce state from the last update
    if (beamRef !== lut) { if (beamTexture) beamTexture.dispose(); beamRef = lut; beamTexture = texture(lut.data, lut.nh, lut.nv, T.RedFormat); set('beam', beamTexture); }
    u.lutInfo.value.set(lut.h0, lut.v0, lut.step, 0); u.lutSize.value.set(lut.nh, lut.nv); u.size.value.set(p.w, p.h);
    const wbOn = !!(look.wetBounce && D.wetnessOf(look) > 0);   // frenchie (wetBounce, GPU twin of the CPU march): road-plane mirrors of the own lamps; OFF = shipped shader text
    set('nLamp', p.lamps.length); if (p.lamps.length > 2) throw Error('more than two own lamps');
    p.lamps.forEach((l, i) => u.lamp.value[i].fromArray(l));
    set('nLampM', wbOn ? p.lamps.length : 0); p.lamps.forEach((l, i) => u.lampM.value[i].fromArray([l[0], l[1], -l[2]])); set('wetU', wbOn ? D.bounceWetOf(look) : 0);   // frenchie (wetBounce): road-plane mirrors (z -> -z) + wetness
    u.lampRGB.value.fromArray(p.lampRGB || [1, 1, 1]);
    set('convention', p.conv === 'B' ? 1 : p.conv === 'S' ? 2 : 0); set('tanH', Math.tan(p.hfov * Math.PI / 360));
    set('lane', p.lane); set('roadId', (p.look && p.look.roadMat && RF.Drive.MAT_KEYS.indexOf(p.look.roadMat)) || 0);   // §road-surfaces: road band material id (0 = asphalt, default)
    set('surfKind', ({ 'asphalt-fresh': 1, 'asphalt-old': 2, 'concrete-road': 3, 'tar-snake': 4 })[(p.look && p.look.roadMat) || ''] || 0);   // §road-surfaces s2: surface kind for surfTex (0 = stock)
    set('sigma', D.sigmaOf(look)); set('scatterSteps', D.sigmaOf(look) > 0 && look.scatter > 0 ? Math.round(look.scatter) : 0); set('scatGain', scatterGainOf(look)); set('scatMode', D.sigmaOf(look) > 0 && look.scatter > 0 && look.scatterMode === 'table' && !p.airHold ? 1 : 0); { const ph = D.phaseOf(look); set('scatGFwd', ph.gFwd); set('scatGBack', ph.gBack); set('scatWFwd', ph.wFwd); }   /* WX: the weather type's phase, else SCAT */ set('scatRMin', D.SCAT.rMin); set('scatSMax', scatRangeGpu(look)); set('ambient', look.ambient || 0); const wetEff = D.wetnessOf(look), dryL = D.dryLobeOf(look); dryStreakD = !!dryL; { const ds = D.drySoftOf(look); drySoftD = !!dryL && ds > 1; if (drySoftD) { u.drySoft.value = ds; } } roadCharD = look.roadWear === 'by-type' && !!p.touge; pass.roadChar = roadCharD; carCutD = look.carBeamLimit === 'quick'; u.carCut.value = D.CAR_BEAM.floor * (p.streakWhite > 0 ? p.streakWhite : 1); { const sl = D.streakLimitOf(look); streakCutD = !!sl; if (sl) u.scCut.value = sl.floor * (p.streakWhite > 0 ? p.streakWhite : 1); } retroConeD = +look.retroStreakCone > 0; if (retroConeD) { u.retroP.value.x = +look.retroStreakCone * Math.PI / 180; u.retroP.value.y = D.wetnessOf(look); } if (dryL) { u.dryP.value.w = 1 / dryL.kb; u.dryP.value.x = dryL.k * D.wetGainOf(look); u.dryP.value.y = dryL.a / D.drySoftOf(look); u.dryP.value.z = dryL.s0; } set('wetness', wetEff * D.wetGainOf(look)); set('sheen', (wetEff > 0 || dryStreakD) && look.wetSheen ? 1 : 0);   /* DRYGRAZE: no floor; the dry lobe is its own term */ set('kSurf', D.surfKOf(look)); set('wetModel', look.wetModel === 'ggx' ? 1 : 0);   /* WETTUNE: wetGain rides on the streak-only wetness uniform */ { const wt = look.wetModel === 'ggx' ? D.wetTuneOf(look) : null; wetTuneD = !!wt; markFadeD = !!(D.markingTuneOf(look) || {}).fade; const fm = D.filmOf(look); dampFilmD = !!fm; if (fm) { u.dmpF.value.set(fm.k, fm.p, fm.t, fm.s); u.wetness.value *= fm.k; } /* DAMPFILM */ wetPatchD = (look.wetPatches === true || !!fm) && D.wetnessOf(look) > 0; wetRippleD = (+look.wetRipple > 0 || (+look.wetWobble > 0 && look.wetModel === 'ggx')) && wetEff > 0 && !!look.wetSheen; if (wetRippleD) { u.wrP.value.x = Math.min(1, +look.wetRipple || 0); u.wrP.value.y = +look.wetRippleSize > 0 ? +look.wetRippleSize / 4 : 1; u.wrP.value.z = look.wetModel === 'ggx' ? Math.min(1, +look.wetWobble || 0) : 0; }   /* WETRIPPLE */ if (wetPatchD) { const w = D.wetPatchMat(); set('wpW', D.wetnessOf(look)); u.wpRho0.value.fromArray(w.dry.rho); u.wpRho1.value.fromArray(w.wet.rho); u.wpG0.value.set(w.dry.gloss.a, w.dry.gloss.F0); u.wpG1.value.set(w.wet.gloss.a, w.wet.gloss.F0); }   /* WETPATCH */ if (wt) { u.wetAB.value.set(wt.a, wt.b); set('wetBeck', wt.beck ? 1 : 0); } }   // frenchie (dryStreaks): the wetness uniform feeds only the two streak terms in the GROUND shader; dry floor 0.25
    set('distance', dist); set('grain', look.grain && (p.src.tiles || (D.wetnessOf(look) > 0 && look.wetSheen)) ? 0.4 * (D.wetnessOf(look) > 0 ? 0.5 : 1) : 0);
    const shimAmp = look.heatShimmer === 'high' ? 0.0025 : look.heatShimmer === 'low' ? 0.0008 : 0;   // frenchie (heatShimmer, GPU only): recompile the ground program only when the on/off state flips; OFF = shipped text
    const shimOn = shimAmp > 0, ggOn = look.groundGrass === true, baseSrc = ggOn ? withGroundGrass(shimOn ? withShimmer(GROUND) : GROUND) : shimOn ? withShimmer(GROUND) : GROUND;   // trees-road: groundGrass splice (OFF = shipped text)   // frenchie (wetBounce): compose over the shimmer variant so the two flips cannot overwrite each other
    const wpOn = wbOn && look.wetBouncePlane === true;   // frenchie (crest Ladder A): plane-mirror shader variant; OFF = shipped wetBounce text
    // one check for all flips: a separate shim-first check (as before) reset fragmentShader to baseSrc and left userData.wb true, dropping the wetBounce loop on a shimmer flip
    if (!!mat.userData.wb !== wbOn || !!mat.userData.shim !== shimOn || !!mat.userData.wp !== wpOn || !!mat.userData.gg !== ggOn) { mat.userData.gg = ggOn; mat.fragmentShader = wpOn ? withBouncePlane(withWetBounce(baseSrc)) : wbOn ? withWetBounce(baseSrc) : baseSrc; mat.userData.wb = wbOn; mat.userData.shim = shimOn; mat.userData.wp = wpOn; mat.userData.baseFragment = mat.fragmentShader; mat.userData.p2 = undefined; mat.needsUpdate = true; }   // shading() rebuilds from this variant (before 12-02 it kept whatever it first saw, and dropped the variant on its next rebuild)
    const m2On = look.haloMoment === 'moment2'; haloM2 = m2On;   // P3-M2/glm5.2: recompile the ground program when moment2 flips; OFF = the #ifdef HALO_M2 blocks are stripped (shipped text, 13 samplers); ON = the blocks are compiled in (14 samplers, under the 16 limit)
    const taaOn = !m2On && (['2', '3', '4'].includes(String(look.haloTaa)) || ['1', '2'].includes(String(look.haloFarFine))); haloTaaD = taaOn; haloQuickD = taaOn && ['2', '3', '4'].includes(String(look.haloTaa)) && look.carBeamLimit === 'quick';   // FF (haloFarFine) reads its mixed layout through the same multi-table lookup   // TAA (haloTaa): the ground program compiles the history loop only when on; off = the #ifdef HALO_TAA blocks are stripped (shipped text)
    if (!!mat.userData.taa !== taaOn) { mat.defines = mat.defines || {}; if (taaOn) mat.defines.HALO_TAA = 1; else delete mat.defines.HALO_TAA; mat.userData.taa = taaOn; mat.needsUpdate = true; }
    if (!!mat.userData.m2 !== m2On) { mat.defines = mat.defines || {}; if (m2On) mat.defines.HALO_M2 = 1; else delete mat.defines.HALO_M2; mat.userData.m2 = m2On; mat.needsUpdate = true; }
    set('shimmerAmp', shimAmp); set('shimmerT', (performance.now() * 0.001) % 512);
    const vg = p.src.verge; set('vergeWidth', vg[1] || 1.5); u.verge.value.set(D.MAT_KEYS.indexOf(vg[0]), D.MAT_KEYS.indexOf(vg[2] || vg[0]));
    const materials = D.materials(look), width = D.MAT_KEYS.length;
    if (ggOn) { const outer = materials[vg[2] || vg[0]], gr = materials.grass; set('grassTint', new T.Vector3(...gr.rho.map((g, i) => g / Math.max(1e-4, outer.rho[i])))); set('grassAll', (vg[2] || vg[0]) === 'grass' ? 1 : 0); }   // trees-road groundGrass
    D.MAT_KEYS.forEach((k, i) => { const m = materials[k]; materialData.set(m.rho, i * 4); materialData.set(m.emit || [0, 0, 0], (3 * width + i) * 4); materialData.set(m.retro || [0, 0, 0], (width + i) * 4); materialData.set(m.gloss ? [m.gloss.a, m.gloss.F0, 0, 0] : [0, 0, 0, 0], (2 * width + i) * 4); }); materialTexture.needsUpdate = true;
    materialTexture.needsUpdate = true;   // the table is rewritten every render (the wire albedo is a live option); without this the GPU keeps the old rows
    const marks = world.markings || p.src.markings.map(m => m.pat ? { ...m, pat: { ...m.pat, s0: m.pat.s0 - dist % m.pat.period, s1: m.pat.s1 - dist % m.pat.period } } : m);
    if (marks.length > 128) throw Error('too many ground markings'); set('nMark', marks.length);
    const skips = marks.find(m => m.skip)?.skip || []; if (skips.length > 16) throw Error('too many marking openings'); set('nSkip', skips.length); skips.forEach((q, i) => u.skip.value[i].fromArray(q));
    marks.forEach((m, i) => { markData.set([m.o0, m.o1, D.MAT_KEYS.indexOf(m.mat), m.skip ? 1 : 0], 4 * i); const pat = m.pat; markData.set(pat ? [pat.s0, pat.s1, pat.period, pat.on] : [0, 0, 0, 0], 4 * (128 + i)); }); markTexture.needsUpdate = true;
    const crossings = world.crossings || []; if (crossings.length > 64) throw Error('too many crossings'); set('nCross', crossings.length); crossings.forEach((c, i) => u.crossing.value[i].set(c.s0, c.s1, c.o0, c.o1));
    set('nPart', 0); u.arc.value.set(A && A.R || 0, A && A.sg || 0);
    if (A && A.tiles && !p.touge) {
      const parts = [];
      for (const tile of A.tiles) for (const [offset, len, c] of tile.curvature ? [[0, 50, 0], [50, 100, tile.curvature], [150, 50, 0]] : [[0, 200, 0]]) {
        const s = tile.s0 + offset - dist, q = A.at(s); parts.push({ s, len, c, q });
      }
      if (parts.length > 64) throw Error('too many route parts'); set('nPart', parts.length);
      parts.forEach(({ s, len, c, q }, i) => { u.part.value[i].set(q.p[0], q.p[1], Math.atan2(q.t[1], q.t[0]), c); u.partShape.value[i].set(s, len, 0, 0); });
    }
    u.eye.value.fromArray(p.eye || [-2,.37,1.2]);
    if (p.touge) {
      const a = globalThis.RF.Touge.attitude(dist, world.A ? world.A.touge : true, world.A), [f,l,n] = [a.forward,a.left,a.up];   // elevatedView: pitch/roll from the route's own height (flat scenes: identity)
      u.worldFromCar.value.set(f[0],l[0],n[0],f[1],l[1],n[1],f[2],l[2],n[2]); u.carFromWorld.value.copy(u.worldFromCar.value).transpose();
      u.eye.value.applyMatrix3(u.worldFromCar.value); u.lamp.value.forEach((q,i) => { if(i<p.lamps.length)q.applyMatrix3(u.worldFromCar.value); });
    } else u.carFromWorld.value.identity();   // flat frames: a pass frame earlier in the session must not leave its rotation behind
    if (wbOn && look.wetBouncePlane === true) p.lamps.forEach((l, i) => {   // frenchie (crest Ladder A, Anya ruling 7edc): mirror about the LOCAL ROAD PLANE at the lamp's road-contact point, computed in WORLD frame now that worldFromCar is set (nicholl FINDING 1: the shipped :306 lampM stays car-frame while the shader's P is world). Flat road: n = z-hat and C under the lamp => lampM' = [x,y,-z] exactly.
      if (p.touge) {
        const Lw = new T.Vector3(l[0], l[1], l[2]).applyMatrix3(u.worldFromCar.value), f = A.frame(Lw.x, Lw.y), q = A.surface(f.s, f.off), nw = q.normal, Cw = [Lw.x, Lw.y, A.height(f.s, f.off)];
        const d = (Lw.x - Cw[0]) * nw[0] + (Lw.y - Cw[1]) * nw[1] + (Lw.z - Cw[2]) * nw[2];
        u.lampM.value[i].set(Lw.x - 2 * d * nw[0], Lw.y - 2 * d * nw[1], Lw.z - 2 * d * nw[2]); u.lampN.value[i].fromArray(nw);
      } else u.lampN.value[i].set(0, 0, 1);   // flat: wfc = identity and the :306 lampM is already the plane mirror
    });

    set('pitch', p.pitch || 0); set('yaw', p.yaw || 0); u.cornering.value.set(p.cornerLeft || 0,p.cornerRight || 0);
    const traffic0 = p.trafficBeams ? D.trafficSources(world.objects, p.eye, p, world.A) : [], traffic = look.carBeamLimit === 'quick' ? D.mergeFarPairs(traffic0, p.eye || D.eyeFor()) : traffic0; set('nTraffic', traffic.length);
    // BA5: a symmetric-mode car with a pool pick reads its beam from the atlas. No pool, or any other mode: the single table, as before.
    u.waterT.value = (p.time || 0) % 1000;
    otherD = !!p.trafficTint && traffic.length > 0; u.otherRGB.value.fromArray(p.trafficTint || [1, 1, 1]);
    const pool = D.trafficAtlasPool(p, traffic), atlas = !!pool;   // HB: high-dip always packs the atlas (pool + built-in low + built-in high)
    atlasOn = atlas;
    if (atlas) {
      atlasFor(pool);
      set('otherBeam', atlasTexture);   // not aliased to otherTexture: the single-table path disposes that one
      otherRef = null;   // the single table is rebound when the atlas is switched off
    } else if (traffic.length) {
      const b = D.trafficBeam(p), L = b.lut;
      if (otherRef !== L) { if (otherTexture) otherTexture.dispose(); otherRef = L; otherTexture = texture(L.data, L.nh, L.nv, T.RedFormat); set('otherBeam', otherTexture); }
      u.otherLutInfo.value.set(L.h0, L.v0, L.step, 0); u.otherLutSize.value.set(L.nh, L.nv); set('otherConvention', b.conv === 'B' ? 1 : b.conv === 'S' ? 2 : 0);
    }
    if (traffic.length) {
      traffic.forEach((q, i) => {
        if(p.touge){const f=world.A.frame(q.x,q.y),a=world.A.surface(f.s,f.off);u.trafficPitch.value[i]=Math.atan(a.grade*(q.nx*f.t[0]+q.ny*f.t[1]));
        }
        u.trafficLamp.value[i].set(q.x, q.y, q.z, q.w); u.trafficDir.value[i].set(q.nx, q.ny);
        if (atlas) u.trafficBeamIdx.value[i >> 2].setComponent(i & 3, q.idx !== undefined ? q.idx : D.trafficPickIndexOf(p, q.car));   // HB: a high-dip source carries its slot
        litCars[i] = q.car;
        if (carCutD) { const k = atlas ? u.trafficBeamIdx.value[i >> 2].getComponent(i & 3) : 0, t = u.beamTint.value[k], o = p.trafficTint || [1, 1, 1]; u.carPeak.value[i >> 2].setComponent(i & 3, q.w * (atlas ? peakOf(atlasLuts[k]) * u.beamMeta.value[k].w * Math.max(1, t.x, t.y, t.z) : peakOf(D.trafficBeam(p).lut)) * Math.max(1, ...o)); }   // CARBEAMLIMIT: the most this lamp gives in any direction
      });
    }
    { // SIGLIGHT (option signalLight, flat and tile scenes): the nearest 8 lit signal heads within 200 m light the road and objects
      const sg = !p.touge && p.look && p.look.signalLight === true ? signalConeLamps(world.objects, true) : [], eye = p.eye || [-2, 0.37, 1.2];
      const near = sg.map((L) => ({ L, r: Math.hypot(L.x - eye[0], L.y - eye[1], L.z - eye[2]) })).filter((q) => q.r < 200).sort((a, b) => a.r - b.r).slice(0, 8);
      near.forEach(({ L }, i) => { const em = L.emit, mx = Math.max(em[0], em[1], em[2]) || 1, st = L.st; u.sigL.value[i].set(L.x, L.y, L.z, sigCd(L)); u.sigN.value[i].set(st[0], st[1], 0); u.sigRGB.value[i].set(em[0] / mx, em[1] / mx, em[2] / mx); });
      u.nSig.value = near.length; sigLightD = near.length > 0; sigStat = near.length;
      // no wet-road entry here: a lit signal disc is already in the reflection list through surfaceSources (surfaceSheen, ~190 cd at the eye)
    }
    const lights = world.lights || [], look0 = p.look || {}, refl0 = !(u.sheen.value > 0) ? [] /* every shader use is behind sheen > 0: a dry road needs no list (12-23, ~2 ms of JS a frame) */ : D.reflectionSources(world.objects, { ...p, pointLights: lights, holdAt: p.glareReuse === 'on' && p.touge ? dist : undefined }).concat(lights.filter((q) => !q.dry)), reflAll = look0.streakOcclusion === true ? D.streakVisible(refl0, p.eye || D.eyeFor(), world.objects) : refl0, reflections = D.streakPick(reflAll, p.eye || D.eyeFor(), D.streakLimitOf(look0));   // STREAKOCC: drop sources whose light path to the road mirror point is blocked
    streakPatD = look0.streakLampPattern === true && p.lampRoad === 'table'; if (streakPatD) reflections.forEach((q, i) => street(u.reflStreet.value, i, q.street || [0, 0]));   // STREAKPAT
    { const c = p.lampRGB || [1, 1, 1]; tintD = c.some((v) => Math.abs(v - 1) > 1e-6); if (tintD) for (let i = 0; i < reflections.length; i++) { const q = reflections[i], k = +q.retro || 0; if (k > 0) reflections[i] = { ...q, rgb: q.rgb.map((v, j) => v * (1 + k * (c[j] - 1))) }; } }   // LAMPTINT: a sign's streak carries our lamps' colour only for the share they light
    for (const [name, values] of [['light', lights], ['reflection', reflections]]) { if (values.length > 64) throw Error('too many ' + name + ' sources'); set(name === 'light' ? 'nLight' : 'nReflection', values.length); values.forEach((q, i) => { u[name].value[i].set(q.x, q.y, q.z, q.cd); u[name + 'RGB'].value[i].fromArray(q.rgb); if (name === 'reflection') u.reflRetro4.value[i >> 2].setComponent(i & 3, +q.retro || 0); }); }   // RETROCONE: reflRetro
    { const P = p.touge && RF.Touge && RF.Touge.plan ? RF.RoadWorld.lampPairs(lights) : null; tunLampD = !!(p.touge && RF.Touge && RF.Touge.plan); u.tunN.value.set(P ? P.first : 0, P ? P.pairs : 0); if (P) { u.tunO.value.set(...P.o); u.nLight.value = P.first; } }   // TUNLAMP
    lights.forEach((q, i) => street(u.lightStreet.value, i, q.street || q.lampStreet || [0, 0]));   // always written: 3D-road lamps carry lampStreet, and until 12-27 they read whatever the scene before had left here. (0, 0) = no side, plain light
    // LAMP-DIST: each lamp's street side (line above)
    u.lampRoadOn.value = p.lampRoad === 'table' ? 1 : 0;
    if (u.lampRoadOn.value) { const f = new Float32Array(480); f.set(LAMP_DIST.classes[p.lampClass || 'III'][kindOfLamp(p.lampKind)]); u.lampDistTab4.value = f; }
  }
  const G = renderer.__gate; for (const m of [mat, pass.material, pass.skyMaterial, tabMesh.material]) G.base.add(m); G.undo.clear(); G.undo.add(() => { trafficMaps.forget(); pass.forget(); });
  return {
    version: T.REVISION,
    // GATE: can() = this browser builds shaders in the background; begin()/end() around a frame; end() = draws skipped: held (something that was in the picture, or the ground) and fresh (a new kind of object);
    // waiting() = shaders still being built; flush() = forget the fog tables, which a frame with skipped draws may have filled with nothing
    gate: {
      can: () => !!(globalThis.SL_COMPILE && globalThis.SL_COMPILE.parallel), begin() { G.on = true; G.held = G.fresh = 0; }, end() { G.on = false; if (G.held + G.fresh) for (const f of G.undo) f(); return { held: G.held, fresh: G.fresh }; }, skipped: () => (G.on ? G.held : 0) + (G.on ? G.fresh : 0), held: () => G.held,
      waiting() { const now = performance.now(), limit = globalThis.SL_BG_LIMIT || 120000; for (const [q, at] of G.wait) if (!q.program || gl.isContextLost() || q.isReady()) G.wait.delete(q); else if (now - at > limit) { G.wait.delete(q); G.late.add(q); } return G.wait.size; } /* late: never reported ready; drawn anyway, and the driver is waited for as before the gate */, flush() { dropAll(); tabSize = ''; }, trim: () => G.trim(), kept: () => G.kept.size,
    },
    lampConeState() { return lampCone.state(); },
    signalLightCount() { return sigStat; },   // SIGLIGHT test hook: signals lighting surfaces this frame
    lampConeLowStat() { return lampCone.lowStat(); },
    scatUniformsForTest() { const g = (k) => (u[k] ? u[k].value : undefined); return { gFwd: g('scatGFwd'), gBack: g('scatGBack'), wFwd: g('scatWFwd'), rMin: g('scatRMin'), sMax: g('scatSMax'), ambient: g('ambient'), wetModel: g('wetModel') }; },   // WX test hook: the own-beam phase and the uniforms set after it on the same line   // LCR test hook: low-res cone draws, lamps, glow image size
    // BRIEF J test hooks (read-only): haloTableBytes('bin'|'cum') = the halo table as read back (w, h, type, base64 of the raw texels); shadowStats() = shadow pass counters.
    haloTableBytes(which) { const t = which === 'cum' ? halo.cumTable : halo.table; if (!t) return null; const n = t.width * t.height * 4, f = t.texture.type === T.FloatType, buf = f ? new Float32Array(n) : new Uint16Array(n); renderer.readRenderTargetPixels(t, 0, 0, t.width, t.height, buf); const b = new Uint8Array(buf.buffer); let str = ''; for (let i = 0; i < b.length; i++) str += String.fromCharCode(b[i]); return { w: t.width, h: t.height, type: f ? 'float' : 'half', b64: btoa(str) }; },
    shadowStats() { return pass.shadowStats(); }, passOverdraw() { return pass.overdraw(renderer); }, passRibbon() { const g = pass.geometry.attributes; return g.position ? { p: Array.from(g.position.array), n: Array.from(g.normal.array), uv: Array.from(g.routeUV.array) } : null; },   // RC test hook
    uniformForTest(k) { const x = u[k] && u[k].value; return x && x.toArray ? x.toArray() : x; }, passDefinesForTest() { return Object.assign({}, pass.material.defines || {}); },   // DRYGRAZE test hooks (read-only)
    passMaterialText() { return { v: pass.material.vertexShader, f: pass.material.fragmentShader }; },   // PT test hook   // OVD test hook: ribbon layers per pixel
    lampConeTime(gl, n, repeats) { return lampCone.time(gl, n, repeats); },
    // LAMP-CONE-OBJECTS test hooks (inert in production: nothing calls them outside tests). lampConeObjects(false) = pre-fix frame; lampConeCap(t) forces the
    // object-pass distance to t metres (0 = use depth); lampConeTimeObjects = GPU ms of the object-pass draw; objectBuffers = last object frame, read back.
    lampConeObjects(on) { return lampCone.setObjects(on); },
    lampConeCap(t) { return lampCone.setCap(t); },
    lampConeDepth(m) { return lampCone.setDepthMode(m); },   // CD test hook: 'off' = the pre-CD frame (no scene-depth limit), 'on' = limit on flat frames too, 'auto' (default) = pass frames only
    lampConeReach(n) { return lampCone.setReach(n); },   // measurement only: caps the cone's integral to n metres in both passes (0 = off, the shipped behaviour)
    lampConeTimeObjects(gl, repeats) { return lampCone.timeObjects(gl, repeats); },
    // CD test hook: the scene (ground-pass) target's depth as ray distance in metres (depth * 5000), row 0 = bottom as the target; null before the first frame. { W, H, t: Float32Array(W*H) (.x of each rgba group)}
    sceneDepth() { if (!target) return null; const t = readDepthMetres(target); const W = target.width, H = target.height, o = new Float32Array(W * H); for (let i = 0; i < W * H; i++) o[i] = t[4 * i]; return { W, H, t: o }; },
    // shadeOnce test hook (inert): the last pre-pass depth (R = t/5000, 1 = nothing) and how much of it holds a surface
    preDepthStats() { if (!preTarget) return null; const W = preTarget.width, H = preTarget.height, px = new Float32Array(W * H * 4); renderer.readRenderTargetPixels(preTarget, 0, 0, W, H, px); let n = 0, s = 0; for (let i = 0; i < px.length; i += 4) if (px[i] < 1) { n++; s += px[i]; } return { W, H, covered: n / (W * H), meanT: n ? s / n * 5000 : null }; },
    objectBuffers() {
      if (!objectTarget) return null;
      const W = objectTarget.width, H = objectTarget.height;
      const col = new Float32Array(W * H * 4); renderer.readRenderTargetPixels(objectTarget, 0, 0, W, H, col);
      const t = readDepthMetres(objectTarget);
      return { W, H, rgba: col, t };   // t is the .x channel of each pixel group: object distance in metres (depth * 5000)
    },
    coneState() { return { ...beamCone.state(), programs: beamCone.programs() }; },   // CP test hook: the lamps handed over this frame (pos, W * share, share, angle)
    smState() { const n = halo.sm ? halo.sm.maps : 0; return { maps: Array.from({ length: n }, (_, i) => ({ e: u.smE.value[i].toArray(), f: u.smF.value[i].toArray(), l: u.smL.value[i].toArray(), u: u.smU.value[i].toArray(), p: u.smP.value[i].toArray() })), res: u.smRes.value.toArray(), cars: halo.sm, stat: { ...trafficMaps.stat }, smOf: u.smOf.value.slice(0, 4).map((v) => v.toArray()), road: !!pass.material.userData.smr, objRecv: (() => { let lit = 0, flag = 0, took = 0; objectView.scene.traverse((ob) => { const ms = ob.material ? [].concat(ob.material) : []; for (const m of ms) { if (!m.userData || !m.userData.p2) continue; lit++; if (m.userData.smr) flag++; if (String(m.fragmentShader).includes('smRoadF(i,p,n)')) took++; } }); return { lit, flag, took }; })() /* SM4 test hook: lit object programs, flagged to receive, actually rewritten */ }; }, smRead(m) { return trafficMaps.read(m); },
    // SM4 check (test hook, 12-02): the objects' copy of the car-map test (smRoadF with SM_SLOPE) at given world points: pts [{p:[x,y,z], n:[x,y,z]}];
    // returns { v: rows[lamp][point] (shadowed fraction 0..1, one row per traffic lamp), ribbon: the caster ribbon's world positions and index }. Call after a frame.
    smProbe(pts) {
      const N = pts.length, L = u.nTraffic.value; if (!N || !L || !u.smTex.value) return null;
      const data = new Float32Array(N * 2 * 4); pts.forEach((q, i) => { data.set([q.p[0], q.p[1], q.p[2], 0], i * 4); data.set([q.n[0], q.n[1], q.n[2], 0], (N + i) * 4); });
      const tex = new T.DataTexture(data, N, 2, T.RGBAFormat, T.FloatType); tex.needsUpdate = true;
      const mat = new T.ShaderMaterial({ uniforms: { pts: { value: tex }, carFromWorld: u.carFromWorld, smTex: u.smTex, smE: u.smE, smF: u.smF, smL: u.smL, smU: u.smU, smP: u.smP, smRes: u.smRes, smOf: u.smOf, smSoft: u.smSoft },
        vertexShader: 'void main(){gl_Position=vec4(position.xy,0.0,1.0);}',
        fragmentShader: '#define SM_SLOPE\nuniform mat3 carFromWorld; uniform sampler2D pts;\n' + SM_DECL + SM_ROAD + 'void main(){ivec2 c=ivec2(gl_FragCoord.xy); vec3 p=texelFetch(pts,ivec2(c.x,0),0).xyz, n=normalize(texelFetch(pts,ivec2(c.x,1),0).xyz); gl_FragColor=vec4(smRoadF(c.y,p,n),0.0,0.0,1.0);}' });
      const quad = new T.Mesh(new T.PlaneGeometry(2, 2), mat), sc = new T.Scene(); quad.frustumCulled = false; sc.add(quad);
      const rt = new T.WebGLRenderTarget(N, L, { type: T.FloatType, format: T.RGBAFormat, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter }), out = new Float32Array(N * L * 4);
      renderer.setRenderTarget(rt); renderer.render(sc, new T.Camera()); renderer.readRenderTargetPixels(rt, 0, 0, N, L, out); renderer.setRenderTarget(null);
      rt.dispose(); mat.dispose(); quad.geometry.dispose(); tex.dispose();
      const g = pass.geometry;
      return { v: Array.from({ length: L }, (_, l) => Array.from({ length: N }, (_, i) => out[(l * N + i) * 4])), ribbon: { pos: Array.from(g.attributes.position.array), index: Array.from(g.index.array) }, cfw: u.carFromWorld.value.elements.slice() };
    },   // SM test hooks
    haloState() { return { fine: halo.fine || null, taa: halo.taa || null, far: halo.far || null, div: halo.div || 0, jit: halo.jit || false, blur: halo.blur || 0, dblur: halo.dblur || 0, lw: halo.lw || 0, cross: halo.cross || 0, nb: halo.nb || 0, moment: halo.moment || 0, width: halo.width || 0, ce: halo.ce || 0, drawn: halo.drawn, lamps: halo.lamps, passes: halo.passes, tab: halo.tab, on: u.haloOn.value, ms: halo.ms, bins: halo.edges.length, tabClamp: halo.tabClamp, edges: halo.edges.slice() }; },   // SR: edges = this frame's bin upper edges (test hook)
    haloTqPoll() { return halo.tqPoll(); }, crestTqPoll() { return pass.crestTqPoll(renderer); },   // test hook: GPU ms of the halo table draws (set globalThis.SL_HALO_TQ first)
    crestProbe(pts) { return pass.crestProbe(renderer, pts); },   // E2 test hook: the height map's z at world xy points
    crestState() { return { occ: halo.occ, ...pass.crestStats() }; },   // E2 test hook: the height map's bounds and render counts; occ = the table used it this frame
        haloProbe(sx, sy) { return halo.probe(sx, sy); }, haloSources() { return halo.sources; }, haloBeamAt(i, x, y, z) { const L = halo.sources[i]; return D.trafficAt ? D.trafficAt(L, null, x, y, z) : null; },
    haloLookup(bins, d, moment) { return haloLookup(bins, d, halo.edges, moment); }, haloEdges() { return halo.edges.slice(); },
    programCount() { return renderer.info.programs ? renderer.info.programs.length : -1; },
    // BB3 test hook: the lamp tint currently in the lampRGB uniform (what the GPU lights with)
    lampUniform() { return u.lampRGB && u.lampRGB.value ? u.lampRGB.value.toArray() : null; },
    tableUniforms() { return { steps: u.tableSteps ? u.tableSteps.value : null, h: u.tableH ? u.tableH.value : null, bias: u.tableBias ? u.tableBias.value : null }; },   // step5-preview: an inert read-only test hook so tests/ignored-when.js can measure the scatter/scatterMode ignoredWhen rules (the pass air beam keeps the flat basis)
    // BA5 test hook: what the GPU got this frame: whether the atlas is on, the beam count, each lit source's atlas index, and the tints
    atlasState() { const n = u.nTraffic.value; return { on: atlasOn, beams: atlasPacked ? atlasPacked.count : 0, nTraffic: n, cars: litCars.slice(0, n), idx: Array.from({ length: n }, (_, i) => u.trafficBeamIdx.value[i >> 2].getComponent(i & 3)), tints: atlasPacked ? Array.from({ length: atlasPacked.count }, (_, i) => u.beamTint.value[i].toArray().slice(0, 3)) : [] }; },
    setProbe(pr) { probe = pr || null; halo.gst = probe; },   // GST: halo.gst, not halo.probe (that name is the existing haloProbe test hook)
    render(p, world, dist, destination, objectDestination, ss = 1) {
      // FPS badge (12-02): every triangle the GPU drew last frame (maps, ground, objects, full-screen passes); three's per-call counters accumulate until here
      frameTris = renderer.info.render.triangles; renderer.info.autoReset = false; renderer.info.reset();
      update(p, world, dist);
      { const rd = !!(world && world.A && world.A.ground), ud = pass.material.userData; if (!!ud.rd !== rd) { ud.rd = rd; if (!ud.vertexPlain) ud.vertexPlain = ud.vertexBase; ud.vertexBase = rd ? ud.vertexRoad : ud.vertexPlain; ud.baseFragment = rd ? (ud.fragRoadText = ud.fragRoadText || ud.fragRoad()) : ud.td ? ud.fragDetail : ud.fragPlain; ud.p2 = undefined; } }   // the endless road: its own ribbon text
      if (!pass.material.userData.rd) { const td = !!(world && world.A && world.A.terrainDetail), ud = pass.material.userData; if (!!ud.td !== td) { ud.td = td; ud.baseFragment = td ? ud.fragDetail : ud.fragPlain; ud.p2 = undefined; } }   // PROTOTYPE terrainDetail: the ribbon's base text (shading() recomposes from it)
      skyD = !!skyMode(p); if (skyD) nightSky.update(p, dist, world.A, D.sigmaOf(p.look || {})); pass.skyLast(skyD);   // NIGHT SKY
      moonD = !!(skyD && objectDestination && p.look.moonShadows === 'on'); if (!moonD) moon.off();
      fogD = fogLightOn(p) && !!objectDestination; if (fogD && !fog) fog = fogLight(renderer, u); if (fog && !fogD) fog.off();   // FOG LIGHT
      bounceD = p.touge && objectDestination ? bounceLevel(p.look, fogD) : 0; if (bounceD && !bounce) bounce = bounceLight(renderer, u, pass.skyMaterial.userData.baseFragment || pass.skyMaterial.fragmentShader); if (bounce && !bounceD) bounce.off();   // BOUNCED LIGHT
      const extras = !!(p.trafficBeams || p.lampPitch || p.pitch || p.afs || p.corneringLamps || p.yaw || p.cornerLeft || p.cornerRight); const tableOn = u.scatMode.value === 1; shading(mat, extras, false, tableOn); shading(pass.material, extras, true, tableOn, true, smOn(p) && (p.look || {}).trafficShadowRoad !== 'off'); shading(pass.skyMaterial, extras, true, tableOn);   // B10: the pass blends too (the banks are packed, see uniforms.mjs)
      u.scatUV.value.set(1 / p.w, 1 / p.h); u.haloUV.value.set(1 / p.w, 1 / p.h); if (tableOn) {
        // TOUGE-AIR-RIBBON: the table pre-pass builds a level car-frame ray, so it must see the car-frame eye and lamps; on a pass frame the uniforms hold the world-aligned
        // (rotated) copies for the lit passes. Swap the unrotated values (p.eye, p.lamps) in for the table only, then put back what was there. No `touge` test: on a flat frame the
        // values written are the ones already in the uniforms, so flat output is unchanged.
        const kept = { eye: u.eye.value.clone(), lamp: u.lamp.value.map((q) => q.clone()) };
        u.eye.value.fromArray(p.eye || [-2, .37, 1.2]); u.lamp.value.forEach((q, i) => { if (i < p.lamps.length) q.fromArray(p.lamps[i]); });
        if (probe) probe.lap('prep');
        try { runTable(p, extras, dist); } finally { u.eye.value.copy(kept.eye); u.lamp.value.forEach((q, i) => q.copy(kept.lamp[i])); }
        if (probe) probe.lap('air table');
      }
      // E2 crest occlusion (option crestOcclusion 'on', pass frames with a halo): the ribbon is brought up to date and its height map rendered BEFORE the table is built (update() otherwise runs after it, a frame late).
      // Off: nothing here runs, the table pass is the old text and the frame is byte-identical.
      // SMF: with traffic shadows on, the height map is built too: it is the fallback test for cars that get no map (past the trafficShadows count or the map cap), whatever crestOcclusion says.
      // RB1: the ribbon is rebuilt at most once per frame. The crest map, the traffic shadow maps and the pass draw all called pass.update() with the same route and dist
      // (up to 3x a frame, ~1.9 ms each on an 18 Pro Max, ~4.6 on a 12 Pro Max, GST 11-28); the second and third rebuilds wrote identical values.
      let ribboned = false; const ribbon = () => { if (!ribboned) { pass.update(world.A, dist, !!(p.look && p.look.ribbonCache)); ribboned = true; } };   // RC: ribbonCache keeps rows between frames
      let occ = null; if (p.touge && !p.airHold && p.look && (p.look.crestOcclusion === 'on' || (p.look.trafficShadows && p.look.trafficShadows !== 'off')) && D.haloN(p)) { ribbon(); occ = pass.heightMap(renderer); if (occ) occ = { ...occ, wfc: u.worldFromCar.value }; }
      // SM: the maps need the ribbon up to date before the table is built (as E2). sm = null (off, flat frames): the table is the old one.
      let sm = null, objDone = false; if (smOn(p) && !p.airHold) {   // CSD (12-02): no longer gated on the halo (haloN): the road keeps its car shadows in clear air
        ribbon(); const oc = objectDestination && p.look.trafficShadowObjects !== 'off'; if (oc) { if (probe) probe.lap('crest map'); objectView.update(p, world.objects, ss, world.A || p.A, world.rail, world.furn, world.wires); objDone = true; if (probe) probe.lap('objects'); }   // GST (12-02): the early objects update gets its own stage; SM1b: this frame's instances, before the maps
        sm = { render: (list, res) => trafficMaps.render(pass.geometry, u.carFromWorld.value, pass.geomVer, list, res, oc && !globalThis.SL_SM_NOOBJCAST ? objectView.casters : null) }; }
      // PROTOTYPE lampShadows: maps for the nearest street lamps, from this frame's mesh trees and plants (so the object update runs first), before the road is drawn
      const lsN = objectDestination && p.meshTrees && p.lampShadows && p.lampShadows !== 'off' ? +p.lampShadows : 0;
      if (lsN) { if (!objDone) { if (probe) probe.lap('crest map'); objectView.update(p, world.objects, ss, world.A || p.A, world.rail, world.furn, world.wires); objDone = true; if (probe) probe.lap('objects'); } lampSmD = lamps.render(world.lights || [], p.eye || D.eyeFor(), lsN, objectView.casterList(), u, !!p.touge); if (probe) probe.lap('lamp shadows'); }
      else if (lampSmD) { lamps.clear(u); lampSmD = false; }
      if (moonD) { if (!objDone) { if (probe) probe.lap('crest map'); objectView.update(p, world.objects, ss, world.A || p.A, world.rail, world.furn, world.wires); objDone = true; if (probe) probe.lap('objects'); } ribbon();
        if (probe) probe.lap('crest map'); moon.place(u.skyMoon.value, world.A, { ...globalThis.RF.Touge.absPose(dist), ...MOON_DIR }, world.A.zAbs || 0); moon.render(objectView.casterList(), pass.geometry, world.objects); if (probe) probe.lap('moon shadows'); }   // MOON SHADOWS
      if (bounceD) { ribbon(); if (probe) probe.lap('crest map'); shading(bounce.material, extras, true, false); if (globalThis.RF.Touge.plan) bounce.tunnel(p, dist, world.A, world.lights || []); else u.bncT0.value.w = 0; if (bounceD === 1) u.bncOn.value = 0; else bounce.beam(u.lamp.value.slice(0, u.nLamp.value), p.lampRGB || [1, 1, 1], pass.geometry, world.objects); if (probe) probe.lap('bounced light'); }   // BOUNCED LIGHT
      if (fogD) { const c = p.lampRGB || [1, 1, 1], f = new T.Vector3(1, 0, 0).applyMatrix3(u.worldFromCar.value), n = u.nTraffic.value, one = n && !atlasOn ? D.trafficBeam(p).lut : null;
        fog.render(p, dist, world.A, u.sigma.value, world.lights || [], { lamps: u.lamp.value.slice(0, u.nLamp.value), dir: f.toArray(), rgb: c, lut: p.lut }, Array.from({ length: n }, (_, i) => { const q = u.trafficLamp.value[i], d = u.trafficDir.value[i], k = atlasOn ? u.trafficBeamIdx.value[i >> 2].getComponent(i & 3) : 0, t = u.beamTint.value[k]; return { car: litCars[i], x: q.x, y: q.y, z: q.z, w: q.w * (atlasOn ? u.beamMeta.value[k].w : 1), nx: d.x, ny: d.y, pitch: u.trafficPitch.value[i] || 0, tint: atlasOn ? [t.x, t.y, t.z] : p.trafficTint ? [p.trafficTint[0], p.trafficTint[1], .93 * p.trafficTint[2]] : [1, 1, .93], lut: atlasOn ? atlasLuts[k] : one }; }), occ || (ribbon(), pass.heightMap(renderer))); if (probe) probe.lap('fog light'); }   // FOG LIGHT
      if (probe) probe.lap('crest map');   // GST: everything since the last lap (prep when the air table is off) up to the halo build
      const smCars = p.airHold ? null : halo.carMaps(p, world, sm); if (probe && smCars) probe.lap('car shadow maps');   // CSD (12-02): the car maps, made before (and without) the halo
      if (!p.airHold) halo.build(p, world, occ, smCars); else { u.haloOn.value = 0; halo.cone = null; halo.sm = null; halo.smCars = null; }
      if (probe) probe.lap('halo uniforms');
      u.smSoft.value = { off: 0, '3x3': 2 }[(p.look || {}).trafficShadowSoft] ?? 1;   // SM3 PCF (option trafficShadowSoft, default 2x2)
      for (let i = 0; i < 64; i++) { const c = smCars && i < u.nTraffic.value ? smCars.get(litCars[i]) : undefined; u.smOf.value[i >> 2].setComponent(i & 3, c === undefined ? 0 : c + 1); }   // SM3: traffic lamp -> its car's map (by car id)   // TOUGE-ELEV B2: touge frames build the halo too (lamps in the car frame, B1)   // SN: a deferred (air-off) frame builds no halo table   // SL: the traffic scatter table, before the GROUND pass reads it (the pass view is skipped)
      renderer.resetState();
      if (!target || target.width !== p.w || target.height !== p.h) { if (target) target.dispose(); target = new T.WebGLRenderTarget(p.w, p.h, { type: T.HalfFloatType, depthTexture: new T.DepthTexture(p.w,p.h,T.FloatType), depthBuffer: true, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); }
      renderer.setRenderTarget(target); const lines = !!(p.touge && objectDestination && p.canvas && pass.material.userData.rd); u.paintMode.value = lines ? 1 : 0;   /* SHARP LINES */ if(p.touge){ribbon();town.update(p,dist,D.sigmaOf(p.look||{}));pass.shadows(renderer);if(probe)probe.lap('pass shadows');renderer.setRenderTarget(target);renderer.render(pass.scene,pass.camera);}else renderer.render(scene, camera);   // GST: on the pass, the ribbon update + own-lamp shadow maps get their own stage
      if (probe) probe.lap('scene');
      lampCone.draw(p, world, target, p.touge ? { eye: u.eye.value, carFromWorld: u.carFromWorld.value, worldFromCar: u.worldFromCar.value } : null);   // LAMP-CONE-MIST: additive in-scatter cone before the blit (no-op unless the lamp cone is on and visibility is set)
      beamCone.draw(halo.cone, target);   // CP: the side-on lamps the table handed over (no-op when none)
      if (probe) probe.lap('cones');
      set('passDepth', target.depthTexture);
      if (failure) throw Error(failure);
      // CPU textures use row zero = top; three's target uses row zero = bottom.
      const blitGround = () => { const source = gl.getParameter(gl.FRAMEBUFFER_BINDING); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, destination); gl.blitFramebuffer(0, 0, p.w, p.h, 0, p.h, p.w, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST); };
      // LCR (option lampConeRes, low-res cone): the glow needs the objects' depth, so the ground layer is copied out after the objects are drawn; legacy copies it here, as before
      const lcLow = lampCone.lowMode(p), lcFr = p.touge ? { eye: u.eye.value, carFromWorld: u.carFromWorld.value, worldFromCar: u.worldFromCar.value } : null;
      if (!lcLow) blitGround();
      if (objectDestination) {
        if (!objectTarget || objectTarget.width !== p.w * ss || objectTarget.height !== p.h * ss) { if (objectTarget) objectTarget.dispose(); objectTarget = new T.WebGLRenderTarget(p.w * ss, p.h * ss, { type: T.FloatType, depthTexture: new T.DepthTexture(p.w * ss, p.h * ss, T.FloatType), depthBuffer: true, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); }
        u.scatUV.value.set(1 / (p.w * ss), 1 / (p.h * ss)); u.haloUV.value.set(1 / (p.w * ss), 1 / (p.h * ss)); if (!objDone) objectView.update(p, world.objects, ss, world.A || p.A, world.rail, world.furn, world.wires); const smObj = smOn(p) && p.look.trafficShadowObjects !== 'off' && !globalThis.SL_SM_NORECV; objectView.scene.traverse(ob => { if (ob.material) shading(ob.material, extras, !!p.touge, tableOn, true, smObj); });   /* SM4 (12-02): objects receive the car maps too (the road's SM3 rewrite), with trafficShadowObjects */ objectView.mask((globalThis.SL_PASS_TEST || {}).objLight === 'skip' ? 1 : false); if (p.shadeOnce && !p.touge) { if (!preTarget || preTarget.width !== p.w * ss || preTarget.height !== p.h * ss) { if (preTarget) preTarget.dispose(); preTarget = new T.WebGLRenderTarget(p.w * ss, p.h * ss, { type: T.FloatType, depthBuffer: true, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); } objectView.prepass(renderer, preTarget); }   /* shadeOnce (trees-road step 3): depth pre-pass, then each pixel shaded once */ const bDepth = p.touge ? objectView.buildingDepth(renderer, target.depthTexture, p.w * ss, p.h * ss) : null; if (bDepth) set('passDepth', bDepth); renderer.setRenderTarget(objectTarget); renderer.setClearColor(0, 0); renderer.render(objectView.scene, objectView.camera); if (bDepth) set('passDepth', target.depthTexture);   // PT objLight 'skip' (benchmark test switch, inert unless set): objects stop after the hit (mask output, wrong picture) to time their lighting
        const lcObj = lcLow ? lampCone.drawLow(p, world, target, objectTarget, lcFr) : lampCone.drawObjects(p, objectTarget);   // LAMP-CONE-OBJECTS: cone added to object pixels up to their distance; leaves the target bound for the blit
        const sgObj = lampCone.drawSignalObjects(p, lcObj || objectTarget, objectTarget.depthTexture);   // SIGOBJ: the signal glow on objects (null = no lit signal, no GL change)
        beamCone.drawObjects(sgObj || lcObj || objectTarget, objectTarget.depthTexture);   // CP: the same for the cone-pass lamps (its own target, left bound; no-op when none)
        if (failure) throw Error(failure);
        const src = gl.getParameter(gl.FRAMEBUFFER_BINDING); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, objectDestination);
        gl.blitFramebuffer(0, 0, p.w * ss, p.h * ss, 0, p.h, p.w, 0, gl.COLOR_BUFFER_BIT, ss > 1 ? gl.LINEAR : gl.NEAREST);
      }
      else if (lcLow) lampCone.drawLow(p, world, target, null, lcFr);
      if (lcLow) { renderer.resetState(); renderer.setRenderTarget(target); blitGround(); }
      sharpOn = !!(objectDestination && p.canvas);   // SHARP REFLECTORS (option sharpReflectors): the far discs at canvas resolution, added by the display step
      if (sharpOn) {
        const [cw, ch] = p.canvas; if (!sharpTarget || sharpTarget.width !== cw || sharpTarget.height !== ch) { if (sharpTarget) sharpTarget.dispose(); sharpTarget = new T.WebGLRenderTarget(cw, ch, { type: T.HalfFloatType, depthBuffer: true, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); }
        renderer.resetState(); for (const m of objectView.sharpList()) shading(m, extras, !!p.touge, tableOn, true, false);
        u.size.value.set(cw, ch); try { objectView.sharpDraw(renderer, sharpTarget, objectTarget.depthTexture, 2 * Math.tan(p.hfov * Math.PI / 360) / (p.w * ss)); if (lines) pass.paintDraw(renderer, sharpTarget, objectTarget.depthTexture); } finally { u.size.value.set(p.w, p.h); u.paintMode.value = 0; }
        if (failure) throw Error(failure);
      }
      if (probe) probe.lap('objects');
      renderer.setRenderTarget(null); renderer.resetState();
    },
    masks(p, ss, debug = false) {
      renderer.resetState(); objectView.mask(debug ? 2 : true); renderer.setRenderTarget(objectTarget); renderer.render(objectView.scene, objectView.camera);
      const width = p.w * ss, height = p.h * ss, pixels = new Float32Array(width * height * 4), mask = new Uint8Array(p.w * p.h), eyes = new Uint8Array(p.w * p.h);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, pixels); pixels.depthBits = gl.getParameter(gl.DEPTH_BITS);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const q = Math.floor((height - 1 - y) / ss) * p.w + Math.floor(x / ss), k = 4 * (y * width + x); mask[q] |= Math.round(pixels[k]); eyes[q] |= Math.round(pixels[k + 1]); }
      objectView.mask(false); renderer.setRenderTarget(null); renderer.resetState();
      if (debug) return pixels;
      return { mask, body: mask.map((b, i) => b & ~eyes[i]) };
    },
    sharpTexture() { return sharpOn && sharpTarget ? renderer.properties.get(sharpTarget.texture).__webglTexture : null; },   // SHARP REFLECTORS: rows bottom-up
    fogLevel() { return fog ? fog.state.level : 0; },   // FOG LIGHT: cd/m2, for the eye's adaptation
    fogLightState() { return fog && fog.probe(); },   // FOG LIGHT test hook
    bounceState() { return bounce && bounce.probe(); },   // BOUNCED LIGHT test hook
    moonState(probe) { return { ...moon.state, on: moonD, probe: probe ? moon.probe() : undefined }; },   // MOON SHADOWS test hook
    lampState(probe) { return { ...lamps.state, define: lampSmD, probe: probe ? lamps.probe(0) : undefined }; },   // probe: read map 0 back (slow; debugging only)   // PROTOTYPE lampShadows
    triangles() { return frameTris; },
    modelState() { return { ...objectView.prototype, ...objectView.models.state, railPieces: objectView.rail.pieces, railTris: objectView.rail.triangles, furnPieces: objectView.furn.pieces, furnTris: objectView.furn.triangles, mapCasters: objectView.mapCasters(), memory:{...renderer.info.memory} }; },
    objectWork(p, ss=1) {
      renderer.resetState();objectView.mask(3);renderer.setRenderTarget(objectTarget);renderer.render(objectView.scene,objectView.camera);
      const pixels=new Float32Array(p.w*p.h*ss*ss*4);gl.readPixels(0,0,p.w*ss,p.h*ss,gl.RGBA,gl.FLOAT,pixels);
      let steps=0,proxyPixels=0,hits=0,maxSteps=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i+2]===1){steps+=pixels[i];proxyPixels++;hits+=pixels[i+1];maxSteps=Math.max(maxSteps,pixels[i]);}
      objectView.mask(false);renderer.setRenderTarget(null);renderer.resetState();return {steps,proxyPixels,hits,maxSteps,stepsPerProxyPixel:proxyPixels?steps/proxyPixels:0,totalStepsPerHitIncludingMisses: hits?steps/hits:0};
    },
    async timeObjects(repeats=8) {
      const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');if(!ext)return {gpuMs:null,reason:'timer extension unavailable'};
      if(gl.getQuery(ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY))return {gpuMs:null,reason:'another timer is active'};
      const query=gl.createQuery();renderer.resetState();objectView.mask(false);renderer.setRenderTarget(objectTarget);
      gl.beginQuery(ext.TIME_ELAPSED_EXT,query);for(let i=0;i<repeats;i++)renderer.render(objectView.scene,objectView.camera);gl.endQuery(ext.TIME_ELAPSED_EXT);
      renderer.setRenderTarget(null);renderer.resetState();gl.flush();
      for(let i=0;i<200;i++){await new Promise(r=>setTimeout(r,10));if(gl.getParameter(ext.GPU_DISJOINT_EXT)){gl.deleteQuery(query);return {gpuMs:null,reason:'disjoint GPU timer'};}
        if(gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)){const gpuMs=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6/repeats;gl.deleteQuery(query);return {gpuMs,repeats};}}
      gl.deleteQuery(query);return {gpuMs:null,reason:'timer timeout'};
    },
    dispose() { if (sharpTarget) sharpTarget.dispose(); renderer.setRenderTarget(null); renderer.debug.onShaderError = null; objectView.dispose(); lamps.dispose(); moon.dispose(); if (bounce) bounce.dispose(); if (fog) fog.dispose(); if (objectTarget) objectTarget.dispose(); if (preTarget) preTarget.dispose(); if (target) target.dispose(); if (atlasTexture) atlasTexture.dispose(); if (beamTexture) beamTexture.dispose(); if (otherTexture) otherTexture.dispose(); materialTexture.dispose(); markTexture.dispose(); mat.dispose(); mesh.geometry.dispose(); pass.dispose(); renderer.resetState(); },       // the renderer itself stays with the GL context (see shared)
  };
}
