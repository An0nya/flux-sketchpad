/* ERAS (12-26, Anya: sealed beam, composite halogen + early HID, and modern lamps side by side, to show how glare changed).
   One Look-tab row (js/drive-presets.js) sets five ordinary options together: trafficShuffle, carLamps, signSheeting, streetLamps, signalLamps.
   This file: the STAND-IN traffic beams, the signal strengths and the sign sheeting. The beams are drawn from formulas, not measured from any lamp:
   they stand in until Anya's own designs replace them. A saved low beam whose name contains #sealed, #halogen or #modern joins that era,
   and as soon as an era has one of those, its stand-ins step aside. */
(function (root) {
  'use strict';
  const RF = root.RF, G = (x, s) => Math.exp(-0.5 * (x / s) * (x / s)), ERAS = ['sealed', 'halogen', 'modern'];
  // H right, V up, degrees. peak: hot spot cd at (hh, vv), sh/sv its size; wide: the spread below the cut; soft: how blurred the cut is; up: stray light above it; kick: how far the cut climbs on the right; aim: whole beam tipped up
  const beam = (q) => (h, v0) => { const v = v0 - (q.aim || 0), cut = -.4 + Math.min(q.kick || 0, Math.max(0, h) * .2), below = 1 / (1 + Math.exp(Math.max(-60, Math.min(60, (v - cut) / q.soft))));
    return q.up * (.35 + .65 * Math.exp(-Math.max(0, v) / 4)) * G(h, 28) + below * (q.peak * G(h - q.hh, q.sh) * G(v - q.vv, q.sv) + q.wide * G(h, q.sw) * G(v + 2, 4)); };
  const SEEDS = {
    sealed: [
      ['7-inch round, tungsten', 2800, { peak: 13000, hh: 2.5, vv: -1.8, sh: 4.5, sv: 1.6, wide: 2600, sw: 14, soft: .55, up: 750, kick: .5 }],
      ['small rectangular pair', 2900, { peak: 15000, hh: 2.2, vv: -1.7, sh: 4, sv: 1.4, wide: 2400, sw: 13, soft: .5, up: 700, kick: .5 }],
      ['7-inch round, halogen', 3100, { peak: 18000, hh: 2.2, vv: -1.6, sh: 4.5, sv: 1.5, wide: 3000, sw: 15, soft: .45, up: 800, kick: .6 }]],
    halogen: [
      ['moulded lens, halogen', 3200, { peak: 20000, hh: 2, vv: -1.5, sh: 5, sv: 1.4, wide: 3500, sw: 17, soft: .35, up: 650, kick: .7 }],
      ['hazed lens, halogen', 3000, { peak: 9000, hh: 2, vv: -1.4, sh: 7, sv: 2.4, wide: 3000, sw: 20, soft: .9, up: 1700, kick: .5 }],
      ['early HID projector', 4300, { peak: 30000, hh: 1.5, vv: -1.3, sh: 7, sv: 1.2, wide: 8000, sw: 22, soft: .1, up: 350, kick: 1.1 }]],
    modern: [
      ['LED projector', 5700, { peak: 42000, hh: 1.5, vv: -1.2, sh: 7, sv: 1.1, wide: 10000, sw: 25, soft: .08, up: 350, kick: 1.2 }],
      ['LED reflector', 6000, { peak: 32000, hh: 1.5, vv: -1.3, sh: 6, sv: 1.2, wide: 8000, sw: 22, soft: .2, up: 700, kick: .9 }],
      ['LED, aimed 1 degree high', 5700, { peak: 42000, hh: 1.5, vv: -1.2, sh: 7, sv: 1.1, wide: 10000, sw: 25, soft: .08, up: 350, kick: 1.2, aim: 1 }]],
  };
  const isEra = (v) => ERAS.includes(v), cache = {};
  function seeds(era) {
    if (!isEra(era)) return []; if (cache[era]) return cache[era];
    return cache[era] = SEEDS[era].map(([name, cct, q], i) => ({ id: 'era:' + era + ':' + i, name: name + ' (stand-in)', beamKind: 'low', conv: 'A', era, builtin: true, persisted: false, colour: { cct, rgb: RF.CCT.cctToRGB(cct) }, lut: RF.Drive.lutFrom(beam(q), { win: [-60, 60, -20, 20], step: .2 }) }));
  }
  // the beams an era's traffic draws from: tagged ones out of the library, else the stand-ins
  const beamsOf = (era, library) => { const own = library.filter((e) => e.beamKind === 'low' && String(e.name || '').toLowerCase().includes('#' + era)); return own.length ? own : seeds(era); };
  // SIGNALS, candela straight ahead. led: the ITE 2005 minimums for 12-inch LED modules (365 red, 910 yellow, 475 green). bulb: half of that, a GUESS for a tinted, dirty lens and an ageing bulb.
  const LED = { red: 365, amber: 910, green: 475 }, SIGNAL = { led: LED, bulb: { red: 180, amber: 450, green: 235 } }, FADE = .09;
  const HUE = { bulb: { red: [1, .045, .01], amber: [1, .46, .03], green: [.10, 1, .42] }, led: { red: [1, .012, .008], amber: [1, .40, .004], green: [.01, 1, .50] } };
  const Y = (c) => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  // one lens of radius r: null = the drive's own fixed look, else { cd, emit }. level 0..1: a bulb warming up or cooling down
  function signal(kind, colour, r, level) { const S = SIGNAL[kind]; if (!S) return null; const cd = S[colour] * (level === undefined ? 1 : level), c = HUE[kind][colour], k = cd / (Math.PI * r * r * Y(c)); return { cd, emit: c.map((v) => v * k) }; }
  // how lit a bulb is `age` seconds after switching on, or off
  const warm = (age, on) => { const q = Math.exp(-Math.max(0, age) / FADE); return on ? 1 - q : q; };
  // SIGN SHEETING, times the brightness the signs were drawn with (250 cd/lx/m2 white, high-intensity sheeting): about 70 for enclosed glass beads, about 750 for prisms. Round numbers.
  const SHEET = { beads: .28, sheeting: 1, prismatic: 3 }, SIGNS = ['sign-white', 'sign-green', 'sign-yellow', 'sign-red', 'msign-yellow', 'msign-white'];
  // STREET LAMP colour (r, g, b as light, unscaled) and lumens. mercury: a 175 W lamp, bluish-green; the lumens are an assumption
  const MERCURY = { rgb: [.72, 1, .86], lm: 7600 }, lampRGB = (kind) => (kind === 'led' ? [1, .85, .66] : kind === 'mercury' ? MERCURY.rgb : [1, .43, .10]);
  RF.Era = { ERAS, isEra, SEEDS, seeds, beamsOf, SIGNAL, signal, warm, SHEET, SIGNS, MERCURY, lampRGB, look: 'fixed' };
})(typeof window !== 'undefined' ? window : globalThis);
