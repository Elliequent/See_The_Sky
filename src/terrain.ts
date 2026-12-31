import { seeded } from './random.ts';

/** How far your eyes are above the ground, in metres. */
export const EYE = 1.9;
const DEG = Math.PI / 180;
/** Hills and boulders stay under this many degrees, so that they hide little of the sky. */
const TALLEST = Math.tan(4.7 * DEG);

export interface Boulder {
  x: number;
  z: number;
  /** Roughly half its width. */
  size: number;
}

/** The land around a star: all of it follows from the star's number. In metres: x east, z south. */
export interface Terrain {
  seed: number;
  rock: [number, number, number];
  /** Above the ground at your feet. */
  height(x: number, z: number): number;
  boulders: Boulder[];
}

const ROCKS: [number, number, number][] = [
  [0.4, 0.39, 0.4], [0.5, 0.36, 0.28], [0.46, 0.41, 0.33], [0.29, 0.3, 0.34], [0.52, 0.44, 0.37], [0.36, 0.4, 0.4],
];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (from: number, to: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Gradient noise: smooth and random, from about -1 to 1. */
export function noiseFrom(random: () => number): (x: number, y: number) => number {
  const order = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const p = Uint8Array.from({ length: 513 }, (_, i) => order[i & 255]);
  const gx = Float32Array.from({ length: 256 }, (_, i) => Math.cos((i / 256) * 2 * Math.PI));
  const gy = Float32Array.from({ length: 256 }, (_, i) => Math.sin((i / 256) * 2 * Math.PI));
  const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const [xi, yi] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - xi, y - yi];
    const [cx, cy] = [xi & 255, yi & 255];
    const [a, b] = [p[cx] + cy, p[cx + 1] + cy];
    const at = (h: number, dx: number, dy: number) => gx[h] * dx + gy[h] * dy;
    const u = ease(fx);
    return 1.5 * mix(
      mix(at(p[a & 511], fx, fy), at(p[b & 511], fx - 1, fy), u),
      mix(at(p[(a + 1) & 511], fx, fy - 1), at(p[(b + 1) & 511], fx - 1, fy - 1), u), ease(fy),
    );
  };
}

export function terrainFor(seed: number): Terrain {
  const random = seeded(`land ${seed}`);
  const rock = ROCKS[Math.floor(random() * ROCKS.length)];
  const hills = mix(0.35, 1.25, random());
  const rough = mix(0.3, 1.1, random());
  const ridged = random();
  const terraced = random() < 0.3;
  const noise = noiseFrom(random);
  const craters = Array.from({ length: Math.floor(mix(4, 46, random() ** 1.3)) }, () => {
    const size = 3 * 10 ** (random() ** 1.6 * 2.1);
    const far = size * 1.6 + 6 + random() ** 1.5 * size * 14;
    const angle = random() * 2 * Math.PI;
    return { x: Math.cos(angle) * far, z: Math.sin(angle) * far, size, deep: size * mix(0.1, 0.2, random()) };
  });

  const raw = (x: number, z: number) => {
    const d = Math.hypot(x, z);
    let h = 0;
    // Small bumps are too small to see far off.
    if (d < 160) h += 0.22 * rough * noise(x * 0.21, z * 0.21) + 0.07 * rough * noise(x * 0.9 + 9, z * 0.9);
    if (d < 25) h += 0.025 * noise(x * 3.1, z * 3.1 + 5);
    const open = smooth(6, 90, d);
    if (open > 0) h += open * (2.4 * hills * noise(x * 0.018 + 3, z * 0.018) + 0.9 * rough * noise(x * 0.06, z * 0.06 + 8));
    const out = smooth(220, 2600, d);
    if (out > 0) {
      let [sum, strength, f] = [0, 1, 0.00075];
      for (let k = 0; k < 6; k++) {
        const v = noise(x * f + 40, z * f + 17);
        sum += strength * mix(v, 1 - 2.2 * Math.abs(v), ridged);
        strength *= 0.5;
        f *= 2.05;
      }
      let rise = Math.max(0, sum * 0.55 + 0.28);
      if (terraced) rise = (Math.floor(rise * 5) + smooth(0.55, 1, (rise * 5) % 1)) / 5;
      h += out * rise * 250 * hills;
    }
    for (const c of craters) {
      const t = Math.hypot(x - c.x, z - c.z) / c.size;
      if (t < 2.2) h += t < 1 ? c.deep * (1.25 * t * t - 1) : c.deep * 0.25 * Math.exp((1 - t) * 3.2);
    }
    return h;
  };
  const feet = raw(0, 0);
  const height = (x: number, z: number) => {
    const h = raw(x, z) - feet;
    // Eases off as it nears the tallest allowed, instead of being cut flat.
    const most = 0.7 * EYE + Math.hypot(x, z) * TALLEST;
    const share = h / most;
    return share <= 0.6 ? h : most * (0.6 + 0.4 * (1 - Math.exp((0.6 - share) / 0.4)));
  };

  const spot = (far: number, size: number): Boulder => {
    const angle = random() * 2 * Math.PI;
    const [x, z] = [Math.cos(angle) * far, Math.sin(angle) * far];
    const room = EYE + (far - size) * TALLEST - height(x, z);
    return { x, z, size: Math.min(size, room / 1.3) };
  };
  const boulders = Array.from({ length: Math.floor(mix(40, 260, random())) }, () => {
    const size = 0.12 * 10 ** (random() ** 2.2 * 1.45);
    return spot(3.4 + size * 5 + random() ** 1.7 * 130 * (0.4 + size), size);
  });
  // Loose stones close by.
  for (let i = 0; i < 400; i++) boulders.push(spot(2.2 + random() ** 1.5 * 34, 0.018 + 0.07 * random() ** 3));
  return { seed, rock, height, boulders };
}

export const RINGS = 180;
export const SPOKES = 720;
const NEAREST = 0.7;
const FARTHEST = 9000;

/** The land as points to draw, in rings that spread out with distance, and how high it stands all round in degrees. */
export function gridOf(t: Terrain): { positions: Float32Array; skyline: Float32Array } {
  const positions = new Float32Array(RINGS * SPOKES * 3);
  const skyline = new Float32Array(360).fill(-90);
  for (let i = 0; i < RINGS; i++) {
    const d = i === 0 ? 0 : NEAREST * (FARTHEST / NEAREST) ** ((i - 1) / (RINGS - 2));
    for (let j = 0; j < SPOKES; j++) {
      // From north through east, like a compass.
      const angle = ((j + 0.5) / SPOKES) * 2 * Math.PI;
      const [x, z] = [Math.sin(angle) * d, -Math.cos(angle) * d];
      const y = t.height(x, z) - EYE;
      positions.set([x, y, z], (i * SPOKES + j) * 3);
      const degree = Math.floor((j * 360) / SPOKES);
      if (d > 0) skyline[degree] = Math.max(skyline[degree], Math.atan2(y, d) / DEG);
    }
  }
  return { positions, skyline };
}
