import { LoadingManager, Mesh, MeshStandardMaterial, type BufferGeometry, type Object3D } from "three";
import { extensionOf, type FileSet } from "../files/fileset";
import { ModelError } from "./model";

/** How a mesh format stores size and direction when it is opened on its own. */
export interface MeshFormat { label: string; yUp: boolean; unit: "m" | "unknown" }

export const MESH_FORMATS: Record<string, MeshFormat> = {
  glb: { label: "glTF", yUp: true, unit: "m" }, gltf: { label: "glTF", yUp: true, unit: "m" },
  stl: { label: "STL", yUp: false, unit: "unknown" }, obj: { label: "OBJ", yUp: true, unit: "unknown" },
  dae: { label: "Collada", yUp: false, unit: "m" }, ply: { label: "PLY", yUp: false, unit: "unknown" },
  "3mf": { label: "3MF", yUp: false, unit: "m" }, fbx: { label: "FBX", yUp: true, unit: "unknown" },
  usdz: { label: "USD", yUp: true, unit: "m" }, usda: { label: "USD", yUp: true, unit: "m" }, usdc: { label: "USD", yUp: true, unit: "m" },
};
export const isMesh = (path: string): boolean => extensionOf(path) in MESH_FORMATS;

/** Marks materials the file did not define, so a robot's own colour may replace them. */
export const UNCOLORED = "uncolored";
const plain = (geometry: BufferGeometry): Mesh => {
  if (!geometry.hasAttribute("normal")) geometry.computeVertexNormals();
  const vertexColors = geometry.hasAttribute("color");
  return new Mesh(geometry, new MeshStandardMaterial({ name: vertexColors ? "" : UNCOLORED, color: vertexColors ? "#ffffff" : "#b4b9bf", vertexColors, roughness: 0.6, metalness: 0.1 }));
};

type Reader = (files: FileSet, path: string, manager: LoadingManager) => Promise<Object3D>;

/** Each loader is fetched only when a file needs it. */
const READERS: Record<string, Reader> = {
  stl: async (files, path) => plain(new (await import("three/addons/loaders/STLLoader.js")).STLLoader().parse(await files.buffer(path))),
  ply: async (files, path) => plain(new (await import("three/addons/loaders/PLYLoader.js")).PLYLoader().parse(await files.buffer(path))),
  obj: readObj,
  dae: readCollada,
  glb: readGltf, gltf: readGltf,
  "3mf": async (files, path, manager) => {
    const group = new (await import("three/addons/loaders/3MFLoader.js")).ThreeMFLoader(manager).parse(await files.buffer(path));
    group.scale.setScalar(0.001);
    return group;
  },
  fbx: async (files, path, manager) => new (await import("three/addons/loaders/FBXLoader.js")).FBXLoader(manager).parse(await files.buffer(path), ""),
  usdz: readUsd, usda: readUsd, usdc: readUsd,
};

async function readObj(files: FileSet, path: string, manager: LoadingManager): Promise<Object3D> {
  const { OBJLoader } = await import("three/addons/loaders/OBJLoader.js");
  const text = await files.text(path), loader = new OBJLoader(manager);
  const library = files.resolve(text.match(/^mtllib\s+(.+?)\s*$/m)?.[1] ?? "", path);
  if (library && extensionOf(library) === "mtl") {
    const { MTLLoader } = await import("three/addons/loaders/MTLLoader.js");
    loader.setMaterials(new MTLLoader(manager).parse(await files.text(library), ""));
  }
  const group = loader.parse(text);
  if (!library) group.traverse(o => { if (o instanceof Mesh) o.material = plain(o.geometry).material; });
  return group;
}

async function readCollada(files: FileSet, path: string, manager: LoadingManager): Promise<Object3D> {
  const { ColladaLoader } = await import("three/addons/loaders/ColladaLoader.js");
  const collada = new ColladaLoader(manager).parse(await files.text(path), "");
  if (!collada) throw new Error("no scene in the file");
  // three.js turns Z-up files on their side. Robot tools use the raw axes, and so do we.
  collada.scene.rotation.set(0, 0, 0);
  return collada.scene;
}

async function readGltf(files: FileSet, path: string, manager: LoadingManager): Promise<Object3D> {
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { MeshoptDecoder } = await import("three/addons/libs/meshopt_decoder.module.js");
  const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
  return (await loader.parseAsync(await files.buffer(path), "")).scene;
}

async function readUsd(files: FileSet, path: string, manager: LoadingManager): Promise<Object3D> {
  const { USDLoader } = await import("three/addons/loaders/USDLoader.js");
  const buffer = await files.buffer(path);
  return new Promise((ok, fail) => { new USDLoader(manager).parse(buffer, "", ok, fail); });
}

/** Loads mesh files once each. Textures and side files are looked up among the opened files. */
export class MeshLibrary {
  private cache = new Map<string, Promise<Object3D>>();
  constructor(private files: FileSet) {}

  load(path: string): Promise<Object3D> {
    let found = this.cache.get(path);
    if (!found) this.cache.set(path, (found = this.read(path)));
    return found;
  }

  private async read(path: string): Promise<Object3D> {
    const reader = READERS[extensionOf(path)];
    if (!reader) throw new ModelError(`${path}: .${extensionOf(path)} meshes are not supported.`);
    const manager = new LoadingManager().setURLModifier(url => {
      if (/^(blob|data):/.test(url)) return url;
      const local = this.files.resolve(url, path);
      return local ? this.files.url(local) : url;
    });
    try {
      const object = await reader(this.files, path, manager);
      dropExtras(object);
      return object;
    } catch (error) {
      throw new ModelError(`${path} could not be read (${error instanceof Error ? error.message : "unknown problem"}).`);
    }
  }
}

/** Exported scenes often carry their own lamps and cameras, which would fight ours. */
function dropExtras(object: Object3D): void {
  const extras: Object3D[] = [];
  object.traverse(o => { if ((o as { isLight?: boolean }).isLight || (o as { isCamera?: boolean }).isCamera) extras.push(o); });
  extras.forEach(o => o.removeFromParent());
}

