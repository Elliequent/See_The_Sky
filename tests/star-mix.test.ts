import { expect, test } from 'vitest';
import { seeded } from '../scripts/galaxy-maths.ts';
import { BINS, binOf, magOf, missing, reachOf, turnover } from '../scripts/star-mix.ts';
import type { Mix } from '../scripts/star-mix.ts';

const total = (a: number[]) => a.reduce((x, y) => x + y, 0);
// Fainter stars are commoner, as in the real sky.
const mix: Mix = { density: Float64Array.from({ length: BINS }, (_, b) => 1e-6 * 10 ** (0.3 * magOf(b))), examples: [] };
const areas = Array.from({ length: BINS }, (_, b) => Math.PI * Math.min(3000, reachOf(magOf(b))) ** 2);
const random = seeded('complete');
const complete = Array.from(mix.density, (d, b) => {
  const mean = 900 * d * areas[b];
  return Math.max(0, Math.round(mean + Math.sqrt(mean) * (random() + random() + random() - 1.5) * 2));
});
const cutAt = (mag: number) => complete.map((n, b) => (magOf(b) > mag ? 0 : n));

test('a star of magnitude 0 shows to 200 parsecs', () => expect(reachOf(0)).toBeCloseTo(199.5, 0));

test('finds where a list starts to run out', () => {
  expect(magOf(turnover(cutAt(1), areas))).toBeGreaterThan(0.4);
  expect(magOf(turnover(cutAt(1), areas))).toBeLessThan(1.1);
});

test('nothing much is missing where the list is complete', () => {
  expect(total(missing(complete, areas, mix))).toBeLessThan(0.06 * total(complete));
});

test('a list cut at a brightness gets back about what it lost', () => {
  const cut = cutAt(1);
  const ratio = total(missing(cut, areas, mix)) / (total(complete) - total(cut));
  expect(ratio).toBeGreaterThan(0.75);
  expect(ratio).toBeLessThan(1.25);
});

test('there are never fewer than no stars to add', () => {
  const uneven = complete.map((n, b) => (b % 2 ? 3 * n : n));
  expect(Math.min(...missing(uneven, areas, mix))).toBeGreaterThanOrEqual(0);
});

test('a list with no stars is refused, not filled from nothing', () => {
  expect(() => missing(complete.map(() => 0), areas, mix)).toThrow('too few');
});

test('bins hold the brightnesses they are named for', () => {
  expect(binOf(magOf(20))).toBe(20);
  expect(binOf(-20)).toBe(0);
  expect(binOf(40)).toBe(BINS - 1);
});
