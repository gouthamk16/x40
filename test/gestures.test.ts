import { describe, expect, it } from "vitest";
import { Gestures, type GestureEvent, type HandFrame } from "../src/input/hands/gestures";
import { measure, poseOf } from "../src/input/hands/hand";
import { fromCamera, toScreen } from "../src/input/hands/reach";
import { CAMERA_ASPECT, noise, simHand, type SimHand, type SimPose } from "./sim-hand";

const FRAME = 1000 / 30, SCREEN = 16 / 9;

/** Plays a script of hands at camera speed and collects what the app would receive. */
class Player {
  readonly gestures = new Gestures();
  readonly events: GestureEvent[] = [];
  readonly frames: HandFrame[] = [];
  private time = 1000;
  constructor(private random = noise(7), private jitter = 0.002) {}

  play(ms: number, hands: (k: number) => SimHand[]): this {
    const steps = Math.max(1, Math.round(ms / FRAME));
    for (let i = 1; i <= steps; i++) {
      this.time += FRAME;
      const frame = this.gestures.update(hands(i / steps).map(h => simHand(h, this.random, this.jitter)), this.time, SCREEN, CAMERA_ASPECT);
      this.frames.push(frame);
      this.events.push(...frame.events);
    }
    return this;
  }
  close(at: Omit<SimHand, "pose">, ms = 130): this { return this.play(ms, k => [{ ...at, pose: "relaxed", towards: "pinch", mix: k }]); }
  open(at: Omit<SimHand, "pose">, ms = 130): this { return this.play(ms, k => [{ ...at, pose: "pinch", towards: "relaxed", mix: k }]); }
  types(): string[] { return this.events.map(e => e.type).filter((t, i, all) => t !== all[i - 1]); }
  sum(type: "drag" | "zoom" | "move", key: "dx" | "dy"): number { return this.events.reduce((n, e) => (e.type === type ? n + (e as { dx: number; dy: number })[key] : n), 0); }
}
const still = (x: number, y: number, pose: SimPose = "relaxed") => () => [{ x, y, pose }];

describe("hand poses", () => {
  it.each([["relaxed", "point"], ["pinch", "pinch"], ["fist", "fist"], ["palm", "point"]] as const)("reads a %s hand as %s", (pose, expected) => {
    const shape = measure(simHand({ x: 0.5, y: 0.5, pose }, noise(1)), CAMERA_ASPECT);
    expect(poseOf(shape, "point")).toBe(expected);
  });
});

describe("one hand", () => {
  it("clicks on a quick pinch, once, without dragging", () => {
    const p = new Player().play(400, still(0.5, 0.5)).close({ x: 0.5, y: 0.5 }).play(120, still(0.5, 0.5, "pinch")).open({ x: 0.5, y: 0.5 }).play(300, still(0.5, 0.5));
    expect(p.types()).toEqual(["down", "up"]);
    expect(p.events.at(-1)).toMatchObject({ type: "up", tap: true });
  });

  it("presses where it was pointing, not where the fingers closed", () => {
    const p = new Player().play(600, still(0.5, 0.5));
    const aimed = p.frames.at(-1)!.cursors[0]!.at;
    p.close({ x: 0.5, y: 0.5 }).play(100, still(0.5, 0.5, "pinch"));
    const down = p.events.find(e => e.type === "down")!;
    expect(Math.hypot((down.at.x - aimed.x) * SCREEN, down.at.y - aimed.y)).toBeLessThan(0.03);
  });

  it("drags with a pinch, in the direction the hand moves", () => {
    const p = new Player().play(300, still(0.4, 0.5)).close({ x: 0.4, y: 0.5 }).play(500, k => [{ x: 0.4 + 0.12 * k, y: 0.5, pose: "pinch" }]).play(200, still(0.52, 0.5, "pinch")).open({ x: 0.52, y: 0.5 }).play(200, still(0.52, 0.5));
    expect(p.types()).toEqual(["down", "drag", "up"]);
    expect(p.sum("drag", "dx")).toBeGreaterThan(0.2);
    expect(Math.abs(p.sum("drag", "dy"))).toBeLessThan(0.03);
    expect(p.events.at(-1)).toMatchObject({ tap: false, vx: 0, vy: 0 });
  });

  it("throws only when released while moving", () => {
    const p = new Player().play(300, still(0.35, 0.5)).close({ x: 0.35, y: 0.5 }).play(400, k => [{ x: 0.35 + 0.2 * k, y: 0.5, pose: "pinch" }]).play(130, k => [{ x: 0.55 + 0.05 * k, y: 0.5, pose: "pinch", towards: "relaxed", mix: k }]).play(100, still(0.6, 0.5));
    expect((p.events.find(e => e.type === "up") as { vx: number }).vx).toBeGreaterThan(0.5);
  });

  it("never acts on an open hand, however it moves", () => {
    const wander = (k: number) => [{ x: 0.5 + 0.2 * Math.sin(k * 9), y: 0.5 + 0.15 * Math.cos(k * 7), pose: "relaxed" as const }];
    expect(new Player().play(3000, wander).events).toEqual([]);
  });

  it("moves the model with a fist, and never clicks or throws on the way there", () => {
    const p = new Player().play(400, still(0.4, 0.5)).play(300, k => [{ x: 0.4, y: 0.5, pose: "relaxed", towards: "fist", mix: k }]).play(600, k => [{ x: 0.4 + 0.15 * k, y: 0.5, pose: "fist" }]);
    expect(p.types()).not.toContain("up");
    expect(p.sum("move", "dx")).toBeGreaterThan(0.25);
    expect(Math.hypot(p.sum("drag", "dx"), p.sum("drag", "dy"))).toBeLessThan(0.06);
  });

  it("keeps hold through a short dropout and lets go without a click when the hand leaves", () => {
    const drag = (from: number, to: number) => (k: number) => [{ x: from + (to - from) * k, y: 0.5, pose: "pinch" as const }];
    const p = new Player().play(300, still(0.4, 0.5)).close({ x: 0.4, y: 0.5 }).play(300, drag(0.4, 0.48)).play(130, () => []).play(300, drag(0.5, 0.55));
    expect(p.types()).toEqual(["down", "drag"]);
    p.play(500, () => []);
    expect(p.types()).toEqual(["down", "drag", "cancel"]);
  });

  it("stays steady while the hand is still", () => {
    const p = new Player(noise(3), 0.0025).play(3000, still(0.5, 0.5));
    const xs = p.frames.slice(45).map(f => f.cursors[0]!.at.x * SCREEN), mean = xs.reduce((a, b) => a + b) / xs.length;
    const wobble = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length);
    expect(wobble).toBeLessThan(0.004);        // under 4 pixels on a 1000 pixel tall window
  });

  it("follows a fast hand within two camera frames", () => {
    const frames = new Player(noise(3), 0).play(500, still(0.35, 0.5)).play(500, k => [{ x: 0.35 + 0.25 * k, y: 0.5, pose: "relaxed" }]).play(600, still(0.6, 0.5)).frames;
    const from = frames[14]!.cursors[0]!.at.x, to = frames.at(-1)!.cursors[0]!.at.x;
    const crossed = frames.slice(15).findIndex(f => f.cursors[0]!.at.x > (from + to) / 2) + 1;
    expect(crossed - 15 / 2).toBeLessThanOrEqual(2);
  });

  it("points at the same place after the hand has been at the edges, near and far", () => {
    const at = (x: number, y: number, size = 0.32) => () => [{ x, y, pose: "relaxed" as const, size }];
    const p = new Player(noise(3), 0).play(600, at(0.5, 0.5)), before = p.frames.at(-1)!.cursors[0]!.at;
    p.play(400, k => [{ x: 0.5 + 0.45 * k, y: 0.5 - 0.4 * k, pose: "relaxed" }]).play(300, at(0.95, 0.1)).play(400, k => [{ x: 0.95 - 0.45 * k, y: 0.1 + 0.4 * k, pose: "relaxed" }]).play(600, at(0.5, 0.5));
    const after = p.frames.at(-1)!.cursors[0]!.at;
    expect(Math.hypot((after.x - before.x) * SCREEN, after.y - before.y)).toBeLessThan(0.01);
  });

  it("points with the tip of the index finger", () => {
    const hand = { x: 0.5, y: 0.5, pose: "relaxed" as const }, tip = simHand(hand, noise(1), 0).landmarks[8]!;
    const { at } = new Player(noise(3), 0).play(400, () => [hand]).frames.at(-1)!.cursors[0]!, goal = toScreen(fromCamera(tip, CAMERA_ASPECT), CAMERA_ASPECT);
    expect(Math.hypot(at.x - goal.x, at.y - goal.y)).toBeLessThan(0.01);
  });

  it("does not take relaxed fingers for a pinch, and lets go as soon as they part", () => {
    const loose = { x: 0.5, y: 0.5, pose: "relaxed" as const, towards: "pinch" as const };
    const p = new Player().play(500, still(0.5, 0.5)).play(2000, k => [{ ...loose, mix: 0.72 + 0.04 * Math.sin(k * 20) }]);
    expect(p.events).toEqual([]);
    p.play(100, k => [{ ...loose, mix: 0.76 + 0.24 * k }]).play(300, still(0.5, 0.5, "pinch"));
    expect(p.frames.at(-1)!.cursors[0]!.pinched).toBe(true);
    p.play(100, k => [{ ...loose, mix: 1 - 0.24 * k }]).play(200, () => [{ ...loose, mix: 0.76 }]);
    expect(p.frames.at(-1)!.cursors[0]!.pinched).toBe(false);
  });

  it("does not start in a pinch when a hand comes into view", () => {
    expect(new Player().play(1000, still(0.5, 0.5, "pinch")).events).toEqual([]);
  });

  it("ignores people in the background", () => {
    const p = new Player().play(500, () => [{ x: 0.5, y: 0.5, pose: "pinch", size: 0.08 }]);
    expect(p.events).toEqual([]);
    expect(p.frames.at(-1)!.tooFar).toBe(true);
  });
});

describe("two hands", () => {
  const pair = (gap: number, pose: SimPose, towards = pose, mix = 0): SimHand[] => [{ x: 0.5 - gap / 2, y: 0.5, pose, towards, mix, size: 0.26, mirror: true }, { x: 0.5 + gap / 2, y: 0.5, pose, towards, mix, size: 0.26 }];

  it("zooms with a pinch in each hand and does not click or drag afterwards", () => {
    const p = new Player().play(300, () => pair(0.3, "relaxed")).play(130, k => pair(0.3, "relaxed", "pinch", k)).play(500, k => pair(0.3 + 0.3 * k, "pinch"))
      .play(130, k => [{ ...pair(0.6, "pinch")[0]! }, { ...pair(0.6, "pinch", "relaxed", k)[1]! }]).play(300, () => [pair(0.6, "pinch")[0]!, pair(0.6, "relaxed")[1]!]);
    const factor = p.events.reduce((f, e) => (e.type === "zoom" ? f * e.factor : f), 1);
    expect(factor).toBeGreaterThan(1.5);
    expect(p.types().filter(t => t === "drag" || t === "up")).toEqual([]);
  });

  const blast = (from: number, to: number, ms: number) => (p: Player) => p.play(400, () => pair(from, "relaxed")).play(ms, k => pair(from + (to - from) * k, "relaxed")).play(500, () => pair(to, "relaxed"));
  const exploded = (p: Player, start = 0) => p.events.reduce((n, e) => (e.type === "explode" ? n + e.by : e.type === "burst" ? e.to : n), start);

  it("bursts the model when two open hands fling apart, and rebuilds it when they come together", () => {
    const p = new Player();
    blast(0.25, 0.7, 250)(p);
    expect(exploded(p)).toBe(1);
    p.gestures.exploded = 1;
    p.events.length = 0;
    p.play(900, () => pair(0.7, "relaxed")).play(300, k => pair(0.7 - 0.4 * k, "relaxed"));
    expect(exploded(p, 1)).toBe(0);
  });

  it("follows slow hands, and stays where they stop", () => {
    const p = new Player();
    blast(0.3, 0.5, 900)(p);
    expect(exploded(p)).toBeGreaterThan(0.25);
    expect(exploded(p)).toBeLessThan(0.7);
    expect(p.events.some(e => e.type === "burst")).toBe(false);
  });

  it("does not undo a blast when the hands relax or drop afterwards", () => {
    const p = new Player();
    blast(0.25, 0.7, 250)(p);
    p.gestures.exploded = 1;
    p.events.length = 0;
    p.play(500, k => pair(0.7 - 0.1 * k, "relaxed")).play(400, k => pair(0.6 - 0.1 * k, "relaxed").map(h => ({ ...h, y: 0.5 + 0.4 * k })));
    expect(exploded(p, 1)).toBe(1);
  });

  it("does nothing when two open hands drift, move together, or only one of them waves", () => {
    const drift = new Player().play(4000, k => pair(0.4 + 0.03 * Math.sin(k * 12), "relaxed"));
    const together = new Player().play(2000, k => pair(0.4, "relaxed").map(h => ({ ...h, x: h.x + 0.15 * Math.sin(k * 12) })));
    const wave = new Player().play(2000, k => pair(0.4, "relaxed").map((h, i) => (i ? { ...h, x: h.x + 0.12 * Math.sin(k * 12) } : h)));
    for (const p of [drift, together, wave]) expect(p.events).toEqual([]);
  });
});
