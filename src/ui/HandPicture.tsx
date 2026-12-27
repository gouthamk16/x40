import { FINGERS, HAND_SHAPES, PALM, type HandShapeName } from "./hand-shapes";

/** A small solid hand, drawn from a real tracked one. */
export function HandPicture({ shape, flip = false }: { shape: HandShapeName; flip?: boolean }) {
  const p = HAND_SHAPES[shape], line = (ids: number[]) => `M${ids.map(i => p[i]!.join(" ")).join("L")}`;
  return (
    <svg class="hand" viewBox="-62 -62 124 124" aria-hidden="true" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" style={flip ? { transform: "scaleX(-1)" } : undefined}>
      <path d={`${line(PALM)}Z`} fill="currentColor" stroke-width="11" /><path d={FINGERS.map(line).join("")} fill="none" stroke-width="12" />
    </svg>
  );
}
