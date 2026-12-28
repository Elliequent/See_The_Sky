import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NO_DISTANCE, encode } from '../src/catalogue.ts';
import type { Catalogue, StarName } from '../src/catalogue.ts';
import { GENITIVE } from './constellations.ts';
import { RAW_DIR, SOURCES } from './fetch-data.ts';

const OUT_DIR = join(import.meta.dirname, '../public/data');
const NAKED_EYE = 6.5;
const MAX_ERROR = 0.2;
const UNKNOWN_DISTANCE = 100_000; // HYG's marker

const GREEK: Record<string, string> = {
  Alp: 'Alpha', Bet: 'Beta', Gam: 'Gamma', Del: 'Delta', Eps: 'Epsilon', Zet: 'Zeta', Eta: 'Eta', The: 'Theta',
  Iot: 'Iota', Kap: 'Kappa', Lam: 'Lambda', Mu: 'Mu', Nu: 'Nu', Xi: 'Xi', Omi: 'Omicron', Pi: 'Pi',
  Rho: 'Rho', Sig: 'Sigma', Tau: 'Tau', Ups: 'Upsilon', Phi: 'Phi', Chi: 'Chi', Psi: 'Psi', Ome: 'Omega',
};

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      out.push(cell);
      cell = '';
    } else cell += ch;
  }
  out.push(cell);
  return out;
}

/** Fractional distance error by HIP number. */
function readErrors(tsv: string): Map<number, number> {
  const errors = new Map<number, number>();
  for (const line of tsv.split(/\r?\n/)) {
    if (!/^ *\d+\t/.test(line)) continue;
    const [hip, plx, ePlx] = line.split('\t').map(Number);
    errors.set(hip, plx > 0 ? ePlx / plx : Infinity);
  }
  return errors;
}

function nameStar(get: (column: string) => string): StarName {
  if (get('id') === '0') return { name: 'Sol', aliases: ['Sun', 'Earth'] };
  const bayer = get('bayer').replace(/^[A-Z][a-z]+/, (g) => GREEK[g] ?? g);
  const con = get('con');
  // "Alpha-1 Centauri" is also known simply as "Alpha Centauri".
  const inConstellation = [bayer, bayer.replace(/-\d+$/, ''), get('flam')]
    .filter((n) => n && con)
    .flatMap((n) => [`${n} ${GENITIVE[con] ?? con}`, `${n} ${con}`]);
  const all = [...new Set([
    get('proper'),
    ...inConstellation,
    get('hip') && `HIP ${get('hip')}`,
    get('gl'),
    get('hd') && `HD ${get('hd')}`,
  ])].filter((n) => n !== '');
  const [name = `HYG ${get('id')}`, ...aliases] = all;
  return { name, aliases };
}

export function buildCatalogue(hygCsv: string, hip2Tsv: string): Catalogue {
  const errors = readErrors(hip2Tsv);
  const [heading, ...lines] = hygCsv.trimEnd().split(/\r?\n/);
  const column = new Map(splitCsv(heading).map((name, i) => [name, i]));

  const stars: { pos: number[]; absMag: number; ci: number; error: number; flags: number; name: StarName }[] = [];
  for (const line of lines) {
    const cells = splitCsv(line);
    const get = (name: string) => (cells[column.get(name)!] ?? '').trim();
    const num = (name: string) => (get(name) === '' ? NaN : Number(get(name)));
    const isSun = get('id') === '0';
    const mag = num('mag');
    const noDistance = num('dist') >= UNKNOWN_DISTANCE;
    const error = isSun ? 0 : get('hip') ? (errors.get(num('hip')) ?? Infinity) : NaN;
    let pos = isSun ? [0, 0, 0] : [num('x'), num('y'), num('z')];
    // Checked before anything is dropped, because comparisons with NaN are always false.
    if (![mag, ...pos].every(Number.isFinite)) throw new Error(`HYG: damaged row for star ${get('id')}`);
    if (mag > NAKED_EYE && (noDistance || error > MAX_ERROR)) continue;

    if (noDistance) pos = pos.map((v) => v / Math.hypot(...pos));
    stars.push({
      pos,
      absMag: noDistance ? mag : num('absmag'),
      ci: num('ci'),
      error,
      flags: noDistance ? NO_DISTANCE : 0,
      name: nameStar(get),
    });
  }

  return {
    count: stars.length,
    x: Float64Array.from(stars, (s) => s.pos[0]),
    y: Float64Array.from(stars, (s) => s.pos[1]),
    z: Float64Array.from(stars, (s) => s.pos[2]),
    absMag: Float32Array.from(stars, (s) => s.absMag),
    colourIndex: Float32Array.from(stars, (s) => s.ci),
    distError: Float32Array.from(stars, (s) => s.error),
    flags: Uint8Array.from(stars, (s) => s.flags),
    names: stars.map((s) => s.name),
  };
}

function requireCount(what: string, found: number, expected: number) {
  console.log(`${what}: ${found}`);
  if (found !== expected) throw new Error(`Expected ${expected} for "${what}" but found ${found}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [hyg, hip2] = await Promise.all(SOURCES.map(async ({ file, validate }) => {
    const text = await readFile(join(RAW_DIR, file), 'utf8');
    validate(text);
    return text;
  }));
  const c = buildCatalogue(hyg, hip2);
  let noDistance = 0;
  let visible = 0;
  for (let i = 1; i < c.count; i++) {
    const unknown = (c.flags[i] & NO_DISTANCE) !== 0;
    if (unknown) noDistance++;
    const mag = unknown ? c.absMag[i] : c.absMag[i] + 5 * Math.log10(Math.hypot(c.x[i], c.y[i], c.z[i]) / 10);
    if (mag <= NAKED_EYE + 0.002) visible++; // HYG rounds its magnitudes
  }
  console.log(`Stars kept: ${c.count}`);
  requireCount('Visible from Earth but distance unknown', noDistance, 206);
  requireCount('Visible from Earth', visible, 8920);
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(join(OUT_DIR, 'stars.bin'), new Uint8Array(encode(c)));
  await writeFile(join(OUT_DIR, 'names.json'), JSON.stringify(c.names));
}
