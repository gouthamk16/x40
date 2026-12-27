import { viewer } from "../../app/actions";
import * as state from "../../app/state";
import { ModelPointer } from "../model-pointer";
import type { RawHand } from "./detector";
import { Gestures, type GestureEvent } from "./gestures";
import { follow, learned } from "./guide";
import { middle, type Hand, type Spot } from "./hand";
import { isSlider, letGo, press, scrollerOf, slide, targetAt, type PageTarget } from "./page-target";
import { HandTracker } from "./tracker";

const NOBODY = 4000;        // ms without a hand before saying so
const SLOW = 11;            // detections a second below which it feels sluggish
const MOUSE_WINS = 900;     // ms after the mouse moves in which hands do not highlight
const THROW = 0.45;         // screen heights a second: letting go faster than this keeps the model turning

const RESUME = "x40-hands", RESUME_WITHIN = 120_000;

const PROBLEMS: Record<string, string> = {
  NotAllowedError: "The camera is blocked. Allow it for this page in your browser's address bar, then try again.",
  NotFoundError: "No camera was found. Plug one in, or keep using the mouse.",
  NotReadableError: "Another app is using the camera. Close it and try again.",
};

/** A hand to draw. `outline` and `mark` are in palm sizes around the fingertip, which is at x and y in pixels. */
export interface ShownHand { x: number; y: number; outline: Spot[]; mark: Spot; closing: number; pinched: boolean; active: boolean; onControl: boolean }
/** Read by the drawing on every frame. Kept out of signals, which would redraw the page 60 times a second. */
export const shown: { drawn: ShownHand[]; hands: Hand[] } = { drawn: [], hands: [] };

/** Connects the camera to the model and the page. */
class HandControl {
  private gestures = new Gestures();
  private tracker: HandTracker | null = null;
  private pointer = new ModelPointer("hands");
  private grabbed: PageTarget | null = null;
  /** Where the pinch is now, in pixels, or nothing while no pinch holds anything. */
  private held: Spot | null = null;
  private pull: { time: number; dx: number; dy: number }[] = [];
  private lastSeen = 0;
  private mouseMoved = -Infinity;

  constructor() { addEventListener("pointermove", e => { if (e.pointerType === "mouse" && e.isTrusted) this.mouseMoved = performance.now(); }, true); }

  async start(video: HTMLVideoElement, resuming = false): Promise<void> {
    if (state.hands.value.kind !== "off") return;
    state.notice.value = null;
    state.hands.value = { kind: "starting", done: 0 };
    if (!resuming) sessionStorage.setItem(RESUME, String(Date.now()));
    this.tracker ??= new HandTracker(video, e => this.stopped(e));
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
    Object.assign(shown, { drawn: [], hands: [] });
    state.hands.value = { kind: "off" }; state.handMode.value = "idle"; state.handHint.value = null; follow("idle");
  }
  private stopped(error: Error): void { this.stop(); this.complain(error); }
  private complain(error: unknown): void {
    console.error(error);
    const name = error instanceof Error ? error.name : "";
    state.notice.value = { bad: true, text: PROBLEMS[name] ?? `Hand tracking stopped: ${error instanceof Error ? error.message : error}. The mouse still works.` };
  }

  /** Called on every screen refresh, before the model is drawn. */
  frame(time: number): void {
    try {
      const reading = this.tracker?.read(time);
      if (reading) this.read(reading.hands, time);
    } catch (error) { this.stopped(error instanceof Error ? error : new Error(String(error))); }
  }
  private read(hands: RawHand[], time: number): void {
    const { video } = this.tracker!, { gestures } = this;
    gestures.exploded = state.exploded.value;
    gestures.canExplode = state.severalParts.value;
    if (hands.length) this.lastSeen = time;
    for (const event of gestures.update(hands, time, innerWidth / innerHeight, video.videoWidth / video.videoHeight || 4 / 3)) this.act(event, time);
    if (this.held && gestures.mode !== "press" && gestures.mode !== "rotate") this.release();
    state.handMode.value = gestures.mode;
    follow(gestures.mode);
    state.handHint.value = this.hint(time);
    Object.assign(shown, { drawn: gestures.hands.map(h => this.show(h, video.videoWidth / video.videoHeight || 4 / 3)), hands: gestures.hands });
  }

  private act(event: GestureEvent, time: number): void {
    const { rig } = viewer;
    switch (event.type) {
      case "hover": return this.point(event.x * innerWidth, event.y * innerHeight);
      case "leave": this.unmark(); return this.pointer.leave();
      case "press": return this.press(event.x * innerWidth, event.y * innerHeight);
      case "click": return this.click(time);
      case "rotate": return this.drag(event.dx, event.dy, time);
      case "release": return this.letGo(time);
      case "move": rig.slide(event.dx * innerHeight, event.dy * innerHeight); return learned("move");
      case "scale":
        rig.grow(event.factor); rig.roll(0, 0, event.roll); rig.slide(event.dx * innerHeight, event.dy * innerHeight);
        return learned("zoom");
      case "explode": state.exploded.value = Math.min(1, Math.max(0, state.exploded.value + event.by)); return learned("explode");
      case "burst": state.exploded.value = event.to; return learned("explode");
    }
  }
  private point(x: number, y: number): void {
    learned("point");
    if (performance.now() - this.mouseMoved < MOUSE_WINS) return;
    const target = targetAt(x, y);
    this.unmark(target?.element);
    target?.element.setAttribute("data-pointed", "");
    if (target) this.pointer.leave(); else this.pointer.hover(x, y, true);
  }
  private press(x: number, y: number): void {
    this.point(x, y);
    this.held = { x, y };
    this.pull = [];
    this.grabbed = targetAt(x, y);
    if (!this.grabbed) this.pointer.down(x, y, true);
  }
  private click(time: number): void {
    learned("pick");
    if (this.grabbed) press(this.grabbed); else this.pointer.click(time);
    this.release();
  }
  private drag(dx: number, dy: number, time: number): void {
    learned("drag");
    const element = this.grabbed?.element, x = dx * innerHeight, y = dy * innerHeight;
    if (element) return isSlider(element) ? slide(element, x) : scrollerOf(element)?.scrollBy(0, -y);
    this.held = { x: this.held!.x + x, y: this.held!.y + y };
    this.pointer.drag(this.held.x, this.held.y, x, y);
    this.pull = [...this.pull.filter(p => time - p.time < 160), { time, dx, dy }];
  }
  private letGo(time: number): void {
    // The last moments are the fingers opening, not a throw.
    const thrown = this.pull.filter(p => time - p.time > 40);
    const vx = thrown.reduce((sum, p) => sum + p.dx, 0) / 0.12, vy = thrown.reduce((sum, p) => sum + p.dy, 0) / 0.12;
    if (!this.grabbed && Math.hypot(vx, vy) > THROW) this.pointer.release(vx * innerHeight, vy * innerHeight);
    this.release();
  }
  private release(): void {
    if (this.grabbed) letGo(this.grabbed.element);
    this.grabbed = this.held = null;
    this.pointer.cancel();
  }
  private unmark(except?: Element): void {
    document.querySelectorAll("[data-pointed]").forEach(e => { if (e !== except) e.removeAttribute("data-pointed"); });
  }

  private show(hand: Hand, cameraAspect: number): ShownHand {
    const { mode, lead } = this.gestures, x = hand.tip.x * innerWidth, y = hand.tip.y * innerHeight;
    const outline = hand.outline(cameraAspect), pinched = hand.pose === "pinch", active = mode === "scale" || mode === "explode" || hand === lead;
    return { x, y, outline, mark: pinched ? middle(outline[4]!, outline[8]!) : { x: 0, y: 0 }, closing: hand.closing, pinched, active, onControl: mode === "hover" && active && !!targetAt(x, y) };
  }
  private hint(time: number): string | null {
    const { health } = this.tracker!;
    if (time - this.lastSeen > NOBODY) {
      this.tracker!.checkLight(time);
      return health.dark ? "It is too dark to see your hands" : "Hold a hand up about an arm's length away";
    }
    if (health.rate > 0 && health.rate < SLOW && this.gestures.hands.length) return "Tracking is slow. Plugging in your laptop may help";
    return null;
  }
}

export const handControl = new HandControl();
