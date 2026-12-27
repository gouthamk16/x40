import { type Box3, Euler, MathUtils, Matrix4, PerspectiveCamera, Quaternion, Vector2, Vector3 } from "three";

const FOV = 32;
/** Per second: how fast the view catches up while it is being dragged. A camera sees hands 30 times a
 *  second at most, so their steps need more smoothing than a mouse. */
const FOLLOW = { mouse: 34, hands: 16 };
const TRAVEL = 8;           // per second: how fast it glides to a place it was sent to
const MARGIN = 1.02;        // room left around the box; a model rarely fills its corners
const MAX_SPIN = 12.6;      // radians per second after letting go
const SPIN_FADE = 2.6;      // per second
const SPIN_END = 0.013;     // radians per second
const TOP = Math.PI / 2 - 0.02;
const { clamp, degToRad } = MathUtils;

interface Placement {
  yaw: number; pitch: number; distance: number; target: Vector3; shiftX: number; shiftY: number;
  /** Pixels the hands have moved the model across the screen, to the right and down. */
  slideX: number; slideY: number;
  /** Turned away from upright, as only hands do. Applied after yaw and pitch. */
  tilt: Quaternion;
}
const blank = (): Placement => ({ yaw: degToRad(-52), pitch: degToRad(20), distance: 3, target: new Vector3(), shiftX: 0, shiftY: 0, slideX: 0, slideY: 0, tilt: new Quaternion() });

export type ViewName = "front" | "back" | "left" | "right" | "top" | "bottom" | "corner";
/** x is forward and z is up in robot files, so "front" looks back along x. */
const VIEWS: Record<ViewName, [number, number]> = {
  front: [0, 0], back: [180, 0], left: [90, 0], right: [-90, 0], top: [-90, 89], bottom: [-90, -89], corner: [-52, 20],
};

/** Camera axes in the world: right, up, and back towards the eye. */
function orientation({ yaw, pitch, tilt }: Placement): Quaternion {
  const back = new Vector3(Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch)), right = new Vector3(-Math.sin(yaw), Math.cos(yaw), 0);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, back.clone().cross(right), back)).multiply(tilt);
}
const isLevel = ({ tilt }: Placement) => Math.abs(tilt.w) > 1 - 1e-9;
/** The same angle, the short way round. */
const nearest = (angle: number) => angle - Math.round(angle / (Math.PI * 2)) * Math.PI * 2;

/** A camera that turns about a point. The mouse and the keys keep z up, so the ground stays level. Hands
 *  turn the model freely, as if they held it. */
export class OrbitRig {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.01, 100);
  private want = blank();
  private now = blank();
  private spin = new Vector2();
  private settle = TRAVEL;
  private width = 1;
  private height = 1;
  /** Radius of what is being looked at. Limits zoom and sets the clipping range. */
  reach = 1;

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
    this.settle = FOLLOW.mouse;
    this.level();
    this.want.yaw -= yaw;
    this.want.pitch = clamp(this.want.pitch + pitch, -TOP, TOP);
  }
  /** Turns the model as if it were held, about the screen's own axes. Right is `x`, down is `y`. */
  roll(x: number, y: number, z = 0): void {
    this.spin.set(0, 0);
    this.applyRoll(x, y, z);
  }
  private applyRoll(x: number, y: number, z = 0): void {
    this.settle = FOLLOW.hands;
    // The camera goes the other way round, which looks the same as the model turning.
    this.want.tilt.multiply(new Quaternion().setFromEuler(new Euler(y, x, z)).invert()).normalize();
  }
  /** Eases back to upright, from however the hands left it. */
  private level(): void {
    if (isLevel(this.now) && isLevel(this.want)) return;
    this.upright(this.now); this.upright(this.want);
    this.want.tilt.identity();
    this.want.yaw = this.now.yaw + nearest(this.want.yaw - this.now.yaw);
  }
  /** Says the same placement again with as much of it as possible in yaw and pitch. */
  private upright(p: Placement): void {
    if (isLevel(p)) return;
    const whole = orientation(p), back = new Vector3(0, 0, 1).applyQuaternion(whole);
    p.yaw = Math.atan2(back.y, back.x);
    p.pitch = clamp(Math.asin(clamp(back.z, -1, 1)), -TOP, TOP);
    p.tilt.identity();
    p.tilt.copy(orientation(p).invert().multiply(whole));
  }
  /** Keeps turning after a flick. Speeds are in radians per second. */
  fling(x: number, y: number): void { this.spin.set(x, y).clampLength(0, MAX_SPIN); }
  get spinning(): boolean { return this.spin.lengthSq() > 0; }
  stop(): void { this.spin.set(0, 0); }

  /** Moves the model by this many pixels. */
  pan(dx: number, dy: number): void {
    this.settle = FOLLOW.mouse;
    const { right, up } = this.axes(this.want), k = this.unitsPerPixel;
    this.want.target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
    const limit = this.reach * 6;
    this.want.target.clampLength(0, Math.max(limit, 1e-6));
  }

  /** Moves the model across the screen as hands do. It keeps turning and growing about its own middle. */
  slide(dx: number, dy: number): void {
    this.settle = FOLLOW.hands;
    this.want.slideX = clamp(this.want.slideX + dx, -this.width / 2, this.width / 2);
    this.want.slideY = clamp(this.want.slideY + dy, -this.height / 2, this.height / 2);
  }
  /** Zooms about the model's own middle. */
  grow(factor: number): void { this.settle = FOLLOW.hands; this.scale(factor); }

  /** Zooms while keeping what is under (x, y) in place. */
  zoom(factor: number, x?: number, y?: number): void {
    const { shiftX, shiftY, slideX, slideY } = this.want, real = this.scale(factor);
    const dx = x === undefined ? 0 : x - (this.width / 2 - shiftX + slideX), dy = y === undefined ? 0 : y - (this.height / 2 - shiftY + slideY);
    this.pan(-dx * (real - 1), -dy * (real - 1));
  }
  /** Returns how much larger it really got, within the limits. */
  private scale(factor: number): number {
    const before = this.want.distance;
    this.want.distance = clamp(before / factor, this.reach * 0.05, this.reach * 40);
    return before / this.want.distance;
  }

  /** Brings a box into view, as large as fits between the panels. */
  frame(box: Box3, snap = false): void {
    this.spin.set(0, 0);
    this.settle = TRAVEL;
    const { want } = this, { back, right, up } = this.axes(want), half = Math.tan(degToRad(FOV / 2));
    const across = half * Math.max(0.2, (this.width - 2 * Math.abs(want.shiftX)) / this.height), tall = half * Math.max(0.2, 1 - 2 * Math.abs(want.shiftY) / this.height - 0.08);
    box.getCenter(want.target);
    want.slideX = want.slideY = 0;
    want.distance = 1e-6;
    for (let i = 0; i < 8; i++) {
      const corner = new Vector3(box[i & 1 ? "max" : "min"].x, box[i & 2 ? "max" : "min"].y, box[i & 4 ? "max" : "min"].z).sub(want.target);
      want.distance = Math.max(want.distance, corner.dot(back) + Math.max(Math.abs(corner.dot(right)) / across, Math.abs(corner.dot(up)) / tall) * MARGIN);
    }
    if (snap) this.now = { ...want, target: want.target.clone(), tilt: want.tilt.clone() };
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
    this.level();
    this.want.yaw = goal + Math.round((this.want.yaw - goal) / full) * full;   // the short way round
    this.want.pitch = clamp(degToRad(pitch), -TOP, TOP);
  }

  private axes(p: Placement): { back: Vector3; right: Vector3; up: Vector3 } {
    const [right, up, back] = [new Vector3(), new Vector3(), new Vector3()];
    new Matrix4().makeRotationFromQuaternion(orientation(p)).extractBasis(right, up, back);
    return { back, right, up };
  }

  /** Returns true while the view is still moving. */
  advance(dt: number): boolean {
    if (this.spinning) {
      this.applyRoll(this.spin.x * dt, this.spin.y * dt);
      this.spin.multiplyScalar(Math.exp(-SPIN_FADE * dt));
      if (this.spin.length() < SPIN_END) this.spin.set(0, 0);
    }
    const k = 1 - Math.exp(-this.settle * dt), { now, want } = this;
    const gap = now.tilt.angleTo(want.tilt) + Math.abs(want.yaw - now.yaw) + Math.abs(want.pitch - now.pitch) + Math.abs(Math.log(want.distance / now.distance))
      + want.target.distanceTo(now.target) / now.distance + (Math.abs(want.shiftX - now.shiftX) + Math.abs(want.shiftY - now.shiftY) + Math.abs(want.slideX - now.slideX) + Math.abs(want.slideY - now.slideY)) / 1000;
    if (gap < 1e-5) return false;
    now.yaw += (want.yaw - now.yaw) * k;
    now.pitch += (want.pitch - now.pitch) * k;
    now.tilt.slerp(want.tilt, k);
    now.distance *= Math.pow(want.distance / now.distance, k);
    now.target.lerp(want.target, k);
    now.shiftX += (want.shiftX - now.shiftX) * k;
    now.shiftY += (want.shiftY - now.shiftY) * k;
    now.slideX += (want.slideX - now.slideX) * k;
    now.slideY += (want.slideY - now.slideY) * k;
    this.place();
    return true;
  }

  place(): void {
    const { now, camera } = this, { back } = this.axes(now);
    camera.position.copy(now.target).addScaledVector(back, now.distance);
    camera.quaternion.copy(orientation(now));
    camera.near = Math.max(now.distance / 500, now.distance - this.reach * 8);
    camera.far = now.distance + this.reach * 30;
    camera.aspect = this.width / this.height;
    camera.setViewOffset(this.width, this.height, now.shiftX - now.slideX, now.shiftY - now.slideY, this.width, this.height);
    camera.updateMatrixWorld();
  }
}
