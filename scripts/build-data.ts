import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { TIERS, encodeBlock, keyOf, tierOf } from '../src/blocks.ts';
import type { Tier } from '../src/blocks.ts';
import { NO_DISTANCE, encode } from '../src/catalogue.ts';
import type { Catalogue } from '../src/catalogue.ts';
import { decodeDust, dimming } from '../src/dust.ts';
import type { Dust } from '../src/dust.ts';
import { SUGGESTED } from '../src/explore.ts';
import type { Vec3 } from '../src/observer.ts';
import { MAG_LIMIT, REDDENING, apparentMag } from '../src/sky.ts';
import { buildCatalogue } from './build-catalogue.ts';
import { RAW_DIR, SOURCES } from './fetch-data.ts';
import { BRIGHT_FILE, GAIA_DIR, isComplete, validateSlice } from './fetch-gaia.ts';
import { applyMatches, believable, countedAlready, distancesOf, gaiaToBV, gaiaToV, matchStars } from './merge-gaia.ts';
import type { GaiaStars, SkyPosition } from './merge-gaia.ts';

const OUT_DIR = join(import.meta.dirname, '../public/data');
/** For trying the build while the download is still running. Skips the checks on totals. */
const PARTIAL = process.argv.includes('--partial');
const SUN: Vec3 = [0, 0, 0];

function requireThat(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}

/** Swaps a folder in. Windows can hold on to a folder for a moment, for example during a virus scan, so it tries again. */
async function replaceFolder(from: string, to: string) {
  const move = async (a: string, b: string) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await rename(a, b);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? '';
        if (attempt === 40 || !['EPERM', 'EBUSY', 'EACCES'].includes(code)) throw error;
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  };
  const old = `${to}-old`;
  const tidy = { recursive: true, force: true, maxRetries: 10, retryDelay: 300 };
  await rm(old, tidy);
  if (existsSync(to)) await move(to, old);
  await move(from, to);
  await rm(old, tidy);
}

async function readGaia(): Promise<GaiaStars> {
  const files = (await readdir(GAIA_DIR)).filter((f) => f.endsWith('.csv.gz'));
  requireThat(PARTIAL || isComplete(files), 'The Gaia download is not complete. Run npm run data:gaia to continue it.');
  const most = files.length * 50_000;
  const g: GaiaStars = {
    count: 0,
    ra: new Float64Array(most), dec: new Float64Array(most),
    dist: new Float32Array(most), error: new Float32Array(most), v: new Float32Array(most), bv: new Float32Array(most),
    id: new BigUint64Array(most),
  };
  // Read a few at a time, so the disk and the parser both stay busy.
  for (let at = 0; at < files.length; at += 16) {
    const texts = await Promise.all(files.slice(at, at + 16).map(async (f) => gunzipSync(await readFile(join(GAIA_DIR, f))).toString('latin1')));
    for (const text of texts) {
      validateSlice(text);
      const lines = text.split('\n');
      for (let k = 1; k < lines.length - 1; k++) {
        const [id, ra, dec, parallax, parallaxError, mag, colour] = lines[k].split(',');
        const bpRp = colour === '' ? NaN : Number(colour);
        const v = gaiaToV(Number(mag), bpRp);
        if (!believable(v, bpRp)) continue;
        const i = g.count++;
        g.id[i] = BigInt(id);
        g.ra[i] = Number(ra);
        g.dec[i] = Number(dec);
        g.dist[i] = 1000 / Number(parallax);
        g.error[i] = Number(parallaxError) / Number(parallax);
        g.v[i] = v;
        g.bv[i] = gaiaToBV(bpRp);
      }
    }
  }
  return g;
}

/** Gaia's separate list of very bright stars gives distances but no brightness, so match those on position alone. */
function brightDistances(csv: string, sky: SkyPosition[]): { match: Int32Array; stars: GaiaStars } {
  const rows = csv.trimEnd().split('\n').slice(1).map((l) => l.split(',').map(Number)).filter((r) => r[3] > 0 && r[4] / r[3] < 0.2);
  const stars: GaiaStars = {
    count: rows.length,
    ra: Float64Array.from(rows, (r) => r[1]), dec: Float64Array.from(rows, (r) => r[2]),
    dist: Float32Array.from(rows, (r) => 1000 / r[3]), error: Float32Array.from(rows, (r) => r[4] / r[3]),
    v: new Float32Array(rows.length), bv: new Float32Array(rows.length), id: new BigUint64Array(rows.length),
  };
  const match = new Int32Array(sky.length).fill(-1);
  rows.forEach((r, j) => {
    const i = sky.findIndex((s, k) => k > 0 && s.mag < 4 && Math.hypot((s.ra - r[1]) * Math.cos((r[2] * Math.PI) / 180), s.dec - r[2]) < 5 / 3600);
    if (i > 0) match[i] = j;
  });
  return { match, stars };
}

/** Catalogues give brightness as seen through dust. This recovers what the star is really like. */
function removeDust(c: Catalogue, dust: Dust) {
  for (let i = 1; i < c.count; i++) {
    if (c.flags[i] & NO_DISTANCE) continue;
    const lost = dimming(dust, SUN, [c.x[i], c.y[i], c.z[i]]);
    c.absMag[i] -= lost;
    c.colourIndex[i] -= lost / REDDENING;
  }
}

async function writeBlocks(g: GaiaStars, used: Set<number>, dust: Dust, dir: string) {
  const { count: n } = g;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const z = new Float32Array(n);
  const absMag = new Float32Array(n);
  const bv = new Float32Array(n);
  const members = new Map<string, number[]>();
  const fromEarth: number[] = [];
  for (let i = 0; i < n; i++) {
    if (used.has(i)) continue;
    const ra = (g.ra[i] * Math.PI) / 180;
    const dec = (g.dec[i] * Math.PI) / 180;
    const d = g.dist[i];
    x[i] = d * Math.cos(dec) * Math.cos(ra);
    y[i] = d * Math.cos(dec) * Math.sin(ra);
    z[i] = d * Math.sin(dec);
    const p: Vec3 = [x[i], y[i], z[i]];
    const lost = dimming(dust, SUN, p);
    absMag[i] = apparentMag(g.v[i], 100 / d) - lost; // 100/d turns the distance formula round
    bv[i] = g.bv[i] - lost / REDDENING;
    if (g.v[i] <= MAG_LIMIT) fromEarth.push(i);
    const tier = tierOf(absMag[i]);
    const path = `${tier}/${keyOf(tier, p)}`;
    const list = members.get(path);
    if (list) list.push(i);
    else members.set(path, [i]);
  }

  for (const tier of Object.keys(TIERS)) await mkdir(join(dir, tier), { recursive: true });
  let bytes = 0;
  let largest = 0;
  const jobs = [...members];
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const [path, rows] = job;
      const [tier, key] = path.split('/') as [Tier, string];
      const { cell } = TIERS[tier];
      const origin = (cell === Infinity ? [0, 0, 0] : key.split('_').map((k) => Number(k) * cell)) as Vec3;
      const pick = (from: Float32Array) => Float32Array.from(rows, (i) => from[i]);
      const data = encodeBlock({
        count: rows.length,
        x: Float64Array.from(rows, (i) => x[i]), y: Float64Array.from(rows, (i) => y[i]), z: Float64Array.from(rows, (i) => z[i]),
        absMag: pick(absMag), colourIndex: pick(bv), distError: pick(g.error),
      }, origin, cell);
      bytes += data.byteLength;
      if (tier !== 'bright') largest = Math.max(largest, data.byteLength);
      await writeFile(join(dir, `${path}.bin`), new Uint8Array(data));
      await writeFile(join(dir, `${path}.ids`), new Uint8Array(BigUint64Array.from(rows, (i) => g.id[i]).buffer));
    }
  }));
  await writeFile(join(dir, 'index.json'), JSON.stringify([...members.keys()].sort()));
  const inTier = (t: Tier) => [...members].filter(([p]) => p.startsWith(t)).reduce((s, [, r]) => s + r.length, 0);
  console.log(`Blocks: ${members.size}, ${(bytes / 1e6).toFixed(0)} MB, largest ${(largest / 1e6).toFixed(2)} MB. Stars: bright ${inTier('bright')}, mid ${inTier('mid')}, near ${inTier('near')}`);
  return fromEarth;
}

/** Looks for a star that slipped through as two: very close together, both easily seen, and not a known pair. */
function doubledStars(sky: SkyPosition[], g: GaiaStars, fromEarth: number[]): string[] {
  const out: string[] = [];
  for (const i of fromEarth) {
    if (g.v[i] > 6.5) continue;
    for (const s of sky) {
      if (s.mag > 6.5 || Math.abs(s.dec - g.dec[i]) > 5 / 3600) continue; // quick look before the exact one
      if (Math.hypot((s.ra - g.ra[i]) * Math.cos((s.dec * Math.PI) / 180), s.dec - g.dec[i]) < 5 / 3600) out.push(`${g.id[i]} (${g.v[i].toFixed(1)}) beside magnitude ${s.mag}`);
    }
  }
  return out;
}

const started = Date.now();
const step = (text: string) => console.log(`${((Date.now() - started) / 1000).toFixed(0)}s ${text}`);

const [hyg, hip2] = await Promise.all(SOURCES.map(async ({ file, validate }) => {
  const text = await readFile(join(RAW_DIR, file), 'utf8');
  validate(text);
  return text;
}));
const dustBytes = gunzipSync(await readFile(join(OUT_DIR, 'dust.bin')));
const dust = decodeDust(dustBytes.buffer.slice(dustBytes.byteOffset, dustBytes.byteOffset + dustBytes.length) as ArrayBuffer);
requireThat(PARTIAL || dust.values.some((v) => v > 0), 'The dust grid is empty. Run npm run data:dust.');
const { sky, ...named } = buildCatalogue(hyg, hip2);
const gaia = await readGaia();
step(`read ${gaia.count.toLocaleString('en')} Gaia stars`);

const oldDistances = distancesOf(named);
const bright = brightDistances(await readFile(BRIGHT_FILE, 'utf8'), sky);
applyMatches(named, sky, bright.match, bright.stars);
const match = matchStars(sky, oldDistances, gaia, named.distError);
applyMatches(named, sky, match, gaia);
const used = new Set([...match].filter((j) => j >= 0));
step(`${used.size.toLocaleString('en')} of ${named.count.toLocaleString('en')} named stars found in Gaia`);
const blended = countedAlready(sky, distancesOf(named), gaia, match);
for (const j of blended) used.add(j);
step(`${blended.size.toLocaleString('en')} close companions left out, because a named star's brightness includes them`);
removeDust(named, dust);

const staging = join(OUT_DIR, 'blocks-new');
await rm(staging, { recursive: true, force: true });
const fromEarth = await writeBlocks(gaia, used, dust, staging);
step('blocks written');

const total = named.count + gaia.count - used.size;
const seen = sky.filter((s, i) => i > 0 && s.mag <= MAG_LIMIT).length + fromEarth.length;
const doubled = doubledStars(sky, gaia, fromEarth);
// Every bright star this close has been known for a century, so one that only Gaia lists is a mistake.
const phantoms = [];
for (let j = 0; j < gaia.count; j++) if (!used.has(j) && gaia.v[j] < 7.5 && gaia.dist[j] < 10) phantoms.push(gaia.id[j]);
console.log(`Impossible neighbours: ${phantoms.length} ${phantoms.slice(0, 10).join(' ')}`);
const unknown = named.flags.reduce((s, f) => s + (f & NO_DISTANCE), 0);
console.log(`Total ${total.toLocaleString('en')} stars. From Earth: ${seen} visible (${fromEarth.length} only in Gaia), ${unknown} without a distance`);
console.log(`Possible doubles: ${doubled.length}${doubled.length ? `\n  ${doubled.slice(0, 10).join('\n  ')}` : ''}`);
for (const name of [...SUGGESTED, 'Alnilam']) requireThat(named.names.filter((n) => n.name === name).length === 1, `${name} should appear exactly once`);
if (!PARTIAL) {
  requireThat(total > 18e6 && total < 28e6, 'The total number of stars is not believable');
  requireThat(seen > 8700 && seen < 9300, 'The number of stars seen from Earth is not believable');
  requireThat(doubled.length === 0, 'Some stars appear twice');
  requireThat(phantoms.length === 0, 'Some stars are far closer to the Sun than any we know of');
}

await writeFile(join(OUT_DIR, 'stars.bin'), new Uint8Array(encode(named)));
await writeFile(join(OUT_DIR, 'names.bin'), gzipSync(JSON.stringify(named.names)));
await rm(join(OUT_DIR, 'names.json'), { force: true });
await replaceFolder(staging, join(OUT_DIR, 'blocks'));
step('done');
