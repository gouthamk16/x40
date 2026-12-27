import { batch } from "@preact/signals";
import { frame, home, select, setMarks, toggleHidden, toggleIsolated, viewer } from "../app/actions";
import * as state from "../app/state";
import { LOOKS } from "../scene/looks";
import type { ViewName } from "../scene/rig";

const VIEW_KEYS: Record<string, ViewName> = { 1: "front", 2: "right", 3: "back", 4: "left", 5: "top", 6: "bottom", 7: "corner" };
const NUDGE = 0.12;   // radians

const toggle = (p: state.Panel) => { state.panel.value = state.panel.value === p ? null : p; };
const onPart = (act: (link: string) => void) => () => { if (state.selected.value) act(state.selected.value); };

const KEYS: Record<string, () => void> = {
  Escape: escape,
  "\\": () => { state.bare.value = !state.bare.value; },
  "/": () => { state.panel.value = "parts"; requestAnimationFrame(() => document.querySelector<HTMLInputElement>("#find")?.focus()); },
  p: () => toggle("parts"), j: () => { if (state.jointCount.value) toggle("joints"); },
  t: () => { state.tool.value = "turn"; }, m: () => { state.tool.value = "move"; },
  g: () => { if (state.jointCount.value) state.tool.value = "pose"; }, d: () => { state.tool.value = "measure"; },
  e: () => { state.exploded.value = state.exploded.value > 0.5 ? 0 : 1; },
  v: () => { state.look.value = LOOKS[(LOOKS.findIndex(l => l.look === state.look.value) + 1) % LOOKS.length]!.look; },
  f: () => frame(), r: home, c: () => setMarks({ collisions: !state.marks.value.collisions }),
  h: onPart(toggleHidden), i: onPart(toggleIsolated),
  ArrowLeft: () => viewer.rig.turn(-NUDGE, 0), ArrowRight: () => viewer.rig.turn(NUDGE, 0),
  ArrowUp: () => viewer.rig.turn(0, -NUDGE), ArrowDown: () => viewer.rig.turn(0, NUDGE),
  "+": () => viewer.rig.zoom(1.2), "=": () => viewer.rig.zoom(1.2), "-": () => viewer.rig.zoom(1 / 1.2),
};

/** Backs out one step at a time. */
function escape(): void {
  batch(() => {
    if (state.opening.value) state.opening.value = false;
    else if (state.viewMenu.value) state.viewMenu.value = false;
    else if (state.bare.value) state.bare.value = false;
    else if (state.measured.value.length) state.measured.value = [];
    else if (state.isolated.value) state.isolated.value = null;
    else if (state.selected.value) select(null);
    else if (state.tool.value !== "turn") state.tool.value = "turn";
    else state.panel.value = null;
  });
}

export function attachKeyboard(): void {
  addEventListener("keydown", e => {
    const target = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || state.phase.value.kind !== "ready") return;
    if (target.closest("input[type=search], input[type=number], input[type=text]")) { if (e.key === "Escape") target.blur(); return; }
    // Sliders, menus and trees use the arrow keys themselves.
    if (e.key.startsWith("Arrow") && target.closest("input, [role=tree], [role=radiogroup]")) return;
    const act = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key] ?? (VIEW_KEYS[e.key] && (() => viewer.look(VIEW_KEYS[e.key]!)));
    if (act) { e.preventDefault(); act(); }
  });
}
