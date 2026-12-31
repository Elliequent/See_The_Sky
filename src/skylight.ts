import { dot } from './observer.ts';
import type { Vec3 } from './observer.ts';

/** Light falling on the ground: an even part, and how it changes as a slope turns to the east, up, or to the south. */
export interface SkyLight {
  even: Vec3;
  x: Vec3;
  y: Vec3;
  z: Vec3;
  /** The colour far-off hills fade into. */
  haze: Vec3;
}

/** One piece of the sky, as it is drawn: which way (world axes), its colour, and how much of it there is. */
export interface Sample {
  dir: Vec3;
  colour: Vec3;
  weight: number;
}

/** Even an empty sky leaves a trace of light, so that the ground is never a hole in the picture. */
const LEAST: Vec3 = [0.0014, 0.0016, 0.0022];
const NIGHT: Vec3 = [0.012, 0.014, 0.024];
const grey = (c: Vec3) => (c[0] + c[1] + c[2]) / 3;

/**
 * Adds up the sky as it is shown, so the ground is lit by what you see. An eye opens up in the dark, so faint light is
 * lifted far more than strong light. Its colour is kept.
 */
export function skylightFrom(samples: Iterable<Sample>): SkyLight {
  const even: Vec3 = [0, 0, 0];
  const [x, y, z]: Vec3[] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const low: Vec3 = [0, 0, 0];
  let lowWeight = 0;
  for (const { dir, colour, weight } of samples) {
    if (dir[1] <= 0) continue;
    const nearHorizon = dir[1] > 0.02 && dir[1] < 0.3;
    if (nearHorizon) lowWeight += weight;
    for (let k = 0; k < 3; k++) {
      const light = 0.5 * colour[k] * weight;
      even[k] += light;
      x[k] += light * dir[0];
      y[k] += light * dir[1];
      z[k] += light * dir[2];
      if (nearHorizon) low[k] += colour[k] * weight;
    }
  }
  const strength = grey(even) + 0.6 * grey(y) + grey(LEAST);
  const gain = Math.min(0.95, 0.72 * strength ** 0.42) / strength;
  const lift = (v: Vec3) => v.map((c) => c * gain) as Vec3;
  return {
    even: even.map((c, k) => (c + LEAST[k]) * gain) as Vec3,
    x: lift(x), y: lift(y), z: lift(z),
    haze: low.map((c, k) => Math.min(0.3, lowWeight ? (0.32 * c) / lowWeight : 0) + NIGHT[k]) as Vec3,
  };
}

/** Light on a slope that faces a direction. The ground's shader does the same. */
export function lightOn(l: SkyLight, facing: Vec3): Vec3 {
  return l.even.map((c, k) => Math.max(0, c + dot([l.x[k], l.y[k], l.z[k]], facing))) as Vec3;
}
