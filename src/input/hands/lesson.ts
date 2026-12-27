import { lesson, store } from "../../app/state";

export type LessonStep = "pick" | "turn" | "zoom";
export interface Lesson { step: LessonStep; title: string; text: string; /** How much of the movement counts as learned. */ enough: number }

export const LESSONS: Lesson[] = [
  { step: "pick", title: "Point at a part and pinch", text: "Tap thumb and index finger together, like a mouse click.", enough: 1 },
  { step: "turn", title: "Pinch, hold and move", text: "The model turns with your hand. Let go to stop.", enough: 0.5 },
  { step: "zoom", title: "Pinch with both hands", text: "Pull them apart to zoom in, together to zoom out.", enough: 0.35 },
];

let done = 0;
/** Moves on once the current step has really been performed. */
export function finishStep(step: LessonStep, amount: number): void {
  const at = lesson.value;
  if (at === null || LESSONS[at]?.step !== step) return;
  done += amount;
  if (done >= LESSONS[at].enough) nextLesson();
}
export function nextLesson(): void {
  done = 0;
  const next = (lesson.value ?? 0) + 1;
  lesson.value = next < LESSONS.length ? next : null;
  if (lesson.value === null) store("taught", "yes");
}
export function skipLessons(): void { done = 0; lesson.value = null; store("taught", "yes"); }
export function startLessons(): void { done = 0; lesson.value = 0; }
