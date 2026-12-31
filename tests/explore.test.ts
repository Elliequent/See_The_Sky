import { readFileSync } from 'node:fs';
import { coreSky, coreStars } from '../src/core-sky.ts';
import { describe, expect, test } from 'vitest';
import { NO_DISTANCE } from '../src/catalogue.ts';
import type { Catalogue } from '../src/catalogue.ts';
import * as explore from '../src/explore.ts';
import { SUGGESTED, canVisit, edgeDirection, seedOf, starAt, surprise, titleOf } from '../src/explore.ts';
import type { Patch } from '../src/objects.ts';
import type { AwaySet } from '../src/away.ts';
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

describe('nebulae', () => {
  const orion: Patch = { id: 'NGC1976', name: 'Orion Nebula', kind: 'gas', what: 'Glowing gas', pos: [0, 403, 0], long: 4, wide: 4, tilt: 0, light: 1, source: 'OpenNGC' };
  test('says how far a nebula is and where that comes from', () => {
    const c = makeCatalogue({ pos: [0, 200, 0] });
    expect(explore.describePatch(starAt(c, 0), orion)).toEqual({ fromHere: '1,314 light-years', fromEarth: '1,314 light-years', what: 'Glowing gas', source: 'OpenNGC' });
    expect(explore.describePatch(starAt(c, 1), orion).fromHere).toBe('662 light-years');
  });
  test('gives the distance of galaxies in millions of light-years', () => {
    expect(explore.describePatch(starAt(makeCatalogue(), 0), { ...orion, pos: [761_000, 0, 0] }).fromHere).toBe('2.5 million light-years');
  });
});

describe('what the screen says', () => {
  const status = (c: typeof real, host: number) => explore.statusText(starAt(c, host), computeSky([c], { source: 'named', row: host }, clear), 'shown', true);
  test('never claims simulated stars', () => expect(status(real, 0).simulated).toBe('Simulated stars: 0%'));
  test('says when the edge of the map is near', () => {
    const c = makeCatalogue({ pos: [0, 749, 0] }, { pos: [0, 0, 751] });
    expect(status(c, 0).status).toBe('Measured sky, with its glow and colours turned up. The ground is imagined.');
    expect(status(c, 1).status).toBe('Measured sky, with its glow and colours turned up. The ground is imagined.');
    expect(status(c, 2).status).toBe('Near the edge of the map, with its glow and colours turned up. The ground is imagined.');
    const warning = 'Bright stars are reliable here, but which dim stars are close by is only approximate.';
    expect(status(c, 1).notes).not.toContain(warning);
    expect(status(c, 2).notes).toContain(warning);
  });
  test('says how the glow is doing, and what is missing', () => {
    const c = makeCatalogue({ pos: [0, 0, 751] });
    const at = (host: number, glow: explore.GlowState, objects = true) =>
      explore.statusText(starAt(c, host), computeSky([c], { source: 'named', row: host }, clear), glow, objects).status;
    expect(at(0, 'working')).toBe("Measured sky. Adding the Milky Way's glow… The ground is imagined.");
    expect(at(0, 'failed')).toBe("Measured sky. The Milky Way's glow could not be loaded. The ground is imagined.");
    expect(at(1, 'working')).toBe("Near the edge of the map. Adding the Milky Way's glow… The ground is imagined.");
    expect(at(1, 'failed')).toBe("Near the edge of the map. The Milky Way's glow could not be loaded. The ground is imagined.");
    expect(at(0, 'shown', false)).toBe('Measured sky, with its glow and colours turned up. The ground is imagined. Nebulae and galaxies could not be loaded.');
  });
  test('the edge lies directly away from the Sun', () => {
    expect(edgeDirection([0, 749, 0])).toBeNull();
    expect(edgeDirection([0, 0, 0])).toBeNull();
    expect(edgeDirection([0, 0, -751])).toEqual([0, 0, -1]);
    const d = edgeDirection([500, 500, 500])!;
    expect(Math.hypot(...d)).toBeCloseTo(1, 9);
    expect(d[0]).toBeGreaterThan(0);
  });
  test('gives uncertainty in light-years as well as percent', () => {
    const c = makeCatalogue({ pos: [100, 0, 0], error: 0.1 });
    expect(status(c, 1).notes).toContain('Distance to this star is uncertain by about 10%, or 32.6 light-years.');
    expect(describeStar(c, 0, 1).source).toContain('uncertain by about 10%, or 32.6 light-years');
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
  test('a very exact distance is not called uncertain by zero', () => {
    const c = makeCatalogue({ pos: [5, 0, 0], error: 0.0001 });
    expect(describeStar(c, 0, 1).source).toContain('distance uncertain by less than 1% (');
    expect(status(c, 1).notes[0]).toBe('Distance to this star is uncertain by less than 1%.');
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

describe('in another galaxy', () => {
  const set: AwaySet = {
    id: 'away/lmc-bar', count: 3, x: Float64Array.of(0, 5, 0), y: Float64Array.of(0, 0, 8), z: Float64Array.of(-49_000, -49_000, -49_000),
    absMag: Float32Array.of(0, -1, 1), colourIndex: Float32Array.of(0.5, 0.5, 0.5), distError: new Float32Array(3).fill(NaN),
    simulated: Uint8Array.of(0, 0, 1), ids: BigUint64Array.of(4657000000000000001n, 4657000000000000002n, 0n),
  };
  const [host, known, invented] = [0, 1, 2].map((row) => starAt(set, row));
  const sky = computeSky([set], host, clear);

  test('says how much is simulated, and nothing about our map', () => {
    expect(explore.statusText(host, sky, 'shown', true)).toEqual({
      status: 'Partly simulated sky, with its glow and colours turned up. The ground is imagined.',
      simulated: 'Simulated stars: 50%', rest: 'The other 50% are real, at estimated depths.',
      notes: [
        'The stars are placed at estimated depths, so their patterns are not the true ones.',
        'Dust in this galaxy is taken to be the same everywhere, because it has not been mapped in depth.',
      ],
    });
  });
  test('says when the glow is drawn, and where Hubble stopped', () => {
    const notes = (id: string) => explore.statusText(starAt({ ...set, id }, 0), sky, 'shown', true).notes.join(' ');
    const [drawn, stopped] = ['The glow is drawn from this galaxy\'s published shape and brightness, without its spiral arms.', 'Hubble\'s pictures end not far from here, so some fainter stars on one side are missing.'];
    expect(notes('away/lmc-bar')).not.toMatch(/Hubble|drawn/);
    expect(notes('away/m31-cloud')).toContain(drawn);
    expect(notes('away/m31-cloud')).not.toContain('Hubble');
    expect(notes('away/m33-disc')).toContain(drawn);
    expect(notes('away/m33-disc')).toContain(stopped);
  });
  test('tells real stars from simulated ones', () => {
    expect(explore.describe(host, known, clear)).toMatchObject({ source: 'Real star, estimated depth', fromHere: '16.3 light-years' });
    expect(explore.describe(host, invented, clear).source).toBe('Simulated star');
    expect([titleOf(known), titleOf(invented)]).toEqual(['Unnamed star', 'Simulated star']);
    expect([known.away?.number, invented.away?.number]).toEqual(['Gaia DR4 4657000000000000002', '']);
  });
  test('says which survey recorded a star without a number', () => {
    const only = (id: string) => starAt({ ...set, id, ids: BigUint64Array.of(12n, 0n, 0n) } as AwaySet, 0).away!.number;
    expect([only('away/m33-heart'), only('away/m31-arm')]).toEqual(['Hubble PHATTER survey', 'Hubble PHAST survey']);
  });
  test('its stars cannot be visited one by one', () => expect(canVisit(known)).toBe('other-galaxy'));
  test('is not at the edge of our map', () => {
    expect(explore.edgeFrom(host)).toBeNull();
    expect(explore.edgeFrom(starAt(makeCatalogue({ pos: [900, 0, 0] }), 1))).toEqual([1, 0, 0]);
  });
  test('looking home is too far to see the Sun', () => {
    expect(explore.homeText(host, starAt(real, 0), clear)).toMatch(/^You are facing the Sun, but it is too faint to see from here/);
  });
});

describe('at the galactic core', () => {
  const { orbits } = JSON.parse(readFileSync(new URL('../public/core.json', import.meta.url), 'utf8'));
  const stars = coreStars(orbits, 301);
  const host = starAt(stars, 0);
  const says = explore.statusText(host, coreSky(stars), 'shown', true);
  test('says that nearly everything is simulated, and what is real', () => {
    expect(says.status).toBe('Mostly simulated sky. The ground is imagined.');
    expect(says.simulated).toBe('Simulated stars: over 99%');
    expect(says.rest).toBe('Only the brightest 40 or so close to the black hole are real.');
    expect(says.notes.join(' ')).toMatch(/How crowded the stars are is measured/);
    expect(says.notes.join(' ')).toMatch(/radio waves/);
  });
  test('says which stars are real, and none can be visited', () => {
    const [real, made] = [starAt(stars, 2), starAt(stars, 1000)];
    expect(explore.describe(host, real, clear).source).toBe('Real star, on a measured orbit');
    expect(explore.describe(host, made, clear).source).toBe('Simulated star');
    expect(explore.titleOf(real)).toBe('S2');
    for (const s of [real, made]) expect(explore.canVisit(s)).not.toBe(true);
    expect(explore.edgeFrom(host)).toBeNull();
    expect(explore.distanceFromEarth(host)).toBe('26,996 light-years');
  });
});
