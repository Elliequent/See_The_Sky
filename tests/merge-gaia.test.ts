import { describe, expect, test } from 'vitest';
import { NO_DISTANCE } from '../src/catalogue.ts';
import { applyMatches, believable, countedAlready, distancesOf, gaiaToBV, gaiaToV, matchStars } from '../scripts/merge-gaia.ts';
import type { GaiaStars, SkyPosition } from '../scripts/merge-gaia.ts';
import { makeCatalogue } from './helpers.ts';

const ARCSEC = 1 / 3600;
const gaia = (...s: { ra: number; dec: number; dist: number; v: number; error?: number }[]): GaiaStars => ({
  count: s.length,
  ra: Float64Array.from(s, (a) => a.ra), dec: Float64Array.from(s, (a) => a.dec),
  dist: Float32Array.from(s, (a) => a.dist), error: Float32Array.from(s, (a) => a.error ?? 0.001),
  v: Float32Array.from(s, (a) => a.v), bv: Float32Array.from(s, () => 0.5), id: BigUint64Array.from(s, (_, i) => BigInt(i + 1)),
});
const at = (ra: number, dec: number, mag: number, group = -1): SkyPosition => ({ ra, dec, mag, group });
const sun = at(0, 0, -26.7);

describe('colours and brightness', () => {
  test('match the Sun', () => {
    expect(gaiaToV(10, 0.82)).toBeCloseTo(10.16, 1);
    expect(Math.abs(gaiaToV(10, 0.82) - 10.16)).toBeLessThan(0.03);
    expect(Math.abs(gaiaToBV(0.82) - 0.65)).toBeLessThan(0.03);
  });
  test('redder stays redder', () => {
    for (let c = -0.4; c < 3.5; c += 0.05) expect(gaiaToBV(c + 0.05)).toBeGreaterThan(gaiaToBV(c));
    expect(gaiaToBV(NaN)).toBeNaN();
  });
});

describe('false entries in Gaia', () => {
  test('a bright star without a colour is not believed', () => {
    expect(believable(6.6, NaN)).toBe(false); // Gaia DR4 2047894802526181121, supposedly 2.45 parsecs away
    expect(believable(6.6, 0.8)).toBe(true);
    expect(believable(14, NaN)).toBe(true); // faint stars often have no colour
  });
});

describe('recognising the same star in both catalogues', () => {
  test('close in the sky and similar in brightness is the same star', () => {
    const g = gaia({ ra: 100, dec: 20 + 2 * ARCSEC, dist: 50, v: 5.1 }, { ra: 100, dec: 20 + 200 * ARCSEC, dist: 50, v: 5.1 });
    expect([...matchStars([sun, at(100, 20, 5)], [0, 50], g)]).toEqual([-1, 0]);
  });
  test('different brightness is a different star', () => {
    expect([...matchStars([sun, at(100, 20, 5)], [0, 50], gaia({ ra: 100, dec: 20, dist: 50, v: 9 }))]).toEqual([-1, -1]);
  });
  test('two Gaia stars near one named star: only the closer matches', () => {
    const g = gaia({ ra: 100, dec: 20 + 2.5 * ARCSEC, dist: 50, v: 5 }, { ra: 100, dec: 20 + 0.5 * ARCSEC, dist: 50, v: 5 });
    expect([...matchStars([sun, at(100, 20, 5)], [0, 50], g)]).toEqual([-1, 1]);
  });
  test('a pair in both catalogues matches one to one', () => {
    const g = gaia({ ra: 100, dec: 20, dist: 50, v: 5 }, { ra: 100, dec: 20 + 2 * ARCSEC, dist: 50, v: 5.5 });
    expect([...matchStars([sun, at(100, 20 + 2.1 * ARCSEC, 5.5), at(100, 20, 5)], [0, 50, 50], g)]).toEqual([-1, 1, 0]);
  });
  test('a poorly placed nearby star matches if its distance agrees', () => {
    const g = gaia({ ra: 100, dec: 20 + 30 * ARCSEC, dist: 10, v: 12 });
    expect([...matchStars([sun, at(100, 20, 12)], [0, 10.5], g)]).toEqual([-1, 0]);
    expect([...matchStars([sun, at(100, 20, 12)], [0, 20], g)]).toEqual([-1, -1]);
  });
  test('an old distance with no recorded error does not keep a star from its match', () => {
    // GJ 3363: listed at 20.8 parsecs, really at 123.7.
    const g = gaia({ ra: 86.2122, dec: 32.3925 + 7.8 * ARCSEC, dist: 123.7, v: 8.18 });
    const gj = [sun, at(86.2122, 32.3925, 8.15)];
    expect([...matchStars(gj, [0, 20.8], g, [0, NaN])]).toEqual([-1, 0]);
    expect([...matchStars(gj, [0, 20.8], g, [0, 0.05])]).toEqual([-1, -1]);
    expect([...matchStars([sun, at(86.2122, 32.3925, 7.5)], [0, 20.8], g, [0, NaN])]).toEqual([-1, -1]);
  });
  test('works across the 0/360 seam and near the pole', () => {
    const g = gaia({ ra: 359.9999, dec: 0, dist: 50, v: 5 }, { ra: 200, dec: 89.9999, dist: 50, v: 5 });
    expect([...matchStars([sun, at(0.0001, 0, 5), at(20, 89.9999, 5)], [0, 50, 50], g)]).toEqual([-1, 0, 1]);
  });
});

describe('light that is already counted', () => {
  // Izar: one star of magnitude 2.35 in the old catalogue, whose companion Gaia lists by itself.
  const izar = at(221.2465, 27.0742, 2.35);
  const beside = (arcsec: number, v: number, dist: number) => gaia({ ra: 221.2465, dec: 27.0742 + arcsec * ARCSEC, dist, v });
  const left = (g: GaiaStars, match = Int32Array.of(-1, -1)) => [...countedAlready([sun, izar], [0, 62.1], g, match)];
  test('a close companion is not added again', () => expect(left(beside(2.9, 5, 66.3))).toEqual([0]));
  test('a star further off in the sky is kept', () => expect(left(beside(6, 5, 66.3))).toEqual([]));
  test('a star far behind is kept', () => expect(left(beside(2.9, 5, 300))).toEqual([]));
  test('a companion too faint to have added light is kept', () => expect(left(beside(2.9, 9, 66.3))).toEqual([]));
  test('a companion of a star with no known distance is not added again', () => {
    // Beta Phoenicis: two stars of magnitude 4 listed as one of 3.3, with only a placeholder distance.
    const c = makeCatalogue({ pos: [1000, 0, 0], flags: NO_DISTANCE });
    const g = beside(3.5, 4, 27.7);
    expect([...countedAlready([sun, izar], distancesOf(c), g, Int32Array.of(-1, -1))]).toEqual([0]);
  });
  test('a star already matched to a named one is not judged again', () => expect(left(beside(2.9, 5, 66.3), Int32Array.of(-1, 0))).toEqual([]));
  test('in a tight pair, brightness that fits both together outweighs distances that disagree', () => {
    // Beta Phoenicis again: Gaia gives its two stars 57 and 28 parsecs.
    const g = gaia({ ra: 16.521, dec: -46.7184, dist: 57, v: 3.93 }, { ra: 16.521, dec: -46.7184 + 1.2 * ARCSEC, dist: 27.7, v: 3.99 });
    expect([...countedAlready([sun, at(16.521, -46.7184, 3.32)], [0, 57], g, Int32Array.of(-1, 0))]).toEqual([1]);
    expect([...countedAlready([sun, at(16.521, -46.7184, 3.95)], [0, 57], g, Int32Array.of(-1, 0))]).toEqual([]);
  });
  test('under an arcsecond apart it is always the same light, whatever the distances say', () => {
    // 89 Aquarii: Gaia has it twice, at 236 and 159 parsecs.
    const g = gaia({ ra: 347.48, dec: -22.4576, dist: 235.7, v: 4.85 }, { ra: 347.48, dec: -22.4576 + 0.1 * ARCSEC, dist: 158.9, v: 4.61 });
    expect([...countedAlready([sun, at(347.48, -22.4576, 4.71)], [0, 235.7], g, Int32Array.of(-1, 0))]).toEqual([1]);
  });
  describe('in a wider pair', () => {
    // Mesarthim: listed as 3.88, which is both of its stars together, 7.4 arcseconds apart.
    const pair = (mag: number, second = { dist: 51.3, v: 4.69 }) => [...countedAlready([sun, at(28.383, 19.2934, mag)], [0, 51],
      gaia({ ra: 28.383, dec: 19.2934, dist: 51, v: 4.62 }, { ra: 28.383, dec: 19.2934 + 7.4 * ARCSEC, ...second }), Int32Array.of(-1, 0))];
    test('the companion is left out if the listed brightness is both together', () => expect(pair(3.88)).toEqual([1]));
    test('the companion is kept if the listed brightness is one star', () => expect(pair(4.6)).toEqual([]));
    test('the companion is kept if it is far behind', () => expect(pair(3.88, { dist: 300, v: 4.69 })).toEqual([]));
    test('a faint companion is kept, because it makes no real difference', () => expect(pair(4.6, { dist: 51.3, v: 9 })).toEqual([]));
  });
});

describe('taking the better distance', () => {
  const named = () => makeCatalogue({ pos: [100, 0, 0], absMag: 0, error: 0.1 }, { pos: [1, 0, 0], absMag: 5, error: Infinity, flags: NO_DISTANCE });
  const where = [sun, at(0, 0, 5), at(0, 0, 5)];
  test('Gaia wins when it is more exact, and brightness from Earth is unchanged', () => {
    const c = named();
    applyMatches(c, where, Int32Array.of(-1, 0, 1), gaia({ ra: 0, dec: 0, dist: 80, v: 5, error: 0.01 }, { ra: 0, dec: 0, dist: 200, v: 5, error: 0.05 }));
    expect(c.x[1]).toBeCloseTo(80, 4);
    expect(c.distError[1]).toBeCloseTo(0.01, 5);
    expect(c.absMag[1] + 5 * Math.log10(80 / 10)).toBeCloseTo(5, 3);
    expect(c.flags[2]).toBe(0);
    expect(c.x[2]).toBeCloseTo(200, 3);
    expect(c.absMag[2]).toBeCloseTo(5 - 5 * Math.log10(20), 3);
  });
  test('the named distance stays when it is more exact', () => {
    const c = named();
    applyMatches(c, where, Int32Array.of(-1, 0, -1), gaia({ ra: 0, dec: 0, dist: 80, v: 5, error: 0.15 }));
    expect(c.x[1]).toBe(100);
  });
  describe('when the two disagree far beyond their errors', () => {
    const distance = (mag: number, own: [number, number], theirs: [number, number]) => {
      const c = makeCatalogue({ pos: [own[0], 0, 0], error: own[1] });
      applyMatches(c, [sun, at(0, 0, mag)], Int32Array.of(-1, 0), gaia({ ra: 0, dec: 0, dist: theirs[0], v: mag, error: theirs[1] }));
      return c.x[1];
    };
    // HIP 58799: Gaia puts it at 2.8 parsecs and claims to be nearly certain.
    test('a bright star keeps its good old distance', () => expect(distance(6.51, [46, 0.028], [2.8, 0.0001])).toBe(46));
    test('a poor old distance still gives way', () => expect(distance(6.5, [46, 0.15], [120, 0.01])).toBeCloseTo(120, 3));
    test('a faint star takes the newer one', () => expect(distance(11.3, [15.1, 0.048], [24.5, 0.0005])).toBeCloseTo(24.5, 3));
    test('an ordinary correction is taken', () => expect(distance(6.5, [46, 0.05], [50, 0.001])).toBeCloseTo(50, 3));
  });
  test('companions move together, so pairs are not torn apart', () => {
    const c = makeCatalogue({ pos: [20, 0, 0], error: 0.02 }, { pos: [20, 0.001, 0], error: 0.02 });
    applyMatches(c, [sun, at(0, 0, 5, 7), at(0, 0, 6, 7)], Int32Array.of(-1, 0, -1), gaia({ ra: 0, dec: 0, dist: 19, v: 5, error: 0.001 }));
    expect(Math.hypot(c.x[1], c.y[1])).toBeCloseTo(19, 4);
    expect(Math.hypot(c.x[2] - c.x[1], c.y[2] - c.y[1])).toBeLessThan(0.002);
  });
});
