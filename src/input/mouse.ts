import { viewer } from "../app/actions";
import * as state from "../app/state";
import { ModelPointer } from "./model-pointer";

const CLICK_TRAVEL = 5;   // px

/** Mouse and touch on the 3D view. Right button, middle button or shift moves instead of turning. */
export function attachMouse(canvas: HTMLElement): void {
  const pointer = new ModelPointer("mouse"), down = new Map<number, { x: number; y: number }>();
  let travel = 0, last = { gap: 1, x: 0, y: 0 };
  const pair = () => { const [a, b] = [...down.values()] as [{ x: number; y: number }, { x: number; y: number }]; return { gap: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };

  canvas.addEventListener("pointerdown", e => {
    canvas.setPointerCapture(e.pointerId);
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (down.size === 1) { travel = 0; pointer.down(e.clientX, e.clientY, e.pointerType !== "mouse"); }
    if (down.size === 2) { last = pair(); travel = Infinity; }
  });
  canvas.addEventListener("pointermove", e => {
    const was = down.get(e.pointerId);
    if (!was) { if (e.pointerType === "mouse" && !viewer.rig.spinning) pointer.hover(e.clientX, e.clientY, false); return; }
    const dx = e.clientX - was.x, dy = e.clientY - was.y;
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    travel += Math.hypot(dx, dy);
    if (down.size === 2) {
      const now = pair();
      viewer.rig.zoom(now.gap / last.gap, now.x, now.y);
      viewer.rig.pan(now.x - last.x, now.y - last.y);
      last = now;
    } else if (travel > CLICK_TRAVEL) pointer.drag(e.clientX, e.clientY, dx, dy, e.shiftKey || e.buttons & 6 ? "move" : state.tool.value);
  });
  const up = (e: PointerEvent) => {
    if (!down.delete(e.pointerId) || down.size) return;
    if (e.type === "pointerup" && travel <= CLICK_TRAVEL && e.button === 0) pointer.click(e.timeStamp);
    else pointer.cancel();
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerleave", () => pointer.leave());
  canvas.addEventListener("contextmenu", e => e.preventDefault());
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    viewer.rig.held = "mouse";
    const step = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    // Trackpad pinches arrive as wheel events with ctrl held, in much smaller steps.
    viewer.rig.zoom(Math.exp(-Math.max(-120, Math.min(120, step)) * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY);
  }, { passive: false });
}
