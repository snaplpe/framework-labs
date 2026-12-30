// Run in CI, on a throwaway checkout, before `FL_DESKTOP=1 next build`.
// The app carries only the pages that run entirely in the browser (the 3D Lab and the download page), as plain
// files. Everything that needs the server (sign-in, accounts, API routes) stays on the website and is cut out here.
import { readdirSync, rmSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = join(root, 'src', 'app');
const keep = new Set(['create', 'download']);

for (const name of readdirSync(app)) {
  const p = join(app, name);
  if (statSync(p).isDirectory()) {
    if (!keep.has(name)) rmSync(p, { recursive: true, force: true });
  } else if (/^(page|route)\.tsx?$/.test(name)) {
    rmSync(p); // the sign-in home page
  }
}
for (const f of ['src/middleware.ts', 'middleware.ts']) if (existsSync(join(root, f))) rmSync(join(root, f));

// (in the app nothing is rendered per request: there is no server)
for (const f of [join(app, 'create', 'page.tsx'), join(app, 'layout.tsx')]) writeFileSync(f, readFileSync(f, 'utf8').replace(/export const dynamic = 'force-dynamic';\n?/, ''));
console.log('site trimmed to:', readdirSync(app).join(', '));
