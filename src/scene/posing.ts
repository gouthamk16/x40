import { Vector2, Vector3, type Camera } from "three";
import type { Joint } from "../formats/model";
import type { RobotScene } from "./robot";

const STEPS = 3;
const NUDGE = 1e-3;
const MAX_TURN = 0.35;   // radians, or metres, per step: stops a joint seen edge-on from leaping

export interface Screen { width: number; height: number }

/**
 * Drags the joint above a part so that the grabbed point follows the pointer.
 *
 * It measures how the point moves on screen when the joint moves a little and steps towards the
 * pointer. That works the same for turning and sliding joints and from any viewing angle.
 */
export class JointDrag {
  private readonly local: Vector3;
  private constructor(private robot: RobotScene, readonly joint: Joint, private link: string, point: Vector3) {
    this.local = robot.nodes.get(link)!.group.worldToLocal(point.clone());
  }

  static start(robot: RobotScene, link: string, point: Vector3): JointDrag | null {
    const joint = robot.driver(link);
    return joint && new JointDrag(robot, joint, link, point);
  }

  to(x: number, y: number, camera: Camera, screen: Screen): void {
    const goal = new Vector2(x, y), { name } = this.joint;
    for (let i = 0; i < STEPS; i++) {
      const q = this.robot.values.get(name) ?? 0, here = this.project(camera, screen);
      const side = this.joint.limit && q + NUDGE > this.joint.limit.upper ? -NUDGE : NUDGE;
      this.robot.setJoint(name, q + side);
      const slope = this.project(camera, screen).sub(here).divideScalar(side);
      const softened = slope.lengthSq() + Math.pow(screen.height * 0.04, 2);
      const step = goal.clone().sub(here).dot(slope) / softened;
      this.robot.setJoint(name, q + Math.min(MAX_TURN, Math.max(-MAX_TURN, step)));
    }
  }

  private project(camera: Camera, { width, height }: Screen): Vector2 {
    const { group } = this.robot.nodes.get(this.link)!;
    group.updateWorldMatrix(true, false);
    const p = group.localToWorld(this.local.clone()).project(camera);
    return new Vector2((p.x + 1) / 2 * width, (1 - p.y) / 2 * height);
  }
}
