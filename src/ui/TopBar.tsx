import { say, viewer } from "../app/actions";
import * as state from "../app/state";
import { handControl } from "../input/hands/control";
import { Icon, type IconName } from "./icons";
import { video } from "./CameraCard";
import { savePicture } from "./save";

const PanelButton = ({ name, icon, label, count }: { name: state.Panel; icon: IconName; label: string; count: number }) => (
  <button class="quiet" type="button" data-hand aria-pressed={state.panel.value === name} onClick={() => { state.panel.value = state.panel.value === name ? null : name; }}>
    <Icon name={icon} /><span>{label}</span><small>{count}</small>
  </button>
);

export function TopBar() {
  const model = state.model.value, issues = model?.issues.length ?? 0;
  return (
    <header class="top chrome">
      <div class="group" data-surface>
        <button class="quiet file" type="button" data-hand onClick={() => { state.viewMenu.value = false; state.opening.value = true; }} title="Open a model">
          <Icon name="open" /><span class="name">{model?.name ?? "Open a model"}</span>{model && <small>{model.format}</small>}
        </button>
        {model && model.links.length > 1 && <PanelButton name="parts" icon="parts" label="Parts" count={model.links.filter(l => l.visuals.length).length} />}
        {state.jointCount.value > 0 && <PanelButton name="joints" icon="joints" label="Joints" count={state.jointCount.value} />}
        {issues > 0 && <PanelButton name="checks" icon="checks" label="Checks" count={issues} />}
      </div>
      <div class="group" data-surface>
        {model && <button class="quiet picture-button" type="button" title="Save a picture" aria-label="Save a picture" onClick={() => void savePicture(viewer, model.name).catch(() => say("The picture could not be saved.", true))}><Icon name="camera" /></button>}
        {model && <button class="quiet" type="button" title="Hide everything but the model (\)" aria-label="Hide everything but the model" onClick={() => { state.bare.value = true; }}><Icon name="bare" /></button>}
        <HandsButton />
      </div>
    </header>
  );
}

function HandsButton() {
  const hands = state.hands.value;
  if (hands.kind === "on") return <button class="quiet" type="button" data-hand onClick={() => handControl.stop()}><Icon name="hand" /><span>Stop using hands</span></button>;
  const busy = hands.kind === "starting";
  return (
    <button class="main" type="button" disabled={busy} onClick={() => void handControl.start(video)}>
      <Icon name="hand" /><span>{!busy ? "Use my hands" : hands.done === 0 ? "Starting camera" : hands.done < 1 ? `Loading ${Math.round(hands.done * 100)}%` : "Getting ready"}</span>
    </button>
  );
}
