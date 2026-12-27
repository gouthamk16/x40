import {
  ACESFilmicToneMapping, Color, DirectionalLight, DoubleSide, HemisphereLight, Mesh, PCFShadowMap, PlaneGeometry, PMREMGenerator, Scene, ShaderMaterial,
  ShadowMaterial, WebGLRenderer, type Sphere, type Vector3,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const GRID_FRAGMENT = `
  uniform float cell; uniform float reach; uniform vec3 ink; uniform float strength;
  varying vec2 at; varying vec2 middle;
  float line(float size, float weight) {
    vec2 p = at / size, w = fwidth(p) * weight;
    vec2 g = abs(fract(p - 0.5) - 0.5) / max(w, 1e-5);
    // Lines closer together than a few pixels turn to flicker, so they fade out first.
    float crowd = 1.0 - smoothstep(0.12, 0.4, max(w.x, w.y));
    return (1.0 - min(min(g.x, g.y), 1.0)) * crowd;
  }
  void main() {
    float fade = 1.0 - smoothstep(reach * 0.2, reach, length(at - middle));
    gl_FragColor = vec4(ink, max(line(cell, 1.0) * 0.4, line(cell * 10.0, 1.0) * 0.8) * fade * strength);
  }`;

/** Renderer, lights and ground. The page behind the canvas supplies the background colour. */
export class Stage {
  readonly scene = new Scene();
  readonly renderer: WebGLRenderer;
  private readonly sun = new DirectionalLight("#ffffff", 2.1);
  private readonly shadow = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.2, depthWrite: false }));
  private home = 0;
  private readonly grid: Mesh<PlaneGeometry, ShaderMaterial>;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.localClippingEnabled = true;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    const rooms = new PMREMGenerator(this.renderer);
    this.scene.environment = rooms.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.75;
    this.scene.environmentRotation.x = Math.PI / 2;   // the room is built with y up
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 5;
    this.shadow.receiveShadow = true;
    this.grid = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: { cell: { value: 0.1 }, reach: { value: 5 }, ink: { value: new Color() }, strength: { value: 0.5 } },
      vertexShader: "varying vec2 at; varying vec2 middle; void main() { at = (modelMatrix * vec4(position, 1.0)).xy; middle = modelMatrix[3].xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: GRID_FRAGMENT,
    }));
    this.scene.add(new HemisphereLight("#ffffff", "#9aa0a8", 0.3), this.sun, this.sun.target, this.shadow, this.grid);
  }

  setTheme(dark: boolean): void {
    this.grid.material.uniforms.ink!.value.set(dark ? "#ffffff" : "#1b1d21");
    this.grid.material.uniforms.strength!.value = dark ? 0.24 : 0.28;
    this.shadow.material.opacity = dark ? 0.5 : 0.26;
    this.renderer.toneMappingExposure = dark ? 0.72 : 0.84;
  }

  /** Stronger light from one side and deeper shadows, as in a photo studio. */
  setLook(photo: boolean): void {
    this.sun.intensity = photo ? 3.6 : 2.1;
    this.scene.environmentIntensity = photo ? 0.55 : 0.75;
  }

  /** Lays the ground under the model and points the shadow at it. Returns the size of a grid square. */
  ground(around: Sphere, floor: number): number {
    const { center: c, radius: r } = around;
    this.home = floor - r * 0.002;
    const cell = Math.pow(10, Math.floor(Math.log10(Math.max(r, 1e-6) * 1.2)));
    for (const plane of [this.shadow, this.grid]) { plane.position.set(c.x, c.y, this.home); plane.scale.setScalar(r * 24); }
    this.grid.material.uniforms.cell!.value = cell;
    this.grid.material.uniforms.reach!.value = r * 5;
    this.sun.position.set(c.x + r * 2.2, c.y - r * 1.6, c.z + r * 4);
    this.sun.target.position.copy(c);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -r * 1.9; cam.right = cam.top = r * 1.9; cam.near = r * 0.5; cam.far = r * 10;
    cam.updateProjectionMatrix();
    this.sun.shadow.normalBias = r * 0.004;
    this.sun.shadow.bias = -0.0005;
    return cell;
  }
  floor(z: number): void { this.shadow.position.z = this.grid.position.z = Math.min(this.home, z); }
  /** The ground hides the model from below, so it goes away when the camera dips under it. */
  seenFrom(eye: Vector3): void { this.shadow.visible = eye.z > this.shadow.position.z; }
  showGrid(on: boolean): void { this.grid.visible = on; }
  shadowsChanged(): void { this.renderer.shadowMap.needsUpdate = true; }
}
