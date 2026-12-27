import { Mesh, Raycaster, Vector2, type Camera, type Plane, type Vector3 } from "three";
import { acceleratedRaycast } from "three-mesh-bvh";
import type { RobotScene } from "./robot";

export interface Hit { link: string; point: Vector3 }

/** Rings of samples around the pointer, so small parts are easy to hit. [radius in px, samples] */
const NEAR: [number, number][] = [[0, 1], [7, 8]];
const FAR: [number, number][] = [[0, 1], [9, 8], [18, 12], [28, 12]];

const { raycast } = Mesh.prototype;
// Meshes without a search tree fall back to the slow path inside.
Mesh.prototype.raycast = function (...args) { (this.geometry.boundsTree ? acceleratedRaycast : raycast).apply(this, args); };

export class Picker {
  private ray = new Raycaster();
  constructor(private camera: Camera, private planes: Plane[]) { this.ray.firstHitOnly = false; }

  /** `loose` widens the search, for hands. */
  pick(robot: RobotScene, x: number, y: number, screen: { width: number; height: number }, loose: boolean, usable: (link: string) => boolean): Hit | null {
    const targets = [...robot.nodes.values()].filter(n => usable(n.link.name)).flatMap(n => n.meshes);
    this.ray.firstHitOnly = !this.planes.length;
    for (const [radius, samples] of loose ? FAR : NEAR) {
      let best: { distance: number; hit: Hit } | null = null;
      for (let i = 0; i < samples; i++) {
        const a = i / samples * Math.PI * 2;
        const at = new Vector2((x + Math.cos(a) * radius) / screen.width * 2 - 1, 1 - (y + Math.sin(a) * radius) / screen.height * 2);
        this.ray.setFromCamera(at, this.camera);
        const found = this.ray.intersectObjects(targets, false).find(h => this.planes.every(p => p.distanceToPoint(h.point) >= 0));
        if (found && (!best || found.distance < best.distance)) best = { distance: found.distance, hit: { link: found.object.userData.link as string, point: found.point } };
      }
      if (best) return best.hit;
    }
    return null;
  }
}
