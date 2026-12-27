import { describe, expect, it } from "vitest";
import { Burst, stagger } from "../src/scene/burst";

/** Every position of the movement, at 60 pictures a second or slower. */
function run(burst: Burst, dt = 1 / 60): number[] {
  const path: number[] = [];
  while (burst.advance(dt) && path.length < 1000) path.push(burst.now);
  return path;
}

describe("the explode animation", () => {
  it("overshoots a little on the way out and settles exactly", () => {
    const burst = new Burst();
    burst.to(1, false);
    const path = run(burst);
    expect(Math.max(...path)).toBeGreaterThan(1.02);
    expect(Math.max(...path)).toBeLessThan(1.15);
    expect(burst.now).toBe(1);
    expect(path.length / 60).toBeLessThan(1.8);
  });

  it("comes home without passing zero, and never overshoots when less motion is asked for", () => {
    const burst = new Burst();
    burst.to(1, true);
    expect(Math.max(...run(burst))).toBeLessThanOrEqual(1);
    burst.to(0, false);
    const home = run(burst);
    expect(home.every((v, i) => i === 0 || v <= home[i - 1]!)).toBe(true);
    expect(burst.now).toBe(0);
  });

  it("looks the same on a slow computer", () => {
    const at = (dt: number) => { const b = new Burst(); b.to(1, false); for (let t = 0; t < 0.2 - 1e-9; t += dt) b.advance(dt); return b.now; };
    expect(Math.abs(at(1 / 60) - at(1 / 20))).toBeLessThan(0.03);
  });

  it("sends the outermost parts first and brings every part all the way out and back", () => {
    expect(stagger(0.3, 1)).toBeGreaterThan(stagger(0.3, 0));
    for (const rank of [0, 0.5, 1]) { expect(stagger(0, rank)).toBe(0); expect(stagger(1, rank)).toBe(1); }
  });
});
