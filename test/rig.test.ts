import { Box3, Vector3 } from "three";
import { expect, test } from "vitest";
import { OrbitRig } from "../src/scene/rig";

const box = new Box3(new Vector3(-1, -0.5, 0), new Vector3(1, 0.5, 0.4));
function rig(cover = { left: 0, right: 0, top: 60, bottom: 76 }): OrbitRig {
  const made = new OrbitRig();
  made.reach = 1.2;
  made.resize(1440, 860, cover);
  made.frame(box, true);
  made.place();
  return made;
}
const onScreen = (r: OrbitRig, p: Vector3) => { const q = p.clone().project(r.camera); return { x: (q.x + 1) * 720, y: (1 - q.y) * 430 }; };
const settle = (r: OrbitRig) => { for (let i = 0; i < 300; i++) r.advance(1 / 60); };

test("framing fits the whole model between the panels and fills most of the space", () => {
  const r = rig({ left: 316, right: 0, top: 60, bottom: 76 }), xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < 8; i++) { const p = onScreen(r, new Vector3(i & 1 ? 1 : -1, i & 2 ? 0.5 : -0.5, i & 4 ? 0.4 : 0)); xs.push(p.x); ys.push(p.y); }
  expect(Math.min(...xs)).toBeGreaterThan(316);
  expect(Math.max(...xs)).toBeLessThan(1440);
  expect(Math.min(...ys)).toBeGreaterThan(60);
  expect(Math.max(...ys)).toBeLessThan(860 - 76);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.6 * (1440 - 316));
});

test("zooming keeps the point under the pointer in place", () => {
  const r = rig(), p = new Vector3(0.6, 0.1, 0.2);
  const at = onScreen(r, p);
  r.zoom(1.6, at.x, at.y);
  settle(r);
  const after = onScreen(r, p);
  expect(Math.hypot(after.x - at.x, after.y - at.y)).toBeLessThan(40);
});

test("panning moves the model by as many pixels as the pointer", () => {
  const r = rig(), centre = box.getCenter(new Vector3()), before = onScreen(r, centre);
  r.pan(120, -50);
  settle(r);
  const after = onScreen(r, centre);
  expect(after.x - before.x).toBeCloseTo(120, 0);
  expect(after.y - before.y).toBeCloseTo(-50, 0);
});
