import {
  AxesHelper, BufferGeometry, Color, Float32BufferAttribute, Group, Line, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, SphereGeometry, Vector3,
  type Material, type Object3D,
} from "three";
import type { Joint } from "../formats/model";
import type { LinkNode, RobotScene } from "./robot";

const ARC_STEPS = 64;

/** A tint laid over a link's own surfaces, so its real colours stay visible underneath. */
export class Tint {
  private skins: Mesh[] = [];
  private readonly material: MeshBasicMaterial;
  constructor(opacity: number) {
    this.material = new MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  color(value: string): void { this.material.color.set(value); }
  clip(planes: Material["clippingPlanes"]): void { this.material.clippingPlanes = planes; }
  put(node: LinkNode | null): void {
    this.skins.forEach(s => s.removeFromParent());
    this.skins = (node?.meshes ?? []).map(mesh => {
      const skin = new Mesh(mesh.geometry, this.material);
      skin.raycast = () => undefined;
      skin.renderOrder = 2;
      mesh.add(skin);
      return skin;
    });
  }
}

const seenThrough = (color: string, opacity = 1) => new LineBasicMaterial({ color, depthTest: false, transparent: true, opacity });

/** The axis of a joint, and for a turning joint the range it may cover. */
export class JointMark {
  readonly group = new Group();
  private readonly material = seenThrough("#ffffff", 0.95);
  private readonly faint = seenThrough("#ffffff", 0.4);
  constructor() { this.group.renderOrder = 5; }
  color(value: string): void { this.material.color.set(value); this.faint.color.set(value); }

  show(robot: RobotScene | null, joint: Joint | null, size: number): void {
    this.group.clear();
    this.group.removeFromParent();
    const node = robot && joint ? robot.nodes.get(joint.child) : null;
    if (!node || !joint || joint.type === "fixed" || joint.type === "floating") return;
    const { axis, anchor } = joint;
    this.add([anchor.clone().addScaledVector(axis, -size), anchor.clone().addScaledVector(axis, size)], this.material);
    if (joint.type !== "prismatic") this.arc(joint, size * 0.6, robot!.values.get(joint.name) ?? 0);
    node.group.add(this.group);
  }

  /** Drawn in the child frame, which has already turned by the joint's value. */
  private arc(joint: Joint, radius: number, value: number): void {
    const out = Math.abs(joint.axis.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    out.addScaledVector(joint.axis, -out.dot(joint.axis)).normalize().multiplyScalar(radius);
    const from = (joint.limit?.lower ?? -Math.PI) - value, to = (joint.limit?.upper ?? Math.PI) - value;
    const at = (angle: number) => out.clone().applyAxisAngle(joint.axis, angle).add(joint.anchor);
    this.add(Array.from({ length: ARC_STEPS + 1 }, (_, i) => at(from + (to - from) * i / ARC_STEPS)), this.faint);
    this.add([joint.anchor, at(0)], this.material);
    if (joint.limit) for (const end of [from, to]) this.add([joint.anchor, at(end)], this.faint);
  }
  private add(points: Vector3[], material: LineBasicMaterial): void {
    const line = new Line(new BufferGeometry().setFromPoints(points), material);
    line.renderOrder = 5;
    this.group.add(line);
  }
}

/** Red, green and blue axes on every link. */
export class FrameMarks {
  private axes: AxesHelper[] = [];
  show(robot: RobotScene | null, size: number): void {
    this.axes.forEach(a => { a.removeFromParent(); a.dispose(); });
    this.axes = [...(robot?.nodes.values() ?? [])].map(node => {
      const axes = new AxesHelper(size);
      const material = axes.material as LineBasicMaterial;
      material.depthTest = false; material.transparent = true;
      axes.renderOrder = 4;
      node.group.add(axes);
      return axes;
    });
  }
}

/** A ball where the whole model balances, and a smaller one for each link's own mass. */
export class MassMarks {
  readonly group = new Group();
  private readonly ball = new SphereGeometry(1, 20, 14);
  private readonly whole = new MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.95 });
  private readonly each = new MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.45 });
  color(value: string): void { this.whole.color.set(value); this.each.color = new Color(value); }

  update(robot: RobotScene, size: number): void {
    this.group.clear();
    const centre = centreOfMass(robot);
    if (!centre) return;
    for (const { at, mass } of massesOf(robot)) this.add(at, size * 0.55 * Math.cbrt(mass / centre.mass), this.each);
    this.add(centre.at, size * 0.5, this.whole);
    const drop = new LineSegments(new BufferGeometry().setAttribute("position", new Float32BufferAttribute([...centre.at, centre.at.x, centre.at.y, robot.box().min.z], 3)), seenThrough(`#${this.whole.color.getHexString()}`, 0.7));
    drop.renderOrder = 5;
    this.group.add(drop);
  }
  private add(at: Vector3, radius: number, material: MeshBasicMaterial): void {
    const ball = new Mesh(this.ball, material);
    ball.position.copy(at); ball.scale.setScalar(radius); ball.renderOrder = 5;
    this.group.add(ball);
  }
}

function massesOf(robot: RobotScene): { at: Vector3; mass: number }[] {
  robot.root.updateMatrixWorld();
  return [...robot.nodes.values()].flatMap(({ link, group }) =>
    link.inertial && link.inertial.mass > 0 ? [{ at: new Vector3().setFromMatrixPosition(link.inertial.origin).applyMatrix4(group.matrixWorld), mass: link.inertial.mass }] : []);
}
export function centreOfMass(robot: RobotScene): { at: Vector3; mass: number } | null {
  const all = massesOf(robot), mass = all.reduce((sum, m) => sum + m.mass, 0);
  if (!mass) return null;
  return { mass, at: all.reduce((sum, m) => sum.addScaledVector(m.at, m.mass / mass), new Vector3()) };
}

const cage = new MeshBasicMaterial({ color: "#1f9d8a", transparent: true, opacity: 0.28, depthWrite: false });
const cageLines = new MeshBasicMaterial({ color: "#1f9d8a", wireframe: true, transparent: true, opacity: 0.35 });
export function asCollision(object: Object3D): void {
  const meshes: Mesh[] = [];
  object.traverse(o => { if (o instanceof Mesh) meshes.push(o); });
  for (const mesh of meshes) {
    mesh.material = cage;
    mesh.raycast = () => undefined;
    const lines = new Mesh(mesh.geometry, cageLines);
    lines.raycast = () => undefined;
    mesh.add(lines);
  }
}
