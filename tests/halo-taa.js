// halo-taa (option haloTaa off|2|3|4, haloTaaJitter both|edges|grid): text-level checks, Node: node tests/halo-taa.js — exits 1 on any failure.
// OFF must compile the shipped text: the lookup's TAA code is all inside #ifdef HALO_TAA (no define = stripped by the GLSL preprocessor), and the table
// pass only takes the grid-offset line when the taa flag is passed. The GPU behaviour (history fills, error drops, resets) is tests/regress/TAA-halo.js.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const { load, ROOT } = require('./load.js');
let fails = 0, n = 0;
const ok = (name, cond, detail) => { n++; console.log((cond ? '[PASS] ' : '[FAIL] ') + name + (detail === undefined ? '' : '  — ' + JSON.stringify(detail))); if (!cond) fails++; };
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const strip = (s) => s.replace(/^#ifdef HALO_TAA\n[\s\S]*?^#endif\n/gm, '');

// 1. The lookup: the TAA blocks are well formed and stripping them leaves the shipped haloScatterScr (sha256 of the function text as it was before TAA, 4a89ef0..a821cd0).
const sh = rd('js/drive-three-shaders.js'), off = strip(sh);
ok('lookup: two #ifdef HALO_TAA blocks (helpers + the history loop)', (sh.match(/^#ifdef HALO_TAA$/gm) || []).length === 2);
ok('lookup: stripped of them, no TAA name is left (off compiles none of it)', !/haloTaa|haloBinT|haloBin4T|HALO_TAA/.test(off));
{ const i = off.indexOf('vec3 haloScatterScr(float d) {'), j = off.indexOf('\n}\n', i) + 3, h = crypto.createHash('sha256').update(off.slice(i, j)).digest('hex');
  ok('lookup: off, haloScatterScr is the shipped text byte for byte', h === 'aca51d4185489a443ffb35c83ffae9b85cad7e1287e295453a72d311f78ca3e0', h); }
ok('lookup: the loop reads each slot with its offset undone, at d / r, and averages', /vec2 p = uvs\*tb - 0\.5 - off/.test(sh) && /vec2 o=haloTaaOff\[k\]/.test(sh) && /de=min\(d\/r,haloSMax\)/.test(sh) && /return acc\/float\(haloTaaN\);/.test(sh));
ok('lookup: the moment (alpha) is divided by the slot ratio', /return vec4\(v\.rgb, v\.a\/r\);/.test(sh));
ok('lookup: no new sampler (the history is read through haloTex)', !/^#ifdef HALO_TAA\n[\s\S]*?uniform sampler/m.test(sh.split('#ifdef HALO_TAA').slice(1).map((b) => '#ifdef HALO_TAA' + b.split('#endif')[0]).join('\n')));

// 2. The table pass text: taa off (omitted or false) is byte-identical; on adds the offset uniform and the shifted cell centre; polar never takes it.
const loadHalo = () => {
  vm.runInThisContext(sh.replace(/^import .*$/gm, '').replace(/^export /gm, ''), { filename: 'shaders.js' });
  const src = rd('js/drive-three-halo.js').replace(/^import .*$/gm, '').replace(/^export /gm, '')
    .replace("const D = globalThis.RF.Drive;", "const D = globalThis.RF.Drive; const T = { DataUtils: null }; const SM_DECL = '';");
  vm.runInThisContext(src + '\nglobalThis.__taa = { haloTableSource, halton };', { filename: 'halo.js' });
  return globalThis.__taa;
};
load();
const H = loadHalo();
const combos = [[false], [true], [false, false, true], [false, false, false, '', 'jittered'], [false, false, false, '', 'jittered', false, 0, 32, true, 1], [false, false, false, 'split', false, false, 0, 8]];
const pad = (a) => a.concat(Array(13 - a.length).fill(undefined)).map((v, i) => v === undefined ? [false, false, false, '', false, false, 0, 0, false, 0, 0, false, 0][i] : v);
ok('table: taa omitted and taa false give the identical text (6 combos)', combos.every((a) => H.haloTableSource(...a) === H.haloTableSource(...pad(a), false)));
const t0 = H.haloTableSource(false), t1 = H.haloTableSource(...pad([false]), true);
ok('table: off carries no haloOffJ', !/haloOffJ/.test(t0));
ok('table: on declares haloOffJ and shifts the cell centre by it (and changes nothing else)', /uniform vec2 haloOffJ;/.test(t1) && t1.includes('+ 0.5 + haloOffJ) / haloTab, screen = uv') && t1.replace('uniform vec2 haloOffJ;\n', '').replace(' + haloOffJ', '') === t0);
ok('table: on composes with refine + moment + jitter + occlusion', (() => { try { return /haloOffJ/.test(H.haloTableSource(false, false, true, '', 'jittered', false, 0, 32, true, 1, 0, false, 0, true)); } catch (e) { return false; } })());
ok('table: polar tables never take the offset', H.haloTableSource(...pad([false, true]), true) === H.haloTableSource(false, true));

// 2b. FF (haloFarFine): the mixed-layout head only when asked, screen tables only; composes with the TAA offset.
const f1 = H.haloTableSource(...pad([false]), false, true), f2 = H.haloTableSource(...pad([false]), true, true);
ok('FF table: fine false is the identical text', H.haloTableSource(...pad([false]), false, false) === t0);
ok('FF table: fine declares the layout uniforms, picks the tile size per texel and drops texels outside a coarse tile', /uniform int haloNc; uniform vec2 haloTabF;/.test(f1) && f1.includes('tile += haloNc; tb = haloTabF;') && f1.includes('if (px.y >= int(tb.y)) discard;') && !/haloOffJ/.test(f1));
ok('FF table: with TAA the fine head also takes the grid offset', f2.includes('+ 0.5 + haloOffJ) / tb, screen = uv') && /uniform vec2 haloOffJ;/.test(f2));
ok('FF table: polar tables never take the fine head', H.haloTableSource(...pad([false, true]), true, true) === H.haloTableSource(false, true));
ok('FF lookup: the per-bin tile size and origin are in the TAA block (off: stripped)', /bool fine = k >= nc; vec2 tb = fine \? haloTabF : tab;/.test(sh));
ok('FF registry + build: haloFarFine off|1|2 default off, polar ignored with it, define set for it', (() => { const o = require(path.join(ROOT, 'js/options-registry.js')).OPTIONS.find((x) => x.id === 'haloFarFine'); return !!o && o.default === 'off' && o.values.join() === 'off,1,2'; })() && rd('js/drive-three.js').includes("['1', '2'].includes(String(look.haloFarFine))") && rd('js/drive-three-halo.js').includes('|| ffN > 0;'));

// 3. Halton (radical inverse): base 2, 3, 5 first terms.
ok('halton: 1/2 1/4 3/4 (b2), 1/3 2/3 1/9 (b3), 1/5 (b5)', [[1, 2, 0.5], [2, 2, 0.25], [3, 2, 0.75], [1, 3, 1 / 3], [2, 3, 2 / 3], [3, 3, 1 / 9], [1, 5, 0.2]].every(([i, b, v]) => Math.abs(H.halton(i, b) - v) < 1e-12));

// 4. Plumbing: the HALO_TAA define reaches every lookup program the way HALO_M2 does (shading, tableShading, the ground); far stagger is gated off by TAA.
const d3 = rd('js/drive-three.js'), hs = rd('js/drive-three-halo.js');
ok('plumbing: HALO_TAA is set at the 3 HALO_M2 sites (world materials, table pre-pass, ground)', (d3.match(/defines\.HALO_TAA = 1/g) || []).length === 3 && (d3.match(/defines\.HALO_M2 = 1/g) || []).length === 3);
ok('plumbing: the ground define follows the option and moment2 turns it off', d3.includes("const taaOn = !m2On && (['2', '3', '4'].includes(String(look.haloTaa)) || ['1', '2'].includes(String(look.haloFarFine))); haloTaaD = taaOn;"));
ok('build: far stagger is off while TAA is on', hs.includes('const farK = halo.moment !== 3 && !taaN ? farModeOf(look.haloFarStagger) : 0;'));
ok('build: the lookup binds the history only when TAA stored a frame', hs.includes('u.haloTex.value = taaTex || cumRt.texture;') && hs.includes('u.haloTaaN.value = 0; halo.taa = null;'));

// 5. Registry: off by default, the jitter needs TAA, far stagger and TAA are exclusive, moment2 ignores TAA.
const R = require(path.join(ROOT, 'js/options-registry.js')), e = R.OPTIONS.find((o) => o.id === 'haloTaa'), j = R.OPTIONS.find((o) => o.id === 'haloTaaJitter'), fs2 = R.OPTIONS.find((o) => o.id === 'haloFarStagger');
ok('registry: haloTaa off|2|3|4, default off; haloTaaJitter both|edges|grid, default both', !!e && e.default === 'off' && e.values.join() === 'off,2,3,4' && !!j && j.default === 'both' && j.values.join() === 'both,edges,grid');
ok('registry: haloTaaJitter requires taaOn; haloTaa ignored with moment2; far stagger ignored with TAA', JSON.stringify(j.requires).includes('taaOn') && JSON.stringify(e.ignoredWhen).includes('momentM2') && JSON.stringify(fs2.ignoredWhen).includes('taaOnFar'));
ok('registry + build: polar is ignored while TAA is on (Anya 11-29: they flicker together)', JSON.stringify(R.OPTIONS.find((o) => o.id === 'haloPolar').ignoredWhen).includes('taaOnPolar') && hs.includes("const pmode = taaPolarOff ? 'off' :"));
ok('registry: both appended at the end, in order', R.OPTIONS.slice(-3, -1).map((o) => o.id).join() === 'haloTaa,haloTaaJitter');

console.log(fails ? fails + ' of ' + n + ' halo-taa checks FAILED' : 'all ' + n + ' halo-taa checks passed'); process.exitCode = fails ? 1 : 0;
