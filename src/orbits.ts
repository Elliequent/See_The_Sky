import type { Vec3 } from './observer.ts';

/** A star's orbit round the black hole, as astronomers publish it. */
export interface Orbit {
  name: string;
  /** Half the long axis, in arcseconds as seen from the Sun. */
  a: number;
  e: number;
  /** Tilt, direction of the rising node and angle from it to the closest point, in degrees. */
  i: number;
  node: number;
  peri: number;
  /** When it was closest, and how long it takes to go round, in years. */
  closest: number;
  period: number;
  /** Brightness in infrared, in magnitudes. */
  k: number;
  /** False for cool red stars. */
  hot: boolean;
}

/** Earth-Sun distances in a parsec. */
export const AU_PER_PC = 206_265;
const DEG = Math.PI / 180;

/** Where a star is on its orbit, from the black hole, in Earth-Sun distances: east, north and away from us. */
export function placeOn(o: Orbit, year: number, distance: number): Vec3 {
  const turns = (year - o.closest) / o.period;
  const mean = 2 * Math.PI * (turns - Math.round(turns));
  // Kepler's equation. Starting from the far side, these steps always settle.
  let angle = mean + Math.sign(mean) * 0.85 * o.e;
  for (let k = 0; k < 40; k++) angle -= (angle - o.e * Math.sin(angle) - mean) / (1 - o.e * Math.cos(angle));

  // An arcsecond at one parsec is one Earth-Sun distance.
  const size = o.a * distance;
  const along = size * (Math.cos(angle) - o.e);
  const across = size * Math.sqrt(1 - o.e * o.e) * Math.sin(angle);
  const [cn, sn] = [Math.cos(o.node * DEG), Math.sin(o.node * DEG)];
  const [cp, sp] = [Math.cos(o.peri * DEG), Math.sin(o.peri * DEG)];
  const [ci, si] = [Math.cos(o.i * DEG), Math.sin(o.i * DEG)];
  return [
    along * (sn * cp + cn * sp * ci) + across * (cn * cp * ci - sn * sp),
    along * (cn * cp - sn * sp * ci) - across * (cn * sp + sn * cp * ci),
    (along * sp + across * cp) * si,
  ];
}
