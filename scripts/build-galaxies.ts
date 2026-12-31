/** Prepares the sky of every place in another galaxy. Run with: npm run data:galaxies */
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { DataUtils } from 'three';
import { encodeAway, encodeGlow, simulatedShare } from '../src/away.ts';
import type { Away } from '../src/away.ts';
import { decodeBlock } from '../src/blocks.ts';
import { decode } from '../src/catalogue.ts';
import type { Dust } from '../src/dust.ts';
import { starAt } from '../src/explore.ts';
import type { Vec3 } from '../src/observer.ts';
import { computeSky } from '../src/sky.ts';
import { buildSky } from './away-sky.ts';
import { lightOf, recordedAround } from './fetch-galaxies.ts';
import { GALAXIES, PLACES } from './galaxies.ts';
import { cloudVeil, discVeil, portraitFrom, veilMap, without } from './galaxy-glow.ts';
import { towards } from './galaxy-maths.ts';
import { mixNearSun } from './star-mix.ts';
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

const half = (a: Float32Array) => Uint16Array.from(a, (v) => DataUtils.toHalfFloat(Math.min(65_000, v)));

const mix = await ourMix();
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const index: Away = { galaxies: [], places: [] };
for (const g of GALAXIES) {
  const mine = PLACES.filter((p) => p.galaxy === g.id);
  if (!mine.length) continue;
  const veil = g.profile ? discVeil(g) : cloudVeil(g, await lightOf(g));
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
    const glow = veilMap(g, without(g, veil, set), at);
    const portrait = portraitFrom(at);
    await writeFile(join(OUT, `${p.id}.bin`), Buffer.from(encodeAway(set)));
    await writeFile(join(OUT, `${p.id}.glow.bin`), gzipSync(Buffer.from(encodeGlow({ glow: half(glow), portrait: { ...portrait, light: half(portrait.light) } })), { level: 9 }));
    index.places.push({ id: p.id, galaxy: p.galaxy, name: p.name, text: p.text, note: p.note, star, simulated: share });
  }
  if (!kept) throw new Error(`${g.name} has no place with at most ${100 * MOST}% simulated stars. Tell Elaine.`);
  index.galaxies.push({ id: g.id, name: g.name, pos: towards(g.ra, g.dec).map((v) => v * g.distance) as Vec3 });
}
await writeFile(join(OUT, 'index.json'), JSON.stringify(index));
