/** Flag: distance unknown. The position is a direction from the Sun and absMag is the magnitude seen from Earth. */
export const NO_DISTANCE = 1;

const MAGIC = 0x31594b53; // "SKY1"
const HEADER_BYTES = 8;
const BYTES_PER_STAR = 3 * 8 + 3 * 4 + 1;

export interface StarName {
  name: string;
  aliases: string[];
}

/** Which star: the set it is filed in ('named' or a block path) and its place there. */
export interface StarRef {
  source: string;
  row: number;
}

/** A group of stars held in columns. */
export interface StarSet {
  id: string;
  count: number;
  /** Parsecs from the Sun, equatorial axes. 64-bit so close companions stay separate. */
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
  absMag: Float32Array;
  /** B-V, NaN if unmeasured. */
  colourIndex: Float32Array;
  /** Distance error as a fraction, NaN if not recorded. */
  distError: Float32Array;
  flags?: Uint8Array;
  names?: StarName[];
}

/** The stars that have names or designations. */
export interface Catalogue extends StarSet {
  flags: Uint8Array;
  /** Same order as the arrays; index 0 is the Sun. */
  names: StarName[];
}

function columns(buf: ArrayBuffer, n: number) {
  let at = HEADER_BYTES;
  const f64 = () => new Float64Array(buf, (at += 8 * n) - 8 * n, n);
  const f32 = () => new Float32Array(buf, (at += 4 * n) - 4 * n, n);
  return {
    x: f64(), y: f64(), z: f64(),
    absMag: f32(), colourIndex: f32(), distError: f32(),
    flags: new Uint8Array(buf, at, n),
  };
}

export function encode(c: Omit<Catalogue, 'id' | 'names'>): ArrayBuffer {
  const buf = new ArrayBuffer(HEADER_BYTES + BYTES_PER_STAR * c.count);
  new Uint32Array(buf, 0, 2).set([MAGIC, c.count]);
  const out = columns(buf, c.count);
  out.x.set(c.x);
  out.y.set(c.y);
  out.z.set(c.z);
  out.absMag.set(c.absMag);
  out.colourIndex.set(c.colourIndex);
  out.distError.set(c.distError);
  out.flags.set(c.flags);
  return buf;
}

export function decode(buf: ArrayBuffer, names: StarName[]): Catalogue {
  if (buf.byteLength < HEADER_BYTES) throw new Error('Star file is damaged');
  const [magic, count] = new Uint32Array(buf, 0, 2);
  if (magic !== MAGIC || buf.byteLength !== HEADER_BYTES + BYTES_PER_STAR * count) {
    throw new Error('Star file is damaged');
  }
  if (names.length !== count) throw new Error('Star names do not match the star file');
  return { id: 'named', count, ...columns(buf, count), names };
}
