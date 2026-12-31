import { expect, test } from 'vitest';
import { rowsOf, tableOf } from '../scripts/fits.ts';
import { checkCovered, chunksToRead, hubbleToV } from '../scripts/fetch-hubble.ts';

const card = (text: string) => text.padEnd(80);
const block = (cards: string[]) => {
  const text = cards.map(card).join('');
  return Buffer.from(text.padEnd(Math.ceil(text.length / 2880) * 2880), 'latin1');
};
const header = Buffer.concat([
  block(['SIMPLE  =                    T', 'NAXIS   =                    0', 'END']),
  block(["XTENSION= 'BINTABLE'", 'NAXIS   =                    2', 'NAXIS1  =                   16', 'NAXIS2  =                    3', 'TFIELDS =                    4',
    "TTYPE1  = 'RA      '           / degrees", "TFORM1  = 'D       '", "TTYPE2  = 'mag     '", "TFORM2  = 'E       '", "TTYPE3  = 'flag    '", "TFORM3  = 'I       '",
    "TTYPE4  = 'good    '", "TFORM4  = '2L      '", 'END']),
]);
const row = (ra: number, mag: number, good: boolean) => {
  const b = Buffer.alloc(16);
  b.writeDoubleBE(ra, 0);
  b.writeFloatBE(mag, 8);
  b.write(good ? 'T' : 'F', 14, 'latin1');
  return b;
};

test('finds where a table starts and what is in it', () => {
  const t = tableOf(header);
  expect(t).toMatchObject({ start: 5760, width: 16, rows: 3 });
  const data = Buffer.concat([row(23.5, 24.25, true), row(23.6, 25.5, false)]);
  expect(rowsOf(t, data, ['mag', 'RA', 'good'])).toEqual([[24.25, 23.5, 1], [25.5, 23.6, 0]]);
});

test('refuses a missing column, or part of a row', () => {
  const t = tableOf(header);
  expect(() => rowsOf(t, row(1, 2, true), ['colour'])).toThrow('no column colour');
  expect(() => rowsOf(t, row(1, 2, true).subarray(0, 15), ['mag'])).toThrow('cut off');
  expect(() => tableOf(header.subarray(0, 3000))).toThrow('header');
});

test.each([
  // From V, B-V and V-I of typical stars (Pecaut and Mamajek 2013), through the published conversion (Sirianni 2005).
  ['Vega', 0, 0], ['the Sun', 0.65, 0.7], ['a blue giant', -0.2, -0.23], ['a red giant', 1.15, 1.17],
])('turns Hubble brightness into V for %s', (_, bv, vi) => {
  const v = 22;
  const f475w = v + bv + 0.022 - 0.389 * bv - 0.032 * bv ** 2;
  const seen = hubbleToV(f475w, v - vi);
  expect(Math.abs(seen.v - v)).toBeLessThan(0.05);
  expect(Math.abs(seen.bv - bv)).toBeLessThan(0.05);
});

test('reads each patch of a file from its bright end, only as deep as the distance needs', () => {
  // Two patches, one right here and one 1,000 parsecs off. In each, stars run from bright to faint.
  const probe = (mag: number, away: number) => ({ mag, away });
  const probes = [probe(20, 0), probe(24, 0), probe(26, 0), probe(28, 0), probe(20, 1000), probe(22, 1000), probe(24, 1000), probe(27, 1000)];
  // The second patch starts somewhere inside the fourth stretch, so that has to be read too.
  expect(chunksToRead(probes, (away) => (away < 100 ? 26.5 : 21.5))).toEqual([0, 1, 2, 3, 4]);
});

test('a hole in what was fetched around a place is noticed', () => {
  const place = { id: 'm33-disc', ra: 23.455, dec: 30.533 };
  const around = Array.from({ length: 4000 }, (_, i) => {
    const [angle, far] = [i * 2.4, Math.sqrt(i / 4000) * (100 / 3600)];
    return { ra: place.ra + (far * Math.cos(angle)) / Math.cos((place.dec * Math.PI) / 180), dec: place.dec + far * Math.sin(angle) };
  });
  expect(() => checkCovered(around, place)).not.toThrow();
  expect(() => checkCovered(around.filter((s) => s.ra > place.ra - 0.005), place)).toThrow('m33-disc');
  expect(() => checkCovered(around.filter((s) => Math.hypot(s.ra - place.ra, s.dec - place.dec) > 0.02), place)).toThrow('m33-disc');
});
