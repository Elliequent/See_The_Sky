import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { decodeBlock } from '../src/blocks.ts';
import type { Block } from '../src/blocks.ts';
import { decodeBoxes, encodeBoxes, fillBoxes } from '../src/glow.ts';

const DATA = join(import.meta.dirname, '../public/data');
const MOST_BYTES = 1.5e6;

const paths = (JSON.parse(await readFile(join(DATA, 'blocks/index.json'), 'utf8')) as string[]).filter((p) => !p.startsWith('bright/'));
const blocks: Block[] = [];
// Read a few at a time, so the disk stays busy.
for (let at = 0; at < paths.length; at += 64) {
  blocks.push(...await Promise.all(paths.slice(at, at + 64).map(async (p) => decodeBlock(new Uint8Array(await readFile(join(DATA, 'blocks', `${p}.bin`))).buffer as ArrayBuffer))));
}
const data = encodeBoxes(fillBoxes(blocks));

let stars = 0;
let light = 0;
for (const b of blocks) {
  stars += b.count;
  for (const m of b.absMag) light += 10 ** (-0.4 * m);
}
const boxes = decodeBoxes(data);
const kept = boxes.light.reduce((s, v) => s + v, 0);
if (Math.abs(kept / light - 1) > 0.001) throw new Error(`The boxes hold ${((100 * kept) / light).toFixed(2)}% of the light`);
const packed = gzipSync(new Uint8Array(data), { level: 9 });
if (packed.length > MOST_BYTES) throw new Error(`The glow file is too large: ${packed.length} bytes`);
await writeFile(join(DATA, 'glow.bin'), packed);
console.log(`Glow: ${stars.toLocaleString('en')} stars in ${boxes.count.toLocaleString('en')} boxes, ${(packed.length / 1e6).toFixed(2)} MB`);
