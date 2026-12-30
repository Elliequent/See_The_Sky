import { describe, expect, it } from 'vitest';
import type { Block } from '../src/blocks.ts';
import { decodeBoxes, encodeBoxes, fillBoxes } from '../src/glow.ts';
import type { Vec3 } from '../src/observer.ts';

/** Stars as a block holds them: position, true brightness, colour. */
function block(...stars: [Vec3, number, number?][]): Block {
  return {
    count: stars.length,
    x: Float64Array.from(stars, ([p]) => p[0]),
    y: Float64Array.from(stars, ([p]) => p[1]),
    z: Float64Array.from(stars, ([p]) => p[2]),
    absMag: Float32Array.from(stars, (s) => s[1]),
    colourIndex: Float32Array.from(stars, (s) => s[2] ?? 0.5),
    distError: new Float32Array(stars.length),
  };
}

const centre = (b: ReturnType<typeof fillBoxes>, i: number) => [b.x[i], b.y[i], b.z[i]];

describe('boxes of starlight', () => {
  it('adds stars in the same box', () => {
    const b = fillBoxes([block([[10, 10, 10], 5], [[20, 20, 20], 5])]);
    expect(b.count).toBe(1);
    expect(b.light[0]).toBeCloseTo(0.02, 6);
    expect(centre(b, 0)).toEqual([25, 25, 25]);
  });

  it('weights colour by light', () => {
    const b = fillBoxes([block([[10, 10, 10], 0, 0], [[20, 20, 20], 5, 1])]);
    expect(b.colourIndex[0]).toBeCloseTo(0.01 / 1.01, 3);
  });

  it('gives stars without a colour an ordinary one', () => {
    expect(fillBoxes([block([[1, 1, 1], 5, NaN])]).colourIndex[0]).toBeCloseTo(0.7, 5);
  });

  it('uses bigger boxes past the edge', () => {
    expect(centre(fillBoxes([block([[1300, 0, 0], 0])]), 0)).toEqual([1350, 50, 50]);
  });

  it('keeps boxes apart across the origin', () => {
    const b = fillBoxes([block([[-1, 0, 0], 5]), block([[1, 0, 0], 5])]);
    expect(b.count).toBe(2);
    expect(b.indexOf([-1, 0, 0])).not.toBe(b.indexOf([1, 0, 0]));
    expect(b.indexOf([500, 500, 500])).toBe(-1);
  });

  it('survives being written and read', () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const stars = Array.from({ length: 1000 }, (): [Vec3, number, number] => [
      [(random() - 0.5) * 6000, (random() - 0.5) * 6000, (random() - 0.5) * 1000], random() * 14 - 1, random() * 2.3 - 0.4,
    ]);
    const before = fillBoxes([block(...stars)]);
    const after = decodeBoxes(encodeBoxes(before));
    expect(after.count).toBe(before.count);
    expect([after.near, after.far, after.edge]).toEqual([50, 100, 1250]);
    for (let i = 0; i < before.count; i++) {
      expect(centre(after, i)).toEqual(centre(before, i));
      expect(Math.abs(after.light[i] / before.light[i] - 1)).toBeLessThan(0.01);
      expect(Math.abs(after.colourIndex[i] - before.colourIndex[i])).toBeLessThan(0.01);
    }
    for (const [p] of stars) expect(after.indexOf(p)).toBe(before.indexOf(p));
  });

  it('rejects a damaged file', () => {
    const good = encodeBoxes(fillBoxes([block([[1, 1, 1], 5], [[900, 1, 1], 5])]));
    for (const bad of [good.slice(0, good.byteLength - 1), good.slice(0, 10), new ArrayBuffer(64)]) {
      expect(() => decodeBoxes(bad)).toThrow('Glow file is damaged');
    }
  });
});
