// The places one can take the lab to. Each is fetched only when it is chosen.
import type { PlaceKind } from './stage';
export interface PlaceCard { id: string; name: string; line: string; tries: string[] }      // tries: what there is to do there
export const PLACES: PlaceCard[] = [
  { id: 'hill', name: 'The hill', line: 'Open grassland above old farmland', tries: ['Move the pointer through the grass and it parts.', 'Drag the time of day into the evening.'] },
  { id: 'beach', name: 'The ocean', line: 'A quiet bay with palms, surf and a reef', tries: ['Touch the ground and draw in the wet sand. The next waves smooth it over.', 'Splash the water, or chase a crab.', 'Turn the waves up to heavy.'] },
  { id: 'alps', name: 'The mountains', line: 'Deep snow above an alpine valley', tries: ['Touch the ground and draw in the snow.', 'Turn the snowfall up and your tracks fill in.'] },
  { id: 'canyon', name: 'The red desert', line: 'Buttes, sage and a stone arch', tries: ['Touch the ground and draw in the sand.', 'Send a dust devil across the sand.'] },
  { id: 'lake', name: 'The lake', line: 'Autumn woods round a still lake', tries: ['Draw your hand through the water, or through the leaves.', 'Skip a stone, or call the geese.'] },
  { id: 'garden', name: 'The garden', line: 'Cherry blossom, raked gravel and a tea house', tries: ['Touch the ground and rake the gravel.', 'Click the pond and the carp come to feed.'] },
  { id: 'fire', name: 'Iceland', line: 'A volcano, a geyser and northern lights', tries: ['Set off the geyser.', 'Turn the volcano up to raging.', 'Drag the time of day to see it by daylight.'] },
];
export async function loadPlace(id: string): Promise<PlaceKind> {
  switch (id) {
    case 'hill': return (await import('./hill')).default;
    case 'beach': return (await import('./beach')).default;
    case 'alps': return (await import('./alps')).default;
    case 'canyon': return (await import('./canyon')).default;
    case 'lake': return (await import('./lake')).default;
    case 'garden': return (await import('./garden')).default;
    case 'fire': return (await import('./fire')).default;
    default: throw new Error(`no place called ${id}`);
  }
}
