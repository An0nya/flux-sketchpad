// BOUNCED LIGHT (option bounceLight): node tests/drive-bounce.js. The tunnel solution, the tunnel's box and the shader text (js/drive-three-bounce.js).
const { esm } = require('./esm.js'), R = require('./load.js').load(); let bad = 0; globalThis.RF = R;
const ok = (n, v, d) => { console.log((v ? '[ok] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + d : '')); if (!v) bad++; };
class V { constructor(...a) { this.set(...a); } set(...a) { ['x', 'y', 'z', 'w'].forEach((k, i) => { this[k] = a[i] || 0; }); return this; } }
const S = esm('drive-three-sky.js', { T: { Vector2: V, Vector3: V, Vector4: V }, MSM_DECL: '' }, ['tunnelBox', 'skyText']), B = esm('drive-three-bounce.js', { T: {}, tunnelBox: S.tunnelBox }, ['ductBounce', 'bounceText', 'bounceLevel']);
const G = esm('drive-three-shaders.js', null, ['ground', 'withLighting', 'withWetBounce', 'tintText']);
const lamp = [14.5, 5.6, 260, 16, .95, .2], q = B.ductBounce(...lamp, [.1, .3, .3]);
ok('the ceiling gets light, though no lamp shines on it', q.ceil > .5 && q.direct[2] === 0, q.ceil.toFixed(2) + ' lx'); ok('bounced light is weaker than direct on floor and walls', q.floor < q.direct[0] && q.wall < q.direct[1]);
const z = B.ductBounce(...lamp, [0, 0, 0]); ok('black surfaces bounce nothing', z.floor === 0 && z.wall === 0 && z.ceil === 0);
{ const w = 14.5, h = 5.6, r = .3, e = B.ductBounce(...lamp, [r, r, r]), E = [e.floor + e.direct[0], e.wall + e.direct[1], e.ceil], out = E[0] * w + E[1] * 2 * h + E[2] * w, src = e.direct[0] * w + e.direct[1] * 2 * h;   // all light absorbed = all light put in
  ok('no light is made or lost', Math.abs(out * (1 - r) / src - 1) < 1e-3, ((out * (1 - r) / src - 1) * 100).toFixed(3) + '%');
  ok('the lamps\' flux is right', Math.abs(src * 16 / (2 * 2 * Math.PI * 260) - 1) < .02, (src * 16 / (4 * Math.PI * 260)).toFixed(3) + ' of what the lamps give out'); }
for (const [n, s] of [['plain', G.ground], ['night sky', S.skyText(G.ground)], ['traffic and wet bounce', G.withWetBounce(G.withLighting(G.ground, true))]]) { const t = B.bounceText(s), i = t.indexOf('r+=rho*bounceE(p,n)/PI;'), u = G.tintText(t); ok('shader text (' + n + ')', i > 0 && t.split('bounceE(').length === 3 && u.indexOf('vec3 others=r;') > u.indexOf('r+=rho*bounceE')); }
{ const s = G.withLighting(G.ground, true), one = B.bounceText(s, 1), two = B.bounceText(s, 2); ok('tunnels reads no texture', !one.includes('bncTex') && one.includes('bncCeil')); ok('full gives up the polar halo texture', two.includes('texture2D(bncTex') && !/haloPolar\(d\);|haloPolarT\(d, 1/.test(two)); }
ok('polar halos on: full becomes tunnels', B.bounceLevel({ bounceLight: 'full', haloPolar: 'on' }) === 1 && B.bounceLevel({ bounceLight: 'full', haloPolar: 'off' }) === 2 && B.bounceLevel({ bounceLight: 'off' }) === 0 && B.bounceLevel(null) === 0);
ok('off: nothing in the shader', !/bncTex|bounceE/.test(G.ground)); let threw = false; try { B.bounceText('x'); } catch (e) { threw = true; } ok('a changed shade() text is reported, not skipped', threw);
R.Touge.usePlan({ seed: 7, settings: '{"settlement":"wild","road":"two-lane","relief":{"min":"mountain","max":"steep-pass"}}', dist: 0, lane: 3.5 }); const plan = R.Touge.plan; let k = 2; while (!(plan.tile(k).event && plan.tile(k).event.type === 'tunnel')) k++; const a = plan.tile(k).s0 + plan.tile(k).event.a;
{ const T0 = new V(), T1 = new V(), t = S.tunnelBox({ lane: 3.5 }, a - 50, R.Touge.route(a - 50, 3.5), T0, T1); ok('finds the tunnel ahead', t && T0.w === t.len && Math.abs(Math.hypot(T0.x, T0.y) - 50) < 6 && T1.z > 4, Math.hypot(T0.x, T0.y).toFixed(1) + ' m'); } R.Touge.usePlan(null);
console.log(bad ? bad + ' FAILED' : 'all drive-bounce checks passed'); process.exit(bad ? 1 : 0);
