import {
  ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, Mesh, PlaneGeometry, RGBAFormat, RepeatWrapping,
  ShaderMaterial, Vector2, Vector3, Vector4,
} from 'three';
import type { AwayGlow } from './away.ts';
import { toGalactic } from './dust.ts';
import { MAP_HEIGHT, MAP_WIDTH } from './glow.ts';
import { GLOW_BOOST, shownStrength } from './objects.ts';
import type { PatchLook } from './objects.ts';
import { dot } from './observer.ts';
import type { Vec3 } from './observer.ts';

/** The most patches drawn at once. Phones allow few numbers in a shader. */
const MOST = 32;

const vertex = `
void main() {
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

const fragment = `
uniform vec3 right, up, forward, zenith;
uniform vec2 size;
uniform float slope, amount;
uniform sampler2D map;
uniform mat3 toMap;
// Another galaxy's sky has a picture of ours in it. A reach of 0 means there is none.
uniform sampler2D portrait;
uniform vec3 portraitDir, portraitRight, portraitUp;
uniform float portraitReach;
uniform int count;
uniform vec3 towards[${MOST}], along[${MOST}], tint[${MOST}];
uniform vec4 shape[${MOST}];

float noise(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 q = (gl_FragCoord.xy * 2.0 - size) / size.y * slope;
  vec3 d = normalize(forward + right * q.x + up * q.y);
  float height = dot(d, zenith);
  vec3 light = vec3(0.0);
  if (height > -0.02) {
    if (amount > 0.0) {
      vec3 g = toMap * d;
      vec3 measured = texture2D(map, vec2(atan(g.y, g.x) / 6.2831853, 0.5 - asin(clamp(g.z, -1.0, 1.0)) / 3.14159265)).rgb;
      float ahead = dot(d, portraitDir);
      if (portraitReach > 0.0 && ahead > 0.0) {
        vec2 at = vec2(dot(d, portraitRight), -dot(d, portraitUp)) / (ahead * portraitReach);
        if (max(abs(at.x), abs(at.y)) < 1.0) measured += texture2D(portrait, at * 0.5 + 0.5).rgb;
      }
      // The stars' own colours, turned up.
      float grey = dot(measured, vec3(0.2126, 0.7152, 0.0722));
      light = max(vec3(0.0), mix(vec3(grey), measured, 2.1)) * vec3(0.9, 0.98, 1.22) * ${GLOW_BOOST.toFixed(1)} * amount;
    }
    for (int i = 0; i < count; i++) {
      float c = dot(d, towards[i]);
      vec3 side = d - towards[i] * c;
      float n = length(side);
      vec2 away = n < 1e-6 ? vec2(0.0) : acos(clamp(c, -1.0, 1.0)) / n * vec2(dot(side, along[i]), dot(side, cross(towards[i], along[i])));
      vec2 r = away / shape[i].xy;
      light += tint[i] * shape[i].z * exp(-2.0 * dot(r, r));
    }
    // Air near the horizon swallows faint light.
    light *= smoothstep(-0.02, 0.22, asin(clamp(height, -1.0, 1.0)));
  }
  // Brighten by overall strength, so strong light keeps its colour instead of washing out.
  float strength = dot(light, vec3(0.2126, 0.7152, 0.0722)) + 0.001;
  float lit = 0.62 * (1.0 - exp(-pow(strength / 340.0, 1.4)));
  // A little noise hides the steps between nearly equal colours.
  vec3 grain = (vec3(noise(gl_FragCoord.xy), noise(gl_FragCoord.xy + 7.0), noise(gl_FragCoord.xy + 19.0)) - 0.5) / 200.0;
  gl_FragColor = vec4(vec3(0.008, 0.012, 0.035) + min(vec3(0.95), light / strength * lit) + grain, 1.0);
}`;

const vectors = () => Array.from({ length: MOST }, () => new Vector3());

/** The glow, nebulae and galaxies: one picture behind the stars. All directions are in catalogue axes. */
export class SoftLight {
  readonly mesh: Mesh;
  private readonly texture = new DataTexture(new Uint16Array(4 * MAP_WIDTH * MAP_HEIGHT), MAP_WIDTH, MAP_HEIGHT, RGBAFormat, HalfFloatType);
  private readonly uniforms = {
    right: { value: new Vector3() }, up: { value: new Vector3() }, forward: { value: new Vector3() }, zenith: { value: new Vector3() },
    size: { value: new Vector2(1, 1) }, slope: { value: 1 }, amount: { value: 0 }, map: { value: this.texture },
    // Three.js stores matrices by column, so each axis here fills one column.
    toMap: { value: [[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap((axis) => toGalactic(axis as Vec3)) },
    portrait: { value: new DataTexture(new Uint16Array(4), 1, 1, RGBAFormat, HalfFloatType) }, portraitReach: { value: 0 },
    portraitDir: { value: new Vector3() }, portraitRight: { value: new Vector3() }, portraitUp: { value: new Vector3() },
    count: { value: 0 }, towards: { value: vectors() }, along: { value: vectors() }, tint: { value: vectors() },
    shape: { value: Array.from({ length: MOST }, () => new Vector4(1, 1, 0, 0)) },
  };
  private patches: PatchLook[] = [];
  private appeared = 0;

  constructor() {
    this.texture.wrapS = RepeatWrapping;
    this.texture.wrapT = ClampToEdgeWrapping;
    this.texture.minFilter = this.texture.magFilter = LinearFilter;
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, uniforms: this.uniforms, depthTest: false, depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  setPatches(looks: PatchLook[]): void {
    this.patches = looks.filter((p) => p.strength > 0 && !p.pictured).sort((a, b) => b.strength - a.strength);
  }

  /** Null takes the glow away at once. */
  setGlow(glow: Float32Array | AwayGlow | null, now: number): void {
    const u = this.uniforms;
    this.appeared = glow ? now : 0;
    u.amount.value = 0;
    u.portraitReach.value = 0;
    if (!glow) return;
    const data = this.texture.image.data as Uint16Array;
    const measured = glow instanceof Float32Array;
    for (let i = 0; i < MAP_WIDTH * MAP_HEIGHT; i++) {
      for (let k = 0; k < 3; k++) data[4 * i + k] = measured ? DataUtils.toHalfFloat(Math.min(65_000, glow[3 * i + k])) : glow.glow[3 * i + k];
    }
    this.texture.needsUpdate = true;
    if (measured) return;
    const { dir, right, up, half, side, light } = glow.portrait;
    const pixels = new Uint16Array(4 * side * side);
    for (let i = 0; i < side * side; i++) pixels.set(light.subarray(3 * i, 3 * i + 3), 4 * i);
    u.portrait.value.dispose();
    u.portrait.value = new DataTexture(pixels, side, side, RGBAFormat, HalfFloatType);
    u.portrait.value.minFilter = u.portrait.value.magFilter = LinearFilter;
    u.portrait.value.needsUpdate = true;
    u.portraitDir.value.set(...dir);
    u.portraitRight.value.set(...right);
    u.portraitUp.value.set(...up);
    u.portraitReach.value = half;
  }

  /** Gets ready to draw a view. Returns whether the glow is still fading in, so another picture is needed. */
  prepare(view: { right: Vec3; up: Vec3; forward: Vec3; zenith: Vec3; slope: number; width: number; height: number }, now: number, fade: number): boolean {
    const u = this.uniforms;
    for (const k of ['right', 'up', 'forward', 'zenith'] as const) u[k].value.set(...view[k]);
    u.slope.value = view.slope;
    u.size.value.set(view.width, view.height);
    u.amount.value = this.appeared === 0 ? 0 : fade === 0 ? 1 : Math.min(1, (now - this.appeared) / fade);

    // Only what reaches into the picture. A patch has faded to nothing at twice its half-length.
    const corner = Math.atan(view.slope * Math.hypot(1, view.width / view.height));
    const seen = this.patches.filter((p) => Math.acos(Math.max(-1, Math.min(1, dot(p.dir, view.forward)))) < corner + 2 * p.long).slice(0, MOST);
    u.count.value = seen.length;
    seen.forEach((p, i) => {
      u.towards.value[i].set(...p.dir);
      u.along.value[i].set(...p.axis);
      u.tint.value[i].set(...p.tint);
      u.shape.value[i].set(p.long, p.wide, shownStrength(p.strength), 0);
    });
    return this.appeared !== 0 && u.amount.value < 1;
  }
}
