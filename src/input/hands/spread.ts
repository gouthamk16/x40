import type { Hand } from "./hand";

// Distances are in screen heights.
const WINDOW = 320;            // ms of movement looked back on
const APART = 0.12;            // change of distance within the window that starts an explosion
const TOGETHER = 0.2;          // the same for rebuilding. Higher, because hands drift inwards as they relax
const STRAIGHT = 0.6;          // share of the movement that must lie along the line between the hands
const BOTH = 0.2;              // share that the lazier hand must do, so waving one hand does nothing
const BURST = 1.5;             // per second: this fast, the model finishes the movement by itself
const PAUSE = 260;             // ms of slow hands that end the movement
const SLOW = 0.18;             // per second
const RELAX = 700;             // ms after a movement in which the hands may return without undoing it
const GAIN = 1.3;              // of the whole explosion, for hands moving one screen height apart
const NEAR_END = 0.35;         // let go this close to an end while heading there, and it completes

export type SpreadEvent = { type: "explode"; by: number } | { type: "burst"; to: 0 | 1 };
interface Sample { time: number; gap: number; left: [number, number]; right: [number, number] }

/** Two open hands moving apart like a blast, or coming together. Reads movement, not a pose held still. */
export class Spread {
  active = false;
  private trail: Sample[] = [];
  private busyAt = 0;
  private endedAt = -Infinity;
  private amount = 0;
  private heading = 0;
  private done = false;

  reset(): void { this.active = false; this.trail = []; }

  /** `amount` is how far the model is exploded now, 0 to 1. */
  update(hands: Hand[], time: number, aspect: number, amount: number): SpreadEvent[] {
    const [a, b] = hands;
    if (!a || !b || a.pose !== "open" || b.pose !== "open") return this.finish(time);
    const [left, right] = a.palm.x < b.palm.x ? [a, b] : [b, a];
    const now: Sample = { time, gap: 0, left: [left.palm.x * aspect, left.palm.y], right: [right.palm.x * aspect, right.palm.y] };
    now.gap = Math.hypot(now.right[0] - now.left[0], now.right[1] - now.left[1]);
    const last = this.trail.at(-1);
    this.trail.push(now);
    while (time - this.trail[0]!.time > WINDOW) this.trail.shift();
    if (!this.active) return this.begin(now, amount);
    return this.follow(now, last ?? now);
  }

  private begin(now: Sample, amount: number): SpreadEvent[] {
    const from = this.trail[0]!, change = now.gap - from.gap;
    if (now.time - this.endedAt < RELAX || Math.abs(change) < (change > 0 ? APART : TOGETHER) || !this.isDeliberate(from, now)) return [];
    // Hands coming together over a whole model, or apart over an exploded one, mean nothing.
    if (change < 0 ? amount <= 0 : amount >= 1) return [];
    this.active = true; this.done = false; this.amount = amount; this.busyAt = now.time;
    return this.advance(change, now);
  }
  private isDeliberate(from: Sample, now: Sample): boolean {
    const l = Math.hypot(now.left[0] - from.left[0], now.left[1] - from.left[1]), r = Math.hypot(now.right[0] - from.right[0], now.right[1] - from.right[1]);
    return Math.abs(now.gap - from.gap) > STRAIGHT * (l + r) && Math.min(l, r) > BOTH * (l + r);
  }

  private follow(now: Sample, last: Sample): SpreadEvent[] {
    const speed = this.speed();
    if (Math.abs(speed) > SLOW) this.busyAt = now.time;
    else if (now.time - this.busyAt > PAUSE) return this.finish(now.time);
    return this.done ? [] : this.advance(now.gap - last.gap, now);
  }
  private advance(change: number, now: Sample): SpreadEvent[] {
    const speed = this.speed();
    this.heading = Math.sign(speed || change);
    if (Math.abs(speed) > BURST) { this.done = true; return [{ type: "burst", to: speed > 0 ? 1 : 0 }]; }
    const next = Math.min(1, Math.max(0, this.amount + change * GAIN)), by = next - this.amount;
    this.amount = next;
    if (by) this.busyAt = now.time;
    return by ? [{ type: "explode", by }] : [];
  }
  /** Screen heights per second over the last 120 ms. */
  private speed(): number {
    const now = this.trail.at(-1)!, from = this.trail.find(s => now.time - s.time <= 120)!;
    return now === from ? 0 : (now.gap - from.gap) / ((now.time - from.time) / 1000);
  }

  private finish(time: number): SpreadEvent[] {
    this.trail = [];
    if (!this.active) return [];
    this.active = false; this.endedAt = time;
    if (this.done) return [];
    if (this.heading < 0 && this.amount > 0 && this.amount < NEAR_END) return [{ type: "burst", to: 0 }];
    if (this.heading > 0 && this.amount < 1 && this.amount > 1 - NEAR_END) return [{ type: "burst", to: 1 }];
    return [];
  }
}
