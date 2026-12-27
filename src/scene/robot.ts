import { Box3, Group, Matrix4, Mesh, Sphere, Vector3, type Object3D } from "three";
import { computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";
import { isMovable, type Joint, type Link, type RobotModel } from "../formats/model";
import { stagger } from "./burst";
import { explodeOffsets } from "./explode";
import type { ShapeFactory } from "./shapes";

export interface LinkNode {
  link: Link;
  joint: Joint | null;
  parent: LinkNode | null;
  children: LinkNode[];
  /** Moves with the joint. Holds the visuals, the collisions and the child links. */
  group: Group;
  visuals: Object3D[];
  meshes: Mesh[];
  collisions: Group | null;
}

const tmp = new Matrix4(), turn = new Matrix4();

/** The robot as a tree of moving groups. Knows joints and exploding, not cameras or highlights. */
export class RobotScene {
  readonly root = new Group();
  readonly nodes = new Map<string, LinkNode>();
  readonly values = new Map<string, number>();
  private readonly joints = new Map<string, Joint>();
  private offsets = new Map<string, Vector3>();
  /** 1 for the part that travels furthest, down to 0. Decides the order in which parts leave. */
  private ranks = new Map<string, number>();
  private exploded = 0;

  private constructor(readonly model: RobotModel, private shapes: ShapeFactory) {}

  static async build(model: RobotModel, shapes: ShapeFactory, progress: (done: number) => void): Promise<RobotScene> {
    const scene = new RobotScene(model, shapes);
    if (model.yUp) scene.root.rotation.x = Math.PI / 2;
    for (const link of model.links) scene.nodes.set(link.name, { link, joint: null, parent: null, children: [], group: new Group(), visuals: [], meshes: [], collisions: null });
    for (const joint of model.joints) scene.connect(joint);
    for (const node of scene.nodes.values()) if (!node.parent) scene.root.add(node.group);
    await scene.dress(progress);
    scene.pose({});
    scene.offsets = explodeOffsets(scene);
    const furthest = Math.max(...[...scene.offsets.values()].map(o => o.length()), 1e-9);
    for (const [name, offset] of scene.offsets) scene.ranks.set(name, offset.length() / furthest);
    return scene;
  }

  private connect(joint: Joint): void {
    const parent = this.nodes.get(joint.parent), child = this.nodes.get(joint.child);
    if (!parent || !child) return;
    child.joint = joint; child.parent = parent;
    child.group.matrixAutoUpdate = false;
    parent.children.push(child);
    parent.group.add(child.group);
    this.joints.set(joint.name, joint);
  }

  private async dress(progress: (done: number) => void): Promise<void> {
    const total = this.model.links.reduce((n, l) => n + l.visuals.length, 0);
    let done = 0;
    for (const node of this.nodes.values()) for (const g of node.link.visuals) {
      try {
        const object = await this.shapes.make(g);
        node.visuals.push(object);
        node.group.add(object);
        this.prepare(node, object);
      } catch (error) {
        this.model.issues.push({ level: "error", text: error instanceof Error ? error.message : String(error) });
      }
      progress(++done / total);
      if (done % 4 === 0) await new Promise(next => setTimeout(next));   // let the progress bar draw
    }
  }

  private prepare(node: LinkNode, object: Object3D): void {
    object.traverse(o => {
      if (!(o instanceof Mesh)) return;
      o.castShadow = o.receiveShadow = true;
      o.userData = { link: node.link.name };
      if (!o.geometry.boundsTree) o.geometry.boundsTree = computeBoundsTree.call(o.geometry);
      node.meshes.push(o);
    });
  }

  async showCollisions(on: boolean, make: (object: Object3D) => void): Promise<void> {
    for (const node of this.nodes.values()) {
      if (on && !node.collisions) {
        node.collisions = new Group();
        node.group.add(node.collisions);
        for (const g of node.link.collisions) {
          const object = await this.shapes.make(g).catch(() => null);   // already listed as an issue when it is missing
          if (object) { make(object); node.collisions.add(object); }
        }
      }
      if (node.collisions) node.collisions.visible = on;
    }
  }

  // --- joints ---
  get movable(): Joint[] { return this.model.joints.filter(j => isMovable(j) && !j.mimic); }
  jointNamed(name: string): Joint | undefined { return this.joints.get(name); }

  /** The nearest joint above a link that can be moved by hand. */
  driver(link: string): Joint | null {
    for (let node = this.nodes.get(link) ?? null; node; node = node.parent) {
      const joint = node.joint?.mimic ? this.joints.get(node.joint.mimic.joint) : node.joint;
      if (joint && isMovable(joint)) return joint;
    }
    return null;
  }

  setJoint(name: string, value: number): void {
    const joint = this.joints.get(name);
    if (!joint || !Number.isFinite(value)) return;
    this.values.set(name, joint.limit && joint.limit.lower < joint.limit.upper ? Math.min(joint.limit.upper, Math.max(joint.limit.lower, value)) : value);
    this.apply(joint);
    for (const other of this.model.joints) if (other.mimic?.joint === name && other !== joint) {
      this.setJoint(other.name, this.values.get(name)! * other.mimic.multiplier + other.mimic.offset);
    }
  }

  /** Sets every joint: the given values, and zero (or the nearest allowed value) for the rest. */
  pose(values: Record<string, number>): void {
    for (const joint of this.model.joints) if (!joint.mimic) this.setJoint(joint.name, values[joint.name] ?? 0);
  }

  private apply(joint: Joint): void {
    const node = this.nodes.get(joint.child);
    if (!node) return;
    const q = this.values.get(joint.name) ?? 0, m = node.group.matrix.copy(joint.origin);
    if (joint.type === "prismatic") m.multiply(tmp.makeTranslation(joint.axis.x * q, joint.axis.y * q, joint.axis.z * q));
    else if (joint.type === "revolute" || joint.type === "continuous") {
      const { x, y, z } = joint.anchor;
      m.multiply(tmp.makeTranslation(x, y, z)).multiply(turn.makeRotationAxis(joint.axis, q)).multiply(tmp.makeTranslation(-x, -y, -z));
    }
    const offset = this.offsets.get(joint.child);
    if (offset && this.exploded) {
      const out = stagger(this.exploded, this.ranks.get(joint.child)!);
      m.elements[12] += offset.x * out;
      m.elements[13] += offset.y * out;
      m.elements[14] += offset.z * out;
    }
    node.group.matrixWorldNeedsUpdate = true;
  }

  explode(amount: number): void {
    this.exploded = amount;
    for (const joint of this.model.joints) this.apply(joint);
  }

  // --- measuring ---
  bounds(link?: string): Sphere { return this.box(link).getBoundingSphere(new Sphere()); }
  box(link?: string): Box3 {
    this.root.updateMatrixWorld();
    const box = new Box3(), nodes = link ? [this.nodes.get(link)!] : this.nodes.values();
    for (const node of nodes) for (const mesh of node.meshes) box.union(meshBox(mesh));
    if (box.isEmpty() && link) box.setFromCenterAndSize(new Vector3().setFromMatrixPosition(this.nodes.get(link)!.group.matrixWorld), new Vector3(0.05, 0.05, 0.05));
    return box;
  }

  /** Size of a link along its own axes. */
  ownSize(node: LinkNode): [number, number, number] {
    node.group.updateWorldMatrix(true, true);
    const back = node.group.matrixWorld.clone().invert(), box = new Box3();
    for (const mesh of node.meshes) box.union(localBox(mesh).clone().applyMatrix4(back.clone().multiply(mesh.matrixWorld)));
    // Part files may scale the link itself, for example from millimetres.
    const size = box.getSize(new Vector3()).multiply(new Vector3().setFromMatrixScale(node.group.matrixWorld));
    return [size.x, size.y, size.z];
  }

  dispose(): void {
    for (const node of this.nodes.values()) for (const mesh of node.meshes) { disposeBoundsTree.call(mesh.geometry); mesh.geometry.dispose(); }
    this.shapes.dispose();
    this.root.removeFromParent();
  }
}

function localBox(mesh: Mesh): Box3 {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox!;
}
export const meshBox = (mesh: Mesh): Box3 => localBox(mesh).clone().applyMatrix4(mesh.matrixWorld);
