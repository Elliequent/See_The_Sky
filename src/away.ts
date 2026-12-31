import type { StarSet } from './catalogue.ts';
import type { Star } from './explore.ts';
import { MAP_HEIGHT, MAP_WIDTH } from './glow.ts';
import type { Vec3 } from './observer.ts';
import type { Sky } from './sky.ts';

/** Every star that can be seen from one place in another galaxy. The first is the one you stand by. */
export interface AwaySet extends StarSet {
  /** 1 for a star no telescope recorded. */
  simulated: Uint8Array;
  /** Gaia's number for the star, a small number if only Hubble recorded it, or 0 if nobody did. */
  ids: BigUint64Array;
}

/** A place in another galaxy that you can travel to. */
export interface FarPlace {
  id: string;
  galaxy: string;
  name: string;
  /** In the list of places. */
  text: string;
  /** On arrival. */
  note: string;
  /** The star you stand by. */
  star: Star;
  /** The share, from 0 to 1, of its visible stars that are simulated. */
  simulated: number;
}

export interface Away {
  galaxies: { id: string; name: string; pos: Vec3 }[];
  places: FarPlace[];
}

const MAGIC = 0x31595741; // "AWY1"
const HEADER_BYTES = 32;
const BYTES_PER_STAR = 8 + 5 * 4 + 1;

/** Positions are kept from the first star, because a 32-bit number is too coarse at a million parsecs. */
function columns(buf: ArrayBuffer, n: number) {
  let at = HEADER_BYTES + 8 * n;
  const f32 = () => new Float32Array(buf, (at += 4 * n) - 4 * n, n);
  return {
    ids: new BigUint64Array(buf, HEADER_BYTES, n),
    x: f32(), y: f32(), z: f32(), absMag: f32(), colourIndex: f32(),
    simulated: new Uint8Array(buf, at, n),
  };
}

export function encodeAway(s: AwaySet): ArrayBuffer {
  const buf = new ArrayBuffer(HEADER_BYTES + BYTES_PER_STAR * s.count);
  new Uint32Array(buf, 0, 2).set([MAGIC, s.count]);
  new Float64Array(buf, 8, 3).set([s.x[0], s.y[0], s.z[0]]);
  const out = columns(buf, s.count);
  out.ids.set(s.ids);
  for (const k of ['x', 'y', 'z'] as const) out[k].set(s[k].map((v) => v - s[k][0]));
  out.absMag.set(s.absMag);
  out.colourIndex.set(s.colourIndex);
  out.simulated.set(s.simulated);
  return buf;
}

export function decodeAway(id: string, buf: ArrayBuffer): AwaySet {
  if (buf.byteLength < HEADER_BYTES) throw new Error('Place file is damaged');
  const [magic, count] = new Uint32Array(buf, 0, 2);
  if (magic !== MAGIC || buf.byteLength !== HEADER_BYTES + BYTES_PER_STAR * count) throw new Error('Place file is damaged');
  const origin = new Float64Array(buf, 8, 3);
  const c = columns(buf, count);
  const axis = (k: 0 | 1 | 2) => Float64Array.from([c.x, c.y, c.z][k], (v) => origin[k] + v);
  return {
    id, count, x: axis(0), y: axis(1), z: axis(2), absMag: c.absMag, colourIndex: c.colourIndex,
    distError: new Float32Array(count).fill(NaN), simulated: c.simulated, ids: c.ids,
  };
}

const simulatedIn = (s: StarSet): Uint8Array | undefined => (s as Partial<AwaySet>).simulated;

/** Gaia's numbers are far longer than those given here to stars that only Hubble recorded. */
const numberOf = (set: string, id: bigint) => (id === 0n ? '' : id > 1_000_000_000_000n ? `Gaia DR4 ${id}` : `Hubble ${set.startsWith('away/m33') ? 'PHATTER' : 'PHAST'} survey`);

/** What is known of a star in another galaxy, or nothing for a star in ours. */
export function originOf(s: StarSet, row: number): { simulated: boolean; number: string } | undefined {
  const { simulated, ids } = s as Partial<AwaySet>;
  return simulated && ids && { simulated: simulated[row] === 1, number: numberOf(s.id, ids[row]) };
}

/** The share, from 0 to 1, of the stars that can be seen here that no telescope recorded. */
export function simulatedShare(sky: Sky): number {
  if (!sky.count) return 0;
  return sky.row.reduce((n, row, k) => n + (simulatedIn(sky.sources[sky.source[k]])?.[row] ?? 0), 0) / sky.count;
}

/** Rounded up, so it never flatters, but never to all of them when some are real. */
export function shareText(share: number, away = share > 0): { headline: string; rest: string | null } {
  const percent = Math.ceil(share * 100 - 1e-9);
  return {
    headline: `Simulated stars: ${share > 0.99 && share < 1 ? 'over 99' : percent}%`,
    rest: away ? `The other ${100 - percent}% are real, at estimated depths.` : null,
  };
}

/** Our own galaxy as a picture in the sky. Vectors are unit length, in equatorial axes. */
export interface Portrait {
  dir: Vec3;
  right: Vec3;
  up: Vec3;
  /** Tangent of the angle from its middle to its edge. */
  half: number;
  /** Pixels along each side, from the top left. */
  side: number;
  /** Red, green and blue, as half-precision numbers. */
  light: Uint16Array;
}

/** The faint light of a place: its own galaxy all around, and ours in the distance. */
export interface AwayGlow {
  /** Laid out as glowMap does, as half-precision numbers. */
  glow: Uint16Array;
  portrait: Portrait;
}

const GLOW_MAGIC = 0x31474c47; // "GLG1"
const GLOW_HEADER = 96;
const GLOW_VALUES = 3 * MAP_WIDTH * MAP_HEIGHT;

export function encodeGlow({ glow, portrait: p }: AwayGlow): ArrayBuffer {
  const buf = new ArrayBuffer(GLOW_HEADER + 2 * (GLOW_VALUES + p.light.length));
  new Uint32Array(buf, 0, 2).set([GLOW_MAGIC, p.side]);
  new Float64Array(buf, 8, 10).set([...p.dir, ...p.right, ...p.up, p.half]);
  new Uint16Array(buf, GLOW_HEADER, GLOW_VALUES).set(glow);
  new Uint16Array(buf, GLOW_HEADER + 2 * GLOW_VALUES).set(p.light);
  return buf;
}

export function decodeGlow(buf: ArrayBuffer): AwayGlow {
  if (buf.byteLength < GLOW_HEADER) throw new Error('Glow file is damaged');
  const [magic, side] = new Uint32Array(buf, 0, 2);
  if (magic !== GLOW_MAGIC || buf.byteLength !== GLOW_HEADER + 2 * (GLOW_VALUES + 3 * side * side)) throw new Error('Glow file is damaged');
  const n = [...new Float64Array(buf, 8, 10)];
  const vec = (k: number) => n.slice(k, k + 3) as Vec3;
  return {
    glow: new Uint16Array(buf, GLOW_HEADER, GLOW_VALUES),
    portrait: { dir: vec(0), right: vec(3), up: vec(6), half: n[9], side, light: new Uint16Array(buf, GLOW_HEADER + 2 * GLOW_VALUES) },
  };
}
