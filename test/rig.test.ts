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

test("hands turn the model freely, past the poles", () => {
  const r = rig();
  r.look("front");
  settle(r);
  const side = Math.sign(r.camera.position.y);
  r.roll(0, Math.PI);
  settle(r);
  expect(new Vector3(0, 1, 0).applyQuaternion(r.camera.quaternion).z).toBeCloseTo(-1, 1);
  expect(Math.sign(r.camera.position.y)).toBe(-side);       // now seen from behind, upside down
});

test("the model follows the hands: right goes right, down goes down, and both hands tilt it", () => {
  const moved = (p: Vector3, x: number, y: number, z: number) => {
    const r = rig();
    r.look("front");
    settle(r);
    const before = onScreen(r, p);
    r.roll(x, y, z);
    settle(r);
    const after = onScreen(r, p);
    return { x: after.x - before.x, y: after.y - before.y };
  };
  const front = rig();
  front.look("front");
  settle(front);
  const near = box.getCenter(new Vector3()).addScaledVector(front.camera.position.clone().setZ(0).normalize(), 0.5);
  const right = new Vector3(1, 0, 0).applyQuaternion(front.camera.quaternion).add(box.getCenter(new Vector3()));
  expect(moved(near, 0.2, 0, 0).x).toBeGreaterThan(5);
  expect(moved(near, 0, 0.2, 0).y).toBeGreaterThan(5);
  expect(moved(right, 0, 0, 0.2).y).toBeLessThan(-5);       // counterclockwise lifts the right side
});

test("the model keeps its place on the screen while hands turn and zoom it", () => {
  const r = rig(), centre = box.getCenter(new Vector3());
  const home = onScreen(r, centre);
  r.slide(200, -80);
  settle(r);
  const before = onScreen(r, centre);
  expect(before.x - home.x).toBeCloseTo(200, 0);
  expect(before.y - home.y).toBeCloseTo(-80, 0);
  r.roll(0.8, 0.5, 0.3); r.grow(1.7);
  settle(r);
  const after = onScreen(r, centre);
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1);
});

test("the mouse brings the ground back to level without a jump", () => {
  const r = rig();
  r.roll(1.1, 0.7, 0.4);
  settle(r);
  const facing = r.camera.quaternion.clone();
  r.turn(0.001, 0);
  r.advance(1 / 240);
  expect(r.camera.quaternion.angleTo(facing)).toBeLessThan(0.3);
  settle(r);
  expect(new Vector3(1, 0, 0).applyQuaternion(r.camera.quaternion).z).toBeCloseTo(0, 5);
});

test("a throw keeps turning and fades out", () => {
  const r = rig(), before = r.camera.quaternion.clone();
  r.fling(6, 0);
  for (let i = 0; i < 30; i++) r.advance(1 / 60);
  expect(r.camera.quaternion.angleTo(before)).toBeGreaterThan(0.8);
  for (let i = 0; i < 200; i++) r.advance(1 / 60);
  expect(r.spinning).toBe(false);
});
