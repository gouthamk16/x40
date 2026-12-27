const PULL = 16;          // px: a pointer this close to a control counts as on it
const CONTROLS = "button, input[type=range], a[href], [role=treeitem], label[data-hand]";

/** What a hand is pointing at on the page, or null when it is over the 3D view. */
export interface PageTarget { element: HTMLElement }

export function targetAt(x: number, y: number): PageTarget | null {
  const top = document.elementFromPoint(x, y);
  const direct = top?.closest<HTMLElement>(CONTROLS);
  if (direct && !isOff(direct)) return { element: direct };
  let best: PageTarget | null = null, nearest = PULL;
  for (const element of document.querySelectorAll<HTMLElement>("[data-hand]")) {
    if (isOff(element)) continue;
    const r = element.getBoundingClientRect();
    if (!r.width || getComputedStyle(element).visibility === "hidden") continue;
    const away = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (away < nearest) { nearest = away; best = { element }; }
  }
  if (best) return best;
  // A panel's own background still blocks the model behind it.
  const surface = top?.closest<HTMLElement>("[data-surface]");
  return surface ? { element: surface } : null;
}
const isOff = (e: HTMLElement) => (e as HTMLButtonElement).disabled === true || e.closest("[inert], [hidden]") !== null;

/** Something that pointing can press. Sliders are dragged with a pinch instead. */
export const isPressable = ({ element }: PageTarget): boolean => element.matches(CONTROLS) && !isSlider(element);
export function press({ element }: PageTarget): void {
  element.focus({ preventScroll: true });
  element.click();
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
