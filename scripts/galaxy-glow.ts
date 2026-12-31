import { toGalactic } from '../src/dust.ts';
import { MAP_HEIGHT, MAP_WIDTH, spread, tintOf } from '../src/glow.ts';
import { cross, dot, normalise } from '../src/observer.ts';
import type { Vec3 } from '../src/observer.ts';
import type { Cell } from './fetch-galaxies.ts';
import type { GalaxyShape } from './galaxies.ts';
import { across, poleOf, seeded, towards } from './galaxy-maths.ts';

/** A point of light standing for many stars. */
export interface Lamp {
  /** Parsecs from the Sun, equatorial axes. */
  pos: Vec3;
  /** Where a star of absolute magnitude 0 gives 1. */
  light: number;
  colourIndex: number;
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

/** A galaxy's own light, smoothed out and laid flat as seen from the Sun. A square with the galaxy in the middle. */
export interface Veil {
  /** Points along each side, and parsecs between them. */
  side: number;
  step: number;
  /** Red, green and blue true brightness at each point, for each square parsec. */
  light: Float64Array;
}

const luminance = (a: ArrayLike<number>, i: number) => 0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2];

/** Which way things lie as seen from the Sun: towards the galaxy's middle, east, and north. */
function axesOf(g: GalaxyShape): [Vec3, Vec3, Vec3] {
  const middle = towards(g.ra, g.dec);
  return [middle, across(middle, 90), across(middle, 0)];
}

/** Adds light to a veil as a soft spot (its size in parsecs). */
function dab(v: Veil, x: number, y: number, size: number, light: number[]) {
  const middle = (v.side - 1) / 2;
  const [cx, cy, reach] = [x / v.step + middle, y / v.step + middle, Math.ceil((3 * size) / v.step)];
  const spot: [number, number][] = [];
  for (let j = Math.round(cy) - reach; j <= Math.round(cy) + reach; j++) {
    for (let i = Math.round(cx) - reach; i <= Math.round(cx) + reach; i++) {
      if (i < 0 || j < 0 || i >= v.side || j >= v.side) continue;
      spot.push([3 * (j * v.side + i), Math.exp(-((i - cx) ** 2 + (j - cy) ** 2) / (2 * (size / v.step) ** 2))]);
    }
  }
  const all = spot.reduce((n, [, w]) => n + w, 0) * v.step ** 2;
  for (const [at, w] of spot) for (let k = 0; k < 3; k++) v.light[at + k] += (light[k] * w) / all;
}

/** All the light of a galaxy, from its published brightness. */
export const lightOfWhole = (g: GalaxyShape) => 10 ** (-0.4 * (g.seen.v - g.dimming - 5 * Math.log10(g.distance / 10)));

/** How wide a spot stands for one cell of Gaia's light, in parsecs. */
const CELL_SPOT = 170;

/** A Magellanic Cloud's light: the pattern is what Gaia recorded, and the total brightness and colour are as published. */
export function cloudVeil(g: GalaxyShape, cells: Cell[]): Veil {
  const v: Veil = { side: 281, step: 45, light: new Float64Array(3 * 281 * 281) };
  const flux = cells.map((c) => {
    const visual = 10 ** (-0.4 * c.v);
    return { dir: c.dir, visual: visual > 0 ? visual : 0, blue: visual > 0 ? visual * 10 ** (-0.4 * (Number.isNaN(c.colourIndex) ? 0.6 : c.colourIndex)) : 0 };
  });
  // What is left at the faintest edge is stars of our own galaxy, which are spread over all of it.
  const faint = [...flux].sort((x, y) => x.visual - y.visual).slice(Math.floor(flux.length * 0.05), Math.floor(flux.length * 0.15));
  const [visual0, blue0] = [faint.reduce((n, c) => n + c.visual, 0) / faint.length, faint.reduce((n, c) => n + c.blue, 0) / faint.length];
  const own = flux.flatMap((c) => (c.visual > visual0 ? [{ dir: c.dir, visual: c.visual - visual0, blue: Math.max(0.2 * c.visual, c.blue - blue0) }] : []));
  const total = own.reduce((n, c) => n + c.visual, 0);
  const shift = g.seen.bv + 2.5 * Math.log10(own.reduce((n, c) => n + c.blue, 0) / total);
  const [middle, east, north] = axesOf(g);
  for (const c of own) {
    const ahead = dot(c.dir, middle);
    const light = (lightOfWhole(g) * c.visual) / total;
    dab(v, (g.distance * dot(c.dir, east)) / ahead, (g.distance * dot(c.dir, north)) / ahead, CELL_SPOT, tintOf(-2.5 * Math.log10(c.blue / c.visual) + shift).map((t) => t * light));
  }
  return v;
}

/** The light of a galaxy whose stars were only recorded in places, from its published profile: smooth, without arms. */
export function discVeil(g: GalaxyShape): Veil {
  const { length, bulge } = g.profile!;
  const v: Veil = { side: 401, step: length / 40, light: new Float64Array(3 * 401 * 401) };
  const pole = poleOf(g);
  const [middle, east, north] = axesOf(g);
  const flat = Math.abs(dot(middle, pole));
  const brightness = (r: number) => {
    const disc = Math.exp(-r / length);
    // Sérsic's profile, with the usual approximation for its constant.
    const b = bulge && 2 * bulge.index - 1 / 3;
    return [disc, bulge ? Math.exp(-b! * ((r / bulge.radius) ** (1 / bulge.index) - 1)) : 0];
  };
  const at: { i: number; parts: number[] }[] = [];
  const sums = [0, 0];
  for (let i = 0; i < v.side ** 2; i++) {
    const [x, y] = [((i % v.side) - 200) * v.step, (Math.floor(i / v.side) - 200) * v.step];
    // Where that line of sight meets the disc.
    const across = east.map((e, k) => e * x + north[k] * y) as Vec3;
    const depth = -dot(across, pole) / dot(middle, pole);
    const parts = brightness(Math.hypot(...across.map((c, k) => c + middle[k] * depth)));
    parts.forEach((p, k) => (sums[k] += p));
    at.push({ i, parts });
  }
  const shares = [1 - (bulge?.share ?? 0), bulge?.share ?? 0];
  const tint = tintOf(g.seen.bv);
  for (const { i, parts } of at) {
    const light = parts.reduce((n, p, k) => n + (sums[k] ? (shares[k] * p) / sums[k] : 0), 0) * lightOfWhole(g) / v.step ** 2;
    for (let k = 0; k < 3; k++) v.light[3 * i + k] = light * tint[k];
  }
  if (!(flat > 0.1)) throw new Error(`${g.name} is too nearly edge-on to draw like this`);
  return v;
}

/** Takes out the stars that are drawn one by one, so that no light is counted twice. */
export function without(g: GalaxyShape, v: Veil, stars: { count: number; x: Float64Array; y: Float64Array; z: Float64Array; absMag: Float32Array }): Veil {
  const drawn: Veil = { ...v, light: new Float64Array(v.light.length) };
  const [middle, east, north] = axesOf(g);
  for (let i = 0; i < stars.count; i++) {
    const p: Vec3 = [stars.x[i], stars.y[i], stars.z[i]];
    const scale = g.distance / dot(p, middle);
    const light = 10 ** (-0.4 * stars.absMag[i]);
    dab(drawn, dot(p, east) * scale, dot(p, north) * scale, CELL_SPOT, [light, light, light]);
  }
  const light = v.light.slice();
  for (let i = 0; i < light.length; i += 3) {
    const all = luminance(v.light, i);
    const left = all > 0 ? Math.max(0, 1 - drawn.light[i] / all) : 0;
    for (let k = 0; k < 3; k++) light[i + k] *= left;
  }
  return { ...v, light };
}

/** The light of a galaxy from a place inside it, in the units and layout of glowMap: added up along every line of sight. */
export function veilMap(g: GalaxyShape, v: Veil, place: Vec3): Float32Array {
  const sum = new Float32Array(3 * MAP_WIDTH * MAP_HEIGHT);
  const [middle, east, north] = axesOf(g);
  const pole = poleOf(g);
  const centre = middle.map((m) => m * g.distance) as Vec3;
  const half = (v.side - 1) / 2;
  const STRIDE = 0.08;
  for (let row = 0; row < MAP_HEIGHT; row++) {
    const lat = Math.PI / 2 - ((row + 0.5) / MAP_HEIGHT) * Math.PI;
    const area = Math.cos(lat) * (Math.PI / MAP_HEIGHT) * ((2 * Math.PI) / MAP_WIDTH);
    for (let column = 0; column < MAP_WIDTH; column++) {
      const lon = ((column + 0.5) / MAP_WIDTH) * 2 * Math.PI;
      const d = fromGalactic([Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]);
      const at = 3 * (row * MAP_WIDTH + column);
      const start = place.map((p, k) => p - centre[k]) as Vec3;
      // Everything needed along the line is a straight-line sum, so work out the start and the slope of each.
      const [x0, y0, z0, h0] = [dot(start, east), dot(start, north), dot(start, middle), dot(start, pole)];
      const [x1, y1, z1, h1] = [dot(d, east), dot(d, north), dot(d, middle), dot(d, pole)];
      for (let s = 3; s < 2 * half * v.step; s *= 1 + STRIDE) {
        const scale = g.distance / (g.distance + z0 + s * z1);
        const x = (x0 + s * x1) * scale / v.step + half;
        const y = (y0 + s * y1) * scale / v.step + half;
        if (!(x >= 0 && y >= 0 && x < v.side - 1 && y < v.side - 1)) continue;
        const [i, j] = [Math.floor(x), Math.floor(y)];
        const [fx, fy] = [x - i, y - j];
        // Light thins out above and below the disc. It was measured along our line of sight, which crosses the disc aslant.
        const thin = (Math.abs(dot(middle, pole)) / (2 * g.thickness)) * Math.exp(-Math.abs(h0 + s * h1) / g.thickness);
        // Light falls with distance squared, but the volume seen grows as fast, so only the length of each stride counts.
        const weight = thin * s * STRIDE * area * 100 * 1e4;
        const from = 3 * (j * v.side + i);
        for (let k = 0; k < 3; k++) {
          const [a, b, c, e] = [v.light[from + k], v.light[from + 3 + k], v.light[from + 3 * v.side + k], v.light[from + 3 * v.side + 3 + k]];
          sum[at + k] += weight * ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy);
        }
      }
    }
  }
  return spread(sum);
}
