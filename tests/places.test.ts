import { describe, expect, test } from 'vitest';
import type { Vec3 } from '../src/observer.ts';
import { GALACTIC_CENTRE } from '../scripts/galaxy-glow.ts';
import { GALAXIES } from '../scripts/galaxies.ts';
import { towards } from '../scripts/galaxy-maths.ts';
import { MILKY_WAY_PATCH } from '../src/objects.ts';
import { localPoint, mapPoint } from '../src/places.ts';

/** From galactic axes (centre, direction of rotation, north) to the catalogue's. */
const fromGalactic = ([x, y, z]: Vec3): Vec3 => [
  -0.0548755604 * x + 0.4941094279 * y - 0.867666149 * z,
  -0.8734370902 * x - 0.44482963 * y - 0.1980763734 * z,
  -0.4838350155 * x + 0.7469822445 * y + 0.4559837762 * z,
];

describe('the map of places', () => {
  const at = (...p: Vec3) => mapPoint(fromGalactic(p));
  test('has the Sun in the middle and the galactic centre at the top', () => {
    expect(mapPoint([0, 0, 0])).toEqual({ x: 0, y: 0 });
    expect(at(1000, 0, 0).x).toBeCloseTo(0, 6);
    expect(at(1000, 0, 0).y).toBeCloseTo(1, 6);
  });
  test('spreads out what is near the Sun, and has the direction of rotation on the left', () => {
    expect(at(0, 250, 0).x).toBeCloseTo(-0.5, 6);
    expect(at(0, 250, 0).y).toBeCloseTo(0, 6);
  });
  test('ignores height above the disc, and keeps everything on the map', () => {
    expect(at(0, 250, 700).x).toBeCloseTo(-0.5, 6);
    expect(at(0, 0, 700).x).toBeCloseTo(0, 6);
    expect(at(-1210, 0, 0).y).toBeCloseTo(-1, 6);
  });
});

describe('the map of galaxies', () => {
  const at = (id: string) => {
    const g = GALAXIES.find((x) => x.id === id)!;
    return localPoint(towards(g.ra, g.dec).map((v) => v * g.distance) as Vec3);
  };
  const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  test('has the middle of our galaxy in the middle, in the true direction from the Sun', () => {
    MILKY_WAY_PATCH.pos.forEach((v, k) => expect(Math.abs(v - GALACTIC_CENTRE[k])).toBeLessThan(0.1));
    expect(localPoint(MILKY_WAY_PATCH.pos)).toEqual({ x: 0, y: 0 });
  });
  test('has Andromeda and Triangulum far out, and the Clouds close by', () => {
    for (const id of ['m31', 'm33']) expect(Math.hypot(at(id).x, at(id).y), id).toBeGreaterThan(0.75);
    for (const id of ['lmc', 'smc']) expect(Math.hypot(at(id).x, at(id).y), id).toBeLessThan(0.3);
    expect(apart(at('m31'), at('m33'))).toBeGreaterThan(0.1);
    expect(apart(at('lmc'), at('smc'))).toBeGreaterThan(0.05);
  });
});
