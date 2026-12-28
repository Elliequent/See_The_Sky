import { NO_DISTANCE } from './catalogue.ts';
import type { Catalogue } from './catalogue.ts';

/** Faintest star a person can see from a very dark place. */
export const MAG_LIMIT = 6.5;
/** The catalogue rounds its magnitudes, so stars exactly at the limit need a little slack. */
const ROUNDING = 0.002;

export interface Sky {
  host: number;
  count: number;
  /** Catalogue index of each visible star. */
  index: Uint32Array;
  /** Unit vectors, three numbers per star, in catalogue axes. */
  dir: Float32Array;
  mag: Float32Array;
  omittedNoDistance: number;
  /** Stars at exactly the host's position, so their direction is unknown. */
  omittedCoincident: number;
}

export function apparentMag(absMag: number, pc: number): number {
  return absMag + 5 * Math.log10(pc / 10);
}

export function computeSky(c: Catalogue, host: number): Sky {
  const index: number[] = [];
  const dir: number[] = [];
  const mags: number[] = [];
  let omittedNoDistance = 0;
  let omittedCoincident = 0;
  const fromSun = host === 0;

  for (let i = 0; i < c.count; i++) {
    if (i === host) continue;
    if (c.flags[i] & NO_DISTANCE) {
      if (fromSun) {
        index.push(i);
        dir.push(c.x[i], c.y[i], c.z[i]);
        mags.push(c.absMag[i]);
      } else omittedNoDistance++;
      continue;
    }
    const dx = c.x[i] - c.x[host];
    const dy = c.y[i] - c.y[host];
    const dz = c.z[i] - c.z[host];
    const pc = Math.hypot(dx, dy, dz);
    if (pc === 0) {
      omittedCoincident++;
      continue;
    }
    const mag = apparentMag(c.absMag[i], pc);
    if (mag > MAG_LIMIT + ROUNDING) continue;
    index.push(i);
    dir.push(dx / pc, dy / pc, dz / pc);
    mags.push(mag);
  }

  return {
    host,
    count: index.length,
    index: Uint32Array.from(index),
    dir: Float32Array.from(dir),
    mag: Float32Array.from(mags),
    omittedNoDistance,
    omittedCoincident,
  };
}

/** Linear RGB for a B-V colour index, scaled so the strongest channel is 1. */
export function starColour(bv: number): [number, number, number] {
  if (Number.isNaN(bv)) return [1, 1, 1];
  const b = Math.min(2, Math.max(-0.4, bv));
  // Ballesteros (2012): colour index to temperature.
  const t = 4600 * (1 / (0.92 * b + 1.7) + 1 / (0.92 * b + 0.62));
  // Kim et al. (2002): temperature to chromaticity on the black-body curve.
  const u = 1000 / t;
  const x = t < 4000
    ? -0.2661239 * u ** 3 - 0.234358 * u ** 2 + 0.8776956 * u + 0.17991
    : -3.0258469 * u ** 3 + 2.1070379 * u ** 2 + 0.2226347 * u + 0.24039;
  const y = t < 4000
    ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
    : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483;
  const X = x / y;
  const Z = (1 - x - y) / y;
  const rgb = [
    3.2406 * X - 1.5372 - 0.4986 * Z,
    -0.9689 * X + 1.8758 + 0.0415 * Z,
    0.0557 * X - 0.204 + 1.057 * Z,
  ].map((v) => Math.max(0, v));
  const top = Math.max(...rgb);
  return [rgb[0] / top, rgb[1] / top, rgb[2] / top];
}

/** How a star of this magnitude is drawn: size in pixels, and opacity. */
export function starLook(mag: number): { size: number; alpha: number } {
  return {
    size: Math.min(40, 2 + 1.1 * Math.max(0, 2.6 - mag)),
    alpha: Math.min(1, 0.12 * 10 ** (0.24 * (MAG_LIMIT - mag))),
  };
}
