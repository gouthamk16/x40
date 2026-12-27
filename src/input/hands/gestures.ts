import type { RawHand } from "./detector";
import { Hand, middle, toScreen, type HandPose, type Spot } from "./hand";
import { Spread, type SpreadEvent } from "./spread";

// The first version of the hand control, kept as it was. See the note in hand.ts.
const LOST_AFTER = 250;      // ms a hand may drop out before its grip is released
const TAP_TRAVEL = 0.04;     // screen heights a pinch may move and still be a click

/** Places are in fractions of the screen, distances in screen heights. */
export type GestureEvent =
  | { type: "hover"; x: number; y: number }
  | { type: "leave" }
  | { type: "press"; x: number; y: number }
  | { type: "click" }
  | { type: "rotate"; dx: number; dy: number }
  | { type: "release" }
  | { type: "move"; dx: number; dy: number }
  | { type: "scale"; factor: number; roll: number; dx: number; dy: number }
  | SpreadEvent;
export type GestureMode = "idle" | "hover" | "press" | "rotate" | "move" | "scale" | "explode";
interface Span { width: number; angle: number; mid: Spot }

const far = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);

/** Turns hand landmarks into viewing gestures. No page and no camera here, so it can be tested alone. */
export class Gestures {
  hands: Hand[] = [];
  mode: GestureMode = "idle";
  lead: Hand | null = null;
  /** How far the model is exploded, 0 to 1. The app keeps this up to date. */
  exploded = 0;
  /** Nothing to explode in a single part. */
  canExplode = true;
  private aspect = 16 / 9;
  private last: Spot | null = null;
  private start: Spot | null = null;
  private span0: Span | null = null;
  private nextId = 1;
  private readonly spread = new Spread();

  reset(): void { this.hands = []; this.mode = "idle"; this.lead = null; this.spread.reset(); }

  /** `t` in ms, `screenAspect` is width / height. */
  update(raw: RawHand[], t: number, screenAspect: number, cameraAspect = 4 / 3): GestureEvent[] {
    this.aspect = screenAspect;
    this.track(raw, t, cameraAspect);
    const events: GestureEvent[] = [];
    const spread = this.canExplode && this.mode !== "scale" ? this.spread.update(this.hands, t, screenAspect, this.exploded) : [];
    const wanted = this.wantedMode();
    if (wanted !== this.mode) this.change(wanted, events);
    events.push(...spread);
    this.run(events);
    return events;
  }

  private track(raw: RawHand[], t: number, cameraAspect: number): void {
    const at = (r: RawHand) => toScreen(r.landmarks[9]!);
    const distinct = raw.filter((r, i) => !raw.slice(0, i).some(o => far(at(o), at(r)) < 0.07));
    const pairs = distinct.flatMap(r => this.hands.map(h => ({ d: far(at(r), h.points[9]!), r, h }))).sort((a, b) => a.d - b.d);
    const used = new Set<RawHand | Hand>();
    for (const { d, r, h } of pairs) {
      if (d > 0.5 || used.has(r) || used.has(h)) continue;
      used.add(r).add(h);
      h.follow(r, t, cameraAspect);
    }
    this.hands = this.hands.filter(h => t - h.seen < LOST_AFTER);
    for (const r of distinct) {
      if (used.has(r) || this.hands.length > 1) continue;
      const hand = new Hand(this.nextId++, t);
      hand.follow(r, t, cameraAspect);
      this.hands.push(hand);
    }
    if (this.lead && !this.hands.includes(this.lead)) this.lead = null;
  }

  private wantedMode(): GestureMode {
    const [a, b] = this.hands;
    const both = (pose: HandPose) => !!b && a!.pose === pose && b.pose === pose;
    if (both("pinch") && (this.mode === "scale" || !(a!.spent && b!.spent))) return "scale";
    if (this.spread.active) return "explode";
    // Letting go of a two-handed grip one hand at a time must not start a one-handed drag.
    if (this.mode === "scale" || this.mode === "explode") for (const h of this.hands) h.spent = true;

    const gripping = (h: Hand | null) => !!h && !h.spent && (h.pose === "pinch" || h.pose === "fist");
    if (!gripping(this.lead)) this.lead = this.hands.find(gripping) ?? this.pointer();
    if (!gripping(this.lead)) return this.lead ? "hover" : "idle";
    if (this.lead!.pose === "fist") return "move";
    return this.mode === "rotate" ? "rotate" : "press";
  }
  private pointer(): Hand | null {
    const usable = (h: Hand) => h.pose === "point" || (h.pose === "open" && this.hands.length === 1);
    return this.lead && usable(this.lead) ? this.lead : this.hands.find(usable) ?? null;
  }

  private change(to: GestureMode, events: GestureEvent[]): void {
    const from = this.mode;
    if (from === "press" && to !== "scale" && this.released()) events.push({ type: "click" });
    if (from === "rotate") events.push({ type: "release" });
    if (to === "press") { const { x, y } = this.lead!.aim(); events.push({ type: "press", x, y }); }
    if (to === "idle" || to === "scale" || to === "explode" || to === "move") events.push({ type: "leave" });
    this.mode = to;
    this.last = this.start = this.span0 = null;
  }
  /** A pinch that ended because the hand left the picture is not a click. */
  private released(): boolean { return this.hands.some(h => h.pose === "point" || h.pose === "open"); }

  private run(events: GestureEvent[]): void {
    // While fingers open or close, the hand shifts by itself. Hold still until the new pose is clear.
    const holding = this.mode === "scale" || this.mode === "explode" ? this.hands : [this.lead];
    if (this.mode !== "hover" && holding.some(h => h?.next)) { this.last = null; if (this.mode !== "press") this.start = this.span0 = null; return; }
    const lead = this.lead;
    if (this.mode === "hover") events.push({ type: "hover", x: lead!.tip.x, y: lead!.tip.y });
    else if (this.mode === "press") this.press(lead!, events);
    else if (this.mode === "rotate" || this.mode === "move") events.push({ type: this.mode, ...this.delta(lead!.palm) });
    else if (this.mode === "scale") this.scale(events);
  }
  private delta(p: Spot): { dx: number; dy: number } {
    const d = this.last ? { dx: (p.x - this.last.x) * this.aspect, dy: p.y - this.last.y } : { dx: 0, dy: 0 };
    this.last = { ...p };
    return d;
  }
  private press(lead: Hand, events: GestureEvent[]): void {
    // The palm, not the fingertips: closing the fingers moves those even when the hand is still.
    this.start ??= { ...lead.palm };
    if (Math.hypot((lead.palm.x - this.start.x) * this.aspect, lead.palm.y - this.start.y) < TAP_TRAVEL) return;
    this.mode = "rotate";
    this.last = null;
    events.push({ type: "leave" }, { type: "rotate", ...this.delta(lead.palm) });
  }
  private scale(events: GestureEvent[]): void {
    const now = this.span(), was = this.span0 ?? now;
    this.span0 = now;
    events.push({ type: "scale", factor: now.width / was.width, roll: was.angle - now.angle, ...this.delta(now.mid) });
  }
  private span(): Span {
    const [a, b] = [this.hands[0]!.grip, this.hands[1]!.grip].sort((p, q) => p.x - q.x) as [Spot, Spot];
    const dx = (b.x - a.x) * this.aspect, dy = b.y - a.y;
    return { width: Math.max(0.05, Math.hypot(dx, dy)), angle: Math.atan2(dy, dx), mid: middle(a, b) };
  }
}
