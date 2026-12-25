// The paint shelf: which finishes there are for each kind of surface, what they are called, the colours they come in, and what their two sliders mean.
import type { Coat, CoatKind, Stuff } from './coat.ts';

type Shade = [name: string, colour: number];
export interface PaintKind { name: string; note: string; g: number; w: number; gloss?: [string, string]; wear?: [string, string]; shades: Shade[] }      // g, w: how glossy and how worn it is to start with; no names for a slider: it has none

const HOUSE: Shade[] = [['Chalk', 0xf1eee6], ['Linen', 0xe6dcc8], ['Stone', 0xcfc6b5], ['Dove grey', 0xa9aca9], ['Slate', 0x59626a], ['Charcoal', 0x2c2e31], ['Black', 0x141516], ['Sage', 0x8b9a85], ['Olive', 0x5d6447], ['Forest', 0x2f4a3b], ['Duck egg', 0xa9c2bd], ['Sky', 0x8fb3cf], ['Navy', 0x26344d], ['Teal', 0x235a5f], ['Barn red', 0x7d2a26], ['Pillar red', 0xa8202a], ['Terracotta', 0xb5603f], ['Mustard', 0xc8962f], ['Butter', 0xead9a0], ['Blush', 0xd9b3a6]];
const STEEL: Shade[] = [['White', 0xeceae4], ['Light grey', 0xb4b8ba], ['Anthracite', 0x33383d], ['Black', 0x151617], ['Bronze', 0x4b3a2c], ['Moss', 0x3c4a35], ['Racing green', 0x17392a], ['Deep blue', 0x1f3350], ['Sky', 0x6f9cc0], ['Signal red', 0xa5231f], ['Yellow', 0xe2a914], ['Orange', 0xcf5a1c]];
const SHEEN: [string, string] = ['Matt', 'Gloss'], AGE: [string, string] = ['New', 'Worn'];

export const PAINTS: Record<CoatKind, PaintKind> = {
  // wood
  paint: { name: 'Paint', note: 'Brushed on. Fills the grain and leaves the marks of the brush; rubs off at the edges first.', g: 0.35, w: 0, gloss: SHEEN, wear: AGE, shades: HOUSE },
  stain: { name: 'Stain', note: 'Soaks in. The grain stays, and drinks more of it where it is dark and open.', g: 0.25, w: 0, gloss: SHEEN, wear: ['New', 'Faded'], shades: [['Natural', 0xc99a62], ['Golden oak', 0xb5783a], ['Honey', 0xc58a45], ['Chestnut', 0x7a4422], ['Cedar red', 0x8a4526], ['Mahogany', 0x5e2519], ['Walnut', 0x573620], ['Dark oak', 0x3f2817], ['Ebony', 0x1e1714], ['Driftwood', 0x9c8d78], ['Smoke', 0x6f6a63], ['Pine green', 0x33513a], ['Slate blue', 0x3e5566]] },
  wash: { name: 'Whitewash', note: 'Rubbed on and off again, so the pigment stays in the pores.', g: 0.1, w: 0, gloss: SHEEN, wear: AGE, shades: [['White', 0xf4f1e8], ['Cream', 0xe9dfc6], ['Grey', 0xb9b9b3], ['Duck egg', 0xb9cec8], ['Blush', 0xe0c4b6], ['Blue', 0xa9bccb]] },
  oil: { name: 'Oil', note: 'Clear. Deepens the colour of the wood itself.', g: 0.35, w: 0, gloss: ['Dry', 'Fresh'], shades: [['Clear', 0xc08a4e], ['Warm', 0xc27a34], ['Teak', 0xa8642c], ['Dark', 0x7c4c28]] },
  weathered: { name: 'Weathered', note: 'Years of sun and rain: silver, furrowed, streaked.', g: 0, w: 0.2, shades: [['Silver', 0xa3a199], ['Grey', 0x86857e], ['Brown grey', 0x8f7f6b], ['Pale', 0xc0bcb0]] },
  charred: { name: 'Charred', note: 'Burnt black and brushed, the old Japanese way of keeping wood from rot.', g: 0.3, w: 0, gloss: ['Dry', 'Oiled'], shades: [['Black', 0x151413], ['Brown black', 0x2c1c14], ['Blue black', 0x182029], ['Grey', 0x3a3835]] },
  // metal
  powder: { name: 'Powder coat', note: 'Baked on: an even skin with a faint orange peel.', g: 0.3, w: 0, gloss: SHEEN, wear: ['New', 'Chipped'], shades: STEEL },
  enamel: { name: 'Gloss enamel', note: 'Hard, wet-looking paint.', g: 0.85, w: 0, gloss: ['Satin', 'Mirror'], wear: ['New', 'Chipped'], shades: STEEL },
  hammer: { name: 'Hammered', note: 'Metallic paint that dries in dimples.', g: 0.5, w: 0, gloss: SHEEN, wear: ['New', 'Chipped'], shades: [['Silver', 0x9aa0a4], ['Grey', 0x5e6468], ['Black', 0x222426], ['Green', 0x2f5a44], ['Blue', 0x2b4a74], ['Copper', 0x8f5a36]] },
  brushed: { name: 'Brushed metal', note: 'Bare metal with the marks of the belt.', g: 0.5, w: 0, gloss: ['Satin', 'Polished'], shades: [['Steel', 0xc4c8cb], ['Brass', 0xcfa85a], ['Copper', 0xc97f5a], ['Bronze', 0x8a6a45], ['Gold', 0xd9b25c], ['Titanium', 0x9b9a96], ['Black steel', 0x3b3e41]] },
  galv: { name: 'Galvanised', note: 'Dipped in zinc, which sets in flat crystals.', g: 0.4, w: 0, gloss: ['Dull', 'Bright'], wear: AGE, shades: [['Bright', 0xc9ced1], ['Aged', 0x94999b]] },
  rust: { name: 'Rust', note: 'Starts at the edges, then takes the rest.', g: 0, w: 0.6, wear: ['A little', 'All over'], shades: [['Fresh', 0xb5622d], ['Brown', 0x7a4225], ['Dark', 0x4e2d1d]] },
  // brick, block, stone, concrete, render
  masonry: { name: 'Masonry paint', note: 'Rolled on thick. Joints and pits keep their shape; dirt runs down it as it ages.', g: 0.1, w: 0.05, gloss: SHEEN, wear: AGE, shades: [['White', 0xf2efe7], ['Ivory', 0xe9dfc9], ['Sand', 0xd8c5a0], ['Stone', 0xc4b9a5], ['Light grey', 0xc2c4c1], ['Mid grey', 0x8b8f90], ['Graphite', 0x3f4447], ['Sage', 0x9aa78f], ['Duck egg', 0xabc2be], ['Sky', 0x9dbad0], ['Ochre', 0xc99a4b], ['Terracotta', 0xbd7350], ['Blush', 0xdcb3a3], ['Brick red', 0x8e3f33], ['Deep green', 0x35503f], ['Navy', 0x2b3a52]] },
  limewash: { name: 'Limewash', note: 'Slaked lime and water: thin and cloudy, thickest in the joints.', g: 0, w: 0.25, wear: ['Fresh', 'Washed off'], shades: [['White', 0xf4f1e8], ['Cream', 0xebe0c8], ['Pink', 0xe2bfae], ['Ochre', 0xd9b878], ['Grey', 0xcbcac3], ['Blue', 0xb9c9d2]] },
  smear: { name: 'Mortar smear', note: 'Mortar thrown on and wiped off with a sack.', g: 0, w: 0.3, wear: ['Thick', 'Wiped off'], shades: [['White', 0xebe6da], ['Cream', 0xe2d6bd], ['Grey', 0xb7b3a9]] },
  tint: { name: 'Stain', note: 'A mineral stain. Every brick keeps its own shade, and the mortar stays mortar.', g: 0, w: 0, gloss: ['Dry', 'Sealed'], shades: [['Charcoal', 0x2f3133], ['Brown', 0x5d4030], ['Deep red', 0x7d3226], ['Orange', 0xb06238], ['Buff', 0xc9a06b], ['Grey', 0x85837d], ['Pale', 0xc9c5bb]] },
  sealed: { name: 'Sealer', note: 'Clear. Looks wet, and brings the colours up.', g: 0.6, w: 0, gloss: ['Damp', 'Wet'], shades: [['Clear', 0xffffff], ['Warm', 0xc98a5a], ['Cool', 0x9fb0bd]] },
  moss: { name: 'Moss', note: 'Years in the shade: green cushions in the joints and hollows.', g: 0, w: 0.4, wear: ['A little', 'Overgrown'], shades: [['Green', 0x52622a], ['Dark', 0x39482a], ['Lichen', 0x9a9a55]] },
  // clay
  engobe: { name: 'Coloured clay', note: 'A coloured slip, fired with the tile.', g: 0.15, w: 0, gloss: ['Dry', 'Silky'], wear: AGE, shades: [['Natural red', 0xb5573a], ['Orange', 0xc8693c], ['Brown', 0x6b3a28], ['Anthracite', 0x3b3c3f], ['Sand', 0xc79a6b], ['Grey', 0x7f7c77], ['Green', 0x4f5e48]] },
  glaze: { name: 'Glaze', note: 'Glass melted onto the clay: deep, wet colour.', g: 0.9, w: 0, gloss: ['Satin', 'Glassy'], wear: ['New', 'Chipped'], shades: [['Cobalt', 0x1f4f86], ['Bottle green', 0x1f5a43], ['Turquoise', 0x2a8a8c], ['Oxblood', 0x5f1c1a], ['Honey', 0xb5732a], ['Black', 0x17181a], ['White', 0xe9e6dc]] },
  // cloth, plastic, glass
  dye: { name: 'Dye', note: 'Takes to the thread, so the weave stays.', g: 0.1, w: 0, gloss: ['Plain', 'Silky'], wear: ['New', 'Faded'], shades: [['Natural', 0xe0d6c2], ['Grey', 0x9a9d9e], ['Charcoal', 0x34363a], ['Navy', 0x27395c], ['Sky', 0x7fa1b8], ['Teal', 0x2a5a60], ['Forest', 0x2f4f3d], ['Olive', 0x6f7047], ['Mustard', 0xbf8f2e], ['Rust', 0x9c4a2b], ['Blush', 0xd0a093], ['Burgundy', 0x5f2030]] },
  plastic: { name: 'Coloured plastic', note: 'Dyed through and through.', g: 0.5, w: 0, gloss: SHEEN, wear: ['New', 'Scuffed'], shades: [['White', 0xeeeeea], ['Grey', 0x8d9397], ['Black', 0x1c1d1f], ['Red', 0xb3221c], ['Orange', 0xd8671c], ['Yellow', 0xe6b81e], ['Green', 0x2f7a45], ['Blue', 0x24579c]] },
  film: { name: 'Tinted glass', note: 'The colour of the pane, how clear it is and how dark.', g: 1, w: 0.3, gloss: ['Frosted', 'Clear'], wear: ['Light', 'Dark'], shades: [['Clear', 0xcfe4df], ['Grey', 0x5c6468], ['Bronze', 0x6b5238], ['Green', 0x3f6a58], ['Blue', 0x3d6a8c], ['Rose', 0x9c5a5a], ['White', 0xf2f4f3]] },
};
export const STUFF: Record<Stuff, string> = { wood: 'Wood', metal: 'Metal', masonry: 'Brick and plaster', tile: 'Clay', cloth: 'Fabric', plastic: 'Plastic', glass: 'Glass' };
export const starting = (k: CoatKind): Coat => ({ k, c: PAINTS[k].shades[0][1], g: PAINTS[k].g, w: PAINTS[k].w });
