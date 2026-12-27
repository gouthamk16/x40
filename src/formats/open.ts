import { XacroParser } from "xacro-parser";
import { extensionOf, folderOf, nameOf, type FileSet } from "../files/fileset";
import { finish } from "./check";
import { isMesh, MESH_FORMATS, type MeshLibrary } from "./meshes";
import { parseMjcf } from "./mjcf";
import { ModelError, type RobotModel } from "./model";
import { modelFromObject } from "./parts";
import { parseSdf } from "./sdf";
import { applySrdf, isSrdf, parseSrdf, type SemanticInfo } from "./srdf";
import { parseUrdf } from "./urdf";
import { children, declarePrefixes, parseXml } from "./xml";

export type EntryKind = "urdf" | "xacro" | "mjcf" | "sdf" | "srdf" | "mesh";
export interface Entry { path: string; kind: EntryKind }

const ORDER: EntryKind[] = ["urdf", "mjcf", "sdf", "xacro", "mesh", "srdf"];
const MAX_XML = 20e6;

async function kindOf(files: FileSet, path: string): Promise<EntryKind | null> {
  const ext = extensionOf(path);
  if (isMesh(path)) return "mesh";
  if (ext === "srdf") return "srdf";
  if (ext === "sdf" || ext === "world") return "sdf";
  if (ext !== "urdf" && ext !== "xacro" && ext !== "xml") return null;
  const text = (await files.text(path)).slice(0, MAX_XML);
  if (/<mujocoinclude|<mujoco[\s>]/.test(text)) return /<worldbody[\s>]|<include[\s]/.test(text) ? "mjcf" : null;
  if (!/<robot[\s>]/.test(text)) return null;
  // Most .xacro files only define macros for others to use. Those have nothing to show.
  if (ext === "xacro") return /<link[\s>]|<xacro:(?!macro|property|arg|include|if|unless|insert_block)[\w-]+/.test(text.replace(/<xacro:macro[\s\S]*?<\/xacro:macro>/g, "")) ? "xacro" : null;
  if (/<xacro:/.test(text)) return "xacro";
  return "urdf";
}

/** Everything in the files that can be opened, best guess first. Meshes count only when no robot uses them. */
export async function findEntries(files: FileSet): Promise<Entry[]> {
  const found: Entry[] = [];
  for (const path of files.paths) {
    const kind = await kindOf(files, path);
    if (kind) found.push({ path, kind });
  }
  const robots = found.filter(e => e.kind !== "mesh" && e.kind !== "srdf");
  const list = robots.length ? robots : found;
  const rank = (e: Entry) => ORDER.indexOf(e.kind) * 100 + e.path.split("/").length * 10 + (/(^|[_/.-])(scene|test|collision|gazebo)/i.test(e.path) ? 5 : 0);
  return list.sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path));
}

export async function openEntry(files: FileSet, entry: Entry, meshes: MeshLibrary): Promise<RobotModel> {
  const model = finish(await parse(files, entry, meshes));
  if (entry.kind !== "mesh") for (const info of await semantics(files)) applySrdf(model, info);
  return model;
}

/** SRDF files that came along with the robot. */
export async function semantics(files: FileSet): Promise<SemanticInfo[]> {
  const out: SemanticInfo[] = [];
  for (const path of files.paths.filter(p => extensionOf(p) === "srdf")) {
    const root = parseXml(await files.text(path), nameOf(path));
    if (isSrdf(root)) out.push(parseSrdf(root));
  }
  return out;
}

async function parse(files: FileSet, entry: Entry, meshes: MeshLibrary): Promise<RobotModel> {
  const { path, kind } = entry, locate = (reference: string) => files.resolve(reference, path);
  switch (kind) {
    case "urdf": return parseUrdf(parseXml(await files.text(path), nameOf(path)), locate);
    case "xacro": return parseUrdf(await expandXacro(files, path), locate);
    case "sdf": return parseSdf(parseXml(await files.text(path), nameOf(path)), { locate, include: uri => includedSdf(files, uri) });
    case "mjcf": return parseMjcf(await expandIncludes(files, path), locate);
    case "mesh": return modelFromObject(await meshes.load(path), nameOf(path).replace(/\.[^.]+$/, ""), MESH_FORMATS[extensionOf(path)]!);
    case "srdf": throw new ModelError("An SRDF only lists joint groups and saved poses. Open it together with the URDF it belongs to.");
  }
}

async function expandXacro(files: FileSet, path: string): Promise<Element> {
  const parser = new XacroParser();
  parser.workingPath = folderOf(path) ? `${folderOf(path)}/` : "";
  parser.rospackCommands = { find: (pkg: string) => pkg };
  parser.getFileContents = async (wanted: string) => {
    const local = files.resolve(wanted, path);
    if (!local) throw new ModelError(`${nameOf(path)} needs ${wanted}, which is not among the opened files. Open the whole package folder.`);
    return declarePrefixes(await files.text(local));
  };
  try {
    return (await parser.parse(declarePrefixes(await files.text(path)))).documentElement;
  } catch (error) {
    if (error instanceof ModelError) throw error;
    throw new ModelError(`${nameOf(path)} could not be expanded: ${error instanceof Error ? error.message : error}`);
  }
}

async function includedSdf(files: FileSet, uri: string): Promise<Element | null> {
  const folder = uri.replace(/^[a-z]+:\/\//, "").replace(/\/$/, "");
  const path = files.paths.find(p => p.endsWith(".sdf") && `/${folderOf(p)}`.endsWith(`/${folder}`)) ?? (folder.endsWith(".sdf") ? files.resolve(uri) : null);
  return path ? parseXml(await files.text(path), nameOf(path)) : null;
}

async function expandIncludes(files: FileSet, path: string, depth = 0): Promise<Element> {
  const root = parseXml(await files.text(path), nameOf(path));
  if (depth > 10) throw new ModelError(`${nameOf(path)} includes itself.`);
  for (const el of [...root.getElementsByTagName("include")]) {
    const wanted = el.getAttribute("file") ?? "", local = files.resolve(wanted, path);
    if (!local) throw new ModelError(`${nameOf(path)} needs ${wanted}, which is not among the opened files. Open the whole folder.`);
    const inner = await expandIncludes(files, local, depth + 1);
    if (!root.hasAttribute("model") && inner.hasAttribute("model")) root.setAttribute("model", inner.getAttribute("model")!);
    // MuJoCo pastes the children of the included root in place of the <include>.
    el.replaceWith(...children(inner).map(c => root.ownerDocument.importNode(c, true)));
  }
  return root;
}

