// 1€ filter (Casiez, Roussel, Vogel 2012). Tuned as its authors advise: STILL first, with the hand held
// still, then FOLLOW, with fast movement. Units are screen heights and seconds.
const STILL = 1.3;      // Hz: lower is steadier and later
const FOLLOW = 9;       // how quickly smoothing gives way to speed
const SPEED_CUTOFF = 2; // Hz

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
