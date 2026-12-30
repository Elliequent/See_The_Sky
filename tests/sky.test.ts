import { describe, expect, test } from 'vitest';
import { NO_DISTANCE } from '../src/catalogue.ts';
import type { Catalogue } from '../src/catalogue.ts';
import { dimming } from '../src/dust.ts';
import { apparentMag, computeSky, starColour, starLook } from '../src/sky.ts';
import type { Sky } from '../src/sky.ts';
import { evenDust, indexOf, makeCatalogue, realCatalogue } from './helpers.ts';

const from = (c: Catalogue, row: number, dust = evenDust(0)) => computeSky([c], { source: 'named', row }, dust);
const rows = (s: Sky) => [...s.row];

describe('brightness', () => {
  test('follows distance', () => {
    expect(apparentMag(4.85, 10)).toBeCloseTo(4.85, 6);
    expect(apparentMag(4.85, 1.3248)).toBeCloseTo(0.46, 2);
  });
  test('without dust the Sun fades from view at about 70 light-years', () => {
    const c = makeCatalogue({ pos: [21.3, 0, 0], absMag: 20 }, { pos: [0, 21.5, 0], absMag: 20 });
    expect(rows(from(c, 1))).toContain(0);
    expect(rows(from(c, 2))).not.toContain(0);
  });
  test('dust dims a star by exactly what lies between, and reddens it', () => {
    const c = makeCatalogue({ pos: [50, 0, 0], absMag: 0, ci: 0.1 }, { pos: [0, 40, 0] });
    const dust = evenDust(0.01);
    const clear = from(c, 2);
    const dusty = from(c, 2, dust);
    const lost = dimming(dust, [0, 40, 0], [50, 0, 0]);
    expect(lost).toBeGreaterThan(0.5);
    const at = (s: Sky) => rows(s).indexOf(1);
    expect(dusty.mag[at(dusty)] - clear.mag[at(clear)]).toBeCloseTo(lost, 4);
    expect(dusty.colourIndex[at(dusty)]).toBeCloseTo(0.1 + lost / 3.1, 4);
  });
  test('dust can hide a star completely', () => {
    const c = makeCatalogue({ pos: [100, 0, 0], absMag: 1 });
    expect(rows(from(c, 0))).toEqual([1]);
    expect(rows(from(c, 0, evenDust(0.02)))).toEqual([]);
  });
});

describe('computeSky', () => {
  test('points from the host to the star, and leaves out the host', () => {
    const sky = from(makeCatalogue({ pos: [2, 0, 0] }, { pos: [2, 3, 0] }), 1);
    expect(rows(sky)).toEqual([0, 2]);
    expect([...sky.dir]).toEqual([-1, 0, 0, 0, 1, 0]);
    expect(sky.count).toBe(2);
  });
  test('gathers stars from every source, and the host can be in any of them', () => {
    const named = makeCatalogue({ pos: [2, 0, 0] });
    const block = { ...makeCatalogue({ pos: [3, 0, 0] }), id: 'near/0_0_0', names: undefined, flags: undefined };
    block.x[0] = 5;
    const sky = computeSky([named, block], { source: 'near/0_0_0', row: 1 }, evenDust(0));
    expect([...sky.source].map((s, k) => `${sky.sources[s].id} ${sky.row[k]}`)).toEqual(['named 0', 'named 1', 'near/0_0_0 0']);
  });
  test('a star at the same position is counted, not drawn', () => {
    const sky = from(makeCatalogue({ pos: [2, 0, 0] }, { pos: [2, 0, 0] }), 1);
    expect(sky.omittedCoincident).toBe(1);
    expect(rows(sky)).toEqual([0]);
    expect([...sky.dir, ...sky.mag].every(Number.isFinite)).toBe(true);
  });
  test('stars without a distance appear only from the Sun', () => {
    const c = makeCatalogue({ pos: [2, 0, 0] }, { pos: [0, 0, 1], absMag: 4, flags: NO_DISTANCE });
    const home = from(c, 0);
    expect(rows(home)).toEqual([1, 2]);
    expect(home.mag[1]).toBe(4);
    expect([...home.dir.slice(3)]).toEqual([0, 0, 1]);
    expect(home.omittedNoDistance).toBe(0);
    const away = from(c, 1);
    expect(rows(away)).toEqual([0]);
    expect(away.omittedNoDistance).toBe(1);
  });
});

describe('appearance', () => {
  const largest = (c: number[]) => c.indexOf(Math.max(...c));
  test('hot stars are blue, cool stars are red, unmeasured are white', () => {
    expect(largest(starColour(-0.3))).toBe(2);
    expect(largest(starColour(1.8))).toBe(0);
    expect(starColour(NaN)).toEqual([1, 1, 1]);
    for (const bv of [-0.4, 0, 0.65, 1.5, 5]) {
      expect(Math.max(...starColour(bv))).toBeCloseTo(1, 6);
      expect(Math.min(...starColour(bv))).toBeGreaterThanOrEqual(0);
    }
  });
  test('brighter stars never look dimmer, and glare is capped', () => {
    for (let m = 6.5; m > -25; m -= 0.1) {
      expect(starLook(m - 0.1).size).toBeGreaterThanOrEqual(starLook(m).size);
      expect(starLook(m - 0.1).alpha).toBeGreaterThanOrEqual(starLook(m).alpha);
    }
    expect(starLook(6.5).alpha).toBeCloseTo(0.12, 6);
    expect(starLook(-18.8).size).toBeLessThanOrEqual(40);
    expect(starLook(-18.8).size).toBeGreaterThan(20);
  });
});

describe('the named catalogue', async () => {
  const c = await realCatalogue();
  test('Sirius is the brightest star from Earth', () => {
    const sky = from(c, 0);
    expect(c.names[sky.row[sky.mag.indexOf(Math.min(...sky.mag))]].name).toBe('Sirius');
  });
  test('from Alpha Centauri the Sun is a bright star in Cassiopeia beside a dazzling companion', () => {
    const sky = from(c, indexOf(c, 'Rigil Kentaurus'));
    const sun = rows(sky).indexOf(0);
    expect(sky.mag[sun]).toBeCloseTo(0.46, 1);
    const ra = (39.9 * Math.PI) / 180;
    const dec = (60.8 * Math.PI) / 180;
    const expected = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
    const dot = expected.reduce((sum, v, k) => sum + v * sky.dir[sun * 3 + k], 0);
    expect(dot).toBeGreaterThan(Math.cos(Math.PI / 180));
    expect(sky.mag[rows(sky).indexOf(indexOf(c, 'Toliman'))]).toBeLessThan(-18);
  });
});
