import type { RawHand } from "./detector";
import { Hand, measure, middle, type Spot } from "./hand";
import { fromCamera, toScreen } from "./reach";
import { Spread, type SpreadEvent } from "./spread";

// Distances are in screen heights unless noted.
const LOST_AFTER = 220;        // ms a hand may drop out before its grip is released
const TAP_TRAVEL = 0.035;      // a pinch that moves less than this is a click
const SAME_HAND = 0.6;         // furthest a hand can jump between frames and still be the same one
const TWINS = 0.4;             // palms: two detections closer than this are one hand seen twice
const TOO_SMALL = 0.055;       // palm size, in picture heights, of people in the background
const CURL = 0.2;              // drop in finger reach during a press that means a fist is forming
const THROW_WINDOW = [45, 160] as const;   // ms before release: the last moments are fingers opening
const MIN_THROW = 0.55;        // screen heights per second

export type GestureEvent =
  | { type: "down"; at: Spot }
  | { type: "drag"; at: Spot; dx: number; dy: number }
  | { type: "up"; at: Spot; tap: boolean; vx: number; vy: number }
  | { type: "cancel" }
  | { type: "zoom"; at: Spot; factor: number; dx: number; dy: number }
  | { type: "move"; dx: number; dy: number }
  | SpreadEvent;

export type GestureMode = "idle" | "point" | "press" | "drag" | "move" | "zoom" | "explode";
export interface Cursor {
  id: number; at: Spot; closing: number; pinched: boolean;
  /** 21 points around `at`, in palm sizes. */
  outline: Spot[];
  /** False for a hand that is resting or waiting for its turn. */
  active: boolean;
}
export interface HandFrame { mode: GestureMode; events: GestureEvent[]; cursors: Cursor[]; tooFar: boolean }

const otherFingers = (hand: Hand) => hand.shape.reach.slice(1).reduce((sum, r) => sum + r, 0) / 3;

/** Reads hands as pointer actions. No camera and no page in here, so it can be tested on its own. */
export class Gestures {
  hands: Hand[] = [];
  private mode: GestureMode = "idle";
  private lead: Hand | null = null;
  private aspect = 16 / 9;
  private events: GestureEvent[] = [];
  private travel = { x: 0, y: 0 };
  private last: { spot: Spot; width: number } | null = null;
  private trail: { time: number; dx: number; dy: number }[] = [];
  private openness = 0;
  private nextId = 1;
  private readonly spread = new Spread();
  /** How far the model is exploded, 0 to 1. The app keeps this up to date. */
  exploded = 0;
  /** Nothing to explode in a single part. */
  canExplode = true;

  update(raw: RawHand[], time: number, screenAspect: number, cameraAspect: number): HandFrame {
    this.aspect = screenAspect;
    this.events = [];
    const small = this.track(raw, time, cameraAspect);
    const spreading = this.canExplode && this.mode !== "zoom" ? this.spread.update(this.hands, time, this.aspect, this.exploded) : [];
    const wanted = this.wanted();
    if (wanted !== this.mode) this.change(wanted, time);
    this.events.push(...spreading);
    this.run(time);
    return { mode: this.mode, events: this.events, cursors: this.cursors(), tooFar: small && !this.hands.length };
  }
  reset(): void { this.hands = []; this.mode = "idle"; this.lead = null; this.last = null; this.spread.reset(); }

  // --- following hands ---
  /** Returns true when a hand was ignored for being too far away. */
  private track(raw: RawHand[], time: number, cameraAspect: number): boolean {
    const sized = raw.map(r => ({ raw: r, shape: measure(r, cameraAspect) }));
    const near = sized.filter(s => s.shape.palm > TOO_SMALL);
    const found = near.filter((s, i) => !near.slice(0, i).some(o => Math.hypot((o.raw.landmarks[9]!.x - s.raw.landmarks[9]!.x) * cameraAspect, o.raw.landmarks[9]!.y - s.raw.landmarks[9]!.y) < TWINS * s.shape.palm));
    this.match(found, time, cameraAspect);
    this.hands = this.hands.filter(h => time - h.seen < LOST_AFTER);
    if (this.lead && !this.hands.includes(this.lead)) this.lead = null;
    return sized.length > near.length;
  }

  private match(found: { raw: RawHand; shape: Hand["shape"] }[], time: number, cameraAspect: number): void {
    const where = (f: { raw: RawHand }) => toScreen(fromCamera(f.raw.landmarks[9]!, cameraAspect), cameraAspect);
    const pairs = found.flatMap(f => this.hands.map(hand => ({ f, hand, far: this.distance(where(f), hand.centre) }))).sort((a, b) => a.far - b.far);
    const used = new Set<unknown>();
    for (const { f, hand, far } of pairs) {
      if (far > SAME_HAND || used.has(f) || used.has(hand)) continue;
      used.add(f).add(hand);
      hand.follow(f.raw, f.shape, time, cameraAspect);
    }
    for (const f of found) {
      if (used.has(f) || this.hands.length > 1) continue;
      const hand = new Hand(this.nextId++, time);
      hand.follow(f.raw, f.shape, time, cameraAspect);
      this.hands.push(hand);
    }
  }
  private distance(a: Spot, b: Spot): number { return Math.hypot((a.x - b.x) * this.aspect, a.y - b.y); }

  // --- deciding what the hands mean ---
  private wanted(): GestureMode {
    const [a, b] = this.hands;
    const both = (pose: Hand["pose"]) => !!b && a!.pose === pose && b.pose === pose;
    if (both("pinch") && (this.mode === "zoom" || !(a!.spent || b!.spent))) return "zoom";
    if (this.spread.active) return "explode";
    // Letting go of a two-handed grip one hand at a time must not start a one-handed drag.
    if (this.mode === "zoom") for (const h of this.hands) h.spent = true;
    const grips = (h: Hand | null | undefined) => !!h && (h.pose === "pinch" || h.pose === "fist") && !h.spent;
    if (!grips(this.lead)) this.lead = this.hands.find(grips) ?? this.pointer();
    if (!this.lead) return "idle";
    if (!grips(this.lead)) return this.lead.spent ? "idle" : "point";
    if (this.lead.pose === "fist") return "move";
    return this.mode === "drag" ? "drag" : "press";
  }
  private pointer(): Hand | null {
    const usable = this.hands.filter(h => h.pose !== "fist");
    return this.lead && usable.includes(this.lead) ? this.lead : usable[0] ?? null;
  }
  private get curling(): boolean { return !!this.lead && this.openness - otherFingers(this.lead) > CURL; }

  private change(to: GestureMode, time: number): void {
    const from = this.mode;
    if (from === "press" || from === "drag") {
      // Closing a fist brushes past a pinch, so only an opening hand counts as a click.
      const released = to === "point" && !(from === "press" && this.curling);
      if (released) this.events.push({ type: "up", at: this.lead!.aim, tap: from === "press", ...this.throwSpeed(time) });
      else this.events.push({ type: "cancel" });   // the hand left, or a second one joined in
    }
    if (to === "press") { this.openness = otherFingers(this.lead!); this.travel = { x: 0, y: 0 }; this.trail = []; this.events.push({ type: "down", at: this.lead!.aim }); }
    this.mode = to;
    this.last = null;
  }

  // --- turning movement into events ---
  private run(time: number): void {
    if (this.mode === "press" || this.mode === "drag") this.pull(time);
    else if (this.mode === "move") this.carry();
    else if (this.mode === "zoom") this.zoom();
  }
  private step(spot: Spot, width = 1): { dx: number; dy: number; ratio: number } {
    const was = this.last ?? { spot, width };
    this.last = { spot: { ...spot }, width };
    return { dx: (spot.x - was.spot.x) * this.aspect, dy: spot.y - was.spot.y, ratio: width / was.width };
  }
  private pull(time: number): void {
    const hand = this.lead!, { dx, dy } = this.step(hand.centre);
    // While the fingers open the hand shifts by itself, which must not move the model.
    if (hand.changing) return;
    if (this.mode === "press") {
      if (this.curling) return;
      this.travel.x += dx; this.travel.y += dy;
      if (Math.hypot(this.travel.x, this.travel.y) < TAP_TRAVEL) return;
      this.mode = "drag";
      return;
    }
    this.trail.push({ time, dx, dy });
    if (this.trail.length > 30) this.trail.shift();
    if (dx || dy) this.events.push({ type: "drag", at: hand.aim, dx, dy });
  }
  private carry(): void {
    const { dx, dy } = this.step(this.lead!.centre);
    if (!this.lead!.changing && (dx || dy)) this.events.push({ type: "move", dx, dy });
  }
  private throwSpeed(time: number): { vx: number; vy: number } {
    const recent = this.trail.filter(t => time - t.time > THROW_WINDOW[0] && time - t.time < THROW_WINDOW[1]);
    const span = (THROW_WINDOW[1] - THROW_WINDOW[0]) / 1000;
    const vx = recent.reduce((s, t) => s + t.dx, 0) / span, vy = recent.reduce((s, t) => s + t.dy, 0) / span;
    return Math.hypot(vx, vy) > MIN_THROW ? { vx, vy } : { vx: 0, vy: 0 };
  }
  private zoom(): void {
    const [a, b] = this.hands as [Hand, Hand];
    const at = middle(a.aim, b.aim), { dx, dy, ratio } = this.step(middle(a.centre, b.centre), Math.max(0.08, this.distance(a.centre, b.centre)));
    if (a.changing || b.changing) return;
    this.events.push({ type: "zoom", at, factor: ratio, dx, dy });
  }
  /** Every hand is shown, so people can always see what the camera makes of it. */
  private cursors(): Cursor[] {
    const both = this.mode === "zoom" || this.mode === "explode";
    return this.hands.map(h => ({ id: h.id, at: h.aim, outline: h.outline, closing: h.closing, pinched: h.pose === "pinch", active: both || (h === this.lead && this.mode !== "idle") }));
  }
}
