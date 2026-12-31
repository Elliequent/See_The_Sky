import { toGalactic } from '../src/dust.ts';
import { MAP_HEIGHT, MAP_WIDTH, spread, tintOf } from '../src/glow.ts';
import { cross, dot, normalise } from '../src/observer.ts';
import type { Vec3 } from '../src/observer.ts';
import type { Cell } from './fetch-galaxies.ts';
import type { GalaxyShape } from './galaxies.ts';
import { depthOf, seeded, towards } from './galaxy-maths.ts';

/** A point of light standing for many stars. */
export interface Lamp {
  /** Parsecs from the Sun, equatorial axes. */
  pos: Vec3;
  /** Where a star of absolute magnitude 0 gives 1. */
  light: number;
  colourIndex: number;
}

/** Parsecs. A lamp stands for stars spread around it, so being right beside one means little. */
const SOFTEST = 40;

/** The light of all the lamps as seen from a place, in the units and layout of glowMap. */
export function lampMap(lamps: Lamp[], place: Vec3): Float32Array {
  const sum = new Float32Array(3 * MAP_WIDTH * MAP_HEIGHT);
  for (const { pos, light, colourIndex } of lamps) {
    const g = toGalactic([pos[0] - place[0], pos[1] - place[1], pos[2] - place[2]]);
    const pc = Math.hypot(...g);
    if (pc === 0) continue;
    const column = Math.floor((Math.atan2(g[1], g[0]) / (2 * Math.PI) + 1) * MAP_WIDTH) % MAP_WIDTH;
    const row = Math.min(MAP_HEIGHT - 1, Math.floor((0.5 - Math.asin(Math.max(-1, Math.min(1, g[2] / pc))) / Math.PI) * MAP_HEIGHT));
    const amount = light * (10 / Math.max(pc, SOFTEST)) ** 2 * 1e4;
    tintOf(colourIndex).forEach((t, k) => (sum[3 * (row * MAP_WIDTH + column) + k] += amount * t));
  }
  return spread(sum);
}

/**
 * Our own galaxy, as others would see it. Nobody has, so this is a model: brightness from Licquia and others (2015), in
 * Bland-Hawthorn and Gerhard (2016), who also give the disc and bar; distance to the middle from GRAVITY (2019).
 */
export const MILKY_WAY = {
  absMag: -20.7, length: 2600, height: 300, toMiddle: 8178,
  bar: { half: 5000, angle: 28, height: 180 },
  /** Shares of the light. The bar's is its share of the stars; the arms' is a guess, from how other spirals look. */
  barShare: 0.25, armShare: 0.3,
  /** Colours: old stars in the bar, a mixture in the disc, young ones in the arms. Together about the published 0.73. */
  colours: { bar: 0.95, disc: 0.75, arms: 0.45 },
};

/** Spiral arms from Reid and others (2019): a bend at an angle and distance from the middle (kpc), and the pitch on each side. */
const ARMS: { bend: number; radius: number; before: number; after: number; width: number }[] = [
  { bend: 18, radius: 4.46, before: -1, after: 19.5, width: 0.14 },
  { bend: 23, radius: 4.91, before: 14.1, after: 12.1, width: 0.23 },
  { bend: 24, radius: 6.04, before: 17.1, after: 1, width: 0.27 },
  { bend: 9, radius: 8.26, before: 11.4, after: 11.4, width: 0.31 },
  { bend: 40, radius: 8.87, before: 10.3, after: 8.7, width: 0.35 },
  { bend: 18, radius: 12.24, before: 3, after: 9.4, width: 0.65 },
];
/** Degrees either way of the bend. The arms were only measured on our side of the Galaxy; past that they are carried on. */
const ARM_REACH = 200;
const REACHES = { from: 3000, to: 16_000 };
/** The arms were traced by newborn stars. Their light comes from older stars too, which have drifted further. */
const ARM_SPREAD = 2.2;

const [COLUMN_X, COLUMN_Y, COLUMN_Z] = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map(toGalactic);
/** Back from galactic axes to the catalogue's. */
const fromGalactic = (g: Vec3): Vec3 => [COLUMN_X, COLUMN_Y, COLUMN_Z].map((c) => c[0] * g[0] + c[1] * g[1] + c[2] * g[2]) as Vec3;
export const GALACTIC_CENTRE: Vec3 = towards(266.41684, -29.00781).map((v) => v * MILKY_WAY.toMiddle) as Vec3;

export function milkyWayLamps(count = 600_000): Lamp[] {
  const random = seeded('milky way');
  const M = MILKY_WAY;
  const total = 10 ** (-0.4 * M.absMag);
  const height = (h: number) => (random() < 0.5 ? 1 : -1) * -h * Math.log(1 - random());
  /** Distance from the middle in a disc that fades exponentially. */
  const outward = () => -M.length * Math.log((1 - random()) * (1 - random()));
  /** From the middle of the Galaxy: angle from the Sun's side, growing the way the Galaxy turns. */
  const at = (r: number, turn: number, z: number): Vec3 => {
    const g: Vec3 = [M.toMiddle - r * Math.cos(turn), r * Math.sin(turn), z];
    return fromGalactic(g);
  };
  const lamps: Lamp[] = [];
  const put = (share: number, colourIndex: number, make: () => Vec3) => {
    const n = Math.round(count * share);
    for (let i = 0; i < n; i++) lamps.push({ pos: make(), light: (total * share) / n, colourIndex });
  };

  put(1 - M.barShare - M.armShare, M.colours.disc, () => at(outward(), 2 * Math.PI * random(), height(M.height)));

  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  put(M.barShare, M.colours.bar, () => {
    // Denser and rounder towards the middle, long and thin further out.
    const core = random() < 0.5;
    const along = normal() * (core ? 700 : M.bar.half / 2);
    const side = normal() * (core ? 450 : 500);
    const angle = (M.bar.angle * Math.PI) / 180;
    // The near end of the bar is on the side the Galaxy turns towards us from: positive longitude.
    return fromGalactic([M.toMiddle - along * Math.cos(angle) + side * Math.sin(angle), along * Math.sin(angle) + side * Math.cos(angle), normal() * (core ? 400 : M.bar.height)]);
  });

  // Along each arm, as bright as the disc is there.
  const steps = ARMS.flatMap((arm) => Array.from({ length: 4 * ARM_REACH + 1 }, (_, i) => {
    const turn = arm.bend + (i - 2 * ARM_REACH) / 2;
    const pitch = turn < arm.bend ? arm.before : arm.after;
    const r = 1000 * arm.radius * Math.exp(-((turn - arm.bend) * Math.PI / 180) * Math.tan((pitch * Math.PI) / 180));
    const weight = Math.min(1, (2 * ARM_REACH - Math.abs(i - 2 * ARM_REACH)) / (0.7 * ARM_REACH)) * Math.min(1, Math.max(0, (r - REACHES.from) / 1500));
    return { r, weight, turn: (turn * Math.PI) / 180, width: 1000 * arm.width + 42 * (r / 1000 - arm.radius) };
  })).filter(({ r }) => r > REACHES.from && r < REACHES.to);
  const reach: number[] = [];
  let sum = 0;
  // An arm thins out at its ends.
  for (const s of steps) reach.push((sum += s.r * Math.exp(-s.r / M.length) * s.weight));
  put(M.armShare, M.colours.arms, () => {
    const pick = random() * sum;
    let [low, high] = [0, steps.length - 1];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (reach[middle] < pick) low = middle + 1;
      else high = middle;
    }
    const s = steps[low];
    return at(s.r + normal() * ARM_SPREAD * Math.max(120, s.width), s.turn + (random() - 0.5) * 0.01, height(100));
  });
  return lamps;
}

/** A sharper picture of one part of the sky, for our own galaxy seen from another. */
export interface Portrait {
  /** Unit vectors, equatorial axes: towards its middle, and to its right and top. */
  dir: Vec3;
  right: Vec3;
  up: Vec3;
  /** Tangent of the angle from its middle to its edge. */
  half: number;
  /** Pixels along each side. */
  side: number;
  /** Red, green and blue, as drawn, from the top left. */
  light: Float32Array;
}

const SIDE = 512;
/** Parsecs from the middle to the edge of the picture. */
const FRAME = 18_000;
/** As drawn, the brightest part. Everything fainter is brought up towards it, or the arms would be lost beside the bar. */
const TOP = 900;
const LIFT = 45;

/** Our galaxy from a place outside it. */
export function portraitFrom(place: Vec3): Portrait {
  const away = GALACTIC_CENTRE.map((v, k) => v - place[k]) as Vec3;
  const dir = normalise(away);
  // The Galaxy's own north is up.
  const north = fromGalactic([0, 0, 1]);
  const right = normalise(cross(dir, north));
  const up = cross(right, dir);
  const half = FRAME / Math.hypot(...away);
  const sum = new Float32Array(3 * SIDE * SIDE);
  for (const { pos, light, colourIndex } of milkyWayLamps(4_000_000)) {
    const d = pos.map((v, k) => v - place[k]) as Vec3;
    const depth = dot(d, dir);
    const x = Math.floor((dot(d, right) / depth / half + 1) * SIDE / 2);
    const y = Math.floor((1 - dot(d, up) / depth / half) * SIDE / 2);
    if (x < 0 || y < 0 || x >= SIDE || y >= SIDE) continue;
    tintOf(colourIndex).forEach((t, k) => (sum[3 * (y * SIDE + x) + k] += light * t));
  }
  let picture: Float32Array = sum;
  for (const step of [3, 3 * SIDE]) picture = soften(picture, step);
  let top = 0;
  const bright = (i: number) => 0.2126 * picture[i] + 0.7152 * picture[i + 1] + 0.0722 * picture[i + 2];
  for (let i = 0; i < picture.length; i += 3) top = Math.max(top, bright(i));
  for (let i = 0; i < picture.length; i += 3) {
    const b = bright(i);
    if (b === 0) continue;
    const drawn = (TOP * Math.asinh((LIFT * b) / top)) / Math.asinh(LIFT);
    // Fades out before the edge, so that the frame never shows.
    const r = Math.hypot(((i / 3) % SIDE) - SIDE / 2, Math.floor(i / 3 / SIDE) - SIDE / 2) / (SIDE / 2);
    const fade = Math.max(0, Math.min(1, (1 - r) / 0.25));
    for (let k = 0; k < 3; k++) picture[i + k] *= (drawn * fade) / b;
  }
  return { dir, right, up, half, side: SIDE, light: picture };
}

/** Blurs along rows or columns, to hide the separate lamps. */
function soften(from: Float32Array, step: number): Float32Array {
  const weights = [0.06, 0.24, 0.4, 0.24, 0.06];
  const to = new Float32Array(from.length);
  for (let i = 0; i < from.length; i++) weights.forEach((w, k) => (to[i] += w * (from[i + (k - 2) * step] ?? 0)));
  return to;
}

/**
 * A Magellanic Cloud's own light, from what Gaia recorded. The light of each cell is shared among lamps scattered over it
 * at the depths its stars would have. Cells near the place get many more, because they fill much of its sky.
 */
export function cloudLamps(g: GalaxyShape, cells: Cell[], place: Vec3, brighter: number): Lamp[] {
  const random = seeded(`${g.id} glow`);
  /** Half the width of a cell, in radians. */
  const wide = 0.115 * (Math.PI / 180);
  return cells.flatMap(({ dir, v, colourIndex }) => {
    const middle = dir.map((x) => x * g.distance) as Vec3;
    const near = Math.hypot(middle[0] - place[0], middle[1] - place[1], middle[2] - place[2]) < 1500;
    const count = near ? 1500 : 60;
    // From brightness seen on Earth to true brightness.
    const light = (brighter * 10 ** (-0.4 * (v - g.dimming - 5 * Math.log10(g.distance / 10)))) / count;
    const east = normalise(cross([0, 0, 1], dir));
    const north = cross(dir, east);
    return Array.from({ length: count }, (): Lamp => {
      const [a, b] = [(2 * random() - 1) * wide, (2 * random() - 1) * wide];
      const d = normalise(dir.map((x, k) => x + east[k] * a + north[k] * b) as Vec3);
      const pc = depthOf(g, (Math.atan2(d[1], d[0]) * 180) / Math.PI, (Math.asin(d[2]) * 180) / Math.PI, random);
      return { pos: d.map((x) => x * pc) as Vec3, light, colourIndex };
    });
  });
}
