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
export function frameFor(host: number): Frame {
  const z = 2 * hash(host, 0) - 1;
  const angle = 2 * Math.PI * hash(host, 1);
  const r = Math.sqrt(1 - z * z);
  const up: Vec3 = [r * Math.cos(angle), r * Math.sin(angle), z];
  const reference: Vec3 = Math.abs(z) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const along = dot(reference, up);
  const north = normalise([
    reference[0] - along * up[0],
    reference[1] - along * up[1],
    reference[2] - along * up[2],
  ]);
  return { up, north, east: cross(north, up) };
}

/** The other half of the sky. */
export function opposite({ up, north, east }: Frame): Frame {
  return { up: [-up[0], -up[1], -up[2]], north, east: [-east[0], -east[1], -east[2]] };
}

/** Tips the horizon so that a direction stands higher, at the same bearing. */
export function raise(f: Frame, d: Vec3, degrees: number): Frame {
  const { up } = f;
  const level = dot(d, up);
  const flat = normalise([d[0] - level * up[0], d[1] - level * up[1], d[2] - level * up[2]]);
  const [c, s] = [Math.cos(degrees * DEG), Math.sin(degrees * DEG)];
  const turn = (v: Vec3): Vec3 => {
    const [u, w] = [dot(v, up), dot(v, flat)];
    return [0, 1, 2].map((k) => v[k] + (u * (c - 1) - w * s) * up[k] + (w * (c - 1) + u * s) * flat[k]) as Vec3;
  };
  return { up: turn(up), north: turn(f.north), east: turn(f.east) };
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

/** The closest you can zoom, in degrees from top to bottom. */
export const CLOSEST = 20;

export function zoomView(v: View, wheelDelta: number, closest = CLOSEST): View {
  return { ...v, fov: clamp(v.fov * Math.exp(wheelDelta * 0.001), closest, 100) };
}

/**
 * Turns towards a direction, rotating the horizon first if it is below the ground.
 * If it is still lower than `clear` degrees, the horizon is tipped until it isn't, so that no hill hides it.
 */
export function faceDirection(frame: Frame, d: Vec3, v: View, clear = 0): { frame: Frame; view: View } {
  let turned = toHorizon(frame, d).altitude < -0.01 ? opposite(frame) : frame;
  const { altitude } = toHorizon(turned, d);
  if (altitude < clear - 0.01) turned = raise(turned, d, clear - altitude);
  return { frame: turned, view: { ...v, ...toHorizon(turned, d) } };
}

/** The view while coming down to a place, from high in the sky at t = 0 to the view itself at t = 1. */
export function landingView(to: View, t: number): View {
  const left = (1 - t) ** 3;
  return {
    ...to,
    altitude: to.altitude + Math.max(0, Math.min(46, 80 - to.altitude)) * left,
    fov: to.fov + Math.min(24, 100 - to.fov) * left,
  };
}
