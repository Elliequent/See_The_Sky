import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RAW_DIR = join(import.meta.dirname, '../data/raw');

const HYG_MIN_ROWS = 119_000;
const HIP2_MIN_ROWS = 117_000;

function requireRows(found: number, minimum: number, name: string) {
  if (found < minimum) throw new Error(`${name}: download is incomplete (${found} rows, expected at least ${minimum})`);
}

export function validateHyg(text: string): void {
  const heading = text.slice(0, text.indexOf('\n'));
  if (!/"?id"?,"?hip"?,/.test(heading) || !heading.includes('absmag')) {
    throw new Error('HYG: this is not a star catalogue (the server may have sent an error page)');
  }
  requireRows(text.trimEnd().split('\n').length - 1, HYG_MIN_ROWS, 'HYG');
}

export function validateHip2(text: string): void {
  if (!/^HIP\tPlx\te_Plx/m.test(text)) {
    throw new Error('Hipparcos: this is not a star catalogue (the server may have sent an error page)');
  }
  requireRows(text.match(/^ *\d+\t/gm)?.length ?? 0, HIP2_MIN_ROWS, 'Hipparcos');
}

export const SOURCES = [
  {
    file: 'hyg_v41.csv',
    url: 'https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv',
    validate: validateHyg,
  },
  {
    file: 'hip2.tsv',
    url: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=I/311/hip2&-out=HIP&-out=Plx&-out=e_Plx&-out.max=unlimited',
    validate: validateHip2,
  },
];

async function fetchOne({ file, url, validate }: (typeof SOURCES)[number]) {
  const path = join(RAW_DIR, file);
  try {
    validate(await readFile(path, 'utf8'));
    console.log(`${file}: already downloaded`);
    return;
  } catch {
    // Missing or damaged: download it again.
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok) throw new Error(`${file}: the server answered ${response.status}`);
  const text = await response.text();
  validate(text);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.part`, text);
  await rename(`${path}.part`, path);
  console.log(`${file}: downloaded`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const results = await Promise.allSettled(SOURCES.map(fetchOne));
  for (const r of results) {
    if (r.status === 'rejected') {
      console.error(r.reason instanceof Error ? r.reason.message : r.reason);
      process.exitCode = 1;
    }
  }
}
