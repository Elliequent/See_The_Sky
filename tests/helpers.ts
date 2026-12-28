import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decode } from '../src/catalogue.ts';
import type { Catalogue } from '../src/catalogue.ts';

export interface Star { pos: [number, number, number]; absMag?: number; ci?: number; error?: number; flags?: number; name?: string; aliases?: string[] }

/** A small catalogue with the Sun first. */
export function makeCatalogue(...rest: Star[]): Catalogue {
  const s: Star[] = [{ pos: [0, 0, 0], absMag: 4.85, error: 0, name: 'Sol', aliases: ['Sun'] }, ...rest];
  return {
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

export function realCatalogue(): Catalogue {
  const dir = join(import.meta.dirname, '../public/data');
  if (!existsSync(join(dir, 'stars.bin'))) throw new Error('Star data is missing: run npm run data');
  const bytes = new Uint8Array(readFileSync(join(dir, 'stars.bin')));
  return decode(bytes.buffer as ArrayBuffer, JSON.parse(readFileSync(join(dir, 'names.json'), 'utf8')));
}

export function indexOf(c: Catalogue, name: string): number {
  const i = c.names.findIndex((n) => n.name === name);
  if (i < 0) throw new Error(`${name} is not in the catalogue`);
  return i;
}
