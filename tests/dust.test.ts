import { describe, expect, test } from 'vitest';
import { nestPixel } from '../scripts/healpix.ts';
import { decodeDust, dimming, encodeDust, toGalactic } from '../src/dust.ts';
import type { Dust } from '../src/dust.ts';
import type { Vec3 } from '../src/observer.ts';

const DEG = Math.PI / 180;

/** Centre of a nested HEALPix pixel: the published inverse, written separately to check nestPixel against. */
function pixelCentre(nside: number, pixel: number): [number, number] {
  const face = Math.floor(pixel / nside ** 2);
  let ix = 0;
  let iy = 0;
  for (let bit = 0, rest = pixel % nside ** 2; rest; bit++, rest = Math.floor(rest / 4)) {
    ix |= (rest & 1) << bit;
    iy |= ((rest >> 1) & 1) << bit;
  }
  const ring = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4][face] * nside - ix - iy - 1;
  let nr = nside;
  let z = ((2 * nside - ring) * 2) / (3 * nside);
  let shift = (ring - nside) & 1;
  if (ring < nside) [nr, z, shift] = [ring, 1 - ring ** 2 / (3 * nside ** 2), 0];
  else if (ring > 3 * nside) [nr, z, shift] = [4 * nside - ring, (4 * nside - ring) ** 2 / (3 * nside ** 2) - 1, 0];
  let jp = ([1, 3, 5, 7, 0, 2, 4, 6, 1, 3, 5, 7][face] * nr + ix - iy + 1 + shift) / 2;
  if (jp > 4 * nr) jp -= 4 * nr;
  if (jp < 1) jp += 4 * nr;
  return [((jp - (shift + 1) * 0.5) * Math.PI) / 2 / nr, Math.asin(z)];
}

describe('sky pixels', () => {
  test('the twelve base pixels are where the standard puts them', () => {
    const at = (lon: number, lat: number) => nestPixel(1, lon * DEG, lat * DEG);
    expect([45, 135, 225, 315].map((lon) => at(lon, 60))).toEqual([0, 1, 2, 3]);
    expect([0, 90, 180, 270].map((lon) => at(lon, 0))).toEqual([4, 5, 6, 7]);
    expect([45, 135, 225, 315].map((lon) => at(lon, -60))).toEqual([8, 9, 10, 11]);
  });
  test('every pixel centre leads back to its pixel', () => {
    for (const nside of [1, 2, 8, 256]) {
      const step = Math.max(1, Math.floor((12 * nside ** 2) / 5000));
      for (let p = 0; p < 12 * nside ** 2; p += step) expect(nestPixel(nside, ...pixelCentre(nside, p))).toBe(p);
    }
  });
  test('poles and the 0/360 seam are safe', () => {
    for (const lat of [90, -90, 0, 41.8]) {
      for (const lon of [0, 360, -1e-12, 359.999999]) {
        const p = nestPixel(256, lon * DEG, lat * DEG);
        expect(p >= 0 && p < 786_432 && Number.isInteger(p)).toBe(true);
      }
    }
  });
});

describe('dust', () => {
  const uniform = (perParsec: number): Dust => ({ size: [10, 10, 4], cell: 10, scale: perParsec, values: new Uint8Array(400).fill(255) });
  test('galactic directions are right', () => {
    const dir = (ra: number, dec: number): Vec3 => [Math.cos(dec * DEG) * Math.cos(ra * DEG), Math.cos(dec * DEG) * Math.sin(ra * DEG), Math.sin(dec * DEG)];
    expect(toGalactic(dir(266.405, -28.936))[0]).toBeCloseTo(1, 4); // the galactic centre
    expect(toGalactic(dir(192.8595, 27.1283))[2]).toBeCloseTo(1, 4); // the north galactic pole
  });
  test('dimming is density times length, the same both ways', () => {
    const d = uniform(0.002);
    const a: Vec3 = [3, -4, 5];
    const b: Vec3 = [-9, 8, 2];
    expect(dimming(d, a, b)).toBeCloseTo(0.002 * Math.hypot(12, 12, 3), 6);
    expect(dimming(d, b, a)).toBeCloseTo(dimming(d, a, b), 9);
    expect(dimming(d, a, a)).toBe(0);
  });
  test('only the part inside the map counts', () => {
    const d = uniform(0.002);
    const pole: Vec3 = [Math.cos(27.1283 * DEG) * Math.cos(192.8595 * DEG), Math.cos(27.1283 * DEG) * Math.sin(192.8595 * DEG), Math.sin(27.1283 * DEG)];
    const along = (r: number) => pole.map((v) => v * r) as Vec3;
    expect(dimming(d, [0, 0, 0], along(900))).toBeCloseTo(0.002 * 20, 4);
    expect(dimming(d, along(100), along(900))).toBe(0);
    expect(dimming(d, along(-900), along(900))).toBeCloseTo(0.002 * 40, 4);
  });
  test('the file round trips, and damage is noticed', () => {
    const d = { ...uniform(0.5), values: Uint8Array.from({ length: 400 }, (_, i) => i % 256) };
    expect(decodeDust(encodeDust(d))).toEqual(d);
    expect(() => decodeDust(encodeDust(d).slice(0, -1))).toThrow(/damaged/);
  });
});
