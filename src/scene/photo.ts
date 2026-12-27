import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { HalfFloatType, Vector2, WebGLRenderTarget } from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

/** Light to screen colours. The page shows behind the model, so pixels on an edge are part see-through, and
 *  must be made whole before the tone curve or every edge glows. */
const DEVELOP = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
  fragmentShader: `
    uniform sampler2D tDiffuse; varying vec2 at;
    void main() {
      vec4 seen = texture2D(tDiffuse, at);
      gl_FragColor = vec4(seen.rgb / max(seen.a, 1e-4), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor = vec4(gl_FragColor.rgb * seen.a, seen.a);
    }`,
};

/** The realistic picture: soft shade gathers where parts meet, which is what makes a model look solid. */
export class Photo {
  private readonly composer: EffectComposer;
  private readonly shade: GTAOPass;
  private size = new Vector2();

  constructor(private renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
    this.composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }));
    this.composer.setPixelRatio(1);
    this.shade = new GTAOPass(scene, camera, 1, 1);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.shade);
    this.composer.addPass(new ShaderPass(DEVELOP));
  }
  /** `reach` is the radius of the model, so that a watch and a crane are shaded alike. */
  draw(reach: number): void {
    const now = this.renderer.getDrawingBufferSize(new Vector2());
    if (!now.equals(this.size)) { this.size = now; this.composer.setSize(now.x, now.y); }
    this.shade.updateGtaoMaterial({ radius: reach * 0.1, distanceExponent: 1.2, thickness: reach * 0.05, scale: 1.2, samples: 16 });
    this.composer.render();
  }
}
