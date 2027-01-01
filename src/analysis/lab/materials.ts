// Shear modulus G for the lab's materials. The lab's catalogue carries Young's modulus E only; twisting and shear deformation
// need G as well.
//
// For a material that is the same in every direction (metals, concrete, masonry, glass, plastics) G follows from E and Poisson's
// ratio ν: G = E / 2(1 + ν). Wood and fibre composites are far softer in shear than that: for those the ratio E/G is taken from
// the product standards.

/** Poisson's ratio, for materials that are the same in every direction. */
const NU: Record<string, number> = {
  steel: 0.3, s355: 0.3, galv: 0.3, stainless: 0.3, rebar: 0.3, railsteel: 0.3,      // EN 1993-1-1 3.2.6
  castiron: 0.26, aluminium: 0.33, alu6063: 0.33,                                     // aluminium: EN 1999-1-1 3.2.5 gives 0.3; 0.33 is the handbook value for 6xxx alloys
  brass: 0.34, copper: 0.34, lead: 0.44,
  concrete: 0.2, precast: 0.2, rc: 0.2,                                               // EN 1992-1-1 3.1.3 (uncracked)
  brick: 0.2, clay: 0.2, sandstone: 0.25, granite: 0.25, ceramic: 0.22, fibrecem: 0.2, gypsum: 0.25,
  glass: 0.22, float: 0.22,                                                           // soda-lime glass, EN 572-1: 0.2; 0.22 in most handbooks
  pvc: 0.38, acrylic: 0.37, polycarb: 0.37, wpc: 0.35,
  studwall: 0.3,                                                                      // a made-up stand-in material for a whole stud wall: no better figure exists
  foam: 0.3, xps: 0.3, rubber: 0.49, cloth: 0.3, leather: 0.3, paper: 0.3, leaf: 0.3, soil: 0.3,
};
/** E / G, for wood and fibre composites. */
const E_OVER_G: Record<string, number> = {
  timber: 16, oak: 16,                               // EN 338: Gmean = E0,mean / 16
  glulam: 17.7,                                      // EN 14080, GL24h: 11 500 / 650
  lvl: 23,                                           // EN 14374 products, edgewise: about 13 800 / 600
  clt: 16, clt_render: 16, clt_brick: 16, clt_clad: 16, clt_tiles: 16,       // the boards are C24
  bamboo: 20,
  plywood: 15, softply: 15,                          // EN 12369-2, panel shear
  osb: 4.6,                                          // EN 12369-1, OSB/3: 4930 / 1080
  mdf: 3.75, chipboard: 3.0, hardboard: 2.3,         // EN 12369-1, panel shear
  gfrp: 7.7,                                         // pultruded profile: about 23 / 3 GPa
  cfrp: 22,                                          // mostly lengthwise fibre: about 110 / 5 GPa
};

/** G for the lab material `key` with Young's modulus E. `decided`: false if the material is not in the tables above and ν = 0.3 was assumed. */
export function shearModulus(key: string, E: number): { G: number; decided: boolean } {
  if (key in E_OVER_G) return { G: E / E_OVER_G[key], decided: true };
  if (key in NU) return { G: E / (2 * (1 + NU[key])), decided: true };
  return { G: E / 2.6, decided: false };
}

/** Poisson's ratio for a plate of the lab material `key`. Wood and fibre composites, which have no single value, are given 0.2. */
export function poisson(key: string): number {
  return key in NU ? NU[key] : key in E_OVER_G ? 0.2 : 0.3;
}
