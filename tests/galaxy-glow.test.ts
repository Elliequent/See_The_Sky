import { describe, expect, test } from 'vitest';
import { MAP_HEIGHT, MAP_WIDTH } from '../src/glow.ts';
import type { Vec3 } from '../src/observer.ts';
import { GALACTIC_CENTRE, MILKY_WAY, lampMap, milkyWayLamps } from '../scripts/galaxy-glow.ts';
import type { Lamp } from '../scripts/galaxy-glow.ts';
import { GALAXIES } from '../scripts/galaxies.ts';
import { towards } from '../scripts/galaxy-maths.ts';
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

describe('a glow made of lamps', () => {
  test('holds all their light, dimmed by distance', () => {
    const lamps: Lamp[] = [
      { pos: [1000, 200, -300], light: 5000, colourIndex: 0.5 }, { pos: [-400, 900, 100], light: 800, colourIndex: 1.2 },
    ];
    const place: Vec3 = [100, 0, 0];
    const wanted = lamps.reduce((n, l) => n + l.light * 1e4 * 100 / ((l.pos[0] - 100) ** 2 + l.pos[1] ** 2 + l.pos[2] ** 2), 0);
    let total = 0;
    sumOver(lampMap(lamps, place), (l) => (total += l));
    expect(total / wanted).toBeCloseTo(1, 2);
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
    const map = lampMap(lamps, place);
    let [total, near] = [0, 0];
    const mean: Vec3 = [0, 0, 0];
    // Half of a disc's light is within 1.68 scale lengths.
    const half = Math.atan((1.68 * MILKY_WAY.length) / pc);
    sumOver(map, (l, d) => {
      total += l;
      d.forEach((v, k) => (mean[k] += v * l));
      if (Math.acos(Math.min(1, (d[0] * to[0] + d[1] * to[1] + d[2] * to[2]) / pc)) < half) near += l;
    });
    const size = Math.hypot(...mean);
    expect(Math.acos((mean[0] * to[0] + mean[1] * to[1] + mean[2] * to[2]) / pc / size) * 180 / Math.PI).toBeLessThan(1);
    // Tilted, so more of it falls inside the circle; and the bulge is packed in the middle.
    expect(near / total).toBeGreaterThan(0.5);
    expect(near / total).toBeLessThan(0.75);
  });
});
