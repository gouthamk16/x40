import { Color, GLSL3, HalfFloatType, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderTarget, type Material, type PerspectiveCamera, type WebGLRenderer } from "three";
import type { LinkNode } from "./robot";

const LAYER = 1;
const WIDTH = 2.5;   // CSS pixels

const VERTEX = "out vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const FRAGMENT = `
  uniform sampler2D mask; uniform vec2 texel; uniform vec3 selected; uniform vec3 hovered;
  in vec2 at; out vec4 color;
  void main() {
    vec2 here = texture(mask, at).rg, around = vec2(0.0);
    for (int i = 0; i < 16; i++) {
      float a = float(i) * 0.3926991;
      around = max(around, texture(mask, at + vec2(cos(a), sin(a)) * texel).rg);
    }
    vec2 edge = around * (1.0 - here);
    color = edge.r >= edge.g ? vec4(selected, edge.r) : vec4(hovered, edge.g);
    if (color.a < 0.02) discard;
  }`;

/** A line around the pointed-at and the selected part. It shows through other parts, and on any colour. */
export class Outline {
  private readonly target = new WebGLRenderTarget(1, 1, { samples: 4, type: HalfFloatType });
  private readonly masks = { selected: new MeshBasicMaterial({ color: "#ff0000", depthTest: false, side: 2 }), hovered: new MeshBasicMaterial({ color: "#00ff00", depthTest: false, side: 2 }) };
  private readonly skins = { selected: [] as Mesh[], hovered: [] as Mesh[] };
  private readonly material = new ShaderMaterial({
    glslVersion: GLSL3, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    uniforms: { mask: { value: this.target.texture }, texel: { value: new Vector2() }, selected: { value: new Color() }, hovered: { value: new Color() } },
  });
  private readonly sheet = new Scene().add(new Mesh(new PlaneGeometry(2, 2), this.material));
  private readonly flat = new OrthographicCamera();

  colors(selected: string, hovered: string): void {
    // Written straight to the screen, so the values stay as the page gives them.
    this.material.uniforms.selected!.value.setStyle(selected).convertLinearToSRGB();
    this.material.uniforms.hovered!.value.setStyle(hovered).convertLinearToSRGB();
  }
  clip(planes: Material["clippingPlanes"]): void { this.masks.selected.clippingPlanes = this.masks.hovered.clippingPlanes = planes; }

  put(kind: "selected" | "hovered", node: LinkNode | null): void {
    this.skins[kind].forEach(s => s.removeFromParent());
    this.skins[kind] = (node?.meshes ?? []).map(mesh => {
      const skin = new Mesh(mesh.geometry, this.masks[kind]);
      skin.raycast = () => undefined;
      skin.layers.set(LAYER);
      mesh.add(skin);
      return skin;
    });
  }

  draw(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): void {
    if (!this.skins.selected.length && !this.skins.hovered.length) return;
    const size = renderer.getDrawingBufferSize(new Vector2()), shadows = renderer.shadowMap.needsUpdate;
    if (this.target.width !== size.x || this.target.height !== size.y) this.target.setSize(size.x, size.y);
    const reach = WIDTH * renderer.getPixelRatio();
    this.material.uniforms.texel!.value.set(reach / size.x, reach / size.y);
    renderer.shadowMap.needsUpdate = false;
    camera.layers.set(LAYER);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    camera.layers.set(0);
    renderer.autoClear = false;
    renderer.render(this.sheet, this.flat);
    renderer.autoClear = true;
    renderer.shadowMap.needsUpdate = shadows;
  }
}
