import { describe, expect, test } from 'vitest';
import { MAP_HEIGHT, MAP_WIDTH } from '../src/glow.ts';
import type { Vec3 } from '../src/observer.ts';
import { GALACTIC_CENTRE, MILKY_WAY, cloudVeil, discVeil, lightOfWhole, milkyWayLamps, veilMap, without } from '../scripts/galaxy-glow.ts';
import { GALAXIES } from '../scripts/galaxies.ts';
import { across, planeDistance, poleOf, seeded, towards } from '../scripts/galaxy-maths.ts';
import { toGalactic } from '../src/dust.ts';

/** Light in a map: brightness times area, by angle from a direction in galactic axes. */
function sumOver(map: Float32Array, each: (light: number, d: Vec3) => void) {
  for (let row = 0; row < MAP_HEIGHT; row++) {
    const lat = Math.PI / 2 - ((row + 0.5) / MAP_HEIGHT) * Math.PI;
    const area = 0.25 * Math.cos(lat);
    for (let col = 0; col < MAP_WIDTH; col++) {
      const at = 3 * (row * MAP_WIDTH + col);
      const lon = ((col + 0.5) / MAP_WIDTH) * 2 * Math.PI;
      const l = 0.2126 * map[at] + 0.7152 * map[at + 1] + 0.0722 * map[at + 2];
      if (l) each(l * area, [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]);
    }
  }
}

describe('a galaxy\'s own glow', () => {
  const [lmc, , m33, m31] = GALAXIES;
  const total = (light: Float64Array, step: number) => {
    let n = 0;
    for (let i = 0; i < light.length; i += 3) n += (0.2126 * light[i] + 0.7152 * light[i + 1] + 0.0722 * light[i + 2]) * step ** 2;
    return n;
  };

  test.each([m33, m31])('$name has all its published light', (g) => {
    const v = discVeil(g);
    expect(total(v.light, v.step) / lightOfWhole(g)).toBeCloseTo(1, 2);
  });

  test('a Cloud keeps its pattern, but has the published light and loses the stars in front of it', () => {
    const cell = (ra: number, dec: number, v: number, colourIndex: number, k: number) => ({ cell: k, dir: towards(ra, dec), v, colourIndex });
    const front = Array.from({ length: 400 }, (_, k) => cell(74 + (k % 20) * 0.6, -72 + Math.floor(k / 20) * 0.22, 12, 1, k));
    const v = cloudVeil(lmc, [...front, cell(80.6, -69.8, 6, 0.3, 500), cell(84, -69.8, 7, 0.9, 501)]);
    expect(total(v.light, v.step) / lightOfWhole(lmc)).toBeCloseTo(1, 1);
    const middle = 3 * (140 * v.side + 140);
    expect(v.light[middle + 2]).toBeGreaterThan(v.light[middle]);
    expect(v.light[3 * (20 * v.side + 20)]).toBe(0);
  });

  test('looks from inside as its light, spread through its depth, would', () => {
    // Compared with adding up a million separate lights by hand.
    const v = discVeil(m33);
    const at = towards(23.55, 30.75).map((x) => x * planeDistance(m33, 23.55, 30.75)) as Vec3;
    const place = at.map((x, k) => x + 900 * poleOf(m33)[k]) as Vec3;
    const random = seeded('check');
    const pole = poleOf(m33);
    const [a, b] = [across(pole, 0), across(pole, 90)];
    const down = pole.map((p) => -p) as Vec3;
    let [wanted, wantedDown] = [0, 0];
    const N = 1_000_000;
    for (let i = 0; i < N; i++) {
      const r = -m33.profile!.length * Math.log((1 - random()) * (1 - random()));
      const turn = 2 * Math.PI * random();
      const h = (random() < 0.5 ? 1 : -1) * -m33.thickness * Math.log(1 - random());
      const d = [0, 1, 2].map((k) => towards(m33.ra, m33.dec)[k] * m33.distance + r * (Math.cos(turn) * a[k] + Math.sin(turn) * b[k]) + h * pole[k] - place[k]);
      const pc = Math.hypot(...d);
      if (pc < 3) continue;
      const light = ((lightOfWhole(m33) / N) * 1e6) / pc ** 2;
      wanted += light;
      if ((d[0] * down[0] + d[1] * down[1] + d[2] * down[2]) / pc > Math.cos(Math.PI / 6)) wantedDown += light;
    }
    let [seen, seenDown] = [0, 0];
    const axis = toGalactic(down);
    sumOver(veilMap(m33, v, place), (l, d) => {
      seen += l;
      if (d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2] > Math.cos(Math.PI / 6)) seenDown += l;
    });
    expect(seen / wanted).toBeGreaterThan(0.93);
    expect(seen / wanted).toBeLessThan(1.07);
    expect(seenDown / wantedDown).toBeGreaterThan(0.93);
    expect(seenDown / wantedDown).toBeLessThan(1.07);
  }, 30_000);

  test('does not count a star twice', () => {
    const v = discVeil(m33);
    const p = towards(m33.ra, m33.dec).map((x) => x * m33.distance);
    const stars = { count: 1, x: Float64Array.of(p[0]), y: Float64Array.of(p[1]), z: Float64Array.of(p[2]), absMag: Float32Array.of(-8) };
    expect((total(v.light, v.step) - total(without(m33, v, stars).light, v.step)) / 10 ** (0.4 * 8)).toBeCloseTo(1, 1);
  });
});

describe('the Milky Way from outside', () => {
  const lamps = milkyWayLamps();
  const all = lamps.reduce((n, l) => n + l.light, 0);

  test('is as bright as published', () => {
    expect(-2.5 * Math.log10(all)).toBeCloseTo(MILKY_WAY.absMag, 2);
  });

  test('is centred on the middle of the Galaxy, and flat', () => {
    const middle = lamps.reduce((m, l) => m.map((v, k) => v + (l.pos[k] * l.light) / all) as Vec3, [0, 0, 0] as Vec3);
    expect(Math.hypot(...middle.map((v, k) => v - GALACTIC_CENTRE[k]))).toBeLessThan(700);
    const heights = lamps.reduce((n, l) => n + (Math.abs(toGalactic(l.pos)[2]) * l.light) / all, 0);
    expect(heights).toBeLessThan(500);
  });

  test('hangs in the right part of the Large Cloud\'s sky, at about the right size', () => {
    const lmc = GALAXIES[0];
    const place = towards(lmc.ra, lmc.dec).map((v) => v * lmc.distance) as Vec3;
    const to = toGalactic([GALACTIC_CENTRE[0] - place[0], GALACTIC_CENTRE[1] - place[1], GALACTIC_CENTRE[2] - place[2]]);
    const pc = Math.hypot(...to);
    let [total, near] = [0, 0];
    const mean: Vec3 = [0, 0, 0];
    // Half of a disc's light is within 1.68 scale lengths.
    const half = Math.atan((1.68 * MILKY_WAY.length) / pc);
    for (const { pos, light } of lamps) {
      const d = toGalactic([pos[0] - place[0], pos[1] - place[1], pos[2] - place[2]]);
      const far = Math.hypot(...d);
      const l = light / far ** 2;
      total += l;
      d.forEach((x, k) => (mean[k] += (x / far) * l));
      if (Math.acos(Math.min(1, (d[0] * to[0] + d[1] * to[1] + d[2] * to[2]) / pc / far)) < half) near += l;
    }
    const size = Math.hypot(...mean);
    expect(Math.acos((mean[0] * to[0] + mean[1] * to[1] + mean[2] * to[2]) / pc / size) * 180 / Math.PI).toBeLessThan(1);
    // Tilted, so more of it falls inside the circle; and the bulge is packed in the middle.
    expect(near / total).toBeGreaterThan(0.5);
    expect(near / total).toBeLessThan(0.75);
  });
});
