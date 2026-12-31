import { expect, test } from 'vitest';
import { belongs, checkRows, circlesFor, readRows, tilesFor, whereFor } from '../scripts/fetch-galaxies.ts';
import type { GaiaRow } from '../scripts/fetch-galaxies.ts';
import { GALAXIES, PLACES } from '../scripts/galaxies.ts';
import { across, towards } from '../scripts/galaxy-maths.ts';
import { nestPixel } from '../scripts/healpix.ts';
import { reachOf } from '../scripts/star-mix.ts';

const lmc = GALAXIES[0];
const bar = PLACES.find((p) => p.id === 'lmc-bar')!;
const DEG = Math.PI / 180;
const row = (over: Partial<GaiaRow>): GaiaRow => ({
  id: '1', ra: 80, dec: -69, parallax: 0.02, parallaxError: 0.02, east: 1.87, north: 0.39, eastError: 0.02, northError: 0.02, g: 15, colour: 0.5, ...over,
});

test('each circle holds every star of its brightness that could be seen', () => {
  const circles = circlesFor(lmc, bar);
  for (const c of circles) {
    const brightest = c.from - 5 * Math.log10(lmc.distance / 10) - lmc.dimming;
    const wanted = Math.min(5200, reachOf(brightest));
    expect(c.radius * DEG * lmc.distance, c.name).toBeGreaterThanOrEqual(wanted * 0.999);
  }
  // No gaps between them.
  expect(circles[0].from).toBe(17);
  for (let i = 1; i < circles.length; i++) expect(circles[i].from).toBe(circles[i - 1].to);
  expect(circles.at(-1)!.to).toBeGreaterThanOrEqual(21.5);
});

test('tiles cover the whole galaxy, middle and edges', () => {
  const pixels = new Set(tilesFor(lmc).map((t) => t.pixel));
  for (const [ra, dec] of [[80.6, -69.8], [84.68, -69.1], [80.6, -64], [80.6, -75.5], [95, -69.8], [66, -69.8]]) {
    expect(pixels.has(nestPixel(32, ra * DEG, dec * DEG)), `${ra} ${dec}`).toBe(true);
  }
  expect(pixels.size).toBeLessThan(80);
});

test('stars of our own galaxy in front are refused', () => {
  expect(belongs(row({}), lmc)).toBe(true);
  expect(belongs(row({ parallax: 0.5 }), lmc)).toBe(false);
  expect(belongs(row({ east: 6 }), lmc)).toBe(false);
  expect(belongs(row({ north: -3 }), lmc)).toBe(false);
});

test('a faint star is kept when its motion is too rough to tell, but a bright one must have been measured', () => {
  expect(belongs(row({ g: 20.5, east: 4, eastError: 1.2 }), lmc)).toBe(true);
  expect(belongs(row({ g: 20.5, parallax: NaN, east: NaN, north: NaN }), lmc)).toBe(true);
  expect(belongs(row({ g: 14, parallax: NaN, east: NaN, north: NaN }), lmc)).toBe(false);
});

test('a cut-off, damaged or capped answer is refused', () => {
  const head = 'source_id,ra,dec,parallax,parallax_error,pmra,pmdec,pmra_error,pmdec_error,phot_g_mean_mag,bp_rp\n';
  const line = '4657,80.1,-69.2,0.01,0.02,1.9,0.4,0.02,0.03,15.2,0.3\n';
  const gaps = '4658,80.1,-69.2,,,,,,,20.9,\n';
  expect(readRows(head + line + gaps)).toHaveLength(2);
  expect(readRows(head + gaps)[0].colour).toBeNaN();
  expect(() => checkRows('<html>', 50)).toThrow('not star data');
  expect(() => checkRows((head + line).slice(0, -1), 50)).toThrow('cut off');
  expect(() => checkRows(`${head}4657,80.1\n`, 50)).toThrow('damaged');
  expect(() => checkRows(head + line + line, 2)).toThrow('cap');
});

test('the tiles named in a request cover its whole circle', () => {
  const p = PLACES[0];
  for (const c of circlesFor(GALAXIES[0], p)) {
    const ranges = [...whereFor(p, c).matchAll(/source_id >= (\d+) AND source_id < (\d+)/g)].map(([, a, b]) => [BigInt(a), BigInt(b)]);
    expect(ranges.length).toBeLessThan(80);
    const middle = towards(p.ra, p.dec);
    for (let k = 0; k < 2000; k++) {
      const r = c.radius * Math.sqrt((k + 0.5) / 2000) * (Math.PI / 180);
      const away = across(middle, k * 137.508);
      const d = middle.map((v, i) => v * Math.cos(r) + away[i] * Math.sin(r));
      const id = BigInt(nestPixel(2 ** 12, (Math.atan2(d[1], d[0]) + 2 * Math.PI) % (2 * Math.PI), Math.asin(d[2]))) << 35n;
      expect(ranges.some(([a, b]) => id >= a && id < b)).toBe(true);
    }
  }
});

test('in front of Triangulum, only a small motion passes', () => {
  const m33 = GALAXIES.find((g) => g.id === 'm33')!;
  const still = { east: 0.05, north: -0.05, eastError: 0.1, northError: 0.1, g: 18 };
  expect(belongs(row(still), m33)).toBe(true);
  expect(belongs(row({ ...still, east: 0.6 }), m33)).toBe(false);
});
