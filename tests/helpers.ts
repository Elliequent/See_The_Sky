import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Block } from '../src/blocks.ts';
import { decode } from '../src/catalogue.ts';
import type { Catalogue } from '../src/catalogue.ts';
import { unpack } from '../src/loader.ts';
import type { Dust } from '../src/dust.ts';
import type { Vec3 } from '../src/observer.ts';

export interface Star { pos: [number, number, number]; absMag?: number; ci?: number; error?: number; flags?: number; name?: string; aliases?: string[] }

/** A small catalogue with the Sun first. */
export function makeCatalogue(...rest: Star[]): Catalogue {
  const s: Star[] = [{ pos: [0, 0, 0], absMag: 4.85, error: 0, name: 'Sol', aliases: ['Sun'] }, ...rest];
  return {
    id: 'named',
    count: s.length,
    x: Float64Array.from(s, (a) => a.pos[0]),
    y: Float64Array.from(s, (a) => a.pos[1]),
    z: Float64Array.from(s, (a) => a.pos[2]),
    absMag: Float32Array.from(s, (a) => a.absMag ?? 0),
    colourIndex: Float32Array.from(s, (a) => a.ci ?? 0.5),
    distError: Float32Array.from(s, (a) => a.error ?? 0.01),
    flags: Uint8Array.from(s, (a) => a.flags ?? 0),
    names: s.map((a, i) => ({ name: a.name ?? `Star ${i}`, aliases: a.aliases ?? [] })),
  };
}

/** The same thin dust everywhere, in magnitudes per parsec. */
export const evenDust = (perParsec: number): Dust => ({ size: [40, 40, 40], cell: 10, scale: perParsec, values: new Uint8Array(64_000).fill(255) });

export async function realCatalogue(): Promise<Catalogue> {
  const dir = join(import.meta.dirname, '../public/data');
  if (!existsSync(join(dir, 'stars.bin'))) throw new Error('Star data is missing: run npm run data');
  const bytes = new Uint8Array(readFileSync(join(dir, 'stars.bin')));
  const names = new TextDecoder().decode(await unpack(new Uint8Array(readFileSync(join(dir, 'names.bin'))).buffer as ArrayBuffer));
  return decode(bytes.buffer as ArrayBuffer, JSON.parse(names));
}

export function indexOf(c: Catalogue, name: string): number {
  const i = c.names.findIndex((n) => n.name === name);
  if (i < 0) throw new Error(`${name} is not in the catalogue`);
  return i;
}

/** Stars as a block holds them: position, true brightness, colour. */
export function block(...stars: [Vec3, number, number?][]): Block {
  return {
    count: stars.length,
    x: Float64Array.from(stars, ([p]) => p[0]),
    y: Float64Array.from(stars, ([p]) => p[1]),
    z: Float64Array.from(stars, ([p]) => p[2]),
    absMag: Float32Array.from(stars, (s) => s[1]),
    colourIndex: Float32Array.from(stars, (s) => s[2] ?? 0.5),
    distError: new Float32Array(stars.length),
  };
}
