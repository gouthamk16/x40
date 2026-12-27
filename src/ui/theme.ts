import type { Viewer } from "../scene/viewer";

/** Follows the system's light or dark setting, or the page host's if it sets one. */
export function followTheme(viewer: Viewer): void {
  const system = matchMedia("(prefers-color-scheme: dark)");
  const apply = () => {
    const asked = document.documentElement.dataset.theme, dark = asked ? asked === "dark" : system.matches;
    const css = getComputedStyle(document.documentElement);
    viewer.setColors({ accent: css.getPropertyValue("--accent").trim(), hover: dark ? "#ffffff" : "#17181a", dark });
  };
  system.addEventListener("change", apply);
  new MutationObserver(apply).observe(document.documentElement, { attributeFilter: ["data-theme"] });
  apply();
}
