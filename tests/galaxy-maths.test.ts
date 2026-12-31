import { describe, expect, test } from 'vitest';
import { GALAXIES, PLACES } from '../scripts/galaxies.ts';
import { depthOf, planeDistance, seeded } from '../scripts/galaxy-maths.ts';

const DEG = Math.PI / 180;

test('the same seed gives the same numbers', () => {
  const [a, b] = [seeded('lmc-bar'), seeded('lmc-bar')];
  expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  expect(seeded('smc')()).not.toBe(seeded('lmc-bar')());
  const r = seeded('spread');
  const many = Array.from({ length: 10_000 }, r);
  expect(Math.min(...many)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...many)).toBeLessThan(1);
  expect(many.reduce((x, y) => x + y) / many.length).toBeCloseTo(0.5, 1);
});

describe('depth inside a galaxy', () => {
  test('the disc is at the published distance in the middle, and nearer on its near side', () => {
    for (const g of GALAXIES) {
      expect(planeDistance(g, g.ra, g.dec)).toBeCloseTo(g.distance, 3);
      if (!g.tilt) continue;
      const at = (angle: number) => planeDistance(g, g.ra + (0.3 * Math.sin(angle * DEG)) / Math.cos(g.dec * DEG), g.dec + 0.3 * Math.cos(angle * DEG));
      expect(at(g.nearSide), g.id).toBeLessThan(g.distance);
      expect(at(g.nearSide + 180), g.id).toBeGreaterThan(g.distance);
      // Along the line where the disc crosses the sky, it is neither.
      expect(Math.abs(at(g.lineOfNodes) - g.distance) / g.distance, g.id).toBeLessThan(0.0003);
    }
  });

  test('depths scatter by the published thickness', () => {
    // The mean distance from an exponential disc's middle plane is its scale height.
    for (const g of GALAXIES) {
      const random = seeded('test');
      const off = Array.from({ length: 20_000 }, () => Math.abs(depthOf(g, g.ra, g.dec, random) - g.distance) * Math.cos(g.tilt * DEG));
      expect(off.reduce((a, b) => a + b) / off.length / g.thickness, g.id).toBeCloseTo(1, 1);
    }
  });
});

test('every number has a source, and every place belongs to a galaxy', () => {
  for (const g of GALAXIES) expect(g.sources.length).toBeGreaterThan(2);
  for (const p of PLACES) expect(GALAXIES.some((g) => g.id === p.galaxy)).toBe(true);
  expect(new Set(PLACES.map((p) => p.id)).size).toBe(PLACES.length);
});
