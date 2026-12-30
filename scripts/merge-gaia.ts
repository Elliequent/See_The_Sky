import { NO_DISTANCE } from '../src/catalogue.ts';
import type { Catalogue } from '../src/catalogue.ts';

const DEG = Math.PI / 180;
const ARCSEC = DEG / 3600;

/** Where a named star appears in Gaia's year, and how bright, for recognising it there. */
export interface SkyPosition {
  ra: number;
  dec: number;
  mag: number;
  /** Stars that belong together share a group; -1 for none. */
  group: number;
}

export interface GaiaStars {
  count: number;
  ra: Float64Array;
  dec: Float64Array;
  /** Parsecs. */
  dist: Float32Array;
  /** Distance error as a fraction. */
  error: Float32Array;
  /** Apparent V magnitude. */
  v: Float32Array;
  /** B-V. */
  bv: Float32Array;
  id: BigUint64Array;
}

/** Gaia's published relation from its own magnitude and colour to V. */
export function gaiaToV(g: number, bpRp: number): number {
  const c = Number.isNaN(bpRp) ? 0.8 : Math.min(5, Math.max(-0.5, bpRp));
  return g + 0.02704 - 0.01424 * c + 0.2156 * c ** 2 - 0.01426 * c ** 3;
}

/** Typical colours of ordinary stars in both systems, after Pecaut and Mamajek (2013). */
const COLOURS = [
  [-0.6, -0.4], [-0.4, -0.3], [-0.12, -0.11], [0, 0], [0.38, 0.29], [0.59, 0.44], [0.82, 0.65], [0.98, 0.82],
  [1.41, 1.15], [1.84, 1.42], [2.5, 1.52], [3.35, 1.72], [5, 2.1],
];

export function gaiaToBV(bpRp: number): number {
  if (Number.isNaN(bpRp)) return NaN;
  const c = Math.min(COLOURS.at(-1)![0], Math.max(COLOURS[0][0], bpRp));
  const k = Math.max(1, COLOURS.findIndex(([x]) => x >= c));
  const [[x0, y0], [x1, y1]] = [COLOURS[k - 1], COLOURS[k]];
  return y0 + ((c - x0) / (x1 - x0)) * (y1 - y0);
}

/**
 * Gaia measures the colour of nearly every bright star. The few without one are mostly tight pairs whose distance
 * went wrong: almost all bright "stars" it puts within 5 parsecs, where we know every real one, are of this kind.
 */
export const believable = (v: number, bpRp: number) => !Number.isNaN(bpRp) || v > 11;

const CLOSE = 3 * ARCSEC;
/** Some nearby stars have rough old positions, so look further if the distance agrees. */
const WIDE = 60 * ARCSEC;
/** How far to look when the old distance is too rough to compare, and only brightness can tell. */
const ROUGH = 30 * ARCSEC;
const BAND = 0.05; // degrees

function separation(ra1: number, dec1: number, ra2: number, dec2: number): number {
  const a = Math.sin(((dec2 - dec1) * DEG) / 2) ** 2 + Math.cos(dec1 * DEG) * Math.cos(dec2 * DEG) * Math.sin(((ra2 - ra1) * DEG) / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Finds the named stars that may be within WIDE of a place in the sky. named[0] is the Sun and is left out. */
function neighbourhood(named: SkyPosition[]): (ra: number, dec: number) => number[] {
  // Sky divided into bands of declination, and each band into columns of about the same width.
  const columns = (band: number) => Math.max(1, Math.floor((360 * Math.cos(Math.min(90, Math.abs(band * BAND) + BAND) * DEG)) / BAND));
  const cells = new Map<number, number[]>();
  const wide = WIDE / DEG;
  for (let i = 1; i < named.length; i++) {
    const { ra, dec } = named[i];
    for (let band = Math.floor((dec - wide) / BAND); band <= Math.floor((dec + wide) / BAND); band++) {
      const n = columns(band);
      const spread = wide / Math.max(1e-6, Math.cos(Math.min(89.9999, Math.abs(dec) + wide) * DEG));
      const from = Math.floor(((ra - spread) / 360) * n);
      const to = Math.min(from + n - 1, Math.floor(((ra + spread) / 360) * n));
      for (let col = from; col <= to; col++) {
        const key = band * 10_000 + (((col % n) + n) % n);
        const list = cells.get(key);
        if (list) list.push(i);
        else cells.set(key, [i]);
      }
    }
  }

  return (ra, dec) => {
    const band = Math.floor(dec / BAND);
    const n = columns(band);
    return cells.get(band * 10_000 + (Math.floor((ra / 360) * n) % n)) ?? [];
  };
}

/** Parsecs from the Sun. Not a number where the distance is unknown, so that it agrees and disagrees with nothing. */
export function distancesOf(c: Catalogue): number[] {
  return Array.from({ length: c.count }, (_, i) => (c.flags[i] & NO_DISTANCE ? NaN : Math.hypot(c.x[i], c.y[i], c.z[i])));
}

/** For each named star, the row of the same star in Gaia, or -1. An error that is not a number means the distance was never given one. */
export function matchStars(named: SkyPosition[], distances: ArrayLike<number>, g: GaiaStars, errors: ArrayLike<number> = []): Int32Array {
  const near = neighbourhood(named);
  const pairs: { i: number; j: number; sep: number }[] = [];
  for (let j = 0; j < g.count; j++) {
    for (const i of near(g.ra[j], g.dec[j])) {
      const difference = Math.abs(named[i].mag - g.v[j]);
      if (difference > 1.5) continue;
      const sep = separation(named[i].ra, named[i].dec, g.ra[j], g.dec[j]);
      const agrees = Math.abs(distances[i] / g.dist[j] - 1) < 0.2;
      if ((sep < CLOSE && difference < 1) || (sep < WIDE && agrees) || (sep < ROUGH && difference < 0.3 && Number.isNaN(errors[i]))) pairs.push({ i, j, sep });
    }
  }
  // Closest pairs first, each star used once.
  pairs.sort((a, b) => a.sep - b.sep);
  const match = new Int32Array(named.length).fill(-1);
  const taken = new Set<number>();
  for (const { i, j } of pairs) {
    if (match[i] >= 0 || taken.has(j)) continue;
    match[i] = j;
    taken.add(j);
  }
  return match;
}

/** Closer than this, the old catalogues could not tell two stars apart at all. */
const SAME_SPOT = 1 * ARCSEC;
/** Closer than this, the old catalogues nearly always give one brightness for two stars. */
const BLENDED = 5 * ARCSEC;
/** Out to here they sometimes do, which shows when the brightness fits both stars together better than one. */
const MAYBE_BLENDED = 20 * ARCSEC;

const together = (a: number, b: number) => -2.5 * Math.log10(10 ** (-0.4 * a) + 10 ** (-0.4 * b));

/** Gaia stars whose light is already part of a named star beside them. Fainter than 5 magnitudes below, it adds under 1%. */
export function countedAlready(named: SkyPosition[], distances: ArrayLike<number>, g: GaiaStars, match: Int32Array): Set<number> {
  const near = neighbourhood(named);
  const taken = new Set(match);
  const out = new Set<number>();
  for (let j = 0; j < g.count; j++) {
    if (taken.has(j)) continue;
    for (const i of near(g.ra[j], g.dec[j])) {
      if (g.v[j] > named[i].mag + 5) continue;
      const sep = separation(named[i].ra, named[i].dec, g.ra[j], g.dec[j]);
      if (sep > MAYBE_BLENDED) continue;
      const alone = match[i] < 0 ? NaN : g.v[match[i]];
      const both = together(alone, g.v[j]);
      // Under a tenth of a magnitude the two cannot be told apart.
      const fitsBoth = alone - both > 0.1 && Math.abs(named[i].mag - both) < Math.abs(named[i].mag - alone);
      // An unknown distance (NaN) cannot rule a companion out.
      const elsewhere = Math.abs(distances[i] / g.dist[j] - 1) > 0.4;
      // Two such stars this close by chance are very rare. Gaia often gets one distance of a tight pair wrong.
      if (sep < BLENDED ? sep < SAME_SPOT || fitsBoth || !elsewhere : fitsBoth && !elsewhere) out.add(j);
    }
  }
  return out;
}

/** Beyond this many combined errors apart, one of two distances is simply wrong. */
const CONFLICT = 5;
/** Hipparcos measured stars brighter than this well. Gaia finds the brightest and closest pairs hard. */
const WELL_MEASURED = { mag: 9, error: 0.1 };

/** Gives named stars Gaia's distance where that is more exact. How bright they look from Earth does not change. */
export function applyMatches(c: Catalogue, sky: SkyPosition[], match: Int32Array, g: GaiaStars): void {
  const errorOf = (e: number) => (Number.isNaN(e) ? 0.2 : e); // not recorded: treat as poor
  const best = new Map<number, { dist: number; error: number; changed: boolean }>();
  const choices = sky.map((s, i) => {
    const known = (c.flags[i] & NO_DISTANCE) === 0;
    const own = { dist: known ? Math.hypot(c.x[i], c.y[i], c.z[i]) : 0, error: known ? errorOf(c.distError[i]) : Infinity, changed: false };
    const j = match[i];
    const apart = j >= 0 && known ? Math.abs(1 / own.dist - 1 / g.dist[j]) / Math.hypot(own.error / own.dist, g.error[j] / g.dist[j]) : 0;
    const keepOwn = apart > CONFLICT && s.mag < WELL_MEASURED.mag && c.distError[i] < WELL_MEASURED.error;
    const choice = j >= 0 && !keepOwn && g.error[j] < own.error ? { dist: g.dist[j], error: g.error[j], changed: true } : own;
    if (s.group >= 0 && choice.dist > 0) {
      const leader = best.get(s.group);
      if (!leader || choice.error < leader.error) best.set(s.group, choice);
    }
    return choice;
  });
  for (let i = 1; i < sky.length; i++) {
    const leader = best.get(sky[i].group);
    const choice = leader?.changed ? leader : choices[i];
    if (!choice.changed) continue;
    const known = (c.flags[i] & NO_DISTANCE) === 0;
    const old = Math.hypot(c.x[i], c.y[i], c.z[i]);
    const seen = known ? c.absMag[i] + 5 * Math.log10(old / 10) : c.absMag[i];
    const scale = choice.dist / old;
    c.x[i] *= scale;
    c.y[i] *= scale;
    c.z[i] *= scale;
    c.absMag[i] = seen - 5 * Math.log10(choice.dist / 10);
    c.distError[i] = choice.error;
    c.flags[i] &= ~NO_DISTANCE;
  }
}
