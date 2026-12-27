import type { Joint, RobotModel } from "../formats/model";

const round = (v: number, digits: number) => Number(v.toFixed(digits)).toString();
const tidy = (v: number) => round(v, Math.abs(v) < 10 ? 2 : Math.abs(v) < 100 ? 1 : 0);

/** Lengths are in metres for robot files. Many mesh files never say, so their numbers stay bare. */
export function length(metres: number, unit: RobotModel["unit"]): string {
  if (unit === "unknown") return tidy(metres);
  return metres >= 1 ? `${round(metres, 2)} m` : `${tidy(metres * 1000)} mm`;
}
/** Several lengths under one unit, such as 239 × 161 × 95 mm. */
export function lengths(metres: number[], unit: RobotModel["unit"]): string {
  if (unit === "unknown") return metres.map(tidy).join(" × ");
  return Math.max(...metres) >= 1 ? `${metres.map(v => round(v, 2)).join(" × ")} m` : `${metres.map(v => tidy(v * 1000)).join(" × ")} mm`;
}
export const mass = (kg: number): string => (kg >= 1 ? `${round(kg, 2)} kg` : `${tidy(kg * 1000)} g`);

export const isAngle = (joint: Joint): boolean => joint.type !== "prismatic";
export const jointValue = (joint: Joint, v: number): string => (isAngle(joint) ? `${Math.round((v * 180) / Math.PI)}°` : `${tidy(v * 1000)} mm`);
export const readable = (count: number): string => count.toLocaleString("en");
