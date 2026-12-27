import { useSignal } from "@preact/signals";
import { applyPose, frame, select, setJoint, showEverything, toggleHidden } from "../app/actions";
import * as state from "../app/state";
import { isMovable, type Joint } from "../formats/model";
import { Icon } from "./icons";
import { isAngle, jointValue } from "./format";

const TITLES: Record<state.Panel, string> = { parts: "Parts", joints: "Joints", checks: "Checks" };

export function SidePanel() {
  const panel = state.panel.value;
  if (!panel || !state.model.value) return null;
  return (
    <aside class="side chrome" data-surface aria-label={TITLES[panel]}>
      <div class="head"><h2>{TITLES[panel]}</h2><button class="quiet" type="button" data-hand aria-label="Close" onClick={() => { state.panel.value = null; }}><Icon name="close" /></button></div>
      {panel === "parts" ? <Parts /> : panel === "joints" ? <Joints /> : <Checks />}
    </aside>
  );
}

interface Row { name: string; depth: number; leaf: boolean; solid: boolean }

/** Links in tree order. Folded branches are left out. */
function rowsOf(folded: ReadonlySet<string>): Row[] {
  const model = state.model.value!, kids = new Map<string, string[]>(), held = new Set<string>();
  for (const j of model.joints) { kids.set(j.parent, [...(kids.get(j.parent) ?? []), j.child]); held.add(j.child); }
  const solid = new Set(model.links.filter(l => l.visuals.length).map(l => l.name)), rows: Row[] = [];
  const walk = (name: string, depth: number) => {
    const below = kids.get(name) ?? [];
    rows.push({ name, depth, leaf: !below.length, solid: solid.has(name) });
    if (!folded.has(name)) below.forEach(k => walk(k, depth + 1));
  };
  model.links.filter(l => !held.has(l.name)).forEach(l => walk(l.name, 0));
  return rows;
}

function Parts() {
  const find = useSignal(""), folded = useSignal<ReadonlySet<string>>(new Set());
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = words.length ? rowsOf(new Set()).filter(r => words.every(w => r.name.toLowerCase().includes(w))).map(r => ({ ...r, depth: 0, leaf: true })) : rowsOf(folded.value);
  const fold = (name: string) => { const next = new Set(folded.value); if (!next.delete(name)) next.add(name); folded.value = next; };
  const changed = state.hidden.value.size > 0 || state.isolated.value;
  return (
    <>
      <label class="find"><Icon name="search" /><input id="find" type="search" placeholder="Find a part" aria-label="Find a part" value={find.value} onInput={e => { find.value = e.currentTarget.value; }} /></label>
      <ul class="tree scroll" role="tree" onPointerLeave={() => { state.hovered.value = null; }}>
        {rows.map(r => <PartRow key={r.name} row={r} folded={folded.value.has(r.name)} fold={fold} />)}
        {!rows.length && <li class="none">No part has “{find.value}” in its name.</li>}
      </ul>
      {changed && <button type="button" data-hand class="wide" onClick={showEverything}>Show everything</button>}
    </>
  );
}

function PartRow({ row, folded, fold }: { row: Row; folded: boolean; fold: (name: string) => void }) {
  const hidden = state.hidden.value.has(row.name), selected = state.selected.value === row.name;
  return (
    <li role="none" class={hidden ? "row off" : "row"} style={{ "--depth": Math.min(row.depth, 9) }}>
      {row.leaf ? <i class="gap" /> : <button class="fold" type="button" aria-label={folded ? "Unfold" : "Fold"} aria-expanded={!folded} onClick={() => fold(row.name)}><Icon name="chevron" /></button>}
      <button class="pick" role="treeitem" type="button" aria-selected={selected} data-empty={!row.solid} title={row.solid ? row.name : `${row.name} (no shape of its own)`}
        onPointerEnter={() => { state.hovered.value = row.name; }} onClick={() => select(row.name)} onDblClick={() => frame(row.name)}>{row.name}</button>
      {row.solid && <button class="eye" type="button" aria-label={hidden ? `Show ${row.name}` : `Hide ${row.name}`} aria-pressed={hidden} onClick={() => toggleHidden(row.name)}><Icon name={hidden ? "hidden" : "view"} /></button>}
    </li>
  );
}

function Joints() {
  const model = state.model.value!, movable = model.joints.filter(j => isMovable(j) && !j.mimic);
  return (
    <>
      <div class="poses">
        {model.poses.map(p => <button key={`${p.group}/${p.name}`} type="button" data-hand onClick={() => applyPose(p.values)}>{p.name.replace(/_/g, " ")}</button>)}
        <button type="button" data-hand onClick={() => applyPose({})}>All to zero</button>
      </div>
      <div class="joints scroll">{movable.map(j => <JointSlider key={j.name} joint={j} />)}</div>
    </>
  );
}

export function JointSlider({ joint }: { joint: Joint }) {
  const value = state.joints.value[joint.name] ?? 0, wide = isAngle(joint) ? Math.PI : 1;
  const usable = joint.limit && joint.limit.lower < joint.limit.upper ? joint.limit : { lower: -wide, upper: wide };
  return (
    <label class="joint" onPointerEnter={() => { state.hovered.value = joint.child; }} onPointerLeave={() => { state.hovered.value = null; }}>
      <span title={joint.name}>{joint.name}</span><output>{jointValue(joint, value)}</output>
      <input data-hand type="range" min={usable.lower} max={usable.upper} step="any" value={value} style={{ "--part": (value - usable.lower) / (usable.upper - usable.lower) }}
        onInput={e => setJoint(joint.name, Number(e.currentTarget.value))} onDblClick={() => setJoint(joint.name, 0)} />
    </label>
  );
}

function Checks() {
  return (
    <ul class="checks scroll">
      {state.model.value!.issues.map((issue, i) => <li key={i} data-level={issue.level}><b>{issue.level === "error" ? "Problem" : "Worth a look"}</b>{issue.text}</li>)}
    </ul>
  );
}
