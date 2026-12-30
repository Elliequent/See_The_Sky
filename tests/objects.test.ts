import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LY_PER_PC, canVisit } from '../src/explore.ts';
import type { Objects } from '../src/objects.ts';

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

  it('has all 22 landmarks in their groups', () => {
    const inGroup = (g: string) => landmarks.filter((l) => l.group === g).length;
    expect(['clusters', 'nebulae', 'stars', 'wonders'].map(inGroup)).toEqual([4, 7, 6, 5]);
  });

  it('stands on a star that can be visited, close to the landmark', () => {
    for (const l of landmarks) {
      expect(canVisit(l.star), l.name).toBe(true);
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
