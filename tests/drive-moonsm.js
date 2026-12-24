// MOON SHADOWS (option moonShadows): node tests/drive-moonsm.js. The map's placement, the ray rule and the shader text (js/drive-three-moonsm.js, js/drive-three-sky.js).
const { esm } = require('./esm.js'), R = require('./load.js').load(); let bad = 0; globalThis.RF = R;
const ok = (n, v, d) => { console.log((v ? '[ok] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!v) bad++; };
class V { constructor(...a) { this.set(...a); } set(...a) { ['x', 'y', 'z', 'w'].forEach((k, i) => { this[k] = a[i] || 0; }); return this; } }
class Any { constructor() {} add() {} remove() {} }
const M = esm('drive-three-moonsm.js', { T: { Vector3: V, Vector4: V, Scene: Any, Camera: Any } }, ['MSM', 'MSM_DECL', 'boxCasts', 'moonShadows']);
const S = esm('drive-three-sky.js', { T: { Vector2: V, Vector3: V, Vector4: V }, MSM_DECL: M.MSM_DECL }, ['skyText', 'createSky', 'MOON_DIR']), { ground } = esm('drive-three-shaders.js', null, ['ground']);
const off = S.skyText(ground), on = S.skyText(ground, true);
ok('off: the night sky shader has no shadow map in it', !/msm|moonLit/.test(off)); ok('on: moonlight is multiplied by the shadow, sky light is not', /skySh=dot\(n,skyMoon\.xyz\)>0\.0&&s>\.01\?moonLit\(p,n\):0\.0;/.test(on) && /skySh\*skyMoon\.w\*max\(dot/.test(on) && (on.match(/float moonLit\(/g) || []).length === 1);
const u = { tanH: { value: .577 }, size: { value: new V(880, 494) } }, set = (n, v) => { u[n] = { value: v }; }, sky = S.createSky(set, u), moon = M.moonShadows({}, set, u), T = R.Touge;
T.usePlan({ seed: 7, settings: '{"settlement":"wild","road":"two-lane","relief":{"min":"mountain","max":"steep-pass"}}', dist: 0, lane: 3.5 });
const P = { touge: true, lane: 3.5, look: { nightSky: 'moonlit', ambient: .2 } }, t = M.MSM.size / M.MSM.res;
// a fixed point of the world, seen from two car positions, must land on the same spot of the texel grid
const cell = (dist, s) => { const e = T.route(dist, 3.5); sky.update(P, dist, e, 0); const a = T.absPose(dist), c = moon.place(u.skyMoon.value, e, { ...a, ...S.MOON_DIR }, e.zAbs || 0), m = u.msmA.value, p = e.surface(s - dist, 0).p;
  return { x: (p[0] * m.x + p[1] * m.y - p[2] * m.z - c.x) / t, y: (p[1] * m.x - p[0] * m.y - c.y) / t, len: Math.hypot(m.x, m.y), cot: m.z }; };
let worst = 0; for (const d of [0, 700, 2300, 4100]) for (const dd of [.37, 3.1, 11.9]) { const a = cell(d, d + 40), b = cell(d + dd, d + 40); for (const k of ['x', 'y']) { const f = a[k] - b[k]; worst = Math.max(worst, Math.abs(f - Math.round(f))); } }
ok('shadow edges stay put while we drive (texels of slip)', worst < .1, worst.toFixed(4));
{ const q = cell(300, 360), m = u.skyMoon.value; ok('the map points at the moon', Math.abs(q.len - 1) < 1e-9 && Math.abs(q.cot - Math.hypot(m.x, m.y) / m.z) < 1e-9); ok('the road ahead is inside the map', Math.abs(q.x) < M.MSM.res * .42 && Math.abs(q.y) < M.MSM.res * .42); }
ok('buildings and cars cast; lamps, thin plates and meshed pieces do not', M.boxCasts({ k: 'box', hx: 5, hy: 5, z0: 0, z1: 9 }) && !M.boxCasts({ k: 'box', hx: 5, hy: 5, z0: 0, z1: .1 }) && !M.boxCasts({ k: 'box', hx: 5, hy: 5, z0: 0, z1: 9, meshed: true }) && !M.boxCasts({ k: 'sphere' }));
moon.off(); ok('off clears the map', u.msmC.value.z === 0); T.usePlan(null);
console.log(bad ? bad + ' FAILED' : 'all drive-moonsm checks passed'); process.exit(bad ? 1 : 0);
