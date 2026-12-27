import { viewer } from "../app/actions";
import * as state from "../app/state";
import { shown } from "../input/hands/control";
import { length } from "./format";

const CATCH_UP = 38;     // per second: fills in between camera frames without visible lag
const RING = 2 * Math.PI * 20;

export function Overlay() {
  const points = state.measured.value;
  const pointed = state.tool.value === "measure" || state.hovered.value === state.selected.value ? null : state.hovered.value;
  return (
    <div aria-hidden="true">
    <div class="overlay labels">
      <svg id="ruler" hidden={!points.length}><line /><circle r="5" /><circle r="5" hidden={points.length < 2} /></svg>
      <div id="ruler-label" class="tag" hidden={points.length < 2}>{points.length === 2 && length(points[0]!.distanceTo(points[1]!), state.model.value!.unit)}</div>
      <div id="part-label" class="tag" hidden={!pointed}>{pointed}</div>
    </div>
    <div class="overlay">
      {[0, 1].map(i => <div key={i} class="cursor" id={`cursor-${i}`} hidden><i /></div>)}
      <div id="hold" hidden><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" /><circle cx="24" cy="24" r="20" class="fill" stroke-dasharray={RING} /></svg><span>Hold to explode</span></div>
    </div>
    </div>
  );
}

const at = (id: string) => document.getElementById(id);
const place = (e: HTMLElement | null, x: number, y: number) => { if (e) e.style.transform = `translate(${x}px, ${y}px)`; };

/** Labels that belong to points on the model. Called after the model is drawn. */
export function placeLabels(): void {
  const link = state.hovered.value, label = at("part-label");
  if (link && label && viewer.robot) {
    const { center, radius } = viewer.robot.bounds(link), p = viewer.project(center.setZ(center.z + radius * 0.7));
    place(label, Math.min(innerWidth - label.offsetWidth - 12, Math.max(12, p.x - label.offsetWidth / 2)), Math.max(64, p.y - 40));
  }
  const points = state.measured.value.map(p => viewer.project(p)), svg = at("ruler");
  if (!points.length || !svg) return;
  const [a, b = a] = points as [{ x: number; y: number }, { x: number; y: number }?], [line, first, second] = svg.children;
  for (const [k, v] of Object.entries({ x1: a.x, y1: a.y, x2: b!.x, y2: b!.y })) line!.setAttribute(k, String(v));
  for (const [dot, p] of [[first, a], [second, b!]] as const) { dot!.setAttribute("cx", String(p!.x)); dot!.setAttribute("cy", String(p!.y)); }
  place(at("ruler-label"), (a.x + b!.x) / 2 + 12, (a.y + b!.y) / 2 - 14);
}

const eased = [{ x: 0, y: 0, id: -1 }, { x: 0, y: 0, id: -1 }];
/** Moves the hand cursors. Runs on every screen refresh, more often than the camera delivers. */
export function placeCursors(dt: number): void {
  const k = 1 - Math.exp(-CATCH_UP * dt);
  eased.forEach((e, i) => {
    const cursor = shown.cursors[i], element = at(`cursor-${i}`);
    if (!element) return;
    element.hidden = !cursor;
    if (!cursor) { e.id = -1; return; }
    if (e.id !== cursor.id) Object.assign(e, { x: cursor.x, y: cursor.y, id: cursor.id });
    e.x += (cursor.x - e.x) * k; e.y += (cursor.y - e.y) * k;
    place(element, e.x, e.y);
    element.style.setProperty("--closing", cursor.closing.toFixed(2));
    element.dataset.state = cursor.pinched ? "pinched" : cursor.onControl ? "control" : "";
  });
  const hold = at("hold"), showing = shown.hold > 0.25 && shown.hold < 1;
  if (!hold) return;
  hold.hidden = !showing;
  if (showing) (hold.querySelector(".fill") as SVGElement).style.strokeDashoffset = String(RING * (1 - shown.hold));
}
