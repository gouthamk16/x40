import loaderUrl from "@mediapipe/tasks-vision/vision_wasm_module_internal.js?url";
import programUrl from "@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url";
import { fromBase64 } from "../../files/base64";
import { bundle } from "./bundle";
import { Detector, type DetectorFiles, type RawHand } from "./detector";
import landmarksUrl from "./network/hand_landmarks_detector.tflite.txt?url";
import palmUrl from "./network/hand_detector.tflite.txt?url";
import type { FromWorker, ToWorker } from "./worker";

const START_LIMIT = 25_000;      // ms before giving up on the worker
const DARK = 38;                 // average brightness, of 255, below which tracking gets unreliable
const APPROX_BYTES = 21.6e6;     // hosts that compress do not say how much is coming

export interface Reading { hands: RawHand[]; time: number }
export interface Health { rate: number; delay: number; dark: boolean; onGpu: boolean }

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

type Engine = { onGpu: boolean; read: (video: HTMLVideoElement, time: number) => Promise<{ hands: RawHand[]; took: number }>; close: () => void };

function inWorker(files: DetectorFiles): Promise<Engine> {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const send = (message: ToWorker, transfer: Transferable[] = []) => worker.postMessage(message, transfer);
  return new Promise((ok, fail) => {
    const stop = (reason: string) => { worker.terminate(); fail(new Error(reason)); };
    const timer = setTimeout(() => stop("the tracking worker did not start"), START_LIMIT);
    let answer: ((message: Extract<FromWorker, { type: "hands" }>) => void) | null = null, refuse: ((e: Error) => void) | null = null;
    worker.onerror = e => { clearTimeout(timer); stop(e.message || "the tracking worker could not load"); refuse?.(new Error("tracking stopped")); };
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === "hands") answer?.(data);
      else if (data.type === "failed") { clearTimeout(timer); refuse ? refuse(new Error(data.reason)) : stop(data.reason); }
      else {
        clearTimeout(timer);
        ok({
          onGpu: data.onGpu, close: () => worker.terminate(),
          read: async (video, time) => {
            const picture = await createImageBitmap(video);
            return new Promise((done, broken) => { answer = done; refuse = broken; send({ type: "frame", picture, time }, [picture]); });
          },
        });
      }
    };
    send({ type: "start", files });
  });
}

async function onPage(files: DetectorFiles): Promise<Engine> {
  const detector = await Detector.create(files);
  return {
    onGpu: detector.onGpu, close: () => detector.close(),
    read: async (video, time) => { const began = performance.now(); return { hands: detector.detect(video, time), took: performance.now() - began }; },
  };
}

/** Camera in, hands out. Always reads the newest frame, and skips frames rather than fall behind. */
export class HandTracker {
  private stream: MediaStream | null = null;
  private engine: Engine | null = null;
  private running = false;
  private lastTime = 0;
  private readonly probe = Object.assign(document.createElement("canvas"), { width: 16, height: 12 }).getContext("2d", { willReadFrequently: true })!;
  readonly health: Health = { rate: 0, delay: 0, dark: false, onGpu: false };

  constructor(readonly video: HTMLVideoElement, private onReading: (reading: Reading) => void, private onStop: (error: Error) => void) {}

  async start(progress: (done: number) => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("no camera access", "NotAllowedError");
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60, min: 15 } } })
      .catch(error => { if (error.name !== "OverconstrainedError") throw error; return navigator.mediaDevices.getUserMedia({ video: true }); });
    this.stream.getVideoTracks()[0]?.addEventListener("ended", () => this.fail(new Error("The camera was disconnected.")));
    this.video.srcObject = this.stream;
    await this.video.play();
    if (!this.engine) {
      const files = await gather(progress);
      this.engine = await inWorker(files).catch(reason => { console.warn("Tracking runs on the page:", reason); return onPage(files); });
    }
    this.health.onGpu = this.engine.onGpu;
    this.running = true;
    void this.loop();
  }

  private async loop(): Promise<void> {
    let last = performance.now(), checked = 0;
    while (this.running && this.engine) {
      await this.nextFrame();
      if (!this.running) return;
      const time = Math.max(this.lastTime + 1, performance.now());   // the detector refuses repeated times
      this.lastTime = time;
      try {
        const { hands } = await this.engine.read(this.video, time);
        if (!this.running) return;
        const now = performance.now();
        this.health.rate += (1000 / Math.max(1, now - last) - this.health.rate) * 0.1;
        this.health.delay += (now - time - this.health.delay) * 0.1;
        last = now;
        if (now - checked > 1000) { checked = now; this.health.dark = this.brightness() < DARK; }
        this.onReading({ hands, time });
      } catch (error) { this.fail(error instanceof Error ? error : new Error(String(error))); }
    }
  }

  private seen = -1;
  /** Resolves at once when a frame is already waiting, so none of its age is wasted. */
  private nextFrame(): Promise<void> {
    if (this.video.currentTime !== this.seen && this.video.readyState >= 2) { this.seen = this.video.currentTime; return Promise.resolve(); }
    return new Promise(next => {
      const timer = setTimeout(next, 250);     // the callback never fires while the page is hidden
      this.video.requestVideoFrameCallback(() => { clearTimeout(timer); this.seen = this.video.currentTime; next(); });
    });
  }
  private brightness(): number {
    this.probe.drawImage(this.video, 0, 0, 16, 12);
    const { data } = this.probe.getImageData(0, 0, 16, 12);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11;
    return sum / (data.length / 4);
  }

  private fail(error: Error): void { if (this.running) { this.stop(); this.onStop(error); } }
  stop(): void {
    this.running = false;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}
