// Run in CI. Makes what the app updates itself from (desktop/patch/src/lib.rs says how): the list of all files of this build, and
// a pack with the bytes of those that no pack on the release page has yet. Packs that are there are never touched, so somebody who
// is in the middle of an update is not disturbed, and what does not change is not fetched again.
//
//   node make-update.mjs files <site folder> <version> <last update.json or -> <out folder>   → <out>/site.json, <out>/site-<version>.pack
//   node make-update.mjs program <exe> <fingerprint of its source> <last update.json or -> <out folder>   → adds the program to it
//   node make-update.mjs letter <signature file> <out folder>   → <out>/update.json, once <out>/site.json is signed
//   node make-update.mjs source   → the fingerprint of what the program is made from
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url)), [what, ...a] = process.argv.slice(2), MOST = 12;
const walk = (d, at = '') => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name), `${at}${e.name}/`) : [`${at}${e.name}`])).sort();
const sha = (b) => createHash('sha256').update(b).digest('hex');
const last = (f) => { if (!f || f === '-' || !existsSync(f)) return null; try { const l = JSON.parse(JSON.parse(readFileSync(f, 'utf8')).body); return l.format === 1 ? l : null; } catch { return null; } };
function pack(file, name) {
  let fd = null, at = 0; return {
    put(b) { fd ??= openSync(file, 'w'); const h = sha(b), g = b.length > 200 ? gzipSync(b, { level: 9 }) : b, z = g.length < 0.95 * b.length ? 1 : 0, s = z ? g : b; let o = 0; while (o < s.length) o += writeSync(fd, s, o); const p = { h, n: b.length, p: name, o: at, l: s.length, z }; at += s.length; return p; },
    end() { if (fd !== null) closeSync(fd); return at; },
  };
}

if (what === 'files') {
  const [site, version, was, out] = a, old = last(was), known = new Map(); if (old) for (const f of Object.values(old.files)) known.set(f.h, f); mkdirSync(out, { recursive: true });
  const all = walk(site).map((k) => { const b = readFileSync(join(site, k)); return { k, h: sha(b), n: b.length }; });
  // More than a dozen packs, and the ones with the least left in them are not used any longer: what is still wanted of them goes into the new one.
  const use = new Map(); for (const f of all) { const p = known.get(f.h)?.p; if (p) use.set(p, (use.get(p) ?? 0) + known.get(f.h).l); }
  const drop = new Set([...use].sort((x, y) => x[1] - y[1]).slice(0, Math.max(0, use.size - (MOST - 1))).map(([p]) => p));
  const name = `site-${version}.pack`, P = pack(join(out, name), name), files = {}, made = new Map(); let news = 0;
  for (const f of all) { let p = made.get(f.h) ?? known.get(f.h); if (!p || drop.has(p.p)) { p = P.put(readFileSync(join(site, f.k))); news++; } made.set(f.h, p); files[f.k] = p; }
  const size = P.end(); writeFileSync(join(out, 'site.json'), JSON.stringify({ format: 1, version, notes: '', files }));
  console.log(`${all.length} files, ${news} of them new to the release page: ${(size / 1e6).toFixed(1)} MB${drop.size ? `; done with ${[...drop].join(', ')}` : ''}`);
} else if (what === 'program') {
  const [exe, src, was, out] = a, old = last(was), f = join(out, 'site.json'), l = JSON.parse(readFileSync(f, 'utf8'));
  // (made from the same source it is the same program, even if no two builds come out byte for byte alike)
  if (old?.app?.src === src) { l.app = old.app; console.log('the program has not changed'); } else { const name = `app-${l.version}.pack`, P = pack(join(out, name), name); l.app = { src, ...P.put(readFileSync(exe)) }; console.log(`the program is new: ${(P.end() / 1e6).toFixed(1)} MB`); }
  writeFileSync(f, JSON.stringify(l));
} else if (what === 'letter') {
  const [sig, out] = a, body = readFileSync(join(out, 'site.json'), 'utf8'), l = JSON.parse(body); writeFileSync(join(out, 'update.json'), JSON.stringify({ sig: readFileSync(sig, 'utf8').trim(), body }));
  writeFileSync(join(out, 'packs.txt'), [...new Set([...Object.values(l.files).map((f) => f.p), l.app?.p].filter(Boolean))].join('\n') + '\n');
} else if (what === 'source') {
  const h = createHash('sha256'); for (const d of ['src-tauri', 'patch']) for (const k of walk(resolve(here, d)).filter((k) => /^(src\/|Cargo\.|build\.rs|tauri\.conf\.json|app-icon|hooks)/.test(k))) { let b = readFileSync(resolve(here, d, k)); if (k === 'tauri.conf.json') b = Buffer.from(b.toString('utf8').replace(/"version": "[^"]*"/, '')); h.update(`${d}/${k}\n`).update(b); }
  console.log(h.digest('hex').slice(0, 24));
} else { console.error('files, program, letter or source?'); process.exit(1); }
