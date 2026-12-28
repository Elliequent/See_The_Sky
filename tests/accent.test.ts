import { describe, expect, test } from 'vitest';
import { accentFor, contrast } from '../src/accent.ts';

const channels = (css: string) => css.match(/[0-9a-f]{2}/g)!.map((h) => parseInt(h, 16));

describe('the accent taken from a star', () => {
  test('is always readable, on the sky and behind dark text', () => {
    for (const bv of [NaN, ...Array.from({ length: 25 }, (_, i) => -0.4 + i / 10)]) {
      expect(contrast(accentFor(bv), '#020309'), `B-V ${bv} on the sky`).toBeGreaterThanOrEqual(7);
      expect(contrast('#11131a', accentFor(bv)), `text on B-V ${bv}`).toBeGreaterThanOrEqual(7);
    }
  });
  test('is orange at Betelgeuse and blue-white at Rigel', () => {
    const [r, g, b] = channels(accentFor(1.5));
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    const rigel = channels(accentFor(-0.03));
    expect(rigel[2]).toBe(Math.max(...rigel));
  });
  test('is white when the colour was never measured', () => expect(accentFor(NaN)).toBe('#ffffff'));
  test('contrast matches the known extremes', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBe(1);
  });
});
