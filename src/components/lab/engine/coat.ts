// Paint, stain and every other finish a part can be given on top of what it is made of. None of them is a flat colour: each works on the surface that is there. Paint fills the grain and
// leaves the ridges of the brush, stain sinks into it and is taken up most by the dark, open wood, limewash lies thin and cloudy over brick, rust eats in from the edges; and all of them wear
// off where a thing is handled and show what is underneath.
//
// The same few lines of shader dress the structural parts (view.ts) and the detailed models (kitview.ts). They read two small maps (tools/lab/plaster.py): what a brush, a roller or a spray
// gun leaves behind, and how unevenly a coat lies and wears.
import type { Maps } from './maps';
import type * as THREE_NS from 'three';

export type CoatKind = 'paint' | 'stain' | 'wash' | 'oil' | 'charred' | 'weathered' | 'powder' | 'enamel' | 'hammer' | 'brushed' | 'rust' | 'galv' | 'masonry' | 'limewash' | 'smear' | 'tint' | 'sealed' | 'engobe' | 'glaze' | 'moss' | 'dye' | 'plastic' | 'film';
/** k: what sort of finish; c: its colour; g: 0 dead matt to 1 mirror gloss; w: 0 new to 1 worn out. */
export interface Coat { k: CoatKind; c: number; g: number; w: number }
/** The finishes of one part, by surface (`face`, `back`, or the name of a finish of a model). */
export type Coats = Record<string, Coat>;
export const coatKey = (c?: Coat | null) => (c ? `${c.k}:${c.c.toString(16)}:${c.g.toFixed(2)}:${c.w.toFixed(2)}` : '');
export const coatsKey = (c?: Coats) => (c ? Object.keys(c).sort().map((k) => `${k}=${coatKey(c[k])}`).join(';') : '');
/** What a surface is made of, as far as finishing it goes. */
/** Which of the fine grains goes over a map when it is seen from close by. */
export const grainOf = (map: string): 'grit' | 'fibre' | null => (/broken|dice|mortar_block|^cab_|quartz|marble/.test(map) ? null : /^(brick|bricks|brickwork|blockwork|mortar|render|concrete|precast|sandstone|granite|fibrecement|claytile|rooftile)$/.test(map) ? 'grit' : /^(timber|oak|plywood|spruce_ply|clt|glulam|lvl|cladding|pole|osb|bamboo)$/.test(map) ? 'fibre' : null);
export type Stuff = 'wood' | 'metal' | 'masonry' | 'tile' | 'cloth' | 'plastic' | 'glass';
export const COATS: Record<Stuff, CoatKind[]> = {
  wood: ['paint', 'stain', 'wash', 'oil', 'weathered', 'charred'], metal: ['powder', 'enamel', 'hammer', 'brushed', 'galv', 'rust'], masonry: ['masonry', 'limewash', 'smear', 'tint', 'sealed', 'moss'],
  tile: ['engobe', 'glaze', 'tint', 'moss'], cloth: ['dye'], plastic: ['plastic'], glass: ['film'],
};
const WOODY = /timber|wood|ply|osb|clt|lvl|glulam|oak|birch|walnut|bamboo|pole|mdf|chipboard|hardboard|cladding|endgrain|bark/, METAL = /steel|galv|stainless|alumin|iron|rebar|checker|lead|brushed/, STONY = /brick|block|mortar|concrete|precast|render|granite|sandstone|fibrecement|gypsum|drywall|quartz|marble|slab|screed/, TILE = /tile|terracotta|clay/, CLOTH = /cloth|velvet|hessian|leather|wovenpp|paper|kraft/;
export const stuffOf = (map: string): Stuff => (TILE.test(map) ? 'tile' : STONY.test(map) ? 'masonry' : METAL.test(map) ? 'metal' : CLOTH.test(map) ? 'cloth' : WOODY.test(map) ? 'wood' : 'plastic');

// ---------- the shader ----------
type Shader = { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string };
// needed by the finishes made of little cells: hammered paint, spangled zinc, charred wood
const CELLS = `
vec2 coatH( vec2 p ) { p = vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) ); return fract( sin( p ) * 43758.5453 ); }
vec4 coatCell( vec2 x ) { vec2 n = floor( x ), f = x - n, mr = vec2( 0.0 ), mg = vec2( 0.0 ); float md = 8.0, me = 8.0;
  for ( int j = -1; j <= 1; j++ ) for ( int i = -1; i <= 1; i++ ) { vec2 g = vec2( float( i ), float( j ) ), r = g + coatH( n + g ) * 0.86 + 0.07 - f; float d = dot( r, r ); if ( d < md ) { md = d; mr = r; mg = g; } }
  for ( int j = -1; j <= 1; j++ ) for ( int i = -1; i <= 1; i++ ) { vec2 g = mg + vec2( float( i ), float( j ) ), r = g + coatH( n + g ) * 0.86 + 0.07 - f; if ( dot( mr - r, mr - r ) > 1e-5 ) me = min( me, dot( 0.5 * ( mr + r ), normalize( r - mr ) ) ); }
  return vec4( mr, me, coatH( n + mg ).x ); }`;
// What every finish starts from: cBase the bare surface, g its grain (1: as light as what is round it), cav how open it is, edge how sharp a corner, cA and cB the two maps, worn how much of the coat is gone.
const START = `
  vec2 mUv = vMapUv * uMetre; vec3 cA = texture2D( uCoatA, mUv * 2.0 ).rgb * 2.0 - 1.0, cB = texture2D( uCoatB, mUv * 0.8333 ).rgb * 2.0 - 1.0, cC = texture2D( uCoatB, mUv.yx * 3.07 + 0.37 ).rgb * 2.0 - 1.0;
  const vec3 LUM = vec3( 0.2126, 0.7152, 0.0722 ); vec3 cTex = sampledDiffuseColor.rgb, cBase = cTex * uBare, cMean = texture2D( map, vMapUv, 6.0 ).rgb; float g = clamp( dot( cTex, LUM ) / max( dot( cMean, LUM ), 0.003 ), 0.05, 2.2 ), cav = 1.0;
  #ifdef USE_AOMAP
    cav = texture2D( aoMap, vAoMapUv ).r;
  #endif
  float cGloss = COAT_G, cWear = COAT_W, edge = COAT_EDGE, worn = 0.0; vec3 cCol = COAT_C, col = cCol; coatKeep = 1.0; coatM = 0.0; coatR = 0.8; coatN = vec2( 0.0 );
  if ( cWear > 0.004 ) worn = smoothstep( 0.0, 0.055, cWear * 0.62 + edge * 0.45 * sqrt( cWear ) + 0.5 + 0.30 * cB.g + 0.24 * cC.g - 1.0 );`;
const KINDS: Record<CoatKind, string> = {
  // brushed on, two coats: the grain still shows as a faint ripple, the ridges of the brush run along it, the gaps stay dark
  paint: `col = cCol * ( 1.0 + 0.035 * cB.b + 0.02 * cB.r + 0.16 * ( clamp( g, 0.45, 1.3 ) - 1.0 ) ) * mix( 0.30, 1.0, smoothstep( 0.18, 0.80, cav ) ); coatR = mix( 0.86, 0.09, cGloss ) + 0.035 * cB.b; coatN = vec2( 0.0, cA.r * 0.085 ) + cA.gb * 0.012; coatKeep = 0.62;`,
  // soaks in: wood keeps its figure, the open dark grain takes up more than the hard, and it lies a little blotchy
  stain: `{ float q = clamp( g, 0.12, 1.7 ); vec3 T = pow( max( cCol, vec3( 0.010 ) ), vec3( mix( 0.82, 1.55, smoothstep( 1.30, 0.50, q ) ) ) ); col = T * mix( 1.0, q, 0.9 ) * ( 1.0 + 0.11 * cB.r + 0.05 * cB.b ); col = mix( col, cBase * ( T * 1.6 + 0.12 ), 0.24 ); coatR = mix( 0.88, 0.20, cGloss ) + 0.05 * ( 1.0 - q ); coatKeep = 1.05; }`,
  // rubbed on and off again: the pigment stays in the pores
  wash: `{ float pore = smoothstep( 1.00, 0.66, g ); float cover = clamp( 0.46 + 0.10 * cB.r + 0.08 * cB.b + 0.44 * pore, 0.0, 0.96 ); col = mix( cBase * 1.05, cCol * ( 1.0 + 0.04 * cB.b ), cover ); coatR = mix( 0.92, 0.35, cGloss ); coatKeep = 0.95; coatN = vec2( 0.0, cA.r * 0.02 ); }`,
  oil: `{ vec3 wet = pow( max( cBase, vec3( 0.0 ) ), vec3( 1.28 ) ) * 0.98; col = wet * mix( vec3( 1.0 ), cCol / max( dot( cCol, LUM ), 0.05 ), 0.55 ) * mix( 1.0, clamp( g, 0.4, 1.4 ), 0.35 ) * ( 1.0 + 0.05 * cB.r ); coatR = mix( 0.66, 0.16, cGloss ) + 0.04 * cB.g; coatKeep = 0.95; }`,
  // the sun has bleached it and the rain has run down it: silver, furrowed, a little warmth left where it was sheltered
  weathered: `{ vec3 silver = cCol * ( 0.16 + 0.70 * clamp( g, 0.15, 1.6 ) ) * ( 1.0 - 0.30 * smoothstep( 0.15, 1.1, cB.b + 0.5 * cB.r ) ) * mix( 0.42, 1.0, smoothstep( 0.2, 0.85, cav ) ); col = mix( silver, cBase * 0.50, clamp( 0.12 + 0.16 * cB.r + 0.10 * cC.r, 0.0, 0.42 ) ); coatR = 0.97; coatKeep = 1.75; coatN = vec2( 0.0, cA.r * 0.17 ); worn = 0.0; }`,
  // burnt black and brushed: the char has shrunk into scales, long ways of the grain
  charred: `{ vec4 ce = coatCell( mUv * vec2( 27.0, 50.0 ) + 0.42 * cB.rg + 0.12 * cC.rg ); float gap = 1.0 - smoothstep( 0.015, 0.15, ce.z ); vec3 coal = mix( vec3( 0.0185, 0.0170, 0.0165 ), cCol, 0.35 ) * ( 0.75 + 0.45 * g + 0.30 * cB.b ); coal += 0.016 * smoothstep( 0.1, 0.9, cC.g ) * ( 1.0 - gap ); col = mix( coal, vec3( 0.0030 ), gap * 0.92 ); coatR = mix( 0.78, 0.34, cGloss ) + 0.12 * gap; coatN = - ce.xy * 0.55 * smoothstep( 0.30, 0.02, ce.z ) + vec2( 0.0, cA.r * 0.10 ); coatKeep = 1.35; worn *= 0.7; }`,
  // baked on: an even skin with the faint skin of an orange
  powder: `col = cCol * ( 1.0 + 0.012 * cB.r ) * mix( 0.55, 1.0, smoothstep( 0.1, 0.7, cav ) ); coatR = mix( 0.84, 0.20, cGloss ); coatN = cA.gb * 0.060; coatKeep = 0.40;`,
  enamel: `col = cCol * ( 1.0 + 0.015 * cB.b ) * mix( 0.5, 1.0, smoothstep( 0.1, 0.7, cav ) ); coatR = mix( 0.34, 0.035, cGloss ); coatN = cA.gb * 0.014 + vec2( 0.0, cA.r * 0.016 ); coatKeep = 0.32;`,
  hammer: `{ vec4 ce = coatCell( mUv * 170.0 + 0.3 * cC.rg ); col = cCol * ( 0.80 + 0.34 * ce.w ) * ( 0.80 + 0.32 * smoothstep( 0.0, 0.22, ce.z ) ); coatM = 0.50; coatR = mix( 0.42, 0.20, cGloss ); coatN = - ce.xy * 0.62; coatKeep = 0.3; }`,
  brushed: `col = min( cCol * ( 1.30 + 0.05 * cA.r ), vec3( 1.0 ) ); coatM = 1.0; coatR = mix( 0.46, 0.13, cGloss ) + 0.03 * cB.b; coatN = vec2( 0.0, cA.r * 0.085 ); coatKeep = 0.35; worn = 0.0;`,
  // zinc that set slowly: flat crystals, each at its own angle
  galv: `{ vec4 ce = coatCell( mUv * vec2( 62.0, 74.0 ) + 0.55 * cC.rg ); float t = fract( ce.w * 7.31 ); col = mix( vec3( 0.60, 0.62, 0.64 ), cCol, 0.35 ) * ( 0.80 + 0.36 * ce.w ) * ( 1.0 - 0.10 * smoothstep( 0.3, 1.2, cB.r ) ); coatM = 0.92; coatR = mix( 0.52, 0.30, cGloss ) + 0.20 * ( t - 0.5 ); coatN = vec2( ce.w - 0.5, t - 0.5 ) * 0.09; coatKeep = 0.4; }`,
  // starts at the edges and in the scratches, goes from orange to brown to nearly black, and lifts the surface
  rust: `{ float f1 = 0.5 + 0.5 * cB.g, f2 = 0.5 + 0.5 * cC.g, f3 = 0.5 + 0.5 * cB.r; float am = smoothstep( 0.0, 0.30, cWear * 1.30 + edge * 0.35 + 0.42 * f1 + 0.30 * f2 + 0.40 * f3 - 0.98 ); vec3 rc = mix( mix( vec3( 0.060, 0.024, 0.014 ), vec3( 0.235, 0.078, 0.022 ), f1 ), vec3( 0.42, 0.165, 0.045 ), 0.65 * smoothstep( 0.50, 0.92, f2 ) ); rc *= mix( vec3( 1.0 ), cCol / max( dot( cCol, LUM ), 0.04 ), 0.35 ); col = mix( cBase, rc, am ); coatM = mix( coatM0, 0.0, am ); coatR = mix( coatR0, 0.96, am ); coatN = ( cA.gb * 0.34 + vec2( cB.g - cC.g ) * 0.05 ) * am; coatKeep = mix( 1.0, 0.8, am ); worn = 0.0; }`,
  // rolled on: a thick skin with the stipple of the roller; joints and pits stay where they are, a little dirt gathers in them and runs down
  masonry: `{ float dirt = cWear * smoothstep( 0.0, 1.3, cB.r + 0.7 * cB.b ); col = cCol * ( 1.0 + 0.022 * cB.r + 0.12 * ( clamp( g, 0.5, 1.25 ) - 1.0 ) ) * mix( 0.40, 1.0, smoothstep( 0.15, 0.85, cav ) ); col = mix( col, col * vec3( 0.62, 0.58, 0.50 ), 0.55 * dirt ); coatR = mix( 0.96, 0.34, cGloss ); coatN = cA.gb * 0.13; coatKeep = 0.82; }`,
  // slaked lime and water: thin, cloudy, thickest in the joints
  limewash: `{ float cover = clamp( 0.80 + 0.16 * cB.r + 0.12 * cC.r + 0.10 * cB.b + 0.25 * ( 1.0 - cav ) - 0.55 * cWear * ( 0.6 + 0.5 * cB.g ), 0.06, 0.985 ); col = mix( cBase, cCol * ( 1.0 + 0.05 * cB.r + 0.03 * cC.r ), cover ); coatR = 0.97; coatKeep = 0.92; coatN = vec2( 0.0, cA.r * 0.03 ); worn = 0.0; }`,
  // mortar thrown on and wiped off with a sack: it fills the joints and leaves half of every brick
  smear: `{ float sat = max( cTex.r, max( cTex.g, cTex.b ) ); sat = ( sat - min( cTex.r, min( cTex.g, cTex.b ) ) ) / max( sat, 0.01 ); float joint = 1.0 - smoothstep( 0.18, 0.36, sat ), m = smoothstep( -0.05, 0.42, 0.62 * cB.r + 0.40 * cC.r + 0.30 * cC.g + 0.30 - 0.9 * cWear ); m = max( m, joint * 0.92 ); col = mix( cBase, cCol * ( 0.92 + 0.10 * cC.g + 0.05 * cB.g ), m * 0.95 ); coatR = 0.97; coatN = ( cA.gb * 0.26 + vec2( cC.g ) * 0.04 ) * m; coatKeep = mix( 1.0, 0.50, m ); worn = 0.0; }`,
  // mineral stain: every brick keeps its own shade of the new colour, and the mortar stays mortar
  tint: `{ vec3 all_ = max( textureLod( map, vMapUv, 11.0 ).rgb, vec3( 0.004 ) ); float q = dot( cTex, LUM ) / dot( all_, LUM ); float on = 1.0;
    #ifdef COAT_JOINTS
      float sat = max( cTex.r, max( cTex.g, cTex.b ) ); sat = ( sat - min( cTex.r, min( cTex.g, cTex.b ) ) ) / max( sat, 0.01 ); on = smoothstep( 0.20, 0.40, sat );
    #endif
    vec3 own = clamp( cTex / all_, 0.4, 2.0 ) / max( q, 0.05 ); col = mix( cBase, cCol * mix( vec3( 1.0 ), own, 0.30 ) * clamp( q, 0.12, 1.9 ), on ); coatR = mix( 0.95, 0.40, cGloss ); }`,
  sealed: `col = pow( max( cBase, vec3( 0.0 ) ), vec3( 1.30 ) ) * mix( vec3( 1.0 ), cCol / max( dot( cCol, LUM ), 0.05 ), 0.25 ); coatR = mix( 0.62, 0.10, cGloss ) + 0.04 * cB.g; coatKeep = 0.85;`,
  // coloured slip, fired with the tile
  engobe: `col = cCol * ( 0.62 + 0.38 * g ) * ( 1.0 + 0.09 * cB.r + 0.05 * cC.g ) * mix( 0.5, 1.0, smoothstep( 0.2, 0.8, cav ) ); coatR = mix( 0.92, 0.34, cGloss ) + 0.04 * cC.g; coatKeep = 0.85;`,
  glaze: `{ float deep = clamp( 1.0 - g + 0.4 * ( 1.0 - cav ), 0.0, 1.0 ); col = pow( max( cCol, vec3( 0.004 ) ), vec3( 1.0 + 0.9 * deep ) ) * ( 1.0 + 0.06 * cB.r ); coatR = mix( 0.22, 0.03, cGloss ); coatN = cA.gb * 0.016; coatKeep = 0.35; }`,
  // years in the shade: green cushions in the joints and hollows, a grey bloom over the rest
  moss: `{ float lie = 0.55 * cB.r + 0.45 * cC.r + 0.35 * cC.g + 0.9 * ( 1.0 - cav ) + 0.30 * ( 1.0 - clamp( g, 0.3, 1.3 ) ); float m = smoothstep( 0.0, 0.30, lie + 1.5 * cWear - 0.95 ), bloom = smoothstep( -0.4, 1.0, cB.r + 0.4 * cC.g ) * ( 0.25 + 0.4 * cWear ); vec3 leaf_ = cCol * ( 0.55 + 0.5 * ( 0.5 + 0.5 * cA.g ) + 0.35 * cC.g ); col = mix( cBase * ( 1.0 - 0.22 * cWear ), vec3( 0.30, 0.30, 0.26 ), bloom * 0.5 ); col = mix( col, leaf_, m ); coatR = mix( 0.95, 1.0, m ); coatN = cA.gb * 0.55 * m; coatKeep = mix( 1.0, 0.45, m ); worn = 0.0; }`,
  dye: `{ float q = pow( g, 1.12 ); col = cCol * q * ( 1.0 + 0.03 * cB.r ); vec3 pale = mix( vec3( dot( col, LUM ) ), col, 0.55 ) * 1.35 + 0.02; col = mix( col, pale, clamp( cWear * ( 0.45 + 0.35 * cB.r + 0.45 * edge ), 0.0, 1.0 ) ); coatR = mix( 0.98, 0.55, cGloss ); worn = 0.0; }`,
  plastic: `col = cCol * ( 1.0 + 0.01 * cB.r ) * mix( 0.6, 1.0, smoothstep( 0.1, 0.7, cav ) ); coatR = mix( 0.78, 0.06, cGloss ); coatKeep = 0.9; { float q = clamp( cWear * ( 0.35 + 0.5 * edge + 0.3 * cC.g ), 0.0, 1.0 ); col = mix( col, col * 1.1 + 0.035, q ); coatR = mix( coatR, 0.72, q ); } worn = 0.0;`,
  film: `col = cCol;`,
};
const HEAD = `uniform sampler2D uCoatA; uniform sampler2D uCoatB; uniform vec3 uBare; uniform vec2 uBareRM; float coatKeep = 1.0, coatM = 0.0, coatR = 0.8, coatR0 = 0.8, coatM0 = 0.0, coatWorn = 0.0; vec2 coatN = vec2( 0.0 );`;
const usesCells = (k: CoatKind) => /coatCell/.test(KINDS[k]);

/** What a treatment needs to know. On a structural part colour, gloss and wear are the same all over (uniforms); on a model they travel with the points. */
export interface Treat { coat?: CoatKind; grain?: 'grit' | 'fibre' | null; own?: boolean; joints?: boolean; wall?: boolean }
export function coatShader(sh: Shader, t: Treat) {
  let f = sh.fragmentShader; const at = (name: string, code: string) => { f = f.replace(`#include <${name}>`, code.replace('@', `#include <${name}>`)); }, k = t.coat;
  let head = 'uniform vec2 uMetre; vec3 fineG = vec3( 0.0 );\n', map = '@\n#ifdef USE_MAP\n';
  if (t.grain) { head += 'uniform sampler2D uGrain; uniform vec2 uGrainK;\n'; map += ' fineG = texture2D( uGrain, vMapUv * uMetre * 4.0 ).rgb - 0.5; diffuseColor.rgb *= 1.0 + fineG.b * uGrainK.x;\n'; }
  if (k) {
    head += `${HEAD}\n${usesCells(k) ? CELLS : ''}\n${t.joints ? '#define COAT_JOINTS\n' : ''}${t.own ? '#define COAT_C ( vTint.rgb )\n#define COAT_G clamp( 1.0 - vSurf.x * 2.0, 0.0, 1.0 )\n#define COAT_W vSurf.w\n#define COAT_EDGE smoothstep( 0.45, 0.95, vSurf.z )\n'
      : 'uniform vec3 uCoatC; uniform vec2 uCoatGW;\n#define COAT_C uCoatC\n#define COAT_G uCoatGW.x\n#define COAT_W uCoatGW.y\n#define COAT_EDGE coatBend()\nfloat coatBend() { vec3 n = normalize( vNormal ); float px = length( fwidth( vViewPosition ) ), b = length( fwidth( n ) ) / max( px, 1e-5 ); return smoothstep( 45.0, 240.0, b ) * smoothstep( 0.006, 0.0015, px ); }\n'}`;
    // (how rough and how metallic the bare surface is, for where it shows through)
    map += ` {\n #ifdef USE_ROUGHNESSMAP\n  coatR0 = texture2D( roughnessMap, vRoughnessMapUv ).g * uBareRM.x; coatM0 = ${t.own ? 'uBareRM.y' : 'texture2D( roughnessMap, vRoughnessMapUv ).b'};\n #endif\n${START}\n ${KINDS[k]}\n coatWorn = worn; diffuseColor.rgb = diffuse * mix( col, cBase * mix( 1.0, 0.86, smoothstep( 1.0, 0.4, worn ) ), worn );\n }\n`;
  }
  at('map_fragment', map + '#endif');
  if (k) {
    at('roughnessmap_fragment', t.own ? 'float roughnessFactor = clamp( mix( coatR, coatR0, coatWorn ), 0.03, 1.0 );' : '@\n roughnessFactor = clamp( mix( coatR, roughnessFactor, coatWorn ), 0.03, 1.0 );');
    at('metalnessmap_fragment', t.own ? 'float metalnessFactor = mix( coatM, coatM0, coatWorn );' : '@\n metalnessFactor = mix( coatM, metalnessFactor, coatWorn );');
  }
  const mapN = 'mapN.xy *= normalScale;', add = `${mapN}${k ? ' mapN.xy = mapN.xy * mix( coatKeep, 1.0, coatWorn ) + coatN * ( 1.0 - coatWorn );' : ''}${t.grain ? ` mapN.xy += fineG.xy * uGrainK.y${k ? ' * mix( 0.45, 1.0, coatWorn )' : ''};` : ''}`;
  f = f.replace('#include <normal_fragment_maps>', `${NORMAL_MAPS.replace(mapN, add)}${k ? '\n { vec2 lip = clamp( vec2( dFdx( coatWorn ), dFdy( coatWorn ) ), -0.5, 0.5 ); normal = normalize( normal + vec3( lip * 0.55, 0.0 ) ); }' : ''}`);
  sh.fragmentShader = f.replace('void main() {', `${head}void main() {`);
}
let NORMAL_MAPS = '#include <normal_fragment_maps>';
/** The maps and numbers behind it. */
export function createCoats(THREE: typeof THREE_NS, aniso: number, pics: Maps) {
  NORMAL_MAPS = THREE.ShaderChunk.normal_fragment_maps; const had = new Map<string, THREE_NS.Texture>();
  const tex = (url: string) => { let t = had.get(url); if (!t) { t = pics.load(url, null); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; had.set(url, t); } return t; };
  return {
    uniforms(sh: Shader, t: Treat, size: { w: number; h: number }, bare: THREE_NS.Color, coat?: Coat | null, rm: [number, number] = [1, 0]) {
      const u = sh.uniforms; u.uMetre = { value: new THREE.Vector2(size.w, size.h) }; if (t.grain) { u.uGrain = { value: tex(`/textures/lab/max/detail_${t.grain}.webp`) }; u.uGrainK = { value: t.grain === 'fibre' ? new THREE.Vector2(0.30, 0.55) : new THREE.Vector2(0.34, 0.62) }; }
      if (t.coat) { u.uCoatA = { value: tex('/textures/lab/coat_a.webp') }; u.uCoatB = { value: tex('/textures/lab/coat_b.webp') }; u.uBare = { value: bare }; u.uBareRM = { value: new THREE.Vector2(rm[0], rm[1]) }; if (coat && !t.own) { u.uCoatC = { value: new THREE.Color(coat.c) }; u.uCoatGW = { value: new THREE.Vector2(coat.g, coat.w) }; } }
    },
    dispose() { had.forEach((t) => t.dispose()); },
  };
}
export type CoatMaker = ReturnType<typeof createCoats>;
