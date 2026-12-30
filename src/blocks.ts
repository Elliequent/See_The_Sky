import type { Vec3 } from './observer.ts';

export type Tier = 'bright' | 'mid' | 'near';

/**
 * Stars are filed by true brightness, because dim stars only matter to people close by.
 * reach: how far away (parsecs) the brightest star of the tier can still be seen.
 */
export const TIERS: Record<Tier, { min: number; max: number; cell: number; reach: number }> = {
  bright: { min: -Infinity, max: -1, cell: Infinity, reach: Infinity },
  mid: { min: -1, max: 3, cell: 500, reach: 317 },
  near: { min: 3, max: Infinity, cell: 125, reach: 51 },
};

export interface Block {
  count: number;
  /** Parsecs from the Sun, equatorial axes. */
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
  absMag: Float32Array;
  colourIndex: Float32Array;
  distError: Float32Array;
}

const MAGIC = 0x314b4c42; // "BLK1"
const HEADER_BYTES = 24;
const NO_COLOUR = 255;
const BV_LOW = -0.5;
const BV_STEP = 3 / 254;

export function tierOf(absMag: number): Tier {
  return absMag < TIERS.bright.max ? 'bright' : absMag < TIERS.mid.max ? 'mid' : 'near';
}

/** Name of the block holding a position. */
export function keyOf(tier: Tier, p: Vec3): string {
  const { cell } = TIERS[tier];
  return cell === Infinity ? 'all' : p.map((v) => Math.floor(v / cell)).join('_');
}

export function blocksFor(host: Vec3): { tier: Tier; key: string }[] {
  const out: { tier: Tier; key: string }[] = [{ tier: 'bright', key: 'all' }];
  for (const tier of ['mid', 'near'] as const) {
    const { cell, reach } = TIERS[tier];
    const [xs, ys, zs] = host.map((v) => {
      const from = Math.floor((v - reach) / cell);
      return Array.from({ length: Math.floor((v + reach) / cell) - from + 1 }, (_, i) => from + i);
    });
    for (const x of xs) for (const y of ys) for (const z of zs) out.push({ tier, key: `${x}_${y}_${z}` });
  }
  return out;
}

const positionBytes = (cell: number) => (Number.isFinite(cell) ? 2 : 4);

/** Positions take 16 bits within a cell, or a full 32-bit number where one block spans everything. */
export function encodeBlock(b: Block, origin: Vec3, cell: number): ArrayBuffer {
  const n = b.count;
  const width = positionBytes(cell);
  const buf = new ArrayBuffer(HEADER_BYTES + n * (3 * width + 4));
  new Uint32Array(buf, 0, 2).set([MAGIC, n]);
  new Float32Array(buf, 8, 4).set([...origin, cell]);
  const axes = [b.x, b.y, b.z];
  axes.forEach((values, k) => {
    const at = HEADER_BYTES + k * n * width;
    if (width === 4) new Float32Array(buf, at, n).set(values);
    else new Uint16Array(buf, at, n).set(Array.from(values, (v) => Math.min(65535, Math.max(0, Math.round(((v - origin[k]) / cell) * 65535)))));
  });
  let at = HEADER_BYTES + 3 * n * width;
  new Int16Array(buf, at, n).set(Array.from(b.absMag, (m) => Math.round(m * 1000)));
  at += 2 * n;
  new Uint8Array(buf, at, n).set(Array.from(b.colourIndex, (c) => (Number.isNaN(c) ? NO_COLOUR : Math.min(254, Math.max(0, Math.round((c - BV_LOW) / BV_STEP))))));
  at += n;
  new Uint8Array(buf, at, n).set(Array.from(b.distError, (e) => Math.min(255, Math.round(e * 1000))));
  return buf;
}

export function decodeBlock(buf: ArrayBuffer): Block {
  if (buf.byteLength < HEADER_BYTES) throw new Error('Star block is damaged');
  const [magic, n] = new Uint32Array(buf, 0, 2);
  const [ox, oy, oz, cell] = new Float32Array(buf, 8, 4);
  const width = positionBytes(cell);
  if (magic !== MAGIC || buf.byteLength !== HEADER_BYTES + n * (3 * width + 4)) throw new Error('Star block is damaged');
  const axis = (k: number, origin: number) => {
    const at = HEADER_BYTES + k * n * width;
    return width === 4
      ? Float64Array.from(new Float32Array(buf, at, n))
      : Float64Array.from(new Uint16Array(buf, at, n), (v) => origin + (v / 65535) * cell);
  };
  const at = HEADER_BYTES + 3 * n * width;
  return {
    count: n,
    x: axis(0, ox), y: axis(1, oy), z: axis(2, oz),
    absMag: Float32Array.from(new Int16Array(buf, at, n), (m) => m / 1000),
    colourIndex: Float32Array.from(new Uint8Array(buf, at + 2 * n, n), (c) => (c === NO_COLOUR ? NaN : BV_LOW + c * BV_STEP)),
    distError: Float32Array.from(new Uint8Array(buf, at + 3 * n, n), (e) => e / 1000),
  };
}
