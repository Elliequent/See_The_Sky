import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { decodeAway, encodeAway, shareText, simulatedShare } from '../src/away.ts';
import type { Away, AwaySet } from '../src/away.ts';
import { computeSky } from '../src/sky.ts';
import { ASIDE, buildSky } from '../scripts/away-sky.ts';
import { GALAXIES, PLACES } from '../scripts/galaxies.ts';
import { seeded, towards } from '../scripts/galaxy-maths.ts';
import { BINS } from '../scripts/star-mix.ts';
import type { Mix } from '../scripts/star-mix.ts';

/** No dust anywhere near. */
const clear = { size: [1, 1, 1] as [number, number, number], cell: 1, scale: 0, values: new Uint8Array(1) };
const at = [500_000, 600_000, 100_000];
const stars = (rows: [dx: number, absMag: number, simulated: number][]): AwaySet => ({
  id: 'away/test', count: rows.length,
  x: Float64Array.from(rows, ([dx]) => at[0] + dx), y: Float64Array.from(rows, () => at[1]), z: Float64Array.from(rows, () => at[2]),
  absMag: Float32Array.from(rows, ([, m]) => m), colourIndex: Float32Array.from(rows, () => 0.5), distError: new Float32Array(rows.length).fill(NaN),
  simulated: Uint8Array.from(rows, ([, , s]) => s), ids: BigUint64Array.from(rows, (_, i) => 4657000000000000001n + BigInt(i)),
});

describe('a place file', () => {
  const set = stars([[0, 1, 0], [0.001, 2, 1], [-3000.5, -7, 0]]);
  const buf = encodeAway(set);

  test('survives being saved, however far away it is', () => {
    const back = decodeAway('away/test', buf);
    expect([...back.simulated]).toEqual([0, 1, 0]);
    expect([...back.ids]).toEqual([...set.ids]);
    for (let i = 0; i < 3; i++) {
      expect(Math.abs(back.x[i] - set.x[i])).toBeLessThan(0.001);
      expect(back.absMag[i]).toBe(set.absMag[i]);
    }
  });

  test('is refused if damaged', () => {
    expect(() => decodeAway('away/test', buf.slice(0, -1))).toThrow('damaged');
    expect(() => decodeAway('away/test', new ArrayBuffer(4))).toThrow('damaged');
  });
});

describe('the share that is simulated', () => {
  const host = { source: 'away/test', row: 0 };

  test('counts only stars that can be seen', () => {
    const sky = computeSky([stars([[0, 1, 0], [10, 1, 0], [11, 1, 0], [12, 1, 0], [13, 1, 1], [900, 5, 1]])], host, clear);
    expect(sky.count).toBe(4);
    expect(simulatedShare(sky)).toBeCloseTo(0.25);
  });

  test('is nothing for stars that make no such claim', () => {
    const { simulated: _, ids: __, ...plain } = stars([[0, 1, 0], [10, 1, 0]]);
    expect(simulatedShare(computeSky([plain], host, clear))).toBe(0);
  });

  test('is rounded up, so it never flatters', () => {
    expect(shareText(0)).toEqual({ headline: 'Simulated stars: 0%', rest: null });
    expect(shareText(0.231)).toEqual({ headline: 'Simulated stars: 24%', rest: 'The other 76% are real, at estimated depths.' });
    expect(shareText(0.24).headline).toBe('Simulated stars: 24%');
    expect(shareText(0.001).headline).toBe('Simulated stars: 1%');
  });
});

describe('building a sky', () => {
  const lmc = GALAXIES[0];
  const place = PLACES[1];
  const mix: Mix = {
    density: Float64Array.from({ length: BINS }, (_, b) => 1e-4 * 10 ** (0.4 * (b / 4 - 8 + 0.125))),
    examples: Array.from({ length: BINS }, (_, b) => [{ absMag: b / 4 - 8 + 0.125, colourIndex: 0.6 }]),
  };
  const random = seeded('recorded');
  // A survey that catches every star brighter than 1.
  const recorded = Array.from({ length: BINS }, (_, b) => b).filter((b) => b / 4 - 8 < 1).flatMap((b) => {
    const n = Math.round(5 * mix.density[b] * Math.PI * ASIDE(b) ** 2);
    return Array.from({ length: n }, (_, k) => {
      const [r, turn] = [ASIDE(b) * Math.sqrt(random()) / lmc.distance / (Math.PI / 180), 2 * Math.PI * random()];
      return { ra: place.ra + (r * Math.cos(turn)) / Math.cos(place.dec * Math.PI / 180), dec: place.dec + r * Math.sin(turn), absMag: b / 4 - 8 + 0.125, colourIndex: 0.6, id: String(1000 * b + k) };
    });
  });
  const built = buildSky(lmc, place, recorded, mix);

  test('stands by a real star, among real and simulated ones', () => {
    expect(built.simulated[0]).toBe(0);
    expect(built.ids[0]).toBeGreaterThan(0n);
    const some = built.simulated.reduce((a, b) => a + b, 0);
    expect(some).toBeGreaterThan(0);
    expect(some).toBeLessThan(built.count);
    built.simulated.forEach((s, i) => expect(built.ids[i] === 0n).toBe(s === 1));
  });

  test('keeps only what can be seen, and every star where the survey saw it', () => {
    const sky = computeSky([built], { source: built.id, row: 0 }, clear);
    expect(sky.count).toBe(built.count - 1);
    const known = new Map(recorded.map((r) => [BigInt(r.id), towards(r.ra, r.dec)]));
    for (let i = 0; i < built.count; i++) {
      if (built.simulated[i]) continue;
      const d = known.get(built.ids[i])!;
      const pc = Math.hypot(built.x[i], built.y[i], built.z[i]);
      expect(Math.hypot(built.x[i] / pc - d[0], built.y[i] / pc - d[1], built.z[i] / pc - d[2]) * 206_265).toBeLessThan(0.1);
    }
  });

  test('is the same every time', { timeout: 30_000 }, () => {
    expect(new Uint8Array(encodeAway(buildSky(lmc, place, recorded, mix)))).toEqual(new Uint8Array(encodeAway(built)));
  });
});

const DATA = join(import.meta.dirname, '../public/data/away');
describe.skipIf(!existsSync(join(DATA, 'index.json')))('the finished places', () => {
  test('are at most half simulated, and say so truly', () => {
    const { places }: Away = JSON.parse(readFileSync(join(DATA, 'index.json'), 'utf8'));
    expect(places.length).toBeGreaterThan(0);
    for (const p of places) {
      const file = readFileSync(join(DATA, `${p.id}.bin`));
      expect(file.length, p.id).toBeLessThan(5e6);
      const set = decodeAway(`away/${p.id}`, file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
      const share = simulatedShare(computeSky([set], p.star, clear));
      expect(share, p.id).toBeLessThanOrEqual(0.5);
      expect(p.simulated, p.id).toBe(share);
      expect(set.simulated[0], p.id).toBe(0);
      expect(p.star.pos, p.id).toEqual([set.x[0], set.y[0], set.z[0]]);
    }
  });
});
