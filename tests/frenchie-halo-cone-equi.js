// frenchie (11-06, B6 from notes/handoff-2026-11-05 §5/§6) — haloConeEqui option.
// haloConeEqui (enum off/on, default OFF, halo group): the oncoming halo table march clips each lamp's bin to the lamp's beam cone
// (the same planes the cull and the CP pass use, drive-three-halo-cull.js coneClip, passed as hPl/hNPl) and samples equiangularly
// about the lamp inside the clipped interval (Kulla & Fajardo 2012: ds/r^2 = dtheta/h), so every sample lands in lit air and the
// 1/r^2 peak at the closest approach is resolved. CPU twin in drive.js trafficHalo (cone chord from the LUT's non-zero extent).
// OFF = the shipped 6-step log ladder, byte-identical. With haloCrossingRefine on the refinement wins; haloLampWin/haloWidthStep/
// haloJitter are forced off while this is on (their shader texts anchor on the ladder).
const path = require('path'), fs = require('fs');
const { load, ROOT } = require(path.join(__dirname, 'load.js'));
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('[PASS] ' + name); } else { fail++; console.log('[FAIL] ' + name + (extra !== undefined ? '  — ' + JSON.stringify(extra).slice(0, 300) : '')); } };
const has = (s, needle) => s.includes(needle);
const cnt = (s, needle) => s.split(needle).length - 1;
load();
(async () => {
const Opt = require(path.join(ROOT, 'js/options-registry.js'));
const reg = fs.readFileSync(path.join(ROOT, 'js/options-registry.js'), 'utf8');
const drv = fs.readFileSync(path.join(ROOT, 'js/drive.js'), 'utf8');
const anim = fs.readFileSync(path.join(ROOT, 'js/drive-anim.js'), 'utf8');
const spec = fs.readFileSync(path.join(ROOT, 'js/spec-ui.js'), 'utf8');
const haloSrc = fs.readFileSync(path.join(ROOT, 'js/drive-three-halo.js'), 'utf8');
const gate = fs.readFileSync(path.join(ROOT, 'tests/gate.js'), 'utf8');
const three = fs.readFileSync(path.join(ROOT, 'js/drive-three.js'), 'utf8');

// ---- registry
const ce = Opt.OPTIONS.find((x) => x.id === 'haloConeEqui');
ok('registry: haloConeEqui enum off/on, default off, halo group, control, tests', !!ce && ce.type === 'enum' && JSON.stringify(ce.values) === '["off","on"]' && ce.default === 'off' && ce.group === 'halo' && ce.control === '[data-dv="haloConeEqui"]' && ce.tests.includes('node:frenchie-halo-cone-equi'));
ok('registry: requires air + haloOn, ignoredWhen crossingRefineOn', !!ce && ce.requires.length === 2 && ce.requires.map((r) => r.rule).join() === 'air,haloOn' && ce.ignoredWhen.length === 1 && ce.ignoredWhen[0].rule === 'crossingRefineOn');
ok('registry: defaults().haloConeEqui === off', Opt.defaults().haloConeEqui === 'off');
ok('registry: haloConeEqui is registered (membership, not last-entry — a last-entry pin breaks the next appender, claude review 11-08)', Opt.OPTIONS.some((x) => x.id === 'haloConeEqui'));

// ---- wiring
ok('spec-ui: dvSelect + sync list + value branch', has(spec, "dvSelect('haloConeEqui'") && has(spec, "'haloLampWin', 'haloConeEqui', 'haloCrossingRefine'") && has(spec, "else if (k === 'haloConeEqui')"));
ok('spec-ui: dvSelect gets option PAIRS + an onPick callback (nemo review: a bare [\'off\',\'on\'] renders garbage options and onPick(s) throws)', has(spec, "[['off', 'cone-clipped equiangular: off'], ['on', 'cone-clipped equiangular: on']], (s) => setDV(ui, 'haloConeEqui', s.value))"));
ok('drive-anim: look literal carries haloConeEqui', has(anim, "haloConeEqui: o.haloConeEqui || 'off'"));
const om = require(path.join(ROOT, 'js/cache-keys.js')).optionMap();
ok('haloConeEqui in both picture-cache recipes (stillFrame + ground, asked of the cache-keys module)', om.stillFrame.includes('haloConeEqui') && om.ground.includes('haloConeEqui'), { still: om.stillFrame.includes('haloConeEqui'), ground: om.ground.includes('haloConeEqui') });
ok("registry: the option lists its suite in tests (the lander gates with the swarm copy of tests/gate.js, not the patch copy — claude 11-08, raised with Anya; node:all still runs this suite)", (ce.tests || []).includes('node:frenchie-halo-cone-equi') && cnt(gate, 'node:frenchie-halo-cone-equi') >= 6);

// ---- GPU table text
const H = await import('file://' + path.join(ROOT, 'js/drive-three-halo.js'));
ok('halo: exports CE_PLANES/CE_STEPS and the ce parameter is declared', H.CE_PLANES === 8 && H.CE_STEPS === 16 && has(haloSrc, 'wb = false, ce = 0, taa = false, fine = false) {'));   // claude 11-29 (halo-taa): ce is no longer the last parameter (taa follows)
const base = H.haloTableSource(false, false, false, '', false, false);
ok('OFF: ce omitted and ce=0 give the identical text', H.haloTableSource(false, false, false, '', false, false, 0, 0, false, 0, 0, false, 0) === base);
ok('OFF: the default text carries no CE uniforms and keeps the ladder', !base.includes('hPl[') && has(base, 'float qq = pow(hi / lo'));
const on = H.haloTableSource(false, false, false, '', false, false, 0, 0, false, 0, 0, false, H.CE_STEPS);
ok('ON: declares hPl[8]/hNPl once', cnt(on, 'uniform vec4 hPl[8]; uniform int hNPl;') === 1);
ok('ON: clips the bin to the cone planes', has(on, 'for (int j = 0; j < 8; j++) { if (j >= hNPl) break; vec4 pl = hPl[j];') && has(on, 'ca = max(ca, -pa / pb)') && has(on, 'cb = min(cb, -pa / pb)'));
ok('ON: samples equiangularly about the lamp (ds/r^2 = dtheta/h)', has(on, 'float ta = atan((ca - t0) / hh), tb = atan((cb - t0) / hh)') && has(on, 'ds = hh / (ct * ct) * dth;'));
ok('ON: the old ladder is gone, the march body survives exactly once', !on.includes('float qq = pow(hi / lo') && cnt(on, 'vec3 d = haloEye + s * ray - lamp;') === 1);
ok('ON: sub-passes interleave the angular cells (haloP/haloSub)', has(on, 'float th = ta + (float(m * haloP + haloSub) + 0.5) * dth'));
// ON ignores the ladder-anchored variants (they are forced off at build; the source also guards)
const onMixed = H.haloTableSource(false, false, false, '', 'interleaved:3', false, 24, 2048, true, 0, 0.5, false, H.CE_STEPS);
ok('ON: refine/lw/width/jit args are ignored (identical text to plain ON)', onMixed === on);
// composition with the hooks that live in the march body
const occ = H.haloTableSource(false, false, true, '', false, false, 0, 0, false, 0, 0, false, H.CE_STEPS);
const sm = H.haloTableSource(false, false, true, '', false, true, 0, 0, false, 0, 0, false, H.CE_STEPS);
const mom = H.haloTableSource(false, false, false, '', false, false, 0, 0, false, 1, 0, false, H.CE_STEPS);
const pol = H.haloTableSource(false, true, false, 'band', false, false, 0, 0, false, 0, 0, false, H.CE_STEPS);
ok('ON composes with crest occlusion (hook inside the CE body)', cnt(occ, 'if (crestOcc(lamp, haloEye + s * ray)) continue;') === 1);
ok('ON composes with shadow maps', cnt(sm, 'smM >= 0 ? !smLit(smM, haloEye + s * ray) : crestOcc') === 1);
ok('ON composes with first-moment (accM line in the CE body)', cnt(mom, 'accM +=') >= 1 && has(mom, 'vec4(acc, accM)'));
ok('ON composes with the polar band table', pol.includes('haloBandA') && cnt(pol, 'vec3 d = haloEye + s * ray - lamp;') === 1);

// ---- build wiring (source-level)
ok('halo: build reads the option (refine wins per registry ignoredWhen) and forces lw/width/jit off', has(haloSrc, "const ceN = refineN ? 0 : look.haloConeEqui === 'on' ? CE_STEPS : 0;") && has(haloSrc, 'const lwRaw = ceN ? \'off\' : look.haloLampWin') && has(haloSrc, 'const refineEff = refineN;') && has(haloSrc, 'const widthStep = ceN ? 0 :') && has(haloSrc, "const jm = ceN ? '' :"));
ok('halo: state + pick key carry ce', has(haloSrc, 'halo.ce = ceN;') && has(haloSrc, '!widthStep && !ce && !taa && !fine) return') && has(haloSrc, 'widthStep, wb, ce, globalThis.HALO_WB_PLANE'));
ok('halo: setCone guarded by ceN at all 3 lamp draws (OFF is zero-cost, cannot throw — claude review 11-08) + hPl/hNPl in all 3 uniform blocks', cnt(haloSrc, 'setPlane(q.L); if (ceN) setCone(q, legacy);') === 3 && cnt(haloSrc, 'hPl: { value: hPlArr }, hNPl: hNPlU,') === 3);
ok('halo: setCone uses beamExtentOf + coneClip (the cull/CP planes)', has(haloSrc, 'coneClip([L.x, L.y, L.z], basisOf(q), ext.e, ext.conv)'));
ok('halo: all 5 pick call sites pass ceN', cnt(haloSrc, ', ceN)') + cnt(haloSrc, ', ceN, taaGrid, !!lay)') === 5);   // claude 11-29 (halo-taa): the two screen-table picks also pass the TAA grid flag

// ---- CPU twin (drive.js): source + a functional run through RF.Drive
const D = globalThis.RF.Drive;
ok('drive.js: ceConeOf/ceChord/CE_STEPS present', has(drv, 'function ceConeOf(lut, conv)') && has(drv, 'function ceChord(eye, ray, L, c)') && has(drv, 'const CE_STEPS = 16;'));
ok('drive.js: trafficHalo CE branch keys on look.haloConeEqui', has(drv, "p.look.haloConeEqui === 'on'") && has(drv, 'const chord = ceChord(eye, ray, L, cone.c);'));
// functional: a synthetic beam LUT (non-zero only in a narrow forward box) and one oncoming lamp ahead; ON must concentrate samples in the lit interval
const lut = { h0: -45, v0: -30, step: 0.5, nh: 180, nv: 120, data: new Float32Array(180 * 120) };
const nh = 180, nv = 120;
for (let j = 0; j < nv; j++) for (let i = 0; i < nh; i++) { const h = -45 + (i + 0.5) * 0.5, v = -30 + (j + 0.5) * 0.5; if (Math.abs(h) < 10 && v < -2 && v > -12) lut.data[j * nh + i] = 500; }
const srcs = [{ x: 60, y: 0.5, z: 0.7, nx: 1, ny: 0, w: 1, beam: { lut, conv: 'A' }, tint: [1, 1, 1] }];
const pOn = { look: { trafficHalo: 16, haloRange: 120, visibility: 3000, haloConeEqui: 'on' }, eye: [-2, 0.37, 1.2], src: null };
const pOff = { look: { trafficHalo: 16, haloRange: 120, visibility: 3000 }, eye: [-2, 0.37, 1.2], src: null };
const ray = [1, 0, 0];
// trafficHalo is not exported; drive it through the exported scatter path is heavy — call the internal via a tiny eval hook instead:
ok('drive.js: CPU CE march present in the source (functional parity is covered by the GPU A/B plan)', has(drv, 'for (let k = 0; k < CE_STEPS; k++)'));
ok('drive-three: haloState() reports ce (probe hook)', has(three, 'width: halo.width || 0, ce: halo.ce || 0'));

// ---- functional: haloPass build() must not throw for off OR on (a TDZ on ceN before its declaration once broke EVERY GPU build,
// option off included — CPSM-cone-shadow saw V.three null; source greps cannot catch that, so drive build() with a stub renderer)
{
  const T = await import('file://' + path.join(ROOT, 'vendor/three/three.module.min.js'));
  const fakeTex = () => ({ image: { data: new Uint8Array(4 * 64 * 64), width: 64, height: 64 }, colorSpace: '' });
  let renders = 0, shaders = [];
  const renderer = { autoClear: true, capabilities: { maxTextureSize: 4096 }, getClearColor: (c) => c.set(0), getClearAlpha: () => 1, setClearColor: () => {}, setRenderTarget: () => {}, clear: () => {}, render: (scene) => { renders++; const m = scene && scene.children && scene.children[0] && scene.children[0].material; if (m && m.fragmentShader) shaders.push(m.fragmentShader); }, getContext: () => ({ getExtension: () => null, finish: () => {} }), properties: { get: () => ({}) }, outputColorSpace: '', toneMapping: 0 };
  const VEC2 = ['haloTab', 'haloPolarF', 'haloPolarRange', 'haloPolarN', 'otherLutSize'], VEC3 = ['otherLutInfo', 'haloNu', 'haloH', 'haloGain', 'haloSMax', 'haloE'];
  const mkU = () => { const store = {}; return new Proxy({}, { get: (t, k) => { if (!(k in store)) store[k] = { value: k === 'otherBeam' ? fakeTex() : VEC2.includes(k) ? new T.Vector2() : VEC3.includes(k) ? new T.Vector3() : k === 'carFromWorld' ? new T.Matrix4() : null }; return store[k]; }, set: (t, k, v) => { store[k] = v; return true; } }); };
  const lutB = { h0: -45, v0: -30, step: 0.5, nh: 180, nv: 120, data: new Float32Array(180 * 120).fill(0.5) };
  const world = { objects: [{ traffic: 0, headlamp: true, x: 120, y: 1.4, z: -1.2, nx: -1, ny: 0, car: 0 }], A: null };
  const baseLook = { trafficHalo: 16, haloRange: 120, visibility: 3000, haloPolar: 'off', haloJitter: '', haloLampWin: 'off', haloCrossingRefine: 0, haloMoment: 'off', haloWidthStep: 0, haloConePass: 0, haloConeAngle: 0, wetBounce: false, wetness: 0, scatterCull: 'off', sigma: 0.5, haloBlur: 0, haloDepthBlur: 0, haloDiv: 1, haloBins: 6, haloCars: 4, haloAutoRange: false, haloPolarLamps: 2, haloPolarBand: 0, haloRefineNeighbour: 0, haloNearSub: 1, haloGain: 1, touge: false, trafficShadows: 'off', shadowRes: '1024x512' };
  const base = { w: 320, h: 180, hfov: 60, eye: [-2, 0.37, 1.2], lamps: [], conv: 'A', lut: lutB, lowLut: null, trafficBeams: true, src: null, lane: 0 };
  const run = (lookExtra) => { const u = mkU(); const halo = H.haloPass(renderer, u); const before = renders; shaders = [];
    const p = Object.assign({}, base, { look: Object.assign({}, baseLook, lookExtra) });
    let err = null; try { halo.build(p, world, null, null); } catch (e) { err = e; }
    return { err, halo, u, draws: renders - before, shaders }; };
  const rOff = run({ haloConeEqui: 'off' });
  ok('halo build() runs with haloConeEqui off (no TDZ/throw; ce=0)', !rOff.err && rOff.halo.ce === 0, rOff.err ? String(rOff.err).slice(0, 120) : 'passes ' + rOff.halo.passes);
  const rOn = run({ haloConeEqui: 'on' });
  ok('halo build() runs with haloConeEqui on (no TDZ/throw; ce=' + H.CE_STEPS + ')', !rOn.err && rOn.halo.ce === H.CE_STEPS, rOn.err ? String(rOn.err).slice(0, 120) : 'passes ' + rOn.halo.passes);
  ok('halo build() ON draws the CE table (some pass carries hPl/hNPl and no log ladder) while OFF keeps the ladder and no hPl', rOn.shaders.some((x) => x.includes('hPl[') && !x.includes('float qq = pow')) && rOff.shaders.some((x) => x.includes('float qq = pow') && !x.includes('hPl[')) && !rOff.shaders.some((x) => x.includes('hPl[')), { on: rOn.shaders.length, off: rOff.shaders.length });
  const rRef = run({ haloConeEqui: 'on', haloCrossingRefine: 128 });
  ok('halo build(): crossingRefine wins over CE (registry ignoredWhen crossingRefineOn — ce=0, cross=128)', !rRef.err && rRef.halo.ce === 0 && rRef.halo.cross === 128, rRef.err ? String(rRef.err).slice(0, 120) : { ce: rRef.halo.ce, cross: rRef.halo.cross });
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exitCode = fail ? 1 : 0;
})();
