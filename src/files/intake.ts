import { unzipSync } from "fflate";
import { FileSet } from "./fileset";

const SKIP = /(^|\/)(\.git|\.svn|node_modules|__MACOSX)\/|(^|\/)\.[^/]+$/;
const MAX_FILES = 5000;

export class IntakeError extends Error {}

export async function fromFileList(list: Iterable<File>): Promise<FileSet> {
  return expand([...list].map(f => [f.webkitRelativePath || f.name, f]));
}

/** Must be called inside the drop event: the browser clears the list once the handler returns. */
export function fromDrop(data: DataTransfer): Promise<FileSet> {
  const roots = [...data.items].map(i => i.webkitGetAsEntry?.()).filter(e => e != null);
  const loose = [...data.files];
  return roots.length ? walk(roots).then(expand) : fromFileList(loose);
}

async function walk(roots: FileSystemEntry[]): Promise<[string, Blob][]> {
  const found: [string, Blob][] = [], queue = [...roots];
  for (let entry = queue.pop(); entry; entry = queue.pop()) {
    const path = entry.fullPath.replace(/^\//, "");
    if (SKIP.test(entry.isDirectory ? `${path}/` : path)) continue;
    if (entry.isDirectory) queue.push(...await readAll((entry as FileSystemDirectoryEntry).createReader()));
    else found.push([path, await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail))]);
    if (found.length > MAX_FILES) throw new IntakeError(`That folder has more than ${MAX_FILES} files. Drop the robot's own folder instead.`);
  }
  return found;
}

/** Browsers hand over a folder 100 entries at a time. */
async function readAll(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  const all: FileSystemEntry[] = [];
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail));
    if (!some.length) return all;
    all.push(...some);
  }
}

async function expand(entries: [string, Blob][]): Promise<FileSet> {
  const out: [string, Blob][] = [];
  for (const [path, blob] of entries) {
    if (/\.zip$/i.test(path)) out.push(...openZip(path, new Uint8Array(await blob.arrayBuffer())));
    else if (!SKIP.test(path)) out.push([path, blob]);
  }
  if (!out.length) throw new IntakeError("There were no files in that.");
  return new FileSet(out);
}

export function fromZip(name: string, bytes: Uint8Array): FileSet { return new FileSet(openZip(name, bytes)); }

/** Unpacked on the page itself: the library's own workers are blocked on some hosts. */
function openZip(path: string, bytes: Uint8Array): [string, Blob][] {
  try {
    const content = unzipSync(bytes, { filter: f => !f.name.endsWith("/") && !SKIP.test(f.name) });
    return Object.entries(content).map(([name, data]) => [name, new Blob([data as Uint8Array<ArrayBuffer>])]);
  } catch (error) {
    throw new IntakeError(`${path} could not be unzipped. It may be damaged or password protected.`, { cause: error });
  }
}
