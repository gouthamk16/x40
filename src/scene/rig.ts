import { type Box3, MathUtils, PerspectiveCamera, Vector2, Vector3 } from "three";

const FOV = 32;
/** Per second: how fast the view catches up while it is being dragged. A camera sees hands 30 times a
 *  second at most, so their steps need more smoothing than a mouse. */
export const FOLLOW = { mouse: 34, hands: 17 };
const TRAVEL = 8;           // per second: how fast it glides to a place it was sent to
const MARGIN = 1.02;        // room left around the box; a model rarely fills its corners
const MAX_SPIN = 4;         // radians per second after letting go
const SPIN_FADE = 4.5;      // per second
const TOP = Math.PI / 2 - 0.02;
const { clamp, degToRad } = MathUtils;

interface Placement { yaw: number; pitch: number; distance: number; target: Vector3; shiftX: number; shiftY: number }
const blank = (): Placement => ({ yaw: degToRad(-52), pitch: degToRad(20), distance: 3, target: new Vector3(), shiftX: 0, shiftY: 0 });

export type ViewName = "front" | "back" | "left" | "right" | "top" | "bottom" | "corner";
/** x is forward and z is up in robot files, so "front" looks back along x. */
const VIEWS: Record<ViewName, [number, number]> = {
  front: [0, 0], back: [180, 0], left: [90, 0], right: [-90, 0], top: [-90, 89], bottom: [-90, -89], corner: [-52, 20],
};

/** A camera that turns about a point with z always up, so the ground never tilts. */
export class OrbitRig {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.01, 100);
  private want = blank();
  private now = blank();
  private spin = new Vector2();
  private settle = TRAVEL;
  /** What is dragging the view. */
  held: keyof typeof FOLLOW = "mouse";
  private width = 1;
  private height = 1;
  /** Radius of what is being looked at. Limits zoom and sets the clipping range. */
  reach = 1;

  constructor() { this.camera.up.set(0, 0, 1); }

  get unitsPerPixel(): number { return 2 * this.want.distance * Math.tan(degToRad(FOV / 2)) / this.height; }

  /** Zoomed in on a detail, rather than looking at the whole model. */
  get isClose(): boolean { return this.want.distance < this.reach * 2; }

  /** Pixels covered by panels on each side. The view centres on what is left. */
  resize(width: number, height: number, cover: { left: number; right: number; top: number; bottom: number }): void {
    this.width = width; this.height = height;
    this.want.shiftX = (cover.right - cover.left) / 2;
    this.want.shiftY = (cover.bottom - cover.top) / 2;
  }

  turn(yaw: number, pitch: number): void {
    this.spin.set(0, 0);
    this.applyTurn(yaw, pitch);
  }
  private applyTurn(yaw: number, pitch: number): void {
    this.settle = FOLLOW[this.held];
    this.want.yaw -= yaw;
    this.want.pitch = clamp(this.want.pitch + pitch, -TOP, TOP);
  }
  /** Keeps turning a little after a flick. */
  fling(yaw: number, pitch: number): void { this.spin.set(yaw, pitch).clampLength(0, MAX_SPIN); }
  get spinning(): boolean { return this.spin.lengthSq() > 0; }
  stop(): void { this.spin.set(0, 0); }

  /** Moves the model by this many pixels. */
  pan(dx: number, dy: number): void {
    this.settle = FOLLOW[this.held];
    const { right, up } = this.axes(this.want), k = this.unitsPerPixel;
    this.want.target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
    const limit = this.reach * 6;
    this.want.target.clampLength(0, Math.max(limit, 1e-6));
  }

  /** Zooms while keeping what is under (x, y) in place. */
  zoom(factor: number, x = this.width / 2 - this.want.shiftX, y = this.height / 2 - this.want.shiftY): void {
    const before = this.want.distance;
    this.want.distance = clamp(before / factor, this.reach * 0.05, this.reach * 40);
    const real = before / this.want.distance;
    const dx = x - (this.width / 2 - this.want.shiftX), dy = y - (this.height / 2 - this.want.shiftY);
    this.pan(-dx * (real - 1), -dy * (real - 1));
  }

  /** Brings a box into view, as large as fits between the panels. */
  frame(box: Box3, snap = false): void {
    this.spin.set(0, 0);
    this.settle = TRAVEL;
    const { want } = this, { back, right, up } = this.axes(want), half = Math.tan(degToRad(FOV / 2));
    const across = half * Math.max(0.2, (this.width - 2 * Math.abs(want.shiftX)) / this.height), tall = half * Math.max(0.2, 1 - 2 * Math.abs(want.shiftY) / this.height - 0.08);
    box.getCenter(want.target);
    want.distance = 1e-6;
    for (let i = 0; i < 8; i++) {
      const corner = new Vector3(box[i & 1 ? "max" : "min"].x, box[i & 2 ? "max" : "min"].y, box[i & 4 ? "max" : "min"].z).sub(want.target);
      want.distance = Math.max(want.distance, corner.dot(back) + Math.max(Math.abs(corner.dot(right)) / across, Math.abs(corner.dot(up)) / tall) * MARGIN);
    }
    if (snap) this.now = { ...want, target: want.target.clone() };
  }
  /** Follows something that changed size or place, without losing the user's own zoom. */
  follow(shift: Vector3, scale: number): void {
    this.settle = TRAVEL;
    this.want.target.add(shift);
    this.want.distance *= scale;
  }

  look(name: ViewName): void {
    this.spin.set(0, 0);
    const [yaw, pitch] = VIEWS[name];
    const goal = degToRad(yaw), full = Math.PI * 2;
    this.want.yaw = goal + Math.round((this.want.yaw - goal) / full) * full;   // the short way round
    this.want.pitch = clamp(degToRad(pitch), -TOP, TOP);
  }

  private axes(p: Placement): { back: Vector3; right: Vector3; up: Vector3 } {
    const back = new Vector3(Math.cos(p.pitch) * Math.cos(p.yaw), Math.cos(p.pitch) * Math.sin(p.yaw), Math.sin(p.pitch));
    const right = new Vector3(-Math.sin(p.yaw), Math.cos(p.yaw), 0);
    return { back, right, up: back.clone().cross(right) };
  }

  /** Returns true while the view is still moving. */
  advance(dt: number): boolean {
    if (this.spinning) {
      this.applyTurn(this.spin.x * dt, this.spin.y * dt);
      this.spin.multiplyScalar(Math.exp(-SPIN_FADE * dt));
      if (this.spin.length() < 0.02) this.spin.set(0, 0);
    }
    const k = 1 - Math.exp(-this.settle * dt), { now, want } = this;
    const gap = Math.abs(want.yaw - now.yaw) + Math.abs(want.pitch - now.pitch) + Math.abs(Math.log(want.distance / now.distance))
      + want.target.distanceTo(now.target) / now.distance + (Math.abs(want.shiftX - now.shiftX) + Math.abs(want.shiftY - now.shiftY)) / 1000;
    if (gap < 1e-5) return false;
    now.yaw += (want.yaw - now.yaw) * k;
    now.pitch += (want.pitch - now.pitch) * k;
    now.distance *= Math.pow(want.distance / now.distance, k);
    now.target.lerp(want.target, k);
    now.shiftX += (want.shiftX - now.shiftX) * k;
    now.shiftY += (want.shiftY - now.shiftY) * k;
    this.place();
    return true;
  }

  place(): void {
    const { now, camera } = this, { back } = this.axes(now);
    camera.position.copy(now.target).addScaledVector(back, now.distance);
    camera.lookAt(now.target);
    camera.near = Math.max(now.distance / 500, now.distance - this.reach * 8);
    camera.far = now.distance + this.reach * 30;
    camera.aspect = this.width / this.height;
    camera.setViewOffset(this.width, this.height, now.shiftX, now.shiftY, this.width, this.height);
    camera.updateMatrixWorld();
  }
}
