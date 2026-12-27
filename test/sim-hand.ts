import type { RawHand } from "../src/input/hands/detector";
import { HAND_SHAPES } from "../src/ui/hand-shapes";

export type SimPose = "relaxed" | "pinch" | "palm" | "fist";
const FIST: [number, number][] = [[-15,50],[15,36],[36,6],[35,-24],[20,-42],[34,-26],[32,-50],[29,-23],[30,-9],[11,-26],[9,-49],[8,-13],[11,-4],[-12,-21],[-13,-39],[-11,-6],[-9,2],[-36,-15],[-34,-27],[-30,-5],[-28,2]];
/** A hand at ease: fingers together, thumb and index a little apart. Pinching moves only those two. */
const EASY: [number, number][] = [[4,50],[17,38],[30,26],[38,12],[42,-2],[6,1],[13,-14],[17,-26],[18,-36],[-3,-1],[-1,-22],[1,-36],[2,-48],[-12,3],[-10,-16],[-9,-30],[-8,-42],[-18,13],[-20,-4],[-19,-17],[-18,-28]];
const THUMB_AND_INDEX = [1, 2, 3, 4, 5, 6, 7, 8];
const EASY_PINCH = EASY.map((p, i): [number, number] => (THUMB_AND_INDEX.includes(i) ? HAND_SHAPES.pinch[i]! : p));
const SHAPES: Record<SimPose, [number, number][]> = { relaxed: EASY, pinch: EASY_PINCH, palm: HAND_SHAPES.palm, fist: FIST };

export const CAMERA_ASPECT = 4 / 3;
/** A small repeatable random source, so a failing test fails every time. */
export function noise(seed: number): () => number {
  let s = seed;
  const next = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

export interface SimHand { x: number; y: number; pose: SimPose; towards?: SimPose; mix?: number; size?: number; mirror?: boolean }
/** x and y place the hand in the mirrored camera picture, 0 to 1. Jitter is in picture heights. */
export function simHand({ x, y, pose, towards = pose, mix = 0, size = 0.32, mirror = false }: SimHand, random: () => number, jitter = 0.002): RawHand {
  const shape = SHAPES[pose].map(([px, py], i): [number, number] => {
    const [qx, qy] = SHAPES[towards][i]!;
    return [px + (qx - px) * mix, py + (qy - py) * mix];
  });
  const flip = mirror ? -1 : 1;
  const landmarks = shape.map(([px, py]) => ({ x: 1 - (x + (flip * px * size) / 100 / CAMERA_ASPECT) + random() * jitter, y: y + (py * size) / 100 + random() * jitter, z: 0 }));
  return { landmarks, world: shape.map(([px, py]) => ({ x: (px * 0.17) / 100, y: (py * 0.17) / 100, z: 0 })) };
}
