import { dimming } from './dust.ts';
import type { Dust } from './dust.ts';
import type { Star } from './explore.ts';
import { MAG_LIMIT } from './sky.ts';
import { cross, dot, normalise } from './observer.ts';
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
  /** Drawn as a picture of its own, not as a soft patch. */
  pictured?: boolean;
}

/** Our own galaxy, as seen from others. */
export const MILKY_WAY_PATCH: Patch = {
  id: 'milky-way', name: 'The Milky Way', kind: 'galaxy', what: 'Our own galaxy. The Sun is in there, too faint to see',
  // Its middle, 8,178 parsecs away (GRAVITY Collaboration, 2019).
  pos: [-447, -7138.1, -3965.7], long: 15_000, wide: 15_000, tilt: 0, light: 10 ** (0.4 * 20.7), pictured: true,
  source: 'Drawn from a published model of its shape, because nobody has seen it from outside. Its arms are the least certain part.',
};

/** What can be seen from our galaxy, or from another, which has only its own stars and glow. */
export function patchesFrom(all: Patch[], galaxy: string | null): Patch[] {
  if (galaxy === null) return all;
  return [...all.filter((p) => p.kind === 'galaxy' && p.name !== galaxy), MILKY_WAY_PATCH];
}

export type Group = 'clusters' | 'nebulae' | 'stars' | 'wonders' | 'galaxies';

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
  /** Where you stand, or null to look from wherever you are in our galaxy. */
  star: Star | null;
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

/** The Milky Way's glow is drawn this many times brighter than measured: gently, so that it doesn't outshine the nebulae. */
export const GLOW_BOOST = 1.5;
/** Faint patches are drawn this many times brighter than measured. Bright patches are held back (BRIGHTEST), and the app says so. */
export const BOOST = 3;
/** A small nebula fainter than this can't be seen even when turned up. */
export const FAINTEST = MAG_LIMIT + 2.5 * Math.log10(BOOST);

const DEG = Math.PI / 180;
/** With a half-length past this (radians) a nebula is all around, not something to point at. */
export const SURROUNDS = 60 * DEG;
/** The eye blurs anything smaller to about this size. */
const SMALLEST = 0.2 * DEG;

const BRIGHTEST = 400;
/** Brightness as drawn. Very bright patches are held back, so that the stars in front of them still show. */
export const shownStrength = (measured: number) => (BOOST * measured) / (1 + (BOOST * measured) / BRIGHTEST);

/** Drawn fainter than this, a patch is lost against the sky. */
const NOTICEABLE = 15;
/** Whether there is something in one part of the sky to click on. */
export const canPointAt = (p: PatchLook) => p.long <= SURROUNDS && shownStrength(p.strength) >= NOTICEABLE;

/** Colours of the patches, before they are made equally bright. */
const TINTS: Record<Kind, Vec3> = {
  gas: [1.6, 0.74, 0.98],
  dust: [0.75, 0.95, 1.5],
  shell: [0.6, 1.15, 1.1],
  galaxy: [1, 1, 1],
};

/** A patch as drawn: brightest in the middle, fading as exp(-2 (distance / half-length)²). */
export interface PatchLook {
  /** Unit vectors, equatorial axes: towards its middle, and along its length. */
  dir: Vec3;
  axis: Vec3;
  /** Half-length and half-width in radians. Past half a turn, it surrounds you. */
  long: number;
  wide: number;
  /** Brightness in the middle, in the units of the glow. */
  strength: number;
  tint: Vec3;
  /** Already drawn some other way, but still something to click on. */
  pictured?: boolean;
}

export function lookOf(p: Patch, place: Vec3, dust: Dust): PatchLook {
  const away: Vec3 = [p.pos[0] - place[0], p.pos[1] - place[1], p.pos[2] - place[2]];
  const exact = Math.hypot(...away);
  const fromSun = normalise(p.pos);
  const dir = exact === 0 ? fromSun : normalise(away);

  // Which way it is long was measured from the Sun. From elsewhere, keep the same line in space.
  const north = normalise(Math.abs(fromSun[2]) > 0.9999 ? [1, 0, 0] : [-fromSun[2] * fromSun[0], -fromSun[2] * fromSun[1], 1 - fromSun[2] ** 2]);
  const east = cross(north, fromSun);
  const [c, s] = [Math.cos(p.tilt * DEG), Math.sin(p.tilt * DEG)];
  const line: Vec3 = [north[0] * c + east[0] * s, north[1] * c + east[1] * s, north[2] * c + east[2] * s];
  const flat = (v: Vec3): Vec3 => {
    const along = dot(v, dir);
    return [v[0] - along * dir[0], v[1] - along * dir[1], v[2] - along * dir[2]];
  };
  // Seen end on, any direction will do.
  const [first, second, third] = [flat(line), flat(cross(line, fromSun)), flat(fromSun)];
  const axis = normalise([first, second, third].find((v) => Math.hypot(...v) > 0.01)!);

  // Standing in the middle of it, it is all around, at no particular distance.
  const pc = Math.max(exact, p.long / 5);
  const size = (parsecs: number) => Math.min(2 * Math.PI, Math.max(SMALLEST, parsecs / pc));
  const light = p.light * (10 / pc) ** 2 * 10 ** (-0.4 * dimming(dust, place, p.pos));
  const [long, wide] = [size(p.long), size(p.wide)];
  // Surface brightness doesn't change with distance, so this uses the true size unless the eye blurs it.
  const area = (Math.PI * Math.max(SMALLEST, p.long / pc) * Math.max(SMALLEST, p.wide / pc)) / 2 / DEG ** 2;
  const hidden = p.long / pc < SMALLEST && light < 10 ** (-0.4 * FAINTEST);
  const [r, g, b] = TINTS[p.kind];
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return { dir, axis, long, wide, strength: hidden ? 0 : (light * 1e4) / area, tint: [r / l, g / l, b / l], ...(p.pictured && { pictured: true }) };
}
