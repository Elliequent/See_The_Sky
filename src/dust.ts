import type { Vec3 } from './observer.ts';

const MAGIC = 0x31545344; // "DST1"
const HEADER_BYTES = 24;

/** Dust density on a grid centred on the Sun. Axes: galactic centre, direction of rotation, north galactic pole. */
export interface Dust {
  /** Cells along each axis. */
  size: Vec3;
  /** Cell width in parsecs. */
  cell: number;
  /** Magnitudes of dimming per parsec for a stored value of 255. */
  scale: number;
  /** Square root of density, 0 to 255. */
  values: Uint8Array;
}

// Equatorial (J2000) to galactic axes.
const GALACTIC: Vec3[] = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [0.4941094279, -0.44482963, 0.7469822445],
  [-0.867666149, -0.1980763734, 0.4559837762],
];

export function toGalactic(v: Vec3): Vec3 {
  // Written out, because the glow does this a million times.
  const [a, b, c] = GALACTIC;
  return [a[0] * v[0] + a[1] * v[1] + a[2] * v[2], b[0] * v[0] + b[1] * v[1] + b[2] * v[2], c[0] * v[0] + c[1] * v[1] + c[2] * v[2]];
}

export function fromGalactic([x, y, z]: Vec3): Vec3 {
  return [0, 1, 2].map((k) => x * GALACTIC[0][k] + y * GALACTIC[1][k] + z * GALACTIC[2][k]) as Vec3;
}

export function encodeDust(d: Dust): ArrayBuffer {
  const buf = new ArrayBuffer(HEADER_BYTES + d.values.length);
  new Uint32Array(buf, 0, 4).set([MAGIC, ...d.size]);
  new Float32Array(buf, 16, 2).set([d.cell, d.scale]);
  new Uint8Array(buf, HEADER_BYTES).set(d.values);
  return buf;
}

export function decodeDust(buf: ArrayBuffer): Dust {
  if (buf.byteLength < HEADER_BYTES) throw new Error('Dust file is damaged');
  const [magic, nx, ny, nz] = new Uint32Array(buf, 0, 4);
  if (magic !== MAGIC || buf.byteLength !== HEADER_BYTES + nx * ny * nz) throw new Error('Dust file is damaged');
  const [cell, scale] = new Float32Array(buf, 16, 2);
  return { size: [nx, ny, nz], cell, scale, values: new Uint8Array(buf, HEADER_BYTES) };
}

/** How much dust dims light between two points (parsecs from the Sun, equatorial axes), in V magnitudes. */
export function dimming(d: Dust, from: Vec3, to: Vec3): number {
  const a = toGalactic(from);
  const b = toGalactic(to);
  const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  // Keep only the part of the line that crosses the map.
  let start = 0;
  let end = 1;
  for (let k = 0; k < 3; k++) {
    const half = (d.size[k] * d.cell) / 2;
    const step = b[k] - a[k];
    if (step === 0) {
      if (Math.abs(a[k]) >= half) return 0;
      continue;
    }
    const t1 = (-half - a[k]) / step;
    const t2 = (half - a[k]) / step;
    start = Math.max(start, Math.min(t1, t2));
    end = Math.min(end, Math.max(t1, t2));
  }
  const inside = (end - start) * length;
  if (!(inside > 0)) return 0;

  const [nx, ny, nz] = d.size;
  const steps = Math.ceil(inside / d.cell);
  const { values } = d;
  // In cells: how far each step goes, and the middle of the first one.
  const along = (end - start) / steps / d.cell;
  const [dx, dy, dz] = [(b[0] - a[0]) * along, (b[1] - a[1]) * along, (b[2] - a[2]) * along];
  const first = start / d.cell;
  const x = a[0] / d.cell + nx / 2 + (b[0] - a[0]) * first + dx / 2;
  const y = a[1] / d.cell + ny / 2 + (b[1] - a[1]) * first + dy / 2;
  const z = a[2] / d.cell + nz / 2 + (b[2] - a[2]) * first + dz / 2;
  let sum = 0;
  for (let s = 0; s < steps; s++) {
    // Rounding can put a point a hair outside. "| 0" drops the fraction, and is quicker than Math.floor.
    const ix = Math.min(nx - 1, Math.max(0, (x + s * dx) | 0));
    const iy = Math.min(ny - 1, Math.max(0, (y + s * dy) | 0));
    const iz = Math.min(nz - 1, Math.max(0, (z + s * dz) | 0));
    const v = values[(iz * ny + iy) * nx + ix];
    sum += v * v;
  }
  return (sum / 65_025 / steps) * inside * d.scale;
}
