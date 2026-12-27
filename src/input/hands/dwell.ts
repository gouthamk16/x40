import type { Spot } from "./hand";

// Finger studies found 0.8 s best for a target you already chose. Here people also point just to look
// around, so choosing takes longer. Raise FILL if things get chosen by accident.
export const WAIT = 300;       // ms on something, less the ms off it, before the circle shows, so passing over things stays calm
export const FILL = 1500;      // ms the circle takes to fill
const SLIP = 200;              // ms the finger may slip off without losing what has been filled
const TREMBLE = 14;            // px: slipping off by this little still counts as on it,
const TREMBLE_FOR = 450;       // ms: for this long. Without it, no finger holds still enough for a screw
const MOVED = 40;              // px the finger must travel after choosing before it can choose again

/** Chooses what a finger keeps pointing at. Only counts time, and knows nothing about the page or the model. */
export class Dwell {
  /** What the circle is filling for. It may be right beside the finger rather than under it. */
  target: unknown = null;
  /** How full the circle is, 0 to 1. */
  progress = 0;
  private held = 0;
  private spent = false;
  private readonly votes = new Map<unknown, number>();
  private seenAt = 0;
  private onAt: Spot = { x: 0, y: 0 };
  private choseAt: Spot | null = null;
  private last = Infinity;

  reset(): void { this.drop(); this.choseAt = null; this.last = Infinity; }
  private drop(): void { this.target = null; this.held = this.progress = 0; this.spent = false; this.votes.clear(); }

  /** `under` is anything that stays the same while the finger is on the same thing, or null for nothing to
   *  choose. Returns true once, when `target` is chosen. */
  update(under: unknown, at: Spot, time: number): boolean {
    const step = Math.min(250, Math.max(0, time - this.last));
    this.last = time;
    // Choosing can change what is under the finger. A finger that has not moved did not mean the new thing.
    if (this.choseAt && away(at, this.choseAt) > MOVED) this.choseAt = null;
    if (this.target === null && !this.choseAt) this.vote(under, step);
    else if (this.target !== null) this.follow(under, at, time, step);
    if (this.target !== null && under === this.target) { this.seenAt = time; this.onAt = { ...at }; }
    this.progress = Math.min(1, this.held / FILL);
    if (this.progress < 1) return false;
    this.held = this.progress = 0; this.spent = true; this.choseAt = { ...at };
    return true;
  }

  /** A trembling finger brushes the neighbours too, so the thing it is on most of the time wins. */
  private vote(under: unknown, step: number): void {
    if (under !== null && !this.votes.has(under)) this.votes.set(under, 0);
    for (const [thing, had] of this.votes) {
      const now = thing === under ? had + step : had - step;
      if (now >= WAIT) { this.target = thing; this.votes.clear(); return; }
      if (now > 0) this.votes.set(thing, now); else this.votes.delete(thing);
    }
  }
  private follow(under: unknown, at: Spot, time: number, step: number): void {
    const off = time - this.seenAt, near = off < TREMBLE_FOR && away(at, this.onAt) <= TREMBLE;
    if (under === this.target || (near && !this.spent)) this.held = this.spent ? 0 : this.held + step;
    else if (off >= SLIP) this.drop();
  }
}
const away = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);
