import { HandLandmarker } from "@mediapipe/tasks-vision";

export interface Point { x: number; y: number; z: number }
/** One detected hand: 21 points in the picture (0 to 1), and the same points in metres. */
export interface RawHand { landmarks: Point[]; world: Point[] }

export interface DetectorFiles { loaderUrl: string; program: ArrayBuffer; networks: Uint8Array }

/** True for a real graphics chip. Browsers without one imitate it on the processor, many times slower. */
function hasGraphics(): boolean {
  const gl = new OffscreenCanvas(1, 1).getContext("webgl2"), info = gl?.getExtension("WEBGL_debug_renderer_info");
  const name = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : "software";
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return !/swiftshader|llvmpipe|software|basic render/i.test(name);
}

/** Runs in the worker, or on the page where workers are not available. */
export class Detector {
  private constructor(private landmarker: HandLandmarker, readonly onGpu: boolean) {}

  static async create({ loaderUrl, program, networks }: DetectorFiles): Promise<Detector> {
    const files = { wasmLoaderPath: loaderUrl, wasmBinaryPath: URL.createObjectURL(new Blob([program], { type: "application/wasm" })) };
    const make = (delegate: "GPU" | "CPU") => HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: networks.slice(), delegate },
      runningMode: "VIDEO", numHands: 2,
      minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.5,
    });
    // Some laptops have no graphics path the detector can use. The processor is slower but works.
    if (hasGraphics()) try { return new Detector(await make("GPU"), true); } catch (error) { console.warn("Tracking without the graphics chip:", error); }
    return new Detector(await make("CPU"), false);
  }

  detect(picture: ImageBitmap | HTMLVideoElement, time: number): RawHand[] {
    const found = this.landmarker.detectForVideo(picture, time);
    return found.landmarks.map((landmarks, i) => ({ landmarks, world: found.worldLandmarks[i]! }));
  }
  close(): void { this.landmarker.close(); }
}
