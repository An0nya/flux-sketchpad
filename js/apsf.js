// APSF glow (option apsfGlow, 11-29): the atmospheric point spread function of Narasimhan & Nayar, "Shedding Light on the Weather",
// CVPR 2003, eq. (5)-(6): the multiply scattered light around a point source seen through a homogeneous medium.
//   I(T, mu) = sum_{m >= 0} (g_m(T) + g_{m+1}(T)) L_m(mu),   g_0 = 0,   g_m(T) = I0 exp(-beta_m T - alpha_m ln T),
//   alpha_m = m + 1,   beta_m = (2m + 1) / m * (1 - q^(m - 1)),
// T = sigma R (optical thickness, sigma = 3.912 / visibility), mu = cos(angle off the source), q = the Henyey-Greenstein forward parameter,
// L_m = Legendre polynomials. The series does not converge for T <= 1 (the paper: multiple scattering is small there, so no glow).
// The paper's shape: wider with T, narrower with q (fog narrower than haze). At T > 1 the glow is broad (tens of degrees): the sharp core
// around a lamp is the direct light, the eye's glare and the single-scatter cone, not this.
//
// Brightness (ours, not the paper's: it gives I0 only as an integration constant). ASSUMPTIONS:
//  - scale: each table row is normalised so its net outward flux, 2 pi int tab(mu) mu dmu, is 1. The glow's radiance is then
//    tab x E_ms, with E_ms the multiply scattered part of the source's irradiance at R: I0 / R^2 x apsfWeight(T).
//  - apsfWeight(T) = 1 - e^-T (1 + T): along a straight path e^-T arrives unscattered and T e^-T is scattered exactly once (the cone draws
//    that part), so this is the share scattered twice or more. 0.26 at T = 1, 0.59 at T = 2, 0.91 at T = 4; it fades smoothly below T = 1.
//  - the source is isotropic (the paper's model): I0 = total flux / 4 pi (a 9000 lm sodium head is ~716 cd).
export const APSF_NU = 64, APSF_NV = 40, APSF_TH_MAX = Math.PI / 2, APSF_T0 = 1.05, APSF_T1 = 20, APSF_TERMS = 400;

export function apsfWeight(T) { return T > 0 ? 1 - Math.exp(-T) * (1 + T) : 0; }

// I(T, mu) for I0 = 1, the series to `terms`.
export function apsfSeries(q, T, mu, terms = APSF_TERMS) {
  const lnT = Math.log(T), g = (m) => (m === 0 ? 0 : Math.exp(-((2 * m + 1) / m) * (1 - Math.pow(q, m - 1)) * T - (m + 1) * lnT));
  let p0 = 1, p1 = mu, gm = g(1), gm1 = g(2), s = (0 + gm) * p0 + (gm + gm1) * p1;
  for (let m = 2; m <= terms; m++) {
    const p2 = ((2 * m - 1) * mu * p1 - (m - 1) * p0) / m;
    gm = gm1; gm1 = g(m + 1);
    s += (gm + gm1) * p2; p0 = p1; p1 = p2;
    if (gm + gm1 < 1e-14 * Math.abs(s)) break;
  }
  return s;
}

// The net outward flux of I(T, .) for I0 = 1: 2 pi int I mu dmu = (4 pi / 3)(g_1 + g_2) (only L_1 survives the integral).
export function apsfNetFlux(q, T) {
  const g = (m) => Math.exp(-((2 * m + 1) / m) * (1 - Math.pow(q, m - 1)) * T - (m + 1) * Math.log(T));
  return (4 * Math.PI / 3) * (g(1) + g(2));
}

// The table for one q: rows v = 0..NV-1 at ln T evenly from ln T0 to ln T1, columns u = 0..NU-1 at angle u / (NU-1) x 90 deg.
// RGBA float (the value in R), NU x NV. Negative ringing (none seen at 400 terms) is clamped to 0.
const cache = new Map();
export function apsfTable(q) {
  const key = Math.round(q * 1000);
  if (cache.has(key)) return cache.get(key);
  const data = new Float32Array(APSF_NU * APSF_NV * 4), l0 = Math.log(APSF_T0), l1 = Math.log(APSF_T1);
  for (let v = 0; v < APSF_NV; v++) {
    const T = Math.exp(l0 + (l1 - l0) * v / (APSF_NV - 1)), norm = 1 / apsfNetFlux(q, T);
    for (let u = 0; u < APSF_NU; u++) {
      const th = APSF_TH_MAX * u / (APSF_NU - 1);
      data[4 * (v * APSF_NU + u)] = Math.max(0, apsfSeries(q, T, Math.cos(th))) * norm;
    }
  }
  const t = { q, data, nu: APSF_NU, nv: APSF_NV, lnT0: l0, lnT1: l1, thMax: APSF_TH_MAX };
  cache.set(key, t);
  return t;
}

// q for a frame: the weather type's forward g, else the legacy visibility band (the paper's figure 5: haze ~0.7-0.8, mist ~0.8-0.9, fog ~0.9-1).
export function apsfQ(look, D) {
  const w = D && D.weatherOf ? D.weatherOf(look) : null;
  if (w) return w.g;
  const v = +(look && look.visibility);
  return v >= 3000 ? 0.75 : v >= 1000 ? 0.8 : 0.9;
}

if (typeof globalThis !== 'undefined' && globalThis.RF) globalThis.RF.Apsf = { apsfWeight, apsfSeries, apsfNetFlux, apsfTable, apsfQ };
