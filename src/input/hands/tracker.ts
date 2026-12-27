import loaderUrl from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import programUrl from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import { fromBase64 } from "../../files/base64";
import { bundle } from "./bundle";
import { Detector, type DetectorFiles, type RawHand } from "./detector";
import landmarksUrl from "./network/hand_landmarks_detector.tflite.txt?url";
import palmUrl from "./network/hand_detector.tflite.txt?url";

const DARK = 38;                 // average brightness, of 255, below which tracking gets unreliable
const APPROX_BYTES = 21.6e6;     // hosts that compress do not say how much is coming

export interface Reading { hands: RawHand[]; time: number }
export interface Health { rate: number; dark: boolean }

async function download(url: string, got: (bytes: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Hand tracking file missing (${response.status})`);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array<ArrayBuffer>>) { chunks.push(chunk); got(chunk.length); }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

async function gather(progress: (done: number) => void): Promise<DetectorFiles> {
  let bytes = 0;
  const got = (n: number) => progress(Math.min(1, (bytes += n) / APPROX_BYTES));
  const [program, palm, landmarks] = await Promise.all([programUrl, palmUrl, landmarksUrl].map(url => download(new URL(url, location.href).href, got)));
  const text = (data: Uint8Array) => fromBase64(new TextDecoder().decode(data));
  return {
    loaderUrl: new URL(loaderUrl, location.href).href, program: program!.buffer,
    networks: bundle({ "hand_detector.tflite": text(palm!), "hand_landmarks_detector.tflite": text(landmarks!) }),
  };
}

/** Camera in, hands out. Reads on the page, in step with the drawing, so the model answers in the same
 *  frame. The first version worked this way, and felt better to a real person than a background worker. */
export class HandTracker {
  private stream: MediaStream | null = null;
  private detector: Detector | null = null;
  private running = false;
  private seen = -1;
  private last = 0;
  private lightAt = 0;
  private readonly probe = Object.assign(document.createElement("canvas"), { width: 16, height: 12 }).getContext("2d", { willReadFrequently: true })!;
  readonly health: Health = { rate: 0, dark: false };

  constructor(readonly video: HTMLVideoElement, private onStop: (error: Error) => void) {}

  async start(progress: (done: number) => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("no camera access", "NotAllowedError");
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } } });
    this.stream.getVideoTracks()[0]?.addEventListener("ended", () => { if (this.running) this.onStop(new Error("The camera was disconnected.")); });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.detector ??= await Detector.create(await gather(progress));
    Object.assign(this.health, { rate: 0, dark: false });
    this.running = true;
  }

  /** Called on every screen refresh. Returns nothing until the camera has a new picture. */
  read(time: number): Reading | null {
    const { video } = this;
    if (!this.running || !this.detector || video.currentTime === this.seen || video.readyState < 2) return null;
    this.seen = video.currentTime;
    const hands = this.detector.detect(video, time);
    this.health.rate += (1000 / Math.max(1, time - this.last) - this.health.rate) * 0.1;
    this.last = time;
    if (hands.length) this.health.dark = false;
    return { hands, time };
  }
  /** Looks at the light only while no hand is found, because reading a picture back is slow. */
  checkLight(time: number): void {
    if (time - this.lightAt < 1000) return;
    this.lightAt = time;
    this.probe.drawImage(this.video, 0, 0, 16, 12);
    const { data } = this.probe.getImageData(0, 0, 16, 12);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11;
    this.health.dark = sum / (data.length / 4) < DARK;
  }

  stop(): void {
    this.running = false;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}
