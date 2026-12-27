import { Color, Euler, Matrix4, Quaternion, SRGBColorSpace, Vector3 } from "three";
import { ModelError, type Rgba, type Triple } from "./model";

export function parseXml(text: string, label: string): Element {
  // Files saved by some Windows tools start with a byte order mark or blank lines, which XML forbids.
  const doc = new DOMParser().parseFromString(declarePrefixes(text.replace(/^[\uFEFF\s]+/, "")), "application/xml");
  const problem = doc.querySelector("parsererror");
  if (problem || !doc.documentElement) {
    const line = problem?.textContent?.match(/line (\d+)/)?.[1];
    throw new ModelError(`${label} is not valid XML${line ? ` (line ${line})` : ""}.`);
  }
  return doc.documentElement;
}

/** ROS tools accept prefixes such as <controller:gazebo> that were never declared. Browsers do not. */
export function declarePrefixes(text: string): string {
  const bare = text.replace(/<!--[\s\S]*?-->/g, "");
  const used = new Set([...bare.matchAll(/<\/?([A-Za-z_][\w.-]*):|\s([A-Za-z_][\w.-]*):[\w.-]+\s*=/g)].map(m => (m[1] ?? m[2])!));
  const missing = [...used].filter(p => p !== "xml" && p !== "xmlns" && !bare.includes(`xmlns:${p}`));
  if (!missing.length) return text;
  return text.replace(/(<!--[\s\S]*?-->)|<([A-Za-z_][\w.:-]*)/g, (all, comment, root) => {
    if (comment || !missing.length) return all;
    return `<${root}${missing.splice(0).map(p => ` xmlns:${p}="undeclared:${p}"`).join("")}`;
  });
}

export const children = (el: Element | null | undefined, tag?: string): Element[] =>
  el ? [...el.children].filter(c => !tag || c.tagName === tag) : [];
export const child = (el: Element | null | undefined, tag: string): Element | null => children(el, tag)[0] ?? null;
export const textOf = (el: Element | null | undefined, tag: string): string | null => child(el, tag)?.textContent?.trim() || null;

export function numbers(text: string | null | undefined): number[] {
  return (text ?? "").trim().split(/[\s,]+/).filter(Boolean).map(Number).map(n => (Number.isFinite(n) ? n : 0));
}
export function triple(text: string | null | undefined, fallback: Triple = [0, 0, 0]): Triple {
  const n = numbers(text);
  if (n.length === 1 && fallback[0] === 1) return [n[0]!, n[0]!, n[0]!];
  return n.length >= 3 ? [n[0]!, n[1]!, n[2]!] : fallback;
}
export function numberOr<T>(text: string | null | undefined, fallback: T): number | T {
  if (text === null || text === undefined || text.trim() === "") return fallback;
  const n = Number(text);
  return Number.isNaN(n) ? fallback : n;
}
export function rgba(text: string | null | undefined): Rgba | null {
  const n = numbers(text);
  return n.length >= 3 ? [n[0]!, n[1]!, n[2]!, n[3] ?? 1] : null;
}
export const toColor = (c: Rgba): Color => new Color().setRGB(c[0], c[1], c[2], SRGBColorSpace);

/** Roll, pitch, yaw about fixed axes, as URDF and SDF use them. */
export const fromRpy = ([r, p, y]: Triple): Quaternion => new Quaternion().setFromEuler(new Euler(r, p, y, "ZYX"));

export function transform(at: Triple, turn: Quaternion = new Quaternion()): Matrix4 {
  return new Matrix4().compose(new Vector3(...at), turn, new Vector3(1, 1, 1));
}

export function unitAxis(v: Triple, fallback: Triple): Vector3 {
  const axis = new Vector3(...v);
  return axis.lengthSq() > 1e-12 ? axis.normalize() : new Vector3(...fallback);
}
