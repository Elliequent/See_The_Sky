import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RAW_DIR = join(import.meta.dirname, '../data/raw');

// Both catalogues are finished, published versions, so their sizes are fixed.
const HYG_ROWS = 119_626;
const HIP2_ROWS = 117_955;

function requireWhole(found: number, expected: number, ending: boolean, name: string) {
  if (found !== expected || !ending) {
    throw new Error(`${name}: download is incomplete (${found} of ${expected} rows${ending ? '' : ', cut off at the end'})`);
  }
}

export function validateHyg(text: string): void {
  const heading = text.slice(0, text.indexOf('\n'));
  if (!/"?id"?,"?hip"?,/.test(heading) || !heading.includes('absmag')) {
    throw new Error('HYG: this is not a star catalogue (the server may have sent an error page)');
  }
  requireWhole(text.trimEnd().split('\n').length - 1, HYG_ROWS, text.endsWith('\n'), 'HYG');
}

export function validateHip2(text: string): void {
  if (!/^HIP\tPlx\te_Plx/m.test(text)) {
    throw new Error('Hipparcos: this is not a star catalogue (the server may have sent an error page)');
  }
  // VizieR ends a complete table with a blank line.
  requireWhole(text.match(/^ *\d+\t/gm)?.length ?? 0, HIP2_ROWS, /\n\r?\n$/.test(text), 'Hipparcos');
}

const OPEN_NGC = 'https://github.com/mattiaverga/OpenNGC/raw/refs/heads/master/database_files/';
/** This list is still being improved, so only its smallest believable size is known. */
const validateOpenNgc = (rows: number) => (text: string): void => {
  if (!text.startsWith('Name;Type;RA;Dec;Const;MajAx;MinAx;PosAng;B-Mag;V-Mag;')) {
    throw new Error('OpenNGC: this is not a list of nebulae (the server may have sent an error page)');
  }
  const found = text.trimEnd().split('\n').length - 1;
  if (found < rows) throw new Error(`OpenNGC: download is incomplete (${found} rows)`);
};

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

export const OBJECT_SOURCES = [
  { file: 'openngc.csv', url: `${OPEN_NGC}NGC.csv`, validate: validateOpenNgc(13_000) },
  { file: 'openngc-addendum.csv', url: `${OPEN_NGC}addendum.csv`, validate: validateOpenNgc(50) },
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
  const results = await Promise.allSettled([...SOURCES, ...OBJECT_SOURCES].map(fetchOne));
  for (const r of results) {
    if (r.status === 'rejected') {
      console.error(r.reason instanceof Error ? r.reason.message : r.reason);
      process.exitCode = 1;
    }
  }
}
