import { describe, expect, test } from 'vitest';
import type { Vec3 } from '../src/observer.ts';
import { fromGalactic, toGalactic } from '../src/dust.ts';
import { MAP_HEIGHT, MAP_WIDTH } from '../src/glow.ts';
import { lightOn, skylightFrom } from '../src/skylight.ts';
import { SoftLight } from '../src/soft-light.ts';

const UP: Vec3 = [0, 1, 0];
const EAST: Vec3 = [Math.SQRT1_2, Math.SQRT1_2, 0];
const WEST: Vec3 = [-Math.SQRT1_2, Math.SQRT1_2, 0];
const total = (c: Vec3) => c[0] + c[1] + c[2];
/** The whole sky, evenly bright. */
function* even(colour: Vec3, below = true) {
  const n = 4000;
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const angle = i * 2.399963;
    const r = Math.sqrt(1 - y * y);
    if (y > 0 || below) yield { dir: [r * Math.cos(angle), y, r * Math.sin(angle)] as Vec3, colour, weight: 1 / n };
  }
}

describe('light from the sky', () => {
  test('an even sky lights slopes alike on every side', () => {
    const l = skylightFrom(even([0.2, 0.2, 0.2]));
    expect(total(lightOn(l, EAST)) / total(lightOn(l, WEST))).toBeCloseTo(1, 2);
    expect(total(lightOn(l, UP))).toBeGreaterThan(total(lightOn(l, EAST)));
  });
  test('light from the east is stronger on slopes that face east', () => {
    const l = skylightFrom([{ dir: [0.8, 0.6, 0], colour: [1, 1, 1], weight: 0.1 }]);
    expect(total(lightOn(l, EAST))).toBeGreaterThan(1.5 * total(lightOn(l, WEST)));
  });
  test('light from below the horizon does not count', () => {
    expect(skylightFrom(even([0.2, 0.2, 0.2], true))).toEqual(skylightFrom(even([0.2, 0.2, 0.2], false)));
  });
  test('a brighter sky gives a brighter ground, but never a white one', () => {
    const at = (k: number) => total(lightOn(skylightFrom(even([0.3 * k, 0.3 * k, 0.3 * k])), UP));
    expect(at(0.01)).toBeLessThan(at(0.1));
    expect(at(0.1)).toBeLessThan(at(1));
    expect(at(100)).toBeLessThan(3 * 1.6);
  });
  test('a black sky still leaves something to see', () => {
    expect(total(lightOn(skylightFrom([]), UP))).toBeGreaterThan(0.02);
  });
  test('the ground takes the colour of the sky', () => {
    const [r, g, b] = lightOn(skylightFrom(even([0.1, 0.1, 0.3])), UP);
    expect(r / g).toBeCloseTo(1, 1);
    expect(b / g).toBeGreaterThan(2);
  });
  test('no slope gets less than no light', () => {
    const l = skylightFrom([{ dir: [1, 0.01, 0], colour: [1, 1, 1], weight: 1 }]);
    expect(Math.min(...lightOn(l, [-1, 0, 0]))).toBeGreaterThanOrEqual(0);
  });
});

describe('the sky as it is drawn', () => {
  const brightest = (all: { dir: Vec3; colour: Vec3 }[]) => all.reduce((a, b) => (total(b.colour) > total(a.colour) ? b : a));
  test('galactic axes there and back', () => {
    fromGalactic(toGalactic([0.36, 0.48, 0.8])).forEach((v, k) => expect(v).toBeCloseTo([0.36, 0.48, 0.8][k], 6));
  });
  test('is black with nothing in it', () => {
    expect(brightest([...new SoftLight().samples(true)]).colour).toEqual([0, 0, 0]);
  });
  test('has the glow where the map says, once it has appeared', () => {
    const soft = new SoftLight();
    const glow = new Float32Array(3 * MAP_WIDTH * MAP_HEIGHT);
    // A quarter of the way round the Milky Way, a little north of it.
    for (let j = 140; j < 160; j++) for (let i = 170; i < 190; i++) glow.set([300, 300, 300], 3 * (j * MAP_WIDTH + i));
    soft.setGlow(glow, 1);
    expect(total(brightest([...soft.samples(false)]).colour)).toBe(0);
    const found = brightest([...soft.samples(true)]);
    const [x, y, z] = toGalactic(found.dir);
    expect(y).toBeGreaterThan(0.9);
    expect(Math.abs(x)).toBeLessThan(0.1);
    expect(z).toBeGreaterThan(0.1);
    expect(total(found.colour)).toBeGreaterThan(0.6);
    expect(Math.max(...found.colour)).toBeLessThan(0.95);
  });
  test('has a nebula in its place and colour', () => {
    const soft = new SoftLight();
    const dir = fromGalactic([0, 0, 1]);
    soft.setPatches([{ dir, axis: fromGalactic([1, 0, 0]), long: 0.4, wide: 0.2, strength: 200, tint: [1.6, 0.7, 1] }]);
    const found = brightest([...soft.samples(false)]);
    expect(found.dir.reduce((n, v, k) => n + v * dir[k], 0)).toBeGreaterThan(0.99);
    expect(found.colour[0]).toBeGreaterThan(found.colour[1]);
  });
});
