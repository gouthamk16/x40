import type { Spot } from "./hand";

const PULL = 30;          // px: a pointer this close to a control sticks to it
const CONTROLS = "button, input[type=range], a[href], [role=treeitem], label[data-hand]";

/** What a hand is pointing at on the page, or null when it is over the 3D view. */
export interface PageTarget {
  element: HTMLElement;
  /** Where the pointer should rest, in pixels. */
  at: Spot;
}

export function targetAt(x: number, y: number): PageTarget | null {
  const top = document.elementFromPoint(x, y);
  const direct = top?.closest<HTMLElement>(CONTROLS);
  if (direct && !isOff(direct)) return { element: direct, at: { x, y } };
  let best: PageTarget | null = null, nearest = PULL;
  for (const element of document.querySelectorAll<HTMLElement>("[data-hand]")) {
    if (isOff(element)) continue;
    const r = element.getBoundingClientRect();
    if (!r.width || getComputedStyle(element).visibility === "hidden") continue;
    const at = { x: Math.min(r.right - 4, Math.max(r.left + 4, x)), y: Math.min(r.bottom - 4, Math.max(r.top + 4, y)) };
    const away = Math.hypot(at.x - x, at.y - y);
    if (away < nearest) { nearest = away; best = { element, at }; }
  }
  if (best) return best;
  // A panel's own background still blocks the model behind it.
  const surface = top?.closest<HTMLElement>("[data-surface]");
  return surface ? { element: surface, at: { x, y } } : null;
}
const isOff = (e: HTMLElement) => (e as HTMLButtonElement).disabled === true || e.closest("[inert], [hidden]") !== null;

export function press(target: PageTarget): void {
  target.element.focus({ preventScroll: true });
  if (!isSlider(target.element)) target.element.click();
}
export const isSlider = (e: HTMLElement): e is HTMLInputElement => e instanceof HTMLInputElement && e.type === "range";

/** Moves a slider by the distance the hand travelled, so grabbing it never makes it jump. */
export function slide(slider: HTMLInputElement, dx: number): void {
  const min = Number(slider.min), max = Number(slider.max), width = slider.getBoundingClientRect().width || 1;
  const exact = Number(slider.dataset.exact ?? slider.value) + (dx / width) * (max - min);
  const value = Math.min(max, Math.max(min, exact));
  slider.dataset.exact = String(value);
  slider.value = String(value);
  slider.dispatchEvent(new Event("input", { bubbles: true }));
}
export const letGo = (element: HTMLElement): void => { delete element.dataset.exact; };

export function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let e: HTMLElement | null = element; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  return null;
}
