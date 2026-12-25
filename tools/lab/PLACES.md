# Places (the "Location" tab): design, conventions, state

The user's words: a new tab "Location" in the lab; the hill in it "way way way more detailed and realistic"; plus other places on Earth, one a realistic
ocean with realistic sand, waves and interactive things; "add more stuff that would be cool"; best possible quality, take the time needed. No Moon.
Seven in all. **Five of them are a surprise: never name, describe or show them to the user (chat, progress page, task list, commit titles) until all is live.**
Work goes on branch `lab-places`; `main` is merged only when everything is finished.

| id | place | default hour | hero view is towards |
| --- | --- | --- | --- |
| hill | summer hill, rolling farmland, big trees, wildflowers | 17.2 | +x -z |
| beach | tropical beach, lagoon, reef surf | 16.3 (sun sets over the sea) | +x -z |
| alps | snowy valley under big peaks, spruces, falling snow | 15.5 | +x -z |
| canyon | red rock desert, buttes, dust, starry nights | 17.6 | +x -z |
| lake | autumn lake at the foot of hills, maples, mist, mirror water, jetty | 7.6 | +x -z |
| garden | Japanese garden in cherry blossom, koi pond, raked gravel, Fuji | 9.5 | +x -z |
| fire | Iceland: black sand, lava, geyser, waterfall, aurora | 21.5 | +x -z |

## Fixed facts
- Metres, y up. Physics ground y = 0. House at [-10.6, 0, -0.6], 9.6 m wide, porch faces +z. The opening camera stands front left (azimuth -35 deg) and looks
  towards +x -z, so the best of every place lies that way.
- The pad |x| <= 17, |z| <= 11 is exactly flat at y = 0 for the physics; it blends into the land over the next 12 m or so. What is soft (snow 0.18, sand 0.03,
  leaves 0.04, grass) lies ON TOP of y = 0, so things sink into it without the physics changing. Nothing of it lies under what stands on the ground or indoors.
- Outside the pad the ground body gets a heightfield collider from the same height function.
- Light units: a white wall in full sun is about 0.8; sun at the top of the air E0 = 4; exposure 0.8 at noon, opened by `air` towards evening and night.
- Everything drawn by our own shaders ends with `#include <tonemapping_fragment>` and `#include <colorspace_fragment>` (they do nothing in the HDR path but make the plain
  path, used while the fire burns, come out right).

## Files (src/components/lab/places/)
- `index.ts` the catalogue (id, name, line, picture, controls) used by the tab; `stage.ts` goes from place to place and is the only thing `view.ts` talks to.
- `kit/air.ts` physical atmosphere (Hillaire 2020 tables), sun and moon path, stars, volumetric clouds drawn bit by bit into a sky strip, environment map, exposure,
  haze (post pass), night. `kit/glsl.ts` shared shader code: light, shadow, sky light (SH), noise, splatting.
- `kit/land.ts` ground: height maps, ring mesh, splatted scanned materials in texture arrays, far land in the backdrop scene, collider.
- `kit/trace.ts` map of marks: underside of everything pressed into the soft layer, kept as a height map; pointer strokes; healing.
- `kit/grass.ts`, `kit/plants.ts` (trees, shrubs, rocks: levels of detail and impostors), `kit/sea.ts`, `kit/pond.ts`, `kit/motes.ts` (snow, petals, leaves, dust), `kit/life.ts`, `kit/sound.ts`.
- One file per place.
- Assets: `public/places/<id>/…`, made by `tools/lab/places/*.py|*.c` from CC0 scans (Poly Haven, ambientCG) that lie in `/home/claude/assets` (outside the repo).

## Drawing order in a place
1. backdrop scene (sky, far land, far sea; near 100 m, far 60 km; hazes itself) into the MSAA target, then depth is cleared
2. main scene, opaque; before the first see-through thing (`renderOrder -10` water) the target is resolved so that water can look through itself
3. crevices, then haze by depth, dust and tornado volumes, glare, print

## State
(see the end of the file; newest first)
