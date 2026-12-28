import { describe, expect, test } from 'vitest';
import { dragView, faceDirection, frameFor, toHorizon, zoomView } from '../src/observer.ts';
import type { Vec3 } from '../src/observer.ts';

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const view = { azimuth: 10, altitude: 20, fov: 70 };

describe('horizon', () => {
  test('axes are at right angles, and the same every time', () => {
    for (const host of [0, 1, 777, 62554]) {
      const f = frameFor(host, false);
      for (const v of [f.up, f.north, f.east]) expect(dot(v, v)).toBeCloseTo(1, 10);
      for (const p of [dot(f.up, f.north), dot(f.up, f.east), dot(f.north, f.east)]) expect(p).toBeCloseTo(0, 10);
      expect(frameFor(host, false)).toEqual(f);
    }
    expect(frameFor(1, false).up).not.toEqual(frameFor(2, false).up);
  });
  test('the sky is not mirrored: facing north, east is on the right', () => {
    const { up, north, east } = frameFor(5, false);
    const right: Vec3 = [north[1] * up[2] - north[2] * up[1], north[2] * up[0] - north[0] * up[2], north[0] * up[1] - north[1] * up[0]];
    expect(dot(right, east)).toBeCloseTo(1, 10);
    const f = frameFor(5, true);
    const flippedRight: Vec3 = [f.north[1] * f.up[2] - f.north[2] * f.up[1], f.north[2] * f.up[0] - f.north[0] * f.up[2], f.north[0] * f.up[1] - f.north[1] * f.up[0]];
    expect(dot(flippedRight, f.east)).toBeCloseTo(1, 10);
  });
  test('rotating shows the other half', () => {
    expect(dot(frameFor(3, false).up, frameFor(3, true).up)).toBeCloseTo(-1, 10);
  });
  test('gives altitude and azimuth', () => {
    const f = frameFor(9, false);
    expect(toHorizon(f, f.up).altitude).toBeCloseTo(90, 4);
    expect(toHorizon(f, f.east).altitude).toBeCloseTo(0, 6);
    expect(toHorizon(f, f.east).azimuth).toBeCloseTo(90, 6);
  });
});

describe('looking around', () => {
  test('dragging moves the sky with the pointer', () => {
    const v = dragView(view, 100, 50, 1000);
    expect(v.azimuth).toBeLessThan(10);
    expect(v.altitude).toBeCloseTo(23.5, 6);
  });
  test('stays within limits', () => {
    expect(dragView(view, 0, 1e6, 1000).altitude).toBe(90);
    expect(dragView(view, 0, -1e6, 1000).altitude).toBe(-10);
    const { azimuth } = dragView(view, 123456, 0, 1000);
    expect(azimuth).toBeGreaterThanOrEqual(0);
    expect(azimuth).toBeLessThan(360);
    expect(zoomView(view, 1e6).fov).toBe(100);
    expect(zoomView(view, -1e6).fov).toBe(20);
  });
  test('facing a target centres it, rotating the horizon only if needed', () => {
    const f = frameFor(4, false);
    for (const [target, flipped] of [[f.up, false], [f.up.map((v) => -v) as Vec3, true], [f.east, false]] as const) {
      const r = faceDirection(4, false, target, view);
      expect(r.flipped).toBe(flipped);
      const h = toHorizon(frameFor(4, r.flipped), target);
      expect(r.view.altitude).toBeCloseTo(h.altitude, 2);
      expect(r.view.azimuth).toBeCloseTo(h.azimuth, 2);
      expect(r.view.fov).toBe(70);
    }
  });
});
