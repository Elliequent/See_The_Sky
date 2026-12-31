/** Prepares the sky of every place in another galaxy. Run with: npm run data:galaxies */
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { DataUtils } from 'three';
import { encodeAway, encodeGlow, simulatedShare } from '../src/away.ts';
import type { Away, AwaySet } from '../src/away.ts';
import { decodeBlock } from '../src/blocks.ts';
import { decode } from '../src/catalogue.ts';
import type { Dust } from '../src/dust.ts';
import { starAt } from '../src/explore.ts';
import type { Vec3 } from '../src/observer.ts';
import { computeSky } from '../src/sky.ts';
import { buildSky } from './away-sky.ts';
import { CELL_LEVEL, lightOf, recordedAround } from './fetch-galaxies.ts';
import type { Cell } from './fetch-galaxies.ts';
import { GALAXIES, PLACES } from './galaxies.ts';
import type { GalaxyShape } from './galaxies.ts';
import { cloudLamps, lampMap, portraitFrom } from './galaxy-glow.ts';
import { towards } from './galaxy-maths.ts';
import { nestPixel } from './healpix.ts';
import { magOf, mixNearSun } from './star-mix.ts';
import type { Mix } from './star-mix.ts';

const DATA = join(import.meta.dirname, '../public/data');
const OUT = join(DATA, 'away');
const MOST = 0.5;
const CLEAR: Dust = { size: [1, 1, 1], cell: 1, scale: 0, values: new Uint8Array(1) };

const opened = (b: Buffer): ArrayBuffer => {
  const raw = b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b;
  return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
};

async function ourMix(): Promise<Mix> {
  const names = JSON.parse(new TextDecoder().decode(opened(await readFile(join(DATA, 'names.bin')))));
  const named = decode(opened(await readFile(join(DATA, 'stars.bin'))), names);
  const blocks = await Promise.all(['bright', 'mid', 'near'].map(async (tier) => {
    const files = (await readdir(join(DATA, 'blocks', tier))).filter((f) => f.endsWith('.bin'));
    // Only what lies near the Sun is counted, and near blocks are small.
    const wanted = tier === 'near' ? files.filter((f) => f.split('.')[0].split('_').every((k) => Math.abs(Number(k) + 0.5) < 2)) : files;
    return Promise.all(wanted.map(async (f) => decodeBlock(opened(await readFile(join(DATA, 'blocks', tier, f))))));
  }));
  return mixNearSun([named, ...blocks.flat()]);
}

/** How much more light there is than in stars Gaia can see, which are brighter than about 1.5. */
function unseen(mix: Mix): number {
  const light = Array.from(mix.density, (n, b) => n * 10 ** (-0.4 * magOf(b)));
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  return sum(light) / sum(light.filter((_, b) => magOf(b) < 1.5));
}

/** Takes the stars drawn one by one out of the light of their cells. */
function without(cells: Cell[], set: AwaySet, g: GalaxyShape): Cell[] {
  const drawn = new Map<number, number>();
  for (let i = 0; i < set.count; i++) {
    if (set.simulated[i]) continue;
    const pc = Math.hypot(set.x[i], set.y[i], set.z[i]);
    const cell = nestPixel(2 ** CELL_LEVEL, (Math.atan2(set.y[i], set.x[i]) + 2 * Math.PI) % (2 * Math.PI), Math.asin(set.z[i] / pc));
    drawn.set(cell, (drawn.get(cell) ?? 0) + 10 ** (-0.4 * (set.absMag[i] + 5 * Math.log10(pc / 10) + g.dimming)));
  }
  return cells.flatMap((c) => {
    const left = 10 ** (-0.4 * c.v) - (drawn.get(c.cell) ?? 0);
    return left > 0 ? [{ ...c, v: -2.5 * Math.log10(left) }] : [];
  });
}

const half = (a: Float32Array) => Uint16Array.from(a, (v) => DataUtils.toHalfFloat(Math.min(65_000, v)));

const mix = await ourMix();
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const index: Away = { galaxies: [], places: [] };
for (const g of GALAXIES) {
  const mine = PLACES.filter((p) => p.galaxy === g.id);
  if (!mine.length) continue;
  const cells = await lightOf(g);
  let kept = 0;
  for (const p of mine) {
    const set = buildSky(g, p, await recordedAround(p), mix);
    const star = starAt(set, 0);
    const share = simulatedShare(computeSky([set], star, CLEAR));
    const brightest = Array.from({ length: set.count - 1 }, (_, k) => k + 1).filter((i) => !set.simulated[i]).sort((a, b) => set.absMag[a] - set.absMag[b]).slice(0, 5);
    console.log(`${p.id}: ${set.count - 1} stars, ${(100 * share).toFixed(1)}% simulated. Brightest: ${brightest.map((i) => `${set.ids[i]} (${set.absMag[i].toFixed(1)})`).join(', ')}`);
    if (share > MOST) {
      console.log(`  Left out: more than ${100 * MOST}% simulated`);
      continue;
    }
    kept++;
    const at = star.pos as Vec3;
    const glow = lampMap(cloudLamps(g, without(cells, set, g), at, unseen(mix)), at);
    const portrait = portraitFrom(at);
    await writeFile(join(OUT, `${p.id}.bin`), Buffer.from(encodeAway(set)));
    await writeFile(join(OUT, `${p.id}.glow.bin`), gzipSync(Buffer.from(encodeGlow({ glow: half(glow), portrait: { ...portrait, light: half(portrait.light) } })), { level: 9 }));
    index.places.push({ id: p.id, galaxy: p.galaxy, name: p.name, text: p.text, note: p.note, star, simulated: share });
  }
  if (!kept) throw new Error(`${g.name} has no place with at most ${100 * MOST}% simulated stars. Tell Elaine.`);
  index.galaxies.push({ id: g.id, name: g.name, pos: towards(g.ra, g.dec).map((v) => v * g.distance) as Vec3 });
}
await writeFile(join(OUT, 'index.json'), JSON.stringify(index));
