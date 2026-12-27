import { Matrix4, Vector3 } from "three";
import { isMovable, type Issue, type Joint, type RobotModel } from "./model";

/** Makes the links form one tree, and lists what is wrong with the file. */
export function finish(model: RobotModel): RobotModel {
  dropBrokenJoints(model);
  model.issues.push(...inspect(model));
  joinRoots(model);
  showCollisionsIfNothingElse(model);
  return model;
}

function dropBrokenJoints(model: RobotModel): void {
  const links = new Set(model.links.map(l => l.name)), held = new Set<string>();
  const parents = new Map<string, string>();
  model.joints = model.joints.filter(j => {
    const missing = [j.parent, j.child].find(n => !links.has(n));
    if (missing !== undefined) return complain(model, `Joint ${j.name} refers to a link that is not there: ${missing || "(empty)"}.`);
    if (held.has(j.child)) return complain(model, `Joint ${j.name} closes a loop through ${j.child}. The loop is shown open.`, "warning");
    for (let at: string | undefined = j.parent; at !== undefined; at = parents.get(at))
      if (at === j.child) return complain(model, `Joint ${j.name} makes a link its own parent and is ignored.`);
    held.add(j.child);
    parents.set(j.child, j.parent);
    return true;
  });
}
function complain(model: RobotModel, text: string, level: Issue["level"] = "error"): false {
  model.issues.push({ level, text });
  return false;
}

function inspect(model: RobotModel): Issue[] {
  const out: Issue[] = [], warn = (text: string) => out.push({ level: "warning", text });
  if (model.joints.some(isMovable) || model.format === "URDF") {
    const names = model.links.map(l => l.name);
    for (const n of new Set(names.filter((n, i) => names.indexOf(n) !== i))) out.push({ level: "error", text: `Two links are both called ${n}.` });
    for (const j of model.joints) checkJoint(j, warn);
    const moved = new Set(model.joints.filter(isMovable).map(j => j.child));
    for (const l of model.links) {
      if (moved.has(l.name) && l.visuals.length && !l.inertial) warn(`${l.name} moves but has no mass. Physics simulators may reject it.`);
      if (l.visuals.length && l.inertial && l.inertial.mass <= 0) warn(`${l.name} has a mass of ${l.inertial.mass} kg.`);
      const i = l.inertial?.inertia;
      if (i && (i.ixx > i.iyy + i.izz + 1e-9 || i.iyy > i.ixx + i.izz + 1e-9 || i.izz > i.ixx + i.iyy + 1e-9)) warn(`${l.name} has an inertia no real object can have.`);
    }
  }
  return out;
}
function checkJoint(j: Joint, warn: (text: string) => void): void {
  if ((j.type === "revolute" || j.type === "prismatic") && (!j.limit || j.limit.lower >= j.limit.upper)) warn(`Joint ${j.name} has no usable range.`);
}

function joinRoots(model: RobotModel): void {
  const held = new Set(model.joints.map(j => j.child));
  const roots = model.links.filter(l => !held.has(l.name));
  if (roots.length === 1 && !model.rootFrames) return;
  if (roots.length > 1 && !model.rootFrames) model.issues.push({ level: "warning", text: `${roots.length} links are not joined to each other: ${roots.slice(0, 4).map(r => r.name).join(", ")}${roots.length > 4 ? "…" : ""}.` });
  let name = model.name;
  while (model.links.some(l => l.name === name)) name += " (root)";
  model.links.unshift({ name, visuals: [], collisions: [], inertial: null });
  model.joints.unshift(...roots.map((r): Joint => ({
    name: `${r.name} mount`, type: "fixed", parent: name, child: r.name, origin: model.rootFrames?.get(r.name) ?? new Matrix4(),
    anchor: new Vector3(), axis: new Vector3(0, 0, 1), limit: null, effort: null, velocity: null, mimic: null,
  })));
}

function showCollisionsIfNothingElse(model: RobotModel): void {
  if (model.links.some(l => l.visuals.length)) return;
  for (const l of model.links) l.visuals = l.collisions;
  model.issues.push({ level: "warning", text: "The file only has collision shapes, so those are shown." });
}
