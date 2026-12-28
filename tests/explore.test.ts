import { describe, expect, test } from 'vitest';
import { NO_DISTANCE } from '../src/catalogue.ts';
import type { Catalogue } from '../src/catalogue.ts';
import * as explore from '../src/explore.ts';
import { SUGGESTED, canVisit, seedOf, starAt, surprise, titleOf } from '../src/explore.ts';
import { computeSky } from '../src/sky.ts';
import { evenDust, indexOf, makeCatalogue, realCatalogue } from './helpers.ts';

const real = await realCatalogue();
const clear = evenDust(0);
const search = (c: Catalogue, query: string, limit?: number) => explore.search(c, clear, query, limit);
const describeStar = (c: Catalogue, host: number, i: number, dust = clear) => explore.describe(starAt(c, host), starAt(c, i), dust);
const homeText = (c: Catalogue, host: number, dust = clear) => explore.homeText(starAt(c, host), starAt(c, 0), dust);

describe('search', () => {
  const c = makeCatalogue({ pos: [1, 0, 0], name: 'Alta' }, { pos: [2, 0, 0], name: 'Altair' }, { pos: [3, 0, 0], name: 'Big Alta' });
  test('ranks exact, then prefix, then anywhere', () => {
    expect(search(c, 'ALTA')).toEqual([1, 2, 3]);
    expect(search(c, 'alta', 2)).toEqual([1, 2]);
  });
  test('forgives case and spaces', () => expect(search(real, '  BETELgeuse ')[0]).toBe(indexOf(real, 'Betelgeuse')));
  test('ignores repeated inner spaces', () => expect(search(real, 'rigil   kentaurus')[0]).toBe(indexOf(real, 'Rigil Kentaurus')));
  test.each([
    ['Alpha Centauri', 'Rigil Kentaurus'], ['alpha cen', 'Rigil Kentaurus'], ['Tau Ceti', '52 Ceti|Tau Ceti'], ['Epsilon Eridani', 'Ran'],
    ['51 Pegasi', 'Helvetios'], ['Beta Pictoris', 'Beta Pictoris'], ['Delta Cephei', 'Delta Cephei'],
    ['barnards star', "Barnard's Star"], ['HIP71683', 'Rigil Kentaurus'],
  ])('finds %s', (query, name) => {
    expect(name.split('|')).toContain(real.names[search(real, query)[0]]?.name);
  });
  test('finds the Sun by its everyday name', () => expect(search(real, 'Sun')[0]).toBe(0));
  test('returns nothing for empty or unknown names', () => {
    expect(search(real, '   ')).toEqual([]);
    expect(search(real, 'zzzzz')).toEqual([]);
  });
});

describe('destinations', () => {
  test('every suggestion exists and can be visited', () => {
    for (const name of SUGGESTED) expect(canVisit(starAt(real, indexOf(real, name))), name).toBe(true);
  });
  test('gives the reason when a star cannot be visited', () => {
    const c = makeCatalogue(
      { pos: [1001, 0, 0] }, { pos: [100, 0, 0], error: 0.21 }, { pos: [1, 0, 0], flags: NO_DISTANCE }, { pos: [100, 0, 0], error: NaN });
    expect([1, 2, 3, 4].map((i) => canVisit(starAt(c, i)))).toEqual(['too-far', 'too-uncertain', 'no-distance', true]);
  });
  test('exactly 20% uncertain is still allowed, however it was stored', () => {
    expect(canVisit(starAt(makeCatalogue({ pos: [9, 0, 0], error: 0.2 }), 1))).toBe(true);
  });
  test('surprise is always somewhere you can visit', () => {
    const c = makeCatalogue({ pos: [2000, 0, 0] }, { pos: [5, 0, 0] }, { pos: [2000, 0, 0] });
    for (const r of [0, 0.3, 0.6, 0.999]) expect(canVisit(starAt(c, surprise(c, () => r)))).toBe(true);
  });
});

describe('what the screen says', () => {
  const status = (c: typeof real, host: number) => explore.statusText(starAt(c, host), computeSky([c], { source: 'named', row: host }, clear));
  test('never claims simulated stars', () => expect(status(real, 0).simulated).toBe('Simulated stars: 0%'));
  test('admits when nearby dim stars are missing', () => {
    expect(status(real, indexOf(real, 'Sirius')).status).toBe('Measured sky');
    expect(status(real, indexOf(real, 'Betelgeuse')).status).toBe('Measured sky, incomplete: dim nearby stars are missing from this catalogue');
  });
  test('gives the uncertainty and what was left out', () => {
    const notes = status(real, indexOf(real, 'Betelgeuse')).notes.join(' | ');
    expect(notes).toContain('uncertain by about 13%');
    const unknown = real.flags.reduce((n, f) => n + (f & NO_DISTANCE), 0);
    expect(unknown).toBeGreaterThan(0);
    expect(notes).toContain(`${unknown} star`);
    const c = makeCatalogue({ pos: [2, 0, 0], error: NaN }, { pos: [2, 0, 0] });
    const other = status(c, 1).notes.join(' | ');
    expect(other).toContain('uncertainty not recorded');
    expect(other).toContain('1 companion');
    expect(status(real, 0).notes).toEqual([]);
  });
  test('describes a star', () => {
    const d = describeStar(real, 0, indexOf(real, 'Sirius'));
    expect(d.fromHere).toBe('8.6 light-years');
    expect(d.magnitude).toBe('-1.4');
    expect(d.source).toContain('measured');
  });
  test('says when a distance is poor, and what that means here', () => {
    const c = makeCatalogue({ pos: [5, 0, 0] }, { pos: [9, 0, 0], error: 1.99 }, { pos: [9, 1, 0], error: Infinity }, { pos: [9, 2, 0], error: NaN });
    expect(describeStar(c, 1, 2).source).toMatch(/uncertain by about 199%.*approximate/);
    expect(describeStar(c, 1, 3).source).toMatch(/very uncertain.*approximate/);
    expect(describeStar(c, 1, 4).source).toMatch(/uncertainty is not recorded/);
    expect(describeStar(c, 0, 2).source).toMatch(/199%/);
    expect(describeStar(c, 0, 2).source).not.toMatch(/approximate/);
    expect(status(c, 1).notes.join(' ')).toContain('2 stars here have poorly known distances');
    expect(status(c, 0).notes).toEqual([]);
  });
  test('a nearby pair is never shown as 0.0 light-years', () => {
    const c = makeCatalogue({ pos: [5, 0, 0] }, { pos: [5.01, 0, 0] });
    expect(describeStar(c, 1, 2).fromHere).toBe('2,063 times the Earth–Sun distance');
  });
  test('close companions are not zero light-years away', () => {
    const d = describeStar(real, indexOf(real, 'Rigil Kentaurus'), indexOf(real, 'Toliman'));
    expect(d.fromHere).toMatch(/times the Earth–Sun distance/);
  });
  test('a star with no distance says so', () => {
    const c = makeCatalogue({ pos: [1, 0, 0], absMag: 4, flags: NO_DISTANCE });
    expect(describeStar(c, 0, 1)).toMatchObject({ fromHere: 'unknown', fromEarth: 'unknown', magnitude: '4.0' });
  });
  test('a star without a name is called that, and credited to Gaia', () => {
    const c = { ...makeCatalogue({ pos: [5, 0, 0] }), id: 'near/0_0_0', names: undefined, flags: undefined };
    const star = starAt(c, 1);
    expect(titleOf(star)).toBe('Unnamed star');
    expect(titleOf(starAt(real, 0))).toBe('The Sun');
    expect(explore.describe(starAt(real, 0), star, clear).source).toContain('Gaia DR4');
    expect(seedOf(star)).not.toBe(seedOf({ source: 'near/0_0_1', row: 1 }));
    expect(seedOf({ source: 'named', row: 7 })).toBe(7);
  });
  test('brightness and the way home allow for dust', () => {
    const c = makeCatalogue({ pos: [15, 0, 0] });
    const dust = evenDust(0.5);
    expect(Number(describeStar(c, 1, 0, dust).magnitude)).toBeCloseTo(Number(describeStar(c, 1, 0).magnitude) + 7.5, 0);
    expect(homeText(c, 1)).toMatch(/visible/);
    expect(homeText(c, 1, dust)).toMatch(/too faint/);
  });
  test('says whether home is visible', () => {
    expect(homeText(real, 0)).toMatch(/You are home/);
    expect(homeText(real, indexOf(real, 'Sirius'))).toMatch(/visible.*magnitude 2\.0/);
    expect(homeText(real, indexOf(real, 'Betelgeuse'))).toMatch(/too faint/);
  });
});
