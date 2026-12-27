import type { Point, RawHand } from "./detector";
import { leash, OneEuro } from "./filter";
import { fromCamera, toScreen } from "./reach";

export interface Spot { x: number; y: number }
export type HandPose = "point" | "pinch" | "fist";
export interface HandShape {
  /** Thumb tip to index tip, in palm sizes. Half as seen, half in space: seen alone, a thumb behind a
   *  finger looks like a pinch, and depth alone is noisy. */
  gap: number;
  /** How far each finger is stretched, index first. Under 1 is curled. */
  reach: number[];
}

// Measured on photos of real hands. Fingertips that touch measure 0.20 to 0.24 and a small gap 0.35. A
// relaxed hand measures 0.37 to 0.55 and an open one 0.7 or more. Fists curl the index finger to 0.63-0.81
// of its base distance, while pinches stay at 0.90 or more.
export const PINCH_ON = 0.29;
const STRICT = 0.25;           // for hands that rest with thumb and finger close together
const REST_SHARE = 0.68;       // a pinch must close this far from how the hand rests
const LET_GO = 0.12;           // opening this much from the tightest point ends a pinch, however small it is
const OFF_LEAST = 0.33, OFF_MOST = 0.42;
const ARMED = 0.34;            // a hand must have been seen this open before it can pinch
const REST_EASE = 0.8;         // per second: how fast the resting distance is learned
const CLOSING = 0.62;          // palms between the fingers where a pinch may be starting
const SNAP = 1.1;              // palms per second at which the fingers count as closing
const RETURN = 9;              // per second: how fast the pointer goes back to the fingertip after a pinch
const TIP_SLACK = 0.0025, PALM_SLACK = 0.0015;   // picture heights of trembling that do not move anything
const PALM_EASE = 4;           // per second: the drawn hand must not pulse with the measured size
const OPEN_REACH = 1.1;        // relaxed open hands stretch every finger to 1.15 or more
const POSE_SETTLE = 40;        // ms a pose must last before it counts

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const palmOf = (p: Point[]) => (gap(p[0]!, p[5]!) + gap(p[0]!, p[17]!) + gap(p[5]!, p[17]!)) / 3;
const mix = (a: Spot, b: Spot, k: number): Spot => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
export const middle = (a: Spot, b: Spot): Spot => mix(a, b, 0.5);
const middleOf = (all: Spot[]): Spot => ({ x: all.reduce((n, p) => n + p.x, 0) / all.length, y: all.reduce((n, p) => n + p.y, 0) / all.length });

export function measure({ landmarks, world }: RawHand, cameraAspect: number): HandShape & { palm: number } {
  const flat = landmarks.map(p => ({ x: p.x * cameraAspect, y: p.y, z: 0 })), palm = palmOf(flat);
  return {
    palm,
    gap: (gap(flat[4]!, flat[8]!) / palm + gap(world[4]!, world[8]!) / palmOf(world)) / 2,
    reach: [8, 12, 16, 20].map(tip => gap(world[tip]!, world[0]!) / gap(world[tip - 2]!, world[0]!)),
  };
}

/** `limit` is the distance between the fingertips below which they count as pinched. */
export function poseOf(shape: HandShape, before: HandPose, limit = PINCH_ON): HandPose {
  const [index = 1, ...rest] = shape.reach;
  if (Math.max(...rest) < 1 && index < (before === "fist" ? 0.95 : before === "pinch" ? 0.75 : 0.86)) return "fist";
  return shape.gap < limit ? "pinch" : "point";
}

/** Learns how one hand rests, so that relaxed fingers are not taken for a pinch, and a pinch ends as soon
 *  as the fingers part. */
class PinchLimit {
  private rest = 0.6;
  private tightest = 1;
  private armed = false;
  next(gap: number, pinched: boolean, dt: number): number {
    if (pinched) {
      this.tightest = Math.min(this.tightest, gap);
      return Math.min(OFF_MOST, Math.max(OFF_LEAST, this.tightest + LET_GO));
    }
    this.tightest = 1;
    this.armed ||= gap > ARMED;
    // Only fingers that are apart say how the hand rests. Ones about to pinch do not.
    if (gap > ARMED) this.rest += (Math.min(gap, 0.6) - this.rest) * (1 - Math.exp(-REST_EASE * dt));
    return this.armed ? Math.min(PINCH_ON, Math.max(STRICT, this.rest * REST_SHARE)) : 0;
  }
}

/** One hand followed from frame to frame. Places are in fractions of the screen. */
export class Hand {
  pose: HandPose = "point";
  /** Set once a pinch has done its job, so the hand must open before it can grab again. */
  spent = false;
  seen: number;
  shape!: HandShape & { palm: number };
  /** What this hand points at: the tip of the index finger, held steady while the fingers close. */
  aim!: Spot;
  /** Middle of the palm. Steady while the fingers open and close, so drags are measured here. */
  centre!: Spot;
  /** The hand as drawn on screen: 21 points around `aim`, in palm sizes. */
  outline: Spot[] = [];
  /** The points as seen by the camera, for drawing over its picture. */
  camera: Spot[] = [];
  speed = 0;
  private filters = Array.from({ length: 21 }, () => [new OneEuro(), new OneEuro()] as const);
  private calmTip: Spot | null = null;
  private calmPalm: Spot | null = null;
  private palm = 0;
  private closingSpeed = 0;
  private readonly limit = new PinchLimit();
  /** True from the start of a pinch until the pointer is back on the fingertip. */
  private away = false;
  private next: { pose: HandPose; since: number } | null = null;

  constructor(readonly id: number, time: number) { this.seen = time; }

  /** 0 with open fingers, 1 when pinched. */
  get closing(): number {
    return this.pose === "pinch" ? 1 : Math.min(1, Math.max(0, (CLOSING - this.shape.gap) / (CLOSING - PINCH_ON)));
  }
  /** Fingers stretched and nothing gripped. */
  get open(): boolean { return this.pose === "point" && Math.min(...this.shape.reach) > OPEN_REACH; }
  /** True while the fingers are changing shape, when the hand shifts by itself. */
  get changing(): boolean { return this.next !== null; }

  follow(raw: RawHand, shape: HandShape & { palm: number }, time: number, cameraAspect: number): void {
    const first = !this.aim, dt = Math.min(0.1, Math.max(0.005, (time - this.seen) / 1000));
    this.seen = time;
    this.closingSpeed += 0.6 * ((first ? 0 : (this.shape.gap - shape.gap) / dt) - this.closingSpeed);
    this.shape = shape;
    this.camera = raw.landmarks;
    const points = raw.landmarks.map((p, i) => {
      const at = fromCamera(p, cameraAspect), [x, y] = this.filters[i]!;
      return { x: x.next(at.x, dt), y: y.next(at.y, dt) };
    });
    const palm = middleOf([0, 5, 9, 13, 17].map(i => points[i]!));
    this.calmTip = leash(this.calmTip ?? points[8]!, points[8]!, TIP_SLACK);
    this.calmPalm = leash(this.calmPalm ?? palm, palm, PALM_SLACK);
    const centre = toScreen(this.calmPalm, cameraAspect), was = this.centre ?? centre;
    this.centre = centre;
    this.speed += 0.4 * (Math.hypot(centre.x - was.x, centre.y - was.y) / dt - this.speed);
    this.steer(toScreen(this.calmTip, cameraAspect), { x: centre.x - was.x, y: centre.y - was.y }, dt);
    this.palm = first ? shape.palm : this.palm + (shape.palm - this.palm) * (1 - Math.exp(-PALM_EASE * dt));
    const pinching = middle(points[4]!, points[8]!), held = mix(points[8]!, pinching, this.closing);
    this.outline = points.map(p => ({ x: (p.x - held.x) / this.palm, y: (p.y - held.y) / this.palm }));
    this.settle(poseOf(shape, this.pose, this.limit.next(shape.gap, this.pose === "pinch", dt)), time);
  }

  /** Pinching pulls the fingertip away from what it points at. So while the fingers close, and as long as
   *  they are shut, the pointer moves with the palm. When they open it glides back to the fingertip. */
  private steer(tip: Spot, moved: Spot, dt: number): void {
    if (!this.aim) { this.aim = tip; return; }
    const riding = this.pose === "pinch" || (this.closingSpeed > SNAP && this.shape.gap < CLOSING);
    const carried = { x: this.aim.x + moved.x, y: this.aim.y + moved.y };
    const off = Math.hypot(tip.x - carried.x, tip.y - carried.y) > 0.002 && this.away;
    this.away = riding || off;
    this.aim = riding ? carried : off ? mix(carried, tip, 1 - Math.exp(-RETURN * dt)) : tip;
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
