import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { placeOn } from '../src/orbits.ts';
import type { Orbit } from '../src/orbits.ts';

const { orbits }: { orbits: Orbit[] } = JSON.parse(readFileSync(new URL('../public/core.json', import.meta.url), 'utf8'));
const find = (name: string) => orbits.find((o) => o.name === name)!;
/** Our distance from the black hole, in parsecs. */
const FAR = 8277;
const length = (v: number[]) => Math.hypot(...v);

describe('the table of orbits', () => {
  test('has 40 different stars on closed orbits', () => {
    expect(new Set(orbits.map((o) => o.name)).size).toBe(40);
    for (const o of orbits) {
      expect(o.e).toBeGreaterThan(0);
      expect(o.e).toBeLessThan(1);
      expect(o.period).toBeGreaterThan(0);
      for (const v of [o.a, o.i, o.node, o.peri, o.closest, o.k]) expect(Number.isFinite(v)).toBe(true);
    }
  });
  test('sizes and periods agree with the mass of the black hole, within their errors', () => {
    for (const o of orbits) expect(((o.a * FAR) ** 3 / o.period ** 2 / 4.297e6 - 1), o.name).toBeCloseTo(0, 0);
  });
});

describe('a star on its orbit', () => {
  test('S301 came within 11.6 Earth-Sun distances in early 2023', () => {
    const r = length(placeOn(find('S301'), 2023.126, FAR));
    expect(Math.abs(r - 11.6)).toBeLessThan(0.8);
  });
  test('S2 came within 120 in 2018', () => {
    expect(Math.abs(length(placeOn(find('S2'), 2018.3789, FAR)) - 120)).toBeLessThan(3);
  });
  test('is back where it was one period later', () => {
    for (const name of ['S301', 'S2', 'S87']) {
      const [a, b] = [0, 1].map((n) => placeOn(find(name), 2023.126 + n * find(name).period, FAR));
      a.forEach((v, k) => expect(b[k]).toBeCloseTo(v, 3));
    }
  });
  test('S2 agrees with a separate published orbit, within 0.005 arcseconds', () => {
    const earlier: Orbit = { name: 'S2', a: 0.1255, e: 0.8839, i: 134.18, node: 226.94, peri: 65.51, closest: 2002.33, period: 16, k: 13.95, hot: true };
    const [now, then] = [find('S2'), earlier].map((o) => placeOn(o, 2010.35, FAR));
    for (const k of [0, 1]) expect(Math.abs(now[k] - then[k]) / FAR).toBeLessThan(0.005);
    // It stood north of the black hole then, 0.18 arcseconds away.
    expect(now[1] / FAR).toBeCloseTo(0.176, 2);
  });
  test('S2 was rushing away from us just before its closest, at nearly 4,000 km/s', () => {
    const [a, b] = [2018.299, 2018.301].map((y) => placeOn(find('S2'), y, FAR)[2]);
    const speed = ((b - a) / 0.002) * 4.74;
    expect(speed).toBeGreaterThan(3700);
    expect(speed).toBeLessThan(4100);
  });
  test('S301 was where telescopes were pointed to follow it', () => {
    // Pointings in mas east and north, from the list of observations in its paper. The view is 60 mas wide.
    for (const [year, east, north] of [[2024.238, -51.13, 54.59], [2025.5159, -69.959, 56.581]]) {
      const at = placeOn(find('S301'), year, FAR);
      expect(Math.hypot((at[0] / FAR) * 1000 - east, (at[1] / FAR) * 1000 - north)).toBeLessThan(20);
    }
  });
});
