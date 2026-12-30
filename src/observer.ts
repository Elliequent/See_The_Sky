export type Vec3 = [number, number, number];

/** The observer's horizon: three axes at right angles, in catalogue axes. */
export interface Frame {
  up: Vec3;
  north: Vec3;
  east: Vec3;
}

/** Where the observer is looking, in degrees. Azimuth runs from north through east. */
export interface View {
  azimuth: number;
  altitude: number;
  fov: number;
}

const DEG = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export function normalise(v: Vec3): Vec3 {
  const length = Math.hypot(...v);
  return [v[0] / length, v[1] / length, v[2] / length];
}

/** Repeatable pseudo-random number from 0 to 1. */
function hash(n: number, salt: number): number {
  let h = Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}

/** A planet's tilt is unknown, so the horizon is arbitrary, but always the same for a given star. */
export function frameFor(host: number, flipped: boolean): Frame {
  const z = 2 * hash(host, 0) - 1;
  const angle = 2 * Math.PI * hash(host, 1);
  const r = Math.sqrt(1 - z * z);
  const base: Vec3 = [r * Math.cos(angle), r * Math.sin(angle), z];
  const reference: Vec3 = Math.abs(z) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const along = dot(reference, base);
  const north = normalise([
    reference[0] - along * base[0],
    reference[1] - along * base[1],
    reference[2] - along * base[2],
  ]);
  const up: Vec3 = flipped ? [-base[0], -base[1], -base[2]] : base;
  return { up, north, east: cross(north, up) };
}

export function toHorizon(f: Frame, d: Vec3): { azimuth: number; altitude: number } {
  const azimuth = Math.atan2(dot(d, f.east), dot(d, f.north)) / DEG;
  return {
    azimuth: (azimuth + 360) % 360,
    altitude: Math.asin(clamp(dot(d, f.up), -1, 1)) / DEG,
  };
}

/** Moves the sky with the pointer. */
export function dragView(v: View, dx: number, dy: number, heightPx: number): View {
  const degrees = v.fov / heightPx;
  const sideways = (dx * degrees) / Math.max(0.2, Math.cos(v.altitude * DEG));
  return {
    ...v,
    azimuth: (((v.azimuth - sideways) % 360) + 360) % 360,
    altitude: clamp(v.altitude + dy * degrees, -10, 90),
  };
}

export function zoomView(v: View, wheelDelta: number): View {
  return { ...v, fov: clamp(v.fov * Math.exp(wheelDelta * 0.001), 20, 100) };
}

/** Turns towards a direction, rotating the horizon first if it is below the ground. */
export function faceDirection(host: number, flipped: boolean, d: Vec3, v: View): { flipped: boolean; view: View } {
  const below = toHorizon(frameFor(host, flipped), d).altitude < -0.01;
  const nowFlipped = below ? !flipped : flipped;
  return { flipped: nowFlipped, view: { ...v, ...toHorizon(frameFor(host, nowFlipped), d) } };
}
