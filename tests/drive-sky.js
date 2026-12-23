// NIGHT SKY (option nightSky): node tests/drive-sky.js. The shader text edits, the tunnel box and the moon's direction (js/drive-three-sky.js).
const { esm } = require('./esm.js'), R = require('./load.js').load(); let bad = 0; globalThis.RF = R;
const ok = (n, v, d) => { console.log((v ? '[ok] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!v) bad++; };
class V { constructor(...a) { this.set(...a); } set(...a) { ['x', 'y', 'z', 'w'].forEach((k, i) => { this[k] = a[i] || 0; }); return this; } }
const S = esm('drive-three-sky.js', { T: { Vector2: V, Vector3: V, Vector4: V } }, ['skyText', 'skyMode', 'tunnelNear', 'createSky', 'SKY']), { ground } = esm('drive-three-shaders.js', null, ['ground']);
const fs = require('fs'), files = fs.readdirSync(__dirname + '/../js').filter((f) => /^drive-(three|touge).*\.js$/.test(f) && f !== 'drive-three-sky.js');
const t = S.skyText(ground); ok('the flat night light is gone from the rewritten ground shader', !/ambient ?\* ?0?\.012/.test(t) && !/rho\*ambient/.test(t) && /skyLight\(p,n\)/.test(t));
{ const left = []; for (const f of files) for (const l of fs.readFileSync(__dirname + '/../js/' + f, 'utf8').split('\n')) if (/ambient\*0?\.012/.test(l)) { const u = S.skyText('vec3 shade(vec3 p,vec3 n,vec3 v,int id) {vec3 r=rho*ambient*(0.5+0.5*n.z)/PI;\n' + l); if (/ambient\*0?\.012/.test(u.split('\n').pop())) left.push(f); } ok('every shader with the flat fog or sky colour is covered', !left.length, left.join(' ')); }
{ const { tintText, withLighting, withWetBounce } = esm('drive-three-shaders.js', null, ['tintText', 'withLighting', 'withWetBounce']);
  for (const [n, src] of [['plain', t], ['traffic and wet bounce', withWetBounce(withLighting(t, true))]]) { const q = tintText(src), a = q.indexOf('vec3 others=r; r=vec3(0.0);');
    ok('our headlamp colour tints our own light only (' + n + ')', a > q.indexOf('skyLight(p,n)/PI') && a > q.indexOf('i>=nLight') && a > q.indexOf('i>=nReflection') && (n === 'plain' || a > q.lastIndexOf('i>=nTraffic')) && a < q.indexOf('vec3 d=p-lamp[i];') && q.includes('return others+r*lampRGB;') && !q.includes('return r*lampRGB;')); } }
let threw = false; try { S.skyText('nothing here'); } catch (e) { threw = true; } ok('a changed shade() text is reported, not skipped', threw);
const P = (nightSky, x) => ({ touge: true, lane: 3.5, look: { nightSky, ambient: 0.2 }, ...x });
ok('only on the 3D road, only when chosen, and not at dusk or noon', S.skyMode(P('real')) === 'real' && !S.skyMode(P('off')) && !S.skyMode(P(undefined)) && !S.skyMode(P('real', { touge: false })) && !S.skyMode(P('real', { look: { nightSky: 'real', ambient: 10000 } })));
const T = R.Touge; T.usePlan({ seed: 7, settings: '{"settlement":"wild","road":"two-lane","relief":{"min":"mountain","max":"steep-pass"}}', dist: 0, lane: 3.5 }); const plan = T.plan;
let k = 2; while (!(plan.tile(k).event && plan.tile(k).event.type === 'tunnel')) k++; const a = plan.tile(k).s0 + plan.tile(k).event.a, len = plan.tile(k).event.b - plan.tile(k).event.a;
const u = { tanH: { value: .577 }, size: { value: new V(880, 494) } }, sky = S.createSky((n, v) => { u[n] = { value: v }; }, u);
{ let worst = 0, inside = 0; for (const d of [a - 250, a - 20, a + 5, a + 70, a + len - 4]) { const A = T.route(d, 3.5); sky.update(P('real'), d, A, 0); const q = u.skyT0.value, e = u.skyT1.value, s = Math.min(280, a + 60 - d), c = plan.section(a + 60, 3.5), at = A.surface(s, (c.left + c.right) / 2).p, along = s - (a - d); worst = Math.max(worst, Math.hypot(q.x + along * e.x - at[0], q.y + along * e.y - at[1]), Math.abs(q.z + along * e.w - at[2]) / 4); if (d === a + 70) inside = u.skyQ.value.z; }
  ok('the tunnel box follows the road from every distance', worst < .3, worst.toFixed(3) + ' m'); ok('deep in a tunnel the night light is gone', inside < .01, inside.toFixed(4)); }
sky.update(P('real'), 0, T.route(0, 3.5), 0); const m0 = Object.assign({}, u.skyMoon.value); sky.update(P('real'), 4300, T.route(4300, 3.5), 0); const m1 = u.skyMoon.value, h = T.absPose(4300).a, back = [m1.x * Math.cos(h) - m1.y * Math.sin(h), m1.x * Math.sin(h) + m1.y * Math.cos(h)];
ok('the moon stays put in the world while the road turns', Math.hypot(back[0] - m0.x, back[1] - m0.y) < 1e-9 && Math.abs(Math.hypot(m1.x, m1.y, m1.z) - 1) < 1e-9);
sky.update(P('real'), 0, T.route(0, 3.5), 3.912 / 200); ok('fog hides the moonlight', u.skyMoon.value.w < 1e-3 * S.SKY.real.moon); T.usePlan(null);
console.log(bad ? bad + ' FAILED' : 'all drive-sky checks passed'); process.exit(bad ? 1 : 0);
