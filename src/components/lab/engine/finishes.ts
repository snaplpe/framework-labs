// What the fittings and furniture are finished in. A finish is a map (tools/lab/forge) dyed, dulled or polished; or no map at all, for glazes, chrome and glass.
//
//   t   the map, laid on in metres (without one the surface is plain)      c   colour (what the map is dyed with; white leaves it as it is)
//   r   roughness (with a map: how much rougher or smoother than the map)  m   metal, 0..1
//   w   how much its edges have worn: paint rubbed thin, wood gone pale    k   a surface that needs a treatment of its own (kitview.ts)
//   cc  a coat of clear lacquer or glaze over it, 0..1
export type Special = 'glass' | 'leaf' | 'cloth' | 'lit' | 'picture' | 'flame' | 'mirror' | 'coat';
export interface Finish { t?: string; c: number; r: number; m?: number; w?: number; k?: Special; cc?: number }

const cloth = (t: string, c: number, r = 1): Finish => ({ t, c, r, k: 'cloth' }), wood = (t: string, c = 0xffffff, r = 0.9, w = 0.35): Finish => ({ t, c, r, w }), paint = (c: number, r = 0.9, w = 0.25): Finish => ({ t: 'satin', c, r, w }), coated = (c: number, r = 1, w = 0.5): Finish => ({ t: 'powder', c, r, w, m: 0 }), plastic = (c: number, r = 1): Finish => ({ t: 'moulded', c, r }), book = (c: number): Finish => ({ t: 'cloth_linen', c, r: 0.95, w: 0.5 }), car = (c: number, m = 0.35): Finish => ({ c, r: 0.34, m, cc: 1, k: 'coat' });

export const FINISHES: Record<string, Finish> = {
  // ---- cloth, leather
  wool_grey: cloth('cloth_wool', 0x868b90), wool_oat: cloth('cloth_wool', 0xd6cdbd), velvet_navy: cloth('velvet', 0x263860, 0.9), velvet_green: cloth('velvet', 0x2c4a3a, 0.9), linen_mustard: cloth('cloth_linen', 0xbf8f2e), linen_sand: cloth('cloth_linen', 0xcdc0a8), linen_white: cloth('cloth_linen', 0xf0ece3), linen_blue: cloth('cloth_linen', 0x4d6480),
  cotton_white: cloth('cloth_cotton', 0xf3f1ec), cotton_blue: cloth('cloth_cotton', 0x5c7596), cotton_grey: cloth('cloth_cotton', 0xa9adb1), canvas: cloth('cloth_twill', 0xdccfb5), canvas_grey: cloth('cloth_twill', 0x6f757b), seat_cloth: cloth('cloth_twill', 0x33373c), felt: cloth('cloth_wool', 0x2b2c2e), towel: cloth('cloth_wool', 0xe9e5dc), leather_tan: { t: 'leather', c: 0xb0713c, r: 0.95, w: 0.6 }, leather_black: { t: 'leather', c: 0x2a2826, r: 0.9, w: 0.4 },
  cloth_navy: book(0x27395c), cloth_rust: book(0x9c4a2b), cloth_cream: book(0xe4d8bf), cloth_green: book(0x3c5a45), cloth_black: book(0x26282b), cloth_sky: book(0x7fa1b8), cloth_wine: book(0x6d2434), cloth_sand: book(0xbfa67c),
  // ---- wood
  walnut: wood('cab_walnut', 0xe9e6dc), oak: wood('cab_oak'), birch: wood('cab_birch'), oak_dark: wood('cab_oak', 0x8d6a4c), teak: wood('cab_oak', 0xd9a473, 1.05, 0.5), teak_grey: wood('cab_oak', 0xb8ab9b, 1.2, 0.5), cedar: wood('cab_oak', 0xd08f64, 1.15, 0.5), timber_dark: wood('cab_oak', 0x5b4636, 1), timber_raw: wood('cab_birch', 0xf0dcb8, 1.15, 0), ply_edge: { c: 0xa98a5e, r: 0.8 }, black_board: { c: 0x1c1d1f, r: 0.75 },
  // ---- paint and powder coat
  white: paint(0xf4f3ef), sage: paint(0x8b9a85), dgreen: paint(0x2f4a3b), navy: paint(0x2a3950), cream: paint(0xeee6d4), red: paint(0xa8202a), blue: paint(0x2f5b8c), char: coated(0x33363a), black_metal: coated(0x2b2d30), white_metal: coated(0xf1f1ee, 0.9), green_metal: coated(0x2e4a3c), grey_metal: coated(0x868c92), enamel: { t: 'satin', c: 0xf7f7f4, r: 0.42, cc: 0.6, k: 'coat' }, enamel_black: { t: 'satin', c: 0x141517, r: 0.42, cc: 0.6, k: 'coat' },
  // ---- metal
  steel_dark: { t: 'brushed', c: 0x6b6f74, r: 1.2, m: 1, w: 0.4 }, brushed: { t: 'brushed', c: 0xd2d4d6, r: 1, m: 1, w: 0.2 }, chrome: { c: 0xe9ebed, r: 0.07, m: 1 }, brass: { t: 'brushed', c: 0xc79f58, r: 0.8, m: 1, w: 0.4 }, copper: { t: 'brushed', c: 0xc4794f, r: 0.9, m: 1, w: 0.3 }, gilt: { c: 0xc9a14e, r: 0.35, m: 1 }, galv: { t: 'ironcast', c: 0xb9bdc0, r: 0.85, m: 0.9, w: 0.2 }, stove: { t: 'ironcast', c: 0x3d3e41, r: 1, m: 0.25, w: 0.8 }, iron: { t: 'ironcast', c: 0x3b3d40, r: 1, m: 0.4, w: 0.7 }, rust: { t: 'ironcast', c: 0x7d4c31, r: 1.3, m: 0.2, w: 0.4 }, alu: { t: 'brushed', c: 0xc3c7ca, r: 1.3, m: 1, w: 0.2 },
  // ---- plastic and rubber
  plastic_black: plastic(0x1f2022), plastic_white: plastic(0xeeeeeb), plastic_grey: plastic(0x767b80), plastic_green: plastic(0x2f4c37), rubber: plastic(0x17181a, 1.3), tyre: plastic(0x1b1c1d, 1.4), cable: { c: 0x18191a, r: 0.6 }, duck_yellow: { t: 'satin', c: 0xf6c21c, r: 0.7, cc: 0.4, k: 'coat' }, duck_orange: { t: 'satin', c: 0xee6f1a, r: 0.7, cc: 0.4, k: 'coat' },
  // ---- stone, clay, glazes, earth
  ceramic: { c: 0xf6f5f1, r: 0.16, cc: 1, k: 'coat' }, ceramic_blue: { c: 0x3f6b86, r: 0.2, cc: 1, k: 'coat' }, terracotta: { t: 'terracotta', c: 0xffffff, r: 1, w: 0.4 }, quartz: { t: 'quartz', c: 0xffffff, r: 1 }, marble: { t: 'marble', c: 0xffffff, r: 1 }, concrete: { t: 'concrete', c: 0xe8e6e0, r: 1, w: 0.3 }, brick: { t: 'brick_broken', c: 0xf0dfd6, r: 1, w: 0.4 }, mortar: { t: 'mortar_broken', c: 0xf2ece4, r: 1 }, stone: { t: 'sandstone_broken', c: 0xf1ede4, r: 1, w: 0.3 }, granite: { t: 'granite_broken', c: 0xffffff, r: 1, w: 0.3 }, soil: { t: 'soil', c: 0xffffff, r: 1 }, pebble: { c: 0x8c8982, r: 0.7 }, char_coal: { c: 0x141313, r: 0.95 }, ash: { c: 0x9c9994, r: 1 },
  // ---- things to eat, small things
  crust: { t: 'leather', c: 0xb06f30, r: 1 }, orange: { t: 'leather', c: 0xe08a1e, r: 0.8 }, apple: { t: 'satin', c: 0xa3262a, r: 0.6, cc: 0.4, k: 'coat' }, lemon: { t: 'leather', c: 0xe6c22e, r: 0.8 }, milk: { c: 0xf4f3ee, r: 0.4 }, soap: { c: 0xd9c9e2, r: 0.4 }, foil: { c: 0xd7d9dc, r: 0.3, m: 0.9 },
  // ---- growing things
  leaf: { t: 'leaf', c: 0x7fa268, r: 1, k: 'leaf' }, leaf2: { t: 'leaf', c: 0x9cc07a, r: 1, k: 'leaf' }, leaf_dark: { t: 'leaf', c: 0x5d7f56, r: 0.95, k: 'leaf' }, leaf_olive: { t: 'leaf', c: 0x94a284, r: 1, k: 'leaf' }, petal: { c: 0xe9dfe6, r: 0.8, k: 'leaf' }, bark: { t: 'bark', c: 0xffffff, r: 1 }, log: { t: 'bark', c: 0x55504c, r: 1 },
  // ---- paper, pictures, light
  paper: { t: 'paper', c: 0xffffff, r: 1 }, picture: { c: 0xffffff, r: 0.5, k: 'picture' }, screen: { c: 0xffffff, r: 0.12, k: 'picture' }, desk_screen: { c: 0xffffff, r: 0.18, k: 'picture' }, screen_dark: { c: 0x0b0c0e, r: 0.08, cc: 1, k: 'coat' }, dial: { c: 0x9fd0e6, r: 0.4, m: 0.5, k: 'lit' },
  glow: { c: 0xffd9a0, r: 0.5, m: 1, k: 'lit' }, lamp: { c: 0xffe9c8, r: 0.4, m: 0.8, k: 'lit' }, shade: { t: 'cloth_linen', c: 0xf0dfc0, r: 1, m: 0.17, k: 'lit' }, shade_in: { t: 'cloth_linen', c: 0xffe7bf, r: 1, m: 0.45, k: 'lit' }, ember: { t: 'ironcast', c: 0xff5a1c, r: 1, m: 0.5, k: 'lit' }, flame: { c: 0xffa040, r: 1, k: 'flame' }, tail_light: { c: 0xb80f1b, r: 0.12, cc: 1, k: 'coat' }, amber: { c: 0xe07a12, r: 0.12, cc: 1, k: 'coat' },
  // ---- glass and water
  glass: { c: 0xcfe3e0, r: 0.03, m: 0.08, k: 'glass' }, glass_smoked: { c: 0x33302c, r: 0.05, m: 0.55, k: 'glass' }, glass_dark: { c: 0x11181d, r: 0.03, m: 0.72, k: 'glass' }, glass_frost: { c: 0xe6efee, r: 0.45, m: 0.55, k: 'glass' }, glass_edge: { c: 0x5fa394, r: 0.1, m: 0.75, k: 'glass' }, lens: { c: 0xeef3f6, r: 0.05, m: 0.22, k: 'glass' }, bottle: { c: 0x3c5f3f, r: 0.08, m: 0.6, k: 'glass' }, water: { c: 0x9cc4cc, r: 0.02, m: 0.35, k: 'glass' }, mirror: { c: 0xe8edee, r: 0.02, m: 1, k: 'mirror' }, solar: { c: 0x0c1430, r: 0.1, m: 0.3, cc: 1, k: 'coat' },
  // ---- cars
  car_white: car(0xf0f0ee, 0), car_silver: car(0xaeb3b8, 0.75), car_red: car(0xa81420, 0.25), car_blue: car(0x1d4b86, 0.45), car_black: car(0x101215, 0.4), car_green: car(0x27473a, 0.4), car_grey: car(0x55595e, 0.6), car_orange: car(0xd2571b, 0.3), car_yellow: car(0xe9b213, 0.1),
};
export const PLAIN: Finish = { c: 0x9a9a96, r: 0.7 };
