import { batch, effect } from "@preact/signals";
import type { Vector3 } from "three";
import { FileSet, nameOf } from "../files/fileset";
import { lastOpened, remember } from "../files/recent";
import { loadSample, SAMPLES, type Sample } from "../files/samples";
import { MeshLibrary } from "../formats/meshes";
import { ModelError } from "../formats/model";
import { findEntries, openEntry, semantics, type Entry } from "../formats/open";
import { applySrdf } from "../formats/srdf";
import { Viewer, type Cut, type Marks } from "../scene/viewer";
import * as state from "./state";

export let viewer: Viewer;
let turn = 0;           // which load is the newest, so a slow one cannot replace it

export function connect(canvas: HTMLCanvasElement): void {
  viewer = new Viewer(canvas);
  effect(() => viewer.hover(state.hovered.value));
  effect(() => viewer.select(state.selected.value));
  effect(() => viewer.setCut(state.cut.value));
  effect(() => viewer.setLook(state.look.value));
  effect(() => viewer.setMarks(state.marks.value));
  effect(() => { viewer.explode(state.exploded.value); state.measured.value = []; });
  effect(() => viewer.setVisibility(new Set(state.hidden.value), isolatedLinks(state.isolated.value)));
  void lastOpened().then(last => { state.recent.value = last?.recent ?? null; });
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
export function say(text: string, bad = false): void { state.notice.value = { text, bad }; }

// --- opening ---
export async function openFiles(load: Promise<FileSet> | FileSet, wanted?: string, keep = true): Promise<void> {
  try {
    const files = await load, found = await findEntries(files);
    if (found.length && found.every(e => e.kind === "srdf") && state.model.value) return await addPoses(files);
    if (!found.length) throw new ModelError("No robot or 3D model was found in those files. x40 opens URDF, xacro, SRDF, SDF, MuJoCo XML, STL, OBJ, DAE, glTF, PLY, 3MF, FBX and USD.");
    await openFrom(files, found, found.find(e => e.path === wanted) ?? found[0]!, keep);
  } catch (error) { fail(error); }
}

async function openFrom(files: FileSet, found: Entry[], entry: Entry, keep: boolean): Promise<void> {
  const mine = ++turn, name = nameOf(entry.path);
  const before = state.phase.value.kind === "ready" ? state.phase.value : { kind: "empty" as const };
  state.notice.value = null;
  state.phase.value = { kind: "loading", name, done: 0 };
  try {
    const meshes = new MeshLibrary(files), model = await openEntry(files, entry, meshes);
    if (mine !== turn) return;
    state.resetView();
    await viewer.load(model, meshes, done => { if (mine === turn) state.phase.value = { kind: "loading", name, done }; });
    if (mine !== turn) return;
    if (state.files.value !== files) state.files.value?.dispose();
    batch(() => {
      state.model.value = model; state.files.value = files; state.entries.value = found; state.entry.value = entry;
      state.joints.value = Object.fromEntries(viewer.robot!.values);
      state.phase.value = { kind: "ready" };
      if (state.panel.value === "joints" && !state.jointCount.value) state.panel.value = null;
    });
    const first = model.poses[0];
    if (first) applyPose(first.values);
    viewer.frame();
    if (keep) void remember(model.name, entry.path, files).then(() => { state.recent.value = { name: model.name, entry: entry.path, when: Date.now() }; });
  } catch (error) {
    if (mine !== turn) return;
    state.phase.value = before;
    throw error;
  }
}
function fail(error: unknown): void { console.error(error); say(messageOf(error), true); }

async function addPoses(files: FileSet): Promise<void> {
  const model = state.model.value!, added = (await semantics(files)).reduce((n, info) => n + applySrdf(model, info), 0);
  state.model.value = { ...model };
  if (added) { state.panel.value = "joints"; say(`Added ${added} saved ${added === 1 ? "pose" : "poses"} to ${model.name}.`); }
  else say(`None of the poses in that SRDF fit ${model.name}. Its joint names are different.`, true);
}
export async function openOther(entry: Entry): Promise<void> {
  await openFrom(state.files.value!, state.entries.value, entry, true).catch(fail);
}
export async function openSample(sample: Sample): Promise<void> {
  state.phase.value = { kind: "loading", name: sample.name, done: 0 };
  await openFiles(loadSample(sample).catch(error => { state.phase.value = { kind: state.model.value ? "ready" : "empty" }; throw error; }), sample.entry, false);
}
/** Carries on with the last model, or shows a sample to someone new. */
export async function openFirst(): Promise<void> {
  const last = await lastOpened().catch(() => null);
  if (last) await openFiles(last.files, last.recent.entry);
  if (!state.model.value) await openSample(SAMPLES[0]!);
}
export async function reopenLast(): Promise<void> {
  const last = await lastOpened();
  if (last) await openFiles(last.files, last.recent.entry); else say("The last model is no longer stored in this browser.", true);
}

// --- parts ---
export function select(link: string | null): void { state.selected.value = link; }
export function toggleHidden(link: string): void {
  const next = new Set(state.hidden.value);
  if (!next.delete(link)) next.add(link);
  state.hidden.value = next;
  if (next.has(link) && state.selected.value === link) select(null);
}
export function toggleIsolated(link: string): void { state.isolated.value = state.isolated.value === link ? null : link; }
export function showEverything(): void { batch(() => { state.hidden.value = new Set(); state.isolated.value = null; }); }

/** A link and everything that hangs from it, so isolating a group node shows its contents. */
function isolatedLinks(link: string | null): Set<string> | null {
  const node = link ? viewer.robot?.nodes.get(link) : null;
  if (!node) return null;
  const out = new Set<string>([link!]);
  if (!node.meshes.length) { const queue = [...node.children]; for (let n = queue.pop(); n; n = queue.pop()) { out.add(n.link.name); queue.push(...n.children); } }
  return out;
}

export function frame(link: string | null = state.selected.value): void { viewer.frame(link); }

// --- joints ---
const readJoints = () => { state.joints.value = Object.fromEntries(viewer.robot?.values ?? []); };
export function setJoint(name: string, value: number): void { viewer.setJoint(name, value); readJoints(); }
export function applyPose(values: Record<string, number>): void { viewer.setPose(values); readJoints(); state.measured.value = []; }
export function posed(): void { readJoints(); state.measured.value = []; }

// --- view ---
export function setMarks(change: Partial<Marks>): void { state.marks.value = { ...state.marks.value, ...change }; }
export function setCut(change: Partial<Cut> | null): void { state.cut.value = change && { axis: "x", at: 0.5, flip: false, ...state.cut.value, ...change }; }
export function addMeasure(point: Vector3): void {
  const now = state.measured.value;
  state.measured.value = now.length === 1 ? [now[0]!, point] : [point];
}
export function home(): void {
  batch(() => { state.exploded.value = 0; state.isolated.value = null; state.hidden.value = new Set(); state.cut.value = null; state.measured.value = []; state.selected.value = null; });
  applyPose(state.model.value?.poses[0]?.values ?? {});
  viewer.look("corner");
}
