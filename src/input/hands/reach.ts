import type { Spot } from "./hand";

const PALMS_WIDE = 3.4;             // the screen is this many palm widths across at normal sensitivity
const NARROWEST = 0.3, WIDEST = 0.78;
const ADAPT = 1.2;                  // per second

/**
 * The part of the camera picture that stands for the whole screen.
 *
 * It is sized by the hand, so sitting further back needs no bigger movements. Pushing past an edge drags
 * it along, so the hand can work from wherever it is comfortable, such as with the elbow on the desk.
 */
export class ReachBox {
  sensitivity = 1;
  private centre: Spot | null = null;
  private width = 0.55;
  private height = 0.55;

  reset(): void { this.centre = null; }

  /** `still` freezes the size, because resizing during a drag would move the model. */
  fit(palm: number, cameraAspect: number, screenAspect: number, dt: number, still: boolean): void {
    const wanted = Math.min(WIDEST, Math.max(NARROWEST, palm * PALMS_WIDE / cameraAspect / this.sensitivity));
    if (!this.centre) this.width = wanted;
    else if (!still) this.width += (wanted - this.width) * (1 - Math.exp(-ADAPT * dt));
    this.height = this.width * cameraAspect / screenAspect;
  }

  /** Mirrored, so moving right moves right. */
  toScreen(p: Spot): Spot {
    const c = this.centre!;
    return { x: (1 - p.x - c.x) / this.width + 0.5, y: (p.y - c.y) / this.height + 0.5 };
  }

  /** Starts around the first hand, aimed a little above the middle of the screen. */
  begin(p: Spot): void { this.centre ??= { x: clamp(1 - p.x, this.width / 2), y: clamp(p.y + 0.05 * this.height, this.height / 2) }; }

  follow(p: Spot): void {
    const at = this.toScreen(p), c = this.centre!;
    c.x += (at.x - Math.min(1, Math.max(0, at.x))) * this.width;
    c.y += (at.y - Math.min(1, Math.max(0, at.y))) * this.height;
  }
}
const clamp = (v: number, edge: number) => Math.min(1 - edge * 0.6, Math.max(edge * 0.6, v));
