import { mkdir, open, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { dimming, encodeDust } from '../src/dust.ts';
import type { Dust } from '../src/dust.ts';
import type { Vec3 } from '../src/observer.ts';
import { RAW_DIR } from './fetch-data.ts';
import { nestPixel } from './healpix.ts';

// Edenhofer et al. (2024), mean map. Layout read from the file's own headers.
const URL = 'https://zenodo.org/api/records/10658339/files/mean_and_std_healpix.fits/content';
const NSIDE = 256;
const PIXELS = 12 * NSIDE ** 2;
const SHELLS = 516;
const SHELL_BYTES = PIXELS * 4;
const MAP_START = 5760;
const DISTANCES_START = 3_246_402_240 + 2880;

const CHUNK = 32; // shells in each downloaded piece
const DUST_RAW = join(RAW_DIR, 'dust');
/** The whole file, if someone downloaded it by hand. */
const WHOLE = join(RAW_DIR, 'mean_and_std_healpix.fits');
const WHOLE_BYTES = 3_252_715_200;
/** Zenodo's robots.txt asks automatic downloads to wait this long between requests. */
const PAUSE = 10_000;
const OUT = join(import.meta.dirname, '../public/data/dust.bin');

const SIZE: Vec3 = [250, 250, 80];
const CELL = 10;
const SAMPLES = 2; // along each axis of a cell
/** The map's unit (Zhang, Green and Rix 2023) to magnitudes of dimming in V. */
const TO_V = 2.8;

let refused = false;

async function fetchPart(name: string, start: number, bytes: number) {
  const path = join(DUST_RAW, name);
  if ((await stat(path).catch(() => null))?.size === bytes) return;
  const whole = (await stat(WHOLE).catch(() => null))?.size;
  if (whole !== undefined) {
    if (whole !== WHOLE_BYTES) throw new Error(`${WHOLE} is not complete. Download it again, or delete it.`);
    const file = await open(WHOLE);
    const { buffer } = await file.read(new Uint8Array(bytes), 0, bytes, start).finally(() => file.close());
    await writeFile(path, buffer);
    return;
  }
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(URL, { headers: { range: `bytes=${start}-${start + bytes - 1}` }, signal: AbortSignal.timeout(600_000) });
      if (r.status === 403 || r.status === 429) {
        await r.body?.cancel();
        refused = true;
        throw new Error(`Zenodo is refusing automatic downloads for now (${r.status}). Try again later, or download\n${URL}\nin a browser and save it as ${WHOLE}`);
      }
      if (r.status !== 206) throw new Error(`the server answered ${r.status}`);
      const data = new Uint8Array(await r.arrayBuffer());
      if (data.length !== bytes) throw new Error('the download was cut short');
      await writeFile(`${path}.part`, data);
      await rename(`${path}.part`, path);
      console.log(`Dust: ${name}`);
      await new Promise((r) => setTimeout(r, PAUSE));
      return;
    } catch (error) {
      if (refused) throw error;
      if (attempt === 5) throw new Error(`Dust ${name}: ${error instanceof Error ? error.message : error}`);
      await new Promise((r) => setTimeout(r, attempt * 20_000));
    }
  }
}

const chunkSize = (k: number) => Math.min(CHUNK, SHELLS - k * CHUNK);

async function download() {
  await mkdir(DUST_RAW, { recursive: true });
  const jobs = [() => fetchPart('distances.bin', DISTANCES_START, SHELLS * 4)];
  for (let k = 0; k * CHUNK < SHELLS; k++) {
    jobs.push(() => fetchPart(`shells-${k}.bin`, MAP_START + k * CHUNK * SHELL_BYTES, chunkSize(k) * SHELL_BYTES));
  }
  for (const job of jobs) await job();
}

/** Reads the FITS files' big-endian numbers. */
async function readFloats(name: string): Promise<Float32Array> {
  const bytes = await readFile(join(DUST_RAW, name));
  bytes.swap32();
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer);
}

async function build(): Promise<Dust> {
  const distances = await readFloats('distances.bin');
  if (!distances.every((r, i) => r > (distances[i - 1] ?? 0)) || distances.at(-1)! > 1300) throw new Error('Dust: the distances make no sense');
  const [nx, ny, nz] = SIZE;
  const density = new Float32Array(nx * ny * nz);

  // Which shell and pixel each sample falls in, grouped by downloaded piece so that only one is in memory.
  const growth = Math.log(distances[SHELLS - 1] / distances[0]) / (SHELLS - 1);
  const nearest = (r: number) => {
    let i = Math.round(Math.log(r / distances[0]) / growth);
    i = Math.min(SHELLS - 1, Math.max(0, i));
    while (i < SHELLS - 1 && Math.abs(distances[i + 1] - r) < Math.abs(distances[i] - r)) i++;
    while (i > 0 && Math.abs(distances[i - 1] - r) < Math.abs(distances[i] - r)) i--;
    return i;
  };
  const n = SAMPLES;
  const offset = (cells: number, i: number, s: number) => (i + (s + 0.5) / n - cells / 2) * CELL;
  for (let k = 0; k * CHUNK < SHELLS; k++) {
    const shells = await readFloats(`shells-${k}.bin`);
    const first = k * CHUNK;
    const last = first + chunkSize(k) - 1;
    const lo = first === 0 ? distances[0] : (distances[first - 1] + distances[first]) / 2;
    const hi = last === SHELLS - 1 ? distances[last] : (distances[last] + distances[last + 1]) / 2;
    for (let iz = 0; iz < nz * n; iz++) {
      const z = offset(nz, Math.floor(iz / n), iz % n);
      if (Math.abs(z) >= hi) continue;
      for (let iy = 0; iy < ny * n; iy++) {
        const y = offset(ny, Math.floor(iy / n), iy % n);
        if (y * y + z * z >= hi * hi) continue;
        for (let ix = 0; ix < nx * n; ix++) {
          const x = offset(nx, Math.floor(ix / n), ix % n);
          const r2 = x * x + y * y + z * z;
          if (r2 < lo * lo || r2 >= hi * hi) continue;
          const r = Math.sqrt(r2);
          const shell = Math.min(last, Math.max(first, nearest(r))) - first;
          const v = shells[shell * PIXELS + nestPixel(NSIDE, Math.atan2(y, x), Math.asin(z / r))];
          density[(Math.floor(iz / n) * ny + Math.floor(iy / n)) * nx + Math.floor(ix / n)] += (v * TO_V) / n ** 3;
        }
      }
    }
  }
  const scale = density.reduce((m, v) => Math.max(m, v), 0);
  if (!(scale > 0 && scale < 10)) throw new Error('Dust: the map makes no sense');
  return { size: SIZE, cell: CELL, scale, values: Uint8Array.from(density, (v) => Math.round(255 * Math.sqrt(Math.max(0, v) / scale))) };
}

/** Compares the grid with what is known of the real sky. */
function check(d: Dust) {
  const G: Vec3[] = [[-0.0548755604, 0.4941094279, -0.867666149], [-0.8734370902, -0.44482963, -0.1980763734], [-0.4838350155, 0.7469822445, 0.4559837762]];
  const towards = (lon: number, lat: number, r: number): Vec3 => {
    const [l, b] = [(lon * Math.PI) / 180, (lat * Math.PI) / 180];
    const g = [Math.cos(b) * Math.cos(l), Math.cos(b) * Math.sin(l), Math.sin(b)];
    return G.map((row) => r * (row[0] * g[0] + row[1] * g[1] + row[2] * g[2])) as Vec3;
  };
  const taurus = dimming(d, [0, 0, 0], towards(172, -15, 400));
  const pole = dimming(d, [0, 0, 0], towards(0, 90, 400));
  console.log(`Dimming at 400 parsecs: Taurus cloud ${taurus.toFixed(2)}, galactic pole ${pole.toFixed(2)} magnitudes`);
  if (taurus < 3 * pole || pole > 0.3 || pole <= 0) throw new Error('Dust: the grid does not match the real sky');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await download();
  const dust = await build();
  check(dust);
  await mkdir(join(OUT, '..'), { recursive: true });
  await writeFile(OUT, gzipSync(new Uint8Array(encodeDust(dust))));
  console.log(`Dust grid written: ${((dust.values.length + 24) / 1e6).toFixed(1)} MB`);
}
