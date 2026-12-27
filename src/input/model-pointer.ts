import { addMeasure, frame, posed, select, viewer } from "../app/actions";
import * as state from "../app/state";
import type { Hit } from "../scene/picker";

const TURN = Math.PI * 1.15;     // radians for a drag across one screen height
const DOUBLE = 500;              // ms between two clicks on the same thing

const LINGER = 70;               // ms a hand must stay on another part before that one lights up

/** What a pointer does to the model. The mouse and the hands both use this, so they always agree. */
export class ModelPointer {
  private hit: Hit | null = null;
  private candidate = { link: null as string | null, since: 0 };
  private posing = false;
  private lastClick = { time: -Infinity, link: null as string | null };

  constructor(private kind: "mouse" | "hands") {}

  /** `loose` finds parts near the pointer too, for touch and hands. */
  hover(x: number, y: number, loose: boolean, time = 0): void {
    const link = viewer.pick(x, y, loose)?.link ?? null;
    if (link !== this.candidate.link) this.candidate = { link, since: time };
    if (this.kind === "mouse" || time - this.candidate.since >= LINGER) state.hovered.value = link;
  }
  leave(): void { state.hovered.value = null; }

  down(x: number, y: number, loose: boolean): void {
    viewer.rig.stop();
    viewer.rig.held = this.kind;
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
    if (tool === "move") viewer.rig.pan(dx, dy);
    else viewer.rig.turn(dx / innerHeight * TURN, dy / innerHeight * TURN);
  }

  /** Speeds are in pixels per second. */
  release(vx: number, vy: number): void {
    if ((vx || vy) && !this.posing && state.tool.value !== "move") viewer.rig.fling(vx / innerHeight * TURN, vy / innerHeight * TURN);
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
