import {
  Box3, BufferAttribute, BufferGeometry, CircleGeometry, DoubleSide, Euler, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh,
  Quaternion, Scene, ShaderMaterial, Sphere, Vector3,
} from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from './random.ts';
import type { SkyLight } from './skylight.ts';
import { EYE, RINGS, SPOKES, gridOf, noiseFrom, terrainFor } from './terrain.ts';
import type { Boulder, Terrain } from './terrain.ts';

const common = `
uniform vec3 even, lightX, lightY, lightZ, haze, rock;
vec3 lit(vec3 n) { return max(vec3(0.0), even + lightX * n.x + lightY * n.y + lightZ * n.z); }
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float hash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
vec4 finish(vec3 c, float d) {
  c = mix(c, haze, 1.0 - exp(-d / 5200.0));
  // Nearer your feet it falls into shade, so that the name and buttons over it are easy to read.
  c *= mix(0.42, 1.0, smoothstep(0.0, 26.0, d));
  // A little noise hides the steps between nearly equal colours.
  return vec4(c + (hash(gl_FragCoord.xy * 0.017) - 0.5) / 160.0, 1.0);
}`;

const landVertex = `
attribute float hollow;
varying vec3 vPlace, vFacing;
varying float vHollow;
void main() {
  vPlace = position;
  vFacing = normal;
  vHollow = hollow;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const landFragment = `
varying vec3 vPlace, vFacing;
varying float vHollow;
${common}
/** How steeply noise climbs along each axis. */
vec2 slope(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1, 0)), c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
  return 6.0 * f * (1.0 - f) * (vec2(b - a, c - a) + (a - b - c + d) * u.yx);
}
/** The slope of bumps too small for the land's own points. Each size fades out where it would be too small to see. */
vec2 bumps(vec2 p, float d) {
  vec2 s = vec2(0.0);
  if (d < 9.0) s += slope(p * 34.0) * 0.34 * smoothstep(9.0, 2.0, d);
  if (d < 30.0) s += slope(p * 11.0) * 0.33 * smoothstep(30.0, 6.0, d);
  if (d < 90.0) s += slope(p * 3.7 + 7.0) * 0.2775 * smoothstep(90.0, 20.0, d);
  if (d < 320.0) s += slope(p * 1.1) * 0.22 * smoothstep(320.0, 60.0, d);
  if (d > 20.0 && d < 1600.0) s += slope(p * 0.21) * 0.189 * smoothstep(1600.0, 260.0, d) * smoothstep(20.0, 120.0, d);
  if (d > 120.0) s += slope(p * 0.035) * 0.21 * smoothstep(120.0, 900.0, d);
  return s;
}
void main() {
  float d = length(vPlace);
  vec3 n = normalize(vFacing);
  vec2 s = 0.8 * bumps(vPlace.xz, d);
  n = normalize(n - vec3(s.x, 0.0, s.y));
  float patches = noise(vPlace.xz * 0.06) * 0.5 + noise(vPlace.xz * 0.8) * 0.3 + noise(vPlace.xz * 7.0) * 0.2 * smoothstep(40.0, 5.0, d);
  vec3 c = rock * mix(0.72, 1.18, patches) * mix(1.0, 0.8, smoothstep(0.75, 0.95, n.y));
  c *= 1.0 + (hash(floor(vPlace.xz * 46.0)) - 0.5) * 0.35 * smoothstep(7.0, 1.5, d);
  // A hollow sees less of the sky.
  c *= clamp(1.0 - vHollow * 1.4, 0.35, 1.2);
  gl_FragColor = finish(c * lit(n), d);
}`;

const boulderVertex = `
varying vec3 vPlace, vFacing, vGrain;
void main() {
  vec4 p = instanceMatrix * vec4(position, 1.0);
  vPlace = p.xyz;
  vGrain = position * 3.0 + instanceMatrix[3].xyz;
  vFacing = mat3(instanceMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

const boulderFragment = `
varying vec3 vPlace, vFacing, vGrain;
${common}
float rough(vec3 p, float d) {
  return noise3(p) * 0.6 + noise3(p * 2.7) * 0.27 + noise3(p * 7.1) * 0.13 * smoothstep(25.0, 6.0, d);
}
void main() {
  float d = length(vPlace);
  vec3 q = vGrain * 2.6;
  float e = 0.05;
  float a = rough(q, d);
  vec3 n = normalize(normalize(vFacing) - 0.62 * vec3(rough(q + vec3(e, 0, 0), d) - a, rough(q + vec3(0, e, 0), d) - a, rough(q + vec3(0, 0, e), d) - a) / e);
  vec3 c = rock * mix(0.7, 1.25, noise3(vGrain * 1.3)) * mix(0.8, 1.1, noise3(vGrain * 9.0));
  // The ground hides the sky from its underside.
  gl_FragColor = finish(c * lit(n) * mix(0.35, 1.0, smoothstep(-0.6, 0.5, n.y)), d);
}`;

const shadeVertex = `
varying vec2 vAt;
void main() {
  vAt = position.xz;
  gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const shadeFragment = `
varying vec2 vAt;
void main() {
  gl_FragColor = vec4(0.0, 0.0, 0.0, 0.62 * smoothstep(1.0, 0.35, length(vAt)));
}`;

/** The land is cut into this many slices, like a cake, so that those behind you are not drawn. */
const SLICES = 12;

function landShapes(positions: Float32Array): BufferGeometry[] {
  const at = (i: number, j: number) => i * SPOKES + ((j + SPOKES) % SPOKES);
  const y = (i: number, j: number) => positions[3 * at(i, j) + 1];
  const hollow = new Float32Array(RINGS * SPOKES);
  for (let i = 3; i < RINGS - 3; i++) {
    for (let j = 0; j < SPOKES; j++) {
      const k = at(i, j);
      hollow[k] = ((y(i - 3, j) + y(i + 3, j) + y(i, j - 4) + y(i, j + 4)) / 4 - y(i, j)) / (0.1 * Math.hypot(positions[3 * k], positions[3 * k + 2]) + 0.05);
    }
  }
  const corners = new Uint32Array((RINGS - 1) * SPOKES * 6);
  let w = 0;
  for (let i = 0; i < RINGS - 1; i++) {
    for (let j = 0; j < SPOKES; j++) {
      corners.set([at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)], w);
      w += 6;
    }
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new BufferAttribute(positions, 3));
  shape.setAttribute('hollow', new BufferAttribute(hollow, 1));
  shape.setIndex(new BufferAttribute(corners, 1));
  shape.computeVertexNormals();
  // The slices share their points.
  return Array.from({ length: SLICES }, (_, slice) => {
    const part = new BufferGeometry();
    for (const name of ['position', 'hollow', 'normal']) part.setAttribute(name, shape.getAttribute(name));
    const own: number[] = [];
    for (let i = 0; i < RINGS - 1; i++) {
      const from = 6 * (i * SPOKES + (slice * SPOKES) / SLICES);
      for (let k = from; k < from + (6 * SPOKES) / SLICES; k++) own.push(corners[k]);
    }
    part.setIndex(own);
    // Its size must come from its own points, not from all those shared.
    const box = new Box3();
    const p = new Vector3();
    for (const k of own) box.expandByPoint(p.fromArray(positions, 3 * k));
    part.boundingBox = box;
    part.boundingSphere = box.getBoundingSphere(new Sphere());
    return part;
  });
}

/** A ball with flat faces cut into it, roughened. Points at the same corner share a direction, so its shading is smooth. */
function boulderShape(random: () => number, detail: number): BufferGeometry {
  const noise = noiseFrom(random);
  const cuts = Array.from({ length: 9 }, () => ({
    facing: new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(), at: 0.55 + 0.3 * random(),
  }));
  const shape = new IcosahedronGeometry(1, detail);
  const points = shape.attributes.position;
  const v = new Vector3();
  const corner = Array.from({ length: points.count }, (_, i) => v.fromBufferAttribute(points, i).toArray().map((c) => c.toFixed(4)).join());
  for (let i = 0; i < points.count; i++) {
    v.fromBufferAttribute(points, i);
    for (const { facing, at } of cuts) {
      const over = v.dot(facing) - at;
      if (over > 0) v.addScaledVector(facing, -0.93 * over);
    }
    v.multiplyScalar(1 + 0.09 * noise(v.x * 2, v.y * 2 + v.z * 1.3) + 0.03 * noise(v.x * 7 + v.z * 5, v.y * 7));
    points.setXYZ(i, v.x, v.y, v.z);
  }
  shape.computeVertexNormals();
  const facing = shape.attributes.normal;
  const sums = new Map<string, Vector3>();
  for (let i = 0; i < points.count; i++) {
    const sum = sums.get(corner[i]) ?? new Vector3();
    sums.set(corner[i], sum.add(v.fromBufferAttribute(facing, i)));
  }
  for (let i = 0; i < points.count; i++) {
    v.copy(sums.get(corner[i])!).normalize();
    facing.setXYZ(i, v.x, v.y, v.z);
  }
  // Points shared by faces are worked out once.
  shape.deleteAttribute('uv');
  return mergeVertices(shape);
}

/** Stones smaller than this are drawn with fewer points. */
const PEBBLE = 0.1;

/** The ground of one star's planet. World axes: x east, y up, z south, with your eyes at the middle. */
export class Ground {
  readonly scene = new Scene();
  /** How high the land stands all round, in degrees, for each degree of azimuth. */
  readonly skyline: Float32Array;
  private readonly uniforms = {
    even: { value: new Vector3() }, lightX: { value: new Vector3() }, lightY: { value: new Vector3() }, lightZ: { value: new Vector3() },
    haze: { value: new Vector3() }, rock: { value: new Vector3() },
  };

  constructor(seed: number) {
    const land = terrainFor(seed);
    const { positions, skyline } = gridOf(land);
    this.skyline = skyline;
    this.uniforms.rock.value.set(...land.rock);
    const surface = new ShaderMaterial({ uniforms: this.uniforms, vertexShader: landVertex, fragmentShader: landFragment, side: DoubleSide });
    for (const shape of landShapes(positions)) this.scene.add(new Mesh(shape, surface));
    const random = seeded(`boulders ${seed}`);
    const material = new ShaderMaterial({ uniforms: this.uniforms, vertexShader: boulderVertex, fragmentShader: boulderFragment });
    for (const detail of [5, 2]) {
      const these = land.boulders.filter((b) => b.size > PEBBLE === (detail === 5));
      for (let k = 0; k < 3; k++) this.addBoulders(land, these.filter((_, i) => i % 3 === k), boulderShape(random, detail), material, random);
    }
    this.addShade(land);
  }

  private add(mesh: Mesh) {
    // Boulders lie all round you, so some are always in view.
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private addBoulders(land: Terrain, boulders: Boulder[], shape: BufferGeometry, material: ShaderMaterial, random: () => number) {
    const mesh = new InstancedMesh(shape, material, boulders.length);
    const between = (a: number, b: number) => a + (b - a) * random();
    const [m, turn] = [new Matrix4(), new Quaternion()];
    boulders.forEach(({ x, z, size }, i) => {
      turn.setFromEuler(new Euler(between(-0.35, 0.35), between(0, 2 * Math.PI), between(-0.35, 0.35)));
      const stretch = new Vector3(between(0.8, 1.35), between(0.5, 0.95), between(0.8, 1.25)).multiplyScalar(size);
      mesh.setMatrixAt(i, m.compose(new Vector3(x, land.height(x, z) - EYE + 0.22 * size, z), turn, stretch));
    });
    this.add(mesh);
  }

  /** Soft dark patches where boulders meet the ground. */
  private addShade(land: Terrain) {
    const mesh = new InstancedMesh(new CircleGeometry(1, 20).rotateX(-Math.PI / 2), new ShaderMaterial({
      vertexShader: shadeVertex, fragmentShader: shadeFragment, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }), land.boulders.length);
    const [m, turn, up] = [new Matrix4(), new Quaternion(), new Vector3(0, 1, 0)];
    land.boulders.forEach(({ x, z, size }, i) => {
      const e = 0.8 * size;
      const slope = new Vector3(land.height(x - e, z) - land.height(x + e, z), 2 * e, land.height(x, z - e) - land.height(x, z + e)).normalize();
      turn.setFromUnitVectors(up, slope);
      mesh.setMatrixAt(i, m.compose(new Vector3(x, land.height(x, z) - EYE + 0.02 + 0.05 * size, z), turn, new Vector3(1.7 * size, 1, 1.7 * size)));
    });
    this.add(mesh);
  }

  setLight(l: SkyLight): void {
    const u = this.uniforms;
    u.even.value.set(...l.even);
    u.lightX.value.set(...l.x);
    u.lightY.value.set(...l.y);
    u.lightZ.value.set(...l.z);
    u.haze.value.set(...l.haze);
  }

  dispose(): void {
    this.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      (o.material as ShaderMaterial).dispose();
      if (o instanceof InstancedMesh) o.dispose();
    });
  }
}
