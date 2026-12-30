import { NO_DISTANCE } from '../src/catalogue.ts';
import type { Catalogue, StarName } from '../src/catalogue.ts';
import { GENITIVE } from './constellations.ts';
import type { SkyPosition } from './merge-gaia.ts';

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

function skyPosition(num: (column: string) => number): SkyPosition {
  const dec = num('dec');
  const moved = (column: string) => ((num(column) || 0) * YEARS_TO_GAIA) / 3_600_000; // milliarcseconds a year to degrees
  const ra = num('ra') * 15 + moved('pmra') / Math.max(1e-6, Math.cos((dec * Math.PI) / 180));
  return { ra: (ra + 360) % 360, dec: dec + moved('pmdec'), mag: num('mag'), group: num('comp_primary') };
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

/** HYG gives positions for the year 2000, Gaia for mid-2017. */
const YEARS_TO_GAIA = 17.5;

/** The named stars, and where each appears in Gaia's year. */
export function buildCatalogue(hygCsv: string, hip2Tsv: string): Catalogue & { sky: SkyPosition[] } {
  const errors = readErrors(hip2Tsv);
  const [heading, ...lines] = hygCsv.trimEnd().split(/\r?\n/);
  const column = new Map(splitCsv(heading).map((name, i) => [name, i]));

  const stars: { pos: number[]; absMag: number; ci: number; error: number; flags: number; name: StarName; sky: SkyPosition }[] = [];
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
      sky: skyPosition(num),
    });
  }

  return {
    id: 'named',
    count: stars.length,
    x: Float64Array.from(stars, (s) => s.pos[0]),
    y: Float64Array.from(stars, (s) => s.pos[1]),
    z: Float64Array.from(stars, (s) => s.pos[2]),
    absMag: Float32Array.from(stars, (s) => s.absMag),
    colourIndex: Float32Array.from(stars, (s) => s.ci),
    distError: Float32Array.from(stars, (s) => s.error),
    flags: Uint8Array.from(stars, (s) => s.flags),
    names: stars.map((s) => s.name),
    sky: stars.map((s) => s.sky),
  };
}
