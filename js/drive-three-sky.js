// NIGHT SKY (option nightSky, 12-23, Anya): a moon, stars, thin cloud and town glow over the 3D road, and the light they give.
// 'off' = no shader text changes, so the picture is byte-identical. On, skyText() rewrites the finished shader text (drive-three.js shading(), pass frames only):
//   the flat grey sky colour  -> skyFull(ray)     the sky itself, drawn behind everything
//   the flat fog colour       -> skyAir(ray)      the same sky without its detail
//   the flat ambient light    -> skyLight(p, n)   sky light from above + moonlight from one side; both fade out inside a tunnel (skyVis)
//   still water, wet asphalt  -> skyMirror(r)     the smooth sky and the moon's glitter by the Fresnel law
// All in cd/m^2 and lux. Everything sits in ABSOLUTE directions (RF.Touge.absPose), so the sky swings round as the road turns.
// Stars: a star is a point, so its luminance = its illuminance / the area it is drawn over (as the town lights, drive-three-town.js). Magnitude 0 = 2.54e-6 lx.
// ASSUMPTIONS (not measured): moon 14 deg up, so it can be seen through the windscreen; its disc is capped near display white (a real one is ~2500 cd/m^2) so the dark
// patches show, as an eye adapts to them; cloud and glow shapes. Hills and trees throw moon shadows with option moonShadows (drive-three-moonsm.js). 'moonlit' is a look, not a real light level.
import * as T from '../vendor/three/three.module.min.js';
import { MSM_DECL } from './drive-three-moonsm.js';   // MOON SHADOWS

export const SKY = {   // moon: lux square to its beam; zenith, glow: cd/m^2; star: gain (above 1: an eye picks out points a small screen loses); size: moon radius in degrees
  real: { moon: 0.2, zenith: 0.006, glow: 0.02, star: 4, size: 0.26 },
  moonlit: { moon: 3.5, zenith: 0.03, glow: 0.06, star: 8, size: 0.4 },
};
export const MOON_AZ = 0.35, MOON_EL = 14 * Math.PI / 180;
export const MOON_DIR = { ex: Math.cos(MOON_AZ), ey: Math.sin(MOON_AZ) };   // the moon's compass direction, absolute
export const skyMode = (p) => (p && p.touge && p.look && SKY[p.look.nightSky] && !(p.look.ambient > 1) ? p.look.nightSky : null);   // dusk and noon keep their own flat light

export const SKY_DECL = `
uniform vec4 skyMoon, skyP, skyT0, skyT1; uniform vec3 skyQ; uniform vec2 skyHead;
// skyMoon = direction, lux; skyP = zenith, glow, star gain, moon radius (rad); skyQ = extinction of the air (1/m), one pixel (rad), the sky's share of the light in the air around us (0..1, falls inside a tunnel)
// skyT0 = a tunnel's near end (xyz) and length (0 = none); skyT1 = its direction (xy), half width, grade
float skyH(vec2 q){ q=fract(q*vec2(123.34,456.21)); q+=dot(q,q+45.32); return fract(q.x*q.y); }
float skyN(vec2 q){ vec2 i=floor(q),f=fract(q); f=f*f*(3.0-2.0*f); return mix(mix(skyH(i),skyH(i+vec2(1,0)),f.x),mix(skyH(i+vec2(0,1)),skyH(i+vec2(1,1)),f.x),f.y); }
float skyVis(vec3 p){ if(skyT0.w<=0.0) return 1.0; vec2 d=p.xy-skyT0.xy; float s=dot(d,skyT1.xy),l=abs(d.y*skyT1.x-d.x*skyT1.y);
  if(s<0.0||s>skyT0.w||l>skyT1.z||p.z>skyT0.z+skyT1.w*s+6.6) return 1.0; float e=min(s,skyT0.w-s)/3.5; return 1.0/(1.0+e*e); }
vec3 skyAbs(vec3 d){ return vec3(d.x*skyHead.x-d.y*skyHead.y,d.x*skyHead.y+d.y*skyHead.x,d.z); }
float skyTown(vec2 h,float az,float w){ float c=dot(h,vec2(cos(az),sin(az))); return exp((c-1.0)*w); }
vec3 skyBase(vec3 d){ float up=abs(d.z); vec3 a=skyAbs(d); vec2 h=a.xy/max(length(a.xy),1e-3);
  vec3 c=skyP.x*(1.0+1.1*exp(-up*6.0))*vec3(.74,.9,1.24);
  c+=skyP.y*exp(-up*11.0)*(skyTown(h,.4,9.0)+.8*skyTown(h,2.3,7.0)+.3*skyTown(h,3.9,20.0)+.6*skyTown(h,5.3,12.0))*vec3(1.25,.98,.68);
  float m=max(dot(d,skyMoon.xyz),0.0),m2=m*m,m8=m2*m2*m2*m2; return c+skyMoon.w*(.006*m8+.03*pow(m8,20.0))*vec3(.95,1.0,1.08); }
vec3 skyAir(vec3 d){ return skyBase(d)*skyQ.z; }
float skySh=1.0;   /* the moon's share reaching the last point lit (moonShadows), for the glint on wet road and water */
vec3 skyMirror(vec3 v,vec3 n,float a){ vec3 r=reflect(-v,n),h=normalize(v+skyMoon.xyz); r.z=abs(r.z); float hn=max(dot(h,n),1e-3),t2=(1.0-hn*hn)/(hn*hn*a*a);   /* the moon as a Beckmann glint: long toward us, narrow across. Capped at a real moon's light: the moonlit look would flood a wet road */
  return skyBase(r)+skySh*.35*min(skyMoon.w,.25)*exp(-t2)/(PI*a*a*hn*hn*hn*hn*4.0*max(dot(n,v),.08))*vec3(1.0,.98,.93); }
vec3 skyLight(vec3 p,vec3 n){ float s=skyVis(p); /*MOONSH*/ return s*(PI*skyP.x*1.5*(.5+.5*n.z)*vec3(.78,.92,1.2)+s*skySh*skyMoon.w*max(dot(n,skyMoon.xyz),0.0)*vec3(1.0,.98,.93)); }
vec3 skyFull(vec3 d){
  vec3 base=skyBase(d); if(d.z<-.01) return base; float up=max(d.z,0.0),clear=exp(-skyQ.x*250.0/max(up,.04)); vec3 a=skyAbs(d);
  vec2 q=a.xy/(up+.14)*1.1; float n=.5*skyN(q)+.25*skyN(q*2.1+7.0)+.125*skyN(q*4.3+3.0)+.0625*skyN(q*8.7+1.0),cl=smoothstep(.44,.72,n)*smoothstep(.0,.06,up);
  vec3 f=vec3(0.0),ad=abs(a); float ax=max(ad.x,max(ad.y,ad.z)); vec3 fc=ad.x==ax?vec3(a.yz/a.x,a.x>0.0?1.0:2.0):(ad.y==ax?vec3(a.xz/a.y,a.y>0.0?3.0:4.0):vec3(a.xy/a.z,5.0));
  vec2 g=(fc.xy*.5+.5)*26.0,ci=floor(g); float r1=skyH(ci+fc.z*31.7),r2=skyH(ci+fc.z*17.3+5.1),r3=skyH(ci+fc.z*11.9+9.7);   /* one star per cell of a cube's faces: about 3400 over the sky, the faintest near magnitude 5.3 */
  vec2 sp=((ci+.15+.7*vec2(r1,r2))/26.0-.5)*2.0; vec3 sd=fc.z<2.5?vec3(1.0,sp)*(fc.z<1.5?1.0:-1.0):(fc.z<4.5?vec3(sp.x,1.0,sp.y)*(fc.z<3.5?1.0:-1.0):vec3(sp,1.0));
  float px=length(a-normalize(sd))/skyQ.y,E=2.54e-6*pow(10.0,-.4*(5.3+2.0*log(max(r3,2e-4))/log(10.0)));   /* a whole-sky count of stars grows tenfold every two magnitudes */
  f+=skyP.z*E/(skyQ.y*skyQ.y*3.08)*exp(-px*px/.98)*mix(vec3(1.0,.84,.66),vec3(.8,.9,1.15),skyH(ci+3.3))*(1.0-.85*cl);
  vec3 mx=normalize(vec3(skyMoon.y,-skyMoon.x,0.0)),mz=cross(mx,skyMoon.xyz); vec2 mq=vec2(dot(d,mx),dot(d,mz))/skyP.w; float mr=length(mq),ed=skyQ.y/skyP.w*.7;
  float disc=dot(d,skyMoon.xyz)>0.0?1.0-smoothstep(1.0-ed,1.0+ed,mr):0.0; if(disc>0.0) { float t=skyN(mq*2.1+4.0)*.65+skyN(mq*4.7+9.0)*.35,lit=smoothstep(-.12,.25,mq.x*.8-mq.y*.25+.95*sqrt(max(0.0,1.0-mr*mr)));   /* gibbous */
    f=mix(f,5.0*(1.0-.5*smoothstep(.42,.68,t))*lit*vec3(1.0,.97,.9),disc*(1.0-.55*cl)); }
  float md=max(dot(d,skyMoon.xyz),0.0); f+=cl*(skyMoon.w*.055*(.35+2.2*pow(md,24.0))+.5*skyP.x)*vec3(.95,.98,1.04);   /* cloud lit by the moon, brighter near it */
  return base+f*clear; }
`;
const AIR = /ambient\*0?\.012\*\(1\.0\+0?\.8\*max\(0\.0,1\.0-abs\((ray|v)\.z\)\*8\.0\)\)/g;
const FN = 'vec3 shade(vec3 p,vec3 n,vec3 v,int id) {', AMB = 'vec3 r=rho*ambient*(0.5+0.5*n.z)/PI;';
// asphalt, crossing and centre paint: a water film mirrors the sky; wetness is the shader's own uniform
const WET = ' if(wetness>0.0&&(id==0||id==5||id==6)&&n.z>.5) { float F=.02+.98*pow(1.0-max(dot(n,v),0.0),5.0); r+=wetness*F*skyVis(p)*skyMirror(v,n,.11); }';
export function skyText(s, shadows = false) {
  if (s.split(FN).length !== 2 || s.split(AMB).length !== 2) throw Error('nightSky: the shade() text changed');
  s = s.replace('vec3 c=vec3(ambient*.012*(1.0+.8*max(0.0,1.0-abs(ray.z)*8.0)));', 'vec3 c=skyFull(ray);')
    .replace('vec3(ambient*0.012*(1.0+0.8*max(0.0,1.0-up*8.0)))', 'skyVis(p)*skyMirror(v,wn,.06)')
    .replace(AIR, (m, d) => (d === 'v' ? 'skyAir(-v)' : 'skyAir(ray)')).replace('?0.0:skyAir(', '?vec3(0.0):skyAir(');
  const decl = shadows ? SKY_DECL.replace('float skySh=1.0;', () => MSM_DECL + 'float skySh=1.0;').replace('/*MOONSH*/', 'skySh=dot(n,skyMoon.xyz)>0.0&&s>.01?moonLit(p,n):0.0;') : SKY_DECL;
  return s.replace(FN, () => decl + FN).replace(AMB, () => 'vec3 r=rho*skyLight(p,n)/PI;' + WET);
}

// The tunnel nearest the car that overlaps the drawn road: { s, len } in stations, or null
export function tunnelNear(plan, dist) {
  if (!plan) return null; let best = null;
  for (let k = Math.max(0, Math.floor((dist - 60) / 200)); k * 200 < dist + 345; k++) { const t = plan.tile(k), e = t.event; if (!e || e.type !== 'tunnel') continue;
    const a = t.s0 + e.a, b = t.s0 + e.b, gap = Math.max(0, a - dist, dist - b); if (b > dist - 40 && (!best || gap < best.gap)) best = { s: a, len: b - a, gap }; }
  return best;
}
// The same tunnel as a box in the frame's own coordinates: T0 = near end (xyz), length; T1 = direction (xy), half width with a margin, grade. T0.w = 0 when there is none.
export function tunnelBox(p, dist, A, T0, T1) {
  const R = globalThis.RF, t = tunnelNear(R.Touge.plan, dist); T0.w = 0; if (!t) return null;
  const c = R.Touge.plan.section(t.s + t.len / 2, p.lane), mid = (c.left + c.right) / 2, s1 = Math.min(Math.max(t.s - dist, -30), 280), P = A.surface(s1, mid).p, Q = A.surface(s1 + 40, mid).p, L = Math.hypot(Q[0] - P[0], Q[1] - P[1]), g = (Q[2] - P[2]) / L, back = s1 - (t.s - dist), dx = (Q[0] - P[0]) / L, dy = (Q[1] - P[1]) / L;
  t.half = (c.left - c.right) / 2; T0.set(P[0] - back * dx, P[1] - back * dy, P[2] - back * g, t.len); T1.set(dx, dy, t.half + 2.4, g); return t;
}
export function createSky(set, u) {
  for (const k of ['skyMoon', 'skyP', 'skyT0', 'skyT1']) set(k, new T.Vector4()); set('skyQ', new T.Vector3()); set('skyHead', new T.Vector2(1, 0));
  return {
    update(p, dist, A, sigma) {
      const m = SKY[skyMode(p)]; if (!m) return; const R = globalThis.RF, a = R.Touge.absPose(dist).a, ce = Math.cos(MOON_EL), az = MOON_AZ - a;
      u.skyMoon.value.set(ce * Math.cos(az), ce * Math.sin(az), Math.sin(MOON_EL), m.moon * Math.exp(-(sigma || 0) * 250 / Math.sin(MOON_EL))); u.skyP.value.set(m.zenith, m.glow, m.star, m.size * Math.PI / 180);
      u.skyHead.value.set(Math.cos(a), Math.sin(a)); const t = tunnelBox(p, dist, A, u.skyT0.value, u.skyT1.value); let vis = 1;
      if (t) {
        const e = Math.min(dist - t.s, t.s + t.len - dist) / 3.5; if (e > 0) vis = 1 / (1 + e * e); }
      u.skyQ.value.set(sigma || 0, 2 * u.tanH.value / u.size.value.x, vis);
    },
  };
}
