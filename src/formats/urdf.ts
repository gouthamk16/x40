import { Vector3 } from "three";
import { emptyModel, ModelError, type Geometry, type Inertial, type Joint, type JointType, type Link, type Rgba, type RobotModel, type Shape } from "./model";
import { child, children, fromRpy, numberOr, rgba, transform, triple, unitAxis } from "./xml";

const JOINT_TYPES: JointType[] = ["fixed", "revolute", "continuous", "prismatic", "floating", "planar"];

/** `locate` turns a mesh reference into a path in the opened files, or null when the file is missing. */
export type Locate = (reference: string) => string | null;

export function parseUrdf(robot: Element, locate: Locate): RobotModel {
  if (robot.tagName !== "robot") throw new ModelError("This file has no <robot> element, so it is not a URDF.");
  const model = emptyModel(robot.getAttribute("name") || "Robot", "URDF");
  const palette = new Map<string, Rgba>();
  for (const m of children(robot, "material")) {
    const color = rgba(child(m, "color")?.getAttribute("rgba"));
    if (color) palette.set(m.getAttribute("name") ?? "", color);
  }
  const read = new UrdfReader(model, palette, locate);
  model.links = children(robot, "link").map(el => read.link(el));
  model.joints = children(robot, "joint").map(el => read.joint(el));
  if (!model.links.length) throw new ModelError("This URDF has no links, so there is nothing to show.");
  return model;
}

const originOf = (el: Element | null) => {
  const origin = child(el, "origin");
  return transform(triple(origin?.getAttribute("xyz")), fromRpy(triple(origin?.getAttribute("rpy"))));
};

class UrdfReader {
  constructor(private model: RobotModel, private palette: Map<string, Rgba>, private locate: Locate) {}

  link(el: Element): Link {
    const name = el.getAttribute("name") ?? "link";
    return {
      name,
      visuals: children(el, "visual").flatMap((v, i) => this.geometry(v, name, i)),
      collisions: children(el, "collision").flatMap((c, i) => this.geometry(c, name, i)),
      inertial: this.inertial(child(el, "inertial")),
    };
  }

  private geometry(el: Element, link: string, index: number): Geometry[] {
    const shape = this.shape(child(el, "geometry")?.firstElementChild ?? null, link);
    if (!shape) return [];
    const material = child(el, "material");
    const color = rgba(child(material, "color")?.getAttribute("rgba")) ?? this.palette.get(material?.getAttribute("name") ?? "") ?? null;
    return [{ name: el.getAttribute("name") || `${link} ${index + 1}`, shape, origin: originOf(el), color }];
  }

  private shape(el: Element | null, link: string): Shape | null {
    const n = (key: string) => numberOr(el?.getAttribute(key), 0);
    switch (el?.tagName) {
      case "box": return { kind: "box", size: triple(el.getAttribute("size")) };
      case "sphere": return { kind: "sphere", radius: n("radius") };
      case "cylinder": case "capsule": return { kind: el.tagName, radius: n("radius"), length: n("length") };
      case "mesh": return this.mesh(el);
      default:
        this.model.issues.push({ level: "warning", text: `${link} has a shape this viewer does not know${el ? ` (${el.tagName})` : ""}.` });
        return null;
    }
  }

  private mesh(el: Element): Shape | null {
    const reference = el.getAttribute("filename") ?? "";
    const path = this.locate(reference);
    if (path) return { kind: "mesh", path, scale: triple(el.getAttribute("scale"), [1, 1, 1]) };
    this.model.issues.push({ level: "error", text: `Mesh not found: ${reference}` });
    return null;
  }

  private inertial(el: Element | null): Inertial | null {
    if (!el) return null;
    const i = child(el, "inertia");
    const n = (key: string) => numberOr(i?.getAttribute(key), 0);
    return {
      mass: numberOr(child(el, "mass")?.getAttribute("value"), 0),
      origin: originOf(el),
      inertia: i && { ixx: n("ixx"), ixy: n("ixy"), ixz: n("ixz"), iyy: n("iyy"), iyz: n("iyz"), izz: n("izz") },
    };
  }

  joint(el: Element): Joint {
    const name = el.getAttribute("name") ?? "joint";
    const type = el.getAttribute("type") as JointType;
    const limit = child(el, "limit"), mimic = child(el, "mimic");
    if (!JOINT_TYPES.includes(type)) this.model.issues.push({ level: "warning", text: `Joint ${name} has the unknown type "${type}" and is shown as fixed.` });
    return {
      name,
      type: JOINT_TYPES.includes(type) ? type : "fixed",
      parent: child(el, "parent")?.getAttribute("link") ?? "",
      child: child(el, "child")?.getAttribute("link") ?? "",
      origin: originOf(el),
      anchor: new Vector3(),
      axis: unitAxis(triple(child(el, "axis")?.getAttribute("xyz"), [1, 0, 0]), [1, 0, 0]),
      limit: limit && type !== "continuous" ? { lower: numberOr(limit.getAttribute("lower"), 0), upper: numberOr(limit.getAttribute("upper"), 0) } : null,
      effort: numberOr(limit?.getAttribute("effort"), null),
      velocity: numberOr(limit?.getAttribute("velocity"), null),
      mimic: mimic && {
        joint: mimic.getAttribute("joint") ?? "",
        multiplier: numberOr(mimic.getAttribute("multiplier"), 1),
        offset: numberOr(mimic.getAttribute("offset"), 0),
      },
    };
  }
}
