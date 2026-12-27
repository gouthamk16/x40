import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { Attributes } from "./mjcf-defaults";
import { numbers, transform, triple } from "./xml";

/** How angles are written in this file, from <compiler>. */
export interface Angles { scale: number; sequence: string }

export function turnOf(a: Attributes, angles: Angles): Quaternion {
  if (a.quat) { const [w, x, y, z] = numbers(a.quat); return new Quaternion(x, y, z, w).normalize(); }
  if (a.axisangle) {
    const [x = 0, y = 0, z = 1, angle = 0] = numbers(a.axisangle);
    return new Quaternion().setFromAxisAngle(new Vector3(x, y, z).normalize(), angle * angles.scale);
  }
  if (a.euler) return fromEuler(numbers(a.euler).map(v => v * angles.scale), angles.sequence);
  if (a.xyaxes) {
    const n = numbers(a.xyaxes), x = new Vector3(n[0], n[1], n[2]).normalize(), y = new Vector3(n[3], n[4], n[5]);
    y.addScaledVector(x, -x.dot(y)).normalize();
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)));
  }
  if (a.zaxis) return new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...triple(a.zaxis, [0, 0, 1])).normalize());
  return new Quaternion();
}

/** Lower case letters turn about axes that move with the body, upper case about fixed ones. */
function fromEuler(angles: number[], sequence: string): Quaternion {
  const total = new Quaternion();
  [...sequence].forEach((letter, i) => {
    const step = new Quaternion().setFromEuler(new Euler(...(["x", "y", "z"].map(k => (k === letter.toLowerCase() ? angles[i] ?? 0 : 0)) as [number, number, number])));
    if (letter === letter.toLowerCase()) total.multiply(step); else total.premultiply(step);
  });
  return total;
}

export const placeOf = (a: Attributes, angles: Angles): Matrix4 => transform(triple(a.pos), turnOf(a, angles));

/** Capsules and cylinders may be given by their two end points instead of a pose. */
export function fromEnds(text: string): { origin: Matrix4; length: number } {
  const n = numbers(text), a = new Vector3(n[0], n[1], n[2]), b = new Vector3(n[3], n[4], n[5]);
  const along = b.clone().sub(a), length = along.length();
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), along.normalize());
  return { origin: new Matrix4().compose(a.add(b).multiplyScalar(0.5), turn, new Vector3(1, 1, 1)), length };
}
