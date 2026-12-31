import { originOf, shareText, simulatedShare } from './away.ts';
import { NO_DISTANCE } from './catalogue.ts';
import type { Catalogue, StarRef, StarSet } from './catalogue.ts';
import { CORE } from './core-sky.ts';
import { dimming } from './dust.ts';
import type { Dust } from './dust.ts';
import type { Patch } from './objects.ts';
import type { Vec3 } from './observer.ts';
import { AU_PER_PC } from './orbits.ts';
import { MAG_LIMIT, apparentMag, isSun } from './sky.ts';
import type { Sky } from './sky.ts';

export const LY_PER_PC = 3.26156;
const EDGE_PC = 1000;
/** From here on, the end of the data is close enough to show in the sky. */
const EDGE_ZONE_PC = 750;
/** Rounded as the star files round it, so that exactly 20% still counts. */
const MAX_ERROR = Math.fround(0.2);

export const SUGGESTED = [
  'Sol', 'Rigil Kentaurus', 'Sirius', 'Vega', 'Polaris', 'Alcyone', 'Betelgeuse', 'Rigel', 'Antares', 'Deneb',
];

export type Refusal = 'too-far' | 'too-uncertain' | 'no-distance' | 'other-galaxy';

/** One star, wherever it is filed. */
export interface Star extends StarRef {
  /** Null for the millions of stars known only by a number. */
  name: string | null;
  /** Parsecs from the Sun, or only a direction if the distance is unknown. */
  pos: Vec3;
  hasDistance: boolean;
  /** True brightness, or brightness from Earth if the distance is unknown. */
  absMag: number;
  colourIndex: number;
  distError: number;
  /** Only for a star in another galaxy. */
  away?: { simulated: boolean; number: string };
}

export const isAway = (s: Star) => s.away !== undefined;

/** Beside our galaxy's black hole, where nearly every star is simulated. */
export const isCore = (s: Star) => s.source === CORE;

export function starAt(set: StarSet, row: number): Star {
  const away = originOf(set, row);
  return {
    ...(away && { away }),
    source: set.id,
    row,
    name: set.names?.[row]?.name ?? null,
    pos: [set.x[row], set.y[row], set.z[row]],
    hasDistance: !set.flags || (set.flags[row] & NO_DISTANCE) === 0,
    absMag: set.absMag[row],
    colourIndex: set.colourIndex[row],
    distError: set.distError[row],
  };
}

/** A number that is always the same for the same star, which settles how its horizon lies. */
export function seedOf({ source, row }: StarRef): number {
  if (source === 'named') return row;
  let h = row;
  for (const ch of source) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
  return h;
}

const fromSun = (s: Star) => Math.hypot(...s.pos);
const between = (a: Star, b: Star) => Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);

export function canVisit(s: Star): true | Refusal {
  if (isAway(s)) return 'other-galaxy';
  if (!s.hasDistance) return 'no-distance';
  if (fromSun(s) > EDGE_PC) return 'too-far';
  if (s.distError > MAX_ERROR) return 'too-uncertain';
  return true;
}

/** Which way the data runs out: away from the Sun. Null while the edge is still far off. */
export function edgeDirection(host: Vec3): Vec3 | null {
  const pc = Math.hypot(...host);
  return pc < EDGE_ZONE_PC ? null : [host[0] / pc, host[1] / pc, host[2] / pc];
}

/** The same for whoever is standing by a star. Another galaxy is not on our map at all. */
export const edgeFrom = (host: Star) => (isAway(host) ? null : edgeDirection(host.pos));

function magnitudeFrom(host: Star, s: Star, dust: Dust): number {
  return s.hasDistance ? apparentMag(s.absMag, between(host, s)) + dimming(dust, host.pos, s.pos) : s.absMag;
}

/** Ignores case, accents, spaces, hyphens and apostrophes. */
function simplify(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\s'’\-\u0300-\u036f]/g, '');
}

export function search(c: Catalogue, dust: Dust, query: string, limit = 8): number[] {
  const wanted = simplify(query);
  if (!wanted) return [];
  const found: { i: number; rank: number }[] = [];
  c.names.forEach(({ name, aliases }, i) => {
    let rank = 3;
    for (const n of [name, ...aliases]) {
      const simple = simplify(n);
      const at = simple.indexOf(wanted);
      if (at < 0) continue;
      rank = Math.min(rank, at > 0 ? 2 : simple.length > wanted.length ? 1 : 0);
    }
    if (rank < 3) found.push({ i, rank });
  });
  // Equal matches: the star that is brighter from Earth comes first.
  const sun = starAt(c, 0);
  const brightness = (i: number) => (i === 0 ? -Infinity : magnitudeFrom(sun, starAt(c, i), dust));
  return found
    .map((f) => ({ ...f, mag: brightness(f.i) }))
    .sort((a, b) => a.rank - b.rank || a.mag - b.mag || a.i - b.i)
    .slice(0, limit)
    .map((f) => f.i);
}

export function surprise(c: Catalogue, random: () => number): number {
  const start = Math.floor(random() * c.count);
  for (let k = 0; k < c.count; k++) {
    const i = (start + k) % c.count;
    if (canVisit(starAt(c, i)) === true) return i;
  }
  return 0;
}

export type GlowState = 'working' | 'shown' | 'failed';

export function statusText(host: Star, sky: Sky, glow: GlowState, objectsLoaded: boolean): { status: string; simulated: string; rest: string | null; notes: string[] } {
  const { headline: simulated, rest } = shareText(simulatedShare(sky), isAway(host));
  const complete = (status: string) => `${status} The ground is imagined.${objectsLoaded ? '' : ' Nebulae and galaxies could not be loaded.'}`;
  if (isCore(host)) {
    return {
      status: 'Mostly simulated sky. The ground is imagined.', simulated,
      rest: 'Only the brightest 40 or so close to the black hole are real.',
      notes: [
        'How crowded the stars are is measured. Which star is where is simulated, except for those whose orbits are known.',
        'The glow stands for the simulated light of stars too faint to draw one by one.',
        'The ring of gas is real, but it shines mostly in radio waves, so your eyes would not see it like this.',
        'You see the sky as it was in early 2023, when S301 was closest to the black hole.',
      ],
    };
  }
  if (isAway(host)) {
    const drawn = !/^away\/[ls]mc-/.test(host.source);
    return {
      status: complete('Partly simulated sky, with its glow and colours turned up.'), simulated, rest,
      notes: [
        'The stars are placed at estimated depths, so their patterns are not the true ones.',
        'Dust in this galaxy is taken to be the same everywhere, because it has not been mapped in depth.',
        ...(drawn ? ['The glow is drawn from this galaxy\'s published shape and brightness, without its spiral arms.'] : []),
        // Both places in Triangulum are near a side of the area Hubble covered.
        ...(host.source.startsWith('away/m33-') ? ['Hubble\'s pictures end not far from here, so some fainter stars on one side are missing.'] : []),
      ],
    };
  }
  const home = isSun(host);
  const notes: string[] = [];
  if (!home) {
    const error = host.distError;
    notes.push(Number.isNaN(error)
      ? 'Distance uncertainty not recorded for this star.'
      : `Distance to this star is ${uncertainty(host)}.`);
  }
  // From the Sun, a star's direction and brightness are right however uncertain its distance.
  const poor = home ? 0 : sky.row.reduce((n, i, k) => n + (sky.sources[sky.source[k]].distError[i] > MAX_ERROR ? 1 : 0), 0);
  if (poor > 0) {
    notes.push(`${poor} star${poor === 1 ? '' : 's'} here have poorly known distances, so their places are approximate.`);
  }
  if (sky.omittedNoDistance > 0) {
    notes.push(`${sky.omittedNoDistance} stars visible from Earth are left out because their distance is unknown.`);
  }
  if (sky.omittedCoincident > 0) {
    const n = sky.omittedCoincident;
    notes.push(`${n} companion${n === 1 ? ' is' : 's are'} left out: too close to this star for the catalogue to say where.`);
  }
  const nearEdge = edgeDirection(host.pos) !== null;
  if (nearEdge) notes.push('Bright stars are reliable here, but which dim stars are close by is only approximate.');
  const where = nearEdge ? 'Near the edge of the map' : 'Measured sky';
  const status = {
    working: `${where}. Adding the Milky Way's glow…`,
    shown: `${where}, with its glow and colours turned up.`,
    failed: `${where}. The Milky Way's glow could not be loaded.`,
  }[glow];
  return { status: complete(status), simulated, rest, notes };
}

export function formatDistance(pc: number): string {
  const ly = pc * LY_PER_PC;
  if (ly < 0.1) return `${Math.round(pc * AU_PER_PC).toLocaleString('en')} times the Earth–Sun distance`;
  if (ly >= 1e6) return `${(ly / 1e6).toFixed(1)} million light-years`;
  return `${ly < 100 ? ly.toFixed(1) : Math.round(ly).toLocaleString('en')} light-years`;
}

function uncertainty(s: Star): string {
  if (!Number.isFinite(s.distError)) return 'very uncertain';
  if (s.distError < 0.005) return 'uncertain by less than 1%';
  return `uncertain by about ${Math.round(s.distError * 100)}%, or ${formatDistance(fromSun(s) * s.distError)}`;
}

function sourceText(host: Star, s: Star): string {
  if (s.away) return s.away.simulated ? 'Simulated star' : isCore(s) ? 'Real star, on a measured orbit' : 'Real star, estimated depth';
  const source = s.name === null ? 'Gaia DR4 catalogue' : 'HYG, Hipparcos and Gaia catalogues';
  if (!s.hasDistance) return `Direction and brightness measured, distance unknown (${source}).`;
  if (isSun(s)) return `Position and brightness measured (${source}).`;
  const error = s.distError;
  if (Number.isNaN(error)) return `Position and brightness measured; distance uncertainty is not recorded (${source}).`;
  const amount = uncertainty(s);
  if (error > MAX_ERROR && !isSun(host)) {
    return `A real star, but its distance is ${amount}, so its place and brightness in this sky are approximate (${source}).`;
  }
  return `${isSun(host) ? 'Direction' : 'Position'} and brightness measured; distance ${amount} (${source}).`;
}

/** The Sun's everyday name, a star's own name, or plainly that it has none. */
export const titleOf = (s: Star) => (isSun(s) ? 'The Sun' : s.name ?? (s.away?.simulated ? 'Simulated star' : 'Unnamed star'));

export function distanceFromEarth(s: Star): string {
  return isSun(s) ? 'this is our Sun' : s.hasDistance ? formatDistance(fromSun(s)) : 'unknown';
}

export function describe(host: Star, s: Star, dust: Dust) {
  return {
    fromHere: s.hasDistance ? formatDistance(between(host, s)) : 'unknown',
    fromEarth: distanceFromEarth(s),
    magnitude: magnitudeFrom(host, s, dust).toFixed(1),
    source: sourceText(host, s),
  };
}

export const distanceTo = (host: Star, { pos }: { pos: Vec3 }) => formatDistance(Math.hypot(pos[0] - host.pos[0], pos[1] - host.pos[1], pos[2] - host.pos[2]));

export function describePatch(host: Star, p: Patch) {
  return { fromHere: distanceTo(host, p), fromEarth: formatDistance(Math.hypot(...p.pos)), what: p.what, source: p.source };
}

export function homeText(host: Star, sun: Star, dust: Dust): string {
  if (isSun(host)) return 'You are home: this is the sky from Earth.';
  const mag = magnitudeFrom(host, sun, dust);
  return mag <= MAG_LIMIT
    ? `The Sun is visible from here, at magnitude ${mag.toFixed(1)}.`
    : `You are facing the Sun, but it is too faint to see from here (magnitude ${mag.toFixed(1)}).`;
}
