import { NO_DISTANCE } from './catalogue.ts';
import type { Catalogue } from './catalogue.ts';
import { MAG_LIMIT, apparentMag } from './sky.ts';
import type { Sky } from './sky.ts';

export const LY_PER_PC = 3.26156;
const AU_PER_PC = 206_265;
const EDGE_PC = 1000;
const MAX_ERROR = 0.2;
/** Beyond this the catalogue starts to miss dim stars near the host. */
const COMPLETE_PC = 10;

export const SUGGESTED = [
  'Sol', 'Rigil Kentaurus', 'Sirius', 'Vega', 'Polaris', 'Alcyone', 'Betelgeuse', 'Rigel', 'Antares', 'Deneb',
];

export type Refusal = 'too-far' | 'too-uncertain' | 'no-distance';

function distancePc(c: Catalogue, a: number, b: number): number {
  return Math.hypot(c.x[a] - c.x[b], c.y[a] - c.y[b], c.z[a] - c.z[b]);
}

const hasDistance = (c: Catalogue, i: number) => (c.flags[i] & NO_DISTANCE) === 0;

export function canVisit(c: Catalogue, i: number): true | Refusal {
  if (!hasDistance(c, i)) return 'no-distance';
  if (distancePc(c, 0, i) > EDGE_PC) return 'too-far';
  if (c.distError[i] > MAX_ERROR) return 'too-uncertain';
  return true;
}

function magnitudeFrom(c: Catalogue, host: number, i: number): number {
  return hasDistance(c, i) ? apparentMag(c.absMag[i], distancePc(c, host, i)) : c.absMag[i];
}

/** Ignores case, accents, spaces, hyphens and apostrophes. */
function simplify(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\s'’\-\u0300-\u036f]/g, '');
}

export function search(c: Catalogue, query: string, limit = 8): number[] {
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
  const brightness = (i: number) => (i === 0 ? -Infinity : magnitudeFrom(c, 0, i));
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
    if (canVisit(c, i) === true) return i;
  }
  return 0;
}

export function statusText(c: Catalogue, sky: Sky): { status: string; simulated: string; notes: string[] } {
  const { host } = sky;
  const notes: string[] = [];
  if (host !== 0) {
    const error = c.distError[host];
    notes.push(Number.isNaN(error)
      ? 'Distance uncertainty not recorded for this star.'
      : `Distance to this star is uncertain by about ${Math.max(1, Math.round(error * 100))}%.`);
  }
  // From the Sun, a star's direction and brightness are right however uncertain its distance.
  const poor = host === 0 ? 0 : sky.index.reduce((n, i) => n + (c.distError[i] > MAX_ERROR ? 1 : 0), 0);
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
  return {
    status: distancePc(c, 0, host) <= COMPLETE_PC
      ? 'Measured sky'
      : 'Measured sky, incomplete: dim nearby stars are missing from this catalogue',
    simulated: 'Simulated stars: 0%',
    notes,
  };
}

function formatDistance(pc: number): string {
  const ly = pc * LY_PER_PC;
  if (ly < 0.1) return `${Math.round(pc * AU_PER_PC).toLocaleString('en')} times the Earth–Sun distance`;
  return `${ly < 100 ? ly.toFixed(1) : Math.round(ly).toLocaleString('en')} light-years`;
}

function sourceText(c: Catalogue, host: number, i: number): string {
  const source = 'HYG and Hipparcos catalogues';
  if (!hasDistance(c, i)) return `Direction and brightness measured, distance unknown (${source}).`;
  if (i === 0) return `Position and brightness measured (${source}).`;
  const error = c.distError[i];
  if (Number.isNaN(error)) return `Position and brightness measured; distance uncertainty is not recorded (${source}).`;
  const amount = Number.isFinite(error) ? `uncertain by about ${Math.max(1, Math.round(error * 100))}%` : 'very uncertain';
  if (error > MAX_ERROR && host !== 0) {
    return `A real star, but its distance is ${amount}, so its place and brightness in this sky are approximate (${source}).`;
  }
  return `${host === 0 ? 'Direction' : 'Position'} and brightness measured; distance ${amount} (${source}).`;
}

export function describe(c: Catalogue, host: number, i: number) {
  const known = hasDistance(c, i);
  return {
    name: c.names[i].name,
    fromHere: known ? formatDistance(distancePc(c, host, i)) : 'unknown',
    fromEarth: i === 0 ? 'this is our Sun' : known ? formatDistance(distancePc(c, 0, i)) : 'unknown',
    magnitude: magnitudeFrom(c, host, i).toFixed(1),
    source: sourceText(c, host, i),
  };
}

export function homeText(c: Catalogue, host: number): string {
  if (host === 0) return 'You are home: this is the sky from Earth.';
  const mag = magnitudeFrom(c, host, 0);
  return mag <= MAG_LIMIT
    ? `The Sun is visible from here, at magnitude ${mag.toFixed(1)}.`
    : `You are facing the Sun, but it is too faint to see from here (magnitude ${mag.toFixed(1)}).`;
}
