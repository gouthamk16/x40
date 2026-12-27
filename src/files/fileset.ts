/** The files the user opened, looked up by path the way robot formats refer to them. */
export class FileSet {
  private readonly files = new Map<string, Blob>();
  private readonly links = new Map<string, string>();

  constructor(entries: Iterable<[string, Blob]> = []) {
    for (const [path, blob] of entries) this.files.set(tidy(path), blob);
  }

  get paths(): string[] { return [...this.files.keys()]; }
  get size(): number { return this.files.size; }
  entries(): [string, Blob][] { return [...this.files.entries()]; }

  merge(other: FileSet): FileSet { return new FileSet([...this.entries(), ...other.entries()]); }

  private get(path: string): Blob {
    const blob = this.files.get(path);
    if (!blob) throw new Error(`File not found: ${path}`);
    return blob;
  }
  text(path: string): Promise<string> { return this.get(path).text(); }
  buffer(path: string): Promise<ArrayBuffer> { return this.get(path).arrayBuffer(); }

  /** A blob: address, for loaders that insist on fetching. Freed by dispose(). */
  url(path: string): string {
    let url = this.links.get(path);
    if (!url) this.links.set(path, (url = URL.createObjectURL(this.get(path))));
    return url;
  }
  dispose(): void {
    for (const url of this.links.values()) URL.revokeObjectURL(url);
    this.links.clear();
  }

  /**
   * Finds what a reference such as package://robot/meshes/arm.stl or ../meshes/arm.stl means.
   * Folders are often opened from the middle of a workspace, so when the exact path is missing the
   * file sharing the longest tail of the reference wins.
   */
  resolve(reference: string, from = ""): string | null {
    const wanted = tidy(decode(reference.replace(/^[a-z]+:\/\/\/?/i, "").replace(/^\$\(find ([^)]+)\)/, "$1")));
    const beside = tidy(`${folderOf(from)}/${wanted}`);
    if (this.files.has(beside)) return beside;
    if (this.files.has(wanted)) return wanted;
    return this.closest(wanted, from);
  }

  private closest(wanted: string, from: string): string | null {
    const tail = wanted.toLowerCase().split("/").reverse();
    let best: string | null = null, bestScore = 0;
    for (const path of this.files.keys()) {
      const parts = path.toLowerCase().split("/").reverse();
      let shared = 0;
      while (shared < tail.length && shared < parts.length && parts[shared] === tail[shared]) shared++;
      if (!shared) continue;
      const score = shared * 1000 + sharedStart(path, from) - parts.length / 100;
      if (score > bestScore) { best = path; bestScore = score; }
    }
    return best;
  }
}

export const folderOf = (path: string): string => path.replace(/[^/]*$/, "").replace(/\/$/, "");
export const nameOf = (path: string): string => path.replace(/^.*\//, "");
export const extensionOf = (path: string): string => path.match(/\.([^./]+)$/)?.[1]?.toLowerCase() ?? "";

function sharedStart(a: string, b: string): number {
  const p = a.split("/"), q = b.split("/");
  let n = 0;
  while (n < p.length - 1 && p[n] === q[n]) n++;
  return n;
}
function decode(text: string): string {
  try { return decodeURIComponent(text); } catch { return text; }   // a stray % in a file name
}
/** Forward slashes, no leading slash, and "." and ".." worked out. */
function tidy(path: string): string {
  const out: string[] = [];
  for (const part of path.replace(/\\/g, "/").split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
}
