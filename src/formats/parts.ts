import { Matrix4, Mesh, Vector3, type Object3D } from "three";
import { emptyModel, ModelError, type Joint, type Link, type PartNotes, type RobotModel } from "./model";
import type { MeshFormat } from "./meshes";

/** Turns a plain mesh scene into the same links and joints as a robot, one link per named piece. */
export function modelFromObject(object: Object3D, name: string, format: MeshFormat): RobotModel {
  const model = emptyModel(name, format.label);
  model.unit = format.unit;
  model.yUp = format.yUp;
  const root: Link = { name, visuals: [], collisions: [], inertial: null };
  model.links.push(root);
  new PartCollector(model).add(object, root.name, new Matrix4());
  if (model.links.every(l => !l.visuals.length)) throw new ModelError(`${name} has no surfaces to show.`);
  return model;
}

class PartCollector {
  private used = new Set<string>();
  constructor(private model: RobotModel) { for (const l of model.links) this.used.add(l.name); }

  /** Nodes that only hold one thing add nothing to the tree, so their placement is passed down. */
  add(node: Object3D, parent: string, at: Matrix4): void {
    node.updateMatrix();
    const here = at.clone().multiply(node.matrix);
    const kids = node.children.filter(holdsMesh);
    const isMesh = node instanceof Mesh;
    if (!isMesh && kids.length < 2) { kids.forEach(k => { if (!k.name) k.name = node.name; this.add(k, parent, here); }); return; }
    if (!isMesh && node.parent === null) { kids.forEach(k => this.add(k, parent, here)); return; }
    const name = this.unique(node.name || (isMesh ? "Part" : "Group"));
    const link: Link = { name, visuals: [], collisions: [], inertial: null, notes: notesOf(node) };
    if (isMesh) {
      const own = node.clone(false);
      own.matrix.identity().decompose(own.position, own.quaternion, own.scale);
      link.visuals.push({ name, shape: { kind: "object", object: own }, origin: new Matrix4(), color: null });
    }
    this.model.links.push(link);
    this.model.joints.push(mount(parent, name, here));
    kids.forEach(k => this.add(k, name, new Matrix4()));
  }

  private unique(wanted: string): string {
    const base = wanted.replace(/_/g, " ").trim();
    let name = base;
    for (let n = 2; this.used.has(name); n++) name = `${base} ${n}`;
    this.used.add(name);
    return name;
  }
}

const holdsMesh = (node: Object3D): boolean => node instanceof Mesh || node.children.some(holdsMesh);

function notesOf(node: Object3D): PartNotes | undefined {
  const { about, material, massGrams, explode } = node.userData as PartNotes;
  return about || material || massGrams || explode ? { about, material, massGrams, explode } : undefined;
}

const mount = (parent: string, child: string, origin: Matrix4): Joint => ({
  name: `${child} mount`, type: "fixed", parent, child, origin, anchor: new Vector3(), axis: new Vector3(0, 0, 1),
  limit: null, effort: null, velocity: null, mimic: null,
});
