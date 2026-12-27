import { useEffect, useRef } from "preact/hooks";
import * as state from "../app/state";
import { handControl, shown } from "../input/hands/control";
import { showGuide } from "../input/hands/guide";
import { FINGERS, PALM } from "./hand-shapes";
import { Icon } from "./icons";

export const video = Object.assign(document.createElement("video"), { muted: true, playsInline: true });

/** A small view of the camera, to see at a glance what is being tracked. */
export function CameraCard() {
  const slot = useRef<HTMLDivElement>(null), on = state.handsOn.value, open = on && state.showCamera.value;
  useEffect(() => { slot.current?.prepend(video); if (on) void video.play().catch(() => undefined); }, [open, on]);
  if (!on) return null;
  const setCamera = (value: boolean) => { state.showCamera.value = value; state.store("camera", value ? "1" : "0"); };
  const hint = state.handHint.value;
  if (!open) return <div class="camera small chrome" data-surface>{hint && <p role="status">{hint}</p>}<button type="button" data-hand onClick={() => setCamera(true)}><Icon name="camera" />Show camera</button></div>;
  return (
    <div class="camera chrome" data-surface>
      <div class="picture" ref={slot}><canvas id="tracked" width="320" height="240" /></div>
      {hint && <p role="status">{hint}</p>}
      <label title="How far the model turns and moves with your hand. Pointing stays the same"><span>Speed</span><input id="hand-speed" data-hand type="range" min="0.5" max="2" step="any" value={state.handSpeed.value} style={{ "--part": (state.handSpeed.value - 0.5) / 1.5 }} onInput={e => handControl.setSpeed(Number(e.currentTarget.value))} /></label>
      <div class="actions"><button type="button" data-hand aria-pressed={state.guide.value} onClick={() => showGuide(!state.guide.value)}>Guide</button><button type="button" data-hand onClick={() => setCamera(false)}>Hide camera</button></div>
    </div>
  );
}

/** Marks the tracked fingers over the camera picture. */
export function drawTracked(): void {
  const canvas = document.querySelector<HTMLCanvasElement>("#tracked"), ink = canvas?.getContext("2d");
  if (!canvas || !ink) return;
  ink.clearRect(0, 0, canvas.width, canvas.height);
  ink.lineCap = ink.lineJoin = "round";
  for (const hand of shown.hands) {
    ink.beginPath();
    for (const line of [...FINGERS, [...PALM, 0]]) line.forEach((i, k) => { const p = hand.camera[i]!; ink[k ? "lineTo" : "moveTo"](p.x * canvas.width, p.y * canvas.height); });
    // A dark edge keeps the lines visible over any background.
    ink.lineWidth = 6; ink.strokeStyle = "rgb(0 0 0 / .45)"; ink.stroke();
    ink.lineWidth = 3; ink.strokeStyle = hand.pose === "pinch" ? "#ff5a1f" : "#fff"; ink.stroke();
  }
}
