// 1€ filter (Casiez, Roussel, Vogel 2012). Tuned as its authors advise: STILL first, with the hand held
// still, then FOLLOW, with fast movement. Units are picture heights and seconds.
const STILL = 0.8;      // Hz: lower is steadier and later
const FOLLOW = 12;      // how quickly smoothing gives way to speed
const SPEED_CUTOFF = 1.2; // Hz

const mix = (hz: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));

export class OneEuro {
  private value: number | null = null;
  private speed = 0;
  next(raw: number, dt: number): number {
    if (this.value === null) return (this.value = raw);
    this.speed += mix(SPEED_CUTOFF, dt) * ((raw - this.value) / dt - this.speed);
    return (this.value += mix(STILL + FOLLOW * Math.abs(this.speed), dt) * (raw - this.value));
  }
}

/** Lets a point stray this far before following it, so what is held still stands perfectly still. */
export function leash(at: { x: number; y: number }, to: { x: number; y: number }, slack: number): { x: number; y: number } {
  const dx = to.x - at.x, dy = to.y - at.y, far = Math.hypot(dx, dy), pull = far > slack ? 1 - slack / far : 0;
  return { x: at.x + dx * pull, y: at.y + dy * pull };
}
