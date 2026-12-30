import { describe, expect, test } from 'vitest';
import { LAST_INDEX, isComplete, sliceQuery, slicesToFetch, validateSlice } from '../scripts/fetch-gaia.ts';

const HEAD = 'source_id,ra,dec,parallax,parallax_error,phot_g_mean_mag,bp_rp\n';
const ROW = '2225621781859988736,346.48,70.07,2.3286,0.035,16.98,1.45\n';
const NO_COLOUR = '2225621781859988736,346.48,70.07,2.3286,0.035,16.98,\n';

describe('checking a slice', () => {
  test('counts the stars in a good one', () => {
    expect(validateSlice(HEAD + ROW.repeat(3) + NO_COLOUR)).toBe(4);
  });
  test('rejects error pages and wrong columns', () => {
    expect(() => validateSlice('<html>overloaded</html>')).toThrow(/not star data/);
    expect(() => validateSlice(HEAD.replace('bp_rp', 'x') + ROW)).toThrow(/not star data/);
  });
  test('rejects a cut-off file', () => {
    expect(() => validateSlice(HEAD + ROW + ROW.slice(0, -1))).toThrow(/cut off/);
    expect(() => validateSlice(HEAD + ROW + '222,1.0\n')).toThrow(/damaged/);
  });
  test('rejects a full answer, which the server may have shortened silently', () => {
    expect(() => validateSlice(HEAD + ROW.repeat(50_000))).toThrow(/cap/);
  });
  test('rejects far fewer stars than a slice of that size should hold', () => {
    expect(() => validateSlice(HEAD + ROW.repeat(30_000), 3_500_000)).toThrow(/expected about/);
    expect(validateSlice(HEAD + ROW.repeat(39_700), 3_500_000)).toBe(39_700);
  });
});

describe('covering everything', () => {
  const all = slicesToFetch([]).map(([a, b]) => `${a}-${b}.csv.gz`);
  test('slices run from the first star to the last', () => {
    expect(slicesToFetch([])[0][0]).toBe(0);
    expect(slicesToFetch([]).at(-1)![1]).toBe(LAST_INDEX + 1);
    expect(isComplete(all)).toBe(true);
  });
  test('a gap, an overlap or a missing end is not complete', () => {
    expect(isComplete([])).toBe(false);
    expect(isComplete(all.toSpliced(5, 1))).toBe(false);
    expect(isComplete(all.slice(0, -1))).toBe(false);
    expect(isComplete([...all, '10-20.csv.gz'])).toBe(false);
  });
  test('resuming asks only for what is missing', () => {
    expect(slicesToFetch(all.toSpliced(5, 1))).toEqual([[17_500_000, 21_000_000]]);
    expect(slicesToFetch(all)).toEqual([]);
  });
  test('each pass asks for smaller pieces, which still fill the gap exactly', () => {
    const files = all.toSpliced(5, 1);
    expect(slicesToFetch(files, 0)).toEqual([[17_500_000, 21_000_000]]);
    expect(slicesToFetch(files, 1)).toEqual([[17_500_000, 19_250_000], [19_250_000, 21_000_000]]);
    const last = slicesToFetch(files, 5);
    expect(last).toHaveLength(32);
    expect(isComplete([...files, ...last.map(([a, b]) => `${a}-${b}.csv.gz`)])).toBe(true);
  });
  test('the query follows the selection rules', () => {
    const q = sliceQuery(0, 10);
    for (const part of ['random_index >= 0', 'random_index < 10', 'parallax_over_error > 5', 'parallax >= 0.952', 'parallax >= 10', 'parallax_over_error > 20', 'parallax >= 0.2', '< 13', '< 7', '< 1)']) expect(q).toContain(part);
  });
});
