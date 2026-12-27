import { expect, test } from "vitest";
import { noise } from "./sim-hand";
import { Dwell, FILL, WAIT } from "../src/input/hands/dwell";

const FRAME = 1000 / 30, FULL = WAIT + FILL + 2 * FRAME;
/** Points at things for a while each, and collects what gets chosen. */
function pointer() {
  const dwell = new Dwell(), chosen: unknown[] = [];
  let time = 1000;
  const at = (target: unknown, ms: number, x = 0) => {
    for (let end = time + ms; time < end;) { time += FRAME; if (dwell.update(target, { x, y: 0 }, time)) chosen.push(target); }
  };
  return { dwell, chosen, at };
}

test("chooses what the finger stays on, once, when the circle is full", () => {
  const { dwell, chosen, at } = pointer();
  at("motor", WAIT);
  expect(dwell.progress).toBe(0);
  at("motor", FILL / 2);
  expect(dwell.progress).toBeCloseTo(0.5, 1);
  expect(chosen).toEqual([]);
  at("motor", 10_000);
  expect(chosen).toEqual(["motor"]);
});

test("passing over things, or pointing at nothing, chooses nothing", () => {
  const { chosen, at } = pointer();
  for (let i = 0; i < 20; i++) at(`part ${i}`, WAIT, i * 50);
  at(null, 5000);
  expect(chosen).toEqual([]);
});

test("a short slip keeps the circle, and a longer one starts it again", () => {
  const { dwell, chosen, at } = pointer();
  at("screw", FULL * 0.7);
  at("plate", 100, 30);
  at("screw", FULL * 0.35);
  expect(chosen).toEqual(["screw"]);
  dwell.reset();
  at("screw", FULL * 0.7);
  at("plate", 400, 30);
  at("screw", FULL * 0.35);
  expect(chosen).toEqual(["screw"]);
});

test("does not choose what appears under a finger that has not moved", () => {
  const { chosen, at } = pointer();
  at("hide camera", FULL);
  at("show camera", 5000, 10);
  expect(chosen).toEqual(["hide camera"]);
  at("show camera", FULL, 60);
  expect(chosen).toEqual(["hide camera", "show camera"]);
});

test("the same button works again after leaving it", () => {
  const { chosen, at } = pointer();
  at("guide", FULL);
  at(null, 400, 100);
  at("guide", FULL, 100);
  expect(chosen).toEqual(["guide", "guide"]);
});

test("a trembling finger can choose a screw about as small as its tremble", () => {
  let slowest = 0, right = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const dwell = new Dwell(), random = noise(seed);
    let time = 0, x = 0, y = 0, chosen: unknown = null;
    while (!chosen && time < 10_000) {
      time += FRAME;
      x += -0.3 * x + 1.4 * random(); y += -0.3 * y + 1.4 * random();     // wanders about 2 px around the middle
      if (dwell.update(Math.hypot(x, y) < 3.5 ? "screw" : "plate", { x, y }, time)) chosen = dwell.target;
    }
    if (chosen === "screw") right++;
    slowest = Math.max(slowest, time);
  }
  expect(right).toBeGreaterThan(190);
  expect(slowest).toBeLessThan(4000);
});

test("moving on to the part next to it lets the first one go", () => {
  const { dwell, chosen, at } = pointer();
  at("screw", FULL * 0.5);
  at("plate", 1000, 10);
  expect(dwell.target).toBe("plate");
  at("plate", FULL, 10);
  expect(chosen).toEqual(["plate"]);
});
