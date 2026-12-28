import { describe, expect, test } from 'vitest';
import { NO_DISTANCE } from '../src/catalogue.ts';
import { SUGGESTED, canVisit, describe as describeStar, homeText, search, statusText, surprise } from '../src/explore.ts';
import { computeSky } from '../src/sky.ts';
import { indexOf, makeCatalogue, realCatalogue } from './helpers.ts';

const real = realCatalogue();

describe('search', () => {
  const c = makeCatalogue({ pos: [1, 0, 0], name: 'Alta' }, { pos: [2, 0, 0], name: 'Altair' }, { pos: [3, 0, 0], name: 'Big Alta' });
  test('ranks exact, then prefix, then anywhere', () => {
    expect(search(c, 'ALTA')).toEqual([1, 2, 3]);
    expect(search(c, 'alta', 2)).toEqual([1, 2]);
  });
  test('forgives case and spaces', () => expect(search(real, '  BETELgeuse ')[0]).toBe(indexOf(real, 'Betelgeuse')));
  test('ignores repeated inner spaces', () => expect(search(real, 'rigil   kentaurus')[0]).toBe(indexOf(real, 'Rigil Kentaurus')));
  test('finds the Sun by its everyday name', () => expect(search(real, 'Sun')[0]).toBe(0));
  test('returns nothing for empty or unknown names', () => {
    expect(search(real, '   ')).toEqual([]);
    expect(search(real, 'zzzzz')).toEqual([]);
  });
});

describe('destinations', () => {
  test('every suggestion exists and can be visited', () => {
    for (const name of SUGGESTED) expect(canVisit(real, indexOf(real, name)), name).toBe(true);
  });
  test('gives the reason when a star cannot be visited', () => {
    const c = makeCatalogue(
      { pos: [1001, 0, 0] }, { pos: [100, 0, 0], error: 0.21 }, { pos: [1, 0, 0], flags: NO_DISTANCE }, { pos: [100, 0, 0], error: NaN });
    expect([1, 2, 3, 4].map((i) => canVisit(c, i))).toEqual(['too-far', 'too-uncertain', 'no-distance', true]);
  });
  test('surprise is always somewhere you can visit', () => {
    const c = makeCatalogue({ pos: [2000, 0, 0] }, { pos: [5, 0, 0] }, { pos: [2000, 0, 0] });
    for (const r of [0, 0.3, 0.6, 0.999]) expect(canVisit(c, surprise(c, () => r))).toBe(true);
  });
});

describe('what the screen says', () => {
  const status = (c: typeof real, host: number) => statusText(c, computeSky(c, host));
  test('never claims simulated stars', () => expect(status(real, 0).simulated).toBe('Simulated stars: 0%'));
  test('admits when nearby dim stars are missing', () => {
    expect(status(real, indexOf(real, 'Sirius')).status).toBe('Measured sky');
    expect(status(real, indexOf(real, 'Betelgeuse')).status).toBe('Measured sky, incomplete: dim nearby stars are missing from this catalogue');
  });
  test('gives the uncertainty and what was left out', () => {
    const notes = status(real, indexOf(real, 'Betelgeuse')).notes.join(' | ');
    expect(notes).toContain('uncertain by about 13%');
    expect(notes).toContain('206 stars');
    const c = makeCatalogue({ pos: [2, 0, 0], error: NaN }, { pos: [2, 0, 0] });
    const other = status(c, 1).notes.join(' | ');
    expect(other).toContain('uncertainty not recorded');
    expect(other).toContain('1 companion');
    expect(status(real, 0).notes).toEqual([]);
  });
  test('describes a star', () => {
    const d = describeStar(real, 0, indexOf(real, 'Sirius'));
    expect(d.name).toBe('Sirius');
    expect(d.fromHere).toBe('8.6 light-years');
    expect(d.magnitude).toBe('-1.4');
    expect(d.source).toContain('measured');
  });
  test('close companions are not zero light-years away', () => {
    const d = describeStar(real, indexOf(real, 'Rigil Kentaurus'), indexOf(real, 'Toliman'));
    expect(d.fromHere).toMatch(/times the Earth–Sun distance/);
  });
  test('a star with no distance says so', () => {
    const c = makeCatalogue({ pos: [1, 0, 0], absMag: 4, flags: NO_DISTANCE });
    expect(describeStar(c, 0, 1)).toMatchObject({ fromHere: 'unknown', fromEarth: 'unknown', magnitude: '4.0' });
  });
  test('says whether home is visible', () => {
    expect(homeText(real, 0)).toMatch(/You are home/);
    expect(homeText(real, indexOf(real, 'Sirius'))).toMatch(/visible.*magnitude 2\.0/);
    expect(homeText(real, indexOf(real, 'Betelgeuse'))).toMatch(/too faint/);
  });
});
