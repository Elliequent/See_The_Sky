import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { shareText, simulatedShare } from '../src/away.ts';
import { CUT, HOLE, bend, bendRadius, coreGlow, coreSky, coreStars, holeRadius, shownMag } from '../src/core-sky.ts';
import { starAt, titleOf } from '../src/explore.ts';
import { MAP_HEIGHT, MAP_WIDTH } from '../src/glow.ts';
import { dot, normalise } from '../src/observer.ts';
import type { Vec3 } from '../src/observer.ts';
import type { Orbit } from '../src/orbits.ts';
import type { Sky } from '../src/sky.ts';

const { orbits }: { orbits: Orbit[] } = JSON.parse(readFileSync(new URL('../public/core.json', import.meta.url), 'utf8'));
const began = performance.now();
const stars = coreStars(orbits, 301);
const sky = coreSky(stars);
const took = performance.now() - began;
const DEG = Math.PI / 180;
const AU = 206_265;
const fromHole = (i: number) => Math.hypot(stars.x[i] - HOLE[0], stars.y[i] - HOLE[1], stars.z[i] - HOLE[2]);
const all = Array.from({ length: stars.count }, (_, i) => i);

describe('the stars at the core', () => {
  test('are the same every time, and quick to make', () => {
    const again = coreStars(orbits, 301);
    expect(again.count).toBe(stars.count);
    expect(again.x).toEqual(stars.x);
    expect(again.absMag).toEqual(stars.absMag);
    expect(took).toBeLessThan(1000);
    expect(sky.count).toBeGreaterThan(150_000);
    expect(sky.count).toBeLessThan(250_000);
  });
  test('only those with measured orbits are real, and the first is where you stand', () => {
    const real = all.filter((i) => !stars.simulated[i]);
    expect(real.map((i) => starAt(stars, i).name)).toEqual(orbits.map((o) => o.name));
    expect(fromHole(0) * AU).toBeCloseTo(11.5, 0);
    expect(titleOf(starAt(stars, orbits.length))).toBe('Simulated star');
  });
  test('are as crowded as measured', () => {
    // Suns in a shell, from 26 million a cubic parsec at 0.01 pc, falling as distance to the power -1.13.
    const mass = (a: number, b: number) => (4 * Math.PI * 2.6e7 * 0.01 ** 1.13 * (b ** 1.87 - a ** 1.87)) / 1.87;
    // Stars like the Sun's neighbours: so many of each absolute magnitude in ten thousand cubic parsecs, which hold 400 Suns.
    const kinds: Record<number, number> = { 1: 1.2, 2: 3.4, 3: 9, 4: 16, 5: 24, 6: 32, 7: 38, 8: 32, 9: 38 };
    for (const [from, to] of [[0.005, 0.03], [0.04, 0.2], [0.4, 2]]) {
      // Only kinds of star bright enough to be shown all the way across the shell.
      const top = Math.floor(CUT - 5 * Math.log10(to / 10));
      const each = Object.entries(kinds).filter(([m]) => +m < top).reduce((n, [, v]) => n + v, 0) / 400;
      const expected = mass(from, to) * each;
      const found = all.filter((i) => stars.simulated[i] && fromHole(i) > from && fromHole(i) < to && stars.absMag[i] >= 1 && stars.absMag[i] < top).length;
      expect(expected).toBeGreaterThan(400);
      expect(Math.abs(found / expected - 1), `${from} to ${to}: ${found}, not ${expected}`).toBeLessThan(0.1);
    }
  });
  test('have no simulated bright giants close in, where surveys find few', () => {
    expect(all.some((i) => stars.simulated[i] && stars.absMag[i] < 1 && fromHole(i) < 0.3)).toBe(false);
    expect(all.some((i) => stars.simulated[i] && stars.absMag[i] < 1 && fromHole(i) > 0.3)).toBe(true);
  });
  test('are over 99% simulated, and say so', () => {
    const share = simulatedShare(sky);
    expect(share).toBeGreaterThan(0.99);
    expect(share).toBeLessThan(1);
    expect(shareText(share).headline).toBe('Simulated stars: over 99%');
    expect(shareText(0.99).headline).toBe('Simulated stars: 99%');
    expect(shareText(1).headline).toBe('Simulated stars: 100%');
  });
  test('are drawn brighter when they are brighter', () => {
    let last = -Infinity;
    for (let m = -25; m <= CUT; m += 0.25) {
      expect(shownMag(m)).toBeGreaterThan(last);
      last = shownMag(m);
    }
    expect(last).toBeLessThanOrEqual(6.5);
  });
});

describe('the black hole', () => {
  test('has the size and strength of the textbook', () => {
    expect(holeRadius(11.6) / 0.019).toBeCloseTo(1, 2);
    expect((holeRadius(11.6) * 2) / DEG).toBeCloseTo(2.18, 1);
    expect(bendRadius(11.6)).toBeCloseTo(Math.sqrt((2 * 0.08483) / 11.6), 3);
  });
  const hole: Vec3 = [1, 0, 0];
  const away = 11.6;
  /** One star at an angle from the hole, in radians. */
  const one = (b: number, mag = 0): Sky => ({
    sources: [stars], count: 1, source: Uint8Array.of(0), row: Uint32Array.of(0), dir: Float32Array.of(Math.cos(b), Math.sin(b), 0),
    mag: Float32Array.of(mag), colourIndex: Float32Array.of(0), omittedNoDistance: 0, omittedCoincident: 0,
  });
  const angles = (s: Sky) => Array.from({ length: s.count }, (_, k) => Math.atan2(s.dir[3 * k + 1], s.dir[3 * k]));
  test('bends light as Einstein said, all round the sky', () => {
    // From far away light turns by (size of the hole / distance) times the cotangent of half the angle.
    for (const degrees of [60, 90, 150]) {
      const moved = Math.max(...angles(bend(one(degrees * DEG), hole, away))) - degrees * DEG;
      expect(moved / ((0.08483 / away) / Math.tan((degrees / 2) * DEG))).toBeCloseTo(1, 1);
    }
    expect(angles(bend(one(Math.PI), hole, away))[0]).toBeCloseTo(Math.PI, 5);
  });
  test('doubles and brightens a star almost behind it, one image each side', () => {
    const s = bend(one(0.001), hole, away);
    const [a, b] = angles(s).sort((x, y) => x - y);
    expect(s.count).toBe(2);
    expect(a).toBeLessThan(0);
    expect(-a / bendRadius(away)).toBeCloseTo(1, 1);
    expect(b / bendRadius(away)).toBeCloseTo(1, 1);
    for (const m of s.mag) expect(m).toBeLessThan(-3);
  });
  test('leaves out what is too dim once bent', () => {
    expect(bend(one(0.5, 1), hole, away).count).toBe(2);
    expect(bend(one(0.5, 1), hole, away, 1.2).count).toBe(1);
  });
  test('has no star drawn in front of it', () => {
    const dir = normalise([HOLE[0] - stars.x[0], HOLE[1] - stars.y[0], HOLE[2] - stars.z[0]]);
    const edge = Math.cos(holeRadius(fromHole(0) * AU));
    for (let k = 0; k < sky.count; k++) if (dot(dir, [sky.dir[3 * k], sky.dir[3 * k + 1], sky.dir[3 * k + 2]]) > edge) throw new Error(`star ${k} is in front of the hole`);
    expect(Math.max(...sky.mag.slice(0, 1000))).toBeLessThanOrEqual(CUT);
  });
});

test('the glow is brightest along the plane of the Galaxy, and warm', () => {
  const glow = coreGlow();
  expect(glow.length).toBe(3 * MAP_WIDTH * MAP_HEIGHT);
  const at = (row: number) => glow[3 * (row * MAP_WIDTH + 200)];
  expect(at(MAP_HEIGHT / 2)).toBeGreaterThan(2 * at(30));
  expect(glow[0]).toBeGreaterThan(glow[2]);
  expect(glow.every((v) => v > 0)).toBe(true);
});
