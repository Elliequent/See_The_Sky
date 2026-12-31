/**
 * Packs the prepared data into one file, to attach to a GitHub release. Run with: npm run data:pack
 * The same data always gives the same file, and nothing about this computer goes in it.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { tarEntry } from './tar.ts';

const root = join(import.meta.dirname, '..');
const DATA = join(root, 'public/data');
const NAME = 'see-the-sky-data.tar.gz';

const files = (await readdir(DATA, { recursive: true, withFileTypes: true }))
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name).slice(DATA.length + 1).replaceAll('\\', '/'))
  .sort();
if (!files.includes('stars.bin') || !files.includes('away/index.json')) throw new Error('Prepare the data first: npm run data');

const parts = [tarEntry('data/licences.txt', await readFile(join(root, 'public/licences.txt')))];
for (const f of files) parts.push(tarEntry(`data/${f}`, await readFile(join(DATA, f))));
parts.push(Buffer.alloc(1024));
const packed = gzipSync(Buffer.concat(parts), { level: 6 });

await mkdir(join(root, 'release'), { recursive: true });
await writeFile(join(root, 'release', NAME), packed);
await writeFile(join(root, 'data.sha256'), `${createHash('sha256').update(packed).digest('hex')}  ${NAME}\n`);
console.log(`release/${NAME}: ${files.length} files, ${Math.round(packed.length / 1e6)} MB`);
