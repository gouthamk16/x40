import { batch } from "@preact/signals";
import * as state from "../../app/state";
import type { HandShapeName } from "../../ui/hand-shapes";
import type { GestureMode } from "./gestures";

export type GuideStep = "point" | "pick" | "drag" | "move" | "zoom" | "explode";
export interface GuideRow { step: GuideStep; hand: HandShapeName; two?: boolean; how: string; does: string }

const DRAGS: Record<state.Tool, string> = { turn: "Turn the model", move: "Move the model", pose: "Bend a joint", measure: "Turn the model" };

/** What each hand movement does right now, in plain words. */
export function guideRows(tool: state.Tool, canExplode: boolean, amount: number): GuideRow[] {
  const rows: GuideRow[] = [
    { step: "point", hand: "point", how: "Point", does: "Your fingertip aims" },
    { step: "pick", hand: "point", how: "Keep pointing", does: tool === "measure" ? "Fill the circle to mark" : "Fill the circle to select" },
    { step: "drag", hand: "pinch", how: "Hold a pinch, move", does: DRAGS[tool] },
    { step: "move", hand: "fist", how: "Fist and move", does: "Move the model" },
    { step: "zoom", hand: "pinch", two: true, how: "Pinch both hands", does: "Pull apart to zoom in" },
    { step: "explode", hand: "palm", two: true, how: "Two open hands", does: amount > 0.5 ? "Bring together to rebuild" : "Fling apart to explode" },
  ];
  return rows.filter(r => r.step !== "explode" || canExplode);
}

const STEPS: Partial<Record<GestureMode, GuideStep>> = { hover: "point", press: "drag", rotate: "drag", move: "move", scale: "zoom", explode: "explode" };
/** Lights up the row for what the hands are doing. */
export function follow(mode: GestureMode, choosing = false): void { state.guideNow.value = choosing ? "pick" : STEPS[mode] ?? null; }

/** Ticks a row off once it has really been done. */
export function learned(step: GuideStep): void {
  if (!state.guideDone.value.has(step)) state.guideDone.value = new Set([...state.guideDone.value, step]);
}
export function showGuide(open: boolean): void {
  batch(() => { state.guide.value = open; if (open) state.guideDone.value = new Set(); });
  state.store("guide", open ? "1" : "0");
}
