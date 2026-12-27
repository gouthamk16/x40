import { shown, type ShownHand } from "../input/hands/control";
import { FINGERS, PALM } from "./hand-shapes";

// Your hands, drawn over the model at a fixed size: big enough to read the fingers, small enough to see
// the model. The fingertip sits exactly on the spot being pointed at.
const PALM_SIZE = 0.066;           // of the window's height, which makes a whole hand about a sixth of it
const SMALLEST = 38, LARGEST = 78; // px
const ROOM = 4.2;                  // palm sizes from the fingertip to the edge of the drawing
const FINGER = 0.36, SKIN = 0.32;  // finger width in palm sizes, and how solid the hand is
const ACCENT = "#ff5a1f", DARK = "rgb(20 21 23)";

const drawn: (ShownHand | undefined)[] = [];
const mould = document.createElement("canvas");

/** Draws the hands exactly as last read. Easing them would make them trail behind the real ones. */
export function drawHands(): void {
  [0, 1].forEach(i => {
    const hand = shown.drawn[i], canvas = document.querySelector<HTMLCanvasElement>(`#hand-${i}`);
    if (!canvas) return;
    canvas.hidden = !hand;
    if (!hand || drawn[i] === hand) return;
    drawn[i] = hand;
    draw(canvas, hand);
  });
}

function draw(canvas: HTMLCanvasElement, hand: ShownHand): void {
  const palm = Math.min(LARGEST, Math.max(SMALLEST, innerHeight * PALM_SIZE)), half = Math.round(palm * ROOM), ratio = Math.min(2, devicePixelRatio || 1), size = half * 2 * ratio;
  if (canvas.width !== size) { canvas.width = canvas.height = mould.width = mould.height = size; canvas.style.width = canvas.style.height = `${half * 2}px`; }
  if (mould.width !== size) mould.width = mould.height = size;
  canvas.style.transform = `translate(${hand.x - half}px, ${hand.y - half}px)`;
  const ink = canvas.getContext("2d")!, shape = mould.getContext("2d")!;
  for (const c of [ink, shape]) {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, size, size);
    c.setTransform(ratio, 0, 0, ratio, half * ratio, half * ratio);
    c.lineCap = c.lineJoin = "round";
  }
  const path = outlineOf(hand.outline.map(p => ({ x: p.x * palm, y: p.y * palm }))), width = palm * FINGER;
  // The edge is the hand drawn a little too large, with the hand itself cut out of it.
  shape.globalCompositeOperation = "source-over";
  fill(shape, path, width + 5, DARK);
  fill(shape, path, width + 2, hand.pinched ? ACCENT : "#fff");
  shape.globalCompositeOperation = "destination-out";
  fill(shape, path, width - 2, "#000");
  ink.globalAlpha = hand.active ? 1 : 0.4;
  stamp(ink, mould, half);
  shape.globalCompositeOperation = "source-over";
  shape.clearRect(-half, -half, half * 2, half * 2);
  fill(shape, path, width - 2, "#fff");
  ink.globalAlpha *= SKIN;
  stamp(ink, mould, half);
  ink.globalAlpha = 1;
  if (hand.chosen) tick(ink);
  else if (hand.filling > 0) circle(ink, hand.filling);
  else if (hand.active) target(ink, hand, palm);
}

function outlineOf(p: { x: number; y: number }[]): { palm: Path2D; fingers: Path2D } {
  const palm = new Path2D(), fingers = new Path2D();
  PALM.forEach((i, k) => palm[k ? "lineTo" : "moveTo"](p[i]!.x, p[i]!.y));
  palm.closePath();
  for (const finger of FINGERS) finger.forEach((i, k) => fingers[k ? "lineTo" : "moveTo"](p[i]!.x, p[i]!.y));
  return { palm, fingers };
}
function fill(ink: CanvasRenderingContext2D, { palm, fingers }: ReturnType<typeof outlineOf>, width: number, color: string): void {
  ink.fillStyle = ink.strokeStyle = color;
  ink.lineWidth = width;
  ink.fill(palm); ink.stroke(palm); ink.stroke(fingers);
}
function stamp(ink: CanvasRenderingContext2D, from: HTMLCanvasElement, half: number): void { ink.drawImage(from, -half, -half, half * 2, half * 2); }

/** A ring on the exact spot: the fingertip, or between the fingers while they pinch. It closes with the fingers and fills when they meet. */
function target(ink: CanvasRenderingContext2D, { mark, closing, pinched, onControl }: ShownHand, palm: number): void {
  const x = mark.x * palm, y = mark.y * palm;
  ink.beginPath();
  ink.arc(x, y, 15 - 7 * closing, 0, Math.PI * 2);
  ink.lineWidth = 6; ink.strokeStyle = "rgb(20 21 23 / .55)"; ink.stroke();
  ink.lineWidth = 3; ink.strokeStyle = ACCENT; ink.stroke();
  ink.fillStyle = ACCENT;
  if (!pinched) { ink.globalAlpha = onControl ? 0.45 : 0; ink.fill(); ink.globalAlpha = 1; ink.beginPath(); ink.arc(x, y, 2.5, 0, Math.PI * 2); }
  ink.fill();
}

const CIRCLE = 17;   // px
/** Fills clockwise around the fingertip while it keeps pointing at something that can be chosen. */
function circle(ink: CanvasRenderingContext2D, filled: number): void {
  const ring = (width: number, color: string, share: number) => {
    ink.beginPath();
    ink.arc(0, 0, CIRCLE, -Math.PI / 2, (share * 2 - 0.5) * Math.PI);
    ink.lineWidth = width; ink.strokeStyle = color; ink.stroke();
  };
  ring(10, DARK, 1); ring(6, "#fff", 1); ring(6, ACCENT, filled);
  ink.beginPath(); ink.arc(0, 0, 3, 0, Math.PI * 2);
  ink.fillStyle = ACCENT; ink.fill();
}
/** Says that it has been chosen. */
function tick(ink: CanvasRenderingContext2D): void {
  ink.beginPath(); ink.arc(0, 0, CIRCLE + 3, 0, Math.PI * 2);
  ink.fillStyle = ACCENT; ink.fill();
  ink.lineWidth = 2; ink.strokeStyle = DARK; ink.stroke();
  ink.beginPath(); ink.moveTo(-8, 0.5); ink.lineTo(-2.5, 6); ink.lineTo(8, -5.5);
  ink.lineWidth = 3.5; ink.stroke();
}
