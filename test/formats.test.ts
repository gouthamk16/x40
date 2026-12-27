import { Vector3 } from "three";
import { describe, expect, test } from "vitest";
import { FileSet } from "../src/files/fileset";
import { MeshLibrary } from "../src/formats/meshes";
import type { RobotModel } from "../src/formats/model";
import { findEntries, openEntry } from "../src/formats/open";

const set = (files: Record<string, string>) => new FileSet(Object.entries(files).map(([path, text]): [string, Blob] => [path, new Blob([text])]));

async function open(files: Record<string, string>): Promise<RobotModel> {
  const all = set(files), [entry] = await findEntries(all);
  return openEntry(all, entry!, new MeshLibrary(all));
}
const joint = (model: RobotModel, name: string) => model.joints.find(j => j.name === name)!;
const originOf = (model: RobotModel, name: string) => new Vector3().setFromMatrixPosition(joint(model, name).origin).toArray();

const ARM = `<robot name="arm">
  <material name="red"><color rgba="1 0 0 1"/></material>
  <link name="base"><visual><geometry><box size="1 2 3"/></geometry><material name="red"/></visual></link>
  <link name="upper"><visual><geometry><mesh filename="package://arm_description/meshes/upper.stl" scale="0.001 0.001 0.001"/></geometry></visual></link>
  <link name="lower"><visual><geometry><cylinder radius="0.1" length="0.5"/></geometry></visual></link>
  <joint name="shoulder" type="revolute"><parent link="base"/><child link="upper"/><origin xyz="0 0 1"/><axis xyz="0 0 2"/><limit lower="-1" upper="2" effort="5" velocity="1"/></joint>
  <joint name="elbow" type="continuous"><parent link="upper"/><child link="lower"/><axis xyz="0 1 0"/><mimic joint="shoulder" multiplier="-2" offset="0.5"/></joint>
</robot>`;
const POSES = `<robot name="arm"><group name="all"/><group_state name="up" group="all"><joint name="shoulder" value="1.5"/><joint name="gone" value="1"/></group_state></robot>`;

describe("URDF", () => {
  test("reads links, colours, joints, limits and mimics", async () => {
    const model = await open({ "arm_description/urdf/arm.urdf": ARM, "arm_description/meshes/upper.stl": "solid" });
    expect(model.links.map(l => l.name)).toEqual(["base", "upper", "lower"]);
    expect(model.links[0]!.visuals[0]!.color).toEqual([1, 0, 0, 1]);
    expect(joint(model, "shoulder").axis.toArray()).toEqual([0, 0, 1]);
    expect(joint(model, "shoulder").limit).toEqual({ lower: -1, upper: 2 });
    expect(joint(model, "elbow").mimic).toEqual({ joint: "shoulder", multiplier: -2, offset: 0.5 });
    expect(originOf(model, "shoulder")).toEqual([0, 0, 1]);
  });

  test("finds meshes when the folder was opened from inside the package", async () => {
    const model = await open({ "urdf/arm.urdf": ARM, "meshes/upper.stl": "solid" });
    expect(model.links[1]!.visuals[0]!.shape).toMatchObject({ kind: "mesh", path: "meshes/upper.stl" });
    expect(model.issues.map(i => i.text).join()).not.toContain("upper.stl");
  });

  test("names a mesh that is missing and still opens", async () => {
    const model = await open({ "arm.urdf": ARM });
    expect(model.links).toHaveLength(3);
    expect(model.issues.map(i => i.text).join()).toContain("upper.stl");
  });

  test("takes saved poses from an SRDF, without joints it does not have", async () => {
    const model = await open({ "arm.urdf": ARM, "arm.srdf": POSES });
    expect(model.poses).toMatchObject([{ name: "up", values: { shoulder: 1.5 } }]);
    expect(model.poses[0]!.values).not.toHaveProperty("gone");
  });

  test("expands xacro macros across files", async () => {
    const model = await open({
      "bot/urdf/bot.urdf.xacro": `<robot name="bot" xmlns:xacro="http://www.ros.org/wiki/xacro"><xacro:include filename="$(find bot)/urdf/wheel.xacro"/><link name="body"/><xacro:wheel side="left"/><xacro:wheel side="right"/></robot>`,
      "bot/urdf/wheel.xacro": `<robot xmlns:xacro="http://www.ros.org/wiki/xacro"><xacro:macro name="wheel" params="side"><link name="\${side}_wheel"/><joint name="\${side}_axle" type="continuous"><parent link="body"/><child link="\${side}_wheel"/></joint></xacro:macro></robot>`,
    });
    expect(model.links.map(l => l.name)).toEqual(["body", "left_wheel", "right_wheel"]);
  });
});

test("an SRDF alone says that it needs its URDF", async () => {
  await expect(open({ "arm.srdf": POSES })).rejects.toThrow(/URDF/);
});

test("SDF places links by model pose and turns poses into joint frames", async () => {
  const model = await open({ "model.sdf": `<sdf version="1.9"><model name="cart">
    <link name="body"><pose>0 0 1 0 0 0</pose></link>
    <link name="wheel"><pose>2 0 1 0 0 0</pose><visual name="v"><geometry><sphere><radius>0.3</radius></sphere></geometry></visual></link>
    <joint name="axle" type="revolute"><parent>body</parent><child>wheel</child><axis><xyz>0 1 0</xyz><limit><lower>-1</lower><upper>1</upper></limit></axis></joint>
  </model></sdf>` });
  expect(originOf(model, "axle")).toEqual([2, 0, 0]);
  expect(joint(model, "axle").axis.toArray()).toEqual([0, 1, 0]);
});

test("MuJoCo bodies become links, with angles in degrees and default classes", async () => {
  const model = await open({ "robot.xml": `<mujoco model="leg"><default><default class="shell"><geom rgba="0 1 0 1"/></default></default>
    <worldbody><body name="hip" pos="0 0 1"><geom type="box" size="1 1 1" class="shell"/>
      <body name="shin" pos="0 0 -0.5"><joint name="knee" axis="0 1 0" range="-90 0" limited="true" pos="0 0 0.1"/><geom type="capsule" size="0.05 0.2"/></body>
    </body></worldbody></mujoco>` });
  const knee = joint(model, "knee"), hip = model.links.find(l => l.name === "hip")!;
  expect(knee.limit!.lower).toBeCloseTo(-Math.PI / 2);
  expect(knee.anchor.toArray()).toEqual([0, 0, 0.1]);
  expect(hip.visuals[0]!.color).toEqual([0, 1, 0, 1]);
  expect(hip.visuals[0]!.shape).toEqual({ kind: "box", size: [2, 2, 2] });
});

test("the robot is offered before meshes, macros and MuJoCo fragments", async () => {
  const entries = await findEntries(set({ "a/meshes/x.stl": "", "a/macro.xacro": `<robot><xacro:macro name="m"><link name="l"/></xacro:macro></robot>`, "a/robot.urdf": ARM, "a/part.xml": "<mujocoinclude/>" }));
  expect(entries).toEqual([{ path: "a/robot.urdf", kind: "urdf" }]);
});

test("broken XML is reported with the file name", async () => {
  await expect(open({ "bad.urdf": "<robot><link></robot>" })).rejects.toThrow(/bad\.urdf/);
});
