import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Color, Mesh, PerspectiveCamera, Points, Scene,
  ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer,
} from 'three';
import type { Frame, Vec3, View } from './observer.ts';
import { starColour, starLook } from './sky.ts';
import type { Sky } from './sky.ts';

const DEG = Math.PI / 180;
const PICK_RADIUS = 12;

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

const groundVertex = `
varying float vHeight;
void main() {
  vHeight = position.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const groundFragment = `
varying float vHeight;
void main() {
  gl_FragColor = vec4(mix(vec3(0.0), vec3(0.035, 0.037, 0.045), exp(vHeight * 40.0)), 1.0);
}`;

/** Draws the sky. World axes: x east, y up, z south. */
export class SkyRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(70, 1, 0.1, 10);
  private readonly geometry = new BufferGeometry();
  private readonly pixelRatio = { value: 1 };
  private frame: Frame = { up: [0, 1, 0], north: [0, 0, -1], east: [1, 0, 0] };
  private sky: Sky | null = null;
  private queued = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = new WebGLRenderer({ canvas, antialias: true });
    this.scene.background = new Color(0x020309);
    this.camera.rotation.order = 'YXZ';

    const stars = new Points(this.geometry, new ShaderMaterial({
      vertexShader: starVertex,
      fragmentShader: starFragment,
      uniforms: { pixelRatio: this.pixelRatio },
      blending: AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    }));
    stars.frustumCulled = false;
    const ground = new Mesh(
      new SphereGeometry(1, 96, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new ShaderMaterial({ vertexShader: groundVertex, fragmentShader: groundFragment, side: BackSide, depthTest: false }),
    );
    // The ground is drawn last so that it hides the stars below the horizon.
    ground.renderOrder = 1;
    ground.frustumCulled = false;
    this.scene.add(stars, ground);

    // Graphics can reset, for example when a computer sleeps. Nothing else would ask for a redraw.
    canvas.addEventListener('webglcontextrestored', () => this.draw());
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  setSky(sky: Sky, frame: Frame): void {
    this.sky = sky;
    this.frame = frame;
    const position = new Float32Array(sky.count * 3);
    const tint = new Float32Array(sky.count * 3);
    const size = new Float32Array(sky.count);
    const alpha = new Float32Array(sky.count);
    for (let k = 0; k < sky.count; k++) {
      position.set(this.toWorld([sky.dir[k * 3], sky.dir[k * 3 + 1], sky.dir[k * 3 + 2]]), k * 3);
      const mag = sky.mag[k];
      ({ size: size[k], alpha: alpha[k] } = starLook(mag));
      // The eye sees little colour in faint stars.
      const pale = 0.6 * Math.min(1, Math.max(0, (mag - 1.5) / 5));
      starColour(sky.colourIndex[k]).forEach((v, j) => {
        const shown = v ** (1 / 2.2);
        tint[k * 3 + j] = shown + (1 - shown) * pale;
      });
    }
    this.geometry.dispose();
    this.geometry.setAttribute('position', new BufferAttribute(position, 3));
    this.geometry.setAttribute('tint', new BufferAttribute(tint, 3));
    this.geometry.setAttribute('size', new BufferAttribute(size, 1));
    this.geometry.setAttribute('alpha', new BufferAttribute(alpha, 1));
    this.draw();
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
    return p.y < 0 ? null : this.toScreen(p);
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
    for (let k = 0; k < count; k++) {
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
      this.gl.render(this.scene, this.camera);
    });
  }
}
