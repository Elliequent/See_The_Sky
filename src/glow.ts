import type { Block } from './blocks.ts';
import type { Vec3 } from './observer.ts';

/**
 * The light of the dimmer stars, added up in boxes, because there are far too many to send one by one.
 * Bright stars and named stars are always loaded, so they are not in here.
 */
export interface Boxes {
  /** Box width in parsecs: near is used within `edge` of the Sun along each axis, far beyond it. */
  near: number;
  far: number;
  edge: number;
  count: number;
  /** Middle of each box, in parsecs from the Sun, equatorial axes. */
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** Total light, where a star of absolute magnitude 0 gives 1. */
  light: Float32Array;
  /** Average colour (B-V), weighted by light. */
  colourIndex: Float32Array;
  /** The box holding a position, or -1. */
  indexOf(p: Vec3): number;
}

const NEAR = 50;
const FAR = 100;
const EDGE = 1250;
const LIMIT = 6000;
/** For stars whose colour was never measured. */
export const USUAL_COLOUR = 0.7;

const NEAR_SIDE = (2 * EDGE) / NEAR;
const FAR_SIDE = (2 * LIMIT) / FAR;
const NEAR_BOXES = NEAR_SIDE ** 3;

/** Every box has a number: the near ones first, then the far ones. */
function keyAt(x: number, y: number, z: number): number {
  const size = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  const near = size < EDGE;
  if (size >= LIMIT) return -1;
  const [cell, half, side, first] = near ? [NEAR, EDGE, NEAR_SIDE, 0] : [FAR, LIMIT, FAR_SIDE, NEAR_BOXES];
  return first + (Math.floor((x + half) / cell) * side + Math.floor((y + half) / cell)) * side + Math.floor((z + half) / cell);
}

function build(keys: Uint32Array, light: Float32Array, colourIndex: Float32Array): Boxes {
  const count = keys.length;
  const [x, y, z] = [new Float32Array(count), new Float32Array(count), new Float32Array(count)];
  for (let i = 0; i < count; i++) {
    const near = keys[i] < NEAR_BOXES;
    const [cell, half, side, first] = near ? [NEAR, EDGE, NEAR_SIDE, 0] : [FAR, LIMIT, FAR_SIDE, NEAR_BOXES];
    const k = keys[i] - first;
    x[i] = (Math.floor(k / side ** 2) + 0.5) * cell - half;
    y[i] = ((Math.floor(k / side) % side) + 0.5) * cell - half;
    z[i] = ((k % side) + 0.5) * cell - half;
  }
  return {
    near: NEAR, far: FAR, edge: EDGE, count, x, y, z, light, colourIndex,
    indexOf(p) {
      const key = keyAt(...p);
      let lo = 0;
      let hi = count - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (keys[mid] === key) return mid;
        if (keys[mid] < key) lo = mid + 1;
        else hi = mid - 1;
      }
      return -1;
    },
  };
}

export function fillBoxes(sets: Iterable<Block>): Boxes {
  const place = new Map<number, number>();
  const light: number[] = [];
  const colour: number[] = [];
  for (const s of sets) {
    for (let i = 0; i < s.count; i++) {
      const key = keyAt(s.x[i], s.y[i], s.z[i]);
      if (key < 0) throw new Error('A star lies outside the boxes');
      let at = place.get(key);
      if (at === undefined) {
        place.set(key, (at = light.length));
        light.push(0);
        colour.push(0);
      }
      const amount = 10 ** (-0.4 * s.absMag[i]);
      light[at] += amount;
      colour[at] += amount * (Number.isNaN(s.colourIndex[i]) ? USUAL_COLOUR : s.colourIndex[i]);
    }
  }
  const keys = Uint32Array.from(place.keys()).sort();
  const order = Array.from(keys, (k) => place.get(k)!);
  return build(keys, Float32Array.from(order, (i) => light[i]), Float32Array.from(order, (i) => colour[i] / light[i]));
}

const MAGIC = 0x31574c47; // "GLW1"
const HEADER_BYTES = 12;
const LIGHT_STEPS = 1200; // for each doubling
const LIGHT_LOW = -20;
const COLOUR_STEPS = 80;
const COLOUR_LOW = -0.5;

/** Each kind of number is kept together, which makes the file squeeze down further. */
export function encodeBoxes(b: Boxes): ArrayBuffer {
  const n = b.count;
  const gaps: number[] = [];
  const body = new Uint8Array(3 * n);
  let last = -1;
  for (let i = 0; i < n; i++) {
    const key = keyAt(b.x[i], b.y[i], b.z[i]);
    // Seven bits at a time; the top bit says there is more to come.
    let gap = key - last - 1;
    last = key;
    for (; gap > 127; gap = Math.floor(gap / 128)) gaps.push((gap % 128) + 128);
    gaps.push(gap);
    const light = Math.min(65535, Math.max(0, Math.round((Math.log2(b.light[i]) - LIGHT_LOW) * LIGHT_STEPS)));
    body[i] = light >> 8;
    body[n + i] = light & 255;
    body[2 * n + i] = Math.min(255, Math.max(0, Math.round((b.colourIndex[i] - COLOUR_LOW) * COLOUR_STEPS)));
  }
  const buf = new ArrayBuffer(HEADER_BYTES + body.length + gaps.length);
  new Uint32Array(buf, 0, 3).set([MAGIC, n, gaps.length]);
  const bytes = new Uint8Array(buf, HEADER_BYTES);
  bytes.set(body);
  bytes.set(gaps, body.length);
  return buf;
}

export function decodeBoxes(buf: ArrayBuffer): Boxes {
  const damaged = () => new Error('Glow file is damaged');
  if (buf.byteLength < HEADER_BYTES) throw damaged();
  const [magic, n, gapBytes] = new Uint32Array(buf.slice(0, HEADER_BYTES));
  if (magic !== MAGIC || buf.byteLength !== HEADER_BYTES + 3 * n + gapBytes) throw damaged();
  const bytes = new Uint8Array(buf, HEADER_BYTES);
  const keys = new Uint32Array(n);
  let at = 3 * n;
  let last = -1;
  for (let i = 0; i < n; i++) {
    let gap = 0;
    for (let unit = 1; ; unit *= 128) {
      const byte = bytes[at++];
      if (byte === undefined) throw damaged();
      gap += (byte % 128) * unit;
      if (byte < 128) break;
    }
    keys[i] = last = last + 1 + gap;
  }
  if (at !== bytes.length) throw damaged();
  return build(
    keys,
    Float32Array.from(keys, (_, i) => 2 ** ((bytes[i] * 256 + bytes[n + i]) / LIGHT_STEPS + LIGHT_LOW)),
    Float32Array.from(keys, (_, i) => bytes[2 * n + i] / COLOUR_STEPS + COLOUR_LOW),
  );
}
