// ELLCD (12-01; Anya: does the energy-matched glare ellipse use the headlamp's light toward us, or the light it throws onto the road?): node tests/glare-ellcd.js, exits 1 on any failure.
// Before: the ellipse took ONE candela for the whole streak (a car's candela toward the eye on flat roads; toward the mirror point on the pass). Now every road patch of
// the streak is weighed by the beam's own candela toward it (ob.beamCdAt for headlamps, lampEyeCd for street lamps).
//  1. an oncoming generic LOW beam 60 m out, flat road: the glare = a brute-force sum over the road of (beam candela toward the patch x streak law), within 15 %;
//     and it is larger than the old one-candela glare (the cutoff sends more onto the road than at an eye above it).
//  2. a plain point light (constant candela): unchanged (the flat path; within 1e-9 of cd x the law-only sum).
const RF = require('./load.js').load(), D = RF.Drive;
let fails = 0;
const ok = (n, c, d) => { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (d !== undefined ? '  - ' + JSON.stringify(d) : '')); if (!c) fails++; };
const eye = [-2, 0.37, 1.2], o = { wetVeil: true, wetness: 1, wetSheen: true, wetModel: 'ggx', wetAlong: 0.06, wetAcross: 0.05, wetTail: 'ggx', wetGlareEllipse: true };
// 1
{ const ob = { x: 60, y: 1.75, z: 0.65, nx: -1, ny: 0, r: 0.09, headlamp: true }; D.Headlamp.apply([ob], { mode: 'generic', eye });
  const old = Object.assign({}, ob); delete old.beamCdAt;   // no beam function = the one-candela path
  const row = (src) => D.glareSources([src], eye, [], o).find((r) => r[8] !== undefined);
  const rn = row(ob), ro = row(old), cdAt = ob.beamCdAt;
  let Eb = 0; const nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); }, um = nrm([ob.x - eye[0], ob.y - eye[1], -ob.z - eye[2]]), P0 = eye[0] + (-eye[2] / um[2]) * um[0];
  for (let x = eye[0] + 0.3; x < ob.x + 5;) { const g = Math.abs(x - P0) < 20 ? 0.02 : 0.05; for (let y = -15; y < 17; y += 0.02) { const vx = eye[0] - x, vy = eye[1] - y, vz = eye[2], r = Math.hypot(vx, vy, vz);
      const f = D.wetGGX(ob.x - x, ob.y - y, ob.z, vx / r, vy / r, vz / r, 0.06, 0.05, false); if (f > 0) Eb += cdAt([x, y, 0]) * f * g * 0.02 * (vz / r) / (r * r) * (-vx / r); } x += g; }
  ok('low beam 60 m: glare = brute-force sum of (beam toward the patch x streak law) within 15 %', rn && Math.abs(rn[3] / Eb - 1) < 0.15, { ellipse: rn && +rn[3].toPrecision(3), brute: +Eb.toPrecision(3), old: ro && +ro[3].toPrecision(3), eyeCd: +ob.eyeCd.toFixed(0) });
  ok('low beam: more than the old one-candela glare (cutoff: road gets more than the eye)', rn && ro && rn[3] > ro[3], { ratio: rn && ro && +(rn[3] / ro[3]).toFixed(2) }); }
// 2
{ const L = { x: 60, y: 1.75, z: 0.7, cd: 1000, rgb: [1, 1, 1] }, g = D.glareSources([], eye, [], Object.assign({ lights: [L] }, o)).find((r) => r[8] !== undefined);
  const nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); }, um = nrm([L.x - eye[0], L.y - eye[1], -L.z - eye[2]]), t = -eye[2] / um[2], P = [eye[0] + t * um[0], eye[1] + t * um[1], 0];
  const Ecd = D.ellipseOf(um, P, [0, 0, 1], [L.x, L.y, L.z], eye, o).Ecd;
  ok('point light (constant cd): unchanged', Math.abs(g[3] / (L.cd * Ecd) - 1) < 1e-9); }
console.log(fails ? fails + ' FAILED' : 'all glare-ellcd checks passed');
process.exit(fails ? 1 : 0);
