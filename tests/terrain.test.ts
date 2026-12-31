import { expect, test } from 'vitest';
import { seeded as fromScripts } from '../scripts/galaxy-maths.ts';
import { seeded } from '../src/random.ts';
import { EYE, gridOf, terrainFor } from '../src/terrain.ts';

const DEG = Math.PI / 180;
/** Star numbers of every kind: small rows, and large ones made from a name. */
const seeds = [0, 1, 2, 41759, 37066, 4_294_967_295, ...Array.from({ length: 34 }, (_, i) => Math.imul(i + 1, 0x9e3779b1) >>> 0)];

test('the same star always has the same land', () => {
  const [a, b] = [terrainFor(41759), terrainFor(41759)];
  for (const [x, z] of [[1, 2], [-30, 14], [400, -900], [5000, 3000]]) expect(a.height(x, z)).toBe(b.height(x, z));
  expect(a.boulders).toEqual(b.boulders);
  expect(a.rock).toEqual(b.rock);
});

test('different stars have different land', () => {
  const lands = seeds.slice(0, 20).map(terrainFor);
  expect(new Set(lands.map((t) => t.rock.join())).size).toBeGreaterThanOrEqual(4);
  expect(new Set(lands.map((t) => t.height(700, 300).toFixed(2))).size).toBe(20);
});

test('you stand on it, with nothing on top of you', () => {
  for (const seed of seeds) {
    const t = terrainFor(seed);
    expect(t.height(0, 0)).toBeCloseTo(0, 9);
    for (let a = 0; a < 360; a += 30) expect(t.height(3 * Math.cos(a * DEG), 3 * Math.sin(a * DEG))).toBeLessThan(EYE - 0.4);
    for (const b of t.boulders) expect(Math.hypot(b.x, b.z) - b.size).toBeGreaterThan(b.size > 0.1 ? 3 : 1.5);
  }
});

test('nothing hides more than the lowest five degrees of the sky', () => {
  for (const seed of seeds) {
    const t = terrainFor(seed);
    const { skyline } = gridOf(t);
    expect(skyline.length).toBe(360);
    expect(Math.max(...skyline), `seed ${seed}`).toBeLessThan(5);
    expect(Math.min(...skyline), `seed ${seed}`).toBeGreaterThan(-3);
    for (const b of t.boulders) expect(Math.atan2(t.height(b.x, b.z) + 1.3 * b.size - EYE, Math.hypot(b.x, b.z) - b.size) / DEG).toBeLessThan(5);
  }
});

test('the skyline is where the land is drawn', () => {
  const t = terrainFor(7);
  const { positions, skyline } = gridOf(t);
  let highest = -90;
  // Azimuth runs from north (-z) through east (+x).
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = positions.subarray(i, i + 3);
    const azimuth = (Math.atan2(x, -z) / DEG + 360) % 360;
    if (Math.hypot(x, z) > 0 && azimuth >= 90 && azimuth < 91) highest = Math.max(highest, Math.atan2(y, Math.hypot(x, z)) / DEG);
  }
  expect(skyline[90]).toBeCloseTo(highest, 5);
});

test('it is made quickly', () => {
  gridOf(terrainFor(1));
  const start = performance.now();
  gridOf(terrainFor(99));
  expect(performance.now() - start).toBeLessThan(500);
});

test('the other galaxies still get the same random numbers', () => {
  expect(fromScripts).toBe(seeded);
  const r = seeded('lmc-bar');
  expect([r(), r()]).toEqual([0.9973732577636838, 0.775100648868829]);
});
