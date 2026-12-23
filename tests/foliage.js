// FO placement and main-off identity. Compare actual main source, including function materials.
const fs = require('fs'), vm = require('vm'), cp = require('child_process');
function run(RF, ok) {
  const D = RF.Drive, A = RF.DriveAnim;
  // 12-23: a deer's modelId was its position (a new id every frame it moved); it is now its actor id, so meshes can follow it. An id only, never drawn: left out here.
  const encode = x => JSON.stringify(x, (k, v) => typeof v === 'function' ? String(v) : (k === 'modelId' || k === 'id') && /^deer:|^-?\d+:d\d/.test(String(v)) ? undefined : v);
  const ctx = { Lw: 3.5, seed: 7, density: 1.5 }, flags = { leafyFoliage: true };
  const plants = D.vergeFoliage(ctx, flags);
  ok('FO seeded undergrowth repeats exactly', encode(plants) === encode(D.vergeFoliage(ctx, flags)));
  ok('FO another seed changes placement', encode(plants) !== encode(D.vergeFoliage({ ...ctx, seed: 8 }, flags)));
  ok('FO off and vegetation off produce no prototype bushes', !D.vergeFoliage(ctx, {}).length && !D.vergeFoliage(ctx, { ...flags, veg: false }).length);
  ok('FO density scales bush count', D.vergeFoliage({ ...ctx, density: 3 }, flags).length === 2 * plants.length && !D.vergeFoliage({ ...ctx, density: 0 }, flags).length);
  let clear = true, bounded = true, n = 0;
  for (const Lw of [2.8, 3.5, 4.4]) for (let seed = 0; seed < 32; seed++) {
    for (const o of D.vergeFoliage({ Lw, seed, density: 3 }, flags)) {
      clear &&= o.y < 0 ? o.y + o.ry <= -Lw / 2 - .3 : o.y - o.ry >= 1.5 * Lw + .3;
      bounded &&= o.z - o.rz === 0 && o.z + o.rz >= .3 && o.z + o.rz <= 1.2;
      n++;
    }
  }
  ok('FO entire bush clears carriageway and edge line by .3 m (' + n + ' lobes)', clear);
  ok('FO bushes grounded and .3–1.2 m tall', bounded);
  const sandbox = { RF: { ...RF, Drive: { ...D } } };
  vm.createContext(sandbox);
  // Baselines: tests/baselines/322d119/js/ — host-written from the real repo (tests/baselines/README.md); git show is only the missing-file fallback.
  for (const file of ['drive-scenes', 'drive-anim']) { const bp = require('path').join(__dirname, 'baselines/322d119/js', file + '.js'); vm.runInContext(fs.existsSync(bp) ? fs.readFileSync(bp, 'utf8') : cp.execFileSync('git', ['show', '322d119:js/' + file + '.js'], { encoding: 'utf8' }), sandbox); }
  let identical = true, compared = 0, retained = true;
  const oldD = sandbox.RF.Drive, oldA = sandbox.RF.DriveAnim;
  for (const scene of ['road', 'forest', 'city']) for (const wild of [false, true]) for (const veg of [false, true]) {
    const f = { people: false, animals: true, veg }, opts = { wild, seed: 17, density: 1.5, trafficDensity: 0 };   // PED-CLOTHING-MODES: people off here (walkers' clothes changed in every mode; checked: identical with people off, differs only in cls 'person' with people on)
    const before = oldA.source(scene, 3.5, false, f, opts);
    const after = A.source(scene, 3.5, false, f, { ...opts, leafyFoliage: false });
    identical &&= encode(before.objects) === encode(after.objects);
    if (before.chunk) for (const chunk of [-1, 0, 1, 19]) identical &&= encode(before.chunk(chunk)) === encode(after.chunk(chunk));
    const on = A.source(scene, 3.5, false, f, { ...opts, leafyFoliage: true });
    retained &&= encode(after.objects) === encode(on.objects.filter(o => !o.foliage));
    ok('FO vegetation/scene controls undergrowth ' + [scene, wild, veg].join('/'), on.objects.some(o => o.foliage) === (veg && ['forest', 'road'].includes(scene)));
    for (const dist of [0, 37.5, 299.9, 611]) for (const arc of [null, RF.Road.arc(150, 'left')]) {
      identical &&= encode(oldA.place(before, dist, arc)) === encode(A.place(after, dist, arc)); compared++;
    }
  }
  ok('FO off object lists identical to main 322d119 (' + compared + ' worlds)', identical);
  ok('FO adding bushes preserves all original scenery and random streams', retained);
  const c = { Lw: 3.5, seed: 17, density: 1.5 };
  ok('FO buildScene off identical to main', ['road', 'forest', 'city'].every(s => encode(D.buildScene(s, c, { leafyFoliage: false, people: false })) === encode(oldD.buildScene(s, c, { people: false }))));
  // Verify the literal default shader, not just its output against another current renderer.
  const current = fs.readFileSync('js/drive-three-objects.js', 'utf8'), bp = require('path').join(__dirname, 'baselines/322d119/js/drive-three-objects.js'), base = fs.existsSync(bp) ? fs.readFileSync(bp, 'utf8') : cp.execFileSync('git', ['show', '322d119:js/drive-three-objects.js'], { encoding: 'utf8' });
  const shader = s => s.slice(s.indexOf('export const objectFragment'), s.indexOf('export function objects'));
  // FG2 added one view-path fog line to this fragment (off when sigma is 0). Strip exactly that line; everything else must match the pinned literal.
  const FOG_LINE = ' if(sigma>0.0){float T=exp(-sigma*t); color=color*T+vec3(flags.y>0.0?0.0:ambient*0.012*(1.0+0.8*max(0.0,1.0-abs(ray.z)*8.0))*(1.0-T));}\n';
  // SC2 added one in-scatter line after it (off when scatterSteps is 0). Strip that line too.
  const SCAT_LINE = ' if(scatterSteps>0 && flags.y<=0.0) color+=inScatter(ray,t,scatterJitter());\n';
  // SL added one traffic-scatter-table line after it (off when haloOn is 0). Strip that line too.
  const HALO_LINE = ' if(haloOn>0 && flags.y<=0.0) color+=haloScatter(t);\n';
  // The 11-05 material-id fix (ayrton, mergeq 0490) restored the original wall-light constants and annotated that line (harbert's root cause). Comment-only; strip the annotation suffix so the code compares against the pinned literal.
  const ID_NOTE = '   // P1/C4 (harbert root cause): this case has always meant wall-light:wall (25/26 pre-marker-insert); the 10-30 marker insert renumbered 25/26 to road paint; M1\'s restore makes the ORIGINAL 26:25 correct again — do not shift this constant with the ids >=23.';
  // 12-23, the endless road: storeys count from the building's own ground when wallBase is set. With wallBase 0 (every other scene) wz is p.z and the text below is the old one.
  const WZ = s => s.split(',wallBase;').join(';').split(/ float wz=[^\n]*\n/).join('').split('wz<(wallBase>0.0?0.0:3.0)').join('p.z<3.0').split('wz/3.2').join('p.z/3.2');
  const stripped = WZ(shader(current)).split(FOG_LINE).join('').split(SCAT_LINE).join('').split(HALO_LINE).join('').split(ID_NOTE).join('');
  ok('FO default shader literal unchanged apart from the FG fog line, the SC scatter line, the SL traffic-scatter line and the 0490 id-fix annotation', stripped.split('// Only leaf buckets')[0].trim() === shader(base).trim() && shader(current).split(FOG_LINE).length === 2 && shader(current).split(SCAT_LINE).length === 2 && shader(current).split(HALO_LINE).length === 2);
}
module.exports = { run };
if (require.main === module) {
  let failures = 0;
  run(require('./load.js').load(), (name, pass) => { console.log((pass ? '[PASS] ' : '[FAIL] ') + name); if (!pass) failures++; });
  console.log(failures ? failures + ' FO checks FAILED' : 'all FO Node checks passed'); process.exitCode = failures ? 1 : 0;
}
