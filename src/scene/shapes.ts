import {
  BoxGeometry, CapsuleGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SphereGeometry,
  type BufferGeometry, type Material, type MeshPhongMaterial, type Object3D, type Plane,
} from "three";
import { UNCOLORED, type MeshLibrary } from "../formats/meshes";
import type { Geometry, Rgba, Shape } from "../formats/model";
import { toColor } from "../formats/xml";

const DEFAULT: Rgba = [0.6, 0.63, 0.67, 1];

/** Makes three.js objects from shapes, reusing one material per colour. */
export class ShapeFactory {
  private materials = new Map<string, MeshStandardMaterial>();
  private converted = new Map<Material, MeshStandardMaterial>();
  /** `planes` is shared by every material, so cutting the model open is one change. */
  constructor(private meshes: MeshLibrary, private planes: Plane[]) {}

  async make(g: Geometry): Promise<Object3D> {
    const holder = new Group();
    holder.name = g.name;
    g.origin.decompose(holder.position, holder.quaternion, holder.scale);
    holder.add(await this.solid(g.shape, g.color));
    return holder;
  }

  private async solid(shape: Shape, color: Rgba | null): Promise<Object3D> {
    if (shape.kind !== "mesh" && shape.kind !== "object") return new Mesh(primitive(shape), this.paint(color ?? DEFAULT));
    const source = shape.kind === "mesh" ? await this.meshes.load(shape.path) : shape.object;
    const copy = source.clone(true);
    copy.traverse(o => { if (o instanceof Mesh) o.material = Array.isArray(o.material) ? o.material.map(m => this.adopt(m, color)) : this.adopt(o.material, color); });
    if (shape.kind === "object") return copy;
    const holder = new Group();
    holder.scale.set(...shape.scale);
    return holder.add(copy);
  }

  private paint(color: Rgba): MeshStandardMaterial {
    const key = color.map(v => v.toFixed(3)).join();
    let material = this.materials.get(key);
    if (!material) {
      material = this.finish(new MeshStandardMaterial({ color: toColor(color), roughness: 0.55, metalness: 0.1, transparent: color[3] < 1, opacity: color[3] }));
      this.materials.set(key, material);
    }
    return material;
  }

  /** File materials come in several kinds. Turning all into one keeps the light even across a robot. */
  private adopt(m: Material, color: Rgba | null): Material {
    if (m.name === UNCOLORED) return this.paint(color ?? DEFAULT);
    const known = this.converted.get(m);
    if (known) return known;
    const from = m as MeshPhongMaterial;
    // Some exporters write "transparency 1" and mean solid. A part nobody can see helps nobody.
    const solid = m.opacity < 0.01;
    const made = this.finish(m instanceof MeshStandardMaterial ? m.clone() : new MeshStandardMaterial({
      name: m.name, color: from.color, map: from.map ?? null, vertexColors: m.vertexColors, transparent: m.transparent && !solid, opacity: solid ? 1 : m.opacity, roughness: 0.55, metalness: 0.1,
    }));
    this.converted.set(m, made);
    return made;
  }

  private finish(m: MeshStandardMaterial): MeshStandardMaterial {
    m.side = DoubleSide;             // CAD exports often have faces turned inside out
    m.clippingPlanes = this.planes;
    m.clipShadows = true;
    return m;
  }

  dispose(): void {
    for (const m of [...this.materials.values(), ...this.converted.values()]) m.dispose();
  }
}

function primitive(shape: Exclude<Shape, { kind: "mesh" | "object" }>): BufferGeometry {
  switch (shape.kind) {
    case "box": return new BoxGeometry(...shape.size);
    case "sphere": return new SphereGeometry(shape.radius, 32, 20);
    case "ellipsoid": return new SphereGeometry(1, 32, 20).scale(...shape.radii);
    case "plane": return new PlaneGeometry(...shape.size);
    // three.js builds these along y, robot formats along z.
    case "cylinder": return new CylinderGeometry(shape.radius, shape.radius, shape.length, 40).rotateX(Math.PI / 2);
    case "capsule": return new CapsuleGeometry(shape.radius, shape.length, 10, 32).rotateX(Math.PI / 2);
  }
}
