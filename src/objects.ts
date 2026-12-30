import type { Star } from './explore.ts';
import type { Vec3 } from './observer.ts';

/** Glowing gas, dust lit by stars, gas thrown off by a dying star, or a galaxy. */
export type Kind = 'gas' | 'dust' | 'shell' | 'galaxy';

/** A nebula or galaxy, drawn as a soft patch. */
export interface Patch {
  id: string;
  name: string;
  kind: Kind;
  what: string;
  /** Parsecs from the Sun, equatorial axes. */
  pos: Vec3;
  /** Half its length and half its width, in parsecs. */
  long: number;
  wide: number;
  /** Which way it is long, as seen from the Sun: degrees from north through east. */
  tilt: number;
  /** True brightness, where a star of absolute magnitude 0 gives 1. */
  light: number;
  source: string;
}

export type Group = 'clusters' | 'nebulae' | 'stars' | 'wonders';

export interface Landmark {
  id: string;
  group: Group;
  name: string;
  /** In the list of places. */
  text: string;
  /** On arrival. */
  note: string;
  /** What to look at, or null if you are standing on it. */
  pos: Vec3 | null;
  star: Star;
  /** Parsecs from the star to the landmark. */
  off: number;
  /** The patch it belongs to, if it can be drawn. */
  patch: string | null;
  source: string;
}

export interface Objects {
  patches: Patch[];
  landmarks: Landmark[];
}
