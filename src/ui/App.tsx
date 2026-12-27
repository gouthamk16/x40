import { useEffect, useRef } from "preact/hooks";
import { useSignal } from "@preact/signals";
import { connect, openFiles, openFirst, viewer } from "../app/actions";
import * as state from "../app/state";
import { fromDrop } from "../files/intake";
import { handControl } from "../input/hands/control";
import { attachKeyboard } from "../input/keyboard";
import { attachMouse } from "../input/mouse";
import { CameraCard, drawTracked, video } from "./CameraCard";
import { Dock } from "./Dock";
import { Guide } from "./Guide";
import { drawHands } from "./hand-drawing";
import { Icon } from "./icons";
import { Inspector } from "./Inspector";
import { OpenSheet } from "./OpenSheet";
import { Overlay, placeLabels } from "./Overlay";
import { SidePanel } from "./SidePanel";
import { followTheme } from "./theme";
import { TopBar } from "./TopBar";

const ROOMY = 900;   // px: narrower windows lay panels over the model instead of beside it
const PHONE = 700;   // px: panels take the lower half

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => start(canvas.current!), []);
  useEffect(() => { resize(); }, [state.panel.value, state.selected.value, state.bare.value, state.handsOn.value, state.phase.value.kind]);
  const { value: phase } = state.phase, ready = phase.kind === "ready";
  return (
    <div class={`app ${state.touching.value ? "touching" : ""}`} data-tool={state.tool.value} data-bare={state.bare.value} data-hands={state.handsOn.value}>
      <canvas ref={canvas} id="stage" data-tool={state.tool.value} tabIndex={0} aria-label="3D model. Drag to turn, scroll to zoom, click a part for details. Arrow keys turn, plus and minus zoom." />
      <Overlay />
      {!state.bare.value && <><TopBar /><SidePanel /><div class="right"><Inspector /><CameraCard /></div>{ready && <Dock />}<Guide /></>}
      {state.bare.value && <button class="unbare" type="button" data-hand onClick={() => { state.bare.value = false; }}><Icon name="bare" />Show controls</button>}
      <Loading />
      <Notice />
      <DropZone />
      <OpenSheet />
    </div>
  );
}

function resize(): void {
  const bare = state.bare.value, roomy = innerWidth >= ROOMY && !bare;
  const half = innerWidth <= PHONE && !bare && (state.panel.value || state.selected.value);
  viewer.resize(innerWidth, innerHeight, devicePixelRatio || 1, {
    left: roomy && state.panel.value ? 316 : 0, right: 0,
    top: bare ? 0 : 60, bottom: half ? innerHeight * 0.5 : bare ? 0 : state.handsOn.value ? 96 : 76,
  });
}

function start(canvas: HTMLCanvasElement): () => void {
  connect(canvas);
  followTheme(viewer);
  attachMouse(canvas);
  attachKeyboard();
  viewer.onDraw = placeLabels;
  addEventListener("resize", resize);
  resize();
  void openFirst().then(() => handControl.resume(video));
  let before = performance.now(), running = true;
  const tick = (now: number) => {
    if (!running) return;
    const dt = Math.min(0.05, Math.max(0, (now - before) / 1000));
    before = now;
    handControl.frame(now);
    viewer.advance(dt);
    drawHands();
    drawTracked();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return () => { running = false; };
}

function Loading() {
  const { value: phase } = state.phase;
  if (phase.kind !== "loading") return null;
  return <div class="loading" role="status"><span>Opening {phase.name}</span><progress max="1" value={phase.done || undefined} /></div>;
}

function Notice() {
  const notice = state.notice.value;
  useEffect(() => {
    if (!notice || notice.bad) return;
    const timer = setTimeout(() => { state.notice.value = null; }, 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  return <div class="notice" data-surface data-bad={notice.bad} role={notice.bad ? "alert" : "status"}><p>{notice.text}</p><button class="quiet" type="button" data-hand aria-label="Dismiss" onClick={() => { state.notice.value = null; }}><Icon name="close" /></button></div>;
}

function DropZone() {
  const over = useSignal(false);
  useEffect(() => {
    let depth = 0;
    const isFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const set = (d: number) => { depth = d; over.value = d > 0; };
    const on = { dragenter: (e: DragEvent) => { if (isFiles(e)) set(depth + 1); }, dragleave: () => set(Math.max(0, depth - 1)), dragover: (e: DragEvent) => { if (isFiles(e)) e.preventDefault(); },
      drop: (e: DragEvent) => { if (!isFiles(e)) return; e.preventDefault(); set(0); state.opening.value = false; void openFiles(fromDrop(e.dataTransfer!)); } };
    for (const [type, act] of Object.entries(on)) addEventListener(type, act as EventListener);
    return () => { for (const [type, act] of Object.entries(on)) removeEventListener(type, act as EventListener); };
  }, []);
  return over.value ? <div class="dropping"><p>Drop to open</p></div> : null;
}
