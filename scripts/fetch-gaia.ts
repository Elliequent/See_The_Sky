import { mkdir, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { RAW_DIR } from './fetch-data.ts';

export const GAIA_DIR = join(RAW_DIR, 'gaia');
export const BRIGHT_FILE = join(RAW_DIR, 'gaia-bright.csv');
/** Highest random_index in Gaia DR4. */
export const LAST_INDEX = 2_000_033_275;

const ARCHIVE = 'https://gea.esac.esa.int/tap-server/tap/async';
const COLUMNS = 'source_id,ra,dec,parallax,parallax_error,phot_g_mean_mag,bp_rp';
const SLICE = 3_500_000;
/** The archive shortens longer answers to this many rows without saying so. */
const ROW_CAP = 50_000;
/** Share of all Gaia sources that pass the selection, measured on real slices. */
const DENSITY = 0.01134;
const AT_ONCE = 4;
const RETRY_SECONDS = [30, 60, 120];

type Range = [from: number, to: number];

export function sliceQuery(from: number, to: number): string {
  const absMag = 'phot_g_mean_mag + 5*LOG10(parallax/100)';
  return `SELECT ${COLUMNS.replaceAll(',', ', ')} FROM gaiadr4.gaia_source
WHERE random_index >= ${from} AND random_index < ${to} AND parallax_over_error > 5 AND (
(parallax >= 0.952 AND ${absMag} < 7) OR
(parallax >= 10 AND parallax_over_error > 20 AND ${absMag} < 13) OR
(parallax >= 0.2 AND ${absMag} < 1))`;
}

/** Returns the number of stars. Give the slice size to check that number is believable. */
export function validateSlice(csv: string, size?: number): number {
  if (!csv.startsWith(`${COLUMNS}\n`)) throw new Error('This is not star data (the archive may be overloaded)');
  if (!csv.endsWith('\n')) throw new Error('The file is cut off');
  const rows = csv.slice(COLUMNS.length + 1, -1).split('\n');
  if (!rows.every((r) => /^\d+(,-?[\d.]+(e-?\d+)?){5},(-?[\d.]+(e-?\d+)?)?$/i.test(r))) throw new Error('The file has a damaged row');
  if (rows.length >= ROW_CAP) throw new Error('The answer reached the row cap, so stars may be missing');
  if (size) {
    const expected = Math.round(size * DENSITY);
    if (Math.abs(rows.length - expected) > expected * 0.05 + 100) {
      throw new Error(`Found ${rows.length} stars, expected about ${expected}`);
    }
  }
  return rows.length;
}

function rangesOf(files: string[]): Range[] {
  return files
    .map((f) => /^(\d+)-(\d+)\.csv\.gz$/.exec(f))
    .filter((m) => m !== null)
    .map((m): Range => [Number(m[1]), Number(m[2])])
    .sort((a, b) => a[0] - b[0]);
}

export function isComplete(files: string[]): boolean {
  let next = 0;
  for (const [from, to] of rangesOf(files)) {
    if (from !== next) return false;
    next = to;
  }
  return next === LAST_INDEX + 1;
}

/** What is still missing. Each pass halves the pieces, because the archive cancels some large requests every time. */
export function slicesToFetch(files: string[], pass = 0): Range[] {
  const size = SLICE / 2 ** pass;
  const missing: Range[] = [];
  const fill = (from: number, to: number) => {
    for (let a = from; a < to; a += size) missing.push([a, Math.min(a + size, to)]);
  };
  let next = 0;
  for (const [from, to] of rangesOf(files)) {
    if (from > next) fill(next, from);
    next = Math.max(next, to);
  }
  fill(next, LAST_INDEX + 1);
  return missing;
}

/** Runs one queued job on the archive and returns its answer. */
export async function runJob(query: string): Promise<string> {
  const signal = () => AbortSignal.timeout(60_000);
  const created = await fetch(ARCHIVE, {
    method: 'POST',
    redirect: 'manual',
    signal: signal(),
    body: new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', FORMAT: 'csv', PHASE: 'RUN', QUERY: query }),
  });
  const job = created.headers.get('location');
  if (!job) throw new Error(`The archive did not accept the job (${created.status})`);
  try {
    const deadline = Date.now() + 20 * 60_000;
    for (;;) {
      await sleep(5000);
      const phase = (await (await fetch(`${job}/phase`, { signal: signal() })).text()).trim();
      if (phase === 'COMPLETED') break;
      if (phase === 'ERROR' || phase === 'ABORTED') {
        const page = await (await fetch(`${job}/error`, { signal: signal() })).text().catch(() => '');
        const reason = page.replace(/<style[\s\S]*?<\/style>|<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(-200);
        throw new Error(`The archive reported ${phase}. ${reason}`);
      }
      if (Date.now() > deadline) throw new Error('The archive took too long');
    }
    const result = await fetch(`${job}/results/result`, { signal: AbortSignal.timeout(180_000) });
    if (!result.ok) throw new Error(`The archive answered ${result.status}`);
    return await result.text();
  } finally {
    // Tidy up on the shared server. Not worth failing over.
    await fetch(job, { method: 'DELETE', redirect: 'manual', signal: signal() }).catch(() => {});
  }
}

export async function save(path: string, data: string | Uint8Array) {
  await writeFile(`${path}.part`, data);
  await rename(`${path}.part`, path);
}

async function fetchSlice([from, to]: Range): Promise<void> {
  const csv = await runJob(sliceQuery(from, to));
  try {
    validateSlice(csv, to - from);
  } catch (error) {
    if (!(error instanceof Error && /cap/.test(error.message))) throw error;
    const middle = Math.floor((from + to) / 2);
    await fetchSlice([from, middle]);
    await fetchSlice([middle, to]);
    return;
  }
  await save(join(GAIA_DIR, `${from}-${to}.csv.gz`), await promisify(gzip)(csv));
}

export async function withRetries(work: () => Promise<void>, name: string): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    try {
      await work();
      return true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (attempt === RETRY_SECONDS.length) {
        console.log(`${name}: gave up for now. ${reason}`);
        return false;
      }
      console.log(`${name}: ${reason}. Trying again in ${RETRY_SECONDS[attempt]} seconds`);
      await sleep(RETRY_SECONDS[attempt] * 1000);
    }
  }
}

async function main(limit: number) {
  await mkdir(GAIA_DIR, { recursive: true });
  if (!(await stat(BRIGHT_FILE).catch(() => null))) {
    await withRetries(async () => {
      const csv = await runJob('SELECT source_id, ra, dec, parallax, parallax_error FROM gaiadr4.bright_source_astrometry');
      if (!csv.startsWith('source_id,ra,dec,parallax,parallax_error\n') || !csv.endsWith('\n')) throw new Error('Bright stars: not star data');
      await save(BRIGHT_FILE, csv);
      console.log(`Bright stars: ${csv.trimEnd().split('\n').length - 1}`);
    }, 'Bright stars');
  }
  // Slices that fail are tried again on the next pass, in smaller pieces.
  for (let pass = 0; pass < 6; pass++) {
    const queue = slicesToFetch(await readdir(GAIA_DIR), pass).slice(0, limit);
    if (!queue.length) break;
    const total = queue.length;
    let done = 0;
    const started = Date.now();
    console.log(`${total} slices to download`);
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let range = queue.shift(); range; range = queue.shift()) {
        const r = range;
        if (!(await withRetries(() => fetchSlice(r), `Slice ${r[0]}`))) continue;
        done++;
        if (done % 10 === 0 || done === total) {
          const minutes = (Date.now() - started) / 60_000;
          console.log(`${done} of ${total} slices, about ${Math.round((minutes / done) * (total - done))} minutes left`);
        }
      }
    }));
    if (limit < Infinity) return;
  }
  if (!isComplete(await readdir(GAIA_DIR)) || !(await stat(BRIGHT_FILE).catch(() => null))) {
    console.error('Some of the Gaia data is still missing. Run this again to continue.');
    process.exitCode = 1;
  } else console.log('Gaia download complete');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main(process.argv[2] ? Number(process.argv[2]) : Infinity);
}
