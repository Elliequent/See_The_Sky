import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { decodeBlock } from '../src/blocks.ts';
import { decode } from '../src/catalogue.ts';
import type { StarSet } from '../src/catalogue.ts';
import { decodeDust, dimming } from '../src/dust.ts';
import { canVisit, starAt } from '../src/explore.ts';
import { coreStars } from '../src/core-sky.ts';
import type { Star } from '../src/explore.ts';
import type { Landmark, Objects, Patch } from '../src/objects.ts';
import type { Vec3 } from '../src/observer.ts';
import { apparentMag } from '../src/sky.ts';
import { OBJECT_SOURCES, RAW_DIR } from './fetch-data.ts';
import { LANDMARKS, OBJECTS } from './objects.ts';

const DATA = join(import.meta.dirname, '../public/data');
const DEG = Math.PI / 180;
const SUN: Vec3 = [0, 0, 0];
const GAIA = /^Gaia DR4 (\d+)$/;

const bytes = async (path: string) => new Uint8Array(await readFile(join(DATA, path))).buffer as ArrayBuffer;
const opened = async (path: string) => new Uint8Array(gunzipSync(await readFile(join(DATA, path)))).buffer as ArrayBuffer;
const dust = decodeDust(await opened('dust.bin'));
const named = decode(await bytes('stars.bin'), JSON.parse(new TextDecoder().decode(await opened('names.bin'))));

function direction(ra: number, dec: number, pc: number): Vec3 {
  return [pc * Math.cos(dec * DEG) * Math.cos(ra * DEG), pc * Math.cos(dec * DEG) * Math.sin(ra * DEG), pc * Math.sin(dec * DEG)];
}

// Stars that are known only by number: find where each one is filed.
const wanted = new Set<bigint>();
for (const l of LANDMARKS) {
  for (const s of [l.star ?? '', l.at && typeof l.at === 'object' && 'star' in l.at ? l.at.star : '']) {
    const number = GAIA.exec(s)?.[1];
    if (number) wanted.add(BigInt(number));
  }
}
const numbered = new Map<string, Star>();
for (const tier of ['bright', 'mid', 'near']) {
  const files = (await readdir(join(DATA, 'blocks', tier))).filter((f) => f.endsWith('.ids'));
  for (let at = 0; at < files.length; at += 32) {
    await Promise.all(files.slice(at, at + 32).map(async (f) => {
      const path = `${tier}/${f.slice(0, -4)}`;
      const ids = new BigUint64Array(await bytes(`blocks/${path}.ids`));
      let set: StarSet | undefined;
      for (let i = 0; i < ids.length; i++) {
        if (!wanted.has(ids[i])) continue;
        set ??= { id: path, ...decodeBlock(await bytes(`blocks/${path}.bin`)) };
        numbered.set(`Gaia DR4 ${ids[i]}`, starAt(set, i));
      }
    }));
  }
}
// The star beside the black hole is filed with the app itself.
const beside = starAt(coreStars(JSON.parse(await readFile(join(import.meta.dirname, '../public/core.json'), 'utf8')).orbits.slice(0, 1), 0), 0);
function find(name: string): Star {
  if (name === beside.name) return beside;
  const i = named.names.findIndex((n) => n.name === name || n.aliases.includes(name));
  const star = numbered.get(name) ?? (i < 0 ? undefined : starAt(named, i));
  if (!star) throw new Error(`${name} is not in the star map`);
  return star;
}

const rows = new Map<string, Record<string, string>>();
for (const { file, validate } of OBJECT_SOURCES) {
  const text = await readFile(join(RAW_DIR, file), 'utf8');
  validate(text);
  const [heading, ...lines] = text.trimEnd().split('\n').map((l) => l.trimEnd().split(';'));
  for (const l of lines) rows.set(l[0], Object.fromEntries(heading.map((h, k) => [h, l[k] ?? ''])));
}

/** Hours, minutes and seconds (or degrees) as one number. */
function sexagesimal(text: string): number {
  const [a, b, c] = text.replace(/^[+-]/, '').split(':').map(Number);
  return (text.startsWith('-') ? -1 : 1) * (a + b / 60 + c / 3600);
}

/**
 * Brightness of the nebula itself. OpenNGC says where each number is from:
 * those from SIMBAD (2) are the light of a star or cluster, except for galaxies.
 */
function magnitude(row: Record<string, string>, galaxy: boolean): number {
  const trusted = galaxy ? ['2', '3'] : ['3', '8', '10'];
  for (const band of ['V-Mag', 'B-Mag']) {
    const source = new RegExp(`(?:^|\\|)${band}:(\\d+)`).exec(row.Sources)?.[1];
    if (row[band] && source && trusted.includes(source)) return Number(row[band]);
  }
  throw new Error(`${row.Name} has no brightness of its own in OpenNGC`);
}

const patches = OBJECTS.map((o): Patch => {
  const row = rows.get(o.id);
  if (!row) throw new Error(`${o.id} is not in OpenNGC`);
  const pc = typeof o.distance === 'number' ? o.distance : Math.hypot(...find(o.distance.star).pos);
  const [ra, dec] = o.centre ?? [15 * sexagesimal(row.RA), sexagesimal(row.Dec)];
  const pos = direction(ra, dec, pc);
  const half = (arcminutes: string) => pc * Math.tan((Number(arcminutes) / 120) * DEG);
  let long = half(row.MajAx);
  let wide = row.MinAx ? half(row.MinAx) : long;
  // Without a published angle, which way it is long would be a guess, so draw it round and equally large.
  if (!row.PosAng) long = wide = Math.sqrt(long * wide);
  const absMag = apparentMag(magnitude(row, o.kind === 'galaxy'), 100 / pc) - dimming(dust, SUN, pos); // 100/pc turns the distance formula round
  return {
    id: o.id, name: o.name, kind: o.kind, what: o.what, pos, long, wide, tilt: Number(row.PosAng), light: 10 ** (-0.4 * absMag),
    source: `Position, size and brightness: OpenNGC. Distance: ${o.from}.`,
  };
});

const landmarks = LANDMARKS.map(({ at, star: starName, ...l }): Landmark => {
  const star = starName === null ? null : find(starName);
  const allowed = star === null || star === beside || canVisit(star);
  if (allowed !== true) throw new Error(`${l.name}: ${starName} can't be visited (${allowed})`);
  let pos: Vec3 | null = null;
  let patch: string | null = null;
  let source = star?.name === null ? 'Gaia DR4 catalogue.' : 'HYG, Hipparcos and Gaia catalogues.';
  if (at === 'edge') {
    if (!star) throw new Error(`${l.name} needs a star to look out from`);
    // Any point further out in the same direction shows which way the map ends.
    pos = star.pos.map((v) => v * 1.3) as Vec3;
  } else if (at && 'object' in at) {
    const p = patches.find((o) => o.id === at.object);
    if (!p) throw new Error(`${l.name}: ${at.object} is not in the list of objects`);
    ({ pos, id: patch, source } = p);
  } else if (at && 'place' in at) {
    pos = direction(...at.place);
    source = `Distance: ${at.from}.`;
  } else if (at) {
    pos = find(at.star).pos;
  }
  const off = pos && star ? Math.hypot(pos[0] - star.pos[0], pos[1] - star.pos[1], pos[2] - star.pos[2]) : 0;
  return { ...l, pos, star, off, patch, source };
});

const objects: Objects = { patches, landmarks };
await writeFile(join(DATA, 'objects.json'), JSON.stringify(objects));
console.log(`Objects: ${patches.length} (${patches.filter((p) => p.kind !== 'galaxy').length} nebulae), ${landmarks.length} landmarks`);
for (const l of landmarks) if (l.pos && l.star) console.log(`  ${l.name}: ${(l.off * 3.26156).toFixed(1)} light-years from ${l.star.name ?? 'an unnamed star'}`);
