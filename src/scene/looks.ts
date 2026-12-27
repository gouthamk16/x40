import {
  Color, DoubleSide, EdgesGeometry, LineBasicMaterial, LineSegments, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, ShaderMaterial,
  UniformsLib, UniformsUtils, type BufferGeometry, type Material, type Mesh, type Plane,
} from "three";

export type Look = "standard" | "realistic" | "edges" | "wireframe" | "xray";
export const LOOKS: { look: Look; label: string }[] = [
  { look: "standard", label: "Standard" }, { look: "realistic", label: "Realistic" }, { look: "edges", label: "Edges" }, { look: "wireframe", label: "Wireframe" }, { look: "xray", label: "X-ray" },
];

const CREASE = 25;                 // degrees between two faces that count as an edge
const MANY = 400_000;              // triangles in one part above which its edges are not worth the wait
const NOTHING = () => undefined;

/** Bright at the rim and clear in the middle, like glass in an X-ray picture. */
const XRAY_VERTEX = `
  #include <clipping_planes_pars_vertex>
  varying vec3 facing; varying vec3 toEye;
  void main() {
    #include <begin_vertex>
    #include <project_vertex>
    #include <clipping_planes_vertex>
    facing = normalMatrix * normal; toEye = -mvPosition.xyz;
  }`;
const XRAY_FRAGMENT = `
  #include <clipping_planes_pars_fragment>
  uniform vec3 tint; uniform float least;
  varying vec3 facing; varying vec3 toEye;
  void main() {
    #include <clipping_planes_fragment>
    float rim = 1.0 - abs(dot(normalize(facing), normalize(toEye)));
    gl_FragColor = vec4(tint, least + 0.75 * rim * rim * rim);
    #include <colorspace_fragment>
  }`;

/** The ways of drawing the same model. Holds what each mesh looked like in its file, and dresses it up. */
export class Looks {
  look: Look = "standard";
  private dark = false;
  private readonly original = new Map<Mesh, Material | Material[]>();
  private readonly made = new Map<string, Material>();
  private readonly edges = new Map<BufferGeometry, EdgesGeometry>();
  private readonly lines = new Map<Mesh, LineSegments>();
  private readonly ink = new LineBasicMaterial({ transparent: true });
  private readonly mesh = new MeshBasicMaterial({ wireframe: true, transparent: true, depthWrite: false, side: DoubleSide });
  private readonly ghost = new MeshBasicMaterial({ color: "#8b9099", transparent: true, opacity: 0.07, depthWrite: false });

  constructor(private planes: Plane[]) {
    for (const m of [this.ink, this.mesh, this.ghost]) m.clippingPlanes = planes;
  }

  setTheme(dark: boolean): void {
    this.dark = dark;
    this.mesh.color.set(dark ? "#aeb6c0" : "#3a4049");
    this.recolor();
  }
  private recolor(): void {
    const wire = this.look === "wireframe";
    this.ink.color.set(this.dark ? (wire ? "#e8ebef" : "#0b0c0e") : "#15171a");
    this.ink.opacity = wire ? 0.95 : 0.8;
    this.mesh.opacity = this.dark ? 0.13 : 0.1;
  }

  /** `faded` parts are the ones around an isolated part. */
  dress(mesh: Mesh, faded: boolean): void {
    if (!this.original.has(mesh)) this.original.set(mesh, mesh.material);
    const own = this.original.get(mesh)!, lined = !faded && (this.look === "edges" || this.look === "wireframe");
    mesh.material = faded ? this.ghost : Array.isArray(own) ? own.map(m => this.version(m)) : this.version(own);
    mesh.castShadow = !faded && this.look !== "wireframe" && this.look !== "xray";
    if (lined) this.outline(mesh);
    const lines = this.lines.get(mesh);
    if (lines) lines.visible = lined;
  }
  use(look: Look): void { this.look = look; this.recolor(); }

  private version(own: Material): Material {
    if (this.look === "standard" || this.look === "edges") return own;
    if (this.look === "wireframe") return this.mesh;
    const key = `${this.look}${own.uuid}`;
    let made = this.made.get(key);
    if (!made) this.made.set(key, made = this.look === "xray" ? this.glass(own as MeshStandardMaterial) : realistic(own as MeshStandardMaterial));
    return made;
  }
  private glass(own: MeshStandardMaterial): Material {
    const tint = own.color.clone(), { l } = tint.getHSL({ h: 0, s: 0, l: 0 });
    // Black and white parts would vanish against a background like their own.
    if (l < 0.25) tint.lerp(new Color("#6f8296"), 0.7); else if (l > 0.7) tint.lerp(new Color("#7f98b0"), 0.6);
    return new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.common, { tint: { value: tint }, least: { value: 0.07 } }]),
      vertexShader: XRAY_VERTEX, fragmentShader: XRAY_FRAGMENT, transparent: true, depthWrite: false, side: DoubleSide, clipping: true, clippingPlanes: this.planes,
    });
  }

  private outline(mesh: Mesh): void {
    if (this.lines.has(mesh) || (mesh.geometry.index?.count ?? mesh.geometry.attributes.position!.count) / 3 > MANY) return;
    let edges = this.edges.get(mesh.geometry);
    if (!edges) this.edges.set(mesh.geometry, edges = new EdgesGeometry(mesh.geometry, CREASE));
    const lines = new LineSegments(edges, this.ink);
    lines.raycast = NOTHING;
    this.lines.set(mesh, lines);
    mesh.add(lines);
  }

  /** Forgets the model that was open. */
  clear(): void {
    for (const m of this.made.values()) m.dispose();
    for (const e of this.edges.values()) e.dispose();
    for (const kept of [this.original, this.made, this.edges, this.lines]) kept.clear();
  }
}

/** Robot files give a colour and nothing else, so the finish is guessed from it: bare greys are metal,
 *  near-black is matt plastic, and colours are paint with a clear coat. Finishes set in the file are kept. */
function realistic(own: MeshStandardMaterial): Material {
  const described = own.metalnessMap || own.roughnessMap || own.normalMap;
  const made = new MeshPhysicalMaterial();
  MeshStandardMaterial.prototype.copy.call(made, own);
  made.defines = { STANDARD: "", PHYSICAL: "" };
  made.envMapIntensity = 1.35;
  if (described || own.map) return made;
  const { s, l } = own.color.getHSL({ h: 0, s: 0, l: 0 });
  if (s < 0.14 && l > 0.2 && l < 0.78) Object.assign(made, { metalness: 0.92, roughness: 0.34 });
  else if (l <= 0.2 && s < 0.4) Object.assign(made, { metalness: 0.1, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.45 });
  else Object.assign(made, { metalness: 0, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.16 });
  return made;
}
