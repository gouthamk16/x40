import { batch, computed, signal } from "@preact/signals";
import type { Vector3 } from "three";
import type { FileSet } from "../files/fileset";
import type { Recent } from "../files/recent";
import type { Entry } from "../formats/open";
import type { RobotModel } from "../formats/model";
import type { GestureMode } from "../input/hands/gestures";
import type { GuideStep } from "../input/hands/guide";
import type { Look } from "../scene/looks";
import type { Cut, Marks } from "../scene/viewer";

export type Tool = "turn" | "move" | "pose" | "measure";
export type Panel = "parts" | "joints" | "checks";
export type HandState = { kind: "off" } | { kind: "starting"; done: number } | { kind: "on" };
export type Phase = { kind: "empty" } | { kind: "loading"; name: string; done: number } | { kind: "ready" };

// --- what is open ---
export const phase = signal<Phase>({ kind: "empty" });
export const model = signal<RobotModel | null>(null);
export const files = signal<FileSet | null>(null);
export const entries = signal<Entry[]>([]);
export const entry = signal<Entry | null>(null);
export const recent = signal<Recent | null>(null);
export const notice = signal<{ text: string; bad: boolean } | null>(null);

// --- how it is shown ---
export const tool = signal<Tool>("turn");
export const panel = signal<Panel | null>(null);
export const bare = signal(false);
export const touching = signal(false);
export const selected = signal<string | null>(null);
export const hovered = signal<string | null>(null);
export const hidden = signal<ReadonlySet<string>>(new Set());
export const isolated = signal<string | null>(null);
export const exploded = signal(0);
export const joints = signal<Record<string, number>>({});
export const look = signal<Look>("standard");
export const marks = signal<Marks>({ grid: true, frames: false, mass: false, collisions: false });
export const cut = signal<Cut | null>(null);
export const measured = signal<Vector3[]>([]);

// --- hands ---
export const hands = signal<HandState>({ kind: "off" });
export const handMode = signal<GestureMode>("idle");
export const handHint = signal<string | null>(null);
/** The list of hand movements beside the model, the one being made, and those made so far. */
export const guide = signal(stored("guide", "1") === "1");
export const guideNow = signal<GuideStep | null>(null);
export const guideDone = signal<ReadonlySet<GuideStep>>(new Set());
export const showCamera = signal(stored("camera", "1") === "1");
/** How far the model moves for a movement of the hand. Pointing is not affected. */
export const handSpeed = signal(Number(stored("hand-speed", "1")) || 1);

export const handsOn = computed(() => hands.value.kind === "on");
export const severalParts = computed(() => (model.value?.links.filter(l => l.visuals.length).length ?? 0) > 1);
export const jointCount = computed(() => model.value?.joints.filter(j => !j.mimic && (j.type === "revolute" || j.type === "continuous" || j.type === "prismatic")).length ?? 0);

export function stored(key: string, fallback: string): string {
  try { return localStorage.getItem(`x40.${key}`) ?? fallback; } catch { return fallback; }   // storage can be blocked
}
export function store(key: string, value: string): void {
  try { localStorage.setItem(`x40.${key}`, value); } catch { /* the setting lasts for this visit only */ }
}

export function resetView(): void {
  batch(() => {
    selected.value = null; hovered.value = null; hidden.value = new Set(); isolated.value = null;
    exploded.value = 0; joints.value = {}; cut.value = null; measured.value = []; tool.value = "turn";
  });
}

export const opening = signal(false);
export const viewMenu = signal(false);
