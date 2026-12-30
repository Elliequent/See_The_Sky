import { describe, expect, test } from 'vitest';
import { TIERS, blocksFor, decodeBlock, encodeBlock, keyOf, tierOf } from '../src/blocks.ts';
import type { Vec3 } from '../src/observer.ts';
import { MAG_LIMIT, apparentMag } from '../src/sky.ts';

/** Repeatable random numbers. */
function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

describe('block files', () => {
  const stars = {
    count: 3,
    x: new Float64Array([-125, -60.123, -0.01]), y: new Float64Array([0, 62.5, 124.99]), z: new Float64Array([250, 300.777, 374.9]),
    absMag: new Float32Array([-1.234, 4.8, 12.999]), colourIndex: new Float32Array([-0.3, 0.65, NaN]), distError: new Float32Array([0.001, 0.05, 0.199]),
  };
  test('keep positions, brightness, colour and error closely enough', () => {
    const back = decodeBlock(encodeBlock(stars, [-125, 0, 250], 125));
    expect(back.count).toBe(3);
    for (let i = 0; i < 3; i++) {
      for (const k of ['x', 'y', 'z'] as const) expect(Math.abs(back[k][i] - stars[k][i])).toBeLessThan(0.01);
      expect(Math.abs(back.absMag[i] - stars.absMag[i])).toBeLessThan(0.01);
      expect(Math.abs(back.distError[i] - stars.distError[i])).toBeLessThan(0.001);
    }
    expect(back.colourIndex[1]).toBeCloseTo(0.65, 1);
    expect(back.colourIndex[2]).toBeNaN();
  });
  test('use 10 bytes a star, or 16 where one file spans everything', () => {
    const cost = (cell: number) => (encodeBlock(stars, [-125, 0, 250], cell).byteLength - 24) / 3;
    expect(cost(125)).toBeLessThanOrEqual(11);
    expect(cost(Infinity)).toBeLessThanOrEqual(17);
    expect(decodeBlock(encodeBlock(stars, [0, 0, 0], Infinity)).x[1]).toBeCloseTo(-60.123, 3);
  });
  test('damage is noticed', () => {
    const buf = encodeBlock(stars, [-125, 0, 250], 125);
    expect(() => decodeBlock(buf.slice(0, -1))).toThrow(/damaged/);
    expect(() => decodeBlock(new TextEncoder().encode('<!doctype html><html lang="en">').buffer as ArrayBuffer)).toThrow(/damaged/);
  });
});

test('every star that could be seen from a place is in the blocks it loads', () => {
  const next = random(7);
  const pos = (r: number): Vec3 => [(next() * 2 - 1) * r, (next() * 2 - 1) * r, (next() * 2 - 1) * r];
  for (let h = 0; h < 200; h++) {
    const host = pos(570);
    const loaded = new Set(blocksFor(host).map((b) => `${b.tier}/${b.key}`));
    for (let s = 0; s < 200; s++) {
      const absMag = next() * 20 - 8;
      const reach = 10 ** ((MAG_LIMIT + 0.002 - absMag + 5) / 5);
      const off = pos(1);
      const length = Math.hypot(...off);
      const star = host.map((v, k) => v + (off[k] / length) * reach * 0.999) as Vec3;
      expect(apparentMag(absMag, reach * 0.999)).toBeLessThan(MAG_LIMIT + 0.002);
      const tier = tierOf(absMag);
      expect(loaded.has(`${tier}/${keyOf(tier, star)}`), `M ${absMag} at ${reach} pc`).toBe(true);
    }
  }
  expect(blocksFor([1, 1, 1]).length).toBeLessThanOrEqual(1 + 8 + 8);
  expect(TIERS.bright.cell).toBe(Infinity);
});
