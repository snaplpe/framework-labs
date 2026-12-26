// Puts the finished website build into desktop/site, the folder the installer carries.
// Run from the desktop folder after `FL_DESKTOP=1 next build` in the project root.
import { cpSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const out = resolve(here, 'site');
const standalone = resolve(root, '.next', 'standalone');

if (!existsSync(resolve(standalone, 'server.js'))) {
  throw new Error('No standalone build found. Run: FL_DESKTOP=1 npx next build');
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(standalone, out, { recursive: true });
cpSync(resolve(root, '.next', 'static'), resolve(out, '.next', 'static'), { recursive: true });
cpSync(resolve(root, 'public'), resolve(out, 'public'), { recursive: true });
console.log('site folder ready:', out);
