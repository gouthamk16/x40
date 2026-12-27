import { Mesh, MeshBasicMaterial, Plane, Vector3, type Material } from "three";
import type { MeshLibrary } from "../formats/meshes";
import type { RobotModel } from "../formats/model";
import { asCollision, centreOfMass, FrameMarks, JointMark, MassMarks, Tint } from "./marks";
import { Outline } from "./outline";
import { Picker, type Hit } from "./picker";
import { JointDrag } from "./posing";
import { OrbitRig, type ViewName } from "./rig";
import { RobotScene } from "./robot";
import { ShapeFactory } from "./shapes";
import { Stage } from "./stage";

export interface Cover { left: number; right: number; top: number; bottom: number }
export interface Cut { axis: "x" | "y" | "z"; at: number; flip: boolean }
export interface Marks { grid: boolean; frames: boolean; mass: boolean; collisions: boolean }
export interface Colors { accent: string; hover: string; dark: boolean }

const SLOW_FRAME = 1 / 38;     // seconds: below this rate the picture gets coarser while moving
const EXPLODE_SETTLE = 11;     // per second

/** Everything the interface can ask of the 3D view. Mouse, keyboard and hands all go through here. */
export class Viewer {
  readonly rig = new OrbitRig();
  robot: RobotScene | null = null;
  /** Called after each drawn frame, for labels that follow the model. */
  onDraw: () => void = () => undefined;

  private readonly stage: Stage;
  private readonly planes: Plane[] = [];
  private readonly picker: Picker;
  private readonly outline = new Outline();
  private readonly tint = new Tint(0.3);
  private readonly jointMark = new JointMark();
  private readonly frameMarks = new FrameMarks();
  private readonly massMarks = new MassMarks();
  private readonly ghost = new MeshBasicMaterial({ color: "#8b9099", transparent: true, opacity: 0.07, depthWrite: false });
  private readonly solid = new Map<Mesh, Material | Material[]>();
  private hidden = new Set<string>();
  private isolated: Set<string> | null = null;
  private marks: Marks = { grid: true, frames: false, mass: false, collisions: false };
  private hovered: string | null = null;
  private selected: string | null = null;
  private exploded = { now: 0, want: 0 };
  private drag: JointDrag | null = null;
  private size = { width: 1, height: 1 };
  private ratio = 1;
  private pace = 1 / 60;
  private dirty = true;

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas);
    this.stage.scene.add(this.massMarks.group);
    this.picker = new Picker(this.rig.camera, this.planes);
    this.outline.clip(this.planes);
    this.tint.clip(this.planes);
    this.ghost.clippingPlanes = this.planes;
  }

  // --- model ---
  async load(model: RobotModel, meshes: MeshLibrary, progress: (done: number) => void): Promise<void> {
    const robot = await RobotScene.build(model, new ShapeFactory(meshes, this.planes), progress);
    this.clear();
    this.robot = robot;
    this.stage.scene.add(robot.root);
    const around = robot.bounds();
    this.rig.reach = around.radius || 1;
    this.stage.ground(around, robot.box().min.z);
    this.rig.look("corner");
    this.rig.frame(robot.box(), true);
    this.rig.place();
    this.setMarks(this.marks);
    this.changed();
  }
  clear(): void {
    this.hover(null); this.select(null); this.setCut(null);
    this.frameMarks.show(null, 0);
    this.massMarks.group.clear();
    this.solid.clear(); this.hidden.clear(); this.isolated = null;
    this.exploded = { now: 0, want: 0 };
    this.robot?.dispose();
    this.robot = null;
  }

  // --- view ---
  resize(width: number, height: number, ratio: number, cover: Cover): void {
    this.size = { width, height };
    this.ratio = Math.min(2, ratio);
    this.stage.renderer.setPixelRatio(this.ratio);
    this.stage.renderer.setSize(width, height, false);
    this.rig.resize(width, height, cover);
    this.rig.place();
    this.dirty = true;
  }
  look(name: ViewName): void { this.rig.look(name); this.frame(); }
  /** Brings one link, or the whole model, into view. */
  frame(link: string | null = null): void {
    if (!this.robot) return;
    const box = this.robot.box(link ?? undefined);
    this.rig.frame(link ? box.expandByScalar(Math.max(box.getSize(new Vector3()).length() * 0.2, this.rig.reach * 0.04)) : box);
  }

  // --- parts ---
  pick(x: number, y: number, loose = false): Hit | null {
    return this.robot && this.picker.pick(this.robot, x, y, this.size, loose, link => this.isSolid(link));
  }
  private isSolid(link: string): boolean { return !this.hidden.has(link) && (!this.isolated || this.isolated.has(link)); }

  hover(link: string | null): void {
    if (link === this.hovered) return;
    this.hovered = link;
    this.outline.put("hovered", link && link !== this.selected ? this.robot?.nodes.get(link) ?? null : null);
    this.dirty = true;
  }
  select(link: string | null): void {
    this.selected = link;
    this.hovered = null;
    const node = link ? this.robot?.nodes.get(link) ?? null : null;
    this.outline.put("hovered", null);
    this.outline.put("selected", node);
    this.tint.put(node);
    this.markJoint();
    this.dirty = true;
  }
  private markJoint(): void {
    const joint = this.selected && this.robot ? this.robot.driver(this.selected) : null;
    this.jointMark.show(this.robot, joint, this.rig.reach * 0.22);
  }
  setVisibility(hidden: Set<string>, isolated: Set<string> | null): void {
    this.hidden = hidden; this.isolated = isolated;
    for (const [name, node] of this.robot?.nodes ?? []) {
      const ghostly = isolated !== null && !isolated.has(name);
      node.visuals.forEach(v => { v.visible = !hidden.has(name); });
      for (const mesh of node.meshes) {
        if (!this.solid.has(mesh)) this.solid.set(mesh, mesh.material);
        mesh.material = ghostly ? this.ghost : this.solid.get(mesh)!;
        mesh.castShadow = !ghostly;
      }
    }
    this.changed();
  }

  // --- joints and exploding ---
  setJoint(name: string, value: number): void { this.robot?.setJoint(name, value); this.posed(); }
  setPose(values: Record<string, number>): void { this.robot?.pose(values); this.posed(); }
  private posed(): void { this.markJoint(); this.changed(); }

  startPosing(hit: Hit): string | null {
    this.drag = this.robot && JointDrag.start(this.robot, hit.link, hit.point);
    return this.drag?.joint.name ?? null;
  }
  poseTo(x: number, y: number): void {
    this.drag?.to(x, y, this.rig.camera, this.size);
    this.posed();
  }
  endPosing(): void { this.drag = null; }

  explode(amount: number): void { this.exploded.want = Math.min(1, Math.max(0, amount)); }
  private advanceExplode(dt: number): void {
    const { now, want } = this.exploded;
    if (now === want || !this.robot) return;
    const before = this.robot.bounds();
    this.exploded.now = Math.abs(want - now) < 1e-3 ? want : now + (want - now) * (1 - Math.exp(-EXPLODE_SETTLE * dt));
    this.robot.explode(this.exploded.now);
    const after = this.robot.bounds();
    // The camera backs off as the model grows, so opening it out never pushes parts off the screen.
    if (before.radius > 0 && !this.rig.isClose) this.rig.follow(after.center.clone().sub(before.center), after.radius / before.radius);
    this.stage.floor(this.robot.box().min.z);
    this.changed();
  }

  // --- extras ---
  setMarks(marks: Marks): void {
    this.marks = marks;
    this.stage.showGrid(marks.grid);
    this.frameMarks.show(marks.frames ? this.robot : null, this.rig.reach * 0.1);
    this.massMarks.group.visible = marks.mass;
    void this.robot?.showCollisions(marks.collisions, asCollision).then(() => this.changed());
    this.changed();
  }
  setCut(cut: Cut | null): void {
    this.planes.length = 0;
    if (cut && this.robot) {
      const box = this.robot.box(), axis = cut.axis, sign = cut.flip ? 1 : -1;
      const at = box.min[axis] + (box.max[axis] - box.min[axis]) * cut.at;
      this.planes.push(new Plane(new Vector3(axis === "x" ? sign : 0, axis === "y" ? sign : 0, axis === "z" ? sign : 0), -sign * at));
    }
    this.changed();
  }
  centreOfMass(): { at: Vector3; mass: number } | null { return this.robot && centreOfMass(this.robot); }
  setColors({ accent, hover, dark }: Colors): void {
    this.outline.colors(accent, hover); this.tint.color(accent);
    this.jointMark.color(accent); this.massMarks.color(accent);
    this.stage.setTheme(dark);
    this.dirty = true;
  }

  /** Where a point in space is on screen, in pixels. */
  project(point: Vector3): { x: number; y: number } {
    const p = point.clone().project(this.rig.camera);
    return { x: (p.x + 1) / 2 * this.size.width, y: (1 - p.y) / 2 * this.size.height };
  }

  async snapshot(background: string | null): Promise<Blob> {
    const { renderer, scene } = this.stage, before = scene.background;
    this.outline.put("hovered", null);
    renderer.setPixelRatio(Math.max(2, this.ratio));
    this.render();
    const { width, height } = renderer.domElement, sheet = new OffscreenCanvas(width, height), ink = sheet.getContext("2d")!;
    if (background) { ink.fillStyle = background; ink.fillRect(0, 0, width, height); }
    ink.drawImage(renderer.domElement, 0, 0);
    scene.background = before;
    renderer.setPixelRatio(this.ratio);
    this.dirty = true;
    return sheet.convertToBlob({ type: "image/png" });
  }

  // --- drawing ---
  private changed(): void {
    if (this.marks.mass && this.robot) this.massMarks.update(this.robot, this.rig.reach * 0.09);
    this.stage.shadowsChanged();
    this.dirty = true;
  }
  /** Moves everything on by dt seconds, and draws only if something changed. */
  advance(dt: number): boolean {
    this.advanceExplode(dt);
    const moving = this.rig.advance(dt);
    this.adaptDetail(dt, moving);
    if (!moving && !this.dirty) return false;
    this.dirty = false;
    this.stage.seenFrom(this.rig.camera.position);
    this.render();
    this.onDraw();
    return true;
  }
  private render(): void {
    this.stage.renderer.render(this.stage.scene, this.rig.camera);
    this.outline.draw(this.stage.renderer, this.stage.scene, this.rig.camera);
  }
  /** Heavy models get fewer pixels while they move, and full sharpness once they stop. */
  private adaptDetail(dt: number, moving: boolean): void {
    this.pace += (dt - this.pace) * 0.08;
    const renderer = this.stage.renderer, wanted = moving && this.pace > SLOW_FRAME ? Math.max(1, this.ratio * 0.6) : moving ? renderer.getPixelRatio() : this.ratio;
    if (Math.abs(renderer.getPixelRatio() - wanted) < 0.01) return;
    renderer.setPixelRatio(wanted);
    this.dirty = true;
  }
}
