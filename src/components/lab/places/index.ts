// The places one can take the lab to. Each is fetched only when it is chosen.
import type { PlaceKind } from './stage';
export interface PlaceCard { id: string; name: string; line: string; tries: string[] }      // tries: what there is to do there
export const PLACES: PlaceCard[] = [{ id: 'hill', name: 'The hill', line: 'Open grassland above old farmland', tries: ['Move the pointer through the grass: it parts.'] },
  { id: 'beach', name: 'The beach', line: 'A quiet bay with palms, surf and a reef', tries: ['Draw in the sand.', 'Turn the waves up.'] },
  { id: 'alps', name: 'The mountains', line: 'Deep snow above an alpine valley', tries: ['Draw in the snow.', 'Turn the snowfall up.'] },
  { id: 'canyon', name: 'The red desert', line: 'Buttes, sage and a stone arch', tries: ['Draw in the sand.', 'Turn the wind up.'] },
  { id: 'lake', name: 'The lake', line: 'Autumn woods round a still lake', tries: ['Touch the water.', 'Whirl up the leaves.'] },
  { id: 'garden', name: 'The garden', line: 'Cherry blossom, a pond and a tea house', tries: ['Rake the gravel.', 'Feed the carp.'] },
  { id: 'fire', name: 'Iceland', line: 'A volcano, a geyser and northern lights', tries: ['Set off the geyser.', 'Draw in the black sand.'] }];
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
