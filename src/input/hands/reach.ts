import type { Spot } from "./hand";

// The part of the camera picture that stands for the whole screen, in fractions of the picture. It is a
// little smaller than the picture, because a hand near the edge is half out of view. It never moves or
// changes size: the same place in the air must always be the same place on the screen, or people cannot
// learn to point. It sits high because the hand hangs below the fingertip that points.
const LEFT = 0.14, WIDE = 0.72, TOP = 0.08, TALL = 0.64;

/** Points in the picture are mirrored and in picture heights, so moving right moves right. */
export const fromCamera = (p: Spot, cameraAspect: number): Spot => ({ x: (1 - p.x) * cameraAspect, y: p.y });

/** Picture to screen, in fractions of the screen. Can lie outside 0 to 1. */
export const toScreen = (p: Spot, cameraAspect: number): Spot => ({ x: (p.x / cameraAspect - LEFT) / WIDE, y: (p.y - TOP) / TALL });
