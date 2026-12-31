import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { NO_DISTANCE, decode, encode } from '../src/catalogue.ts';
import { validateHip2, validateHyg } from '../scripts/fetch-data.ts';
import { buildCatalogue } from '../scripts/build-catalogue.ts';

const HYG_HEAD = '"id","hip","hd","hr","gl","bf","proper","ra","dec","dist","mag","absmag","ci","x","y","z","bayer","flam","con"';
interface Row { id: number; hip?: number; gl?: string; proper?: string; dist?: number; mag: number; ci?: string; bayer?: string; flam?: string; con?: string }
const row = (r: Row) => {
  const d = r.dist ?? 10;
  return [r.id, r.hip ?? '', '', '', `"${r.gl ?? ''}"`, '', `"${r.proper ?? ''}"`, 0, 0, d, r.mag, r.mag - 5 * Math.log10(Math.max(d, 1e-9) / 10), r.ci ?? '0.5', d, 0, 0, r.bayer ?? '', r.flam ?? '', r.con ?? ''].join(',');
};
const hyg = (...rows: Row[]) => [HYG_HEAD, row({ id: 0, proper: 'Sol', dist: 0, mag: -26.7 }), ...rows.map(row)].join('\n');
const HIP_HEAD = '#comment\n\nHIP\tPlx\te_Plx\n \tmas\tmas\n---\t---\t---\n';
const hip2 = (...rows: [number, number, number][]) => HIP_HEAD + rows.map((r) => r.join('\t')).join('\n') + '\n\n';
const namesOf = (h: string, p: string) => buildCatalogue(h, p).names.map((n) => n.name);

describe('download validation', () => {
  test('rejects an error page', () => {
    expect(() => validateHip2('<!doctype html><html></html>')).toThrow(/not a star catalogue/);
    expect(() => validateHyg('<html></html>')).toThrow(/not a star catalogue/);
  });
  test('rejects a cut-off file', () => {
    expect(() => validateHip2(HIP_HEAD + '1\t4.5\t1.3\n'.repeat(50_000))).toThrow(/incomplete/);
    expect(() => validateHyg(HYG_HEAD + '\n' + '1,2\n'.repeat(50_000))).toThrow(/incomplete/);
  });
});

// The original downloads are only on a computer that prepared the data itself, so not where the site is published.
const raw = (name: string) => new URL(`../data/raw/${name}`, import.meta.url);
const downloaded = existsSync(raw('hyg_v41.csv')) && existsSync(raw('hip2.tsv'));

describe.skipIf(!downloaded)('a real download missing only its tail', () => {
  const hygFile = downloaded ? readFileSync(raw('hyg_v41.csv'), 'utf8') : '';
  const hipFile = downloaded ? readFileSync(raw('hip2.tsv'), 'utf8') : '';
  test('the whole files are accepted', () => {
    expect(() => validateHyg(hygFile)).not.toThrow();
    expect(() => validateHip2(hipFile)).not.toThrow();
  });
  test.each([1, 60, 250, 5000])('HYG cut by %i characters is rejected', (n) => {
    expect(() => validateHyg(hygFile.slice(0, -n))).toThrow(/incomplete/);
  });
  test.each([3, 12, 20_000])('Hipparcos cut by %i characters is rejected', (n) => {
    expect(() => validateHip2(hipFile.slice(0, -n))).toThrow(/incomplete/);
  });
});

describe('file format', () => {
  const names = [{ name: 'Sol', aliases: ['Sun'] }, { name: 'B', aliases: [] }];
  const cat = {
    id: 'named', count: 2, x: new Float64Array([0, 1.000001]), y: new Float64Array([0, 2]), z: new Float64Array([0, -3]),
    absMag: new Float32Array([4.85, 1]), colourIndex: new Float32Array([0.656, NaN]),
    distError: new Float32Array([0, NaN]), flags: new Uint8Array([0, NO_DISTANCE]),
  };
  test('round trips', () => {
    expect(decode(encode(cat), names)).toEqual({ ...cat, names });
  });
  test('rejects damaged files', () => {
    const buf = encode(cat);
    expect(() => decode(buf.slice(0, buf.byteLength - 4), names)).toThrow(/damaged/);
    expect(() => decode(new TextEncoder().encode('<!doctype html><html></html>').buffer as ArrayBuffer, names)).toThrow(/damaged/);
    expect(() => decode(buf, names.slice(1))).toThrow(/names/);
  });
});

describe('which stars are kept', () => {
  test('stars visible from Earth survive a poor distance; faint ones do not', () => {
    const out = namesOf(
      hyg({ id: 1, hip: 1, mag: 5 }, { id: 2, hip: 2, mag: 8 }, { id: 3, hip: 3, mag: 8 }),
      hip2([1, 10, 3], [2, 10, 3], [3, 10, 1]));
    expect(out).toEqual(['Sol', 'HIP 1', 'HIP 3']);
  });
  test('a negative parallax counts as a poor distance', () => {
    const c = buildCatalogue(hyg({ id: 1, hip: 1, mag: 8 }, { id: 2, hip: 2, mag: 5 }), hip2([1, -4, 0.1], [2, -4, 0.1]));
    expect(c.names.map((n) => n.name)).toEqual(['Sol', 'HIP 2']);
    expect(c.distError[1]).toBeGreaterThan(0.2);
  });
  test('faint stars from the Gliese list are kept with error not recorded', () => {
    const c = buildCatalogue(hyg({ id: 1, gl: 'Gl 1', mag: 12 }), hip2());
    expect(c.names[1].name).toBe('Gl 1');
    expect(c.distError[1]).toBeNaN();
  });
  test('without a distance, only stars visible from Earth are kept, as directions', () => {
    const c = buildCatalogue(hyg({ id: 1, hip: 1, mag: 4, dist: 100000 }, { id: 2, hip: 2, mag: 8, dist: 100000 }), hip2([1, 0.01, 0.5], [2, 0.01, 0.5]));
    expect(c.count).toBe(2);
    expect(c.flags[1] & NO_DISTANCE).toBeTruthy();
    expect(c.x[1]).toBeCloseTo(1, 10);
    expect(c.absMag[1]).toBeCloseTo(4, 5);
  });
  test('stores the distance error as a fraction', () => {
    expect(buildCatalogue(hyg({ id: 1, hip: 1, mag: 5 }), hip2([1, 6.55, 0.83])).distError[1]).toBeCloseTo(0.127, 3);
  });
  test('the Sun is first, at the origin', () => {
    const c = buildCatalogue(hyg({ id: 1, hip: 1, mag: 5 }), hip2([1, 10, 1]));
    expect([c.x[0], c.y[0], c.z[0]]).toEqual([0, 0, 0]);
    expect(c.names[0]).toMatchObject({ name: 'Sol', aliases: expect.arrayContaining(['Sun']) });
  });
  test('a damaged row stops the build', () => {
    const broken = hyg({ id: 1, hip: 1, mag: 5 }).split(',').slice(0, -12).join(',');
    expect(() => buildCatalogue(broken, hip2([1, 10, 1]))).toThrow(/damaged row/);
  });
  test('missing colour is NaN, not zero', () => {
    expect(buildCatalogue(hyg({ id: 1, hip: 1, mag: 5, ci: '' }), hip2([1, 10, 1])).colourIndex[1]).toBeNaN();
  });
  test('names prefer proper, then Bayer, then Flamsteed, then HIP; the rest are aliases', () => {
    const c = buildCatalogue(hyg(
      { id: 1, hip: 1, mag: 1, proper: 'Betelgeuse', bayer: 'Alp', flam: '58', con: 'Ori' },
      { id: 2, hip: 2, mag: 3, bayer: 'Eta', con: 'Ori' }, { id: 3, hip: 3, mag: 5, flam: '51', con: 'Peg' }), hip2([1, 10, 1], [2, 10, 1], [3, 10, 1]));
    expect(c.names.map((n) => n.name)).toEqual(['Sol', 'Betelgeuse', 'Eta Orionis', '51 Pegasi']);
    expect(c.names[1].aliases).toEqual(['Alpha Orionis', 'Alpha Ori', '58 Orionis', '58 Ori', 'HIP 1']);
  });
});
