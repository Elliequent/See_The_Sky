import { Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import type { Vector3 } from 'three';

/** The ring of gas has faded to nothing this many times the hole's size from its middle. */
const REACH = 7;

const vertex = `
varying vec2 vAt;
void main() {
  vAt = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** The gas is brighter on the side that is coming towards you. */
const fragment = `
varying vec2 vAt;
void main() {
  float r = length(vAt) * ${REACH.toFixed(1)};
  float dark = smoothstep(1.03, 0.97, r);
  float side = 0.62 + 0.38 * dot(normalize(vAt + 1e-5), normalize(vec2(-0.35, -1.0)));
  float near = (r - 1.18) / 0.13;
  float ring = (exp(-near * near) * 1.5 + 0.75 * exp(-max(0.0, r - 1.1) * 0.95) * smoothstep(0.98, 1.2, r)) * smoothstep(${REACH.toFixed(1)}, 3.5, r) * side;
  vec3 c = mix(vec3(1.0, 0.34, 0.07), vec3(1.0, 0.86, 0.6), clamp(ring * 0.75, 0.0, 1.0)) * ring;
  gl_FragColor = vec4(c * (1.0 - dark), max(dark, clamp(ring, 0.0, 1.0)));
}`;

/** A black disc in a ring of hot gas, drawn over the stars. */
export class BlackHole {
  readonly mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, transparent: true, depthTest: false }));

  constructor() {
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  /** Puts it in a direction (world axes, unit length), so many radians from its middle to its edge. */
  place(at: Vector3, radius: number): void {
    this.mesh.position.copy(at);
    this.mesh.lookAt(0, 0, 0);
    this.mesh.scale.setScalar(Math.tan(radius) * REACH);
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
  }
}
