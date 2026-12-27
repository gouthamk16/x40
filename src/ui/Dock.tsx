import { home, setCut, setMarks, viewer } from "../app/actions";
import * as state from "../app/state";
import { LOOKS } from "../scene/looks";
import type { ViewName } from "../scene/rig";
import type { Marks } from "../scene/viewer";
import { Icon, type IconName } from "./icons";

const TOOLS: { tool: state.Tool; icon: IconName; label: string; tip: string }[] = [
  { tool: "turn", icon: "turn", label: "Turn", tip: "Drag to turn the model (T)" },
  { tool: "move", icon: "move", label: "Move", tip: "Drag to move the model (M). With a mouse, the right button always does this" },
  { tool: "pose", icon: "pose", label: "Pose", tip: "Drag a part to move its joint (G)" },
  { tool: "measure", icon: "measure", label: "Measure", tip: "Click two points to see the distance (D)" },
];

export function Dock() {
  const tools = TOOLS.filter(t => t.tool !== "pose" || state.jointCount.value > 0);
  return (
    <div class="dock chrome" data-surface>
      {state.viewMenu.value && <ViewMenu />}
      <div class="tools" role="radiogroup" aria-label="What dragging does">
        {tools.map(t => (
          <button key={t.tool} type="button" data-hand role="radio" aria-checked={state.tool.value === t.tool} title={t.tip} onClick={() => { state.tool.value = t.tool; }}>
            <Icon name={t.icon} /><span>{t.label}</span>
          </button>
        ))}
      </div>
      {state.severalParts.value && (
        <label class="explode" title="Pull the parts away from each other (E)">
          <span>Explode</span>
          <input id="explode" data-hand type="range" min="0" max="1" step="any" value={state.exploded.value} style={{ "--part": state.exploded.value }} onInput={e => { state.exploded.value = Number(e.currentTarget.value); }} />
        </label>
      )}
      <button type="button" data-hand aria-expanded={state.viewMenu.value} onClick={() => { state.viewMenu.value = !state.viewMenu.value; }}><Icon name="view" /><span>View</span></button>
      <button type="button" data-hand title="Put everything back and show the whole model (R)" onClick={home}><Icon name="fit" /><span>Reset</span></button>
    </div>
  );
}

const VIEWS: [ViewName, string][] = [["front", "Front"], ["right", "Right"], ["back", "Back"], ["left", "Left"], ["top", "Top"], ["bottom", "Bottom"]];

function ViewMenu() {
  const marks = state.marks.value, model = state.model.value;
  const options: [keyof Marks, string, boolean][] = [
    ["grid", "Ground grid", true],
    ["collisions", "Collision shapes", !!model?.links.some(l => l.collisions.length)],
    ["frames", "Link axes", state.jointCount.value > 0],
    ["mass", "Centre of mass", !!model?.links.some(l => l.inertial?.mass)],
  ];
  return (
    <div class="menu" data-surface>
      <h2>Style</h2>
      <div class="views" role="radiogroup" aria-label="Style">{LOOKS.map(({ look, label }) => <button key={look} type="button" data-hand role="radio" aria-checked={state.look.value === look} onClick={() => { state.look.value = look; }}>{label}</button>)}</div>
      <h2>Look from</h2>
      <div class="views">{VIEWS.map(([name, label]) => <button key={name} type="button" data-hand onClick={() => viewer.look(name)}>{label}</button>)}</div>
      <h2>Show</h2>
      {options.filter(o => o[2]).map(([key, label]) => (
        <button key={key} type="button" class="switch" data-hand role="switch" aria-checked={marks[key]} onClick={() => setMarks({ [key]: !marks[key] })}><span>{label}</span><i /></button>
      ))}
      <button type="button" class="switch" data-hand role="switch" aria-checked={!!state.cut.value} onClick={() => setCut(state.cut.value ? null : {})}><span>Cut open</span><i /></button>
      {state.cut.value && <CutControls />}
    </div>
  );
}

function CutControls() {
  const cut = state.cut.value!;
  return (
    <div class="cut">
      <div class="views">
        {(["x", "y", "z"] as const).map((axis, i) => <button key={axis} type="button" data-hand aria-pressed={cut.axis === axis} onClick={() => setCut({ axis })}>{["Length", "Width", "Height"][i]}</button>)}
      </div>
      <input id="cut" aria-label="Where to cut" data-hand type="range" min="0" max="1" step="any" value={cut.at} style={{ "--part": cut.at }} onInput={e => setCut({ at: Number(e.currentTarget.value) })} />
      <button type="button" data-hand onClick={() => setCut({ flip: !cut.flip })}>Keep the other side</button>
    </div>
  );
}
