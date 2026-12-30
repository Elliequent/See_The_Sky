import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodeBlock } from '../src/blocks.ts';
import { NO_DISTANCE } from '../src/catalogue.ts';
import type { StarSet } from '../src/catalogue.ts';
import { decodeDust, dimming, toGalactic } from '../src/dust.ts';
import { MAP_HEIGHT, MAP_WIDTH, decodeBoxes, fillBoxes, glowMap, spread, tintOf } from '../src/glow.ts';
import type { Visible } from '../src/glow.ts';
import type { Vec3 } from '../src/observer.ts';
import { MAG_LIMIT, REDDENING, apparentMag } from '../src/sky.ts';
import { block, evenDust, makeCatalogue, realCatalogue } from './helpers.ts';

const HOME: Vec3 = [0, 0, 0];
const CLEAR = evenDust(0);
const PIXELS = MAP_WIDTH * MAP_HEIGHT;

function visibleOf(...stars: [Vec3, number, number][]): Visible {
  const b = block(...stars);
  return { x: Float32Array.from(b.x), y: Float32Array.from(b.y), z: Float32Array.from(b.z), absMag: b.absMag, colourIndex: b.colourIndex };
}
const NONE = visibleOf();

/** Equatorial axes from galactic ones: the inverse of toGalactic. */
function fromGalactic(g: Vec3): Vec3 {
  return ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map(toGalactic).map((axis) => axis[0] * g[0] + axis[1] * g[1] + axis[2] * g[2]) as Vec3;
}
/** One star of absolute magnitude 3 in the middle of a box, seen from a place that puts it in a given galactic direction. */
function oneBox(towards: Vec3, pc: number): Float32Array {
  const d = fromGalactic(towards);
  return glowMap(fillBoxes([block([[25, 25, 25], 3])]), CLEAR, [], NONE, [25 - pc * d[0], 25 - pc * d[1], 25 - pc * d[2]]);
}
const brightness = (map: Float32Array, i: number) => 0.2126 * map[3 * i] + 0.7152 * map[3 * i + 1] + 0.0722 * map[3 * i + 2];
/** All the light in a map: brightness times area in square degrees. */
function total(map: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < PIXELS; i++) sum += brightness(map, i) * 0.25 * Math.sin(((Math.floor(i / MAP_WIDTH) + 0.5) / MAP_HEIGHT) * Math.PI);
  return sum;
}
const lightOf = (absMag: number, pc: number) => 10 ** (-0.4 * (apparentMag(absMag, pc) - 10));

describe('the glow from a place', () => {
  it('puts light in the right direction', () => {
    const map = oneBox([0, 1, 0], 4000);
    let peak = 0;
    for (let i = 0; i < PIXELS; i++) if (brightness(map, i) > brightness(map, peak)) peak = i;
    expect(Math.abs((peak % MAP_WIDTH) - 180)).toBeLessThanOrEqual(1);
    expect(Math.abs(Math.floor(peak / MAP_WIDTH) - 180)).toBeLessThanOrEqual(1);
  });

  it('keeps all the light', () => {
    // The light may be anywhere in its box, which changes how far away it is a little.
    expect(Math.abs(total(oneBox([1, 0, 0], 2000)) / lightOf(3, 2000) - 1)).toBeLessThan(0.03);
  });

  it('keeps the light near the poles', () => {
    const t = (10 * Math.PI) / 180;
    expect(Math.abs(total(oneBox([Math.sin(t), 0, Math.cos(t)], 2000)) / lightOf(3, 2000) - 1)).toBeLessThan(0.03);
  });

  it('keeps an even sky even, right up to the poles', () => {
    const sum = new Float32Array(3 * PIXELS);
    for (let i = 0; i < PIXELS; i++) sum.fill(0.25 * Math.sin(((Math.floor(i / MAP_WIDTH) + 0.5) / MAP_HEIGHT) * Math.PI), 3 * i, 3 * i + 3);
    for (const v of spread(sum)) if (Math.abs(v - 1) > 0.001) throw new Error(`${v} should be 1`);
  });

  it('stays finite in the middle of a box', () => {
    const map = oneBox([1, 0, 0], 0);
    expect(map.every(Number.isFinite)).toBe(true);
    expect(total(map)).toBeGreaterThan(0);
  });

  it('shows no false spots from the boxes around you', () => {
    const stars: [Vec3, number][] = [];
    for (let x = -175; x < 200; x += 50) for (let y = -175; y < 200; y += 50) for (let z = -175; z < 200; z += 50) stars.push([[x, y, z], 3]);
    const map = glowMap(fillBoxes([block(...stars)]), CLEAR, [], NONE, [3, 1, 7]);
    const values = Array.from({ length: PIXELS }, (_, i) => brightness(map, i)).sort((p, q) => p - q);
    expect(values[Math.floor(PIXELS * 0.999)] / values[PIXELS >> 1]).toBeLessThan(2);
  });

  it('does not count a visible star twice', () => {
    const star: [Vec3, number, number] = [[210, 0, 0], 0, 0.5];
    expect(total(glowMap(fillBoxes([block(star)]), CLEAR, [], NONE, HOME))).toBeGreaterThan(0);
    expect(total(glowMap(fillBoxes([block(star)]), CLEAR, [], visibleOf(star), HOME))).toBe(0);
  });

  it('leaves out single stars the eye can see', () => {
    const seen = (mag: number, flags = 0) => total(glowMap(fillBoxes([]), CLEAR, [makeCatalogue({ pos: [100, 0, 0], absMag: mag - 5, flags })], NONE, [0, 0, 0.001]));
    expect(seen(6)).toBe(0);
    expect(seen(7) / 10 ** 1.2).toBeCloseTo(1, 1);
    expect(seen(7, NO_DISTANCE)).toBe(0);
  });

  it('dims and reddens through dust', () => {
    const boxes = fillBoxes([block([[125, 25, 25], 3])]);
    const from = (perParsec: number) => glowMap(boxes, evenDust(perParsec), [], NONE, HOME);
    const redness = (map: Float32Array) => {
      let [red, blue] = [0, 0];
      for (let i = 0; i < map.length; i += 3) [red, blue] = [red + map[i], blue + map[i + 2]];
      return red / blue;
    };
    expect(total(from(0.002))).toBeLessThan(total(from(0)));
    expect(redness(from(0.002))).toBeGreaterThan(redness(from(0)));
  });

  it('matches adding up the real stars one by one', async () => {
    const dir = join(import.meta.dirname, '../public/data');
    if (!existsSync(join(dir, 'glow.bin'))) throw new Error('Glow data is missing: run npm run data:glow');
    const open = (name: string) => new Uint8Array(gunzipSync(readFileSync(join(dir, name)))).buffer as ArrayBuffer;
    const load = (path: string) => decodeBlock(new Uint8Array(readFileSync(join(dir, `blocks/${path}.bin`))).buffer as ArrayBuffer);
    const dust = decodeDust(open('dust.bin'));
    const singles: StarSet[] = [await realCatalogue(), { id: 'bright/all', ...load('bright/all') }];
    const sum = new Float32Array(3 * PIXELS);
    const add = (p: Vec3, absMag: number, colour: number, times: number) => {
      const pc = Math.hypot(...p);
      const lost = dimming(dust, HOME, p);
      const mag = apparentMag(absMag, pc) + lost;
      if (mag <= MAG_LIMIT) return;
      const g = toGalactic(p);
      const column = Math.floor((Math.atan2(g[1], g[0]) / Math.PI) * 360 + 720) % 720;
      const row = Math.min(359, Math.floor((0.5 - Math.asin(g[2] / pc) / Math.PI) * 360));
      const tint = tintOf(colour + lost / REDDENING);
      for (let k = 0; k < 3; k++) sum[3 * (row * 720 + column) + k] += times * 10 ** (-0.4 * (mag - 10)) * tint[k];
    };
    for (const s of singles) {
      for (let i = s.id === 'named' ? 1 : 0; i < s.count; i++) {
        if (!(s.flags && s.flags[i] & NO_DISTANCE)) add([s.x[i], s.y[i], s.z[i]], s.absMag[i], s.colourIndex[i], 1);
      }
    }
    // One very faint star in 20 stands for the rest, which keeps this quick.
    const visible: [Vec3, number, number][] = [];
    let turn = 0;
    for (const path of JSON.parse(readFileSync(join(dir, 'blocks/index.json'), 'utf8')) as string[]) {
      if (path.startsWith('bright/')) continue;
      const s = load(path);
      for (let i = 0; i < s.count; i++) {
        const p: Vec3 = [s.x[i], s.y[i], s.z[i]];
        const clear = apparentMag(s.absMag[i], Math.hypot(...p));
        if (clear <= MAG_LIMIT && clear + dimming(dust, HOME, p) <= MAG_LIMIT) visible.push([p, s.absMag[i], s.colourIndex[i]]);
        else if (clear < 12) add(p, s.absMag[i], s.colourIndex[i], 1);
        else if (turn++ % 20 === 0) add(p, s.absMag[i], s.colourIndex[i], 20);
      }
    }
    const truth = spread(sum);
    const map = glowMap(decodeBoxes(open('glow.bin')), dust, singles, visibleOf(...visible), HOME);
    expect(Math.abs(total(map) / total(truth) - 1)).toBeLessThan(0.03);
    const average = total(truth) / 41_253;
    const off: number[] = [];
    for (let i = 0; i < PIXELS; i++) if (brightness(truth, i) > average) off.push(Math.abs(brightness(map, i) / brightness(truth, i) - 1));
    off.sort((a, b) => a - b);
    expect(off[off.length >> 1]).toBeLessThan(0.05);
    expect(off[Math.floor(off.length * 0.9)]).toBeLessThan(0.14);
  }, 60_000);
});
