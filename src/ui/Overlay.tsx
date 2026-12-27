import { viewer } from "../app/actions";
import * as state from "../app/state";
import { length } from "./format";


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
      {[0, 1].map(i => <canvas key={i} id={`hand-${i}`} hidden />)}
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
