import { viewer } from "../../app/actions";
import * as state from "../../app/state";
import { ModelPointer } from "../model-pointer";
import { Gestures, type Cursor, type GestureEvent, type HandFrame } from "./gestures";
import { follow, learned } from "./guide";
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

/** A cursor in pixels. */
export interface ShownCursor extends Omit<Cursor, "at"> { x: number; y: number; onControl: boolean }
/** Read by the cursor layer on every frame. Kept out of signals, which would redraw the page 60 times a second. */
export const shown: { cursors: ShownCursor[]; hands: Gestures["hands"] } = { cursors: [], hands: [] };

/** Connects the camera to the model and the page. */
class HandControl {
  private gestures = new Gestures();
  private tracker: HandTracker | null = null;
  private pointer = new ModelPointer("hands");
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
      this.lastSeen = performance.now();
      state.hands.value = { kind: "on" };
      sessionStorage.removeItem(RESUME);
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
    Object.assign(shown, { cursors: [], hands: [] });
    state.hands.value = { kind: "off" }; state.handMode.value = "idle"; state.handHint.value = null; follow("idle");
  }
  private stopped(error: Error): void { this.stop(); this.complain(error); }
  private complain(error: unknown): void {
    console.error(error);
    const name = error instanceof Error ? error.name : "";
    state.notice.value = { bad: true, text: PROBLEMS[name] ?? `Hand tracking stopped: ${error instanceof Error ? error.message : error}. The mouse still works.` };
  }
  setSpeed(value: number): void { state.handSpeed.value = value; state.store("hand-speed", String(value)); }

  private read({ hands, time }: Reading): void {
    const { video } = this.tracker!;
    this.gestures.exploded = state.exploded.value;
    this.gestures.canExplode = state.severalParts.value;
    const frame = this.gestures.update(hands, time, innerWidth / innerHeight, video.videoWidth / video.videoHeight || 4 / 3);
    if (hands.length) this.lastSeen = time;
    for (const event of frame.events) this.act(event, time);
    const pointing = frame.mode === "point" ? frame.cursors.find(c => c.active) : undefined;
    if (pointing) this.point(pointing, time);
    else { this.unmark(); if (frame.mode === "idle") this.pointer.leave(); }
    state.handMode.value = frame.mode;
    follow(frame.mode);
    state.handHint.value = this.hint(frame, time);
    Object.assign(shown, { cursors: frame.cursors.map(c => this.place(c, frame)), hands: this.gestures.hands });
  }

  private act(event: GestureEvent, time: number): void {
    switch (event.type) {
      case "down": return this.down(...px(event.at));
      case "drag": return this.drag(...px(event.at), event.dx * innerHeight, event.dy * innerHeight);
      case "up": return this.up(event.tap, event.vx * innerHeight, event.vy * innerHeight, time);
      case "cancel": return this.release();
      case "zoom": {
        const [x, y] = px(event.at);
        viewer.rig.held = "hands";
        viewer.rig.zoom(event.factor, x, y);
        viewer.rig.pan(event.dx * innerHeight, event.dy * innerHeight);
        return learned("zoom");
      }
      case "move":
        viewer.rig.held = "hands";
        viewer.rig.pan(event.dx * innerHeight * state.handSpeed.value, event.dy * innerHeight * state.handSpeed.value);
        return learned("move");
      case "explode":
        state.exploded.value = Math.min(1, Math.max(0, state.exploded.value + event.by));
        return learned("explode");
      case "burst":
        state.exploded.value = event.to;
        return learned("explode");
    }
  }
  private down(x: number, y: number): void {
    this.grabbed = targetAt(x, y);
    if (!this.grabbed) this.pointer.down(x, y, true);
  }
  private drag(x: number, y: number, dx: number, dy: number): void {
    const element = this.grabbed?.element;
    if (!element) { this.pointer.drag(x, y, dx * state.handSpeed.value, dy * state.handSpeed.value); return learned("drag"); }
    if (isSlider(element)) slide(element, dx); else scrollerOf(element)?.scrollBy(0, -dy);
  }
  private up(tap: boolean, vx: number, vy: number, time: number): void {
    if (tap) learned("pick");
    if (this.grabbed) { if (tap) press(this.grabbed); this.release(); }
    else if (tap) this.pointer.click(time);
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
  private point(cursor: Cursor, time: number): void {
    learned("point");
    if (performance.now() - this.mouseMoved < MOUSE_WINS) return;
    const [x, y] = px(cursor.at), target = targetAt(x, y);
    this.unmark(target?.element);
    target?.element.setAttribute("data-pointed", "");
    if (target) this.pointer.leave(); else this.pointer.hover(x, y, true, time);
  }
  private place(cursor: Cursor, frame: HandFrame): ShownCursor {
    const { at, ...rest } = cursor, [x, y] = px(at);
    return { ...rest, x, y, onControl: frame.mode === "point" && cursor.active && !!targetAt(x, y) };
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
