// Aurora's ROOM — the model behind the sky that hangs behind the whole app
// (AuroraRoom.tsx draws it; aurora-room.css lays the ice over it).
//
// The app bar already has its own northern lights (AuroraArt.tsx), driven by
// auroraSky.ts. The room uses the SAME state — phase, strength, tonight's Kp,
// crown, hem — so the bar and the sky behind the page are one sky.
//
// This file is the one place the room's numbers live. The shader gets them as
// uniforms, the stylesheet mirrors the glass alphas (checked by
// src/test/auroraRoom.test.ts), and the test composites the worst case:
//
//   The light may not cost the text. The brightest thing the shader can put
//   behind a word is the oxygen-green core laid over the sky at
//   ROOM_PEAK × strength. Text sits either straight on that (NAKED) or behind
//   a pane of ice (GLASS). Both must leave the theme's faintest text at AA.
import { CROWN, CURTAINS, HEM, over, type AuroraState, type RGB } from "./auroraSky";

/** Most of the aurora's own colour that can ever replace the sky, at strength 1. */
export const ROOM_PEAK = 0.26;

/** The four colours a curtain is mixed from. Green is the lightest of them. */
export const ROOM_COLORS = {
  green: CURTAINS[0].core,
  teal: CURTAINS[1].core,
  violet: CURTAINS[2].core,
  crown: CROWN,
  hem: HEM,
} as const;

/** Sky, zenith → horizon. Night is the canvas ink; day lifts to a cold slate. */
export const SKY = {
  nightTop: [5, 8, 18] as RGB,
  nightBottom: [12, 19, 40] as RGB,
  dayTop: [14, 22, 44] as RGB,
  dayBottom: [24, 38, 76] as RGB,
  /** Lilac at the horizon through twilight, mixed in at up to TWILIGHT_MIX. */
  twilight: [78, 52, 112] as RGB,
} as const;
export const TWILIGHT_MIX = 0.34;

/** Stars are points, far below text size; still capped. */
export const STAR_PEAK = 0.5;

/**
 * The ice. `rgb` at `alpha` is laid over the (blurred, saturated) sky; these
 * are mirrored in aurora-room.css as --aur-ice-pane / --aur-ice-bubble /
 * --aur-ice-dock and the saturate() in --aur-ice-filter.
 */
export const GLASS = {
  pane: { rgb: [20, 28, 50] as RGB, alpha: 0.56 },
  bubble: { rgb: [22, 30, 54] as RGB, alpha: 0.62 },
  dock: { rgb: [9, 13, 28] as RGB, alpha: 0.62 },
  saturate: 1.5,
} as const;

const mix = (a: RGB, b: RGB, t: number): RGB => a.map((c, i) => c + (b[i] - c) * t) as RGB;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export interface RoomSky {
  top: RGB;
  bottom: RGB;
  /** Alpha cap for the aurora this minute: ROOM_PEAK × strength. */
  alpha: number;
  /** 0..1 from tonight's Kp: more curtains, faster folds. */
  activity: number;
  crown: number;
  hem: number;
  stars: number;
}

/** Everything the shader needs for a given moment of the shared sky state. */
export function roomSky(s: AuroraState): RoomSky {
  const day = 1 - s.night;
  const tw = s.twilight * TWILIGHT_MIX;
  return {
    top: mix(SKY.nightTop, SKY.dayTop, day),
    bottom: mix(mix(SKY.nightBottom, SKY.dayBottom, day), SKY.twilight, tw),
    alpha: ROOM_PEAK * clamp01(s.strength),
    activity: clamp01((s.kp - 1) / 7),
    crown: s.crown,
    hem: s.hem,
    stars: s.night,
  };
}

/** The brightest pixel the canvas can put behind text at this moment. */
export function brightestSky(s: AuroraState): RGB {
  const sky = roomSky(s);
  return over(sky.bottom.map(Math.round) as RGB, ROOM_COLORS.green, sky.alpha);
}

/** CSS `saturate(n)` (Filter Effects 1), on sRGB bytes. */
export function saturate([r, g, b]: RGB, n: number): RGB {
  const c = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
  return [
    c((0.213 + 0.787 * n) * r + (0.715 - 0.715 * n) * g + (0.072 - 0.072 * n) * b),
    c((0.213 - 0.213 * n) * r + (0.715 + 0.285 * n) * g + (0.072 - 0.072 * n) * b),
    c((0.213 - 0.213 * n) * r + (0.715 - 0.715 * n) * g + (0.072 + 0.928 * n) * b),
  ];
}

/** What a word sees behind it through a pane of ice. Blur only ever lowers the peak. */
export function throughGlass(sky: RGB, glass: { rgb: RGB; alpha: number }): RGB {
  return over(saturate(sky, GLASS.saturate), glass.rgb, glass.alpha);
}

const vec3 = (c: RGB) => `vec3(${c.map((v) => (v / 255).toFixed(4)).join(",")})`;

export const VERTEX_SHADER = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;

/**
 * The sky. Up to four curtains, each a folded lower edge with rays standing
 * on it: sharp at the bottom (where the particles stop), fading upward
 * through green into violet, with a red crown in strong storms and a violet
 * hem under the edge. Folds seen edge-on are brighter, as they are overhead.
 */
export const FRAGMENT_SHADER = `
precision mediump float;
uniform vec2 uRes;
uniform float uT;
uniform vec3 uTop;
uniform vec3 uBot;
uniform float uAlpha;
uniform float uAct;
uniform float uCrown;
uniform float uHem;
uniform float uStars;
uniform float uLean;
const vec3 cG=${vec3(ROOM_COLORS.green)};
const vec3 cT=${vec3(ROOM_COLORS.teal)};
const vec3 cV=${vec3(ROOM_COLORS.violet)};
const vec3 cR=${vec3(ROOM_COLORS.crown)};
const vec3 cH=${vec3(ROOM_COLORS.hem)};
float hash(float n){return fract(sin(n)*43758.5453);}
float hash2(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453);}
float n1(float x){float i=floor(x);float f=fract(x);f=f*f*(3.-2.*f);return mix(hash(i),hash(i+1.),f);}
float band(vec2 p,float seed,float base,float amp,float len,float t,out vec3 col){
  float x=p.x+seed*3.7+uLean*0.05*(p.y-base);
  float a1=x*3.3+t*0.21+seed;
  float a2=x*7.9-t*0.33+seed*1.7;
  float edge=base+amp*(0.62*sin(a1)+0.3*sin(a2)+0.7*(n1(x*2.6+t*0.12+seed*5.)-0.5));
  float slope=abs(2.05*cos(a1)+2.37*cos(a2));
  float fold=0.42+0.58*smoothstep(0.8,3.6,slope);
  float env=0.12+0.88*smoothstep(0.15,0.62,n1(x*1.15+seed*3.3+t*0.06));
  float rx=x*30.+edge*70.;
  float ray=0.6*n1(rx+t*0.8+seed*13.)+0.4*n1(rx*3.1-t*1.2+seed*29.);
  ray=0.22+0.78*ray*ray*1.9;
  float rl=len*(0.35+1.0*n1(x*5.+seed*11.+t*0.15));
  float h=p.y-edge;
  float body=smoothstep(-0.02,0.012,h)*exp(-max(h,0.)/rl)*(1.+0.8*exp(-max(h,0.)/0.025));
  float k=clamp(h/rl,0.,3.);
  vec3 c=mix(cG,cT,0.7*smoothstep(0.35,0.9,n1(x*0.9+seed*2.+t*0.05)));
  c=mix(c,cV,0.85*smoothstep(0.6,2.0,k));
  c=mix(c,cR,uCrown*smoothstep(1.0,2.4,k));
  c=mix(c,cH,uHem*0.5*(1.-smoothstep(-0.006,0.028,h)));
  col=c;
  return body*min(ray,1.)*fold*env*2.6;
}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes;
  vec2 p=vec2(uv.x*uRes.x/uRes.y,uv.y);
  vec3 sky=mix(uBot,uTop,smoothstep(0.,0.9,uv.y));
  vec2 cell=floor(gl_FragCoord.xy/9.);
  float sh=hash2(cell);
  vec2 sp=(vec2(hash2(cell+3.1),hash2(cell+7.7))*0.7+0.15)*9.;
  float sd=length(mod(gl_FragCoord.xy,9.)-sp);
  float star=step(0.968,sh)*smoothstep(1.1,0.2,sd)*(0.55+0.45*sin(uT*(0.6+2.*hash2(cell+1.3))+sh*40.));
  float t=uT*(0.35+0.75*uAct);
  vec3 c;vec3 C=vec3(0.);float I=0.;float i;
  i=band(p,1.0,0.34,0.12,0.34,t,c);I+=i;C+=c*i;
  i=0.8*band(p,2.3,0.56,0.10,0.28,t*0.8,c);I+=i;C+=c*i;
  i=0.75*smoothstep(0.1,0.5,uAct)*band(p,4.1,0.16,0.09,0.40,t*1.15,c);I+=i;C+=c*i;
  i=0.6*smoothstep(0.45,0.9,uAct)*band(p,6.7,0.74,0.07,0.22,t*0.7,c);I+=i;C+=c*i;
  C/=max(I,0.0001);
  float a=uAlpha*(1.-exp(-I*(1.5+1.2*uAct)));
  vec3 outc=mix(sky,C,a);
  outc+=vec3(0.95,0.96,0.99)*star*uStars*${STAR_PEAK.toFixed(2)}*(1.-a/max(uAlpha,0.001)*0.7);
  outc+=(hash2(gl_FragCoord.xy+fract(uT))-0.5)/255.;
  gl_FragColor=vec4(outc,1.);
}`;
