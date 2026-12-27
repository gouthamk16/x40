import * as state from "../app/state";
import { guideRows, showGuide, type GuideRow } from "../input/hands/guide";
import { HandPicture } from "./HandPicture";
import { Icon } from "./icons";

/** What each hand movement does. Stays beside the model, see-through, until the person hides it. */
export function Guide() {
  if (state.hands.value.kind === "off" || !state.guide.value) return null;
  return (
    <aside class="guide" data-surface aria-label="What your hands do">
      <ul>{guideRows(state.tool.value, state.severalParts.value, state.exploded.value).map(row => <Row key={row.step} {...row} />)}</ul>
      <button type="button" data-hand class="quiet" onClick={() => showGuide(false)}><Icon name="close" />Hide this guide</button>
    </aside>
  );
}

function Row({ step, hand, two, how, does }: GuideRow) {
  const done = state.guideDone.value.has(step);
  return (
    <li data-now={state.guideNow.value === step} data-step={step}>
      <span class="figure">{two && <HandPicture shape={hand} flip />}<HandPicture shape={hand} /></span>
      <span><b>{how}</b><span>{does}</span></span>
      {done && <Icon name="done" />}
    </li>
  );
}
