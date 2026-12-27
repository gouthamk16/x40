import type { Spot } from "./hand";

// Finger studies found 0.8 s best for a target you already chose. Here people also point just to look
// around, so choosing takes longer. Raise FILL if things get chosen by accident.
export const WAIT = 300;       // ms on something before the circle shows, so passing over things stays calm
export const FILL = 1500;      // ms the circle takes to fill
const SLIP = 200;              // ms the finger may slip off without losing what has been filled
const MOVED = 40;              // px the finger must travel after choosing before it can choose again

/** Chooses what a finger keeps pointing at. Only counts time, and knows nothing about the page or the model. */
export class Dwell {
  /** How full the circle is, 0 to 1. */
  progress = 0;
  private on: unknown = null;
  private held = 0;
  private seenAt = 0;
  private last = 0;
  private spent = false;
  private choseAt: Spot | null = null;

  reset(): void { this.on = null; this.held = this.progress = 0; this.spent = false; this.choseAt = null; }

  /** `target` is anything that stays the same while the finger is on the same thing, or null for nothing to
   *  choose. Returns true once, when it is chosen. */
  update(target: unknown, at: Spot, time: number): boolean {
    const step = Math.min(250, time - this.last);
    this.last = time;
    // Choosing can change what is under the finger. A finger that has not moved did not mean the new thing.
    if (this.choseAt && Math.hypot(at.x - this.choseAt.x, at.y - this.choseAt.y) > MOVED) this.choseAt = null;
    if (target !== this.on) {
      if (this.on !== null && time - this.seenAt < SLIP) return false;
      this.on = target; this.held = 0; this.spent = false;
    } else this.held += step;
    this.seenAt = time;
    if (target === null || this.spent || this.choseAt) this.held = 0;
    this.progress = Math.min(1, Math.max(0, (this.held - WAIT) / FILL));
    if (this.progress < 1) return false;
    this.held = this.progress = 0; this.spent = true; this.choseAt = { ...at };
    return true;
  }
}
