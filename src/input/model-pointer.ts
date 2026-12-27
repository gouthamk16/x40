import { addMeasure, frame, posed, select, viewer } from "../app/actions";
import * as state from "../app/state";
import type { Hit } from "../scene/picker";

/** Radians for a drag across one screen height. */
const TURN = { mouse: Math.PI * 1.15, hands: 4.2 };
const DOUBLE = 500;              // ms between two clicks on the same thing

/** What a pointer does to the model. The mouse and the hands both use this, so they always agree. */
export class ModelPointer {
  private hit: Hit | null = null;
  private posing = false;
  private lastClick = { time: -Infinity, link: null as string | null };

  constructor(private kind: "mouse" | "hands") {}

  /** `loose` finds parts near the pointer too, for touch and hands. */
  hover(x: number, y: number, loose: boolean): void { state.hovered.value = viewer.pick(x, y, loose)?.link ?? null; }
  leave(): void { state.hovered.value = null; }

  down(x: number, y: number, loose: boolean): void {
    viewer.rig.stop();
    this.hit = viewer.pick(x, y, loose);
    state.touching.value = true;
  }

  /** `dx` and `dy` are pixels since the last call. `tool` may differ from the dock, for shortcuts. */
  drag(x: number, y: number, dx: number, dy: number, tool = state.tool.value): void {
    this.leave();
    if (tool === "pose" && this.hit) {
      if (!this.posing) {
        this.posing = true;
        select(this.hit.link);
        if (!viewer.startPosing(this.hit)) this.posing = false;
      }
      if (this.posing) { viewer.poseTo(x, y); posed(); return; }
    }
    const { rig } = viewer, k = TURN[this.kind] / innerHeight;
    if (this.kind === "hands") tool === "move" ? rig.slide(dx, dy) : rig.roll(dx * k, dy * k);
    else tool === "move" ? rig.pan(dx, dy) : rig.turn(dx * k, dy * k);
  }

  /** Lets go. With a speed, in pixels per second, the model keeps turning. */
  release(vx: number, vy: number): void {
    if ((vx || vy) && !this.posing && state.tool.value !== "move") viewer.rig.fling(vx / innerHeight * TURN[this.kind], vy / innerHeight * TURN[this.kind]);
    this.cancel();
  }
  cancel(): void {
    if (this.posing) viewer.endPosing();
    this.posing = false; this.hit = null;
    state.touching.value = false;
  }

  click(time: number): void {
    const { hit } = this, link = hit?.link ?? null;
    this.cancel();
    if (state.tool.value === "measure") { if (hit) addMeasure(hit.point); return; }
    if (time - this.lastClick.time < DOUBLE && this.lastClick.link === link) { frame(link); this.lastClick.time = -Infinity; return; }
    this.lastClick = { time, link };
    select(link);
  }
}
