import { Matrix4, Quaternion, Vector3 } from "three";
import { emptyModel, ModelError, type Geometry, type Inertial, type Joint, type JointType, type RobotModel, type Shape } from "./model";
import type { Locate } from "./urdf";
import { child, children, fromRpy, numberOr, numbers, rgba, textOf, transform, triple, unitAxis } from "./xml";

const JOINT_TYPES: Record<string, JointType> = {
  fixed: "fixed", revolute: "revolute", continuous: "continuous", prismatic: "prismatic", ball: "ball",
  universal: "revolute", revolute2: "revolute", screw: "prismatic", gearbox: "fixed",
};
const NO_LIMIT = 1e6;   // Gazebo writes 1e16 for "no limit"
const RAD = Math.PI / 180;

export interface SdfSources { locate: Locate; include: (uri: string) => Promise<Element | null> }

export async function parseSdf(root: Element, sources: SdfSources): Promise<RobotModel> {
  if (root.tagName !== "sdf") throw new ModelError("This file has no <sdf> element, so it is not an SDF.");
  const scope = child(root, "world") ?? root;
  const first = child(scope, "model");
  const model = emptyModel(first?.getAttribute("name") || scope.getAttribute("name") || "Model", "SDF");
  const only = children(scope, "model").length === 1 && !child(scope, "include");
  for (const el of [...children(scope, "model"), ...children(scope, "include")]) {
    await new SdfModelReader(model, sources, only ? "" : null).read(el, new Matrix4());
  }
  if (!model.links.length) throw new ModelError("This SDF has no links, so there is nothing to show.");
  return model;
}

function poseOf(el: Element | null): Matrix4 {
  const n = numbers(el?.textContent);
  if (el?.getAttribute("rotation_format") === "quat_xyzw" && n.length >= 7)
    return transform([n[0]!, n[1]!, n[2]!], new Quaternion(n[3], n[4], n[5], n[6]).normalize());
  const k = el?.getAttribute("degrees") === "true" ? RAD : 1;
  return transform([n[0] ?? 0, n[1] ?? 0, n[2] ?? 0], fromRpy([(n[3] ?? 0) * k, (n[4] ?? 0) * k, (n[5] ?? 0) * k]));
}

/** Reads one <model>. Poses may point at each other by name, so frames are worked out on demand. */
class SdfModelReader {
  private named = new Map<string, Element>();
  private placed = new Map<string, Matrix4>();
  private prefix = "";
  constructor(private model: RobotModel, private sources: SdfSources, private scope: string | null) {}

  async read(el: Element, base: Matrix4): Promise<void> {
    const pose = poseOf(child(el, "pose"));
    if (el.tagName === "include") return this.include(el, base.clone().multiply(pose));
    this.prefix = this.scope ?? `${el.getAttribute("name") ?? "model"}::`;
    const here = base.clone().multiply(pose);
    for (const tag of ["link", "frame", "joint"]) for (const e of children(el, tag)) this.named.set(e.getAttribute("name") ?? "", e);
    for (const link of children(el, "link")) this.link(link, here);
    for (const joint of children(el, "joint")) this.joint(joint);
    for (const nested of [...children(el, "model"), ...children(el, "include")]) {
      const reader = new SdfModelReader(this.model, this.sources, null);
      await reader.read(nested, here);
    }
  }

  private async include(el: Element, at: Matrix4): Promise<void> {
    const uri = textOf(el, "uri") ?? "";
    const found = child(await this.sources.include(uri), "model");
    if (!found) { this.model.issues.push({ level: "error", text: `Included model not found: ${uri}` }); return; }
    const name = textOf(el, "name") ?? found.getAttribute("name") ?? "model";
    await new SdfModelReader(this.model, this.sources, `${name}::`).read(found, at);
  }

  /** Where a named link, frame or joint sits in the model's frame. */
  private frame(name: string, seen = new Set<string>()): Matrix4 {
    const known = this.placed.get(name);
    if (known) return known;
    const el = this.named.get(name);
    if (!el || seen.has(name)) return new Matrix4();
    seen.add(name);
    const pose = child(el, "pose");
    const attached = el.tagName === "frame" ? el.getAttribute("attached_to") : el.tagName === "joint" ? textOf(el, "child") : null;
    const against = pose?.getAttribute("relative_to") || attached;
    const matrix = (against && against !== "__model__" ? this.frame(against, seen).clone() : new Matrix4()).multiply(poseOf(pose));
    this.placed.set(name, matrix);
    return matrix;
  }

  private link(el: Element, base: Matrix4): void {
    const name = el.getAttribute("name") ?? "link";
    this.model.links.push({
      name: this.prefix + name,
      visuals: children(el, "visual").flatMap(v => this.geometry(v, name)),
      collisions: children(el, "collision").flatMap(c => this.geometry(c, name)),
      inertial: this.inertial(child(el, "inertial")),
    });
    this.model.rootFrames ??= new Map();
    this.model.rootFrames.set(this.prefix + name, base.clone().multiply(this.frame(name)));
  }

  private geometry(el: Element, link: string): Geometry[] {
    const shape = this.shape(child(el, "geometry")?.firstElementChild ?? null, link);
    if (!shape) return [];
    return [{ name: el.getAttribute("name") || link, shape, origin: poseOf(child(el, "pose")), color: rgba(textOf(child(el, "material"), "diffuse")) }];
  }

  private shape(el: Element | null, link: string): Shape | null {
    const n = (tag: string) => numberOr(textOf(el, tag), 0);
    switch (el?.tagName) {
      case "box": return { kind: "box", size: triple(textOf(el, "size")) };
      case "sphere": return { kind: "sphere", radius: n("radius") };
      case "ellipsoid": return { kind: "ellipsoid", radii: triple(textOf(el, "radii")) };
      case "cylinder": case "capsule": return { kind: el.tagName, radius: n("radius"), length: n("length") };
      case "plane": { const s = numbers(textOf(el, "size")); return { kind: "plane", size: [s[0] ?? 1, s[1] ?? 1] }; }
      case "mesh": return this.mesh(el);
      case "empty": return null;
      default:
        this.model.issues.push({ level: "warning", text: `${link} has a shape this viewer does not know${el ? ` (${el.tagName})` : ""}.` });
        return null;
    }
  }

  private mesh(el: Element): Shape | null {
    const uri = textOf(el, "uri") ?? "";
    const path = this.sources.locate(uri);
    if (path) return { kind: "mesh", path, scale: triple(textOf(el, "scale"), [1, 1, 1]) };
    this.model.issues.push({ level: "error", text: `Mesh not found: ${uri}` });
    return null;
  }

  private inertial(el: Element | null): Inertial | null {
    if (!el) return null;
    const i = child(el, "inertia");
    const n = (tag: string) => numberOr(textOf(i, tag), 0);
    return {
      mass: numberOr(textOf(el, "mass"), 1),
      origin: poseOf(child(el, "pose")),
      inertia: i && { ixx: n("ixx"), ixy: n("ixy"), ixz: n("ixz"), iyy: n("iyy"), iyz: n("iyz"), izz: n("izz") },
    };
  }

  private joint(el: Element): void {
    const name = el.getAttribute("name") ?? "joint", type = JOINT_TYPES[el.getAttribute("type") ?? ""] ?? "fixed";
    const parent = textOf(el, "parent") ?? "", kid = textOf(el, "child") ?? "";
    if (parent === "world" || !this.named.has(kid)) return;
    const toChild = this.frame(kid).clone().invert();
    const inChild = toChild.clone().multiply(this.frame(name));
    const axis = child(el, "axis"), xyz = child(axis, "xyz"), limit = child(axis, "limit");
    const expressed = xyz?.getAttribute("expressed_in");
    const turn = expressed ? toChild.clone().multiply(this.frame(expressed)) : inChild;
    const joint: Joint = {
      name: this.prefix + name, type,
      parent: this.prefix + parent, child: this.prefix + kid,
      origin: this.frame(parent).clone().invert().multiply(this.frame(kid)),
      anchor: new Vector3().setFromMatrixPosition(inChild),
      axis: unitAxis(triple(xyz?.textContent, [0, 0, 1]), [0, 0, 1]).transformDirection(turn),
      limit: this.limit(limit),
      effort: numberOr(textOf(limit, "effort"), null),
      velocity: numberOr(textOf(limit, "velocity"), null),
      mimic: null,
    };
    if (joint.type === "revolute" && !joint.limit) joint.type = "continuous";
    this.model.joints.push(joint);
  }

  private limit(el: Element | null): Joint["limit"] {
    const lower = numberOr(textOf(el, "lower"), -Infinity), upper = numberOr(textOf(el, "upper"), Infinity);
    return lower > -NO_LIMIT && upper < NO_LIMIT ? { lower, upper } : null;
  }
}
