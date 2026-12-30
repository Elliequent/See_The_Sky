import type { Block } from './blocks.ts';
import { NO_DISTANCE } from './catalogue.ts';
import type { StarSet } from './catalogue.ts';
import { dimming, toGalactic } from './dust.ts';
import type { Dust } from './dust.ts';
import type { Vec3 } from './observer.ts';
import { MAG_LIMIT, REDDENING, apparentMag, starColour } from './sky.ts';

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

/** The finished map covers the whole sky, half a degree to a step. Row 0 is the north galactic pole; longitude grows along each row. */
export const MAP_WIDTH = 720;
export const MAP_HEIGHT = 360;
/** How finely the eye can tell faint light apart, in degrees. */
const BLUR = 1;
/** Boxes that look wider than this (in radians) are split up, so that they don't show as squares. */
const FINEST = 0.03;
const MOST_PARTS = 8;
/** In parsecs. Light nearer than this comes from all round anyway. */
const SMALLEST_PART = 1;

/** Dimmer stars that are drawn one by one from here, so their light must come out of the boxes. */
export interface Visible {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  absMag: Float32Array;
  colourIndex: Float32Array;
}

const TINTS = Array.from({ length: 301 }, (_, i) => {
  const [r, g, b] = starColour(i / 100 - 0.5);
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / l, g / l, b / l];
});
/** A star's colour as red, green and blue, always equally bright. */
export function tintOf(colourIndex: number): number[] {
  const bv = Number.isNaN(colourIndex) ? USUAL_COLOUR : colourIndex;
  return TINTS[Math.max(0, Math.min(300, Math.round((bv + 0.5) * 100)))];
}

const rowWidth = (row: number) => Math.sin(((row + 0.5) / MAP_HEIGHT) * Math.PI);

/** Turns light collected in each pixel into light per square degree, softened as the eye sees it. */
export function spread(sum: Float32Array): Float32Array {
  const perDegree = MAP_HEIGHT / 180;
  const across = new Float32Array(sum.length);
  for (let y = 0; y < MAP_HEIGHT; y++) {
    // Near the poles a degree covers many more columns.
    const width = Math.min(MAP_WIDTH, (BLUR * perDegree) / rowWidth(y));
    const reach = Math.min(MAP_WIDTH / 2 - 1, Math.ceil(3 * width));
    const weights = Array.from({ length: 2 * reach + 1 }, (_, k) => Math.exp(-((k - reach) ** 2) / (2 * width ** 2)));
    const area = weights.reduce((a, b) => a + b, 0) * (rowWidth(y) / perDegree ** 2);
    for (let x = 0; x < MAP_WIDTH; x++) {
      const from = 3 * (y * MAP_WIDTH + x);
      if (sum[from] === 0 && sum[from + 1] === 0 && sum[from + 2] === 0) continue;
      for (let k = 0; k <= 2 * reach; k++) {
        const to = 3 * (y * MAP_WIDTH + ((x + k - reach + MAP_WIDTH) % MAP_WIDTH));
        const w = weights[k] / area;
        across[to] += sum[from] * w;
        across[to + 1] += sum[from + 1] * w;
        across[to + 2] += sum[from + 2] * w;
      }
    }
  }
  const out = new Float32Array(sum.length);
  const reach = Math.ceil(3 * BLUR * perDegree);
  for (let y = 0; y < MAP_HEIGHT; y++) {
    const rows: [number, number][] = [];
    for (let r = Math.max(0, y - reach); r <= Math.min(MAP_HEIGHT - 1, y + reach); r++) {
      rows.push([r, Math.exp(-((r - y) ** 2) / (2 * (BLUR * perDegree) ** 2)) * rowWidth(r)]);
    }
    const all = rows.reduce((a, [, w]) => a + w, 0);
    for (const [r, w] of rows) {
      for (let k = 0; k < 3 * MAP_WIDTH; k++) out[3 * MAP_WIDTH * y + k] += (across[3 * MAP_WIDTH * r + k] * w) / all;
    }
  }
  return out;
}

/** The light of every star too faint to see one by one, in units of a magnitude 10 star for each square degree. */
export function glowMap(boxes: Boxes, dust: Dust, singles: StarSet[], visible: Visible, place: Vec3): Float32Array {
  const sum = new Float32Array(3 * MAP_WIDTH * MAP_HEIGHT);
  const add = (p: Vec3, light: number, colourIndex: number, least: number) => {
    const g = toGalactic([p[0] - place[0], p[1] - place[1], p[2] - place[2]]);
    const pc = Math.hypot(...g);
    if (pc === 0) return;
    const lost = dimming(dust, place, p);
    const column = Math.floor((Math.atan2(g[1], g[0]) / (2 * Math.PI) + 1) * MAP_WIDTH) % MAP_WIDTH;
    const row = Math.min(MAP_HEIGHT - 1, Math.floor((0.5 - Math.asin(Math.max(-1, Math.min(1, g[2] / pc))) / Math.PI) * MAP_HEIGHT));
    const at = 3 * (row * MAP_WIDTH + column);
    const amount = light * (10 / Math.max(pc, least)) ** 2 * 10 ** (4 - 0.4 * lost);
    const tint = tintOf(colourIndex + lost / REDDENING);
    for (let k = 0; k < 3; k++) sum[at + k] += amount * tint[k];
  };

  for (const s of singles) {
    for (let i = 0; i < s.count; i++) {
      if (s.flags && s.flags[i] & NO_DISTANCE) continue;
      const p: Vec3 = [s.x[i], s.y[i], s.z[i]];
      const pc = Math.hypot(p[0] - place[0], p[1] - place[1], p[2] - place[2]);
      if (pc === 0) continue;
      const clear = apparentMag(s.absMag[i], pc);
      if (clear <= MAG_LIMIT && clear + dimming(dust, place, p) <= MAG_LIMIT) continue;
      add(p, 10 ** (-0.4 * s.absMag[i]), Number.isNaN(s.colourIndex[i]) ? USUAL_COLOUR : s.colourIndex[i], 0);
    }
  }

  const light = boxes.light.slice();
  for (let i = 0; i < visible.x.length; i++) {
    const at = boxes.indexOf([visible.x[i], visible.y[i], visible.z[i]]);
    if (at < 0) continue;
    light[at] -= 10 ** (-0.4 * visible.absMag[i]);
    // Rounding in the file must not leave a ghost of a box that is really empty.
    if (light[at] < boxes.light[at] * 0.001) light[at] = 0;
  }

  // Boxes stand in rows, and rows seen end on show as straight lines across the sky. So each part's light is put
  // at a scattered point inside it, always the same one for the same box.
  let seed = 1;
  const scatter = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647 - 0.5;
  /** Splits a box until its parts look small, so those close by need more than one go. */
  const fill = (x: number, y: number, z: number, width: number, amount: number, colourIndex: number) => {
    const pc = Math.hypot(x - place[0], y - place[1], z - place[2]);
    const parts = width < SMALLEST_PART ? 1 : Math.min(MOST_PARTS, Math.ceil(width / Math.max(pc, width / 2) / FINEST));
    if (parts === 1) {
      add([x + scatter() * width, y + scatter() * width, z + scatter() * width], amount, colourIndex, SMALLEST_PART);
      return;
    }
    const step = width / parts;
    const first = (1 - parts) / 2;
    for (let a = 0; a < parts; a++) {
      for (let b = 0; b < parts; b++) {
        for (let c = 0; c < parts; c++) {
          fill(x + (first + a) * step, y + (first + b) * step, z + (first + c) * step, step, amount / parts ** 3, colourIndex);
        }
      }
    }
  };
  for (let i = 0; i < boxes.count; i++) {
    if (light[i] === 0) continue;
    const [x, y, z] = [boxes.x[i], boxes.y[i], boxes.z[i]];
    seed = 1 + (Math.imul(i + 1, 0x9e3779b1) >>> 1);
    fill(x, y, z, Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) < boxes.edge ? boxes.near : boxes.far, light[i], boxes.colourIndex[i]);
  }
  return spread(sum);
}
