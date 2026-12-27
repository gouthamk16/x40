import type { Point, RawHand } from "./detector";

// This file and gestures.ts are the first version of the hand control, kept as it was: every later attempt
// to improve on these numbers felt worse to a real person. Change them only with a live test.
//
// Thresholds were measured on real photos: fists curl the index finger to 0.63-0.81 of its base distance,
// while pinches stay at 0.90 or more. Pinches bring thumb and index to 0.37 palms or closer in the
// picture, while other poses stay at 0.57 or more.
const PINCH_ON = 0.44, PINCH_OFF = 0.62;
const POSE_SETTLE = 45;      // ms a new pose must last before it counts
const APART = 0.8;           // palms between thumb and index while the fingers are clearly open
const TRAIL = 500;           // ms of fingertip positions remembered
const TIPS = [8, 12, 16, 20];

export interface Spot { x: number; y: number }
export type HandPose = "point" | "open" | "pinch" | "fist";
export interface HandShape {
  /** Thumb tip to index tip in the picture, in palm sizes. */
  pinch: number;
  /** The same in space, to reject fingers that only overlap in the picture. */
  depthPinch: number;
  /** How far each finger is stretched, index first. Under 1 is curled. */
  reach: number[];
}

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const palmSize = (p: Point[]) => (gap(p[0]!, p[5]!) + gap(p[0]!, p[17]!) + gap(p[5]!, p[17]!)) / 3;
export const middle = (a: Spot, b: Spot): Spot => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The camera sees a wider area than is comfortable to reach, so its middle covers the screen. The area
 *  never moves or changes size, so the same place in the air is always the same place on the screen. */
const WIDE = 0.72, TALL = 0.68;
export const toScreen = (p: Spot): Spot => ({ x: (1 - p.x - 0.14) / WIDE, y: (p.y - 0.12) / TALL });

/** Smooths a jittery value while it is still, and follows it closely when it moves fast (1€ filter). */
class OneEuro {
  private value: number | null = null;
  private speed = 0;
  next(raw: number, dt: number): number {
    if (this.value === null) return (this.value = raw);
    const mix = (hz: number) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
    this.speed += mix(1.5) * ((raw - this.value) / dt - this.speed);
    return (this.value += mix(1.4 + 9 * Math.abs(this.speed)) * (raw - this.value));
  }
}

/** Shape of a hand: how closed the pinch is, and how far each finger is stretched out. */
export function measure({ landmarks, world }: RawHand, cameraAspect: number): HandShape {
  const flat = landmarks.map(p => ({ x: p.x * cameraAspect, y: p.y, z: 0 }));
  return {
    pinch: gap(flat[4]!, flat[8]!) / palmSize(flat),
    depthPinch: gap(world[4]!, world[8]!) / palmSize(world),
    reach: TIPS.map(t => gap(world[t]!, world[0]!) / gap(world[t - 2]!, world[0]!)),
  };
}

export function poseOf(shape: HandShape, before: HandPose): HandPose {
  const [index = 1, ...rest] = shape.reach;
  const curled = Math.max(...rest) < 1;
  if (curled && index < (before === "fist" ? 0.95 : before === "pinch" ? 0.75 : 0.86)) return "fist";
  const held = before === "pinch";
  if (shape.pinch < (held ? PINCH_OFF : PINCH_ON) && shape.depthPinch < (held ? 1.1 : 0.9)) return "pinch";
  return Math.min(...shape.reach) > 1.15 && shape.pinch > 0.6 ? "open" : "point";
}

/** One hand followed from frame to frame. Places are in fractions of the screen. */
export class Hand {
  pose: HandPose = "point";
  /** The pose that is about to begin. While it is set the hand shifts by itself. */
  next: HandPose | null = null;
  /** Set once a two-handed grip has used this hand, so it must change pose before it can grip again. */
  spent = false;
  seen: number;
  points: Spot[] = [];
  /** The points as seen by the camera, for drawing over its picture. */
  camera: Spot[] = [];
  shape!: HandShape;
  tip!: Spot;
  grip!: Spot;
  palm!: Spot;
  private nextSince: number;
  private turned = 0;
  private trail: (Spot & { t: number; pinch: number })[] = [];
  private readonly filters = Array.from({ length: 21 }, () => [new OneEuro(), new OneEuro()] as const);

  constructor(readonly id: number, t: number) { this.seen = this.nextSince = t; }

  /** 0 with open fingers, 1 when pinched. */
  get closing(): number { return this.pose === "pinch" ? 1 : Math.min(1, Math.max(0, (1.44 - this.shape.pinch))); }

  follow(raw: RawHand, t: number, cameraAspect: number): void {
    const dt = Math.min(0.1, Math.max(0.005, (t - this.seen) / 1000));
    this.seen = t;
    this.camera = raw.landmarks;
    this.points = raw.landmarks.map((p, i) => {
      const s = toScreen(p), [x, y] = this.filters[i]!;
      return { x: x.next(s.x, dt), y: y.next(s.y, dt) };
    });
    this.shape = measure(raw, cameraAspect);
    this.tip = this.points[8]!;
    this.grip = middle(this.points[4]!, this.points[8]!);
    this.palm = middle(middle(this.points[0]!, this.points[5]!), this.points[17]!);
    this.trail.push({ t, pinch: this.shape.pinch, ...this.tip });
    while (this.trail.length > 4 && t - this.trail[0]!.t > TRAIL) this.trail.shift();
    this.settle(poseOf(this.shape, this.pose), t);
  }

  private settle(pose: HandPose, t: number): void {
    if (pose === this.pose) { this.next = null; return; }
    if (pose !== this.next) { this.next = pose; this.nextSince = t; return; }
    if (t - this.nextSince < POSE_SETTLE) return;
    this.pose = pose; this.next = null; this.spent = false; this.turned = this.nextSince;
  }

  /** Closing the fingers moves the fingertip, so aim at where it was just before they began to close. */
  aim(): Spot {
    const before = this.trail.filter(p => p.t < this.turned);
    return before.findLast(p => p.pinch > APART) ?? before.findLast(p => p.t <= this.turned - 100) ?? this.trail[0]!;
  }

  /** The hand's 21 points around its fingertip, in palm sizes and without the stretch of the screen. */
  outline(cameraAspect: number): Spot[] {
    const flat = this.points.map(p => ({ x: (p.x - this.tip.x) * WIDE * cameraAspect, y: (p.y - this.tip.y) * TALL, z: 0 })), palm = palmSize(flat);
    return flat.map(p => ({ x: p.x / palm, y: p.y / palm }));
  }
}
