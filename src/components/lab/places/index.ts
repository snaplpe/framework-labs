// The places one can take the lab to. Each is fetched only when it is chosen.
import type { PlaceKind } from './stage';
export interface PlaceCard { id: string; name: string; line: string }
export const PLACES: PlaceCard[] = [{ id: 'hill', name: 'The hill', line: 'Open grassland above old farmland' }];
export async function loadPlace(id: string): Promise<PlaceKind> {
  switch (id) {
    case 'hill': return (await import('./hill')).default;
    default: throw new Error(`no place called ${id}`);
  }
}
