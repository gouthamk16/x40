import { Detector, type DetectorFiles, type RawHand } from "./detector";

export type ToWorker = { type: "start"; files: DetectorFiles } | { type: "frame"; picture: ImageBitmap; time: number };
export type FromWorker =
  | { type: "ready"; onGpu: boolean }
  | { type: "failed"; reason: string }
  | { type: "hands"; hands: RawHand[]; time: number; took: number };

let detector: Detector | null = null;
const reply = (message: FromWorker) => self.postMessage(message);

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === "start") {
      detector = await Detector.create(data.files);
      reply({ type: "ready", onGpu: detector.onGpu });
      return;
    }
    const began = performance.now();
    const hands = detector?.detect(data.picture, data.time) ?? [];
    data.picture.close();
    reply({ type: "hands", hands, time: data.time, took: performance.now() - began });
  } catch (error) {
    reply({ type: "failed", reason: error instanceof Error ? error.message : String(error) });
  }
};
