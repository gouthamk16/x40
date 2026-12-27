const PULL = 13;              // rad/s: how fast the parts follow a hand or the slider
const BLAST = 7.2;            // rad/s: slower, so that a whole explosion can be seen happening
const BOUNCE = 0.62;          // damping: under 1 overshoots a little before it settles
const LEAP = 0.4;             // a jump at least this big plays the whole animation
const STAGGER = 0.4;          // share of the movement during which the innermost parts wait

/** Moves "how far apart" towards where it was asked to be, like a weight on a spring. It keeps its speed
 *  when the goal changes, so a slow pull can turn into a blast without a jolt. */
export class Burst {
  now = 0;
  private want = 0;
  private speed = 0;
  private stiffness = PULL;
  private damping = 1;

  reset(): void { this.now = this.want = this.speed = 0; }

  to(want: number, calm: boolean): void {
    if (want === this.want) return;
    const leap = Math.abs(want - this.now) > LEAP;
    this.stiffness = leap ? BLAST : PULL;
    // Only outwards: parts that come home must not pass through each other.
    this.damping = leap && !calm && want > this.now ? BOUNCE : 1;
    this.want = want;
  }

  /** Returns true while the parts are moving. */
  advance(dt: number): boolean {
    if (this.now === this.want) return false;
    // Small steps keep the spring exact when the frame rate drops.
    for (let left = dt; left > 0; left -= 1 / 240) {
      const step = Math.min(left, 1 / 240);
      this.speed += (this.stiffness ** 2 * (this.want - this.now) - 2 * this.damping * this.stiffness * this.speed) * step;
      this.now = Math.max(0, this.now + this.speed * step);
    }
    if (Math.abs(this.want - this.now) < 5e-4 && Math.abs(this.speed) < 5e-3) { this.now = this.want; this.speed = 0; }
    return true;
  }
}

/** How far one part is out. The outermost (`rank` 1) leave first and come home last, so a model opens from
 *  the outside and closes from the inside. */
export function stagger(amount: number, rank: number): number {
  const wait = STAGGER * (1 - rank);
  if (amount >= 1) return amount;
  const k = Math.max(0, (amount - wait) / (1 - wait));
  return k * k * (3 - 2 * k);
}
