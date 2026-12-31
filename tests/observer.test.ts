import { describe, expect, test } from 'vitest';
import { dragView, faceDirection, frameFor, landingView, opposite, toHorizon, zoomView } from '../src/observer.ts';
import type { Vec3 } from '../src/observer.ts';

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const view = { azimuth: 10, altitude: 20, fov: 70 };

describe('horizon', () => {
  test('axes are at right angles, and the same every time', () => {
    for (const host of [0, 1, 777, 62554]) {
      const f = frameFor(host);
      for (const v of [f.up, f.north, f.east]) expect(dot(v, v)).toBeCloseTo(1, 10);
      for (const p of [dot(f.up, f.north), dot(f.up, f.east), dot(f.north, f.east)]) expect(p).toBeCloseTo(0, 10);
      expect(frameFor(host)).toEqual(f);
    }
    expect(frameFor(1).up).not.toEqual(frameFor(2).up);
  });
  test('the sky is not mirrored: facing north, east is on the right', () => {
    const { up, north, east } = frameFor(5);
    const right: Vec3 = [north[1] * up[2] - north[2] * up[1], north[2] * up[0] - north[0] * up[2], north[0] * up[1] - north[1] * up[0]];
    expect(dot(right, east)).toBeCloseTo(1, 10);
    const f = opposite(frameFor(5));
    const flippedRight: Vec3 = [f.north[1] * f.up[2] - f.north[2] * f.up[1], f.north[2] * f.up[0] - f.north[0] * f.up[2], f.north[0] * f.up[1] - f.north[1] * f.up[0]];
    expect(dot(flippedRight, f.east)).toBeCloseTo(1, 10);
  });
  test('rotating shows the other half', () => {
    expect(dot(frameFor(3).up, opposite(frameFor(3)).up)).toBeCloseTo(-1, 10);
  });
  test('gives altitude and azimuth', () => {
    const f = frameFor(9);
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
    const f = frameFor(4);
    for (const [target, turned] of [[f.up, false], [f.up.map((v) => -v) as Vec3, true], [f.east, false]] as const) {
      const r = faceDirection(f, target, view);
      expect(r.frame).toEqual(turned ? opposite(f) : f);
      const h = toHorizon(r.frame, target);
      expect(r.view.altitude).toBeCloseTo(h.altitude, 2);
      expect(r.view.azimuth).toBeCloseTo(h.azimuth, 2);
      expect(r.view.fov).toBe(70);
    }
  });
  test('something low is lifted clear of the hills, in whichever half it is', () => {
    const f = frameFor(4);
    const at = (altitude: number): Vec3 => [0, 1, 2].map((k) => {
      const [a, b] = [(altitude * Math.PI) / 180, 0.7];
      return Math.sin(a) * f.up[k] + Math.cos(a) * (Math.cos(b) * f.north[k] + Math.sin(b) * f.east[k]);
    }) as Vec3;
    for (const altitude of [2, 0, -2]) {
      const r = faceDirection(f, at(altitude), view, 6);
      expect(toHorizon(r.frame, at(altitude)).altitude).toBeCloseTo(6, 5);
      expect(r.view.altitude).toBeCloseTo(6, 5);
      for (const v of [r.frame.up, r.frame.north, r.frame.east]) expect(dot(v, v)).toBeCloseTo(1, 10);
      expect(dot(r.frame.up, r.frame.north)).toBeCloseTo(0, 10);
      // Still not a mirror image.
      const { up, north, east } = r.frame;
      expect(dot([north[1] * up[2] - north[2] * up[1], north[2] * up[0] - north[0] * up[2], north[0] * up[1] - north[1] * up[0]], east)).toBeCloseTo(1, 10);
    }
    expect(faceDirection(f, at(20), view, 6).frame).toEqual(f);
    expect(faceDirection(f, at(-20), view, 6).frame).toEqual(opposite(f));
  });
});

describe('landing', () => {
  test('comes down out of the sky and ends exactly on the view', () => {
    expect(landingView(view, 1)).toEqual(view);
    expect(landingView(view, 0).altitude).toBeGreaterThanOrEqual(view.altitude + 30);
    let last = Infinity;
    for (let t = 0; t <= 1; t += 0.05) {
      const v = landingView(view, t);
      expect(v.altitude).toBeLessThan(last);
      expect(v.azimuth).toBe(view.azimuth);
      last = v.altitude;
    }
  });
  test('never starts below the view, past the top, or wider than the zoom allows', () => {
    for (const altitude of [-10, 40, 85, 90]) {
      const v = landingView({ azimuth: 0, altitude, fov: 90 }, 0);
      expect(v.altitude).toBeGreaterThanOrEqual(altitude);
      expect(v.altitude).toBeLessThanOrEqual(90);
      expect(v.fov).toBeLessThanOrEqual(100);
    }
  });
});
