import type { Vec3 } from '../src/observer.ts';
import { cross, dot, normalise } from '../src/observer.ts';
import type { GalaxyShape } from './galaxies.ts';

const DEG = Math.PI / 180;

/** Random numbers from 0 up to 1 that are always the same for the same text. */
export function seeded(text: string): () => number {
  let h = 0x811c9dc5;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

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
