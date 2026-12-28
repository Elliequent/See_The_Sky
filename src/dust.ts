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
  return GALACTIC.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]) as Vec3;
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
  let sum = 0;
  for (let s = 0; s < steps; s++) {
    const t = start + ((s + 0.5) / steps) * (end - start);
    const ix = Math.min(nx - 1, Math.max(0, Math.floor((a[0] + t * (b[0] - a[0])) / d.cell + nx / 2)));
    const iy = Math.min(ny - 1, Math.max(0, Math.floor((a[1] + t * (b[1] - a[1])) / d.cell + ny / 2)));
    const iz = Math.min(nz - 1, Math.max(0, Math.floor((a[2] + t * (b[2] - a[2])) / d.cell + nz / 2)));
    const v = d.values[(iz * ny + iy) * nx + ix] / 255;
    sum += v * v;
  }
  return (sum / steps) * inside * d.scale;
}
