import type { AwayGlow } from './away.ts';
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, PerspectiveCamera, Points, Scene, ShaderMaterial, Vector3, WebGLRenderer,
} from 'three';
import { BlackHole } from './black-hole.ts';
import { Ground } from './ground.ts';
import { canPointAt } from './objects.ts';
import type { PatchLook } from './objects.ts';
import { dot } from './observer.ts';
import type { Frame, Vec3, View } from './observer.ts';
import { skylightFrom } from './skylight.ts';
import type { Sample, SkyLight } from './skylight.ts';
import { starColour, starLook } from './sky.ts';
import type { Sky } from './sky.ts';
import { SoftLight } from './soft-light.ts';

const DEG = Math.PI / 180;
const PICK_RADIUS = 12;
/** How long the glow takes to appear, in milliseconds. */
const FADE = 600;
const still = matchMedia('(prefers-reduced-motion: reduce)');

const starVertex = `
attribute vec3 tint;
attribute float size;
attribute float alpha;
uniform float pixelRatio;
varying vec3 vTint;
varying float vAlpha;
void main() {
  vTint = tint;
  vAlpha = alpha;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // The soft edge needs room, so the sprite is larger than the star looks.
  gl_PointSize = (size * 2.0 + 1.4) * pixelRatio;
}`;

const starFragment = `
varying vec3 vTint;
varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float core = exp(-r * r * 9.0);
  float glow = 0.35 * (1.0 - r) * (1.0 - r);
  vec3 colour = mix(vTint, vec3(1.0), core * 0.5);
  gl_FragColor = vec4(colour * min(1.0, core * 1.3 + glow) * vAlpha, 1.0);
}`;

/** What eyes make of a sky: the magnitude each star looks like, and how much fainter its light on the ground seems. */
export interface Eyes {
  shown: (mag: number) => number;
  dimmed: number;
}
const DARK: Eyes = { shown: (mag) => mag, dimmed: 0 };

/** Draws the sky. World axes: x east, y up, z south. */
export class SkyRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(70, 1, 0.1, 10);
  private readonly geometry = new BufferGeometry();
  private readonly soft = new SoftLight();
  private readonly pixelRatio = { value: 1 };
  private frame: Frame = { up: [0, 1, 0], north: [0, 0, -1], east: [1, 0, 0] };
  private sky: Sky | null = null;
  private eyes = DARK;
  private readonly blackHole = new BlackHole();
  private hole: { dir: Vec3; radius: number } | null = null;
  private looks: PatchLook[] = [];
  private queued = false;
  private ground: Ground | null = null;
  /** The ground is far larger than the sky is drawn, so it has a camera of its own. */
  private readonly eye = new PerspectiveCamera(70, 1, 0.3, 20_000);
  /** Light on the ground before and after the glow has appeared, or null if the sky has changed since. */
  private light: { before: SkyLight; after: SkyLight } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = new WebGLRenderer({ canvas, antialias: true });
    this.scene.background = new Color(0x020309);
    this.camera.rotation.order = this.eye.rotation.order = 'YXZ';

    const stars = new Points(this.geometry, new ShaderMaterial({
      vertexShader: starVertex,
      fragmentShader: starFragment,
      uniforms: { pixelRatio: this.pixelRatio },
      blending: AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    }));
    stars.frustumCulled = false;
    this.scene.add(this.soft.mesh, stars, this.blackHole.mesh);

    // Graphics can reset, for example when a computer sleeps. Nothing else would ask for a redraw.
    canvas.addEventListener('webglcontextrestored', () => this.draw());
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  setSky(sky: Sky, frame: Frame, eyes = DARK): void {
    this.sky = sky;
    this.eyes = eyes;
    this.frame = frame;
    const position = new Float32Array(sky.count * 3);
    const tint = new Float32Array(sky.count * 3);
    const size = new Float32Array(sky.count);
    const alpha = new Float32Array(sky.count);
    for (let k = 0; k < sky.count; k++) {
      position.set(this.toWorld([sky.dir[k * 3], sky.dir[k * 3 + 1], sky.dir[k * 3 + 2]]), k * 3);
      const mag = eyes.shown(sky.mag[k]);
      ({ size: size[k], alpha: alpha[k] } = starLook(mag));
      // The eye sees little colour in faint stars.
      const pale = 0.6 * Math.min(1, Math.max(0, (mag - 1.5) / 5));
      starColour(sky.colourIndex[k]).forEach((v, j) => {
        const shown = v ** (1 / 2.2);
        tint[k * 3 + j] = shown + (1 - shown) * pale;
      });
    }
    this.light = null;
    this.geometry.dispose();
    this.geometry.setAttribute('position', new BufferAttribute(position, 3));
    this.geometry.setAttribute('tint', new BufferAttribute(tint, 3));
    this.geometry.setAttribute('size', new BufferAttribute(size, 1));
    this.geometry.setAttribute('alpha', new BufferAttribute(alpha, 1));
    this.draw();
  }

  /** A black hole in a direction (catalogue axes), so many radians from its middle to its edge, or none. */
  setHole(hole: { dir: Vec3; radius: number } | null): void {
    this.hole = hole;
    if (hole) this.blackHole.place(new Vector3(...this.toWorld(hole.dir)), hole.radius);
    else this.blackHole.hide();
    this.draw();
  }

  /** Whether a point on the canvas is on the black hole, or on the bright gas close round it. */
  pickHole(px: number, py: number): boolean {
    if (!this.hole) return false;
    const at = this.project(this.hole.dir);
    return at !== null && Math.hypot(at.x - px, at.y - py) <= Math.max(PICK_RADIUS, 1.4 * this.pixels(this.hole.radius));
  }

  /** The glow for this place, or null to take the old one away. */
  setGlow(glow: Float32Array | AwayGlow | null): void {
    this.soft.setGlow(glow, performance.now());
    this.light = null;
    this.draw();
  }

  /** Nebulae and galaxies as they look from this place. */
  setPatches(looks: PatchLook[]): void {
    this.looks = looks;
    this.soft.setPatches(looks);
    this.light = null;
    this.draw();
  }

  /** The land of a star's planet, always the same for the same number. */
  setGround(seed: number): void {
    this.ground?.dispose();
    this.ground = new Ground(seed);
    this.light = null;
    this.draw();
  }

  /** Whether a direction (world axes) is below the horizon or behind a hill. */
  private covered({ x, y, z }: { x: number; y: number; z: number }): boolean {
    if (!this.ground) return y < 0;
    const azimuth = Math.floor((Math.atan2(x, -z) / DEG + 360) % 360);
    return Math.asin(Math.max(-1, Math.min(1, y))) / DEG < Math.max(0, this.ground.skyline[azimuth]);
  }

  /** The sky as it is drawn, in pieces, in world axes. */
  private *pieces(withGlow: boolean): Generator<Sample> {
    for (const s of this.soft.samples(withGlow)) yield { ...s, dir: this.toWorld(s.dir) };
    if (!this.sky) return;
    const { count, dir, mag, colourIndex } = this.sky;
    for (let k = 0; k < count; k++) {
      const weight = Math.min(0.12, 0.004 * 10 ** (-0.4 * (mag[k] + this.eyes.dimmed)));
      // Fainter stars add nothing to notice.
      if (weight < 1e-5) continue;
      yield { dir: this.toWorld([dir[k * 3], dir[k * 3 + 1], dir[k * 3 + 2]]), colour: starColour(colourIndex[k]).map((v) => v ** (1 / 2.2)) as Vec3, weight };
    }
  }

  private drawGround(): void {
    if (!this.ground) return;
    this.light ??= { before: skylightFrom(this.pieces(false)), after: skylightFrom(this.pieces(true)) };
    const { before, after } = this.light;
    const t = this.soft.amount;
    const between = (k: keyof SkyLight) => before[k].map((v, i) => v + (after[k][i] - v) * t) as Vec3;
    this.ground.setLight({ even: between('even'), x: between('x'), y: between('y'), z: between('z'), haze: between('haze') });
    this.eye.fov = this.camera.fov;
    this.eye.aspect = this.camera.aspect;
    this.eye.rotation.copy(this.camera.rotation);
    this.eye.updateProjectionMatrix();
    // Drawn over the sky, hiding what is behind it.
    this.gl.autoClear = false;
    this.gl.clearDepth();
    this.gl.render(this.ground.scene, this.eye);
    this.gl.autoClear = true;
  }

  setView(v: View): void {
    this.camera.rotation.set(v.altitude * DEG, -v.azimuth * DEG, 0);
    this.camera.fov = v.fov;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.draw();
  }

  /** Where a direction (catalogue axes) falls on the canvas, in CSS pixels, or null if out of view. */
  project(d: Vec3): { x: number; y: number } | null {
    const p = new Vector3(...this.toWorld(d));
    return this.covered(p) ? null : this.toScreen(p);
  }

  /** The point on the horizon at the same compass bearing as a direction, even one below the ground. */
  projectBearing(d: Vec3): { x: number; y: number } | null {
    const [x, , z] = this.toWorld(d);
    return this.toScreen(new Vector3(x, 0, z).normalize());
  }

  private toScreen(p: Vector3): { x: number; y: number } | null {
    p.applyMatrix4(this.camera.matrixWorldInverse);
    if (p.z >= 0) return null;
    p.applyMatrix4(this.camera.projectionMatrix);
    if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;
    return { x: ((p.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - p.y) / 2) * this.canvas.clientHeight };
  }

  /** The nearest visible star to a point on the canvas, as its place in the sky's lists. */
  pick(px: number, py: number): number | null {
    if (!this.sky) return null;
    const { count, dir } = this.sky;
    let best: number | null = null;
    let nearest = PICK_RADIUS;
    // Most stars are nowhere near, which is quick to tell.
    const [x, y, z] = this.toCatalogue(this.under(px, py));
    const close = Math.cos(Math.min(1, (2 * PICK_RADIUS * this.camera.fov * DEG) / this.canvas.clientHeight));
    for (let k = 0; k < count; k++) {
      if (dir[k * 3] * x + dir[k * 3 + 1] * y + dir[k * 3 + 2] * z < close) continue;
      const p = this.project([dir[k * 3], dir[k * 3 + 1], dir[k * 3 + 2]]);
      if (!p) continue;
      const away = Math.hypot(p.x - px, p.y - py);
      if (away <= nearest) {
        nearest = away;
        best = k;
      }
    }
    return best;
  }

  /** The direction (world axes) of a point on the canvas. */
  private under(px: number, py: number): Vector3 {
    return new Vector3((px / this.canvas.clientWidth) * 2 - 1, 1 - (py / this.canvas.clientHeight) * 2, 0.5).unproject(this.camera).normalize();
  }

  /** The inverse of toWorld. */
  private toCatalogue(w: Vector3): Vec3 {
    const { east, up, north } = this.frame;
    return [0, 1, 2].map((k) => w.x * east[k] + w.y * up[k] - w.z * north[k]) as Vec3;
  }

  /** The smallest nebula or galaxy at a point on the canvas, as its place in the last setPatches. */
  pickPatch(px: number, py: number): number | null {
    const w = this.under(px, py);
    if (this.covered(w)) return null;
    const d = this.toCatalogue(w);
    const slack = (PICK_RADIUS / this.canvas.clientHeight) * this.camera.fov * DEG;
    let best: number | null = null;
    this.looks.forEach((p, i) => {
      if (!canPointAt(p)) return;
      if (Math.acos(Math.max(-1, Math.min(1, dot(d, p.dir)))) > Math.max(slack, p.long)) return;
      if (best === null || p.long < this.looks[best].long) best = i;
    });
    return best;
  }

  /** How many pixels on the canvas an angle (radians) covers, near the middle. */
  pixels(angle: number): number {
    return (Math.tan(Math.min(1.2, angle)) / Math.tan((this.camera.fov * DEG) / 2)) * (this.canvas.clientHeight / 2);
  }

  private toWorld(d: Vec3): Vec3 {
    const along = (axis: Vec3) => d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2];
    return [along(this.frame.east), along(this.frame.up), -along(this.frame.north)];
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.pixelRatio.value = Math.min(devicePixelRatio, 3);
    this.gl.setPixelRatio(this.pixelRatio.value);
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  private draw(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      const axis = (x: number, y: number, z: number) => this.toCatalogue(new Vector3(x, y, z).applyQuaternion(this.camera.quaternion));
      const fading = this.soft.prepare({
        right: axis(1, 0, 0), up: axis(0, 1, 0), forward: axis(0, 0, -1), zenith: this.frame.up,
        slope: Math.tan((this.camera.fov * DEG) / 2), width: this.canvas.width, height: this.canvas.height,
      }, performance.now(), still.matches ? 0 : FADE);
      this.gl.render(this.scene, this.camera);
      this.drawGround();
      if (fading) this.draw();
    });
  }
}
