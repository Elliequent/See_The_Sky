import type { AwaySet } from '../src/away.ts';
import type { Vec3 } from '../src/observer.ts';
import { MAG_LIMIT, apparentMag } from '../src/sky.ts';
import type { Recorded } from './fetch-galaxies.ts';
import type { AwayPlace, GalaxyShape } from './galaxies.ts';
import { across, depthOf, planeDistance, seeded, towards } from './galaxy-maths.ts';
import { BINS, binOf, magOf, missing, reachOf } from './star-mix.ts';
import type { Mix } from './star-mix.ts';

const DEG = Math.PI / 180;
/** Parsecs to either side of the place within which stars of a bin are counted, and missing ones added. */
export const ASIDE = (bin: number) => Math.min(5000, Math.max(100, reachOf(magOf(bin) - 0.125)));

/** The sky at a place: every recorded star that could be seen, at an estimated depth, and the ones the survey missed. */
export function buildSky(g: GalaxyShape, p: AwayPlace, recorded: Recorded[], mix: Mix): AwaySet {
  const random = seeded(p.id);
  const middle = towards(p.ra, p.dec);
  const aside = (r: { ra: number; dec: number }) => {
    const d = towards(r.ra, r.dec);
    return Math.hypot(d[0] - middle[0], d[1] - middle[1], d[2] - middle[2]) * g.distance;
  };
  // Nothing remarkable, so that the sky is about its neighbours. In the middle of the disc, where most stars are.
  const ordinary = recorded.filter((r) => r.absMag > -2 && r.absMag < 1 && !Number.isNaN(r.colourIndex));
  if (!ordinary.length) throw new Error(`${p.id}: no star to stand by`);
  const host = ordinary.reduce((a, b) => (aside(b) < aside(a) ? b : a));
  const place = (ra: number, dec: number, pc: number): Vec3 => towards(ra, dec).map((v) => v * pc) as Vec3;
  const hostPc = planeDistance(g, host.ra, host.dec);
  const at = place(host.ra, host.dec, hostPc);
  /** True brightness now that the star is not at the galaxy's middle distance after all. */
  const corrected = (absMag: number, pc: number) => absMag - 5 * Math.log10(pc / g.distance);

  const out = { pos: [at], absMag: [corrected(host.absMag, hostPc)], colourIndex: [host.colourIndex], id: [BigInt(host.id)] };
  const add = (pos: Vec3, absMag: number, colourIndex: number, id: bigint) => {
    const pc = Math.hypot(pos[0] - at[0], pos[1] - at[1], pos[2] - at[2]);
    if (pc === 0 || apparentMag(absMag, pc) > MAG_LIMIT) return;
    out.pos.push(pos);
    out.absMag.push(absMag);
    out.colourIndex.push(colourIndex);
    out.id.push(id);
  };

  const counts = Array<number>(BINS).fill(0);
  for (const r of recorded) {
    const bin = binOf(r.absMag);
    if (aside(r) <= ASIDE(bin)) counts[bin]++;
    if (r === host) continue;
    const pc = depthOf(g, r.ra, r.dec, random);
    add(place(r.ra, r.dec, pc), corrected(r.absMag, pc), r.colourIndex, BigInt(r.id));
  }

  missing(counts, counts.map((_, b) => Math.PI * ASIDE(b) ** 2), mix).forEach((n, bin) => {
    const kinds = mix.examples[bin];
    if (!kinds.length) return;
    for (let k = Math.floor(n + random()); k > 0; k--) {
      const kind = kinds[Math.floor(random() * kinds.length)];
      const r = (ASIDE(bin) * Math.sqrt(random())) / g.distance;
      const away = across(middle, 360 * random());
      const d = middle.map((v, i) => v * Math.cos(r) + away[i] * Math.sin(r)) as Vec3;
      const pc = depthOf(g, Math.atan2(d[1], d[0]) / DEG, Math.asin(d[2]) / DEG, random);
      add(d.map((v) => v * pc) as Vec3, kind.absMag, kind.colourIndex, 0n);
    }
  });

  const count = out.pos.length;
  const axis = (k: number) => Float64Array.from(out.pos, (v) => v[k]);
  return {
    id: `away/${p.id}`, count, x: axis(0), y: axis(1), z: axis(2),
    absMag: Float32Array.from(out.absMag), colourIndex: Float32Array.from(out.colourIndex), distError: new Float32Array(count).fill(NaN),
    simulated: Uint8Array.from(out.id, (id) => (id === 0n ? 1 : 0)), ids: BigUint64Array.from(out.id),
  };
}
