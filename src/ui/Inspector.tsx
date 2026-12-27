import type { ComponentChildren } from "preact";
import { frame, select, toggleHidden, toggleIsolated, viewer } from "../app/actions";
import * as state from "../app/state";
import type { LinkNode } from "../scene/robot";
import { lengths, mass, readable } from "./format";
import { Icon } from "./icons";
import { JointSlider } from "./SidePanel";

/** Facts about the selected part. Only there while something is selected. */
export function Inspector() {
  const name = state.selected.value, node = name ? viewer.robot?.nodes.get(name) : null;
  if (!name || !node) return null;
  const { notes } = node.link, driver = viewer.robot!.driver(name);
  return (
    <aside class="inspector chrome" data-surface aria-label="Selected part">
      <div class="head"><h2>{name}</h2><button class="quiet" type="button" data-hand aria-label="Close" onClick={() => select(null)}><Icon name="close" /></button></div>
      {notes?.about && <p>{notes.about}</p>}
      <dl>{facts(node).map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={`${k}-v`}>{v}</dd>])}</dl>
      {driver && <JointSlider joint={driver} />}
      <div class="actions">
        <button type="button" data-hand onClick={() => frame(name)}>Zoom to it</button>
        <button type="button" data-hand aria-pressed={state.isolated.value === name} onClick={() => toggleIsolated(name)}>Isolate</button>
        {node.meshes.length > 0 && <button type="button" data-hand onClick={() => toggleHidden(name)}>Hide</button>}
      </div>
    </aside>
  );
}

function facts(node: LinkNode): [string, ComponentChildren][] {
  const out: [string, ComponentChildren][] = [], { link, meshes, joint } = node, { unit } = state.model.value!;
  const weight = link.notes?.massGrams ? link.notes.massGrams / 1000 : link.inertial?.mass;
  if (weight) out.push(["Mass", mass(weight)]);
  if (meshes.length) out.push(["Size", lengths(sizeOf(node), unit)]);
  if (link.notes?.material) out.push(["Material", link.notes.material]);
  if (joint && joint.name !== `${link.name} mount`) out.push(["Joint", `${joint.name}, ${joint.type}`]);
  if (joint?.mimic) out.push(["Follows", joint.mimic.joint]);
  if (joint?.effort) out.push([joint.type === "prismatic" ? "Max force" : "Max torque", `${joint.effort} ${joint.type === "prismatic" ? "N" : "N·m"}`]);
  if (node.parent && node.parent.link.name !== state.model.value!.name) out.push(["Attached to", <button type="button" class="link" onClick={() => select(node.parent!.link.name)}>{node.parent.link.name}</button>]);
  const triangles = meshes.reduce((n, m) => n + (m.geometry.index ?? m.geometry.attributes.position!).count / 3, 0);
  if (triangles) out.push(["Triangles", readable(Math.round(triangles))]);
  return out;
}

/** Longest side first, measured along the part's own axes so that turning it changes nothing. */
function sizeOf(node: LinkNode): number[] {
  return viewer.robot!.ownSize(node).sort((a, b) => b - a);
}
