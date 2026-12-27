import { Box3, Matrix3, Matrix4, Vector3 } from "three";
import { meshBox, type LinkNode, type RobotScene } from "./robot";

const SPREAD = 0.75;    // of the distance between a part and the one it is attached to
const CLEARANCE = 0.9;  // of the part's own radius, so touching parts come fully apart

interface Extent { centre: Vector3; radius: number }

/**
 * How far each link moves away from its parent, in the parent's frame. Because links are nested, an arm
 * opens out along its own chain and a flat assembly opens out from its middle.
 */
export function explodeOffsets(robot: RobotScene): Map<string, Vector3> {
  robot.root.updateMatrixWorld();
  const extents = new Map<LinkNode, Extent | null>(), out = new Map<string, Vector3>();
  for (const node of robot.nodes.values()) extents.set(node, extentOf(node));
  for (const node of robot.nodes.values()) {
    if (!node.parent) continue;
    const given = node.link.notes?.explode;
    if (given) { out.set(node.link.name, new Vector3(...given)); continue; }
    const own = extents.get(node), anchor = extents.get(node.parent);
    if (!own || !anchor || (!node.meshes.length && node.children.length < 2)) continue;
    out.set(node.link.name, toParent(separation(own, anchor), node.parent));
  }
  return out;
}

function separation(own: Extent, anchor: Extent): Vector3 {
  const away = own.centre.clone().sub(anchor.centre), distance = away.length();
  if (distance < own.radius * 0.02) return new Vector3(0, 0, own.radius * CLEARANCE);
  return away.multiplyScalar(SPREAD + own.radius * CLEARANCE / distance);
}
function toParent(world: Vector3, parent: LinkNode): Vector3 {
  return world.applyMatrix3(new Matrix3().setFromMatrix4(new Matrix4().copy(parent.group.matrixWorld).invert()));
}

/** A link's own shapes, or everything below it when it has none. */
function extentOf(node: LinkNode): Extent | null {
  const box = new Box3();
  const add = (n: LinkNode, deep: boolean) => { for (const m of n.meshes) box.union(meshBox(m)); if (deep) n.children.forEach(c => add(c, true)); };
  add(node, !node.meshes.length);
  return box.isEmpty() ? null : { centre: box.getCenter(new Vector3()), radius: box.getSize(new Vector3()).length() / 2 };
}
