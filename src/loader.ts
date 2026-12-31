import { decodeAway, decodeGlow } from './away.ts';
import type { Away, AwayGlow, AwaySet } from './away.ts';
import { blocksFor, decodeBlock } from './blocks.ts';
import { decode } from './catalogue.ts';
import type { Catalogue, StarRef, StarSet } from './catalogue.ts';
import { decodeDust } from './dust.ts';
import type { Dust } from './dust.ts';
import type { Objects } from './objects.ts';
import type { Vec3 } from './observer.ts';
import type { Orbit } from './orbits.ts';

const KEEP = 40;
const BRIGHT = 'bright/all';

/** Opens gzip. Leaves anything else alone, because some web hosts have already opened it. */
export async function unpack(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const [a, b] = new Uint8Array(buf);
  if (a !== 0x1f || b !== 0x8b) return buf;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/** Fetches stars as places need them. */
export class StarStore {
  named!: Catalogue;
  dust!: Dust;
  private bright!: StarSet;
  private available = new Set<string>();
  /** Most recently used last. */
  private readonly blocks = new Map<string, StarSet>();
  private readonly base: string;
  private readonly fetcher: typeof fetch;

  constructor(base: string, fetcher: typeof fetch = (...args) => fetch(...args)) {
    this.base = base;
    this.fetcher = fetcher;
  }

  /** The stars that are loaded wherever you are. */
  get everywhere(): StarSet[] {
    return [this.named, this.bright];
  }

  get blocksInMemory(): number {
    return this.blocks.size;
  }

  /** What every place needs: named stars, dust, the list of blocks and the bright stars. */
  async start(): Promise<void> {
    const [stars, names, dust, index, bright] = await Promise.all([
      this.get('stars.bin'), this.get('names.bin').then(unpack), this.get('dust.bin').then(unpack),
      this.get('blocks/index.json'), this.block(BRIGHT),
    ]);
    const text = (b: ArrayBuffer) => JSON.parse(new TextDecoder().decode(b));
    this.named = decode(stars, text(names));
    this.dust = decodeDust(dust);
    this.available = new Set(text(index));
    this.bright = bright;
  }

  /** Every star that could be seen from a place. Rejects rather than leaving some out. */
  async around(place: Vec3, signal: AbortSignal): Promise<StarSet[]> {
    const wanted = blocksFor(place).map((b) => `${b.tier}/${b.key}`).filter((p) => p !== BRIGHT && this.available.has(p));
    const found = await Promise.all(wanted.map((p) => this.blocks.get(p) ?? this.block(p, signal)));
    signal.throwIfAborted();
    for (const set of found) {
      this.blocks.delete(set.id);
      this.blocks.set(set.id, set);
    }
    for (const id of this.blocks.keys()) {
      if (this.blocks.size <= KEEP) break;
      this.blocks.delete(id);
    }
    return [this.named, this.bright, ...found];
  }

  /** Starlight added up in boxes, for the glow. Opened where it is used, in the background. */
  glowFile = this.once(async () => unpack(await this.get('glow.bin')));

  /** Nebulae, galaxies and places to visit. */
  objects = this.once(async (): Promise<Objects> => JSON.parse(new TextDecoder().decode(await this.get('objects.json'))));

  /** The real stars round our galaxy's black hole. This file is part of the app, not of the prepared data. */
  core = this.once(async (): Promise<Orbit[]> => JSON.parse(new TextDecoder().decode(await this.get('../core.json'))).orbits);

  /** The other galaxies, and where to stand in them. */
  away = this.once(async (): Promise<Away> => JSON.parse(new TextDecoder().decode(await this.get('away/index.json'))));

  /** Everything that can be seen from a place in another galaxy. Rejects rather than leaving some out. */
  async awaySky(place: string, signal: AbortSignal): Promise<{ stars: AwaySet; glow: AwayGlow }> {
    const [stars, glow] = await Promise.all([
      this.get(`away/${place}.bin`, signal), this.get(`away/${place}.glow.bin`, signal).then(unpack),
    ]);
    signal.throwIfAborted();
    return { stars: decodeAway(`away/${place}`, stars), glow: decodeGlow(glow) };
  }

  /** Remembers what was loaded, but not a failure, so asking again tries again. */
  private once<T>(load: () => Promise<T>): () => Promise<T> {
    let found: Promise<T> | null = null;
    return () => (found ??= load().catch((error) => {
      found = null;
      throw error;
    }));
  }

  /** The Gaia number of a star that has no name. */
  async idOf(ref: StarRef): Promise<string> {
    const ids = await this.get(`blocks/${ref.source}.ids`);
    if (ids.byteLength % 8 !== 0 || ref.row * 8 >= ids.byteLength) throw new Error('Star numbers are damaged');
    return `Gaia DR4 ${new DataView(ids).getBigUint64(ref.row * 8, true)}`;
  }

  private async block(path: string, signal?: AbortSignal): Promise<StarSet> {
    return { id: path, ...decodeBlock(await this.get(`blocks/${path}.bin`, signal)) };
  }

  private async get(path: string, signal?: AbortSignal): Promise<ArrayBuffer> {
    const response = await this.fetcher(`${this.base}${path}`, { signal });
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response.arrayBuffer();
  }
}
