import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { RAW_DIR } from './fetch-data.ts';
import { runJob, save, withRetries } from './fetch-gaia.ts';
import { GALAXIES, PLACES } from './galaxies.ts';
import type { AwayPlace, GalaxyShape } from './galaxies.ts';
import { normalise } from '../src/observer.ts';
import type { Vec3 } from '../src/observer.ts';
import { across, towards } from './galaxy-maths.ts';
import { nestPixel } from './healpix.ts';
import { gaiaToBV, gaiaToV } from './merge-gaia.ts';
import { GAIA_TO, fetchHubble, hasSurvey, hubbleAround } from './fetch-hubble.ts';
import { reachOf } from './star-mix.ts';

const GALAXY_DIR = join(RAW_DIR, 'galaxies');
const DEG = Math.PI / 180;
const COLUMNS = 'source_id,ra,dec,parallax,parallax_error,pmra,pmdec,pmra_error,pmdec_error,phot_g_mean_mag,bp_rp';
/** The archive shortens longer answers to this many rows without saying so. */
const ROW_CAP = 50_000;
/** Parsecs. Beyond this there is little of a Magellanic Cloud left. */
const WIDEST = 5200;
/** Parsecs. Enough stars to judge where the survey runs out. */
const NARROWEST = 100;

/** A star some survey recorded in another galaxy. */
export interface Recorded {
  ra: number;
  dec: number;
  /** True brightness if it were at the galaxy's middle distance. */
  absMag: number;
  colourIndex: number;
  id: string;
}

export interface GaiaRow {
  id: string;
  ra: number;
  dec: number;
  parallax: number;
  parallaxError: number;
  east: number;
  north: number;
  eastError: number;
  northError: number;
  g: number;
  colour: number;
}

/** One request: stars between two brightnesses, in a circle (radius in degrees). */
export interface Circle {
  name: string;
  from: number;
  to: number;
  radius: number;
}

/** Stars brighter than this are fetched for the whole galaxy at once. Fainter ones, only around each place. */
const BRIGHT = 17;
const TILE_LEVEL = 5;

const nearness = (g: GalaxyShape) => 5 * Math.log10(g.distance / 10) + g.dimming;

/** Faint stars are only seen from close by, so the fainter they are, the smaller the circle. */
export function circlesFor(g: GalaxyShape, p: AwayPlace): Circle[] {
  const edges = [BRIGHT, 17.5, 18, 18.5, 19, 19.5, 20, 20.5, 21, 23];
  return edges.slice(1).map((to, i) => {
    const from = edges[i];
    const reach = Math.min(WIDEST, Math.max(NARROWEST, reachOf(from - nearness(g))));
    return { name: `${p.id}/${from}-${to}`, from, to, radius: reach / g.distance / DEG };
  });
}

/** A tile of the sky. The archive files its stars by tile, so asking for one is quick. */
export interface Tile {
  level: number;
  pixel: number;
}

const inTile = ({ level, pixel }: Tile) => {
  const width = 2n ** BigInt(59 - 2 * level);
  return `source_id >= ${BigInt(pixel) * width} AND source_id < ${BigInt(pixel + 1) * width}`;
};

/** The tiles that cover a circle on the sky (radius in radians). */
function tilesOver(middle: Vec3, radius: number, level: number): Tile[] {
  const found = new Set<number>();
  // Points much closer together than a tile is wide.
  for (let r = 0; r <= radius * 1.001; r += radius / 40) {
    for (let turn = 0; turn < 360; turn += 3) {
      const away = across(middle, turn);
      const d = middle.map((v, i) => v * Math.cos(r) + away[i] * Math.sin(r));
      found.add(nestPixel(2 ** level, (Math.atan2(d[1], d[0]) + 2 * Math.PI) % (2 * Math.PI), Math.asin(d[2])));
    }
  }
  return [...found].sort((a, b) => a - b).map((pixel) => ({ level, pixel }));
}

/** The tiles that cover a whole galaxy. */
export const tilesFor = (g: GalaxyShape) => tilesOver(towards(g.ra, g.dec), WIDEST / g.distance, TILE_LEVEL);

/** Naming the tiles as well as the circle lets the archive go straight to them, instead of running out of time. */
export function whereFor(p: { ra: number; dec: number }, c: Circle): string {
  // Tiles about half as wide as the circle's radius: 58.6 degrees at level 0, halving each time.
  const level = Math.max(TILE_LEVEL, Math.min(11, Math.round(Math.log2((2 * 58.6) / c.radius))));
  return `(${tilesOver(towards(p.ra, p.dec), c.radius * DEG, level).map((t) => `(${inTile(t)})`).join(' OR ')})
AND 1 = CONTAINS(POINT(ra, dec), CIRCLE(${p.ra}, ${p.dec}, ${c.radius.toFixed(6)}))
AND phot_g_mean_mag >= ${c.from} AND phot_g_mean_mag < ${c.to}`;
}

const LIGHT_COLUMNS = 'cell,stars,x,y,z,g_flux,bp_flux,rp_flux';
/** Cells of the light map are a quarter of a degree wide. */
export const CELL_LEVEL = 8;

/** The light of one small patch of a galaxy. */
export interface Cell {
  cell: number;
  /** Towards its middle: a unit vector. */
  dir: Vec3;
  /** Magnitude and colour (B-V) of all its stars together, as seen from Earth. */
  v: number;
  colourIndex: number;
}

/** Leaves out most stars of our own galaxy. belongs() then looks at each one's own errors. */
function queryFor(g: GalaxyShape, where: string, what = COLUMNS.replaceAll(',', ', ')): string {
  const [east, north] = g.motion;
  return `SELECT ${what} FROM gaiadr4.gaia_source
WHERE ${where}
AND (pmra IS NULL OR (parallax < 5 * parallax_error
AND ABS(pmra - ${east}) < ${g.turning} + 3 * pmra_error AND ABS(pmdec - ${north}) < ${g.turning} + 3 * pmdec_error))`;
}

export function checkRows(csv: string, cap = ROW_CAP, columns = COLUMNS): void {
  if (!csv.startsWith(`${columns}\n`)) throw new Error('This is not star data (the archive may be overloaded)');
  if (!csv.endsWith('\n')) throw new Error('The file is cut off');
  const rows = csv.split('\n').slice(1, -1);
  const width = columns.split(',').length;
  if (!rows.every((r) => /^\d+,[\d.e,+-]*$/i.test(r) && r.split(',').length === width)) throw new Error('The file has a damaged row');
  if (rows.length >= cap) throw new Error('The answer reached the row cap, so stars may be missing');
}

export function readRows(csv: string): GaiaRow[] {
  return csv.split('\n').slice(1, -1).map((line) => {
    const [id, ...rest] = line.split(',');
    const [ra, dec, parallax, parallaxError, east, north, eastError, northError, g, colour] = rest.map((v) => (v === '' ? NaN : Number(v)));
    return { id, ra, dec, parallax, parallaxError, east, north, eastError, northError, g, colour };
  });
}

/** Whether a star is in the galaxy, not in front of it. */
export function belongs(r: GaiaRow, g: GalaxyShape): boolean {
  // Gaia measures the motion of nearly every bright star. Faint ones in a crowd often have none.
  if (Number.isNaN(r.east)) return r.g > 18;
  return r.parallax < 5 * r.parallaxError
    && Math.abs(r.east - g.motion[0]) < g.turning + 3 * r.eastError
    && Math.abs(r.north - g.motion[1]) < g.turning + 3 * r.northError;
}

const fileOf = (name: string) => join(GALAXY_DIR, `${name}.csv.gz`);
const tileName = (g: GalaxyShape, t: Tile) => `${g.id}/${t.level}-${t.pixel}`;
const open = async (name: string) => readRows((await promisify(gunzip)(await readFile(fileOf(name)))).toString());

/** One request for all the bright stars near a place in Triangulum or Andromeda. */
const brightAround = (g: GalaxyShape, p: AwayPlace): Circle => ({ name: `${p.id}/gaia`, from: 5, to: GAIA_TO + 0.5, radius: WIDEST / g.distance / DEG });

/**
 * Every star recorded around a place that could be seen from there. In Triangulum and Andromeda, motion alone is enough
 * to tell members: an empty patch of sky nearby has 200 times fewer stars that pass (23 against 4,518 near Triangulum).
 */
export async function recordedAround(p: AwayPlace): Promise<Recorded[]> {
  const g = GALAXIES.find(({ id }) => id === p.galaxy)!;
  if (hasSurvey(g.id)) {
    const bright = (await open(brightAround(g, p).name)).filter((r) => belongs(r, g))
      .map((r) => ({ ra: r.ra, dec: r.dec, v: gaiaToV(r.g, r.colour), bv: gaiaToBV(r.colour), id: r.id })).filter((r) => r.v < GAIA_TO);
    // Hubble's stars have no numbers of their own. Theirs here are too small to be Gaia's.
    const faint = (await hubbleAround(p)).flatMap((r, i) => (r.v < GAIA_TO ? [] : [{ ...r, id: String(i + 1) }]));
    return [...bright, ...faint].map((r) => ({ ra: r.ra, dec: r.dec, absMag: r.v - nearness(g), colourIndex: r.bv, id: r.id }));
  }
  const names = [...tilesFor(g).map((t) => tileName(g, t)), ...circlesFor(g, p).map((c) => c.name)];
  const rows = (await Promise.all(names.map(open))).flat();
  return rows.filter((r) => belongs(r, g))
    .map((r) => ({ ra: r.ra, dec: r.dec, absMag: gaiaToV(r.g, r.colour) - nearness(g), colourIndex: gaiaToBV(r.colour), id: r.id }));
}

/** A tile with too many stars for one answer is asked for in quarters. */
async function fetchTile(g: GalaxyShape, t: Tile): Promise<string> {
  const csv = await runJob(queryFor(g, `${inTile(t)} AND phot_g_mean_mag < ${BRIGHT}`));
  try {
    checkRows(csv);
    return csv;
  } catch (error) {
    if (!(error instanceof Error && /cap/.test(error.message)) || t.level > 9) throw error;
    const parts: string[] = [];
    for (let k = 0; k < 4; k++) parts.push(await fetchTile(g, { level: t.level + 1, pixel: 4 * t.pixel + k }));
    return parts[0] + parts.slice(1).map((x) => x.slice(x.indexOf('\n') + 1)).join('');
  }
}

const lightName = (g: GalaxyShape, t: Tile) => `${g.id}/light-${t.level}-${t.pixel}`;

/** All the starlight Gaia recorded in a tile, added up in cells. */
async function fetchLight(g: GalaxyShape, t: Tile): Promise<string> {
  const cell = `source_id / ${2n ** BigInt(59 - 2 * CELL_LEVEL)}`;
  const what = `${cell} AS cell, COUNT(*) AS stars, AVG(COS(RADIANS(ra)) * COS(RADIANS(dec))) AS x, AVG(SIN(RADIANS(ra)) * COS(RADIANS(dec))) AS y,
AVG(SIN(RADIANS(dec))) AS z, SUM(phot_g_mean_flux) AS g_flux, SUM(phot_bp_mean_flux) AS bp_flux, SUM(phot_rp_mean_flux) AS rp_flux`;
  const csv = await runJob(`${queryFor(g, inTile(t), what)}\nGROUP BY cell`);
  checkRows(csv, ROW_CAP, LIGHT_COLUMNS);
  return csv;
}

export async function lightOf(g: GalaxyShape): Promise<Cell[]> {
  const files = await Promise.all(tilesFor(g).map(async (t) => (await promisify(gunzip)(await readFile(fileOf(lightName(g, t))))).toString()));
  return files.flatMap((csv) => csv.split('\n').slice(1, -1).map((line) => {
    const [cell, , x, y, z, flux, blue, red] = line.split(',').map(Number);
    // Gaia's published zero points.
    const colour = blue > 0 && red > 0 ? 25.3385 - 2.5 * Math.log10(blue) - (24.7479 - 2.5 * Math.log10(red)) : NaN;
    return { cell, dir: normalise([x, y, z]), v: gaiaToV(25.6874 - 2.5 * Math.log10(flux), colour), colourIndex: gaiaToBV(colour) };
  }));
}

async function main(only: string[]) {
  const places = PLACES.filter((p) => !only.length || only.includes(p.id));
  const galaxies = GALAXIES.filter((g) => places.some((p) => p.galaxy === g.id));
  const queue = [
    ...galaxies.filter((g) => !hasSurvey(g.id)).flatMap((g) => tilesFor(g).flatMap((t) => [
      { name: tileName(g, t), work: () => fetchTile(g, t) }, { name: lightName(g, t), work: () => fetchLight(g, t) },
    ])),
    ...places.flatMap((p) => {
      const g = GALAXIES.find(({ id }) => id === p.galaxy)!;
      return (hasSurvey(g.id) ? [brightAround(g, p)] : circlesFor(g, p)).map((c) => ({
        name: c.name,
        work: async () => {
          const csv = await runJob(queryFor(g, whereFor(p, c)));
          checkRows(csv);
          return csv;
        },
      }));
    }),
  ];
  const total = queue.length;
  let failed = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const { name, work } = job;
      if (await stat(fileOf(name)).catch(() => null)) continue;
      await mkdir(dirname(fileOf(name)), { recursive: true });
      const done = await withRetries(async () => {
        const csv = await work();
        await save(fileOf(name), await promisify(gzip)(csv));
        console.log(`${name}: ${csv.split('\n').length - 2} stars. ${queue.length} of ${total} left`);
      }, name);
      if (!done) failed++;
    }
  }));
  if (failed) {
    console.error(`${failed} requests failed. Run this again to continue.`);
    process.exitCode = 1;
    return;
  }
  await Promise.all(places.map((p) => fetchHubble(GALAXIES.find(({ id }) => id === p.galaxy)!, p)));
  console.log('Galaxy download complete');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv.slice(2));
