import { Matrix4, Vector3 } from "three";
import { Defaults, type Attributes } from "./mjcf-defaults";
import { fromEnds, placeOf, type Angles } from "./mjcf-frames";
import { emptyModel, ModelError, type Geometry, type Inertial, type Joint, type Link, type Rgba, type RobotModel, type Shape, type Triple } from "./model";
import type { Locate } from "./urdf";
import { child, children, numberOr, numbers, rgba, triple, unitAxis } from "./xml";

const RAD = Math.PI / 180;
const COLLISION_GROUP = 3;   // MuJoCo's viewer hides groups 3 and up, so models put collision shapes there
const DEFAULT_COLOR: Rgba = [0.5, 0.5, 0.5, 1];

interface MeshAsset { path: string; scale: Triple }

/** Expects <include> elements to be expanded already. */
export function parseMjcf(root: Element, locate: Locate): RobotModel {
  if (root.tagName !== "mujoco") throw new ModelError("This file has no <mujoco> element, so it is not a MuJoCo model.");
  const model = emptyModel(root.getAttribute("model") || "MuJoCo model", "MuJoCo");
  new MjcfReader(root, model, locate).run();
  if (!model.links.some(l => l.visuals.length || l.collisions.length)) throw new ModelError("This MuJoCo file has no shapes to show.");
  return model;
}

class MjcfReader {
  private compiler: Attributes = {};
  private defaults: Defaults;
  private angles: Angles;
  private meshes = new Map<string, MeshAsset>();
  private colors = new Map<string, Rgba>();
  /** Joints in the order MuJoCo stores their values, with how many numbers each takes. */
  private order: { name: string; width: number }[] = [];

  /** Shapes that never collide, so they are only there to be seen. */
  private untouchable = new Set<Geometry>();

  constructor(private root: Element, private model: RobotModel, private locate: Locate) {
    for (const c of children(root, "compiler")) for (const a of c.attributes) this.compiler[a.name] = a.value;
    this.defaults = new Defaults(root);
    this.angles = { scale: this.compiler.angle === "radian" ? 1 : RAD, sequence: this.compiler.eulerseq ?? "xyz" };
  }

  run(): void {
    for (const asset of children(this.root, "asset")) this.assets(asset);
    const world: Link = { name: "world", visuals: [], collisions: [], inertial: null };
    this.model.links.push(world);
    for (const body of children(this.root, "worldbody")) this.contents(body, world, new Matrix4(), "main");
    this.model.links.forEach(l => this.separate(l));
    this.couplings();
    this.keyframes();
  }

  /** Where a body has shapes made only for looks, its touching shapes are collision stand-ins. */
  private separate(link: Link): void {
    if (!link.visuals.some(g => this.untouchable.has(g))) return;
    link.collisions.push(...link.visuals.filter(g => !this.untouchable.has(g)));
    link.visuals = link.visuals.filter(g => this.untouchable.has(g));
  }

  private assets(el: Element): void {
    for (const m of children(el, "material")) {
      const a = this.defaults.resolve(m, "main"), color = rgba(a.rgba);
      if (a.name && color) this.colors.set(a.name, color);
    }
    for (const m of children(el, "mesh")) {
      const a = this.defaults.resolve(m, "main");
      if (!a.file) continue;
      const name = a.name || a.file.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
      const folder = this.compiler.meshdir ?? this.compiler.assetdir ?? "";
      const path = this.locate(folder ? `${folder.replace(/\/$/, "")}/${a.file}` : a.file);
      if (path) this.meshes.set(name, { path, scale: triple(a.scale, [1, 1, 1]) });
      else this.model.issues.push({ level: "error", text: `Mesh not found: ${a.file}` });
    }
  }

  /** Everything inside a body. <frame> only shifts what it holds, so it is folded in. */
  private contents(el: Element, link: Link, at: Matrix4, inherited: string): void {
    for (const c of children(el)) {
      if (c.tagName === "geom") this.geom(c, link, at, inherited);
      else if (c.tagName === "inertial") link.inertial = this.inertial(c, at);
      else if (c.tagName === "body") this.body(c, link, at, c.getAttribute("childclass") || inherited);
      else if (c.tagName === "frame") {
        const inside = at.clone().multiply(placeOf(this.defaults.resolve(c, inherited), this.angles));
        this.contents(c, link, inside, c.getAttribute("childclass") || inherited);
      } else if (c.tagName === "replicate" || c.tagName === "attach") {
        this.model.issues.push({ level: "warning", text: `<${c.tagName}> is not supported, so some shapes may be missing.` });
      }
    }
  }

  private body(el: Element, parent: Link, at: Matrix4, inherited: string): void {
    const name = el.getAttribute("name") || `body ${this.model.links.length}`;
    const link: Link = { name, visuals: [], collisions: [], inertial: null };
    let origin = at.clone().multiply(placeOf(this.defaults.resolve(el, inherited), this.angles));
    const joints = children(el).filter(c => c.tagName === "joint" || c.tagName === "freejoint");
    let from = parent.name;
    joints.forEach((j, i) => {
      // A body with several joints becomes a chain, with an empty link between each pair.
      const last = i === joints.length - 1;
      const to = last ? name : `${name} axis ${i + 1}`;
      if (!last) this.model.links.push({ name: to, visuals: [], collisions: [], inertial: null });
      this.model.joints.push(this.joint(j, from, to, origin, inherited));
      from = to;
      origin = new Matrix4();
    });
    if (!joints.length) this.model.joints.push({ ...blankJoint(`${name} mount`), parent: from, child: name, origin });
    this.model.links.push(link);
    this.contents(el, link, new Matrix4(), inherited);
  }

  private joint(el: Element, parent: string, to: string, origin: Matrix4, inherited: string): Joint {
    const a = this.defaults.resolve(el, inherited);
    const kind = el.tagName === "freejoint" ? "free" : a.type ?? "hinge";
    const joint = { ...blankJoint(a.name || `${to} joint`), parent, child: to, origin, anchor: new Vector3(...triple(a.pos)), axis: unitAxis(triple(a.axis, [0, 0, 1]), [0, 0, 1]) };
    this.order.push({ name: joint.name, width: kind === "free" ? 7 : kind === "ball" ? 4 : 1 });
    if (kind === "free") return { ...joint, type: "floating" };
    if (kind === "ball") return { ...joint, type: "ball" };
    const scale = kind === "hinge" ? this.angles.scale : 1, range = numbers(a.range);
    const limited = a.limited === "true" || (a.limited !== "false" && this.compiler.autolimits !== "false" && range.length === 2);
    joint.limit = limited && range.length === 2 ? { lower: range[0]! * scale, upper: range[1]! * scale } : null;
    joint.type = kind === "slide" ? "prismatic" : joint.limit ? "revolute" : "continuous";
    return joint;
  }

  private geom(el: Element, link: Link, at: Matrix4, inherited: string): void {
    const a = this.defaults.resolve(el, inherited);
    const ends = a.fromto ? fromEnds(a.fromto) : null;
    const shape = this.shape(a, ends?.length);
    if (!shape) return;
    const origin = at.clone().multiply(ends?.origin ?? placeOf(a, this.angles));
    const color = rgba(a.rgba) ?? this.colors.get(a.material ?? "") ?? DEFAULT_COLOR;
    const list = numberOr(a.group, 0) >= COLLISION_GROUP ? link.collisions : link.visuals;
    const geometry: Geometry = { name: a.name || a.mesh || `${link.name} ${list.length + 1}`, shape, origin, color };
    if (a.contype === "0" && a.conaffinity === "0") this.untouchable.add(geometry);
    list.push(geometry);
  }

  private shape(a: Attributes, length?: number): Shape | null {
    const [x = 0, y = 0, z = 0] = numbers(a.size);
    const type = a.mesh ? "mesh" : a.type ?? "sphere";
    switch (type) {
      case "mesh": { const mesh = this.meshes.get(a.mesh ?? ""); return mesh ? { kind: "mesh", ...mesh } : null; }
      case "sphere": return { kind: "sphere", radius: x };
      case "capsule": case "cylinder": return { kind: type, radius: x, length: length ?? y * 2 };
      case "box": return { kind: "box", size: [x * 2, y * 2, (length ?? z * 2)] };
      case "ellipsoid": return { kind: "ellipsoid", radii: [x, y, z] };
      case "plane": return null;   // the floor is drawn by the viewer
      default:
        this.model.issues.push({ level: "warning", text: `Shapes of type "${type}" are not shown.` });
        return null;
    }
  }

  private inertial(el: Element, at: Matrix4): Inertial {
    const a = this.defaults.resolve(el, "main"), full = numbers(a.fullinertia), [ixx = 0, iyy = 0, izz = 0] = numbers(a.diaginertia);
    return {
      mass: numberOr(a.mass, 0), origin: at.clone().multiply(placeOf(a, this.angles)),
      inertia: full.length === 6
        ? { ixx: full[0]!, iyy: full[1]!, izz: full[2]!, ixy: full[3]!, ixz: full[4]!, iyz: full[5]! }
        : { ixx, iyy, izz, ixy: 0, ixz: 0, iyz: 0 },
    };
  }

  private couplings(): void {
    for (const group of children(this.root, "equality")) for (const el of children(group, "joint")) {
      const follower = this.model.joints.find(j => j.name === el.getAttribute("joint1")), leader = el.getAttribute("joint2");
      const [offset = 0, multiplier = 1] = numbers(el.getAttribute("polycoef"));
      if (follower && leader) follower.mimic = { joint: leader, multiplier, offset };
    }
  }

  private keyframes(): void {
    const keys = children(child(this.root, "keyframe"), "key").filter(k => k.getAttribute("qpos"));
    keys.forEach((key, i) => {
      const qpos = numbers(key.getAttribute("qpos")), values: Record<string, number> = {};
      let at = 0;
      for (const { name, width } of this.order) { if (width === 1 && at < qpos.length) values[name] = qpos[at]!; at += width; }
      this.model.poses.push({ name: key.getAttribute("name") || `Keyframe ${i + 1}`, group: "", values });
    });
  }
}

const blankJoint = (name: string): Joint => ({
  name, type: "fixed", parent: "", child: "", origin: new Matrix4(), anchor: new Vector3(), axis: new Vector3(0, 0, 1),
  limit: null, effort: null, velocity: null, mimic: null,
});
