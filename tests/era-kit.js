// ERAS (js/era-kit.js and the Era row): stand-in beams, signals, signs, street lamps.  Run: node tests/era-kit.js
const RF = require('./load.js').load(), E = RF.Era, D = RF.Drive, P = RF.DrivePresets; let bad = 0;
const ok = (n, v, x = '') => { console.log((v ? '[PASS] ' : '[FAIL] ') + n + (x ? '  ' + x : '')); if (!v) bad++; };
const at = (b, h, v) => D.lutAt(b.lut, h, v), peak = (b) => b.lut.data.reduce((m, v) => Math.max(m, v), 0);
for (const era of E.ERAS) {
  const L = E.seeds(era);
  ok(era + ': stand-in beams are finite low beams, marked as stand-ins', L.length >= 2 && L.every((b) => b.beamKind === 'low' && b.lut.data.every(Number.isFinite) && /stand-in/.test(b.name)), L.map((b) => Math.round(peak(b)) + ' cd').join(', '));
  ok(era + ': each throws far more below the cut-off than above it', L.every((b) => at(b, 2, -1.7) > 4 * at(b, -3, 1.5)));
}
ok('modern is brighter down the road than sealed beam', Math.min(...E.seeds('modern').map(peak)) > Math.max(...E.seeds('sealed').map(peak)));
const M = E.seeds('modern'); ok('the lamp aimed high dazzles far more just above the horizon', at(M[2], 0, .3) > 5 * at(M[0], 0, .3), Math.round(at(M[2], 0, .3)) + ' against ' + Math.round(at(M[0], 0, .3)) + ' cd');
const mine = { id: 'x', name: 'My round #Sealed', beamKind: 'low' };
ok('a saved beam named with the era replaces its stand-ins, in that era only', E.beamsOf('sealed', [mine]).length === 1 && E.beamsOf('sealed', [mine])[0] === mine && E.beamsOf('modern', [mine]).length === 3);
const pool = RF.DriveAnim._.poolOfBeams(E.seeds('halogen'), { trafficShuffle: 'halogen' }, true, (c) => RF.CCT.cctToRGB(c.cct));
ok('traffic draws from the era, each beam with its own colour', pool.entries.length === 3 && new Set(pool.entries.map((e) => String(e.tint))).size === 3);
const Y = (c) => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
for (const kind of ['bulb', 'led']) for (const c of ['red', 'amber', 'green']) { const s = E.signal(kind, c, .1); ok(kind + ' ' + c + ': the lens gives its stated candela', Math.abs(Y(s.emit) * Math.PI * .01 - s.cd) < 1e-6, s.cd + ' cd'); }
ok('bulb signals are dimmer than LED', ['red', 'amber', 'green'].every((c) => E.SIGNAL.bulb[c] < E.SIGNAL.led[c]));
const head = (look, was) => { E.look = look; const K = D.kit({ Lw: 3.5, A: null, rand: () => .5 }); K.signal(20, 0, 5, 'red', false, was); E.look = 'fixed'; return K.O.filter((o) => o.k === 'disc' && o.emit); };
ok('fixed keeps the earlier lens', head('fixed').length === 1 && head('fixed')[0].emit[0] === 1.2e4 && head('fixed')[0].sigCd === undefined);
ok('a bulb just switched still glows in the old colour, an LED does not', head('bulb', { lit: 'green', age: .05 }).length === 2 && head('led', { lit: 'green', age: .05 }).length === 1 && head('bulb').length === 1);
const m = (q) => D.materials({ RL: .2, signSheeting: q }), w = (q) => m(q)['msign-white'].retro[0];
ok('signs: beads dimmer, prisms brighter, posts and paint alone', w('beads') < w('sheeting') && w('prismatic') > w('sheeting') && w(undefined) === w('sheeting') && String(m('beads')['white-paint'].retro) === String(m('sheeting')['white-paint'].retro));
ok('street lamp colours as before, mercury added', String(E.lampRGB('sodium')) === '1,0.43,0.1' && String(E.lampRGB('led')) === '1,0.85,0.66' && E.lampRGB('mercury')[1] === 1);
const o = RF.Options.defaults(); ok('the row reads mixed by default', P.stepOf(o, 'era') === 'mixed');
for (const e of E.ERAS) { const p = Object.assign({}, o, P.stepPatch(o, 'era', e)); ok(e + ': the row sets and recognises itself, and goes back', P.stepOf(p, 'era') === e && P.stepOf(Object.assign({}, p, P.stepPatch(p, 'era', 'mixed')), 'era') === 'mixed'); }
process.exit(bad ? 1 : 0);
