/** Fetches what Hubble recorded around places in Triangulum and Andromeda. Run by: npm run data:galaxies */
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { MAG_LIMIT } from '../src/sky.ts';
import { RAW_DIR } from './fetch-data.ts';
import { save } from './fetch-gaia.ts';
import { rowsOf, tableOf } from './fits.ts';
import type { AwayPlace, GalaxyShape } from './galaxies.ts';
import { towards } from './galaxy-maths.ts';

const ARCHIVE = 'https://archive.stsci.edu/hlsps';
/** Where each survey keeps its files, and what it calls the columns. Both are licensed CC BY 4.0. */
const SURVEYS = {
  m33: {
    // Williams and others (2021), doi:10.17909/t9-ksyp-na40
    url: (part: string) => `${ARCHIVE}/phatter/hlsp_phatter_hst_wfc3-uvis-acs-wfc-wfc3-ir_m33-${part}_f275w-f336w-f475w-f814w-f110w-f160w_v1_phot.fits`,
    columns: ['RA', 'DEC', 'F475W_VEGA', 'F814W_VEGA', 'F475W_ST_FLAG', 'F814W_ST_FLAG'],
  },
  m31: {
    // Chen and others (2025), doi:10.17909/aa43-mt38
    url: (part: string) => `${ARCHIVE}/phast/hlsp_phast_hst_acs-wfc3_m31-south-${part}_multi_v1.0_cat.fits`,
    columns: ['ra', 'dec', 'f475w_vega', 'f814w_vega', 'f475w_st', 'f814w_st'],
  },
};
type Surveyed = keyof typeof SURVEYS;
export const hasSurvey = (id: GalaxyShape['id']): id is Surveyed => id in SURVEYS;

/** Brighter than this (V), stars are taken from Gaia, because Hubble's pictures only cover part of each galaxy. */
export const GAIA_TO = 20.3;
/** Stars fainter than this can't be seen from anywhere but next door. */
const DEEPEST = 27.5;
const STRETCH = 8_000_000;
/** Parsecs from the middle of one of Hubble's fields to its corner. */
const FIELD = 700;

/** Ordinary stars in B-V and V-I: Pecaut and Mamajek (2013). */
const LOCUS = [[-0.32, -0.38], [-0.2, -0.23], [-0.1, -0.11], [0, 0], [0.15, 0.18], [0.29, 0.34], [0.44, 0.52], [0.65, 0.7], [0.82, 0.87], [1.15, 1.17], [1.4, 1.75], [1.52, 2.5], [1.7, 3.4]];
/** F475W less B: Sirianni and others (2005), Table 18. */
const toB = (bv: number) => 0.022 - 0.389 * bv - 0.032 * bv ** 2;
/** F475W-F814W for each colour. F814W is within 0.01 of I. */
const HUBBLE_LOCUS = LOCUS.map(([bv, vi]) => [bv + vi + toB(bv), bv]);

/** Everyday brightness (V) and colour (B-V) from Hubble's. */
export function hubbleToV(f475w: number, f814w: number): { v: number; bv: number } {
  const colour = f475w - f814w;
  const k = Math.max(1, Math.min(HUBBLE_LOCUS.length - 1, HUBBLE_LOCUS.findIndex(([x]) => x >= colour) + (colour > HUBBLE_LOCUS.at(-1)![0] ? HUBBLE_LOCUS.length : 0)));
  const [[x0, y0], [x1, y1]] = [HUBBLE_LOCUS[k - 1], HUBBLE_LOCUS[k]];
  const bv = Math.max(-0.35, Math.min(2, y0 + ((colour - x0) / (x1 - x0)) * (y1 - y0)));
  return { v: f475w - toB(bv) - bv, bv };
}

/** The first few stars of a stretch: how bright, and how many parsecs from the place. */
export interface Probe {
  mag: number;
  away: number;
}

/**
 * Which stretches of a file to read. A file is one field after another, each running from its brightest stars to its
 * faintest, so where the brightness jumps back up a new field has begun somewhere in the stretch before.
 */
export function chunksToRead(probes: Probe[], limit: (away: number) => number): number[] {
  return probes.flatMap(({ mag, away }, i) => {
    const next = probes[i + 1];
    const begins = next !== undefined && next.mag < mag - 0.3 && limit(next.away) > 0;
    return mag <= limit(away) || begins ? [i] : [];
  });
}

/** The archive answers at once or not at all, so this gives up on silence quickly, and asks again patiently. */
async function bytes(url: string, from: number, to: number): Promise<Buffer> {
  for (let attempt = 0; ; attempt++) {
    try {
      const silent = new AbortController();
      const waiting = setTimeout(() => silent.abort(new Error('The Hubble archive did not answer')), 3000);
      const response = await fetch(url, {
        headers: { range: `bytes=${from}-${to}` }, signal: AbortSignal.any([silent.signal, AbortSignal.timeout(5000 + Math.ceil((to - from) / 100))]),
      }).finally(() => clearTimeout(waiting));
      if (response.status !== 206) throw new Error(`The Hubble archive answered ${response.status}`);
      const data = Buffer.from(await response.arrayBuffer());
      if (data.length !== to - from + 1) throw new Error('The answer is cut off');
      return data;
    } catch (error) {
      if (attempt >= 200 || error instanceof RangeError) throw error;
      if (attempt % 25 === 24) console.log(`Still asking after ${attempt + 1} tries: ${error instanceof Error ? error.message : error}`);
      await new Promise((r) => setTimeout(r, Math.min(5000, 500 * (attempt + 1))));
    }
  }
}

const folder = (p: AwayPlace) => join(RAW_DIR, 'galaxies', p.id);
/** Arcseconds around a place that Hubble's stars have to fill. */
const FILLED = 60;

/**
 * Stops a sky with a hole beside you from being made: every eighth of the circle around the place needs stars, near and
 * far. It can't see further out, where Hubble's own pictures end: around Triangulum's places that is about 450 parsecs away
 * on one side, and the app says so.
 */
export function checkCovered(stars: { ra: number; dec: number }[], p: Pick<AwayPlace, 'id' | 'ra' | 'dec'>): void {
  const counts = new Uint32Array(16);
  for (const s of stars) {
    const [x, y] = [(s.ra - p.ra) * Math.cos((p.dec * Math.PI) / 180) * 3600, (s.dec - p.dec) * 3600];
    const far = Math.hypot(x, y);
    if (far < FILLED) counts[Math.min(7, Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * 8)) + (far < FILLED / 2 ? 0 : 8)]++;
  }
  if (counts.some((n) => n < 5)) throw new Error(`${p.id}: Hubble's stars leave a hole around the place`);
}
const HEADER = 'ra,dec,f475w,f814w\n';

export async function fetchHubble(g: GalaxyShape, p: AwayPlace): Promise<void> {
  if (!hasSurvey(g.id)) return;
  const { url, columns } = SURVEYS[g.id];
  await mkdir(folder(p), { recursive: true });
  const middle = towards(p.ra, p.dec);
  const nearness = 5 * Math.log10(g.distance / 10) + g.dimming;
  /** The faintest F475W that matters at a distance, or 0 if Gaia sees everything that does. */
  const limit = (away: number) => {
    const v = MAG_LIMIT + 5 - 5 * Math.log10(Math.max(100, away)) + nearness;
    // Red stars are up to a magnitude fainter through this filter than in V.
    return v < GAIA_TO ? 0 : Math.min(DEEPEST, v + 1);
  };
  for (const part of p.hubble!) {
    const have = new Set(await readdir(folder(p)));
    if (have.has(`${part}.done`)) continue;
    const from = url(part);
    const table = tableOf(await bytes(from, 0, 11 * 2880 - 1));
    const rows = Math.floor(STRETCH / table.width);
    const stretches = Math.ceil(table.rows / rows);
    const read = async (row: number, count: number) => rowsOf(table, await bytes(from, table.start + row * table.width, table.start + Math.min(table.rows, row + count) * table.width - 1), columns);
    const distance = (ra: number, dec: number) => {
      const d = towards(ra, dec);
      return Math.hypot(d[0] - middle[0], d[1] - middle[1], d[2] - middle[2]) * g.distance;
    };
    const keep = async (i: number, all: number[][]) => {
      const stars = all.filter((r) => r[4] && r[5] && r[2] < DEEPEST && r[3] < 90);
      await save(join(folder(p), `${part}-${i}.csv.gz`), await promisify(gzip)(HEADER + stars.map((r) => `${r[0].toFixed(7)},${r[1].toFixed(7)},${r[2].toFixed(3)},${r[3].toFixed(3)}\n`).join('')));
    };
    const probes: Probe[] = [];
    await inTurn(stretches, 4, async (i) => {
      const some = await read(i * rows, 40);
      const mags = some.map((r) => r[2]).filter((m) => m < 90).sort((a, b) => a - b);
      const at = (k: number) => some.map((r) => r[k]).sort((a, b) => a - b)[some.length >> 1];
      probes[i] = { mag: mags.length ? mags[mags.length >> 1] : 0, away: Math.max(0, distance(at(0), at(1)) - FIELD) };
    });
    const wanted = chunksToRead(probes, limit);
    console.log(`${p.id}/${part}: ${wanted.length} of ${stretches} stretches wanted, ${Math.round((wanted.length * STRETCH) / 1e6)} MB`);
    await inTurn(wanted.length, 3, async (k) => {
      const i = wanted[k];
      if (have.has(`${part}-${i}.csv.gz`)) return;
      await keep(i, await read(i * rows, rows));
    });
    await save(join(folder(p), `${part}.done`), JSON.stringify(wanted));
    console.log(`${p.id}/${part}: done`);
  }
}

async function inTurn(count: number, together: number, work: (i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: together }, async () => {
    while (next < count) await work(next++);
  }));
}

/** Everything fetched around a place: position, V, and B-V. */
export async function hubbleAround(p: AwayPlace): Promise<{ ra: number; dec: number; v: number; bv: number }[]> {
  const files = await readdir(folder(p));
  for (const part of p.hubble!) if (!files.includes(`${part}.done`)) throw new Error(`${p.id}: ${part} has not been fetched. Run npm run data:galaxies`);
  const all = await Promise.all(files.filter((f) => p.hubble!.some((part) => f.startsWith(`${part}-`))).sort().map(async (f) => {
    const csv = (await promisify(gunzip)(await readFile(join(folder(p), f)))).toString();
    return csv.split('\n').slice(1, -1).map((line) => {
      const [ra, dec, f475w, f814w] = line.split(',').map(Number);
      return { ra, dec, ...hubbleToV(f475w, f814w) };
    });
  }));
  const stars = all.flat();
  checkCovered(stars, p);
  return stars;
}
