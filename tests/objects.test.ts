import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PatchLook } from '../src/objects.ts';
import { describe, expect, it } from 'vitest';
import { LY_PER_PC, canVisit } from '../src/explore.ts';
import { FAINTEST, MILKY_WAY_PATCH, lookOf, patchesFrom, shownStrength, canPointAt } from '../src/objects.ts';
import type { Objects, Patch } from '../src/objects.ts';
import type { Vec3 } from '../src/observer.ts';
import { evenDust } from './helpers.ts';

const file = join(import.meta.dirname, '../public/data/objects.json');
if (!existsSync(file)) throw new Error('Object data is missing: run npm run data:objects');
const { patches, landmarks }: Objects = JSON.parse(readFileSync(file, 'utf8'));
const patch = (name: string) => patches.find((p) => p.name === name)!;

describe('nebulae, galaxies and landmarks', () => {
  it('says where every number comes from', () => {
    for (const o of [...patches, ...landmarks]) expect(o.source, o.name).toBeTruthy();
  });

  it('gives every patch sensible numbers', () => {
    expect(patches.length).toBeGreaterThan(35);
    for (const p of patches) {
      for (const v of [p.long, p.wide, p.light]) expect(v, p.name).toBeGreaterThan(0);
      expect(p.long, p.name).toBeGreaterThanOrEqual(p.wide);
      for (const v of [...p.pos, p.tilt]) expect(Number.isFinite(v), p.name).toBe(true);
    }
  });

  it('places Orion correctly', () => {
    const [x, y, z] = patch('Orion Nebula').pos;
    const pc = Math.hypot(x, y, z);
    expect((Math.atan2(y, x) * 180) / Math.PI).toBeCloseTo(83.82, 1);
    expect((Math.asin(z / pc) * 180) / Math.PI).toBeCloseTo(-5.39, 1);
    expect(pc).toBeGreaterThan(380);
    expect(pc).toBeLessThan(430);
  });

  it('has the four galaxies', () => {
    expect(patches.filter((p) => p.kind === 'galaxy').map((p) => p.name).sort())
      .toEqual(['Andromeda Galaxy', 'Large Magellanic Cloud', 'Small Magellanic Cloud', 'Triangulum Galaxy']);
  });

  it('has all 24 landmarks in their groups', () => {
    const inGroup = (g: string) => landmarks.filter((l) => l.group === g).length;
    expect(['clusters', 'nebulae', 'stars', 'wonders'].map(inGroup)).toEqual([4, 7, 6, 7]);
  });

  it('stands on a star that can be visited, close to the landmark', () => {
    for (const l of landmarks) {
      if (!l.star) continue;
      // The star beside the black hole has a way in of its own.
      expect(l.id === 'core' || canVisit(l.star), l.name).toBe(true);
      if (l.id !== 'edge') expect(l.off * LY_PER_PC, l.name).toBeLessThanOrEqual(15);
      expect(l.pos === null, l.name).toBe(l.off === 0);
    }
  });

  it('stands outside the small round nebulae, so they can be seen', () => {
    for (const id of ['helix', 'dumbbell', 'ring']) {
      const l = landmarks.find((o) => o.id === id)!;
      expect(l.off).toBeGreaterThan(2 * patches.find((p) => p.id === l.patch)!.long);
    }
  });

  it('points at real patches', () => {
    for (const l of landmarks) if (l.patch) expect(patches.some((p) => p.id === l.patch), l.name).toBe(true);
    expect(landmarks.filter((l) => l.patch).length).toBe(6);
  });

  it('says that the black hole cannot be seen', () => {
    expect(landmarks.find((l) => l.id === 'bh1')!.note).toBe("This star circles a black hole. You can't see the hole itself, because it gives off no light.");
  });
});

const DEG = Math.PI / 180;
const HOME: Vec3 = [0, 0, 0];
const CLEAR = evenDust(0);
const cloud = (more: Partial<Patch> = {}): Patch => ({
  id: 'x', name: 'Cloud', kind: 'gas', what: '', pos: [100, 0, 0], long: 5, wide: 2, tilt: 0, light: 100, source: 'test', ...more,
});
/** Light of the whole patch, which is its brightness times its area in square degrees. */
const lightOf = (l: ReturnType<typeof lookOf>) => (l.strength * Math.PI * (l.long / DEG) * (l.wide / DEG)) / 2;

describe('how a nebula looks from a place', () => {
  it('has its published size from Earth', () => {
    expect(lookOf(patch('Andromeda Galaxy'), HOME, CLEAR).long / DEG).toBeCloseTo(1.48, 1);
  });

  it('has its published brightness from Earth', () => {
    expect(lightOf(lookOf(patch('Large Magellanic Cloud'), HOME, CLEAR)) / 10 ** (-0.4 * (0.29 - 10))).toBeGreaterThan(0.99);
  });

  it('grows as you approach, and stays as bright', () => {
    const far = lookOf(cloud(), HOME, CLEAR);
    const near = lookOf(cloud(), [50, 0, 0], CLEAR);
    expect(near.long / far.long).toBeCloseTo(2, 5);
    expect(near.strength / far.strength).toBeCloseTo(1, 5);
  });

  it('points the right way', () => {
    const l = lookOf(cloud({ tilt: 90 }), HOME, CLEAR);
    expect(l.dir).toEqual([1, 0, 0]);
    // From the Sun, looking along x, east is towards y.
    expect(l.axis[1]).toBeCloseTo(1, 5);
    expect(l.axis[2]).toBeCloseTo(0, 5);
    expect(lookOf(cloud({ tilt: 0 }), HOME, CLEAR).axis[2]).toBeCloseTo(1, 5);
  });

  it('surrounds you from inside', () => {
    for (const place of [[100, 0, 0], [100.0001, 0, 0], [101, 0, 0]] as Vec3[]) {
      const l = lookOf(cloud(), place, CLEAR);
      expect(l.long).toBeGreaterThan(Math.PI);
      for (const v of [...l.dir, ...l.axis, l.long, l.wide, l.strength, ...l.tint]) expect(Number.isFinite(v)).toBe(true);
      expect(Math.hypot(...l.dir)).toBeCloseTo(1, 5);
      expect(l.dir[0] * l.axis[0] + l.dir[1] * l.axis[1] + l.dir[2] * l.axis[2]).toBeCloseTo(0, 5);
    }
  });

  it('keeps its light when too small to see as a shape', () => {
    const small = lookOf(cloud({ long: 0.01, wide: 0.005 }), HOME, CLEAR);
    expect(small.long / DEG).toBeCloseTo(0.2, 5);
    expect(lightOf(small)).toBeCloseTo(100 * 10 ** (0.4 * 5), 0);
  });

  it('leaves out small ones too faint to see', () => {
    const at = (mag: number) => lookOf(cloud({ long: 0.01, wide: 0.01, light: 10 ** (-0.4 * (mag - 5)) }), HOME, CLEAR).strength;
    expect(at(FAINTEST - 0.1)).toBeGreaterThan(0);
    expect(at(FAINTEST + 0.1)).toBe(0);
  });

  it('is dimmed by dust', () => {
    expect(lookOf(cloud(), HOME, evenDust(0.002)).strength).toBeLessThan(lookOf(cloud(), HOME, CLEAR).strength);
  });

  it('hardly moves if it is another galaxy', () => {
    const deneb = landmarks.find((l) => l.id === 'deneb')!.star!.pos;
    const [a, b] = [HOME, deneb].map((p) => lookOf(patch('Andromeda Galaxy'), p, CLEAR).dir);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / DEG).toBeLessThan(0.1);
  });

  it('turns light up, but never enough to drown the stars', () => {
    expect(shownStrength(10) / 10).toBeCloseTo(3, 0);
    expect(shownStrength(500)).toBeGreaterThan(shownStrength(200));
    expect(shownStrength(1e6)).toBeLessThanOrEqual(400);
  });

  it('fills the view from the nebulae’s landmarks', () => {
    for (const id of ['helix', 'dumbbell', 'ring', 'orion', 'veil', 'namerica']) {
      const l = landmarks.find((o) => o.id === id)!;
      const look = lookOf(patches.find((p) => p.id === l.patch)!, l.star!.pos, CLEAR);
      expect(look.long / DEG, id).toBeGreaterThan(2);
      expect(look.strength, id).toBeGreaterThan(20);
    }
  });
});

it('only what can be seen, and is not all around, can be pointed at', () => {
  const look = { dir: [1, 0, 0], axis: [0, 1, 0], long: 0.05, wide: 0.05, strength: 50, tint: [1, 1, 1] } as PatchLook;
  expect(canPointAt(look)).toBe(true);
  expect(canPointAt({ ...look, strength: 0 })).toBe(false);
  expect(canPointAt({ ...look, strength: 2 })).toBe(false);
  expect(canPointAt({ ...look, long: 2 })).toBe(false);
});

describe('what is in the sky of another galaxy', () => {
  const patch = (name: string, kind: Patch['kind']): Patch => ({ id: name, name, kind, what: '', pos: [1e5, 0, 0], long: 10, wide: 10, tilt: 0, light: 1, source: '' });
  const all = [patch('Orion Nebula', 'gas'), patch('Andromeda Galaxy', 'galaxy'), patch('Triangulum Galaxy', 'galaxy')];

  it('is every galaxy but that one, and ours', () => {
    expect(patchesFrom(all, 'Andromeda Galaxy').map((p) => p.name)).toEqual(['Triangulum Galaxy', 'The Milky Way']);
    expect(patchesFrom(all, null)).toBe(all);
  });
  it('has the Milky Way big enough to click, but drawn only as its own picture', () => {
    const lmc: Vec3 = [2_800, 17_000, -46_500];
    const look = lookOf(MILKY_WAY_PATCH, lmc, evenDust(0));
    expect(look.long * 180 / Math.PI).toBeGreaterThan(12);
    expect(look.long * 180 / Math.PI).toBeLessThan(25);
    expect(look.pictured).toBe(true);
    expect(canPointAt(look)).toBe(true);
    expect(MILKY_WAY_PATCH.source).toMatch(/published model/);
  });
});

describe('our own black hole', () => {
  it('can be looked at from anywhere, in its measured direction', () => {
    const l = JSON.parse(readFileSync(file, 'utf8')).landmarks.find((x: { id: string }) => x.id === 'sgra');
    const pc = Math.hypot(...(l.pos as Vec3));
    expect(l.star).toBeNull();
    expect(pc).toBeCloseTo(8277, 0);
    expect((Math.atan2(l.pos[1], l.pos[0]) * 180) / Math.PI + 360).toBeCloseTo(266.417, 2);
    expect((Math.asin(l.pos[2] / pc) * 180) / Math.PI).toBeCloseTo(-29.008, 2);
    expect(l.note).toContain('about 27,000 light-years from Earth');
  });
  it('can be stood beside, by a star with a measured orbit', () => {
    const l = JSON.parse(readFileSync(file, 'utf8')).landmarks.find((x: { id: string }) => x.id === 'core');
    expect(l).toMatchObject({ group: 'wonders', name: 'Beside the black hole', star: { source: 'core/s301', row: 0, name: 'S301' } });
    expect(l.off * 206_265).toBeCloseTo(11.5, 0);
  });
});
