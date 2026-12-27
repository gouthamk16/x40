import type { Point, RawHand } from "./detector";
import { OneEuro } from "./filter";

export interface Spot { x: number; y: number }
export type HandPose = "point" | "pinch" | "fist" | "palm";
export interface HandShape {
  /** Thumb tip to index tip in the picture, in palm sizes. */
  pinch: number;
  /** The same in space, to reject fingers that only overlap in the picture. */
  depthPinch: number;
  /** How far each finger is stretched, index first. Under 1 is curled. */
  reach: number[];
  /** Index tip to little finger tip, in palm sizes. In the picture or in space, whichever is wider. */
  spread: number;
}

// Measured on photos of real hands: fists curl the index finger to 0.63-0.81 of its base distance while
// pinches stay at 0.90 or more. Pinches bring thumb and index within 0.37 palms, other poses stay over 0.57.
export const PINCH_ON = 0.44, PINCH_OFF = 0.62;
const TIP_SHARE = 0.35;        // how much the fingertips steer the pointer, the knuckles do the rest
const CLOSING = 0.85;          // palms between the fingers where a pinch may be starting
const SNAP = 3;                // palms per second at which closing fingers hold the pointer still
const FLAT_REACH = 1.27;       // spread hands stretch every finger to 1.33 or more
const FLAT_SPREAD = 1.22;      // fanned fingers measure 1.38 or more, relaxed ones about 1.1
const POSE_SETTLE = 40;        // ms a pose must last before it counts

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const palmOf = (p: Point[]) => (gap(p[0]!, p[5]!) + gap(p[0]!, p[17]!) + gap(p[5]!, p[17]!)) / 3;
export const middle = (a: Spot, b: Spot): Spot => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Where a hand points. Mostly led by the knuckles, because the fingertips move when they pinch. */
export function aimOf(p: Spot[]): Spot {
  const knuckles = middle(p[5]!, p[9]!), tips = middle(p[4]!, p[8]!);
  return { x: knuckles.x + (tips.x - knuckles.x) * TIP_SHARE, y: knuckles.y + (tips.y - knuckles.y) * TIP_SHARE };
}

export function measure({ landmarks, world }: RawHand, cameraAspect: number): HandShape & { palm: number } {
  const flat = landmarks.map(p => ({ x: p.x * cameraAspect, y: p.y, z: 0 })), palm = palmOf(flat);
  return {
    palm,
    pinch: gap(flat[4]!, flat[8]!) / palm,
    depthPinch: gap(world[4]!, world[8]!) / palmOf(world),
    reach: [8, 12, 16, 20].map(tip => gap(world[tip]!, world[0]!) / gap(world[tip - 2]!, world[0]!)),
    spread: Math.max(gap(world[8]!, world[20]!) / palmOf(world), gap(flat[8]!, flat[20]!) / palm),
  };
}

export function poseOf(shape: HandShape, before: HandPose): HandPose {
  const [index = 1, ...rest] = shape.reach;
  if (Math.max(...rest) < 1 && index < (before === "fist" ? 0.95 : before === "pinch" ? 0.75 : 0.86)) return "fist";
  const held = before === "pinch";
  if (shape.pinch < (held ? PINCH_OFF : PINCH_ON) && shape.depthPinch < (held ? 1.1 : 0.9)) return "pinch";
  const flat = before === "palm" ? { reach: FLAT_REACH * 0.9, spread: FLAT_SPREAD * 0.8 } : { reach: FLAT_REACH, spread: FLAT_SPREAD };
  return Math.min(...shape.reach) > flat.reach && shape.pinch > 0.7 && shape.spread > flat.spread ? "palm" : "point";
}

/** One hand followed from frame to frame. Positions are in screen fractions. */
export class Hand {
  pose: HandPose = "point";
  /** Set once a pinch has done its job, so the hand must open before it can grab again. */
  spent = false;
  seen: number;
  shape!: HandShape & { palm: number };
  /** Where this hand points, held steady while the fingers close. */
  aim!: Spot;
  /** Knuckles. Steady while the fingers open and close, so drags are measured here. */
  knuckles!: Spot;
  points!: Spot[];
  /** The same points as seen by the camera, for drawing over its picture. */
  camera: Spot[] = [];
  speed = 0;
  private filters = Array.from({ length: 21 }, () => [new OneEuro(), new OneEuro()] as const);
  private closingSpeed = 0;
  private next: { pose: HandPose; since: number } | null = null;

  constructor(readonly id: number, time: number) { this.seen = time; }

  /** 0 with open fingers, 1 when pinched. */
  get closing(): number {
    return this.pose === "pinch" ? 1 : Math.min(1, Math.max(0, (CLOSING - this.shape.pinch) / (CLOSING - PINCH_ON)));
  }
  /** True while the fingers are changing shape, when the hand shifts by itself. */
  get changing(): boolean { return this.next !== null; }

  follow(screen: Spot[], shape: HandShape & { palm: number }, time: number): void {
    const first = !this.points, dt = Math.min(0.1, Math.max(0.005, (time - this.seen) / 1000));
    this.seen = time;
    this.closingSpeed += 0.6 * ((first ? 0 : (this.shape.pinch - shape.pinch) / dt) - this.closingSpeed);
    this.shape = shape;
    this.points = screen.map((p, i) => ({ x: this.filters[i]![0].next(p.x, dt), y: this.filters[i]![1].next(p.y, dt) }));
    const knuckles = middle(this.points[5]!, this.points[9]!);
    const moved = first ? { x: 0, y: 0 } : { x: knuckles.x - this.knuckles.x, y: knuckles.y - this.knuckles.y };
    this.speed += 0.4 * (Math.hypot(moved.x, moved.y) / dt - this.speed);
    this.knuckles = knuckles;
    this.aim = this.nextAim(aimOf(this.points), moved, dt);
    this.settle(poseOf(shape, this.pose), time);
  }

  /** While pinched the pointer rides on the knuckles. Before that it slows as the fingers close, so the
   *  pinch lands on what was being pointed at. */
  private nextAim(goal: Spot, moved: Spot, dt: number): Spot {
    if (!this.aim) return goal;
    if (this.pose === "pinch") return { x: this.aim.x + moved.x, y: this.aim.y + moved.y };
    const hold = Math.max(this.closing, Math.min(1, this.closingSpeed / SNAP));
    const loose = 1 - Math.pow(0.95 * hold, dt * 30);
    return { x: this.aim.x + (goal.x - this.aim.x) * loose, y: this.aim.y + (goal.y - this.aim.y) * loose };
  }

  private settle(pose: HandPose, time: number): void {
    if (pose === this.pose) { this.next = null; return; }
    if (this.next?.pose !== pose) { this.next = { pose, since: time }; return; }
    if (time - this.next.since < POSE_SETTLE) return;
    this.pose = pose;
    this.next = null;
    this.spent = false;
  }
}
