import type { Pose, RobotModel } from "./model";
import { child, children, numberOr } from "./xml";

export interface SemanticInfo { robot: string; poses: Pose[]; groups: string[] }

/** SRDF names joint groups and saved poses for a robot. It holds no shapes of its own. */
export function parseSrdf(robot: Element): SemanticInfo {
  return {
    robot: robot.getAttribute("name") ?? "",
    groups: children(robot, "group").map(g => g.getAttribute("name") ?? "").filter(Boolean),
    poses: children(robot, "group_state").map(state => ({
      name: state.getAttribute("name") ?? "pose",
      group: state.getAttribute("group") ?? "",
      values: Object.fromEntries(children(state, "joint").map(j => [j.getAttribute("name") ?? "", numberOr(j.getAttribute("value")?.trim().split(/\s+/)[0], 0)])),
    })),
  };
}

export const isSrdf = (root: Element): boolean =>
  root.tagName === "robot" && !child(root, "link") && !!(child(root, "group") ?? child(root, "disable_collisions") ?? child(root, "group_state"));

/** Adds the poses whose joints exist in the robot. Returns how many fitted. */
export function applySrdf(model: RobotModel, info: SemanticInfo): number {
  const joints = new Set(model.joints.map(j => j.name));
  const fitting = info.poses
    .map(p => ({ ...p, values: Object.fromEntries(Object.entries(p.values).filter(([name]) => joints.has(name))) }))
    .filter(p => Object.keys(p.values).length);
  const known = new Set(model.poses.map(p => `${p.group}/${p.name}`));
  model.poses.push(...fitting.filter(p => !known.has(`${p.group}/${p.name}`)));
  return fitting.length;
}
