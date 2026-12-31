import type { Vec3 } from '../src/observer.ts';
import { cross, dot, normalise } from '../src/observer.ts';
import type { GalaxyShape } from './galaxies.ts';

export { seeded } from '../src/random.ts';

const DEG = Math.PI / 180;

/** Unit vector towards a place in the sky given in degrees. */
export function towards(ra: number, dec: number): Vec3 {
  const c = Math.cos(dec * DEG);
  return [c * Math.cos(ra * DEG), c * Math.sin(ra * DEG), Math.sin(dec * DEG)];
}

/** Unit vector across the sky at a position, at an angle from north through east. */
export function across(at: Vec3, angle: number): Vec3 {
  const east = normalise(cross([0, 0, 1], at));
  const north = cross(at, east);
  const [c, s] = [Math.cos(angle * DEG), Math.sin(angle * DEG)];
  return [north[0] * c + east[0] * s, north[1] * c + east[1] * s, north[2] * c + east[2] * s];
}

/** Straight up out of the galaxy's disc, on the side facing us. */
export function poleOf(g: GalaxyShape): Vec3 {
  const middle = towards(g.ra, g.dec);
  const near = across(middle, g.nearSide);
  const [c, s] = [Math.cos(g.tilt * DEG), Math.sin(g.tilt * DEG)];
  // The near edge leans towards us, so the pole leans away from it.
  return [-middle[0] * c - near[0] * s, -middle[1] * c - near[1] * s, -middle[2] * c - near[2] * s];
}

/** Parsecs to the middle of the disc along a line of sight. */
export function planeDistance(g: GalaxyShape, ra: number, dec: number): number {
  const pole = poleOf(g);
  return (g.distance * dot(towards(g.ra, g.dec), pole)) / dot(towards(ra, dec), pole);
}

/** Parsecs to a star seen at a position: scattered about the disc by the galaxy's published thickness. */
export function depthOf(g: GalaxyShape, ra: number, dec: number, random: () => number): number {
  const side = random() < 0.5 ? -1 : 1;
  const height = -g.thickness * Math.log(1 - random());
  return planeDistance(g, ra, dec) + (side * height) / Math.abs(dot(towards(ra, dec), poleOf(g)));
}
