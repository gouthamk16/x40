import { children } from "./xml";

export type Attributes = Record<string, string>;
type ClassDefaults = Map<string, Attributes>;

const own = (el: Element): Attributes => Object.fromEntries([...el.attributes].map(a => [a.name, a.value]));

/** MuJoCo default classes: a tree where each class inherits its parent's attributes, tag by tag. */
export class Defaults {
  private classes = new Map<string, ClassDefaults>([["main", new Map()]]);

  constructor(root: Element) {
    for (const el of children(root, "default")) this.collect(el, "main", null);
  }

  private collect(el: Element, fallback: string, parent: ClassDefaults | null): void {
    const name = el.getAttribute("class") || fallback;
    const here: ClassDefaults = new Map(parent ?? this.classes.get(name));
    for (const c of children(el)) if (c.tagName !== "default") here.set(c.tagName, { ...here.get(c.tagName), ...own(c) });
    this.classes.set(name, here);
    for (const c of children(el, "default")) this.collect(c, "main", here);
  }

  /** The element's attributes on top of its class. `inherited` is the nearest childclass above it. */
  resolve(el: Element, inherited: string): Attributes {
    const name = el.getAttribute("class") || inherited;
    return { ...(this.classes.get(name) ?? this.classes.get("main"))?.get(el.tagName), ...own(el) };
  }
}
