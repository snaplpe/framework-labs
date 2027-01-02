// Writes the lab's standard cross-laminated panels, as the converter lays them up, for calculix_strips.py.
//   node tools/analysis/crosscheck/calculix_layups.ts layups.json
import { writeFileSync } from 'node:fs';
import { LAYUPS, crossLaminated } from '../../../src/analysis/lab/timber.ts';

writeFileSync(process.argv[2], JSON.stringify(Object.fromEntries(LAYUPS.map(([t]) => [t, { layers: crossLaminated(t, 11e9, 11e9 / 16) }]))));
