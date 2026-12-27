import { viewer } from "../../app/actions";
import * as state from "../../app/state";
import { ModelPointer } from "../model-pointer";
import { finishStep } from "./lesson";
import { Gestures, type Cursor, type GestureEvent, type HandFrame } from "./gestures";
import { isSlider, letGo, press, scrollerOf, slide, targetAt, type PageTarget } from "./page-target";
import { HandTracker, type Reading } from "./tracker";

const NOBODY = 3500;        // ms without a hand before saying so
const SLOW = 11;            // detections a second below which it feels sluggish
const MOUSE_WINS = 900;     // ms after the mouse moves in which hands do not highlight

const RESUME = "x40-hands", RESUME_WITHIN = 120_000;

const PROBLEMS: Record<string, string> = {
  NotAllowedError: "The camera is blocked. Allow it for this page in your browser's address bar, then try again.",
  NotFoundError: "No camera was found. Plug one in, or keep using the mouse.",
  NotReadableError: "Another app is using the camera. Close it and try again.",
};

export interface ShownCursor { id: number; x: number; y: number; closing: number; pinched: boolean; onControl: boolean }
/** Read by the cursor layer on every frame. Kept out of signals, which would redraw the page 60 times a second. */
export const shown: { cursors: ShownCursor[]; hold: number; hands: Gestures["hands"] } = { cursors: [], hold: 0, hands: [] };

/** Connects the camera to the model and the page. */
class HandControl {
  private gestures = new Gestures();
  private tracker: HandTracker | null = null;
  private pointer = new ModelPointer();
  private grabbed: PageTarget | null = null;
  private lastSeen = 0;
  private mouseMoved = -Infinity;

  constructor() { addEventListener("pointermove", e => { if (e.pointerType === "mouse" && e.isTrusted) this.mouseMoved = performance.now(); }, true); }

  async start(video: HTMLVideoElement, resuming = false): Promise<void> {
    if (state.hands.value.kind !== "off") return;
    state.notice.value = null;
    state.hands.value = { kind: "starting", done: 0 };
    if (!resuming) sessionStorage.setItem(RESUME, String(Date.now()));
    this.tracker ??= new HandTracker(video, r => this.read(r), e => this.stopped(e));
    try {
      await this.tracker.start(done => { state.hands.value = { kind: "starting", done }; });
      this.gestures.reach.sensitivity = state.sensitivity.value;
      this.lastSeen = performance.now();
      state.hands.value = { kind: "on" };
      sessionStorage.removeItem(RESUME);
      if (state.stored("taught", "") !== "yes" && state.phase.value.kind === "ready") state.lesson.value = 0;
    } catch (error) { this.stop(); this.complain(error); }
  }
  /** Some hosts refuse the camera once, ask the person, and reload the page. This carries on from there, once. */
  resume(video: HTMLVideoElement): void {
    const asked = Number(sessionStorage.getItem(RESUME) ?? 0);
    sessionStorage.removeItem(RESUME);
    if (Date.now() - asked < RESUME_WITHIN) void this.start(video, true);
  }
  stop(): void {
    this.tracker?.stop();
    this.gestures.reset();
    this.release();
    this.unmark();
    this.pointer.leave();
    Object.assign(shown, { cursors: [], hold: 0, hands: [] });
    state.hands.value = { kind: "off" }; state.handMode.value = "idle"; state.handHint.value = null; state.lesson.value = null;
  }
  private stopped(error: Error): void { this.stop(); this.complain(error); }
  private complain(error: unknown): void {
    console.error(error);
    const name = error instanceof Error ? error.name : "";
    state.notice.value = { bad: true, text: PROBLEMS[name] ?? `Hand tracking stopped: ${error instanceof Error ? error.message : error}. The mouse still works.` };
  }
  setSensitivity(value: number): void { state.sensitivity.value = value; this.gestures.reach.sensitivity = value; state.store("sensitivity", String(value)); }

  private read({ hands, time }: Reading): void {
    const { video } = this.tracker!;
    const frame = this.gestures.update(hands, time, innerWidth / innerHeight, video.videoWidth / video.videoHeight || 4 / 3);
    if (hands.length) this.lastSeen = time;
    for (const event of frame.events) this.act(event, time);
    if (frame.mode === "point") this.point(frame.cursors[0]!);
    else { this.unmark(); if (frame.mode === "idle") this.pointer.leave(); }
    state.handMode.value = frame.mode;
    state.handHint.value = this.hint(frame, time);
    Object.assign(shown, { cursors: frame.cursors.map(c => this.place(c, frame)), hold: frame.hold, hands: this.gestures.hands });
  }

  private act(event: GestureEvent, time: number): void {
    switch (event.type) {
      case "down": return this.down(...px(event.at));
      case "drag": return this.drag(...px(event.at), event.dx * innerHeight, event.dy * innerHeight);
      case "up": return this.up(event.tap, event.vx * innerHeight, event.vy * innerHeight, time);
      case "cancel": return this.release();
      case "zoom": {
        const [x, y] = px(event.at);
        viewer.rig.zoom(event.factor, x, y);
        viewer.rig.pan(event.dx * innerHeight, event.dy * innerHeight);
        finishStep("zoom", Math.abs(Math.log(event.factor)));
        return;
      }
      case "explode": state.exploded.value = Math.min(1, Math.max(0, state.exploded.value + event.by));
    }
  }
  private down(x: number, y: number): void {
    this.grabbed = targetAt(x, y);
    if (!this.grabbed) this.pointer.down(x, y, true);
  }
  private drag(x: number, y: number, dx: number, dy: number): void {
    const element = this.grabbed?.element;
    if (!element) { this.pointer.drag(x, y, dx, dy); finishStep("turn", Math.hypot(dx, dy) / innerHeight); return; }
    if (isSlider(element)) slide(element, dx); else scrollerOf(element)?.scrollBy(0, -dy);
  }
  private up(tap: boolean, vx: number, vy: number, time: number): void {
    if (this.grabbed) { if (tap) press(this.grabbed); this.release(); }
    else if (tap) { this.pointer.click(time); if (state.selected.value) finishStep("pick", 1); }
    else this.pointer.release(vx, vy);
  }
  private release(): void {
    if (this.grabbed) letGo(this.grabbed.element);
    this.grabbed = null;
    this.pointer.cancel();
  }

  private unmark(except?: Element): void {
    document.querySelectorAll("[data-pointed]").forEach(e => { if (e !== except) e.removeAttribute("data-pointed"); });
  }
  private point(cursor: Cursor): void {
    if (performance.now() - this.mouseMoved < MOUSE_WINS) return;
    const [x, y] = px(cursor.at), target = targetAt(x, y);
    this.unmark(target?.element);
    target?.element.setAttribute("data-pointed", "");
    if (target) this.pointer.leave(); else this.pointer.hover(x, y, true);
  }
  private place(cursor: Cursor, frame: HandFrame): ShownCursor {
    const [x, y] = px(cursor.at), target = frame.mode === "point" ? targetAt(x, y) : null;
    return { id: cursor.id, x: target?.at.x ?? x, y: target?.at.y ?? y, closing: cursor.closing, pinched: cursor.pinched, onControl: !!target };
  }

  private hint(frame: HandFrame, time: number): string | null {
    const health = this.tracker!.health;
    if (frame.tooFar) return "Come a little closer to the camera";
    if (time - this.lastSeen > NOBODY) return health.dark ? "It is too dark to see your hands" : "Hold a hand up in view of the camera";
    if (health.dark) return "More light would steady the tracking";
    if (health.rate > 0 && health.rate < SLOW && frame.cursors.length) return "Tracking is slow. Plugging in your laptop may help";
    return null;
  }
}
const px = (at: { x: number; y: number }): [number, number] => [at.x * innerWidth, at.y * innerHeight];

export const handControl = new HandControl();
