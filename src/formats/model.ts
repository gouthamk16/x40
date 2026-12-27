import type { Matrix4, Object3D, Vector3 } from "three";

export type Triple = [number, number, number];
export type Rgba = [number, number, number, number];

export type Shape =
  | { kind: "mesh"; path: string; scale: Triple }
  | { kind: "object"; object: Object3D }
  | { kind: "box"; size: Triple }
  | { kind: "sphere"; radius: number }
  | { kind: "ellipsoid"; radii: Triple }
  | { kind: "cylinder" | "capsule"; radius: number; length: number }
  | { kind: "plane"; size: [number, number] };

export interface Geometry {
  name: string;
  shape: Shape;
  /** Placement in the link's frame. */
  origin: Matrix4;
  /** sRGB. Null keeps the mesh file's own materials. */
  color: Rgba | null;
}

export interface Inertia { ixx: number; ixy: number; ixz: number; iyy: number; iyz: number; izz: number }
export interface Inertial { mass: number; origin: Matrix4; inertia: Inertia | null }

export interface Link {
  name: string;
  visuals: Geometry[];
  collisions: Geometry[];
  inertial: Inertial | null;
  /** Extra facts carried by the file, for example a material or a description. */
  notes?: PartNotes;
}
export interface PartNotes { about?: string; material?: string; massGrams?: number; explode?: Triple }

export type JointType = "fixed" | "revolute" | "continuous" | "prismatic" | "floating" | "planar" | "ball";
export interface Limit { lower: number; upper: number }
export interface Mimic { joint: string; multiplier: number; offset: number }

export interface Joint {
  name: string;
  type: JointType;
  parent: string;
  child: string;
  /** Child frame in the parent frame when the joint is at zero. */
  origin: Matrix4;
  /** The point the axis passes through, in the child frame. Zero in URDF, free in SDF and MuJoCo. */
  anchor: Vector3;
  /** Unit axis in the child frame. */
  axis: Vector3;
  limit: Limit | null;
  effort: number | null;
  velocity: number | null;
  mimic: Mimic | null;
}

export interface Pose { name: string; group: string; values: Record<string, number> }
export interface Issue { level: "error" | "warning"; text: string }

export interface RobotModel {
  name: string;
  format: string;
  /** Metres for robot formats. Many mesh files do not say. */
  unit: "m" | "unknown";
  yUp: boolean;
  links: Link[];
  joints: Joint[];
  poses: Pose[];
  issues: Issue[];
  /** Where links with no parent joint sit. Only SDF places several of them. */
  rootFrames?: Map<string, Matrix4>;
}

export class ModelError extends Error {}

export const isMovable = (joint: Joint): boolean =>
  joint.type === "revolute" || joint.type === "continuous" || joint.type === "prismatic";

export function emptyModel(name: string, format: string): RobotModel {
  return { name, format, unit: "m", yUp: false, links: [], joints: [], poses: [], issues: [] };
}
