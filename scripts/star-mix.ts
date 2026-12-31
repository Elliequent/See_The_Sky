import type { Block } from '../src/blocks.ts';
import { NO_DISTANCE } from '../src/catalogue.ts';
import { toGalactic } from '../src/dust.ts';
import { MAG_LIMIT } from '../src/sky.ts';

const FIRST_MAG = -8;
const LAST_MAG = 13;
const STEP = 0.25;
/** Stars are counted by true brightness, in quarter-magnitudes. */
export const BINS = (LAST_MAG - FIRST_MAG) / STEP;
const PER_MAG = 1 / STEP;

/** The middle of a bin. */
export const magOf = (bin: number) => FIRST_MAG + (bin + 0.5) * STEP;
export const binOf = (absMag: number) => Math.min(BINS - 1, Math.max(0, Math.floor((absMag - FIRST_MAG) / STEP)));
/** Parsecs at which a star can just be seen. */
export const reachOf = (absMag: number) => 10 ** ((MAG_LIMIT - absMag + 5) / 5);

/**
 * What stars there are near the Sun. Counted through the whole thickness of our disc, because that is how we see the
 * stars of another galaxy. Brilliant young stars keep close to the disc and ordinary ones don't, so counting in a ball
 * would give the wrong proportions.
 */
export interface Mix {
  /** Stars per square parsec of disc in each bin. */
  density: Float64Array;
  /** Real stars to copy, for each bin. */
  examples: { absMag: number; colourIndex: number }[][];
}

/** How far out (parsecs) the list of stars near the Sun is complete enough to count: along the disc, and above it. */
const COLUMN = { across: 500, up: 800 };
/** Fainter than this, stars are only listed close by, so their column is worked out from how thickly they lie here. */
const COLUMN_TO = 3;
const ballOf = (absMag: number) => (absMag < 7 ? 50 : 20);
/** Parsecs: how quickly ordinary stars thin out above our disc. Bland-Hawthorn and Gerhard (2016). */
const OUR_THICKNESS = 300;
const MOST_EXAMPLES = 2000;

export function mixNearSun(sets: Iterable<Pick<Block, 'count' | 'x' | 'y' | 'z' | 'absMag' | 'colourIndex'> & { flags?: Uint8Array }>): Mix {
  const density = new Float64Array(BINS);
  const examples: Mix['examples'] = Array.from({ length: BINS }, () => []);
  for (const s of sets) {
    for (let i = 0; i < s.count; i++) {
      if (s.flags && s.flags[i] & NO_DISTANCE) continue;
      const bin = binOf(s.absMag[i]);
      const mag = magOf(bin);
      const [x, y, z] = toGalactic([s.x[i], s.y[i], s.z[i]]);
      const ball = ballOf(mag);
      if (mag < COLUMN_TO ? Math.hypot(x, y) > COLUMN.across || Math.abs(z) > COLUMN.up : Math.hypot(x, y, z) > ball) continue;
      density[bin] += mag < COLUMN_TO ? 1 / (Math.PI * COLUMN.across ** 2) : (2 * OUR_THICKNESS) / ((4 / 3) * Math.PI * ball ** 3);
      if (examples[bin].length < MOST_EXAMPLES && !Number.isNaN(s.colourIndex[i])) {
        examples[bin].push({ absMag: s.absMag[i], colourIndex: s.colourIndex[i] });
      }
    }
  }
  return { density, examples };
}

/** The bin where stars stop getting commoner, because the survey starts to miss them. */
export function turnover(recorded: number[], areas: number[]): number {
  let best = 0;
  let most = -1;
  for (let b = 1; b < BINS - 1; b++) {
    const crowd = (recorded[b - 1] / areas[b - 1] + recorded[b] / areas[b] + recorded[b + 1] / areas[b + 1]) / 3;
    if (crowd > most) [best, most] = [b, crowd];
  }
  return best;
}

/**
 * How many stars a survey missed in each bin: the number expected, less the number recorded. The number expected is
 * the mix near the Sun, scaled to match the recorded stars one to two magnitudes brighter than where the survey runs out.
 */
export function missing(recorded: number[], areas: number[], mix: Mix): number[] {
  const end = turnover(recorded, areas) - PER_MAG;
  let [seen, usual] = [0, 0];
  for (let b = Math.max(0, end - PER_MAG); b < end; b++) {
    seen += recorded[b];
    usual += mix.density[b] * areas[b];
  }
  if (seen < 10 || usual === 0) throw new Error('There are too few recorded stars here to work out what is missing');
  return recorded.map((n, b) => (b < end ? 0 : Math.max(0, (seen / usual) * mix.density[b] * areas[b] - n)));
}
