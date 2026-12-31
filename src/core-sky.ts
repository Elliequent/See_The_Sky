import type { AwaySet } from './away.ts';
import type { StarName } from './catalogue.ts';
import { MAP_HEIGHT, MAP_WIDTH } from './glow.ts';
import { cross, dot, normalise } from './observer.ts';
import type { Vec3 } from './observer.ts';
import { AU_PER_PC, placeOn } from './orbits.ts';
import type { Orbit } from './orbits.ts';
import { seeded } from './random.ts';
import { apparentMag } from './sky.ts';
import type { Sky } from './sky.ts';

/** The middle of our galaxy, as a star set and in the list of places. */
export const CORE = 'core/s301';
/** Parsecs from the Sun to the black hole: GRAVITY Collaboration (2022). */
export const CORE_PC = 8277;
/** When S301 was closest to it. */
export const CORE_YEAR = 2023.126;
/** Towards the black hole, Sagittarius A*. */
const [RA, DEC] = [266.41684, -29.00781].map((v) => (v * Math.PI) / 180);
const TOWARDS: Vec3 = [Math.cos(DEC) * Math.cos(RA), Math.cos(DEC) * Math.sin(RA), Math.sin(DEC)];
/** Where it is, in parsecs from the Sun. */
export const HOLE = TOWARDS.map((v) => v * CORE_PC) as Vec3;

/** The size of a black hole 4.297 million times as heavy as the Sun, in Earth-Sun distances. */
const SIZE = 0.08483;
/** The black disc as seen from `away` Earth-Sun distances, in radians from its middle to its edge. */
export const holeRadius = (away: number) => (Math.sqrt(27) * SIZE) / 2 / away;
/** How far from its middle the light of a star straight behind it arrives, in radians. */
export const bendRadius = (away: number) => Math.sqrt((2 * SIZE) / away);

/** Only simulated stars brighter than this are drawn one by one, about 200,000. The sky here is too bright for eyes to see much fainter ones. */
export const CUT = -0.7;
/** Stars near the Sun in ten thousand cubic parsecs, for each step in absolute magnitude from -3, and their colours. */
const FROM = -3;
const MIX = [0.0002, 0.003, 0.03, 0.25, 1.2, 3.4, 9, 16, 24, 32, 38, 32, 38];
const COLOUR = [-0.15, 0.6, 1.2, 1.15, 1.05, 1.0, 0.45, 0.5, 0.6, 0.7, 0.9, 1.1, 1.3];
/** That space holds 400 times the mass of the Sun. */
const PER_SUN = 1 / 400;
/** Surveys find few bright giants closer in than this, in parsecs. */
const FEW_GIANTS = 0.3;
const GIANT = 1;

/** The measured crowding: 26 million Suns a cubic parsec at 0.01 parsecs, falling as distance to the power -1.13, then faster from 3 parsecs. */
const SLOPE = 3 - 1.13;
const WITHIN_ONE = (4 * Math.PI * 2.6e7 * 0.01 ** 1.13) / SLOPE;
const BREAK = 3;
const REACH = 12;
/** The mass of all the stars within so many parsecs, in Suns. */
const massWithin = (pc: number) => (pc < BREAK ? WITHIN_ONE * pc ** SLOPE : WITHIN_ONE * BREAK ** SLOPE * (1 + SLOPE * Math.log(pc / BREAK)));
/** The other way round. */
function reachOf(mass: number): number {
  const inner = massWithin(BREAK);
  return mass < inner ? (mass / WITHIN_ONE) ** (1 / SLOPE) : BREAK * Math.exp((mass / inner - 1) / SLOPE);
}

/** How a star at an angle from the hole is seen: the angles and brightening of its two images. Angles past the hole are negative. */
function images(b: number, ring: number): { at: number; gain: number }[] {
  // Weaker towards the far side of the sky, where light turns by the cotangent of half the angle.
  const strength = ring * ring * (b < 1e-6 ? 1 : b / 2 / Math.tan(b / 2));
  const root = Math.sqrt(b * b + 4 * strength);
  const u = Math.max(1e-3, b / Math.sqrt(Math.max(1e-12, strength)));
  const total = (u * u + 2) / (2 * u * Math.sqrt(u * u + 4));
  return [{ at: (b + root) / 2, gain: total + 0.5 }, { at: (b - root) / 2, gain: total - 0.5 }];
}
const brightened = (mag: number, gain: number) => mag - 2.5 * Math.log10(gain);

/** The sky with its light bent by a black hole in a direction, `away` Earth-Sun distances off. */
export function bend(sky: Sky, hole: Vec3, away: number, faintest = Infinity): Sky {
  const [ring, dark] = [bendRadius(away), holeRadius(away)];
  const row: number[] = [];
  const source: number[] = [];
  const dir: number[] = [];
  const mag: number[] = [];
  const colour: number[] = [];
  for (let k = 0; k < sky.count; k++) {
    const d: Vec3 = [sky.dir[3 * k], sky.dir[3 * k + 1], sky.dir[3 * k + 2]];
    const c = dot(d, hole);
    const side = Math.hypot(d[0] - c * hole[0], d[1] - c * hole[1], d[2] - c * hole[2]);
    for (const { at, gain } of images(Math.atan2(side, c), ring)) {
      if (!(gain > 0) || Math.abs(at) < dark) continue;
      const m = brightened(sky.mag[k], gain);
      if (m > faintest) continue;
      const [along, out] = [Math.cos(at), side < 1e-9 ? 0 : Math.sin(at) / side];
      for (let j = 0; j < 3; j++) dir.push(hole[j] * along + (d[j] - c * hole[j]) * out);
      row.push(sky.row[k]);
      source.push(sky.source[k]);
      mag.push(m);
      colour.push(sky.colourIndex[k]);
    }
  }
  return {
    ...sky, count: row.length, source: Uint8Array.from(source), row: Uint32Array.from(row),
    dir: Float32Array.from(dir), mag: Float32Array.from(mag), colourIndex: Float32Array.from(colour),
  };
}

/** The real stars where their orbits put them, then simulated ones as crowded as surveys measure. Always the same for the same number. */
export function coreStars(orbits: Orbit[], seed: number): AwaySet {
  const random = seeded(`core ${seed}`);
  const [x, y, z, absMag, colour]: number[][] = [[], [], [], [], []];
  const add = (p: Vec3, m: number, c: number) => {
    x.push(p[0]);
    y.push(p[1]);
    z.push(p[2]);
    absMag.push(m);
    colour.push(c);
  };
  const east = normalise(cross([0, 0, 1], TOWARDS));
  const north = cross(TOWARDS, east);
  for (const o of orbits) {
    const [e, n, f] = placeOn(o, CORE_YEAR, CORE_PC).map((v) => v / AU_PER_PC);
    // Infrared brightness, without the distance (14.59) and dust (2.42) in between, turned into visible by the kind of star.
    // The hot ones too faint for that are like S301, a little hotter than the Sun.
    const [bluer, c] = !o.hot ? [2.7, 1.15] : o.k > 18.5 ? [0.9, 0.35] : [-0.6, -0.2];
    add([0, 1, 2].map((k) => HOLE[k] + e * east[k] + n * north[k] + f * TOWARDS[k]) as Vec3, o.k - 14.59 - 2.42 + bluer, c);
  }
  const names: StarName[] = orbits.map(({ name }) => ({ name, aliases: [] }));

  /** How far off a kind of star can be seen, and its spot and brightness. */
  const seenTo = (kind: number, faintest: number) => Math.min(REACH, 10 ** ((faintest - (FROM + kind) + 5) / 5));
  const about = (kind: number) => COLOUR[kind] + 0.25 * (random() - 0.5);
  const missing = (m: number, pc: number) => m < GIANT && pc < FEW_GIANTS;
  MIX.forEach((share, kind) => {
    const mass = massWithin(seenTo(kind, CUT));
    for (let n = Math.round(share * PER_SUN * mass); n > 0; n--) {
      const pc = reachOf(random() * mass);
      const m = FROM + kind + random();
      const up = 2 * random() - 1;
      const round = 2 * Math.PI * random();
      if (missing(m, pc) || apparentMag(m, pc) > CUT) continue;
      const flat = pc * Math.sqrt(1 - up * up);
      add([HOLE[0] + flat * Math.cos(round), HOLE[1] + flat * Math.sin(round), HOLE[2] + pc * up], m, about(kind));
    }
  });

  // Fainter stars behind the hole, which its gravity brightens enough to show.
  const at: Vec3 = [x[0], y[0], z[0]];
  const gap: Vec3 = [HOLE[0] - at[0], HOLE[1] - at[1], HOLE[2] - at[2]];
  const hole = normalise(gap);
  const ring = bendRadius(Math.hypot(...gap) * AU_PER_PC);
  const right = normalise(cross(hole, Math.abs(hole[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const above = cross(hole, right);
  const wide = 1 - Math.cos(3 * ring);
  MIX.forEach((share, kind) => {
    const mass = massWithin(seenTo(kind, CUT + 5));
    for (let n = Math.round((share * PER_SUN * mass * wide) / 2); n > 0; n--) {
      const pc = reachOf(random() * mass);
      const m = FROM + kind + random();
      const c = 1 - random() * wide;
      const round = 2 * Math.PI * random();
      const mag = apparentMag(m, pc);
      if (missing(m, pc) || mag <= CUT || brightened(mag, images(Math.acos(c), ring)[0].gain) > CUT) continue;
      const out = Math.sqrt(1 - c * c);
      add([0, 1, 2].map((k) => at[k] + pc * (hole[k] * c + out * (right[k] * Math.cos(round) + above[k] * Math.sin(round)))) as Vec3, m, about(kind));
    }
  });

  const count = x.length;
  return {
    id: CORE, count, names, x: Float64Array.from(x), y: Float64Array.from(y), z: Float64Array.from(z),
    absMag: Float32Array.from(absMag), colourIndex: Float32Array.from(colour), distError: new Float32Array(count).fill(NaN),
    simulated: new Uint8Array(count).fill(1, orbits.length), ids: new BigUint64Array(count),
  };
}

/** Which way the black hole is from the first star, and how many Earth-Sun distances off. */
export function holeFrom(s: AwaySet): { dir: Vec3; away: number } {
  const gap: Vec3 = [HOLE[0] - s.x[0], HOLE[1] - s.y[0], HOLE[2] - s.z[0]];
  return { dir: normalise(gap), away: Math.hypot(...gap) * AU_PER_PC };
}

/** What is seen from the first star, with its light bent round the hole. There is no map of the dust here, and little in so short a way. */
export function coreSky(s: AwaySet): Sky {
  const count = s.count - 1;
  const dir = new Float32Array(3 * count);
  const mag = new Float32Array(count);
  for (let k = 0; k < count; k++) {
    const d = [s.x[k + 1] - s.x[0], s.y[k + 1] - s.y[0], s.z[k + 1] - s.z[0]];
    const pc = Math.hypot(...d);
    dir.set(d.map((v) => v / pc), 3 * k);
    mag[k] = apparentMag(s.absMag[k + 1], pc);
  }
  const hole = holeFrom(s);
  return bend({
    sources: [s], count, source: new Uint8Array(count), row: Uint32Array.from({ length: count }, (_, k) => k + 1),
    dir, mag, colourIndex: s.colourIndex.slice(1), omittedNoDistance: 0, omittedCoincident: 0,
  }, hole.dir, hole.away, CUT);
}

/** Eyes used to so bright a sky. The faintest star drawn here looks like the faintest in a dark sky, and the brightest like glaring planets. */
export const shownMag = (m: number) => (m > CUT - 10.2 ? 6.3 + (m - CUT) * 0.72 : -1.044 + (m - CUT + 10.2) * 1.15);

/** The light of the stars too faint to draw one by one, with thin clouds. Laid out as glowMap does. */
export function coreGlow(): Float32Array {
  const glow = new Float32Array(3 * MAP_WIDTH * MAP_HEIGHT);
  for (let j = 0; j < MAP_HEIGHT; j++) {
    const b = (0.5 - (j + 0.5) / MAP_HEIGHT) * Math.PI;
    for (let i = 0; i < MAP_WIDTH; i++) {
      const l = ((i + 0.5) / MAP_WIDTH) * 2 * Math.PI;
      const cloud = Math.sin(3 * l + 4 * b) * Math.cos(2 * l - 5 * b) + 0.6 * Math.sin(7 * l - 6 * b + 1) * Math.cos(5 * l + 9 * b) + 0.35 * Math.sin(15 * l + 11 * b);
      const light = 82 + 190 * Math.exp(-((b / 0.3) ** 2)) + 20 * cloud * (1 + 1.6 * Math.exp(-((b / 0.4) ** 2)));
      glow.set([light, 0.84 * light, 0.74 * light], 3 * (j * MAP_WIDTH + i));
    }
  }
  return glow;
}
